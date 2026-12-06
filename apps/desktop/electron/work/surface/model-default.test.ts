import { afterEach, expect, it, vi } from 'vitest'

import { ATUM_WORK_MODEL, ATUM_WORK_PROVIDER } from '../sidecar/process'

import { watchWorkModelDefault } from './model-default'

vi.mock('node:timers/promises', () => ({
  // Run the imported promise timer on Vitest's clock and keep cancellation tied to the real signal.
  setTimeout: (ms: number, _value: undefined, { signal }: { signal: AbortSignal }) => new Promise<void>((resolve, reject) => {
    if (signal.aborted) {return reject(signal.reason)}

    const cancel = () => {
      clearTimeout(timer)
      reject(signal.reason)
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', cancel)
      resolve()
    }, ms)
    signal.addEventListener('abort', cancel, { once: true })
  })
}))

const atum = { instanceId: ATUM_WORK_PROVIDER, model: ATUM_WORK_MODEL }
const claude = { instanceId: 'claudeAgent', model: 'claude-sonnet-5-5' }
const codex = { instanceId: 'codex', model: 'gpt-6.2-sol' }

function provider(instanceId: string, type: string, label: string, ...models: string[]) {
  return {
    instanceId, driver: instanceId, enabled: true, installed: true, status: 'ready',
    auth: { status: 'authenticated', type, label },
    models: models.map(slug => ({ slug, name: slug, isCustom: false }))
  }
}

function connect(options: {
  refuseTickets?: number; dropSocket?: boolean; stallRefresh?: boolean; refuseDefault?: boolean; providers?: unknown[]
} = {}) {
  const writes = vi.fn()
  const statuses = vi.fn()
  const messages: { socket: number; id?: string; tag?: string; payload?: object }[] = []
  let markSubscribed!: () => void
  const subscribed = new Promise<void>(resolve => {markSubscribed = resolve})
  let active: FixtureSocket
  let sockets = 0

  class FixtureSocket extends EventTarget {
    private readonly number = ++sockets

    constructor() {
      super()
      active = this
      queueMicrotask(() => this.dispatchEvent(new Event('open')))
    }

    send(raw: string) {
      const { id, tag, payload } = JSON.parse(raw)

      messages.push({ socket: this.number, id, tag, payload })
      if (tag === 'subscribeServerConfig') {markSubscribed()}
      if (tag === 'server.refreshProviders') {
        queueMicrotask(() => {
          if (options.dropSocket && this.number === 1) {return this.close()}
          if (options.stallRefresh && this.number === 1) {return}
          this.receive({ _tag: 'Exit', requestId: id, exit: { _tag: 'Success', value: { providers: options.providers ?? [] } } })
        })
      }

      if (tag !== 'server.updateSettings') {return}
      writes(payload.patch)
      queueMicrotask(() => this.receive({
        _tag: 'Exit', requestId: id, exit: options.refuseDefault ? { _tag: 'Failure' } : { _tag: 'Success', value: payload.patch }
      }))
    }

    receive(frame: object) {
      this.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(frame) }))
    }

    close() {
      this.dispatchEvent(new Event('close'))
    }
  }

  vi.stubGlobal('WebSocket', FixtureSocket)
  const controller = new AbortController()
  const owner = { fetch: vi.fn(async () => Response.json({ ticket: 'fixture' })) }
  for (let i = 0; i < (options.refuseTickets ?? 0); i++) {
    owner.fetch.mockResolvedValueOnce(new Response(null, { status: 503 }))
  }
  const monitor = watchWorkModelDefault('http://127.0.0.1:8137', owner, controller.signal, () => true, statuses)

  return {
    ...monitor, writes, statuses, messages, ticket: owner.fetch,
    chunk: async (update: object) => {
      await subscribed
      active.receive({ _tag: 'Chunk', requestId: '1', values: [update] })
    },
    disconnect: () => active.close(),
    close: () => controller.abort()
  }
}

