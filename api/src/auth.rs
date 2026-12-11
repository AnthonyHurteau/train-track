//! Password hashing, opaque session tokens and the authenticated-user extractor.
//!
//! - Passwords: argon2id (OWASP params: m=19 MiB, t=2, p=1).
//! - Sessions: 32 random bytes, base64url in the cookie. Only the SHA-256 of the
//!   token is stored, so a table leak does not yield usable tokens.
//! - Each session has a sliding expiry (30 days idle) and an absolute cap (180 days).

use crate::error::{ApiError, ApiResult};
use crate::store::{now_secs, Item, PutMode};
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
use std::sync::OnceLock;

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
/// so response timing does not reveal valid usernames.
pub fn verify_dummy(password: &str) {
    static DUMMY: OnceLock<String> = OnceLock::new();
    let phc = DUMMY.get_or_init(|| hash_password("dummy-password-for-timing").unwrap_or_default());
    let _ = verify_password(password, phc);
}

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

/// An authenticated request. Extracting it validates (and slides) the session.
#[derive(Debug, Clone)]
pub struct CurrentUser {
    pub username: String,
    pub token: String,
    pub token_hash: String,
}

impl FromRequestParts<AppState> for CurrentUser {
    type Rejection = ApiError;

    async fn from_request_parts(parts: &mut Parts, state: &AppState) -> Result<Self, Self::Rejection> {
        let token = read_cookie(&parts.headers, state.config.cookie_name())
            .filter(|t| t.len() == 43) // 32 bytes base64url, no padding
            .ok_or(ApiError::Unauthorized)?
            .to_owned();
        let hash = sha256_hex(&token);
        let mut item = state.store.get(&session_pk(&hash), "SESSION").await?.ok_or(ApiError::Unauthorized)?;

        let now = now_secs();
        let created = item.get("createdAt").and_then(Value::as_i64).unwrap_or(0);
        let username = item.get("username").and_then(Value::as_str).ok_or(ApiError::Unauthorized)?.to_owned();
        if now - created > SESSION_MAX_SECS {
            delete_session(state, &username, &hash).await?;
            return Err(ApiError::Unauthorized);
        }

        let renewed = item.get("renewedAt").and_then(Value::as_i64).unwrap_or(created);
        if now - renewed > SESSION_RENEW_AFTER_SECS {
            item.insert("renewedAt".into(), now.into());
            item.insert("ttl".into(), (now + SESSION_IDLE_SECS).into());
            state.store.put(item, PutMode::Overwrite).await?;
        }

        Ok(CurrentUser { username, token, token_hash: hash })
    }
}
