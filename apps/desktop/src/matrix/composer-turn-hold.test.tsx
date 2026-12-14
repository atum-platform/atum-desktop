import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { MATRIX_COMPOSER_TURN_HOLD_MS, useMatrixComposerTurnHold } from './composer-turn-hold'

interface Footer {
  agent: boolean
  sending: boolean
  sentAt: number | null
  live: boolean
  awaiting: boolean
}

/** The footer as app.tsx draws it: the mic shows only when nothing sends, no turn is live, and no hold. */
function footer(initial: Partial<Footer> = {}) {
  let props: Footer = { agent: true, sending: false, sentAt: null, live: false, awaiting: false, ...initial }
  const view = renderHook((each: Footer) => useMatrixComposerTurnHold(each), { initialProps: props })
  const mic = () => !props.sending && !props.live && !view.result.current
  const shown: boolean[] = [mic()]

  const step = (next: Partial<Footer>) => {
    props = { ...props, ...next }
    view.rerender(props)
    shown.push(mic())
  }

  /** Each change of the mic, in order: a single step-aside reads [true, false, true]. */
  const changes = () => shown.filter((value, index) => index === 0 || value !== shown[index - 1])

  return { view, step, mic, changes }
}

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('the composer mic across one agent turn (owner 2026-12-14)', () => {
  it('steps aside once from Send to the answer: no flash after acceptance, on typing lapses, or interim remarks', () => {
    const turn = footer()

    turn.step({ sending: true })
    // The server accepted the message; the agent has not begun. Before the fix the mic came back here.
    turn.step({ sending: false, sentAt: Date.now() })
    expect(turn.mic()).toBe(false)
    // The accepted question lands in the timeline, still open.
    turn.step({ awaiting: true })
    // Typing begins: Stop takes Send's slot.
    turn.step({ live: true })
    // Typing lapses between deliveries while the question is still open, then renews; twice.
    turn.step({ live: false })
    expect(turn.mic()).toBe(false)
    turn.step({ live: true })
    turn.step({ live: false })
    turn.step({ live: true })
    // An interim remark does not answer the question: still awaiting, still live.
    turn.step({ live: true, awaiting: true })
    // The answer lands and typing ends together.
    turn.step({ live: false, awaiting: false })

    expect(turn.changes()).toEqual([true, false, true])
    expect(turn.mic()).toBe(true)
  })

  it('also bridges the gap when the answer and typing end land on separate updates', () => {
    const turn = footer({ awaiting: false })

    turn.step({ sending: true })
    turn.step({ sending: false, sentAt: Date.now(), awaiting: true })
    turn.step({ live: true })
    // The answer lands first (Stop still shows its last typing), then typing ends.
    turn.step({ awaiting: false })
    turn.step({ live: false })

    expect(turn.changes()).toEqual([true, false, true])
  })

  it('never sticks: an agent that never begins gives the mic back after the hold', () => {
    const turn = footer()

    turn.step({ sending: true })
    turn.step({ sending: false, sentAt: Date.now(), awaiting: true })
    expect(turn.mic()).toBe(false)

    act(() => {
      vi.advanceTimersByTime(MATRIX_COMPOSER_TURN_HOLD_MS - 1)
    })
    expect(turn.view.result.current).toBe(true)

    act(() => {
      vi.advanceTimersByTime(1)
    })
    expect(turn.view.result.current).toBe(false)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('lets go the moment the waiting question closes, before any Stop (a fast answer, a failure, a dismissal)', () => {
    const turn = footer()

    turn.step({ sending: true })
    turn.step({ sending: false, sentAt: Date.now() })
    turn.step({ awaiting: true })
    turn.step({ awaiting: false })

    expect(turn.mic()).toBe(true)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('holds nothing after a send that was not accepted', () => {
    const turn = footer({ awaiting: true })

    turn.step({ sending: true })
    turn.step({ sending: false })

    expect(turn.mic()).toBe(true)
  })

  it('holds nothing in a people chat, and nothing once a turn ends with its answer', () => {
    const people = footer({ agent: false })
    people.step({ sending: true })
    people.step({ sending: false, sentAt: Date.now() })
    expect(people.mic()).toBe(true)

    const answered = footer({ live: true, awaiting: true })
    answered.step({ live: false, awaiting: false })
    expect(answered.mic()).toBe(true)
  })

  it('bridges a Stop that lapses while the question is still open, and never past the hold', () => {
    const turn = footer({ live: true, awaiting: true })

    turn.step({ live: false })
    expect(turn.mic()).toBe(false)

    act(() => {
      vi.advanceTimersByTime(MATRIX_COMPOSER_TURN_HOLD_MS)
    })
    expect(turn.view.result.current).toBe(false)
  })
})
