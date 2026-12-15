import {
  createClient,
  Direction,
  EventType,
  FeatureSupport,
  type MatrixClient,
  MatrixEvent,
  Method,
  NotificationCountType,
  ReceiptType,
  RelationType,
  Room,
  Thread
} from 'matrix-js-sdk'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { MatrixMessage } from '../../shared/matrix'
import { MATRIX_ASSISTANT_ROOM_TYPE } from '../../shared/matrix-assistant-room'
import { MATRIX_COMPANY_CHANNEL_TYPE, MATRIX_COMPANY_CONVERSATION_TYPE } from '../../shared/matrix-company-channel-room'
import { MATRIX_NOTES_SELF_ROOM_TYPE } from '../../shared/matrix-notes-self'

import { matrixMessage } from './message'
import { latestSettledEvent } from './read-receipts'
import { matrixThreadRoomKind } from './thread-room'
import {
  companyThreadContinuation,
  followMatrixThreadOnMention,
  followMatrixThreadsOnOfflineMentions,
  loadOlderCompanyMatrixThreads,
  loadOlderMatrixThreads,
  MATRIX_COMPANY_THREADS_MAX,
  MATRIX_THREAD_ATTENTION,
  matrixCompanyThreads,
  matrixRoomTimelineEvents,
  matrixThreadAttention,
  matrixThreads,
  readMatrixThread,
  sendMatrixThreadReply,
  setMatrixThreadFollow,
  validThreadRootId
} from './threads'

const OWNER = '@owner:test'
const LINH = '@linh:test'
const ROOM_ID = '!team:test'

function fixture() {
  const client = createClient({ baseUrl: 'https://matrix.test', userId: OWNER })
  const room = new Room(ROOM_ID, client, OWNER)
  vi.spyOn(room, 'getType').mockReturnValue(MATRIX_COMPANY_CHANNEL_TYPE)
  vi.spyOn(room, 'getMyMembership').mockReturnValue('join')
  const sendEvent = vi.spyOn(client, 'sendEvent').mockResolvedValue({ event_id: '$sent' })
  const setRoomAccountData = vi.spyOn(client, 'setRoomAccountData').mockResolvedValue({})

  return { client, room, sendEvent, setRoomAccountData }
}

function event(type: string, sender: string, content: Record<string, unknown>, id: string, timestamp = 1) {
  return new MatrixEvent({
    type,
    room_id: ROOM_ID,
    event_id: id,
    sender,
    origin_server_ts: timestamp,
    content
  })
}

function message(value: MatrixEvent, thread = false): MatrixMessage {
  return {
    id: value.getId()!,
    sender: value.getSender()!,
    body: value.getContent().body as string,
    timestamp: value.getTs(),
    own: value.getSender() === OWNER,
    encrypted: false,
    decryptionFailed: false,
    pending: false,
    failed: false,
    attachment: false,
    ...(thread ? { thread: true as const, threadRootId: '$root', replyTo: '$root' } : {})
  }
}

async function add(room: Room, ...events: MatrixEvent[]) {
  await room.addLiveEvents(events, { addToState: false })
  await new Promise(resolve => setTimeout(resolve, 0))
}

function attention(room: Room, content: Record<string, unknown>) {
  room.addAccountData([new MatrixEvent({ type: MATRIX_THREAD_ATTENTION, content })])
}

function groupRoom(f: ReturnType<typeof fixture>) {
  vi.mocked(f.room.getType).mockReturnValue(undefined)
  f.room.currentState.setStateEvents([new MatrixEvent({
    type: EventType.RoomCreate,
    state_key: '',
    room_id: ROOM_ID,
    event_id: '$create',
    sender: OWNER,
    content: { creator: OWNER }
  })])
}

function threadReply(id: string, rootId: string, timestamp: number) {
  return event(EventType.RoomMessage, LINH, {
    msgtype: 'm.text',
    body: 'Follow-up',
    'm.relates_to': { rel_type: RelationType.Thread, event_id: rootId, is_falling_back: true }
  }, id, timestamp)
}

afterEach(() => vi.restoreAllMocks())

describe('ordinary room thread rows', () => {
  it('merges standard and legacy rows only inside the cut window without reordering main or pending events', () => {
    const f = fixture()
    vi.mocked(f.room.getType).mockReturnValue(undefined)
    const first = event(EventType.RoomMessage, LINH, { msgtype: 'm.text', body: 'first' }, '$first', 30)
    const pending = event(EventType.RoomMessage, OWNER, { msgtype: 'm.text', body: 'pending' }, '~pending', 5)
    const last = event(EventType.RoomMessage, LINH, { msgtype: 'm.text', body: 'last' }, '$last', 40)
    const outside = event(EventType.RoomMessage, LINH, {
      msgtype: 'm.text', body: 'outside', 'io.atum.result': { invocation: 'old', transaction: 'old' }
    }, '$outside', 20)
    const legacy = event(EventType.RoomMessage, LINH, {
      msgtype: 'm.text', body: 'legacy', 'io.atum.result': { invocation: 'old', transaction: 'old' }
    }, '$legacy', 35)
    const standard = event(EventType.RoomMessage, LINH, {
      msgtype: 'm.text', body: 'standard',
      'm.relates_to': { rel_type: 'm.thread', event_id: '$first', 'm.in_reply_to': { event_id: '$first' } }
    }, '$standard', 37)
    vi.spyOn(f.room, 'getThreads').mockReturnValue([{ events: [first, outside, standard, legacy] }] as never)

    const mainWindow = [first, pending, last]
    const merged = matrixRoomTimelineEvents(f.room, f.room.getLiveTimeline(), mainWindow)

    expect(merged.map(value => value.getId())).toEqual(['$first', '~pending', '$legacy', '$standard', '$last'])
    expect(merged.filter(value => mainWindow.includes(value))).toEqual(mainWindow)
  })

  it('does not enumerate or merge thread rows in Team Space rooms', () => {
    const f = fixture()
    const main = [event(EventType.RoomMessage, LINH, { msgtype: 'm.text', body: 'main' }, '$main', 30)]
    const getThreads = vi.spyOn(f.room, 'getThreads')

    expect(matrixRoomTimelineEvents(f.room, f.room.getLiveTimeline(), main)).toBe(main)
    expect(getThreads).not.toHaveBeenCalled()
  })
})

