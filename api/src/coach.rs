//! `coach` (`src/bin/coach.rs`): an agent, run by the owner from this repo, reads any user's training and edits
//! their workouts, rotations and equipment. The saves are the routes' own (same checks, caps and stale-version guard).
//! Only the program, the equipment and the logs are read out: never `PROFILE` (its password hash) or sessions.

use crate::auth::user_pk;
use crate::error::ApiError;
use crate::library::{Library, EDIT_PREFIX, EX_PREFIX, WO_PREFIX};
use crate::model::{valid_id, Rotation, Rotations, Workout};
use crate::routes::library::{add_workout, remove_rotation, remove_workout, replace_workout, save_rotation, strict, RotationInput};
use crate::routes::tracking::save_inventory;
use crate::store::memory::MemoryStore;
use crate::store::{PutMode, Store};
use crate::tracking::{PlateInventory, Tracking, EQUIP_SK};
use crate::users::{PROFILE_SK, REGISTRY_PK};
use anyhow::{bail, ensure, Context};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

/// What to change, in this order (so a new workout can go in a rotation, and one taken out be deleted).
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase", default)]
pub struct Changes {
    /// Whole workouts. An `id` the user has: replaced, `updatedAt` as pulled (required: the version it was
    /// made from). Another `id`: created under it, without `updatedAt`.
    pub workouts: Vec<Value>,
    /// `{ id, name, order, active?, pointer?, was? }`. One the user has: replaced, `was` the rotation as pulled
    /// (required: refused if it changed since), and `pointer` too if the order changes (else they'd lose their
    /// place). Another `id`: created, without `was`.
    pub rotations: Vec<Value>,
    pub delete_rotations: Vec<String>,
    pub delete_workouts: Vec<String>,
    /// The whole equipment as pulled, edited, with its `updatedAt` (none: never saved, the default set).
    pub equipment: Option<PlateInventory>,
}

/// What `coach` can change of a user's.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Program {
    pub workouts: Vec<Workout>,
    pub rotations: Rotations,
    pub equipment: PlateInventory,
}

pub async fn users(store: &dyn Store) -> anyhow::Result<Vec<String>> {
    let items = store.query(REGISTRY_PK, "USER#").await?;
    Ok(items.iter().filter_map(|i| i.get("username")?.as_str().map(str::to_owned)).collect())
}

/// An unknown name would read as an empty account, and be written to.
pub async fn check_user(store: &dyn Store, user: &str) -> anyhow::Result<()> {
    if store.get(&user_pk(user), PROFILE_SK).await?.is_none() {
        bail!("no user {user:?} (known: {})", users(store).await?.join(", "));
    }
    Ok(())
}

pub async fn program(store: &dyn Store, user: &str) -> anyhow::Result<Program> {
    let lib = Library::new(store, user);
    Ok(Program { workouts: lib.workouts().await?, rotations: lib.rotations().await?, equipment: Tracking::new(store, user).inventory().await? })
}

/// Everything to plan with: the program, the exercises (what they are, not their text and animations), the
/// equipment and the last `logs` sessions, newest first.
pub async fn pull(store: &dyn Store, user: &str, logs: usize) -> anyhow::Result<Value> {
    check_user(store, user).await?;
    let Program { workouts, rotations, equipment } = program(store, user).await?;
    let exercises: Vec<Value> = Library::new(store, user)
        .exercises()
        .await?
        .iter()
        .map(|e| {
            json!({ "id": e.id, "name": e.name, "muscles": e.muscles, "tracking": e.tracking, "perSide": e.per_side,
                "equipment": e.equipment, "status": e.status, "builtIn": e.built_in })
        })
        .collect();
    let tracking = Tracking::new(store, user);
    Ok(json!({ "user": user, "workouts": workouts, "rotations": rotations, "exercises": exercises,
        "equipment": equipment, "logs": tracking.logs(logs, None).await? }))
}

