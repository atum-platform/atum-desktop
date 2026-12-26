/**
 * MSG-SLICE-5: Cross-owner Bot-to-Bot bilateral consent & room management contracts.
 *
 * Security invariant S4: Neither client nor DTO may ever declare, accept, store, or
 * display a `peerScope` field. Only `myScope` exists (strictly owner-private).
 */

import { z } from 'zod'

import { isValidAgentAttributionMxid } from './matrix-agent-attribution'

export const PEER_BOT_DAILY_TURNS_MIN = 1
export const PEER_BOT_DAILY_TURNS_MAX = 200
export const PEER_BOT_DAILY_TURNS_DEFAULT = 20
export const PEER_BOT_MAX_DEPTH_MIN = 1
export const PEER_BOT_MAX_DEPTH_MAX = 3
export const PEER_BOT_MAX_DEPTH_DEFAULT = 3
export const PEER_BOT_SCOPE_MAX = 2000
export const PEER_BOT_REQUEST_ID_RE = /^[A-Za-z0-9._:-]{1,128}$/

const PEER_BOT_SCOPE_RAW_MAX = 4096
const MXID_MAX_BYTES = 255
const ROOM_ID_MAX_BYTES = 255
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const MXID_RE = /^@[^:\s,]{1,255}:[^\s,]{1,255}$/
const RESERVED_BOT_PREFIX_RE = /^@(?:agent|app)-/i
const ROOM_ID_RE = /^![^\s,/\\]{1,255}:[^\s,/\\]{1,255}$/
const utf8Encoder = new TextEncoder()

export type PeerBotRole = 'initiator' | 'peer'
export type PeerBotRoomState = 'pending_peer' | 'active' | 'revoked'
export type PeerBotSideState = 'pending' | 'active' | 'revoked'

/** Normalized peer-bot room record. Contains ONLY `myScope` — never `peerScope`. */
export interface MatrixPeerBotRoom {
  room: string
  role: PeerBotRole
  state: PeerBotRoomState
  myState: PeerBotSideState
  peerState: PeerBotSideState
  myDailyTurns: number
  maxDepth: number
  myScope: string | null
  peerOwnerMxid: string
  peerOwnerDisplayName?: string | null
  peerAgentMxid: string | null
  fundingReady?: boolean
  revision: number
  createdAt: string | null
  activatedAt: string | null
  revokedAt: string | null
}

export interface MatrixPeerBotRevokeSummary {
  room: string
  state: 'revoked'
  revision: number
  myState: 'revoked'
  peerState: PeerBotSideState
}

export type MatrixPeerBotErrorCode =
  | 'invalid'
  | 'authentication'
  | 'denied'
  | 'invite_denied'
  | 'room_audience_invalid'
  | 'conflict'
  | 'rate_limited'
  | 'disabled'
  | 'unavailable'

export type MatrixPeerBotRequest =
  | { action: 'list'; assistantId: string }
  | {
      action: 'propose'
      assistantId: string
      requestId: string
      peerOwnerMxid: string
      peerAgentMxid?: string | null
      dailyTurns?: number
      maxDepth?: number
      scope?: string | null
    }
  | {
      action: 'accept'
      assistantId: string
      roomId: string
      dailyTurns?: number
      scope?: string | null
    }
  | {
      action: 'revoke'
      assistantId: string
      roomId: string
      leaveRoom: boolean
    }

export type MatrixPeerBotValue =
  | { kind: 'list'; rooms: readonly MatrixPeerBotRoom[] }
  | { kind: 'propose'; room: MatrixPeerBotRoom }
  | { kind: 'accept'; room: MatrixPeerBotRoom }
  | { kind: 'revoke'; revoked: MatrixPeerBotRevokeSummary }

export type MatrixPeerBotResponse =
  | { ok: true; value: MatrixPeerBotValue }
  | { ok: false; code: MatrixPeerBotErrorCode; retryAfterSeconds?: number }

export interface MatrixPeerBotBridge {
  request(
    input: MatrixPeerBotRequest,
    identity?: { userId: string; deviceId: string }
  ): Promise<MatrixPeerBotResponse>
}

export interface GroupedPeerBotRooms {
  pendingIncoming: readonly MatrixPeerBotRoom[]
  pendingOutgoing: readonly MatrixPeerBotRoom[]
  active: readonly MatrixPeerBotRoom[]
  revoked: readonly MatrixPeerBotRoom[]
}

function utf8ByteLength(value: string): number {
  return utf8Encoder.encode(value).length
}

