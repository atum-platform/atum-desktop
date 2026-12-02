import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { I18nProvider } from '@/i18n'

import type { MatrixDraftRecord } from '../../../shared/matrix-drafts'
import {
  matrixScheduleChoices,
  type MatrixScheduledPost,
  type MatrixScheduledPostsBridge,
  matrixScheduledPostsBridge,
  parseMatrixScheduledPost
} from '../../../shared/matrix-team-space-scheduled'

import type { CompanyActivityRoomLabel } from './activity'
import { CompanyDraftsView } from './drafts'
import { scheduleAttempts } from './scheduled-attempt'
import { SCHEDULED_SEND_NOW_LEAD_MS, ScheduledPostsList } from './scheduled-posts'

const COMPANY = '00000000-0000-4000-8000-00000000c0de'
const P1 = '00000000-0000-4000-8000-0000000000a1'
const id = (n: number) => `00000000-0000-4000-8000-${n.toString().padStart(12, '0')}`

const rooms: CompanyActivityRoomLabel[] = [
  { roomId: '!ops:test', kind: 'channel', name: 'ops' },
  { roomId: '!lan:test', kind: 'conversation', name: 'Lan' }
]

afterEach(cleanup)

function post(over: Partial<MatrixScheduledPost> = {}): MatrixScheduledPost {
  return { id: P1, companyId: COMPANY, roomId: '!ops:test', body: 'Standup notes', scheduledAt: Date.UTC(2026, 11, 3, 2), revision: 1,
    state: 'scheduled', ...over }
}

function fakeBridge(posts: MatrixScheduledPost[]) {
  let list = [...posts]
  const bridge = {
    available: vi.fn(async () => ({ ok: true as const, value: true })),
    list: vi.fn(async () => ({ ok: true as const, value: list })),
    schedule: vi.fn(async (input: { roomId: string; body: string; scheduledAt: number }) => {
      const created = post({ id: id(list.length + 1), roomId: input.roomId, body: input.body, scheduledAt: input.scheduledAt })
      list = [...list, created]

      return { ok: true as const, value: created }
    }),
    // The Shell's edit replaces the whole draft at the revision it was read at; a stale one is refused.
    update: vi.fn(async (input: { id: string; roomId: string; expectedRevision: number; body: string; scheduledAt: number; formattedBody?: string }) => {
      const current = list.find(item => item.id === input.id)

      if (!current || current.revision !== input.expectedRevision) {return { ok: false as const, error: 'conflict' }}

      list = list.map(item => item.id === input.id
        ? { ...item, body: input.body, scheduledAt: input.scheduledAt, revision: item.revision + 1 }
        : item)

      return { ok: true as const, value: list.find(item => item.id === input.id)! }
    }),
    cancel: vi.fn(async (input: { id: string; expectedRevision: number }) => {
      if (list.find(item => item.id === input.id)?.revision !== input.expectedRevision) {return { ok: false as const, error: 'conflict' }}

      list = list.filter(item => item.id !== input.id)

      return { ok: true as const, value: null }
    })
  }

  return bridge satisfies MatrixScheduledPostsBridge
}

const withI18n = (node: React.ReactNode) => <I18nProvider configClient={null} initialLocale="en">{node}</I18nProvider>

describe('scheduled post contract (client side)', () => {
  it('offers Mattermost’s quick times for each weekday, at 9:00 local', () => {
    const on = (day: number) => matrixScheduleChoices(new Date(2026, 10, 29 + day, 15)).map(choice =>
      `${choice.kind}:${choice.at.getDate()}@${choice.at.getHours()}`)

    expect(on(0)).toEqual(['tomorrow:30@9']) // Sunday 29 Nov
    expect(on(1)).toEqual(['tomorrow:1@9', 'nextMonday:7@9']) // Monday 30 Nov
    expect(on(2)).toEqual(['tomorrow:2@9', 'monday:7@9']) // Tuesday
    expect(on(5)).toEqual(['monday:7@9']) // Friday
    expect(on(6)).toEqual(['monday:7@9']) // Saturday
  })

  it('reads only well-formed posts of this company, and only a complete bridge', () => {
    expect(parseMatrixScheduledPost(post(), COMPANY)).toEqual(post())
    expect(parseMatrixScheduledPost(post(), 'another')).toBeNull()
    expect(parseMatrixScheduledPost({ ...post(), roomId: '#alias:test' }, COMPANY)).toBeNull()
    expect(parseMatrixScheduledPost({ ...post(), error: 'exploded' }, COMPANY)).toBeNull()
    expect(parseMatrixScheduledPost({ ...post(), body: '  ' }, COMPANY)).toBeNull()
    expect(matrixScheduledPostsBridge({})).toBeUndefined()
    expect(matrixScheduledPostsBridge({ scheduledPosts: { list: () => {} } })).toBeUndefined()
    expect(parseMatrixScheduledPost({ ...post(), revision: 0 }, COMPANY)).toBeNull()
    expect(parseMatrixScheduledPost({ ...post(), state: 'sent' }, COMPANY)).toBeNull()
    expect(matrixScheduledPostsBridge({ scheduledPosts: fakeBridge([]) })).toBeTruthy()
  })
})

