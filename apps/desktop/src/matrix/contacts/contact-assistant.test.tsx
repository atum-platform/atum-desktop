import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { I18nProvider } from '@/i18n'

import type { MatrixRoom, MatrixSnapshot, MatrixUiBridge } from '../../../shared/matrix'
import type { ContactAssistantStartResult } from '../../../shared/matrix-assistant-reach'
import type { MatrixContactsBridge, PersonalContact } from '../../../shared/matrix-contacts'
import { contactsDiscoveryReachCopy } from '../contacts-discovery-reach-copy'
import { $matrixHandleDirectoryEnabled, resetMatrixHandlesForTest } from '../person-handles'

import { CONTACT_ASSISTANT_ROOM_WAIT_MS, contactAssistantFailureCopyKey } from './contact-assistant'
import { PersonalContactsDialog, type PersonalContactsDialogStart } from './contacts-dialog'
import { personalContactsCopy } from './copy'
import { createPersonalContactsStore, type PersonalContactsStore } from './store'
import { PersonalContactsProvider, usePersonalContacts } from './use-personal-contacts'

// REQ-CONTACTS-MESSAGE-ASSISTANT-01: "Message their assistant" on a saved contact's card.

const copy = personalContactsCopy('en')
const reach = contactsDiscoveryReachCopy('en')
const owner = '@owner:test'
const linhId = '@linh:test'
const bichId = '@bich:test'
const atumId = '@atum:test'
const assistantRoomId = '!linh-assistant:test'

function snapshot(patch: Partial<MatrixSnapshot> = {}): MatrixSnapshot {
  return {
    state: 'ready',
    identity: { userId: owner, deviceId: 'OWNER' },
    assistant: { userId: atumId, deviceId: 'ATUM' },
    rooms: [],
    messages: [],
    members: [],
    error: null,
    ...patch
  } as MatrixSnapshot
}

function room(id: string, membership: string): MatrixRoom {
  return { id, name: 'Assistant', membership, encrypted: true, direct: false } as MatrixRoom
}

let ids = 0

function contact(matrixUser: string, patch: Partial<PersonalContact> = {}): PersonalContact {
  ids += 1

  return {
    contactId: `00000000-0000-4000-8000-${String(ids).padStart(12, '0')}`,
    subject: { matrixUser, state: 'active' },
    alias: null,
    relationship: null,
    note: null,
    revision: 1,
    createdAt: '2026-12-13T00:00:00Z',
    updatedAt: '2026-12-13T00:00:00Z',
    ...patch
  }
}

async function readyStore(contacts: PersonalContact[]) {
  const bridge = {
    list: vi.fn(async () => ({ outcome: 'ok', bookRevision: 1, contacts })),
    read: vi.fn(async () => ({ outcome: 'unavailable' })),
    save: vi.fn(async () => ({ outcome: 'unavailable' })),
    update: vi.fn(async () => ({ outcome: 'unavailable' })),
    remove: vi.fn(async () => ({ outcome: 'unavailable' }))
  } as unknown as MatrixContactsBridge
  const store = createPersonalContactsStore({ getBridge: () => bridge })
  store.bindAccount({ userId: owner, deviceId: 'OWNER' })
  await store.load()

  return store
}

const command = vi.fn(async (_command: unknown) => null as unknown)
let startContactAssistant: ReturnType<typeof vi.fn<(input: unknown, identity: unknown) => Promise<ContactAssistantStartResult>>>

function install(withStart = true) {
  window.atumMatrix = {
    command,
    assistantReach: {
      read: vi.fn(async () => ({ ok: false, code: 'unsupported' })),
      listBlocks: vi.fn(async () => ({ ok: false, code: 'unsupported' })),
      ...(withStart ? { startContactAssistant } : {})
    }
  } as unknown as MatrixUiBridge
}

beforeEach(() => {
  ids = 0
  command.mockReset()
  command.mockImplementation(async () => null)
  startContactAssistant = vi.fn(async () => ({ ok: true, start: { room: assistantRoomId, state: 'active', reused: false } }))
  install()
  $matrixHandleDirectoryEnabled.set(false)
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  resetMatrixHandlesForTest()
  $matrixHandleDirectoryEnabled.set(true)
})

function LiveDialog(props: {
  onOpenChange(open: boolean): void
  onOpenRoom(roomId: string): void
  start: PersonalContactsDialogStart
  view: MatrixSnapshot
}) {
  const contacts = usePersonalContacts()!

  return (
    <PersonalContactsDialog
      onOpenChange={props.onOpenChange}
      onOpenRoom={props.onOpenRoom}
      open
      snapshot={props.view}
      start={props.start}
      state={contacts.state}
      store={contacts.store}
    />
  )
}

