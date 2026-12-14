import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { MatrixMessage } from '../../shared/matrix'

import { MATRIX_COMPOSER_TURN_HOLD_MS, type MatrixComposerSend, useMatrixComposerTurnHold } from './composer-turn-hold'

interface Footer {
  agent: boolean
  sending: boolean
  sent: MatrixComposerSend | null
  live: boolean
  awaiting: boolean
  messages: MatrixMessage[]
}

const question: MatrixMessage = {
  id: '$question', sender: '@owner:test', body: 'Question', timestamp: 1, own: true,
  encrypted: true, decryptionFailed: false, pending: false, failed: false, attachment: false
}
const answer = { ...question, id: '$answer', sender: '@agent:test', own: false }
const accepted = () => ({ agent: answer.sender, eventId: question.id, at: Date.now() })

/** The footer as app.tsx draws it: the mic shows only when nothing sends, no turn is live, and no hold. */
function footer(initial: Partial<Footer> = {}) {
  let props: Footer = { agent: true, sending: false, sent: null, live: false, awaiting: false, messages: [], ...initial }
  const view = renderHook((each: Footer) => useMatrixComposerTurnHold({
    ...each, agent: each.agent ? answer.sender : undefined, dismissedEvents: []
  }), { initialProps: props })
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
    turn.step({ sending: false, sent: accepted() })
    expect(turn.mic()).toBe(false)
    // The accepted question lands in the timeline, still open.
    turn.step({ awaiting: true, messages: [question] })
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
    turn.step({ live: false, awaiting: false, messages: [question, answer] })

    expect(turn.changes()).toEqual([true, false, true])
    expect(turn.mic()).toBe(true)
  })

  it('also bridges the gap when the answer and typing end land on separate updates', () => {
    const turn = footer({ awaiting: false })

    turn.step({ sending: true })
    turn.step({ sending: false, sent: accepted(), awaiting: true, messages: [question] })
    turn.step({ live: true })
    // The answer lands first (Stop still shows its last typing), then typing ends.
    turn.step({ awaiting: false, messages: [question, answer] })
    turn.step({ live: false })

    expect(turn.changes()).toEqual([true, false, true])
  })

  it('never sticks: an agent that never begins gives the mic back after the hold', () => {
    const turn = footer()

    turn.step({ sending: true })
    turn.step({ sending: false, sent: accepted(), awaiting: true, messages: [question] })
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
    turn.step({ sending: false, sent: accepted() })
    turn.step({ awaiting: true, messages: [question] })
    turn.step({ awaiting: false, messages: [question, answer] })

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
    people.step({ sending: false, sent: accepted() })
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

  it('keeps just one timer through a second send, and none during Stop or after unmount', () => {
    const turn = footer()
    turn.step({ sent: accepted() })
    act(() => { vi.advanceTimersByTime(1000) })
    turn.step({ sent: { ...accepted(), eventId: '$second' } })
    expect(vi.getTimerCount()).toBe(1)
    act(() => { vi.advanceTimersByTime(MATRIX_COMPOSER_TURN_HOLD_MS - 1000) })
    expect(turn.mic()).toBe(false)
    turn.step({ live: true })
    expect(vi.getTimerCount()).toBe(0)
    // Typing may come and go before the accepted event syncs.
    turn.step({ live: false })
    expect(turn.mic()).toBe(false)
    expect(vi.getTimerCount()).toBe(1)
    turn.view.unmount()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('ignores a late acceptance after the answer, then arms a new send in the same millisecond', () => {
    const turn = footer({ messages: [question, answer] })
    turn.step({ sent: accepted() })
    expect(turn.mic()).toBe(true)
    turn.step({ sent: { ...accepted(), eventId: '$next' } })
    expect(turn.mic()).toBe(false)
    turn.step({ messages: [question, answer, { ...question, id: '$next', failed: true }] })
    expect(turn.mic()).toBe(true)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('releases on an addressed notice even before the echo, ignoring a different answer and interim remarks', () => {
    const turn = footer()
    turn.step({ sent: accepted() })
    turn.step({ messages: [{ ...answer, replyTo: '$older' }, { ...answer, interim: true, replyTo: question.id }] })
    expect(turn.mic()).toBe(false)
    turn.step({ messages: [{ ...answer, notice: true, replyTo: question.id }] })
    expect(turn.mic()).toBe(true)
    expect(vi.getTimerCount()).toBe(0)
  })
})
