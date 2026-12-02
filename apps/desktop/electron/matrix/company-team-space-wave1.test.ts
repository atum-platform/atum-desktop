import { describe, expect, it } from 'vitest'

import { parseTeamSpaceResponse, teamSpaceRoute } from './company-team-space'

const COMPANY = '10000000-0000-4000-8000-00000000000a'
const CHANNEL = '18000000-0000-4000-8000-00000000000a'
const REQUEST = '20000000-0000-4000-8000-00000000000a'
const MEMBER = 'A'.repeat(43)
const ROOM = '!original:example'

const headers = (values: Record<string, string>) => ({ get: (name: string) => values[name] ?? null })

describe('Team Space authority Wave 1: channel visibility', () => {
  const request = {
    action: 'channel-set-visibility' as const, companyId: COMPANY, channelId: CHANNEL,
    requestId: REQUEST, visibility: 'public' as const, expectedChannelGeneration: 7
  }

  it('posts exactly three keys on channel wire 1.4, without the direct-add profile', () => {
    expect(teamSpaceRoute(request)).toEqual({
      method: 'POST',
      path: `/companies/${COMPANY}/channels/${CHANNEL}/set-visibility`,
      wire: '1.4',
      body: { requestId: REQUEST, visibility: 'public', expectedChannelGeneration: 7 }
    })
  })

  it("accepts only this channel's schema-1 receipt at the visibility asked for", () => {
    const receipt = { schemaVersion: 1, channelId: CHANNEL, visibility: 'public', channelGeneration: 8, metadataRevision: 3, replayed: false }

    expect(parseTeamSpaceResponse(request, receipt)).toEqual(receipt)
    expect(parseTeamSpaceResponse(request, { ...receipt, visibility: 'private' })).toBeNull()
    expect(parseTeamSpaceResponse(request, { ...receipt, channelId: COMPANY })).toBeNull()
    expect(parseTeamSpaceResponse(request, { ...receipt, extra: true })).toBeNull()
  })
})

describe('Team Space authority Wave 1: group DM conversion', () => {
  const request = {
    action: 'conversation-convert' as const, companyId: COMPANY, conversationId: CHANNEL, sourceRoomId: ROOM,
    requestId: REQUEST, expectedConversationGeneration: 4, displayName: 'Launch', memberRef: MEMBER
  }

  it('posts exactly four keys to …/convert on conversation wire 1.5; the source room stays local', () => {
    expect(teamSpaceRoute(request)).toEqual({
      method: 'POST',
      path: `/companies/${COMPANY}/conversations/${CHANNEL}/convert`,
      wire: '1.5',
      body: { requestId: REQUEST, expectedConversationGeneration: 4, displayName: 'Launch', memberRef: MEMBER }
    })
  })

  it('accepts the receipt only for the same ID and the same room', () => {
    const receipt = { schemaVersion: 1, channelId: CHANNEL, roomId: ROOM, channelGeneration: 2, replayed: false }

    expect(parseTeamSpaceResponse(request, receipt)).toEqual(receipt)
    expect(parseTeamSpaceResponse(request, { ...receipt, roomId: '!fresh:example' })).toBeNull()
    expect(parseTeamSpaceResponse(request, { ...receipt, channelId: COMPANY })).toBeNull()
  })
})

describe('Team Space authority Wave 1: capability headers', () => {
  it('carries the publish warning and the conversion capability only when the Shell sets them to true', () => {
    const snapshot = {
      schemaVersion: 5,
      channel: {
        id: CHANNEL, companyId: COMPANY, displayName: 'Plans', visibility: 'private', topic: '', purpose: '', state: 'active',
        ownerMemberRef: MEMBER, authorityGeneration: 1, channelGeneration: 3, metadataRevision: 1
      },
      selfAdmission: { memberRef: MEMBER, state: 'active', admissionEpoch: 1, admissionGeneration: 1 },
      memberCount: 2,
      room: { state: 'ready', roomId: ROOM },
      actions: []
    }

    const read = { action: 'read-admitted-channel' as const, companyId: COMPANY, channelId: CHANNEL }
    const parsed = parseTeamSpaceResponse(read, snapshot)

    // The fixture must be a valid 1.4 snapshot for this test to mean anything.
    expect(parsed).not.toBeNull()
    expect(parseTeamSpaceResponse(read, snapshot, headers({ 'Atum-Channel-Publish-Exposes-Prior-History': 'true' })))
      .toMatchObject({ publishExposesPriorHistory: true })
    expect(parseTeamSpaceResponse(read, snapshot, headers({ 'Atum-Channel-Publish-Exposes-Prior-History': 'false' })))
      .not.toHaveProperty('publishExposesPriorHistory')

    const directory = { schemaVersion: 6, conversations: [] }
    const list = { action: 'conversations' as const, companyId: COMPANY }

    expect(parseTeamSpaceResponse(list, directory, headers({ 'Atum-Group-DM-Conversion': 'true' })))
      .toEqual({ ...directory, groupDmConversion: true })
    expect(parseTeamSpaceResponse(list, directory)).toEqual(directory)
  })
})
