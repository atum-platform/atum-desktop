import { useStore } from '@nanostores/react'
import { atom } from 'nanostores'
import { useCallback, useEffect, useMemo } from 'react'

import type { MatrixIdentity, MatrixSnapshot } from '../../shared/matrix'
import {
  isQueryEligibleAgentMxid,
  MATRIX_AGENT_ATTRIBUTION_BATCH_MAX,
  type MatrixAgentAttributionBridge,
  type MatrixAgentAttributionErrorCode,
  matrixAgentServerName,
  type MatrixVerifiedAgentAttribution
} from '../../shared/matrix-agent-attribution'

import { $matrixHandleDirectoryEnabled, $matrixHandles, matrixHandleAccount } from './person-handles'

/**
 * MSG-SLICE-4 / MSG-SLICE-5: account-generation-fenced in-memory verified assistant
 * owner attribution store.
 *
 * Security & reliability invariants:
 * - S1/S2: Never infers owner identity from Matrix display names or localparts.
 * - S3: Explicit `loading | verified | unverified | error` states — NEVER error-as-empty
 *   and NEVER caches HTTP/network failures as `unverified`.
 * - S5: Pure in-memory (no localStorage persistence); wiped synchronously on account
 *   switch, device change, or sign-out, discarding late responses from prior generations.
 * - Pre-filters strictly to same-homeserver `@agent-<20hex>:<host>` MXIDs and chunks
 *   requests into deduplicated batches of `<= 20`.
 */

export const AGENT_ATTRIBUTION_VERIFIED_TTL_MS = 5 * 60 * 1000
export const AGENT_ATTRIBUTION_UNVERIFIED_TTL_MS = 60 * 1000
export const AGENT_ATTRIBUTION_DEBOUNCE_MS = 50
const DEFAULT_RATE_LIMIT_WAIT_MS = 10 * 1000

export type MatrixAgentAttributionEntry =
  | { status: 'loading' }
  | { status: 'verified'; data: MatrixVerifiedAgentAttribution; fetchedAt: number }
  | { status: 'unverified'; fetchedAt: number }
  | {
      status: 'error'
      code: MatrixAgentAttributionErrorCode
      retryAfterMs?: number
      failedAt: number
    }

export interface MatrixAgentAttributionStoreState {
  owner: string
  deviceId: string
  generation: number
  entries: Readonly<Record<string, MatrixAgentAttributionEntry>>
}

interface AttributionRuntime {
  owner: string
  deviceId: string
  generation: number
  handleGeneration: number
  queued: string[]
  inFlight: Set<string>
  blockedUntil: number
  timer: ReturnType<typeof setTimeout> | undefined
}

let generationCounter = 0
let nowProvider: () => number = () => Date.now()
let bridgeOverride: MatrixAgentAttributionBridge | undefined

function defaultBridge(): MatrixAgentAttributionBridge | undefined {
  if (bridgeOverride) {
    return bridgeOverride
  }

  try {
    return typeof window === 'undefined' ? undefined : window.atumMatrix?.agentAttribution
  } catch {
    return undefined
  }
}

function emptyStoreState(owner: string, deviceId: string, generation: number): MatrixAgentAttributionStoreState {
  return { owner, deviceId, generation, entries: {} }
}

function createRuntime(
  owner: string,
  deviceId: string,
  generation: number,
  handleGeneration: number
): AttributionRuntime {
  return {
    owner,
    deviceId,
    generation,
    handleGeneration,
    queued: [],
    inFlight: new Set(),
    blockedUntil: 0,
    timer: undefined
  }
}

const initialHandleAccount = matrixHandleAccount()

export const $matrixAgentAttribution = atom<MatrixAgentAttributionStoreState>(
  emptyStoreState(initialHandleAccount.owner, '', generationCounter)
)

let runtime: AttributionRuntime = createRuntime(
  initialHandleAccount.owner,
  '',
  generationCounter,
  initialHandleAccount.generation
)

