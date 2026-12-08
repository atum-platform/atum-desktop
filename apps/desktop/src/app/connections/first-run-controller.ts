import { atom } from 'nanostores'
import { useCallback, useEffect, useRef, useState } from 'react'

import type { AccountConnectionsView } from '../../../shared/account-connections'
import {
  type MatrixWorkBridge,
  parseWorkAccountConsentRecord,
  WORK_ACCOUNT_CONSENT_ALREADY_CONFIGURED
} from '../../../shared/matrix-work'
import { WORK_RELAY_PLANS, type WorkRelayPlan } from '../../../shared/matrix-work-relay'

import {
  captureWorkAccountConsentEpoch,
  recordWorkAccountConsentError,
  refreshWorkAccountConsent,
  syncWorkAccountConsentRecord
} from './work-account-consent'

/**
 * The first chat's state on the desktop (REQ-NEW-USER-FLOW-LEAN-01 NF-2, owner decision B2):
 *
 * 1. The assistant's own welcome. While it is being written: a typing bubble. With no answer after
 *    `FIRST_RUN_GREETING_RETRY_MS` the welcome request goes once more ("retrying"); with still no answer, one quiet line and
 *    Try again ("quiet"). No ready-made greeting ever stands in (owner rule: agents speak for themselves).
 * 2. Beside it, from the first frame and never waiting on the welcome, at most two inline actions: the account's one AI-plan
 *    opt-in (only for an untouched account with a plan found here) and Connect Google · Not now. Folders, Messages and Mac
 *    control are never asked in minute one: they live in Settings › Connections and are asked in context.
 * 3. Other first-chat notices (check-ins intro and the Mac sources notice) wait until that row is answered.
 */

/** How long the first chat waits for the welcome before it asks once more, and again before it goes quiet. */
export const FIRST_RUN_GREETING_RETRY_MS = 20_000

export type FirstRunGreetingPhase = 'pending' | 'retrying' | 'quiet'

/**
 * The welcome's waiting phase. `waiting` is true while the request is out and no welcome has arrived. After the delay it
 * resends once (`retrying`), then goes `quiet`; Try again resends and waits once more. A welcome that arrives at any point wins.
 */
export function useFirstRunGreetingPhase({
  delayMs = FIRST_RUN_GREETING_RETRY_MS,
  resend,
  waiting
}: {
  delayMs?: number
  resend?: () => Promise<unknown>
  waiting: boolean
}): { phase: FirstRunGreetingPhase; tryAgain(): void } {
  const [phase, setPhase] = useState<FirstRunGreetingPhase>('pending')
  const resendRef = useRef(resend)

  resendRef.current = resend

  useEffect(() => {
    if (!waiting || phase === 'quiet') {
      return
    }

    const timer = setTimeout(() => {
      if (phase === 'pending' && resendRef.current) {
        setPhase('retrying')
        void resendRef.current().catch(() => undefined)
      } else {
        setPhase('quiet')
      }
    }, delayMs)

    return () => clearTimeout(timer)
  }, [delayMs, phase, waiting])

  const tryAgain = useCallback(() => {
    setPhase('retrying')
    void resendRef.current?.().catch(() => undefined)
  }, [])

  return { phase, tryAgain }
}

/** True while a first-run Connections list is on screen with rows still unanswered. */
export const $firstRunListOpen = atom(false)

/** Pure: the first chat's other notices wait for the welcome and for the Connections list or ask to be answered. */
export function firstRunHoldsNotices(input: { firstRunHere: boolean; listOpen: boolean; askOpen?: boolean }): boolean {
  return input.firstRunHere || input.listOpen || Boolean(input.askOpen)
}

/**
 * The minute-one row (owner decision B2): Connect Google · Not now. `ask` until answered; `done` once Google is connected;
 * `later` after Not now (the way back is Settings › Connections). The state lives here, not in the row, because the row moves
 * from the welcome card into the transcript when first learning closes the welcome.
 */
export type FirstRunAskPhase = 'ask' | 'done' | 'later'

export interface FirstRunAskState {
  phase: FirstRunAskPhase
  /** Source gates connected during this account's first-run session (preserved across card -> transcript remount). */
  connectedGates: readonly string[]
  /** Prompt-free sources connect once on their own; only a late Google confirmation can extend that pass. */
  autoPass: 'new' | 'running' | 'waiting-for-google' | 'done'
}

const ASK_START: FirstRunAskState = { phase: 'ask', connectedGates: [], autoPass: 'new' }

export const $firstRunAsk = atom<FirstRunAskState>(ASK_START)
export const $firstRunAccountVersion = atom(0)

export type FirstRunAccountConsentBridge = Partial<Pick<MatrixWorkBridge, 'readAccountConsent' | 'setAccountConsent'>>

/**
 * - `granted`: the platform recorded the account's yes.
 * - `already_configured`: the account already decided once, on some Mac or for some plan (platform 0616 refused the
 *   `onlyIfUntouched` write under the owner lock). Never retried here; Settings is where a deliberate change happens.
 * - `unavailable`: the write failed or could not be confirmed (visible, retryable; never read as "off").
 * - `aborted`: the account changed while the write was out; its answer is ignored.
 */
export type FirstRunAccountConsentOutcome = 'granted' | 'already_configured' | 'unavailable' | 'aborted'

