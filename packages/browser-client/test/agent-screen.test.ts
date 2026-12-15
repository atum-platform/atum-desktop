// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// The cloud-execution/2.3 pack fixtures desktop main is tested against, reused verbatim.
import handbackFrame from '../../../apps/desktop/electron/matrix/__fixtures__/agent-screen/handback.json'
import handbackResult from '../../../apps/desktop/electron/matrix/__fixtures__/agent-screen/handback.result.json'
import openResult from '../../../apps/desktop/electron/matrix/__fixtures__/agent-screen/open.result.json'
import redeemFrame from '../../../apps/desktop/electron/matrix/__fixtures__/agent-screen/redeem.json'
import statusResult from '../../../apps/desktop/electron/matrix/__fixtures__/agent-screen/status.json'
import statusFrame from '../../../apps/desktop/electron/matrix/__fixtures__/agent-screen/status.request.json'
import takeoverFrame from '../../../apps/desktop/electron/matrix/__fixtures__/agent-screen/takeover.json'
import watchFrame from '../../../apps/desktop/electron/matrix/__fixtures__/agent-screen/watch.json'
import type { MatrixSnapshot } from '../../../apps/desktop/shared/matrix'
import type { AgentScreenStatus } from '../../../apps/desktop/shared/matrix-agent-screen'
import {
  AgentScreenController,
  AgentScreenError,
  agentRosterEntry,
  agentScreenAskEvent,
  agentScreenElements,
  type AgentScreenTransport,
  copy,
  createAgentScreenTransport,
  createBrowserAgentScreenBridge,
  openAgentScreen,
  renderAgentScreen,
  type RfbConstructor,
  staticAgentScreenView,
  webCopy
} from '../src/agent-screen'
import { assistantRoomMessages } from '../src/runtime'

const OWNER = { ownerPrincipal: statusFrame.ownerPrincipal, userId: '@owner:example.test', deviceId: 'PHONE1', accessToken: 'synthetic' }
const AGENT = statusFrame.agentPrincipal
const SESSION = statusFrame.sessionId
const ROOM = handbackResult.continuation.roomId
const URL = 'wss://devices.example.test/v1/display'
const binding = { agentPrincipal: AGENT, roomId: ROOM }
const flush = async () => { for (let i = 0; i < 20; i++) await Promise.resolve() }

class FakeSocket extends EventTarget {
  static all: FakeSocket[] = []
  readyState = 0
  binaryType = 'blob'
  bufferedAmount = 0
  sent: unknown[] = []
  closedWith: number | undefined
  constructor(readonly url: string) { super(); FakeSocket.all.push(this) }
  send(data: unknown) { this.sent.push(data) }
  close(code = 1005) { if (this.readyState === 3) return; this.readyState = 3; this.closedWith = code }
  open() { this.readyState = 1; this.dispatchEvent(new Event('open')) }
  reply(data: unknown) { this.dispatchEvent(new MessageEvent('message', { data })) }
  shut(code: number, wasClean = false) { this.dispatchEvent(Object.assign(new Event('close'), { code, wasClean })) }
  frame(index = 0) { return JSON.parse(this.sent[index] as string) }
}
const dial = (url: string) => new FakeSocket(url) as unknown as WebSocket
const last = () => FakeSocket.all.at(-1)!

beforeEach(() => {
  FakeSocket.all = []
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] })
  vi.setSystemTime(20_000)
})
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks() })

