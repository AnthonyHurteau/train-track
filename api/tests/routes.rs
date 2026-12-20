//! Router tests: the full axum app over an in-memory store, driven with `oneshot`.

use axum::body::Body;
use axum::http::{header, Method, Request, Response, StatusCode};
use http_body_util::BodyExt;
use serde_json::{json, Value};
use std::sync::Arc;
use tower::ServiceExt;
use train_track_api::auth::{hash_password, sha256_hex, user_pk, LOCKOUT_SECS, MAX_FAILED_LOGINS, SESSION_IDLE_SECS, SESSION_MAX_SECS};
use train_track_api::seed::{ensure_admin, SecretSink};
use train_track_api::store::memory::MemoryStore;
use train_track_api::store::{now_secs, Item, PutMode, Store, Update};
use train_track_api::{app, AppState, Config};

const PASSWORD: &str = "initial-password-123";
const COOKIE: &str = "tt_session";

struct Harness {
    store: Arc<MemoryStore>,
    state: AppState,
}

impl Harness {
    async fn new() -> Self {
        let store = Arc::new(MemoryStore::new());
        let profile = json!({
            "pk": user_pk("admin"), "sk": "PROFILE", "username": "admin",
            "passwordHash": hash_password(PASSWORD).unwrap(),
            "failedLogins": 0, "lockedUntil": 0, "mustChangePassword": true,
        });
        store.put(obj(profile), PutMode::Overwrite).await.unwrap();
        let config = Config { secure_cookies: false, admin_username: "admin".into(), admin_password_hash: None };
        let state = AppState { store: store.clone(), config: Arc::new(config), push: None };
        Self { store, state }
    }

    async fn send(&self, req: Request<Body>) -> Response<Body> {
        app(self.state.clone()).oneshot(req).await.unwrap()
    }

    async fn login(&self, username: &str, password: &str) -> Response<Body> {
        self.send(req(Method::POST, "/api/auth/login", None, Some(json!({"username": username, "password": password}))))
            .await
    }

    /// Logs in and returns the raw session token.
    async fn token(&self) -> String {
        let res = self.login("admin", PASSWORD).await;
        assert_eq!(res.status(), StatusCode::OK);
        session_token(&res).expect("login sets a session cookie")
    }

    async fn session(&self, token: &str) -> Option<Item> {
        self.store.get(&format!("SESSION#{}", sha256_hex(token)), "SESSION").await.unwrap()
    }

    async fn profile(&self) -> Item {
        self.store.get(&user_pk("admin"), "PROFILE").await.unwrap().unwrap()
    }
}

fn obj(v: Value) -> Item {
    let Value::Object(m) = v else { panic!("object") };
    m
}

/// A request with the CSRF header set; use `raw` for anything else.
fn req(method: Method, uri: &str, token: Option<&str>, body: Option<Value>) -> Request<Body> {
    let mut b = Request::builder().method(method).uri(uri).header("x-requested-with", "train-track");
    if let Some(t) = token {
        b = b.header(header::COOKIE, format!("{COOKIE}={t}"));
    }
    match body {
        Some(v) => b.header(header::CONTENT_TYPE, "application/json").body(Body::from(v.to_string())).unwrap(),
        None => b.body(Body::empty()).unwrap(),
    }
}

fn session_token(res: &Response<Body>) -> Option<String> {
    let v = res.headers().get(header::SET_COOKIE)?.to_str().ok()?;
    let rest = v.strip_prefix(&format!("{COOKIE}="))?;
    Some(rest.split(';').next()?.to_owned())
}

async fn json_body(res: Response<Body>) -> Value {
    let bytes = res.into_body().collect().await.unwrap().to_bytes();
    serde_json::from_slice(&bytes).unwrap_or(Value::Null)
}

// ── Middleware ─────────────────────────────────────────────────────────────

#[tokio::test]
async fn health_is_public_and_not_cacheable() {
    let h = Harness::new().await;
    let res = h.send(Request::get("/api/health").body(Body::empty()).unwrap()).await;
    assert_eq!(res.status(), StatusCode::OK);
    assert_eq!(res.headers()[header::CACHE_CONTROL], "no-store");
    assert_eq!(json_body(res).await, json!({"ok": true}));
}

