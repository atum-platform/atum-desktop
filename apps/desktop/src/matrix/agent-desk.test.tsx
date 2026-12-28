import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { I18nProvider, type Locale } from '@/i18n'

import type {
  MatrixAgentView,
  MatrixHermesPrompt,
  MatrixMessage,
  MatrixRoom,
  MatrixSnapshot
} from '../../shared/matrix'
import { matrixAgentDeskCopy } from '../../shared/matrix-agent-desk-copy'
import { matrixAgentScreenText } from '../../shared/matrix-agent-screen-copy'
import type { MatrixReachMac } from '../../shared/matrix-agent-sources'
import { matrixAgentStatusText } from '../../shared/matrix-agent-status-copy'

import { MATRIX_AGENT_CONTROL_RETRY_MS, MatrixAgentDeskNowSection, type MatrixAgentDeskState } from './agent-desk'
import {
  matrixAgentDeskAgent,
  matrixAgentDeskDevices,
  matrixAgentDeskMinutes,
  matrixAgentDeskNow,
  type MatrixAgentDeskNowInput,
  matrixAgentDeskSentFiles,
  matrixAgentDeskSteers
} from './agent-desk-model'
import { $matrixSettingsRequest } from './settings-requests'
import { createMatrixSnapshotStore, MatrixSnapshotStoreProvider } from './snapshot-atoms'
import { MatrixAgentWorking } from './typing-indicator'
import { MatrixWorkbench } from './workbench'

const en = matrixAgentDeskCopy.en
const OWNER = '@owner:test'
const LUNA = '@luna:test'
const ROOM = '!luna:test'

const luna: MatrixAgentView = {
  principal: 'agent-luna',
  userId: LUNA,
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

function message(overrides: Partial<MatrixMessage> & Pick<MatrixMessage, 'id' | 'sender'>): MatrixMessage {
  return {
    body: '',
    timestamp: 1_000,
    own: overrides.sender === OWNER,
    encrypted: true,
    decryptionFailed: false,
    pending: false,
    failed: false,
    attachment: false,
    ...overrides
  }
}

/** The agent's working line (agent-turns/1.3 progress notice), as the chat shows it. */
function progressLine(
  body: string,
  kind: 'todo' | 'device' | 'heartbeat' = 'todo',
  device?: string,
  extra: { phase?: 'working' | 'waiting'; trigger?: 'cron'; schedule?: { job: string; execution: string } } = {}
): MatrixMessage {
  return message({
    id: '$line',
    sender: LUNA,
    body,
    notice: true,
    timestamp: 2_000,
    progress: {
      profile: 'atum.agent-turns/1.3',
      scope: 'owner_private',
      phase: extra.phase ?? 'working',
      kind,
      revision: 1,
      ...(device ? { device } : {}),
      ...(extra.trigger ? { trigger: extra.trigger } : {}),
      ...(extra.schedule ? { schedule: extra.schedule } : {})
    }
  })
}

const approval: MatrixHermesPrompt = {
  id: 'prompt-1',
  kind: 'approval',
  command: 'send quote.xlsx',
  description: '',
  allowOnce: true,
  deadlineAt: Date.now() + 10 * 60_000
}

const macBook: MatrixReachMac = { id: 'mac-1', name: 'MacBook Pro', thisMac: true, state: 'ready' }
const studio: MatrixReachMac = { id: 'mac-2', name: 'Mac Studio', thisMac: false, state: 'offline' }

function base(): MatrixSnapshot {
  return {
    state: 'ready',
    identity: { userId: OWNER, deviceId: 'DEVICE' },
    assistant: { userId: LUNA, deviceId: 'LUNA' },
    roomId: ROOM,
    rooms: [lunaRoom],
    agents: [luna],
    messages: [],
    error: null,
    linkedDocument: null
  }
}

function nowInput(overrides: Partial<MatrixAgentDeskNowInput> = {}): MatrixAgentDeskNowInput {
  return { roomId: ROOM, agentId: LUNA, messages: [], ...overrides }
}

describe('the desk model', () => {
  it('is Free when nothing in the chat says it is working', () => {
    expect(matrixAgentDeskNow(nowInput())).toEqual({ state: 'free' })
  })

  it('is Working from typing, with the working line as its line and steps', () => {
    expect(matrixAgentDeskNow(nowInput({ typing: [LUNA] })).state).toBe('working')

    const now = matrixAgentDeskNow(
      nowInput({ messages: [progressLine('Ordering 40 boxes\n✓ Opened Shopee\n• Filling the order form')] })
    )

    expect(now).toEqual({
      state: 'working',
      since: 2_000,
      line: 'Ordering 40 boxes',
      steps: [
        { done: true, text: 'Opened Shopee' },
        { done: false, text: 'Filling the order form' }
      ]
    })
  })

  it('leaves a heartbeat out of the line: the head already says how long', () => {
    const now = matrixAgentDeskNow(nowInput({ messages: [progressLine('Still working · 4 minutes', 'heartbeat')] }))

    expect(now).toMatchObject({ state: 'working', steps: [] })
    expect(now).not.toHaveProperty('line')
  })

  it('dates Working from the question Stop names', () => {
    const ask = message({ id: '$ask', sender: OWNER, body: 'Order boxes', timestamp: 500 })

    expect(matrixAgentDeskNow(nowInput({ messages: [ask], typing: [LUNA], stopTarget: '$ask' }))).toMatchObject({
      state: 'working',
      since: 500
    })
  })

  it('is Waiting for you while it has an open ask, whatever else it does', () => {
    expect(matrixAgentDeskNow(nowInput({ typing: [LUNA], prompts: [approval] }))).toMatchObject({
      state: 'waiting',
      prompts: [approval]
    })
  })

  it('is On your device when its working line names a device, or its shell is open here', () => {
    expect(
      matrixAgentDeskNow(nowInput({ messages: [progressLine('Getting the invoice', 'device', 'MacBook Pro')] }))
    ).toMatchObject({ state: 'device', device: 'MacBook Pro', line: 'Getting the invoice' })

    const shell = matrixAgentDeskNow(nowInput({ typing: [LUNA], terminalOpen: true }))
    expect(shell.state).toBe('device')
    expect(shell).not.toHaveProperty('device')
    // An open shell alone, with nothing running, is not work.
    expect(matrixAgentDeskNow(nowInput({ terminalOpen: true })).state).toBe('free')
  })

  it('counts whole minutes, and nothing under one', () => {
    expect(matrixAgentDeskMinutes(0, 59_000)).toBeUndefined()
    expect(matrixAgentDeskMinutes(0, 4 * 60_000 + 5_000)).toBe(4)
    expect(matrixAgentDeskMinutes(undefined, 10)).toBeUndefined()
  })

  it('lifts the device in use to the top and keeps this Mac before the others', () => {
    const atRest = matrixAgentDeskDevices([studio, macBook], { state: 'free' })
    expect(atRest.map(each => [each.mac.name, each.inUse])).toEqual([
      ['MacBook Pro', false],
      ['Mac Studio', false]
    ])

    const busy = matrixAgentDeskDevices([macBook, studio], { state: 'device', device: 'Mac Studio', steps: [] })
    expect(busy.map(each => [each.mac.name, each.inUse])).toEqual([
      ['Mac Studio', true],
      ['MacBook Pro', false]
    ])

    // An unnamed device is this Mac (its shell is what said so).
    expect(matrixAgentDeskDevices([studio, macBook], { state: 'device', steps: [] })[0]).toEqual({
      mac: macBook,
      inUse: true
    })
  })

  it('finds the desk only in the owner’s own 1:1 chat with an agent', () => {
    const snapshot = base()
    expect(matrixAgentDeskAgent(snapshot, lunaRoom)).toBe(luna)
    expect(matrixAgentDeskAgent(snapshot, { ...lunaRoom, assistant: false })).toBeUndefined()

    expect(
      matrixAgentDeskAgent(snapshot, { ...lunaRoom, companyChannel: { companyId: 'c', channelId: 'ch' } })
    ).toBeUndefined()

    expect(matrixAgentDeskAgent(snapshot, undefined)).toBeUndefined()
  })
})

const stopTurn = vi.fn(async () => ({ state: 'stopped' }))
const cancelHermes = vi.fn(async () => {})

beforeEach(() => {
  vi.clearAllMocks()
  window.localStorage.clear()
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
      openLink: vi.fn(async () => {}),
      cloudAgent: stopTurn,
      cancelHermes
    }
  })
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  Reflect.deleteProperty(window, 'atumMatrix')
  Reflect.deleteProperty(window, 'atumDevice')
})

