import { createHash, createPublicKey, type KeyObject, randomBytes, verify } from 'node:crypto'

import {
  COMPANY_WORK_ASSERTION_TYP,
  COMPANY_WORK_JWT_COMPACT_RE,
  COMPANY_WORK_P256_SIG_RE,
  COMPANY_WORK_PEM_PUBLIC_KEY_RE,
  companyWorkCanonicalJson,
  type CompanyWorkCleanupClaimPayload,
  CompanyWorkCleanupClaimPayloadSchema,
  type CompanyWorkCleanupReceiptPayload,
  CompanyWorkCleanupReceiptPayloadSchema,
  companyWorkDecodeBase64Url,
  type CompanyWorkDesignateRequestPayload,
  CompanyWorkDesignateRequestPayloadSchema,
  type CompanyWorkEcP256Jwk,
  companyWorkHostProofBytes,
  type CompanyWorkHostProofEnvelope,
  type CompanyWorkHostProofOp,
  type CompanyWorkHostProofPayload,
  CompanyWorkHostProofPayloadSchema,
  type CompanyWorkJwtHeader,
  CompanyWorkJwtHeaderSchema,
  companyWorkP256JwkToSpkiDer,
  companyWorkSignedBytes
} from '../../../shared/company-work/protocol'
import type { DeviceSigner } from '../../matrix/device/device-key'

const utf8Decoder = new TextDecoder('utf-8', { fatal: true })

export function sha256NodeBytes(input: Uint8Array | string): Buffer {
  return createHash('sha256').update(input).digest()
}

export function sha256NodeHex(input: Uint8Array | string): string {
  return sha256NodeBytes(input).toString('hex')
}

export function randomCompanyWorkNonce(): string {
  return randomBytes(24).toString('base64url')
}

/**
 * Normalize an Ed25519 SPKI public key PEM to strict canonical form.
 * Throws if the PEM is not a valid Ed25519 SPKI public key.
 */
export function normalizeCompanyWorkEnvironmentKeyPem(pem: string): string {
  if (typeof pem !== 'string') {
    throw new TypeError('invalid_environment_key_pem')
  }

  const cleaned = pem.replace(/\r\n/gu, '\n').trim()

  if (cleaned.length === 0) {
    throw new TypeError('invalid_environment_key_pem')
  }

  const key = createPublicKey(cleaned)

  if (key.asymmetricKeyType !== 'ed25519') {
    throw new TypeError('environment_key_not_ed25519')
  }

  const normalized = key.export({ type: 'spki', format: 'pem' }).toString().replace(/\r\n/gu, '\n').trim()

  if (!COMPANY_WORK_PEM_PUBLIC_KEY_RE.test(normalized) || normalized.length < 64 || normalized.length > 4096) {
    throw new TypeError('invalid_environment_key_pem')
  }

  return normalized
}

/** SHA-256 hex of the Ed25519 SPKI DER bytes (used as `environmentKeySha256` in DesignateRequest). */
export function companyWorkEnvironmentKeySha256Hex(pem: string): string {
  const normalized = normalizeCompanyWorkEnvironmentKeyPem(pem)
  const der = createPublicKey(normalized).export({ type: 'spki', format: 'der' })

  return sha256NodeHex(der)
}

/** Verify an ES256 (P-256, SHA-256) IEEE P1363 signature (64 bytes raw / 86 base64url chars). Never throws. */
export function verifyCompanyWorkDeviceSignature(
  spkiB64u: string,
  signedBytes: Uint8Array,
  signatureB64u: string
): boolean {
  if (typeof signatureB64u !== 'string' || !COMPANY_WORK_P256_SIG_RE.test(signatureB64u)) {
    return false
  }

  const der = companyWorkDecodeBase64Url(spkiB64u)
  const sig = companyWorkDecodeBase64Url(signatureB64u)

  if (!der || !sig || sig.length !== 64) {
    return false
  }

  try {
    const key = createPublicKey({ key: Buffer.from(der), format: 'der', type: 'spki' })

    if (key.asymmetricKeyType !== 'ec' || key.asymmetricKeyDetails?.namedCurve !== 'prime256v1') {
      return false
    }

    return verify('sha256', signedBytes, { key, dsaEncoding: 'ieee-p1363' }, Buffer.from(sig))
  } catch {
    return false
  }
}

