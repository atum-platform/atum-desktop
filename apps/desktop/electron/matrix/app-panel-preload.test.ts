import { readFileSync } from 'node:fs'
import path from 'node:path'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const ORIGIN = 'https://reports.example'
const VIEW = 'view-nonce'

const relay = vi.hoisted(() => ({
  sent: [] as Array<{ channel: string; body: any }>,
  handlers: new Map<string, (event: unknown, body: unknown) => void>()
}))

vi.mock('electron', () => ({
  ipcRenderer: {
    send: (channel: string, body: unknown) => relay.sent.push({ channel, body }),
    on: (channel: string, handler: (event: unknown, body: unknown) => void) => relay.handlers.set(channel, handler)
  }
}))

const argv = process.argv

const fixture = () =>
  JSON.parse(readFileSync(path.join(__dirname, '../../shared/__fixtures__/panel-context-v1/guest.context.json'), 'utf8'))

const CONTEXT: string = fixture().nonce

async function load(options: { framed?: boolean; origin?: string } = {}) {
  const listeners = new Map<string, (event: any) => void>()
  const posted: Array<{ body: any; target: string }> = []

  const page: Record<string, unknown> = {
    location: { origin: options.origin ?? ORIGIN },
    addEventListener: (type: string, listener: (event: any) => void) => listeners.set(type, listener),
    postMessage: (body: unknown, target: string) => posted.push({ body, target })
  }

  page.top = options.framed ? {} : page
  vi.stubGlobal('window', page)
  process.argv = [...argv, `--atum-panel-nonce=${VIEW}`]
  await import('./app-panel-preload')

  return {
    posted,
    listeners,
    say: (data: unknown, event: Record<string, unknown> = {}) =>
      listeners.get('message')?.({ source: page, origin: options.origin ?? ORIGIN, data, ...event }),
    contextReady: (nonce = CONTEXT) =>
      relay.handlers.get('atum:panel:context-ready')?.({}, { profile: 'atum.panel/1', type: 'context-ready', nonce })
  }
}

describe('app panel preload', () => {
  beforeEach(() => {
    vi.resetModules()
    vi.useFakeTimers()
    relay.sent.length = 0
    relay.handlers.clear()
  })

  afterEach(() => {
    process.argv = argv
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  it('keeps the cosmetic ready, ack and host-context exchange', async () => {
    const f = await load()
    f.listeners.get('DOMContentLoaded')!({})
    expect(f.posted).toEqual([{ body: { profile: 'atum.panel/1', type: 'ready', nonce: VIEW }, target: ORIGIN }])
    const ready = { profile: 'atum.panel/1', type: 'ready', nonce: VIEW }
    f.say(ready)
    f.say({ ...ready, type: 'ack' })
    f.say({ ...ready, extra: 1 })
    f.say({ ...ready, nonce: 'other' })
    expect(relay.sent.map(entry => entry.body)).toEqual([ready, { ...ready, type: 'ack' }])
    const host = { profile: 'atum.panel/1', type: 'host-context', nonce: VIEW, surface: 'panel' }
    relay.handlers.get('atum:panel:host')!({}, host)
    expect(f.posted.at(-1)).toEqual({ body: host, target: ORIGIN })
  })

  it('relays hello and the pinned context under the view nonce, once a generation is announced', async () => {
    const f = await load()
    f.say({ profile: 'atum.panel/1', type: 'hello' })
    expect(relay.sent.at(-1)).toEqual({
      channel: 'atum:panel:guest', body: { profile: 'atum.panel/1', type: 'hello', nonce: VIEW }
    })
    f.say(fixture())
    expect(relay.sent).toHaveLength(1)

    f.contextReady()
    expect(f.posted.at(-1)).toEqual({
      body: { profile: 'atum.panel/1', type: 'context-ready', nonce: CONTEXT }, target: ORIGIN
    })
    f.say(fixture())
    expect(relay.sent.at(-1)!.body).toEqual({ profile: 'atum.panel/1', type: 'context', nonce: VIEW, message: fixture() })
    // The view nonce never reaches the page with a context message.
    expect(JSON.stringify(f.posted)).not.toContain(VIEW)
  })

  it('ignores another window, another origin, an opaque origin, a subframe and an old generation', async () => {
    const f = await load()
    f.contextReady()
    f.say(fixture(), { source: {} })
    f.say(fixture(), { origin: 'https://evil.example' })
    f.say({ ...fixture(), nonce: '00000000-0000-4000-8000-0000000000a1' })
    f.say({ profile: 'atum.panel/1', type: 'hello', nonce: CONTEXT })
    f.say(null)
    f.say('context')
    expect(relay.sent).toEqual([])

    vi.resetModules()
    const framed = await load({ framed: true })
    expect(framed.listeners.size).toBe(0)

    vi.resetModules()
    const opaque = await load({ origin: 'null' })
    opaque.contextReady()
    opaque.say(fixture())
    expect(relay.sent).toEqual([])
  })

  it('turns a malformed or oversized update of this generation into a clear, never a pass-through', async () => {
    const f = await load()
    f.contextReady()
    f.say({ ...fixture(), secret: 'x'.repeat(10_000) })
    f.say({ ...fixture(), context: { ...fixture().context, path: '/bao-cao?token=1' } })
    const refused = { profile: 'atum.panel/1', type: 'context-refused', nonce: VIEW, contextNonce: CONTEXT }
    expect(relay.sent.map(entry => entry.body)).toEqual([refused, refused])
  })

  it('clears a new selection on overflow even after an earlier malformed update', async () => {
    const f = await load()
    f.contextReady()
    f.say({ ...fixture(), extra: true })
    for (let index = 1; index < 20; index += 1) {
      f.say(fixture())
    }
    expect(relay.sent.at(-1)!.body.type).toBe('context')
    f.say({ ...fixture(), context: { path: fixture().context.path } })
    expect(relay.sent.at(-1)!.body.type).toBe('context-refused')
  })

  it('bounds a flood and still clears', async () => {
    const f = await load()
    f.contextReady()

    for (let index = 0; index < 500; index += 1) {
      f.say({ profile: 'atum.panel/1', type: 'hello' })
      f.say(fixture())
    }

    expect(relay.sent.length).toBeLessThanOrEqual(21)
    expect(relay.sent.at(-1)!.body.type).toBe('context-refused')
    vi.advanceTimersByTime(1_000)
    f.say(fixture())
    expect(relay.sent.at(-1)!.body.type).toBe('context')
  })
})
