import { atom } from 'nanostores'

import type { WorkAgentPlans } from '../../shared/matrix-work'
import type { WorkRelayPlan, WorkRelaySelection } from '../../shared/matrix-work-relay'

/**
 * A cloud agent's Mac-plan view (`work.readAgentPlans`), shared by every picker mounted for it,
 * backed by a versioned, account-scoped durable SWR cache (`AGENT_PLANS_CACHE_KEY`) so cold
 * opens paint in 0 ms and refresh failures preserve the last verified snapshot with an explicit
 * status (`ok` | `stale_cached` | `error`) instead of error-as-empty.
 *
 * Ordering, so nothing late brings back what a newer write replaced:
 * - Writes are numbered when they start. An acknowledgement applies only if no later-started write
 *   has been acknowledged already (a plan pick acknowledged after the Atum write that cleared it
 *   stays cleared).
 * - A read is dropped if any write was acknowledged after it began, or if a newer read settled first.
 * - Clearing the plan (an acknowledged Atum write: 0536's `work_selection_clear`) keeps a tombstone at
 *   the highest plan revision known, so a read or acknowledgement at or below it cannot resurrect it.
 *   A new plan pick gets a higher revision on the server and passes.
 * - Everything belongs to one signed-in session: signing out or changing account empties the store
 *   and wipes the durable SWR cache, and any read or write begun in an earlier session is ignored.
 */
export type AgentPlansIntent = { kind: 'select'; plan: WorkRelayPlan; model: string } | { kind: 'clear' }

export type AgentPlansReadStatus = 'ok' | 'stale_cached' | 'error'

export interface AgentPlansEntry {
  value: WorkAgentPlans | null
  /** Explicit freshness/error status (never silent error-as-empty). */
  status?: AgentPlansReadStatus
  /** Non-secret error code when `status` is `'stale_cached'` or `'error'`. */
  errorCode?: string
  /** Epoch ms when this entry was last confirmed by a live read or acknowledged write. */
  confirmedAt?: number
  /** Epoch ms when a refresh failed and fell back to cached state (or errored cold). */
  staleAt?: number
  /** True when hydrated from durable SWR storage before a live read settles in this session. */
  hydratedFromCache?: boolean
  /** The number of the read that last settled this entry (`beginAgentPlansRead`); absent before any read here. */
  readSequence?: number
  /** The latest-started write still in flight, shown in place of `value.selection`. */
  pending?: AgentPlansIntent
}

export const AGENT_PLANS_CACHE_KEY = 'atum.matrix.agent-plans-swr.v1'
export const AGENT_PLANS_CACHE_SCHEMA_VERSION = 1 as const
/** Default freshness window before focus/open triggers a background re-read. */
export const AGENT_PLANS_FRESH_TTL_MS = 30_000
const CACHED_ENTRIES_MAX = 128

interface PersistedAgentPlansCache {
  schemaVersion: typeof AGENT_PLANS_CACHE_SCHEMA_VERSION
  accountKey: string
  updatedAt: number
  entries: Record<string, { value: WorkAgentPlans; confirmedAt: number }>
}

interface KeyState {
  /** Acknowledged writes, so a read begun before one is dropped. */
  acknowledged: number
  /** The start number of the latest write acknowledged. */
  appliedWrite: number
  /** The latest read that settled. */
  settledRead: number
  /** The plan was cleared at or below this revision; nothing at or below it may come back. */
  tombstone?: number
  /** The highest plan revision this session has seen for the agent. */
  highestRevision: number
  /** The start number of the latest write that named its intent. */
  lastWriteStart: number
  /** Writes in flight that named their intent, by start number. */
  inflight: Map<number, AgentPlansIntent>
  /** Epoch ms when the last live verified read settled (0 when invalidated or hydrated-only). */
  freshAt: number
}

export const $agentPlans = atom<Readonly<Record<string, AgentPlansEntry>>>({})

let generation = 0
let account: string | null = null
let sequence = 0
let keys = new Map<string, KeyState>()
/** The last read begun before Work's plan availability settled (`markAgentPlansAvailabilitySettled`). */
let availabilityMark = 0

