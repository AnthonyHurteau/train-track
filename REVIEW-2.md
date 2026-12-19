# Second full review (session 22, before phase 5): the fix list

Four reviewers (API, web data + demo parity, web UI, infra/CI/PWA) read the whole codebase at `ef01e83`. No
high-severity finding; the session-16 fixes (PLAN.md groups A–E) hold. Each item below was checked against the code
by its reviewer (✓ = also re-checked by the lead session). Line numbers are as of `ef01e83`: re-find them by the quoted
code if they moved. PLAN.md (section "Second full review") has the one-line checklist: tick items there as they land.

**How to work it:** one batch = one commit + a reviewer subagent on its diff (the project rule), `pnpm test` green
before each commit; never push (the user pushes). Batches 1–4 touch different files and can run in parallel
(worktree agents), batch 5 is phase-5 design input to read before designing it. New user-facing text: `t()` with
keys in `en.ts` and `fr.ts` (Québec French). Route changes: the demo twin (`web/src/lib/demo/server.ts`) too.

**Start prompt for the next session:**
> Read CLAUDE.md, PLAN.md (Status) and REVIEW-2.md. Fix batch 1 (then 2, 3, 4) as REVIEW-2.md describes: per batch,
> tests first for each item, the fix, `pnpm test`, a reviewer subagent on the diff, fix what it confirms, commit,
> tick the items in PLAN.md. Ask me about G7 before touching it.

---

## Batch 1: API data loss (Rust + demo twin) — F1, F2, F3, H1, H3

**F1 ✓ Deleting an account 500s on DynamoDB.** `api/src/users.rs:211` `for item in state.store.query(&pk, "").await?`
→ `api/src/store/dynamo.rs:204` `.key_condition_expression("pk = :pk AND begins_with(sk, :sk)")` with `:sk = ""`.
DynamoDB refuses an empty string as a key-attribute value (ValidationException); the memory/file stores accept it, so
`deleting_removes_the_account_and_all_its_data` passes. `revoke_other_sessions` already ran: the account stays,
signed out. Fix: in `DynamoStore::query`, `pk = :pk` alone when the prefix is empty. Test: a store-conformance case
for an empty prefix (and see I5: run conformance against DynamoDB Local).

**F2 Account deletion can't resume; leftovers carry over to a new account of the same name.** `api/src/users.rs:208-216`:
`profile(state, username).await?;` then one `delete` per item in sk order, then the `USERS` registry item. `PROFILE`
sorts between `LOG#…` and `PUSH#`/`ROT`/`SEED`/`SESS#`/`WO#`: an error after it (or the 10 s Lambda timeout on a long
history) leaves those, and a retry 404s at `profile()`; the registry item stays. Re-creating the name:
`ensure_program` sees the old `SEED` and doesn't seed (old workouts/rotation), the old `PUSH#` devices get the new
account's rest alerts. Fix: delete everything but `PROFILE` first, then `PROFILE`, then the registry item last; a
retry keyed on the registry item (not the profile); batch the deletes (BatchWriteItem of 25, or concurrent). Test: a
store that fails the Nth delete, then a retry finishes; a re-created name starts clean.

**F3 A session can't be saved if one of the user's own exercises was deleted during it.**
`api/src/routes/tracking.rs:75-76` `if !lib.has_exercise(id).await? { return Err(ApiError::BadRequest(unknown_exercise(id))); }`.
The web freezes the plan at `start()`, the plan editor keeps logged rounds (`web/src/lib/session-plan.ts:164-165`),
and `web/src/stores/training.ts:236-242` `finish()` rethrows → every save fails, Discard loses the sets. Also the web
guard: `web/src/views/ExerciseView.vue:51,252` (`lib.usedIn(...)`) only looks at saved workouts, not
`training.active?.plan`. Fix: the API accepts any `valid_id` exercise id in a log (logs already outlive exercises
deleted later; the check protects nothing) — drop the lookup (and its per-id reads); demo twin
(`server.ts` `unknownExercise` in the log route). Optionally also refuse deleting an exercise in the active plan.
Test: route test, a log naming a deleted own exercise saves; demo twin test.

