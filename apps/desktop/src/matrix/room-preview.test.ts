import { createClient, EventType, MatrixEvent, NotificationCountType, Room } from 'matrix-js-sdk'
import { describe, expect, it, vi } from 'vitest'

import { MATRIX_ASSISTANT_ROOM_TYPE } from '../../shared/matrix-assistant-room'
import {
  MATRIX_COMPANY_PRIVATE_COS_PROTECTED_STATE,
  MATRIX_COMPANY_PRIVATE_COS_ROOM_TYPE,
  MATRIX_COMPANY_PRIVATE_COS_STATE_EVENT
} from '../../shared/matrix-company-private-cos'
import { MATRIX_TRANSIENT_REDACTION_REASON } from '../../shared/matrix-transient-lines'
import { WORK_ANSWER_KEY, WORK_LEARNING_MSGTYPE, WORK_REQUEST_KEY } from '../../shared/work-question'

import { conversationRoom } from './conversations'
import {
  matrixMutedDirectMentions,
  matrixPreviewLine,
  matrixRoomDialogue,
  matrixRoomPreview,
  matrixRoomPreviewMatch,
  matrixRoomUnread
} from './room-preview'
import { teamSpaceKey } from './team-space/keys'
import { $companyPrivateCos, type CompanyPrivateCosState } from './team-space/private-cos-store'

const me = '@minh:test'
const lan = '@lan:test'
const bao = '@bao:test'

let sequence = 0

function fixture() {
  const client = createClient({ baseUrl: 'https://matrix.test', userId: me })
  const room = new Room('!room:test', client, me)

  room.currentState.setStateEvents(
    [
      [me, 'Minh'],
      [lan, 'Lan'],
      [bao, undefined]
    ].map(
      ([userId, displayname]) =>
        new MatrixEvent({
          type: EventType.RoomMember,
          state_key: userId,
          sender: userId,
          room_id: room.roomId,
          content: { membership: 'join', ...(displayname ? { displayname } : {}) }
        })
    )
  )
  room.updateMyMembership('join')

  const event = (sender: string, content: Record<string, unknown>, type: string = EventType.RoomMessage) =>
    new MatrixEvent({
      type,
      event_id: `$e${++sequence}`,
      sender,
      room_id: room.roomId,
      origin_server_ts: 1_000 + sequence,
      content
    })

  const add = async (...events: MatrixEvent[]) => {
    await room.addLiveEvents(events, { addToState: false })

    return events.at(-1)!
  }

  const receipt = (eventId: string, type = 'm.read.private') =>
    room.addReceipt(
      new MatrixEvent({ type: EventType.Receipt, content: { [eventId]: { [type]: { [me]: { ts: Date.now() } } } } })
    )

  return { client, room, event, add, receipt }
}

