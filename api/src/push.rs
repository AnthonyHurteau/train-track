//! Rest alerts over Web Push: "rest's over" on the phone's lock screen when the app isn't in front.
//!
//! - A device subscribes (`PUSH#<hash of its endpoint>` under the user), with the keys the browser gives.
//! - When a rest starts, the app sets the user's one alarm (`ALARM`: when, what to say, a fresh `token`)
//!   and a worker is started that sleeps until then (AWS: an async invoke of the push Lambda; local: a
//!   task). EventBridge Scheduler would be simpler, but it only promises its timing to the minute.
//! - The worker wakes every `POLL_MS` to see if its alarm is still the one set (a new rest, +15 s or a skip
//!   replaces or removes it); if not it stops, so a cancelled one holds a Lambda slot for seconds, not
//!   minutes. At the time, it sends to every subscribed device and forgets the ones the push service
//!   says are gone.
//! - Payloads are encrypted for the device (RFC 8291, aes128gcm) and requests signed with the server's
//!   VAPID key (RFC 8292). Endpoints must be on a known push service (no requests to arbitrary hosts).

use crate::auth::user_pk;
use crate::msg::Msg;
use crate::store::{now_secs, Cond, Item, PutMode, Store, StoreError, Update};
use aes_gcm::aead::{Aead, KeyInit};
use aes_gcm::{Aes128Gcm, Nonce};
use async_trait::async_trait;
use base64::engine::general_purpose::URL_SAFE_NO_PAD as B64;
use base64::Engine;
use hkdf::Hkdf;
use p256::ecdsa::signature::Signer;
use p256::ecdsa::{Signature, SigningKey};
use p256::elliptic_curve::sec1::ToEncodedPoint;
use p256::{PublicKey, SecretKey};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::Sha256;
use std::sync::Arc;
use std::time::Duration;

const SUB_PREFIX: &str = "PUSH#";
const ALARM_SK: &str = "ALARM";
/// Devices per user; the oldest goes past it.
pub const MAX_SUBSCRIPTIONS: usize = 10;
/// An alarm is at most this far ahead (a rest is at most 10 min, plus some +15 s; the Lambda's timeout is 15).
pub const MAX_AHEAD_MS: i64 = 14 * 60 * 1000;
/// Workers started per user per window: a stream of +15 s taps can't fill the account's Lambda slots.
pub const MAX_STARTS: i64 = 6;
pub const START_WINDOW_MS: i64 = 60 * 1000;
/// How often a sleeping worker checks that its alarm still stands.
pub const POLL_MS: i64 = 10 * 1000;
/// Sent this much early: the push service and the phone take a moment.
const LEAD_MS: i64 = 400;
/// One push request, at most (the HTTP client's own timeout too).
const SEND_TIMEOUT_MS: i64 = 10_000;

pub fn now_ms() -> i64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as i64).unwrap_or(0)
}

// ── VAPID (RFC 8292) ────────────────────────────────────────────────────────────────────────────────

/// The server's push identity: a P-256 key. Its public half goes to browsers (`applicationServerKey`).
pub struct Vapid {
    key: SigningKey,
    public: String,
    subject: String,
}

impl Vapid {
    /// `private` = the raw 32-byte scalar, base64url (as `vapid-keys` prints it). `subject`: a contact,
    /// `mailto:` or `https:` (push services may reach out about abuse).
    pub fn new(private: &str, subject: &str) -> anyhow::Result<Self> {
        let bytes = B64.decode(private.trim()).map_err(|_| anyhow::anyhow!("VAPID key is not base64url"))?;
        let secret = SecretKey::from_slice(&bytes).map_err(|_| anyhow::anyhow!("VAPID key is not a P-256 private key"))?;
        anyhow::ensure!(subject.starts_with("mailto:") || subject.starts_with("https://"), "VAPID subject must be mailto: or https:");
        let public = B64.encode(secret.public_key().to_encoded_point(false).as_bytes());
        Ok(Self { key: SigningKey::from(secret), public, subject: subject.into() })
    }

    /// A new key pair: (private, public), base64url.
    pub fn generate() -> (String, String) {
        let secret = SecretKey::random(&mut rand::rngs::OsRng);
        (B64.encode(secret.to_bytes()), B64.encode(secret.public_key().to_encoded_point(false).as_bytes()))
    }

