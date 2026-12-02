import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { I18nProvider } from '@/i18n'

import type { MatrixCompanyActivityItem, MatrixCompanyMentionsPage } from '../../../shared/matrix-company-activity'

import { authorizedCompanyActivity, CompanyActivityView, mergeCompanyActivity } from './activity'
import { activityCopy } from './activity-copy'

afterEach(cleanup)

const rooms = [
  { roomId: '!launch:test', kind: 'channel' as const, name: 'launch' },
  { roomId: '!linh:test', kind: 'conversation' as const, name: 'Linh' }
]

const items: MatrixCompanyActivityItem[] = [
  {
    companyId: 'company-1',
    roomId: '!launch:test',
    eventId: '$mention',
    kind: 'mention',
    body: 'Can you review this?',
    senderId: '@minh:test',
    senderName: 'Minh',
    sentAt: Date.UTC(2026, 9, 30, 3),
    unread: true
  },
  {
    companyId: 'company-1',
    roomId: '!linh:test',
    eventId: '$reply',
    kind: 'thread_reply',
    body: 'I added the final note.',
    senderId: '@linh:test',
    senderName: 'Linh',
    sentAt: Date.UTC(2026, 9, 30, 2),
    unread: false,
    threadRootId: '$root'
  },
  {
    companyId: 'company-1',
    roomId: '!restricted:test',
    eventId: '$restricted',
    kind: 'mention',
    body: 'Never show this',
    senderId: '@restricted:test',
    sentAt: Date.UTC(2026, 9, 30, 4),
    unread: true
  },
  {
    companyId: 'company-2',
    roomId: '!other:test',
    eventId: '$other-company',
    kind: 'mention',
    body: 'Wrong company',
    senderId: '@other:test',
    sentAt: Date.UTC(2026, 9, 30, 5),
    unread: true
  }
]

function draw(
  locale = 'en',
  onOpen = vi.fn(async () => {}),
  pageSize = 25,
  displayItems: readonly MatrixCompanyActivityItem[] = items
) {
  return {
    onOpen,
    ...render(
      <I18nProvider configClient={null} initialLocale={locale}>
        <CompanyActivityView
          companyId="company-1"
          items={displayItems}
          onOpen={onOpen}
          pageSize={pageSize}
          rooms={rooms}
        />
      </I18nProvider>
    )
  }
}

