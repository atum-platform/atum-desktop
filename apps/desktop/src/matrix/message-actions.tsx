import {
  cloneElement,
  type ComponentType,
  createContext,
  type HTMLAttributes,
  type KeyboardEvent,
  lazy,
  type MouseEvent,
  type PointerEvent,
  type ReactElement,
  type ReactNode,
  Suspense,
  useContext,
  useEffect,
  useRef,
  useState
} from 'react'

import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { Tip } from '@/components/ui/tooltip'
import { useI18n } from '@/i18n'
import { formatFileUnit } from '@/lib/format'
import { Download, File, Info, MoreHorizontal, Trash2 } from '@/lib/icons-core'
import { cn } from '@/lib/utils'

import type { MatrixReaction } from '../../shared/matrix'

import { useChatCopy } from './chat-copy'
import { type MatrixChatFailure } from './chat-error-codes'
import { useMatrixChatFailureText } from './chat-error-text'
import { useMatrixCopy } from './copy'
import { reportMatrixWindowFailure } from './window-failure'

const loadMessageActionsMenus = () => import('./message-actions-menus')
const LazyMatrixMessageDropdownOverlay = lazy(() =>
  loadMessageActionsMenus().then(module => ({ default: module.MatrixMessageDropdownOverlay }))
)
const LazyMatrixMessageContextMenuOverlay = lazy(() =>
  loadMessageActionsMenus().then(module => ({ default: module.MatrixMessageContextMenuOverlay }))
)
const LazyMatrixMessageReactionPicker = lazy(() =>
  loadMessageActionsMenus().then(module => ({ default: module.MatrixMessageReactionPicker }))
)
const LazyMatrixReportDialog = lazy(() =>
  import('./report-dialog').then(module => ({ default: module.MatrixReportDialog }))
)

/**
 * The quiet controls around a message: one "…" beside every message (React, Reply, Reply in
 * thread, Forward, Copy, Read aloud, Retry, Edit, Delete or Report inside; a right-click opens the
 * same list at the pointer), reactions under a message, a send that failed and a received file.
 * Matrix's own features, Element X's simplicity. Presentation only: every action is the caller's
 * existing path.
 */

/** The quick reactions, in Element X's order. A reaction from another app shows as it is. */
export const MATRIX_QUICK_REACTIONS = ['👍', '❤️', '😂', '😮', '😢', '🙏'] as const

/** React from inside a message's options menu: the same quick reactions, the same toggle. */
export interface MatrixMessageReactAction {
  reactions: readonly MatrixReaction[]
  onReact(key: string, reacted: boolean): void
}

/**
 * Where a message's "…" sits: beside the bubble, level with its middle (`center`), or level
 * with the first line of an answer or a Team Space row (`start`). One bare icon button, always
 * there and quiet until pointed at; never a floating bar of buttons over the transcript.
 */
export function MatrixMessageMore({ align, children }: { align: 'center' | 'start'; children?: ReactNode }) {
  if (!children) {
    return null
  }

  return (
    <div
      className={cn('flex shrink-0', align === 'center' ? 'self-center' : 'self-start')}
      data-matrix-message-more={align}
    >
      {children}
    </div>
  )
}

/** Read aloud as a menu item: the state lives with the answer (a closed menu must not stop the
 * audio), so the menu only shows it and starts or stops it. */
export interface MatrixMessageReadAloud {
  Icon: ComponentType<{ 'aria-hidden'?: boolean; className?: string }>
  busy: boolean
  label: string
  onSelect(): void
  preparing: boolean
}

export interface MatrixMessageSavedAction {
  active: boolean
  busy: boolean
  label: string
  onSelect(): void
}

/** "Turn into task": the message becomes a company board task that links back to it. */
export interface MatrixMessageToCardAction {
  busy: boolean
  label: string
  onSelect(): void
}

export interface MessageContextMenuOpenRequest {
  keyboard: boolean
  x: number
  y: number
  seq: number
}

interface MessageContextMenuBridge {
  enabled: boolean
  openRequest: MessageContextMenuOpenRequest | null
}

/** Set by `MatrixMessageContextMenu`: a menu inside it also answers a right-click there. */
const ContextMenuScope = createContext<MessageContextMenuBridge>({ enabled: false, openRequest: null })

/** Keys that open a context menu from the keyboard (macOS has no menu key, and Chromium does
 * not turn Shift+F10 into a contextmenu event there). */
