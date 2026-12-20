use crate::auth::{
    create_session, delete_session, devices, hash_password, lockout, read_cookie, revoke_other_sessions, session_cookie,
    clear_cookie, sha256_hex, user_pk, verify_dummy, verify_password, CurrentUser,
};
use crate::error::{ApiError, ApiResult};
use crate::msg::Msg;
use crate::store::{now_secs, Cond, StoreError, Update};
use crate::users;
use super::Body;
use crate::AppState;
use axum::extract::State;
use axum::http::{header, HeaderMap, StatusCode};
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

async fn login(State(state): State<AppState>, headers: HeaderMap, Body(body): Body<LoginBody>) -> ApiResult<Response> {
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
    let now = now_secs();
    let Some(profile) = profile else {
        let attempt = lockout::attempt_unknown(&state, &username, now).await?;
        verify_dummy(&body.password);
        let (pk, sk) = lockout::unknown(&username);
        lockout::failed(&state, &pk, sk, attempt, now).await?;
        return Err(ApiError::Unauthorized);
    };

    let pk = user_pk(&username);
    // A device this user signed in on before has its own count and lock; strangers share the account's.
    // So guessing from elsewhere can't lock the owner out of their own devices (see `auth::devices`).
    let device_token = read_cookie(&headers, state.config.device_cookie_name()).map(str::to_owned);
    let device = devices::find(&state, &username, device_token.as_deref()).await?;
    let lock_of = |item: &serde_json::Map<String, Value>| item.get("lockedUntil").and_then(Value::as_i64).unwrap_or(0);
    let locked_until = device.as_ref().map_or_else(|| lock_of(&profile), lock_of);
    if locked_until > now {
        return Err(ApiError::TooManyAttempts { retry_after: locked_until - now });
    }
    let lane = match (&device, &device_token) {
        (Some(_), Some(t)) => devices::sk(&sha256_hex(t)),
        _ => "PROFILE".to_owned(),
    };
    let attempt = lockout::attempt(&state, &pk, &lane, now).await?;

    let hash = profile.get("passwordHash").and_then(Value::as_str).unwrap_or_default().to_owned();
    if !verify_password(&body.password, &hash) {
        lockout::failed(&state, &pk, &lane, attempt, now).await?;
        return Err(ApiError::Unauthorized);
    }

    // the right password, but switched off by an admin (only those who know the password learn this)
    if users::is_disabled(&profile) {
        return Err(ApiError::Disabled);
    }

    // the starting workouts, once per user (the profile remembers, so later sign-ins skip the check)
    let mut u = Update::new().set("lastLoginAt", now);
    if profile.get("programSeeded").and_then(Value::as_bool) != Some(true) {
        crate::library::ensure_program(state.store.as_ref(), &username).await?;
        u = u.set("programSeeded", true);
    }
    // A stranger's failures stay counted against the shared lock when the owner signs in from a known device.
    if device.is_none() {
        u = u.set("failedLogins", 0);
    }
    // Only the fields of a sign-in, and only over the profile the password was checked against: a reset,
    // a password change or a disable since the read stands, and this sign-in fails.
    let u = u.when(Cond::unchanged("passwordHash", Some(&profile))).when(Cond::unchanged("disabled", Some(&profile)));
    let profile = match state.store.update(&pk, "PROFILE", u).await {
        Err(StoreError::ConditionFailed) => return Err(ApiError::Unauthorized),
        other => other?,
    };

    let known = device.zip(device_token);
    let device_token = devices::remember(&state, &username, known, now).await?;
    let device_cookie = devices::cookie(&state, &device_token);
    let token = create_session(&state, &username).await?;
    // A reset or disable that landed after the write above revokes sessions and forgets devices, maybe
    // before these were made: look again now that both exist (a change after this read removes them in turn).
    let after = state.store.get(&pk, "PROFILE").await?;
    if after.as_ref().and_then(|p| p.get("passwordHash")) != profile.get("passwordHash")
        || after.as_ref().is_none_or(users::is_disabled)
    {
        delete_session(&state, &username, &sha256_hex(&token)).await?;
        state.store.delete(&pk, &devices::sk(&sha256_hex(&device_token))).await?;
        return Err(ApiError::Unauthorized);
    }
    let body = Json(profile_view(&state, &profile));
    Ok((
        axum::response::AppendHeaders([(header::SET_COOKIE, session_cookie(&state, &token)), (header::SET_COOKIE, device_cookie)]),
        body,
    )
        .into_response())
}

async fn logout(State(state): State<AppState>, user: CurrentUser) -> ApiResult<Response> {
    delete_session(&state, &user.username, &user.token_hash).await?;
    Ok((StatusCode::NO_CONTENT, [(header::SET_COOKIE, clear_cookie(&state))]).into_response())
}

async fn me(State(state): State<AppState>, user: CurrentUser) -> ApiResult<Response> {
    // Re-issue the cookie so the browser-side expiry slides with the server-side one.
    Ok(([(header::SET_COOKIE, session_cookie(&state, &user.token))], Json(profile_view(&state, &user.profile))).into_response())
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct ChangePasswordBody {
    current_password: String,
    new_password: String,
}

fn wrong_password() -> Msg {
    Msg::new("password_wrong", "current password is wrong")
}

async fn change_password(
    State(state): State<AppState>,
    user: CurrentUser,
    Body(body): Body<ChangePasswordBody>,
) -> ApiResult<StatusCode> {
    let n = body.new_password.chars().count();
    if !(12..=256).contains(&n) {
        return Err(ApiError::BadRequest(Msg::new("password_length", "new password must be 12 to 256 characters").with("min", 12).with("max", 256)));
    }
    let profile = &user.profile;
    let (pk, now) = (user_pk(&user.username), now_secs());
    // a guess like any other: a stolen session doesn't buy unlimited tries at the password (a lock of its own)
    let attempt = lockout::attempt_password_change(&state, &user.username, now).await?;
    let hash = profile.get("passwordHash").and_then(Value::as_str).unwrap_or_default();
    if body.current_password.len() > 256 || !verify_password(&body.current_password, hash) {
        lockout::failed(&state, &pk, lockout::PASSWORD_CHANGE, attempt, now).await?;
        return Err(ApiError::BadRequest(wrong_password()));
    }
    // over the password just checked only: a reset (or another change) since then wins
    let u = Update::new()
        .set("passwordHash", hash_password(&body.new_password)?)
        .set("mustChangePassword", false)
        .when(Cond::unchanged("passwordHash", Some(profile)));
    match state.store.update(&pk, "PROFILE", u).await {
        Err(StoreError::ConditionFailed) => return Err(ApiError::BadRequest(wrong_password())),
        other => other?,
    };
    state.store.delete(&pk, lockout::PASSWORD_CHANGE).await?; // changed: the next change's count starts over
    revoke_other_sessions(&state, &user.username, Some(&user.token_hash)).await?;
    // this device too (its cookie isn't sent here): its next sign-in makes it known again
    devices::forget_all(&state, &user.username).await?;
    Ok(StatusCode::NO_CONTENT)
}

fn profile_view(state: &AppState, profile: &serde_json::Map<String, Value>) -> Value {
    json!({
        "username": profile.get("username"),
        "mustChangePassword": profile.get("mustChangePassword").and_then(Value::as_bool).unwrap_or(false),
        "admin": users::is_admin(profile, &state.config.admin_username),
    })
}
