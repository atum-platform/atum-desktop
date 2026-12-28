import type {
  MatrixIdentity,
  MatrixMessage,
  MatrixRoom,
  MatrixSnapshot
} from './matrix'
import type { MatrixSecurity } from './matrix-security'
import { sanitizeMatrixSnapshotUpdateForUi } from './matrix-security-sheet'
import { matrixSnapshotUpdate, type MatrixSnapshotUpdate } from './matrix-snapshot-lanes'

export const MATRIX_UI_URL = 'atum-matrix://ui/matrix.html'
export const MATRIX_UI_ORIGIN = 'atum-matrix://ui'
export const MATRIX_SDK_URL = 'atum-matrix://sdk/matrix-sdk.html'
export const MATRIX_SDK_ORIGIN = 'atum-matrix://sdk'

/** Strict upper bounds for messages traversing the direct SDK <-> UI display port. */
export const MATRIX_DISPLAY_PORT_MAX_REQUEST_ID_LENGTH = 64
export const MATRIX_DISPLAY_PORT_MAX_ROOM_ID_LENGTH = 1024
export const MATRIX_DISPLAY_PORT_MAX_GENERATION_LENGTH = 128
export const MATRIX_DISPLAY_PORT_MAX_OUTSTANDING_REQUESTS = 4
export const MATRIX_DISPLAY_PORT_MAX_PAYLOAD_BYTES = 16 * 1024 * 1024

export type MatrixDisplayPortRole = 'ui' | 'sdk'

export interface MatrixDisplayChallenge {
  version: 1
  role: MatrixDisplayPortRole
  challengeId: string
  docNonce: string
}

export interface MatrixDisplayReady {
  version: 1
  role: MatrixDisplayPortRole
  challengeId: string
  docNonce: string
}

export interface MatrixDisplayPortEnvelope {
  version: 1
  role: MatrixDisplayPortRole
  generation: string
  challengeId: string
  docNonce: string
}

export interface MatrixDisplayAccept {
  version: 1
  role: MatrixDisplayPortRole
  generation: string
  docNonce: string
}

export interface MatrixDisplayRevoke {
  version: 1
  role: MatrixDisplayPortRole
  generation: string
  reason: string
}

export interface MatrixDisplayRevokeAck {
  version: 1
  role: MatrixDisplayPortRole
  generation: string
}

/**
 * Lightweight, identifier-only app-bot message candidate passed from human SDK to main in
 * `MatrixMainControlFacts` so main can verify pinned-device bot evidence, check Bot API room
 * eligibility, and retire legacy app copies WITHOUT ever receiving a `messages[]` array.
 */
export interface MatrixAppBotControlCandidate {
  roomId: string
  eventId: string
  sender: string
  own: boolean
  notice?: boolean
  replyTo?: string
  botApi?: boolean
}

/**
 * Unprojected room authority facts emitted by the human SDK to main (before IPC).
 * Carries NO timeline arrays, NO message bodies, NO preview prose.
 */
export type MatrixRoomControlFact = Omit<MatrixRoom, 'preview' | 'typing'>

/**
 * Typed control facts split out of the human SDK projection BEFORE IPC (§3.5.1).
 * Main consumes these for room admission, company confirmations, assistant room projection,
 * app-bot evidence, verification/approval/recovery, first-run, notifications, and lifecycle
 * fences — WITHOUT ever holding or forwarding a second full timeline (`messages[]`).
 */
export interface MatrixMainControlFacts {
  version: 1
  engineGeneration: string
  authorityRevision: number
  state: MatrixSnapshot['state']
  degraded?: true
  cacheOnly?: true
  error: string | null
  identity: MatrixIdentity | null
  ownProfile?: MatrixSnapshot['ownProfile']
  displayPreferences?: MatrixSnapshot['displayPreferences']
  invitePrivacy?: MatrixSnapshot['invitePrivacy']
  notificationPolicy?: MatrixSnapshot['notificationPolicy']
  roomId: string | null
  destination?: MatrixSnapshot['destination']
  selectionRevision: number
  canSend?: boolean
  departedRoomIds?: string[]
  redactedEventIds?: string[]
  firstRunMarker?: MatrixSnapshot['firstRunMarker']
  firstRunWelcome?: MatrixSnapshot['firstRunWelcome']
  starterMarker?: MatrixSnapshot['starterMarker']
  founderChat?: MatrixSnapshot['founderChat']
  /** Internal SDK -> main security state (never forwarded unsanitized to normal UI). */
  security?: MatrixSecurity
  /** Unprojected room authority facts (never message timelines or bodies). */
  rooms: MatrixRoomControlFact[]
  /** Bounded identifier-only candidates in the selected room for main's bot-evidence & retirement checks. */
  appBotCandidates?: MatrixAppBotControlCandidate[]
}

/**
 * Per-room display overrides computed by main's authoritative assistant & company projections.
 * Sent in `MatrixDisplayDecision` to the human SDK so the SDK applies main's exact authority
 * before emitting display updates directly to the UI port.
 */
export interface MatrixDisplayRoomOverride {
  roomType?: string | null
  managedSignupRoom?: true
  plainAgent?: boolean
  canInvite?: boolean
  stripAgentPrincipal?: true
  assistant?: MatrixRoom['assistant']
  agentPrincipal?: MatrixRoom['agentPrincipal']
  companyChannel?: MatrixRoom['companyChannel']
  companyConversation?: MatrixRoom['companyConversation']
  /** Explicit unsets when main strips an unconfirmed or spoofed company claim. */
  stripCompanyChannel?: true
  stripCompanyConversation?: true
}

