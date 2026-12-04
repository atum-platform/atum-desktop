import { createClient, EventType, type MatrixEvent, Method, Room } from 'matrix-js-sdk'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { MatrixMessage, MatrixRoom } from '../../shared/matrix'
import { parseMatrixCompanyMentionsPage } from '../../shared/matrix-company-activity'
import { MATRIX_COMPANY_CHANNEL_TYPE } from '../../shared/matrix-company-channel-room'

import { MATRIX_COMPANY_MENTIONS_PAGE, matrixCompanyMentionsPage } from './company-mentions'

const ME = '@me:test'
const LINH = '@linh:test'

afterEach(() => vi.restoreAllMocks())

function projected(id: string, companyId: string, membership = 'join'): MatrixRoom {
  return { id, name: id, membership, encrypted: false, companyChannel: { companyId, channelId: `ch-${id}` } }
}

function project(event: MatrixEvent): MatrixMessage {
  const relation = event.getContent()['m.relates_to'] as { event_id?: string } | undefined

  return {
    id: event.getId()!,
    sender: event.getSender()!,
    body: (event.getContent().body as string | undefined) ?? '',
    timestamp: event.getTs(),
    own: event.getSender() === ME,
    encrypted: false,
    decryptionFailed: false,
    pending: false,
    failed: false,
    attachment: false,
    ...(relation?.event_id ? { thread: true as const, threadRootId: relation.event_id } : {})
  }
}

function notification(roomId: string, id: string, body: string, extra: Record<string, unknown> = {}, read = false) {
  return {
    room_id: roomId,
    read,
    ts: 1,
    actions: ['notify', { set_tweak: 'highlight' }],
    event: {
      type: EventType.RoomMessage,
      event_id: id,
      sender: LINH,
      origin_server_ts: 100,
      content: { msgtype: 'm.text', body, 'm.mentions': { user_ids: [ME] } },
      ...extra
    }
  }
}

function setup(rows: unknown[], next?: string) {
  const client = createClient({ baseUrl: 'https://matrix.test', userId: ME })
  const rooms = new Map<string, Room>()

  for (const id of ['!acme:test', '!other:test', '!left:test']) {
    const room = new Room(id, client, ME)
    vi.spyOn(room, 'getType').mockReturnValue(MATRIX_COMPANY_CHANNEL_TYPE)
    vi.spyOn(room, 'getMyMembership').mockReturnValue(id === '!left:test' ? 'leave' : 'join')
    rooms.set(id, room)
  }

  vi.spyOn(client, 'getRoom').mockImplementation(id => rooms.get(id ?? '') ?? null)
  const request = vi.spyOn(client.http, 'authedRequest').mockResolvedValue({ notifications: rows, ...(next ? { next_token: next } : {}) })

  return { client, request, rooms }
}

describe("Recent mentions from the server's highlight history", () => {
  it('asks the server for highlights only, one page at a time, continuing from the token', async () => {
    const { client, request } = setup([], 'next-1')
    const page = await matrixCompanyMentionsPage(client, () => [projected('!acme:test', 'acme')], 'acme', new Set(['!acme:test', '!other:test', '!left:test']), project, 'from-0')

    expect(request).toHaveBeenCalledExactlyOnceWith(Method.Get, '/notifications', {
      only: 'highlight', limit: String(MATRIX_COMPANY_MENTIONS_PAGE), from: 'from-0'
    })
    expect(page).toEqual({ items: [], next: 'next-1' })
  })

  it("keeps one company's joined rooms, drops redactions and anything unreadable, and opens at the exact event", async () => {
    const { client } = setup([
      notification('!acme:test', '$old', '@me please review', {}, true),
      notification('!acme:test', '$thread', '@me in thread', { content: {
        msgtype: 'm.text', body: '@me in thread', 'm.relates_to': { rel_type: 'm.thread', event_id: '$root' }
      } }),
      notification('!other:test', '$elsewhere', '@me other company'),
      notification('!left:test', '$left', '@me after leaving'),
      notification('!unknown:test', '$unknown', '@me unknown room'),
      notification('!acme:test', '$gone', '', { content: {}, unsigned: { redacted_because: { type: 'm.room.redaction' } } }),
      notification('!acme:test', '$state', 'x', { type: 'm.room.topic' })
    ])
    const rooms = [projected('!acme:test', 'acme'), projected('!other:test', 'beta'), projected('!left:test', 'acme', 'leave')]

    const page = await matrixCompanyMentionsPage(client, () => rooms, 'acme', new Set(['!acme:test', '!other:test', '!left:test']), project)

    expect(page.items.map(item => [item.roomId, item.eventId, item.unread, item.threadRootId])).toEqual([
      ['!acme:test', '$old', false, undefined],
      ['!acme:test', '$thread', true, '$root']
    ])
    expect(page.items.every(item => item.kind === 'mention' && item.companyId === 'acme')).toBe(true)
    expect(page.next).toBeUndefined()
  })

  it('prefers the copy this device holds, so a message redacted since is left out', async () => {
    const { client, rooms } = setup([notification('!acme:test', '$m', '@me hi')])
    const held = { getId: () => '$m', isRedacted: () => true } as unknown as MatrixEvent
    vi.spyOn(rooms.get('!acme:test')!, 'findEventById').mockReturnValue(held)

    expect((await matrixCompanyMentionsPage(client, () => [projected('!acme:test', 'acme')], 'acme', new Set(['!acme:test', '!other:test', '!left:test']), project)).items).toEqual([])
  })

  it('keeps only rooms the current Shell directory admits, read after the server answers', async () => {
    const rows = [notification('!acme:test', '$kept', '@me kept'), notification('!other:test', '$revoked', '@me revoked')]
    const { client, request } = setup(rows)
    let rooms = [projected('!acme:test', 'acme'), projected('!other:test', 'acme')]

    // Shell revoked !other while the request was in flight; Matrix still had it joined.
    request.mockImplementation(async () => {
      rooms = [projected('!acme:test', 'acme')]

      return { notifications: rows }
    })

    const narrowed = await matrixCompanyMentionsPage(client, () => rooms, 'acme', new Set(['!acme:test', '!other:test']), project)
    expect(narrowed.items.map(item => item.eventId)).toEqual(['$kept'])

    request.mockResolvedValue({ notifications: rows })
    const directory = await matrixCompanyMentionsPage(
      client, () => [projected('!acme:test', 'acme'), projected('!other:test', 'acme')], 'acme', new Set(['!acme:test']), project
    )
    expect(directory.items.map(item => item.eventId)).toEqual(['$kept'])
  })

  it('reads the page strictly on the renderer side', () => {
    const item = {
      companyId: 'acme', roomId: '!acme:test', eventId: '$m', kind: 'mention', body: 'hi', senderId: LINH, sentAt: 1, unread: true
    }

    expect(parseMatrixCompanyMentionsPage({ items: [item], next: 't' })).toEqual({ items: [item], next: 't' })
    expect(parseMatrixCompanyMentionsPage({ items: [{ ...item, kind: 'thread_reply' }] })).toBeUndefined()
    expect(parseMatrixCompanyMentionsPage({ items: [{ ...item, eventId: '~local' }] })).toBeUndefined()
    expect(parseMatrixCompanyMentionsPage({ items: 'nope' })).toBeUndefined()
    expect(parseMatrixCompanyMentionsPage(null)).toBeUndefined()
  })
})