function storage(): Storage | undefined {
  try {
    return typeof window === 'undefined' ? undefined : (window.localStorage ?? undefined)
  } catch {
    return undefined
  }
}

function removePersistedCache(): void {
  try {
    storage()?.removeItem(AGENT_PLANS_CACHE_KEY)
  } catch {
    // Blocked storage has nothing to remove.
  }
}

function persistEntries(accountKey: string): void {
  const current = $agentPlans.get()
  const persisted: Record<string, { value: WorkAgentPlans; confirmedAt: number }> = {}

  for (const [key, entry] of Object.entries(current).slice(-CACHED_ENTRIES_MAX)) {
    if (entry.value && entry.confirmedAt !== undefined && entry.status !== 'error') {
      const { status: _s, errorCode: _e, staleAt: _t, ...cleanValue } = entry.value
      persisted[key] = { value: cleanValue, confirmedAt: entry.confirmedAt }
    }
  }

  const payload: PersistedAgentPlansCache = {
    schemaVersion: AGENT_PLANS_CACHE_SCHEMA_VERSION,
    accountKey,
    updatedAt: Date.now(),
    entries: persisted
  }

  try {
    storage()?.setItem(AGENT_PLANS_CACHE_KEY, JSON.stringify(payload))
  } catch {
    // Private window or quota full: in-memory store continues uninterrupted.
  }
}

function hydrateEntries(accountKey: string): Record<string, AgentPlansEntry> {
  try {
    const raw = storage()?.getItem(AGENT_PLANS_CACHE_KEY)

    if (!raw) {
      return {}
    }

    const parsed = JSON.parse(raw) as Partial<PersistedAgentPlansCache> | null

    if (
      !parsed ||
      typeof parsed !== 'object' ||
      parsed.schemaVersion !== AGENT_PLANS_CACHE_SCHEMA_VERSION ||
      parsed.accountKey !== accountKey ||
      !parsed.entries ||
      typeof parsed.entries !== 'object' ||
      Array.isArray(parsed.entries)
    ) {
      removePersistedCache()

      return {}
    }

    const hydrated: Record<string, AgentPlansEntry> = {}

    for (const [key, item] of Object.entries(parsed.entries)) {
      if (
        item &&
        typeof item === 'object' &&
        item.value &&
        typeof item.value === 'object' &&
        typeof item.confirmedAt === 'number' &&
        Number.isSafeInteger(item.confirmedAt) &&
        item.confirmedAt >= 0
      ) {
        hydrated[key] = {
          value: item.value,
          status: 'stale_cached',
          confirmedAt: item.confirmedAt,
          hydratedFromCache: true
        }
        seen(key, item.value.selection ?? null)
      }
    }

    return hydrated
  } catch {
    removePersistedCache()

    return {}
  }
}

function state(key: string): KeyState {
  let found = keys.get(key)

  if (!found) {
    found = {
      acknowledged: 0,
      appliedWrite: 0,
      settledRead: 0,
      highestRevision: 0,
      lastWriteStart: 0,
      inflight: new Map(),
      freshAt: 0
    }
    keys.set(key, found)
  }

  return found
}

export function agentPlansKey(scope: string, agentPrincipal: string): string {
  return JSON.stringify([scope, agentPrincipal])
}

/**
 * The signed-in account (its Matrix user ID), or null once signed out.
 * - Switching account or signing out wipes the durable SWR cache cleanly so account B never sees account A.
 * - Cold launch binding (`null -> next`) hydrates this account's durable SWR cache for 0 ms first paint.
 */
export function bindAgentPlansAccount(next: string | null): void {
  if (next === account) {
    return
  }

  if (account !== null && account !== next) {
    removePersistedCache()
  }

  account = next
  generation += 1
  keys = new Map()
  $agentPlans.set(next ? hydrateEntries(next) : {})
}

/** The signed-in session the entries belong to; it changes whenever `bindAgentPlansAccount` empties the store. */
export function agentPlansSession(): number {
  return generation
}

/**
 * Work's plan availability on this Mac just settled (its first relay publication attempt finished, or the bounded wait ran
 * out): every read begun before now predates it, and every entry is due a fresh read (REQ-COLD-BOOT-RELAY-MODEL-ERROR-P0).
 */
