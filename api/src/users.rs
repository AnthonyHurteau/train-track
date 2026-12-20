//! Accounts beyond the built-in admin: a registry to list them, and the admin's operations on them.
//!
//! The store has no scan, so every account has a registry item (`USERS` / `USER#<name>`) next to its
//! profile (`USER#<name>` / `PROFILE`). All of a user's data lives under their own `USER#<name>` key, so
//! deleting an account is one query and batched deletes (see `delete`).
//!
//! The built-in admin (`Config::admin_username`, created on first boot) is always an admin and can be
//! neither demoted, disabled nor deleted: the app always keeps a way in. New accounts and password resets
//! get a generated password shown once, which must be changed at the next sign-in.

use crate::auth::{hash_password, random_token, revoke_other_sessions, user_pk};
use crate::error::{ApiError, ApiResult};
use crate::msg::Msg;
use crate::store::{now_secs, Cond, Item, PutMode, Store, StoreError, Update};
use crate::AppState;
use serde::Serialize;
use serde_json::{json, Value};

const REGISTRY_PK: &str = "USERS";
const PROFILE_SK: &str = "PROFILE";

fn registry_sk(username: &str) -> String {
    format!("USER#{username}")
}

fn obj(v: Value) -> Item {
    match v {
        Value::Object(m) => m,
        _ => unreachable!("json! object literal"),
    }
}

/// 3 to 32 of a-z, 0-9, `.`, `_`, `-`, starting with a letter or digit (already lowercased).
pub fn valid_username(u: &str) -> bool {
    (3..=32).contains(&u.len())
        && u.chars().next().is_some_and(|c| c.is_ascii_lowercase() || c.is_ascii_digit())
        && u.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || matches!(c, '.' | '_' | '-'))
}

/// A generated password: 24 url-safe characters (144 bits).
fn temporary_password() -> String {
    random_token(18)
}

/// Whether the profile belongs to an admin (the built-in one always is).
pub fn is_admin(profile: &Item, builtin: &str) -> bool {
    profile.get("username").and_then(Value::as_str) == Some(builtin) || profile.get("admin").and_then(Value::as_bool).unwrap_or(false)
}

pub fn is_disabled(profile: &Item) -> bool {
    profile.get("disabled").and_then(Value::as_bool).unwrap_or(false)
}

/// Put the registry item for an account (idempotent).
pub async fn register(store: &dyn Store, username: &str, created_at: i64) -> Result<(), StoreError> {
    store
        .put(obj(json!({ "pk": REGISTRY_PK, "sk": registry_sk(username), "username": username, "createdAt": created_at })), PutMode::Overwrite)
        .await
}

#[derive(Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct UserView {
    pub username: String,
    pub admin: bool,
    pub builtin: bool,
    pub disabled: bool,
    pub must_change_password: bool,
    pub created_at: i64,
    pub last_login_at: Option<i64>,
}

fn view(profile: &Item, builtin: &str) -> UserView {
    let username = profile.get("username").and_then(Value::as_str).unwrap_or_default().to_owned();
    UserView {
        builtin: username == builtin,
        admin: is_admin(profile, builtin),
        disabled: is_disabled(profile),
        must_change_password: profile.get("mustChangePassword").and_then(Value::as_bool).unwrap_or(false),
        created_at: profile.get("createdAt").and_then(Value::as_i64).unwrap_or(0),
        last_login_at: profile.get("lastLoginAt").and_then(Value::as_i64),
        username,
    }
}

/// Every account, by name.
pub async fn list(state: &AppState) -> ApiResult<Vec<UserView>> {
    let builtin = &state.config.admin_username;
    let mut names: Vec<String> = state
        .store
        .query(REGISTRY_PK, "USER#")
        .await?
        .iter()
        .filter_map(|i| i.get("username").and_then(Value::as_str).map(str::to_owned))
        .collect();
    if !names.contains(builtin) {
        names.push(builtin.clone());
    }
    let mut out = Vec::new();
    for n in names {
        if let Some(p) = state.store.get(&user_pk(&n), PROFILE_SK).await? {
            out.push(view(&p, builtin));
        }
    }
    out.sort_by(|a, b| a.username.cmp(&b.username));
    Ok(out)
}

