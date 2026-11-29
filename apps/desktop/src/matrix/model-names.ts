/**
 * The window's memory of real model names (owner 2026-11-28: the model moniker line is retired).
 *
 * Atum's aliases have no built-in display name. Their plain names ("GPT-6 Luna") arrive with the
 * cloud's model-choice offer; this module keeps the last ones each agent's own offer gave, and the
 * last name each cloud agent's chip showed once its model was confirmed, so a cold start shows the
 * last known real model instead of a guess.
 *
 * Everything here belongs to one signed-in account (`bindModelNamesAccount`, called with the
 * snapshot's identity exactly where the Mac-plan store binds): switching account or signing out
 * forgets the in-memory names, and storage is keyed by account and agent, so account B never sees
 * a name only account A's offers carried. Before an account is bound nothing is read or written.
 * Browser storage is a convenience only: every read and write may fail, and the window works
 * without it.
 */
import type { MatrixSnapshot } from '../../shared/matrix'
import {
  bindMatrixModelNamesAccount,
  type MatrixModelId,
  matrixShowableModelName,
  parseMatrixModel,
  rememberMatrixModelNames
} from '../../shared/matrix-models'

/** `{ [account]: { [agent]: { [alias]: name } } }`: each name with the agent whose offer gave it. */
const NAMES_KEY = 'atum.matrix.model-names.v2'
/** `{ [account]: { [agent]: label } }`: the chip's last confirmed label. */
const AGENT_LABELS_KEY = 'atum.matrix.agent-model-labels.v2'
/** Unscoped keys from before the account binding; removed, never read. */
const LEGACY_KEYS = ['atum.matrix.model-names.v1', 'atum.matrix.agent-model-labels.v1'] as const
const ACCOUNTS_MAX = 8
const AGENTS_MAX = 200
const LABEL_MAX = 160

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

/** Replace one account's agent record, keeping the newest accounts and agents within bounds. */
function update<T>(key: string, account: string, agent: string, value: T): void {
  const all = read<T>(key)
  const agents = { ...(plainRecord(all[account]) ? all[account] : {}) }

  delete agents[agent]
  agents[agent] = value

  const agentKeys = Object.keys(agents).slice(-AGENTS_MAX)
  delete all[account]
  all[account] = Object.fromEntries(agentKeys.map(each => [each, agents[each]!]))

  const accountKeys = Object.keys(all).slice(-ACCOUNTS_MAX)
  write(key, Object.fromEntries(accountKeys.map(each => [each, all[each]!])))
}

let account: string | null = null
/** This account's names, by the agent whose own offer gave them. */
let agentNames = new Map<string, Map<MatrixModelId, string>>()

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

/**
 * Bind the names to the signed-in account (`null` when signed out or signing in). A change
 * forgets every name the previous account taught, then restores this account's own names.
 */
export function bindModelNamesAccount(next: string | null): void {
  if (!bindMatrixModelNamesAccount(next)) {
    return
  }

  account = next
  agentNames = new Map()

  for (const key of LEGACY_KEYS) {
    try {
      storage()?.removeItem(key)
    } catch {
      // Blocked storage keeps nothing to remove.
    }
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

/** The model name this agent's chip last showed once its real model was confirmed. */
export function lastAgentModelLabel(agentPrincipal: string | undefined): string | undefined {
  if (!agentPrincipal || !account) {
    return undefined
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

/** Tests only: drop the binding and the in-memory names. */
export function resetModelNamesForTests(): void {
  account = null
  agentNames = new Map()
}
