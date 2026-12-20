use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use axum::Json;
use serde_json::json;

use crate::msg::Msg;
use crate::store::StoreError;

#[derive(Debug, thiserror::Error)]
pub enum ApiError {
    #[error("unauthorized")]
    Unauthorized,
    #[error("forbidden")]
    Forbidden,
    #[error("not found")]
    NotFound,
    #[error("{0}")]
    BadRequest(Msg),
    #[error("conflict")]
    Conflict,
    /// Another session's log has this one's start (the same second): not a retry of this one.
    #[error("another session was saved with the same start")]
    LogExists,
    /// A save made from an older version than the stored one (another device saved in between).
    #[error("changed on another device since you opened it")]
    Stale,
    /// Deleting something still referenced elsewhere.
    #[error("{0}")]
    InUse(Msg),
    /// Signed in with the right password, but an admin has disabled the account.
    #[error("this account is disabled")]
    Disabled,
    /// The account's password must be changed (a new account, or reset by an admin) before anything else.
    #[error("change your password first")]
    PasswordChangeRequired,
    /// A body past the API's limit (`routes::MAX_BODY_BYTES`).
    #[error("request body is too large")]
    TooLarge,
    #[error("too many attempts")]
    TooManyAttempts { retry_after: i64 },
    #[error(transparent)]
    Internal(#[from] anyhow::Error),
}

impl From<StoreError> for ApiError {
    fn from(e: StoreError) -> Self {
        match e {
            StoreError::ConditionFailed => ApiError::Conflict,
            StoreError::Other(e) => ApiError::Internal(e),
        }
    }
}

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        let detail = match &self {
            ApiError::BadRequest(m) | ApiError::InUse(m) => Some(m),
            _ => None,
        };
        let (status, code, msg) = match &self {
            ApiError::Unauthorized => (StatusCode::UNAUTHORIZED, "unauthorized", self.to_string()),
            ApiError::Forbidden => (StatusCode::FORBIDDEN, "forbidden", self.to_string()),
            ApiError::NotFound => (StatusCode::NOT_FOUND, "not_found", self.to_string()),
            ApiError::BadRequest(m) => (StatusCode::BAD_REQUEST, "bad_request", m.to_string()),
            ApiError::Conflict => (StatusCode::CONFLICT, "conflict", self.to_string()),
            ApiError::LogExists => (StatusCode::CONFLICT, "log_exists", self.to_string()),
            ApiError::Stale => (StatusCode::CONFLICT, "stale", self.to_string()),
            ApiError::Disabled => (StatusCode::FORBIDDEN, "account_disabled", self.to_string()),
            ApiError::PasswordChangeRequired => (StatusCode::FORBIDDEN, "password_change_required", self.to_string()),
            ApiError::InUse(m) => (StatusCode::CONFLICT, "in_use", m.to_string()),
            ApiError::TooLarge => (StatusCode::PAYLOAD_TOO_LARGE, "too_large", self.to_string()),
            ApiError::TooManyAttempts { .. } => {
                (StatusCode::TOO_MANY_REQUESTS, "too_many_attempts", self.to_string())
            }
            ApiError::Internal(e) => {
                // Never leak internals to the client.
                tracing::error!(error = ?e, "internal error");
                (StatusCode::INTERNAL_SERVER_ERROR, "internal", "internal error".into())
            }
        };
        // `reason` + `vars`: what the web words in the user's language (`message` is the English)
        let body = match detail {
            Some(m) => json!({ "error": code, "message": msg, "reason": m.code, "vars": m.vars }),
            None => json!({ "error": code, "message": msg }),
        };
        let mut res = (status, Json(body)).into_response();
        if let ApiError::TooManyAttempts { retry_after } = self {
            if let Ok(v) = retry_after.max(1).to_string().parse() {
                res.headers_mut().insert("retry-after", v);
            }
        }
        res
    }
}

pub type ApiResult<T> = Result<T, ApiError>;
