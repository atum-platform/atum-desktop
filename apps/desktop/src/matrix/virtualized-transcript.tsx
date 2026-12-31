import {
  defaultRangeExtractor,
  measureElement,
  observeElementOffset,
  observeElementRect,
  type Range,
  useVirtualizer
} from '@tanstack/react-virtual'
import {
  memo,
  type ReactElement,
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState
} from 'react'
import { flushSync } from 'react-dom'

import { ThreadScrollToBottomButton } from '@/components/assistant-ui/thread/scroll-to-bottom'
import {
  LIVE_TAIL_GROUPS,
  TranscriptViewportShell,
  useTranscriptViewport
} from '@/components/assistant-ui/thread/viewport'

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
  if (root instanceof HTMLElement && transcriptJumpHandlers.get(root)?.(eventId)) {
    return true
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
  /** Opens at its first line and is not followed to its end (the welcome card). */
  startAtTop?: boolean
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
  startAtTop,
  virtualizeThreshold = MATRIX_VIRTUALIZE_THRESHOLD
}: MatrixVirtualTimelineProps<T>) {
  const rowKeys = useMemo(() => computeUniqueRowKeys(items), [items])
  const messageIds = useMemo(() => items.map(item => item.id), [items])
  const [pinnedEventId, setPinnedEventId] = useState<string | null>(null)
  const revealRowIndex = revealMessageId ? messageIds.indexOf(revealMessageId) : -1
  const mountedId = pinnedEventId ?? mountMessageId
  const pinnedRowIndex = mountedId ? messageIds.indexOf(mountedId) : -1

  const renderEmpty = items.length === 0 && Boolean(emptyPlaceholder) && !loadingIndicator
  const virtualized = !renderEmpty && items.length > virtualizeThreshold

  const rootRef = useRef<HTMLDivElement | null>(null)
  const leadingRef = useRef<HTMLDivElement | null>(null)
  const [leadingHeight, setLeadingHeight] = useState(0)
  const hiddenOffset = useRef<number | null>(null)
  const revealing = useRef(false)
  revealing.current = revealRowIndex >= 0

  const itemCountRef = useRef(items.length)
  itemCountRef.current = items.length
  const messageIdsRef = useRef(messageIds)
  messageIdsRef.current = messageIds
  const virtualizedRef = useRef(virtualized)
  virtualizedRef.current = virtualized
  const virtualizerRef = useRef<ReturnType<typeof useVirtualizer<HTMLElement, Element>> | null>(null)

  const onSessionReset = useCallback(() => {
    hiddenOffset.current = null
    setPinnedEventId(null)
  }, [])

  const onScrollToEnd = useCallback(() => {
    if (virtualizedRef.current && itemCountRef.current > 0) {
      virtualizerRef.current?.scrollToIndex(itemCountRef.current - 1, { align: 'end', behavior: 'auto' })
    }
  }, [])

  // The virtualizer hears of a programmatic scroll with the next frame's scroll event, and re-renders
  // rows it re-measured a frame late too. Report the offset through its own observer and render now, so
  // the frame being laid out paints the right rows in the right places.
  const reportOffset = useRef<((offset: number, isScrolling: boolean) => void) | null>(null)

  const [, renderRows] = useReducer((count: number) => count + 1, 0)

  const onPinned = useCallback((viewport: HTMLElement) => {
    if (virtualizedRef.current) {
      reportOffset.current?.(viewport.scrollTop, false)
      flushSync(renderRows)
    }
  }, [])

  const { contentRef, isAtBottom, scrollRef, scrollToEnd, stopScroll } = useTranscriptViewport({
    hasEarlierAppHistory,
    hasItems: items.length > 0,
    loadEarlier,
    messageIds,
    onPinned,
    onScrollToEnd,
    onSessionReset,
    restoreDep: items,
    sessionKey,
    skipSessionPinRef: revealing,
    startAtTop,
    virtualized
  })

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

      if (
        pinnedRowIndex >= 0 &&
        pinnedRowIndex < items.length &&
        !indices.includes(pinnedRowIndex) &&
        !extras.includes(pinnedRowIndex)
      ) {
        extras.push(pinnedRowIndex)
      }

      if (isAtBottom && items.length > 0) {
        const tailStart = Math.max(0, items.length - LIVE_TAIL_GROUPS)

        for (let i = tailStart; i < items.length; i++) {
          if (!indices.includes(i) && !extras.includes(i)) {
            extras.push(i)
          }
        }
      }

      return extras.length === 0 ? indices : [...indices, ...extras].sort((a, b) => a - b)
    },
    [isAtBottom, items.length, pinnedRowIndex, revealRowIndex]
  )

  const virtualizer = useVirtualizer({
    count: items.length,
    anchorTo: virtualized ? 'end' : 'start',
    getScrollElement,
    estimateSize: () => DEFAULT_ROW_ESTIMATE_PX,
    getItemKey,
    overscan: VIRTUAL_OVERSCAN,
    initialRect: JSDOM_INITIAL_RECT,
    // A chat opens at its newest message: the first render mounts those rows, not the oldest ones.
    initialOffset: () => virtualized
      ? Math.max(0, items.length * DEFAULT_ROW_ESTIMATE_PX - JSDOM_INITIAL_RECT.height)
      : scrollRef.current?.scrollTop ?? 0,
    observeElementOffset: (instance, cb) => {
      reportOffset.current = cb
      const stop = observeElementOffset(instance, cb)

      return () => {
        reportOffset.current = null
        stop?.()
      }
    },
    observeElementRect: (instance, cb) =>
      observeElementRect(instance, rect => {
        const el = instance.scrollElement

        if (!rect.height) {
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

      const index = instance.indexFromElement(element)

      return instance.itemSizeCache.get(instance.options.getItemKey(index)) ?? DEFAULT_ROW_ESTIMATE_PX
    }
  })

  virtualizer.shouldAdjustScrollPositionOnItemSizeChange = (item, _delta, instance) =>
    item.index < (instance.range?.startIndex ?? 0)
  virtualizerRef.current = virtualizer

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
      virtualizerRef.current?.scrollToIndex(rowIndex, { align: 'center', behavior: 'auto' })

      return true
    })
  }, [stopScroll])

  useEffect(() => {
    if (!pinnedEventId) {
      return
    }

    const timer = window.setTimeout(() => setPinnedEventId(null), 2000)

    return () => window.clearTimeout(timer)
  }, [pinnedEventId])

  useLayoutEffect(() => {
    if (revealRowIndex < 0) {
      return
    }

    stopScroll()

    if (virtualized) {
      virtualizerRef.current?.scrollToIndex(revealRowIndex, { align: 'center', behavior: 'auto' })
    }
  }, [revealRowIndex, stopScroll, virtualized])

  const virtualItems = virtualized ? virtualizer.getVirtualItems() : []
  const scrollMargin = virtualizer.options.scrollMargin
  const renderAnyItem = renderItem as (item: MatrixVirtualTimelineRow, index: number) => ReactNode

  return (
    <>
      <TranscriptViewportShell
        clampToComposer={clampToComposer}
        contentRef={contentRef as React.RefCallback<HTMLDivElement>}
        dockClearance={dockClearance}
        emptyPlaceholder={emptyPlaceholder}
        isAtBottom={isAtBottom}
        loadingIndicator={loadingIndicator}
        renderEmpty={renderEmpty}
        rootAttr={virtualized ? 'virtualized' : 'direct'}
        rootRef={rootRef}
        scrollRef={scrollRef as React.RefCallback<HTMLDivElement>}
        viewportStyle={virtualized ? { overflowAnchor: 'none' } : undefined}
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
      </TranscriptViewportShell>
      <ThreadScrollToBottomButton inViewport onJump={scrollToEnd} scrolledUp={!isAtBottom} />
    </>
  )
}

export const MatrixVirtualTimeline = memo(MatrixVirtualTimelineInner) as <T extends MatrixVirtualTimelineRow>(
  props: MatrixVirtualTimelineProps<T>
) => ReactElement

export const MatrixVirtualizedTranscript = MatrixVirtualTimeline