const zUuid = z.string().regex(UUID_RE)
const zRoomId = z.string().refine(v => utf8ByteLength(v) <= ROOM_ID_MAX_BYTES && ROOM_ID_RE.test(v) && !v.includes('..'))
const zWireMxid = z.string().refine(v => utf8ByteLength(v) <= MXID_MAX_BYTES && MXID_RE.test(v))
const zRequestId = z.string().regex(PEER_BOT_REQUEST_ID_RE)
const zDailyTurns = z.number().int().min(PEER_BOT_DAILY_TURNS_MIN).max(PEER_BOT_DAILY_TURNS_MAX)
const zMaxDepth = z.number().int().min(PEER_BOT_MAX_DEPTH_MIN).max(PEER_BOT_MAX_DEPTH_MAX)
const zRevision = z.number().int().min(1).max(Number.MAX_SAFE_INTEGER)
const zRole = z.enum(['initiator', 'peer'])
const zRoomState = z.enum(['pending_peer', 'active', 'revoked'])
const zSideState = z.enum(['pending', 'active', 'revoked'])
const zWireScope = z.string().max(PEER_BOT_SCOPE_MAX).nullable()
const zNullableTimestamp = z.string().refine(v => v.trim().length > 0).nullable()
const zNullablePeerAgentMxid = z.custom<string>(isValidAgentAttributionMxid).nullable()

function hasForbiddenPeerScope(value: unknown): boolean {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value) && Object.hasOwn(value, 'peerScope'))
}

function readOptionalAdditiveFields(value: Record<string, unknown>): Pick<MatrixPeerBotRoom, 'peerOwnerDisplayName' | 'fundingReady'> {
  const out: { peerOwnerDisplayName?: string | null; fundingReady?: boolean } = {}

  if (Object.hasOwn(value, 'peerOwnerDisplayName') && value.peerOwnerDisplayName !== undefined) {
    if (value.peerOwnerDisplayName === null) {
      out.peerOwnerDisplayName = null
    } else if (typeof value.peerOwnerDisplayName === 'string' && value.peerOwnerDisplayName.trim().length > 0) {
      out.peerOwnerDisplayName = value.peerOwnerDisplayName
    }
  }

  if (typeof value.fundingReady === 'boolean') {
    out.fundingReady = value.fundingReady
  }

  return out
}

export function isValidPeerBotAssistantId(value: unknown): value is string {
  return zUuid.safeParse(value).success
}

/**
 * Validates a Matrix `!room:host` ID safe for single-segment URL path encoding.
 * Rejects path separators (`/`, `\`), `..` segments, whitespace, and commas.
 */
export function isValidPeerBotRoomId(value: unknown): value is string {
  return zRoomId.safeParse(value).success
}

/** Strictly percent-encodes a validated `!room:host` into a single URL path segment. */
export function encodePeerBotRoomIdSegment(roomId: string): string {
  if (!isValidPeerBotRoomId(roomId)) {
    throw new Error('matrix_peer_bot_invalid_room_id')
  }

  return encodeURIComponent(roomId)
}

export function isValidPeerBotHumanMxid(
  value: unknown,
  options?: { ownerMxid?: string }
): value is string {
  if (!zWireMxid.safeParse(value).success || RESERVED_BOT_PREFIX_RE.test(value as string)) {
    return false
  }

  if (options?.ownerMxid && (value as string).toLowerCase() === options.ownerMxid.toLowerCase()) {
    return false
  }

  return true
}

export function isValidPeerBotAgentMxid(value: unknown): value is string {
  return isValidAgentAttributionMxid(value)
}

export function isValidPeerBotRequestId(value: unknown): value is string {
  return zRequestId.safeParse(value).success
}

export function isValidPeerBotDailyTurns(value: unknown): value is number {
  return zDailyTurns.safeParse(value).success
}

export function isValidPeerBotMaxDepth(value: unknown): value is number {
  return zMaxDepth.safeParse(value).success
}

/** Normalizes optional private `scope` (undefined/null/blank -> null; >2000 trimmed chars -> invalid). */
export function normalizePeerBotScope(
  value: unknown
): { ok: true; value: string | null } | { ok: false } {
  if (value === undefined || value === null) {
    return { ok: true, value: null }
  }

  if (typeof value !== 'string' || value.length > PEER_BOT_SCOPE_RAW_MAX) {
    return { ok: false }
  }

  const trimmed = value.trim()

  if (trimmed.length > PEER_BOT_SCOPE_MAX) {
    return { ok: false }
  }

  return { ok: true, value: trimmed.length > 0 ? trimmed : null }
}

const PeerBotListItemSchema = z.object({
  room: zRoomId,
  role: zRole,
  state: zRoomState,
  myState: zSideState,
  peerState: zSideState,
  myDailyTurns: zDailyTurns,
  maxDepth: zMaxDepth,
  myScope: zWireScope,
  peerOwnerMxid: zWireMxid,
  peerAgentMxid: zNullablePeerAgentMxid,
  revision: zRevision,
  createdAt: zNullableTimestamp,
  activatedAt: zNullableTimestamp,
  revokedAt: zNullableTimestamp
})

