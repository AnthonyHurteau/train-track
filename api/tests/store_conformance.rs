//! Behaviour every `Store` backend must share. Each backend gets the full suite through `conformance!`.
//! DynamoStore runs it too against DynamoDB Local (CI): `cargo test --features aws --test store_conformance`
//! with `DYNAMODB_ENDPOINT` set (e.g. `http://localhost:8000`); without it, those cases pass without running.

use serde_json::{json, Value};
use std::path::PathBuf;
use train_track_api::store::file::FileStore;
use train_track_api::store::memory::MemoryStore;
use train_track_api::store::{now_secs, Cond, Item, PutMode, Store, StoreError, Update};

fn item(v: Value) -> Item {
    let Value::Object(m) = v else { panic!("object") };
    m
}

fn temp_path() -> PathBuf {
    std::env::temp_dir().join(format!("tt-store-{}", uuid::Uuid::new_v4())).join("db.json")
}

async fn put_get_overwrite(s: &dyn Store) {
    assert!(s.get("p", "s").await.unwrap().is_none());
    s.put(item(json!({"pk":"p","sk":"s","v":1})), PutMode::Overwrite).await.unwrap();
    assert_eq!(s.get("p", "s").await.unwrap().unwrap()["v"], 1);
    s.put(item(json!({"pk":"p","sk":"s","v":2})), PutMode::Overwrite).await.unwrap();
    assert_eq!(s.get("p", "s").await.unwrap().unwrap()["v"], 2);
}

async fn create_only(s: &dyn Store) {
    s.put(item(json!({"pk":"p","sk":"s","v":1})), PutMode::CreateOnly).await.unwrap();
    let err = s.put(item(json!({"pk":"p","sk":"s","v":2})), PutMode::CreateOnly).await.unwrap_err();
    assert!(matches!(err, StoreError::ConditionFailed));
    assert_eq!(s.get("p", "s").await.unwrap().unwrap()["v"], 1, "losing write leaves item intact");
}

async fn create_only_over_expired(s: &dyn Store) {
    s.put(item(json!({"pk":"p","sk":"s","ttl": now_secs() - 1})), PutMode::Overwrite).await.unwrap();
    s.put(item(json!({"pk":"p","sk":"s","v":1})), PutMode::CreateOnly).await.unwrap();
    assert_eq!(s.get("p", "s").await.unwrap().unwrap()["v"], 1);
}

async fn ttl_hides_expired(s: &dyn Store) {
    let now = now_secs();
    s.put(item(json!({"pk":"p","sk":"old","ttl": now - 10})), PutMode::Overwrite).await.unwrap();
    s.put(item(json!({"pk":"p","sk":"edge","ttl": now})), PutMode::Overwrite).await.unwrap();
    s.put(item(json!({"pk":"p","sk":"new","ttl": now + 3600})), PutMode::Overwrite).await.unwrap();
    assert!(s.get("p", "old").await.unwrap().is_none());
    assert!(s.get("p", "edge").await.unwrap().is_none(), "ttl == now counts as expired");
    assert!(s.get("p", "new").await.unwrap().is_some());
    let sks: Vec<_> = s.query("p", "").await.unwrap().iter().map(|i| i["sk"].clone()).collect();
    assert_eq!(sks, vec![json!("new")]);
    assert_eq!(s.query_keys("p", "").await.unwrap(), ["new"]);
}

async fn delete(s: &dyn Store) {
    s.put(item(json!({"pk":"p","sk":"s"})), PutMode::Overwrite).await.unwrap();
    s.delete("p", "s").await.unwrap();
    assert!(s.get("p", "s").await.unwrap().is_none());
    s.delete("p", "missing").await.unwrap(); // idempotent
}

async fn prefix_query(s: &dyn Store) {
    for (pk, sk) in [("A", "SESS#2"), ("A", "SESS#1"), ("A", "PROFILE"), ("A", "SESS"), ("B", "SESS#0"), ("AA", "SESS#9")] {
        s.put(item(json!({"pk":pk,"sk":sk})), PutMode::Overwrite).await.unwrap();
    }
    let sks: Vec<_> = s.query("A", "SESS#").await.unwrap().iter().map(|i| i["sk"].clone()).collect();
    assert_eq!(sks, vec![json!("SESS#1"), json!("SESS#2")], "sorted, scoped to pk and prefix");
    assert_eq!(s.query("A", "").await.unwrap().len(), 4);
    assert!(s.query("C", "").await.unwrap().is_empty());
    assert_eq!(s.query_keys("A", "SESS#").await.unwrap(), ["SESS#1", "SESS#2"]);
    assert_eq!(s.query_keys("A", "").await.unwrap(), ["PROFILE", "SESS", "SESS#1", "SESS#2"]);
    assert!(s.query_keys("C", "").await.unwrap().is_empty());
}

