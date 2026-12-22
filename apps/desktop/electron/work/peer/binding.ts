import { z } from 'zod'

import { LOWERCASE_UUID_RE } from './jwks'

const uuid = z.string().regex(LOWERCASE_UUID_RE)
const positive = z.number().int().positive()

/**
 * What a verified assertion proved, handed to the target Work server over authenticated loopback. Work keeps it with
 * the bootstrap grant and every session, ticket and child grant that descends from it, and sends it back unchanged
 * for each online check. Nothing here comes from a label, an address or the caller's own words.
 */
export const PeerSessionBindingSchema = z.strictObject({
  owner: uuid,
  callerKind: z.enum(['desktop', 'mobile']),
  callerDeviceId: uuid,
  callerEnrollmentEpoch: z.number().int().nonnegative(),
  targetDeviceId: uuid,
  targetEnrollmentEpoch: positive,
  targetRouteEpoch: positive,
  targetEnvironmentId: uuid,
  assertionId: uuid,
  /** Epoch milliseconds: when the one-use assertion expires. It never says how long a session may live. */
  expiresAt: positive
}).refine(binding => (binding.callerKind === 'mobile') === (binding.callerEnrollmentEpoch === 0))
  .refine(binding => binding.callerDeviceId !== binding.targetDeviceId)

export type PeerSessionBinding = z.infer<typeof PeerSessionBindingSchema>

/** Why peer access ended, in the words Work keeps with the binding it ends. */
export const PEER_REVOKED_REASONS = [
  'device_removed', 'epoch_changed', 'route_changed', 'signed_out', 'host_withdrawn', 'company_restricted',
  'session_revoked'
] as const

export type PeerRevokedReason = (typeof PEER_REVOKED_REASONS)[number]

/** `revoked` is a confirmed end for good; `unavailable` is the lack of an answer. Both refuse the action. */
export type PeerCheckResult = 'active' | 'unavailable' | { revoked: PeerRevokedReason }

/**
 * Work's question about one binding, for one action. Work stores the caller as `callerId`. The reference it may keep
 * for a phone session is not ours to judge: the platform finds that session by the assertion.
 */
export const PeerCheckRequestSchema = z.strictObject({
  version: z.literal(1),
  action: z.string().min(1).max(32),
  binding: z.preprocess(value => {
    if (!value || typeof value !== 'object' || !('callerId' in value) || 'callerDeviceId' in value) {return value}
    const { callerId, mobileSessionRef, ...binding } = value as Record<string, unknown>

    // The signed jti is the opaque reference to the phone session kept by SQL.
    if (mobileSessionRef !== (binding.callerKind === 'mobile' ? binding.assertionId : undefined)) {return null}

    return { ...binding, callerDeviceId: callerId }
  }, PeerSessionBindingSchema)
})
