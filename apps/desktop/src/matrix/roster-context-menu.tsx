import { createContext, lazy, type ReactElement, type ReactNode, Suspense, useContext, useRef, useState } from 'react'

import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuTrigger } from '@/components/ui/context-menu'
import { useI18n } from '@/i18n'
import { Info, Pencil, Trash2, UserCircle } from '@/lib/icons'

import type { MatrixAgentView, MatrixRoom, MatrixSnapshot } from '../../shared/matrix'
import { isAssistantNameLocked } from '../../shared/matrix-assistant-name-lock'

import { useAssistantCardLabelCopy } from './assistant-card/label-copy'
import { useChatCopy } from './chat-copy'
import { MatrixRenameChat, MatrixRoomCommonMenuItems, MatrixRoomEndConfirmDialog, useRoomMenuFlags } from './conversation-menu'
import { matrixRoomHasUnread } from './roster-preview'
import { runMatrixCommand } from './text-document-actions'

const LazyMatrixReportDialog = lazy(() =>
  import('./report-dialog').then(module => ({ default: module.MatrixReportDialog }))
)
const LazyRetireAgent = lazy(() => import('./agent-roster').then(module => ({ default: module.RetireAgent })))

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

  return (
    <RosterMenuContext value={host}>
      {children}
      {renaming && (
        <MatrixRenameChat current={renaming.current} onOpenChange={open => setRenaming(p => p && { ...p, open })}
          open={renaming.open} roomId={renaming.roomId} shared={renaming.shared} />
      )}
      <MatrixRoomEndConfirmDialog ending={ending} onClose={() => setEnding(p => p && { ...p, open: false })} onCloseAutoFocus={refocus(ending?.returnTo)} />
      {reporting && (
        <Suspense fallback={null}>
          <LazyMatrixReportDialog body={chat.reportPersonBody} onCloseAutoFocus={refocus(reporting.returnTo)}
            onOpenChange={open => setReporting(p => p && { ...p, open })}
            onReport={reason => runMatrixCommand({ kind: 'reportUser', roomId: reporting.roomId, userId: reporting.userId, ...(reason ? { reason } : {}) })}
            open={reporting.open} title={chat.reportPersonTitle} />
        </Suspense>
      )}
      {retiring && (
        <Suspense fallback={null}>
          <LazyRetireAgent agent={retiring.agent} name={retiring.name} onClose={() => setRetiring(p => p && { ...p, open: false })}
            onCloseAutoFocus={refocus(retiring.returnTo)} open={retiring.open} />
        </Suspense>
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
  const host = useRosterMenuHost()
  const flags = useRoomMenuFlags(room, matrixRoomHasUnread(room))

  if (room.membership !== 'join' || !snapshot.rooms.some(each => each.id === room.id)) { return children }

  return (
    <RosterContextMenu items={action => (
      <>
        {profile && (
          <>
            <ContextMenuItem data-matrix-view-profile onSelect={() => { action.opensDialog(); profile.open() }}>
              <UserCircle aria-hidden />{profile.label}
            </ContextMenuItem>
            <ContextMenuSeparator />
          </>
        )}
        <MatrixRoomCommonMenuItems
          fail={fail}
          flags={flags}
          markable={flags.unread.value || room.id !== snapshot.roomId}
          onEnd={(kind, userId) => { action.opensDialog(); host.end(room, kind, action.returnTo(), userId) }}
          onRename={shared => { action.opensDialog(); host.rename(room, title, shared) }}
          onReport={userId => { action.opensDialog(); host.report(room, userId, action.returnTo()) }}
          room={room}
          snapshot={snapshot}
          surface="context"
        />
      </>
    )}>
      {children}
    </RosterContextMenu>
  )
}

export function RosterAgentMenu({ agent, children, name, onEditAgent, ready }: {
  agent: MatrixAgentView; children: ReactElement; name: string; onEditAgent?(agent: MatrixAgentView, focus?: 'name'): void; ready: boolean
}) {
  const { t } = useI18n()
  const card = useAssistantCardLabelCopy()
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
  const card = useAssistantCardLabelCopy()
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