/// Tries `changes` on a copy in memory: the program before and after, or why they'd be refused.
pub async fn rehearse(store: &dyn Store, user: &str, changes: &Changes) -> anyhow::Result<(Program, Program)> {
    check_user(store, user).await?;
    let copy = MemoryStore::new();
    for prefix in [WO_PREFIX, "ROT", EX_PREFIX, EDIT_PREFIX, EQUIP_SK] {
        for item in store.query(&user_pk(user), prefix).await? {
            copy.put(item, PutMode::Overwrite).await?;
        }
    }
    let before = program(&copy, user).await?;
    apply(&copy, user, changes).await?;
    Ok((before, program(&copy, user).await?))
}

/// Saves `changes`, one by one: `rehearse` first. An error (someone saved meanwhile) leaves the ones before it.
pub async fn apply(store: &dyn Store, user: &str, changes: &Changes) -> anyhow::Result<()> {
    let lib = Library::new(store, user);
    for raw in &changes.workouts {
        let id = id_of(raw)?;
        let base = raw.get("updatedAt").and_then(Value::as_i64);
        let w: Workout = strict(raw.clone()).map_err(|e| in_words(e, "workout", &id))?;
        let saved = match (lib.workout(&id).await?.is_some(), base) {
            (true, Some(_)) => replace_workout(&lib, id.clone(), w, base).await,
            (true, None) => bail!("workout {id}: exists; send its updatedAt to replace it"),
            (false, Some(_)) => bail!("workout {id}: not found; leave updatedAt out to create it"),
            (false, None) => add_workout(&lib, w).await,
        };
        saved.map_err(|e| in_words(e, "workout", &id))?;
    }
    for raw in &changes.rotations {
        let id = id_of(raw)?;
        let mut raw = raw.clone();
        let fields = raw.as_object_mut().context("a rotation is an object")?;
        fields.remove("id");
        let was: Option<Rotation> = fields.remove("was").map(serde_json::from_value).transpose().with_context(|| format!("rotation {id}: was"))?;
        let input: RotationInput = serde_json::from_value(raw).with_context(|| format!("rotation {id}"))?;
        match (lib.rotations().await?.rotations.into_iter().find(|r| r.id == id), was) {
            (Some(_), None) => bail!("rotation {id}: exists; send the pulled one as `was` to replace it"),
            (None, Some(_)) => bail!("rotation {id}: not found; leave `was` out to create it"),
            (Some(now), Some(was)) if now != was => bail!("rotation {id}: changed since it was pulled; pull again"),
            (Some(now), _) if now.order != input.order && input.pointer.is_none() => {
                bail!("rotation {id}: the order changes; send `pointer`, where the next workout now is")
            }
            _ => {}
        }
        save_rotation(&lib, id.clone(), input).await.map_err(|e| in_words(e, "rotation", &id))?;
    }
    for id in &changes.delete_rotations {
        remove_rotation(&lib, id).await.map_err(|e| in_words(e, "delete rotation", id))?;
    }
    for id in &changes.delete_workouts {
        remove_workout(&lib, id).await.map_err(|e| in_words(e, "delete workout", id))?;
    }
    if let Some(new) = &changes.equipment {
        let tracking = Tracking::new(store, user);
        // without a version the route saves over anything
        let made_from = PlateInventory { updated_at: Some(new.updated_at.unwrap_or(0)), ..new.clone() };
        save_inventory(&tracking, made_from).await.map_err(|e| in_words(e, "equipment", "save"))?;
    }
    Ok(())
}

