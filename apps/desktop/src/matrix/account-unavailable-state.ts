import type { MatrixSnapshot } from '../../shared/matrix'

/** The renderer could not read main's first snapshot: nothing is known about an account. */
export const MATRIX_SNAPSHOT_UNAVAILABLE = 'matrix_snapshot_unavailable'

const ACCOUNT_ERRORS = new Set([
  MATRIX_SNAPSHOT_UNAVAILABLE,
  'matrix_sign_out_pending',
  'matrix_vault_unavailable',
  'matrix_sdk_start_failed',
  'matrix_sdk_stopped',
  'matrix_disk_full'
])

/**
 * Whether the window, with no account it can open, is about an account saved here rather
 * than signing in: its session is in error with one of the account's own errors.
 */
export function matrixAccountUnavailable({ error, state }: Pick<MatrixSnapshot, 'error' | 'state'>): boolean {
  return (state === 'error' || state === 'offline') && ACCOUNT_ERRORS.has(error ?? '')
}
