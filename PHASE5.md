# Phase 5 — Agent (MCP) design

**Shelved (2026-12-21)**: replaced by `coach` (`.claude/skills/coach`, `api/src/coach.rs`). Kept for reference.

Decided with the user (session 24). Each **Decision** lists the options and what was chosen. Add ideas anywhere,
or in **Your ideas** at the end.

## 1. What it is, in one paragraph

An AI assistant (Claude Code, Claude Desktop, the Claude app…) connects to Train Track as an **MCP server**: a
standard way for an assistant to call "tools" on a service. You'd say "add a mobility day to my rotation" or "make
me a harder version of workout B"; the assistant reads your library through read tools and **proposes** changes
through write tools. Proposals land as **drafts** in the app; nothing changes your program until you open the
draft, see what it changes, and accept it.

## 2. How a request flows

```
assistant ──HTTPS POST /api/mcp──▶ CloudFront ──▶ Lambda@Edge ──signed──▶ API Lambda (Rust)
  Authorization: Bearer tt_…         (same          • refuses a body > 1 MB    • checks the key (hash in DynamoDB)
  body: JSON-RPC "tools/call"        domain)        • hashes the body           • runs the tool (same code as the
                                                    • moves the key to            web's routes, same checks/caps)
                                                      x-tt-key (CloudFront      • writes a draft, or answers
                                                      would overwrite              a read
                                                      Authorization)
```

- The API Lambda stays reachable **only** through CloudFront (as today): no new public door.
- The edge function is ~30 lines of Node (Lambda@Edge runs only Node/Python), on the `/api/mcp` behavior only:
  the web's requests don't go through it.
- Transport: MCP "Streamable HTTP", **stateless**: each POST is one JSON-RPC request answered with one JSON
  response (no long-lived stream, which Lambda handles badly). No session to keep between calls.
- Cost: Lambda@Edge ≈ $0.60 per million requests + duration, no free tier, no fixed fee. A few hundred calls a
  month is a fraction of a cent. Its logs land in the region of the edge that served the call (one log group per
  region it ran in; the stack can't set their retention ahead, a small cleanup script can).

## 3. Decisions

### D1. Which assistants should be able to connect? (drives D2)

- (a) Desktop/CLI clients you configure by hand (Claude Code, Claude Desktop, Cursor…): they accept a URL + a
  header, so a static API key works.
- (b) Also the Claude **web/mobile** app's custom connectors: those sign in with **OAuth** (a "Connect" button,
  a consent screen in Train Track), not a pasted key. *To verify against Claude's current connector docs before
  deciding.*

**Decided: (a)**, mostly Claude Code CLI.

### D2. How the assistant proves who it is

- (a) **API keys**: you create a key in Settings, copy it once into the assistant's config. Simple, small.
- (b) **OAuth 2.1** (PKCE, dynamic client registration): the assistant sends you to a Train Track page, you sign
  in and approve, it gets a token. Needed for (D1 b); much bigger (an authorization server in the API: ~3 new
  endpoints, a consent screen, token refresh), and a bigger security surface to review.
- (c) Keys now, OAuth later as its own step, the tools unchanged.

