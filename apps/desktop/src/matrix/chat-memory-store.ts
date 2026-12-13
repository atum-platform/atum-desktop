import { useStore } from '@nanostores/react'
import { atom, type ReadableAtom } from 'nanostores'
import { useCallback, useLayoutEffect, useMemo, useRef } from 'react'

import {
  CHAT_MEMORY_VERSION,
  type ChatMemoryBridgeIdentity,
  type ChatMemoryDisplayState,
  type ChatMemoryErrorCode,
  type ChatMemoryIneligibleReason,
  type ChatMemoryListResult,
  type ChatMemoryPutRequest,
  type ChatMemoryPutResult,
  type ChatMemoryRoom,
  type ChatMemoryRoomReadResult,
  deriveChatMemoryDisplayState,
  isProtectedSendAuthorized,
  isValidChatMemoryRequestId,
  isValidChatMemoryRoomId,
  type MatrixChatMemoryBridge,
  shouldShowMemoryPausedBadge
} from '../../shared/matrix-chat-memory'

/**
 * Account-scoped, canonical-roomId-keyed renderer store and §9.2 send-authority gate
 * for Per-Chat Memory Pause (`REQ-AGENT-INCOGNITO-01` / `atum.chat-memory/1`).
 *
 * Guarantees:
 * - Display cache is keyed strictly by `${accountKey}\0${canonicalRoomId}` and reset
 *   synchronously on sign-out or account switch (late answers from prior scopes are dropped).
 * - Room identity is canonical Matrix room ID only; never transfers flags by display name,
 *   alias, or predecessor/successor link (T6.10).
 * - Out-of-order responses reconcile monotonically to the highest `generation`, while
 *   same-generation updates (e.g. `applying -> confirmed`, `reconciling -> purged`, or
 *   runtime capability loss `T6.6`) reconcile monotonically by request dispatch sequence (T6.3).
 * - `showProtectedBadge` is true ONLY when `eligible && state === 'excluded' &&
 *   enforcement === 'confirmed' && capability.enforced && !statusUnknown && !inFlightToggle`.
 *   Immediately drops on `resuming` (phase 1 of OFF), `applying`, capability loss, or `unknown`.
 * - Timeout / 5xx / malformed JSON / network failures classify honestly as `unknown`
 *   (never "did not apply") and preserve the pending toggle's `requestId` + `expectedGeneration`
 *   for idempotent replay (T6.2).
 * - §9.2 Send Authority (`authorizeProtectedSend`): NEVER trusts display cache and NEVER accepts
 *   a PUT or replayed PUT response as send authority (T6.5, T6.13). Always executes a fresh
 *   single-room `GET /api/matrix/v1/chat-memory?roomId=<id>` and releases ONLY when all 6
 *   invariants hold simultaneously (including exact `generation === intendedGeneration`, so a
 *   newer re-excluded generation `g+3` holds for owner re-confirmation per T6.4).
 */

export type ChatMemoryStoreErrorCode = ChatMemoryErrorCode | 'network_unknown'

export interface ChatMemoryStoreError {
  code: ChatMemoryStoreErrorCode
  ineligibleReason?: ChatMemoryIneligibleReason
  message?: string
}

export interface ChatMemoryInFlightToggle {
  readonly targetExcluded: boolean
  readonly requestId: string
  readonly expectedGeneration: number
  readonly startedAtMs: number
}

export interface ChatMemoryPendingToggleIntent {
  readonly targetExcluded: boolean
  readonly requestId: string
  readonly expectedGeneration: number
}

export interface ChatMemoryRoomEntry {
  readonly cacheKey: string
  readonly accountKey: string
  readonly roomId: string
  /** Last known authoritative `Room` snapshot from the server (display-only, NEVER send authority). */
  readonly room: ChatMemoryRoom | null
  /** True when the latest authoritative check or toggle ended in `unknown` (timeout / 5xx / network). */
  readonly statusUnknown: boolean
  /** Highest client dispatch sequence number applied to this room entry. */
  readonly appliedSeq: number
  readonly inFlightToggle: ChatMemoryInFlightToggle | null
  /** Preserved after an `unknown` PUT outcome so retries replay the exact `requestId` + `expectedGeneration` (T6.2). */
  readonly pendingRetry: ChatMemoryPendingToggleIntent | null
  readonly pendingSendChecks: number
  readonly refusal: 'ineligible' | 'refused' | null
  readonly lastError: ChatMemoryStoreError | null
  readonly lastConflictRoom: ChatMemoryRoom | null
  readonly lastUpdatedAtMs: number | null
}

