import { ThreadPrimitive, useAuiEvent, useAuiState } from '@assistant-ui/react'
import {
  type ComponentProps,
  type CSSProperties,
  type FC,
  memo,
  type ReactNode,
  startTransition,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState
} from 'react'
import { useStickToBottom } from 'use-stick-to-bottom'

import { useI18n } from '@/i18n'
import { cn } from '@/lib/utils'
import {
  onScrollToBottomRequest,
  onThreadEditClose,
  onThreadEditOpen,
  resetThreadScroll,
  setThreadAtBottom
} from '@/store/thread-scroll'
import { isSecondaryWindow } from '@/store/windows'

import { MessageRenderBoundary } from '../message-render-boundary'

type ThreadMessageComponents = ComponentProps<typeof ThreadPrimitive.MessageByIndex>['components']

/**
 * `id` is the group's first message ID (search reveal, anchors and history paging match on it).
 * `key` is its React identity when it differs from `id`: a message that changes ID while staying the
 * same message (an outgoing echo becoming the SDK's pending event, then the server's) keeps one key,
 * so its turn is never unmounted and remounted.
 */
export type MessageGroup = { id: string; key?: string; weight: number } & (
  | { index: number; kind: 'standalone' }
  | { indices: number[]; kind: 'turn' }
)

export type MessageSignatureRow =
  | readonly [index: number, id: string, role: string, weight: number]
  | readonly [index: number, id: string, role: string, weight: number, renderKey: string]

/** A message's stable render identity, when the host gives one (`metadata.custom.renderKey`). */
export function messageRenderKey(message: { metadata?: unknown }): string | undefined {
  const custom = (message.metadata as { custom?: { renderKey?: unknown } } | undefined)?.custom
  const key = custom?.renderKey

  return typeof key === 'string' && key ? key : undefined
}

/** Deterministic primitive tuples keep arbitrary message IDs separate from role and weight. */
export function serializeMessageSignature(rows: readonly MessageSignatureRow[]): string {
  return rows.length ? JSON.stringify(rows) : ''
}

/** The signature is internal state derived above; JSON preserves every string code point. */
export function parseMessageSignature(signature: string) {
  if (!signature) {
    return []
  }

  return (JSON.parse(signature) as MessageSignatureRow[]).map(([index, id, role, weight, renderKey]) => ({
    id,
    index: Number(index),
    role,
    weight: Number(weight) || 1,
    ...(typeof renderKey === 'string' && renderKey ? { renderKey } : {})
  }))
}

// DOM is bounded by a rendered-PART budget, not a message/turn count: a single
// assistant message folds every tool call into a part, so heavy sessions are
// ~40 turns / ~100 messages but ~1000 parts — and parts are what drive node
// count. "Show earlier" prepends another page; whole turns stay intact so the
// sticky human bubble never loses its turn. This is the long-session perf lever
// WITHOUT a virtualizer — pure rendering, never touches scrollTop, so it can't
// fight use-stick-to-bottom (the single scroll owner).
const RENDER_BUDGET = 300
// On session switch, paint a small budget first (enough for the bottom turn(s)
// the user actually sees after scroll-to-bottom), then bump to the full budget
// in a requestAnimationFrame — defers the heavy markdown+syntax-highlight render
// past the initial commit, so the switch feels instant.
const FIRST_PAINT_BUDGET = 60

interface ThreadMessageListProps {
  clampToComposer: boolean
  /** The composer floats over the column's foot (it reports its height as `--atum-dock-height`):
   * the transcript runs to the bottom edge and keeps that much clear so the last message can
   * scroll fully above it. */
  dockClearance?: boolean
  components: ThreadMessageComponents
  emptyPlaceholder?: ReactNode
  /** The conversation's first item, above its first message: the first run's welcome, which stays
   * with the chat until the person has answered it. Shown only while nothing earlier is folded away. */
  leading?: ReactNode
  /** A linked app can publish its first cursor after the room history is exhausted. */
  hasEarlierAppHistory?: boolean
  /** Fetch one older server page when the person reaches the start of loaded history. */
  loadEarlier?: () => Promise<boolean>
  loadingIndicator?: ReactNode
  /** Search may ask the bounded renderer to expose one already-loaded message. */
  revealMessageId?: string
  sessionKey?: string | null
}

