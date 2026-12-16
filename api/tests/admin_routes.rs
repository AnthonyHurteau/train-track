//! Account management: who may use it, and what each operation does to the account.

use axum::body::Body;
use axum::http::{header, Method, Request, StatusCode};
use http_body_util::BodyExt;
use serde_json::{json, Value};
use std::sync::Arc;
use tower::ServiceExt;
use train_track_api::auth::user_pk;
use train_track_api::seed::{ensure_admin, SecretSink};
use train_track_api::store::memory::MemoryStore;
use train_track_api::{app, AppState, Config};

struct Sink(std::sync::Mutex<String>);
#[async_trait::async_trait]
impl SecretSink for Sink {
    async fn store_admin_password(&self, _u: &str, p: &str) -> anyhow::Result<()> {
        *self.0.lock().unwrap() = p.to_owned();
        Ok(())
    }
}

struct H {
    state: AppState,
    admin_pw: String,
}

impl H {
    async fn new() -> Self {
        let store = Arc::new(MemoryStore::new());
        let sink = Sink(Default::default());
        ensure_admin(store.as_ref(), &sink, "admin").await.unwrap();
        let admin_pw = sink.0.lock().unwrap().clone();
        let state = AppState { store, config: Arc::new(Config { secure_cookies: false, admin_username: "admin".into(), admin_password_hash: None }), push: None };
        H { state, admin_pw }
    }

    async fn raw(&self, m: Method, uri: &str, body: Option<Value>, token: Option<&str>) -> (StatusCode, Value, Option<String>) {
        let mut b = Request::builder().method(m).uri(uri).header("x-requested-with", "train-track");
        if let Some(t) = token {
            b = b.header(header::COOKIE, format!("tt_session={t}"));
        }
        let req = match body {
            Some(v) => b.header(header::CONTENT_TYPE, "application/json").body(Body::from(v.to_string())).unwrap(),
            None => b.body(Body::empty()).unwrap(),
        };
        let res = app(self.state.clone()).oneshot(req).await.unwrap();
        let status = res.status();
        let cookie = res
            .headers()
            .get(header::SET_COOKIE)
            .and_then(|v| v.to_str().ok())
            .and_then(|v| v.strip_prefix("tt_session=").map(|r| r.split(';').next().unwrap().to_owned()))
            .filter(|t| !t.is_empty());
        let bytes = res.into_body().collect().await.unwrap().to_bytes();
        (status, serde_json::from_slice(&bytes).unwrap_or(Value::Null), cookie)
    }

    async fn login(&self, username: &str, password: &str) -> (StatusCode, Value, Option<String>) {
        self.raw(Method::POST, "/api/auth/login", Some(json!({"username": username, "password": password})), None).await
    }
    async fn admin(&self) -> String {
        self.login("admin", &self.admin_pw).await.2.expect("admin signs in")
    }
    /// Create `name` as the admin; returns its generated password.
    async fn create(&self, token: &str, name: &str, admin: bool) -> String {
        let (s, v, _) = self.raw(Method::POST, "/api/admin/users", Some(json!({"username": name, "admin": admin})), Some(token)).await;
        assert_eq!(s, StatusCode::CREATED, "{v}");
        v["password"].as_str().unwrap().to_owned()
    }
}

#[tokio::test]
async fn only_admins_may_manage_accounts() {
    let h = H::new().await;
    let (s, _, _) = h.raw(Method::GET, "/api/admin/users", None, None).await;
    assert_eq!(s, StatusCode::UNAUTHORIZED);

    let admin = h.admin().await;
    let pw = h.create(&admin, "sam", false).await;
    let sam = h.login("sam", &pw).await.2.unwrap();
    for (m, uri, body) in [
        (Method::GET, "/api/admin/users", None),
        (Method::POST, "/api/admin/users", Some(json!({"username": "eve"}))),
        (Method::PATCH, "/api/admin/users/sam", Some(json!({"admin": true}))),
        (Method::POST, "/api/admin/users/admin/password", None),
        (Method::DELETE, "/api/admin/users/admin", None),
    ] {
        let (s, _, _) = h.raw(m.clone(), uri, body, Some(&sam)).await;
        assert_eq!(s, StatusCode::FORBIDDEN, "{m} {uri}");
    }
}

#[tokio::test]
async fn me_says_who_is_an_admin() {
    let h = H::new().await;
    let admin = h.admin().await;
    assert_eq!(h.raw(Method::GET, "/api/auth/me", None, Some(&admin)).await.1["admin"], true);
    let pw = h.create(&admin, "sam", false).await;
    let (_, me, _) = h.login("sam", &pw).await;
    assert_eq!(me["admin"], false);
    assert_eq!(me["mustChangePassword"], true);
}

