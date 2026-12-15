import { chmodSync, existsSync, mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

import {
  COMPANY_WORK_CAPABILITY_HEADER,
  COMPANY_WORK_CAPABILITY_HEADER_VALUE,
  COMPANY_WORK_DOOR_PREFIX,
  type CompanyWorkCapabilitiesResponse,
  CompanyWorkCapabilitiesResponseSchema,
  isCompanyWorkUuid
} from '../../../shared/company-work/protocol'
import type { SafeStorageLike } from '../../encrypted-store'
import { writeFileDurably } from '../session/files'
import { MANAGED_LINK_STORE_KEY, type WorkManagedLinkOwner } from '../sidecar/managed-link'
import { createKeychainSecretStore } from '../sidecar/secret-store'
import type { DeviceServiceBearerRequest } from '../surface/platform'
import { withLoopbackTimeout } from '../surface/provider-config'

import { normalizeCompanyWorkEnvironmentKeyPem } from './crypto'
import type { CompanyWorkLocalEnvironmentIdentity } from './host-runtime'

const LOOPBACK_ORIGIN_RE = /^http:\/\/127\.0\.0\.1:[1-9][0-9]{0,4}$/u
const SHA256_HEX_RE = /^[a-f0-9]{64}$/u

/**
 * Derive `/api/matrix/v1/company-capabilities` from a `device-services` endpoint
 * (`https://<host>/api/matrix/v1/device-services` -> `https://<host>/api/matrix/v1/company-capabilities`).
 */
export function companyWorkCapabilitiesUrlFromDeviceServices(deviceServicesEndpoint: string): string | undefined {
  try {
    const parsed = new URL(deviceServicesEndpoint)

    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return undefined
    }

    const basePath = parsed.pathname.replace(/\/device-services\/?$/u, '')

    return `${parsed.origin}${basePath}/company-capabilities`
  } catch {
    return undefined
  }
}

/**
 * Fetch and strictly validate `GET /api/matrix/v1/company-capabilities` with header `Atum-Company-Work: 1`
 * (and NEVER `Atum-Company-Invites`, per spec §10.4).
 *
 * Fail-closed: returns `null` on missing URL, non-200, network failure, malformed JSON, or invalid schema
 * (including any response attempting `allowOnce: true`).
 */
export async function fetchCompanyWorkCapabilities(input: {
  url: string
  bearer(request?: DeviceServiceBearerRequest): Promise<string>
  fetch?: typeof fetch
  signal?: AbortSignal
}): Promise<CompanyWorkCapabilitiesResponse | null> {
  const request = input.fetch ?? fetch
  const send = (token: string) =>
    request(input.url, {
      method: 'GET',
      credentials: 'omit',
      redirect: 'error',
      headers: {
        accept: 'application/json',
        authorization: `Bearer ${token}`,
        [COMPANY_WORK_CAPABILITY_HEADER]: COMPANY_WORK_CAPABILITY_HEADER_VALUE
      },
      signal: input.signal
        ? AbortSignal.any([input.signal, AbortSignal.timeout(10_000)])
        : AbortSignal.timeout(10_000)
    })

  try {
    const initialBearer = await input.bearer()
    let response = await send(initialBearer)

    if (response.status === 401) {
      await response.body?.cancel().catch(() => undefined)
      const refreshedBearer = await input.bearer({ forceRefresh: true, refused: initialBearer })
      response = await send(refreshedBearer)
    }

    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined)

      return null
    }

    const raw = (await response.json()) as unknown
    const parsed = CompanyWorkCapabilitiesResponseSchema.safeParse(raw)

    return parsed.success ? parsed.data : null
  } catch {
    return null
  }
}

/**
 * Isolated loopback fetch for a verified Company Work child.
 * Pairs once via `POST /api/auth/browser-session` using the child's pairing URL token in memory only,
 * NEVER touching any Personal Work Electron session partition (`persist:work-<accountKey>`).
 */
