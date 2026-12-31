import { randomUUID } from 'node:crypto'

import { z } from 'zod'

import { isDesktopLocale } from '../../shared/desktop-locale'
import {
  classifyHostedGoogleAccessMode,
  firstRunGoogleConnected,
  matchesGoogleReadOnlyScopes,
  MATRIX_GOOGLE_LEGACY_PROFILE,
  MATRIX_GOOGLE_PERSONAL_PROFILE,
  MATRIX_GOOGLE_PROFILE_HEADER,
  MATRIX_GOOGLE_SERVICES,
  type MatrixGoogleAccountProfile,
  type MatrixGoogleAccountReason,
  type MatrixGoogleConnectionBridge,
  type MatrixGoogleConnectionContext,
  type MatrixGoogleConnectionResult,
  type MatrixGoogleConnectionStatus,
  type MatrixGoogleReadOnlyConnectInput,
  type MatrixGoogleService,
  projectHostedGoogleCapabilities
} from '../../shared/matrix-google-connections'
import { type MatrixGoogleFence, parseMatrixGoogleFence } from '../../shared/matrix-google-fence'
import {
  MATRIX_GOOGLE_HOST_BRIDGE_CONTRACT,
  MATRIX_GOOGLE_HOST_BRIDGE_HEADER,
  MATRIX_GOOGLE_PROPOSALS_PATH,
  MATRIX_GOOGLE_WRITE_STATUS,
  type MatrixGoogleWriteActionAnswer,
  type MatrixGoogleWriteActionInput,
  type MatrixGoogleWriteListAnswer,
  parseMatrixGoogleWorkProposalList,
  parseMatrixGoogleWriteActionInput,
  parseMatrixGoogleWriteProposalList
} from '../../shared/matrix-google-write-proposal'

import { fetchDomainJson } from './domain-http'

/** Main-owned authority captured before a Google connection operation begins. */
export interface MatrixGoogleConnectionBoundaryOwner {
  accountKey: string
  generation: number
  userId: string
  deviceId: string
  host: object
}

/** The only SDK capability the Google fence publisher needs from the captured host. */
export interface MatrixGoogleFenceHost {
  queue: {
    command(command: unknown, timeoutMs?: number): Promise<unknown>
  }
}

export interface MatrixGoogleConnectionIpcHandlerOptions<Event> {
  /** Must reject an untrusted renderer before its request is inspected. */
  assertSender(event: Event): void
  /** Main owns availability; the renderer cannot select a bridge. */
  connections(): MatrixGoogleConnectionBridge | undefined
  /** Called only after a first-run-tagged provider result confirms a connected source. */
  firstRunConnected?(context: MatrixGoogleConnectionContext, status: MatrixGoogleConnectionStatus): void | Promise<void>
}

const unavailable = (): MatrixGoogleConnectionResult => ({ status: null, error: 'unavailable' })
const invalidInput = (): MatrixGoogleConnectionResult => ({ status: null, error: 'invalid_input' })

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null
}

function exactKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
  const actual = Object.keys(value)

  return actual.length === keys.length && keys.every(key => Object.hasOwn(value, key))
}

const firstRunContextSchema = z.strictObject({
  origin: z.literal('first_run'),
  locale: z.string().refine(isDesktopLocale)
})

const preferenceItemSchema = z.strictObject({
  id: z.string().max(128),
  enabled: z.boolean()
})

const readOnlyServicesSchema = z
  .array(z.enum(MATRIX_GOOGLE_SERVICES))
  .min(1)
  .max(MATRIX_GOOGLE_SERVICES.length)
  .refine(items => new Set(items).size === items.length)

const googleConnectionRequestSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('status'),
    context: firstRunContextSchema.optional()
  }),
  z.strictObject({
    kind: z.literal('connect'),
    grant: z.enum(['google', 'email-calendar', 'drive']),
    context: firstRunContextSchema.optional()
  }),
  z.strictObject({
    kind: z.literal('connect-read-only'),
    services: readOnlyServicesSchema,
    expectedRevision: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).optional(),
    context: firstRunContextSchema.optional()
  }),
  z.strictObject({
    kind: z.literal('disconnect'),
    groupId: z.string().max(128)
  }),
  z.strictObject({
    kind: z.literal('preferences'),
    preferences: z.array(preferenceItemSchema).max(256)
  }),
  z.strictObject({
    kind: z.literal('disconnect-account'),
    expectedRevision: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).optional()
  })
])

const googleWriteRequestSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('list') }),
  z.strictObject({ kind: z.literal('action'), input: z.unknown() })
])

async function observeFirstRun(
  result: MatrixGoogleConnectionResult,
  context: MatrixGoogleConnectionContext | null,
  connected: MatrixGoogleConnectionIpcHandlerOptions<unknown>['firstRunConnected']
): Promise<MatrixGoogleConnectionResult> {
  if (context && result.status && firstRunGoogleConnected(result.status)) {
    await connected?.(context, result.status)
  }

  return result
}

/** The captured host is part of the owner. Equal account metadata alone is insufficient. */
export function sameMatrixGoogleConnectionOwner(
  captured: MatrixGoogleConnectionBoundaryOwner,
  current: MatrixGoogleConnectionBoundaryOwner | null | undefined
): boolean {
  return Boolean(current && captured.accountKey === current.accountKey && captured.generation === current.generation &&
    captured.userId === current.userId && captured.deviceId === current.deviceId && captured.host === current.host)
}

/**
 * Main-process handler for the fixed renderer Google-connection request union.
 * Sender authority is established before reading `input` or resolving the bridge.
 */
export function createMatrixGoogleConnectionIpcHandler<Event>(
  options: MatrixGoogleConnectionIpcHandlerOptions<Event>
): (event: Event, input: unknown) => Promise<MatrixGoogleConnectionResult> | MatrixGoogleConnectionResult {
  return (event, input) => {
    options.assertSender(event)

    const connections = options.connections()
    const row = record(input)

    if (!connections || !row) {
      return unavailable()
    }

    // Preserve explicit undefined-property rejection for optional fields: `{ kind: 'status', context: undefined }` is invalid.
    if (
      (Object.hasOwn(row, 'context') && row.context === undefined) ||
      (Object.hasOwn(row, 'expectedRevision') && row.expectedRevision === undefined)
    ) {
      return invalidInput()
    }

    const parsed = googleConnectionRequestSchema.safeParse(row)

    if (!parsed.success) {
      return invalidInput()
    }

    const request = parsed.data

    switch (request.kind) {
      case 'status':
        return connections.status().then(result => observeFirstRun(result, request.context ?? null, options.firstRunConnected))

      case 'connect':
        return connections
          .connect(request.grant)
          .then(result => observeFirstRun(result, request.context ?? null, options.firstRunConnected))

      case 'connect-read-only':
        return connections.connectReadOnly
          ? connections
              .connectReadOnly({
                services: request.services,
                ...(request.expectedRevision !== undefined ? { expectedRevision: request.expectedRevision } : {})
              })
              .then(result => observeFirstRun(result, request.context ?? null, options.firstRunConnected))
          : unavailable()

      case 'disconnect':
        return connections.disconnect(request.groupId)

      case 'preferences':
        return connections.setSourcePreferences(request.preferences)

      case 'disconnect-account':
        return connections.disconnectAccount ? connections.disconnectAccount(request.expectedRevision) : unavailable()
    }
  }
}

/** What main does for the Google write cards, through the owner's bearer (`matrixGoogleWriteProposals`). */
export interface MatrixGoogleWriteProposalsBridge {
  list(): Promise<MatrixGoogleWriteListAnswer>
  act(input: MatrixGoogleWriteActionInput): Promise<MatrixGoogleWriteActionAnswer>
}

const writeUnavailable = { state: 'unavailable' } as const

/**
 * Main-process handler for the Google write cards (`MATRIX_GOOGLE_WRITE_IPC`). Sender authority is
 * established before the input is read; only `list`, or one action with the proposal and the
 * digest of what the card rendered, crosses. Anything else, or no bridge, is unavailable.
 */
