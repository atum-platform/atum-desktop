import { useStore } from '@nanostores/react'
import { useCallback, useEffect, useRef, useState } from 'react'

import { $workAccountConsent, workAccountConsentEpoch } from '@/app/connections/atoms'

import type { MatrixWorkBridge } from '../../shared/matrix-work'
import {
  isOwnerPrivateAssistantRoom,
  presentationPlanToWorkRelayPlan,
  type WorkConsentAskRoomContext,
  workConsentReceiptSatisfies,
  type WorkConsentRequiredAsk,
  workConsentRequiredSetInput
} from '../../shared/matrix-work-consent-ask'
import type { WorkRelayPlan } from '../../shared/matrix-work-relay'

export const WORK_CONSENT_CONFIRMED_DISMISS_MS = 1_600

const loadConsentChecks = () => Promise.all([
  import('@/app/connections/work-account-consent'),
  import('../../shared/matrix-work')
])

export type WorkConsentAskPhase = 'idle' | 'asking' | 'submitting' | 'confirmed' | 'error'

export interface WorkConsentAskMessage {
  id: string
  sender: string
  own: boolean
  redacted?: boolean
  workConsentRequired?: WorkConsentRequiredAsk
}

export type WorkConsentAskBridge = Partial<Pick<MatrixWorkBridge, 'readAccountConsent' | 'setAccountConsent'>>

export interface UseWorkConsentAskInput {
  room: WorkConsentAskRoomContext | null | undefined
  /** The signed-in owner's Matrix user ID (required for canonical `isAssistantRoom` check). */
  ownerUserId?: string
  /** The Matrix user ID of this owner-private room's bound assistant. */
  assistantUserId: string | undefined
  /** Unfolded room messages so `work_consent_required` notices are visible. */
  messages: readonly WorkConsentAskMessage[]
  /** Override bridge for tests; defaults to `window.atumMatrix?.work`. */
  bridge?: WorkConsentAskBridge
  /** Auto-dismiss delay after confirmed grant. Defaults to `WORK_CONSENT_CONFIRMED_DISMISS_MS`. */
  confirmedDismissMs?: number
}

export interface WorkConsentAskState {
  /** True while the card should be visible (`asking`, `submitting`, `confirmed`, or `error`). */
  asking: boolean
  phase: WorkConsentAskPhase
  ask: WorkConsentRequiredAsk | null
  relayPlan: WorkRelayPlan | null
  eventId: string | null
  error: string | null
  allow(): Promise<boolean>
  dismiss(): void
}

interface ActiveAsk {
  signal: string
  roomId: string
  ownerUserId: string
  assistantUserId: string
  eventId: string
  ask: WorkConsentRequiredAsk
}

/**
 * Pure: find the latest actionable `work_consent_required` notice in an owner-private assistant DM.
 * Enforces canonical `isAssistantRoom(room, ownerUserId, assistantUserId)` (strictly rejecting any
 * room with a 3rd participant, company channels/conversations, private CoS rooms, app groups, app
 * bots, unjoined rooms), own messages, redacted events, and notices sent by anyone other than the
 * room's bound assistant.
 */
export function latestWorkConsentRequiredMessage(
  room: WorkConsentAskRoomContext | null | undefined,
  ownerUserId: string | undefined,
  assistantUserId: string | undefined,
  messages: readonly WorkConsentAskMessage[]
): { eventId: string; ask: WorkConsentRequiredAsk } | null {
  if (!isOwnerPrivateAssistantRoom(room, ownerUserId, assistantUserId) || !assistantUserId) {
    return null
  }

  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index]!

    if (
      message.redacted ||
      message.own ||
      message.sender !== assistantUserId ||
      !message.workConsentRequired ||
      !message.id
    ) {
      continue
    }

    return { eventId: message.id, ask: message.workConsentRequired }
  }

  return null
}

/**
 * Observes owner-private assistant DM `m.notice` events with `io.atum.presentation.code ===
 * 'work_consent_required'`, verifies canonical room privacy + sender + live notice presence,
 * manages dismiss/submitting/confirmed/error transitions, reconciles receipts monotonically through
 * `$workAccountConsent`, and clears `confirmed` immediately if a later revoke lands.
 */
