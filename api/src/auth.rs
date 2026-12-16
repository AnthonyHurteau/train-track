//! Password hashing, opaque session tokens and the authenticated-user extractor.
//!
//! - Passwords: argon2id (OWASP params: m=19 MiB, t=2, p=1).
//! - Sessions: 32 random bytes, base64url in the cookie. Only the SHA-256 of the
//!   token is stored, so a table leak does not yield usable tokens.
//! - Each session has a sliding expiry (30 days idle) and an absolute cap (180 days).

use crate::error::{ApiError, ApiResult};
use crate::store::{now_secs, Cond, Item, PutMode, StoreError, Update};
use crate::AppState;
use argon2::password_hash::{PasswordHash, PasswordHasher, PasswordVerifier, SaltString};
use argon2::{Algorithm, Argon2, Params, Version};
use axum::extract::FromRequestParts;
use axum::http::request::Parts;
use axum::http::{header, HeaderMap, HeaderValue};
use base64::Engine;
use rand::RngCore;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};

pub const SESSION_IDLE_SECS: i64 = 30 * 24 * 3600;
pub const SESSION_MAX_SECS: i64 = 180 * 24 * 3600;
/// Renew the stored expiry at most once a day to keep writes low.
const SESSION_RENEW_AFTER_SECS: i64 = 24 * 3600;
pub const MAX_FAILED_LOGINS: i64 = 5;
pub const LOCKOUT_SECS: i64 = 15 * 60;

fn argon2() -> Argon2<'static> {
    let params = Params::new(19 * 1024, 2, 1, None).expect("valid argon2 params");
    Argon2::new(Algorithm::Argon2id, Version::V0x13, params)
}

pub fn hash_password(password: &str) -> anyhow::Result<String> {
    let salt = SaltString::generate(&mut rand::rngs::OsRng);
    argon2()
        .hash_password(password.as_bytes(), &salt)
        .map(|h| h.to_string())
        .map_err(|e| anyhow::anyhow!("hash password: {e}"))
}

pub fn verify_password(password: &str, phc: &str) -> bool {
    match PasswordHash::new(phc) {
        Ok(parsed) => argon2().verify_password(password.as_bytes(), &parsed).is_ok(),
        Err(_) => false,
    }
}

/// Burn the same CPU as a real verification when the user does not exist,
/// so response timing does not reveal valid usernames. A fixed hash (same parameters as `argon2()`,
/// checked by a test): one made lazily would cost the first unknown name of each Lambda a hash more.
pub fn verify_dummy(password: &str) {
    let _ = verify_password(password, DUMMY_HASH);
}

const DUMMY_HASH: &str = "$argon2id$v=19$m=19456,t=2,p=1$ZkCsQdeTdALKi07pLhn3jQ$GV1LYlagAMiD86kFvpTWUonSlMEE1GJPDIZhnOSJ8zM";

pub fn random_token(bytes: usize) -> String {
    let mut buf = vec![0u8; bytes];
    rand::rngs::OsRng.fill_bytes(&mut buf);
    base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(buf)
}

pub fn sha256_hex(s: &str) -> String {
    hex::encode(Sha256::digest(s.as_bytes()))
}

pub fn user_pk(username: &str) -> String {
    format!("USER#{username}")
}

fn session_pk(hash: &str) -> String {
    format!("SESSION#{hash}")
}

fn obj(v: Value) -> Item {
    match v {
        Value::Object(m) => m,
        _ => unreachable!("json! object literal"),
    }
}

/// Create a session for `username` and return the raw token (for the cookie).
pub async fn create_session(state: &AppState, username: &str) -> ApiResult<String> {
    let token = random_token(32);
    let hash = sha256_hex(&token);
    let now = now_secs();
    let expires = now + SESSION_IDLE_SECS;
    state
        .store
        .put(
            obj(json!({
                "pk": session_pk(&hash), "sk": "SESSION",
                "username": username, "createdAt": now, "renewedAt": now, "ttl": expires,
            })),
            PutMode::CreateOnly,
        )
        .await?;
    // Pointer under the user so all sessions can be revoked (e.g. on password change).
    state
        .store
        .put(
            obj(json!({ "pk": user_pk(username), "sk": format!("SESS#{hash}"), "ttl": now + SESSION_MAX_SECS })),
            PutMode::Overwrite,
        )
        .await?;
    Ok(token)
}

