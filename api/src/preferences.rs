//! Per-user preferences (`PREFS`): the look (theme mode, accent palette), the weekly goal (days a week) and
//! the language, so they follow the user across devices.

use crate::auth::user_pk;
use crate::msg::Msg;
use crate::store::{Store, StoreError, Update};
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

/// The app's language, once chosen in Settings (until then the web follows the device's).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Language {
    En,
    Fr,
}

/// What the account has saved. A field not set (or unreadable, e.g. a palette since removed) is `None`.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct Preferences {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub theme: Option<ThemeMode>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub accent: Option<Accent>,
    /// Days a week the user means to train (1–7): Today shows the week against it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub weekly_goal: Option<u8>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub language: Option<Language>,
}

impl Preferences {
    /// A PUT sets the look (both fields together), the weekly goal, the language, or several; what it leaves
    /// out is kept.
    pub fn validate(&self) -> Result<(), Msg> {
        if self.theme.is_some() != self.accent.is_some() {
            return Err("theme and accent go together".into());
        }
        if self.theme.is_none() && self.weekly_goal.is_none() && self.language.is_none() {
            return Err("nothing to save".into());
        }
        if self.weekly_goal.is_some_and(|g| !(1..=7).contains(&g)) {
            return Err("weeklyGoal must be 1 to 7".into());
        }
        Ok(())
    }

    /// Lenient read of a stored item: each field on its own, anything unknown reads as not set.
    fn from_stored(item: &serde_json::Map<String, Value>) -> Self {
        fn field<T: serde::de::DeserializeOwned>(v: Option<&Value>) -> Option<T> {
            v.and_then(|v| serde_json::from_value(v.clone()).ok())
        }
        let goal = field::<u8>(item.get("weeklyGoal")).filter(|g| (1..=7).contains(g));
        Self { theme: field(item.get("theme")), accent: field(item.get("accent")), weekly_goal: goal, language: field(item.get("language")) }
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

    /// Saves the fields `p` sets, in place: what it leaves out stays as stored, also when another device
    /// saves another field at the same moment. Returns everything now saved.
    pub async fn merge(&self, p: &Preferences) -> Result<Preferences, StoreError> {
        let Value::Object(fields) = serde_json::to_value(p).map_err(anyhow::Error::from)? else {
            return Err(StoreError::Other(anyhow::anyhow!("expected an object")));
        };
        if fields.is_empty() {
            return self.get().await;
        }
        let u = fields.into_iter().fold(Update::new(), |u, (f, v)| u.set(&f, v));
        Ok(Preferences::from_stored(&self.store.update(&self.pk, PREFS_SK, u).await?))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::store::{memory::MemoryStore, PutMode};
    use serde_json::json;

    #[test]
    fn parses_and_validates() {
        let p: Preferences = serde_json::from_value(json!({"theme": "dark", "accent": "jade"})).unwrap();
        assert_eq!(p, Preferences { theme: Some(ThemeMode::Dark), accent: Some(Accent::Jade), ..Default::default() });
        p.validate().unwrap();
        assert_eq!(serde_json::to_value(&p).unwrap(), json!({"theme": "dark", "accent": "jade"}));

        for bad in [json!({"theme": "sepia", "accent": "jade"}), json!({"theme": "dark", "accent": "neon"}),
            json!({"theme": "dark", "accent": "jade", "font": "big"}), json!({"theme": "Dark", "accent": "jade"}), json!({"language": "de"}), json!({"language": "FR"})] {
            assert!(serde_json::from_value::<Preferences>(bad.clone()).is_err(), "{bad}");
        }
        for partial in [json!({}), json!({"theme": "light"}), json!({"accent": "iris"}), json!({"weeklyGoal": 0}), json!({"weeklyGoal": 8}),
            json!({"accent": "iris", "weeklyGoal": 3})] {
            assert!(serde_json::from_value::<Preferences>(partial.clone()).unwrap().validate().is_err(), "{partial}");
        }
        assert!(serde_json::from_value::<Preferences>(json!({"weeklyGoal": -1})).is_err());
        let goal: Preferences = serde_json::from_value(json!({"weeklyGoal": 4})).unwrap();
        goal.validate().unwrap();
        let fr: Preferences = serde_json::from_value(json!({"language": "fr"})).unwrap();
        assert_eq!(fr.language, Some(Language::Fr));
        fr.validate().unwrap();
    }

    #[tokio::test]
    async fn missing_or_unknown_reads_as_not_set() {
        let store = MemoryStore::new();
        let prefs = Prefs::new(&store, "admin");
        assert_eq!(prefs.get().await.unwrap(), Preferences::default());
        assert_eq!(serde_json::to_value(Preferences::default()).unwrap(), json!({}));

        let Value::Object(junk) = json!({"pk": user_pk("admin"), "sk": PREFS_SK, "theme": "sepia", "accent": "ocean", "weeklyGoal": 9, "language": "de", "extra": 1})
        else { unreachable!() };
        store.put(junk, PutMode::Overwrite).await.unwrap();
        assert_eq!(prefs.get().await.unwrap(), Preferences { accent: Some(Accent::Ocean), ..Default::default() });

        let p = Preferences { theme: Some(ThemeMode::System), accent: Some(Accent::Berry), weekly_goal: Some(4), language: None };
        assert_eq!(prefs.merge(&p).await.unwrap(), p);
        assert_eq!(prefs.get().await.unwrap(), p);
        // a goal alone keeps the look, and the look alone keeps the goal
        let look = Preferences { theme: Some(ThemeMode::Light), accent: Some(Accent::Iris), ..Default::default() };
        assert_eq!(prefs.merge(&look).await.unwrap(), Preferences { weekly_goal: Some(4), ..look });
        let goal = Preferences { weekly_goal: Some(2), ..Default::default() };
        assert_eq!(prefs.merge(&goal).await.unwrap(), Preferences { weekly_goal: Some(2), ..look });
        assert_eq!(prefs.get().await.unwrap(), Preferences { weekly_goal: Some(2), ..look });
        // the language alone keeps the rest
        let fr = Preferences { language: Some(Language::Fr), ..Default::default() };
        assert_eq!(prefs.merge(&fr).await.unwrap(), Preferences { weekly_goal: Some(2), language: Some(Language::Fr), ..look });
        // per user
        assert_eq!(Prefs::new(&store, "someone").get().await.unwrap(), Preferences::default());
    }
}