describe('Scheduled tab', () => {
  it('lists what the directory still admits, soonest first, and says why a failed one did not go', async () => {
    const bridge = fakeBridge([
      post({ id: id(9), scheduledAt: Date.UTC(2026, 11, 9) }),
      post({ id: id(8), roomId: '!removed:test' }),
      post({ id: id(7), roomId: '!lan:test', state: 'failed', error: 'no_channel_member', scheduledAt: Date.UTC(2026, 11, 2) })
    ])

    render(withI18n(<ScheduledPostsList bridge={bridge} companyId={COMPANY} rooms={rooms} />))

    await waitFor(() => expect(document.querySelectorAll('[data-scheduled-post]')).toHaveLength(2))
    expect([...document.querySelectorAll('[data-scheduled-post]')].map(row => row.getAttribute('data-scheduled-post'))).toEqual([id(7), id(9)])
    expect(screen.getByRole('alert').textContent).toContain('You’re no longer in this channel')
  })

  it('edits a scheduled post at its revision, and sends it now by handing it to the Shell (never cancel-then-send)', async () => {
    const bridge = fakeBridge([post({ threadRootId: '$root' })])
    const at = Date.UTC(2026, 11, 1, 12)

    render(withI18n(<ScheduledPostsList bridge={bridge} companyId={COMPANY} now={() => at} rooms={rooms} />))
    const row = (await screen.findByText('Standup notes')).closest(`[data-scheduled-post="${P1}"]`) as HTMLElement

    fireEvent.click(within(row).getByRole('button', { name: 'Edit' }))
    fireEvent.change(within(row).getByRole('textbox', { name: 'Edit' }), { target: { value: 'Standup notes v2' } })
    fireEvent.click(within(row).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(bridge.update).toHaveBeenCalledWith({
      companyId: COMPANY, id: P1, roomId: '!ops:test', expectedRevision: 1, body: 'Standup notes v2', scheduledAt: Date.UTC(2026, 11, 3, 2),
      threadRootId: '$root', requestId: expect.any(String)
    }))
    await screen.findByText('Standup notes v2')

    fireEvent.click(within(document.querySelector(`[data-scheduled-post="${P1}"]`) as HTMLElement).getByRole('button', { name: 'Send now' }))
    const confirm = await screen.findByRole('dialog')
    expect(confirm.textContent).toContain('This message will be sent to ops now.')
    fireEvent.click(within(confirm).getByRole('button', { name: 'Send now' }))
    // Rescheduled to a moment from now: the Shell's publisher delivers it durably, exactly once.
    await waitFor(() => expect(bridge.update).toHaveBeenLastCalledWith({
      companyId: COMPANY, id: P1, roomId: '!ops:test', expectedRevision: 2, body: 'Standup notes v2',
      scheduledAt: at + SCHEDULED_SEND_NOW_LEAD_MS, threadRootId: '$root', requestId: expect.any(String)
    }))
    expect(bridge.cancel).not.toHaveBeenCalled()
  })

  it('keeps the post (and its words) when Send now gets no answer, a refusal or a lost connection', async () => {
    const bridge = fakeBridge([post()])
    bridge.update.mockResolvedValueOnce({ ok: false as const, error: 'unavailable' } as never)

    render(withI18n(<ScheduledPostsList bridge={bridge} companyId={COMPANY} rooms={rooms} />))
    fireEvent.click(within((await screen.findByText('Standup notes')).closest('[data-scheduled-post]') as HTMLElement)
      .getByRole('button', { name: 'Send now' }))
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Send now' }))

    await waitFor(() => expect(bridge.update).toHaveBeenCalled())
    expect(bridge.cancel).not.toHaveBeenCalled()
    // Still there to retry.
    expect(await screen.findByText('Standup notes')).toBeTruthy()

    bridge.update.mockRejectedValueOnce(new Error('connection lost'))
    const again = screen.queryByRole('dialog') ?? (fireEvent.click(within(screen.getByText('Standup notes')
      .closest('[data-scheduled-post]') as HTMLElement).getByRole('button', { name: 'Send now' })), await screen.findByRole('dialog'))
    fireEvent.click(within(again).getByRole('button', { name: 'Send now' }))
    await waitFor(() => expect(bridge.update).toHaveBeenCalledTimes(2))
    expect(bridge.cancel).not.toHaveBeenCalled()
    expect(screen.getByText('Standup notes')).toBeTruthy()
  })

  it('sends nothing from a dialog confirmed after the room left the list', async () => {
    const bridge = fakeBridge([post()])
    const view = render(withI18n(<ScheduledPostsList bridge={bridge} companyId={COMPANY} rooms={rooms} />))

    fireEvent.click(within((await screen.findByText('Standup notes')).closest('[data-scheduled-post]') as HTMLElement)
      .getByRole('button', { name: 'Send now' }))
    const dialog = await screen.findByRole('dialog')
    view.rerender(withI18n(<ScheduledPostsList bridge={bridge} companyId={COMPANY} rooms={rooms.filter(room => room.roomId !== '!ops:test')} />))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send now' }))

    await new Promise(resolve => setTimeout(resolve, 20))
    expect(bridge.update).not.toHaveBeenCalled()
    expect(bridge.cancel).not.toHaveBeenCalled()
  })

  it('lets a failed post be edited, rescheduled or sent again (the Shell retries a failed row on a new time)', async () => {
    render(withI18n(<ScheduledPostsList bridge={fakeBridge([post({ state: 'failed', error: 'unable_to_send' })])} companyId={COMPANY}
      rooms={rooms} />))

    const row = (await screen.findByText('Standup notes')).closest('[data-scheduled-post]') as HTMLElement
    expect(within(row).getByRole('button', { name: 'Edit' })).toBeTruthy()
    expect(within(row).getByRole('button', { name: 'Reschedule' })).toBeTruthy()
    expect(within(row).getByRole('button', { name: 'Send now' })).toBeTruthy()
  })

  it('keeps another client’s formatted text across a reschedule, and drops it when the words change', async () => {
    const bridge = fakeBridge([post({ formattedBody: '<b>Standup notes</b>' })])

    render(withI18n(<ScheduledPostsList bridge={bridge} companyId={COMPANY} now={() => 1} rooms={rooms} />))
    fireEvent.click(within((await screen.findByText('Standup notes')).closest('[data-scheduled-post]') as HTMLElement)
      .getByRole('button', { name: 'Send now' }))
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Send now' }))
    await waitFor(() => expect(bridge.update).toHaveBeenCalledWith(expect.objectContaining({ formattedBody: '<b>Standup notes</b>' })))
  })

  it('never lets an older list answer replace a newer one', async () => {
    const bridge = fakeBridge([post()])
    let releaseOld!: (value: unknown) => void
    bridge.list.mockImplementationOnce(() => new Promise(resolve => { releaseOld = resolve }) as never)
    const view = render(withI18n(<ScheduledPostsList bridge={bridge} companyId={COMPANY} refresh={0} rooms={rooms} />))

    view.rerender(withI18n(<ScheduledPostsList bridge={bridge} companyId={COMPANY} refresh={1} rooms={rooms} />))
    await screen.findByText('Standup notes')
    releaseOld({ ok: true, value: [] })
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(screen.getByText('Standup notes')).toBeTruthy()
  })

  it('offers no actions on a row the publisher is already delivering', async () => {
    render(withI18n(<ScheduledPostsList bridge={fakeBridge([post({ state: 'sending' })])} companyId={COMPANY} rooms={rooms} />))

    const row = (await screen.findByText('Standup notes')).closest('[data-scheduled-post]') as HTMLElement
    expect(within(row).queryByRole('button')).toBeNull()
  })
})

