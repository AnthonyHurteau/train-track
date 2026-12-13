//! AWS Lambda entrypoint (Function URL behind CloudFront OAC).

use std::sync::Arc;
use train_track_api::seed::ensure_admin_with_hash;
use train_track_api::store::dynamo::DynamoStore;
use train_track_api::{app, AppState, Config};

fn env(name: &str) -> anyhow::Result<String> {
    std::env::var(name).map_err(|_| anyhow::anyhow!("missing env var {name}"))
}

#[tokio::main]
async fn main() -> Result<(), lambda_http::Error> {
    tracing_subscriber::fmt().json().with_env_filter("info").without_time().init();

    let aws = aws_config::load_from_env().await;
    let store = Arc::new(DynamoStore::new(aws_sdk_dynamodb::Client::new(&aws), env("TABLE_NAME")?));
    let admin_username = env("ADMIN_USERNAME")?;
    if !train_track_api::users::valid_username(&admin_username) {
        return Err(anyhow::anyhow!("ADMIN_USERNAME {admin_username:?} is not a valid username").into());
    }
    let config = Config { secure_cookies: true, admin_username };

    // the built-in admin, on the first boot: from the hash of a password the owner chose (a GitHub secret)
    ensure_admin_with_hash(store.as_ref(), &config.admin_username, std::env::var("ADMIN_PASSWORD_HASH").ok().as_deref()).await?;
    train_track_api::library::ensure_program(store.as_ref(), &config.admin_username).await.map_err(anyhow::Error::from)?;

    let state = AppState { store, config: Arc::new(config) };
    lambda_http::run(app(state)).await
}
