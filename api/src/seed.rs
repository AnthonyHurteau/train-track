//! First-run seeding of the built-in admin user (other accounts: `users`).
//!
//! If the admin profile is missing, a random password is generated, handed to a
//! `SecretSink` (local file in dev, SSM SecureString in AWS) and the argon2id hash
//! is stored. The plaintext never touches the table or the logs.

use crate::auth::{hash_password, random_token, user_pk};
use crate::store::{now_secs, PutMode, Store, StoreError};
use async_trait::async_trait;
use serde_json::json;

#[async_trait]
pub trait SecretSink: Send + Sync {
    /// Persist the generated admin password somewhere only the owner can read.
    async fn store_admin_password(&self, username: &str, password: &str) -> anyhow::Result<()>;
}

pub async fn ensure_admin(store: &dyn Store, sink: &dyn SecretSink, username: &str) -> anyhow::Result<()> {
    // listed with the other accounts (idempotent; also lists an admin created before the registry)
    crate::users::register(store, username, now_secs()).await.map_err(anyhow_store)?;
    if store.get(&user_pk(username), "PROFILE").await.map_err(anyhow_store)?.is_some() {
        return Ok(());
    }
    let password = random_token(18); // 24 url-safe chars, 144 bits
    let hash = hash_password(&password)?;
    let item = json!({
        "pk": user_pk(username), "sk": "PROFILE",
        "username": username, "passwordHash": hash,
        "failedLogins": 0, "lockedUntil": 0, "createdAt": now_secs(),
        "mustChangePassword": true,
    });
    let serde_json::Value::Object(item) = item else { unreachable!() };
    match store.put(item, PutMode::CreateOnly).await {
        // Store the secret only once our write wins (concurrent cold starts).
        Ok(()) => sink.store_admin_password(username, &password).await,
        Err(StoreError::ConditionFailed) => Ok(()),
        Err(e) => Err(anyhow_store(e)),
    }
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
