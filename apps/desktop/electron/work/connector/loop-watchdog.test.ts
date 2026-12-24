import { EventEmitter } from 'node:events'
import { setTimeout as delay } from 'node:timers/promises'

import { afterEach, describe, expect, it, vi } from 'vitest'

import { type EventLoopStallSample, type EventLoopWatchdog, startEventLoopWatchdog } from './loop-watchdog'

function busyWait(ms: number): void {
  const until = performance.now() + ms

  while (performance.now() < until) {
    // Deliberately block the event loop to trigger monitorEventLoopDelay.
  }
}

describe('startEventLoopWatchdog', () => {
  const active: EventLoopWatchdog[] = []

  afterEach(() => {
    for (const watchdog of active.splice(0)) {
      watchdog.stop()
    }
  })

  it('reports stall metrics when max event-loop delay reaches threshold and resets between intervals', async () => {
    const samples: EventLoopStallSample[] = []

    const watchdog = startEventLoopWatchdog({
      resolutionMs: 10,
      intervalMs: 80,
      thresholdMs: 40,
      onStall: sample => {
        samples.push(sample)
      }
    })

    active.push(watchdog)

    // Let monitorEventLoopDelay complete its initial baseline tick.
    await delay(30)
    busyWait(100)
    await delay(120)

    expect(samples.length).toBeGreaterThanOrEqual(1)
    expect(samples[0].maxDelayMs).toBeGreaterThanOrEqual(40)
    expect(samples[0].p99DelayMs).toBeGreaterThanOrEqual(0)
    expect(samples[0].meanDelayMs).toBeGreaterThanOrEqual(0)

    const countAfterStall = samples.length
    await delay(180)
    expect(samples.length).toBe(countAfterStall)
  })

  it('excludes sleep even when overdue timers run before resume, then detects awake stalls', async () => {
    const powerMonitor = new EventEmitter()
    const onStall = vi.fn()
    const watchdog = startEventLoopWatchdog({
      powerMonitor,
      resolutionMs: 10,
      intervalMs: 80,
      thresholdMs: 70,
      onStall
    })

    active.push(watchdog)
    await delay(35)
    powerMonitor.emit('suspend')
    busyWait(150)
    await delay(100)
    powerMonitor.emit('resume')
    await delay(100)
    expect(onStall).not.toHaveBeenCalled()

    busyWait(150)
    await delay(120)
    expect(onStall).toHaveBeenCalled()

    powerMonitor.emit('suspend')
    watchdog.stop()
    expect(powerMonitor.listenerCount('suspend')).toBe(0)
    expect(powerMonitor.listenerCount('resume')).toBe(0)
  })

  it('does not emit when event-loop delay stays below threshold', async () => {
    const onStall = vi.fn()

    const watchdog = startEventLoopWatchdog({
      resolutionMs: 10,
      intervalMs: 40,
      thresholdMs: 5_000,
      onStall
    })

    active.push(watchdog)

    await delay(110)
    expect(onStall).not.toHaveBeenCalled()
  })

  it('stop() is idempotent and prevents any further stall callbacks', async () => {
    const onStall = vi.fn()

    const watchdog = startEventLoopWatchdog({
      resolutionMs: 10,
      intervalMs: 40,
      thresholdMs: 25,
      onStall
    })

    await delay(30)
    watchdog.stop()
    watchdog.stop()

    busyWait(60)
    await delay(100)
    expect(onStall).not.toHaveBeenCalled()
  })

  it('swallows errors thrown by onStall and continues monitoring', async () => {
    let calls = 0

    const watchdog = startEventLoopWatchdog({
      resolutionMs: 10,
      intervalMs: 70,
      thresholdMs: 35,
      onStall: () => {
        calls++

        if (calls === 1) {
          throw new Error('sink_unavailable')
        }
      }
    })

    active.push(watchdog)

    await delay(30)
    busyWait(90)
    await delay(100)
    busyWait(90)
    await delay(100)

    expect(calls).toBeGreaterThanOrEqual(2)
  })
})
