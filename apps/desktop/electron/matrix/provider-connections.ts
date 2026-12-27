import { randomUUID } from 'node:crypto'

import { z } from 'zod'

import type { MatrixSubscriptionsStatus } from '../../shared/matrix-subscriptions'
import { strictWireObject } from '../../shared/strict-wire-object'

import { readDomainJson } from './domain'

/**
 * The account-wide OpenCode Go connection (`atum.provider-connections/1`, migration 0335).
 *
 * The owner connects once; the platform seals the key in the Shell and serves every assistant
 * from that one row. This client reads only the closed status shape (state, revision and safe
 * model descriptors), sends the key once on connect, and never receives it back. The key is
 * write-only here: it is not logged, not kept in a cache, and not returned to the window.
 */

export const MATRIX_PROVIDER_CONNECTIONS_PROFILE = 'atum.provider-connections/1' as const
export const MATRIX_PROVIDER_CONNECTIONS_PROVIDER = 'opencode_go' as const
type ProviderConnection = typeof MATRIX_PROVIDER_CONNECTIONS_PROVIDER | 'openrouter_free'
export const MATRIX_FREE_MODEL_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,199}:free$/u
export const MATRIX_PROVIDER_MODEL_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,199}$/u
export const MATRIX_OPENCODE_GO_KEY_MIN_BYTES = 8
export const MATRIX_OPENCODE_GO_KEY_MAX_BYTES = 512

const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/u
const MAX_RESPONSE_BYTES = 256 * 1024
const MAX_SAFE = Number.MAX_SAFE_INTEGER

export type MatrixProviderConnectionsAction = 'status' | 'connect' | 'disconnect'

export interface MatrixProviderConnectionsResponse {
  status: number
  value: unknown
}

export interface MatrixProviderConnectionModel {
  id: string
  displayName: string
  efforts: readonly ('low' | 'medium' | 'high')[]
  defaultEffort: 'low' | 'medium' | 'high'
  contextBudget: number
  outputBudget: number
}

export interface MatrixProviderConnectionSnapshot {
  revision: number
  connection: {
    state: 'connected' | 'disconnected'
    revision: number
    models: readonly MatrixProviderConnectionModel[]
    connectedAt?: number
    keyHash?: string
    eligibleAgents?: readonly string[]
  }
}

function isPlainProto(value: unknown): boolean {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return false
  }

  const proto = Object.getPrototypeOf(value)

  return proto === Object.prototype || proto === null
}

const EFFORTS = ['low', 'medium', 'high'] as const

export type MatrixProviderEffort = (typeof EFFORTS)[number]

const EffortSchema = z.enum(EFFORTS)
const KeyHashSchema = z.string().regex(/^[a-f0-9]{64}$/u)
const EligibleAgentsSchema = z.array(z.string().regex(UUID))
const SafeNonNegInt = z.int().min(0).max(MAX_SAFE)

const modelSchema = (provider: ProviderConnection) =>
  z.custom<unknown>(isPlainProto).pipe(strictWireObject({
    id: z.string().regex(provider === 'openrouter_free' ? MATRIX_FREE_MODEL_PATTERN : MATRIX_PROVIDER_MODEL_ID_PATTERN),
    displayName: z.string().refine(name => [...name].length >= 1 && [...name].length <= 120),
    efforts: z.array(EffortSchema).max(3).refine(list => new Set(list).size === list.length),
    defaultEffort: EffortSchema,
    contextBudget: z.int().min(1).max(2_000_000),
    outputBudget: z.int().min(1).max(2_000_000)
  }))

