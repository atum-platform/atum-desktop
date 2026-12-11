# App-bot read receipts and the chips wake signal (2026-12-11)

Two bot-side engine commands for app-bot SDK sessions, and the person-side listener that turns
the second one into a chips read within seconds. Requested by Platform for two owner asks: a
"seen" signal on app-bot DMs, and chips that appear right after the bot publishes them.
App-agnostic throughout: no app slug, name or id appears in this code.

Code: `apps/desktop/src/matrix/app-bots/bot-room-signals.ts` (both commands, the projection
reader), wired in `apps/desktop/src/matrix/sdk.ts` (`case 'appBotRead'`,
`case 'appBotChipsSignal'`, room projection `chatChipsRevision`), types in
`apps/desktop/shared/matrix.ts`, listener in `apps/desktop/src/matrix/app-bots/chat-chips.ts`.

## `appBotRead`

```ts
{ kind: 'appBotRead'; roomId: string; eventId: string }  // resolves to eventId
```

- App-bot SDK sessions only.
- Room id must be canonical (`isCanonicalMatrixRoomId`); event id `$` + printable ASCII, 2..1024.
- The bot must be joined to the room (local membership).
- The event is fetched by id from the server (`GET /rooms/{roomId}/event/{eventId}`); its
  `room_id` must equal `roomId`. The live timeline is never consulted (an app-bot client drops
  plaintext events from it, which is why `agentSeen` never fires for plain DMs; it is not reused).
- Sends exactly `POST /rooms/{roomId}/receipt/m.read/{eventId}` with body `{}`: public,
  unthreaded `m.read`, as the bot, on exactly that event. No retargeting, no group branch, no
  `m.fully_read`, no account data, roster or classification writes.
- **Older than the current receipt is a no-op success** (decided with Platform), from the
  caller's view: the event id is returned. The engine does not judge order itself (review R1 P2:
  timestamps are not the server's order). The exact event the bot's receipt already names (its
  synced unthreaded `m.read`, or the last one this session sent, before its sync echo) sends
  nothing; any other event is POSTed, and the homeserver's monotonic handling of unthreaded
  receipts ignores one older than the stored receipt.

Closed error codes (`MatrixAppBotReadFailure`):

| Code | When |
| --- | --- |
| `matrix_app_bot_mode_required` | not an app-bot session |
| `matrix_app_bot_read_invalid` | malformed room or event id |
| `matrix_app_bot_read_not_joined` | bot not joined, or the receipt POST answered `M_FORBIDDEN` |
| `matrix_app_bot_read_event_not_found` | event fetch `M_NOT_FOUND`/`M_FORBIDDEN`, event in another room, or receipt POST `M_NOT_FOUND` |
| `matrix_app_bot_read_unavailable` | anything else (network, rate limit, 5xx) |

## `appBotChipsSignal` (replaces the never-shipped `appBotState`)

```ts
{ kind: 'appBotChipsSignal'; roomId: string; revision: number }  // resolves to the event id
```

- Sends ONE non-state timeline event as the bot: type exactly `io.atum.chat_chips`, content
  exactly `{ revision }`. No `body`, no `msgtype`, no other key, so no client draws a message or a
  room-list line for it, and a plain `io.atum.chat_chips` matches no default notify push rule.
- Not a generic sender: the type is fixed and any field besides `kind`, `roomId`, `revision` is
  refused.
- `revision`: positive safe integer, `1 <= revision <= 2^31 - 1` (`APP_BOT_CHAT_CHIPS_MAX_REVISION`).
- App-bot session only; canonical room id; bot joined.
- **Unencrypted rooms only**, checked twice. Reason: encrypted, the event travels as
  `m.room.encrypted`, which the default `.m.rule.encrypted` / `.m.rule.encrypted_room_one_to_one`
  push rules turn into a notification and unread badge on every client.
  1. Local, cheap early refusal: the SDK's plain-room answer for bot rooms (`plainRoomAnswer`:
     synced encryption state plus the crypto store) must say plain; encrypted or not known in time
     -> `matrix_app_bot_signal_encrypted`, and the server is not asked.
  2. Authoritative (review R1 P1-1: a bot whose `/sync` lags still sees a room the server has just
     encrypted as plain): `GET /rooms/{roomId}/state/m.room.encryption/` through the client's authed
     HTTP, bounded by `localTimeoutMs` 5 s (`APP_BOT_SIGNAL_ENCRYPTION_CHECK_MS`). Only a 404
     `M_NOT_FOUND` means plain. An event there -> `matrix_app_bot_signal_encrypted`. Any other
     answer, error or timeout -> `matrix_app_bot_chips_signal_unavailable` (fail closed).
- Power levels are neither checked nor changed: a timeline event falls under `events_default`
  (0 in a private chat), so a bot at 0 can send it in every app-bot DM.
- Sent raw: `PUT /rooms/{roomId}/send/io.atum.chat_chips/{txnId}` with body exactly
  `{ revision }`, never `client.sendEvent`, whose send path re-decides encryption from the local
  view. What goes on the wire is exactly the plaintext event the authoritative check approved.
- **Known P2 residual:** encryption enabled on the server in the milliseconds between that GET and
  the PUT. A client cannot close this window.

Closed error codes (`MatrixAppBotChipsSignalFailure`):

