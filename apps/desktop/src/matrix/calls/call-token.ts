/**
 * `F-3` (addendum §4): LiveKit tokens come only from Atum's device-bound route on the homeserver,
 * authenticated with this device's own access token. Asked only after the membership send returned
 * an event ID. Every grant is checked before anything is published: `sub`, `video.room`, the
 * compiled SFU allowlist and the homeserver's `rtc_transports`.
 */
import {
  CALL_TOKEN_PATH,
  type CallTokenGrant,
  type CallTokenRequest,
  type CallTransport
} from '../../../shared/matrix-call'

/** `reason` is the server's code (`reason ?? error`), or `rate_limited`, `invalid_token`, `unapproved_sfu`. */
export class CallTokenError extends Error {
  constructor(
    readonly reason: string,
    readonly status?: number
  ) {
    super(reason)
  }
}

export interface CallTokenOptions {
  homeserverUrl: string
  accessToken: string
  roomId: string
  userId: string
  deviceId: string
  /** The session's `rtcBackendIdentity` for this device; `MXID:deviceID` in `direct` mode. */
  identity: string
  transports: readonly CallTransport[]
  sfuOrigins: readonly string[]
  fetch?: typeof fetch
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>
  signal?: AbortSignal
}

const BACKOFF_REASONS = new Set(['registry_unknown', 'signer_unavailable', 'synapse_unavailable'])

function abortableSleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(signal.reason ?? new DOMException('Aborted', 'AbortError'))
  }

  return new Promise<void>((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer)
      reject(signal?.reason ?? new DOMException('Aborted', 'AbortError'))
    }

    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)

    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

export async function requestCallToken(options: CallTokenOptions): Promise<CallTokenGrant> {
  const sleep = options.sleep ?? (ms => abortableSleep(ms, options.signal))
  const member = { id: `${options.userId}:${options.deviceId}`, claimed_device_id: options.deviceId }
  const body: CallTokenRequest = { room_id: options.roomId, slot_id: 'm.call#ROOM', member }
  let [membershipRetries, attempts] = [0, 1]

  for (;;) {
    options.signal?.throwIfAborted()
    const response = await (options.fetch ?? fetch)(new URL(CALL_TOKEN_PATH, options.homeserverUrl), {
      method: 'POST',
      headers: { Authorization: `Bearer ${options.accessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      ...(options.signal ? { signal: options.signal } : {})
    })

    const payload = (await response.json().catch(() => ({}))) as Record<string, unknown>

    if (response.ok) {
      return checkGrant(payload, options)
    }

    // The gate sends `{errcode, reason, error}`; the Synapse module sends `{errcode, error}` only.
    const reason = String(payload.reason ?? payload.error ?? payload.errcode ?? 'token_refused')

    if (response.status === 403 && reason === 'no_membership' && membershipRetries < 3) {
      membershipRetries += 1
      await sleep(2000 / 3) // three retries over two seconds
      options.signal?.throwIfAborted()

      continue
    }

    const backoff = response.status === 429 || (response.status === 503 && BACKOFF_REASONS.has(reason))

    if (backoff && attempts < 3) {
      attempts += 1
      // Retry-After capped at 5 s; 5 s when absent (the gate forwards signer errors without headers).
      const after = Number(response.headers.get('retry-after'))
      await sleep(after > 0 ? Math.min(after * 1000, 5000) : 5000)
      options.signal?.throwIfAborted()

      continue
    }

    // `device_unverified` and every other refusal are terminal: never retried.
    throw new CallTokenError(response.status === 429 ? 'rate_limited' : reason, response.status)
  }
}

function checkGrant({ url, jwt }: Record<string, unknown>, options: CallTokenOptions): CallTokenGrant {
  const identity = `${options.userId}:${options.deviceId}`
  let claims: { sub?: unknown; video?: { room?: unknown } } | undefined

  const origin = (value: unknown) => {
    const parsed = typeof value === 'string' && URL.canParse(value) ? new URL(value) : undefined

    return parsed && ['wss:', 'ws:'].includes(parsed.protocol) ? parsed.origin : undefined
  }

  // Exactly `header.payload.signature`, each a non-empty base64url segment; the payload is UTF-8 JSON.
  const segments = typeof jwt === 'string' ? jwt.split('.') : []

  if (segments.length !== 3 || !segments.every(segment => /^[A-Za-z0-9_-]+$/.test(segment))) {
    throw new CallTokenError('invalid_token')
  }

  try {
    const bytes = Uint8Array.from(atob(segments[1]!.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0))
    claims = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
  } catch {
    throw new CallTokenError('invalid_token')
  }

  if (
    typeof url !== 'string' ||
    claims?.sub !== identity ||
    identity !== options.identity ||
    claims.video?.room !== options.roomId
  ) {
    throw new CallTokenError('invalid_token')
  }

  const advertised = options.transports.some(
    transport => transport.type === 'livekit' && origin(transport.url) === origin(url)
  )

  if (!origin(url) || !options.sfuOrigins.includes(origin(url)!) || !advertised) {
    throw new CallTokenError('unapproved_sfu')
  }

  return { url, jwt: String(jwt), identity }
}
