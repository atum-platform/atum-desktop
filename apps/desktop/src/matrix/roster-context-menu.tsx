import { createContext, type ReactElement, type ReactNode, useContext, useRef, useState } from 'react'

import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuTrigger } from '@/components/ui/context-menu'
import { useI18n } from '@/i18n'
import { ArrowDown, ArrowUp, Bell, BellOff, Flag, Info, LogOut, Mail, MailOpened, Pencil, Pin, PinOff, Trash2, UserCircle } from '@/lib/icons'

import type { MatrixAgentView, MatrixRoom, MatrixSnapshot } from '../../shared/matrix'
import { isAssistantNameLocked } from '../../shared/matrix-assistant-name'

import { RetireAgent } from './agent-roster'
import { useAssistantCardCopy } from './assistant-card/copy'
import { useChatCopy } from './chat-copy'
import { MatrixRenameChat, useRoomFlag } from './conversation-menu'
import { MatrixReportDialog } from './report-dialog'
import { MATRIX_PIN_LIMIT } from './room-navigation'
import { lowPriorityEligible, personalChatActions, personalGroupDetails, reportablePerson } from './roster-model'
import { matrixRoomHasUnread } from './roster-preview'
import { runMatrixCommand } from './text-document-actions'

interface RosterMenuHostActions {
  rename(room: MatrixRoom, title: string, shared?: boolean): void
  end(room: MatrixRoom, kind: 'delete' | 'leave' | 'block', returnTo?: HTMLElement | null, userId?: string): void
  retire(agent: MatrixAgentView, name: string, returnTo?: HTMLElement | null): void
  report(room: MatrixRoom, userId: string, returnTo?: HTMLElement | null): void
}

const RosterMenuContext = createContext<RosterMenuHostActions | null>(null)
const refocus = (el: HTMLElement | null | undefined) => (e: Event) => { if (el?.isConnected) { e.preventDefault(); el.focus() } }

export function RosterMenuHost({ children }: { children: ReactNode }) {
  const chat = useChatCopy()
  const [renaming, setRenaming] = useState<{ open: boolean; roomId: string; current: string; shared: boolean } | null>(null)
  const [ending, setEnding] = useState<{ open: boolean; roomId: string; kind: 'delete' | 'leave' | 'block'; returnTo?: HTMLElement | null; userId?: string } | null>(null)
  const [retiring, setRetiring] = useState<{ open: boolean; agent: MatrixAgentView; name: string; returnTo?: HTMLElement | null } | null>(null)
  const [reporting, setReporting] = useState<{ open: boolean; roomId: string; userId: string; returnTo?: HTMLElement | null } | null>(null)

  const host: RosterMenuHostActions = {
    rename: (room, title, shared = false) => setRenaming({ open: true, roomId: room.id, current: room.title ?? title, shared }),
    end: (room, kind, returnTo, userId) => setEnding({ open: true, roomId: room.id, kind, returnTo, userId }),
    retire: (agent, name, returnTo) => setRetiring({ open: true, agent, name, returnTo }),
    report: (room, userId, returnTo) => setReporting({ open: true, roomId: room.id, userId, returnTo })
  }

  const endCopy = ending?.kind === 'block'
    ? [chat.blockPersonTitle, chat.blockPersonBody, chat.blockPerson]
    : ending?.kind === 'leave'
      ? [chat.leaveTitle, chat.leaveBody, chat.leave]
      : [chat.deleteChatTitle, chat.deleteChatBody, chat.delete]

  return (
    <RosterMenuContext value={host}>
      {children}
      {renaming && (
        <MatrixRenameChat current={renaming.current} onOpenChange={open => setRenaming(p => p && { ...p, open })}
          open={renaming.open} roomId={renaming.roomId} shared={renaming.shared} />
      )}
      <ConfirmDialog cancelLabel={chat.cancel} confirmLabel={endCopy[2]!} description={endCopy[1]!} destructive
        onClose={() => setEnding(p => p && { ...p, open: false })} onCloseAutoFocus={refocus(ending?.returnTo)}
        onConfirm={async () => {
          if (!ending) { return }
          try {
            await runMatrixCommand(ending.kind === 'block' ? { kind: 'ignore', userId: ending.userId!, ignored: true } : { kind: 'forget', roomId: ending.roomId })
          } catch { throw new Error(chat.errorGeneric) }
        }} open={Boolean(ending?.open)}
        title={endCopy[0]!} />
      {reporting && (
        <MatrixReportDialog body={chat.reportPersonBody} onCloseAutoFocus={refocus(reporting.returnTo)}
          onOpenChange={open => setReporting(p => p && { ...p, open })}
          onReport={reason => runMatrixCommand({ kind: 'reportUser', roomId: reporting.roomId, userId: reporting.userId, ...(reason ? { reason } : {}) })}
          open={reporting.open} title={chat.reportPersonTitle} />
      )}
      {retiring && (
        <RetireAgent agent={retiring.agent} name={retiring.name} onClose={() => setRetiring(p => p && { ...p, open: false })}
          onCloseAutoFocus={refocus(retiring.returnTo)} open={retiring.open} />
      )}
    </RosterMenuContext>
  )
}