/// What a username must be (`valid_username`).
pub fn bad_username() -> Msg {
    Msg::new("username_format", "username: 3 to 32 of a-z, 0-9, '.', '_' or '-', starting with a letter or digit")
        .with("min", 3)
        .with("max", 32)
}

/// A new account with a generated password (returned, shown once), seeded with the program.
pub async fn create(state: &AppState, username: &str, admin: bool) -> ApiResult<(UserView, String)> {
    let username = username.trim().to_lowercase();
    if !valid_username(&username) {
        return Err(ApiError::BadRequest(bad_username()));
    }
    let password = temporary_password();
    let now = now_secs();
    let profile = obj(json!({
        "pk": user_pk(&username), "sk": PROFILE_SK,
        "username": username, "passwordHash": hash_password(&password)?,
        "failedLogins": 0, "lockedUntil": 0, "createdAt": now,
        "mustChangePassword": true, "admin": admin, "disabled": false,
    }));
    match state.store.put(profile.clone(), PutMode::CreateOnly).await {
        Err(StoreError::ConditionFailed) => return Err(ApiError::BadRequest(Msg::new("username_taken", format!("{username} already exists")).with("username", username))),
        other => other?,
    }
    // what a deleted account of the name left: a write already under way as it was deleted lands after it
    let pk = user_pk(&username);
    let left: Vec<String> = state
        .store
        .query(&pk, "")
        .await?
        .iter()
        .filter_map(|i| i.get("sk").and_then(Value::as_str))
        .filter(|sk| *sk != PROFILE_SK)
        .map(str::to_owned)
        .collect();
    state.store.delete_all(&pk, &left).await?;
    register(state.store.as_ref(), &username, now).await?;
    crate::library::ensure_program(state.store.as_ref(), &username).await?;
    Ok((view(&profile, &state.config.admin_username), password))
}

/// Changes a profile's fields in place (the others, e.g. a sign-in's, kept); the account gone: not found.
async fn change(state: &AppState, username: &str, u: Update) -> ApiResult<Item> {
    match state.store.update(&user_pk(username), PROFILE_SK, u.when(Cond::Exists)).await {
        Err(StoreError::ConditionFailed) => Err(ApiError::NotFound),
        other => Ok(other?),
    }
}

/// A new generated password (returned, shown once), to change at the next sign-in. Clears a lockout and
/// signs the account out everywhere. `by` is the admin doing it: only the built-in admin resets its own.
pub async fn reset_password(state: &AppState, by: &str, username: &str) -> ApiResult<(UserView, String)> {
    if username == state.config.admin_username && by != username {
        return Err(ApiError::BadRequest(Msg::new("admin_reset_builtin", "only the built-in admin can change its own password")));
    }
    let password = temporary_password();
    let u = Update::new()
        .set("passwordHash", hash_password(&password)?)
        .set("mustChangePassword", true)
        .set("failedLogins", 0)
        .set("lockedUntil", 0);
    let p = change(state, username, u).await?;
    revoke_other_sessions(state, username, None).await?;
    crate::auth::devices::forget_all(state, username).await?;
    Ok((view(&p, &state.config.admin_username), password))
}

