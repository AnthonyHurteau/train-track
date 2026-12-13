//! Behaviour every `Store` backend must share. Each backend gets the full suite
//! through `conformance!`; add DynamoStore here once a local DynamoDB is available.

use serde_json::{json, Value};
use std::path::PathBuf;
use train_track_api::store::file::FileStore;
use train_track_api::store::memory::MemoryStore;
use train_track_api::store::{now_secs, Item, PutMode, Store, StoreError};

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
}

async fn query_last(s: &dyn Store) {
    for sk in ["LOG#1", "LOG#3", "LOG#2", "LOG#4", "ROT"] {
        s.put(item(json!({"pk":"A","sk":sk})), PutMode::Overwrite).await.unwrap();
    }
    s.put(item(json!({"pk":"A","sk":"LOG#5","ttl":1})), PutMode::Overwrite).await.unwrap(); // expired
    let sks = |v: Vec<Item>| v.iter().map(|i| i["sk"].as_str().unwrap().to_owned()).collect::<Vec<_>>();
    assert_eq!(sks(s.query_last("A", "LOG#", 2).await.unwrap()), ["LOG#4", "LOG#3"], "last first, live only");
    assert_eq!(sks(s.query_last("A", "LOG#", 10).await.unwrap()), ["LOG#4", "LOG#3", "LOG#2", "LOG#1"]);
    assert!(s.query_last("A", "LOG#", 0).await.unwrap().is_empty());
}

async fn rejects_items_without_keys(s: &dyn Store) {
    assert!(s.put(item(json!({"pk":"p"})), PutMode::Overwrite).await.is_err());
    assert!(s.put(item(json!({"sk":"s"})), PutMode::Overwrite).await.is_err());
    assert!(s.put(item(json!({"pk":1,"sk":"s"})), PutMode::Overwrite).await.is_err());
}

macro_rules! conformance {
    ($backend:ident, $make:expr) => {
        mod $backend {
            use super::*;
            conformance!(@case $make; put_get_overwrite, create_only, create_only_over_expired,
                ttl_hides_expired, delete, prefix_query, query_last, rejects_items_without_keys);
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
