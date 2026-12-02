import type { IPushRule, IPushRules, MatrixClient, PushRuleKind, Room } from 'matrix-js-sdk'
import { describe, expect, it } from 'vitest'

import { readRoomNotificationMode, writeRoomMute, writeRoomNotificationMode } from './room-notification-mode'

const ROOM = '!plans:test'

/** A homeserver's push rules in memory, answering the calls the writers make. */
function homeserver() {
  const rules: IPushRules = { global: { override: [], room: [], underride: [], content: [], sender: [] } } as never
  const list = (kind: PushRuleKind) => (rules.global as unknown as Record<string, IPushRule[]>)[kind]!

  const client = {
    pushRules: rules,
    getPushRules: async () => structuredClone(rules),
    addPushRule: async (_scope: string, kind: PushRuleKind, id: string, body: Partial<IPushRule>) => {
      const rows = list(kind)
      const at = rows.findIndex(rule => rule.rule_id === id)
      const rule = { rule_id: id, default: false, enabled: true, actions: [], ...body } as IPushRule

      if (at >= 0) {rows[at] = rule} else {rows.push(rule)}

      return {}
    },
    deletePushRule: async (_scope: string, kind: PushRuleKind, id: string) => {
      const rows = list(kind)
      const at = rows.findIndex(rule => rule.rule_id === id)

      if (at < 0) {throw Object.assign(new Error('missing'), { errcode: 'M_NOT_FOUND' })}
      rows.splice(at, 1)

      return {}
    },
    setPushRuleEnabled: async (_scope: string, kind: PushRuleKind, id: string, enabled: boolean) => {
      list(kind).find(rule => rule.rule_id === id)!.enabled = enabled

      return {}
    }
  } as unknown as MatrixClient

  const room = { roomId: ROOM, getJoinedMemberCount: () => 5, hasEncryptionStateEvent: () => false } as unknown as Room

  return { client, room, read: () => readRoomNotificationMode(client, room) }
}

describe("Mute is a switch over the channel's level", () => {
  it('returns to All, Mentions or Default after Mute then Unmute', async () => {
    for (const level of ['all', 'mentions', 'inherit'] as const) {
      const { client, read } = homeserver()
      await writeRoomNotificationMode(client, ROOM, level, () => true)

      await writeRoomMute(client, ROOM, true, () => true)
      expect(read()).toMatchObject({ mode: 'nothing', underlying: level })

      await writeRoomMute(client, ROOM, false, () => true)
      expect(read()?.mode).toBe(level)
      expect(read()?.underlying).toBeUndefined()
    }
  })

  it('treats an already removed mute as cleared and stops when the room is no longer active', async () => {
    const { client, read } = homeserver()
    await writeRoomMute(client, ROOM, false, () => true)
    expect(read()?.mode).toBe('inherit')
    await expect(writeRoomMute(client, ROOM, true, () => false)).rejects.toThrow('matrix_mute_unavailable')
    expect(read()?.mode).toBe('inherit')
  })
})