/// Change the admin role or the disabled flag. `by` is the admin doing it.
pub async fn update(state: &AppState, by: &str, username: &str, admin: Option<bool>, disabled: Option<bool>) -> ApiResult<UserView> {
    let builtin = &state.config.admin_username;
    if username == builtin && (admin == Some(false) || disabled == Some(true)) {
        return Err(ApiError::BadRequest(Msg::new("admin_builtin_role", "the built-in admin is always an admin and can't be disabled")));
    }
    if username == by && disabled == Some(true) {
        return Err(ApiError::BadRequest(Msg::new("own_disable", "you can't disable your own account")));
    }
    if username == by && admin == Some(false) {
        return Err(ApiError::BadRequest(Msg::new("own_admin", "you can't remove your own admin role")));
    }
    let mut u = Update::new();
    if let Some(a) = admin {
        u = u.set("admin", a);
    }
    if let Some(d) = disabled {
        u = u.set("disabled", d);
    }
    if disabled == Some(false) {
        // tries made while it was off counted against the lock: back on with a clean slate
        u = u.set("failedLogins", 0).set("lockedUntil", 0);
    }
    let p = change(state, username, u).await?;
    if disabled == Some(true) {
        revoke_other_sessions(state, username, None).await?;
        crate::auth::devices::forget_all(state, username).await?;
    }
    Ok(view(&p, builtin))
}

