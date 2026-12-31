import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  firstRunGoogleConnected,
  type MatrixGoogleConnectionBridge,
  type MatrixGoogleConnectionResult,
  projectMatrixGoogleConnectionView
} from '../../shared/matrix-google-connections'
import type { MatrixGoogleWriteActionInput } from '../../shared/matrix-google-write-proposal'
import {
  GOOGLE_WORK_DRAFTS,
  GOOGLE_WORK_OWNER,
  GOOGLE_WRITE_IDS,
  googleWorkEntry,
  googleWriteEmail,
  googleWriteEntry
} from '../../shared/matrix-google-write-proposal.test-support'

import {
  connectHostedMatrixGoogleAccount,
  createMatrixGoogleConnectionIpcHandler,
  createMatrixGoogleWriteIpcHandler,
  type MatrixGoogleConnectionBoundaryOwner,
  type MatrixGoogleFenceHost,
  matrixGoogleWriteProposals,
  publishMatrixGoogleFence,
  requestMatrixGoogleAccountConnect,
  requestMatrixGoogleAccountConnectReadOnly,
  requestMatrixGoogleAccountDisconnect,
  requestMatrixGoogleAccountStatus,
  requestMatrixGoogleWriteAction,
  requestMatrixGoogleWriteProposals,
  sameMatrixGoogleConnectionOwner
} from './google-connection-boundary'

const ACCOUNT_A = 'a'.repeat(64)
const ACCOUNT_B = 'b'.repeat(64)

interface Deferred<T> {
  promise: Promise<T>
  resolve(value: T): void
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(done => { resolve = done })

  return { promise, resolve }
}

function bridge(): MatrixGoogleConnectionBridge & {
  status: ReturnType<typeof vi.fn>
  connect: ReturnType<typeof vi.fn>
  disconnect: ReturnType<typeof vi.fn>
  setSourcePreferences: ReturnType<typeof vi.fn>
} {
  const result: MatrixGoogleConnectionResult = { status: { sources: [], available: true } }

  return {
    status: vi.fn(async () => result),
    connect: vi.fn(async () => result),
    disconnect: vi.fn(async () => result),
    setSourcePreferences: vi.fn(async () => result)
  }
}

function owner(host: MatrixGoogleFenceHost = { queue: { command: vi.fn(async () => ({ v: 1, since: 7 })) } }): MatrixGoogleConnectionBoundaryOwner {
  return {
    accountKey: ACCOUNT_A,
    generation: 1,
    userId: '@person:matrix.test',
    deviceId: 'DEVICE',
    host
  }
}

describe('Matrix Google connection IPC boundary', () => {
  it('checks the sender before reading an input or resolving the bridge', () => {
    const connections = bridge()
    const assertSender = vi.fn(() => { throw new Error('matrix_ipc_denied') })
    const resolveConnections = vi.fn(() => connections)
    const handler = createMatrixGoogleConnectionIpcHandler({ assertSender, connections: resolveConnections })

    const input = new Proxy({ kind: 'status' }, {
      ownKeys: () => {
        throw new Error('input was read')
      },
      get: () => {
        throw new Error('input was read')
      }
    })

    expect(() => handler({ sender: 'foreign' }, input)).toThrow('matrix_ipc_denied')
    expect(resolveConnections).not.toHaveBeenCalled()
    expect(connections.status).not.toHaveBeenCalled()
  })

  it('dispatches only the fixed request union', async () => {
    const connections = bridge()
    const assertSender = vi.fn()
    const handler = createMatrixGoogleConnectionIpcHandler({ assertSender, connections: () => connections })

    await expect(handler({ sender: 'ui' }, { kind: 'status' })).resolves.toEqual({ status: { sources: [], available: true } })
    await handler({ sender: 'ui' }, { kind: 'connect', grant: 'google' })
    await handler({ sender: 'ui' }, { kind: 'connect', grant: 'email-calendar' })
    await handler({ sender: 'ui' }, { kind: 'connect', grant: 'drive' })
    await handler({ sender: 'ui' }, { kind: 'disconnect', groupId: 'source-a' })
    await handler({ sender: 'ui' }, { kind: 'preferences', preferences: [{ id: 'source-a', enabled: true }] })

    expect(assertSender).toHaveBeenCalledTimes(6)

    // The one consent for Gmail, Calendar and Drive, and the earlier separate grants.
    expect(connections.connect).toHaveBeenNthCalledWith(1, 'google')
    expect(connections.connect).toHaveBeenNthCalledWith(2, 'email-calendar')
    expect(connections.connect).toHaveBeenNthCalledWith(3, 'drive')
    expect(connections.disconnect).toHaveBeenCalledWith('source-a')
    expect(connections.setSourcePreferences).toHaveBeenCalledWith([{ id: 'source-a', enabled: true }])
  })

  it('sends the account-wide disconnect only to its own call, and is unavailable without one', async () => {
    const connections = { ...bridge(), disconnectAccount: vi.fn(async (): Promise<MatrixGoogleConnectionResult> => ({
      status: { sources: [], available: true, accountState: 'disconnected' }
    })) }
    const handler = createMatrixGoogleConnectionIpcHandler({ assertSender: vi.fn(), connections: () => connections })

    await expect(handler({}, { kind: 'disconnect-account' })).resolves.toEqual({
      status: { sources: [], available: true, accountState: 'disconnected' }
    })
    expect(connections.disconnectAccount).toHaveBeenCalledOnce()
    await handler({}, { kind: 'disconnect-account', expectedRevision: 4 })
    expect(connections.disconnectAccount).toHaveBeenLastCalledWith(4)
    expect(await handler({}, { kind: 'disconnect-account', expectedRevision: -1 })).toEqual({ status: null, error: 'invalid_input' })
    expect(connections.disconnect).not.toHaveBeenCalled()
    expect(await handler({}, { kind: 'disconnect-account', groupId: 'source-a' })).toEqual({ status: null, error: 'invalid_input' })

    const legacy = createMatrixGoogleConnectionIpcHandler({ assertSender: vi.fn(), connections: () => bridge() })

    expect(await legacy({}, { kind: 'disconnect-account' })).toEqual({ status: null, error: 'unavailable' })
  })

  it('validates and dispatches hosted /3 connect-read-only only with a unique non-empty service subset', async () => {
    const connectReadOnly = vi.fn(async (): Promise<MatrixGoogleConnectionResult> => ({
      status: {
        available: true,
        sources: [],
        accountState: 'ready',
        accountProfile: 'atum.google-connection/3',
        accountReadOnlyConnectEnabled: true,
        accountRevision: 5,
        accountAccessMode: 'read_only',
        accountCapabilities: { gmail: 'granted', calendar: 'not_granted', drive: 'granted' }
      }
    }))
    const firstRunConnected = vi.fn()
    const handler = createMatrixGoogleConnectionIpcHandler({
      assertSender: vi.fn(),
      connections: () => ({ ...bridge(), connectReadOnly }),
      firstRunConnected
    })

    const context = { origin: 'first_run' as const, locale: 'en' as const }

    await handler({}, { kind: 'connect-read-only', services: ['gmail', 'drive'], expectedRevision: 4, context })
    expect(connectReadOnly).toHaveBeenCalledExactlyOnceWith({ services: ['gmail', 'drive'], expectedRevision: 4 })
    expect(firstRunConnected).toHaveBeenCalledOnce()

    for (const invalid of [
      { kind: 'connect-read-only', services: [] },
      { kind: 'connect-read-only', services: ['gmail', 'gmail'] },
      { kind: 'connect-read-only', services: ['contacts'] },
      { kind: 'connect-read-only', services: ['gmail'], expectedRevision: -1 },
      { kind: 'connect-read-only', services: ['gmail'], expectedRevision: 1.5 },
      { kind: 'connect-read-only', services: ['gmail'], expectedRevision: undefined },
      { kind: 'connect-read-only', services: ['gmail'], extra: true }
    ]) {
      expect(await handler({}, invalid)).toEqual({ status: null, error: 'invalid_input' })
    }

    expect(connectReadOnly).toHaveBeenCalledTimes(1)

    const legacy = createMatrixGoogleConnectionIpcHandler({ assertSender: vi.fn(), connections: () => bridge() })
    expect(await legacy({}, { kind: 'connect-read-only', services: ['gmail'] })).toEqual({ status: null, error: 'unavailable' })
  })

  it('reports a first-run connection only after the provider confirms a connected source', async () => {
    const connections = bridge()
    const firstRunConnected = vi.fn()

    const handler = createMatrixGoogleConnectionIpcHandler({
      assertSender: vi.fn(),
      connections: () => connections,
      firstRunConnected
    })

    const context = { origin: 'first_run' as const, locale: 'vi' as const }

    await handler({}, { kind: 'connect', grant: 'google', context })
    expect(firstRunConnected).not.toHaveBeenCalled()

    connections.connect.mockResolvedValueOnce({
      status: {
        available: true,
        sources: [{ id: 'gmail', groupId: 'google', provider: 'google', kind: 'email', label: 'a@example.test', state: 'connected', enabled: true }]
      }
    })
    await handler({}, { kind: 'connect', grant: 'google', context })
    expect(firstRunConnected).toHaveBeenCalledExactlyOnceWith(context, expect.objectContaining({ available: true }))

    connections.status.mockResolvedValueOnce({ status: null, error: 'network' })
    await handler({}, { kind: 'status', context })
    expect(firstRunConnected).toHaveBeenCalledTimes(1)

    connections.status.mockResolvedValueOnce({
      status: {
        available: true,
        degraded: true,
        sources: [{ id: 'gmail', groupId: 'google', provider: 'google', kind: 'email', label: 'a@example.test', state: 'connected', enabled: true }]
      }
    })
    await handler({}, { kind: 'status', context })
    expect(firstRunConnected).toHaveBeenCalledTimes(1)

    // Hosted ready with zero granted service capabilities must not trigger firstRunConnected.
    connections.status.mockResolvedValueOnce({
      status: {
        available: true,
        accountState: 'ready',
        accountCapabilities: { gmail: 'not_granted', calendar: 'not_granted', drive: 'not_granted' },
        sources: []
      }
    })
    await handler({}, { kind: 'status', context })
    expect(firstRunConnected).toHaveBeenCalledTimes(1)

    // A partial grant (e.g. Drive only) confirms a real connection.
    connections.status.mockResolvedValueOnce({
      status: {
        available: true,
        accountState: 'ready',
        accountCapabilities: { gmail: 'not_granted', calendar: 'not_granted', drive: 'granted' },
        sources: []
      }
    })
    await handler({}, { kind: 'status', context })
    expect(firstRunConnected).toHaveBeenCalledTimes(2)
  })

  it.each([
    [null, 'unavailable'],
    [[], 'unavailable'],
    ['status', 'unavailable'],
    [{ kind: 'status', extra: true }, 'invalid_input'],
    [{ kind: 'status', context: { origin: 'first_run', locale: 'xx' } }, 'invalid_input'],
    [{ kind: 'status', context: { origin: 'settings', locale: 'vi' } }, 'invalid_input'],
    [{ kind: 'connect' }, 'invalid_input'],
    [{ kind: 'connect', grant: 'other' }, 'invalid_input'],
    [{ kind: 'connect', grant: 'drive', extra: true }, 'invalid_input'],
    [{ kind: 'disconnect', groupId: 'x'.repeat(129) }, 'invalid_input'],
    [{ kind: 'disconnect', groupId: 1 }, 'invalid_input'],
    [{ kind: 'preferences', preferences: [{ id: 'source-a', enabled: true, extra: true }] }, 'invalid_input'],
    [{ kind: 'preferences', preferences: [{ id: 'source-a', enabled: 'true' }] }, 'invalid_input'],
    [{ kind: 'preferences', preferences: Array.from({ length: 257 }, () => ({ id: 'source-a', enabled: true })) }, 'invalid_input']
  ])('rejects malformed or extended request %j without dispatch', async (input, error) => {
    const connections = bridge()
    const handler = createMatrixGoogleConnectionIpcHandler({ assertSender: vi.fn(), connections: () => connections })

    expect(await handler({}, input)).toEqual({ status: null, error })
    expect(connections.status).not.toHaveBeenCalled()
    expect(connections.connect).not.toHaveBeenCalled()
    expect(connections.disconnect).not.toHaveBeenCalled()
    expect(connections.setSourcePreferences).not.toHaveBeenCalled()
  })

  it('closes unavailable before input dispatch', async () => {
    const handler = createMatrixGoogleConnectionIpcHandler({ assertSender: vi.fn(), connections: () => undefined })

    expect(await handler({}, { kind: 'status' })).toEqual({ status: null, error: 'unavailable' })
    expect(await handler({}, { kind: 'unknown' })).toEqual({ status: null, error: 'unavailable' })
  })
})

