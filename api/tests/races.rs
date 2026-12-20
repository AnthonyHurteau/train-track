//! Writes that land between a route's read and its write. `Interleave` wraps the in-memory store and runs
//! one other write right before a chosen operation, so each race is played out exactly, every run.

use async_trait::async_trait;
use axum::body::Body;
use axum::http::{header, Method, Request, StatusCode};
use serde_json::{json, Value};
use std::future::Future;
use std::pin::Pin;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use tower::ServiceExt;
use train_track_api::auth::{hash_password, sha256_hex, user_pk, verify_password, MAX_FAILED_LOGINS};
use train_track_api::library::Library;
use train_track_api::model::{Rotation, Rotations};
use train_track_api::push::{self, AlarmRequest, Delivery, Sender, SetOutcome, Waker, MAX_STARTS};
use train_track_api::store::memory::MemoryStore;
use train_track_api::store::{Cond, Item, PutMode, Store, StoreError, Update};
use train_track_api::{app, AppState, Config};

const PASSWORD: &str = "initial-password-123";

type Action = Box<dyn FnOnce(Arc<MemoryStore>) -> Pin<Box<dyn Future<Output = ()> + Send>> + Send>;

struct Hook {
    op: &'static str,
    pk: String,
    sk: String,
    /// Matching operations to let through first.
    skip: usize,
    action: Action,
}

/// The memory store, plus one write of someone else's just before the operation a test names.
#[derive(Default)]
struct Interleave {
    inner: Arc<MemoryStore>,
    hook: Mutex<Option<Hook>>,
}

