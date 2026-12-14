import { useEffect, useRef, useState } from 'react'

import type { MatrixSnapshot } from '../../../shared/matrix'
import {
  type AssistantReachErrorCode,
  type ContactAssistantStartResult,
  isValidAssistantReachVisitorMxid,
  type MatrixAssistantReachBridge
} from '../../../shared/matrix-assistant-reach'
import type { ContactsDiscoveryReachCopy } from '../contacts-discovery-reach-copy'
import { notPeople } from '../people'
import { runMatrixCommand } from '../text-document-actions'

/**
 * REQ-CONTACTS-MESSAGE-ASSISTANT-01: "Message their assistant" on a saved contact's card. One call to
 * `POST /public-agents/start` with `{ownerMxid}` through the existing assistant-reach bridge, then the chat opens
 * once this window's Matrix sync has it (an invitation is accepted first; the owner asked for this chat).
 *
 * Every refusal reads the same (`visitorRefusalUnavailable`): the caller never learns whether the person saved
 * them, turned reach off, or blocked them. Every answer is fenced by the account, the contact, and a serial, so
 * a late reply after an account switch, a different card, or unmount never opens a room.
 */

/** How long to wait for Matrix sync to deliver a room Shell has just made before saying it is on its way. */
export const CONTACT_ASSISTANT_ROOM_WAIT_MS = 20_000

type StartContactAssistant = NonNullable<MatrixAssistantReachBridge['startContactAssistant']>

function startBridge(): StartContactAssistant | undefined {
  try {
    const reach = typeof window === 'undefined' ? undefined : window.atumMatrix?.assistantReach
    const start = reach?.startContactAssistant

    return typeof start === 'function' ? start.bind(reach) : undefined
  } catch {
    return undefined
  }
}

function identityOf(snapshot: MatrixSnapshot): { userId: string; deviceId: string } | undefined {
  const identity = snapshot.state === 'signed_out' ? undefined : snapshot.identity

  return identity?.userId && identity.deviceId ? { userId: identity.userId, deviceId: identity.deviceId } : undefined
}

function accountKey(snapshot: MatrixSnapshot): string {
  const identity = identityOf(snapshot)

  return identity ? `${identity.userId}\n${identity.deviceId}` : ''
}

/** Offered for a signed-in owner, a person (not oneself, one's own assistant or app, or someone ignored), and a bridge that has the call. */
export function canMessageContactAssistant(snapshot: MatrixSnapshot, matrixUser: string): boolean {
  const identity = identityOf(snapshot)

  return Boolean(
    identity &&
      isValidAssistantReachVisitorMxid(matrixUser, identity.userId) &&
      !notPeople(snapshot).has(matrixUser) &&
      !snapshot.ignoredUsers?.includes(matrixUser) &&
      startBridge()
  )
}

type FailureCopyKey = 'visitorRefusalUnavailable' | 'visitorRateLimited' | 'visitorTemporarilyUnavailableNotice'

/** `403`/`404`/refused input: one neutral line. `429`: slow down. Anything else may pass: try again later. */
export function contactAssistantFailureCopyKey(code: AssistantReachErrorCode): FailureCopyKey {
  switch (code) {
    case 'denied':

    case 'unsupported':

    case 'invalid':
      return 'visitorRefusalUnavailable'

    case 'rate_limited':
      return 'visitorRateLimited'

    default:
      return 'visitorTemporarilyUnavailableNotice'
  }
}

export interface ContactAssistantNotice {
  text: string
  tone: 'failure' | 'notice'
}

interface Waiting {
  serial: number
  account: string
  roomId: string
}

export interface UseContactAssistantChat {
  pending: boolean
  notice: ContactAssistantNotice | null
  start(matrixUser: string): void
  /** Forget any request in flight (another card, Back, a retry): its answer will change nothing. */
  reset(): void
}

/**
 * The card's state for one start at a time. `onOpen` runs once, with the room, only when the account and
 * contact that asked are still the ones on screen.
 */
