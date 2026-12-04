import { createClient, EventStatus, EventType, type MatrixClient, MatrixEvent, Room } from 'matrix-js-sdk'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { MATRIX_ASSISTANT_ROOM_TYPE } from '../../shared/matrix-assistant-room'

import {
  editMatrixMessage,
  markMatrixRoomUnread,
  markMatrixRoomUnreadFrom,
  matrixMarkedUnread,
  matrixTyping,
  matrixUnreadFrom,
  matrixUnreadLineAfterSync,
  reactToMatrixMessage,
  redactMatrixMessage,
  sendMatrixReply,
  sendMatrixText,
  sendMatrixTyping
} from './message-commands'

const owner = '@owner:test'
const linh = '@linh:test'

let count = 0

function fixture(roomId = '!room:test') {
  const client = createClient({ baseUrl: 'https://matrix.test', userId: owner })
  const sendEvent = vi.spyOn(client, 'sendEvent').mockResolvedValue({ event_id: '$sent' })
  const redactEvent = vi.spyOn(client, 'redactEvent').mockResolvedValue({ event_id: '$redaction' })
  const setRoomAccountData = vi.spyOn(client, 'setRoomAccountData').mockResolvedValue({})
  const readMarkers = vi.spyOn(client, 'setRoomReadMarkersHttpRequest').mockResolvedValue({})
  const sendTyping = vi.spyOn(client, 'sendTyping').mockResolvedValue({})
  const room = new Room(roomId, client, owner)

  return { client, room, sendEvent, redactEvent, setRoomAccountData, readMarkers, sendTyping }
}

function roomEvent(
  room: Room,
  type: string,
  sender: string,
  content: Record<string, unknown>,
  id = `$e${++count}`
): MatrixEvent {
  return new MatrixEvent({ type, room_id: room.roomId, event_id: id, sender, origin_server_ts: ++count, content })
}

async function add(room: Room, ...events: MatrixEvent[]) {
  await room.addLiveEvents(events, { addToState: false })
  await new Promise(resolve => setTimeout(resolve, 0))
}

afterEach(() => vi.restoreAllMocks())

describe('replies', () => {
  it('sends standard user and room mention metadata together', async () => {
    const f = fixture()

    await expect(sendMatrixText(f.client, f.room, 'Hi @linh and @channel', [linh, linh], true)).resolves.toBe('$sent')
    expect(f.sendEvent).toHaveBeenCalledExactlyOnceWith('!room:test', EventType.RoomMessage, {
      msgtype: 'm.text',
      body: 'Hi @linh and @channel',
      'm.mentions': { user_ids: [linh], room: true }
    })
  })

  it("answers a message of the same room with a standard rich reply, and refuses anything else's id", async () => {
    const f = fixture()
    const other = fixture('!other:test')
    await add(f.room, roomEvent(f.room, EventType.RoomMessage, linh, { msgtype: 'm.text', body: 'Dinner?' }, '$m'))
    await add(other.room, roomEvent(other.room, EventType.RoomMessage, linh, { msgtype: 'm.text', body: 'x' }, '$elsewhere'))

    await expect(sendMatrixReply(f.client, f.room, 'Yes!', '$m')).resolves.toBe('$sent')
    expect(f.sendEvent).toHaveBeenCalledExactlyOnceWith('!room:test', EventType.RoomMessage, {
      msgtype: 'm.text',
      body: 'Yes!',
      'm.relates_to': { 'm.in_reply_to': { event_id: '$m' } }
    })

    // Another room's message, an unknown id and a local echo are never a reply's target.
    for (const target of ['$elsewhere', '$unknown', '~!room:test:local']) {
      await expect(sendMatrixReply(f.client, f.room, 'Yes!', target)).rejects.toThrow('matrix_message_changed')
    }

    expect(f.sendEvent).toHaveBeenCalledTimes(1)
  })
})