function useRosterMenuHost(): RosterMenuHostActions {
  const host = useContext(RosterMenuContext)
  if (!host) { throw new Error('RosterMenuHost missing') }
  return host
}

interface RosterMenuAction { returnTo(): HTMLElement | null; opensDialog(): void }

function RosterMenuItems({ items, action }: { items(action: RosterMenuAction): ReactNode; action: RosterMenuAction }) {
  return items(action)
}

function RosterContextMenu({ children, items }: { children: ReactElement; items(action: RosterMenuAction): ReactNode }) {
  const row = useRef<HTMLSpanElement>(null)
  const keyboard = useRef(false)
  const openingByKeyboard = useRef(false)
  const dialog = useRef(false)
  const touch = useRef(false)
  const swallowClick = useRef(false)
  const action: RosterMenuAction = {
    returnTo: () => (keyboard.current ? (row.current?.querySelector<HTMLElement>('[data-roster-row]') ?? null) : null),
    opensDialog: () => { dialog.current = true }
  }

  return (
    <ContextMenu onOpenChange={open => { swallowClick.current = open && touch.current }}>
      <ContextMenuTrigger asChild onClickCapture={e => { if (swallowClick.current) { swallowClick.current = false; e.preventDefault(); e.stopPropagation() } }}
        onContextMenu={() => { keyboard.current = openingByKeyboard.current; openingByKeyboard.current = false }}
        onKeyDown={e => {
          if (e.key !== 'ContextMenu' && !(e.key === 'F10' && e.shiftKey)) { return }
          e.preventDefault()
          const rect = e.currentTarget.getBoundingClientRect()
          openingByKeyboard.current = true
          e.currentTarget.dispatchEvent(new MouseEvent('contextmenu', {
            bubbles: true, cancelable: true, button: 2,
            clientX: rect.left + Math.min(48, rect.width / 2), clientY: rect.bottom - 4
          }))
        }}
        onPointerDown={e => { touch.current = e.pointerType === 'touch' || e.pointerType === 'pen'; swallowClick.current = false }}
        ref={row}>
        {children}
      </ContextMenuTrigger>
      <ContextMenuContent className="min-w-52" data-matrix-roster-menu
        onCloseAutoFocus={e => { if (dialog.current || !keyboard.current) { e.preventDefault() } dialog.current = false }}>
        <RosterMenuItems action={action} items={items} />
      </ContextMenuContent>
    </ContextMenu>
  )
}

