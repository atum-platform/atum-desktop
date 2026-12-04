import { describe, expect, it, vi } from 'vitest'

import { MATRIX_STATUS_EXPIRY_MAX_MS, type MatrixCustomStatus } from '../../../shared/matrix-presence'

import {
  parseTeamSpaceSlash,
  runTeamSpaceSlash,
  type TeamSpaceSlashActions,
  teamSpaceSlashActions,
  teamSpaceSlashSuggestions
} from './slash-commands'

const channel = { roomId: '!ops:test', muted: false, channelId: 'c1' }
const conversation = { roomId: '!dm:test', muted: true, conversationId: 'd1' }

type HandOff = Awaited<ReturnType<TeamSpaceSlashActions['message']>>

function actions(taken: HandOff = 'taken'): TeamSpaceSlashActions & { calls: unknown[] } {
  const calls: unknown[] = []

  return {
    calls,
    message: vi.fn(async intent => { calls.push(['message', intent]); return taken }),
    setDnd: vi.fn(async on => void calls.push(['dnd', on])),
    mute: vi.fn(async (roomId, muted) => void calls.push(['mute', roomId, muted])),
    intent: vi.fn(intent => void calls.push(['intent', intent]))
  }
}

const run = async (text: string, room: Parameters<typeof runTeamSpaceSlash>[1] = channel, taken: HandOff = 'taken') => {
  const slash = parseTeamSpaceSlash(text)

  if (slash?.kind !== 'command') {throw new Error(`not a command: ${text}`)}
  const bound = actions(taken)
  const outcome = await runTeamSpaceSlash(slash, room, bound)

  return { outcome, calls: bound.calls }
}

describe('Team Space slash commands', () => {
  it('reads commands, Mattermost’s // escape, and leaves ordinary text alone', () => {
    expect(parseTeamSpaceSlash('/header  Q4 launch  ')).toEqual({ kind: 'command', name: 'header', args: 'Q4 launch' })
    expect(parseTeamSpaceSlash('/DND')).toEqual({ kind: 'command', name: 'dnd', args: '' })
    expect(parseTeamSpaceSlash('//etc/hosts is wrong')).toEqual({ kind: 'text', body: '/etc/hosts is wrong' })
    expect(parseTeamSpaceSlash('/shrug')).toEqual({ kind: 'unknown', name: 'shrug' })
    expect(parseTeamSpaceSlash('hello /dnd')).toBeNull()
  })

  it('offers the commands while the first word is typed, never the automatic ones', () => {
    expect(teamSpaceSlashSuggestions('/')).not.toContain('away')
    expect(teamSpaceSlashSuggestions('/')).toContain('dnd')
    expect(teamSpaceSlashSuggestions('/m')).toEqual(['mute', 'msg'])
    expect(teamSpaceSlashSuggestions('/mute ')).toEqual([])
    expect(teamSpaceSlashSuggestions('mute')).toEqual([])
  })

  it('maps each command to the window’s own action', async () => {
    expect(await run('/dnd')).toEqual({ outcome: 'done', calls: [['dnd', true]] })
    expect(await run('/online')).toEqual({ outcome: 'done', calls: [['dnd', false]] })
    expect(await run('/away')).toEqual({ outcome: 'automatic', calls: [] })
    expect(await run('/mute')).toEqual({ outcome: 'done', calls: [['mute', '!ops:test', true]] })
    expect(await run('/mute', conversation)).toEqual({ outcome: 'done', calls: [['mute', '!dm:test', false]] })
    expect(await run('/leave')).toEqual({ outcome: 'done', calls: [['intent', { kind: 'leave-channel', channelId: 'c1' }]] })
    expect(await run('/leave', conversation)).toEqual({ outcome: 'done', calls: [['intent', { kind: 'conversation-hide', conversationId: 'd1' }]] })
    expect(await run('/header Q4 launch')).toEqual({
      outcome: 'done', calls: [['intent', { kind: 'channel-details', channelId: 'c1', field: 'topic', value: 'Q4 launch' }]]
    })
    expect(await run('/rename', conversation)).toEqual({ outcome: 'not_here', calls: [] })
    expect(await run('/search launch from:@lan')).toEqual({ outcome: 'done', calls: [['intent', { kind: 'search', query: 'launch from:@lan' }]] })
    // Review round 3: /msg keeps the words to send, /join keeps the channel asked for.
    expect(await run('/msg @lan hello there')).toEqual({ outcome: 'done',
      calls: [['message', { kind: 'new-message', handle: 'lan', message: 'hello there' }]] })
    // Review rounds 5 and 7: the box empties only once the workspace takes the words; refused or busy, they stay.
    expect((await run('/msg @lan hello there', channel, 'not_taken')).outcome).toBe('not_taken')
    expect((await run('/msg @lan hello there', channel, 'busy')).outcome).toBe('busy')
    expect(await run('/msg lan')).toEqual({ outcome: 'done', calls: [['intent', { kind: 'new-message', handle: 'lan' }]] })
    expect(await run('/join')).toEqual({ outcome: 'done', calls: [['intent', { kind: 'browse-channels' }]] })
    expect(await run('/join #launch-plans')).toEqual({ outcome: 'done', calls: [['intent', { kind: 'browse-channels', query: 'launch-plans' }]] })
  })

  it('turns Do not disturb on and off in the person’s status, keeping their emoji and words', async () => {
    const command = vi.fn(async () => null)
    const now = () => 1_000_000
    const withStatus = (status?: MatrixCustomStatus) => teamSpaceSlashActions(
      { identity: { userId: '@me:test' }, presence: { users: [{ userId: '@me:test', ...(status ? { status } : {}) }] } },
      command, vi.fn(), now)

    await withStatus({ emoji: '🌴', text: 'Off Friday', dnd: false, expiresAt: 5_000_000 }).setDnd(true)
    expect(command).toHaveBeenLastCalledWith({
      kind: 'setStatus', status: { emoji: '🌴', text: 'Off Friday', dnd: true, expiresAt: 1_000_000 + MATRIX_STATUS_EXPIRY_MAX_MS - 60_000 }
    })

    await withStatus({ emoji: '🌴', text: 'Off Friday', dnd: true, expiresAt: 5_000_000 }).setDnd(false)
    expect(command).toHaveBeenLastCalledWith({ kind: 'setStatus', status: { emoji: '🌴', text: 'Off Friday', dnd: false, expiresAt: 5_000_000 } })

    await withStatus({ dnd: true, expiresAt: 5_000_000 }).setDnd(false)
    expect(command).toHaveBeenLastCalledWith({ kind: 'setStatus', status: null })

    command.mockClear()
    await withStatus().setDnd(false)
    expect(command).not.toHaveBeenCalled()
  })
})