describe('edits', () => {
  it('changes your own text message with a standard m.replace, carrying only what it shows', async () => {
    const f = fixture()
    await add(
      f.room,
      roomEvent(f.room, EventType.RoomMessage, owner, { msgtype: 'm.text', body: 'Plan Hue', 'io.atum.turn': 'marker' }, '$q')
    )

    await expect(editMatrixMessage(f.client, f.room, '$q', '  Plan Huế ')).resolves.toBe('$sent')
    expect(f.sendEvent).toHaveBeenCalledExactlyOnceWith('!room:test', EventType.RoomMessage, {
      msgtype: 'm.text',
      body: '* Plan Huế',
      'm.new_content': { msgtype: 'm.text', body: 'Plan Huế' },
      'm.relates_to': { rel_type: 'm.replace', event_id: '$q' }
    })
  })

  it("never edits someone else's message, a file, an edit, a deleted message or empty words", async () => {
    const f = fixture()
    await add(
      f.room,
      roomEvent(f.room, EventType.RoomMessage, linh, { msgtype: 'm.text', body: 'Hers' }, '$hers'),
      roomEvent(f.room, EventType.RoomMessage, owner, { msgtype: 'm.file', body: 'a.pdf', file: { url: 'mxc://a' } }, '$file'),
      roomEvent(f.room, EventType.RoomMessage, owner, { msgtype: 'm.text', body: 'Mine' }, '$mine'),
      roomEvent(
        f.room,
        EventType.RoomMessage,
        owner,
        { msgtype: 'm.text', body: '* x', 'm.new_content': { msgtype: 'm.text', body: 'x' }, 'm.relates_to': { rel_type: 'm.replace', event_id: '$mine' } },
        '$edit'
      )
    )
    const gone = roomEvent(f.room, EventType.RoomMessage, owner, { msgtype: 'm.text', body: 'Gone' }, '$gone')
    await add(f.room, gone)
    gone.makeRedacted(
      new MatrixEvent({ type: EventType.RoomRedaction, room_id: '!room:test', event_id: '$x', sender: owner, redacts: '$gone', content: {} }),
      f.room
    )

    for (const target of ['$hers', '$file', '$edit', '$gone']) {
      await expect(editMatrixMessage(f.client, f.room, target, 'New words')).rejects.toThrow('matrix_message_changed')
    }

    await expect(editMatrixMessage(f.client, f.room, '$mine', '   ')).rejects.toThrow('matrix_message_changed')
    expect(f.sendEvent).not.toHaveBeenCalled()
  })
})

describe('deleting', () => {
  it('deletes only your own message, by a standard redaction', async () => {
    const f = fixture()
    await add(
      f.room,
      roomEvent(f.room, EventType.RoomMessage, owner, { msgtype: 'm.text', body: 'Mine' }, '$mine'),
      roomEvent(f.room, EventType.RoomMessage, linh, { msgtype: 'm.text', body: 'Hers' }, '$hers')
    )

    await redactMatrixMessage(f.client, f.room, '$mine')
    expect(f.redactEvent).toHaveBeenCalledExactlyOnceWith('!room:test', '$mine')
    await expect(redactMatrixMessage(f.client, f.room, '$hers')).rejects.toThrow('matrix_message_changed')
    await expect(redactMatrixMessage(f.client, f.room, '$missing')).rejects.toThrow('matrix_message_changed')
    expect(f.redactEvent).toHaveBeenCalledTimes(1)
  })
})

describe('reactions', () => {
  const reaction = (room: Room, sender: string, key: string, id?: string) =>
    roomEvent(room, EventType.Reaction, sender, { 'm.relates_to': { rel_type: 'm.annotation', event_id: '$m', key } }, id)

  it('adds your reaction once, however often it is asked for', async () => {
    const f = fixture()
    await add(f.room, roomEvent(f.room, EventType.RoomMessage, linh, { msgtype: 'm.text', body: 'Dinner?' }, '$m'))

    await reactToMatrixMessage(f.client, f.room, '$m', '👍', true)
    expect(f.sendEvent).toHaveBeenCalledExactlyOnceWith('!room:test', EventType.Reaction, {
      'm.relates_to': { rel_type: 'm.annotation', event_id: '$m', key: '👍' }
    })

    await add(f.room, reaction(f.room, owner, '👍', '$mine'))
    await reactToMatrixMessage(f.client, f.room, '$m', '👍', true)
    expect(f.sendEvent).toHaveBeenCalledTimes(1)
  })

  it("takes back every reaction of yours with that key, and never anyone else's", async () => {
    const f = fixture()
    await add(
      f.room,
      roomEvent(f.room, EventType.RoomMessage, linh, { msgtype: 'm.text', body: 'Dinner?' }, '$m'),
      reaction(f.room, owner, '👍', '$mine-1'),
      // Another app of yours sent the same reaction again.
      reaction(f.room, owner, '👍', '$mine-2'),
      reaction(f.room, owner, '❤️', '$heart'),
      reaction(f.room, linh, '👍', '$hers')
    )

    await reactToMatrixMessage(f.client, f.room, '$m', '👍', false)
    expect(f.redactEvent.mock.calls.map(call => call[1]).sort()).toEqual(['$mine-1', '$mine-2'])
    expect(f.sendEvent).not.toHaveBeenCalled()
  })

  it('cancels a reaction of yours that never left, rather than deleting it', async () => {
    const f = fixture()
    await add(f.room, roomEvent(f.room, EventType.RoomMessage, linh, { msgtype: 'm.text', body: 'Dinner?' }, '$m'))
    const unsent = reaction(f.room, owner, '😂', '$unsent')
    await add(f.room, unsent)
    unsent.setStatus(EventStatus.NOT_SENT)
    const cancel = vi.spyOn(f.client, 'cancelPendingEvent').mockImplementation(() => {})

    await reactToMatrixMessage(f.client, f.room, '$m', '😂', false)
    expect(cancel).toHaveBeenCalledExactlyOnceWith(unsent)
    expect(f.redactEvent).not.toHaveBeenCalled()
  })

  it('reacts only to a message of this room', async () => {
    const f = fixture()

    await expect(reactToMatrixMessage(f.client, f.room, '$nowhere', '👍', true)).rejects.toThrow('matrix_message_changed')
    expect(f.sendEvent).not.toHaveBeenCalled()
  })
})