export function createCompanyChildLoopbackFetch(input: {
  origin: string
  pairingUrl: string
  localToken?: string
  fetch?: typeof fetch
}): typeof fetch {
  const baseFetch = input.fetch ?? fetch
  let sessionCookie: string | undefined
  let pairingInFlight: Promise<string | undefined> | undefined

  const extractPairingToken = (): string | undefined => {
    try {
      const parsed = new URL(input.pairingUrl)

      return new URLSearchParams(parsed.hash.slice(1)).get('token') ?? undefined
    } catch {
      return undefined
    }
  }

  const ensureCookie = async (signal?: AbortSignal): Promise<string | undefined> => {
    if (sessionCookie) {
      return sessionCookie
    }

    if (pairingInFlight) {
      return pairingInFlight
    }

    const token = extractPairingToken()

    if (!token) {
      return undefined
    }

    const run = (async () => {
      try {
        const res = await baseFetch(`${input.origin}/api/auth/browser-session`, {
          method: 'POST',
          credentials: 'omit',
          redirect: 'error',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ credential: token }),
          signal: signal ? withLoopbackTimeout(signal, 5_000) : AbortSignal.timeout(5_000)
        })

        if (!res.ok) {
          await res.body?.cancel().catch(() => undefined)

          return undefined
        }

        const setCookies = typeof res.headers.getSetCookie === 'function'
          ? res.headers.getSetCookie()
          : (res.headers.get('set-cookie') ? [res.headers.get('set-cookie')!] : [])
        const matched = setCookies
          .map(value => value.split(';')[0]?.trim() ?? '')
          .find(value => value.startsWith('t3_session_'))

        await res.body?.cancel().catch(() => undefined)

        if (matched) {
          sessionCookie = matched
        }

        return matched
      } catch {
        return undefined
      }
    })().finally(() => {
      if (pairingInFlight === run) {
        pairingInFlight = undefined
      }
    })

    pairingInFlight = run

    return run
  }

  return async (resource, init) => {
    const url = typeof resource === 'string' ? resource : resource instanceof URL ? resource.href : resource.url
    const headers = new Headers(init?.headers)

    if (url.startsWith(`${input.origin}/`) || url === input.origin) {
      const cookie = await ensureCookie(init?.signal ?? undefined)

      if (cookie && !headers.has('cookie')) {
        headers.set('cookie', cookie)
      }

      if (input.localToken && !headers.has('authorization')) {
        headers.set('authorization', `Bearer ${input.localToken}`)
      }
    }

    return baseFetch(resource, {
      ...init,
      headers
    })
  }
}

/**
 * Read `{ environmentId, environmentKeyPem, reportedProfileDigest }` from the verified company child's
 * loopback `GET /atum/company/v1/local/identity` route (§4.3).
 */
export async function readCompanyChildIdentity(input: {
  origin: string
  localToken: string
  fetch?: typeof fetch
  signal?: AbortSignal
}): Promise<CompanyWorkLocalEnvironmentIdentity> {
  const { origin, localToken } = input
  const request = input.fetch ?? fetch

  if (!LOOPBACK_ORIGIN_RE.test(origin) || !localToken) {
    throw new Error('company_work_environment_unavailable')
  }

  const signal = input.signal ? withLoopbackTimeout(input.signal, 5_000) : AbortSignal.timeout(5_000)
  const response = await request(`${origin}${COMPANY_WORK_DOOR_PREFIX}/local/identity`, {
    method: 'GET',
    credentials: 'omit',
    redirect: 'error',
    headers: { authorization: `Bearer ${localToken}` },
    signal
  })

  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined)
    throw new Error('company_work_environment_unavailable')
  }

  const body = (await response.json().catch(() => null)) as {
    environmentId?: unknown
    environmentKeyPem?: unknown
    environmentPublicKeyPem?: unknown
    reportedProfileDigest?: unknown
    profileDigest?: unknown
  } | null

  if (!body) {throw new Error('company_work_environment_invalid')}

  const rawPem = typeof body.environmentKeyPem === 'string'
    ? body.environmentKeyPem
    : typeof body.environmentPublicKeyPem === 'string'
      ? body.environmentPublicKeyPem
      : undefined
  const reportedDigest = typeof body.reportedProfileDigest === 'string'
    ? body.reportedProfileDigest
    : typeof body.profileDigest === 'string'
      ? body.profileDigest
      : undefined

  if (!isCompanyWorkUuid(body.environmentId) || !rawPem || !reportedDigest || !SHA256_HEX_RE.test(reportedDigest)) {
    throw new Error('company_work_environment_invalid')
  }

  return {
    environmentId: body.environmentId,
    environmentKeyPem: normalizeCompanyWorkEnvironmentKeyPem(rawPem),
    reportedProfileDigest: reportedDigest
  }
}

/**
 * Request an Ed25519 countersignature over `SHA-256(signedBytes)` from the verified company child's
 * loopback `POST /atum/company/v1/local/countersign` route (§4.2).
 */