export function useContactAssistantChat(
  snapshot: MatrixSnapshot,
  reachCopy: ContactsDiscoveryReachCopy,
  onOpen: (roomId: string) => void
): UseContactAssistantChat {
  const [pending, setPending] = useState(false)
  const [notice, setNotice] = useState<ContactAssistantNotice | null>(null)
  const [waiting, setWaiting] = useState<Waiting | null>(null)
  const serial = useRef(0)
  const live = useRef(true)
  const joining = useRef<string | null>(null)
  const latest = useRef({ snapshot, reachCopy, onOpen })
  latest.current = { snapshot, reachCopy, onOpen }

  useEffect(() => {
    live.current = true

    return () => {
      live.current = false
      serial.current += 1
    }
  }, [])

  const current = (ask: number, account: string) =>
    live.current && serial.current === ask && accountKey(latest.current.snapshot) === account

  const fail = (code: AssistantReachErrorCode) => {
    setPending(false)
    setWaiting(null)
    setNotice({ text: latest.current.reachCopy[contactAssistantFailureCopyKey(code)], tone: 'failure' })
  }

  // Callers have checked `current` for this request; it is spent once the room opens.
  const open = (roomId: string) => {
    serial.current += 1
    joining.current = null
    setPending(false)
    setWaiting(null)
    setNotice(null)
    latest.current.onOpen(roomId)
  }

  const reset = () => {
    serial.current += 1
    joining.current = null
    setPending(false)
    setWaiting(null)
    setNotice(null)
  }

  // Another account (or signed out): nothing asked for the previous one may land.
  const account = accountKey(snapshot)

  useEffect(() => {
    return reset
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [account])

  // The room Shell made arrives by sync: open it when it is joined, accept it when it is an invitation.
  useEffect(() => {
    if (!waiting || !current(waiting.serial, waiting.account)) {
      return
    }

    const room = snapshot.rooms?.find(each => each.id === waiting.roomId)

    if (room?.membership === 'join') {
      open(room.id)

      return
    }

    if (room?.membership === 'invite' && joining.current !== room.id) {
      joining.current = room.id
      const ask = waiting.serial
      runMatrixCommand({ kind: 'join', roomId: room.id, select: false })
        .then(() => {
          if (current(ask, waiting.account)) {
            open(room.id)
          }
        })
        .catch(() => {
          if (current(ask, waiting.account)) {
            joining.current = null
            fail('unavailable')
          }
        })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snapshot.rooms, waiting])

  // Sync is slow: the chat exists, so say it is on its way rather than calling it a failure.
  useEffect(() => {
    if (!waiting) {
      return
    }

    const timer = setTimeout(() => {
      if (current(waiting.serial, waiting.account) && joining.current !== waiting.roomId) {
        serial.current += 1
        setPending(false)
        setWaiting(null)
        setNotice({ text: latest.current.reachCopy.visitorPreparingBody, tone: 'notice' })
      }
    }, CONTACT_ASSISTANT_ROOM_WAIT_MS)

    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [waiting])

  const start = (matrixUser: string) => {
    const bridge = startBridge()
    const identity = identityOf(latest.current.snapshot)

    if (pending || !bridge || !identity) {
      return
    }

    serial.current += 1
    const ask = serial.current
    const asker = accountKey(latest.current.snapshot)
    joining.current = null
    setPending(true)
    setNotice(null)
    setWaiting(null)

    let reply: Promise<ContactAssistantStartResult>

    try {
      reply = bridge({ ownerMxid: matrixUser }, identity)
    } catch {
      reply = Promise.resolve({ ok: false, code: 'unavailable' })
    }

    void reply
      .catch((): ContactAssistantStartResult => ({ ok: false, code: 'unavailable' }))
      .then(result => {
        if (!current(ask, asker)) {
          return
        }

        if (!result || result.ok !== true) {
          fail(result?.code ?? 'unavailable')

          return
        }

        setWaiting({ serial: ask, account: asker, roomId: result.start.room })
      })
  }

  return { pending, notice, start, reset }
}
