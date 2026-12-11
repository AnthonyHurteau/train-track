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

## Deploy (later)

```sh
pnpm build:web && pnpm build:api          # needs cargo-lambda + zig
cd infra && npx cdk bootstrap && npx cdk deploy
aws ssm get-parameter --with-decryption --name /train-track/admin-initial-password \
  --query Parameter.Value --output text
```