/**
 * Versioned display decision issued by main to the human SDK over control IPC (§3.5.2).
 * Bound to the current pair `generation`, `scopeKey`, and monotonic `decisionRevision`.
 */
export interface MatrixDisplayDecision {
  authorityRevision: number
  version: 1
  generation: string
  scopeKey: string
  decisionRevision: number
  selectionRevision: number
  /** When true, the SDK must withhold chat data and emit an empty cleared display state. */
  clearDisplay: boolean
  /** Main-approved selected room ID (null when hidden/cleared/non-room). */
  approvedRoomId: string | null
  /** Main-approved destination. */
  approvedDestination: MatrixSnapshot['destination']
  /** Ordered list of room IDs admitted to the UI after assistant & company projections. */
  admittedRoomIds: string[]
  /** Validated badges/overrides per admitted room ID. */
  roomOverrides: Record<string, MatrixDisplayRoomOverride>
  /** Authenticated app-bot display badges resolved by main, keyed by eventId in `approvedRoomId`. */
  appBotEvidence: Record<string, NonNullable<MatrixMessage['appBot']>>
  /**
   * Non-null ONLY when `approvedRoomId` is a joined, admitted, ordinary personal room eligible
   * for direct UI -> SDK `paginateTimeline` over the display port (§3.4).
   * Null for company rooms, assistant rooms, app-bot DMs, hidden/managed/claimed/stale rooms.
   */
  personalPaginateRoomId: string | null
}

/**
 * Host-domain state delivered directly by main to the UI over control IPC (§3.5.3).
 * Completely independent of the SDK display port (supports signed-out & startup rendering
 * without a port) and NEVER carries human room timelines (`messages[]`).
 */
export interface MatrixUiControlState {
  version: 1
  /** Currently bound direct display port generation, or null when no port is authoritative. */
  displayGeneration: string | null
  scopeKey: string
  decisionRevision: number
  /** True when the UI must immediately drop any SDK display state (sign-out, revocation, switch). */
  clearChat: boolean
  /** Non-null only when the currently selected room is an admitted ordinary personal room. */
  personalPaginateRoomId: string | null
  /** Current selection revision matching main's decision. */
  selectionRevision: number
  /** Sanitized host-domain snapshot fields (NEVER messages[], NEVER rooms[], NEVER raw secrets). */
  host: Omit<
    MatrixSnapshot,
    | 'rooms'
    | 'messages'
    | 'members'
    | 'typing'
    | 'threads'
    | 'pinnedMessages'
    | 'membershipLines'
    | 'companyActivity'
    | 'companyThreads'
    | 'drafts'
    | 'savedMessages'
    | 'checkIns'
    | 'teamSpaceSidebar'
    | 'notesSelf'
    | 'appShortcuts'
    | 'ignoredUsers'
    | 'presence'
    | 'localTurns'
    | 'hermesPrompts'
    | 'historyStart'
    | 'historyFocused'
    | 'confirmedZeroOwnMessages'
    | 'latestIncomingMessageId'
    | 'firstRunGreetingReplyId'
    | 'readMarkerEventId'
    | 'unreadFromEventId'
  >
}

/** Keys owned by the human SDK display stream over the direct port. */
export const MATRIX_SDK_DISPLAY_KEYS: ReadonlySet<string> = new Set<keyof MatrixSnapshot>([
  'rooms',
  'roomId',
  'destination',
  'messages',
  'latestIncomingMessageId',
  'firstRunGreetingReplyId',
  'readMarkerEventId',
  'unreadFromEventId',
  'pinnedMessages',
  'threads',
  'membershipLines',
  'typing',
  'historyStart',
  'confirmedZeroOwnMessages',
  'members',
  'historyFocused',
  'canSend',
  'localTurns',
  'hermesPrompts',
  'presence',
  'displayPreferences',
  'invitePrivacy',
  'notificationPolicy',
  'checkIns',
  'savedMessages',
  'drafts',
  'teamSpaceSidebar',
  'notesSelf',
  'companyActivity',
  'companyThreads',
  'appShortcuts',
  'ignoredUsers',
  'departedRoomIds',
  'redactedEventIds',
  'degraded',
  'cacheOnly'
])

export type MatrixDisplayPortErrorCode =
  | 'matrix_display_port_denied'
  | 'matrix_display_port_stale'
  | 'matrix_display_port_invalid'
  | 'matrix_display_port_closed'
  | 'matrix_display_port_busy'
  | 'matrix_timeline_unavailable'

export interface MatrixTimelinePagePayload {
  loaded: number
  visible: number
  hasMore: boolean
  capped: boolean
}

/** Allowed messages on the direct port: UI -> SDK (§3.4). Nothing else is accepted. */
export type MatrixDisplayPortUiMessage =
  | {
      kind: 'resync'
      generation: string
      sequence: number
    }
  | {
      kind: 'paginateTimeline'
      generation: string
      requestId: string
      sequence: number
      roomId: string
      selectionRevision: number
    }

/** Allowed messages on the direct port: SDK -> UI (§3.4). Nothing else is accepted. */
export type MatrixDisplayPortSdkMessage =
  | {
      kind: 'displayUpdate'
      generation: string
      scopeKey: string
      decisionRevision: number
      selectionRevision: number
      update: MatrixSnapshotUpdate
    }
  | {
      kind: 'paginateResult'
      generation: string
      requestId: string
      ok: true
      page: MatrixTimelinePagePayload
    }
  | {
      kind: 'paginateResult'
      generation: string
      requestId: string
      ok: false
      code: MatrixDisplayPortErrorCode
    }

export interface MatrixDisplayPortTelemetry {
  directDisplayFramesSent: number
  directDisplayBytesSent: number
  directEphemeralFramesSent: number
  directPaginateRequests: number
  directPaginateRejected: number
  controlFactsSent: number
  controlFactsBytesSent: number
  controlFactsWithMessagesArray: number
}