#[tokio::test]
async fn a_new_account_gets_a_one_time_password_and_its_own_program() {
    let h = H::new().await;
    let admin = h.admin().await;
    let (s, v, _) = h.raw(Method::POST, "/api/admin/users", Some(json!({"username": "  Sam.B  "})), Some(&admin)).await;
    assert_eq!(s, StatusCode::CREATED);
    assert_eq!(v["user"]["username"], "sam.b");
    assert_eq!(v["user"]["mustChangePassword"], true);
    let pw = v["password"].as_str().unwrap();
    assert_eq!(pw.len(), 24);
    // the password is not stored, only its hash
    let profile = h.state.store.get(&user_pk("sam.b"), "PROFILE").await.unwrap().unwrap();
    assert!(!profile.values().any(|x| x == pw));

    let sam = h.login("sam.b", pw).await.2.unwrap();
    let (s, lib, _) = h.raw(Method::GET, "/api/library", None, Some(&sam)).await;
    assert_eq!(s, StatusCode::OK);
    assert!(lib["exercises"].as_array().unwrap().len() > 20, "seeded with the program");

    let (_, users, _) = h.raw(Method::GET, "/api/admin/users", None, Some(&admin)).await;
    let names: Vec<_> = users.as_array().unwrap().iter().map(|u| u["username"].as_str().unwrap()).collect();
    assert_eq!(names, ["admin", "sam.b"]);
    assert_eq!(users[0]["builtin"], true);
    assert!(users[1]["lastLoginAt"].as_i64().is_some(), "records the last sign-in");
}

#[tokio::test]
async fn usernames_are_validated_and_unique() {
    let h = H::new().await;
    let admin = h.admin().await;
    for bad in ["ab", "sam smith", "-sam", "sam@x"] {
        let (s, _, _) = h.raw(Method::POST, "/api/admin/users", Some(json!({"username": bad})), Some(&admin)).await;
        assert_eq!(s, StatusCode::BAD_REQUEST, "{bad}");
    }
    h.create(&admin, "sam", false).await;
    let (s, v, _) = h.raw(Method::POST, "/api/admin/users", Some(json!({"username": "SAM"})), Some(&admin)).await;
    assert_eq!(s, StatusCode::BAD_REQUEST);
    assert!(v["message"].as_str().unwrap().contains("already exists"));
    let (s, _, _) = h.raw(Method::POST, "/api/admin/users", Some(json!({"username": "admin"})), Some(&admin)).await;
    assert_eq!(s, StatusCode::BAD_REQUEST);
}

