import {
  ConditionKind,
  type IPushRule,
  type IPushRules,
  type MatrixClient,
  PushRuleActionName,
  PushRuleKind,
  type Room,
  RuleId
} from 'matrix-js-sdk'

import { APP_BOT_CHAT_CHIPS_SIGNAL } from '../../shared/matrix'
import type { MatrixNotificationOverride, MatrixRoomNotificationMode } from '../../shared/matrix-notification-policy'

const GLOBAL = 'global'

function notifies(rule: IPushRule) {
  return rule.actions.includes(PushRuleActionName.Notify)
}

function roomRules(rules: IPushRules | undefined, roomId: string) {
  const room = rules?.global.room?.find(rule => rule.rule_id === roomId && !rule.default)

  const off = rules?.global.override?.filter(rule => {
    const condition = rule.conditions?.[0]

    return !rule.default && !notifies(rule) && rule.conditions?.length === 1 &&
      condition?.kind === ConditionKind.EventMatch && condition.key === 'room_id' && condition.pattern === roomId
  }) ?? []

  return { room, off }
}

export function readRoomNotificationMode(client: MatrixClient, room: Room): MatrixRoomNotificationMode | undefined {
  if (!client.pushRules) {
    return undefined
  }

  const rules = roomRules(client.pushRules, room.roomId)
  const oneToOne = room.getJoinedMemberCount() === 2

  const defaultId = room.hasEncryptionStateEvent()
    ? (oneToOne ? RuleId.EncryptedDM : RuleId.EncryptedMessage)
    : (oneToOne ? RuleId.DM : RuleId.Message)

  const defaultRule = client.pushRules.global.underride?.find(rule => rule.rule_id === defaultId)

  const level = rules.room?.enabled ? (notifies(rules.room) ? 'all' : 'mentions') : 'inherit'
  const muted = rules.off.some(rule => rule.enabled)

  return {
    mode: muted ? 'nothing' : level,
    defaultLevel: defaultRule?.enabled && notifies(defaultRule) ? 'all' : 'mentions',
    ...(muted ? { underlying: level } : {})
  }
}

/**
 * Mattermost's Mute as a switch over the level: muting adds Matrix's mute (an override with no
 * actions, matched ahead of the room rule) and leaves the room's own rule in place; unmuting removes
 * only that override, so the level picked before (All, Mentions, Default) comes back as it was.
 * A rule already gone counts as cleared.
 */
export async function writeRoomMute(client: MatrixClient, roomId: string, muted: boolean, active: () => boolean) {
  const rules = roomRules(await client.getPushRules(), roomId)

  const requireActive = () => {
    if (!active()) {
      throw new Error('matrix_mute_unavailable')
    }
  }

  requireActive()

  if (muted) {
    await client.addPushRule(GLOBAL, PushRuleKind.Override, roomId, {
      conditions: [{ kind: ConditionKind.EventMatch, key: 'room_id', pattern: roomId }],
      actions: []
    })

    if (rules.off.some(rule => rule.rule_id === roomId && !rule.enabled)) {
      requireActive()
      await client.setPushRuleEnabled(GLOBAL, PushRuleKind.Override, roomId, true)
    }

    return
  }

  for (const rule of rules.off) {
    requireActive()
    await client.deletePushRule(GLOBAL, PushRuleKind.Override, rule.rule_id).catch(error => {
      if (error?.errcode !== 'M_NOT_FOUND') {
        throw error
      }
    })
  }
}

/** Put the requested mode before removing the competing rule. A failed request
 * can be retried against the rules the homeserver actually retained. */
export async function writeRoomNotificationMode(
  client: MatrixClient,
  roomId: string,
  mode: MatrixNotificationOverride,
  active: () => boolean
) {
  const rules = roomRules(await client.getPushRules(), roomId)

  function requireActive() {
    if (!active()) {
      throw new Error('matrix_mute_unavailable')
    }
  }

  async function remove(kind: PushRuleKind, id: string) {
    requireActive()
    await client.deletePushRule(GLOBAL, kind, id).catch(error => {
      if (error?.errcode !== 'M_NOT_FOUND') {
        throw error
      }
    })
  }

  requireActive()

  if (mode === 'nothing') {
    await client.addPushRule(GLOBAL, PushRuleKind.Override, roomId, {
      conditions: [{ kind: ConditionKind.EventMatch, key: 'room_id', pattern: roomId }],
      actions: []
    })

    if (rules.off.some(rule => rule.rule_id === roomId && !rule.enabled)) {
      requireActive()
      await client.setPushRuleEnabled(GLOBAL, PushRuleKind.Override, roomId, true)
    }
  } else if (mode !== 'inherit') {
    await client.addPushRule(GLOBAL, PushRuleKind.RoomSpecific, roomId, {
      actions: mode === 'all' ? [PushRuleActionName.Notify] : []
    })

    if (rules.room && !rules.room.enabled) {
      requireActive()
      await client.setPushRuleEnabled(GLOBAL, PushRuleKind.RoomSpecific, roomId, true)
    }
  }

  if (rules.room && (mode === 'inherit' || mode === 'nothing')) {
    await remove(PushRuleKind.RoomSpecific, rules.room.rule_id)
  }

  for (const rule of rules.off) {
    if (mode !== 'nothing' || rule.rule_id !== roomId) {
      await remove(PushRuleKind.Override, rule.rule_id)
    }
  }

  requireActive()
}

/** The account-wide rule that keeps an app bot's chip signal (`io.atum.chat_chips`, a body-less timeline event)
 * silent everywhere. Override rules run before room rules, so it holds even in a room set to All messages.
 * Rule ids starting with `.` are reserved for server defaults, so the id has no leading dot. */
export const CHAT_CHIPS_QUIET_RULE_ID = 'atum.chat_chips'
export const CHAT_CHIPS_SIGNAL_TYPE = APP_BOT_CHAT_CHIPS_SIGNAL

function quietRuleCurrent(rule: IPushRule | undefined) {
  const condition = rule?.conditions?.[0]

  return Boolean(
    rule && rule.enabled && rule.actions.length === 0 && rule.conditions?.length === 1 &&
    condition?.kind === ConditionKind.EventMatch && condition.key === 'type' && condition.pattern === CHAT_CHIPS_SIGNAL_TYPE
  )
}

/**
 * Once per account, idempotent: install the override that silences the chip signal. Reads the synced rules
 * first, so an account that already has it (from this or another client) makes no request. Failures are
 * left to the next sign-in; they only mean an All-messages room may badge a signal.
 */
export async function ensureChatChipsQuietRule(client: MatrixClient, active: () => boolean): Promise<'present' | 'installed'> {
  const existing = client.pushRules?.global.override?.find(rule => rule.rule_id === CHAT_CHIPS_QUIET_RULE_ID)

  if (quietRuleCurrent(existing)) {
    return 'present'
  }

  if (!active()) {
    throw new Error('matrix_push_rule_unavailable')
  }

  await client.addPushRule(GLOBAL, PushRuleKind.Override, CHAT_CHIPS_QUIET_RULE_ID, {
    conditions: [{ kind: ConditionKind.EventMatch, key: 'type', pattern: CHAT_CHIPS_SIGNAL_TYPE }],
    actions: []
  })

  if (existing && !existing.enabled) {
    if (!active()) {
      throw new Error('matrix_push_rule_unavailable')
    }
    await client.setPushRuleEnabled(GLOBAL, PushRuleKind.Override, CHAT_CHIPS_QUIET_RULE_ID, true)
  }

  return 'installed'
}