export function markAgentPlansAvailabilitySettled(): void {
  availabilityMark = sequence
  invalidateAgentPlansFreshness()
}

/** The entry comes from a live read begun after Work's plan availability last settled. */
export function agentPlansReadAfterAvailability(entry: AgentPlansEntry | undefined): boolean {
  return entry?.readSequence !== undefined && entry.readSequence > availabilityMark && !entry.hydratedFromCache
}

/** True when a live verified read settled for `key` within `ttlMs` and has not been invalidated. */
export function isAgentPlansFresh(key: string, now: number = Date.now(), ttlMs: number = AGENT_PLANS_FRESH_TTL_MS): boolean {
  const entry = $agentPlans.get()[key]
  const known = keys.get(key)

  return Boolean(
    entry &&
    !entry.hydratedFromCache &&
    entry.status === 'ok' &&
    known &&
    known.freshAt > 0 &&
    now - known.freshAt < ttlMs
  )
}

/**
 * Mark cached entries stale so the next refresh/focus reconciles from main without blanking
 * any currently rendered values.
 */
export function invalidateAgentPlansFreshness(principals?: readonly string[]): void {
  const filter = principals?.length ? new Set(principals) : undefined

  for (const [key, known] of keys) {
    if (filter) {
      let principal: unknown

      try {
        principal = (JSON.parse(key) as unknown[])[1]
      } catch {
        continue
      }

      if (typeof principal !== 'string' || !filter.has(principal)) {
        continue
      }
    }

    known.freshAt = 0
  }
}

export interface AgentPlansRead {
  key: string
  generation: number
  acknowledged: number
  read: number
}

/** Marks the start of a read, so a later acknowledged write or a newer read can retire it. */
export function beginAgentPlansRead(key: string): AgentPlansRead {
  sequence += 1

  return { key, generation, acknowledged: state(key).acknowledged, read: sequence }
}

function readCurrent(read: AgentPlansRead): boolean {
  if (read.generation !== generation) {
    return false
  }

  const known = state(read.key)

  return (
    known.acknowledged === read.acknowledged &&
    known.settledRead < read.read &&
    known.lastWriteStart < read.read &&
    known.inflight.size === 0
  )
}

function seen(key: string, selection: WorkRelaySelection | null): void {
  if (selection) {
    const known = state(key)
    known.highestRevision = Math.max(known.highestRevision, selection.revision)
  }
}

/** A selection at or below the tombstone was cleared after it was made. */
function alive(key: string, selection: WorkRelaySelection | null): WorkRelaySelection | null {
  const tombstone = state(key).tombstone

  return selection && (tombstone === undefined || selection.revision > tombstone) ? selection : null
}

/** The latest-started write still in flight, if any. */
function latestPending(key: string): AgentPlansIntent | undefined {
  let latest: [number, AgentPlansIntent] | undefined

  for (const each of state(key).inflight) {
    if (!latest || each[0] > latest[0]) {
      latest = each
    }
  }

  return latest?.[1]
}

function put(
  key: string,
  value: WorkAgentPlans | null,
  meta?: Omit<AgentPlansEntry, 'value' | 'pending'>
): void {
  const pending = latestPending(key)
  const existing = $agentPlans.get()[key]
  const nextEntry: AgentPlansEntry = {
    value,
    ...(meta?.status !== undefined ? { status: meta.status } : existing?.status ? { status: existing.status } : {}),
    ...(meta && 'errorCode' in meta
      ? meta.errorCode ? { errorCode: meta.errorCode } : {}
      : existing?.errorCode ? { errorCode: existing.errorCode } : {}),
    ...(meta?.confirmedAt !== undefined
      ? { confirmedAt: meta.confirmedAt }
      : existing?.confirmedAt !== undefined ? { confirmedAt: existing.confirmedAt } : {}),
    ...(meta && 'staleAt' in meta
      ? meta.staleAt !== undefined ? { staleAt: meta.staleAt } : {}
      : existing?.staleAt !== undefined ? { staleAt: existing.staleAt } : {}),
    ...(meta && 'hydratedFromCache' in meta
      ? meta.hydratedFromCache ? { hydratedFromCache: true } : {}
      : existing?.hydratedFromCache ? { hydratedFromCache: true } : {}),
    ...(meta?.readSequence !== undefined
      ? { readSequence: meta.readSequence }
      : existing?.readSequence !== undefined ? { readSequence: existing.readSequence } : {}),
    ...(pending ? { pending } : {})
  }

  $agentPlans.set({ ...$agentPlans.get(), [key]: nextEntry })

  if (account && nextEntry.value && nextEntry.status === 'ok') {
    persistEntries(account)
  }
}