**H1 `Strict` refuses server-set fields sent with their default; `Versioned`'s null branch can't apply.**
`api/src/routes/library.rs:61-65,72-75`: fields with `skip_serializing_if` vanish on re-serialization, so
`builtIn: false`, `edited: false`, `fr: null` on an exercise, or `updatedAt: null` on `/equipment`, are refused as
"unknown field"; `Versioned` maps `updatedAt: null` to "no check" but `Exercise/Workout.updated_at` are `i64`, so null
fails to parse first. An MCP client echoing back what it read hits these. Fix: strip a known list of server-set fields
(`id`, `createdAt`, `updatedAt`, `builtIn`, `edited`, `fr`) before the strict check / allow null where it means
"no check". Demo twin (`known(...)` lists). Test: PUT of a GET's body round-trips for exercise, workout, equipment.

**H3 `GET /logs` has no byte budget.** `api/src/routes/tracking.rs:36`: `limit` up to 500, a log up to 256 KiB →
past Lambda's 6 MB response, history paging 500s every time (only the user's own big logs can cause it). Fix: stop a
page at a byte budget as `/library` does (`json_len`), the client pages on. Demo twin.

## Batch 2: web data (stores/lib) — F4, F5, F6, F7, H7

**F4 Plate search is exponential.** `web/src/lib/plates.ts:18-35` `buildable()`:
`const max = Math.floor(count / (2 * n)); for (let k = 0; k <= max; k++) walk(i + 1, [...side, ...Array(k).fill(kg)])`.
Cost = product of (count/(2n)+1) over sizes, plus array copies. Measured: 7 sizes [10,5,2.5,2,1.25,1,0.5] × 20 (10 of
10 kg and 0.5 kg), one dumbbell: 2.7 s; × 12 each: 318 ms. The API allows 12 sizes × 100. Callers: WeightPicker
`singleOpts` (`loadOptions(inv, 1)`), `progressionHint`'s fallback, `EquipmentSheet.vue:125` (`pairOptions(draft)`
twice per render, every stepper tap). Fix: subset-sum DP over reachable per-side weights (keyed in 0.01 kg), per size
add 0..max plates, keep the fewest plates per weight (store counts per size, not arrays). Keep today's output order
and tie-breaks (the existing plates tests pin them). Test: a large inventory under a time bound (e.g. < 50 ms).

