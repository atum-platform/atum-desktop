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
import { ScheduledPostsList } from './scheduled-posts'

const COMPANY = '00000000-0000-4000-8000-00000000c0de'
const rooms: CompanyActivityRoomLabel[] = [
  { roomId: '!ops:test', kind: 'channel', name: 'ops' },
  { roomId: '!lan:test', kind: 'conversation', name: 'Lan' }
]

afterEach(cleanup)

function post(over: Partial<MatrixScheduledPost> = {}): MatrixScheduledPost {
  return { id: 'p1', companyId: COMPANY, roomId: '!ops:test', body: 'Standup notes', scheduledAt: Date.UTC(2026, 11, 3, 2), createdAt: 1, updatedAt: 1, ...over }
}

function fakeBridge(posts: MatrixScheduledPost[]) {
  let list = [...posts]
  const bridge = {
    list: vi.fn(async () => ({ ok: true as const, value: list })),
    schedule: vi.fn(async (input: { roomId: string; body: string; scheduledAt: number }) => {
      const created = post({ id: `p${list.length + 1}`, roomId: input.roomId, body: input.body, scheduledAt: input.scheduledAt })
      list = [...list, created]

      return { ok: true as const, value: created }
    }),
    update: vi.fn(async (input: { id: string; body?: string; scheduledAt?: number }) => {
      list = list.map(item => item.id === input.id ? { ...item, ...(input.body ? { body: input.body } : {}), ...(input.scheduledAt ? { scheduledAt: input.scheduledAt } : {}) } : item)

      return { ok: true as const, value: list.find(item => item.id === input.id)! }
    }),
    cancel: vi.fn(async (input: { id: string }) => {
      list = list.filter(item => item.id !== input.id)

      return { ok: true as const, value: null }
    }),
    sendNow: vi.fn(async (input: { id: string }) => {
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
    expect(matrixScheduledPostsBridge({ scheduledPosts: fakeBridge([]) })).toBeTruthy()
  })
})

describe('Scheduled tab', () => {
  it('lists what the directory still admits, soonest first, and says why a failed one did not go', async () => {
    const bridge = fakeBridge([
      post({ id: 'later', scheduledAt: Date.UTC(2026, 11, 9) }),
      post({ id: 'gone', roomId: '!removed:test' }),
      post({ id: 'failed', roomId: '!lan:test', error: 'no_channel_member', scheduledAt: Date.UTC(2026, 11, 2) })
    ])

    render(withI18n(<ScheduledPostsList bridge={bridge} companyId={COMPANY} rooms={rooms} />))

    await waitFor(() => expect(document.querySelectorAll('[data-scheduled-post]')).toHaveLength(2))
    expect([...document.querySelectorAll('[data-scheduled-post]')].map(row => row.getAttribute('data-scheduled-post'))).toEqual(['failed', 'later'])
    expect(screen.getByRole('alert').textContent).toContain('You’re no longer in this channel')
  })

  it('edits a scheduled post, and sends it now after confirming', async () => {
    const bridge = fakeBridge([post()])

    render(withI18n(<ScheduledPostsList bridge={bridge} companyId={COMPANY} rooms={rooms} />))
    const row = (await screen.findByText('Standup notes')).closest('[data-scheduled-post="p1"]') as HTMLElement

    fireEvent.click(within(row).getByRole('button', { name: 'Edit' }))
    fireEvent.change(within(row).getByRole('textbox', { name: 'Edit' }), { target: { value: 'Standup notes v2' } })
    fireEvent.click(within(row).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(bridge.update).toHaveBeenCalledWith({ companyId: COMPANY, id: 'p1', body: 'Standup notes v2' }))
    await screen.findByText('Standup notes v2')

    fireEvent.click(within(document.querySelector('[data-scheduled-post="p1"]') as HTMLElement).getByRole('button', { name: 'Send now' }))
    const confirm = await screen.findByRole('dialog')
    expect(confirm.textContent).toContain('This message will be sent to ops now.')
    fireEvent.click(within(confirm).getByRole('button', { name: 'Send now' }))
    await waitFor(() => expect(bridge.sendNow).toHaveBeenCalledWith({ companyId: COMPANY, id: 'p1' }))
    await waitFor(() => expect(document.querySelector('[data-scheduled-post]')).toBeNull())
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
