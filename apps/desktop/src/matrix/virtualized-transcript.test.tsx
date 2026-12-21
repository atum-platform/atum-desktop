import {
  AssistantRuntimeProvider,
  type ThreadMessageLike,
  useAuiState,
  useExternalStoreRuntime
} from '@assistant-ui/react'
import { act, fireEvent, render, waitFor } from '@testing-library/react'
import { memo, useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { I18nProvider } from '@/i18n'

import {
  ensureVirtualMessageMounted,
  MATRIX_VIRTUALIZE_THRESHOLD,
  MatrixVirtualizedTranscript
} from './virtualized-transcript'

const TestMessage = memo(function TestMessage() {
  const id = useAuiState(state => state.message.id)

  const text = useAuiState(state => {
    const part = state.message.content[0]

    return part && part.type === 'text' ? part.text : ''
  })

  return (
    <div data-matrix-message-id={id} style={{ height: 64 }}>
      {text}
    </div>
  )
})

const TEST_COMPONENTS = {
  UserMessage: TestMessage,
  AssistantMessage: TestMessage
}

function makeMessages(count: number, prefix = '$msg', startIndex = 0): ThreadMessageLike[] {
  return Array.from({ length: count }, (_, offset) => {
    const idx = startIndex + offset

    return {
      id: `${prefix}-${idx}`,
      role: idx % 2 === 0 ? ('assistant' as const) : ('assistant' as const),
      content: [{ type: 'text' as const, text: `Message ${idx}` }],
      createdAt: new Date(1_700_000_000_000 + idx * 1_000)
    }
  })
}

function TranscriptHarness({
  initialMessages,
  loadEarlier,
  revealMessageId,
  sessionKey = '!room:test',
  virtualizeThreshold = MATRIX_VIRTUALIZE_THRESHOLD
}: {
  initialMessages: ThreadMessageLike[]
  loadEarlier?: () => Promise<boolean>
  revealMessageId?: string
  sessionKey?: string
  virtualizeThreshold?: number
}) {
  const [messages, setMessages] = useState(initialMessages)

  const runtime = useExternalStoreRuntime({
    messages,
    convertMessage: message => message,
    isRunning: false,
    isDisabled: true,
    onNew: async () => {}
  })

  return (
    <I18nProvider configClient={null} initialLocale="en">
      <div className="h-[600px] w-[800px]" data-harness>
        <button
          data-prepend
          onClick={() => setMessages(current => [...makeMessages(25, '$older', 0), ...current])}
          type="button"
        >
          prepend
        </button>
        <AssistantRuntimeProvider runtime={runtime}>
          <MatrixVirtualizedTranscript
            clampToComposer={false}
            components={TEST_COMPONENTS}
            dockClearance
            loadEarlier={loadEarlier}
            revealMessageId={revealMessageId}
            sessionKey={sessionKey}
            virtualizeThreshold={virtualizeThreshold}
          />
        </AssistantRuntimeProvider>
      </div>
    </I18nProvider>
  )
}

describe('MatrixVirtualizedTranscript', () => {
  beforeEach(() => {
    if (typeof globalThis.ResizeObserver === 'undefined') {
      globalThis.ResizeObserver = class {
        disconnect() {}
        observe() {}
        unobserve() {}
      } as unknown as typeof ResizeObserver
    }

    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
      configurable: true,
      value: vi.fn()
    })
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('renders small timelines directly without virtualization overhead', () => {
    const view = render(<TranscriptHarness initialMessages={makeMessages(12)} />)

    const wrapper = view.container.querySelector('[data-matrix-virtual-transcript]')
    expect(wrapper?.getAttribute('data-matrix-virtual-transcript')).toBe('direct')
    expect(view.container.querySelectorAll('[data-matrix-message-id]')).toHaveLength(12)
  })

  it('virtualizes large timelines cleanly in JSDOM and mounts only a bounded window of rows', async () => {
    const view = render(<TranscriptHarness initialMessages={makeMessages(250)} />)

    const wrapper = view.container.querySelector('[data-matrix-virtual-transcript]')
    expect(wrapper?.getAttribute('data-matrix-virtual-transcript')).toBe('virtualized')

    const virtualList = view.container.querySelector<HTMLElement>('[data-matrix-virtual-list]')
    expect(virtualList).toBeTruthy()
    expect(Number.parseInt(virtualList!.style.height, 10)).toBeGreaterThan(10_000)

    const mountedRows = view.container.querySelectorAll('[data-matrix-message-id]')
    expect(mountedRows.length).toBeGreaterThan(0)
    expect(mountedRows.length).toBeLessThan(80)
  })

  it('mounts off-screen target messages on revealMessageId and ensureVirtualMessageMounted (REQ-CHAT-HISTORY-JUMP-01)', async () => {
    const view = render(
      <TranscriptHarness initialMessages={makeMessages(200)} revealMessageId="$msg-5" />
    )

    await waitFor(() => {
      expect(view.container.querySelector('[data-matrix-message-id="$msg-5"]')).toBeTruthy()
    })

    // Now test jumping to another off-screen event via `ensureVirtualMessageMounted`.
    let handled = false
    act(() => {
      handled = ensureVirtualMessageMounted('$msg-120', view.container)
    })
    expect(handled).toBe(true)

    await waitFor(() => {
      expect(view.container.querySelector('[data-matrix-message-id="$msg-120"]')).toBeTruthy()
    })
  })

  it('triggers loadEarlier when scrolled near the top and preserves scroll offset on prepend', async () => {
    let resolveLoadEarlier!: (hasMore: boolean) => void

    const loadEarlier = vi.fn(
      () =>
        new Promise<boolean>(resolve => {
          resolveLoadEarlier = resolve
        })
    )

    const view = render(
      <TranscriptHarness
        initialMessages={makeMessages(100, '$msg', 100)}
        loadEarlier={loadEarlier}
      />
    )

    const viewport = view.container.querySelector<HTMLElement>('[data-slot="aui_thread-viewport"]')!
    Object.defineProperty(viewport, 'clientHeight', { configurable: true, value: 600 })
    Object.defineProperty(viewport, 'scrollHeight', { configurable: true, value: 9600 })

    // Wait for initial mount bottom-pin settle loop (at least 3 rAFs) deterministically under CPU load.
    await act(async () => {
      for (let i = 0; i < 4; i++) {
        await new Promise<void>(resolve => requestAnimationFrame(() => resolve()))
      }
    })

    viewport.scrollTop = 10
    fireEvent.scroll(viewport)

    await waitFor(() => {
      expect(loadEarlier).toHaveBeenCalledTimes(1)
    })

    fireEvent.click(view.container.querySelector('[data-prepend]')!)
    await act(async () => {
      resolveLoadEarlier(true)
    })

    await waitFor(() => {
      expect(viewport.scrollTop).toBeGreaterThan(10)
    })
  })
})