**Decided: (a) API keys.** OAuth only if a web/mobile connector is ever wanted (its own later step; the tools
don't change).

### D3. Keys (if D2 a/c)

Proposal: Settings → **Assistant keys**.
- Create: you name it ("Laptop – Claude Code"), the key is shown **once** (`tt_` + 32 random bytes; the prefix
  lets GitHub's secret scanning and you recognise it). Stored as a SHA-256 hash only (like sessions).
- List: name, created, **last used**, scope. Revoke: immediate.
- At most 5 keys per account. A disabled/deleted account's keys stop working (as sessions do).
- Options for you:
  - **Scope** per key: *read only* / *read + propose drafts*. → both, chosen at creation.
  - **Expiry**: never / 30 / 90 days. → offer it, default 90 days.
  - Show the ready-to-paste config snippet (Claude Code / Desktop JSON) after creating. → yes.

### D4. What the assistant can read

| Tool | Returns | Notes |
|---|---|---|
| `list_exercises` | your library (built-ins + your own), shown names, muscles, tracking | |
| `get_exercise` | one exercise in full, its animation | |
| `list_workouts` / `get_workout` | workouts with blocks, targets | |
| `get_rotations` | rotations, which is active, what's next | |
| `get_equipment` | plate inventory, what loads you can build | lets it suggest real weights |
| `get_history` | recent sessions: per exercise sets × reps × weight, difficulty | **your call**: training data to a third-party AI |
| `get_animation_schema` | the keyframe format + an example | so it can write animations that validate |
| `list_drafts` | its own proposals and their state (pending/accepted/rejected) | so it can follow up |

**Decided: `get_history` included.** (A per-key scope can still leave it out.)

### D5. What the assistant can propose (always as a draft)

- New exercise (with or without an animation), changes to one of your exercises.
- Changes to a **built-in** exercise? (They'd be stored as your edits, like editing in the app.) → yes, as a draft.
- New workout, changes to a workout.
- Rotation changes (new rotation, reorder)? → yes, as a draft.
- Deleting things? → **no** (you delete in the app; fewer ways for a confused assistant to hurt).
- Logging a session or editing history? → **no**.
- Preferences, equipment, account? → **no**.

**Decided: as above.**

### D6. What a draft is

- (a) A **proposal item** next to your data (`USER#<u>` / `DRAFT#<id>`): what it targets (new / an existing id and
  the version it was based on), the proposed content, the assistant's note ("why"), which key made it, when.
  Accepting applies it through the same save code as the editors (all checks, caps, the stale-version check: if
  you edited the workout since, you're told and see the newer base).
- (b) A `status: draft` on the item itself (the field exists already, unused). Works for new items only: a
  change to an existing workout would need a shadow copy anyway, and draft items would leak into lists/rotations.

**→ (a)**. Limits: 20 pending drafts per account; a draft not looked at in 30 days expires (DynamoDB TTL, free).

### D7. Reviewing drafts in the app

Proposal:
- A badge on Today (and in the menu): "2 suggestions from Claude Code".
- A **Suggestions** screen: each draft with its note, then a **diff**: for a workout, blocks/sets/targets
  before → after (added green, removed struck, changed highlighted); for an exercise, fields + the animation
  playing (new vs current side by side).
- Buttons: **Accept**, **Edit then accept** (opens the editor prefilled), **Reject** (optional reason, visible to
  the assistant through `list_drafts`).
- Motion/a11y at the same bar as the rest (the diff readable by a screen reader, reduced motion).
- Demo mode: a couple of sample drafts so visitors see it (the demo can't be connected to an assistant).

**Decided: as above.**

### D8. Abuse and safety

- Wrong keys: counted per key prefix/IP, locked after a burst (like sign-in lockouts), JSON-RPC error.
- Rate limit per key: e.g. 60 calls/min, 20 drafts/hour (a DynamoDB counter, like the alarm starts).
- The MCP path gets the existing body caps (library 4 MiB, 200 exercises, 60 workouts…): drafts are checked when
  made *and* when accepted.
- CSRF guard: exempt only requests that carry `x-tt-key` and **no** session cookie (a browser can't add that header
  cross-site anyway).
- Text the assistant writes (names, notes, cues) is shown as plain text, never HTML.
- Concurrency: the MCP shares the API's 20 reserved Lambda slots. Option: its own function (same binary) with
  e.g. 5 slots, so an assistant stuck in a loop can't slow the app. → **own function**, no extra cost.
- Phase 5 ends with a security review of this whole surface (planned already).

### D9. Language

The assistant writes in whatever language you talk to it; drafts keep that text. Built-in names: the tools return
both English and the Québec French, and the tool descriptions tell it to answer in your app language? → your call.

### D10. New exercises and their animations

Today a built-in's animation is code (`web/src/animations`, keyed by exercise id); an exercise of your own can
carry its own `animation` (keyframes JSON, checked by `animation_spec` on save; a bad one is refused). The API
doesn't know the built-ins' keyframes.

How a new exercise from the assistant would get its animation:
- (a) **It writes the keyframes** from `get_animation_schema` (the format, the rig's joints and limits, a couple of
  built-in examples). Checked on draft and on accept. Quality: an assistant can make a valid but clumsy movement.
- (b) **It starts from a built-in's animation** (`get_animation` returns a built-in's keyframes, e.g. "bent-over
  row" for a new "seal row") and changes what differs (props, angles, tempo). Needs the built-ins' keyframes
  exported as JSON at build time for the API (no copy by hand). Usually looks better than (a).
- (c) **No animation**: the exercise shows its muscle map and cues; you add one later.
- Review: the Suggestions screen plays the animation in every view (side, front, 3/4), at full speed and slowed,
  and runs the **figure audit** checks (draw-order pops, a hidden moving limb) in the browser, flagging any it
  finds before you accept. Muscles: the tool description asks for main/helper muscles against standard references
  (the rule this repo follows for built-ins) and a short source note.
- Into the catalog for everyone: an exercise you like can become a built-in later through a normal code change
  (`program.json` + animation file, in a Claude Code session in this repo, reviewed, deployed).

**Decided: (a) + (b) + (c) all allowed**, the tool says to prefer (b); review with preview + audit flags.
Becoming a built-in: D13.

### D13. From suggestion to catalog (the official pipeline)

One path, four stages; each has a clear owner and a check.

1. **Suggested** (the assistant, through MCP): a draft. You accept it: it's your own exercise (`EX#<id>`), with a
   **slug id** (`seal-row`, not a random one: the assistant proposes it, the API checks it's free in the catalog
   and in your library).
2. **Tried**: you use it in workouts for a while (its history builds up under that id).
3. **Nominated** (admin, in the app: "Propose for the catalog" on the exercise, or the MCP tool
   `nominate_for_catalog`): a `CANDIDATE#<id>` item with a snapshot of the exercise, who nominated it, when.
   An admin-only MCP tool `get_catalog_candidates` returns them.
4. **Promoted** (a Claude Code session **in this repo**, a project command `/promote-exercise <id>`):
   - reads the candidate through MCP (the admin key: no AWS credentials needed);
   - adds it to `api/seed/program.json` **keeping the same id**, with its Québec French (`fr`), muscles checked
     against standard references (the repo's rule, sources noted in the commit);
   - turns its keyframes into a built-in animation file (`web/src/animations/…`), polishes it, runs
     `audit:figure`, and a `ui:check` burst of every view for **your approval of the movement** (the UI bar);
   - tests, a reviewer subagent, a commit. You push; the deploy makes it a built-in for every user.
   - **Same id = no migration:** after the deploy, your own copy is shadowed by the built-in (the library
     already ignores an own exercise with a built-in's id), your workouts and history point at it unchanged;
     the stray copy and the candidate are cleaned up on the next read (`promoted`).

The doc for it (`docs/catalog.md`) and the command live in the repo, so any session follows the same steps.

**Decided: this pipeline**, slug ids, nominating from the app or MCP. `/promote-exercise` is a project skill
(`.claude/skills/`, the user OK'd writing there).

### D11. Proposing for another account

Keys belong to one account; today an admin can manage accounts but not see their data.
- (a) **The other user makes their own key** and uses it (or hands it to you). Nothing new, but they need to set
  it up, and a key handed over is a key that can leak.
- (b) **An admin key**: an admin can create a key with an "other accounts" scope; tools take `user: "sam"`.
  The draft lands in **Sam's** Suggestions ("from anthony, via Claude Code"), Sam accepts or rejects in their app.
  Reads for Sam: library, rotations, equipment (needed to build a sensible rotation); Sam's **history** only if Sam
  turned on "Let admins see my history for suggestions" (Settings, off by default).
- (c) Like (b), plus the admin can accept on Sam's behalf (e.g. Sam doesn't want to deal with it). Bigger power
  for a leaked admin key: it could rewrite anyone's program.

**Decided: (b)**. Sam keeps the last word; a leaked admin key can only *suggest*. The admin screen shows each account's
pending suggestions from you. A note: text Sam typed (exercise names, notes) reaches your Claude Code session as
tool output; tool results mark it as the user's data, not instructions, and Claude Code's own permission prompts
still guard your machine.

### D12. DDoS and cost: stopping an attack at $1–10

What's in front of it today, for the whole site:
- **CloudFront + AWS Shield Standard** (free, always on): absorbs network-level floods (SYN, UDP, reflection).
  The API Lambdas can't be hit directly (OAC).
- **No WAF** (monthly fee, against the cost rule): nothing blocks an HTTP flood by rate. Anyone can send many
  HTTPS requests, to `/api/mcp` as to any page. The money goes on CloudFront requests (free 10 M/month, then
  ~$1 per million) and on whatever runs per request.

The budget alert alone can't stop at $1–10: billing data lags by hours. So: **automatic circuit breakers** on
CloudFront's own metrics (free, 1-minute, us-east-1), each a CloudWatch alarm (we use none of the free 10 yet)
→ SNS → a small Lambda that flips a switch. No fixed fee.

1. **Junk dies cheapest.** A CloudFront Function (viewer request, $0.10 per million) on `/api/mcp` refuses a
   request without a well-formed key (`Bearer tt_` + 43 chars), a non-POST, or no JSON type: no Lambda runs.
   Only well-formed requests reach Lambda@Edge (~$0.63 per million) and the API (a wrong key: one read, then the
   lockout). The MCP function has its own few slots: a flood is throttled there (not billed), the app keeps its 20.
2. **Breaker 1: MCP off.** Alarm: the gate function's invocations over e.g. 20 000 in 5 minutes (normal use:
   hundreds a day). The Lambda sets `mcp = off` in a CloudFront KeyValueStore the gate reads ($0.03 per million
   reads, no fixed fee): every MCP call is refused at the gate. Stays off until you turn it back on.
3. **Breaker 2: site off.** Alarm: the distribution's requests over e.g. 2 M in an hour (normal: a few
   thousand a day). The Lambda **disables the distribution**: nothing is served, nothing billed, until you
   re-enable it. This is the hard stop; it takes the app offline too.
4. **Back on**: `pnpm --filter infra breaker:reset` (your AWS credentials), and an email from each alarm.
   The next deploy leaves a tripped breaker tripped (the switch isn't in the stack's template).

Rough cost before a stop: alarms see 1-minute data and act in a few minutes, so a flood of 10 000 requests/s
runs ~3–5 min ≈ 2–3 M requests ≈ $1–3 (most inside the free 10 M). A huge botnet (100 000/s) would overshoot to
~$10–30 before breaker 2 acts. The thresholds are tunable.

**Alternative to look at: CloudFront's flat-rate Free plan ($0/month).** No overage charges at all, WAF with
IP rate limiting included, and "blocked DDoS attacks and requests blocked by AWS WAF never count against your
usage allowance". But: not for accounts on AWS's Free Tier; it seems to expect a custom domain (one apex
domain per plan; a domain is a yearly fee); custom response header policies aren't on Free (our strict CSP
would move to a `<meta>` tag); no KeyValueStore; Lambda@Edge still billed per request. Worth checking for your
account; the breakers work either way.

**Decided: breakers 1 + 2** (breaker 2 taking the app offline is accepted as the last resort).

Everything else (who can do what): keys hashed, scoped, expiring, revocable; drafts only (nothing changes without
a tap in the app); per-key rate limits; lockout on wrong keys; bodies capped; the security review at the end.

## 4. Build order (once decided)

1. Keys: model, routes, Settings screen, demo twin. Tests.
2. MCP endpoint (stateless JSON-RPC: `initialize`, `tools/list`, `tools/call`), read tools. Locally first.
3. Drafts: model, write tools, accept/reject API, stale checks. Tests (incl. races).
4. Suggestions screen + diff + badge. ui:check/axe.
5. Infra: CloudFront Function + edge function, `/api/mcp` behavior, MCP function + slots, kill switch, infra
   tests. Breakers (alarms, KeyValueStore, the switch Lambda, `breaker:reset`). Deploy, connect Claude Code.
5b. Catalog pipeline: slug ids, nominate, `get_catalog_candidates`, `/promote-exercise` + `docs/catalog.md`.
6. Security review of phase 5; (later) OAuth if chosen in D2.

Each step reviewed by a subagent, as usual.

## 5. Your ideas

- 
