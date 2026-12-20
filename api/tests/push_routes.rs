//! Router tests for rest alerts (subscriptions and the alarm).

use async_trait::async_trait;
use axum::body::Body;
use axum::http::{header, Method, Request, StatusCode};
use base64::engine::general_purpose::URL_SAFE_NO_PAD as B64;
use base64::Engine;
use http_body_util::BodyExt;
use serde_json::{json, Value};
use std::sync::{Arc, Mutex};
use tower::ServiceExt;
use train_track_api::auth::{hash_password, user_pk};
use train_track_api::push::Waker;
use train_track_api::store::memory::MemoryStore;
use train_track_api::store::{PutMode, Store};
use train_track_api::{app, AppState, Config, PushState};

#[derive(Default)]
struct Wakes(Mutex<Vec<String>>);
#[async_trait]
impl Waker for Wakes {
    async fn wake(&self, user: &str, _token: &str) -> anyhow::Result<()> {
        self.0.lock().unwrap().push(user.into());
        Ok(())
    }
}

async fn setup(push: bool) -> (AppState, Arc<Wakes>, String) {
    let store = Arc::new(MemoryStore::new());
    let Value::Object(p) = json!({"pk": user_pk("admin"), "sk": "PROFILE", "username": "admin",
        "passwordHash": hash_password("pw-for-tests-123").unwrap()}) else { unreachable!() };
    store.put(p, PutMode::Overwrite).await.unwrap();
    let wakes = Arc::new(Wakes::default());
    let push = push.then(|| PushState { public_key: "PUBKEY".into(), waker: wakes.clone() });
    let state = AppState { store, config: Arc::new(Config { secure_cookies: false, admin_username: "admin".into(), admin_password_hash: None }), push };
    let (_, _, cookie) = call(&state, Method::POST, "/api/auth/login", Some(json!({"username": "admin", "password": "pw-for-tests-123"})), None).await;
    (state, wakes, cookie.unwrap())
}

async fn call(state: &AppState, m: Method, uri: &str, body: Option<Value>, token: Option<&str>) -> (StatusCode, Value, Option<String>) {
    let mut b = Request::builder().method(m).uri(uri).header("x-requested-with", "train-track");
    if let Some(t) = token {
        b = b.header(header::COOKIE, format!("tt_session={t}"));
    }
    let req = match body {
        Some(v) => b.header(header::CONTENT_TYPE, "application/json").body(Body::from(v.to_string())).unwrap(),
        None => b.body(Body::empty()).unwrap(),
    };
    let res = app(state.clone()).oneshot(req).await.unwrap();
    let status = res.status();
    let cookie = res.headers().get(header::SET_COOKIE).and_then(|v| v.to_str().ok()).and_then(|v| v.strip_prefix("tt_session=").map(|r| r.split(';').next().unwrap().to_owned()));
    let bytes = res.into_body().collect().await.unwrap().to_bytes();
    (status, serde_json::from_slice(&bytes).unwrap_or(Value::Null), cookie)
}

fn subscription() -> Value {
    let key = p256::SecretKey::random(&mut rand::rngs::OsRng).public_key();
    let key = p256::elliptic_curve::sec1::ToEncodedPoint::to_encoded_point(&key, false);
    json!({ "endpoint": "https://web.push.apple.com/QOx", "expirationTime": null, "keys": { "p256dh": B64.encode(key.as_bytes()), "auth": B64.encode([3u8; 16]) } })
}

#[tokio::test]
async fn off_without_a_vapid_key() {
    let (s, _, t) = setup(false).await;
    let (st, body, _) = call(&s, Method::GET, "/api/push", None, Some(&t)).await;
    assert_eq!((st, body), (StatusCode::OK, json!({ "publicKey": null })));
    assert_eq!(call(&s, Method::PUT, "/api/push/subscription", Some(subscription()), Some(&t)).await.0, StatusCode::NOT_FOUND);
    assert_eq!(call(&s, Method::PUT, "/api/push/alarm", Some(json!({"inMs": 60_000, "title": "x", "body": ""})), Some(&t)).await.0, StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn subscribe_then_alarm_wakes_a_worker() {
    let (s, wakes, t) = setup(true).await;
    assert_eq!(call(&s, Method::GET, "/api/push", None, None).await.0, StatusCode::UNAUTHORIZED);
    assert_eq!(call(&s, Method::GET, "/api/push", None, Some(&t)).await.1, json!({ "publicKey": "PUBKEY" }));

    let alarm = json!({"inMs": 60_000, "title": "Rest's over", "body": "Next: Floor press"});
    // no device yet: accepted, nothing started
    assert_eq!(call(&s, Method::PUT, "/api/push/alarm", Some(alarm.clone()), Some(&t)).await.0, StatusCode::NO_CONTENT);
    assert!(wakes.0.lock().unwrap().is_empty());

    let mut bad = subscription();
    bad["endpoint"] = json!("https://evil.example/x");
    // a browser whose push service isn't one we send to: words of its own (the web says alerts can't work there)
    let (st, v, _) = call(&s, Method::PUT, "/api/push/subscription", Some(bad), Some(&t)).await;
    assert_eq!((st, v["reason"].as_str()), (StatusCode::BAD_REQUEST, Some("push_service")), "{v}");
    let (st, v, _) = call(&s, Method::PUT, "/api/push/subscription", Some(json!({"endpoint": 1})), Some(&t)).await;
    assert_eq!((st, v["reason"].as_str()), (StatusCode::BAD_REQUEST, Some("invalid")), "our JSON, not axum's text: {v}");
    assert_eq!(call(&s, Method::PUT, "/api/push/subscription", Some(subscription()), Some(&t)).await.0, StatusCode::NO_CONTENT);

    assert_eq!(call(&s, Method::PUT, "/api/push/alarm", Some(alarm.clone()), Some(&t)).await.0, StatusCode::NO_CONTENT);
    assert_eq!(*wakes.0.lock().unwrap(), vec!["admin".to_string()]);
    let far = json!({"inMs": 60 * 60_000, "title": "x", "body": ""});
    assert_eq!(call(&s, Method::PUT, "/api/push/alarm", Some(far), Some(&t)).await.0, StatusCode::BAD_REQUEST);
    let extra = json!({"inMs": 60_000, "title": "x", "body": "", "url": "https://evil.example"});
    assert_eq!(call(&s, Method::PUT, "/api/push/alarm", Some(extra), Some(&t)).await.0, StatusCode::BAD_REQUEST);
    assert_eq!(call(&s, Method::DELETE, "/api/push/alarm", None, Some(&t)).await.0, StatusCode::NO_CONTENT);

    let gone = json!({ "endpoint": "https://web.push.apple.com/QOx" });
    assert_eq!(call(&s, Method::POST, "/api/push/unsubscribe", Some(gone), Some(&t)).await.0, StatusCode::NO_CONTENT);
    assert_eq!(s.store.query(&user_pk("admin"), "PUSH#").await.unwrap().len(), 0);
}
