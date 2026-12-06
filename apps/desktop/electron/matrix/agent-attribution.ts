import {
  decodeMatrixAgentAttributionResponse,
  isValidAgentAttributionMxid,
  MATRIX_AGENT_ATTRIBUTION_BATCH_MAX,
  type MatrixAgentAttributionErrorCode,
  type MatrixVerifiedAgentAttribution
} from '../../shared/matrix-agent-attribution'

import type { NativeGrant } from './authorization'
import { readDomainJson } from './domain'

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
const RETRY_AFTER_MAX_SECONDS = 86_400

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function parseRetryAfter(headers: Headers): number | undefined {
  const raw = headers.get('Retry-After')?.trim()

  if (!raw || !/^\d+$/.test(raw)) {
    return undefined
  }

  const seconds = Number(raw)

  return Number.isSafeInteger(seconds) && seconds >= 1 && seconds <= RETRY_AFTER_MAX_SECONDS
    ? seconds
    : undefined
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

  let response: Response

  try {
    response = await fetch(`${resource}/agents/attribution`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${grant.accessToken}`,
        Accept: 'application/json',
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ mxids: input.mxids }),
      redirect: 'error',
      credentials: 'omit',
      cache: 'no-store',
      signal
    })
  } catch (error) {
    if (signal.aborted) {
      throw new MatrixAgentAttributionError('cancelled')
    }

    throw new MatrixAgentAttributionError('unavailable')
  }

  if (response.status !== 200) {
    const retryAfter = response.status === 429 ? parseRetryAfter(response.headers) : undefined
    await response.body?.cancel()

    if (response.status === 400) {
      throw new MatrixAgentAttributionError('invalid')
    }

    if (response.status === 401) {
      throw new MatrixAgentAttributionError('authentication')
    }

    if (response.status === 403) {
      throw new MatrixAgentAttributionError('forbidden')
    }

    if (response.status === 429) {
      throw new MatrixAgentAttributionError('rate_limited', retryAfter)
    }

    throw new MatrixAgentAttributionError('unavailable')
  }

  if (!response.headers.get('content-type')?.startsWith('application/json')) {
    await response.body?.cancel()
    throw new MatrixAgentAttributionError('unavailable')
  }

  let data: unknown

  try {
    data = await readDomainJson(response, MAX_RESPONSE_BYTES)
  } catch {
    if (signal.aborted) {
      throw new MatrixAgentAttributionError('cancelled')
    }

    throw new MatrixAgentAttributionError('unavailable')
  }

  if (signal.aborted) {
    throw new MatrixAgentAttributionError('cancelled')
  }

  const decoded = decodeMatrixAgentAttributionResponse(data, input.mxids)

  if (!decoded) {
    throw new MatrixAgentAttributionError('unavailable')
  }

  return decoded
}
