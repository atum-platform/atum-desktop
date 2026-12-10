/**
 * The pairing token is a one-time administrative grant. Nothing in this lane
 * logs a URL, an argv or a command's output; this is the belt for anything
 * that might still be forwarded (an error message, a driver note).
 */
const PAIRING_TOKEN = /(token=)[A-Za-z0-9_-]+/giu
const PAIRING_LINE = /pairingUrl:\s*\S+/giu
const LONG_SECRET = /\b[A-Za-z0-9_-]{24,}\.[A-Za-z0-9_-]{8,}\b/gu

export function redactPairingSecrets(text: string): string {
  return text
    .replace(PAIRING_LINE, 'pairingUrl: [redacted]')
    .replace(PAIRING_TOKEN, '$1[redacted]')
    .replace(LONG_SECRET, '[redacted]')
}

/** An Error that carries a stable code and no free text from a child process. */
export class WorkSessionError extends Error {
  /** `detail`: the underlying safe code when `code` is a summary (a rolled-back trial's `work_trial_deadline`). */
  constructor(readonly code: string, readonly detail?: string) {
    super(code)
    this.name = 'WorkSessionError'
  }
}

/** A reason reduced to a plain code, or undefined: never a message that could carry a path or a secret. */
export function safeReasonCode(reason: string | undefined): string | undefined {
  return reason && /^[a-z][a-z0-9_]{0,63}$/u.test(reason) ? reason : undefined
}
