/**
 * Native OD-2 exact-preview confirmation handler for `atum.apple-mac/1`.
 *
 * Shows exact operation, destination, title/subject, recipients, and full values
 * bound to `effect_id` with a strict `90 s` (`prompt_window_ms`) deadline.
 * Refuses immediately when the screen is locked.
 */
import type { AppleMacConfirmHandler, AppleMacConfirmOutcome, AppleMacWritePreview } from './gate'

export interface AppleMacConfirmDialogContent {
  readonly title: string
  readonly message: string
  readonly detail: string
  readonly approveLabel: string
  readonly cancelLabel: string
}

export function formatAppleMacConfirmDialog(preview: AppleMacWritePreview): AppleMacConfirmDialogContent {
  // Encode values individually so an embedded newline cannot forge another field.
  const lines = [
    `Operation: ${preview.op}`,
    `Effect ID: ${preview.effect_id}`,
    `Destination: ${JSON.stringify(preview.destination_name)}`
  ]

  if (preview.target_id) {lines.push(`Target: ${JSON.stringify(preview.target_id)}`)}
  if (preview.original_title) {lines.push(`Current title: ${JSON.stringify(preview.original_title)}`)}

  for (const [key, value] of Object.entries(preview.values ?? {})) {
    if (key !== 'external_content_read_in_turn') {lines.push(`${key}: ${JSON.stringify(value)}`)}
  }

  return {
    title: 'Confirm Apple Mac action',
    message: `Allow assistant to run ${preview.op}?`,
    detail: lines.join('\n'),
    approveLabel: 'Allow',
    cancelLabel: 'Cancel'
  }
}

export interface NativeConfirmDialogRunner {
  show(
    content: AppleMacConfirmDialogContent,
    signal: AbortSignal
  ): Promise<{ readonly approved: boolean; readonly cancelled?: boolean }>
}

export function createAppleMacConfirmHandler(options: {
  readonly isScreenLocked: () => Promise<boolean> | boolean
  readonly dialog: NativeConfirmDialogRunner
}): AppleMacConfirmHandler {
  return async (preview, { timeoutMs, signal }): Promise<AppleMacConfirmOutcome> => {
    if (signal.aborted) {
      return 'cancelled'
    }

    const deadline = Date.now() + timeoutMs
    const localAbort = new AbortController()
    const stopped = new Promise<never>((_, reject) => {
      localAbort.signal.addEventListener('abort', () => reject(new Error('cancelled')), { once: true })
    })
    let timedOut = false
    let callerAborted = false

    const onCallerAbort = () => {
      callerAborted = true
      localAbort.abort()
    }

    signal.addEventListener('abort', onCallerAbort, { once: true })

    const timer = setTimeout(() => {
      timedOut = true
      localAbort.abort()
    }, timeoutMs)

    timer.unref?.()

    try {
      if (await Promise.race([Promise.resolve(options.isScreenLocked()), stopped])) {return 'unavailable'}
      if (signal.aborted) {return 'cancelled'}
      if (Date.now() >= deadline) {return 'timeout'}

      const content = formatAppleMacConfirmDialog(preview)
      const answer = await Promise.race([options.dialog.show(content, localAbort.signal), stopped])

      if (callerAborted || signal.aborted) {
        return 'cancelled'
      }

      if (timedOut || Date.now() >= deadline) {
        return 'timeout'
      }

      if (answer.approved) {
        return 'approved'
      }

      return answer.cancelled === false ? 'timeout' : 'cancelled'
    } catch {
      if (callerAborted || signal.aborted) {
        return 'cancelled'
      }

      return timedOut ? 'timeout' : 'cancelled'
    } finally {
      clearTimeout(timer)
      signal.removeEventListener('abort', onCallerAbort)
    }
  }
}
