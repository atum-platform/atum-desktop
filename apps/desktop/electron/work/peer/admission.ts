import { verify } from 'node:crypto'

import { z } from 'zod'

import { WorkPhoneJwksCache } from '../phone/admission'
import { decodeStrictBase64Url } from '../phone/protocol'

import { epoch, uuid } from './platform'

const header = z.strictObject({
  alg: z.literal('EdDSA'), typ: z.literal('atum-work-desktop-peer+jwt'), kid: z.string().min(1).max(256)
})

const positive = z.number().int().positive()
const device = z.object({ id: uuid, epoch })

// Far above one owner's Macs within a 95-second window. A full cache refuses instead of forgetting a jti.
const MAX_REPLAY_ENTRIES = 1024

const claims = z.object({
  iss: z.string(), aud: z.string(), sub: uuid, iat: positive, exp: positive, jti: z.string().min(1).max(256),
  caller: device, target: device.extend({ route: positive }), env: uuid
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
  private readonly keys: WorkPhoneJwksCache
  private readonly used = new Map<string, number>()

  constructor(
    private readonly origin: string,
    private readonly binding: () => PeerBinding | undefined,
    request: typeof fetch = fetch,
    private readonly now: () => number = Date.now
  ) {
    this.keys = new WorkPhoneJwksCache({
      jwksUrl: origin + '/api/work/desktop-peer/jwks', fetch: request, now, strict: true
    })
  }

  async verify(assertion: string, environmentId: string): Promise<string | undefined> {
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

      // Prune on admission. Cover the entire acceptance window even for early arrivals.
      for (const [id, until] of this.used) {
        if (until < now) {this.used.delete(id)}
      }

      if (this.used.has(c.jti) || this.used.size >= MAX_REPLAY_ENTRIES) {return}
      this.used.set(c.jti, Math.max(now + 90_000, (c.exp + 5) * 1000))

      return c.caller.id
    } catch {
      return undefined
    }
  }
}