// Group each user message with the assistant turn(s) that follow it so the
// human bubble can `position: sticky` against the scroller across its whole
// turn (see StickyHumanMessageContainer in thread.tsx).
export function buildGroups(signature: string, pairReplies = true): MessageGroup[] {
  if (!signature) {
    return []
  }

  const messages = parseMessageSignature(signature)

  const groups: MessageGroup[] = []
  // Every React key in the list, so a render key can never collide with another group's key (a
  // retried transaction, or a raw ID that happens to spell one): the later group keeps its own ID.
  const used = new Set<string>()

  const keyed = (id: string, renderKey: string | undefined, index: number): { key?: string } => {
    if (renderKey && renderKey !== id && !used.has(renderKey)) {
      used.add(renderKey)

      return { key: renderKey }
    }

    if (!used.has(id)) {
      used.add(id)

      return {}
    }

    const fallback = `${id}\u0000${index}`
    used.add(fallback)

    return { key: fallback }
  }

  for (let i = 0; i < messages.length; i++) {
    const message = messages[i]

    if (!pairReplies || message.role !== 'user') {
      groups.push({
        id: message.id,
        ...keyed(message.id, message.renderKey, message.index),
        index: message.index,
        kind: 'standalone',
        weight: message.weight
      })

      continue
    }

    const key = keyed(message.id, message.renderKey, message.index)

    const indices = [message.index]
    let weight = message.weight

    while (i + 1 < messages.length && messages[i + 1].role !== 'user') {
      weight += messages[++i].weight
      indices.push(messages[i].index)
    }

    groups.push({ id: message.id, ...key, indices, kind: 'turn', weight })
  }

  return groups
}

// Walk turns newest-first, summing their part weights until the budget is met;
// everything before the first kept turn is hidden. Returns the index of that
// first visible group.
export function firstVisibleGroupIndex(groups: readonly MessageGroup[], budget: number): number {
  let firstVisible = groups.length

  for (let i = groups.length - 1, weight = 0; i >= 0; i--) {
    weight += groups[i].weight
    firstVisible = i

    if (weight >= budget) {
      break
    }
  }

  return firstVisible
}

/** Parts that must be rendered to expose one message while keeping the newer tail present. */
export function messageRevealBudget(groups: readonly MessageGroup[], messageIndex: number): number {
  const groupIndex = groups.findIndex(group =>
    group.kind === 'turn' ? group.indices.includes(messageIndex) : group.index === messageIndex
  )

  return groupIndex < 0 ? 0 : groups.slice(groupIndex).reduce((total, group) => total + group.weight, 0)
}

/** Rows on screen, top first, with each row's offset from the viewport's top edge. */
export type TranscriptAnchor = readonly { row: Element; top: number }[]

/** Capture the rows the reader can see. Rows are keyed by group ID, so React keeps these nodes across a
 * prepend, except a leading reply that the page's user message pulls into its turn: the next row covers it. */
export function transcriptAnchor(viewport: HTMLElement): TranscriptAnchor {
  const { bottom, top: edge } = viewport.getBoundingClientRect()
  const anchor: { row: Element; top: number }[] = []

  for (const row of viewport.querySelectorAll('[data-transcript-row]')) {
    const rect = row.getBoundingClientRect()

    if (rect.bottom > edge) {
      anchor.push({ row, top: rect.top - edge })
    }

    if (rect.top >= bottom) {
      break
    }
  }

  return anchor
}

/** Put the first surviving row back at its offset. Only content above it moves it, so a live append below
 * is a no-op, and a native scroll-anchoring adjustment that already ran leaves nothing to correct. */
export function restoreTranscriptAnchor(viewport: HTMLElement, anchor: TranscriptAnchor) {
  const kept = anchor.find(({ row }) => row.isConnected)

  if (!kept) {
    return
  }

  const delta = kept.row.getBoundingClientRect().top - viewport.getBoundingClientRect().top - kept.top

  if (delta) {
    viewport.scrollTop += delta
  }
}