const connectionRowSchema = (provider: ProviderConnection) => {
  const models = z.array(modelSchema(provider)).max(64)

  if (provider === 'openrouter_free') {
    return z.union([
      z.custom<unknown>(isPlainProto).pipe(strictWireObject({
        provider: z.literal('openrouter_free'),
        state: z.literal('connected'),
        revision: SafeNonNegInt,
        models,
        modelPolicy: z.literal('subscription'),
        connectedAt: SafeNonNegInt,
        keyVersion: z.int().min(1).max(2_147_483_647),
        keyHash: KeyHashSchema,
        eligibleAgents: EligibleAgentsSchema
      })),
      z.custom<unknown>(isPlainProto).pipe(strictWireObject({
        provider: z.literal('openrouter_free'),
        state: z.literal('disconnected'),
        revision: SafeNonNegInt,
        models,
        modelPolicy: z.literal('none'),
        keyHash: KeyHashSchema.optional(),
        eligibleAgents: EligibleAgentsSchema
      }))
    ])
  }

  return z.union([
    z.custom<unknown>(isPlainProto).pipe(strictWireObject({
      provider: z.literal(MATRIX_PROVIDER_CONNECTIONS_PROVIDER),
      state: z.literal('connected'),
      revision: SafeNonNegInt,
      models,
      modelPolicy: z.literal('subscription'),
      connectedAt: SafeNonNegInt,
      keyVersion: z.int().min(1).max(2_147_483_647)
    })),
    z.custom<unknown>(isPlainProto).pipe(strictWireObject({
      provider: z.literal(MATRIX_PROVIDER_CONNECTIONS_PROVIDER),
      state: z.literal('disconnected'),
      revision: SafeNonNegInt,
      models,
      modelPolicy: z.literal('none')
    }))
  ])
}

const StatusSchemas: Record<ProviderConnection, z.ZodTypeAny> = {
  opencode_go: z.custom<unknown>(isPlainProto).pipe(strictWireObject({
    profile: z.literal(MATRIX_PROVIDER_CONNECTIONS_PROFILE),
    revision: SafeNonNegInt,
    connections: z.tuple([connectionRowSchema('opencode_go')])
  })),
  openrouter_free: z.custom<unknown>(isPlainProto).pipe(strictWireObject({
    profile: z.literal(MATRIX_PROVIDER_CONNECTIONS_PROFILE),
    revision: SafeNonNegInt,
    connections: z.tuple([connectionRowSchema('openrouter_free')])
  }))
}

/**
 * The one account status Settings and the picker share. The platform connection is authoritative
 * for OpenCode Go when its read succeeded; the pre-R1 local key remains the fallback only when
 * the route could not be read at all. ChatGPT keeps its existing account-store status.
 */
export function matrixSubscriptionsWithProviderConnections(
  local: MatrixSubscriptionsStatus,
  platform: MatrixProviderConnectionSnapshot | undefined
): MatrixSubscriptionsStatus {
  return {
    ...local,
    providers: local.providers.map(provider => {
      if (provider.id !== 'opencode-go') {
        return provider
      }

      if (!platform) {
        return { ...provider, source: 'local' as const }
      }

      const connected = platform.connection.state === 'connected'

      return {
        id: 'opencode-go' as const,
        connected,
        source: 'platform' as const,
        revision: platform.connection.revision,
        ...(connected
          ? {
              models: platform.connection.models.map(model => model.id),
              modelDetails: platform.connection.models
            }
          : {})
      }
    })
  }
}

/**
 * The status exactly as the closed contract states it: one opencode_go row, no credential field,
 * and no unknown key. Anything else is unavailable; a malformed answer never becomes a weak
 * "disconnected" that lets a picker offer an unusable model.
 */
export function parseMatrixProviderConnectionsStatus(
  value: unknown, provider: ProviderConnection = MATRIX_PROVIDER_CONNECTIONS_PROVIDER
): MatrixProviderConnectionSnapshot | undefined {
  const parsed = StatusSchemas[provider].safeParse(value)

  if (!parsed.success) {
    return undefined
  }

  const data = parsed.data as {
    revision: number
    connections: [
      {
        state: 'connected' | 'disconnected'
        revision: number
        models: MatrixProviderConnectionModel[]
        connectedAt?: number
        keyHash?: string
        eligibleAgents?: string[]
      }
    ]
  }
  const row = data.connections[0]

  if (row.revision > data.revision) {
    return undefined
  }

  return {
    revision: data.revision,
    connection: {
      state: row.state,
      revision: row.revision,
      models: row.models,
      ...(row.state === 'connected' && row.connectedAt !== undefined ? { connectedAt: row.connectedAt } : {}),
      ...(row.keyHash ? { keyHash: row.keyHash } : {}),
      ...(row.eligibleAgents ? { eligibleAgents: row.eligibleAgents } : {})
    }
  }
}