**F5 Sign out mid-workout throws the session away, one tap, no question.** `web/src/components/UserMenu.vue:112-115`
(button at :246); `SessionView.vue:398` puts the menu in the session header; `web/src/stores/auth.ts:86`
`else localStorage.removeItem(ACTIVE_KEY)`. Fix: while `training.active` is set, confirm first ("You have a workout in
progress: signing out discards it.", en + fr). Test: sign out with an active session asks, cancelling keeps it.

**F6 A sign-out that fails offline/5xx leaves the server session valid.** `web/src/stores/auth.ts:74-87`
`await api.post('/auth/logout').catch(() => {}); me.value = null; remember(null)`. The HttpOnly cookie only the
server can clear; the next online load's router guard gets 200 from `/auth/me` and silently signs the previous user
back in (shared device). Fix: on failure keep a `tt-signed-out` flag; while set, `refresh()` retries
`POST /auth/logout` before trusting `/auth/me` (clear the flag on success or on a 401). Test: failed logout, then a
load: no sign-in until the logout went through.

**F7 `finish()` takes any 409 as "already saved".** `web/src/stores/training.ts:240-245`; the API returns 409 also
when a *different* log has the same `startedAt` second (`api/src/routes/tracking.rs:87-92`: `same` is computed, the
status is plain `conflict` either way) → this session is dropped and the other log shown as it. Fix: API returns a
distinct code when it's not the same log (e.g. `reason: "log_exists"` vs `conflict` for the retry), web keeps the
session (and says why); or at least compare `workoutId` web-side. Demo twin. Test: route + store.

**H7 small web data fixes:**
- `web/src/lib/workout-edit.ts` (`duplicateInput`): `key = \`${rest.key.slice(0, 2)}${n}\`` makes "AB10"/"A100"
  (4 chars; API key is 1–3 → `text_length`). Use a prefix of `3 - String(n).length`.
- `web/src/lib/rest-alerts.ts:150-152`: `clearAlarm()` sends nothing while `alertsOn` is false, and after a reload it
  stays false until `refreshSubscription` resolves → `start()`/`discard()` right after a reload leaves a server
  alarm (stray "rest's over"). Send the DELETE whenever `localStorage['tt.push-user']` is set / while unknown.
- `web/src/stores/training.ts:76-82`: the session is read once, no `storage` listener: two tabs (PWA + browser)
  overwrite each other's progress. Listen for `storage` on `ACTIVE_KEY` (reload `active`).
- `web/src/stores/training.ts:54-62` `readActive`: checks only `workoutId`/`index`; a bad `done`/`plan` type throws in
  computeds and `logSet`. Also require `done` an object, `plan` an array when present; drop it otherwise.
- `web/src/lib/session-plan.ts:198-206` `addBlock` (and adds): no cap; past the API's 64 entries / 600 sets a log
  can't be saved (generic error). Refuse such an edit (and see H2 for the API side).

## Batch 3: web UI — G1–G6, G8 (G7: ask the user)

**G1 i18n leftovers.** `web/src/views/WorkoutView.vue:143` `deleteError.value = 'A session of this workout is in
progress: finish or discard it first.'` (shown in English to French users) → a key. `web/src/lib/rotations.ts:20`
`` `Rotation ${n}` `` → `t()`. `web/src/components/ExerciseAnimation.vue:118` `{{ b.sec }}s` → `num()` + `unit.sSuffix`
(built-in tempos are fractional: hammer tilt `pauseBottom: 0.5` shows "0.5s" in French). Consider a test that greps
`.vue`/`.ts` for quoted English sentences assigned to refs (M2 slipped past the key tests).

**G2 Keyboard focus drops to `<body>` when the focused control is disabled or replaced.**
`components/session/TimedSet.vue:118-129` (Play and Pause are separate `v-if`/`v-else` buttons; also when the hold
ends, and Reset `:disabled="phase === 'idle' && side === 0"` at :115) — use one button whose icon/label change.
`components/ui/Stepper.vue:90,124` `:disabled="atMin"/"atMax"`; `views/SessionView.vue:392`
`:disabled="t.active.index === 0"`; `HistoryView.vue:104` (next month); move up/down in `SessionEditSheet.vue:100-101,121-122`,
`RotationSheet.vue:118-121`, `WorkoutView.vue:281-282,315-316`. Fix: `aria-disabled` + ignore the press (as `Switch`
does), or move focus to the other button. In sheets focus otherwise falls out of the trap. Tests: focus stays on
TimedSet start/pause/done and at Stepper ends.

**G3 Reduced motion ignored by CSS transitions.** `components/ui/Sheet.vue:112-117` (slides from `translate-y-full`,
420 ms spring); `<Transition>/<TransitionGroup>` translate/scale classes in `SessionPlanSheet.vue:80`,
`SessionEditSheet.vue:84-86,106-108`, `WorkoutView.vue:252-254`, `RotationSheet.vue:100-102`, `PlateStack.vue:55,69`,
save bars `WorkoutView.vue:352`, `ExerciseView.vue:235`. `<MotionConfig reduced-motion="user">` covers motion-v only.
Fix: `motion-reduce:` variants, or one `@media (prefers-reduced-motion: reduce)` rule in `main.css` zeroing those
transforms (keep a short fade). Also `history/LineChart.vue:130-137` `.chart-line` (no reduced-motion rule;
`stroke-dasharray: 2000` cuts paths > 2000 px → `pathLength="1"` like Sparkline), and `ExerciseAnimation.vue:108`
(under reduced motion the figure is still, yet the play/pause button says "Pause animation" and does nothing: hide it).

**G4 The how-to animation jumps on pause → play.** `components/ExerciseAnimation.vue:32` `const start = Date.now()`,
:43 `(now.value - start) / 1000`: paused (or hidden) time keeps counting. Keep an offset that grows by the paused
time. Test: same phase before the pause and after the resume.

**G5 a11y.** `components/ui/TextField.vue:17,24`: no `aria-invalid`, no `aria-describedby` to the error `<p>` (password
mismatch `PasswordView.vue:80`, rotation name `RotationSheet.vue:96`, username `AdminView.vue:212`).
`RotationSheet.vue:118,121,124` move/remove labels don't name the workout (SessionEditSheet's do). The "next" workout
is shown by colour only (`HomeView.vue:148,153`, `WorkoutsView.vue:69`): add text/sr-only. Save-bar status `<p>`
(`WorkoutView.vue:356`, `ExerciseView.vue:239`) appears pre-filled, so it isn't announced (render the live region
first, fill after).

