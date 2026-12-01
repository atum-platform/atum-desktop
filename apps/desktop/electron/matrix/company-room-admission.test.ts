import { describe, expect, it, vi } from 'vitest'

import type { MatrixRoom } from '../../shared/matrix'

import {
  admitCompanyMentionsPage,
  admitSavedMessageRows,
  admittedCompanyRoomIds,
  type CompanyRoomAdmissionPorts,
  runAdmittedCompanyCommand
} from './company-room-admission'

const company = '00000000-0000-4000-8000-00000000000a'
const other = '00000000-0000-4000-8000-00000000000b'
const channel = '00000000-0000-4000-8000-0000000000c1'
const converted = '00000000-0000-4000-8000-0000000000c2'
const dm = '00000000-0000-4000-8000-0000000000d1'

const room = (id: string, over: Partial<MatrixRoom>): MatrixRoom =>
  ({ id, name: id, membership: 'join', encrypted: false, ...over }) as MatrixRoom

function ports(listed: { channels?: Record<string, string>; conversations?: Record<string, string> }): CompanyRoomAdmissionPorts {
  const rooms = [
    room('!channel:test', { companyChannel: { companyId: company, channelId: channel } }),
    room('!dm:test', { companyConversation: { companyId: company, conversationId: dm } }),
    room('!converted:test', { companyConversation: { companyId: company, conversationId: converted } }),
    room('!left:test', { membership: 'leave', companyChannel: { companyId: company, channelId: channel } }),
    room('!spoof:test', { companyChannel: { companyId: company, channelId: '00000000-0000-4000-8000-0000000000ee' } })
  ]

  return {
    rooms: () => rooms,
    channelListed: (_companyId, channelId, roomId) => listed.channels?.[channelId] === roomId,
    conversationListed: (_companyId, conversationId, roomId) => listed.conversations?.[conversationId] === roomId,
    fence: async () => FENCE
  }
}

const FENCE = { channels: 0, conversations: 0 }

describe('owner-side Team Space room admission', () => {
  it('keeps only rooms main’s own recent directory reads list, whatever the renderer asked for', () => {
    const admission = ports({ channels: { [channel]: '!channel:test', [converted]: '!converted:test' }, conversations: { [dm]: '!dm:test' } })

    expect(admittedCompanyRoomIds(admission, company,
      ['!channel:test', '!dm:test', '!converted:test', '!left:test', '!spoof:test', '!unknown:test'], FENCE))
      .toEqual(['!channel:test', '!dm:test', '!converted:test'])
    // Another company's request names nothing of this one.
    expect(admittedCompanyRoomIds(admission, other, ['!channel:test'], FENCE)).toEqual([])
  })

  it('admits nothing when the reads failed, are old, or never happened (fail closed)', () => {
    expect(admittedCompanyRoomIds(ports({}), company, ['!channel:test', '!dm:test'], FENCE)).toEqual([])
  })

  it('checks an older-mentions answer again: a room withdrawn while the homeserver was read drops out', () => {
    const page = { items: [
      { companyId: company, roomId: '!channel:test', eventId: '$a' },
      { companyId: company, roomId: '!dm:test', eventId: '$b' }
    ], next: 'n' }

    expect(admitCompanyMentionsPage(ports({ channels: { [channel]: '!channel:test' } }), company, page, FENCE)).toEqual({
      items: [{ companyId: company, roomId: '!channel:test', eventId: '$a' }], next: 'n'
    })
  })

  it('returns a Saved row whose room is not admitted as an unavailable pointer, without its name or text', async () => {
    const rows = [
      { room_id: '!channel:test', event_id: '$a', saved_at: 1, available: true, companyId: company, roomName: 'ops', body: 'secret' },
      { room_id: '!dm:test', event_id: '$b', saved_at: 2, available: true, companyId: company, roomName: 'Lan', body: 'hello' }
    ]

    expect(await admitSavedMessageRows(ports({ channels: { [channel]: '!channel:test' } }), rows)).toEqual([
      rows[0],
      { room_id: '!dm:test', event_id: '$b', saved_at: 2, available: false }
    ])
  })

  it('takes a fresh fence per command and per Saved company: a read from before it admits nothing (review round 4)', async () => {
    // The only read that lists the channel is number 3; a fence taken at 3 needs a read started after it.
    let fenceAt = 0
    const fences: string[] = []

    const admission: CompanyRoomAdmissionPorts = {
      ...ports({}),
      channelListed: (_companyId, channelId, roomId, since) => channelId === channel && roomId === '!channel:test' && 3 > since,
      fence: async companyId => {
        fences.push(companyId)

        return { channels: fenceAt, conversations: fenceAt }
      }
    }

    const run = vi.fn(async (roomIds: string[]) => ({ items: roomIds.map(roomId => ({ companyId: company, roomId })) }))

    expect(await runAdmittedCompanyCommand(admission, { kind: 'companyMentions', companyId: company, roomIds: ['!channel:test'] }, run))
      .toEqual({ items: [{ companyId: company, roomId: '!channel:test' }] })

    fenceAt = 3
    expect(await runAdmittedCompanyCommand(admission, { kind: 'companyMarkRead', companyId: company, roomIds: ['!channel:test'] }, run))
      .toEqual({ items: [] })
    expect(run).toHaveBeenLastCalledWith([])

    // Saved spans companies: each company with a row gets its own fence, whichever company the window shows.
    fences.length = 0
    fenceAt = 0
    const rows = [
      { room_id: '!channel:test', event_id: '$a', saved_at: 1, available: true, companyId: company, body: 'a' },
      { room_id: '!b:test', event_id: '$b', saved_at: 2, available: true, companyId: other, body: 'b' },
      { room_id: '!plain:test', event_id: '$c', saved_at: 3, available: true, body: 'c' }
    ]

    await admitSavedMessageRows(admission, rows)
    expect(fences.sort()).toEqual([company, other].sort())
  })

  it('checks an older-mentions answer under a fence taken after the homeserver answered, not the first one (review round 5)', async () => {
    // Main's directory reads, in order: each records whether the channel was listed when it was read.
    const reads: boolean[] = []
    let withdrawn = false

    const admission: CompanyRoomAdmissionPorts = {
      ...ports({}),
      channelListed: (_companyId, channelId, roomId, since) =>
        channelId === channel && roomId === '!channel:test' && reads.length > since && reads.at(-1) === true,
      fence: async () => {
        const since = reads.length
        reads.push(!withdrawn)

        return { channels: since, conversations: since }
      }
    }

    // The channel is withdrawn while the homeserver is being read; nothing else makes main read the directory again.
    const run = vi.fn(async (roomIds: string[]) => {
      withdrawn = true

      return { items: roomIds.map(roomId => ({ companyId: company, roomId, eventId: '$late' })) }
    })

    expect(await runAdmittedCompanyCommand(admission, { kind: 'companyMentions', companyId: company, roomIds: ['!channel:test'] }, run))
      .toEqual({ items: [] })
    expect(run).toHaveBeenCalledWith(['!channel:test'])
  })
})
