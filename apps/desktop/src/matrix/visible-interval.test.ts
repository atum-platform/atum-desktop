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
})
