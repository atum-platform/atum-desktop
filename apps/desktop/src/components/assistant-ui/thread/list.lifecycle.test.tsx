import { AssistantRuntimeProvider, type ThreadMessageLike, useAuiState, useExternalStoreRuntime } from '@assistant-ui/react'
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { $threadJumpButtonVisible } from '@/store/thread-scroll'

import { ThreadMessageList } from './list'

// jsdom has no layout. This fake lays the transcript rows out top to bottom from a height
// per message ID, so the real component, use-stick-to-bottom and the history request
// lifecycle run against scroll geometry that behaves like a browser with anchoring off.
const VIEWPORT_HEIGHT = 500
const SHOW_EARLIER_HEIGHT = 30

type Message = ThreadMessageLike & { id: string }

const heights = new Map<string, number>()
const scrollTops = new WeakMap<Element, number>()
const resizeCallbacks: ResizeObserverCallback[] = []
const originals = new Map<string, PropertyDescriptor>()

let setMessages: (update: (messages: Message[]) => Message[]) => void = () => {}

const isViewport = (element: Element) => element.getAttribute('data-slot') === 'aui_thread-viewport'

function contentLayout(viewport: Element) {
  const content = viewport.querySelector('[data-slot="aui_thread-content"]')
  const boxes = new Map<Element, { height: number; top: number }>()
  let y = 0

  for (const child of content?.children ?? []) {
    const rowHeight = [...child.querySelectorAll('[data-id]')].reduce(
      (total, node) => total + (heights.get(node.getAttribute('data-id') ?? '') ?? 0),
      0
    )

    const height = child.hasAttribute('data-transcript-row')
      ? rowHeight
      : child.tagName === 'BUTTON'
        ? SHOW_EARLIER_HEIGHT
        : 0

    boxes.set(child, { height, top: y })
    y += height
  }

  return { boxes, height: y }
}

const scrollHeight = (viewport: Element) => Math.max(VIEWPORT_HEIGHT, contentLayout(viewport).height)

function patch(name: string, descriptor: PropertyDescriptor) {
  originals.set(name, Object.getOwnPropertyDescriptor(Element.prototype, name)!)
  Object.defineProperty(Element.prototype, name, { configurable: true, ...descriptor })
}

function message(id: string, height: number, weight = 1, role: 'assistant' | 'user' = 'assistant'): Message {
  heights.set(id, height)

  return { content: Array.from({ length: weight }, () => ({ text: id, type: 'text' as const })), id, role }
}

const range = (prefix: string, count: number, height: number, weight = 1) =>
  Array.from({ length: count }, (_, index) => message(`${prefix}${index}`, height, weight))

function Row() {
  const id = useAuiState(state => state.message.id)

  return <p data-id={id} />
}

function Harness({
  initial,
  loadEarlier,
  sessionKey,
  hasEarlierAppHistory = false
}: {
  initial: Message[]
  loadEarlier: () => Promise<boolean>
  sessionKey: string
  hasEarlierAppHistory?: boolean
}) {
  const [messages, set] = useState(initial)
  setMessages = set

  const runtime = useExternalStoreRuntime<Message>({
    convertMessage: item => item,
    messages,
    onNew: async () => {}
  })

  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <ThreadMessageList
        clampToComposer={false}
        components={{ AssistantMessage: Row, UserMessage: Row }}
        hasEarlierAppHistory={hasEarlierAppHistory}
        loadEarlier={loadEarlier}
        sessionKey={sessionKey}
      />
    </AssistantRuntimeProvider>
  )
}

const flush = (ms = 200) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))

function deferredPage() {
  const calls: { reject: (error: Error) => void; resolve: (hasMore: boolean) => void }[] = []

  const loadEarlier = vi.fn(
    () =>
      new Promise<boolean>((resolve, reject) => {
        calls.push({ reject, resolve })
      })
  )

  return { calls, loadEarlier }
}

async function mount(initial: Message[], loadEarlier: () => Promise<boolean>, sessionKey = 'room-a') {
  const view = render(<Harness initial={initial} loadEarlier={loadEarlier} sessionKey={sessionKey} />)
  await flush()
  const viewport = view.container.querySelector<HTMLElement>('[data-slot="aui_thread-viewport"]')!

  return { view, viewport }
}

