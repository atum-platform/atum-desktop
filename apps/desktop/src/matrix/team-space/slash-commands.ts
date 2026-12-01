import type { MatrixCommand } from '../../../shared/matrix'
import { MATRIX_STATUS_EXPIRY_MAX_MS, type MatrixPresenceSnapshot } from '../../../shared/matrix-presence'

import type { ComposerPlace } from './composer-restore'
import { handOffTeamSpaceIntent } from './intents'

/**
 * Mattermost's built-in slash commands that have a Team Space meaning (the audit's "slash shortcuts",
 * row 45): status, mute, leave and join, the channel's header, purpose and name, search, and a direct
 * message. Each one runs an action the window already has; none adds a server path. Registered
 * commands, webhooks and app commands are platform work and are not here.
 */

export const TEAM_SPACE_SLASH_COMMANDS = [
  'away', 'dnd', 'online', 'offline', 'mute', 'leave', 'join', 'header', 'purpose', 'rename', 'search', 'msg'
] as const

export type TeamSpaceSlashName = (typeof TEAM_SPACE_SLASH_COMMANDS)[number]

export type TeamSpaceSlash =
  | { kind: 'command'; name: TeamSpaceSlashName; args: string }
  /** `//text` sends `/text` as an ordinary message (Mattermost's escape). */
  | { kind: 'text'; body: string }
  | { kind: 'unknown'; name: string }

/** What a composer's text means as a slash command, or null for an ordinary message. */
export function parseTeamSpaceSlash(text: string): TeamSpaceSlash | null {
  if (!text.startsWith('/')) {return null}

  if (text.startsWith('//')) {return { kind: 'text', body: text.slice(1) }}

  const match = /^\/(\S+)(?:\s+([\s\S]*))?$/u.exec(text.trimEnd())

  if (!match) {return null}

  const name = match[1]!.toLocaleLowerCase('en-US')

  return (TEAM_SPACE_SLASH_COMMANDS as readonly string[]).includes(name)
    ? { kind: 'command', name: name as TeamSpaceSlashName, args: (match[2] ?? '').trim() }
    : { kind: 'unknown', name: match[1]! }
}

/** The commands offered while the first word is still being typed (`/` alone offers them all). */
export function teamSpaceSlashSuggestions(text: string): TeamSpaceSlashName[] {
  const typing = /^\/([a-z]*)$/iu.exec(text)

  if (!typing) {return []}

  const prefix = typing[1]!.toLocaleLowerCase('en-US')

  // /away and /offline are read (and explained) but not offered: availability follows the Mac.
  return TEAM_SPACE_SLASH_COMMANDS.filter(name => name !== 'away' && name !== 'offline' && name.startsWith(prefix))
}

/** What the composer's room is, for commands that act on it. */
export interface TeamSpaceSlashRoom {
  roomId: string
  /** The box the command was typed in, for words that must go back to it: its account and thread. */
  accountKey: string
  threadRootId?: string
  muted: boolean
  channelId?: string
  conversationId?: string
}

/** The actions a slash command may take; the composer supplies them from paths it already has. */
export interface TeamSpaceSlashActions {
  /** Do not disturb on, or off (the person's own status). */
  setDnd(on: boolean): Promise<void>
  mute(roomId: string, muted: boolean): Promise<void>
  /** The workspace's own flows (they keep their confirmations and platform authority). */
  intent(intent:
    | { kind: 'leave-channel'; channelId: string }
    | { kind: 'conversation-hide'; conversationId: string }
    | { kind: 'browse-channels' }
    | { kind: 'channel-details'; channelId: string; field: 'topic' | 'purpose' | 'name'; value?: string }
    | { kind: 'search'; query: string }
    | { kind: 'new-message'; handle?: string }
  ): void
  /**
   * `/msg @someone words`: hands the words to the workspace. True once it has taken them (then it delivers them or
   * puts them back in `origin`); false and the words stay with the composer.
   */
  message(intent: { kind: 'new-message'; handle: string; message: string; origin: ComposerPlace & { text: string } }): Promise<boolean>
}

