import { useStore } from '@nanostores/react'

import { AtumAssistantAvatar } from '@/app/atum/assistant-avatar'
import { useI18n } from '@/i18n'
import { Lock } from '@/lib/icons-core'

import type { MatrixRoom } from '../../shared/matrix'
import type { MatrixRosterMessageHit, MatrixRosterSearchScope } from '../../shared/matrix-roster-search'

import { $matrixAppFaceUsers, matrixRoomAvatarFace } from './avatar-face'
import { foldSearchChar, foldSearchQuery } from './chat-search-matches'
import type { MatrixRosterGlobalEvent } from './roster-global-search'
import { rosterSearchCopy } from './roster-message-results-copy'
import { matrixLocalpart } from './roster-model'

export function useRosterSearchCopy() {
  return rosterSearchCopy(useI18n().locale)
}

export type MatrixRosterHit = MatrixRosterMessageHit | MatrixRosterGlobalEvent

function snippetMatch(snippet: string, query: string) {
  const needle = foldSearchQuery(query)
  let folded = ''
  const offsets: Array<{ start: number; end: number }> = []
  let offset = 0

  for (const character of snippet) {
    const end = offset + character.length

    for (const unit of foldSearchChar(character)) {
      if (unit === ' ' && (!folded || folded.endsWith(' '))) {continue}

      folded += unit

      for (let index = 0; index < unit.length; index++) {offsets.push({ start: offset, end })}
    }

    offset = end
  }

  const index = needle ? folded.indexOf(needle) : -1

  return index < 0 ? undefined : { start: offsets[index]!.start, end: offsets[index + needle.length - 1]!.end }
}

export function MatrixRosterMessageResults({
  companyNames, hits, onOpen, query, rooms, scope
}: {
  companyNames: ReadonlyMap<string, string>
  hits: readonly MatrixRosterHit[]
  onOpen(hit: MatrixRosterHit): void
  query: string
  rooms: ReadonlyMap<string, MatrixRoom>
  scope: MatrixRosterSearchScope
}) {
  const { locale } = useI18n()
  const appUsers = useStore($matrixAppFaceUsers)
  const byRoom = new Map<string, MatrixRosterHit[]>()

  for (const hit of [...hits].sort((left, right) => right.at - left.at)) {
    const group = byRoom.get(hit.roomId)

    if (group) {group.push(hit)} else {byRoom.set(hit.roomId, [hit])}
  }

  return [...byRoom].map(([roomId, results]) => {
    const room = rooms.get(roomId)

    if (!room) {return null}

    const companyId = room.companyChannel?.companyId ?? room.companyConversation?.companyId
    const companyName = companyId ? companyNames.get(companyId) ?? rosterSearchCopy(locale).company : undefined
    const name = room.title || room.name

    return (
      <section aria-label={name} className="pb-2" key={roomId}>
        <h3 className="flex items-center gap-2 px-2 pt-2 pb-0.5 text-sm font-medium text-(--atum-ink)">
          <AtumAssistantAvatar
            className="size-5 shrink-0 rounded-full text-[9px]"
            face={matrixRoomAvatarFace(room, appUsers)}
            id={roomId}
            name={name}
          />
          <span className="min-w-0 truncate">{name}</span>
          {companyName && <span className="min-w-0 truncate text-xs font-normal text-(--atum-ink-muted)">{companyName}</span>}
        </h3>
        {results.map(hit => {
          const snippet = hit.snippet.trim()
          const match = snippetMatch(snippet, query)
          const leading = match ? [...snippet.slice(0, match.start)] : []
          const beforeMatch = leading.length > 12 ? `…${leading.slice(-12).join('')}` : leading.join('')
          const time = new Intl.DateTimeFormat(locale, { dateStyle: 'short', timeStyle: 'short' }).format(hit.at)
          const sender = ('senderName' in hit ? hit.senderName : undefined) || matrixLocalpart(hit.sender)

          return (
            <button className="atum-row flex min-h-11 w-full flex-col justify-center px-2 py-1 text-left"
              key={hit.eventId} onClick={() => onOpen(hit)} type="button">
              <span className="w-full truncate text-sm text-(--atum-ink)">
                {match ? <>
                  {beforeMatch}
                  <mark className="rounded-sm bg-(--atum-fill-soft) font-semibold text-(--atum-ink)">{snippet.slice(match.start, match.end)}</mark>
                  {snippet.slice(match.end)}
                </> : snippet}
              </span>
              <span className="flex w-full items-center gap-1.5 text-xs text-(--atum-ink-muted)">
                <span className="truncate">{sender}</span>
                <span aria-hidden>·</span>
                <span className="shrink-0">{time}</span>
                {scope === 'device' && <Lock aria-label={rosterSearchCopy(locale).device} className="size-3 shrink-0" />}
              </span>
            </button>
          )
        })}
      </section>
    )
  })
}