function panel(snapshot: MatrixSnapshot, locale: Locale = 'en', deskRequest?: number) {
  return (
    <I18nProvider configClient={null} initialLocale={locale}>
      <MatrixWorkbench
        compact={false}
        deskRequest={deskRequest}
        expanded={false}
        hidden={false}
        motion={{ phase: 'open', rendered: true, finishExit() {} }}
        obstructed={false}
        onClose={() => {}}
        onExpand={() => {}}
        onPercentChange={() => {}}
        percent={50}
        snapshot={snapshot}
        windowControls={null}
      />
    </I18nProvider>
  )
}

function reachMacs(macs: MatrixReachMac[]) {
  Object.assign(window.atumMatrix, {
    agentSources: { read: vi.fn(async () => ({ gates: {}, sources: [], macs })) }
  })
}

describe('the agent tab', () => {
  it('updates Stop on the mounted desk without an account render and ignores a different device in the same room', () => {
    const initial = { ...base(), agents: [{ ...luna, answering: undefined }] }
    const running = { ...initial, hermesActivity: { roomId: ROOM, invocationId: 'inv', state: 'running' as const, text: '', tools: [] } }
    const store = createMatrixSnapshotStore(initial)
    render(<MatrixSnapshotStoreProvider value={store}>{panel(initial)}</MatrixSnapshotStoreProvider>)
    const desk = within(screen.getByRole('region', { name: en.desk('Luna') }))
    const stop = () => desk.queryByRole('button', { name: en.stop })

    expect(stop()).toBeNull()
    act(() => { store.publish(running) })
    expect(store.$account.get()).toBe(initial)
    expect(stop()).toBeTruthy()
    act(() => { store.publish(initial) })
    expect(stop()).toBeNull()
    act(() => { store.publish({ ...running, identity: { userId: OWNER, deviceId: 'OTHER' } }) })
    expect(stop()).toBeNull()
  })

  it('opens on the agent’s own pinned tab, first, with its name; a plain chat keeps the new tab', () => {
    const { unmount } = render(panel(base()))
    const tabs = screen.getAllByRole('tab')
    expect(tabs[0]?.textContent).toContain('Luna')
    expect(tabs[0]?.getAttribute('aria-selected')).toBe('true')
    // Pinned: no close button on it.
    expect(within(tabs[0]!.parentElement!).queryByRole('button', { name: /close/i })).toBeNull()
    expect(screen.getByRole('region', { name: en.desk('Luna') })).toBeTruthy()
    unmount()

    render(panel({ ...base(), rooms: [{ ...lunaRoom, assistant: false, agentPrincipal: undefined }] }))
    expect(screen.queryByRole('region', { name: en.desk('Luna') })).toBeNull()
  })

  it('says nothing about state when idle: no "Free", no Stop, no devices and no files when there are none', async () => {
    render(panel(base()))
    const desk = screen.getByRole('region', { name: en.desk('Luna') })
    expect(desk.querySelector('[data-agent-desk-now]')).toBeNull()
    expect(desk.textContent).not.toContain('Free')
    await act(async () => {})
    expect(within(desk).queryByText(en.devices)).toBeNull()
    expect(within(desk).queryByText(en.sentHere)).toBeNull()
    expect(desk.querySelector('[data-agent-desk-file]')).toBeNull()
    expect(within(desk).queryByRole('button', { name: en.stop })).toBeNull()
  })

  it('Stop while working asks the cloud to stop the turn that answers the open question', async () => {
    const ask = message({ id: '$ask', sender: OWNER, body: 'Order 40 boxes', timestamp: Date.now() - 4 * 60_000 })

    render(
      panel({
        ...base(),
        messages: [ask, progressLine('Ordering 40 boxes\n✓ Opened Shopee\n• Filling the form')],
        typing: [LUNA]
      })
    )

    const desk = screen.getByRole('region', { name: en.desk('Luna') })
    expect(within(desk).getByRole('status').textContent).toBe(`${en.working} · ${en.minutes(4)}`)
    // Native: what Hermes sent, as it sent it. Its line, then its checklist in order (✓ done,
    // • still to do), the same step card the chat draws; nothing picked, folded or renamed.
    expect(desk.querySelector('[data-agent-desk-line]')?.textContent).toBe('Ordering 40 boxes')
    const steps = [...desk.querySelectorAll('[data-agent-desk-steps] li')]
    expect(steps.map(step => [step.textContent, step.hasAttribute('data-done')])).toEqual([
      ['Opened Shopee', true],
      ['Filling the form', false]
    ])
    expect(desk.querySelector('[data-agent-desk-steps] button')).toBeNull()
    // The cloud queues a new message behind the turn: said in a tooltip, not a sentence on the panel.
    expect(within(desk).queryByText(en.queueHint)).toBeNull()
    expect(desk.querySelector('[data-agent-desk-hint="queue"]')?.getAttribute('title')).toBe(en.queueHint)

    fireEvent.click(within(desk).getByRole('button', { name: en.stop }))
    expect(stopTurn).toHaveBeenCalledWith({ action: 'stopTurn', roomId: ROOM, eventId: '$ask' })
    await waitFor(() =>
      expect((within(desk).getByRole('button', { name: en.stop }) as HTMLButtonElement).disabled).toBe(true)
    )
  })

  it('says a message steers the run when the agent runs here, and Stop cancels that run', () => {
    render(
      panel({
        ...base(),
        agents: [{ ...luna, answering: undefined }],
        hermesActivity: { roomId: ROOM, invocationId: 'inv', state: 'running', text: '', tools: [] }
      })
    )

    const desk = screen.getByRole('region', { name: en.desk('Luna') })
    expect(desk.querySelector('[data-agent-desk-hint="steer"]')?.getAttribute('title')).toBe(en.steerHint)
    fireEvent.click(within(desk).getByRole('button', { name: en.stop }))
    expect(cancelHermes).toHaveBeenCalledWith(ROOM)
    expect(stopTurn).not.toHaveBeenCalled()
  })

  it('On your device lifts that device under Now with a Stop for this chat’s turn only, never the device host', async () => {
    // Review P1-2 (2026-11-26): the device host's status says only that SOME grant is live and its Stop
    // fences the whole Mac, so a Stop here would also interrupt another agent using it.
    const deviceStop = vi.fn(async () => ({ stopped: true }))
    Object.assign(window, { atumDevice: { status: vi.fn(async () => ({ active: true })), stop: deviceStop } })
    reachMacs([studio, macBook])
    const ask = message({ id: '$ask', sender: OWNER, body: 'Get the invoice', timestamp: Date.now() })

    render(
      panel({
        ...base(),
        messages: [ask, progressLine('Getting the invoice', 'device', 'MacBook Pro')],
        typing: [LUNA]
      })
    )

    const desk = screen.getByRole('region', { name: en.desk('Luna') })
    expect(within(desk).getByRole('status').textContent).toBe(en.onDevice('MacBook Pro'))

    const inUse = await waitFor(() => {
      const row = desk.querySelector<HTMLElement>('[data-agent-desk-device="in-use"]')
      expect(row).toBeTruthy()

      return row!
    })

    expect(inUse.textContent).toContain('MacBook Pro')
    expect(inUse.textContent).toContain(en.usingNow)

    // The whole section rises right under Now, the device in use first, the rest after it.
    const sections = [...desk.querySelectorAll('[data-agent-desk-now], [data-agent-desk-devices]')]
    expect(sections).toHaveLength(2)
    const rows = [...sections[1]!.querySelectorAll('[data-agent-desk-device]')]
    expect(rows[0]).toBe(inUse)
    expect(rows[1]?.textContent).toContain('Mac Studio')
    expect(within(desk).getAllByText(en.devices)).toHaveLength(1)
    expect(within(desk).getAllByRole('button', { name: en.stop })).toHaveLength(1)
    expect(desk.querySelector('[data-assistant-card-devices]')).toBeNull()
    const fold = sections[1]!.querySelector('button[aria-expanded]')!
    fireEvent.click(fold)
    expect(desk.querySelector('[data-agent-desk-device-stop]')).toBeNull()
    expect(within(desk).getAllByRole('button', { name: en.stop })).toHaveLength(1)
    fireEvent.click(fold)

    // One short link to where a Mac's authority changes (Settings › Devices & Macs › Your Macs); Stop stays here.
    $matrixSettingsRequest.set(null)
    fireEvent.click(sections[1]!.querySelector<HTMLElement>('[data-agent-desk-devices-settings]')!)
    expect($matrixSettingsRequest.get()?.pane).toBe('yourMacs')

    await act(async () => {
      fireEvent.click(desk.querySelector('[data-agent-desk-device-stop]')!)
    })

    expect(stopTurn).toHaveBeenCalledWith({ action: 'stopTurn', roomId: ROOM, eventId: '$ask' })
    await act(async () => { await Promise.resolve() })
    expect(deviceStop).not.toHaveBeenCalled()
  })

  it('leaves this Mac’s device host alone when it is not in use', async () => {
    const deviceStop = vi.fn(async () => ({ stopped: true }))
    Object.assign(window, { atumDevice: { status: vi.fn(async () => ({ active: false })), stop: deviceStop } })
    const ask = message({ id: '$ask', sender: OWNER, body: 'Get the invoice', timestamp: Date.now() })

    render(panel({ ...base(), messages: [ask, progressLine('Getting it', 'device', 'MacBook Pro')], typing: [LUNA] }))

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: en.stop }))
    })

    expect(stopTurn).toHaveBeenCalledTimes(1)
    expect(deviceStop).not.toHaveBeenCalled()
  })

  it('folds the devices at rest into the card’s one Your devices row that opens to their state words, with no Stop', async () => {
    reachMacs([studio, macBook])
    render(panel(base()))
    const desk = screen.getByRole('region', { name: en.desk('Luna') })

    const row = await waitFor(() => {
      const found = desk.querySelector<HTMLElement>('[data-assistant-card-devices]')
      expect(found?.textContent).toContain('2')

      return found!
    })

    expect(desk.querySelector('[data-agent-desk-device]')).toBeNull()
    fireEvent.click(row)

    const rows = await waitFor(() => {
      const found = document.querySelectorAll('[data-assistant-card-devices-popover] [data-agent-desk-device]')
      expect(found).toHaveLength(2)

      return found
    })

    expect(rows[0]?.textContent).toContain('MacBook Pro')
    expect(rows[1]?.getAttribute('data-agent-desk-device')).toBe('offline')
    expect(document.querySelector('[data-assistant-card-devices-popover] [data-agent-desk-device-stop]')).toBeNull()
  })

  it('says it in Vietnamese', () => {
    render(panel({ ...base(), typing: [LUNA] }, 'vi'))
    const vi_ = matrixAgentDeskCopy.vi
    const desk = screen.getByRole('region', { name: vi_.desk('Luna') })
    expect(within(desk).getByRole('status').textContent).toBe(vi_.working)
    expect(desk.querySelector('[data-agent-desk-hint]')?.getAttribute('title')).toBe(vi_.queueHint)
  })
})

