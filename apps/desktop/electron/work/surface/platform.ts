import {
  WORK_ACCOUNT_CONSENT_ALREADY_CONFIGURED,
  type WorkAccountConsentRecord,
  type WorkAccountConsentSetInput
} from '../../../shared/matrix-work'
import type { WorkRelayPlan } from '../../../shared/matrix-work-relay'

import {
  WorkAccountConsentRecordSchema,
  type WorkConsentRecord,
  WorkConsentRecordSchema,
  type WorkHeartbeatReply,
  WorkHeartbeatReplySchema,
  type WorkHeartbeatRequest,
  WorkHeartbeatRequestSchema,
  type WorkSubscriptionReport,
  WorkSubscriptionReportReplySchema,
  type WorkSubscriptionState,
  WorkSubscriptionStateSchema
} from './plan-contract'

/** Scoped rollback switch for headless Work startup & first-welcome prewarm (`surface.ts`). */
export function isWorkBootstrapV2Enabled(env: NodeJS.ProcessEnv = process.env): boolean {
  const raw = env.ATUM_WORK_BOOTSTRAP_V2?.trim().toLowerCase()

  return raw !== '0' && raw !== 'false'
}

// The owner-scoped device services client: operations of the existing device-services endpoint
// (`POST /api/matrix/v1/device-services`, body `{operation, ...}`, the owner's bearer). No new owner URL. Each operation validates its reply against its contract.

export interface DeviceServiceBearerRequest {
  /** True after an HTTP 401 so the bearer provider force-refreshes an expired token before a single retry. */
  forceRefresh?: boolean
  /** The bearer that was refused with HTTP 401, so concurrent rotations are not refreshed twice. */
  refused?: string
}

export interface DeviceServicePlatformOptions {
  /** `https://<host>/api/matrix/v1/device-services` */
  endpoint: string
  /** The signed-in owner's bearer, read on every call. */
  bearer(request?: DeviceServiceBearerRequest): Promise<string>
  /** Optional `Atum-Work-Floor: 1` negotiation for versioned Personal floor refusals (§4.4). */
  negotiateWorkFloor?: boolean
  onWorkFloorRefusal?(minimumAcceptanceEpoch: number): void
  fetch?: typeof fetch
  /** Backoff before the single bounded retry when `work_floor_read` hits a transient `TimeoutError`. */
  floorTimeoutRetryDelayMs?: number
  floorSignal?: AbortSignal
}

const WORK_FLOOR_TIMEOUT_RETRY_DELAY_MS = 1_000

const isTimeoutError = (error: unknown): boolean =>
  (error instanceof DOMException || error instanceof Error) && error.name === 'TimeoutError'

const nativePlanOperations = new Set([
  'work_subscription_report', 'work_subscription_read', 'work_consent_set', 'work_consent_revoke',
  'work_account_consent_read', 'work_account_consent_set', 'work_account_consent_revoke',
  'work_selection_read', 'work_selection_set', 'work_plan_eligibility_read', 'work_sync_pull',
  'work_heartbeat', 'work_account_snapshot'
])

/** `atum.work-desktop-peer/1.1` refusals the peer client acts on. Any other word stays a bare status. */
const PEER_REFUSAL_CODES = new Set([
  'binding_revoked', 'caller_denied', 'company_host_restricted', 'target_unknown',
  'proof_required', 'bad_proof', 'proof_replayed', 'capability_off'
])

