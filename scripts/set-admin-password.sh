#!/usr/bin/env bash
# Pick the deployed admin's first password and store only its argon2id hash as the GitHub Actions secret
# ADMIN_PASSWORD_HASH. The password is read without echo and never written anywhere; the hash goes
# straight to GitHub. The Lambda creates the admin with it on its first boot (you change the password at
# the first sign-in). Needed only until the admin exists.
set -euo pipefail
cd "$(dirname "$0")/.."
read -rsp "First password for the deployed admin (12+ characters): " P; echo
read -rsp "Again: " Q; echo
if [ "$P" != "$Q" ]; then echo "They differ; nothing set." >&2; exit 1; fi
H=$(printf '%s' "$P" | (cd api && cargo run -q --bin hash-password))
unset P Q
printf '%s' "$H" | gh secret set ADMIN_PASSWORD_HASH
echo "ADMIN_PASSWORD_HASH set."
