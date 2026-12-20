//! DynamoDB-backed store (production).

use super::{is_expired, now_secs, Cond, Item, Store, StoreError, Update};
use anyhow::Context;
use async_trait::async_trait;
use aws_sdk_dynamodb::{error::SdkError, types::AttributeValue, Client};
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
        let not_expired = x.not_expired();
        let cond = match x.condition(&update.when)? {
            Some(c) => format!("{not_expired} AND ({c})"),
            None => not_expired,
        };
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

    async fn query(&self, pk: &str, sk_prefix: &str) -> Result<Vec<Item>, StoreError> {
        let now = now_secs();
        let mut items = Vec::new();
        let mut pages = self
            .client
            .query()
            .table_name(&self.table)
            .key_condition_expression("pk = :pk AND begins_with(sk, :sk)")
            .expression_attribute_values(":pk", AttributeValue::S(pk.into()))
            .expression_attribute_values(":sk", AttributeValue::S(sk_prefix.into()))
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
        let key = if bounded.is_some() { "pk = :pk AND sk BETWEEN :sk AND :below" } else { "pk = :pk AND begins_with(sk, :sk)" };
        while items.len() < limit {
            let mut q = self
                .client
                .query()
                .table_name(&self.table)
                .key_condition_expression(key)
                .expression_attribute_values(":pk", AttributeValue::S(pk.into()))
                .expression_attribute_values(":sk", AttributeValue::S(sk_prefix.into()));
            if let Some(b) = bounded {
                q = q.expression_attribute_values(":below", AttributeValue::S(b.into()));
            }
            let page = q
                .scan_index_forward(false)
                .limit(i32::try_from(limit - items.len()).unwrap_or(i32::MAX))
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
