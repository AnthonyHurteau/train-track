//! DynamoDB-backed store (production).

use super::{is_expired, now_secs, Cond, Item, Store, StoreError, Update};
use anyhow::Context;
use async_trait::async_trait;
use aws_sdk_dynamodb::types::{AttributeValue, DeleteRequest, WriteRequest};
use aws_sdk_dynamodb::{error::SdkError, Client};
use std::collections::HashMap;

pub struct DynamoStore {
    client: Client,
    table: String,
}

impl DynamoStore {
    pub fn new(client: Client, table: String) -> Self {
        Self { client, table }
    }

    /// `update`, refused (`ConditionFailed`) when the stored item is expired, as well as when a condition fails.
    async fn update_live(&self, pk: &str, sk: &str, update: &Update) -> Result<Item, StoreError> {
        let mut x = Expr::default();
        let mut set = Vec::new();
        for (f, v) in &update.set {
            set.push(format!("{} = {}", x.name(f), x.json(v)?));
        }
        let remove: Vec<String> = update.remove.iter().map(|f| x.name(f)).collect();
        let mut add = Vec::new();
        for (f, n) in &update.add {
            add.push(format!("{} {}", x.name(f), x.value(AttributeValue::N(n.to_string()))));
        }
        let mut expr = Vec::new();
        for (word, parts) in [("SET", set), ("REMOVE", remove), ("ADD", add)] {
            if !parts.is_empty() {
                expr.push(format!("{word} {}", parts.join(", ")));
            }
        }
        let cond = x.update_condition(&update.when)?;
        let req = self
            .client
            .update_item()
            .table_name(&self.table)
            .key("pk", AttributeValue::S(pk.into()))
            .key("sk", AttributeValue::S(sk.into()))
            .update_expression(expr.join(" "))
            .condition_expression(cond)
            .set_expression_attribute_names(x.names())
            .set_expression_attribute_values(x.values())
            .return_values(aws_sdk_dynamodb::types::ReturnValue::AllNew);
        match req.send().await {
            Ok(out) => Ok(from_attrs(out.attributes.unwrap_or_default())?),
            Err(e) if condition_failed(&e) => Err(StoreError::ConditionFailed),
            Err(e) => Err(anyhow::Error::new(e).context("dynamodb update_item").into()),
        }
    }

    /// Deletes the item if it is there but expired (not reaped yet). True if it did.
    async fn delete_expired(&self, pk: &str, sk: &str) -> Result<bool, StoreError> {
        let mut x = Expr::default();
        let expired = x.expired();
        let req = self
            .client
            .delete_item()
            .table_name(&self.table)
            .key("pk", AttributeValue::S(pk.into()))
            .key("sk", AttributeValue::S(sk.into()))
            .condition_expression(format!("attribute_exists(pk) AND {expired}"))
            .set_expression_attribute_names(x.names())
            .set_expression_attribute_values(x.values());
        match req.send().await {
            Ok(_) => Ok(true),
            Err(e) if condition_failed(&e) => Ok(false),
            Err(e) => Err(anyhow::Error::new(e).context("dynamodb delete_item").into()),
        }
    }
}

fn to_attrs(item: Item) -> anyhow::Result<HashMap<String, AttributeValue>> {
    serde_dynamo::to_item(serde_json::Value::Object(item)).context("serialize item")
}

fn from_attrs(attrs: HashMap<String, AttributeValue>) -> anyhow::Result<Item> {
    serde_dynamo::from_item(attrs).context("deserialize item")
}

/// Placeholders for one request's expressions (`#n0`, `:v0`, …), so any field name or value is safe.
#[derive(Default)]
struct Expr {
    names: HashMap<String, String>,
    values: HashMap<String, AttributeValue>,
}

impl Expr {
    fn name(&mut self, field: &str) -> String {
        if let Some((k, _)) = self.names.iter().find(|(_, v)| v.as_str() == field) {
            return k.clone();
        }
        let k = format!("#n{}", self.names.len());
        self.names.insert(k.clone(), field.to_owned());
        k
    }

    fn value(&mut self, v: AttributeValue) -> String {
        let k = format!(":v{}", self.values.len());
        self.values.insert(k.clone(), v);
        k
    }

    fn json(&mut self, v: &serde_json::Value) -> anyhow::Result<String> {
        Ok(self.value(serde_dynamo::to_attribute_value(v).context("serialize value")?))
    }

