import { lazy, Suspense, useEffect, useState } from 'react'

import { Tip } from '@/components/ui/tooltip'
import { MoreHorizontal } from '@/lib/icons-core'

import type { MatrixRoom, MatrixSnapshot } from '../../shared/matrix'

import { useChatCopy } from './chat-copy'
import { lowPriorityEligible, personalChatActions, reportablePerson } from './roster-model'
import { runMatrixCommand } from './text-document-actions'

const LazyMatrixReportDialog = lazy(() =>
  import('./report-dialog').then(module => ({ default: module.MatrixReportDialog }))
)
const LazyMatrixRenameChat = lazy(() =>
  import('./conversation-dialogs').then(module => ({ default: module.MatrixRenameChat }))
)
const LazyMatrixRoomEndConfirmDialog = lazy(() =>
  import('./conversation-dialogs').then(module => ({ default: module.MatrixRoomEndConfirmDialog }))
)
const loadMatrixChatMenuDropdown = () =>
  import('./conversation-menu-content').then(module => ({ default: module.MatrixChatMenuDropdown }))
const LazyMatrixChatMenuDropdown = lazy(loadMatrixChatMenuDropdown)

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

export function useRoomMenuFlags(room: MatrixRoom, unreadSynced: boolean) {
  return {
    low: useRoomFlag(Boolean(room.lowPriority)),
    mute: useRoomFlag(Boolean(room.muted)),
    pin: useRoomFlag(Boolean(room.favourite)),
    unread: useRoomFlag(unreadSynced)
  }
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
  const [activated, setActivated] = useState(false)
  const [renaming, setRenaming] = useState<{ open: boolean; roomId: string; current: string; shared: boolean } | null>(null)
  const { confirm, dialogs, report } = useMatrixChatActions(room, snapshot, fail)
  const flags = useRoomMenuFlags(room, (room.unreadNotifications ?? 0) > 0 || Boolean(room.markedUnread))
  const markable = variant === 'row' && (flags.unread.value || room.id !== snapshot.roomId)
  const label = variant === 'row' ? chat.agentOptions(title) : chat.conversationOptions

  if (room.membership !== 'join') { return null }

  const triggerFallback = (
    <Tip label={label}>
      <button
        aria-expanded={false}
        aria-haspopup="menu"
        aria-label={label}
        className="atum-icon-btn size-7 shrink-0"
        data-matrix-chat-menu={variant}
        onClick={() => {
          void loadMatrixChatMenuDropdown()
          setActivated(true)
        }}
        onFocus={() => void loadMatrixChatMenuDropdown()}
        onKeyDown={event => {
          if (event.key === 'Enter' || event.key === ' ' || event.key === 'ArrowDown') {
            event.preventDefault()
            void loadMatrixChatMenuDropdown()
            setActivated(true)
          }
        }}
        onPointerDown={event => {
          if (event.button !== 0 || event.ctrlKey) { return }
          event.preventDefault()
          void loadMatrixChatMenuDropdown()
          setActivated(true)
        }}
        onPointerEnter={() => void loadMatrixChatMenuDropdown()}
        type="button"
      >
        <MoreHorizontal aria-hidden className="size-4" />
      </button>
    </Tip>
  )

  return (
    <>
      {activated ? (
        <Suspense fallback={triggerFallback}>
          <LazyMatrixChatMenuDropdown
            confirm={confirm}
            fail={fail}
            flags={flags}
            initialOpen
            label={label}
            markable={markable}
            onBackground={onBackground}
            onMembers={onMembers}
            onRename={shared => setRenaming({ open: true, roomId: room.id, current: room.title ?? title, shared })}
            onReplySettings={onReplySettings}
            report={report}
            room={room}
            snapshot={snapshot}
            variant={variant}
          />
        </Suspense>
      ) : (
        triggerFallback
      )}
      {renaming && (
        <Suspense fallback={null}>
          <LazyMatrixRenameChat current={renaming.current} onOpenChange={v => setRenaming(p => p && { ...p, open: v })} open={renaming.open} roomId={renaming.roomId} shared={renaming.shared} />
        </Suspense>
      )}
      {dialogs}
    </>
  )
}
