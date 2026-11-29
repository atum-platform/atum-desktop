/**
 * The window's memory of real model names (owner 2026-11-28: the model moniker line is retired).
 *
 * Atum's aliases have no built-in display name. Their plain names ("GPT-6 Luna") arrive with the
 * cloud's model-choice offer; this module keeps the last ones seen across launches, and the last
 * name each cloud agent's chip showed, so a cold start shows the last known real model instead of
 * a guess, and a loading word when nothing is known. Browser storage is a convenience only: every
 * read and write may fail, and the window works without it.
 */
import type { MatrixSnapshot } from '../../shared/matrix'
import { knownMatrixModelNames, rememberMatrixModelNames } from '../../shared/matrix-models'

const NAMES_KEY = 'atum.matrix.model-names.v1'
const AGENT_LABELS_KEY = 'atum.matrix.agent-model-labels.v1'
const AGENT_LABELS_MAX = 200
const LABEL_MAX = 160

function read(key: string): unknown {
  try {
    const raw = window.localStorage?.getItem(key)

    return raw ? JSON.parse(raw) : undefined
  } catch {
    return undefined
  }
}

function write(key: string, value: unknown): void {
  try {
    window.localStorage?.setItem(key, JSON.stringify(value))
  } catch {
    // A private window or blocked storage: the names are learned again from the next offer.
  }
}

let restored = false

/** Load the names a previous launch learned, once. */
function restore(): void {
  if (restored || typeof window === 'undefined') {
    return
  }

  restored = true
  const saved = read(NAMES_KEY)

  if (Array.isArray(saved)) {
    rememberMatrixModelNames(
      saved.flatMap(row =>
        row && typeof row === 'object' && typeof row.alias === 'string' && typeof row.name === 'string'
          ? [{ alias: row.alias, name: row.name }]
          : []
      )
    )
  }
}

restore()

/** Learn the plain names an offer carries, and keep them for the next launch. */
export function learnMatrixModelNames(rows: readonly { alias: string; name?: string }[] | undefined): void {
  restore()

  if (rememberMatrixModelNames(rows)) {
    write(NAMES_KEY, knownMatrixModelNames())
  }
}

/** Every cloud agent's offer in a snapshot names Atum's models. */
export function learnSnapshotModelNames(snapshot: Pick<MatrixSnapshot, 'agents'> | undefined): void {
  for (const agent of snapshot?.agents ?? []) {
    learnMatrixModelNames(agent.cloudModel?.models)
  }
}

function agentLabels(): Record<string, string> {
  const saved = read(AGENT_LABELS_KEY)

  return saved && typeof saved === 'object' && !Array.isArray(saved) ? (saved as Record<string, string>) : {}
}

/** The model name this agent's chip last showed once its real model was known. */
export function lastAgentModelLabel(agentPrincipal: string | undefined): string | undefined {
  if (!agentPrincipal) {
    return undefined
  }

  const label = agentLabels()[agentPrincipal]

  return typeof label === 'string' && label.trim() && label.length <= LABEL_MAX ? label : undefined
}

/** Keep the name this agent's chip shows now that its real model is known. */
export function keepAgentModelLabel(agentPrincipal: string | undefined, label: string | undefined): void {
  if (!agentPrincipal || !label?.trim() || label.length > LABEL_MAX) {
    return
  }

  const labels = agentLabels()

  if (labels[agentPrincipal] === label) {
    return
  }

  delete labels[agentPrincipal]
  const next = { ...labels, [agentPrincipal]: label }
  const keys = Object.keys(next)

  write(
    AGENT_LABELS_KEY,
    keys.length > AGENT_LABELS_MAX ? Object.fromEntries(keys.slice(-AGENT_LABELS_MAX).map(key => [key, next[key]])) : next
  )
}
