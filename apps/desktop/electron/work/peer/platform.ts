import { z } from 'zod'

import { WorkLivenessStateSchema } from '../surface/plan-contract'
import type { deviceServiceCall } from '../surface/platform'

import type { PeerCheckResult, PeerRevokedReason, PeerSessionBinding } from './binding'
import { LOWERCASE_UUID_RE } from './jwks'
import type { PeerProver } from './proof'

export const uuid = z.string().regex(LOWERCASE_UUID_RE)
export const epoch = z.number().int().nonnegative()
const positive = z.number().int().positive()
// Match the wire value itself. URL normalization would hide credentials, paths or explicit ports.
export const tunnelOrigin = z.string().max(261).regex(
  /^https:\/\/(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:atumplatform|trycloudflare)\.com$/u
)

const host = z.object({
  deviceServiceId: uuid, routeEpoch: positive, environmentId: uuid, endpoint: tunnelOrigin, expiresAtMs: positive
})

const published = host.extend({ ok: z.literal(true), enrollmentEpoch: epoch })
const cleared = z.object({ ok: z.literal(true), cleared: z.boolean() })
const checked = z.object({ ok: z.literal(true), assertionId: uuid })

// The Platform implementation also emits a SHA-256 change tag. Preserve a stable
// 52-bit prefix across reads so the numeric preload contract stays lossless for that prefix.
const revision = z.union([
  z.number().int().nonnegative(),
  z.string().regex(/^[0-9a-f]{64}$/u).transform(hash => Number.parseInt(hash.slice(0, 13), 16))
])

const directory = z.object({ revision, peers: z.array(z.unknown()) })

const peer = z.object({
  deviceServiceId: uuid,
  displayName: z.string().trim().min(1).max(256).regex(/^[^\p{Cc}\p{Cf}]+$/u),
  enrollmentEpoch: epoch, livenessState: WorkLivenessStateSchema, lastSeenAt: z.string().nullable(),
  companyRestricted: z.boolean().optional(), reachable: z.boolean(), endpoint: z.string().nullable(), environmentId: uuid.nullable(),
  routeEpoch: positive.nullable(), expiresAtMs: positive.nullable()
})

const minted = z.object({
  assertion: z.string().max(8192).regex(/^[\w-]+\.[\w-]+\.[\w-]+$/u), expiresAt: positive, endpoint: tunnelOrigin,
  environmentId: uuid, targetDeviceServiceId: uuid, targetEnrollmentEpoch: epoch, targetRouteEpoch: positive
})

export type Peer = z.infer<typeof peer>
export type PeerCall = ReturnType<typeof deviceServiceCall>

export async function setPeerHost(
  call: PeerCall, prove: PeerProver, input: z.infer<typeof host>, enrollmentEpoch: number, now: number
) {
  const body = host.parse(input)

  if (body.expiresAtMs <= now || body.expiresAtMs > now + 3_600_000) {throw new Error('invalid_peer_expiry')}

  const result = published.parse(await call(
    'work_desktop_peer_host_set', await prove('work_desktop_peer_host_set', body)
  ))

  if (result.enrollmentEpoch !== enrollmentEpoch || result.deviceServiceId !== body.deviceServiceId ||
      result.routeEpoch !== body.routeEpoch || result.environmentId !== body.environmentId ||
      result.endpoint !== body.endpoint || result.expiresAtMs !== body.expiresAtMs) {
    throw new Error('invalid_peer_publication')
  }
}

export async function clearPeerHost(call: PeerCall, prove: PeerProver, deviceServiceId: string) {
  return cleared.parse(await call(
    'work_desktop_peer_host_clear',
    await prove('work_desktop_peer_host_clear', { deviceServiceId: uuid.parse(deviceServiceId) })
  ))
}

export async function readPeers(call: PeerCall, deviceServiceId: string) {
  const result = directory.parse(await call('work_desktop_peers_read', { contract: '1.1', deviceServiceId: uuid.parse(deviceServiceId) }))
  const seen = new Set([deviceServiceId])
  const peers: Peer[] = []
  // A row this version cannot read is not a Mac that was removed.
  let complete = true

  for (const row of result.peers) {
    const parsed = peer.safeParse(row)

    if (!parsed.success || seen.has(parsed.data.deviceServiceId)) {complete = false}

    if (!parsed.success || seen.has(parsed.data.deviceServiceId)) {continue}
    seen.add(parsed.data.deviceServiceId)
    peers.push(parsed.data)
  }

  return { revision: result.revision, peers, complete }
}

export async function mintPeerAssertion(call: PeerCall, prove: PeerProver, deviceServiceId: string, target: Peer) {
  const result = minted.parse(await call(
    'work_desktop_peer_assertion_mint',
    await prove('work_desktop_peer_assertion_mint', {
      deviceServiceId: uuid.parse(deviceServiceId), targetDeviceServiceId: uuid.parse(target.deviceServiceId)
    })
  ))

  if (result.targetDeviceServiceId !== target.deviceServiceId || result.targetEnrollmentEpoch !== target.enrollmentEpoch ||
      result.targetRouteEpoch !== target.routeEpoch || result.environmentId !== target.environmentId ||
      result.endpoint !== target.endpoint) {
    throw new Error('peer_route_changed')
  }

  return result
}

/** Refusals that end the peer's access for good. The rest are about this Mac's own request, its host or the platform. */
const PEER_ENDED: Readonly<Record<string, PeerRevokedReason>> = {
  binding_revoked: 'session_revoked',
  caller_denied: 'session_revoked',
  capability_off: 'session_revoked',
  company_host_restricted: 'company_restricted'
}

/**
 * The target Mac's own online check of one binding, for one action. Never cached, retried or taken from the caller.
 * Anything but the platform's clear yes refuses the action, and only its clear no is reported as `revoked`.
 */
export async function checkPeerBinding(
  call: PeerCall, prove: PeerProver, binding: PeerSessionBinding
): Promise<PeerCheckResult> {
  try {
    const reply = checked.parse(await call('work_desktop_peer_check', await prove('work_desktop_peer_check', {
      deviceServiceId: binding.targetDeviceId,
      binding: {
        assertionId: binding.assertionId,
        callerKind: binding.callerKind,
        callerId: binding.callerDeviceId,
        callerEpoch: binding.callerEnrollmentEpoch,
        targetEnrollmentEpoch: binding.targetEnrollmentEpoch,
        routeEpoch: binding.targetRouteEpoch,
        environmentId: binding.targetEnvironmentId
      }
    })))

    return reply.assertionId === binding.assertionId ? 'active' : 'unavailable'
  } catch (error) {
    const code = error instanceof Error && 'code' in error ? error.code : undefined

    return typeof code === 'string' && Object.hasOwn(PEER_ENDED, code) ? { revoked: PEER_ENDED[code] } : 'unavailable'
  }
}
