import { defaultRangeExtractor, measureElement, observeElementRect, type Range, useVirtualizer } from '@tanstack/react-virtual'
import {
  type CSSProperties,
  memo,
  type ReactElement,
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState
} from 'react'
import { useStickToBottom } from 'use-stick-to-bottom'

import {
  LIVE_TAIL_GROUPS,
  restoreTranscriptAnchor,
  type TranscriptAnchor,
  transcriptAnchor,
  transcriptPagePrepended
} from '@/components/assistant-ui/thread/list'
import { ThreadScrollToBottomButton } from '@/components/assistant-ui/thread/scroll-to-bottom'
import { useReducedMotion } from '@/hooks/use-reduced-motion'
import { cn } from '@/lib/utils'
import {
  onScrollToBottomRequest,
  onThreadEditClose,
  onThreadEditOpen,
  resetThreadScroll,
  setThreadAtBottom
} from '@/store/thread-scroll'
import { isSecondaryWindow } from '@/store/windows'

/**
 * Timelines up to this many messages render in plain flex flow so short chats
 * and unit tests avoid positioning overhead; larger timelines activate `@tanstack/react-virtual`.
 */
export const MATRIX_VIRTUALIZE_THRESHOLD = 40

/** Fallback height estimate per row before `measureElement` reports actual layout height. */
const DEFAULT_ROW_ESTIMATE_PX = 96

/** Default viewport rect used when JSDOM reports 0×0 layout dimensions. */
const JSDOM_INITIAL_RECT = { width: 800, height: 600 }

/** Overscan rows kept mounted above and below the visible window. */
const VIRTUAL_OVERSCAN = 8

type JumpHandler = (eventId: string) => boolean

const transcriptJumpHandlers = new WeakMap<HTMLElement, JumpHandler>()

/**
 * Registers a virtualized transcript jump handler on a container element (such as
 * `[data-matrix-channel-transcript]`) so `jumpToMessage` can scroll off-screen virtualized
 * items into view before highlighting them.
 */
export function registerTranscriptJumpHandler(container: HTMLElement, handler: JumpHandler): () => void {
  transcriptJumpHandlers.set(container, handler)

  return () => {
    if (transcriptJumpHandlers.get(container) === handler) {
      transcriptJumpHandlers.delete(container)
    }
  }
}

/**
 * Invokes any registered virtualized jump handler inside `root` (or on `root` itself) so
 * an off-screen message is scrolled into the virtual window and mounted.
 */
export function ensureVirtualMessageMounted(eventId: string, root: ParentNode = window.document): boolean {
  if (root instanceof HTMLElement) {
    const direct = transcriptJumpHandlers.get(root)

    if (direct?.(eventId)) {
      return true
    }
  }

  for (const node of root.querySelectorAll<HTMLElement>('[data-matrix-virtual-transcript]')) {
    if (transcriptJumpHandlers.get(node)?.(eventId)) {
      return true
    }
  }

  return false
}

export interface MatrixVirtualTimelineRow {
  id: string
  renderKey?: string
}

export interface MatrixVirtualTimelineProps<T extends MatrixVirtualTimelineRow = MatrixVirtualTimelineRow> {
  clampToComposer: boolean
  dockClearance?: boolean
  emptyPlaceholder?: ReactNode
  hasEarlierAppHistory?: boolean
  items: readonly T[]
  leading?: ReactNode
  loadEarlier?: () => Promise<boolean>
  loadingIndicator?: ReactNode
  mountMessageId?: string
  renderItem: (item: T, index: number) => ReactNode
  revealMessageId?: string
  sessionKey?: string | null
  /** Override the row-count threshold for activating virtualization (defaults to 40). */
  virtualizeThreshold?: number
}

export type MatrixVirtualizedTranscriptProps<T extends MatrixVirtualTimelineRow = MatrixVirtualTimelineRow> =
  MatrixVirtualTimelineProps<T>

function computeUniqueRowKeys<T extends MatrixVirtualTimelineRow>(items: readonly T[]): string[] {
  const used = new Set<string>()

  return items.map((item, index) => {
    const preferred = item.renderKey

    if (preferred && !used.has(preferred)) {
      used.add(preferred)

      return preferred
    }

    if (!used.has(item.id)) {
      used.add(item.id)

      return item.id
    }

    const fallback = `${item.id}\u0000${index}`
    used.add(fallback)

    return fallback
  })
}

