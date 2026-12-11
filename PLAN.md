# Train Track — Plan

Home dumbbell workout tracker. Single user (seeded admin), slick UI, near-zero AWS cost.

## Decisions

| Area | Choice |
|---|---|
| Frontend | Vue 3 + Vite + TypeScript, Tailwind v4, shadcn-vue (Reka UI), motion-v, PWA |
| Theme | Dark + light (system default, manual toggle), CSS variables |
| Backend | Rust: `axum` on `lambda_http`, one Lambda function, arm64 (`provided.al2023`), built with `cargo-lambda` |
| DB | DynamoDB, on-demand, single table, PITR on |
| Infra | AWS CDK (TypeScript), `us-east-1`, CloudFront default domain |
| Edge | CloudFront → S3 (OAC) for `/*`, CloudFront → Lambda Function URL (OAC, `AWS_IAM` auth) for `/api/*`. No API Gateway, no CORS |
| Auth | Username + password, argon2id. Opaque 32-byte token in `__Host-session` cookie (HttpOnly, Secure, SameSite=Strict); SHA-256 of token stored in DynamoDB with TTL. No sign-up. Admin password generated at deploy → SSM SecureString |
| Units | kg |
| Difficulty | 0–5 slider, green → red gradient |
| Animations | Data-driven SVG rigged figure (joint keyframes + tempo), stylised and polished; front/back muscle map |
| Agent hook | MCP endpoint at `/api/mcp`, API-key auth, writes exercises/workouts as drafts for review |

## Security checklist

- Function URL only callable by CloudFront (OAC + SigV4); S3 fully private
- Response headers policy: strict CSP, HSTS, frame DENY, nosniff, Referrer-Policy, Permissions-Policy
- Login lockout counter per user + constant-time failure path
- CSRF: SameSite=Strict + required `X-Requested-With` on mutations
- Least-privilege IAM (table-scoped), reserved concurrency cap (~5)
- DynamoDB encryption + PITR, S3 block public access + enforce TLS
- Input validation on every route (serde + explicit bounds)

## Equipment (seed)

Assumed: DOMYOS 20 kg dumbbell set (2 dumbbells):
- 2 × 1.6 kg threaded handles, 4 × 0.2 kg spinlock nuts (→ 2.0 kg per empty dumbbell)
- 8 × 1 kg plates, 4 × 2 kg plates

The plate inventory is editable in settings (buy more → add plates). The setup builder only offers
loads you can actually build symmetrically per side, and shows plates per side.

## Data model (single table `pk` / `sk`)

| pk | sk | item |
|---|---|---|
| `USER#<u>` | `PROFILE` | password hash, failed-login count, lock-until, settings, equipment inventory |
| `SESSION#<sha256>` | `SESSION` | userId, expiresAt, `ttl` |
| `APIKEY#<sha256>` | `APIKEY` | userId, label, createdAt (agent hook) |
| `USER#<u>` | `EX#<id>` | exercise: name, description, cues, muscles {main, helps}, tracking (`reps` / `time` / `perSide`), animation JSON, status (`active`/`draft`) |
| `USER#<u>` | `WO#<id>` | workout: name, notes, blocks[] (superset groups of {exerciseId, sets, repMin, repMax, durationSec, tempo, restSec}), status |
| `USER#<u>` | `ROT` | rotation `[A, B, C, B]` + pointer |
| `USER#<u>` | `LOG#<iso>` | session: workoutId, startedAt, endedAt, entries[] {exerciseId, sets[] {reps, durationSec, weightKg, setup {platesPerSide[]}, difficulty 0–5, side}} |

## Seed content

Workouts A (push), B (legs + core), C (pull), rotation **A → B → C → B**.
Tracked too: warm-up bike, finishers (plank, bike intervals, side plank), forearm finisher block
(wrist curl, reverse wrist curl, wrist rotations, hammer tilts, farmer hold, gripper) attached after A and C.

## Features

- **Today**: next workout in rotation, big Start
- **Session mode**: superset-by-superset flow, prefilled last weights/reps, tap-to-log, auto rest timer + haptics,
  difficulty slider, countdown for timed items, plate builder per set
- **Progression hints** (from the PDF order): add reps → slow tempo → unilateral → cut rest → add plates
- **History**: per-exercise charts, session calendar, PRs
- **Editor**: create/duplicate/reorder workouts, regroup supersets, edit targets/cues/animation
- **Agent**: MCP tools `list_exercises`, `get_workout`, `get_animation_schema`, `create_exercise`, `update_workout` → drafts

## Animation system

- Rig: pelvis root, spine, neck/head, shoulders/elbows/wrists, hips/knees/ankles (L/R), dumbbell attached to hand
- Exercise JSON: `view` (`side`/`front`), `props` (`dumbbell`, `bench`, `chair`, `wall`, `bike`), `keyframes[]` of joint angles,
  `tempo` {down, pauseBottom, up, pauseTop}
- Renderer: forward kinematics → capsule limbs with gradients, depth (far limbs dimmed), floor contact shadow,
  eased interpolation driven by tempo, motion trail on the working hand, muscle-glow pulse on the main muscles
- Muscle map: front/back body SVG, main = strong accent, helps = soft accent

## Repo layout (pnpm workspace + cargo)

```
web/      Vue app
api/      Rust lambda (axum)
infra/    CDK app
shared/   JSON schemas (animation, workout) used by web + MCP validation
```

## Phases

1. Foundation: repo, CDK stack, Rust API skeleton, auth, admin seed, deploy pipeline
2. Data: exercises/workouts CRUD, seed A/B/C, editor
3. Tracking: session mode, logging, rest timer, plate builder, history + charts
4. Animations: rig renderer, keyframes for every seeded exercise, muscle map
5. Agent: MCP endpoint, API keys, drafts review
6. Polish: PWA, haptics, motion, empty states, a11y

## Prerequisites

- `cargo-lambda` (+ `zig` for cross-compiling to arm64 Linux)
- AWS credentials for `us-east-1`, CDK bootstrap (`npx cdk bootstrap aws://<account>/us-east-1`)

## Status (updated 2026-12-10)

- [x] Phase 1 — foundation (commit a8786c9)
- [ ] **Next: Phase 1 tests** — agreed scope:
  - Rust: auth unit tests (hash/verify, token, cookie parse, sliding expiry, 180-day cap, lockout,
    unknown-user path, revoke on password change); router tests via `tower::ServiceExt::oneshot`
    with an in-memory store (CSRF, bad bodies, 401/429, `cache-control: no-store`); a shared
    `Store` conformance suite (TTL, CreateOnly, prefix query) run against FileStore
  - Web: Vitest + Vue Test Utils for `lib/api.ts` (CSRF + `x-amz-content-sha256`), auth store,
    router guards, theme
  - Infra: CDK `assertions` on security properties (Function URL AWS_IAM, S3 block public,
    OAC, CSP/HSTS headers, Lambda IAM scoped to table)
  - Root `pnpm test` running all three
- [ ] Phase 2 — data + editor (then each later phase ships with its own tests)