    pub fn public_key(&self) -> &str {
        &self.public
    }

    /// The `Authorization` header for a request to `endpoint` (an ES256 JWT for its origin, 12 h).
    pub fn authorization(&self, endpoint: &reqwest::Url, now: i64) -> String {
        let aud = endpoint.origin().ascii_serialization();
        let header = B64.encode(br#"{"typ":"JWT","alg":"ES256"}"#);
        let claims = B64.encode(json!({ "aud": aud, "exp": now + 12 * 3600, "sub": self.subject }).to_string());
        let input = format!("{header}.{claims}");
        let sig: Signature = self.key.sign(input.as_bytes());
        format!("vapid t={input}.{}, k={}", B64.encode(sig.to_bytes()), self.public)
    }
}

// ── Payload encryption (RFC 8291) ───────────────────────────────────────────────────────────────────

/// Encrypts `plaintext` for a device (its `p256dh` public key and `auth` secret), as one aes128gcm record.
/// `server` and `salt` are fresh per message (fixed only in tests).
pub fn encrypt(ua_public: &[u8], auth: &[u8], plaintext: &[u8], server: &SecretKey, salt: &[u8; 16]) -> anyhow::Result<Vec<u8>> {
    let ua = PublicKey::from_sec1_bytes(ua_public).map_err(|_| anyhow::anyhow!("bad p256dh key"))?;
    let as_public = server.public_key().to_encoded_point(false);
    let shared = p256::ecdh::diffie_hellman(server.to_nonzero_scalar(), ua.as_affine());

    // IKM = HKDF(auth, ecdh, "WebPush: info\0" || ua_public || as_public)
    let mut info = b"WebPush: info\0".to_vec();
    info.extend_from_slice(ua_public);
    info.extend_from_slice(as_public.as_bytes());
    let mut ikm = [0u8; 32];
    Hkdf::<Sha256>::new(Some(auth), shared.raw_secret_bytes()).expand(&info, &mut ikm).map_err(|_| anyhow::anyhow!("hkdf"))?;

    let prk = Hkdf::<Sha256>::new(Some(salt), &ikm);
    let mut cek = [0u8; 16];
    let mut nonce = [0u8; 12];
    prk.expand(b"Content-Encoding: aes128gcm\0", &mut cek).map_err(|_| anyhow::anyhow!("hkdf"))?;
    prk.expand(b"Content-Encoding: nonce\0", &mut nonce).map_err(|_| anyhow::anyhow!("hkdf"))?;

    // One record, so it's the last: the delimiter is 2.
    let mut record = plaintext.to_vec();
    record.push(2);
    let sealed = Aes128Gcm::new_from_slice(&cek)
        .expect("16-byte key")
        .encrypt(Nonce::from_slice(&nonce), record.as_slice())
        .map_err(|_| anyhow::anyhow!("aes-gcm"))?;

    // Header: salt, record size, key id (the server's public key).
    let mut out = Vec::with_capacity(16 + 4 + 1 + 65 + sealed.len());
    out.extend_from_slice(salt);
    out.extend_from_slice(&4096u32.to_be_bytes());
    out.push(as_public.as_bytes().len() as u8);
    out.extend_from_slice(as_public.as_bytes());
    out.extend_from_slice(&sealed);
    Ok(out)
}

// ── Subscriptions ───────────────────────────────────────────────────────────────────────────────────

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Keys {
    pub p256dh: String,
    pub auth: String,
}

/// What `PushSubscription.toJSON()` gives (`expirationTime` is accepted and ignored).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Subscription {
    pub endpoint: String,
    pub keys: Keys,
    #[serde(default, skip_serializing)]
    pub expiration_time: Option<Value>,
}

/// Push services browsers use: Apple (Safari, iOS), Google (Chrome, Android), Mozilla, Microsoft.
fn known_push_host(host: &str) -> bool {
    host == "fcm.googleapis.com"
        || host == "updates.push.services.mozilla.com"
        || host.ends_with(".push.apple.com")
        || host.ends_with(".notify.windows.com")
}

