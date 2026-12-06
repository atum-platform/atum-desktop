/** Global Matrix account data read by Synapse's `AtumInviteGuard` (`atum_invite_guard.py`).
 * Exact schema: `{ "mode": "everyone" | "contacts_only" | "friend_bots_off" }`.
 * Absent means `"everyone"`; any malformed object causes Synapse to fail closed (`M_FORBIDDEN`). */
export const MATRIX_INVITE_PRIVACY_ACCOUNT_DATA = 'io.atum.privacy.invites' as const

export const MATRIX_INVITE_PRIVACY_MODES = ['everyone', 'contacts_only', 'friend_bots_off'] as const

export type MatrixInvitePrivacyMode = (typeof MATRIX_INVITE_PRIVACY_MODES)[number]

export interface MatrixInvitePrivacy {
  mode: MatrixInvitePrivacyMode
  writable: boolean
  invalid?: boolean
}

export function isMatrixInvitePrivacyMode(value: unknown): value is MatrixInvitePrivacyMode {
  return value === 'everyone' || value === 'contacts_only' || value === 'friend_bots_off'
}

/** Absent (`undefined`/`null`) defaults to `{ mode: 'everyone', valid: true }`.
 * Matches Synapse `AtumInviteGuard` read semantics: accepts any plain object whose own
 * `mode` is in the closed 3-mode union even when extra keys are present.
 * Any malformed record or unknown mode returns `{ mode: 'everyone', valid: false }` so callers
 * can flag/repair instead of misrepresenting Synapse's fail-closed `M_FORBIDDEN` state. */
export function parseMatrixInvitePrivacy(value: unknown): { mode: MatrixInvitePrivacyMode; valid: boolean } {
  if (value === undefined || value === null) {
    return { mode: 'everyone', valid: true }
  }

  if (typeof value !== 'object' || Array.isArray(value)) {
    return { mode: 'everyone', valid: false }
  }

  const row = value as Record<string, unknown>

  if (!Object.hasOwn(row, 'mode') || !isMatrixInvitePrivacyMode(row.mode)) {
    return { mode: 'everyone', valid: false }
  }

  return { mode: row.mode, valid: true }
}

/** Exact 1-key payload `{ mode }` required by Synapse `AtumInviteGuard`. */
export function serializeMatrixInvitePrivacy(mode: MatrixInvitePrivacyMode): { mode: MatrixInvitePrivacyMode } {
  if (!isMatrixInvitePrivacyMode(mode)) {
    throw new Error('matrix_invite_privacy_invalid')
  }

  return { mode }
}
