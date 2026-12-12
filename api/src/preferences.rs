//! Per-user look preferences (`PREFS`): theme mode and accent palette, so they follow the user across devices.

use crate::auth::user_pk;
use crate::library::to_item;
use crate::store::{PutMode, Store, StoreError};
use serde::{Deserialize, Serialize};
use serde_json::Value;

const PREFS_SK: &str = "PREFS";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ThemeMode {
    Light,
    Dark,
    System,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Accent {
    Ember,
    Ocean,
    Jade,
    Iris,
    Berry,
}

/// What the account has saved. A field not set (or unreadable, e.g. a palette since removed) is `None`.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct Preferences {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub theme: Option<ThemeMode>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub accent: Option<Accent>,
}

impl Preferences {
    /// A PUT sets the whole look: both fields.
    pub fn validate(&self) -> Result<(), String> {
        if self.theme.is_none() || self.accent.is_none() {
            return Err("theme and accent are both required".into());
        }
        Ok(())
    }

    /// Lenient read of a stored item: each field on its own, anything unknown reads as not set.
    fn from_stored(item: &serde_json::Map<String, Value>) -> Self {
        fn field<T: serde::de::DeserializeOwned>(v: Option<&Value>) -> Option<T> {
            v.and_then(|v| serde_json::from_value(v.clone()).ok())
        }
        Self { theme: field(item.get("theme")), accent: field(item.get("accent")) }
    }
}

pub struct Prefs<'a> {
    store: &'a dyn Store,
    pk: String,
}

impl<'a> Prefs<'a> {
    pub fn new(store: &'a dyn Store, username: &str) -> Self {
        Self { store, pk: user_pk(username) }
    }

    pub async fn get(&self) -> Result<Preferences, StoreError> {
        Ok(self.store.get(&self.pk, PREFS_SK).await?.map(|i| Preferences::from_stored(&i)).unwrap_or_default())
    }

    pub async fn put(&self, p: &Preferences) -> Result<(), StoreError> {
        self.store.put(to_item(&self.pk, PREFS_SK, p)?, PutMode::Overwrite).await
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::store::memory::MemoryStore;
    use serde_json::json;

    #[test]
    fn parses_and_validates() {
        let p: Preferences = serde_json::from_value(json!({"theme": "dark", "accent": "jade"})).unwrap();
        assert_eq!(p, Preferences { theme: Some(ThemeMode::Dark), accent: Some(Accent::Jade) });
        p.validate().unwrap();
        assert_eq!(serde_json::to_value(&p).unwrap(), json!({"theme": "dark", "accent": "jade"}));

        for bad in [json!({"theme": "sepia", "accent": "jade"}), json!({"theme": "dark", "accent": "neon"}),
            json!({"theme": "dark", "accent": "jade", "font": "big"}), json!({"theme": "Dark", "accent": "jade"})] {
            assert!(serde_json::from_value::<Preferences>(bad.clone()).is_err(), "{bad}");
        }
        for partial in [json!({}), json!({"theme": "light"}), json!({"accent": "iris"})] {
            assert!(serde_json::from_value::<Preferences>(partial).unwrap().validate().is_err());
        }
    }

    #[tokio::test]
    async fn missing_or_unknown_reads_as_not_set() {
        let store = MemoryStore::new();
        let prefs = Prefs::new(&store, "admin");
        assert_eq!(prefs.get().await.unwrap(), Preferences::default());
        assert_eq!(serde_json::to_value(Preferences::default()).unwrap(), json!({}));

        let Value::Object(junk) = json!({"pk": user_pk("admin"), "sk": PREFS_SK, "theme": "sepia", "accent": "ocean", "extra": 1})
        else { unreachable!() };
        store.put(junk, PutMode::Overwrite).await.unwrap();
        assert_eq!(prefs.get().await.unwrap(), Preferences { theme: None, accent: Some(Accent::Ocean) });

        let p = Preferences { theme: Some(ThemeMode::System), accent: Some(Accent::Berry) };
        prefs.put(&p).await.unwrap();
        assert_eq!(prefs.get().await.unwrap(), p);
        // per user
        assert_eq!(Prefs::new(&store, "someone").get().await.unwrap(), Preferences::default());
    }
}
