# Train Track

Home dumbbell workout tracker. Vue 3 + Tailwind · Rust (axum) on Lambda · DynamoDB · CDK. See `PLAN.md`.

## Run locally

```sh
pnpm install
pnpm dev        # API on :8787 + Vite on :5173, opens your browser
# or separately: pnpm dev:api / pnpm dev:web
```

On first start the API creates the `admin` user and writes its generated password to
`.data/admin-password.txt` (mode 600). You must change it on first sign-in.

Reset everything: stop the API and delete `.data/`.

## Deploy

GitHub Actions deploys every push to `main` (`.github/workflows/deploy.yml`). Once, before the first deploy:

```sh
gh secret set ADMIN_USERNAME   # the built-in admin's username
pnpm set-admin-password       # choose the admin's first password; only its hash goes to the GitHub secret ADMIN_PASSWORD_HASH
```

The first sign-in creates that admin with it; you choose a new password at the first sign-in.