export async function countersignCompanyChildDigest(input: {
  origin: string
  localToken: string
  digestSha256Hex: string
  fetch?: typeof fetch
  signal?: AbortSignal
}): Promise<string> {
  const { origin, localToken, digestSha256Hex } = input
  const request = input.fetch ?? fetch

  if (!LOOPBACK_ORIGIN_RE.test(origin) || !localToken || !SHA256_HEX_RE.test(digestSha256Hex)) {
    throw new Error('company_work_countersign_unavailable')
  }

  const signal = input.signal ? withLoopbackTimeout(input.signal, 5_000) : AbortSignal.timeout(5_000)
  const response = await request(`${origin}${COMPANY_WORK_DOOR_PREFIX}/local/countersign`, {
    method: 'POST',
    credentials: 'omit',
    redirect: 'error',
    headers: {
      authorization: `Bearer ${localToken}`,
      'content-type': 'application/json'
    },
    body: JSON.stringify({ digestSha256: digestSha256Hex }),
    signal
  })

  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined)
    throw new Error('company_work_countersign_unavailable')
  }

  const body = (await response.json().catch(() => null)) as { environmentSig?: unknown; signature?: unknown } | null
  if (!body) {throw new Error('company_work_countersign_invalid')}
  const sig = typeof body.environmentSig === 'string'
    ? body.environmentSig
    : typeof body.signature === 'string'
      ? body.signature
      : undefined

  if (!sig) {
    throw new Error('company_work_countersign_invalid')
  }

  return sig
}

/**
 * Notify the live verified company child of a `member_erased` sync event (`POST /atum/company/v1/local/member-erased`).
 */
export async function notifyCompanyChildMemberErased(input: {
  origin: string
  localToken: string
  memberRef: string
  fetch?: typeof fetch
  signal?: AbortSignal
}): Promise<void> {
  const { origin, localToken, memberRef } = input
  const request = input.fetch ?? fetch

  if (!LOOPBACK_ORIGIN_RE.test(origin) || !localToken || !memberRef) {
    throw new Error('company_work_erasure_unavailable')
  }

  const signal = input.signal ? withLoopbackTimeout(input.signal, 5_000) : AbortSignal.timeout(5_000)
  const response = await request(`${origin}${COMPANY_WORK_DOOR_PREFIX}/local/member-erased`, {
    method: 'POST',
    credentials: 'omit',
    redirect: 'error',
    headers: {
      authorization: `Bearer ${localToken}`,
      'content-type': 'application/json'
    },
    body: JSON.stringify({ memberRef }),
    signal
  })

  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined)
    throw new Error('company_work_erasure_failed')
  }

  // Unsupported routes can return the Work HTML shell with HTTP 200. Only an
  // explicit acknowledgement permits advancing the durable erasure cursor.
  if (response.status !== 204) {
    const receipt = await response.json().catch(() => null) as { ok?: unknown } | null
    if (receipt?.ok !== true) {throw new Error('company_work_erasure_failed')}
  }
}

/**
 * Durable per-home erased-member ledger (`<homePath>/erased-members.json`, mode 0600) so `member_erased`
 * notices received while sealed or during restart are preserved and replayed to the mounted child on boot.
 */
export function recordLocalCompanyMemberErasure(homePath: string, memberRef: string): string[] {
  const filePath = join(homePath, 'erased-members.json')
  const existing = readLocalCompanyErasedMembers(homePath)

  if (!existing.includes(memberRef)) {
    existing.push(memberRef)
    existing.sort()
    mkdirSync(homePath, { recursive: true, mode: 0o700 })
    writeFileDurably(filePath, `${JSON.stringify({ members: existing }, null, 2)}\n`)

    try {
      chmodSync(filePath, 0o600)
    } catch {
      // Ignore on filesystems without POSIX chmod.
    }
  }

  return existing
}

export function readLocalCompanyErasedMembers(homePath: string): string[] {
  const filePath = join(homePath, 'erased-members.json')

  if (!existsSync(filePath)) {
    return []
  }

  try {
    const parsed = JSON.parse(readFileSync(filePath, 'utf8')) as { members?: unknown }

    if (Array.isArray(parsed?.members) && parsed.members.every(item => typeof item === 'string' && item.length > 0)) {
      return [...new Set(parsed.members as string[])].sort()
    }
  } catch {
    // Fall through to empty list.
  }

  return []
}

