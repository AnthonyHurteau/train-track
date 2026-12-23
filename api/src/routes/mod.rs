mod admin;
mod auth;
pub(crate) mod library;
mod preferences;
mod push;
pub(crate) mod tracking;

use crate::error::ApiError;
use crate::AppState;
use axum::extract::{FromRequest, Request};
use axum::http::{header, HeaderValue, Method, StatusCode};
use axum::middleware::{self, Next};
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use axum::{Json, Router};
use serde::de::DeserializeOwned;
use serde_json::json;
use tower_http::limit::RequestBodyLimitLayer;

pub const CSRF_HEADER: &str = "x-requested-with";
pub const CSRF_VALUE: &str = "train-track";
/// A request body, at most: well above the largest log (`MAX_LOG_BYTES`, which a log a user can make stays
/// under however its numbers print), so a log too large gets its own words (`log_large`), not this limit's.
pub const MAX_BODY_BYTES: usize = 512 * 1024;

pub fn router(state: AppState) -> Router {
    let api = Router::new()
        .route("/health", get(|| async { Json(json!({ "ok": true })) }))
        .merge(auth::router())
        .merge(admin::router())
        .merge(library::router())
        .merge(tracking::router())
        .merge(preferences::router())
        .merge(push::router());

    Router::new()
        .nest("/api", api)
        .fallback(|| async { ApiError::NotFound })
        .layer(middleware::from_fn(csrf_guard))
        .layer(middleware::from_fn(no_store))
        .layer(RequestBodyLimitLayer::new(MAX_BODY_BYTES))
        // outside the limit, to word its refusal
        .layer(middleware::from_fn(json_too_large))
        .with_state(state)
}

/// Mutating requests must carry a custom header. Browsers cannot add it
/// cross-origin without a CORS preflight, which we never grant.
async fn csrf_guard(req: Request, next: Next) -> Response {
    let safe = matches!(*req.method(), Method::GET | Method::HEAD | Method::OPTIONS);
    if !safe && req.headers().get(CSRF_HEADER).and_then(|v| v.to_str().ok()) != Some(CSRF_VALUE) {
        return ApiError::Forbidden.into_response();
    }
    next.run(req).await
}

/// API responses are per-user: never cache them anywhere.
async fn no_store(req: Request, next: Next) -> Response {
    let mut res = next.run(req).await;
    res.headers_mut().insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    res
}

/// The body limit's refusal (plain text from tower-http, when the Content-Length is over it) as our JSON error.
async fn json_too_large(req: Request, next: Next) -> Response {
    let res = next.run(req).await;
    if res.status() != StatusCode::PAYLOAD_TOO_LARGE {
        return res;
    }
    let mut out = ApiError::TooLarge.into_response();
    out.headers_mut().insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    out
}

/// A JSON body (its type's own checks: `deny_unknown_fields`…). Malformed, the wrong type or no JSON content
/// type: our 400 (`invalid`), never axum's plain-text 400/415/422.
pub struct Body<T>(pub T);

impl<T: DeserializeOwned, S: Send + Sync> FromRequest<S> for Body<T> {
    type Rejection = ApiError;

    async fn from_request(req: Request, state: &S) -> Result<Self, Self::Rejection> {
        match Json::<T>::from_request(req, state).await {
            Ok(Json(v)) => Ok(Body(v)),
            Err(e) if e.status() == StatusCode::PAYLOAD_TOO_LARGE => Err(ApiError::TooLarge),
            Err(e) => Err(ApiError::BadRequest(e.body_text().into())),
        }
    }
}
