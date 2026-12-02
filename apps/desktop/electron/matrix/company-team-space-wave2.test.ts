import { describe, expect, it, vi } from 'vitest'

import { MatrixCompanyNativeError } from '../../shared/matrix-company-ai'
import type { MatrixCompanyMessageSearchTarget } from '../../shared/matrix-company-search'

import {
  handleTeamSpaceScheduled,
  requestTeamSpaceWave2,
  TEAM_SPACE_WAVE2_NONE,
  type TeamSpaceScheduledContext,
  teamSpaceWave2CapabilityCache,
  type TeamSpaceWave2Route,
  teamSpaceWave2Routes
} from './company-team-space-wave2'

const companyId = '00000000-0000-4000-8000-00000000c0de'
const channelId = '00000000-0000-4000-8000-0000000000c1'
const conversationId = '00000000-0000-4000-8000-0000000000d1'
const postId = '00000000-0000-4000-8000-0000000000a1'
const requestId = '00000000-0000-4000-8000-0000000000e1'
const caps = { messageSearch: false, fileSearch: false, scheduledPosts: true, channelModeration: false }

const targets: MatrixCompanyMessageSearchTarget[] = [
  { channelId, roomId: '!ops:test', channelName: 'ops', state: 'active', authorityGeneration: 1, channelGeneration: 1 },
  { targetType: 'conversation', channelId: conversationId, roomId: '!lan:test', channelName: 'Lan', state: 'active',
    authorityGeneration: 1, channelGeneration: 1 }
]

function row(over: Record<string, unknown> = {}) {
  return { id: postId, revision: 2, targetKind: 'channel', targetId: channelId, sendAt: '2026-12-03T02:00:00.000Z',
    state: 'scheduled', eventId: null, failure: null,
    content: { msgtype: 'm.text', body: 'Standup', 'm.relates_to': { rel_type: 'm.thread', event_id: '$root' } }, ...over }
}

function context(answer: (route: TeamSpaceWave2Route) => unknown, served = caps): TeamSpaceScheduledContext & { call: ReturnType<typeof vi.fn> } {
  const ui = { mainFrame: { url: 'atum-matrix://ui/matrix.html' } }

  return {
    event: { sender: ui, senderFrame: ui.mainFrame } as never, ui: ui as never, uiUrl: ui.mainFrame.url,
    enabled: true, closing: false, available: () => true,
    capabilities: vi.fn(async () => served),
    targets: vi.fn(async () => targets),
    call: vi.fn(async (_companyId: string, route: TeamSpaceWave2Route) => answer(route))
  }
}

describe('Team Space Wave 2 transport', () => {
  it('sends wire 1.13, and the Matrix token only where message search asks for it', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ schemaVersion: 1, items: [] }), {
      status: 200, headers: { 'content-type': 'application/json' }
    }))

    vi.stubGlobal('fetch', fetchMock)

    const native = { resource: 'https://shell.test/api/matrix/v1', accessToken: 'domain', signal: new AbortController().signal,
      scope: 's', assertCurrent: () => {}, journal: {} as never }

    await requestTeamSpaceWave2(native, teamSpaceWave2Routes.search(companyId, { query: 'launch', limit: 25 }), 'matrix')
    await requestTeamSpaceWave2(native, teamSpaceWave2Routes.scheduledList(companyId), 'matrix')

    const [search, list] = fetchMock.mock.calls as unknown as Array<[string, RequestInit]>
    expect(search[0]).toBe(`https://shell.test/api/matrix/v1/companies/${companyId}/search`)
    expect(search[1].headers).toMatchObject({ Authorization: 'Bearer domain', 'Atum-Company-Wire': '1.13',
      'X-Atum-Matrix-Authorization': 'Bearer matrix' })
    expect(list[1].headers).toMatchObject({ 'Atum-Company-Wire': '1.13' })
    expect(list[1].headers).not.toHaveProperty('X-Atum-Matrix-Authorization')
    await expect(requestTeamSpaceWave2(native, teamSpaceWave2Routes.search(companyId, { query: 'x', limit: 1 })))
      .rejects.toThrow('matrix_company_authentication')
    vi.unstubAllGlobals()
  })

  it('reads capabilities at most every five minutes, and treats an older or failing Shell as serving nothing', async () => {
    let now = 0
    const read = vi.fn(async () => ({ schemaVersion: 1, ...caps }))
    const cache = teamSpaceWave2CapabilityCache(read, () => now)

    await expect(cache.get()).resolves.toEqual(caps)
    now = 4 * 60_000
    await cache.get()
    expect(read).toHaveBeenCalledTimes(1)
    now = 6 * 60_000
    await cache.get()
    expect(read).toHaveBeenCalledTimes(2)

    const failing = teamSpaceWave2CapabilityCache(async () => { throw new MatrixCompanyNativeError('missing') }, () => now)
    await expect(failing.get()).resolves.toEqual(TEAM_SPACE_WAVE2_NONE)
    const malformed = teamSpaceWave2CapabilityCache(async () => ({ schemaVersion: 1, messageSearch: 'yes' }), () => now)
    await expect(malformed.get()).resolves.toEqual(TEAM_SPACE_WAVE2_NONE)
  })
})