describe('Matrix Google fence publisher', () => {
  it('compares every captured owner field, including the exact host', () => {
    const captured = owner()

    expect(sameMatrixGoogleConnectionOwner(captured, captured)).toBe(true)

    for (const field of ['accountKey', 'generation', 'userId', 'deviceId', 'host'] as const) {
      const current = { ...captured }

      if (field === 'accountKey') { current.accountKey = ACCOUNT_B }

      if (field === 'generation') { current.generation = 2 }

      if (field === 'userId') { current.userId = '@other:matrix.test' }

      if (field === 'deviceId') { current.deviceId = 'OTHER' }

      if (field === 'host') { current.host = {} }
      expect(sameMatrixGoogleConnectionOwner(captured, current)).toBe(false)
    }
  })

  it('publishes only the captured identity through its exact host queue', async () => {
    const command = vi.fn(async () => ({ v: 1, since: 7 }))
    const captured = owner({ queue: { command } })

    await expect(publishMatrixGoogleFence(captured, () => captured)).resolves.toEqual({ v: 1, since: 7 })
    expect(command).toHaveBeenCalledExactlyOnceWith({
      kind: 'publishGoogleFence',
      identity: { userId: '@person:matrix.test', deviceId: 'DEVICE' }
    }, 30_000)
  })

  it.each([
    null,
    {},
    { v: 2, since: 7 },
    { v: 1, since: -1 },
    { v: 1, since: 7, extra: true },
    { v: 1, since: '7' }
  ])('fails closed for an invalid SDK fence receipt %j', async raw => {
    const captured = owner({ queue: { command: vi.fn(async () => raw) } })

    await expect(publishMatrixGoogleFence(captured, () => captured)).rejects.toThrow('matrix_google_fence_unavailable')
  })

  it.each(['accountKey', 'generation', 'userId', 'deviceId', 'host'] as const)(
    'rejects a %s handoff after the SDK queue is pending',
    async field => {
      const pending = deferred<unknown>()
      const captured = owner({ queue: { command: vi.fn(() => pending.promise) } })
      let current: MatrixGoogleConnectionBoundaryOwner | null = captured
      const publication = publishMatrixGoogleFence(captured, () => current)
      const next = { ...captured }

      if (field === 'accountKey') { next.accountKey = ACCOUNT_B }

      if (field === 'generation') { next.generation = 2 }

      if (field === 'userId') { next.userId = '@other:matrix.test' }

      if (field === 'deviceId') { next.deviceId = 'OTHER' }

      if (field === 'host') { next.host = { queue: { command: vi.fn(async () => ({ v: 1, since: 8 })) } } }
      current = next
      pending.resolve({ v: 1, since: 7 })

      await expect(publication).rejects.toThrow('matrix_google_fence_stale')
    }
  )
})

