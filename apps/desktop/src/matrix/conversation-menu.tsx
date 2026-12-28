import { lazy, type ReactNode, Suspense, useEffect, useState } from 'react'

import { ContextMenuItem, ContextMenuSeparator } from '@/components/ui/context-menu'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { Tip } from '@/components/ui/tooltip'
import { useI18n } from '@/i18n'
import {
  ArrowDown,
  ArrowUp,
  Bell,
  BellOff,
  Eye,
  Flag,
  LogOut,
  Mail,
  MailOpened,
  MoreHorizontal,
  Palette,
  Pencil,
  Pin,
  PinOff,
  SlidersHorizontal,
  Trash2,
  UserCircle,
  Users
} from '@/lib/icons-core'

import type { MatrixRoom, MatrixSnapshot } from '../../shared/matrix'

import { useChatCopy } from './chat-copy'
import { MATRIX_PIN_LIMIT } from './room-navigation'
import { lowPriorityEligible, personalChatActions, personalGroupDetails, reportablePerson } from './roster-model'
import { runMatrixCommand } from './text-document-actions'

const LazyMatrixRoomNotificationMenu = lazy(() =>
  import('./notification-level-menu').then(module => ({ default: module.MatrixRoomNotificationMenu }))
)
const LazyMatrixReportDialog = lazy(() =>
  import('./report-dialog').then(module => ({ default: module.MatrixReportDialog }))
)
const LazyMatrixRenameChat = lazy(() =>
  import('./conversation-dialogs').then(module => ({ default: module.MatrixRenameChat }))
)
const LazyMatrixRoomEndConfirmDialog = lazy(() =>
  import('./conversation-dialogs').then(module => ({ default: module.MatrixRoomEndConfirmDialog }))
)

export function useRoomFlag(synced: boolean) {
  const [pending, setPending] = useState<{ value: boolean; saved: boolean } | null>(null)
  useEffect(() => {
    if (!pending?.saved) { return }
    if (synced === pending.value) { setPending(null); return }
    const timer = setTimeout(() => setPending(null), 5000)
    return () => clearTimeout(timer)
  }, [pending, synced])
  return {
    value: pending?.value ?? synced,
    busy: pending !== null,
    change(value: boolean, write: () => Promise<unknown>, fail: (cause?: unknown) => void) {
      setPending({ value, saved: false })
      void write().then(() => setPending(c => c && { ...c, saved: true }), cause => { setPending(null); fail(cause) })
    }
  }
}

export function MatrixChatAwarenessDisclosure({ encrypted }: { encrypted: boolean }) {
  const { t } = useI18n()
  const copy = t.atum.awareness.roomInfo
  return (
    <DropdownMenuLabel className="max-w-80 whitespace-normal px-2 py-1.5 font-normal" data-matrix-chat-awareness={encrypted ? 'metadata-only' : 'messages-readable'}>
      <span className="flex items-center gap-2 font-medium text-foreground">
        <Eye aria-hidden className="size-3.5 shrink-0 text-(--ui-text-tertiary)" />{copy.title}
      </span>
      <span className="mt-1 block pl-[1.375rem] text-[0.6875rem] leading-snug text-(--ui-text-tertiary)">
        {encrypted ? copy.encrypted : copy.plain}
      </span>
    </DropdownMenuLabel>
  )
}

const ROOM_MENU_SURFACES = {
  dropdown: { Item: DropdownMenuItem, Separator: DropdownMenuSeparator },
  context: { Item: ContextMenuItem, Separator: ContextMenuSeparator }
} as const

export function useRoomMenuFlags(room: MatrixRoom, unreadSynced: boolean) {
  return {
    low: useRoomFlag(Boolean(room.lowPriority)),
    mute: useRoomFlag(Boolean(room.muted)),
    pin: useRoomFlag(Boolean(room.favourite)),
    unread: useRoomFlag(unreadSynced)
  }
}

