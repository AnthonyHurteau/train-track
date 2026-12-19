//! Accounts beyond the built-in admin: a registry to list them, and the admin's operations on them.
//!
//! The store has no scan, so every account has a registry item (`USERS` / `USER#<name>`) next to its
//! profile (`USER#<name>` / `PROFILE`). All of a user's data lives under their own `USER#<name>` key, so
//! deleting an account is one query and a delete per item.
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

async fn profile(state: &AppState, username: &str) -> ApiResult<Item> {
    state.store.get(&user_pk(username), PROFILE_SK).await?.ok_or(ApiError::NotFound)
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
pub async fn delete(state: &AppState, by: &str, username: &str) -> ApiResult<()> {
    if username == state.config.admin_username {
        return Err(ApiError::BadRequest(Msg::new("admin_builtin_delete", "the built-in admin can't be deleted")));
    }
    if username == by {
        return Err(ApiError::BadRequest(Msg::new("own_delete", "you can't delete your own account")));
    }
    profile(state, username).await?;
    revoke_other_sessions(state, username, None).await?;
    let pk = user_pk(username);
    for item in state.store.query(&pk, "").await? {
        if let Some(sk) = item.get("sk").and_then(Value::as_str) {
            state.store.delete(&pk, sk).await?;
        }
    }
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
}