export interface MatrixUiDisplayPortBridge {
  /** Signal that the UI page has installed its validated window message listener and is ready. */
  signalReady(challengeId: string, docNonce: string): Promise<void>
  /** Ask main to replay/issue the current document challenge (covers UI-before-main startup). */
  requestChallenge(): Promise<MatrixDisplayChallenge | null>
  /** Acknowledge validated port acceptance over control IPC. */
  acceptPort(generation: string, docNonce: string): Promise<boolean>
  /** Acknowledge teardown & port closure over control IPC. */
  ackRevoke(generation: string): void
  /** Subscribe to fresh challenges issued by main for this document. */
  onChallenge(listener: (challenge: MatrixDisplayChallenge) => void): () => void
  /** Independently announced expected one-use envelope before preload transfers the port. */
  onPortExpected(listener: (envelope: MatrixDisplayPortEnvelope) => void): () => void
  /** Targeted revoke from main for the bound generation. */
  onRevoke(listener: (revoke: MatrixDisplayRevoke) => void): () => void
  /** Main -> UI sanitized host-domain control state (independent of SDK chat port). */
  onControlState(listener: (state: MatrixUiControlState) => void): () => void
  /** Pull current sanitized host-domain control state (startup/reload). */
  readControlState(): Promise<MatrixUiControlState>
}

export interface MatrixSdkDisplayPortBridge {
  signalReady(challengeId: string, docNonce: string): Promise<void>
  requestChallenge(): Promise<MatrixDisplayChallenge | null>
  acceptPort(generation: string, docNonce: string): Promise<boolean>
  ackRevoke(generation: string): void
  onChallenge(listener: (challenge: MatrixDisplayChallenge) => void): () => void
  onPortExpected(listener: (envelope: MatrixDisplayPortEnvelope) => void): () => void
  onRevoke(listener: (revoke: MatrixDisplayRevoke) => void): () => void
  sendControlFacts(facts: MatrixMainControlFacts): void
  onDisplayDecision(listener: (decision: MatrixDisplayDecision) => void): () => void
  requestDisplayDecision(): Promise<MatrixDisplayDecision | null>
}

const TOKEN_RE = /^[A-Za-z0-9._:-]+$/
const DISPLAY_PORT_ERROR_CODES: ReadonlySet<string> = new Set<MatrixDisplayPortErrorCode>([
  'matrix_display_port_denied',
  'matrix_display_port_stale',
  'matrix_display_port_invalid',
  'matrix_display_port_closed',
  'matrix_display_port_busy',
  'matrix_timeline_unavailable'
])

const ENVELOPE_KEYS: ReadonlySet<string> = new Set(['version', 'role', 'generation', 'challengeId', 'docNonce'])
const READY_KEYS: ReadonlySet<string> = new Set(['version', 'role', 'challengeId', 'docNonce'])
const ACCEPT_KEYS: ReadonlySet<string> = new Set(['version', 'role', 'generation', 'docNonce'])
const REVOKE_ACK_KEYS: ReadonlySet<string> = new Set(['version', 'role', 'generation'])
const UI_RESYNC_KEYS: ReadonlySet<string> = new Set(['kind', 'generation', 'sequence'])
const UI_PAGINATE_KEYS: ReadonlySet<string> = new Set([
  'kind',
  'generation',
  'requestId',
  'sequence',
  'roomId',
  'selectionRevision'
])
const SDK_DISPLAY_UPDATE_KEYS: ReadonlySet<string> = new Set([
  'kind',
  'generation',
  'scopeKey',
  'decisionRevision',
  'selectionRevision',
  'update'
])
const SDK_PAGINATE_OK_KEYS: ReadonlySet<string> = new Set(['kind', 'generation', 'requestId', 'ok', 'page'])
const SDK_PAGINATE_ERR_KEYS: ReadonlySet<string> = new Set(['kind', 'generation', 'requestId', 'ok', 'code'])
const SDK_PAGE_KEYS: ReadonlySet<string> = new Set(['loaded', 'visible', 'hasMore', 'capped'])

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) { return false }
  const proto = Object.getPrototypeOf(value)

  return proto === null || proto === Object.prototype
}

function hasOnlyAllowedKeys(obj: Record<string, unknown>, allowed: ReadonlySet<string>): boolean {
  // All fields on these closed wire messages are required, including the discriminant.
  const keys = Object.keys(obj)
  return keys.length === allowed.size && keys.every(key => allowed.has(key))
}

function isToken(value: unknown, max: number): value is string {
  return typeof value === 'string' && value.length >= 1 && value.length <= max && TOKEN_RE.test(value)
}

function isSafeNonNegInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

function isSafeInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value)
}

function isDisplayPortRole(value: unknown): value is MatrixDisplayPortRole {
  return value === 'ui' || value === 'sdk'
}

function isDisplayPortErrorCode(value: unknown): value is MatrixDisplayPortErrorCode {
  return typeof value === 'string' && DISPLAY_PORT_ERROR_CODES.has(value)
}

export function parseDisplayPortEnvelope(value: unknown, expectedRole: MatrixDisplayPortRole): MatrixDisplayPortEnvelope | null {
  if (
    !isPlainObject(value) ||
    !hasOnlyAllowedKeys(value, ENVELOPE_KEYS) ||
    value.version !== 1 ||
    !isDisplayPortRole(value.role) ||
    value.role !== expectedRole ||
    !isToken(value.generation, MATRIX_DISPLAY_PORT_MAX_GENERATION_LENGTH) ||
    !isToken(value.challengeId, 128) ||
    !isToken(value.docNonce, 128)
  ) {
    return null
  }

  return {
    version: 1,
    role: value.role,
    generation: value.generation,
    challengeId: value.challengeId,
    docNonce: value.docNonce
  }
}