export function createMatrixGoogleWriteIpcHandler<Event>(options: {
  assertSender(event: Event): void
  proposals(): MatrixGoogleWriteProposalsBridge | undefined
}): (event: Event, input: unknown) => Promise<MatrixGoogleWriteListAnswer | MatrixGoogleWriteActionAnswer> {
  return async (event, input) => {
    options.assertSender(event)

    const proposals = options.proposals()

    if (!proposals) {
      return writeUnavailable
    }

    const parsed = googleWriteRequestSchema.safeParse(input)

    if (!parsed.success) {
      return writeUnavailable
    }

    if (parsed.data.kind === 'list') {
      return proposals.list()
    }

    const action = parseMatrixGoogleWriteActionInput(parsed.data.input)

    return action ? proposals.act(action) : writeUnavailable
  }
}

function fenceHost(value: object): MatrixGoogleFenceHost | null {
  const candidate = value as Partial<MatrixGoogleFenceHost>

  return candidate.queue && typeof candidate.queue === 'object' && typeof candidate.queue.command === 'function'
    ? candidate as MatrixGoogleFenceHost
    : null
}

/**
 * Publishes through the exact host captured with the connection owner. Main's
 * current-owner callback supplies the existing readiness and lifecycle policy.
 */
export async function publishMatrixGoogleFence(
  owner: MatrixGoogleConnectionBoundaryOwner,
  currentOwner: () => MatrixGoogleConnectionBoundaryOwner | null | undefined
): Promise<MatrixGoogleFence> {
  if (!sameMatrixGoogleConnectionOwner(owner, currentOwner())) {
    throw new Error('matrix_google_fence_stale')
  }

  const host = fenceHost(owner.host)

  if (!host) {
    throw new Error('matrix_google_fence_unavailable')
  }

  const raw = await host.queue.command({
    kind: 'publishGoogleFence',
    identity: { userId: owner.userId, deviceId: owner.deviceId }
  }, 30_000)

  if (!sameMatrixGoogleConnectionOwner(owner, currentOwner())) {
    throw new Error('matrix_google_fence_stale')
  }

  const fence = parseMatrixGoogleFence(raw)

  if (!fence) {
    throw new Error('matrix_google_fence_unavailable')
  }

  return fence
}

/** Read only the owner-scoped platform projection. Never interpret an unreadable account as disconnected. */
export async function requestMatrixGoogleAccountStatus(
  resource: string, accessToken: string, signal: AbortSignal
): Promise<MatrixGoogleConnectionResult> {
  return (await readMatrixGoogleAccount(resource, accessToken, signal)).result
}

