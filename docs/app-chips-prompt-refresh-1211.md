# App chat chips: prompt refresh after a bot reply (2026-12-11)

## Problem

Owner test 2026-12-11: an integrated app published new composer chips about 1 s after its reply,
and Desktop showed them about 3 minutes later. Desktop read chips once, 800 ms after a new bot
message. Apps publish chips just after the reply on purpose (so the reply is never delayed), so
that single read could land first; the next read then waited for window focus, visibility or
`online` (focus reads at most every 15 s).

## Change (`apps/desktop/src/matrix/app-bots/chat-chips.ts`)

Decided with the app team; no server push for now.

- `CHAT_CHIPS_MESSAGE_BACKOFF_MS = [800, 2000, 5000, 10000]`: after a new bot message in the open
  chat, Desktop reads at those offsets and stops as soon as a read returns a `revision` greater
  than the revision held before the message. If nothing was held yet for the chat, the first
  answer in the sequence sets the bar.
- A newer bot message restarts the sequence; a chat/scope change or unmount cancels it.
- Each step waits for the previous read to settle (a slow read pushes later steps back, it never
  stacks a second read), and joins a read already in flight for the same chat instead of adding
  one. At most four extra reads per bot message.
- No read is issued where none was before: no chips capability on the bridge, or no eligible
  scope, ends the sequence at its first step.
- Focus / visibility / `online` reads and the 15 s focus gap are unchanged. No app slug or name is
  involved; the "app-agnostic by construction" test still guards the file.

Internals: `read()` now returns the answer it applied (or `null` when it failed or was overtaken),
or `null` without a promise when no read was issued; the hook's public `refresh()` stays
fire-and-forget.

## Verification (MacBook Air, shared deps, no packaging)

- `npx vitest run src/matrix/app-bots/chat-chips.test.tsx` (apps/desktop): 34 passed. The new
  "after a bot message: short backoff" tests (publish at +1 s shown at the 2 s read then stop;
  exact 0.8/2/5/10 s reads then nothing; newer message restarts and cancels; chat change cancels;
  one read in flight) fail against the previous `chat-chips.ts` (6 failures).
- `npm run typecheck` (apps/desktop): pass.
- eslint on the two changed files: 0 errors (4 pre-existing padding warnings in the test file).
- `python3 scripts/public_guard.py --base origin/main --head HEAD`: PASS.

## Follow-up: keep the last chips on screen across chat opens (2026-12-11)

Owner report (via the app team): chips reloaded from scratch on every chat open; the app's web
client keeps the last chips on screen and refreshes them quietly.

- `chat-chips.ts` keeps the last applied set per chat in an in-memory map keyed by the same
  `(account, slug, room)` scope key `read` uses, with its `revision` and the time the platform
  answered. On open, that set renders immediately (same render, no empty frame) while the existing
  read runs.
- A read with the same `revision` and `cleared` keeps the object on screen as it is; a different
  `revision`, or `cleared`, replaces it. Every applied read refreshes the entry.
- `CHAT_CHIPS_CACHE_TTL_MS` = 24 h: long enough to cover a working day of switching between chats,
  short enough that a window left open overnight never opens a chat on yesterday's suggestions.
  Each chip's own `expires_at` still filters as before.
- Dismissals: a confirmed dismissal also removes the chip from the cached set, even when it
  confirms after the person left the chat. Unconfirmed (offline) intents keep the chip hidden from
  the cached set, including on the frame before the hidden-set state catches up. The existing
  dismissal fencing is unchanged. A cached chip can be dismissed before the read answers; a stale
  revision gets the existing `revision_mismatch` re-read path.
- Accounts: entries are keyed by account, and `retainChatChipsAccount` (renamed from
  `retainChatChipDismissals`; called by the hook and by the shell in `app.tsx`) drops every other
  account's intents **and** cached sets on switch or sign-out. A scope change shows only that
  scope's own entry.
- **Storage choice: in memory for the session, not `localStorage`** (`src/lib/storage.ts` is the
  persistence choke point that was considered). Pending dismissal intents are memory-only by
  design ("a restart reads the platform's truth"). A persisted cache would outlive them, so after
  a restart it could briefly bring back a chip the person dismissed offline. Persisting would also
  leave app-declared DM content on disk for a marginal gain: only the first open after a restart.
  This matches `agent-attribution-store.ts` (in-memory, wiped on account switch). The cache holds
  only the chips read response (no tokens or credentials).

Verification: chat-chips vitest 40 passed. The six new "cached chip set per chat" tests (cached
set before the read answers; same revision keeps the object; different revision or cleared
replaces it; TTL; dismissed chip not resurrected, confirmed in-chat, confirmed after leaving, and
pending offline; account isolation) all fail against the previous `chat-chips.ts`. Removing the
cache-side dismissal patch or the same-revision keep each fails its own test. `npm run typecheck`
passes, eslint has 0 errors on the changed files, and `public_guard` passes.

## Review round 2: the cache across composer remounts (2026-12-11)

Cross-family review of PR #337 found two P1s where the cache and a remounted composer interacted.

- **A confirmed dismissal undone by a reopened chat's GET.** The POST only fenced reads on its own
  composer instance. Now a module-level floor per scope (`dismissFloors`) records the revision each
  confirmed dismissal reached and a dismissal epoch. A GET issued before that confirmation that
  answers an older revision is never applied, and the patched cached set is shown instead.
  - The floor applies only to reads issued before the confirmation. Reads issued after it are the
    platform's truth whatever their revision, so a floor can never block a chat for the rest of
    the session (for example if revisions were ever reset).
- **A GET from an unmounted composer writing state or the cache.** Each composer has an `alive`
  flag. After unmount, its reads write neither state nor cache, and the follow-up reads that a
  late dismissal confirmation triggers are not issued. A confirmation still patches the shared
  cache and floor, but only for the account last retained.
  - `retainChatChipsAccount` records the retained account. The cache and floors are never written
    for a scope outside it, so a GET answering after sign-out or an account switch repopulates
    nothing. It also drops the other accounts' floors.
- **P2: focus/online join an in-flight read** for the same chat instead of adding a second. Coming
  back online, it asks again only if that read failed.
- **P2: expiry on render.** A cached set shown on open is filtered by `expires_at` at the current
  time, not the previous chat's clock, so a chip that expired while the person was away never
  shows for a frame.

Verification: chat-chips vitest 45 passed. The five new "cached chips across composer instances"
tests all fail on `1b027b36`, and removing any one guard (floor, alive check, account gate,
in-flight join, render-time clock) fails exactly its own test. The existing focus/online test now
lets the focus read settle before `online`, per the join rule. `npm run typecheck` passes, eslint
has 0 errors and 0 warnings on the changed files, and `public_guard` passes.