describe('Team Space Activity view', () => {
  it('filters against the company-authorized room list before content or counts can render', () => {
    expect(authorizedCompanyActivity(items, 'company-1', rooms).map(item => item.eventId)).toEqual([
      '$mention',
      '$reply'
    ])

    draw()
    expect(screen.getByText('Can you review this?')).toBeTruthy()
    expect(screen.getByText('I added the final note.')).toBeTruthy()
    expect(screen.queryByText('Never show this')).toBeNull()
    expect(screen.queryByText('Wrong company')).toBeNull()
  })

  it('switches between All and Mentions and announces unread rows', () => {
    draw()
    const view = screen.getByRole('region', { name: 'Activity' })
    expect(within(view).getByText('Thread reply')).toBeTruthy()
    expect(within(view).getByText('Unread')).toBeTruthy()

    fireEvent.click(within(view).getByRole('radio', { name: 'Mentions' }))
    expect(within(view).getByText('Can you review this?')).toBeTruthy()
    expect(within(view).queryByText('I added the final note.')).toBeNull()
  })

  it('opens a thread reply with its room, event and thread root intact', async () => {
    const onOpen = vi.fn(async () => {})
    draw('en', onOpen)

    fireEvent.click(screen.getByRole('button', { name: /Open in Linh/ }))
    await waitFor(() => expect(onOpen).toHaveBeenCalledExactlyOnceWith(items[1]))
  })

  it('loads the bounded list in pages and uses Vietnamese copy', () => {
    draw('vi', vi.fn(async () => {}), 1)
    const view = screen.getByRole('region', { name: 'Hoạt động' })
    expect(within(view).getAllByRole('listitem')).toHaveLength(1)
    fireEvent.click(within(view).getByRole('button', { name: 'Xem thêm' }))
    expect(within(view).getAllByRole('listitem')).toHaveLength(2)
    expect(within(view).getByRole('radio', { name: 'Lượt nhắc' })).toBeTruthy()
  })

  it('provides the Activity surface in every desktop locale', () => {
    expect(activityCopy('ja').title).toBe('アクティビティ')
    expect(activityCopy('zh').title).toBe('活动')
    expect(activityCopy('zh-Hant').title).toBe('活動')
  })

  it('bounds the message excerpt in a row accessible name without truncating visible text', () => {
    const body = `Long update ${'x'.repeat(220)}`
    draw('en', vi.fn(async () => {}), 25, [{ ...items[0]!, body }])

    expect(screen.getByText(body)).toBeTruthy()
    const row = screen.getByRole('button', { name: /Open in launch/u })
    const label = row.getAttribute('aria-label')!

    expect(label).toContain('…')
    expect(label).not.toContain(body)
    expect(label.length).toBeLessThan(170)
  })

  it('reaches older mentions from the server, keeps this company, skips duplicates and opens the exact message', async () => {
    const older = (eventId: string, body: string, sentAt: number, companyId = 'company-1'): MatrixCompanyActivityItem => ({
      companyId, roomId: '!launch:test', eventId, kind: 'mention', body, senderId: '@minh:test', senderName: 'Minh', sentAt, unread: false
    })
    const onLoadOlderMentions = vi.fn<(from?: string) => Promise<MatrixCompanyMentionsPage>>()
      // The first page holds only another company's mention (and a duplicate): the next page is read too.
      .mockResolvedValueOnce({ items: [older('$x', 'Elsewhere', 5, 'company-2'), older('$mention', 'dup', 1)], next: 'p2' })
      .mockResolvedValueOnce({ items: [older('$old', 'From last month', 10)], next: 'p3' })
      .mockResolvedValueOnce({ items: [] })
    const onOpen = vi.fn(async () => {})

    render(
      <I18nProvider configClient={null} initialLocale="en">
        <CompanyActivityView companyId="company-1" items={items} onLoadOlderMentions={onLoadOlderMentions} onOpen={onOpen} rooms={rooms} />
      </I18nProvider>
    )
    const view = screen.getByRole('region', { name: 'Activity' })
    expect(within(view).queryByRole('button', { name: 'Load older mentions' })).toBeNull()
    fireEvent.click(within(view).getByRole('radio', { name: 'Mentions' }))

    fireEvent.click(within(view).getByRole('button', { name: 'Load older mentions' }))
    expect(await within(view).findByText('From last month')).toBeTruthy()
    expect(onLoadOlderMentions.mock.calls.map(([from]) => from)).toEqual([undefined, 'p2'])
    expect(within(view).queryByText('Elsewhere')).toBeNull()
    expect(within(view).queryByText('dup')).toBeNull()

    fireEvent.click(within(view).getByRole('button', { name: /From last month/ }))
    await waitFor(() => expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ roomId: '!launch:test', eventId: '$old' })))

    fireEvent.click(within(view).getByRole('button', { name: 'Load older mentions' }))
    await waitFor(() => expect(within(view).queryByRole('button', { name: 'Load older mentions' })).toBeNull())
    expect(onLoadOlderMentions).toHaveBeenLastCalledWith('p3')
  })

  it('merges synced and older entries newest first, the synced copy winning', () => {
    const synced = items[0]!
    const stale = { ...synced, body: 'stale', unread: false }
    const older = { ...synced, eventId: '$older', sentAt: synced.sentAt - 1 }

    expect(mergeCompanyActivity([synced], [stale, older]).map(item => [item.eventId, item.body])).toEqual([
      ['$mention', 'Can you review this?'],
      ['$older', 'Can you review this?']
    ])
  })
})

