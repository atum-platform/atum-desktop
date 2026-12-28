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
} from '../../shared/matrix-chat-memory-helpers'

export type ChatMemoryStoreErrorCode = ChatMemoryErrorCode | 'network_unknown'
export interface ChatMemoryStoreError { code: ChatMemoryStoreErrorCode; ineligibleReason?: ChatMemoryIneligibleReason; message?: string }
export interface ChatMemoryInFlightToggle { readonly targetExcluded: boolean; readonly requestId: string; readonly expectedGeneration: number; readonly startedAtMs: number }
export interface ChatMemoryPendingToggleIntent { readonly targetExcluded: boolean; readonly requestId: string; readonly expectedGeneration: number }

export interface ChatMemoryRoomEntry {
  readonly cacheKey: string; readonly accountKey: string; readonly roomId: string
  readonly room: ChatMemoryRoom | null; readonly statusUnknown: boolean; readonly appliedSeq: number
  readonly inFlightToggle: ChatMemoryInFlightToggle | null; readonly pendingRetry: ChatMemoryPendingToggleIntent | null
  readonly pendingSendChecks: number; readonly refusal: 'ineligible' | 'refused' | null
  readonly lastError: ChatMemoryStoreError | null; readonly lastConflictRoom: ChatMemoryRoom | null; readonly lastUpdatedAtMs: number | null
}

export interface ChatMemoryRoomView {
  readonly accountKey: string; readonly roomId: string; readonly room: ChatMemoryRoom | null
  readonly displayState: ChatMemoryDisplayState; readonly showProtectedBadge: boolean; readonly composerHeld: boolean
  readonly statusUnknown: boolean; readonly inFlightToggle: ChatMemoryInFlightToggle | null
  readonly pendingRetry: ChatMemoryPendingToggleIntent | null; readonly authorizingSend: boolean
  readonly lastError: ChatMemoryStoreError | null; readonly lastConflictRoom: ChatMemoryRoom | null; readonly lastUpdatedAtMs: number | null
}

export interface ChatMemoryStoreState {
  readonly owner: string; readonly deviceId: string; readonly accountKey: string; readonly scopeGeneration: number
  readonly listRevision: number | null; readonly loadingList: boolean; readonly hasLoadedList: boolean
  readonly lastListError: ChatMemoryStoreError | null; readonly entries: ReadonlyMap<string, ChatMemoryRoomEntry>
}

export interface SetExcludedOptions { expectedGeneration?: number; requestId?: string }

export type ChatMemoryToggleResult =
  | { outcome: 'ok'; room: ChatMemoryRoom; requestId: string; producedGeneration: number }
  | { outcome: 'in_flight'; requestId: string }
  | { outcome: 'generation_conflict'; room: ChatMemoryRoom; requestId: string }
  | { outcome: 'enforcement_unavailable'; message?: string; requestId: string }
  | { outcome: 'ineligible'; reason: ChatMemoryIneligibleReason; room?: ChatMemoryRoom; requestId: string }
  | { outcome: 'invalid'; message?: string }
  | { outcome: 'unauthorized'; message?: string }
  | { outcome: 'not_owner_room'; message?: string; requestId: string }
  | { outcome: 'unknown'; reason: 'unavailable' | 'timeout' | 'network' | 'malformed' | 'server_error'; message?: string; requestId: string; expectedGeneration: number }

export interface AuthorizeProtectedSendInput { roomId: string; intendedGeneration?: number; queuedBehindTurnOn?: boolean }

export type ProtectedSendHoldReason =
  | 'invalid_room' | 'account_changed' | 'toggle_in_flight' | 'missing_intended_generation'
  | 'generation_changed_still_paused' | 'no_longer_paused' | 'resuming' | 'still_applying'
  | 'capability_lost' | 'ineligible' | 'unauthorized' | 'not_owner_room' | 'unknown'

export type AuthorizeProtectedSendDecision =
  | { readonly decision: 'release'; readonly accountKey: string; readonly roomId: string; readonly generation: number; readonly room: ChatMemoryRoom }
  | { readonly decision: 'hold'; readonly reason: ProtectedSendHoldReason; readonly roomId: string; readonly intendedGeneration: number | null; readonly freshRoom: ChatMemoryRoom | null; readonly ineligibleReason?: ChatMemoryIneligibleReason }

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
  authorizeProtectedSend(input: AuthorizeProtectedSendInput): Promise<AuthorizeProtectedSendDecision>
  clearRoomError(roomId: string): void
}

