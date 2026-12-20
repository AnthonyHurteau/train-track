//! Router tests for exercises, workouts and the rotation over the seeded program.

use axum::body::Body;
use axum::http::{header, Method, Request, StatusCode};
use http_body_util::BodyExt;
use serde_json::{json, Value};
use std::sync::Arc;
use tower::ServiceExt;
use train_track_api::auth::{hash_password, user_pk};
use train_track_api::library::ensure_program;
use train_track_api::store::memory::MemoryStore;
use train_track_api::store::{PutMode, Store};
use train_track_api::{app, AppState, Config};

struct H {
    state: AppState,
    token: String,
}

impl H {
    async fn new() -> Self {
        let store = Arc::new(MemoryStore::new());
        let Value::Object(p) = json!({"pk": user_pk("admin"), "sk": "PROFILE", "username": "admin",
            "passwordHash": hash_password("pw-for-tests-123").unwrap()}) else { unreachable!() };
        store.put(p, PutMode::Overwrite).await.unwrap();
        ensure_program(store.as_ref(), "admin").await.unwrap();
        let state = AppState { store, config: Arc::new(Config { secure_cookies: false, admin_username: "admin".into(), admin_password_hash: None }), push: None };
        let mut h = H { state, token: String::new() };
        let res = h.raw(Method::POST, "/api/auth/login", Some(json!({"username": "admin", "password": "pw-for-tests-123"})), false).await;
        assert_eq!(res.0, StatusCode::OK);
        h.token = res.2.expect("cookie");
        h
    }

    async fn raw(&self, m: Method, uri: &str, body: Option<Value>, auth: bool) -> (StatusCode, Value, Option<String>) {
        let mut b = Request::builder().method(m).uri(uri).header("x-requested-with", "train-track");
        if auth {
            b = b.header(header::COOKIE, format!("tt_session={}", self.token));
        }
        let req = match body {
            Some(v) => b.header(header::CONTENT_TYPE, "application/json").body(Body::from(v.to_string())).unwrap(),
            None => b.body(Body::empty()).unwrap(),
        };
        let res = app(self.state.clone()).oneshot(req).await.unwrap();
        let status = res.status();
        let cookie = res.headers().get(header::SET_COOKIE).and_then(|v| v.to_str().ok()).and_then(|v| {
            v.strip_prefix("tt_session=").map(|r| r.split(';').next().unwrap().to_owned())
        });
        let bytes = res.into_body().collect().await.unwrap().to_bytes();
        (status, serde_json::from_slice(&bytes).unwrap_or(Value::Null), cookie)
    }

    async fn call(&self, m: Method, uri: &str, body: Option<Value>) -> (StatusCode, Value) {
        let (s, v, _) = self.raw(m, uri, body, true).await;
        (s, v)
    }
    async fn get(&self, uri: &str) -> (StatusCode, Value) {
        self.call(Method::GET, uri, None).await
    }
}

/// A custom animation the app can draw, padded to about `pad`'s size (an unknown field is kept).
fn spec(pad: &str) -> Value {
    json!({"anchor": "feet", "keyframes": [{"lean": 0, "neck": 0, "near": {"upperArm": 0, "forearm": 0, "thigh": 0, "shin": 0, "foot": 0}}], "note": pad})
}

fn new_exercise() -> Value {
    json!({"name": "Zottman curl", "muscles": {"main": ["biceps"], "helps": ["forearmExtensors"]},
           "tracking": "reps", "equipment": "dumbbell", "cues": ["Rotate at the top"]})
}

#[tokio::test]
async fn library_routes_require_a_session() {
    let h = H::new().await;
    for (m, uri) in [
        (Method::GET, "/api/library"),
        (Method::GET, "/api/exercises"),
        (Method::POST, "/api/exercises"),
        (Method::GET, "/api/workouts/a"),
        (Method::PUT, "/api/workouts/a"),
        (Method::DELETE, "/api/exercises/plank"),
        (Method::PUT, "/api/rotations/main"),
        (Method::DELETE, "/api/rotations/main"),
        (Method::POST, "/api/rotations/main/activate"),
    ] {
        let (s, _, _) = h.raw(m.clone(), uri, Some(json!({})), false).await;
        assert_eq!(s, StatusCode::UNAUTHORIZED, "{m} {uri}");
    }
}