function contextMenuKey(event: KeyboardEvent<HTMLElement>): boolean {
  return event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey)
}

/**
 * Right-click (or Shift+F10 / the menu key on the focused message) opens the message's options
 * where the pointer is, as every chat app does: Radix's ContextMenu anchors to the pointer. A
 * text selection, a link or a field keeps the browser's own menu. The items come from the
 * `MatrixMessageMenu` the message already renders inside `children`.
 */
export function MatrixMessageContextMenu({ children, disabled }: { children: ReactElement<HTMLAttributes<HTMLElement>>; disabled?: boolean }) {
  const [openRequest, setOpenRequest] = useState<MessageContextMenuOpenRequest | null>(null)
  const seqRef = useRef(0)

  const openAt = (x: number, y: number, keyboard: boolean) => {
    void loadMessageActionsMenus()
    setOpenRequest({ keyboard, x, y, seq: ++seqRef.current })
  }

  // Something drawn in a portal (an open menu, a dialog) is not the message: its right-click
  // must not reopen the menu at a new point.
  const handleContextMenu = (event: MouseEvent<HTMLElement>) => {
    children.props.onContextMenu?.(event)

    if (disabled || event.defaultPrevented) {
      return
    }

    const target = event.target instanceof Element ? event.target : null

    if (
      !target ||
      !event.currentTarget.contains(target) ||
      target.closest('[data-matrix-synthetic-context-trigger]') ||
      !window.getSelection()?.isCollapsed ||
      target.closest('a, input, textarea, [contenteditable="true"]')
    ) {
      return
    }

    event.preventDefault()
    openAt(event.clientX, event.clientY, false)
  }

  // From the keyboard the menu opens at the focused control, inside the message.
  const openFromKeyboard = (event: KeyboardEvent<HTMLElement>) => {
    children.props.onKeyDown?.(event)

    if (disabled || event.defaultPrevented || !contextMenuKey(event) || !(event.target instanceof HTMLElement)) {
      return
    }

    event.preventDefault()
    const rect = event.target.getBoundingClientRect()
    openAt(rect.left, rect.bottom, true)
  }

  const handlePointerEnter = (event: PointerEvent<HTMLElement>) => {
    children.props.onPointerEnter?.(event)

    if (!disabled) {
      void loadMessageActionsMenus()
    }
  }

  return (
    <ContextMenuScope.Provider value={{ enabled: !disabled, openRequest }}>
      {cloneElement(children, {
        onContextMenu: handleContextMenu,
        onKeyDown: openFromKeyboard,
        onPointerEnter: handlePointerEnter
      })}
    </ContextMenuScope.Provider>
  )
}

export interface MatrixMessageMenuItemsProps {
  link?: string
  findDisabled?: boolean
  onEdit?: () => void
  onFindAnswer?: () => void
  onForward?: () => void
  /** Mattermost's "Mark as Unread": the channel reads unread from this message on. */
  onMarkUnread?: () => void
  onPin?: () => void
  /** Reply: the message goes into the box as the one you are answering (Team Space: its thread). */
  onReply?: () => void
  onRetry?: () => void
  /** Reply in thread: where this message may start or open one. */
  onThread?: () => void
  pinned?: boolean
  pinning?: boolean
  /** React from inside the options: the quick reactions and, past them, the full picker. */
  react?: MatrixMessageReactAction
  readAloud?: MatrixMessageReadAloud
  reported?: boolean
  retryDisabled?: boolean
  saved?: MatrixMessageSavedAction
  text: string
  toCard?: MatrixMessageToCardAction
  confirmDelete?: () => void
  confirmReport?: () => void
}

/**
 * The "…" of a message: React, Reply, Reply in thread and Forward where the message takes them;
 * Copy, Edit and Delete for yours (and Retry, Find the answer in your assistant's chat), Copy and
 * Report for someone else's, Copy, Read aloud and Retry for an answer. Delete and Report each ask
 * first. Inside `MatrixMessageContextMenu` the same items also open at the pointer on a
 * right-click. "More reactions" opens the full picker at the "…" itself.
 */
