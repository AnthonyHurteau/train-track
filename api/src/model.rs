//! Library data: exercises, workouts and the rotation, with input validation.
//!
//! Stored items are the serialized structs plus `pk`/`sk`. Request bodies are
//! parsed into the same structs, then `validate`d; server-owned fields (`id`,
//! timestamps) are ignored on input and set by the handlers.

use serde::{Deserialize, Serialize};
use serde_json::Value;
use crate::msg::Msg;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, PartialOrd, Ord)]
#[serde(rename_all = "camelCase")]
pub enum Muscle {
    Chest,
    FrontDelts,
    SideDelts,
    RearDelts,
    Triceps,
    Biceps,
    ForearmFlexors,
    ForearmExtensors,
    Grip,
    Traps,
    Lats,
    UpperBack,
    LowerBack,
    Abs,
    Obliques,
    HipFlexors,
    Quads,
    Glutes,
    Hamstrings,
    Calves,
    Cardio,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Tracking {
    Reps,
    Time,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Equipment {
    Dumbbell,
    Bodyweight,
    Bike,
    Gripper,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub enum Status {
    #[default]
    Active,
    Draft,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Default)]
#[serde(deny_unknown_fields)]
pub struct Muscles {
    pub main: Vec<Muscle>,
    #[serde(default)]
    pub helps: Vec<Muscle>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Exercise {
    #[serde(default)]
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub cues: Vec<String>,
    pub muscles: Muscles,
    pub tracking: Tracking,
    #[serde(default)]
    pub per_side: bool,
    pub equipment: Equipment,
    /// Rig keyframes (Phase 4). Opaque JSON object until then.
    #[serde(default)]
    pub animation: Option<Value>,
    #[serde(default)]
    pub status: Status,
    #[serde(default)]
    pub created_at: i64,
    #[serde(default)]
    pub updated_at: i64,
    /// From the built-in catalog (`library::catalog`), the same for every user. Server-set, ignored on input.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub built_in: bool,
    /// A built-in this user has changed (their edits are stored, the rest follows the catalog). Server-set.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub edited: bool,
    /// A built-in's words in French (from the catalog), for the fields the user hasn't changed: a field they
    /// changed reads as they typed it in every language. None on their own exercises. Server-set.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub fr: Option<Words>,
}

/// An exercise's words in another language (each field: the catalog's, unless the user changed it).
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Words {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cues: Option<Vec<String>>,
}

impl Words {
    /// Leaves out the words for `field` (camelCase), if it's one of them.
    pub fn without(&mut self, field: &str) {
        match field {
            "name" => self.name = None,
            "description" => self.description = None,
            "cues" => self.cues = None,
            _ => {}
        }
    }

    pub fn is_empty(&self) -> bool {
        self.name.is_none() && self.description.is_none() && self.cues.is_none()
    }
}

/// Seconds per phase of a rep.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct Tempo {
    pub down: u8,
    pub pause_bottom: u8,
    pub up: u8,
    pub pause_top: u8,
}

/// What the coach (`crate::coach`) suggests for an exercise in a workout, shown on its set instead of the app's own hint.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct CoachHint {
    pub text: String,
    /// One dumbbell (0: no weight): offered as a button. The hint is over once a set was logged at it in a session started after `since`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub weight_kg: Option<f64>,
    /// When it was given, epoch seconds.
    pub since: i64,
}

/// One exercise inside a block, with its target.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct BlockItem {
    pub exercise_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub rep_min: Option<u16>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub rep_max: Option<u16>,
    /// Go until 1–2 reps short of failure instead of a fixed range.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub to_failure: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub duration_sec: Option<u16>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tempo: Option<Tempo>,
    /// Rest after this item before the next one in the round (circuits, intervals).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub rest_sec: Option<u16>,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub note: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub hint: Option<CoachHint>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum BlockKind {
    Warmup,
    Main,
    Finisher,
}

/// A superset (or a single exercise, or a circuit): `rounds` passes through `items`,
/// resting `rest_sec` after each round, then `rest_after_sec` before the next block.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct Block {
    pub kind: BlockKind,
    pub rounds: u8,
    #[serde(default)]
    pub rest_sec: u16,
    /// Rest before the next block; absent = the app's default (90 s).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub rest_after_sec: Option<u16>,
    pub items: Vec<BlockItem>,
}