afterEach(() => vi.unstubAllGlobals())

it('refreshes and watches the catalog on one authenticated connection', async () => {
  const providers = [provider('codex', 'chatgpt', 'ChatGPT Plus', codex.model)]
  const work = connect({ providers })

  try {
    expect(await work.refresh).toEqual(providers)
    expect(work.ticket).toHaveBeenCalledOnce()
    expect(work.messages).toEqual([
      { socket: 1, id: '1', tag: 'subscribeServerConfig', payload: { workspaceSnapshotsOnDemand: true, providerCatalogsOnDemand: true } },
      { socket: 1, id: '2', tag: 'server.refreshProviders', payload: { workspaceSnapshotsOnDemand: true } }
    ])
  } finally {work.close()}
})

it.each([
  { refuseTickets: 2, delay: 1_000, attempts: 3 },
  { dropSocket: true, delay: 250, attempts: 2 }
])('recovers the refresh and the watch after startup fails (%j)', async ({ delay, attempts, ...fault }) => {
  vi.useFakeTimers()
  const providers = [provider('codex', 'chatgpt', 'ChatGPT Plus', codex.model)]
  const work = connect({ ...fault, providers })

  try {
    await work.ready
    await vi.advanceTimersByTimeAsync(delay - 1)
    expect(work.ticket).toHaveBeenCalledTimes(attempts - 1)
    await vi.advanceTimersByTimeAsync(1)
    expect(await work.refresh).toEqual(providers)
    expect(work.ticket).toHaveBeenCalledTimes(attempts)
    await work.chunk({ type: 'snapshot', config: { settings: { defaultModelSelection: atum }, providers } })
    expect(work.statuses).toHaveBeenCalledWith(providers)
    expect(work.writes).toHaveBeenCalledWith({ defaultModelSelection: codex })
  } finally {
    work.close()
    vi.useRealTimers()
  }
})

it('cancels a failed initial connection before retry when its Work account closes', async () => {
  vi.useFakeTimers()
  const work = connect({ refuseTickets: 1 })

  try {
    await work.ready
    work.close()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(await work.refresh).toBeUndefined()
    expect(work.ticket).toHaveBeenCalledOnce()
    expect(work.messages).toHaveLength(0)
    expect(vi.getTimerCount()).toBe(0)
  } finally {
    work.close()
    vi.useRealTimers()
  }
})

it('releases the view while the owner ticket is still pending', async () => {
  vi.useFakeTimers()
  const controller = new AbortController()
  const owner = {
    fetch: vi.fn((_url: string, { signal }: RequestInit) => new Promise<Response>((_, reject) => {
      signal?.addEventListener('abort', () => reject(signal.reason), { once: true })
    }))
  }
  const monitor = watchWorkModelDefault('http://127.0.0.1:8137', owner, controller.signal, () => true)
  const ready = vi.fn()
  void monitor.ready.then(ready)

  try {
    await vi.advanceTimersByTimeAsync(1_999)
    expect(ready).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(ready).toHaveBeenCalledOnce()
    controller.abort()
    expect(await monitor.refresh).toBeUndefined()
    expect(owner.fetch).toHaveBeenCalledOnce()
    expect(vi.getTimerCount()).toBe(0)
  } finally {
    controller.abort()
    vi.useRealTimers()
  }
})