/** The projection plus the matched wire profile for mutations. */
async function readMatrixGoogleAccount(
  resource: string, accessToken: string, signal: AbortSignal
): Promise<{
  result: MatrixGoogleConnectionResult
  profile?: MatrixGoogleAccountProfile
}> {
  let fetched

  try {
    fetched = await fetchDomainJson({
      url: `${resource}/google/status`,
      token: accessToken,
      headers: { [MATRIX_GOOGLE_PROFILE_HEADER]: MATRIX_GOOGLE_PERSONAL_PROFILE },
      cache: 'no-store',
      credentials: 'omit',
      signal,
      maxBytes: 32 * 1024
    })
  } catch {
    return { result: { status: null, error: 'network' } }
  }

  if (fetched.status === 401) {
    throw new Error('matrix_s1_authentication')
  }

  if (!fetched.okJson) {
    return { result: { status: null, error: 'network' } }
  }

  const value = record(fetched.value)
  const profile =
    value?.profile === MATRIX_GOOGLE_PERSONAL_PROFILE
      ? MATRIX_GOOGLE_PERSONAL_PROFILE
      : value?.profile === MATRIX_GOOGLE_LEGACY_PROFILE
        ? MATRIX_GOOGLE_LEGACY_PROFILE
        : undefined

  // Every matched /3 status MUST carry a boolean `readOnlyConnectEnabled`; reject malformed /3 responses fail-closed.
  const readOnlyConnectEnabled =
    profile === MATRIX_GOOGLE_PERSONAL_PROFILE ? value?.readOnlyConnectEnabled : undefined

  if (!value || !profile ||
      (profile === MATRIX_GOOGLE_PERSONAL_PROFILE && typeof readOnlyConnectEnabled !== 'boolean') ||
      !Number.isSafeInteger(value.revision) || Number(value.revision) < 0 ||
      !Array.isArray(value.scopes) || value.scopes.length > 64 ||
      !value.scopes.every(scope => typeof scope === 'string' && scope.length > 0 && scope.length <= 256) ||
      (value.state !== 'ready' && value.state !== 'disconnected' && value.state !== 'attention')) {
    return { result: { status: null, error: 'network' } }
  }

  const state = value.state
  const revision = Number(value.revision)

  // The pinned account, refusal and attention reason are additive: an older platform sends none, and malformed values are dropped.
  const email = typeof value.googleEmail === 'string' && value.googleEmail.length <= 320 &&
    /^[^\s@]+@[^\s@]+$/u.test(value.googleEmail)
    ? value.googleEmail
    : undefined

  const reason: MatrixGoogleAccountReason | undefined =
    state === 'attention' && (value.reason === 'revocation_unknown' || value.reason === 'provider_unavailable')
      ? value.reason
      : undefined

  const capabilities =
    state === 'ready' || state === 'attention'
      ? projectHostedGoogleCapabilities(value.scopes as string[], state, reason)
      : undefined

  const accessMode =
    state === 'ready' || state === 'attention'
      ? classifyHostedGoogleAccessMode(value.scopes as string[], profile)
      : undefined

  // An inconsistent /3 reply must not confirm a service, enable a gate or authorize a downgrade.
  if (profile === MATRIX_GOOGLE_PERSONAL_PROFILE && (
    (state === 'disconnected' ? value.scopes.length !== 0 : revision === 0 || !accessMode) ||
    (state === 'attention' && !reason)
  )) {
    return { result: { status: null, error: 'network' } }
  }

  return {
    profile,
    result: {
      status: {
        available: true,
        sources: [],
        accountState: state,
        accountRevision: revision,
        ...(profile === MATRIX_GOOGLE_PERSONAL_PROFILE
          ? {
              accountProfile: MATRIX_GOOGLE_PERSONAL_PROFILE,
              accountReadOnlyConnectEnabled: readOnlyConnectEnabled as boolean
            }
          : {}),
        ...(accessMode ? { accountAccessMode: accessMode } : {}),
        ...(capabilities ? { accountCapabilities: capabilities } : {}),
        ...(reason ? { accountReason: reason } : {}),
        ...(email && state !== 'disconnected' ? { accountEmail: email } : {}),
        ...(value.refusal === 'google_account_mismatch' && state !== 'disconnected'
          ? { accountNotice: 'google_account_mismatch' as const }
          : {})
      }
    }
  }
}

/**
 * Disconnect the account's hosted Google connection (Shell `POST /google/disconnect`, which revokes the
 * Google grant). Reads the current revision and matched profile first and names both, so a disconnect
 * never acts on a connection it didn't see; then reads the projection again and returns it. Only a
 * projection that says `disconnected` means it is done: an `attention` answer (revocation not confirmed)
 * is returned as it is so the window can say Disconnect didn't finish and offer it again.
 */
export async function requestMatrixGoogleAccountDisconnect(
  resource: string, accessToken: string, signal: AbortSignal, expectedRevision?: number
): Promise<MatrixGoogleConnectionResult> {
  const before = await readMatrixGoogleAccount(resource, accessToken, signal)
  const revision = before.result.status?.accountRevision

  if (revision === undefined || !before.profile || before.result.status?.accountState === 'disconnected') {
    return before.result
  }

  // A fresh status cannot authorize revoking a different grant from the one the person confirmed.
  if (expectedRevision !== undefined && revision !== expectedRevision) {
    return { status: null, error: 'conflict' }
  }

  const profile = before.profile
  let fetched

  try {
    fetched = await fetchDomainJson({
      url: `${resource}/google/disconnect`,
      method: 'POST',
      token: accessToken,
      ...(profile === MATRIX_GOOGLE_PERSONAL_PROFILE
        ? { headers: { [MATRIX_GOOGLE_PROFILE_HEADER]: MATRIX_GOOGLE_PERSONAL_PROFILE } }
        : {}),
      body: { profile, requestId: randomUUID(), expectedRevision: revision },
      cache: 'no-store',
      credentials: 'omit',
      signal,
      maxBytes: 32 * 1024
    })
  } catch {
    return { status: null, error: 'network' }
  }

  if (fetched.status === 401) {
    throw new Error('matrix_s1_authentication')
  }

  if (!fetched.okJson) {
    // A changed connection (409) is not a failure of this Mac: the person reads the new state and decides again.
    return { status: null, error: fetched.status === 409 ? 'busy' : 'network' }
  }

  const value = record(fetched.value)

  if (!value || value.profile !== profile || value.state !== 'revoking') {
    return { status: null, error: 'network' }
  }

  return (await readMatrixGoogleAccount(resource, accessToken, signal)).result
}

