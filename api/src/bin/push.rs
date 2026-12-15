//! The rest-alert worker Lambda (see `push`): invoked asynchronously by the API with a `WakeEvent`, it
//! sleeps until the alarm is due (checking that it still stands), then sends it.

use std::sync::Arc;
use train_track_api::push::{now_ms, run_worker, Vapid, WakeEvent, WebPush};
use train_track_api::store::dynamo::DynamoStore;
use lambda_http::lambda_runtime::{self, service_fn, LambdaEvent};

fn env(name: &str) -> anyhow::Result<String> {
    std::env::var(name).map_err(|_| anyhow::anyhow!("missing env var {name}"))
}

#[tokio::main]
async fn main() -> Result<(), lambda_runtime::Error> {
    // with a timestamp: Lambda's JSON log format then takes each line's own level (an ERROR stays an ERROR)
    tracing_subscriber::fmt().json().with_env_filter("info").init();
    let aws = aws_config::load_from_env().await;
    let store = Arc::new(DynamoStore::new(aws_sdk_dynamodb::Client::new(&aws), env("TABLE_NAME")?));
    let sender = Arc::new(WebPush::new(Arc::new(Vapid::new(&env("VAPID_PRIVATE_KEY")?, &env("PUSH_SUBJECT")?)?)));
    lambda_runtime::run(service_fn(move |ev: LambdaEvent<WakeEvent>| {
        let (store, sender) = (store.clone(), sender.clone());
        async move {
            // the invocation's own deadline (epoch ms), so it never runs into its timeout mid-send
            let deadline = ev.context.deadline as i64;
            let deadline = (deadline > now_ms()).then_some(deadline);
            run_worker(store.as_ref(), sender.as_ref(), &ev.payload.user, &ev.payload.token, deadline).await?;
            Ok::<(), lambda_runtime::Error>(())
        }
    }))
    .await
}
