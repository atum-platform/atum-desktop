import type {
  MatrixAppEnrollmentIdentity,
  MatrixDomainIdentity,
  MatrixEnrollment,
  MatrixEnrollmentIdentity
} from '../../shared/matrix'

import type { NativeGrant } from './authorization'
import { fetchDomainJson, type FetchDomainJsonOptions, parseRetryAfterMs } from './domain-http'
import type { MatrixAppTurn } from './invocation'

function enrollmentJson(
  url: string,
  grant: NativeGrant,
  options: Omit<FetchDomainJsonOptions, 'url' | 'token' | 'maxBytes'> & { maxBytes?: number } = {}
) {
  return fetchDomainJson({
    url,
    token: grant.accessToken,
    omitAccept: true,
    signal: AbortSignal.timeout(10_000),
    maxBytes: 16_384,
    readStatuses: 'ok',
    ...options
  })
}

/** One delivery attempt. The platform consumes the dispatch fence, strips
 * Matrix mentions and constructs the external provider envelope itself. */
export async function requestAppTurn(
  resource: string,
  grant: NativeGrant,
  app: string,
  input: MatrixAppTurn
): Promise<{ text: string }> {
  input.signal.throwIfAborted()
  const remaining = input.deadlineAt - Date.now()

  if (!Number.isFinite(remaining) || remaining <= 0) {
    throw new Error('matrix_invocation_expired')
  }

  const signal = AbortSignal.any([input.signal, AbortSignal.timeout(Math.min(90_000, remaining))])
  const fetched = await enrollmentJson(`${resource}${matrixExecutorPath(app)}/turns`, grant, {
    method: 'POST',
    body: {
      invocationId: input.invocationId,
      text: input.text,
      mentionedUserIds: input.mentionedUserIds
    },
    signal,
    maxBytes: 128_000
  })

  if (!fetched.okJson) {
    throw new Error('matrix_app_turn_unavailable')
  }

  const value = fetched.value as { text?: unknown } | null

  if (typeof value?.text !== 'string' || !value.text.trim() || value.text.length > 16000) {
    throw new Error('matrix_app_turn_invalid')
  }

  return { text: value.text }
}

/** Main-only credential. Never returned from UI IPC or human SDK configuration. */
export interface AgentCredential extends MatrixEnrollmentIdentity {
  accessToken: string
}

export interface AppCredential extends MatrixAppEnrollmentIdentity {
  accessToken: string
}

/** Native selection from the authenticated, approved app catalog. */
export interface AppEnrollmentSelection {
  slug: string
  appId: string
  appVersionId: string
}

export function validateAppEnrollmentSelection(app: AppEnrollmentSelection): void {
  if (!app || !uuid(app.appId) || !uuid(app.appVersionId)) {
    throw new Error('matrix_enrollment_invalid')
  }

  matrixExecutorPath(app.slug)

  if (typeof app.slug !== 'string') {
    throw new Error('matrix_enrollment_invalid')
  }
}

/** Main-chosen registration slug only, never an arbitrary endpoint from a view. */
export function matrixExecutorPath(app?: string): string {
  if (app === undefined) {
    return '/local-hermes'
  }

  if (!/^[a-z][a-z0-9_-]{0,63}$/.test(app)) {
    throw new Error('matrix_enrollment_invalid')
  }

  return `/apps/${app}/proxy`
}

export async function requestInvocation(
  resource: string,
  grant: NativeGrant,
  input: Record<string, unknown>,
  app?: string
): Promise<unknown> {
  const fetched = await enrollmentJson(`${resource}${matrixExecutorPath(app)}/invocations`, grant, {
    method: 'POST',
    body: input,
    readStatuses: status => (status >= 200 && status < 300) || status === 429,
    swallowJsonError: true
  })

  if (fetched.status === 429) {
    const value = fetched.okJson ? (fetched.value as { details?: { reason?: unknown } } | null) : null
    throw new Error(value?.details?.reason === 'room_cap' ? 'matrix_group_room_cap' : 'matrix_invocation_unavailable')
  }

  if (fetched.jsonError) {
    throw new Error('matrix_domain_invalid')
  }

  if (!fetched.okJson) {
    throw new Error('matrix_invocation_unavailable')
  }

  return fetched.value
}

/** Free group notice authority; unavailable routes never permit a local send. */
export async function requestGroupNotice(resource: string, grant: NativeGrant, input: unknown): Promise<unknown> {
  const fetched = await enrollmentJson(`${resource}/local-hermes/group-notice`, grant, {
    method: 'POST',
    body: input
  })

  if (!fetched.okJson) {
    throw new Error('matrix_group_notice_unavailable')
  }

  return fetched.value
}

