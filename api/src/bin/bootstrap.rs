//! AWS Lambda entrypoint (Function URL behind CloudFront OAC).

use std::sync::Arc;
use train_track_api::seed::valid_admin_hash;
use train_track_api::store::dynamo::DynamoStore;
use train_track_api::push::LambdaWaker;
use train_track_api::{app, AppState, Config, PushState};

fn env(name: &str) -> anyhow::Result<String> {
    std::env::var(name).map_err(|_| anyhow::anyhow!("missing env var {name}"))
}

#[tokio::main]
async fn main() -> Result<(), lambda_http::Error> {
    // with a timestamp: Lambda's JSON log format then takes each line's own level (an ERROR stays an ERROR)
    tracing_subscriber::fmt().json().with_env_filter("info").init();

    let aws = aws_config::load_from_env().await;
    let store = Arc::new(DynamoStore::new(aws_sdk_dynamodb::Client::new(&aws), env("TABLE_NAME")?));
    let admin_username = env("ADMIN_USERNAME")?;
    if !train_track_api::users::valid_username(&admin_username) {
        return Err(anyhow::anyhow!("ADMIN_USERNAME {admin_username:?} is not a valid username").into());
    }
    // The built-in admin is created at its first sign-in from this hash (routes/auth.rs): nothing to do
    // here, so a cold start makes no database call. Only its form is checked.
    let admin_password_hash = std::env::var("ADMIN_PASSWORD_HASH").ok().filter(|h| !h.is_empty());
    if admin_password_hash.as_deref().is_some_and(|h| !valid_admin_hash(h)) {
        return Err(anyhow::anyhow!("ADMIN_PASSWORD_HASH is not an argon2id hash (make it with `pnpm set-admin-password`)").into());
    }
    let config = Config { secure_cookies: true, admin_username, admin_password_hash };

    // Rest alerts, when the stack has a VAPID key (GitHub secret VAPID_PRIVATE_KEY, `pnpm set-vapid-key`):
    // the API only hands out the public key and starts the worker, which alone holds the private one.
    let push = match std::env::var("VAPID_PUBLIC_KEY").ok().filter(|k| !k.is_empty()) {
        None => None,
        Some(public_key) => {
            let waker = Arc::new(LambdaWaker { client: aws_sdk_lambda::Client::new(&aws), function: env("PUSH_FUNCTION")? });
            Some(PushState { public_key, waker })
        }
    };
    let state = AppState { store, config: Arc::new(config), push };
    lambda_http::run(app(state)).await
}
