pub mod auth;
pub mod error;
pub mod library;
pub mod model;
pub mod preferences;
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
}

impl Config {
    pub fn cookie_name(&self) -> &'static str {
        if self.secure_cookies { "__Host-session" } else { "tt_session" }
    }
}

#[derive(Clone)]
pub struct AppState {
    pub store: Arc<dyn Store>,
    pub config: Arc<Config>,
}

pub fn app(state: AppState) -> axum::Router {
    routes::router(state)
}