    /// The stored item's TTL has passed (DynamoDB has not reaped it yet).
    fn expired(&mut self) -> String {
        let ttl = self.name("ttl");
        let now = match self.values.iter().find(|(k, _)| k.as_str() == ":now") {
            Some((k, _)) => k.clone(),
            None => {
                self.values.insert(":now".into(), AttributeValue::N(now_secs().to_string()));
                ":now".into()
            }
        };
        format!("(attribute_exists({ttl}) AND {ttl} <= {now})")
    }

    /// No item, or a live one.
    fn not_expired(&mut self) -> String {
        format!("(NOT {})", self.expired())
    }

    /// An update's condition: the item is live (or missing) and `when` holds.
    fn update_condition(&mut self, when: &[Cond]) -> anyhow::Result<String> {
        let not_expired = self.not_expired();
        Ok(match self.condition(when)? {
            // each part is parenthesized already: DynamoDB refuses `((…))` as redundant parentheses
            Some(c) => format!("{not_expired} AND {c}"),
            None => not_expired,
        })
    }

    /// `when` as a condition expression. An item whose TTL has passed but which DynamoDB has not reaped
    /// yet counts as missing, as in the other stores.
    fn condition(&mut self, when: &[Cond]) -> anyhow::Result<Option<String>> {
        if when.is_empty() {
            return Ok(None);
        }
        let expired = self.expired();
        let live = format!("(attribute_exists(pk) AND NOT {expired})");
        let mut parts = Vec::new();
        for c in when {
            parts.push(match c {
                Cond::Exists => live.clone(),
                Cond::Missing => format!("(attribute_not_exists(pk) OR {expired})"),
                Cond::Is(f, serde_json::Value::Null) => {
                    let f = self.name(f);
                    format!("(attribute_not_exists({f}) OR attribute_type({f}, :null) OR {expired})")
                }
                Cond::Is(f, v) => {
                    let (f, v) = (self.name(f), self.json(v)?);
                    format!("({f} = {v} AND {live})")
                }
                Cond::Below(f, n) => {
                    let (f, n) = (self.name(f), self.value(AttributeValue::N(n.to_string())));
                    format!("(attribute_not_exists({f}) OR {f} < {n} OR {expired})")
                }
            });
        }
        if when.iter().any(|c| matches!(c, Cond::Is(_, serde_json::Value::Null))) {
            self.values.insert(":null".into(), AttributeValue::S("NULL".into()));
        }
        Ok(Some(parts.join(" AND ")))
    }

    fn names(&self) -> Option<HashMap<String, String>> {
        (!self.names.is_empty()).then(|| self.names.clone())
    }

    fn values(&self) -> Option<HashMap<String, AttributeValue>> {
        (!self.values.is_empty()).then(|| self.values.clone())
    }
}

fn condition_failed<E>(e: &SdkError<E>) -> bool
where
    E: aws_sdk_dynamodb::error::ProvideErrorMetadata,
{
    matches!(e, SdkError::ServiceError(s) if s.err().code() == Some("ConditionalCheckFailedException"))
}

/// The key condition of a query under `pk` for an `sk` prefix (`:sk`), below `:below` when `bounded`.
/// DynamoDB refuses an empty key value: an empty prefix (everything under `pk`) leaves `:sk` out.
fn key_condition(sk_prefix: &str, bounded: bool) -> &'static str {
    match (sk_prefix.is_empty(), bounded) {
        (true, false) => "pk = :pk",
        (true, true) => "pk = :pk AND sk < :below",
        (false, false) => "pk = :pk AND begins_with(sk, :sk)",
        (false, true) => "pk = :pk AND sk BETWEEN :sk AND :below",
    }
}

/// `:pk`, and `:sk` when the prefix isn't empty (see `key_condition`).
fn prefix_values(pk: &str, sk_prefix: &str) -> HashMap<String, AttributeValue> {
    let mut v = HashMap::from([(":pk".to_owned(), AttributeValue::S(pk.into()))]);
    if !sk_prefix.is_empty() {
        v.insert(":sk".into(), AttributeValue::S(sk_prefix.into()));
    }
    v
}

