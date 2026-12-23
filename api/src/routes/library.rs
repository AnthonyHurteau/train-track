//! CRUD for exercises and workouts, and the rotation. All routes need a session.

use crate::auth::CurrentUser;
use crate::error::{ApiError, ApiResult};
use crate::library::{built_in, Library};
use crate::model::{rotations_max, unknown_workout, valid_id, Exercise, Rotation, Rotations, Workout, WorkoutWords, LIBRARY_BUDGET, MAX_OWN_EXERCISES, MAX_ROTATIONS, MAX_WORKOUTS};
use crate::msg::Msg;
use crate::store::{now_secs, PutMode};
use crate::AppState;
use axum::extract::rejection::JsonRejection;
use axum::extract::{FromRequest, Path, Request, State};
use axum::http::StatusCode;
use axum::routing::{get, post, put};
use axum::{Json, Router};
use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashMap;

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/library", get(library))
        .route("/exercises", get(list_exercises).post(create_exercise))
        .route("/exercises/{id}", get(get_exercise).put(update_exercise).delete(delete_exercise))
        .route("/exercises/{id}/edits", axum::routing::delete(reset_exercise))
        .route("/workouts", get(list_workouts).post(create_workout))
        .route("/workouts/{id}", get(get_workout).put(update_workout).delete(delete_workout))
        .route("/rotations", get(get_rotations))
        .route("/rotations/{id}", put(put_rotation).delete(delete_rotation))
        .route("/rotations/{id}/activate", post(activate_rotation))
}

/// JSON body that rejects unknown top-level fields. (Stored structs can't use
/// `deny_unknown_fields` because stored items carry `pk`/`sk`.) Detects them by
/// re-serializing the parsed value: every input key must survive the round trip.
pub struct Strict<T>(pub T);

impl<T: DeserializeOwned + Serialize, S: Send + Sync> FromRequest<S> for Strict<T> {
    type Rejection = ApiError;

    async fn from_request(req: Request, state: &S) -> Result<Self, Self::Rejection> {
        let Json(raw): Json<Value> =
            Json::from_request(req, state).await.map_err(rejected)?;
        Ok(Strict(strict(raw)?))
    }
}

/// A `Strict` body that may say which version it was made from (its `updatedAt`, as read). Sent: the save
/// is refused (`Stale`) unless that's still the stored version. Left out: no check (last save wins).
pub struct Versioned<T> {
    pub body: T,
    pub base: Option<i64>,
}

impl<T: DeserializeOwned + Serialize, S: Send + Sync> FromRequest<S> for Versioned<T> {
    type Rejection = ApiError;

    async fn from_request(req: Request, state: &S) -> Result<Self, Self::Rejection> {
        let Json(raw): Json<Value> =
            Json::from_request(req, state).await.map_err(rejected)?;
        let base = match raw.get("updatedAt") {
            None | Some(Value::Null) => None,
            Some(v) => Some(v.as_i64().ok_or_else(|| ApiError::BadRequest("updatedAt must be a whole number".into()))?),
        };
        let body = strict(raw)?;
        Ok(Versioned { body, base })
    }
}

/// Fields the server sets (it ignores what a body says). A client may send back what it read: null, or a
/// default left out of the response (`builtIn: false`), is no unknown field.
const SERVER_SET: [&str; 6] = ["id", "createdAt", "updatedAt", "builtIn", "edited", "fr"];

/// A body that isn't JSON: our 400 (`invalid`); over the body limit (no Content-Length said so): our 413.
fn rejected(e: JsonRejection) -> ApiError {
    if e.status() == axum::http::StatusCode::PAYLOAD_TOO_LARGE { ApiError::TooLarge } else { ApiError::BadRequest(e.body_text().into()) }
}

pub(crate) fn strict<T: DeserializeOwned + Serialize>(mut raw: Value) -> ApiResult<T> {
    if let Value::Object(input) = &mut raw {
        input.retain(|k, v| !(v.is_null() && SERVER_SET.contains(&k.as_str())));
    }
    let parsed: T = serde_json::from_value(raw.clone()).map_err(|e| ApiError::BadRequest(e.to_string().into()))?;
    if let (Value::Object(input), Ok(Value::Object(known))) = (&raw, serde_json::to_value(&parsed)) {
        if let Some(k) = input.keys().find(|k| !known.contains_key(*k) && !SERVER_SET.contains(&k.as_str())) {
            return Err(ApiError::BadRequest(format!("unknown field `{k}`").into()));
        }
    }
    Ok(parsed)
}

