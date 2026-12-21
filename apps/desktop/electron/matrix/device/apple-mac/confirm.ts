/**
 * Native OD-2 exact-preview confirmation handler for `atum.apple-mac/1`.
 *
 * Shows exact operation, destination, title/subject, recipients, and body excerpt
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
  const lines: string[] = [
    `Operation: ${preview.op}`,
    `Destination: ${preview.destination_name}`
  ]

  if (preview.title) {
    lines.push(`Title: ${preview.title}`)
  }

  if (preview.subject) {
    lines.push(`Subject: ${preview.subject}`)
  }

  if (preview.to && preview.to.length > 0) {
    lines.push(`To: ${preview.to.join(', ')}`)
  }

  if (preview.cc && preview.cc.length > 0) {
    lines.push(`Cc: ${preview.cc.join(', ')}`)
  }

  if (preview.start && preview.end) {
    lines.push(`Time: ${preview.start} -> ${preview.end}`)
  }

  if (preview.due) {
    lines.push(`Due: ${preview.due}`)
  }

  if (preview.body_excerpt) {
    lines.push(`Preview:\n${preview.body_excerpt}`)
  }

  lines.push(`Effect ID: ${preview.effect_id}`)

  return {
    title: 'Confirm Apple Mac action',
    message: `Allow assistant to run ${preview.op} in ${preview.destination_name}?`,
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

    if (await options.isScreenLocked()) {
      return 'unavailable'
    }

    const localAbort = new AbortController()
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
      const content = formatAppleMacConfirmDialog(preview)
      const answer = await options.dialog.show(content, localAbort.signal)

      if (callerAborted || signal.aborted) {
        return 'cancelled'
      }

      if (timedOut) {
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
