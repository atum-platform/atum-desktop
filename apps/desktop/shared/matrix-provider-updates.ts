/**
 * REQ-PROVIDER-AUTO-UPDATE-01: what the Matrix window may know about background AI plan updates.
 *
 * Main keeps ChatGPT, Claude, Antigravity and OpenCode current on this Mac through T3 Work's own
 * `server.refreshProviders` / `server.updateProvider` RPCs, only while no turn runs on that plan.
 * The window reads this read-only projection (no versions, commands or error text) and asks for
 * `check` / `update` / `retry` through the owner-checked `matrix:work:request` channel.
 */
import type { DesktopLocale } from './desktop-locale'
import { type MatrixProviderUpdatesPlainKey, matrixProviderUpdatesText } from './matrix-provider-updates-copy'

export const PROVIDER_UPDATE_PLANS = ['codex', 'claude', 'antigravity', 'opencode'] as const
export type ProviderUpdatePlan = (typeof PROVIDER_UPDATE_PLANS)[number]

/** Plain product names, the same in every language (`{plan}`). */
export const PROVIDER_UPDATE_PLAN_NAMES: Record<ProviderUpdatePlan, string> = {
  codex: 'ChatGPT',
  claude: 'Claude',
  antigravity: 'Antigravity',
  opencode: 'OpenCode'
}

/** T3 Work's built-in provider instance for each plan (`PLAN_PROVIDER_BY_INSTANCE`). */
export const PROVIDER_UPDATE_INSTANCES: Record<ProviderUpdatePlan, string> = {
  codex: 'codex',
  claude: 'claudeAgent',
  antigravity: 'antigravity',
  opencode: 'opencode'
}

export type ProviderUpdatePlanState =
  | 'up_to_date'
  | 'checking'
  | 'available'
  | 'waiting_for_turn'
  | 'updating'
  | 'updated'
  | 'failed'

export interface ProviderUpdatePlanStatus {
  plan: ProviderUpdatePlan
  state: ProviderUpdatePlanState
}

export interface ProviderUpdatesSnapshot {
  /** Installed, enabled plans T3 can update in one step, in `PROVIDER_UPDATE_PLANS` order. */
  plans: ProviderUpdatePlanStatus[]
  /** A check is running. */
  checking: boolean
  /** The Mac is offline; updates resume when it is back. */
  offline: boolean
}

export type ProviderUpdateAction = 'check' | 'update' | 'retry'

export function isProviderUpdatePlan(value: unknown): value is ProviderUpdatePlan {
  return typeof value === 'string' && (PROVIDER_UPDATE_PLANS as readonly string[]).includes(value)
}

export function isProviderUpdateAction(value: unknown): value is ProviderUpdateAction {
  return value === 'check' || value === 'update' || value === 'retry'
}

const PLAN_STATES = new Set<ProviderUpdatePlanState>(['up_to_date', 'checking', 'available', 'waiting_for_turn', 'updating', 'updated', 'failed'])

/** The window's guard on what main pushes: anything malformed reads as "nothing to show". */
export function parseProviderUpdatesSnapshot(value: unknown): ProviderUpdatesSnapshot | null {
  if (!value || typeof value !== 'object') {return null}
  const row = value as Partial<Record<keyof ProviderUpdatesSnapshot, unknown>>

  if (!Array.isArray(row.plans) || typeof row.checking !== 'boolean' || typeof row.offline !== 'boolean') {return null}
  const plans: ProviderUpdatePlanStatus[] = []

  for (const each of row.plans) {
    const plan = (each as { plan?: unknown } | null)?.plan
    const state = (each as { state?: unknown } | null)?.state

    if (!isProviderUpdatePlan(plan) || typeof state !== 'string' || !PLAN_STATES.has(state as ProviderUpdatePlanState)) {return null}
    plans.push({ plan, state: state as ProviderUpdatePlanState })
  }

  return { plans, checking: row.checking, offline: row.offline }
}

/** The quiet row's one line, and the fallback control it offers (copy spec §5.2). */
export interface ProviderUpdatesLine {
  /** The winning state, or `offline`. */
  state: ProviderUpdatePlanState | 'offline'
  text: string
  /** Set when exactly one plan carries the winning state. */
  plan?: ProviderUpdatePlan
  action?: 'updateNow' | 'tryAgain'
}

const LINE_ORDER: ReadonlyArray<ProviderUpdatePlanState | 'offline'> = [
  'updating', 'waiting_for_turn', 'failed', 'offline', 'available', 'checking', 'updated', 'up_to_date'
]

const AGGREGATE: Record<ProviderUpdatePlanState | 'offline', MatrixProviderUpdatesPlainKey> = {
  updating: 'providerUpdates.status.updatingInBackground',
  waiting_for_turn: 'providerUpdates.status.waitingForTask',
  failed: 'providerUpdates.status.failed',
  offline: 'providerUpdates.status.offline',
  available: 'providerUpdates.status.updateAvailable',
  checking: 'providerUpdates.status.checking',
  updated: 'providerUpdates.status.updated',
  up_to_date: 'providerUpdates.status.upToDate'
}

function planLine(locale: DesktopLocale, state: ProviderUpdatePlanState, name: string): string | undefined {
  switch (state) {
    case 'updating': return matrixProviderUpdatesText(locale, 'providerUpdates.status.updatingPlan', { plan: name })

    case 'waiting_for_turn': return matrixProviderUpdatesText(locale, 'providerUpdates.status.waitingForPlanTask', { plan: name })

    case 'failed': return matrixProviderUpdatesText(locale, 'providerUpdates.status.failedPlan', { plan: name })

    case 'available': return matrixProviderUpdatesText(locale, 'providerUpdates.status.updateAvailableForPlan', { plan: name })

    case 'updated': return matrixProviderUpdatesText(locale, 'providerUpdates.status.updatedPlan', { plan: name })

    default: return undefined
  }
}

/** Highest priority wins: updating › waiting › failed › offline › available › checking › updated › up to date. */
export function providerUpdatesLine(snapshot: ProviderUpdatesSnapshot, locale: DesktopLocale): ProviderUpdatesLine {
  const present = (state: ProviderUpdatePlanState | 'offline') => state === 'offline'
    ? snapshot.offline
    : state === 'checking'
      ? snapshot.checking || snapshot.plans.some(each => each.state === 'checking')
      : snapshot.plans.some(each => each.state === state)

  const state = LINE_ORDER.find(present) ?? 'up_to_date'
  const action = state === 'failed' ? 'tryAgain' as const : state === 'available' ? 'updateNow' as const : undefined
  const holders = state === 'offline' ? [] : snapshot.plans.filter(each => each.state === state)

  if (holders.length === 1 && state !== 'offline' && state !== 'checking' && state !== 'up_to_date') {
    const plan = holders[0].plan
    const text = planLine(locale, state, PROVIDER_UPDATE_PLAN_NAMES[plan])

    if (text) {return { state, text, plan, ...(action ? { action } : {}) }}
  }

  return { state, text: matrixProviderUpdatesText(locale, AGGREGATE[state]), ...(action ? { action } : {}) }
}

/** What the rail's one update pill folds in when no Atum update is pending (§5.2): attention › available › updating. */
export type ProviderUpdatesPillState = 'failed' | 'available' | 'updating'

export function providerUpdatesPillState(snapshot: ProviderUpdatesSnapshot | null | undefined): ProviderUpdatesPillState | null {
  if (!snapshot) {return null}
  const has = (state: ProviderUpdatePlanState) => snapshot.plans.some(each => each.state === state)

  return has('failed') ? 'failed' : has('available') ? 'available' : has('updating') ? 'updating' : null
}
