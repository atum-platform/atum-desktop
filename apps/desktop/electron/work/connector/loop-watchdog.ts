import { monitorEventLoopDelay } from 'node:perf_hooks'

export const DEFAULT_LOOP_WATCHDOG_RESOLUTION_MS = 20
export const DEFAULT_LOOP_WATCHDOG_INTERVAL_MS = 10_000
export const DEFAULT_LOOP_WATCHDOG_THRESHOLD_MS = 2_000

export interface EventLoopStallSample {
  maxDelayMs: number
  p99DelayMs: number
  meanDelayMs: number
}

export interface EventLoopWatchdogOptions {
  powerMonitor?: Pick<NodeJS.EventEmitter, 'on' | 'removeListener'>
  resolutionMs?: number
  intervalMs?: number
  thresholdMs?: number
  onStall: (sample: EventLoopStallSample) => void
}

export interface EventLoopWatchdog {
  stop(): void
}

function nanosecondsToMs(ns: number): number {
  if (!Number.isFinite(ns) || ns <= 0) {
    return 0
  }

  return Math.round(ns / 1_000_000)
}

/**
 * Monitors the main-process Node/libuv event loop using `node:perf_hooks`
 * `monitorEventLoopDelay` and reports stalls exceeding `thresholdMs`.
 * The sampling timer is unref'd so it never delays process exit.
 */
export function startEventLoopWatchdog(options: EventLoopWatchdogOptions): EventLoopWatchdog {
  const resolutionMs = options.resolutionMs ?? DEFAULT_LOOP_WATCHDOG_RESOLUTION_MS
  const intervalMs = options.intervalMs ?? DEFAULT_LOOP_WATCHDOG_INTERVAL_MS
  const thresholdMs = options.thresholdMs ?? DEFAULT_LOOP_WATCHDOG_THRESHOLD_MS

  const histogram = monitorEventLoopDelay({ resolution: resolutionMs })
  histogram.enable()

  let stopped = false

  // Darwin libuv measures elapsed time through sleep. Stop sampling before sleep
  // because overdue timers can run before Electron delivers the resume event.
  const suspend = () => histogram.disable()
  const resume = () => {
    if (!stopped) {
      histogram.reset()
      histogram.enable()
    }
  }

  options.powerMonitor?.on('suspend', suspend)
  options.powerMonitor?.on('resume', resume)

  const timer = setInterval(() => {
    if (stopped) {
      return
    }

    const maxDelayMs = nanosecondsToMs(histogram.max)
    const p99DelayMs = nanosecondsToMs(histogram.percentile(99))
    const meanDelayMs = nanosecondsToMs(histogram.mean)
    histogram.reset()

    if (maxDelayMs >= thresholdMs) {
      try {
        options.onStall({ maxDelayMs, p99DelayMs, meanDelayMs })
      } catch {
        /* Diagnostics only. */
      }
    }
  }, intervalMs)

  timer.unref()

  return {
    stop() {
      if (stopped) {
        return
      }

      stopped = true
      options.powerMonitor?.removeListener('suspend', suspend)
      options.powerMonitor?.removeListener('resume', resume)
      clearInterval(timer)
      histogram.disable()
    }
  }
}
