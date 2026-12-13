use crate::auth::{
    create_session, delete_session, hash_password, revoke_other_sessions, session_cookie, clear_cookie, user_pk,
    verify_dummy, verify_password, CurrentUser, LOCKOUT_SECS, MAX_FAILED_LOGINS,
};
use crate::error::{ApiError, ApiResult};
use crate::store::{now_secs, PutMode};
use crate::users;
use crate::AppState;
use axum::extract::State;
use axum::http::{header, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use serde::Deserialize;
use serde_json::{json, Value};

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/auth/login", post(login))
        .route("/auth/logout", post(logout))
        .route("/auth/me", get(me))
        .route("/auth/password", post(change_password))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct LoginBody {
    username: String,
    password: String,
}

async fn login(State(state): State<AppState>, Json(body): Json<LoginBody>) -> ApiResult<Response> {
    if body.username.is_empty() || body.username.len() > 64 || body.password.len() > 256 {
        verify_dummy(&body.password);
        return Err(ApiError::Unauthorized);
    }
    let username = body.username.trim().to_lowercase();
    let mut profile = state.store.get(&user_pk(&username), "PROFILE").await?;
    if profile.is_none() && username == state.config.admin_username {
        // the built-in admin's first sign-in (deployed): created now, from the owner's hash
        if let Some(hash) = &state.config.admin_password_hash {
            profile = crate::seed::admin_from_hash(state.store.as_ref(), &username, hash).await?;
        }
    }
    let Some(mut profile) = profile else {
        verify_dummy(&body.password);
        return Err(ApiError::Unauthorized);
    };

    let now = now_secs();
    let locked_until = profile.get("lockedUntil").and_then(Value::as_i64).unwrap_or(0);
    if locked_until > now {
        return Err(ApiError::TooManyAttempts { retry_after: locked_until - now });
    }

    let hash = profile.get("passwordHash").and_then(Value::as_str).unwrap_or_default().to_owned();
    if !verify_password(&body.password, &hash) {
        let failed = profile.get("failedLogins").and_then(Value::as_i64).unwrap_or(0) + 1;
        if failed >= MAX_FAILED_LOGINS {
            profile.insert("failedLogins".into(), 0.into());
            profile.insert("lockedUntil".into(), (now + LOCKOUT_SECS).into());
        } else {
            profile.insert("failedLogins".into(), failed.into());
        }
        state.store.put(profile, PutMode::Overwrite).await?;
        return Err(ApiError::Unauthorized);
    }

    // the right password, but switched off by an admin (only those who know the password learn this)
    if users::is_disabled(&profile) {
        return Err(ApiError::Disabled);
    }

    // the starting workouts, once per user (the profile remembers, so later sign-ins skip the check)
    if profile.get("programSeeded").and_then(Value::as_bool) != Some(true) {
        crate::library::ensure_program(state.store.as_ref(), &username).await?;
        profile.insert("programSeeded".into(), true.into());
    }
    profile.insert("failedLogins".into(), 0.into());
    profile.insert("lastLoginAt".into(), now.into());
    state.store.put(profile.clone(), PutMode::Overwrite).await?;

    let token = create_session(&state, &username).await?;
    let body = Json(profile_view(&state, &profile));
    Ok(([(header::SET_COOKIE, session_cookie(&state, &token))], body).into_response())
}

async fn logout(State(state): State<AppState>, user: CurrentUser) -> ApiResult<Response> {
    delete_session(&state, &user.username, &user.token_hash).await?;
    Ok((StatusCode::NO_CONTENT, [(header::SET_COOKIE, clear_cookie(&state))]).into_response())
}

async fn me(State(state): State<AppState>, user: CurrentUser) -> ApiResult<Response> {
    let profile = state.store.get(&user_pk(&user.username), "PROFILE").await?.ok_or(ApiError::Unauthorized)?;
    if users::is_disabled(&profile) {
        return Err(ApiError::Unauthorized);
    }
    // Re-issue the cookie so the browser-side expiry slides with the server-side one.
    Ok(([(header::SET_COOKIE, session_cookie(&state, &user.token))], Json(profile_view(&state, &profile))).into_response())
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct ChangePasswordBody {
    current_password: String,
    new_password: String,
}

async fn change_password(
    State(state): State<AppState>,
    user: CurrentUser,
    Json(body): Json<ChangePasswordBody>,
) -> ApiResult<StatusCode> {
    let n = body.new_password.chars().count();
    if !(12..=256).contains(&n) {
        return Err(ApiError::BadRequest("new password must be 12 to 256 characters".into()));
    }
    let mut profile = state.store.get(&user_pk(&user.username), "PROFILE").await?.ok_or(ApiError::Unauthorized)?;
    let hash = profile.get("passwordHash").and_then(Value::as_str).unwrap_or_default();
    if body.current_password.len() > 256 || !verify_password(&body.current_password, hash) {
        return Err(ApiError::BadRequest("current password is wrong".into()));
    }
    profile.insert("passwordHash".into(), hash_password(&body.new_password)?.into());
    profile.insert("mustChangePassword".into(), false.into());
    state.store.put(profile, PutMode::Overwrite).await?;
    revoke_other_sessions(&state, &user.username, Some(&user.token_hash)).await?;
    Ok(StatusCode::NO_CONTENT)
}

fn profile_view(state: &AppState, profile: &serde_json::Map<String, Value>) -> Value {
    json!({
        "username": profile.get("username"),
        "mustChangePassword": profile.get("mustChangePassword").and_then(Value::as_bool).unwrap_or(false),
        "admin": users::is_admin(profile, &state.config.admin_username),
    })
}