export interface ChatMemoryRoomView {
  readonly accountKey: string
  readonly roomId: string
  readonly room: ChatMemoryRoom | null
  readonly displayState: ChatMemoryDisplayState
  readonly showProtectedBadge: boolean
  readonly composerHeld: boolean
  readonly statusUnknown: boolean
  readonly inFlightToggle: ChatMemoryInFlightToggle | null
  readonly pendingRetry: ChatMemoryPendingToggleIntent | null
  readonly authorizingSend: boolean
  readonly lastError: ChatMemoryStoreError | null
  readonly lastConflictRoom: ChatMemoryRoom | null
  readonly lastUpdatedAtMs: number | null
}

export interface ChatMemoryStoreState {
  readonly owner: string
  readonly deviceId: string
  readonly accountKey: string
  readonly scopeGeneration: number
  readonly listRevision: number | null
  readonly loadingList: boolean
  readonly hasLoadedList: boolean
  readonly lastListError: ChatMemoryStoreError | null
  /** Display-only cache keyed by `${accountKey}\0${canonicalRoomId}`. */
  readonly entries: ReadonlyMap<string, ChatMemoryRoomEntry>
}

export interface SetExcludedOptions {
  /** Override expected generation (defaults to cached room generation or 0). */
  expectedGeneration?: number
  /** Override idempotency key (defaults to preserved pendingRetry.requestId or fresh lowercase UUID). */
  requestId?: string
}

export type ChatMemoryToggleResult =
  | {
      outcome: 'ok'
      room: ChatMemoryRoom
      requestId: string
      /** Exact generation returned by this PUT (for queuing a send behind ON, still verified via fresh GET). */
      producedGeneration: number
    }
  | { outcome: 'in_flight'; requestId: string }
  | { outcome: 'generation_conflict'; room: ChatMemoryRoom; requestId: string }
  | { outcome: 'enforcement_unavailable'; message?: string; requestId: string }
  | { outcome: 'ineligible'; reason: ChatMemoryIneligibleReason; room?: ChatMemoryRoom; requestId: string }
  | { outcome: 'invalid'; message?: string }
  | { outcome: 'unauthorized'; message?: string }
  | { outcome: 'not_owner_room'; message?: string; requestId: string }
  | {
      outcome: 'unknown'
      reason: 'unavailable' | 'timeout' | 'network' | 'malformed' | 'server_error'
      message?: string
      requestId: string
      expectedGeneration: number
    }

export interface AuthorizeProtectedSendInput {
  /** Canonical Matrix room ID of the target conversation. */
  roomId: string
  /**
   * The exact policy generation the owner intended to send under.
   * - For a message queued behind an ON toggle, MUST be the exact generation returned by that ON PUT.
   * - For a message sent while the room is displayed as protected, defaults to the displayed room's
   *   generation when omitted.
   */
  intendedGeneration?: number
  /**
   * True when the send was queued behind an ON toggle on this device.
   * Requires an explicit `intendedGeneration >= 1`.
   */
  queuedBehindTurnOn?: boolean
}

export type ProtectedSendHoldReason =
  | 'invalid_room'
  | 'account_changed'
  | 'toggle_in_flight'
  | 'missing_intended_generation'
  | 'generation_changed_still_paused'
  | 'no_longer_paused'
  | 'resuming'
  | 'still_applying'
  | 'capability_lost'
  | 'ineligible'
  | 'unauthorized'
  | 'not_owner_room'
  | 'unknown'

export type AuthorizeProtectedSendDecision =
  | {
      readonly decision: 'release'
      readonly accountKey: string
      readonly roomId: string
      readonly generation: number
      readonly room: ChatMemoryRoom
    }
  | {
      readonly decision: 'hold'
      readonly reason: ProtectedSendHoldReason
      readonly roomId: string
      readonly intendedGeneration: number | null
      readonly freshRoom: ChatMemoryRoom | null
      readonly ineligibleReason?: ChatMemoryIneligibleReason
    }

export interface ChatMemoryStore {
  readonly $state: ReadableAtom<ChatMemoryStoreState>
  getState(): ChatMemoryStoreState
  bindAccount(identity: ChatMemoryBridgeIdentity | null | undefined): number
  reset(): number
  getRoomView(roomId: string | null | undefined): ChatMemoryRoomView
  needsProtectedSendGate(roomId: string | null | undefined, queuedBehindTurnOn?: boolean): boolean
  loadAll(): Promise<ChatMemoryListResult>
  refreshRoom(roomId: string): Promise<ChatMemoryRoomReadResult>
  setExcluded(roomId: string, excluded: boolean, options?: SetExcludedOptions): Promise<ChatMemoryToggleResult>
  turnOn(roomId: string, options?: SetExcludedOptions): Promise<ChatMemoryToggleResult>
  turnOff(roomId: string, options?: SetExcludedOptions): Promise<ChatMemoryToggleResult>
  retryToggle(roomId: string): Promise<ChatMemoryToggleResult | null>
  /**
   * §9.2 Protected Send Authority Gate.
   * ALWAYS executes a fresh single-room GET (never trusts display cache and never accepts
   * a replayed PUT response) and enforces all 6 invariants before releasing a send.
   */
  authorizeProtectedSend(input: AuthorizeProtectedSendInput): Promise<AuthorizeProtectedSendDecision>
  clearRoomError(roomId: string): void
}

