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

## Status (updated 2026-12-11, end of session 2)

- [x] Phase 1 — foundation (a8786c9) + tests (e7f8b9c)
- [x] Phase 2 — data + editor (3a0f135): typed model + validation (`api/src/model.rs`), CRUD for
  exercises/workouts/rotation + `/api/library`, program seeded once from the PDF
  (`api/seed/program.json`: A, B, C, optional D, forearm finisher F; rotation A→B→C→B).
  Web: tab shell, Today, workout editor, exercise library/editor, rotation editor.
- [x] **Phase 3 — tracking.** Waiting on feedback from the user's real sessions.
- [ ] **Phase 4 — animations.** **Next session: keep improving the figures, both the animation and the
  static muscle map.** Don't start on the other 25 exercises until the user approves the figure.
  Status after 2026-12-11 (session 2): the user said the side view is "actually pretty good"; asked to remove the
  hair (done); front view looked uncanny at the crotch and the bent arms blobbed (fixed, not yet re-reviewed by the
  user); hands improved; muscle map improved. Ask what still bothers them before changing more.
  Known weak spots: front view at the bottom of the squat (foreshortened thighs look stubby), hands still mitten-like,
  side view hip line ("bikini line" where the trunk outline crosses the thigh), muscle-map figure is low contrast.
  3D rig (`web/src/lib/rig.ts`): poses are segment angles (0 = down, 90 = forward, `*Out` = to the side);
  cameras side / front / back project the same pose. Torso from cross-sections (`TORSO`), limbs from radius
  profiles (`PROFILES`), everything else from ellipsoids (`ellipsoidPath`, exact projected outline): head
  (cranium, face, chin, nose, ears in `HEAD`, bald), deltoids, traps, pecs, glutes, kneecaps, heel + forefoot,
  palm + fingers + thumb. Parts: `leg-*`, `uarm-*` / `farm-*` (group `arm-*`), `trunk`.
  Drawing (`FigureSvg.vue`): consecutive parts of a group draw as a run with one silhouette outline and one shading
  pass; a part's own outline shows over the others at `edge` opacity (forearm only when in front of the upper
  arm) and fades inside `fade` (front/back: trunk + legs are group `core`, seams fade around the crotch unless the
  thighs come at the camera). `lines` are faint form lines (collarbones, chest, abs, spine, shoulder blades, glute
  folds), hidden where the surface turns away. Muscles are surface patches; their dots fade to an oval (`w`).
  Goblet squat in `web/src/animations/index.ts` (built-ins used when `exercise.animation` is null).
  Exercise page: animation with a Side/Front toggle, and a front/back muscle map (`MuscleMap.vue`).
  To check drawings without a browser: `RENDER_OUT=/abs/out.html VIEWS=side,front pnpm --filter web render:figure`
  (`web/scripts/figure.render.ts`: squat frames per view + three muscle maps), then
  `web/scripts/shot.sh /abs/out.html /abs/out.png` (headless Chrome, outside the sandbox), and look at the PNG.
  - [x] Steps 1–4, session mode (awaiting the user's try-out before history):
    API `GET/POST /api/logs` (`?advance=true` moves the rotation if that workout was due; a repeated
    `startedAt` → 409), `DELETE /api/logs/{id}`, `GET/PUT /api/equipment` (`api/src/tracking.rs`).
    Web: `/session` (`SessionView.vue` + `components/session/*`). The session is kept in localStorage and
    resumes from Today. Prefill (`lib/session.ts`), plate builder (`lib/plates.ts`, pair/single), plates
    sheet (Today → dumbbell icon), 3 s get-ready + countdown for timed items (auto-logs at 0), rest overlay
    with ±15 s / skip, tones + vibration, screen wake lock, finish screen with add-on suggestions.
  - [ ] Get feedback on session mode from the user, then fix what they report.
  - [x] 5. Progression hints (`web/src/lib/progression.ts`), shown on the set screen. Order: reps → tempo →
    unilateral → rest → plates. Tempo, sides and rest aren't logged, so each easy session (effort ≤ 3) at the top
    of the range at the same weight moves one rung; a heavier weight restarts. "Use X kg" applies the next load.
  - [x] 6. History (`web/src/lib/history.ts`): History tab with a month calendar (workout key on session days),
    week streak, the month's sessions, and a session sheet with delete. Exercise page: progress chart (top weight /
    best reps / longest hold per session) and records. Finish screen marks new records (first time doesn't count).
    Logs load capped at 200 (`?limit=200`); page them if history grows past that.

### Notes for the next session
- Session mode has not been seen in a browser by Claude. iOS Safari has no `navigator.vibrate`; the tones are the cue there.
- Phase 2 UI has not been visually reviewed by Claude (no browser tools). The user has used it and
  reported two issues, both fixed (clipped filter chips, theme toggle now flips light/dark each click).
- Port 5173 is often taken by another app on this machine; Vite falls back to 5174/5175.
- Local admin password was reset on 2026-12-10 (see `.data/admin-password.txt`); the user must
  change it on next sign-in. To reset again: stop the API, delete the `USER#admin`/`PROFILE` item
  from `.data/db.json`, restart.
- `cargo build --features aws` needs rustc ≥ 1.94 (aws-sdk); local toolchain is 1.91 →
  `rustup update` before deploying.
- Run `pnpm test` before every push (see CLAUDE.md).