/** r2: the desk on native Hermes in the cloud (plan 2026-11-13-agent-side-panel-hermes-cloud). */
describe('the desk on native Hermes in the cloud', () => {
  it('reads a native todo list (all marked lines) as steps with no headline', () => {
    const now = matrixAgentDeskNow(nowInput({ messages: [progressLine('✓ Read the inbox\n• Draft the reply\n• Send it')] }))

    expect(now).toEqual({
      state: 'working',
      since: 2_000,
      steps: [
        { done: true, text: 'Read the inbox' },
        { done: false, text: 'Draft the reply' },
        { done: false, text: 'Send it' }
      ]
    })
  })

  it('is Waiting for you while the native turn waits for your OK, with its own words and no buttons', () => {
    const now = matrixAgentDeskNow(
      nowInput({ messages: [progressLine('Waiting for your OK…', 'device', undefined, { phase: 'waiting' })] })
    )

    expect(now).toEqual({ state: 'waiting', since: 2_000, line: 'Waiting for your OK…', prompts: [] })
  })

  it('says a scheduled (cron) turn is a routine', () => {
    const now = matrixAgentDeskNow(
      nowInput({ messages: [progressLine('Looking it up on the web…', 'todo', undefined, { trigger: 'cron' })] })
    )

    expect(now).toMatchObject({ state: 'working', scheduled: true, line: 'Looking it up on the web…' })
  })

  it('steers on native Hermes (busy input interrupts the turn), queues on the old cloud path', () => {
    expect(matrixAgentDeskSteers({ runtime: 'hermes', running: false })).toBe(true)
    expect(matrixAgentDeskSteers({ running: true })).toBe(true)
    expect(matrixAgentDeskSteers({ running: false })).toBe(false)
  })

  it('lists the files the agent sent in this chat, newest first, never the owner’s or a stranger’s', () => {
    const file = (id: string, sender: string, body: string, timestamp: number, extra: Partial<MatrixMessage> = {}) =>
      message({ id, sender, body, timestamp, attachment: true, ...extra })

    const files = matrixAgentDeskSentFiles(
      [
        file('$f1', LUNA, 'Q4 plan.docx', 1_000, { attachmentSize: 2048 }),
        file('$f2', OWNER, 'Mine.pdf', 2_000),
        file('$f3', '@stranger:test', 'Evil.docx', 3_000),
        file('$f4', LUNA, 'Quote.xlsx', 4_000),
        file('$f5', LUNA, 'Gone.pdf', 5_000, { redacted: true }),
        file('$f6', LUNA, 'Locked.pdf', 6_000, { decryptionFailed: true }),
        message({ id: '$t', sender: LUNA, body: 'Done.', timestamp: 7_000 })
      ],
      LUNA
    )

    expect(files.map(each => [each.id, each.body])).toEqual([
      ['$f4', 'Quote.xlsx'],
      ['$f1', 'Q4 plan.docx']
    ])
  })
})

