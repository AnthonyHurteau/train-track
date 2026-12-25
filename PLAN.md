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
| Auth | Username + password, argon2id. Opaque 32-byte token in `__Host-session` cookie (HttpOnly, Secure, SameSite=Strict); SHA-256 of token stored in DynamoDB with TTL. No sign-up. Admin (GitHub secret `ADMIN_USERNAME`) created at its first sign-in from an argon2id hash (GitHub secret `ADMIN_PASSWORD_HASH`), changed at first sign-in |
| Units | kg |
| Difficulty | 0–5 slider, green → red gradient |
| Animations | Data-driven SVG rigged figure (joint keyframes + tempo), stylised and polished; front/back muscle map |
| Agent hook | MCP endpoint at `/api/mcp`, API-key auth, writes exercises/workouts as drafts for review |

## Security checklist

- Function URL only callable by CloudFront (OAC + SigV4); S3 fully private
- Response headers policy: strict CSP, HSTS, frame DENY, nosniff, Referrer-Policy, Permissions-Policy
- Login lockout counter per user + constant-time failure path
- CSRF: SameSite=Strict + required `X-Requested-With` on mutations
- Least-privilege IAM (table-scoped), reserved concurrency caps (20 for the API, 20 for the push worker)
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
| (code) | | **built-in exercises**: the catalog in `api/seed/program.json` (`library::catalog`), the same for every user, shipped with each deploy; their animations are code too (`web/src/animations`) |
| `USER#<u>` | `EXO#<id>` | a user's edits to a built-in: `{fields: {only the changed editable fields}, updatedAt}`; gone when it matches the catalog again or on Reset |
| `USER#<u>` | `EX#<id>` | the user's own exercise: name, description, cues, muscles {main, helps}, tracking (`reps` / `time` / `perSide`), animation JSON, status (`active`/`draft`) |
| `USER#<u>` | `WO#<id>` | workout: name, notes, blocks[] (superset groups of {exerciseId, sets, repMin, repMax, durationSec, tempo, restSec}), status |
| `USER#<u>` | `ROT` | rotation `[A, B, C, B]` + pointer |
| `USER#<u>` | `LOG#<iso>` | session: workoutId, startedAt, endedAt, entries[] {exerciseId, sets[] {reps, durationSec, weightKg, setup {platesPerSide[]}, difficulty 0–5, side}} |

## Seed content

On first sign-in each user gets the workouts and rotation below (their own data from then on). The
exercises are not copied: they are the built-in catalog.

Workouts A (push), B (legs + core), C (pull), rotation **A → B → C → B**.
Tracked too: warm-up bike, finishers (plank, bike intervals, side plank), forearm finisher block
(wrist curl, reverse wrist curl, wrist rotations, hammer tilts, farmer hold, gripper) attached after A and C.

## Features

- **Today**: next workout in rotation, big Start
- **Session mode**: superset-by-superset flow, prefilled last weights/reps, tap-to-log, auto rest timer + haptics,
  difficulty slider, countdown for timed items, plate builder per set
