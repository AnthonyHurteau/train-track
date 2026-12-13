//! Storage abstraction over a single-table key/value model (pk + sk).
//!
//! Items are JSON objects that always carry string `pk` and `sk` fields.
//! An optional numeric `ttl` (epoch seconds) marks an item as expired; every
//! backend treats expired items as absent, matching DynamoDB TTL semantics
//! (DynamoDB deletes lazily, so we filter on read too).

pub mod file;
pub mod memory;
#[cfg(feature = "aws")]
pub mod dynamo;

use async_trait::async_trait;
use serde_json::Value;

pub type Item = serde_json::Map<String, Value>;

#[derive(Debug, thiserror::Error)]
pub enum StoreError {
    #[error("condition failed")]
    ConditionFailed,
    #[error(transparent)]
    Other(#[from] anyhow::Error),
}

/// Write condition for `put`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PutMode {
    /// Unconditional write.
    Overwrite,
    /// Fail with `ConditionFailed` if the item already exists.
    CreateOnly,
}

#[async_trait]
pub trait Store: Send + Sync + 'static {
    async fn get(&self, pk: &str, sk: &str) -> Result<Option<Item>, StoreError>;
    async fn put(&self, item: Item, mode: PutMode) -> Result<(), StoreError>;
    async fn delete(&self, pk: &str, sk: &str) -> Result<(), StoreError>;
    /// All items under `pk` whose `sk` starts with `sk_prefix`, sorted by `sk`.
    async fn query(&self, pk: &str, sk_prefix: &str) -> Result<Vec<Item>, StoreError>;
    /// The last `limit` items of `query`, last first: reads only those (DynamoDB: a backward query with
    /// a limit), so a long history costs the same as a short one.
    async fn query_last(&self, pk: &str, sk_prefix: &str, limit: usize) -> Result<Vec<Item>, StoreError> {
        let mut items = self.query(pk, sk_prefix).await?;
        items.reverse();
        items.truncate(limit);
        Ok(items)
    }
}

pub fn now_secs() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

pub(crate) fn is_expired(item: &Item, now: i64) -> bool {
    item.get("ttl").and_then(Value::as_i64).is_some_and(|t| t <= now)
}