impl Subscription {
    pub fn validate(&self) -> Result<(), Msg> {
        let url = reqwest::Url::parse(&self.endpoint).map_err(|_| "endpoint is not a URL".to_string())?;
        if self.endpoint.len() > 1024 || url.scheme() != "https" || url.port().is_some() || !url.username().is_empty() {
            return Err("endpoint must be a plain https URL".into());
        }
        if !url.host_str().is_some_and(known_push_host) {
            // another browser's push service (one this API doesn't send to): the user is told alerts can't work there
            return Err(Msg::new("push_service", "endpoint is not a known push service"));
        }
        let key = B64.decode(&self.keys.p256dh).map_err(|_| "p256dh is not base64url".to_string())?;
        if key.len() != 65 || PublicKey::from_sec1_bytes(&key).is_err() {
            return Err("p256dh is not a P-256 public key".into());
        }
        if B64.decode(&self.keys.auth).map(|a| a.len()) != Ok(16) {
            return Err("auth must be 16 bytes".into());
        }
        Ok(())
    }
}

fn sub_sk(endpoint: &str) -> String {
    format!("{SUB_PREFIX}{}", &crate::auth::sha256_hex(endpoint)[..32])
}

pub async fn subscribe(store: &dyn Store, user: &str, sub: &Subscription) -> Result<(), StoreError> {
    let pk = user_pk(user);
    let sk = sub_sk(&sub.endpoint);
    let mut existing = store.query(&pk, SUB_PREFIX).await?;
    existing.retain(|i| i.get("sk").and_then(Value::as_str) != Some(sk.as_str()));
    existing.sort_by_key(|i| i.get("createdAt").and_then(Value::as_i64).unwrap_or(0));
    for old in existing.iter().take((existing.len() + 1).saturating_sub(MAX_SUBSCRIPTIONS)) {
        if let Some(sk) = old.get("sk").and_then(Value::as_str) {
            store.delete(&pk, sk).await?;
        }
    }
    let item = json!({ "pk": pk, "sk": sk, "endpoint": sub.endpoint, "p256dh": sub.keys.p256dh, "auth": sub.keys.auth, "createdAt": now_secs() });
    store.put(obj(item), PutMode::Overwrite).await
}

pub async fn unsubscribe(store: &dyn Store, user: &str, endpoint: &str) -> Result<(), StoreError> {
    store.delete(&user_pk(user), &sub_sk(endpoint)).await
}

fn obj(v: Value) -> Item {
    match v {
        Value::Object(m) => m,
        _ => unreachable!("json! object literal"),
    }
}

// ── Alarms ──────────────────────────────────────────────────────────────────────────────────────────

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct AlarmRequest {
    /// How long from now, ms (not a clock time: the phone's clock may be off).
    pub in_ms: i64,
    pub title: String,
    pub body: String,
}

impl AlarmRequest {
    pub fn validate(&self) -> Result<(), Msg> {
        if !(0..=MAX_AHEAD_MS).contains(&self.in_ms) {
            return Err("inMs must be within the next 14 minutes".into());
        }
        let n = |s: &str| s.chars().count();
        if n(&self.title) == 0 || n(&self.title) > 80 || n(&self.body) > 200 {
            return Err("title: 1 to 80 characters, body: up to 200".into());
        }
        Ok(())
    }
}

/// What starts a worker for an alarm (AWS: invoke the push Lambda; local: a task).
#[async_trait]
pub trait Waker: Send + Sync {
    async fn wake(&self, user: &str, token: &str) -> anyhow::Result<()>;
}

#[derive(Debug, PartialEq)]
pub enum SetOutcome {
    /// Set, and a worker is on it.
    Set,
    /// Nothing to do: no device is subscribed.
    NoDevice,
    TooMany,
}