describe('scheduled posts on the Shell', () => {
  it('answers availability from the capability, and refuses everything else while it is off', async () => {
    const off = context(() => null, { ...caps, scheduledPosts: false })

    await expect(handleTeamSpaceScheduled({ op: 'available' }, off)).resolves.toEqual({ ok: true, value: false })
    await expect(handleTeamSpaceScheduled({ op: 'list', companyId }, off)).resolves.toEqual({ ok: false, error: 'unavailable' })
    expect(off.call).not.toHaveBeenCalled()
  })

  it('lists only rows whose target the current directory admits, placed in that room', async () => {
    const value = context(() => ({ schemaVersion: 1, items: [
      row(),
      row({ id: '00000000-0000-4000-8000-0000000000a2', targetId: '00000000-0000-4000-8000-0000000000ff' }),
      row({ id: '00000000-0000-4000-8000-0000000000a3', targetKind: 'conversation', targetId: conversationId, state: 'failed',
        failure: 'posting_denied', content: { msgtype: 'm.text', body: 'Hi Lan' } })
    ] }))

    await expect(handleTeamSpaceScheduled({ op: 'list', companyId }, value)).resolves.toEqual({ ok: true, value: [
      { id: postId, companyId, roomId: '!ops:test', threadRootId: '$root', body: 'Standup',
        scheduledAt: Date.UTC(2026, 11, 3, 2), revision: 2, state: 'scheduled' },
      { id: '00000000-0000-4000-8000-0000000000a3', companyId, roomId: '!lan:test', body: 'Hi Lan',
        scheduledAt: Date.UTC(2026, 11, 3, 2), revision: 2, state: 'failed', error: 'no_channel_permission' }
    ] })
  })

  it('schedules into a directory room by its target, and never into a room the directory does not admit', async () => {
    const value = context(() => ({ schemaVersion: 1, item: { ...row(), replayed: false } }))

    await expect(handleTeamSpaceScheduled({ op: 'schedule', companyId, roomId: '!ops:test', threadRootId: '$root', body: 'Standup',
      scheduledAt: Date.UTC(2026, 11, 3, 2), requestId }, value)).resolves.toMatchObject({ ok: true, value: { id: postId } })
    expect(value.call).toHaveBeenCalledWith(companyId, {
      method: 'POST', path: `/companies/${companyId}/scheduled-posts`,
      body: { requestId, targetKind: 'channel', targetId: channelId, sendAt: '2026-12-03T02:00:00.000Z', body: 'Standup',
        threadRootEventId: '$root' }
    })

    await expect(handleTeamSpaceScheduled({ op: 'schedule', companyId, roomId: '!elsewhere:test', body: 'x',
      scheduledAt: 1, requestId }, value)).resolves.toEqual({ ok: false, error: 'denied' })
    expect(value.call).toHaveBeenCalledTimes(1)
  })

  it('edits and cancels at the read revision, and reports a stale one as a conflict', async () => {
    const value = context(route => {
      if (route.path.endsWith('/cancel')) {throw new MatrixCompanyNativeError('conflict')}

      return { schemaVersion: 1, item: row({ revision: 3 }) }
    })

    await expect(handleTeamSpaceScheduled({ op: 'update', companyId, id: postId, roomId: '!ops:test', expectedRevision: 2, body: 'Later',
      scheduledAt: Date.UTC(2026, 11, 4), requestId }, value)).resolves.toMatchObject({ ok: true, value: { revision: 3 } })
    expect(value.call).toHaveBeenCalledWith(companyId, expect.objectContaining({
      path: `/companies/${companyId}/scheduled-posts/${postId}`,
      body: { requestId, expectedRevision: 2, sendAt: '2026-12-04T00:00:00.000Z', body: 'Later' }
    }))
    await expect(handleTeamSpaceScheduled({ op: 'cancel', companyId, id: postId, expectedRevision: 2, requestId }, value))
      .resolves.toEqual({ ok: false, error: 'conflict' })
  })

  it('changes a row only while the directory still admits the room it was shown in (Send now, edit, reschedule)', async () => {
    const value = context(() => ({ schemaVersion: 1, item: row({ revision: 3 }) }))

    await expect(handleTeamSpaceScheduled({ op: 'update', companyId, id: postId, roomId: '!withdrawn:test', expectedRevision: 2,
      body: 'Later', scheduledAt: 5, requestId }, value)).resolves.toEqual({ ok: false, error: 'denied' })
    expect(value.call).not.toHaveBeenCalled()
  })

  it('keeps another client’s formatted text: read from the row, and sent back on a reschedule', async () => {
    const formatted = row({ content: { msgtype: 'm.text', body: 'Standup', format: 'org.matrix.custom.html',
      formatted_body: '<b>Standup</b>' } })
    const value = context(route => route.method === 'GET' ? { schemaVersion: 1, items: [formatted] } : { schemaVersion: 1, item: formatted })

    await expect(handleTeamSpaceScheduled({ op: 'list', companyId }, value)).resolves.toMatchObject({ ok: true,
      value: [{ formattedBody: '<b>Standup</b>' }] })
    await handleTeamSpaceScheduled({ op: 'update', companyId, id: postId, roomId: '!ops:test', expectedRevision: 2, body: 'Standup',
      formattedBody: '<b>Standup</b>', scheduledAt: Date.UTC(2026, 11, 4), requestId }, value)
    expect(value.call).toHaveBeenLastCalledWith(companyId, expect.objectContaining({
      body: expect.objectContaining({ formattedBody: '<b>Standup</b>' })
    }))
  })

  it('refuses requests outside the closed shape', async () => {
    const value = context(() => null)

    for (const input of [
      { op: 'list', companyId, extra: 1 },
      { op: 'schedule', companyId, roomId: '!ops:test', body: '  ', scheduledAt: 1, requestId },
      { op: 'cancel', companyId, id: postId, expectedRevision: 0, requestId },
      { op: 'sendNow', companyId, id: postId }
    ]) {
      await expect(handleTeamSpaceScheduled(input, value)).resolves.toEqual({ ok: false, error: 'invalid' })
    }
  })
})
