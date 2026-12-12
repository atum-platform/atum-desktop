import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { I18nProvider } from '@/i18n'

import { DESKTOP_LOCALES } from '../../../shared/desktop-locale'
import type { MatrixAgentView } from '../../../shared/matrix'
import type { ComputerStage, MatrixAgentComputerBridge } from '../../../shared/matrix-agent-computer'
import { computerCopy } from '../../../shared/matrix-agent-computer-copy'
import { matrixAgentScreenText } from '../../../shared/matrix-agent-screen-copy'
import { useMatrixTerminalRead } from '../terminal'

import { MatrixAgentComputerPane } from './computer'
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

  function View({ id, request, transport }: { id: string; request?: string; transport?: AgentScreenTransport }) {
    useMatrixTerminalRead({
      state: 'ready', identity: { userId: '@owner:test', deviceId: 'DEVICE' },
      rooms: [], messages: [], roomId: binding.roomId, error: null,
      terminalRead: request ? { id: request } : undefined
    }, 'scope', null, true)

    return <I18nProvider configClient={null} initialLocale="en">
      <MatrixAgentComputerPane active agent={agent} binding={binding} bridge={bridge} name="Luna"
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

  it('leaves browser takeover and hand-back reachable in the same tab', async () => {
    const f = setup()
    const transport = mockAgentScreenTransport()
    render(<f.View id="$one" transport={transport} />)
    fireEvent.click(screen.getByRole('button', { name: copy.browser }))
    const browser = matrixAgentScreenText('en')
    const take = await screen.findByRole('button', { name: browser.takeOver })
    await waitFor(() => expect((take as HTMLButtonElement).disabled).toBe(false))
    fireEvent.click(take)
    await screen.findByRole('button', { name: browser.handBack })
    fireEvent.click(screen.getByRole('button', { name: copy.terminal }))
    expect(screen.getByText(copy.waiting)).toBeTruthy()
    expect(f.bridge.watch).toHaveBeenCalledOnce()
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
