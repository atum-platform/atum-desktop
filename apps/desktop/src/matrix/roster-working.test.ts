import { describe, expect, it } from 'vitest'

import type { MatrixRoom, MatrixSnapshot } from '../../shared/matrix'

import { matrixAgentWorkingRow, matrixWorkingRooms, matrixWorkingStep, roomTypingUsers } from './roster-working'

const activity = (roomId: string, state: 'running' | 'complete' | 'stopped') => ({
  roomId,
  invocationId: `${roomId}:turn`,
  state,
  text: '',
  tools: []
})

const snapshot = (extra: Partial<MatrixSnapshot>): MatrixSnapshot => ({
  state: 'ready',
  identity: { userId: '@owner:test', deviceId: 'OWNER' },
  rooms: [],
  roomId: null,
  messages: [],
  error: null,
  ...extra
})

describe('roster working state', () => {
  it('collects the rooms where a turn is running, from every agent', () => {
    const rooms = matrixWorkingRooms(
      snapshot({
        hermesActivity: activity('!atum:test', 'running'),
        agentTurns: [
          { roomId: '!moon:test', activity: activity('!moon:test', 'running') },
          { roomId: '!done:test', activity: activity('!done:test', 'complete') },
          { roomId: '!asking:test', prompts: [] }
        ]
      })
    )

    expect([...rooms].sort()).toEqual(['!atum:test', '!moon:test'])
    expect(matrixWorkingRooms(snapshot({ hermesActivity: activity('!atum:test', 'stopped') })).size).toBe(0)
  })

  it('marks the history in sight, else the agent row, and never both', () => {
    const working = new Set(['!b:test'])
    const rooms = [{ id: '!a:test' }, { id: '!b:test' }]

    expect(matrixAgentWorkingRow({ hermes: 'ready' }, rooms, rooms, working)).toBe('history')
    // The history is furled away: the agent's own row says it.
    expect(matrixAgentWorkingRow({ hermes: 'ready' }, rooms, [], working)).toBe('agent')
    // Started, before its first activity: only the agent knows it is busy.
    expect(matrixAgentWorkingRow({ hermes: 'running' }, rooms, rooms, new Set())).toBe('agent')
    expect(matrixAgentWorkingRow({ hermes: 'ready' }, rooms, rooms, new Set())).toBeNull()
  })

  it('projects the current step only while that room is running', () => {
    const state = snapshot({
      hermesActivity: { ...activity('!atum:test', 'running'), text: 'Checking guesthouses…' },
      agentTurns: [
        {
          roomId: '!moon:test',
          activity: { ...activity('!moon:test', 'running'), text: 'Reading the brief…' }
        }
      ]
    })

    expect(matrixWorkingStep(state, '!atum:test')).toBe('Checking guesthouses…')
    expect(matrixWorkingStep(state, '!moon:test')).toBe('Reading the brief…')
    expect(matrixWorkingStep(state, '!other:test')).toBeUndefined()
  })

  it('reads per-room typing when Lane 1 populates room.typing and falls back to snapshot.typing for the open room', () => {
    const baseRoom = (id: string, typing?: string[]): MatrixRoom => ({
      id,
      name: id,
      membership: 'join',
      encrypted: true,
      ...(typing ? { typing } : {})
    } as MatrixRoom)

    const openState = snapshot({
      roomId: '!open:test',
      typing: ['@linh:test', '@owner:test']
    })

    // Non-open room with Lane 1 room.typing projection lights up independently of snapshot.roomId.
    expect(roomTypingUsers(baseRoom('!other:test', ['@minh:test', '@owner:test']), openState)).toEqual(['@minh:test'])
    // Open room without room.typing falls back to snapshot.typing (excluding self).
    expect(roomTypingUsers(baseRoom('!open:test'), openState)).toEqual(['@linh:test'])
    // Non-open room without room.typing never borrows snapshot.typing from another room.
    expect(roomTypingUsers(baseRoom('!idle:test'), openState)).toEqual([])
    // Explicit room.typing takes precedence over snapshot.typing when present.
    expect(roomTypingUsers(baseRoom('!open:test', ['@bot:test']), openState)).toEqual(['@bot:test'])
    expect(roomTypingUsers(baseRoom('!open:test', []), openState)).toEqual([])
    expect(roomTypingUsers(undefined, openState)).toEqual([])
    // Left and invited rooms never expose typing even if stale room/snapshot typing is still populated.
    expect(
      roomTypingUsers(
        { ...baseRoom('!open:test', ['@linh:test']), membership: 'leave' } as MatrixRoom,
        openState
      )
    ).toEqual([])
    expect(
      roomTypingUsers(
        { ...baseRoom('!open:test', ['@linh:test']), membership: 'invite' } as MatrixRoom,
        openState
      )
    ).toEqual([])
  })
})