describe('Google account status transport', () => {
  afterEach(() => vi.unstubAllGlobals())
  it.each(['ready', 'disconnected', 'attention'] as const)('projects remote %s without vault sources', async state => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () => new Response(JSON.stringify({
      profile: 'atum.google-connection/1', revision: 2, state, scopes: []
    }), { headers: { 'content-type': 'application/json' } }))

    vi.stubGlobal('fetch', fetch)
    await expect(requestMatrixGoogleAccountStatus('https://api.test', 'test-bearer', AbortSignal.timeout(1000)))
      .resolves.toEqual({ status: { accountRevision: 2, accountState: state, available: true, sources: [] } })
    expect(fetch.mock.calls[0][0]).toBe('https://api.test/google/status')
  })
  it('carries the pinned Google account and a mismatch refusal, only while connected, and drops malformed values', async () => {
    const read = async (body: Record<string, unknown>) => {
      vi.stubGlobal('fetch', vi.fn<typeof globalThis.fetch>(async () => new Response(JSON.stringify({
        profile: 'atum.google-connection/1', revision: 2, scopes: [], ...body
      }), { headers: { 'content-type': 'application/json' } })))

      return requestMatrixGoogleAccountStatus('https://api.test', 'test-bearer', AbortSignal.timeout(1000))
    }

    await expect(read({ state: 'ready', googleEmail: 'hello@example.com', refusal: 'google_account_mismatch' }))
      .resolves.toEqual({ status: { accountRevision: 2, accountState: 'ready', available: true, sources: [],
        accountEmail: 'hello@example.com', accountNotice: 'google_account_mismatch' } })
    await expect(read({ state: 'attention', googleEmail: 'hello@example.com' }))
      .resolves.toEqual({ status: { accountRevision: 2, accountState: 'attention', available: true, sources: [], accountEmail: 'hello@example.com' } })
    await expect(read({ state: 'ready' }))
      .resolves.toEqual({ status: { accountRevision: 2, accountState: 'ready', available: true, sources: [] } })
    await expect(read({ state: 'ready', googleEmail: 'not an email', refusal: 'other' }))
      .resolves.toEqual({ status: { accountRevision: 2, accountState: 'ready', available: true, sources: [] } })
    await expect(read({ state: 'disconnected', googleEmail: 'hello@example.com', refusal: 'google_account_mismatch' }))
      .resolves.toEqual({ status: { accountRevision: 2, accountState: 'disconnected', available: true, sources: [] } })
  })

  it('carries independent, least-privilege granted capabilities and attention reasons without inferring missing scopes or leaking PII', async () => {
    const read = async (body: Record<string, unknown>) => {
      vi.stubGlobal('fetch', vi.fn<typeof globalThis.fetch>(async () => new Response(JSON.stringify({
        profile: 'atum.google-connection/1', revision: 3, ...body
      }), { headers: { 'content-type': 'application/json' } })))

      return requestMatrixGoogleAccountStatus('https://api.test', 'test-bearer', AbortSignal.timeout(1000))
    }

    // Full hosted grant (current Platform 13-scope set) -> all three services granted + Gmail send.
    const full = await read({
      state: 'ready',
      googleEmail: 'support@example.test',
      scopes: [
        'openid',
        'https://www.googleapis.com/auth/userinfo.email',
        'https://www.googleapis.com/auth/gmail.readonly',
        'https://www.googleapis.com/auth/gmail.send',
        'https://www.googleapis.com/auth/calendar.calendarlist.readonly',
        'https://www.googleapis.com/auth/calendar.events',
        'https://www.googleapis.com/auth/drive.readonly'
      ]
    })

    expect(full.status?.accountCapabilities).toEqual({
      gmail: 'granted',
      calendar: 'granted',
      drive: 'granted',
      gmailSend: true
    })
    const fullView = projectMatrixGoogleConnectionView(full)

    expect(fullView).toEqual({
      state: 'connected_all',
      available: true,
      protocol: 'legacy_full',
      readOnlyConnectEnabled: false,
      accessMode: 'full',
      canConnectReadOnly: false,
      canChangeReadOnlyServices: false,
      requiresDisconnectBeforeReadOnly: false,
      canConnectLegacyFull: false,
      capabilities: { gmail: 'granted', calendar: 'granted', drive: 'granted' },
      grantedServices: ['gmail', 'calendar', 'drive'],
      missingServices: [],
      gmailSendGranted: true,
      accountMismatch: false
    })
    expect(JSON.stringify(fullView)).not.toContain('support@example.test')
    expect(JSON.stringify(fullView)).not.toContain('googleapis.com')

    // Least-privilege partial grant: Gmail read-only + Drive read-only (no send, no calendar).
    const partial = await read({
      state: 'ready',
      scopes: [
        'openid',
        'https://www.googleapis.com/auth/userinfo.email',
        'https://www.googleapis.com/auth/gmail.readonly',
        'https://www.googleapis.com/auth/calendar.calendarlist.readonly',
        'https://www.googleapis.com/auth/drive.readonly'
      ]
    })

    expect(partial.status?.accountCapabilities).toEqual({
      gmail: 'granted',
      calendar: 'not_granted',
      drive: 'granted'
    })
    expect(projectMatrixGoogleConnectionView(partial)).toEqual({
      state: 'connected_partial',
      available: true,
      protocol: 'legacy_full',
      readOnlyConnectEnabled: false,
      accessMode: 'full',
      canConnectReadOnly: false,
      canChangeReadOnlyServices: false,
      requiresDisconnectBeforeReadOnly: false,
      canConnectLegacyFull: false,
      capabilities: { gmail: 'granted', calendar: 'not_granted', drive: 'granted' },
      grantedServices: ['gmail', 'drive'],
      missingServices: ['calendar'],
      gmailSendGranted: false,
      accountMismatch: false
    })
    expect(firstRunGoogleConnected(partial.status)).toBe(true)

    // Identity-only scopes (user unticked every service): zero services granted, never inferred.
    const identityOnly = await read({
      state: 'ready',
      scopes: ['openid', 'https://www.googleapis.com/auth/userinfo.email']
    })

    expect(identityOnly.status?.accountCapabilities).toEqual({
      gmail: 'not_granted',
      calendar: 'not_granted',
      drive: 'not_granted'
    })
    expect(firstRunGoogleConnected(identityOnly.status)).toBe(false)
    expect(projectMatrixGoogleConnectionView(identityOnly)).toMatchObject({
      state: 'no_services_granted',
      grantedServices: [],
      missingServices: ['gmail', 'calendar', 'drive']
    })

    // Empty or unknown-only scopes on ready -> omitted on wire, projected as unknown (never granted).
    const absent = await read({ state: 'ready', scopes: [] })
    const unknownOnly = await read({ state: 'ready', scopes: ['https://example.test/custom.scope'] })

    expect(absent.status?.accountCapabilities).toBeUndefined()
    expect(unknownOnly.status?.accountCapabilities).toBeUndefined()
    expect(projectMatrixGoogleConnectionView(absent)).toMatchObject({
      state: 'connected_unknown_scopes',
      capabilities: { gmail: 'unknown', calendar: 'unknown', drive: 'unknown' },
      grantedServices: []
    })
    expect(projectMatrixGoogleConnectionView(unknownOnly)).toMatchObject({
      state: 'connected_unknown_scopes',
      capabilities: { gmail: 'unknown', calendar: 'unknown', drive: 'unknown' }
    })

    // Attention with unconfirmed disconnect revocation vs provider reconnect.
    const revoking = await read({
      state: 'attention',
      reason: 'revocation_unknown',
      scopes: ['openid', 'https://www.googleapis.com/auth/drive.readonly']
    })

    expect(revoking.status?.accountReason).toBe('revocation_unknown')
    expect(revoking.status?.accountCapabilities).toEqual({
      gmail: 'not_granted',
      calendar: 'not_granted',
      drive: 'unknown'
    })
    expect(projectMatrixGoogleConnectionView(revoking)).toMatchObject({
      state: 'revocation_unknown',
      capabilities: { gmail: 'not_granted', calendar: 'not_granted', drive: 'unknown' },
      grantedServices: []
    })

    const reconnect = await read({
      state: 'attention',
      reason: 'provider_unavailable',
      scopes: ['openid', 'https://www.googleapis.com/auth/gmail.readonly', 'https://www.googleapis.com/auth/calendar.events']
    })

    expect(reconnect.status?.accountReason).toBe('provider_unavailable')
    expect(reconnect.status?.accountCapabilities).toEqual({
      gmail: 'revoked',
      calendar: 'revoked',
      drive: 'not_granted'
    })
    expect(projectMatrixGoogleConnectionView(reconnect)).toMatchObject({
      state: 'reconnect_needed',
      capabilities: { gmail: 'revoked', calendar: 'revoked', drive: 'not_granted' },
      grantedServices: []
    })

    // Disconnected drops scopes and capabilities even if a server echoed them.
    const disconnected = await read({
      state: 'disconnected',
      reason: 'revocation_unknown',
      scopes: ['https://www.googleapis.com/auth/gmail.readonly']
    })

    expect(disconnected.status?.accountCapabilities).toBeUndefined()
    expect(disconnected.status?.accountReason).toBeUndefined()
    expect(projectMatrixGoogleConnectionView(disconnected)).toMatchObject({
      state: 'disconnected',
      capabilities: { gmail: 'not_granted', calendar: 'not_granted', drive: 'not_granted' }
    })

    // Denied, cancelled (stale account), retry/network failure, and local partial sources.
    expect(projectMatrixGoogleConnectionView({ status: null, error: 'denied' })).toMatchObject({
      state: 'denied',
      capabilities: { gmail: 'denied', calendar: 'denied', drive: 'denied' },
      error: 'denied'
    })
    expect(projectMatrixGoogleConnectionView({ status: null, error: 'cancelled' })).toMatchObject({
      state: 'cancelled',
      capabilities: { gmail: 'unknown', calendar: 'unknown', drive: 'unknown' },
      error: 'cancelled'
    })
    expect(projectMatrixGoogleConnectionView({ status: null, error: 'network' })).toMatchObject({
      state: 'error',
      capabilities: { gmail: 'unknown', calendar: 'unknown', drive: 'unknown' },
      error: 'network'
    })
    expect(projectMatrixGoogleConnectionView({
      status: {
        available: true,
        sources: [
          { id: 's1', groupId: 'g1', provider: 'google', kind: 'email', label: 'info@example.test', state: 'connected', enabled: true },
          { id: 's2', groupId: 'g1', provider: 'google', kind: 'calendar', label: 'info@example.test', state: 'reconnect', enabled: true }
        ]
      }
    })).toEqual({
      state: 'connected_partial',
      available: true,
      protocol: 'local',
      readOnlyConnectEnabled: false,
      accessMode: 'read_only',
      canConnectReadOnly: false,
      canChangeReadOnlyServices: false,
      requiresDisconnectBeforeReadOnly: false,
      canConnectLegacyFull: false,
      capabilities: { gmail: 'granted', calendar: 'revoked', drive: 'not_granted' },
      grantedServices: ['gmail'],
      missingServices: ['drive'],
      gmailSendGranted: false,
      accountMismatch: false
    })
  })

  it('negotiates /3 status strictly with X-Atum-Google-Profile and required boolean readOnlyConnectEnabled', async () => {
    const read = async (body: Record<string, unknown>) => {
      const fetch = vi.fn<typeof globalThis.fetch>(async () => new Response(JSON.stringify(body), {
        headers: { 'content-type': 'application/json' }
      }))

      vi.stubGlobal('fetch', fetch)
      const result = await requestMatrixGoogleAccountStatus('https://api.test', 'test-bearer', AbortSignal.timeout(1000))

      return { fetch, result }
    }

    // Disconnected on /3 with readOnlyConnectEnabled: true -> offers read-only connect, never legacy /1.
    const discOn = await read({
      profile: 'atum.google-connection/3',
      readOnlyConnectEnabled: true,
      revision: 4,
      state: 'disconnected',
      scopes: []
    })

    expect(new Headers(discOn.fetch.mock.calls[0][1]?.headers).get('X-Atum-Google-Profile')).toBe('atum.google-connection/3')
    expect(projectMatrixGoogleConnectionView(discOn.result)).toMatchObject({
      state: 'disconnected',
      protocol: 'read_only_v3',
      readOnlyConnectEnabled: true,
      accessMode: 'none',
      canConnectReadOnly: true,
      canChangeReadOnlyServices: false,
      requiresDisconnectBeforeReadOnly: false,
      canConnectLegacyFull: false,
      accountRevision: 4
    })

    // Matched /3 with readOnlyConnectEnabled: false -> inspection + disconnect only, no personal or legacy connect.
    const discOff = await read({
      profile: 'atum.google-connection/3',
      readOnlyConnectEnabled: false,
      revision: 4,
      state: 'ready',
      scopes: ['openid', 'https://www.googleapis.com/auth/userinfo.email', 'https://www.googleapis.com/auth/gmail.readonly']
    })

    expect(projectMatrixGoogleConnectionView(discOff.result)).toMatchObject({
      state: 'connected_partial',
      protocol: 'read_only_v3',
      readOnlyConnectEnabled: false,
      accessMode: 'read_only',
      canConnectReadOnly: false,
      canChangeReadOnlyServices: false,
      requiresDisconnectBeforeReadOnly: false,
      canConnectLegacyFull: false,
      grantedServices: ['gmail'],
      missingServices: ['calendar', 'drive'],
      accountRevision: 4
    })

    // Missing or non-boolean readOnlyConnectEnabled on /3 -> fail closed to network/unknown, zero fallback.
    const missingFlag = await read({
      profile: 'atum.google-connection/3',
      revision: 4,
      state: 'disconnected',
      scopes: []
    })

    expect(missingFlag.result).toEqual({ status: null, error: 'network' })
    expect(projectMatrixGoogleConnectionView(missingFlag.result)).toMatchObject({
      state: 'error',
      protocol: 'unknown',
      readOnlyConnectEnabled: false,
      canConnectReadOnly: false,
      canConnectLegacyFull: false
    })

    for (const invalid of [
      { state: 'ready', scopes: ['https://www.googleapis.com/auth/gmail.readonly'] },
      { state: 'disconnected', scopes: ['https://www.googleapis.com/auth/drive'] },
      { state: ['disconnected'], scopes: [] }
    ]) {
      const response = await read({ profile: 'atum.google-connection/3', revision: 1, readOnlyConnectEnabled: true, ...invalid })
      expect(response.result).toEqual({ status: null, error: 'network' })
    }

    // Active /3 limited grant (gmail.readonly + calendar.readonly) -> can reconnect to change service selection.
    const limited = await read({
      profile: 'atum.google-connection/3',
      readOnlyConnectEnabled: true,
      revision: 7,
      state: 'ready',
      scopes: [
        'openid',
        'https://www.googleapis.com/auth/userinfo.email',
        'https://www.googleapis.com/auth/gmail.readonly',
        'https://www.googleapis.com/auth/calendar.readonly'
      ]
    })

    expect(projectMatrixGoogleConnectionView(limited.result)).toMatchObject({
      state: 'connected_partial',
      protocol: 'read_only_v3',
      readOnlyConnectEnabled: true,
      accessMode: 'read_only',
      canConnectReadOnly: true,
      canChangeReadOnlyServices: true,
      requiresDisconnectBeforeReadOnly: false,
      canConnectLegacyFull: false,
      grantedServices: ['gmail', 'calendar'],
      missingServices: ['drive'],
      gmailSendGranted: false,
      accountRevision: 7
    })

    // Existing full 13-scope grant on /3 server -> stays full, requires confirmed disconnect before switching to limited.
    const fullOnV3 = await read({
      profile: 'atum.google-connection/3',
      readOnlyConnectEnabled: true,
      revision: 9,
      state: 'ready',
      scopes: [
        'openid',
        'https://www.googleapis.com/auth/userinfo.email',
        'https://www.googleapis.com/auth/gmail.readonly',
        'https://www.googleapis.com/auth/gmail.send',
        'https://www.googleapis.com/auth/calendar.calendarlist.readonly',
        'https://www.googleapis.com/auth/calendar.events',
        'https://www.googleapis.com/auth/drive.readonly',
        'https://www.googleapis.com/auth/gmail.modify',
        'https://www.googleapis.com/auth/calendar',
        'https://www.googleapis.com/auth/drive',
        'https://www.googleapis.com/auth/contacts.readonly',
        'https://www.googleapis.com/auth/spreadsheets',
        'https://www.googleapis.com/auth/documents'
      ]
    })

    expect(projectMatrixGoogleConnectionView(fullOnV3.result)).toMatchObject({
      state: 'connected_all',
      protocol: 'read_only_v3',
      readOnlyConnectEnabled: true,
      accessMode: 'full',
      canConnectReadOnly: false,
      canChangeReadOnlyServices: false,
      requiresDisconnectBeforeReadOnly: true,
      canConnectLegacyFull: false,
      gmailSendGranted: true,
      accountRevision: 9
    })

    // Legacy /1 disconnected server -> explicit legacy full opt-in only, no /3 read-only connect.
    const legacyV1 = await read({
      profile: 'atum.google-connection/1',
      revision: 2,
      state: 'disconnected',
      scopes: []
    })

    expect(projectMatrixGoogleConnectionView(legacyV1.result)).toMatchObject({
      state: 'disconnected',
      protocol: 'legacy_full',
      readOnlyConnectEnabled: false,
      canConnectReadOnly: false,
      canConnectLegacyFull: true
    })
  })

  it.each(['atum.google-connection/1', 'atum.google-connection/3'])('never revokes a replacement grant on %s', async profile => {
    const fetch = vi.fn(async () => Response.json({
      profile, revision: 9, state: 'ready', scopes: ['openid', 'https://www.googleapis.com/auth/userinfo.email',
        'https://www.googleapis.com/auth/drive.readonly'], readOnlyConnectEnabled: true
    }))
    vi.stubGlobal('fetch', fetch)
    const signal = AbortSignal.timeout(1000)
    const current = await requestMatrixGoogleAccountStatus('https://api.test', 'test-bearer', signal)
    expect(current.status?.accountRevision).toBe(9)
    fetch.mockClear()
    await expect(requestMatrixGoogleAccountDisconnect('https://api.test', 'test-bearer', signal, 7))
      .resolves.toEqual({ status: null, error: 'conflict' })
    expect(fetch).toHaveBeenCalledOnce()
  })

  it('disconnects a /3 account with profile /3 and X-Atum-Google-Profile header even when readOnlyConnectEnabled is false', async () => {
    const answers = [
      { profile: 'atum.google-connection/3', readOnlyConnectEnabled: false, revision: 8, state: 'ready', scopes: ['openid', 'https://www.googleapis.com/auth/userinfo.email', 'https://www.googleapis.com/auth/drive.readonly'] },
      { profile: 'atum.google-connection/3', state: 'revoking', operationId: 'op', revision: 9 },
      { profile: 'atum.google-connection/3', readOnlyConnectEnabled: false, revision: 10, state: 'disconnected', scopes: [] }
    ]
    const fetch = vi.fn<typeof globalThis.fetch>(async () => new Response(JSON.stringify(answers.shift()), {
      headers: { 'content-type': 'application/json' }
    }))

    vi.stubGlobal('fetch', fetch)
    const result = await requestMatrixGoogleAccountDisconnect('https://api.test', 'test-bearer', AbortSignal.timeout(1000))

    expect(result.status).toMatchObject({
      accountState: 'disconnected',
      accountProfile: 'atum.google-connection/3',
      accountReadOnlyConnectEnabled: false,
      accountRevision: 10
    })
    expect(new Headers(fetch.mock.calls[1][1]?.headers).get('X-Atum-Google-Profile')).toBe('atum.google-connection/3')
    expect(JSON.parse(fetch.mock.calls[1][1]?.body as string)).toMatchObject({
      profile: 'atum.google-connection/3',
      expectedRevision: 8
    })
  })
  it('disconnects the hosted account at the revision it read, then returns the fresh projection', async () => {
    const answers = [
      { profile: 'atum.google-connection/1', revision: 4, state: 'ready', scopes: ['openid'] },
      { profile: 'atum.google-connection/1', state: 'revoking', operationId: 'op', revision: 5 },
      { profile: 'atum.google-connection/1', revision: 6, state: 'disconnected', scopes: [] }
    ]
    const fetch = vi.fn<typeof globalThis.fetch>(async () => new Response(JSON.stringify(answers.shift()), {
      headers: { 'content-type': 'application/json' }
    }))

    vi.stubGlobal('fetch', fetch)
    await expect(requestMatrixGoogleAccountDisconnect('https://api.test', 'test-bearer', AbortSignal.timeout(1000)))
      .resolves.toEqual({ status: { accountRevision: 6, accountState: 'disconnected', available: true, sources: [] } })
    expect(fetch.mock.calls.map(([url, init]) => [url, init?.method ?? 'GET'])).toEqual([
      ['https://api.test/google/status', 'GET'],
      ['https://api.test/google/disconnect', 'POST'],
      ['https://api.test/google/status', 'GET']
    ])
    const body = JSON.parse(fetch.mock.calls[1][1]?.body as string)

    expect(Object.keys(body).sort()).toEqual(['expectedRevision', 'profile', 'requestId'])
    expect(body).toMatchObject({ profile: 'atum.google-connection/1', expectedRevision: 4 })
  })
  it('returns an unconfirmed revocation as it is, and says busy when the connection changed first', async () => {
    const respond = (...bodies: Array<[number, unknown]>) => {
      const fetch = vi.fn<typeof globalThis.fetch>(async () => {
        const [status, body] = bodies.shift()!

        return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
      })

      vi.stubGlobal('fetch', fetch)

      return fetch
    }

    respond(
      [200, { profile: 'atum.google-connection/1', revision: 4, state: 'ready', scopes: [] }],
      [200, { profile: 'atum.google-connection/1', state: 'revoking', operationId: 'op', revision: 5 }],
      [200, { profile: 'atum.google-connection/1', revision: 5, state: 'attention', scopes: [] }]
    )
    await expect(requestMatrixGoogleAccountDisconnect('https://api.test', 'test-bearer', AbortSignal.timeout(1000)))
      .resolves.toEqual({ status: { accountRevision: 5, accountState: 'attention', available: true, sources: [] } })

    respond(
      [200, { profile: 'atum.google-connection/1', revision: 4, state: 'ready', scopes: [] }],
      [409, { error: 'matrix_conflict' }]
    )
    await expect(requestMatrixGoogleAccountDisconnect('https://api.test', 'test-bearer', AbortSignal.timeout(1000)))
      .resolves.toEqual({ status: null, error: 'busy' })

    const nothing = respond([200, { profile: 'atum.google-connection/1', revision: 2, state: 'disconnected', scopes: [] }])

    await expect(requestMatrixGoogleAccountDisconnect('https://api.test', 'test-bearer', AbortSignal.timeout(1000)))
      .resolves.toEqual({ status: { accountRevision: 2, accountState: 'disconnected', available: true, sources: [] } })
    expect(nothing).toHaveBeenCalledOnce()

    respond(
      [200, { profile: 'atum.google-connection/1', revision: 4, state: 'ready', scopes: [] }],
      [401, {}]
    )
    await expect(requestMatrixGoogleAccountDisconnect('https://api.test', 'test-bearer', AbortSignal.timeout(1000)))
      .rejects.toThrow('matrix_s1_authentication')
  })
  it.each([401, 503, 200])('never turns an unreadable status into disconnected (%s)', async code => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: code, headers: { 'content-type': 'application/json' } })))
    const result = requestMatrixGoogleAccountStatus('https://api.test', 'test-bearer', AbortSignal.timeout(1000))

    if (code === 401) {await expect(result).rejects.toThrow('matrix_s1_authentication')}
    else {await expect(result).resolves.toEqual({ status: null, error: 'network' })}
  })
})

