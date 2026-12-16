//! Account management, for admins only.

use crate::auth::{user_pk, CurrentUser};
use crate::error::{ApiError, ApiResult};
use crate::users;
use crate::AppState;
use axum::extract::{FromRequestParts, Path, State};
use axum::http::request::Parts;
use axum::http::StatusCode;
use axum::routing::{get, patch, post};
use axum::{Json, Router};
use serde::Deserialize;
use serde_json::{json, Value};

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/admin/users", get(list).post(create))
        .route("/admin/users/{username}", patch(update).delete(remove))
        .route("/admin/users/{username}/password", post(reset_password))
}

/// A signed-in admin. Anyone else gets 403.
pub struct AdminUser(pub CurrentUser);

impl FromRequestParts<AppState> for AdminUser {
    type Rejection = ApiError;

    async fn from_request_parts(parts: &mut Parts, state: &AppState) -> Result<Self, Self::Rejection> {
        let user = CurrentUser::from_request_parts(parts, state).await?;
        let profile = state.store.get(&user_pk(&user.username), "PROFILE").await?.ok_or(ApiError::Unauthorized)?;
        if users::is_disabled(&profile) {
            return Err(ApiError::Unauthorized);
        }
        if !users::is_admin(&profile, &state.config.admin_username) {
            return Err(ApiError::Forbidden);
        }
        Ok(AdminUser(user))
    }
}

/// A username from the path, as stored (lowercase); anything malformed is simply not found.
fn name(raw: &str) -> ApiResult<String> {
    let n = raw.trim().to_lowercase();
    if n.len() > 64 {
        return Err(ApiError::NotFound);
    }
    Ok(n)
}

async fn list(State(state): State<AppState>, _admin: AdminUser) -> ApiResult<Json<Vec<users::UserView>>> {
    Ok(Json(users::list(&state).await?))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct CreateBody {
    username: String,
    #[serde(default)]
    admin: bool,
}

async fn create(State(state): State<AppState>, _admin: AdminUser, Json(body): Json<CreateBody>) -> ApiResult<(StatusCode, Json<Value>)> {
    if body.username.len() > 64 {
        return Err(ApiError::BadRequest("username too long".into()));
    }
    let (user, password) = users::create(&state, &body.username, body.admin).await?;
    Ok((StatusCode::CREATED, Json(json!({ "user": user, "password": password }))))
}

async fn reset_password(State(state): State<AppState>, AdminUser(me): AdminUser, Path(username): Path<String>) -> ApiResult<Json<Value>> {
    let (user, password) = users::reset_password(&state, &me.username, &name(&username)?).await?;
    Ok(Json(json!({ "user": user, "password": password })))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct UpdateBody {
    admin: Option<bool>,
    disabled: Option<bool>,
}

async fn update(
    State(state): State<AppState>,
    AdminUser(me): AdminUser,
    Path(username): Path<String>,
    Json(body): Json<UpdateBody>,
) -> ApiResult<Json<users::UserView>> {
    if body.admin.is_none() && body.disabled.is_none() {
        return Err(ApiError::BadRequest("nothing to change".into()));
    }
    Ok(Json(users::update(&state, &me.username, &name(&username)?, body.admin, body.disabled).await?))
}

async fn remove(State(state): State<AppState>, AdminUser(me): AdminUser, Path(username): Path<String>) -> ApiResult<StatusCode> {
    users::delete(&state, &me.username, &name(&username)?).await?;
    Ok(StatusCode::NO_CONTENT)
}