function renderCard(store: PersonalContactsStore, matrixUser = linhId, view = snapshot()) {
  const onOpenRoom = vi.fn()
  const onOpenChange = vi.fn()
  const start: PersonalContactsDialogStart = { view: 'card', matrixUser }

  const tree = (next: MatrixSnapshot) => (
    <I18nProvider configClient={null} initialLocale="en">
      <PersonalContactsProvider identity={view.identity} store={store}>
        <LiveDialog onOpenChange={onOpenChange} onOpenRoom={onOpenRoom} start={start} view={next} />
      </PersonalContactsProvider>
    </I18nProvider>
  )

  const result = render(tree(view))

  return { onOpenRoom, onOpenChange, rerender: (next: MatrixSnapshot) => result.rerender(tree(next)) }
}

const assistantButton = () => screen.queryByRole('button', { name: reach.visitorMessageAssistantAction })

describe('Message their assistant: when it is offered', () => {
  it('appears beside Message for a saved person, on its own row above Edit and Remove', async () => {
    const store = await readyStore([contact(linhId, { alias: 'Linh' })])
    renderCard(store)

    const button = assistantButton()!
    expect(button).toBeTruthy()
    const row = document.querySelector('[data-personal-contact-conversation-actions]')!
    expect(row.contains(button)).toBe(true)
    expect(row.contains(screen.getByRole('button', { name: copy.messageAction }))).toBe(true)
    expect(row.contains(screen.getByRole('button', { name: copy.editAction }))).toBe(false)
  })

  it('is hidden without the bridge call, signed out, for an unavailable account, an ignored person, or one’s own assistant', async () => {
    install(false)
    const store = await readyStore([
      contact(linhId, { alias: 'Linh' }),
      contact(bichId, { alias: 'Bích', subject: { matrixUser: bichId, state: 'unavailable' } }),
      contact(atumId, { alias: 'Atum' })
    ])
    renderCard(store)
    expect(assistantButton()).toBeNull()
    expect(screen.getByRole('button', { name: copy.messageAction })).toBeTruthy()
    cleanup()

    install()
    renderCard(store, linhId, snapshot({ state: 'signed_out' } as Partial<MatrixSnapshot>))
    expect(assistantButton()).toBeNull()
    cleanup()

    renderCard(store, bichId)
    expect(assistantButton()).toBeNull()
    cleanup()

    renderCard(store, linhId, snapshot({ ignoredUsers: [linhId] }))
    expect(assistantButton()).toBeNull()
    cleanup()

    renderCard(store, atumId)
    expect(assistantButton()).toBeNull()
    expect(startContactAssistant).not.toHaveBeenCalled()
  })
})

describe('Message their assistant: starting the chat', () => {
  it('asks once with {ownerMxid} and the account fence, ignoring a second press while pending, and keeps focus', async () => {
    let answer!: (result: ContactAssistantStartResult) => void
    startContactAssistant.mockImplementation(() => new Promise(resolve => (answer = resolve)))
    const store = await readyStore([contact(linhId, { alias: 'Linh' })])
    const { onOpenRoom } = renderCard(store)

    const button = assistantButton()!
    button.focus()
    fireEvent.click(button)
    const pending = await screen.findByRole('button', { name: reach.visitorStartingChat })
    expect(pending.getAttribute('aria-disabled')).toBe('true')
    expect(document.activeElement).toBe(pending)
    fireEvent.click(pending)

    expect(startContactAssistant).toHaveBeenCalledTimes(1)
    expect(startContactAssistant).toHaveBeenCalledWith({ ownerMxid: linhId }, { userId: owner, deviceId: 'OWNER' })

    await act(async () => answer({ ok: false, code: 'denied' }))
    expect(onOpenRoom).not.toHaveBeenCalled()
  })

  it('opens a chat this window already has, closing the dialog', async () => {
    const store = await readyStore([contact(linhId, { alias: 'Linh' })])
    const { onOpenChange, onOpenRoom } = renderCard(store, linhId, snapshot({ rooms: [room(assistantRoomId, 'join')] }))

    fireEvent.click(assistantButton()!)

    await waitFor(() => expect(onOpenRoom).toHaveBeenCalledWith(assistantRoomId))
    expect(onOpenChange).toHaveBeenCalledWith(false)
    expect(command).not.toHaveBeenCalled()
  })

  it('waits for sync to deliver a new invitation, accepts it without selecting, then opens it', async () => {
    const store = await readyStore([contact(linhId, { alias: 'Linh' })])
    const { onOpenRoom, rerender } = renderCard(store)

    fireEvent.click(assistantButton()!)
    await waitFor(() => expect(startContactAssistant).toHaveBeenCalled())
    await act(async () => {})
    expect(onOpenRoom).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: reach.visitorStartingChat })).toBeTruthy()

    rerender(snapshot({ rooms: [room(assistantRoomId, 'invite')] }))

    await waitFor(() => expect(onOpenRoom).toHaveBeenCalledWith(assistantRoomId))
    expect(command).toHaveBeenCalledWith({ kind: 'join', roomId: assistantRoomId, select: false })
    expect(command).toHaveBeenCalledTimes(1)
  })

  it('says the chat is on its way when sync is slow, instead of calling it a failure', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const store = await readyStore([contact(linhId, { alias: 'Linh' })])
    const { onOpenRoom } = renderCard(store)

    fireEvent.click(assistantButton()!)
    await act(async () => {})
    await act(async () => {
      vi.advanceTimersByTime(CONTACT_ASSISTANT_ROOM_WAIT_MS + 1)
    })

    const notice = document.querySelector('[data-personal-contact-assistant-notice]')!
    expect(notice.textContent).toBe(reach.visitorPreparingBody)
    expect(notice.getAttribute('role')).toBe('status')
    expect(onOpenRoom).not.toHaveBeenCalled()
    expect(assistantButton()).toBeTruthy()
  })
})

