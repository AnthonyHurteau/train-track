#!/usr/bin/env bash
# Make the key rest alerts are signed with (VAPID, a P-256 key pair) and store its private half as the
# GitHub Actions secret VAPID_PRIVATE_KEY, without showing it. The next deploy turns alerts on.
# Run it once: a new key unsubscribes every device (each has to turn alerts on again).
set -euo pipefail
cd "$(dirname "$0")/.."
K=$(cd api && cargo run -q --bin vapid-keys)
printf '%s' "$K" | gh secret set VAPID_PRIVATE_KEY
unset K
echo "VAPID_PRIVATE_KEY set. Push to main (or re-run the deploy) to turn rest alerts on."