export function parseDisplayReady(value: unknown, expectedRole: MatrixDisplayPortRole): MatrixDisplayReady | null {
  if (
    !isPlainObject(value) ||
    !hasOnlyAllowedKeys(value, READY_KEYS) ||
    value.version !== 1 ||
    !isDisplayPortRole(value.role) ||
    value.role !== expectedRole ||
    !isToken(value.challengeId, 128) ||
    !isToken(value.docNonce, 128)
  ) {
    return null
  }

  return {
    version: 1,
    role: value.role,
    challengeId: value.challengeId,
    docNonce: value.docNonce
  }
}

export function parseDisplayAccept(value: unknown, expectedRole: MatrixDisplayPortRole): MatrixDisplayAccept | null {
  if (
    !isPlainObject(value) ||
    !hasOnlyAllowedKeys(value, ACCEPT_KEYS) ||
    value.version !== 1 ||
    !isDisplayPortRole(value.role) ||
    value.role !== expectedRole ||
    !isToken(value.generation, MATRIX_DISPLAY_PORT_MAX_GENERATION_LENGTH) ||
    !isToken(value.docNonce, 128)
  ) {
    return null
  }

  return {
    version: 1,
    role: value.role,
    generation: value.generation,
    docNonce: value.docNonce
  }
}

export function parseDisplayRevokeAck(value: unknown, expectedRole: MatrixDisplayPortRole): MatrixDisplayRevokeAck | null {
  if (
    !isPlainObject(value) ||
    !hasOnlyAllowedKeys(value, REVOKE_ACK_KEYS) ||
    value.version !== 1 ||
    !isDisplayPortRole(value.role) ||
    value.role !== expectedRole ||
    !isToken(value.generation, MATRIX_DISPLAY_PORT_MAX_GENERATION_LENGTH)
  ) {
    return null
  }

  return {
    version: 1,
    role: value.role,
    generation: value.generation
  }
}

/**
 * Strict parser for UI -> SDK direct port messages (§3.4).
 * Accepts ONLY `resync` and `paginateTimeline` with exact keys, bounded IDs, and no extra fields.
 * Rejects every other kind, excess field, or malformed shape before dispatch.
 */
export function parseDisplayPortUiMessage(value: unknown): MatrixDisplayPortUiMessage | null {
  if (!isPlainObject(value)) {
    return null
  }

  if (value.kind === 'resync') {
    if (
      !hasOnlyAllowedKeys(value, UI_RESYNC_KEYS) ||
      !isToken(value.generation, MATRIX_DISPLAY_PORT_MAX_GENERATION_LENGTH) ||
      !isSafeNonNegInt(value.sequence)
    ) {
      return null
    }

    return {
      kind: 'resync',
      generation: value.generation,
      sequence: value.sequence
    }
  }

  if (value.kind === 'paginateTimeline') {
    if (
      !hasOnlyAllowedKeys(value, UI_PAGINATE_KEYS) ||
      !isToken(value.generation, MATRIX_DISPLAY_PORT_MAX_GENERATION_LENGTH) ||
      !isToken(value.requestId, MATRIX_DISPLAY_PORT_MAX_REQUEST_ID_LENGTH) ||
      !isSafeNonNegInt(value.sequence) ||
      typeof value.roomId !== 'string' ||
      value.roomId.length < 1 ||
      value.roomId.length > MATRIX_DISPLAY_PORT_MAX_ROOM_ID_LENGTH ||
      !value.roomId.startsWith('!') ||
      !isSafeNonNegInt(value.selectionRevision)
    ) {
      return null
    }

    return {
      kind: 'paginateTimeline',
      generation: value.generation,
      requestId: value.requestId,
      sequence: value.sequence,
      roomId: value.roomId,
      selectionRevision: value.selectionRevision
    }
  }

  return null
}

/**
 * Filters a `MatrixSnapshotUpdate` to ONLY allowlisted SDK display keys and sanitizes out any
 * secret-bearing or non-display fields before transmitting or accepting on the direct port.
 */
export function filterAllowlistedDisplayUpdate(update: MatrixSnapshotUpdate): MatrixSnapshotUpdate {
  const sanitized = sanitizeMatrixSnapshotUpdateForUi(update)

  if (sanitized.kind === 'full') {
    const src = sanitized.snapshot as unknown as Record<string, unknown>
    const filtered: Record<string, unknown> = {
      state: sanitized.snapshot.state,
      identity: sanitized.snapshot.identity,
      rooms: sanitized.snapshot.rooms,
      roomId: sanitized.snapshot.roomId,
      messages: sanitized.snapshot.messages,
      error: sanitized.snapshot.error
    }

    for (const key of MATRIX_SDK_DISPLAY_KEYS) {
      if (Object.hasOwn(src, key) && src[key] !== undefined) {
        filtered[key] = src[key]
      }
    }

    return {
      ...sanitized,
      snapshot: filtered as unknown as MatrixSnapshot
    }
  }

  const filterPatch = (patch: NonNullable<typeof sanitized.roster> | undefined) => {
    if (!patch) {
      return undefined
    }

    const set: Record<string, unknown> = {}

    for (const key of Object.keys(patch.set)) {
      if (MATRIX_SDK_DISPLAY_KEYS.has(key)) {
        set[key] = (patch.set as Record<string, unknown>)[key]
      }
    }

    const unset = patch.unset?.filter(key => MATRIX_SDK_DISPLAY_KEYS.has(key))

    if (Object.keys(set).length === 0 && (!unset || unset.length === 0)) {
      return undefined
    }

    return {
      set: set as Partial<MatrixSnapshot>,
      ...(unset && unset.length > 0 ? { unset } : {})
    }
  }

  const roster = filterPatch(sanitized.roster)
  const openRoom = filterPatch(sanitized.openRoom)

  return {
    kind: 'delta',
    generation: sanitized.generation,
    sequence: sanitized.sequence,
    ...(roster ? { roster } : {}),
    ...(openRoom ? { openRoom } : {}),
    ...(sanitized.ephemeral ? { ephemeral: sanitized.ephemeral } : {})
  }
}