pub async fn delete_session(state: &AppState, username: &str, hash: &str) -> ApiResult<()> {
    state.store.delete(&session_pk(hash), "SESSION").await?;
    state.store.delete(&user_pk(username), &format!("SESS#{hash}")).await?;
    Ok(())
}

/// Revoke every session of `username` except `keep` (a token hash).
pub async fn revoke_other_sessions(state: &AppState, username: &str, keep: Option<&str>) -> ApiResult<()> {
    for item in state.store.query(&user_pk(username), "SESS#").await? {
        let Some(hash) = item.get("sk").and_then(Value::as_str).and_then(|s| s.strip_prefix("SESS#")) else {
            continue;
        };
        if Some(hash) != keep {
            delete_session(state, username, hash).await?;
        }
    }
    Ok(())
}

pub fn read_cookie<'a>(headers: &'a HeaderMap, name: &str) -> Option<&'a str> {
    headers
        .get_all(header::COOKIE)
        .iter()
        .filter_map(|v| v.to_str().ok())
        .flat_map(|v| v.split(';'))
        .filter_map(|kv| kv.trim().split_once('='))
        .find(|(k, _)| *k == name)
        .map(|(_, v)| v)
}

pub fn session_cookie(state: &AppState, token: &str) -> HeaderValue {
    let secure = if state.config.secure_cookies { "; Secure" } else { "" };
    let v = format!(
        "{}={}; Path=/; HttpOnly; SameSite=Strict; Max-Age={}{}",
        state.config.cookie_name(),
        token,
        SESSION_IDLE_SECS,
        secure
    );
    HeaderValue::from_str(&v).expect("cookie is ascii")
}

pub fn clear_cookie(state: &AppState) -> HeaderValue {
    let secure = if state.config.secure_cookies { "; Secure" } else { "" };
    let v = format!("{}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0{}", state.config.cookie_name(), secure);
    HeaderValue::from_str(&v).expect("cookie is ascii")
}

/// The sign-in lock of one lane: the account's profile (strangers) or a known device (`devices`). Each
/// attempt is counted *before* the password is checked, in one step (`Update::add`): parallel guesses
/// can't share a count, so a lane gets at most `MAX_FAILED_LOGINS` checks per lock, however many run at once.
pub mod lockout {
    use super::*;

    /// Counts an attempt on the item `pk`/`sk`; refused (and locked) once past the limit. `Ok(n)`: the
    /// attempt's number, for `failed`. The lane gone meanwhile (a device forgotten): `Unauthorized`.
    pub async fn attempt(state: &AppState, pk: &str, sk: &str, now: i64) -> ApiResult<i64> {
        count(state, pk, sk, now, None).await
    }

    /// The lane of a name no account has: guesses at it lock like any other, so a 429 doesn't tell
    /// which names exist (nor does the write each attempt makes). Its item goes a day after the last try.
    pub fn unknown(username: &str) -> (String, &'static str) {
        (format!("NOUSER#{username}"), "LOCK")
    }

    pub async fn attempt_unknown(state: &AppState, username: &str, now: i64) -> ApiResult<i64> {
        let (pk, sk) = unknown(username);
        // no read first: a known name's lane costs one write too (its read is the profile's, done already)
        count(state, &pk, sk, now, Some(now + 24 * 3600)).await
    }

    /// The lane of the current-password check when changing it (signed in): its own, so a stranger's
    /// guesses at sign-in can't block the owner's change, nor the owner's typos lock sign-in elsewhere.
    pub const PASSWORD_CHANGE: &str = "PWCHANGE";

    pub async fn attempt_password_change(state: &AppState, username: &str, now: i64) -> ApiResult<i64> {
        count(state, &user_pk(username), PASSWORD_CHANGE, now, Some(now + 24 * 3600)).await
    }

