import { createContext, lazy, type ReactElement, type ReactNode, Suspense, useContext, useEffect, useRef, useState } from 'react'

import type { MatrixAgentView, MatrixRoom, MatrixSnapshot } from '../../shared/matrix'

import { useChatCopy } from './chat-copy'
import { useRoomMenuFlags } from './conversation-menu'
import type { RosterMenuAction, RosterMenuHostActions } from './roster-context-menu-content'
import type { ContextMenuOpenRequest } from './roster-context-menu-shell'
import { matrixRoomHasUnread } from './roster-preview'
import { runMatrixCommand } from './text-document-actions'

const LazyMatrixRenameChat = lazy(() =>
  import('./conversation-dialogs').then(module => ({ default: module.MatrixRenameChat }))
)
const LazyMatrixRoomEndConfirmDialog = lazy(() =>
  import('./conversation-dialogs').then(module => ({ default: module.MatrixRoomEndConfirmDialog }))
)
const LazyMatrixReportDialog = lazy(() =>
  import('./report-dialog').then(module => ({ default: module.MatrixReportDialog }))
)
const LazyRetireAgent = lazy(() => import('./agent-roster').then(module => ({ default: module.RetireAgent })))
const loadRosterContextMenuContent = () => import('./roster-context-menu-content')
const loadRosterContextMenuShell = () =>
  import('./roster-context-menu-shell').then(module => ({ default: module.RosterContextMenuOverlay }))
const LazyRosterContextMenuOverlay = lazy(loadRosterContextMenuShell)
const LazyRosterRoomMenuItems = lazy(() =>
  loadRosterContextMenuContent().then(module => ({ default: module.RosterRoomMenuItems }))
)
const LazyRosterAgentMenuItems = lazy(() =>
  loadRosterContextMenuContent().then(module => ({ default: module.RosterAgentMenuItems }))
)
const LazyRosterAppMenuItems = lazy(() =>
  loadRosterContextMenuContent().then(module => ({ default: module.RosterAppMenuItems }))
)

function preloadRosterContextMenu() {
  void loadRosterContextMenuShell()
  void loadRosterContextMenuContent()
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
        <Suspense fallback={null}>
          <LazyMatrixRenameChat current={renaming.current} onOpenChange={open => setRenaming(p => p && { ...p, open })}
            open={renaming.open} roomId={renaming.roomId} shared={renaming.shared} />
        </Suspense>
      )}
      {ending && (
        <Suspense fallback={null}>
          <LazyMatrixRoomEndConfirmDialog ending={ending} onClose={() => setEnding(p => p && { ...p, open: false })} onCloseAutoFocus={refocus(ending.returnTo)} />
        </Suspense>
      )}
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

function RosterContextMenu({ children, items }: { children: ReactElement; items(action: RosterMenuAction): ReactNode }) {
  const row = useRef<HTMLDivElement>(null)
  const keyboard = useRef(false)
  const dialog = useRef(false)
  const touch = useRef(false)
  const swallowClick = useRef(false)
  const longPressTimer = useRef(0)
  const seqRef = useRef(0)
  const [openRequest, setOpenRequest] = useState<ContextMenuOpenRequest | null>(null)

  const clearLongPress = () => window.clearTimeout(longPressTimer.current)

  useEffect(() => clearLongPress, [])

  const openAt = (x: number, y: number) => {
    preloadRosterContextMenu()
    setOpenRequest({ x, y, seq: ++seqRef.current })
  }

  const action: RosterMenuAction = {
    returnTo: () => (keyboard.current ? (row.current?.querySelector<HTMLElement>('[data-roster-row]') ?? null) : null),
    opensDialog: () => { dialog.current = true }
  }

  return (
    <>
      <div
        className="contents"
        onClickCapture={e => { if (swallowClick.current) { swallowClick.current = false; e.preventDefault(); e.stopPropagation() } }}
        onContextMenu={e => {
          if (e.target instanceof Element && e.target.closest('[data-matrix-synthetic-context-trigger]')) { return }
          clearLongPress()
          keyboard.current = false
          e.preventDefault()
          openAt(e.clientX, e.clientY)
        }}
        onKeyDown={e => {
          if (e.key !== 'ContextMenu' && !(e.key === 'F10' && e.shiftKey)) { return }
          e.preventDefault()
          const target = (e.target instanceof HTMLElement ? e.target : row.current?.firstElementChild) as HTMLElement | null
          const rect = target?.getBoundingClientRect() ?? { left: 0, width: 0, bottom: 0 }
          keyboard.current = true
          openAt(rect.left + Math.min(48, rect.width / 2), rect.bottom - 4)
        }}
        onPointerCancel={clearLongPress}
        onPointerDown={e => {
          touch.current = e.pointerType === 'touch' || e.pointerType === 'pen'
          swallowClick.current = false
          clearLongPress()
          if (touch.current) {
            const x = e.clientX
            const y = e.clientY
            longPressTimer.current = window.setTimeout(() => {
              keyboard.current = false
              openAt(x, y)
            }, 700)
          }
        }}
        onPointerEnter={preloadRosterContextMenu}
        onPointerMove={e => { if (e.pointerType === 'touch' || e.pointerType === 'pen') { clearLongPress() } }}
        onPointerUp={clearLongPress}
        ref={row}
      >
        {children}
      </div>
      {openRequest && (
        <Suspense fallback={null}>
          <LazyRosterContextMenuOverlay
            onCloseAutoFocus={e => { if (dialog.current || !keyboard.current) { e.preventDefault() } dialog.current = false }}
            onOpenChange={open => { swallowClick.current = open && touch.current }}
            openRequest={openRequest}
          >
            {items(action)}
          </LazyRosterContextMenuOverlay>
        </Suspense>
      )}
    </>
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
      <LazyRosterRoomMenuItems action={action} fail={fail} flags={flags} host={host} profile={profile} room={room} snapshot={snapshot} title={title} />
    )}>
      {children}
    </RosterContextMenu>
  )
}

export function RosterAgentMenu({ agent, children, name, onEditAgent, ready }: {
  agent: MatrixAgentView; children: ReactElement; name: string; onEditAgent?(agent: MatrixAgentView, focus?: 'name'): void; ready: boolean
}) {
  const host = useRosterMenuHost()
  return (
    <RosterContextMenu items={action => (
      <LazyRosterAgentMenuItems action={action} agent={agent} host={host} name={name} onEditAgent={onEditAgent} ready={ready} />
    )}>
      {children}
    </RosterContextMenu>
  )
}

export function RosterAppMenu({ children, onInfo }: { children: ReactElement; onInfo?(): void }) {
  if (!onInfo) { return children }
  return (
    <RosterContextMenu items={action => (
      <LazyRosterAppMenuItems action={action} onInfo={onInfo} />
    )}>
      <div>{children}</div>
    </RosterContextMenu>
  )
}