async fn query_last(s: &dyn Store) {
    for sk in ["LOG#1", "LOG#3", "LOG#2", "LOG#4", "ROT"] {
        s.put(item(json!({"pk":"A","sk":sk})), PutMode::Overwrite).await.unwrap();
    }
    s.put(item(json!({"pk":"A","sk":"LOG#5","ttl":1})), PutMode::Overwrite).await.unwrap(); // expired
    let sks = |v: Vec<Item>| v.iter().map(|i| i["sk"].as_str().unwrap().to_owned()).collect::<Vec<_>>();
    assert_eq!(sks(s.query_last("A", "LOG#", None, 2).await.unwrap()), ["LOG#4", "LOG#3"], "last first, live only");
    assert_eq!(sks(s.query_last("A", "LOG#", None, 10).await.unwrap()), ["LOG#4", "LOG#3", "LOG#2", "LOG#1"]);
    assert!(s.query_last("A", "LOG#", None, 0).await.unwrap().is_empty());
    // the next page: strictly below the bound
    assert_eq!(sks(s.query_last("A", "LOG#", Some("LOG#3"), 10).await.unwrap()), ["LOG#2", "LOG#1"]);
    assert_eq!(sks(s.query_last("A", "LOG#", Some("LOG#3"), 1).await.unwrap()), ["LOG#2"]);
    assert_eq!(sks(s.query_last("A", "LOG#", Some("LOG#9"), 10).await.unwrap()), ["LOG#4", "LOG#3", "LOG#2", "LOG#1"], "past the newest: all");
    assert!(s.query_last("A", "LOG#", Some("LOG#1"), 10).await.unwrap().is_empty());
    assert!(s.query_last("A", "LOG#", Some("LOG"), 10).await.unwrap().is_empty(), "a bound before the prefix");
    assert_eq!(sks(s.query_last("A", "LOG#", Some("M"), 10).await.unwrap()).len(), 4, "a bound past the prefix");
}

async fn rejects_items_without_keys(s: &dyn Store) {
    assert!(s.put(item(json!({"pk":"p"})), PutMode::Overwrite).await.is_err());
    assert!(s.put(item(json!({"sk":"s"})), PutMode::Overwrite).await.is_err());
    assert!(s.put(item(json!({"pk":1,"sk":"s"})), PutMode::Overwrite).await.is_err());
}

fn failed<T: std::fmt::Debug>(r: Result<T, StoreError>) {
    assert!(matches!(r, Err(StoreError::ConditionFailed)), "{r:?}");
}

async fn put_when(s: &dyn Store) {
    failed(s.put_when(item(json!({"pk":"p","sk":"s","v":1})), &[Cond::Exists]).await);
    assert!(s.get("p", "s").await.unwrap().is_none());
    s.put_when(item(json!({"pk":"p","sk":"s","v":1,"rev":1})), &[Cond::Missing]).await.unwrap();
    failed(s.put_when(item(json!({"pk":"p","sk":"s","v":2})), &[Cond::Missing]).await);
    failed(s.put_when(item(json!({"pk":"p","sk":"s","v":2})), &[Cond::is("rev", 2)]).await);
    failed(s.put_when(item(json!({"pk":"p","sk":"s","v":2})), &[Cond::Is("rev".into(), Value::Null)]).await);
    assert_eq!(s.get("p", "s").await.unwrap().unwrap()["v"], 1, "a failed condition writes nothing");
    s.put_when(item(json!({"pk":"p","sk":"s","v":2,"rev":2})), &[Cond::Exists, Cond::is("rev", 1)]).await.unwrap();
    assert_eq!(s.get("p", "s").await.unwrap().unwrap(), item(json!({"pk":"p","sk":"s","v":2,"rev":2})));
    // an absent field "is" null; an expired item is missing, its fields absent
    s.put_when(item(json!({"pk":"p","sk":"s","v":3})), &[Cond::Is("other".into(), Value::Null)]).await.unwrap();
    s.put(item(json!({"pk":"p","sk":"x","rev":1,"ttl": now_secs() - 1})), PutMode::Overwrite).await.unwrap();
    failed(s.put_when(item(json!({"pk":"p","sk":"x"})), &[Cond::Exists]).await);
    failed(s.put_when(item(json!({"pk":"p","sk":"x"})), &[Cond::is("rev", 1)]).await);
    s.put_when(item(json!({"pk":"p","sk":"x","v":1})), &[Cond::Is("rev".into(), Value::Null)]).await.unwrap();
}