export function MatrixMessageMenu({
  deleteNote,
  kind,
  label,
  onDelete,
  onOpenChange,
  onReport,
  open,
  ...items
}: Omit<MatrixMessageMenuItemsProps, 'confirmDelete' | 'confirmReport'> & {
  /** Said in Delete's confirmation, after what deleting does (your assistant may remember). */
  deleteNote?: string
  kind: 'answer' | 'own' | 'report'
  label: string
  /** Rejects when the message could not be deleted; the dialog says so and stays open. */
  onDelete?: () => Promise<void>
  onOpenChange?: (open: boolean) => void
  /** Rejects when the report could not be sent; the dialog says so and stays open. `reason`:
   * the person's own optional words. */
  onReport?: (reason?: string) => Promise<void>
  open?: boolean
}) {
  const copy = useChatCopy()
  const contextMenu = useContext(ContextMenuScope)
  const isControlled = open !== undefined
  const [internalOpen, setInternalOpen] = useState(Boolean(open))
  const [dropdownMounted, setDropdownMounted] = useState(Boolean(open))
  // Mount a row's dialog on its first request, then let Radix own closing and focus restoration.
  const [confirming, setConfirming] = useState<'delete' | 'report' | 'closed'>()
  // The full reaction picker, opened from the reaction row once its menu has closed.
  const [picking, setPicking] = useState(false)
  const [pickerMounted, setPickerMounted] = useState(false)
  const focusTarget = useRef<'composer' | 'picker' | null>(null)
  const openedByKeyboardRef = useRef(false)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const { link, onEdit, onFindAnswer, onForward, onMarkUnread, onPin, onReply, onRetry, onThread } = items
  const { react, readAloud, saved, text, toCard } = items

  useEffect(() => {
    if (open) {
      setDropdownMounted(true)
    }
  }, [open])

  if (
    !text &&
    !link &&
    !onEdit &&
    !onDelete &&
    !onReport &&
    !onRetry &&
    !onFindAnswer &&
    !onForward &&
    !onMarkUnread &&
    !onPin &&
    !onReply &&
    !onThread &&
    !readAloud &&
    !saved &&
    !toCard &&
    !react
  ) {
    return null
  }

  const currentOpen = isControlled ? open : internalOpen

  const setOpen = (next: boolean) => {
    if (next) {
      void loadMessageActionsMenus()
      setDropdownMounted(true)
    }

    if (!isControlled) {
      setInternalOpen(next)
    }

    onOpenChange?.(next)
  }

  // Reply, thread and edit focus their composer on the next frame. Radix can finish
  // closing after that frame, so neither menu should pull focus back to the message.
  const compose = (action?: () => void) => action && (() => {
    focusTarget.current = 'composer'
    action()
  })

  const menuItems = {
    ...items,
    onEdit: compose(onEdit),
    onReply: compose(onReply),
    onThread: compose(onThread),
    chooseReaction: () => {
      focusTarget.current = 'picker'
    },
    confirmDelete: onDelete ? () => setConfirming('delete') : undefined,
    confirmReport: onReport ? () => setConfirming('report') : undefined
  }

  const onCloseAutoFocus = (event: Event) => {
    const target = focusTarget.current
    focusTarget.current = null

    if (target) {
      event.preventDefault()
    }

    // Let the menu release its focus scope before mounting the search input.
    if (target === 'picker') {
      setPickerMounted(true)
      setPicking(true)
    }
  }

  return (
    <>
      <span className="relative inline-flex">
        <Tip label={copy.messageOptions}>
          <button
            aria-expanded={currentOpen}
            aria-haspopup="menu"
            aria-label={label}
            className="atum-icon-btn size-7"
            data-matrix-answer-menu={kind === 'answer' || undefined}
            data-matrix-message-actions={kind === 'own' || undefined}
            data-matrix-report-message={kind === 'report' || undefined}
            onFocus={() => void loadMessageActionsMenus()}
            onKeyDown={event => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault()
                openedByKeyboardRef.current = !currentOpen
                setOpen(!currentOpen)
              } else if (event.key === 'ArrowDown') {
                event.preventDefault()
                openedByKeyboardRef.current = true
                setOpen(true)
              }
            }}
            onPointerDown={event => {
              if (event.button !== 0 || event.ctrlKey) {
                return
              }

              if (!currentOpen) {
                event.preventDefault()
              }

              openedByKeyboardRef.current = false
              setOpen(!currentOpen)
            }}
            onPointerEnter={() => void loadMessageActionsMenus()}
            ref={triggerRef}
            type="button"
          >
            <MoreHorizontal aria-hidden className="size-4" />
          </button>
        </Tip>
        {(currentOpen || dropdownMounted) && (
          <Suspense fallback={null}>
            <LazyMatrixMessageDropdownOverlay
              menuItems={menuItems}
              onCloseAutoFocus={onCloseAutoFocus}
              onOpenChange={setOpen}
              open={currentOpen}
              openedByKeyboardRef={openedByKeyboardRef}
              triggerRef={triggerRef}
            />
          </Suspense>
        )}
      </span>
      {react && (picking || pickerMounted) && (
        <Suspense fallback={null}>
          <LazyMatrixMessageReactionPicker
            onOpenChange={setPicking}
            open={picking}
            react={react}
            triggerRef={triggerRef}
          />
        </Suspense>
      )}
      {contextMenu.enabled && contextMenu.openRequest && (
        <Suspense fallback={null}>
          <LazyMatrixMessageContextMenuOverlay
            menuItems={menuItems}
            onCloseAutoFocus={onCloseAutoFocus}
            openRequest={contextMenu.openRequest}
          />
        </Suspense>
      )}
      {onDelete && confirming !== undefined && (
        <ConfirmDialog
          cancelLabel={copy.cancel}
          confirmLabel={copy.delete}
          description={deleteNote ? `${copy.deleteMessageBody} ${deleteNote}` : copy.deleteMessageBody}
          destructive
          onClose={() => setConfirming('closed')}
          onConfirm={async () => {
            try {
              await onDelete()
            } catch {
              throw new Error(copy.errorGeneric)
            }
          }}
          open={confirming === 'delete'}
          title={copy.deleteMessageTitle}
        />
      )}
      {onReport && confirming !== undefined && (
        <Suspense fallback={null}>
          <LazyMatrixReportDialog
            body={copy.reportBody}
            onOpenChange={value => !value && setConfirming('closed')}
            onReport={onReport}
            open={confirming === 'report'}
            title={copy.reportTitle}
          />
        </Suspense>
      )}
    </>
  )
}