describe('standard Matrix thread replies', () => {
  it('sends one flat m.thread relation rooted in a server message', async () => {
    const f = fixture()
    const root = event(EventType.RoomMessage, LINH, { msgtype: 'm.text', body: 'Launch?' }, '$root')
    // Remote SDK events can carry either null or undefined; only a real local status is pending.
    Reflect.set(root, 'status', undefined)
    await add(f.room, root)

    await expect(sendMatrixThreadReply(f.client, f.room, 'Tuesday', '$root', '$root', [LINH, LINH])).resolves.toBe(
      '$sent'
    )
    expect(f.sendEvent).toHaveBeenCalledExactlyOnceWith(ROOM_ID, '$root', EventType.RoomMessage, {
      msgtype: 'm.text',
      body: 'Tuesday',
      'm.relates_to': {
        'm.in_reply_to': { event_id: '$root' }
      },
      'm.mentions': { user_ids: [LINH] }
    }, undefined)
  })

  it('uses the same flat thread contract in a joined company DM', async () => {
    const f = fixture()
    vi.mocked(f.room.getType).mockReturnValue(MATRIX_COMPANY_CONVERSATION_TYPE)
    await add(f.room, event(EventType.RoomMessage, LINH, { msgtype: 'm.text', body: 'Launch?' }, '$root'))

    await expect(sendMatrixThreadReply(f.client, f.room, 'Tuesday', '$root')).resolves.toBe('$sent')
    expect(f.sendEvent).toHaveBeenCalledExactlyOnceWith(ROOM_ID, '$root', EventType.RoomMessage, expect.objectContaining({
      body: 'Tuesday',
      'm.relates_to': expect.objectContaining({ rel_type: RelationType.Thread, event_id: '$root' })
    }), undefined)
  })

  it.each([
    ['archived company channel', MATRIX_COMPANY_CHANNEL_TYPE],
    ['read-only company conversation', MATRIX_COMPANY_CONVERSATION_TYPE]
  ])('blocks replies in an %s before sending', async (_label, roomType) => {
    const f = fixture()
    vi.mocked(f.room.getType).mockReturnValue(roomType)
    vi.spyOn(f.room, 'maySendMessage').mockReturnValue(false)
    await add(f.room, event(EventType.RoomMessage, LINH, { msgtype: 'm.text', body: 'Launch?' }, '$root'))

    await expect(sendMatrixThreadReply(f.client, f.room, 'Tuesday', '$root')).rejects.toThrow(
      'matrix_thread_unavailable'
    )
    expect(f.sendEvent).not.toHaveBeenCalled()
  })

  it('rejects an unknown root, a sibling reply target and malformed event ids before sending', async () => {
    const f = fixture()
    await add(
      f.room,
      event(EventType.RoomMessage, LINH, { msgtype: 'm.text', body: 'Root' }, '$root'),
      event(EventType.RoomMessage, LINH, { msgtype: 'm.text', body: 'Sibling' }, '$sibling')
    )

    await expect(sendMatrixThreadReply(f.client, f.room, 'x', '$missing')).rejects.toThrow('matrix_message_changed')
    await expect(sendMatrixThreadReply(f.client, f.room, 'x', '$root', '$sibling')).rejects.toThrow(
      'matrix_message_changed'
    )
    await expect(sendMatrixThreadReply(f.client, f.room, 'x', '~local')).rejects.toThrow('matrix_message_changed')
    expect(f.sendEvent).not.toHaveBeenCalled()
  })

  it('rejects a thread reply as another thread root at every write boundary', async () => {
    const f = fixture()
    const root = event(EventType.RoomMessage, LINH, { msgtype: 'm.text', body: 'Root' }, '$root')
    const child = event(
      EventType.RoomMessage,
      LINH,
      {
        msgtype: 'm.text',
        body: 'Child',
        'm.relates_to': {
          rel_type: RelationType.Thread,
          event_id: '$root',
          'm.in_reply_to': { event_id: '$root' }
        }
      },
      '$child'
    )
    await add(f.room, root, child)

    await expect(sendMatrixThreadReply(f.client, f.room, 'nested', '$child')).rejects.toThrow(
      'matrix_message_changed'
    )
    await expect(setMatrixThreadFollow(f.client, f.room, '$child', true)).rejects.toThrow('matrix_message_changed')
    await expect(readMatrixThread(f.client, f.room, '$child')).rejects.toThrow('matrix_message_changed')
    expect(f.sendEvent).not.toHaveBeenCalled()
    expect(f.setRoomAccountData).not.toHaveBeenCalled()
  })

  it.each([MATRIX_ASSISTANT_ROOM_TYPE, MATRIX_NOTES_SELF_ROOM_TYPE, undefined])(
    'rejects thread actions in unsupported rooms of type %s',
    async type => {
      const f = fixture()

      if (type === undefined) {
        groupRoom(f)
        f.client.store.storeAccountDataEvents([new MatrixEvent({ type: EventType.Direct, content: { [LINH]: [ROOM_ID] } })])
        expect(matrixThreadRoomKind(f.room)).toBe('direct')
      } else {
        vi.mocked(f.room.getType).mockReturnValue(type)
      }

      await add(f.room, event(EventType.RoomMessage, LINH, { msgtype: 'm.text', body: 'Root' }, '$root'))
      await expect(sendMatrixThreadReply(f.client, f.room, 'x', '$root')).rejects.toThrow('matrix_thread_unavailable')
      await expect(setMatrixThreadFollow(f.client, f.room, '$root', true)).rejects.toThrow('matrix_thread_unavailable')
      await expect(readMatrixThread(f.client, f.room, '$root')).rejects.toThrow('matrix_thread_unavailable')
      expect(f.sendEvent).not.toHaveBeenCalled()
      expect(f.setRoomAccountData).not.toHaveBeenCalled()
    }
  )

  it('starts a group thread on an invited assistant answer with the native fallback on the wire', async () => {
    const f = fixture()
    groupRoom(f)
    f.sendEvent.mockRestore()
    f.room.currentState.setStateEvents([new MatrixEvent({
      type: EventType.RoomMember, state_key: '@assistant:test', room_id: ROOM_ID,
      sender: '@assistant:test', content: { membership: 'join' }
    })])

    const transport = vi.spyOn(f.client.http, 'authedRequest').mockResolvedValue({ event_id: '$sent' })
    await add(f.room, event(EventType.RoomMessage, '@assistant:test', { msgtype: 'm.text', body: 'An answer' }, '$root'))

    await expect(sendMatrixThreadReply(f.client, f.room, 'Follow-up', '$root', undefined, ['@assistant:test'])).resolves.toBe('$sent')

    expect(transport.mock.calls.at(-1)?.slice(0, 4)).toEqual([
      Method.Put,
      expect.stringContaining('/send/m.room.message/'),
      undefined,
      expect.objectContaining({
        'm.mentions': { user_ids: ['@assistant:test'] },
        'm.relates_to': {
          rel_type: RelationType.Thread,
          event_id: '$root',
          is_falling_back: true,
          'm.in_reply_to': { event_id: '$root' }
        }
      })
    ])
  })
})

