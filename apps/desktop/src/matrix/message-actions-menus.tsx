import { lazy, type RefObject, Suspense, useLayoutEffect, useRef } from 'react'

import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuTrigger } from '@/components/ui/context-menu'
import { CopyContextMenuItem, CopyDropdownItem } from '@/components/ui/copy-menu-items'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover'
import { useI18n } from '@/i18n'
import {
  ArrowBackUp,
  Bookmark,
  BookmarkFilled,
  Checklist,
  Flag,
  Forward,
  Mail,
  Messages,
  MoodSmile,
  Pencil,
  Pin,
  PinOff,
  Plus,
  Refresh,
  Search,
  Trash2
} from '@/lib/icons'

import { useChatCopy } from './chat-copy'
import {
  MATRIX_QUICK_REACTIONS,
  type MatrixMessageMenuItemsProps,
  type MatrixMessageReactAction,
  type MessageContextMenuOpenRequest
} from './message-actions'
import { useMessageLinkCopy } from './team-space/message-link-copy'
import { usePinnedMessagesCopy } from './team-space/pinned-copy'

const LazyMatrixEmojiPicker = lazy(() =>
  import('./emoji-picker').then(module => ({ default: module.MatrixEmojiPicker }))
)

const MORE_REACTIONS_LABEL: Record<string, string> = {
  en: 'More reactions',
  vi: 'Thêm biểu cảm',
  ja: 'その他のリアクション',
  zh: '更多回应',
  'zh-hant': '更多回應'
}

const REPLY_IN_THREAD_LABEL: Record<string, string> = {
  en: 'Reply in thread',
  vi: 'Trả lời trong chuỗi',
  ja: 'スレッドで返信',
  zh: '在线程中回复',
  'zh-hant': '在討論串中回覆'
}

const MENU_SURFACES = {
  dropdown: { CopyItem: CopyDropdownItem, Item: DropdownMenuItem, Separator: DropdownMenuSeparator },
  context: { CopyItem: CopyContextMenuItem, Item: ContextMenuItem, Separator: ContextMenuSeparator }
} as const

type MatrixMessageMenuSurface = keyof typeof MENU_SURFACES

function MatrixReactRow({
  onMore,
  onReact,
  reactions,
  surface
}: MatrixMessageReactAction & { onMore(): void; surface: MatrixMessageMenuSurface }) {
  const { Item } = MENU_SURFACES[surface]
  const copy = useChatCopy()
  const { locale } = useI18n()
  const moreReactions = MORE_REACTIONS_LABEL[locale.toLowerCase()] ?? MORE_REACTIONS_LABEL.en!
  const mine = new Set(reactions.filter(reaction => reaction.own).map(reaction => reaction.key))
  const cell = 'grid size-8 place-items-center rounded-(--atum-r-control) hover:bg-(--atum-hover)'

  return (
    <div
      aria-label={copy.react}
      className="flex items-center gap-0.5 px-1 py-1"
      data-matrix-message-reactions
      role="group"
    >
      {MATRIX_QUICK_REACTIONS.map(key => (
        <Item
          aria-checked={mine.has(key)}
          aria-label={copy.reactWith(key)}
          className={`${cell} text-lg leading-none transition-transform duration-100 hover:scale-110 aria-checked:bg-(--atum-pressed) disabled:cursor-default disabled:opacity-45 disabled:hover:scale-100 motion-reduce:transition-none motion-reduce:hover:scale-100`}
          data-matrix-menu-reaction={key}
          key={key}
          onSelect={() => onReact(key, !mine.has(key))}
          role="menuitemcheckbox"
          textValue=""
        >
          <span aria-hidden>{key}</span>
        </Item>
      ))}
      <Item
        aria-label={moreReactions}
        className={`${cell} text-(--atum-ink-muted) hover:text-(--atum-ink)`}
        data-matrix-more-reactions
        onSelect={onMore}
        textValue=""
      >
        {/* Slack's "add reaction": a smile with a small plus. */}
        <span aria-hidden className="relative inline-grid">
          <MoodSmile className="size-4" />
          <Plus className="absolute -end-1 -bottom-1 size-2.5 rounded-full bg-(--ak-surface)" />
        </span>
      </Item>
    </div>
  )
}

