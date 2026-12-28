import { ThreadPrimitive, useAuiEvent, useAuiState } from '@assistant-ui/react'
import {
  type ComponentProps,
  type FC,
  memo,
  type ReactNode,
  startTransition,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState
} from 'react'

import { useI18n } from '@/i18n'
import { cn } from '@/lib/utils'

import { MessageRenderBoundary } from '../message-render-boundary'

import {
  isVirtualizedGroup,
  LIVE_TAIL_GROUPS,
  restoreTranscriptAnchor,
  type TranscriptAnchor,
  transcriptAnchor,
  transcriptPagePrepended,
  TranscriptViewportShell,
  type TranscriptViewportShellProps,
  useTranscriptViewport,
  type UseTranscriptViewportOptions
} from './viewport'

export {
  isVirtualizedGroup,
  LIVE_TAIL_GROUPS,
  restoreTranscriptAnchor,
  type TranscriptAnchor,
  transcriptAnchor,
  transcriptPagePrepended,
  TranscriptViewportShell,
  type TranscriptViewportShellProps,
  useTranscriptViewport,
  type UseTranscriptViewportOptions
}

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