describe('older mentions are invalidated on deletion and withdrawal (review round 3)', () => {
  it('drops an older row once its message is deleted', async () => {
    const older: MatrixCompanyActivityItem = { companyId: 'company-1', roomId: '!launch:test', eventId: '$old', kind: 'mention',
      body: 'From last month', senderId: '@minh:test', senderName: 'Minh', sentAt: 10, unread: false }
    const onLoadOlderMentions = vi.fn(async () => ({ items: [older] }))
    const view = (props: { redactedEventIds?: string[]; rooms?: typeof rooms }) => (
      <I18nProvider configClient={null} initialLocale="en">
        <CompanyActivityView companyId="company-1" items={[]} onLoadOlderMentions={onLoadOlderMentions} onOpen={vi.fn(async () => {})}
          redactedEventIds={props.redactedEventIds} rooms={props.rooms ?? rooms} />
      </I18nProvider>
    )
    const rendered = render(view({}))

    fireEvent.click(screen.getByRole('radio', { name: 'Mentions' }))
    fireEvent.click(screen.getByRole('button', { name: 'Load older mentions' }))
    expect(await screen.findByText('From last month')).toBeTruthy()

    rendered.rerender(view({ redactedEventIds: ['$old'] }))
    await waitFor(() => expect(screen.queryByText('From last month')).toBeNull())
  })

  it('does not bring an older row back after its room was withdrawn and admitted again', async () => {
    const older: MatrixCompanyActivityItem = { companyId: 'company-1', roomId: '!launch:test', eventId: '$old2', kind: 'mention',
      body: 'Private words', senderId: '@minh:test', senderName: 'Minh', sentAt: 10, unread: false }
    const onLoadOlderMentions = vi.fn(async () => ({ items: [older] }))
    const view = (shown: typeof rooms) => (
      <I18nProvider configClient={null} initialLocale="en">
        <CompanyActivityView companyId="company-1" items={[]} onLoadOlderMentions={onLoadOlderMentions} onOpen={vi.fn(async () => {})}
          rooms={shown} />
      </I18nProvider>
    )
    const rendered = render(view(rooms))

    fireEvent.click(screen.getByRole('radio', { name: 'Mentions' }))
    fireEvent.click(screen.getByRole('button', { name: 'Load older mentions' }))
    expect(await screen.findByText('Private words')).toBeTruthy()

    rendered.rerender(view(rooms.filter(room => room.roomId !== '!launch:test')))
    await waitFor(() => expect(screen.queryByText('Private words')).toBeNull())
    rendered.rerender(view(rooms))
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(screen.queryByText('Private words')).toBeNull()
  })
})

describe('an older-mentions page that lands late (review round 4)', () => {
  const older: MatrixCompanyActivityItem = { companyId: 'company-1', roomId: '!launch:test', eventId: '$late', kind: 'mention',
    body: 'Late private words', senderId: '@minh:test', senderName: 'Minh', sentAt: 10, unread: false }

  function slow() {
    let release!: (page: MatrixCompanyMentionsPage) => void
    const onLoadOlderMentions = vi.fn(() => new Promise<MatrixCompanyMentionsPage>(resolve => { release = resolve }))
    const view = (props: { redactedEventIds?: string[]; rooms?: typeof rooms }) => (
      <I18nProvider configClient={null} initialLocale="en">
        <CompanyActivityView companyId="company-1" items={[]} onLoadOlderMentions={onLoadOlderMentions} onOpen={vi.fn(async () => {})}
          redactedEventIds={props.redactedEventIds} rooms={props.rooms ?? rooms} />
      </I18nProvider>
    )

    return { view, release: (page: MatrixCompanyMentionsPage) => release(page), onLoadOlderMentions }
  }

  it('never shows a message deleted while its page was being read', async () => {
    const { view, release } = slow()
    const rendered = render(view({}))

    fireEvent.click(screen.getByRole('radio', { name: 'Mentions' }))
    fireEvent.click(screen.getByRole('button', { name: 'Load older mentions' }))
    rendered.rerender(view({ redactedEventIds: ['$late'] }))
    release({ items: [older], next: 'more' })

    await waitFor(() => expect(screen.getByRole('button', { name: 'Load older mentions' }).hasAttribute('disabled')).toBe(false))
    expect(screen.queryByText('Late private words')).toBeNull()
  })

  it('drops a page read under an earlier admission, even when the room is admitted again before it lands', async () => {
    const { view, release } = slow()
    const rendered = render(view({}))

    fireEvent.click(screen.getByRole('radio', { name: 'Mentions' }))
    fireEvent.click(screen.getByRole('button', { name: 'Load older mentions' }))
    rendered.rerender(view({ rooms: rooms.filter(room => room.roomId !== '!launch:test') }))
    rendered.rerender(view({ rooms: rooms.slice().reverse() }))
    release({ items: [older] })

    await waitFor(() => expect(screen.getByRole('button', { name: 'Load older mentions' }).hasAttribute('disabled')).toBe(false))
    expect(screen.queryByText('Late private words')).toBeNull()
  })

  it('drops a page when admission returns to the very same rooms in the same order before it lands (review round 5)', async () => {
    const { view, release } = slow()
    const rendered = render(view({}))

    fireEvent.click(screen.getByRole('radio', { name: 'Mentions' }))
    fireEvent.click(screen.getByRole('button', { name: 'Load older mentions' }))
    rendered.rerender(view({ rooms: rooms.filter(room => room.roomId !== '!launch:test') }))
    rendered.rerender(view({ rooms: rooms.slice() }))
    release({ items: [older] })

    await waitFor(() => expect(screen.getByRole('button', { name: 'Load older mentions' }).hasAttribute('disabled')).toBe(false))
    expect(screen.queryByText('Late private words')).toBeNull()
  })
})

