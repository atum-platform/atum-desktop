/**
 * Strict reader and winner selector for `atum.voice-transcript/1`
 * (`spec/voice-transcript/v1`, pinned SHA-256
 * `5a8d7349c1a7a4bc7de2a9b713b2526c143add0cb76b01c9894ca9cc800ad851`).
 *
 * A voice transcript sidecar is an `m.room.message` (`msgtype: "m.notice"`)
 * referencing a main-timeline `m.audio` event via a strict closed
 * `m.relates_to: { rel_type: "m.reference", event_id }` and carrying a strict
 * closed `io.atum.voice_transcript` v1 payload.
 *
 * Fail-closed rules:
 * - Any content object with own key `io.atum.voice_transcript` (including future
 *   versions `v > 1` or malformed payloads) is suppressed from bubbles, previews,
 *   unread indicators, notifications, and agent turn intake.
 * - Inherited prototype markers/properties are ignored (`Object.hasOwn` only).
 * - Forbidden wire keys (`m.new_content`, `format`, `formatted_body`, `state_key`,
 *   secret/token keys) are rejected recursively anywhere in the object graph.
 * - Retries emit a fresh `m.reference` event (never `m.replace`); winner is
 *   highest `origin_server_ts`, breaking ties by `event_id` descending in
 *   Unicode code point / UTF-8 byte order.
 */
import * as z from 'zod'

import { strictWireObject } from './strict-wire-object'

export const MATRIX_VOICE_TRANSCRIPT_CONTRACT_ID = 'atum.voice-transcript' as const
export const MATRIX_VOICE_TRANSCRIPT_VERSION = 1 as const
export const MATRIX_VOICE_TRANSCRIPT_PACK = 'atum.voice-transcript/1' as const
export const MATRIX_VOICE_TRANSCRIPT_PINNED_SHA256 =
  '5a8d7349c1a7a4bc7de2a9b713b2526c143add0cb76b01c9894ca9cc800ad851' as const

export const MATRIX_VOICE_TRANSCRIPT_EVENT_TYPE = 'm.room.message' as const
export const MATRIX_VOICE_TRANSCRIPT_MSGTYPE = 'm.notice' as const
export const MATRIX_VOICE_TRANSCRIPT_REL_TYPE = 'm.reference' as const
export const MATRIX_VOICE_TRANSCRIPT_KEY = 'io.atum.voice_transcript' as const

export const MATRIX_VOICE_TRANSCRIPT_MAX_TEXT_CODEPOINTS = 32_000 as const
export const MATRIX_VOICE_TRANSCRIPT_MAX_BODY_CODEPOINTS = 1_000 as const

export const MATRIX_VOICE_TRANSCRIPT_STATUSES = ['ready', 'empty', 'failed'] as const
export type MatrixVoiceTranscriptStatus = (typeof MATRIX_VOICE_TRANSCRIPT_STATUSES)[number]

export const MATRIX_VOICE_TRANSCRIPT_FORBIDDEN_FIELDS = [
  'm.new_content',
  'format',
  'formatted_body',
  'state_key',
  'accessToken',
  'access_token',
  'refreshToken',
  'refresh_token',
  'leaseToken',
  'private_key',
  'password'
] as const

const FORBIDDEN_FIELD_SET = new Set<string>(MATRIX_VOICE_TRANSCRIPT_FORBIDDEN_FIELDS)

const MATRIX_EVENT_ID_RE = /^\$[!-~]{1,1023}$/u
const MATRIX_ROOM_ID_RE = /^![!-~]{1,1023}$/u
const MATRIX_USER_ID_RE = /^@[!-~]+:[!-~]+$/u

export type MatrixVoiceTranscriptPayload =
  | { readonly v: 1; readonly status: 'ready'; readonly text: string }
  | { readonly v: 1; readonly status: 'empty' }
  | { readonly v: 1; readonly status: 'failed' }

export interface MatrixVoiceTranscriptRelation {
  readonly rel_type: 'm.reference'
  readonly event_id: string
}

export interface ParsedMatrixVoiceTranscriptContent {
  readonly targetEventId: string
  readonly body: string
  readonly payload: MatrixVoiceTranscriptPayload
}

export interface ParsedMatrixVoiceTranscriptEvent extends ParsedMatrixVoiceTranscriptContent {
  readonly eventId: string
  readonly originServerTs: number
  readonly roomId?: string
  readonly sender?: string
}

