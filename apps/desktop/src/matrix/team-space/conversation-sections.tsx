import { type ReactNode, useEffect, useId, useState } from 'react'

import { Button } from '@/components/ui/button'
import { Tip } from '@/components/ui/tooltip'
import { Plus, UserCircle } from '@/lib/icons'

import type { DesktopLocale } from '../../../shared/desktop-locale'
import type { MatrixRoom } from '../../../shared/matrix'
import type { MatrixNotesSelfScopeSnapshot } from '../../../shared/matrix-notes-self'
import { useChatCopy } from '../chat-copy'
import { CompanyAIAvatar } from '../company-ai-status'
import { companyRoomBadge } from '../company-chrome'
import { MatrixTeammateAvatar } from '../member-avatar'
import { RosterBadge } from '../roster-badge'
import { roomTypingUsers } from '../roster-working'
import { TeamSpaceSidebarRow, TeamSpaceSidebarSection } from '../team-space-sidebar'
import { RosterTypingIndicator } from '../typing-indicator'

import { CompanyBotAvatar } from './company-bot-avatar'
import { useCompanyBot } from './company-bot-store'
import { ConversationGroupAvatar } from './conversation-chrome'
import { useTeamSpaceCopy } from './copy'
import { type CompanyPrivateCosRowStatus, companyPrivateCosRowStatus, type CompanyPrivateCosState } from './private-cos-store'
import type { TeamSpaceRowChrome, TeamSpaceSectionChrome } from './sidebar-categories'
import { type CompanyConversationView, conversationPeople, conversationTitle } from './views'

const BOT_DM_STATUS_COPY: Record<DesktopLocale, { paused: string; notAvailable: string; retry: string }> = {
  vi: { paused: 'Đã tạm dừng', notAvailable: 'Chưa sẵn sàng', retry: 'Thử lại' },
  en: { paused: 'Paused', notAvailable: 'Not available yet', retry: 'Retry' },
  ja: { paused: '一時停止中', notAvailable: 'まだ利用できません', retry: '再試行' },
  zh: { paused: '已暂停', notAvailable: '暂不可用', retry: '重试' },
  'zh-hant': { paused: '已暫停', notAvailable: '暫不可用', retry: '重試' }
}

export interface ConversationSectionProps {
  conversations: readonly CompanyConversationView[]
  rooms: readonly MatrixRoom[]
  selfMemberRef?: string
  activeRoomId?: string | null
  showingOverview: boolean
  openingRoomId?: string
  busy: boolean
  loading: boolean
  failed: boolean
  onOpen(view: CompanyConversationView): void
  notesSelf?: MatrixNotesSelfScopeSnapshot
  notesSelfAvatar?: ReactNode
  notesAccountKey?: string
  onOpenNotesSelf?: () => Promise<void>
  privateCos?: CompanyPrivateCosState
  privateCosStatus?: CompanyPrivateCosRowStatus
  privateCosAccountKey?: string
  companyBot?: { accountKey: string; companyId: string }
  onOpenPrivateCos?: () => Promise<void>
  onRetryPrivateCos?: () => Promise<void>
  onNew?: () => void
  query?: string
  categorized?: {
    section: TeamSpaceSectionChrome
    row(roomId: string): TeamSpaceRowChrome | undefined
  }
}

export interface ConversationSidebarRowProps {
  view: CompanyConversationView
  room?: MatrixRoom
  title: string
  selfMemberRef?: string
  selected: boolean
  busy: boolean
  onOpen(view: CompanyConversationView): void
  chrome?: TeamSpaceRowChrome
}

export function ConversationSidebarRow({ busy, chrome, onOpen, room, selected, selfMemberRef, title, view }: ConversationSidebarRowProps) {
  const { company, team } = useTeamSpaceCopy()
  const chat = useChatCopy()
  const typingId = useId()
  const ready = view.room.state === 'ready'
  const badge = room ? companyRoomBadge(room) : null
  const typingUsers = ready ? roomTypingUsers(room) : []
  const people = conversationPeople(view, selfMemberRef)
  const first = people[0]

  const icon = view.kind === 'dm' && first ? (
    <MatrixTeammateAvatar className="size-5 text-[0.625rem] leading-none"
      name={first.displayName ?? first.handle ?? company.someone} person={first} />
  ) : (
    <ConversationGroupAvatar people={people} small />
  )

  const typingIndicator =
    ready && view.state !== 'read_only' && view.state !== 'provisioning' && typingUsers.length > 0 ? (
      <RosterTypingIndicator
        id={typingId}
        label={view.kind === 'dm' ? chat.typingOne(title) : typingUsers.length === 1 ? chat.typingOne(company.someone) : chat.typingMany}
      />
    ) : undefined

  const trailing =
    view.state === 'read_only'
      ? team.conversationReadOnlyTag
      : !ready || view.state === 'provisioning'
        ? team.conversationSettingUp
        : typingIndicator && badge
          ? (<span className="inline-flex items-center gap-1.5">{typingIndicator}<RosterBadge badge={badge} /></span>)
          : typingIndicator ?? (badge ? <RosterBadge badge={badge} /> : undefined)

  return (
    <div data-conversation-kind={view.kind} data-conversation-state={view.state} data-matrix-company-conversation-row>
      <TeamSpaceSidebarRow
        ariaLabel={ready ? team.openConversation(title) : undefined}
        describedBy={typingIndicator ? typingId : undefined}
        disabled={!ready || (view.hidden && busy)}
        dragRoomId={ready && !view.hidden ? chrome?.dragRoomId : undefined}
        icon={icon}
        label={title}
        menu={ready && !view.hidden ? chrome?.menu : undefined}
        muted={Boolean(room?.muted)}
        onDropRoom={view.hidden ? undefined : chrome?.onDropRoom}
        onSelect={() => onOpen(view)}
        selected={selected}
        trailing={trailing}
        unread={badge !== null}
      />
    </div>
  )
}