const TimelineRowContent = memo(function TimelineRowContent({
  index,
  item,
  renderItem
}: {
  index: number
  item: MatrixVirtualTimelineRow
  renderItem: (item: MatrixVirtualTimelineRow, index: number) => ReactNode
}) {
  return <>{renderItem(item, index)}</>
})

function MatrixVirtualTimelineInner<T extends MatrixVirtualTimelineRow>({
  clampToComposer,
  dockClearance = false,
  emptyPlaceholder,
  hasEarlierAppHistory = false,
  items,
  leading,
  loadEarlier,
  loadingIndicator,
  mountMessageId,
  renderItem,
  revealMessageId,
  sessionKey,
  virtualizeThreshold = MATRIX_VIRTUALIZE_THRESHOLD
}: MatrixVirtualTimelineProps<T>) {
  const rowKeys = useMemo(() => computeUniqueRowKeys(items), [items])
  const messageIds = useMemo(() => items.map(item => item.id), [items])
  const reduceMotion = useReducedMotion()
  const [pinnedEventId, setPinnedEventId] = useState<string | null>(null)
  const revealRowIndex = revealMessageId ? messageIds.indexOf(revealMessageId) : -1
  const mountedId = pinnedEventId ?? mountMessageId
  const pinnedRowIndex = mountedId ? messageIds.indexOf(mountedId) : -1

  const renderEmpty = items.length === 0 && Boolean(emptyPlaceholder) && !loadingIndicator
  const virtualized = !renderEmpty && items.length > virtualizeThreshold

  const { scrollRef, contentRef, isAtBottom, scrollToBottom, stopScroll } = useStickToBottom({
    initial: 'instant',
    resize: 'instant'
  })

  const rootRef = useRef<HTMLDivElement | null>(null)
  const leadingRef = useRef<HTMLDivElement | null>(null)
  const [leadingHeight, setLeadingHeight] = useState(0)

  useLayoutEffect(() => {
    const node = leadingRef.current

    if (!node) {
      setLeadingHeight(0)

      return
    }

    const update = () => {
      const next = node.offsetHeight

      setLeadingHeight(current => (current === next ? current : next))
    }

    update()

    if (typeof ResizeObserver === 'undefined') {
      return
    }

    const observer = new ResizeObserver(update)
    observer.observe(node)

    return () => observer.disconnect()
  }, [leading, renderEmpty])

  const getScrollElement = useCallback(() => scrollRef.current, [scrollRef])
  const getItemKey = useCallback((index: number) => rowKeys[index] ?? index, [rowKeys])

  const rangeExtractor = useCallback(
    (range: Range) => {
      const indices = defaultRangeExtractor(range)
      const extras: number[] = []

      if (revealRowIndex >= 0 && revealRowIndex < items.length && !indices.includes(revealRowIndex)) {
        extras.push(revealRowIndex)
      }

      if (pinnedRowIndex >= 0 && pinnedRowIndex < items.length && !indices.includes(pinnedRowIndex) && !extras.includes(pinnedRowIndex)) {
        extras.push(pinnedRowIndex)
      }

      // Keep the newest live-tail turns mounted while following the bottom so streaming/receipts stay settled.
      if (isAtBottom && items.length > 0) {
        const tailStart = Math.max(0, items.length - LIVE_TAIL_GROUPS)

        for (let i = tailStart; i < items.length; i++) {
          if (!indices.includes(i) && !extras.includes(i)) {
            extras.push(i)
          }
        }
      }

      if (extras.length === 0) {
        return indices
      }

      return [...indices, ...extras].sort((a, b) => a - b)
    },
    [isAtBottom, items.length, pinnedRowIndex, revealRowIndex]
  )

  const hiddenOffset = useRef<number | null>(null)
  const virtualizer = useVirtualizer({
    // Keep keys available even in direct mode so a prepend crossing the threshold anchors too.
    count: items.length,
    anchorTo: virtualized ? 'end' : 'start',
    getScrollElement,
    estimateSize: () => DEFAULT_ROW_ESTIMATE_PX,
    getItemKey,
    overscan: VIRTUAL_OVERSCAN,
    initialRect: JSDOM_INITIAL_RECT,
    observeElementRect: (instance, cb) =>
      observeElementRect(instance, rect => {
        const el = instance.scrollElement

        if (!rect.height) {
          // A display:none tab makes use-stick-to-bottom see a zero-length transcript
          // and re-lock. Preserve the reader's offset and last measured viewport.
          if (el?.dataset.following === 'false') {
            hiddenOffset.current ??= instance.scrollOffset
          }

          if (!instance.scrollRect) {
            cb(JSDOM_INITIAL_RECT)
          }

          return
        }

        cb(rect)

        if (el && hiddenOffset.current !== null) {
          stopScroll()
          el.scrollTop = hiddenOffset.current
          hiddenOffset.current = null
        }
      }),
    scrollMargin: leadingHeight,
    rangeExtractor,
    measureElement: (element, entry, instance) => {
      const size = measureElement(element, entry, instance)

      if (size > 0) {
        return size
      }

      // Hidden rows retain their measurements until ResizeObserver can see them again.
      const index = instance.indexFromElement(element)

      return instance.itemSizeCache.get(instance.options.getItemKey(index)) ?? DEFAULT_ROW_ESTIMATE_PX
    }
  })

  // The partially visible row is the anchor itself. Only resizes above it move the reader.
  virtualizer.shouldAdjustScrollPositionOnItemSizeChange = (item, _delta, instance) =>
    item.index < (instance.range?.startIndex ?? 0)

  const virtualizerRef = useRef(virtualizer)
  virtualizerRef.current = virtualizer
  const itemCountRef = useRef(items.length)
  itemCountRef.current = items.length
  const messageIdsRef = useRef(messageIds)
  messageIdsRef.current = messageIds
  const virtualizedRef = useRef(virtualized)
  virtualizedRef.current = virtualized

  // Register virtual jump handler on the container so `jumpToMessage` can scroll off-screen events into view.
  useEffect(() => {
    const node = rootRef.current

    if (!node) {
      return
    }

    return registerTranscriptJumpHandler(node, eventId => {
      if (!virtualizedRef.current) {
        return false
      }

      const rowIndex = messageIdsRef.current.indexOf(eventId)

      if (rowIndex < 0) {
        return false
      }

      stopScroll()
      setPinnedEventId(eventId)
      virtualizerRef.current.scrollToIndex(rowIndex, { align: 'center', behavior: 'auto' })

      return true
    })
  }, [stopScroll])

  // Clear temporary jump pin after highlight window expires.
  useEffect(() => {
    if (!pinnedEventId) {
      return
    }

    const timer = window.setTimeout(() => setPinnedEventId(null), 2000)

    return () => window.clearTimeout(timer)
  }, [pinnedEventId])

  // When `revealMessageId` targets a virtualized row, scroll the virtualizer to that index immediately.
  useLayoutEffect(() => {
    if (revealRowIndex < 0) {
      return
    }

    stopScroll()

    if (virtualized) {
      virtualizerRef.current.scrollToIndex(revealRowIndex, { align: 'center', behavior: 'auto' })
    }
  }, [revealRowIndex, stopScroll, virtualized])

  const restoreAnchorRef = useRef<TranscriptAnchor | null>(null)
  const historyBusyRef = useRef(false)
  const historyHasMoreRef = useRef(true)
  const historyGenerationRef = useRef(0)
  const historyPageRef = useRef<{ messageIds: ReadonlySet<string>; received: boolean } | null>(null)

  const secondaryWindow = isSecondaryWindow()
  const secondaryTitlebarGap = 'calc(var(--titlebar-height) + 0.75rem)'

  const threadContentTopPad = secondaryWindow
    ? 'pt-[calc(var(--titlebar-height)+0.75rem)]'
    : 'pt-[calc(var(--titlebar-height)-0.5rem)]'

  useEffect(() => setThreadAtBottom(isAtBottom), [isAtBottom])
  useEffect(() => () => resetThreadScroll(), [])

  const scrollToEnd = useCallback(() => {
    if (virtualizedRef.current && itemCountRef.current > 0) {
      virtualizerRef.current.scrollToIndex(itemCountRef.current - 1, { align: 'end', behavior: 'auto' })
    }

    void scrollToBottom()
  }, [scrollToBottom])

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

  // Reset pagination & jump pin on session/room switch.
  useLayoutEffect(() => {
    historyGenerationRef.current++
    historyBusyRef.current = false
    historyHasMoreRef.current = true
    historyPageRef.current = null
    restoreAnchorRef.current = null
    hiddenOffset.current = null
    setPinnedEventId(null)
  }, [sessionKey])

  // Clearing a completed jump must not re-run the session's initial bottom pin.
  const revealing = useRef(false)
  revealing.current = revealRowIndex >= 0
  useLayoutEffect(() => {
    const el = scrollRef.current

    if (!el || revealing.current) {
      return
    }

    stopScroll()

    if (virtualizedRef.current && itemCountRef.current > 0) {
      virtualizerRef.current.scrollToIndex(itemCountRef.current - 1, { align: 'end', behavior: 'auto' })
    }

    el.scrollTop = el.scrollHeight

    if (reduceMotion) {
      void scrollToBottom('instant')

      return
    }

    let frame = 0
    let stableFrames = 0
    let lastHeight = el.scrollHeight

    const settle = () => {
      const node = scrollRef.current

      if (!node || revealing.current) {
        return
      }

      const height = node.scrollHeight
      stableFrames = height === lastHeight ? stableFrames + 1 : 0
      lastHeight = height
      node.scrollTop = height

      if (stableFrames >= 2 || ++frame > 15) {
        void scrollToBottom('instant')

        return
      }

      rafId = requestAnimationFrame(settle)
    }

    let rafId = requestAnimationFrame(settle)

    return () => cancelAnimationFrame(rafId)
  }, [reduceMotion, scrollRef, scrollToBottom, sessionKey, stopScroll])

  // Restore scroll anchor after an older history page is prepended.
  useLayoutEffect(() => {
    const el = scrollRef.current
    const page = historyPageRef.current

    if (page && !page.received) {
      if (!transcriptPagePrepended(page.messageIds, messageIds)) {
        return
      }

      page.received = true
    }

    if (el && !virtualized && restoreAnchorRef.current) {
      restoreTranscriptAnchor(el, restoreAnchorRef.current)
    }

    restoreAnchorRef.current = null

    if (page?.received) {
      historyPageRef.current = null
    }
  }, [items, messageIds, scrollRef, virtualized])

  // Trigger `loadEarlier` when scrolled near the top edge.
  useEffect(() => {
    const el = scrollRef.current

    if (!el || !loadEarlier || items.length === 0) {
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
  }, [hasEarlierAppHistory, items.length, loadEarlier, messageIds, scrollRef])

  const virtualItems = virtualized ? virtualizer.getVirtualItems() : []
  const scrollMargin = virtualizer.options.scrollMargin
  const renderAnyItem = renderItem as (item: MatrixVirtualTimelineRow, index: number) => ReactNode

  return (
    <>
      <div
        className="relative min-h-0 max-w-full overflow-hidden contain-[layout_paint]"
        data-matrix-virtual-transcript={virtualized ? 'virtualized' : 'direct'}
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
          ref={scrollRef as React.RefCallback<HTMLDivElement>}
          role="log"
          style={virtualized ? { overflowAnchor: 'none' } : undefined}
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
              ref={contentRef as React.RefCallback<HTMLDivElement>}
            >
              {leading && (
                <div className="pb-(--conversation-turn-gap)" data-slot="aui_thread-leading" ref={leadingRef}>
                  {leading}
                </div>
              )}
              {virtualized ? (
                <div
                  className="relative w-full min-w-0"
                  data-matrix-virtual-list=""
                  style={{ height: `${virtualizer.getTotalSize()}px` }}
                >
                  {virtualItems.map(virtualRow => {
                    const item = items[virtualRow.index]

                    if (!item) {
                      return null
                    }

                    const key = rowKeys[virtualRow.index] ?? item.id

                    return (
                      <div
                        className="flex min-w-0 flex-col gap-(--conversation-turn-gap) pb-(--conversation-turn-gap)"
                        data-index={virtualRow.index}
                        data-transcript-row=""
                        key={key}
                        ref={virtualizer.measureElement}
                        style={{
                          position: 'absolute',
                          top: 0,
                          left: 0,
                          width: '100%',
                          transform: `translateY(${virtualRow.start - scrollMargin}px)`
                        }}
                      >
                        <TimelineRowContent index={virtualRow.index} item={item} renderItem={renderAnyItem} />
                      </div>
                    )
                  })}
                </div>
              ) : (
                items.map((item, index) => (
                  <div
                    className="flex min-w-0 flex-col gap-(--conversation-turn-gap) pb-(--conversation-turn-gap)"
                    data-transcript-row=""
                    key={rowKeys[index] ?? item.id}
                  >
                    <TimelineRowContent index={index} item={item} renderItem={renderAnyItem} />
                  </div>
                ))
              )}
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
      <ThreadScrollToBottomButton inViewport />
    </>
  )
}

export const MatrixVirtualTimeline = memo(MatrixVirtualTimelineInner) as <T extends MatrixVirtualTimelineRow>(
  props: MatrixVirtualTimelineProps<T>
) => ReactElement

export const MatrixVirtualizedTranscript = MatrixVirtualTimeline