/// Sets the user's alarm (replacing any), and starts its worker. Refused (too many starts): the old one is
/// cancelled all the same, it's out of date.
pub async fn set_alarm(store: &dyn Store, waker: &dyn Waker, user: &str, req: &AlarmRequest, now: i64) -> anyhow::Result<SetOutcome> {
    let pk = user_pk(user);
    let at = now + req.in_ms;
    if store.query(&pk, SUB_PREFIX).await?.is_empty() {
        return Ok(SetOutcome::NoDevice);
    }
    // The start count goes up in the same step as the alarm is written (`add`, below the limit), so
    // parallel PUTs can't each see room for one more. Only a new window races (a retry on the fresh read).
    for _ in 0..8 {
        let old = store.get(&pk, ALARM_SK).await?;
        let num = |k: &str| old.as_ref().and_then(|o| o.get(k)).and_then(Value::as_i64);
        let window = num("windowStart").filter(|w| now - w < START_WINDOW_MS);
        if window.is_some() && num("starts").unwrap_or(0) >= MAX_STARTS {
            clear_alarm(store, user).await?;
            return Ok(SetOutcome::TooMany);
        }
        let token = uuid::Uuid::new_v4().simple().to_string();
        let u = Update::new()
            .set("token", token.as_str())
            .set("at", at)
            .set("title", req.title.as_str())
            .set("body", req.body.as_str())
            .set("ttl", at / 1000 + 3600);
        let u = match window {
            Some(w) => u.add("starts", 1).when(Cond::is("windowStart", w)).when(Cond::Below("starts".into(), MAX_STARTS)),
            None => u.set("windowStart", now).set("starts", 1).when(Cond::unchanged("windowStart", old.as_ref())),
        };
        match store.update(&pk, ALARM_SK, u).await {
            Ok(_) => {
                waker.wake(user, &token).await?;
                return Ok(SetOutcome::Set);
            }
            Err(StoreError::ConditionFailed) => continue,
            Err(e) => return Err(e.into()),
        }
    }
    anyhow::bail!("alarm: too many concurrent writes")
}

/// Cancels the user's alarm (its worker stops at its next check). Keeps the start count.
pub async fn clear_alarm(store: &dyn Store, user: &str) -> Result<(), StoreError> {
    // the token only: a newer alarm's other fields, and the start count, stay (no item: none made)
    match store.update(&user_pk(user), ALARM_SK, Update::new().remove("token").when(Cond::Exists)).await {
        Ok(_) | Err(StoreError::ConditionFailed) => Ok(()),
        Err(e) => Err(e),
    }
}

#[derive(Debug, PartialEq)]
pub enum Delivery {
    Sent,
    /// The push service no longer knows this device (404/410), or refuses our key for it (401/403: it was
    /// subscribed under an older VAPID key; a broken key of ours would drop every device too): forget it.
    /// At its next start the app sends its subscription again if it was made under the current key; if not,
    /// it turns alerts off, for the user to turn on again in Settings.
    Gone,
    Failed(String),
}

/// Sends one encrypted message to one device.
#[async_trait]
pub trait Sender: Send + Sync {
    async fn send(&self, endpoint: &str, p256dh: &str, auth: &str, payload: &[u8]) -> Delivery;
}

/// The real thing: encrypt, sign, POST.
pub struct WebPush {
    vapid: Arc<Vapid>,
    http: reqwest::Client,
}

impl WebPush {
    pub fn new(vapid: Arc<Vapid>) -> Self {
        let http = reqwest::Client::builder().timeout(Duration::from_millis(SEND_TIMEOUT_MS as u64)).build().expect("http client");
        Self { vapid, http }
    }
}

#[async_trait]
impl Sender for WebPush {
    async fn send(&self, endpoint: &str, p256dh: &str, auth: &str, payload: &[u8]) -> Delivery {
        let Ok(url) = reqwest::Url::parse(endpoint) else { return Delivery::Gone };
        let (Ok(key), Ok(auth)) = (B64.decode(p256dh), B64.decode(auth)) else { return Delivery::Gone };
        let mut salt = [0u8; 16];
        rand::RngCore::fill_bytes(&mut rand::rngs::OsRng, &mut salt);
        let server = SecretKey::random(&mut rand::rngs::OsRng);
        let body = match encrypt(&key, &auth, payload, &server, &salt) {
            Ok(b) => b,
            Err(_) => return Delivery::Gone,
        };
        let res = self
            .http
            .post(url.clone())
            .header("Authorization", self.vapid.authorization(&url, now_secs()))
            .header("Content-Encoding", "aes128gcm")
            .header("Content-Type", "application/octet-stream")
            // Late is useless: drop it after a minute. A newer one replaces it (same topic).
            .header("TTL", "60")
            .header("Urgency", "high")
            .header("Topic", "rest")
            .body(body)
            .send()
            .await;
        match res {
            Ok(r) if r.status().is_success() => Delivery::Sent,
            Ok(r) if matches!(r.status().as_u16(), 401 | 403 | 404 | 410) => Delivery::Gone,
            Ok(r) => Delivery::Failed(format!("{} {}", r.status(), r.text().await.unwrap_or_default().chars().take(200).collect::<String>())),
            Err(e) => Delivery::Failed(e.to_string()),
        }
    }
}