const byRecent = (rooms: Map<string, MatrixRoom>) => (view: CompanyConversationView) =>
  view.room.state === 'ready' ? (rooms.get(view.room.roomId)?.lastActiveAt ?? 0) : 0

export function ConversationSections({
  activeRoomId,
  busy,
  categorized,
  companyBot,
  conversations,
  failed,
  loading,
  notesAccountKey = '',
  notesSelf,
  notesSelfAvatar,
  privateCos,
  privateCosAccountKey = '',
  privateCosStatus,
  onNew,
  onOpenNotesSelf,
  onOpenPrivateCos,
  onRetryPrivateCos,
  onOpen,
  query = '',
  rooms,
  selfMemberRef,
  showingOverview
}: ConversationSectionProps) {
  const { company, locale, team } = useTeamSpaceCopy()
  const chat = useChatCopy()
  const statusCopy = BOT_DM_STATUS_COPY[locale]
  const bot = useCompanyBot(companyBot?.accountKey ?? '', companyBot?.companyId)
  const botLabel = bot.name
  const [openingNotes, setOpeningNotes] = useState(false)
  const [notesError, setNotesError] = useState(false)
  const [openingBot, setOpeningBot] = useState(false)
  const [botError, setBotError] = useState(false)

  useEffect(() => { setOpeningNotes(false); setNotesError(false) }, [notesAccountKey])
  useEffect(() => { setOpeningBot(false); setBotError(false) }, [privateCosAccountKey])

  const roomsById = new Map(rooms.map(r => [r.id, r]))
  const recent = byRecent(roomsById)
  const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })
  const titleOf = (v: CompanyConversationView) => conversationTitle(v, selfMemberRef, company.someone)
  const sorted = [...conversations].sort((a, b) => recent(b) - recent(a) || collator.compare(titleOf(a), titleOf(b)))

  const needle = query.trim().toLocaleLowerCase()
  const notesShown = !needle || [team.you, team.personalNotes].some(v => v.toLocaleLowerCase().includes(needle))

  const chiefStatus = privateCosStatus ?? (privateCos ? companyPrivateCosRowStatus(privateCos, undefined) : undefined)
  const chiefRetry = chiefStatus === 'not_available' || chiefStatus === 'paused'
  // S5: retire legacy "Setting up…" flicker; only surface honest paused/unavailable state.
  const chiefLine = chiefStatus === 'paused' ? statusCopy.paused : chiefStatus === 'not_available' ? statusCopy.notAvailable : undefined
  const chiefAction = chiefRetry
    ? onRetryPrivateCos ?? onOpenPrivateCos
    : chiefStatus === 'ready' || privateCos ? onOpenPrivateCos : undefined
  const botRowShown = Boolean(chiefStatus && (!needle || botLabel.toLocaleLowerCase().includes(needle) || chiefLine?.toLocaleLowerCase().includes(needle)))

  const roomIdOf = (v: CompanyConversationView) => v.room.state === 'ready' ? v.room.roomId : undefined
  const shownAt = new Map(categorized?.section.shown.map((id, i) => [id, i]))
  const searched = sorted.filter(v => !v.hidden && (!needle || titleOf(v).toLocaleLowerCase().includes(needle)))
  const shown = categorized
    ? [
        ...searched.filter(v => shownAt.has(roomIdOf(v) ?? '')).sort((a, b) => shownAt.get(roomIdOf(a)!)! - shownAt.get(roomIdOf(b)!)!),
        ...(categorized.section.open ? searched.filter(v => !roomIdOf(v)) : [])
      ]
    : searched
  const hidden = sorted.filter(v => v.hidden)
  const sectionOpen = categorized?.section.open ?? true
  const privateCosRoom = privateCos?.view.state === 'ready' ? roomsById.get(privateCos.view.binding.roomId) : undefined
  const botTyping = roomTypingUsers(privateCosRoom).length > 0
  const botTypingId = useId()

  const row = (view: CompanyConversationView) => {
    const id = roomIdOf(view)
    return (
      <ConversationSidebarRow
        busy={busy}
        chrome={id ? categorized?.row(id) : undefined}
        key={view.id}
        onOpen={onOpen}
        room={id ? roomsById.get(id) : undefined}
        selected={Boolean(id && id === activeRoomId && !showingOverview)}
        selfMemberRef={selfMemberRef}
        title={titleOf(view)}
        view={view}
      />
    )
  }

  return (
    <div data-matrix-company-conversations>
      <TeamSpaceSidebarSection
        action={onNew ? (
          <Tip label={team.newMessage}>
            <Button aria-label={team.newMessage} data-matrix-company-new-message disabled={busy} onClick={onNew} size="icon-xs" variant="ghost">
              <Plus aria-hidden />
            </Button>
          </Tip>
        ) : undefined}
        keepContent={Boolean(categorized)}
        menu={categorized?.section.menu}
        onDropRoom={categorized?.section.onDropRoom}
        onOpenChange={categorized?.section.onOpenChange}
        open={categorized?.section.open}
        title={team.directMessages}
      >
        {notesShown && (sectionOpen || (notesSelf?.state === 'ready' && notesSelf.roomId === activeRoomId)) && (
          <div data-matrix-company-notes-self-row>
            <TeamSpaceSidebarRow
              ariaLabel={team.personalNotes}
              disabled={!onOpenNotesSelf || openingNotes}
              icon={notesSelfAvatar ?? (
                <span className="grid size-5 place-items-center rounded-(--atum-r-avatar) bg-(--atum-sunk) text-(--atum-ink-muted)">
                  <UserCircle aria-hidden className="size-3.5" />
                </span>
              )}
              label={team.you}
              onSelect={() => {
                if (!onOpenNotesSelf || openingNotes) { return }
                setOpeningNotes(true); setNotesError(false)
                void onOpenNotesSelf().catch(() => setNotesError(true)).finally(() => setOpeningNotes(false))
              }}
              selected={notesSelf?.state === 'ready' && notesSelf.roomId === activeRoomId && !showingOverview}
              trailing={openingNotes ? team.working : undefined}
            />
            {notesError && <p className="px-8 py-1 text-xs text-destructive" data-matrix-company-notes-error role="alert">{team.conversationOpenFailed}</p>}
          </div>
        )}
        {botRowShown && (sectionOpen || (privateCos?.view.state === 'ready' && privateCos.view.binding.roomId === activeRoomId)) && (
          <div data-company-private-cos-row data-company-private-cos-state={chiefStatus}>
            <TeamSpaceSidebarRow
              ariaLabel={chiefRetry && chiefAction ? `${botLabel} · ${statusCopy.retry}` : botLabel}
              describedBy={!chiefLine && botTyping ? botTypingId : undefined}
              disabled={!chiefAction || openingBot}
              icon={companyBot ? (
                <CompanyBotAvatar agentUserId={bot.agentUserId} avatarMxc={bot.avatarMxc} className="size-5 text-[0.625rem] leading-none"
                  companyId={companyBot.companyId} localPortrait={bot.localPortrait} name={botLabel} />
              ) : (
                <CompanyAIAvatar className="size-5 text-[0.625rem] leading-none" name={botLabel}
                  principal={!privateCos ? privateCosAccountKey : 'binding' in privateCos.view ? privateCos.view.binding.agentPrincipal : privateCos.view.pair.membershipIncarnation} />
              )}
              label={botLabel}
              onSelect={() => {
                if (!chiefAction || openingBot) { return }
                setOpeningBot(true); setBotError(false)
                void chiefAction().catch(() => setBotError(true)).finally(() => setOpeningBot(false))
              }}
              selected={privateCos?.view.state === 'ready' && privateCos.view.binding.roomId === activeRoomId && !showingOverview}
              trailing={chiefLine ?? (botTyping ? <RosterTypingIndicator id={botTypingId} label={chat.typingOne(botLabel)} /> : undefined)}
            />
            {botError && <p className="px-8 py-1 text-xs text-destructive" data-company-private-cos-error role="alert">{team.conversationOpenFailed}</p>}
          </div>
        )}
        {shown.map(row)}
        {loading && shown.length === 0 && <p className="px-2 py-1 text-xs text-(--atum-ink-muted)" role="status">{team.conversationsLoading}</p>}
        {failed && <p className="px-2 py-1 text-xs text-destructive" role="alert">{team.conversationsFailed}</p>}
      </TeamSpaceSidebarSection>
      {hidden.length > 0 && (
        <div data-matrix-company-conversations-hidden>
          <TeamSpaceSidebarSection defaultOpen={false} title={team.hiddenConversations}>
            {hidden.map(row)}
          </TeamSpaceSidebarSection>
        </div>
      )}
    </div>
  )
}