function resetRuntime(owner: string, deviceId: string, handleGeneration: number): AttributionRuntime {
  clearTimeout(runtime.timer)
  generationCounter += 1
  runtime = createRuntime(owner, deviceId, generationCounter, handleGeneration)
  $matrixAgentAttribution.set(emptyStoreState(owner, deviceId, runtime.generation))

  return runtime
}

function syncWithHandleAccount(): AttributionRuntime {
  const account = matrixHandleAccount()

  if (runtime.handleGeneration !== account.generation) {
    return resetRuntime(account.owner, '', account.generation)
  }

  return runtime
}

$matrixHandles.listen(() => {
  void syncWithHandleAccount()
})

$matrixHandleDirectoryEnabled.listen(enabled => {
  if (!enabled) {
    const account = matrixHandleAccount()
    resetRuntime(account.owner, runtime.deviceId, account.generation)
  }
})

/**
 * Binds the attribution store to the signed-in account identity (`userId` + `deviceId`).
 * Any change in `userId`, `deviceId`, or sign-out wipes cached entries synchronously and
 * invalidates all in-flight responses.
 */
export function bindMatrixAgentAttributionOwner(identity: MatrixIdentity | null | undefined): number {
  const current = syncWithHandleAccount()
  const nextOwner = identity?.userId ?? ''
  const nextDeviceId = identity?.deviceId ?? ''

  if (current.owner !== nextOwner || current.deviceId !== nextDeviceId) {
    return resetRuntime(nextOwner, nextDeviceId, matrixHandleAccount().generation).generation
  }

  return current.generation
}

function isFreshEntry(entry: MatrixAgentAttributionEntry | undefined, now: number): boolean {
  if (!entry) {
    return false
  }

  if (entry.status === 'loading') {
    return true
  }

  if (entry.status === 'verified') {
    return now - entry.fetchedAt < AGENT_ATTRIBUTION_VERIFIED_TTL_MS
  }

  if (entry.status === 'unverified') {
    return now - entry.fetchedAt < AGENT_ATTRIBUTION_UNVERIFIED_TTL_MS
  }

  return false
}

function setEntriesForGeneration(
  generation: number,
  updates: Readonly<Record<string, MatrixAgentAttributionEntry>>
): void {
  if (runtime.generation !== generation) {
    return
  }

  const current = $matrixAgentAttribution.get()

  if (current.generation !== generation) {
    return
  }

  $matrixAgentAttribution.set({
    ...current,
    entries: { ...current.entries, ...updates }
  })
}

async function fetchChunk(
  target: AttributionRuntime,
  chunk: readonly string[],
  bridge: MatrixAgentAttributionBridge
): Promise<void> {
  const { generation, owner, deviceId } = target
  const identity = owner && deviceId ? { userId: owner, deviceId } : undefined

  try {
    const result = await bridge.lookup(chunk, identity)

    if (runtime.generation !== generation) {
      return
    }

    const now = nowProvider()

    if (result.ok) {
      const updates: Record<string, MatrixAgentAttributionEntry> = {}

      for (const mxid of chunk) {
        const verified = Object.hasOwn(result.agents, mxid) ? result.agents[mxid] : undefined

        updates[mxid] = verified
          ? { status: 'verified', data: verified, fetchedAt: now }
          : { status: 'unverified', fetchedAt: now }
      }

      setEntriesForGeneration(generation, updates)

      return
    }

    const retryAfterMs =
      result.code === 'rate_limited'
        ? (result.retryAfterSeconds !== undefined ? result.retryAfterSeconds * 1000 : DEFAULT_RATE_LIMIT_WAIT_MS)
        : undefined

    if (retryAfterMs !== undefined) {
      target.blockedUntil = Math.max(target.blockedUntil, now + retryAfterMs)
    }

    const updates: Record<string, MatrixAgentAttributionEntry> = {}

    for (const mxid of chunk) {
      updates[mxid] = {
        status: 'error',
        code: result.code,
        ...(retryAfterMs !== undefined ? { retryAfterMs } : {}),
        failedAt: now
      }
    }

    setEntriesForGeneration(generation, updates)
  } catch {
    if (runtime.generation !== generation) {
      return
    }

    const now = nowProvider()
    const updates: Record<string, MatrixAgentAttributionEntry> = {}

    for (const mxid of chunk) {
      updates[mxid] = {
        status: 'error',
        code: 'unavailable',
        failedAt: now
      }
    }

    setEntriesForGeneration(generation, updates)
  } finally {
    if (runtime.generation === generation) {
      for (const mxid of chunk) {
        target.inFlight.delete(mxid)
      }
    }
  }
}