#[tokio::test]
async fn library_returns_the_seeded_program() {
    let h = H::new().await;
    let (s, lib) = h.get("/api/library").await;
    assert_eq!(s, StatusCode::OK);
    let keys: Vec<_> = lib["workouts"].as_array().unwrap().iter().map(|w| w["key"].as_str().unwrap()).collect();
    assert_eq!(keys, ["A", "B", "C", "D", "F"]);
    assert_eq!(
        lib["rotations"],
        json!({"active": "main", "rotations": [{"id": "main", "name": "Main", "order": ["a", "b", "c", "b"], "pointer": 0}]})
    );
    assert_eq!(lib["rotation"], json!({"order": ["a", "b", "c", "b"], "pointer": 0}), "for pages loaded before several rotations");
    let names: Vec<_> = lib["exercises"].as_array().unwrap().iter().map(|e| e["name"].as_str().unwrap().to_owned()).collect();
    let mut sorted = names.clone();
    sorted.sort_by_key(|n| n.to_lowercase());
    assert_eq!(names, sorted, "exercises sorted by name");
    assert!(lib["exercises"][0].get("pk").is_none(), "storage keys not leaked");
}

#[tokio::test]
async fn exercise_crud() {
    let h = H::new().await;
    let (s, created) = h.call(Method::POST, "/api/exercises", Some(new_exercise())).await;
    assert_eq!(s, StatusCode::CREATED);
    let id = created["id"].as_str().unwrap().to_owned();
    assert_eq!(id.len(), 12);
    assert!(created["createdAt"].as_i64().unwrap() > 0);

    let (s, got) = h.get(&format!("/api/exercises/{id}")).await;
    assert_eq!((s, &got["name"]), (StatusCode::OK, &json!("Zottman curl")));

    let mut edit = new_exercise();
    edit["name"] = json!("Zottman curl (slow)");
    edit["id"] = json!("ignored-client-id");
    edit["createdAt"] = json!(1);
    let (s, updated) = h.call(Method::PUT, &format!("/api/exercises/{id}"), Some(edit)).await;
    assert_eq!(s, StatusCode::OK);
    assert_eq!(updated["id"], json!(id), "path id wins");
    assert_eq!(updated["createdAt"], created["createdAt"], "server-owned timestamp kept");
    assert_eq!(updated["name"], "Zottman curl (slow)");

    assert_eq!(h.call(Method::DELETE, &format!("/api/exercises/{id}"), None).await.0, StatusCode::NO_CONTENT);
    assert_eq!(h.get(&format!("/api/exercises/{id}")).await.0, StatusCode::NOT_FOUND);
    assert_eq!(h.call(Method::DELETE, &format!("/api/exercises/{id}"), None).await.0, StatusCode::NOT_FOUND);
}

fn empty_name_body() -> Value {
    let mut e = new_exercise();
    e["name"] = json!("");
    e
}