/** A message's reactions: one chip per key with its count, yours highlighted; a chip toggles
 * your own. Who reacted is in its tip. */
export function MatrixReactionChips({
  disabled,
  nameOf,
  onToggle,
  reactions
}: {
  disabled?: boolean
  nameOf(userId: string): string
  onToggle(key: string, reacted: boolean): void
  reactions: readonly MatrixReaction[]
}) {
  return (
    <div className="flex flex-wrap gap-1" data-matrix-reactions>
      {reactions.map(reaction => (
        <Tip key={reaction.key} label={reaction.senders.map(nameOf).join(', ')}>
          <button
            aria-label={`${reaction.key} ${reaction.count}`}
            aria-pressed={reaction.own}
            className={cn(
              'inline-flex h-6 items-center gap-1 rounded-full border px-2 text-(length:--atum-t-caption) leading-none transition-colors duration-100 disabled:cursor-default disabled:opacity-60',
              reaction.own
                ? 'border-(--atum-line-strong) bg-(--atum-pressed) text-(--atum-ink)'
                : 'border-(--atum-line) bg-transparent text-(--atum-ink-soft) hover:bg-(--atum-hover)'
            )}
            data-matrix-reaction={reaction.key}
            disabled={disabled}
            onClick={() => onToggle(reaction.key, !reaction.own)}
            type="button"
          >
            <span aria-hidden className="text-sm">
              {reaction.key}
            </span>
            <span aria-hidden className="font-medium tabular-nums">
              {reaction.count}
            </span>
          </button>
        </Tip>
      ))}
    </div>
  )
}

/** A deleted message keeps its place as one quiet line. */
export function MatrixDeletedMessage() {
  const copy = useChatCopy()

  return (
    <p className="flex items-center gap-1.5 py-1 text-sm text-(--atum-ink-muted) italic" data-matrix-message-deleted>
      <Trash2 aria-hidden className="size-3.5 shrink-0" />
      <span>{copy.messageDeleted}</span>
    </p>
  )
}