describe('thread attention', () => {
  it('fails malformed account data closed to defaults and validates only server event ids', () => {
    const f = fixture()
    attention(f.room, { v: 1, followed: ['$root'], unfollowed: ['$root'] })
    expect(matrixThreadAttention(f.room)).toEqual({ followed: new Set(), unfollowed: new Set() })
    expect(validThreadRootId('$root')).toBe(true)
    expect(validThreadRootId('root')).toBe(false)
    expect(validThreadRootId('~local')).toBe(false)
  })

  it('writes an explicit follow or unfollow without changing channel access', async () => {
    const f = fixture()
    await add(f.room, event(EventType.RoomMessage, LINH, { msgtype: 'm.text', body: 'Root' }, '$root'))
    attention(f.room, { v: 1, followed: [], unfollowed: [] })

    await setMatrixThreadFollow(f.client, f.room, '$root', true)
    expect(f.setRoomAccountData).toHaveBeenCalledExactlyOnceWith(ROOM_ID, MATRIX_THREAD_ATTENTION, {
      v: 1,
      followed: ['$root'],
      unfollowed: []
    })

    f.setRoomAccountData.mockClear()
    attention(f.room, { v: 1, followed: ['$root'], unfollowed: [] })
    await setMatrixThreadFollow(f.client, f.room, '$root', false)
    expect(f.setRoomAccountData).toHaveBeenCalledExactlyOnceWith(ROOM_ID, MATRIX_THREAD_ATTENTION, {
      v: 1,
      followed: [],
      unfollowed: ['$root']
    })
  })

  it('bounds private follow preferences before another account-data write', async () => {
    const f = fixture()
    await add(f.room, event(EventType.RoomMessage, LINH, { msgtype: 'm.text', body: 'Root' }, '$new'))
    attention(f.room, {
      v: 1,
      followed: Array.from({ length: 1_000 }, (_, index) => `$followed-${index}`),
      unfollowed: []
    })

    await expect(setMatrixThreadFollow(f.client, f.room, '$new', true)).rejects.toThrow('matrix_thread_limit')
    expect(f.setRoomAccountData).not.toHaveBeenCalled()
  })

  it('ignores a malformed transcript thread mention for auto-follow, replies and unread counts', async () => {
    const f = fixture()
    const root = event(EventType.RoomMessage, LINH, { msgtype: 'm.text', body: 'Root' }, '$root', 10)
    const reply = event(EventType.RoomMessage, LINH, {
      msgtype: 'm.text', body: 'Hidden', 'm.mentions': { user_ids: [OWNER] },
      'm.relates_to': { rel_type: RelationType.Thread, event_id: '$root' }, 'io.atum.voice_transcript': null
    }, '$hidden', 20)
    reply.setPushDetails({ notify: true, tweaks: { highlight: true } })
    vi.spyOn(f.room, 'hasUserReadEvent').mockReturnValue(false)
    vi.spyOn(f.room, 'getThreads').mockReturnValue([{
      id: '$root', rootEvent: root, events: [root, reply], length: 1, replyToEvent: reply, hasCurrentUserParticipated: false
    }] as never)
    vi.spyOn(f.room, 'getThreadUnreadNotificationCount').mockReturnValue(1)
    await expect(followMatrixThreadOnMention(f.client, f.room, reply)).resolves.toBe(false)
    expect(matrixThreads(f.room, OWNER, value => matrixMessage(value, OWNER, new Set(), f.room))).toMatchObject([
      { followed: false, unread: false, highlights: 0, replyCount: 0, replies: [], lastActivityAt: 10 }
    ])
  })

  it('projects bounded replies, participants, unread state and manual unfollow precedence', () => {
    const f = fixture()
    const root = event(EventType.RoomMessage, LINH, { msgtype: 'm.text', body: 'Root' }, '$root', 10)
    const reply = event(
      EventType.RoomMessage,
      OWNER,
      {
        msgtype: 'm.text',
        body: 'Reply',
        'm.relates_to': {
          rel_type: RelationType.Thread,
          event_id: '$root',
          'm.in_reply_to': { event_id: '$root' }
        }
      },
      '$reply',
      20
    )
    attention(f.room, { v: 1, followed: [], unfollowed: ['$root'] })
    vi.spyOn(f.room, 'getThreads').mockReturnValue([
      {
        rootEvent: root,
        events: [root, reply],
        length: 1,
        replyToEvent: reply,
        hasCurrentUserParticipated: true
      }
    ] as never)
    vi.spyOn(f.room, 'getThreadUnreadNotificationCount').mockImplementation((_id, type) =>
      type === NotificationCountType.Highlight ? 2 : 1
    )

    expect(matrixThreads(f.room, OWNER, value => message(value, value === reply))).toEqual([
      {
        root: message(root),
        replies: [message(reply, true)],
        participantIds: [LINH, OWNER],
        replyCount: 1,
        lastActivityAt: 20,
        unread: true,
        highlights: 2,
        followed: false
      }
    ])
  })

  it("follows a thread you started, as Mattermost does, until you unfollow it", () => {
    const f = fixture()
    const root = event(EventType.RoomMessage, OWNER, { msgtype: 'm.text', body: 'My question' }, '$root', 10)
    const reply = threadReply('$reply', '$root', 20)
    vi.spyOn(f.room, 'getThreads').mockReturnValue([
      { rootEvent: root, events: [root, reply], length: 1, replyToEvent: reply, hasCurrentUserParticipated: false }
    ] as never)
    vi.spyOn(f.room, 'getThreadUnreadNotificationCount').mockReturnValue(0)

    expect(matrixThreads(f.room, OWNER, value => message(value, value === reply))[0]?.followed).toBe(true)

    attention(f.room, { v: 1, followed: [], unfollowed: ['$root'] })
    expect(matrixThreads(f.room, OWNER, value => message(value, value === reply))[0]?.followed).toBe(false)
  })

  it('loads a cold room\'s thread list through the pinned SDK, then pages it backwards until the server has no more', async () => {
    const f = fixture()
    const previous = Thread.hasServerSideListSupport
    Thread.setServerSideListSupport(FeatureSupport.Stable)
    vi.spyOn(f.client, 'supportsThreads').mockReturnValue(true)
    // A room this window never opened: the SDK has no thread timeline sets for it yet.
    expect(f.room.threadsTimelineSets).toHaveLength(0)
    const list = vi.spyOn(f.client, 'createThreadListMessagesRequest').mockResolvedValue({ chunk: [], end: 'older' } as never)
    const paginate = vi.spyOn(f.client, 'paginateEventTimeline').mockImplementation(async timeline => {
      timeline.setPaginationToken(null, Direction.Backward)

      return false
    })

    try {
      await expect(loadOlderMatrixThreads(f.client, f.room)).resolves.toBe(true)
      expect(f.room.threadsTimelineSets).toHaveLength(2)
      expect(list).toHaveBeenCalledTimes(2)
      expect(paginate).not.toHaveBeenCalled()

      await expect(loadOlderMatrixThreads(f.client, f.room)).resolves.toBe(false)
      expect(paginate).toHaveBeenCalledExactlyOnceWith(f.room.threadsTimelineSets[0]!.getLiveTimeline(), { backwards: true, limit: 25 })
      await expect(loadOlderMatrixThreads(f.client, f.room)).resolves.toBe(false)
      expect(paginate).toHaveBeenCalledOnce()
      expect(list).toHaveBeenCalledTimes(2)
    } finally {
      Thread.setServerSideListSupport(previous)
    }
  })

  it('retries a room whose first list read failed instead of calling it exhausted', async () => {
    const f = fixture()
    const previous = Thread.hasServerSideListSupport
    Thread.setServerSideListSupport(FeatureSupport.Stable)
    vi.spyOn(f.client, 'supportsThreads').mockReturnValue(true)
    const list = vi.spyOn(f.client, 'createThreadListMessagesRequest')
      .mockRejectedValueOnce(new Error('M_LIMIT_EXCEEDED'))
      .mockResolvedValue({ chunk: [], end: 'older' } as never)

    try {
      await expect(loadOlderMatrixThreads(f.client, f.room)).rejects.toThrow('M_LIMIT_EXCEEDED')
      await expect(loadOlderMatrixThreads(f.client, f.room)).resolves.toBe(true)
      expect(list.mock.calls.length).toBeGreaterThanOrEqual(3)
    } finally {
      Thread.setServerSideListSupport(previous)
    }
  })

  it('says there is nothing to page when the server has no thread support', async () => {
    const f = fixture()
    vi.spyOn(f.client, 'supportsThreads').mockReturnValue(false)
    const create = vi.spyOn(f.room, 'createThreadsTimelineSets')

    await expect(loadOlderMatrixThreads(f.client, f.room)).resolves.toBe(false)
    expect(create).not.toHaveBeenCalled()
  })

  it('pages a company a few rooms at a time and keeps a failed room pageable', async () => {
    const rooms = Array.from({ length: 9 }, (_, index) => ({ id: index }) as unknown as Room)
    let running = 0
    let peak = 0
    const load = vi.fn(async (room: Room) => {
      running += 1
      peak = Math.max(peak, running)
      await new Promise(resolve => setTimeout(resolve, 1))
      running -= 1
      if ((room as unknown as { id: number }).id === 3) {throw new Error('throttled')}

      return false
    })

    await expect(loadOlderCompanyMatrixThreads(rooms, load, 4)).resolves.toEqual({ hasMore: true })
    expect(load).toHaveBeenCalledTimes(9)
    expect(peak).toBeLessThanOrEqual(4)
    await expect(loadOlderCompanyMatrixThreads(rooms.slice(0, 2), async () => false)).resolves.toEqual({ hasMore: false })
    await expect(loadOlderCompanyMatrixThreads(rooms.slice(0, 2), async () => { throw new Error('down') }))
      .rejects.toThrow('matrix_thread_list_unavailable')
  })

  it('pages a bounded slice of rooms per request, continuing where it stopped, per company (review round 3)', async () => {
    const rooms = Array.from({ length: 20 }, (_, index) => ({ roomId: `!r${index}:test` }) as unknown as Room)
    const continuation = companyThreadContinuation(8)
    const seen: string[] = []
    const load = vi.fn(async (room: Room) => {
      seen.push(room.roomId)

      return room.roomId !== '!r0:test'
    })

    await expect(continuation.page('acme', rooms, load)).resolves.toEqual({ hasMore: true })
    expect(load).toHaveBeenCalledTimes(8)
    await continuation.page('acme', rooms, load)
    await continuation.page('acme', rooms, load)
    // Every room was reached in three bounded requests, and the exhausted one is not asked again.
    expect(new Set(seen).size).toBe(20)
    await continuation.page('acme', rooms, load)
    expect(seen.filter(id => id === '!r0:test')).toHaveLength(1)
    // Each page raises the company's followed budget, so older followed roots stay reachable; another company is apart.
    expect(continuation.budget('acme')).toBeGreaterThan(MATRIX_COMPANY_THREADS_MAX)
    expect(continuation.budget('other')).toBe(MATRIX_COMPANY_THREADS_MAX)
  })

  it('refuses to page threads of a room that is not a joined Team Space room', async () => {
    const f = fixture()
    vi.mocked(f.room.getMyMembership).mockReturnValue('leave')
    await expect(loadOlderMatrixThreads(f.client, f.room)).rejects.toThrow('matrix_thread_unavailable')
  })

  it('aggregates joined company channels and conversations with stable ordering and privacy fences', () => {
    const native = (roomId: string, roomType: string | undefined, membership: string, rootId: string, timestamp: number) => {
      const root = new MatrixEvent({
        type: EventType.RoomMessage,
        room_id: roomId,
        event_id: rootId,
        sender: LINH,
        origin_server_ts: timestamp,
        content: { msgtype: 'm.text', body: rootId }
      })

      return {
        roomId,
        getType: () => roomType,
        getMyMembership: () => membership,
        getAccountData: () => undefined,
        getThreads: () => [{
          id: rootId,
          rootEvent: root,
          events: [root],
          length: 1,
          replyToEvent: root,
          hasCurrentUserParticipated: false
        }],
        findEventById: (id: string) => id === rootId ? root : undefined,
        getThreadUnreadNotificationCount: () => 0
      } as unknown as Room
    }

    const channel = native('!channel:test', MATRIX_COMPANY_CHANNEL_TYPE, 'join', '$b', 20)
    const dm = native('!dm:test', MATRIX_COMPANY_CONVERSATION_TYPE, 'join', '$a', 20)
    const left = native('!left:test', MATRIX_COMPANY_CHANNEL_TYPE, 'leave', '$newest', 40)
    const personal = native('!personal:test', undefined, 'join', '$personal', 50)
    const byId = new Map([channel, dm, left, personal].map(room => [room.roomId, room]))
    const projected = [
      { id: channel.roomId, name: 'channel', membership: 'join' as const, encrypted: false,
        companyChannel: { companyId: 'company-1', channelId: 'channel-1' } },
      { id: dm.roomId, name: 'dm', membership: 'join' as const, encrypted: false,
        companyConversation: { companyId: 'company-1', conversationId: 'dm-1' } },
      { id: left.roomId, name: 'left', membership: 'join' as const, encrypted: false,
        companyChannel: { companyId: 'company-1', channelId: 'left-1' } },
      { id: personal.roomId, name: 'personal', membership: 'join' as const, encrypted: false,
        companyChannel: { companyId: 'company-1', channelId: 'stale-1' } },
      { id: '!invite:test', name: 'invite', membership: 'invite' as const, encrypted: false,
        companyChannel: { companyId: 'company-1', channelId: 'invite-1' } }
    ]

    const result = matrixCompanyThreads(
      projected,
      roomId => byId.get(roomId) ?? null,
      OWNER,
      value => message(value),
      1000
    )

    expect(result.map(thread => [thread.roomId, thread.root.id, thread.companyId])).toEqual([
      ['!dm:test', '$a', 'company-1'],
      ['!channel:test', '$b', 'company-1']
    ])
  })

  it('reprojects only the company room whose thread list changed', () => {
    const native = (roomId: string, rootId: string, timestamp: number) => {
      const roots = [event(EventType.RoomMessage, LINH, { msgtype: 'm.text', body: rootId }, rootId, timestamp)]
      const threads = roots.map(root => ({
        id: root.getId()!, rootEvent: root, events: [root], length: 0, replyToEvent: root,
        hasCurrentUserParticipated: false
      }))
      const room = {
        roomId,
        getType: () => MATRIX_COMPANY_CHANNEL_TYPE,
        getMyMembership: () => 'join',
        getAccountData: () => undefined,
        getThreads: () => threads,
        findEventById: (id: string) => roots.find(root => root.getId() === id),
        getThreadUnreadNotificationCount: () => 0
      } as unknown as Room

      return { room, roots, threads }
    }

    const first = native('!first:test', '$first', 10)
    const second = native('!second:test', '$second', 20)
    const rooms = [first.room, second.room]
    const byId = new Map(rooms.map(room => [room.roomId, room]))
    const projected = rooms.map((room, index) => ({
      id: room.roomId, name: `room-${index}`, membership: 'join' as const, encrypted: false,
      companyChannel: { companyId: 'company-1', channelId: `channel-${index}` }
    }))
    const project = vi.fn((value: MatrixEvent) => message(value))

    matrixCompanyThreads(projected, roomId => byId.get(roomId) ?? null, OWNER, project, 200, 'display-v1')
    matrixCompanyThreads(projected, roomId => byId.get(roomId) ?? null, OWNER, project, 200, 'display-v1')
    expect(project.mock.calls.map(([value]) => value.getId())).toEqual(['$first', '$second'])

    const added = event(EventType.RoomMessage, LINH, { msgtype: 'm.text', body: 'Added' }, '$added', 30)
    first.roots.push(added)
    first.threads.push({
      id: '$added', rootEvent: added, events: [added], length: 0, replyToEvent: added,
      hasCurrentUserParticipated: false
    })

    matrixCompanyThreads(projected, roomId => byId.get(roomId) ?? null, OWNER, project, 200, 'display-v1')
    expect(project.mock.calls.map(([value]) => value.getId())).toEqual(['$first', '$second', '$first', '$added'])
  })

  it('hard caps the merged company thread projection at 200 newest roots', () => {
    const nativeRooms = Array.from({ length: 3 }, (_, roomIndex) => {
      const roomId = `!room-${roomIndex}:test`
      const roots = Array.from({ length: 100 }, (_, index) =>
        event(
          EventType.RoomMessage,
          LINH,
          { msgtype: 'm.text', body: `Thread ${roomIndex}-${index}` },
          `$root-${roomIndex}-${index}`,
          roomIndex * 100 + index + 1
        )
      )

      return {
        roomId,
        getType: () => MATRIX_COMPANY_CHANNEL_TYPE,
        getMyMembership: () => 'join',
        getAccountData: () => undefined,
        getThreads: () =>
          roots.map(root => ({
            id: root.getId(),
            rootEvent: root,
            events: [root],
            length: 1,
            replyToEvent: root,
            hasCurrentUserParticipated: false
          })),
        findEventById: (id: string) => roots.find(root => root.getId() === id),
        getThreadUnreadNotificationCount: () => 0
      } as unknown as Room
    })
    const byId = new Map(nativeRooms.map(room => [room.roomId, room]))
    const projected = nativeRooms.map((room, index) => ({
      id: room.roomId,
      name: `room-${index}`,
      membership: 'join' as const,
      encrypted: false,
      companyChannel: { companyId: 'company-1', channelId: `channel-${index}` }
    }))

    const result = matrixCompanyThreads(
      projected,
      roomId => byId.get(roomId) ?? null,
      OWNER,
      value => message(value),
      1_000
    )

    expect(result).toHaveLength(MATRIX_COMPANY_THREADS_MAX)
    expect(result[0]?.root.id).toBe('$root-2-99')
    expect(result.at(-1)?.lastActivityAt).toBe(101)
  })

  it('caps each company on its own and keeps older followed threads beside the newest', () => {
    const nativeRoom = (roomId: string, count: number, base: number, own: (index: number) => boolean) => {
      const roots = Array.from({ length: count }, (_, index) => event(
        EventType.RoomMessage, own(index) ? OWNER : LINH, { msgtype: 'm.text', body: `T${index}` }, `$${roomId.slice(1, -5)}-${index}`, base + index
      ))

      return {
        roomId,
        getType: () => MATRIX_COMPANY_CHANNEL_TYPE,
        getMyMembership: () => 'join',
        getAccountData: () => undefined,
        getThreads: () => roots.map(root => ({
          id: root.getId(), rootEvent: root, events: [root], length: 1, replyToEvent: root, hasCurrentUserParticipated: false
        })),
        findEventById: (id: string) => roots.find(root => root.getId() === id),
        getThreadUnreadNotificationCount: () => 0
      } as unknown as Room
    }
    // A busy company with newer threads, and a quiet one; in the busy one only its oldest thread is yours.
    const busy = ['a', 'b', 'c'].map((name, index) =>
      nativeRoom(`!busy${name}:test`, 100, 10_000 * (index + 1), item => name === 'a' && item === 0))
    const quiet = nativeRoom('!quiet:test', 3, 1, () => false)
    const byId = new Map([...busy, quiet].map(room => [room.roomId, room]))
    const projected = [...busy, quiet].map(room => ({
      id: room.roomId, name: room.roomId, membership: 'join' as const, encrypted: false,
      companyChannel: { companyId: room === quiet ? 'quiet' : 'busy', channelId: room.roomId.slice(1, -5) }
    }))

    const result = matrixCompanyThreads(projected, roomId => byId.get(roomId) ?? null, OWNER, value => message(value))

    expect(result.filter(thread => thread.companyId === 'quiet')).toHaveLength(3)
    expect(result.filter(thread => thread.companyId === 'busy')).toHaveLength(MATRIX_COMPANY_THREADS_MAX + 1)
    expect(result.find(thread => thread.root.id === '$busya-0')?.followed).toBe(true)
  })

  it('keeps followed threads beyond the first 200 once the person has paged older ones (no hard ceiling)', () => {
    const roots = Array.from({ length: 260 }, (_, index) => event(
      EventType.RoomMessage, OWNER, { msgtype: 'm.text', body: `T${index}` }, `$f-${index}`, 1_000 + index))
    const native = {
      roomId: '!follow:test',
      getType: () => MATRIX_COMPANY_CHANNEL_TYPE,
      getMyMembership: () => 'join',
      getAccountData: () => undefined,
      getThreads: () => roots.map(root => ({
        id: root.getId(), rootEvent: root, events: [root], length: 1, replyToEvent: root, hasCurrentUserParticipated: false
      })),
      findEventById: (id: string) => roots.find(root => root.getId() === id),
      getThreadUnreadNotificationCount: () => 0
    } as unknown as Room
    const projected = [{ id: native.roomId, name: 'follow', membership: 'join' as const, encrypted: false,
      companyChannel: { companyId: 'acme', channelId: 'follow' } }]

    const first = matrixCompanyThreads(projected, () => native, OWNER, value => message(value))
    const paged = matrixCompanyThreads(projected, () => native, OWNER, value => message(value), MATRIX_COMPANY_THREADS_MAX, '', () => 300)

    expect(first.some(thread => thread.root.id === '$f-0')).toBe(false)
    expect(paged.some(thread => thread.root.id === '$f-0')).toBe(true)
  })

  it('keeps a redacted reply as a thread tombstone even when redaction removed its relation', () => {
    const f = fixture()
    const root = event(EventType.RoomMessage, LINH, { msgtype: 'm.text', body: 'Root' }, '$root', 10)
    const reply = event(
      EventType.RoomMessage,
      OWNER,
      {
        msgtype: 'm.text',
        body: 'Reply',
        'm.relates_to': {
          rel_type: RelationType.Thread,
          event_id: '$root',
          'm.in_reply_to': { event_id: '$root' }
        }
      },
      '$reply',
      20
    )
    reply.makeRedacted(
      new MatrixEvent({
        type: EventType.RoomRedaction,
        room_id: ROOM_ID,
        event_id: '$redaction',
        sender: OWNER,
        redacts: '$reply',
        content: {}
      }),
      f.room
    )
    vi.spyOn(f.room, 'getThreads').mockReturnValue([
      { rootEvent: root, events: [root, reply], length: 1, replyToEvent: reply, hasCurrentUserParticipated: true }
    ] as never)
    vi.spyOn(f.room, 'getThreadUnreadNotificationCount').mockReturnValue(0)

    const projected = matrixThreads(f.room, OWNER, value => matrixMessage(value, OWNER, new Set(), f.room))

    expect(projected[0]).toMatchObject({
      replyCount: 1,
      replies: [{ id: '$reply', redacted: true, thread: true, threadRootId: '$root' }]
    })
  })

  it('recovers a known thread root when the list entry has not attached it yet', () => {
    const f = fixture()
    const root = event(EventType.RoomMessage, LINH, { msgtype: 'm.text', body: 'Root' }, '$root', 10)
    vi.spyOn(f.room, 'findEventById').mockImplementation(id => (id === '$root' ? root : undefined))
    vi.spyOn(f.room, 'getThreads').mockReturnValue([
      {
        id: '$root',
        rootEvent: undefined,
        events: [],
        length: 0,
        replyToEvent: null,
        hasCurrentUserParticipated: false
      }
    ] as never)
    vi.spyOn(f.room, 'getThreadUnreadNotificationCount').mockReturnValue(0)

    expect(matrixThreads(f.room, OWNER, value => message(value))).toMatchObject([
      { root: { id: '$root' }, replies: [], replyCount: 0 }
    ])
  })

  it('acknowledges the latest server reply and clears only local thread counters', async () => {
    const f = fixture()
    const root = event(EventType.RoomMessage, LINH, { msgtype: 'm.text', body: 'Root' }, '$root', 10)
    const reply = threadReply('$reply', '$root', 20)
    await add(f.room, root)
    const setUnread = vi.fn()
    vi.spyOn(f.room, 'getThread').mockReturnValue({ events: [root, reply], setUnread } as never)
    const sendReadReceipt = vi.spyOn(f.client as MatrixClient, 'sendReadReceipt').mockResolvedValue({})

    await readMatrixThread(f.client, f.room, '$root')
    expect(sendReadReceipt).toHaveBeenCalledExactlyOnceWith(reply, ReceiptType.ReadPrivate)
    expect(setUnread.mock.calls).toEqual([
      [NotificationCountType.Total, 0],
      [NotificationCountType.Highlight, 0]
    ])
  })

  it('keeps a group reply under the root and sends a private threaded receipt without moving the main marker', async () => {
    const f = fixture()
    groupRoom(f)
    vi.spyOn(f.client, 'supportsThreads').mockReturnValue(true)
    const root = event(EventType.RoomMessage, LINH, { msgtype: 'm.text', body: 'Decision' }, '$root', 10)
    const reply = threadReply('$reply', '$root', 20)
    f.room.addAccountData([new MatrixEvent({ type: EventType.FullyRead, content: { event_id: '$root' } })])
    await add(f.room, root, reply)
    const wire = vi.spyOn(f.client.http, 'authedRequest').mockResolvedValue({})

    expect(latestSettledEvent(f.room)).toBe(root)
    expect(matrixThreads(f.room, OWNER, value => matrixMessage(value, OWNER, new Set(), f.room, false, true, true)))
      .toMatchObject([{ root: { id: '$root' }, replies: [{ id: '$reply', threadRootId: '$root' }], replyCount: 1 }])
    await readMatrixThread(f.client, f.room, '$root')
    expect(wire.mock.calls).toEqual([[Method.Post, expect.stringContaining('/receipt/m.read.private/'), undefined, { thread_id: '$root' }]])
    expect(f.room.getAccountData(EventType.FullyRead)?.getContent()).toEqual({ event_id: '$root' })
  })

  it('does not clear unread state until a server reply is available to acknowledge', async () => {
    const f = fixture()
    const root = event(EventType.RoomMessage, LINH, { msgtype: 'm.text', body: 'Root' }, '$root', 10)
    await add(f.room, root)
    const setUnread = vi.fn()
    vi.spyOn(f.room, 'getThread').mockReturnValue({ events: [root], setUnread } as never)
    const sendReadReceipt = vi.spyOn(f.client as MatrixClient, 'sendReadReceipt').mockResolvedValue({})

    // Nothing to acknowledge: the inbox must keep the row unread, so the read fails visibly.
    await expect(readMatrixThread(f.client, f.room, '$root')).rejects.toThrow('matrix_thread_unavailable')
    expect(sendReadReceipt).not.toHaveBeenCalled()
    expect(setUnread).not.toHaveBeenCalled()
  })

  it("acknowledges the server's bundled latest reply when only the root is held", async () => {
    const f = fixture()
    vi.spyOn(f.client, 'supportsThreads').mockReturnValue(true)
    const root = new MatrixEvent({
      type: EventType.RoomMessage, room_id: ROOM_ID, event_id: '$root', sender: LINH, origin_server_ts: 10,
      content: { msgtype: 'm.text', body: 'Root' },
      unsigned: { 'm.relations': { 'm.thread': { count: 4, current_user_participated: false, latest_event: {
        type: EventType.RoomMessage, event_id: '$latest', sender: LINH, origin_server_ts: 40,
        content: { msgtype: 'm.text', body: 'Newest', 'm.relates_to': { rel_type: RelationType.Thread, event_id: '$root' } }
      } } } }
    })
    await add(f.room, root)
    const setUnread = vi.fn()
    vi.spyOn(f.room, 'getThread').mockReturnValue({ events: [root], rootEvent: root, setUnread } as never)
    const wire = vi.spyOn(f.client.http, 'authedRequest').mockResolvedValue({})

    await readMatrixThread(f.client, f.room, '$root')
    expect(wire.mock.calls).toEqual([[
      Method.Post, expect.stringContaining('/receipt/m.read.private/%24latest'), undefined, { thread_id: '$root' }
    ]])
    expect(setUnread).toHaveBeenCalledTimes(2)
  })

  it('acknowledges the bundled latest reply when it is newer than any reply held here, and when the thread is not loaded', async () => {
    const f = fixture()
    vi.spyOn(f.client, 'supportsThreads').mockReturnValue(true)
    const root = new MatrixEvent({
      type: EventType.RoomMessage, room_id: ROOM_ID, event_id: '$root', sender: LINH, origin_server_ts: 10,
      content: { msgtype: 'm.text', body: 'Root' },
      unsigned: { 'm.relations': { 'm.thread': { count: 4, current_user_participated: false, latest_event: {
        type: EventType.RoomMessage, event_id: '$latest', sender: LINH, origin_server_ts: 40,
        content: { msgtype: 'm.text', body: 'Newest', 'm.relates_to': { rel_type: RelationType.Thread, event_id: '$root' } }
      } } } }
    })
    const older = threadReply('$older', '$root', 20)
    await add(f.room, root)
    const wire = vi.spyOn(f.client.http, 'authedRequest').mockResolvedValue({})

    vi.spyOn(f.room, 'getThread').mockReturnValue({ events: [root, older], rootEvent: root, setUnread: vi.fn() } as never)
    await readMatrixThread(f.client, f.room, '$root')
    expect(wire.mock.calls.at(-1)?.[1]).toContain('/receipt/m.read.private/%24latest')

    // No SDK thread at all (the inbox knows only the root): the bundle is still acknowledged, never a silent success.
    vi.mocked(f.room.getThread).mockReturnValue(null as never)
    await readMatrixThread(f.client, f.room, '$root')
    expect(wire).toHaveBeenCalledTimes(2)
  })

  it('keeps both of two follow changes made at once on this device (a mention racing an Unfollow)', async () => {
    const f = fixture()
    const root = event(EventType.RoomMessage, LINH, { msgtype: 'm.text', body: 'Root' }, '$root', 10)
    const other = event(EventType.RoomMessage, LINH, { msgtype: 'm.text', body: 'Other' }, '$other', 11)
    await add(f.room, root, other)
    attention(f.room, { v: 1, followed: [], unfollowed: [] })

    await Promise.all([
      setMatrixThreadFollow(f.client, f.room, '$root', true),
      setMatrixThreadFollow(f.client, f.room, '$other', false)
    ])

    expect(f.setRoomAccountData).toHaveBeenLastCalledWith(ROOM_ID, MATRIX_THREAD_ATTENTION, {
      v: 1, followed: ['$root'], unfollowed: ['$other']
    })
  })

  it('follows a thread for a mention that arrived while away, but not one read before an Unfollow', async () => {
    const f = fixture()
    const root = event(EventType.RoomMessage, LINH, { msgtype: 'm.text', body: 'Root' }, '$root', 10)
    const mention = event(EventType.RoomMessage, LINH, {
      msgtype: 'm.text', body: 'Owner, look', 'm.mentions': { user_ids: [OWNER] },
      'm.relates_to': { rel_type: RelationType.Thread, event_id: '$root' }
    }, '$mention', 20)
    await add(f.room, root)
    attention(f.room, { v: 1, followed: [], unfollowed: ['$root'] })
    vi.spyOn(f.room, 'getThreads').mockReturnValue([{ id: '$root', events: [root, mention] }] as never)
    const read = vi.spyOn(f.room, 'hasUserReadEvent').mockReturnValue(false)

    await expect(followMatrixThreadsOnOfflineMentions(f.client, f.room)).resolves.toBe(1)
    expect(f.setRoomAccountData).toHaveBeenLastCalledWith(ROOM_ID, MATRIX_THREAD_ATTENTION, { v: 1, followed: ['$root'], unfollowed: [] })

    f.setRoomAccountData.mockClear()
    attention(f.room, { v: 1, followed: [], unfollowed: ['$root'] })
    read.mockReturnValue(true)
    await expect(followMatrixThreadsOnOfflineMentions(f.client, f.room)).resolves.toBe(0)
    expect(f.setRoomAccountData).not.toHaveBeenCalled()
  })

  it('follows a thread when a live reply mentions you, also after you unfollowed it, and writes only once', async () => {
    const f = fixture()
    const root = event(EventType.RoomMessage, LINH, { msgtype: 'm.text', body: 'Root' }, '$root', 10)
    await add(f.room, root)
    attention(f.room, { v: 1, followed: [], unfollowed: ['$root'] })
    const mention = event(EventType.RoomMessage, LINH, {
      msgtype: 'm.text', body: 'Owner, look', 'm.mentions': { user_ids: [OWNER] },
      'm.relates_to': { rel_type: RelationType.Thread, event_id: '$root' }
    }, '$mention', 20)

    await expect(followMatrixThreadOnMention(f.client, f.room, mention)).resolves.toBe(true)
    expect(f.setRoomAccountData).toHaveBeenCalledExactlyOnceWith(ROOM_ID, MATRIX_THREAD_ATTENTION, {
      v: 1, followed: ['$root'], unfollowed: []
    })

    attention(f.room, { v: 1, followed: ['$root'], unfollowed: [] })
    await expect(followMatrixThreadOnMention(f.client, f.room, mention)).resolves.toBe(false)
    const plain = threadReply('$plain', '$root', 30)
    await expect(followMatrixThreadOnMention(f.client, f.room, plain)).resolves.toBe(false)
    expect(f.setRoomAccountData).toHaveBeenCalledOnce()
  })
})
