import { useEffect, useLayoutEffect, useRef, useState } from 'react'

import type { MatrixSnapshot } from '../../shared/matrix'
import type { MatrixAliasBridge } from '../../shared/matrix-aliases'

import { $matrixContactInviteAccepted, recordContactInviteAccepted } from './contact-invite-accepted-notice'
import { directRoomWith } from './people'
import type { PersonInviteOutcome } from './person-search'
import { $matrixInviteJoinRequest, bindMatrixInviteJoinAccount, type MatrixInviteJoinRequest } from './team-space/invite-join'
import { teamSpaceAccountKey } from './team-space/keys'

/**
 * Personal "join Atum" invitations (owner 2026-11-25, platform 0550). Sending one reuses the
 * alias transport (`/aliases/invite`); the mail, its link and the `/j` page are the Team Space
 * invitation's own. The invitee opens the link in Atum once signed up: the same `atum://join`
 * hand-off as a team invite, so the request is offered to the contact invitation first and only
 * a link that is not one goes on to Team Space.
 */
export async function inviteContactByEmail(
  bridge: MatrixAliasBridge | undefined,
  email: string,
  locale: 'vi' | 'en'
): Promise<PersonInviteOutcome> {
  if (!bridge) {
    return 'failed'
  }

  try {
    const result = await bridge.request({ action: 'invite', email, locale, requestId: globalThis.crypto.randomUUID() })

    if (!result.ok) {
      return result.error === 'limit' ? 'limited' : 'failed'
    }

    return result.value.kind === 'invite' ? (result.value.state === 'invited' ? 'invited' : 'limited') : 'failed'
  } catch {
    return 'failed'
  }
}

export type ContactAcceptOutcome =
  | { state: 'accepted'; inviterMatrixUser: string }
  /** Not a contact invitation (or no longer one): the link goes on to Team Space as before. */
  | { state: 'other' }

export async function acceptContactInvite(bridge: MatrixAliasBridge | undefined, token: string): Promise<ContactAcceptOutcome> {
  if (!bridge) {
    return { state: 'other' }
  }

  try {
    const result = await bridge.request({ action: 'accept', token })

    return result.ok && result.value.kind === 'accept' && result.value.state === 'accepted'
      ? { state: 'accepted', inviterMatrixUser: result.value.inviterMatrixUser }
      : { state: 'other' }
  } catch {
    return { state: 'other' }
  }
}

/**
 * Offers an opened join link to the contact invitation once per request, for the account that is
 * ready. While the answer is out the request is `checking`, so Team Space waits; an accepted one
 * opens the chat with the inviter (an existing one, or a new direct chat) and ends the request.
 */
export function useContactInviteAccept({
  bridge,
  onAccepted,
  ready,
  request,
  snapshot
}: {
  bridge: MatrixAliasBridge | undefined
  onAccepted(inviterMatrixUser: string, roomId: string | undefined): void
  ready: boolean
  request: MatrixInviteJoinRequest | null
  snapshot: MatrixSnapshot
}): 'checking' | 'settled' {
  const [settled, setSettled] = useState<number | undefined>(undefined)

  const asked = useRef<{
    serial: number
    account: string
    startedAt: number
    result: Promise<ContactAcceptOutcome>
  } | null>(null)

  const latest = useRef({ onAccepted, snapshot })
  useLayoutEffect(() => {
    latest.current = { onAccepted, snapshot }
  })
  const serial = request?.serial
  const token = request?.token
  const account = teamSpaceAccountKey(snapshot.identity)

  // This hook belongs to the account view. Do not replay its notices after sign-out.
  useLayoutEffect(() => () => {
    $matrixContactInviteAccepted.set([])
  }, [account])

  useEffect(() => {
    if (!ready || !request || serial === undefined || !token || settled === serial ||
        (request.accountKey && request.accountKey !== account)) {
      return
    }

    // Bind before sending. A new account must not redeem a link already offered by another.
    const tracked = $matrixInviteJoinRequest.get()?.serial === serial

    if (tracked && !bindMatrixInviteJoinAccount(request, account)) {
      return
    }

    // Reuse the same answer through StrictMode, transient disconnects and the account binding update.
    if (asked.current?.serial !== serial) {
      asked.current = { serial, account, startedAt: Date.now(), result: acceptContactInvite(bridge, token) }
    }

    const flight = asked.current
    let live = true
    void flight.result.then(outcome => {
      const { onAccepted, snapshot } = latest.current

      if (!live || flight.account !== teamSpaceAccountKey(snapshot.identity) ||
          (tracked && $matrixInviteJoinRequest.get()?.serial !== serial)) {
        return
      }

      if (outcome.state === 'accepted') {
        const identity = snapshot.identity

        if (identity?.userId && identity.deviceId) {
          recordContactInviteAccepted({
            userId: identity.userId,
            deviceId: identity.deviceId,
            inviter: outcome.inviterMatrixUser,
            startedAt: flight.startedAt
          })
        }

        onAccepted(outcome.inviterMatrixUser, directRoomWith(snapshot, outcome.inviterMatrixUser)?.id)
      }

      setSettled(serial)
    })

    return () => {
      live = false
    }
  }, [account, bridge, ready, request, serial, settled, token])

  // A paste flow (no token yet) and a settled request belong to Team Space.
  return serial === undefined || !token || settled === serial || (request?.accountKey && request.accountKey !== account)
    ? 'settled'
    : 'checking'
}
