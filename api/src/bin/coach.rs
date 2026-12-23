//! For the agent (`.claude/skills/coach`): reads a user's training from the deployed table and edits their
//! workouts, rotations and equipment (`train_track_api::coach`). JSON on stdout.
//!
//!   coach users
//!   coach pull <user> [logs=30]
//!   coach apply <user> <changes.json> [--write]     without --write: rehearsed only
//!
//! AWS: the profile `train-track` (or COACH_PROFILE; never AWS_PROFILE, which a shell may have set for another project). COACH_LOCAL=<db.json>: a local dev store instead.

use anyhow::{bail, Context};
use train_track_api::coach::{self, Changes};
use train_track_api::store::{dynamo::DynamoStore, file::FileStore, now_secs, Store};

const USAGE: &str = "coach users | pull <user> [logs] | apply <user> <changes.json> [--write]";
/// The table's generated name (`TableV2` "Table" in the stack `TrainTrack`).
const TABLE_PREFIX: &str = "TrainTrack-Table";

async fn store() -> anyhow::Result<Box<dyn Store>> {
    if let Ok(path) = std::env::var("COACH_LOCAL") {
        anyhow::ensure!(std::path::Path::new(&path).exists(), "{path}: no such store");
        return Ok(Box::new(FileStore::open(path).await?));
    }
    let profile = std::env::var("COACH_PROFILE").unwrap_or_else(|_| "train-track".into());
    let aws = aws_config::from_env().profile_name(profile).region("us-east-1").load().await;
    let client = aws_sdk_dynamodb::Client::new(&aws);
    let out = client.list_tables().send().await.context("list tables (signed in? `aws sso login --profile train-track`)")?;
    let all = out.table_names.unwrap_or_default();
    let mut tables: Vec<String> = all.iter().filter(|t| t.starts_with(TABLE_PREFIX)).cloned().collect();
    match tables.len() {
        1 => Ok(Box::new(DynamoStore::new(client, tables.remove(0)))),
        _ => bail!("expected one {TABLE_PREFIX}… table; this account has {all:?}"),
    }
}

fn print(v: &impl serde::Serialize) -> anyhow::Result<()> {
    println!("{}", serde_json::to_string_pretty(v)?);
    Ok(())
}

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    let args: Vec<String> = std::env::args().skip(1).collect();
    match args.iter().map(String::as_str).collect::<Vec<_>>()[..] {
        ["users"] => print(&coach::users(store().await?.as_ref()).await?),
        ["pull", user] => print(&coach::pull(store().await?.as_ref(), user, 30).await?),
        ["pull", user, logs] => print(&coach::pull(store().await?.as_ref(), user, logs.parse().context(USAGE)?).await?),
        ["apply", user, file] => apply(user, file, false).await,
        ["apply", user, file, "--write"] => apply(user, file, true).await,
        _ => bail!(USAGE),
    }
}

async fn apply(user: &str, file: &str, write: bool) -> anyhow::Result<()> {
    let changes: Changes = serde_json::from_slice(&std::fs::read(file).with_context(|| file.to_owned())?)?;
    let store = store().await?;
    let (before, after) = coach::rehearse(store.as_ref(), user, &changes).await?;
    if !write {
        eprintln!("rehearsed, nothing saved");
        return print(&coach::diff(&before, &after));
    }
    // what it replaces, kept (not in git)
    let dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../.coach");
    std::fs::create_dir_all(&dir)?;
    let backup = dir.canonicalize()?.join(format!("{user}-{}.json", now_secs()));
    std::fs::write(&backup, serde_json::to_vec_pretty(&before)?)?;
    eprintln!("before: {}", backup.display());
    coach::apply(store.as_ref(), user, &changes).await.context("stopped part way: pull again to see what was saved")?;
    print(&coach::diff(&before, &coach::program(store.as_ref(), user).await?))
}
