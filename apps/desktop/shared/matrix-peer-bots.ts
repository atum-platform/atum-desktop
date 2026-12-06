/**
 * MSG-SLICE-5: Cross-owner Bot-to-Bot bilateral consent & room management contracts.
 *
 * Security invariant S4: Neither client nor DTO may ever declare, accept, store, or
 * display a `peerScope` field. Only `myScope` exists (strictly owner-private).
 */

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

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function hasRequiredKeys(value: Record<string, unknown>, required: readonly string[]): boolean {
  return required.every(key => Object.hasOwn(value, key))
}

function readOptionalPeerOwnerDisplayName(value: Record<string, unknown>): string | null | undefined {
  if (!Object.hasOwn(value, 'peerOwnerDisplayName') || value.peerOwnerDisplayName === undefined) {
    return undefined
  }

  if (value.peerOwnerDisplayName === null) {
    return null
  }

  return typeof value.peerOwnerDisplayName === 'string' && value.peerOwnerDisplayName.trim().length > 0
    ? value.peerOwnerDisplayName
    : undefined
}

function readOptionalFundingReady(value: Record<string, unknown>): boolean | undefined {
  return typeof value.fundingReady === 'boolean' ? value.fundingReady : undefined
}

function isPeerBotRole(value: unknown): value is PeerBotRole {
  return value === 'initiator' || value === 'peer'
}

function isPeerBotRoomState(value: unknown): value is PeerBotRoomState {
  return value === 'pending_peer' || value === 'active' || value === 'revoked'
}

function isPeerBotSideState(value: unknown): value is PeerBotSideState {
  return value === 'pending' || value === 'active' || value === 'revoked'
}

function isNullableTimestamp(value: unknown): value is string | null {
  return value === null || (typeof value === 'string' && value.trim().length > 0)
}

export function isValidPeerBotAssistantId(value: unknown): value is string {
  return typeof value === 'string' && UUID_RE.test(value)
}

/**
 * Validates a Matrix `!room:host` ID safe for single-segment URL path encoding.
 * Rejects path separators (`/`, `\`), `..` segments, whitespace, and commas.
 */
export function isValidPeerBotRoomId(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    utf8ByteLength(value) <= ROOM_ID_MAX_BYTES &&
    ROOM_ID_RE.test(value) &&
    !value.includes('..')
  )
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
  if (
    typeof value !== 'string' ||
    utf8ByteLength(value) > MXID_MAX_BYTES ||
    !MXID_RE.test(value) ||
    RESERVED_BOT_PREFIX_RE.test(value)
  ) {
    return false
  }

  if (options?.ownerMxid && value.toLowerCase() === options.ownerMxid.toLowerCase()) {
    return false
  }

  return true
}

export function isValidPeerBotAgentMxid(value: unknown): value is string {
  return isValidAgentAttributionMxid(value)
}

export function isValidPeerBotRequestId(value: unknown): value is string {
  return typeof value === 'string' && PEER_BOT_REQUEST_ID_RE.test(value)
}

export function isValidPeerBotDailyTurns(value: unknown): value is number {
  return (
    Number.isSafeInteger(value) &&
    (value as number) >= PEER_BOT_DAILY_TURNS_MIN &&
    (value as number) <= PEER_BOT_DAILY_TURNS_MAX
  )
}

