import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { memo, useCallback, useState } from 'react'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { I18nProvider } from '@/i18n'

import {
  ensureVirtualMessageMounted,
  MATRIX_VIRTUALIZE_THRESHOLD,
  MatrixVirtualTimeline,
  type MatrixVirtualTimelineRow
} from './virtualized-transcript'

interface TestRow extends MatrixVirtualTimelineRow {
  text: string
}

const TestMessage = memo(function TestMessage({
  onRender,
  row
}: {
  onRender?: (id: string) => void
  row: TestRow
}) {
  onRender?.(row.id)

  return (
    <div data-matrix-message-id={row.id} style={{ height: 64 }}>
      {row.text}
    </div>
  )
})

function makeMessages(count: number, prefix = '$msg', startIndex = 0): TestRow[] {
  return Array.from({ length: count }, (_, offset) => {
    const idx = startIndex + offset

    return {
      id: `${prefix}-${idx}`,
      text: `Message ${idx}`
    }
  })
}

function TranscriptHarness({
  initialMessages,
  loadEarlier,
  onRowRender,
  revealMessageId,
  sessionKey = '!room:test',
  virtualizeThreshold = MATRIX_VIRTUALIZE_THRESHOLD
}: {
  initialMessages: TestRow[]
  loadEarlier?: () => Promise<boolean>
  onRowRender?: (id: string) => void
  revealMessageId?: string
  sessionKey?: string
  virtualizeThreshold?: number
}) {
  const [messages, setMessages] = useState(initialMessages)

  const renderItem = useCallback(
    (item: TestRow) => <TestMessage onRender={onRowRender} row={item} />,
    [onRowRender]
  )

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
        <button
          data-edit-last
          onClick={() =>
            setMessages(current =>
              current.map((item, idx) =>
                idx === current.length - 1 ? { ...item, text: `${item.text} (edited)` } : item
              )
            )
          }
          type="button"
        >
          edit last
        </button>
        <MatrixVirtualTimeline
          clampToComposer={false}
          dockClearance
          items={messages}
          loadEarlier={loadEarlier}
          renderItem={renderItem}
          revealMessageId={revealMessageId}
          sessionKey={sessionKey}
          virtualizeThreshold={virtualizeThreshold}
        />
      </div>
    </I18nProvider>
  )
}

