import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { I18nProvider } from '@/i18n'

import type { MatrixCompanyThread, MatrixMessage } from '../../../shared/matrix'

import { authorizedCompanyThreads, companyThreadsAttention, CompanyThreadsView } from './company-threads'
import { companyThreadsCopy } from './company-threads-copy'

afterEach(cleanup)

const rooms = [
  { roomId: '!launch:test', kind: 'channel' as const, name: 'launch' },
  { roomId: '!linh:test', kind: 'conversation' as const, name: 'Linh' }
]

function root(id: string, body: string, timestamp: number): MatrixMessage {
  return {
    id,
    sender: '@linh:test',
    body,
    timestamp,
    own: false,
    encrypted: true,
    decryptionFailed: false,
    pending: false,
    failed: false,
    attachment: false
  }
}

const threads: MatrixCompanyThread[] = [
  {
    companyId: 'company-1',
    roomId: '!launch:test',
    root: root('$launch', 'Launch checklist', 100),
    replies: [],
    participantIds: ['@linh:test'],
    replyCount: 4,
    lastActivityAt: 300,
    unread: false,
    highlights: 0,
    followed: false
  },
  {
    companyId: 'company-1',
    roomId: '!linh:test',
    root: root('$dm', 'Budget note', 90),
    replies: [],
    participantIds: ['@linh:test'],
    replyCount: 2,
    lastActivityAt: 200,
    unread: true,
    highlights: 0,
    followed: true
  },
  {
    companyId: 'company-1',
    roomId: '!restricted:test',
    root: root('$restricted', 'Restricted roadmap', 110),
    replies: [],
    participantIds: [],
    replyCount: 8,
    lastActivityAt: 400,
    unread: true,
    highlights: 0,
    followed: true
  },
  {
    companyId: 'company-2',
    roomId: '!other:test',
    root: root('$other', 'Other company', 120),
    replies: [],
    participantIds: [],
    replyCount: 1,
    lastActivityAt: 500,
    unread: true,
    highlights: 0,
    followed: true
  }
]

function draw({
  locale = 'en',
  onFollow = vi.fn(async () => {}),
  onLoadOlder,
  onOpen = vi.fn(async () => {}),
  onRead = vi.fn(async () => {}),
  pageSize = 25,
  recent = true,
  items = threads
}: {
  locale?: string
  onFollow?: (thread: MatrixCompanyThread, followed: boolean) => Promise<void>
  onLoadOlder?: () => Promise<boolean>
  onOpen?: (thread: MatrixCompanyThread) => Promise<void>
  onRead?: (thread: MatrixCompanyThread) => Promise<void>
  pageSize?: number
  /** Most cases look at every known thread (the Recent tab); the default tab is Following. */
  recent?: boolean
  items?: MatrixCompanyThread[]
} = {}) {
  const view = render(
    <I18nProvider configClient={null} initialLocale={locale}>
      <CompanyThreadsView
        companyId="company-1"
        onFollow={onFollow}
        onLoadOlder={onLoadOlder}
        onOpen={onOpen}
        onRead={onRead}
        pageSize={pageSize}
        rooms={rooms}
        threads={items}
      />
    </I18nProvider>
  )

  if (recent) {
    fireEvent.click(screen.getAllByRole('radio')[2]!)
  }

  return { onFollow, onOpen, onRead, ...view }
}

