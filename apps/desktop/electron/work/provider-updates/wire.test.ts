import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { createWorkLoopbackFetch } from '../surface/provider-config'

import { createProviderUpdateWire } from './wire'

const ORIGIN = 'http://127.0.0.1:4100'
const BOOTSTRAP = 'boot-token'
const OWNER_TICKET = 'owner-ticket'
/** What Work's bootstrap bearer may call; everything else answers EnvironmentAuthorizationError. */
const BOOTSTRAP_ALLOWED = new Set(['server.refreshProviders', 'server.getConfig'])
const PROVIDERS = [{ instanceId: 'codex', driver: 'codex', enabled: true, installed: true }]

interface Sent { auth: 'bootstrap' | 'owner' | 'none'; tag: string }

/** A fake Work socket server: bootstrap bearer for reads, owner ticket for everything. */
class FakeWorkSocket {
  static sockets: FakeWorkSocket[] = []
  static sent: Sent[] = []
  static hold = new Set<string>()
  readonly auth: Sent['auth']
  closed = false
  private listeners = new Map<string, Array<(event: { data?: unknown }) => void>>()

  constructor(url: URL, init?: { headers?: Record<string, string> }) {
    this.auth = init?.headers?.authorization === `Bearer ${BOOTSTRAP}`
      ? 'bootstrap'
      : url.searchParams.get('wsTicket') === OWNER_TICKET ? 'owner' : 'none'
    FakeWorkSocket.sockets.push(this)
    setTimeout(() => this.emit('open', {}), 0)
  }

  addEventListener(type: string, listener: (event: { data?: unknown }) => void) {
    this.listeners.set(type, [...this.listeners.get(type) ?? [], listener])
  }

  send(data: string) {
    const frame = JSON.parse(data) as { _tag: string; tag?: string }

    if (frame._tag !== 'Request' || !frame.tag) {return}
    FakeWorkSocket.sent.push({ auth: this.auth, tag: frame.tag })

    if (FakeWorkSocket.hold.has(frame.tag)) {return}
    const allowed = this.auth === 'owner' || (this.auth === 'bootstrap' && BOOTSTRAP_ALLOWED.has(frame.tag))
    const reply = !allowed
      ? { _tag: 'Exit', requestId: '1', exit: { _tag: 'Failure', cause: { _tag: 'Fail', error: { _tag: 'EnvironmentAuthorizationError' } } } }
      : frame.tag === 'orchestration.subscribeShell'
        ? { _tag: 'Chunk', requestId: '1', values: [{ kind: 'snapshot', snapshot: { threads: [
          { providerInstanceId: 'claudeAgent', activeRunId: 'run-1', status: 'running' },
          { providerInstanceId: 'codex', activeRunId: null, status: 'idle' }
        ] } }] }
        : { _tag: 'Exit', requestId: '1', exit: { _tag: 'Success', value: { providers: PROVIDERS } } }

    setTimeout(() => this.emit('message', { data: JSON.stringify(reply) }), 0)
  }

  close() {
    if (this.closed) {return}
    this.closed = true
    setTimeout(() => this.emit('close', {}), 0)
  }

  private emit(type: string, event: { data?: unknown }) {
    for (const listener of this.listeners.get(type) ?? []) {listener(event)}
  }
}

/** The owner partition's fetch: no owner cookie until the owner view pairs once. */
function ownerPartition() {
  const state = { paired: false, pairings: 0, ticketRequests: 0 }
  const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url

    if (url === `${ORIGIN}/api/auth/websocket-ticket/rpc` && init?.method === 'POST') {
      state.ticketRequests++

      return state.paired
        ? new Response(JSON.stringify({ ticket: OWNER_TICKET }), { status: 200 })
        : new Response('{}', { status: 401 })
    }

    return new Response('{}', { status: 404 })
  }) as unknown as typeof fetch

  return { state, fetch }
}

function coldHeadlessWire(onPair?: () => void) {
  const partition = ownerPartition()
  const ownerSession = createWorkLoopbackFetch(ORIGIN, partition.fetch, undefined, undefined, async () => {
    onPair?.()
    partition.state.pairings++
    partition.state.paired = true
  })
  const wire = createProviderUpdateWire(ORIGIN, { fetch: partition.fetch, bootstrapToken: () => BOOTSTRAP }, { fetch: ownerSession })

  return { wire, partition }
}