/// The worker for one alarm: sleeps until it's due, checking every `POLL_MS` that it still stands, then
/// sends it to every device. `deadline_ms`: when it must be done (the Lambda's own), if any.
pub async fn run_worker(store: &dyn Store, sender: &dyn Sender, user: &str, token: &str, deadline_ms: Option<i64>) -> anyhow::Result<()> {
    let pk = user_pk(user);
    loop {
        let Some(alarm) = store.get(&pk, ALARM_SK).await? else { return Ok(()) };
        if alarm.get("token").and_then(Value::as_str) != Some(token) {
            return Ok(()); // replaced or cancelled
        }
        let due = alarm.get("at").and_then(Value::as_i64).unwrap_or(0) - LEAD_MS;
        let now = now_ms();
        if now < due {
            let mut wake = due.min(now + POLL_MS);
            if let Some(d) = deadline_ms {
                anyhow::ensure!(now < d - 2_000, "alarm past the worker's deadline");
                wake = wake.min(d - 2_000);
            }
            tokio::time::sleep(Duration::from_millis((wake - now).max(0) as u64)).await;
            continue;
        }
        // Due: take it, if it is still this one (a newer alarm set since the read stays, its worker sends it).
        match store.update(&pk, ALARM_SK, Update::new().remove("token").when(Cond::is("token", token))).await {
            Err(StoreError::ConditionFailed) => return Ok(()),
            other => other?,
        };
        let payload = json!({ "title": alarm.get("title"), "body": alarm.get("body"), "tag": "rest", "url": "/session" }).to_string();
        // every device at once, each within what's left of the invocation (one slow push service never
        // holds up the others, nor runs the worker into its timeout)
        let budget = deadline_ms.map_or(SEND_TIMEOUT_MS, |d| (d - now_ms() - 1_000).clamp(0, SEND_TIMEOUT_MS));
        let subs = store.query(&pk, SUB_PREFIX).await?;
        let s = |sub: &Item, k: &str| sub.get(k).and_then(Value::as_str).unwrap_or_default().to_owned();
        let sends = subs.iter().map(|sub| {
            let (endpoint, p256dh, auth) = (s(sub, "endpoint"), s(sub, "p256dh"), s(sub, "auth"));
            let payload = payload.as_bytes();
            async move {
                match tokio::time::timeout(Duration::from_millis(budget as u64), sender.send(&endpoint, &p256dh, &auth, payload)).await {
                    Ok(d) => d,
                    Err(_) => Delivery::Failed("timed out".into()),
                }
            }
        });
        for (sub, delivery) in subs.iter().zip(futures_util::future::join_all(sends).await) {
            match delivery {
                Delivery::Sent => {}
                Delivery::Gone => store.delete(&pk, &s(sub, "sk")).await?,
                Delivery::Failed(why) => tracing::warn!(user, why, "push failed"),
            }
        }
        return Ok(());
    }
}

/// Local dev: the worker is a task on this server.
pub struct TaskWaker {
    pub store: Arc<dyn Store>,
    pub sender: Arc<dyn Sender>,
}

#[async_trait]
impl Waker for TaskWaker {
    async fn wake(&self, user: &str, token: &str) -> anyhow::Result<()> {
        let (store, sender, user, token) = (self.store.clone(), self.sender.clone(), user.to_string(), token.to_string());
        tokio::spawn(async move {
            if let Err(e) = run_worker(store.as_ref(), sender.as_ref(), &user, &token, None).await {
                tracing::warn!(error = %e, "rest alert worker");
            }
        });
        Ok(())
    }
}