impl Interleave {
    /// Before the `skip`+1-th `op` ("put" or "update") on `pk` / an `sk` starting with `sk`, run `action`.
    fn before<F, Fut>(&self, op: &'static str, pk: &str, sk: &str, skip: usize, action: F)
    where
        F: FnOnce(Arc<MemoryStore>) -> Fut + Send + 'static,
        Fut: Future<Output = ()> + Send + 'static,
    {
        let action: Action = Box::new(move |s| Box::pin(action(s)));
        *self.hook.lock().unwrap() = Some(Hook { op, pk: pk.into(), sk: sk.into(), skip, action });
    }

    async fn at(&self, op: &str, pk: &str, sk: &str) {
        let action = {
            let mut hook = self.hook.lock().unwrap();
            match hook.as_mut() {
                Some(h) if h.op == op && h.pk == pk && sk.starts_with(&h.sk) => {
                    if h.skip > 0 {
                        h.skip -= 1;
                        None
                    } else {
                        hook.take().map(|h| h.action)
                    }
                }
                _ => None,
            }
        };
        if let Some(a) = action {
            a(self.inner.clone()).await;
        }
    }

    fn fired(&self) -> bool {
        self.hook.lock().unwrap().is_none()
    }
}

fn key(item: &Item) -> (String, String) {
    let s = |k: &str| item.get(k).and_then(Value::as_str).unwrap_or_default().to_owned();
    (s("pk"), s("sk"))
}

#[async_trait]
impl Store for Interleave {
    async fn get(&self, pk: &str, sk: &str) -> Result<Option<Item>, StoreError> {
        self.inner.get(pk, sk).await
    }
    async fn put_when(&self, item: Item, when: &[Cond]) -> Result<(), StoreError> {
        let (pk, sk) = key(&item);
        self.at("put", &pk, &sk).await;
        self.inner.put_when(item, when).await
    }
    async fn update(&self, pk: &str, sk: &str, update: Update) -> Result<Item, StoreError> {
        self.at("update", pk, sk).await;
        self.inner.update(pk, sk, update).await
    }
    async fn delete(&self, pk: &str, sk: &str) -> Result<(), StoreError> {
        self.inner.delete(pk, sk).await
    }
    async fn query(&self, pk: &str, sk_prefix: &str) -> Result<Vec<Item>, StoreError> {
        self.inner.query(pk, sk_prefix).await
    }
}

fn obj(v: Value) -> Item {
    let Value::Object(m) = v else { panic!("object") };
    m
}

async fn with_admin() -> (Arc<Interleave>, AppState) {
    let store = Arc::new(Interleave::default());
    let profile = json!({
        "pk": user_pk("admin"), "sk": "PROFILE", "username": "admin", "passwordHash": hash_password(PASSWORD).unwrap(),
        "failedLogins": 0, "lockedUntil": 0, "programSeeded": true,
    });
    store.inner.put(obj(profile), PutMode::Overwrite).await.unwrap();
    let config = Config { secure_cookies: false, admin_username: "admin".into(), admin_password_hash: None };
    let state = AppState { store: store.clone(), config: Arc::new(config), push: None };
    (store, state)
}

async fn send(state: &AppState, m: Method, uri: &str, body: Option<Value>, token: Option<&str>) -> (StatusCode, Option<String>) {
    let mut b = Request::builder().method(m).uri(uri).header("x-requested-with", "train-track");
    if let Some(t) = token {
        b = b.header(header::COOKIE, format!("tt_session={t}"));
    }
    let req = match body {
        Some(v) => b.header(header::CONTENT_TYPE, "application/json").body(Body::from(v.to_string())).unwrap(),
        None => b.body(Body::empty()).unwrap(),
    };
    let res = app(state.clone()).oneshot(req).await.unwrap();
    let token = res
        .headers()
        .get_all(header::SET_COOKIE)
        .iter()
        .filter_map(|v| v.to_str().ok()?.strip_prefix("tt_session=").map(|r| r.split(';').next().unwrap().to_owned()))
        .find(|t| !t.is_empty());
    (res.status(), token)
}

async fn login(state: &AppState, password: &str) -> (StatusCode, Option<String>) {
    send(state, Method::POST, "/api/auth/login", Some(json!({"username": "admin", "password": password})), None).await
}

async fn profile(store: &Interleave) -> Item {
    store.inner.get(&user_pk("admin"), "PROFILE").await.unwrap().unwrap()
}

async fn devices(store: &Interleave) -> usize {
    store.inner.query(&user_pk("admin"), "DEVICE#").await.unwrap().len()
}

/// Signs in with an optional device cookie: (status, session, device cookie set).
async fn login_on(state: &AppState, device: Option<&str>) -> (StatusCode, Option<String>, Option<String>) {
    let mut b = Request::builder().method(Method::POST).uri("/api/auth/login").header("x-requested-with", "train-track");
    if let Some(d) = device {
        b = b.header(header::COOKIE, format!("tt_device={d}"));
    }
    let body = json!({"username": "admin", "password": PASSWORD}).to_string();
    let res = app(state.clone()).oneshot(b.header(header::CONTENT_TYPE, "application/json").body(Body::from(body)).unwrap()).await.unwrap();
    let cookie = |name: &str| {
        res.headers().get_all(header::SET_COOKIE).iter().find_map(|v| {
            v.to_str().ok()?.strip_prefix(&format!("{name}=")).map(|r| r.split(';').next().unwrap().to_owned())
        })
    };
    (res.status(), cookie("tt_session"), cookie("tt_device"))
}

async fn sessions(store: &Interleave) -> usize {
    store.inner.query(&user_pk("admin"), "SESS#").await.unwrap().len()
}

// ── B1: a sign-in in flight can't undo a reset or a disable ───────────────────────────────────────────

/// The profile updates of a sign-in: the attempt's count (the 1st), then the sign-in itself (the 2nd).
const SIGN_IN_WRITE: usize = 1;

#[tokio::test]
async fn a_reset_during_a_sign_in_stands() {
    let (store, state) = with_admin().await;
    store.before("update", &user_pk("admin"), "PROFILE", SIGN_IN_WRITE, |s| async move {
        let u = Update::new().set("passwordHash", hash_password("the reset one, 24 chars").unwrap()).set("mustChangePassword", true);
        s.update(&user_pk("admin"), "PROFILE", u).await.unwrap();
    });
    assert_eq!(login(&state, PASSWORD).await.0, StatusCode::UNAUTHORIZED);
    assert!(store.fired());
    let p = profile(&store).await;
    assert!(verify_password("the reset one, 24 chars", p["passwordHash"].as_str().unwrap()), "the reset's password stays");
    assert_eq!(p["mustChangePassword"], true);
    assert_eq!(sessions(&store).await, 0);
}

#[tokio::test]
async fn a_disable_during_a_sign_in_stands() {
    let (store, state) = with_admin().await;
    store.before("update", &user_pk("admin"), "PROFILE", SIGN_IN_WRITE, |s| async move {
        s.update(&user_pk("admin"), "PROFILE", Update::new().set("disabled", true)).await.unwrap();
    });
    assert_eq!(login(&state, PASSWORD).await.0, StatusCode::UNAUTHORIZED);
    assert_eq!(profile(&store).await["disabled"], true);
    assert_eq!(sessions(&store).await, 0);
}

#[tokio::test]
async fn a_disable_before_the_session_exists_still_ends_it() {
    let (store, state) = with_admin().await;
    // the admin's disable lands, and its revoke finds no session yet, just before this one is made
    store.before("put", &user_pk("admin"), "SESS#", 0, |s| async move {
        s.update(&user_pk("admin"), "PROFILE", Update::new().set("disabled", true)).await.unwrap();
    });
    assert_eq!(login(&state, PASSWORD).await.0, StatusCode::UNAUTHORIZED);
    assert!(store.fired());
    assert_eq!(sessions(&store).await, 0, "the new session is revoked by the sign-in itself");
    assert_eq!(devices(&store).await, 0, "and the device it remembered is forgotten");
}

#[tokio::test]
async fn a_device_forgotten_during_a_sign_in_isnt_brought_back() {
    let (store, state) = with_admin().await;
    let (_, _, device) = login_on(&state, None).await;
    let device = device.unwrap();
    let known = format!("DEVICE#{}", sha256_hex(&device));
    // a password change elsewhere forgets every device as this sign-in renews its own
    // (its 1st update is the attempt's count, the 2nd its renewal)
    store.before("update", &user_pk("admin"), &known, 1, |s| async move {
        for d in s.query(&user_pk("admin"), "DEVICE#").await.unwrap() {
            s.delete(&user_pk("admin"), d["sk"].as_str().unwrap()).await.unwrap();
        }
    });
    let (status, _, again) = login_on(&state, Some(&device)).await;
    assert_eq!(status, StatusCode::OK);
    assert!(store.fired());
    assert!(store.inner.get(&user_pk("admin"), &known).await.unwrap().is_none(), "the old cookie stays forgotten");
    assert_ne!(again.unwrap(), device, "a new device instead");
    assert_eq!(devices(&store).await, 1);
}

#[tokio::test]
async fn a_password_change_over_a_reset_fails() {
    let (store, state) = with_admin().await;
    let token = login(&state, PASSWORD).await.1.unwrap();
    store.before("update", &user_pk("admin"), "PROFILE", 0, |s| async move {
        let u = Update::new().set("passwordHash", hash_password("the reset one, 24 chars").unwrap());
        s.update(&user_pk("admin"), "PROFILE", u).await.unwrap();
    });
    let body = json!({"currentPassword": PASSWORD, "newPassword": "a brand new password"});
    assert_eq!(send(&state, Method::POST, "/api/auth/password", Some(body), Some(&token)).await.0, StatusCode::BAD_REQUEST);
    assert!(verify_password("the reset one, 24 chars", profile(&store).await["passwordHash"].as_str().unwrap()));
}

// ── B2: the lockout counts every attempt, before the password is checked ─────────────────────────────

#[tokio::test]
async fn attempts_in_flight_are_counted_before_the_check() {
    let (store, state) = with_admin().await;
    // five guesses counted that haven't finished yet: a sixth isn't checked, even with the right password
    store.inner.update(&user_pk("admin"), "PROFILE", Update::new().set("failedLogins", MAX_FAILED_LOGINS)).await.unwrap();
    assert_eq!(login(&state, PASSWORD).await.0, StatusCode::TOO_MANY_REQUESTS);
    assert!(profile(&store).await["lockedUntil"].as_i64().unwrap() > train_track_api::store::now_secs());
}

#[tokio::test]
async fn a_lock_set_since_the_read_holds() {
    let (store, state) = with_admin().await;
    store.before("update", &user_pk("admin"), "PROFILE", 0, |s| async move {
        let until = train_track_api::store::now_secs() + 600;
        s.update(&user_pk("admin"), "PROFILE", Update::new().set("lockedUntil", until).set("failedLogins", 0)).await.unwrap();
    });
    assert_eq!(login(&state, PASSWORD).await.0, StatusCode::TOO_MANY_REQUESTS);
    assert_eq!(profile(&store).await["failedLogins"], 0, "not counted while locked");
    assert_eq!(sessions(&store).await, 0);
}

#[tokio::test]
async fn parallel_wrong_guesses_get_five_checks_at_most() {
    let (store, state) = with_admin().await;
    let tries = (0..12).map(|_| {
        let state = state.clone();
        tokio::spawn(async move { login(&state, "wrong password, many times").await.0 })
    });
    let mut codes = Vec::new();
    for t in tries {
        codes.push(t.await.unwrap());
    }
    let checked = codes.iter().filter(|c| **c == StatusCode::UNAUTHORIZED).count();
    assert!(checked <= MAX_FAILED_LOGINS as usize, "{codes:?}");
    assert_eq!(login(&state, PASSWORD).await.0, StatusCode::TOO_MANY_REQUESTS, "locked");
    let _ = store;
}

// ── B3: renewing a session doesn't bring a revoked one back ──────────────────────────────────────────

#[tokio::test]
async fn a_session_revoked_while_renewing_stays_revoked() {
    let (store, state) = with_admin().await;
    let token = login(&state, PASSWORD).await.1.unwrap();
    let pk = format!("SESSION#{}", sha256_hex(&token));
    let two_days_ago = train_track_api::store::now_secs() - 2 * 24 * 3600;
    store.inner.update(&pk, "SESSION", Update::new().set("renewedAt", two_days_ago)).await.unwrap();
    let revoked = pk.clone();
    store.before("update", &pk, "SESSION", 0, |s| async move {
        s.delete(&revoked, "SESSION").await.unwrap();
    });
    assert_eq!(send(&state, Method::GET, "/api/auth/me", None, Some(&token)).await.0, StatusCode::UNAUTHORIZED);
    assert!(store.inner.get(&pk, "SESSION").await.unwrap().is_none(), "not made again");
}

// ── B11, B12: rest alarms ─────────────────────────────────────────────────────────────────────────────

#[derive(Default)]
struct Count(AtomicUsize);
#[async_trait]
impl Sender for Count {
    async fn send(&self, _: &str, _: &str, _: &str, _: &[u8]) -> Delivery {
        self.0.fetch_add(1, Ordering::SeqCst);
        Delivery::Sent
    }
}
#[async_trait]
impl Waker for Count {
    async fn wake(&self, _: &str, _: &str) -> anyhow::Result<()> {
        self.0.fetch_add(1, Ordering::SeqCst);
        Ok(())
    }
}

fn alarm(token: &str, at: i64) -> Item {
    obj(json!({"pk": "USER#ana", "sk": "ALARM", "token": token, "at": at, "title": "Rest over", "body": "",
        "windowStart": at, "starts": 1, "ttl": at / 1000 + 3600}))
}

#[tokio::test]
async fn the_worker_leaves_a_newer_alarm_alone() {
    let store = Interleave::default();
    store.inner.put(obj(json!({"pk": "USER#ana", "sk": "PUSH#1", "endpoint": "e", "p256dh": "k", "auth": "a"})), PutMode::Overwrite).await.unwrap();
    store.inner.put(alarm("old", push::now_ms()), PutMode::Overwrite).await.unwrap();
    // +15 s at the very end: a newer alarm replaces it as the worker takes it
    store.before("update", "USER#ana", "ALARM", 0, |s| async move {
        s.put(alarm("new", push::now_ms() + 15_000), PutMode::Overwrite).await.unwrap();
    });
    let sent = Count::default();
    push::run_worker(&store, &sent, "ana", "old", None).await.unwrap();
    assert!(store.fired());
    assert_eq!(sent.0.load(Ordering::SeqCst), 0, "the old one isn't sent");
    assert_eq!(store.inner.get("USER#ana", "ALARM").await.unwrap().unwrap()["token"], "new", "the new one stands");
}

#[tokio::test]
async fn clearing_takes_the_token_only_and_makes_nothing() {
    let store = MemoryStore::new();
    push::clear_alarm(&store, "ana").await.unwrap();
    assert!(store.get("USER#ana", "ALARM").await.unwrap().is_none());
    store.put(alarm("t", push::now_ms()), PutMode::Overwrite).await.unwrap();
    push::clear_alarm(&store, "ana").await.unwrap();
    let left = store.get("USER#ana", "ALARM").await.unwrap().unwrap();
    assert!(left.get("token").is_none());
    assert_eq!(left["starts"], 1, "the count stays");
}

#[tokio::test]
async fn the_start_limit_holds_when_another_start_takes_the_last_one() {
    let store = Interleave::default();
    store.inner.put(obj(json!({"pk": "USER#ana", "sk": "PUSH#1", "endpoint": "e", "p256dh": "k", "auth": "a"})), PutMode::Overwrite).await.unwrap();
    let now = push::now_ms();
    let mut a = alarm("t", now);
    a.insert("starts".into(), (MAX_STARTS - 1).into());
    store.inner.put(a, PutMode::Overwrite).await.unwrap();
    store.before("update", "USER#ana", "ALARM", 0, |s| async move {
        s.update("USER#ana", "ALARM", Update::new().add("starts", 1)).await.unwrap();
    });
    let wakes = Count::default();
    let req = AlarmRequest { in_ms: 60_000, title: "Rest over".into(), body: String::new() };
    assert_eq!(push::set_alarm(&store, &wakes, "ana", &req, now).await.unwrap(), SetOutcome::TooMany);
    assert_eq!(wakes.0.load(Ordering::SeqCst), 0, "no worker");
    assert_eq!(store.inner.get("USER#ana", "ALARM").await.unwrap().unwrap()["starts"], MAX_STARTS);
}

#[tokio::test]
async fn a_new_window_starts_its_count_afresh() {
    let store = MemoryStore::new();
    store.put(obj(json!({"pk": "USER#ana", "sk": "PUSH#1", "endpoint": "e", "p256dh": "k", "auth": "a"})), PutMode::Overwrite).await.unwrap();
    let now = push::now_ms();
    let mut a = alarm("t", now - push::START_WINDOW_MS - 1);
    a.insert("starts".into(), MAX_STARTS.into());
    a.insert("ttl".into(), (now / 1000 + 3600).into());
    store.put(a, PutMode::Overwrite).await.unwrap();
    let wakes = Count::default();
    let req = AlarmRequest { in_ms: 60_000, title: "Rest over".into(), body: String::new() };
    assert_eq!(push::set_alarm(&store, &wakes, "ana", &req, now).await.unwrap(), SetOutcome::Set);
    let stored = store.get("USER#ana", "ALARM").await.unwrap().unwrap();
    assert_eq!((stored["starts"].clone(), stored["windowStart"].clone()), (json!(1), json!(now)));
    for _ in 1..MAX_STARTS {
        assert_eq!(push::set_alarm(&store, &wakes, "ana", &req, now).await.unwrap(), SetOutcome::Set);
    }
    assert_eq!(push::set_alarm(&store, &wakes, "ana", &req, now).await.unwrap(), SetOutcome::TooMany);
    assert!(store.get("USER#ana", "ALARM").await.unwrap().unwrap().get("token").is_none(), "refused: cancelled");
}

// ── B14: two rotation writes at once both stay ────────────────────────────────────────────────────────

fn rotation(id: &str, order: &[&str]) -> Rotation {
    Rotation { id: id.into(), name: id.into(), order: order.iter().map(|s| s.to_string()).collect(), pointer: 0 }
}

#[tokio::test]
async fn a_pointer_advanced_meanwhile_isnt_put_back() {
    let store = Interleave::default();
    let set = Rotations { active: "main".into(), rotations: vec![rotation("main", &["a", "b"]), rotation("light", &["a"])] };
    Library::new(store.inner.as_ref(), "ana").put_rotations(&set, PutMode::CreateOnly).await.unwrap();
    // a log advances Main while the user's rename of Light is being written
    store.before("put", "USER#ana", "ROT", 0, |s| async move {
        Library::new(s.as_ref(), "ana")
            .change_rotations(|set| Ok::<_, StoreError>(set.active_mut().is_some_and(|r| r.advance_past("a"))))
            .await
            .unwrap();
    });
    let mut runs = 0;
    let after = Library::new(&store, "ana")
        .change_rotations(|set| {
            runs += 1;
            set.rotations[1].name = "Light".into();
            Ok::<_, StoreError>(true)
        })
        .await
        .unwrap();
    assert_eq!(runs, 2, "ran again on the fresh copy");
    assert_eq!((after.rotations[0].pointer, after.rotations[1].name.as_str()), (1, "Light"));
    assert_eq!(Library::new(&store, "ana").rotations().await.unwrap(), after);
    assert_eq!(store.inner.get("USER#ana", "ROT").await.unwrap().unwrap()["rev"], 2);
}

#[tokio::test]
async fn a_rotation_saved_from_an_older_page_keeps_the_pointer_moved_meanwhile() {
    let (store, state) = with_admin().await;
    train_track_api::library::ensure_program(store.inner.as_ref(), "admin").await.unwrap();
    let (_, token) = login(&state, PASSWORD).await;
    let token = token.unwrap();
    let r = Library::new(store.inner.as_ref(), "admin").rotations().await.unwrap().active().unwrap().clone();
    let due = r.order[r.pointer].clone();
    let moved = (r.pointer + 1) % r.order.len();
    // a session saved on another device moves the rotation on while this rename (opened before it) is written
    store.before("put", &user_pk("admin"), "ROT", 0, move |s| async move {
        Library::new(s.as_ref(), "admin").advance_for_log(&due, 1_800_000_000).await.unwrap();
    });
    let uri = format!("/api/rotations/{}", r.id);
    let renamed = json!({"name": "Renamed", "order": r.order});
    assert_eq!(send(&state, Method::PUT, &uri, Some(renamed), Some(&token)).await.0, StatusCode::OK);
    assert!(store.fired());
    let after = Library::new(store.inner.as_ref(), "admin").rotations().await.unwrap();
    let a = after.rotations.iter().find(|x| x.id == r.id).unwrap();
    assert_eq!((a.name.as_str(), a.pointer), ("Renamed", moved), "the pointer moved meanwhile stays");
    // a pointer the user picks still wins
    let picked = json!({"name": "Renamed", "order": r.order, "pointer": r.pointer});
    assert_eq!(send(&state, Method::PUT, &uri, Some(picked), Some(&token)).await.0, StatusCode::OK);
    let after = Library::new(store.inner.as_ref(), "admin").rotations().await.unwrap();
    assert_eq!(after.rotations.iter().find(|x| x.id == r.id).unwrap().pointer, r.pointer);
    // a new order without a pointer starts at its first workout
    let mut order = r.order.clone();
    order.reverse();
    let reordered = json!({"name": "Renamed", "order": order});
    assert_eq!(send(&state, Method::PUT, &uri, Some(reordered), Some(&token)).await.0, StatusCode::OK);
    let after = Library::new(store.inner.as_ref(), "admin").rotations().await.unwrap();
    assert_eq!(after.rotations.iter().find(|x| x.id == r.id).unwrap().pointer, 0);
}
