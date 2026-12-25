//! Data access for exercises, workouts and the rotation. Exercises: the built-in catalog
//! (`seed/program.json`, code) with each user's edits, plus their own. Workouts and the rotation: per
//! user, seeded from the same file on first sign-in.

use crate::auth::user_pk;
use crate::model::{Exercise, LegacyRotation, Rotations, Workout};
use crate::store::{now_secs, Cond, Item, PutMode, Store, StoreError};
use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::collections::HashMap;
use std::sync::OnceLock;

pub const EX_PREFIX: &str = "EX#";
pub const WO_PREFIX: &str = "WO#";
/// A user's edits to a built-in exercise: `{ fields: {<editable field>: value}, updatedAt }`.
pub const EDIT_PREFIX: &str = "EXO#";
const ROTATION_SK: &str = "ROT";
/// The rotations item's revision, one up each write (`change_rotations`).
const REV: &str = "rev";
const UPDATED_AT: &str = "updatedAt";
/// The start times of the last logs that moved the rotation on (`advance_for_log`).
const ADVANCED_BY: &str = "advancedBy";
const ADVANCED_KEPT: usize = 20;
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

    /// Every exercise: the catalog with this user's edits, then their own, by name.
    pub async fn exercises(&self) -> Result<Vec<Exercise>, StoreError> {
        let edits: HashMap<String, Item> = self
            .store
            .query(&self.pk, EDIT_PREFIX)
            .await?
            .into_iter()
            .filter_map(|it| Some((it.get("sk")?.as_str()?.strip_prefix(EDIT_PREFIX)?.to_owned(), it)))
            .collect();
        let mut v: Vec<Exercise> = catalog().iter().map(|base| with_edits(base, edits.get(&base.id))).collect();
        // own exercises (a stray copy of a built-in, from before the catalog, is ignored)
        v.extend(self.list::<Exercise>(EX_PREFIX).await?.into_iter().filter(|e| built_in(&e.id).is_none()));
        v.sort_by_cached_key(|e| e.name.to_lowercase());
        Ok(v)
    }

    pub async fn exercise(&self, id: &str) -> Result<Option<Exercise>, StoreError> {
        if let Some(base) = built_in(id) {
            let edits = self.store.get(&self.pk, &format!("{EDIT_PREFIX}{id}")).await?;
            return Ok(Some(with_edits(base, edits.as_ref())));
        }
        self.get(&format!("{EX_PREFIX}{id}")).await
    }

    /// Save one of the user's own exercises (a built-in is saved with `save_edits`).
    pub async fn put_exercise(&self, e: &Exercise, mode: PutMode) -> Result<(), StoreError> {
        debug_assert!(built_in(&e.id).is_none(), "built-ins are saved as edits");
        self.store.put(to_item(&self.pk, &format!("{EX_PREFIX}{}", e.id), e)?, mode).await
    }

    /// Replace one of the user's own exercises, only if it's still at version `read` (its `updatedAt`).
    pub async fn put_exercise_over(&self, e: &Exercise, read: i64) -> Result<(), StoreError> {
        debug_assert!(built_in(&e.id).is_none(), "built-ins are saved as edits");
        self.store.put_when(to_item(&self.pk, &format!("{EX_PREFIX}{}", e.id), e)?, &[Cond::Exists, Cond::is(UPDATED_AT, read)]).await
    }

    pub async fn delete_exercise(&self, id: &str) -> Result<(), StoreError> {
        self.store.delete(&self.pk, &format!("{EX_PREFIX}{id}")).await
    }

    /// Save `e` as this user's version of a built-in: only the fields that differ from the catalog are
    /// stored (none: an empty set, which reads as the catalog's). Returns the exercise as the user now sees
    /// it. Written only if the user's version is still `seen` (its `updatedAt` as shown) and unchanged
    /// since read here (`ConditionFailed` otherwise).
    pub async fn save_edits(&self, base: &Exercise, e: &Exercise, seen: i64) -> Result<Exercise, StoreError> {
        let edits = edits_of(base, e);
        let sk = format!("{EDIT_PREFIX}{}", base.id);
        let read = self.store.get(&self.pk, &sk).await?;
        if with_edits(base, read.as_ref()).updated_at != seen {
            return Err(StoreError::ConditionFailed);
        }
        let read_at = read.as_ref().and_then(|i| i.get(UPDATED_AT)).and_then(Value::as_i64).unwrap_or(0);
        if edits.is_empty() && read.is_none() {
            return Ok(base.clone());
        }
        // an empty set rather than a delete: the write stays conditional (a delete here would drop another
        // device's edit made meanwhile)
        let now = now_secs().max(read_at.max(base.updated_at) + 1);
        let mut item = Item::new();
        item.insert("pk".into(), self.pk.clone().into());
        item.insert("sk".into(), sk.into());
        item.insert("fields".into(), Value::Object(edits.clone()));
        item.insert(UPDATED_AT.into(), now.into());
        self.store.put_when(item, &[Cond::unchanged(UPDATED_AT, read.as_ref())]).await?;
        Ok(apply_edits(base, &edits, now))
    }

    /// Back to the catalog's version of a built-in.
    pub async fn reset_edits(&self, id: &str) -> Result<(), StoreError> {
        self.store.delete(&self.pk, &format!("{EDIT_PREFIX}{id}")).await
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

    /// Replace a workout, only if it's still at version `read` (its `updatedAt`).
    pub async fn put_workout_over(&self, w: &Workout, read: i64) -> Result<(), StoreError> {
        self.store.put_when(to_item(&self.pk, &format!("{WO_PREFIX}{}", w.id), w)?, &[Cond::Exists, Cond::is(UPDATED_AT, read)]).await
    }

    pub async fn delete_workout(&self, id: &str) -> Result<(), StoreError> {
        self.store.delete(&self.pk, &format!("{WO_PREFIX}{id}")).await
    }

    /// The user's rotations; none yet (or an empty legacy one) is an empty list with no active one.
    /// An item stored before there could be several reads as one rotation, "Main".
    pub async fn rotations(&self) -> Result<Rotations, StoreError> {
        parse_rotations(self.store.get(&self.pk, ROTATION_SK).await?)
    }

    pub async fn put_rotations(&self, r: &Rotations, mode: PutMode) -> Result<(), StoreError> {
        self.store.put(to_item(&self.pk, ROTATION_SK, r)?, mode).await
    }

    /// Reads the rotations, lets `change` change them (`Ok(false)`: nothing to write) and writes them
    /// back, as one step: the write lands only if nothing else wrote them since the read (their `rev`),
    /// else it all runs again on what is stored now. So a log advancing a pointer and a rotation saved at
    /// the same moment both stay. Returns the rotations as stored after.
    pub async fn change_rotations<E: From<StoreError>>(
        &self,
        mut change: impl FnMut(&mut Rotations) -> Result<bool, E>,
    ) -> Result<Rotations, E> {
        self.change_rotations_with(|set, _| change(set)).await
    }

    /// Moves the active rotation on if `workout_id` was due, for the log started at `started_at`: once
    /// only, however often it is asked (a retry whose first answer was lost asks again). The item keeps
    /// the last logs that moved it on (`ADVANCED_BY`), in the same write as the move.
    pub async fn advance_for_log(&self, workout_id: &str, started_at: i64) -> Result<Rotations, StoreError> {
        self.change_rotations_with(|set, by| {
            if by.contains(&started_at) || !set.active_mut().is_some_and(|r| r.advance_past(workout_id)) {
                return Ok(false);
            }
            by.push(started_at);
            let n = by.len();
            by.drain(..n.saturating_sub(ADVANCED_KEPT));
            Ok(true)
        })
        .await
    }

    /// `change_rotations`, with the logs that advanced them (stored beside them, not part of the API's).
    async fn change_rotations_with<E: From<StoreError>>(
        &self,
        mut change: impl FnMut(&mut Rotations, &mut Vec<i64>) -> Result<bool, E>,
    ) -> Result<Rotations, E> {
        for _ in 0..8 {
            let read = self.store.get(&self.pk, ROTATION_SK).await?;
            let rev = read.as_ref().and_then(|i| i.get(REV)).and_then(Value::as_i64).unwrap_or(0);
            let mut by: Vec<i64> = read
                .as_ref()
                .and_then(|i| i.get(ADVANCED_BY))
                .and_then(Value::as_array)
                .map(|a| a.iter().filter_map(Value::as_i64).collect())
                .unwrap_or_default();
            let mut set = parse_rotations(read.clone())?;
            if !change(&mut set, &mut by)? {
                return Ok(set);
            }
            let mut item = to_item(&self.pk, ROTATION_SK, &set)?;
            item.insert(REV.into(), (rev + 1).into());
            if !by.is_empty() {
                item.insert(ADVANCED_BY.into(), by.into());
            }
            let unchanged = if read.is_some() { Cond::unchanged(REV, read.as_ref()) } else { Cond::Missing };
            match self.store.put_when(item, &[unchanged]).await {
                Ok(()) => return Ok(set),
                Err(StoreError::ConditionFailed) => continue,
                Err(e) => return Err(e.into()),
            }
        }
        Err(StoreError::Other(anyhow::anyhow!("rotations: too many concurrent writes")).into())
    }
}

