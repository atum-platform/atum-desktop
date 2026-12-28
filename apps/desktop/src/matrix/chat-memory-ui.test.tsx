import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { MatrixUiBridge } from '../../shared/matrix'
import {
  type ChatMemoryPutResult,
  type ChatMemoryRoom,
  type ChatMemoryRoomReadResult,
  findForbiddenChatMemoryTerms,
  type MatrixChatMemoryBridge
} from '../../shared/matrix-chat-memory'

import { chatMemoryCopy } from './chat-memory-copy'
import {
  type ChatMemoryRoomEntry,
  type ChatMemoryStore,
  createChatMemoryStore,
  makeChatMemoryCacheKey,
  projectChatMemoryRoomView
} from './chat-memory-store'
import {
  ChatMemoryComposerHoldNotice,
  ChatMemoryHeaderControl,
  chatMemoryPill,
  ChatMemorySendGuardBanner,
  type ChatMemorySendIntent,
  ChatMemoryThreadStatus,
  resetChatMemoryDialogRequest,
  useChatMemorySendGuard
} from './chat-memory-ui'

const copy = chatMemoryCopy('en')
const ROOM = '!assistant:test'
const OTHER_ROOM = '!other:test'
const OWNER = { userId: '@owner:test', deviceId: 'DEVICE' }
const SECOND_OWNER = { userId: '@second:test', deviceId: 'DEVICE2' }
const ACCOUNT = `${OWNER.userId}\0${OWNER.deviceId}`

function makeRoom(overrides: Partial<ChatMemoryRoom> = {}): ChatMemoryRoom {
  return {
    roomId: ROOM,
    eligible: true,
    capability: { enforced: true },
    state: 'included',
    generation: 0,
    enforcement: 'confirmed',
    knowledgeBase: 'none',
    ...overrides
  }
}

const offRoom = (overrides: Partial<ChatMemoryRoom> = {}) => makeRoom({ generation: 1, ...overrides })

const onRoom = (generation = 2, overrides: Partial<ChatMemoryRoom> = {}) =>
  makeRoom({ state: 'excluded', generation, enforcement: 'confirmed', knowledgeBase: 'purged', ...overrides })

function deferred<T>() {
  let resolve!: (value: T) => void

  const promise = new Promise<T>(yes => {
    resolve = yes
  })

  return { promise, resolve }
}

function fakeBridge(initial: ChatMemoryRoomReadResult = { outcome: 'ok', room: offRoom() }) {
  const readRoom = vi.fn<MatrixChatMemoryBridge['readRoom']>(async () => initial)

  const set = vi.fn<MatrixChatMemoryBridge['set']>(async input => ({
    outcome: 'ok',
    room: input.excluded ? onRoom(input.expectedGeneration + 1) : offRoom({ generation: input.expectedGeneration + 1 })
  }))

  const list = vi.fn<MatrixChatMemoryBridge['list']>(async () => ({ outcome: 'ok', revision: 0, rooms: [] }))

  return { list, readRoom, set } satisfies MatrixChatMemoryBridge
}

let requestCounter = 0

function storeWith(bridge: MatrixChatMemoryBridge | undefined): ChatMemoryStore {
  const store = createChatMemoryStore({
    getBridge: () => bridge,
    generateRequestId: () => {
      requestCounter += 1

      return `00000000-0000-4000-8000-a${String(requestCounter).padStart(11, '0')}`
    }
  })

  store.bindAccount(OWNER)

  return store
}

function installBridge(bridge: MatrixChatMemoryBridge | undefined) {
  window.atumMatrix = (bridge ? { chatMemory: bridge } : {}) as unknown as MatrixUiBridge
}

const settle = () =>
  act(async () => {
    for (let i = 0; i < 6; i += 1) {
      await Promise.resolve()
    }
  })

beforeEach(() => {
  requestCounter = 0
  resetChatMemoryDialogRequest()
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  window.atumMatrix = undefined as unknown as MatrixUiBridge
})

function entry(overrides: Partial<ChatMemoryRoomEntry>): ChatMemoryRoomEntry {
  return {
    cacheKey: makeChatMemoryCacheKey(ACCOUNT, ROOM),
    accountKey: ACCOUNT,
    roomId: ROOM,
    room: null,
    statusUnknown: false,
    appliedSeq: 1,
    inFlightToggle: null,
    pendingRetry: null,
    pendingSendChecks: 0,
    refusal: null,
    lastError: null,
    lastConflictRoom: null,
    lastUpdatedAtMs: 1,
    ...overrides
  }
}

const view = (overrides: Partial<ChatMemoryRoomEntry>) => projectChatMemoryRoomView(ACCOUNT, ROOM, entry(overrides))
const toggle = (targetExcluded: boolean) => ({ targetExcluded, requestId: 'r', expectedGeneration: 1, startedAtMs: 1 })