/** Pure: whether the account connections view reports at least one connected AI plan. */
export function hasConnectedAccountPlan(view: AccountConnectionsView | null | undefined): boolean {
  return connectedAccountPlans(view).length > 0
}

/** Pure: the connected Work relay plans reported by the account connections view. */
export function connectedAccountPlans(view: AccountConnectionsView | null | undefined): WorkRelayPlan[] {
  if (!view) {
    return []
  }

  return view.connections.flatMap(row =>
    row.kind === 'plan' && row.status === 'connected' && (WORK_RELAY_PLANS as readonly string[]).includes(row.id)
      ? [row.id as WorkRelayPlan]
      : []
  )
}

/**
 * The first run's one-click AI-plan opt-in. The platform decides, under the owner lock, whether the account is untouched
 * (`onlyIfUntouched`, 0616): no account grant or revoke and no legacy per-plan history on any Mac. So a second Mac racing the
 * first, or a plan revoked earlier that this Mac does not detect, is refused there and never silently re-granted. Settings keeps
 * the deliberate re-allow (`onlyIfUntouched` omitted). Never throws; a failure is recorded in `$workAccountConsent` (retryable,
 * never collapsed to "off"), and an answer that arrives after an account switch is dropped.
 */
export async function grantFirstRunWorkAccountConsent(
  bridge?: FirstRunAccountConsentBridge,
  current?: () => boolean
): Promise<FirstRunAccountConsentOutcome> {
  const work = bridge ?? (typeof window === 'undefined' ? undefined : window.atumMatrix?.work)
  const epoch = captureWorkAccountConsentEpoch()
  const stale = () => epoch !== captureWorkAccountConsentEpoch() || (current !== undefined && !current())

  if (!work?.setAccountConsent) {
    recordWorkAccountConsentError('work_consent_unavailable', epoch)

    return 'unavailable'
  }

  try {
    const receipt = parseWorkAccountConsentRecord(await work.setAccountConsent({ alsoWhenScheduled: true, onlyIfUntouched: true }))

    if (stale()) {
      return 'aborted'
    }

    if (receipt?.state === 'on' && syncWorkAccountConsentRecord(receipt, { epoch, isWrite: true })) {
      return 'granted'
    }

    recordWorkAccountConsentError('work_consent_not_confirmed', epoch)

    return 'unavailable'
  } catch (error) {
    if (stale()) {
      return 'aborted'
    }

    if (error instanceof Error && error.message.includes(WORK_ACCOUNT_CONSENT_ALREADY_CONFIGURED)) {
      // Refresh the account's real answer so the row and Settings show it; never write again from here.
      if (work.readAccountConsent) {
        void refreshWorkAccountConsent({ readAccountConsent: work.readAccountConsent }).catch(() => undefined)
      }

      return 'already_configured'
    }

    recordWorkAccountConsentError(error, epoch)

    return 'unavailable'
  }
}

/** Records source gates connected during this account's first run so a card -> transcript remount keeps them as Connected. */
export function recordFirstRunConnectedGates(gates: readonly string[]): void {
  const state = $firstRunAsk.get()
  const added = gates.filter(gate => !state.connectedGates.includes(gate))

  if (added.length > 0) {
    $firstRunAsk.set({ ...state, connectedGates: [...state.connectedGates, ...added] })
  }
}

/** A prompt can outlive its window. Only its original account may take the next step. */
export function captureFirstRunAccount(): () => boolean {
  const version = $firstRunAccountVersion.get()
  return () => $firstRunAccountVersion.get() === version
}

/** Settles the minute-one row (`done` after Google connects, `later` after Not now). Only an open row moves. */
export function settleFirstRunAsk(phase: Exclude<FirstRunAskPhase, 'ask'>): void {
  const state = $firstRunAsk.get()

  if (state.phase === 'ask') {
    $firstRunAsk.set({ ...state, phase })
  }
}

export function runFirstRunAutoPass(
  googleReady: () => boolean,
  connect: (onlyGoogle: boolean) => Promise<void>
): Promise<void> | undefined {
  // Only Not now stops the prompt-free pass; a row settled because nothing was readable yet still connects once it can.
  const { autoPass, phase } = $firstRunAsk.get()
  const initial = autoPass === 'new' && phase !== 'later'
  const readyAtStart = googleReady()
  const onlyGoogle = autoPass === 'waiting-for-google' && readyAtStart && phase !== 'later'
  if (!initial && !onlyGoogle) {return}

  const current = captureFirstRunAccount()
  $firstRunAsk.set({ ...$firstRunAsk.get(), autoPass: 'running' })
  return connect(onlyGoogle).finally(() => {
    if (!current()) {return}
    $firstRunAsk.set({ ...$firstRunAsk.get(), autoPass: readyAtStart ? 'done' : 'waiting-for-google' })
    if (!readyAtStart && googleReady()) {return runFirstRunAutoPass(googleReady, connect)}
  })
}

/** Pure: the row holds other first-chat notices until it is answered. */
export function firstRunAskOpen(state: FirstRunAskState): boolean {
  return state.phase === 'ask'
}

export function resetFirstRunAsk(): void {
  $firstRunAccountVersion.set($firstRunAccountVersion.get() + 1)
  $firstRunListOpen.set(false)
  $firstRunAsk.set(ASK_START)
}
