import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { I18nProvider } from '@/i18n'

import type { MatrixAgentView, MatrixRoom, MatrixSnapshot } from '../../../shared/matrix'
import { computerCopy } from '../../../shared/matrix-agent-computer-copy'
import { matrixAgentScreenText } from '../../../shared/matrix-agent-screen-copy'
import { MATRIX_ASSISTANT_ROOM_TYPE } from '../../../shared/matrix-assistant-room'
import { MatrixWorkbench } from '../workbench'

import { mockAgentScreenTransport } from './mock-transport'
import type { AgentScreenTransport } from './transport'

const copy = matrixAgentScreenText('en')
const ROOM = '!luna:test'

const luna: MatrixAgentView = {
  principal: 'agent-luna',
  userId: '@luna:test',
  name: 'Luna',
  isDefault: false,
  ready: true,
  hermes: 'ready',
  atumModel: true,
  answering: 'cloud'
}

const lunaRoom: MatrixRoom = {
  id: ROOM,
  name: 'Luna',
  membership: 'join',
  encrypted: true,
  assistant: true,
  agentPrincipal: 'agent-luna'
}

const snapshot: MatrixSnapshot = {
  state: 'ready',
  identity: { userId: '@owner:test', deviceId: 'DEVICE' },
  assistant: { userId: '@luna:test', deviceId: 'LUNA' },
  roomId: ROOM,
  rooms: [lunaRoom],
  agents: [luna],
  messages: [],
  error: null,
  linkedDocument: null
}

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  )
  Object.assign(window, {
    atumMatrix: {
      command: vi.fn(async () => {}),
      previewDocument: vi.fn(),
      closeDocumentPreview: vi.fn(async () => {}),
      openLink: vi.fn(async () => {})
    }
  })
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  Reflect.deleteProperty(window, 'atumMatrix')
})

function panel(
  screenRequest?: number,
  screenTransport?: AgentScreenTransport | null,
  onScreenRequestConsumed?: (serial: number) => void,
  options?: { expanded?: boolean; onExpand?: (value: boolean) => void; screenRunning?: boolean }
) {
  return (
    <I18nProvider configClient={null} initialLocale="en">
      <MatrixWorkbench
        compact={false}
        expanded={options?.expanded ?? false}
        hidden={false}
        motion={{ phase: 'open', rendered: true, finishExit() {} }}
        obstructed={false}
        onClose={() => {}}
        onExpand={options?.onExpand ?? (() => {})}
        onPercentChange={() => {}}
        onScreenRequestConsumed={onScreenRequestConsumed}
        percent={50}
        screenRequest={screenRequest}
        screenRunning={options?.screenRunning}
        screenTransport={screenTransport}
        snapshot={snapshot}
        windowControls={null}
      />
    </I18nProvider>
  )
}

const screenTab = () => screen.queryAllByRole('tab').find(tab => tab.textContent?.includes(computerCopy.en.computer))

