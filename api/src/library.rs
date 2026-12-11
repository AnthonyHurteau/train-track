//! Data access for exercises, workouts and the rotation, plus first-run seeding
//! of the program from `seed/program.json`.

use crate::auth::user_pk;
use crate::model::{Exercise, Rotation, Workout};
use crate::store::{now_secs, Item, PutMode, Store, StoreError};
use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use serde_json::Value;

pub const EX_PREFIX: &str = "EX#";
pub const WO_PREFIX: &str = "WO#";
const ROTATION_SK: &str = "ROT";
const SEED_SK: &str = "SEED";

pub fn to_item<T: Serialize>(pk: &str, sk: &str, value: &T) -> Result<Item, StoreError> {
    let Value::Object(mut m) = serde_json::to_value(value).map_err(anyhow::Error::from)? else {
        return Err(StoreError::Other(anyhow::anyhow!("expected an object")));
    };
    m.insert("pk".into(), pk.into());
    m.insert("sk".into(), sk.into());
    Ok(m)
}

pub fn from_item<T: DeserializeOwned>(mut item: Item) -> Result<T, StoreError> {
    item.remove("pk");
    item.remove("sk");
    serde_json::from_value(Value::Object(item)).map_err(|e| StoreError::Other(anyhow::anyhow!("corrupt item: {e}")))
}

pub struct Library<'a> {
    store: &'a dyn Store,
    pk: String,
}

impl<'a> Library<'a> {
    pub fn new(store: &'a dyn Store, username: &str) -> Self {
        Self { store, pk: user_pk(username) }
    }

    async fn list<T: DeserializeOwned>(&self, prefix: &str) -> Result<Vec<T>, StoreError> {
        self.store.query(&self.pk, prefix).await?.into_iter().map(from_item).collect()
    }

    async fn get<T: DeserializeOwned>(&self, sk: &str) -> Result<Option<T>, StoreError> {
        self.store.get(&self.pk, sk).await?.map(from_item).transpose()
    }

    pub async fn exercises(&self) -> Result<Vec<Exercise>, StoreError> {
        let mut v: Vec<Exercise> = self.list(EX_PREFIX).await?;
        v.sort_by_cached_key(|e| e.name.to_lowercase());
        Ok(v)
    }

    pub async fn exercise(&self, id: &str) -> Result<Option<Exercise>, StoreError> {
        self.get(&format!("{EX_PREFIX}{id}")).await
    }

    pub async fn put_exercise(&self, e: &Exercise, mode: PutMode) -> Result<(), StoreError> {
        self.store.put(to_item(&self.pk, &format!("{EX_PREFIX}{}", e.id), e)?, mode).await
    }

    pub async fn delete_exercise(&self, id: &str) -> Result<(), StoreError> {
        self.store.delete(&self.pk, &format!("{EX_PREFIX}{id}")).await
    }

    pub async fn workouts(&self) -> Result<Vec<Workout>, StoreError> {
        let mut v: Vec<Workout> = self.list(WO_PREFIX).await?;
        v.sort_by(|a, b| a.key.cmp(&b.key).then_with(|| a.name.cmp(&b.name)));
        Ok(v)
    }

    pub async fn workout(&self, id: &str) -> Result<Option<Workout>, StoreError> {
        self.get(&format!("{WO_PREFIX}{id}")).await
    }

    pub async fn put_workout(&self, w: &Workout, mode: PutMode) -> Result<(), StoreError> {
        self.store.put(to_item(&self.pk, &format!("{WO_PREFIX}{}", w.id), w)?, mode).await
    }

    pub async fn delete_workout(&self, id: &str) -> Result<(), StoreError> {
        self.store.delete(&self.pk, &format!("{WO_PREFIX}{id}")).await
    }

    pub async fn rotation(&self) -> Result<Rotation, StoreError> {
        Ok(self.get(ROTATION_SK).await?.unwrap_or_default())
    }

    pub async fn put_rotation(&self, r: &Rotation, mode: PutMode) -> Result<(), StoreError> {
        self.store.put(to_item(&self.pk, ROTATION_SK, r)?, mode).await
    }
}

#[derive(Deserialize)]
pub struct Program {
    pub version: u32,
    pub exercises: Vec<Exercise>,
    pub workouts: Vec<Workout>,
    pub rotation: Rotation,
}

pub fn seed_program() -> Program {
    serde_json::from_str(include_str!("../seed/program.json")).expect("seed/program.json is valid")
}

fn ignore_exists(r: Result<(), StoreError>) -> Result<(), StoreError> {
    match r {
        Err(StoreError::ConditionFailed) => Ok(()),
        other => other,
    }
}

