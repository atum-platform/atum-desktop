/**
 * The window's memory of real model names and durable SWR model faces (owner 2026-11-28: the model
 * moniker line is retired; REQ-SUBSCRIPTION-RELAY-10X-01 Slice 2: 0 ms SWR first paint).
 *
 * Atum's aliases have no built-in display name. Their plain names ("GPT-6 Luna") arrive with the
 * cloud's model-choice offer; this module keeps:
 * - the last plain names each agent's own offer gave (`NAMES_KEY`),
 * - the last chip label (`AGENT_LABELS_KEY`), and
 * - a versioned, account-scoped `AgentModelBootstrapCache` (`BOOTSTRAP_CACHE_KEY`) storing each
 *   agent's full confirmed chip face (displayName, provider mark, plan, model, effort, machine
 *   summary, selection revision, confirmedAt) so cold starts paint in 0 ms with zero blanking.
 *
 * Everything here belongs to one signed-in account (`bindModelNamesAccount`, called with the
 * snapshot's identity exactly where the Mac-plan store binds): switching account or signing out
 * forgets the in-memory state and wipes `BOOTSTRAP_CACHE_KEY`, so account B never sees any cached
 * model face from account A. Browser storage is a convenience only: every read and write may fail,
 * and the window works without it.
 */
import * as z from 'zod/v4-mini'

import type { MatrixSnapshot } from '../../shared/matrix'
import {
  bindMatrixModelNamesAccount,
  type MatrixModelId,
  matrixShowableModelName,
  parseMatrixModel,
  rememberMatrixModelNames
} from '../../shared/matrix-models'
import { WORK_RELAY_PLANS, type WorkRelayPlan } from '../../shared/matrix-work-relay'

/** `{ [account]: { [agent]: { [alias]: name } } }`: each name with the agent whose offer gave it. */
const NAMES_KEY = 'atum.matrix.model-names.v2'
/** `{ [account]: { [agent]: label } }`: the chip's last confirmed label. */
const AGENT_LABELS_KEY = 'atum.matrix.agent-model-labels.v2'
/** Versioned, account-scoped durable SWR chip face cache; wiped on sign-out / account switch. */
export const AGENT_MODEL_BOOTSTRAP_CACHE_KEY = 'atum.matrix.agent-model-bootstrap.v1'
export const AGENT_MODEL_BOOTSTRAP_SCHEMA_VERSION = 1 as const
/** Unscoped keys from before the account binding; removed, never read. */
const LEGACY_KEYS = ['atum.matrix.model-names.v1', 'atum.matrix.agent-model-labels.v1'] as const
const ACCOUNTS_MAX = 8
const AGENTS_MAX = 200
const LABEL_MAX = 160
const MODEL_ID_MAX = 200
const EFFORT_MAX = 40
const MACHINE_NAME_MAX = 64

export const AGENT_MODEL_FACE_PROVIDERS = [
  'atum',
  'atum-free',
  'openai-codex',
  'claude-plan',
  'antigravity',
  'opencode-go',
  'openrouter'
] as const
export type AgentModelFaceProvider = (typeof AGENT_MODEL_FACE_PROVIDERS)[number]

export interface AgentModelFaceMachineSummary {
  onlineCount: number
  totalCount: number
  primaryName?: string
  thisMac?: boolean
  pinnedDeviceId?: string
}

export interface AgentModelFaceSnapshot {
  displayName: string
  provider: AgentModelFaceProvider
  providerLabel?: string
  plan?: WorkRelayPlan
  model?: string
  effort?: string
  machineSummary?: AgentModelFaceMachineSummary
  selectionRevision?: number
  confirmedAt: number
}

export interface AgentModelBootstrapCache {
  schemaVersion: typeof AGENT_MODEL_BOOTSTRAP_SCHEMA_VERSION
  accountKey: string
  updatedAt: number
  agents: Record<string, AgentModelFaceSnapshot>
}

type Scoped<T> = Record<string, Record<string, T>>

function storage(): Storage | undefined {
  try {
    return typeof window === 'undefined' ? undefined : (window.localStorage ?? undefined)
  } catch {
    return undefined
  }
}

function plainRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function read<T>(key: string): Scoped<T> {
  try {
    const raw = storage()?.getItem(key)
    const value: unknown = raw ? JSON.parse(raw) : undefined

    return plainRecord(value) ? (value as Scoped<T>) : {}
  } catch {
    return {}
  }
}

function write<T>(key: string, value: Scoped<T>): void {
  try {
    storage()?.setItem(key, JSON.stringify(value))
  } catch {
    // A private window or blocked storage: the names are learned again from the next offer.
  }
}

