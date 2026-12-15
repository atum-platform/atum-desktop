import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { I18nProvider } from '@/i18n'

import { matrixAgentScreenText } from '../../../shared/matrix-agent-screen-copy'

import { mockAgentScreenTransport } from './mock-transport'
import {
  AGENT_SCREEN_MIN_RESIZE_HEIGHT,
  AGENT_SCREEN_MIN_RESIZE_WIDTH,
  agentScreenAllowsRemoteResize,
  MatrixAgentScreenPane
} from './pane'
import { type AgentScreenChannel, AgentScreenError, type AgentScreenTransport } from './transport'
import { AGENT_SCREEN_ACTIVE_POLL_MS, AGENT_SCREEN_STATUS_POLL_MS } from './use-status'

const rfbMocks = vi.hoisted(() => {
  const instances: FakeRfb[] = []

  class FakeRfb {
    viewOnly = true
    scaleViewport = false
    resizeSession = false
    focusOnClick = false
    background = ''
    qualityLevel = 0
    disconnect = vi.fn()
    focus = vi.fn()
    clipboardPasteFrom = vi.fn()
    listeners = new Map<string, (() => void)[]>()

    constructor(
      readonly target: HTMLElement,
      readonly channel: AgentScreenChannel
    ) {
      instances.push(this)
      queueMicrotask(() => {
        for (const listener of this.listeners.get('connect') ?? []) {listener()}
      })
    }

    addEventListener(type: string, listener: () => void) {
      const current = this.listeners.get(type) ?? []
      current.push(listener)
      this.listeners.set(type, current)
    }
  }

  return { FakeRfb, instances }
})

vi.mock('@novnc/novnc', () => ({ default: rfbMocks.FakeRfb }))

const copy = matrixAgentScreenText('en')
const binding = { agentPrincipal: 'agent-luna', roomId: '!luna:test' }

