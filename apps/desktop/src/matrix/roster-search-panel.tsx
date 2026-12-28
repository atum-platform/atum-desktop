import { useStore } from '@nanostores/react'
import { useEffect } from 'react'

import { AtumAssistantAvatar } from '@/app/atum/assistant-avatar'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { useI18n } from '@/i18n'
import { Files } from '@/lib/icons'

import type { MatrixSnapshot } from '../../shared/matrix'
import { isTeamSpaceRoom } from '../../shared/matrix-company-channel-room'
import type { MatrixRosterSearchScope } from '../../shared/matrix-roster-search'

import { $matrixAppFaceUsers, matrixAvatarFace } from './avatar-face'
import { revealMatrixHistoryMessage } from './history-reveal'
import { directRoomWith } from './people'
import { PersonHandleLine } from './person-handle-line'
import { useMatrixHandles } from './person-handles'
import { type MatrixRosterHit, MatrixRosterMessageResults, useRosterSearchCopy } from './roster-message-results'
import { teamSpaceAccountKey } from './team-space/keys'
import { runMatrixCommand } from './text-document-actions'
import { useRosterSearch } from './use-roster-search'

export function MatrixHistoryFocusedLatestButton({ onJump }: { onJump(): void }) {
  const rosterSearchCopy = useRosterSearchCopy()

  return (
    <Button className="absolute top-2 right-4 z-10" onClick={onJump} size="sm" variant="outline">
      {rosterSearchCopy.latest}
    </Button>
  )
}