const PeerBotListEnvelopeSchema = z.object({ rooms: z.array(z.unknown()) })

const PeerBotMutationSchema = z.object({
  room: zRoomId,
  state: zRoomState,
  revision: zRevision,
  dailyTurns: zDailyTurns,
  maxDepth: zMaxDepth,
  myState: zSideState,
  peerState: zSideState,
  peerOwnerMxid: zWireMxid,
  peerAgentMxid: zNullablePeerAgentMxid,
  myScope: zWireScope
})

const PeerBotRevokeSchema = z.object({
  room: zRoomId,
  state: z.literal('revoked'),
  revision: zRevision,
  myState: z.literal('revoked'),
  peerState: zSideState
})

function decodePeerBotListItem(value: unknown): MatrixPeerBotRoom | null {
  if (hasForbiddenPeerScope(value)) {
    return null
  }

  const parsed = PeerBotListItemSchema.safeParse(value)

  if (!parsed.success) {
    return null
  }

  const row = parsed.data

  return {
    room: row.room,
    role: row.role,
    state: row.state,
    myState: row.myState,
    peerState: row.peerState,
    myDailyTurns: row.myDailyTurns,
    maxDepth: row.maxDepth,
    myScope: row.myScope,
    peerOwnerMxid: row.peerOwnerMxid,
    peerAgentMxid: row.peerAgentMxid,
    revision: row.revision,
    createdAt: row.createdAt,
    activatedAt: row.activatedAt,
    revokedAt: row.revokedAt,
    ...readOptionalAdditiveFields(value as Record<string, unknown>)
  }
}

/**
 * Forward-compatible decoder for `GET /api/matrix/v1/agents/[assistantId]/peer-bots`.
 * Preserves optional additive fields (`peerOwnerDisplayName`, `fundingReady`), ignores
 * unknown additive keys, and strictly rejects `peerScope` (S4).
 */
export function decodePeerBotListResponse(value: unknown): readonly MatrixPeerBotRoom[] | null {
  const parsed = PeerBotListEnvelopeSchema.safeParse(value)

  if (!parsed.success) {
    return null
  }

  const decoded: MatrixPeerBotRoom[] = []

  for (const item of parsed.data.rooms) {
    const room = decodePeerBotListItem(item)

    if (!room) {
      return null
    }

    decoded.push(room)
  }

  return decoded
}

/**
 * Forward-compatible decoder for `POST .../peer-bots` (`role: 'initiator'`) and
 * `POST .../accept` (`role: 'peer'`), normalizing wire `dailyTurns` into `myDailyTurns`.
 * Preserves optional additive fields (`peerOwnerDisplayName`, `fundingReady`), ignores
 * unknown additive keys, and strictly rejects `peerScope` (S4).
 */
export function decodePeerBotMutationResponse(
  value: unknown,
  role: PeerBotRole
): MatrixPeerBotRoom | null {
  if (hasForbiddenPeerScope(value)) {
    return null
  }

  const parsed = PeerBotMutationSchema.safeParse(value)

  if (!parsed.success) {
    return null
  }

  const row = parsed.data

  return {
    room: row.room,
    role,
    state: row.state,
    myState: row.myState,
    peerState: row.peerState,
    myDailyTurns: row.dailyTurns,
    maxDepth: row.maxDepth,
    myScope: row.myScope,
    peerOwnerMxid: row.peerOwnerMxid,
    peerAgentMxid: row.peerAgentMxid,
    revision: row.revision,
    createdAt: null,
    activatedAt: null,
    revokedAt: null,
    ...readOptionalAdditiveFields(value as Record<string, unknown>)
  }
}

/** Forward-compatible decoder for `POST .../peer-bots/[roomId]/revoke`. */
export function decodePeerBotRevokeResponse(value: unknown): MatrixPeerBotRevokeSummary | null {
  if (hasForbiddenPeerScope(value)) {
    return null
  }

  const parsed = PeerBotRevokeSchema.safeParse(value)

  return parsed.success ? (parsed.data as MatrixPeerBotRevokeSummary) : null
}

/** Groups peer-bot rooms into the 4 UI sections without dropping or mutating entries. */
export function groupPeerBotRooms(rooms: readonly MatrixPeerBotRoom[]): GroupedPeerBotRooms {
  const pendingIncoming: MatrixPeerBotRoom[] = []
  const pendingOutgoing: MatrixPeerBotRoom[] = []
  const active: MatrixPeerBotRoom[] = []
  const revoked: MatrixPeerBotRoom[] = []

  for (const room of rooms) {
    if (room.state === 'revoked') {
      revoked.push(room)
    } else if (room.state === 'active') {
      active.push(room)
    } else if (room.role === 'peer') {
      pendingIncoming.push(room)
    } else {
      pendingOutgoing.push(room)
    }
  }

  return { pendingIncoming, pendingOutgoing, active, revoked }
}