beforeEach(() => {
  rfbMocks.instances.length = 0
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

function show(
  transport: AgentScreenTransport,
  askEventId?: string,
  options?: { expanded?: boolean; onExpand?: (value: boolean) => void; takeRequest?: number }
) {
  return render(
    <I18nProvider configClient={null} initialLocale="en">
      <MatrixAgentScreenPane
        active
        askEventId={askEventId}
        binding={binding}
        expanded={options?.expanded}
        name="Luna"
        onExpand={options?.onExpand}
        takeRequest={options?.takeRequest}
        transport={transport}
      />
    </I18nProvider>
  )
}

function liveChannel(): AgentScreenChannel & { close: ReturnType<typeof vi.fn> } {
  const channel: AgentScreenChannel & { close: ReturnType<typeof vi.fn> } = {
    binaryType: 'arraybuffer',
    protocol: '',
    readyState: 1,
    onerror: null,
    onmessage: null,
    onopen: null,
    onclose: null,
    close: vi.fn(() => {
      channel.readyState = 3
    }),
    send: vi.fn()
  }

  return channel
}

const chip = () => document.querySelector('[data-agent-screen-chip]')?.textContent

async function takeControl() {
  const takeOver = await screen.findByRole('button', { name: copy.takeOver })
  await waitFor(() => expect((takeOver as HTMLButtonElement).disabled).toBe(false))
  fireEvent.click(takeOver)
  await waitFor(() => expect(document.querySelector('[data-control]')).toBeTruthy())
}

describe('agent screen pane', () => {
  it('uses the watch session and confirmed epoch through takeover and handback', async () => {
    const transport = mockAgentScreenTransport()
    const observe = vi.spyOn(transport, 'observe')
    const acquire = vi.spyOn(transport, 'acquire')
    const handback = vi.spyOn(transport, 'handback')
    show(transport, '$login-ask')
    await takeControl()
    const { viewer } = await observe.mock.results[0]!.value
    expect(acquire).toHaveBeenCalledWith(binding, { sessionId: viewer.sessionId, expectedControlRevision: 0 })

    fireEvent.click(screen.getByRole('button', { name: copy.handBackContinue }))
    await waitFor(() => expect(chip()).toBe(copy.agentUsing('Luna')))
    expect(handback).toHaveBeenCalledExactlyOnceWith(binding, {
      sessionId: viewer.sessionId, expectedControlRevision: 1, askEventId: '$login-ask'
    })
  })

  it('shows a clear waiting-for-you prompt and primary Take control when an ask is active', async () => {
    const transport = mockAgentScreenTransport()
    show(transport, '$login-ask')
    await waitFor(() => expect(chip()).toBe(copy.agentWaiting('Luna')))
    expect(document.querySelector('[data-agent-screen="waiting"]')).toBeTruthy()
    expect(document.querySelector('.atum-screen-stage[data-waiting]')).toBeTruthy()
    expect(screen.getByText(copy.waitingLine('Luna'))).toBeTruthy()
    expect(screen.getByRole('button', { name: copy.takeOver })).toBeTruthy()
  })

  it('disables input and shows a subtle floating pill over the live canvas while handing back', async () => {
    const transport = mockAgentScreenTransport()
    let confirm!: () => void
    const handback = transport.handback.bind(transport)
    transport.handback = (...args) => new Promise(resolve => {
      confirm = () => void handback(...args).then(resolve)
    })
    show(transport, '$login-ask')
    await takeControl()

    fireEvent.click(screen.getByRole('button', { name: copy.handBackContinue }))
    await waitFor(() => expect(chip()).toBe(copy.handingBack))
    expect(document.querySelector('[data-agent-screen-transition]')?.textContent).toContain(copy.handingBack)
    expect((screen.getByRole('button', { name: copy.handBackContinue }) as HTMLButtonElement).disabled).toBe(true)
    expect(document.querySelector('[data-control]')).toBeNull()

    await act(async () => confirm())
    await waitFor(() => expect(chip()).toBe(copy.agentUsing('Luna')))
    expect(document.querySelector('[data-agent-screen-transition]')).toBeNull()
  })

  it('gates SetDesktopSize to control mode and keeps the live RFB socket open for 0ms in-place handback', async () => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 800, 600))
    const transport = mockAgentScreenTransport()
    const channels: ReturnType<typeof liveChannel>[] = []
    transport.connect = () => {
      const ch = liveChannel()
      channels.push(ch)

      return ch
    }
    const observe = vi.spyOn(transport, 'observe')

    show(transport, '$login-ask')
    await waitFor(() => expect(rfbMocks.instances).toHaveLength(1))

    // Watch mode: scaleViewport is on, resizeSession stays false so Watch never shifts agent coordinates.
    const watchRfb = rfbMocks.instances[0]!
    expect(watchRfb.scaleViewport).toBe(true)
    expect(watchRfb.resizeSession).toBe(false)
    expect(watchRfb.viewOnly).toBe(true)

    // Take control: viewOnly turns false and resizeSession turns true.
    await takeControl()
    await waitFor(() => expect(rfbMocks.instances).toHaveLength(2))
    const controlRfb = rfbMocks.instances[1]!
    const controlChannel = channels[1]!
    expect(controlRfb.scaleViewport).toBe(true)
    expect(controlRfb.viewOnly).toBe(false)
    expect(controlRfb.resizeSession).toBe(true)
    expect(controlRfb.focus).toHaveBeenCalled()

    // Hand back: keeps the existing RFB client & socket open in place with zero reconnects!
    observe.mockClear()
    fireEvent.click(screen.getByRole('button', { name: copy.handBackContinue }))
    await waitFor(() => expect(chip()).toBe(copy.agentUsing('Luna')))
    expect(controlRfb.viewOnly).toBe(true)
    expect(controlRfb.resizeSession).toBe(false)
    expect(controlRfb.disconnect).not.toHaveBeenCalled()
    expect(controlChannel.close).not.toHaveBeenCalled()
    expect(observe).not.toHaveBeenCalled()
    expect(rfbMocks.instances).toHaveLength(2)
  })

  it('guards against tiny remote desktop dimensions by falling back to viewport scaling', () => {
    expect(agentScreenAllowsRemoteResize(0, 0)).toBe(false)
    expect(agentScreenAllowsRemoteResize(AGENT_SCREEN_MIN_RESIZE_WIDTH - 1, 600)).toBe(false)
    expect(agentScreenAllowsRemoteResize(600, AGENT_SCREEN_MIN_RESIZE_HEIGHT - 1)).toBe(false)
    expect(agentScreenAllowsRemoteResize(AGENT_SCREEN_MIN_RESIZE_WIDTH, AGENT_SCREEN_MIN_RESIZE_HEIGHT)).toBe(true)
    expect(agentScreenAllowsRemoteResize(1024, 768)).toBe(true)
  })

  it('tracks the replacement canvas after idle start and never resizes a hidden desktop', async () => {
    let resize!: () => void
    const disconnect = vi.fn()
    vi.stubGlobal('ResizeObserver', class {
      constructor(callback: (entries: ResizeObserverEntry[]) => void) { resize = () => callback([]) }
      observe() {}
      disconnect = disconnect
    })
    const rect = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 800, 600))
    const transport = mockAgentScreenTransport({ running: false })
    const observe = transport.observe
    transport.observe = (...args) => {
      transport.setRunning(true)

      return observe(...args)
    }
    transport.connect = liveChannel
    const view = show(transport)
    fireEvent.click(await screen.findByRole('button', { name: copy.startComputer }))
    await waitFor(() => expect(rfbMocks.instances).toHaveLength(1))
    await takeControl()
    const client = rfbMocks.instances.at(-1)!
    expect(client.resizeSession).toBe(true)
    rect.mockReturnValue(new DOMRect())
    resize()
    expect(client.resizeSession).toBe(false)
    disconnect.mockClear()
    view.unmount()
    expect(disconnect).toHaveBeenCalled()
  })

  it('reattaches only once in watch mode if the channel closes during release', async () => {
    const transport = mockAgentScreenTransport()
    transport.connect = liveChannel
    const observe = vi.spyOn(transport, 'observe')
    const release = transport.release
    let finish!: () => void
    transport.release = (...args) => new Promise(resolve => {
      finish = () => void release(...args).then(resolve)
    })
    show(transport)
    await waitFor(() => expect(rfbMocks.instances).toHaveLength(1))
    await takeControl()
    const channel = rfbMocks.instances.at(-1)!.channel
    fireEvent.click(screen.getByRole('button', { name: copy.handBack }))
    await waitFor(() => expect(finish).toBeDefined())
    act(() => {
      channel.readyState = 3
      channel.onclose?.({ code: 1006, wasClean: false })
    })
    await act(async () => finish())
    await waitFor(() => expect(rfbMocks.instances).toHaveLength(3))
    expect(rfbMocks.instances.at(-1)).toMatchObject({ viewOnly: true, resizeSession: false })
    expect(observe).toHaveBeenCalledTimes(2)
  })

  it('queues a Take control click that lands while initial observe is in flight and promotes straight to acquire', async () => {
    const transport = mockAgentScreenTransport()
    let finishObserve!: () => void
    const origObserve = transport.observe.bind(transport)
    transport.observe = (...args) => new Promise(resolve => {
      finishObserve = () => void origObserve(...args).then(resolve)
    })
    const acquire = vi.spyOn(transport, 'acquire')

    show(transport, '$login-ask')
    const takeOver = await screen.findByRole('button', { name: copy.takeOver })
    await waitFor(() => expect((takeOver as HTMLButtonElement).disabled).toBe(false))

    // Click Take control BEFORE observe() even resolves: must not be dropped!
    fireEvent.click(takeOver)
    await act(async () => finishObserve())

    await waitFor(() => expect(document.querySelector('[data-control]')).toBeTruthy())
    expect(acquire).toHaveBeenCalledOnce()
  })

  it('toggles Expand and Collapse from the Screen toolbar when onExpand is supplied', async () => {
    const transport = mockAgentScreenTransport()
    const onExpand = vi.fn()
    const view = show(transport, undefined, { expanded: false, onExpand })

    const expand = await screen.findByRole('button', { name: copy.expand })
    expect(expand.getAttribute('aria-pressed')).toBe('false')
    fireEvent.click(expand)
    expect(onExpand).toHaveBeenCalledWith(true)

    view.rerender(
      <I18nProvider configClient={null} initialLocale="en">
        <MatrixAgentScreenPane active binding={binding} expanded name="Luna" onExpand={onExpand} transport={transport} />
      </I18nProvider>
    )
    const collapse = await screen.findByRole('button', { name: copy.collapse })
    expect(collapse.getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(collapse)
    expect(onExpand).toHaveBeenCalledWith(false)
  })

  it('reuses the same handback input after a lost reply even after control was released', async () => {
    const transport = mockAgentScreenTransport()
    const original = transport.handback
    let receipt: Awaited<ReturnType<typeof original>>
    const handback = vi.spyOn(transport, 'handback')
      .mockImplementationOnce(async (...args) => {
        receipt = await original(...args)
        throw new AgentScreenError('unavailable')
      })
      .mockImplementationOnce(async () => receipt)

    show(transport, '$login-ask')
    await takeControl()
    fireEvent.click(screen.getByRole('button', { name: copy.handBackContinue }))
    await screen.findByText(copy.streamLost)
    expect(document.querySelector('[data-agent-screen-hand-back]')?.textContent).toBe(copy.handBackContinue)
    fireEvent.click(document.querySelector('[data-agent-screen-overlay-hand-back="release"]')!)
    await waitFor(() => expect(handback).toHaveBeenCalledTimes(2))
    expect(handback.mock.calls[1]).toEqual(handback.mock.calls[0])
  })

  it('offers ordinary release when the current ask is unavailable', async () => {
    const transport = mockAgentScreenTransport()
    const release = vi.spyOn(transport, 'release')
    const handback = vi.spyOn(transport, 'handback')
    show(transport)
    await takeControl()
    fireEvent.click(screen.getByRole('button', { name: copy.handBack }))
    await waitFor(() => expect(chip()).toBe(copy.agentUsing('Luna')))
    expect(release).toHaveBeenCalledTimes(1)
    expect(handback).not.toHaveBeenCalled()
  })

  it('offers force release when another session holds control', async () => {
    const transport = mockAgentScreenTransport()
    const { viewer } = await transport.observe(binding)
    await transport.acquire(binding, { sessionId: viewer.sessionId, expectedControlRevision: 0 })
    const forceRelease = vi.spyOn(transport, 'forceRelease')
    const handback = vi.spyOn(transport, 'handback')

    show(transport, '$login-ask')
    await waitFor(() => expect(chip()).toBe(copy.elsewhere))
    fireEvent.click(screen.getByRole('button', { name: copy.handBackForce }))
    // Force release clears the stale session without sending a continuation, so Luna is still waiting.
    await waitFor(() => expect(chip()).toBe(copy.agentWaiting('Luna')))
    expect(forceRelease).toHaveBeenCalledExactlyOnceWith(binding, 1)
    expect(handback).not.toHaveBeenCalled()
  })

  it('releases an abandoned human lease even when the browser has stopped', async () => {
    const transport = mockAgentScreenTransport()
    const { viewer } = await transport.observe(binding)
    await transport.acquire(binding, { sessionId: viewer.sessionId, expectedControlRevision: 0 })
    transport.setRunning(false)
    const forceRelease = vi.spyOn(transport, 'forceRelease')
    show(transport)
    fireEvent.click(await screen.findByRole('button', { name: copy.handBackForce }))
    expect(await screen.findByText(copy.idle('Luna'))).toBeTruthy()
    expect(forceRelease).toHaveBeenCalledExactlyOnceWith(binding, 1)
  })

  it('shows a refusal to non-owners', async () => {
    show(mockAgentScreenTransport({ owner: false }))
    expect(await screen.findByText(copy.ownerOnly)).toBeTruthy()
  })

  it('polls briskly during active transitions, relaxes once steady-state live, backs off on error, and stops on refusal', async () => {
    vi.useFakeTimers()
    const transport = mockAgentScreenTransport({ running: false })
    const status = vi.spyOn(transport, 'status')
      .mockRejectedValueOnce(new AgentScreenError('unavailable'))
      .mockRejectedValueOnce(new AgentScreenError('forbidden'))
    show(transport)

    // Backoff after unavailable during active transition: 2 * AGENT_SCREEN_ACTIVE_POLL_MS.
    await act(async () => vi.advanceTimersByTimeAsync(AGENT_SCREEN_ACTIVE_POLL_MS))
    expect(status).toHaveBeenCalledOnce()
    await act(async () => vi.advanceTimersByTimeAsync(AGENT_SCREEN_ACTIVE_POLL_MS))
    expect(status).toHaveBeenCalledTimes(2)
    // Stopped permanently after forbidden.
    await act(async () => vi.advanceTimersByTimeAsync(120_000))
    expect(status).toHaveBeenCalledTimes(2)
  })

  it('transitions rapidly from idle to running and relaxes polling to steady-state once live', async () => {
    vi.useFakeTimers()
    const transport = mockAgentScreenTransport({ running: false })
    const status = vi.spyOn(transport, 'status')
    show(transport)

    await act(async () => {})
    expect(status).toHaveBeenCalledTimes(1)

    transport.setRunning(true)
    await act(async () => vi.advanceTimersByTimeAsync(AGENT_SCREEN_ACTIVE_POLL_MS))
    expect(status).toHaveBeenCalledTimes(2)
    expect(chip()).toBe(copy.agentUsing('Luna'))

    // Steady-state live relaxes back to AGENT_SCREEN_STATUS_POLL_MS (12s).
    await act(async () => vi.advanceTimersByTimeAsync(AGENT_SCREEN_STATUS_POLL_MS - 1))
    expect(status).toHaveBeenCalledTimes(2)
    await act(async () => vi.advanceTimersByTimeAsync(1))
    expect(status).toHaveBeenCalledTimes(3)
  })

  it('waits for the agent to start using its screen and offers Start computer to wake it on demand', async () => {
    const transport = mockAgentScreenTransport({ running: false })
    const origObserve = transport.observe.bind(transport)
    const observe = vi.spyOn(transport, 'observe').mockImplementation(async (...args) => {
      transport.setRunning(true)

      return origObserve(...args)
    })

    show(transport)
    expect(await screen.findByText(copy.idle('Luna'))).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: copy.startComputer }))
    await waitFor(() => expect(chip()).toBe(copy.agentUsing('Luna')))
    expect(observe).toHaveBeenCalledOnce()
  })

  it('stays idle without redialing if Start computer returns before the browser is ready', async () => {
    const transport = mockAgentScreenTransport({ running: false })
    const observe = vi.spyOn(transport, 'observe')
    transport.connect = vi.fn(liveChannel)
    show(transport)
    fireEvent.click(await screen.findByRole('button', { name: copy.startComputer }))
    expect(await screen.findByRole('button', { name: copy.startComputer })).toBeTruthy()
    expect(observe).toHaveBeenCalledOnce()
    expect(transport.connect).not.toHaveBeenCalled()
  })

  it('auto-reconnects with a fresh session after a 4401 auth-expired stream close', async () => {
    const transport = mockAgentScreenTransport()
    const channels: ReturnType<typeof liveChannel>[] = []
    transport.connect = () => {
      const ch = liveChannel()
      channels.push(ch)

      return ch
    }
    const observe = vi.spyOn(transport, 'observe')

    show(transport)
    await waitFor(() => expect(rfbMocks.instances).toHaveLength(1))
    expect(observe).toHaveBeenCalledTimes(1)

    // Simulate a 4401 expired-token close from the hub: pane must drop the old session and reconnect fresh.
    await act(async () => {
      channels[0]!.readyState = 3
      channels[0]!.onclose?.({ code: 4401, wasClean: false })
    })

    await waitFor(() => expect(observe).toHaveBeenCalledTimes(2))
    expect(observe).toHaveBeenNthCalledWith(2, binding, undefined)
    await waitFor(() => expect(rfbMocks.instances).toHaveLength(2))
  })

  it.each(['exhausted', 'forbidden', 'unavailable'] as const)('keeps force release reachable after 4401 recovery is %s', async failure => {
    const transport = mockAgentScreenTransport()
    transport.connect = liveChannel
    const forceRelease = vi.spyOn(transport, 'forceRelease')
    const handback = vi.spyOn(transport, 'handback')
    show(transport, '$login-ask')
    await takeControl()
    if (failure !== 'exhausted') {
      vi.spyOn(transport, 'observe').mockRejectedValueOnce(new AgentScreenError(failure))
    }
    for (let i = 0; i < (failure === 'exhausted' ? 3 : 1); i++) {
      const channel = rfbMocks.instances.at(-1)!.channel
      await act(async () => {
        channel.readyState = 3
        channel.onclose?.({ code: 4401, wasClean: false })
      })
    }
    expect(document.querySelector('[data-agent-screen-force]')?.textContent).toBe(copy.handBackForce)
    expect(document.querySelector('[data-agent-screen-retry]')?.textContent).toBe(copy.reconnect)
    const force = document.querySelector('[data-agent-screen-overlay-hand-back="force"]')!
    expect(force?.textContent).toBe(copy.handBackForce)
    fireEvent.click(force)
    await waitFor(() => expect(chip()).toBe(copy.agentWaiting('Luna')))
    expect(forceRelease).toHaveBeenCalledExactlyOnceWith(binding, 1)
    expect(handback).not.toHaveBeenCalled()
  })

  it('honors a force release clicked while the fresh watch session is still opening', async () => {
    const transport = mockAgentScreenTransport()
    transport.connect = liveChannel
    const forceRelease = vi.spyOn(transport, 'forceRelease')
    show(transport)
    await takeControl()
    const observe = transport.observe
    let finish!: () => void
    vi.spyOn(transport, 'observe').mockImplementationOnce((...args) => new Promise(resolve => {
      finish = () => resolve(observe(...args))
    }))
    const channel = rfbMocks.instances.at(-1)!.channel
    await act(async () => {
      channel.readyState = 3
      channel.onclose?.({ code: 4401, wasClean: false })
    })
    fireEvent.click(screen.getByRole('button', { name: copy.handBackForce }))
    expect(forceRelease).not.toHaveBeenCalled()
    await act(async () => finish())
    expect(forceRelease).toHaveBeenCalledExactlyOnceWith(binding, 1)
    expect(chip()).toBe(copy.agentUsing('Luna'))
  })

  it('exposes Hand back in both top bar and error overlay when the RFB stream drops during human control', async () => {
    const transport = mockAgentScreenTransport()
    const channels: ReturnType<typeof liveChannel>[] = []
    transport.connect = () => {
      const ch = liveChannel()
      channels.push(ch)

      return ch
    }
    const release = vi.spyOn(transport, 'release')

    show(transport)
    await waitFor(() => expect(rfbMocks.instances).toHaveLength(1))
    await takeControl()
    const controlChannel = channels.at(-1)!

    // Drop the RFB stream uncleanly while this device holds control.
    act(() => {
      controlChannel.readyState = 3
      controlChannel.onclose?.({ code: 1006, wasClean: false })
    })

    await screen.findByText(copy.streamLost)
    expect(document.querySelector('[data-agent-screen-hand-back]')?.textContent).toBe(copy.handBack)
    const overlayHandBack = document.querySelector('[data-agent-screen-overlay-hand-back="release"]') as HTMLButtonElement
    expect(overlayHandBack?.textContent).toBe(copy.handBack)
    expect(document.querySelector('[data-agent-screen-retry]')?.textContent).toBe(copy.reconnect)

    // Clicking Hand back from the error overlay releases human_has_control and recovers to Watch mode.
    fireEvent.click(overlayHandBack)
    await waitFor(() => expect(release).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(chip()).toBe(copy.agentUsing('Luna')))
    expect(screen.queryByText(copy.streamLost)).toBeNull()
  })

  it('exposes force release in both top bar and error overlay when the stream drops with an external or abandoned human lease', async () => {
    const transport = mockAgentScreenTransport()
    const { viewer } = await transport.observe(binding)
    await transport.acquire(binding, { sessionId: viewer.sessionId, expectedControlRevision: 0 })
    const channels: ReturnType<typeof liveChannel>[] = []
    transport.connect = () => {
      const ch = liveChannel()
      channels.push(ch)

      return ch
    }
    const forceRelease = vi.spyOn(transport, 'forceRelease')

    show(transport)
    await waitFor(() => expect(chip()).toBe(copy.elsewhere))
    await waitFor(() => expect(channels).toHaveLength(1))

    // Drop the RFB stream while another/abandoned human session holds control.
    act(() => {
      channels[0]!.readyState = 3
      channels[0]!.onclose?.({ code: 1006, wasClean: false })
    })

    await screen.findByText(copy.streamLost)
    expect(document.querySelector('[data-agent-screen-force]')?.textContent).toBe(copy.handBackForce)
    const overlayForce = document.querySelector('[data-agent-screen-overlay-hand-back="force"]') as HTMLButtonElement
    expect(overlayForce?.textContent).toBe(copy.handBackForce)
    expect(document.querySelector('[data-agent-screen-retry]')?.textContent).toBe(copy.reconnect)

    // Clicking Hand back (force) from the overlay clears human_has_control and re-attaches in Watch mode.
    fireEvent.click(overlayForce)
    await waitFor(() => expect(forceRelease).toHaveBeenCalledExactlyOnceWith(binding, 1))
    await waitFor(() => expect(chip()).toBe(copy.agentUsing('Luna')))
    expect(screen.queryByText(copy.streamLost)).toBeNull()
  })
})