describe('display states and the §9.2 badge rule', () => {
  const cases: Array<[string, ChatMemoryRoomEntry extends never ? never : Partial<ChatMemoryRoomEntry>, string | null, boolean]> = [
    ['unknown (timeout after a known pause)', { room: onRoom(), statusUnknown: true }, copy.badgeStatusUnknown, false],
    ['off', { room: offRoom() }, null, false],
    ['turning on (PUT in flight)', { room: offRoom(), inFlightToggle: toggle(true) }, copy.badgeTurningOn, false],
    ['turning on (applying)', { room: onRoom(2, { enforcement: 'applying' }) }, copy.badgeTurningOn, false],
    ['on', { room: onRoom() }, copy.badgeActive, true],
    ['turning off (PUT in flight)', { room: onRoom(), inFlightToggle: toggle(false) }, copy.badgeTurningOff, false],
    ['turning off (resuming)', { room: makeRoom({ state: 'resuming', generation: 3 }) }, copy.badgeTurningOff, false],
    ['refused (capability not enforced)', { room: onRoom(2, { capability: { enforced: false } }) }, copy.badgeNotEnforced, false],
    ['refused (PUT refused)', { room: offRoom(), refusal: 'refused' }, copy.badgeNotEnforced, false],
    ['ineligible', { room: makeRoom({ eligible: false, ineligibleReason: 'no_verified_binding' }) }, null, false]
  ]

  it.each(cases)('%s', (_name, overrides, label, active) => {
    const projected = view(overrides)
    const pill = chatMemoryPill(projected, copy)

    expect(pill?.label ?? null).toBe(label)
    expect(pill?.tone === 'active').toBe(active)
    expect(projected.showProtectedBadge).toBe(active)
  })

  it('never shows the active badge for applying, resuming, unenforced capability or unknown', () => {
    for (const overrides of [
      { room: onRoom(2, { enforcement: 'applying' as const }) },
      { room: makeRoom({ state: 'resuming', generation: 3 }) },
      { room: onRoom(2, { capability: { enforced: false } }) },
      { room: onRoom(), statusUnknown: true },
      { room: onRoom(), inFlightToggle: toggle(false) }
    ]) {
      expect(chatMemoryPill(view(overrides), copy)?.label).not.toBe(copy.badgeActive)
    }
  })
})