#[tokio::test]
async fn reset_password_signs_out_and_must_be_changed() {
    let h = H::new().await;
    let admin = h.admin().await;
    let old = h.create(&admin, "sam", false).await;
    let sam = h.login("sam", &old).await.2.unwrap();
    let (s, v, _) = h.raw(Method::POST, "/api/admin/users/Sam/password", None, Some(&admin)).await;
    assert_eq!(s, StatusCode::OK);
    let new = v["password"].as_str().unwrap();
    assert_ne!(new, old);
    assert_eq!(h.raw(Method::GET, "/api/auth/me", None, Some(&sam)).await.0, StatusCode::UNAUTHORIZED, "signed out");
    assert_eq!(h.login("sam", &old).await.0, StatusCode::UNAUTHORIZED);
    let (s, me, _) = h.login("sam", new).await;
    assert_eq!(s, StatusCode::OK);
    assert_eq!(me["mustChangePassword"], true);
    assert_eq!(h.raw(Method::POST, "/api/admin/users/nobody/password", None, Some(&admin)).await.0, StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn only_the_builtin_admin_resets_its_own_password() {
    let h = H::new().await;
    let admin = h.admin().await;
    let pw = h.create(&admin, "sam", true).await;
    let sam = h.login("sam", &pw).await.2.unwrap();
    let (s, v, _) = h.raw(Method::POST, "/api/admin/users/admin/password", None, Some(&sam)).await;
    assert_eq!(s, StatusCode::BAD_REQUEST, "another admin can't take the built-in one over: {v}");
    assert_eq!(h.login("admin", &h.admin_pw).await.0, StatusCode::OK, "its password is unchanged");
    assert_eq!(h.raw(Method::POST, "/api/admin/users/admin/password", None, Some(&admin)).await.0, StatusCode::OK);
}

#[tokio::test]
async fn disabling_blocks_sign_in_and_ends_sessions() {
    let h = H::new().await;
    let admin = h.admin().await;
    let pw = h.create(&admin, "sam", false).await;
    let sam = h.login("sam", &pw).await.2.unwrap();
    let (s, v, _) = h.raw(Method::PATCH, "/api/admin/users/sam", Some(json!({"disabled": true})), Some(&admin)).await;
    assert_eq!(s, StatusCode::OK);
    assert_eq!(v["disabled"], true);
    assert_eq!(h.raw(Method::GET, "/api/library", None, Some(&sam)).await.0, StatusCode::UNAUTHORIZED, "signed out");
    let (s, v, cookie) = h.login("sam", &pw).await;
    assert_eq!(s, StatusCode::FORBIDDEN);
    assert_eq!(v["error"], "account_disabled");
    assert!(cookie.is_none());
    // the wrong password still looks like any other failure
    assert_eq!(h.login("sam", "not-the-password").await.0, StatusCode::UNAUTHORIZED);

    h.raw(Method::PATCH, "/api/admin/users/sam", Some(json!({"disabled": false})), Some(&admin)).await;
    assert_eq!(h.login("sam", &pw).await.0, StatusCode::OK);
}

#[tokio::test]
async fn admins_can_be_made_and_unmade_but_not_the_builtin_one_or_yourself() {
    let h = H::new().await;
    let admin = h.admin().await;
    let pw = h.create(&admin, "sam", false).await;
    let (_, v, _) = h.raw(Method::PATCH, "/api/admin/users/sam", Some(json!({"admin": true})), Some(&admin)).await;
    assert_eq!(v["admin"], true);
    let sam = h.login("sam", &pw).await.2.unwrap();
    assert_eq!(h.raw(Method::GET, "/api/admin/users", None, Some(&sam)).await.0, StatusCode::OK, "sam is an admin now");

    for (who, body) in [
        ("admin", json!({"admin": false})),
        ("admin", json!({"disabled": true})),
        ("sam", json!({"admin": false})),
        ("sam", json!({"disabled": true})),
    ] {
        let (s, _, _) = h.raw(Method::PATCH, &format!("/api/admin/users/{who}"), Some(body.clone()), Some(&sam)).await;
        assert_eq!(s, StatusCode::BAD_REQUEST, "sam: {who} {body}");
    }
    // another admin may demote sam
    let (_, v, _) = h.raw(Method::PATCH, "/api/admin/users/sam", Some(json!({"admin": false})), Some(&admin)).await;
    assert_eq!(v["admin"], false);
    assert_eq!(h.raw(Method::GET, "/api/admin/users", None, Some(&sam)).await.0, StatusCode::FORBIDDEN);
    assert_eq!(h.raw(Method::PATCH, "/api/admin/users/sam", Some(json!({})), Some(&admin)).await.0, StatusCode::BAD_REQUEST);
}

#[tokio::test]
async fn deleting_removes_the_account_and_all_its_data() {
    let h = H::new().await;
    let admin = h.admin().await;
    let pw = h.create(&admin, "sam", false).await;
    let sam = h.login("sam", &pw).await.2.unwrap();
    assert!(!h.state.store.query(&user_pk("sam"), "").await.unwrap().is_empty());

    assert_eq!(h.raw(Method::DELETE, "/api/admin/users/admin", None, Some(&admin)).await.0, StatusCode::BAD_REQUEST);
    let (s, _, _) = h.raw(Method::DELETE, "/api/admin/users/sam", None, Some(&admin)).await;
    assert_eq!(s, StatusCode::NO_CONTENT);
    assert!(h.state.store.query(&user_pk("sam"), "").await.unwrap().is_empty(), "nothing left under the user");
    assert_eq!(h.raw(Method::GET, "/api/auth/me", None, Some(&sam)).await.0, StatusCode::UNAUTHORIZED);
    assert_eq!(h.login("sam", &pw).await.0, StatusCode::UNAUTHORIZED);
    let (_, users, _) = h.raw(Method::GET, "/api/admin/users", None, Some(&admin)).await;
    assert_eq!(users.as_array().unwrap().len(), 1);
    assert_eq!(h.raw(Method::DELETE, "/api/admin/users/sam", None, Some(&admin)).await.0, StatusCode::NOT_FOUND);
    // the name can be used again
    h.create(&admin, "sam", false).await;
}

#[tokio::test]
async fn admins_cannot_delete_themselves() {
    let h = H::new().await;
    let admin = h.admin().await;
    let pw = h.create(&admin, "sam", true).await;
    let sam = h.login("sam", &pw).await.2.unwrap();
    assert_eq!(h.raw(Method::DELETE, "/api/admin/users/sam", None, Some(&sam)).await.0, StatusCode::BAD_REQUEST);
}
