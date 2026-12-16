//! The account's preferences (theme mode, accent, weekly goal). Needs a session.

use super::library::Strict;
use crate::auth::CurrentUser;
use crate::error::{ApiError, ApiResult};
use crate::preferences::{Preferences, Prefs};
use crate::AppState;
use axum::extract::State;
use axum::routing::get;
use axum::{Json, Router};

pub fn router() -> Router<AppState> {
    Router::new().route("/preferences", get(get_prefs).put(put_prefs))
}

/// `{}` when nothing is saved yet.
async fn get_prefs(State(s): State<AppState>, user: CurrentUser) -> ApiResult<Json<Preferences>> {
    Ok(Json(Prefs::new(s.store.as_ref(), &user.username).get().await?))
}

/// Saves what the body sets (the look, the goal, or both) over what is stored; answers with the whole.
async fn put_prefs(State(s): State<AppState>, user: CurrentUser, Strict(p): Strict<Preferences>) -> ApiResult<Json<Preferences>> {
    p.validate().map_err(ApiError::BadRequest)?;
    let prefs = Prefs::new(s.store.as_ref(), &user.username);
    let all = p.over(&prefs.get().await?);
    prefs.put(&all).await?;
    Ok(Json(all))
}
