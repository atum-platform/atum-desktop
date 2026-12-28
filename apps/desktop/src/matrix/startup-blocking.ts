import type { MatrixSnapshot } from '../../shared/matrix'

/**
 * The account steps a launch can stop on: the Atum account connection (`connect`) or this
 * Mac's recovery key (`recovery`).
 */
export function matrixLaunchAccountStep(snapshot: MatrixSnapshot): 'connect' | 'recovery' | null {
  if (!snapshot.identity) {
    return null
  }

  const readiness = snapshot.readiness

  if (readiness) {
    if (readiness.phase !== 'blocked') {
      return null
    }

    return readiness.code === 'action_required' ? 'connect' : readiness.code === 'recovery_required' ? 'recovery' : null
  }

  return snapshot.state === 'ready' && snapshot.startup?.state === 'action_required' ? 'connect' : null
}

/**
 * The person's own chats are usable: the readiness gate has passed its first step, which
 * waits for this account's chats (the SDK cache or its first sync).
 */
export function matrixChatReady(snapshot: MatrixSnapshot): boolean {
  const readiness = snapshot.readiness

  // A session still connecting has nothing to show yet, whatever the gate last said.
  if (!snapshot.identity || snapshot.state === 'connecting') {
    return false
  }

  // Builds without the readiness gate: a ready account is a synced one.
  if (!readiness) {
    return snapshot.state === 'ready'
  }

  return (
    readiness.phase === 'ready' || readiness.phase === 'degraded' || (readiness.step ?? 'signed_in') !== 'signed_in'
  )
}

/** Errors that end the account's session rather than its connection; they keep their own handling. */
const SESSION_ENDED = new Set(['matrix_signed_out', 'matrix_sign_out_pending'])

/** This Mac's own chat engine did not start, or stopped (also when the disk is too full to save
 * its sign-in, `matrix_disk_full`): not a network problem. */
export const MATRIX_ENGINE_ERRORS: ReadonlySet<string> = new Set([
  'matrix_sdk_start_failed',
  'matrix_sdk_stopped',
  'matrix_disk_full'
])

/**
 * A saved account whose chats can't be reached at all: its session is in error before the
 * chats were ever ready.
 */
export function matrixLaunchUnreachable(snapshot: MatrixSnapshot): boolean {
  return (
    Boolean(snapshot.identity) &&
    snapshot.state === 'error' &&
    !SESSION_ENDED.has(snapshot.error ?? '') &&
    !matrixChatReady(snapshot)
  )
}

/**
 * Cold start waits only for sign-in/chat sync and an account step: the window opens into the
 * live chat as soon as the chat session is ready.
 */
export function matrixStartupBlocking(snapshot: MatrixSnapshot): boolean {
  if (!snapshot.identity || snapshot.state === 'signed_out' || snapshot.state === 'signing_in') {
    return false
  }

  if (snapshot.state === 'error') {
    return matrixLaunchUnreachable(snapshot)
  }

  if (snapshot.readiness) {
    return !matrixChatReady(snapshot) || matrixLaunchAccountStep(snapshot) !== null
  }

  // Builds without the readiness gate: the older setup steps.
  if (snapshot.state === 'connecting') {
    return true
  }

  return (
    snapshot.state === 'ready' &&
    (matrixLaunchAccountStep(snapshot) !== null || Boolean(snapshot.domainEnabled && snapshot.startup?.state === 'working'))
  )
}