describe('the agent tab on native Hermes in the cloud', () => {
  const hermes: MatrixAgentView = { ...luna, runtime: 'hermes' }
  const hermesBase = (): MatrixSnapshot => ({ ...base(), agents: [hermes] })

  it('says a message steers the native turn, and Stop goes through the host Stop route', async () => {
    const ask = message({ id: '$ask', sender: OWNER, body: 'Read my inbox', timestamp: Date.now() - 2 * 60_000 })
    render(panel({ ...hermesBase(), messages: [ask, progressLine('Reading…')], typing: [LUNA] }))

    const desk = screen.getByRole('region', { name: en.desk('Luna') })
    expect(desk.querySelector('[data-agent-desk-hint="steer"]')?.getAttribute('title')).toBe(en.steerHint)

    await act(async () => {
      fireEvent.click(within(desk).getByRole('button', { name: en.stop }))
    })

    expect(stopTurn).toHaveBeenCalledWith({ action: 'stopTurn', roomId: ROOM, eventId: '$ask' })
  })

  it('shows the existing Stopped status after an exact schedule Stop is confirmed', async () => {
    const command = window.atumMatrix.command as ReturnType<typeof vi.fn>
    const schedule = { job: 'routine', execution: 'fire' }
    render(panel({ ...hermesBase(), messages: [progressLine('Reading…', 'todo', undefined, { trigger: 'cron', schedule })] }))

    const desk = screen.getByRole('region', { name: en.desk('Luna') })
    expect(within(desk).getByRole('status').textContent?.startsWith(en.routine)).toBe(true)

    await act(async () => {
      fireEvent.click(within(desk).getByRole('button', { name: en.stop }))
    })

    expect(stopTurn).toHaveBeenCalledWith({ action: 'stopSchedule', roomId: ROOM, schedule })
    expect(within(desk).getByText(matrixAgentStatusText('stopped', 'en'))).toBeTruthy()
    expect(command).not.toHaveBeenCalledWith(expect.objectContaining({ kind: 'send', body: '/stop' }))
  })

  it('disables routine Stop for a cron progress event without the native tuple', () => {
    render(panel({ ...hermesBase(), messages: [progressLine('Reading…', 'todo', undefined, { trigger: 'cron' })] }))
    const desk = screen.getByRole('region', { name: en.desk('Luna') })
    const stop = within(desk).getByRole('button', { name: en.stop }) as HTMLButtonElement
    expect(stop.disabled).toBe(true)
  })

  it('shows the existing refusal without success when Shell denies the schedule Stop', async () => {
    stopTurn.mockRejectedValueOnce(new Error('matrix_host_stop_refused'))
    const schedule = { job: 'routine', execution: 'fire' }
    render(panel({ ...hermesBase(), messages: [progressLine('Reading…', 'todo', undefined, { trigger: 'cron', schedule })] }))
    const desk = screen.getByRole('region', { name: en.desk('Luna') })
    const stop = within(desk).getByRole('button', { name: en.stop }) as HTMLButtonElement
    await act(async () => fireEvent.click(stop))
    expect(within(desk).queryByText(matrixAgentStatusText('stopped', 'en'))).toBeNull()
    expect(stop.disabled).toBe(false)
  })

  it('offers Stop while the native turn waits for your OK', () => {
    const ask = message({ id: '$ask', sender: OWNER, body: 'Clean up my Downloads', timestamp: Date.now() })

    render(
      panel({
        ...hermesBase(),
        messages: [ask, progressLine('Waiting for your OK…', 'device', undefined, { phase: 'waiting' })],
        typing: [LUNA]
      })
    )

    const desk = screen.getByRole('region', { name: en.desk('Luna') })
    expect(desk.querySelector('[data-agent-desk-now="waiting"]')).toBeTruthy()
    expect(within(desk).getByText('Waiting for your OK…')).toBeTruthy()
    expect(within(desk).getByRole('button', { name: en.stop })).toBeTruthy()
  })

  it('lists the files it sent in this chat, and Save downloads that event', async () => {
    const command = window.atumMatrix.command as ReturnType<typeof vi.fn>

    render(
      panel({
        ...hermesBase(),
        messages: [message({ id: '$f1', sender: LUNA, body: 'Q4 plan.docx', attachment: true, attachmentSize: 2048 })]
      })
    )

    const desk = screen.getByRole('region', { name: en.desk('Luna') })
    const files = desk.querySelector<HTMLElement>('[data-agent-desk-files]')!
    // Files is a roomy, open list (owner, round 3), under its own heading.
    expect(within(files).getByRole('heading', { name: en.files })).toBeTruthy()
    expect(within(files).getByText('Q4 plan.docx')).toBeTruthy()

    await act(async () => {
      fireEvent.click(within(files).getByRole('button', { name: en.save('Q4 plan.docx') }))
    })

    expect(command).toHaveBeenCalledWith({ kind: 'download', roomId: ROOM, eventId: '$f1' })
  })

  it('hides what its cloud computer cannot share yet: no empty scaffolding', () => {
    render(panel(hermesBase()))
    const desk = screen.getByRole('region', { name: en.desk('Luna') })
    expect(desk.querySelector('[data-agent-desk-pending]')).toBeNull()
    expect(desk.querySelector('[data-agent-desk-memory]')).toBeNull()
    expect(desk.querySelector('[data-agent-desk-up-next]')).toBeNull()
    // No sent files either: Files is absent too, so Free stands alone.
    expect(desk.querySelector('[data-agent-desk-files]')).toBeNull()
  })

  it('clamps long agent text to a few lines with More, and More opens it', () => {
    const tall = vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockImplementation(function (this: HTMLElement) {
      return this.hasAttribute('data-agent-desk-clamp') ? 120 : 0
    })

    const short = vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(function (this: HTMLElement) {
      return this.hasAttribute('data-agent-desk-clamp') ? 60 : 0
    })

    const long = 'Comparing every supplier quote from the last quarter against the new price list. '.repeat(4)
    render(panel({ ...hermesBase(), messages: [progressLine(`• ${long}`)], typing: [LUNA] }))
    const desk = screen.getByRole('region', { name: en.desk('Luna') })
    const live = desk.querySelector<HTMLElement>('[data-agent-desk-steps] [data-agent-desk-clamp]')!
    expect(live.getAttribute('data-agent-desk-clamp')).toBe('closed')

    fireEvent.click(within(desk).getByRole('button', { name: en.more }))
    expect(live.getAttribute('data-agent-desk-clamp')).toBe('open')
    expect(within(desk).getByRole('button', { name: en.less })).toBeTruthy()
    tall.mockRestore()
    short.mockRestore()
  })
})