const JSON_BYTE_BUDGET_MAX_DEPTH = 64

/**
 * Computes exact UTF-8 byte length of `JSON.stringify(str)` without allocating a serialized string.
 * Returns `maxBytes + 1` immediately when the running budget is exceeded.
 */
function addJsonStringUtf8Bytes(str: string, current: number, maxBytes: number): number {
  const len = str.length
  let bytes = current + 2 // surrounding quotes

  // Fast fail-closed lower bound: every UTF-16 code unit produces at least 1 UTF-8 byte
  // (surrogate pairs of 2 code units produce 4 UTF-8 bytes >= 2).
  if (bytes + len > maxBytes) {
    return maxBytes + 1
  }

  for (let i = 0; i < len; i++) {
    const code = str.charCodeAt(i)

    if (code < 0x80) {
      if (code === 0x22 || code === 0x5c || code === 0x08 || code === 0x0c || code === 0x0a || code === 0x0d || code === 0x09) {
        bytes += 2
      } else if (code < 0x20) {
        bytes += 6
      } else {
        bytes += 1
      }
    } else if (code < 0x800) {
      bytes += 2
    } else if (code >= 0xd800 && code <= 0xdbff) {
      if (i + 1 < len) {
        const next = str.charCodeAt(i + 1)

        if (next >= 0xdc00 && next <= 0xdfff) {
          bytes += 4
          i += 1
        } else {
          bytes += 6
        }
      } else {
        bytes += 6
      }
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      bytes += 6
    } else {
      bytes += 3
    }

    if (bytes > maxBytes) {
      return maxBytes + 1
    }
  }

  return bytes
}

/**
 * Single-pass, zero-allocation UTF-8 JSON byte estimator with hard budget short-circuit.
 * Returns the exact UTF-8 JSON byte size when `<= maxBytes`, or `-1` (fail closed) when the
 * payload exceeds `maxBytes`, contains cycles, exceeds depth 64, or is non-JSON-serializable.
 */
export function measureJsonUtf8Bytes(value: unknown, maxBytes: number): number {
  const seen = new Set<object>()

  const walk = (node: unknown, current: number, depth: number): number => {
    if (current > maxBytes || depth > JSON_BYTE_BUDGET_MAX_DEPTH) {
      return -1
    }

    if (node === null) {
      const next = current + 4

      return next > maxBytes ? -1 : next
    }

    switch (typeof node) {
      case 'boolean': {
        const next = current + (node ? 4 : 5)

        return next > maxBytes ? -1 : next
      }

      case 'number': {
        const next = current + (Number.isFinite(node) ? String(node).length : 4)

        return next > maxBytes ? -1 : next
      }

      case 'string': {
        const next = addJsonStringUtf8Bytes(node, current, maxBytes)

        return next > maxBytes ? -1 : next
      }

      case 'bigint':
        return -1

      case 'undefined':
      case 'function':
      case 'symbol':
        return current

      case 'object':
        break
    }

    const obj = node as object

    // Display updates carry JSON records. Binary views have numeric JSON
    // keys of varying length and their backing buffers can be much larger.
    if (!Array.isArray(obj) && Object.getPrototypeOf(obj) !== Object.prototype && Object.getPrototypeOf(obj) !== null) {
      return -1
    }

    if (seen.has(obj)) {
      return -1
    }

    seen.add(obj)
    let bytes = current + 2 // [] or {}

    if (bytes > maxBytes) {
      seen.delete(obj)

      return -1
    }

    if (Array.isArray(obj)) {
      for (let i = 0; i < obj.length; i++) {
        if (i > 0) {
          bytes += 1

          if (bytes > maxBytes) {
            seen.delete(obj)

            return -1
          }
        }

        const item = obj[i]

        if (item === undefined || typeof item === 'function' || typeof item === 'symbol') {
          bytes += 4

          if (bytes > maxBytes) {
            seen.delete(obj)

            return -1
          }
        } else {
          bytes = walk(item, bytes, depth + 1)

          if (bytes < 0) {
            seen.delete(obj)

            return -1
          }
        }
      }

      seen.delete(obj)

      return bytes
    }

    const record = obj as Record<string, unknown>

    if (typeof record.toJSON === 'function') {
      seen.delete(obj)

      return -1
    }

    let first = true

    for (const key in record) {
      if (!Object.hasOwn(record, key)) {
        continue
      }

      const item = record[key]

      if (item === undefined || typeof item === 'function' || typeof item === 'symbol') {
        continue
      }

      if (!first) {
        bytes += 1

        if (bytes > maxBytes) {
          seen.delete(obj)

          return -1
        }
      }

      first = false
      bytes = addJsonStringUtf8Bytes(key, bytes, maxBytes)

      if (bytes > maxBytes) {
        seen.delete(obj)

        return -1
      }

      bytes += 1 // ':'

      if (bytes > maxBytes) {
        seen.delete(obj)

        return -1
      }

      bytes = walk(item, bytes, depth + 1)

      if (bytes < 0) {
        seen.delete(obj)

        return -1
      }
    }

    seen.delete(obj)

    return bytes
  }

  return walk(value, 0, 0)
}

