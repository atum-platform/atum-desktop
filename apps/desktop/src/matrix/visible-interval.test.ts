// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'

import { startVisibleInterval } from './visible-interval'

function setDocumentHidden(hidden: boolean) {
  Object.defineProperty(document, 'hidden', { configurable: true, value: hidden })
}

afterEach(() => {
  setDocumentHidden(false)
  vi.useRealTimers()
})

describe('startVisibleInterval', () => {
  it('pauses interval ticks while hidden and fires once on visibility return', () => {
    vi.useFakeTimers()
    setDocumentHidden(false)
    const tick = vi.fn()
    const stop = startVisibleInterval(tick, 1_000)

    vi.advanceTimersByTime(1_000)
    expect(tick).toHaveBeenCalledTimes(1)

    setDocumentHidden(true)
    vi.advanceTimersByTime(5_000)
    expect(tick).toHaveBeenCalledTimes(1)

    setDocumentHidden(false)
    document.dispatchEvent(new Event('visibilitychange'))
    expect(tick).toHaveBeenCalledTimes(2)

    stop()
    stop()
    vi.advanceTimersByTime(3_000)
    document.dispatchEvent(new Event('visibilitychange'))
    expect(tick).toHaveBeenCalledTimes(2)
  })

  it('respects runOnVisible: false', () => {
    vi.useFakeTimers()
    setDocumentHidden(true)
    const tick = vi.fn()
    const stop = startVisibleInterval(tick, 1_000, { runOnVisible: false })

    setDocumentHidden(false)
    document.dispatchEvent(new Event('visibilitychange'))
    expect(tick).not.toHaveBeenCalled()

    vi.advanceTimersByTime(1_000)
    expect(tick).toHaveBeenCalledTimes(1)
    stop()
  })

  it('clears the active timer while hidden (zero wakeups) and re-arms on visibility return', () => {
    vi.useFakeTimers()
    setDocumentHidden(false)
    const tick = vi.fn()
    const stop = startVisibleInterval(tick, 1_000)

    expect(vi.getTimerCount()).toBe(1)

    setDocumentHidden(true)
    document.dispatchEvent(new Event('visibilitychange'))
    expect(vi.getTimerCount()).toBe(0)

    vi.advanceTimersByTime(10_000)
    expect(tick).not.toHaveBeenCalled()

    setDocumentHidden(false)
    document.dispatchEvent(new Event('visibilitychange'))
    expect(tick).toHaveBeenCalledTimes(1)
    expect(vi.getTimerCount()).toBe(1)

    vi.advanceTimersByTime(1_000)
    expect(tick).toHaveBeenCalledTimes(2)

    stop()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('arms zero timers when started while already hidden', () => {
    vi.useFakeTimers()
    setDocumentHidden(true)
    const tick = vi.fn()
    const stop = startVisibleInterval(tick, 1_000, { runOnVisible: false })

    expect(vi.getTimerCount()).toBe(0)
    vi.advanceTimersByTime(5_000)
    expect(tick).not.toHaveBeenCalled()

    setDocumentHidden(false)
    document.dispatchEvent(new Event('visibilitychange'))
    expect(vi.getTimerCount()).toBe(1)
    expect(tick).not.toHaveBeenCalled()

    vi.advanceTimersByTime(1_000)
    expect(tick).toHaveBeenCalledTimes(1)
    stop()
    expect(vi.getTimerCount()).toBe(0)
  })
})