/** Display projection attached onto an `m.audio` `MatrixMessage`. */
export type MatrixVoiceTranscript =
  | {
      readonly status: 'ready'
      readonly text: string
      readonly eventId: string
      readonly originServerTs: number
    }
  | {
      readonly status: 'empty'
      readonly eventId: string
      readonly originServerTs: number
    }
  | {
      readonly status: 'failed'
      readonly eventId: string
      readonly originServerTs: number
    }

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/** Shallow own-property snapshot so inherited prototype properties are never read. */
function ownObject(value: unknown): Record<string, unknown> | null {
  return isRecord(value) ? { __proto__: null, ...value } : null
}

/** Counts Unicode code points (scalar values), NOT UTF-16 code units. */
export function countUnicodeCodePoints(text: string): number {
  let count = 0

  for (const _cp of text) {
    count += 1
  }

  return count
}

/**
 * Lexicographic comparison in exact Unicode code point (= UTF-8 byte) order.
 * Never uses locale-dependent collation (`localeCompare`).
 */
export function compareUnicodeCodePoints(left: string, right: string): number {
  let i = 0
  let j = 0

  while (i < left.length && j < right.length) {
    const a = left.codePointAt(i)!
    const b = right.codePointAt(j)!

    if (a !== b) {
      return a < b ? -1 : 1
    }

    i += a > 0xffff ? 2 : 1
    j += b > 0xffff ? 2 : 1
  }

  if (i < left.length) {
    return 1
  }

  if (j < right.length) {
    return -1
  }

  return 0
}

function hasForbiddenFieldDeep(input: unknown): boolean {
  const pending: unknown[] = [input]
  const seen = new Set<object>()

  while (pending.length > 0) {
    const current = pending.pop()

    if (current === null || typeof current !== 'object' || seen.has(current)) {
      continue
    }

    seen.add(current)

    if (Array.isArray(current)) {
      for (const item of current) {
        if (item !== null && typeof item === 'object') {
          pending.push(item)
        }
      }

      continue
    }

    for (const [key, value] of Object.entries(current)) {
      if (FORBIDDEN_FIELD_SET.has(key)) {
        return true
      }

      if (value !== null && typeof value === 'object') {
        pending.push(value)
      }
    }
  }

  return false
}

const zEventId = z.string().regex(MATRIX_EVENT_ID_RE)
const zRoomId = z.string().regex(MATRIX_ROOM_ID_RE)
const zUserId = z.string().min(3).max(1024).regex(MATRIX_USER_ID_RE)
const zOriginServerTs = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER)

const zBoundedPlainText = (maxCodePoints: number) =>
  z.string().refine(v => v.trim().length >= 1 && countUnicodeCodePoints(v) <= maxCodePoints)

const PayloadSchema = z.union([
  strictWireObject({
    v: z.literal(MATRIX_VOICE_TRANSCRIPT_VERSION),
    status: z.literal('ready'),
    text: zBoundedPlainText(MATRIX_VOICE_TRANSCRIPT_MAX_TEXT_CODEPOINTS)
  }),
  strictWireObject({
    v: z.literal(MATRIX_VOICE_TRANSCRIPT_VERSION),
    status: z.enum(['empty', 'failed'])
  })
])

const ReferenceRelationSchema = strictWireObject({
  rel_type: z.literal(MATRIX_VOICE_TRANSCRIPT_REL_TYPE),
  event_id: zEventId
})

const ContentSchema = z.object({
  msgtype: z.literal(MATRIX_VOICE_TRANSCRIPT_MSGTYPE),
  body: zBoundedPlainText(MATRIX_VOICE_TRANSCRIPT_MAX_BODY_CODEPOINTS),
  'm.relates_to': z.unknown().transform((v, ctx) => {
    const own = ownObject(v)
    const parsed = own ? ReferenceRelationSchema.safeParse(own) : null

    if (!parsed?.success) {
      ctx.addIssue({ code: 'custom', message: 'invalid_relation' })

      return z.NEVER
    }

    return parsed.data
  }),
  [MATRIX_VOICE_TRANSCRIPT_KEY]: z.unknown().transform((v, ctx) => {
    const own = ownObject(v)
    const parsed = own ? PayloadSchema.safeParse(own) : null

    if (!parsed?.success) {
      ctx.addIssue({ code: 'custom', message: 'invalid_payload' })

      return z.NEVER
    }

    return parsed.data
  })
})

const EventSchema = z.object({
  type: z.literal(MATRIX_VOICE_TRANSCRIPT_EVENT_TYPE),
  event_id: zEventId,
  origin_server_ts: zOriginServerTs,
  room_id: zRoomId.optional(),
  sender: zUserId.optional(),
  content: z.unknown()
})

/**
 * Fail-closed suppression predicate.
 *
 * True whenever `content` is a plain object with own key `"io.atum.voice_transcript"`,
 * regardless of version (`v > 1`), malformed payload, wrong `msgtype`, or invalid
 * `m.relates_to`. Inherited prototype properties are ignored.
 */