/** The key rules the platform enforces; checked before the key leaves main. */
function hasControlCharacter(value: string): boolean {
  return [...value].some(character => {
    const code = character.charCodeAt(0)

    return code <= 0x1f || code === 0x7f
  })
}

const OpenCodeGoKeySchema = z.string().refine(
  value =>
    Buffer.byteLength(value, 'utf8') >= MATRIX_OPENCODE_GO_KEY_MIN_BYTES &&
    Buffer.byteLength(value, 'utf8') <= MATRIX_OPENCODE_GO_KEY_MAX_BYTES &&
    [...value].length <= MATRIX_OPENCODE_GO_KEY_MAX_BYTES &&
    !hasControlCharacter(value)
)

export function parseMatrixOpenCodeGoKey(value: unknown): string | undefined {
  const parsed = OpenCodeGoKeySchema.safeParse(value)

  return parsed.success ? parsed.data : undefined
}

/** One fixed owner route; the bearer and base stay in native main. */
export async function requestMatrixProviderConnections(
  resource: string,
  accessToken: string,
  action: MatrixProviderConnectionsAction,
  signal: AbortSignal,
  body?: unknown,
  provider: ProviderConnection = MATRIX_PROVIDER_CONNECTIONS_PROVIDER
): Promise<MatrixProviderConnectionsResponse> {
  signal.throwIfAborted()

  const routes = {
    status: provider === 'openrouter_free' ? 'provider-connections?provider=openrouter_free' : 'provider-connections',
    connect: 'provider-connections/connect',
    disconnect: 'provider-connections/disconnect'
  } as const

  const response = await fetch(`${resource}/${routes[action]}`, {
    method: action === 'status' ? 'GET' : 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: 'application/json',
      ...(action === 'status' ? {} : { 'Content-Type': 'application/json; charset=utf-8' })
    },
    ...(action === 'status' ? {} : { body: JSON.stringify(body) }),
    cache: 'no-store',
    credentials: 'omit',
    redirect: 'error',
    signal
  })

  if (response.status === 401) {
    await response.body?.cancel()
    throw new Error('matrix_s1_authentication')
  }

  if (!response.headers.get('content-type')?.startsWith('application/json')) {
    await response.body?.cancel()

    return { status: response.status, value: null }
  }

  try {
    return { status: response.status, value: await readDomainJson(response, MAX_RESPONSE_BYTES) }
  } catch {
    return { status: response.status, value: null }
  }
}

export interface MatrixProviderConnectionsScope {
  accountKey: string
  generation: number
}

interface MatrixProviderConnectionsOptions {
  scope(): MatrixProviderConnectionsScope | null
  call(
    action: MatrixProviderConnectionsAction,
    signal: AbortSignal,
    body?: unknown
  ): Promise<MatrixProviderConnectionsResponse>
  changed(): void
  now?(): number
}

const TIMEOUT_MS = 20_000

function sameScope(left: MatrixProviderConnectionsScope | null, right: MatrixProviderConnectionsScope | null): boolean {
  return left?.accountKey === right?.accountKey && left?.generation === right?.generation
}

/**
 * Account-generation-fenced cache of the one OpenCode Go connection. A failed read leaves the
 * last good status in place (the row says it could not refresh); a connect/disconnect adopts the
 * platform's own answer. The key never enters this object.
 */
export class MatrixProviderConnections {
  private owner: MatrixProviderConnectionsScope | null = null
  private snapshot: MatrixProviderConnectionSnapshot | undefined
  private lastReadAt = 0
  private pending?: Promise<MatrixProviderConnectionSnapshot | undefined>

  constructor(
    private readonly options: MatrixProviderConnectionsOptions,
    private readonly provider: ProviderConnection = MATRIX_PROVIDER_CONNECTIONS_PROVIDER
  ) {}

  activate(owner: MatrixProviderConnectionsScope | null): void {
    if (sameScope(owner, this.owner)) {
      return
    }

    this.owner = owner
    this.snapshot = undefined
    this.lastReadAt = 0
    this.pending = undefined
  }

