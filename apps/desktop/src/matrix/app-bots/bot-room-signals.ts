import { type MatrixClient, Method, ReceiptType, type Room } from 'matrix-js-sdk'

import {
  APP_BOT_CHAT_CHIPS_MAX_REVISION,
  APP_BOT_CHAT_CHIPS_STATE,
  type MatrixAppBotReadFailure,
  type MatrixAppBotStateFailure
} from '../../../shared/matrix'
import { isCanonicalMatrixRoomId } from '../../../shared/matrix-app-bot-dm'

/**
 * Two narrow signals an app bot's SDK session sends into its own rooms, and the one the person's
 * SDK reads back. App-agnostic: nothing here knows an app's slug, name or id.
 *
 * - `appBotRead`: a public, unthreaded `m.read` receipt as the bot on exactly one event. It never
 *   looks at the live timeline (an app-bot client removes plaintext events from it), never moves to
 *   another event, and writes no `m.fully_read`, account data, roster or classification.
 * - `appBotState`: the chips wake signal `io.atum.chat_chips` (state key `''`, `{ revision }`).
 *   It is not a generic state writer: every other type, key or shape is refused.
 */

const EVENT_ID = /^\$[!-~]+$/u

function failure(code: MatrixAppBotReadFailure | MatrixAppBotStateFailure): Error {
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

/** The room's current chips revision, only when the room's declared bot sent it. */
export function appBotChatChipsRevision(room: Room, botUserId: string): number | undefined {
  const event = room.currentState.getStateEvents(APP_BOT_CHAT_CHIPS_STATE, '')
  const revision: unknown = event?.getContent()?.revision

  return event && event.getSender() === botUserId && isAppBotChatChipsRevision(revision) ? revision : undefined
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

export interface AppBotStateRequest {
  roomId: unknown
  type: unknown
  stateKey: unknown
  content: unknown
}

/** Send the chips wake signal. Resolves to the state event's id. */
export async function sendAppBotState(client: MatrixClient, request: AppBotStateRequest): Promise<string> {
  const content = request.content as Record<string, unknown> | null

  if (
    !isCanonicalMatrixRoomId(request.roomId) ||
    request.type !== APP_BOT_CHAT_CHIPS_STATE ||
    request.stateKey !== '' ||
    typeof content !== 'object' ||
    content === null ||
    Array.isArray(content) ||
    Object.keys(content).length !== 1 ||
    !isAppBotChatChipsRevision(content.revision)
  ) {
    throw failure('matrix_app_bot_state_invalid')
  }

  const room = client.getRoom(request.roomId)
  const me = client.getSafeUserId()

  if (!room || room.getMyMembership() !== 'join') {
    throw failure('matrix_app_bot_state_not_joined')
  }

  // A private chat's `state_default` is 50 and this type has no `events` entry of its own unless
  // the room's creator gave it one: a bot at 0 is refused here, and the server would refuse it too.
  if (!room.currentState.maySendStateEvent(APP_BOT_CHAT_CHIPS_STATE, me)) {
    throw failure('matrix_app_bot_state_forbidden')
  }

  const sent = await client
    .sendStateEvent(request.roomId, APP_BOT_CHAT_CHIPS_STATE as never, { revision: content.revision } as never, '')
    .catch((error: unknown) => {
      throw failure(errcode(error) === 'M_FORBIDDEN' ? 'matrix_app_bot_state_forbidden' : 'matrix_app_bot_state_unavailable')
    })

  return sent.event_id
}
