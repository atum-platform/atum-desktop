import { randomUUID } from 'node:crypto'

import { describe, expect, it, vi } from 'vitest'

import { sha256NodeHex, verifyCompanyWorkDeviceSignature } from '../company/crypto'

import type { PeerSessionBinding } from './binding'
import { checkPeerBinding, clearPeerHost, mintPeerAssertion, type Peer, type PeerCall, setPeerHost } from './platform'
import { createPeerProver } from './proof'
import { fixturePeerSigner } from './signer.fixture'

const now = 1_800_000_000_000
const identity = { owner: randomUUID(), deviceServiceId: randomUUID(), enrollmentEpoch: 9 }

/** Sorted-key compact JSON, written out again so the wire is checked against the rule and not against itself. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) {return `[${value.map(canonical).join(',')}]`}

  if (value && typeof value === 'object') {
    return `{${Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([key, entry]) => `${JSON.stringify(key)}:${canonical(entry)}`).join(',')}}`
  }

  return JSON.stringify(value)
}

interface SignedBody {
  contract: string
  proof: { payload: Record<string, unknown>; signature: string }
  [key: string]: unknown
}

const binding: PeerSessionBinding = {
  owner: identity.owner, callerKind: 'desktop', callerDeviceId: randomUUID(), callerEnrollmentEpoch: 4,
  targetDeviceId: identity.deviceServiceId, targetEnrollmentEpoch: 9, targetRouteEpoch: 3,
  targetEnvironmentId: randomUUID(), assertionId: randomUUID(), expiresAt: now + 90_000
}

const target: Peer = {
  deviceServiceId: randomUUID(), displayName: 'My Mac', enrollmentEpoch: 2, livenessState: 'online', lastSeenAt: null,
  reachable: true, endpoint: 'https://mac.trycloudflare.com', environmentId: randomUUID(), routeEpoch: 4,
  expiresAtMs: now + 300_000
}

describe('peer possession proof', () => {
  it('binds every peer operation and its whole body to this enrollment, freshly each time', async () => {
    const { signer, spki } = fixturePeerSigner()
    const prove = createPeerProver(identity, signer, () => now)
    const calls: [string, SignedBody][] = []

    const call: PeerCall = async (operation, body) => {
      calls.push([operation, body as SignedBody])
      throw new Error('stop')
    }

    const host = {
      deviceServiceId: identity.deviceServiceId, routeEpoch: 3, environmentId: randomUUID(),
      endpoint: 'https://mac.atumplatform.com', expiresAtMs: now + 60_000
    }

    await setPeerHost(call, prove, host, 9, now).catch(() => undefined)
    await clearPeerHost(call, prove, identity.deviceServiceId).catch(() => undefined)
    await clearPeerHost(call, prove, identity.deviceServiceId).catch(() => undefined)
    await mintPeerAssertion(call, prove, identity.deviceServiceId, target).catch(() => undefined)
    await checkPeerBinding(call, prove, binding)

    expect(calls.map(([operation]) => operation)).toEqual([
      'work_desktop_peer_host_set', 'work_desktop_peer_host_clear', 'work_desktop_peer_host_clear',
      'work_desktop_peer_assertion_mint', 'work_desktop_peer_check'
    ])

    for (const [operation, { proof, ...body }] of calls) {
      expect(body.contract).toBe('1.1')
      expect(proof.payload).toEqual({
        operation, ...identity, bodyDigest: sha256NodeHex(canonical({ operation, ...body })),
        nonce: expect.stringMatching(/^[\w-]{32}$/u), expiresAt: now / 1000 + 60
      })

      const bytes = new TextEncoder().encode(
        'atum.work-desktop-peer.v1.1\u0000PossessionProof\u0000' + canonical(proof.payload)
      )

      expect(verifyCompanyWorkDeviceSignature(spki, bytes, proof.signature)).toBe(true)
    }

    expect(new Set(calls.map(([, body]) => body.proof.payload.nonce)).size).toBe(calls.length)
    expect(calls[3][1].targetDeviceServiceId).toBe(target.deviceServiceId)
    expect(calls[4][1].binding).toEqual({
      assertionId: binding.assertionId, callerKind: 'desktop', callerId: binding.callerDeviceId, callerEpoch: 4,
      targetEnrollmentEpoch: 9, routeEpoch: 3, environmentId: binding.targetEnvironmentId
    })
  })

  it('never sends an unsigned request when this Mac cannot prove itself', async () => {
    const { signer } = fixturePeerSigner()
    const call = vi.fn<PeerCall>()

    const provers = [
      createPeerProver(identity, null),
      createPeerProver({ ...identity, enrollmentEpoch: 0 }, signer),
      createPeerProver(identity, { ...signer, signIdentity: async () => {throw new Error('denied')} }),
      // Keys that do not match the enrolled one, and a Mac that has none. Asking must not create a pair.
      createPeerProver(identity, { ...signer, publicKeys: fixturePeerSigner().signer.publicKeys }),
      createPeerProver(identity, { ...signer, existingKeys: async () => null, publicKeys: () => {throw new Error('created')} })
    ]

    for (const prove of provers) {
      await expect(clearPeerHost(call, prove, identity.deviceServiceId)).rejects.toThrow()
      expect(await checkPeerBinding(call, prove, binding)).toBe('unavailable')
    }

    expect(call).not.toHaveBeenCalled()
  })

  it.each([
    [{ status: 403, code: 'binding_revoked' }, { revoked: 'session_revoked' }],
    [{ status: 403, code: 'caller_denied' }, { revoked: 'session_revoked' }],
    [{ status: 403, code: 'company_host_restricted' }, { revoked: 'company_restricted' }],
    [{ status: 403, code: 'capability_off' }, { revoked: 'session_revoked' }],
    // About this Mac's request or the platform, never evidence against the peer.
    [{ status: 403, code: 'bad_proof' }, 'unavailable'],
    [{ status: 409, code: 'target_unavailable' }, 'unavailable'], [{ status: 403, code: 'toString' }, 'unavailable'],
    [{ status: 409, code: 'proof_replayed' }, 'unavailable'],
    [{ status: 400 }, 'unavailable'], [{ status: 403 }, 'unavailable'], [{ status: 503 }, 'unavailable'], [{}, 'unavailable']
  ])('refuses the action on %j as %j', async (error, result) => {
    const prove = createPeerProver(identity, fixturePeerSigner().signer, () => now)

    expect(await checkPeerBinding(async () => {throw Object.assign(new Error('refused'), error)}, prove, binding)).toEqual(result)
  })

  it('accepts only an answer about the same assertion', async () => {
    const prove = createPeerProver(identity, fixturePeerSigner().signer, () => now)
    const answer = (value: unknown) => checkPeerBinding(async () => value, prove, binding)

    expect(await answer({ ok: true, assertionId: binding.assertionId, checkedAtMs: now })).toBe('active')
    expect(await answer({ ok: true, assertionId: randomUUID(), checkedAtMs: now })).toBe('unavailable')
    expect(await answer({ ok: false })).toBe('unavailable')
    expect(await answer(undefined)).toBe('unavailable')
  })
})