/** A history page introduces a new oldest ID while retaining part of the prior window. */
export function transcriptPagePrepended(
  previousMessageIds: ReadonlySet<string>,
  messageIds: readonly string[]
): boolean {
  const oldest = messageIds[0]

  return Boolean(oldest) && !previousMessageIds.has(oldest) && messageIds.some(id => previousMessageIds.has(id))
}

// content-visibility:auto skips off-screen turns for perf, but with
// contain-intrinsic-size:auto the browser only remembers a turn's size AFTER
// it has rendered. A turn that finishes streaming near the bottom may have had
// its (smaller) mid-stream size remembered; when it scrolls just off the top
// edge and gets skipped, it snaps back to that stale height, shifting content
// down. With overflow-anchor:none (the viewport can't self-correct) the
// stick-to-bottom lock drifts and the view creeps up over older turns — the
// "long session eventually shows old responses" glitch.
//
// Keep the newest N turns always-rendered so a turn is only ever virtualized
// once its layout has settled at its final size (remembered == real → skipping
// it changes no height). Off-screen OLDER turns still skip, so the dialog/popover
// recalc win on long transcripts is preserved (that scales with the hundreds of
// old turns, not this small live tail).
export const LIVE_TAIL_GROUPS = 6

/** True when a visible group is old enough to virtualize (outside the live tail). */
export function isVirtualizedGroup(indexInVisible: number, visibleCount: number, liveTail = LIVE_TAIL_GROUPS): boolean {
  return indexInVisible < visibleCount - liveTail
}

/** Passes to settle an opening transcript inside one frame. */
const MAX_PIN_PASSES = 5

/** The reader taking hold of the transcript. From here on only use-stick-to-bottom follows it. */
const READER_INPUTS = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const

export interface UseTranscriptViewportOptions {
  hasEarlierAppHistory?: boolean
  hasItems: boolean
  loadEarlier?: () => Promise<boolean>
  messageIds: readonly string[]
  sessionKey?: string | null
  /** True when the caller is using virtualized positioning (anchor restore is skipped). */
  virtualized?: boolean
  /** Extra render dependency that should trigger pending anchor restoration (e.g., renderBudget). */
  restoreDep?: unknown
  /** Called on session change before resetting pagination state. */
  onSessionReset?: () => void
  /** Called before the reader's own jump to the bottom (e.g., virtualizer.scrollToIndex(last)). */
  onScrollToEnd?: () => void
  /** Called after each pin of an opening transcript, before paint, so a virtualizer renders the rows now in view. */
  onPinned?: (viewport: HTMLElement) => void
  /** When true, skip the session-switch bottom pin (e.g., jumping to a specific message). */
  skipSessionPinRef?: React.RefObject<boolean>
  /** Called when scrolled near the top and local hidden items should expand before calling `loadEarlier`. */
  onExpandLocalEarlier?: () => boolean
  /** Called when a prepended page arrives; return true to defer anchor restore until next layout pass. */
  onPagePrepended?: () => boolean
}

/**
 * Shared scroll-pinning, edit-hold, and upward history-pagination lifecycle for both
 * `ThreadMessageList` and `MatrixVirtualTimeline`.
 */