/** Re-publishes the entry after its writes in flight changed; nothing to show before the first read. */
function republish(key: string): void {
  const entry = $agentPlans.get()[key]

  if (entry) {
    put(key, entry.value)
  }
}

/**
 * The selection a picker names: the pick in flight first (a clear names none), then what the
 * server last said. A pending pick has no server revision yet; it is shown one above the known one.
 */
export function agentPlansShownSelection(entry: AgentPlansEntry | undefined): WorkRelaySelection | null {
  const pending = entry?.pending

  if (pending?.kind === 'clear') {
    return null
  }

  if (pending?.kind === 'select') {
    return { provider: 'atum-work', plan: pending.plan, model: pending.model, revision: (entry?.value?.selection?.revision ?? 0) + 1 }
  }

  return entry?.value?.selection ?? null
}

/** A read's answer: kept unless a write was acknowledged, or a newer read settled, since it began. */
export function settleAgentPlansRead(read: AgentPlansRead, value: WorkAgentPlans | null): void {
  if (!readCurrent(read)) {
    return
  }

  const known = state(read.key)
  known.settledRead = read.read
  const existing = $agentPlans.get()[read.key]
  const now = Date.now()

  // Main explicitly surfaced an error with no cached snapshot: preserve renderer's cached value if present (zero error-as-empty).
  if (value?.status === 'error') {
    known.freshAt = 0

    if (existing?.value) {
      put(read.key, existing.value, {
        status: 'stale_cached',
        errorCode: value.errorCode ?? 'read_failed',
        staleAt: value.staleAt ?? now,
        hydratedFromCache: false,
        readSequence: read.read
      })
    } else {
      put(read.key, null, {
        status: 'error',
        errorCode: value.errorCode ?? 'read_failed',
        staleAt: value.staleAt ?? now,
        hydratedFromCache: false,
        readSequence: read.read
      })
    }

    return
  }

  if (value?.status === 'stale_cached') {
    known.freshAt = 0
    seen(read.key, value.selection ?? null)
    put(read.key, { ...value, selection: alive(read.key, value.selection) }, {
      status: 'stale_cached',
      errorCode: value.errorCode ?? 'refresh_failed',
      staleAt: value.staleAt ?? now,
      hydratedFromCache: false,
      readSequence: read.read
    })

    return
  }

  seen(read.key, value?.selection ?? null)
  known.freshAt = now
  put(read.key, value ? { ...value, selection: alive(read.key, value.selection) } : null, {
    status: 'ok',
    errorCode: undefined,
    staleAt: undefined,
    confirmedAt: now,
    hydratedFromCache: false,
    readSequence: read.read
  })
}

/**
 * A failed read preserves any known-good snapshot (`status: 'stale_cached'`) and surfaces an explicit
 * error when nothing is cached (`status: 'error'`), never swallowing into silent empty state.
 */
export function failAgentPlansRead(read: AgentPlansRead, errorCode = 'read_failed'): void {
  if (!readCurrent(read)) {
    return
  }

  const known = state(read.key)
  known.settledRead = read.read
  known.freshAt = 0
  const existing = $agentPlans.get()[read.key]
  const now = Date.now()

  if (existing?.value) {
    put(read.key, existing.value, {
      status: 'stale_cached',
      errorCode,
      staleAt: now,
      hydratedFromCache: false,
      readSequence: read.read
    })
  } else {
    put(read.key, null, {
      status: 'error',
      errorCode,
      staleAt: now,
      hydratedFromCache: false,
      readSequence: read.read
    })
  }
}

export interface AgentPlansWrite {
  key: string
  generation: number
  write: number
}