/// AWS: the worker is the push Lambda, invoked asynchronously (no retries: a late alert is useless).
#[cfg(feature = "aws")]
pub struct LambdaWaker {
    pub client: aws_sdk_lambda::Client,
    pub function: String,
}

#[cfg(feature = "aws")]
#[async_trait]
impl Waker for LambdaWaker {
    async fn wake(&self, user: &str, token: &str) -> anyhow::Result<()> {
        let event = serde_json::to_vec(&WakeEvent { user: user.into(), token: token.into() })?;
        self.client
            .invoke()
            .function_name(&self.function)
            .invocation_type(aws_sdk_lambda::types::InvocationType::Event)
            .payload(aws_sdk_lambda::primitives::Blob::new(event))
            .send()
            .await?;
        Ok(())
    }
}

/// The event the push Lambda gets.
#[derive(Debug, Serialize, Deserialize)]
pub struct WakeEvent {
    pub user: String,
    pub token: String,
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::store::memory::MemoryStore;
    use p256::ecdsa::signature::Verifier;
    use p256::ecdsa::VerifyingKey;
    use std::sync::Mutex;

    fn d(s: &str) -> Vec<u8> {
        B64.decode(s).unwrap()
    }

    /// RFC 8291 Appendix A.
    #[test]
    fn encrypts_like_the_rfc_example() {
        let server = SecretKey::from_slice(&d("yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw")).unwrap();
        let ua_public = d("BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4");
        let auth = d("BTBZMqHH6r4Tts7J_aSIgg");
        let salt: [u8; 16] = d("DGv6ra1nlYgDCS1FRnbzlw").try_into().unwrap();
        let out = encrypt(&ua_public, &auth, b"When I grow up, I want to be a watermelon", &server, &salt).unwrap();
        assert_eq!(
            B64.encode(out),
            "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN"
        );
    }

    #[test]
    fn vapid_header_is_a_signed_jwt_for_the_origin() {
        let (private, public) = Vapid::generate();
        let v = Vapid::new(&private, "https://example.com").unwrap();
        assert_eq!(v.public_key(), public);
        let url = reqwest::Url::parse("https://web.push.apple.com/abc?x=1").unwrap();
        let h = v.authorization(&url, 1_000);
        let (t, k) = h.strip_prefix("vapid t=").unwrap().split_once(", k=").unwrap();
        assert_eq!(k, public);
        let parts: Vec<&str> = t.split('.').collect();
        let claims: Value = serde_json::from_slice(&d(parts[1])).unwrap();
        assert_eq!(claims, json!({ "aud": "https://web.push.apple.com", "exp": 1_000 + 12 * 3600, "sub": "https://example.com" }));
        let key = VerifyingKey::from_sec1_bytes(&d(k)).unwrap();
        let sig = Signature::from_slice(&d(parts[2])).unwrap();
        key.verify(format!("{}.{}", parts[0], parts[1]).as_bytes(), &sig).unwrap();
        assert!(Vapid::new(&private, "example.com").is_err());
        assert!(Vapid::new("nope", "mailto:a@b.c").is_err());
    }

    fn sub(endpoint: &str) -> Subscription {
        let ua = SecretKey::random(&mut rand::rngs::OsRng).public_key().to_encoded_point(false);
        Subscription { endpoint: endpoint.into(), keys: Keys { p256dh: B64.encode(ua.as_bytes()), auth: B64.encode([7u8; 16]) }, expiration_time: None }
    }

    #[test]
    fn only_known_push_services() {
        for ok in ["https://web.push.apple.com/QOx", "https://fcm.googleapis.com/fcm/send/abc", "https://updates.push.services.mozilla.com/wpush/v2/x", "https://wns2-par02p.notify.windows.com/w/?token=x"] {
            sub(ok).validate().unwrap();
        }
        for bad in ["http://web.push.apple.com/x", "https://evil.com/x", "https://web.push.apple.com.evil.com/x", "https://fcm.googleapis.com:8443/x", "https://user@fcm.googleapis.com/x", "nope"] {
            assert!(sub(bad).validate().is_err(), "{bad}");
        }
        let mut s = sub("https://web.push.apple.com/x");
        s.keys.auth = B64.encode([1u8; 8]);
        assert!(s.validate().is_err());
        s = sub("https://web.push.apple.com/x");
        s.keys.p256dh = B64.encode([4u8; 65]);
        assert!(s.validate().is_err());
    }