/** Owner 11-11: no auto-open; the chat's working line gets a Watch button that opens the desk. */
describe('Watch', () => {
  it('the working line offers Watch only when the chat can open the desk, and Watch asks for it', () => {
    const onWatch = vi.fn()
    const line = progressLine('Reading…')

    const { rerender } = render(
      <MatrixAgentWorking id={LUNA} label="Luna is working" line={line} name="Luna" onWatch={onWatch} typing watchLabel={en.watch} />
    )

    fireEvent.click(screen.getByRole('button', { name: en.watch }))
    expect(onWatch).toHaveBeenCalledTimes(1)

    rerender(<MatrixAgentWorking id={LUNA} label="Luna is working" line={line} name="Luna" typing />)
    expect(screen.queryByRole('button', { name: en.watch })).toBeNull()
  })

  it('a desk request brings the agent’s tab back to the front', () => {
    const { rerender } = render(panel(base()))
    fireEvent.click(screen.getByRole('button', { name: 'Open a new workspace tab' }))
    expect(screen.getAllByRole('tab')[0]?.getAttribute('aria-selected')).toBe('false')

    rerender(panel(base(), 'en', 1))
    expect(screen.getAllByRole('tab')[0]?.getAttribute('aria-selected')).toBe('true')
    expect(screen.getByRole('region', { name: en.desk('Luna') })).toBeTruthy()
  })
})

