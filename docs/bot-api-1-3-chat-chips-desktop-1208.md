# Bot API 1.3 composer nudge chips on desktop (`atum.chat-chips/1`)

Date: 2026-12-08 · Slice A3-W (transport, IPC, renderer strip)

Normative contract: atum-platform `packages/protocol/src/bot-api-chips.ts`,
`packages/protocol/conformance/bot-api-chips-v1.json` and the Shell routes in
`apps/shell/src/lib/app-bots/user.ts` (platform `main` `c853a3aed`). This slice changes no send
path, never writes Matrix room state and never touches `m.room.power_levels`.

Every behaviour here is app-agnostic. No file names an app, slug, route or brand; a test
(`chat-chips.test.tsx`, "app-agnostic by construction") fails if one does.

## Wire and transport

- `apps/desktop/shared/bot-api-chips.ts` mirrors the platform's native read/dismiss schemas and the
  static `starter_chips` schema (strict Zod, same limits). `shared/fixtures/bot-api-chips-v1.json`
  is a verbatim copy of the platform conformance file; `shared/bot-api-chips.test.ts` asserts it.
  When the platform file changes, copy it again and rerun that test.
- Negotiation: `MatrixAccount.appRequest({ action: 'manifest' })` sends
  `Atum-App-Chips-Profile: atum.chat-chips/1` (manifest read only). `app-workspace.ts` decodes the
  optional `manifest.starter_chips` beside the manifest, like `app_panel`: absent or malformed is
  `null` and never fails the manifest; a route starter whose route is not declared for the menu or
  composer is dropped alone. `menu(appId).starterChips` carries the result to the window.
- `MatrixAccount.appBotChips(slug, …)` (`electron/matrix/account.ts`) is the one authenticated
  client for `GET /apps/{slug}/bot/chips?room_id=` and `POST /apps/{slug}/bot/chips/dismiss`
  (`{ room_id, instance_id, expected_revision }`), domain bearer only, `redirect: 'error'`, 10 s
  timeout, 16 KiB body cap, account-generation fenced. A 409 `revision_mismatch` becomes
  `{ kind: 'revision_mismatch', revision }`; any other failure throws
  `matrix_app_bot_chips_unavailable`. Inputs are re-checked before they leave main.
- IPC: `window.atumMatrix.apps.botChips(appId, roomId)` and
  `botChipsDismiss(appId, { roomId, instanceId, expectedRevision })` (`ui-preload.ts`), handled in
  `main.ts` beside the other `appBot*` kinds. Main resolves the slug from the catalog and serves only
  the owner's exact joined, **plain** one-to-one room with that catalog bot
  (`isDirectAppBotRoom` on main's own room state).

## What people see

`src/matrix/app-bots/chat-chips-strip.tsx` + `chat-chips.css` (Kit tokens only, monochrome:
`accent` = selected fill + semibold, `neutral` = hairline pill, `subtle` = quiet fill, muted ink).
One horizontal row of up to four pills directly above the composer, optional panel glyph, and a
small `×` only when `dismissible === true`.

Locked accessibility copy (Neon): strip `aria-label` "Suggested actions" / "Gợi ý thao tác";
dismiss `aria-label` "Dismiss suggestion" / "Ẩn gợi ý". Other locales read English. No other
user-facing string was added; chip labels come from the bot or the manifest.

### Visibility (`chat-chips.ts`)

- Read only when `chatChipsRoomEligible`: `directAppBot` for this room, app available, bot active,
  direct + joined, `encrypted === false` and not `encryptionPending` (fail closed), not an assistant
  room, not a thread composer, account ready.
- Shown only when also `chatChipsComposerIdle`: composer ready, no reply/edit bar, no voice note
  recording, an empty draft (any character hides it) and no staged files.
- Starter chips only when no server chips are visible, the Shell answered
  `revision === 0 && !cleared`, and the loaded live transcript has no message from the person.
  An unavailable endpoint shows nothing (not starters).

### Refresh

- One read on eligible DM open (or scope change; the last applied set for that chat, cached in memory for up to 24 h, shows meanwhile and is replaced only by a different revision or `cleared`), on window `focus` / `visibilitychange` (at most
  every 15 s: every app read shares one hourly bucket), on `online`, and after the bot's newest
  message changes a short backoff (0.8 / 2 / 5 / 10 s) that stops once a read shows a newer
  revision (2026-12-11, see `app-chips-prompt-refresh-1211.md`).
- Every answer is checked against `{account, room, slug, requestSeq}`; stale or other-room answers
  are dropped. A failed read changes nothing and is never surfaced: ordinary chat is unaffected
  (also when an older bridge lacks the methods or throws synchronously).
- Expired chips (`expires_at <= now`) are filtered client-side, and a timer re-evaluates at the next
  expiry so a chip leaves without waiting for a read.

### Taps

- `reply`: fills the composer and focuses it. **Never sends.**
- `route`: opens the chat's app panel on the route with a validated `start_param`, only if the
  route is declared in the app's menu/composer actions right now (same path as A2-W rich route
  buttons, `onAppAction`); otherwise its safe HTTPS `url` fallback, else nothing. Starter routes
  have no fallback.
- `url`: the person's browser via `window.atumMatrix.openLink`, HTTPS without credentials only.

### Dismiss

- Optimistic: the `instance_id` hides at once; `POST …/dismiss` with the last read revision.
- `409 revision_mismatch`: read again cleanly. If the chip is gone the intent is dropped; if it is
  still there it stays hidden and is dismissed again against the newer revision. After two
  mismatches for the same chip the intent is let go (no loop).
- Offline / unavailable: the intent stays pending in memory, scoped to
  `(accountKey, slug, roomId, instanceId)`, keeps the chip hidden across reads and remounts, and is
  reconciled on the next successful read (sent again, or dropped when the chip is gone). An account
  switch or sign-out drops every other account's intents. A restart reads the platform's truth.

## Verification (2026-12-08, MacBook Air, no packaging)

- `npm run typecheck` (boundary + renderer + consumer-browser + electron): pass.
- `npx vitest run --project electron shared/ electron/matrix/account-domain.test.ts
  electron/matrix/app-workspace.test.ts electron/matrix/app-host-composition.test.ts
  electron/matrix/ipc-policy.test.ts`: 1801 passed, 1 skipped (pre-existing).
- `npx vitest run --project ui src/matrix/app-bots/`: all pass (incl. 25 new chips tests).
- `npx vitest run --project ui src/matrix/app.test.tsx`: 553 passed (incl. 3 new integration tests).
- `eslint --quiet` on touched files: clean (the `shared/matrix.ts` import-order error is
  pre-existing on `main`; `shared/` is outside `npm run lint`).

## Known limits / follow-ups

- "No user messages" reads the loaded live window; a room whose own messages are only in unloaded
  history could briefly show starters until history loads. Acceptable for the fresh-DM use case.
- Pending dismiss intents are in-memory only by design.
- No live Shell verification yet: `BOT_API_CHIPS_EMIT` and app approval are platform-side gates.