describe('browser /v1/display bridge (cloud-execution/2.3 wire)', () => {
  const bridge = (overrides: Partial<Parameters<typeof createBrowserAgentScreenBridge>[0]> = {}) =>
    createBrowserAgentScreenBridge({ url: URL, owner: () => OWNER, continue: vi.fn(async () => {}), dial, ...overrides })

  it('sends the exact first JSON frame for every control operation and validates each reply', async () => {
    const transport = createAgentScreenTransport(bridge())
    const status = transport.status(binding, SESSION)
    expect(last().url).toBe(URL)
    last().open()
    expect(last().frame()).toEqual(statusFrame)
    last().reply(JSON.stringify(statusResult))
    await expect(status).resolves.toEqual(statusResult)
    expect(last().closedWith).toBe(1005)

    const watch = transport.observe(binding)
    last().open()
    expect(last().frame()).toEqual(watchFrame)
    last().reply(JSON.stringify(openResult))
    await expect(watch).resolves.toEqual(openResult)

    const control = { ...openResult, viewer: { ...openResult.viewer, mode: 'control' }, status: { ...openResult.status, holder: 'human', viewerHasControl: true } }
    const take = transport.acquire(binding, { sessionId: SESSION, expectedControlRevision: 0 })
    last().open()
    expect(last().frame()).toEqual(takeoverFrame)
    last().reply(JSON.stringify(control))
    await expect(take).resolves.toEqual(control)
  })

  it('maps refusals, 4401, malformed replies and the deadline to typed errors', async () => {
    const transport = createAgentScreenTransport(bridge({ deadlineMs: 1000 }))
    const refused = transport.status(binding)
    last().open(); last().reply(JSON.stringify({ error: 'stale_revision' }))
    await expect(refused).rejects.toMatchObject({ reason: 'stale_revision' })

    const denied = transport.status(binding)
    last().shut(4401)
    await expect(denied).rejects.toMatchObject({ reason: 'forbidden' })

    const malformed = transport.status(binding)
    last().open(); last().reply(JSON.stringify({ ...statusResult, holder: 'agent', viewerHasControl: true }))
    await expect(malformed).rejects.toMatchObject({ reason: 'unavailable' })

    const slow = transport.status(binding)
    last().open()
    vi.advanceTimersByTime(1000)
    await expect(slow).rejects.toBeInstanceOf(AgentScreenError)
    expect(last().closedWith).toBe(1005)
  })

  it('refuses a viewer bound to another device or owner and with no owner at all', async () => {
    const transport = createAgentScreenTransport(bridge())
    const watch = transport.observe(binding)
    last().open(); last().reply(JSON.stringify({ ...openResult, viewer: { ...openResult.viewer, viewerDeviceId: 'OTHER' } }))
    await expect(watch).rejects.toMatchObject({ reason: 'forbidden' })
    await expect(createAgentScreenTransport(bridge({ owner: () => undefined })).status(binding)).rejects.toMatchObject({ reason: 'forbidden' })
    expect(FakeSocket.all).toHaveLength(1)
  })

  it('keeps one outstanding operation per agent', async () => {
    const transport = createAgentScreenTransport(bridge())
    const first = transport.status(binding)
    await expect(transport.status(binding)).rejects.toMatchObject({ reason: 'unavailable' })
    last().open(); last().reply(JSON.stringify(statusResult))
    await expect(first).resolves.toEqual(statusResult)
  })

  it('redeems a ticket once over a binary stream and hands frames to the raw noVNC channel', async () => {
    const transport = createAgentScreenTransport(bridge())
    const watch = transport.observe(binding)
    last().open(); last().reply(JSON.stringify(openResult))
    await watch
    const channel = transport.connect(openResult.viewer.ticket)!
    const opened = vi.fn(); const received: ArrayBuffer[] = []; const closed = vi.fn()
    channel.onopen = opened; channel.onmessage = event => received.push(event.data); channel.onclose = closed
    await flush()
    const stream = last()
    expect(stream.binaryType).toBe('arraybuffer')
    stream.open()
    expect(stream.frame()).toEqual(redeemFrame)
    expect(opened).toHaveBeenCalledOnce()
    expect(channel.readyState).toBe(1)
    const bytes = new Uint8Array([1, 2, 3]).buffer
    stream.reply(bytes)
    expect(received).toEqual([bytes])
    channel.send(new Uint8Array([9]))
    expect(stream.sent[1]).toBeInstanceOf(ArrayBuffer)
    // A second redemption of the same ticket is refused before dialing.
    const again = transport.connect(openResult.viewer.ticket)!
    const refused = vi.fn(); again.onclose = refused
    await flush(); await flush()
    expect(refused).toHaveBeenCalledWith({ code: 4401, wasClean: false })
    // A text frame on the binary stream ends it.
    stream.reply('{"error":"oops"}')
    expect(closed).toHaveBeenCalledWith({ code: 1013, wasClean: false })
    expect(stream.closedWith).toBe(4001)
  })

  it('reports the raw eviction code (4000) and closes cleanly on request', async () => {
    const transport = createAgentScreenTransport(bridge())
    const watch = transport.observe(binding)
    last().open(); last().reply(JSON.stringify(openResult))
    await watch
    const channel = transport.connect(openResult.viewer.ticket)!
    const closed = vi.fn(); channel.onclose = closed
    await flush()
    last().open(); last().shut(4000)
    expect(closed).toHaveBeenCalledWith({ code: 4000, wasClean: false })

    const again = transport.observe(binding)
    last().open(); last().reply(JSON.stringify({ ...openResult, viewer: { ...openResult.viewer, ticket: 'U'.repeat(43) } }))
    await again
    const second = transport.connect('U'.repeat(43))!
    await flush()
    const stream = last(); stream.open()
    second.close(true)
    expect(stream.closedWith).toBe(1000)
  })

  it('confirms a handback, sends the continuation with the returned transaction ID, and checks its binding', async () => {
    const continued = vi.fn(async () => {})
    const transport = createAgentScreenTransport(bridge({ continue: continued }))
    const control = { sessionId: SESSION, expectedControlRevision: 1, askEventId: '$login-ask' }
    const handback = transport.handback(binding, control)
    last().open()
    expect(last().frame()).toEqual(handbackFrame)
    last().reply(JSON.stringify(handbackResult))
    await expect(handback).resolves.toEqual(handbackResult)
    expect(continued).toHaveBeenCalledWith({ roomId: ROOM, request: { op: 'handback', agentPrincipal: AGENT, ...control } }, handbackResult.continuation.transactionId)

    const elsewhere = transport.handback({ ...binding, roomId: '!other:example.test' }, control)
    last().open(); last().reply(JSON.stringify(handbackResult))
    await expect(elsewhere).rejects.toMatchObject({ reason: 'forbidden' })
    expect(continued).toHaveBeenCalledOnce()

    continued.mockRejectedValueOnce(new Error('matrix_send_failed'))
    const unsent = transport.handback(binding, control)
    last().open(); last().reply(JSON.stringify(handbackResult))
    await expect(unsent).rejects.toMatchObject({ reason: 'unavailable' })
  })

  it('closes every socket on teardown, refuses later calls and never logs credentials', async () => {
    const logs = (['log', 'info', 'warn', 'error', 'debug'] as const).map(name => vi.spyOn(console, name))
    const instance = bridge()
    const transport = createAgentScreenTransport(instance)
    const watch = transport.observe(binding)
    last().open(); last().reply(JSON.stringify(openResult))
    await watch
    transport.connect(openResult.viewer.ticket)
    await flush()
    const stream = last(); stream.open()
    const pending = transport.status(binding)
    const control = last()
    instance.close()
    expect(stream.closedWith).toBe(1000)
    expect(control.closedWith).toBeDefined()
    await expect(pending).rejects.toBeInstanceOf(AgentScreenError)
    await expect(transport.status(binding)).rejects.toMatchObject({ reason: 'forbidden' })
    for (const log of logs) expect(log).not.toHaveBeenCalled()
  })
})