export function deviceServiceCall(options: DeviceServicePlatformOptions) {
  const doFetch = options.fetch ?? fetch

  return async (operation: string, body: Record<string, unknown>): Promise<unknown> => {
    const signal = operation === 'work_floor_read' ? options.floorSignal : undefined
    const send = (bearer: string) => {
      signal?.throwIfAborted()

      return doFetch(options.endpoint, {
        method: 'POST',
        redirect: 'error',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${bearer}`,
          ...(nativePlanOperations.has(operation) ? { 'x-atum-work-opencode-go': '1' } : {}),
          ...(options.negotiateWorkFloor && operation !== 'work_t3_mcp_clear' ? { 'Atum-Work-Floor': '1' } : {}),
          ...(operation === 'work_selection_read' || operation === 'work_selection_set'
            ? { 'x-atum-work-selection-effort': '2', 'x-atum-work-selection-device': '1' } : {})
        },
        body: JSON.stringify({ operation, ...body }),
        signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(20_000)]) : AbortSignal.timeout(20_000)
      })
    }

    const sendWithFloorTimeoutRetry = async (bearer: string): Promise<Response> => {
      try {
        return await send(bearer)
      } catch (error) {
        if (operation !== 'work_floor_read' || !isTimeoutError(error)) {
          throw error
        }

        const retryDelayMs = options.floorTimeoutRetryDelayMs ?? WORK_FLOOR_TIMEOUT_RETRY_DELAY_MS

        if (retryDelayMs > 0) {
          signal?.throwIfAborted()
          await new Promise<void>((resolve, reject) => {
            const cancel = () => {
              clearTimeout(timer)
              reject(signal?.reason)
            }
            const timer = setTimeout(() => {
              signal?.removeEventListener('abort', cancel)
              resolve()
            }, retryDelayMs)
            timer.unref?.()
            signal?.addEventListener('abort', cancel, { once: true })
          })
        }

        // Recheck ownership and enrollment after the wait before reusing authorization.
        signal?.throwIfAborted()

        return send(await options.bearer())
      }
    }

    const initialBearer = await options.bearer()
    let response = await sendWithFloorTimeoutRetry(initialBearer)

    if (response.status === 401) {
      await response.body?.cancel().catch(() => undefined)
      const refreshedBearer = await options.bearer({ forceRefresh: true, refused: initialBearer })
      response = await sendWithFloorTimeoutRetry(refreshedBearer)
    }

    if (!response.ok) {
      // The status and closed-set structured consent/floor code are the only things a caller may act on: no arbitrary body text.
      let code: string | undefined
      let minimumAcceptanceEpoch: number | undefined

      if (response.status === 403 || response.status === 409 ||
          (response.status === 404 && operation === 'work_desktop_peer_check')) {
        try {
          const payload = (await response.json()) as {
            error?: unknown
            details?: { reason?: unknown; minimumAcceptanceEpoch?: unknown } | null
          }

          if (operation.startsWith('work_desktop_peer_') && typeof payload?.error === 'string' &&
              PEER_REFUSAL_CODES.has(payload.error)) {
            code = payload.error
          } else if (operation.startsWith('company_work_') && response.status === 409 &&
              (payload?.error === 'cleanup_superseded' || payload?.details?.reason === 'cleanup_superseded')) {
            code = 'cleanup_superseded'
          } else if (
            payload &&
            typeof payload === 'object' &&
            response.status === 403 &&
            (payload.error === 'work_consent_required' ||
              (payload.details &&
                typeof payload.details === 'object' &&
                payload.details.reason === 'work_consent_required'))
          ) {
            code = 'work_consent_required'
          } else if (
            response.status === 409 &&
            payload?.details &&
            typeof payload.details === 'object' &&
            payload.details.reason === WORK_ACCOUNT_CONSENT_ALREADY_CONFIGURED
          ) {
            code = WORK_ACCOUNT_CONSENT_ALREADY_CONFIGURED
          } else if (
            response.status === 409 &&
            payload?.details &&
            typeof payload.details === 'object' &&
            payload.details.reason === 'fresh_acceptance_required' &&
            typeof payload.details.minimumAcceptanceEpoch === 'number' &&
            Number.isSafeInteger(payload.details.minimumAcceptanceEpoch) &&
            payload.details.minimumAcceptanceEpoch >= 1
          ) {
            code = 'fresh_acceptance_required'
            minimumAcceptanceEpoch = payload.details.minimumAcceptanceEpoch
          }
        } catch {
          // Empty or non-JSON 403/409 body: keep status only.
        }
      }

      if (minimumAcceptanceEpoch !== undefined && operation !== 'work_floor_read') {
        options.onWorkFloorRefusal?.(minimumAcceptanceEpoch)
      }
      throw Object.assign(new Error(`device_services_${response.status}`), {
        status: response.status,
        ...(code ? { code } : {}),
        ...(minimumAcceptanceEpoch !== undefined ? { minimumAcceptanceEpoch } : {})
      })
    }

    return response.json()
  }
}

export async function reportSubscription(call: ReturnType<typeof deviceServiceCall>, report: WorkSubscriptionReport): Promise<void> {
  // Contract 1.2 `work.mac.subscription`: the reply must be the platform's record of THIS Mac's fact; anything else is not an
  // acknowledgement and the caller keeps the fact owed.
  const send = (models: WorkSubscriptionReport['models']) =>
    call('work_subscription_report', { ...report, models })

  let value: unknown
  try {
    value = await send(report.models)
  } catch (error) {
    // A pre-upgrade server validates the model rows strictly. Publish availability there too.
    if (!(error instanceof Error && 'status' in error && error.status === 400) ||
        !report.models?.some(model => model.efforts)) {throw error}

    value = await send(report.models.map(({ id, displayName }) => ({ id, displayName })))
  }

  const reply = WorkSubscriptionReportReplySchema.safeParse(value)

  if (
    !reply.success ||
    reply.data.deviceServiceId !== report.deviceServiceId ||
    reply.data.provider !== report.provider ||
    reply.data.state !== report.state ||
    reply.data.observedAt !== report.observedAt
  ) {
    throw Object.assign(new Error('device_services_bad_reply'), { status: 502 })
  }
}

/**
 * `work_heartbeat` (`0606_work_liveness_and_bootstrap.sql`): lightweight 30 s Mac relay liveness signal.
 * Server stamps `lastHeartbeatAt` and `recordedAt` exclusively via Postgres `clock_timestamp()`.
 */
export async function reportWorkHeartbeat(
  call: ReturnType<typeof deviceServiceCall>,
  input: WorkHeartbeatRequest
): Promise<WorkHeartbeatReply> {
  const payload = WorkHeartbeatRequestSchema.parse(input)
  const value = await call('work_heartbeat', payload)
  const reply = WorkHeartbeatReplySchema.safeParse(value)

  if (
    !reply.success ||
    reply.data.deviceServiceId !== payload.deviceServiceId ||
    reply.data.routeEpoch !== payload.routeEpoch
  ) {
    throw Object.assign(new Error('device_services_bad_reply'), { status: 502 })
  }

  return reply.data
}

/** The owner's consent for background use of a plan (gate 4b-2) and account-level Work consent. Only the owner's own app writes it. */
export interface WorkConsentClient {
  read(provider?: WorkRelayPlan, modelEfforts?: boolean): Promise<WorkSubscriptionState>
  /** Names assistants and Macs. Main can retain an existing all-owner grant with `all`. */
  set(input: { provider?: WorkRelayPlan; agents: WorkConsentRecord['agents']; devices: string[]; alsoWhenScheduled: boolean }): Promise<WorkConsentRecord>
  revoke(provider?: WorkRelayPlan): Promise<WorkConsentRecord>
  readAccountConsent(): Promise<WorkAccountConsentRecord>
  setAccountConsent(input: WorkAccountConsentSetInput): Promise<WorkAccountConsentRecord>
  revokeAccountConsent(): Promise<WorkAccountConsentRecord>
}

/**
 * `work_subscription_read`, `work_consent_set`, `work_consent_revoke`, and `work_account_consent_*`
 * on the same device-services endpoint, with the owner's bearer. A reply that is not the contract's
 * record is an error, so the page never shows a consent the platform did not record.
 */
export function createWorkConsentClient(options: DeviceServicePlatformOptions): WorkConsentClient {
  const call = deviceServiceCall(options)

  const record = (value: unknown, provider: WorkRelayPlan): WorkConsentRecord => {
    const parsed = WorkConsentRecordSchema.safeParse(value)

    if (!parsed.success || parsed.data.provider !== provider) {
      throw Object.assign(new Error('device_services_bad_reply'), { status: 502 })
    }

    return parsed.data
  }

  const accountRecord = (value: unknown): WorkAccountConsentRecord => {
    const parsed = WorkAccountConsentRecordSchema.safeParse(value)

    if (!parsed.success) {
      throw Object.assign(new Error('device_services_bad_reply'), { status: 502 })
    }

    return parsed.data
  }

  return {
    async read(provider, modelEfforts = false) {
      const plan = provider ?? 'codex'
      const input = provider ? { provider } : {}
      let value: unknown
      try {
        value = await call('work_subscription_read', modelEfforts ? { ...input, modelEfforts: true } : input)
      } catch (error) {
        if (!modelEfforts || !(error instanceof Error && 'status' in error && error.status === 400)) {throw error}

        value = await call('work_subscription_read', input)
      }
      const parsed = WorkSubscriptionStateSchema.safeParse(value)

      if (!parsed.success || parsed.data.consent.provider !== plan || parsed.data.facts.some(fact => fact.provider !== plan)) {
        throw Object.assign(new Error('device_services_bad_reply'), { status: 502 })
      }

      return parsed.data
    },
    set: async input =>
      record(
        await call('work_consent_set', {
          provider: input.provider ?? 'codex',
          agents: input.agents,
          devices: [...input.devices],
          alsoWhenScheduled: input.alsoWhenScheduled
        }), input.provider ?? 'codex'
      ),
    revoke: async (provider = 'codex') => record(await call('work_consent_revoke', { provider }), provider),
    readAccountConsent: async () => accountRecord(await call('work_account_consent_read', {})),
    async setAccountConsent(input) {
      try {
        return accountRecord(
          await call('work_account_consent_set', {
            alsoWhenScheduled: input.alsoWhenScheduled,
            ...(input.resumePlan !== undefined ? { resumePlan: input.resumePlan } : {}),
            ...(input.onlyIfUntouched ? { onlyIfUntouched: true } : {})
          })
        )
      } catch (error) {
        // The code is the message so it survives the IPC hop to the window (Electron keeps only the message).
        if (error instanceof Error && 'code' in error && error.code === WORK_ACCOUNT_CONSENT_ALREADY_CONFIGURED) {
          throw Object.assign(new Error(WORK_ACCOUNT_CONSENT_ALREADY_CONFIGURED), { status: 409, code: WORK_ACCOUNT_CONSENT_ALREADY_CONFIGURED })
        }

        throw error
      }
    },
    revokeAccountConsent: async () => accountRecord(await call('work_account_consent_revoke', {}))
  }
}