/// A workout's words in another language.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct WorkoutWords {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub focus: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub notes: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Workout {
    #[serde(default)]
    pub id: String,
    /// Short label shown in the rotation, e.g. "A".
    pub key: String,
    pub name: String,
    #[serde(default)]
    pub focus: String,
    #[serde(default)]
    pub notes: String,
    /// Its words in French, for the fields that have some (the others read the same in every language).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub fr: Option<WorkoutWords>,
    pub blocks: Vec<Block>,
    /// Workouts suggested right after this one (e.g. the forearm finisher).
    #[serde(default)]
    pub addons: Vec<String>,
    #[serde(default)]
    pub status: Status,
    #[serde(default)]
    pub created_at: i64,
    #[serde(default)]
    pub updated_at: i64,
}

/// One named cycle of workouts.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct Rotation {
    pub id: String,
    pub name: String,
    /// Workout ids in order; repeats allowed (A, B, C, B).
    pub order: Vec<String>,
    /// Index of the next workout in `order`.
    #[serde(default)]
    pub pointer: usize,
}

/// A user's rotations, one of them active (the one Home follows and finishing a workout advances).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct Rotations {
    pub active: String,
    pub rotations: Vec<Rotation>,
}

/// A rotation before there could be several (the seed file, items stored before): no id or name.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct LegacyRotation {
    pub order: Vec<String>,
    #[serde(default)]
    pub pointer: usize,
}

/// The user's own exercises, at most.
pub const MAX_OWN_EXERCISES: usize = 200;
/// Workouts, at most.
pub const MAX_WORKOUTS: usize = 60;
/// The library's exercises and workouts together, as JSON with its quotes counted twice (`/library` answers
/// with all of them, and a Lambda response, its body escaped once more, is at most 6 MB).
pub const LIBRARY_BUDGET: usize = 4 * 1024 * 1024;
pub const MAX_ROTATIONS: usize = 10;
pub const MAX_ROTATION_NAME: usize = 40;
/// The id and name a legacy rotation gets.
pub const FIRST_ROTATION: (&str, &str) = ("main", "Main");

impl From<LegacyRotation> for Rotations {
    fn from(r: LegacyRotation) -> Self {
        let (id, name) = FIRST_ROTATION;
        Self { active: id.into(), rotations: vec![Rotation { id: id.into(), name: name.into(), order: r.order, pointer: r.pointer }] }
    }
}

// ── Validation ────────────────────────────────────────────────────────────

pub const MAX_ANIMATION_BYTES: usize = 64 * 1024;

pub fn valid_id(id: &str) -> bool {
    (1..=64).contains(&id.len()) && id.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
}

fn duration_range() -> Msg {
    Msg::new("duration_range", "duration must be 5 to 3600 sec").with("min", 5).with("max", 3600)
}

/// An exercise id that isn't in the user's library (deleted on another device, say).
pub fn unknown_exercise(id: &str) -> Msg {
    Msg::new("unknown_exercise", format!("unknown exercise '{id}'")).with("id", id)
}

/// A workout id that isn't in the user's library.
pub fn unknown_workout(id: &str) -> Msg {
    Msg::new("unknown_workout", format!("unknown workout '{id}'")).with("id", id)
}

pub fn rotations_max() -> Msg {
    Msg::new("rotations_count", format!("at most {MAX_ROTATIONS} rotations")).with("max", MAX_ROTATIONS)
}

pub fn text(field: &str, value: &str, min: usize, max: usize) -> Result<(), Msg> {
    let n = value.trim().chars().count();
    if n < min || value.chars().count() > max {
        let msg = if min > 0 {
            Msg::new("text_length", format!("{field} must be {min} to {max} characters")).with("min", min)
        } else {
            Msg::new("text_max", format!("{field} must be at most {max} characters"))
        };
        return Err(msg.with("field", field).with("max", max));
    }
    if value.chars().any(|c| c.is_control() && c != '\n') {
        return Err(Msg::new("text_control", format!("{field} contains control characters")).with("field", field));
    }
    Ok(())
}

fn unique<T: Ord + Copy>(v: &[T]) -> bool {
    let mut s = v.to_vec();
    s.sort();
    s.windows(2).all(|w| w[0] != w[1])
}