| Code | When |
| --- | --- |
| `matrix_app_bot_mode_required` | not an app-bot session |
| `matrix_app_bot_chips_signal_invalid` | bad room id, revision out of range / not an integer, or any extra field |
| `matrix_app_bot_chips_signal_not_joined` | bot not joined |
| `matrix_app_bot_signal_encrypted` | encrypted locally or on the server, or the local encryption state not known: nothing sent |
| `matrix_app_bot_chips_signal_forbidden` | the server refused the send (`M_FORBIDDEN`) |
| `matrix_app_bot_chips_signal_unavailable` | the server's encryption answer was not a definite 404 (error, timeout), the send failed otherwise, or it returned no event id |

All read and signal codes are in the SDK seam's closed vocabulary (`src/matrix/sdk-error-code.ts`).

### Why not room state (the power-level finding)

The first version sent `io.atum.chat_chips` as room state. A state type not listed in
`power_levels.events` needs `state_default`, which Synapse's `private_chat` preset sets to 50.
Desktop creates most app-bot DMs itself (`createAppBotRoom` -> `createConversation`,
`preset: private_chat`, no `power_level_content_override`), so the person is 100 and the bot is 0:
the bot could not send that state in existing person-created rooms (only in rooms it created
itself, as `appBotDirectRoomWith` does). Platform will not migrate power levels, so the signal is a
timeline event, which needs only `events_default` (0).

## Desktop listener

- Projection (`sdk.ts` room projection -> `appBotChatChipsRevision`): for a joined room the SDK
  recognises as an official bot's chat (`appBotDmRooms`: the account's marker + current members),
  `MatrixRoom.chatChipsRevision` is the HIGHEST revision among the loaded live timeline's
  `io.atum.chat_chips` events that are plain (wire type is the clear type, not encrypted), not
  redacted, not state, sent by that room's declared `appBot.botUserId`, with content exactly
  `{ revision }` in range. Everything else is ignored. Absent when there is none.
- `useAppBotChatChips` takes an optional `signalRevision` (wired in `app.tsx` only for the
  chips-eligible room whose declared bot is the catalog bot). Above the revision held from the
  last Shell read: one read after `CHAT_CHIPS_REVISION_DEBOUNCE_MS` (250 ms), so a burst
  coalesces. Same or lower: nothing. Before the first read lands nothing extra happens. Each
  revision asks at most once, so a Shell that lags the signal is not polled.
- A failed read holds nothing (review R1 P2): once the first read has failed, the held revision
  counts as 0, so a later signal still asks once (per-revision dedup kept, so a failing Shell is
  not looped on).
- The signal is a wake-up only; chips stay authoritative in the Shell.

### Visibility: the signal is never a message

Every path that turns timeline events into something visible admits only message types, so a
plain `io.atum.chat_chips` event is excluded without new filtering code:

| Path | Where | Why it is excluded |
| --- | --- | --- |
| Transcript | `matrixMessage` (`src/matrix/message.ts`) | returns `null` for any type other than `m.room.message`, sticker, poll start (or a decryption failure) |
| Chat-list preview / last line | `previewOf` / `messageLike` (`src/matrix/room-preview.ts`) | `messageLike` admits only message, sticker, `m.room.encrypted`, poll start |
| Unread dot | `matrixRoomUnread` (`room-preview.ts`) | same `messageLike` test |
| "Has the chat started" | `matrixRoomDialogue` (`room-preview.ts`) | same `messageLike` test |
| Desktop OS notifications | `watchMatrixNotifications` `deliver` (`src/matrix/notifications.ts`) | only `m.room.message` |
| Unread count badge | server `unread_notifications` | no default push rule matches a plain `io.atum.chat_chips` (see residual risk) |
| Search, link previews, unread line, read-up-to | built from projected messages | the event is never a projected message |
| The person's read state (`m.fully_read`, `m.read` / `m.read.private`) | `latestSettledEvent` (`src/matrix/read-receipts.ts`) | skips `io.atum.chat_chips` when choosing the receipt target (review R1 P1-2) |

The read-state fix is deliberately narrow: only the chips signal type is skipped. Narrowing the
receipt target to the transcript's message predicate would leave a notifying non-message event
(a room tombstone's highlight, a call invite) after the last message unacknowledged, so the
server's badge for it would never clear. The signal itself never notifies under default rules, so
skipping it leaves no badge behind.

Tests cover transcript, preview, unread dot, the projected unread count and the person's read
markers (no write for a signal after an acknowledged message; the next message still moves them).

### Residual risk

- A room the person set to "All messages" (`writeRoomNotificationMode` `all`) has a room-specific
  push rule with `notify` and no conditions; Matrix applies room rules to every event type, so the
  homeserver would count (and push) each plain signal in that room. Default and mention-only rooms
  are unaffected. **For Platform:** possible fixes, not made here: a per-account override rule
  `{ event_match type == io.atum.chat_chips } -> []` (dont_notify) written by clients, or a
  homeserver-side base rule. Until then, a person on "All messages" in a bot DM may see a push and
  an unread count for each signal.
- The GET -> PUT window above (P2).
- An encrypted room's `io.atum.chat_chips` (not sendable through this command) would show as
  "waiting for this message" until decrypted, like any encrypted event; it is never projected.

## Verification

Focused vitest: `sdk-plain-rooms.test.ts` "an official bot's read receipt and chips signal",
`chat-chips.test.tsx` "the bot's chips signal revision", and `read-receipts.test.ts`. Against
`origin/main` the first-round tests fail except negative cases; the round-2 tests (authoritative
check, raw send, receipt ordering, read state, failed first read) fail on `1f792eb3`.
`npm run typecheck`, eslint on changed files, `scripts/public_guard.py` pass.
