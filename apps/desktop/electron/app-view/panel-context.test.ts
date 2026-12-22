import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { AppViewPanelContext } from '../../shared/app-view/ipc'

import { createPanelContextTracker, PANEL_CONTEXT_FOCUS_MS, type PanelContextPage } from './panel-context'

const PATH = '/bao-cao/3f2b6c1e-7a54-4d0e-9a51-0c2f6d1b8e77'

const entity = (id: string) => ({ kind: 'report', id, label: `Báo cáo ${id}` })

function fixture() {
  let ids = 0

  let page: PanelContextPage | null = {
    visit: '1', appId: '00000000-0000-4000-8000-0000000000a7', routeId: 'reports', path: PATH
  }

  const states: Array<AppViewPanelContext | null> = []
  const ready: string[] = []

  const tracker = createPanelContextTracker({
    page: () => page,
    interactive: () => true,
    publish: state => states.push(state),
    sendReady: message => ready.push(message.nonce),
    now: () => Date.now(),
    randomId: () => `00000000-0000-4000-8000-${String(++ids).padStart(12, '0')}`
  })

  tracker.sync()

  return {
    tracker,
    states,
    ready,
    label: () => states.at(-1)?.label,
    turn: (next: PanelContextPage | null) => {
      page = next
      tracker.sync()
    },
    page: () => page!,
    say: (value: unknown, nonce = ready.at(-1)) =>
      tracker.guest({ profile: 'atum.panel/1', type: 'context', nonce, context: { path: PATH, ...(value ? { entity: value } : {}) } })
  }
}

describe('panel context focus', () => {
  beforeEach(() => void vi.useFakeTimers())
  afterEach(() => void vi.useRealTimers())

  it('clears the old item at once and shows only the latest replacement', () => {
    const f = fixture()
    f.say(entity('A'))
    expect(f.label()).toBe('Báo cáo A')
    vi.advanceTimersByTime(1_000)

    f.say(entity('B'))
    expect(f.label()).toBeUndefined()
    f.say(entity('C'))
    f.say(entity('D'))
    expect(f.label()).toBeUndefined()
    vi.advanceTimersByTime(PANEL_CONTEXT_FOCUS_MS)
    expect(f.label()).toBe('Báo cáo D')
  })

  it('applies at most four items a second however fast they come', () => {
    const f = fixture()

    for (let step = 0; step < 35; step += 1) {
      f.say(entity(`N${step}`))
      vi.advanceTimersByTime(1_000 / 35)
    }

    expect(f.states.filter(state => state?.label).length).toBeLessThanOrEqual(4)
  })

  it('clears immediately under throttling, and a queued item never comes back', () => {
    const f = fixture()
    f.say(entity('A'))
    f.say(entity('B'))
    f.say(null)
    expect(f.label()).toBeUndefined()
    vi.advanceTimersByTime(5_000)
    expect(f.label()).toBeUndefined()
    expect(f.states.filter(state => state?.label)).toHaveLength(1)
  })

  it('drops everything when a page overflows, then listens again', () => {
    const f = fixture()

    for (let step = 0; step < 60; step += 1) {
      f.say(entity('A'))
    }

    expect(f.label()).toBeUndefined()
    vi.advanceTimersByTime(1_000)
    f.say(entity('A'))
    expect(f.label()).toBe('Báo cáo A')
  })

  it('does not land a queued item on the next page', () => {
    const f = fixture()
    f.say(entity('A'))
    f.say(entity('B'))
    f.turn({ ...f.page(), visit: '2' })
    vi.advanceTimersByTime(1_000)
    expect(f.label()).toBeUndefined()
    expect(new Set(f.ready).size).toBe(2)
    f.turn(null)
    expect(f.states.at(-1)).toBeNull()
  })

  it('keeps an unchanged item without a new revision', () => {
    const f = fixture()
    f.say(entity('A'))
    const count = f.states.length
    f.say(entity('A'))
    f.tracker.sync()
    expect(f.states).toHaveLength(count)
  })

  it('falls back to the route when page and item together pass 512 bytes', () => {
    const f = fixture()
    const path = `/${'a'.repeat(52)}/${'b'.repeat(52)}/${'c'.repeat(52)}`
    f.turn({ ...f.page(), visit: '2', routeId: 'r'.repeat(64), path })
    const wide = { kind: 'k'.repeat(32), id: 'i'.repeat(64), label: 'ộ'.repeat(30) }
    f.tracker.guest({ profile: 'atum.panel/1', type: 'context', nonce: f.ready.at(-1), context: { path, entity: wide } })
    expect(f.states.at(-1)).toEqual({ revision: expect.any(String), routeId: 'r'.repeat(64) })
    expect(f.tracker.snapshot(f.states.at(-1)!.revision)?.context).toEqual({ surface: 'panel', route_id: 'r'.repeat(64), path })
  })
})