function flushQueue(target: AttributionRuntime, bridge: MatrixAgentAttributionBridge): void {
  if (runtime.generation !== target.generation || target.queued.length === 0) {
    return
  }

  const now = nowProvider()

  if (now < target.blockedUntil) {
    const waitMs = Math.max(1, target.blockedUntil - now)
    clearTimeout(target.timer)
    target.timer = setTimeout(() => {
      target.timer = undefined
      flushQueue(target, bridge)
    }, waitMs)

    return
  }

  const batch = target.queued.splice(0, target.queued.length)
  const chunks: string[][] = []

  for (let index = 0; index < batch.length; index += MATRIX_AGENT_ATTRIBUTION_BATCH_MAX) {
    chunks.push(batch.slice(index, index + MATRIX_AGENT_ATTRIBUTION_BATCH_MAX))
  }

  for (const chunk of chunks) {
    for (const mxid of chunk) {
      target.inFlight.add(mxid)
    }

    void fetchChunk(target, chunk, bridge)
  }
}

/**
 * Enqueues eligible `@agent-<20hex>:<ownHomeserver>` MXIDs for debounced batch lookup (`<= 20` per request).
 * Non-agent MXIDs, `@app-*` bots, remote agents, fresh cached entries, and errored entries awaiting
 * explicit retry are skipped.
 */
export function requestMatrixAgentAttributionLookup(
  mxids: readonly (string | undefined)[],
  options?: {
    bridge?: MatrixAgentAttributionBridge
    force?: boolean
    immediate?: boolean
  }
): void {
  const target = syncWithHandleAccount()
  const bridge = options?.bridge ?? defaultBridge()

  if (!target.owner || !bridge || !$matrixHandleDirectoryEnabled.get()) {
    return
  }

  const homeserver = matrixAgentServerName(target.owner)

  if (!homeserver) {
    return
  }

  const now = nowProvider()
  const currentEntries = $matrixAgentAttribution.get().entries
  const pendingLoading: Record<string, MatrixAgentAttributionEntry> = {}
  let added = false

  for (const mxid of mxids) {
    if (!mxid || !isQueryEligibleAgentMxid(mxid, homeserver)) {
      continue
    }

    if (target.inFlight.has(mxid) || target.queued.includes(mxid)) {
      continue
    }

    const existing = currentEntries[mxid]

    if (!options?.force) {
      if (isFreshEntry(existing, now)) {
        continue
      }

      // Do not hot-loop automatic retries on error; wait for explicit user Retry.
      if (existing?.status === 'error') {
        continue
      }
    }

    target.queued.push(mxid)
    pendingLoading[mxid] = { status: 'loading' }
    added = true
  }

  if (added) {
    setEntriesForGeneration(target.generation, pendingLoading)
  }

  if (target.queued.length === 0) {
    return
  }

  if (options?.immediate) {
    clearTimeout(target.timer)
    target.timer = undefined
    target.blockedUntil = 0
    flushQueue(target, bridge)

    return
  }

  if (target.timer === undefined) {
    const waitMs = Math.max(AGENT_ATTRIBUTION_DEBOUNCE_MS, target.blockedUntil - now)
    target.timer = setTimeout(() => {
      target.timer = undefined
      flushQueue(target, bridge)
    }, waitMs)
  }
}

