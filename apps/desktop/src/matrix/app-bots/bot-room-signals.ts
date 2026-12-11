import { EventType, type MatrixClient, type MatrixEvent, Method, ReceiptType } from 'matrix-js-sdk'

import {
  APP_BOT_CHAT_CHIPS_MAX_REVISION,
  APP_BOT_CHAT_CHIPS_SIGNAL,
  type MatrixAppBotChipsSignalFailure,
  type MatrixAppBotReadFailure
} from '../../../shared/matrix'
import { isCanonicalMatrixRoomId } from '../../../shared/matrix-app-bot-dm'
import { plainRoomAnswer } from '../plain-room'

/**
 * Two narrow signals an app bot's SDK session sends into its own rooms, and the one the person's
 * SDK reads back. App-agnostic: nothing here knows an app's slug, name or id.
 *
 * - `appBotRead`: a public, unthreaded `m.read` receipt as the bot on exactly one event. It never
 *   looks at the live timeline (an app-bot client removes plaintext events from it), never moves to
 *   another event, and writes no `m.fully_read`, account data, roster or classification.
 * - `appBotChipsSignal`: one plain, body-less timeline event `io.atum.chat_chips` with exactly
 *   `{ revision }`, in a room known to be unencrypted. Not a generic sender: nothing else is sent.
 *   Encrypted it would arrive as `m.room.encrypted`, which the default `.m.rule.encrypted` push
 *   rules turn into a notification and an unread badge on every client, so it is refused there.
 */

const EVENT_ID = /^\$[!-~]+$/u

function failure(code: MatrixAppBotReadFailure | MatrixAppBotChipsSignalFailure): Error {
  return new Error(code)
}

function errcode(error: unknown): unknown {
  return (error as { errcode?: unknown } | null)?.errcode
}

function isEventId(value: unknown): value is string {
  return typeof value === 'string' && value.length >= 2 && value.length <= 1024 && EVENT_ID.test(value)
}

/** A revision this signal carries: a positive safe integer no larger than 2^31 - 1. */
export function isAppBotChatChipsRevision(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1 && value <= APP_BOT_CHAT_CHIPS_MAX_REVISION
}

/** `{ revision }` and nothing else. */
function signalRevision(content: unknown): number | undefined {
  if (typeof content !== 'object' || content === null || Array.isArray(content)) {
    return undefined
  }

  const keys = Object.keys(content)
  const revision: unknown = (content as Record<string, unknown>).revision

  return keys.length === 1 && keys[0] === 'revision' && isAppBotChatChipsRevision(revision) ? revision : undefined
}

/**
 * The highest chips revision in the room's loaded timeline, counting only plain (never
 * encrypted) signals sent by the room's declared bot with exactly `{ revision }`.
 */
export function appBotChatChipsRevision(events: readonly MatrixEvent[], botUserId: string): number | undefined {
  let highest: number | undefined

  for (const event of events) {
    if (
      event.getType() !== APP_BOT_CHAT_CHIPS_SIGNAL ||
      event.getWireType() !== APP_BOT_CHAT_CHIPS_SIGNAL ||
      event.isEncrypted() ||
      event.isRedacted() ||
      event.isState() ||
      event.getSender() !== botUserId
    ) {
      continue
    }

    const revision = signalRevision(event.getContent())

    if (revision !== undefined && (highest === undefined || revision > highest)) {
      highest = revision
    }
  }

  return highest
}

/** What the bot last receipted in a room from this session, before sync echoes it. */
export type AppBotReceipts = Map<string, string>

/**
 * Send the bot's public `m.read` on exactly `eventId` in `roomId`. Resolves to `eventId`. The
 * exact event the bot's receipt already names is a no-op. Any other event is sent: a receipt for
 * an event older than the current one is ignored by the homeserver's monotonic unthreaded receipt
 * handling, so to the caller "older" is still a no-op success.
 */