/**
 * Strict parser for SDK -> UI direct port messages (§3.4).
 * Rejects unknown kinds, excess fields, invalid shapes, and scrubs all updates via allowlist.
 */
export function parseDisplayPortSdkMessage(value: unknown): MatrixDisplayPortSdkMessage | null {
  if (!isPlainObject(value)) {
    return null
  }

  if (value.kind === 'displayUpdate') {
    if (
      !hasOnlyAllowedKeys(value, SDK_DISPLAY_UPDATE_KEYS) ||
      !isToken(value.generation, MATRIX_DISPLAY_PORT_MAX_GENERATION_LENGTH) ||
      typeof value.scopeKey !== 'string' ||
      value.scopeKey.length < 1 ||
      value.scopeKey.length > 512 ||
      !isSafeNonNegInt(value.decisionRevision) ||
      !isSafeNonNegInt(value.selectionRevision) ||
      !matrixSnapshotUpdate(value.update)
    ) {
      return null
    }

    if (measureJsonUtf8Bytes(value, MATRIX_DISPLAY_PORT_MAX_PAYLOAD_BYTES) < 0) {
      return null
    }

    return {
      kind: 'displayUpdate',
      generation: value.generation,
      scopeKey: value.scopeKey,
      decisionRevision: value.decisionRevision,
      selectionRevision: value.selectionRevision,
      update: filterAllowlistedDisplayUpdate(value.update)
    }
  }

  if (value.kind === 'paginateResult') {
    if (
      !isToken(value.generation, MATRIX_DISPLAY_PORT_MAX_GENERATION_LENGTH) ||
      !isToken(value.requestId, MATRIX_DISPLAY_PORT_MAX_REQUEST_ID_LENGTH)
    ) {
      return null
    }

    if (value.ok === true) {
      if (
        !hasOnlyAllowedKeys(value, SDK_PAGINATE_OK_KEYS) ||
        !isPlainObject(value.page) ||
        !hasOnlyAllowedKeys(value.page, SDK_PAGE_KEYS) ||
        !isSafeNonNegInt(value.page.loaded) ||
        !isSafeNonNegInt(value.page.visible) ||
        typeof value.page.hasMore !== 'boolean' ||
        typeof value.page.capped !== 'boolean'
      ) {
        return null
      }

      return {
        kind: 'paginateResult',
        generation: value.generation,
        requestId: value.requestId,
        ok: true,
        page: {
          loaded: value.page.loaded,
          visible: value.page.visible,
          hasMore: value.page.hasMore,
          capped: value.page.capped
        }
      }
    }

    if (value.ok === false) {
      if (!hasOnlyAllowedKeys(value, SDK_PAGINATE_ERR_KEYS) || !isDisplayPortErrorCode(value.code)) {
        return null
      }

      return {
        kind: 'paginateResult',
        generation: value.generation,
        requestId: value.requestId,
        ok: false,
        code: value.code
      }
    }
  }

  return null
}

/**
 * Extracts typed `MatrixMainControlFacts` from an SDK snapshot BEFORE IPC (§3.5.1).
 * Strips all timeline message arrays and prose previews; retains only unprojected room
 * authority facts, claim identifiers, membership, trust, verification, and identifier-only
 * app-bot candidates.
 */
export function extractMainControlFacts(
  snapshot: MatrixSnapshot,
  engineGeneration: string,
  selectionRevision: number,
  authorityRevision = 0
): MatrixMainControlFacts {
  const rooms: MatrixRoomControlFact[] = snapshot.rooms.map(room => {
    const { preview: _preview, typing: _typing, ...fact } = room

    return fact
  })

  const appBotCandidates: MatrixAppBotControlCandidate[] =
    snapshot.roomId && snapshot.messages.length > 0
      ? snapshot.messages.slice(-200).map(message => ({
          roomId: snapshot.roomId!,
          eventId: message.id,
          sender: message.sender,
          own: message.own,
          ...(message.notice ? { notice: true } : {}),
          ...(message.replyTo ? { replyTo: message.replyTo } : {}),
          ...(message.botApi ? { botApi: true } : {})
        }))
      : []

  return {
    version: 1,
    engineGeneration,
    authorityRevision,
    state: snapshot.state,
    ...(snapshot.degraded ? { degraded: true as const } : {}),
    ...(snapshot.cacheOnly ? { cacheOnly: true as const } : {}),
    error: snapshot.error,
    identity: snapshot.identity,
    ...(snapshot.ownProfile ? { ownProfile: snapshot.ownProfile } : {}),
    ...(snapshot.displayPreferences ? { displayPreferences: snapshot.displayPreferences } : {}),
    ...(snapshot.invitePrivacy ? { invitePrivacy: snapshot.invitePrivacy } : {}),
    ...(snapshot.notificationPolicy ? { notificationPolicy: snapshot.notificationPolicy } : {}),
    roomId: snapshot.roomId,
    ...(snapshot.destination !== undefined ? { destination: snapshot.destination } : {}),
    selectionRevision,
    ...(snapshot.canSend !== undefined ? { canSend: snapshot.canSend } : {}),
    ...(snapshot.departedRoomIds?.length ? { departedRoomIds: [...snapshot.departedRoomIds] } : {}),
    ...(snapshot.redactedEventIds?.length ? { redactedEventIds: [...snapshot.redactedEventIds] } : {}),
    ...(snapshot.firstRunMarker !== undefined ? { firstRunMarker: snapshot.firstRunMarker } : {}),
    ...(snapshot.firstRunWelcome !== undefined ? { firstRunWelcome: snapshot.firstRunWelcome } : {}),
    ...(snapshot.starterMarker !== undefined ? { starterMarker: snapshot.starterMarker } : {}),
    ...(snapshot.founderChat !== undefined ? { founderChat: snapshot.founderChat } : {}),
    ...(snapshot.security ? { security: snapshot.security } : {}),
    rooms,
    ...(appBotCandidates.length > 0 ? { appBotCandidates } : {})
  }
}

