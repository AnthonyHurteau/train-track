//! Router tests for session logs, the plate inventory and the look preferences.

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

impl H {
    async fn send(&self, m: Method, uri: &str, body: Value) -> (StatusCode, Value) {
        self.call(m, uri, Some(body)).await
    }
}

fn now() -> i64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_secs() as i64
}

fn session(workout: &str, started: i64) -> Value {
    json!({"workoutId": workout, "startedAt": started, "endedAt": started + 1800, "entries": [
        {"exerciseId": "floor-press", "block": 1, "sets": [
            {"round": 1, "reps": 12, "weightKg": 8.0, "platesPerSide": [2.0, 1.0], "difficulty": 2},
            {"round": 2, "reps": 11, "weightKg": 8.0, "platesPerSide": [2.0, 1.0], "difficulty": 4}]},
        {"exerciseId": "plank", "block": 3, "sets": [{"round": 1, "durationSec": 45}]}]})
}

#[tokio::test]
async fn tracking_routes_require_a_session() {
    let h = H::new().await;
    for (m, uri) in [(Method::GET, "/api/logs"), (Method::POST, "/api/logs"), (Method::DELETE, "/api/logs/000000000001"),
        (Method::GET, "/api/equipment"), (Method::PUT, "/api/equipment")] {
        let (s, _, _) = h.raw(m.clone(), uri, Some(json!({})), false).await;
        assert_eq!(s, StatusCode::UNAUTHORIZED, "{m} {uri}");
    }
}