#[tokio::test]
async fn every_response_is_no_store_even_errors() {
    let h = Harness::new().await;
    for res in [
        h.send(Request::get("/api/nope").body(Body::empty()).unwrap()).await,
        h.send(Request::get("/api/auth/me").body(Body::empty()).unwrap()).await,
        h.send(Request::post("/api/auth/login").body(Body::empty()).unwrap()).await,
    ] {
        assert_eq!(res.headers()[header::CACHE_CONTROL], "no-store", "status {}", res.status());
    }
}

#[tokio::test]
async fn unknown_route_is_json_404() {
    let h = Harness::new().await;
    let res = h.send(Request::get("/elsewhere").body(Body::empty()).unwrap()).await;
    assert_eq!(res.status(), StatusCode::NOT_FOUND);
    assert_eq!(json_body(res).await["error"], "not_found");
}

#[tokio::test]
async fn csrf_guard_blocks_mutations_without_header() {
    let h = Harness::new().await;
    let body = json!({"username": "admin", "password": PASSWORD}).to_string();
    for header_value in [None, Some("XMLHttpRequest"), Some("")] {
        let mut b = Request::post("/api/auth/login").header(header::CONTENT_TYPE, "application/json");
        if let Some(v) = header_value {
            b = b.header("x-requested-with", v);
        }
        let res = h.send(b.body(Body::from(body.clone())).unwrap()).await;
        assert_eq!(res.status(), StatusCode::FORBIDDEN, "header {header_value:?}");
        assert!(res.headers().get(header::SET_COOKIE).is_none());
    }
    for m in [Method::PUT, Method::DELETE, Method::PATCH] {
        let res = h.send(Request::builder().method(m.clone()).uri("/api/health").body(Body::empty()).unwrap()).await;
        assert_eq!(res.status(), StatusCode::FORBIDDEN, "{m}");
    }
}

#[tokio::test]
async fn oversized_body_is_rejected() {
    let h = Harness::new().await;
    let big = json!({"username": "admin", "password": "x".repeat(600 * 1024)});
    let res = h.send(req(Method::POST, "/api/auth/login", None, Some(big))).await;
    assert_eq!(res.status(), StatusCode::PAYLOAD_TOO_LARGE);
    assert_eq!(res.headers()[header::CONTENT_TYPE], "application/json");
    assert_eq!(json_body(res).await["error"], "too_large", "our JSON, not the limit's plain text");
    // said up front (Content-Length): refused before it's read, in our JSON too
    let body = json!({"username": "admin", "password": "x".repeat(600 * 1024)}).to_string();
    let r = Request::post("/api/auth/login")
        .header("x-requested-with", "train-track")
        .header(header::CONTENT_TYPE, "application/json")
        .header(header::CONTENT_LENGTH, body.len())
        .body(Body::from(body))
        .unwrap();
    let res = h.send(r).await;
    assert_eq!(res.status(), StatusCode::PAYLOAD_TOO_LARGE);
    assert_eq!(res.headers()[header::CACHE_CONTROL], "no-store");
    assert_eq!(json_body(res).await["error"], "too_large");
    // a `Strict` / `Versioned` body (signed in) over the limit, not said up front: our 413 too
    let token = session_token(&h.login("admin", PASSWORD).await).unwrap();
    h.store.update(&user_pk("admin"), "PROFILE", Update::new().set("mustChangePassword", false)).await.unwrap();
    for (m, uri) in [(Method::PUT, "/api/preferences"), (Method::PUT, "/api/equipment"), (Method::PUT, "/api/workouts/a")] {
        let res = h.send(req(m, uri, Some(&token), Some(json!({"notes": "x".repeat(600 * 1024)})))).await;
        assert_eq!(res.status(), StatusCode::PAYLOAD_TOO_LARGE, "{uri}");
        assert_eq!(json_body(res).await["error"], "too_large", "{uri}");
    }
}

