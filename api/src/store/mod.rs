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

/// A condition on the stored item, checked in the same step as the write (`put_when`, `update`): a write
/// that fails one fails with `ConditionFailed` and changes nothing. An expired item counts as missing.
#[derive(Debug, Clone, PartialEq)]
pub enum Cond {
    /// A live item is there.
    Exists,
    /// No live item is there.
    Missing,
    /// `field` holds `value`; `Value::Null` means the field is absent (or the item is missing).
    Is(String, Value),
    /// `field` is a number below `n`; absent (or the item missing) counts as below.
    Below(String, i64),
}

impl Cond {
    pub fn is(field: &str, value: impl Into<Value>) -> Self {
        Cond::Is(field.to_owned(), value.into())
    }

    /// `field` still holds what `read` had (absent there: still absent): "unchanged since I read it".
    pub fn unchanged(field: &str, read: Option<&Item>) -> Self {
        Cond::Is(field.to_owned(), read.and_then(|i| i.get(field)).cloned().unwrap_or(Value::Null))
    }
}

/// An in-place change of one item (DynamoDB's UpdateItem): only the fields named are written, so a
/// concurrent change to the others is kept. A missing item is created (`pk`, `sk` and these fields),
/// unless a condition says otherwise.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Update {
    pub set: Item,
    pub remove: Vec<String>,
    /// Added to a number field in one step (absent: from 0): a counter parallel requests can't lose.
    pub add: Vec<(String, i64)>,
    pub when: Vec<Cond>,
}

impl Update {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn set(mut self, field: &str, value: impl Into<Value>) -> Self {
        self.set.insert(field.to_owned(), value.into());
        self
    }

    pub fn remove(mut self, field: &str) -> Self {
        self.remove.push(field.to_owned());
        self
    }

    pub fn add(mut self, field: &str, n: i64) -> Self {
        self.add.push((field.to_owned(), n));
        self
    }

    pub fn when(mut self, cond: Cond) -> Self {
        self.when.push(cond);
        self
    }

    /// Nothing, or a key field, to write: refused before any backend sees it.
    fn check(&self) -> Result<(), StoreError> {
        let fields = || self.set.keys().chain(&self.remove).chain(self.add.iter().map(|(f, _)| f));
        if fields().next().is_none() {
            return Err(StoreError::Other(anyhow::anyhow!("an update must change a field")));
        }
        if fields().any(|f| f == "pk" || f == "sk") {
            return Err(StoreError::Other(anyhow::anyhow!("an update can't change the key")));
        }
        let mut seen = std::collections::HashSet::new();
        if !fields().all(|f| seen.insert(f)) {
            return Err(StoreError::Other(anyhow::anyhow!("an update names a field twice")));
        }
        Ok(())
    }
}

#[async_trait]
pub trait Store: Send + Sync + 'static {
    async fn get(&self, pk: &str, sk: &str) -> Result<Option<Item>, StoreError>;
    /// Writes the whole item if every condition holds.
    async fn put_when(&self, item: Item, when: &[Cond]) -> Result<(), StoreError>;
    async fn put(&self, item: Item, mode: PutMode) -> Result<(), StoreError> {
        match mode {
            PutMode::Overwrite => self.put_when(item, &[]).await,
            PutMode::CreateOnly => self.put_when(item, &[Cond::Missing]).await,
        }
    }
    /// Changes the item in place (see `Update`); returns it as it is after.
    async fn update(&self, pk: &str, sk: &str, update: Update) -> Result<Item, StoreError>;
    async fn delete(&self, pk: &str, sk: &str) -> Result<(), StoreError>;
    /// Deletes every `sks` under `pk` (missing ones are fine), not atomically: an error can leave some.
    /// DynamoDB: batches of 25.
    async fn delete_all(&self, pk: &str, sks: &[String]) -> Result<(), StoreError> {
        for sk in sks {
            self.delete(pk, sk).await?;
        }
        Ok(())
    }
    /// All items under `pk` whose `sk` starts with `sk_prefix`, sorted by `sk`.
    async fn query(&self, pk: &str, sk_prefix: &str) -> Result<Vec<Item>, StoreError>;
    /// The `sk` of every item of `query`, sorted: for deletes. DynamoDB sends only the keys (it still bills
    /// the read by whole items), so a long history is never all in memory.
    async fn query_keys(&self, pk: &str, sk_prefix: &str) -> Result<Vec<String>, StoreError> {
        let items = self.query(pk, sk_prefix).await?;
        Ok(items.iter().filter_map(|i| i.get("sk").and_then(Value::as_str)).map(str::to_owned).collect())
    }
    /// The last `limit` items of `query` whose `sk` is below `below` (none: all), last first: reads only
    /// those (DynamoDB: a backward query with a limit), so a long history costs the same as a short one.
    async fn query_last(&self, pk: &str, sk_prefix: &str, below: Option<&str>, limit: usize) -> Result<Vec<Item>, StoreError> {
        let mut items = self.query(pk, sk_prefix).await?;
        if let Some(b) = below {
            items.retain(|i| i.get("sk").and_then(|v| v.as_str()).is_some_and(|sk| sk < b));
        }
        items.reverse();
        items.truncate(limit);
        Ok(items)
    }
}

/// For the in-process stores: whether `when` holds over `live` (the stored item, if not expired).
pub(crate) fn holds(live: Option<&Item>, when: &[Cond]) -> bool {
    let field = |f: &str| live.and_then(|i| i.get(f));
    when.iter().all(|c| match c {
        Cond::Exists => live.is_some(),
        Cond::Missing => live.is_none(),
        Cond::Is(f, Value::Null) => field(f).is_none_or(Value::is_null),
        Cond::Is(f, v) => field(f) == Some(v),
        Cond::Below(f, n) => match field(f) {
            None => true,
            Some(v) => v.as_f64().is_some_and(|x| x < *n as f64),
        },
    })
}

/// For the in-process stores: `update` applied to `live` (the stored item, if not expired).
pub(crate) fn apply(pk: &str, sk: &str, live: Option<&Item>, update: Update) -> Result<Item, StoreError> {
    update.check()?;
    if !holds(live, &update.when) {
        return Err(StoreError::ConditionFailed);
    }
    let mut item = live.cloned().unwrap_or_else(|| {
        let mut i = Item::new();
        i.insert("pk".into(), pk.into());
        i.insert("sk".into(), sk.into());
        i
    });
    for (f, v) in update.set {
        item.insert(f, v);
    }
    for f in &update.remove {
        item.remove(f);
    }
    for (f, n) in update.add {
        let sum = match item.get(&f) {
            None => n,
            Some(v) => v
                .as_i64()
                .and_then(|x| x.checked_add(n))
                .ok_or_else(|| StoreError::Other(anyhow::anyhow!("{f} is not an integer")))?,
        };
        item.insert(f, sum.into());
    }
    Ok(item)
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