/// Seed the program once per user. Never overwrites: items that already exist
/// (e.g. from a half-finished earlier run) are kept, and the marker is written last.
pub async fn ensure_program(store: &dyn Store, username: &str) -> Result<(), StoreError> {
    let pk = user_pk(username);
    if store.get(&pk, SEED_SK).await?.is_some() {
        return Ok(());
    }
    let lib = Library::new(store, username);
    let program = seed_program();
    let now = now_secs();
    for mut e in program.exercises {
        (e.created_at, e.updated_at) = (now, now);
        ignore_exists(lib.put_exercise(&e, PutMode::CreateOnly).await)?;
    }
    for mut w in program.workouts {
        (w.created_at, w.updated_at) = (now, now);
        ignore_exists(lib.put_workout(&w, PutMode::CreateOnly).await)?;
    }
    ignore_exists(lib.put_rotation(&program.rotation, PutMode::CreateOnly).await)?;
    let marker = serde_json::json!({ "pk": pk, "sk": SEED_SK, "version": program.version, "seededAt": now });
    let Value::Object(marker) = marker else { unreachable!() };
    ignore_exists(store.put(marker, PutMode::CreateOnly).await)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::{valid_id, Tracking};
    use crate::store::memory::MemoryStore;
    use std::collections::HashMap;

    #[test]
    fn seed_program_is_valid() {
        let p = seed_program();
        let tracking: HashMap<_, _> = p.exercises.iter().map(|e| (e.id.as_str(), e.tracking)).collect();
        assert_eq!(tracking.len(), p.exercises.len(), "exercise ids are unique");
        for e in &p.exercises {
            assert!(valid_id(&e.id), "{}", e.id);
            e.validate().unwrap_or_else(|err| panic!("{}: {err}", e.id));
        }
        let workout_ids: Vec<_> = p.workouts.iter().map(|w| w.id.as_str()).collect();
        for w in &p.workouts {
            assert!(valid_id(&w.id));
            w.validate(|id| tracking.get(id).copied()).unwrap_or_else(|err| panic!("{}: {err}", w.id));
            assert!(w.addons.iter().all(|a| workout_ids.contains(&a.as_str())));
        }
        p.rotation.validate(|id| workout_ids.contains(&id)).unwrap();
        assert_eq!(p.rotation.order, ["a", "b", "c", "b"]);

        // Every seeded exercise is used somewhere.
        for e in &p.exercises {
            assert!(p.workouts.iter().any(|w| w.exercise_ids().any(|id| id == e.id)), "{} unused", e.id);
        }
        // Spot-check the program against the PDF.
        let a = p.workouts.iter().find(|w| w.id == "a").unwrap();
        assert_eq!(a.addons, ["forearm"]);
        let main: Vec<_> = a.blocks.iter().filter(|b| b.rounds == 3).map(|b| b.items.len()).collect();
        assert_eq!(main, [2, 2, 2], "three supersets of two");
        assert_eq!(tracking["plank"], Tracking::Time);
    }

    #[tokio::test]
    async fn ensure_program_seeds_once_without_overwriting() {
        let store = MemoryStore::new();
        ensure_program(&store, "admin").await.unwrap();
        let lib = Library::new(&store, "admin");
        let n_ex = lib.exercises().await.unwrap().len();
        assert_eq!(n_ex, seed_program().exercises.len());
        assert_eq!(lib.workouts().await.unwrap().len(), 5);

        // User edits survive a re-run, and deleted items are not resurrected.
        let mut floor = lib.exercise("floor-press").await.unwrap().unwrap();
        floor.name = "My floor press".into();
        lib.put_exercise(&floor, PutMode::Overwrite).await.unwrap();
        lib.delete_exercise("gripper").await.unwrap();
        ensure_program(&store, "admin").await.unwrap();
        assert_eq!(lib.exercise("floor-press").await.unwrap().unwrap().name, "My floor press");
        assert!(lib.exercise("gripper").await.unwrap().is_none());
    }

    #[tokio::test]
    async fn ensure_program_completes_a_partial_seed() {
        let store = MemoryStore::new();
        let lib = Library::new(&store, "admin");
        let mut custom = seed_program().exercises.remove(0);
        custom.name = "Custom".into();
        lib.put_exercise(&custom, PutMode::Overwrite).await.unwrap();
        ensure_program(&store, "admin").await.unwrap();
        assert_eq!(lib.exercise(&custom.id).await.unwrap().unwrap().name, "Custom");
        assert_eq!(lib.exercises().await.unwrap().len(), seed_program().exercises.len());
    }

    #[tokio::test]
    async fn libraries_are_per_user() {
        let store = MemoryStore::new();
        ensure_program(&store, "admin").await.unwrap();
        assert!(Library::new(&store, "other").exercises().await.unwrap().is_empty());
        assert_eq!(Library::new(&store, "other").rotation().await.unwrap(), Rotation::default());
    }
}
