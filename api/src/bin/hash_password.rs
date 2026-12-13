//! Prints the argon2id hash of a password read from stdin, to seed the deployed admin with (the GitHub
//! secret ADMIN_PASSWORD_HASH). `pnpm hash-password` reads it without echo and sets the secret directly.

use std::io::Read;

fn main() -> anyhow::Result<()> {
    let mut password = String::new();
    std::io::stdin().read_to_string(&mut password)?;
    let password = password.strip_suffix('\n').unwrap_or(&password);
    let n = password.chars().count();
    anyhow::ensure!((12..=256).contains(&n), "the password must be 12 to 256 characters (got {n})");
    print!("{}", train_track_api::auth::hash_password(password)?);
    Ok(())
}