/// Keyframes in one animation, at most.
pub const MAX_KEYFRAMES: usize = 64;

/// Whether an exercise's own animation is a spec the web renderer can draw: the same rules as
/// `web/src/animations/validate.ts` (unknown fields are left alone).
pub fn animation_spec(v: &Value) -> bool {
    const BIG: f64 = 1000.0;
    let num = |v: Option<&Value>, lo: f64, hi: f64| v.and_then(Value::as_f64).is_some_and(|n| n.is_finite() && (lo..=hi).contains(&n));
    let n = |v: Option<&Value>| num(v, -BIG, BIG);
    let opt = |v: Option<&Value>, ok: &dyn Fn(Option<&Value>) -> bool| v.is_none() || ok(v);
    let one_of = |list: &'static [&'static str]| move |v: Option<&Value>| v.and_then(Value::as_str).is_some_and(|s| list.contains(&s));
    let boolean = |v: Option<&Value>| v.is_some_and(Value::is_boolean);
    let limbs = |v: Option<&Value>, partial: bool| {
        let Some(m) = v.and_then(Value::as_object) else { return false };
        ["upperArm", "forearm", "thigh", "shin", "foot"].iter().all(|k| if partial { opt(m.get(*k), &n) } else { n(m.get(*k)) })
            && ["armOut", "forearmOut", "legOut", "shinOut", "footOut", "twist", "wrist", "wristDev"].iter().all(|k| opt(m.get(*k), &n))
            && opt(m.get("fingers"), &|f| num(f, 0.0, 1.0))
    };
    let pose = |p: &Value| {
        let Some(m) = p.as_object() else { return false };
        n(m.get("lean")) && n(m.get("neck")) && limbs(m.get("near"), false) && opt(m.get("far"), &|f| limbs(f, true))
            && opt(m.get("roll"), &n) && opt(m.get("crank"), &n)
    };
    let Some(m) = v.as_object() else { return false };
    let Some(k) = m.get("keyframes").and_then(Value::as_array) else { return false };
    const VIEWS: &[&str] = &["side", "quarter", "rear", "front", "back"];
    (1..=MAX_KEYFRAMES).contains(&k.len())
        && k.iter().all(pose)
        && one_of(&["feet", "pelvis", "floor"])(m.get("anchor"))
        && opt(m.get("views"), &|vs| vs.and_then(Value::as_array).is_some_and(|a| !a.is_empty() && a.len() <= VIEWS.len() && a.iter().all(|x| one_of(VIEWS)(Some(x))) && a.iter().enumerate().all(|(i, x)| !a[..i].contains(x))))
        && opt(m.get("pin"), &one_of(&["pelvis", "feet", "hands"]))
        && opt(m.get("hands"), &one_of(&["fist", "flat"]))
        && opt(m.get("plant"), &one_of(&["both", "near", "far"]))
        && opt(m.get("dumbbell"), &|d| d.and_then(Value::as_object).is_some_and(|d| one_of(&["goblet", "pair", "near"])(d.get("grip")) && opt(d.get("handle"), &one_of(&["across", "neutral", "end"]))))
        && opt(m.get("chair"), &|c| c.and_then(Value::as_object).is_some_and(|c| {
            c.get("at").and_then(Value::as_object).is_some_and(|at| n(at.get("z")) && opt(at.get("x"), &n))
                && opt(c.get("facing"), &n) && opt(c.get("height"), &|h| num(h, 1.0, BIG))
                && opt(c.get("width"), &|w| num(w, 1.0, BIG)) && opt(c.get("back"), &boolean)
        }))
        && opt(m.get("frame"), &one_of(&["body", "hands"]))
        && opt(m.get("gripper"), &boolean)
        && opt(m.get("bike"), &boolean)
        && opt(m.get("wheel"), &boolean)
        && opt(m.get("loop"), &|l| num(l, 0.2, 60.0))
        && opt(m.get("tempo"), &|t| t.and_then(Value::as_object).is_some_and(|t| {
            ["down", "pauseBottom", "up", "pauseTop"].iter().all(|p| num(t.get(*p), 0.0, 10.0))
                && t["down"].as_f64().unwrap_or(0.0) + t["up"].as_f64().unwrap_or(0.0) >= 0.1
        }))
}