/** The reader scrolls up into history; this escapes the bottom lock and reaches the start. */
async function scrollTo(viewport: HTMLElement, top: number) {
  await act(async () => {
    viewport.scrollTop = top
    viewport.dispatchEvent(new Event('scroll'))
  })
  await flush(50)
}

/** The browser's ResizeObserver round: after layout, before paint, with no frame in between. */
const resized = (viewport: HTMLElement) =>
  act(async () => {
    const target = viewport.querySelector('[data-slot="aui_thread-content"]')!
    const entry = { contentRect: { height: contentLayout(viewport).height }, target } as unknown as ResizeObserverEntry
    resizeCallbacks.forEach(callback => callback([entry], {} as ResizeObserver))
  })

const update = (change: (messages: Message[]) => Message[]) => act(() => setMessages(change))

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame', 'Date'] })
  heights.clear()
  resizeCallbacks.length = 0
  vi.stubGlobal(
    'ResizeObserver',
    class {
      disconnect = vi.fn()
      observe = vi.fn()
      unobserve = vi.fn()

      constructor(callback: ResizeObserverCallback) {
        resizeCallbacks.push(callback)
      }
    }
  )

  patch('scrollTop', {
    get(this: Element) {
      return scrollTops.get(this) ?? 0
    },
    set(this: Element, value: number) {
      const max = isViewport(this) ? scrollHeight(this) - VIEWPORT_HEIGHT : 0
      scrollTops.set(this, Math.max(0, Math.min(max, Math.round(value))))
    }
  })
  patch('scrollHeight', {
    get(this: Element) {
      return isViewport(this) ? scrollHeight(this) : 0
    }
  })
  patch('clientHeight', {
    get(this: Element) {
      return isViewport(this) ? VIEWPORT_HEIGHT : 0
    }
  })

  const rect = originals.get('getBoundingClientRect') ?? Object.getOwnPropertyDescriptor(Element.prototype, 'getBoundingClientRect')!
  const original = rect.value as Element['getBoundingClientRect']
  patch('getBoundingClientRect', {
    value(this: Element) {
      if (isViewport(this)) {
        return new DOMRect(0, 0, 600, VIEWPORT_HEIGHT)
      }

      const viewport = this.closest('[data-slot="aui_thread-viewport"]')
      const box = viewport && contentLayout(viewport).boxes.get(this)

      return box ? new DOMRect(0, box.top - viewport.scrollTop, 600, box.height) : original.call(this)
    }
  })
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()

  for (const [name, descriptor] of originals) {
    Object.defineProperty(Element.prototype, name, descriptor)
  }

  originals.clear()
})