const RUNNING: AgentScreenStatus = { running: true, holder: 'agent', controlRevision: 0, viewerHasControl: false }
const watchGrant = (status: AgentScreenStatus = RUNNING, ticket = 'T'.repeat(43)) =>
  ({ viewer: { ...openResult.viewer, ticket, mode: 'watch' as const }, status })
const controlGrant = (revision = 1) => ({ viewer: { ...openResult.viewer, ticket: 'C'.repeat(43), mode: 'control' as const },
  status: { running: true, holder: 'human' as const, controlRevision: revision, viewerHasControl: true } })

interface FakeChannel {
  readyState: number
  onclose: ((event: { code: number; wasClean: boolean }) => void) | null
  close: ReturnType<typeof vi.fn>
}

function harness(options: { ask?: string; status?: AgentScreenStatus } = {}) {
  const channels: FakeChannel[] = []
  const clients: Array<{ viewOnly: boolean; focus: ReturnType<typeof vi.fn>; disconnect: ReturnType<typeof vi.fn>; connect(): void
    failHandshake(): void; channel: FakeChannel }> = []
  let ask = options.ask
  const transport = {
    status: vi.fn(async () => options.status ?? RUNNING),
    observe: vi.fn(async () => watchGrant()),
    acquire: vi.fn(async () => controlGrant()),
    release: vi.fn(async () => ({ released: true as const, status: { ...RUNNING, controlRevision: 2 } })),
    handback: vi.fn(async () => handbackResult as never),
    forceRelease: vi.fn(async () => ({ released: true as const, status: { ...RUNNING, controlRevision: 3 } })),
    connect: vi.fn(() => {
      const channel: FakeChannel = { readyState: 0, onclose: null, close: vi.fn(() => { channel.readyState = 3 }) }
      channels.push(channel)
      return channel as never
    })
  } satisfies Record<keyof AgentScreenTransport, unknown>
  class FakeRfb {
    viewOnly = false; scaleViewport = false; resizeSession = true; focusOnClick = false; background = ''; qualityLevel = 0
    focus = vi.fn(); disconnect = vi.fn(); clipboardPasteFrom = vi.fn()
    private listeners = new Map<string, (event?: unknown) => void>()
    constructor(_target: HTMLElement, readonly channel: FakeChannel) {
      // Model real noVNC 1.7.0: its raw channel onclose synchronously dispatches `disconnect`.
      channel.onclose = (event?: { wasClean?: boolean }) => {
        this.listeners.get('disconnect')?.({ detail: { clean: Boolean(event?.wasClean) } })
      }
      clients.push(this as never)
    }
    addEventListener(type: string, listener: (event?: unknown) => void) { this.listeners.set(type, listener) }
    connect() { this.listeners.get('connect')?.() }
    /** noVNC failing the RFB handshake: it closes the raw channel itself (no onclose), then disconnects. */
    failHandshake() { (this.channel.close as (clean: boolean) => void)(false); this.listeners.get('disconnect')?.({ detail: { clean: false } }) }
  }
  const changed = vi.fn()
  const host = document.createElement('div')
  const controller = new AgentScreenController({
    transport: transport as unknown as AgentScreenTransport, binding, name: 'Luna',
    loadRfb: async () => FakeRfb as unknown as RfbConstructor, host: () => host, askEventId: () => ask, changed, pollMs: 12_000
  })
  return { controller, transport, channels, clients, changed, host, setAsk: (value?: string) => { ask = value } }
}