/// The size it takes in a Lambda response: the JSON, and its `"` and `\` once more (the body travels as a
/// JSON string, escaped again).
pub(crate) fn json_len<T: Serialize>(v: &T) -> usize {
    serde_json::to_vec(v).map_or(usize::MAX, |b| b.len() + b.iter().filter(|&&c| c == b'"' || c == b'\\').count())
}

/// A save that adds or replaces one exercise or workout (`replacing` its id) must keep the library within
/// `LIBRARY_BUDGET`, or at least not grow it (a library over it, from before the cap or two saves at once,
/// can still shrink); a new one, within the counts.
enum Saving<'a> {
    Exercise { new: &'a Exercise, replacing: Option<&'a str> },
    Workout { new: &'a Workout, replacing: Option<&'a str> },
}

async fn within_budget(lib: &Library<'_>, saving: Saving<'_>) -> ApiResult<()> {
    let (exercises, workouts) = tokio::try_join!(lib.exercises(), lib.workouts())?;
    let (skip_ex, skip_wo, add) = match &saving {
        Saving::Exercise { new, replacing } => {
            if replacing.is_none() && exercises.iter().filter(|e| !e.built_in).count() >= MAX_OWN_EXERCISES {
                let text = format!("at most {MAX_OWN_EXERCISES} exercises of your own");
                return Err(ApiError::BadRequest(Msg::new("own_exercises_max", text).with("max", MAX_OWN_EXERCISES)));
            }
            (*replacing, None, json_len(new))
        }
        Saving::Workout { new, replacing } => {
            if replacing.is_none() && workouts.len() >= MAX_WORKOUTS {
                let text = format!("at most {MAX_WORKOUTS} workouts");
                return Err(ApiError::BadRequest(Msg::new("workouts_max", text).with("max", MAX_WORKOUTS)));
            }
            (None, *replacing, json_len(new))
        }
    };
    let others = exercises.iter().filter(|e| Some(e.id.as_str()) != skip_ex).map(json_len).sum::<usize>()
        + workouts.iter().filter(|w| Some(w.id.as_str()) != skip_wo).map(json_len).sum::<usize>();
    let replaced = exercises.iter().filter(|e| skip_ex == Some(e.id.as_str())).map(json_len).sum::<usize>()
        + workouts.iter().filter(|w| skip_wo == Some(w.id.as_str())).map(json_len).sum::<usize>();
    if others + add > LIBRARY_BUDGET && (replaced == 0 || add > replaced) {
        let text = "your library is full: remove an exercise's custom animation, or an exercise or workout";
        return Err(ApiError::BadRequest(Msg::new("library_full", text)));
    }
    Ok(())
}

/// An exercise's new tracking (or the catalog's, on a reset) doesn't fit a target in `workout`.
fn incompatible(workout: &str, err: Msg) -> ApiError {
    let text = format!("used in “{workout}” with an incompatible target: {err}");
    ApiError::BadRequest(Msg::new("incompatible_target", text).with("workout", workout))
}

/// `base` (when sent) must be the version read; a write that then finds it changed is stale too.
pub fn check_base(base: Option<i64>, read: i64) -> ApiResult<()> {
    if base.is_some_and(|b| b != read) { Err(ApiError::Stale) } else { Ok(()) }
}

pub fn stale_on_race(e: crate::store::StoreError) -> ApiError {
    match e {
        crate::store::StoreError::ConditionFailed => ApiError::Stale,
        e => e.into(),
    }
}

/// The version after `read`: now, but always past it (two saves in one second still differ).
pub fn next_version(read: i64) -> i64 {
    now_secs().max(read + 1)
}

fn check_id(id: &str) -> ApiResult<()> {
    if valid_id(id) { Ok(()) } else { Err(ApiError::NotFound) }
}

fn new_id() -> String {
    uuid::Uuid::new_v4().simple().to_string()[..12].to_owned()
}

async fn library(State(s): State<AppState>, user: CurrentUser) -> ApiResult<Json<Value>> {
    let lib = Library::new(s.store.as_ref(), &user.username);
    // independent reads: at once, not one after the other
    let (exercises, workouts, rotations) = tokio::try_join!(lib.exercises(), lib.workouts(), lib.rotations())?;
    // `rotation` (the active one) for a page loaded before there could be several: a cached app shell
    // can still run against this API until its update lands.
    let rotation = rotations.active().map_or(json!({ "order": [], "pointer": 0 }), |r| json!({ "order": r.order, "pointer": r.pointer }));
    Ok(Json(json!({ "exercises": exercises, "workouts": workouts, "rotations": rotations, "rotation": rotation })))
}

