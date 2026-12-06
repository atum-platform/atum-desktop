import { useCallback, useEffect, useRef, useState } from 'react'

import { syncWorkAccountConsentRecord } from '@/app/connections/store'

import { type MatrixWorkBridge, parseWorkAccountConsentRecord } from '../../shared/matrix-work'
import {
  isOwnerPrivateAssistantRoom,
  presentationPlanToWorkRelayPlan,
  type WorkConsentAskRoomContext,
  type WorkConsentRequiredAsk,
  workConsentRequiredSetInput
} from '../../shared/matrix-work-consent-ask'
import type { WorkRelayPlan } from '../../shared/matrix-work-relay'

export const WORK_CONSENT_CONFIRMED_DISMISS_MS = 1_600

export type WorkConsentAskPhase = 'idle' | 'asking' | 'submitting' | 'confirmed' | 'error'

export interface WorkConsentAskMessage {
  id: string
  sender: string
  own: boolean
  redacted?: boolean
  workConsentRequired?: WorkConsentRequiredAsk
}

export type WorkConsentAskBridge = Partial<Pick<MatrixWorkBridge, 'setAccountConsent'>>

export interface UseWorkConsentAskInput {
  room: WorkConsentAskRoomContext | null | undefined
  /** The Matrix user ID of this owner-private room's assistant. */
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
  assistantUserId: string
  eventId: string
  ask: WorkConsentRequiredAsk
}

/**
 * Pure: find the latest actionable `work_consent_required` notice in an owner-private assistant DM.
 * Rejects non-private rooms (groups, company channels/conversations, private CoS, app groups/bots),
 * own messages, redacted events, and notices sent by anyone other than the room's assistant.
 */
export function latestWorkConsentRequiredMessage(
  room: WorkConsentAskRoomContext | null | undefined,
  assistantUserId: string | undefined,
  messages: readonly WorkConsentAskMessage[]
): { eventId: string; ask: WorkConsentRequiredAsk } | null {
  if (!isOwnerPrivateAssistantRoom(room) || !assistantUserId) {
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
 * 'work_consent_required'`, verifies sender & room privacy, manages dismiss/submitting/confirmed/error
 * transitions, and performs the 1-click `setAccountConsent` grant (including `resumePlan` for
 * `scope === 'plan_paused'`).
 */
export function useWorkConsentAsk({
  room,
  assistantUserId,
  messages,
  bridge,
  confirmedDismissMs = WORK_CONSENT_CONFIRMED_DISMISS_MS
}: UseWorkConsentAskInput): WorkConsentAskState {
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
  const latest = latestWorkConsentRequiredMessage(room, assistantUserId, messages)
  const signal = roomId && assistantUserId && latest ? `${roomId}\n${latest.eventId}` : null

  // Drop active state immediately when leaving the room, changing assistant, or entering a non-private room.
  const activeBelongsHere =
    active !== null &&
    isOwnerPrivateAssistantRoom(room) &&
    active.roomId === roomId &&
    active.assistantUserId === assistantUserId

  if (active !== null && !activeBelongsHere) {
    attemptRef.current += 1
    clearConfirmTimer()
    setActive(null)
    setPhase('idle')
    setError(null)
  } else if (signal && latest && roomId && assistantUserId && signal !== active?.signal && !dismissed.has(signal)) {
    attemptRef.current += 1
    clearConfirmTimer()
    setActive({
      signal,
      roomId,
      assistantUserId,
      eventId: latest.eventId,
      ask: latest.ask
    })
    setPhase('asking')
    setError(null)
  }

  const activeRef = useRef(active)
  activeRef.current = activeBelongsHere ? active : null
  const phaseRef = useRef(phase)
  phaseRef.current = activeBelongsHere ? phase : 'idle'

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
    const payload = workConsentRequiredSetInput(current.ask)
    setPhase('submitting')
    setError(null)

    try {
      const raw = await work.setAccountConsent(payload)

      if (!mountedRef.current || attemptRef.current !== attempt || activeRef.current?.signal !== current.signal) {
        return false
      }

      const parsed = parseWorkAccountConsentRecord(raw)

      if (
        !parsed ||
        parsed.state !== 'on' ||
        (payload.resumePlan && parsed.pausedPlans.includes(payload.resumePlan))
      ) {
        setPhase('error')
        setError('work_consent_not_confirmed')

        return false
      }

      syncWorkAccountConsentRecord(parsed)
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

  const visible = activeBelongsHere && active !== null && phase !== 'idle'

  return {
    asking: visible,
    phase: visible ? phase : 'idle',
    ask: visible ? active.ask : null,
    relayPlan: visible ? presentationPlanToWorkRelayPlan(active.ask.plan) : null,
    eventId: visible ? active.eventId : null,
    error: visible ? error : null,
    allow,
    dismiss
  }
}