describe('typing', () => {
  it('lists who is typing, never you or someone you ignore', () => {
    const f = fixture()
    vi.spyOn(f.room, 'getMyMembership').mockReturnValue('join')

    const member = (userId: string, typing: boolean, membership = 'join') =>
      ({ userId, typing, membership }) as unknown as ReturnType<Room['getMembers']>[number]

    vi.spyOn(f.room, 'getMembers').mockReturnValue([
      member(owner, true),
      member(linh, true),
      member('@quan:test', false),
      member('@spam:test', true),
      member('@gone:test', true, 'leave')
    ])

    expect(matrixTyping(f.room, owner, new Set(['@spam:test']))).toEqual([linh])
  })

  it('returns no typers once the signed-in account leaves the room', () => {
    const f = fixture()
    vi.spyOn(f.room, 'getMyMembership').mockReturnValue('leave')

    const member = (userId: string, typing: boolean, membership = 'join') =>
      ({ userId, typing, membership }) as unknown as ReturnType<Room['getMembers']>[number]

    vi.spyOn(f.room, 'getMembers').mockReturnValue([member(linh, true)])

    expect(matrixTyping(f.room, owner, new Set())).toEqual([])
  })

  it("tells a chat with people, and never your assistant's room", async () => {
    const people = fixture()
    vi.spyOn(people.room, 'getMyMembership').mockReturnValue('join')
    await sendMatrixTyping(people.client, people.room, true)
    expect(people.sendTyping).toHaveBeenCalledExactlyOnceWith('!room:test', true, 30_000)

    const assistant = fixture('!assistant:test')
    vi.spyOn(assistant.room, 'getMyMembership').mockReturnValue('join')
    vi.spyOn(assistant.room, 'getType').mockReturnValue(MATRIX_ASSISTANT_ROOM_TYPE)
    await sendMatrixTyping(assistant.client, assistant.room, true)
    expect(assistant.sendTyping).not.toHaveBeenCalled()
  })
})