function removeKey(key: string): void {
  try {
    storage()?.removeItem(key)
  } catch {
    // Blocked storage keeps nothing to remove.
  }
}

/** Replace one account's agent record, keeping the newest accounts and agents within bounds. */
function update<T>(key: string, accountId: string, agent: string, value: T): void {
  const all = read<T>(key)
  const agents = { ...(plainRecord(all[accountId]) ? all[accountId] : {}) }

  delete agents[agent]
  agents[agent] = value

  const agentKeys = Object.keys(agents).slice(-AGENTS_MAX)
  delete all[accountId]
  all[accountId] = Object.fromEntries(agentKeys.map(each => [each, agents[each]!]))

  const accountKeys = Object.keys(all).slice(-ACCOUNTS_MAX)
  write(key, Object.fromEntries(accountKeys.map(each => [each, all[each]!])))
}

let account: string | null = null
/** This account's names, by the agent whose own offer gave them. */
let agentNames = new Map<string, Map<MatrixModelId, string>>()
/** This account's durable SWR model faces, hydrated on cold bind and wiped on sign-out / switch. */
let agentFaces = new Map<string, AgentModelFaceSnapshot>()
/** True once the current account's `agentFaces` map was stored in or hydrated from `localStorage`. */
let bootstrapCachePersisted = false

function syncBootstrapCacheFromStorage(): void {
  if (!bootstrapCachePersisted) {
    return
  }

  try {
    const store = storage()

    if (store && store.getItem(AGENT_MODEL_BOOTSTRAP_CACHE_KEY) === null) {
      agentFaces = new Map()
      bootstrapCachePersisted = false
    }
  } catch {
    // Blocked storage: keep the in-memory session map intact.
  }
}

function namesFrom(value: unknown): Map<MatrixModelId, string> {
  const names = new Map<MatrixModelId, string>()

  if (plainRecord(value)) {
    for (const [alias, name] of Object.entries(value)) {
      const model = parseMatrixModel(alias)
      const shown = matrixShowableModelName(name)

      if (model && shown) {
        names.set(model, shown)
      }
    }
  }

  return names
}

const MachineSummarySchema = z
  .object({
    onlineCount: z.int().check(z.gte(0)),
    totalCount: z.int().check(z.gte(0)),
    primaryName: z.optional(z.unknown()),
    thisMac: z.optional(z.unknown()),
    pinnedDeviceId: z.optional(z.unknown())
  })
  .check(z.refine(row => row.onlineCount <= row.totalCount))

const FaceSnapshotSchema = z.object({
  displayName: z.string().check(z.maxLength(LABEL_MAX)),
  provider: z.enum(AGENT_MODEL_FACE_PROVIDERS),
  confirmedAt: z.int().check(z.gte(0)),
  providerLabel: z.optional(z.unknown()),
  plan: z.optional(z.unknown()),
  model: z.optional(z.unknown()),
  effort: z.optional(z.unknown()),
  selectionRevision: z.optional(z.unknown()),
  machineSummary: z.optional(z.unknown())
})

function parseMachineSummary(value: unknown): AgentModelFaceMachineSummary | undefined {
  const parsed = MachineSummarySchema.safeParse(value)

  if (!parsed.success) {
    return undefined
  }

  const row = parsed.data
  const primaryName = typeof row.primaryName === 'string' && row.primaryName.trim().length > 0 && row.primaryName.length <= MACHINE_NAME_MAX
    ? row.primaryName.trim()
    : undefined
  const thisMac = typeof row.thisMac === 'boolean' ? row.thisMac : undefined
  const pinnedDeviceId = typeof row.pinnedDeviceId === 'string' && row.pinnedDeviceId.length <= 64
    ? row.pinnedDeviceId
    : undefined

  return {
    onlineCount: row.onlineCount,
    totalCount: row.totalCount,
    ...(primaryName ? { primaryName } : {}),
    ...(thisMac !== undefined ? { thisMac } : {}),
    ...(pinnedDeviceId ? { pinnedDeviceId } : {})
  }
}