describe('a chat row’s preview line', () => {
  it('reads an answer as its words, without its markdown', () => {
    expect(
      matrixPreviewLine(
        [
          '## Day 1: **settle in**',
          '- Afternoon walk around [Xuân Hương Lake](https://maps.example/lake)',
          '1. Coffee at a `hillside` café',
          '```',
          'not a fence',
          '```',
          '> a *quiet* morning'
        ].join('\n')
      )
    ).toBe('Day 1: settle in Afternoon walk around Xuân Hương Lake Coffee at a hillside café not a fence a quiet morning')
    // Arithmetic and snake_case words keep their characters.
    expect(matrixPreviewLine('2*3*4 = 24, see my_file_name')).toBe('2*3*4 = 24, see my_file_name')
    expect([...matrixPreviewLine('word '.repeat(80))].length).toBeLessThanOrEqual(140)
    expect(matrixPreviewLine('word '.repeat(80)).endsWith('…')).toBe(true)
  })

  it('previews the latest message as the transcript shows it: its latest own edit, never an edit or a reaction', async () => {
    const { room, event, add } = fixture()
    await add(event(me, { msgtype: 'm.text', body: 'Dinner Saturday?' }))
    const answer = await add(event(lan, { msgtype: 'm.text', body: 'Yes, 7pm' }))

    const edit = event(lan, {
      msgtype: 'm.text',
      body: '* Yes, 8pm',
      'm.new_content': { msgtype: 'm.text', body: 'Yes, 8pm' },
      'm.relates_to': { rel_type: 'm.replace', event_id: answer.getId() }
    })

    await add(
      edit,
      event(me, { 'm.relates_to': { rel_type: 'm.annotation', event_id: answer.getId(), key: '👍' } }, EventType.Reaction)
    )
    answer.makeReplaced(edit)

    expect(matrixRoomPreview(room, me)).toMatchObject({ own: false, sender: 'Lan', kind: 'text', text: 'Yes, 8pm' })
    expect(matrixRoomPreview(room, me)?.at).toBe(answer.getTs())

    const match = matrixRoomPreviewMatch(room, me)
    expect(match?.eventId).toBe(answer.getId())
    expect(match?.replacementId).toBe(edit.getId())
    expect(match?.original).toMatchObject({ text: 'Yes, 7pm', at: answer.getTs() })

    const projected = new MatrixEvent({
      type: EventType.RoomMessage,
      event_id: answer.getId(),
      room_id: room.roomId,
      sender: lan,
      origin_server_ts: answer.getTs(),
      content: { msgtype: 'm.text', body: 'Yes, 7pm' }
    })
    const projectedEdit = event(lan, {
      msgtype: 'm.text',
      body: '* Yes, 9pm',
      'm.new_content': { msgtype: 'm.text', body: 'Yes, 9pm' },
      'm.relates_to': { rel_type: 'm.replace', event_id: answer.getId() }
    })
    projected.makeReplaced(projectedEdit)

    const projectedMatch = matrixRoomPreviewMatch(room, me, new Set(), undefined, undefined, raw =>
      raw === answer ? projected : raw
    )
    expect(projectedMatch?.preview).toMatchObject({ kind: 'text', text: 'Yes, 9pm' })
    expect(projectedMatch?.replacementId).toBe(projectedEdit.getId())
  })

  it('names files and media by what they are, a deleted message as deleted, and an unread one as waiting', async () => {
    const { room, event, add } = fixture()

    await add(event(lan, { msgtype: 'm.file', body: 'menu-october.pdf', url: 'mxc://test/file' }))
    expect(matrixRoomPreview(room, me)).toMatchObject({ kind: 'file', text: 'menu-october.pdf' })

    await add(event(me, { msgtype: 'm.image', body: 'IMG_2031.jpg', url: 'mxc://test/image' }))
    expect(matrixRoomPreview(room, me)).toEqual({ own: true, kind: 'image', at: expect.any(Number) })

    const deleted = await add(event(bao, { msgtype: 'm.text', body: 'oops' }))
    deleted.makeRedacted(
      new MatrixEvent({ type: EventType.RoomRedaction, event_id: '$redaction', sender: bao, redacts: deleted.getId(), content: {} }),
      room
    )
    // Someone without a display name goes by their handle, never their address.
    expect(matrixRoomPreview(room, me)).toMatchObject({ kind: 'deleted', sender: 'bao' })

    await add(event(lan, { algorithm: 'm.megolm.v1.aes-sha2', ciphertext: 'x' }, EventType.RoomMessageEncrypted))
    expect(matrixRoomPreview(room, me)).toMatchObject({ kind: 'unreadable', sender: 'Lan' })
  })

  it('drops a reply’s quoted fallback, and leaves out people you ignore', async () => {
    const { room, event, add } = fixture()
    const original = await add(event(me, { msgtype: 'm.text', body: 'Book a table?' }))

    await add(
      event(lan, {
        msgtype: 'm.text',
        body: `> <${me}> Book a table?\n\nDone, the window table`,
        'm.relates_to': { 'm.in_reply_to': { event_id: original.getId() } }
      }),
      event(bao, { msgtype: 'm.text', body: 'spam' })
    )

    expect(matrixRoomPreview(room, me, new Set([bao]))).toMatchObject({ sender: 'Lan', text: 'Done, the window table' })
  })

  it('keeps the latest message preview and timestamp past more than 60 trailing non-previewable events', async () => {
    const { room, event, add } = fixture()
    const message = await add(event(lan, { msgtype: 'm.text', body: 'Still here after a busy turn' }))

    const trailing: MatrixEvent[] = []

    for (let index = 0; index < 35; index++) {
      const line = event(lan, { msgtype: 'm.notice', body: `Step ${index}` })
      const clear = new MatrixEvent({
        type: EventType.RoomRedaction,
        event_id: `$clear-step-${index}`,
        sender: lan,
        room_id: room.roomId,
        origin_server_ts: message.getTs() + index * 2 + 1,
        redacts: line.getId(),
        content: { reason: MATRIX_TRANSIENT_REDACTION_REASON }
      })
      line.makeRedacted(clear, room)
      trailing.push(line, clear)
    }

    await add(...trailing)

    expect(room.getLiveTimeline().getEvents().length).toBeGreaterThan(70)
    expect(matrixRoomPreview(room, me)).toMatchObject({
      own: false,
      sender: 'Lan',
      kind: 'text',
      text: 'Still here after a busy turn',
      at: message.getTs()
    })
  })
})