describe('agent Screen lifecycle (desktop reducer, browser effects)', () => {
  it('checks, offers Watch, then streams view-only', async () => {
    const { controller, transport, clients } = harness()
    expect(controller.view()).toMatchObject({ kind: 'checking', message: webCopy.checking })
    controller.start()
    await flush()
    expect(transport.status).toHaveBeenCalledWith(binding, undefined)
    expect(controller.view()).toMatchObject({ kind: 'available', chip: copy.agentUsing('Luna'), watch: { shown: true, disabled: false } })
    controller.watch()
    await flush()
    expect(transport.observe).toHaveBeenCalledWith(binding, undefined)
    expect(transport.connect).toHaveBeenCalledWith('T'.repeat(43))
    expect(clients).toHaveLength(1)
    expect(clients[0]!.viewOnly).toBe(true)
    expect(controller.view()).toMatchObject({ kind: 'live', overlay: 'connecting' })
    clients[0]!.connect()
    await flush()
    expect(controller.view()).toMatchObject({ kind: 'live', overlay: 'none', line: copy.watchLine('Luna'), inControl: false,
      takeOver: { shown: true, disabled: false }, close: { shown: true }, handBack: { shown: false } })
    controller.dispose()
  })

  it('takes over with the session revision and turns input on only after the control stream connects', async () => {
    const { controller, transport, clients } = harness()
    controller.start(); await flush()
    controller.watch(); await flush(); clients[0]!.connect(); await flush()
    controller.takeOver(); await flush()
    expect(transport.acquire).toHaveBeenCalledWith(binding, { sessionId: SESSION, expectedControlRevision: 0 })
    expect(clients[0]!.disconnect).toHaveBeenCalled()
    expect(clients).toHaveLength(2)
    expect(clients[1]!.viewOnly).toBe(true)
    expect(controller.view().inControl).toBe(false)
    clients[1]!.connect(); await flush()
    expect(clients[1]!.viewOnly).toBe(false)
    expect(clients[1]!.focus).toHaveBeenCalledOnce()
    expect(controller.view()).toMatchObject({ kind: 'live', phase: 'control', inControl: true, chip: copy.youControl,
      handBack: { shown: true, disabled: false, label: copy.handBack }, takeOver: { shown: false } })
    expect(controller.view().line).toContain(webCopy.keyboardHint)
    controller.dispose()
  })

  it('hands back plainly without an ask and returns to watching', async () => {
    const { controller, transport, clients } = harness()
    controller.start(); await flush()
    controller.watch(); await flush(); clients[0]!.connect(); await flush()
    controller.takeOver(); await flush(); clients[1]!.connect(); await flush()
    await controller.handBack(); await flush()
    expect(transport.release).toHaveBeenCalledWith(binding, { sessionId: SESSION, expectedControlRevision: 1 })
    expect(transport.handback).not.toHaveBeenCalled()
    expect(transport.observe).toHaveBeenCalledTimes(2)
    expect(controller.view()).toMatchObject({ phase: 'watch', handBack: { shown: false } })
    controller.dispose()
  })

  it('hands back and continues with the ask, reusing the same journal key on retry', async () => {
    const { controller, transport, clients } = harness({ ask: '$login-ask' })
    controller.start(); await flush()
    controller.watch(); await flush(); clients[0]!.connect(); await flush()
    controller.takeOver(); await flush(); clients[1]!.connect(); await flush()
    expect(controller.view().handBack.label).toBe(copy.handBackContinue)
    transport.handback.mockRejectedValueOnce(new AgentScreenError('unavailable'))
    await controller.handBack(); await flush()
    expect(controller.view()).toMatchObject({ handBack: { shown: true, label: copy.handBackContinue }, notice: webCopy.continueFailed })
    await controller.handBack(); await flush()
    expect(transport.handback).toHaveBeenCalledTimes(2)
    expect(transport.handback.mock.calls[1]).toEqual(transport.handback.mock.calls[0])
    expect(transport.handback.mock.calls[0]).toEqual([binding, { sessionId: SESSION, expectedControlRevision: 1, askEventId: '$login-ask' }])
    expect(controller.view().phase).toBe('watch')
    controller.dispose()
  })

  it('drops a refused ask and still offers a plain Hand back', async () => {
    const { controller, transport, clients } = harness({ ask: '$old-ask' })
    controller.start(); await flush()
    controller.watch(); await flush(); clients[0]!.connect(); await flush()
    controller.takeOver(); await flush(); clients[1]!.connect(); await flush()
    transport.handback.mockRejectedValueOnce(new AgentScreenError('forbidden'))
    await controller.handBack(); await flush()
    expect(controller.view()).toMatchObject({ notice: webCopy.askRefused, handBack: { label: copy.handBack } })
    controller.dispose()
  })

  it('force hands back control left open elsewhere', async () => {
    const elsewhere: AgentScreenStatus = { running: true, holder: 'human', controlRevision: 4, viewerHasControl: false }
    const { controller, transport } = harness({ status: elsewhere })
    controller.start(); await flush()
    expect(controller.view()).toMatchObject({ kind: 'available', phase: 'other', chip: copy.elsewhere, force: { shown: true } })
    await controller.forceHandBack(); await flush()
    expect(transport.forceRelease).toHaveBeenCalledWith(binding, 4)
    controller.dispose()
  })

  it('re-attaches in watch after a 4000 eviction and stops at Reconnect after a rapid loop', async () => {
    const { controller, transport, clients } = harness()
    controller.start(); await flush()
    controller.watch(); await flush(); clients[0]!.connect(); await flush()
    controller.takeOver(); await flush(); clients[1]!.connect(); await flush()
    clients[1]!.channel.onclose!({ code: 4000, wasClean: false }); await flush()
    expect(transport.observe).toHaveBeenCalledTimes(2)
    expect(controller.view()).toMatchObject({ line: copy.controlMoved })
    for (let i = 0; i < 3; i++) { clients.at(-1)!.channel.onclose!({ code: 4000, wasClean: false }); await flush() }
    expect(controller.view()).toMatchObject({ kind: 'live', overlay: 'error', overlayText: copy.controlMoved, reconnect: { shown: true, disabled: false } })
    const observed = transport.observe.mock.calls.length
    vi.advanceTimersByTime(1000); await flush()
    expect(transport.observe).toHaveBeenCalledTimes(observed)
    controller.reconnect(); await flush()
    expect(transport.observe).toHaveBeenCalledTimes(observed + 1)
    controller.dispose()
  })

  it('shows a lost stream with Reconnect', async () => {
    const { controller, clients } = harness()
    controller.start(); await flush()
    controller.watch(); await flush(); clients[0]!.connect(); await flush()
    clients[0]!.channel.onclose!({ code: 1006, wasClean: false }); await flush()
    expect(controller.view()).toMatchObject({ overlay: 'error', overlayText: copy.streamLost, reconnect: { shown: true } })
    controller.dispose()
  })

  it('repaints with Reconnect enabled once a refused attach settles', async () => {
    const { controller, transport, changed } = harness()
    controller.start(); await flush()
    transport.observe.mockRejectedValueOnce(new AgentScreenError('invalid_request'))
    controller.watch(); await flush()
    expect(changed).toHaveBeenLastCalledWith()
    expect(controller.busy).toBe(false)
    expect(controller.view()).toMatchObject({ kind: 'live', overlay: 'error', overlayText: copy.streamLost, reconnect: { shown: true, disabled: false } })
    controller.dispose()
  })

  it('explains a stale revision on Take over and keeps watching', async () => {
    const { controller, transport, clients } = harness()
    controller.start(); await flush()
    controller.watch(); await flush(); clients[0]!.connect(); await flush()
    transport.acquire.mockRejectedValueOnce(new AgentScreenError('stale_revision'))
    controller.takeOver(); await flush()
    expect(controller.view().notice).toBe(webCopy.staleRevision)
    expect(transport.observe).toHaveBeenCalledTimes(2)
    controller.dispose()
  })

  it('shows refusal copy: owner only stops polling, unavailable backs off and offers a re-check', async () => {
    const owner = harness()
    owner.transport.status.mockRejectedValue(new AgentScreenError('forbidden'))
    owner.controller.start(); await flush()
    expect(owner.controller.view()).toMatchObject({ kind: 'problem', message: copy.ownerOnly, reconnect: { shown: false } })
    vi.advanceTimersByTime(120_000); await flush()
    expect(owner.transport.status).toHaveBeenCalledTimes(1)
    owner.controller.dispose()

    const down = harness()
    down.transport.status.mockRejectedValueOnce(new AgentScreenError('unavailable'))
    down.controller.start(); await flush()
    expect(down.controller.view()).toMatchObject({ kind: 'problem', message: copy.unavailable, reconnect: { shown: true } })
    vi.advanceTimersByTime(12_000); await flush()
    expect(down.transport.status).toHaveBeenCalledTimes(1)
    down.controller.reconnect(); await flush()
    expect(down.controller.view()).toMatchObject({ kind: 'available' })
    down.controller.dispose()
  })

  it('shows the idle copy while no screen runs', async () => {
    const { controller } = harness({ status: { ...RUNNING, running: false } })
    controller.start(); await flush()
    expect(controller.view()).toMatchObject({ kind: 'idle', message: copy.idle('Luna') })
    controller.dispose()
  })

  it('Close stops watching with a clean close; dispose closes everything and stops polling', async () => {
    const { controller, transport, channels, clients } = harness()
    controller.start(); await flush()
    controller.watch(); await flush(); clients[0]!.connect(); await flush()
    controller.close(); await flush()
    expect(channels[0]!.close).toHaveBeenCalledWith(true)
    expect(clients[0]!.disconnect).toHaveBeenCalled()
    expect(controller.view()).toMatchObject({ kind: 'available', watch: { shown: true } })
    controller.watch(); await flush(); clients[1]!.connect(); await flush()
    controller.dispose()
    expect(channels[1]!.close).toHaveBeenCalledWith(true)
    const polls = transport.status.mock.calls.length
    vi.advanceTimersByTime(60_000); await flush()
    expect(transport.status).toHaveBeenCalledTimes(polls)
    controller.watch(); await flush()
    expect(transport.observe).toHaveBeenCalledTimes(2)
  })
})

