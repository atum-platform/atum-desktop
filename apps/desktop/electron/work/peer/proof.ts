import { z } from 'zod'

import { companyWorkCanonicalJson } from '../../../shared/company-work/protocol'
import type { DeviceSigner } from '../../matrix/device/device-key'
import { randomCompanyWorkNonce, sha256NodeHex, verifyCompanyWorkDeviceSignature } from '../company/crypto'

import { LOWERCASE_UUID_RE } from './jwks'

/** `atum.work-desktop-peer/1.1` (platform `packages/protocol/src/work-desktop-peer-1.1.ts`). */
export const PEER_CONTRACT_VERSION = '1.1'
/** Distinct from every other signed domain, so an enrollment, phone or company signature never verifies as this. */
export const PEER_PROOF_DOMAIN = 'atum.work-desktop-peer.v1.1\u0000PossessionProof\u0000'
/** The platform accepts at most 120 s; the rest is left for clock skew. */
export const PEER_PROOF_TTL_SECONDS = 60

export type PeerProofOperation =
  | 'work_desktop_peer_host_set'
  | 'work_desktop_peer_host_clear'
  | 'work_desktop_peer_assertion_mint'
  | 'work_desktop_peer_check'

export interface PeerProofIdentity {
  owner: string
  deviceServiceId: string
  enrollmentEpoch: number
}

const payloadSchema = z.strictObject({
  operation: z.enum([
    'work_desktop_peer_host_set', 'work_desktop_peer_host_clear', 'work_desktop_peer_assertion_mint',
    'work_desktop_peer_check'
  ]),
  owner: z.string().regex(LOWERCASE_UUID_RE),
  deviceServiceId: z.string().regex(LOWERCASE_UUID_RE),
  enrollmentEpoch: z.number().int().positive(),
  bodyDigest: z.string().regex(/^[0-9a-f]{64}$/u),
  nonce: z.string().regex(/^[\w-]{22,128}$/u),
  expiresAt: z.number().int().positive()
})

/** Returns the request body with its fresh proof. One proof belongs to one request and is never reused. */
export type PeerProver = (
  operation: PeerProofOperation,
  body: Record<string, unknown>
) => Promise<Record<string, unknown>>

export function peerProofBytes(payload: z.infer<typeof payloadSchema>): Uint8Array {
  return new TextEncoder().encode(PEER_PROOF_DOMAIN + companyWorkCanonicalJson(payloadSchema.parse(payload)))
}

/** SHA-256 of the complete request body without `proof`, so the proof covers the target and every other field. */
export function peerBodyDigest(operation: PeerProofOperation, body: Record<string, unknown>): string {
  return sha256NodeHex(companyWorkCanonicalJson({ ...body, operation }))
}

/**
 * Signs peer operations with this Mac's enrolled identity key. The account bearer alone never moves a peer route:
 * a Mac without its key fails here, and nothing falls back to an unsigned request.
 */
export function createPeerProver(
  identity: PeerProofIdentity,
  signer: DeviceSigner | null,
  now: () => number = Date.now
): PeerProver {
  return async (operation, input) => {
    if (!signer) {throw new Error('peer_proof_unavailable')}

    const body = { ...input, contract: PEER_CONTRACT_VERSION }

    const payload = payloadSchema.parse({
      operation,
      owner: identity.owner,
      deviceServiceId: identity.deviceServiceId,
      enrollmentEpoch: identity.enrollmentEpoch,
      bodyDigest: peerBodyDigest(operation, body),
      nonce: randomCompanyWorkNonce(),
      expiresAt: Math.floor(now() / 1000) + PEER_PROOF_TTL_SECONDS
    })

    const bytes = peerProofBytes(payload)

    // The keys this Mac enrolled with. Reading them here must never make new ones.
    const [keys, signed] = await Promise.all([
      signer.existingKeys ? signer.existingKeys() : signer.publicKeys(), signer.signIdentity(bytes)
    ])

    if (!keys || !verifyCompanyWorkDeviceSignature(keys.identity.spki, bytes, signed.sig)) {
      throw new Error('bad_peer_proof')
    }

    return { ...body, proof: { payload, signature: signed.sig } }
  }
}