describe('the agent’s progress line in a chat row', () => {
  it('is never the preview: the row keeps the last message until the answer arrives', async () => {
    const { room, event, add } = fixture()
    await add(event(me, { msgtype: 'm.text', body: 'What is on today?' }))
    await add(
      event(lan, {
        msgtype: 'm.notice',
        body: 'Mình sẽ đọc lịch.',
        'io.atum.progress': { profile: 'atum.agent-turns/1.3', scope: 'owner_private', phase: 'working', kind: 'interim', revision: 0 }
      })
    )

    expect(matrixRoomPreview(room, me)).toMatchObject({ own: true, text: 'What is on today?' })

    await add(event(lan, { msgtype: 'm.text', body: 'Two meetings today.' }))
    expect(matrixRoomPreview(room, me)).toMatchObject({ sender: 'Lan', text: 'Two meetings today.' })
  })
})

describe('a company agent’s working line in a chat row (agent-turns/1.6)', () => {
  const COMPANY = '00000000-0000-4000-8000-a00000000001'
  const INCARNATION = '00000000-0000-4000-8000-a00000000007'
  const cos = '@cos:test'
  const manager = '@manager:test'

  const line = (roomId: string) => ({
    msgtype: 'm.notice',
    body: 'Checking the next step.',
    'io.atum.progress': {
      profile: 'atum.agent-turns/1.6',
      scope: 'company',
      companyId: COMPANY,
      agentPrincipal: '00000000-0000-4000-8000-a00000000002',
      audience: { kind: 'private', memberPrincipal: '00000000-0000-4000-8000-a00000000006', membershipIncarnation: INCARNATION },
      roomId,
      threadRootEventId: '$root',
      taskId: '00000000-0000-4000-8000-a00000000004',
      invocationId: '00000000-0000-4000-8000-a00000000005',
      revision: 0,
      phase: 'working',
      kind: 'todo'
    },
    'm.relates_to': { rel_type: 'm.thread', event_id: '$root', is_falling_back: false, 'm.in_reply_to': { event_id: '$root' } }
  })

  /** A private Chief of Staff room as the platform makes it: created by the manager (who left), you and its agent joined. */
  function privateCos(extra: string[] = []) {
    const { client, room, event, add } = fixture()

    const state = (type: string, content: object, stateKey = '', sender = manager) =>
      new MatrixEvent({ type, state_key: stateKey, sender, room_id: room.roomId, content })

    room.currentState.setStateEvents([
      state(EventType.RoomCreate, { type: MATRIX_COMPANY_PRIVATE_COS_ROOM_TYPE, room_version: '11' }),
      state(MATRIX_COMPANY_PRIVATE_COS_STATE_EVENT, {
        v: 1,
        classification: 'company_private_cos',
        companyId: COMPANY,
        membershipIncarnation: INCARNATION,
        executorId: '00000000-0000-4000-8000-a0000000000e'
      }),
      state(EventType.RoomHistoryVisibility, { history_visibility: 'joined' }),
      state(EventType.RoomJoinRules, { join_rule: 'invite' }),
      state(EventType.RoomPowerLevels, {
        users: { [manager]: 100, [me]: 0, [cos]: 0 },
        users_default: 0,
        events_default: 0,
        state_default: 100,
        invite: 100,
        kick: 100,
        ban: 100,
        redact: 100,
        events: Object.fromEntries(MATRIX_COMPANY_PRIVATE_COS_PROTECTED_STATE.map(type => [type, 100]))
      }),
      state(EventType.RoomMember, { membership: 'leave' }, lan, lan),
      state(EventType.RoomMember, { membership: 'leave' }, bao, bao),
      state(EventType.RoomMember, { membership: 'join' }, cos, cos),
      ...extra.map(userId => state(EventType.RoomMember, { membership: 'join' }, userId, userId))
    ])

    return { client, room, event, add }
  }

  it('skips the line of the agent the platform binds to the room: the row keeps the last message', async () => {
    const { room, event, add } = privateCos()

    await add(event(me, { msgtype: 'm.text', body: 'Plan the launch' }))
    await add(event(cos, line(room.roomId)))

    expect(matrixRoomPreview(room, me, new Set(), undefined, cos)).toMatchObject({ own: true, text: 'Plan the launch' })
  })

  it('never infers the agent from who is in the room: unknown or other binding keeps the ordinary preview', async () => {
    const { client, room, event, add } = privateCos()

    await add(event(me, { msgtype: 'm.text', body: 'Plan the launch' }))
    await add(event(cos, line(room.roomId)))

    // The room holds exactly you and the line's sender, yet no platform binding is known.
    expect(matrixRoomPreview(room, me)).toMatchObject({ own: false, text: 'Checking the next step.' })
    // The platform binds another agent.
    expect(matrixRoomPreview(room, me, new Set(), undefined, '@other-cos:test')).toMatchObject({
      text: 'Checking the next step.'
    })
    // The chat list's projection reads the platform's private Chief of Staff store; empty, the line shows.
    expect(conversationRoom(client, room).preview).toMatchObject({ text: 'Checking the next step.' })
  })

  it('the chat list skips the line once the platform’s ready binding names its sender for this room', async () => {
    const { client, room, event, add } = privateCos()

    await add(event(me, { msgtype: 'm.text', body: 'Plan the launch' }))
    await add(event(cos, line(room.roomId)))

    const pair = {
      companyPrincipal: COMPANY,
      memberPrincipal: '00000000-0000-4000-8000-a00000000006',
      membershipIncarnation: INCARNATION
    }

    const ready = (agentUserId: string) =>
      ({
        served: true,
        availability: 'ready',
        loading: false,
        view: {
          schemaVersion: 1,
          state: 'ready',
          pair,
          greetingState: 'published',
          binding: {
            scope: { pair, authorityEpoch: 1, contextEpoch: 1, homeGeneration: 1 },
            agentPrincipal: '00000000-0000-4000-8000-a00000000002',
            agentUserId,
            executorId: '00000000-0000-4000-8000-a0000000000e',
            homeId: '00000000-0000-4000-8000-a0000000000f',
            roomId: room.roomId,
            storeGeneration: 1,
            profileDigest: 'a'.repeat(64)
          }
        }
      }) as unknown as CompanyPrivateCosState

    const key = teamSpaceKey(`${me}:${client.getDeviceId() ?? ''}`, COMPANY)

    try {
      $companyPrivateCos.setKey(key, ready(cos))
      expect(conversationRoom(client, room).preview).toMatchObject({ own: true, text: 'Plan the launch' })

      // The platform binds another agent to this room: the member who posted the line is no longer it.
      $companyPrivateCos.setKey(key, ready('@other-cos:test'))
      expect(conversationRoom(client, room).preview).toMatchObject({ text: 'Checking the next step.' })
    } finally {
      $companyPrivateCos.set({})
    }
  })

  it('never lets another member hide a message with a company marker, in a company or a personal room', async () => {
    const shared = privateCos([lan])

    await shared.add(shared.event(me, { msgtype: 'm.text', body: 'Plan the launch' }))
    await shared.add(shared.event(lan, line(shared.room.roomId)))
    expect(matrixRoomPreview(shared.room, me, new Set(), undefined, cos)).toMatchObject({ text: 'Checking the next step.' })

    const personal = fixture()

    await personal.add(personal.event(me, { msgtype: 'm.text', body: 'Hi' }))
    await personal.add(personal.event(lan, line(personal.room.roomId)))
    expect(matrixRoomPreview(personal.room, me)).toMatchObject({ sender: 'Lan', text: 'Checking the next step.' })
  })
})

