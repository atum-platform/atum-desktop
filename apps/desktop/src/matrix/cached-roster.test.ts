import { describe, expect, it } from 'vitest'

import { sanitizeMatrixCachedRosterRows } from '../../electron/matrix/roster-snapshot-cache'
import type { MatrixAgentView, MatrixRoom } from '../../shared/matrix'
import { isAssistantRoom, MATRIX_ASSISTANT_ROOM_TYPE } from '../../shared/matrix-assistant-room'
import { parseMatrixCachedRoster } from '../../shared/matrix-roster-cache'

import { matrixCachedRosterProjection, matrixCachedRosterRows } from './cached-roster'
import type { MatrixRosterProjection } from './roster-model'

const OWNER = '@owner:test'
const RAYMOND: MatrixAgentView = {
  principal: 'raymond-principal',
  userId: '@raymond:test',
  name: 'Raymond',
  isDefault: true,
  ready: true,
  hermes: 'ready',
  atumModel: true
}
const ALFRED: MatrixAgentView = {
  principal: 'alfred-principal',
  userId: '@alfred:test',
  name: 'Alfred',
  isDefault: false,
  ready: true,
  hermes: 'ready',
  atumModel: true
}

const agentRoom = (id: string, agent: MatrixAgentView, overrides: Partial<MatrixRoom> = {}): MatrixRoom => ({
  id,
  name: agent.name ?? 'Agent',
  membership: 'join',
  encrypted: false,
  plainAgent: true,
  roomType: MATRIX_ASSISTANT_ROOM_TYPE,
  assistant: true,
  agentPrincipal: agent.principal,
  participants: [
    { userId: OWNER, membership: 'join' },
    { userId: agent.userId, membership: 'join' }
  ],
  ...overrides
})

describe('cached roster agent groups', () => {
  it('persists and restores plain and encrypted agent group rooms and previews without duplicating them in chats', () => {
    const raymondChat = agentRoom('!raymond:test', RAYMOND, {
      unreadNotifications: 2,
      preview: { kind: 'text', own: false, text: 'Morning brief ready', sender: 'Raymond', at: 2_000 }
    })
    const alfredChat = agentRoom('!alfred:test', ALFRED, {
      encrypted: true,
      plainAgent: false,
      preview: { kind: 'text', own: false, text: 'Secret E2EE answer', sender: 'Alfred', at: 1_500 }
    })
    const humanChat: MatrixRoom = {
      id: '!human:test',
      name: 'Alice',
      membership: 'join',
      encrypted: false,
      direct: true,
      participants: [
        { userId: OWNER, membership: 'join' },
        { userId: '@alice:test', membership: 'join' }
      ],
      preview: { kind: 'text', own: false, text: 'See you soon', sender: 'Alice', at: 1_000 }
    }

    const live: MatrixRosterProjection = {
      groups: [
        { agent: RAYMOND, rooms: [raymondChat] },
        { agent: ALFRED, rooms: [alfredChat] }
      ],
      rest: [humanChat],
      requests: []
    }

    const rows = matrixCachedRosterRows(
      live,
      [{ kind: 'room', room: humanChat }],
      room => room.name,
      OWNER
    )

    // Saved rows must pass the IPC parser and main-process sanitizer cleanly.
    const parsed = parseMatrixCachedRoster(rows)
    expect(parsed).toBeDefined()
    const sanitized = sanitizeMatrixCachedRosterRows([raymondChat, alfredChat, humanChat], parsed!)
    expect(sanitized.map(row => row.roomId)).toEqual(['!raymond:test', '!alfred:test', '!human:test'])
    expect(sanitized.find(row => row.roomId === '!raymond:test')?.preview).toEqual({
      kind: 'text',
      own: false,
      text: 'Morning brief ready',
      sender: 'Raymond',
      at: 2_000
    })
    // Encrypted agent room never writes plaintext preview words to disk.
    expect(sanitized.find(row => row.roomId === '!alfred:test')?.preview).toEqual({
      kind: 'text',
      own: false,
      at: 1_500
    })

    // Cold-start projection has agents from enrollment, but no synced rooms yet.
    const coldLive: MatrixRosterProjection = {
      groups: [
        { agent: RAYMOND, rooms: [] },
        { agent: ALFRED, rooms: [] }
      ],
      rest: [],
      requests: []
    }

    const restored = matrixCachedRosterProjection(coldLive, sanitized, OWNER)

    expect(restored.groups[0]!.rooms).toHaveLength(1)
    expect(restored.groups[0]!.rooms[0]).toMatchObject({
      id: '!raymond:test',
      roomType: MATRIX_ASSISTANT_ROOM_TYPE,
      assistant: true,
      agentPrincipal: RAYMOND.principal,
      plainAgent: true,
      unreadNotifications: 2,
      preview: { kind: 'text', own: false, text: 'Morning brief ready', sender: 'Raymond', at: 2_000 }
    })
    expect(isAssistantRoom(restored.groups[0]!.rooms[0]!, OWNER, RAYMOND.userId)).toBe(true)

    expect(restored.groups[1]!.rooms).toHaveLength(1)
    expect(restored.groups[1]!.rooms[0]).toMatchObject({
      id: '!alfred:test',
      roomType: MATRIX_ASSISTANT_ROOM_TYPE,
      assistant: true,
      agentPrincipal: ALFRED.principal,
      encrypted: true,
      plainAgent: false,
      preview: { kind: 'unreadable', own: false, at: 1_500 }
    })
    expect(isAssistantRoom(restored.groups[1]!.rooms[0]!, OWNER, ALFRED.userId)).toBe(true)

    // Agent rooms are restored into groups and never duplicated into ordinary chats.
    expect(restored.rest.map(room => room.id)).toEqual(['!human:test'])
  })
})