describe('Team Space company Threads view', () => {
  it('filters through the current company directory before rendering thread metadata', () => {
    expect(authorizedCompanyThreads(threads, 'company-1', rooms).map(thread => thread.root.id)).toEqual([
      '$launch',
      '$dm'
    ])

    draw()
    const rows = screen.getAllByRole('listitem')
    expect(rows).toHaveLength(2)
    expect(rows[0]?.textContent).toContain('Launch checklist')
    expect(rows[1]?.textContent).toContain('Budget note')
    expect(screen.queryByText('Restricted roadmap')).toBeNull()
    expect(screen.queryByText('Other company')).toBeNull()
  })

  it("opens on Mattermost's followed threads, and Unread counts only followed ones", () => {
    draw({ recent: false, items: [...threads, { ...threads[0]!, root: root('$quiet', 'Unfollowed but unread', 250), unread: true }] })
    const view = screen.getByRole('region', { name: 'Threads' })

    expect(within(view).getByRole('radio', { name: 'Following' }).getAttribute('aria-checked')).toBe('true')
    expect(within(view).getAllByRole('listitem').map(row => row.textContent)).toEqual([expect.stringContaining('Budget note')])

    fireEvent.click(within(view).getByRole('radio', { name: 'Unread' }))
    expect(within(view).queryByText('Unfollowed but unread')).toBeNull()
    expect(within(view).getByText('Budget note')).toBeTruthy()
  })

  it('switches between Recent, Following and Unread without changing stable order', () => {
    draw()
    const view = screen.getByRole('region', { name: 'Threads' })

    fireEvent.click(within(view).getByRole('radio', { name: 'Following' }))
    expect(within(view).queryByText('Launch checklist')).toBeNull()
    expect(within(view).getByText('Budget note')).toBeTruthy()

    fireEvent.click(within(view).getByRole('radio', { name: 'Unread' }))
    expect(within(view).queryByText('Launch checklist')).toBeNull()
    expect(within(view).getByText('Budget note')).toBeTruthy()

    fireEvent.click(within(view).getByRole('radio', { name: 'Recent' }))
    expect(
      within(view)
        .getAllByRole('listitem')
        .map(row => row.textContent)
    ).toEqual([expect.stringContaining('Launch checklist'), expect.stringContaining('Budget note')])
  })

  it('opens, marks read and follows through the existing thread actions', async () => {
    const view = draw()

    fireEvent.click(screen.getByRole('button', { name: /Open thread in launch: Launch checklist/ }))
    await waitFor(() => expect(view.onOpen).toHaveBeenCalledExactlyOnceWith(threads[0]))

    fireEvent.click(screen.getByRole('button', { name: 'Mark read' }))
    await waitFor(() => expect(view.onRead).toHaveBeenCalledExactlyOnceWith(threads[1]))

    fireEvent.click(screen.getByRole('button', { name: 'Follow' }))
    await waitFor(() => expect(view.onFollow).toHaveBeenCalledExactlyOnceWith(threads[0], true))
    const launchRow = screen.getByRole('button', { name: /Open thread in launch/ }).closest('li')!
    expect(within(launchRow).getByRole('button', { name: 'Unfollow' })).toBeTruthy()
  })

  it('rolls back an optimistic follow when the existing action refuses it', async () => {
    draw({ onFollow: vi.fn(async () => Promise.reject(new Error('unavailable'))) })
    fireEvent.click(screen.getByRole('button', { name: 'Follow' }))
    expect(screen.getAllByRole('button', { name: 'Unfollow' })).toHaveLength(2)

    await waitFor(() => expect(screen.getByRole('button', { name: 'Follow' })).toBeTruthy())
    expect(screen.getByRole('alert').textContent).toContain('Couldn’t update this thread')
  })

  it('loads a bounded page at a time and uses Vietnamese copy', () => {
    draw({ locale: 'vi', pageSize: 1 })
    const view = screen.getByRole('region', { name: 'Chuỗi thảo luận' })
    expect(within(view).getAllByRole('listitem')).toHaveLength(1)
    fireEvent.click(within(view).getByRole('button', { name: 'Xem thêm' }))
    expect(within(view).getAllByRole('listitem')).toHaveLength(2)
    expect(within(view).getByRole('radio', { name: 'Đang theo dõi' })).toBeTruthy()
  })

  it('shows a followed thread’s mentions as a number, and counts the entry from followed threads only', () => {
    const mentioned = { ...threads[1]!, highlights: 2 }
    draw({ recent: false, items: [threads[0]!, mentioned] })
    const row = screen.getByRole('button', { name: /Open thread in Linh/ }).closest('li')!

    expect(row.querySelector('[data-thread-mentions="2"]')?.textContent).toContain('2')
    expect(within(row).getByText('2 mentions')).toBeTruthy()
    expect(companyThreadsAttention([{ ...threads[0]!, highlights: 5, unread: true }, mentioned])).toEqual({ mentions: 2, unread: true })
    expect(companyThreadsAttention([{ ...threads[0]!, highlights: 5, unread: true }])).toEqual({ mentions: 0, unread: false })
  })

  it('pages older threads from the server once the loaded ones are shown, until none remain', async () => {
    const onLoadOlder = vi.fn<() => Promise<boolean>>().mockResolvedValueOnce(true).mockResolvedValueOnce(false)
    draw({ onLoadOlder })

    fireEvent.click(screen.getByRole('button', { name: 'Load older threads' }))
    await waitFor(() => expect(onLoadOlder).toHaveBeenCalledOnce())
    fireEvent.click(await screen.findByRole('button', { name: 'Load older threads' }))
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Load older threads' })).toBeNull())
    expect(onLoadOlder).toHaveBeenCalledTimes(2)
  })

  it('provides the Threads surface in every desktop locale', () => {
    expect(companyThreadsCopy('ja').title).toBe('スレッド')
    expect(companyThreadsCopy('zh').title).toBe('讨论串')
    expect(companyThreadsCopy('zh-Hant').title).toBe('討論串')
  })

  it('disables only the row whose open action is in flight', async () => {
    let release!: () => void
    const onOpen = vi.fn(() => new Promise<void>(resolve => { release = resolve }))
    draw({ onOpen })

    const launch = screen.getByRole('button', { name: /Open thread in launch/ })
    const budget = screen.getByRole('button', { name: /Open thread in Linh/ })
    fireEvent.click(launch)

    expect(launch.hasAttribute('disabled')).toBe(true)
    expect(budget.hasAttribute('disabled')).toBe(false)
    expect(within(launch.closest('li')!).getByRole('button', { name: 'Follow' }).hasAttribute('disabled')).toBe(true)
    expect(within(budget.closest('li')!).getByRole('button', { name: 'Mark read' }).hasAttribute('disabled')).toBe(false)

    release()
    await waitFor(() => expect(launch.hasAttribute('disabled')).toBe(false))
  })
})