    #[derive(Default)]
    struct Wakes(Mutex<Vec<String>>);
    #[async_trait]
    impl Waker for Wakes {
        async fn wake(&self, _user: &str, token: &str) -> anyhow::Result<()> {
            self.0.lock().unwrap().push(token.into());
            Ok(())
        }
    }
    #[derive(Default)]
    struct Sent(Mutex<Vec<(String, String)>>);
    #[async_trait]
    impl Sender for Sent {
        async fn send(&self, endpoint: &str, _: &str, _: &str, payload: &[u8]) -> Delivery {
            self.0.lock().unwrap().push((endpoint.into(), String::from_utf8(payload.to_vec()).unwrap()));
            if endpoint.ends_with("/gone") { Delivery::Gone } else { Delivery::Sent }
        }
    }
    fn req(in_ms: i64) -> AlarmRequest {
        AlarmRequest { in_ms, title: "Rest's over".into(), body: "Next: Floor press".into() }
    }

    #[tokio::test]
    async fn devices_are_kept_per_user_up_to_a_limit() {
        let store = MemoryStore::default();
        for i in 0..MAX_SUBSCRIPTIONS + 2 {
            subscribe(&store, "ana", &sub(&format!("https://web.push.apple.com/{i}"))).await.unwrap();
        }
        subscribe(&store, "ana", &sub("https://web.push.apple.com/5")).await.unwrap(); // again: same item
        let all = store.query("USER#ana", SUB_PREFIX).await.unwrap();
        assert_eq!(all.len(), MAX_SUBSCRIPTIONS);
        unsubscribe(&store, "ana", "https://web.push.apple.com/5").await.unwrap();
        assert_eq!(store.query("USER#ana", SUB_PREFIX).await.unwrap().len(), MAX_SUBSCRIPTIONS - 1);
    }

    #[tokio::test]
    async fn an_alarm_goes_to_every_device_once_and_forgets_gone_ones() {
        let store = MemoryStore::default();
        let wakes = Wakes::default();
        assert_eq!(set_alarm(&store, &wakes, "ana", &req(0), now_ms()).await.unwrap(), SetOutcome::NoDevice);
        subscribe(&store, "ana", &sub("https://web.push.apple.com/phone")).await.unwrap();
        subscribe(&store, "ana", &sub("https://fcm.googleapis.com/gone")).await.unwrap();
        assert_eq!(set_alarm(&store, &wakes, "ana", &req(50), now_ms()).await.unwrap(), SetOutcome::Set);
        let token = wakes.0.lock().unwrap()[0].clone();
        let sent = Sent::default();
        run_worker(&store, &sent, "ana", &token, None).await.unwrap();
        let got = sent.0.lock().unwrap().clone();
        assert_eq!(got.len(), 2);
        let body: Value = serde_json::from_str(&got[0].1).unwrap();
        assert_eq!(body, json!({ "title": "Rest's over", "body": "Next: Floor press", "tag": "rest", "url": "/session" }));
        let left = store.query("USER#ana", SUB_PREFIX).await.unwrap();
        assert_eq!(left.len(), 1, "the gone device is forgotten");
        // once: running it again sends nothing
        run_worker(&store, &sent, "ana", &token, None).await.unwrap();
        assert_eq!(sent.0.lock().unwrap().len(), 2);
    }

    /// One push service hangs: the others get theirs at once, and the worker ends within its deadline.
    struct OneHangs(Mutex<Vec<String>>);
    #[async_trait]
    impl Sender for OneHangs {
        async fn send(&self, endpoint: &str, _: &str, _: &str, _: &[u8]) -> Delivery {
            if endpoint.ends_with("/hangs") {
                tokio::time::sleep(Duration::from_secs(60)).await;
            }
            self.0.lock().unwrap().push(endpoint.into());
            Delivery::Sent
        }
    }

