pub mod auth;
pub mod coach;
pub mod error;
pub mod library;
pub mod model;
pub mod msg;
pub mod preferences;
pub mod push;
pub mod routes;
pub mod seed;
pub mod store;
pub mod tracking;
pub mod users;

use std::sync::Arc;
use store::Store;

#[derive(Clone)]
pub struct Config {
    /// Production: `__Host-session` + `Secure`. Local http dev: plain `session` cookie.
    pub secure_cookies: bool,
    pub admin_username: String,
    /// AWS: the argon2id hash the built-in admin is created with, at its first sign-in (the GitHub
    /// secret `ADMIN_PASSWORD_HASH`). Unused once the admin exists. Local dev: none (see `seed::ensure_admin`).
    pub admin_password_hash: Option<String>,
}

impl Config {
    pub fn cookie_name(&self) -> &'static str {
        if self.secure_cookies { "__Host-session" } else { "tt_session" }
    }
    /// The device cookie (see `auth::devices`): only ever sent to the login route.
    pub fn device_cookie_name(&self) -> &'static str {
        if self.secure_cookies { "__Secure-device" } else { "tt_device" }
    }
}

/// Rest alerts (`push`), when a VAPID key is configured.
#[derive(Clone)]
pub struct PushState {
    /// The VAPID public key, for browsers to subscribe with.
    pub public_key: String,
    pub waker: Arc<dyn push::Waker>,
}

#[derive(Clone)]
pub struct AppState {
    pub store: Arc<dyn Store>,
    pub config: Arc<Config>,
    pub push: Option<PushState>,
}

pub fn app(state: AppState) -> axum::Router {
    routes::router(state)
}