export interface CreateChatMemoryStoreOptions {
  getBridge?: () => MatrixChatMemoryBridge | undefined
  generateRequestId?: () => string
  now?: () => number
}

export function makeChatMemoryAccountKey(identity: ChatMemoryBridgeIdentity | null | undefined): string {
  return identity && identity.userId && identity.deviceId ? `${identity.userId}\0${identity.deviceId}` : ''
}

export function makeChatMemoryCacheKey(accountKey: string, roomId: string): string {
  return `${accountKey}\0${roomId}`
}

function defaultBridge(): MatrixChatMemoryBridge | undefined {
  try {
    return typeof window === 'undefined' ? undefined : window.atumMatrix?.chatMemory
  } catch {
    return undefined
  }
}

function defaultGenerateRequestId(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID().toLowerCase()
  }

  // RFC 4122 v4 fallback for environments without randomUUID.
  const bytes = new Uint8Array(16)

  globalThis.crypto.getRandomValues(bytes)
  bytes[6] = (bytes[6]! & 0x0f) | 0x40
  bytes[8] = (bytes[8]! & 0x3f) | 0x80

  const hex = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('')

  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

function makeEmptyState(owner: string, deviceId: string, scopeGeneration: number): ChatMemoryStoreState {
  const accountKey = owner && deviceId ? `${owner}\0${deviceId}` : ''

  return {
    owner,
    deviceId,
    accountKey,
    scopeGeneration,
    listRevision: null,
    loadingList: false,
    hasLoadedList: false,
    lastListError: null,
    entries: new Map()
  }
}

function makeEmptyEntry(accountKey: string, roomId: string): ChatMemoryRoomEntry {
  return {
    cacheKey: makeChatMemoryCacheKey(accountKey, roomId),
    accountKey,
    roomId,
    room: null,
    statusUnknown: false,
    appliedSeq: 0,
    inFlightToggle: null,
    pendingRetry: null,
    pendingSendChecks: 0,
    refusal: null,
    lastError: null,
    lastConflictRoom: null,
    lastUpdatedAtMs: null
  }
}

export function projectChatMemoryRoomView(
  accountKey: string,
  roomId: string,
  entry: ChatMemoryRoomEntry | undefined
): ChatMemoryRoomView {
  const room = entry?.room ?? null
  const inFlightToggle = entry?.inFlightToggle ?? null
  const statusUnknown = entry?.statusUnknown ?? false
  const authorizingSend = (entry?.pendingSendChecks ?? 0) > 0

  let displayState: ChatMemoryDisplayState

  if (inFlightToggle) {
    displayState = inFlightToggle.targetExcluded ? 'turning_on' : 'turning_off'
  } else if (entry?.refusal) {
    displayState = entry.refusal
  } else if (statusUnknown || !room) {
    displayState = 'unknown'
  } else {
    displayState = deriveChatMemoryDisplayState(room)
  }

  // §9.2 Badge rule: true ONLY when eligible && excluded && confirmed && capability.enforced,
  // and immediately false on turning_off (resuming), turning_on (applying), capability loss, or unknown.
  const showProtectedBadge =
    displayState === 'on' && room !== null && shouldShowMemoryPausedBadge(room)

  const composerHeld = inFlightToggle !== null || authorizingSend

  return {
    accountKey,
    roomId,
    room,
    displayState,
    showProtectedBadge,
    composerHeld,
    statusUnknown,
    inFlightToggle,
    pendingRetry: entry?.pendingRetry ?? null,
    authorizingSend,
    lastError: entry?.lastError ?? null,
    lastConflictRoom: entry?.lastConflictRoom ?? null,
    lastUpdatedAtMs: entry?.lastUpdatedAtMs ?? null
  }
}

export function doesRoomViewNeedProtectedSendGate(
  view: ChatMemoryRoomView,
  queuedBehindTurnOn = false
): boolean {
  if (queuedBehindTurnOn) {
    return true
  }

  if (view.showProtectedBadge || view.inFlightToggle !== null || view.authorizingSend) {
    return true
  }

  // Fail closed if the room was last known to be excluded (even while applying/refused/unknown).
  return view.room?.state === 'excluded' || view.pendingRetry?.targetExcluded === true
}

