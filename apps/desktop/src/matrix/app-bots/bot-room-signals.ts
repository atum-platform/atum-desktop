import { type MatrixClient, type MatrixEvent, Method, ReceiptType, type Room } from 'matrix-js-sdk'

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

/** Whether this event is a chips signal of any shape: never a message, preview or unread. */
export function isAppBotChipsSignalEvent(event: MatrixEvent): boolean {
  return event.getType() === APP_BOT_CHAT_CHIPS_SIGNAL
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
export type AppBotReceipts = Map<string, { eventId: string; ts: number }>

async function eventTs(client: MatrixClient, room: Room, eventId: string): Promise<number | undefined> {
  const held = room.findEventById(eventId)?.getTs()

  if (typeof held === 'number') {
    return held
  }

  const raw = await client.fetchRoomEvent(room.roomId, eventId).catch(() => undefined)

  return typeof raw?.origin_server_ts === 'number' ? raw.origin_server_ts : undefined
}

/**
 * Send the bot's public `m.read` on exactly `eventId` in `roomId`. Resolves to `eventId`. An event
 * older than the bot's current receipt (by the server's timestamp) is a no-op success.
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

  if (raw?.event_id !== eventId || raw.room_id !== roomId || typeof raw.origin_server_ts !== 'number') {
    throw failure('matrix_app_bot_read_event_not_found')
  }

  const ts = raw.origin_server_ts
  const me = client.getSafeUserId()
  const synced = room.getReadReceiptForUserId(me, true, ReceiptType.Read)
  const local = receipts.get(roomId)
  const currents: Array<{ eventId: string; ts: number | undefined }> = []

  if (local) {
    currents.push(local)
  }

  if (synced && synced.eventId !== local?.eventId) {
    currents.push({ eventId: synced.eventId, ts: await eventTs(client, room, synced.eventId) })
  }

  // Already there, or older than where the bot already is: nothing to send.
  if (currents.some(current => current.eventId === eventId || (current.ts !== undefined && ts < current.ts))) {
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

  receipts.set(roomId, { eventId, ts })

  return eventId
}

const SIGNAL_FIELDS = new Set(['kind', 'roomId', 'revision'])

/**
 * Send the chips wake signal: one plain `io.atum.chat_chips` timeline event with exactly
 * `{ revision }`. Resolves to its event id. Refused unless the crypto store confirms the room is
 * unencrypted (unknown is refused). Power levels are neither checked nor changed: the type falls
 * under `events_default` (0 in a private chat), as any message does.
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

  const room = client.getRoom(request.roomId)

  if (!room || room.getMyMembership() !== 'join') {
    throw failure('matrix_app_bot_chips_signal_not_joined')
  }

  // The SDK's own plain-room answer for bot rooms: synced state and the crypto store both.
  if ((await plainRoomAnswer(client, room)) !== true) {
    throw failure('matrix_app_bot_signal_encrypted')
  }

  const sent = await client
    .sendEvent(request.roomId, APP_BOT_CHAT_CHIPS_SIGNAL as never, { revision: request.revision } as never)
    .catch((error: unknown) => {
      throw failure(
        errcode(error) === 'M_FORBIDDEN' ? 'matrix_app_bot_chips_signal_forbidden' : 'matrix_app_bot_chips_signal_unavailable'
      )
    })

  return sent.event_id
}