describe('Message their assistant: refusals never say why', () => {
  it.each([
    ['denied', reach.visitorRefusalUnavailable],
    ['unsupported', reach.visitorRefusalUnavailable],
    ['invalid', reach.visitorRefusalUnavailable],
    ['rate_limited', reach.visitorRateLimited],
    ['unavailable', reach.visitorTemporarilyUnavailableNotice],
    ['disabled', reach.visitorTemporarilyUnavailableNotice],
    ['authentication', reach.visitorTemporarilyUnavailableNotice]
  ] as const)('%s shows one plain line', async (code, text) => {
    startContactAssistant.mockResolvedValue({ ok: false, code })
    const store = await readyStore([contact(linhId, { alias: 'Linh' })])
    const { onOpenRoom } = renderCard(store)

    fireEvent.click(assistantButton()!)

    const notice = await screen.findByRole('alert')
    expect(notice.textContent).toBe(text)
    expect(notice.hasAttribute('data-personal-contact-assistant-notice')).toBe(true)
    expect(onOpenRoom).not.toHaveBeenCalled()
  })

  it('keeps every 403 reason and 404 on the same neutral words', () => {
    expect(contactAssistantFailureCopyKey('denied')).toBe('visitorRefusalUnavailable')
    expect(contactAssistantFailureCopyKey('unsupported')).toBe('visitorRefusalUnavailable')
    expect(reach.visitorRefusalUnavailable).not.toMatch(/block|saved|contact|turn(ed)? off/iu)
  })

  it('clears the notice on retry, and a rejected bridge call is a transient failure', async () => {
    startContactAssistant.mockRejectedValueOnce(new Error('ipc gone'))
    const store = await readyStore([contact(linhId, { alias: 'Linh' })])
    renderCard(store, linhId, snapshot({ rooms: [room(assistantRoomId, 'join')] }))

    fireEvent.click(assistantButton()!)
    expect((await screen.findByRole('alert')).textContent).toBe(reach.visitorTemporarilyUnavailableNotice)

    let answer!: (result: ContactAssistantStartResult) => void
    startContactAssistant.mockImplementation(() => new Promise(resolve => (answer = resolve)))
    fireEvent.click(assistantButton()!)
    expect(screen.queryByRole('alert')).toBeNull()
    await act(async () => answer({ ok: false, code: 'rate_limited', retryAfterSeconds: 30 }))
    expect((await screen.findByRole('alert')).textContent).toBe(reach.visitorRateLimited)
  })
})

describe('Message their assistant: fencing', () => {
  it('drops a late answer after Back to the book', async () => {
    let answer!: (result: ContactAssistantStartResult) => void
    startContactAssistant.mockImplementation(() => new Promise(resolve => (answer = resolve)))
    const store = await readyStore([contact(linhId, { alias: 'Linh' })])
    const { onOpenRoom } = renderCard(store, linhId, snapshot({ rooms: [room(assistantRoomId, 'join')] }))

    fireEvent.click(assistantButton()!)
    fireEvent.click(document.querySelector('[data-personal-contacts-back]')!)
    await act(async () => answer({ ok: true, start: { room: assistantRoomId } }))

    expect(onOpenRoom).not.toHaveBeenCalled()
  })

  it('drops a late answer after an account switch', async () => {
    let answer!: (result: ContactAssistantStartResult) => void
    startContactAssistant.mockImplementation(() => new Promise(resolve => (answer = resolve)))
    const store = await readyStore([contact(linhId, { alias: 'Linh' })])
    const { onOpenRoom, rerender } = renderCard(store, linhId, snapshot({ rooms: [room(assistantRoomId, 'join')] }))

    fireEvent.click(assistantButton()!)
    rerender(snapshot({ identity: { userId: owner, deviceId: 'OTHER' }, rooms: [room(assistantRoomId, 'join')] }))
    await act(async () => answer({ ok: true, start: { room: assistantRoomId } }))

    expect(onOpenRoom).not.toHaveBeenCalled()
  })

  it('drops a late answer after unmount', async () => {
    let answer!: (result: ContactAssistantStartResult) => void
    startContactAssistant.mockImplementation(() => new Promise(resolve => (answer = resolve)))
    const store = await readyStore([contact(linhId, { alias: 'Linh' })])
    const { onOpenRoom } = renderCard(store, linhId, snapshot({ rooms: [room(assistantRoomId, 'join')] }))

    fireEvent.click(assistantButton()!)
    cleanup()
    await act(async () => answer({ ok: true, start: { room: assistantRoomId } }))

    expect(onOpenRoom).not.toHaveBeenCalled()
  })
})
