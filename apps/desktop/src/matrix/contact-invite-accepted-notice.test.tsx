import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { I18nProvider } from '@/i18n'

import type { MatrixRoom, MatrixSnapshot, MatrixUiBridge } from '../../shared/matrix'
import type { MatrixAliasBridge, MatrixAliasResult } from '../../shared/matrix-aliases'
import {
  type MatrixContactsBridge,
  parsePersonalContact,
  type PersonalContact,
  type PersonalContactListResult
} from '../../shared/matrix-contacts'

import {
  $matrixContactInviteAccepted,
  ContactInviteAcceptedNotice,
  contactInviteAcceptedOutcome,
  recordContactInviteAccepted
} from './contact-invite-accepted-notice'
import { useContactInviteAccept } from './contact-invites'
import { contactsDiscoveryReachCopy, formatReachCopy } from './contacts-discovery-reach-copy'
import { PersonalContactChatInfoSection } from './contacts/chat-info-section'
import { createPersonalContactsStore } from './contacts/store'
import { PersonalContactsProvider } from './contacts/use-personal-contacts'

const copy = contactsDiscoveryReachCopy('en')
const me = '@me:test'
const ana = '@ana:test'
const STARTED = Date.parse('2026-12-13T10:00:00Z')

const anaRoom: MatrixRoom = {
  id: '!ana:test',
  name: 'Ana',
  membership: 'join',
  encrypted: true,
  direct: true,
  participants: [
    { userId: me, membership: 'join' },
    { userId: ana, membership: 'join' }
  ]
}

const otherRoom: MatrixRoom = {
  ...anaRoom,
  id: '!other:test',
  participants: [
    { userId: me, membership: 'join' },
    { userId: '@other:test', membership: 'join' }
  ]
}

const SNAPSHOT = {
  state: 'ready',
  identity: { userId: me, deviceId: 'D' },
  rooms: [anaRoom, otherRoom],
  roomId: null,
  messages: [],
  members: [{ userId: ana, name: 'Ana Lê' }],
  error: null
} as unknown as MatrixSnapshot

function contact(patch: Partial<PersonalContact> = {}): PersonalContact {
  return {
    contactId: '00000000-0000-4000-8000-00000000000a',
    subject: { matrixUser: ana, state: 'active' },
    alias: null,
    relationship: null,
    note: null,
    revision: 1,
    createdAt: '2026-12-13T10:00:05Z',
    updatedAt: '2026-12-13T10:00:05Z',
    ...patch
  }
}

function contactsBridge(lists: PersonalContact[][]): MatrixContactsBridge & { list: ReturnType<typeof vi.fn> } {
  let call = 0

  return {
    list: vi.fn(async (): Promise<PersonalContactListResult> => {
      const contacts = lists[Math.min(call, lists.length - 1)]
      call += 1

      return { outcome: 'ok', bookRevision: call, contacts }
    }),
    read: vi.fn(async () => ({ outcome: 'unavailable' }) as const),
    save: vi.fn(async () => ({ outcome: 'unavailable' }) as const),
    update: vi.fn(async () => ({ outcome: 'unavailable' }) as const),
    remove: vi.fn(async () => ({ outcome: 'unavailable' }) as const)
  } as unknown as MatrixContactsBridge & { list: ReturnType<typeof vi.fn> }
}

const wrap = (children: ReactNode) => (
  <I18nProvider configClient={null} initialLocale="en">
    {children}
  </I18nProvider>
)

function renderNotice(bridge: MatrixContactsBridge, room: MatrixRoom = anaRoom) {
  const store = createPersonalContactsStore({ getBridge: () => bridge })

  return render(
    wrap(
      <PersonalContactsProvider identity={SNAPSHOT.identity} store={store}>
        <ContactInviteAcceptedNotice onOpenRoom={vi.fn()} room={room} snapshot={SNAPSHOT} />
      </PersonalContactsProvider>
    )
  )
}