#[async_trait]
impl Store for DynamoStore {
    async fn get(&self, pk: &str, sk: &str) -> Result<Option<Item>, StoreError> {
        let out = self
            .client
            .get_item()
            .table_name(&self.table)
            .key("pk", AttributeValue::S(pk.into()))
            .key("sk", AttributeValue::S(sk.into()))
            .consistent_read(true)
            .send()
            .await
            .context("dynamodb get_item")?;
        match out.item {
            Some(attrs) => {
                let item = from_attrs(attrs)?;
                Ok((!is_expired(&item, now_secs())).then_some(item))
            }
            None => Ok(None),
        }
    }

    async fn put_when(&self, item: Item, when: &[Cond]) -> Result<(), StoreError> {
        let mut x = Expr::default();
        let cond = x.condition(when)?;
        let req = self
            .client
            .put_item()
            .table_name(&self.table)
            .set_item(Some(to_attrs(item)?))
            .set_condition_expression(cond)
            .set_expression_attribute_names(x.names())
            .set_expression_attribute_values(x.values());
        match req.send().await {
            Ok(_) => Ok(()),
            Err(e) if condition_failed(&e) => Err(StoreError::ConditionFailed),
            Err(e) => Err(anyhow::Error::new(e).context("dynamodb put_item").into()),
        }
    }

    /// An expired item not reaped yet counts as missing, as in the other stores: the update is made only
    /// over a live item (or none); over an expired one, that item is deleted first and the update tried again
    /// (so a counter on it starts from 0 and its other fields don't carry over).
    async fn update(&self, pk: &str, sk: &str, update: Update) -> Result<Item, StoreError> {
        update.check()?;
        for _ in 0..4 {
            match self.update_live(pk, sk, &update).await {
                Err(StoreError::ConditionFailed) if self.delete_expired(pk, sk).await? => continue,
                other => return other,
            }
        }
        Err(StoreError::Other(anyhow::anyhow!("dynamodb update: the item kept expiring")))
    }

    async fn delete(&self, pk: &str, sk: &str) -> Result<(), StoreError> {
        self.client
            .delete_item()
            .table_name(&self.table)
            .key("pk", AttributeValue::S(pk.into()))
            .key("sk", AttributeValue::S(sk.into()))
            .send()
            .await
            .context("dynamodb delete_item")?;
        Ok(())
    }

    async fn delete_all(&self, pk: &str, sks: &[String]) -> Result<(), StoreError> {
        for chunk in sks.chunks(25) {
            let mut requests: Vec<WriteRequest> = chunk
                .iter()
                .map(|sk| {
                    let del = DeleteRequest::builder()
                        .key("pk", AttributeValue::S(pk.into()))
                        .key("sk", AttributeValue::S(sk.clone()))
                        .build()
                        .context("dynamodb delete request")?;
                    Ok(WriteRequest::builder().delete_request(del).build())
                })
                .collect::<Result<_, StoreError>>()?;
            // what DynamoDB leaves unprocessed (throttling) is sent again, a few times, with a growing pause
            for attempt in 0.. {
                let out = self
                    .client
                    .batch_write_item()
                    .request_items(&self.table, requests)
                    .send()
                    .await
                    .context("dynamodb batch_write_item")?;
                requests = out.unprocessed_items.and_then(|mut m| m.remove(&self.table)).unwrap_or_default();
                if requests.is_empty() {
                    break;
                }
                if attempt == 5 {
                    return Err(anyhow::anyhow!("dynamodb batch_write_item: {} deletes left unprocessed", requests.len()).into());
                }
                tokio::time::sleep(std::time::Duration::from_millis(50 << attempt)).await;
            }
        }
        Ok(())
    }

    async fn query(&self, pk: &str, sk_prefix: &str) -> Result<Vec<Item>, StoreError> {
        let now = now_secs();
        let mut items = Vec::new();
        let mut pages = self
            .client
            .query()
            .table_name(&self.table)
            .key_condition_expression(key_condition(sk_prefix, false))
            .set_expression_attribute_values(Some(prefix_values(pk, sk_prefix)))
            .consistent_read(true)
            .into_paginator()
            .items()
            .send();
        while let Some(attrs) = pages.next().await {
            let item = from_attrs(attrs.context("dynamodb query")?)?;
            if !is_expired(&item, now) {
                items.push(item);
            }
        }
        Ok(items)
    }

