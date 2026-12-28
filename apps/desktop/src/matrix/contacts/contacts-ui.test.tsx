import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { I18nProvider } from '@/i18n'

import type { MatrixRoom, MatrixSnapshot, MatrixUiBridge } from '../../../shared/matrix'
import type {
  MatrixContactsBridge,
  PersonalContact,
  PersonalContactListResult,
  PersonalContactRemoveResult,
  PersonalContactSaveResult,
  PersonalContactUpdateResult
} from '../../../shared/matrix-contacts'
import { $matrixHandleDirectoryEnabled, $matrixHandles, resetMatrixHandlesForTest } from '../person-handles'

import { PersonalContactChatInfoSection } from './chat-info-section'
import { PersonalContactsDialog, type PersonalContactsDialogStart } from './contacts-dialog'
import { personalContactsCopy } from './copy'
import { PersonalContactsButton } from './entry-points'
import { createPersonalContactsStore, type PersonalContactsStore } from './store'
import { PersonalContactsProvider, usePersonalContacts } from './use-personal-contacts'

const copy = personalContactsCopy('en')
const owner = '@owner:test'
const linhId = '@linh:test'
const bichId = '@bich:test'
const atumId = '@atum:test'

const linhRoom: MatrixRoom = {
  id: '!linh:test',
  name: 'Linh Trần',
  membership: 'join',
  encrypted: true,
  direct: true,
  participants: [
    { userId: owner, membership: 'join' },
    { userId: linhId, membership: 'join' }
  ]
}

const bichRoom: MatrixRoom = {
  ...linhRoom,
  id: '!bich:test',
  name: 'Bích',
  participants: [
    { userId: owner, membership: 'join' },
    { userId: bichId, membership: 'join' }
  ]
}

