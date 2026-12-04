import { useStore } from '@nanostores/react'

import { AtumAssistantAvatar } from '@/app/atum/assistant-avatar'
import { useI18n } from '@/i18n'

import type { MatrixCachedRosterRow, MatrixSnapshot } from '../../shared/matrix'

import { useChatCopy } from './chat-copy'
import { $matrixMemberAvatars } from './member-avatars'
import { RosterBadge } from './roster-badge'
import { useRosterCopy } from './roster-copy'
import { matrixRosterPreview } from './roster-preview'

export function MatrixCachedRoster({ snapshot }: { snapshot: MatrixSnapshot }) {
  const copy = useRosterCopy()
  const chat = useChatCopy()
  const { t } = useI18n()
  const avatars = useStore($matrixMemberAvatars)
  const avatarByMxc = new Map(Object.values(avatars).map(value => [value.mxc, value.avatarUrl]))
  const rows = snapshot.cachedRoster

  if (
    !rows?.length ||
    !snapshot.identity ||
    snapshot.state === 'ready' ||
    snapshot.state === 'signed_out' ||
    snapshot.state === 'signing_in'
  ) {
    return null
  }

  const label = snapshot.state === 'connecting' ? copy.cachedSyncing : copy.cachedUnavailable
  const requests = rows.filter(row => row.category === 'request')

  const rowView = (row: MatrixCachedRosterRow) => {
    const name = row.name || t.atum.roster.untitledChat

    const preview = matrixRosterPreview(
      { preview: row.preview, assistant: row.category === 'assistant' },
      copy,
      chat.messageDeleted
    )

    return (
      <li className="flex min-h-12 items-center gap-2.5 px-2" key={row.roomId}>
        <AtumAssistantAvatar
          avatarUrl={row.avatarMxc ? avatarByMxc.get(row.avatarMxc) : undefined}
          className="size-8 shrink-0"
          id={row.roomId}
          name={name}
        />
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm">{name}</div>
          {preview && <div className="truncate text-xs text-(--atum-ink-muted)">{preview}</div>}
        </div>
        {row.unreadCount > 0 && <RosterBadge badge={{ kind: 'count', count: row.unreadCount }} />}
      </li>
    )
  }

  return (
    <section aria-label={label} className="min-w-0" data-matrix-cached-roster>
      <p className="px-2 py-1 text-xs text-(--atum-ink-muted)" role="status">
        {label}
      </p>
      <ul>{rows.filter(row => row.category !== 'request').map(rowView)}</ul>
      {requests.length > 0 && (
        <details>
          <summary className="cursor-pointer px-2 py-1 text-xs text-(--atum-ink-muted)">
            {copy.requests(requests.length)}
          </summary>
          <ul>{requests.map(rowView)}</ul>
        </details>
      )}
    </section>
  )
}