// ── Login ──────────────────────────────────────────────────────────────────

#[tokio::test]
async fn bad_login_bodies_are_rejected() {
    let h = Harness::new().await;
    let cases = [
        Body::from("not json"),
        Body::from(json!({"username": "admin"}).to_string()),
        Body::from(json!({"username": "admin", "password": PASSWORD, "admin": true}).to_string()),
        Body::from(json!({"username": 1, "password": PASSWORD}).to_string()),
    ];
    for body in cases {
        let r = Request::post("/api/auth/login")
            .header("x-requested-with", "train-track")
            .header(header::CONTENT_TYPE, "application/json")
            .body(body)
            .unwrap();
        let res = h.send(r).await;
        assert_eq!(res.status(), StatusCode::BAD_REQUEST);
        assert!(res.headers().get(header::SET_COOKIE).is_none());
        let v = json_body(res).await;
        assert_eq!((v["error"].as_str(), v["reason"].as_str()), (Some("bad_request"), Some("invalid")), "{v}");
    }
    // Missing content type: our JSON too.
    let r = Request::post("/api/auth/login")
        .header("x-requested-with", "train-track")
        .body(Body::from(json!({"username": "admin", "password": PASSWORD}).to_string()))
        .unwrap();
    let res = h.send(r).await;
    assert_eq!(res.status(), StatusCode::BAD_REQUEST);
    assert_eq!(json_body(res).await["reason"], "invalid");
}

/// Every body the API reads answers a malformed one with its JSON error (`error` + `reason`), never
/// axum's plain-text 400/415/422.
#[tokio::test]
async fn malformed_bodies_get_json_errors_everywhere() {
    let h = Harness::new().await;
    let token = h.token().await;
    let mut p = h.profile().await;
    p.insert("mustChangePassword".into(), json!(false));
    h.store.put(p, PutMode::Overwrite).await.unwrap();
    for (m, uri) in [
        (Method::POST, "/api/auth/password"),
        (Method::POST, "/api/admin/users"),
        (Method::PATCH, "/api/admin/users/someone"),
        (Method::PUT, "/api/preferences"),
        (Method::POST, "/api/logs"),
    ] {
        for body in [Body::from("not json"), Body::from(json!({"what": 1}).to_string()), Body::from("[]")] {
            let r = Request::builder()
                .method(m.clone())
                .uri(uri)
                .header("x-requested-with", "train-track")
                .header(header::CONTENT_TYPE, "application/json")
                .header(header::COOKIE, format!("{COOKIE}={token}"))
                .body(body)
                .unwrap();
            let res = h.send(r).await;
            let status = res.status();
            let v = json_body(res).await;
            assert_eq!((status, v["error"].as_str(), v["reason"].as_str()), (StatusCode::BAD_REQUEST, Some("bad_request"), Some("invalid")), "{m} {uri}: {v}");
        }
    }
}

#[tokio::test]
async fn login_success_sets_hardened_cookie_and_session() {
    let h = Harness::new().await;
    let res = h.login("  ADMIN ", PASSWORD).await; // trimmed + case-insensitive
    assert_eq!(res.status(), StatusCode::OK);
    let cookie = res.headers()[header::SET_COOKIE].to_str().unwrap().to_owned();
    assert!(cookie.contains("HttpOnly") && cookie.contains("SameSite=Strict"));
    let token = session_token(&res).unwrap();
    assert_eq!(token.len(), 43);
    assert_eq!(json_body(res).await, json!({"username": "admin", "mustChangePassword": true, "admin": true}));

    let s = h.session(&token).await.unwrap();
    assert_eq!(s["username"], "admin");
    assert_eq!(s["ttl"].as_i64().unwrap() - s["createdAt"].as_i64().unwrap(), SESSION_IDLE_SECS);
}