// ── Exercises ──────────────────────────────────────────────────────────────

async fn list_exercises(State(s): State<AppState>, user: CurrentUser) -> ApiResult<Json<Vec<Exercise>>> {
    Ok(Json(Library::new(s.store.as_ref(), &user.username).exercises().await?))
}

async fn get_exercise(State(s): State<AppState>, user: CurrentUser, Path(id): Path<String>) -> ApiResult<Json<Exercise>> {
    check_id(&id)?;
    let lib = Library::new(s.store.as_ref(), &user.username);
    Ok(Json(lib.exercise(&id).await?.ok_or(ApiError::NotFound)?))
}

async fn create_exercise(
    State(s): State<AppState>,
    user: CurrentUser,
    Strict(mut e): Strict<Exercise>,
) -> ApiResult<(StatusCode, Json<Exercise>)> {
    e.validate().map_err(ApiError::BadRequest)?;
    e.id = new_id();
    let now = now_secs();
    (e.created_at, e.updated_at) = (now, now);
    (e.built_in, e.edited, e.fr) = (false, false, None);
    let lib = Library::new(s.store.as_ref(), &user.username);
    within_budget(&lib, Saving::Exercise { new: &e, replacing: None }).await?;
    lib.put_exercise(&e, PutMode::CreateOnly).await?;
    Ok((StatusCode::CREATED, Json(e)))
}

/// A user's own exercise is replaced; a built-in keeps only the fields that differ from the catalog.
async fn update_exercise(
    State(s): State<AppState>,
    user: CurrentUser,
    Path(id): Path<String>,
    Versioned { body: mut e, base }: Versioned<Exercise>,
) -> ApiResult<Json<Exercise>> {
    check_id(&id)?;
    e.validate().map_err(ApiError::BadRequest)?;
    let lib = Library::new(s.store.as_ref(), &user.username);
    let old = lib.exercise(&id).await?.ok_or(ApiError::NotFound)?;
    check_base(base, old.updated_at)?;
    if old.tracking != e.tracking {
        // Targets in workouts depend on tracking; re-check them all.
        let workouts = lib.workouts().await?;
        for w in workouts.iter().filter(|w| w.exercise_ids().any(|x| x == id)) {
            for b in &w.blocks {
                for item in b.items.iter().filter(|i| i.exercise_id == id) {
                    item.validate(e.tracking).map_err(|err| {
                        incompatible(&w.name, err)
                    })?;
                }
            }
        }
    }
    e.id = id;
    // server-set (a built-in's French comes from the catalog, never from a save)
    e.fr = None;
    within_budget(&lib, Saving::Exercise { new: &e, replacing: Some(&e.id) }).await?;
    if let Some(base) = built_in(&e.id) {
        return Ok(Json(lib.save_edits(base, &e, old.updated_at).await.map_err(stale_on_race)?));
    }
    e.created_at = old.created_at;
    e.updated_at = next_version(old.updated_at);
    (e.built_in, e.edited) = (false, false);
    lib.put_exercise_over(&e, old.updated_at).await.map_err(stale_on_race)?;
    Ok(Json(e))
}

async fn delete_exercise(State(s): State<AppState>, user: CurrentUser, Path(id): Path<String>) -> ApiResult<StatusCode> {
    check_id(&id)?;
    if built_in(&id).is_some() {
        return Err(ApiError::InUse(Msg::new("builtin_delete", "built-in exercises can't be deleted")));
    }
    let lib = Library::new(s.store.as_ref(), &user.username);
    lib.exercise(&id).await?.ok_or(ApiError::NotFound)?;
    let users: Vec<String> =
        lib.workouts().await?.into_iter().filter(|w| w.exercise_ids().any(|x| x == id)).map(|w| w.name).collect();
    if !users.is_empty() {
        return Err(ApiError::InUse(Msg::new("used_in", format!("used in {}", users.join(", "))).with("workouts", users)));
    }
    lib.delete_exercise(&id).await?;
    Ok(StatusCode::NO_CONTENT)
}