/// The account and everything under it (profile, sessions, library, logs, preferences).
///
/// Resumable: the account is disabled first (no sign-in meanwhile), then everything but the profile goes,
/// then the profile, then the registry item. An error part-way leaves the profile (it's still listed) and a
/// retry finishes; a retry after only the registry item was left (profile gone) removes it. A request of the
/// account's already under way can still write after the sweep: `create` sweeps the name again.
pub async fn delete(state: &AppState, by: &str, username: &str) -> ApiResult<()> {
    if username == state.config.admin_username {
        return Err(ApiError::BadRequest(Msg::new("admin_builtin_delete", "the built-in admin can't be deleted")));
    }
    if username == by {
        return Err(ApiError::BadRequest(Msg::new("own_delete", "you can't delete your own account")));
    }
    let pk = user_pk(username);
    let registered = state.store.get(REGISTRY_PK, &registry_sk(username)).await?.is_some();
    match change(state, username, Update::new().set("disabled", true)).await {
        Err(ApiError::NotFound) if registered => {}
        other => {
            other?;
        }
    }
    revoke_other_sessions(state, username, None).await?;
    let rest: Vec<String> = state
        .store
        .query(&pk, "")
        .await?
        .iter()
        .filter_map(|i| i.get("sk").and_then(Value::as_str))
        .filter(|sk| *sk != PROFILE_SK)
        .map(str::to_owned)
        .collect();
    state.store.delete_all(&pk, &rest).await?;
    state.store.delete(&pk, PROFILE_SK).await?;
    state.store.delete(REGISTRY_PK, &registry_sk(username)).await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn usernames() {
        for ok in ["sam", "anna.b", "j_doe-2", "007"] {
            assert!(valid_username(ok), "{ok}");
        }
        for bad in ["", "ab", "Sam", "-sam", ".sam", "sam smith", "sam@x", &"a".repeat(33), "élise"] {
            assert!(!valid_username(bad), "{bad}");
        }
    }

    #[test]
    fn the_builtin_admin_is_always_an_admin() {
        let p = obj(json!({ "username": "admin" }));
        assert!(is_admin(&p, "admin"));
        assert!(!is_admin(&obj(json!({ "username": "sam" })), "admin"));
        assert!(is_admin(&obj(json!({ "username": "sam", "admin": true })), "admin"));
    }

    /// The memory store, failing the `n`-th delete (counted from 1; 0 = never).
    struct FailingDelete {
        inner: crate::store::memory::MemoryStore,
        fail_at: std::sync::atomic::AtomicUsize,
        deletes: std::sync::atomic::AtomicUsize,
    }

    #[async_trait::async_trait]
    impl Store for FailingDelete {
        async fn get(&self, pk: &str, sk: &str) -> Result<Option<Item>, StoreError> {
            self.inner.get(pk, sk).await
        }
        async fn put_when(&self, item: Item, when: &[Cond]) -> Result<(), StoreError> {
            self.inner.put_when(item, when).await
        }
        async fn update(&self, pk: &str, sk: &str, update: Update) -> Result<Item, StoreError> {
            self.inner.update(pk, sk, update).await
        }
        async fn delete(&self, pk: &str, sk: &str) -> Result<(), StoreError> {
            use std::sync::atomic::Ordering::SeqCst;
            if self.deletes.fetch_add(1, SeqCst) + 1 == self.fail_at.load(SeqCst) {
                return Err(anyhow::anyhow!("injected").into());
            }
            self.inner.delete(pk, sk).await
        }
        async fn query(&self, pk: &str, sk_prefix: &str) -> Result<Vec<Item>, StoreError> {
            self.inner.query(pk, sk_prefix).await
        }
    }

    fn state_over(store: std::sync::Arc<FailingDelete>) -> AppState {
        let config = crate::Config { secure_cookies: false, admin_username: "admin".into(), admin_password_hash: None };
        AppState { store, config: std::sync::Arc::new(config), push: None }
    }

    /// sam, with something of each kind around `PROFILE` in sk order (a log before, the rest after).
    async fn sam_with_data(state: &AppState) {
        create(state, "sam", false).await.unwrap();
        let pk = user_pk("sam");
        for sk in ["LOG#2026-01-01T00:00:00Z#a", "PUSH#x", "PREFS", "SESS#h"] {
            state.store.put(obj(json!({ "pk": pk, "sk": sk })), PutMode::Overwrite).await.unwrap();
        }
    }

    #[tokio::test]
    async fn a_delete_that_fails_part_way_is_finished_by_a_retry() {
        let total = {
            let store = std::sync::Arc::new(FailingDelete { inner: Default::default(), fail_at: 0.into(), deletes: 0.into() });
            let state = state_over(store.clone());
            sam_with_data(&state).await;
            delete(&state, "admin", "sam").await.unwrap();
            store.deletes.load(std::sync::atomic::Ordering::SeqCst)
        };
        for fail_at in 1..=total {
            let store = std::sync::Arc::new(FailingDelete { inner: Default::default(), fail_at: fail_at.into(), deletes: 0.into() });
            let state = state_over(store.clone());
            sam_with_data(&state).await;
            assert!(delete(&state, "admin", "sam").await.is_err(), "delete #{fail_at} fails");
            let left = store.query(&user_pk("sam"), "").await.unwrap();
            if !left.is_empty() {
                assert!(left.iter().any(|i| i["sk"] == PROFILE_SK), "#{fail_at}: the profile goes last: {left:?}");
                assert!(list(&state).await.unwrap().iter().any(|u| u.username == "sam" && u.disabled), "#{fail_at}: listed, disabled");
            }
            delete(&state, "admin", "sam").await.unwrap_or_else(|e| panic!("#{fail_at}: the retry finishes: {e:?}"));
            assert!(store.query(&user_pk("sam"), "").await.unwrap().is_empty(), "#{fail_at}: nothing left");
            assert!(store.get(REGISTRY_PK, &registry_sk("sam")).await.unwrap().is_none(), "#{fail_at}: unregistered");
            assert!(matches!(delete(&state, "admin", "sam").await, Err(ApiError::NotFound)), "#{fail_at}: then gone");
        }
    }

    #[tokio::test]
    async fn a_new_account_of_a_deleted_name_starts_clean() {
        let store = std::sync::Arc::new(FailingDelete { inner: Default::default(), fail_at: 0.into(), deletes: 0.into() });
        let state = state_over(store.clone());
        sam_with_data(&state).await;
        delete(&state, "admin", "sam").await.unwrap();
        // a request of sam's under way during the delete writes after its sweep
        for sk in ["LOG#2026-01-01T00:00:00Z#a", "PREFS", "SEED"] {
            store.put(obj(json!({ "pk": user_pk("sam"), "sk": sk })), PutMode::Overwrite).await.unwrap();
        }
        let (view, _) = create(&state, "sam", false).await.unwrap();
        assert!(!view.disabled);
        let pk = user_pk("sam");
        for sk in ["LOG#2026-01-01T00:00:00Z#a", "PUSH#x", "PREFS", "SESS#h"] {
            assert!(store.get(&pk, sk).await.unwrap().is_none(), "{sk} carried over");
        }
        assert!(store.get(&pk, "SEED").await.unwrap().is_some(), "seeded afresh");
    }
}