#[tokio::test]
async fn wrong_password_and_unknown_user_look_the_same() {
    let h = Harness::new().await;
    let wrong = h.login("admin", "nope").await;
    let unknown = h.login("mallory", "nope").await;
    let too_long = h.login(&"a".repeat(65), "nope").await;
    let empty = h.login("", "nope").await;
    let mut bodies = vec![];
    for res in [wrong, unknown, too_long, empty] {
        assert_eq!(res.status(), StatusCode::UNAUTHORIZED);
        assert!(res.headers().get(header::SET_COOKIE).is_none());
        bodies.push(json_body(res).await);
    }
    assert!(bodies.windows(2).all(|w| w[0] == w[1]), "{bodies:?}");
    assert!(h.store.get(&user_pk("mallory"), "PROFILE").await.unwrap().is_none(), "no record created");
}

#[tokio::test]
async fn lockout_after_repeated_failures() {
    let h = Harness::new().await;
    for i in 1..MAX_FAILED_LOGINS {
        assert_eq!(h.login("admin", "wrong").await.status(), StatusCode::UNAUTHORIZED);
        assert_eq!(h.profile().await["failedLogins"], i);
    }
    assert_eq!(h.login("admin", "wrong").await.status(), StatusCode::UNAUTHORIZED);
    let p = h.profile().await;
    assert_eq!(p["failedLogins"], 0);
    let locked_until = p["lockedUntil"].as_i64().unwrap();
    assert!((locked_until - now_secs() - LOCKOUT_SECS).abs() <= 2);

    // Even the right password is refused while locked.
    let res = h.login("admin", PASSWORD).await;
    assert_eq!(res.status(), StatusCode::TOO_MANY_REQUESTS);
    let retry: i64 = res.headers()["retry-after"].to_str().unwrap().parse().unwrap();
    assert!(retry > 0 && retry <= LOCKOUT_SECS);
    assert_eq!(json_body(res).await["error"], "too_many_attempts");

    // Once the lock lapses, login works again.
    let mut p = h.profile().await;
    p.insert("lockedUntil".into(), (now_secs() - 1).into());
    h.store.put(p, PutMode::Overwrite).await.unwrap();
    assert_eq!(h.login("admin", PASSWORD).await.status(), StatusCode::OK);
}

#[tokio::test]
async fn unknown_names_lock_like_real_ones() {
    let h = Harness::new().await;
    for _ in 0..MAX_FAILED_LOGINS {
        assert_eq!(h.login("mallory", "wrong").await.status(), StatusCode::UNAUTHORIZED);
        assert_eq!(h.login("admin", "wrong").await.status(), StatusCode::UNAUTHORIZED);
    }
    // the same answer either way: a 429 doesn't tell that "admin" exists
    let (unknown, known) = (h.login("mallory", "wrong").await, h.login("admin", "wrong").await);
    assert_eq!((unknown.status(), known.status()), (StatusCode::TOO_MANY_REQUESTS, StatusCode::TOO_MANY_REQUESTS));
    assert_eq!(json_body(unknown).await, json_body(known).await);
    let lane = h.store.get("NOUSER#mallory", "LOCK").await.unwrap().unwrap();
    assert!(lane["ttl"].as_i64().unwrap() > now_secs() + LOCKOUT_SECS, "kept past its lock, then reaped");
    assert!(h.store.get(&user_pk("mallory"), "PROFILE").await.unwrap().is_none(), "no account made");
}

#[tokio::test]
async fn wrong_current_passwords_count_against_the_lock() {
    let h = Harness::new().await;
    let token = h.token().await;
    let change = |current: &'static str| {
        req(Method::POST, "/api/auth/password", Some(&token), Some(json!({"currentPassword": current, "newPassword": "a brand new password"})))
    };
    for _ in 0..MAX_FAILED_LOGINS {
        assert_eq!(h.send(change("guess")).await.status(), StatusCode::BAD_REQUEST);
    }
    assert_eq!(h.send(change(PASSWORD)).await.status(), StatusCode::TOO_MANY_REQUESTS, "locked, even the right one");
    // a lock of its own: sign-in isn't locked by the owner's typos, nor the change by strangers' guesses
    assert_eq!(h.login("admin", PASSWORD).await.status(), StatusCode::OK);
    let h = Harness::new().await;
    let token = h.token().await;
    for _ in 0..MAX_FAILED_LOGINS {
        h.login("admin", "a stranger's guess").await;
    }
    assert_eq!(h.login("admin", PASSWORD).await.status(), StatusCode::TOO_MANY_REQUESTS, "sign-in locked");
    let body = json!({"currentPassword": PASSWORD, "newPassword": "a brand new password"});
    assert_eq!(h.send(req(Method::POST, "/api/auth/password", Some(&token), Some(body))).await.status(), StatusCode::NO_CONTENT);
}