describe('ChatMemoryHeaderControl', () => {
  it('stays out of the way on hosts without the bridge, and never reads', () => {
    const bridge = fakeBridge()
    installBridge(undefined)
    const store = storeWith(bridge)
    const { container } = render(<ChatMemoryHeaderControl roomId={ROOM} store={store} />)

    expect(container.textContent).toBe('')
    expect(bridge.readRoom).not.toHaveBeenCalled()
  })

  it('shows nothing (and no badge) when the Shell does not serve the endpoint yet', async () => {
    const bridge = fakeBridge({ outcome: 'unknown', reason: 'server_error' })
    installBridge(bridge)
    const store = storeWith(bridge)
    const { container } = render(<ChatMemoryHeaderControl roomId={ROOM} store={store} />)
    await settle()

    expect(bridge.readRoom).toHaveBeenCalledWith(ROOM, OWNER)
    expect(container.textContent).toBe('')
  })

  it('shows "Memory paused" for a confirmed, enforced pause, with its details and knowledge-base line', async () => {
    const bridge = fakeBridge({ outcome: 'ok', room: onRoom() })
    installBridge(bridge)
    const store = storeWith(bridge)
    render(<ChatMemoryHeaderControl roomId={ROOM} store={store} />)

    const pill = await screen.findByRole('button', { name: copy.badgeAccessibilityLabel })
    expect(pill.textContent).toBe(copy.badgeActive)
    fireEvent.click(pill)

    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText(copy.stateOnTitle)).toBeTruthy()
    expect(within(dialog).getByText(copy.stateOnSubtitle)).toBeTruthy()
    expect(within(dialog).getByText(copy.kbStatusPurged)).toBeTruthy()
    expect(within(dialog).getByRole('button', { name: new RegExp(copy.menuResumeAction) })).toBeTruthy()
    expect(within(dialog).queryByRole('button', { name: new RegExp(`^${copy.menuPauseAction}`) })).toBeNull()
  })

  it.each([
    ['applying', onRoom(2, { enforcement: 'applying' }), copy.badgeTurningOn],
    ['resuming', makeRoom({ state: 'resuming', generation: 3 }), copy.badgeTurningOff],
    ['capability not enforced', onRoom(2, { capability: { enforced: false } }), copy.badgeNotEnforced]
  ])('never shows the active badge while %s', async (_name, room, label) => {
    const bridge = fakeBridge({ outcome: 'ok', room })
    installBridge(bridge)
    const store = storeWith(bridge)
    render(<ChatMemoryHeaderControl roomId={ROOM} store={store} />)

    expect(await screen.findByText(label)).toBeTruthy()
    expect(screen.queryByText(copy.badgeActive)).toBeNull()
    expect(screen.queryByRole('button', { name: copy.badgeAccessibilityLabel })).toBeNull()
  })

  it('says "unknown" (never "off") when a known pause can no longer be verified', async () => {
    const bridge = fakeBridge({ outcome: 'ok', room: onRoom() })
    installBridge(bridge)
    const store = storeWith(bridge)
    render(<ChatMemoryHeaderControl roomId={ROOM} store={store} />)
    await screen.findByText(copy.badgeActive)

    bridge.readRoom.mockResolvedValueOnce({ outcome: 'unknown', reason: 'timeout' })
    await act(async () => {
      await store.refreshRoom(ROOM)
    })

    expect(screen.getByText(copy.badgeStatusUnknown)).toBeTruthy()
    expect(screen.queryByText(copy.badgeActive)).toBeNull()
    fireEvent.click(screen.getByText(copy.badgeStatusUnknown))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText(copy.stateUnknownTitle)).toBeTruthy()
    expect(within(dialog).getByText(copy.errorNetworkUnknown)).toBeTruthy()

    bridge.readRoom.mockResolvedValueOnce({ outcome: 'ok', room: onRoom() })
    fireEvent.click(within(dialog).getByRole('button', { name: copy.errorRefreshStatusAction }))
    await waitFor(() => expect(within(dialog).getByText(copy.stateOnTitle)).toBeTruthy())
  })

  it('reports the knowledge-base removal while it runs', async () => {
    const bridge = fakeBridge({ outcome: 'ok', room: onRoom(2, { knowledgeBase: 'reconciling' }) })
    installBridge(bridge)
    const store = storeWith(bridge)
    render(<ChatMemoryHeaderControl roomId={ROOM} store={store} />)
    fireEvent.click(await screen.findByRole('button', { name: copy.badgeAccessibilityLabel }))

    const line = await screen.findByRole('status', { name: copy.kbStatusReconcilingAccessibility })
    expect(line.textContent).toContain(copy.kbStatusReconciling)
    expect(screen.queryByText(copy.kbStatusPurged)).toBeNull()
  })

  it('omits the knowledge-base line when there is nothing to say', async () => {
    const bridge = fakeBridge({ outcome: 'ok', room: offRoom() })
    installBridge(bridge)
    const store = storeWith(bridge)
    render(<ChatMemoryHeaderControl roomId={ROOM} store={store} />)
    fireEvent.click(await screen.findByRole('button', { name: copy.menuViewStatusAction }))

    await screen.findByText(copy.stateOffTitle)
    expect(window.document.querySelector('[data-chat-memory-kb]')).toBeNull()
  })

  it('turns on through the disclosure, once, and shows the status until confirmed', async () => {
    const bridge = fakeBridge({ outcome: 'ok', room: offRoom() })
    const put = deferred<ChatMemoryPutResult>()
    bridge.set.mockImplementationOnce(() => put.promise)
    installBridge(bridge)
    const store = storeWith(bridge)
    render(<ChatMemoryHeaderControl roomId={ROOM} store={store} />)

    fireEvent.click(await screen.findByRole('button', { name: copy.menuViewStatusAction }))
    const details = await screen.findByRole('dialog')
    expect(within(details).getByText(copy.stateOffTitle)).toBeTruthy()
    fireEvent.click(within(details).getByRole('button', { name: new RegExp(`^${copy.menuPauseAction}`) }))

    const disclosure = await screen.findByRole('dialog', { name: copy.turnOnTitle })

    for (const bullet of [
      copy.turnOnBulletNotSaved,
      copy.turnOnBulletExistingKnowledge,
      copy.turnOnBulletKnowledgeBaseRemoved,
      copy.turnOnBulletChatsAndThreads,
      copy.turnOnBulletFilesAndTasks,
      copy.turnOnBulletWaitForConfirmation
    ]) {
      expect(within(disclosure).getByText(bullet)).toBeTruthy()
    }

    const confirm = within(disclosure).getByRole('button', { name: copy.turnOnConfirmAction })
    fireEvent.click(confirm)
    fireEvent.click(confirm)
    await settle()

    expect(bridge.set).toHaveBeenCalledOnce()
    expect(bridge.set).toHaveBeenCalledWith(
      { v: 1, roomId: ROOM, excluded: true, expectedGeneration: 1, requestId: '00000000-0000-4000-8000-a00000000001' },
      OWNER
    )
    expect((within(disclosure).getByRole('button', { name: copy.turnOnConfirmingAction }) as HTMLButtonElement).disabled).toBe(true)
    expect(screen.getByText(copy.badgeTurningOn)).toBeTruthy()
    expect(screen.queryByText(copy.badgeActive)).toBeNull()

    await act(async () => put.resolve({ outcome: 'ok', room: onRoom(2, { enforcement: 'applying', knowledgeBase: 'reconciling' }) }))
    const status = await screen.findByRole('dialog')
    expect(within(status).getByText(copy.stateTurningOnTitle)).toBeTruthy()
    expect(screen.queryByText(copy.badgeActive)).toBeNull()

    bridge.readRoom.mockResolvedValue({ outcome: 'ok', room: onRoom(2) })
    await act(async () => {
      await store.refreshRoom(ROOM)
    })
    expect(within(status).getByText(copy.stateOnTitle)).toBeTruthy()
    // The header pill sits behind the open dialog (inert for assistive tech while it is open).
    expect(window.document.querySelector('[data-chat-memory-pill="active"]')?.getAttribute('aria-label')).toBe(copy.badgeAccessibilityLabel)
  })

  it('turns off through the warning, and drops the badge the moment turning off begins', async () => {
    const bridge = fakeBridge({ outcome: 'ok', room: onRoom(4) })
    const put = deferred<ChatMemoryPutResult>()
    bridge.set.mockImplementationOnce(() => put.promise)
    installBridge(bridge)
    const store = storeWith(bridge)
    render(<ChatMemoryHeaderControl roomId={ROOM} store={store} />)

    fireEvent.click(await screen.findByRole('button', { name: copy.badgeAccessibilityLabel }))
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: new RegExp(copy.menuResumeAction) }))

    const disclosure = await screen.findByRole('dialog', { name: copy.turnOffTitle })
    expect(within(disclosure).getByText(copy.turnOffWarning)).toBeTruthy()
    expect(within(disclosure).getByText(copy.turnOffBulletStartsAgain)).toBeTruthy()
    expect(within(disclosure).getByText(copy.turnOffBulletThreads)).toBeTruthy()
    expect(within(disclosure).getByRole('button', { name: copy.turnOffCancelAction })).toBeTruthy()

    fireEvent.click(within(disclosure).getByRole('button', { name: copy.turnOffConfirmAction }))
    await settle()

    expect(bridge.set).toHaveBeenCalledWith(expect.objectContaining({ excluded: false, expectedGeneration: 4 }), OWNER)
    expect(screen.queryByText(copy.badgeActive)).toBeNull()
    expect(window.document.querySelector('[data-chat-memory-pill]')?.textContent).toBe(copy.badgeTurningOff)

    await act(async () => put.resolve({ outcome: 'ok', room: makeRoom({ state: 'resuming', generation: 5 }) }))
    const status = await screen.findByRole('dialog')
    await waitFor(() => expect(status.querySelector('[data-chat-memory-status]')?.textContent).toContain(copy.stateTurningOffTitle))
    expect(window.document.querySelector('[data-chat-memory-pill]')?.textContent).toBe(copy.badgeTurningOff)
    expect(screen.queryByText(copy.badgeActive)).toBeNull()
  })

  it('says why turning on was refused', async () => {
    const bridge = fakeBridge({ outcome: 'ok', room: offRoom() })
    bridge.set.mockResolvedValueOnce({ outcome: 'enforcement_unavailable' })
    installBridge(bridge)
    const store = storeWith(bridge)
    render(<ChatMemoryHeaderControl roomId={ROOM} store={store} />)

    fireEvent.click(await screen.findByRole('button', { name: copy.menuViewStatusAction }))
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: new RegExp(`^${copy.menuPauseAction}`) }))
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: copy.turnOnConfirmAction }))

    const dialog = await screen.findByRole('dialog')
    await waitFor(() => expect(within(dialog).getByText(copy.stateRefusedTitle)).toBeTruthy())
    expect(within(dialog).getByText(copy.errorEnforcementUnavailable)).toBeTruthy()
    expect(screen.getByText(copy.badgeNotEnforced)).toBeTruthy()
    expect(screen.queryByText(copy.badgeActive)).toBeNull()
  })

  it('explains an ineligible chat without offering the toggle', async () => {
    const bridge = fakeBridge({
      outcome: 'ok',
      room: makeRoom({ eligible: false, ineligibleReason: 'not_personal_assistant_room' })
    })

    installBridge(bridge)
    const store = storeWith(bridge)
    render(<ChatMemoryHeaderControl roomId={ROOM} store={store} />)

    fireEvent.click(await screen.findByRole('button', { name: copy.menuViewStatusAction }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText(copy.stateIneligibleTitle)).toBeTruthy()
    expect(within(dialog).getByText(copy.ineligibleNotPersonalAssistantRoom)).toBeTruthy()
    expect(within(dialog).queryByRole('button', { name: new RegExp(`^${copy.menuPauseAction}`) })).toBeNull()
    expect(within(dialog).queryByRole('button', { name: new RegExp(copy.menuResumeAction) })).toBeNull()
  })

  it('shows how it works with every required disclosure', async () => {
    const bridge = fakeBridge({ outcome: 'ok', room: offRoom() })
    installBridge(bridge)
    const store = storeWith(bridge)
    render(<ChatMemoryHeaderControl roomId={ROOM} store={store} />)

    fireEvent.click(await screen.findByRole('button', { name: copy.menuViewStatusAction }))
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: copy.detailsLearnMoreAction }))
    const info = await screen.findByRole('dialog', { name: copy.infoTitle })

    for (const text of [
      copy.infoBulletTranscriptStays,
      copy.infoBulletEarlierMemoriesStay,
      copy.infoBulletFilesTasksSaved,
      copy.infoBulletWholeChatThreads,
      copy.infoBulletWaitOn,
      copy.infoBulletResumeBoundary
    ]) {
      expect(within(info).getByText(text)).toBeTruthy()
    }

    expect(findForbiddenChatMemoryTerms(info.textContent ?? '')).toEqual([])
  })

  it('drops a disclosure on room change even when the next room is already cached', async () => {
    const bridge = fakeBridge({ outcome: 'ok', room: onRoom() })
    installBridge(bridge)
    const store = storeWith(bridge)
    const { rerender } = render(<ChatMemoryHeaderControl roomId={ROOM} store={store} />)
    fireEvent.click(await screen.findByRole('button', { name: copy.badgeAccessibilityLabel }))
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: new RegExp(copy.menuResumeAction) }))
    expect(screen.getByRole('dialog', { name: copy.turnOffTitle })).toBeTruthy()
    bridge.readRoom.mockResolvedValue({ outcome: 'ok', room: onRoom(3, { roomId: OTHER_ROOM }) })
    await act(async () => { await store.refreshRoom(OTHER_ROOM) })
    rerender(<ChatMemoryHeaderControl roomId={OTHER_ROOM} store={store} />)
    await settle()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(bridge.set).not.toHaveBeenCalled()
  })

  it('closes its dialog on an account switch', async () => {
    const bridge = fakeBridge({ outcome: 'ok', room: onRoom() })
    installBridge(bridge)
    const store = storeWith(bridge)
    render(<ChatMemoryHeaderControl roomId={ROOM} store={store} />)

    fireEvent.click(await screen.findByRole('button', { name: copy.badgeAccessibilityLabel }))
    expect(await screen.findByRole('dialog')).toBeTruthy()

    bridge.readRoom.mockResolvedValue({ outcome: 'unknown', reason: 'timeout' })
    act(() => {
      store.bindAccount(SECOND_OWNER)
    })
    await settle()

    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.queryByText(copy.badgeActive)).toBeNull()
  })
})

