import { type MatrixClient, Method } from 'matrix-js-sdk'

import type { MatrixIdentity } from '../../shared/matrix'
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

/** Upper bound for PUT + direct server GET confirmation so a stalled write never wedges `busy`. */
export const MATRIX_INVITE_PRIVACY_WRITE_TIMEOUT_MS = 15_000

function withAbortableDeadline<T>(
  run: (signal: AbortSignal, remainingMs: number) => Promise<T>,
  deadlineMs: number,
  code: string
): Promise<T> {
  const remaining = deadlineMs - Date.now()

  if (remaining <= 0) {
    return Promise.reject(new Error(code))
  }

  const controller = new AbortController()

  return new Promise<T>((resolve, reject) => {
    let settled = false

    const timer = setTimeout(() => {
      if (!settled) {
        settled = true
        controller.abort(new Error(code))
        reject(new Error(code))
      }
    }, remaining)

    run(controller.signal, remaining).then(
      value => {
        if (!settled) {
          settled = true
          clearTimeout(timer)
          resolve(value)
        }
      },
      error => {
        if (!settled) {
          settled = true
          clearTimeout(timer)
          reject(controller.signal.aborted ? new Error(code) : error)
        }
      }
    )
  })
}

/** Reactive projection and server-confirmed writer for global `io.atum.privacy.invites` account data. */
export function matrixInvitePrivacy(
  client: MatrixClient,
  identity: MatrixIdentity,
  active: () => boolean,
  changed?: () => void,
  timeoutMs = MATRIX_INVITE_PRIVACY_WRITE_TIMEOUT_MS
) {
  let lastConfirmed: { mode: MatrixInvitePrivacyMode; valid: boolean } = { mode: 'everyone', valid: true }
  let serverConfirmed: { mode: MatrixInvitePrivacyMode; valid: boolean } | undefined
  let observedSeq = 0
  let busy = false

  return {
    observed(type: string) {
      if (type === MATRIX_INVITE_PRIVACY_ACCOUNT_DATA) {
        observedSeq++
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
    async set(input: { identity: MatrixIdentity; mode: MatrixInvitePrivacyMode }): Promise<MatrixInvitePrivacyMode> {
      const payload = serializeMatrixInvitePrivacy(input.mode)

      if (
        input.identity.userId !== identity.userId ||
        input.identity.deviceId !== identity.deviceId ||
        client.getUserId() !== identity.userId
      ) {
        throw new Error('matrix_invite_privacy_stale')
      }

      if (!active()) {
        throw new Error('matrix_invite_privacy_unavailable')
      }

      if (busy) {
        throw new Error('matrix_invite_privacy_pending')
      }

      busy = true
      const previousMode = lastConfirmed.valid ? lastConfirmed.mode : undefined
      const deadline = Date.now() + timeoutMs
      const path = `/user/${encodeURIComponent(client.getSafeUserId())}/account_data/${MATRIX_INVITE_PRIVACY_ACCOUNT_DATA}`

      try {
        // Use authedRequest with AbortSignal + localTimeoutMs so a timed-out PUT is genuinely
        // cancelled on the wire instead of landing late and clobbering a later retry.
        await withAbortableDeadline(
          (abortSignal, localTimeoutMs) =>
            client.http.authedRequest<unknown>(Method.Put, path, undefined, payload, {
              abortSignal,
              localTimeoutMs
            }),
          deadline,
          'matrix_invite_privacy_timeout'
        )

        if (!active() || client.getUserId() !== identity.userId) {
          throw new Error('matrix_invite_privacy_stale')
        }

        // Snapshot observedSeq *after* PUT completes: any sync echo that arrived before PUT
        // finished (e.g. a delayed echo from an earlier save) strictly predates the direct GET.
        const observedAfterPut = observedSeq

        // Direct HTTP GET bypasses matrix-js-sdk's getAccountDataFromServer() local cache
        // after initial sync so PUT-before-sync-echo confirms the real server state.
        const confirmedRaw = await withAbortableDeadline(
          (abortSignal, localTimeoutMs) =>
            client.http.authedRequest<unknown>(Method.Get, path, undefined, undefined, {
              abortSignal,
              localTimeoutMs
            }),
          deadline,
          'matrix_invite_privacy_timeout'
        )

        if (!active() || client.getUserId() !== identity.userId) {
          throw new Error('matrix_invite_privacy_stale')
        }

        const confirmed = parseMatrixInvitePrivacy(confirmedRaw)

        if (observedSeq !== observedAfterPut) {
          const synced = parseMatrixInvitePrivacy(
            client.getAccountData(MATRIX_INVITE_PRIVACY_ACCOUNT_DATA)?.getContent()
          )

          // Delayed sync echo from the immediately preceding save arriving during this save's
          // confirmation GET must not fail or revert a save whose PUT + direct GET both succeeded.
          if (
            confirmed.valid &&
            confirmed.mode === input.mode &&
            synced.valid &&
            previousMode !== undefined &&
            synced.mode === previousMode
          ) {
            serverConfirmed = confirmed
            lastConfirmed = confirmed
            changed?.()

            return input.mode
          }

          if (confirmed.valid && confirmed.mode === input.mode && synced.valid && synced.mode === input.mode) {
            lastConfirmed = confirmed
            changed?.()

            return input.mode
          }

          // A genuinely competing newer sync echo won: preserve the live sync store.
          serverConfirmed = undefined
          changed?.()
          throw new Error('matrix_invite_privacy_conflict')
        }

        if (!confirmed.valid) {
          throw new Error('matrix_invite_privacy_unconfirmed')
        }

        if (confirmed.mode !== input.mode) {
          serverConfirmed = confirmed
          lastConfirmed = confirmed
          changed?.()
          throw new Error('matrix_invite_privacy_conflict')
        }

        serverConfirmed = confirmed
        lastConfirmed = confirmed
        changed?.()

        return input.mode
      } finally {
        busy = false
      }
    }
  }
}
