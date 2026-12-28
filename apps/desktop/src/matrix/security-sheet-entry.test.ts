// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { MatrixSecuritySheetBridge, MatrixSecuritySheetView } from '../../shared/matrix-security-sheet'

import { mountSecuritySheet } from './security-sheet-entry'

describe('security-sheet-entry countdown lifecycle', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-10-10T00:00:00Z'))
    document.body.innerHTML = '<div id="root"></div>'
  })

  afterEach(() => {
    vi.useRealTimers()
    delete window.atumSecuritySheet
    Object.defineProperty(document, 'hidden', { configurable: true, value: false })
  })

  it('auto-stops the countdown at expiresAt and pauses while hidden', async () => {
    let pushView: ((view: MatrixSecuritySheetView | null) => void) | undefined
    const expiresAt = Date.now() + 3_000

    const view: MatrixSecuritySheetView = {
      version: 1,
      kind: 'recoveryShow',
      token: 'tok-1',
      operationId: 'op-1',
      locale: 'en',
      pending: false,
      key: 'AAAA-BBBB',
      shownAt: Date.now(),
      expiresAt
    }

    const bridge: MatrixSecuritySheetBridge = {
      read: vi.fn(async () => view),
      subscribe: vi.fn(cb => {
        pushView = cb

        return () => {}
      }),
      action: vi.fn(async () => null),
      close: vi.fn(async () => {})
    }

    window.atumSecuritySheet = bridge
    mountSecuritySheet()
    await Promise.resolve()
    await Promise.resolve()

    const countdown = document.querySelector('[data-sheet-countdown]') as HTMLElement
    expect(countdown.textContent).toBe('Hidden in 0:03')
    expect(vi.getTimerCount()).toBe(1)

    // Hide document: interval pauses (0 active timers).
    Object.defineProperty(document, 'hidden', { configurable: true, value: true })
    document.dispatchEvent(new Event('visibilitychange'))
    expect(vi.getTimerCount()).toBe(0)

    // Advance 2 seconds while hidden, then unhide: immediately updates and re-arms.
    vi.advanceTimersByTime(2_000)
    Object.defineProperty(document, 'hidden', { configurable: true, value: false })
    document.dispatchEvent(new Event('visibilitychange'))
    expect(countdown.textContent).toBe('Hidden in 0:01')
    expect(vi.getTimerCount()).toBe(1)

    // Reach expiresAt: renders 0:00 and auto-stops interval.
    vi.advanceTimersByTime(1_000)
    expect(countdown.textContent).toBe('Hidden in 0:00')
    expect(vi.getTimerCount()).toBe(0)

    // Closing view cleans up cleanly.
    pushView?.(null)
    expect(vi.getTimerCount()).toBe(0)
  })
})
