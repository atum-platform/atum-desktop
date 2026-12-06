/**
 * MSG-SLICE-4 / MSG-SLICE-5: verified assistant owner attribution contracts.
 *
 * Only same-homeserver `@agent-<20hex>:<host>` MXIDs may ever be queried against
 * `POST /api/matrix/v1/agents/attribution`. Human MXIDs, `@app-*` bots, remote
 * agents, and malformed IDs are filtered out locally before hitting the network.
 */

export const MATRIX_AGENT_MXID_RE = /^@agent-[0-9a-f]{20}:[A-Za-z0-9.-]{1,253}(?::[0-9]{1,5})?$/
export const MATRIX_AGENT_MXID_MAX_BYTES = 255
export const MATRIX_AGENT_ATTRIBUTION_BATCH_MAX = 20

const OWNER_MXID_RE = /^@[^:\s,]{1,255}:[^\s,]{1,255}$/
const DISPLAY_NAME_MAX_LENGTH = 256
const utf8Encoder = new TextEncoder()

export type MatrixAgentOwnerKind = 'human' | 'organization'

export interface MatrixVerifiedAgentAttribution {
  ownerMxid: string | null
  ownerDisplayName: string
  assistantDisplayName: string
  kind: 'assistant'
  ownerKind?: MatrixAgentOwnerKind
}

export type MatrixAgentAttributionErrorCode =
  | 'invalid'
  | 'authentication'
  | 'forbidden'
  | 'rate_limited'
  | 'unavailable'

export type MatrixAgentAttributionResult =
  | { ok: true; agents: Readonly<Record<string, MatrixVerifiedAgentAttribution>> }
  | { ok: false; code: MatrixAgentAttributionErrorCode; retryAfterSeconds?: number }

export interface MatrixAgentAttributionBridge {
  lookup(
    mxids: readonly string[],
    identity?: { userId: string; deviceId: string }
  ): Promise<MatrixAgentAttributionResult>
}

function utf8ByteLength(value: string): number {
  return utf8Encoder.encode(value).length
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

export function matrixAgentServerName(userId: string): string {
  const colon = userId.indexOf(':')

  return colon > 0 ? userId.slice(colon + 1) : ''
}

/** True only for syntactically valid `@agent-<20hex>:<host>` MXIDs within 255 UTF-8 bytes. */
export function isValidAgentAttributionMxid(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    utf8ByteLength(value) <= MATRIX_AGENT_MXID_MAX_BYTES &&
    MATRIX_AGENT_MXID_RE.test(value)
  )
}

/**
 * True only for `@agent-<20hex>:<ownHomeserver>` MXIDs that belong to the signed-in
 * account's homeserver. Human MXIDs, `@app-*` bots, and federated look-alikes return false.
 */
export function isQueryEligibleAgentMxid(userId: string | undefined, ownHomeserver: string): boolean {
  return Boolean(
    userId &&
      ownHomeserver.length > 0 &&
      isValidAgentAttributionMxid(userId) &&
      matrixAgentServerName(userId) === ownHomeserver
  )
}

/** Deduplicated eligible `@agent-<20hex>:<ownHomeserver>` MXIDs preserving first-seen order. */
export function filterEligibleAgentMxids(
  mxids: readonly (string | undefined)[],
  ownHomeserver: string
): string[] {
  if (!ownHomeserver) {
    return []
  }

  const seen = new Set<string>()
  const result: string[] = []

  for (const mxid of mxids) {
    if (mxid && isQueryEligibleAgentMxid(mxid, ownHomeserver) && !seen.has(mxid)) {
      seen.add(mxid)
      result.push(mxid)
    }
  }

  return result
}

type DecodedEntryOutcome =
  | { status: 'verified'; entry: MatrixVerifiedAgentAttribution }
  | { status: 'omit' }
  | { status: 'invalid' }

function decodeVerifiedEntry(value: unknown): DecodedEntryOutcome {
  if (!isPlainObject(value)) {
    return { status: 'invalid' }
  }

  const { ownerMxid, ownerDisplayName, assistantDisplayName, kind, ownerKind } = value

  // Forward-compat: downgrade unknown assistant/owner kinds to unverified (omit) instead of failing the batch.
  if (typeof kind === 'string' && kind !== 'assistant') {
    return { status: 'omit' }
  }

  if (kind !== 'assistant') {
    return { status: 'invalid' }
  }

  let parsedOwnerKind: MatrixAgentOwnerKind | undefined

  if (ownerKind !== undefined) {
    if (ownerKind === 'human' || ownerKind === 'organization') {
      parsedOwnerKind = ownerKind
    } else if (typeof ownerKind === 'string') {
      return { status: 'omit' }
    } else {
      return { status: 'invalid' }
    }
  }

  let parsedOwnerMxid: string | null = null

  if (ownerMxid !== undefined && ownerMxid !== null) {
    if (
      typeof ownerMxid !== 'string' ||
      utf8ByteLength(ownerMxid) > MATRIX_AGENT_MXID_MAX_BYTES ||
      !OWNER_MXID_RE.test(ownerMxid)
    ) {
      return { status: 'invalid' }
    }

    parsedOwnerMxid = ownerMxid
  }

  if (
    typeof ownerDisplayName !== 'string' ||
    ownerDisplayName.trim().length === 0 ||
    ownerDisplayName.length > DISPLAY_NAME_MAX_LENGTH ||
    typeof assistantDisplayName !== 'string' ||
    assistantDisplayName.trim().length === 0 ||
    assistantDisplayName.length > DISPLAY_NAME_MAX_LENGTH
  ) {
    return { status: 'invalid' }
  }

  return {
    status: 'verified',
    entry: {
      ownerMxid: parsedOwnerMxid,
      ownerDisplayName,
      assistantDisplayName,
      kind: 'assistant',
      ...(parsedOwnerKind ? { ownerKind: parsedOwnerKind } : {})
    }
  }
}

/**
 * Forward-compatible decoder for `POST /api/matrix/v1/agents/attribution`.
 * - Every returned key must appear in `requestedMxids`.
 * - Unknown extra keys on the envelope or entries are ignored.
 * - Entries with an unknown `kind` or unknown `ownerKind` are downgraded to unverified
 *   (omitted) rather than failing the whole batch.
 * - Corrupted shapes return `null` so the transport reports `unavailable` (never error-as-empty).
 */
export function decodeMatrixAgentAttributionResponse(
  value: unknown,
  requestedMxids: readonly string[]
): Readonly<Record<string, MatrixVerifiedAgentAttribution>> | null {
  if (!isPlainObject(value) || !Object.hasOwn(value, 'agents') || !isPlainObject(value.agents)) {
    return null
  }

  const requested = new Set(requestedMxids)
  const decoded: Record<string, MatrixVerifiedAgentAttribution> = {}

  for (const [mxid, entry] of Object.entries(value.agents)) {
    if (!requested.has(mxid) || !isValidAgentAttributionMxid(mxid)) {
      return null
    }

    const outcome = decodeVerifiedEntry(entry)

    if (outcome.status === 'invalid') {
      return null
    }

    if (outcome.status === 'verified') {
      decoded[mxid] = outcome.entry
    }
  }

  return decoded
}
