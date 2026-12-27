import {
  decodeMatrixAgentAttributionResponse,
  isValidAgentAttributionMxid,
  MATRIX_AGENT_ATTRIBUTION_BATCH_MAX,
  type MatrixAgentAttributionErrorCode,
  type MatrixVerifiedAgentAttribution
} from '../../shared/matrix-agent-attribution'

import type { NativeGrant } from './authorization'
import { fetchDomainJson, type FetchDomainJsonResult, parseRetryAfter } from './domain-http'

export type MatrixAgentAttributionInternalErrorCode = MatrixAgentAttributionErrorCode | 'cancelled'

export class MatrixAgentAttributionError extends Error {
  constructor(
    readonly code: MatrixAgentAttributionInternalErrorCode,
    readonly retryAfterSeconds?: number
  ) {
    super(`matrix_agent_attribution_${code}`)
  }
}

const MAX_RESPONSE_BYTES = 32_768

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/**
 * Validates the closed `{ mxids }` request payload for `POST /api/matrix/v1/agents/attribution`.
 * Rejects empty batches, >20 entries, human/`@app-*` MXIDs, malformed IDs, and unexpected keys
 * before any network request is sent.
 */
export function parseMatrixAgentAttributionRequest(value: unknown): { mxids: string[] } {
  if (!isPlainObject(value)) {
    throw new MatrixAgentAttributionError('invalid')
  }

  const keys = Object.keys(value)

  if (keys.length !== 1 || keys[0] !== 'mxids' || !Array.isArray(value.mxids)) {
    throw new MatrixAgentAttributionError('invalid')
  }

  const raw = value.mxids

  if (raw.length < 1 || raw.length > MATRIX_AGENT_ATTRIBUTION_BATCH_MAX) {
    throw new MatrixAgentAttributionError('invalid')
  }

  const unique: string[] = []
  const seen = new Set<string>()

  for (const item of raw) {
    if (!isValidAgentAttributionMxid(item)) {
      throw new MatrixAgentAttributionError('invalid')
    }

    if (!seen.has(item)) {
      seen.add(item)
      unique.push(item)
    }
  }

  return { mxids: unique }
}

/**
 * Calls `POST ${resource}/agents/attribution` with Bearer-only auth, zero cookies/Origin,
 * no query string, and strict response decoding. Non-200 responses always throw an explicit
 * error code (never returning `{}` on failure).
 */
export async function requestMatrixAgentAttribution(
  resource: string,
  grant: Pick<NativeGrant, 'accessToken'>,
  mxids: readonly string[],
  signal: AbortSignal
): Promise<Readonly<Record<string, MatrixVerifiedAgentAttribution>>> {
  const input = parseMatrixAgentAttributionRequest({ mxids })
  signal.throwIfAborted()

  let result: FetchDomainJsonResult

  try {
    result = await fetchDomainJson({
      url: `${resource}/agents/attribution`,
      method: 'POST',
      token: grant.accessToken,
      body: { mxids: input.mxids },
      credentials: 'omit',
      cache: 'no-store',
      signal,
      maxBytes: MAX_RESPONSE_BYTES,
      readStatuses: [200],
      swallowJsonError: true
    })
  } catch {
    if (signal.aborted) {
      throw new MatrixAgentAttributionError('cancelled')
    }

    throw new MatrixAgentAttributionError('unavailable')
  }

  if (result.status !== 200) {
    if (result.status === 400) {
      throw new MatrixAgentAttributionError('invalid')
    }

    if (result.status === 401) {
      throw new MatrixAgentAttributionError('authentication')
    }

    if (result.status === 403) {
      throw new MatrixAgentAttributionError('forbidden')
    }

    if (result.status === 429) {
      throw new MatrixAgentAttributionError('rate_limited', parseRetryAfter(result.response.headers))
    }

    throw new MatrixAgentAttributionError('unavailable')
  }

  if (!result.okJson) {
    throw new MatrixAgentAttributionError(signal.aborted ? 'cancelled' : 'unavailable')
  }

  const decoded = decodeMatrixAgentAttributionResponse(result.value, input.mxids)

  if (!decoded) {
    throw new MatrixAgentAttributionError('unavailable')
  }

  return decoded
}
