function isDocumentHidden(): boolean {
  return typeof document !== 'undefined' && (document.hidden || document.visibilityState === 'hidden')
}

/**
 * Runs a periodic callback only while the document is visible. Actually clears the underlying
 * interval timer while hidden (0 hidden-window wakeups) and re-arms on visibility return.
 */
export function startVisibleInterval(
  callback: () => void,
  intervalMs: number,
  options: { runOnVisible?: boolean } = {}
): () => void {
  const { runOnVisible = true } = options
  let disposed = false
  let timer: ReturnType<typeof globalThis.setInterval> | undefined

  const tick = () => {
    if (disposed || isDocumentHidden()) {
      pause()

      return
    }

    callback()
  }

  const pause = () => {
    if (timer !== undefined) {
      globalThis.clearInterval(timer)
      timer = undefined
    }
  }

  const arm = () => {
    if (disposed || timer !== undefined || isDocumentHidden()) {
      return
    }

    timer = globalThis.setInterval(tick, intervalMs)
  }

  const onVisibilityChange = () => {
    if (disposed) {
      return
    }

    if (isDocumentHidden()) {
      pause()

      return
    }

    arm()

    if (runOnVisible) {
      callback()
    }
  }

  arm()

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', onVisibilityChange)
  }

  return () => {
    if (disposed) {
      return
    }

    disposed = true
    pause()

    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', onVisibilityChange)
    }
  }
}