export function useWorkConsentAsk({
  room,
  ownerUserId,
  assistantUserId,
  messages,
  bridge,
  confirmedDismissMs = WORK_CONSENT_CONFIRMED_DISMISS_MS
}: UseWorkConsentAskInput): WorkConsentAskState {
  const liveConsent = useStore($workAccountConsent)
  const [active, setActive] = useState<ActiveAsk | null>(null)
  const [phase, setPhase] = useState<WorkConsentAskPhase>('idle')
  const [error, setError] = useState<string | null>(null)
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(() => new Set())

  const mountedRef = useRef(true)
  const attemptRef = useRef(0)
  const dismissTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  const clearConfirmTimer = useCallback(() => {
    if (dismissTimerRef.current !== undefined) {
      clearTimeout(dismissTimerRef.current)
      dismissTimerRef.current = undefined
    }
  }, [])

  useEffect(() => {
    mountedRef.current = true

    return () => {
      mountedRef.current = false
      attemptRef.current += 1
      clearConfirmTimer()
    }
  }, [clearConfirmTimer])

  const roomId = room?.id
  const roomEligible = isOwnerPrivateAssistantRoom(room, ownerUserId, assistantUserId)
  const latest = latestWorkConsentRequiredMessage(room, ownerUserId, assistantUserId, messages)
  const signal = roomId && ownerUserId && assistantUserId && latest ? `${roomId}\n${latest.eventId}` : null

  // Invalidate immediately if the source notice event disappeared, was redacted, changed sender,
  // or the room / owner / assistant lost canonical private-DM eligibility.
  const sourceStillValid =
    active !== null &&
    roomEligible &&
    active.roomId === roomId &&
    active.ownerUserId === ownerUserId &&
    active.assistantUserId === assistantUserId &&
    messages.some(
      message =>
        message.id === active.eventId &&
        !message.redacted &&
        !message.own &&
        message.sender === assistantUserId &&
        message.workConsentRequired !== undefined
    )

  // If a later revoke or account reset invalidates a confirmed receipt, clear `confirmed` immediately.
  const confirmedRevoked =
    sourceStillValid &&
    active !== null &&
    phase === 'confirmed' &&
    !workConsentReceiptSatisfies(liveConsent.record, active.ask)

  if (active !== null && !sourceStillValid) {
    attemptRef.current += 1
    clearConfirmTimer()
    setActive(null)
    setPhase('idle')
    setError(null)
  } else if (confirmedRevoked) {
    attemptRef.current += 1
    clearConfirmTimer()
    setPhase('asking')
    setError(null)
  } else if (
    signal &&
    latest &&
    roomId &&
    ownerUserId &&
    assistantUserId &&
    signal !== active?.signal &&
    !dismissed.has(signal)
  ) {
    attemptRef.current += 1
    clearConfirmTimer()
    setActive({
      signal,
      roomId,
      ownerUserId,
      assistantUserId,
      eventId: latest.eventId,
      ask: latest.ask
    })
    setPhase('asking')
    setError(null)
  }

  const effectiveActive = sourceStillValid ? active : null
  const effectivePhase: WorkConsentAskPhase = !sourceStillValid ? 'idle' : confirmedRevoked ? 'asking' : phase

  const activeRef = useRef(effectiveActive)
  activeRef.current = effectiveActive
  const phaseRef = useRef(effectivePhase)
  phaseRef.current = effectivePhase

  const dismiss = useCallback(() => {
    const current = activeRef.current

    if (!current || phaseRef.current === 'submitting') {
      return
    }

    attemptRef.current += 1
    clearConfirmTimer()
    setDismissed(previous => new Set(previous).add(current.signal))
    setActive(null)
    setPhase('idle')
    setError(null)
  }, [clearConfirmTimer])

  const allow = useCallback(async (): Promise<boolean> => {
    const current = activeRef.current

    if (!current || phaseRef.current === 'submitting' || phaseRef.current === 'confirmed') {
      return false
    }

    const work = bridge ?? (typeof window === 'undefined' ? undefined : window.atumMatrix?.work)

    if (!work?.setAccountConsent) {
      setPhase('error')
      setError('work_consent_unavailable')

      return false
    }

    const attempt = ++attemptRef.current
    const epoch = workAccountConsentEpoch
    setPhase('submitting')
    setError(null)

    try {
      let payload = workConsentRequiredSetInput(current.ask, $workAccountConsent.get().record)

      if (current.ask.scope === 'plan_paused') {
        let liveRecord = $workAccountConsent.get().record

        if (work.readAccountConsent) {
          const [
            { beginWorkAccountConsentRead, recordWorkAccountConsentError, syncWorkAccountConsentRecord },
            { parseWorkAccountConsentRecord }
          ] = await loadConsentChecks()

          if (!mountedRef.current || attemptRef.current !== attempt || activeRef.current?.signal !== current.signal) {
            return false
          }

          if (epoch !== workAccountConsentEpoch) {
            setPhase('error')
            setError('work_account_changed')

            return false
          }

          const read = beginWorkAccountConsentRead()
          const rawLive = await work.readAccountConsent()

          if (!mountedRef.current || attemptRef.current !== attempt || activeRef.current?.signal !== current.signal) {
            return false
          }

          if (epoch !== workAccountConsentEpoch) {
            setPhase('error')
            setError('work_account_changed')

            return false
          }

          const parsedLive = parseWorkAccountConsentRecord(rawLive)

          if (!parsedLive) {
            recordWorkAccountConsentError('work_consent_bad_reply', epoch)
            setPhase('error')
            setError('work_consent_bad_reply')

            return false
          }

          const acceptedLive = syncWorkAccountConsentRecord(parsedLive, {
            epoch,
            isWrite: false,
            readSeq: read.readSeq
          })
          liveRecord = acceptedLive ?? (epoch === workAccountConsentEpoch ? $workAccountConsent.get().record : null)
        }

        payload = workConsentRequiredSetInput(current.ask, liveRecord)

        if (!payload) {
          setPhase('error')
          setError(liveRecord?.state === 'off' ? 'work_consent_revoked' : 'work_consent_unavailable')

          return false
        }
      }

      if (!payload) {
        setPhase('error')
        setError('work_consent_unavailable')

        return false
      }

      const raw = await work.setAccountConsent(payload)
      const [{ syncWorkAccountConsentRecord }, { parseWorkAccountConsentRecord }] = await loadConsentChecks()

      if (!mountedRef.current || attemptRef.current !== attempt || activeRef.current?.signal !== current.signal) {
        return false
      }

      const parsed = parseWorkAccountConsentRecord(raw)

      if (!parsed || !workConsentReceiptSatisfies(parsed, current.ask)) {
        setPhase('error')
        setError('work_consent_not_confirmed')

        return false
      }

      const reconciled = syncWorkAccountConsentRecord(parsed, { epoch, isWrite: true })

      if (!reconciled || !workConsentReceiptSatisfies(reconciled, current.ask)) {
        setPhase('error')
        setError('work_consent_stale')

        return false
      }

      setPhase('confirmed')
      setError(null)

      clearConfirmTimer()
      dismissTimerRef.current = setTimeout(() => {
        if (!mountedRef.current || attemptRef.current !== attempt) {
          return
        }

        setDismissed(previous => new Set(previous).add(current.signal))
        setActive(null)
        setPhase('idle')
      }, confirmedDismissMs)

      return true
    } catch (caught) {
      if (!mountedRef.current || attemptRef.current !== attempt || activeRef.current?.signal !== current.signal) {
        return false
      }

      setPhase('error')
      setError(caught instanceof Error && caught.message ? caught.message : 'work_consent_unavailable')

      return false
    }
  }, [bridge, clearConfirmTimer, confirmedDismissMs])

  const visible = effectiveActive !== null && effectivePhase !== 'idle'

  return {
    asking: visible,
    phase: visible ? effectivePhase : 'idle',
    ask: visible ? effectiveActive.ask : null,
    relayPlan: visible ? presentationPlanToWorkRelayPlan(effectiveActive.ask.plan) : null,
    eventId: visible ? effectiveActive.eventId : null,
    error: visible ? error : null,
    allow,
    dismiss
  }
}