function parseFaceSnapshot(value: unknown): AgentModelFaceSnapshot | undefined {
  const parsed = FaceSnapshotSchema.safeParse(value)

  if (!parsed.success) {
    return undefined
  }

  const row = parsed.data
  const displayName = matrixShowableLabel(row.displayName)

  if (!displayName) {
    return undefined
  }

  const providerLabel = typeof row.providerLabel === 'string' && row.providerLabel.trim().length > 0 && row.providerLabel.length <= 80
    ? row.providerLabel.trim()
    : undefined
  const plan = WORK_RELAY_PLANS.find(each => each === row.plan)
  const model = typeof row.model === 'string' && row.model.length > 0 && row.model.length <= MODEL_ID_MAX
    ? row.model
    : undefined
  const effort = typeof row.effort === 'string' && row.effort.length > 0 && row.effort.length <= EFFORT_MAX
    ? row.effort
    : undefined
  const selectionRevision = typeof row.selectionRevision === 'number' && Number.isSafeInteger(row.selectionRevision) && row.selectionRevision >= 0
    ? row.selectionRevision
    : undefined
  const machineSummary = parseMachineSummary(row.machineSummary)

  return {
    displayName,
    provider: row.provider,
    ...(providerLabel ? { providerLabel } : {}),
    ...(plan ? { plan } : {}),
    ...(model ? { model } : {}),
    ...(effort ? { effort } : {}),
    ...(machineSummary ? { machineSummary } : {}),
    ...(selectionRevision !== undefined ? { selectionRevision } : {}),
    confirmedAt: row.confirmedAt
  }
}

function persistBootstrapCache(accountKey: string): void {
  const entries = [...agentFaces.entries()].slice(-AGENTS_MAX)
  const payload: AgentModelBootstrapCache = {
    schemaVersion: AGENT_MODEL_BOOTSTRAP_SCHEMA_VERSION,
    accountKey,
    updatedAt: Date.now(),
    agents: Object.fromEntries(entries)
  }

  try {
    const store = storage()

    if (store) {
      store.setItem(AGENT_MODEL_BOOTSTRAP_CACHE_KEY, JSON.stringify(payload))
      bootstrapCachePersisted = true
    }
  } catch {
    // Blocked or full storage: in-memory SWR still serves this session.
  }
}

function hydrateBootstrapCache(accountKey: string): void {
  try {
    const raw = storage()?.getItem(AGENT_MODEL_BOOTSTRAP_CACHE_KEY)

    if (!raw) {
      return
    }

    const parsed: unknown = JSON.parse(raw)

    if (
      !plainRecord(parsed) ||
      parsed.schemaVersion !== AGENT_MODEL_BOOTSTRAP_SCHEMA_VERSION ||
      parsed.accountKey !== accountKey ||
      !plainRecord(parsed.agents)
    ) {
      // Stale schema or different account: wipe immediately so nothing leaks across accounts.
      removeKey(AGENT_MODEL_BOOTSTRAP_CACHE_KEY)

      return
    }

    for (const [agent, face] of Object.entries(parsed.agents)) {
      const valid = parseFaceSnapshot(face)

      if (valid) {
        agentFaces.set(agent, valid)
      }
    }

    bootstrapCachePersisted = true
  } catch {
    removeKey(AGENT_MODEL_BOOTSTRAP_CACHE_KEY)
  }
}

/**
 * Bind the names and SWR bootstrap cache to the signed-in account (`null` when signed out or signing in).
 * A sign-out or account switch wipes the durable SWR bootstrap cache so account B never sees account A's faces.
 */
export function bindModelNamesAccount(next: string | null): void {
  const previous = account
  const sharedChanged = bindMatrixModelNamesAccount(next)

  if (!sharedChanged && previous === next) {
    return
  }

  // Sign-out or explicit account switch wipes the durable SWR bootstrap cache cleanly.
  if (previous !== null && previous !== next) {
    removeKey(AGENT_MODEL_BOOTSTRAP_CACHE_KEY)
  }

  account = next
  agentNames = new Map()
  agentFaces = new Map()
  bootstrapCachePersisted = false

  for (const key of LEGACY_KEYS) {
    removeKey(key)
  }

  if (!next) {
    return
  }

  const saved = read<unknown>(NAMES_KEY)[next]

  for (const [agent, names] of Object.entries(plainRecord(saved) ? saved : {})) {
    const restored = namesFrom(names)

    if (restored.size) {
      agentNames.set(agent, restored)
      rememberMatrixModelNames([...restored].map(([alias, name]) => ({ alias, name })))
    }
  }

  hydrateBootstrapCache(next)
}

/**
 * Learn the plain names one agent's own offer carries, and keep them with that agent for the next
 * launch. A row without a name never clears a known one.
 */
