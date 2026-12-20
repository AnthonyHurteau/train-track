//! Rest alerts: a device subscribes to Web Push; the session sets an alarm when a rest starts and clears
//! it when the rest ends early. Needs a session. Off (404, `publicKey: null`) without a VAPID key.

use super::library::Strict;
use super::Body;
use crate::auth::CurrentUser;
use crate::error::{ApiError, ApiResult};
use crate::push::{self, AlarmRequest, SetOutcome, Subscription};
use crate::{AppState, PushState};
use axum::extract::State;
use axum::http::StatusCode;
use axum::routing::{get, post, put};
use axum::{Json, Router};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/push", get(info))
        .route("/push/subscription", put(subscribe))
        .route("/push/unsubscribe", post(unsubscribe))
        .route("/push/alarm", put(set_alarm).delete(clear_alarm))
}

fn enabled(s: &AppState) -> ApiResult<&PushState> {
    s.push.as_ref().ok_or(ApiError::NotFound)
}

async fn info(State(s): State<AppState>, _user: CurrentUser) -> Json<Value> {
    Json(json!({ "publicKey": s.push.as_ref().map(|p| p.public_key.clone()) }))
}

async fn subscribe(State(s): State<AppState>, user: CurrentUser, Body(sub): Body<Subscription>) -> ApiResult<StatusCode> {
    enabled(&s)?;
    sub.validate().map_err(ApiError::BadRequest)?;
    push::subscribe(s.store.as_ref(), &user.username, &sub).await?;
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Unsubscribe {
    endpoint: String,
}

async fn unsubscribe(State(s): State<AppState>, user: CurrentUser, Strict(u): Strict<Unsubscribe>) -> ApiResult<StatusCode> {
    push::unsubscribe(s.store.as_ref(), &user.username, &u.endpoint).await?;
    Ok(StatusCode::NO_CONTENT)
}

/// 204 whether a device will be alerted or none is subscribed; 429 past the start limit.
async fn set_alarm(State(s): State<AppState>, user: CurrentUser, Strict(req): Strict<AlarmRequest>) -> ApiResult<StatusCode> {
    let p = enabled(&s)?;
    let now = push::now_ms();
    if let Err(why) = req.validate() {
        // the alarm this was to replace is out of date: it mustn't fire either
        push::clear_alarm(s.store.as_ref(), &user.username).await?;
        return Err(ApiError::BadRequest(why));
    }
    match push::set_alarm(s.store.as_ref(), p.waker.as_ref(), &user.username, &req, now).await? {
        SetOutcome::Set | SetOutcome::NoDevice => Ok(StatusCode::NO_CONTENT),
        SetOutcome::TooMany => Err(ApiError::TooManyAttempts { retry_after: push::START_WINDOW_MS / 1000 }),
    }
}

async fn clear_alarm(State(s): State<AppState>, user: CurrentUser) -> ApiResult<StatusCode> {
    push::clear_alarm(s.store.as_ref(), &user.username).await?;
    Ok(StatusCode::NO_CONTENT)
}
