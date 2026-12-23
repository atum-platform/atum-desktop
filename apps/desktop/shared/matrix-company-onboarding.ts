import { z } from 'zod'

import type { MatrixIdentity } from './matrix'

/**
 * Shared client contract for `atum.company-s4-onboarding/1`
 * (REQ-TEAMSPACE-SIMPLE-BASE-01 · Slice S4 — Create -> CoS DM Convergence).
 *
 * Strictly separate from frozen `1.1`/`1.12` company create/directory responses and
 * frozen `1.3` Private CoS wires. Browser-safe: never imports Node-only modules.
 * Every wire schema uses `z.strictObject` so unexpected keys fail closed.
 */
export const COMPANY_ONBOARDING_PROFILE = 'atum.company-s4-onboarding/1' as const
export const COMPANY_ONBOARDING_SCHEMA_VERSION = 1 as const

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u
const ROOM_ID_RE = /^![!-9;-~]{1,255}:[!-~]{1,255}$/u
const MATRIX_USER_ID_RE = /^@[!-9;-~]{1,255}:[!-~]{1,255}$/u

const uuidSchema = z.string().regex(UUID_RE)
const roomIdSchema = z.string().regex(ROOM_ID_RE)
const matrixUserIdSchema = z.string().regex(MATRIX_USER_ID_RE)

export function isValidCompanyOnboardingUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_RE.test(value)
}

export const COMPANY_ONBOARDING_CONVERGENCE_STATES = [
  'held_legacy',
  'not_applicable',
  'preparing',
  'room_ready_greeting_pending',
  'ready',
  'retry_required',
  'suppressed'
] as const
export const CompanyOnboardingConvergenceStateSchema = z.enum(COMPANY_ONBOARDING_CONVERGENCE_STATES)
export type CompanyOnboardingConvergenceState = z.infer<typeof CompanyOnboardingConvergenceStateSchema>

export const COMPANY_ONBOARDING_INTENT_STATES = [
  'pending',
  'claimed',
  'publishing',
  'published',
  'suppressed',
  'failed'
] as const
export const CompanyOnboardingIntentStateSchema = z.enum(COMPANY_ONBOARDING_INTENT_STATES)
export type CompanyOnboardingIntentState = z.infer<typeof CompanyOnboardingIntentStateSchema>

export const COMPANY_ONBOARDING_ERROR_CODES = [
  'invalid',
  'unauthenticated',
  'denied',
  'rollout_held',
  'capability_off',
  'not_found',
  'conflict',
  'update_required',
  'rate_limited',
  'unavailable'
] as const
export const CompanyOnboardingErrorCodeSchema = z.enum(COMPANY_ONBOARDING_ERROR_CODES)
export type CompanyOnboardingErrorCode = z.infer<typeof CompanyOnboardingErrorCodeSchema>

export const CompanyOnboardingSetupHintsSchema = z.strictObject({
  memberCount: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  needsInvites: z.boolean(),
  baseMacReady: z.boolean(),
  funded: z.boolean()
})
export type CompanyOnboardingSetupHints = z.infer<typeof CompanyOnboardingSetupHintsSchema>

/**
 * Closed-key projection returned by `GET` and `POST /api/matrix/v1/companies/{companyId}/onboarding`.
 * Matches Platform `apps/shell/src/lib/company-onboarding-s4.ts#parseOnboardingStatusView`.
 */
export const CompanyOnboardingStatusViewSchema = z.strictObject({
  schemaVersion: z.literal(COMPANY_ONBOARDING_SCHEMA_VERSION),
  companyId: uuidSchema,
  eligible: z.boolean(),
  held: z.boolean(),
  isOwner: z.literal(true),
  convergenceState: CompanyOnboardingConvergenceStateSchema,
  intentState: CompanyOnboardingIntentStateSchema.nullable(),
  adoptionState: z.string().nullable(),
  dmState: z.string().nullable(),
  roomId: roomIdSchema.nullable(),
  agentUserId: matrixUserIdSchema.nullable(),
  agentDisplayName: z.string(),
  greetingState: z.string().nullable(),
  firstRunCompleted: z.boolean(),
  canRetry: z.boolean(),
  setupHints: CompanyOnboardingSetupHintsSchema.nullable()
})
export type CompanyOnboardingStatusView = z.infer<typeof CompanyOnboardingStatusViewSchema>

/** Closed-key `POST /api/matrix/v1/companies/{companyId}/onboarding` request body. */
export const CompanyOnboardingRetryBodySchema = z.strictObject({
  schemaVersion: z.literal(COMPANY_ONBOARDING_SCHEMA_VERSION),
  requestId: uuidSchema,
  action: z.literal('retry')
})
export type CompanyOnboardingRetryBody = z.infer<typeof CompanyOnboardingRetryBodySchema>

const CompanyOnboardingNestedErrorEnvelopeSchema = z.strictObject({
  schemaVersion: z.literal(COMPANY_ONBOARDING_SCHEMA_VERSION),
  error: z.strictObject({
    code: z.string()
  })
})

const CompanyOnboardingFlatErrorEnvelopeSchema = z.strictObject({
  error: z.string()
})

