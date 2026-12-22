# Train Track

Read `PLAN.md` first: decisions, data model, phases and the **Status** section (what's next).

## Layout
- `api/` Rust (axum). `src/bin/local.rs` = dev server (JSON file store in `../.data/`),
  `src/bin/bootstrap.rs` = Lambda (feature `aws`, DynamoDB). Shared router in `src/routes/`.
  `src/bin/push.rs` = the rest-alert worker Lambda (`src/push.rs`: Web Push, RFC 8291/8292).
- `web/` Vue 3 + Vite + Tailwind v4 (tokens in `src/styles/main.css`), motion-v, reka-ui.
- `infra/` CDK (ESM, run via tsx). `lib/train-track-stack.ts`.

## Commands
- `pnpm dev` — API (:8787) + web (:5173, proxies /api) and opens the browser
- `pnpm test` — all tests (`test:api` cargo, `test:web` / `test:infra` vitest)
- `pnpm --filter web build` — typecheck + build; `cd api && cargo build --bin local`
- `pnpm --filter web audit:figure` — glitch audit of every animation (draw-order pops, hidden moving limbs); part of `pnpm test`
- `pnpm --filter web ui:check axe [--light] [--dark] [--accents]` — axe-core on every screen of the real app (headless Chrome
  through the demo, serves `dist/`: build first; both looks by default, ~2 min with `--accents`). Each screen must be reached
  (path, demo badge, look) or the run fails. `ui:check run <dir> <step>...` drives it (taps by aria-label/visible text: pointer press, release, click;
  `go:`, `shot:`, `axe:`, `burst:name:button[@ms]` = a second of frames in one contact sheet, from ms after the click) for screenshots and motion checks.
  Outside the Claude Code sandbox (Chrome, a local port). Screens: `SCREENS` in `web/scripts/ui-check.mjs`.
- While iterating on web code run `pnpm --filter web exec vitest run` (seconds); the full `pnpm test` before a commit.
- `cd infra && CDK_DEFAULT_ACCOUNT=123456789012 ADMIN_USERNAME=admin npx cdk synth -q` — synth without an AWS account
- `cd api && DYNAMODB_ENDPOINT=http://localhost:8000 cargo test --features aws --test store_conformance` — `DynamoStore`
  against DynamoDB Local (CI runs it as a service container; without the variable those cases are skipped)

- `pnpm -s coach users | pull <user> | apply <user> <file> [--write]` — any user's training, from the **live** table; edits
  workouts and rotations with the routes' own checks (`api/src/coach.rs`). Follow the skill `coach`.

## Rules
- Run `pnpm test` before every push; all tests must pass. Don't push on a red run.
- New or changed exercise (seed or built-in animation): check its main/helper muscles against standard references.
  Built-in exercises are a catalog in code (`api/seed/program.json` → `library::catalog`): a change reaches every
  user on deploy, except fields they edited themselves (stored as `EXO#<id>`). Seed workouts/rotation are copied
  per user on first sign-in only.

## Gotchas
- Text shown to users goes through `t()` (`web/src/lib/i18n.ts`), a key in both `lib/i18n/en.ts` and `fr.ts` (never a
  literal in a template or a module-level label table: wrap lists of labels in `computed`). Dates/numbers: `date()`,
  `num()` (the app's language, not the browser's). Tests read English (`__tests__/setup.ts`).
- TypeScript is pinned to ~5.9: TS 7 breaks vue-tsc.
- Vue SFC props can't use `VariantProps<typeof cva>`; declare variant unions explicitly.
- Mutating requests need header `x-requested-with: train-track` (CSRF guard).
- Through CloudFront OAC, POST/PUT bodies need `x-amz-content-sha256` (web `lib/api.ts` adds it).
- Local admin password: `.data/admin-password.txt`. Deployed admin (GitHub secret `ADMIN_USERNAME`): created at its first
  sign-in (no DB call at Lambda start) from the GitHub secret `ADMIN_PASSWORD_HASH` (argon2id hash; `pnpm set-admin-password`), no SSM.
- Infra cost target: under $0.05/month. Nothing with a fixed monthly fee (SSM advanced params, Secrets
  Manager, KMS CMKs, NAT, alarms beyond the free 10, provisioned capacity, WAF). Reset all local data by deleting `.data/`.
- Deploys: GitHub Actions (`.github/workflows/deploy.yml`) on push to main, via OIDC into the role from the
  `TrainTrackGitHub` stack (`infra/bin/github.ts`, `pnpm --filter infra deploy:github`, deployed once by hand). The role
  trusts only `deploy.yml`'s job on main: the repo's OIDC subject is customized (`repo`, `context`, `job_workflow_ref`;
  see `deploySubject` in `infra/lib/github-deploy-stack.ts`).
  Repo secrets: `AWS_DEPLOY_ROLE_ARN`, `AWS_ACCOUNT_ID`, `ADMIN_USERNAME`, `ADMIN_PASSWORD_HASH`, `VAPID_PRIVATE_KEY` (rest alerts;
  `pnpm set-vapid-key`, once: a new key drops every device's subscription; absent = no alerts, no worker), `BUDGET_EMAIL` (optional: the
  monthly cost alert's address, an AWS Budget over $1; absent = no budget). AWS credentials are hidden from Claude's sandbox:
  the user runs AWS-authenticated commands themselves. One exception: `pnpm -s coach` (skill `coach`), run outside the
  sandbox; its `--write` only after the user's OK for that change.
- Rest alerts: EventBridge Scheduler is only minute-precise, so a worker Lambda sleeps until the rest ends
  (polls every 10 s, 6 starts/min/user; reserved concurrency 20 each for the API and the worker, account quota 1000). Local dev sends real pushes
  (key in `.data/vapid-key.txt`); the service worker exists only in production builds (`vite build` + preview).
- `pnpm build:api` = cargo-lambda arm64 build (`bootstrap` + `push`) (installed via `pip3 install cargo-lambda`, bundles zig; never
  `brew install zig`, it compiles LLVM for hours).
- Demo mode (`web/src/lib/demo.ts` flag + `lib/demo/*`): `lib/api` answers every call from an in-browser fake backend
  that mirrors the Rust routes. A new or changed route needs its demo twin (`lib/demo/server.ts`). The demo is its own
  chunk: never import `lib/demo/*` statically (`lazy.test.ts`; `pnpm --filter web build` checks the bundle).
- Claude Code sandbox: cargo/pnpm installs and binding local ports need to run outside the sandbox.
