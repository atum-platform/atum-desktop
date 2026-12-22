import { map } from 'nanostores'

import type { MatrixRoom } from '../../../shared/matrix'
import type {
  MATRIX_COMPANY_PRIVATE_COS_INTEGRATION_PROFILE,
  MATRIX_COMPANY_PRIVATE_COS_LOCALE_PROFILE,
  MatrixCompanyPrivateCosCapabilityV12,
  MatrixCompanyPrivateCosCapabilityV13,
  MatrixCompanyPrivateCosEnsureLocale,
  MatrixCompanyPrivateCosOwnerReceipt,
  MatrixCompanyPrivateCosPair,
  MatrixCompanyPrivateCosStopReceipt,
  MatrixCompanyPrivateCosView
} from '../../../shared/matrix-company-private-cos'
import {
  isCompanyPrivateCosRoom,
  MATRIX_COMPANY_PRIVATE_COS_ROOM_TYPE,
  matrixCompanyPrivateCosPowerPolicy,
  matrixCompanyPrivateCosSupportsV12,
  matrixCompanyPrivateCosSupportsV13,
  matrixCompanyPrivateCosViewSupportsV11
} from '../../../shared/matrix-company-private-cos'
import type { CompanyPrivateCosDesktopAdapter } from '../company-desktop-adapter'

import { teamSpaceKey } from './keys'

export type CompanyPrivateCosAvailability = 'preparing' | 'ready' | 'paused' | 'unavailable'
export type CompanyPrivateCosDiscovery = 'checking' | 'not_available'
export type CompanyPrivateCosRowStatus = 'setting_up' | 'ready' | 'paused' | 'not_available'

export interface CompanyPrivateCosState {
  served: true
  profile:
    | typeof MATRIX_COMPANY_PRIVATE_COS_INTEGRATION_PROFILE
    | typeof MATRIX_COMPANY_PRIVATE_COS_LOCALE_PROFILE
  capability: MatrixCompanyPrivateCosCapabilityV12 | MatrixCompanyPrivateCosCapabilityV13
  availability: CompanyPrivateCosAvailability
  view: MatrixCompanyPrivateCosView
  loading: boolean
  ensureRequestId?: string
  ensureRequestInput?: string
}

export const $companyPrivateCos = map<Record<string, CompanyPrivateCosState>>({})
export const $companyPrivateCosDiscovery = map<Record<string, CompanyPrivateCosDiscovery>>({})
export const COMPANY_PRIVATE_COS_RECHECK_MIN_MS = 15_000
export const COMPANY_PRIVATE_COS_RECHECK_MAX_MS = 300_000
export const COMPANY_PRIVATE_COS_ROOM_TYPE = MATRIX_COMPANY_PRIVATE_COS_ROOM_TYPE

let sequence = 0
const attempts = new Map<string, number>()
const ensuring = new Map<string, { attempt: number; promise: Promise<CompanyPrivateCosState> }>()
const rechecking = new Map<string, Promise<CompanyPrivateCosState | undefined>>()

const TERMINAL_CODES = new Set([
  'authentication', 'denied', 'missing', 'invalid', 'update_required', 'matrix_company_private_cos_pair_changed'
])
const PAUSED_CODES = new Set(['budget_exhausted', 'ai_disabled', 'stopped'])

const samePair = (left: MatrixCompanyPrivateCosPair, right: MatrixCompanyPrivateCosPair) =>
  left.companyPrincipal === right.companyPrincipal &&
  left.memberPrincipal === right.memberPrincipal &&
  left.membershipIncarnation === right.membershipIncarnation

const doomedBy = (accountKey: string, companyId?: string) => (key: string) =>
  companyId ? key === teamSpaceKey(accountKey, companyId) : key.startsWith(`${accountKey}\n`)

function dropServed(accountKey: string, companyId?: string): void {
  const doomed = doomedBy(accountKey, companyId)
  for (const m of [attempts, ensuring]) {
    for (const key of m.keys()) { if (doomed(key)) { m.delete(key) } }
  }
  $companyPrivateCos.set(Object.fromEntries(Object.entries($companyPrivateCos.get()).filter(([key]) => !doomed(key))))
}

export function clearCompanyPrivateCos(accountKey: string, companyId?: string): void {
  const doomed = doomedBy(accountKey, companyId)
  dropServed(accountKey, companyId)
  for (const key of rechecking.keys()) { if (doomed(key)) { rechecking.delete(key) } }
  $companyPrivateCosDiscovery.set(
    Object.fromEntries(Object.entries($companyPrivateCosDiscovery.get()).filter(([key]) => !doomed(key)))
  )
}

