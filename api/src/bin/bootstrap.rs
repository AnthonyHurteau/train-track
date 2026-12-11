//! AWS Lambda entrypoint (Function URL behind CloudFront OAC).

use async_trait::async_trait;
use aws_sdk_ssm::types::ParameterType;
use std::sync::Arc;
use train_track_api::seed::{ensure_admin, SecretSink};
use train_track_api::store::dynamo::DynamoStore;
use train_track_api::{app, AppState, Config};

/// Writes the generated admin password to an SSM SecureString (never overwrites).
struct SsmSink {
    client: aws_sdk_ssm::Client,
    name: String,
}

#[async_trait]
impl SecretSink for SsmSink {
    async fn store_admin_password(&self, username: &str, password: &str) -> anyhow::Result<()> {
        self.client
            .put_parameter()
            .name(&self.name)
            .description(format!("Initial password for train-track user '{username}'. Change it after first login."))
            .value(password)
            .r#type(ParameterType::SecureString)
            .overwrite(false)
            .send()
            .await?;
        tracing::info!(parameter = %self.name, "admin user created; password stored in SSM");
        Ok(())
    }
}

fn env(name: &str) -> anyhow::Result<String> {
    std::env::var(name).map_err(|_| anyhow::anyhow!("missing env var {name}"))
}

#[tokio::main]
async fn main() -> Result<(), lambda_http::Error> {
    tracing_subscriber::fmt().json().with_env_filter("info").without_time().init();

    let aws = aws_config::load_from_env().await;
    let store = Arc::new(DynamoStore::new(aws_sdk_dynamodb::Client::new(&aws), env("TABLE_NAME")?));
    let config = Config { secure_cookies: true, admin_username: env("ADMIN_USERNAME").unwrap_or_else(|_| "admin".into()) };

    let sink = SsmSink { client: aws_sdk_ssm::Client::new(&aws), name: env("ADMIN_PASSWORD_PARAM")? };
    ensure_admin(store.as_ref(), &sink, &config.admin_username).await?;
    train_track_api::library::ensure_program(store.as_ref(), &config.admin_username).await.map_err(anyhow::Error::from)?;

    let state = AppState { store, config: Arc::new(config) };
    lambda_http::run(app(state)).await
}
