//! Training logs (`LOG#<startedAt>`) and the plate inventory (`EQUIP`).

use crate::auth::user_pk;
use crate::library::{from_item, to_item};
use crate::model::valid_id;
use crate::msg::Msg;
use crate::store::{Cond, PutMode, Store, StoreError};
use serde_json::Value;
use serde::{Deserialize, Serialize};

pub const LOG_PREFIX: &str = "LOG#";
pub const EQUIP_SK: &str = "EQUIP";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Side {
    Left,
    Right,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct LoggedSet {
    /// 1-based round of the block this set belongs to.
    pub round: u8,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reps: Option<u16>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub duration_sec: Option<u16>,
    /// Weight of one dumbbell. 0: a dumbbell exercise done without any weight, by choice.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub weight_kg: Option<f64>,
    /// Plates on each side of one dumbbell, largest first.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub plates_per_side: Vec<f64>,
    /// A fixed (non-modular) dumbbell of `weight_kg`: no plates.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub fixed: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub difficulty: Option<u8>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub side: Option<Side>,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub skipped: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct LogEntry {
    pub exercise_id: String,
    /// Index of the block in the workout at the time of logging.
    pub block: u8,
    pub sets: Vec<LoggedSet>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionLog {
    #[serde(default)]
    pub id: String,
    pub workout_id: String,
    /// Copied so history still reads well if the workout is renamed or deleted.
    #[serde(default)]
    pub workout_key: String,
    #[serde(default)]
    pub workout_name: String,
    pub started_at: i64,
    pub ended_at: i64,
    pub entries: Vec<LogEntry>,
}

const EARLIEST: i64 = 1_577_836_800; // 2020-01-01

/// A session left open for hours, or a device clock that is off: a retry won't help, so it gets its own words.
fn log_time(text: &str) -> Msg {
    Msg::new("log_time", text).with("hours", 6)
}

fn log_sets() -> Msg {
    Msg::new("log_sets", format!("a log has at most {MAX_LOG_SETS} sets")).with("max", MAX_LOG_SETS)
}

impl SessionLog {
    pub fn validate(&self, now: i64) -> Result<(), Msg> {
        if !valid_id(&self.workout_id) {
            return Err("bad workout id".into());
        }
        if self.started_at < EARLIEST || self.started_at > now + 300 {
            return Err(log_time("startedAt is out of range"));
        }
        if self.ended_at < self.started_at || self.ended_at - self.started_at > 6 * 3600 {
            return Err(log_time("endedAt must be after startedAt, within 6 hours"));
        }
        // no cap of its own past the sets' (each entry has one at least): a workout's 24 blocks × 8 items and
        // its add-ons log more than any fixed number of entries would allow
        if self.entries.is_empty() {
            return Err("a log has at least one entry".into());
        }
        if self.entries.len() > MAX_LOG_SETS {
            return Err(log_sets());
        }
        for e in &self.entries {
            if !valid_id(&e.exercise_id) {
                return Err("bad exercise id".into());
            }
            if e.sets.is_empty() || e.sets.len() > 40 {
                return Err("an entry has 1 to 40 sets".into());
            }
            for s in &e.sets {
                s.validate()?;
            }
        }
        if self.entries.iter().map(|e| e.sets.len()).sum::<usize>() > MAX_LOG_SETS {
            return Err(log_sets());
        }
        // a DynamoDB item is at most 400 KB (names included): well under it
        if serde_json::to_vec(self).map_or(true, |b| b.len() > MAX_LOG_BYTES) {
            return Err(Msg::new("log_large", "this log is too large"));
        }
        Ok(())
    }

    pub fn sk(&self) -> String {
        format!("{LOG_PREFIX}{:012}", self.started_at)
    }
}

impl LoggedSet {
    fn validate(&self) -> Result<(), Msg> {
        if !(1..=20).contains(&self.round) {
            return Err("round must be 1 to 20".into());
        }
        if self.reps.is_some_and(|r| r > 500) {
            return Err("reps must be at most 500".into());
        }
        if self.duration_sec.is_some_and(|d| d > 7200) {
            return Err("duration must be at most 7200 sec".into());
        }
        if self.weight_kg.is_some_and(|w| !w.is_finite() || !(0.0..=500.0).contains(&w)) {
            return Err("weight must be 0 to 500 kg".into());
        }
        if self.plates_per_side.iter().any(|p| !p.is_finite() || *p <= 0.0 || *p > 50.0) {
            return Err("plates: each up to 50 kg".into());
        }
        // the inventory allows more (100 of each size): a dumbbell loaded past this is refused in words
        if self.plates_per_side.len() > MAX_PLATES_PER_SIDE {
            let text = format!("at most {MAX_PLATES_PER_SIDE} plates per side");
            return Err(Msg::new("log_plates", text).with("max", MAX_PLATES_PER_SIDE));
        }
        if self.fixed && (self.weight_kg.is_none() || !self.plates_per_side.is_empty()) {
            return Err("a fixed dumbbell has a weight and no plates".into());
        }
        if self.difficulty.is_some_and(|d| d > 5) {
            return Err("difficulty must be 0 to 5".into());
        }
        if !self.skipped && self.reps.is_none() && self.duration_sec.is_none() {
            return Err("a set needs reps or a duration".into());
        }
        Ok(())
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct PlateCount {
    pub kg: f64,
    pub count: u16,
}


/// Plates on one side of one dumbbell, in a logged set.
pub const MAX_PLATES_PER_SIDE: usize = 20;
/// Sets in one log, all entries together (a long session is ~60).
pub const MAX_LOG_SETS: usize = 600;
/// One log's JSON (a DynamoDB item is at most 400 KB).
pub const MAX_LOG_BYTES: usize = 256 * 1024;
/// Logs read at a time for a page of `logs_within`.
const LOGS_CHUNK: usize = 50;

/// What the user owns to build dumbbells with.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct PlateInventory {
    /// Empty handle, one dumbbell.
    pub handle_kg: f64,
    /// Both collars of one dumbbell together.
    pub collars_kg: f64,
    pub dumbbells: u8,
    pub plates: Vec<PlateCount>,
    /// Fixed (non-modular) dumbbells: each weight and how many.
    #[serde(default)]
    pub fixed: Vec<PlateCount>,
    /// The version (set by the server on each save; none before the first). Sent back on a save: it must
    /// still be the stored one.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub updated_at: Option<i64>,
}

impl Default for PlateInventory {
    /// DOMYOS 20 kg set: 2 × 1.6 kg handles, 4 × 0.2 kg nuts, 8 × 1 kg, 4 × 2 kg.
    fn default() -> Self {
        Self {
            handle_kg: 1.6,
            collars_kg: 0.4,
            dumbbells: 2,
            plates: vec![PlateCount { kg: 2.0, count: 4 }, PlateCount { kg: 1.0, count: 8 }],
            fixed: vec![],
            updated_at: None,
        }
    }
}

impl PlateInventory {
    pub fn validate(&self) -> Result<(), Msg> {
        let ok = |v: f64, max: f64| v.is_finite() && (0.0..=max).contains(&v);
        if !ok(self.handle_kg, 30.0) || !ok(self.collars_kg, 10.0) {
            return Err(Msg::new("inventory_bar", "handle 0–30 kg, collars 0–10 kg").with("handle", 30).with("collars", 10));
        }
        if !(1..=4).contains(&self.dumbbells) {
            return Err(Msg::new("inventory_dumbbells", "1 to 4 dumbbells").with("max", 4));
        }
        if self.plates.len() > 12 {
            return Err(Msg::new("inventory_plate_sizes", "at most 12 plate sizes").with("max", 12));
        }
        let mut seen: Vec<f64> = vec![];
        for p in &self.plates {
            if !ok(p.kg, 50.0) || p.kg == 0.0 || p.count > 100 {
                return Err(Msg::new("inventory_plates", "plates: 0–50 kg, at most 100 of each").with("kg", 50).with("count", 100));
            }
            if seen.iter().any(|s| (s - p.kg).abs() < 1e-9) {
                return Err(Msg::new("inventory_plate_twice", "each plate size at most once"));
            }
            seen.push(p.kg);
        }
        if self.fixed.len() > 30 {
            return Err(Msg::new("inventory_fixed_sizes", "at most 30 fixed dumbbell weights").with("max", 30));
        }
        let mut seen: Vec<f64> = vec![];
        for f in &self.fixed {
            if !ok(f.kg, 100.0) || f.kg == 0.0 || f.count > 10 {
                return Err(Msg::new("inventory_fixed", "fixed dumbbells: 0–100 kg, at most 10 of each").with("kg", 100).with("count", 10));
            }
            if seen.iter().any(|s| (s - f.kg).abs() < 1e-9) {
                return Err(Msg::new("inventory_fixed_twice", "each fixed dumbbell weight at most once"));
            }
            seen.push(f.kg);
        }
        Ok(())
    }
}

pub struct Tracking<'a> {
    store: &'a dyn Store,
    pk: String,
}

impl<'a> Tracking<'a> {
    pub fn new(store: &'a dyn Store, username: &str) -> Self {
        Self { store, pk: user_pk(username) }
    }

    /// The newest `limit` logs, newest first; with `before` (a log's id), only older ones: the next page.
    pub async fn logs(&self, limit: usize, before: Option<&str>) -> Result<Vec<SessionLog>, StoreError> {
        let below = before.map(|id| format!("{LOG_PREFIX}{id}"));
        self.store.query_last(&self.pk, LOG_PREFIX, below.as_deref(), limit).await?.into_iter().map(from_item).collect()
    }

    /// `logs`, cut short once they'd take more than `budget` (by `size`; the first one always comes): read
    /// `LOGS_CHUNK` at a time, so big logs are never all in memory. `true` = cut short: there may be more.
    pub async fn logs_within(
        &self,
        limit: usize,
        before: Option<&str>,
        budget: usize,
        size: impl Fn(&SessionLog) -> usize,
    ) -> Result<(Vec<SessionLog>, bool), StoreError> {
        let mut out: Vec<SessionLog> = Vec::new();
        let mut used = 0;
        let mut below = before.map(str::to_owned);
        while out.len() < limit {
            let want = (limit - out.len()).min(LOGS_CHUNK);
            let chunk = self.logs(want, below.as_deref()).await?;
            let last = chunk.len() < want;
            for log in chunk {
                let n = size(&log);
                if !out.is_empty() && used + n > budget {
                    return Ok((out, true));
                }
                used += n;
                below = Some(log.id.clone());
                out.push(log);
            }
            if last {
                break;
            }
        }
        Ok((out, false))
    }

    pub async fn put_log(&self, log: &SessionLog) -> Result<(), StoreError> {
        self.store.put(to_item(&self.pk, &log.sk(), log)?, PutMode::CreateOnly).await
    }

    pub async fn log(&self, id: &str) -> Result<Option<SessionLog>, StoreError> {
        self.store.get(&self.pk, &format!("{LOG_PREFIX}{id}")).await?.map(from_item).transpose()
    }

    pub async fn delete_log(&self, id: &str) -> Result<bool, StoreError> {
        let sk = format!("{LOG_PREFIX}{id}");
        if self.store.get(&self.pk, &sk).await?.is_none() {
            return Ok(false);
        }
        self.store.delete(&self.pk, &sk).await?;
        Ok(true)
    }

    pub async fn inventory(&self) -> Result<PlateInventory, StoreError> {
        Ok(self.store.get(&self.pk, EQUIP_SK).await?.map(from_item).transpose()?.unwrap_or_default())
    }

    /// Replace the inventory, only if it's still at version `read` (none: never saved).
    pub async fn put_inventory_over(&self, inv: &PlateInventory, read: Option<i64>) -> Result<(), StoreError> {
        let at = read.map_or(Value::Null, Value::from);
        self.store.put_when(to_item(&self.pk, EQUIP_SK, inv)?, &[Cond::Is("updatedAt".into(), at)]).await
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{json, Value};

    const NOW: i64 = 1_800_000_000;

    fn log(patch: Value) -> SessionLog {
        let mut v = json!({"workoutId": "a", "startedAt": NOW - 3000, "endedAt": NOW,
            "entries": [{"exerciseId": "floor-press", "block": 1,
                "sets": [{"round": 1, "reps": 12, "weightKg": 8.0, "platesPerSide": [2.0, 1.0], "difficulty": 3}]}]});
        for (k, val) in patch.as_object().unwrap() {
            v[k] = val.clone();
        }
        serde_json::from_value(v).unwrap()
    }

    fn with_set(set: Value) -> SessionLog {
        log(json!({"entries": [{"exerciseId": "x", "block": 0, "sets": [set]}]}))
    }

    #[test]
    fn valid_log_round_trips() {
        let l = log(json!({}));
        l.validate(NOW).unwrap();
        let v = serde_json::to_value(&l).unwrap();
        assert_eq!(v["entries"][0]["sets"][0], json!({"round": 1, "reps": 12, "weightKg": 8.0, "platesPerSide": [2.0, 1.0], "difficulty": 3}));
        assert_eq!(l.sk(), format!("LOG#00{}", NOW - 3000));
    }

    #[test]
    fn log_rejects_bad_input() {
        for patch in [
            json!({"workoutId": "Bad"}),
            json!({"startedAt": 100}),
            json!({"startedAt": NOW + 3600, "endedAt": NOW + 3700}),
            json!({"endedAt": NOW - 4000}),
            json!({"endedAt": NOW + 7 * 3600}),
            json!({"entries": []}),
        ] {
            assert!(log(patch.clone()).validate(NOW).is_err(), "{patch}");
        }
        for set in [
            json!({"round": 0, "reps": 1}),
            json!({"round": 1}),
            json!({"round": 1, "reps": 501}),
            json!({"round": 1, "reps": 5, "difficulty": 6}),
            json!({"round": 1, "reps": 5, "weightKg": -1.0}),
            json!({"round": 1, "reps": 5, "platesPerSide": [0.0]}),
            json!({"round": 1, "durationSec": 9000}),
        ] {
            assert!(with_set(set.clone()).validate(NOW).is_err(), "{set}");
        }
        // the sets cap, with the largest sets: the most it allows is well under a DynamoDB item
        let entry = |n: usize| json!({"exerciseId": "x", "block": 0, "sets": vec![json!({"round": 1, "reps": 5, "weightKg": 50.0,
            "platesPerSide": vec![50.0; 20], "difficulty": 3}); n]});
        let at_cap = log(json!({"entries": vec![entry(40); MAX_LOG_SETS / 40]}));
        at_cap.validate(NOW).unwrap();
        assert!(serde_json::to_vec(&at_cap).unwrap().len() < MAX_LOG_BYTES, "the largest allowed log fits");
        assert!(log(json!({"entries": vec![entry(40); MAX_LOG_SETS / 40 + 1]})).validate(NOW).is_err());
        assert!(with_set(json!({"round": 2, "skipped": true})).validate(NOW).is_ok());
        assert!(with_set(json!({"round": 1, "durationSec": 30, "side": "left"})).validate(NOW).is_ok());
        assert!(serde_json::from_value::<LoggedSet>(json!({"round": 1, "reps": 1, "rpe": 8})).is_err());
    }

    #[test]
    fn inventory_validation() {
        let inv = PlateInventory::default();
        inv.validate().unwrap();
        let mut bad = inv.clone();
        bad.plates.push(PlateCount { kg: 2.0, count: 2 });
        assert!(bad.validate().is_err(), "duplicate size");
        let mut bad = inv.clone();
        bad.dumbbells = 0;
        assert!(bad.validate().is_err());
        let mut bad = inv.clone();
        bad.plates[0].kg = 0.0;
        assert!(bad.validate().is_err());
        let mut bad = inv.clone();
        bad.handle_kg = f64::NAN;
        assert!(bad.validate().is_err());

        let mut ok = inv.clone();
        ok.fixed = vec![PlateCount { kg: 12.5, count: 2 }, PlateCount { kg: 5.0, count: 1 }];
        ok.validate().unwrap();
        let mut bad = ok.clone();
        bad.fixed.push(PlateCount { kg: 12.5, count: 2 });
        assert!(bad.validate().is_err(), "duplicate fixed weight");
        let mut bad = ok.clone();
        bad.fixed[0].count = 11;
        assert!(bad.validate().is_err());
        let mut bad = ok;
        bad.fixed[0].kg = 0.0;
        assert!(bad.validate().is_err());
    }

    #[test]
    fn inventory_without_fixed_still_reads() {
        let inv: PlateInventory = serde_json::from_value(json!({"handleKg": 1.6, "collarsKg": 0.4, "dumbbells": 2, "plates": []})).unwrap();
        assert!(inv.fixed.is_empty());
    }

    #[test]
    fn fixed_set_has_a_weight_and_no_plates() {
        let set = |v: Value| serde_json::from_value::<LoggedSet>(v).unwrap().validate();
        set(json!({"round": 1, "reps": 8, "weightKg": 12.5, "fixed": true})).unwrap();
        assert!(set(json!({"round": 1, "reps": 8, "fixed": true})).is_err());
        assert!(set(json!({"round": 1, "reps": 8, "weightKg": 12.5, "platesPerSide": [2.0], "fixed": true})).is_err());
        let plain: LoggedSet = serde_json::from_value(json!({"round": 1, "reps": 8, "weightKg": 8.0})).unwrap();
        assert!(!serde_json::to_value(&plain).unwrap().as_object().unwrap().contains_key("fixed"));
    }

    #[tokio::test]
    async fn logs_are_newest_first_and_create_only() {
        let store = crate::store::memory::MemoryStore::new();
        let t = Tracking::new(&store, "admin");
        for i in 0..3 {
            let mut l = log(json!({}));
            l.started_at += i * 100;
            l.id = format!("{:012}", l.started_at);
            t.put_log(&l).await.unwrap();
        }
        let logs = t.logs(2, None).await.unwrap();
        assert_eq!(logs.len(), 2);
        assert!(logs[0].started_at > logs[1].started_at);
        let older = t.logs(10, Some(&logs[1].id)).await.unwrap();
        assert_eq!(older.len(), 1, "the next page: older than the last one shown");
        assert!(older[0].started_at < logs[1].started_at);
        assert!(matches!(t.put_log(&logs[0]).await, Err(StoreError::ConditionFailed)));
        assert!(t.delete_log(&logs[0].id).await.unwrap());
        assert!(!t.delete_log(&logs[0].id).await.unwrap());
        assert_eq!(t.inventory().await.unwrap(), PlateInventory::default());
    }

    #[tokio::test]
    async fn a_page_stops_at_its_byte_budget_and_the_next_carries_on() {
        let store = crate::store::memory::MemoryStore::new();
        let t = Tracking::new(&store, "sam");
        let ids: Vec<String> = (0..130).map(|i| format!("{:012}", NOW - 100_000 + i)).collect();
        for (i, id) in ids.iter().enumerate() {
            let mut l = log(json!({"startedAt": NOW - 100_000 + i as i64, "endedAt": NOW}));
            l.id = id.clone();
            t.put_log(&l).await.unwrap();
        }
        // every log counted as 10: a budget of 250 holds 25 of them
        let size = |_: &SessionLog| 10;
        let (all, more) = t.logs_within(500, None, usize::MAX, size).await.unwrap();
        assert_eq!((all.len(), more), (130, false), "read in chunks, all of it");
        assert_eq!(all.iter().map(|l| l.id.clone()).collect::<Vec<_>>(), ids.iter().rev().cloned().collect::<Vec<_>>());
        let mut seen = Vec::new();
        let mut before: Option<String> = None;
        loop {
            let (page, more) = t.logs_within(500, before.as_deref(), 250, size).await.unwrap();
            assert!(page.len() <= 25);
            seen.extend(page.iter().map(|l| l.id.clone()));
            if !more {
                assert!(page.len() < 25, "the last page");
                break;
            }
            before = page.last().map(|l| l.id.clone());
        }
        assert_eq!(seen, ids.iter().rev().cloned().collect::<Vec<_>>(), "no gap, no repeat");
        // a limit below the budget: not cut, short only at the end
        assert!(t.logs_within(60, None, 250, size).await.unwrap().1);
        assert_eq!(t.logs_within(20, None, 250, size).await.unwrap(), (all[..20].to_vec(), false));
        // a log over the budget on its own still comes, alone
        let (one, more) = t.logs_within(10, None, 5, size).await.unwrap();
        assert_eq!((one.len(), more), (1, true));
    }
}