function validatedGoogleAuthorizeUrl(value: unknown, services?: readonly MatrixGoogleService[]): string {
  const row = record(value)
  const expectedProfile = services ? MATRIX_GOOGLE_PERSONAL_PROFILE : MATRIX_GOOGLE_LEGACY_PROFILE

  if (!row || row.profile !== expectedProfile || row.state !== 'authorization_required' || typeof row.authorizeUrl !== 'string') {
    throw new Error('matrix_google_unavailable')
  }

  const url = new URL(row.authorizeUrl)

  if (url.origin !== 'https://accounts.google.com' || url.username || url.password) {
    throw new Error('matrix_google_unavailable')
  }

  if (services) {
    const scopes = url.searchParams.getAll('scope')
    const incremental = url.searchParams.getAll('include_granted_scopes')
    if (url.pathname !== '/o/oauth2/v2/auth' || scopes.length !== 1 ||
        !matchesGoogleReadOnlyScopes(scopes[0].split(' '), services) ||
        incremental.length !== 1 || incremental[0] !== 'false') {
      throw new Error('matrix_google_unavailable')
    }
  }

  return url.href
}

/** Start the legacy `/1` platform OAuth flow; only main may open the validated Google URL. */
export async function requestMatrixGoogleAccountConnect(resource: string, accessToken: string, signal: AbortSignal): Promise<string> {
  const fetched = await fetchDomainJson({
    url: `${resource}/google/connect`,
    method: 'POST',
    token: accessToken,
    body: { profile: MATRIX_GOOGLE_LEGACY_PROFILE, requestId: randomUUID(), returnTo: 'desktop' },
    cache: 'no-store',
    credentials: 'omit',
    signal,
    maxBytes: 32 * 1024
  })

  if (fetched.status === 401) {
    throw new Error('matrix_s1_authentication')
  }

  if (!fetched.okJson) {
    throw new Error('matrix_google_unavailable')
  }

  return validatedGoogleAuthorizeUrl(fetched.value)
}

/**
 * Start the hosted `/3` read-only platform OAuth flow for an explicit unique non-empty service
 * subset at a fresh `expectedRevision`. Never falls back to `/1`; only main may open the URL.
 */
export async function requestMatrixGoogleAccountConnectReadOnly(
  resource: string,
  accessToken: string,
  input: { expectedRevision: number; services: readonly MatrixGoogleService[] },
  signal: AbortSignal
): Promise<string> {
  const services = readOnlyServicesSchema.safeParse(input.services)

  if (!services.success || !Number.isSafeInteger(input.expectedRevision) || input.expectedRevision < 0) {
    throw new Error('matrix_google_invalid_input')
  }

  const fetched = await fetchDomainJson({
    url: `${resource}/google/connect`,
    method: 'POST',
    token: accessToken,
    headers: { [MATRIX_GOOGLE_PROFILE_HEADER]: MATRIX_GOOGLE_PERSONAL_PROFILE },
    body: {
      profile: MATRIX_GOOGLE_PERSONAL_PROFILE,
      requestId: randomUUID(),
      returnTo: 'desktop',
      expectedRevision: input.expectedRevision,
      services: services.data
    },
    cache: 'no-store',
    credentials: 'omit',
    signal,
    maxBytes: 32 * 1024
  })

  if (fetched.status === 401) {
    throw new Error('matrix_s1_authentication')
  }

  if (fetched.status === 409) {
    throw new Error('matrix_google_conflict')
  }

  if (fetched.status === 403) {
    throw new Error('matrix_google_unavailable')
  }

  if (!fetched.okJson) {
    throw new Error('matrix_google_network')
  }

  return validatedGoogleAuthorizeUrl(fetched.value, services.data)
}