export function RosterRoomMenu({ children, fail, profile, room, snapshot, title }: {
  children: ReactElement; fail(cause?: unknown): void; profile?: { label: string; open(): void }
  room: MatrixRoom; snapshot: MatrixSnapshot; title: string
}) {
  const chat = useChatCopy()
  const { t } = useI18n()
  const host = useRosterMenuHost()
  const pin = useRoomFlag(Boolean(room.favourite))
  const low = useRoomFlag(Boolean(room.lowPriority))
  const mute = useRoomFlag(Boolean(room.muted))
  const unread = useRoomFlag(matrixRoomHasUnread(room))

  if (room.membership !== 'join' || !snapshot.rooms.some(each => each.id === room.id)) { return children }

  const items = (action: RosterMenuAction) => {
    const ready = snapshot.state === 'ready'
    const pinLimited = !pin.value && snapshot.rooms.filter(v => v.membership === 'join' && v.favourite).length >= MATRIX_PIN_LIMIT
    const actions = personalChatActions(room, snapshot)
    const blocked = Boolean(actions.person && snapshot.ignoredUsers?.includes(actions.person))
    const reportable = reportablePerson(room, snapshot, actions.person)
    const lowable = lowPriorityEligible(room, snapshot)
    const markable = unread.value || room.id !== snapshot.roomId
    const roomId = room.id

    return (
      <>
        {profile && (
          <>
            <ContextMenuItem data-matrix-view-profile onSelect={() => { action.opensDialog(); profile.open() }}>
              <UserCircle aria-hidden />{profile.label}
            </ContextMenuItem>
            <ContextMenuSeparator />
          </>
        )}
        {markable && (
          <ContextMenuItem data-matrix-mark-unread={unread.value ? 'read' : 'unread'} disabled={!ready || unread.busy}
            onSelect={() => unread.change(!unread.value, () => runMatrixCommand({ kind: 'markUnread', roomId, unread: !unread.value }), fail)}>
            {unread.value ? <MailOpened aria-hidden /> : <Mail aria-hidden />}{unread.value ? chat.markRead : chat.markUnread}
          </ContextMenuItem>
        )}
        <ContextMenuItem disabled={!ready} onSelect={() => { action.opensDialog(); host.rename(room, title, Boolean(personalGroupDetails(room, snapshot)?.name)) }}>
          <Pencil aria-hidden />{chat.rename}
        </ContextMenuItem>
        <ContextMenuItem disabled={!ready || pin.busy || pinLimited}
          onSelect={() => pin.change(!pin.value, () => runMatrixCommand({ kind: 'favourite', roomId, favourite: !pin.value }), fail)}>
          {pin.value ? <PinOff aria-hidden /> : <Pin aria-hidden />}{pinLimited ? t.atum.roster.pinLimit : pin.value ? chat.unpin : chat.pin}
        </ContextMenuItem>
        {lowable && (
          <ContextMenuItem data-matrix-low-priority={low.value ? 'remove' : 'mark'} disabled={!ready || low.busy}
            onSelect={() => low.change(!low.value, () => runMatrixCommand({ kind: 'lowPriority', roomId, lowPriority: !low.value }), fail)}>
            {low.value ? <ArrowUp aria-hidden /> : <ArrowDown aria-hidden />}{low.value ? chat.removeLowPriority : chat.lowPriority}
          </ContextMenuItem>
        )}
        <ContextMenuItem disabled={!ready || mute.busy}
          onSelect={() => mute.change(!mute.value, () => runMatrixCommand({ kind: 'mute', roomId, muted: !mute.value }), fail)}>
          {mute.value ? <Bell aria-hidden /> : <BellOff aria-hidden />}{mute.value ? chat.unmute : chat.mute}
        </ContextMenuItem>
        {reportable && (
          <ContextMenuItem data-matrix-report-person disabled={!ready} onSelect={() => { action.opensDialog(); host.report(room, actions.person!, action.returnTo()) }}>
            <Flag aria-hidden />{chat.reportPerson}
          </ContextMenuItem>
        )}
        {actions.person && (
          <ContextMenuItem disabled={!ready} onSelect={() => {
            if (blocked) { void runMatrixCommand({ kind: 'ignore', userId: actions.person!, ignored: false }).catch(fail) }
            else { action.opensDialog(); host.end(room, 'block', action.returnTo(), actions.person) }
          }} variant="destructive">
            <UserCircle aria-hidden />{blocked ? chat.unblockPerson : chat.blockPerson}
          </ContextMenuItem>
        )}
        {actions.end && <ContextMenuSeparator />}
        {actions.end === 'leave' && (
          <ContextMenuItem disabled={!ready} onSelect={() => { action.opensDialog(); host.end(room, 'leave', action.returnTo()) }} variant="destructive">
            <LogOut aria-hidden />{chat.leave}
          </ContextMenuItem>
        )}
        {actions.end === 'delete' && (
          <ContextMenuItem disabled={!ready} onSelect={() => { action.opensDialog(); host.end(room, 'delete', action.returnTo()) }} variant="destructive">
            <Trash2 aria-hidden />{chat.deleteChat}
          </ContextMenuItem>
        )}
      </>
    )
  }
  return <RosterContextMenu items={items}>{children}</RosterContextMenu>
}

export function RosterAgentMenu({ agent, children, name, onEditAgent, ready }: {
  agent: MatrixAgentView; children: ReactElement; name: string; onEditAgent?(agent: MatrixAgentView, focus?: 'name'): void; ready: boolean
}) {
  const { t } = useI18n()
  const card = useAssistantCardCopy()
  const host = useRosterMenuHost()
  return (
    <RosterContextMenu items={action => (
      <>
        {onEditAgent && (
          <ContextMenuItem aria-label={`${card.menuEdit} ${name}`} data-matrix-edit-agent onSelect={() => { action.opensDialog(); onEditAgent(agent) }}>
            <UserCircle aria-hidden />{card.menuEdit}
          </ContextMenuItem>
        )}
        {onEditAgent && !isAssistantNameLocked(agent) && (
          <ContextMenuItem aria-label={`${card.menuRename} ${name}`} data-matrix-rename-agent disabled={!ready} onSelect={() => { action.opensDialog(); onEditAgent(agent, 'name') }}>
            <Pencil aria-hidden />{card.menuRename}
          </ContextMenuItem>
        )}
        {!agent.isDefault && (
          <>
            <ContextMenuSeparator />
            <ContextMenuItem disabled={!ready} onSelect={() => { action.opensDialog(); host.retire(agent, name, action.returnTo()) }} variant="destructive">
              <Trash2 aria-hidden />{t.matrixShell.agentRetireAction(name)}
            </ContextMenuItem>
          </>
        )}
      </>
    )}>
      {children}
    </RosterContextMenu>
  )
}

export function RosterAppMenu({ children, onInfo }: { children: ReactElement; onInfo?(): void }) {
  const card = useAssistantCardCopy()
  if (!onInfo) { return children }
  return (
    <RosterContextMenu items={action => (
      <ContextMenuItem data-matrix-app-info onSelect={() => { action.opensDialog(); onInfo() }}>
        <Info aria-hidden />{card.menuInfo}
      </ContextMenuItem>
    )}>
      <div>{children}</div>
    </RosterContextMenu>
  )
}