impl Exercise {
    pub fn validate(&self) -> Result<(), Msg> {
        text("name", &self.name, 1, 80)?;
        text("description", &self.description, 0, 600)?;
        if self.cues.len() > 8 {
            return Err(Msg::new("cues_count", "at most 8 cues").with("max", 8));
        }
        for c in &self.cues {
            text("cue", c, 1, 140)?;
        }
        let m = &self.muscles;
        if m.main.is_empty() || m.main.len() > 6 || m.helps.len() > 6 {
            return Err(Msg::new("muscles_count", "muscles: 1 to 6 main, at most 6 helpers").with("max", 6));
        }
        if !unique(&m.main) || !unique(&m.helps) || m.main.iter().any(|x| m.helps.contains(x)) {
            return Err(Msg::new("muscles_twice", "muscles: each muscle at most once"));
        }
        if let Some(a) = &self.animation {
            if serde_json::to_vec(a).map_or(true, |b| b.len() > MAX_ANIMATION_BYTES) {
                return Err(Msg::new("animation_large", "animation is too large"));
            }
            if !animation_spec(a) {
                return Err(Msg::new("animation_invalid", "animation isn't a spec the app can draw (see AnimationSpec in web/src/lib/rig.ts)"));
            }
        }
        Ok(())
    }
}

impl BlockItem {
    /// `tracking` of the referenced exercise decides which target fields apply.
    pub fn validate(&self, tracking: Tracking) -> Result<(), Msg> {
        text("note", &self.note, 0, 140)?;
        if let Some(h) = &self.hint {
            text("hint", &h.text, 1, 200)?;
            if h.weight_kg.is_some_and(|w| !w.is_finite() || !(0.0..=500.0).contains(&w)) {
                return Err("a hint's weight must be 0 to 500 kg".into());
            }
            // up to 2100: milliseconds are a slip, and such a hint would never end
            if !(0..=4_102_444_800).contains(&h.since) {
                return Err("a hint's since must be epoch seconds".into());
            }
        }
        if let Some(r) = self.rest_sec {
            if r > 600 {
                return Err(Msg::new("rest_max", "item rest must be at most 600 sec").with("max", 600));
            }
        }
        if let Some(t) = self.tempo {
            if [t.down, t.pause_bottom, t.up, t.pause_top].iter().any(|&s| s > 10) {
                return Err(Msg::new("tempo_max", "tempo phases must be 0 to 10 sec").with("max", 10));
            }
        }
        match tracking {
            Tracking::Reps => {
                // A rep exercise can also be timed (circuits: "40 sec of push-ups").
                if let Some(d) = self.duration_sec {
                    if self.rep_min.is_some() || self.rep_max.is_some() || self.to_failure {
                        return Err(Msg::new("reps_or_duration", "give either reps or a duration, not both"));
                    }
                    return if (5..=3600).contains(&d) { Ok(()) } else { Err(duration_range()) };
                }
                match (self.to_failure, self.rep_min, self.rep_max) {
                    (true, None, None) => Ok(()),
                    (false, Some(lo), Some(hi)) if (1..=100).contains(&lo) && lo <= hi && hi <= 100 => Ok(()),
                    (false, Some(lo), None) if (1..=100).contains(&lo) => Ok(()),
                    _ => Err(Msg::new("reps_range", "reps: give a range 1–100 (min ≤ max) or to-failure").with("max", 100)),
                }
            }
            Tracking::Time => {
                if self.rep_min.is_some() || self.rep_max.is_some() || self.to_failure {
                    return Err(Msg::new("timed_no_reps", "timed items take a duration, not reps"));
                }
                match self.duration_sec {
                    Some(d) if (5..=3600).contains(&d) => Ok(()),
                    _ => Err(duration_range()),
                }
            }
        }
    }
}