describe('ChatMemoryThreadStatus', () => {
  it("mirrors the parent room's status in a thread pane", async () => {
    const bridge = fakeBridge({ outcome: 'ok', room: onRoom() })
    installBridge(bridge)
    const store = storeWith(bridge)
    await store.refreshRoom(ROOM)
    const { rerender } = render(<ChatMemoryThreadStatus roomId={ROOM} store={store} />)

    expect(screen.getByText(copy.badgeActive)).toBeTruthy()

    bridge.readRoom.mockResolvedValue({ outcome: 'ok', room: makeRoom({ state: 'resuming', generation: 3 }) })
    await act(async () => {
      await store.refreshRoom(ROOM)
    })
    rerender(<ChatMemoryThreadStatus roomId={ROOM} store={store} />)
    expect(screen.queryByText(copy.badgeActive)).toBeNull()
    expect(screen.getByText(copy.badgeTurningOff)).toBeTruthy()
  })
})

/** A composer stand-in: the box's words, Send, the hold line and the guard banner, wired like MatrixComposer. */
function Composer({ onSend, roomId = ROOM, store }: { onSend(text: string): void; roomId?: string; store: ChatMemoryStore }) {
  const guard = useChatMemorySendGuard(roomId, store)
  const [draft, setDraft] = useState('the words')

  const submit = async (intent?: ChatMemorySendIntent) => {
    const text = draft

    if (!text.trim()) {
      return
    }

    setDraft('')

    if (guard.heldNow()) {
      setDraft(text)

      return
    }

    const outcome = await guard.check(intent)

    if (outcome === 'release') {
      onSend(text)
    } else if (outcome === 'hold') {
      setDraft(text)
    }
  }

  return (
    <>
      <textarea aria-label="box" onChange={event => setDraft(event.target.value)} value={draft} />
      <button disabled={guard.composerHold !== null} onClick={() => void submit()} type="button">
        send
      </button>
      <ChatMemoryComposerHoldNotice hold={guard.composerHold} />
      <ChatMemorySendGuardBanner guard={guard} onResubmit={intent => void submit(intent)} store={store} />
    </>
  )
}