const ERROR_CODE_ALIAS: Readonly<Record<string, CompanyOnboardingErrorCode>> = {
  invalid: 'invalid',
  unauthenticated: 'unauthenticated',
  denied: 'denied',
  rollout_held: 'rollout_held',
  company_rollout_held: 'rollout_held',
  capability_off: 'capability_off',
  not_found: 'not_found',
  conflict: 'conflict',
  update_required: 'update_required',
  contract_unsupported: 'update_required',
  rate_limited: 'rate_limited',
  unavailable: 'unavailable'
}

const STATUS_ERROR_FALLBACK: Readonly<Record<number, CompanyOnboardingErrorCode>> = {
  400: 'invalid',
  401: 'unauthenticated',
  403: 'denied',
  404: 'not_found',
  409: 'conflict',
  426: 'update_required',
  429: 'rate_limited',
  503: 'unavailable'
}

export function decodeCompanyOnboardingStatusResponse(
  raw: unknown,
  expectedCompanyId: string
): CompanyOnboardingStatusView | null {
  if (!isValidCompanyOnboardingUuid(expectedCompanyId)) {
    return null
  }

  const parsed = CompanyOnboardingStatusViewSchema.safeParse(raw)

  if (!parsed.success || parsed.data.companyId !== expectedCompanyId) {
    return null
  }

  return parsed.data
}

/**
 * Decode a non-200 onboarding error response into the closed error vocabulary.
 * Supports both Shell's `{ schemaVersion: 1, error: { code } }` envelope and flat `{ error }`
 * refusal envelopes (such as `rollout_held` / `capability_off`), with canonical HTTP status fallback.
 */
export function decodeCompanyOnboardingErrorCode(raw: unknown, status: number): CompanyOnboardingErrorCode {
  const fallback: CompanyOnboardingErrorCode = STATUS_ERROR_FALLBACK[status] ?? 'unavailable'
  const nested = CompanyOnboardingNestedErrorEnvelopeSchema.safeParse(raw)

  if (nested.success) {
    const mapped = ERROR_CODE_ALIAS[nested.data.error.code]

    if (mapped) {
      return mapped
    }
  }

  const flat = CompanyOnboardingFlatErrorEnvelopeSchema.safeParse(raw)

  if (flat.success) {
    const mapped = ERROR_CODE_ALIAS[flat.data.error]

    if (mapped) {
      return mapped
    }
  }

  return fallback
}

/**
 * True when an error means S4 onboarding is absent, held for App Review, disabled, or unsupported
 * on the server, so Desktop must fall back cleanly to the existing default-channel convergence.
 */
export function isCompanyOnboardingFallbackError(error: CompanyOnboardingErrorCode): boolean {
  return (
    error === 'not_found' ||
    error === 'rollout_held' ||
    error === 'capability_off' ||
    error === 'update_required'
  )
}

/**
 * True when a 200 status view indicates this company/owner does not use S4 CoS DM convergence
 * (held App Review tenant, pre-watermark / rollout-off company, or suppressed onboarding).
 */
export function isCompanyOnboardingFallbackView(view: CompanyOnboardingStatusView): boolean {
  return (
    view.held ||
    !view.eligible ||
    view.convergenceState === 'held_legacy' ||
    view.convergenceState === 'not_applicable' ||
    view.convergenceState === 'suppressed'
  )
}

// ------------------------------------------------------------------ Closed IPC Input Parsers

const CompanyOnboardingGetInputSchema = z.strictObject({
  companyId: uuidSchema
})
export type CompanyOnboardingGetInput = z.infer<typeof CompanyOnboardingGetInputSchema>

const CompanyOnboardingRetryInputSchema = z.strictObject({
  companyId: uuidSchema,
  requestId: uuidSchema
})
export type CompanyOnboardingRetryInput = z.infer<typeof CompanyOnboardingRetryInputSchema>

export function parseCompanyOnboardingGetInput(value: unknown): CompanyOnboardingGetInput | null {
  const parsed = CompanyOnboardingGetInputSchema.safeParse(value)

  return parsed.success ? parsed.data : null
}

export function parseCompanyOnboardingRetryInput(value: unknown): CompanyOnboardingRetryInput | null {
  const parsed = CompanyOnboardingRetryInputSchema.safeParse(value)

  return parsed.success ? parsed.data : null
}

// ------------------------------------------------------------------ Renderer-Facing Results & Bridge

export interface CompanyOnboardingFailure {
  readonly ok: false
  readonly error: CompanyOnboardingErrorCode
  readonly status?: number
}

export type CompanyOnboardingResult =
  | { readonly ok: true; readonly view: CompanyOnboardingStatusView }
  | CompanyOnboardingFailure

/** Renderer-facing bridge exposed on `window.atumMatrix.companyOnboarding`. */
export interface MatrixCompanyOnboardingBridge {
  get(companyId: string, identity?: MatrixIdentity): Promise<CompanyOnboardingResult>
  retry(
    companyId: string,
    input: { requestId: string },
    identity?: MatrixIdentity
  ): Promise<CompanyOnboardingResult>
}