it('settles monitor.refresh after startup budget while continuing bounded self-healing backoff until closed', async () => {
  vi.useFakeTimers()
  const providers = [provider('codex', 'chatgpt', 'ChatGPT Plus', codex.model)]
  const work = connect({ refuseTickets: 6, providers })

  try {
    await work.ready
    // Initial 4 startup retries: 250 + 750 + 1500 + 3000 = 5500 ms -> 5 attempts, refresh settles.
    await vi.advanceTimersByTimeAsync(5_500)
    expect(await work.refresh).toBeUndefined()
    expect(work.ticket).toHaveBeenCalledTimes(5)

    // Watch loop does NOT permanently die: retries at +5000 ms (6th attempt fails), then +10000 ms (7th recovers!).
    await vi.advanceTimersByTimeAsync(4_999)
    expect(work.ticket).toHaveBeenCalledTimes(5)
    await vi.advanceTimersByTimeAsync(1)
    expect(work.ticket).toHaveBeenCalledTimes(6)

    await vi.advanceTimersByTimeAsync(9_999)
    expect(work.ticket).toHaveBeenCalledTimes(6)
    await vi.advanceTimersByTimeAsync(1)
    expect(work.ticket).toHaveBeenCalledTimes(7)

    await work.chunk({ type: 'snapshot', config: { settings: { defaultModelSelection: atum }, providers } })
    expect(work.statuses).toHaveBeenCalledWith(providers)

    work.close()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(vi.getTimerCount()).toBe(0)
  } finally {
    work.close()
    vi.useRealTimers()
  }
})

it('uses direct loopback desktopBootstrapToken WS auth and falls back cleanly to cookie ticket auth on rejection', async () => {
  const providers = [provider('codex', 'chatgpt', 'ChatGPT Plus', codex.model)]
  const opened: { url: string; auth?: string }[] = []

  class AuthSocket extends EventTarget {
    constructor(url: URL, init?: { headers?: Record<string, string> }) {
      super()
      const auth = init?.headers?.authorization
      opened.push({ url: url.href, auth })
      if (auth) {
        // Simulate older Work 0.1.30 rejecting loopback bearer WS upgrade immediately.
        queueMicrotask(() => this.dispatchEvent(new Event('close')))
      } else {
        queueMicrotask(() => this.dispatchEvent(new Event('open')))
      }
    }

    send(raw: string) {
      const { id, tag } = JSON.parse(raw)
      if (tag === 'server.refreshProviders') {
        queueMicrotask(() => this.dispatchEvent(new MessageEvent('message', {
          data: JSON.stringify({ _tag: 'Exit', requestId: id, exit: { _tag: 'Success', value: { providers } } })
        })))
      }
    }

    close() {
      this.dispatchEvent(new Event('close'))
    }
  }

  vi.stubGlobal('WebSocket', AuthSocket)
  const controller = new AbortController()
  const owner = {
    fetch: vi.fn(async () => Response.json({ ticket: 'cookie-ticket' })),
    bootstrapToken: () => 'loopback-hmac-token'
  }
  vi.useFakeTimers()

  try {
    const monitor = watchWorkModelDefault('http://127.0.0.1:8137', owner, controller.signal, () => true)
    await vi.advanceTimersByTimeAsync(250)
    expect(await monitor.refresh).toEqual(providers)
    expect(opened).toEqual([
      { url: 'ws://127.0.0.1:8137/ws?orchestrationProtocol=2', auth: 'Bearer loopback-hmac-token' },
      { url: 'ws://127.0.0.1:8137/ws?orchestrationProtocol=2&wsTicket=cookie-ticket', auth: undefined }
    ])
    expect(owner.fetch).toHaveBeenCalledOnce()
  } finally {
    controller.abort()
    vi.useRealTimers()
  }
})