const box = () => screen.getByRole('textbox', { hidden: true, name: 'box' }) as HTMLTextAreaElement
const banner = () => window.document.querySelector<HTMLElement>('[data-chat-memory-held]')

async function primed(room: ChatMemoryRoom) {
  const bridge = fakeBridge({ outcome: 'ok', room })
  installBridge(bridge)
  const store = storeWith(bridge)
  await store.refreshRoom(ROOM)
  const onSend = vi.fn()
  const utils = render(<Composer onSend={onSend} store={store} />)
  bridge.readRoom.mockClear()

  return { bridge, store, onSend, ...utils }
}

async function send() {
  fireEvent.click(screen.getByRole('button', { name: 'send' }))
  await settle()
}

describe('§9.2 held-send guard', () => {
  it('sends with zero extra requests where memory is not paused', async () => {
    const { bridge, onSend } = await primed(offRoom())
    await send()

    expect(onSend).toHaveBeenCalledWith('the words')
    expect(bridge.readRoom).not.toHaveBeenCalled()
  })

  it('degrades to a normal send on hosts that do not serve the endpoint', async () => {
    const { bridge, onSend } = await primed(offRoom())
    bridge.readRoom.mockResolvedValue({ outcome: 'unknown', reason: 'server_error' })
    await send()

    expect(onSend).toHaveBeenCalledOnce()
    expect(banner()).toBeNull()
  })

  it('releases a protected send only after a fresh read matches', async () => {
    const { bridge, onSend } = await primed(onRoom(2))
    await send()

    expect(bridge.readRoom).toHaveBeenCalledOnce()
    expect(onSend).toHaveBeenCalledWith('the words')
    expect(banner()).toBeNull()
  })

  it('holds the composer and says so while a send is being checked', async () => {
    const { bridge, onSend } = await primed(onRoom(2))
    const read = deferred<ChatMemoryRoomReadResult>()
    bridge.readRoom.mockImplementationOnce(() => read.promise)
    fireEvent.click(screen.getByRole('button', { name: 'send' }))
    await settle()

    expect(screen.getByText(copy.composerCheckingStatus)).toBeTruthy()
    expect((screen.getByRole('button', { name: 'send' }) as HTMLButtonElement).disabled).toBe(true)

    await act(async () => read.resolve({ outcome: 'ok', room: onRoom(2) }))
    await settle()
    expect(onSend).toHaveBeenCalledOnce()
    expect(screen.queryByText(copy.composerCheckingStatus)).toBeNull()
  })

  it('holds when turning off has begun elsewhere, keeps the words, and sends with memory on only when chosen', async () => {
    const { bridge, onSend } = await primed(onRoom(2))
    bridge.readRoom.mockResolvedValue({ outcome: 'ok', room: makeRoom({ state: 'resuming', generation: 3 }) })
    await send()

    expect(onSend).not.toHaveBeenCalled()
    expect(box().value).toBe('the words')
    expect(banner()?.dataset.chatMemoryHeld).toBe('resuming')
    expect(screen.getByText(copy.sendHeldResumingTitle)).toBeTruthy()
    expect(screen.getByText(copy.sendHeldDraftKeptNote)).toBeTruthy()
    expect(screen.queryByText(copy.badgeActive)).toBeNull()

    bridge.readRoom.mockClear()
    fireEvent.click(screen.getByRole('button', { name: copy.sendHeldActionSendUnpaused }))
    await settle()

    expect(onSend).toHaveBeenCalledWith('the words')
    expect(bridge.readRoom).not.toHaveBeenCalled()
  })

  it('holds when memory was resumed elsewhere and offers to pause again, send with memory on, or cancel', async () => {
    const { bridge, onSend } = await primed(onRoom(2))
    bridge.readRoom.mockResolvedValue({ outcome: 'ok', room: offRoom({ generation: 4, resumedAtMs: 1_765_000_000_000 }) })
    await send()

    expect(onSend).not.toHaveBeenCalled()
    expect(screen.getByText(copy.sendHeldNoLongerPausedTitle)).toBeTruthy()
    expect(screen.getByRole('button', { name: copy.sendHeldActionPauseAgain })).toBeTruthy()
    expect(screen.getByRole('button', { name: copy.sendHeldActionSendUnpaused })).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: copy.sendHeldActionCancel }))
    expect(banner()).toBeNull()
    expect(box().value).toBe('the words')
    expect(onSend).not.toHaveBeenCalled()
  })

  it('holds a send whose generation changed, even when paused again (T6.4 g+3), until the owner confirms', async () => {
    const { bridge, onSend } = await primed(onRoom(2))
    bridge.readRoom.mockResolvedValue({ outcome: 'ok', room: onRoom(5) })
    await send()

    expect(onSend).not.toHaveBeenCalled()
    expect(banner()?.dataset.chatMemoryHeld).toBe('generation_changed_still_paused')
    expect(screen.getByText(copy.sendHeldChangedPausedAgainTitle)).toBeTruthy()
    expect(box().value).toBe('the words')

    bridge.readRoom.mockClear()
    fireEvent.click(screen.getByRole('button', { name: copy.sendHeldActionConfirmSendPaused }))
    await settle()

    // The confirmation is checked again against a fresh read at the generation the owner just saw.
    expect(bridge.readRoom).toHaveBeenCalledOnce()
    expect(onSend).toHaveBeenCalledWith('the words')
  })

  it('never turns a retry of an uncertain pause into an unprotected send', async () => {
    const { store, bridge, onSend } = await primed(offRoom())
    bridge.set.mockResolvedValue({ outcome: 'unknown', reason: 'timeout' })
    await act(async () => { await store.turnOn(ROOM) })
    await send()
    bridge.readRoom.mockResolvedValue({ outcome: 'ok', room: offRoom({ generation: 4 }) })
    fireEvent.click(screen.getByRole('button', { name: copy.sendHeldActionRetryCheck }))
    await settle()
    expect(bridge.readRoom).toHaveBeenCalledOnce()
    expect(onSend).not.toHaveBeenCalled()
    expect(box().value).toBe('the words')
  })

  it('does not treat an ordinary second Send as confirmation of a newer pause', async () => {
    const { bridge, onSend } = await primed(onRoom(2))
    bridge.readRoom.mockResolvedValue({ outcome: 'ok', room: onRoom(5) })
    await send()
    await send()
    expect(onSend).not.toHaveBeenCalled()
    expect(screen.getByText(copy.sendHeldChangedPausedAgainTitle)).toBeTruthy()
  })

  it('holds on capability loss and releases on a retried check that matches again', async () => {
    const { bridge, onSend } = await primed(onRoom(2))
    bridge.readRoom.mockResolvedValueOnce({ outcome: 'ok', room: onRoom(2, { capability: { enforced: false } }) })
    await send()

    expect(onSend).not.toHaveBeenCalled()
    expect(screen.getByText(copy.sendHeldCapabilityLostTitle)).toBeTruthy()

    bridge.readRoom.mockResolvedValueOnce({ outcome: 'ok', room: onRoom(2) })
    fireEvent.click(screen.getByRole('button', { name: copy.sendHeldActionRetryCheck }))
    await settle()

    expect(onSend).toHaveBeenCalledWith('the words')
    expect(banner()).toBeNull()
  })

  it('holds on an unknown result (timeout or 5xx), never treating it as "did not apply"', async () => {
    const { bridge, onSend } = await primed(onRoom(2))
    bridge.readRoom.mockResolvedValueOnce({ outcome: 'unknown', reason: 'timeout' })
    await send()

    expect(onSend).not.toHaveBeenCalled()
    expect(screen.getByText(copy.sendHeldUnknownTitle)).toBeTruthy()
    expect(box().value).toBe('the words')

    bridge.readRoom.mockResolvedValueOnce({ outcome: 'unknown', reason: 'server_error' })
    fireEvent.click(screen.getByRole('button', { name: copy.sendHeldActionRetryCheck }))
    await settle()
    expect(onSend).not.toHaveBeenCalled()
    expect(screen.getByText(copy.sendHeldUnknownTitle)).toBeTruthy()

    bridge.readRoom.mockResolvedValueOnce({ outcome: 'ok', room: onRoom(2) })
    fireEvent.click(screen.getByRole('button', { name: copy.sendHeldActionRetryCheck }))
    await settle()
    expect(onSend).toHaveBeenCalledOnce()
  })

  it('holds when the chat is no longer eligible', async () => {
    const { bridge, onSend } = await primed(onRoom(2))
    bridge.readRoom.mockResolvedValueOnce({ outcome: 'ineligible', reason: 'not_joined' })
    await send()

    expect(onSend).not.toHaveBeenCalled()
    expect(screen.getByText(copy.sendHeldIneligibleTitle)).toBeTruthy()
    expect(screen.queryByRole('button', { name: copy.sendHeldActionPauseAgain })).toBeNull()
  })

  it('does not let a "send with memory on" choice ride along with a later message', async () => {
    const { bridge, onSend } = await primed(onRoom(2))
    bridge.readRoom.mockResolvedValue({ outcome: 'ok', room: makeRoom({ state: 'resuming', generation: 3 }) })
    await send()
    fireEvent.change(box(), { target: { value: '' } })
    fireEvent.click(screen.getByRole('button', { name: copy.sendHeldActionSendUnpaused }))
    await settle()
    expect(onSend).not.toHaveBeenCalled()

    // The room is paused again; the next message is checked, not sent on the stale choice.
    bridge.readRoom.mockResolvedValue({ outcome: 'ok', room: onRoom(6) })
    await act(async () => {
      await Promise.resolve()
    })
    fireEvent.change(box(), { target: { value: 'later words' } })
    await send()
    expect(bridge.readRoom).toHaveBeenCalled()
  })

  it('holds the composer while this device turns memory on or off', async () => {
    const { bridge, store, onSend } = await primed(offRoom())
    const put = deferred<ChatMemoryPutResult>()
    bridge.set.mockImplementationOnce(() => put.promise)
    let turning!: Promise<unknown>
    act(() => {
      turning = store.turnOn(ROOM)
    })

    expect(screen.getByText(copy.composerHoldTurningOn)).toBeTruthy()
    expect((screen.getByRole('button', { name: 'send' }) as HTMLButtonElement).disabled).toBe(true)

    await act(async () => {
      put.resolve({ outcome: 'ok', room: onRoom(2, { enforcement: 'applying' }) })
      await turning
    })
    // Still waiting for the server's confirmation.
    expect(screen.getByText(copy.composerHoldTurningOn)).toBeTruthy()

    bridge.readRoom.mockResolvedValue({ outcome: 'ok', room: onRoom(2) })
    await act(async () => {
      await store.refreshRoom(ROOM)
    })
    expect(screen.queryByText(copy.composerHoldTurningOn)).toBeNull()

    const off = deferred<ChatMemoryPutResult>()
    bridge.set.mockImplementationOnce(() => off.promise)
    act(() => {
      turning = store.turnOff(ROOM)
    })
    expect(screen.getByText(copy.composerHoldTurningOff)).toBeTruthy()
    await act(async () => {
      off.resolve({ outcome: 'ok', room: makeRoom({ state: 'resuming', generation: 3 }) })
      await turning
    })
    expect(screen.queryByText(copy.composerHoldTurningOff)).toBeNull()
    expect(onSend).not.toHaveBeenCalled()
  })

  it('clears a held send when the room changes', async () => {
    const { bridge, store, onSend, rerender } = await primed(onRoom(2))
    bridge.readRoom.mockResolvedValue({ outcome: 'ok', room: makeRoom({ state: 'resuming', generation: 3 }) })
    await send()
    expect(banner()).toBeTruthy()

    rerender(<Composer onSend={onSend} roomId={OTHER_ROOM} store={store} />)
    await settle()
    expect(banner()).toBeNull()
  })

  it('clears a held send when the account changes', async () => {
    const { bridge, store } = await primed(onRoom(2))
    bridge.readRoom.mockResolvedValue({ outcome: 'ok', room: makeRoom({ state: 'resuming', generation: 3 }) })
    await send()
    expect(banner()).toBeTruthy()

    act(() => {
      store.bindAccount(SECOND_OWNER)
    })
    await settle()
    expect(banner()).toBeNull()
  })

  it('drops a check that finishes after the room changed', async () => {
    const { bridge, store, onSend, rerender } = await primed(onRoom(2))
    const read = deferred<ChatMemoryRoomReadResult>()
    bridge.readRoom.mockImplementationOnce(() => read.promise)
    fireEvent.click(screen.getByRole('button', { name: 'send' }))
    await settle()

    rerender(<Composer onSend={onSend} roomId={OTHER_ROOM} store={store} />)
    await act(async () => read.resolve({ outcome: 'ok', room: onRoom(2) }))
    await settle()

    expect(onSend).not.toHaveBeenCalled()
    expect(banner()).toBeNull()
  })

  it('drops a protected send when the composer unmounts during authorization', async () => {
    const { bridge, onSend, unmount } = await primed(onRoom(2))
    const read = deferred<ChatMemoryRoomReadResult>()
    bridge.readRoom.mockImplementationOnce(() => read.promise)
    await send()
    expect(bridge.readRoom).toHaveBeenCalledOnce()
    unmount()
    await act(async () => read.resolve({ outcome: 'ok', room: onRoom(2) }))
    expect(onSend).not.toHaveBeenCalled()
  })

  it('never leaks a late hold decision from a previous room into the newly opened room', async () => {
    const { bridge, store, onSend, rerender } = await primed(onRoom(2))
    const read = deferred<ChatMemoryRoomReadResult>()
    bridge.readRoom.mockImplementationOnce(() => read.promise)
    fireEvent.click(screen.getByRole('button', { name: 'send' }))
    await settle()

    // Switch to OTHER_ROOM while ROOM's authorize() is still in flight.
    rerender(<Composer onSend={onSend} roomId={OTHER_ROOM} store={store} />)
    await act(async () => read.resolve({ outcome: 'unknown', reason: 'timeout' }))
    await settle()

    // The late hold from ROOM must not display or block sends in OTHER_ROOM.
    expect(banner()).toBeNull()
    fireEvent.change(box(), { target: { value: 'hello other room' } })
    fireEvent.click(screen.getByRole('button', { name: 'send' }))
    await settle()
    expect(onSend).toHaveBeenCalledWith('hello other room')
  })

  it('opens the turn-on disclosure from "Pause memory again"', async () => {
    const bridge = fakeBridge({ outcome: 'ok', room: onRoom(2) })
    installBridge(bridge)
    const store = storeWith(bridge)
    await store.refreshRoom(ROOM)
    render(
      <>
        <ChatMemoryHeaderControl roomId={ROOM} store={store} />
        <Composer onSend={vi.fn()} store={store} />
      </>
    )
    await settle()

    bridge.readRoom.mockResolvedValue({ outcome: 'ok', room: offRoom({ generation: 4 }) })
    await send()
    fireEvent.click(screen.getByRole('button', { name: copy.sendHeldActionPauseAgain }))

    expect(await screen.findByRole('dialog', { name: copy.turnOnTitle })).toBeTruthy()
    expect(box().value).toBe('the words')
  })

  it('uses no §12 forbidden wording in any held-send banner', async () => {
    const texts: string[] = []

    for (const fresh of [
      { outcome: 'ok', room: makeRoom({ state: 'resuming', generation: 3 }) },
      { outcome: 'ok', room: offRoom({ generation: 4 }) },
      { outcome: 'ok', room: onRoom(5) },
      { outcome: 'ok', room: onRoom(2, { capability: { enforced: false } }) },
      { outcome: 'unknown', reason: 'timeout' },
      { outcome: 'ineligible', reason: 'company_room' }
    ] as ChatMemoryRoomReadResult[]) {
      const { bridge, unmount } = await primed(onRoom(2))
      bridge.readRoom.mockResolvedValue(fresh)
      await send()
      texts.push(banner()?.textContent ?? '')
      unmount()
    }

    expect(texts.every(Boolean)).toBe(true)
    expect(findForbiddenChatMemoryTerms(texts.join('\n'))).toEqual([])
  })
})