describe('earlier history keeps the reader on the same row', () => {
  it('restores after a live append lands while the page is in flight', async () => {
    const { calls, loadEarlier } = deferredPage()
    const { viewport } = await mount(range('m', 10, 100), loadEarlier)

    expect(viewport.scrollTop).toBe(500)
    await scrollTo(viewport, 20)
    expect(loadEarlier).toHaveBeenCalledTimes(1)

    // A live message below the reader is not the page and must not move the view.
    await update(messages => [...messages, message('live', 80)])
    expect(viewport.scrollHeight).toBe(1_080)
    expect(viewport.scrollTop).toBe(20)

    await update(messages => [...range('older', 4, 100), ...messages])
    await act(async () => calls[0].resolve(true))
    await flush()

    expect(viewport.scrollHeight).toBe(1_480)
    expect(viewport.scrollTop).toBe(420)
  })

  it('restores when one snapshot both prepends the page and appends a live message', async () => {
    const { calls, loadEarlier } = deferredPage()
    const { viewport } = await mount(range('m', 10, 100), loadEarlier)

    await scrollTo(viewport, 20)
    await update(messages => [...range('older', 4, 100), ...messages, message('live', 80)])
    await act(async () => calls[0].resolve(true))
    await flush()

    expect(viewport.scrollTop).toBe(420)
  })

  it('holds the reply whose row the page re-keys into its own turn', async () => {
    const { calls, loadEarlier } = deferredPage()
    // The window opens mid-turn: a reply whose user message is still on the server.
    const turns = Array.from({ length: 9 }, (_, index) => message(`u${index + 1}`, 100, 1, 'user'))
    const { viewport } = await mount([message('reply', 100), ...turns], loadEarlier)

    await scrollTo(viewport, 20)
    await update(messages => [...range('older', 3, 100), message('u0', 100, 1, 'user'), ...messages])
    await act(async () => calls[0].resolve(true))
    await flush()

    // The reply is now inside u0's turn row, 400px down; it stays 20px above the viewport edge.
    expect(viewport.scrollTop).toBe(420)
  })

  it('follows a reader who keeps scrolling while the page loads', async () => {
    const { calls, loadEarlier } = deferredPage()
    const { viewport } = await mount(range('m', 10, 100), loadEarlier)

    await scrollTo(viewport, 20)
    await scrollTo(viewport, 150)
    await update(messages => [...range('older', 4, 100), ...messages])
    await act(async () => calls[0].resolve(true))
    await flush()

    expect(viewport.scrollTop).toBe(550)
  })

  it.each([false, true])('keeps a scroll before the next frame with intervening append=%s', async append => {
    const { calls, loadEarlier } = deferredPage()
    const { viewport } = await mount(range('m', 10, 100), loadEarlier)

    await scrollTo(viewport, 20)
    viewport.scrollTop = 150
    viewport.dispatchEvent(new Event('scroll'))

    if (append) {
      await update(messages => [...messages, message('live', 80)])
    }

    await update(messages => [...range('older', 4, 100), ...messages])
    await act(async () => calls[0].resolve(true))
    await flush()

    expect(viewport.scrollTop).toBe(550)
  })

  it('keeps the pending page when linked app loading changes the callback in the same room', async () => {
    const { calls, loadEarlier } = deferredPage()
    const { view, viewport } = await mount(range('m', 10, 100), loadEarlier)

    await scrollTo(viewport, 20)
    view.rerender(<Harness initial={[]} loadEarlier={() => loadEarlier()} sessionKey="room-a" />)
    await scrollTo(viewport, 30)
    expect(loadEarlier).toHaveBeenCalledTimes(1)

    await update(messages => [...range('older', 4, 100), ...messages])
    await act(async () => calls[0].resolve(true))
    await flush()

    expect(viewport.scrollTop).toBe(430)
  })

  it.each([true, false])('uses a late linked-app cursor when Matrix exhausts first=%s', async matrixFirst => {
    const matrix = deferredPage()
    const linked = deferredPage()
    const { view, viewport } = await mount(range('m', 10, 100), matrix.loadEarlier)

    await scrollTo(viewport, 20)

    const exhaust = async () => {
      await act(async () => matrix.calls[0].resolve(false))
      await flush()
    }

    if (matrixFirst) {
      await exhaust()
      await scrollTo(viewport, 15)
      expect(matrix.loadEarlier).toHaveBeenCalledTimes(1)
    }

    view.rerender(<Harness hasEarlierAppHistory initial={[]} loadEarlier={linked.loadEarlier} sessionKey="room-a" />)

    if (!matrixFirst) {
      await scrollTo(viewport, 15)
      expect(linked.loadEarlier).not.toHaveBeenCalled()
      await exhaust()
    }

    await scrollTo(viewport, 10)
    expect(linked.loadEarlier).toHaveBeenCalledTimes(1)
    await update(messages => [...range('older', 4, 100), ...messages])
    view.rerender(<Harness initial={[]} loadEarlier={linked.loadEarlier} sessionKey="room-a" />)
    await act(async () => linked.calls[0].resolve(false))
    await flush()
    expect(viewport.scrollTop).toBe(410)

    await scrollTo(viewport, 0)
    expect(linked.loadEarlier).toHaveBeenCalledTimes(1)
  })

  it('exposes a page that crosses the render budget and still lands on the same row', async () => {
    const { calls, loadEarlier } = deferredPage()
    // Ten rows of 30 parts fill the 300-part render budget exactly.
    const { view, viewport } = await mount(range('m', 10, 100, 30), loadEarlier)

    await scrollTo(viewport, 20)
    await update(messages => [...messages, message('live', 80, 1)])
    await update(messages => [...range('older', 4, 100, 30), ...messages])
    await act(async () => calls[0].resolve(true))
    await flush()

    expect(view.container.querySelectorAll('[data-transcript-row]')).toHaveLength(15)
    expect(view.container.querySelector('button')).toBeNull()
    expect(viewport.scrollTop).toBe(420)
  })

  it('retires the anchor when the page was filtered or failed, and the next request still runs', async () => {
    const { calls, loadEarlier } = deferredPage()
    const { viewport } = await mount(range('m', 10, 100), loadEarlier)

    await scrollTo(viewport, 20)
    // Only relation or state events: the transcript did not change.
    await act(async () => calls[0].resolve(true))
    await flush()

    await update(messages => [...range('late', 2, 100), ...messages])
    expect(viewport.scrollTop).toBe(20)

    await scrollTo(viewport, 10)
    expect(loadEarlier).toHaveBeenCalledTimes(2)
    await act(async () => calls[1].reject(new Error('offline')))
    await flush()

    await update(messages => [...range('later', 2, 100), ...messages, message('live', 80)])
    expect(viewport.scrollTop).toBe(10)

    await scrollTo(viewport, 0)
    expect(loadEarlier).toHaveBeenCalledTimes(3)
  })

  it('drops the old room anchor on a room change and pins the new room to its bottom', async () => {
    const { calls, loadEarlier } = deferredPage()
    const { view, viewport } = await mount(range('m', 10, 100), loadEarlier)

    await scrollTo(viewport, 20)
    view.rerender(<Harness initial={[]} loadEarlier={loadEarlier} sessionKey="room-b" />)
    await update(() => range('b', 12, 100))
    await resized(viewport)
    expect(viewport.scrollTop).toBe(700)
    await flush()

    // The old room's page resolves late; it must not touch the new room.
    await act(async () => calls[0].resolve(true))
    await flush()
    expect(viewport.scrollTop).toBe(700)

    // The new room's own history request is not blocked by the retired one.
    await scrollTo(viewport, 0)
    expect(loadEarlier).toHaveBeenCalledTimes(2)
  })

  it('keeps following new messages at the bottom', async () => {
    const { loadEarlier } = deferredPage()
    const { viewport } = await mount(range('m', 10, 100), loadEarlier)

    // Once the reader has touched it, use-stick-to-bottom alone follows, to scrollHeight - 1 - clientHeight.
    fireEvent.pointerDown(viewport)
    await update(messages => [...messages, message('live', 80)])
    await resized(viewport)
    await flush()

    expect(loadEarlier).not.toHaveBeenCalled()
    expect(viewport.scrollTop).toBe(579)
    expect(viewport.getAttribute('data-following')).toBe('true')
  })
})