export interface HostedMatrixGoogleConnectOptions {
  currentOwner(): MatrixGoogleConnectionBoundaryOwner | null | undefined
  readStatus(signal: AbortSignal): Promise<MatrixGoogleConnectionResult>
  publishFence(
    owner: MatrixGoogleConnectionBoundaryOwner,
    currentOwner: () => MatrixGoogleConnectionBoundaryOwner | null | undefined
  ): Promise<MatrixGoogleFence>
  requestConnectUrl(signal: AbortSignal): Promise<string>
  /** When set, executes hosted `/3` read-only consent with strict negotiation & revision checks (never falls back to `/1`). */
  readOnly?: {
    input: MatrixGoogleReadOnlyConnectInput
    requestConnectUrl(
      params: { expectedRevision: number; services: readonly MatrixGoogleService[] },
      signal: AbortSignal
    ): Promise<string>
  }
  openExternal(url: string): Promise<unknown>
  signal?: AbortSignal
}

/**
 * Hosted Google OAuth boundary (NF-2): publishes `io.atum.google_fence` for the
 * exact captured owner before requesting the authorization URL or opening a
 * browser. Any fence failure or owner handoff fails closed with zero browser opens.
 *
 * For `/3` (`options.readOnly`), requires matched `/3` status with `readOnlyConnectEnabled === true`,
 * a fresh revision matching any caller `expectedRevision`, and confirmed disconnect before downgrading
 * an existing full grant. Never falls back to `/1` on error, mismatch, or misconfiguration.
 */
export async function connectHostedMatrixGoogleAccount(
  options: HostedMatrixGoogleConnectOptions
): Promise<MatrixGoogleConnectionResult> {
  const owner = options.currentOwner()

  if (!owner) {
    return { status: null, error: 'cancelled' }
  }

  let validatedReadOnlyServices: MatrixGoogleService[] | undefined
  let callerExpectedRevision: number | undefined

  if (options.readOnly) {
    const parsedServices = readOnlyServicesSchema.safeParse(options.readOnly.input.services)
    const rev = options.readOnly.input.expectedRevision

    if (!parsedServices.success || (rev !== undefined && (!Number.isSafeInteger(rev) || rev < 0))) {
      return { status: null, error: 'invalid_input' }
    }

    validatedReadOnlyServices = parsedServices.data
    callerExpectedRevision = rev
  }

  let current: MatrixGoogleConnectionResult

  try {
    current = await options.readStatus(options.signal ?? AbortSignal.timeout(20_000))
  } catch {
    return sameMatrixGoogleConnectionOwner(owner, options.currentOwner())
      ? { status: null, error: 'network' }
      : { status: null, error: 'cancelled' }
  }

  if (!sameMatrixGoogleConnectionOwner(owner, options.currentOwner())) {
    return { status: null, error: 'cancelled' }
  }

  if (!current.status) {
    return current
  }

  if (options.readOnly && validatedReadOnlyServices) {
    const { accountProfile, accountReadOnlyConnectEnabled, accountRevision, accountState, accountAccessMode, accountReason } = current.status

    if (
      accountProfile !== MATRIX_GOOGLE_PERSONAL_PROFILE ||
      accountReadOnlyConnectEnabled !== true ||
      typeof accountRevision !== 'number' ||
      !Number.isSafeInteger(accountRevision) ||
      accountRevision < 0
    ) {
      return { status: null, error: 'unavailable' }
    }

    if (callerExpectedRevision !== undefined && accountRevision !== callerExpectedRevision) {
      return { status: null, error: 'conflict' }
    }

    if (accountState !== 'disconnected') {
      // Existing broad/full connections (or unconfirmed revocations) require a confirmed disconnect before switching to limited /3.
      if (accountReason === 'revocation_unknown' || accountAccessMode !== 'read_only') {
        return { status: null, error: 'disconnect_required' }
      }
    }
  } else {
    // On a negotiated /3 server, bare legacy /1 connect must never silently widen or bypass /3.
    if (current.status.accountProfile === MATRIX_GOOGLE_PERSONAL_PROFILE) {
      return { status: null, error: 'unavailable' }
    }

    // A disconnected account connects; an account Google wants connected again (`attention`) reconnects
    // through the same legacy `/1` flow. A ready account is already connected: nothing opens.
    if (current.status.accountReason === 'revocation_unknown' ||
        (current.status.accountState !== 'disconnected' && current.status.accountState !== 'attention')) {
      return current
    }
  }

  try {
    await options.publishFence(owner, options.currentOwner)
  } catch (error) {
    if (
      !sameMatrixGoogleConnectionOwner(owner, options.currentOwner()) ||
      (error instanceof Error && error.message === 'matrix_google_fence_stale')
    ) {
      return { status: null, error: 'cancelled' }
    }

    return { status: null, error: 'fence' }
  }

  if (!sameMatrixGoogleConnectionOwner(owner, options.currentOwner())) {
    return { status: null, error: 'cancelled' }
  }

  let url: string

  try {
    const signal = options.signal ?? AbortSignal.timeout(20_000)

    url = options.readOnly && validatedReadOnlyServices
      ? await options.readOnly.requestConnectUrl(
          { expectedRevision: current.status.accountRevision!, services: validatedReadOnlyServices },
          signal
        )
      : await options.requestConnectUrl(signal)
  } catch (error) {
    if (!sameMatrixGoogleConnectionOwner(owner, options.currentOwner())) {
      return { status: null, error: 'cancelled' }
    }

    if (error instanceof Error && error.message === 'matrix_google_conflict') {
      return { status: null, error: 'conflict' }
    }

    if (error instanceof Error && error.message === 'matrix_google_unavailable') {
      return { status: null, error: 'unavailable' }
    }

    return { status: null, error: 'network' }
  }

  if (!sameMatrixGoogleConnectionOwner(owner, options.currentOwner())) {
    return { status: null, error: 'cancelled' }
  }

  try {
    await options.openExternal(url)
  } catch {
    return sameMatrixGoogleConnectionOwner(owner, options.currentOwner())
      ? { status: null, error: 'network' }
      : { status: null, error: 'cancelled' }
  }

  return sameMatrixGoogleConnectionOwner(owner, options.currentOwner()) ? current : { status: null, error: 'cancelled' }
}