/** The answering-executor lease (platform 0145), taken once per session. A missing
 * route or service outage leaves authority to the existing per-message provider;
 * authentication is refreshable, but a 403 refuses this executor's authority. Normal
 * contention/stale terms are held:false. The redacted response does not identify which
 * owner/agent/executor condition failed; account custody must correlate the refusal. */
export async function requestLease(
  resource: string,
  grant: NativeGrant,
  input: { operation: 'acquire' | 'release'; executorId: string; protocol?: 2; leaseToken?: string }
): Promise<unknown> {
  const fetched = await enrollmentJson(`${resource}/local-hermes/lease`, grant, {
    method: 'POST',
    body: input
  })

  if (fetched.status === 401) {
    throw new Error('matrix_lease_authentication')
  }

  if (fetched.status === 403) {
    throw new Error('matrix_lease_denied')
  }

  if (!fetched.okJson) {
    throw new Error('matrix_lease_unavailable')
  }

  return fetched.value
}

/** Permanent first-initializer claim. Failure is never permission to create keys. */
export async function requestAgentIdentity(resource: string, grant: NativeGrant, executorId: string): Promise<unknown> {
  const fetched = await enrollmentJson(`${resource}/local-hermes/identity`, grant, {
    method: 'POST',
    body: { executorId }
  })

  if (!fetched.okJson) {
    throw new Error('matrix_agent_identity_unavailable')
  }

  return fetched.value
}

/**
 * A compatibility read for the local-enrollment extension.  This has no authority of
 * its own: only the exact supported response permits adding the optional creation
 * binding.  Every missing, unavailable, or malformed read keeps the established
 * enrollment body so an older installed provider remains usable.
 */
export async function requestLocalEnrollmentCapabilities(resource: string, grant: NativeGrant): Promise<boolean> {
  try {
    const fetched = await enrollmentJson(`${resource}/local-hermes/capabilities`, grant, { method: 'GET' })

    if (!fetched.okJson) {
      return false
    }

    const value = fetched.value

    return !!value && typeof value === 'object' && !Array.isArray(value) &&
      Object.keys(value).length === 2 && (value as { protocol?: unknown }).protocol === 2 &&
      (value as { hostDevice?: unknown }).hostDevice === true
  } catch {
    return false
  }
}

export async function requestEnrollment(
  resource: string,
  grant: NativeGrant,
  executorId: string,
  method: 'POST' | 'DELETE',
  app?: { slug: string; appVersionId?: string; disclosureAccepted?: true },
  /** Another of the person's agents (0146): the executor serves that agent. */
  agentPrincipal?: string,
  /** Creation-only ranking hint for a native local executor, never an app proxy. */
  hostDevice?: string
): Promise<unknown> {
  if (agentPrincipal !== undefined && (app || !uuid(agentPrincipal))) {
    throw new Error('matrix_enrollment_invalid')
  }

  if (hostDevice !== undefined && (method !== 'POST' || app || !printableDeviceId(hostDevice))) {
    throw new Error('matrix_enrollment_invalid')
  }

  if (app && method === 'POST' && (!uuid(app.appVersionId) || app.disclosureAccepted !== true)) {
    throw new Error('matrix_enrollment_invalid')
  }

  const fetched = await enrollmentJson(`${resource}${matrixExecutorPath(app?.slug)}`, grant, {
    method,
    body: {
      executorId,
      ...(app && method === 'POST'
        ? {
            appVersionId: app.appVersionId,
            disclosureAccepted: true
          }
        : {}),
      ...(agentPrincipal !== undefined && method === 'POST' ? { agentPrincipal } : {}),
      ...(hostDevice !== undefined ? { hostDevice } : {})
    },
    readStatuses: method === 'POST' ? [200] : []
  })

  if (fetched.status === 401) {
    throw new Error('matrix_enrollment_authentication')
  }

  // A per-owner bound (platform 0150): nothing changed, and the same request succeeds
  // after Retry-After. Never retried sooner, and never shown as a failure.
  if (fetched.status === 429) {
    throw new MatrixEnrollmentRateLimited(matrixRetryAfterMs(fetched.response.headers.get('retry-after')))
  }

  // Authority refused this binding. The provider redacts matrix_denied/matrix_conflict
  // alike, so this is not proof of a particular suspension or tombstone. Account custody
  // correlates only an existing agent's POST refusal; DELETE remains cleanup only.
  if (fetched.status === 403) {
    throw new Error('matrix_enrollment_denied')
  }

  if (method === 'DELETE' && fetched.status === 204) {
    return null
  }

  if (method !== 'POST' || fetched.status !== 200 || !fetched.okJson) {
    throw new Error('matrix_enrollment_unavailable')
  }

  return fetched.value
}