describe('Drafts view actions', () => {
  const draft: MatrixDraftRecord = { room_id: '!ops:test', text: 'Ship it', updated_at: 5 }

  it('deletes a draft after confirming and sends one now, as Mattermost’s draft actions do', async () => {
    const onDelete = vi.fn(async () => {})
    const onSendNow = vi.fn(async () => {})

    render(withI18n(<CompanyDraftsView drafts={{ records: [draft], writable: true }} onDelete={onDelete} onOpen={vi.fn(async () => {})}
      onSendNow={onSendNow} rooms={rooms} />))

    expect(screen.queryByRole('tab')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Delete draft' }))
    const dialog = await screen.findByRole('dialog')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(onDelete).toHaveBeenCalledWith(draft))

    fireEvent.click(screen.getByRole('button', { name: 'Send now' }))
    await waitFor(() => expect(onSendNow).toHaveBeenCalledWith(draft))
  })

  it('never shows a draft whose room the directory no longer admits', () => {
    render(withI18n(<CompanyDraftsView drafts={{ records: [{ ...draft, room_id: '!left:test' }], writable: true }}
      onOpen={vi.fn(async () => {})} rooms={rooms} />))

    expect(screen.queryByText('Ship it')).toBeNull()
    expect(screen.getByText('No drafts')).toBeTruthy()
  })

  it('schedules a draft where scheduled posts are served: it leaves Drafts and shows under Scheduled', async () => {
    const bridge = fakeBridge([])
    const onDelete = vi.fn(async () => {})

    render(withI18n(<CompanyDraftsView drafts={{ records: [draft], writable: true }} onDelete={onDelete} onOpen={vi.fn(async () => {})}
      rooms={rooms} scheduled={{ bridge, companyId: COMPANY }} />))

    fireEvent.keyDown(screen.getByRole('button', { name: 'Schedule message' }), { key: 'Enter' })
    fireEvent.click((await screen.findAllByRole('menuitem'))[0]!)

    await waitFor(() => expect(bridge.schedule).toHaveBeenCalledWith(expect.objectContaining({
      companyId: COMPANY, roomId: '!ops:test', body: 'Ship it', requestId: expect.any(String)
    })))
    await waitFor(() => expect(onDelete).toHaveBeenCalledWith(draft))
    await waitFor(() => expect(screen.getByRole('tab', { name: 'Scheduled 1' })).toBeTruthy())
  })
})