/** Round 3, unified (owner 2026-12-14): one agent panel in the tab strip, its Files list, and its controls. */
describe('round 3: one panel, files and controls', () => {
  const hermesBase = (): MatrixSnapshot => ({ ...base(), agents: [{ ...luna, runtime: 'hermes' }] })

  function deskBridge(answers: Partial<Record<'files' | 'schedule' | 'memory', unknown>>) {
    const read = vi.fn(async (_principal: string, request: { read: string; path?: string }) => {
      const answer = answers[request.read as 'files']

      if (answer === undefined) {
        throw new Error('matrix_host_desk_refused')
      }

      return typeof answer === 'function' ? (answer as (path?: string) => unknown)(request.path) : answer
    })

    Object.assign(window.atumMatrix, { agentDesk: { read } })

    return read
  }

  // Owner 2026-12-14: "two views / two agent cards? Should unify", and the + belongs in the titlebar.
  it('is one agent panel: the card with Now and Files, no address bar, no Controls fold, no More bounce', async () => {
    Object.assign(window.atumMatrix, { consumerBrowser: { prepare: vi.fn(), subscribe: vi.fn(() => () => {}) } })
    render(panel(hermesBase()))
    expect(screen.getAllByRole('region', { name: en.desk('Luna') })).toHaveLength(1)
    const desk = screen.getByRole('region', { name: en.desk('Luna') })
    expect(desk.getAttribute('data-matrix-assistant-info')).toBe('agent-luna')
    expect(desk.querySelectorAll('.atum-card-body[data-placement="panel"]')).toHaveLength(1)
    // The sheet's chrome stays out of the panel: no Done, no Message.
    expect(desk.querySelector('[data-assistant-card-done]')).toBeNull()
    expect(desk.querySelector('[data-assistant-card-message]')).toBeNull()
    // The browser's address bar lives on the new tab (+), not here; no half-card with a More to the full one.
    expect(desk.querySelector('[data-matrix-new-tab-search]')).toBeNull()
    expect(desk.querySelector('[data-agent-desk-controls]')).toBeNull()
    expect(desk.querySelector('.atum-desk-fold-row')).toBeNull()
    expect(within(desk).queryByRole('button', { name: en.allSettings })).toBeNull()
    await act(async () => {})
    // Every control once.
    expect(within(desk).getAllByRole('switch', { name: en.notifications })).toHaveLength(1)
    expect(desk.querySelectorAll('[data-assistant-card-notifications]')).toHaveLength(1)
  })

  it('keeps + in the panel’s titlebar beside the agent’s tab, opens the new tab with it, and comes back to the same panel', () => {
    Object.assign(window.atumMatrix, { consumerBrowser: { prepare: vi.fn(), subscribe: vi.fn(() => () => {}) } })
    render(panel(hermesBase()))
    const desk = screen.getByRole('region', { name: en.desk('Luna') })
    const tablist = screen.getByRole('tablist')
    const add = within(tablist).getByRole('button', { name: 'Open a new workspace tab' })
    // The agent's pinned tab and + both stand outside the part of the strip that scrolls.
    expect(screen.getByRole('tab').closest('[data-atum-workspace-pinned]')).toBeTruthy()
    expect(tablist.querySelector('.overflow-x-auto')).toBeTruthy()
    expect(add.closest('.overflow-x-auto, [data-atum-workspace-pinned]')).toBeNull()
    expect(screen.getAllByRole('tab')).toHaveLength(1)

    fireEvent.click(add)
    const tabs = screen.getAllByRole('tab')
    expect(tabs).toHaveLength(2)
    expect(tabs[1]?.getAttribute('aria-selected')).toBe('true')
    expect(document.querySelector('[data-matrix-new-tab-search]')).toBeTruthy()
    // + stays in the strip on the new tab too.
    expect(within(tablist).getByRole('button', { name: 'Open a new workspace tab' })).toBeTruthy()

    fireEvent.click(tabs[0]!)
    expect(screen.getAllByRole('tab')[0]?.getAttribute('aria-selected')).toBe('true')
    // The same panel, kept mounted: never a second card view.
    expect(screen.getByRole('region', { name: en.desk('Luna') })).toBe(desk)
  })

  it('lists its own files from its computer only when the host sends some, and opens a folder in place', async () => {
    const read = deskBridge({
      files: (path?: string) =>
        path === 'home/reports'
          ? { read: 'files', root: 'home', path: 'reports', rows: [{ name: 'Q4.pdf', kind: 'file', size: 2048, modifiedAt: 1 }], truncated: false }
          : {
              read: 'files',
              root: 'home',
              path: '',
              rows: [
                { name: 'reports', kind: 'folder', size: 0, modifiedAt: 2 },
                { name: 'notes.md', kind: 'file', size: 900, modifiedAt: 1 }
              ],
              truncated: false
            }
    })

    render(panel(hermesBase()))
    const desk = screen.getByRole('region', { name: en.desk('Luna') })

    const files = await waitFor(() => {
      const found = desk.querySelector<HTMLElement>('[data-agent-card-files]')
      expect(found).toBeTruthy()

      return found!
    })

    expect(read).toHaveBeenCalledWith('agent-luna', { read: 'files' })
    expect(within(files).getAllByText(en.onItsComputer).length).toBeGreaterThan(0)
    expect(within(files).getByText('notes.md')).toBeTruthy()

    await act(async () => {
      fireEvent.click(within(files).getByRole('button', { name: 'reports' }))
    })

    expect(read).toHaveBeenCalledWith('agent-luna', { read: 'files', path: 'home/reports' })
    const own = await waitFor(() => {
      const found = desk.querySelector<HTMLElement>('[data-agent-desk-own-files]')
      expect(found && within(found).queryByText('Q4.pdf')).toBeTruthy()

      return found!
    })

    fireEvent.click(within(own).getByRole('button', { name: en.back }))
    await waitFor(() => expect(within(desk.querySelector<HTMLElement>('[data-agent-desk-own-files]')!).getByText('notes.md')).toBeTruthy())
  })

  it('shows nothing of its computer when the host refuses or has no files', async () => {
    deskBridge({ files: { read: 'files', root: 'home', path: '', rows: [], truncated: false } })
    const { unmount } = render(panel(hermesBase()))
    await act(async () => {})
    expect(document.querySelector('[data-agent-desk-own-files]')).toBeNull()
    unmount()

    deskBridge({})
    render(panel(hermesBase()))
    await act(async () => {})
    expect(document.querySelector('[data-agent-desk-own-files]')).toBeNull()
  })

  it('has the agent’s controls: notifications for this chat use the chat’s own mute', async () => {
    const command = window.atumMatrix.command as ReturnType<typeof vi.fn>
    render(panel(hermesBase()))
    const desk = screen.getByRole('region', { name: en.desk('Luna') })
    const row = desk.querySelector<HTMLElement>('[data-assistant-card-notifications]')!
    const notifications = within(row).getByRole('switch', { name: en.notifications })
    expect(notifications.getAttribute('aria-checked')).toBe('true')

    await act(async () => {
      fireEvent.click(notifications)
    })

    expect(command).toHaveBeenCalledWith({ kind: 'mute', roomId: ROOM, muted: true })
  })
})