/** Verify an ES256 signature against a P-256 JWK (e.g. ticket `cnf.jwk`). Never throws. */
export function verifyCompanyWorkJwkSignature(
  jwk: CompanyWorkEcP256Jwk,
  signedBytes: Uint8Array,
  signatureB64u: string
): boolean {
  const der = companyWorkP256JwkToSpkiDer(jwk)

  if (!der) {
    return false
  }

  return verifyCompanyWorkDeviceSignature(Buffer.from(der).toString('base64url'), signedBytes, signatureB64u)
}

/**
 * Verify a HostStatement `environmentSig`: Ed25519 signature over the raw 32-byte
 * `SHA-256(signedBytes)` digest using the environment's normalized SPKI public key PEM. Never throws.
 */
export function verifyCompanyWorkEnvironmentSignature(
  environmentKeyPem: string,
  signedBytes: Uint8Array,
  environmentSigB64u: string
): boolean {
  const sig = companyWorkDecodeBase64Url(environmentSigB64u)

  if (!sig || sig.length !== 64) {
    return false
  }

  try {
    const normalized = normalizeCompanyWorkEnvironmentKeyPem(environmentKeyPem)
    const key = createPublicKey(normalized)
    const digest = sha256NodeBytes(signedBytes)

    return verify(null, digest, key, Buffer.from(sig))
  } catch {
    return false
  }
}

export interface ParsedCompanyWorkJwt {
  header: CompanyWorkJwtHeader
  payload: unknown
  signingInput: Uint8Array
  signature: Uint8Array
}

/**
 * Strictly parse compact JWS structure and verify header (`alg: EdDSA`, `typ: atum-company-work+jwt`, `kid`).
 * Returns null on any structural or cross-surface (`typ`) violation.
 */
export function parseCompanyWorkJwt(token: string): ParsedCompanyWorkJwt | null {
  if (typeof token !== 'string' || !COMPANY_WORK_JWT_COMPACT_RE.test(token)) {
    return null
  }

  const parts = token.split('.')

  if (parts.length !== 3) {
    return null
  }

  const [headerPart, payloadPart, sigPart] = parts as [string, string, string]
  const headerBytes = companyWorkDecodeBase64Url(headerPart)
  const payloadBytes = companyWorkDecodeBase64Url(payloadPart)
  const signature = companyWorkDecodeBase64Url(sigPart)

  if (!headerBytes || !payloadBytes || !signature || signature.length !== 64) {
    return null
  }

  try {
    const rawHeader = JSON.parse(utf8Decoder.decode(headerBytes)) as unknown
    const headerParsed = CompanyWorkJwtHeaderSchema.safeParse(rawHeader)

    if (!headerParsed.success || headerParsed.data.typ !== COMPANY_WORK_ASSERTION_TYP) {
      return null
    }

    const payload = JSON.parse(utf8Decoder.decode(payloadBytes)) as unknown

    return {
      header: headerParsed.data,
      payload,
      signingInput: Buffer.from(`${headerPart}.${payloadPart}`, 'ascii'),
      signature
    }
  } catch {
    return null
  }
}

/** Verify an EdDSA Ed25519 JWT signature using a resolved KeyObject. Never throws. */
export function verifyCompanyWorkJwtSignature(parsed: ParsedCompanyWorkJwt, key: KeyObject): boolean {
  try {
    if (key.asymmetricKeyType !== 'ed25519') {
      return false
    }

    return verify(null, parsed.signingInput, key, Buffer.from(parsed.signature))
  } catch {
    return false
  }
}

export interface BuildHostProofInput {
  op: CompanyWorkHostProofOp
  deviceServiceId: string
  enrollmentEpoch: number
  designation: { id: string; epoch: number }
  linkEpoch: number
  /** Complete request body WITHOUT the `hostProof` field. */
  bodyWithoutHostProof: Record<string, unknown>
  signer: DeviceSigner
  nonce?: string
  iat?: number
}