export function selectChatMemoryRoom(
  state: ChatMemoryStoreState,
  roomId: string | null | undefined
): ChatMemoryRoomView {
  if (!roomId || !isValidChatMemoryRoomId(roomId) || !state.accountKey) {
    return projectChatMemoryRoomView(state.accountKey, roomId ?? '', undefined)
  }

  const key = makeChatMemoryCacheKey(state.accountKey, roomId)

  return projectChatMemoryRoomView(state.accountKey, roomId, state.entries.get(key))
}

function shouldAdoptSnapshot(
  existing: ChatMemoryRoomEntry | undefined,
  incoming: ChatMemoryRoom,
  requestSeq: number
): boolean {
  if (!existing || !existing.room) {
    return true
  }

  // T6.3: strictly higher server generation ALWAYS wins regardless of arrival order.
  if (incoming.generation > existing.room.generation) {
    return true
  }

  // T6.3: strictly lower server generation NEVER overwrites a newer generation.
  if (incoming.generation < existing.room.generation) {
    return false
  }

  // Same generation (e.g. applying -> confirmed, reconciling -> purged, or capability lost T6.6):
  // adopt only if this request was dispatched at or after the last applied sequence.
  return requestSeq >= existing.appliedSeq
}

function toStoreErrorFromCommon(
  failure:
    | { outcome: 'invalid'; message?: string }
    | { outcome: 'unauthorized'; message?: string }
    | { outcome: 'not_owner_room'; message?: string }
    | { outcome: 'unknown'; reason: 'unavailable' | 'timeout' | 'network' | 'malformed' | 'server_error'; message?: string }
): ChatMemoryStoreError {
  if (failure.outcome === 'unknown') {
    return {
      code: failure.reason === 'unavailable' ? 'unavailable' : 'network_unknown',
      ...(failure.message ? { message: failure.message } : {})
    }
  }

  return {
    code: failure.outcome,
    ...(failure.message ? { message: failure.message } : {})
  }
}

/** Reconcile all read paths together. A refusal can lack a Room, so it must
 * invalidate the previous badge independently of the dismissible error. */
function reconcileRoom(
  entry: ChatMemoryRoomEntry,
  result: ChatMemoryRoomReadResult,
  requestSeq: number,
  timestamp: number
): ChatMemoryRoomEntry {
  const room = 'room' in result ? result.room : undefined

  if (room && !shouldAdoptSnapshot(entry, room, requestSeq)) {
    return entry
  }

  if (requestSeq < entry.appliedSeq && (!room || entry.statusUnknown || entry.refusal)) {
    // Preserve the highest generation, but an older read cannot clear a later failure.
    return room ? { ...entry, room } : entry
  }

  return {
    ...entry,
    ...(room ? { room } : {}),
    statusUnknown: result.outcome !== 'ok' && result.outcome !== 'ineligible',
    refusal: result.outcome === 'ineligible' ? 'ineligible' : null,
    appliedSeq: Math.max(entry.appliedSeq, requestSeq),
    lastError: result.outcome === 'ok' ? null : result.outcome === 'ineligible'
      ? { code: 'ineligible', ineligibleReason: result.reason }
      : toStoreErrorFromCommon(result),
    lastUpdatedAtMs: timestamp,
    ...(room && entry.pendingRetry && room.generation > entry.pendingRetry.expectedGeneration
      ? { pendingRetry: null }
      : {})
  }
}

function classifyHoldReason(
  expectedRoomId: string,
  intendedGeneration: number,
  room: ChatMemoryRoom
): { reason: ProtectedSendHoldReason; ineligibleReason?: ChatMemoryIneligibleReason } {
  if (room.roomId !== expectedRoomId) {
    return { reason: 'invalid_room' }
  }

  if (!room.eligible) {
    return {
      reason: 'ineligible',
      ...(room.ineligibleReason ? { ineligibleReason: room.ineligibleReason } : {})
    }
  }

  if (room.state === 'resuming') {
    return { reason: 'resuming' }
  }

  if (room.state === 'included') {
    return { reason: 'no_longer_paused' }
  }

  // room.state === 'excluded'
  if (!room.capability.enforced) {
    return { reason: 'capability_lost' }
  }

  if (room.enforcement === 'applying') {
    return { reason: 'still_applying' }
  }

  if (room.generation !== intendedGeneration) {
    // T6.4 variant: room was resumed and paused again at a newer generation (e.g. g+3 != g).
    // MUST hold and ask owner to re-confirm!
    return { reason: 'generation_changed_still_paused' }
  }

  return { reason: 'unknown' }
}

