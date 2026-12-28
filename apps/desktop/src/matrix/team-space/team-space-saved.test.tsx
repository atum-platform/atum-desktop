import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

import type { MatrixUiBridge } from '../../../shared/matrix'
import type { MatrixSavedMessageView } from '../../../shared/matrix-saved-messages'

import { crossCompanySavedRowAdmitted, TEAM_SPACE_ADMISSION_MAX_AGE_MS } from './presentation-admission'
import { SavedMessagesView } from './saved-messages'
import {
  CHANNEL_IDS,
  channelRoom,
  COMPANY_ID,
  platform,
  renderTeamSpace,
  resetTeamSpace,
  TestResizeObserver
} from './test-support'

beforeAll(() => vi.stubGlobal('ResizeObserver', TestResizeObserver))

afterEach(() => {
  cleanup()
  resetTeamSpace()
  Reflect.deleteProperty(window, 'atumMatrix')
})

const records = [
  { room_id: '!launch:atum.example', event_id: '$new', saved_at: 200 },
  { room_id: '!gone:atum.example', event_id: '$gone', saved_at: 100 }
]

const resolved: MatrixSavedMessageView[] = [
  {
    ...records[0]!,
    available: true,
    companyId: COMPANY_ID,
    roomName: 'launch',
    roomKind: 'channel',
    senderName: 'Linh',
    own: false,
    body: 'Ship the launch plan',
    sentAt: 150
  },
  { ...records[1]!, available: false }
]

const general = { id: CHANNEL_IDS.general, name: 'general', systemKey: 'default' as const }
const launch = { id: CHANNEL_IDS.ops, name: 'launch', visibility: 'private' as const }

