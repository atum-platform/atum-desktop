import { useStore } from '@nanostores/react'
import { useVirtualizer } from '@tanstack/react-virtual'
import { type KeyboardEvent, lazy, type ReactNode, Suspense, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'

import { AppCatalogAvatar, AppCatalogRow } from '@/app/atum/app-catalog-presentation'
import { AtumAssistantAvatar } from '@/app/atum/assistant-avatar'
import { StatusDot, type StatusTone } from '@/components/status-dot'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { Tip } from '@/components/ui/tooltip'
import { VerifiedMark } from '@/components/verified-mark'
import { useI18n } from '@/i18n'
import { BellOff } from '@/lib/icons-core'
import { cn } from '@/lib/utils'

import { AGENT_HOMES_CLOUD_ONLY } from '../../shared/agent-home-cloud-only'
import type { AppDescriptor } from '../../shared/app-catalog'
import type { MatrixAgentView, MatrixCachedRosterRow, MatrixCacheRosterResult, MatrixRoom, MatrixSnapshot } from '../../shared/matrix'
import { matrixActionCopy } from '../../shared/matrix-action-copy'
import { matrixAgentAccessPausedLabel } from '../../shared/matrix-agent-access-band-copy'
import { matrixAgentNeedsLocalSetup } from '../../shared/matrix-agent-actions'
import { appChatCopy } from '../../shared/matrix-app-chat-copy'
import { accountVerificationTier, appVerificationTier } from '../../shared/verification'

import { matrixAgentAttention, useMatrixAttentionNow } from './agent-attention'
import { useMatrixAgentAttribution } from './agent-attribution-store'
import { AgentPlaceIcon, useAgentPlace } from './agent-place-icon'
import { agentStatus } from './agent-status'
import { appLocalizedCopy } from './app-bots/catalog-helpers'
import { useAppCopy } from './app-copy'
import { $matrixAppFaceUsers, matrixRoomAvatarFace } from './avatar-face'
import { useBotCommsBadgeCopy } from './bot-comms-badge-copy'
import { matrixCachedRosterProjection, matrixCachedRosterRows, type MatrixRosterChatEntry } from './cached-roster'
import { useChatCopy } from './chat-copy'
import { matrixChatTitle } from './chat-title'
import { matrixAgentAccessEnded, useMatrixCloudAccess } from './cloud-access'
import { useConversationCopy } from './conversation-copy'
import { resolveProjectedConversation } from './conversation-marker'
import { useMatrixCopy } from './copy'
import { executionPolicyAvailability, executionPolicyRosterLine } from './execution-policy-availability'
import { FounderAvatar } from './founder/founder-avatar'
import { useFounderCopy } from './founder/founder-copy'
import { $founderDraftOpen, $founderProfileOpen, closeFounderDraft, openFounderDraft, openFounderProfile } from './founder/founder-store'
import { useLaunchCopy } from './launch-copy'
import { MatrixMemberAvatar } from './member-avatar'
import { matrixDateTime, matrixRosterTime } from './message-time'
import { useMinuteNow } from './minute-clock'
import { directPartner, knownPeople } from './people'
import { useMatrixHandleContacts } from './person-handle-contacts'
import { chatRowHandle, personHandleText } from './person-handle-line'
import { useMatrixChatPeople, useMatrixHandles } from './person-handles'
import { isRemoteMatrixUser, matrixPersonName, matrixTypingPersonName, validMatrixHandle } from './person-name'
import { MatrixProfileAvatar } from './profile-avatar'
import { type MatrixReadinessAction, matrixReadinessCopy, type MatrixReadinessShellCopy } from './readiness-copy'
import { sortConversations } from './room-navigation'
import { RosterBadge } from './roster-badge'
import { RosterAgentMenu, RosterAppMenu, RosterMenuHost, RosterRoomMenu } from './roster-context-menu'
import { useRosterCopy } from './roster-copy'
import { filterMatrixRosterByKind, type MatrixRosterFilter } from './roster-filter'
import { filterMatrixRoster, isAppBotRoom, matrixRosterAgentName, normalizeMatrixRosterQuery, projectMatrixRoster } from './roster-model'
import { matrixAgentConversationRoom, matrixAgentRosterBadge, matrixRoomCounts, matrixRoomHasUnread, type MatrixRosterBadge, matrixRosterBadge, matrixRosterPreview } from './roster-preview'
import { matrixAgentWorkingRow, matrixWorkingRooms, roomTypingUsers } from './roster-working'
import { openMatrixTopUp } from './store/top-up'
import { runMatrixCommand } from './text-document-actions'
import { formatMatrixTypingLabel, formatMatrixTypingNames, RosterTypingIndicator } from './typing-indicator'
import { type RequestAttribution, requestAttributionFor, UnverifiedAssistantPill, VerifiedAssistantPill } from './verified-assistant'
import { includeRows, useListOffset, virtualRowLayout } from './virtual-row-layout'
import { useWorkingCopy } from './working-copy'

const LazyFounderProfileSheet = lazy(() =>
  import('./founder/profile-sheet').then(module => ({ default: module.FounderProfileSheet }))
)

function LazyFounderProfileHost({ fail, onOpenChat, snapshot }: { fail(cause?: unknown): void; onOpenChat(): void; snapshot: MatrixSnapshot }) {
  const open = useStore($founderProfileOpen)
  const [mounted, setMounted] = useState(open)

  useEffect(() => {
    if (open) {
      setMounted(true)
    }
  }, [open])

  if (!mounted && !open) {
    return null
  }

  return (
    <Suspense fallback={null}>
      <LazyFounderProfileSheet fail={fail} onOpenChat={onOpenChat} snapshot={snapshot} />
    </Suspense>
  )
}

interface MatrixRosterConversationsProps {
  snapshot: MatrixSnapshot
  cloudOnly?: boolean
  query?: string
  filter?: MatrixRosterFilter
  externalResultCount?: number
  externalSearching?: boolean
  assistantOpening: boolean
  openAssistant(fresh?: boolean, roomId?: string): void | Promise<void>
  openAgentChat(agent: MatrixAgentView): void | Promise<void>
  onOpen(): void
  fail(): void
  onEditAgent?(agent: MatrixAgentView, focus?: 'name'): void
  agentActions?: ReactNode
  onOpenApp?(app: AppDescriptor): void
  openingApp?: string | null
  onAppInfo?(app: AppDescriptor): void
  onCacheRoster?(rows: MatrixCachedRosterRow[]): Promise<MatrixCacheRosterResult> | MatrixCacheRosterResult
  children?: ReactNode
}

const hireRenewCopy = {
  vi: (p: string) => [`Trợ lý này đang tạm dừng. Gia hạn ${p} Proton/tháng để tiếp tục.`, 'Gia hạn'],
  en: (p: string) => [`This assistant is paused. Renew for ${p} Protons/month to continue.`, 'Renew'],
  ja: (p: string) => [`このアシスタントは一時停止中です。続けるには月額 ${p} Proton で更新してください。`, '更新'],
  zh: (p: string) => [`此助手已暂停。续订每月 ${p} Proton 后即可继续。`, '续订'],
  'zh-hant': (p: string) => [`此助理已暫停。續訂每月 ${p} Proton 後即可繼續。`, '續訂']
} as const

const AVATAR = 'size-7 shrink-0 rounded-(--atum-r-avatar) text-[0.75rem] leading-none'

interface RosterLinesProps {
  adornment?: ReactNode; at?: number; badge: MatrixRosterBadge; badgeId?: string; invited?: boolean; muted?: boolean
  place?: ReactNode; preview?: string; previewHandle?: boolean; previewId?: string; title: ReactNode; titleClassName?: string
  now?: number; typingIndicator?: ReactNode
}

function RosterLines({ adornment, at, badge, badgeId, invited, muted, now, place, preview, previewHandle, previewId, title, titleClassName, typingIndicator }: RosterLinesProps) {
  const { locale } = useI18n()
  const conversation = useConversationCopy()
  const roster = useRosterCopy()
  const time = at === undefined ? undefined : matrixRosterTime(at, locale, now)
  const name = (
    <span className={cn('min-w-0 truncate text-(--atum-ink)', !adornment && 'flex-1', 'text-(length:--atum-t-ui) leading-(--atum-lh-ui)', badge !== null ? 'font-semibold' : 'font-medium', titleClassName)}>
      {title}
    </span>
  )
  return (
    <span className="flex min-w-0 flex-1 flex-col justify-center gap-0.5">
      <span className="flex min-w-0 items-baseline gap-2">
        {adornment ? (
          <span className="flex min-w-0 flex-1 items-baseline gap-1" data-roster-name>
            {name}<span className="flex shrink-0 items-center self-center">{adornment}</span>
          </span>
        ) : name}
        {time && <time className="shrink-0 text-(length:--atum-t-label) leading-(--atum-lh-label) text-(--atum-ink-muted) tabular-nums" data-roster-time dateTime={matrixDateTime(at!)}>{time}</time>}
      </span>
      {(place || typingIndicator || preview || badge || muted || invited) && (
        <span className="flex min-h-(--atum-unread-pill) min-w-0 items-center gap-1.5">
          {typingIndicator ? (
            <span className="flex min-w-0 flex-1 items-center" data-roster-preview>{typingIndicator}</span>
          ) : (
            <span className="min-w-0 flex-1 truncate text-(length:--atum-t-body) leading-(--atum-lh-body) text-(--atum-ink-muted)"
              data-person-handle={previewHandle ? '' : undefined} data-roster-preview id={previewId}>{preview}</span>
          )}
          {muted && <span className="shrink-0 text-(--atum-ink-faint)"><BellOff aria-hidden className="size-3.5" /><span className="sr-only">{roster.muted}</span></span>}
          {invited ? (
            <span className="shrink-0 rounded-full bg-(--atum-sunk) px-1.5 text-(length:--atum-t-label) leading-(--atum-lh-label) text-(--atum-ink-muted)">{conversation.invited}</span>
          ) : <RosterBadge badge={badge} id={badgeId} />}
          {place && <span className="flex w-(--atum-unread-pill) shrink-0 items-center justify-center" data-roster-place>{place}</span>}
        </span>
      )}
    </span>
  )
}

function RosterAgentLines({ accountUserId, agent, placeId, ...lines }: Omit<RosterLinesProps, 'adornment' | 'place'> & { accountUserId: string | undefined; agent: MatrixAgentView; placeId: string }) {
  const place = useAgentPlace(agent, accountUserId)
  return <RosterLines {...lines} place={place ? <AgentPlaceIcon labelId={placeId} place={place} /> : undefined} />
}

function RoomFace({ room, title }: { room: MatrixRoom; title: string }) {
  const face = matrixRoomAvatarFace(room, useStore($matrixAppFaceUsers))
  const joined = room.participants?.filter(m => m.membership === 'join').length ?? 0
  const speaker = room.preview && !room.preview.own ? room.preview.sender?.trim() : undefined
  const name = room.assistant && room.name.trim() ? room.name : title
  if (room.direct || room.assistant || joined < 3 || !speaker) {
    return <AtumAssistantAvatar className={AVATAR} face={face} id={room.id} name={name} />
  }
  return (
    <span aria-hidden className="atum-group-face" data-matrix-group-face>
      <AtumAssistantAvatar className="atum-avatar" id={room.id} name={name} />
      <AtumAssistantAvatar className="atum-avatar" id={`${room.id}:${speaker}`} name={speaker} />
    </span>
  )
}

function FounderDraftRow({ disabled, onOpen }: { disabled: boolean; now: number; onOpen(): void }) {
  const founderCopy = useFounderCopy()
  const draftOpen = useStore($founderDraftOpen)
  return (
    <div className="atum-row flex h-12 items-center" data-current={draftOpen ? 'true' : undefined} data-matrix-founder-draft="true">
      <button aria-current={draftOpen ? 'page' : undefined} aria-label={founderCopy.name}
        className="flex min-w-0 flex-1 items-center gap-2.5 self-stretch rounded-[inherit] ps-2 pe-2 text-left"
        data-roster-row disabled={disabled} onClick={onOpen} type="button">
        <FounderAvatar size={32} />
        <RosterLines adornment={<VerifiedMark tier="official" />} badge={null} preview={founderCopy.subtitle} title={founderCopy.name} />
      </button>
    </div>
  )
}

function MatrixRoomRow({
  adornment, avatar, disabled, emptyPreview, fail, handle, name, now, onOpen, profile, requestAttribution, room,
  searching = false, selected, snapshot, subtitle, typing, ...data
}: {
  adornment?: ReactNode; avatar?: ReactNode; disabled: boolean; emptyPreview?: string; fail(cause?: unknown): void
  handle?: string; name?: string; now: number; onOpen(): void; profile?: { label: string; open(): void }
  requestAttribution?: RequestAttribution; room: MatrixRoom; searching?: boolean; selected: boolean; snapshot: MatrixSnapshot
  subtitle?: string; typing?: { label: string; names?: string }; [key: `data-${string}`]: string | undefined
}) {
  const { locale, t } = useI18n()
  const chat = useChatCopy()
  const roster = useRosterCopy()
  const ids = useId()
  const title = name ?? matrixChatTitle(room, { locale, untitled: t.atum.roster.untitledChat, chatOn: chat.chatOn }, now)
  const badge = room.membership === 'invite' ? null : matrixRosterBadge(matrixRoomCounts(room))
  const latest = matrixRosterPreview(room, roster, chat.messageDeleted)
  const handleLine = subtitle ? undefined : chatRowHandle({ handle, hasMessages: Boolean(room.preview), name: title, searching })
  const preview = subtitle ?? handleLine ?? latest ?? emptyPreview
  const at = latest && preview === latest ? room.preview?.at : undefined
  const partner = snapshot.identity ? directPartner(room, snapshot.identity.userId) : undefined
  const verifiedUserId = partner ?? (room.membership === 'invite' ? room.inviterId : undefined)
  const tier = verifiedUserId ? accountVerificationTier(snapshot.officialAccounts, verifiedUserId) : null
  const mark = adornment ?? (tier ? <VerifiedMark tier={tier} /> : undefined)
  const showTyping = Boolean(typing && !searching && !subtitle && room.membership === 'join')
  const typingId = showTyping ? `${ids}-typing` : undefined
  const previewId = !showTyping && preview ? `${ids}-preview` : undefined
  const badgeId = badge ? `${ids}-badge` : undefined
  const pinnedId = room.favourite ? `${ids}-pinned` : undefined
  const lowId = room.lowPriority && !room.favourite ? `${ids}-low` : undefined
  const attributionId = requestAttribution ? `${ids}-inviter` : undefined
  const rowAdornment = mark || requestAttribution ? (
    <>
      {mark}
      {requestAttribution && (requestAttribution.kind === 'assistant' ? (
        <span className="shrink-0 rounded-full bg-(--atum-warn)/12 px-1.5 text-(length:--atum-t-label) leading-(--atum-lh-label) font-medium text-(--atum-warn)" data-request-attribution id={attributionId}>
          {requestAttribution.label}
        </span>
      ) : (
        <span className="flex min-w-0 shrink items-center" data-request-attribution data-request-attribution-verified={requestAttribution.kind === 'verified' ? 'true' : 'false'} id={attributionId}>
          {requestAttribution.kind === 'verified' ? <VerifiedAssistantPill label={requestAttribution.label} /> : <UnverifiedAssistantPill label={requestAttribution.label} />}
        </span>
      ))}
    </>
  ) : undefined

  return (
    <RosterRoomMenu fail={fail} profile={profile} room={room} snapshot={snapshot} title={title}>
      <div className="atum-row flex h-12 items-center" data-current={selected ? 'true' : undefined}
        data-matrix-room={room.id} data-preview-room={room.membership === 'join' ? room.id : undefined} {...data}>
        <button aria-current={selected ? 'page' : undefined}
          aria-describedby={[pinnedId, lowId, typingId, previewId, badgeId, attributionId].filter(Boolean).join(' ') || undefined}
          aria-label={title} className="flex min-w-0 flex-1 items-center gap-2.5 self-stretch rounded-[inherit] ps-2 pe-2 text-left"
          data-roster-row disabled={disabled} onClick={onOpen} type="button">
          {avatar ?? (partner && room.peerAvatarMxc
            ? <MatrixMemberAvatar avatarMxc={room.peerAvatarMxc} className={AVATAR} id={partner} name={title} presence={false} />
            : <RoomFace room={room} title={title} />)}
          <RosterLines adornment={rowAdornment} at={at} badge={badge} badgeId={badgeId} invited={room.membership === 'invite'}
            muted={room.muted} now={now} preview={preview} previewHandle={Boolean(handleLine)} previewId={previewId}
            title={<>{title}{room.favourite && <span className="sr-only" id={pinnedId}>{t.sidebar.pinned}</span>}{lowId && <span className="sr-only" id={lowId}>{chat.lowPriorityLabel}</span>}</>}
            typingIndicator={showTyping && typing ? <RosterTypingIndicator className="shrink-0" id={typingId} label={typing.label} names={typing.names} /> : undefined} />
        </button>
      </div>
    </RosterRoomMenu>
  )
}

function MatrixAppBotRow({ app, disabled, locale, now, onInfo, onOpen, pending, room, searchHandle, selected, typing = false }: {
  app: AppDescriptor & { bot: NonNullable<AppDescriptor['bot']> }; disabled: boolean; locale: string; now: number
  onInfo?(): void; onOpen(): void; pending?: string; room?: MatrixRoom; searchHandle?: string; selected: boolean; typing?: boolean
}) {
  const chat = useChatCopy()
  const roster = useRosterCopy()
  const ids = useId()
  const shown = room && !room.appBot?.hidden ? room : undefined
  const badge = shown && shown.membership !== 'invite' ? matrixRosterBadge(matrixRoomCounts(shown)) : null
  const latest = shown ? matrixRosterPreview(shown, roster, chat.messageDeleted) : undefined
  // A bot that is not up says so; otherwise its chat's latest message, else what the app is for
  // (its catalog subtitle), so a chat nobody has written in yet still says something.
  const state = app.bot.state === 'active' ? undefined : appChatCopy(locale).botRowState[app.bot.state]
  const chatLine = state ?? latest
  const subtitle = appLocalizedCopy(app.subtitle, locale).trim() || undefined
  const preview = pending ?? (searchHandle ? `@${searchHandle.replace(/^@/u, '')}` : chatLine ?? subtitle)
  const showTyping = Boolean(typing && !pending && !searchHandle && !state)
  const typingId = showTyping ? `${ids}-typing` : undefined
  const previewId = !showTyping && preview ? `${ids}-preview` : undefined
  const badgeId = badge ? `${ids}-badge` : undefined
  const tier = appVerificationTier(app)

  return (
    <RosterAppMenu onInfo={onInfo}>
      <div className="atum-row flex h-12 items-center" data-current={selected ? 'true' : undefined}
        data-matrix-app-bot={app.app_id} data-preview-room={shown?.membership === 'join' ? shown.id : undefined}>
        <button aria-busy={pending ? true : undefined} aria-current={selected ? 'page' : undefined}
          aria-describedby={[typingId, previewId, badgeId].filter(Boolean).join(' ') || undefined}
          aria-label={app.bot.display_name} className="flex min-w-0 flex-1 items-center gap-2.5 self-stretch rounded-[inherit] ps-2 pe-2 text-left"
          data-roster-row disabled={disabled || Boolean(pending)} onClick={onOpen} type="button">
          {room?.peerAvatarMxc
            ? <MatrixMemberAvatar accent={app.accent} avatarMxc={room.peerAvatarMxc} className={AVATAR} face="app" id={app.bot.user_id} name={app.bot.display_name} presence={false} />
            : <AppCatalogAvatar app={app} className={AVATAR} locale={locale} />}
          <RosterLines adornment={tier ? <VerifiedMark subject="app" tier={tier} /> : undefined}
            // Only the latest message has a time: never the subtitle, the bot's state or a handle.
            at={latest && preview === latest ? shown?.preview?.at : undefined} badge={badge} badgeId={badgeId}
            muted={shown?.muted} now={now} preview={preview} previewId={previewId} title={app.bot.display_name}
            typingIndicator={showTyping ? <RosterTypingIndicator className="shrink-0" id={typingId} label={chat.typingOne(app.bot.display_name)} /> : undefined} />
        </button>
      </div>
    </RosterAppMenu>
  )
}

const appBotReadableRoom = (room: MatrixRoom | undefined) => room && room.membership === 'join' && !room.appBot?.hidden ? room : undefined

/**
 * The bot chat its row opens directly, like any chat row: a select, no "Opening chat…" and no
 * round trip through main (`openAppBotChat`). It is just the person's Matrix DM with the bot, so
 * when that room is already the one the bot's open would reuse (`chooseAppBotDm`'s `reused`
 * answer: the account's pointer names it, it is joined, plain and in sight, the bot is still in it
 * and nobody else is, and no other chat with the bot could be preferred), opening it needs nothing
 * main's open would do. Anything else (no room yet, a deleted or encrypted one, another chat with
 * the bot) goes through the bot's open, which finds, repairs or makes the room. So does a chat whose
 * disclosure is not accepted, except a Bot API app's: its chat is an ordinary Matrix DM that asks for
 * no agreement before it opens (`appBotSetupMounted`), so its consent stays `required` for good.
 * Display hints only: main still checks the bot before every send.
 */
export function appBotDirectRoom(
  app: AppDescriptor,
  room: MatrixRoom | undefined,
  rooms: readonly MatrixRoom[],
  ownerId: string | undefined
): MatrixRoom | undefined {
  const bot = app.bot

  if (
    !bot ||
    !ownerId ||
    (bot.transport_mode !== 'bot_api' && bot.consent !== 'accepted') ||
    !room ||
    !room.appBot?.current ||
    !room.appBot.pointer ||
    !isAppBotRoom(room, app) ||
    room.appBot.hidden ||
    room.membership !== 'join' ||
    room.membersPartial ||
    room.encrypted !== false ||
    room.encryptionPending
  ) {
    return undefined
  }

  const present = room.participants?.filter(member => member.membership === 'join' || member.membership === 'invite')

  if (
    present?.length !== 2 ||
    !present.some(member => member.userId === ownerId && member.membership === 'join') ||
    !present.some(member => member.userId === bot.user_id) ||
    !present.every(member => member.userId === ownerId || member.userId === bot.user_id)
  ) {
    return undefined
  }

  const rival = rooms.some(
    other =>
      other.id !== room.id &&
      (other.appBot?.botUserId === bot.user_id ||
        (other.membership === 'invite' && other.inviterId === bot.user_id) ||
        Boolean(other.participants?.some(member => member.userId === bot.user_id))) &&
      (other.membership === 'invite' || (other.membership === 'join' && other.encrypted === false))
  )
  return rival ? undefined : room
}

export type MatrixAgentDot = 'live' | 'needs_you' | 'off'

const AGENT_DOT: Record<MatrixAgentDot, { tone: StatusTone; className: string }> = {
  live: { tone: 'good', className: 'bg-(--atum-ready)' },
  needs_you: { tone: 'warn', className: '' },
  off: { tone: 'muted', className: 'border-[1.5px] border-(--atum-ink-muted) bg-transparent' }
}

const AGENT_OFF_CODES = new Set(['offline', 'chat_unreachable', 'chat_unavailable', 'platform_unavailable', 'ai_unavailable', 'agent_roster_unavailable', 'agent_reconnecting'])
const LISTENING_ROUTINE_PAUSES = new Set(['renewing', 'busy'])

export interface MatrixAgentDotCopy extends MatrixReadinessShellCopy {
  agentSettingUp: string; agentDotReady: string; agentDotNeedsYou: string; agentDotOffline: string; agentDotUnreachable: string
}

export function matrixAgentDot(
  agent: MatrixAgentView, locale: keyof typeof matrixActionCopy, shell: MatrixAgentDotCopy, opening: string, now = Date.now()
): { dot: MatrixAgentDot; label: string } {
  const copy = matrixActionCopy[locale]
  const listening = agent.listening
  const attention = matrixAgentAttention(agent, now)

  if (listening?.state === 'listening') {
    return { dot: 'live', label: listening.mode === 'continuous' ? copy.continuousListening : copy.listening }
  }
  if (listening?.state === 'paused' && listening.reason === 'lease_elsewhere') {
    return { dot: 'live', label: shell.agentDotReady }
  }
  if (agent.answering === 'cloud' && agent.macRole !== 'answering') {
    const availability = executionPolicyAvailability(agent.executionPolicy)
    if (availability === 'paused') { return { dot: 'off', label: matrixAgentAccessPausedLabel(locale) } }
    if (availability === 'unavailable') { return { dot: 'off', label: shell.agentDotUnreachable } }
    return { dot: 'live', label: shell.agentDotReady }
  }
  if (agent.setup === 'failed' || agent.setup === 'action_required') {
    return { dot: attention.state === 'needs_you' ? 'needs_you' : 'off', label: attention.state === 'needs_you' ? shell.agentDotNeedsYou : shell.agentSettingUp }
  }
  const readiness = agent.readiness
  if (readiness?.phase === 'blocked' || readiness?.phase === 'degraded') {
    const code = readiness.code ?? ''
    if (attention.state === 'needs_you') {
      return { dot: 'needs_you', label: matrixReadinessCopy(readiness, undefined, shell, opening, locale).title || shell.agentDotNeedsYou }
    }
    return { dot: 'off', label: code === 'offline' ? shell.agentDotOffline : AGENT_OFF_CODES.has(code) && code !== 'agent_reconnecting' ? shell.agentDotUnreachable : shell.agentSettingUp }
  }
  if (listening?.state === 'paused' && listening.reason === 'offline') {
    return { dot: 'off', label: shell.agentDotOffline }
  }
  const routinePause = listening?.state === 'paused' && LISTENING_ROUTINE_PAUSES.has(listening.reason ?? '')
  if ((listening?.state === 'paused' && !routinePause) || (listening?.state === 'stopped' && (listening.result || ['unavailable', 'overflow'].includes(listening.reason ?? '')))) {
    return {
      dot: attention.state === 'needs_you' ? 'needs_you' : 'off',
      label: listening.state === 'paused' && listening.mode === 'continuous' ? copy.continuousListeningPaused : copy.listeningStopped
    }
  }
  if (agent.setup === 'working' || readiness?.phase !== 'ready') { return { dot: 'off', label: shell.agentSettingUp } }
  if (routinePause) { return { dot: 'live', label: listening.mode === 'continuous' ? copy.continuousListening : copy.listening } }
  return { dot: 'live', label: shell.agentDotReady }
}

export function MatrixAgentStatusDot({ dot, label }: { dot: MatrixAgentDot; label: string }) {
  if (dot === 'live') { return null }
  const { className, tone } = AGENT_DOT[dot]
  return (
    <Tip label={label}>
      <span className="absolute -right-0.5 -bottom-0.5 flex" data-agent-dot={dot}>
        <StatusDot className={cn('size-2', className)} data-matrix-agent-dot={tone} tone={tone} />
      </span>
    </Tip>
  )
}

const sentence = (text: string, locale: string) =>
  /[.!?…。！？]$/u.test(text) ? text : `${text}${/^(ja|zh)/u.test(locale) ? '。' : '.'}`

export function matrixListenerStatus(agent: MatrixAgentView, locale: keyof typeof matrixActionCopy, now = Date.now()): { text: string; tone: StatusTone } | null {
  const copy = matrixActionCopy[locale]
  const asks: StatusTone = matrixAgentAttention(agent, now).state === 'needs_you' ? 'warn' : 'muted'
  if (agent.listening?.state === 'listening') { return { text: agent.listening.mode === 'continuous' ? copy.continuousListening : copy.listening, tone: 'good' } }
  if (agent.listening?.state === 'paused' && agent.listening.reason === 'lease_elsewhere') { return null }
  if (agent.listening?.state === 'paused') { return { text: agent.listening.mode === 'continuous' ? copy.continuousListeningPaused : copy.listeningStopped, tone: asks } }
  if (agent.listening?.state === 'stopped' && (agent.listening.result || ['unavailable', 'overflow'].includes(agent.listening.reason ?? ''))) { return { text: copy.listeningStopped, tone: asks } }
  return agent.setup === 'failed' || agent.setup === 'action_required' || agent.readiness?.phase === 'blocked' || agent.readiness?.phase === 'degraded'
    ? { text: '', tone: asks } : null
}

const agentRetryKind = (agent: MatrixAgentView, readinessAction: MatrixReadinessAction | undefined): 'reconnect' | 'retry' | undefined =>
  agent.setup === 'failed' || agent.setup === 'action_required' ? 'retry' : readinessAction === 'reconnect' || readinessAction === 'retry' ? readinessAction : undefined

function AgentTryAgain({ agent, fail }: { agent: MatrixAgentView; fail(cause?: unknown): void }) {
  const { locale, t } = useI18n()
  const chat = useChatCopy()
  const words = useLaunchCopy()
  const [pending, setPending] = useState(false)
  const readiness = agent.readiness ? matrixReadinessCopy(agent.readiness, undefined, { ...t.matrixShell, ...words }, t.atum.startup.opening, locale) : undefined
  const kind = agentRetryKind(agent, readiness?.action)
  if (!kind) { return null }
  const reconnect = kind === 'reconnect'
  return (
    <Tip label={readiness?.title ?? t.matrixShell.agentUnavailable}>
      <Button className="me-1 shrink-0" data-matrix-agent-retry={reconnect ? 'reconnect' : 'retry'} disabled={pending} onClick={() => {
          setPending(true)
          const req = reconnect
            ? (window.atumMatrix.reconnectAgent?.(agent.principal) ?? window.atumMatrix.retryReadiness())
            : agent.isDefault && (agent.setup === 'failed' || agent.setup === 'action_required')
              ? window.atumMatrix.setupAssistant()
              : window.atumMatrix.retryReadiness()
          void req.catch(fail).finally(() => setPending(false))
        }} size="sm"
        variant="text">
        {reconnect ? words.reconnect : chat.agentTryAgain}
      </Button>
    </Tip>
  )
}

export function matrixAgentStatusLine(
  agent: MatrixAgentView, status: ReturnType<typeof agentStatus>,
  shell: { agentSettingUp: string; agentUnavailable: string },
  words: { waitingUnlock: string; reconnectingTitle: string; reconnectShort: string; signInAgainShort: string },
  locale = 'en', offersRetry = false, cloudOnly: boolean = AGENT_HOMES_CLOUD_ONLY
): string | undefined {
  if (!status) { return undefined }
  if (agent.readiness?.phase === 'blocked' && matrixAgentNeedsLocalSetup(agent, cloudOnly)) {
    const map: Record<string, string> = {
      recovery_required: words.waitingUnlock, agent_reconnecting: words.reconnectingTitle,
      agent_reconnect_required: words.reconnectShort, authority_withdrawn: words.reconnectShort, device_replaced: words.signInAgainShort
    }
    if (agent.readiness.code && map[agent.readiness.code]) { return map[agent.readiness.code] }
  }
  if (status === 'agentUnavailable' && agent.executionPolicy && !offersRetry && !cloudOnly) {
    const line = executionPolicyRosterLine(locale, agent.executionPolicy, cloudOnly)
    if (line) { return line }
  }
  return shell[status]
}

function rosterChatEntries(rest: readonly MatrixRoom[], apps: readonly NonNullable<ReturnType<typeof projectMatrixRoster>['apps']>[number][]): MatrixRosterChatEntry[] {
  const appByRoom = new Map(apps.flatMap(e => (e.room ? [[e.room.id, e] as const] : [])))
  return [
    ...sortConversations([...rest, ...apps.flatMap(e => (e.room ? [e.room] : []))]).map(room => {
      const app = appByRoom.get(room.id)
      return app ? { kind: 'app' as const, ...app } : { kind: 'room' as const, room }
    }),
    ...apps.filter(e => !e.room).map(e => ({ kind: 'app' as const, ...e }))
  ]
}

function requestInviterSubtitle(room: Pick<MatrixRoom, 'inviterId' | 'inviterName'>, title: string, handle?: string): string | undefined {
  if (!room.inviterId) { return undefined }
  const address = personHandleText(handle) ?? room.inviterId
  const name = room.inviterName?.trim()
  return name && name !== title.trim() && name !== address ? `${name} · ${address}` : address
}

export function MatrixRosterConversations({
  agentActions, assistantOpening, children, cloudOnly = AGENT_HOMES_CLOUD_ONLY, externalResultCount = 0,
  externalSearching = false, fail, filter = 'all', onAppInfo, onCacheRoster, onEditAgent, onOpen, onOpenApp,
  openAgentChat, openAssistant, openingApp = null, query = '', snapshot
}: MatrixRosterConversationsProps) {
  const { locale, t } = useI18n()
  const copy = useMatrixCopy()
  const chat = useChatCopy()
  const launchWords = useLaunchCopy()
  const roster = useRosterCopy()
  const founderCopy = useFounderCopy()
  const appWords = useAppCopy()
  const ids = useId()
  const ready = snapshot.state === 'ready'
  const usingCache = Boolean(!ready && !snapshot.rooms.length && snapshot.cachedRoster?.length)
  const liveProjectionAll = projectMatrixRoster(snapshot)
  const projectionAll = usingCache ? matrixCachedRosterProjection(liveProjectionAll, snapshot.cachedRoster!, snapshot.identity?.userId) : liveProjectionAll
  const founderHandle = snapshot.founder?.handle
  const handles = useMatrixHandles(snapshot.identity?.userId)
  const roomPartner = (room: MatrixRoom) => (snapshot.identity ? directPartner(room, snapshot.identity.userId) : undefined)
  const roomHandle = (room: MatrixRoom) => { const p = roomPartner(room); return p ? handles[p] : undefined }
  useMatrixHandleContacts(snapshot.identity?.userId, [
    ...snapshot.rooms.map(roomPartner), ...snapshot.rooms.map(r => r.inviterId),
    ...(snapshot.agents ?? []).map(a => a.userId), ...(projectionAll.apps ?? []).map(e => e.app.bot?.user_id)
  ], Boolean(snapshot.domainEnabled))

  const cloudAccess = useMatrixCloudAccess(projectionAll.groups.some(({ agent }) => agent.answering === 'cloud' && agent.macRole !== 'answering'))
  const filtered = filter !== 'all'
  const projection = filterMatrixRoster(
    filterMatrixRosterByKind(projectionAll, filter, snapshot.identity?.userId), query, t.matrixShell.assistantName,
    [founderCopy.name, founderCopy.subtitle, ...(founderHandle ? [founderHandle] : [])],
    app => app.bot?.display_name ?? appLocalizedCopy(app.name, locale, app.app), roomHandle, agent => handles[agent.userId]
  )

  const founder = projection.founder
  const rest = projection.rest.filter(r => r.id !== projectionAll.founder?.id)
  const apps = projection.apps ?? []
  const searching = Boolean(normalizeMatrixRosterQuery(query))
  const attentionNow = useMatrixAttentionNow(snapshot)
  const groups = useMemo(() => new Map(projectionAll.groups.map(g => [g.agent.principal, g])), [projectionAll.groups])
  const chatEntries = useMemo(() => rosterChatEntries(rest, apps), [apps, rest])
  const totalResultCount = projection.groups.length + projection.requests.length + rest.length + (founder ? 1 : 0) + (projection.founderDraft ? 1 : 0) + apps.length + externalResultCount
  const selectedRoom = snapshot.roomId ? snapshot.rooms.find(r => r.id === snapshot.roomId) : undefined
  const appSelected = (app: AppDescriptor) => Boolean(selectedRoom && isAppBotRoom(selectedRoom, app)) || (snapshot.destination?.kind === 'app' && snapshot.destination.appId === app.app_id)
  const appDisabled = (app: AppDescriptor) => !onOpenApp || Boolean(openingApp) || !ready || snapshot.apps?.state !== 'ready' || app.availability !== 'available' || Boolean(app.bot && (app.bot.state !== 'active' || !app.bot.device))

  const now = useMinuteNow()
  const workingCopy = useWorkingCopy()
  const workingRooms = matrixWorkingRooms(snapshot)
  const [requestsOpen, setRequestsOpen] = useState(true)
  const botComms = useBotCommsBadgeCopy()
  const requestAttributions = useMatrixAgentAttribution(snapshot, projectionAll.requests.map(r => r.inviterId))
  const requestsExpanded = requestsOpen || searching || projection.requests.some(r => r.id === snapshot.roomId)

  const cacheStateRef = useRef({ accepted: '', inFlight: false, mounted: true, latest: null as { key: string; rows: MatrixCachedRosterRow[] } | null, retryKey: '', failures: 0, timer: undefined as number | undefined, writer: onCacheRoster })
  const rosterRef = useRef<HTMLElement>(null)
  const previewScope = snapshot.identity ? JSON.stringify(snapshot.identity) : null

  useEffect(() => {
    const root = rosterRef.current
    if (!ready || !previewScope || !root || typeof IntersectionObserver === 'undefined') { return }
    const observed = new Set<Element>(), visible = new Set<Element>()
    let sent = ''
    const report = () => {
      const roomIds = [...new Set([...visible].flatMap(r => r.getAttribute('data-preview-room') ?? []))].sort().slice(0, 64)
      const key = roomIds.join('\0')
      if (sent !== key) { sent = key; void window.atumMatrix?.command({ kind: 'rosterPreviewViewport', roomIds }).catch(() => {}) }
    }
    const observer = new IntersectionObserver(entries => {
      for (const e of entries) { if (e.isIntersecting && observed.has(e.target)) { visible.add(e.target) } else { visible.delete(e.target) } }
      report()
    })
    const observeRows = () => {
      const rows = new Set(root.querySelectorAll('[data-preview-room]'))
      for (const r of observed) { if (!rows.has(r)) { observer.unobserve(r); observed.delete(r); visible.delete(r) } }
      for (const r of rows) { if (!observed.has(r)) { observed.add(r); observer.observe(r) } }
      report()
    }
    const mutations = new MutationObserver(observeRows)
    mutations.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-preview-room'] })
    observeRows()
    return () => { mutations.disconnect(); observer.disconnect(); if (sent) { visible.clear(); report() } }
  }, [ready, previewScope])

  useEffect(() => {
    const s = cacheStateRef.current; s.mounted = true
    return () => { s.mounted = false; window.clearTimeout(s.timer); s.timer = undefined }
  }, [])

  useEffect(() => {
    const s = cacheStateRef.current
    s.writer = onCacheRoster
    window.clearTimeout(s.timer); s.timer = undefined
    if (!snapshot.identity) { s.accepted = '' }
    if (!onCacheRoster || !ready || snapshot.degraded || snapshot.error || !snapshot.identity) { s.latest = null; return }
    const rows = matrixCachedRosterRows(
      liveProjectionAll,
      rosterChatEntries(liveProjectionAll.rest.filter(r => r.id !== liveProjectionAll.founder?.id), liveProjectionAll.apps ?? []),
      room => matrixChatTitle(room, { locale, untitled: t.atum.roster.untitledChat, chatOn: chat.chatOn }, now),
      snapshot.identity.userId
    )
    s.latest = { key: JSON.stringify([snapshot.homeserver ?? '', snapshot.identity.userId, rows]), rows }

    const pump = () => {
      if (!s.mounted || s.inFlight || !s.writer || !s.latest || s.latest.key === s.accepted) { return }
      window.clearTimeout(s.timer); s.timer = undefined; s.inFlight = true
      const { key: sentKey, rows: sentRows } = s.latest
      let pending: Promise<MatrixCacheRosterResult>
      try { pending = Promise.resolve(s.writer(sentRows)) } catch (err) { pending = Promise.reject(err) }
      const settle = (saved: boolean) => {
        s.inFlight = false
        if (!s.mounted) { return }
        if (saved) { s.accepted = sentKey; s.retryKey = ''; s.failures = 0; if (s.latest && s.latest.key !== s.accepted) { pump() } return }
        if (s.latest && s.latest.key !== sentKey && s.latest.key !== s.accepted) { pump() }
        else if (s.latest && s.latest.key !== s.accepted) {
          if (s.retryKey !== s.latest.key) { s.retryKey = s.latest.key; s.failures = 0 }
          const delay = Math.min(30_000, 1_000 * 2 ** Math.min(s.failures++, 5))
          s.timer = window.setTimeout(() => { s.timer = undefined; if (s.mounted) { pump() } }, delay)
        }
      }
      void pending.then(o => settle(Boolean(o && typeof o === 'object' && o.saved === true)), () => settle(false))
    }
    pump()
  }, [chat.chatOn, liveProjectionAll, locale, now, onCacheRoster, ready, snapshot.degraded, snapshot.error, snapshot.homeserver, snapshot.identity, t.atum.roster.untitledChat])

  const openRoomPeople = useMatrixChatPeople(snapshot.members, snapshot.identity?.userId)
  const knownPeopleNames = useMemo(() => new Map(knownPeople(snapshot).map(p => [p.userId, p.name] as const)), [snapshot])
  const appBotNames = useMemo(
    () => new Map((snapshot.apps?.apps ?? []).flatMap(a => (a.bot ? [[a.bot.user_id, a.bot.display_name] as const] : []))),
    [snapshot.apps?.apps]
  )
  const agentNames = useMemo(
    () => new Map((snapshot.agents ?? []).map(a => [a.userId, matrixRosterAgentName(a, t.matrixShell.assistantName)] as const)),
    [snapshot.agents, t.matrixShell.assistantName]
  )

  const chatListRef = useRef<HTMLDivElement>(null)
  const getChatScrollElement = useCallback(() => rosterRef.current?.parentElement ?? null, [])
  const scrollMargin = useListOffset(chatListRef, getChatScrollElement, chatEntries.length > 40)
  const [focusedChat, setFocusedChat] = useState<number>(-1)

  // The keyboard walk also covers nonvirtual rows above the chats. Keep its
  // endpoints and the neighbours of the focused row in DOM order.
  const walkable = (entry: MatrixRosterChatEntry) => entry.kind === 'room' ? ready :
    Boolean(entry.app.bot && (appBotReadableRoom(entry.room) ? ready && !openingApp : !appDisabled(entry.app)))
  const first = chatEntries.findIndex(walkable)
  const last = chatEntries.findLastIndex(walkable)
  const before = chatEntries.findLastIndex((entry, index) => index < focusedChat && walkable(entry))
  const after = chatEntries.findIndex((entry, index) => index > focusedChat && walkable(entry))
  const chatEntryVirtualizer = useVirtualizer({
    ...virtualRowLayout,
    scrollMargin,
    rangeExtractor: includeRows(first, last, focusedChat, before, after),
    enabled: chatEntries.length > 40,
    count: chatEntries.length,
    getScrollElement: getChatScrollElement,
    getItemKey: useCallback(
      (index: number) => {
        const entry = chatEntries[index]!

        return entry.kind === 'room' ? `room:${entry.room.id}` : `app:${entry.app.app_id}`
      },
      [chatEntries]
    ),
    estimateSize: () => 52,
    overscan: 8,
    initialRect: { width: 280, height: 640 }
  })

  const roomTyping = (room: MatrixRoom, title: string, workingLabel?: string): { label: string; names?: string } | undefined => {
    const typingUsers = room.membership === 'join' ? roomTypingUsers(room, snapshot) : []
    if (typingUsers.length === 0) { return workingLabel ? { label: workingLabel } : undefined }
    if (room.direct || room.assistant || Boolean(room.appBot)) { return { label: chat.typingOne(title) } }
    const knownNames: string[] = [], accessibleNames: string[] = []
    for (const userId of typingUsers) {
      const openMember = room.id === snapshot.roomId ? snapshot.members?.find(m => m.userId === userId) : undefined
      const verifiedHandle = !isRemoteMatrixUser(userId, snapshot.identity?.userId) ? validMatrixHandle(handles[userId]) : undefined
      const known = appBotNames.get(userId) ?? agentNames.get(userId) ?? (openMember ? matrixPersonName(openMember.name, userId) : undefined) ??
        matrixPersonName(knownPeopleNames.get(userId), userId) ?? (verifiedHandle ? `@${verifiedHandle}` : undefined)
      if (known) { knownNames.push(known) }
      accessibleNames.push(known ?? matrixTypingPersonName(userId, { handles, members: room.id === snapshot.roomId ? snapshot.members : undefined, ownerUserId: snapshot.identity?.userId, unnamed: openRoomPeople.unnamed }))
    }
    const compactNames = knownNames.length === 0 ? undefined
      : typingUsers.length > knownNames.length && knownNames.length <= 2 ? `${knownNames.join(', ')} +${typingUsers.length - knownNames.length}`
        : formatMatrixTypingNames(knownNames, 2)
    return { label: formatMatrixTypingLabel(accessibleNames, chat, locale), names: compactNames }
  }

  const selectRoom = (roomId: string) => { closeFounderDraft(); onOpen(); void runMatrixCommand({ kind: 'select', roomId }).catch(fail) }

  const walk = (e: KeyboardEvent<HTMLElement>) => {
    const target = e.target as HTMLElement
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key) || !target.matches('[data-roster-row]')) { return }
    const rows = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('[data-roster-row]')].filter(r => !r.disabled && !r.closest('[inert], details:not([open])'))
    const i = rows.indexOf(target as HTMLButtonElement)
    const next = e.key === 'ArrowDown' ? rows[i + 1] : e.key === 'ArrowUp' ? rows[i - 1] : e.key === 'Home' ? rows[0] : rows.at(-1)
    if (next) { e.preventDefault(); next.focus() }
  }

  return (
    <nav aria-label={copy.title} className="flex flex-col gap-0.5" data-matrix-cached-roster={usingCache ? '' : undefined}
      data-matrix-roster-conversations onKeyDown={walk} ref={rosterRef}>
      <RosterMenuHost>
        {!ready && snapshot.identity && (
          <p className="px-2 py-1 text-xs text-(--atum-ink-muted)" role="status">
            {usingCache ? (snapshot.state === 'connecting' ? roster.cachedSyncing : roster.cachedUnavailable) : (snapshot.state === 'connecting' ? roster.syncing : roster.syncUnavailable)}
          </p>
        )}
        <span aria-atomic aria-live="polite" className="sr-only" data-matrix-roster-results>
          {searching ? t.atum.roster.results(totalResultCount) : ''}
        </span>
        {ready && searching && !externalSearching && totalResultCount === 0 && (
          <EmptyState className="min-h-32 px-3 text-(--atum-ink)" description={t.atum.roster.emptySearchHint} title={t.atum.roster.emptySearch} />
        )}
        {projection.requests.length > 0 && (
          <details data-matrix-requests onToggle={e => setRequestsOpen(e.currentTarget.open)} open={requestsExpanded}>
            <summary className="mx-2 my-1 flex w-fit cursor-pointer items-center gap-1.5 rounded-full bg-(--atum-attention)/12 px-2.5 py-1 text-(length:--atum-t-label) font-semibold text-(--atum-attention)">
              <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-(--atum-attention)" />
              {roster.requests(projection.requests.length)}
            </summary>
            {projection.requests.map(room => {
              const attribution = requestAttributionFor(snapshot, room.inviterId, requestAttributions.get(room.inviterId), botComms, roster.assistantRequest)
              const title = matrixChatTitle(room, { locale, untitled: t.atum.roster.untitledChat, chatOn: chat.chatOn }, now)
              return (
                <MatrixRoomRow disabled={!ready} fail={fail} key={room.id} now={now} onOpen={() => selectRoom(room.id)}
                  requestAttribution={attribution} room={room} selected={room.id === snapshot.roomId} snapshot={snapshot}
                  subtitle={!attribution ? requestInviterSubtitle(room, title, room.inviterId ? handles[room.inviterId] : undefined) : undefined} />
              )
            })}
          </details>
        )}
        {projection.groups.length > 0 && (
          <h2 className="px-2 pt-2 pb-1 text-(length:--atum-t-label) font-medium tracking-wide text-(--atum-ink-muted)">{t.atum.roster.assistants}</h2>
        )}
        {projection.groups.map(({ agent }) => {
          const name = matrixRosterAgentName(agent, t.matrixShell.assistantName)
          const allRooms = groups.get(agent.principal)!.rooms
          const projectedConversation = resolveProjectedConversation(allRooms, snapshot.identity?.userId, agent.userId)
          const legacyConversation = projectedConversation.source === 'legacy'
          const target = matrixAgentConversationRoom(allRooms, projectedConversation.main)
          const conversationRooms = legacyConversation ? allRooms : target ? [target] : []
          const here = conversationRooms.some(r => r.id === snapshot.roomId)
          const status = agentStatus(agent)
          const accessEnded = matrixAgentAccessEnded(agent, cloudAccess)
          const retryKind = matrixAgentNeedsLocalSetup(agent, cloudOnly)
            ? agentRetryKind(agent, agent.readiness ? matrixReadinessCopy(agent.readiness, undefined, { ...t.matrixShell, ...launchWords }, t.atum.startup.opening, locale).action : undefined)
            : undefined
          const statusLine = accessEnded ? matrixAgentAccessPausedLabel(locale) : matrixAgentStatusLine(agent, status, t.matrixShell, launchWords, locale, Boolean(retryKind), cloudOnly)
          const pausedHire = agent.hire?.state === 'paused' && agent.assistantId ? hireRenewCopy[locale](new Intl.NumberFormat(locale).format(agent.hire.price_protons)) : undefined
          const dot = matrixAgentDot(agent, locale, { ...t.matrixShell, ...launchWords }, t.atum.startup.opening, attentionNow)
          if (accessEnded) { dot.dot = 'off'; dot.label = matrixAgentAccessPausedLabel(locale) }
          else if (statusLine && matrixAgentAttention(agent, attentionNow).waitsOn) { dot.label = statusLine }
          const dotId = statusLine === dot.label ? undefined : `${ids}-${agent.principal}-dot`
          const agentActive = !searching && !pausedHire && !accessEnded && !retryKind && (matrixAgentWorkingRow(agent, allRooms, [], workingRooms) === 'agent' || conversationRooms.some(r => roomTypingUsers(r, snapshot).length > 0))
          const workingId = agentActive ? `matrix-agent-working-${agent.principal}` : undefined
          const badge = matrixAgentRosterBadge(conversationRooms)
          const spoken = legacyConversation ? (allRooms.find(matrixRoomHasUnread) ?? allRooms.find(r => r.preview) ?? target) : target
          const preview = spoken ? matrixRosterPreview(spoken, roster, chat.messageDeleted) : undefined
          const reachable = ready && !assistantOpening && (agent.isDefault || Boolean(target) || Boolean(agent.userId))
          const statusId = status || accessEnded ? `matrix-agent-status-${agent.principal}` : undefined
          const placeId = `${ids}-${agent.principal}-place`
          const badgeId = badge ? `matrix-agent-unread-${agent.principal}` : undefined
          const searchHandle = searching ? personHandleText(handles[agent.userId]) : undefined
          const previewId = !status && !accessEnded && (searchHandle || preview || agent.title) ? `${ids}-${agent.principal}-preview` : undefined

          return (
            <section data-matrix-agent={agent.principal} data-preview-room={spoken?.id} key={agent.principal}>
              <RosterAgentMenu agent={agent} name={name} onEditAgent={onEditAgent} ready={ready}>
                <div className="atum-row flex h-12 items-center" data-current={here || undefined}>
                  <button aria-busy={assistantOpening || undefined} aria-current={here ? 'page' : undefined}
                    aria-describedby={[dotId, !agentActive ? statusId : undefined, workingId, !agentActive ? previewId : undefined, badgeId, placeId].filter(Boolean).join(' ') || undefined}
                    aria-label={name} className="flex min-w-0 flex-1 items-center gap-2.5 self-stretch rounded-[inherit] ps-2 pe-2 text-left"
                    data-roster-row disabled={!reachable} onClick={() => {
                      if (!reachable) { return }
                      if (agent.isDefault) { void (target ? openAssistant(false, target.id) : openAssistant()) }
                      else if (target) { selectRoom(target.id) }
                      else { void openAgentChat(agent) }
                    }}
                    onKeyDown={e => {
                      if (onEditAgent && (e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'i') {
                        e.preventDefault(); onEditAgent(agent)
                      }
                    }}
                    type="button">
                    <span className="atum-agent-face relative shrink-0">
                      <MatrixProfileAvatar avatarUrl={agent.avatarUrl} brand={agent.isDefault} className={AVATAR} id={agent.principal}
                        inset mark={agent.mark} name={name} profile={agent.profile} rosterAvatar
                        scopeKey={`${snapshot.petScope ?? ''}/${snapshot.identity?.userId}/${snapshot.identity?.deviceId}`}
                        target={{ kind: 'agent', principal: agent.principal }} />
                      <MatrixAgentStatusDot dot={dot.dot} label={dot.label} />
                      {dotId && <span className="sr-only" id={dotId}>{sentence(dot.label, locale)}</span>}
                    </span>
                    <RosterAgentLines accountUserId={snapshot.identity?.userId} agent={agent}
                      at={searchHandle ? undefined : spoken?.preview?.at} badge={badge} badgeId={badgeId} now={now} placeId={placeId}
                      preview={searchHandle ?? pausedHire?.[0] ?? statusLine ?? preview ?? agent.title} previewId={statusId ?? previewId} title={name}
                      typingIndicator={agentActive ? <RosterTypingIndicator className="shrink-0" id={workingId} label={chat.typingOne(name)} /> : undefined} />
                  </button>
                  {status === 'agentUnavailable' && matrixAgentNeedsLocalSetup(agent, cloudOnly) && <AgentTryAgain agent={agent} fail={fail} />}
                  {pausedHire && (
                    <Button data-agent-hire-renew disabled={!ready || !window.atumMatrix.renewAgent} onClick={() => void window.atumMatrix.renewAgent!(agent.assistantId!).then(r => { if ('refused' in r) { void openMatrixTopUp(snapshot) } }).catch(fail)} size="sm"
                      variant="text">
                      {pausedHire[1]}
                    </Button>
                  )}
                </div>
              </RosterAgentMenu>
            </section>
          )
        })}
        {!searching && !filtered && agentActions}
        {(founder || projection.founderDraft || chatEntries.length > 0 || (!searching && !filtered && children)) && (
          <h2 className="px-2 pt-3 pb-1 text-(length:--atum-t-label) font-medium tracking-wide text-(--atum-ink-muted)">{t.atum.roster.specialists}</h2>
        )}
        {!founder && projection.founderDraft && <FounderDraftRow disabled={!ready} now={now} onOpen={() => { onOpen(); openFounderDraft() }} />}
        {founder && (
          <MatrixRoomRow adornment={<VerifiedMark tier="official" />} avatar={<FounderAvatar size={32} />} data-matrix-founder-row="true"
            disabled={!ready} emptyPreview={founderCopy.subtitle} fail={fail} name={founderCopy.name} now={now} onOpen={() => selectRoom(founder.id)}
            profile={{ label: founderCopy.viewProfile, open: openFounderProfile }} room={founder} selected={founder.id === snapshot.roomId} snapshot={snapshot}
            subtitle={searching && founderHandle ? `@${founderHandle.replace(/^@/u, '')}` : undefined} typing={roomTyping(founder, founderCopy.name)} />
        )}
        {projectionAll.founder && <LazyFounderProfileHost fail={fail} onOpenChat={onOpen} snapshot={snapshot} />}
        {chatEntries.length > 40 ? (
          <div className="relative shrink-0" ref={chatListRef} style={{ height: chatEntryVirtualizer.getTotalSize() }}>
            {chatEntryVirtualizer.getVirtualItems().map(virtualRow => {
              const entry = chatEntries[virtualRow.index]!
              const rowContent = (() => {
                if (entry.kind === 'room') {
                  const roomTitle = matrixChatTitle(entry.room, { locale, untitled: t.atum.roster.untitledChat, chatOn: chat.chatOn }, now)

                  return (
                    <MatrixRoomRow disabled={!ready} fail={fail} handle={roomHandle(entry.room)} now={now}
                      onOpen={() => selectRoom(entry.room.id)} room={entry.room} searching={searching} selected={entry.room.id === snapshot.roomId} snapshot={snapshot}
                      typing={roomTyping(entry.room, roomTitle, workingRooms.has(entry.room.id) ? workingCopy.assistantWorking : undefined)} />
                  )
                }

                const { app, room } = entry

                if (!app.bot) {
                  return (
                    <RosterAppMenu onInfo={onAppInfo ? () => onAppInfo(app) : undefined}>
                      <AppCatalogRow app={app} disabled={appDisabled(app)} locale={locale} onSelect={() => onOpenApp?.(app)}
                        pending={openingApp === app.app_id ? appWords.openingChat : undefined} selected={appSelected(app)} />
                    </RosterAppMenu>
                  )
                }

                const readable = appDisabled(app) ? appBotReadableRoom(room) : undefined
                const direct = appDisabled(app) ? undefined : appBotDirectRoom(app, room, snapshot.rooms, snapshot.identity?.userId)
                const visibleBotRoom = room && !room.appBot?.hidden ? room : undefined

                return (
                  <MatrixAppBotRow app={{ ...app, bot: app.bot }} disabled={readable ? (!ready || Boolean(openingApp)) : appDisabled(app)}
                    locale={locale} now={now} onInfo={onAppInfo ? () => onAppInfo(app) : undefined}
                    onOpen={() => { const c = readable ?? direct; if (c) { selectRoom(c.id) } else { onOpenApp?.(app) } }}
                    pending={openingApp === app.app_id ? appWords.openingChat : undefined} room={room}
                    searchHandle={searching ? handles[app.bot.user_id] ?? app.bot.handle : undefined} selected={appSelected(app)}
                    typing={Boolean(visibleBotRoom && roomTypingUsers(visibleBotRoom, snapshot).length > 0)} />
                )
              })()

              return (
                <div
                  data-index={virtualRow.index}
                  key={virtualRow.key}
                  onContextMenuCapture={() => setFocusedChat(virtualRow.index)}
                  onFocusCapture={() => setFocusedChat(virtualRow.index)}
                  ref={chatEntryVirtualizer.measureElement}
                  style={{
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    width: '100%',
                    transform: `translateY(${virtualRow.start - scrollMargin}px)`
                  }}
                >
                  {rowContent}
                </div>
              )
            })}
          </div>
        ) : (
          chatEntries.map(entry => {
            if (entry.kind === 'room') {
              const roomTitle = matrixChatTitle(entry.room, { locale, untitled: t.atum.roster.untitledChat, chatOn: chat.chatOn }, now)
              return (
                <MatrixRoomRow disabled={!ready} fail={fail} handle={roomHandle(entry.room)} key={entry.room.id} now={now}
                  onOpen={() => selectRoom(entry.room.id)} room={entry.room} searching={searching} selected={entry.room.id === snapshot.roomId} snapshot={snapshot}
                  typing={roomTyping(entry.room, roomTitle, workingRooms.has(entry.room.id) ? workingCopy.assistantWorking : undefined)} />
              )
            }
            const { app, room } = entry
            if (!app.bot) {
              return (
                <RosterAppMenu key={app.app_id} onInfo={onAppInfo ? () => onAppInfo(app) : undefined}>
                  <AppCatalogRow app={app} disabled={appDisabled(app)} locale={locale} onSelect={() => onOpenApp?.(app)}
                    pending={openingApp === app.app_id ? appWords.openingChat : undefined} selected={appSelected(app)} />
                </RosterAppMenu>
              )
            }
            const readable = appDisabled(app) ? appBotReadableRoom(room) : undefined
            const direct = appDisabled(app) ? undefined : appBotDirectRoom(app, room, snapshot.rooms, snapshot.identity?.userId)
            const visibleBotRoom = room && !room.appBot?.hidden ? room : undefined
            return (
              <MatrixAppBotRow app={{ ...app, bot: app.bot }} disabled={readable ? (!ready || Boolean(openingApp)) : appDisabled(app)}
                key={app.app_id} locale={locale} now={now} onInfo={onAppInfo ? () => onAppInfo(app) : undefined}
                onOpen={() => { const c = readable ?? direct; if (c) { selectRoom(c.id) } else { onOpenApp?.(app) } }}
                pending={openingApp === app.app_id ? appWords.openingChat : undefined} room={room}
                searchHandle={searching ? handles[app.bot.user_id] ?? app.bot.handle : undefined} selected={appSelected(app)}
                typing={Boolean(visibleBotRoom && roomTypingUsers(visibleBotRoom, snapshot).length > 0)} />
            )
          })
        )}
        {!searching && !filtered && children}
      </RosterMenuHost>
    </nav>
  )
}