function MatrixMessageMenuItems({
  chooseReaction,
  confirmDelete,
  confirmReport,
  findDisabled,
  link,
  onEdit,
  onFindAnswer,
  onForward,
  onMarkUnread,
  onPin,
  onReply,
  onRetry,
  onThread,
  pinned,
  pinning,
  react,
  readAloud,
  reported,
  retryDisabled,
  saved,
  surface,
  text,
  toCard
}: MatrixMessageMenuItemsProps & { chooseReaction(): void; surface: MatrixMessageMenuSurface }) {
  const copy = useChatCopy()
  const { locale } = useI18n()
  const messageLink = useMessageLinkCopy()
  const pinnedCopy = usePinnedMessagesCopy()
  const { CopyItem, Item, Separator } = MENU_SURFACES[surface]

  return (
    <>
      {react && (
        <>
          <MatrixReactRow
            onMore={chooseReaction}
            onReact={react.onReact}
            reactions={react.reactions}
            surface={surface}
          />
          <Separator />
        </>
      )}
      {onReply && (
        <Item data-matrix-reply-item onSelect={onReply}>
          <ArrowBackUp aria-hidden />
          {copy.reply}
        </Item>
      )}
      {onThread && (
        <Item data-matrix-thread-reply-item onSelect={onThread}>
          <Messages aria-hidden />
          {REPLY_IN_THREAD_LABEL[locale] ?? REPLY_IN_THREAD_LABEL.en}
        </Item>
      )}
      {text && <CopyItem haptic={false} text={text} />}
      {onForward && (
        <Item data-matrix-forward-item onSelect={onForward}>
          <Forward aria-hidden />
          {copy.forward}
        </Item>
      )}
      {link && <CopyItem haptic={false} label={messageLink.copyLink} text={link} />}
      {onMarkUnread && (
        <Item data-matrix-mark-unread-from onSelect={onMarkUnread}>
          <Mail aria-hidden />
          {copy.markUnread}
        </Item>
      )}
      {saved && (
        <Item disabled={saved.busy} onSelect={saved.onSelect}>
          {saved.active ? <BookmarkFilled aria-hidden /> : <Bookmark aria-hidden />}
          {saved.label}
        </Item>
      )}
      {toCard && (
        <Item data-matrix-turn-into-task disabled={toCard.busy} onSelect={toCard.onSelect}>
          <Checklist aria-hidden />
          {toCard.label}
        </Item>
      )}
      {onPin && (
        <Item disabled={pinning} onSelect={onPin}>
          {pinned ? <PinOff aria-hidden /> : <Pin aria-hidden />}
          {pinned ? pinnedCopy.unpinMessage : pinnedCopy.pinMessage}
        </Item>
      )}
      {readAloud && (
        <Item disabled={readAloud.busy} onSelect={readAloud.onSelect}>
          <readAloud.Icon aria-hidden className={readAloud.preparing ? 'animate-spin' : undefined} />
          {readAloud.label}
        </Item>
      )}
      {onEdit && (
        <Item onSelect={onEdit}>
          <Pencil aria-hidden />
          {copy.edit}
        </Item>
      )}
      {onRetry && (
        <Item disabled={retryDisabled} onSelect={onRetry}>
          <Refresh aria-hidden />
          {copy.retry}
        </Item>
      )}
      {onFindAnswer && (
        <Item disabled={findDisabled} onSelect={onFindAnswer}>
          <Search aria-hidden />
          {copy.findAnswer}
        </Item>
      )}
      {confirmReport && (
        <Item disabled={reported} onSelect={confirmReport}>
          <Flag aria-hidden />
          {copy.report}
        </Item>
      )}
      {confirmDelete && (
        <>
          <Separator />
          <Item onSelect={confirmDelete} variant="destructive">
            <Trash2 aria-hidden />
            {copy.delete}
          </Item>
        </>
      )}
    </>
  )
}