async fn update_fields(s: &dyn Store) {
    // a missing item is made, with its key
    let made = s.update("p", "s", Update::new().set("a", 1).set("b", "x")).await.unwrap();
    assert_eq!(made, item(json!({"pk":"p","sk":"s","a":1,"b":"x"})));
    // only the fields named change; the result is the item after
    let after = s.update("p", "s", Update::new().set("a", 2).remove("b").remove("never")).await.unwrap();
    assert_eq!(after, item(json!({"pk":"p","sk":"s","a":2})));
    assert_eq!(s.get("p", "s").await.unwrap().unwrap(), after);
    // nothing to change, a key field or a field named twice: refused
    assert!(s.update("p", "s", Update::new()).await.is_err());
    assert!(s.update("p", "s", Update::new().set("pk", "q")).await.is_err());
    assert!(s.update("p", "s", Update::new().set("a", 1).remove("a")).await.is_err());
    assert_eq!(s.get("p", "s").await.unwrap().unwrap(), after);
}

async fn update_add(s: &dyn Store) {
    assert_eq!(s.update("p", "s", Update::new().add("n", 1)).await.unwrap()["n"], 1, "from 0");
    assert_eq!(s.update("p", "s", Update::new().add("n", 4)).await.unwrap()["n"], 5);
    assert_eq!(s.update("p", "s", Update::new().add("n", -2).set("t", true)).await.unwrap()["n"], 3);
    s.update("p", "s", Update::new().set("word", "x")).await.unwrap();
    assert!(s.update("p", "s", Update::new().add("word", 1)).await.is_err(), "not a number");
}

async fn update_conditions(s: &dyn Store) {
    failed(s.update("p", "s", Update::new().set("a", 1).when(Cond::Exists)).await);
    assert!(s.get("p", "s").await.unwrap().is_none(), "a failed update makes nothing");
    s.update("p", "s", Update::new().set("a", 1).when(Cond::Missing)).await.unwrap();
    failed(s.update("p", "s", Update::new().set("a", 2).when(Cond::Missing)).await);
    failed(s.update("p", "s", Update::new().set("a", 2).when(Cond::is("a", 5))).await);
    s.update("p", "s", Update::new().set("a", 2).when(Cond::Exists).when(Cond::is("a", 1))).await.unwrap();
    // below: absent counts, equal doesn't
    for _ in 0..3 {
        s.update("p", "s", Update::new().add("n", 1).when(Cond::Below("n".into(), 3))).await.unwrap();
    }
    failed(s.update("p", "s", Update::new().add("n", 1).when(Cond::Below("n".into(), 3))).await);
    assert_eq!(s.get("p", "s").await.unwrap().unwrap()["n"], 3);
    // unchanged: what a read had, absent included
    let read = s.get("p", "s").await.unwrap();
    s.update("p", "s", Update::new().set("a", 3).when(Cond::unchanged("a", read.as_ref()))).await.unwrap();
    failed(s.update("p", "s", Update::new().set("a", 4).when(Cond::unchanged("a", read.as_ref()))).await);
    s.update("p", "s", Update::new().set("z", 1).when(Cond::unchanged("missing", read.as_ref()))).await.unwrap();
    // an expired item is missing: not there for `Exists`, started afresh otherwise
    s.put(item(json!({"pk":"p","sk":"x","old":1,"ttl": now_secs() - 1})), PutMode::Overwrite).await.unwrap();
    failed(s.update("p", "x", Update::new().set("a", 1).when(Cond::Exists)).await);
    s.update("p", "x", Update::new().set("a", 1).set("ttl", now_secs() + 60).when(Cond::Missing)).await.unwrap();
    assert_eq!(s.get("p", "x").await.unwrap().unwrap()["a"], 1);
}

/// An expired item not reaped yet (DynamoDB deletes lazily) is gone for an update too: a counter on it starts
/// again from 0 and its other fields are dropped (a lockout's old count mustn't carry over).
async fn update_over_expired(s: &dyn Store) {
    s.put(item(json!({"pk":"p","sk":"c","failedLogins":3,"lockedUntil":5,"ttl": now_secs() - 1})), PutMode::Overwrite).await.unwrap();
    let after = s.update("p", "c", Update::new().add("failedLogins", 1).set("ttl", now_secs() + 60)).await.unwrap();
    assert_eq!(after["failedLogins"], 1, "{after:?}");
    assert!(after.get("lockedUntil").is_none(), "{after:?}");
    assert_eq!(s.get("p", "c").await.unwrap().unwrap()["failedLogins"], 1);
    // conditions see it as missing, as before
    s.put(item(json!({"pk":"p","sk":"d","n":3,"ttl": now_secs() - 1})), PutMode::Overwrite).await.unwrap();
    let after = s.update("p", "d", Update::new().add("n", 1).when(Cond::Missing)).await.unwrap();
    assert_eq!(after["n"], 1);
    failed(s.update("p", "d", Update::new().add("n", 1).when(Cond::Missing)).await);
}