/**
 * Numbers a write when it starts: a plan pick, or an Atum model write that clears the plan. With its
 * intent, every picker shows it at once and reads overlapping it are dropped until it settles.
 */
export function beginAgentPlansWrite(key: string, intent?: AgentPlansIntent): AgentPlansWrite {
  sequence += 1

  if (intent) {
    const known = state(key)
    known.lastWriteStart = sequence
    known.inflight.set(sequence, intent)
    republish(key)
  }

  return { key, generation, write: sequence }
}

/** The write failed or was refused: it is no longer shown, and what the server last said is. */
export function failAgentPlansWrite(write: AgentPlansWrite): void {
  if (write.generation !== generation || !state(write.key).inflight.delete(write.write)) {
    return
  }

  republish(write.key)
}

/** Whether this acknowledgement may apply, and if so records it. */
function acknowledge(write: AgentPlansWrite): boolean {
  if (write.generation !== generation) {
    return false
  }

  const known = state(write.key)
  // Settled either way: it, and anything started before it, is no longer in flight.
  const hadInflight = known.inflight.size > 0
  known.inflight.delete(write.write)

  // A later-started write already acknowledged is the newer intent.
  if (write.write < known.appliedWrite) {
    if (hadInflight) {
      republish(write.key)
    }

    return false
  }

  for (const started of [...known.inflight.keys()]) {
    if (started < write.write) {
      known.inflight.delete(started)
    }
  }

  known.appliedWrite = write.write
  known.acknowledged += 1

  return true
}

/** The server acknowledged a plan selection (`work_selection_set`). */
export function acknowledgeAgentPlanSelection(write: AgentPlansWrite, saved: WorkRelaySelection): void {
  if (!acknowledge(write)) {
    return
  }

  seen(write.key, saved)
  const entry = $agentPlans.get()[write.key]
  const selection = alive(write.key, saved)
  const now = Date.now()

  if (entry?.value && selection && selection.revision >= (entry.value.selection?.revision ?? 0)) {
    state(write.key).freshAt = now
    put(write.key, { ...entry.value, selection }, {
      status: 'ok',
      errorCode: undefined,
      staleAt: undefined,
      confirmedAt: now,
      hydratedFromCache: false
    })
  } else {
    republish(write.key)
  }
}

/**
 * The server acknowledged an Atum model write for this agent: 0536's `work_selection_clear` trigger
 * clears the plan selection there, so every picker forgets it now instead of after its next read.
 */
export function acknowledgeAgentPlanCleared(write: AgentPlansWrite): void {
  if (!acknowledge(write)) {
    return
  }

  const known = state(write.key)
  const entry = $agentPlans.get()[write.key]
  known.tombstone = Math.max(known.tombstone ?? 0, known.highestRevision, entry?.value?.selection?.revision ?? 0)
  const now = Date.now()

  if (entry?.value?.selection) {
    known.freshAt = now
    put(write.key, { ...entry.value, selection: null }, {
      status: 'ok',
      errorCode: undefined,
      staleAt: undefined,
      confirmedAt: now,
      hydratedFromCache: false
    })
  } else {
    republish(write.key)
  }
}

/**
 * A plan selection written outside a picker (the first-run automatic pick): every entry already held for this agent, in any
 * scope, takes it under the same ordering rules as a picker's own write, so the chip moves without waiting for a re-read.
 */
export function acknowledgeAgentPlanSelectionForAgent(agentPrincipal: string, saved: WorkRelaySelection): void {
  for (const key of Object.keys($agentPlans.get())) {
    let principal: unknown

    try {
      principal = (JSON.parse(key) as unknown[])[1]
    } catch {
      continue
    }

    if (principal === agentPrincipal) {
      acknowledgeAgentPlanSelection(beginAgentPlansWrite(key), saved)
    }
  }
}

/** Tests only: a fresh store with no session (simulates cold app restart; storage untouched unless `clearStorage`). */
export function resetAgentPlansForTests(clearStorage = true): void {
  generation += 1
  account = null
  sequence = 0
  availabilityMark = 0
  keys = new Map()
  $agentPlans.set({})

  if (clearStorage) {
    removePersistedCache()
  }
}
