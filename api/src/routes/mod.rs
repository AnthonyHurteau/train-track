mod admin;
mod auth;
mod library;
mod preferences;
mod push;
mod tracking;

use crate::error::ApiError;
use crate::AppState;
use axum::extract::Request;
use axum::http::{header, HeaderValue, Method};
use axum::middleware::{self, Next};
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use axum::{Json, Router};
use serde_json::json;
use tower_http::limit::RequestBodyLimitLayer;

pub const CSRF_HEADER: &str = "x-requested-with";
pub const CSRF_VALUE: &str = "train-track";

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
        .layer(RequestBodyLimitLayer::new(256 * 1024))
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