    /// `ttl`: made if missing, kept until then (unknown names); else the lane must exist.
    async fn count(state: &AppState, pk: &str, sk: &str, now: i64, ttl: Option<i64>) -> ApiResult<i64> {
        // not while locked (checked in the same step: a lock set since the caller's read holds)
        let mut tries = 0;
        let item = loop {
            let now = now.max(now_secs());
            let u = Update::new().add("failedLogins", 1).when(Cond::Below("lockedUntil".into(), now + 1));
            let u = match ttl {
                Some(t) => u.set("ttl", t),
                None => u.when(Cond::Exists),
            };
            match state.store.update(pk, sk, u).await {
                Err(StoreError::ConditionFailed) => {
                    let until = state.store.get(pk, sk).await?.and_then(|i| i.get("lockedUntil").and_then(Value::as_i64));
                    match until {
                        Some(t) if t > now => return Err(ApiError::TooManyAttempts { retry_after: t - now }),
                        // the lock ran out between the two reads: once more
                        Some(_) if tries == 0 => tries += 1,
                        _ => return Err(ApiError::Unauthorized),
                    }
                }
                other => break other?,
            }
        };
        let n = item.get("failedLogins").and_then(Value::as_i64).unwrap_or(1);
        if n > MAX_FAILED_LOGINS {
            lock(state, pk, sk, now).await?;
            return Err(ApiError::TooManyAttempts { retry_after: LOCKOUT_SECS });
        }
        Ok(n)
    }

    /// The password was wrong on attempt `n`: the last one allowed locks the lane.
    pub async fn failed(state: &AppState, pk: &str, sk: &str, n: i64, now: i64) -> ApiResult<()> {
        if n >= MAX_FAILED_LOGINS {
            lock(state, pk, sk, now).await?;
        }
        Ok(())
    }

    async fn lock(state: &AppState, pk: &str, sk: &str, now: i64) -> ApiResult<()> {
        let u = Update::new().set("lockedUntil", now + LOCKOUT_SECS).set("failedLogins", 0).when(Cond::Exists);
        match state.store.update(pk, sk, u).await {
            Ok(_) | Err(StoreError::ConditionFailed) => Ok(()),
            Err(e) => Err(e.into()),
        }
    }
}

/// Devices a user has signed in on before ("device cookies", OWASP's answer to lockout as a denial of
/// service): the account lockout after failed sign-ins stops strangers, not the owner's own devices. Each
/// known device has its own failure count and lock instead, so a stolen device cookie still only buys a
/// few guesses. Stored as `DEVICE#<hash>` under the user; the cookie (random, 32 bytes) is sent only to
/// the login route. A known device still needs the password: it only skips the shared lock.
pub mod devices {
    use super::*;

    pub const DEVICE_SECS: i64 = 365 * 24 * 3600;
    /// Devices remembered per user; the least recently used goes past it.
    pub const MAX_DEVICES: usize = 20;

    pub fn sk(hash: &str) -> String {
        format!("DEVICE#{hash}")
    }

    /// The known device behind `token` for `username`, if any (a cookie of another user's is no device of this one).
    pub async fn find(state: &AppState, username: &str, token: Option<&str>) -> ApiResult<Option<Item>> {
        let Some(token) = token.filter(|t| t.len() == 43) else { return Ok(None) };
        Ok(state.store.get(&user_pk(username), &sk(&sha256_hex(token))).await?)
    }

    /// After a good sign-in: remembers this device for a year (a known one is renewed, same cookie).
    /// Returns the cookie value to set.
    pub async fn remember(state: &AppState, username: &str, known: Option<(Item, String)>, now: i64) -> ApiResult<String> {
        let pk = user_pk(username);
        if let Some((_, token)) = known {
            // renewed in place, only while it is still known: one forgotten meanwhile (a reset) isn't brought back
            let u = Update::new().set("lastUsedAt", now).set("ttl", now + DEVICE_SECS).set("failedLogins", 0).set("lockedUntil", 0);
            match state.store.update(&pk, &sk(&sha256_hex(&token)), u.when(Cond::Exists)).await {
                Ok(_) => return Ok(token),
                Err(StoreError::ConditionFailed) => {} // a new one, then
                Err(e) => return Err(e.into()),
            }
        }
        let token = random_token(32);
        let mut all = state.store.query(&pk, "DEVICE#").await?;
        all.sort_by_key(|d| d.get("lastUsedAt").and_then(Value::as_i64).unwrap_or(0));
        for old in all.iter().take((all.len() + 1).saturating_sub(MAX_DEVICES)) {
            if let Some(sk) = old.get("sk").and_then(Value::as_str) {
                state.store.delete(&pk, sk).await?;
            }
        }
        let item = obj(json!({ "pk": pk, "sk": sk(&sha256_hex(&token)), "lastUsedAt": now, "failedLogins": 0, "lockedUntil": 0, "ttl": now + DEVICE_SECS }));
        state.store.put(item, PutMode::CreateOnly).await?;
        Ok(token)
    }