**G6 small UI bugs.** New workout/exercise: `isNew` counts as dirty (`WorkoutView.vue:54`, `ExerciseView.vue:54`), so
Discard (via `router.replace` → `onBeforeRouteLeave` `window.confirm`) and Back ask even with nothing typed → compare
with `blank()`/`blankExercise()` and skip the guard after `discard()`. Cue list `ExerciseView.vue:209` `:key="i"`:
removing cue 1 of 3 animates the wrong rows, height pops (leave class not `absolute`) → stable ids. `deleteError`/
`resetError` not cleared when the sheet reopens (`WorkoutView.vue:137-153`, ExerciseView). `HistoryView.vue:127`
`open = days.get(keyOf(d))![0]!`: a day with two sessions opens only the first (the sr label names both) → a chooser.
`history/SessionSheet.vue:62` always "· 0 reps · 0 kg lifted" on timed-only sessions → hide zero parts. Session Plan
button `size-[26px]` (`SessionView.vue:431`), in-session edit buttons `size-8`: make them ≥ 40 px hit areas.

**G7 (ask the user first)** `views/SessionView.vue:292-313` + the comment at :252 ("It stays tappable (the next set)"):
in a superset there's no rest between items, so a fast double tap on Log for A1 also logs A2 with its prefill.
Deliberate today. Option: ignore a Log tap within ~400 ms of the previous one.

**G8 perf (measure first).** `SessionView.vue:42,84,388`: the 1 s clock for the header's elapsed time re-renders the
whole session template (formatTarget/blockLabel/describeTempo, new `:animate` objects) → move the elapsed text into a
small child. `RestOverlay.vue:36,57` re-renders per frame for `ringProgress` → drive the ring by a CSS variable/ref.

## Batch 4: API consistency + infra/CI — H2, H4, H5, H6, I2–I5

**H2 refusals a user can hit that come back as `invalid`, or not as our JSON.** `api/src/push.rs:166-168` "endpoint is
not a known push service" (another browser's push service); `api/src/tracking.rs:90-91` "a log has 1 to 64 entries"
while `Workout::validate` allows 24 blocks × 8 items (`model.rs:437-449`) + add-ons; `tracking.rs:133` plates per side
≤ 20 while the inventory allows 100 of each; `routes/library.rs:282` "unknown addon workout" on duplicate; the 256 KiB
body limit (`routes/mod.rs:37`) equals `MAX_LOG_BYTES`, so a log near the cap gets tower-http's plain-text 413 before
`log_large`; bodies read with plain `axum::Json` (login, password change, admin create/update, push subscribe) get
axum's plain-text 400/415/422 without `error`/`reason`. Fix: `Msg::new` codes (+ en/fr + demo twin) or make the limits
agree; a JSON-rejection extractor everywhere; body limit a bit above `MAX_LOG_BYTES`.

**H4 A rotation PUT can put back an old pointer.** `api/src/routes/library.rs:368,375`
`let r = Rotation { …, pointer: input.pointer }; set.upsert(r.clone(), …)`: device B advances the rotation, device A
(opened earlier) renames/reorders it → the pointer goes back. Keep the stored pointer unless the order changed (or a
`rev` on the PUT). Demo twin. Test: an `Interleave` race in `api/tests/races.rs`.

**H5 DynamoDB vs memory store on expired items: the lockout count.** `api/src/store/dynamo.rs:146-147`,
`api/src/auth.rs:195-198`: `lockout::count` (unknown-name and password-change lanes, with a ttl) does
`add("failedLogins", 1)` without `Cond::Exists`; on DynamoDB an expired-but-not-yet-deleted item keeps its old count
(the memory store starts at 1) → 3 wrong current passwords, back 24 h later: 2 tries before the lock, not 5. Fix:
`DynamoStore::update` treats an expired item as new (condition `NOT expired`; on failure delete-if-expired and retry),
or reset the counter when the ttl passed.

**H6 the demo is looser than the API on exercise/workout bodies.** `web/src/lib/demo/server.ts:188-223`: unknown
top-level and nested fields accepted (Rust `Strict`/`deny_unknown_fields` refuse); `Exercise::validate` limits not
checked (name ≤ 80, description ≤ 600, cues ≤ 8 × ≤ 140, muscles 1–6 / ≤ 6, each once); `Workout::validate` limits not
checked (blocks ≤ 24, items 1–8, rounds 1–20, rests ≤ 600, tempo ≤ 10, duration 5–3600, reps 1–100, focus ≤ 120,
notes ≤ 2000, addons ≤ 4 and not itself); a target that doesn't fit gives `invalid` where the API gives
`reps_range`/`timed_no_reps`/`reps_or_duration`/`duration_range` with `block`. Mirror them (matters if phase 5 drives
the demo without the forms).