function keepView(key: string, view: MatrixCompanyPrivateCosView, patch: Partial<CompanyPrivateCosState> = {}) {
  const prior = $companyPrivateCos.get()[key]
  const capability = patch.capability ?? prior?.capability
  if (!capability) { throw new Error('matrix_company_private_cos_capability_missing') }
  if (prior && !samePair(prior.view.pair, view.pair)) {
    dropServed(key.split('\n')[0]!, view.pair.companyPrincipal)
    throw new Error('matrix_company_private_cos_pair_changed')
  }
  if (prior && matrixCompanyPrivateCosViewSupportsV11(prior.view) &&
      matrixCompanyPrivateCosViewSupportsV11(view) && prior.view.operationId !== view.operationId) {
    throw new Error('matrix_company_private_cos_operation_changed')
  }
  const kept = view.state === 'uncreated' && prior?.ensureRequestId
    ? { ensureRequestId: prior.ensureRequestId, ensureRequestInput: prior.ensureRequestInput }
    : {}
  const next: CompanyPrivateCosState = {
    served: true,
    profile: capability.profile,
    capability,
    availability: view.state === 'ready' ? 'ready' : 'preparing',
    view,
    loading: false,
    ...kept,
    ...patch
  }
  $companyPrivateCos.setKey(key, next)
  return next
}

export async function loadCompanyPrivateCos(
  adapter: CompanyPrivateCosDesktopAdapter | undefined,
  accountKey: string,
  companyId: string,
  capability?: unknown
): Promise<CompanyPrivateCosState | undefined> {
  const key = teamSpaceKey(accountKey, companyId)
  if (!adapter || !(matrixCompanyPrivateCosSupportsV12(capability) || matrixCompanyPrivateCosSupportsV13(capability))) {
    dropServed(accountKey, companyId)
    return undefined
  }
  const attempt = ++sequence
  attempts.set(key, attempt)
  const before = $companyPrivateCos.get()[key]
  try {
    const view = await adapter.readPrivateCos(companyId)
    if (attempts.get(key) !== attempt) { return $companyPrivateCos.get()[key] }
    return keepView(key, view, { capability })
  } catch (error) {
    if (attempts.get(key) !== attempt) { return $companyPrivateCos.get()[key] }
    const code = error instanceof Error ? error.message : 'unavailable'
    if (TERMINAL_CODES.has(code) || !before) {
      dropServed(accountKey, companyId)
      return undefined
    }
    const next: CompanyPrivateCosState = {
      ...before,
      loading: false,
      availability: PAUSED_CODES.has(code) ? 'paused' : 'unavailable'
    }
    $companyPrivateCos.setKey(key, next)
    return next
  }
}

export async function ensureCompanyPrivateCos(
  adapter: CompanyPrivateCosDesktopAdapter,
  accountKey: string,
  companyId: string,
  trigger: 'dm_open' | 'first_company_visit' = 'dm_open',
  locale?: MatrixCompanyPrivateCosEnsureLocale
): Promise<CompanyPrivateCosState> {
  const key = teamSpaceKey(accountKey, companyId)
  const before = $companyPrivateCos.get()[key]
  if (!before) { throw new Error('matrix_company_private_cos_not_served') }
  if (before.view.state === 'ready') { return before }
  const inFlight = ensuring.get(key)
  if (inFlight && attempts.get(key) === inFlight.attempt) { return inFlight.promise }

  const attempt = ++sequence
  attempts.set(key, attempt)
  const input = `${trigger}\u0000${locale ?? ''}`
  const requestId = before.ensureRequestId && (before.ensureRequestInput ?? input) === input
    ? before.ensureRequestId
    : globalThis.crypto.randomUUID()

  $companyPrivateCos.setKey(key, {
    ...before, loading: true, availability: 'preparing', ensureRequestId: requestId, ensureRequestInput: input
  })

  const promise = (async () => {
    try {
      const view = await adapter.ensurePrivateCos(companyId, {
        schemaVersion: 1, requestId, action: 'ensure', trigger, ...(locale ? { locale } : {})
      })
      if (attempts.get(key) !== attempt) { throw new Error('matrix_company_private_cos_stale') }
      return keepView(key, view)
    } catch (error) {
      if (attempts.get(key) !== attempt) { throw error }
      const code = error instanceof Error ? error.message : 'unavailable'
      if (TERMINAL_CODES.has(code)) { dropServed(accountKey, companyId); throw error }
      $companyPrivateCos.setKey(key, {
        ...before,
        loading: false,
        availability: PAUSED_CODES.has(code) ? 'paused' : 'unavailable',
        ensureRequestId: requestId,
        ensureRequestInput: input
      })
      throw error
    }
  })()

  ensuring.set(key, { attempt, promise })
  const settle = () => { if (ensuring.get(key)?.attempt === attempt) { ensuring.delete(key) } }
  promise.then(settle, settle)
  return promise
}

export async function admitCompanyPrivateCosVisit(
  adapter: CompanyPrivateCosDesktopAdapter | undefined,
  accountKey: string,
  companyId: string,
  capability?: unknown,
  locale?: MatrixCompanyPrivateCosEnsureLocale
): Promise<CompanyPrivateCosState | undefined> {
  const advertised = capability ?? (await adapter?.readPrivateCosCapability(companyId))
  const state = await loadCompanyPrivateCos(adapter, accountKey, companyId, advertised)
  return state?.view.state === 'uncreated' && adapter
    ? ensureCompanyPrivateCos(
        adapter, accountKey, companyId, 'first_company_visit',
        matrixCompanyPrivateCosSupportsV13(advertised) ? locale : undefined
      )
    : state
}