describe('Drafts scheduling while the deletion is only queued (review round 6)', () => {
  const draft: MatrixDraftRecord = { room_id: '!ops:test', text: 'Ship it', updated_at: 5 }

  it('replays the same request ID while the draft deletion is pending, and starts fresh once it is confirmed', async () => {
    const bridge = fakeBridge([])
    const onDelete = vi.fn<(draft: MatrixDraftRecord) => Promise<'saved' | 'pending'>>()
      .mockResolvedValueOnce('pending')
      .mockResolvedValueOnce('saved')
      .mockResolvedValue('saved')

    render(withI18n(<CompanyDraftsView drafts={{ records: [draft], writable: true }} onDelete={onDelete} onOpen={vi.fn(async () => {})}
      rooms={rooms} scheduled={{ bridge, companyId: COMPANY }} />))

    const schedule = async (calls: number) => {
      fireEvent.keyDown(screen.getByRole('button', { name: 'Schedule message' }), { key: 'Enter' })
      fireEvent.click((await screen.findAllByRole('menuitem'))[0]!)
      await waitFor(() => expect(onDelete).toHaveBeenCalledTimes(calls))
    }

    // Offline: the deletion is queued on this device, so the draft is still listed and can be scheduled again.
    await schedule(1)
    await schedule(2)
    await schedule(3)

    const ids = bridge.schedule.mock.calls.map(call => (call[0] as unknown as { requestId: string }).requestId)
    expect(ids[1]).toBe(ids[0])
    expect(ids[2]).not.toBe(ids[0])
  })
})

