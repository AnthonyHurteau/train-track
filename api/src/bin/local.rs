//! Local dev server: same router as Lambda, backed by a JSON file store.
//! Vite proxies /api to this. Data and the generated admin password live in `.data/`.

use std::sync::Arc;
use train_track_api::seed::{ensure_admin, FileSink};
use train_track_api::store::file::FileStore;
use train_track_api::{app, AppState, Config};

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    tracing_subscriber::fmt()
        .with_env_filter(std::env::var("RUST_LOG").unwrap_or_else(|_| "info,tower_http=info".into()))
        .init();

    let data_dir = std::path::PathBuf::from(std::env::var("TT_DATA_DIR").unwrap_or_else(|_| "../.data".into()));
    let store = Arc::new(FileStore::open(data_dir.join("db.json")).await?);
    // the built-in admin (deployed: `anthony`, from the stack); local data keeps `admin` unless told otherwise
    let admin_username = std::env::var("TT_ADMIN_USERNAME").unwrap_or_else(|_| "admin".into());
    anyhow::ensure!(train_track_api::users::valid_username(&admin_username), "TT_ADMIN_USERNAME {admin_username:?} is not a valid username");
    let config = Config { secure_cookies: false, admin_username };

    ensure_admin(store.as_ref(), &FileSink(data_dir.join("admin-password.txt")), &config.admin_username).await?;
    train_track_api::library::ensure_program(store.as_ref(), &config.admin_username).await.map_err(anyhow::Error::from)?;

    let state = AppState { store, config: Arc::new(config) };
    let addr = std::env::var("TT_ADDR").unwrap_or_else(|_| "127.0.0.1:8787".into());
    let listener = tokio::net::TcpListener::bind(&addr).await?;
    tracing::info!("api listening on http://{addr}");
    axum::serve(listener, app(state).layer(tower_http::trace::TraceLayer::new_for_http())).await?;
    Ok(())
}
