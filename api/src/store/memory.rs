//! In-memory store for tests: same semantics as FileStore, no disk.

use super::{apply, holds, is_expired, now_secs, Cond, Item, Store, StoreError, Update};
use async_trait::async_trait;
use serde_json::Value;
use std::collections::BTreeMap;
use tokio::sync::Mutex;

type Key = (String, String);

#[derive(Default)]
pub struct MemoryStore {
    data: Mutex<BTreeMap<Key, Item>>,
}

impl MemoryStore {
    pub fn new() -> Self {
        Self::default()
    }
}

fn key_of(item: &Item) -> Result<Key, StoreError> {
    let field = |name: &str| {
        item.get(name)
            .and_then(Value::as_str)
            .map(str::to_owned)
            .ok_or_else(|| StoreError::Other(anyhow::anyhow!("item missing {name}")))
    };
    Ok((field("pk")?, field("sk")?))
}

#[async_trait]
impl Store for MemoryStore {
    async fn get(&self, pk: &str, sk: &str) -> Result<Option<Item>, StoreError> {
        let data = self.data.lock().await;
        Ok(data.get(&(pk.to_owned(), sk.to_owned())).filter(|i| !is_expired(i, now_secs())).cloned())
    }

    async fn put_when(&self, item: Item, when: &[Cond]) -> Result<(), StoreError> {
        let key = key_of(&item)?;
        let mut data = self.data.lock().await;
        if !holds(data.get(&key).filter(|i| !is_expired(i, now_secs())), when) {
            return Err(StoreError::ConditionFailed);
        }
        data.insert(key, item);
        Ok(())
    }

    async fn update(&self, pk: &str, sk: &str, update: Update) -> Result<Item, StoreError> {
        let key = (pk.to_owned(), sk.to_owned());
        let mut data = self.data.lock().await;
        let item = apply(pk, sk, data.get(&key).filter(|i| !is_expired(i, now_secs())), update)?;
        data.insert(key, item.clone());
        Ok(item)
    }

    async fn delete(&self, pk: &str, sk: &str) -> Result<(), StoreError> {
        self.data.lock().await.remove(&(pk.to_owned(), sk.to_owned()));
        Ok(())
    }

    async fn query(&self, pk: &str, sk_prefix: &str) -> Result<Vec<Item>, StoreError> {
        let data = self.data.lock().await;
        let now = now_secs();
        Ok(data
            .range((pk.to_owned(), sk_prefix.to_owned())..)
            .take_while(|((p, s), _)| p == pk && s.starts_with(sk_prefix))
            .filter(|(_, i)| !is_expired(i, now))
            .map(|(_, i)| i.clone())
            .collect())
    }
}