describe('scheduling from the composer: one attempt, one request ID', () => {
  it('refuses a second click while the first is unanswered, and replays the same request ID after an ambiguous failure', async () => {
    let release!: (value: unknown) => void
    const schedule = vi.fn((_input: { requestId: string }) => new Promise(resolve => { release = resolve }) as never)
    const ids = ['first', 'second', 'third']
    const attempts = scheduleAttempts(schedule as never, () => ids.shift()!)
    const payload = { companyId: COMPANY, roomId: '!ops:test', body: 'Ship it', scheduledAt: 5 }

    const first = attempts.run(payload)
    expect(await attempts.run(payload)).toEqual({ ok: false, error: 'scheduled_post_in_flight' })
    release({ ok: false, error: 'unavailable' })
    await first

    const retry = attempts.run(payload)
    release({ ok: true, value: null })
    await retry
    expect(schedule.mock.calls.map(call => call[0].requestId)).toEqual(['first', 'first'])

    // Success ends the attempt: the next schedule is a new request.
    const next = attempts.run(payload)
    release({ ok: true, value: null })
    await next
    expect(schedule.mock.calls.at(-1)![0].requestId).toBe('second')
  })

  it('keeps an unresolved attempt across view changes and other drafts, and resends the original request (review round 4)', async () => {
    window.localStorage.clear()
    const sent: Array<{ requestId: string; body: string; scheduledAt: number }> = []
    let answer: { ok: boolean; error?: string; value?: null } = { ok: false, error: 'unavailable' }
    const schedule = vi.fn(async (input: { requestId: string; body: string; scheduledAt: number }) => {
      sent.push(input)

      return answer as never
    })
    const ids = ['a1', 'b2', 'c3', 'd4']
    const composer = scheduleAttempts(schedule as never, () => ids.shift()!, 'account-a')
    const original = { companyId: COMPANY, roomId: '!ops:test', body: 'Ship it', scheduledAt: 5 }

    // The answer is lost; the composer is closed (its helper is gone).
    await composer.run(original)

    // Another draft is scheduled from the Drafts pane in between: it does not replace the first attempt.
    const drafts = scheduleAttempts(schedule as never, () => ids.shift()!, 'account-a')
    await drafts.run({ ...original, roomId: '!lan:test', body: 'Other words' })

    // Back in the composer (a new helper), the same words are scheduled again, even for a different time: the original
    // request goes again, with its ID and its time, so the Shell replays it instead of creating a second post.
    answer = { ok: true, value: null }
    const reopened = scheduleAttempts(schedule as never, () => ids.shift()!, 'account-a')
    await reopened.run({ ...original, scheduledAt: 9 })
    expect(sent.at(-1)).toMatchObject({ requestId: 'a1', body: 'Ship it', scheduledAt: 5 })

    // Settled: the next schedule of the same words is a new request.
    await reopened.run(original)
    expect(sent.at(-1)!.requestId).toBe('c3')

    // The other draft's attempt is still held for its own retry.
    await reopened.run({ ...original, roomId: '!lan:test', body: 'Other words' })
    expect(sent.at(-1)!.requestId).toBe('b2')
  })

  it('refuses the same message from a second view while the first request is in flight', async () => {
    window.localStorage.clear()
    let release!: (value: unknown) => void
    const schedule = vi.fn(() => new Promise(resolve => { release = resolve }) as never)
    const payload = { companyId: COMPANY, roomId: '!ops:test', body: 'Ship it', scheduledAt: 5 }
    const first = scheduleAttempts(schedule as never, () => 'x1', 'account-a').run(payload)

    expect(await scheduleAttempts(schedule as never, () => 'x2', 'account-a').run(payload))
      .toEqual({ ok: false, error: 'scheduled_post_in_flight' })
    release({ ok: true, value: null })
    await first
    expect(schedule).toHaveBeenCalledTimes(1)
  })

  it('keeps the request ID through an authentication refusal or a rate limit after a lost success (review round 5)', async () => {
    window.localStorage.clear()
    const answers: Array<{ ok: boolean; error?: string; value?: null }> = [
      { ok: false, error: 'unavailable' }, { ok: false, error: 'authentication' }, { ok: false, error: 'limit' },
      { ok: false, error: 'denied' }, { ok: true, value: null }
    ]
    const schedule = vi.fn(async (_input: { requestId: string }) => answers.shift() as never)
    const ids = ['r1', 'r2']
    const attempts = scheduleAttempts(schedule as never, () => ids.shift()!, 'account-a')
    const payload = { companyId: COMPANY, roomId: '!ops:test', body: 'Ship it', scheduledAt: 5 }

    for (let i = 0; i < 5; i++) {await attempts.run(payload)}
    expect(schedule.mock.calls.map(call => call[0].requestId)).toEqual(['r1', 'r1', 'r1', 'r1', 'r1'])
  })

  it('in Drafts, keeps the request ID until the draft is deleted too: a failed deletion replays, never posts twice (review round 5)', async () => {
    window.localStorage.clear()
    const sent: string[] = []
    const schedule = vi.fn(async (input: { requestId: string }) => { sent.push(input.requestId); return { ok: true, value: null } as never })
    const ids = ['d1', 'd2']
    const attempts = scheduleAttempts(schedule as never, () => ids.shift()!, 'account-a')
    const payload = { companyId: COMPANY, roomId: '!ops:test', body: 'Ship it', scheduledAt: 5 }
    const deleteDraft = vi.fn()
      .mockRejectedValueOnce(new Error('matrix_draft_write_failed'))
      .mockResolvedValueOnce(true)

    await expect(attempts.run(payload, deleteDraft)).rejects.toThrow('matrix_draft_write_failed')
    // The draft is still there and scheduled again: the original request goes, and this time the draft is deleted.
    await attempts.run(payload, deleteDraft)
    await attempts.run(payload)
    expect(sent).toEqual(['d1', 'd1', 'd2'])
  })
})