describe('agent Screen helpers', () => {
  it('picks the current visible agent ask, never past your own reply', () => {
    const base = { sender: '@agent:example.test', body: 'x', timestamp: 1, own: false, encrypted: true, decryptionFailed: false, pending: false, failed: false, attachment: false }
    expect(agentScreenAskEvent([{ ...base, id: '$ask' }], '@agent:example.test')).toBe('$ask')
    expect(agentScreenAskEvent([{ ...base, id: '$ask' }, { ...base, id: '$mine', own: true, sender: '@owner:example.test' }], '@agent:example.test')).toBeUndefined()
    expect(agentScreenAskEvent([{ ...base, id: '$ask', notice: true }], '@agent:example.test')).toBeUndefined()
  })

  it('reads one unique roster row for the agent', () => {
    expect(agentRosterEntry({ agents: [{ principal: AGENT, matrixUser: '@agent:example.test', displayName: 'Luna' }] }, AGENT))
      .toEqual({ userId: '@agent:example.test', name: 'Luna' })
    expect(agentRosterEntry([{ agentPrincipal: AGENT, agentMatrixUser: '@agent:example.test' }], AGENT)).toEqual({ userId: '@agent:example.test' })
    expect(agentRosterEntry([{ principal: AGENT, matrixUser: '@a:x' }, { principal: AGENT, matrixUser: '@b:x' }], AGENT)).toBeUndefined()
    expect(agentRosterEntry([{ principal: AGENT, matrixUser: 'not-a-user' }], AGENT)).toBeUndefined()
  })
})