describe('account Google OAuth handoff', () => {
  afterEach(() => vi.unstubAllGlobals())
  it.each(['https://accounts.google.com/o/oauth2/v2/auth?state=test', 'https://untrusted.test/oauth'])('only accepts Google authorization URLs: %s', async authorizeUrl => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () => new Response(JSON.stringify({
      profile: 'atum.google-connection/1', state: 'authorization_required', authorizeUrl
    }), { headers: { 'content-type': 'application/json' } }))

    vi.stubGlobal('fetch', fetch)
    const result = requestMatrixGoogleAccountConnect('https://api.test', 'test-bearer', AbortSignal.timeout(1000))

    if (authorizeUrl.startsWith('https://accounts.google.com/')) {
      await expect(result).resolves.toBe(authorizeUrl)
    } else {
      await expect(result).rejects.toThrow('matrix_google_unavailable')
    }

    expect(fetch.mock.calls[0][0]).toBe('https://api.test/google/connect')
    expect(JSON.parse(fetch.mock.calls[0][1]?.body as string)).toMatchObject({ returnTo: 'desktop' })
  })

  it('sends /3 connect with X-Atum-Google-Profile, expectedRevision and services, and rejects /1 echo, 409, 403 and bad URLs', async () => {
    const authorize = new URL('https://accounts.google.com/o/oauth2/v2/auth?state=v3&include_granted_scopes=false')
    const scopes = ['openid', 'https://www.googleapis.com/auth/userinfo.email',
      'https://www.googleapis.com/auth/drive.readonly', 'https://www.googleapis.com/auth/gmail.readonly']
    authorize.searchParams.set('scope', scopes.join(' '))
    const fetch = vi.fn<typeof globalThis.fetch>(async () => new Response(JSON.stringify({
      profile: 'atum.google-connection/3',
      state: 'authorization_required',
      authorizeUrl: authorize.href
    }), { headers: { 'content-type': 'application/json' } }))

    vi.stubGlobal('fetch', fetch)
    await expect(requestMatrixGoogleAccountConnectReadOnly(
      'https://api.test',
      'test-bearer',
      { expectedRevision: 6, services: ['gmail', 'drive'] },
      AbortSignal.timeout(1000)
    )).resolves.toBe(authorize.href)

    expect(new Headers(fetch.mock.calls[0][1]?.headers).get('X-Atum-Google-Profile')).toBe('atum.google-connection/3')
    expect(JSON.parse(fetch.mock.calls[0][1]?.body as string)).toMatchObject({
      profile: 'atum.google-connection/3',
      returnTo: 'desktop',
      expectedRevision: 6,
      services: ['gmail', 'drive']
    })

    // A /3 echo cannot excuse an extra service, a write scope or incremental authorization.
    for (const extra of ['calendar.readonly', 'gmail.modify', undefined]) {
      authorize.searchParams.set('scope', extra ? [...scopes, 'https://www.googleapis.com/auth/' + extra].join(' ') : scopes.join(' '))
      authorize.searchParams.set('include_granted_scopes', extra ? 'false' : 'true')
      await expect(requestMatrixGoogleAccountConnectReadOnly(
        'https://api.test', 'test-bearer', { expectedRevision: 6, services: ['drive', 'gmail'] }, AbortSignal.timeout(1000)
      )).rejects.toThrow('matrix_google_unavailable')
    }

    // Wrong echoed profile (/1) is rejected, never accepted as /3.
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({
      profile: 'atum.google-connection/1',
      state: 'authorization_required',
      authorizeUrl: 'https://accounts.google.com/o/oauth2/v2/auth?state=v1'
    }), { headers: { 'content-type': 'application/json' } })))
    await expect(requestMatrixGoogleAccountConnectReadOnly(
      'https://api.test', 'test-bearer', { expectedRevision: 6, services: ['gmail'] }, AbortSignal.timeout(1000)
    )).rejects.toThrow('matrix_google_unavailable')

    // 409 conflict and 403 disabled map to distinct closed errors.
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 409, headers: { 'content-type': 'application/json' } })))
    await expect(requestMatrixGoogleAccountConnectReadOnly(
      'https://api.test', 'test-bearer', { expectedRevision: 6, services: ['gmail'] }, AbortSignal.timeout(1000)
    )).rejects.toThrow('matrix_google_conflict')

    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 403, headers: { 'content-type': 'application/json' } })))
    await expect(requestMatrixGoogleAccountConnectReadOnly(
      'https://api.test', 'test-bearer', { expectedRevision: 6, services: ['gmail'] }, AbortSignal.timeout(1000)
    )).rejects.toThrow('matrix_google_unavailable')
  })

  it('enforces /3 negotiation, fresh revision, disconnect-before-downgrade, and zero fallback to /1 in hosted connect', async () => {
    const captured = owner()
    const legacyConnect = vi.fn(async () => 'https://accounts.google.com/o/oauth2/v2/auth?state=legacy')
    const v3Connect = vi.fn(async () => 'https://accounts.google.com/o/oauth2/v2/auth?state=v3')
    const openExternal = vi.fn(async () => {})

    // 1. Disconnected /3 + readOnlyConnectEnabled: true -> publishes fence, sends /3 with revision, opens browser.
    const v3Disconnected: MatrixGoogleConnectionResult = {
      status: {
        available: true,
        sources: [],
        accountState: 'disconnected',
        accountProfile: 'atum.google-connection/3',
        accountReadOnlyConnectEnabled: true,
        accountRevision: 3
      }
    }

    await expect(connectHostedMatrixGoogleAccount({
      currentOwner: () => captured,
      readStatus: vi.fn(async () => v3Disconnected),
      publishFence: publishMatrixGoogleFence,
      requestConnectUrl: legacyConnect,
      readOnly: { input: { services: ['gmail', 'calendar'], expectedRevision: 3 }, requestConnectUrl: v3Connect },
      openExternal
    })).resolves.toEqual(v3Disconnected)
    expect(v3Connect).toHaveBeenCalledWith({ expectedRevision: 3, services: ['gmail', 'calendar'] }, expect.any(AbortSignal))
    expect(legacyConnect).not.toHaveBeenCalled()
    expect(openExternal).toHaveBeenCalledExactlyOnceWith('https://accounts.google.com/o/oauth2/v2/auth?state=v3')

    // 2. Existing limited /3 grant (ready) -> explicit reconnect to change selection succeeds.
    v3Connect.mockClear()
    openExternal.mockClear()
    const v3LimitedReady: MatrixGoogleConnectionResult = {
      status: {
        available: true,
        sources: [],
        accountState: 'ready',
        accountProfile: 'atum.google-connection/3',
        accountReadOnlyConnectEnabled: true,
        accountRevision: 5,
        accountAccessMode: 'read_only',
        accountCapabilities: { gmail: 'granted', calendar: 'not_granted', drive: 'not_granted' }
      }
    }

    await expect(connectHostedMatrixGoogleAccount({
      currentOwner: () => captured,
      readStatus: vi.fn(async () => v3LimitedReady),
      publishFence: publishMatrixGoogleFence,
      requestConnectUrl: legacyConnect,
      readOnly: { input: { services: ['drive'], expectedRevision: 5 }, requestConnectUrl: v3Connect },
      openExternal
    })).resolves.toEqual(v3LimitedReady)
    expect(v3Connect).toHaveBeenCalledOnce()
    expect(openExternal).toHaveBeenCalledOnce()

    // 3. Existing full grant on /3 -> refuses with disconnect_required (zero browser opens, zero /1 fallback).
    v3Connect.mockClear()
    openExternal.mockClear()
    const v3FullReady: MatrixGoogleConnectionResult = {
      status: {
        available: true,
        sources: [],
        accountState: 'ready',
        accountProfile: 'atum.google-connection/3',
        accountReadOnlyConnectEnabled: true,
        accountRevision: 6,
        accountAccessMode: 'full'
      }
    }

    await expect(connectHostedMatrixGoogleAccount({
      currentOwner: () => captured,
      readStatus: vi.fn(async () => v3FullReady),
      publishFence: publishMatrixGoogleFence,
      requestConnectUrl: legacyConnect,
      readOnly: { input: { services: ['gmail'], expectedRevision: 6 }, requestConnectUrl: v3Connect },
      openExternal
    })).resolves.toEqual({ status: null, error: 'disconnect_required' })
    expect(v3Connect).not.toHaveBeenCalled()
    expect(legacyConnect).not.toHaveBeenCalled()
    expect(openExternal).not.toHaveBeenCalled()

    // 4. Stale expectedRevision -> refuses with conflict before fence/connect/browser.
    await expect(connectHostedMatrixGoogleAccount({
      currentOwner: () => captured,
      readStatus: vi.fn(async () => v3Disconnected),
      publishFence: publishMatrixGoogleFence,
      requestConnectUrl: legacyConnect,
      readOnly: { input: { services: ['gmail'], expectedRevision: 2 }, requestConnectUrl: v3Connect },
      openExternal
    })).resolves.toEqual({ status: null, error: 'conflict' })
    expect(openExternal).not.toHaveBeenCalled()

    // 5. /3 with readOnlyConnectEnabled: false -> refuses with unavailable, never falls back to /1.
    const v3Disabled: MatrixGoogleConnectionResult = {
      status: {
        available: true,
        sources: [],
        accountState: 'disconnected',
        accountProfile: 'atum.google-connection/3',
        accountReadOnlyConnectEnabled: false,
        accountRevision: 3
      }
    }

    await expect(connectHostedMatrixGoogleAccount({
      currentOwner: () => captured,
      readStatus: vi.fn(async () => v3Disabled),
      publishFence: publishMatrixGoogleFence,
      requestConnectUrl: legacyConnect,
      readOnly: { input: { services: ['gmail'] }, requestConnectUrl: v3Connect },
      openExternal
    })).resolves.toEqual({ status: null, error: 'unavailable' })

    // 6. Legacy /1 server refuses /3 read-only connect (no fallback to /1).
    const v1Disconnected: MatrixGoogleConnectionResult = {
      status: { available: true, sources: [], accountState: 'disconnected' }
    }

    await expect(connectHostedMatrixGoogleAccount({
      currentOwner: () => captured,
      readStatus: vi.fn(async () => v1Disconnected),
      publishFence: publishMatrixGoogleFence,
      requestConnectUrl: legacyConnect,
      readOnly: { input: { services: ['gmail'] }, requestConnectUrl: v3Connect },
      openExternal
    })).resolves.toEqual({ status: null, error: 'unavailable' })

    // 7. Negotiated /3 server refuses bare legacy /1 connect (no silent widening).
    await expect(connectHostedMatrixGoogleAccount({
      currentOwner: () => captured,
      readStatus: vi.fn(async () => v3Disconnected),
      publishFence: publishMatrixGoogleFence,
      requestConnectUrl: legacyConnect,
      openExternal
    })).resolves.toEqual({ status: null, error: 'unavailable' })
    expect(legacyConnect).not.toHaveBeenCalled()
    expect(openExternal).not.toHaveBeenCalled()
  })

  it('publishes io.atum.google_fence before requesting hosted OAuth or opening the browser', async () => {
    const order: string[] = []
    const command = vi.fn(async () => {
      order.push('publishFence')

      return { v: 1, since: 11 }
    })
    const captured = owner({ queue: { command } })
    const disconnected: MatrixGoogleConnectionResult = { status: { available: true, sources: [], accountState: 'disconnected' } }
    const readStatus = vi.fn(async () => {
      order.push('readStatus')

      return disconnected
    })
    const requestConnectUrl = vi.fn(async () => {
      order.push('requestConnectUrl')

      return 'https://accounts.google.com/o/oauth2/v2/auth?state=fenced'
    })
    const openExternal = vi.fn(async () => {
      order.push('openExternal')
    })

    await expect(connectHostedMatrixGoogleAccount({
      currentOwner: () => captured,
      readStatus,
      publishFence: publishMatrixGoogleFence,
      requestConnectUrl,
      openExternal
    })).resolves.toEqual(disconnected)

    expect(order).toEqual(['readStatus', 'publishFence', 'requestConnectUrl', 'openExternal'])
    expect(command).toHaveBeenCalledExactlyOnceWith({
      kind: 'publishGoogleFence',
      identity: { userId: '@person:matrix.test', deviceId: 'DEVICE' }
    }, 30_000)
    expect(openExternal).toHaveBeenCalledExactlyOnceWith('https://accounts.google.com/o/oauth2/v2/auth?state=fenced')
  })

  it('reconnects an account Google wants connected again through the same fenced OAuth flow', async () => {
    const order: string[] = []
    const captured = owner({ queue: { command: vi.fn(async () => {
      order.push('publishFence')

      return { v: 1, since: 14 }
    }) } })
    const attention: MatrixGoogleConnectionResult = { status: { available: true, sources: [], accountState: 'attention' } }
    const requestConnectUrl = vi.fn(async () => {
      order.push('requestConnectUrl')

      return 'https://accounts.google.com/o/oauth2/v2/auth?state=reconnect'
    })
    const openExternal = vi.fn(async (url: string) => {
      order.push(`openExternal:${url}`)
    })

    await expect(connectHostedMatrixGoogleAccount({
      currentOwner: () => captured,
      readStatus: vi.fn(async () => attention),
      publishFence: publishMatrixGoogleFence,
      requestConnectUrl,
      openExternal
    })).resolves.toEqual(attention)

    expect(order).toEqual(['publishFence', 'requestConnectUrl', 'openExternal:https://accounts.google.com/o/oauth2/v2/auth?state=reconnect'])
  })

  it('does not reopen legacy consent if revocation became uncertain since the disclosure', async () => {
    const captured = owner()
    const publishFence = vi.fn()
    const result = await connectHostedMatrixGoogleAccount({
      currentOwner: () => captured,
      readStatus: async () => ({ status: { available: true, sources: [], accountState: 'attention', accountReason: 'revocation_unknown' } }),
      publishFence, requestConnectUrl: vi.fn(), openExternal: vi.fn()
    })
    expect(result.status?.accountReason).toBe('revocation_unknown')
    expect(publishFence).not.toHaveBeenCalled()
  })

  it('opens nothing for an account that is already connected', async () => {
    const ready: MatrixGoogleConnectionResult = { status: { available: true, sources: [], accountState: 'ready' } }
    const publishFence = vi.fn()
    const requestConnectUrl = vi.fn()
    const openExternal = vi.fn()
    const captured = owner()

    await expect(connectHostedMatrixGoogleAccount({
      currentOwner: () => captured,
      readStatus: vi.fn(async () => ready),
      publishFence,
      requestConnectUrl,
      openExternal
    })).resolves.toEqual(ready)
    expect(publishFence).not.toHaveBeenCalled()
    expect(requestConnectUrl).not.toHaveBeenCalled()
    expect(openExternal).not.toHaveBeenCalled()
  })

  it('opens no browser and skips OAuth when hosted fence publication fails', async () => {
    const captured = owner({ queue: { command: vi.fn(async () => { throw new Error('sdk_offline') }) } })
    const readStatus = vi.fn(async (): Promise<MatrixGoogleConnectionResult> => ({
      status: { available: true, sources: [], accountState: 'disconnected' }
    }))
    const requestConnectUrl = vi.fn(async () => 'https://accounts.google.com/o/oauth2/v2/auth?state=never')
    const openExternal = vi.fn(async () => {})

    await expect(connectHostedMatrixGoogleAccount({
      currentOwner: () => captured,
      readStatus,
      publishFence: publishMatrixGoogleFence,
      requestConnectUrl,
      openExternal
    })).resolves.toEqual({ status: null, error: 'fence' })

    expect(requestConnectUrl).not.toHaveBeenCalled()
    expect(openExternal).not.toHaveBeenCalled()
  })

  it('opens no browser when the account switches during hosted fence publication or OAuth URL fetch', async () => {
    const pendingFence = deferred<unknown>()
    const capturedA = owner({ queue: { command: vi.fn(() => pendingFence.promise) } })
    let active: MatrixGoogleConnectionBoundaryOwner | null = capturedA
    const requestConnectUrl = vi.fn(async () => 'https://accounts.google.com/o/oauth2/v2/auth?state=never')
    const openExternal = vi.fn(async () => {})

    const duringFence = connectHostedMatrixGoogleAccount({
      currentOwner: () => active,
      readStatus: vi.fn(async (): Promise<MatrixGoogleConnectionResult> => ({
        status: { available: true, sources: [], accountState: 'disconnected' }
      })),
      publishFence: publishMatrixGoogleFence,
      requestConnectUrl,
      openExternal
    })

    await vi.waitFor(() => expect((capturedA.host as MatrixGoogleFenceHost).queue.command).toHaveBeenCalledOnce())
    active = { ...capturedA, accountKey: ACCOUNT_B }
    pendingFence.resolve({ v: 1, since: 12 })

    await expect(duringFence).resolves.toEqual({ status: null, error: 'cancelled' })
    expect(requestConnectUrl).not.toHaveBeenCalled()
    expect(openExternal).not.toHaveBeenCalled()

    const pendingUrl = deferred<string>()
    const capturedB = owner({ queue: { command: vi.fn(async () => ({ v: 1, since: 13 })) } })
    active = capturedB
    const requestUrlSlow = vi.fn(() => pendingUrl.promise)

    const duringUrl = connectHostedMatrixGoogleAccount({
      currentOwner: () => active,
      readStatus: vi.fn(async (): Promise<MatrixGoogleConnectionResult> => ({
        status: { available: true, sources: [], accountState: 'disconnected' }
      })),
      publishFence: publishMatrixGoogleFence,
      requestConnectUrl: requestUrlSlow,
      openExternal
    })

    await vi.waitFor(() => expect(requestUrlSlow).toHaveBeenCalledOnce())
    active = { ...capturedB, generation: 2 }
    pendingUrl.resolve('https://accounts.google.com/o/oauth2/v2/auth?state=stale')

    await expect(duringUrl).resolves.toEqual({ status: null, error: 'cancelled' })
    expect(openExternal).not.toHaveBeenCalled()
  })

  it('drops the previous account projection when the owner changes during browser launch', async () => {
    let active = owner()
    await expect(connectHostedMatrixGoogleAccount({
      currentOwner: () => active,
      readStatus: async () => ({ status: { available: true, sources: [], accountState: 'attention', accountEmail: 'help@example.test' } }),
      publishFence: publishMatrixGoogleFence,
      requestConnectUrl: async () => 'https://accounts.google.com/o/oauth2/v2/auth?state=fixture',
      openExternal: async () => { active = owner() }
    })).resolves.toEqual({ status: null, error: 'cancelled' })
  })

  it('fails closed without touching the network or browser when no owner is active', async () => {
    const readStatus = vi.fn()
    const publishFence = vi.fn()
    const requestConnectUrl = vi.fn()
    const openExternal = vi.fn()

    await expect(connectHostedMatrixGoogleAccount({
      currentOwner: () => null,
      readStatus,
      publishFence,
      requestConnectUrl,
      openExternal
    })).resolves.toEqual({ status: null, error: 'cancelled' })

    expect(readStatus).not.toHaveBeenCalled()
    expect(publishFence).not.toHaveBeenCalled()
    expect(requestConnectUrl).not.toHaveBeenCalled()
    expect(openExternal).not.toHaveBeenCalled()
  })
})

