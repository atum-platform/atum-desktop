/**
 * Runs a periodic callback only while the document is visible, pausing ticks while the
 * window is hidden and optionally invoking once when visibility returns.
 */
export function startVisibleInterval(
  callback: () => void,
  intervalMs: number,
  options: { runOnVisible?: boolean } = {}
): () => void {
  const { runOnVisible = true } = options
  let disposed = false

  const tick = () => {
    if (disposed || (typeof document !== 'undefined' && document.hidden)) {
      return
    }

    callback()
  }

  const timer = globalThis.setInterval(tick, intervalMs)

  const onVisibilityChange = () => {
    if (!disposed && typeof document !== 'undefined' && !document.hidden) {
      callback()
    }
  }

  if (runOnVisible && typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', onVisibilityChange)
  }

  return () => {
    if (disposed) {
      return
    }

    disposed = true
    globalThis.clearInterval(timer)

    if (runOnVisible && typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', onVisibilityChange)
    }
  }
}