/// Undo the user's edits to a built-in: back to the catalog's version, which it returns. Refused if the
/// catalog's tracking would no longer fit a workout that uses it.
async fn reset_exercise(State(s): State<AppState>, user: CurrentUser, Path(id): Path<String>) -> ApiResult<Json<Exercise>> {
    check_id(&id)?;
    let base = built_in(&id).ok_or(ApiError::NotFound)?;
    let lib = Library::new(s.store.as_ref(), &user.username);
    for w in lib.workouts().await?.iter().filter(|w| w.exercise_ids().any(|x| x == id)) {
        for item in w.blocks.iter().flat_map(|b| &b.items).filter(|i| i.exercise_id == id) {
            item.validate(base.tracking).map_err(|err| {
                incompatible(&w.name, err)
            })?;
        }
    }
    lib.reset_edits(&id).await?;
    Ok(Json(base.clone()))
}

// ── Workouts ───────────────────────────────────────────────────────────────

async fn list_workouts(State(s): State<AppState>, user: CurrentUser) -> ApiResult<Json<Vec<Workout>>> {
    Ok(Json(Library::new(s.store.as_ref(), &user.username).workouts().await?))
}

async fn get_workout(State(s): State<AppState>, user: CurrentUser, Path(id): Path<String>) -> ApiResult<Json<Workout>> {
    check_id(&id)?;
    let lib = Library::new(s.store.as_ref(), &user.username);
    Ok(Json(lib.workout(&id).await?.ok_or(ApiError::NotFound)?))
}

/// Validate exercise references and addons against what the user owns.
async fn validate_workout(lib: &Library<'_>, w: &Workout) -> ApiResult<()> {
    let tracking: HashMap<String, _> = lib.exercises().await?.into_iter().map(|e| (e.id, e.tracking)).collect();
    w.validate(|id| tracking.get(id).copied()).map_err(ApiError::BadRequest)?;
    for a in &w.addons {
        if lib.workout(a).await?.is_none() {
            // gone (deleted on another device): the words a user gets for a rotation's workout too
            return Err(ApiError::BadRequest(unknown_workout(a)));
        }
    }
    Ok(())
}

async fn create_workout(
    State(s): State<AppState>,
    user: CurrentUser,
    Strict(mut w): Strict<Workout>,
) -> ApiResult<(StatusCode, Json<Workout>)> {
    w.id = new_id();
    let w = add_workout(&Library::new(s.store.as_ref(), &user.username), w).await?;
    Ok((StatusCode::CREATED, Json(w)))
}

/// Saves a new workout under its `id` (also `coach`'s way in, like the other `Library` functions here).
pub(crate) async fn add_workout(lib: &Library<'_>, mut w: Workout) -> ApiResult<Workout> {
    validate_workout(lib, &w).await?;
    w.fr = w.fr.filter(|fr| *fr != WorkoutWords::default());
    let now = now_secs();
    (w.created_at, w.updated_at) = (now, now);
    within_budget(lib, Saving::Workout { new: &w, replacing: None }).await?;
    lib.put_workout(&w, PutMode::CreateOnly).await?;
    Ok(w)
}

async fn update_workout(
    State(s): State<AppState>,
    user: CurrentUser,
    Path(id): Path<String>,
    Versioned { body: w, base }: Versioned<Workout>,
) -> ApiResult<Json<Workout>> {
    check_id(&id)?;
    Ok(Json(replace_workout(&Library::new(s.store.as_ref(), &user.username), id, w, base).await?))
}

/// Replaces workout `id`; `base`: the version it was made from (see `Versioned`).
pub(crate) async fn replace_workout(lib: &Library<'_>, id: String, mut w: Workout, base: Option<i64>) -> ApiResult<Workout> {
    let old = lib.workout(&id).await?.ok_or(ApiError::NotFound)?;
    check_base(base, old.updated_at)?;
    w.id = id;
    validate_workout(lib, &w).await?;
    w.fr = w.fr.filter(|fr| *fr != WorkoutWords::default());
    w.created_at = old.created_at;
    w.updated_at = next_version(old.updated_at);
    within_budget(lib, Saving::Workout { new: &w, replacing: Some(&w.id) }).await?;
    lib.put_workout_over(&w, old.updated_at).await.map_err(stale_on_race)?;
    Ok(w)
}

async fn delete_workout(State(s): State<AppState>, user: CurrentUser, Path(id): Path<String>) -> ApiResult<StatusCode> {
    check_id(&id)?;
    remove_workout(&Library::new(s.store.as_ref(), &user.username), &id).await?;
    Ok(StatusCode::NO_CONTENT)
}