export function createChatMemoryStore(options: CreateChatMemoryStoreOptions = {}): ChatMemoryStore {
  const resolveBridge = options.getBridge ?? defaultBridge
  const generateRequestId = options.generateRequestId ?? defaultGenerateRequestId
  const now = options.now ?? (() => Date.now())

  let scopeCounter = 0
  let seqCounter = 0
  const $state = atom<ChatMemoryStoreState>(makeEmptyState('', '', scopeCounter))

  function nextSeq(): number {
    seqCounter += 1

    return seqCounter
  }

  function currentIdentity(state: ChatMemoryStoreState): ChatMemoryBridgeIdentity | undefined {
    return state.owner && state.deviceId ? { userId: state.owner, deviceId: state.deviceId } : undefined
  }

  function isCurrentScope(scopeGeneration: number, accountKey: string): boolean {
    const state = $state.get()

    return state.scopeGeneration === scopeGeneration && state.accountKey === accountKey && accountKey.length > 0
  }

  function updateEntry(
    accountKey: string,
    roomId: string,
    updater: (existing: ChatMemoryRoomEntry) => ChatMemoryRoomEntry
  ): void {
    const state = $state.get()

    if (state.accountKey !== accountKey) {
      return
    }

    const key = makeChatMemoryCacheKey(accountKey, roomId)
    const existing = state.entries.get(key) ?? makeEmptyEntry(accountKey, roomId)
    const nextEntry = updater(existing)
    const nextEntries = new Map(state.entries)

    nextEntries.set(key, nextEntry)
    $state.set({ ...state, entries: nextEntries })
  }

  function resetInternal(owner: string, deviceId: string): number {
    scopeCounter += 1
    $state.set(makeEmptyState(owner, deviceId, scopeCounter))

    return scopeCounter
  }

  function bindAccount(identity: ChatMemoryBridgeIdentity | null | undefined): number {
    const nextOwner = identity?.userId?.trim() ?? ''
    const nextDevice = identity?.deviceId?.trim() ?? ''
    const current = $state.get()

    if (current.owner === nextOwner && current.deviceId === nextDevice) {
      return current.scopeGeneration
    }

    return resetInternal(nextOwner, nextDevice)
  }

  function reset(): number {
    return resetInternal('', '')
  }

  function getRoomView(roomId: string | null | undefined): ChatMemoryRoomView {
    return selectChatMemoryRoom($state.get(), roomId)
  }

  function needsProtectedSendGate(roomId: string | null | undefined, queuedBehindTurnOn = false): boolean {
    return doesRoomViewNeedProtectedSendGate(getRoomView(roomId), queuedBehindTurnOn)
  }

  async function loadAll(): Promise<ChatMemoryListResult> {
    const initial = $state.get()
    const identity = currentIdentity(initial)

    if (!identity || !initial.accountKey) {
      return { outcome: 'unauthorized' }
    }

    const bridge = resolveBridge()

    const { scopeGeneration, accountKey } = initial
    const requestSeq = nextSeq()

    $state.set({ ...initial, loadingList: true, lastListError: null })

    let result: ChatMemoryListResult

    try {
      result = bridge ? await bridge.list(identity) : { outcome: 'unknown', reason: 'unavailable' }
    } catch {
      result = { outcome: 'unknown', reason: 'network' }
    }

    if (!isCurrentScope(scopeGeneration, accountKey)) {
      return { outcome: 'unauthorized' }
    }

    const current = $state.get()

    if (result.outcome === 'ok') {
      const nextEntries = new Map(current.entries)
      const timestamp = now()

      for (const room of result.rooms) {
        const key = makeChatMemoryCacheKey(accountKey, room.roomId)
        const existing = nextEntries.get(key)

        const base = existing ?? makeEmptyEntry(accountKey, room.roomId)

        nextEntries.set(key, reconcileRoom(base, { outcome: 'ok', room }, requestSeq, timestamp))
      }

      const nextRevision =
        current.listRevision === null ? result.revision : Math.max(current.listRevision, result.revision)

      $state.set({
        ...current,
        listRevision: nextRevision,
        loadingList: false,
        hasLoadedList: true,
        lastListError: null,
        entries: nextEntries
      })

      return result
    }

    const entries = new Map(current.entries)
    const timestamp = now()

    for (const [key, entry] of entries) {
      entries.set(key, reconcileRoom(entry, result, requestSeq, timestamp))
    }

    $state.set({
      ...current,
      entries,
      loadingList: false,
      lastListError: toStoreErrorFromCommon(result)
    })

    return result
  }

  async function readSingleRoom(roomId: string, identity: ChatMemoryBridgeIdentity): Promise<ChatMemoryRoomReadResult> {
    const bridge = resolveBridge()

    if (!bridge) {
      return { outcome: 'unknown', reason: 'unavailable' }
    }

    try {
      const result = await bridge.readRoom(roomId, identity)

      return 'room' in result && result.room && result.room.roomId !== roomId
        ? { outcome: 'unknown', reason: 'malformed' }
        : result
    } catch {
      return { outcome: 'unknown', reason: 'network' }
    }
  }

  async function refreshRoom(roomId: string): Promise<ChatMemoryRoomReadResult> {
    if (!isValidChatMemoryRoomId(roomId)) {
      return { outcome: 'invalid' }
    }

    const initial = $state.get()
    const identity = currentIdentity(initial)

    if (!identity || !initial.accountKey) {
      return { outcome: 'unauthorized' }
    }

    const { scopeGeneration, accountKey } = initial
    const requestSeq = nextSeq()
    const result = await readSingleRoom(roomId, identity)

    if (!isCurrentScope(scopeGeneration, accountKey)) {
      return { outcome: 'unauthorized' }
    }

    updateEntry(accountKey, roomId, entry => reconcileRoom(entry, result, requestSeq, now()))

    return result
  }

  async function setExcluded(
    roomId: string,
    excluded: boolean,
    setOptions: SetExcludedOptions = {}
  ): Promise<ChatMemoryToggleResult> {
    if (!isValidChatMemoryRoomId(roomId)) {
      return { outcome: 'invalid' }
    }

    const initial = $state.get()
    const identity = currentIdentity(initial)

    if (!identity || !initial.accountKey) {
      return { outcome: 'unauthorized' }
    }

    const bridge = resolveBridge()

    const { scopeGeneration, accountKey } = initial
    const key = makeChatMemoryCacheKey(accountKey, roomId)
    const existing = initial.entries.get(key)

    if (existing?.inFlightToggle) {
      return { outcome: 'in_flight', requestId: existing.inFlightToggle.requestId }
    }

    const reusableRetry =
      existing?.pendingRetry && existing.pendingRetry.targetExcluded === excluded ? existing.pendingRetry : null

    const requestId = setOptions.requestId ?? reusableRetry?.requestId ?? generateRequestId()

    if (!isValidChatMemoryRequestId(requestId)) {
      return { outcome: 'invalid' }
    }

    const expectedGeneration =
      setOptions.expectedGeneration ?? reusableRetry?.expectedGeneration ?? existing?.room?.generation ?? 0

    if (!Number.isSafeInteger(expectedGeneration) || expectedGeneration < 0) {
      return { outcome: 'invalid' }
    }

    const requestSeq = nextSeq()
    const startedAtMs = now()

    updateEntry(accountKey, roomId, entry => ({
      ...entry,
      appliedSeq: requestSeq,
      inFlightToggle: {
        targetExcluded: excluded,
        requestId,
        expectedGeneration,
        startedAtMs
      },
      lastError: null,
      lastConflictRoom: null
    }))

    const payload: ChatMemoryPutRequest = {
      v: CHAT_MEMORY_VERSION,
      roomId,
      excluded,
      expectedGeneration,
      requestId
    }

    let result: ChatMemoryPutResult

    try {
      result = bridge ? await bridge.set(payload, identity) : { outcome: 'unknown', reason: 'unavailable' }

      if ('room' in result && result.room && result.room.roomId !== roomId) {
        result = { outcome: 'unknown', reason: 'malformed' }
      }
    } catch {
      result = { outcome: 'unknown', reason: 'network' }
    }

    if (!isCurrentScope(scopeGeneration, accountKey)) {
      return { outcome: 'unauthorized' }
    }

    const timestamp = now()

    // A mutation result supplies display state and the intended generation only.
    // Even an idempotent replay can never authorize a send.
    updateEntry(accountKey, roomId, entry => {
      const settled = { ...entry, inFlightToggle: null, pendingRetry: null }

      if (result.outcome === 'generation_conflict') {
        return {
          ...reconcileRoom(settled, { outcome: 'ok', room: result.room }, requestSeq, timestamp),
          lastConflictRoom: result.room,
          lastError: { code: 'generation_conflict' }
        }
      }

      if (result.outcome === 'enforcement_unavailable') {
        return {
          ...settled,
          statusUnknown: false,
          refusal: 'refused',
          lastError: { code: 'enforcement_unavailable', ...(result.message ? { message: result.message } : {}) },
          lastUpdatedAtMs: timestamp
        }
      }

      if (result.outcome === 'unknown') {
        // A read dispatched during the PUT cannot prove whether the write committed.
        return {
          ...settled,
          appliedSeq: nextSeq(),
          statusUnknown: true,
          refusal: null,
          pendingRetry: { targetExcluded: excluded, requestId, expectedGeneration },
          lastError: toStoreErrorFromCommon(result),
          lastUpdatedAtMs: timestamp
        }
      }

      return reconcileRoom(settled, result, requestSeq, timestamp)
    })

    if (result.outcome === 'ok') {
      return { ...result, requestId, producedGeneration: result.room.generation }
    }

    if (result.outcome === 'generation_conflict' || result.outcome === 'ineligible' ||
        result.outcome === 'enforcement_unavailable') {
      return { ...result, requestId }
    }

    if (result.outcome === 'unknown') {
      return { ...result, requestId, expectedGeneration }
    }

    if (result.outcome === 'not_owner_room') {
      return {
        outcome: 'not_owner_room',
        ...(result.message ? { message: result.message } : {}),
        requestId
      }
    }

    return result
  }

  function turnOn(roomId: string, setOptions?: SetExcludedOptions): Promise<ChatMemoryToggleResult> {
    return setExcluded(roomId, true, setOptions)
  }

  function turnOff(roomId: string, setOptions?: SetExcludedOptions): Promise<ChatMemoryToggleResult> {
    return setExcluded(roomId, false, setOptions)
  }

  async function retryToggle(roomId: string): Promise<ChatMemoryToggleResult | null> {
    if (!isValidChatMemoryRoomId(roomId)) {
      return null
    }

    const state = $state.get()

    if (!state.accountKey) {
      return null
    }

    const entry = state.entries.get(makeChatMemoryCacheKey(state.accountKey, roomId))

    if (!entry?.pendingRetry) {
      return null
    }

    const { targetExcluded, requestId, expectedGeneration } = entry.pendingRetry

    return setExcluded(roomId, targetExcluded, { requestId, expectedGeneration })
  }

  async function authorizeProtectedSend(
    input: AuthorizeProtectedSendInput
  ): Promise<AuthorizeProtectedSendDecision> {
    const { roomId, queuedBehindTurnOn = false } = input

    if (!isValidChatMemoryRoomId(roomId)) {
      return {
        decision: 'hold',
        reason: 'invalid_room',
        roomId,
        intendedGeneration: null,
        freshRoom: null
      }
    }

    const initial = $state.get()
    const identity = currentIdentity(initial)

    if (!identity || !initial.accountKey) {
      return {
        decision: 'hold',
        reason: 'unauthorized',
        roomId,
        intendedGeneration: null,
        freshRoom: null
      }
    }

    const { scopeGeneration, accountKey } = initial
    const key = makeChatMemoryCacheKey(accountKey, roomId)
    const cached = initial.entries.get(key)

    // §9.2: While a toggle is in flight on this device, the composer is held.
    if (cached?.inFlightToggle) {
      return {
        decision: 'hold',
        reason: 'toggle_in_flight',
        roomId,
        intendedGeneration: input.intendedGeneration ?? null,
        freshRoom: null
      }
    }

    let intendedGeneration: number | undefined = input.intendedGeneration

    if (intendedGeneration === undefined && !queuedBehindTurnOn && cached?.room && shouldShowMemoryPausedBadge(cached.room)) {
      intendedGeneration = cached.room.generation
    }

    if (
      intendedGeneration === undefined ||
      !Number.isSafeInteger(intendedGeneration) ||
      intendedGeneration < 1
    ) {
      return {
        decision: 'hold',
        reason: 'missing_intended_generation',
        roomId,
        intendedGeneration: null,
        freshRoom: null
      }
    }

    const requestSeq = nextSeq()

    updateEntry(accountKey, roomId, entry => ({
      ...entry,
      pendingSendChecks: entry.pendingSendChecks + 1
    }))

    // Always use a dedicated, uncached single-room GET (T6.5, T6.13).
    const result = await readSingleRoom(roomId, identity)

    const hold = (reason: ProtectedSendHoldReason): AuthorizeProtectedSendDecision => ({
      decision: 'hold',
      reason,
      roomId,
      intendedGeneration,
      freshRoom: null
    })

    if (!isCurrentScope(scopeGeneration, accountKey)) {
      return hold('account_changed')
    }

    // Publish the result and settle this check atomically. Another concurrent
    // send must keep the composer held until its own request finishes.
    updateEntry(accountKey, roomId, entry => ({
      ...reconcileRoom(entry, result, requestSeq, now()),
      pendingSendChecks: entry.pendingSendChecks - 1
    }))

    if (!isCurrentScope(scopeGeneration, accountKey)) {
      return hold('account_changed')
    }

    const current = $state.get().entries.get(key)

    if (current?.inFlightToggle) {
      return hold('toggle_in_flight')
    }

    if (result.outcome === 'ineligible') {
      return {
        decision: 'hold',
        reason: 'ineligible',
        roomId,
        intendedGeneration,
        freshRoom: result.room ?? null,
        ineligibleReason: result.reason
      }
    }

    if (result.outcome !== 'ok') {
      return hold(result.outcome === 'invalid' ? 'invalid_room' : result.outcome)
    }

    // A newer observation or an intervening toggle can veto this GET, never
    // authorize it. In particular, a delayed positive GET may already be stale.
    if (current?.appliedSeq !== requestSeq || current.room !== result.room) {
      if (!current?.room || current.statusUnknown || current.refusal) {
        return hold('unknown')
      }

      return hold(classifyHoldReason(roomId, intendedGeneration, current.room).reason)
    }

    const freshRoom = result.room

    // Evaluate all 6 §9.2 invariants strictly against the fresh single-room GET snapshot.
    const authorized =
      isCurrentScope(scopeGeneration, accountKey) &&
      isProtectedSendAuthorized({
        expectedRoomId: roomId,
        expectedGeneration: intendedGeneration,
        room: freshRoom
      })

    if (authorized) {
      return {
        decision: 'release',
        accountKey,
        roomId,
        generation: freshRoom.generation,
        room: freshRoom
      }
    }

    const classified = classifyHoldReason(roomId, intendedGeneration, freshRoom)

    return {
      decision: 'hold',
      reason: classified.reason,
      roomId,
      intendedGeneration,
      freshRoom,
      ...(classified.ineligibleReason ? { ineligibleReason: classified.ineligibleReason } : {})
    }
  }

  function clearRoomError(roomId: string): void {
    if (!isValidChatMemoryRoomId(roomId)) {
      return
    }

    const state = $state.get()

    if (!state.accountKey) {
      return
    }

    const key = makeChatMemoryCacheKey(state.accountKey, roomId)

    if (!state.entries.has(key)) {
      return
    }

    updateEntry(state.accountKey, roomId, entry => ({
      ...entry,
      lastError: null,
      lastConflictRoom: null
    }))
  }

  return {
    $state,
    getState: () => $state.get(),
    bindAccount,
    reset,
    getRoomView,
    needsProtectedSendGate,
    loadAll,
    refreshRoom,
    setExcluded,
    turnOn,
    turnOff,
    retryToggle,
    authorizeProtectedSend,
    clearRoomError
  }
}