fn parse_rotations(item: Option<Item>) -> Result<Rotations, StoreError> {
    #[derive(Deserialize)]
    #[serde(untagged)]
    enum Stored {
        Current(Rotations),
        Legacy(LegacyRotation),
    }
    let Some(mut item) = item else { return Ok(Rotations { active: String::new(), rotations: vec![] }) };
    item.remove(REV);
    item.remove(ADVANCED_BY);
    Ok(match from_item::<Stored>(item)? {
        Stored::Current(r) => r,
        Stored::Legacy(r) if !r.order.is_empty() => r.into(),
        Stored::Legacy(_) => Rotations { active: String::new(), rotations: vec![] },
    })
}

#[derive(Deserialize)]
pub struct Program {
    pub exercises: Vec<Exercise>,
    pub workouts: Vec<Workout>,
    pub rotation: LegacyRotation,
}

pub fn seed_program() -> Program {
    serde_json::from_str(include_str!("../seed/program.json")).expect("seed/program.json is valid")
}

/// The built-in exercises: code, shipped with each deploy and the same for every user (like their
/// animations in the web app). Users' changes to them are stored apart (`EXO#<id>`, see `Library`), so a
/// fix to the catalog reaches everyone on the next deploy, except in the fields they changed themselves.
pub fn catalog() -> &'static [Exercise] {
    static CATALOG: OnceLock<Vec<Exercise>> = OnceLock::new();
    CATALOG.get_or_init(|| {
        seed_program()
            .exercises
            .into_iter()
            .map(|mut e| {
                e.built_in = true;
                e
            })
            .collect()
    })
}