  view(): MatrixProviderConnectionSnapshot | undefined {
    return this.snapshot
  }

  /** Read now unless the last success is fresh; a stale or failed read never throws. */
  async refresh(force = false): Promise<MatrixProviderConnectionSnapshot | undefined> {
    const owner = this.options.scope()
    this.activate(owner)

    if (!owner) {
      return undefined
    }

    const now = this.options.now?.() ?? Date.now()

    if (!force && this.snapshot && now - this.lastReadAt < 15_000) {
      return this.snapshot
    }

    if (force) {
      return this.readStatus(owner)
    }

    if (this.pending) {
      return this.pending
    }

    const pending = this.readStatus(owner).finally(() => {
      if (this.pending === pending) {this.pending = undefined}
    })
    this.pending = pending

    return pending
  }

  private async readStatus(owner: MatrixProviderConnectionsScope): Promise<MatrixProviderConnectionSnapshot | undefined> {
    let response: MatrixProviderConnectionsResponse

    try {
      response = await this.options.call('status', AbortSignal.timeout(TIMEOUT_MS))
    } catch {
      return undefined
    }

    if (!sameScope(owner, this.options.scope())) {
      return undefined
    }

    const next = response.status === 200 ? parseMatrixProviderConnectionsStatus(response.value, this.provider) : undefined

    if (!next) {
      return undefined
    }

    if (this.snapshot && next.connection.revision < this.snapshot.connection.revision) {
      return this.snapshot
    }

    this.snapshot = next
    this.lastReadAt = Date.now()
    this.options.changed()

    return next
  }

  /**
   * Connect the account's OpenCode Go key. The value is sent once and never stored here; the
   * platform's answer is the only thing kept.
   */
  async connect(value: string): Promise<boolean> {
    const key = parseMatrixOpenCodeGoKey(value)

    if (!key || !this.options.scope()) {
      return false
    }

    const body = {
      profile: MATRIX_PROVIDER_CONNECTIONS_PROFILE,
      requestId: randomUUID(),
      provider: this.provider,
      credential: { kind: 'api_key', value: key }
    }

    const owner = this.options.scope()
    let response: MatrixProviderConnectionsResponse

    try {
      response = await this.options.call('connect', AbortSignal.timeout(TIMEOUT_MS), body)
    } catch {
      return false
    }

    if (!sameScope(owner, this.options.scope())) {
      return false
    }

    const next = response.status === 200 ? parseMatrixProviderConnectionsStatus(response.value, this.provider) : undefined

    if (!next || next.connection.state !== 'connected') {
      return false
    }

    this.snapshot = next
    this.lastReadAt = Date.now()
    this.options.changed()

    return true
  }

  /** Revoke the account's connection, fenced by its live revision; one conflict is re-read. */
  async disconnect(): Promise<boolean> {
    if (!this.options.scope()) {
      return false
    }

    const disconnectOwner = this.options.scope()

    for (let attempt = 0; attempt < 2; attempt++) {
      const current = await this.refresh(true)

      if (!current || !sameScope(disconnectOwner, this.options.scope())) {
        return false
      }

      const owner = this.options.scope()
      let response: MatrixProviderConnectionsResponse

      try {
        response = await this.options.call('disconnect', AbortSignal.timeout(TIMEOUT_MS), {
          profile: MATRIX_PROVIDER_CONNECTIONS_PROFILE,
          requestId: randomUUID(),
          provider: this.provider,
          expectedRevision: current.connection.revision
        })
      } catch {
        return false
      }

      if (!sameScope(owner, this.options.scope())) {
        return false
      }

      const next = response.status === 200 ? parseMatrixProviderConnectionsStatus(response.value, this.provider) : undefined

      if (next) {
        this.snapshot = next
        this.lastReadAt = Date.now()
        this.options.changed()

        return next.connection.state === 'disconnected'
      }

      // 409 revision_conflict: another device connected first. Re-read once and fence again.
      if (response.status !== 409) {
        return false
      }
    }

    return false
  }
}