describe('marking a chat unread', () => {
  function accountData(room: Room, type: string, content: Record<string, unknown>) {
    room.addAccountData([new MatrixEvent({ type, content })])
  }

  it('reads the standard mark first, and the older name only when there is none', () => {
    const f = fixture()
    expect(matrixMarkedUnread(f.room)).toBe(false)
    accountData(f.room, 'com.famedly.marked_unread', { unread: true })
    expect(matrixMarkedUnread(f.room)).toBe(true)
    accountData(f.room, 'm.marked_unread', { unread: false })
    expect(matrixMarkedUnread(f.room)).toBe(false)
  })

  it('marks unread with the standard name, and read under both names with a private acknowledgement', async () => {
    const f = fixture()
    await markMatrixRoomUnread(f.client, f.room, true)
    expect(f.setRoomAccountData).toHaveBeenCalledExactlyOnceWith('!room:test', 'm.marked_unread', { unread: true })

    f.setRoomAccountData.mockClear()
    accountData(f.room, 'm.marked_unread', { unread: true })
    accountData(f.room, 'com.famedly.marked_unread', { unread: true })
    await add(f.room, roomEvent(f.room, EventType.RoomMessage, linh, { msgtype: 'm.text', body: 'New' }, '$new'))
    await markMatrixRoomUnread(f.client, f.room, false)
    expect(f.setRoomAccountData.mock.calls).toEqual([
      ['!room:test', 'm.marked_unread', { unread: false }],
      ['!room:test', 'com.famedly.marked_unread', { unread: false }]
    ])
    // Read up to the newest message, privately: the receipt is never public.
    expect(f.readMarkers).toHaveBeenCalledExactlyOnceWith('!room:test', '$new', undefined, '$new')
  })

  it('clears the mark of a chat opened on screen without acknowledging anything itself', async () => {
    const f = fixture()
    accountData(f.room, 'm.marked_unread', { unread: true })
    await add(f.room, roomEvent(f.room, EventType.RoomMessage, linh, { msgtype: 'm.text', body: 'New' }, '$new'))

    await markMatrixRoomUnread(f.client, f.room, false, { acknowledge: false })
    expect(f.setRoomAccountData).toHaveBeenCalledExactlyOnceWith('!room:test', 'm.marked_unread', { unread: false })
    expect(f.readMarkers).not.toHaveBeenCalled()
  })

  it('writes nothing for a chat that was never marked', async () => {
    const f = fixture()
    await markMatrixRoomUnread(f.client as MatrixClient, f.room, false, { acknowledge: false })
    expect(f.setRoomAccountData).not.toHaveBeenCalled()
  })

  it("marks unread from one message (Mattermost's Mark as Unread) without touching any receipt", async () => {
    const f = fixture()
    const other = fixture('!other:test')
    await add(f.room, roomEvent(f.room, EventType.RoomMessage, linh, { msgtype: 'm.text', body: 'Middle' }, '$middle'))
    await add(other.room, roomEvent(other.room, EventType.RoomMessage, linh, { msgtype: 'm.text', body: 'x' }, '$elsewhere'))

    await markMatrixRoomUnreadFrom(f.client, f.room, '$middle')
    expect(f.setRoomAccountData.mock.calls).toEqual([
      ['!room:test', 'io.atum.unread_from.v1', { v: 1, event_id: '$middle' }],
      ['!room:test', 'm.marked_unread', { unread: true }]
    ])
    expect(f.readMarkers).not.toHaveBeenCalled()

    // Another room's message, or one this room never had, is refused before anything is written.
    f.setRoomAccountData.mockClear()
    await expect(markMatrixRoomUnreadFrom(f.client, f.room, '$elsewhere')).rejects.toThrow('matrix_message_changed')
    await expect(markMatrixRoomUnreadFrom(f.client, f.room, 'not-an-event')).rejects.toThrow('matrix_message_changed')
    expect(f.setRoomAccountData).not.toHaveBeenCalled()
  })

  it('reads the return point only while the chat is still marked unread, and clears it with the mark', async () => {
    const f = fixture()
    accountData(f.room, 'io.atum.unread_from.v1', { v: 1, event_id: '$middle' })
    expect(matrixUnreadFrom(f.room)).toBeUndefined()

    accountData(f.room, 'm.marked_unread', { unread: true })
    expect(matrixUnreadFrom(f.room)).toBe('$middle')

    await markMatrixRoomUnread(f.client, f.room, false, { acknowledge: false })
    expect(f.setRoomAccountData.mock.calls).toEqual([
      ['!room:test', 'm.marked_unread', { unread: false }],
      ['!room:test', 'io.atum.unread_from.v1', { v: 1 }]
    ])
  })

  it("never consumes a newer mark another device wrote while this visit's clear was on its way", async () => {
    const f = fixture()
    accountData(f.room, 'm.marked_unread', { unread: true })
    accountData(f.room, 'io.atum.unread_from.v1', { v: 1, event_id: '$old' })

    // This visit saw '$old'; another device has since moved the point to '$new'.
    accountData(f.room, 'io.atum.unread_from.v1', { v: 1, event_id: '$new' })
    await markMatrixRoomUnread(f.client, f.room, false, { acknowledge: false, consumes: { eventId: '$old' } })
    expect(f.setRoomAccountData).not.toHaveBeenCalled()

    // The point it saw: cleared with the mark.
    await markMatrixRoomUnread(f.client, f.room, false, { acknowledge: false, consumes: { eventId: '$new' } })
    expect(f.setRoomAccountData.mock.calls).toEqual([
      ['!room:test', 'm.marked_unread', { unread: false }],
      ['!room:test', 'io.atum.unread_from.v1', { v: 1 }]
    ])
  })

  it('stops before erasing a point that arrives between the mark clear and the point clear', async () => {
    const f = fixture()
    accountData(f.room, 'm.marked_unread', { unread: true })
    f.setRoomAccountData.mockImplementation(async (_room, type) => {
      // Another device marks again at '$new' right after this device cleared the mark.
      if (type === 'm.marked_unread') {accountData(f.room, 'io.atum.unread_from.v1', { v: 1, event_id: '$new' })}

      return {}
    })

    await markMatrixRoomUnread(f.client, f.room, false, { acknowledge: false, consumes: { eventId: undefined } })
    expect(f.setRoomAccountData.mock.calls).toEqual([['!room:test', 'm.marked_unread', { unread: false }]])
  })

  it('puts a newer mark from another device back when it settled during this visit’s clear (review round 3)', async () => {
    const f = fixture()
    accountData(f.room, 'm.marked_unread', { unread: true })
    accountData(f.room, 'io.atum.unread_from.v1', { v: 1, event_id: '$old' })
    // The server now holds another device's newer point, which sync has not delivered here yet.
    vi.spyOn(f.client.http, 'authedRequest').mockResolvedValue({ v: 1, event_id: '$newer' } as never)

    await markMatrixRoomUnread(f.client, f.room, false, { acknowledge: false, consumes: { eventId: '$old' } })
    expect(f.setRoomAccountData.mock.calls.at(-1)).toEqual(['!room:test', 'm.marked_unread', { unread: true }])
  })

  it('applies this device’s unread writes for a room in order, never interleaved', async () => {
    const f = fixture()
    const order: string[] = []
    accountData(f.room, 'm.marked_unread', { unread: true })
    const event = roomEvent(f.room, 'm.room.message', '@other:test', { msgtype: 'm.text', body: 'x' }, '$point')
    await add(f.room, event)
    vi.spyOn(f.client.http, 'authedRequest').mockRejectedValue(Object.assign(new Error('missing'), { errcode: 'M_NOT_FOUND' }))
    f.setRoomAccountData.mockImplementation(async (_room, type, content) => {
      order.push(`${type}:${JSON.stringify(content)}`)
      await new Promise(resolve => setTimeout(resolve, 1))

      return {}
    })

    await Promise.all([
      markMatrixRoomUnreadFrom(f.client, f.room, '$point'),
      markMatrixRoomUnread(f.client, f.room, false, { acknowledge: false })
    ])

    // The mark-from's two writes finish before the clear starts.
    expect(order.slice(0, 2)).toEqual(['io.atum.unread_from.v1:{"v":1,"event_id":"$point"}', 'm.marked_unread:{"unread":true}'])
  })

  it('ignores a malformed return point and drops an old one on a plain Mark as unread', async () => {
    const f = fixture()
    accountData(f.room, 'm.marked_unread', { unread: true })
    accountData(f.room, 'io.atum.unread_from.v1', { v: 2, event_id: '$middle' })
    expect(matrixUnreadFrom(f.room)).toBeUndefined()

    accountData(f.room, 'io.atum.unread_from.v1', { v: 1, event_id: '$middle' })
    await markMatrixRoomUnread(f.client, f.room, true)
    expect(f.setRoomAccountData.mock.calls).toEqual([
      ['!room:test', 'io.atum.unread_from.v1', { v: 1 }],
      ['!room:test', 'm.marked_unread', { unread: true }]
    ])
  })
})

describe('the open chat’s unread line across devices (review round 3)', () => {
  it('moves to another device’s mark, keeps this visit’s own clear, and goes on another device’s Mark as read', () => {
    expect(matrixUnreadLineAfterSync({ marked: '$b', seen: '$a', shown: '$a', ownClear: false })).toEqual({ shown: '$b' })
    expect(matrixUnreadLineAfterSync({ marked: undefined, seen: '$a', shown: '$a', ownClear: true }))
      .toEqual({ shown: '$a', consumedOwnClear: true })
    expect(matrixUnreadLineAfterSync({ marked: undefined, seen: '$a', shown: '$a', ownClear: false })).toEqual({ shown: undefined })
    expect(matrixUnreadLineAfterSync({ marked: undefined, seen: undefined, shown: '$a', ownClear: false })).toEqual({ shown: '$a' })
  })
})
