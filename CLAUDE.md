# Train Track

Read `PLAN.md` first: decisions, data model, phases and the **Status** section (what's next).

## Layout
- `api/` Rust (axum). `src/bin/local.rs` = dev server (JSON file store in `../.data/`),
  `src/bin/bootstrap.rs` = Lambda (feature `aws`, DynamoDB + SSM). Shared router in `src/routes/`.
- `web/` Vue 3 + Vite + Tailwind v4 (tokens in `src/styles/main.css`), motion-v, reka-ui.
- `infra/` CDK (ESM, run via tsx). `lib/train-track-stack.ts`.

## Commands
- `pnpm dev` — API (:8787) + web (:5173, proxies /api) and opens the browser
- `pnpm test` — all tests (`test:api` cargo, `test:web` / `test:infra` vitest)
- `pnpm --filter web build` — typecheck + build; `cd api && cargo build --bin local`
- `pnpm --filter web audit:figure` — glitch audit of every animation (draw-order pops, hidden moving limbs); part of `pnpm test`
- `cd infra && CDK_DEFAULT_ACCOUNT=123456789012 npx cdk synth -q` — synth without an AWS account

## Rules
- Run `pnpm test` before every push; all tests must pass. Don't push on a red run.
- New or changed exercise (seed or built-in animation): check its main/helper muscles against standard references.
  Seed changes for already-seeded users go through `MUSCLE_FIXES` + a seed `version` bump (`api/src/library.rs`).

## Gotchas
- TypeScript is pinned to ~5.9: TS 7 breaks vue-tsc.
- Vue SFC props can't use `VariantProps<typeof cva>`; declare variant unions explicitly.
- Mutating requests need header `x-requested-with: train-track` (CSRF guard).
- Through CloudFront OAC, POST/PUT bodies need `x-amz-content-sha256` (web `lib/api.ts` adds it).
- Local admin password: `.data/admin-password.txt`. Reset all local data by deleting `.data/`.
- No AWS account yet: work locally; don't deploy.
- cargo-lambda is NOT installed. `brew install zig` compiles LLVM from source on this Mac (hours), so don't use it.
  Before deploying, install with `pip3 install cargo-lambda` (bundles zig) or `cargo install cargo-lambda` + `pip3 install ziglang`.
- Claude Code sandbox: cargo/pnpm installs and binding local ports need to run outside the sandbox.