export function MatrixRoomCommonMenuItems({
  fail,
  flags,
  markable,
  notifications,
  onBackground,
  onEnd,
  onRename,
  onReport,
  room,
  snapshot,
  surface
}: {
  fail(cause?: unknown): void
  flags: ReturnType<typeof useRoomMenuFlags>
  markable: boolean
  notifications?: ReactNode
  onBackground?: () => void
  onEnd(kind: 'delete' | 'leave' | 'block', userId?: string): void
  onRename(shared: boolean): void
  onReport(userId: string): void
  room: MatrixRoom
  snapshot: MatrixSnapshot
  surface: keyof typeof ROOM_MENU_SURFACES
}) {
  const chat = useChatCopy()
  const { t } = useI18n()
  const { Item, Separator } = ROOM_MENU_SURFACES[surface]
  const { low, mute, pin, unread } = flags
  const ready = snapshot.state === 'ready'
  const pinLimited = !pin.value && snapshot.rooms.filter(v => v.membership === 'join' && v.favourite).length >= MATRIX_PIN_LIMIT
  const actions = personalChatActions(room, snapshot)
  const blocked = Boolean(actions.person && snapshot.ignoredUsers?.includes(actions.person))
  const reportable = reportablePerson(room, snapshot, actions.person)
  const lowable = lowPriorityEligible(room, snapshot)
  const sharedName = Boolean(personalGroupDetails(room, snapshot)?.name)
  const PersonIcon = surface === 'context' ? UserCircle : Users

  return (
    <>
      {markable && (
        <Item data-matrix-mark-unread={unread.value ? 'read' : 'unread'} disabled={!ready || unread.busy}
          onSelect={() => unread.change(!unread.value, () => runMatrixCommand({ kind: 'markUnread', roomId: room.id, unread: !unread.value }), fail)}>
          {unread.value ? <MailOpened aria-hidden /> : <Mail aria-hidden />}{unread.value ? chat.markRead : chat.markUnread}
        </Item>
      )}
      <Item disabled={!ready} onSelect={() => onRename(sharedName)}>
        <Pencil aria-hidden />{chat.rename}
      </Item>
      <Item disabled={!ready || pin.busy || pinLimited}
        onSelect={() => pin.change(!pin.value, () => runMatrixCommand({ kind: 'favourite', roomId: room.id, favourite: !pin.value }), fail)}>
        {pin.value ? <PinOff aria-hidden /> : <Pin aria-hidden />}{pinLimited ? t.atum.roster.pinLimit : pin.value ? chat.unpin : chat.pin}
      </Item>
      {lowable && (
        <Item data-matrix-low-priority={low.value ? 'remove' : 'mark'} disabled={!ready || low.busy}
          onSelect={() => low.change(!low.value, () => runMatrixCommand({ kind: 'lowPriority', roomId: room.id, lowPriority: !low.value }), fail)}>
          {low.value ? <ArrowUp aria-hidden /> : <ArrowDown aria-hidden />}{low.value ? chat.removeLowPriority : chat.lowPriority}
        </Item>
      )}
      {notifications ?? (
        <Item disabled={!ready || mute.busy}
          onSelect={() => mute.change(!mute.value, () => runMatrixCommand({ kind: 'mute', roomId: room.id, muted: !mute.value }), fail)}>
          {mute.value ? <Bell aria-hidden /> : <BellOff aria-hidden />}{mute.value ? chat.unmute : chat.mute}
        </Item>
      )}
      {onBackground && <Item onSelect={onBackground}><Palette aria-hidden />{chat.background}</Item>}
      {reportable && actions.person && (
        <Item data-matrix-report-person disabled={!ready} onSelect={() => onReport(actions.person!)}>
          <Flag aria-hidden />{chat.reportPerson}
        </Item>
      )}
      {actions.person && (
        <Item disabled={!ready} onSelect={() => {
          if (blocked) { void runMatrixCommand({ kind: 'ignore', userId: actions.person!, ignored: false }).catch(fail) }
          else { onEnd('block', actions.person) }
        }} variant="destructive">
          <PersonIcon aria-hidden />{blocked ? chat.unblockPerson : chat.blockPerson}
        </Item>
      )}
      {actions.end && <Separator />}
      {actions.end === 'leave' && <Item disabled={!ready} onSelect={() => onEnd('leave')} variant="destructive"><LogOut aria-hidden />{chat.leave}</Item>}
      {actions.end === 'delete' && <Item disabled={!ready} onSelect={() => onEnd('delete')} variant="destructive"><Trash2 aria-hidden />{chat.deleteChat}</Item>}
    </>
  )
}

