import { generateKeyPairSync, sign } from 'node:crypto'

import type { DeviceSigner } from '../../matrix/device/device-key'

/** A software stand-in for this Mac's enrolled identity key. Tests only. */
export function fixturePeerSigner(): { signer: DeviceSigner; spki: string } {
  const pair = generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
  const spki = pair.publicKey.export({ type: 'spki', format: 'der' }).toString('base64url')

  const refuse = async () => {throw new Error('unexpected signature')}

  return {
    spki,
    signer: {
      publicKeys: async () => ({ identity: { kid: 'identity', spki }, approval: { kid: 'approval', spki } }),
      signIdentity: async bytes => ({
        kid: 'identity',
        sig: sign('sha256', Buffer.from(bytes), { key: pair.privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64url')
      }),
      signEnrollment: refuse,
      approve: refuse
    }
  }
}