/**
 * Runs one command. Answers what happened: `done`; `not_here` when it needs a channel (the text then
 * stays in the box); `automatic` for /away and /offline, because Atum's availability follows the Mac
 * itself and the window may not choose another one (main owns presence, shared/matrix.ts
 * `setOwnPresence`).
 */
export async function runTeamSpaceSlash(
  command: Extract<TeamSpaceSlash, { kind: 'command' }>,
  room: TeamSpaceSlashRoom,
  actions: TeamSpaceSlashActions
): Promise<'done' | 'not_here' | 'automatic' | 'not_taken'> {
  const { args, name } = command

  switch (name) {
    case 'away':
    case 'offline':
      return 'automatic'
    case 'online':
      // Mattermost's status is one choice: online ends Do not disturb.
      await actions.setDnd(false)

      return 'done'
    case 'dnd':
      await actions.setDnd(true)

      return 'done'
    case 'mute':
      await actions.mute(room.roomId, !room.muted)

      return 'done'
    case 'leave':
      if (room.channelId) {actions.intent({ kind: 'leave-channel', channelId: room.channelId })}
      else if (room.conversationId) {actions.intent({ kind: 'conversation-hide', conversationId: room.conversationId })}
      else {return 'not_here'}

      return 'done'
    case 'join':
      actions.intent({ kind: 'browse-channels', ...(args.trim() ? { query: args.trim().replace(/^[#~]/u, '') } : {}) })

      return 'done'
    case 'header':
    case 'purpose':
    case 'rename':
      if (!room.channelId) {return 'not_here'}

      actions.intent({
        kind: 'channel-details',
        channelId: room.channelId,
        field: name === 'header' ? 'topic' : name === 'purpose' ? 'purpose' : 'name',
        ...(args ? { value: args } : {})
      })

      return 'done'
    case 'search':
      actions.intent({ kind: 'search', query: args })

      return 'done'
    case 'msg': {
      const match = /^@?([^\s@]+)\s*([\s\S]*)$/u.exec(args.trim())
      const handle = match?.[1]
      const message = match?.[2]?.trim()

      if (!handle || !message) {
        actions.intent({ kind: 'new-message', ...(handle ? { handle } : {}) })

        return 'done'
      }

      // The box empties only once the workspace has taken the words; if they then cannot be delivered they come back to
      // this very box (`origin`: account, room and thread).
      const origin = {
        accountKey: room.accountKey, roomId: room.roomId,
        ...(room.threadRootId ? { threadRootId: room.threadRootId } : {}), text: `/msg ${args.trim()}`
      }

      return await actions.message({ kind: 'new-message', handle, message, origin }) ? 'done' : 'not_taken'
    }
  }
}

/**
 * The actions bound to the window's own paths: Do not disturb is the person's status (its emoji and
 * words kept), mute is the room's existing mute, and the rest are the workspace's intents.
 */
export function teamSpaceSlashActions(
  snapshot: { identity?: { userId: string } | null; presence?: MatrixPresenceSnapshot },
  run: (command: MatrixCommand) => Promise<unknown>,
  intent: TeamSpaceSlashActions['intent'],
  now: () => number = Date.now,
  message: TeamSpaceSlashActions['message'] = handOffTeamSpaceIntent
): TeamSpaceSlashActions {
  return {
    async setDnd(on) {
      const own = snapshot.presence?.users.find(user => user.userId === snapshot.identity?.userId)?.status
      const live = own && (own.expiresAt === undefined || own.expiresAt > now()) ? own : undefined

      if (!on && !live?.dnd) {return}

      if (!on && !live?.emoji && !live?.text) {
        await run({ kind: 'setStatus', status: null })

        return
      }

      // Mattermost's /dnd stays on until turned off; Atum's longest status is 31 days.
      const expiresAt = on ? now() + MATRIX_STATUS_EXPIRY_MAX_MS - 60_000 : live?.expiresAt ?? now() + 24 * 60 * 60 * 1_000

      await run({
        kind: 'setStatus',
        status: { ...(live?.emoji ? { emoji: live.emoji } : {}), ...(live?.text ? { text: live.text } : {}), dnd: on, expiresAt }
      })
    },
    async mute(roomId, muted) {
      await run({ kind: 'mute', roomId, muted })
    },
    intent,
    message
  }
}
