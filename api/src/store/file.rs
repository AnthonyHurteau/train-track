//! Local development store: an in-memory BTreeMap persisted to a JSON file.

use super::{apply, holds, is_expired, now_secs, Cond, Item, Store, StoreError, Update};
use async_trait::async_trait;
use serde_json::Value;
use std::collections::BTreeMap;
use std::path::PathBuf;
use tokio::sync::Mutex;

type Key = (String, String);

pub struct FileStore {
    path: PathBuf,
    data: Mutex<BTreeMap<Key, Item>>,
}

impl FileStore {
    pub async fn open(path: impl Into<PathBuf>) -> anyhow::Result<Self> {
        let path = path.into();
        let mut data = BTreeMap::new();
        if let Ok(bytes) = tokio::fs::read(&path).await {
            let items: Vec<Item> = serde_json::from_slice(&bytes)?;
            for item in items {
                data.insert(key_of(&item)?, item);
            }
        }
        Ok(Self { path, data: Mutex::new(data) })
    }

    async fn flush(&self, data: &BTreeMap<Key, Item>) -> anyhow::Result<()> {
        if let Some(dir) = self.path.parent() {
            tokio::fs::create_dir_all(dir).await?;
        }
        let items: Vec<&Item> = data.values().collect();
        let tmp = self.path.with_extension("tmp");
        tokio::fs::write(&tmp, serde_json::to_vec_pretty(&items)?).await?;
        tokio::fs::rename(&tmp, &self.path).await?;
        Ok(())
    }
}

fn key_of(item: &Item) -> anyhow::Result<Key> {
    let pk = item.get("pk").and_then(Value::as_str).ok_or_else(|| anyhow::anyhow!("item missing pk"))?;
    let sk = item.get("sk").and_then(Value::as_str).ok_or_else(|| anyhow::anyhow!("item missing sk"))?;
    Ok((pk.to_owned(), sk.to_owned()))
}

#[async_trait]
impl Store for FileStore {
    async fn get(&self, pk: &str, sk: &str) -> Result<Option<Item>, StoreError> {
        let data = self.data.lock().await;
        Ok(data
            .get(&(pk.to_owned(), sk.to_owned()))
            .filter(|i| !is_expired(i, now_secs()))
            .cloned())
    }

    async fn put_when(&self, item: Item, when: &[Cond]) -> Result<(), StoreError> {
        let key = key_of(&item)?;
        let mut data = self.data.lock().await;
        if !holds(data.get(&key).filter(|i| !is_expired(i, now_secs())), when) {
            return Err(StoreError::ConditionFailed);
        }
        data.insert(key, item);
        self.flush(&data).await?;
        Ok(())
    }

    async fn update(&self, pk: &str, sk: &str, update: Update) -> Result<Item, StoreError> {
        let key = (pk.to_owned(), sk.to_owned());
        let mut data = self.data.lock().await;
        let item = apply(pk, sk, data.get(&key).filter(|i| !is_expired(i, now_secs())), update)?;
        data.insert(key, item.clone());
        self.flush(&data).await?;
        Ok(item)
    }

    async fn delete(&self, pk: &str, sk: &str) -> Result<(), StoreError> {
        let mut data = self.data.lock().await;
        if data.remove(&(pk.to_owned(), sk.to_owned())).is_some() {
            self.flush(&data).await?;
        }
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