/** Explicitly retries attribution lookup for one eligible agent MXID (clearing prior error/backoff). */
export function retryMatrixAgentAttribution(
  mxid: string,
  bridge?: MatrixAgentAttributionBridge
): void {
  requestMatrixAgentAttributionLookup([mxid], { bridge, force: true, immediate: true })
}

/** Reads the current generation's attribution entry for one MXID. */
export function getMatrixAgentAttributionEntry(
  mxid: string | undefined
): MatrixAgentAttributionEntry | undefined {
  if (!mxid) {
    return undefined
  }

  const state = $matrixAgentAttribution.get()

  return Object.hasOwn(state.entries, mxid) ? state.entries[mxid] : undefined
}

export interface UseMatrixAgentAttributionResult {
  entries: Readonly<Record<string, MatrixAgentAttributionEntry>>
  get(mxid: string | undefined): MatrixAgentAttributionEntry | undefined
  retry(mxid: string): void
}

/**
 * React hook for Requests inbox rows, Safe Invite Preview, and direct room headers.
 * Binds the store to `snapshot.identity`, schedules debounced batch lookups for unseen
 * same-homeserver `@agent-<20hex>:<host>` MXIDs, and exposes `{ get, retry, entries }`.
 */
export function useMatrixAgentAttribution(
  snapshot: Pick<MatrixSnapshot, 'identity' | 'state'> & Partial<Pick<MatrixSnapshot, 'domainEnabled'>>,
  mxids: readonly (string | undefined)[],
  bridge?: MatrixAgentAttributionBridge
): UseMatrixAgentAttributionResult {
  const storeState = useStore($matrixAgentAttribution)
  const ownerUserId = snapshot.identity?.userId ?? ''
  const ownerDeviceId = snapshot.identity?.deviceId ?? ''
  const domainEnabled = snapshot.domainEnabled !== false
  const mxidsKey = useMemo(() => mxids.filter(Boolean).join('\u0000'), [mxids])

  useEffect(() => {
    if (snapshot.identity) {
      bindMatrixAgentAttributionOwner(snapshot.identity)
    } else if (snapshot.state === 'signed_out') {
      bindMatrixAgentAttributionOwner(null)
    }
  }, [ownerDeviceId, ownerUserId, snapshot.identity, snapshot.state])

  useEffect(() => {
    if (!ownerUserId || !domainEnabled) {
      return
    }

    const list = mxidsKey ? mxidsKey.split('\u0000') : []

    if (list.length > 0) {
      requestMatrixAgentAttributionLookup(list, { bridge })
    }
  }, [bridge, domainEnabled, mxidsKey, ownerDeviceId, ownerUserId])

  const entries = useMemo<Readonly<Record<string, MatrixAgentAttributionEntry>>>(() => {
    if (!ownerUserId || storeState.owner !== ownerUserId || storeState.deviceId !== ownerDeviceId) {
      return {}
    }

    return storeState.entries
  }, [ownerDeviceId, ownerUserId, storeState.deviceId, storeState.entries, storeState.owner])

  const get = useCallback(
    (mxid: string | undefined): MatrixAgentAttributionEntry | undefined => {
      if (!mxid) {
        return undefined
      }

      return Object.hasOwn(entries, mxid) ? entries[mxid] : undefined
    },
    [entries]
  )

  const retry = useCallback(
    (mxid: string) => {
      if (ownerUserId && domainEnabled) {
        retryMatrixAgentAttribution(mxid, bridge)
      }
    },
    [bridge, domainEnabled, ownerUserId]
  )

  return { entries, get, retry }
}

/** Test seam: resets timers, generation, clock, and bridge override. */
export function resetMatrixAgentAttributionStoreForTest(options?: {
  now?: () => number
  bridge?: MatrixAgentAttributionBridge
}): void {
  nowProvider = options?.now ?? (() => Date.now())
  bridgeOverride = options?.bridge
  resetRuntime('', '', matrixHandleAccount().generation)
}