pub fn built_in(id: &str) -> Option<&'static Exercise> {
    catalog().iter().find(|e| e.id == id)
}

/// The fields a user may change on a built-in exercise (camelCase, as stored).
const EDITABLE: &[&str] = &["name", "description", "cues", "muscles", "tracking", "perSide", "equipment", "animation", "status"];

fn as_object(e: &Exercise) -> Map<String, Value> {
    match serde_json::to_value(e) {
        Ok(Value::Object(m)) => m,
        _ => unreachable!("an exercise serializes to an object"),
    }
}

/// The editable fields where `e` differs from the catalog's `base`.
pub fn edits_of(base: &Exercise, e: &Exercise) -> Map<String, Value> {
    let (base, mine) = (as_object(base), as_object(e));
    EDITABLE
        .iter()
        .filter_map(|&k| {
            let v = mine.get(k).cloned().unwrap_or(Value::Null);
            (base.get(k).unwrap_or(&Value::Null) != &v).then(|| (k.to_owned(), v))
        })
        .collect()
}

/// `base` with the user's `edits` on top. An edit that no longer fits (a field changed type in a later
/// catalog) is dropped rather than breaking the library.
pub fn apply_edits(base: &Exercise, edits: &Map<String, Value>, updated_at: i64) -> Exercise {
    let mut out = base.clone();
    for (k, v) in edits.iter().filter(|(k, _)| EDITABLE.contains(&k.as_str())) {
        let mut m = as_object(&out);
        m.insert(k.clone(), v.clone());
        if let Ok(e) = serde_json::from_value::<Exercise>(Value::Object(m)) {
            out = e;
        }
    }
    out.built_in = true;
    let changed = edits_of(base, &out);
    out.edited = !changed.is_empty();
    if out.edited {
        out.updated_at = updated_at;
    }
    // a field the user changed reads as they typed it, in every language
    out.fr = base
        .fr
        .clone()
        .map(|mut fr| {
            changed.keys().for_each(|k| fr.without(k));
            fr
        })
        .filter(|fr| !fr.is_empty());
    out
}

