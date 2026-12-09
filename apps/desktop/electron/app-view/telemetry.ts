/**
 * app-view/telemetry.ts
 *
 * Privacy-safe P0 device timing, memory, crash and idle telemetry for app views (A4-S2D / T10).
 *
 * Every emitted field is closed-vocabulary or a bounded non-negative integer.
 * Zero URLs, zero paths, zero query/fragment strings, zero account/user/room/session/view IDs,
 * zero app slugs and zero free text ever reach the telemetry record or main.log line.
 */

import type { AppViewError } from '../../shared/app-view/ipc'

export type AppViewTelemetryRung = 'cold_create' | 'reuse_navigate' | 'reload_in_place'

export type AppViewTelemetryEvent = 'open_complete' | 'open_failed' | 'crash' | 'teardown'

export type AppViewTelemetryOutcome =
  | 'ready'
  | 'destroyed'
  | 'superseded'
  | 'policy_mismatch'
  | 'revoked'
  | 'crashed'
  | AppViewError

export interface AppViewTelemetryRecord {
  rung: AppViewTelemetryRung
  event: AppViewTelemetryEvent
  outcome: AppViewTelemetryOutcome
  manifestMs?: number
  launchMs?: number
  loadToPaintMs?: number
  totalMs?: number
  idleMs?: number
  guestRssKb?: number
}

const RUNGS: ReadonlySet<AppViewTelemetryRung> = new Set(['cold_create', 'reuse_navigate', 'reload_in_place'])

const EVENTS: ReadonlySet<AppViewTelemetryEvent> = new Set(['open_complete', 'open_failed', 'crash', 'teardown'])

const OUTCOMES: ReadonlySet<AppViewTelemetryOutcome> = new Set([
  'ready',
  'destroyed',
  'superseded',
  'policy_mismatch',
  'revoked',
  'crashed',
  'not_linked',
  'unlinked',
  'membership_inactive',
  'app_unavailable',
  'app_version_incompatible',
  'route_unknown',
  'route_session_not_required',
  'temporarily_unavailable',
  'rate_limited',
  'security_failure',
  'navigation_blocked',
  'load_failed',
  'account_unavailable'
])

function nonNegativeInt(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    return undefined
  }

  return Math.min(Number.MAX_SAFE_INTEGER, Math.round(value))
}

/**
 * Narrow any candidate telemetry payload onto the closed schema. Unknown properties,
 * out-of-vocabulary strings, NaN/Infinity and negative numbers are dropped.
 */
export function sanitizeAppViewTelemetry(input: AppViewTelemetryRecord): AppViewTelemetryRecord {
  const rung: AppViewTelemetryRung = RUNGS.has(input.rung) ? input.rung : 'cold_create'
  const event: AppViewTelemetryEvent = EVENTS.has(input.event) ? input.event : 'teardown'
  const outcome: AppViewTelemetryOutcome = OUTCOMES.has(input.outcome) ? input.outcome : 'load_failed'

  const manifestMs = nonNegativeInt(input.manifestMs)
  const launchMs = nonNegativeInt(input.launchMs)
  const loadToPaintMs = nonNegativeInt(input.loadToPaintMs)
  const totalMs = nonNegativeInt(input.totalMs)
  const idleMs = nonNegativeInt(input.idleMs)
  const guestRssKb = nonNegativeInt(input.guestRssKb)

  return {
    rung,
    event,
    outcome,
    ...(manifestMs === undefined ? {} : { manifestMs }),
    ...(launchMs === undefined ? {} : { launchMs }),
    ...(loadToPaintMs === undefined ? {} : { loadToPaintMs }),
    ...(totalMs === undefined ? {} : { totalMs }),
    ...(idleMs === undefined ? {} : { idleMs }),
    ...(guestRssKb === undefined ? {} : { guestRssKb })
  }
}

/**
 * Closed-code main.log line:
 * `[Matrix] app view event=<event> rung=<rung> outcome=<outcome> [metrics...]`
 * Strictly zero identifiers, URLs, paths, slugs or free text.
 */
export function appViewTelemetryLogLine(input: AppViewTelemetryRecord): string {
  const clean = sanitizeAppViewTelemetry(input)

  const parts = [
    '[Matrix] app view',
    `event=${clean.event}`,
    `rung=${clean.rung}`,
    `outcome=${clean.outcome}`
  ]

  if (clean.manifestMs !== undefined) {
    parts.push(`manifest_ms=${clean.manifestMs}`)
  }

  if (clean.launchMs !== undefined) {
    parts.push(`launch_ms=${clean.launchMs}`)
  }

  if (clean.loadToPaintMs !== undefined) {
    parts.push(`load_to_paint_ms=${clean.loadToPaintMs}`)
  }

  if (clean.totalMs !== undefined) {
    parts.push(`total_ms=${clean.totalMs}`)
  }

  if (clean.idleMs !== undefined) {
    parts.push(`idle_ms=${clean.idleMs}`)
  }

  if (clean.guestRssKb !== undefined) {
    parts.push(`guest_rss_kb=${clean.guestRssKb}`)
  }

  return parts.join(' ')
}

export interface ProcessMetricLike {
  pid?: number
  memory?: { workingSetSize?: number }
}

/** Read a guest OS process's working set in KiB from Electron's app metrics, fail-safe. */
export function guestWorkingSetKb(
  metrics: ReadonlyArray<ProcessMetricLike> | null | undefined,
  pid: number
): number | undefined {
  if (!Array.isArray(metrics) || !Number.isFinite(pid) || pid <= 0) {
    return undefined
  }

  const metric = metrics.find(entry => entry?.pid === pid)

  return nonNegativeInt(metric?.memory?.workingSetSize)
}
