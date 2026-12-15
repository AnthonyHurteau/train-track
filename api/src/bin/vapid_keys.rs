//! Prints a new VAPID key pair for rest alerts: the private key (base64url) on stdout, the public key on
//! stderr. `pnpm set-vapid-key` stores the private one as a GitHub secret without showing it.

fn main() {
    let (private, public) = train_track_api::push::Vapid::generate();
    eprintln!("public key: {public}");
    println!("{private}");
}