export function learnAgentModelNames(
  agentPrincipal: string | undefined,
  rows: readonly { alias: string; name?: string }[] | undefined
): void {
  if (!agentPrincipal || !rows?.length) {
    return
  }

  rememberMatrixModelNames(rows)

  const known = new Map(agentNames.get(agentPrincipal) ?? [])
  let changed = false

  for (const row of rows) {
    const model = parseMatrixModel(row.alias)
    const name = matrixShowableModelName(row.name)

    if (model && name && known.get(model) !== name) {
      known.set(model, name)
      changed = true
    }
  }

  if (!changed) {
    return
  }

  agentNames.set(agentPrincipal, known)

  if (account) {
    update(NAMES_KEY, account, agentPrincipal, Object.fromEntries(known))
  }
}

/** Every cloud agent's offer in a snapshot names Atum's models for that agent. */
export function learnSnapshotModelNames(snapshot: Pick<MatrixSnapshot, 'agents'> | undefined): void {
  for (const agent of snapshot?.agents ?? []) {
    learnAgentModelNames(agent.principal, agent.cloudModel?.models)
  }
}

/** The plain name this agent's own offer last gave an alias, never another agent's. */
export function agentModelName(agentPrincipal: string | undefined, model: MatrixModelId): string | undefined {
  return agentPrincipal ? agentNames.get(agentPrincipal)?.get(model) : undefined
}

/** The durable SWR model face last confirmed for this agent in the current account, for 0 ms first paint. */
export function lastAgentModelFace(agentPrincipal: string | undefined): AgentModelFaceSnapshot | undefined {
  if (!agentPrincipal || !account) {
    return undefined
  }

  syncBootstrapCacheFromStorage()

  return agentFaces.get(agentPrincipal)
}

/** Persist this agent's confirmed chip face (model name, provider mark, plan, effort, machine summary, revision). */
export function keepAgentModelFace(
  agentPrincipal: string | undefined,
  face: Omit<AgentModelFaceSnapshot, 'confirmedAt'> | undefined
): void {
  if (!agentPrincipal || !account || !face) {
    return
  }

  syncBootstrapCacheFromStorage()

  const candidate = parseFaceSnapshot({ ...face, confirmedAt: Date.now() })

  if (!candidate) {
    return
  }

  const existing = agentFaces.get(agentPrincipal)

  if (
    existing &&
    existing.displayName === candidate.displayName &&
    existing.provider === candidate.provider &&
    existing.providerLabel === candidate.providerLabel &&
    existing.plan === candidate.plan &&
    existing.model === candidate.model &&
    existing.effort === candidate.effort &&
    existing.selectionRevision === candidate.selectionRevision &&
    JSON.stringify(existing.machineSummary) === JSON.stringify(candidate.machineSummary)
  ) {
    return
  }

  agentFaces.delete(agentPrincipal)
  agentFaces.set(agentPrincipal, candidate)
  persistBootstrapCache(account)
}

/** Explicitly wipe the durable SWR model bootstrap cache (e.g. sign-out / account switch). */
export function clearAgentModelBootstrapCache(): void {
  agentFaces = new Map()
  bootstrapCachePersisted = false
  removeKey(AGENT_MODEL_BOOTSTRAP_CACHE_KEY)
}

/** The model name this agent's chip last showed once its real model was confirmed. */
export function lastAgentModelLabel(agentPrincipal: string | undefined): string | undefined {
  if (!agentPrincipal || !account) {
    return undefined
  }

  syncBootstrapCacheFromStorage()

  const faceLabel = agentFaces.get(agentPrincipal)?.displayName

  if (faceLabel) {
    return faceLabel
  }

  const label = read<unknown>(AGENT_LABELS_KEY)[account]?.[agentPrincipal]

  return typeof label === 'string' && label.length <= LABEL_MAX ? matrixShowableLabel(label) : undefined
}

/** Keep the name this agent's chip shows now that its real model is confirmed. */
export function keepAgentModelLabel(agentPrincipal: string | undefined, label: string | undefined): void {
  const shown = label && label.length <= LABEL_MAX ? matrixShowableLabel(label) : undefined

  if (!agentPrincipal || !account || !shown || read<unknown>(AGENT_LABELS_KEY)[account]?.[agentPrincipal] === shown) {
    return
  }

  update(AGENT_LABELS_KEY, account, agentPrincipal, shown)
}

/** A chip label ("GPT-6.1 Sol · Thorough") fit to show: each part a showable name. */
function matrixShowableLabel(label: string): string | undefined {
  const text = label.trim()

  return text && text.split(' · ').every(part => matrixShowableModelName(part)) ? text : undefined
}

/** Tests only: drop the binding and the in-memory names without wiping storage (simulates cold app restart). */
export function resetModelNamesForTests(): void {
  account = null
  agentNames = new Map()
  agentFaces = new Map()
  bootstrapCachePersisted = false
}
