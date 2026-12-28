import { SegmentedControl } from '@/components/ui/segmented-control'
import type { Locale } from '@/i18n'

import { appLocalizedCopy } from '../../shared/app-catalog'
import type { MatrixRoom, MatrixSnapshot } from '../../shared/matrix'
import { appChatCopy } from '../../shared/matrix-app-chat-copy'
import { DAILY_TURNS_DEFAULT, effectiveMode, roomBudget } from '../../shared/room-participation'

import { groupAssistantMode, groupAssistantRecipients } from './group-assistants'
import { groupRoomCopy } from './group-room-copy'
import { useGroupRoomPolicy } from './group-room-policy'

export interface MatrixComposerGroupRecipientsProps {
  appReady: boolean
  chooseRecipient(value: string): void
  disabled: boolean
  locale: Locale
  recipient: string
  room: MatrixRoom
  selectableAppRecipients: ReadonlyArray<{ appId: string; userId: string }>
  snapshot: MatrixSnapshot
}

/**
 * Legacy group-room app recipient selector + group assistant participation budget note.
 * Lazy-loaded only when a non-direct room has selectable legacy app recipients so eager startup
 * does not pull `group-room-policy.ts`, `group-room-copy.ts`, or `shared/room-participation`.
 */
export function MatrixComposerGroupRecipients({
  appReady,
  chooseRecipient,
  disabled,
  locale,
  recipient,
  room,
  selectableAppRecipients,
  snapshot
}: MatrixComposerGroupRecipientsProps) {
  const appCopy = appChatCopy(locale)
  const agentRecipients = groupAssistantRecipients(room, snapshot)
  const groupPolicy = useGroupRoomPolicy(room, snapshot)
  const roomGroupCopy = groupRoomCopy(locale)

  const everyone =
    groupAssistantMode(room, snapshot) === 'meeting' &&
    Boolean(groupPolicy.value) &&
    agentRecipients.some(
      agent => effectiveMode({ roomMode: 'meeting', stored: groupPolicy.value!.policy.agents[agent.userId]?.mode }) === 'joins'
    )

  const groupBudget =
    groupPolicy.value &&
    roomBudget({
      now: Date.now(),
      dailyTurns: groupPolicy.value.policy.dailyTurns ?? DAILY_TURNS_DEFAULT,
      usage: groupPolicy.value.usage
    })

  return (
    <div aria-label={appCopy.recipient} className="mb-2 px-2" data-matrix-recipients role="group">
      <SegmentedControl
        disabled={disabled}
        onChange={chooseRecipient}
        options={[
          { id: '', label: everyone ? roomGroupCopy.everyone : appCopy.conversation },
          ...selectableAppRecipients.map(a => ({
            id: a.appId,
            label: appLocalizedCopy(snapshot.apps?.apps.find(v => v.app_id === a.appId)?.name ?? null, locale, a.userId)
          }))
        ]}
        value={recipient}
      />
      {!recipient && everyone && (
        <p className="mt-1 text-xs text-(--atum-ink-muted)" data-matrix-everyone-note>
          {roomGroupCopy.everyoneNote}
        </p>
      )}
      {groupBudget && (
        <p className="mt-1 text-xs text-(--atum-ink-muted)" data-matrix-group-usage role="status">
          {roomGroupCopy.today(groupBudget.turns, groupBudget.cap)}
          {!groupBudget.allowed ? ` · ${roomGroupCopy.paused}` : ` · ${everyone ? roomGroupCopy.following : roomGroupCopy.called}`}
        </p>
      )}
      {recipient && (
        <p className="mt-1 text-xs text-(--atum-ink-muted)" data-matrix-recipient-note role="status">
          {appReady ? appCopy.contextOff : appCopy.unavailable}
        </p>
      )}
    </div>
  )
}
