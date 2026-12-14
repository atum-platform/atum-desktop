# Message a saved contact's assistant (REQ-CONTACTS-MESSAGE-ASSISTANT-01, 2026-12-14)

The initiator half of contacts reach. D2 (`contacts-discovery-reach-d0-d2-1213.md`) let an owner allow saved
contacts to message their assistant; until now Desktop had no way to *start* that chat from the other side.
A saved contact's card in Personal Contacts now offers **Message their assistant** next to **Message**.

## Wire (Shell `matrix-strangers.ts`, `matrixPublicAgentStart`)

`POST ${platform}/api/matrix/v1/public-agents/start`, Bearer only (the same native pipeline as every other
assistant-reach call: no cookies, no redirects, no query string), body exactly `{ "ownerMxid": "@person:domain" }`.

- `ownerMxid` must be a person (`isHumanMxid`: not `@agent-*` / `@app-*`) and never the caller. Desktop refuses
  anything else in the preload, the IPC policy and the native client, so no request leaves the Mac.
- `200`: `{ room, state: "active" | "preparing", sessionId: null, attribution: { ownerMxid, ownerDisplayName,
  assistantDisplayName, kind: "assistant" }, reused }`. Desktop requires `room` to be a room ID, reads `state`,
  `reused` and `attribution` when well-formed, and ignores extra keys. An `attribution.ownerMxid` other than the
  person asked about is refused (treated as unavailable).
- `403` (any reason: `friends_only`, `invite_denied`, `blocked`, `not_allowed`, ...) and `404` → one neutral line.
- `429` (`Retry-After` kept) → rate-limit line. `401`, `503`, network, malformed → try-again-later line.

## Desktop path

| Layer | File | What |
| --- | --- | --- |
| Contract | `apps/desktop/shared/matrix-assistant-reach.ts` | `parseContactAssistantStartInput`, `decodeContactAssistantStart`, optional bridge method `startContactAssistant` |
| Native client | `apps/desktop/electron/matrix/assistant-reach.ts` | `requestContactAssistantStart` (reuses `send` and `assistantReachHttpError`) |
| Account | `apps/desktop/electron/matrix/account.ts` | `assistantReachStartContactAssistant` via `runBotCommsDomain` (owner MXID fence) |
| IPC | `ipc-policy.ts`, `main-assistant-reach.ts`, `main.ts` | new op `start-contact-assistant` on the existing `assistant-reach` envelope; 30 s timeout |
| Preload | `apps/desktop/electron/matrix/ui-preload.ts` | validates input and identity fence before invoking |
| Renderer | `apps/desktop/src/matrix/contacts/contact-assistant.ts`, `contacts-dialog.tsx` | button, pending state, room open, notices |

No new IPC channel, auth plumbing or HTTP client: everything rides the D2 assistant-reach path.

## UX

- Shown only for a signed-in owner, a saved person whose account is available, who is not oneself, not one of
  one's own assistants or apps, and not ignored; and only when the preload has the call (older builds hide it).
- With the action present, **Message** and **Message their assistant** share their own row above Edit / Remove,
  so the longer label (e.g. Vietnamese) never squeezes the destructive action.
- Pressing it shows `Starting chat…` with a spinner. The button is `aria-disabled` rather than `disabled`, so
  keyboard focus stays put; a second press is ignored.
- On success the chat opens through the dialog's normal `onOpenRoom` (closes the dialog, selects, navigates).
  If Matrix sync has not delivered the room yet the card waits for it; an invitation is accepted with
  `join { select: false }` and then opened. After 20 s without the room the card says the chat is being set up
  (`visitorPreparingBody`, a notice, not a failure); pressing again reopens the reused room.
- Every answer is fenced by account (userId + deviceId), the card (Back / another contact / removal resets it),
  a request serial, and unmount: a late reply never opens a room.

## Copy

All words are the already-locked Neon table `copy-contacts-discovery-reach-v1-20261213`
(`src/matrix/contacts-discovery-reach-copy.ts`), section "visitor", in all five desktop locales
(en, vi, zh, zh-hant, ja). Nothing new was written:

| Use | Key | en |
| --- | --- | --- |
| Button | `visitorMessageAssistantAction` | Message their assistant |
| Pending | `visitorStartingChat` | Starting chat… |
| 403 / 404 / refused input | `visitorRefusalUnavailable` | This assistant isn’t accepting messages right now. |
| 429 | `visitorRateLimited` | You’ve started several assistant chats recently. Wait a while and try again. |
| 401 / 503 / network | `visitorTemporarilyUnavailableNotice` | This assistant is temporarily unable to reply. Try again later. |
| Slow sync | `visitorPreparingBody` | Setting up this assistant conversation. Your first message will go through shortly. |

The Personal Contacts table (`contacts/copy.ts`) stays byte-identical to its lock fixture.

## Verification

- `npx vitest run src/matrix/contacts/ src/matrix/assistant-card/contacts-reach-row.test.tsx
  src/matrix/contacts-discovery-reach-copy.test.ts electron/matrix/assistant-reach.test.ts
  electron/matrix/ipc-policy.test.ts electron/matrix/ui-preload.test.ts`: 11 files, 276 tests passed.
- `npm --prefix apps/desktop run typecheck` (boundary + 3 tsc projects) passed.
- `npx eslint --quiet` on every touched file passed.

## Follow-ups (not in this change)

- Live end-to-end against a staging Shell with `ATUM_MATRIX_CONTACT_REACH_ENABLED` on (needs two accounts).
- A `state: "preparing"` room opens like any other; a dedicated preparing banner in the chat itself is
  separate work.