/**
 * Construct, sign via `DeviceSigner.signIdentity`, and locally verify a §6.4 `HostOp` proof.
 */
export async function buildAndSignHostProof(
  input: BuildHostProofInput
): Promise<CompanyWorkHostProofEnvelope> {
  const bodySha256 = sha256NodeHex(companyWorkCanonicalJson(input.bodyWithoutHostProof))
  const proof: CompanyWorkHostProofPayload = CompanyWorkHostProofPayloadSchema.parse({
    op: input.op,
    deviceServiceId: input.deviceServiceId,
    enrollmentEpoch: input.enrollmentEpoch,
    designation: {
      id: input.designation.id,
      epoch: input.designation.epoch
    },
    linkEpoch: input.linkEpoch,
    bodySha256,
    nonce: input.nonce ?? randomCompanyWorkNonce(),
    iat: input.iat ?? Math.floor(Date.now() / 1000)
  })

  const { bytes } = companyWorkHostProofBytes(proof)
  const [keys, signed] = await Promise.all([
    input.signer.publicKeys(),
    input.signer.signIdentity(bytes)
  ])

  if (!verifyCompanyWorkDeviceSignature(keys.identity.spki, bytes, signed.sig)) {
    throw new Error('bad_host_proof')
  }

  return {
    proof,
    signature: signed.sig
  }
}

/** Sign and locally verify a §4.2 `DesignateRequest` via `DeviceSigner.signIdentity`. */
export async function signCompanyWorkDesignateRequest(
  payload: CompanyWorkDesignateRequestPayload,
  signer: DeviceSigner
): Promise<{ request: CompanyWorkDesignateRequestPayload; signature: string }> {
  const parsed = CompanyWorkDesignateRequestPayloadSchema.parse(payload)
  const bytes = companyWorkSignedBytes('DesignateRequest', parsed)
  const [keys, signed] = await Promise.all([
    signer.publicKeys(),
    signer.signIdentity(bytes)
  ])

  if (!verifyCompanyWorkDeviceSignature(keys.identity.spki, bytes, signed.sig)) {
    throw new Error('bad_signature')
  }

  return { request: parsed, signature: signed.sig }
}

/** Sign and locally verify a §9.5 `CleanupClaim` via the claimant's `DeviceSigner.signIdentity`. */
export async function signCompanyWorkCleanupClaim(
  payload: CompanyWorkCleanupClaimPayload,
  signer: DeviceSigner
): Promise<{ claim: CompanyWorkCleanupClaimPayload; signature: string }> {
  const parsed = CompanyWorkCleanupClaimPayloadSchema.parse(payload)
  const bytes = companyWorkSignedBytes('CleanupClaim', parsed)
  const [keys, signed] = await Promise.all([
    signer.publicKeys(),
    signer.signIdentity(bytes)
  ])

  if (!verifyCompanyWorkDeviceSignature(keys.identity.spki, bytes, signed.sig)) {
    throw new Error('bad_signature')
  }

  return { claim: parsed, signature: signed.sig }
}

/** Sign and locally verify a §9.5 `CleanupReceipt` via the claimant's `DeviceSigner.signIdentity`. */
export async function signCompanyWorkCleanupReceipt(
  payload: CompanyWorkCleanupReceiptPayload,
  signer: DeviceSigner
): Promise<{ receipt: CompanyWorkCleanupReceiptPayload; signature: string }> {
  const parsed = CompanyWorkCleanupReceiptPayloadSchema.parse(payload)
  const bytes = companyWorkSignedBytes('CleanupReceipt', parsed)
  const [keys, signed] = await Promise.all([
    signer.publicKeys(),
    signer.signIdentity(bytes)
  ])

  if (!verifyCompanyWorkDeviceSignature(keys.identity.spki, bytes, signed.sig)) {
    throw new Error('bad_signature')
  }

  return { receipt: parsed, signature: signed.sig }
}
