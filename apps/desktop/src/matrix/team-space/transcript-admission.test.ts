import { describe, expect, it } from 'vitest'

import type { MatrixRoom } from '../../../shared/matrix'

import { companyTranscriptAdmitted } from './transcript-admission'

const channel: MatrixRoom = {
  id: '!private:test', name: 'Plans', membership: 'join', encrypted: false,
  companyChannel: { companyId: 'acme', channelId: 'ch-1' }
}

describe('the open transcript follows Shell admission', () => {
  it('shows a channel only while the current directory names it, whatever Matrix membership says', () => {
    const input = { room: channel, companyId: 'acme', directoryReady: true }

    expect(companyTranscriptAdmitted({ ...input, admittedRoomIds: ['!private:test'] })).toBe(true)
    // Shell revoked the private channel; Matrix still has the room joined until reconciliation.
    expect(companyTranscriptAdmitted({ ...input, admittedRoomIds: [] })).toBe(false)
    // A refresh still in flight, or another company selected: closed, not shown from cache.
    expect(companyTranscriptAdmitted({ ...input, directoryReady: false, admittedRoomIds: ['!private:test'] })).toBe(false)
    expect(companyTranscriptAdmitted({ ...input, companyId: 'beta', admittedRoomIds: ['!private:test'] })).toBe(false)
  })

  it('admits a converted group DM through the channel directory under its same room', () => {
    const converted: MatrixRoom = {
      ...channel, id: '!group:test', companyChannel: undefined, companyConversation: { companyId: 'acme', conversationId: 'c-1' }
    }

    expect(companyTranscriptAdmitted({ room: converted, companyId: 'acme', directoryReady: true, admittedRoomIds: ['!group:test'] })).toBe(true)
    expect(companyTranscriptAdmitted({ room: converted, companyId: 'acme', directoryReady: true, admittedRoomIds: [] })).toBe(false)
  })

  it('leaves rooms outside the directories to their own checks', () => {
    const notes: MatrixRoom = { id: '!notes:test', name: 'Notes', membership: 'join', encrypted: false }

    expect(companyTranscriptAdmitted({ room: notes, companyId: 'acme', directoryReady: false, admittedRoomIds: [] })).toBe(true)
    expect(companyTranscriptAdmitted({ room: undefined, companyId: 'acme', directoryReady: false, admittedRoomIds: [] })).toBe(true)
  })
})