it('reconnects a live catalog with capped backoff and cancels backoff on sign-out', async () => {
  vi.useFakeTimers()
  const work = connect()
  const providers = [provider('codex', 'chatgpt', 'ChatGPT Plus', codex.model)]

  try {
    await work.chunk({ type: 'snapshot', config: { settings: { defaultModelSelection: atum }, providers: [] } })
    expect(await work.refresh).toEqual([])

    for (const wait of [250, 500, 1_000, 2_000, 4_000, 8_000, 16_000, 30_000, 30_000]) {
      work.ticket.mockResolvedValueOnce(new Response(null, { status: 503 }))
      const before = work.ticket.mock.calls.length
      if (wait === 250) {work.disconnect()}
      await vi.advanceTimersByTimeAsync(wait - 1)
      expect(work.ticket).toHaveBeenCalledTimes(before)
      await vi.advanceTimersByTimeAsync(1)
      expect(work.ticket).toHaveBeenCalledTimes(before + 1)
    }

    await vi.advanceTimersByTimeAsync(30_000)
    expect(work.messages.filter(message => message.tag === 'subscribeServerConfig').map(message => message.socket)).toEqual([1, 2])
    expect(work.messages.filter(message => message.tag === 'server.refreshProviders').map(message => message.socket)).toEqual([1])
    await work.chunk({ type: 'snapshot', config: { settings: { defaultModelSelection: atum }, providers: [] } })
    await work.chunk({ type: 'providerStatuses', payload: { providers } })
    expect(work.statuses).toHaveBeenLastCalledWith(providers)
    expect(work.writes).toHaveBeenCalledExactlyOnceWith({ defaultModelSelection: codex })

    const attempts = work.ticket.mock.calls.length
    work.disconnect()
    await vi.advanceTimersByTimeAsync(249)
    work.close()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(work.ticket).toHaveBeenCalledTimes(attempts)
    expect(vi.getTimerCount()).toBe(0)
  } finally {
    work.close()
    vi.useRealTimers()
  }
})

it('backs off a flapping socket, skips repeat refreshes after settling, and resets backoff after a healthy run', async () => {
  vi.useFakeTimers()
  const work = connect()

  try {
    await work.chunk({ type: 'snapshot', config: { settings: { defaultModelSelection: atum }, providers: [] } })
    expect(await work.refresh).toEqual([])

    work.disconnect()
    await vi.advanceTimersByTimeAsync(250)
    expect(work.ticket).toHaveBeenCalledTimes(2)
    await work.chunk({ type: 'snapshot', config: { settings: { defaultModelSelection: atum }, providers: [] } })
    work.disconnect()

    await vi.advanceTimersByTimeAsync(250)
    expect(work.ticket).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(250)
    expect(work.ticket).toHaveBeenCalledTimes(3)
    expect(work.messages.filter(message => message.tag === 'server.refreshProviders').map(message => message.socket)).toEqual([1])

    await work.chunk({ type: 'snapshot', config: { settings: { defaultModelSelection: atum }, providers: [] } })
    await vi.advanceTimersByTimeAsync(60_000)
    work.disconnect()
    await vi.advanceTimersByTimeAsync(249)
    expect(work.ticket).toHaveBeenCalledTimes(3)
    await vi.advanceTimersByTimeAsync(1)
    expect(work.ticket).toHaveBeenCalledTimes(4)
  } finally {
    work.close()
    vi.useRealTimers()
  }
})

it('settles monitor.refresh after a post-snapshot drop with failing reconnects while continuing live watch', async () => {
  vi.useFakeTimers()
  const work = connect({ stallRefresh: true })
  const providers = [provider('codex', 'chatgpt', 'ChatGPT Plus', codex.model)]

  try {
    await work.chunk({ type: 'snapshot', config: { settings: { defaultModelSelection: atum }, providers: [] } })
    for (let i = 0; i < 4; i++) {
      work.ticket.mockResolvedValueOnce(new Response(null, { status: 503 }))
    }
    work.disconnect()

    await vi.advanceTimersByTimeAsync(3_750)
    expect(await work.refresh).toBeUndefined()
    expect(work.ticket).toHaveBeenCalledTimes(5)

    await vi.advanceTimersByTimeAsync(4_000)
    expect(work.ticket).toHaveBeenCalledTimes(6)
    await work.chunk({ type: 'providerStatuses', payload: { providers } })
    expect(work.statuses).toHaveBeenLastCalledWith(providers)
  } finally {
    work.close()
    vi.useRealTimers()
  }
})

