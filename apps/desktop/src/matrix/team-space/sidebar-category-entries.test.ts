import { describe, expect, it } from 'vitest'

import { teamSpaceCategoryEntries } from './sidebar-categories'

type Channels = Parameters<typeof teamSpaceCategoryEntries>[0]['channels']
type Conversations = Parameters<typeof teamSpaceCategoryEntries>[0]['conversations']

const channel = (roomId: string, over: Record<string, unknown> = {}) => ({
  id: `channel-${roomId}`, displayName: roomId.slice(1, 4), state: 'active', room: { state: 'ready', roomId }, ...over
})
const conversation = (roomId: string, over: Record<string, unknown> = {}) => ({
  id: `conversation-${roomId}`, participants: [], room: { state: 'ready', roomId }, ...over
})

function entries(channels: unknown[], conversations: unknown[]) {
  return teamSpaceCategoryEntries({
    channels: channels as Channels,
    conversations: conversations as Conversations,
    defaultChannelName: 'general',
    rooms: [],
    someone: 'Someone'
  }).map(entry => [entry.kind, entry.roomId])
}

describe('Team Space category rows follow the Shell directories', () => {
  it('lists only ready, admitted rooms: never an invitation, an archived channel or a hidden conversation', () => {
    expect(entries([
      channel('!ops:test'),
      channel('!invite:test', { admission: { state: 'invited' } }),
      channel('!old:test', { state: 'archived' }),
      channel('!pending:test', { room: { state: 'provisioning', roomId: '!pending:test' } })
    ], [
      conversation('!dm:test'),
      conversation('!hidden:test', { hidden: true })
    ])).toEqual([['channel', '!ops:test'], ['conversation', '!dm:test']])
  })

  it('keeps a just-converted group DM as one channel row while both directories still name its room', () => {
    expect(entries([channel('!group:test')], [conversation('!group:test'), conversation('!dm:test')]))
      .toEqual([['channel', '!group:test'], ['conversation', '!dm:test']])
  })

  it('shows nothing before the directories answer, whatever the stored categories name', () => {
    expect(entries([], [])).toEqual([])
  })
})