fn device_cookie(res: &Response<Body>) -> Option<String> {
    res.headers().get_all(header::SET_COOKIE).iter().filter_map(|v| v.to_str().ok()).find_map(|v| {
        let rest = v.strip_prefix("tt_device=")?;
        assert!(v.contains("Path=/api/auth/login") && v.contains("HttpOnly") && v.contains("SameSite=Strict"), "{v}");
        Some(rest.split(';').next()?.to_owned())
    })
}

impl Harness {
    async fn login_on(&self, device: Option<&str>, password: &str) -> Response<Body> {
        let mut r = req(Method::POST, "/api/auth/login", None, Some(json!({"username": "admin", "password": password})));
        if let Some(d) = device {
            r.headers_mut().insert(header::COOKIE, format!("tt_device={d}").parse().unwrap());
        }
        self.send(r).await
    }
}

#[tokio::test]
async fn a_stranger_cant_lock_the_owner_out_of_a_known_device() {
    let h = Harness::new().await;
    let res = h.login_on(None, PASSWORD).await;
    assert_eq!(res.status(), StatusCode::OK);
    let device = device_cookie(&res).expect("a device cookie");

    // Someone else guesses until the account locks.
    for _ in 0..MAX_FAILED_LOGINS {
        h.login_on(None, "wrong").await;
    }
    assert_eq!(h.login_on(None, PASSWORD).await.status(), StatusCode::TOO_MANY_REQUESTS);
    // The owner's device still signs in, keeps its cookie, and leaves the strangers' lock in place.
    let res = h.login_on(Some(&device), PASSWORD).await;
    assert_eq!(res.status(), StatusCode::OK);
    assert_eq!(device_cookie(&res).as_deref(), Some(device.as_str()));
    assert_eq!(h.login_on(None, PASSWORD).await.status(), StatusCode::TOO_MANY_REQUESTS);

    // A known device has its own lock: a stolen cookie only buys a few guesses.
    for _ in 0..MAX_FAILED_LOGINS {
        assert_eq!(h.login_on(Some(&device), "wrong").await.status(), StatusCode::UNAUTHORIZED);
    }
    assert_eq!(h.login_on(Some(&device), PASSWORD).await.status(), StatusCode::TOO_MANY_REQUESTS);

    // A made-up or another user's cookie is no device: the shared lock applies.
    assert_eq!(h.login_on(Some(&"x".repeat(43)), PASSWORD).await.status(), StatusCode::TOO_MANY_REQUESTS);
}

#[tokio::test]
async fn a_password_change_or_reset_forgets_the_devices() {
    let h = Harness::new().await;
    let devices = || async { h.store.query(&user_pk("admin"), "DEVICE#").await.unwrap().len() };
    let token = h.token().await;
    assert_eq!(devices().await, 1);
    let res = h
        .send(req(Method::POST, "/api/auth/password", Some(&token), Some(json!({"currentPassword": PASSWORD, "newPassword": "a brand new password"}))))
        .await;
    assert_eq!(res.status(), StatusCode::NO_CONTENT);
    assert_eq!(devices().await, 0);

    assert_eq!(h.login_on(None, "a brand new password").await.status(), StatusCode::OK);
    assert_eq!(devices().await, 1);
    train_track_api::users::reset_password(&h.state, "admin", "admin").await.unwrap();
    assert_eq!(devices().await, 0);
}