    /// Forgets every device of `username`: on a password change or reset, and when disabled. Whoever had
    /// the old password may have collected device cookies, each a lane of its own past the shared lock.
    pub async fn forget_all(state: &AppState, username: &str) -> ApiResult<()> {
        let pk = user_pk(username);
        for d in state.store.query(&pk, "DEVICE#").await? {
            if let Some(sk) = d.get("sk").and_then(Value::as_str) {
                state.store.delete(&pk, sk).await?;
            }
        }
        Ok(())
    }

    pub fn cookie(state: &AppState, token: &str) -> HeaderValue {
        let secure = if state.config.secure_cookies { "; Secure" } else { "" };
        let v = format!(
            "{}={}; Path=/api/auth/login; HttpOnly; SameSite=Strict; Max-Age={}{}",
            state.config.device_cookie_name(),
            token,
            DEVICE_SECS,
            secure
        );
        HeaderValue::from_str(&v).expect("cookie is ascii")
    }
}

/// An authenticated request. Extracting it validates (and slides) the session, and reads the profile:
/// a session of an account disabled or deleted since is ended here (whatever revoking it may have missed),
/// and an account whose password must change may only do that (see `allowed_before_password_change`).
#[derive(Debug, Clone)]
pub struct CurrentUser {
    pub username: String,
    pub token: String,
    pub token_hash: String,
    pub profile: Item,
}

/// What a signed-in account may still do while its password must be changed: the auth routes (who am
/// I, sign out, change it), the look and whether alerts are on (both asked at sign-in).
fn allowed_before_password_change(path: &str) -> bool {
    let path = path.strip_prefix("/api").unwrap_or(path);
    path.starts_with("/auth/") || path == "/preferences" || path == "/push"
}

impl FromRequestParts<AppState> for CurrentUser {
    type Rejection = ApiError;