describe('a chat’s unread state', () => {
  it('is unread while someone else’s newest message is past your receipt, and read once it is not', async () => {
    const { room, event, add, receipt } = fixture()
    const mine = await add(event(me, { msgtype: 'm.text', body: 'Hi' }))

    // Your own message reads everything before it.
    expect(matrixRoomUnread(room, me)).toBe(false)

    const theirs = await add(event(lan, { msgtype: 'm.text', body: 'Hello!' }))
    expect(matrixRoomUnread(room, me)).toBe(true)
    // An ignored person's message never makes a chat unread.
    expect(matrixRoomUnread(room, me, new Set([lan]))).toBe(false)

    // A private receipt (what Atum sends) reads it, as a public one does.
    receipt(theirs.getId()!)
    expect(matrixRoomUnread(room, me)).toBe(false)

    // An edit or a reaction after it is not a new message.
    await add(
      event(lan, {
        msgtype: 'm.text',
        body: '* Hello again',
        'm.new_content': { msgtype: 'm.text', body: 'Hello again' },
        'm.relates_to': { rel_type: 'm.replace', event_id: theirs.getId() }
      }),
      event(lan, { 'm.relates_to': { rel_type: 'm.annotation', event_id: mine.getId(), key: '❤️' } }, EventType.Reaction)
    )
    expect(matrixRoomUnread(room, me)).toBe(false)
  })

  it('projects counts, highlights and unread while reactions leave roster recency at the message time', async () => {
    const { client, room, event, add } = fixture()
    const message = await add(event(lan, { msgtype: 'm.text', body: '@Minh can you look?' }))
    const reaction = event(bao, { 'm.relates_to': { rel_type: 'm.annotation', event_id: message.getId(), key: '👀' } }, EventType.Reaction)
    await add(reaction)

    room.setUnreadNotificationCount(NotificationCountType.Total, 2)
    room.setUnreadNotificationCount(NotificationCountType.Highlight, 1)
    room.setThreadUnreadNotificationCount('$thread', NotificationCountType.Total, 3)

    const projected = conversationRoom(client, room)

    expect(projected).toMatchObject({
      // The room's count and its threads' together.
      unreadNotifications: 5,
      highlights: 1,
      unread: true,
      preview: { own: false, sender: 'Lan', kind: 'text', text: '@Minh can you look?' }
    })
    expect(projected.preview?.at).toBe(message.getTs())
    expect(projected.lastActiveAt).toBe(message.getTs())
    expect(reaction.getTs()).toBeGreaterThan(message.getTs())
  })

  it('enumerates loaded legacy threads once for all row fields', async () => {
    const { client, room, event, add } = fixture()
    await add(event(lan, { msgtype: 'm.text', body: 'Loaded' }))
    const getThreads = vi.spyOn(room, 'getThreads')

    conversationRoom(client, room)
    expect(getThreads).toHaveBeenCalledOnce()
  })
})

