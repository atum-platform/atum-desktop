import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { I18nProvider } from '@/i18n'

import { DESKTOP_LOCALES } from '../../../shared/desktop-locale'
import type { MatrixAgentView } from '../../../shared/matrix'
import type { ComputerStage, MatrixAgentComputerBridge } from '../../../shared/matrix-agent-computer'
import { computerCopy } from '../../../shared/matrix-agent-computer-copy'
import { matrixAgentScreenText } from '../../../shared/matrix-agent-screen-copy'
import { useMatrixTerminalRead } from '../terminal'

import { COMPUTER_TERMINAL_RECONNECT_BACKOFF_MS, MatrixAgentComputerPane } from './computer'
import { mockAgentScreenTransport } from './mock-transport'
import type { AgentScreenTransport } from './transport'

const xterm = vi.hoisted(() => ({ options: vi.fn(), write: vi.fn(), dispose: vi.fn() }))
vi.mock('@xterm/xterm', () => ({ Terminal: class {
  constructor(options: unknown) {xterm.options(options)}
  loadAddon() {}
  open() {}
  write = xterm.write
  dispose = xterm.dispose
} }))
vi.mock('@xterm/addon-fit', () => ({ FitAddon: class { fit() {} } }))

const agent: MatrixAgentView = {
  principal: 'agent', userId: '@agent:test', isDefault: true, ready: true,
  answering: 'cloud', atumModel: true, hermes: 'ready'
}

const binding = { roomId: '!one:test', agentPrincipal: agent.principal }
const copy = computerCopy.en

const complete = {
  state: 'complete', command: 'echo [REDACTED]', output: 'masked output', exitCode: 3, truncated: true
} as const

const respond = vi.fn(async () => {})

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  Object.assign(window, { atumMatrix: { terminals: { respond } } })
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  Reflect.deleteProperty(window, 'atumMatrix')
})

function setup() {
  let change: (clear: boolean) => void
  const read = vi.fn(async (): Promise<ComputerStage> => ({ state: 'waiting' }))

  const bridge: MatrixAgentComputerBridge = {
    watch: vi.fn(async () => true), read, close: vi.fn(),
    subscribe: (_id, listener) => {
      change = listener

      return () => {}
    }
  }

  function View({
    browserFocusRequest,
    id,
    request,
    transport
  }: {
    browserFocusRequest?: number
    id: string
    request?: string
    transport?: AgentScreenTransport
  }) {
    useMatrixTerminalRead({
      state: 'ready', identity: { userId: '@owner:test', deviceId: 'DEVICE' },
      rooms: [], messages: [], roomId: binding.roomId, error: null,
      terminalRead: request ? { id: request } : undefined
    }, 'scope', null, true)

    return <I18nProvider configClient={null} initialLocale="en">
      <MatrixAgentComputerPane active agent={agent} binding={binding} bridge={bridge}
        browserFocusRequest={browserFocusRequest} name="Luna"
        target={{ ...binding, eventId: id, threadId: '' }} transport={transport} />
    </I18nProvider>
  }

  return { View, read, bridge, change: (clear = false) => change(clear) }
}