    async fn from_request_parts(parts: &mut Parts, state: &AppState) -> Result<Self, Self::Rejection> {
        let token = read_cookie(&parts.headers, state.config.cookie_name())
            .filter(|t| t.len() == 43) // 32 bytes base64url, no padding
            .ok_or(ApiError::Unauthorized)?
            .to_owned();
        let hash = sha256_hex(&token);
        let item = state.store.get(&session_pk(&hash), "SESSION").await?.ok_or(ApiError::Unauthorized)?;

        let now = now_secs();
        let created = item.get("createdAt").and_then(Value::as_i64).unwrap_or(0);
        let username = item.get("username").and_then(Value::as_str).ok_or(ApiError::Unauthorized)?.to_owned();
        if now - created > SESSION_MAX_SECS {
            delete_session(state, &username, &hash).await?;
            return Err(ApiError::Unauthorized);
        }

        let renewed = item.get("renewedAt").and_then(Value::as_i64).unwrap_or(created);
        if now - renewed > SESSION_RENEW_AFTER_SECS {
            // only while it stands: a session revoked since the read stays revoked (its pointer is gone)
            let u = Update::new().set("renewedAt", now).set("ttl", now + SESSION_IDLE_SECS).when(Cond::Exists);
            match state.store.update(&session_pk(&hash), "SESSION", u).await {
                Err(StoreError::ConditionFailed) => return Err(ApiError::Unauthorized),
                other => other?,
            };
        }

        let profile = state.store.get(&user_pk(&username), "PROFILE").await?;
        let Some(profile) = profile.filter(|p| !crate::users::is_disabled(p)) else {
            delete_session(state, &username, &hash).await?;
            return Err(ApiError::Unauthorized);
        };
        if profile.get("mustChangePassword").and_then(Value::as_bool) == Some(true) && !allowed_before_password_change(parts.uri.path()) {
            return Err(ApiError::PasswordChangeRequired);
        }

        Ok(CurrentUser { username, token, token_hash: hash, profile })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::store::memory::MemoryStore;
    use crate::Config;
    use std::sync::Arc;

    fn state(secure: bool) -> AppState {
        AppState {
            store: Arc::new(MemoryStore::new()),
            config: Arc::new(Config { secure_cookies: secure, admin_username: "admin".into(), admin_password_hash: None }),
            push: None,
        }
    }

    #[test]
    fn hash_and_verify() {
        let phc = hash_password("correct horse battery").unwrap();
        assert!(phc.starts_with("$argon2id$v=19$m=19456,t=2,p=1$"));
        assert!(verify_password("correct horse battery", &phc));
        assert!(!verify_password("correct horse batterY", &phc));
        assert!(!verify_password("", &phc));
    }

    #[test]
    fn hashes_are_salted() {
        assert_ne!(hash_password("same").unwrap(), hash_password("same").unwrap());
    }

    #[test]
    fn verify_rejects_garbage_hash() {
        assert!(!verify_password("x", ""));
        assert!(!verify_password("x", "not-a-phc-string"));
        verify_dummy("anything"); // must not panic
    }

    #[test]
    fn the_dummy_hash_costs_what_a_real_one_does() {
        let (dummy, real) = (PasswordHash::new(DUMMY_HASH).unwrap(), hash_password("x").unwrap());
        let real = PasswordHash::new(&real).unwrap();
        assert_eq!((dummy.algorithm, dummy.version, dummy.params), (real.algorithm, real.version, real.params.clone()));
        assert!(verify_password("dummy-password-for-timing", DUMMY_HASH), "a valid hash: verifying runs in full");
    }

    #[test]
    fn tokens_are_url_safe_and_unique() {
        let a = random_token(32);
        assert_eq!(a.len(), 43);
        assert!(a.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_'));
        assert_ne!(a, random_token(32));
    }

    #[test]
    fn sha256_known_vector() {
        assert_eq!(sha256_hex("abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    }

    #[test]
    fn read_cookie_parses_multiple_pairs_and_headers() {
        let mut h = HeaderMap::new();
        h.append(header::COOKIE, HeaderValue::from_static("a=1; tt_session=abc; b=2"));
        h.append(header::COOKIE, HeaderValue::from_static("other=x"));
        assert_eq!(read_cookie(&h, "tt_session"), Some("abc"));
        assert_eq!(read_cookie(&h, "other"), Some("x"));
        assert_eq!(read_cookie(&h, "tt"), None, "no prefix match");
        assert_eq!(read_cookie(&HeaderMap::new(), "tt_session"), None);
    }

    #[test]
    fn cookie_attributes_depend_on_secure_flag() {
        let dev = session_cookie(&state(false), "tok");
        let dev = dev.to_str().unwrap();
        assert!(dev.starts_with("tt_session=tok;"));
        assert!(dev.contains("HttpOnly") && dev.contains("SameSite=Strict") && dev.contains("Path=/"));
        assert!(dev.contains(&format!("Max-Age={SESSION_IDLE_SECS}")));
        assert!(!dev.contains("Secure"));

        let prod = session_cookie(&state(true), "tok");
        let prod = prod.to_str().unwrap();
        assert!(prod.starts_with("__Host-session=tok;") && prod.ends_with("; Secure"));

        let cleared = clear_cookie(&state(true));
        let cleared = cleared.to_str().unwrap();
        assert!(cleared.starts_with("__Host-session=;") && cleared.contains("Max-Age=0"));
    }

    #[tokio::test]
    async fn session_lifecycle_and_revocation() {
        let st = state(false);
        let t1 = create_session(&st, "alice").await.unwrap();
        let t2 = create_session(&st, "alice").await.unwrap();
        let (h1, h2) = (sha256_hex(&t1), sha256_hex(&t2));

        let s1 = st.store.get(&session_pk(&h1), "SESSION").await.unwrap().unwrap();
        assert_eq!(s1["username"], "alice");
        assert!(!s1.values().any(|v| v == &Value::from(t1.clone())), "raw token never stored");
        assert_eq!(st.store.query(&user_pk("alice"), "SESS#").await.unwrap().len(), 2);

        revoke_other_sessions(&st, "alice", Some(&h1)).await.unwrap();
        assert!(st.store.get(&session_pk(&h1), "SESSION").await.unwrap().is_some());
        assert!(st.store.get(&session_pk(&h2), "SESSION").await.unwrap().is_none());
        assert_eq!(st.store.query(&user_pk("alice"), "SESS#").await.unwrap().len(), 1);

        revoke_other_sessions(&st, "alice", None).await.unwrap();
        assert!(st.store.get(&session_pk(&h1), "SESSION").await.unwrap().is_none());
        assert!(st.store.query(&user_pk("alice"), "SESS#").await.unwrap().is_empty());
    }
}