function snapshot(patch: Partial<MatrixSnapshot> = {}): MatrixSnapshot {
  return {
    state: 'ready',
    identity: { userId: owner, deviceId: 'OWNER' },
    assistant: { userId: atumId, deviceId: 'ATUM' },
    rooms: [linhRoom, bichRoom],
    messages: [],
    members: [],
    error: null,
    ...patch
  } as MatrixSnapshot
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

interface FakeBridge extends MatrixContactsBridge {
  list: ReturnType<typeof vi.fn<MatrixContactsBridge['list']>>
  read: ReturnType<typeof vi.fn<MatrixContactsBridge['read']>>
  save: ReturnType<typeof vi.fn<MatrixContactsBridge['save']>>
  update: ReturnType<typeof vi.fn<MatrixContactsBridge['update']>>
  remove: ReturnType<typeof vi.fn<MatrixContactsBridge['remove']>>
}

function fakeBridge(contacts: PersonalContact[] = [], bookRevision = 3): FakeBridge {
  return {
    list: vi.fn(async (): Promise<PersonalContactListResult> => ({ outcome: 'ok', bookRevision, contacts })),
    read: vi.fn(async () => ({ outcome: 'unavailable' }) as const),
    save: vi.fn(async (): Promise<PersonalContactSaveResult> => ({ outcome: 'unavailable' })),
    update: vi.fn(async (): Promise<PersonalContactUpdateResult> => ({ outcome: 'unavailable' })),
    remove: vi.fn(async (): Promise<PersonalContactRemoveResult> => ({ outcome: 'unavailable' }))
  }
}

const command = vi.fn(async () => null)

beforeEach(() => {
  ids = 0
  command.mockClear()
  window.atumMatrix = { command } as unknown as MatrixUiBridge
  $matrixHandleDirectoryEnabled.set(false)
})

afterEach(() => {
  cleanup()
  resetMatrixHandlesForTest()
  $matrixHandleDirectoryEnabled.set(true)
})

const wrap = (children: ReactNode) => (
  <I18nProvider configClient={null} initialLocale="en">
    {children}
  </I18nProvider>
)

function renderButton(bridge: FakeBridge | undefined, view: MatrixSnapshot = snapshot()) {
  const store = createPersonalContactsStore({ getBridge: () => bridge })
  const onOpenRoom = vi.fn()

  const tree = (next: MatrixSnapshot) =>
    wrap(
      <PersonalContactsProvider identity={next.identity} store={store}>
        <PersonalContactsButton onOpenRoom={onOpenRoom} snapshot={next} />
      </PersonalContactsProvider>
    )

  const result = render(tree(view))

  return { store, onOpenRoom, rerender: (next: MatrixSnapshot) => result.rerender(tree(next)) }
}

const entry = () => screen.queryByRole('button', { name: copy.title })

async function openBook(bridge: FakeBridge, view?: MatrixSnapshot) {
  const rendered = renderButton(bridge, view)
  await waitFor(() => expect(entry()).not.toBeNull())
  fireEvent.click(entry()!)
  const dialog = await screen.findByRole('dialog')

  return { ...rendered, dialog }
}

function renderDialog(store: PersonalContactsStore, start: PersonalContactsDialogStart, view = snapshot()) {
  const onOpenRoom = vi.fn()
  const onOpenChange = vi.fn()

  const tree = () =>
    wrap(
      <PersonalContactsDialog
        onOpenChange={onOpenChange}
        onOpenRoom={onOpenRoom}
        open
        snapshot={view}
        start={start}
        state={store.getState()}
        store={store}
      />
    )

  const result = render(tree())

  return { onOpenRoom, onOpenChange, rerender: () => result.rerender(tree()) }
}

describe('fail-closed entry points', () => {
  it('shows nothing outside a provider', () => {
    render(wrap(<PersonalContactsButton onOpenRoom={vi.fn()} snapshot={snapshot()} />))
    expect(entry()).toBeNull()
  })

  it('stays hidden while the platform flag is OFF (404 → disabled)', async () => {
    const bridge = fakeBridge()
    bridge.list.mockResolvedValue({ outcome: 'not_found' })
    const { store } = renderButton(bridge)

    await waitFor(() => expect(store.getState().status).toBe('disabled'))
    expect(entry()).toBeNull()
  })

  it('stays hidden while the book is loading and when its first load fails', async () => {
    let answer!: (value: PersonalContactListResult) => void
    const bridge = fakeBridge()
    bridge.list.mockReturnValue(new Promise(resolve => (answer = resolve)))
    const { store } = renderButton(bridge)

    expect(store.getState().status).toBe('loading')
    expect(entry()).toBeNull()

    await act(async () => answer({ outcome: 'unavailable' }))
    expect(store.getState().status).toBe('error')
    expect(entry()).toBeNull()
  })

  it('stays hidden with no contacts bridge at all', async () => {
    const { store } = renderButton(undefined)

    await waitFor(() => expect(store.getState().status).toBe('error'))
    expect(entry()).toBeNull()
  })

  it('appears once the book answers, even empty', async () => {
    renderButton(fakeBridge([]))
    await waitFor(() => expect(entry()).not.toBeNull())
  })

  it('hides and closes the dialog when the flag turns OFF on a refresh', async () => {
    const bridge = fakeBridge([contact(linhId, { alias: 'Linh' })])
    const { dialog, store } = await openBook(bridge)
    expect(within(dialog).getByText('Linh')).toBeTruthy()

    bridge.list.mockResolvedValue({ outcome: 'not_found' })
    await act(async () => void (await store.load()))

    expect(entry()).toBeNull()
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })
})

describe('account binding', () => {
  it('rebinds the one store on an account switch and never shows the previous book', async () => {
    const bridge = fakeBridge([contact(linhId, { alias: 'Linh' })])
    const { dialog, rerender, store } = await openBook(bridge)
    expect(within(dialog).getByText('Linh')).toBeTruthy()

    let answer!: (value: PersonalContactListResult) => void
    bridge.list.mockReturnValue(new Promise(resolve => (answer = resolve)))
    rerender(snapshot({ identity: { userId: '@other:test', deviceId: 'OTHER' } }))

    expect(store.getState().owner).toBe('@other:test')
    expect(store.getState().contacts).toEqual([])
    expect(entry()).toBeNull()
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(bridge.list).toHaveBeenLastCalledWith({ userId: '@other:test', deviceId: 'OTHER' })

    await act(async () => answer({ outcome: 'ok', bookRevision: 0, contacts: [] }))
    expect(entry()).not.toBeNull()
  })

  it('unbinds on sign-out', async () => {
    const { rerender, store } = await openBook(fakeBridge([contact(linhId, { alias: 'Linh' })]))

    rerender(snapshot({ identity: undefined }))

    expect(store.getState().owner).toBe('')
    expect(store.getState().contacts).toEqual([])
    expect(entry()).toBeNull()
  })
})

describe('the saved contacts list', () => {
  it('says so plainly when the book is empty', async () => {
    const { dialog } = await openBook(fakeBridge([]))

    expect(within(dialog).getByText(copy.emptyTitle)).toBeTruthy()
    expect(within(dialog).getByText(copy.emptyBody)).toBeTruthy()
    expect(within(dialog).getByText(copy.privateHint)).toBeTruthy()
    expect(within(dialog).getByText('0 contacts')).toBeTruthy()
  })

  it('lists contacts and finds them by name, @handle, relationship or note', async () => {
    $matrixHandles.set({ owner, byUser: { [bichId]: 'bichng' } })

    const { dialog } = await openBook(
      fakeBridge([
        contact(linhId, { alias: 'Linh', relationship: 'Co-founder', note: 'Loves phở' }),
        contact(bichId, { relationship: 'Mom' })
      ])
    )

    expect(within(dialog).getByText('2 contacts')).toBeTruthy()
    // No alias: the name the chat shows, with relationship and @handle under it.
    expect(within(dialog).getByText('Bích')).toBeTruthy()
    expect(within(dialog).getByText('Mom · @bichng')).toBeTruthy()

    const search = within(dialog).getByRole('searchbox', { name: copy.searchPlaceholder })
    const rows = () => [...dialog.querySelectorAll('[data-personal-contact-row]')].map(row => row.getAttribute('data-personal-contact-row'))

    fireEvent.change(search, { target: { value: '@bichng' } })
    expect(rows()).toEqual([bichId])
    fireEvent.change(search, { target: { value: 'co-founder' } })
    expect(rows()).toEqual([linhId])
    fireEvent.change(search, { target: { value: 'pho' } })
    expect(rows()).toEqual([linhId])
    fireEvent.change(search, { target: { value: 'nobody' } })
    expect(rows()).toEqual([])
    expect(within(dialog).getByText(copy.searchEmptyTitle)).toBeTruthy()
    expect(within(dialog).getByText(copy.searchEmptyBody)).toBeTruthy()
  })

  it.each([40, 80])('opens the last of %i contacts from the first mounted list', async count => {
    const height = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) {
      return this.hasAttribute('data-index') ? 52 : 260
    })

    try {
      const people = Array.from({ length: count }, (_, index) =>
        contact(`@person${index}:test`, { alias: `Person ${String(index).padStart(2, '0')}` })
      )

      const { store } = await readyStore(people)
      renderDialog(store, { view: 'list' })
      const list = document.querySelector<HTMLElement>('[data-personal-contacts-list]')!
      const rows = () => list.querySelectorAll('[data-personal-contact-row]')

      if (count > 40) {
        expect(rows().length).toBeLessThan(count)
        const viewport = list.parentElement!
        viewport.scrollTop = count * 52 - 260
        fireEvent.scroll(viewport)
        expect(list.querySelector(`[data-index="${count - 1}"]`)).toBeTruthy()
      } else {
        expect(rows()).toHaveLength(count)
      }

      fireEvent.click(list.querySelector(`[data-personal-contact-row="@person${count - 1}:test"]`)!)
      expect(screen.getByRole('heading', { name: `Person ${count - 1}` })).toBeTruthy()
    } finally {
      height.mockRestore()
    }
  })

  it('keeps the last book on a failed refresh, marked as earlier, with Refresh', async () => {
    const bridge = fakeBridge([contact(linhId, { alias: 'Linh' })])
    const { dialog, store } = await openBook(bridge)

    bridge.list.mockResolvedValueOnce({ outcome: 'unavailable' })
    await act(async () => void (await store.load()))

    expect(store.getState().stale).toBe(true)
    expect(within(dialog).getByText(copy.staleBanner)).toBeTruthy()
    expect(within(dialog).getByText('Linh')).toBeTruthy()

    fireEvent.click(within(dialog).getByRole('button', { name: copy.refreshAction }))
    await waitFor(() => expect(within(dialog).queryByText(copy.staleBanner)).toBeNull())
    expect(bridge.list).toHaveBeenCalledTimes(3)
  })

  it('never shows a failed first load as an empty book', async () => {
    const bridge = fakeBridge()
    bridge.list.mockResolvedValueOnce({ outcome: 'unavailable' })
    const store = createPersonalContactsStore({ getBridge: () => bridge })
    store.bindAccount({ userId: owner, deviceId: 'OWNER' })
    await store.load()

    const { rerender } = renderDialog(store, { view: 'list' })

    expect(screen.getByText(copy.loadFailedTitle)).toBeTruthy()
    expect(screen.getByText(copy.loadFailedBody)).toBeTruthy()
    expect(screen.queryByText(copy.emptyTitle)).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: copy.retryAction }))
    await waitFor(() => expect(store.getState().hasAuthoritativeList).toBe(true))
    rerender()
    expect(screen.getByText(copy.emptyTitle)).toBeTruthy()
  })

  it('says it is loading before the first answer', () => {
    const store = createPersonalContactsStore({ getBridge: () => fakeBridge() })
    store.bindAccount({ userId: owner, deviceId: 'OWNER' })
    renderDialog(store, { view: 'list' })

    expect(screen.getByText(copy.loading)).toBeTruthy()
    expect(screen.queryByText(copy.emptyTitle)).toBeNull()
  })
})