export function MatrixRosterGlobalSearchPanel({
  clearQuery,
  fail,
  leaveRoster,
  onSearchThread,
  onSummaryChange,
  query,
  resetSignal,
  searchScope,
  snapshot
}: {
  clearQuery(): void
  fail: (cause?: unknown) => void
  leaveRoster(): void
  onSearchThread(roomId: string, threadRootId: string): void
  onSummaryChange(summary: { count: number; coverage: string; searching: boolean }): void
  query: string
  resetSignal: number
  searchScope: MatrixRosterSearchScope
  snapshot: MatrixSnapshot
}) {
  const { t } = useI18n()
  const appFaceUsers = useStore($matrixAppFaceUsers)
  const knownHandles = useMatrixHandles(snapshot.identity?.userId)

  const {
    activeSearch,
    companyNames,
    coverage,
    files,
    globalPeople,
    globalSearching,
    hits,
    matchingChats,
    resetSearch,
    searchableRooms,
    visibleHit
  } = useRosterSearch(snapshot, query, searchScope)

  useEffect(() => {
    if (resetSignal > 0) {
      resetSearch(searchScope)
    }
  }, [resetSearch, resetSignal, searchScope])

  const resultCount = hits.length + files.length + globalPeople.length + matchingChats.length
  const coverageText = activeSearch && !globalSearching ? coverage.filter(Boolean).join(' · ') : ''

  useEffect(() => {
    onSummaryChange({ count: resultCount, coverage: coverageText, searching: globalSearching })
  }, [coverageText, globalSearching, onSummaryChange, resultCount])

  useEffect(() => () => {
    onSummaryChange({ count: 0, coverage: '', searching: false })
  }, [onSummaryChange])

  const openGlobalPerson = async (userId: string) => {
    const existing = directRoomWith(snapshot, userId)
    const roomId = existing?.id ?? await runMatrixCommand({ kind: 'create', name: '', invite: [userId], direct: true })

    if (typeof roomId !== 'string' || !roomId) {
      throw new Error('matrix_direct_room_missing')
    }

    await runMatrixCommand({ kind: 'select', roomId })
    leaveRoster()
  }

  const openGlobalEvent = async (result: MatrixRosterHit) => {
    const room = searchableRooms.get(result.roomId)

    if (!room || !visibleHit(result) || !snapshot.identity) {
      throw new Error('matrix_roster_search_result_unavailable')
    }

    if ('companyId' in result) {
      const opened = await window.atumMatrix.companies?.open?.({
        companyId: result.companyId,
        channelId: result.channelId,
        roomId: result.roomId,
        eventId: result.eventId,
        ...(result.threadRootId ? { threadRootId: result.threadRootId } : {})
      })

      if (!opened?.ok) {
        throw new Error('matrix_company_search_unavailable')
      }
    }

    const isFile = 'file' in result && result.file

    const threadRootId = isFile
      ? (isTeamSpaceRoom(room) ? result.threadRootId : undefined)
      : await runMatrixCommand({
          kind: 'selectSearchEvent',
          scope: searchScope,
          roomId: result.roomId,
          eventId: result.eventId,
          threadRootId: result.threadRootId
        })

    const targetThread = typeof threadRootId === 'string' ? threadRootId : undefined

    if (targetThread) {
      onSearchThread(result.roomId, targetThread)
    }

    revealMatrixHistoryMessage(
      result.roomId,
      result.eventId,
      isFile ? 'company' : 'roster',
      targetThread,
      teamSpaceAccountKey(snapshot.identity)
    )
    clearQuery()
    leaveRoster()
  }

  return (
      <div className="grid gap-1 pb-2" data-matrix-global-search-results>
        {globalSearching && (
          <p className="px-2 py-1 text-xs text-(--atum-ink-muted)" role="status">
            {t.atum.roster.searching}
          </p>
        )}
        <MatrixRosterMessageResults
          companyNames={companyNames}
          hits={hits}
          onOpen={hit => void openGlobalEvent(hit).catch(fail)}
          query={query.trim()}
          rooms={searchableRooms}
          scope={searchScope}
        />
        {globalPeople.length > 0 && (
          <section aria-label={t.atum.roster.people}>
            <h3 className="ak-section px-2 pt-2">{t.atum.roster.people}</h3>
            {globalPeople.map(person => (
              <button
                aria-label={person.name}
                className="atum-row flex min-h-11 w-full items-center gap-2.5 px-2 py-1 text-left"
                key={person.userId}
                onClick={() => void openGlobalPerson(person.userId).catch(fail)}
                type="button"
              >
                <AtumAssistantAvatar
                  className="size-(--atum-avatar-md) rounded-full text-xs"
                  face={matrixAvatarFace(person.userId, appFaceUsers)}
                  id={person.userId}
                  name={person.name}
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-(length:--atum-t-control) text-(--atum-ink)">{person.name}</span>
                  <PersonHandleLine handle={person.handle ?? knownHandles[person.userId]} name={person.name} />
                </span>
              </button>
            ))}
          </section>
        )}
        {matchingChats.length > 0 && (
          <section aria-label={t.atum.roster.channels}>
            <h3 className="ak-section px-2 pt-2">{t.atum.roster.channels}</h3>
            {matchingChats.map(channel => (
              <button
                className="atum-row flex min-h-10 w-full items-center gap-2.5 px-2 text-left"
                key={channel.id}
                onClick={() => {
                  void runMatrixCommand({ kind: 'select', roomId: channel.id }).then(leaveRoster, fail)
                }}
                type="button"
              >
                <AtumAssistantAvatar className="size-5 rounded-full text-[9px]" id={channel.id} name={channel.name} />
                <span className="truncate text-(--atum-ink)">{channel.title || channel.name}</span>
              </button>
            ))}
          </section>
        )}
        {files.length > 0 && (
          <section aria-label={t.atum.roster.files}>
            <h3 className="ak-section px-2 pt-2">{t.atum.roster.files}</h3>
            {files.map(res => (
              <button
                className="atum-row flex min-h-11 w-full items-start gap-2.5 px-2 py-1.5 text-left"
                key={res.eventId}
                onClick={() => void openGlobalEvent(res).catch(fail)}
                type="button"
              >
                <Files className="mt-0.5 size-4 text-(--atum-ink-muted)" />
                <span className="min-w-0">
                  <span className="block truncate text-xs text-(--atum-ink-muted)">{res.channelName}</span>
                  <span className="line-clamp-2 block text-sm text-(--atum-ink)">{res.file?.name ?? res.snippet}</span>
                </span>
              </button>
            ))}
          </section>
        )}
        {searchScope === 'device' && activeSearch && snapshot.state === 'ready' && !globalSearching && !hits.length && (
          <EmptyState
            className="min-h-32 px-3 text-(--atum-ink)"
            description={t.atum.roster.emptySearchHint}
            title={t.atum.roster.emptySearch}
          />
        )}
      </div>
  )
}
