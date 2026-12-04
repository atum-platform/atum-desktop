import { afterEach, expect, it, vi } from 'vitest'

import { readWorkProviders, workOwnerSocketUrl } from './provider-config'

afterEach(() => vi.unstubAllGlobals())

it('allows eight seconds for the owner ticket and forwards cancellation', async () => {
  const timeout = vi.spyOn(AbortSignal, 'timeout')
  const controller = new AbortController()
  const owner = { fetch: vi.fn(async (_url: string, _init: RequestInit) => Response.json({ ticket: 'fixture' })) }

  try {
    const url = await workOwnerSocketUrl('http://127.0.0.1:8137', owner, controller.signal)
    expect(timeout).toHaveBeenCalledExactlyOnceWith(8_000)
    expect(owner.fetch).toHaveBeenCalledExactlyOnceWith('http://127.0.0.1:8137/api/auth/websocket-ticket/rpc',
      { method: 'POST', credentials: 'include', redirect: 'error', signal: expect.any(AbortSignal) })
    expect(url?.href).toBe('ws://127.0.0.1:8137/ws?orchestrationProtocol=2&wsTicket=fixture')
    controller.abort()
    expect(owner.fetch.mock.calls[0][1].signal?.aborted).toBe(true)
  } finally {
    timeout.mockRestore()
  }
})

it('asks Work to re-probe its native providers on the periodic refresh', async () => {
  const providers = [{ driver: 'antigravity', auth: { status: 'authenticated', type: 'oauth-personal' } }]
  const send = vi.fn()

  class Socket extends EventTarget {
    constructor() {
      super()
      queueMicrotask(() => this.dispatchEvent(new Event('open')))
    }

    send(raw: string) {
      send(JSON.parse(raw))
      this.dispatchEvent(new MessageEvent('message', { data: JSON.stringify({
        _tag: 'Exit', requestId: '1', exit: { _tag: 'Success', value: { providers } }
      }) }))
    }

    close() {}
  }

  vi.stubGlobal('WebSocket', Socket)
  const owner = { fetch: vi.fn(async () => Response.json({ ticket: 'fixture' })) }

  expect(await readWorkProviders('http://127.0.0.1:8137', owner, true)).toEqual(providers)
  expect(send).toHaveBeenCalledExactlyOnceWith({
    _tag: 'Request', id: '1', tag: 'server.refreshProviders', payload: { workspaceSnapshotsOnDemand: true }, headers: []
  })
})