#[tokio::test]
async fn devices_are_remembered_up_to_a_limit() {
    let h = Harness::new().await;
    for _ in 0..train_track_api::auth::devices::MAX_DEVICES + 3 {
        assert_eq!(h.login_on(None, PASSWORD).await.status(), StatusCode::OK);
    }
    let n = h.store.query(&user_pk("admin"), "DEVICE#").await.unwrap().len();
    assert_eq!(n, train_track_api::auth::devices::MAX_DEVICES);
}

#[tokio::test]
async fn successful_login_resets_failure_count() {
    let h = Harness::new().await;
    h.login("admin", "wrong").await;
    h.login("admin", "wrong").await;
    assert_eq!(h.profile().await["failedLogins"], 2);
    h.token().await;
    assert_eq!(h.profile().await["failedLogins"], 0);
}

// ── Sessions ───────────────────────────────────────────────────────────────

#[tokio::test]
async fn me_requires_a_valid_session() {
    let h = Harness::new().await;
    let fake = "A".repeat(43);
    for token in [None, Some("short"), Some(fake.as_str())] {
        let res = h.send(req(Method::GET, "/api/auth/me", token, None)).await;
        assert_eq!(res.status(), StatusCode::UNAUTHORIZED, "{token:?}");
        assert_eq!(json_body(res).await["error"], "unauthorized");
    }
}

#[tokio::test]
async fn me_returns_profile_and_reissues_cookie() {
    let h = Harness::new().await;
    let token = h.token().await;
    let res = h.send(req(Method::GET, "/api/auth/me", Some(&token), None)).await;
    assert_eq!(res.status(), StatusCode::OK);
    assert_eq!(session_token(&res).as_deref(), Some(token.as_str()));
    assert_eq!(json_body(res).await["username"], "admin");
}

#[tokio::test]
async fn session_slides_after_a_day() {
    let h = Harness::new().await;
    let token = h.token().await;

    // Fresh session: no write on use.
    let before = h.session(&token).await.unwrap();
    h.send(req(Method::GET, "/api/auth/me", Some(&token), None)).await;
    assert_eq!(h.session(&token).await.unwrap(), before);

    // Last renewed two days ago: expiry moves forward.
    let mut s = before.clone();
    let old = now_secs() - 2 * 24 * 3600;
    s.insert("renewedAt".into(), old.into());
    s.insert("ttl".into(), (old + SESSION_IDLE_SECS).into());
    h.store.put(s, PutMode::Overwrite).await.unwrap();
    assert_eq!(h.send(req(Method::GET, "/api/auth/me", Some(&token), None)).await.status(), StatusCode::OK);
    let after = h.session(&token).await.unwrap();
    let renewed = after["renewedAt"].as_i64().unwrap();
    assert!(renewed >= now_secs() - 2);
    assert_eq!(after["ttl"].as_i64().unwrap(), renewed + SESSION_IDLE_SECS);
}

#[tokio::test]
async fn idle_expired_session_is_rejected() {
    let h = Harness::new().await;
    let token = h.token().await;
    let mut s = h.session(&token).await.unwrap();
    s.insert("ttl".into(), (now_secs() - 1).into());
    h.store.put(s, PutMode::Overwrite).await.unwrap();
    assert_eq!(h.send(req(Method::GET, "/api/auth/me", Some(&token), None)).await.status(), StatusCode::UNAUTHORIZED);
}

#[tokio::test]
async fn absolute_cap_ends_session_even_when_active() {
    let h = Harness::new().await;
    let token = h.token().await;
    let mut s = h.session(&token).await.unwrap();
    s.insert("createdAt".into(), (now_secs() - SESSION_MAX_SECS - 1).into());
    s.insert("renewedAt".into(), now_secs().into());
    h.store.put(s, PutMode::Overwrite).await.unwrap();
    assert_eq!(h.send(req(Method::GET, "/api/auth/me", Some(&token), None)).await.status(), StatusCode::UNAUTHORIZED);
    assert!(h.session(&token).await.is_none(), "capped session is deleted");
    assert!(h.store.query(&user_pk("admin"), "SESS#").await.unwrap().is_empty());
}