describe('the Screen tab', () => {
  it('never appears where this build cannot reach the agent’s screen', () => {
    const view = render(panel())
    view.rerender(panel(1))

    expect(screenTab()).toBeUndefined()
  })

  it('opens beside the agent’s tab on request', async () => {
    const transport = mockAgentScreenTransport()

    const view = render(panel(undefined, transport))
    expect(screenTab()).toBeUndefined()

    view.rerender(panel(1, transport))
    await waitFor(() => expect(screenTab()?.getAttribute('aria-selected')).toBe('true'))

    const tabs = screen.getAllByRole('tab')
    expect(tabs[0]?.textContent).toContain('Luna')
    expect(tabs[1]).toBe(screenTab())

  })

  it('opens when Watch is the click that first mounts the panel, and reports the request consumed', async () => {
    const transport = mockAgentScreenTransport()
    const consumed = vi.fn()

    const view = render(panel(1, transport, consumed))
    await waitFor(() => expect(screenTab()?.getAttribute('aria-selected')).toBe('true'))
    expect(consumed).toHaveBeenCalledWith(1)

    // Once consumed, a fresh mount with no pending request never opens the Screen by itself.
    view.unmount()
    render(panel(undefined, transport, consumed))
    expect(screenTab()).toBeUndefined()
  })

  it('closing the tab (which hands back on the stream) never writes a message', async () => {
    const transport = mockAgentScreenTransport()
    const handback = vi.spyOn(transport, 'handback')
    const view = render(panel(undefined, transport))
    view.rerender(panel(1, transport))

    const takeOver = await screen.findByRole('button', { name: copy.takeOver })
    await waitFor(() => expect((takeOver as HTMLButtonElement).disabled).toBe(false))
    fireEvent.click(takeOver)
    await screen.findByRole('button', { name: copy.handBack })

    fireEvent.click(within(screenTab()!.parentElement!).getByRole('button', { name: /close/i }))

    await waitFor(() => expect(screenTab()).toBeUndefined())
    expect(handback).not.toHaveBeenCalled()
  })

  it('keeps the Screen tab open in Watch mode after Hand Back even if screenTransport flickers undefined', async () => {
    const transport = mockAgentScreenTransport()
    const view = render(panel(1, transport))

    const takeOver = await screen.findByRole('button', { name: copy.takeOver })
    await waitFor(() => expect((takeOver as HTMLButtonElement).disabled).toBe(false))
    fireEvent.click(takeOver)
    const handBack = await screen.findByRole('button', { name: copy.handBack })

    fireEvent.click(handBack)
    await waitFor(() => expect(document.querySelector('[data-agent-screen-chip]')?.textContent).toBe(copy.agentUsing('Luna')))

    // Simulate a transient parent status flicker dropping screenTransport: the open Screen tab must stay mounted.
    view.rerender(panel(undefined, undefined))
    expect(screenTab()?.getAttribute('aria-selected')).toBe('true')
    expect(document.querySelector('[data-agent-screen-chip]')?.textContent).toBe(copy.agentUsing('Luna'))

    // An explicit revocation must remove the stream even though a transient omission did not.
    view.rerender(panel(undefined, null))
    expect(document.querySelector('[data-agent-screen-canvas]')).toBeNull()
    expect(document.querySelector('[data-agent-desk-open-computer]')).toBeNull()
  })

  it('wires the Screen toolbar Expand/Collapse toggle to MatrixWorkbench onExpand', async () => {
    const transport = mockAgentScreenTransport()
    const onExpand = vi.fn()
    const view = render(panel(1, transport, undefined, { expanded: false, onExpand }))

    const expand = await screen.findByRole('button', { name: copy.expand })
    fireEvent.click(expand)
    expect(onExpand).toHaveBeenCalledWith(true)

    view.rerender(panel(1, transport, undefined, { expanded: true, onExpand }))
    const collapse = await screen.findByRole('button', { name: copy.collapse })
    expect(collapse.getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(collapse)
    expect(onExpand).toHaveBeenCalledWith(false)
  })

  it('shows a persistent Open computer button on the Agent Desk even when idle, and opens the Screen tab on click', async () => {
    const transport = mockAgentScreenTransport({ running: false })
    render(panel(undefined, transport, undefined, { screenRunning: false }))

    // Screen tab is NOT auto-opened, yet Open computer is persistently visible on the agent's desk.
    expect(screenTab()).toBeUndefined()
    const openComputer = screen.getByRole('button', { name: copy.openComputer })
    fireEvent.click(openComputer)

    await waitFor(() => expect(screenTab()?.getAttribute('aria-selected')).toBe('true'))
    expect(await screen.findByRole('button', { name: copy.startComputer })).toBeTruthy()
    const add = screen.getByRole('button', { name: 'Open a new workspace tab' })
    fireEvent.click(screen.getByRole('tab', { name: 'Luna' }))
    expect(screen.getByRole('button', { name: copy.openComputer })).toBe(openComputer)
    fireEvent.click(add)
    expect(screen.getByRole('tab', { name: 'New tab' }).getAttribute('aria-selected')).toBe('true')
    expect(screenTab()).toBeTruthy()
  })

  it('defaults the Computer tab to Browser even when screenRunning is false and mounts Terminal lazily', async () => {
    const watch = vi.fn(async () => true)
    const close = vi.fn()
    Object.assign(window.atumMatrix, {
      agentComputer: {
        watch,
        close,
        subscribe: () => () => {},
        read: async () => ({ state: 'waiting' as const })
      }
    })
    const transport = mockAgentScreenTransport({ running: false })
    const snapshotWithAsk: MatrixSnapshot = {
      ...snapshot,
      rooms: [{
        ...lunaRoom,
        roomType: MATRIX_ASSISTANT_ROOM_TYPE,
        participants: [
          { userId: '@owner:test', membership: 'join' },
          { userId: '@luna:test', membership: 'join' }
        ]
      }],
      messages: [{
        id: '$ask-1',
        sender: '@owner:test',
        body: 'Check this',
        own: true,
        timestamp: 1,
        encrypted: true,
        pending: false,
        failed: false,
        attachment: false,
        decryptionFailed: false
      }]
    }

    render(
      <I18nProvider configClient={null} initialLocale="en">
        <MatrixWorkbench
          compact={false}
          expanded={false}
          hidden={false}
          motion={{ phase: 'open', rendered: true, finishExit() {} }}
          obstructed={false}
          onClose={() => {}}
          onExpand={() => {}}
          onPercentChange={() => {}}
          percent={50}
          screenRequest={1}
          screenRunning={false}
          screenTransport={transport}
          snapshot={snapshotWithAsk}
          windowControls={null}
        />
      </I18nProvider>
    )

    await waitFor(() => expect(screenTab()?.getAttribute('aria-selected')).toBe('true'))
    expect(screen.getByRole('button', { name: computerCopy.en.browser }).getAttribute('aria-pressed')).toBe('true')
    expect(await screen.findByRole('button', { name: copy.startComputer })).toBeTruthy()
    expect(watch).not.toHaveBeenCalled()

    // Only clicking Terminal mounts ComputerTerminal and dials watch().
    fireEvent.click(screen.getByRole('button', { name: computerCopy.en.terminal }))
    expect(await screen.findByText(computerCopy.en.waiting)).toBeTruthy()
    await waitFor(() => expect(watch).toHaveBeenCalledOnce())

    // Switching back to Browser closes the terminal activity socket.
    fireEvent.click(screen.getByRole('button', { name: computerCopy.en.browser }))
    expect(close).toHaveBeenCalledOnce()
  })
})