fn with_edits(base: &Exercise, item: Option<&Item>) -> Exercise {
    match item.and_then(|it| it.get("fields")).and_then(Value::as_object) {
        Some(fields) => apply_edits(base, fields, item.and_then(|it| it.get("updatedAt")).and_then(Value::as_i64).unwrap_or(0)),
        None => base.clone(),
    }
}

fn ignore_exists(r: Result<(), StoreError>) -> Result<(), StoreError> {
    match r {
        Err(StoreError::ConditionFailed) => Ok(()),
        other => other,
    }
}

/// Give a user the starting program once: its workouts and rotation (their own data from then on; the
/// exercises are the catalog). Never overwrites: items that already exist (e.g. from a half-finished
/// earlier run) are kept, and the marker is written last.
pub async fn ensure_program(store: &dyn Store, username: &str) -> Result<(), StoreError> {
    let pk = user_pk(username);
    if store.get(&pk, SEED_SK).await?.is_some() {
        return Ok(());
    }
    let lib = Library::new(store, username);
    let program = seed_program();
    let now = now_secs();
    for mut w in program.workouts {
        (w.created_at, w.updated_at) = (now, now);
        ignore_exists(lib.put_workout(&w, PutMode::CreateOnly).await)?;
    }
    ignore_exists(lib.put_rotations(&program.rotation.into(), PutMode::CreateOnly).await)?;
    let marker = serde_json::json!({ "pk": pk, "sk": SEED_SK, "seededAt": now });
    let Value::Object(marker) = marker else { unreachable!() };
    ignore_exists(store.put(marker, PutMode::CreateOnly).await)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::{valid_id, Muscle, Tracking};
    use crate::store::memory::MemoryStore;
    use serde_json::json;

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
        let rotations = Rotations::from(p.rotation);
        rotations.validate(|id| workout_ids.contains(&id)).unwrap();
        assert_eq!(rotations.rotations[0].order, ["a", "b", "c", "b"]);

        // Every catalog exercise is used by a seed workout, except those only other programs use.
        const CATALOG_ONLY: [&str; 11] = [
            "glute-bridge", "single-leg-glute-bridge", "hip-thrust", "incline-push-up", "reverse-crunch", "hollow-hold", "bird-dog", "side-lying-leg-raise",
            "ab-wheel-rollout", "standing-ab-wheel-rollout", "ab-wheel-plank",
        ];
        for e in &p.exercises {
            let used = p.workouts.iter().any(|w| w.exercise_ids().any(|id| id == e.id));
            assert_eq!(used, !CATALOG_ONLY.contains(&e.id.as_str()), "{}: used by a seed workout?", e.id);
        }
        // Spot-check the program against the PDF.
        let a = p.workouts.iter().find(|w| w.id == "a").unwrap();
        assert_eq!(a.addons, ["forearm"]);
        let main: Vec<_> = a.blocks.iter().filter(|b| b.rounds == 3).map(|b| b.items.len()).collect();
        assert_eq!(main, [2, 2, 2], "three supersets of two");
        assert_eq!(tracking["plank"], Tracking::Time);
    }

    #[tokio::test]
    async fn ensure_program_seeds_workouts_once_without_overwriting() {
        let store = MemoryStore::new();
        ensure_program(&store, "admin").await.unwrap();
        let lib = Library::new(&store, "admin");
        assert_eq!(lib.workouts().await.unwrap().len(), 5);
        assert!(store.query(&user_pk("admin"), EX_PREFIX).await.unwrap().is_empty(), "exercises are not copied");

        // User edits survive a re-run, and deleted items are not resurrected.
        let mut a = lib.workout("a").await.unwrap().unwrap();
        a.name = "My push".into();
        lib.put_workout(&a, PutMode::Overwrite).await.unwrap();
        lib.delete_workout("forearm").await.unwrap();
        ensure_program(&store, "admin").await.unwrap();
        assert_eq!(lib.workout("a").await.unwrap().unwrap().name, "My push");
        assert!(lib.workout("forearm").await.unwrap().is_none());
    }

    #[tokio::test]
    async fn every_user_sees_the_catalog() {
        let store = MemoryStore::new();
        for user in ["admin", "never-seeded"] {
            let got = Library::new(&store, user).exercises().await.unwrap();
            assert_eq!(got.len(), catalog().len());
            assert!(got.iter().all(|e| e.built_in && !e.edited));
        }
        assert!(catalog().iter().all(|e| e.built_in));
    }

    #[tokio::test]
    async fn edits_to_a_built_in_store_only_the_changed_fields() {
        let store = MemoryStore::new();
        let lib = Library::new(&store, "admin");
        let base = built_in("dead-bug").unwrap();
        let mut mine = base.clone();
        mine.name = "My dead bug".into();
        mine.muscles.helps = vec![Muscle::LowerBack];
        let saved = lib.save_edits(base, &mine, base.updated_at).await.unwrap();
        assert!(saved.built_in && saved.edited);
        assert_eq!((saved.name.as_str(), &saved.muscles.helps), ("My dead bug", &vec![Muscle::LowerBack]));

        let item = store.get(&user_pk("admin"), "EXO#dead-bug").await.unwrap().unwrap();
        let mut keys: Vec<_> = item["fields"].as_object().unwrap().keys().cloned().collect();
        keys.sort();
        assert_eq!(keys, ["muscles", "name"]);
        assert_eq!(lib.exercise("dead-bug").await.unwrap().unwrap(), saved);
        let listed = lib.exercises().await.unwrap();
        assert_eq!(listed.iter().filter(|e| e.id == "dead-bug").collect::<Vec<_>>(), [&saved]);

        // other users still see the catalog's
        assert_eq!(Library::new(&store, "other").exercise("dead-bug").await.unwrap().unwrap(), *base);

        // from the version before that save: refused (another device's edit is kept)
        assert!(matches!(lib.save_edits(base, base, base.updated_at).await, Err(StoreError::ConditionFailed)));

        // saving it back as the catalog's leaves no edits (an empty set, written on the same condition)
        let back = lib.save_edits(base, base, saved.updated_at).await.unwrap();
        assert!(!back.edited);
        let item = store.get(&user_pk("admin"), "EXO#dead-bug").await.unwrap().unwrap();
        assert_eq!(item["fields"], serde_json::json!({}));
        assert_eq!(lib.exercise("dead-bug").await.unwrap().unwrap(), *base);
        // and from there it can be edited again
        assert!(lib.save_edits(base, &mine, back.updated_at).await.unwrap().edited);
    }

    #[test]
    fn every_built_in_has_its_french() {
        for e in catalog() {
            let fr = e.fr.as_ref().unwrap_or_else(|| panic!("{}: no fr", e.id));
            let (name, description, cues) = (fr.name.as_deref(), fr.description.as_deref(), fr.cues.as_deref());
            let (Some(name), Some(description), Some(cues)) = (name, description, cues) else {
                panic!("{}: fr needs a name, a description and cues", e.id)
            };
            // the same rules as the English (a user's edit of it must save)
            let mut as_fr = e.clone();
            (as_fr.name, as_fr.description, as_fr.cues) = (name.into(), description.into(), cues.to_vec());
            as_fr.validate().unwrap_or_else(|err| panic!("{}: fr: {err}", e.id));
            assert_eq!(cues.len(), e.cues.len(), "{}: a French cue for each English one", e.id);
            assert!(!description.is_empty() || e.description.is_empty(), "{}", e.id);
            for text in [name, description].into_iter().chain(cues.iter().map(String::as_str)) {
                assert!(!text.contains('\''), "{}: typographic apostrophes (’) in {text:?}", e.id);
                assert!(!text.trim().is_empty() && text.trim() == text, "{}: {text:?}", e.id);
            }
        }
    }

    #[test]
    fn the_french_is_left_out_for_the_fields_the_user_changed() {
        let base = built_in("hammer-curl").unwrap();
        let full = base.fr.clone().unwrap();
        let mut mine = base.clone();
        mine.name = "Neutral curl".into();
        let got = apply_edits(base, &edits_of(base, &mine), 1);
        let fr = got.fr.clone().unwrap();
        assert_eq!((fr.name, fr.description, fr.cues), (None, full.description.clone(), full.cues.clone()));

        // a change elsewhere (muscles) keeps all of it
        let mut other = base.clone();
        other.muscles.helps = vec![Muscle::Grip];
        assert_eq!(apply_edits(base, &edits_of(base, &other), 1).fr, Some(full));

        // all three changed: none left
        mine.description = "Mine.".into();
        mine.cues = vec!["Mine".into()];
        assert_eq!(apply_edits(base, &edits_of(base, &mine), 1).fr, None);
    }

    #[test]
    fn a_catalog_fix_reaches_users_in_the_fields_they_did_not_change() {
        let mut old = built_in("lateral-raise").unwrap().clone();
        old.description = "Old words.".into();
        let mut mine = old.clone();
        mine.name = "Side raise".into();
        let edits = edits_of(&old, &mine);
        // the next deploy changes the description and the muscles
        let mut new = old.clone();
        new.description = "New words.".into();
        new.muscles.helps = vec![Muscle::Traps, Muscle::FrontDelts];
        let got = apply_edits(&new, &edits, 7);
        assert_eq!((got.name.as_str(), got.description.as_str()), ("Side raise", "New words."));
        assert_eq!(got.muscles, new.muscles);
        assert!(got.edited);
        assert_eq!(got.updated_at, 7);
    }

    #[test]
    fn edits_that_no_longer_fit_are_dropped() {
        let base = built_in("plank").unwrap();
        let mut edits = Map::new();
        edits.insert("tracking".into(), json!("someday"));
        edits.insert("name".into(), json!("Long plank"));
        edits.insert("id".into(), json!("not-editable"));
        let got = apply_edits(base, &edits, 1);
        assert_eq!((got.id.as_str(), got.name.as_str(), got.tracking), ("plank", "Long plank", base.tracking));
        // edits equal to the catalog (it caught up) don't count
        let same: Map<String, Value> = [("name".to_owned(), json!(base.name))].into_iter().collect();
        assert!(!apply_edits(base, &same, 1).edited);
    }

    #[tokio::test]
    async fn own_exercises_are_listed_with_the_catalog_and_a_stray_built_in_copy_is_ignored() {
        let store = MemoryStore::new();
        let lib = Library::new(&store, "admin");
        let mut own = built_in("plank").unwrap().clone();
        (own.id, own.name, own.built_in) = ("abc123".into(), "Wall sit".into(), false);
        lib.put_exercise(&own, PutMode::CreateOnly).await.unwrap();
        // a full copy saved before exercises became a catalog
        let mut stray = built_in("plank").unwrap().clone();
        stray.name = "Old copy".into();
        store.put(to_item(&user_pk("admin"), "EX#plank", &stray).unwrap(), PutMode::Overwrite).await.unwrap();

        let all = lib.exercises().await.unwrap();
        assert_eq!(all.len(), catalog().len() + 1);
        assert!(all.iter().any(|e| e.id == "abc123" && !e.built_in));
        assert!(!all.iter().any(|e| e.name == "Old copy"));
        assert_eq!(lib.exercise("plank").await.unwrap().unwrap().name, built_in("plank").unwrap().name);
    }

    #[test]
    fn seed_descriptions_stand_alone() {
        for e in seed_program().exercises {
            let d = e.description.to_lowercase();
            for word in ["same ", "like a biceps", "like the ", " a or ", " b or ", " c or ", "after a", "after b", "after c"] {
                assert!(!d.contains(word), "{}: {:?} refers elsewhere", e.id, e.description);
            }
        }
    }

    #[tokio::test]
    async fn libraries_are_per_user() {
        let store = MemoryStore::new();
        ensure_program(&store, "admin").await.unwrap();
        assert!(Library::new(&store, "other").workouts().await.unwrap().is_empty());
        assert!(Library::new(&store, "other").rotations().await.unwrap().rotations.is_empty());
        let admin = Library::new(&store, "admin").rotations().await.unwrap();
        assert_eq!((admin.active.as_str(), admin.rotations.len()), ("main", 1));
    }

    #[tokio::test]
    async fn a_rotation_stored_before_several_reads_as_main() {
        let store = MemoryStore::new();
        let item = |v: Value| match v {
            Value::Object(m) => m,
            _ => unreachable!(),
        };
        let lib = Library::new(&store, "admin");
        store.put(item(json!({"pk": user_pk("admin"), "sk": ROTATION_SK, "order": ["a", "b"], "pointer": 1})), PutMode::Overwrite).await.unwrap();
        let r = lib.rotations().await.unwrap();
        assert_eq!((r.active.as_str(), r.rotations[0].name.as_str(), r.rotations[0].pointer), ("main", "Main", 1));
        // an empty legacy rotation is no rotation
        store.put(item(json!({"pk": user_pk("admin"), "sk": ROTATION_SK, "order": [], "pointer": 0})), PutMode::Overwrite).await.unwrap();
        assert!(lib.rotations().await.unwrap().rotations.is_empty());
    }
}