#[tokio::test]
async fn exercise_input_is_validated() {
    let h = H::new().await;
    let mut unknown = new_exercise();
    unknown["isAdmin"] = json!(true);
    let mut bad_muscle = new_exercise();
    bad_muscle["muscles"]["main"] = json!(["spleen"]);
    let mut empty_name = new_exercise();
    empty_name["name"] = json!("");
    for (body, reason) in [(unknown, "invalid"), (bad_muscle, "invalid"), (empty_name, "text_length"), (json!([]), "invalid"), (json!({}), "invalid")] {
        let (s, v) = h.call(Method::POST, "/api/exercises", Some(body.clone())).await;
        assert_eq!(s, StatusCode::BAD_REQUEST, "{body}");
        assert_eq!((v["error"].as_str(), v["reason"].as_str()), (Some("bad_request"), Some(reason)), "{v}");
    }
    let (_, v) = h.call(Method::POST, "/api/exercises", Some(empty_name_body())).await;
    assert_eq!(v["vars"], json!({ "field": "name", "min": 1, "max": 80 }));
    assert_eq!(h.get("/api/exercises/Not%20An%20Id").await.0, StatusCode::NOT_FOUND);
    assert_eq!(h.call(Method::PUT, "/api/exercises/missing", Some(new_exercise())).await.0, StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn exercise_in_use_cannot_be_deleted() {
    let h = H::new().await;
    let (_, own) = h.call(Method::POST, "/api/exercises", Some(new_exercise())).await;
    let id = own["id"].as_str().unwrap().to_owned();
    let mut w = simple_workout();
    w["blocks"][0]["items"][0]["exerciseId"] = json!(id);
    assert_eq!(h.call(Method::POST, "/api/workouts", Some(w)).await.0, StatusCode::CREATED);
    let (s, v) = h.call(Method::DELETE, &format!("/api/exercises/{id}"), None).await;
    assert_eq!(s, StatusCode::CONFLICT);
    assert_eq!(v["error"], "in_use");
    assert!(v["message"].as_str().unwrap().contains("Arms"), "{v}");
    // what the web words: a code and its values
    assert_eq!((&v["reason"], &v["vars"]), (&json!("used_in"), &json!({ "workouts": ["Arms"] })), "{v}");
}

#[tokio::test]
async fn built_in_exercises_cannot_be_deleted() {
    let h = H::new().await;
    let (s, v) = h.call(Method::DELETE, "/api/exercises/gripper", None).await;
    assert_eq!(s, StatusCode::CONFLICT);
    assert!(v["message"].as_str().unwrap().contains("built-in"), "{v}");
    assert_eq!((&v["reason"], &v["vars"]), (&json!("builtin_delete"), &json!({})), "{v}");
    assert_eq!(h.get("/api/exercises/gripper").await.0, StatusCode::OK);
}

#[tokio::test]
async fn editing_a_built_in_keeps_the_changes_and_reset_undoes_them() {
    let h = H::new().await;
    let (_, original) = h.get("/api/exercises/hammer-curl").await;
    assert_eq!((&original["builtIn"], original.get("edited")), (&json!(true), None));

    let mut mine = original.clone();
    mine["name"] = json!("Neutral curl");
    let (s, saved) = h.call(Method::PUT, "/api/exercises/hammer-curl", Some(mine)).await;
    assert_eq!(s, StatusCode::OK, "{saved}");
    assert_eq!((&saved["name"], &saved["builtIn"], &saved["edited"]), (&json!("Neutral curl"), &json!(true), &json!(true)));
    assert_eq!(saved["description"], original["description"]);
    let (_, lib) = h.get("/api/library").await;
    assert!(lib["exercises"].as_array().unwrap().iter().any(|e| e["id"] == "hammer-curl" && e["name"] == "Neutral curl"));

    let (s, reset) = h.call(Method::DELETE, "/api/exercises/hammer-curl/edits", None).await;
    assert_eq!(s, StatusCode::OK);
    assert_eq!(reset, original);
    assert_eq!(h.get("/api/exercises/hammer-curl").await.1, original);

    // only built-ins have edits to undo
    let (_, own) = h.call(Method::POST, "/api/exercises", Some(new_exercise())).await;
    let id = own["id"].as_str().unwrap();
    assert_eq!(h.call(Method::DELETE, &format!("/api/exercises/{id}/edits"), None).await.0, StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn built_ins_come_with_their_french_except_where_the_user_changed_them() {
    let h = H::new().await;
    let (_, original) = h.get("/api/exercises/goblet-squat").await;
    assert_eq!(original["fr"]["name"], json!("Squat gobelet"));
    assert!(original["fr"]["description"].is_string() && original["fr"]["cues"].is_array(), "{original}");
    let (_, lib) = h.get("/api/library").await;
    assert!(lib["exercises"].as_array().unwrap().iter().all(|e| e["fr"]["name"].is_string()), "every built-in");

    // saved with the catalog's English untouched (the web sends it back for fields left as shown): no edit
    let (s, same) = h.call(Method::PUT, "/api/exercises/goblet-squat", Some(original.clone())).await;
    assert_eq!(s, StatusCode::OK, "{same}");
    assert_eq!(same, original);

    // a French text typed in: it's the user's name in both languages, the rest stays translated
    let mut mine = original.clone();
    mine["name"] = json!("Mon squat");
    let (s, saved) = h.call(Method::PUT, "/api/exercises/goblet-squat", Some(mine)).await;
    assert_eq!(s, StatusCode::OK, "{saved}");
    assert_eq!((&saved["name"], &saved["edited"]), (&json!("Mon squat"), &json!(true)));
    assert_eq!(saved["fr"].get("name"), None, "{saved}");
    assert_eq!((&saved["fr"]["description"], &saved["fr"]["cues"]), (&original["fr"]["description"], &original["fr"]["cues"]));
    assert_eq!(h.get("/api/exercises/goblet-squat").await.1, saved);

    // a sent `fr` is ignored: it comes from the catalog
    let mut forged = saved.clone();
    forged["fr"] = json!({"name": "Faux", "description": "Faux.", "cues": ["Faux"]});
    let (s, again) = h.call(Method::PUT, "/api/exercises/goblet-squat", Some(forged)).await;
    assert_eq!(s, StatusCode::OK, "{again}");
    assert_eq!(again["fr"], saved["fr"]);

    // every text changed: no French left; reset brings it back
    let mut all = saved.clone();
    (all["description"], all["cues"]) = (json!("Mine."), json!(["Mine"]));
    let (_, all) = h.call(Method::PUT, "/api/exercises/goblet-squat", Some(all)).await;
    assert_eq!(all.get("fr"), None, "{all}");
    let (_, reset) = h.call(Method::DELETE, "/api/exercises/goblet-squat/edits", None).await;
    assert_eq!(reset, original);

    // the user's own exercises have none, even when one is sent
    let mut own = new_exercise();
    own["fr"] = json!({"name": "Curl Zottman"});
    let (s, created) = h.call(Method::POST, "/api/exercises", Some(own)).await;
    assert_eq!(s, StatusCode::CREATED, "{created}");
    assert_eq!(created.get("fr"), None);
    let id = created["id"].as_str().unwrap().to_owned();
    let mut upd = created.clone();
    upd["fr"] = json!({"name": "Curl Zottman"});
    let (s, updated) = h.call(Method::PUT, &format!("/api/exercises/{id}"), Some(upd)).await;
    assert_eq!(s, StatusCode::OK, "{updated}");
    assert_eq!(updated.get("fr"), None);
    assert_eq!(h.get(&format!("/api/exercises/{id}")).await.1.get("fr"), None);
}

#[tokio::test]
async fn reset_is_refused_when_the_catalog_tracking_no_longer_fits_a_workout() {
    let h = H::new().await;
    // plank becomes rep-based, and a workout then gives it a rep range
    let (_, mut plank) = h.get("/api/exercises/plank").await;
    plank["tracking"] = json!("reps");
    assert_eq!(h.call(Method::PUT, "/api/exercises/plank", Some(plank)).await.0, StatusCode::OK);
    let mut w = simple_workout();
    w["blocks"][0]["items"][0] = json!({"exerciseId": "plank", "repMin": 8, "repMax": 10});
    assert_eq!(h.call(Method::POST, "/api/workouts", Some(w)).await.0, StatusCode::CREATED);
    let (s, v) = h.call(Method::DELETE, "/api/exercises/plank/edits", None).await;
    assert_eq!(s, StatusCode::BAD_REQUEST);
    assert!(v["message"].as_str().unwrap().contains("Arms"), "{v}");
    assert_eq!((&v["reason"], &v["vars"]), (&json!("incompatible_target"), &json!({ "workout": "Arms" })), "{v}");
}

#[tokio::test]
async fn built_in_flags_are_server_set() {
    let h = H::new().await;
    let mut body = new_exercise();
    body["builtIn"] = json!(true);
    body["edited"] = json!(true);
    let (s, e) = h.call(Method::POST, "/api/exercises", Some(body)).await;
    assert_eq!(s, StatusCode::CREATED);
    assert_eq!((e.get("builtIn"), e.get("edited")), (None, None));
}

#[tokio::test]
async fn what_a_get_returns_can_be_put_back() {
    let h = H::new().await;
    // as read, plus the defaults the response leaves out, and nulls for what's unset (an MCP client echoing a GET)
    let defaults = |mut v: Value| {
        for (k, d) in [("builtIn", json!(false)), ("edited", json!(false)), ("fr", Value::Null)] {
            v.as_object_mut().unwrap().entry(k).or_insert(d);
        }
        v
    };
    let (_, own) = h.call(Method::POST, "/api/exercises", Some(new_exercise())).await;
    let id = own["id"].as_str().unwrap().to_owned();
    for uri in [format!("/api/exercises/{id}"), "/api/exercises/push-up".into(), "/api/workouts/a".into()] {
        for with_defaults in [false, true] {
            let read = h.get(&uri).await.1;
            let body = if with_defaults { defaults(read) } else { read };
            let (s, v) = h.call(Method::PUT, &uri, Some(body.clone())).await;
            assert_eq!(s, StatusCode::OK, "{uri} {body} → {v}");
        }
        // null for the version: no check
        let mut unversioned = defaults(h.get(&uri).await.1);
        unversioned["updatedAt"] = Value::Null;
        let (s, v) = h.call(Method::PUT, &uri, Some(unversioned)).await;
        assert_eq!(s, StatusCode::OK, "{uri} updatedAt null → {v}");
    }
    let (_, inv) = h.get("/api/equipment").await;
    let mut never_saved = inv.clone();
    never_saved["updatedAt"] = Value::Null;
    for body in [inv, never_saved] {
        let (s, v) = h.call(Method::PUT, "/api/equipment", Some(body.clone())).await;
        assert_eq!(s, StatusCode::OK, "{body} → {v}");
    }
    // bodies held to their own fields: a server-set one only as null (as the demo)
    let (_, inv) = h.get("/api/equipment").await;
    let mut flagged = inv.clone();
    flagged["builtIn"] = json!(false);
    assert_eq!(h.call(Method::PUT, "/api/equipment", Some(flagged)).await.0, StatusCode::BAD_REQUEST);
    let prefs = |id: Value| Some(json!({"theme": "dark", "accent": "ocean", "id": id}));
    assert_eq!(h.call(Method::PUT, "/api/preferences", prefs(Value::Null)).await.0, StatusCode::OK);
    assert_eq!(h.call(Method::PUT, "/api/preferences", prefs(json!("x"))).await.0, StatusCode::BAD_REQUEST);
    // a field nobody knows is still refused
    let mut extra = new_exercise();
    extra["mood"] = json!("great");
    assert_eq!(h.call(Method::POST, "/api/exercises", Some(extra)).await.0, StatusCode::BAD_REQUEST);
}

#[tokio::test]
async fn changing_tracking_must_keep_workouts_valid() {
    let h = H::new().await;
    // Plank is timed in A; making it rep-based would orphan "durationSec: 40"... which reps allow, so OK.
    let (_, mut plank) = h.get("/api/exercises/plank").await;
    for k in ["id", "createdAt", "updatedAt"] {
        plank.as_object_mut().unwrap().remove(k);
    }
    plank["tracking"] = json!("reps");
    assert_eq!(h.call(Method::PUT, "/api/exercises/plank", Some(plank)).await.0, StatusCode::OK);

    // Floor press has a rep range in A; making it timed would break that target.
    let (_, mut fp) = h.get("/api/exercises/floor-press").await;
    fp["tracking"] = json!("time");
    let (s, v) = h.call(Method::PUT, "/api/exercises/floor-press", Some(fp)).await;
    assert_eq!(s, StatusCode::BAD_REQUEST);
    assert!(v["message"].as_str().unwrap().contains("Upper body · Push"), "{v}");
}

fn simple_workout() -> Value {
    json!({"key": "E", "name": "Arms", "blocks": [
        {"kind": "main", "rounds": 3, "restSec": 60, "items": [
            {"exerciseId": "biceps-curl", "repMin": 10, "repMax": 12},
            {"exerciseId": "overhead-triceps-extension", "repMin": 12, "repMax": 15}]}]})
}

#[tokio::test]
async fn workout_crud_and_duplicate() {
    let h = H::new().await;
    let (s, w) = h.call(Method::POST, "/api/workouts", Some(simple_workout())).await;
    assert_eq!(s, StatusCode::CREATED, "{w}");
    let id = w["id"].as_str().unwrap().to_owned();
    assert_eq!(w["status"], "active");

    // Duplicate = GET + POST with a new name.
    let (_, mut a) = h.get("/api/workouts/a").await;
    a["name"] = json!("Push (copy)");
    let (s, copy) = h.call(Method::POST, "/api/workouts", Some(a.clone())).await;
    assert_eq!(s, StatusCode::CREATED);
    assert_ne!(copy["id"], json!("a"));
    assert_eq!(copy["blocks"], a["blocks"]);

    let mut edit = simple_workout();
    edit["blocks"][0]["rounds"] = json!(4);
    edit["addons"] = json!(["forearm"]);
    let (s, updated) = h.call(Method::PUT, &format!("/api/workouts/{id}"), Some(edit)).await;
    assert_eq!(s, StatusCode::OK);
    assert_eq!(updated["blocks"][0]["rounds"], 4);
    assert_eq!(updated["createdAt"], w["createdAt"]);

    assert_eq!(h.call(Method::DELETE, &format!("/api/workouts/{id}"), None).await.0, StatusCode::NO_CONTENT);
    assert_eq!(h.get(&format!("/api/workouts/{id}")).await.0, StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn workout_input_is_validated() {
    let h = H::new().await;
    let mut unknown_ex = simple_workout();
    unknown_ex["blocks"][0]["items"][0]["exerciseId"] = json!("nope");
    let mut bad_target = simple_workout();
    bad_target["blocks"][0]["items"][0] = json!({"exerciseId": "plank", "repMin": 10});
    let mut bad_addon = simple_workout();
    bad_addon["addons"] = json!(["ghost"]);
    let mut extra = simple_workout();
    extra["blocks"][0]["items"][0]["weight"] = json!(10);
    let mut no_blocks = simple_workout();
    no_blocks["blocks"] = json!([]);
    // an add-on gone (deleted on another device): the words a user gets, as for a rotation's workout
    let (s, v) = h.call(Method::POST, "/api/workouts", Some(bad_addon.clone())).await;
    assert_eq!((s, v["reason"].as_str(), v["vars"]["id"].as_str()), (StatusCode::BAD_REQUEST, Some("unknown_workout"), Some("ghost")), "{v}");
    for body in [unknown_ex, bad_target, bad_addon, extra, no_blocks] {
        let (s, v) = h.call(Method::POST, "/api/workouts", Some(body.clone())).await;
        assert_eq!(s, StatusCode::BAD_REQUEST, "{body} → {v}");
    }
}

#[tokio::test]
async fn workout_references_block_deletion() {
    let h = H::new().await;
    let (s, v) = h.call(Method::DELETE, "/api/workouts/b", None).await;
    assert_eq!((s, v["error"].as_str(), v["reason"].as_str()), (StatusCode::CONFLICT, Some("in_use"), Some("in_rotation")));
    assert!(v["vars"]["rotation"].is_string(), "{v}");
    let (s, v) = h.call(Method::DELETE, "/api/workouts/forearm", None).await;
    assert_eq!(s, StatusCode::CONFLICT);
    assert!(v["message"].as_str().unwrap().contains("added after"));
    // D is in neither the rotation nor any addons.
    assert_eq!(h.call(Method::DELETE, "/api/workouts/d", None).await.0, StatusCode::NO_CONTENT);
}

#[tokio::test]
async fn rotations_update() {
    let h = H::new().await;
    // A new one, made active; Main is kept as stored.
    let light = json!({"name": "Light week", "order": ["a", "d", "c"], "pointer": 2, "active": true});
    let (s, set) = h.call(Method::PUT, "/api/rotations/light", Some(light)).await;
    assert_eq!(s, StatusCode::OK, "{set}");
    assert_eq!(set, json!({"active": "light", "rotations": [
        {"id": "main", "name": "Main", "order": ["a", "b", "c", "b"], "pointer": 0},
        {"id": "light", "name": "Light week", "order": ["a", "d", "c"], "pointer": 2}]}));
    assert_eq!(h.get("/api/rotations").await.1, set);
    assert_eq!(h.get("/api/library").await.1["rotations"], set);
    assert_eq!(h.get("/api/library").await.1["rotation"], json!({"order": ["a", "d", "c"], "pointer": 2}));

    // Editing one leaves the others (and which one is active) alone.
    let (s, set) = h.call(Method::PUT, "/api/rotations/main", Some(json!({"name": "Main", "order": ["a", "c"], "pointer": 1}))).await;
    assert_eq!(s, StatusCode::OK);
    assert_eq!((set["active"].as_str(), set["rotations"][0]["order"].clone()), (Some("light"), json!(["a", "c"])));
    assert_eq!(set["rotations"][1]["pointer"], 2);

    for bad in [
        json!({"name": "Main", "order": [], "pointer": 0}),
        json!({"name": "Main", "order": ["a", "ghost"], "pointer": 0}),
        json!({"name": "Main", "order": ["a"], "pointer": 1}),
        json!({"name": "", "order": ["a"], "pointer": 0}),
        json!({"name": "Main", "order": ["a"], "pointer": 0, "extra": 1}),
        json!({"id": "other", "name": "Main", "order": ["a"], "pointer": 0}),
    ] {
        assert_eq!(h.call(Method::PUT, "/api/rotations/main", Some(bad.clone())).await.0, StatusCode::BAD_REQUEST, "{bad}");
    }
    assert_eq!(h.call(Method::PUT, "/api/rotations/Bad%20Id", Some(json!({"name": "X", "order": ["a"]}))).await.0, StatusCode::NOT_FOUND);

    // Switching.
    let (s, set) = h.call(Method::POST, "/api/rotations/main/activate", None).await;
    assert_eq!((s, set["active"].as_str()), (StatusCode::OK, Some("main")));
    assert_eq!(h.call(Method::POST, "/api/rotations/ghost/activate", None).await.0, StatusCode::NOT_FOUND);

    // d is only in the inactive rotation: still in use, and the message names it.
    let (s, v) = h.call(Method::DELETE, "/api/workouts/d", None).await;
    assert_eq!(s, StatusCode::CONFLICT);
    assert!(v["message"].as_str().unwrap().contains("Light week"), "{v}");
    // b is in none of them now.
    assert_eq!(h.call(Method::DELETE, "/api/workouts/b", None).await.0, StatusCode::NO_CONTENT);

    // Deleting the active one hands over to the first left; the last one stays.
    h.call(Method::POST, "/api/rotations/light/activate", None).await;
    let (s, set) = h.call(Method::DELETE, "/api/rotations/light", None).await;
    assert_eq!((s, set["active"].as_str(), set["rotations"].as_array().unwrap().len()), (StatusCode::OK, Some("main"), 1));
    assert_eq!(h.call(Method::DELETE, "/api/rotations/main", None).await.0, StatusCode::CONFLICT);
    assert_eq!(h.call(Method::DELETE, "/api/rotations/ghost", None).await.0, StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn at_most_ten_rotations() {
    let h = H::new().await;
    for i in 1..10 {
        let (s, _) = h.call(Method::PUT, &format!("/api/rotations/r{i}"), Some(json!({"name": "R", "order": ["a"]}))).await;
        assert_eq!(s, StatusCode::OK);
    }
    assert_eq!(h.call(Method::PUT, "/api/rotations/r10", Some(json!({"name": "R", "order": ["a"]}))).await.0, StatusCode::BAD_REQUEST);
    assert_eq!(h.call(Method::PUT, "/api/rotations/r9", Some(json!({"name": "R9", "order": ["a"]}))).await.0, StatusCode::OK, "editing still works");
}

#[tokio::test]
async fn a_save_from_an_older_version_is_refused_as_stale() {
    let h = H::new().await;
    // two devices open the same thing; the first saves, the second's save (from the old version) is refused
    let (_, own) = h.call(Method::POST, "/api/exercises", Some(new_exercise())).await;
    let own_uri = format!("/api/exercises/{}", own["id"].as_str().unwrap());
    let (_, wo) = h.call(Method::POST, "/api/workouts", Some(simple_workout())).await;
    let wo_uri = format!("/api/workouts/{}", wo["id"].as_str().unwrap());
    for (uri, field) in [(own_uri.as_str(), "name"), ("/api/exercises/hammer-curl", "name"), (wo_uri.as_str(), "name")] {
        let (_, opened) = h.get(uri).await;
        let mut first = opened.clone();
        first[field] = json!("First device");
        let (s, saved) = h.call(Method::PUT, uri, Some(first.clone())).await;
        assert_eq!(s, StatusCode::OK, "{uri}: {saved}");
        assert!(saved["updatedAt"].as_i64().unwrap() > opened["updatedAt"].as_i64().unwrap(), "{uri}: a new version, even in the same second");

        let mut second = opened.clone();
        second[field] = json!("Second device");
        let (s, v) = h.call(Method::PUT, uri, Some(second.clone())).await;
        assert_eq!((s, &v["error"]), (StatusCode::CONFLICT, &json!("stale")), "{uri}");
        assert_eq!(h.get(uri).await.1[field], "First device", "{uri}: the first save kept");

        // from the version now stored (the app reloaded), the save goes through
        second["updatedAt"] = saved["updatedAt"].clone();
        assert_eq!(h.call(Method::PUT, uri, Some(second.clone())).await.0, StatusCode::OK, "{uri}");
        // no version sent: no check (last save wins)
        second.as_object_mut().unwrap().remove("updatedAt");
        second[field] = json!("No version");
        assert_eq!(h.call(Method::PUT, uri, Some(second)).await.0, StatusCode::OK, "{uri}");
        assert_eq!(h.get(uri).await.1[field], "No version", "{uri}");
    }
    let (s, _) = h.call(Method::PUT, &own_uri, Some({
        let mut e = new_exercise();
        e["updatedAt"] = json!("yesterday");
        e
    })).await;
    assert_eq!(s, StatusCode::BAD_REQUEST);
}

#[tokio::test]
async fn the_library_is_capped_so_it_always_fits_one_response() {
    use train_track_api::model::{LIBRARY_BUDGET, MAX_OWN_EXERCISES, MAX_WORKOUTS};
    // the size: exercises with the largest custom animation, until the library would pass the budget
    let h = H::new().await;
    let mut big = new_exercise();
    big["animation"] = spec(&"x".repeat(60 * 1024));
    let mut made = 0;
    let refused = loop {
        let (s, v) = h.call(Method::POST, "/api/exercises", Some(big.clone())).await;
        if s != StatusCode::CREATED {
            break v;
        }
        made += 1;
        assert!(made < 200, "never refused");
    };
    assert!(refused["message"].as_str().unwrap().contains("library is full"), "{refused}");
    let (_, lib) = h.get("/api/library").await;
    let size = lib["exercises"].to_string().len() + lib["workouts"].to_string().len();
    assert!(size <= LIBRARY_BUDGET && size > LIBRARY_BUDGET - 64 * 1024, "{size}");
    // a bigger edit of a built-in is refused; replacing one with a smaller version still goes through
    let (_, mut curl) = h.get("/api/exercises/hammer-curl").await;
    curl["animation"] = spec(&"y".repeat(63 * 1024));
    assert_eq!(h.call(Method::PUT, "/api/exercises/hammer-curl", Some(curl)).await.0, StatusCode::BAD_REQUEST);
    let (_, ex) = h.get("/api/exercises").await;
    let own = ex.as_array().unwrap().iter().find(|e| e.get("builtIn").is_none()).unwrap().clone();
    // past the budget (saved before the cap, or two saves at once): a save that doesn't grow it still goes
    let mut extra = own.clone();
    extra["id"] = json!("overbudget01");
    let Value::Object(mut item) = extra else { unreachable!() };
    item.insert("pk".into(), json!(user_pk("admin")));
    item.insert("sk".into(), json!("EX#overbudget01"));
    h.state.store.put(item, PutMode::Overwrite).await.unwrap();
    let own_uri = format!("/api/exercises/{}", own["id"].as_str().unwrap());
    let mut bigger = own.clone();
    bigger["animation"] = spec(&"z".repeat(61 * 1024));
    assert_eq!(h.call(Method::PUT, &own_uri, Some(bigger)).await.0, StatusCode::BAD_REQUEST, "growing: refused");
    let mut small = own.clone();
    small["animation"] = spec(&"s".repeat(20 * 1024));
    assert_eq!(h.call(Method::PUT, &own_uri, Some(small)).await.0, StatusCode::OK, "shrinking: allowed");

    // the counts
    let h = H::new().await;
    let (_, ex) = h.get("/api/exercises").await;
    let own = ex.as_array().unwrap().iter().filter(|e| e.get("builtIn").is_none()).count();
    for _ in own..MAX_OWN_EXERCISES {
        assert_eq!(h.call(Method::POST, "/api/exercises", Some(new_exercise())).await.0, StatusCode::CREATED);
    }
    let (s, v) = h.call(Method::POST, "/api/exercises", Some(new_exercise())).await;
    assert_eq!(s, StatusCode::BAD_REQUEST, "{v}");
    let (_, wo) = h.get("/api/workouts").await;
    for _ in wo.as_array().unwrap().len()..MAX_WORKOUTS {
        assert_eq!(h.call(Method::POST, "/api/workouts", Some(simple_workout())).await.0, StatusCode::CREATED);
    }
    let (s, v) = h.call(Method::POST, "/api/workouts", Some(simple_workout())).await;
    assert_eq!(s, StatusCode::BAD_REQUEST, "{v}");
}
