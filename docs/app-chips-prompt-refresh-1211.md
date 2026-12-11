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