/// What changed: each workout and rotation that differs, and the equipment, before and after (null: not there).
pub fn diff(before: &Program, after: &Program) -> Value {
    fn changed<T: PartialEq + Serialize>(a: &[T], b: &[T], id: impl Fn(&T) -> &str) -> Vec<Value> {
        let mut ids: Vec<&str> = a.iter().chain(b).map(&id).collect();
        ids.sort_unstable();
        ids.dedup();
        let find = |l: &[T], i: &str| l.iter().position(|x| id(x) == i);
        ids.into_iter()
            .map(|i| (i, find(a, i).map(|n| &a[n]), find(b, i).map(|n| &b[n])))
            .filter(|(_, x, y)| x != y)
            .map(|(i, x, y)| json!({ "id": i, "before": x, "after": y }))
            .collect()
    }
    let equipment = (before.equipment != after.equipment).then(|| json!({ "before": before.equipment, "after": after.equipment }));
    json!({
        "equipment": equipment,
        "workouts": changed(&before.workouts, &after.workouts, |w| &w.id),
        "rotations": changed(&before.rotations.rotations, &after.rotations.rotations, |r| &r.id),
        "activeRotation": { "before": before.rotations.active, "after": after.rotations.active },
    })
}

fn id_of(raw: &Value) -> anyhow::Result<String> {
    let id = raw.get("id").and_then(Value::as_str).unwrap_or_default();
    ensure!(valid_id(id), "each needs an id: 1 to 64 of a-z, 0-9 and '-' (got {id:?})");
    Ok(id.to_owned())
}