/** A pending list carries whole drafts (bodies, a forward's full quote); this bounds it. */
const WRITE_LIST_BYTES = 4 * 1024 * 1024
const WRITE_ANSWER_BYTES = 4 * 1024

function proposalsUrl(resource: string, ...path: string[]): URL {
  const url = new URL([MATRIX_GOOGLE_PROPOSALS_PATH, ...path.map(part => encodeURIComponent(part))].join('/'), resource)

  if (url.protocol !== 'https:') {
    throw new Error('matrix_google_unavailable')
  }

  return url
}

function proposalHeaders(accessToken: string, body: boolean): Record<string, string> {
  return {
    Authorization: `Bearer ${accessToken}`,
    Accept: 'application/json',
    ...(body ? { 'Content-Type': 'application/json' } : {}),
    [MATRIX_GOOGLE_HOST_BRIDGE_HEADER]: MATRIX_GOOGLE_HOST_BRIDGE_CONTRACT
  }
}

/**
 * Shell's failure states. A 401 asks the account to refresh its bearer once (it is `refused` after
 * that); 400/403/409 are `refused`; anything else Shell did not positively answer is `unavailable`.
 */
function writeStatusFailure(status: number): MatrixGoogleWriteActionAnswer & { state: 'refused' | 'unavailable' } {
  if (status === 401) {
    throw new Error('matrix_s1_authentication')
  }

  return [400, 403, 409].includes(status) ? { state: 'refused' } : writeUnavailable
}

/** The owner's pending, unexpired proposals (`GET /api/connections/google/proposals`). */
export async function requestMatrixGoogleWriteProposals(
  resource: string,
  accessToken: string,
  signal: AbortSignal
): Promise<MatrixGoogleWriteListAnswer> {
  const url = proposalsUrl(resource)
  let fetched

  try {
    fetched = await fetchDomainJson({
      url,
      headers: proposalHeaders(accessToken, false),
      cache: 'no-store',
      credentials: 'omit',
      signal,
      maxBytes: WRITE_LIST_BYTES
    })
  } catch {
    return writeUnavailable
  }

  if (!fetched.okJson) {
    return writeStatusFailure(fetched.status)
  }

  const proposals = parseMatrixGoogleWriteProposalList(fetched.value)
  const work = parseMatrixGoogleWorkProposalList(fetched.value)

  return proposals && work ? { state: 'ok', proposals, work } : writeUnavailable
}