describe('whether anyone has spoken in an assistant’s chat (the first run’s test of a new account)', () => {
  /** A chat whose loaded history starts at its creation, as a new account's does. */
  async function assistantChat(type: string = MATRIX_ASSISTANT_ROOM_TYPE) {
    const f = fixture()

    const create = new MatrixEvent({
      type: EventType.RoomCreate,
      state_key: '',
      event_id: '$create',
      sender: me,
      room_id: f.room.roomId,
      origin_server_ts: 500,
      content: { creator: me, type }
    })

    f.room.currentState.setStateEvents([create])
    await f.room.addLiveEvents([create], { addToState: false })

    return f
  }

  it('is none for a chat that reaches its creation and holds no message, and says nothing otherwise', async () => {
    const { room, add, event } = await assistantChat()

    expect(matrixRoomDialogue(room)).toBe('none')

    // Only state, a reaction or a receipt-like event: still nobody has spoken.
    await add(event(me, { 'm.relates_to': { rel_type: 'm.annotation', event_id: '$create', key: '👍' } }, EventType.Reaction))
    expect(matrixRoomDialogue(room)).toBe('none')

    // A timeline that does not begin at the room's creation cannot say there never was a message.
    const { room: partial, add: addPartial, event: partialEvent } = fixture()
    expect(matrixRoomDialogue(partial)).toBeUndefined()
    await addPartial(
      partialEvent(me, { name: 'Atum' }, EventType.RoomName),
      partialEvent(lan, { membership: 'join' }, EventType.RoomMember)
    )
    expect(matrixRoomDialogue(partial)).toBeUndefined()
  })

  it("never previews an agent's working line its turn cleared, but keeps the answer before it", async () => {
    const { room, event, add } = fixture()

    await add(event(lan, { msgtype: 'm.text', body: 'Here is the plan' }))
    const line = await add(event(lan, { msgtype: 'm.notice', body: 'Checking the calendar' }))
    line.makeRedacted(
      new MatrixEvent({
        type: EventType.RoomRedaction,
        event_id: '$turn-ended',
        sender: lan,
        redacts: line.getId(),
        content: { reason: MATRIX_TRANSIENT_REDACTION_REASON }
      }),
      room
    )
    expect(matrixRoomPreview(room, me)).toMatchObject({ kind: 'text', text: 'Here is the plan' })

    // The same sender deleting a message for any other reason is still a deleted message.
    const real = await add(event(lan, { msgtype: 'm.text', body: 'oops' }))
    real.makeRedacted(
      new MatrixEvent({ type: EventType.RoomRedaction, event_id: '$real', sender: lan, redacts: real.getId(), content: {} }),
      room
    )
    expect(matrixRoomPreview(room, me)).toMatchObject({ kind: 'deleted' })
  })

  it('is started by any message of either side, readable or not, deleted or edited', async () => {
    for (const make of [
      (event: ReturnType<typeof fixture>['event']) => event(me, { msgtype: 'm.text', body: 'Bông' }),
      (event: ReturnType<typeof fixture>['event']) => event(lan, { msgtype: 'm.text', body: 'Hi Minh' }),
      // An answer this device cannot read yet is still an answer.
      (event: ReturnType<typeof fixture>['event']) =>
        event(lan, { algorithm: 'm.megolm.v1.aes-sha2', ciphertext: 'x' }, EventType.RoomMessageEncrypted),
      (event: ReturnType<typeof fixture>['event']) => event(me, { url: 'mxc://test/sticker' }, EventType.Sticker),
      // The agent's one progress line is a message of its own: a turn happened.
      (event: ReturnType<typeof fixture>['event']) => event(lan, { msgtype: 'm.notice', body: 'Working…' })
    ]) {
      const { room, add, event } = await assistantChat()
      await add(make(event))
      expect(matrixRoomDialogue(room)).toBe('started')
    }

    const { room, add, event } = await assistantChat()
    const deleted = await add(event(me, { msgtype: 'm.text', body: 'oops' }))

    deleted.makeRedacted(
      new MatrixEvent({ type: EventType.RoomRedaction, event_id: '$redaction', sender: me, redacts: deleted.getId(), content: {} }),
      room
    )
    expect(matrixRoomDialogue(room)).toBe('started')
  })

  it('is started even when the loaded history is only the latest part of a long one', async () => {
    const { room, add, event } = fixture()

    await add(event(lan, { msgtype: 'm.text', body: 'Welcome back' }))
    expect(matrixRoomDialogue(room)).toBe('started')
  })

  it('is projected onto an assistant’s chat only', async () => {
    const assistant = await assistantChat()
    expect(conversationRoom(assistant.client, assistant.room).dialogue).toBe('none')

    await assistant.add(assistant.event(me, { msgtype: 'm.text', body: 'Hi' }))
    expect(conversationRoom(assistant.client, assistant.room).dialogue).toBe('started')

    // An ordinary chat carries no such field: nobody reads its dialogue for the first run.
    const people = fixture()
    await people.add(people.event(lan, { msgtype: 'm.text', body: 'Dinner?' }))
    expect(Object.hasOwn(conversationRoom(people.client, people.room), 'dialogue')).toBe(false)
  })
})