describe('Computer pane', () => {
  it('keeps a completed step read-only, outside terminal.read, and clears on revocation', async () => {
    const f = setup()
    const view = render(<f.View id="$one" />)
    await waitFor(() => expect(f.read).toHaveBeenCalledOnce())
    f.read.mockResolvedValueOnce({ state: 'running', command: complete.command })
    act(() => f.change())
    await screen.findByText(copy.running)
    expect(screen.getByText(complete.command)).toBeTruthy()
    f.read.mockResolvedValueOnce(complete)
    act(() => f.change())
    await waitFor(() => expect(xterm.write).toHaveBeenCalledWith(complete.output))
    expect(xterm.options).toHaveBeenCalledWith(expect.objectContaining({ disableStdin: true }))
    expect(screen.getByText('Exit code 3')).toBeTruthy()
    expect(screen.getByText(copy.truncated)).toBeTruthy()
    view.rerender(<f.View id="$one" request="request" />)
    await waitFor(() => expect(respond).toHaveBeenCalledWith(binding.roomId, 'request', null))
    f.read.mockResolvedValueOnce({ state: 'unavailable' })
    act(() => f.change(true))
    await screen.findByText(copy.unavailable)
    expect(screen.queryByText(complete.command)).toBeNull()
    expect(xterm.dispose).toHaveBeenCalledOnce()
  })

  it('ignores reads resolving after clear and after the next watched message', async () => {
    const f = setup()
    let resolve!: (stage: ComputerStage) => void
    const delayed = () => new Promise<ComputerStage>(done => {resolve = done})
    f.read.mockImplementationOnce(delayed)
    const view = render(<f.View id="$one" />)
    await waitFor(() => expect(f.read).toHaveBeenCalledOnce())
    f.read.mockResolvedValueOnce({ state: 'unavailable' })
    await act(async () => f.change(true))
    await act(async () => resolve(complete))
    expect(screen.getByText(copy.unavailable)).toBeTruthy()
    f.read.mockImplementationOnce(delayed)
    act(() => f.change())
    view.rerender(<f.View id="$two" />)
    await act(async () => resolve(complete))
    expect(f.bridge.close).toHaveBeenCalledOnce()
    expect(screen.getByText(copy.waiting)).toBeTruthy()
    expect(screen.queryByText(complete.command)).toBeNull()
    expect(xterm.write).not.toHaveBeenCalled()
  })

  it('defaults to Browser with lazy Terminal mounting, and leaves takeover and hand-back reachable in the same tab', async () => {
    const f = setup()
    const transport = mockAgentScreenTransport()
    render(<f.View id="$one" transport={transport} />)

    // Browser is selected by default and ComputerTerminal does NOT dial /v1/activity until clicked.
    expect(screen.getByRole('button', { name: copy.browser }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByRole('button', { name: copy.terminal }).getAttribute('aria-pressed')).toBe('false')
    expect(f.bridge.watch).not.toHaveBeenCalled()

    const browser = matrixAgentScreenText('en')
    const take = await screen.findByRole('button', { name: browser.takeOver })
    await waitFor(() => expect((take as HTMLButtonElement).disabled).toBe(false))
    fireEvent.click(take)
    await screen.findByRole('button', { name: browser.handBack })
    expect(f.bridge.watch).not.toHaveBeenCalled()

    // Explicit click on Terminal lazily mounts ComputerTerminal and dials watch().
    fireEvent.click(screen.getByRole('button', { name: copy.terminal }))
    expect(await screen.findByText(copy.waiting)).toBeTruthy()
    await waitFor(() => expect(f.bridge.watch).toHaveBeenCalledOnce())

    // Returning to Browser unmounts ComputerTerminal and closes its activity socket.
    fireEvent.click(screen.getByRole('button', { name: copy.browser }))
    expect(f.bridge.close).toHaveBeenCalledOnce()
    expect(screen.queryByText(copy.waiting)).toBeNull()
  })

  it('switches to Browser automatically when transport arrives unless the user explicitly chose Terminal', async () => {
    const f = setup()
    const transport = mockAgentScreenTransport()
    const view = render(<f.View id="$one" />)
    await waitFor(() => expect(f.bridge.watch).toHaveBeenCalledTimes(1))

    // Transport becomes available before the user ever clicked Terminal -> show Browser and close Terminal.
    view.rerender(<f.View id="$one" transport={transport} />)
    expect(screen.getByRole('button', { name: copy.browser }).getAttribute('aria-pressed')).toBe('true')
    expect(f.bridge.close).toHaveBeenCalledTimes(1)
    await screen.findByRole('button', { name: matrixAgentScreenText('en').takeOver })

    // User explicitly selects Terminal -> stays on Terminal across rerenders until Browser or browserFocusRequest.
    fireEvent.click(screen.getByRole('button', { name: copy.terminal }))
    await waitFor(() => expect(f.bridge.watch).toHaveBeenCalledTimes(2))
    view.rerender(<f.View id="$one" transport={transport} />)
    expect(screen.getByRole('button', { name: copy.terminal }).getAttribute('aria-pressed')).toBe('true')

    view.rerender(<f.View browserFocusRequest={1} id="$one" transport={transport} />)
    expect(screen.getByRole('button', { name: copy.browser }).getAttribute('aria-pressed')).toBe('true')
    expect(f.bridge.close).toHaveBeenCalledTimes(2)
    await screen.findByRole('button', { name: matrixAgentScreenText('en').takeOver })
  })

  it('auto-reconnects disconnected Terminal with bounded backoff, immediate Reconnect reset, and focus/online recovery', async () => {
    vi.useFakeTimers()
    const f = setup()
    f.read.mockResolvedValue({ state: 'disconnected' })

    const view = render(<f.View id="$one" />)
    await act(async () => {})
    expect(f.bridge.watch).toHaveBeenCalledTimes(1)

    // Reconnect button is immediately clickable (never disabled during backoff).
    const reconnect = screen.getByRole('button', { name: copy.reconnect }) as HTMLButtonElement
    expect(reconnect.disabled).toBe(false)

    // Bounded exponential backoff: 1500 -> 3000 -> 6000 -> 12000 -> 12000 ms.
    const expectedDelays = [...COMPUTER_TERMINAL_RECONNECT_BACKOFF_MS, COMPUTER_TERMINAL_RECONNECT_BACKOFF_MS.at(-1)!]
    let calls = 1
    for (const delay of expectedDelays) {
      await act(async () => vi.advanceTimersByTimeAsync(delay - 1))
      expect(f.bridge.watch).toHaveBeenCalledTimes(calls)
      await act(async () => vi.advanceTimersByTimeAsync(1))
      calls += 1
      expect(f.bridge.watch).toHaveBeenCalledTimes(calls)
    }

    // Manual Reconnect reconnects immediately and resets backoff back to 1500 ms.
    fireEvent.click(screen.getByRole('button', { name: copy.reconnect }))
    await act(async () => {})
    calls += 1
    expect(f.bridge.watch).toHaveBeenCalledTimes(calls)

    await act(async () => vi.advanceTimersByTimeAsync(COMPUTER_TERMINAL_RECONNECT_BACKOFF_MS[0] - 1))
    expect(f.bridge.watch).toHaveBeenCalledTimes(calls)
    await act(async () => vi.advanceTimersByTimeAsync(1))
    calls += 1
    expect(f.bridge.watch).toHaveBeenCalledTimes(calls)

    // Window focus and online events trigger immediate reconnect when disconnected.
    await act(async () => {
      window.dispatchEvent(new Event('focus'))
    })
    calls += 1
    expect(f.bridge.watch).toHaveBeenCalledTimes(calls)

    await act(async () => {
      window.dispatchEvent(new Event('online'))
    })
    calls += 1
    expect(f.bridge.watch).toHaveBeenCalledTimes(calls)

    // Unmount cleans up all timers and focus/online listeners.
    view.unmount()
    await act(async () => {
      window.dispatchEvent(new Event('focus'))
      window.dispatchEvent(new Event('online'))
      await vi.advanceTimersByTimeAsync(60_000)
    })
    expect(f.bridge.watch).toHaveBeenCalledTimes(calls)
  })

  it('includes each locked string in every desktop locale', () => {
    for (const locale of DESKTOP_LOCALES) {
      const words = computerCopy[locale]
      expect(Object.keys(words)).toEqual(Object.keys(copy))
      expect(words.exitCode).toContain('{code}')
      expect(Object.values(words).every(word => word.trim().length > 0)).toBe(true)
    }
  })
})
