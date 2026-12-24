import { MATRIX_READINESS_TIMINGS } from './readiness'

/**
 * Whether a cold first sign-in still owes the default assistant local setup.
 *
 * `setUpAssistant`'s entry guard reads the assistant's placement, but on a brand-new account
 * that guard runs before any roster exists. The roster sync inside setup is the first answer,
 * and it can say the platform already placed the assistant in the cloud. Local executor
 * enrollment is then both unwanted (the cloud is answering) and refused by the platform
 * (`cloud_answering`), so it must not start. A local assistant is unchanged.
 */
export function matrixAssistantSetupRunsLocally(input: { cloudOnly: boolean }): boolean {
  return !input.cloudOnly
}

export type MatrixAssistantSetupRetryCode = 'rate_limited' | 'agent_roster_unavailable'

/**
 * How long a cold setup waits before asking for the roster again.
 *
 * A first roster read that fails (or a sync that throws) before naming the product default is
 * not a setup failure: the assistant may already be in the cloud, and the next read decides.
 * Returning a delay keeps `assistantSetupState` pending and lets the existing readiness gate
 * resume setup at the same first-backoff cadence it uses for every other retry.
 */
export function matrixAssistantSetupRosterRetry(input: { placementKnown: boolean }): number | undefined {
  return input.placementKnown ? undefined : MATRIX_READINESS_TIMINGS.backoffMs[0]
}

/**
 * Translate a scheduled setup retry deadline into the readiness gate's check result.
 *
 * True enrollment 429s keep `code: 'rate_limited'` so the UI can show the cooldown timestamp,
 * whereas a roster-discovery retry reports `code: 'agent_roster_unavailable'` so logs and UI
 * stay honest instead of falsely claiming the user is rate-limited.
 */
export function matrixAssistantSetupRetryCheck(input: {
  retryAt: number | undefined
  code?: MatrixAssistantSetupRetryCode
  now?: number
}): { ok: false; code: MatrixAssistantSetupRetryCode; retryAt: number } | undefined {
  const now = input.now ?? Date.now()

  if (input.retryAt !== undefined && input.retryAt > now) {
    return { ok: false, code: input.code ?? 'rate_limited', retryAt: input.retryAt }
  }

  return undefined
}

/**
 * The account's `localExecutorRequired` answer for one enrollment target.
 *
 * An unnamed target is the default assistant. A named principal follows its runtime when this
 * Mac knows its authenticated placement. Unknown placement never authorizes local enrollment.
 */
export function matrixLocalExecutorRequired(input: {
  principal: string | undefined
  defaultCloudOnly: boolean | undefined
  namedCloudOnly: (principal: string) => boolean | undefined
}): boolean {
  const cloudOnly =
    input.principal === undefined ? input.defaultCloudOnly : input.namedCloudOnly(input.principal)

  return cloudOnly === false
}