beforeEach(() => {
  window.atumMatrix = { command: vi.fn(async () => null) } as unknown as MatrixUiBridge
  $matrixContactInviteAccepted.set([])
})

afterEach(() => {
  cleanup()
  $matrixContactInviteAccepted.set([])
})

describe('D0 accept disclosure: what accepting did', () => {
  it('reads the outcome from the book: v2 origin first, else a contact created by this accept', () => {
    expect(contactInviteAcceptedOutcome(contact({ origin: 'invite', createdAt: '2020-01-01T00:00:00Z' }), 1, STARTED)).toBe('added')
    expect(contactInviteAcceptedOutcome(contact({ origin: 'manual' }), 1, STARTED)).toBe('already')
    expect(contactInviteAcceptedOutcome(contact(), 1, STARTED)).toBe('added')
    expect(contactInviteAcceptedOutcome(contact({ createdAt: '2026-11-01T00:00:00Z' }), 1, STARTED)).toBe('already')
    expect(contactInviteAcceptedOutcome(undefined, 500, STARTED)).toBe('full')
    expect(contactInviteAcceptedOutcome(undefined, 3, STARTED)).toBe('skipped')
  })

  it('records the acceptance for the signed-in account when the hook accepts', async () => {
    const aliases = {
      pending: vi.fn(),
      request: vi.fn(async (): Promise<MatrixAliasResult> => ({ ok: true, value: { kind: 'accept', state: 'accepted', inviterMatrixUser: ana } }))
    } as unknown as MatrixAliasBridge

    const { result } = renderHook(() =>
      useContactInviteAccept({
        bridge: aliases,
        onAccepted: vi.fn(),
        ready: true,
        request: { serial: 1, token: 'a'.repeat(43), requestId: 'r' },
        snapshot: SNAPSHOT
      })
    )

    await waitFor(() => expect(result.current).toBe('settled'))
    expect($matrixContactInviteAccepted.get()).toMatchObject([{ userId: me, deviceId: 'D', inviter: ana }])
  })

  it.each(['unmount', 'account', 'newer request'])('ignores a late accept after %s', async change => {
    let finish!: (answer: MatrixAliasResult) => void

    const bridge = {
      pending: vi.fn(),
      request: vi.fn(() => new Promise<MatrixAliasResult>(resolve => (finish = resolve)))
    } as unknown as MatrixAliasBridge

    const onAccepted = vi.fn()
    const initialProps = { bridge, onAccepted, ready: true, request: { serial: 1, token: 'a'.repeat(43) }, snapshot: SNAPSHOT }
    const hook = renderHook(props => useContactInviteAccept(props), { initialProps })
    const finishFirst = finish

    if (change === 'unmount') {
      hook.unmount()
    } else if (change === 'account') {
      hook.rerender({ ...initialProps, snapshot: { ...SNAPSHOT, identity: { userId: '@second:test', deviceId: 'D' } } })
    } else {
      hook.rerender({ ...initialProps, request: { serial: 2, token: 'b'.repeat(43) } })
      await act(async () => finish({ ok: true, value: { kind: 'accept', state: 'accepted', inviterMatrixUser: '@other:test' } }))
      expect(onAccepted).toHaveBeenCalledOnce()
      onAccepted.mockClear()
    }

    await act(async () => finishFirst({ ok: true, value: { kind: 'accept', state: 'accepted', inviterMatrixUser: ana } }))
    expect(onAccepted).not.toHaveBeenCalled()
    expect($matrixContactInviteAccepted.get().some(item => item.inviter === ana)).toBe(false)
  })

  it('waits out a list that predates acceptance and only uses the next list', async () => {
    const bridge = contactsBridge([[]])
    let finishOld!: (result: PersonalContactListResult) => void
    let finishFresh!: (result: PersonalContactListResult) => void
    bridge.list.mockResolvedValueOnce({ outcome: 'ok', bookRevision: 1, contacts: [] })
      .mockImplementationOnce(() => new Promise(resolve => (finishOld = resolve)))
      .mockImplementationOnce(() => new Promise(resolve => (finishFresh = resolve)))
    const store = createPersonalContactsStore({ getBridge: () => bridge })

    const { container } = render(wrap(
      <PersonalContactsProvider identity={SNAPSHOT.identity} store={store}>
        <ContactInviteAcceptedNotice onOpenRoom={vi.fn()} room={anaRoom} snapshot={SNAPSHOT} />
      </PersonalContactsProvider>
    ))

    await waitFor(() => expect(store.getState().status).toBe('ready'))
    act(() => {
      void store.load()
      recordContactInviteAccepted({ userId: me, deviceId: 'D', inviter: ana, startedAt: STARTED })
    })
    await act(async () => finishOld({ outcome: 'ok', bookRevision: 1, contacts: [] }))
    expect(bridge.list).toHaveBeenCalledTimes(3)
    expect(container.querySelector('[data-contact-invite-accepted]')).toBeNull()
    await act(async () => finishFresh({ outcome: 'ok', bookRevision: 2, contacts: [contact()] }))
    expect(container.querySelector('[data-contact-invite-accepted="added"]')).not.toBeNull()
  })

  it('never infers a skipped add from cached contacts after a failed refresh', async () => {
    const bridge = contactsBridge([[]])
    bridge.list.mockResolvedValueOnce({ outcome: 'ok', bookRevision: 1, contacts: [] })
      .mockResolvedValueOnce({ outcome: 'unavailable' })
    recordContactInviteAccepted({ userId: me, deviceId: 'D', inviter: ana, startedAt: STARTED })
    const { container } = renderNotice(bridge)
    await waitFor(() => expect(bridge.list).toHaveBeenCalledTimes(2))
    await act(async () => {})
    expect(container.querySelector('[data-contact-invite-accepted]')).toBeNull()
  })

  it('keeps concurrent notices separate and dismisses only the current inviter', async () => {
    recordContactInviteAccepted({ userId: me, deviceId: 'D', inviter: ana, startedAt: STARTED })
    recordContactInviteAccepted({ userId: me, deviceId: 'D', inviter: '@other:test', startedAt: STARTED })
    renderNotice(contactsBridge([[]]))
    fireEvent.click(await screen.findByRole('button', { name: copy.suggestionsDismissAction }))
    expect($matrixContactInviteAccepted.get()).toMatchObject([{ inviter: '@other:test' }])
  })

  it('after a server-side add: the post-accept line, the Personal Contacts disclosure and the Keep note', async () => {
    const bridge = contactsBridge([[], [contact({ origin: 'invite' })]])
    recordContactInviteAccepted({ userId: me, deviceId: 'D', inviter: ana, startedAt: STARTED })
    const { container } = renderNotice(bridge)

    await waitFor(() => expect(container.querySelector('[data-contact-invite-accepted="added"]')).not.toBeNull())
    expect(screen.getByText(formatReachCopy(copy.inviteAcceptPostBanner, 'Ana Lê'))).toBeTruthy()
    expect(
      screen.getByText(
        'Accepting adds you and Ana Lê to each other’s Personal Contacts—never to a company or Team Space. Either of you can remove or block the other anytime.'
      )
    ).toBeTruthy()
    expect(screen.getByText(copy.inviteAcceptDisclosureReachNote)).toBeTruthy()
    expect(screen.getByRole('button', { name: copy.inviteAcceptPostOpenContactAction })).toBeTruthy()
    // The book was asked again after the accept, not read from before it.
    expect((bridge.list as ReturnType<typeof vi.fn>).mock.calls.length).toBeGreaterThanOrEqual(2)
  })

  it('says honestly when the server did not add them (switch off, refused direction, replay)', async () => {
    recordContactInviteAccepted({ userId: me, deviceId: 'D', inviter: ana, startedAt: STARTED })
    const { container } = renderNotice(contactsBridge([[]]))
    await waitFor(() => expect(container.querySelector('[data-contact-invite-accepted="skipped"]')).not.toBeNull())
    expect(screen.getByText(formatReachCopy(copy.inviteAcceptAutoConnectSkippedNotice, 'Ana Lê'))).toBeTruthy()
    expect(screen.queryByText(copy.inviteAcceptDisclosureReachNote)).toBeNull()
  })

  it('names a full book', async () => {
    const many = Array.from({ length: 500 }, (_, index) =>
      contact({
        contactId: `00000000-0000-4000-8000-${String(index + 10).padStart(12, '0')}`,
        subject: { matrixUser: `@p${index}:test`, state: 'active' }
      })
    )

    recordContactInviteAccepted({ userId: me, deviceId: 'D', inviter: ana, startedAt: STARTED })
    const { container } = renderNotice(contactsBridge([many]))
    await waitFor(() => expect(container.querySelector('[data-contact-invite-accepted="full"]')).not.toBeNull())
    expect(screen.getByText(copy.inviteAcceptBookFullNotice)).toBeTruthy()
  })

  it('shows only in the chat with the inviter, for the account that accepted, and dismisses', async () => {
    recordContactInviteAccepted({ userId: '@someone-else:test', deviceId: 'D', inviter: ana, startedAt: STARTED })
    const elsewhere = renderNotice(contactsBridge([[]]))
    await act(async () => {})
    expect(elsewhere.container.querySelector('[data-contact-invite-accepted]')).toBeNull()
    cleanup()

    recordContactInviteAccepted({ userId: me, deviceId: 'D', inviter: ana, startedAt: STARTED })
    const other = renderNotice(contactsBridge([[]]), otherRoom)
    await act(async () => {})
    expect(other.container.querySelector('[data-contact-invite-accepted]')).toBeNull()
    cleanup()

    const here = renderNotice(contactsBridge([[]]))
    await waitFor(() => expect(here.container.querySelector('[data-contact-invite-accepted]')).not.toBeNull())
    fireEvent.click(screen.getByRole('button', { name: copy.suggestionsDismissAction }))
    await waitFor(() => expect(here.container.querySelector('[data-contact-invite-accepted]')).toBeNull())
    expect($matrixContactInviteAccepted.get()).toEqual([])
  })
})