**I2 OIDC trust = any workflow on main.** `infra/lib/github-deploy-stack.ts:47-51`
`'token.actions.githubusercontent.com:sub': \`repo:${props.repo}:ref:refs/heads/${branch}\``: `issue_comment`,
`pull_request_target`, `workflow_run`, `schedule` workflows run on main with that subject; with `id-token: write`
they can assume the deploy role (≈ admin via the CDK exec role). Not exploitable today (only deploy.yml asks for
`id-token`), but an agent workflow (e.g. the Claude GitHub Action, `issue_comment`) would be. Fix: customize the
repo's OIDC subject (`PUT repos/<o>/<r>/actions/oidc/customization/sub`, `include_claim_keys: ["repo","context","job_workflow_ref"]`,
the user runs it) and trust exactly `…:job_workflow_ref:<o>/<r>/.github/workflows/deploy.yml@refs/heads/main`.
Protect `main` (open item 3a). The user deploys the GitHub stack by hand (`pnpm --filter infra deploy:github`).

**I3 service worker vs deploy order.** `web/pwa/sw.js:18-21` precaches `PRECACHE` from the new `sw.js`;
`infra/lib/train-track-stack.ts:278-286` uploads `index.html`, `sw.js`, manifests… in one unordered sync (only
`assets/*` first, :287). A worker fetched mid-sync can precache the old `index.html` under the new build → offline
launch (the gym) loads a shell whose chunks aren't cached: blank until the next deploy. Fix: deploy `sw.js` in a third
`BucketDeployment` depending on `DeploySite` (or content hashes in `PRECACHE` checked at install). Also `page()`
(`sw.js:45-58`) returns any network response, 403/5xx included → fall back to the cached shell when `!res.ok`.

**I4 infra small.** Log groups without retention: the two custom-resource Lambdas
(`CustomCDKBucketDeployment…`, `CustomS3AutoDeleteObjects…Handler`) → `logGroup`/`logRetention` on both
BucketDeployments, a LogGroup for the provider. `shell.node.addDependency(fn)` (and `pushFn`): API before the web
upload (the API tolerates old shells). `api/rust-toolchain.toml` (CI uses `toolchain: stable`: `deploy.yml:43-46`,
`ci.yml:25-28`) and `.github/dependabot.yml` for `github-actions`. Infra test gaps (`infra/test/stack.test.ts`):
assert `SourceArn` = this distribution on both invoke permissions (:38-45), the API IAM scope with VAPID set (exact
`lambda:InvokeFunction` resource, not a regex, :47-63/:125), `ApiLogs`/`PushLogs` retention, the `/api/*` behavior's
`ALL_VIEWER_EXCEPT_HOST_HEADER`, the SPA rewrite only on the default behavior; `github-deploy.test.ts`: the full
subject.

**I5 DynamoDB Local in CI.** `DynamoStore` has never run (only `cargo check --features aws`). Run
`api/tests/store_conformance.rs` against DynamoDB Local in CI (free; a service container or the jar): it would have
caught F1 and H5 and exercises the condition expressions for real.

## Batch 5: phase-5 design input (read before designing the agent/MCP phase) — I1

**I1 an MCP endpoint can't sit behind `/api/*` as it is.** `infra/lib/train-track-stack.ts:251-258`: `/api/*` → the
function URL via Lambda OAC, `SigningBehavior: always`. So: POST bodies need `x-amz-content-sha256` (MCP clients don't
send it: CloudFront's signature check fails), CloudFront overwrites the viewer's `Authorization` (a bearer key/OAuth
token never reaches the API), and the CSRF guard (`api/src/routes/mod.rs:43-47`) 403s any non-GET without
`x-requested-with: train-track`. It passes locally (no OAC) and fails deployed. Options, no fixed fee: (a) a Lambda
alias with its own `authType NONE` function URL, CloudFront adding a secret origin header the Lambda checks (secret
from a GitHub secret into env); (b) Lambda@Edge origin-request hashing the body and moving the bearer to a custom
header (per-request billing); (c) HTTP API Gateway for that path ($1/M requests). Either way: exempt cookie-less,
key-authenticated MCP requests from the CSRF guard; the key in a header OAC won't touch; MCP shares the API's 20
reserved slots; an infra test for the new behavior. Also H1/H2/H6 (bodies an MCP client sends) and I2 (OIDC) first.

**Cost note.** The push worker is billed while it sleeps until the rest ends: ~11 GB-s per 90 s rest at 128 MB; free
tier covers it, without it ~$0.045/month at 300 rests (near the $0.05 target). Other per-request costs are small.

**Accepted (no fix planned):** a delete's "in use" check racing a save that references the item
(`routes/library.rs:326-335`, `:238-243`) — rare; tolerate dangling ids on read if it ever shows.