describe('MatrixVirtualTimeline', () => {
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
    cleanup()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  afterAll(async () => {
    // Drain @tanstack/virtual-core's 150ms isScrollingResetDelay timer before JSDOM tears down window.
    await new Promise<void>(resolve => setTimeout(resolve, 200))
  })

  it('renders small timelines directly without virtualization overhead', () => {
    const view = render(<TranscriptHarness initialMessages={makeMessages(12)} />)

    const wrapper = view.container.querySelector('[data-matrix-virtual-transcript]')
    expect(wrapper?.getAttribute('data-matrix-virtual-transcript')).toBe('direct')
    expect(view.container.querySelectorAll('[data-matrix-message-id]')).toHaveLength(12)
  })

  it('does not re-render unchanged sibling rows when one row updates (streamed edit)', () => {
    const renderCounts = new Map<string, number>()
    const onRowRender = (id: string) => {
      renderCounts.set(id, (renderCounts.get(id) ?? 0) + 1)
    }

    const view = render(<TranscriptHarness initialMessages={makeMessages(6)} onRowRender={onRowRender} />)
    expect(renderCounts.get('$msg-0')).toBe(1)
    expect(renderCounts.get('$msg-5')).toBe(1)

    fireEvent.click(view.container.querySelector('[data-edit-last]')!)

    expect(view.container.querySelector('[data-matrix-message-id="$msg-5"]')?.textContent).toBe('Message 5 (edited)')
    expect(renderCounts.get('$msg-5')).toBe(2)
    expect(renderCounts.get('$msg-0')).toBe(1)
    expect(renderCounts.get('$msg-1')).toBe(1)
    expect(renderCounts.get('$msg-4')).toBe(1)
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

  it('renders the newest messages in its first commit, never the oldest or none', () => {
    const rendered: string[] = []
    const onRowRender = (id: string) => void rendered.push(id)
    const view = render(<TranscriptHarness initialMessages={makeMessages(250)} onRowRender={onRowRender} />)

    expect(view.container.querySelector('[data-matrix-message-id="$msg-249"]')).toBeTruthy()
    expect(rendered).not.toContain('$msg-0')
    expect(view.container.querySelector<HTMLElement>('[role="log"]')!.dataset.following).toBe('true')

    // The next chat starts at its own end, with no jump button carried over.
    view.rerender(<TranscriptHarness initialMessages={makeMessages(120, '$next')} key="next" sessionKey="!next:test" />)
    expect(view.container.querySelector('[data-matrix-message-id="$next-119"]')).toBeTruthy()
    expect(view.container.querySelector('[data-matrix-message-id^="$msg-"]')).toBeNull()
    expect(view.container.querySelector('.thread-jump-button')?.getAttribute('data-state')).toBe('idle')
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

  it('jumps to the latest reply without pulling the underlying room out of history', () => {
    const view = render(
      <>
        <TranscriptHarness initialMessages={makeMessages(90)} revealMessageId="$msg-4" />
        <TranscriptHarness initialMessages={makeMessages(12)} revealMessageId="$msg-2" sessionKey="!room:test:$root" />
      </>
    )
    const [room, thread] = view.container.querySelectorAll<HTMLButtonElement>('.thread-jump-button')

    expect(room!.dataset.state).toBe('in')
    expect(thread!.dataset.state).toBe('in')
    fireEvent.click(thread!)
    expect(thread!.getAttribute('aria-hidden')).toBe('true')
    expect(room!.dataset.state).toBe('in')
    expect(room!.tabIndex).toBe(0)
  })

  it('restores a hidden reader and adopts the new viewport height on return', () => {
    let resize!: (height: number) => void

    vi.stubGlobal('ResizeObserver', class {
      constructor(private callback: ResizeObserverCallback) {}

      observe(element: Element) {
        if (element.getAttribute('role') === 'log') {
          resize = height => this.callback([{
            target: element,
            borderBoxSize: [{ inlineSize: 800, blockSize: height }]
          } as unknown as ResizeObserverEntry], this as unknown as ResizeObserver)
        }
      }

      disconnect() {}
      unobserve() {}
    })

    const view = render(<TranscriptHarness initialMessages={makeMessages(200)} revealMessageId="$msg-52" />)
    const viewport = view.container.querySelector<HTMLElement>('[role="log"]')!
    Object.defineProperty(viewport, 'scrollHeight', { configurable: true, value: 19200 })
    viewport.scrollTop = 4700
    fireEvent.scroll(viewport)
    act(() => resize(320))
    const mounted = view.container.querySelectorAll('[data-transcript-row]').length
    expect(viewport.dataset.following).toBe('false')

    act(() => resize(0))
    viewport.scrollTop = 0
    act(() => resize(960))

    expect(viewport.scrollTop).toBe(4700)
    expect(view.container.querySelectorAll('[data-transcript-row]').length).toBeGreaterThan(mounted)
  })

  it('does not return to the bottom when a completed history reveal is retired', async () => {
    const initialMessages = makeMessages(200)
    const view = render(<TranscriptHarness initialMessages={initialMessages} revealMessageId="$msg-52" />)
    const viewport = view.container.querySelector<HTMLElement>('[role="log"]')!
    Object.defineProperty(viewport, 'scrollHeight', { configurable: true, value: 19200 })
    viewport.scrollTop = 4700

    view.rerender(<TranscriptHarness initialMessages={initialMessages} />)
    await act(async () => {
      await new Promise<void>(resolve => requestAnimationFrame(() => resolve()))
    })
    expect(viewport.scrollTop).toBe(4700)
  })

  it('opens the welcome card at its first line, then follows the chat that replaces it', async () => {
    const tall = vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(900)
    const settle = () => act(async () => { await new Promise<void>(resolve => requestAnimationFrame(() => resolve())) })

    const timeline = (items: TestRow[], startAtTop: boolean) => (
      <MatrixVirtualTimeline
        clampToComposer={false}
        items={items}
        leading={startAtTop ? <div>Welcome</div> : undefined}
        renderItem={row => <TestMessage row={row} />}
        sessionKey="!room:test"
        startAtTop={startAtTop}
      />
    )

    const view = render(timeline([], true))
    const viewport = view.container.querySelector<HTMLElement>('[data-slot="aui_thread-viewport"]')!
    await settle()
    expect(viewport.scrollTop).toBe(0)

    view.rerender(timeline(makeMessages(3), false))
    await settle()
    expect(viewport.scrollTop).toBe(900)
    tall.mockRestore()
  })

  it.each([30, 100])('anchors the same event on prepend with %i existing messages', async count => {
    let resolveLoadEarlier!: (hasMore: boolean) => void

    const loadEarlier = vi.fn(
      () =>
        new Promise<boolean>(resolve => {
          resolveLoadEarlier = resolve
        })
    )

    const view = render(
      <TranscriptHarness
        initialMessages={makeMessages(count, '$msg', 100)}
        loadEarlier={loadEarlier}
      />
    )

    const viewport = view.container.querySelector<HTMLElement>('[data-slot="aui_thread-viewport"]')!
    Object.defineProperty(viewport, 'clientHeight', { configurable: true, value: 600 })
    Object.defineProperty(viewport, 'scrollHeight', { configurable: true, value: 9600 })

    // JSDOM lacks the native scrollTo used by TanStack for keyed anchor adjustments.
    viewport.scrollTo = ((options: ScrollToOptions) => {
      viewport.scrollTop = options.top ?? viewport.scrollTop
    }) as typeof viewport.scrollTo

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
      expect(viewport.scrollTop).toBe(10 + 25 * 96)
    })
  })
})
