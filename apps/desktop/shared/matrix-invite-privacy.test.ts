import { describe, expect, it } from 'vitest'

import {
  isMatrixInvitePrivacyMode,
  MATRIX_INVITE_PRIVACY_ACCOUNT_DATA,
  MATRIX_INVITE_PRIVACY_MODES,
  parseMatrixInvitePrivacy,
  serializeMatrixInvitePrivacy
} from './matrix-invite-privacy'

describe('matrix-invite-privacy', () => {
  it('uses the exact io.atum.privacy.invites account-data key and closed 3-mode union', () => {
    expect(MATRIX_INVITE_PRIVACY_ACCOUNT_DATA).toBe('io.atum.privacy.invites')
    expect(MATRIX_INVITE_PRIVACY_MODES).toEqual(['everyone', 'contacts_only', 'friend_bots_off'])

    for (const mode of MATRIX_INVITE_PRIVACY_MODES) {
      expect(isMatrixInvitePrivacyMode(mode)).toBe(true)
    }

    for (const bad of ['none', 'all', 'EVERYONE', '', null, undefined, 1, {}]) {
      expect(isMatrixInvitePrivacyMode(bad)).toBe(false)
    }
  })

  it('treats absent account data as valid everyone default', () => {
    expect(parseMatrixInvitePrivacy(undefined)).toEqual({ mode: 'everyone', valid: true })
    expect(parseMatrixInvitePrivacy(null)).toEqual({ mode: 'everyone', valid: true })
  })

  it('parses each valid mode payload and matches Synapse guard read semantics when extra keys are present', () => {
    for (const mode of MATRIX_INVITE_PRIVACY_MODES) {
      expect(parseMatrixInvitePrivacy({ mode })).toEqual({ mode, valid: true })
      expect(parseMatrixInvitePrivacy({ mode, extra: true, version: 2 })).toEqual({ mode, valid: true })
    }
  })

  it('flags malformed payloads and unknown modes as invalid so UI can repair fail-closed server state', () => {
    for (const malformed of [
      {},
      { mode: 'unknown' },
      { mode: '' },
      { mode: 42 },
      { other: 'everyone' },
      Object.create({ mode: 'everyone' }),
      [],
      ['everyone'],
      'everyone',
      true,
      0
    ]) {
      expect(parseMatrixInvitePrivacy(malformed)).toEqual({ mode: 'everyone', valid: false })
    }
  })

  it('serializes an exact 1-key { mode } payload and rejects invalid modes', () => {
    for (const mode of MATRIX_INVITE_PRIVACY_MODES) {
      const serialized = serializeMatrixInvitePrivacy(mode)
      expect(serialized).toEqual({ mode })
      expect(Object.keys(serialized)).toEqual(['mode'])
    }

    expect(() => serializeMatrixInvitePrivacy('nobody' as never)).toThrow('matrix_invite_privacy_invalid')
  })
})
