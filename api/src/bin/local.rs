//! Local dev server: same router as Lambda, backed by a JSON file store.
//! Vite proxies /api to this. Data and the generated admin password live in `.data/`.

use std::sync::Arc;
use train_track_api::seed::{ensure_admin, FileSink};
use train_track_api::store::file::FileStore;
use train_track_api::push::{TaskWaker, Vapid, WebPush};
use train_track_api::{app, AppState, Config, PushState};

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    tracing_subscriber::fmt()
        .with_env_filter(std::env::var("RUST_LOG").unwrap_or_else(|_| "info,tower_http=info".into()))
        .init();

    let data_dir = std::path::PathBuf::from(std::env::var("TT_DATA_DIR").unwrap_or_else(|_| "../.data".into()));
    let store = Arc::new(FileStore::open(data_dir.join("db.json")).await?);
    // the built-in admin (deployed: the GitHub secret ADMIN_USERNAME); local data keeps `admin` unless told otherwise
    let admin_username = std::env::var("TT_ADMIN_USERNAME").unwrap_or_else(|_| "admin".into());
    anyhow::ensure!(train_track_api::users::valid_username(&admin_username), "TT_ADMIN_USERNAME {admin_username:?} is not a valid username");
    let config = Config { secure_cookies: false, admin_username, admin_password_hash: None };

    ensure_admin(store.as_ref(), &FileSink(data_dir.join("admin-password.txt")), &config.admin_username).await?;

    // Rest alerts: a VAPID key of this data dir's own (made once), so they work in a desktop browser on
    // localhost. TT_PUSH=off leaves them out.
    let push = if std::env::var("TT_PUSH").as_deref() == Ok("off") {
        None
    } else {
        let path = data_dir.join("vapid-key.txt");
        let private = match tokio::fs::read_to_string(&path).await {
            Ok(k) => k,
            Err(_) => {
                let (k, _) = Vapid::generate();
                tokio::fs::write(&path, &k).await?;
                k
            }
        };
        let vapid = Arc::new(Vapid::new(&private, "mailto:dev@localhost.invalid")?);
        let public_key = vapid.public_key().to_string();
        let waker = Arc::new(TaskWaker { store: store.clone(), sender: Arc::new(WebPush::new(vapid)) });
        Some(PushState { public_key, waker })
    };
    let state = AppState { store, config: Arc::new(config), push };
    let addr = std::env::var("TT_ADDR").unwrap_or_else(|_| "127.0.0.1:8787".into());
    let listener = tokio::net::TcpListener::bind(&addr).await?;
    tracing::info!("api listening on http://{addr}");
    axum::serve(listener, app(state).layer(tower_http::trace::TraceLayer::new_for_http())).await?;
    Ok(())
}
