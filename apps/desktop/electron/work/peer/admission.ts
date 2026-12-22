import { verify } from 'node:crypto'

import { z } from 'zod'

import { type PeerSessionBinding, PeerSessionBindingSchema } from './binding'
import { decodeStrictBase64Url, PeerJwksCache } from './jwks'
import { epoch, uuid } from './platform'
import { PeerReplayLedger } from './replay'

const header = z.strictObject({
  alg: z.literal('EdDSA'), typ: z.literal('atum-work-desktop-peer+jwt'), kid: z.string().min(1).max(256)
})

const positive = z.number().int().positive()
const device = z.object({ id: uuid, epoch })

const claims = z.object({
  iss: z.string(), aud: z.string(), sub: uuid, iat: positive, exp: positive, jti: uuid,
  // `/1` assertions carry no kind. Their signed epoch says the same: only a phone is minted at epoch 0.
  caller: device.extend({ kind: z.enum(['desktop', 'mobile']).optional() }), target: device.extend({ route: positive }), env: uuid
})

export interface PeerBinding {
  owner: string
  deviceServiceId: string
  enrollmentEpoch: number
  routeEpoch: number
  environmentId: string
}

function decode(segment: string): unknown {
  const bytes = decodeStrictBase64Url(segment)

  if (!bytes) {throw new Error('invalid_peer_jwt')}

  return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
}

/** Only the currently published personal child has a binding. Recheck after key lookup. */
export class PeerAdmission {
  private readonly keys: PeerJwksCache

  constructor(
    private readonly origin: string,
    private readonly binding: () => PeerBinding | undefined,
    request: typeof fetch = fetch,
    private readonly now: () => number = Date.now,
    private readonly replays = new PeerReplayLedger()
  ) {
    this.keys = new PeerJwksCache({
      jwksUrl: origin + '/api/work/desktop-peer/jwks', fetch: request, now, strict: true
    })
  }

  /** The full identity the platform signed, or nothing. A caller's ID on its own is never an admission. */
  async verify(assertion: string, environmentId: string): Promise<PeerSessionBinding | undefined> {
    try {
      const before = this.binding()

      if (!before || before.environmentId !== environmentId || assertion.length > 8192 ||
          !this.origin.startsWith('https://') || new URL(this.origin).origin !== this.origin) {return}

      const parts = assertion.split('.')

      if (parts.length !== 3) {return}
      const { kid } = header.parse(decode(parts[0]))
      const signature = decodeStrictBase64Url(parts[2])

      if (signature?.length !== 64) {return}
      const key = await this.keys.getKey(kid)

      if (!key || !verify(null, Buffer.from(parts[0] + '.' + parts[1]), key, signature)) {return}
      const c = claims.parse(decode(parts[1]))
      const local = this.binding()
      const now = this.now()

      if (!local || local !== before || c.iss !== this.origin || c.sub !== local.owner ||
          c.aud !== 'atum-work-desktop-peer:' + local.deviceServiceId || c.target.id !== local.deviceServiceId ||
          c.target.epoch !== local.enrollmentEpoch || c.target.route !== local.routeEpoch ||
          c.env !== local.environmentId || c.caller.id === local.deviceServiceId || c.exp <= c.iat ||
          c.exp - c.iat > 95 || now < (c.iat - 10) * 1000 || now > (c.exp + 5) * 1000) {return}

      const verified = PeerSessionBindingSchema.parse({
        owner: c.sub,
        callerKind: c.caller.kind ?? (c.caller.epoch === 0 ? 'mobile' : 'desktop'),
        callerDeviceId: c.caller.id,
        callerEnrollmentEpoch: c.caller.epoch,
        targetDeviceId: c.target.id,
        targetEnrollmentEpoch: c.target.epoch,
        targetRouteEpoch: c.target.route,
        targetEnvironmentId: c.env,
        assertionId: c.jti,
        expiresAt: c.exp * 1000
      })

      // Spent last, once nothing else can refuse it. Cover the entire acceptance window even for early arrivals.
      return this.replays.claim(c.jti, Math.max(now + 90_000, (c.exp + 5) * 1000), now) ? verified : undefined
    } catch {
      return undefined
    }
  }
}