async function readyStore(contacts: PersonalContact[], bridge = fakeBridge(contacts)) {
  const store = createPersonalContactsStore({ getBridge: () => bridge })
  store.bindAccount({ userId: owner, deviceId: 'OWNER' })
  await store.load()

  return { store, bridge }
}

/** A dialog that follows the store, like the entry points do. */
function renderLiveDialog(store: PersonalContactsStore, start: PersonalContactsDialogStart, view = snapshot()) {
  const onOpenRoom = vi.fn()
  const onOpenChange = vi.fn()

  render(
    wrap(
      <PersonalContactsProvider identity={view.identity} store={store}>
        <LiveDialog onOpenChange={onOpenChange} onOpenRoom={onOpenRoom} start={start} view={view} />
      </PersonalContactsProvider>
    )
  )

  return { onOpenRoom, onOpenChange }
}

function LiveDialog({
  onOpenChange,
  onOpenRoom,
  start,
  view
}: {
  onOpenChange(open: boolean): void
  onOpenRoom(roomId: string): void
  start: PersonalContactsDialogStart
  view: MatrixSnapshot
}) {
  // Same source as the entry points: the provider's store and state.
  const contacts = usePersonalContacts()!

  return (
    <PersonalContactsDialog
      onOpenChange={onOpenChange}
      onOpenRoom={onOpenRoom}
      open
      snapshot={view}
      start={start}
      state={contacts.state}
      store={contacts.store}
    />
  )
}