/** Validates incoming `MatrixMainControlFacts` at the main-process IPC boundary. */
export function isMatrixMainControlFacts(value: unknown): value is MatrixMainControlFacts {
  return (
    isPlainObject(value) &&
    value.version === 1 &&
    isSafeInt(value.authorityRevision) &&
    typeof value.engineGeneration === 'string' &&
    value.engineGeneration.length >= 1 &&
    typeof value.state === 'string' &&
    (value.error === null || typeof value.error === 'string') &&
    isSafeNonNegInt(value.selectionRevision) &&
    (value.roomId === null || typeof value.roomId === 'string') &&
    Array.isArray(value.rooms) &&
    !Object.hasOwn(value, 'messages')
  )
}

/**
 * Determines whether a main-projected room is an ordinary personal room eligible for direct
 * UI -> SDK `paginateTimeline` over the display port (§3.4).
 * Rejects unclassified, company, assistant, app-bot, non-joined, hidden, or managed rooms.
 */
export function isAdmittedOrdinaryPersonalRoom(room: MatrixRoom | MatrixRoomControlFact | undefined): boolean {
  if (!room || room.membership !== 'join') {
    return false
  }

  return room.roomType === undefined && !room.encryptionPending && !room.managedSignupRoom &&
    !room.companyChannel && !room.companyConversation && !room.companyPrivateCos &&
    !room.companyPrivateCosClaim && !room.companyPrivateCosBound && !room.assistant &&
    !room.conversation && !room.conversationOwnerId && !room.agentPrincipal && !room.appBot && !room.appGroup && !room.plainAgent && !room.legacyAppBotMoved
}

// Preserve only a same-device, previously joined selection while sync is offline.
// Main must still admit the room in its decision. A live empty timeline is authoritative.
export function carryDisconnectedDisplay(previous: MatrixSnapshot | undefined, next: MatrixSnapshot): MatrixSnapshot {
  if (!previous?.identity || previous.identity.userId !== next.identity?.userId ||
      previous.identity.deviceId !== next.identity.deviceId || next.state === 'signed_out' ||
      next.error === 'matrix_signed_out' || (next.state === 'ready' && !next.cacheOnly)) {
    return next
  }

  const byId = new Map(next.rooms.map(room => [room.id, room]))
  const departed = new Set(next.departedRoomIds)
  const rooms = [...next.rooms, ...previous.rooms.filter(room => !byId.has(room.id) && !departed.has(room.id))]
  const id = previous.roomId
  if (!id || next.messages.length || (next.roomId && next.roomId !== id) ||
      (next.destination && next.destination.kind !== 'room') || departed.has(id) ||
      !rooms.some(room => room.id === id && room.membership === 'join')) {
    return { ...next, rooms }
  }

  const redacted = new Set(next.redactedEventIds)
  const messages = previous.messages.filter(message =>
    !redacted.has(message.id) && (!message.editEventId || !redacted.has(message.editEventId)) &&
    !(message.edited && !message.editEventId && redacted.size))
  return { ...next, rooms, roomId: id, destination: previous.destination, messages, members: previous.members }
}

/**
 * Applies main's versioned `MatrixDisplayDecision` to an SDK snapshot inside the human SDK
 * renderer BEFORE encoding and publishing on the direct display port (§3.5.2).
 */
export function applyDisplayDecisionToSnapshot(
  snapshot: MatrixSnapshot,
  decision: MatrixDisplayDecision
): MatrixSnapshot {
  if (decision.clearDisplay) {
    return {
      ...snapshot,
      rooms: [],
      roomId: null,
      destination: null,
      messages: [],
      members: [],
      typing: [],
      threads: [],
      canSend: false,
      presence: undefined,
      security: undefined
    }
  }

  const byId = new Map(snapshot.rooms.map(room => [room.id, room]))
  const rooms: MatrixRoom[] = []

  for (const roomId of decision.admittedRoomIds) {
    const raw = byId.get(roomId)

    if (!raw) {
      continue
    }

    const override = decision.roomOverrides[roomId]

    if (!override) {
      rooms.push(raw)
      continue
    }

    const next: MatrixRoom = { ...raw }

    if (override.roomType !== undefined) {
      next.roomType = override.roomType ?? undefined
    }

    if (override.stripCompanyChannel) {
      delete next.companyChannel
    } else if (override.companyChannel !== undefined) {
      next.companyChannel = override.companyChannel
    }

    if (override.stripCompanyConversation) {
      delete next.companyConversation
    } else if (override.companyConversation !== undefined) {
      next.companyConversation = override.companyConversation
    }

    if (override.assistant !== undefined) {
      next.assistant = override.assistant
    }

    if (override.managedSignupRoom) {
      next.managedSignupRoom = true
      next.plainAgent = override.plainAgent
      next.canInvite = override.canInvite
    }

    if (override.stripAgentPrincipal) {
      delete next.agentPrincipal
    } else if (override.agentPrincipal !== undefined) {
      next.agentPrincipal = override.agentPrincipal
    }

    rooms.push(next)
  }

  const roomApproved = Boolean(decision.approvedRoomId && decision.approvedRoomId === snapshot.roomId &&
    rooms.some(room => room.id === decision.approvedRoomId))
  const evidence = decision.appBotEvidence
  const hasEvidence = roomApproved && Object.keys(evidence).length > 0

  const messages = roomApproved
    ? hasEvidence
      ? snapshot.messages.map(message =>
          Object.hasOwn(evidence, message.id) && message.appBot !== evidence[message.id]
            ? { ...message, appBot: evidence[message.id] }
            : message
        )
      : snapshot.messages
    : []

  return {
    ...snapshot,
    rooms,
    roomId: roomApproved ? decision.approvedRoomId : null,
    destination: !roomApproved && decision.approvedDestination?.kind === 'room' ? null : decision.approvedDestination,
    messages,
    ...(roomApproved ? {} : {
      members: [], typing: [], threads: [], canSend: false, pinnedMessages: undefined, membershipLines: [],
      latestIncomingMessageId: undefined, firstRunGreetingReplyId: undefined, readMarkerEventId: undefined,
      unreadFromEventId: undefined, historyStart: undefined, historyFocused: undefined,
      confirmedZeroOwnMessages: undefined, localTurns: undefined, hermesPrompts: undefined
    }),
    // Security state is strictly main-owned & sanitized in control state, never spread from SDK port.
    security: undefined
  }
}

