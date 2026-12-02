import type { WorkRelayPlan } from '../../../shared/matrix-work-relay'

import {
  type WorkConsentRecord,
  WorkConsentRecordSchema,
  type WorkSubscriptionReport,
  WorkSubscriptionReportReplySchema,
  type WorkSubscriptionState,
  WorkSubscriptionStateSchema
} from './plan-contract'

// The owner-scoped device services client: operations of the existing device-services endpoint
// (`POST /api/matrix/v1/device-services`, body `{operation, ...}`, the owner's bearer). No new owner URL. Each operation validates its reply against its contract.

export interface DeviceServicePlatformOptions {
  /** `https://<host>/api/matrix/v1/device-services` */
  endpoint: string
  /** The signed-in owner's bearer, read on every call. */
  bearer(): Promise<string>
  fetch?: typeof fetch
}

/**
 * `atum.work-route/1.5` (Mac choice): this client reads and writes `deviceServiceId` on the Work selection and reads the
 * ranked `machines` of the plan eligibility read. Without it the Shell strips both, so older builds keep parsing strictly.
 * The Mac's own sync pull never sends it: the agent picks the server, the Mac gate does not need the choice.
 */
export const WORK_SELECTION_DEVICE_HEADER = 'x-atum-work-selection-device'

const WORK_SELECTION_DEVICE_OPERATIONS = new Set([
  'work_selection_read',
  'work_selection_set',
  'work_plan_eligibility_read',
  'work_power_report'
])

export function deviceServiceCall(options: DeviceServicePlatformOptions) {
  const doFetch = options.fetch ?? fetch

  return async (operation: string, body: Record<string, unknown>): Promise<unknown> => {
    const response = await doFetch(options.endpoint, {
      method: 'POST',
      redirect: 'error',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${await options.bearer()}`,
        ...(operation === 'work_selection_read' ? { 'x-atum-work-selection-effort': '1' } : {}),
        ...(WORK_SELECTION_DEVICE_OPERATIONS.has(operation) ? { [WORK_SELECTION_DEVICE_HEADER]: '1' } : {})
      },
      body: JSON.stringify({ operation, ...body }),
      signal: AbortSignal.timeout(20_000)
    })

    if (!response.ok) {
      // The status is the only thing a caller may act on (a 400 isolates a bad row; the rest is retried): no body, no text.
      throw Object.assign(new Error(`device_services_${response.status}`), { status: response.status })
    }

    return response.json()
  }
}

export async function reportSubscription(call: ReturnType<typeof deviceServiceCall>, report: WorkSubscriptionReport): Promise<void> {
  // Contract 1.2 `work.mac.subscription`: the reply must be the platform's record of THIS Mac's fact; anything else is not an
  // acknowledgement and the caller keeps the fact owed.
  const reply = WorkSubscriptionReportReplySchema.safeParse(
    await call('work_subscription_report', report as unknown as Record<string, unknown>)
  )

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
 * device-service 1.8 / work-route 1.5 `work_power_report`: whether this Mac keeps itself awake (its own keep-awake
 * setting), one boolean the platform's Automatic ranking reads. The reply must name this Mac; anything else is not an
 * acknowledgement and the report stays owed.
 */
export async function reportPower(call: ReturnType<typeof deviceServiceCall>, deviceServiceId: string, keepAwake: boolean): Promise<void> {
  const reply = await call('work_power_report', { deviceServiceId, keepAwake })

  if (
    !reply ||
    typeof reply !== 'object' ||
    Object.keys(reply).length !== 1 ||
    (reply as Record<string, unknown>).deviceServiceId !== deviceServiceId
  ) {
    throw Object.assign(new Error('device_services_bad_reply'), { status: 502 })
  }
}

/**
 * Sends the keep-awake fact once per account, Mac and value: again only when one of them changes, or after a failure.
 * Concurrent reports of the same fact share one request.
 */
export function createPowerReporter() {
  let sent: string | undefined
  let pending: { key: string; done: Promise<void> } | undefined

  return {
    report(call: ReturnType<typeof deviceServiceCall>, scope: string, deviceServiceId: string, keepAwake: boolean): Promise<void> {
      const key = `${scope}\0${deviceServiceId}\0${keepAwake}`

      if (sent === key) {return Promise.resolve()}

      if (pending?.key === key) {return pending.done}

      const done = reportPower(call, deviceServiceId, keepAwake).then(
        () => {
          sent = key
        },
        error => {
          if (sent === key) {sent = undefined}

          throw error
        }
      ).finally(() => {
        if (pending?.done === done) {pending = undefined}
      })

      pending = { key, done }

      return done
    },
    /** Sign-out or a new account: the next report goes again. */
    forget(): void {
      sent = undefined
      pending = undefined
    }
  }
}

/** The owner's consent for background use of a plan (gate 4b-2). Only the owner's own app writes it. */
export interface WorkConsentClient {
  read(provider?: WorkRelayPlan): Promise<WorkSubscriptionState>
  /** Names assistants and Macs (never "all"); the same scope again changes nothing on the platform. */
  set(input: { provider?: WorkRelayPlan; agents: string[]; devices: string[]; alsoWhenScheduled: boolean }): Promise<WorkConsentRecord>
  revoke(provider?: WorkRelayPlan): Promise<WorkConsentRecord>
}

/**
 * `work_subscription_read`, `work_consent_set`, `work_consent_revoke` on the same device-services endpoint, with the owner's bearer.
 * A reply that is not the contract's record is an error, so the page never shows a consent the platform did not record.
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

  return {
    async read(provider) {
      const plan = provider ?? 'codex'
      const parsed = WorkSubscriptionStateSchema.safeParse(await call('work_subscription_read', provider ? { provider } : {}))

      if (!parsed.success || parsed.data.consent.provider !== plan || parsed.data.facts.some(fact => fact.provider !== plan)) {
        throw Object.assign(new Error('device_services_bad_reply'), { status: 502 })
      }

      return parsed.data
    },
    set: async input =>
      record(
        await call('work_consent_set', {
          provider: input.provider ?? 'codex',
          agents: [...input.agents],
          devices: [...input.devices],
          alsoWhenScheduled: input.alsoWhenScheduled
        }), input.provider ?? 'codex'
      ),
    revoke: async (provider = 'codex') => record(await call('work_consent_revoke', { provider }), provider)
  }
}
