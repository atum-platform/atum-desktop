import { useEffect, useState } from 'react'

import {
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger
} from '@/components/ui/dropdown-menu'
import { useI18n } from '@/i18n'
import { Bell, BellOff } from '@/lib/icons'

import type { MatrixCommand, MatrixIdentity, MatrixRoom, MatrixSnapshot } from '../../shared/matrix'
import { matrixNotificationCopy } from '../../shared/matrix-notification-copy'
import {
  type MatrixNotificationOverride,
  validMatrixNotificationOverride
} from '../../shared/matrix-notification-policy'

import { runMatrixCommand } from './text-document-actions'

const LEVELS: readonly MatrixNotificationOverride[] = ['inherit', 'all', 'mentions', 'nothing']

export function MatrixNotificationLevelMenu({
  fail,
  roomId,
  rootId,
  snapshot,
  value
}: {
  fail(cause?: unknown): void
  roomId: string
  rootId: string
  snapshot: MatrixSnapshot
  value: MatrixNotificationOverride
}) {
  const { locale } = useI18n()
  const copy = matrixNotificationCopy(locale)
  const [pending, setPending] = useState<MatrixNotificationOverride>()

  useEffect(() => setPending(undefined), [roomId, rootId, value])

  const current = pending ?? value
  const disabled = pending !== undefined || snapshot.state !== 'ready' ||
    !snapshot.identity || !snapshot.notificationPolicy?.writable

  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger disabled={disabled}>
        <Bell aria-hidden />
        {copy.notifications}
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent className="min-w-48">
        <DropdownMenuRadioGroup
          onValueChange={next => {
            if (!validMatrixNotificationOverride(next) || next === current || !snapshot.identity) {
              return
            }

            setPending(next)
            void runMatrixCommand({
              kind: 'notificationPolicy',
              identity: snapshot.identity,
              scope: 'thread',
              roomId,
              rootId,
              level: next
            }).catch(cause => {
              setPending(undefined)
              fail(cause)
            })
          }}
          value={current}
        >
          {LEVELS.map(level => (
            <DropdownMenuRadioItem key={level} value={level}>
              {copy.overrides[level]}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  )
}

export function MatrixRoomNotificationMenu({
  fail,
  room,
  snapshot
}: {
  fail(cause?: unknown): void
  room: MatrixRoom
  snapshot: MatrixSnapshot
}) {
  const { locale } = useI18n()
  const copy = matrixNotificationCopy(locale)
  const [saving, setSaving] = useState(false)
  const mode = room.notificationMode?.mode ?? 'inherit'
  const legacy = snapshot.notificationPolicy?.channelOverrides[room.id]
  const selected = mode === 'inherit' && (legacy === 'mentions' || legacy === 'nothing') ? legacy : mode
  const defaultLevel = room.notificationMode?.defaultLevel
  const disabled = saving || snapshot.state !== 'ready'

  const save = (next: MatrixNotificationOverride) => {
    if (disabled || (next === mode && legacy === undefined)) {
      return
    }

    setSaving(true)
    void runMatrixCommand({ kind: 'roomNotificationMode', roomId: room.id, mode: next })
      .catch(fail)
      .finally(() => setSaving(false))
  }

  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger disabled={disabled}>
        <Bell aria-hidden />
        {copy.notifications}
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent className="min-w-48">
        <DropdownMenuRadioGroup value={selected}>
          {LEVELS.map(level => {
            const hint = level === 'inherit'
              ? defaultLevel && copy.roomModes[defaultLevel]
              : level === 'mentions' && room.encrypted
                ? copy.encryptedMentionsHelp
                : copy.roomModeHelp[level]

            return (
              <DropdownMenuRadioItem
                aria-description={hint || undefined}
                aria-label={copy.roomModes[level]}
                key={level}
                onSelect={() => save(level)}
                value={level}
              >
                <span>
                  {copy.roomModes[level]}
                  {hint && <span className="block text-xs text-muted-foreground">{hint}</span>}
                </span>
              </DropdownMenuRadioItem>
            )
          })}
        </DropdownMenuRadioGroup>
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  )
}

/**
 * A company channel's notification level as Mattermost shows it: Default, All, Mentions or Nothing,
 * with Mute as a separate switch. All and Mentions are the room's Matrix push rule (they reach every
 * device, phone included); Nothing keeps the push rule at its default and silences desktop alerts
 * only, so unread and mention badges still count (Mattermost's desktop "Nothing"). Mute is Matrix's
 * own mute and wins over the level.
 */
export type CompanyChannelNotificationLevel = MatrixNotificationOverride | 'muted'

export function companyChannelNotificationLevel(
  room: Pick<MatrixRoom, 'id' | 'notificationMode'>,
  policy: Pick<NonNullable<MatrixSnapshot['notificationPolicy']>, 'channelOverrides'> | undefined
): CompanyChannelNotificationLevel {
  return room.notificationMode?.mode === 'nothing' ? 'muted' : companyChannelChosenLevel(room, policy)
}

/** The level the person chose, also while Mute is on over it: what Unmute returns to. */
export function companyChannelChosenLevel(
  room: Pick<MatrixRoom, 'id' | 'notificationMode'>,
  policy: Pick<NonNullable<MatrixSnapshot['notificationPolicy']>, 'channelOverrides'> | undefined
): MatrixNotificationOverride {
  const mode = room.notificationMode?.mode ?? 'inherit'
  const level = mode === 'nothing' ? room.notificationMode?.underlying ?? 'inherit' : mode

  return level === 'inherit' && policy?.channelOverrides[room.id] === 'nothing' ? 'nothing' : level
}

/** The commands that move a channel to `level`, in order: the push rule first (which also clears a
 * desktop-only level), then Nothing's desktop-only level. */
export function companyChannelNotificationCommands(
  roomId: string,
  level: MatrixNotificationOverride,
  identity: MatrixIdentity
): MatrixCommand[] {
  if (level === 'nothing') {
    return [
      { kind: 'roomNotificationMode', roomId, mode: 'inherit' },
      { kind: 'notificationPolicy', identity, scope: 'channel', roomId, level: 'nothing' }
    ]
  }

  return [{ kind: 'roomNotificationMode', roomId, mode: level }]
}

const CHANNEL_LEVELS: readonly MatrixNotificationOverride[] = ['inherit', 'all', 'mentions', 'nothing']

export function MatrixCompanyChannelNotificationMenu({
  fail,
  room,
  snapshot
}: {
  fail(cause?: unknown): void
  room: MatrixRoom
  snapshot: MatrixSnapshot
}) {
  const { locale } = useI18n()
  const copy = matrixNotificationCopy(locale)
  const [saving, setSaving] = useState(false)
  const level = companyChannelNotificationLevel(room, snapshot.notificationPolicy)
  const muted = level === 'muted'
  const chosen = companyChannelChosenLevel(room, snapshot.notificationPolicy)
  const disabled = saving || snapshot.state !== 'ready' || !snapshot.identity
  const defaultLevel = room.notificationMode?.defaultLevel

  const run = (commands: readonly MatrixCommand[]) => {
    if (disabled) {
      return
    }

    setSaving(true)
    void commands.reduce<Promise<unknown>>((previous, command) => previous.then(() => runMatrixCommand(command)), Promise.resolve())
      .catch(fail)
      .finally(() => setSaving(false))
  }

  return (
    <>
      <DropdownMenuSub>
        <DropdownMenuSubTrigger data-matrix-channel-notifications disabled={disabled || muted}>
          <Bell aria-hidden />
          {copy.notifications}
        </DropdownMenuSubTrigger>
        <DropdownMenuSubContent className="min-w-56">
          <DropdownMenuRadioGroup value={chosen}>
            {CHANNEL_LEVELS.map(next => {
              const hint = next === 'inherit'
                ? defaultLevel && copy.channelLevels[defaultLevel]
                : copy.channelLevelHelp[next]

              return (
                <DropdownMenuRadioItem
                  aria-description={hint || undefined}
                  aria-label={copy.channelLevels[next]}
                  data-matrix-channel-notification-level={next}
                  key={next}
                  onSelect={() => next !== chosen && snapshot.identity &&
                    run(companyChannelNotificationCommands(room.id, next, snapshot.identity))}
                  value={next}
                >
                  <span>
                    {copy.channelLevels[next]}
                    {hint && <span className="block text-xs text-muted-foreground">{hint}</span>}
                  </span>
                </DropdownMenuRadioItem>
              )
            })}
          </DropdownMenuRadioGroup>
        </DropdownMenuSubContent>
      </DropdownMenuSub>
      <DropdownMenuItem
        aria-description={muted ? copy.mutedHelp : undefined}
        data-matrix-channel-mute={muted ? 'muted' : 'unmuted'}
        disabled={disabled}
        onSelect={() => run([{ kind: 'mute', roomId: room.id, muted: !muted }])}
      >
        {muted ? <Bell aria-hidden /> : <BellOff aria-hidden />}
        {muted ? copy.unmuteChannel : copy.muteChannel}
      </DropdownMenuItem>
    </>
  )
}