describe('saving someone', () => {
  it('discloses primary assistant reach before saving a new contact', async () => {
    const { bridge, store } = await readyStore([])
    const principal = 'b49abe59-81ab-4f2d-9aa1-d8067ec9ef15'
    const read = vi.fn(async () => ({ ok: true, policy: { supported: true, contactsReach: true } }))
    const listBlocks = vi.fn(async () => ({ ok: true, blocks: [] }))
    window.atumMatrix = { ...window.atumMatrix, assistantReach: { read, listBlocks } } as unknown as MatrixUiBridge

    const view = snapshot({
      agents: [{
        principal, assistantId: '6e6d919b-a274-4b68-843c-cdb4cda7409e', userId: atumId, isDefault: true,
        ready: true, hermes: 'ready', atumModel: true
      }]
    })

    renderLiveDialog(store, { view: 'save', matrixUser: linhId, name: 'Linh Trần' }, view)
    expect(await screen.findByText('Linh Trần will be able to message your assistant.')).toBeTruthy()
    expect(read).toHaveBeenCalledWith(principal, view.identity)
    expect(listBlocks).toHaveBeenCalledWith(principal, view.identity)
    expect(bridge.save).not.toHaveBeenCalled()

    cleanup()
    window.atumMatrix = { ...window.atumMatrix, assistantReach: { read } } as unknown as MatrixUiBridge
    renderLiveDialog(store, { view: 'save', matrixUser: linhId, name: 'Linh Trần' }, view)
    await waitFor(() => expect(read).toHaveBeenCalledTimes(2))
    await act(async () => {})
    expect(screen.queryByText('Linh Trần will be able to message your assistant.')).toBeNull()
  })

  it('suppresses save reach disclosure when the person is persistently blocked, and fails closed on 503/unavailable', async () => {
    const { store } = await readyStore([])
    const principal = 'b49abe59-81ab-4f2d-9aa1-d8067ec9ef15'
    const read = vi.fn(async () => ({ ok: true, policy: { supported: true, contactsReach: true } }))

    const listBlocks = vi.fn(async () => ({
      ok: true,
      blocks: [
        {
          visitorMxid: linhId,
          visitorPrincipal: '1a2b3c4d-5e6f-4a7b-8c9d-a0b1c2d3e4f5',
          blockAllAssistants: true,
          blockedAt: '2026-12-14T01:00:00Z'
        }
      ]
    }))

    window.atumMatrix = { ...window.atumMatrix, assistantReach: { read, listBlocks } } as unknown as MatrixUiBridge

    const view = snapshot({
      agents: [{
        principal, assistantId: '6e6d919b-a274-4b68-843c-cdb4cda7409e', userId: atumId, isDefault: true,
        ready: true, hermes: 'ready', atumModel: true
      }]
    })

    renderLiveDialog(store, { view: 'save', matrixUser: linhId, name: 'Linh Trần' }, view)
    await waitFor(() => expect(listBlocks).toHaveBeenCalledWith(principal, view.identity))
    await act(async () => {})
    expect(screen.queryByText('Linh Trần will be able to message your assistant.')).toBeNull()
    expect(document.querySelector('[data-contact-save-reach]')).toBeNull()

    cleanup()
    listBlocks.mockResolvedValueOnce({ ok: false, code: 'disabled' } as never)
    renderLiveDialog(store, { view: 'save', matrixUser: linhId, name: 'Linh Trần' }, view)
    await waitFor(() => expect(listBlocks).toHaveBeenCalledTimes(2))
    await act(async () => {})
    expect(document.querySelector('[data-contact-save-reach]')).toBeNull()

    cleanup()
    listBlocks.mockResolvedValueOnce({ ok: false, code: 'unavailable' } as never)
    renderLiveDialog(store, { view: 'save', matrixUser: linhId, name: 'Linh Trần' }, view)
    expect(
      await screen.findByText('Couldn’t load assistant reachability settings. Check your connection and refresh.')
    ).toBeTruthy()
    expect(document.querySelector('[data-contact-save-reach]')).toBeNull()
  })

  it('finds a person already talked to, prefills their name, fills a suggestion, and saves', async () => {
    const { bridge, store } = await readyStore([])
    renderLiveDialog(store, { view: 'list' })

    fireEvent.click(await screen.findByRole('button', { name: copy.addAction }))
    expect(screen.getByText(copy.findPersonHint)).toBeTruthy()

    const known = document.querySelector('[data-personal-contacts-known]') as HTMLElement
    const linhRow = known.querySelector(`[data-matrix-person-row="${linhId}"]`) as HTMLElement
    fireEvent.click(within(linhRow).getByRole('button', { name: copy.saveAction }))

    expect((screen.getByLabelText(copy.aliasLabel) as HTMLInputElement).value).toBe('Linh Trần')
    fireEvent.click(screen.getByRole('button', { name: copy.relationshipPreset.colleague }))
    expect((screen.getByLabelText(copy.relationshipLabel) as HTMLInputElement).value).toBe('Colleague')
    // A suggestion only fills the box: the owner's own words win.
    fireEvent.change(screen.getByLabelText(copy.relationshipLabel), { target: { value: 'Colleague  at  Atum ' } })
    fireEvent.change(screen.getByLabelText(copy.noteLabel), { target: { value: ' Met in Đà Nẵng \n\n likes tea ' } })

    bridge.save.mockImplementation(async request => ({
      outcome: 'ok',
      bookRevision: 4,
      contact: contact(linhId, {
        alias: request.alias ?? null,
        relationship: request.relationship ?? null,
        note: request.note ?? null
      })
    }))
    fireEvent.click(screen.getByRole('button', { name: copy.doneAction }))

    await waitFor(() => expect(document.querySelector(`[data-personal-contact-card="${linhId}"]`)).not.toBeNull())
    expect(bridge.save).toHaveBeenCalledWith(
      {
        schemaVersion: 1,
        expectedBookRevision: 3,
        subject: { matrixUser: linhId },
        alias: 'Linh Trần',
        relationship: 'Colleague at Atum',
        note: 'Met in Đà Nẵng\n\nlikes tea'
      },
      { userId: owner, deviceId: 'OWNER' }
    )
    expect(screen.getByText('Colleague at Atum')).toBeTruthy()
  })

  it('refuses invalid fields inline with the locked words, without calling the platform', async () => {
    const { bridge, store } = await readyStore([])
    renderLiveDialog(store, { view: 'save', matrixUser: linhId, name: 'Linh' })

    fireEvent.change(screen.getByLabelText(copy.aliasLabel), { target: { value: 'a'.repeat(121) } })
    fireEvent.change(screen.getByLabelText(copy.relationshipLabel), { target: { value: 'Friend‮' } })
    fireEvent.change(screen.getByLabelText(copy.noteLabel), { target: { value: 'x'.repeat(1001) } })
    fireEvent.click(screen.getByRole('button', { name: copy.doneAction }))

    expect(await screen.findByText(copy.errorAliasTooLong)).toBeTruthy()
    expect(screen.getByText(copy.errorInvalidCharacters)).toBeTruthy()
    expect(screen.getByText(copy.errorNoteTooLong)).toBeTruthy()
    expect(bridge.save).not.toHaveBeenCalled()

    fireEvent.change(screen.getByLabelText(copy.relationshipLabel), { target: { value: 'r'.repeat(65) } })
    fireEvent.click(screen.getByRole('button', { name: copy.doneAction }))
    expect(await screen.findByText(copy.errorRelationshipTooLong)).toBeTruthy()
  })

  it.each([
    [{ outcome: 'limit_reached', limit: 500, bookRevision: 9 } as const, copy.errorLimitReached],
    [{ outcome: 'subject_unavailable' } as const, copy.errorSubjectUnavailable],
    [{ outcome: 'rate_limited', retryAfterSeconds: 30 } as const, copy.errorRateLimited],
    [{ outcome: 'unavailable' } as const, copy.errorUnavailable],
    [{ outcome: 'unauthenticated' } as const, copy.errorReauth]
  ])('says why a save failed: %o', async (result, words) => {
    const { bridge, store } = await readyStore([])
    bridge.save.mockResolvedValue(result)
    renderLiveDialog(store, { view: 'save', matrixUser: linhId, name: 'Linh' })

    fireEvent.click(screen.getByRole('button', { name: copy.doneAction }))

    expect(await screen.findByText(words)).toBeTruthy()
    expect(document.querySelector('[data-personal-contact-editor="save"]')).not.toBeNull()
  })

  it('opens what is there when the person was already saved elsewhere', async () => {
    const { bridge, store } = await readyStore([])
    const current = contact(linhId, { alias: 'Linh from phone' })
    bridge.save.mockResolvedValue({ outcome: 'conflict', scope: 'contact', current, bookRevision: 5 })
    renderLiveDialog(store, { view: 'save', matrixUser: linhId, name: 'Linh' })

    fireEvent.click(screen.getByRole('button', { name: copy.doneAction }))

    expect(await screen.findByText(copy.errorConflictUpdated)).toBeTruthy()
    expect(document.querySelector(`[data-personal-contact-card="${linhId}"]`)).not.toBeNull()
  })

  it('opens the card instead of a second save for someone already saved', async () => {
    const { store } = await readyStore([contact(linhId, { alias: 'Linh' })])
    renderLiveDialog(store, { view: 'save', matrixUser: linhId })

    expect(screen.getByText(copy.alreadySavedNotice)).toBeTruthy()
    expect(document.querySelector(`[data-personal-contact-card="${linhId}"]`)).not.toBeNull()
  })

  it('never offers one’s own assistant as a contact', async () => {
    const { store } = await readyStore([])

    const view = snapshot({
      rooms: [linhRoom, { ...bichRoom, id: '!atum:test', name: 'Atum', participants: [{ userId: owner, membership: 'join' }, { userId: atumId, membership: 'join' }] }]
    })

    renderLiveDialog(store, { view: 'list' }, view)

    fireEvent.click(await screen.findByRole('button', { name: copy.addAction }))
    const known = document.querySelector('[data-personal-contacts-known]') as HTMLElement

    expect(known.querySelector(`[data-matrix-person-row="${atumId}"]`)).toBeNull()
    expect(known.querySelector(`[data-matrix-person-row="${linhId}"]`)).not.toBeNull()
  })
})

