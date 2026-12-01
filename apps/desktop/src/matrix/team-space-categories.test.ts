import { EventType } from 'matrix-js-sdk'
import { describe, expect, it, vi } from 'vitest'

import { MATRIX_COMPANY_CHANNEL_BINDING, MATRIX_COMPANY_CHANNEL_TYPE } from '../../shared/matrix-company-channel-room'
import { teamSpaceSidebarFor } from '../../shared/matrix-team-space-sidebar'

import { markMatrixRoomUnread } from './message-commands'
import { markTeamSpaceRoomsRead, matrixTeamSpaceSidebar } from './team-space-categories'

vi.mock('./message-commands', () => ({ markMatrixRoomUnread: vi.fn(async () => undefined) }))

const owner = '@owner:test'
const companyA = '00000000-0000-4000-8000-00000000000a'
const companyB = '00000000-0000-4000-8000-00000000000b'

/** One account's server-side account data, shared by the devices signed in to it. */
function account() {
  return { values: new Map<string, unknown>() }
}

function device(server: ReturnType<typeof account>) {
  const client = {
    getSafeUserId: () => owner,
    store: {
      accountData: {
        entries: () => [...server.values].map(([type, value]) => [type, { getContent: () => value }] as const)
      }
    },
    http: {
      authedRequest: vi.fn(async (_method: string, path: string) => {
        const type = decodeURIComponent(path.split('/').at(-1)!)

        if (!server.values.has(type)) {throw Object.assign(new Error('missing'), { errcode: 'M_NOT_FOUND' })}

        return server.values.get(type)
      })
    },
    setAccountDataRaw: vi.fn(async (type: string, value: unknown) => {
      server.values.set(type, structuredClone(value))
    })
  }

  return { client, sidebar: matrixTeamSpaceSidebar(client as never, () => true, () => 1_000) }
}

describe('Team Space sidebar account data', () => {
  it('keeps each company apart and never puts the company id in the event type', async () => {
    const server = account()
    const { client, sidebar } = device(server)

    await sidebar.change(companyA, { kind: 'create', id: 'design', name: 'Design', roomIds: ['!d:test'] })
    await sidebar.change(companyB, { kind: 'dmLimit', limit: 15 })

    const snapshot = sidebar.snapshot(true)

    expect(teamSpaceSidebarFor(snapshot, companyA).categories[0]).toMatchObject({ name: 'Design', room_ids: ['!d:test'] })
    expect(teamSpaceSidebarFor(snapshot, companyA).dm_limit).toBe(0)
    expect(teamSpaceSidebarFor(snapshot, companyB).dm_limit).toBe(15)
    expect(client.setAccountDataRaw.mock.calls.map(([type]) => type).every(type =>
      type.startsWith('com.atum.team_space.sidebar.') && !type.includes(companyA) && !type.includes(companyB))).toBe(true)
  })

  it('applies a change to what the server holds now, so a change from the phone is kept', async () => {
    const server = account()
    const desk = device(server)
    const phone = device(server)

    await desk.sidebar.change(companyA, { kind: 'create', id: 'one', name: 'One' })
    await phone.sidebar.change(companyA, { kind: 'create', id: 'two', name: 'Two' })
    await desk.sidebar.change(companyA, { kind: 'mute', categoryId: 'one', muted: true })

    const record = teamSpaceSidebarFor(desk.sidebar.snapshot(true), companyA)

    expect(record.categories.map(category => category.id)).toEqual(['two', 'one', 'favorites', 'channels', 'direct_messages'])
    expect(record.categories[1]!.muted).toBe(true)
    expect(record.revision).toBe(3)
  })

  it('detects another device writing the same revision with different content, and applies the change again on top', async () => {
    const server = account()
    const desk = device(server)
    const phone = device(server)

    await desk.sidebar.change(companyA, { kind: 'create', id: 'one', name: 'One' })
    // The phone's write lands between the desk's write and its read-back, at the same incremented revision.
    const write = desk.client.setAccountDataRaw.getMockImplementation()!
    desk.client.setAccountDataRaw.mockImplementationOnce(async (type: string, value: unknown) => {
      await write(type, value)
      await phone.sidebar.change(companyA, { kind: 'create', id: 'phone', name: 'Phone' })
      // Same revision as the desk's, different content.
      const raced = structuredClone(server.values.get(type)) as { revision: number }
      raced.revision = (value as { revision: number }).revision
      server.values.set(type, raced)
    })

    await desk.sidebar.change(companyA, { kind: 'create', id: 'desk', name: 'Desk' })

    const record = teamSpaceSidebarFor(desk.sidebar.snapshot(true), companyA)
    expect(record.categories.map(category => category.id)).toEqual(expect.arrayContaining(['phone', 'desk', 'one']))
  })

  it('refuses to overwrite a record it cannot read, and writes nothing for a change with no effect', async () => {
    const server = account()
    const { client, sidebar } = device(server)

    await sidebar.change(companyA, { kind: 'delete', categoryId: 'channels' })
    expect(client.setAccountDataRaw).not.toHaveBeenCalled()

    await sidebar.change(companyA, { kind: 'create', id: 'x', name: 'X' })
    const [type] = client.setAccountDataRaw.mock.calls[0]!
    server.values.set(type, { version: 9 })

    await expect(sidebar.change(companyA, { kind: 'rename', categoryId: 'x', name: 'Y' })).rejects.toThrow('matrix_team_space_sidebar_readonly')
    expect(server.values.get(type)).toEqual({ version: 9 })
  })
})

describe('Mark category as read', () => {
  function room(roomId: string, teamSpace: boolean, membership = 'join') {
    const creation = {
      getContent: () => teamSpace
        ? { type: MATRIX_COMPANY_CHANNEL_TYPE, room_version: '11', [MATRIX_COMPANY_CHANNEL_BINDING]: { companyId: companyA, channelId: '00000000-0000-4000-8000-00000000c001' } }
        : { room_version: '11' },
      getSender: () => '@manager:test'
    }

    return {
      roomId,
      getMyMembership: () => membership,
      currentState: { getStateEvents: (type: string, key: string) => type === EventType.RoomCreate && key === '' ? creation : null }
    }
  }

  it('reads only joined Team Space rooms, through the existing private Mark as read path', async () => {
    const rooms = [room('!team:test', true), room('!personal:test', false), room('!left:test', true, 'leave')]
    const client = { getRoom: (id: string) => rooms.find(value => value.roomId === id) ?? null }

    const read = await markTeamSpaceRoomsRead(client as never, ['!team:test', '!personal:test', '!left:test', '!gone:test'])

    expect(read).toBe(1)
    expect(vi.mocked(markMatrixRoomUnread).mock.calls.map(([, target, unread]) => [(target as { roomId: string }).roomId, unread]))
      .toEqual([['!team:test', false]])
  })
})