#[tokio::test]
async fn saving_a_session_advances_the_rotation_once() {
    let h = H::new().await;
    let t = now() - 4000;
    let (s, v) = h.send(Method::POST, "/api/logs?advance=true", session("a", t)).await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    assert_eq!(v["log"]["id"], format!("{t:012}"));
    assert_eq!(v["log"]["workoutKey"], "A");
    assert_eq!(v["rotations"]["rotations"][0]["pointer"], 1);
    assert_eq!(v["rotation"], json!({"order": ["a", "b", "c", "b"], "pointer": 1}), "for pages loaded before several rotations");

    // A retry of the same session is refused and does not advance again.
    let (s, _) = h.send(Method::POST, "/api/logs?advance=true", session("a", t)).await;
    assert_eq!(s, StatusCode::CONFLICT);
    assert_eq!(h.get("/api/rotations").await.1["rotations"][0]["pointer"], 1);

    // Off-rotation workout: saved, pointer stays.
    let (s, v) = h.send(Method::POST, "/api/logs?advance=true", session("a", t + 2000)).await;
    assert_eq!(s, StatusCode::CREATED);
    assert_eq!(v["rotations"]["rotations"][0]["pointer"], 1);

    let (s, logs) = h.get("/api/logs?limit=1").await;
    assert_eq!(s, StatusCode::OK);
    assert_eq!(logs.as_array().unwrap().len(), 1);
    assert_eq!(logs[0]["startedAt"], t + 2000);
    // the next page: older than the given id
    let (s, older) = h.get(&format!("/api/logs?limit=5&before={}", logs[0]["id"].as_str().unwrap())).await;
    assert_eq!(s, StatusCode::OK);
    assert_eq!(older.as_array().unwrap().iter().map(|l| l["startedAt"].clone()).collect::<Vec<_>>(), [json!(t)]);
    assert!(h.get(&format!("/api/logs?before={t:012}")).await.1.as_array().unwrap().is_empty());
    assert_eq!(h.get("/api/logs?before=LOG%23x").await.0, StatusCode::BAD_REQUEST);
    let (s, v) = h.get("/api/logs?limit=abc").await;
    assert_eq!((s, v["error"].as_str()), (StatusCode::BAD_REQUEST, Some("bad_request")), "a JSON error, as every other: {v}");

    let id = format!("{t:012}");
    assert_eq!(h.call(Method::DELETE, &format!("/api/logs/{id}"), None).await.0, StatusCode::NO_CONTENT);
    assert_eq!(h.call(Method::DELETE, &format!("/api/logs/{id}"), None).await.0, StatusCode::NOT_FOUND);
    assert_eq!(h.call(Method::DELETE, "/api/logs/..%2Fx", None).await.0, StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn only_the_active_rotation_advances() {
    let h = H::new().await;
    let light = json!({"name": "Light", "order": ["a", "c"], "active": true});
    assert_eq!(h.call(Method::PUT, "/api/rotations/light", Some(light)).await.0, StatusCode::OK);
    let (s, v) = h.send(Method::POST, "/api/logs?advance=true", session("a", now() - 4000)).await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let pointers: Vec<_> = v["rotations"]["rotations"].as_array().unwrap().iter().map(|r| r["pointer"].clone()).collect();
    assert_eq!(pointers, [json!(0), json!(1)], "Main (a, b, c, b) stays on a");
    assert_eq!(v["rotation"], json!({"order": ["a", "c"], "pointer": 1}));
    assert_eq!(h.get("/api/rotations").await.1["rotations"][1]["pointer"], 1);
}

#[tokio::test]
async fn a_retry_moves_the_rotation_on_if_the_first_attempt_didnt() {
    let h = H::new().await;
    let t = now() - 4000;
    // saved, but the rotation not moved on (the request died between the two writes)
    let mut log = session("a", t);
    log["id"] = json!(format!("{t:012}"));
    let Value::Object(mut item) = log else { unreachable!() };
    item.insert("pk".into(), user_pk("admin").into());
    item.insert("sk".into(), format!("LOG#{t:012}").into());
    h.state.store.put(item, PutMode::CreateOnly).await.unwrap();
    assert_eq!(h.get("/api/rotations").await.1["rotations"][0]["pointer"], 0);

    let (s, v) = h.send(Method::POST, "/api/logs?advance=true", session("a", t)).await;
    assert_eq!((s, v["error"].as_str()), (StatusCode::CONFLICT, Some("conflict")), "still the same log");
    assert_eq!(h.get("/api/rotations").await.1["rotations"][0]["pointer"], 1, "moved on now");
    let (s, _) = h.send(Method::POST, "/api/logs?advance=true", session("a", t)).await;
    assert_eq!(s, StatusCode::CONFLICT);
    assert_eq!(h.get("/api/rotations").await.1["rotations"][0]["pointer"], 1, "once only");
    let rot = h.state.store.get(&user_pk("admin"), "ROT").await.unwrap().unwrap();
    assert_eq!(rot["advancedBy"], json!([t]), "kept beside the rotations");
    assert!(h.get("/api/rotations").await.1.get("advancedBy").is_none(), "not part of the API's");
}

#[tokio::test]
async fn another_session_started_the_same_second_doesnt_move_the_rotation() {
    let h = H::new().await;
    let t = now() - 4000;
    // "c" is saved first (off rotation: no move); then "a", due, from another device, same second: 409
    assert_eq!(h.send(Method::POST, "/api/logs?advance=true", session("c", t)).await.0, StatusCode::CREATED);
    let (s, v) = h.send(Method::POST, "/api/logs?advance=true", session("a", t)).await;
    // not "already saved" (a retry): the client keeps this session and saves it under another second
    assert_eq!((s, v["error"].as_str()), (StatusCode::CONFLICT, Some("log_exists")), "{v}");
    assert_eq!(h.get("/api/rotations").await.1["rotations"][0]["pointer"], 0, "\"a\" was never saved");
}

#[tokio::test]
async fn a_workout_deleted_during_the_session_keeps_its_name_in_the_log() {
    let h = H::new().await;
    let t = now() - 4000;
    // an off-rotation workout of the user's own, deleted on another device while this session ran
    let (s, w) = h.get("/api/workouts/a").await;
    assert_eq!(s, StatusCode::OK);
    let mut mine = w.clone();
    mine["key"] = json!("Z");
    mine["name"] = json!("Mine");
    let (s, v) = h.send(Method::POST, "/api/workouts", mine).await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let id = v["id"].as_str().unwrap().to_owned();
    assert_eq!(h.call(Method::DELETE, &format!("/api/workouts/{id}"), None).await.0, StatusCode::NO_CONTENT);

    let (s, v) = h.send(Method::POST, "/api/logs?advance=true", session(&id, t)).await;
    assert_eq!(s, StatusCode::BAD_REQUEST, "without its name: {v}");
    let mut named = session(&id, t);
    named["workoutKey"] = json!("Z");
    named["workoutName"] = json!("Mine");
    let (s, v) = h.send(Method::POST, "/api/logs?advance=true", named).await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    assert_eq!((v["log"]["workoutKey"].clone(), v["log"]["workoutName"].clone()), (json!("Z"), json!("Mine")));
    // a workout that is there: its own name, whatever the log says
    let mut claims = session("a", t + 100);
    claims["workoutName"] = json!("Something else");
    let (_, v) = h.send(Method::POST, "/api/logs", claims).await;
    assert_eq!(v["log"]["workoutKey"], "A");
}

#[tokio::test]
async fn an_exercise_deleted_during_the_session_doesnt_block_saving_it() {
    let h = H::new().await;
    let t = now() - 4000;
    let (s, ex) = h.send(Method::POST, "/api/exercises", json!({"name": "My curl", "tracking": "reps", "equipment": "dumbbell",
        "muscles": {"main": ["biceps"], "helps": []}})).await;
    assert_eq!(s, StatusCode::CREATED, "{ex}");
    let id = ex["id"].as_str().unwrap().to_owned();
    assert_eq!(h.call(Method::DELETE, &format!("/api/exercises/{id}"), None).await.0, StatusCode::NO_CONTENT);
    let mut log = session("a", t);
    log["entries"][0]["exerciseId"] = json!(id);
    let (s, v) = h.send(Method::POST, "/api/logs", log).await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    assert_eq!(v["log"]["entries"][0]["exerciseId"], json!(id));
}

#[tokio::test]
async fn a_page_of_logs_says_whether_it_was_cut_short() {
    let h = H::new().await;
    let req = Request::builder().uri("/api/logs?limit=5").header(header::COOKIE, format!("tt_session={}", h.token)).body(Body::empty()).unwrap();
    let res = app(h.state.clone()).oneshot(req).await.unwrap();
    assert_eq!(res.status(), StatusCode::OK);
    assert_eq!(res.headers().get("x-more").and_then(|v| v.to_str().ok()), Some("false"));
}

#[tokio::test]
async fn bad_sessions_are_rejected() {
    let h = H::new().await;
    let t = now() - 4000;
    let mut bad_ex = session("a", t);
    bad_ex["entries"][0]["exerciseId"] = json!("Not an id!");
    let mut extra = session("a", t);
    extra["mood"] = json!("great");
    for body in [session("zzz", t), bad_ex, extra, json!({"workoutId": "a"})] {
        let (s, v) = h.send(Method::POST, "/api/logs", body.clone()).await;
        assert!(s == StatusCode::BAD_REQUEST || s == StatusCode::UNPROCESSABLE_ENTITY, "{body} → {s} {v}");
    }
    assert!(h.get("/api/logs").await.1.as_array().unwrap().is_empty());
}

#[tokio::test]
async fn plate_inventory_defaults_and_updates() {
    let h = H::new().await;
    let (s, inv) = h.get("/api/equipment").await;
    assert_eq!(s, StatusCode::OK);
    assert_eq!(inv["handleKg"], 1.6);
    assert_eq!(inv["plates"], json!([{"kg": 2.0, "count": 4}, {"kg": 1.0, "count": 8}]));

    let body = json!({"handleKg": 1.6, "collarsKg": 0.4, "dumbbells": 2,
        "plates": [{"kg": 1.0, "count": 8}, {"kg": 2.5, "count": 4}, {"kg": 2.0, "count": 4}]});
    let (s, v) = h.send(Method::PUT, "/api/equipment", body).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["plates"][0]["kg"], 2.5, "sorted heaviest first");
    assert_eq!(h.get("/api/equipment").await.1, v);

    let (s, _) = h.send(Method::PUT, "/api/equipment", json!({"handleKg": 1.6, "collarsKg": 0.4, "dumbbells": 9, "plates": []})).await;
    assert_eq!(s, StatusCode::BAD_REQUEST);
}

#[tokio::test]
async fn an_equipment_save_from_an_older_version_is_refused_as_stale() {
    let h = H::new().await;
    let (_, never_saved) = h.get("/api/equipment").await;
    assert_eq!(never_saved["updatedAt"], 0, "never saved: version 0");
    // two devices open the default; one saves, the other's save from the default is refused
    let mut other = never_saved.clone();
    other["dumbbells"] = json!(4);
    let (s, first) = h.send(Method::PUT, "/api/equipment", never_saved.clone()).await;
    assert_eq!(s, StatusCode::OK, "{first}");
    let v1 = first["updatedAt"].as_i64().expect("a version once saved");
    assert_eq!(h.send(Method::PUT, "/api/equipment", other).await.1["error"], "stale");

    let mut a = first.clone();
    a["dumbbells"] = json!(3);
    let (s, second) = h.send(Method::PUT, "/api/equipment", a).await;
    assert_eq!(s, StatusCode::OK, "{second}");
    assert!(second["updatedAt"].as_i64().unwrap() > v1, "a new version, even in the same second");

    let mut stale = first.clone();
    stale["dumbbells"] = json!(1);
    let (s, v) = h.send(Method::PUT, "/api/equipment", stale).await;
    assert_eq!((s, &v["error"]), (StatusCode::CONFLICT, &json!("stale")));
    assert_eq!(h.get("/api/equipment").await.1["dumbbells"], 3, "the newer save kept");
}

#[tokio::test]
async fn preferences_round_trip_and_are_validated() {
    let h = H::new().await;
    for m in [Method::GET, Method::PUT] {
        let (s, _, _) = h.raw(m.clone(), "/api/preferences", Some(json!({"theme": "dark", "accent": "jade"})), false).await;
        assert_eq!(s, StatusCode::UNAUTHORIZED, "{m}");
    }
    assert_eq!(h.get("/api/preferences").await, (StatusCode::OK, json!({})), "nothing set yet");

    for bad in [json!({"theme": "sepia", "accent": "jade"}), json!({"theme": "dark", "accent": "neon"}),
        json!({"theme": "dark"}), json!({"theme": "dark", "accent": "jade", "font": "big"}), json!([])] {
        assert_eq!(h.send(Method::PUT, "/api/preferences", bad.clone()).await.0, StatusCode::BAD_REQUEST, "{bad}");
    }
    let (s, v) = h.send(Method::PUT, "/api/preferences", json!({"theme": "dark", "accent": "jade"})).await;
    assert_eq!((s, v), (StatusCode::OK, json!({"theme": "dark", "accent": "jade"})));
    assert_eq!(h.get("/api/preferences").await.1, json!({"theme": "dark", "accent": "jade"}));
    // the weekly goal on its own keeps the look, and a new look keeps the goal
    let (s, v) = h.send(Method::PUT, "/api/preferences", json!({"weeklyGoal": 4})).await;
    assert_eq!((s, v), (StatusCode::OK, json!({"theme": "dark", "accent": "jade", "weeklyGoal": 4})));
    h.send(Method::PUT, "/api/preferences", json!({"theme": "light", "accent": "iris"})).await;
    assert_eq!(h.get("/api/preferences").await.1, json!({"theme": "light", "accent": "iris", "weeklyGoal": 4}));
    // the language on its own keeps the rest
    let (s, v) = h.send(Method::PUT, "/api/preferences", json!({"language": "fr"})).await;
    assert_eq!((s, v), (StatusCode::OK, json!({"theme": "light", "accent": "iris", "weeklyGoal": 4, "language": "fr"})));
    assert_eq!(h.send(Method::PUT, "/api/preferences", json!({"language": "de"})).await.0, StatusCode::BAD_REQUEST);
    for bad in [json!({"weeklyGoal": 0}), json!({"weeklyGoal": 8}), json!({}), json!({"accent": "iris", "weeklyGoal": 2})] {
        assert_eq!(h.send(Method::PUT, "/api/preferences", bad.clone()).await.0, StatusCode::BAD_REQUEST, "{bad}");
    }
    h.send(Method::PUT, "/api/preferences", json!({"theme": "dark", "accent": "jade"})).await;

    // CSRF guard: a PUT without the custom header is refused and changes nothing.
    let req = Request::builder().method(Method::PUT).uri("/api/preferences")
        .header(header::COOKIE, format!("tt_session={}", h.token)).header(header::CONTENT_TYPE, "application/json")
        .body(Body::from(json!({"theme": "light", "accent": "ember"}).to_string())).unwrap();
    assert_eq!(app(h.state.clone()).oneshot(req).await.unwrap().status(), StatusCode::FORBIDDEN);
    assert_eq!(h.get("/api/preferences").await.1["theme"], "dark");
}

/// What a user can run into saving a session: its own words (a reason), never a plain `invalid` or text.
#[tokio::test]
async fn session_limits_a_user_can_reach_have_their_own_reasons() {
    let h = H::new().await;
    let t = now() - 4000;
    // a long workout (24 blocks × 8 items, add-ons after) logs more than 64 entries: fine under the sets cap
    let mut long = session("a", t);
    long["entries"] = json!((0..100).map(|i| json!({"exerciseId": "plank", "block": i % 24, "sets": [{"round": 1, "durationSec": 30}]})).collect::<Vec<_>>());
    let (s, v) = h.send(Method::POST, "/api/logs", long).await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    // more plates on a side than a log keeps
    let mut plates = session("a", t + 10);
    plates["entries"][0]["sets"][0]["platesPerSide"] = json!(vec![1.0; 21]);
    let (s, v) = h.send(Method::POST, "/api/logs", plates).await;
    assert_eq!((s, v["reason"].as_str(), v["vars"]["max"].as_u64()), (StatusCode::BAD_REQUEST, Some("log_plates"), Some(20)), "{v}");
    // a log just over its size cap: our refusal, not the body limit's plain 413
    let mut big = session("a", t + 20);
    // (within every other cap: plates whose weights print long, as 0.1 + 0.2 does)
    let odd = 0.1 + 0.2;
    let sets: Vec<Value> = (0..40).map(|_| json!({"round": 1, "reps": 5, "weightKg": odd, "platesPerSide": vec![odd; 20], "difficulty": 3})).collect();
    big["entries"] = json!((0..15).map(|_| json!({"exerciseId": "floor-press", "block": 0, "sets": sets})).collect::<Vec<_>>());
    let len = big.to_string().len();
    assert!(len > 256 * 1024, "the test log is over the cap ({len} bytes)");
    let (s, v) = h.send(Method::POST, "/api/logs", big).await;
    assert_eq!((s, v["reason"].as_str()), (StatusCode::BAD_REQUEST, Some("log_large")), "{v}");
}
