import { type ReactNode, useEffect, useState } from 'react'

import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { ContextMenuItem, ContextMenuSeparator } from '@/components/ui/context-menu'
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { NoticeBand } from '@/components/ui/error-state'
import { Input } from '@/components/ui/input'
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

import { MATRIX_CHAT_TITLE_MAX, type MatrixRoom, type MatrixSnapshot } from '../../shared/matrix'

import { useChatCopy } from './chat-copy'
import { focusDialogField, MatrixDialogHeader } from './dialog-header'
import { MatrixRoomNotificationMenu } from './notification-level-menu'
import { MatrixReportDialog } from './report-dialog'
import { MATRIX_PIN_LIMIT } from './room-navigation'
import { lowPriorityEligible, personalChatActions, personalGroupDetails, reportablePerson } from './roster-model'
import { runMatrixCommand } from './text-document-actions'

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

export function MatrixRenameChat({ current, onOpenChange, open, roomId, shared = false }: {
  current: string; onOpenChange(open: boolean): void; open: boolean; roomId: string; shared?: boolean
}) {
  const chat = useChatCopy()
  const { t } = useI18n()
  const [name, setName] = useState(current)
  const [pending, setPending] = useState(false)
  const [failed, setFailed] = useState(false)
  useEffect(() => { if (open) { setName(current); setFailed(false) } }, [current, open])
  const empty = shared && !name.trim()
  const save = () => {
    if (pending || empty) { return }
    setPending(true); setFailed(false)
    void runMatrixCommand(shared ? { kind: 'groupName', roomId, name: name.trim() } : { kind: 'chatTitle', roomId, title: name.trim() })
      .then(() => onOpenChange(false))
      .catch(() => setFailed(true))
      .finally(() => setPending(false))
  }
  return (
    <Dialog onOpenChange={v => !pending && onOpenChange(v)} open={open}>
      <DialogContent aria-describedby={undefined} className="atum-sheet max-w-sm" data-matrix-rename onOpenAutoFocus={focusDialogField} showCloseButton={false}>
        <MatrixDialogHeader description={shared ? chat.renameGroupHelp : chat.renameHelp} title={shared ? chat.renameGroupTitle : chat.renameTitle} />
        <form id={`matrix-rename-${roomId}`} onSubmit={e => { e.preventDefault(); save() }}>
          <Input aria-label={chat.renameLabel} className="atum-input" disabled={pending} maxLength={MATRIX_CHAT_TITLE_MAX}
            onChange={e => setName(e.target.value)} onFocus={e => e.currentTarget.select()} value={name} />
        </form>
        {failed && <NoticeBand className="mt-3" role="alert" tone="failure">{chat.errorGeneric}</NoticeBand>}
        <DialogFooter>
          <Button disabled={pending} onClick={() => onOpenChange(false)} type="button" variant="ghost">{t.common.cancel}</Button>
          <Button disabled={pending || empty} form={`matrix-rename-${roomId}`} type="submit">{chat.save}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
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

export function MatrixRoomEndConfirmDialog({
  ending,
  onClose,
  onCloseAutoFocus
}: {
  ending: { open: boolean; roomId: string; kind: 'delete' | 'leave' | 'block'; userId?: string } | null
  onClose(): void
  onCloseAutoFocus?: (event: Event) => void
}) {
  const chat = useChatCopy()
  const [title, description, confirmLabel] = ending?.kind === 'block'
    ? [chat.blockPersonTitle, chat.blockPersonBody, chat.blockPerson]
    : ending?.kind === 'leave'
      ? [chat.leaveTitle, chat.leaveBody, chat.leave]
      : [chat.deleteChatTitle, chat.deleteChatBody, chat.delete]

  return (
    <ConfirmDialog
      cancelLabel={chat.cancel}
      confirmLabel={confirmLabel}
      description={description}
      destructive
      onClose={onClose}
      onCloseAutoFocus={onCloseAutoFocus}
      onConfirm={async () => {
        if (!ending) { return }
        try {
          await runMatrixCommand(ending.kind === 'block' ? { kind: 'ignore', userId: ending.userId!, ignored: true } : { kind: 'forget', roomId: ending.roomId })
        } catch { throw new Error(chat.errorGeneric) }
      }}
      open={Boolean(ending?.open)}
      title={title}
    />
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
  const [ending, setEnding] = useState<{ open: boolean; roomId: string; kind: 'delete' | 'leave' | 'block'; userId?: string }>({ open: false, roomId: room.id, kind: 'delete' })
  const [reporting, setReporting] = useState({ open: false, roomId: room.id, userId: '' })
  const low = useRoomFlag(Boolean(room.lowPriority))
  const mute = useRoomFlag(Boolean(room.muted))
  const ready = snapshot.state === 'ready'
  const actions = personalChatActions(room, snapshot)
  const blocked = Boolean(actions.person && snapshot.ignoredUsers?.includes(actions.person))
  const reportable = reportablePerson(room, snapshot, actions.person)
  const lowable = lowPriorityEligible(room, snapshot)

  const dialogs = (
    <>
      <MatrixReportDialog body={chat.reportPersonBody} onOpenChange={v => setReporting(p => ({ ...p, open: v }))}
        onReport={reason => runMatrixCommand({ kind: 'reportUser', roomId: reporting.roomId, userId: reporting.userId, ...(reason ? { reason } : {}) })}
        open={reporting.open} title={chat.reportPersonTitle} />
      <MatrixRoomEndConfirmDialog ending={ending} onClose={() => setEnding(p => ({ ...p, open: false }))} />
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
  const [renaming, setRenaming] = useState({ open: false, roomId: room.id, current: '', shared: false })
  const { confirm, dialogs, report } = useMatrixChatActions(room, snapshot, fail)
  const flags = useRoomMenuFlags(room, (room.unreadNotifications ?? 0) > 0 || Boolean(room.markedUnread))
  const markable = variant === 'row' && (flags.unread.value || room.id !== snapshot.roomId)
  const label = variant === 'row' ? chat.agentOptions(title) : chat.conversationOptions

  if (room.membership !== 'join') { return null }

  return (
    <>
      <DropdownMenu onOpenChange={setOpen} open={open}>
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
            notifications={<MatrixRoomNotificationMenu fail={fail} room={room} snapshot={snapshot} />}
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
      <MatrixRenameChat current={renaming.current} onOpenChange={v => setRenaming(p => ({ ...p, open: v }))} open={renaming.open} roomId={renaming.roomId} shared={renaming.shared} />
      {dialogs}
    </>
  )
}