export function isVoiceTranscriptNoticeContent(content: unknown): boolean {
  return isRecord(content) && Object.hasOwn(content, MATRIX_VOICE_TRANSCRIPT_KEY)
}

/** Strictly parses `content["io.atum.voice_transcript"]` against `atum.voice-transcript/1`. */
export function parseVoiceTranscriptPayload(value: unknown): MatrixVoiceTranscriptPayload | null {
  const own = ownObject(value)

  if (!own || hasForbiddenFieldDeep(value)) {
    return null
  }

  const parsed = PayloadSchema.safeParse(own)

  return parsed.success ? parsed.data : null
}

/** Strictly parses a decrypted Matrix `m.room.message` content object against `atum.voice-transcript/1`. */
export function parseVoiceTranscriptContent(content: unknown): ParsedMatrixVoiceTranscriptContent | null {
  if (!isVoiceTranscriptNoticeContent(content) || hasForbiddenFieldDeep(content)) {
    return null
  }

  const parsed = ContentSchema.safeParse(ownObject(content))

  if (!parsed.success) {
    return null
  }

  return {
    targetEventId: parsed.data['m.relates_to'].event_id,
    body: parsed.data.body,
    payload: parsed.data[MATRIX_VOICE_TRANSCRIPT_KEY]
  }
}

/** Strictly parses a Matrix event envelope against `atum.voice-transcript/1`. */
export function parseVoiceTranscriptEvent(event: unknown): ParsedMatrixVoiceTranscriptEvent | null {
  const own = ownObject(event)

  if (!own || hasForbiddenFieldDeep(event)) {
    return null
  }

  const parsed = EventSchema.safeParse(own)

  if (!parsed.success) {
    return null
  }

  const parsedContent = parseVoiceTranscriptContent(parsed.data.content)

  if (!parsedContent) {
    return null
  }

  return {
    eventId: parsed.data.event_id,
    originServerTs: parsed.data.origin_server_ts,
    ...(parsed.data.room_id !== undefined ? { roomId: parsed.data.room_id } : {}),
    ...(parsed.data.sender !== undefined ? { sender: parsed.data.sender } : {}),
    ...parsedContent
  }
}

function isBetterWinner(
  candidate: ParsedMatrixVoiceTranscriptEvent,
  current: ParsedMatrixVoiceTranscriptEvent
): boolean {
  if (candidate.originServerTs !== current.originServerTs) {
    return candidate.originServerTs > current.originServerTs
  }

  return compareUnicodeCodePoints(candidate.eventId, current.eventId) > 0
}

/** Converts a parsed winning event into the display shape stored on `MatrixMessage`. */
export function toMatrixVoiceTranscript(event: ParsedMatrixVoiceTranscriptEvent): MatrixVoiceTranscript {
  if (event.payload.status === 'ready') {
    return {
      status: 'ready',
      text: event.payload.text,
      eventId: event.eventId,
      originServerTs: event.originServerTs
    }
  }

  return {
    status: event.payload.status,
    eventId: event.eventId,
    originServerTs: event.originServerTs
  }
}

/**
 * Deterministic winner selection among raw candidate events referencing `targetEventId`
 * (or across all candidates when `targetEventId` is omitted).
 */
export function selectWinningVoiceTranscript(
  candidates: Iterable<unknown>,
  options?: { targetEventId?: string }
): ParsedMatrixVoiceTranscriptEvent | null {
  const filterTarget = options?.targetEventId
  let winner: ParsedMatrixVoiceTranscriptEvent | null = null

  for (const raw of candidates) {
    const parsed = parseVoiceTranscriptEvent(raw)

    if (!parsed) {
      continue
    }

    if (filterTarget !== undefined && parsed.targetEventId !== filterTarget) {
      continue
    }

    if (winner === null || isBetterWinner(parsed, winner)) {
      winner = parsed
    }
  }

  return winner
}

/** Folds an arbitrary sequence of candidate events into `$audio_event_id -> MatrixVoiceTranscript`. */
export function indexWinningVoiceTranscripts(candidates: Iterable<unknown>): Map<string, MatrixVoiceTranscript> {
  const winners = new Map<string, ParsedMatrixVoiceTranscriptEvent>()

  for (const raw of candidates) {
    const parsed = parseVoiceTranscriptEvent(raw)

    if (!parsed) {
      continue
    }

    const current = winners.get(parsed.targetEventId)

    if (current === undefined || isBetterWinner(parsed, current)) {
      winners.set(parsed.targetEventId, parsed)
    }
  }

  const projected = new Map<string, MatrixVoiceTranscript>()

  for (const [targetId, winner] of winners) {
    projected.set(targetId, toMatrixVoiceTranscript(winner))
  }

  return projected
}
