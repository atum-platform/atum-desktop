import { describe, expect, it } from 'vitest'

import type { MatrixRoom } from '../../shared/matrix'

import {
  admitCompanyMentionsPage,
  admitSavedMessageRows,
  admittedCompanyRoomIds,
  type CompanyRoomAdmissionPorts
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
    conversationListed: (_companyId, conversationId, roomId) => listed.conversations?.[conversationId] === roomId
  }
}

describe('owner-side Team Space room admission', () => {
  it('keeps only rooms main’s own recent directory reads list, whatever the renderer asked for', () => {
    const admission = ports({ channels: { [channel]: '!channel:test', [converted]: '!converted:test' }, conversations: { [dm]: '!dm:test' } })

    expect(admittedCompanyRoomIds(admission, company,
      ['!channel:test', '!dm:test', '!converted:test', '!left:test', '!spoof:test', '!unknown:test']))
      .toEqual(['!channel:test', '!dm:test', '!converted:test'])
    // Another company's request names nothing of this one.
    expect(admittedCompanyRoomIds(admission, other, ['!channel:test'])).toEqual([])
  })

  it('admits nothing when the reads failed, are old, or never happened (fail closed)', () => {
    expect(admittedCompanyRoomIds(ports({}), company, ['!channel:test', '!dm:test'])).toEqual([])
  })

  it('checks an older-mentions answer again: a room withdrawn while the homeserver was read drops out', () => {
    const page = { items: [
      { companyId: company, roomId: '!channel:test', eventId: '$a' },
      { companyId: company, roomId: '!dm:test', eventId: '$b' }
    ], next: 'n' }

    expect(admitCompanyMentionsPage(ports({ channels: { [channel]: '!channel:test' } }), company, page)).toEqual({
      items: [{ companyId: company, roomId: '!channel:test', eventId: '$a' }], next: 'n'
    })
  })

  it('returns a Saved row whose room is not admitted as an unavailable pointer, without its name or text', () => {
    const rows = [
      { room_id: '!channel:test', event_id: '$a', saved_at: 1, available: true, companyId: company, roomName: 'ops', body: 'secret' },
      { room_id: '!dm:test', event_id: '$b', saved_at: 2, available: true, companyId: company, roomName: 'Lan', body: 'hello' }
    ]

    expect(admitSavedMessageRows(ports({ channels: { [channel]: '!channel:test' } }), rows)).toEqual([
      rows[0],
      { room_id: '!dm:test', event_id: '$b', saved_at: 2, available: false }
    ])
  })
})