export function recheckCompanyPrivateCos(
  adapter: CompanyPrivateCosDesktopAdapter | undefined,
  accountKey: string,
  companyId: string,
  locale?: MatrixCompanyPrivateCosEnsureLocale,
  _options: { force?: boolean; now?: number } = {}
): Promise<CompanyPrivateCosState | undefined> {
  const key = teamSpaceKey(accountKey, companyId)
  const current = $companyPrivateCos.get()[key]
  const running = rechecking.get(key)
  if (running) { return running }
  const inFlight = ensuring.get(key)
  if (inFlight && attempts.get(key) === inFlight.attempt) { return Promise.resolve(current) }
  if (!adapter) {
    $companyPrivateCosDiscovery.setKey(key, 'not_available')
    return Promise.resolve(undefined)
  }
  if (!current) { $companyPrivateCosDiscovery.setKey(key, 'checking') }

  const settle = (state: CompanyPrivateCosState | undefined) => {
    if (rechecking.get(key) !== promise) { return state }
    rechecking.delete(key)
    if (state) {
      const { [key]: _served, ...rest } = $companyPrivateCosDiscovery.get()
      $companyPrivateCosDiscovery.set(rest)
    } else {
      $companyPrivateCosDiscovery.setKey(key, 'not_available')
    }
    return state
  }

  const promise: Promise<CompanyPrivateCosState | undefined> = admitCompanyPrivateCosVisit(
    adapter, accountKey, companyId, undefined, locale
  ).then(settle, () => settle($companyPrivateCos.get()[key]))
  rechecking.set(key, promise)
  return promise
}

export function companyPrivateCosRowStatus(
  state: CompanyPrivateCosState | undefined,
  discovery: CompanyPrivateCosDiscovery | undefined
): CompanyPrivateCosRowStatus {
  if (!state) { return discovery === 'not_available' ? 'not_available' : 'setting_up' }
  switch (state.availability) {
    case 'ready': return 'ready'
    case 'preparing': return 'setting_up'
    case 'paused': return 'paused'
    default: return 'not_available'
  }
}

export function companyPrivateCosBoundRoomId(state: CompanyPrivateCosState | undefined): string | undefined {
  return state && 'binding' in state.view ? state.view.binding.roomId : undefined
}

export function companyPrivateCosJoinedRoomMatches(
  state: CompanyPrivateCosState | undefined,
  room: MatrixRoom | undefined
): boolean {
  const view = state?.view
  if (!view || !('binding' in view) || !room || room.id !== view.binding.roomId ||
      room.membership !== 'join' || !isCompanyPrivateCosRoom(room)) {
    return false
  }
  const marker = room.companyPrivateCos
  const joined = room.participants?.filter(p => p.membership === 'join')
  return marker?.companyId === view.pair.companyPrincipal &&
    marker.membershipIncarnation === view.pair.membershipIncarnation &&
    marker.executorId === view.binding.executorId &&
    room.roomVersion === '11' &&
    !room.encrypted &&
    room.joinRule === 'invite' &&
    room.historyVisibility === 'joined' &&
    joined?.length === 2 &&
    joined.some(p => p.userId === view.binding.agentUserId) &&
    matrixCompanyPrivateCosPowerPolicy(room.powerLevels, joined.map(p => p.userId))
}

export function companyPrivateCosRoom(
  state: CompanyPrivateCosState | undefined,
  rooms: readonly MatrixRoom[]
): MatrixRoom | undefined {
  const view = state?.view
  if (!view || view.state !== 'ready' || state?.availability === 'unavailable') { return undefined }
  const room = rooms.find(candidate => candidate.id === view.binding.roomId)
  return companyPrivateCosJoinedRoomMatches(state, room) ? room : undefined
}

function ownerReceipt<T extends MatrixCompanyPrivateCosOwnerReceipt | MatrixCompanyPrivateCosStopReceipt>(
  state: CompanyPrivateCosState,
  receipt: T
): T {
  if (!samePair(state.view.pair, receipt.pair)) { throw new Error('matrix_company_private_cos_pair_mismatch') }
  return receipt
}

export async function readCompanyPrivateCosReceipt(
  adapter: CompanyPrivateCosDesktopAdapter,
  state: CompanyPrivateCosState,
  runId: string
): Promise<MatrixCompanyPrivateCosOwnerReceipt> {
  return ownerReceipt(state, await adapter.readPrivateCosReceipt(state.view.pair.companyPrincipal, runId))
}

export async function stopCompanyPrivateCos(
  adapter: CompanyPrivateCosDesktopAdapter,
  state: CompanyPrivateCosState,
  runId: string,
  requestId = globalThis.crypto.randomUUID()
): Promise<MatrixCompanyPrivateCosStopReceipt> {
  return ownerReceipt(state, await adapter.stopPrivateCos(state.view.pair.companyPrincipal, runId, {
    schemaVersion: 1, requestId
  }))
}