macro_rules! conformance {
    ($backend:ident, $make:expr) => {
        mod $backend {
            use super::*;
            conformance!(@case $make; put_get_overwrite, create_only, create_only_over_expired,
                ttl_hides_expired, delete, prefix_query, query_last, rejects_items_without_keys, put_when,
                update_fields, update_add, update_conditions, update_over_expired);
        }
    };
    (@case $make:expr; $($case:ident),*) => {
        $(
            #[tokio::test]
            async fn $case() {
                let store = $make;
                super::$case(&store).await;
            }
        )*
    };
}

conformance!(memory, MemoryStore::new());
conformance!(file, FileStore::open(temp_path()).await.unwrap());

/// A fresh table per case on DynamoDB Local (`DYNAMODB_ENDPOINT`), or `None`: skipped.
#[cfg(feature = "aws")]
async fn dynamo() -> Option<train_track_api::store::dynamo::DynamoStore> {
    use aws_sdk_dynamodb::types::{AttributeDefinition, BillingMode, KeySchemaElement, KeyType, ScalarAttributeType};
    let Ok(endpoint) = std::env::var("DYNAMODB_ENDPOINT") else {
        eprintln!("DYNAMODB_ENDPOINT not set: DynamoStore conformance skipped");
        return None;
    };
    let config = aws_config::defaults(aws_config::BehaviorVersion::latest())
        .endpoint_url(endpoint)
        .region(aws_config::Region::new("us-east-1"))
        .credentials_provider(aws_sdk_dynamodb::config::Credentials::new("local", "local", None, None, "test"))
        .load()
        .await;
    let client = aws_sdk_dynamodb::Client::new(&config);
    let table = format!("tt-{}", uuid::Uuid::new_v4().simple());
    let attr = |n: &str| AttributeDefinition::builder().attribute_name(n).attribute_type(ScalarAttributeType::S).build().unwrap();
    let key = |n: &str, t| KeySchemaElement::builder().attribute_name(n).key_type(t).build().unwrap();
    client
        .create_table()
        .table_name(&table)
        .attribute_definitions(attr("pk"))
        .attribute_definitions(attr("sk"))
        .key_schema(key("pk", KeyType::Hash))
        .key_schema(key("sk", KeyType::Range))
        .billing_mode(BillingMode::PayPerRequest)
        .send()
        .await
        .expect("create a table on DynamoDB Local");
    Some(train_track_api::store::dynamo::DynamoStore::new(client, table))
}

#[cfg(feature = "aws")]
mod dynamo {
    macro_rules! cases {
        ($($case:ident),*) => {
            $(
                #[tokio::test]
                async fn $case() {
                    if let Some(store) = super::dynamo().await {
                        super::$case(&store).await;
                    }
                }
            )*
        };
    }
    cases!(put_get_overwrite, create_only, create_only_over_expired, ttl_hides_expired, delete, prefix_query, query_last,
        rejects_items_without_keys, put_when, update_fields, update_add, update_conditions, update_over_expired);
}

#[tokio::test]
async fn file_store_persists_across_reopen() {
    let path = temp_path();
    {
        let s = FileStore::open(&path).await.unwrap();
        s.put(item(json!({"pk":"p","sk":"a","v":1})), PutMode::Overwrite).await.unwrap();
        s.put(item(json!({"pk":"p","sk":"b"})), PutMode::Overwrite).await.unwrap();
        s.delete("p", "b").await.unwrap();
    }
    let s = FileStore::open(&path).await.unwrap();
    assert_eq!(s.get("p", "a").await.unwrap().unwrap()["v"], 1);
    assert!(s.get("p", "b").await.unwrap().is_none());
    assert!(!path.with_extension("tmp").exists(), "atomic write leaves no temp file");
    let _ = std::fs::remove_dir_all(path.parent().unwrap());
}

#[tokio::test]
async fn file_store_rejects_corrupt_file() {
    let path = temp_path();
    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
    std::fs::write(&path, b"{ not json").unwrap();
    assert!(FileStore::open(&path).await.is_err());
    let _ = std::fs::remove_dir_all(path.parent().unwrap());
}