    #[tokio::test]
    async fn sends_go_at_once_and_end_within_the_deadline() {
        let store = MemoryStore::default();
        let wakes = Wakes::default();
        subscribe(&store, "ana", &sub("https://fcm.googleapis.com/hangs")).await.unwrap();
        subscribe(&store, "ana", &sub("https://web.push.apple.com/phone")).await.unwrap();
        set_alarm(&store, &wakes, "ana", &req(0), now_ms()).await.unwrap();
        let token = wakes.0.lock().unwrap()[0].clone();
        let sender = OneHangs(Mutex::new(vec![]));
        let started = std::time::Instant::now();
        run_worker(&store, &sender, "ana", &token, Some(now_ms() + 3_000)).await.unwrap();
        assert!(started.elapsed() < Duration::from_millis(2_900), "{:?}", started.elapsed());
        assert_eq!(*sender.0.lock().unwrap(), ["https://web.push.apple.com/phone"]);
        assert_eq!(store.query("USER#ana", SUB_PREFIX).await.unwrap().len(), 2, "a timeout isn't gone");
    }

    #[tokio::test]
    async fn a_replaced_or_cleared_alarm_stops_its_worker() {
        let store = MemoryStore::default();
        let wakes = Wakes::default();
        subscribe(&store, "ana", &sub("https://web.push.apple.com/phone")).await.unwrap();
        set_alarm(&store, &wakes, "ana", &req(0), now_ms()).await.unwrap();
        set_alarm(&store, &wakes, "ana", &req(60_000), now_ms()).await.unwrap();
        let first = wakes.0.lock().unwrap()[0].clone();
        let sent = Sent::default();
        run_worker(&store, &sent, "ana", &first, None).await.unwrap();
        assert!(sent.0.lock().unwrap().is_empty(), "replaced");
        let second = wakes.0.lock().unwrap()[1].clone();
        clear_alarm(&store, "ana").await.unwrap();
        run_worker(&store, &sent, "ana", &second, None).await.unwrap();
        assert!(sent.0.lock().unwrap().is_empty(), "cleared");
    }

    #[tokio::test]
    async fn starts_are_limited_per_window() {
        let store = MemoryStore::default();
        let wakes = Wakes::default();
        subscribe(&store, "ana", &sub("https://web.push.apple.com/phone")).await.unwrap();
        let t = now_ms();
        for _ in 0..MAX_STARTS {
            assert_eq!(set_alarm(&store, &wakes, "ana", &req(1000), t).await.unwrap(), SetOutcome::Set);
        }
        let last = wakes.0.lock().unwrap().last().unwrap().clone();
        assert_eq!(set_alarm(&store, &wakes, "ana", &req(1000), t + 1).await.unwrap(), SetOutcome::TooMany);
        // refused: the alarm it was to replace is out of date, so it doesn't fire either
        let sent = Sent::default();
        run_worker(&store, &sent, "ana", &last, None).await.unwrap();
        assert!(sent.0.lock().unwrap().is_empty());
        clear_alarm(&store, "ana").await.unwrap();
        assert_eq!(set_alarm(&store, &wakes, "ana", &req(1000), t + 2).await.unwrap(), SetOutcome::TooMany, "clearing keeps the count");
        assert_eq!(set_alarm(&store, &wakes, "ana", &req(1000), t + START_WINDOW_MS).await.unwrap(), SetOutcome::Set);
    }

    #[test]
    fn alarm_requests_are_bounded() {
        req(90_000).validate().unwrap();
        assert!(req(MAX_AHEAD_MS + 1).validate().is_err());
        assert!(req(-1).validate().is_err());
        let mut r = req(0);
        r.title = String::new();
        assert!(r.validate().is_err());
        r.title = "x".repeat(81);
        assert!(r.validate().is_err());
    }
}

#[cfg(all(test, feature = "aws"))]
mod aws_tests {
    /// With the AWS SDK in the same binary (its TLS on aws-lc-rs), the push client (rustls on ring) still
    /// builds: rustls would panic if it had to pick a provider on its own.
    #[test]
    fn push_client_builds_beside_the_aws_sdk() {
        let (k, _) = super::Vapid::generate();
        let _ = super::WebPush::new(std::sync::Arc::new(super::Vapid::new(&k, "mailto:a@b.c").unwrap()));
    }
}
