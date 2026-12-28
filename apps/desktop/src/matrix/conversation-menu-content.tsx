import { lazy, type ReactNode, Suspense, useState } from 'react'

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
} from '@/lib/icons'

import type { MatrixRoom, MatrixSnapshot } from '../../shared/matrix'

import { useChatCopy } from './chat-copy'
import type { useRoomMenuFlags } from './conversation-menu'
import { MATRIX_PIN_LIMIT } from './room-navigation'
import { lowPriorityEligible, personalChatActions, personalGroupDetails, reportablePerson } from './roster-model'
import { runMatrixCommand } from './text-document-actions'

const LazyMatrixRoomNotificationMenu = lazy(() =>
  import('./notification-level-menu').then(module => ({ default: module.MatrixRoomNotificationMenu }))
)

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

export function MatrixChatMenuDropdown({
  confirm,
  fail,
  flags,
  initialOpen,
  label,
  markable,
  onBackground,
  onMembers,
  onRename,
  onReplySettings,
  report,
  room,
  snapshot,
  variant
}: {
  confirm(kind: 'delete' | 'leave' | 'block'): void
  fail(cause?: unknown): void
  flags: ReturnType<typeof useRoomMenuFlags>
  initialOpen: boolean
  label: string
  markable: boolean
  onBackground?: () => void
  onMembers?: () => void
  onRename(shared: boolean): void
  onReplySettings?: () => void
  report(): void
  room: MatrixRoom
  snapshot: MatrixSnapshot
  variant: 'header' | 'row'
}) {
  const chat = useChatCopy()
  const [open, setOpen] = useState(initialOpen)
  const [openedOnce, setOpenedOnce] = useState(initialOpen)

  const handleOpenChange = (next: boolean) => {
    if (next) { setOpenedOnce(true) }
    setOpen(next)
  }

  return (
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
          onRename={onRename}
          onReport={report}
          room={room}
          snapshot={snapshot}
          surface="dropdown"
        />
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
