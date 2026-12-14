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

function own(record: Record<string, unknown>, key: string): unknown {
  return Object.hasOwn(record, key) ? record[key] : undefined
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

function isValidEventId(value: unknown): value is string {
  return typeof value === 'string' && MATRIX_EVENT_ID_RE.test(value)
}

function isValidRoomId(value: unknown): value is string {
  return typeof value === 'string' && MATRIX_ROOM_ID_RE.test(value)
}

function isValidUserId(value: unknown): value is string {
  return typeof value === 'string' && value.length >= 3 && value.length <= 1024 && MATRIX_USER_ID_RE.test(value)
}

function isValidOriginServerTs(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

function isValidBoundedPlainText(value: unknown, maxCodePoints: number): value is string {
  return typeof value === 'string' && value.trim().length >= 1 && countUnicodeCodePoints(value) <= maxCodePoints
}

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
  if (!isRecord(value) || hasForbiddenFieldDeep(value)) {
    return null
  }

  const version = own(value, 'v')
  const status = own(value, 'status')

  if (version !== MATRIX_VOICE_TRANSCRIPT_VERSION) {
    return null
  }

  const keys = Object.keys(value)

  if (status === 'ready') {
    if (keys.length !== 3) {
      return null
    }

    const text = own(value, 'text')

    if (!isValidBoundedPlainText(text, MATRIX_VOICE_TRANSCRIPT_MAX_TEXT_CODEPOINTS)) {
      return null
    }

    return { v: 1, status: 'ready', text }
  }

  if (status === 'empty' || status === 'failed') {
    if (keys.length !== 2) {
      return null
    }

    return { v: 1, status }
  }

  return null
}

function parseReferenceRelation(value: unknown): MatrixVoiceTranscriptRelation | null {
  if (!isRecord(value)) {
    return null
  }

  const keys = Object.keys(value)

  if (keys.length !== 2) {
    return null
  }

  const relType = own(value, 'rel_type')
  const eventId = own(value, 'event_id')

  if (relType !== MATRIX_VOICE_TRANSCRIPT_REL_TYPE || !isValidEventId(eventId)) {
    return null
  }

  return { rel_type: 'm.reference', event_id: eventId }
}

/** Strictly parses a decrypted Matrix `m.room.message` content object against `atum.voice-transcript/1`. */
export function parseVoiceTranscriptContent(content: unknown): ParsedMatrixVoiceTranscriptContent | null {
  if (!isVoiceTranscriptNoticeContent(content) || !isRecord(content) || hasForbiddenFieldDeep(content)) {
    return null
  }

  if (own(content, 'msgtype') !== MATRIX_VOICE_TRANSCRIPT_MSGTYPE) {
    return null
  }

  const body = own(content, 'body')

  if (!isValidBoundedPlainText(body, MATRIX_VOICE_TRANSCRIPT_MAX_BODY_CODEPOINTS)) {
    return null
  }

  const relation = parseReferenceRelation(own(content, 'm.relates_to'))

  if (!relation) {
    return null
  }

  const payload = parseVoiceTranscriptPayload(own(content, MATRIX_VOICE_TRANSCRIPT_KEY))

  if (!payload) {
    return null
  }

  return {
    targetEventId: relation.event_id,
    body,
    payload
  }
}

/** Strictly parses a Matrix event envelope against `atum.voice-transcript/1`. */
export function parseVoiceTranscriptEvent(
  event: unknown,
  options?: { allowOmittedType?: boolean }
): ParsedMatrixVoiceTranscriptEvent | null {
  if (!isRecord(event) || hasForbiddenFieldDeep(event)) {
    return null
  }

  const hasType = Object.hasOwn(event, 'type')
  const eventType = hasType ? event.type : options?.allowOmittedType ? MATRIX_VOICE_TRANSCRIPT_EVENT_TYPE : undefined

  if (eventType !== MATRIX_VOICE_TRANSCRIPT_EVENT_TYPE) {
    return null
  }

  const eventId = own(event, 'event_id')
  const originServerTs = own(event, 'origin_server_ts')

  if (!isValidEventId(eventId) || !isValidOriginServerTs(originServerTs)) {
    return null
  }

  const rawRoomId = own(event, 'room_id')
  let roomId: string | undefined

  if (rawRoomId !== undefined) {
    if (!isValidRoomId(rawRoomId)) {
      return null
    }

    roomId = rawRoomId
  }

  const rawSender = own(event, 'sender')
  let sender: string | undefined

  if (rawSender !== undefined) {
    if (!isValidUserId(rawSender)) {
      return null
    }

    sender = rawSender
  }

  const parsedContent = parseVoiceTranscriptContent(own(event, 'content'))

  if (!parsedContent) {
    return null
  }

  return {
    eventId,
    originServerTs,
    ...(roomId !== undefined ? { roomId } : {}),
    ...(sender !== undefined ? { sender } : {}),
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
    const parsed = parseVoiceTranscriptEvent(raw, { allowOmittedType: true })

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
    const parsed = parseVoiceTranscriptEvent(raw, { allowOmittedType: true })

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