impl Workout {
    /// `tracking_of` resolves an exercise id; unknown ids are rejected.
    pub fn validate(&self, tracking_of: impl Fn(&str) -> Option<Tracking>) -> Result<(), Msg> {
        text("key", &self.key, 1, 3)?;
        text("name", &self.name, 1, 80)?;
        text("focus", &self.focus, 0, 120)?;
        text("notes", &self.notes, 0, 2000)?;
        if let Some(fr) = &self.fr {
            for (field, value, min, max) in [("name", &fr.name, 1, 80), ("focus", &fr.focus, 0, 120), ("notes", &fr.notes, 0, 2000)] {
                value.as_ref().map_or(Ok(()), |v| text(field, v, min, max))?;
            }
        }
        if self.blocks.is_empty() || self.blocks.len() > 24 {
            return Err(Msg::new("blocks_count", "a workout has 1 to 24 blocks").with("max", 24));
        }
        for (i, b) in self.blocks.iter().enumerate() {
            let at = |e: Msg| e.in_block(i + 1);
            if !(1..=20).contains(&b.rounds) {
                return Err(at(Msg::new("rounds_range", "rounds must be 1 to 20").with("max", 20)));
            }
            if b.rest_sec > 600 || b.rest_after_sec.is_some_and(|r| r > 600) {
                return Err(at(Msg::new("rest_max", "rest must be at most 600 sec").with("max", 600)));
            }
            if b.items.is_empty() || b.items.len() > 8 {
                return Err(at(Msg::new("block_items", "1 to 8 exercises").with("max", 8)));
            }
            for item in &b.items {
                let tracking = tracking_of(&item.exercise_id).ok_or_else(|| at(unknown_exercise(&item.exercise_id)))?;
                item.validate(tracking).map_err(at)?;
            }
        }
        if self.addons.len() > 4 || self.addons.iter().any(|a| !valid_id(a) || *a == self.id) {
            return Err(Msg::new("addons_count", "addons: at most 4 other workouts").with("max", 4));
        }
        Ok(())
    }

    pub fn exercise_ids(&self) -> impl Iterator<Item = &str> {
        self.blocks.iter().flat_map(|b| b.items.iter().map(|i| i.exercise_id.as_str()))
    }
}

impl Rotation {
    pub fn validate(&self, exists: impl Fn(&str) -> bool) -> Result<(), Msg> {
        if !valid_id(&self.id) {
            return Err("bad rotation id".into());
        }
        let name = self.name.trim();
        if name.is_empty() || name.chars().count() > MAX_ROTATION_NAME || name.len() != self.name.len() {
            let text = format!("a rotation's name is 1 to {MAX_ROTATION_NAME} characters, without outer spaces");
            return Err(Msg::new("rotation_name", text).with("max", MAX_ROTATION_NAME));
        }
        if self.order.is_empty() || self.order.len() > 14 {
            return Err(Msg::new("rotation_entries", "rotation needs 1 to 14 entries").with("max", 14));
        }
        if let Some(bad) = self.order.iter().find(|id| !exists(id)) {
            return Err(unknown_workout(bad));
        }
        if self.pointer >= self.order.len() {
            return Err("pointer is out of range".into());
        }
        Ok(())
    }

    /// Moves on to the next workout if `workout_id` was the one due. True if it moved.
    pub fn advance_past(&mut self, workout_id: &str) -> bool {
        if self.order.get(self.pointer).map(String::as_str) != Some(workout_id) {
            return false;
        }
        self.pointer = (self.pointer + 1) % self.order.len();
        true
    }
}

impl Rotations {
    pub fn validate(&self, exists: impl Fn(&str) -> bool) -> Result<(), Msg> {
        if self.rotations.is_empty() || self.rotations.len() > MAX_ROTATIONS {
            return Err(rotations_max());
        }
        for (i, r) in self.rotations.iter().enumerate() {
            r.validate(&exists)?;
            if self.rotations[..i].iter().any(|o| o.id == r.id) {
                return Err(format!("rotation id '{}' is used twice", r.id).into());
            }
        }
        if self.active().is_none() {
            return Err("the active rotation is not in the list".into());
        }
        Ok(())
    }

    pub fn active(&self) -> Option<&Rotation> {
        self.rotations.iter().find(|r| r.id == self.active)
    }

    pub fn active_mut(&mut self) -> Option<&mut Rotation> {
        self.rotations.iter_mut().find(|r| r.id == self.active)
    }

    /// Adds or replaces (by id) one rotation; the first of all, or `activate`, becomes the active one.
    pub fn upsert(&mut self, r: Rotation, activate: bool) {
        if activate || self.active().is_none() {
            self.active = r.id.clone();
        }
        match self.rotations.iter_mut().find(|x| x.id == r.id) {
            Some(x) => *x = r,
            None => self.rotations.push(r),
        }
    }