export interface CreateChatMemoryStoreOptions {
  getBridge?: () => MatrixChatMemoryBridge | undefined
  generateRequestId?: () => string
  now?: () => number
}

export const makeChatMemoryAccountKey = (id: ChatMemoryBridgeIdentity | null | undefined) =>
  id?.userId && id.deviceId ? `${id.userId}\0${id.deviceId}` : ''

export const makeChatMemoryCacheKey = (accountKey: string, roomId: string) => `${accountKey}\0${roomId}`

function defaultBridge(): MatrixChatMemoryBridge | undefined {
  try { return typeof window === 'undefined' ? undefined : window.atumMatrix?.chatMemory } catch { return undefined }
}

function defaultGenerateRequestId(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') { return globalThis.crypto.randomUUID().toLowerCase() }
  const b = new Uint8Array(16)
  globalThis.crypto.getRandomValues(b)
  b[6] = (b[6]! & 0x0f) | 0x40
  b[8] = (b[8]! & 0x3f) | 0x80
  const hex = Array.from(b, v => v.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

const makeEmptyState = (owner: string, deviceId: string, scopeGeneration: number): ChatMemoryStoreState => ({
  owner, deviceId, accountKey: owner && deviceId ? `${owner}\0${deviceId}` : '', scopeGeneration,
  listRevision: null, loadingList: false, hasLoadedList: false, lastListError: null, entries: new Map()
})

const makeEmptyEntry = (accountKey: string, roomId: string): ChatMemoryRoomEntry => ({
  cacheKey: makeChatMemoryCacheKey(accountKey, roomId), accountKey, roomId, room: null, statusUnknown: false,
  appliedSeq: 0, inFlightToggle: null, pendingRetry: null, pendingSendChecks: 0, refusal: null,
  lastError: null, lastConflictRoom: null, lastUpdatedAtMs: null
})

export function projectChatMemoryRoomView(accountKey: string, roomId: string, entry: ChatMemoryRoomEntry | undefined): ChatMemoryRoomView {
  const room = entry?.room ?? null
  const inFlightToggle = entry?.inFlightToggle ?? null
  const statusUnknown = entry?.statusUnknown ?? false
  const authorizingSend = (entry?.pendingSendChecks ?? 0) > 0
  const displayState: ChatMemoryDisplayState = inFlightToggle
    ? (inFlightToggle.targetExcluded ? 'turning_on' : 'turning_off')
    : entry?.refusal ? entry.refusal : (statusUnknown || !room) ? 'unknown' : deriveChatMemoryDisplayState(room)
  const showProtectedBadge = displayState === 'on' && room !== null && shouldShowMemoryPausedBadge(room)
  return {
    accountKey, roomId, room, displayState, showProtectedBadge,
    composerHeld: inFlightToggle !== null || authorizingSend, statusUnknown, inFlightToggle,
    pendingRetry: entry?.pendingRetry ?? null, authorizingSend,
    lastError: entry?.lastError ?? null, lastConflictRoom: entry?.lastConflictRoom ?? null, lastUpdatedAtMs: entry?.lastUpdatedAtMs ?? null
  }
}

export const doesRoomViewNeedProtectedSendGate = (view: ChatMemoryRoomView, queuedBehindTurnOn = false): boolean =>
  queuedBehindTurnOn || view.showProtectedBadge || view.inFlightToggle !== null || view.authorizingSend ||
  view.room?.state === 'excluded' || view.pendingRetry?.targetExcluded === true

export function selectChatMemoryRoom(state: ChatMemoryStoreState, roomId: string | null | undefined): ChatMemoryRoomView {
  if (!roomId || !isValidChatMemoryRoomId(roomId) || !state.accountKey) { return projectChatMemoryRoomView(state.accountKey, roomId ?? '', undefined) }
  return projectChatMemoryRoomView(state.accountKey, roomId, state.entries.get(makeChatMemoryCacheKey(state.accountKey, roomId)))
}

function shouldAdoptSnapshot(existing: ChatMemoryRoomEntry | undefined, incoming: ChatMemoryRoom, requestSeq: number): boolean {
  if (!existing?.room) { return true }
  if (incoming.generation !== existing.room.generation) { return incoming.generation > existing.room.generation }
  return requestSeq >= existing.appliedSeq
}

function toStoreErrorFromCommon(failure:
  | { outcome: 'invalid' | 'unauthorized' | 'not_owner_room'; message?: string }
  | { outcome: 'unknown'; reason: 'unavailable' | 'timeout' | 'network' | 'malformed' | 'server_error'; message?: string }
): ChatMemoryStoreError {
  return {
    code: failure.outcome === 'unknown' ? (failure.reason === 'unavailable' ? 'unavailable' : 'network_unknown') : failure.outcome,
    ...(failure.message ? { message: failure.message } : {})
  }
}

function reconcileRoom(entry: ChatMemoryRoomEntry, result: ChatMemoryRoomReadResult, requestSeq: number, timestamp: number): ChatMemoryRoomEntry {
  const room = 'room' in result ? result.room : undefined
  if (room && !shouldAdoptSnapshot(entry, room, requestSeq)) { return entry }
  if (requestSeq < entry.appliedSeq && (!room || entry.statusUnknown || entry.refusal)) { return room ? { ...entry, room } : entry }
  return {
    ...entry, ...(room ? { room } : {}),
    statusUnknown: result.outcome !== 'ok' && result.outcome !== 'ineligible',
    refusal: result.outcome === 'ineligible' ? 'ineligible' : null,
    appliedSeq: Math.max(entry.appliedSeq, requestSeq),
    lastError: result.outcome === 'ok' ? null : result.outcome === 'ineligible'
      ? { code: 'ineligible', ineligibleReason: result.reason }
      : toStoreErrorFromCommon(result),
    lastUpdatedAtMs: timestamp,
    ...(room && entry.pendingRetry && room.generation > entry.pendingRetry.expectedGeneration ? { pendingRetry: null } : {})
  }
}

function classifyHoldReason(expectedRoomId: string, intendedGeneration: number, room: ChatMemoryRoom): { reason: ProtectedSendHoldReason; ineligibleReason?: ChatMemoryIneligibleReason } {
  if (room.roomId !== expectedRoomId) { return { reason: 'invalid_room' } }
  if (!room.eligible) { return { reason: 'ineligible', ...(room.ineligibleReason ? { ineligibleReason: room.ineligibleReason } : {}) } }
  if (room.state === 'resuming') { return { reason: 'resuming' } }
  if (room.state === 'included') { return { reason: 'no_longer_paused' } }
  if (!room.capability.enforced) { return { reason: 'capability_lost' } }
  if (room.enforcement === 'applying') { return { reason: 'still_applying' } }
  if (room.generation !== intendedGeneration) { return { reason: 'generation_changed_still_paused' } }
  return { reason: 'unknown' }
}

export function createChatMemoryStore(options: CreateChatMemoryStoreOptions = {}): ChatMemoryStore {
  const resolveBridge = options.getBridge ?? defaultBridge
  const generateRequestId = options.generateRequestId ?? defaultGenerateRequestId
  const now = options.now ?? (() => Date.now())
  let scopeCounter = 0, seqCounter = 0
  const $state = atom<ChatMemoryStoreState>(makeEmptyState('', '', scopeCounter))
  const nextSeq = () => ++seqCounter
  const currentIdentity = (s: ChatMemoryStoreState): ChatMemoryBridgeIdentity | undefined =>
    s.owner && s.deviceId ? { userId: s.owner, deviceId: s.deviceId } : undefined
  const isCurrentScope = (gen: number, key: string) => {
    const s = $state.get(); return s.scopeGeneration === gen && s.accountKey === key && key.length > 0
  }

  function updateEntry(accountKey: string, roomId: string, updater: (existing: ChatMemoryRoomEntry) => ChatMemoryRoomEntry) {
    const s = $state.get()
    if (s.accountKey !== accountKey) { return }
    const key = makeChatMemoryCacheKey(accountKey, roomId)
    const next = new Map(s.entries)
    next.set(key, updater(s.entries.get(key) ?? makeEmptyEntry(accountKey, roomId)))
    $state.set({ ...s, entries: next })
  }

  const resetInternal = (owner: string, deviceId: string) => { $state.set(makeEmptyState(owner, deviceId, ++scopeCounter)); return scopeCounter }

  function bindAccount(identity: ChatMemoryBridgeIdentity | null | undefined): number {
    const owner = identity?.userId?.trim() ?? '', device = identity?.deviceId?.trim() ?? ''
    const curr = $state.get()
    return curr.owner === owner && curr.deviceId === device ? curr.scopeGeneration : resetInternal(owner, device)
  }

  const getRoomView = (roomId: string | null | undefined) => selectChatMemoryRoom($state.get(), roomId)
  const needsProtectedSendGate = (roomId: string | null | undefined, queuedBehindTurnOn = false) =>
    doesRoomViewNeedProtectedSendGate(getRoomView(roomId), queuedBehindTurnOn)

  async function loadAll(): Promise<ChatMemoryListResult> {
    const initial = $state.get(), identity = currentIdentity(initial)
    if (!identity || !initial.accountKey) { return { outcome: 'unauthorized' } }
    const bridge = resolveBridge(), { scopeGeneration, accountKey } = initial, requestSeq = nextSeq()
    $state.set({ ...initial, loadingList: true, lastListError: null })
    let result: ChatMemoryListResult
    try { result = bridge ? await bridge.list(identity) : { outcome: 'unknown', reason: 'unavailable' } }
    catch { result = { outcome: 'unknown', reason: 'network' } }
    if (!isCurrentScope(scopeGeneration, accountKey)) { return { outcome: 'unauthorized' } }
    const current = $state.get(), ts = now(), nextEntries = new Map(current.entries)
    if (result.outcome === 'ok') {
      for (const room of result.rooms) {
        const key = makeChatMemoryCacheKey(accountKey, room.roomId)
        nextEntries.set(key, reconcileRoom(nextEntries.get(key) ?? makeEmptyEntry(accountKey, room.roomId), { outcome: 'ok', room }, requestSeq, ts))
      }
      $state.set({
        ...current, listRevision: current.listRevision === null ? result.revision : Math.max(current.listRevision, result.revision),
        loadingList: false, hasLoadedList: true, lastListError: null, entries: nextEntries
      })
      return result
    }
    for (const [key, entry] of nextEntries) { nextEntries.set(key, reconcileRoom(entry, result, requestSeq, ts)) }
    $state.set({ ...current, entries: nextEntries, loadingList: false, lastListError: toStoreErrorFromCommon(result) })
    return result
  }

  async function readSingleRoom(roomId: string, identity: ChatMemoryBridgeIdentity): Promise<ChatMemoryRoomReadResult> {
    const bridge = resolveBridge()
    if (!bridge) { return { outcome: 'unknown', reason: 'unavailable' } }
    try {
      const r = await bridge.readRoom(roomId, identity)
      return 'room' in r && r.room && r.room.roomId !== roomId ? { outcome: 'unknown', reason: 'malformed' } : r
    } catch { return { outcome: 'unknown', reason: 'network' } }
  }

  async function refreshRoom(roomId: string): Promise<ChatMemoryRoomReadResult> {
    if (!isValidChatMemoryRoomId(roomId)) { return { outcome: 'invalid' } }
    const initial = $state.get(), identity = currentIdentity(initial)
    if (!identity || !initial.accountKey) { return { outcome: 'unauthorized' } }
    const { scopeGeneration, accountKey } = initial, requestSeq = nextSeq()
    const result = await readSingleRoom(roomId, identity)
    if (!isCurrentScope(scopeGeneration, accountKey)) { return { outcome: 'unauthorized' } }
    updateEntry(accountKey, roomId, entry => reconcileRoom(entry, result, requestSeq, now()))
    return result
  }

  async function setExcluded(roomId: string, excluded: boolean, setOptions: SetExcludedOptions = {}): Promise<ChatMemoryToggleResult> {
    if (!isValidChatMemoryRoomId(roomId)) { return { outcome: 'invalid' } }
    const initial = $state.get(), identity = currentIdentity(initial)
    if (!identity || !initial.accountKey) { return { outcome: 'unauthorized' } }
    const bridge = resolveBridge(), { scopeGeneration, accountKey } = initial
    const existing = initial.entries.get(makeChatMemoryCacheKey(accountKey, roomId))
    if (existing?.inFlightToggle) { return { outcome: 'in_flight', requestId: existing.inFlightToggle.requestId } }
    const retry = existing?.pendingRetry?.targetExcluded === excluded ? existing.pendingRetry : null
    const requestId = setOptions.requestId ?? retry?.requestId ?? generateRequestId()
    const expectedGeneration = setOptions.expectedGeneration ?? retry?.expectedGeneration ?? existing?.room?.generation ?? 0
    if (!isValidChatMemoryRequestId(requestId) || !Number.isSafeInteger(expectedGeneration) || expectedGeneration < 0) { return { outcome: 'invalid' } }

    const requestSeq = nextSeq(), startedAtMs = now()
    updateEntry(accountKey, roomId, e => ({
      ...e, appliedSeq: requestSeq, inFlightToggle: { targetExcluded: excluded, requestId, expectedGeneration, startedAtMs }, lastError: null, lastConflictRoom: null
    }))

    const payload: ChatMemoryPutRequest = { v: CHAT_MEMORY_VERSION, roomId, excluded, expectedGeneration, requestId }
    let result: ChatMemoryPutResult
    try {
      result = bridge ? await bridge.set(payload, identity) : { outcome: 'unknown', reason: 'unavailable' }
      if ('room' in result && result.room && result.room.roomId !== roomId) { result = { outcome: 'unknown', reason: 'malformed' } }
    } catch { result = { outcome: 'unknown', reason: 'network' } }
    if (!isCurrentScope(scopeGeneration, accountKey)) { return { outcome: 'unauthorized' } }

    const ts = now()
    updateEntry(accountKey, roomId, entry => {
      const settled = { ...entry, inFlightToggle: null, pendingRetry: null }
      if (result.outcome === 'generation_conflict') {
        return { ...reconcileRoom(settled, { outcome: 'ok', room: result.room }, requestSeq, ts), lastConflictRoom: result.room, lastError: { code: 'generation_conflict' } }
      }
      if (result.outcome === 'enforcement_unavailable') {
        return { ...settled, statusUnknown: false, refusal: 'refused', lastError: { code: 'enforcement_unavailable', ...(result.message ? { message: result.message } : {}) }, lastUpdatedAtMs: ts }
      }
      if (result.outcome === 'unknown') {
        return { ...settled, appliedSeq: nextSeq(), statusUnknown: true, refusal: null, pendingRetry: { targetExcluded: excluded, requestId, expectedGeneration }, lastError: toStoreErrorFromCommon(result), lastUpdatedAtMs: ts }
      }
      return reconcileRoom(settled, result, requestSeq, ts)
    })

    if (result.outcome === 'ok') { return { ...result, requestId, producedGeneration: result.room.generation } }
    if (result.outcome === 'generation_conflict' || result.outcome === 'ineligible' || result.outcome === 'enforcement_unavailable') { return { ...result, requestId } }
    if (result.outcome === 'unknown') { return { ...result, requestId, expectedGeneration } }
    if (result.outcome === 'not_owner_room') { return { outcome: 'not_owner_room', ...(result.message ? { message: result.message } : {}), requestId } }
    return result
  }

  async function retryToggle(roomId: string): Promise<ChatMemoryToggleResult | null> {
    const s = $state.get()
    if (!isValidChatMemoryRoomId(roomId) || !s.accountKey) { return null }
    const p = s.entries.get(makeChatMemoryCacheKey(s.accountKey, roomId))?.pendingRetry
    return p ? setExcluded(roomId, p.targetExcluded, { requestId: p.requestId, expectedGeneration: p.expectedGeneration }) : null
  }

  async function authorizeProtectedSend(input: AuthorizeProtectedSendInput): Promise<AuthorizeProtectedSendDecision> {
    const { roomId, queuedBehindTurnOn = false } = input
    const hold = (reason: ProtectedSendHoldReason, intendedGeneration: number | null = null, freshRoom: ChatMemoryRoom | null = null, ineligibleReason?: ChatMemoryIneligibleReason): AuthorizeProtectedSendDecision => ({
      decision: 'hold', reason, roomId, intendedGeneration, freshRoom, ...(ineligibleReason ? { ineligibleReason } : {})
    })
    if (!isValidChatMemoryRoomId(roomId)) { return hold('invalid_room') }
    const initial = $state.get(), identity = currentIdentity(initial)
    if (!identity || !initial.accountKey) { return hold('unauthorized') }
    const { scopeGeneration, accountKey } = initial, key = makeChatMemoryCacheKey(accountKey, roomId)
    const cached = initial.entries.get(key)
    if (cached?.inFlightToggle) { return hold('toggle_in_flight', input.intendedGeneration ?? null) }
    let intended = input.intendedGeneration
    if (intended === undefined && !queuedBehindTurnOn && cached?.room && shouldShowMemoryPausedBadge(cached.room)) { intended = cached.room.generation }
    if (intended === undefined || !Number.isSafeInteger(intended) || intended < 1) { return hold('missing_intended_generation') }

    const requestSeq = nextSeq()
    updateEntry(accountKey, roomId, e => ({ ...e, pendingSendChecks: e.pendingSendChecks + 1 }))
    const result = await readSingleRoom(roomId, identity)
    if (!isCurrentScope(scopeGeneration, accountKey)) { return hold('account_changed', intended) }
    updateEntry(accountKey, roomId, e => ({ ...reconcileRoom(e, result, requestSeq, now()), pendingSendChecks: e.pendingSendChecks - 1 }))
    if (!isCurrentScope(scopeGeneration, accountKey)) { return hold('account_changed', intended) }

    const current = $state.get().entries.get(key)
    if (current?.inFlightToggle) { return hold('toggle_in_flight', intended) }
    if (result.outcome === 'ineligible') { return hold('ineligible', intended, result.room ?? null, result.reason) }
    if (result.outcome !== 'ok') { return hold(result.outcome === 'invalid' ? 'invalid_room' : result.outcome, intended) }
    if (current?.appliedSeq !== requestSeq || current.room !== result.room) {
      if (!current?.room || current.statusUnknown || current.refusal) { return hold('unknown', intended) }
      return hold(classifyHoldReason(roomId, intended, current.room).reason, intended)
    }

    if (isCurrentScope(scopeGeneration, accountKey) && isProtectedSendAuthorized({ expectedRoomId: roomId, expectedGeneration: intended, room: result.room })) {
      return { decision: 'release', accountKey, roomId, generation: result.room.generation, room: result.room }
    }
    const c = classifyHoldReason(roomId, intended, result.room)
    return hold(c.reason, intended, result.room, c.ineligibleReason)
  }

  function clearRoomError(roomId: string) {
    const s = $state.get()
    if (!isValidChatMemoryRoomId(roomId) || !s.accountKey || !s.entries.has(makeChatMemoryCacheKey(s.accountKey, roomId))) { return }
    updateEntry(s.accountKey, roomId, e => ({ ...e, lastError: null, lastConflictRoom: null }))
  }

  return {
    $state, getState: () => $state.get(), bindAccount, reset: () => resetInternal('', ''),
    getRoomView, needsProtectedSendGate, loadAll, refreshRoom, setExcluded,
    turnOn: (roomId, opts) => setExcluded(roomId, true, opts),
    turnOff: (roomId, opts) => setExcluded(roomId, false, opts),
    retryToggle, authorizeProtectedSend, clearRoomError
  }
}

export const useChatMemoryStoreState = (store: ChatMemoryStore) => useStore(store.$state)

export function useChatMemoryRoom(store: ChatMemoryStore, roomId: string | null | undefined): ChatMemoryRoomView {
  const state = useStore(store.$state)
  return useMemo(() => selectChatMemoryRoom(state, roomId), [roomId, state])
}

export function useChatMemoryProtectedSendGate(store: ChatMemoryStore, roomId: string | null | undefined) {
  const state = useChatMemoryStoreState(store)
  const room = useMemo(() => selectChatMemoryRoom(state, roomId), [state, roomId])
  const needsGate = Boolean(roomId && doesRoomViewNeedProtectedSendGate(room))
  const displayedGeneration = room.showProtectedBadge ? room.room?.generation : undefined
  const { scopeGeneration } = state
  const binding = useMemo(() => ({ store, roomId, scopeGeneration }), [store, roomId, scopeGeneration])
  const active = useRef<typeof binding | null>(null)
  useLayoutEffect(() => { active.current = binding; return () => { active.current = null } }, [binding])

  const authorize = useCallback(async (opts?: { intendedGeneration?: number; queuedBehindTurnOn?: boolean }): Promise<AuthorizeProtectedSendDecision> => {
    const intendedGeneration = opts?.intendedGeneration ?? (opts?.queuedBehindTurnOn ? undefined : displayedGeneration)
    const stale = (): AuthorizeProtectedSendDecision | null => {
      const accountChanged = binding.store.getState().scopeGeneration !== binding.scopeGeneration
      return !accountChanged && active.current === binding ? null
        : { decision: 'hold', reason: accountChanged ? 'account_changed' : 'invalid_room', roomId: binding.roomId ?? '', intendedGeneration: intendedGeneration ?? null, freshRoom: null }
    }
    const invalid = stale()
    if (invalid) { return invalid }
    const decision = await binding.store.authorizeProtectedSend({ roomId: binding.roomId ?? '', intendedGeneration, queuedBehindTurnOn: opts?.queuedBehindTurnOn })
    return stale() ?? decision
  }, [binding, displayedGeneration])

  const isCurrent = useCallback(() => active.current === binding && store.getState().scopeGeneration === binding.scopeGeneration, [binding, store])
  return { room, needsGate, authorize, isCurrent }
}
