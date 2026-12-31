/** Provider IDs for interactive Work sessions on this Mac. */
export const WORK_LOCAL_PLANS = {
  copilot: { title: 'GitHub Copilot', driver: 'acpRegistry' },
  kiro: { title: 'Kiro', driver: 'kiro' },
  'openrouter-free': { title: 'OpenRouter Free', driver: 'opencode' }
} as const

export type WorkLocalPlan = keyof typeof WORK_LOCAL_PLANS
export type WorkLocalPlanAuthAction = 'setup' | 'setup-google' | 'setup-github' | 'logout'
export type WorkLocalPlanAction = WorkLocalPlanAuthAction | 'manage'

export function isWorkLocalPlanAction(plan: WorkLocalPlan, action: unknown): action is WorkLocalPlanAction {
  return action === 'manage' || (plan === 'kiro'
    ? action === 'setup-google' || action === 'setup-github'
    : action === 'setup' || (plan === 'copilot' && action === 'logout'))
}

/**
 * Closed typed outcomes for a local plan auth action (`setup` / `setup-google` / `setup-github` / `logout`).
 * Never carries raw English prose, URLs, or credentials across IPC.
 * - `cancelled`: only when Work explicitly reported `phase: 'cancelled'` for the active flow.
 * - `user_action_required`: Work requires an interactive step this headless action cannot finish.
 * - `out_of_space`: disk-space / `ENOSPC` failure during install or setup.
 * - `unavailable`: Work is off, detached, stopped, unreachable, or the account changed.
 * - `failed`: any other unrecovered setup or sign-out failure.
 */
export const WORK_LOCAL_PLAN_ACTION_CODES = [
  'cancelled',
  'user_action_required',
  'out_of_space',
  'unavailable',
  'failed'
] as const

export type WorkLocalPlanActionCode = (typeof WORK_LOCAL_PLAN_ACTION_CODES)[number]

export function isWorkLocalPlanActionCode(value: unknown): value is WorkLocalPlanActionCode {
  return typeof value === 'string' && (WORK_LOCAL_PLAN_ACTION_CODES as readonly string[]).includes(value)
}

/** Closed typed read errors when local plan availability could not be read. */
export const WORK_LOCAL_PLAN_READ_ERRORS = ['read_failed', 'unavailable'] as const
export type WorkLocalPlanReadError = (typeof WORK_LOCAL_PLAN_READ_ERRORS)[number]

export function isWorkLocalPlanReadError(value: unknown): value is WorkLocalPlanReadError {
  return typeof value === 'string' && (WORK_LOCAL_PLAN_READ_ERRORS as readonly string[]).includes(value)
}

export type WorkLocalPlanState = 'not_installed' | 'signed_out' | 'ready'

export interface WorkLocalPlanEntry {
  state: WorkLocalPlanState
  allowance?: string
}

/**
 * Verified local plan entries for this Mac's Work instance.
 * `readError` is set when Work is unavailable or its provider status could not be read,
 * so callers never confuse a failed read with "checking" or "not installed".
 */
export type WorkLocalPlanStates = Partial<Record<WorkLocalPlan, WorkLocalPlanEntry>> & {
  readError?: WorkLocalPlanReadError
}

export function isWorkLocalPlan(value: unknown): value is WorkLocalPlan {
  return typeof value === 'string' && Object.hasOwn(WORK_LOCAL_PLANS, value)
}

const OUT_OF_SPACE_RE =
  /\bENOSPC\b|no space left on device|insufficient free space|not enough free (?:disk|filesystem metadata) space|free up [\d.,]+\s*(?:[kmgt]?b|bytes?)\s+of disk space/iu

const USER_ACTION_RE = /\binstall opencode\b/iu

/** Detects `ENOSPC` / disk-space errors from either an Error object (incl. nested cause) or a bounded detail string. */
export function isWorkLocalPlanOutOfSpace(value: unknown, depth = 0): boolean {
  if (depth > 3 || value === null || value === undefined) {
    return false
  }

  if (typeof value === 'string') {
    return OUT_OF_SPACE_RE.test(value)
  }

  if (typeof value === 'object') {
    const row = value as { code?: unknown; detail?: unknown; message?: unknown; cause?: unknown }

    if (row.code === 'ENOSPC') {
      return true
    }

    if (typeof row.message === 'string' && OUT_OF_SPACE_RE.test(row.message)) {
      return true
    }

    if (typeof row.detail === 'string' && OUT_OF_SPACE_RE.test(row.detail)) {
      return true
    }

    return isWorkLocalPlanOutOfSpace(row.cause, depth + 1)
  }

  return false
}

/**
 * Maps an internal Work auth failure or error into a closed public code.
 * Never returns raw error prose or claims cancellation without an explicit `cancelled` phase.
 */
export function classifyWorkLocalPlanFailure(value: unknown): WorkLocalPlanActionCode {
  if (isWorkLocalPlanOutOfSpace(value)) {
    return 'out_of_space'
  }

  const text =
    typeof value === 'string'
      ? value
      : value && typeof value === 'object'
        ? typeof (value as { detail?: unknown }).detail === 'string'
          ? (value as { detail: string }).detail
          : typeof (value as { message?: unknown }).message === 'string'
            ? (value as { message: string }).message
            : undefined
        : undefined

  if (text === 'work_setup_unavailable') {
    return 'unavailable'
  }

  if (text && USER_ACTION_RE.test(text)) {
    return 'user_action_required'
  }

  return 'failed'
}

/**
 * True when Work's `ProviderAuthState.interaction` requires interactive user input
 * that the headless local-plan setup socket cannot complete on its own.
 */
export function workLocalPlanInteractionRequiresUserAction(interaction: unknown): boolean {
  if (!interaction || typeof interaction !== 'object' || Array.isArray(interaction)) {
    return false
  }

  const row = interaction as { type?: unknown; requiresConsent?: unknown; acceptsCallback?: unknown }

  if (row.type === 'deviceCode' || row.type === 'terminal' || row.type === 'credentials') {
    return true
  }

  return row.type === 'browser' && (row.requiresConsent === true || row.acceptsCallback === true)
}