describe('D0 provenance: Added via invitation', () => {
  it('parses the optional v2 origin and still reads a v1 contact without it', () => {
    const wire = { ...contact(), origin: 'invite' }
    expect(parsePersonalContact(wire)?.origin).toBe('invite')
    expect(parsePersonalContact(contact())).not.toHaveProperty('origin')
    expect(parsePersonalContact({ ...contact(), origin: 'server' })).toBeNull()
  })

  it('marks an invitation contact on the chat info card, and nothing on a v1 contact', async () => {
    const store = createPersonalContactsStore({ getBridge: () => contactsBridge([[contact({ origin: 'invite' })]]) })

    const view = render(
      wrap(
        <PersonalContactsProvider identity={SNAPSHOT.identity} store={store}>
          <PersonalContactChatInfoSection name="Ana" onOpenRoom={vi.fn()} snapshot={SNAPSHOT} userId={ana} />
        </PersonalContactsProvider>
      )
    )

    const badge = await screen.findByText(copy.inviteAcceptProvenanceBadge)
    expect(badge.getAttribute('title')).toBe(copy.inviteAcceptProvenanceHint)
    view.unmount()

    const plain = createPersonalContactsStore({ getBridge: () => contactsBridge([[contact()]]) })

    const second = render(
      wrap(
        <PersonalContactsProvider identity={SNAPSHOT.identity} store={plain}>
          <PersonalContactChatInfoSection name="Ana" onOpenRoom={vi.fn()} snapshot={SNAPSHOT} userId={ana} />
        </PersonalContactsProvider>
      )
    )

    await waitFor(() => expect(second.container.querySelector('[data-personal-contact-chat-info="saved"]')).not.toBeNull())
    expect(second.container.querySelector('[data-personal-contact-provenance]')).toBeNull()
  })
})