export function useTranscriptViewport({
  hasEarlierAppHistory = false,
  hasItems,
  loadEarlier,
  messageIds,
  onExpandLocalEarlier,
  onPagePrepended,
  onPinned,
  onScrollToEnd,
  onSessionReset,
  restoreDep,
  sessionKey,
  skipSessionPinRef,
  virtualized = false
}: UseTranscriptViewportOptions) {
  const { scrollRef, contentRef, isAtBottom, scrollToBottom, state: follow, stopScroll } = useStickToBottom({
    initial: 'instant',
    resize: 'instant'
  })

  const restoreAnchorRef = useRef<TranscriptAnchor | null>(null)
  const historyBusyRef = useRef(false)
  const historyHasMoreRef = useRef(true)
  const historyGenerationRef = useRef(0)
  const historyPageRef = useRef<{ messageIds: ReadonlySet<string>; received: boolean } | null>(null)
  const openingRef = useRef(false)
  const virtualizedRef = useRef(virtualized)
  virtualizedRef.current = virtualized

  // Before paint: the next chat never shows this one's scrolled-up state for a frame.
  useLayoutEffect(() => setThreadAtBottom(isAtBottom), [isAtBottom])
  useLayoutEffect(() => () => resetThreadScroll(), [])

  const scrollToEnd = useCallback(() => {
    onScrollToEnd?.()
    void scrollToBottom()
  }, [onScrollToEnd, scrollToBottom])

  useEffect(() => onScrollToBottomRequest(scrollToEnd), [scrollToEnd])

  const endEditHold = useCallback(() => {
    scrollRef.current?.removeAttribute('data-editing')
  }, [scrollRef])

  const beginEditHold = useCallback(() => {
    const el = scrollRef.current

    if (!el) {
      return
    }

    endEditHold()
    stopScroll()
    el.setAttribute('data-editing', 'true')
  }, [endEditHold, scrollRef, stopScroll])

  useEffect(() => onThreadEditOpen(beginEditHold), [beginEditHold])
  useEffect(() => onThreadEditClose(endEditHold), [endEditHold])
  useEffect(() => () => endEditHold(), [endEditHold])

  useLayoutEffect(() => {
    historyGenerationRef.current++
    historyBusyRef.current = false
    historyHasMoreRef.current = true
    historyPageRef.current = null
    restoreAnchorRef.current = null
    onSessionReset?.()
  }, [onSessionReset, sessionKey])

  useLayoutEffect(() => {
    const el = scrollRef.current

    if (!el || skipSessionPinRef?.current) {
      return
    }

    openingRef.current = true
    el.scrollTop = el.scrollHeight
    void scrollToBottom('instant')
  }, [scrollRef, scrollToBottom, sessionKey, skipSessionPinRef])

  // use-stick-to-bottom follows growth one frame late, so a chat still being laid out (measured rows,
  // the composer dock's height, highlighted code) would paint short of its end and then jump. Until the
  // reader first touches the transcript, growth is followed in the same frame: ResizeObserver runs after
  // layout and before paint.
  useLayoutEffect(() => {
    const el = scrollRef.current
    const content = contentRef.current

    if (!el || !content || typeof ResizeObserver === 'undefined') {
      return
    }

    const pin = () => {
      const animating = follow.animation && follow.animation.behavior !== 'instant'

      if (!openingRef.current || !follow.isAtBottom || animating || skipSessionPinRef?.current || !el.clientHeight) {
        return
      }

      // Rows rendered at the new offset can change the height again; settle it within this frame.
      for (let pass = 0; pass < MAX_PIN_PASSES; pass++) {
        const height = el.scrollHeight
        el.scrollTop = height
        onPinned?.(el)

        if (el.scrollHeight === height) {
          return
        }
      }
    }

    const release = () => {
      openingRef.current = false
    }

    const observer = new ResizeObserver(pin)
    observer.observe(content)
    observer.observe(el)
    READER_INPUTS.forEach(type => el.addEventListener(type, release, { capture: true, passive: true }))

    return () => {
      observer.disconnect()
      READER_INPUTS.forEach(type => el.removeEventListener(type, release, { capture: true }))
    }
  }, [contentRef, follow, hasItems, onPinned, scrollRef, sessionKey, skipSessionPinRef])

  useLayoutEffect(() => {
    const el = scrollRef.current
    const page = historyPageRef.current

    if (page && !page.received) {
      if (!transcriptPagePrepended(page.messageIds, messageIds)) {
        return
      }

      page.received = true

      if (onPagePrepended?.()) {
        return
      }
    }

    if (el && !virtualized && restoreAnchorRef.current) {
      restoreTranscriptAnchor(el, restoreAnchorRef.current)
    }

    restoreAnchorRef.current = null

    if (page?.received) {
      historyPageRef.current = null
    }
  }, [messageIds, onPagePrepended, restoreDep, scrollRef, virtualized])

  useEffect(() => {
    const el = scrollRef.current

    if (!el || !loadEarlier || !hasItems) {
      return
    }

    let frame = 0

    const atStart = () => {
      frame = 0

      if (
        el.scrollTop > 48 ||
        el.scrollHeight <= el.clientHeight ||
        historyBusyRef.current ||
        (!historyHasMoreRef.current && !hasEarlierAppHistory)
      ) {
        return
      }

      if (onExpandLocalEarlier?.()) {
        return
      }

      historyBusyRef.current = true
      restoreAnchorRef.current = virtualizedRef.current ? null : transcriptAnchor(el)
      const generation = historyGenerationRef.current
      const pending = { messageIds: new Set(messageIds), received: false }
      historyPageRef.current = pending

      void loadEarlier()
        .then(hasMore => {
          if (historyGenerationRef.current === generation) {
            historyHasMoreRef.current = hasMore
          }
        })
        .catch(() => {})
        .finally(() => {
          if (historyGenerationRef.current === generation) {
            historyBusyRef.current = false
          }

          requestAnimationFrame(() =>
            requestAnimationFrame(() => {
              if (
                historyGenerationRef.current === generation &&
                historyPageRef.current === pending &&
                !pending.received
              ) {
                historyPageRef.current = null
                restoreAnchorRef.current = null
              }
            })
          )
        })
    }

    const onScroll = () => {
      if (historyPageRef.current && !historyPageRef.current.received && restoreAnchorRef.current) {
        restoreAnchorRef.current = transcriptAnchor(el)

        return
      }

      if (!frame) {
        frame = requestAnimationFrame(atStart)
      }
    }

    el.addEventListener('scroll', onScroll, { passive: true })

    return () => {
      el.removeEventListener('scroll', onScroll)
      cancelAnimationFrame(frame)
    }
  }, [hasEarlierAppHistory, hasItems, loadEarlier, messageIds, onExpandLocalEarlier, scrollRef])

  const captureAnchor = useCallback(() => {
    const el = scrollRef.current
    restoreAnchorRef.current = el ? transcriptAnchor(el) : null
  }, [scrollRef])

  return { captureAnchor, contentRef, isAtBottom, scrollRef, scrollToBottom, scrollToEnd, stopScroll }
}