/** React hook subscribing to the full per-chat memory store state. */
export function useChatMemoryStoreState(store: ChatMemoryStore): ChatMemoryStoreState {
  return useStore(store.$state)
}

/** React hook selecting a single room's derived display state, badge visibility, and composer hold status. */
export function useChatMemoryRoom(
  store: ChatMemoryStore,
  roomId: string | null | undefined
): ChatMemoryRoomView {
  const state = useStore(store.$state)

  return useMemo(() => selectChatMemoryRoom(state, roomId), [roomId, state])
}

/** React hook bundling room view + §9.2 send-authority gate callback for composer wiring (`C1b`). */
export function useChatMemoryProtectedSendGate(
  store: ChatMemoryStore,
  roomId: string | null | undefined
): {
  room: ChatMemoryRoomView
  needsGate: boolean
  isCurrent(): boolean
  authorize: (options?: {
    intendedGeneration?: number
    queuedBehindTurnOn?: boolean
  }) => Promise<AuthorizeProtectedSendDecision>
} {
  const state = useChatMemoryStoreState(store)
  const room = useMemo(() => selectChatMemoryRoom(state, roomId), [state, roomId])
  const needsGate = Boolean(roomId && doesRoomViewNeedProtectedSendGate(room))
  const displayedGeneration = room.showProtectedBadge ? room.room?.generation : undefined
  const { scopeGeneration } = state
  const binding = useMemo(() => ({ store, roomId, scopeGeneration }), [store, roomId, scopeGeneration])
  const active = useRef<typeof binding | null>(null)

  // A composer can change rooms or unmount while its GET is pending. Even a
  // switch away and back must invalidate the previous invocation.
  useLayoutEffect(() => {
    active.current = binding

    return () => { active.current = null }
  }, [binding])

  const authorize = useCallback(
    async (options?: { intendedGeneration?: number; queuedBehindTurnOn?: boolean }): Promise<AuthorizeProtectedSendDecision> => {
      const intendedGeneration = options?.intendedGeneration ??
        (options?.queuedBehindTurnOn ? undefined : displayedGeneration)

      const stale = (): AuthorizeProtectedSendDecision | null => {
        const accountChanged = binding.store.getState().scopeGeneration !== binding.scopeGeneration

        return !accountChanged && active.current === binding ? null : {
          decision: 'hold',
          reason: accountChanged ? 'account_changed' : 'invalid_room',
          roomId: binding.roomId ?? '',
          intendedGeneration: intendedGeneration ?? null,
          freshRoom: null
        }
      }

      const invalid = stale()

      if (invalid) {
        return invalid
      }

      const decision = await binding.store.authorizeProtectedSend({
        roomId: binding.roomId ?? '',
        intendedGeneration,
        queuedBehindTurnOn: options?.queuedBehindTurnOn
      })

      return stale() ?? decision
    },
    [binding, displayedGeneration]
  )

  const isCurrent = useCallback(() => active.current === binding &&
    store.getState().scopeGeneration === binding.scopeGeneration, [binding, store])

  return { room, needsGate, authorize, isCurrent }
}