describe('a contact card', () => {
  it('shows the saved facts and opens the existing chat on Message', async () => {
    const { store } = await readyStore([contact(linhId, { alias: 'Linh', relationship: 'Friend', note: 'Line one\nLine two' })])
    const { onOpenChange, onOpenRoom } = renderLiveDialog(store, { view: 'card', matrixUser: linhId })

    expect(screen.getByRole('heading', { name: 'Linh' })).toBeTruthy()
    expect(screen.getByText(copy.privateHint)).toBeTruthy()
    expect(screen.getByText('Friend')).toBeTruthy()
    expect(document.querySelector('[data-personal-contact-note]')!.textContent).toBe('Line one\nLine two')

    fireEvent.click(screen.getByRole('button', { name: copy.messageAction }))
    expect(onOpenChange).toHaveBeenCalledWith(false)
    expect(onOpenRoom).toHaveBeenCalledWith(linhRoom.id)
  })

  it('starts a chat when there is none yet', async () => {
    const strangerId = '@stranger:test'
    const { store } = await readyStore([contact(strangerId, { alias: 'Stranger' })])
    renderLiveDialog(store, { view: 'card', matrixUser: strangerId })

    fireEvent.click(screen.getByRole('button', { name: copy.messageAction }))

    await waitFor(() =>
      expect(command).toHaveBeenCalledWith({ kind: 'create', name: '', invite: [strangerId], direct: true })
    )
  })

  it('marks an unavailable account, keeps edit and remove, and offers no Message', async () => {
    const { store } = await readyStore([
      contact(linhId, { alias: 'Linh', subject: { matrixUser: linhId, state: 'unavailable' } })
    ])

    renderLiveDialog(store, { view: 'card', matrixUser: linhId })

    expect(screen.getByText(copy.subjectUnavailableBadge)).toBeTruthy()
    expect(screen.getByText(copy.subjectUnavailableDetail)).toBeTruthy()
    expect(screen.queryByRole('button', { name: copy.messageAction })).toBeNull()
    expect(screen.getByRole('button', { name: copy.editAction })).toBeTruthy()
    expect(screen.getByRole('button', { name: copy.removeAction })).toBeTruthy()
  })

  it('shows the unavailable badge in the list too', async () => {
    const { dialog } = await openBook(
      fakeBridge([contact(linhId, { alias: 'Linh', subject: { matrixUser: linhId, state: 'unavailable' } })])
    )

    expect(within(dialog).getByText(copy.subjectUnavailableBadge)).toBeTruthy()
  })
})