describe('agent Screen markup and rendering', () => {
  const html = readFileSync(resolve(__dirname, '../index.html'), 'utf8')
  beforeEach(() => { document.body.innerHTML = new DOMParser().parseFromString(html, 'text/html').body.innerHTML })

  it('ships an accessible, initially hidden Screen section beside the agent picker', () => {
    const elements = agentScreenElements()
    expect(elements.section.hidden).toBe(true)
    expect(elements.section.getAttribute('aria-labelledby')).toBe('agent-screen-title')
    expect(elements.chip.getAttribute('role')).toBe('status')
    expect(elements.message.getAttribute('aria-live')).toBe('polite')
    expect(elements.notice.getAttribute('role')).toBe('alert')
    for (const button of [elements.watch, elements.takeOver, elements.handBack, elements.force, elements.reconnect, elements.close]) {
      expect(button.type).toBe('button')
      expect(button.hidden).toBe(true)
    }
  })

  it('paints each state and keeps focus inside the section when a control disappears', () => {
    const elements = agentScreenElements()
    elements.section.hidden = false
    renderAgentScreen(elements, staticAgentScreenView('checking', webCopy.checking))
    expect(elements.message.textContent).toBe(webCopy.checking)
    expect(elements.stage.hidden).toBe(true)
    const live = { ...staticAgentScreenView('checking', ''), kind: 'live' as const, chip: copy.youControl, inControl: true, line: copy.controlLine('Luna'),
      handBack: { shown: true, disabled: false, label: copy.handBackContinue }, close: { shown: true, disabled: false } }
    renderAgentScreen(elements, live)
    expect(elements.stage.hidden).toBe(false)
    expect(elements.stage.hasAttribute('data-control')).toBe(true)
    expect(elements.chip.hasAttribute('data-control')).toBe(true)
    expect(elements.handBack.textContent).toBe(copy.handBackContinue)
    elements.handBack.focus()
    renderAgentScreen(elements, { ...live, handBack: { ...live.handBack, shown: false }, takeOver: { shown: true, disabled: false } })
    expect(document.activeElement).toBe(elements.takeOver)
    renderAgentScreen(elements, { ...live, overlay: 'error', overlayText: copy.streamLost })
    expect(elements.overlay.hidden).toBe(false)
    expect(elements.overlay.getAttribute('role')).toBe('alert')
    expect(elements.overlayText.textContent).toBe(copy.streamLost)
  })

  it('opens for one agent, explains a missing private room, and tears down every listener', async () => {
    const elements = agentScreenElements()
    const session = openAgentScreen({ elements, displayUrl: URL, agentPrincipal: AGENT, owner: () => OWNER, resolve: async () => undefined,
      askEventId: () => undefined, sendContinuation: async () => {}, dial })
    expect(elements.section.hidden).toBe(false)
    expect(elements.message.textContent).toBe(webCopy.checking)
    await flush()
    expect(elements.message.textContent).toBe(webCopy.noRoom)
    session.dispose()
    expect(elements.section.hidden).toBe(true)
  })

  it('wires the buttons to the controller and unwires them on dispose', async () => {
    const elements = agentScreenElements()
    const session = openAgentScreen({ elements, displayUrl: URL, agentPrincipal: AGENT, owner: () => OWNER,
      resolve: async () => ({ roomId: ROOM, agentUserId: '@agent:example.test', name: 'Luna' }),
      askEventId: () => undefined, sendContinuation: async () => {}, dial, loadRfb: async () => class {} as never })
    await flush()
    const status = last()
    status.open(); status.reply(JSON.stringify(statusResult)); await flush()
    expect(elements.watch.hidden).toBe(false)
    expect(elements.canvas.getAttribute('aria-label')).toBe(webCopy.canvas('Luna'))
    elements.watch.click()
    await flush()
    expect(last()).not.toBe(status)
    expect(last().url).toBe(URL)
    session.dispose()
    const count = FakeSocket.all.length
    elements.watch.hidden = false
    elements.watch.disabled = false
    elements.watch.click(); await flush()
    expect(FakeSocket.all).toHaveLength(count)
  })
})