fn in_words(e: ApiError, what: &str, id: &str) -> anyhow::Error {
    match e {
        ApiError::Internal(e) => e.context(format!("{what} {id}")),
        ApiError::Stale => anyhow::anyhow!("{what} {id}: changed since it was pulled; pull again"),
        e => anyhow::anyhow!("{what} {id}: {e}"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::library::ensure_program;

    async fn sam() -> MemoryStore {
        let s = MemoryStore::new();
        let Value::Object(profile) = json!({ "pk": user_pk("sam"), "sk": PROFILE_SK, "username": "sam", "passwordHash": "SECRET" }) else { unreachable!() };
        s.put(profile, PutMode::Overwrite).await.unwrap();
        ensure_program(&s, "sam").await.unwrap();
        s
    }
    fn changes(v: Value) -> Changes {
        serde_json::from_value(v).unwrap()
    }
    async fn refused(s: &MemoryStore, v: Value) -> String {
        format!("{:#}", rehearse(s, "sam", &changes(v)).await.unwrap_err())
    }
    async fn main(s: &MemoryStore) -> Value {
        json!(program(s, "sam").await.unwrap().rotations.rotations[0])
    }
    fn mobility() -> Value {
        json!({ "id": "mobility", "key": "M", "name": "Mobility", "blocks": [
            { "kind": "main", "rounds": 2, "restSec": 30, "items": [{ "exerciseId": "plank", "durationSec": 30 }] }] })
    }

    #[tokio::test]
    async fn pulls_the_training_and_no_secret() {
        let s = sam().await;
        let v = pull(&s, "sam", 10).await.unwrap();
        assert_eq!(v["workouts"].as_array().unwrap().len(), 5);
        assert_eq!(v["rotations"]["active"], "main");
        assert!(v["exercises"][0].get("animation").is_none());
        assert!(!v.to_string().contains("SECRET"));
        assert!(pull(&s, "sma", 10).await.unwrap_err().to_string().contains("no user"));
        assert!(rehearse(&s, "sma", &Changes::default()).await.is_err());
    }

    #[tokio::test]
    async fn a_new_workout_into_the_rotation_rehearsed_then_applied() {
        let s = sam().await;
        let c = changes(json!({ "workouts": [mobility()], "rotations": [{ "id": "main", "name": "Main", "order": ["a", "mobility"], "pointer": 1, "was": main(&s).await }] }));
        let start = program(&s, "sam").await.unwrap();
        let (before, after) = rehearse(&s, "sam", &c).await.unwrap();
        assert_eq!(before, start);
        assert_eq!(program(&s, "sam").await.unwrap(), start, "a rehearsal writes nothing");
        let d = diff(&before, &after);
        assert_eq!((d["workouts"].as_array().unwrap().len(), &d["workouts"][0]["before"]), (1, &Value::Null));
        assert_eq!(d["rotations"][0]["after"]["order"], json!(["a", "mobility"]));
        apply(&s, "sam", &c).await.unwrap();
        assert_eq!(program(&s, "sam").await.unwrap().rotations, after.rotations);
        // out of the rotation, then deleted, in one go
        let c = changes(json!({ "rotations": [{ "id": "main", "name": "Main", "order": ["a"], "pointer": 0, "was": main(&s).await }], "deleteWorkouts": ["mobility"] }));
        apply(&s, "sam", &c).await.unwrap();
        assert!(!program(&s, "sam").await.unwrap().workouts.iter().any(|w| w.id == "mobility"));
    }

    #[tokio::test]
    async fn replaces_a_workout_only_from_its_current_version() {
        let s = sam().await;
        let mut a = serde_json::to_value(Library::new(&s, "sam").workout("a").await.unwrap().unwrap()).unwrap();
        a["name"] = "Push, harder".into();
        apply(&s, "sam", &changes(json!({ "workouts": [a] }))).await.unwrap();
        assert_eq!(Library::new(&s, "sam").workout("a").await.unwrap().unwrap().name, "Push, harder");
        assert!(refused(&s, json!({ "workouts": [a] })).await.contains("pull again"), "the version before");
        a.as_object_mut().unwrap().remove("updatedAt");
        assert!(refused(&s, json!({ "workouts": [a] })).await.contains("updatedAt"));
    }

    #[tokio::test]
    async fn a_rotation_keeps_the_users_place_and_their_own_changes() {
        let s = sam().await;
        let was = main(&s).await;
        let edit = |extra: Value| {
            let mut r = json!({ "id": "main", "name": "Main", "order": ["a", "b"] });
            r.as_object_mut().unwrap().extend(extra.as_object().unwrap().clone());
            json!({ "rotations": [r] })
        };
        assert!(refused(&s, edit(json!({ "pointer": 0 }))).await.contains("`was`"));
        assert!(refused(&s, edit(json!({ "was": was }))).await.contains("send `pointer`"));
        // a session logged since the pull moved it on
        Library::new(&s, "sam").advance_for_log("a", 1).await.unwrap();
        assert!(refused(&s, edit(json!({ "was": was, "pointer": 0 }))).await.contains("pull again"));
        // same order: a rename keeps the place
        let now = main(&s).await;
        let rename = json!({ "rotations": [{ "id": "main", "name": "Winter", "order": now["order"], "was": now }] });
        apply(&s, "sam", &changes(rename)).await.unwrap();
        assert_eq!((&main(&s).await["name"], &main(&s).await["pointer"]), (&json!("Winter"), &json!(1)));
        // a new one, made active
        apply(&s, "sam", &changes(json!({ "rotations": [{ "id": "trip", "name": "Trip", "order": ["c"], "active": true }] }))).await.unwrap();
        assert_eq!(program(&s, "sam").await.unwrap().rotations.active, "trip");
    }

    #[tokio::test]
    async fn a_hint_on_an_exercise() {
        let s = sam().await;
        let with = |hint: Value| {
            let mut m = mobility();
            m["blocks"][0]["items"][0]["hint"] = hint;
            json!({ "workouts": [m] })
        };
        let hint = json!({ "text": "Squeeze the glutes", "weightKg": 8.0, "since": 5 });
        apply(&s, "sam", &changes(with(hint.clone()))).await.unwrap();
        let pulled = pull(&s, "sam", 1).await.unwrap();
        let m = pulled["workouts"].as_array().unwrap().iter().find(|w| w["id"] == "mobility").unwrap();
        assert_eq!(m["blocks"][0]["items"][0]["hint"], hint);

        let s = sam().await;
        for bad in [json!({ "text": "", "since": 5 }), json!({ "text": "Go" }), json!({ "text": "Go", "since": 5, "weightKg": 501 }), json!({ "text": "Go", "since": 5, "kg": 8 }), json!({ "text": "Go", "since": 1_797_908_658_000_i64 }), json!({ "text": "x".repeat(201), "since": 5 })] {
            assert!(rehearse(&s, "sam", &changes(with(bad.clone()))).await.is_err(), "{bad}");
        }
    }

    #[tokio::test]
    async fn a_workout_in_both_languages() {
        let s = sam().await;
        let with = |fr: Value| {
            let mut m = mobility();
            m["fr"] = fr;
            json!({ "workouts": [m] })
        };
        let fr = json!({ "name": "Mobilité", "notes": "Doucement." });
        apply(&s, "sam", &changes(with(fr.clone()))).await.unwrap();
        let pulled = pull(&s, "sam", 1).await.unwrap();
        assert_eq!(pulled["workouts"].as_array().unwrap().iter().find(|w| w["id"] == "mobility").unwrap()["fr"], fr);
        let s = sam().await;
        let (_, after) = rehearse(&s, "sam", &changes(with(json!({})))).await.unwrap();
        assert_eq!(after.workouts.iter().find(|w| w.id == "mobility").unwrap().fr, None, "no words: none");
        for bad in [json!({ "name": "" }), json!({ "title": "x" }), json!({ "focus": "x".repeat(121) })] {
            assert!(rehearse(&s, "sam", &changes(with(bad.clone()))).await.is_err(), "{bad}");
        }
    }

    #[tokio::test]
    async fn adds_a_fixed_pair_to_the_equipment() {
        let s = sam().await;
        let pulled = pull(&s, "sam", 1).await.unwrap()["equipment"].clone();
        let with = |fixed: Value| {
            let mut e = pulled.clone();
            e["fixed"] = fixed;
            json!({ "equipment": e })
        };
        let c = changes(with(json!([{ "kg": 0.9, "count": 2 }])));
        let (before, after) = rehearse(&s, "sam", &c).await.unwrap();
        assert_eq!(program(&s, "sam").await.unwrap(), before, "a rehearsal writes nothing");
        assert_eq!((after.equipment.fixed.len(), &after.equipment.plates), (1, &before.equipment.plates));
        assert_eq!(diff(&before, &after)["equipment"]["after"]["fixed"][0]["kg"], 0.9);
        assert!(diff(&before, &before)["equipment"].is_null());
        apply(&s, "sam", &c).await.unwrap();
        assert_eq!(program(&s, "sam").await.unwrap().equipment.fixed, after.equipment.fixed);
        // made from the version before; not what the app takes
        assert!(refused(&s, with(json!([]))).await.contains("pull again"));
        assert!(refused(&sam().await, with(json!([{ "kg": 0, "count": 2 }]))).await.contains("fixed dumbbells"));
    }

    #[tokio::test]
    async fn refuses_what_the_app_would() {
        let s = sam().await;
        let mut m = mobility();
        m["blocks"][0]["items"][0]["exerciseId"] = "nope".into();
        assert!(refused(&s, json!({ "workouts": [m] })).await.contains("nope"));
        let mut m = mobility();
        m["bloks"] = json!([]);
        assert!(refused(&s, json!({ "workouts": [m] })).await.contains("bloks"));
        assert!(refused(&s, json!({ "deleteWorkouts": ["a"] })).await.contains("rotation"));
        assert!(refused(&s, json!({ "deleteRotations": ["main"] })).await.contains("last rotation"));
        assert!(refused(&s, json!({ "rotations": [{ "id": "main", "name": "Main", "order": ["zzz"], "pointer": 0, "was": main(&s).await }] })).await.contains("zzz"));
        assert!(refused(&s, json!({ "workouts": [{ "name": "x" }] })).await.contains("needs an id"));
        assert!(serde_json::from_value::<Changes>(json!({ "workout": [] })).is_err());
    }
}