describe('editing a contact', () => {
  it('asks for a change before saving', async () => {
    const { bridge, store } = await readyStore([contact(linhId, { alias: 'Linh' })])
    renderLiveDialog(store, { view: 'edit', matrixUser: linhId })

    expect(screen.getByRole('heading', { name: copy.chatInfoEditPrompt })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: copy.doneAction }))

    expect(await screen.findByText(copy.errorNoChanges)).toBeTruthy()
    expect(bridge.update).not.toHaveBeenCalled()
  })

  it('sends only what changed, clearing a field with null, fenced by the contact revision', async () => {
    const saved = contact(linhId, { alias: 'Linh', relationship: 'Friend', revision: 2 })
    const { bridge, store } = await readyStore([saved])
    bridge.update.mockResolvedValue({
      outcome: 'ok',
      bookRevision: 4,
      contact: { ...saved, relationship: null, note: 'Hi', revision: 3 }
    })
    renderLiveDialog(store, { view: 'edit', matrixUser: linhId })

    fireEvent.click(screen.getAllByRole('button', { name: copy.clearFieldAction })[1]!)
    fireEvent.change(screen.getByLabelText(copy.noteLabel), { target: { value: 'Hi' } })
    fireEvent.click(screen.getByRole('button', { name: copy.doneAction }))

    await waitFor(() => expect(document.querySelector(`[data-personal-contact-card="${linhId}"]`)).not.toBeNull())
    expect(bridge.update).toHaveBeenCalledWith(
      saved.contactId,
      { schemaVersion: 1, expectedRevision: 2, relationship: null, note: 'Hi' },
      { userId: owner, deviceId: 'OWNER' }
    )
  })

  it('loads the newer version when it changed elsewhere, and says so', async () => {
    const saved = contact(linhId, { alias: 'Linh' })
    const { bridge, store } = await readyStore([saved])
    const current = { ...saved, alias: 'Linh (phone)', revision: 2 }
    bridge.update.mockResolvedValue({ outcome: 'conflict', scope: 'contact', current, bookRevision: 5 })
    renderLiveDialog(store, { view: 'edit', matrixUser: linhId })

    fireEvent.change(screen.getByLabelText(copy.aliasLabel), { target: { value: 'Linh T.' } })
    fireEvent.click(screen.getByRole('button', { name: copy.doneAction }))

    expect(await screen.findByText(copy.errorConflictUpdated)).toBeTruthy()
    expect((screen.getByLabelText(copy.aliasLabel) as HTMLInputElement).value).toBe('Linh (phone)')
  })

  it('goes back to the book when it was removed elsewhere, and says so', async () => {
    const saved = contact(linhId, { alias: 'Linh' })
    const { bridge, store } = await readyStore([saved])
    bridge.update.mockResolvedValue({ outcome: 'conflict', scope: 'contact', current: null, bookRevision: 5 })
    renderLiveDialog(store, { view: 'edit', matrixUser: linhId })

    fireEvent.change(screen.getByLabelText(copy.aliasLabel), { target: { value: 'Linh T.' } })
    fireEvent.click(screen.getByRole('button', { name: copy.doneAction }))

    expect(await screen.findByText(copy.errorConflictRemoved)).toBeTruthy()
    expect(screen.getByText(copy.emptyTitle)).toBeTruthy()
  })
})

describe('removing a contact', () => {
  it('confirms in plain words, removes, and returns to the book without a notice', async () => {
    const saved = contact(linhId, { alias: 'Linh', revision: 4 })
    const { bridge, store } = await readyStore([saved])
    bridge.remove.mockResolvedValue({ outcome: 'ok', bookRevision: 4, contactId: saved.contactId, removed: true })
    renderLiveDialog(store, { view: 'card', matrixUser: linhId })

    fireEvent.click(screen.getByRole('button', { name: copy.removeAction }))
    const confirm = await screen.findByRole('dialog', { name: copy.removeConfirmTitle })
    expect(within(confirm).getByText(copy.removeConfirmBody)).toBeTruthy()

    fireEvent.click(within(confirm).getByRole('button', { name: copy.removeAction }))

    await waitFor(() => expect(screen.getByText(copy.emptyTitle)).toBeTruthy())
    expect(bridge.remove).toHaveBeenCalledWith(
      saved.contactId,
      { schemaVersion: 1, expectedRevision: 4 },
      { userId: owner, deviceId: 'OWNER' }
    )
    expect(screen.queryByText(copy.errorConflictRemoved)).toBeNull()
    // Removing a contact is not blocking or deleting the chat.
    expect(command).not.toHaveBeenCalled()
  })

  it('keeps the card and says why when removal fails', async () => {
    const saved = contact(linhId, { alias: 'Linh' })
    const { bridge, store } = await readyStore([saved])
    bridge.remove.mockResolvedValue({ outcome: 'rate_limited' })
    renderLiveDialog(store, { view: 'card', matrixUser: linhId })

    fireEvent.click(screen.getByRole('button', { name: copy.removeAction }))
    const confirm = await screen.findByRole('dialog', { name: copy.removeConfirmTitle })
    fireEvent.click(within(confirm).getByRole('button', { name: copy.removeAction }))

    expect(await within(confirm).findByText(copy.errorRateLimited)).toBeTruthy()
    expect(store.findByMatrixUser(linhId)).toBeDefined()
  })

  it('shows the newer version when it changed elsewhere first', async () => {
    const saved = contact(linhId, { alias: 'Linh' })
    const { bridge, store } = await readyStore([saved])
    bridge.remove.mockResolvedValue({
      outcome: 'conflict',
      scope: 'contact',
      current: { ...saved, alias: 'Linh (phone)', revision: 2 },
      bookRevision: 6
    })
    renderLiveDialog(store, { view: 'card', matrixUser: linhId })

    fireEvent.click(screen.getByRole('button', { name: copy.removeAction }))
    const confirm = await screen.findByRole('dialog', { name: copy.removeConfirmTitle })
    fireEvent.click(within(confirm).getByRole('button', { name: copy.removeAction }))

    expect(await screen.findByText(copy.errorConflictUpdated)).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Linh (phone)' })).toBeTruthy()
  })
})

