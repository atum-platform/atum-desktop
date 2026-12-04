import { afterEach, expect, it, vi } from 'vitest'

import { ATUM_WORK_MODEL, ATUM_WORK_PROVIDER } from '../sidecar/process'

import { watchWorkModelDefault } from './model-default'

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
  refuseTicket?: boolean; dropSocket?: boolean; stallRefresh?: boolean; refuseDefault?: boolean; providers?: unknown[]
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
  if (options.refuseTicket) {owner.fetch.mockResolvedValueOnce(new Response(null, { status: 503 }))}
  const monitor = watchWorkModelDefault('http://127.0.0.1:8137', owner, controller.signal, () => true, statuses)

  return {
    ...monitor, writes, statuses, messages, ticket: owner.fetch,
    chunk: async (update: object) => {
      await subscribed
      active.receive({ _tag: 'Chunk', requestId: '1', values: [update] })
    },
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

it.each([{ refuseTicket: true }, { dropSocket: true }])('recovers the refresh and the watch after startup fails (%j)', async fault => {
  const providers = [provider('codex', 'chatgpt', 'ChatGPT Plus', codex.model)]
  const work = connect({ ...fault, providers })

  try {
    expect(await work.refresh).toEqual(providers)
    expect(work.ticket).toHaveBeenCalledTimes(2)
    await work.chunk({ type: 'snapshot', config: { settings: { defaultModelSelection: atum }, providers } })
    expect(work.statuses).toHaveBeenCalledWith(providers)
    expect(work.writes).toHaveBeenCalledWith({ defaultModelSelection: codex })
  } finally {work.close()}
})

it('cancels a failed initial connection before retry when its Work account closes', async () => {
  const work = connect({ refuseTicket: true })

  await work.ready
  work.close()
  expect(await work.refresh).toBeUndefined()
  expect(work.ticket).toHaveBeenCalledOnce()
  expect(work.messages).toHaveLength(0)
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
