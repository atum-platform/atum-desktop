import { diagnosticFrames } from '../../shared/diagnostic-frames'
import type {} from '../../shared/matrix-desktop-services'

function diagnosticKind(error: unknown, fallback: string): string {
  if (!(error instanceof Error) || !/^[A-Za-z][A-Za-z0-9_]{0,119}$/.test(error.name)) {
    return fallback
  }

  return error.name
}

function report(error: unknown, fallbackKind: string, location?: ErrorEvent): void {
  const diagnostics = window.atumDiagnostics ?? window.atumDesktopServices
  let frames = diagnosticFrames(error instanceof Error ? error.stack : undefined)

  // Chromium can supply an owned script location even when it omits Error or stack.
  if (frames.length === 0 && location && /^atum-matrix:\/\/(?:ui|sdk)\/[A-Za-z0-9/_.-]+$/.test(location.filename)
    && location.lineno > 0 && location.colno > 0) {
    frames = diagnosticFrames(`at ${location.filename}:${location.lineno}:${location.colno}`)
  }

  diagnostics?.error({
    operation: 'renderer',
    kind: diagnosticKind(error, fallbackKind),
    ...(frames.length
      ? {
          stack: frames
            .map(frame => `at ${frame.filename}:${frame.lineno}:${frame.colno}`)
            .reverse()
            .join('\n')
        }
      : {})
  })
}

/** Only shipped bundle coordinates survive. Main repeats the same allowlist. */
export function reportMatrixRendererError(error: unknown): void {
  report(error, 'Error')
}

export function installMatrixDiagnostics(): () => void {
  const onError = (event: ErrorEvent) => {
    if (event instanceof ErrorEvent) {
      report(event.error, 'RendererErrorEvent', event)
    }
  }

  const onRejection = (event: PromiseRejectionEvent) => report(event.reason, 'RendererUnhandledRejection')

  window.addEventListener('error', onError)
  window.addEventListener('unhandledrejection', onRejection)

  return () => {
    window.removeEventListener('error', onError)
    window.removeEventListener('unhandledrejection', onRejection)
  }
}
