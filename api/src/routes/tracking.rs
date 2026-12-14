//! Session logs and the plate inventory. All routes need a session.

use super::library::Strict;
use crate::auth::CurrentUser;
use crate::error::{ApiError, ApiResult};
use crate::library::Library;
use crate::store::{now_secs, PutMode};
use crate::tracking::{PlateInventory, SessionLog, Tracking};
use crate::AppState;
use axum::extract::{Path, Query, State};
use axum::http::StatusCode;
use axum::routing::{delete, get};
use axum::{Json, Router};
use serde::Deserialize;
use serde_json::{json, Value};

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/logs", get(list_logs).post(create_log))
        .route("/logs/{id}", delete(delete_log))
        .route("/equipment", get(get_inventory).put(put_inventory))
}

#[derive(Deserialize)]
struct ListQuery {
    limit: Option<usize>,
}

async fn list_logs(State(s): State<AppState>, user: CurrentUser, Query(q): Query<ListQuery>) -> ApiResult<Json<Vec<SessionLog>>> {
    let limit = q.limit.unwrap_or(100).clamp(1, 500);
    Ok(Json(Tracking::new(s.store.as_ref(), &user.username).logs(limit).await?))
}

#[derive(Deserialize)]
struct CreateQuery {
    /// Move the active rotation on if this workout was the one due.
    #[serde(default)]
    advance: bool,
}

/// Saves a finished session. A retry of the same session (same `startedAt`) gets 409.
async fn create_log(
    State(s): State<AppState>,
    user: CurrentUser,
    Query(q): Query<CreateQuery>,
    Strict(mut log): Strict<SessionLog>,
) -> ApiResult<(StatusCode, Json<Value>)> {
    log.validate(now_secs()).map_err(ApiError::BadRequest)?;
    let lib = Library::new(s.store.as_ref(), &user.username);
    let w = lib.workout(&log.workout_id).await?.ok_or_else(|| ApiError::BadRequest("unknown workout".into()))?;
    // built-ins are known without a read; only the user's own exercises are looked up, once each
    let mut checked: Vec<&str> = Vec::new();
    for id in log.entries.iter().map(|e| e.exercise_id.as_str()) {
        if checked.contains(&id) {
            continue;
        }
        if !lib.has_exercise(id).await? {
            return Err(ApiError::BadRequest(format!("unknown exercise '{id}'")));
        }
        checked.push(id);
    }
    log.id = format!("{:012}", log.started_at);
    (log.workout_key, log.workout_name) = (w.key, w.name);
    Tracking::new(s.store.as_ref(), &user.username).put_log(&log).await?;

    let mut rotations = lib.rotations().await?;
    if q.advance && rotations.active_mut().is_some_and(|r| r.advance_past(&log.workout_id)) {
        lib.put_rotations(&rotations, PutMode::Overwrite).await?;
    }
    // `rotation` (the active one) for a page loaded before there could be several, still open over a deploy.
    let rotation = rotations.active().map(|r| json!({ "order": r.order, "pointer": r.pointer }));
    Ok((StatusCode::CREATED, Json(json!({ "log": log, "rotations": rotations, "rotation": rotation }))))
}

async fn delete_log(State(s): State<AppState>, user: CurrentUser, Path(id): Path<String>) -> ApiResult<StatusCode> {
    if id.len() != 12 || !id.bytes().all(|b| b.is_ascii_digit()) {
        return Err(ApiError::NotFound);
    }
    if Tracking::new(s.store.as_ref(), &user.username).delete_log(&id).await? {
        Ok(StatusCode::NO_CONTENT)
    } else {
        Err(ApiError::NotFound)
    }
}

async fn get_inventory(State(s): State<AppState>, user: CurrentUser) -> ApiResult<Json<PlateInventory>> {
    Ok(Json(Tracking::new(s.store.as_ref(), &user.username).inventory().await?))
}

async fn put_inventory(
    State(s): State<AppState>,
    user: CurrentUser,
    Strict(mut inv): Strict<PlateInventory>,
) -> ApiResult<Json<PlateInventory>> {
    inv.validate().map_err(ApiError::BadRequest)?;
    inv.plates.sort_by(|a, b| b.kg.total_cmp(&a.kg));
    Tracking::new(s.store.as_ref(), &user.username).put_inventory(&inv).await?;
    Ok(Json(inv))
}