describe('Google write proposal transport', () => {
  afterEach(() => vi.unstubAllGlobals())

  const BASE = 'https://api.test'
  const PATH = `${BASE}/api/connections/google/proposals`
  const digest = 'c'.repeat(64)
  const approve: MatrixGoogleWriteActionInput = { proposalId: GOOGLE_WRITE_IDS.first, digest, action: 'approve' }

  const answering = (status: number, body: unknown, type = 'application/json') => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () =>
      new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers: { 'content-type': type } }))

    vi.stubGlobal('fetch', fetch)

    return fetch
  }

  const sent = (fetch: ReturnType<typeof answering>, call = 0) => {
    const [url, init] = fetch.mock.calls[call]!

    return { url: String(url), init, headers: new Headers(init?.headers) }
  }

  it('lists the pending proposals with the owner bearer and the host bridge contract, dropping malformed entries', async () => {
    const good = await googleWriteEntry()
    const fetch = answering(200, { proposals: [good, { ...good, proposalId: GOOGLE_WRITE_IDS.second, status: 'confirmed' }] })

    await expect(requestMatrixGoogleWriteProposals(BASE, 'owner-bearer', AbortSignal.timeout(1000))).resolves.toEqual({
      state: 'ok',
      proposals: [{ proposalId: good.proposalId, agent: good.agent, room: good.room, digest: good.digest, draft: googleWriteEmail() }],
      work: []
    })

    const request = sent(fetch)

    expect(request.url).toBe(PATH)
    expect(request.init?.method ?? 'GET').toBe('GET')
    expect(request.init?.redirect).toBe('error')
    expect(request.init?.credentials).toBe('omit')
    expect(request.headers.get('authorization')).toBe('Bearer owner-bearer')
    expect(request.headers.get('x-atum-host-bridge-contract')).toBe('atum.s2.host-bridge/1.0.0')
  })

  it.each(['delivered', 'approve', 'decline'] as const)('posts %s with exactly the rendered digest to its own path', async action => {
    const status = { delivered: 'delivered', approve: 'confirmed', decline: 'declined' }[action]
    const fetch = answering(200, { proposalId: approve.proposalId, digest, status })

    await expect(requestMatrixGoogleWriteAction(BASE, 'owner-bearer', { ...approve, action }, AbortSignal.timeout(1000)))
      .resolves.toEqual({ state: 'ok', status })

    const request = sent(fetch)

    expect(request.url).toBe(`${PATH}/${approve.proposalId}/${action}`)
    expect(request.init?.method).toBe('POST')
    expect(request.headers.get('authorization')).toBe('Bearer owner-bearer')
    expect(request.headers.get('x-atum-host-bridge-contract')).toBe('atum.s2.host-bridge/1.0.0')
    expect(JSON.parse(request.init?.body as string)).toEqual({ digest })
  })

  it.each([
    [400, { state: 'refused' }, 'refused'],
    [403, { state: 'refused' }, 'refused'],
    [409, { state: 'refused' }, 'refused'],
    [503, { state: 'unavailable' }, 'unavailable'],
    [500, 'oops', 'unavailable'],
    [200, { proposalId: GOOGLE_WRITE_IDS.second, digest, status: 'confirmed' }, 'unavailable'],
    [200, { proposalId: GOOGLE_WRITE_IDS.first, digest: 'd'.repeat(64), status: 'confirmed' }, 'unavailable'],
    [200, { proposalId: GOOGLE_WRITE_IDS.first, digest, status: 'declined' }, 'unavailable'],
    [200, { proposalId: GOOGLE_WRITE_IDS.first, digest, status: 'sent' }, 'unavailable'],
    [200, { proposalId: GOOGLE_WRITE_IDS.first, digest, status: 'confirmed', receipt: 'r' }, 'unavailable'],
    [200, '{"status":', 'unavailable']
  ] as const)('maps an approval answered %s %j to %s, never to confirmed', async (status, body, expected) => {
    answering(status, body)

    await expect(requestMatrixGoogleWriteAction(BASE, 'owner-bearer', approve, AbortSignal.timeout(1000)))
      .resolves.toEqual({ state: expected })
  })

  it('maps a list refusal and an unreadable list to their states', async () => {
    answering(409, { state: 'refused' })
    await expect(requestMatrixGoogleWriteProposals(BASE, 'owner-bearer', AbortSignal.timeout(1000))).resolves.toEqual({ state: 'refused' })
    answering(503, { state: 'unavailable' })
    await expect(requestMatrixGoogleWriteProposals(BASE, 'owner-bearer', AbortSignal.timeout(1000))).resolves.toEqual({ state: 'unavailable' })
    answering(200, { proposals: 'none' })
    await expect(requestMatrixGoogleWriteProposals(BASE, 'owner-bearer', AbortSignal.timeout(1000))).resolves.toEqual({ state: 'unavailable' })
    answering(200, '<html></html>', 'text/html')
    await expect(requestMatrixGoogleWriteProposals(BASE, 'owner-bearer', AbortSignal.timeout(1000))).resolves.toEqual({ state: 'unavailable' })
  })

  it('asks the account to refresh its bearer on 401 and never talks to a plain-http domain', async () => {
    answering(401, { state: 'refused' })
    await expect(requestMatrixGoogleWriteAction(BASE, 'owner-bearer', approve, AbortSignal.timeout(1000)))
      .rejects.toThrow('matrix_s1_authentication')

    const fetch = answering(200, { proposals: [] })
    await expect(requestMatrixGoogleWriteProposals('http://api.test', 'owner-bearer', AbortSignal.timeout(1000))).rejects.toThrow()
    expect(fetch).not.toHaveBeenCalled()
  })

  function ownerAccount(answers: Response[]) {
    const fetch = vi.fn<typeof globalThis.fetch>()

    for (const answer of answers) {
      fetch.mockResolvedValueOnce(answer)
    }

    vi.stubGlobal('fetch', fetch)
    const scope = { accountKey: ACCOUNT_A, generation: 1 }

    const account = {
      appScope: () => scope,
      // MatrixAccount.s1Request's contract: the native bearer, the domain base, one refresh after a 401.
      async s1Request<T>(send: (token: string, resource: string, signal: AbortSignal) => Promise<T>, signal: AbortSignal): Promise<T> {
        try {
          return await send('owner-bearer-1', BASE, signal)
        } catch (error) {
          if ((error as Error).message !== 'matrix_s1_authentication') { throw error }

          return send('owner-bearer-2', BASE, signal)
        }
      }
    }

    return { fetch, account }
  }

  const reply = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

  it('goes through the owner seam: one refresh after a 401, then refused if Shell still refuses the owner', async () => {
    const refreshed = ownerAccount([reply(401, { state: 'refused' }), reply(200, { proposalId: approve.proposalId, digest, status: 'confirmed' })])

    await expect(matrixGoogleWriteProposals(refreshed.account).act(approve)).resolves.toEqual({ state: 'ok', status: 'confirmed' })
    expect(refreshed.fetch.mock.calls.map(([, init]) => new Headers(init?.headers).get('authorization')))
      .toEqual(['Bearer owner-bearer-1', 'Bearer owner-bearer-2'])

    const refused = ownerAccount([reply(401, { state: 'refused' }), reply(401, { state: 'refused' })])

    await expect(matrixGoogleWriteProposals(refused.account).list()).resolves.toEqual({ state: 'refused' })
  })

  it('answers unavailable when the request fails or the account changed while it ran', async () => {
    let scope = { accountKey: ACCOUNT_A, generation: 1 }
    const failing = { appScope: () => scope, s1Request: async () => { throw new Error('matrix_s1_cancelled') } }

    await expect(matrixGoogleWriteProposals(failing).act(approve)).resolves.toEqual({ state: 'unavailable' })

    const switching = {
      appScope: () => scope,
      async s1Request<T>(): Promise<T> {
        scope = { accountKey: ACCOUNT_B, generation: 1 }

        return { state: 'ok', status: 'confirmed' } as T
      }
    }

    await expect(matrixGoogleWriteProposals(switching).act(approve)).resolves.toEqual({ state: 'unavailable' })
  })

  it('keeps Work entries apart from agent cards, so a Work request never lands in an agent chat', async () => {
    const agent = await googleWriteEntry()
    const work = await googleWorkEntry(GOOGLE_WORK_DRAFTS.mailbox)

    answering(200, { proposals: [agent, work] })

    await expect(requestMatrixGoogleWriteProposals(BASE, 'owner-bearer', AbortSignal.timeout(1000))).resolves.toEqual({
      state: 'ok',
      proposals: [{ proposalId: agent.proposalId, agent: agent.agent, room: agent.room, digest: agent.digest, draft: googleWriteEmail() }],
      work: [{ proposalId: work.proposalId, digest: work.digest, draft: GOOGLE_WORK_DRAFTS.mailbox }]
    })
  })

  it('names the account the list was read for, and names none when the account changed while it ran', async () => {
    const work = await googleWorkEntry()
    const named = ownerAccount([reply(200, { proposals: [work] })])

    await expect(matrixGoogleWriteProposals(named.account, () => GOOGLE_WORK_OWNER).list()).resolves.toMatchObject({
      state: 'ok',
      owner: GOOGLE_WORK_OWNER,
      work: [{ proposalId: work.proposalId }]
    })

    let user: string | undefined = GOOGLE_WORK_OWNER
    const switching = ownerAccount([reply(200, { proposals: [work] })])

    const read = matrixGoogleWriteProposals(switching.account, () => {
      const now = user
      user = '@someone:example.org'

      return now
    }).list()

    const answer = await read

    expect(answer).not.toHaveProperty('owner')
  })

  it('checks the window before reading its input, and passes on only the list or one closed action', async () => {
    const bridge = {
      list: vi.fn(async () => ({ state: 'ok' as const, proposals: [] })),
      act: vi.fn(async () => ({ state: 'ok' as const, status: 'declined' as const }))
    }

    const denied = createMatrixGoogleWriteIpcHandler({
      assertSender: () => { throw new Error('matrix_ipc_denied') },
      proposals: () => bridge
    })

    const input = new Proxy({}, { get: () => { throw new Error('input was read') }, ownKeys: () => { throw new Error('input was read') } })

    await expect(denied({ sender: 'foreign' }, input)).rejects.toThrow('matrix_ipc_denied')

    const handler = createMatrixGoogleWriteIpcHandler({ assertSender: () => {}, proposals: () => bridge })
    const decline = { ...approve, action: 'decline' }

    await expect(handler({}, { kind: 'action', input: { ...decline, draft: { to: ['info@example.org'] } } })).resolves.toEqual({ state: 'unavailable' })
    await expect(handler({}, { kind: 'action', input: { ...decline, action: 'send' } })).resolves.toEqual({ state: 'unavailable' })
    await expect(handler({}, { kind: 'list', room: '!personal:example.org' })).resolves.toEqual({ state: 'unavailable' })
    expect(bridge.act).not.toHaveBeenCalled()
    expect(bridge.list).not.toHaveBeenCalled()
    await expect(handler({}, { kind: 'action', input: decline })).resolves.toEqual({ state: 'ok', status: 'declined' })
    expect(bridge.act).toHaveBeenCalledWith(decline)
    await expect(handler({}, { kind: 'list' })).resolves.toEqual({ state: 'ok', proposals: [] })

    const signedOut = createMatrixGoogleWriteIpcHandler({ assertSender: () => {}, proposals: () => undefined })

    await expect(signedOut({}, { kind: 'list' })).resolves.toEqual({ state: 'unavailable' })
  })

  it('honors additive P0-GG1 execution outcomes on approve and never reports failed or unknown executions as confirmed', async () => {
    answering(200, { proposalId: approve.proposalId, digest, status: 'confirmed', execution: { outcome: 'succeeded', receipt: { id: 'm1' } } })
    await expect(requestMatrixGoogleWriteAction(BASE, 'owner-bearer', approve, AbortSignal.timeout(1000)))
      .resolves.toEqual({ state: 'ok', status: 'confirmed' })

    answering(200, { proposalId: approve.proposalId, digest, status: 'confirmed', execution: { outcome: 'failed', error: 'reconnect' } })
    await expect(requestMatrixGoogleWriteAction(BASE, 'owner-bearer', approve, AbortSignal.timeout(1000)))
      .resolves.toEqual({ state: 'refused' })

    answering(200, { proposalId: approve.proposalId, digest, status: 'confirmed', execution: { outcome: 'outcome_unknown' } })
    await expect(requestMatrixGoogleWriteAction(BASE, 'owner-bearer', approve, AbortSignal.timeout(1000)))
      .resolves.toEqual({ state: 'unavailable' })

    answering(200, { proposalId: approve.proposalId, digest, status: 'confirmed', execution: { outcome: 'succeeded', extra: true } })
    await expect(requestMatrixGoogleWriteAction(BASE, 'owner-bearer', approve, AbortSignal.timeout(1000)))
      .resolves.toEqual({ state: 'unavailable' })

    answering(200, { proposalId: approve.proposalId, digest, status: 'confirmed', execution: { outcome: 'bogus' } })
    await expect(requestMatrixGoogleWriteAction(BASE, 'owner-bearer', approve, AbortSignal.timeout(1000)))
      .resolves.toEqual({ state: 'unavailable' })
  })
})
