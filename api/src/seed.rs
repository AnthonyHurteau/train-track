//! Creating the built-in admin user, once (other accounts: `users`), to be given a new password at the
//! first sign-in:
//! - local dev (`ensure_admin`, at server start): a random password, handed to a `SecretSink` (a 0600 file);
//! - AWS (`admin_from_hash`, from the login route): at the first sign-in as the admin while no such account
//!   exists, from the argon2id hash of a password the owner chose (the GitHub secret, via `Config`). The
//!   plaintext never reaches the cloud, and nothing runs at Lambda start.
//!
//! Either way only the hash is stored, and the plaintext never touches the table or the logs.

use crate::auth::{hash_password, random_token, user_pk};
use crate::store::{now_secs, Item, PutMode, Store, StoreError};
use async_trait::async_trait;
use serde_json::json;

#[async_trait]
pub trait SecretSink: Send + Sync {
    /// Persist the generated admin password somewhere only the owner can read.
    async fn store_admin_password(&self, username: &str, password: &str) -> anyhow::Result<()>;
}

async fn admin_exists(store: &dyn Store, username: &str) -> anyhow::Result<bool> {
    Ok(store.get(&user_pk(username), "PROFILE").await.map_err(anyhow_store)?.is_some())
}

/// Create the admin profile with this password hash, and list it with the accounts; whether this call
/// created it (concurrent attempts: only one wins, and an existing admin is never touched).
async fn create_admin(store: &dyn Store, username: &str, hash: &str) -> anyhow::Result<bool> {
    let now = now_secs();
    let item = json!({
        "pk": user_pk(username), "sk": "PROFILE",
        "username": username, "passwordHash": hash,
        "failedLogins": 0, "lockedUntil": 0, "createdAt": now,
        "mustChangePassword": true,
    });
    let serde_json::Value::Object(item) = item else { unreachable!() };
    match store.put(item, PutMode::CreateOnly).await {
        Ok(()) => {
            crate::users::register(store, username, now).await.map_err(anyhow_store)?;
            Ok(true)
        }
        Err(StoreError::ConditionFailed) => Ok(false),
        Err(e) => Err(anyhow_store(e)),
    }
}

/// Local dev: create the admin with a generated password, handed to `sink`.
pub async fn ensure_admin(store: &dyn Store, sink: &dyn SecretSink, username: &str) -> anyhow::Result<()> {
    if admin_exists(store, username).await? {
        return Ok(());
    }
    let password = random_token(18); // 24 url-safe chars, 144 bits
    if create_admin(store, username, &hash_password(&password)?).await? {
        // hand the secret over only once our write wins
        sink.store_admin_password(username, &password).await?;
    }
    Ok(())
}

/// A password hash fit to seed the admin with: argon2id in PHC form.
pub fn valid_admin_hash(hash: &str) -> bool {
    hash.starts_with("$argon2id$") && argon2::password_hash::PasswordHash::new(hash).is_ok()
}

/// AWS, from the login route when `username` (the admin) has no profile: create it from the hash of a
/// password the owner chose, and return the profile to sign in against. The hash was checked at start
/// (`valid_admin_hash`); once the admin exists this never runs again.
pub async fn admin_from_hash(store: &dyn Store, username: &str, hash: &str) -> anyhow::Result<Option<Item>> {
    if create_admin(store, username, hash).await? {
        tracing::info!(username, "admin user created from ADMIN_PASSWORD_HASH");
    }
    store.get(&user_pk(username), "PROFILE").await.map_err(anyhow_store)
}

fn anyhow_store(e: StoreError) -> anyhow::Error {
    match e {
        StoreError::Other(e) => e,
        other => anyhow::anyhow!(other.to_string()),
    }
}

/// Dev sink: writes the password to a file with 0600 permissions.
pub struct FileSink(pub std::path::PathBuf);

#[async_trait]
impl SecretSink for FileSink {
    async fn store_admin_password(&self, username: &str, password: &str) -> anyhow::Result<()> {
        if let Some(dir) = self.0.parent() {
            tokio::fs::create_dir_all(dir).await?;
        }
        tokio::fs::write(&self.0, format!("username: {username}\npassword: {password}\n")).await?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            tokio::fs::set_permissions(&self.0, std::fs::Permissions::from_mode(0o600)).await?;
        }
        tracing::info!(path = %self.0.display(), "admin user created; credentials written to file");
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::auth::verify_password;
    use crate::store::memory::MemoryStore;

    #[tokio::test]
    async fn creates_the_admin_from_a_hash_once() {
        let store = MemoryStore::default();
        let hash = hash_password("correct-horse-battery").unwrap();
        let p = admin_from_hash(&store, "anthony", &hash).await.unwrap().unwrap();
        assert!(verify_password("correct-horse-battery", p["passwordHash"].as_str().unwrap()));
        assert_eq!(p["mustChangePassword"], true);
        let listed = store.get("USERS", "USER#anthony").await.unwrap().unwrap();
        assert_eq!(listed["createdAt"], p["createdAt"], "listed with the accounts");

        // once it exists, it is never touched again (a different hash is ignored, the listing kept)
        let other = hash_password("something-else-entirely").unwrap();
        let p = admin_from_hash(&store, "anthony", &other).await.unwrap().unwrap();
        assert!(verify_password("correct-horse-battery", p["passwordHash"].as_str().unwrap()));
        assert_eq!(store.get("USERS", "USER#anthony").await.unwrap().unwrap(), listed);
    }

    #[test]
    fn only_an_argon2id_hash_will_do() {
        assert!(valid_admin_hash(&hash_password("correct-horse-battery").unwrap()));
        for bad in ["", "correct-horse-battery", "$argon2i$v=19$m=16,t=2,p=1$c2FsdHNhbHQ$aGFzaA"] {
            assert!(!valid_admin_hash(bad), "{bad}");
        }
    }

    #[tokio::test]
    async fn local_admin_is_created_once_without_rewriting_the_listing() {
        #[derive(Default)]
        struct Count(std::sync::Mutex<u32>);
        #[async_trait]
        impl SecretSink for Count {
            async fn store_admin_password(&self, _: &str, _: &str) -> anyhow::Result<()> {
                *self.0.lock().unwrap() += 1;
                Ok(())
            }
        }
        let store = MemoryStore::default();
        let sink = Count::default();
        ensure_admin(&store, &sink, "admin").await.unwrap();
        let listed = store.get("USERS", "USER#admin").await.unwrap().unwrap();
        ensure_admin(&store, &sink, "admin").await.unwrap();
        assert_eq!(*sink.0.lock().unwrap(), 1);
        assert_eq!(store.get("USERS", "USER#admin").await.unwrap().unwrap(), listed);
    }
}