- **Progression hint**: "go heavier" only (the PDF's reps → tempo → unilateral → rest ladder was dropped: not useful)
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
5. Agent: `coach` (CLI + skill, in this repo). The MCP endpoint, API keys and drafts are shelved (`PHASE5.md`)
6. Polish: PWA, haptics, motion, empty states, a11y, clear client state on logout

## Prerequisites

- `cargo-lambda` (+ `zig` for cross-compiling to arm64 Linux)
- AWS credentials for `us-east-1`, CDK bootstrap (`npx cdk bootstrap aws://<account>/us-east-1`)

## Status (updated 2026-12-24, session 27)

**Next session, start here:**
1. No weight + ab wheel (below): the user approved the three animations (2026-12-24) and pushes; check that deploy run is
   green. Before it, everything up to `2c86bc1` was deployed (2026-12-23, green).
2. **On hold, the user's call (2026-12-24)**: the first training review with hints (skill `coach`, section Hints). They want
   more logged results first: don't start it until they ask. Then: `! aws sso login --profile train-track` from the
   user, and their OK before `--write`. The API that reads hints is live.
3. Closed: the difficulty slider (worked fine in the user's 2026-12-23 session); `ui:check axe --accents` rerun (the user
   doesn't want it); phases 4 (animations) and 6 (polish), approved 2026-12-22.
Phase 5 (MCP) is shelved: don't start it.

**What session 27 did (2026-12-23):**
- Eight catalog exercises with animations: glute bridge, single-leg glute bridge, hip thrust, incline push-ups, reverse
  crunch, hollow hold, bird dog, side-lying leg raise. The chair prop can be a bench (`width`, `back: false`).
- Workouts: optional `fr { name, focus, notes }`, shown in the app's language (`lib/workout-text.ts`); a field edited in
  the app reads as typed in every language.
- `coach apply` takes `equipment` (same checks, version guard, rehearsal and backup).
- Knees: rounded kneecaps (they spiked on bent knees), straight legs in one piece, no jump mid-rep.

**Then (2026-12-24):**
- **No weight** for a dumbbell exercise: first in the picker, logged as `weightKg: 0` (absent still means none was logged),
  carried to the next rounds and sessions; off the weight and volume charts; a coach's hint may ask for 0.
- **Ab wheel**: rollout (kneeling), standing rollout, plank on the wheel. Prop `wheel: true` (`wheelPieces` in `rig.ts`), its
  spokes turning with the distance rolled. Muscles per the EMG studies of the Power Wheel (PubMed 16649890, 20436242).

**What session 26 did:**
- **Set panel dead to touch** (reported as "the difficulty sliders can't be modified"): a tap on "How to" whose scroll
  was cut short (swiped back) left the tab on "How to" with the Set panel on screen but `inert`; Log still worked.
  `SwipeTabs`: a finger takes over, and a scroll that stops short settles where it is. The slider alone was never
  found broken (a real finger on every kind of set: `ui:check run <dir> … slide:Difficulty@0.9`).
- **Coach hints**: `hint { text, weightKg?, since }` on a workout's item, shown as "From the coach" instead of the app's
  hint; one with a weight ends once logged at it, one without stays until changed. Removable in the workout editor.
- The app's hint reads the last session done the same way (reps or time): the circuit no longer hides "go heavier".
- A hint's weight that only one bell can make switches the picker to one dumbbell (it snapped to a pair's weight).
- Time chart: ticks 5 s apart (they repeated), "0:45" not "0:45 s".

**What session 25 did:**
- **Deploy role fixed**: the tightened trust (`b692613`) had never reached the AWS account (`deploy:github` stops
  without a TTY to approve; the user's default profile is another account). Run it as
  `AWS_PROFILE=train-track pnpm --filter infra deploy:github`. CloudTrail confirms `deploySubject`'s form is what
  GitHub sends. First deploy since "French, part 3d" (2026-12-19): run 50951900689, green.
  Its `cdk gc` step had failed quietly (no `ADMIN_USERNAME` in its env): fixed, works since run 50955554294.
- Dependabot PR #1 merged (`abed3cc`), its deploy green (configure-aws-credentials v6 signs in fine).
- Sets start from last time's difficulty too (was always 3); a weight changed in a round carries on to the next
  rounds of the session (`startFrom`, `lib/session.ts`).
- Timed dumbbell sets (farmer hold, the circuit) log a weight too: the picker sits under the timer.
- `Store::query_keys` (account delete); a bounded `query_last` page takes one query, not two.
- **Phase 5 (MCP) shelved** by the user: too much for a handful of known users. Instead `coach`: an agent in this
  repo reads any user's training and edits their workouts and rotations (`api/src/coach.rs`, the skill
  `.claude/skills/coach`), with the owner's AWS sign-in. `PHASE5.md` is kept in case it comes back.
- The old log groups without retention are deleted; the `TrainTrackGitHub` one keeps 30 days (set by hand).
- French `workout.inSession` checked with the user: "abandonner" matches the Discard button. OK as is.

**Start of next session (handoff, end of session 21, a short one):**
0. Deploy of session 19 went green. Sessions 20–21's commits (up to `1712b73`) were not pushed at the end of
   session 21 (the user pushes): check `git status` / the deploy run first.
   Session 21: the review of part 2's last files (history, sign-in, admin, shell) + its fixes (`1712b73`),
   `VIEW_LABEL` removed. Session 22: French (a)–(e) done; second full review done, findings below (F–I). **Next: REVIEW-2.md batches 1–4, then phase 5.**
1. **Pushes are the user's**: commit only, never `git push`.
2. **Now: French (roadmap step 5), in progress.** Done in sessions 20–21:
   - Timed sets no longer auto-log when the timer ends (the user's ask): the Log button pulses, "Time's up" is said.
   - Part 1 (`2119683`): `lib/i18n.ts` (`t(key, vars)`, `{name}` values, plural `{one, other}` by `vars.count ?? vars.n`,
     `num`/`date`/`list` via Intl in the app's language; device language until chosen in Settings → Language;
     `tt-lang` + the account's `language` preference (API + demo twin); `<html lang>` pre-paint in `theme-init.js`).
     Messages: `lib/i18n/en.ts` (reference) / `fr.ts` (typed to the same keys; `i18n.test.ts` checks plural forms and
     `{values}` match). Tests read English (`__tests__/setup.ts` pins the device to en-US, resets before each test).
     `ui:check`/screenshots launch Chrome in English (`--fr` for French runs).
   - Part 2 (the next commit): every screen and component's text (~620 keys). Where `t` is the training store (or a
     template loop var) i18n's `t` is imported as `tr`. Label tables became functions/computeds (`muscleLabel`,
     `groupLabel`, `MUSCLE_GROUPS` by id, `difficultyLabel`, `staleMessage()`, accents `accent.<id>`). Dates/numbers
     use the app's language (were `undefined` = browser's). Terms: workout = séance, set = série, rep = rép., round =
     tour, rest = repos, cue = consigne, plates = disques, dumbbell = haltère, handle = poignée.
     Reviewed by subagents, all of it (session 21: history, sign-in, admin, shell; findings fixed: "1 set",
     "1 session"/"1 minute", percent in the app's language, shorter French "vs semaine dernière", admin wording).
   - (a) API messages (session 22): `Msg { code, vars, text }` (`api/src/msg.rs`) in `BadRequest`/`InUse`; error
     bodies add `reason` + `vars`. A code for what a user can hit; `"…".into()` = `invalid` (malformed requests:
     the web shows the caller's fallback). Web: `errorText(e, fallback)` (`lib/api.ts`) everywhere an error is
     shown, messages `api.<code>` (lists via `list()`, `field` by `api.field.*`, `block` → "Block n: …");
     `api-errors.test.ts` checks every Rust `Msg::new` code and the demo's have words. A new refusal: `Msg::new`
     + `api.<code>` in en/fr + the demo twin.
     A session left open over 6 h (the API's longest) ends at its last logged set (`sessionEnd`, `lastSetAt` in
     the active session; one from before it: at 6 h); a device clock > 5 min fast still gets `log_time`.
   - (c) done (session 22): the demo's program in French for a French visitor (`lib/demo/seed-fr.ts`, applied at
     `freshState`; then kept as made, like an account's data), a French PWA manifest twin (`manifest.fr.webmanifest`,
     picked by `theme-init.js` and `i18n.ts`), WeeklyVolume's peak label via Intl compact ("1.2K" / "1,2 k").
   - (b) done (session 22): **Québec French** (the user's choice; hockey players). Built-ins carry `fr` in
     `program.json`; the API serves `fr: {name?, description?, cues?}` on built-ins, minus fields the user edited;
     the web shows `shownName/shownDescription/shownCues` (`lib/exercise-text.ts`); search matches shown + English;
     editing in French saves untouched fields as the catalog's English (`inputToSave`, no spurious edit). Known
     edges: typing the catalog's English while in French records no edit; a stale-save retry resends the old
     base for untouched fields (as before). Punctuation (OQLF): no-break space before ":" and inside « », none
     before ; ? ! (tests check `fr.ts` and the catalog).
   - (d) done (session 22): `ui:check --fr` maps English step labels and `aria-label` selectors to French through
     en.ts/fr.ts; axe clean, 44 screens, English and French (`--accents` not rerun). Tempo bars no shorter than
     their label (`min-w-max`).
   - (e) seed workouts are per-user data: kept as typed (English) for real accounts.
   French: done. Ask on the phone: wording/lengths on every screen, the catalog names (Développé épaules,
   Tirage, Écartés inversés, Marche du fermier, Inclinaisons des poignets, Hand grip).
   Then phase 5.
   Small leftovers: `t()` has no fallback for a key missing from both files (the types prevent it).
   Ask on the phone once deployed: the timed set now waits for Log (difficulty first); French (Settings → Language)
   on every screen, lengths/wrapping; dates in French.
3. **Store primitives** (session 17, use them for any new write): `Store::put_when(item, &[Cond])` and
   `Store::update(pk, sk, Update)` (SET/REMOVE/ADD, conditions `Exists`/`Missing`/`Is`/`Below`, `Cond::unchanged`
   = "as I read it"; ALL_NEW). Never read-then-`Overwrite` a shared item. Read-change-write of a whole document:
   a `rev` like `Library::change_rotations`. Races are tested by `Interleave` in `api/tests/races.rs` (another
   write right before a chosen operation). The DynamoDB backend is only compiled (`cargo check --features aws`),
   not run: no local DynamoDB.
4. **Visual checks:** `web/scripts/ui-check.mjs` (see CLAUDE.md): steps are taps (press, release, click);
   `burst:name:button@ms`, `burst:name:js=<code>`. The axe sweep: 44 checks, clean at the end of session 16
   (`--accents` not rerun; session 17 changed only the admin sheet's reset row: disabled for the built-in admin
   when you're someone else). For speed: the reviewer in the background while starting the next piece.
5. Known, still open (minor): with >5 parallel wrong guesses racing the owner's right one, the lane can
   lock right after the owner signs in (accepted). Push `subscribe` overwrites its own item (keyed by the
   device's endpoint: nothing of another device's to lose; the 10-device cap is soft under parallel subscribes).
   The demo counts key/name length in UTF-16 units (Rust: chars). The "no mock" warning of the offline test
   fetch isn't shown by vitest's output.
6. **Session 18 (before B15–B19, the user's asks; reviewed by a subagent, its 4 findings fixed):**
   - Per-side timed exercises (side plank…): after the first side the timer waits (idle on side 1, "Switch sides,
     then tap start", "Start right side"), then its own 3 s lead (`TimedSet.vue`). Ask how it feels on the phone.
   - Weekly goal: a step within the 600 ms wait is saved on sign-out (`flushGoal`), on going to the background
     (queued, keepalive) and on `pagehide` (`sendNow`: sent in the same call, body hashed ahead, skips the queue).
   - Stale saves (optimistic concurrency): PUT /exercises/:id, /workouts/:id, /equipment take the body's
     `updatedAt` (when sent) as the version the edit began from: not the stored one = 409 `stale`
     (`Versioned` extractor, `check_base`); the write is conditioned on what was read (`put_*_over`,
     `save_edits(.., seen)`: a revert to the catalog writes an empty set, not a delete, to stay conditional);
     versions only go up (`next_version` = max(now, read+1)); equipment never saved = version 0. Web: editors
     send the version they started from; on stale the store reloads and the editor says "Changed on another
     device… Save again to keep your version." Demo twin too.

**Second full review (session 22, before phase 5): 4 reviewers (API, web data + demo parity, web UI, infra/CI/PWA).**
No high-severity finding; session-16 fixes hold. **Details, fixes, tests and the start prompt: `REVIEW-2.md`** (batches
1–4 can run in parallel; batch 5 = phase-5 design input). Tick items here as they land.
- **F. Data loss / production breaks:**
  [x] F1 ✓ `DynamoStore::query` with an empty prefix (`users::delete`, `query(&pk, "")`) sends `begins_with(sk, "")`:
  DynamoDB refuses an empty key value → deleting an account 500s in production (memory store accepts it).
  [x] F2 account delete: `PROFILE` goes mid-way (sk order) and the retry 404s at `profile()`; leftovers (`SEED`,
  `PUSH#`, `WO#`…) carry over to a new account of the same name (no seeding, the old devices get its alerts).
  Delete profile + registry last, retry from the registry item, delete in batches (10 s Lambda timeout).
  [x] F3 a log naming one of the user's own exercises deleted meanwhile is refused (`routes/tracking.rs` `has_exercise`):
  every save fails, Discard loses the sets (web side too: ExerciseView's delete guard ignores the active session's plan).
  Accept any valid id (logs already outlive deleted exercises); demo twin.
  [x] F4 `lib/plates.ts` `buildable()` is exponential: 2.7 s for 7 sizes × 20 plates (WeightPicker, progression hint,
  EquipmentSheet per tap) → subset-sum DP over per-side weights + a perf test.
  [x] F5 Sign out is one tap in the session header's menu and throws the workout away (`auth.ts` removes ACTIVE_KEY):
  confirm first while a session is active.
  [x] F6 sign-out offline/5xx leaves the server session (HttpOnly cookie) valid: the next online load signs the account
  back in (shared device). Keep a signed-out flag, retry the logout before trusting `/auth/me`.
  [x] F7 `finish()` takes any 409 as "already saved": another log in the same second drops this session → a distinct
  code (or compare workoutId).
- **G. UI / a11y / i18n / motion:**
  [x] G1 WorkoutView.vue:143 English literal ("A session of this workout is in progress…"); `lib/rotations.ts:20`
  "Rotation n" literal; ExerciseAnimation `{{ b.sec }}s` not via `num()` (0.5s → 0,5 s).
  [x] G2 focus lost when the focused control is disabled/swapped: TimedSet Play/Pause (two v-if buttons), Stepper
  ends, session Previous, HistoryView next month, move up/down (SessionEditSheet, RotationSheet, WorkoutView).
  [x] G3 reduced motion: Sheet slide, CSS Transition/TransitionGroup translate/scale (plan/edit sheets, WorkoutView,
  RotationSheet, PlateStack, save bars), LineChart draw (and its dasharray cut past 2000 px), play/pause button
  that does nothing under reduced motion.
  [x] G4 ExerciseAnimation pause/resume jumps (start from Date.now(), paused time not subtracted).
  [x] G5 TextField errors not tied to the input (aria-invalid/aria-describedby); RotationSheet move/remove labels
  don't name the workout; "next" workout shown by colour alone (Home, Workouts); save-bar status not announced.
  [x] G6 new workout/exercise: Discard (and Back) ask twice / with nothing typed; cue list keyed by index (wrong row
  animates); delete/reset errors not cleared on reopen; a day with two sessions opens only the first; timed-only
  session sheet shows "0 reps · 0 kg"; session Plan button 26 px.
  [x] G7 a fast double tap on Log in a superset logs the next item with its prefill — kept as is (user's call, session 23).
  [x] G8 perf: the 1 s session clock re-renders the whole SessionView; RestOverlay re-renders per frame.
- **H. API / demo consistency, limits (phase-5 prep: MCP clients send what the forms never did):**
  [x] H1 `Strict` refuses server-set fields sent with their default (`builtIn: false`, `edited`, `fr: null`,
  equipment `updatedAt: null`); `Versioned`'s null branch can't apply to i64 `updatedAt`.
  [x] H2 refusals a user can hit that are `invalid` or not our JSON at all: push service not known, log 1–64 entries
  vs workouts up to 24×8, plates per side ≤20 vs inventory 100, the 256 KiB body limit = MAX_LOG_BYTES (plain 413
  before `log_large`), plain `axum::Json` bodies (login, password, admin, push subscribe) → axum's text errors.
  Web: refuse plan edits past 64 entries / 600 sets.
  [x] H3 `GET /logs` has no byte budget (500 logs × 256 KiB > Lambda's 6 MB).
  [x] H4 a rotation PUT takes the client's pointer (an older page puts the pointer back) → keep the stored one unless
  the order changed, or a rev.
  [x] H5 DynamoDB vs memory: an expired-not-yet-deleted lockout item keeps its count (`add` without Exists).
  [x] H6 demo looser than the API on exercise/workout bodies (unknown fields, Exercise/Workout::validate limits,
  per-item reasons with `block`).
  [x] H7 web small: Duplicate can make a 4-char key ("AB10"); `clearAlarm` sends nothing before `alertsOn` is
  known (stray alert after a reload); two tabs overwrite each other's session (no `storage` listener);
  `readActive` doesn't check `done`/`plan` types.
  Accepted: delete-vs-save "in use" race (rare; tolerate dangling ids on read if it shows up).
- **I. Infra / CI:**
  [ ] I1 phase-5 design input: `/api/*` is Lambda OAC (body hash required, Authorization overwritten, CSRF header):
  an MCP endpoint needs its own CloudFront behavior/origin (no fixed fee) and its own auth; shares the 20 slots.
  [x] I2 OIDC trust = any workflow on main (comment/PR-target workflows too): customize the subject with
  `job_workflow_ref`, trust deploy.yml only — before any GitHub-side agent workflow.
  [x] I3 sw.js uploaded with index.html in one unordered sync (a new worker can precache the old shell → blank
  offline launch); `page()` returns non-ok responses instead of the cached shell.
  [x] I4 log groups without retention (BucketDeployment, auto-delete provider); API before web upload
  (`shell.node.addDependency(fn)`); `rust-toolchain.toml`; dependabot for actions; infra test gaps (SourceArn,
  IAM invoke scope, retention, `/api/*` origin request policy, SPA rewrite only on the default behavior).
  [x] I5 DynamoDB Local conformance run in CI (free): `DynamoStore` has never run (would have caught F1, H5).
  Cost note: the push worker is billed while it sleeps (~11 GB-s per 90 s rest; free tier covers it; ~$0.045/month
  at 300 rests without it).

**Full-codebase review (session 16, roadmap step 4): findings, fixed group by group (a commit + reviewer each).**
Checked against the code where marked ✓; the rest as the reviewers reported them.
- **A. Daily-use bugs (web):**
  [x] A1 ✓ a session follows its saved workout (`training.ts` `plan`), logged sets are by step index: editing the
  workout mid-session misattributes them; deleting it discards the session → freeze the plan at `start()`.
  [x] A2 ✓ a paused timed set logs the target (`SessionView` `log()`: `elapsed()` only while running).
  [x] A3 ✓ empty confirm password passes (`PasswordView` `mismatch`).
  [x] A4 ✓ `rest-alerts` `armed` starts null: after a reload/return to /session, skip/−15 s don't clear the alarm.
  [x] A5 no 401 handling: a revoked/expired session leaves every call failing, /login unreachable.
  [x] A6 `/auth/me` failing offline (or 5xx/429) = signed out: the PWA offline can't resume a workout.
  [x] A7 `loadLogs` sets `logsLoaded` when it drops a load (session 16 regression): Today/records see one session.
  [x] A8 ✓ `ExerciseAnimation` `start = performance.now()` vs `useClock` `Date.now()`: the rep starts anywhere.
  [x] A9 History tab change scrolls to top (`scrollBehavior` on a query-only change).
  [x] A10 Equipment: a cleared number is `''` (pair weights concatenate, Save rejected).
  Left from A1 (done in group B): a workout deleted on *another* device mid-session still discards the session here (`SessionView`
  mount check, `finish()` needs the workout, and the API refuses a log of an unknown workout): a server change
  (accept a log with its own key/name) — with group B.
- **B. API concurrency / security** (most: read then whole-item Overwrite; fix in the store: conditional puts,
  UpdateItem of the changed fields, atomic ADD):
  [x] B1 login/reset/disable/password change race on the profile (a disable or reset undone by a login in flight).
  [x] B2 lockout counters (user + device) read-increment-overwrite: ~20× the guesses with 20 Lambdas.
  [x] B3 session renewal re-creates a revoked `SESSION#` (its pointer gone: unrevocable) → condition exists.
  [x] B4 ✓ any admin can reset the built-in admin's password (`users::reset_password`): take-over.
  [x] B5 wrong current password on change: not counted (online brute force with a session).
  [x] B6 `mustChangePassword` only enforced by the UI. B7 `disabled` not checked by `CurrentUser`.
  [x] B8 unknown users never lock (enumeration by 429; an extra PutItem's timing). B9 `verify_dummy` lazy hash (both done).
  [x] B10 a log saved but the rotation not advanced (lost response → 409 → never advances) → idempotent advance.
  [x] B11 the worker's alarm take and `clear_alarm` overwrite a newer alarm (+15 s at the very end).
  [x] B12 the 6 starts/min limit isn't atomic (parallel PUTs fill the 20 worker slots).
  [x] B13 preferences merge unguarded across devices; B14 a rotation PUT puts back a stale pointer (both done).
  [x] B15 no caps on own exercises/workouts (/library past Lambda's 6 MB), B16 a log can pass 400 KB (500).
  [x] B17 push 401/403 (old VAPID key) not treated as gone; B18 sends can overrun the worker's timeout.
  [x] B19 dead: `Rotations::uses` (tests only), `Waker::wake` `at` unused.
  **Third B commit (session 18): B15–B19.** Caps (`model.rs`): 200 own exercises, 60 workouts, and the library
  (exercises + workouts as JSON, quotes/backslashes counted twice: the Lambda response escapes them again) at most
  4 MiB (`within_budget` on every exercise/workout save; a save that doesn't grow it passes even over it). A log:
  at most 600 sets and 256 KiB of JSON. Push: 401/403 = gone (a broken key of ours would drop every device: the
  app re-sends its subscription at its next start); every device is sent to at once, each within min(10 s, the
  invocation's deadline − 1 s). Demo twin for the caps. Group B is done.
  **Done so far (session 17, first B commit):** the store has `put_when(item, &[Cond])` and `update(pk, sk, Update)`
  (UpdateItem: SET/REMOVE/ADD + conditions `Exists`/`Missing`/`Is`/`Below`, ALL_NEW; an expired item is missing), in
  the memory, file and DynamoDB stores (conformance tests). Login: the attempt is counted *before* the password check
  (`auth::lockout`, refused while locked in the same step), then only the sign-in fields, conditioned on the hash and
  `disabled` read; the device and session are made, then the profile is read again (a reset/disable meanwhile: both
  removed). Reset/disable/password change write their fields only; renewal needs the session to exist; the worker
  takes its own token only, a clear removes the token only; alarm starts are an ADD below the limit; preferences an
  update of the fields sent; rotations `Library::change_rotations` (a `rev`, retried). B14 done too. Races played out
  exactly in `api/tests/races.rs` (`Interleave`: a write of someone else's right before a chosen operation). The
  worker's IAM: UpdateItem instead of PutItem. Known, accepted: with >5 parallel tries racing the owner's right one,
  the lane can lock right after the owner signs in.
  **Second B commit (session 17): A1 leftover, B5–B10.** A session keeps its workout's letter and name
  (`workoutKey`/`workoutName`): deleted meanwhile, it goes on and is logged under them (the API and the demo accept a
  log of a missing workout with a valid key/name). A wrong current password on change counts on a lock of its own
  (`PWCHANGE`, not the sign-in's: strangers can't block it, typos don't lock sign-in).
  `CurrentUser` reads the profile: gone/disabled = the session ends (401); `mustChangePassword` = 403
  `password_change_required` but for `/auth/*`, `/preferences` and `GET /push` (and the web never unsubscribes on a
  failed key fetch). Unknown names lock too (`NOUSER#<name>`/`LOCK`,
  1-day ttl). A fixed dummy hash. A retried log moves the rotation on if the first didn't, once (`advancedBy` on the
  ROT item, the last 20), only if the stored log is that workout's. Next in B: B15–B19.
- **C. A11y / motion:**
  [x] C1 a wrong sign-in remounts the form (`:key="shake"`): focus lost, keyboard closes.
  [x] C2 finishing: the status region mounts filled (not said), focus falls to body; focus SessionDone's h1.
  [x] C3 reduced motion ignored outside the session (Home, History, Workouts, Admin, nav pill, Login) →
  `MotionConfig reduced-motion="user"`.
  [x] C4 radio groups (WeightPicker, Segmented, Home rotation switcher): every option a Tab stop, no arrows.
  [x] C5 switches "disabled" by `pointer-events-none` only (AdminView, UserMenu): Tab+Space still toggles.
  **Done (session 18, one commit):** Login shakes in place (imperative `animate`, none under reduced motion),
  focus back in the cleared password. One `role="status"` always mounted in SessionView (saving), the save error
  a `role="alert"`, SessionDone focuses its h1. `<MotionConfig reduced-motion="user">` in App.vue (transforms and
  layout jump, fades stay; imperative `animate()` calls check it themselves). `lib/radio.ts`: one Tab stop,
  arrows/Home/End (Alt/Ctrl/Meta left to the browser); Home's rotation switcher is `manual` (arrows move focus,
  Enter/Space chooses: one save, not one per key; a superseded failure isn't shown). `Switch` `disabled` =
  `aria-disabled`, kept focusable. Alerts refused: focus to the note that replaces the switch. axe: 44 clean
  (one earlier run flagged 2 screens, unseen, not reproduced in two reruns). E9's "doesn't assert the POST": done.
- **D. Perf / phase-5 prep:**
  [x] D1 the How-to animation: ~12 ms a frame on desktop (trail lays out the figure 16×, muscle regions rebuilt).
  [x] D2 a malformed custom animation crashes ExerciseStage: validate keyframes (web `animationFor` + Rust).
  **Done (session 18):** D2: `animations/validate.ts` `isAnimationSpec` (a bad one: the built-in is drawn) and
  `model.rs` `animation_spec` (refused on save), the same rules (every field the renderer reads, enums, bounds
  ±1000, 1–64 keyframes, unique views; unknown fields kept); demo twin. D1 (node, per frame): the trail places the
  bells from `placementFor` (split out of `figure()`) instead of 16 layouts, 5.9 → 0.09 ms; muscle regions 6.2 →
  3.1 ms (`limbSurfaceAt`/`torsoSurfaceAt`: the limb frame once, the profile once per height; hull points placed
  only when needed). Output byte-identical before/after (every built-in × 5 views × 3 depths).
- **E. Small / tests / dead code** (all done, session 19, one commit, two reviewer passes, findings fixed):
  [x] E1 SessionSheet delete error carries over; E2 WorkoutView duplicate fails silently; E3 ExerciseView Back can
  leave the app; E4 a late history load re-prefills the draft (wipes entries, resets a hold); E5 no progress glint
  at an add-on's start; E6 records only over the newest 200 logs; E7 `library.load()` can overwrite a local edit.
  [x] E8 demo vs API: prefs enums, `POST /logs` validation, rotation name/cap/id, equipment plates, `limit=abc`.
  [x] E9 tests: every seed exercise has an animation; the figure audit covers gripper/bike props; ui:check
  `workout-edit`, `exercise-edit`, `menu`, `progress` have a `sel`. [x] E10 dead code.
  **Done (session 19):** E4: the set refills from a late history only if untouched (a pointerup/keydown in the set
  panel; a touch scroll ends in pointercancel) and the timer never started. E6: `GET /logs?before=<log id>` (the
  store's `query_last` takes a `below` bound; DynamoDB: `sk BETWEEN prefix AND bound`, the bound dropped); the web
  loads 200, then pages of 500 in the background (`logsAll`; a failed page resumes at the next `loadLogs()`; a log
  deleted meanwhile stays gone); the done screen's records wait for `logsAll`. E7: an `edits` counter in the library
  (a load answered after a change here asks again; `setRotations` for a saved session's). E8: the demo checks
  bodies as the API does (unknown fields, `validate` rules), and the API's bad `limit` is a JSON 400.
  E9 found two real bugs: Edit on an exercise threw (`structuredClone` of the store's proxy, since phase 2) and so
  did going back to a logged set (nested proxy): `copyData` (lib/utils) for both; the audit found the bike's cranks
  and pedals popping round the turn: now layered by their own leg (`Bell.layer` `leg-l`/`leg-r`, by the legs'
  depth gap). Two bike cases are EXPECTED in the audit (the far leg in 3/4, the far crank behind the seat tube).
  axe: 44 screens clean (both looks).
- Clean: infra and CI (no regressions since session 13; cost, CSP, OIDC, pinning, deploy gated on tests).

**Session 16 (done; roadmap step 3, polish, is finished):** each task reviewed by a subagent, findings fixed.
- **End of a rest** (`RestOverlay.vue`): at zero the ring refills, "Go" replaces the clock, a bloom and a wave,
  `cue.go` (two taps then a long one, two tones), then after 720 ms the screen opens onto the set (scales up as it
  fades); the set behind recedes during the rest and comes forward; the Log button pulses once (`ready`). Skip:
  drops away, `cue.skip`; ±15 s `cue.nudge`, ignored once going. A rest already over at mount ends (the watch is
  immediate). The overlay is keyed by step index (a −15 s clamping at zero shifted the old key: a remount at "Go").
- **Finishing a workout** (`SessionDone.vue`): medal with a self-drawing check, bloom + wave, `cue.finish`; stats
  count up (`ui/CountUp.vue`, the value in sr-only text); rows stagger in; each new record: a row wash, a badge pop
  (from its left edge), a glint (`.record-badge` in main.css), a tap (a record shown late, after a reload, gets its
  tap too). The save spinner only after 0.3 s; a status region says the save. Reduced motion: fades only.
- **Small touches:** `feel` in `lib/haptics.ts` (step/select/edge/cross). Stepper: the number rolls by direction,
  a tap a step, a double tap + shake at an end of a hold; a bare click steps (screen readers), the click ending a
  press doesn't. A select tap on a choice made by hand (weight, tabs, nav, switch, segmented; parent-set: silent).
  Sheets drag down on phones by the handle/title (styles set on the elements, not by renders: a render that
  removes the sheet never applies a last style), a tap past the line, slide out or spring back.
- **Weekly goal** (the user asked): `weeklyGoal` (1–7) in the account's preferences; PUT /preferences merges now
  (the look, the goal, or both; what's left out is kept), demo twin too. `lib/goal.ts` (unset: the active
  rotation's length), Settings → Weekly goal (Stepper, saved after 600 ms), `WeekGoal.vue` on Today: "2 of 4
  days", Monday-first days, today ringed, goal met = a check and a glow. It counts this week only.
- **Races closed** (review): look and goal saves share one queue; a goal changed during the sign-in fetch isn't
  overwritten; a history load that started before a save/delete here doesn't undo it (`logEdits`).
- **Fixes:** the set leaving the screen is inert + aria-hidden at once (one h1 for screen readers); tests have no
  network (`__tests__/setup.ts`: an offline fetch that never settles; the rare ECONNREFUSED localhost:3000 was a
  request still in flight after `unstubGlobals` put happy-dom's real fetch back).

**Session 15 (done, items 5–8 below; older items, sessions 13–14):**
- ~~Lambda quota~~: raised to 1000 (us-east-1); caps in (session 14: `apiConcurrency` / `pushConcurrency`, 20 each,
  `-c` overrides). The budget counts usage before credits (`IncludeCredit: false`); checked live (session 14).
- ~~Deploy check~~ (session 14's commits): green (session 15). The iPhone rest-alerts check is dropped: the user
  doesn't care about iPhones.
- ~~Protect `main`~~: GitHub ruleset "Protect main" blocks deleting the default branch (session 14; force push
  allowed). Narrowed CDK execution policy: skipped (agreed); revisit in the phase 5 security pass.
- ~~Demo mode~~ (roadmap step 2): built in session 14 (survives a reload, ~8 weeks of history).
5. **Session 15 (the user's UX ask):** the rest screen says which round comes ("Round 2 of 3" + pips, under
   "Up next · Superset"); the session header (top bar, progress, block/round row) is sticky, the Set / How to
   tabs stick under it (`SwipeTabs` `stickyTop`). The user likes it. If it ever feels tall: fold the clock line
   into the title row when scrolled, or let only the header stick.
6. **Polish (roadmap step 3), empty states** (session 15): "Try the demo, empty" (admin menu; moved off the login page, the user's call) = the demo with no
   history (`DEMO_KEY` = 'empty', `freshState(at, true)`). One design, `components/ui/EmptyState.vue` (glowing
   icon tile, title, line, action): History calendar (faded, inert, overlay with Start/Resume: `StartNext.vue`),
   Progress (ghost bars), Exercises no match, empty rotation. Approved by the user. Then a11y
   screen by screen, then motion and haptics.
7. **Polish, a11y** (session 15): axe-core (headless Chrome, scratch script, not in the repo) clean on every
   screen, dark + light, every accent. Light accent text uses `--accent-ink` (`text-accent-ink`, >= 4.5 incl.
   accent/15 tints; `text-accent` is gone: use the ink for text); `--danger` >= 4.5 plain, on its tint and as
   a button (page colour on it); difficulty text via `difficultyTextColor`. Session: `<main>`, a polite live
   region says each set and each rest, the rest takes focus and the set behind is inert (not aria-modal: it
   would hide the live region), focus back to the exercise after. Kept: 32 px editor icon buttons (>= 24 AA).
   Next: motion and haptics.
8. **Polish, motion: the log-set animation** (session 15, approved by the user: the reference for the rest):
   haptic `[14, 45, 22]`; the button's label swaps to a self-drawing check + "Logged" (650 ms, one grid
   cell), a light sweep (`.logged-sweep`/`-b` in main.css) and a glow ring; the set lifts away while the next
   slides in (AnimatePresence `popLayout`, exit as a variant fed by `custom`: a plain `exit` object is read one
   render late); skip/back slide sideways; a glint on the progress bar. The content wrapper is `-mx-5 px-5
   overflow-x-clip` (an entering set at x+40 widened the mobile layout viewport: the fixed footer jumped).
   WeightPicker centres by `scrollTo` from offsets (scrollIntoView measured mid-transform). Reduced motion:
   fades only. Next: the same care on the other screens' motion and haptics.

**Session 13** (the user logged their first real session; asks 1–5 + session 12's two open offers), then the
infra security review (roadmap step 1). All pushed by the user at the end of the session (`pnpm test` green;
each task reviewed by a subagent, fixes in):
- **Badge** for a "Most reps" tie at a heavier weight (`newRecords`). The `ECONNREFUSED localhost:3000` from
  ExerciseView's test is fixed; a **second, rarer one remains** (~1 full run in 5, under load, 2 errors, not
  attributable: not `window.fetch`, not navigation/resource loading; present before this session too).
- **Rest between blocks** (`Block.restAfterSec`, default 90 s, 30 after a warm-up: `restAfterOf` in
  `session-plan.ts`; block sheet stepper; the rest screen says "Next block"; estimates count it).
- **Plan sheet** in a session (`SessionPlanSheet.vue`, `overview()` in `lib/session.ts`): every block/exercise,
  done/now/next, round dots, last time's weight, tap for how-to. Icon pill beside Edit; a "Next" line under the
  target (`nextInSuperset`) opens it.
- **Ring** glow no longer clipped (svg `overflow-visible`).
- **Rest alerts** (Web Push; a live countdown in the notification bar is native-only): `api/src/push.rs`,
  routes `/api/push*`, worker bin `push` (Lambda `TrainTrack-push`, 128 MB, 15 min, no retries), web
  `lib/rest-alerts.ts` (Settings switch per device, `alarmSync` in SessionView), `pwa/sw.js` push handlers.
  Verified end to end locally (headless Chrome → FCM → notification shown). Not tried on iOS yet.
  **To turn on:** the user runs `pnpm set-vapid-key` (GitHub secret VAPID_PRIVATE_KEY), then deploys; on the
  phone (installed app) Settings → Rest alerts. Known, accepted: an async invoke delivered twice can buzz
  twice; two devices racing set/clear can drop one; the private key sits in the worker's env (no SSM rule).

**Roadmap (agreed 2026-12-14, in this order):**
0. ~~Deploy check~~ (sessions 13 and 15 deployed fine); the iPhone rest-alerts check is dropped (the user's call).
1. **Infra security review** (now: a new Lambda, secret and IAM came in): CloudFront headers, IAM scope, Lambda
   / Function URL settings, logs and data exposure, cost under abuse, GitHub OIDC role, the API's auth / CSRF /
   rate limits at the edge, the push worker. AWS-authenticated commands: the user runs them (read-only ones,
   given by Claude). No fixed-fee fixes. Sets the rules phase 5 is designed against.
   **Done (session 13):** actions pinned to commits, cargo-lambda pinned; Lambda platform logs at WARN;
   push worker least-privilege; device cookies (a known device has its own lockout, so a stranger can't lock
   the owner out; forgotten on password change/reset/disable); AWS Budget email over $1 (secret
   BUDGET_EMAIL); the admin's username from the required secret ADMIN_USERNAME (out of the repo). Quota raised to 1000 (session 14) and per-function caps in (2b: `apiConcurrency` / `pushConcurrency`, 20 each). Open: protect `main`
   (3a), narrowed CDK execution policy (3b), secrets in SSM standard SecureString, custom domain for TLS 1.2+.
2. ~~**Demo mode**~~ (done, session 14: `web/src/lib/demo.ts`, `lib/demo/{server,catalog,history}.ts`; the
   seed program + generated history (Mon/Tue/Thu/Sat, double progression on the demo's plates); sessionStorage;
   badge in AppShell; Settings → Leave demo; rest alerts never touch the device's subscription) (first polish task): "Try the demo" on the login screen; a fake backend in the client in
   place of `lib/api.ts` (stores and screens unchanged, no request leaves the browser), the real built-in
   catalog + generated history, a "Demo" badge, leaving wipes it; alerts and account settings off. A test runs
   the app in demo mode and fails on any network request. Ask at the start: survive a reload? how much history?
3. ~~**Rest of polish, through demo mode**~~ (done, sessions 15–16): empty states, a11y screen by screen, motion,
   haptics, "this week: 3 of 4 days" (a weekly goal in the account's preferences).
4. **Full-codebase review** (not `/code-review ultra`), lighter for step 1.
5. **French translation** (the user's ask, session 18; before phase 5, so its new screens and messages are
   written translatable from the start). Decided (session 18): the language follows the device until the user picks
   one in Settings (then stored in the account's preferences, like the look, so it follows the account across
   devices); the API sends codes (+ values) for its messages and the web words them in the chosen language. Parts: ~56 Vue files' text (vue-i18n or a small
   `t()` of our own; plurals: "1 set" / "2 sets"); numbers and dates (`Intl`, "12,5 kg" in French); the
   screen-reader text and `aria-label`s; the API's messages shown as-is (~40 `BadRequest`/`format!`
   texts: each gets a code and its values, the web has the words; the demo twin the same); the built-in catalog (26 exercises' names, descriptions,
   cues: French fields in `seed/program.json`, and users' own edits stay as typed); the demo's data; the
   PWA manifest. Tests: every key has both languages; ui:check screens in French (lengths: French runs longer).
6. **Phase 5**: agent, MCP, API keys, drafts review (+ demo fake routes for drafts).
7. **Security pass on phase 5's new surface** (API keys, MCP endpoint).
After each task: a reviewer subagent on its diff, fix what it confirms, then report (the user's rule).

**Session 12 (the user's four asks; each task reviewed by a subagent, findings fixed):**
- **Theme didn't persist**: the account save ran before the view transition's (async) callback, so it sent
  the old look and the next load restored it. Saved inside the callback now (`lib/theme.ts`).
- **Several rotations** (the user asked): named, one active (Home follows it, with a switcher at 2+;
  finishing its next workout advances only it). API `GET /rotations`, `PUT/DELETE /rotations/:id`,
  `POST /rotations/:id/activate` (each changes one, the others kept as stored: no stale pointers from an old
  tab). Item `ROT` = `{active, rotations}`; the old `{order, pointer}` reads as "Main". `/library` and
  `POST /logs` still return `rotation` (the active one) for app shells cached before. Max 10, names ≤ 40.
- **Rest screen**: lists the whole coming superset (`upNext` in `lib/session.ts`), each row opens the
  exercise's how-to in a sheet while the rest keeps counting; scrolls when long.
- **Edit the workout on the go** (session only; saved workout and rotation untouched): "Edit" pill in the
  session → `SessionEditSheet.vue`. `lib/session-plan.ts`: the session's own plan (`ActiveSession.plan`, items
  with `uid` + `from`/`to` rounds), steps keyed `uid:round`, `PlanEditor` (remove, swap, add, addBlock,
  setRounds, move, moveBlock, removeBlock). Logged sets never move; an exercise once per round of a block;
  an edit leaving nothing to do is refused. The set card is keyed by step key (an edit keeps the draft).
  Picker: `like` prop lists same-muscle exercises first (`similarExercises`).
- **Most reps** (the user's answer): on a tie the heavier set holds the record (`personalRecords` in
  `lib/history.ts`); equal sets keep the earliest session. The 180-day sign-in cap stays (the user's answer).
- Test flake fixed: UserMenu sign-out waits for the request (mutations hash their body first).

**Next session:**
1. Ask how the deploy went (GitHub Actions on 3b86a52) and how the four new things feel on the phone:
   several rotations + the Home switcher, the rest screen's superset list and how-to sheet, editing a
   session mid-workout (swap, add, remove, rounds), the theme now sticking across reloads/devices.
2. Continue **polish** (phase 6): haptics, motion, empty states, a11y. **After each task: a reviewer
   subagent on that task's diff**, fix what it confirms, then report (the user's rule).
3. After polish, before phase 5 (agent / MCP / API keys): a **regular full-codebase review** (not
   `/code-review ultra`).
Offered, no answer yet: (a) the PR badge after a workout only counts more reps, so tying "Most reps" at a
heavier weight takes over the card without a badge; offered to badge it too. (b) `pnpm test:web` prints
`ECONNREFUSED localhost:3000` (happy-dom's default origin; some test makes a real request): harmless,
offered to find and silence it.
Earlier in session 12 the user mentioned rotations "not persisted by users", then said never mind (the
server already stored one per user); what they wanted was several rotations, now done.
Browser check recipe (session 12): throwaway API on 8799 (`TT_DATA_DIR=<scratch> TT_ADDR=127.0.0.1:8799
api/target/debug/local`), Vite with a temp config inside `web/` (must live there to resolve) on 5199, a CDP
script signing in as `admin`. Stop them by PID: `pkill -f target/debug/local` would kill the user's own.

Session 11 shipped (all reviewed: `/code-review high` on the day's commits found nothing; the screenshots
task by a reviewer subagent, two findings fixed):
- **Installable app (PWA)**, **clear state on logout**, **built-in exercises as a catalog**, **nothing at
  Lambda start**: details below.
- **Fewer DynamoDB reads**: `GET /logs` reads only the newest N (`Store::query_last`, a backward limited
  query in DynamoDB; conformance-tested on every store); saving a log checks built-in exercise ids without
  a read (`Library::has_exercise`); the program check at sign-in runs once (`programSeeded` on the
  profile); `/library`'s three reads run at once (`tokio::try_join!`). Left on purpose: delete-log's read
  before delete, the Users screen's read per account.
- **Install-dialog screenshots** in the manifest: 3 `narrow` (780×1688) + 2 `wide` (1280×800) PNGs in
  `web/public/screenshots/`, captured from the real app by `pnpm --filter web screenshots` (steps in
  `web/scripts/screenshots.mjs`: local API + `vite preview` on 4173, headless Chrome over CDP; it changes
  the local admin's password, wipe `.data` after). Not precached by the service worker.
  `web/pwa/manifest.test.ts` checks both form factors and every image's declared size. Protocol handlers
  skipped on purpose (optional; nothing to open from other apps).
- The two clippy warnings fixed (`cargo clippy --all-targets --features aws` is clean).

**Session 11 (polish started): installable app (PWA).** `web/public/manifest.webmanifest` + icons
(`web/public/icons/`, drawn from favicon.svg by `pnpm --filter web icons`, no image tooling needed). Service
worker `web/pwa/sw.js`, written to `dist/sw.js` by the Vite plugin `web/pwa/vite-plugin.ts` with the build id
(hash of every deployed file) and the full file list: whole build precached per version, pages network-first
(cached shell after 3 s or offline), `/api/*` never touched. Updates (`web/src/lib/pwa.ts`): checked on load
and when the app returns to the foreground; a new version waits, then the router's `beforeResolve` loads the
next page fresh under it (never mid-screen; an unfinished workout resumes from localStorage). iOS installed:
status bar `black-translucent`, body padded by the safe-area top, a glass scrim behind the clock, sticky
SwipeTabs offset. CDN: two `BucketDeployment`s, `assets/*` `immutable` 1 year and never pruned (old pages
still load their chunks), everything else `no-cache` + a `/*` invalidation the deploy waits for. 

**Session 11: built-in exercises are a catalog (code), not per-user copies.** `library::catalog()` (from
`seed/program.json`, no `version` any more) is the same for everyone; `ensure_program` seeds only workouts
+ rotation. Editing a built-in stores only the changed fields (`EXO#<id>`, `edits_of` / `apply_edits`), so
catalog fixes reach everyone on deploy except in fields they changed; `MUSCLE_FIXES` / `TEXT_FIXES` are gone.
Exercises carry server-set `builtIn` / `edited`. Built-ins can't be deleted (409); `DELETE
/api/exercises/:id/edits` resets one (refused if the catalog's tracking no longer fits a workout). Web:
no Delete on built-ins, "Reset to default" (rotate icon) on edited ones. Old `EX#<built-in id>` copies are
ignored.

**Session 11: nothing at Lambda start.** The deployed admin used to be ensured on every cold start (a
profile read, an unconditional account-list write that reset its `createdAt`, and a redundant
`ensure_program`). Now the login route creates it at the first sign-in as the built-in admin when no such profile
exists (`seed::admin_from_hash`, `Config.admin_password_hash`, CreateOnly), and the cold start only checks
the hash's form. Local dev still creates `admin` at server start (password file).

**Done (session 11): clear state on logout.** `auth.logout()` removes `tt.session` and does a full page load
to `/login` (no store survives). The active session records its `user`; another account never resumes it
(sessions saved before keep resuming). `main.ts` also reloads if a different account signs in in the same
tab without a sign-out (expired cookie). The look (`tt-theme`, `tt-accent`) is the device's and stays.

Session 10: the user approved **all animations** (session 8's included) and keeps the session lifetimes
(30 days idle, 180 absolute). Shipped **Progress in History**: History has **Calendar | Progress** swipe
tabs (`SwipeTabs`, tab kept in `?tab=progress` so coming back from an exercise lands on it). Progress =
`WeeklyVolume.vue` (last 8 Monday weeks, reps × kg, falls back to sets when nothing carried weight; this
week in accent, earlier weeks grey; +/-% vs last week; tooltip per bar) and a row per exercise done
(`ProgressPanel.vue`, most recent first): name, latest change (`trendOf` / `trendText` in `lib/history.ts`:
newest vs the last session ≥ 4 weeks earlier, else the first: "+2 kg in 4 weeks", "Steady for 3 weeks",
"First time 8 Dec"), `Sparkline.vue`, the latest best set; tap → the exercise page's full chart.
The list shows 6 rows, then "Show all N exercises". Rows link to `/exercises/:id#progress` (router
`scrollBehavior` opens on the section). The exercise page's Progress (`ExerciseProgress.vue`): for dumbbell
work a Weight | Reps | Volume switch (`metricsFor`; `volume` = session reps × kg), the latest value + its
change, then the chart (reps get whole-number ticks; the peak label sits on the latest best). Fixed: the
chart's area gradient id came from the title (spaces → the area drew solid black).
Checked in a browser (dark + light); the user reviewed Progress and approved it ("awesome").

**Cost rule (the user, firm): infra under $0.05/month.** Nothing with a fixed monthly fee (no SSM
parameters/Secrets Manager either: SSM was removed at the user's request, KMS CMKs, NAT, WAF, alarms,
provisioned capacity, Route 53 zones). Every resource today is pay-per-use (Lambda, DynamoDB on-demand +
PITR on a KB-sized table, CloudFront PriceClass_100 + function, S3, logs 1 month).

Session 9 shipped (the user reviewed the visual items as they went; all on main, deployed):
- Animations: Bulgarian split squat rear knee (`chair.test.ts`), bike far leg behind the frame and the 3/4
  foot crossbars (`Bell.layer: 'legs'`, `bellDepth` in `lib/rig.ts`, `bike.test.ts` checks draw order),
  hammer tilts / wrist rotations with a bell in each hand (grip `pair`).
- Descriptions: all 26 standalone and short (seed v3, `TEXT_FIXES` in `api/src/library.rs`; login now runs
  `ensure_program`, so every user gets seed upgrades, not just the admin).
- Workout screen: **Set | How to** swipe tabs (`components/ui/SwipeTabs.vue`), cue list removed from Set,
  chips explained ("15–20 reps", tempo chip "3s down · 1s hold · 1s up": `describeTempo` in `lib/format.ts`).
- **Users screen** (Settings → Users, admins only; `api/src/users.rs`, `routes/admin.rs`, `views/AdminView.vue`):
  create (one-time generated password, must change at first sign-in, program seeded), reset password,
  admin toggle, disable sign-in (signs out; login says `account_disabled`), delete (all the user's items).
  Registry items `USERS` / `USER#name` list accounts (the store has no scan). The built-in admin can't be
  demoted/disabled/deleted; nobody can do those to themselves.
- **Deploys**: `.github/workflows/ci.yml` (tests on every branch / PR) and `deploy.yml` (push to main: tests,
  cargo-lambda arm64 build, web build, `cdk deploy TrainTrack`, then `cdk gc` of the bootstrap bucket with a
  30-day rollback buffer). OIDC role from the `TrainTrackGitHub` stack trusts GitHub's **immutable subject**
  `repo:AnthonyHurteau@32672844/train-track@1492004315:ref:refs/heads/main` (no GitHub environment: it
  would change the subject). Repo secrets: `AWS_DEPLOY_ROLE_ARN`, `AWS_ACCOUNT_ID`, `ADMIN_PASSWORD_HASH`.
- Admin seed: stack prop `adminUsername` (GitHub secret `ADMIN_USERNAME`, required, validated), `adminPasswordHash` from the env
  (argon2id only, else synth fails); `pnpm set-admin-password` (hashes locally via bin `hash-password`, sets the
  secret; interactive, run in the user's own terminal). Local dev keeps `admin` (`TT_ADMIN_USERNAME`).
- Sessions (the user asked): 30 days idle (sliding), 180 days absolute; offered to drop/raise the cap, no answer.
Test gotcha: mutating requests hash their body with `crypto.subtle` (worker pool), so one `flushPromises`
isn't enough on CI: wait for the fetch calls (`untilCalls` in `AdminView.test.ts`).
Browser check recipe: a throwaway API (`TT_DATA_DIR=… TT_ADDR=127.0.0.1:8799 api/target/debug/local`)
and Vite with a temp config proxying to it, driven over CDP (`--remote-debugging-port`); the admin
password file is `username: …` / `password: …` lines; first login must change the password. The user runs
their own dev servers on 8787/5173: leave them alone.
State (end of session 9): 681fe6e deployed green.

Session 8 animations (approved in session 10; muscles checked against standard references, seed unchanged):
- Rig: the hand has its own frame (`Side3.handU / thumb / palm`) from `Limbs.twist` (forearm rotation,
  + supinates), `wrist` (flexion, + towards the palm) and `wristDev` (+ towards the thumb); forearm muscle
  patches turn with the twist; `fingers` (0 fist .. 1 open) opens the curled fingers. `BONES.hand` 4 → 5.5
  (the bell's handle now sits in the fist's hole; existing exercises compared by eye: no visible change).
  Handles: `neutral` now runs along the thumb (same as before without twist), new `end` = held at one end,
  the bell sticking out past the thumb. `frame: 'hands'` = close-up on the forearms/hands/what they hold
  (both hands ≤ 1.6×, one hand ≤ 2.6×). Forearms reaching behind the head draw behind the trunk (front
  view only: elsewhere it popped). Flat hands also rest on a chair seat (`hands: 'flat'` + a standing chair).
- `animations/seated.ts`: wrist curl / reverse wrist curl (`forearmsOnThighs`: lean bisected so the
  forearms lie on the thighs, wrists past the knees, knees wide so the bells clear; views side + front),
  overhead triceps extension (goblet grip overhead, `handsTogether` solves the forearm swing so both hands
  stay on the bell), gripper (`gripper: true`: palm + finger handles and a coil spring, drawn as bell
  pieces `bell-l:…` behind the fist; new piece kind `coil`).
- `animations/index.ts`: hammer tilts and wrist rotations (standing, `handle: 'end'`, one bell; rotations
  views front + 3/4).
- `animations/chair.ts`: Bulgarian split squat (front leg = far, `plant: 'far'`, so the rear leg on the
  seat stays in view in 3/4; rear leg by IK onto the seat at 5 keyframes; rear foot along the seat, ≥ 40°
  off the shin), one-arm row (rear foot behind the hip, front foot solved level; free arm IK onto the seat,
  chair facing the figure, `hands: 'flat'`).
- `animations/bike.ts`: stationary bike: `bike: true` (`BIKE` sizes, `bikePieces`: tubes, saddle, bar,
  flywheel, cranks/pedals at `Pose.crank`, kind `frame`, `Bell.bias` layers the frame between the legs),
  `loop` seconds (`loopFrame`: keyframes straight through, last = first, no timeline, steady glow), legs by
  IK onto the pedals every 22.5°, hands on the bar (palms down).
- Render script: `CELL=` (cell width), `HANDZOOM=` (frame the near hand), `NOBELL=1`; `shot.sh` takes a width.
Known limits: the chair is always drawn behind the body (the row's front view shows it behind); wrist curl
from the side hides the hand behind the plate (front view shows it).
User menu done (merged), and its button is on every signed-in screen (87d4ea8). Theme mode + accent now
follow the account: `GET/PUT /api/preferences` (`PREFS` item, `api/src/preferences.rs`; `{}` = none set, unknown
values read as not set, PUT needs both). Web (`lib/theme.ts`): local copy first (pre-paint script unchanged);
`linkAccount()` on sign-in / load when signed in (watch in `main.ts`) applies the account's look without a
transition, or seeds the account with the local one; changes are saved while signed in; failures stay local.
How the user likes to work (session 7): independent pieces as parallel background jobs (separate git worktree
when they touch the same tree), merged once reviewed; they push themselves.

Decisions from the user (2026-12-12, session 7):
- No bench at home: the seat prop is a **chair** (seat, backrest, four legs), reused for the split squat and
  the row.
- Wrist curl / reverse wrist curl: **one bell per arm** (a pair). `dumbbellsUsed` no longer lists them as one
  bell (237bcc9); seed descriptions ("the bell") left as they are.
- Hammer tilts and wrist rotations are done **standing**: they moved out of the seated family.
- **Fixed (non-modular) dumbbells** alongside the modular set; the user's have **hex heads**; at a weight that
  is both buildable and a fixed pair, **the fixed pair comes first**.

Fixed dumbbells (session 7, awaiting review): `PlateInventory.fixed` (kg + count, API validated, old data reads
as none) edited in the Equipment sheet (was "Plates"). `loadOptions(inv, n)` = buildable on the modular
handles (only if you own `n`) + fixed bells owned at least `min(n, 2)` times, fixed winning a tie;
`pairOptions` / `hasPair` (a fixed pair gives the Pair switch even with one handle). Picker marks fixed weights
(hexagon under "kg", aria "…, fixed"), PlateStack draws two hex heads, label "Fixed pair / dumbbell". A set
logs `fixed: true` with its weight and no plates (API rejects plates on a fixed set); prefill and the
progression hint carry it. Figure: `bells(..., plates, fixedKg)` → grip + two `hex` pieces sized by
`hexSize(kg)` (10 kg ≈ 13 cm across, 8 cm long); BellShape draws a hex prism (corner up, camera-facing edges,
hexagon near face). Preview: `FIXED=12.5` in render:figure.

Session 7 (2026-12-12), awaiting the user's review:
- Chair prop (`AnimationSpec.chair`, `Chair` / `CHAIR` / `chairFaces` in `lib/rig.ts`): `at` = the seat's middle
  from the anchor point (the pelvis when seated, the planted foot when standing), `facing` turns it about the
  vertical (0 = backrest behind the figure, 180 = facing it), `height` default 42. Cameras are level, so each
  box (seat, legs, rear posts split at the seat, backrest panel, front rail) shows at most two upright faces,
  each a screen rectangle; far to near; muted tones (`CHAIR_FILL` in FigureSvg), drawn behind the whole body
  (sitting, a foot or a hand on it: the body is always in front; a one-arm row's planted far leg may need the
  chair split by depth later). Contact shadow includes the chair legs. A chair frame keeps the standard size
  and is centred on what it holds (`frameBox`).
- `anchor: 'pelvis'` with a chair: the body's underside (`seatReach`: glutes, trunk base, tops of the thighs)
  rests on the seat, the pelvis stays put, floor = seat height below, at the standing floor's screen height.
- Seated overhead press (`animations/seated.ts`): legs solved by 2-bone IK (`seatedLegs`: feet flat at a fixed
  spot, seat height re-solved with the thighs), sitting tall with the glutes at the backrest; arms shared with
  the standing press (`PRESS_ARMS`, standing press draws exactly as before). Muscles checked (ExRx: anterior
  delt target; lateral delt, triceps, traps synergists): seed unchanged.
  Preview: `EX=seated-overhead-press VIEWS=side,quarter`.

Session 6 (2026-12-12), reviewed by the user as reported below (fixes in response to their notes):
- Weight picker draws both bells for a pair (fe1fa9e, done by a subagent): back bell offset up-right, 0.92 scale,
  faded; slides in/out with the Pair / One switch. `dumbbellsUsed(exercise)` in `lib/plates.ts`: the animation's
  `dumbbell.grip`, else a list of one-bell seed exercises, else a pair. One-bell exercises now open on "One
  dumbbell". Wrist curl / reverse wrist curl counted as one bell (descriptions say "the bell"): ask the user.
- Floor family, 5 built-ins in `web/src/animations/floor.ts`: push-up, plank, side plank (views front + 3/4),
  floor press, dead bug. Rig: `anchor: 'floor'` (the body's lowest surface point rests on the floor, `pin`
  = pelvis / feet / hands stays put across it; `reachOf` / `floorReach` sample limbs, feet, hands, trunk
  sections, glutes, head), `Pose.roll` (body tipped onto its left side; folded into the camera via
  `toWorld`, so all body-frame maths, normals and `X` stay valid; `fig.toViewer` is the view direction in
  the body frame), `hands: 'flat'` (open palm on the floor, fingers along it; only hands near the floor, a
  raised hand stays a fist). Lying on the front/back needs no roll: `lean` ±90 with world limb angles.
  Poses are solved, not hand-tuned: body angle by bisection until two contacts sit level, push-up arms by
  2-bone IK (`reach2`) onto a fixed spot, several solved keyframes (`steps`) so contacts don't drift
  between them. Floor frames: fixed 1.5:1 box (`FLOOR_ASPECT`) fitted to the rep, floor where it is
  standing. 3/4 draw order: legs over the trunk only if the knees aren't behind the pelvis (push-up: trunk
  over legs). Lying legs carry thigh/shin outlines (`Part.segments`): the nearer one is refilled (with an
  edge line) over the farther one's muscles, so no calf shows through a raised thigh. Muscle outlines that
  fold over themselves (limb seen end-on) fall back to the convex hull of their visible samples.
  Preview: `EX=push-up,plank,floor-press,dead-bug VIEWS=side,quarter` / `EX=side-plank VIEWS=front,quarter`.

- Fix (user report, biceps curl 3/4): thighs domed up over the belly in front/3/4. Cause: hanging forearms
  sorted between trunk and legs, so the legs got their own hard outline instead of the faded `core` seam.
  Now legs sit just over the trunk (`mid + 0.05`), a standing thigh starts lower (t 0.12, soft cap) and grows
  back to the full rounded top as it comes at the camera (squat unchanged), crotch fade widened (rx 46).
- Then (user: "hip looks disproportionate"): the waist was pinched (TORSO w 12.8 at t 0.34 vs hips 15.5, with
  thigh tops sticking out to ~19). Waist widened to 15.4, hips to 19.2 so they wrap the thigh tops (hip/waist
  ~0.8, hip/shoulder ~0.8), width only (side view unchanged). Thigh top in front/3/4 now runs along the groin
  crease (`limbOutline` `slant`: outer side starts high, inner low), fading out as the thigh comes at the
  camera or the hip folds (hinge/squat keep the full rounded top).
- Arms popping (bent-over row 3/4): the far forearm hopped over the trunk/legs mid-rep (depth alone flips a
  hand hanging level with the body). A far-shoulder forearm now stays behind unless it's well in front
  (> mid + 2, e.g. goblet at the chest), and arm dimming fades with depth (`Part.dim`) instead of snapping.
- Dead bug: new `rear` camera (3/4 from behind-left, 58° off the back; head end for a lying body, label "3/4").
  From the feet end the reaching arm went away behind the head and read as the far one; the dead bug uses
  views side + rear.
- Row still twitched: the dumbbells sorted by their own depth (centre in the fist, level with the forearm), so
  they hopped over/under the hand, and the far one over the trunk at the top. `lib/layers.ts` now layers a
  one-hand bell around its forearm: far half (beyond the grip) inside the arm run just before the forearm,
  near half right after the run. Goblet still by depth. Bell markup moved to `BellShape.vue`.
- Floor press 3/4 now from the head end (`rear`): from the feet end the raised knees hid the far arm.
- `pnpm --filter web audit:figure` (also run by the web `test`): for every built-in, camera and 1% of the
  rep, how much of each part/bell is visible after occlusion (FigureSvg's draw order). Fails on a "pop"
  (visibility jumps > 22% between frames) or a moving limb (arm+bell, leg) under 35% visible for > 20% of the
  rep in a non-side view. Accepted overlaps are listed in `EXPECTED` with why; a canary checks it still
  catches the old floor-press camera. Run it after any figure change.
- Single-leg calf raise: the free foot (foot 120) was folded back into the shin, invisible from the side. Now
  lifted just behind (thigh 6, shin -52, foot 44), toes pointed, >= 5 clear of the floor. Feet now take
  their width from the ankle hinge (shin x foot) instead of the world's up, which flipped a hanging foot
  inside out. Tests: every foot of every built-in within 35..145 deg of its shin; the free-foot clearance.
- Exercise list jumped when opening an exercise: the router's scroll-to-top ran while the old page was
  still fading out (`out-in`). The scroll now waits for the page transition's `after-leave`
  (`lib/pageLeave.ts`, 400 ms fallback).

Backlog from the user (2026-12-12), not started:
- User menu: DONE (branch `worktree-agent-ada02debf3dab5ecd`, awaiting review). `components/UserMenu.vue`:
  the avatar button in the Home header (replaces the theme / plates / sign-out buttons) opens a "Settings" sheet:
  theme mode Light / Dark / System (`Segmented`, now with icons), accent palette (Ember default, Ocean, Jade, Iris,
  Berry; reka RadioGroup swatches, arrow keys work), Plates (summary line, hands over to `EquipmentSheet`; the
  weight picker link stays), Change password (PasswordView gained Cancel), Sign out. Palettes live in
  `styles/main.css` as `[data-accent='…']` rules (light + dark; `--ring` / `--glow` derived from `--accent`),
  so `public/theme-init.js` applies the saved `tt-accent` before first paint; any element with `data-accent`
  previews that palette (the swatches). Theme/accent changes cross-fade via View Transitions (not with reduced
  motion). `lib/theme.test.ts` checks every palette's contrast (light: white text on both ends >= 3, accent on
  cards >= 3; dark: accent on cards >= 4.5) and that the pre-paint script matches the app. Also fixed: the
  plates editor always showed "Could not load your plates" (structuredClone of the store's reactive proxy).

Session 5 (2026-12-12), awaiting review:
- Tracking: the user says it works fine so far.
- Muscle tag review (from standard references, ExRx-style target/synergist lists): five seed exercises gained a
  helper muscle: bike +hamstrings, lateral raise +front delts, goblet squat +lower back, dead bug +obliques,
  side plank +glutes (glute medius). The rest checked out. Seed `version` 2; `upgrade_program` in
  `api/src/library.rs` applies `MUSCLE_FIXES` to already-seeded users where the tags are still the old ones
  (user edits kept). Figure: brachialis lights with biceps and brachioradialis with front forearm (they were
  plain body, so hammer curls barely lit).
- Bells drawn with the set's actual plates: in a workout, the How-to sheet passes the set's `platesPerSide`
  (`plates` prop on ExerciseInfoSheet → ExerciseStage → ExerciseAnimation → `bells(..., plates)`); plate radius
  and thickness from kg (`plateSize`), no plates = bare handle. Exercise pages keep the generic bell.
  Preview: `PLATES=2,1,1` in render:figure.
- Weak spots: chart legs redrawn as muscle bellies that fill the leg (quads with a vastus medialis teardrop,
  sartorius + adductors closing the inner thigh, tibialis/calf on the shin, hamstrings and gastrocnemius heads
  at the back). Fists have four fingers (`FINGERS`), so the outline shows knuckles. Front-view squat bottom not
  touched: no animation shows the front view any more (side + 3/4).

- [x] Phase 1 — foundation (a8786c9) + tests (e7f8b9c)
- [x] Phase 2 — data + editor (3a0f135): typed model + validation (`api/src/model.rs`), CRUD for
  exercises/workouts/rotation + `/api/library`, program seeded once from the PDF
  (`api/seed/program.json`: A, B, C, optional D, forearm finisher F; rotation A→B→C→B).
  Web: tab shell, Today, workout editor, exercise library/editor, rotation editor.
- [x] **Phase 3 — tracking.** Waiting on feedback from the user's real sessions.
- [x] **Phase 4 — animations.** All approved by the user 2026-12-22. Figure approved (e5dee2e). Now rolling out the other exercises in families.
  Done (awaiting review): the standing family, 10 more built-ins in `web/src/animations/index.ts`: biceps
  curl, hammer curl, lateral raise, standing overhead press, farmer hold, single-leg calf raise, Romanian
  deadlift, reverse lunge, bent-over row, rear-delt fly. Rig support added for them: `plant` (which foot stays
  put; the floor follows the lowest sole via `soleY`, so a raised heel lifts the body), `dumbbell.handle:
  'neutral'` (hammer grip), and `frameBox` (one fixed frame per animation, grown about the floor only when the
  movement reaches outside `BASE_BOX`, e.g. overhead). Preview: `EX=biceps-curl,... pnpm --filter web render:figure`.
  Then (user feedback): workout set screen has a "How to" chip (and the title is tappable) that opens
  `ExerciseInfoSheet` (animation at the workout's tempo, description, cues, muscle map + chips); the animation
  card is shared with the exercise page as `components/exercise/ExerciseStage.vue`. Dumbbells drawn as modular
  spin-lock bells like the user's (`bellPieces`: knurled grip, inner collars, three stepped plates a side, spin-lock
  nut, bar end; plate near faces show when turned to the camera). One motion trail per bell (`trails` prop).
  `TRAIL=1` with `EX=` also renders trail frames for those exercises.
  Floor family done (session 6, see Status). Next families: seated (seated press, overhead triceps extension, wrist work,
  gripper, bike: need a seat/bench prop), split stance on a bench (Bulgarian split squat), one-arm row (bench).
  Status after 2026-12-11 (session 3): fixed the side-view hip seam (trunk + legs are one group `core` in every
  view; side-view legs pinned just behind/in front of the trunk so arms never split the run; seams fade around
  the hip) and the front-view "joint popping in" (the legs used to sort in front of the trunk partway down and
  their thigh tops showed; now the trunk always draws over the thighs and its lower edge fades in as the crease;
  glutes left out of the front view). Muscle map replaced: a drawn anatomy chart (`web/src/lib/anatomy.ts`,
  half-body shapes mirrored), muscles shaded by weight (main 1, helps 0.4, or any `weights`, e.g. weekly volume
  later). The user loved the chart and asked for the animated figure in the same style: the rig now draws every
  muscle as its own shape traced from its surface patch (`muscleRegions` / `neutralRegions` in rig.ts, spindle
  taper, heads split: quads ×3, hamstrings ×2, calves ×2, abs rows), in the chart's tones (`FIG_TONES` in
  ExerciseAnimation), worked muscles filled with the accent by strength (pulsing with effort) instead of the old
  blurred glow. Then (user feedback): glow made prominent again (pulse 0 at rest → 1 at bottom/drive; main 0.2–1;
  a blurred glow + hot core blended with `screen`), and the front legs no longer hidden by the pelvis: the front view
  draws legs over the trunk in a fixed order, and the thigh's top cap flattens as the thigh comes at the camera
  (`limbOutline` `startCap`), so no dome pops over the belly. Back view: trunk over the legs. Awaiting review.
  Fixed the flaky WorkoutView save test (waited with flushPromises on crypto.subtle; now `vi.waitFor`).
  Then: 3/4 camera (`quarter`, 38° from the front towards the left, mirrored to face right like the side view;
  `DEFAULT_VIEWS` = side + 3/4 for every exercise, specs only set `views` to override; front/back still exist).
  Glow with volume: each muscle shape carries a highlight (`Region.hot`: most camera-facing point, size, facing);
  worked muscles fill with a radial gradient (hot → lit → darker rim), swell up to 5% at peak, and glow from the
  highlight (wide blur + hot core, `screen`). Thigh top flattens up to 60% as it comes at the camera.
  Fixed: far upper arm popped over the trunk on the last frames in 3/4 (depth crossed the trunk's as the torso
  leans); an upper arm whose shoulder is on the far side of the torso now always draws behind it.
  Abs highlighted on the goblet squat = seed data (helps: abs, upperBack), not a drawing bug.
  Helpers now a pale wash (strength 0.12–0.25, tint follows strength, hot centre scales with w², glow only from
  w ≈ 0.3 up so only main movers glow). Torso base rounded (more TORSO sections below the hips: no corner when the
  torso tips forward); 3/4 thigh top flattens only 30% (front 60%) so the buttock rounds into the thigh.
  Dumbbell trail now draws over the body as one comet shape (round head at the weight, tapering tail, gradient
  fade; `screen` blend, slight blur) instead of under it as line segments. Preview it with `TRAIL=1` in render:figure.
  Known weak spots: front view at the bottom of the squat (foreshortened thighs look stubby), hands still mitten-like,
  chart legs still read a bit like separate strips.
  3D rig (`web/src/lib/rig.ts`): poses are segment angles (0 = down, 90 = forward, `*Out` = to the side);
  cameras side / quarter (3/4) / front / back project the same pose. Torso from cross-sections (`TORSO`), limbs from radius
  profiles (`PROFILES`), everything else from ellipsoids (`ellipsoidPath`, exact projected outline): head
  (cranium, face, chin, nose, ears in `HEAD`, bald), deltoids, traps, pecs, glutes, kneecaps, heel + forefoot,
  palm + fingers + thumb. Parts: `leg-*`, `uarm-*` / `farm-*` (group `arm-*`), `trunk`.
  Drawing (`FigureSvg.vue`): consecutive parts of a group draw as a run with one silhouette outline and one shading
  pass; a part's own outline shows over the others at `edge` opacity (forearm only when in front of the upper
  arm) and fades inside `fade` (front/back: trunk + legs are group `core`, seams fade around the crotch unless the
  thighs come at the camera). `lines` are faint form lines (collarbones, chest, abs, spine, shoulder blades, glute
  folds), hidden where the surface turns away. Muscles are surface patches; their dots fade to an oval (`w`).
  Goblet squat in `web/src/animations/index.ts` (built-ins used when `exercise.animation` is null).
  Exercise page: animation with a Side/Front toggle, and a front/back muscle map (`MuscleMap.vue`, from `anatomy.ts`;
  `ANATOMY_POSE` is only used by tests now).
  To check drawings without a browser: `RENDER_OUT=/abs/out.html VIEWS=side,quarter [AT=0.01,0.8,3.2] [MAPS=0] [TRAIL=1] pnpm --filter web render:figure`
  (`web/scripts/figure.render.ts`: squat frames per view + three muscle maps), then
  `web/scripts/shot.sh /abs/out.html /abs/out.png` (headless Chrome, outside the sandbox), and look at the PNG.
  - [x] Steps 1–4, session mode (awaiting the user's try-out before history):
    API `GET/POST /api/logs` (`?advance=true` moves the rotation if that workout was due; a repeated
    `startedAt` → 409), `DELETE /api/logs/{id}`, `GET/PUT /api/equipment` (`api/src/tracking.rs`).
    Web: `/session` (`SessionView.vue` + `components/session/*`). The session is kept in localStorage and
    resumes from Today. Prefill (`lib/session.ts`), plate builder (`lib/plates.ts`, pair/single), plates
    sheet (Today → dumbbell icon), 3 s get-ready + countdown for timed items (auto-logs at 0), rest overlay
    with ±15 s / skip, tones + vibration, screen wake lock, finish screen with add-on suggestions.
  - [x] Get feedback on session mode from the user (2026-12-22: feels good).
  - [x] 5. Progression hint (`web/src/lib/progression.ts`), shown on the set screen. Trimmed 2026-12-11 at the
    user's request (the reps/tempo/unilateral/rest ladder wasn't useful): shows only when the last session of the
    exercise, in any workout, had every set at the top of the range with average difficulty ≤ 3 → "go heavier"
    with the next buildable load ("Use X kg" applies it); timed holds: +10 s. Otherwise no box.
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