/**
 * Composes main's sanitized host-domain control state with the SDK's direct-port display snapshot
 * in one consistent view (§3.5.3). Never blends host controls with a previous account or room.
 */
export function composeUiSnapshot(
  control: MatrixUiControlState,
  display: MatrixSnapshot | undefined
): MatrixSnapshot {
  const baseHost = control.host

  if (control.clearChat || !control.displayGeneration || !display) {
    return {
      ...baseHost,
      rooms: [],
      roomId: null,
      destination: control.clearChat ? null : (baseHost.destination ?? null),
      messages: [],
      members: [],
      typing: [],
      threads: [],
      canSend: false
    }
  }

  // Never blend a display snapshot from another account/device with current host controls.
  if (
    !baseHost.identity ||
    !display.identity ||
    display.identity.userId !== baseHost.identity.userId ||
    display.identity.deviceId !== baseHost.identity.deviceId
  ) {
    return {
      ...baseHost,
      rooms: [],
      roomId: null,
      destination: null,
      messages: [],
      members: [],
      typing: [],
      threads: [],
      canSend: false
    }
  }

  const composed: MatrixSnapshot = {
    ...baseHost,
    rooms: display.rooms,
    roomId: display.roomId,
    destination: display.destination,
    messages: display.messages,
    ...(display.latestIncomingMessageId !== undefined ? { latestIncomingMessageId: display.latestIncomingMessageId } : {}),
    ...(display.firstRunGreetingReplyId !== undefined ? { firstRunGreetingReplyId: display.firstRunGreetingReplyId } : {}),
    ...(display.readMarkerEventId !== undefined ? { readMarkerEventId: display.readMarkerEventId } : {}),
    ...(display.unreadFromEventId !== undefined ? { unreadFromEventId: display.unreadFromEventId } : {}),
    ...(display.pinnedMessages !== undefined ? { pinnedMessages: display.pinnedMessages } : {}),
    ...(display.threads !== undefined ? { threads: display.threads } : {}),
    ...(display.membershipLines !== undefined ? { membershipLines: display.membershipLines } : {}),
    ...(display.typing !== undefined ? { typing: display.typing } : {}),
    ...(display.historyStart !== undefined ? { historyStart: display.historyStart } : {}),
    ...(display.confirmedZeroOwnMessages !== undefined
      ? { confirmedZeroOwnMessages: display.confirmedZeroOwnMessages }
      : {}),
    ...(display.members !== undefined ? { members: display.members } : {}),
    ...(display.historyFocused !== undefined ? { historyFocused: display.historyFocused } : {}),
    ...(display.canSend !== undefined ? { canSend: display.canSend } : {}),
    ...(display.localTurns !== undefined ? { localTurns: display.localTurns } : {}),
    ...(display.hermesPrompts !== undefined ? { hermesPrompts: display.hermesPrompts } : {}),
    ...(display.presence !== undefined ? { presence: display.presence } : {}),
    ...(display.displayPreferences !== undefined ? { displayPreferences: display.displayPreferences } : {}),
    ...(display.invitePrivacy !== undefined ? { invitePrivacy: display.invitePrivacy } : {}),
    ...(display.notificationPolicy !== undefined ? { notificationPolicy: display.notificationPolicy } : {}),
    ...(display.checkIns !== undefined ? { checkIns: display.checkIns } : {}),
    ...(display.savedMessages !== undefined ? { savedMessages: display.savedMessages } : {}),
    ...(display.drafts !== undefined ? { drafts: display.drafts } : {}),
    ...(display.teamSpaceSidebar !== undefined ? { teamSpaceSidebar: display.teamSpaceSidebar } : {}),
    ...(display.notesSelf !== undefined ? { notesSelf: display.notesSelf } : {}),
    ...(display.companyActivity !== undefined ? { companyActivity: display.companyActivity } : {}),
    ...(display.companyThreads !== undefined ? { companyThreads: display.companyThreads } : {}),
    ...(display.appShortcuts !== undefined ? { appShortcuts: display.appShortcuts } : {}),
    ...(display.ignoredUsers !== undefined ? { ignoredUsers: display.ignoredUsers } : {}),
    ...(display.departedRoomIds !== undefined ? { departedRoomIds: display.departedRoomIds } : {}),
    ...(display.redactedEventIds !== undefined ? { redactedEventIds: display.redactedEventIds } : {}),
    ...(display.degraded !== undefined ? { degraded: display.degraded } : {}),
    ...(display.cacheOnly !== undefined ? { cacheOnly: display.cacheOnly } : {})
  }

  return composed
}
