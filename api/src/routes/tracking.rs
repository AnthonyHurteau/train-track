//! Session logs and the plate inventory. All routes need a session.

use super::library::{check_base, json_len, next_version, stale_on_race, Strict};
use crate::auth::CurrentUser;
use crate::error::{ApiError, ApiResult};
use crate::library::Library;
use crate::model::text;
use crate::store::{now_secs, StoreError};
use crate::tracking::{PlateInventory, SessionLog, Tracking};
use crate::AppState;
use axum::extract::rejection::QueryRejection;
use axum::extract::{Path, Query, State};
use axum::http::StatusCode;
use axum::routing::{delete, get};
use axum::{Json, Router};
use serde::Deserialize;
use serde_json::{json, Value};

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/logs", get(list_logs).post(create_log))
        .route("/logs/{id}", delete(delete_log))
        .route("/equipment", get(get_inventory).put(put_inventory))
}

#[derive(Deserialize)]
struct ListQuery {
    limit: Option<usize>,
    /// A log's id: only logs older than it (the next page of a long history).
    before: Option<String>,
}

/// What a page of logs may take, under Lambda's 6 MB response (`json_len`: escaped once more), with room
/// for the rest of the response.
pub const LOGS_PAGE_BUDGET: usize = 5 * 1024 * 1024;

/// A page of logs, newest first. Shorter than `limit`: the history ends there, unless `x-more: true` says
/// the page was cut at `LOGS_PAGE_BUDGET` (ask for the next one `before` its last).
async fn list_logs(
    State(s): State<AppState>,
    user: CurrentUser,
    q: Result<Query<ListQuery>, QueryRejection>,
) -> ApiResult<([(&'static str, &'static str); 1], Json<Vec<SessionLog>>)> {
    // `limit=abc`: our JSON error, not axum's plain text
    let Query(q) = q.map_err(|_| ApiError::BadRequest("limit must be a whole number".into()))?;
    let limit = q.limit.unwrap_or(100).clamp(1, 500);
    let before = q.before.filter(|b| !b.is_empty());
    if before.as_deref().is_some_and(|b| b.len() > 20 || !b.bytes().all(|c| c.is_ascii_digit())) {
        return Err(ApiError::BadRequest("before must be a log id".into()));
    }
    let tracking = Tracking::new(s.store.as_ref(), &user.username);
    let (logs, more) = tracking.logs_within(limit, before.as_deref(), LOGS_PAGE_BUDGET, |l| json_len(l) + 1).await?;
    Ok(([("x-more", if more { "true" } else { "false" })], Json(logs)))
}

#[derive(Deserialize)]
struct CreateQuery {
    /// Move the active rotation on if this workout was the one due.
    #[serde(default)]
    advance: bool,
}

/// Saves a finished session. A retry of the same session (same `startedAt`) gets 409, after moving the
/// rotation on if the first attempt's didn't (`advance_for_log`: once only).
async fn create_log(
    State(s): State<AppState>,
    user: CurrentUser,
    Query(q): Query<CreateQuery>,
    Strict(mut log): Strict<SessionLog>,
) -> ApiResult<(StatusCode, Json<Value>)> {
    log.validate(now_secs()).map_err(ApiError::BadRequest)?;
    let lib = Library::new(s.store.as_ref(), &user.username);
    match lib.workout(&log.workout_id).await? {
        Some(w) => (log.workout_key, log.workout_name) = (w.key, w.name),
        // deleted (on another device) during the session: the log keeps the name it was started under
        None => {
            let named = text("workoutKey", &log.workout_key, 1, 3).and(text("workoutName", &log.workout_name, 1, 80));
            named.map_err(|_| ApiError::BadRequest("unknown workout".into()))?;
        }
    }
    // Exercise ids aren't looked up: a log outlives the exercises it names (one deleted during the session,
    // on another device, too), and `validate` already holds each to a valid id.
    log.id = format!("{:012}", log.started_at);
    let tracking = Tracking::new(s.store.as_ref(), &user.username);
    let saved = match tracking.put_log(&log).await {
        Ok(()) => true,
        Err(StoreError::ConditionFailed) => false,
        Err(e) => return Err(e.into()),
    };
    // a retry: only for the log already there (another session started the same second isn't this one)
    let same = saved || tracking.log(&log.id).await?.is_some_and(|l| l.workout_id == log.workout_id);
    let rotations = if q.advance && same { lib.advance_for_log(&log.workout_id, log.started_at).await? } else { lib.rotations().await? };
    if !saved {
        return Err(if same { ApiError::Conflict } else { ApiError::LogExists });
    }
    // `rotation` (the active one) for a page loaded before there could be several, still open over a deploy.
    let rotation = rotations.active().map(|r| json!({ "order": r.order, "pointer": r.pointer }));
    Ok((StatusCode::CREATED, Json(json!({ "log": log, "rotations": rotations, "rotation": rotation }))))
}

async fn delete_log(State(s): State<AppState>, user: CurrentUser, Path(id): Path<String>) -> ApiResult<StatusCode> {
    if id.len() != 12 || !id.bytes().all(|b| b.is_ascii_digit()) {
        return Err(ApiError::NotFound);
    }
    if Tracking::new(s.store.as_ref(), &user.username).delete_log(&id).await? {
        Ok(StatusCode::NO_CONTENT)
    } else {
        Err(ApiError::NotFound)
    }
}

async fn get_inventory(State(s): State<AppState>, user: CurrentUser) -> ApiResult<Json<PlateInventory>> {
    let mut inv = Tracking::new(s.store.as_ref(), &user.username).inventory().await?;
    // never saved: version 0, so a save made from this default is refused once another device has saved
    inv.updated_at.get_or_insert(0);
    Ok(Json(inv))
}

async fn put_inventory(
    State(s): State<AppState>,
    user: CurrentUser,
    Strict(inv): Strict<PlateInventory>,
) -> ApiResult<Json<PlateInventory>> {
    Ok(Json(save_inventory(&Tracking::new(s.store.as_ref(), &user.username), inv).await?))
}

/// Checks and saves the whole inventory, from the version it was made from (`updatedAt`; none: no check).
pub(crate) async fn save_inventory(t: &Tracking<'_>, mut inv: PlateInventory) -> ApiResult<PlateInventory> {
    inv.validate().map_err(ApiError::BadRequest)?;
    inv.plates.sort_by(|a, b| b.kg.total_cmp(&a.kg));
    let read = t.inventory().await?.updated_at;
    check_base(inv.updated_at, read.unwrap_or(0))?;
    inv.updated_at = Some(next_version(read.unwrap_or(0)));
    t.put_inventory_over(&inv, read).await.map_err(stale_on_race)?;
    Ok(inv)
}