#[tokio::test]
async fn logout_deletes_session_and_clears_cookie() {
    let h = Harness::new().await;
    let token = h.token().await;
    let res = h.send(req(Method::POST, "/api/auth/logout", Some(&token), None)).await;
    assert_eq!(res.status(), StatusCode::NO_CONTENT);
    assert!(res.headers()[header::SET_COOKIE].to_str().unwrap().contains("Max-Age=0"));
    assert!(h.session(&token).await.is_none());
    assert_eq!(h.send(req(Method::GET, "/api/auth/me", Some(&token), None)).await.status(), StatusCode::UNAUTHORIZED);
    assert_eq!(h.send(req(Method::POST, "/api/auth/logout", None, None)).await.status(), StatusCode::UNAUTHORIZED);
}

// ── Password change ────────────────────────────────────────────────────────

fn change(token: &str, current: &str, new: &str) -> Request<Body> {
    req(Method::POST, "/api/auth/password", Some(token), Some(json!({"currentPassword": current, "newPassword": new})))
}

#[tokio::test]
async fn password_change_validates_input() {
    let h = Harness::new().await;
    let token = h.token().await;
    for (cur, new) in [(PASSWORD, "short"), (PASSWORD, &*"x".repeat(257)), ("wrong", "a-long-enough-password")] {
        let res = h.send(change(&token, cur, new)).await;
        assert_eq!(res.status(), StatusCode::BAD_REQUEST);
        assert_eq!(json_body(res).await["error"], "bad_request");
    }
    assert_eq!(h.send(change("A".repeat(43).as_str(), PASSWORD, "a-long-enough-password")).await.status(), StatusCode::UNAUTHORIZED);
    // 12 multibyte chars is enough: length is counted in characters.
    assert_eq!(h.send(change(&token, PASSWORD, "ééééééééééé")).await.status(), StatusCode::BAD_REQUEST);
    assert_eq!(h.send(change(&token, PASSWORD, "éééééééééééé")).await.status(), StatusCode::NO_CONTENT);
}

#[tokio::test]
async fn password_change_revokes_other_sessions() {
    let h = Harness::new().await;
    let mine = h.token().await;
    let other = h.token().await;
    let new = "brand-new-password-456";

    assert_eq!(h.send(change(&mine, PASSWORD, new)).await.status(), StatusCode::NO_CONTENT);
    assert_eq!(h.profile().await["mustChangePassword"], false);
    assert!(h.session(&mine).await.is_some());
    assert!(h.session(&other).await.is_none());
    assert_eq!(h.send(req(Method::GET, "/api/auth/me", Some(&other), None)).await.status(), StatusCode::UNAUTHORIZED);

    let me = h.send(req(Method::GET, "/api/auth/me", Some(&mine), None)).await;
    assert_eq!(json_body(me).await["mustChangePassword"], false);
    assert_eq!(h.login("admin", PASSWORD).await.status(), StatusCode::UNAUTHORIZED);
    assert_eq!(h.login("admin", new).await.status(), StatusCode::OK);
}

// ── Seeding ────────────────────────────────────────────────────────────────

#[derive(Default)]
struct CaptureSink(std::sync::Mutex<Vec<String>>);

#[async_trait::async_trait]
impl SecretSink for CaptureSink {
    async fn store_admin_password(&self, _username: &str, password: &str) -> anyhow::Result<()> {
        self.0.lock().unwrap().push(password.to_owned());
        Ok(())
    }
}

#[tokio::test]
async fn ensure_admin_seeds_once_and_password_works() {
    let store = Arc::new(MemoryStore::new());
    let sink = CaptureSink::default();
    ensure_admin(store.as_ref(), &sink, "admin").await.unwrap();
    ensure_admin(store.as_ref(), &sink, "admin").await.unwrap();
    let passwords = sink.0.lock().unwrap().clone();
    assert_eq!(passwords.len(), 1, "second run is a no-op");
    let password = &passwords[0];
    assert_eq!(password.len(), 24);

    let profile = store.get(&user_pk("admin"), "PROFILE").await.unwrap().unwrap();
    assert!(!profile.values().any(|v| v.as_str() == Some(password)), "plaintext not stored");
    assert_eq!(profile["mustChangePassword"], true);

    let state = AppState { store, config: Arc::new(Config { secure_cookies: false, admin_username: "admin".into(), admin_password_hash: None }), push: None };
    let res = app(state)
        .oneshot(req(Method::POST, "/api/auth/login", None, Some(json!({"username": "admin", "password": password}))))
        .await
        .unwrap();
    assert_eq!(res.status(), StatusCode::OK);
}