export async function sendAppBotRead(
  client: MatrixClient,
  roomId: string,
  eventId: string,
  receipts: AppBotReceipts
): Promise<string> {
  if (!isCanonicalMatrixRoomId(roomId) || !isEventId(eventId)) {
    throw failure('matrix_app_bot_read_invalid')
  }

  const room = client.getRoom(roomId)

  if (!room || room.getMyMembership() !== 'join') {
    throw failure('matrix_app_bot_read_not_joined')
  }

  // The event, from the server, by id: the room must be its own room.
  const raw = await client.fetchRoomEvent(roomId, eventId).catch((error: unknown) => {
    const code = errcode(error)

    throw failure(
      code === 'M_NOT_FOUND' || code === 'M_FORBIDDEN' ? 'matrix_app_bot_read_event_not_found' : 'matrix_app_bot_read_unavailable'
    )
  })

  if (raw?.event_id !== eventId || raw.room_id !== roomId) {
    throw failure('matrix_app_bot_read_event_not_found')
  }

  const synced = room.getReadReceiptForUserId(client.getSafeUserId(), true, ReceiptType.Read)?.eventId

  // Already exactly there: nothing to send.
  if (synced === eventId || receipts.get(roomId) === eventId) {
    return eventId
  }

  await client.http
    .authedRequest(
      Method.Post,
      `/rooms/${encodeURIComponent(roomId)}/receipt/${ReceiptType.Read}/${encodeURIComponent(eventId)}`,
      undefined,
      {},
      { prefix: '/_matrix/client/v3' }
    )
    .catch((error: unknown) => {
      const code = errcode(error)

      throw failure(
        code === 'M_FORBIDDEN'
          ? 'matrix_app_bot_read_not_joined'
          : code === 'M_NOT_FOUND'
            ? 'matrix_app_bot_read_event_not_found'
            : 'matrix_app_bot_read_unavailable'
      )
    })

  receipts.set(roomId, eventId)

  return eventId
}

const SIGNAL_FIELDS = new Set(['kind', 'roomId', 'revision'])

/** How long the homeserver's own answer about a room's encryption is waited for. */
export const APP_BOT_SIGNAL_ENCRYPTION_CHECK_MS = 5_000

/**
 * The homeserver's own answer: `false` only for a definite 404 `M_NOT_FOUND` on the room's
 * `m.room.encryption` state; an event there is encrypted (`true`); anything else is unknown.
 */
async function serverEncrypted(client: MatrixClient, roomId: string): Promise<boolean | undefined> {
  try {
    await client.http.authedRequest(
      Method.Get,
      `/rooms/${encodeURIComponent(roomId)}/state/${encodeURIComponent(EventType.RoomEncryption)}/`,
      undefined,
      undefined,
      { prefix: '/_matrix/client/v3', localTimeoutMs: APP_BOT_SIGNAL_ENCRYPTION_CHECK_MS }
    )

    return true
  } catch (error) {
    return errcode(error) === 'M_NOT_FOUND' && (error as { httpStatus?: unknown }).httpStatus === 404 ? false : undefined
  }
}

/**
 * Send the chips wake signal: one plain `io.atum.chat_chips` timeline event with exactly
 * `{ revision }`. Resolves to its event id. Power levels are neither checked nor changed: the type
 * falls under `events_default` (0 in a private chat), as any message does.
 *
 * Plain rooms only, checked twice: the SDK's local plain-room answer first (a cheap early refusal;
 * unknown is refused), then the homeserver's own room state, because a bot whose sync lags would
 * still see a room the server has just encrypted as plain. The event is then PUT raw, so what goes
 * on the wire is exactly the plaintext event that check approved, never re-decided by the SDK's
 * send path. Encryption enabled on the server between that GET and the PUT cannot be closed from
 * a client (a known residual).
 */
export async function sendAppBotChipsSignal(
  client: MatrixClient,
  request: { roomId: unknown; revision: unknown }
): Promise<string> {
  if (
    !isCanonicalMatrixRoomId(request.roomId) ||
    !isAppBotChatChipsRevision(request.revision) ||
    Object.keys(request).some(key => !SIGNAL_FIELDS.has(key))
  ) {
    throw failure('matrix_app_bot_chips_signal_invalid')
  }

  const roomId = request.roomId
  const room = client.getRoom(roomId)

  if (!room || room.getMyMembership() !== 'join') {
    throw failure('matrix_app_bot_chips_signal_not_joined')
  }

  // The SDK's own plain-room answer for bot rooms: synced state and the crypto store both.
  if ((await plainRoomAnswer(client, room)) !== true) {
    throw failure('matrix_app_bot_signal_encrypted')
  }

  const encrypted = await serverEncrypted(client, roomId)

  if (encrypted === true) {
    throw failure('matrix_app_bot_signal_encrypted')
  }

  if (encrypted === undefined) {
    throw failure('matrix_app_bot_chips_signal_unavailable')
  }

  const sent = (await client.http
    .authedRequest(
      Method.Put,
      `/rooms/${encodeURIComponent(roomId)}/send/${encodeURIComponent(APP_BOT_CHAT_CHIPS_SIGNAL)}/${encodeURIComponent(client.makeTxnId())}`,
      undefined,
      { revision: request.revision },
      { prefix: '/_matrix/client/v3' }
    )
    .catch((error: unknown) => {
      throw failure(
        errcode(error) === 'M_FORBIDDEN' ? 'matrix_app_bot_chips_signal_forbidden' : 'matrix_app_bot_chips_signal_unavailable'
      )
    })) as { event_id?: unknown } | undefined

  if (typeof sent?.event_id !== 'string') {
    throw failure('matrix_app_bot_chips_signal_unavailable')
  }

  return sent.event_id
}