export function useMatrixChatActions(room: MatrixRoom, snapshot: MatrixSnapshot, fail: (cause?: unknown) => void) {
  const chat = useChatCopy()
  const [ending, setEnding] = useState<{ open: boolean; roomId: string; kind: 'delete' | 'leave' | 'block'; userId?: string } | null>(null)
  const [reporting, setReporting] = useState<{ open: boolean; roomId: string; userId: string } | null>(null)
  const low = useRoomFlag(Boolean(room.lowPriority))
  const mute = useRoomFlag(Boolean(room.muted))
  const ready = snapshot.state === 'ready'
  const actions = personalChatActions(room, snapshot)
  const blocked = Boolean(actions.person && snapshot.ignoredUsers?.includes(actions.person))
  const reportable = reportablePerson(room, snapshot, actions.person)
  const lowable = lowPriorityEligible(room, snapshot)

  const dialogs = (
    <>
      {reporting && (
        <Suspense fallback={null}>
          <LazyMatrixReportDialog body={chat.reportPersonBody} onOpenChange={v => setReporting(p => p && { ...p, open: v })}
            onReport={reason => runMatrixCommand({ kind: 'reportUser', roomId: reporting.roomId, userId: reporting.userId, ...(reason ? { reason } : {}) })}
            open={reporting.open} title={chat.reportPersonTitle} />
        </Suspense>
      )}
      {ending && (
        <Suspense fallback={null}>
          <LazyMatrixRoomEndConfirmDialog ending={ending} onClose={() => setEnding(p => p && { ...p, open: false })} />
        </Suspense>
      )}
    </>
  )

  return {
    actions, blocked, dialogs, lowable, ready, reportable,
    confirm: (kind: 'delete' | 'leave' | 'block') => setEnding({ open: true, roomId: room.id, kind, userId: actions.person }),
    low: { ...low, toggle: () => low.change(!low.value, () => runMatrixCommand({ kind: 'lowPriority', roomId: room.id, lowPriority: !low.value }), fail) },
    mute: { ...mute, toggle: () => mute.change(!mute.value, () => runMatrixCommand({ kind: 'mute', roomId: room.id, muted: !mute.value }), fail) },
    report: () => { if (actions.person) { setReporting({ open: true, roomId: room.id, userId: actions.person }) } },
    unblock: () => void runMatrixCommand({ kind: 'ignore', userId: actions.person!, ignored: false }).catch(fail)
  }
}

interface MatrixChatMenuProps {
  fail(cause?: unknown): void
  onBackground?: () => void
  onMembers?: () => void
  onReplySettings?: () => void
  room: MatrixRoom
  snapshot: MatrixSnapshot
  title: string
  variant?: 'header' | 'row'
}

export function MatrixChatMenu(props: MatrixChatMenuProps) {
  return <MatrixChatMenuFor key={props.room.id} {...props} />
}

function MatrixChatMenuFor({ fail, onBackground, onMembers, onReplySettings, room, snapshot, title, variant = 'header' }: MatrixChatMenuProps) {
  const chat = useChatCopy()
  const [open, setOpen] = useState(false)
  const [openedOnce, setOpenedOnce] = useState(false)
  const [renaming, setRenaming] = useState<{ open: boolean; roomId: string; current: string; shared: boolean } | null>(null)
  const { confirm, dialogs, report } = useMatrixChatActions(room, snapshot, fail)
  const flags = useRoomMenuFlags(room, (room.unreadNotifications ?? 0) > 0 || Boolean(room.markedUnread))
  const markable = variant === 'row' && (flags.unread.value || room.id !== snapshot.roomId)
  const label = variant === 'row' ? chat.agentOptions(title) : chat.conversationOptions

  if (room.membership !== 'join') { return null }

  const handleOpenChange = (next: boolean) => {
    if (next) { setOpenedOnce(true) }
    setOpen(next)
  }

  return (
    <>
      <DropdownMenu onOpenChange={handleOpenChange} open={open}>
        <Tip label={label}>
          <DropdownMenuTrigger asChild>
            <button aria-label={label} className="atum-icon-btn size-7 shrink-0" data-matrix-chat-menu={variant} type="button">
              <MoreHorizontal aria-hidden className="size-4" />
            </button>
          </DropdownMenuTrigger>
        </Tip>
        <DropdownMenuContent align="end" className="min-w-52">
          {onReplySettings && <DropdownMenuItem onSelect={onReplySettings}><SlidersHorizontal aria-hidden />{chat.replySettings}</DropdownMenuItem>}
          {onMembers && <DropdownMenuItem onSelect={onMembers}><Users aria-hidden />{chat.members}</DropdownMenuItem>}
          <MatrixChatAwarenessDisclosure encrypted={room.encrypted} />
          <DropdownMenuSeparator />
          <MatrixRoomCommonMenuItems
            fail={fail}
            flags={flags}
            markable={markable}
            notifications={
              openedOnce || open ? (
                <Suspense fallback={null}>
                  <LazyMatrixRoomNotificationMenu fail={fail} room={room} snapshot={snapshot} />
                </Suspense>
              ) : null
            }
            onBackground={onBackground}
            onEnd={kind => confirm(kind)}
            onRename={shared => setRenaming({ open: true, roomId: room.id, current: room.title ?? title, shared })}
            onReport={report}
            room={room}
            snapshot={snapshot}
            surface="dropdown"
          />
        </DropdownMenuContent>
      </DropdownMenu>
      {renaming && (
        <Suspense fallback={null}>
          <LazyMatrixRenameChat current={renaming.current} onOpenChange={v => setRenaming(p => p && { ...p, open: v })} open={renaming.open} roomId={renaming.roomId} shared={renaming.shared} />
        </Suspense>
      )}
      {dialogs}
    </>
  )
}