it('retries a refresh that never answers on the first connection', async () => {
  vi.useFakeTimers()
  const work = connect({ stallRefresh: true })

  try {
    await work.chunk({ type: 'snapshot', config: { settings: { defaultModelSelection: atum }, providers: [] } })
    await vi.advanceTimersByTimeAsync(30_250)
    expect(await work.refresh).toEqual([])
    expect(work.ticket).toHaveBeenCalledTimes(2)
  } finally {
    work.close()
    vi.useRealTimers()
  }
})

it('applies the best available model in the shared plan order and returns to Atum on sign-out', async () => {
  const work = connect()
  const chatgpt = provider('codex', 'chatgpt', 'ChatGPT Plus', codex.model)
  const sonnet = provider('claudeAgent', 'claude.ai', 'Claude Pro', 'claude-sonnet-4-6', claude.model, 'claude-opus-5-5')

  try {
    await work.chunk({ type: 'snapshot', config: { settings: { defaultModelSelection: atum }, providers: [chatgpt, sonnet] } })
    await work.ready
    expect(work.statuses).toHaveBeenLastCalledWith([chatgpt, sonnet])
    expect(work.writes.mock.calls).toEqual([[{ defaultModelSelection: claude }]])
    await work.chunk({ type: 'providerStatuses', payload: { providers: [chatgpt] } })
    expect(work.statuses).toHaveBeenLastCalledWith([chatgpt])
    expect(work.writes).toHaveBeenLastCalledWith({ defaultModelSelection: codex })
    await work.chunk({ type: 'providerStatuses', payload: { providers: [] } })
    expect(work.writes).toHaveBeenLastCalledWith({ defaultModelSelection: atum })
  } finally {
    work.close()
  }
})

it('keeps the Atum fallback until a usable subscription is observed', async () => {
  const work = connect()
  const free = provider('codex', 'chatgpt', 'ChatGPT Free', codex.model)
  const opencode = provider('opencode', 'opencode', 'OpenCode', 'opencode/deepseek-v9-flash')
  const apiKey = provider('claudeAgent', 'apiKey', 'Claude', claude.model)

  try {
    await work.chunk({ type: 'snapshot', config: { settings: { defaultModelSelection: atum }, providers: [free, opencode, apiKey] } })
    await work.ready
    expect(work.writes).not.toHaveBeenCalled()
    const go = 'opencode-go/deepseek-v4.1-flash'
    await work.chunk({ type: 'providerStatuses', payload: { providers: [provider('opencode', 'opencode', 'OpenCode', go)] } })
    expect(work.writes).toHaveBeenCalledExactlyOnceWith({ defaultModelSelection: { instanceId: 'opencode', model: go } })
  } finally {
    work.close()
  }
})

it('keeps an explicit environment default as the native catalog changes', async () => {
  const work = connect()
  const explicit = { instanceId: 'codex', model: 'gpt-6.2-astra' }

  try {
    await work.chunk({ type: 'snapshot', config: { settings: { defaultModelSelection: explicit }, providers: [] } })
    await work.ready
    await work.chunk({ type: 'providerStatuses', payload: { providers: [provider('claudeAgent', 'claude.ai', 'Claude Pro', claude.model)] } })
    expect(work.writes).not.toHaveBeenCalled()
  } finally {
    work.close()
  }
})

it('continues reporting the catalog after an optional Work default write is refused', async () => {
  const work = connect({ refuseDefault: true })
  const chatgpt = provider('codex', 'chatgpt', 'ChatGPT Plus', codex.model)
  const sonnet = provider('claudeAgent', 'claude.ai', 'Claude Pro', claude.model)

  try {
    await work.chunk({ type: 'snapshot', config: { settings: { defaultModelSelection: atum }, providers: [chatgpt] } })
    await work.ready
    await work.chunk({ type: 'providerStatuses', payload: { providers: [sonnet] } })
    expect(work.statuses).toHaveBeenLastCalledWith([sonnet])
    expect(work.writes).toHaveBeenCalledExactlyOnceWith({ defaultModelSelection: codex })
  } finally {work.close()}
})