    async fn query_keys(&self, pk: &str, sk_prefix: &str) -> Result<Vec<String>, StoreError> {
        let now = now_secs();
        let mut keys = Vec::new();
        let mut pages = self
            .client
            .query()
            .table_name(&self.table)
            .key_condition_expression(key_condition(sk_prefix, false))
            .set_expression_attribute_values(Some(prefix_values(pk, sk_prefix)))
            .projection_expression("sk, #ttl")
            .expression_attribute_names("#ttl", "ttl")
            .consistent_read(true)
            .into_paginator()
            .items()
            .send();
        while let Some(attrs) = pages.next().await {
            let item = from_attrs(attrs.context("dynamodb query")?)?;
            if !is_expired(&item, now) {
                keys.extend(item.get("sk").and_then(|v| v.as_str()).map(str::to_owned));
            }
        }
        Ok(keys)
    }

    async fn query_last(&self, pk: &str, sk_prefix: &str, below: Option<&str>, limit: usize) -> Result<Vec<Item>, StoreError> {
        let now = now_secs();
        let mut items = Vec::new();
        let mut start: Option<HashMap<String, AttributeValue>> = None;
        // page by page, backwards, until `limit` live items (expired ones not yet swept by TTL are skipped).
        // Below a bound under the prefix: `begins_with` can't go with `<`, so BETWEEN the prefix and the bound,
        // the bound itself dropped. A bound past the whole prefix leaves it all; one before it, nothing.
        if below.is_some_and(|b| b <= sk_prefix) {
            return Ok(Vec::new());
        }
        let bounded = below.filter(|b| b.starts_with(sk_prefix));
        let key = key_condition(sk_prefix, bounded.is_some());
        // BETWEEN takes the bound in: one more on the first page, or a second query makes up for it every time
        let mut extra = usize::from(bounded.is_some());
        while items.len() < limit {
            let mut values = prefix_values(pk, sk_prefix);
            if let Some(b) = bounded {
                values.insert(":below".into(), AttributeValue::S(b.into()));
            }
            let q = self.client.query().table_name(&self.table).key_condition_expression(key).set_expression_attribute_values(Some(values));
            let page = q
                .scan_index_forward(false)
                .limit(i32::try_from(limit - items.len() + std::mem::take(&mut extra)).unwrap_or(i32::MAX))
                .set_exclusive_start_key(start.take())
                .consistent_read(true)
                .send()
                .await
                .context("dynamodb query")?;
            for attrs in page.items.unwrap_or_default() {
                let item = from_attrs(attrs)?;
                let at_bound = bounded.is_some_and(|b| item.get("sk").and_then(|v| v.as_str()) == Some(b));
                if !at_bound && !is_expired(&item, now) {
                    items.push(item);
                }
            }
            match page.last_evaluated_key {
                Some(k) if !k.is_empty() => start = Some(k),
                _ => break,
            }
        }
        items.truncate(limit);
        Ok(items)
    }
}

#[cfg(test)]
mod key_tests {
    use super::*;

    #[test]
    fn an_empty_prefix_sends_no_empty_key_value() {
        assert_eq!(key_condition("", false), "pk = :pk");
        assert_eq!(key_condition("", true), "pk = :pk AND sk < :below");
        assert!(!prefix_values("USER#sam", "").contains_key(":sk"));
        assert_eq!(key_condition("LOG#", false), "pk = :pk AND begins_with(sk, :sk)");
        assert_eq!(key_condition("LOG#", true), "pk = :pk AND sk BETWEEN :sk AND :below");
        assert!(matches!(prefix_values("USER#sam", "LOG#").get(":sk"), Some(AttributeValue::S(s)) if s == "LOG#"));
    }

    /// DynamoDB refuses doubled parentheses ("redundant parentheses"), DynamoDB Local too.
    #[test]
    fn conditions_have_no_redundant_parentheses() {
        let conds = [
            Cond::Exists,
            Cond::Missing,
            Cond::Is("a".into(), serde_json::Value::Null),
            Cond::Is("a".into(), serde_json::json!(1)),
            Cond::Below("n".into(), 5),
        ];
        let mut cases: Vec<Vec<Cond>> = vec![vec![]];
        cases.extend(conds.iter().map(|c| vec![c.clone()]));
        cases.push(conds.to_vec());
        for when in cases {
            let update = Expr::default().update_condition(&when).unwrap();
            assert!(!update.contains("(("), "update {when:?}: {update}");
            if let Some(put) = Expr::default().condition(&when).unwrap() {
                assert!(!put.contains("(("), "put {when:?}: {put}");
            }
        }
    }
}
