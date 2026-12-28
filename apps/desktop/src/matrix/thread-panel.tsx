import { useStore } from '@nanostores/react'
import { lazy, type ReactNode, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { ATUM_RIGHT_CARD } from '@/app/atum/panel-layout'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { Tip } from '@/components/ui/tooltip'
import { useI18n } from '@/i18n'
import { ArrowLeft, Messages, MoreHorizontal, X } from '@/lib/icons'

import type { MatrixAgentView, MatrixMessage, MatrixRoom, MatrixSnapshot, MatrixThread } from '../../shared/matrix'
import { isCompanyConversationRoom, isTeamSpaceRoom, MATRIX_COMPANY_CHANNEL_TYPE, teamSpacePresentation } from '../../shared/matrix-company-channel-room'
import { matrixAdmitCompanyPresentation, type MatrixCompanyPresentationBinding } from '../../shared/matrix-company-presentation'
import { isMatrixTransientLine, matrixHideEndedTransientLines, matrixLiveWorkingLine } from '../../shared/matrix-transient-lines'

import { cloudRoomAgent } from './cloud-status'
import { useLazyCompanyAIStatus as useCompanyAIStatus } from './company-ai-status-lazy'
import { type CompanyBoardCapture, useCompanyBoardCapture } from './company-board-capture'
import { companyChannelPresentationBinding } from './company-presentation-binding'
import { COMPANY_CHANNEL_BINDING_MAX_AGE_MS, useCompanyLineClock, useCompanyStrangerSignal } from './company-presentation-hooks'
import { $companyAIStatuses, companySpaceScope } from './company-space-store'
import { companyTurnMemory } from './company-turn-memory'
import { ComposerDock } from './composer-dock'
import { ComposerDropOverlay, type ComposerDropTarget, useComposerFileDrop } from './composer-drop-zone'
import { $matrixHistoryReveal } from './history-search'
import { matrixRoomShowsSenders } from './message-runs'
import { matrixTranscriptFormats } from './message-time'
import { useMatrixChatPeople } from './person-handles'
import { roomAgentHermes, roomRosterAgent } from './room-agent'
import { matrixRosterAgentName } from './roster-model'
import { useChannelTitle } from './team-space/channel-chrome'
import { useLazyCompanyBotLabel as useCompanyBotLabel } from './team-space/company-bot-lazy'
import { useConversationTitle } from './team-space/conversation-chrome'
import { teamSpaceAccountKey } from './team-space/keys'
import { matrixThreadCopy } from './thread-copy'
import { MatrixTypingIndicator, type MatrixTypingParticipant } from './typing-indicator'
import { MatrixVirtualTimeline } from './virtualized-transcript'

const LazyMatrixNotificationLevelMenu = lazy(() =>
  import('./notification-level-menu').then(m => ({ default: m.MatrixNotificationLevelMenu }))
)

export type MatrixThreadFilter = 'recent' | 'following' | 'unread'
export interface MatrixThreadView { roomId: string; filter: MatrixThreadFilter; rootId?: string; fromList?: boolean }

export type ThreadComposerActions = ComposerDropTarget & { replies: boolean }

export interface MatrixThreadPanelDeps {
  ConversationActionsProvider: (props: { value: unknown; children: ReactNode }) => ReactNode
  projectEventRows: (
    messages: readonly MatrixMessage[],
    sources: ReadonlyMap<string, MatrixMessage>,
    options: {
      pinnedIds?: ReadonlySet<string>
      prevMap?: Map<string, { id: string }>
      savedIds?: ReadonlySet<string>
      threadReplyCount?: number
    }
  ) => { rows: { id: string }[]; nextMap: Map<string, { id: string }> }
  renderComposer: (props: {
    assistantName: string
    bind: (actions: ThreadComposerActions | null) => void
    blocked: boolean
    cloudOnly: boolean
    contextMessages: readonly MatrixMessage[]
    draftTarget: { roomId: string; threadRootId: string }
    fail(cause?: unknown): void
    fallbackRoom: MatrixRoom
    onSubscriptions?: () => void
    threadRootId: string
  }) => ReactNode
  renderTranscriptRow: (item: { id: string }, index: number) => ReactNode
  useActionsValue: (params: {
    accountKey: string
    assistantEligible: boolean
    assistantName: string
    assistantUserId?: string
    canPinMessages: boolean
    captureCard: CompanyBoardCapture | undefined
    cloud: boolean
    composer: ThreadComposerActions | null
    fail(cause?: unknown): void
    formats: ReturnType<typeof matrixTranscriptFormats>
    forward?: (message: MatrixMessage, name: string) => void
    hermes?: MatrixSnapshot['hermes']
    listening: boolean
    locale: ReturnType<typeof useI18n>['locale']
    recover: boolean
    room: MatrixRoom
    savedWritable: boolean
    snapshot: MatrixSnapshot
    teamSpaceLayout: boolean
    threadRootId: string
  }) => unknown
  useForwarding: (snapshot: MatrixSnapshot) => {
    open(message: MatrixMessage, name: string): void
    dialog: ReactNode
  }
  useTranscriptTyping: (params: {
    assistantName: string
    boundCompanyAgentName: string
    companyAI?: ReturnType<typeof useCompanyAIStatus>['view']
    companyPresentation?: MatrixCompanyPresentationBinding
    conversationAgent?: MatrixAgentView
    includeAssistantTyping: boolean
    people: ReturnType<typeof useMatrixChatPeople>
    room: MatrixRoom
    snapshot: MatrixSnapshot
    workingLine?: MatrixMessage
  }) => { label: string; participants: readonly MatrixTypingParticipant[] }
}

function useStableCompanyBinding(binding: MatrixCompanyPresentationBinding | undefined) {
  const key = binding ? JSON.stringify(binding) : ''

  return useMemo(() => (key ? (JSON.parse(key) as MatrixCompanyPresentationBinding) : undefined), [key])
}

function MatrixThreadDetail({
  assistantName, blocked, cloudOnly, deps, fail, onBack, onSubscriptions, room, rootId, snapshot
}: {
  assistantName: string
  blocked: boolean
  cloudOnly: boolean
  deps: MatrixThreadPanelDeps
  fail(cause?: unknown): void
  onBack?: () => void
  onSubscriptions?: () => void
  room: MatrixRoom
  rootId: string
  snapshot: MatrixSnapshot
}) {
  const { locale, t } = useI18n()
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone
  const formats = useMemo(() => matrixTranscriptFormats(locale, timeZone), [locale, timeZone])
  const people = useMatrixChatPeople(snapshot.members, snapshot.identity?.userId)
  const forwarding = deps.useForwarding(snapshot)
  const copy = matrixThreadCopy(locale)
  const summary: MatrixThread | undefined = snapshot.threads?.find(thread => thread.root.id === rootId)
  const root = summary?.root ?? snapshot.messages.find(m => m.id === rootId)
  const replies = useMemo(() => summary?.replies ?? [], [summary?.replies])
  const historyReveal = useStore($matrixHistoryReveal)
  const accountKey = snapshot.identity ? `${snapshot.identity.userId}:${snapshot.identity.deviceId}` : 'signed-out'
  const companyAIAccount = teamSpaceAccountKey(snapshot.identity)
  const captureCard = useCompanyBoardCapture(accountKey, room)
  const [composer, setComposer] = useState<ThreadComposerActions | null>(null)
  const threadComposer = useMemo(() => (composer ? { ...composer, replies: false } : null), [composer])
  const threadDrop = useComposerFileDrop(composer)
  const [followPending, setFollowPending] = useState(false)
  const [followed, setFollowed] = useState(Boolean(summary?.followed))
  const readAttempt = useRef<string | null>(null)
  const placeTitle = useChannelTitle(companyAIAccount, room, (room.name ?? '').trim().replace(/^#/, ''))
  const conversationTitle = useConversationTitle(companyAIAccount, room, room.name?.trim() ?? '')
  const place = room.roomType === MATRIX_COMPANY_CHANNEL_TYPE ? `#${placeTitle.replace(/^#/, '')}` : conversationTitle

  const channelMembers = (room.participants ?? []).filter(m => m.membership === 'join').map(m => m.userId).sort().join('\n')
  const companyAIScope = room.companyChannel ? companySpaceScope(companyAIAccount, room.companyChannel.companyId) : ''
  const cachedCompanyAI = useStore($companyAIStatuses, { keys: companyAIScope ? [companyAIScope] : [] })[companyAIScope]
  const strangerSignal = useCompanyStrangerSignal(replies, cachedCompanyAI?.agent.userId)

  const { fresh: companyAIFresh, view: companyAI } = useCompanyAIStatus(companyAIAccount, room.companyChannel?.companyId, {
    refreshKey: `${channelMembers}\u0000${strangerSignal}`,
    maxAgeMs: replies.some(m => m.company) ? COMPANY_CHANNEL_BINDING_MAX_AGE_MS : undefined
  })

  const companyPresentation = useStableCompanyBinding(companyChannelPresentationBinding(room, companyAI, companyAIFresh))
  const companyName = useCompanyBotLabel(companyAIAccount, room.companyChannel?.companyId, companyAI?.agent.displayName)
  const companyTurns = companyTurnMemory(companyAIAccount)
  const admitted = useMemo(() => matrixAdmitCompanyPresentation(replies, companyPresentation, rootId), [companyPresentation, replies, rootId])
  const companyNow = useCompanyLineClock(admitted, companyTurns)

  const threadPinnedIds = useMemo(() => {
    const entries = isTeamSpaceRoom(room) ? undefined : snapshot.pinnedMessages?.entries

    return entries && entries.length > 0 ? new Set(entries.map(e => e.eventId)) : undefined
  }, [room, snapshot.pinnedMessages?.entries])

  const threadSavedIds = useMemo(() => {
    const records = snapshot.savedMessages?.records

    if (!records || records.length === 0) { return undefined }
    const set = new Set<string>()

    for (const s of records) { if (s.room_id === room.id) { set.add(s.event_id) } }

    return set.size > 0 ? set : undefined
  }, [room.id, snapshot.savedMessages?.records])

  const prevThreadProjectedRef = useRef<Map<string, { id: string }>>(new Map())

  const { messages, workingLine } = useMemo(() => {
    if (!root) { return { messages: [] as { id: string }[], workingLine: undefined } }
    const lineAgents = new Set(companyPresentation ? [companyPresentation.agentUserId] : [])
    const visible = matrixHideEndedTransientLines(admitted, lineAgents, { memory: companyTurns, now: companyNow })
    const threadReplies = visible.filter(m => !isMatrixTransientLine(m, lineAgents))
    const all = [root, ...threadReplies]

    const projected = deps.projectEventRows(all, new Map(all.map(m => [m.id, m])), {
      pinnedIds: threadPinnedIds,
      prevMap: prevThreadProjectedRef.current,
      savedIds: threadSavedIds,
      threadReplyCount: threadReplies.length
    })

    prevThreadProjectedRef.current = projected.nextMap

    return {
      messages: projected.rows,
      workingLine: companyPresentation ? matrixLiveWorkingLine(visible, lineAgents, companyPresentation.agentUserId) : undefined
    }
  }, [admitted, companyNow, companyPresentation, companyTurns, deps, root, threadPinnedIds, threadSavedIds])

  const threadConversationAgent = roomRosterAgent(snapshot, room) ?? snapshot.agents?.find(a => a.userId === snapshot.assistant?.userId)

  const threadTyping = deps.useTranscriptTyping({
    assistantName: threadConversationAgent ? matrixRosterAgentName(threadConversationAgent, t.matrixShell.assistantName) : assistantName,
    boundCompanyAgentName: companyName, companyAI, companyPresentation, conversationAgent: threadConversationAgent,
    includeAssistantTyping: false, people, room, snapshot, workingLine
  })

  useEffect(() => setFollowed(Boolean(summary?.followed)), [rootId, summary?.followed])
  useEffect(() => {
    const attempt = summary?.unread ? `${rootId}:${summary.replyCount}:${summary.lastActivityAt}` : null

    if (!attempt || readAttempt.current === attempt) { return }

    const acknowledge = () => {
      if (document.visibilityState !== 'visible' || !document.hasFocus() || readAttempt.current === attempt) { return }
      readAttempt.current = attempt
      void window.atumMatrix.command({ kind: 'threadRead', roomId: room.id, rootId }).catch(() => { if (readAttempt.current === attempt) { readAttempt.current = null } })
    }

    acknowledge()
    window.addEventListener('focus', acknowledge)
    document.addEventListener('visibilitychange', acknowledge)

    return () => { window.removeEventListener('focus', acknowledge); document.removeEventListener('visibilitychange', acknowledge) }
  }, [room.id, rootId, summary?.lastActivityAt, summary?.replyCount, summary?.unread])

  const threadActionsValue = deps.useActionsValue({
    accountKey, assistantEligible: false, assistantName, assistantUserId: snapshot.assistant?.userId,
    canPinMessages: isTeamSpaceRoom(room) ? false : Boolean(snapshot.pinnedMessages?.canChange),
    captureCard, cloud: Boolean(cloudRoomAgent(snapshot, room)), composer: threadComposer, fail, formats,
    forward: forwarding.open, hermes: roomAgentHermes(snapshot, room, snapshot.assistant?.userId),
    listening: false, locale, recover: false, room, savedWritable: Boolean(snapshot.savedMessages?.writable), snapshot,
    teamSpaceLayout: teamSpacePresentation(room, snapshot), threadRootId: rootId
  })

  const threadLoadingIndicator = useMemo(
    () =>
      threadTyping.participants.length > 0 ? (
        <MatrixTypingIndicator
          agentWorking={Boolean(workingLine)} flat={isTeamSpaceRoom(room)} label={threadTyping.label} line={workingLine}
          participants={threadTyping.participants}
          showSenders={Boolean(room.companyChannel || isCompanyConversationRoom(room) || (matrixRoomShowsSenders(room) && !room.companyPrivateCos))}
          typing={false}
        />
      ) : undefined,
    [room, threadTyping.label, threadTyping.participants, workingLine]
  )

  if (!root) {
    return (
      <div className="grid min-h-0 flex-1 place-items-center px-6 text-center text-sm text-(--atum-ink-muted)">
        <div>
          <p>{copy.threadUnavailable}</p>
          {onBack && <Button className="mt-3" onClick={onBack} size="sm" variant="secondary">{copy.backToThreads}</Button>}
        </div>
      </div>
    )
  }

  const toggleFollow = () => {
    const next = !followed
    setFollowPending(true)
    void window.atumMatrix.command({ kind: 'threadFollow', roomId: room.id, rootId, followed: next }).then(() => setFollowed(next)).catch(fail).finally(() => setFollowPending(false))
  }

  const Provider = deps.ConversationActionsProvider

  return (
    <div className="relative flex min-h-0 flex-1 flex-col" data-matrix-drop-zone="thread" {...threadDrop.handlers}>
      {forwarding.dialog}
      <ComposerDropOverlay active={threadDrop.active} />
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="flex shrink-0 items-center gap-2 border-b border-(--atum-line) py-2 ps-3 pe-12">
          {onBack && (
            <Tip label={copy.backToThreads}>
              <Button aria-label={copy.backToThreads} onClick={onBack} size="icon-sm" type="button" variant="ghost"><ArrowLeft aria-hidden /></Button>
            </Tip>
          )}
          <p className="min-w-0 flex-1 truncate [font:var(--ak-t-headline)] text-(--ak-ink)">{copy.thread}</p>
          <span className="truncate [font:var(--ak-t-callout)] text-(--ak-ink-3)" data-matrix-thread-place>{place}</span>
          <Tip label={followed ? copy.unfollow : copy.follow}>
            <button className={`ak-btn ak-btn--sm shrink-0 ${followed ? '' : 'ak-btn--plain'}`} data-matrix-thread-follow={followed ? 'following' : 'follow'} disabled={followPending} onClick={toggleFollow} type="button">
              {followed ? copy.following : copy.follow}
            </button>
          </Tip>
          <DropdownMenu>
            <Tip label={copy.threadOptions}>
              <DropdownMenuTrigger asChild><button aria-label={copy.threadOptions} className="ak-iconbtn" type="button"><MoreHorizontal aria-hidden className="ak-icon" /></button></DropdownMenuTrigger>
            </Tip>
            <DropdownMenuContent align="end">
              <Suspense fallback={null}>
                <LazyMatrixNotificationLevelMenu fail={fail} roomId={room.id} rootId={rootId} snapshot={snapshot} value={snapshot.notificationPolicy?.threadOverrides[room.id]?.[rootId] ?? 'inherit'} />
              </Suspense>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        <Provider value={threadActionsValue}>
          <div className="relative min-h-0 flex-1" data-matrix-thread-transcript>
            <MatrixVirtualTimeline
              clampToComposer={false} dockClearance items={messages}
              loadingIndicator={threadLoadingIndicator}
              renderItem={deps.renderTranscriptRow}
              revealMessageId={historyReveal?.owner && historyReveal.roomId === room.id && historyReveal.threadRootId === rootId && historyReveal.accountKey === accountKey ? historyReveal.eventId : undefined}
              sessionKey={`${room.id}:${rootId}`}
            />
          </div>
        </Provider>
      </div>
      {room.membership === 'join' && (
        <ComposerDock data-matrix-thread-composer-wrap>
          {deps.renderComposer({
            assistantName,
            bind: setComposer,
            blocked,
            cloudOnly,
            contextMessages: [root, ...replies],
            draftTarget: { roomId: room.id, threadRootId: rootId },
            fail,
            fallbackRoom: room,
            onSubscriptions,
            threadRootId: rootId
          })}
        </ComposerDock>
      )}
    </div>
  )
}

export function MatrixThreadPanel({
  assistantName, blocked, cloudOnly, compact, deps, fail, onChange, onClose, onSubscriptions, opener: openerProp, room, snapshot, view
}: {
  assistantName: string
  blocked: boolean
  cloudOnly: boolean
  compact: boolean
  deps: MatrixThreadPanelDeps
  fail(cause?: unknown): void
  onChange(view: MatrixThreadView): void
  onClose(): void
  onSubscriptions?: () => void
  /** Focus target captured synchronously when the panel opened, before lazy Suspense resolved. */
  opener?: HTMLElement | null
  room: MatrixRoom
  snapshot: MatrixSnapshot
  view: MatrixThreadView
}) {
  const { locale } = useI18n()
  const copy = matrixThreadCopy(locale)
  const date = useMemo(() => new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }), [locale])
  const threads = snapshot.threads ?? []
  const opener = useRef<HTMLElement | null>(
    openerProp !== undefined ? openerProp : (document.activeElement instanceof HTMLButtonElement ? document.activeElement : null)
  )
  const filtered = threads.filter(t => (view.filter === 'following' ? t.followed : view.filter === 'unread' ? t.unread : true))

  const back = useCallback(() => {
    const rootId = view.rootId
    onChange({ ...view, rootId: undefined, fromList: undefined })
    requestAnimationFrame(() => {
      [...document.querySelectorAll<HTMLElement>('[data-matrix-thread-row]')].find(el => el.dataset.matrixThreadRow === rootId)?.focus({ preventScroll: true })
    })
  }, [onChange, view])

  const close = useCallback(() => {
    onClose()
    requestAnimationFrame(() => {
      const target = opener.current?.isConnected
        ? opener.current
        : document.querySelector<HTMLElement>('[data-matrix-threads-button], [data-matrix-chat-menu="company"], [data-matrix-side-panel-opens="info"]')

      target?.focus({ preventScroll: true })
    })
  }, [onClose])

  useEffect(() => {
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) { return }

      if (view.rootId && view.fromList) { back() } else { close() }
    }

    window.addEventListener('keydown', escape)

    return () => window.removeEventListener('keydown', escape)
  }, [back, close, view.fromList, view.rootId])

  return (
    <aside
      aria-label={copy.threads}
      className={`absolute inset-y-0 right-0 z-30 flex flex-col ${compact ? 'w-full border-l border-(--atum-line) bg-(--atum-main-bg,var(--atum-card)) shadow-xl' : ''}`}
      data-matrix-thread-panel
      {...(compact ? {} : ATUM_RIGHT_CARD)}
    >
      <div className="flex min-h-0 flex-1 flex-col">
        {view.rootId ? (
          <MatrixThreadDetail assistantName={assistantName} blocked={blocked} cloudOnly={cloudOnly} deps={deps} fail={fail} onBack={view.fromList ? back : undefined} onSubscriptions={onSubscriptions} room={room} rootId={view.rootId} snapshot={snapshot} />
        ) : (
          <>
            <div className="flex shrink-0 items-center gap-3 border-b border-(--atum-line) py-3 ps-4 pe-12">
              <Messages aria-hidden className="size-4" />
              <h2 className="min-w-0 flex-1 truncate text-sm font-semibold text-(--atum-ink)">{copy.threads}</h2>
            </div>
            <div className="shrink-0 px-4 py-3">
              <SegmentedControl className="w-full" onChange={filter => onChange({ ...view, filter })} options={[{ id: 'recent', label: copy.recent }, { id: 'following', label: copy.following }, { id: 'unread', label: copy.unread }]} value={view.filter} />
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3" data-matrix-thread-list={view.filter}>
              {filtered.length ? (
                <ul className="space-y-1">
                  {filtered.map(thread => (
                    <li key={thread.root.id}>
                      <button className="w-full rounded-(--atum-r-button) px-3 py-2.5 text-left hover:bg-(--atum-hover) focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-(--atum-accent)" data-matrix-thread-row={thread.root.id} onClick={() => onChange({ ...view, rootId: thread.root.id, fromList: true })} type="button">
                        <span className="line-clamp-2 text-sm text-(--atum-ink)">{thread.root.body || '…'}</span>
                        <span className="mt-1 flex items-center gap-2 text-xs text-(--atum-ink-muted)">
                          <span>{copy.replies(thread.replyCount)}</span>
                          <span aria-hidden>·</span>
                          <span>{date.format(thread.lastActivityAt)}</span>
                          {thread.highlights > 0 && <span className="rounded-full bg-(--atum-accent) px-1.5 text-(--atum-on-accent)">@{thread.highlights}</span>}
                          {thread.unread && <span aria-label={copy.unread} className="ms-auto size-2 rounded-full bg-(--atum-accent)" />}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="grid min-h-40 place-items-center px-4 text-center text-sm text-(--atum-ink-muted)">{threads.length ? copy.noFilteredThreads : copy.noThreads}</p>
              )}
            </div>
          </>
        )}
      </div>
      <Tip label={copy.closeThreads}>
        <Button aria-label={copy.closeThreads} className="absolute top-2 right-2" onClick={close} size="icon-sm" type="button" variant="ghost"><X aria-hidden /></Button>
      </Tip>
    </aside>
  )
}