describe('the chat info section', () => {
  function renderSection(bridge: FakeBridge | undefined, userId: string | undefined, view = snapshot()) {
    const store = createPersonalContactsStore({ getBridge: () => bridge })

    render(
      wrap(
        <PersonalContactsProvider identity={view.identity} store={store}>
          <PersonalContactChatInfoSection name="Linh Trần" onOpenRoom={vi.fn()} snapshot={view} userId={userId} />
        </PersonalContactsProvider>
      )
    )

    return store
  }

  it('is absent while the flag is OFF', async () => {
    const bridge = fakeBridge()
    bridge.list.mockResolvedValue({ outcome: 'not_found' })
    const store = renderSection(bridge, linhId)

    await waitFor(() => expect(store.getState().status).toBe('disabled'))
    expect(screen.queryByText(copy.chatInfoSectionTitle)).toBeNull()
  })

  it('never appears for one’s own assistant, for oneself, or without a person', async () => {
    for (const userId of [atumId, owner, undefined]) {
      const store = renderSection(fakeBridge(), userId)
      await waitFor(() => expect(store.getState().hasAuthoritativeList).toBe(true))
      expect(screen.queryByText(copy.chatInfoSectionTitle)).toBeNull()
      cleanup()
    }
  })

  it('offers Save to Contacts, opening the editor with the chat’s name', async () => {
    renderSection(fakeBridge(), linhId)

    fireEvent.click(await screen.findByRole('button', { name: copy.chatInfoSavePrompt }))

    expect(screen.getByText(copy.chatInfoSectionTitle)).toBeTruthy()
    expect((await screen.findByLabelText(copy.aliasLabel) as HTMLInputElement).value).toBe('Linh Trần')

    // Cancel puts the editor away rather than opening the whole book.
    fireEvent.click(screen.getByRole('button', { name: copy.cancelAction }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('shows what was saved, with Edit contact details and View contact', async () => {
    renderSection(fakeBridge([contact(linhId, { alias: 'Linh', relationship: 'Sister' })]), linhId)

    expect(await screen.findByText('Sister')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: copy.chatInfoEditPrompt }))
    expect(await screen.findByRole('heading', { name: copy.chatInfoEditPrompt })).toBeTruthy()
  })
})

describe('Sol R1 regression guards', () => {
  it('P1 #1: hides entry points and closes an open dialog when the Personal Chats surface becomes inactive', async () => {
    const bridge = fakeBridge([contact(linhId, { alias: 'Linh' })])
    const store = createPersonalContactsStore({ getBridge: () => bridge })
    const view = snapshot()

    const ui = (active: boolean) =>
      wrap(
        <PersonalContactsProvider identity={{ userId: owner, deviceId: 'D1' }} store={store}>
          <PersonalContactsButton active={active} onOpenRoom={vi.fn()} snapshot={view} />
        </PersonalContactsProvider>
      )

    const { rerender } = render(ui(true))
    fireEvent.click(await screen.findByRole('button', { name: copy.title }))
    expect(await screen.findByRole('dialog', { name: copy.title })).toBeTruthy()

    rerender(ui(false))
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
      expect(screen.queryByRole('button', { name: copy.title })).toBeNull()
    })

    // Returning to Personal Chats restores the button without reopening the dismissed dialog.
    rerender(ui(true))
    expect(await screen.findByRole('button', { name: copy.title })).toBeTruthy()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('P1 #2: hides both entry points and closes the dialog on a denied refresh until a reload succeeds', async () => {
    const bridge = fakeBridge([contact(linhId, { alias: 'Linh' })])
    const store = createPersonalContactsStore({ getBridge: () => bridge })
    const view = snapshot()

    render(
      wrap(
        <PersonalContactsProvider identity={{ userId: owner, deviceId: 'D1' }} store={store}>
          <PersonalContactsButton onOpenRoom={vi.fn()} snapshot={view} />
          <PersonalContactChatInfoSection name="Linh Trần" onOpenRoom={vi.fn()} snapshot={view} userId={linhId} />
        </PersonalContactsProvider>
      )
    )

    fireEvent.click(await screen.findByRole('button', { name: copy.title }))
    expect(await screen.findByRole('dialog', { name: copy.title })).toBeTruthy()
    expect(screen.getByText(copy.chatInfoSectionTitle)).toBeTruthy()

    // A denied refresh hides both entry points and closes the dialog.
    bridge.list.mockResolvedValueOnce({ outcome: 'denied' })
    await store.load()
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
      expect(screen.queryByRole('button', { name: copy.title })).toBeNull()
      expect(screen.queryByText(copy.chatInfoSectionTitle)).toBeNull()
    })

    // A pending or failed subsequent reload must NOT restore access early.
    let resolveReload!: (value: PersonalContactListResult) => void
    bridge.list.mockReturnValueOnce(
      new Promise<PersonalContactListResult>(done => {
        resolveReload = done
      })
    )
    const pendingReload = store.load()
    await waitFor(() => expect(store.getState().refreshing).toBe(true))
    expect(screen.queryByRole('button', { name: copy.title })).toBeNull()
    expect(screen.queryByText(copy.chatInfoSectionTitle)).toBeNull()

    resolveReload({ outcome: 'unavailable' })
    await pendingReload
    expect(screen.queryByRole('button', { name: copy.title })).toBeNull()
    expect(screen.queryByText(copy.chatInfoSectionTitle)).toBeNull()

    // Only a successful authoritative reload restores both entry points.
    bridge.list.mockResolvedValueOnce({
      outcome: 'ok',
      bookRevision: 4,
      contacts: [contact(linhId, { alias: 'Linh' })]
    })
    await store.load()
    expect(await screen.findByRole('button', { name: copy.title })).toBeTruthy()
    expect(screen.getByText(copy.chatInfoSectionTitle)).toBeTruthy()
  })

  it('P1 #3: handles a post-loss book conflict on save without claiming removal, letting the user refresh and save their draft', async () => {
    const bridge = fakeBridge([])
    const store = createPersonalContactsStore({ getBridge: () => bridge })
    const view = snapshot()
    const created = contact(linhId, { alias: 'Linh Trần', relationship: 'Partner', note: 'Coffee Friday' })

    render(
      wrap(
        <PersonalContactsProvider identity={{ userId: owner, deviceId: 'D1' }} store={store}>
          <PersonalContactChatInfoSection name="Linh Trần" onOpenRoom={vi.fn()} snapshot={view} userId={linhId} />
        </PersonalContactsProvider>
      )
    )

    fireEvent.click(await screen.findByRole('button', { name: copy.chatInfoSavePrompt }))
    fireEvent.change(await screen.findByLabelText(copy.relationshipLabel), { target: { value: 'Partner' } })
    fireEvent.change(screen.getByLabelText(copy.noteLabel), { target: { value: 'Coffee Friday' } })

    // 1. First save loses its response (unknown outcome).
    bridge.save.mockResolvedValueOnce({ outcome: 'unavailable' })
    fireEvent.click(screen.getByRole('button', { name: copy.doneAction }))
    expect(await screen.findByText(copy.errorUnavailable)).toBeTruthy()

    // 2. Retry hits book conflict with current: null -> must NOT claim removal; keeps draft and offers Refresh.
    bridge.save.mockResolvedValueOnce({ outcome: 'conflict', scope: 'book', bookRevision: 5, current: null })
    fireEvent.click(screen.getByRole('button', { name: copy.doneAction }))

    expect(await screen.findByText(copy.staleBanner)).toBeTruthy()
    expect(screen.queryByText(copy.errorConflictRemoved)).toBeNull()
    expect((screen.getByLabelText(copy.aliasLabel) as HTMLInputElement).value).toBe('Linh Trần')
    expect((screen.getByLabelText(copy.relationshipLabel) as HTMLInputElement).value).toBe('Partner')
    expect((screen.getByLabelText(copy.noteLabel) as HTMLTextAreaElement).value).toBe('Coffee Friday')
    expect((screen.getByRole('button', { name: copy.doneAction }) as HTMLButtonElement).disabled).toBe(true)

    // 3. A discarded older-revision list response keeps the conflict notice and Save locked.
    bridge.list.mockResolvedValueOnce({ outcome: 'ok', bookRevision: 2, contacts: [] })
    fireEvent.click(screen.getByRole('button', { name: copy.refreshAction }))
    await waitFor(() => expect(bridge.list).toHaveBeenCalledTimes(2))
    expect(screen.getByText(copy.staleBanner)).toBeTruthy()
    expect((screen.getByRole('button', { name: copy.doneAction }) as HTMLButtonElement).disabled).toBe(true)
    expect((screen.getByLabelText(copy.noteLabel) as HTMLTextAreaElement).value).toBe('Coffee Friday')

    // 4. Current-revision Refresh loads the latest book; person is still unsaved, so draft unlocks for a fresh save.
    bridge.list.mockResolvedValueOnce({ outcome: 'ok', bookRevision: 5, contacts: [] })
    fireEvent.click(screen.getByRole('button', { name: copy.refreshAction }))

    await waitFor(() => {
      expect((screen.getByRole('button', { name: copy.doneAction }) as HTMLButtonElement).disabled).toBe(false)
    })
    expect((screen.getByLabelText(copy.noteLabel) as HTMLTextAreaElement).value).toBe('Coffee Friday')

    // 5. Fresh save succeeds against the refreshed book.
    bridge.save.mockResolvedValueOnce({ outcome: 'ok', bookRevision: 6, contact: created })
    fireEvent.click(screen.getByRole('button', { name: copy.doneAction }))
    expect(await screen.findByText('Coffee Friday')).toBeTruthy()
  })

  it('Sol R2 P1: keeps Contacts hidden after a denied update when a subsequent list response is discarded for an older revision', async () => {
    const saved = contact(linhId, { alias: 'Linh' })
    const bridge = fakeBridge([saved], 5)
    const store = createPersonalContactsStore({ getBridge: () => bridge })
    const view = snapshot()

    render(
      wrap(
        <PersonalContactsProvider identity={{ userId: owner, deviceId: 'D1' }} store={store}>
          <PersonalContactsButton onOpenRoom={vi.fn()} snapshot={view} />
          <PersonalContactChatInfoSection name="Linh Trần" onOpenRoom={vi.fn()} snapshot={view} userId={linhId} />
        </PersonalContactsProvider>
      )
    )

    fireEvent.click(await screen.findByRole('button', { name: copy.title }))
    expect(await screen.findByRole('dialog', { name: copy.title })).toBeTruthy()

    // Denied update leaves stale=false on the store, hides both entry points, and closes the dialog.
    bridge.update.mockResolvedValueOnce({ outcome: 'denied' })
    await store.update(saved.contactId, { expectedRevision: saved.revision, alias: 'Linh Updated' })
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
      expect(screen.queryByRole('button', { name: copy.title })).toBeNull()
      expect(screen.queryByText(copy.chatInfoSectionTitle)).toBeNull()
    })

    // A delayed/older-revision list response (bookRevision 4 < 5) is discarded by the store and MUST NOT reopen Contacts.
    bridge.list.mockResolvedValueOnce({ outcome: 'ok', bookRevision: 4, contacts: [saved] })
    await store.load()
    expect(screen.queryByRole('button', { name: copy.title })).toBeNull()
    expect(screen.queryByText(copy.chatInfoSectionTitle)).toBeNull()

    // An authoritative current-revision list response (bookRevision 5) applies and restores Contacts.
    bridge.list.mockResolvedValueOnce({ outcome: 'ok', bookRevision: 5, contacts: [saved] })
    await store.load()
    expect(await screen.findByRole('button', { name: copy.title })).toBeTruthy()
    expect(screen.getByText(copy.chatInfoSectionTitle)).toBeTruthy()
  })

  it('P2: ignores duplicate clicks while removal confirmation is pending', async () => {
    const saved = contact(linhId, { alias: 'Linh' })
    const bridge = fakeBridge([saved])
    const view = snapshot()
    let resolveRemove!: (value: PersonalContactRemoveResult) => void
    bridge.remove.mockReturnValue(
      new Promise<PersonalContactRemoveResult>(done => {
        resolveRemove = done
      })
    )
    const store = createPersonalContactsStore({ getBridge: () => bridge })

    render(
      wrap(
        <PersonalContactsProvider identity={{ userId: owner, deviceId: 'D1' }} store={store}>
          <PersonalContactChatInfoSection name="Linh Trần" onOpenRoom={vi.fn()} snapshot={view} userId={linhId} />
        </PersonalContactsProvider>
      )
    )

    fireEvent.click(await screen.findByRole('button', { name: /View contact/i }))
    fireEvent.click(await screen.findByRole('button', { name: copy.removeAction }))
    const confirm = await screen.findByRole('dialog', { name: copy.removeConfirmTitle })
    const confirmBtn = within(confirm).getByRole('button', { name: copy.removeAction })

    fireEvent.click(confirmBtn)
    fireEvent.click(confirmBtn)
    expect(bridge.remove).toHaveBeenCalledTimes(1)

    resolveRemove({ outcome: 'ok', bookRevision: 4, contactId: saved.contactId, removed: true })
    await waitFor(() => expect(screen.queryByRole('dialog', { name: copy.removeConfirmTitle })).toBeNull())
  })
})
