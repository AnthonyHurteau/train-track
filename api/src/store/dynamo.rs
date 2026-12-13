//! DynamoDB-backed store (production).

use super::{is_expired, now_secs, Item, PutMode, Store, StoreError};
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
}

fn to_attrs(item: Item) -> anyhow::Result<HashMap<String, AttributeValue>> {
    serde_dynamo::to_item(serde_json::Value::Object(item)).context("serialize item")
}

fn from_attrs(attrs: HashMap<String, AttributeValue>) -> anyhow::Result<Item> {
    serde_dynamo::from_item(attrs).context("deserialize item")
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

    async fn put(&self, item: Item, mode: PutMode) -> Result<(), StoreError> {
        let mut req = self.client.put_item().table_name(&self.table).set_item(Some(to_attrs(item)?));
        if mode == PutMode::CreateOnly {
            // Allow overwriting an item whose TTL has passed but which DynamoDB has not reaped yet.
            req = req
                .condition_expression("attribute_not_exists(pk) OR (attribute_exists(#ttl) AND #ttl <= :now)")
                .expression_attribute_names("#ttl", "ttl")
                .expression_attribute_values(":now", AttributeValue::N(now_secs().to_string()));
        }
        match req.send().await {
            Ok(_) => Ok(()),
            Err(SdkError::ServiceError(e)) if e.err().is_conditional_check_failed_exception() => {
                Err(StoreError::ConditionFailed)
            }
            Err(e) => Err(anyhow::Error::new(e).context("dynamodb put_item").into()),
        }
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

    async fn query_last(&self, pk: &str, sk_prefix: &str, limit: usize) -> Result<Vec<Item>, StoreError> {
        let now = now_secs();
        let mut items = Vec::new();
        let mut start: Option<HashMap<String, AttributeValue>> = None;
        // page by page, backwards, until `limit` live items (expired ones not yet swept by TTL are skipped)
        while items.len() < limit {
            let page = self
                .client
                .query()
                .table_name(&self.table)
                .key_condition_expression("pk = :pk AND begins_with(sk, :sk)")
                .expression_attribute_values(":pk", AttributeValue::S(pk.into()))
                .expression_attribute_values(":sk", AttributeValue::S(sk_prefix.into()))
                .scan_index_forward(false)
                .limit(i32::try_from(limit - items.len()).unwrap_or(i32::MAX))
                .set_exclusive_start_key(start.take())
                .consistent_read(true)
                .send()
                .await
                .context("dynamodb query")?;
            for attrs in page.items.unwrap_or_default() {
                let item = from_attrs(attrs)?;
                if !is_expired(&item, now) {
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
