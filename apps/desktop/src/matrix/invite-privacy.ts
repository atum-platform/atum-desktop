import type { MatrixClient } from 'matrix-js-sdk'

import {
  MATRIX_INVITE_PRIVACY_ACCOUNT_DATA,
  type MatrixInvitePrivacy,
  type MatrixInvitePrivacyMode,
  parseMatrixInvitePrivacy,
  serializeMatrixInvitePrivacy
} from '../../shared/matrix-invite-privacy'

declare module 'matrix-js-sdk' {
  interface AccountDataEvents {
    'io.atum.privacy.invites': { mode?: unknown; [key: string]: unknown }
  }
}

/** Reactive projection and server-confirmed writer for global `io.atum.privacy.invites` account data. */
export function matrixInvitePrivacy(
  client: MatrixClient,
  active: () => boolean,
  changed?: () => void
) {
  let lastConfirmed: { mode: MatrixInvitePrivacyMode; valid: boolean } = { mode: 'everyone', valid: true }
  let serverConfirmed: { mode: MatrixInvitePrivacyMode; valid: boolean } | undefined
  let busy = false

  return {
    observed(type: string) {
      if (type === MATRIX_INVITE_PRIVACY_ACCOUNT_DATA) {
        serverConfirmed = undefined
      }
    },
    snapshot(ready: boolean): MatrixInvitePrivacy {
      if (serverConfirmed) {
        lastConfirmed = serverConfirmed

        return {
          mode: serverConfirmed.mode,
          writable: ready,
          ...(serverConfirmed.valid ? {} : { invalid: true })
        }
      }

      const raw = client.getAccountData(MATRIX_INVITE_PRIVACY_ACCOUNT_DATA)?.getContent()

      if (raw !== undefined) {
        lastConfirmed = parseMatrixInvitePrivacy(raw)
      } else if (ready) {
        lastConfirmed = { mode: 'everyone', valid: true }
      }

      return {
        mode: lastConfirmed.mode,
        writable: ready,
        ...(lastConfirmed.valid ? {} : { invalid: true })
      }
    },
    async set(mode: MatrixInvitePrivacyMode): Promise<MatrixInvitePrivacyMode> {
      const payload = serializeMatrixInvitePrivacy(mode)

      if (!active()) {
        throw new Error('matrix_invite_privacy_unavailable')
      }

      if (busy) {
        throw new Error('matrix_invite_privacy_pending')
      }

      busy = true

      try {
        await client.setAccountDataRaw(MATRIX_INVITE_PRIVACY_ACCOUNT_DATA as never, payload as never)

        if (!active()) {
          throw new Error('matrix_invite_privacy_stale')
        }

        const confirmedRaw = await client.getAccountDataFromServer(MATRIX_INVITE_PRIVACY_ACCOUNT_DATA as never)

        if (!active()) {
          throw new Error('matrix_invite_privacy_stale')
        }

        const confirmed = parseMatrixInvitePrivacy(confirmedRaw)

        if (!confirmed.valid || confirmed.mode !== mode) {
          throw new Error('matrix_invite_privacy_unconfirmed')
        }

        serverConfirmed = confirmed
        lastConfirmed = confirmed
        changed?.()

        return mode
      } finally {
        busy = false
      }
    }
  }
}