/**
 * One card action (`POST …/{proposalId}/delivered|approve|decline` with exactly `{digest}`). Only
 * HTTP 200 naming this proposal, this digest and the action's own status is `ok`; an approval is
 * `confirmed`, never sent: the assistant's repeated call carries it out.
 */
export async function requestMatrixGoogleWriteAction(
  resource: string,
  accessToken: string,
  input: MatrixGoogleWriteActionInput,
  signal: AbortSignal
): Promise<MatrixGoogleWriteActionAnswer> {
  const url = proposalsUrl(resource, input.proposalId, input.action)
  let fetched

  try {
    fetched = await fetchDomainJson({
      url,
      method: 'POST',
      headers: proposalHeaders(accessToken, true),
      body: { digest: input.digest },
      cache: 'no-store',
      credentials: 'omit',
      signal,
      maxBytes: WRITE_ANSWER_BYTES
    })
  } catch {
    return writeUnavailable
  }

  if (!fetched.okJson) {
    return writeStatusFailure(fetched.status)
  }

  const status = MATRIX_GOOGLE_WRITE_STATUS[input.action]
  const value = record(fetched.value)

  if (!value || value.proposalId !== input.proposalId || value.digest !== input.digest || value.status !== status) {
    return writeUnavailable
  }

  if (exactKeys(value, ['proposalId', 'digest', 'status'])) {
    return { state: 'ok', status }
  }

  // Additive P0-GG1 execution outcome on approve: never report confirmed when the provider execution failed or is unknown.
  if (input.action === 'approve' && exactKeys(value, ['proposalId', 'digest', 'status', 'execution'])) {
    const execution = record(value.execution)

    if (!execution) { return writeUnavailable }

    if (execution.outcome === 'succeeded' && (exactKeys(execution, ['outcome']) ||
        (exactKeys(execution, ['outcome', 'receipt']) && record(execution.receipt)))) {
      return { state: 'ok', status }
    }

    if (execution.outcome === 'failed' && (exactKeys(execution, ['outcome']) ||
        (exactKeys(execution, ['outcome', 'error']) && typeof execution.error === 'string'))) {
      return { state: 'refused' }
    }
  }

  return writeUnavailable
}

/** The account's owner seam: `MatrixAccount.appScope` and `MatrixAccount.s1Request`. */
export interface MatrixGoogleWriteAccount {
  appScope(): { accountKey: string; generation: number } | null
  s1Request<T>(
    send: (accessToken: string, resource: string, requestSignal: AbortSignal) => Promise<T>,
    signal: AbortSignal,
    options?: { timeoutMs?: number }
  ): Promise<T>
}

/**
 * The cards' requests through the owner's native bearer (`account.s1Request`: one refresh after a
 * 401). A second 401 is `refused`; a lost answer, a failure, or an answer that arrives after the
 * account changed is `unavailable`, never confirmed.
 */
export function matrixGoogleWriteProposals(
  account: MatrixGoogleWriteAccount,
  /** The signed-in Matrix user; the list names it so Work cards show only for the account on screen. */
  owner: () => string | undefined = () => undefined
): MatrixGoogleWriteProposalsBridge {
  async function owned<T extends { state: string }>(
    send: (accessToken: string, resource: string, signal: AbortSignal) => Promise<T>
  ): Promise<T | MatrixGoogleWriteActionAnswer & { state: 'refused' | 'unavailable' }> {
    const owner = account.appScope()

    try {
      const answer = await account.s1Request(send, AbortSignal.timeout(20_000))
      const current = account.appScope()

      return owner && current?.accountKey === owner.accountKey && current.generation === owner.generation
        ? answer
        : writeUnavailable
    } catch (error) {
      return error instanceof Error && error.message === 'matrix_s1_authentication' ? { state: 'refused' } : writeUnavailable
    }
  }

  return {
    list: async () => {
      const user = owner()
      const answer = await owned((token, resource, signal) => requestMatrixGoogleWriteProposals(resource, token, signal))

      // Read for one account and named for it; an answer that outlived a sign-in change already fell to unavailable.
      return answer.state === 'ok' && user && owner() === user ? { ...answer, owner: user } : answer
    },
    act: input => owned((token, resource, signal) => requestMatrixGoogleWriteAction(resource, token, input, signal))
  }
}
