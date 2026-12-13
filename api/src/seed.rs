//! First-run seeding of the built-in admin user (other accounts: `users`).
//!
//! If the admin profile is missing it is created, to be given a new password at the first sign-in:
//! - local dev (`ensure_admin`): a random password, handed to a `SecretSink` (a 0600 file);
//! - AWS (`ensure_admin_with_hash`): the argon2id hash of a password the owner chose, from the deploy
//!   (a GitHub Actions secret). The plaintext never reaches the cloud.
//!
//! Either way only the hash is stored, and the plaintext never touches the table or the logs.

use crate::auth::{hash_password, random_token, user_pk};
use crate::store::{now_secs, PutMode, Store, StoreError};
use async_trait::async_trait;
use serde_json::json;

#[async_trait]
pub trait SecretSink: Send + Sync {
    /// Persist the generated admin password somewhere only the owner can read.
    async fn store_admin_password(&self, username: &str, password: &str) -> anyhow::Result<()>;
}

/// Whether the admin profile exists (and list it with the other accounts: idempotent, also lists an
/// admin created before the registry).
async fn admin_exists(store: &dyn Store, username: &str) -> anyhow::Result<bool> {
    crate::users::register(store, username, now_secs()).await.map_err(anyhow_store)?;
    Ok(store.get(&user_pk(username), "PROFILE").await.map_err(anyhow_store)?.is_some())
}

/// Create the admin profile with this password hash; whether this call created it (concurrent cold
/// starts: only one wins).
async fn create_admin(store: &dyn Store, username: &str, hash: &str) -> anyhow::Result<bool> {
    let item = json!({
        "pk": user_pk(username), "sk": "PROFILE",
        "username": username, "passwordHash": hash,
        "failedLogins": 0, "lockedUntil": 0, "createdAt": now_secs(),
        "mustChangePassword": true,
    });
    let serde_json::Value::Object(item) = item else { unreachable!() };
    match store.put(item, PutMode::CreateOnly).await {
        Ok(()) => Ok(true),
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

/// AWS: create the admin from the hash of a password the owner chose (`ADMIN_PASSWORD_HASH`). Needed only
/// until the admin exists; then ignored (the admin has changed the password at the first sign-in).
pub async fn ensure_admin_with_hash(store: &dyn Store, username: &str, hash: Option<&str>) -> anyhow::Result<()> {
    if admin_exists(store, username).await? {
        return Ok(());
    }
    let hash = hash.filter(|h| !h.is_empty()).ok_or_else(|| anyhow::anyhow!("no admin '{username}' yet and no ADMIN_PASSWORD_HASH to create it with"))?;
    anyhow::ensure!(valid_admin_hash(hash), "ADMIN_PASSWORD_HASH is not an argon2id hash (make it with `pnpm hash-password`)");
    if create_admin(store, username, hash).await? {
        tracing::info!(username, "admin user created from ADMIN_PASSWORD_HASH");
    }
    Ok(())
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
    async fn seeds_the_admin_from_a_hash_once_and_only_from_a_hash() {
        let store = MemoryStore::default();
        // nothing to create it with
        assert!(ensure_admin_with_hash(&store, "anthony", None).await.is_err());
        assert!(ensure_admin_with_hash(&store, "anthony", Some("")).await.is_err());
        // a password is not a hash
        assert!(ensure_admin_with_hash(&store, "anthony", Some("correct-horse-battery")).await.is_err());
        assert!(store.get("USER#anthony", "PROFILE").await.unwrap().is_none());

        let hash = hash_password("correct-horse-battery").unwrap();
        ensure_admin_with_hash(&store, "anthony", Some(&hash)).await.unwrap();
        let p = store.get("USER#anthony", "PROFILE").await.unwrap().unwrap();
        assert!(verify_password("correct-horse-battery", p["passwordHash"].as_str().unwrap()));
        assert_eq!(p["mustChangePassword"], true);
        assert!(store.get("USERS", "USER#anthony").await.unwrap().is_some(), "listed with the accounts");

        // once it exists, the hash is ignored (even a missing or different one): the password is the admin's own
        ensure_admin_with_hash(&store, "anthony", None).await.unwrap();
        let other = hash_password("something-else-entirely").unwrap();
        ensure_admin_with_hash(&store, "anthony", Some(&other)).await.unwrap();
        let p = store.get("USER#anthony", "PROFILE").await.unwrap().unwrap();
        assert!(verify_password("correct-horse-battery", p["passwordHash"].as_str().unwrap()));
    }
}