describe('Round 2 regressions (Sol R1)', () => {
  const HELD: AgentScreenStatus = { running: true, holder: 'human', controlRevision: 1, viewerHasControl: true }

  /** Watching a session whose lease this viewer already holds at revision 1. */
  async function holding() {
    const h = harness({ status: HELD })
    h.transport.observe.mockResolvedValue(watchGrant(HELD))
    h.controller.start(); await flush()
    h.controller.watch(); await flush(); h.clients[0]!.connect(); await flush()
    return h
  }

  it('recovers a stale revision on Reconnect by applying fresh status, then retrying acquire once with it', async () => {
    const { controller, transport } = await holding()
    transport.acquire.mockRejectedValueOnce(new AgentScreenError('stale_revision'))
    transport.status.mockResolvedValue({ ...HELD, controlRevision: 2 })
    transport.acquire.mockResolvedValueOnce(controlGrant(2))
    controller.reconnect(); await flush()
    expect(transport.status).toHaveBeenLastCalledWith(binding, SESSION)
    expect(transport.acquire.mock.calls).toEqual([
      [binding, { sessionId: SESSION, expectedControlRevision: 1 }],
      [binding, { sessionId: SESSION, expectedControlRevision: 2 }]
    ])
    expect(controller.state.status?.controlRevision).toBe(2)
    expect(controller.view()).toMatchObject({ notice: '', overlay: 'connecting' })
    controller.dispose()
  })

  it('does not loop when the revision stays stale: one automatic retry per user action, then Reconnect', async () => {
    const { controller, transport } = await holding()
    const revisions = () => (transport.acquire.mock.calls as unknown as Array<[unknown, { expectedControlRevision: number }]>)
      .map(([, input]) => input.expectedControlRevision)
    transport.acquire.mockRejectedValue(new AgentScreenError('stale_revision'))
    transport.status.mockResolvedValue({ ...HELD, controlRevision: 2 })
    controller.reconnect(); await flush()
    expect(revisions()).toEqual([1, 2])
    expect(controller.busy).toBe(false)
    expect(controller.view()).toMatchObject({ notice: webCopy.staleRevision, overlay: 'error', reconnect: { shown: true, disabled: false } })
    vi.advanceTimersByTime(60_000); await flush()
    expect(transport.acquire).toHaveBeenCalledTimes(2)
    controller.reconnect(); await flush()
    expect(revisions()).toEqual([1, 2, 2, 2])
    vi.advanceTimersByTime(60_000); await flush()
    expect(transport.acquire).toHaveBeenCalledTimes(4)
    controller.dispose()
  })

  it('leaves attaching with Reconnect enabled when noVNC fails the RFB handshake after the first frame', async () => {
    const { controller, transport, clients } = harness()
    controller.start(); await flush()
    controller.watch(); await flush()
    expect(controller.state.conn).toBe('attaching')
    expect(controller.view().reconnect.disabled).toBe(true)
    // noVNC closes the raw channel itself (no server close reaches onclose), then disconnects.
    clients[0]!.failHandshake(); await flush()
    expect(controller.state.conn).toBe('error')
    expect(controller.busy).toBe(false)
    expect(controller.view()).toMatchObject({ overlay: 'error', overlayText: copy.streamLost, reconnect: { shown: true, disabled: false } })
    controller.reconnect(); await flush()
    expect(transport.observe).toHaveBeenCalledTimes(2)
    // A server close still carries its raw code: 4000 returns to watching.
    clients[1]!.channel.onclose!({ code: 4000, wasClean: false }); await flush()
    expect(transport.observe).toHaveBeenCalledTimes(3)
    expect(controller.view().line).toBe(copy.controlMoved)
    // Clean 1000 re-attaches cleanly instead of collapsing into noVNC's synchronous 1006 disconnect.
    clients[2]!.connect(); await flush()
    clients[2]!.channel.onclose!({ code: 1000, wasClean: true }); await flush()
    expect(transport.observe).toHaveBeenCalledTimes(4)
    expect(controller.state.conn).toBe('attaching')
    controller.dispose()
  })

  it('retries 4401 twice with fresh watch sessions and stops until manual Reconnect', async () => {
    const { controller, transport, clients } = harness()
    controller.start(); await flush()
    controller.watch(); await flush()
    for (const index of [0, 1]) {
      clients[index]!.channel.onclose!({ code: 4401, wasClean: false }); await flush()
      expect(transport.observe).toHaveBeenNthCalledWith(index + 2, binding, undefined)
      expect(controller.view()).toMatchObject({
        overlay: 'connecting', overlayText: copy.connecting, reconnect: { shown: true, disabled: true }
      })
    }
    // A short-lived RFB connection must not reset the retry budget.
    clients[2]!.connect(); await flush()
    clients[2]!.channel.onclose!({ code: 4401, wasClean: false }); await flush()
    expect(transport.status).toHaveBeenCalledOnce()
    expect(controller.state.sessionId).toBeUndefined()
    expect(controller.view()).toMatchObject({ overlay: 'error', overlayText: copy.streamLost, reconnect: { shown: true, disabled: false } })
    await vi.advanceTimersByTimeAsync(60_000)
    expect(transport.observe).toHaveBeenCalledTimes(3)
    expect(controller.view().overlay).toBe('error')
    controller.reconnect(); await flush()
    expect(transport.observe).toHaveBeenNthCalledWith(4, binding, undefined)
    clients[3]!.channel.onclose!({ code: 4401, wasClean: false }); await flush()
    expect(transport.observe).toHaveBeenCalledTimes(5)
    clients[4]!.connect(); await flush()
    expect(controller.view().overlay).toBe('none')
    controller.dispose()
  })

  it('times out an RFB setup that never reaches connect, tearing noVNC down and offering Reconnect', async () => {
    const { controller, clients } = harness()
    controller.start(); await flush()
    controller.watch(); await flush()
    vi.advanceTimersByTime(26_999); await flush()
    expect(controller.state.conn).toBe('attaching')
    vi.advanceTimersByTime(1); await flush()
    expect(clients[0]!.disconnect).toHaveBeenCalled()
    expect(clients[0]!.channel.close).toHaveBeenCalledWith(false)
    expect(controller.view()).toMatchObject({ overlay: 'error', reconnect: { shown: true, disabled: false } })
    // noVNC's own late disconnect after the teardown changes nothing.
    clients[0]!.failHandshake(); await flush()
    expect(controller.view()).toMatchObject({ overlay: 'error', reconnect: { shown: true, disabled: false } })
    controller.dispose()
  })

  it('releases a control grant the controller abandons before dialing (revision checked)', async () => {
    const { controller, transport } = await holding()
    let grant!: (value: ReturnType<typeof controlGrant>) => void
    transport.acquire.mockReturnValueOnce(new Promise(resolve => { grant = resolve }) as never)
    controller.takeOver(); await flush()
    controller.dispose()
    grant(controlGrant(2)); await flush()
    expect(transport.release).toHaveBeenCalledWith(binding, { sessionId: SESSION, expectedControlRevision: 2 })
    expect(transport.connect).toHaveBeenCalledTimes(1)
  })
})