/// Deletes a workout, unless a rotation or another workout still uses it.
pub(crate) async fn remove_workout(lib: &Library<'_>, id: &str) -> ApiResult<()> {
    lib.workout(id).await?.ok_or(ApiError::NotFound)?;
    if let Some(r) = lib.rotations().await?.rotations.iter().find(|r| r.order.iter().any(|w| w == id)) {
        let text = format!("remove it from the rotation \"{}\" first", r.name);
        return Err(ApiError::InUse(Msg::new("in_rotation", text).with("rotation", r.name.clone())));
    }
    let parents: Vec<String> =
        lib.workouts().await?.into_iter().filter(|w| w.addons.iter().any(|a| a == id)).map(|w| w.name).collect();
    if !parents.is_empty() {
        return Err(ApiError::InUse(Msg::new("added_after", format!("added after {}", parents.join(", "))).with("workouts", parents)));
    }
    lib.delete_workout(id).await?;
    Ok(())
}

// ── Rotation ───────────────────────────────────────────────────────────────

async fn get_rotations(State(s): State<AppState>, user: CurrentUser) -> ApiResult<Json<Rotations>> {
    Ok(Json(Library::new(s.store.as_ref(), &user.username).rotations().await?))
}

/// Body of `PUT /rotations/:id`: the rotation (its id is the path) and whether to make it active.
#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub(crate) struct RotationInput {
    name: String,
    pub(crate) order: Vec<String>,
    /// Sent when the user picks the next workout or the order changes. Left out: the stored pointer stays (a
    /// page opened before a session moved it on can't put it back), or the first workout of a new order.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) pointer: Option<usize>,
    #[serde(default)]
    active: bool,
}

/// Creates or replaces one rotation; the others (their pointers included) stay as stored, so a page
/// with an older copy of them can't put it back.
async fn put_rotation(
    State(s): State<AppState>,
    user: CurrentUser,
    Path(id): Path<String>,
    Strict(input): Strict<RotationInput>,
) -> ApiResult<Json<Rotations>> {
    Ok(Json(save_rotation(&Library::new(s.store.as_ref(), &user.username), id, input).await?))
}

pub(crate) async fn save_rotation(lib: &Library<'_>, id: String, input: RotationInput) -> ApiResult<Rotations> {
    check_id(&id)?;
    let workouts = lib.workouts().await?;
    let r = Rotation { id, name: input.name, order: input.order, pointer: input.pointer.unwrap_or(0) };
    r.validate(|w| workouts.iter().any(|x| x.id == w)).map_err(ApiError::BadRequest)?;
    let set = lib
        .change_rotations(|set| {
            if set.rotations.len() >= MAX_ROTATIONS && !set.rotations.iter().any(|x| x.id == r.id) {
                return Err(ApiError::BadRequest(rotations_max()));
            }
            let mut r = r.clone();
            if input.pointer.is_none() {
                // read again on each try: the pointer as stored now, if the order is the same
                let kept = set.rotations.iter().find(|x| x.id == r.id && x.order == r.order).map(|x| x.pointer);
                r.pointer = kept.unwrap_or(0);
            }
            set.upsert(r, input.active);
            Ok(true)
        })
        .await?;
    Ok(set)
}

async fn delete_rotation(State(s): State<AppState>, user: CurrentUser, Path(id): Path<String>) -> ApiResult<Json<Rotations>> {
    check_id(&id)?;
    Ok(Json(remove_rotation(&Library::new(s.store.as_ref(), &user.username), &id).await?))
}

pub(crate) async fn remove_rotation(lib: &Library<'_>, id: &str) -> ApiResult<Rotations> {
    let set = lib
        .change_rotations(|set| {
            if !set.rotations.iter().any(|r| r.id == id) {
                return Err(ApiError::NotFound);
            }
            if !set.remove(id) {
                return Err(ApiError::InUse(Msg::new("last_rotation", "the last rotation can't be deleted")));
            }
            Ok(true)
        })
        .await?;
    Ok(set)
}

async fn activate_rotation(State(s): State<AppState>, user: CurrentUser, Path(id): Path<String>) -> ApiResult<Json<Rotations>> {
    check_id(&id)?;
    let lib = Library::new(s.store.as_ref(), &user.username);
    let set = lib
        .change_rotations(|set| {
            if !set.rotations.iter().any(|r| r.id == id) {
                return Err(ApiError::NotFound);
            }
            if set.active == id {
                return Ok(false);
            }
            set.active = id.clone();
            Ok(true)
        })
        .await?;
    Ok(Json(set))
}