beforeEach(() => {
  FakeWorkSocket.sockets = []
  FakeWorkSocket.sent = []
  FakeWorkSocket.hold = new Set()
  vi.stubGlobal('WebSocket', FakeWorkSocket)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('provider update wire', () => {
  it('cold headless startup with no owner cookie: pairs the owner once, then subscribeShell and updateProvider succeed', async () => {
    const { wire, partition } = coldHeadlessWire()
    const signal = new AbortController().signal

    // The read stays on the restricted bootstrap token; no pairing needed.
    await expect(wire.check(signal)).resolves.toEqual(PROVIDERS)
    expect(partition.state.pairings).toBe(0)

    const active = await wire.activeInstances(signal)

    expect([...active ?? []]).toEqual(['claudeAgent'])
    expect(partition.state.pairings).toBe(1)

    await expect(wire.update({ provider: 'codex', instanceId: 'codex' }, signal)).resolves.toEqual({ ok: true, providers: PROVIDERS })
    expect(partition.state.pairings).toBe(1)

    // The bootstrap bearer was offered only for the read; owner-scoped RPCs went over the owner ticket.
    expect(FakeWorkSocket.sent).toEqual([
      { auth: 'bootstrap', tag: 'server.refreshProviders' },
      { auth: 'owner', tag: 'orchestration.subscribeShell' },
      { auth: 'owner', tag: 'server.updateProvider' }
    ])
  })

  it('never pairs, retries or opens a socket after teardown', async () => {
    const controller = new AbortController()
    const { wire, partition } = coldHeadlessWire()

    // The coordinator stops while the ticket request is answered 401.
    vi.mocked(partition.fetch).mockImplementationOnce(async () => {
      controller.abort()

      return new Response('{}', { status: 401 })
    })

    await expect(wire.activeInstances(controller.signal)).resolves.toBeUndefined()
    await expect(wire.update({ provider: 'codex', instanceId: 'codex' }, controller.signal)).resolves.toEqual({ ok: false })
    expect(partition.state.pairings).toBe(0)
    expect(FakeWorkSocket.sockets).toHaveLength(0)
  })

  it('check honours the abort: closes the refresh socket at once and skips the cookie fallback', async () => {
    const controller = new AbortController()
    const { wire, partition } = coldHeadlessWire()

    FakeWorkSocket.hold.add('server.refreshProviders')
    const reading = wire.check(controller.signal)

    await vi.waitFor(() => expect(FakeWorkSocket.sent).toHaveLength(1))
    controller.abort()

    await expect(reading).resolves.toBeUndefined()
    expect(FakeWorkSocket.sockets).toHaveLength(1)
    expect(FakeWorkSocket.sockets[0].closed).toBe(true)
    expect(partition.state.ticketRequests).toBe(0)

    // An already-stopped coordinator reads nothing at all.
    await expect(wire.check(controller.signal)).resolves.toBeUndefined()
    expect(FakeWorkSocket.sockets).toHaveLength(1)
  })

  it('reports T3’s own update failure as a failure, without retrying it elsewhere', async () => {
    const { wire, partition } = coldHeadlessWire()

    partition.state.paired = true
    vi.spyOn(FakeWorkSocket.prototype, 'send').mockImplementation(function (this: FakeWorkSocket, data: string) {
      const frame = JSON.parse(data) as { tag?: string }

      FakeWorkSocket.sent.push({ auth: this.auth, tag: frame.tag ?? '' })
      setTimeout(() => (this as unknown as { emit(type: string, event: { data: string }): void }).emit('message', {
        data: JSON.stringify({ _tag: 'Exit', requestId: '1', exit: { _tag: 'Failure', cause: { error: { _tag: 'ServerProviderUpdateError' } } } })
      }), 0)
    })

    await expect(wire.update({ provider: 'codex', instanceId: 'codex' }, new AbortController().signal)).resolves.toEqual({ ok: false })
    expect(FakeWorkSocket.sent).toEqual([{ auth: 'owner', tag: 'server.updateProvider' }])
  })
})