export function MatrixMessageDropdownOverlay({
  menuItems,
  onCloseAutoFocus,
  onOpenChange,
  open,
  openedByKeyboardRef,
  triggerRef
}: {
  menuItems: MatrixMessageMenuItemsProps & { chooseReaction(): void }
  onCloseAutoFocus(event: Event): void
  onOpenChange(open: boolean): void
  open: boolean
  openedByKeyboardRef: RefObject<boolean>
  triggerRef: RefObject<HTMLButtonElement | null>
}) {
  const interactedOutsideRef = useRef(false)

  return (
    <DropdownMenu onOpenChange={onOpenChange} open={open}>
      <DropdownMenuTrigger asChild>
        <span aria-hidden className="pointer-events-none absolute inset-0" tabIndex={-1} />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        className="min-w-44"
        onCloseAutoFocus={event => {
          onCloseAutoFocus(event)

          if (!event.defaultPrevented) {
            event.preventDefault()

            if (!interactedOutsideRef.current) {
              triggerRef.current?.focus()
            }
          }

          interactedOutsideRef.current = false
        }}
        onFocus={event => {
          if (!openedByKeyboardRef.current || event.target !== event.currentTarget) {
            return
          }

          openedByKeyboardRef.current = false
          event.currentTarget
            .querySelector<HTMLElement>(
              '[role="menuitem"]:not([data-disabled]), [role="menuitemcheckbox"]:not([data-disabled]), [role="menuitemradio"]:not([data-disabled])'
            )
            ?.focus()
        }}
        onInteractOutside={event => {
          if (!triggerRef.current?.contains(event.target as Node)) {
            interactedOutsideRef.current = true
          }
        }}
        onPointerDownOutside={event => {
          if (triggerRef.current?.contains(event.target as Node)) {
            event.preventDefault()
          }
        }}
      >
        <MatrixMessageMenuItems {...menuItems} surface="dropdown" />
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export function MatrixMessageContextMenuOverlay({
  menuItems,
  onCloseAutoFocus,
  openRequest
}: {
  menuItems: MatrixMessageMenuItemsProps & { chooseReaction(): void }
  onCloseAutoFocus(event: Event): void
  openRequest: MessageContextMenuOpenRequest
}) {
  const triggerRef = useRef<HTMLSpanElement>(null)
  const lastSeq = useRef(0)

  useLayoutEffect(() => {
    if (openRequest.seq === lastSeq.current || !triggerRef.current) {
      return
    }

    lastSeq.current = openRequest.seq
    triggerRef.current.dispatchEvent(
      new window.MouseEvent('contextmenu', {
        bubbles: true,
        cancelable: true,
        button: 2,
        clientX: openRequest.x,
        clientY: openRequest.y
      })
    )
  }, [openRequest])

  return (
    <ContextMenu>
      <ContextMenuTrigger
        aria-hidden
        data-matrix-synthetic-context-trigger
        ref={triggerRef}
        style={{ display: 'none' }}
      />
      <ContextMenuContent
        className="min-w-44"
        data-matrix-message-context-menu
        onCloseAutoFocus={onCloseAutoFocus}
        onFocus={event => {
          if (!openRequest.keyboard || event.target !== event.currentTarget) {
            return
          }

          event.currentTarget
            .querySelector<HTMLElement>(
              '[role="menuitem"]:not([data-disabled]), [role="menuitemcheckbox"]:not([data-disabled]), [role="menuitemradio"]:not([data-disabled])'
            )
            ?.focus()
        }}
      >
        <MatrixMessageMenuItems {...menuItems} surface="context" />
      </ContextMenuContent>
    </ContextMenu>
  )
}

export function MatrixMessageReactionPicker({
  onOpenChange,
  open,
  react,
  triggerRef
}: {
  onOpenChange(open: boolean): void
  open: boolean
  react: MatrixMessageReactAction
  triggerRef: RefObject<HTMLButtonElement | null>
}) {
  const mine = new Set(react.reactions.filter(reaction => reaction.own).map(reaction => reaction.key))

  return (
    <Popover onOpenChange={onOpenChange} open={open}>
      <PopoverAnchor virtualRef={triggerRef as RefObject<HTMLElement>} />
      <PopoverContent
        align="end"
        className="w-auto p-1"
        data-matrix-reaction-picker
        // The picker has no trigger of its own: closing it returns focus to the "…".
        onCloseAutoFocus={event => {
          event.preventDefault()
          triggerRef.current?.focus()
        }}
        side="top"
      >
        {open ? (
          <Suspense fallback={null}>
            <LazyMatrixEmojiPicker
              chosen={mine}
              onPick={key => {
                onOpenChange(false)
                react.onReact(key, !mine.has(key))
              }}
            />
          </Suspense>
        ) : null}
      </PopoverContent>
    </Popover>
  )
}