export interface TranscriptViewportShellProps {
  children: ReactNode
  clampToComposer: boolean
  contentRef: React.RefCallback<HTMLDivElement>
  dockClearance?: boolean
  emptyPlaceholder?: ReactNode
  isAtBottom: boolean
  loadingIndicator?: ReactNode
  renderEmpty: boolean
  rootAttr?: string
  rootRef?: React.RefObject<HTMLDivElement | null>
  scrollRef: React.RefCallback<HTMLDivElement>
  viewportStyle?: CSSProperties
}

export const TranscriptViewportShell: FC<TranscriptViewportShellProps> = ({
  children,
  clampToComposer,
  contentRef,
  dockClearance = false,
  emptyPlaceholder,
  isAtBottom,
  loadingIndicator,
  renderEmpty,
  rootAttr,
  rootRef,
  scrollRef,
  viewportStyle
}) => {
  const secondaryWindow = isSecondaryWindow()
  const secondaryTitlebarGap = 'calc(var(--titlebar-height) + 0.75rem)'
  const threadContentTopPad = secondaryWindow
    ? 'pt-[calc(var(--titlebar-height)+0.75rem)]'
    : 'pt-[calc(var(--titlebar-height)-0.5rem)]'

  return (
    <div
      className="relative min-h-0 max-w-full overflow-hidden contain-[layout_paint]"
      data-matrix-virtual-transcript={rootAttr}
      ref={rootRef}
      style={
        {
          height: clampToComposer ? 'var(--thread-viewport-height)' : '100%',
          ...(secondaryWindow ? { '--sticky-human-top': secondaryTitlebarGap } : {})
        } as CSSProperties
      }
    >
      {secondaryWindow && (
        <div
          aria-hidden="true"
          className="absolute inset-x-0 top-0 z-10 h-(--titlebar-height) bg-background [-webkit-app-region:drag]"
        />
      )}
      <div
        aria-live="polite"
        aria-relevant="additions"
        className="size-full overflow-x-hidden overflow-y-auto overscroll-contain"
        data-following={isAtBottom ? 'true' : 'false'}
        data-slot="aui_thread-viewport"
        ref={scrollRef}
        role="log"
        style={viewportStyle}
      >
        {renderEmpty ? (
          <div
            className="mx-auto grid min-h-full w-full max-w-(--composer-width) min-w-0 grid-cols-1 grid-rows-[minmax(0,1fr)_auto] gap-(--conversation-turn-gap) px-6 py-8"
            data-slot="aui_thread-content"
            style={
              dockClearance
                ? { paddingBottom: 'calc(2rem + var(--thread-empty-dock-clearance, var(--atum-dock-height, 0px)))' }
                : undefined
            }
          >
            {emptyPlaceholder}
          </div>
        ) : (
          <div
            className={cn('mx-auto flex w-full max-w-(--composer-width) min-w-0 flex-col px-6', threadContentTopPad)}
            data-slot="aui_thread-content"
            ref={contentRef}
          >
            {children}
            {loadingIndicator}
            {clampToComposer && (
              <div
                aria-hidden="true"
                className="shrink-0"
                data-slot="aui_composer-clearance"
                style={{ height: 'var(--thread-last-message-clearance)' }}
              />
            )}
            {dockClearance && (
              <div
                aria-hidden="true"
                className="shrink-0"
                data-slot="aui_dock-clearance"
                style={{ height: 'calc(0.5rem + var(--atum-dock-height, 0px))' }}
              />
            )}
          </div>
        )}
      </div>
    </div>
  )
}