describe('Team Space Saved messages', () => {
  it('withdraws stale saved content on visibility restore without waiting another minute', async () => {
    const command = vi.fn().mockResolvedValueOnce(resolved).mockResolvedValue([])
    window.atumMatrix = { command } as unknown as MatrixUiBridge
    const view = render(<SavedMessagesView accountKey="a" companies={[{ id: COMPANY_ID, displayName: 'Atum' }]} onOpen={async () => {}} saved={{ records, writable: true }} />)
    expect(await screen.findByText('Ship the launch plan')).toBeTruthy()
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    try {
      fireEvent(document, new Event('visibilitychange'))
      expect(command).toHaveBeenCalledTimes(1)
      visibility.mockReturnValue('visible')
      fireEvent(document, new Event('visibilitychange'))
      await waitFor(() => expect(screen.queryByText('Ship the launch plan')).toBeNull())
      view.unmount()
      fireEvent(document, new Event('visibilitychange'))
      expect(command).toHaveBeenCalledTimes(2)
    } finally {
      visibility.mockRestore()
    }
  })

  it('scrolls through a long saved list even when first mounted without layout', async () => {
    const rows = Array.from({ length: 100 }, (_, index) => ({
      ...records[0]!, event_id: `$saved-${index}`, available: false
    }))
    window.atumMatrix = { command: vi.fn(async () => rows) } as unknown as MatrixUiBridge
    render(<SavedMessagesView accountKey="a" companies={[]} onOpen={async () => {}} saved={{ records: rows, writable: true }} />)
    const list = await screen.findByRole('list')
    expect(within(list).getAllByRole('listitem').length).toBeLessThan(rows.length)
    fireEvent.scroll(list.parentElement!, { target: { scrollTop: 8500 } })
    expect(list.querySelector('[aria-posinset="100"]')).toBeTruthy()
  })

  it('keeps the open channel mounted behind Saved so its draft survives the return path', async () => {
    window.atumMatrix = {
      command: vi.fn(async input => input.kind === 'savedMessagesRead' ? resolved : null)
    } as unknown as MatrixUiBridge

    renderTeamSpace(platform(), {
      channelContent: <input aria-label="Channel draft" defaultValue="half-written" />,
      savedMessages: { records, writable: true }
    })

    const draft = await screen.findByRole('textbox', { name: 'Channel draft' }) as HTMLInputElement
    fireEvent.change(draft, { target: { value: 'keep this draft' } })
    fireEvent.click(await screen.findByRole('button', { name: 'Saved' }))
    await screen.findByRole('region', { name: 'Saved' })

    expect(draft.isConnected).toBe(true)
    expect(draft.value).toBe('keep this draft')
  })

  it('opens from the sidebar and shows account-wide rows newest first with company/channel context', async () => {
    const command = vi.fn(async input => input.kind === 'savedMessagesRead' ? resolved : null)
    const onOpenSavedMessage = vi.fn(async () => {})
    window.atumMatrix = { command } as unknown as MatrixUiBridge

    renderTeamSpace(platform({ channels: [general, launch] }), {
      onOpenSavedMessage,
      rooms: [channelRoom(CHANNEL_IDS.general, 'general'), channelRoom(CHANNEL_IDS.ops, 'launch')],
      savedMessages: { records, writable: true }
    })

    fireEvent.click(await screen.findByRole('tab', { name: 'Board' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Saved' }))
    const view = await screen.findByRole('region', { name: 'Saved' })
    expect(within(view).getByText('Atum Studio')).toBeTruthy()
    expect(within(view).getByText('launch')).toBeTruthy()
    expect(within(view).getByText('Ship the launch plan')).toBeTruthy()
    expect(within(view).getByText('Message unavailable')).toBeTruthy()
    expect(within(view).getAllByRole('listitem')[0]?.textContent).toContain('Ship the launch plan')

    fireEvent.click(within(view).getByRole('button', { name: /Jump to message/ }))
    await waitFor(() => expect(onOpenSavedMessage).toHaveBeenCalledWith(resolved[0]))
  })

  it('removes an unavailable row without needing to open its room', async () => {
    const command = vi.fn(async input => input.kind === 'savedMessagesRead' ? [resolved[1]] : null)
    window.atumMatrix = { command } as unknown as MatrixUiBridge

    renderTeamSpace(platform(), {
      savedMessages: { records: [records[1]!], writable: true }
    })

    fireEvent.click(await screen.findByRole('button', { name: 'Saved' }))
    const view = await screen.findByRole('region', { name: 'Saved' })
    fireEvent.click(within(view).getByRole('button', { name: 'Remove from Saved' }))

    await waitFor(() => expect(command).toHaveBeenCalledWith({
      kind: 'savedMessage',
      roomId: '!gone:atum.example',
      eventId: '$gone',
      saved: false
    }))
    expect(within(view).queryByText('Message unavailable')).toBeNull()
  })

  it('uses Vietnamese copy in the same entry point and unavailable state', async () => {
    window.atumMatrix = {
      command: vi.fn(async input => input.kind === 'savedMessagesRead' ? [resolved[1]] : null)
    } as unknown as MatrixUiBridge

    renderTeamSpace(platform(), {
      savedMessages: { records: [records[1]!], writable: true }
    }, 'vi')

    fireEvent.click(await screen.findByRole('button', { name: 'Đã lưu' }))
    expect(await screen.findByText('Không còn xem được tin nhắn')).toBeTruthy()
  })
})

describe('Saved after a withdrawal (review round 3)', () => {
  it('retires a shown row’s name and text the moment its room leaves the directory, and shows it while admitted', async () => {
    const command = vi.fn(async input => input.kind === 'savedMessagesRead' ? resolved : null)
    window.atumMatrix = { command } as unknown as MatrixUiBridge
    const source = platform({ channels: [general, launch] })

    renderTeamSpace(source, {
      rooms: [channelRoom(CHANNEL_IDS.general, 'general'), channelRoom(CHANNEL_IDS.ops, 'launch')],
      savedMessages: { records, writable: true }
    })

    fireEvent.click(await screen.findByRole('button', { name: 'Saved' }))
    const view = await screen.findByRole('region', { name: 'Saved' })
    await within(view).findByText('Ship the launch plan')

    // The private channel is withdrawn: the next directory read omits it.
    source.state.channels = [general]
    act(() => { window.dispatchEvent(new Event('focus')) })

    await waitFor(() => expect(within(view).queryByText('Ship the launch plan')).toBeNull())
    expect(within(view).queryByText('launch')).toBeNull()
    expect(within(view).getAllByText('Message unavailable').length).toBeGreaterThan(0)
  })

  it('shows nothing of a company room while the directory read is pending', async () => {
    const command = vi.fn(async input => input.kind === 'savedMessagesRead' ? resolved : null)
    window.atumMatrix = { command } as unknown as MatrixUiBridge
    const source = platform({ channels: [general, launch] })

    renderTeamSpace(source, {
      rooms: [channelRoom(CHANNEL_IDS.general, 'general'), channelRoom(CHANNEL_IDS.ops, 'launch')],
      savedMessages: { records, writable: true }
    })

    fireEvent.click(await screen.findByRole('button', { name: 'Saved' }))
    const view = await screen.findByRole('region', { name: 'Saved' })
    await within(view).findByText('Ship the launch plan')

    source.state.mutations['admitted-channels'] = () => ({ ok: false, error: 'unavailable' })
    act(() => { window.dispatchEvent(new Event('focus')) })

    await waitFor(() => expect(within(view).queryByText('Ship the launch plan')).toBeNull())
  })
})

describe('Saved rows from another company (review round 4)', () => {
  const other = '00000000-0000-4000-8000-0000000000b2'
  const joined = { membership: 'join', companyChannel: { companyId: other } }

  it('counts main’s answer only while it is recent, and only for that company’s joined room', () => {
    const now = 1_000_000

    expect(crossCompanySavedRowAdmitted({ companyId: other, room: joined, readAt: now - 1_000, now })).toBe(true)
    // An answer older than the admission window (no re-read succeeded since) shows nothing.
    expect(crossCompanySavedRowAdmitted({ companyId: other, room: joined, readAt: now - TEAM_SPACE_ADMISSION_MAX_AGE_MS, now })).toBe(false)
    expect(crossCompanySavedRowAdmitted({ companyId: other, room: joined, readAt: 0, now })).toBe(false)
    expect(crossCompanySavedRowAdmitted({ companyId: other, room: { ...joined, membership: 'leave' }, readAt: now, now })).toBe(false)
    expect(crossCompanySavedRowAdmitted({ companyId: COMPANY_ID, room: joined, readAt: now, now })).toBe(false)
    expect(crossCompanySavedRowAdmitted({ companyId: other, room: undefined, readAt: now, now })).toBe(false)
  })

  it('reads the rows again on its own, so main’s fresh check of another company retires a withdrawn row', async () => {
    const row = { ...resolved[0]!, companyId: other } as MatrixSavedMessageView
    let answer: MatrixSavedMessageView[] = [row]
    const command = vi.fn(async () => answer)
    window.atumMatrix = { command } as unknown as MatrixUiBridge
    const admitted = vi.fn((_message: unknown, readAt: number) => readAt > 0)

    render(
      <SavedMessagesView
        accountKey="account-a"
        admitted={admitted}
        companies={[{ id: other, displayName: 'Other Co' }]}
        onOpen={async () => {}}
        recheckMs={30}
        saved={{ records: [records[0]!], writable: true }}
      />
    )

    expect(await screen.findByText('Ship the launch plan')).toBeTruthy()
    expect(admitted).toHaveBeenLastCalledWith(expect.objectContaining({ companyId: other }), expect.any(Number))

    // Main's next fenced read finds the channel withdrawn in that company: the row becomes an unavailable pointer.
    answer = [{ ...records[0]!, available: false }]
    await waitFor(() => expect(screen.queryByText('Ship the launch plan')).toBeNull())
    expect(screen.getByText('Message unavailable')).toBeTruthy()
    expect(command.mock.calls.length).toBeGreaterThan(1)
  })

  it('a failed removal reads again, so a row a newer read withdrew never returns (review rounds 5 and 6)', async () => {
    const mine = { ...resolved[0]!, companyId: other } as MatrixSavedMessageView
    const theirs = { ...resolved[0]!, event_id: '$theirs', saved_at: 150, body: 'Leadership numbers', companyId: other } as MatrixSavedMessageView
    let answer: MatrixSavedMessageView[] = [mine, theirs]
    let refuse: (error: Error) => void = () => {}

    const command = vi.fn(async (input: { kind: string }) => input.kind === 'savedMessagesRead'
      ? answer
      : new Promise((_resolve, reject) => { refuse = reject }))

    window.atumMatrix = { command } as unknown as MatrixUiBridge
    const admitted = (_message: unknown, readAt: number) => readAt > 0
    const saved = { records: [records[0]!, { room_id: theirs.room_id, event_id: '$theirs', saved_at: 150 }], writable: true }

    const view = (admissionKey: string) => (
      <SavedMessagesView
        accountKey="account-a"
        admissionKey={admissionKey}
        admitted={admitted}
        companies={[{ id: other, displayName: 'Other Co' }]}
        onOpen={async () => {}}
        recheckMs={60_000}
        saved={saved}
      />
    )

    const { rerender } = render(view('one'))
    expect(await screen.findByText('Leadership numbers')).toBeTruthy()

    fireEvent.click(screen.getAllByRole('button', { name: 'Remove from Saved' })[0]!)
    await waitFor(() => expect(screen.queryByText('Ship the launch plan')).toBeNull())

    // While the removal is in flight, a fresh read finds the other row's channel withdrawn.
    answer = [mine, { room_id: theirs.room_id, event_id: '$theirs', saved_at: 150, available: false }]
    rerender(view('two'))
    await waitFor(() => expect(screen.queryByText('Leadership numbers')).toBeNull())

    await act(async () => { refuse(new Error('offline')) })
    expect(screen.queryByText('Leadership numbers')).toBeNull()
    expect(screen.getByText('Ship the launch plan')).toBeTruthy()
  })
})

describe('Saved after a failed removal (review round 6)', () => {
  it('reads Saved again and never puts its own copy back, even when a newer read lands in the same tick', async () => {
    const row = resolved[0]!
    let refuse: (error: Error) => void = () => {}
    let answerRead: (rows: MatrixSavedMessageView[]) => void = () => {}
    let reads = 0

    const command = vi.fn((input: { kind: string }) => {
      if (input.kind !== 'savedMessagesRead') {
        return new Promise((_resolve, reject) => { refuse = reject })
      }

      reads += 1

      // The first read shows the row; the next is held; the read after the failure finds the message gone.
      return reads === 1 ? Promise.resolve([row]) : reads === 2
        ? new Promise(resolve => { answerRead = resolve })
        : Promise.resolve([])
    })

    window.atumMatrix = { command } as unknown as MatrixUiBridge

    const view = (admissionKey: string) => (
      <SavedMessagesView
        accountKey="account-a"
        admissionKey={admissionKey}
        companies={[{ id: COMPANY_ID, displayName: 'Atum' }]}
        onOpen={async () => {}}
        recheckMs={60_000}
        saved={{ records: [records[0]!], writable: true }}
      />
    )

    const { rerender } = render(view('one'))
    expect(await screen.findByText('Ship the launch plan')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Remove from Saved' }))
    await waitFor(() => expect(screen.queryByText('Ship the launch plan')).toBeNull())
    rerender(view('two'))
    await waitFor(() => expect(reads).toBe(2))

    // A newer read without the row and the removal's failure both land before React renders.
    await act(async () => {
      answerRead([])
      refuse(new Error('offline'))
    })

    expect(screen.queryByText('Ship the launch plan')).toBeNull()
    await waitFor(() => expect(reads).toBe(3))
    expect(screen.queryByText('Ship the launch plan')).toBeNull()
    expect(screen.getByRole('alert')).toBeTruthy()
  })
})