describe('Round 2 regressions through the page wiring (Sol R1)', () => {
  const html = readFileSync(resolve(__dirname, '../index.html'), 'utf8')
  beforeEach(() => { document.body.innerHTML = new DOMParser().parseFromString(html, 'text/html').body.innerHTML })
  const AGENT_USER = '@agent:example.test'
  class QuietRfb {
    viewOnly = true; scaleViewport = false; resizeSession = false; focusOnClick = false; background = ''; qualityLevel = 0
    addEventListener() {} disconnect() {} focus() {} clipboardPasteFrom() {}
  }
  const CONTROL = { ...openResult, viewer: { ...openResult.viewer, ticket: 'C'.repeat(43), mode: 'control' },
    status: { running: true, holder: 'human', controlRevision: 1, viewerHasControl: true } }
  const RELEASE = { op: 'release', ownerPrincipal: OWNER.ownerPrincipal, accessToken: OWNER.accessToken, agentPrincipal: AGENT,
    sessionId: SESSION, expectedControlRevision: 1 }

  function screen(options: Partial<Parameters<typeof openAgentScreen>[0]> = {}) {
    return openAgentScreen({ elements: agentScreenElements(), displayUrl: URL, agentPrincipal: AGENT, owner: () => OWNER,
      resolve: async () => ({ roomId: ROOM, agentUserId: AGENT_USER, name: 'Luna' }), askEventId: () => undefined,
      sendContinuation: async () => {}, dial, loadRfb: async () => QuietRfb as never, ...options })
  }

  /** Status, then Watch (minting the session), then Take over up to the acquire request. */
  async function takingOver(session: ReturnType<typeof screen>) {
    await flush()
    last().open(); last().reply(JSON.stringify(statusResult)); await flush()
    session.controller()!.watch(); await flush()
    last().open(); last().reply(JSON.stringify(openResult)); await flush()
    session.controller()!.takeOver(); await flush()
    const acquire = last()
    acquire.open()
    expect(acquire.frame()).toEqual(takeoverFrame)
    return acquire
  }

  it('switching agents while the acquisition is in flight releases the granted lease at its revision', async () => {
    const session = screen()
    const acquire = await takingOver(session)
    session.dispose()
    acquire.reply(JSON.stringify(CONTROL)); await flush()
    const release = last()
    expect(release).not.toBe(acquire)
    release.open()
    expect(release.frame()).toEqual(RELEASE)
  })

  it('closing after the grant but before the stream redeems releases the lease; a redeemed stream hands back by clean close', async () => {
    const session = screen()
    const acquire = await takingOver(session)
    acquire.reply(JSON.stringify(CONTROL)); await flush()
    const stream = last()
    expect(stream).not.toBe(acquire)
    expect(stream.readyState).toBe(0)
    session.dispose()
    expect(stream.closedWith).toBe(1000)
    const release = last()
    expect(release).not.toBe(stream)
    release.open()
    expect(release.frame()).toEqual(RELEASE)

    const redeemed = screen()
    const again = await takingOver(redeemed)
    again.reply(JSON.stringify(CONTROL)); await flush()
    const live = last()
    live.open()
    redeemed.dispose()
    expect(live.closedWith).toBe(1000)
    expect(last()).toBe(live)
  })

  it('offers Hand back and continue from a default plain assistant room and reuses the journaled transaction on retry', async () => {
    const snapshot: MatrixSnapshot = { identity: null, state: 'ready', error: null, roomId: ROOM,
      rooms: [{ id: ROOM, name: 'Luna', encrypted: false, plainAgent: true, membership: 'join' }],
      messages: [{ id: '$login-ask', sender: AGENT_USER, body: 'Sign in, then hand back.', timestamp: 1, own: false,
        encrypted: false, decryptionFailed: false, pending: false, failed: false, attachment: false }] }
    const sendContinuation = vi.fn(async (_roomId: string, _body: string, _transactionId: string) => {})
    sendContinuation.mockRejectedValueOnce(new Error('matrix_send_failed'))
    const elements = agentScreenElements()
    const session = screen({ sendContinuation,
      // page.ts's resolution, verbatim.
      askEventId: (roomId, agentUserId) => agentScreenAskEvent(assistantRoomMessages(snapshot, roomId), agentUserId) })
    await flush()
    const held = { running: true, holder: 'human', controlRevision: 1, viewerHasControl: true }
    last().open(); last().reply(JSON.stringify(held)); await flush()
    session.controller()!.watch(); await flush()
    last().open(); last().reply(JSON.stringify({ ...openResult, status: held })); await flush()
    expect(elements.handBack.hidden).toBe(false)
    expect(elements.handBack.disabled).toBe(false)
    expect(elements.handBack.textContent).toBe(copy.handBackContinue)

    elements.handBack.click(); await flush()
    const first = last()
    first.open()
    expect(first.frame()).toEqual(handbackFrame)
    first.reply(JSON.stringify(handbackResult)); await flush()
    expect(sendContinuation).toHaveBeenCalledWith(ROOM, copy.continueMessage, handbackResult.continuation.transactionId)
    expect(elements.notice.textContent).toBe(webCopy.continueFailed)
    expect(elements.handBack.textContent).toBe(copy.handBackContinue)
    // The follow-up status check settles before the retry.
    last().open(); last().reply(JSON.stringify(handbackResult.status)); await flush()

    elements.handBack.click(); await flush()
    const retry = last()
    retry.open()
    expect(retry.frame()).toEqual(handbackFrame)
    retry.reply(JSON.stringify(handbackResult)); await flush()
    expect(sendContinuation).toHaveBeenCalledTimes(2)
    expect(sendContinuation.mock.calls[1]).toEqual(sendContinuation.mock.calls[0])
    expect(session.controller()!.view().phase).toBe('watch')
    session.dispose()
  })
})
