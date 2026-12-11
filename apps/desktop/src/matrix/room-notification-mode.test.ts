import type { IPushRule, IPushRules, MatrixClient, PushRuleKind, Room } from 'matrix-js-sdk'
import { describe, expect, it, vi } from 'vitest'

import {
  CHAT_CHIPS_QUIET_RULE_ID,
  ensureChatChipsQuietRule,
  readRoomNotificationMode,
  writeRoomMute,
  writeRoomNotificationMode
} from './room-notification-mode'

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
      // Like Synapse: a PUT replaces conditions and actions but keeps an existing rule's enabled state.
      const rule = { rule_id: id, default: false, enabled: at >= 0 ? rows[at]!.enabled : true, actions: [], ...body } as IPushRule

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

describe("an app bot's chips signal stays silent account-wide", () => {
  const quiet = (rules: IPushRules) => rules.global.override?.find(rule => rule.rule_id === CHAT_CHIPS_QUIET_RULE_ID)

  it('installs one override that matches only the signal type and does nothing', async () => {
    const { client } = homeserver()
    expect(await ensureChatChipsQuietRule(client, () => true)).toBe('installed')
    const rule = quiet(client.pushRules!)
    expect(rule).toMatchObject({
      rule_id: 'atum.chat_chips',
      enabled: true,
      actions: [],
      conditions: [{ kind: 'event_match', key: 'type', pattern: 'io.atum.chat_chips' }]
    })
    expect(CHAT_CHIPS_QUIET_RULE_ID.startsWith('.')).toBe(false)
  })

  it('makes no request when the account already has it, from this or another client', async () => {
    const { client } = homeserver()
    await ensureChatChipsQuietRule(client, () => true)
    const add = vi.spyOn(client, 'addPushRule')
    expect(await ensureChatChipsQuietRule(client, () => true)).toBe('present')
    expect(add).not.toHaveBeenCalled()
  })

  it('re-enables a disabled copy and repairs a wrong one', async () => {
    const { client } = homeserver()
    await ensureChatChipsQuietRule(client, () => true)
    quiet(client.pushRules!)!.enabled = false
    expect(await ensureChatChipsQuietRule(client, () => true)).toBe('installed')
    expect(quiet(client.pushRules!)!.enabled).toBe(true)
    quiet(client.pushRules!)!.actions = ['notify'] as never
    quiet(client.pushRules!)!.conditions = [{ kind: 'event_match', key: 'type', pattern: 'm.room.message' }] as never
    await ensureChatChipsQuietRule(client, () => true)
    expect(quiet(client.pushRules!)!.actions).toEqual([])
    expect(quiet(client.pushRules!)!.conditions).toEqual([{ kind: 'event_match', key: 'type', pattern: 'io.atum.chat_chips' }])
  })

  it('leaves room rules alone, so a room set to All messages keeps notifying for real messages', async () => {
    const { client } = homeserver()
    await writeRoomNotificationMode(client, ROOM, 'all', () => true)
    const before = structuredClone(client.pushRules!.global.room)
    await ensureChatChipsQuietRule(client, () => true)
    expect(client.pushRules!.global.room).toEqual(before)
  })

  it('stops before writing once the session has ended', async () => {
    const { client } = homeserver()
    await expect(ensureChatChipsQuietRule(client, () => false)).rejects.toThrow('matrix_push_rule_unavailable')
    expect(quiet(client.pushRules!)).toBeUndefined()
  })
})