export function isValidPeerBotMaxDepth(value: unknown): value is number {
  return (
    Number.isSafeInteger(value) &&
    (value as number) >= PEER_BOT_MAX_DEPTH_MIN &&
    (value as number) <= PEER_BOT_MAX_DEPTH_MAX
  )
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

function isValidWireScope(value: unknown): value is string | null {
  if (value === null) {
    return true
  }

  return typeof value === 'string' && value.length <= PEER_BOT_SCOPE_MAX
}

function isValidWirePeerOwnerMxid(value: unknown): value is string {
  return typeof value === 'string' && utf8ByteLength(value) <= MXID_MAX_BYTES && MXID_RE.test(value)
}

const LIST_ITEM_KEYS = [
  'room',
  'role',
  'state',
  'myState',
  'peerState',
  'myDailyTurns',
  'maxDepth',
  'myScope',
  'peerOwnerMxid',
  'peerAgentMxid',
  'revision',
  'createdAt',
  'activatedAt',
  'revokedAt'
] as const

const MUTATION_KEYS = [
  'room',
  'state',
  'revision',
  'dailyTurns',
  'maxDepth',
  'myState',
  'peerState',
  'peerOwnerMxid',
  'peerAgentMxid',
  'myScope'
] as const

const REVOKE_KEYS = ['room', 'state', 'revision', 'myState', 'peerState'] as const

function decodePeerBotListItem(value: unknown): MatrixPeerBotRoom | null {
  if (!isPlainObject(value) || Object.hasOwn(value, 'peerScope') || !hasRequiredKeys(value, LIST_ITEM_KEYS)) {
    return null
  }

  const peerAgentMxid =
    value.peerAgentMxid === null
      ? null
      : isValidPeerBotAgentMxid(value.peerAgentMxid)
        ? value.peerAgentMxid
        : undefined

  if (
    !isValidPeerBotRoomId(value.room) ||
    !isPeerBotRole(value.role) ||
    !isPeerBotRoomState(value.state) ||
    !isPeerBotSideState(value.myState) ||
    !isPeerBotSideState(value.peerState) ||
    !isValidPeerBotDailyTurns(value.myDailyTurns) ||
    !isValidPeerBotMaxDepth(value.maxDepth) ||
    !isValidWireScope(value.myScope) ||
    !isValidWirePeerOwnerMxid(value.peerOwnerMxid) ||
    peerAgentMxid === undefined ||
    !Number.isSafeInteger(value.revision) ||
    (value.revision as number) < 1 ||
    !isNullableTimestamp(value.createdAt) ||
    !isNullableTimestamp(value.activatedAt) ||
    !isNullableTimestamp(value.revokedAt)
  ) {
    return null
  }

  const peerOwnerDisplayName = readOptionalPeerOwnerDisplayName(value)
  const fundingReady = readOptionalFundingReady(value)

  return {
    room: value.room,
    role: value.role,
    state: value.state,
    myState: value.myState,
    peerState: value.peerState,
    myDailyTurns: value.myDailyTurns,
    maxDepth: value.maxDepth,
    myScope: value.myScope,
    peerOwnerMxid: value.peerOwnerMxid,
    ...(peerOwnerDisplayName !== undefined ? { peerOwnerDisplayName } : {}),
    peerAgentMxid,
    ...(fundingReady !== undefined ? { fundingReady } : {}),
    revision: value.revision as number,
    createdAt: value.createdAt,
    activatedAt: value.activatedAt,
    revokedAt: value.revokedAt
  }
}

/**
 * Forward-compatible decoder for `GET /api/matrix/v1/agents/[assistantId]/peer-bots`.
 * Preserves optional additive fields (`peerOwnerDisplayName`, `fundingReady`), ignores
 * unknown additive keys, and strictly rejects `peerScope` (S4).
 */
export function decodePeerBotListResponse(value: unknown): readonly MatrixPeerBotRoom[] | null {
  if (!isPlainObject(value) || !hasRequiredKeys(value, ['rooms']) || !Array.isArray(value.rooms)) {
    return null
  }

  const decoded: MatrixPeerBotRoom[] = []

  for (const item of value.rooms) {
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
  if (!isPlainObject(value) || Object.hasOwn(value, 'peerScope') || !hasRequiredKeys(value, MUTATION_KEYS)) {
    return null
  }

  const peerAgentMxid =
    value.peerAgentMxid === null
      ? null
      : isValidPeerBotAgentMxid(value.peerAgentMxid)
        ? value.peerAgentMxid
        : undefined

  if (
    !isValidPeerBotRoomId(value.room) ||
    !isPeerBotRoomState(value.state) ||
    !isPeerBotSideState(value.myState) ||
    !isPeerBotSideState(value.peerState) ||
    !isValidPeerBotDailyTurns(value.dailyTurns) ||
    !isValidPeerBotMaxDepth(value.maxDepth) ||
    !isValidWireScope(value.myScope) ||
    !isValidWirePeerOwnerMxid(value.peerOwnerMxid) ||
    peerAgentMxid === undefined ||
    !Number.isSafeInteger(value.revision) ||
    (value.revision as number) < 1
  ) {
    return null
  }

  const peerOwnerDisplayName = readOptionalPeerOwnerDisplayName(value)
  const fundingReady = readOptionalFundingReady(value)

  return {
    room: value.room,
    role,
    state: value.state,
    myState: value.myState,
    peerState: value.peerState,
    myDailyTurns: value.dailyTurns,
    maxDepth: value.maxDepth,
    myScope: value.myScope,
    peerOwnerMxid: value.peerOwnerMxid,
    ...(peerOwnerDisplayName !== undefined ? { peerOwnerDisplayName } : {}),
    peerAgentMxid,
    ...(fundingReady !== undefined ? { fundingReady } : {}),
    revision: value.revision as number,
    createdAt: null,
    activatedAt: null,
    revokedAt: null
  }
}

/** Forward-compatible decoder for `POST .../peer-bots/[roomId]/revoke`. */
export function decodePeerBotRevokeResponse(value: unknown): MatrixPeerBotRevokeSummary | null {
  if (!isPlainObject(value) || Object.hasOwn(value, 'peerScope') || !hasRequiredKeys(value, REVOKE_KEYS)) {
    return null
  }

  if (
    !isValidPeerBotRoomId(value.room) ||
    value.state !== 'revoked' ||
    value.myState !== 'revoked' ||
    !isPeerBotSideState(value.peerState) ||
    !Number.isSafeInteger(value.revision) ||
    (value.revision as number) < 1
  ) {
    return null
  }

  return {
    room: value.room,
    state: 'revoked',
    revision: value.revision as number,
    myState: 'revoked',
    peerState: value.peerState
  }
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
