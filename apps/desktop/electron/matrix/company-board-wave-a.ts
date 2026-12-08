import {
  MATRIX_COMPANY_MAX_BODY_CEILING,
  MATRIX_COMPANY_TOO_LARGE,
  type MatrixCompanyNativeContext,
  MatrixCompanyNativeError,
  matrixCompanyNativeFetch,
  matrixCompanyStatusError
} from '../../shared/matrix-company-ai'
import {
  parseWaveAAnswer,
  type WaveACommand,
  WaveACommandSchema,
  type WaveAError,
  type WaveAResult
} from '../../shared/matrix-team-space-board-wave-a'

import { requireMatrixCaller } from './ipc-policy'

/**
 * Teamspace Wave A board (REQ-TEAMSPACE-ARCH-01) on the native domain grant: one closed command per POST to
 * `/companies/{companyId}/board/wave-a`. A 409 whose body says `expired` is an approval past its window;
 * any other 409 is a stale revision. Both stay distinct so the card can say which.
 */
const UUID = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/u

/**
 * A conforming answer carries up to 30 approvals per card with payloads up to 16 KiB each, so even a five-card
 * page can pass the general 2 MiB cap. Wave A alone reads up to the shared 32 MiB ceiling; other routes keep 2 MiB.
 * One card is at most about 0.5 MiB (30 × 16 KiB of payloads plus its fields), so a single-card read always fits;
 * a grouped read of several groups can still pass the ceiling, and answers `too_large` so the board asks again
 * with fewer cards per group.
 */
export const WAVE_A_MAX_BODY_BYTES = MATRIX_COMPANY_MAX_BODY_CEILING

export async function requestTeamSpaceBoardWaveA(
  context: MatrixCompanyNativeContext,
  companyId: string,
  command: WaveACommand
): Promise<unknown> {
  const result = await matrixCompanyNativeFetch(context, {
    method: 'POST',
    path: `/companies/${companyId}/board/wave-a`,
    body: command,
    maxBodyBytes: WAVE_A_MAX_BODY_BYTES
  })

  if (result.status === 409) {
    const expired = result.body !== null && typeof result.body === 'object' &&
      (result.body as { state?: unknown }).state === 'expired'

    throw new MatrixCompanyNativeError('conflict', undefined, expired ? 'expired' : undefined)
  }

  if (result.status !== 200) {
    throw matrixCompanyStatusError(result.status)
  }

  return result.body
}

export interface TeamSpaceBoardWaveAContext {
  event: Parameters<typeof requireMatrixCaller>[0]
  ui: Parameters<typeof requireMatrixCaller>[1]
  uiUrl: string
  enabled: boolean
  closing: boolean
  available: () => boolean
  call: (companyId: string, command: WaveACommand) => Promise<unknown>
}

const NATIVE_TO_WAVE_A: Readonly<Record<string, WaveAError>> = {
  authentication: 'authentication',
  denied: 'denied',
  missing: 'missing',
  conflict: 'conflict',
  limit: 'limit',
  invalid: 'invalid',
  cancelled: 'cancelled'
}

export function teamSpaceBoardWaveAFailure(error: unknown): { ok: false; error: WaveAError } {
  if (error instanceof Error && error.message === 'matrix_domain_signed_out') {
    return { ok: false, error: 'authentication' }
  }

  if (error instanceof MatrixCompanyNativeError) {
    if (error.code === 'conflict' && error.errorCode === 'expired') {
      return { ok: false, error: 'expired' }
    }

    if (error.code === 'unavailable' && error.errorCode === MATRIX_COMPANY_TOO_LARGE) {
      return { ok: false, error: 'too_large' }
    }

    return { ok: false, error: NATIVE_TO_WAVE_A[error.code] ?? 'unavailable' }
  }

  // A malformed or unreadable answer is the route's 503, never a partial card.
  return { ok: false, error: 'unavailable' }
}

/** The renderer's one Wave A call: caller fence, closed command, typed answer. */
export async function handleTeamSpaceBoardWaveA(
  input: unknown,
  context: TeamSpaceBoardWaveAContext
): Promise<WaveAResult<unknown>> {
  requireMatrixCaller(context.event, context.ui, context.uiUrl)

  if (!context.enabled || context.closing) {
    return { ok: false, error: 'unavailable' }
  }

  if (!context.available()) {
    return { ok: false, error: 'authentication' }
  }

  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    return { ok: false, error: 'invalid' }
  }

  const { companyId, command } = input as { companyId?: unknown; command?: unknown }
  const parsed = WaveACommandSchema.safeParse(command)

  if (typeof companyId !== 'string' || !UUID.test(companyId) || !parsed.success) {
    return { ok: false, error: 'invalid' }
  }

  try {
    const raw = await context.call(companyId, parsed.data)

    return { ok: true, value: parseWaveAAnswer(parsed.data.operation, raw) }
  } catch (error) {
    return teamSpaceBoardWaveAFailure(error)
  }
}