describe('a muted Team Space room’s own mentions', () => {
  it('counts direct mentions after the receipt, never channel-wide ones, @here or ignored senders', async () => {
    const { room, event, add, receipt } = fixture()
    const old = await add(event(lan, { msgtype: 'm.text', body: '@minh earlier', 'm.mentions': { user_ids: [me] } }))
    receipt(old.getId()!)
    await add(
      // Your own message reads everything before it, as the server's receipts do.
      event(me, { msgtype: 'm.text', body: 'my own @minh', 'm.mentions': { user_ids: [me] } }),
      event(lan, { msgtype: 'm.text', body: 'plain chatter' }),
      event(lan, { msgtype: 'm.text', body: '@minh look', 'm.mentions': { user_ids: [me] } }),
      event(lan, { msgtype: 'm.text', body: '@channel all hands', 'm.mentions': { room: true } }),
      event(lan, { msgtype: 'm.text', body: '@here standup', 'm.mentions': { user_ids: [me] } }),
      event(bao, { msgtype: 'm.text', body: '@minh from bao', 'm.mentions': { user_ids: [me] } })
    )

    expect(matrixMutedDirectMentions(room, me)).toBe(2)
    expect(matrixMutedDirectMentions(room, me, new Set([bao]))).toBe(1)
  })

  it('keeps a direct mention that shares a message with @here, and one that only quotes @here in code', async () => {
    const { room, event, add } = fixture()
    await add(
      event(lan, { msgtype: 'm.text', body: `@here and [Minh](https://matrix.to/#/${encodeURIComponent(me)}) please`,
        'm.mentions': { user_ids: [me, bao] } }),
      event(lan, { msgtype: 'm.text', body: '@minh, type `@here` to ping', 'm.mentions': { user_ids: [me] } }),
      event(lan, { msgtype: 'm.text', body: '@here standup', 'm.mentions': { user_ids: [me] } })
    )

    expect(matrixMutedDirectMentions(room, me)).toBe(2)
  })

  it('keeps a direct mention another client wrote without a link beside @here (review round 3)', async () => {
    const { room, event, add } = fixture()
    await add(
      event(lan, { msgtype: 'm.text', body: '@here and @minh please review', 'm.mentions': { user_ids: [me, bao] } }),
      event(lan, { msgtype: 'm.text', body: `@here ${me} too`, 'm.mentions': { user_ids: [me] } }),
      event(lan, { msgtype: 'm.text', body: '@here and @minhx', 'm.mentions': { user_ids: [me] } })
    )

    expect(matrixMutedDirectMentions(room, me)).toBe(2)
  })

  it('clears once the newest message is read', async () => {
    const { room, event, add, receipt } = fixture()
    const last = await add(event(lan, { msgtype: 'm.text', body: '@minh look', 'm.mentions': { user_ids: [me] } }))
    receipt(last.getId()!)

    expect(matrixMutedDirectMentions(room, me)).toBe(0)
  })
})