/**
 * Acquire or read the company managed link through `WorkManagedLinkOwner` consumer `'company'` (§4.2, §7.1).
 * Uses a dedicated company-home `SecretStore` (strictly isolated from any Personal Work account store).
 */
export async function acquireCompanyManagedLink(input: {
  homeId: string
  homePath: string
  origin: string
  pairingUrl: string
  localToken: string
  managedLink: WorkManagedLinkOwner
  safeStorage: SafeStorageLike
  connectAssertion(): Promise<string>
  current(): boolean
  fetch?: typeof fetch
  signal?: AbortSignal
}): Promise<{ endpoint: string; newLink: boolean }> {
  const storeRoot = join(input.homePath, 'link-custody')
  mkdirSync(storeRoot, { recursive: true, mode: 0o700 })
  const store = createKeychainSecretStore({
    account: { root: storeRoot },
    safeStorage: input.safeStorage,
    onFailure: () => {
      throw new Error('company_work_link_store_unavailable')
    }
  })

  const linkAccountKey = `company:${input.homeId}`
  const ownerFetch = createCompanyChildLoopbackFetch({
    origin: input.origin,
    pairingUrl: input.pairingUrl,
    localToken: input.localToken,
    fetch: input.fetch
  })
  const signal = input.signal ?? new AbortController().signal
  const hadLinkBefore = Boolean(store.get(MANAGED_LINK_STORE_KEY))

  const existingOrigin = await input.managedLink
    .readExistingTunnelOrigin({
      origin: input.origin,
      ownerFetch,
      current: input.current,
      signal
    })
    .catch(() => undefined)

  const leased = await input.managedLink.hold('company', {
    accountKey: linkAccountKey,
    store,
    workOrigin: input.origin,
    ownerFetch,
    ...(input.fetch ? { relayFetch: input.fetch } : {}),
    assertion: input.connectAssertion,
    current: input.current,
    signal
  })

  if (!leased?.tunnelOrigin) {
    throw new Error('company_work_link_unavailable')
  }

  const newLink = !hadLinkBefore || !existingOrigin || existingOrigin !== leased.tunnelOrigin

  return {
    endpoint: leased.tunnelOrigin,
    newLink
  }
}

export type CompanyWorkObservedRunStatus = 'active' | 'completed' | 'stopped' | 'failed'

/**
 * Map a raw Work `orchestration_v2_projection_runs.status` value to active vs terminal run outcome.
 */
export function classifyCompanyRunProjectionStatus(rawStatus: unknown): CompanyWorkObservedRunStatus | null {
  if (typeof rawStatus !== 'string') {
    return null
  }

  switch (rawStatus.trim().toLowerCase()) {
    case 'starting':
    case 'running':
    case 'waiting':
    case 'queued':
    case 'pending':
      return 'active'
    case 'completed':
    case 'complete':
    case 'succeeded':
    case 'done':
      return 'completed'
    case 'cancelled':
    case 'canceled':
    case 'stopped':
    case 'interrupted':
    case 'aborted':
      return 'stopped'
    case 'failed':
    case 'error':
    case 'errored':
    case 'crashed':
      return 'failed'
    default:
      return null
  }
}

/**
 * Read current run statuses for the given `runIds` from `<companyServerHome>/userdata/statev2.sqlite`.
 * Returns an empty map if the database does not exist or cannot be read.
 */
export function readCompanyRunStatuses(
  companyServerHome: string,
  runIds: readonly string[]
): Map<string, CompanyWorkObservedRunStatus> {
  const result = new Map<string, CompanyWorkObservedRunStatus>()

  if (runIds.length === 0) {
    return result
  }

  const dbPath = join(companyServerHome, 'userdata', 'statev2.sqlite')

  if (!existsSync(dbPath)) {
    return result
  }

  let db: DatabaseSync | undefined

  try {
    db = new DatabaseSync(dbPath, { readOnly: true })
    const stmt = db.prepare('SELECT status FROM orchestration_v2_projection_runs WHERE run_id = ? LIMIT 1')

    for (const runId of runIds) {
      const row = stmt.get(runId) as { status?: unknown } | undefined
      const classified = classifyCompanyRunProjectionStatus(row?.status)

      if (classified) {
        result.set(runId, classified)
      }
    }
  } catch {
    // Ignore transient SQLite lock / missing table while child initializes.
  } finally {
    db?.close()
  }

  return result
}