/** An enrollment the platform refused under its per-owner bounds (0150), with how long to
 * wait before the same request can succeed. */
export class MatrixEnrollmentRateLimited extends Error {
  constructor(readonly retryAfterMs: number) {
    super('matrix_enrollment_rate_limited')
  }
}

/** Retry-After as milliseconds: delay-seconds (what the platform sends) or an HTTP date,
 * between 1 s and a day. Missing or unreadable, a minute. */
export function matrixRetryAfterMs(header: string | null, now = Date.now()): number {
  return parseRetryAfterMs(header, now)
}

function uuid(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
}

export function printableDeviceId(value: unknown): value is string {
  return typeof value === 'string' && /^[!-~]{1,255}$/.test(value)
}

export function appCredential(
  value: unknown,
  owner: MatrixDomainIdentity,
  executorId: string,
  expected: { appId: string; appVersionId: string; ownerUserId: string },
  options: { allowExpired?: boolean } = {}
): AppCredential {
  const common = agentCredential(value, owner, executorId, options)
  const row = value as AppCredential

  if (
    !uuid(row.appId) ||
    !uuid(row.appVersionId) ||
    !uuid(row.installationId) ||
    row.appId !== expected.appId ||
    row.appVersionId !== expected.appVersionId ||
    common.userId === expected.ownerUserId ||
    !Number.isSafeInteger(row.linkEpoch) ||
    row.linkEpoch < 1
  ) {
    throw new Error('matrix_enrollment_invalid')
  }

  return {
    ...common,
    appId: row.appId,
    appVersionId: row.appVersionId,
    installationId: row.installationId,
    linkEpoch: row.linkEpoch
  }
}

export function appEnrollmentIdentity(credential: AppCredential): MatrixAppEnrollmentIdentity {
  return {
    ...enrollmentIdentity(credential),
    appId: credential.appId,
    appVersionId: credential.appVersionId,
    installationId: credential.installationId,
    linkEpoch: credential.linkEpoch
  }
}

export function agentCredential(
  value: unknown,
  owner: MatrixDomainIdentity,
  executorId: string,
  options: { allowExpired?: boolean; agentPrincipal?: string } = {}
): AgentCredential {
  const row = value as AgentCredential

  if (
    !row ||
    (options.agentPrincipal !== undefined && row.agentPrincipal !== options.agentPrincipal) ||
    row.issuer !== owner.issuer ||
    row.subject !== owner.subject ||
    row.principal !== owner.principal ||
    row.executorId !== executorId ||
    typeof row.agentPrincipal !== 'string' ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(row.agentPrincipal) ||
    row.agentPrincipal === row.principal ||
    typeof row.userId !== 'string' ||
    !/^@[^:]+:.+/.test(row.userId) ||
    row.userId.length > 1024 ||
    typeof row.deviceId !== 'string' ||
    !row.deviceId ||
    row.deviceId.length > 255 ||
    typeof row.accessToken !== 'string' ||
    !row.accessToken ||
    row.accessToken.length > 8192 ||
    !Number.isFinite(row.expiresAt) ||
    (!options.allowExpired && row.expiresAt <= Date.now()) ||
    row.expiresAt > Date.now() + 3605000
  ) {
    throw new Error('matrix_enrollment_invalid')
  }

  return {
    issuer: row.issuer,
    subject: row.subject,
    principal: row.principal,
    executorId,
    agentPrincipal: row.agentPrincipal,
    userId: row.userId,
    deviceId: row.deviceId,
    accessToken: row.accessToken,
    expiresAt: row.expiresAt
  }
}

export function enrollmentIdentity(credential: AgentCredential): MatrixEnrollmentIdentity {
  const { issuer, subject, principal, executorId, agentPrincipal, userId, deviceId, expiresAt } = credential

  return { issuer, subject, principal, executorId, agentPrincipal, userId, deviceId, expiresAt }
}

/** An enrollment's identity without its expiry: what a renewal keeps. The platform's
 * rotation re-issues the same MAS session and device with a new token and a later expiry. */
export function withoutMatrixExpiry<T extends { expiresAt: number }>(identity: T): Omit<T, 'expiresAt'> {
  const { expiresAt: _expiresAt, ...rest } = identity

  return rest
}

/** The same enrollment, even if it was renewed since: the same state, executor, agent, user
 * and device. A check made before a renewal still holds after it. */
export function sameMatrixEnrollment(current: MatrixEnrollment, previous: MatrixEnrollment): boolean {
  return (
    current.state === previous.state &&
    JSON.stringify(current.identity && withoutMatrixExpiry(current.identity)) ===
      JSON.stringify(previous.identity && withoutMatrixExpiry(previous.identity))
  )
}