const ThreadMessageListInner: FC<ThreadMessageListProps> = ({
  clampToComposer,
  components,
  dockClearance = false,
  emptyPlaceholder,
  leading,
  hasEarlierAppHistory = false,
  loadEarlier,
  loadingIndicator,
  revealMessageId,
  sessionKey
}) => {
  const messageSignature = useAuiState(s =>
    serializeMessageSignature(
      s.thread.messages.map((message, index): MessageSignatureRow => {
        const renderKey = messageRenderKey(message)
        const weight = message.content?.length ?? 1

        return renderKey ? [index, message.id, message.role, weight, renderKey] : [index, message.id, message.role, weight]
      })
    )
  )

  const groups = useMemo(() => buildGroups(messageSignature), [messageSignature])
  const messageIds = useMemo(
    () => parseMessageSignature(messageSignature).map(message => message.id),
    [messageSignature]
  )

  const { t } = useI18n()

  const revealMessageIndex = useAuiState(state =>
    revealMessageId ? state.thread.messages.findIndex(message => message.id === revealMessageId) : -1
  )

  const revealBudget = messageRevealBudget(groups, revealMessageIndex)
  const renderEmpty = groups.length === 0 && Boolean(emptyPlaceholder) && !loadingIndicator
  const [renderBudget, setRenderBudget] = useState(FIRST_PAINT_BUDGET)

  const hasGroups = groups.length > 0
  const [budgetSessionKey, setBudgetSessionKey] = useState(sessionKey)
  const [hadGroups, setHadGroups] = useState(hasGroups)

  if (budgetSessionKey !== sessionKey) {
    setBudgetSessionKey(sessionKey)
    setHadGroups(hasGroups)
    setRenderBudget(FIRST_PAINT_BUDGET)
  } else if (hadGroups !== hasGroups) {
    setHadGroups(hasGroups)

    if (hasGroups) {
      setRenderBudget(FIRST_PAINT_BUDGET)
    }
  }

  useEffect(() => {
    if (renderBudget >= RENDER_BUDGET) {
      return
    }

    const rafId = requestAnimationFrame(() => {
      startTransition(() => setRenderBudget(budget => Math.max(budget, RENDER_BUDGET)))
    })

    return () => cancelAnimationFrame(rafId)
  }, [renderBudget])

  useEffect(() => {
    if (revealBudget <= renderBudget) {
      return
    }

    startTransition(() => setRenderBudget(budget => Math.max(budget, revealBudget)))
  }, [renderBudget, revealBudget])

  const hiddenCount = firstVisibleGroupIndex(groups, renderBudget)
  const visibleGroups = hiddenCount > 0 ? groups.slice(hiddenCount) : groups
  const hiddenCountRef = useRef(hiddenCount)
  hiddenCountRef.current = hiddenCount
  const captureAnchorRef = useRef<() => void>(() => {})

  const showEarlier = useCallback(() => {
    captureAnchorRef.current()
    setRenderBudget(budget => budget + RENDER_BUDGET)
  }, [])

  const onExpandLocalEarlier = useCallback(() => {
    if (hiddenCountRef.current > 0) {
      showEarlier()

      return true
    }

    return false
  }, [showEarlier])

  const onPagePrepended = useCallback(() => {
    if (hiddenCountRef.current > 0) {
      setRenderBudget(budget => budget + RENDER_BUDGET)

      return true
    }

    return false
  }, [])

  const { captureAnchor, contentRef, isAtBottom, scrollRef, scrollToBottom } = useTranscriptViewport({
    hasEarlierAppHistory,
    hasItems: groups.length > 0,
    loadEarlier,
    messageIds,
    onExpandLocalEarlier,
    onPagePrepended,
    restoreDep: renderBudget,
    sessionKey
  })

  captureAnchorRef.current = captureAnchor

  useAuiEvent('thread.runStart', () => void scrollToBottom())

  return (
    <TranscriptViewportShell
      clampToComposer={clampToComposer}
      contentRef={contentRef as React.RefCallback<HTMLDivElement>}
      dockClearance={dockClearance}
      emptyPlaceholder={emptyPlaceholder}
      isAtBottom={isAtBottom}
      loadingIndicator={loadingIndicator}
      renderEmpty={renderEmpty}
      scrollRef={scrollRef as React.RefCallback<HTMLDivElement>}
    >
      {leading && hiddenCount === 0 && (
        <div className="pb-(--conversation-turn-gap)" data-slot="aui_thread-leading">
          {leading}
        </div>
      )}
      {hiddenCount > 0 && (
        <button
          className="mx-auto mb-(--conversation-turn-gap) rounded-full border border-border/65 bg-(--composer-fill) px-3 py-1 text-xs text-muted-foreground hover:text-foreground"
          onClick={showEarlier}
          type="button"
        >
          {t.assistant.thread.showEarlier}
        </button>
      )}
      {visibleGroups.map((group, indexInVisible) => (
        <div
          className={cn(
            'flex min-w-0 flex-col gap-(--conversation-turn-gap) pb-(--conversation-turn-gap)',
            isVirtualizedGroup(indexInVisible, visibleGroups.length) &&
              '[contain-intrinsic-size:auto_37.5rem] [content-visibility:auto]'
          )}
          data-transcript-row=""
          key={group.key ?? group.id}
        >
          <MessageRenderBoundary resetKey={messageSignature}>
            {group.kind === 'turn' ? (
              <div
                className="composer-human-ai-pair-container relative flex min-w-0 flex-col gap-(--conversation-turn-gap)"
                data-slot="aui_turn-pair"
              >
                {group.indices.map((index, offset) =>
                  offset === 0 && group.key ? (
                    <ThreadPrimitive.Unstable_MessageById components={components} key="owner" messageId={group.id} />
                  ) : (
                    <ThreadPrimitive.MessageByIndex components={components} index={index} key={index} />
                  )
                )}
              </div>
            ) : (
              <ThreadPrimitive.MessageByIndex components={components} index={group.index} />
            )}
          </MessageRenderBoundary>
        </div>
      ))}
    </TranscriptViewportShell>
  )
}

export const ThreadMessageList = memo(ThreadMessageListInner)
