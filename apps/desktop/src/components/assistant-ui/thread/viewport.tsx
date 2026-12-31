import {
  type CSSProperties,
  type FC,
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef
} from 'react'
import { useStickToBottom } from 'use-stick-to-bottom'

import { cn } from '@/lib/utils'
import {
  onScrollToBottomRequest,
  onThreadEditClose,
  onThreadEditOpen,
  resetThreadScroll,
  setThreadAtBottom
} from '@/store/thread-scroll'
import { isSecondaryWindow } from '@/store/windows'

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
  /** The transcript is a form to read from its first line, such as the welcome card: it opens there and is not followed to its end. */
  startAtTop?: boolean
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
  startAtTop = false,
  virtualized = false
}: UseTranscriptViewportOptions) {
  const startAtTopRef = useRef(startAtTop)
  startAtTopRef.current = startAtTop

  const { scrollRef, contentRef, isAtBottom, scrollToBottom, state: follow, stopScroll } = useStickToBottom({
    initial: 'instant',
    resize: 'instant',
    targetScrollTop: end => (startAtTopRef.current ? 0 : end)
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
    el.scrollTop = startAtTop ? 0 : el.scrollHeight
    void scrollToBottom('instant')
  }, [scrollRef, scrollToBottom, sessionKey, skipSessionPinRef, startAtTop])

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

      if (startAtTopRef.current || !openingRef.current || !follow.isAtBottom || animating || skipSessionPinRef?.current || !el.clientHeight) {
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
                ? { paddingBottom: 'calc(2rem + var(--atum-dock-height, 0px))' }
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