/** A message that didn't send: one quiet line and one immediate retry. Delete stays in "…". */
export function MatrixFailedSend({ failed, offline, onRetry }: {
  failed: boolean
  offline?: boolean
  onRetry(): Promise<void>
}) {
  const copy = useChatCopy()
  const { pending } = useMatrixCopy()
  const { locale } = useI18n()
  const [retrying, setRetrying] = useState(false)
  const [failure, setFailure] = useState<MatrixChatFailure>()
  const retryingRef = useRef(false)
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true

    return () => {
      mountedRef.current = false
    }
  }, [])

  const retry = async () => {
    // Synchronous guard prevents rapid double-clicks from dispatching two concurrent resends
    // before React commits disabled={retrying}.
    if (retryingRef.current) {
      return
    }

    retryingRef.current = true
    setRetrying(true)
    setFailure(undefined)

    try {
      await onRetry()
    } catch (error) {
      const next = reportMatrixWindowFailure('chat.send', error, !offline, true)

      if (mountedRef.current) {
        setFailure(next)
      }
    } finally {
      retryingRef.current = false

      if (mountedRef.current) {
        setRetrying(false)
      }
    }
  }

  const failureText = useMatrixChatFailureText(failure, copy, locale)

  // A retry projects as pending until the SDK gets an answer. Keep the state of
  // the clicked retry while the sending clock supplies that intermediate status.
  if (!failed) {
    return null
  }

  const reason = retrying ? pending
    : offline ? copy.errorOffline
    : failure ? (failureText ?? copy.errorGeneric)
    : copy.notSent

  return (
    <div
      className="flex items-center gap-(--ak-s2) [font:var(--ak-t-caption)] text-(--ak-ink-3)"
      data-matrix-send-failed
      role="status"
    >
      <Info aria-hidden className="ak-icon ak-icon--sm text-(--ak-ink-4)" />
      <span>{reason}</span>
      <button className="ak-btn ak-btn--plain ak-btn--sm" disabled={retrying} onClick={() => void retry()} type="button">
        {copy.tryNow}
      </button>
    </div>
  )
}

/** A size the way a file manager writes it, in the person's locale. */
export function matrixFileSize(bytes: number, locale: string): string {
  const [value, unit] =
    bytes < 1024
      ? [bytes, 'byte']
      : bytes < 1024 * 1024
        ? [Math.max(1, Math.round(bytes / 1024)), 'kilobyte']
        : [Math.round((bytes / (1024 * 1024)) * 10) / 10, 'megabyte']

  return formatFileUnit(value, locale, unit, 1)
}

/** A file: its name and size on a card, and Save (received) or Remove (staged). */
export function MatrixFileCard({
  action,
  footer,
  meta,
  name,
  size
}: {
  action?: ReactNode
  footer?: ReactNode
  /** The message's time (and your tick), on the size line's far end, as Telegram draws a file. */
  meta?: ReactNode
  name: string
  size?: number
}) {
  const { locale } = useI18n()

  const row = (
    <>
      <span className="grid size-8 shrink-0 place-items-center rounded-(--ak-r-md) bg-(--ak-sunk,var(--atum-sunk)) text-(--atum-ink-muted)">
        <File aria-hidden className="size-4" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-(length:--atum-t-control) font-semibold text-(--atum-ink)">{name}</span>
        {(size !== undefined || meta) && (
          <span className="flex items-center gap-2 text-(length:--atum-t-label) text-(--atum-ink-muted)">
            {size !== undefined && <span className="truncate">{matrixFileSize(size, locale)}</span>}
            {meta && <span className="ms-auto shrink-0">{meta}</span>}
          </span>
        )}
      </span>
      {action}
    </>
  )

  if (footer) {
    return (
      <div
        className="atum-file-card flex max-w-80 min-w-56 flex-col py-2 ps-2.5 pe-2.5"
        data-matrix-file-card
      >
        <div className="flex items-center gap-2.5">{row}</div>
        {footer}
      </div>
    )
  }

  return (
    <div
      className="atum-file-card flex max-w-80 min-w-56 items-center gap-2.5 py-2 ps-2.5 pe-1.5"
      data-matrix-file-card
    >
      {row}
    </div>
  )
}

/** Save a received file: the card's one action. */
export function MatrixFileSave({ name, onSave }: { name: string; onSave(): void }) {
  const copy = useChatCopy()

  return (
    <Tip label={copy.saveFile(name)}>
      <Button aria-label={copy.saveFile(name)} onClick={onSave} size="icon-sm" type="button" variant="ghost">
        <Download aria-hidden />
      </Button>
    </Tip>
  )
}

/** Who starts a run of messages in a group: their name, above their first bubble, set in from
 * the bubble's edge as on the phone (face gutter 28 px + gap 8 px + 8 px). */
export function MatrixSenderLine({ name }: { name: string }) {
  return (
    <span className="flex min-w-0 ps-11" data-matrix-sender>
      <span className="truncate text-(length:--atum-t-control) font-medium text-(--atum-ink)">{name}</span>
    </span>
  )
}