// Owner report REQ-DESKTOP-CHAT-SWITCH-FLASH-01: a chat opened short of its end, then jumped.
describe('an opening chat never paints short of its newest message', () => {
  it('follows late layout in the same frame, before any animation frame runs', async () => {
    const { loadEarlier } = deferredPage()
    const view = render(<Harness initial={range('m', 10, 100)} loadEarlier={loadEarlier} sessionKey="room-a" />)
    const viewport = view.container.querySelector<HTMLElement>('[data-slot="aui_thread-viewport"]')!
    expect(viewport.scrollTop).toBe(500)
    expect(viewport.getAttribute('data-following')).toBe('true')

    // Measured rows, the composer dock's clearance: the content grows after the first commit.
    heights.set('m9', 239)
    await resized(viewport)
    expect(viewport.scrollTop).toBe(639)
  })

  it('leaves a reader who scrolled up alone, and hands the next chat a clean start', async () => {
    const { loadEarlier } = deferredPage()
    const { view, viewport } = await mount(range('m', 10, 100), loadEarlier)

    await scrollTo(viewport, 500)
    fireEvent.wheel(viewport, { deltaY: -100 })
    await scrollTo(viewport, 200)
    expect($threadJumpButtonVisible.get()).toBe(true)
    heights.set('m9', 400)
    await resized(viewport)
    expect(viewport.scrollTop).toBe(200)

    // A keyed remount, as the app does per room: the old chat's jump button goes with it.
    const jumps: boolean[] = []
    const stop = $threadJumpButtonVisible.listen(value => jumps.push(value))
    view.rerender(<Harness initial={range('b', 12, 100)} key="b" loadEarlier={loadEarlier} sessionKey="room-b" />)
    await flush()
    stop()
    expect(jumps).toEqual([false])
    const next = view.container.querySelector<HTMLElement>('[data-slot="aui_thread-viewport"]')!
    expect(next.scrollTop).toBe(700)
    expect(next.getAttribute('data-following')).toBe('true')
  })
})