/** Round 4: Pause / Resume and per-routine on/off through the host agent-control route. */
describe('round 4: pause and routines', () => {
  const hermesBase = (): MatrixSnapshot => ({ ...base(), agents: [{ ...luna, runtime: 'hermes' }] })

  const job = (id: string, name: string, state: 'scheduled' | 'paused', pausedReason?: string | null) => ({
    id,
    name,
    kind: 'cron',
    display: 'Every day at 08:00',
    timezone: 'Asia/Ho_Chi_Minh',
    state,
    nextRunAt: state === 'paused' ? null : '2026-11-14T01:00:00Z',
    lastRunAt: null,
    lastStatus: null,
    expr: '0 8 * * *',
    minutes: null,
    runAt: null,
    // Absent when not given: an older G14 sends no reason at all.
    ...(pausedReason === undefined ? {} : { pausedReason })
  })

  function bridge(jobs: ReturnType<typeof job>[] | undefined, control: (request: unknown) => Promise<unknown>) {
    const read = vi.fn(async (_principal: string, request: { read: string }) => {
      if (request.read !== 'schedule' || !jobs) {
        throw new Error('matrix_host_desk_refused')
      }

      return { read: 'schedule', observedAt: 1, jobs, truncated: false }
    })

    const controlFn = vi.fn(async (_principal: string, request: unknown) => control(request))
    Object.assign(window.atumMatrix, { agentDesk: { read, control: controlFn } })

    return controlFn
  }

  const pauseSwitch = () =>
    within(document.querySelector<HTMLElement>('[data-assistant-card-pause]')!).getByRole('switch', { name: en.pause })

  const readyPauseSwitch = () =>
    waitFor(() => {
      const toggle = pauseSwitch()
      expect(toggle.hasAttribute('disabled')).toBe(false)
      return toggle
    })

  it('offers one Pause switch once its schedule is known, with the meaning as a tooltip only', async () => {
    const jobs = [job('brief', 'Morning brief', 'scheduled')]
    const control = bridge(jobs, async () => {
      jobs[0] = job('brief', 'Morning brief', 'paused', 'owner_pause')
      return { action: 'pause', changed: 1 }
    })
    render(panel(hermesBase()))

    const toggle = await readyPauseSwitch()
    expect(toggle.getAttribute('aria-checked')).toBe('false')
    expect(toggle.closest('[title]')?.getAttribute('title')).toBe(en.pauseHint)
    expect(screen.queryByText(en.pauseHint)).toBeNull()

    await act(async () => {
      fireEvent.click(toggle)
    })

    expect(control).toHaveBeenCalledWith('agent-luna', { action: 'pause' })
    await waitFor(() => expect(pauseSwitch().getAttribute('aria-checked')).toBe('true'))
  })

  it('reads as paused when every routine is paused, and Resume asks to resume', async () => {
    const jobs = [job('brief', 'Morning brief', 'paused', 'owner_pause'), job('off', 'Off by owner', 'paused', 'owner_routine_off')]
    const control = bridge(jobs, async () => {
      jobs[0] = job('brief', 'Morning brief', 'scheduled')
      return { action: 'resume', changed: 1 }
    })
    render(panel(hermesBase()))
    const toggle = await readyPauseSwitch()
    expect(toggle.getAttribute('aria-checked')).toBe('true')

    await act(async () => {
      fireEvent.click(toggle)
    })

    expect(control).toHaveBeenCalledWith('agent-luna', { action: 'resume' })
    await waitFor(() => expect(pauseSwitch().getAttribute('aria-checked')).toBe('false'))
  })

  it('rolls back honestly when the change fails, and says so in one quiet line', async () => {
    bridge([job('brief', 'Morning brief', 'scheduled')], async () => {
      throw new Error('matrix_host_control_refused')
    })

    render(panel(hermesBase()))
    const toggle = await readyPauseSwitch()

    await act(async () => {
      fireEvent.click(toggle)
    })

    await waitFor(() => {
      expect(pauseSwitch().getAttribute('aria-checked')).toBe('false')
      expect(screen.getByText(en.controlFailed)).toBeTruthy()
    })
  })

  it('says its computer is off when the runtime is stopped (409), and changes nothing', async () => {
    bridge([job('brief', 'Morning brief', 'scheduled')], async () => {
      throw new Error('matrix_host_control_stopped')
    })

    render(panel(hermesBase()))
    const toggle = await readyPauseSwitch()

    await act(async () => {
      fireEvent.click(toggle)
    })

    await waitFor(() => {
      expect(pauseSwitch().getAttribute('aria-checked')).toBe('false')
      expect(screen.getByText(en.computerOff)).toBeTruthy()
    })
    expect(screen.queryByText(en.controlFailed)).toBeNull()
  })

  it('keeps Pause waiting, with Try again, while its schedule cannot be read', async () => {
    bridge(undefined, async () => ({ action: 'pause', changed: 0 }))
    render(panel(hermesBase()))
    await waitFor(() => expect(document.querySelector('[data-assistant-card-pause="failed"]')).toBeTruthy())
    expect(pauseSwitch().hasAttribute('disabled')).toBe(true)
    expect(screen.getByText(en.scheduleUnavailable)).toBeTruthy()
    expect(document.querySelector('[data-assistant-card-pause-retry]')).toBeTruthy()
  })

  it('retries once after the shared cooldown when the host is busy, then reads the host state', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    let calls = 0

    const jobs = [job('brief', 'Morning brief', 'scheduled')]
    const control = bridge(jobs, async () => {
      calls++

      if (calls === 1) {
        throw new Error('matrix_host_control_busy')
      }

      jobs[0] = job('brief', 'Morning brief', 'paused', 'owner_pause')
      return { action: 'pause', changed: 1 }
    })

    render(panel(hermesBase()))
    const toggle = await readyPauseSwitch()

    await act(async () => {
      fireEvent.click(toggle)
    })

    expect(pauseSwitch().getAttribute('aria-checked')).toBe('false')

    await act(async () => {
      await vi.advanceTimersByTimeAsync(MATRIX_AGENT_CONTROL_RETRY_MS)
    })

    expect(control).toHaveBeenCalledTimes(2)
    expect(pauseSwitch().getAttribute('aria-checked')).toBe('true')
    expect(screen.queryByText(en.controlFailed)).toBeNull()
    vi.useRealTimers()
  })

  it('clears the pending Pause retry when the agent panel goes away', async () => {
    const control = bridge([job('brief', 'Morning brief', 'scheduled')], async () => {
      throw new Error('matrix_host_control_busy')
    })
    const view = render(panel(hermesBase()))
    const toggle = await readyPauseSwitch()
    vi.useFakeTimers()
    try {
      await act(async () => { fireEvent.click(toggle) })
      expect(vi.getTimerCount()).toBeGreaterThan(0)
      view.unmount()
      expect(vi.getTimerCount()).toBe(0)
      expect(control).toHaveBeenCalledTimes(1)
    } finally {
      vi.useRealTimers()
    }
  })

  it('finds agent-created jobs on focus: Pause waits with nothing scheduled, then switches', async () => {
    const readSchedule = vi.fn()
      .mockResolvedValueOnce({ read: 'schedule', observedAt: 1, jobs: [], truncated: false, remaining: 0 })
      .mockResolvedValue({ read: 'schedule', observedAt: 2, jobs: [job('agent', 'Agent added this', 'scheduled')], truncated: false })
    const read = vi.fn(async (_principal: string, request: { read: string }) => {
      if (request.read === 'schedule') {
        return readSchedule()
      }

      throw new Error('Read unavailable in fixture')
    })
    Object.assign(window.atumMatrix, { agentDesk: { read, control: vi.fn() } })

    render(panel(hermesBase()))
    await waitFor(() => expect(document.querySelector('[data-assistant-card-pause="empty"]')).toBeTruthy())
    expect(pauseSwitch().hasAttribute('disabled')).toBe(true)
    await act(async () => window.dispatchEvent(new Event('focus')))
    await waitFor(() => expect(document.querySelector('[data-assistant-card-pause="running"]')).toBeTruthy())
    expect(pauseSwitch().hasAttribute('disabled')).toBe(false)
    expect(read).toHaveBeenLastCalledWith('agent-luna', { read: 'schedule', summary: true })
  })

  it('moves the switch back when Resume changed nothing (its routines were turned off one by one)', async () => {
    bridge([job('brief', 'Morning brief', 'paused')], async () => ({ action: 'resume', changed: 0 }))
    render(panel(hermesBase()))
    const toggle = await readyPauseSwitch()

    await act(async () => {
      fireEvent.click(toggle)
    })

    await waitFor(() => expect(pauseSwitch().getAttribute('aria-checked')).toBe('true'))
  })

  it('renders a persistent Open computer button on the Agent Card even when idle and running is false', () => {
    const onOpenScreen = vi.fn()
    const idleDesk: MatrixAgentDeskState = {
      name: 'Luna',
      now: { state: 'free' },
      devices: [],
      stop: { available: false, disabled: false, stop() {} },
      deviceInUse: false,
      sent: [],
      steers: false
    }
    const cloudStop = {
      shown: false,
      route: { kind: 'unavailable' as const },
      ready: false,
      requested: false,
      stopping: false,
      refused: false,
      stopped: false,
      dismissedEvents: [],
      awaiting: false,
      stop() {}
    }
    const screenCopy = matrixAgentScreenText('en')

    const { rerender } = render(
      <I18nProvider configClient={null} initialLocale="en">
        <MatrixAgentDeskNowSection cloudStop={cloudStop} desk={idleDesk} onOpenScreen={onOpenScreen} screenRunning={false} />
      </I18nProvider>
    )

    const button = screen.getByRole('button', { name: screenCopy.openComputer })
    expect(button.querySelector('[data-on]')).toBeNull()
    fireEvent.click(button)
    expect(onOpenScreen).toHaveBeenCalledTimes(1)

    rerender(
      <I18nProvider configClient={null} initialLocale="en">
        <MatrixAgentDeskNowSection cloudStop={cloudStop} desk={idleDesk} onOpenScreen={onOpenScreen} screenRunning />
      </I18nProvider>
    )
    expect(screen.getByRole('button', { name: screenCopy.openComputer }).querySelector('[data-on]')).toBeTruthy()
  })
})