describe('leaked Work learning protocol events in room summaries', () => {
  const validAnswer = {
    v: 1,
    request_id: 'req-1',
    state: 'answered',
    data_class: 'non_google',
    part: 1,
    parts: 1
  }

  it('skips leaked learning events in preview, dialogue, unread, and muted direct mentions while keeping ask_my_agent', async () => {
    const { room, event, add, receipt } = fixture()

    const create = new MatrixEvent({
      type: EventType.RoomCreate,
      state_key: '',
      event_id: '$create-work',
      sender: me,
      room_id: room.roomId,
      origin_server_ts: 500,
      content: { creator: me, type: MATRIX_ASSISTANT_ROOM_TYPE }
    })

    room.currentState.setStateEvents([create])
    await room.addLiveEvents([create], { addToState: false })

    await add(
      event(me, {
        msgtype: WORK_LEARNING_MSGTYPE,
        body: 'Hidden learning request',
        'm.mentions': { user_ids: [lan] },
        [WORK_REQUEST_KEY]: { v: 1, intent: 'learning', request_id: 'req-1' }
      }),
      event(lan, {
        msgtype: 'm.text',
        body: '\u2063',
        'm.mentions': { user_ids: [me] },
        [WORK_ANSWER_KEY]: { ...validAnswer, learning: { threadId: 'work-learning-1', runId: 'run-1' } }
      })
    )

    expect(matrixRoomPreview(room, me)).toBeUndefined()
    expect(matrixRoomDialogue(room)).toBe('none')
    expect(matrixRoomUnread(room, me)).toBe(false)
    expect(matrixMutedDirectMentions(room, me)).toBe(0)

    const asked = await add(
      event(me, {
        msgtype: 'm.text',
        body: 'Where is the deck?',
        [WORK_REQUEST_KEY]: { v: 1, intent: 'question', request_id: 'req-2' }
      })
    )

    expect(matrixRoomDialogue(room)).toBe('started')
    expect(matrixRoomPreview(room, me)).toMatchObject({ own: true, kind: 'text', text: 'Where is the deck?' })

    const answered = await add(
      event(lan, {
        msgtype: 'm.text',
        body: '@minh It is in Drive.',
        'm.mentions': { user_ids: [me] },
        [WORK_ANSWER_KEY]: validAnswer
      })
    )

    expect(matrixRoomPreview(room, me)).toMatchObject({ own: false, kind: 'text', text: '@minh It is in Drive.' })
    expect(matrixRoomUnread(room, me)).toBe(true)
    expect(matrixMutedDirectMentions(room, me)).toBe(1)

    // Once the real answer is read, a newer leaked learning event must not re-dirty preview, unread, or mentions.
    receipt(answered.getId()!)
    await add(
      event(lan, {
        msgtype: 'm.text',
        body: '@minh leaked learning ping',
        'm.mentions': { user_ids: [me] },
        [WORK_REQUEST_KEY]: { v: 1, intent: 'learning', request_id: 'req-3' }
      }),
      event(lan, {
        msgtype: 'm.text',
        body: '\u2063',
        'm.mentions': { user_ids: [me] },
        [WORK_ANSWER_KEY]: validAnswer
      })
    )
    expect(matrixRoomPreview(room, me)).toMatchObject({ own: false, kind: 'text', text: '@minh It is in Drive.' })
    expect(matrixRoomUnread(room, me)).toBe(false)
    expect(matrixMutedDirectMentions(room, me)).toBe(0)
    expect(asked.getId()).toBeTruthy()
  })

  it('suppresses valid, malformed, and future-v2 voice transcript sidecars from preview, unread, dialogue, and muted mentions', async () => {
    const { room, add, event, receipt } = fixture()
    const create = new MatrixEvent({
      type: EventType.RoomCreate,
      room_id: room.roomId,
      event_id: '$create-vt',
      sender: me,
      state_key: '',
      origin_server_ts: 1,
      content: { creator: me }
    })

    room.currentState.setStateEvents([create])
    await room.addLiveEvents([create], { addToState: false })

    // Only a voice transcript sidecar in the room -> no preview, no dialogue, no unread, no mentions.
    await add(
      event(lan, {
        msgtype: 'm.notice',
        body: 'Voice transcript: orphan',
        'm.mentions': { user_ids: [me] },
        'm.relates_to': { rel_type: 'm.reference', event_id: '$audio-orphan' },
        'io.atum.voice_transcript': { v: 1, status: 'ready', text: 'orphan' }
      })
    )

    expect(matrixRoomPreview(room, me)).toBeUndefined()
    expect(matrixRoomDialogue(room)).toBe('none')
    expect(matrixRoomUnread(room, me)).toBe(false)
    expect(matrixMutedDirectMentions(room, me)).toBe(0)

    // Voice message arrives, then read, then valid + future v2 + malformed transcript sidecars arrive.
    const voice = await add(
      event(me, {
        msgtype: 'm.audio',
        body: 'voice.ogg',
        url: 'mxc://test/voice',
        'org.matrix.msc3245.voice': {}
      })
    )
    receipt(voice.getId()!)

    await add(
      event(lan, {
        msgtype: 'm.notice',
        body: 'Voice transcript: Meet at 3pm',
        'm.mentions': { user_ids: [me] },
        'm.relates_to': { rel_type: 'm.reference', event_id: voice.getId()! },
        'io.atum.voice_transcript': { v: 1, status: 'ready', text: 'Meet at 3pm' }
      }),
      event(lan, {
        msgtype: 'm.notice',
        body: 'Future v2 transcript',
        'm.mentions': { user_ids: [me] },
        'm.relates_to': { rel_type: 'm.reference', event_id: voice.getId()! },
        'io.atum.voice_transcript': { v: 2, status: 'ready', text: 'Future v2' }
      }),
      event(lan, {
        msgtype: 'm.text',
        body: '@minh malformed carrier',
        'm.mentions': { user_ids: [me] },
        'io.atum.voice_transcript': null
      })
    )

    // Preview walks back to the voice message; unread and muted direct mentions stay clean.
    expect(matrixRoomPreview(room, me)).toMatchObject({ own: true, kind: 'audio' })
    expect(matrixRoomUnread(room, me)).toBe(false)
    expect(matrixMutedDirectMentions(room, me)).toBe(0)
  })
})