/// Deployed: the built-in admin doesn't exist until its first sign-in, which creates it from the hash.
fn deployed(hash: Option<String>) -> (Arc<MemoryStore>, AppState) {
    let store = Arc::new(MemoryStore::new());
    let config = Config { secure_cookies: false, admin_username: "coach".into(), admin_password_hash: hash };
    (store.clone(), AppState { store, config: Arc::new(config), push: None })
}

async fn login_as(state: &AppState, username: &str, password: &str) -> StatusCode {
    app(state.clone())
        .oneshot(req(Method::POST, "/api/auth/login", None, Some(json!({"username": username, "password": password}))))
        .await
        .unwrap()
        .status()
}

#[tokio::test]
async fn the_admin_is_created_at_its_first_sign_in() {
    let (store, state) = deployed(Some(hash_password(PASSWORD).unwrap()));
    assert!(store.get(&user_pk("coach"), "PROFILE").await.unwrap().is_none(), "nothing before");
    assert_eq!(login_as(&state, "coach", PASSWORD).await, StatusCode::OK);
    let p = store.get(&user_pk("coach"), "PROFILE").await.unwrap().unwrap();
    assert_eq!(p["mustChangePassword"], true);
    assert!(store.get(&user_pk("coach"), "SEED").await.unwrap().is_some(), "starting workouts given");
    // and it is the same account from then on
    assert_eq!(login_as(&state, "coach", PASSWORD).await, StatusCode::OK);
    assert_eq!(store.get(&user_pk("coach"), "PROFILE").await.unwrap().unwrap()["createdAt"], p["createdAt"]);
}

#[tokio::test]
async fn a_wrong_password_still_fails_and_counts_against_the_new_admin() {
    let (store, state) = deployed(Some(hash_password(PASSWORD).unwrap()));
    assert_eq!(login_as(&state, "coach", "not-the-password").await, StatusCode::UNAUTHORIZED);
    assert_eq!(store.get(&user_pk("coach"), "PROFILE").await.unwrap().unwrap()["failedLogins"], 1);
}

#[tokio::test]
async fn only_the_admin_name_creates_an_account_and_only_with_a_hash() {
    let (store, state) = deployed(Some(hash_password(PASSWORD).unwrap()));
    assert_eq!(login_as(&state, "someone", PASSWORD).await, StatusCode::UNAUTHORIZED);
    assert!(store.get(&user_pk("someone"), "PROFILE").await.unwrap().is_none());

    let (store, state) = deployed(None);
    assert_eq!(login_as(&state, "coach", PASSWORD).await, StatusCode::UNAUTHORIZED);
    assert!(store.get(&user_pk("coach"), "PROFILE").await.unwrap().is_none());
}

#[tokio::test]
async fn the_program_is_checked_at_the_first_sign_in_only() {
    let h = Harness::new().await;
    assert_eq!(h.login("admin", PASSWORD).await.status(), StatusCode::OK);
    assert_eq!(h.profile().await["programSeeded"], true);
    assert!(h.store.get(&user_pk("admin"), "SEED").await.unwrap().is_some());
    // later sign-ins don't look again: even with the marker gone, nothing is re-seeded
    h.store.delete(&user_pk("admin"), "SEED").await.unwrap();
    h.store.delete(&user_pk("admin"), "WO#a").await.unwrap();
    assert_eq!(h.login("admin", PASSWORD).await.status(), StatusCode::OK);
    assert!(h.store.get(&user_pk("admin"), "WO#a").await.unwrap().is_none());
}