    /// Removes one; the first left takes over if it was active. False if it isn't there or is the last one.
    pub fn remove(&mut self, id: &str) -> bool {
        if self.rotations.len() < 2 || !self.rotations.iter().any(|r| r.id == id) {
            return false;
        }
        self.rotations.retain(|r| r.id != id);
        if self.active == id {
            self.active = self.rotations[0].id.clone();
        }
        true
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn ex(v: Value) -> Exercise {
        serde_json::from_value(v).unwrap()
    }

    fn base() -> Value {
        json!({"name": "Floor press", "muscles": {"main": ["chest"]}, "tracking": "reps", "equipment": "dumbbell"})
    }

    #[test]
    fn exercise_defaults_and_wire_names() {
        let e = ex(base());
        assert_eq!(e.status, Status::Active);
        assert!(!e.per_side && e.cues.is_empty() && e.animation.is_none());
        e.validate().unwrap();
        let v = serde_json::to_value(&e).unwrap();
        assert_eq!(v["perSide"], false);
        assert_eq!(v["muscles"]["main"], json!(["chest"]));
    }

    #[test]
    fn exercise_rejects_bad_input() {
        let cases = [
            json!({"name": " "}),
            json!({"name": "x".repeat(81)}),
            json!({"name": "a\u{0007}b"}),
            json!({"muscles": {"main": []}}),
            json!({"muscles": {"main": ["chest", "chest"]}}),
            json!({"muscles": {"main": ["chest"], "helps": ["chest"]}}),
            json!({"cues": vec!["c"; 9]}),
            json!({"cues": [""]}),
            json!({"animation": [1, 2]}),
            json!({"animation": {"anchor": "feet", "keyframes": [{"lean": 0, "neck": 0, "near": {"upperArm": 0, "forearm": 0, "thigh": 0, "shin": 0, "foot": 0}}], "note": "x".repeat(MAX_ANIMATION_BYTES)}}),
            json!({"animation": {"blob": "small but not a spec"}}),
        ];
        for patch in cases {
            let mut v = base();
            for (k, val) in patch.as_object().unwrap() {
                v[k] = val.clone();
            }
            assert!(ex(v).validate().is_err(), "{patch}");
        }
        let unknown_muscle = serde_json::from_value::<Exercise>(json!({"name": "x", "muscles": {"main": ["spleen"]}, "tracking": "reps", "equipment": "dumbbell"}));
        assert!(unknown_muscle.is_err());
    }

    fn item(v: Value) -> BlockItem {
        let mut base = json!({"exerciseId": "floor-press"});
        for (k, val) in v.as_object().unwrap() {
            base[k] = val.clone();
        }
        serde_json::from_value(base).unwrap()
    }

    #[test]
    fn item_targets_follow_tracking() {
        use Tracking::*;
        assert!(item(json!({"repMin": 12, "repMax": 15})).validate(Reps).is_ok());
        assert!(item(json!({"repMin": 12})).validate(Reps).is_ok());
        assert!(item(json!({"toFailure": true})).validate(Reps).is_ok());
        assert!(item(json!({"durationSec": 40})).validate(Time).is_ok());
        assert!(item(json!({"durationSec": 40})).validate(Reps).is_ok(), "timed circuit set");

        assert!(item(json!({})).validate(Reps).is_err());
        assert!(item(json!({"repMin": 15, "repMax": 12})).validate(Reps).is_err());
        assert!(item(json!({"repMin": 0, "repMax": 12})).validate(Reps).is_err());
        assert!(item(json!({"toFailure": true, "repMin": 5})).validate(Reps).is_err());
        assert!(item(json!({"repMin": 5, "durationSec": 30})).validate(Reps).is_err());
        assert!(item(json!({"durationSec": 2})).validate(Time).is_err());
        assert!(item(json!({"repMin": 10, "repMax": 12})).validate(Time).is_err());
        assert!(item(json!({"repMin": 10, "tempo": {"down": 11, "pauseBottom": 0, "up": 1, "pauseTop": 0}})).validate(Reps).is_err());
        assert!(serde_json::from_value::<BlockItem>(json!({"exerciseId": "x", "sets": 3})).is_err(), "unknown field");
    }

    #[test]
    fn item_serialization_omits_unset_targets() {
        let v = serde_json::to_value(item(json!({"repMin": 10, "repMax": 12}))).unwrap();
        assert_eq!(v, json!({"exerciseId": "floor-press", "repMin": 10, "repMax": 12}));
    }

    fn workout(blocks: Value) -> Workout {
        serde_json::from_value(json!({"key": "A", "name": "Push", "blocks": blocks})).unwrap()
    }

    #[test]
    fn workout_validation() {
        let lookup = |id: &str| (id == "floor-press").then_some(Tracking::Reps);
        let ok = json!([{"kind": "main", "rounds": 3, "restSec": 75, "items": [{"exerciseId": "floor-press", "repMin": 12, "repMax": 15}]}]);
        workout(ok.clone()).validate(lookup).unwrap();

        assert!(workout(json!([])).validate(lookup).is_err());
        let e = workout(json!([{"kind": "main", "rounds": 3, "items": [{"exerciseId": "nope", "repMin": 1}]}])).validate(lookup).unwrap_err();
        assert!(e.text.contains("block 1") && e.text.contains("unknown exercise"), "{e}");
        assert_eq!((e.code, e.vars["block"].as_u64(), e.vars["id"].as_str()), ("unknown_exercise", Some(1), Some("nope")));
        assert!(workout(json!([{"kind": "main", "rounds": 0, "items": [{"exerciseId": "floor-press", "repMin": 1}]}])).validate(lookup).is_err());
        assert!(workout(json!([{"kind": "main", "rounds": 3, "items": []}])).validate(lookup).is_err());
        let after = |s: u16| workout(json!([{"kind": "main", "rounds": 3, "restAfterSec": s, "items": [{"exerciseId": "floor-press", "repMin": 1}]}]));
        after(600).validate(lookup).unwrap();
        assert!(after(601).validate(lookup).is_err());
        assert_eq!(serde_json::to_value(&after(90).blocks[0]).unwrap()["restAfterSec"], 90);
        assert!(serde_json::to_value(&workout(ok.clone()).blocks[0]).unwrap().get("restAfterSec").is_none());

        let mut w = workout(ok);
        w.id = "a".into();
        w.addons = vec!["a".into()];
        assert!(w.validate(lookup).is_err(), "self addon");
        w.addons = vec!["Bad Id".into()];
        assert!(w.validate(lookup).is_err());
        w.addons = vec![];
        w.key = "ABCD".into();
        assert!(w.validate(lookup).is_err());
    }

    fn rotation(id: &str, name: &str, order: &[&str], pointer: usize) -> Rotation {
        Rotation { id: id.into(), name: name.into(), order: order.iter().map(|s| s.to_string()).collect(), pointer }
    }

    #[test]
    fn rotation_validation() {
        let exists = |id: &str| ["a", "b"].contains(&id);
        let r = |order: &[&str], pointer| rotation("main", "Main", order, pointer);
        assert!(r(&["a", "b", "a"], 2).validate(exists).is_ok());
        assert!(r(&[], 0).validate(exists).is_err());
        assert!(r(&["a", "z"], 0).validate(exists).is_err());
        assert!(r(&["a"], 1).validate(exists).is_err());
        assert!(r(&["a"; 15], 0).validate(exists).is_err());
        for (id, name) in [("Bad Id", "Main"), ("main", ""), ("main", "  "), ("main", " Main"), ("main", &"x".repeat(41))] {
            assert!(rotation(id, name, &["a"], 0).validate(exists).is_err(), "{id:?} {name:?}");
        }
        assert!(rotation("main", &"é".repeat(40), &["a"], 0).validate(exists).is_ok(), "40 characters, not bytes");
    }

    #[test]
    fn rotations_validation() {
        let exists = |id: &str| ["a", "b"].contains(&id);
        let set = |active: &str, rs: Vec<Rotation>| Rotations { active: active.into(), rotations: rs };
        let ok = set("x", vec![rotation("x", "Strength", &["a", "b"], 0), rotation("y", "Light week", &["b"], 0)]);
        assert!(ok.validate(exists).is_ok());
        assert!(set("z", ok.rotations.clone()).validate(exists).is_err(), "active must exist");
        assert!(set("x", vec![]).validate(exists).is_err());
        assert!(set("x", vec![rotation("x", "A", &["a"], 0), rotation("x", "B", &["b"], 0)]).validate(exists).is_err(), "ids are unique");
        let many = (0..11).map(|i| rotation(&format!("r{i}"), "R", &["a"], 0)).collect();
        assert!(set("r0", many).validate(exists).is_err());
        assert!(set("x", vec![rotation("x", "A", &["z"], 0)]).validate(exists).is_err(), "each rotation is checked");
    }

    #[test]
    fn advancing_and_legacy() {
        let mut r = rotation("main", "Main", &["a", "b", "a"], 2);
        assert!(!r.advance_past("b"));
        assert!(r.advance_past("a"));
        assert_eq!(r.pointer, 0, "wraps");
        let legacy: LegacyRotation = serde_json::from_value(json!({"order": ["a", "b"], "pointer": 1})).unwrap();
        let set = Rotations::from(legacy);
        assert_eq!(set, Rotations { active: "main".into(), rotations: vec![rotation("main", "Main", &["a", "b"], 1)] });
    }

    #[test]
    fn upsert_and_remove() {
        let mut set = Rotations { active: String::new(), rotations: vec![] };
        set.upsert(rotation("m", "Main", &["a"], 0), false);
        assert_eq!(set.active, "m", "the first one is active");
        set.upsert(rotation("x", "Light", &["b"], 0), false);
        assert_eq!((set.active.as_str(), set.rotations.len()), ("m", 2));
        set.upsert(rotation("x", "Lighter", &["b"], 0), true);
        assert_eq!((set.active.as_str(), set.rotations[1].name.as_str(), set.rotations.len()), ("x", "Lighter", 2));
        assert!(!set.remove("ghost"));
        assert!(set.remove("x"));
        assert_eq!(set.active, "m", "the first left takes over");
        assert!(!set.remove("m"), "never the last one");
    }

    #[test]
    fn ids() {
        assert!(valid_id("goblet-squat") && valid_id("3f2a9c"));
        assert!(!valid_id("") && !valid_id("A") && !valid_id("a/b") && !valid_id(&"a".repeat(65)));
    }

    #[test]
    fn custom_animations_must_be_drawable() {
        let pose = json!({"lean": 12, "neck": -5, "near": {"upperArm": 10, "forearm": 80, "thigh": 90, "shin": -90, "foot": 0, "twist": 30, "fingers": 0.5},
            "far": {"thigh": 80}, "roll": 75, "crank": 180});
        let full = json!({"views": ["side", "front"], "anchor": "pelvis", "pin": "pelvis", "hands": "flat", "plant": "near",
            "dumbbell": {"grip": "pair", "handle": "neutral"}, "chair": {"at": {"x": 0, "z": 20}, "facing": 180, "height": 45, "width": 72, "back": false},
            "frame": "body", "gripper": false, "bike": false, "wheel": true, "loop": 2, "keyframes": [pose.clone(), pose.clone()],
            "tempo": {"down": 2, "pauseBottom": 0, "up": 1, "pauseTop": 0}, "extra": "kept"});
        assert!(animation_spec(&full));
        let broken = |path: &str, v: Value| {
            let mut s = full.clone();
            *s.pointer_mut(path).unwrap() = v;
            animation_spec(&s)
        };
        for (path, v) in [("/keyframes", json!([])), ("/keyframes/0", json!({})), ("/keyframes/0/near/thigh", json!("x")),
            ("/keyframes/0/lean", json!(1e9)), ("/keyframes/0/near/fingers", json!(2)), ("/anchor", json!("head")),
            ("/views", json!(["top"])), ("/views", json!([])), ("/views", json!(["side", "side"])), ("/dumbbell", json!({"grip": "one"})), ("/chair/at", json!({"x": 1})), ("/chair/width", json!(0)), ("/chair/back", json!("no")),
            ("/loop", json!(0)), ("/tempo", json!({"down": 1, "up": 1})), ("/gripper", json!("yes")), ("/wheel", json!(1))] {
            assert!(!broken(path, v.clone()), "{path} = {v}");
        }
        let mut many = full.clone();
        many["keyframes"] = json!(vec![pose; MAX_KEYFRAMES + 1]);
        assert!(!animation_spec(&many));
    }
}
