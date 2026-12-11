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
- **Older than the current receipt is a no-op success** (decided with Platform): the event id is
  returned and nothing is sent. "Current" is the bot's synced unthreaded `m.read` receipt and the
  last receipt this session sent (covers the gap before the sync echo). Order is compared by the
  events' `origin_server_ts`; a request for the current event itself is also a no-op. When the
  current receipt's timestamp cannot be learned, the receipt is sent (Synapse itself ignores an
  unthreaded receipt older than the stored one).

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
- **Unencrypted rooms only.** The SDK's plain-room answer for bot rooms (`plainRoomAnswer`:
  synced encryption state plus the crypto store) must say plain; encrypted, or not known in time,
  is refused and nothing is sent. Reason: encrypted, the event travels as `m.room.encrypted`, which
  the default `.m.rule.encrypted` / `.m.rule.encrypted_room_one_to_one` push rules turn into a
  notification and unread badge on every client.
- Power levels are neither checked nor changed: a timeline event falls under `events_default`
  (0 in a private chat), so a bot at 0 can send it in every app-bot DM.
- Sent through `client.sendEvent` (the normal send path; it would encrypt in a room the crypto
  store knows is encrypted, as a second guard).

Closed error codes (`MatrixAppBotChipsSignalFailure`):

| Code | When |
| --- | --- |
| `matrix_app_bot_mode_required` | not an app-bot session |
| `matrix_app_bot_chips_signal_invalid` | bad room id, revision out of range / not an integer, or any extra field |
| `matrix_app_bot_chips_signal_not_joined` | bot not joined |
| `matrix_app_bot_signal_encrypted` | room encrypted, or its encryption state not known: nothing sent |
| `matrix_app_bot_chips_signal_forbidden` | the server refused the send (`M_FORBIDDEN`) |
| `matrix_app_bot_chips_signal_unavailable` | anything else |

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

Tests cover transcript, preview, unread dot and the projected unread count.

### Residual risk

- A room the person set to "All messages" (`writeRoomNotificationMode` `all`) has a room-specific
  push rule with `notify` and no conditions; Matrix applies room rules to every event type, so the
  homeserver would count (and push) each plain signal in that room. Default and mention-only rooms
  are unaffected. Possible fixes, not made here: a per-account override rule
  `{ type == io.atum.chat_chips } -> []` written by clients, or a server-side base rule.
- An encrypted room's `io.atum.chat_chips` (not sendable through this command) would show as
  "waiting for this message" until decrypted, like any encrypted event; it is never projected.

## Verification

Focused vitest: `sdk-plain-rooms.test.ts` "an official bot's read receipt and chips signal"
(appBotRead, appBotChipsSignal, the person's chat and the chips signal) and `chat-chips.test.tsx`
"the bot's chips signal revision". 16 of 18 new tests fail on `origin/main`; the 2 that pass there
are negative cases. `npm run typecheck`, eslint on changed files, `scripts/public_guard.py` pass.
