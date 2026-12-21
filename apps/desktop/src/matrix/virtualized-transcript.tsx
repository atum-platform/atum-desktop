import { ThreadPrimitive, useAuiEvent, useAuiState } from '@assistant-ui/react'
import { defaultRangeExtractor, observeElementRect, type Range, useVirtualizer } from '@tanstack/react-virtual'
import {
  type ComponentProps,
  type CSSProperties,
  type FC,
  memo,
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState
} from 'react'
import { useStickToBottom } from 'use-stick-to-bottom'

import { MessageRenderBoundary } from '@/components/assistant-ui/message-render-boundary'
import {
  buildGroups,
  LIVE_TAIL_GROUPS,
  type MessageGroup,
  messageRenderKey,
  type MessageSignatureRow,
  parseMessageSignature,
  restoreTranscriptAnchor,
  serializeMessageSignature,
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

type ThreadMessageComponents = ComponentProps<typeof ThreadPrimitive.MessageByIndex>['components']

/**
 * Timelines up to this many turn/standalone groups render in plain flex flow so short chats
 * and unit tests avoid positioning overhead; larger timelines activate `@tanstack/react-virtual`.
 */
export const MATRIX_VIRTUALIZE_THRESHOLD = 40

/** Fallback height estimate per group before `measureElement` reports actual layout height. */
const DEFAULT_GROUP_ESTIMATE_PX = 96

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

function estimateGroupHeight(group: MessageGroup | undefined): number {
  if (!group) {
    return DEFAULT_GROUP_ESTIMATE_PX
  }

  if (group.kind === 'turn') {
    return Math.min(640, Math.max(DEFAULT_GROUP_ESTIMATE_PX, group.indices.length * 88))
  }

  return DEFAULT_GROUP_ESTIMATE_PX
}

function findGroupIndexForMessage(groups: readonly MessageGroup[], messageIndex: number): number {
  if (messageIndex < 0) {
    return -1
  }

  return groups.findIndex(group =>
    group.kind === 'turn' ? group.indices.includes(messageIndex) : group.index === messageIndex
  )
}

export interface MatrixVirtualizedTranscriptProps {
  clampToComposer: boolean
  components: ThreadMessageComponents
  dockClearance?: boolean
  emptyPlaceholder?: ReactNode
  hasEarlierAppHistory?: boolean
  leading?: ReactNode
  loadEarlier?: () => Promise<boolean>
  loadingIndicator?: ReactNode
  revealMessageId?: string
  sessionKey?: string | null
  /** Override the group-count threshold for activating virtualization (defaults to 40). */
  virtualizeThreshold?: number
}

function GroupContent({
  components,
  group,
  resetKey
}: {
  components: ThreadMessageComponents
  group: MessageGroup
  resetKey: string
}) {
  return (
    <MessageRenderBoundary resetKey={resetKey}>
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
  )
}

const MatrixVirtualizedTranscriptInner: FC<MatrixVirtualizedTranscriptProps> = ({
  clampToComposer,
  components,
  dockClearance = false,
  emptyPlaceholder,
  hasEarlierAppHistory = false,
  leading,
  loadEarlier,
  loadingIndicator,
  revealMessageId,
  sessionKey,
  virtualizeThreshold = MATRIX_VIRTUALIZE_THRESHOLD
}) => {
  const messageSignature = useAuiState(state =>
    serializeMessageSignature(
      state.thread.messages.map((message, index): MessageSignatureRow => {
        const renderKey = messageRenderKey(message)
        const weight = message.content?.length ?? 1

        return renderKey
          ? [index, message.id, message.role, weight, renderKey]
          : [index, message.id, message.role, weight]
      })
    )
  )

  const groups = useMemo(() => buildGroups(messageSignature), [messageSignature])

  const messageIds = useMemo(
    () => parseMessageSignature(messageSignature).map(message => message.id),
    [messageSignature]
  )

  const reduceMotion = useReducedMotion()

  const revealMessageIndex = useAuiState(state =>
    revealMessageId ? state.thread.messages.findIndex(message => message.id === revealMessageId) : -1
  )

  const revealGroupIndex = useMemo(
    () => findGroupIndexForMessage(groups, revealMessageIndex),
    [groups, revealMessageIndex]
  )

  const [pinnedEventId, setPinnedEventId] = useState<string | null>(null)

  const pinnedGroupIndex = useMemo(() => {
    if (!pinnedEventId) {
      return -1
    }

    const msgIndex = messageIds.indexOf(pinnedEventId)

    return findGroupIndexForMessage(groups, msgIndex)
  }, [groups, messageIds, pinnedEventId])

  const renderEmpty = groups.length === 0 && Boolean(emptyPlaceholder) && !loadingIndicator
  const virtualized = !renderEmpty && groups.length > virtualizeThreshold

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
  const getItemKey = useCallback((index: number) => groups[index]?.key ?? groups[index]?.id ?? index, [groups])
  const estimateSize = useCallback((index: number) => estimateGroupHeight(groups[index]), [groups])

  const rangeExtractor = useCallback(
    (range: Range) => {
      const indices = defaultRangeExtractor(range)
      const extras: number[] = []

      if (revealGroupIndex >= 0 && revealGroupIndex < groups.length && !indices.includes(revealGroupIndex)) {
        extras.push(revealGroupIndex)
      }

      if (pinnedGroupIndex >= 0 && pinnedGroupIndex < groups.length && !indices.includes(pinnedGroupIndex) && !extras.includes(pinnedGroupIndex)) {
        extras.push(pinnedGroupIndex)
      }

      // Keep the newest live-tail turns mounted while following the bottom so streaming/receipts stay settled.
      if (isAtBottom && groups.length > 0) {
        const tailStart = Math.max(0, groups.length - LIVE_TAIL_GROUPS)

        for (let i = tailStart; i < groups.length; i++) {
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
    [groups.length, isAtBottom, pinnedGroupIndex, revealGroupIndex]
  )

  const virtualizer = useVirtualizer({
    count: virtualized ? groups.length : 0,
    getScrollElement,
    estimateSize,
    getItemKey,
    overscan: VIRTUAL_OVERSCAN,
    initialRect: JSDOM_INITIAL_RECT,
    observeElementRect: (instance, cb) =>
      observeElementRect(instance, rect => {
        cb(rect.height > 0 ? rect : JSDOM_INITIAL_RECT)
      }),
    scrollMargin: leadingHeight,
    rangeExtractor,
    measureElement: (element, _entry, instance) => {
      const measured = element.getBoundingClientRect().height

      // In JSDOM `getBoundingClientRect().height` is 0; retain the estimated height so items never collapse.
      if (measured <= 0) {
        const indexAttr = element.getAttribute('data-index')
        const index = indexAttr !== null ? Number(indexAttr) : -1

        return estimateGroupHeight(index >= 0 ? groups[index] : undefined)
      }

      return Math.round(measured) || instance.options.estimateSize(Number(element.getAttribute('data-index') ?? 0))
    }
  })

  // Automatically preserve scroll position when items above the viewport settle from estimated to measured height.
  virtualizer.shouldAdjustScrollPositionOnItemSizeChange = (item, _delta, instance) => {
    return item.start < (instance.scrollOffset ?? 0)
  }

  const virtualizerRef = useRef(virtualizer)
  virtualizerRef.current = virtualizer
  const groupsRef = useRef(groups)
  groupsRef.current = groups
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

      const msgIndex = messageIdsRef.current.indexOf(eventId)
      const groupIndex = findGroupIndexForMessage(groupsRef.current, msgIndex)

      if (groupIndex < 0) {
        return false
      }

      stopScroll()
      setPinnedEventId(eventId)
      virtualizerRef.current.scrollToIndex(groupIndex, { align: 'center', behavior: 'auto' })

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

  // When `revealMessageId` targets a virtualized group, scroll the virtualizer to that index immediately.
  useLayoutEffect(() => {
    if (!virtualized || revealGroupIndex < 0) {
      return
    }

    stopScroll()
    virtualizerRef.current.scrollToIndex(revealGroupIndex, { align: 'center', behavior: 'auto' })
  }, [revealGroupIndex, stopScroll, virtualized])

  const restoreAnchorRef = useRef<TranscriptAnchor | null>(null)
  const virtualPrependAnchorRef = useRef<{ firstGroupId: string; scrollTop: number } | null>(null)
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
    if (virtualizedRef.current && groupsRef.current.length > 0) {
      virtualizerRef.current.scrollToIndex(groupsRef.current.length - 1, { align: 'end', behavior: 'auto' })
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
  useAuiEvent('thread.runStart', scrollToEnd)

  // Reset pagination & jump pin on session/room switch.
  useLayoutEffect(() => {
    historyGenerationRef.current++
    historyBusyRef.current = false
    historyHasMoreRef.current = true
    historyPageRef.current = null
    restoreAnchorRef.current = null
    virtualPrependAnchorRef.current = null
    setPinnedEventId(null)
  }, [sessionKey])

  // Pin to bottom on mount + every session switch unless revealing a specific message.
  useLayoutEffect(() => {
    const el = scrollRef.current

    if (!el || revealGroupIndex >= 0) {
      return
    }

    stopScroll()

    if (virtualizedRef.current && groupsRef.current.length > 0) {
      virtualizerRef.current.scrollToIndex(groupsRef.current.length - 1, { align: 'end', behavior: 'auto' })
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

      if (!node) {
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
  }, [reduceMotion, revealGroupIndex, scrollRef, scrollToBottom, sessionKey, stopScroll])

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

    if (el && virtualized && virtualPrependAnchorRef.current) {
      const { firstGroupId, scrollTop } = virtualPrependAnchorRef.current
      const movedIndex = groups.findIndex(group => group.id === firstGroupId)

      if (movedIndex > 0) {
        let addedHeight = 0

        for (let i = 0; i < movedIndex; i++) {
          addedHeight += estimateGroupHeight(groups[i])
        }

        el.scrollTop = scrollTop + addedHeight
      }

      virtualPrependAnchorRef.current = null
      restoreAnchorRef.current = null
    } else if (el && restoreAnchorRef.current) {
      restoreTranscriptAnchor(el, restoreAnchorRef.current)
      restoreAnchorRef.current = null
    }

    if (page?.received) {
      historyPageRef.current = null
    }
  }, [groups, messageIds, scrollRef, virtualized])

  // Trigger `loadEarlier` when scrolled near the top edge.
  useEffect(() => {
    const el = scrollRef.current

    if (!el || !loadEarlier || groups.length === 0) {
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
      restoreAnchorRef.current = transcriptAnchor(el)

      if (virtualizedRef.current && groupsRef.current.length > 0) {
        virtualPrependAnchorRef.current = {
          firstGroupId: groupsRef.current[0]!.id,
          scrollTop: el.scrollTop
        }
      }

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
                virtualPrependAnchorRef.current = null
              }
            })
          )
        })
    }

    const onScroll = () => {
      if (historyPageRef.current && !historyPageRef.current.received && restoreAnchorRef.current) {
        restoreAnchorRef.current = transcriptAnchor(el)

        if (virtualPrependAnchorRef.current) {
          virtualPrependAnchorRef.current = {
            ...virtualPrependAnchorRef.current,
            scrollTop: el.scrollTop
          }
        }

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
  }, [groups.length, hasEarlierAppHistory, loadEarlier, messageIds, scrollRef])

  const virtualItems = virtualized ? virtualizer.getVirtualItems() : []
  const scrollMargin = virtualizer.options.scrollMargin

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
                    const group = groups[virtualRow.index]

                    if (!group) {
                      return null
                    }

                    return (
                      <div
                        className="flex min-w-0 flex-col gap-(--conversation-turn-gap) pb-(--conversation-turn-gap)"
                        data-index={virtualRow.index}
                        data-transcript-row=""
                        key={group.key ?? group.id}
                        ref={virtualizer.measureElement}
                        style={{
                          position: 'absolute',
                          top: 0,
                          left: 0,
                          width: '100%',
                          transform: `translateY(${virtualRow.start - scrollMargin}px)`
                        }}
                      >
                        <GroupContent components={components} group={group} resetKey={messageSignature} />
                      </div>
                    )
                  })}
                </div>
              ) : (
                groups.map(group => (
                  <div
                    className="flex min-w-0 flex-col gap-(--conversation-turn-gap) pb-(--conversation-turn-gap)"
                    data-transcript-row=""
                    key={group.key ?? group.id}
                  >
                    <GroupContent components={components} group={group} resetKey={messageSignature} />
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

export const MatrixVirtualizedTranscript = memo(MatrixVirtualizedTranscriptInner)
