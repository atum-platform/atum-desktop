import { atom } from 'nanostores'
import { useCallback, useEffect, useRef, useState } from 'react'

import type { AccountConnectionsView } from '../../../shared/account-connections'
import {
  type MatrixWorkBridge,
  parseWorkAccountConsentRecord,
  type WorkAccountConsentRecord
} from '../../../shared/matrix-work'
import { WORK_RELAY_PLANS, type WorkRelayPlan } from '../../../shared/matrix-work-relay'

import {
  $workAccountConsent,
  beginWorkAccountConsentRead,
  captureWorkAccountConsentEpoch,
  hasWorkAccountConsentWriteSince,
  recordWorkAccountConsentError,
  syncWorkAccountConsentRecord
} from './work-account-consent'

/**
 * The first run's one sequencer on the desktop (docs/plans/2026-11-28-unified-first-run-and-48h.md, storyboard
 * docs/mockups/new-user-flow/). It decides what the first chat shows, in order, and holds everything else back:
 *
 * 1. The assistant's own welcome. While it is being written: a typing bubble. With no answer after
 *    `FIRST_RUN_GREETING_RETRY_MS` the welcome request goes once more ("retrying"); with still no answer, one quiet line and
 *    Try again ("quiet"). No ready-made greeting ever stands in (owner rule: agents speak for themselves).
 * 2. The one Connections list, once the welcome is there or the quiet state shows, so nobody is stuck behind a silent agent.
 * 3. Other first-chat notices (check-ins intro and the Mac sources notice) wait until the list or ask is answered.
 *
 * The 48 hours themselves are sequenced by the agent runtime's own cron; the welcome request is the handoff.
 */

/** How long the first chat waits for the welcome before it asks once more, and again before it goes quiet. */
export const FIRST_RUN_GREETING_RETRY_MS = 20_000

export type FirstRunGreetingPhase = 'pending' | 'retrying' | 'quiet'
export type FirstRunGreetingView = FirstRunGreetingPhase | 'generated'

export interface FirstRunStage {
  greeting: FirstRunGreetingView
  /** The Connections list shows under the welcome. */
  connections: boolean
}

/** Pure: what the first chat shows for the welcome and whether the Connections list follows it. */
export function firstRunStage(input: { greeting: boolean; phase: FirstRunGreetingPhase }): FirstRunStage {
  const greeting: FirstRunGreetingView = input.greeting ? 'generated' : input.phase

  return { greeting, connections: greeting === 'generated' || greeting === 'quiet' }
}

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

/*
 * The conversational ask (owner 2026-11-28; storyboard frames 08a–08i). Atum first connects everything that needs no action from
 * the person (the AI plans already signed in on this Mac, and every source macOS lets it read without a prompt). The assistant's
 * own welcome then names what it found and asks for the rest; under it the window draws one action row: Sure, a quiet Not now,
 * and Choose what to connect (the full list). Sure runs the remaining steps one after another, each as the native macOS prompt
 * only, and offers Google's browser sign-in last as one tap. Nothing blocks the chat: a denied or skipped step settles quietly.
 *
 * The state lives here, not in the list, because the list moves while it runs: the first connected source admits first learning,
 * which closes the welcome card, and the same list then sits under the welcome message instead.
 */

/** The steps Sure runs, in order. Google's sign-in needs the person's own click, so it is offered last as a single tap. */
export const FIRST_RUN_SURE_ORDER = ['folders', 'messages', 'mac-reach'] as const

export type FirstRunSureStep = (typeof FIRST_RUN_SURE_ORDER)[number] | 'google'

/**
 * - `ask`: Sure / Not now / Choose what to connect.
 * - `running`: one progress line where the row was (`step` now, `next` after it).
 * - `google`: the last, manual step as one tap.
 * - `done`: one summary line. `later`: Not now; only the way back to the list stays.
 */
export type FirstRunAskPhase = 'ask' | 'running' | 'google' | 'done' | 'later'

export interface FirstRunAskState {
  phase: FirstRunAskPhase
  step?: FirstRunSureStep
  next?: FirstRunSureStep
  /** The steps Sure ran (for the summary line). */
  ran: FirstRunSureStep[]
  /** Source gates connected during this account's first-run session (preserved across card -> transcript remount). */
  connectedGates: readonly string[]
  /** Choose what to connect opened the full list. */
  choosing: boolean
  /** Only a late Google confirmation can extend the initial prompt-free pass. */
  autoPass: 'new' | 'running' | 'waiting-for-google' | 'done'
}

const ASK_START: FirstRunAskState = { phase: 'ask', ran: [], connectedGates: [], choosing: false, autoPass: 'new' }

export const $firstRunAsk = atom<FirstRunAskState>(ASK_START)
export const $firstRunAccountVersion = atom(0)
/** Updated by first-run label discovery when any AI plan is ready on this Mac. */
const $firstRunHasConnectedPlans = atom(false)
/** Specific local relay plans ready on this Mac, when discovered. */
const $firstRunLocalConnectedPlans = atom<readonly WorkRelayPlan[]>([])
/** Updated by the account connections store when any AI plan is connected on the account. */
const $firstRunAccountHasConnectedPlans = atom(false)
/** Specific account relay plans connected across Macs, when discovered. */
const $firstRunAccountConnectedPlans = atom<readonly WorkRelayPlan[]>([])

/** Record whether local first-run plan discovery found any connected AI plan on this Mac. */
export function setFirstRunHasConnectedPlans(connected: boolean, plans?: readonly WorkRelayPlan[]): void {
  $firstRunHasConnectedPlans.set(connected)
  $firstRunLocalConnectedPlans.set(plans ? [...plans] : [])
}

/** Record whether the account connections view reports any connected AI plan. */
export function setFirstRunAccountHasConnectedPlans(connected: boolean, plans?: readonly WorkRelayPlan[]): void {
  $firstRunAccountHasConnectedPlans.set(connected)
  $firstRunAccountConnectedPlans.set(plans ? [...plans] : [])
}

export type FirstRunAccountConsentBridge = Partial<
  Pick<MatrixWorkBridge, 'readAccountConsent' | 'setAccountConsent' | 'readPlanConsent'>
>

export type FirstRunAccountConsentOutcome = 'granted' | 'already_on' | 'revoked' | 'unavailable' | 'aborted'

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

function knownConnectedPlans(): WorkRelayPlan[] {
  const combined = new Set<WorkRelayPlan>([
    ...$firstRunLocalConnectedPlans.get(),
    ...$firstRunAccountConnectedPlans.get()
  ])

  return combined.size > 0 ? [...combined] : [...WORK_RELAY_PLANS]
}

function classifyFirstRunConsent(record: WorkAccountConsentRecord): 'already_on' | 'revoked' | 'virgin_off' {
  if (record.state === 'on') {
    return 'already_on'
  }

  if (
    record.revokedAt !== undefined ||
    record.grantedAt !== undefined ||
    record.revision !== 0 ||
    record.pausedPlans.length > 0
  ) {
    return 'revoked'
  }

  return 'virgin_off'
}

/**
 * Grant account-level Work consent once during explicit onboarding `Sure` confirmation when any
 * AI plan is connected and neither account consent nor any legacy per-plan consent has ever been
 * explicitly revoked. Best-effort for onboarding progression (never throws), while preserving a
 * visible retryable error in `$workAccountConsent` whenever reads/writes fail.
 */
export async function grantFirstRunWorkAccountConsentIfNeeded(
  bridge?: FirstRunAccountConsentBridge,
  current?: () => boolean,
  connectedPlans?: readonly WorkRelayPlan[]
): Promise<FirstRunAccountConsentOutcome> {
  const work = bridge ?? (typeof window === 'undefined' ? undefined : window.atumMatrix?.work)
  const { epoch, readSeq } = beginWorkAccountConsentRead()
  const staleAccount = () => epoch !== captureWorkAccountConsentEpoch() || (current !== undefined && !current())

  if (!work?.readAccountConsent || !work.setAccountConsent) {
    if (bridge !== undefined || (typeof window !== 'undefined' && window.atumMatrix?.work)) {
      recordWorkAccountConsentError('work_consent_unavailable', epoch)
    }

    return 'unavailable'
  }

  try {
    const raw = await work.readAccountConsent()

    if (staleAccount()) {
      return 'aborted'
    }

    const parsed = parseWorkAccountConsentRecord(raw)

    if (!parsed) {
      recordWorkAccountConsentError('work_consent_bad_reply', epoch)

      return 'unavailable'
    }

    const accepted = syncWorkAccountConsentRecord(parsed, { epoch, isWrite: false, readSeq })

    if (!accepted) {
      if (staleAccount()) {
        return 'aborted'
      }

      // Stale read rejected (e.g., delayed rev-0 read resolving after a confirmed revoke): inspect
      // the newer accepted store record and NEVER proceed to write on a rejected stale read.
      const latest = $workAccountConsent.get().record

      if (!latest) {
        return 'unavailable'
      }

      const latestState = classifyFirstRunConsent(latest)

      return latestState === 'virgin_off' ? 'unavailable' : latestState
    }

    const state = classifyFirstRunConsent(accepted)

    if (state !== 'virgin_off') {
      return state
    }

    // Also verify no legacy per-plan revoke exists on any connected plan before granting.
    if (work.readPlanConsent) {
      const plansToCheck = connectedPlans && connectedPlans.length > 0 ? connectedPlans : knownConnectedPlans()

      for (const plan of plansToCheck) {
        const legacy = await work.readPlanConsent(plan)

        if (staleAccount()) {
          return 'aborted'
        }

        if (legacy.state === 'off' && (legacy.revokedAt !== undefined || legacy.grantedAt !== undefined)) {
          return 'revoked'
        }
      }
    }

    // Re-check account epoch, caller guard, and latest store consent right before writing so a
    // revoke or account switch that arrived during the legacy plan checks aborts the write.
    if (staleAccount()) {
      return 'aborted'
    }

    const beforeWrite = $workAccountConsent.get().record

    if (!beforeWrite) {
      return 'unavailable'
    }

    const beforeWriteState = classifyFirstRunConsent(beforeWrite)

    if (beforeWriteState !== 'virgin_off') {
      return beforeWriteState
    }

    if (hasWorkAccountConsentWriteSince(epoch, readSeq)) {
      return 'unavailable'
    }

    const receiptRaw = await work.setAccountConsent({ alsoWhenScheduled: true })

    if (staleAccount()) {
      return 'aborted'
    }

    const receipt = parseWorkAccountConsentRecord(receiptRaw)

    if (receipt?.state === 'on') {
      const reconciled = syncWorkAccountConsentRecord(receipt, { epoch, isWrite: true })

      return reconciled ? 'granted' : 'revoked'
    }

    recordWorkAccountConsentError('work_consent_not_confirmed', epoch)

    return 'unavailable'
  } catch (error) {
    if (!staleAccount()) {
      recordWorkAccountConsentError(error, epoch)
    }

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

/** What the mounted list can do for the ask. The list registers one while it is on screen. */
export interface FirstRunAskRunner {
  /** Whether the list's source discovery has settled or failed. */
  ready?(): boolean
  /** The steps still waiting on the person, in any order (rows on Connect that Sure may run). */
  pending(): readonly FirstRunSureStep[]
  /** Runs one step and settles when the person has answered it (granted, denied, skipped or left). Never rejects on a no. */
  run(step: FirstRunSureStep): Promise<void>
  /** Admits first learning on whatever is connected (a no-op when nothing is, or when it already started). */
  admitLearning(): Promise<void>
  /** Not now: open rows read Skipped; learning starts on what is connected, or is declined when nothing is. */
  notNow(): Promise<void>
  /** Optional: whether any AI plan is connected for this account or Mac. */
  hasConnectedPlans?(): boolean
}

const $runner = atom<FirstRunAskRunner | null>(null)

/** The list's runner while it is mounted. Returns the cleanup. */
export function registerFirstRunAskRunner(runner: FirstRunAskRunner): () => void {
  $runner.set(runner)

  return () => {
    if ($runner.get() === runner) {
      $runner.set(null)
    }
  }
}

/** How long Sure waits for the list to come back after it moved (the welcome card closing), before it settles. */
export const FIRST_RUN_RUNNER_WAIT_MS = 5_000

function currentRunner(waitMs: number, requireReady = false): Promise<FirstRunAskRunner | null> {
  const now = $runner.get()

  if (now && (!requireReady || now.ready?.() !== false)) {
    return Promise.resolve(now)
  }

  return new Promise(resolve => {
    const timer = setTimeout(() => {
      stop()
      resolve(requireReady ? $runner.get() : null)
    }, waitMs)

    const stop = $runner.listen(next => {
      if (next && (!requireReady || next.ready?.() !== false)) {
        clearTimeout(timer)
        stop()
        resolve(next)
      }
    })
  })
}

/** Ends a run in `phase`, dropping the progress line's steps. */
function settleAsk(phase: FirstRunAskPhase): void {
  const { autoPass, choosing, connectedGates, ran } = $firstRunAsk.get()

  $firstRunAsk.set({ phase, ran, connectedGates, choosing, autoPass })
}

/** Pure: the step after `from` that is still pending (Google last), for the progress line. */
export function firstRunNextStep(from: number, pending: readonly FirstRunSureStep[]): FirstRunSureStep | undefined {
  return FIRST_RUN_SURE_ORDER.slice(from + 1).find(step => pending.includes(step)) ?? (pending.includes('google') ? 'google' : undefined)
}

/**
 * Sure: every pending step in order, each settling before the next starts, then Google as one tap (or done). A step the person
 * denies, skips or leaves settles quietly and the next one runs.
 */
export async function runFirstRunSure(
  waitMs = FIRST_RUN_RUNNER_WAIT_MS,
  options?: { work?: FirstRunAccountConsentBridge }
): Promise<void> {
  if ($firstRunAsk.get().phase !== 'ask') {
    return
  }

  const current = captureFirstRunAccount()
  const waitedForReady = new WeakSet<FirstRunAskRunner>()
  $firstRunAsk.set({ ...$firstRunAsk.get(), phase: 'running', choosing: false })

  for (const [index, step] of FIRST_RUN_SURE_ORDER.entries()) {
    const existing = $runner.get()
    const runner = await currentRunner(waitMs, !existing || !waitedForReady.has(existing))

    if (!current()) {return}
    if (!runner) {
      break
    }
    if (runner.ready?.() === false) {
      waitedForReady.add(runner)
    }

    const pending = runner.pending()

    if (!pending.includes(step)) {
      continue
    }

    const state = $firstRunAsk.get()
    $firstRunAsk.set({ ...state, step, next: firstRunNextStep(index, pending), ran: [...state.ran, step] })
    await runner.run(step).catch(() => undefined)
    if (!current()) {return}
  }

  const runner = await currentRunner(waitMs)
  if (!current()) {return}

  const hasConnectedPlans =
    runner?.hasConnectedPlans?.() ??
    ($firstRunHasConnectedPlans.get() || $firstRunAccountHasConnectedPlans.get())

  if (hasConnectedPlans) {
    await grantFirstRunWorkAccountConsentIfNeeded(options?.work, current)
    if (!current()) {return}
  }

  // Everything may have connected automatically: Sure is then the yes for learning on it.
  await runner?.admitLearning().catch(() => undefined)

  if (current()) {settleAsk(runner?.pending().includes('google') ? 'google' : 'done')}
}

/** The one tap for Google's browser sign-in, last. */
export async function runFirstRunGoogle(waitMs = FIRST_RUN_RUNNER_WAIT_MS): Promise<void> {
  if ($firstRunAsk.get().phase !== 'google') {
    return
  }

  const current = captureFirstRunAccount()
  const { autoPass, choosing, connectedGates, ran } = $firstRunAsk.get()
  $firstRunAsk.set({ phase: 'running', step: 'google', ran: ran.includes('google') ? ran : [...ran, 'google'], connectedGates, choosing, autoPass })

  const runner = await currentRunner(waitMs)
  if (!current()) {return}
  await runner?.run('google').catch(() => undefined)
  if (current()) {
    const latest = $runner.get() ?? runner
    settleAsk(!latest || latest.pending().includes('google') ? 'google' : 'done')
  }
}

/** Consent can finish after the browser has returned and the Google tap is available again. */
export function confirmFirstRunGoogle(): void {
  if ($firstRunAsk.get().phase === 'google') {settleAsk('done')}
}

/** Not now, from the ask or from the Google tap. Nothing else is asked; the way back stays one tap away. */
export async function firstRunNotNow(waitMs = FIRST_RUN_RUNNER_WAIT_MS): Promise<void> {
  const { phase } = $firstRunAsk.get()

  if (phase === 'google') {
    $firstRunAsk.set({ ...$firstRunAsk.get(), phase: 'done' })

    return
  }

  if (phase !== 'ask') {
    return
  }

  const current = captureFirstRunAccount()
  $firstRunAsk.set({ ...$firstRunAsk.get(), phase: 'later', choosing: false })
  const runner = await currentRunner(waitMs)
  if (current()) {await runner?.notNow().catch(() => undefined)}
}

/** Choose what to connect: the full list, row by row, in place of the ask row. */
export function firstRunChoose(): void {
  $firstRunAsk.set({ ...$firstRunAsk.get(), choosing: true })
}

export function runFirstRunAutoPass(
  googleReady: () => boolean,
  connect: (onlyGoogle: boolean) => Promise<void>
): Promise<void> | undefined {
  const { phase, autoPass } = $firstRunAsk.get()
  const canConnect = phase === 'ask' || phase === 'running'
  const initial = autoPass === 'new' && canConnect
  const readyAtStart = googleReady()
  const onlyGoogle = autoPass === 'waiting-for-google' && readyAtStart && canConnect
  if (!initial && !onlyGoogle) {return}

  const current = captureFirstRunAccount()
  $firstRunAsk.set({ ...$firstRunAsk.get(), autoPass: 'running' })
  return connect(onlyGoogle).finally(() => {
    if (!current()) {return}
    $firstRunAsk.set({ ...$firstRunAsk.get(), autoPass: readyAtStart ? 'done' : 'waiting-for-google' })
    if (!readyAtStart && googleReady()) {return runFirstRunAutoPass(googleReady, connect)}
  })
}

/** Pure: the ask holds other first-chat notices until it is answered. */
export function firstRunAskOpen(state: FirstRunAskState): boolean {
  return !state.choosing && (state.phase === 'ask' || state.phase === 'running' || state.phase === 'google')
}

export function resetFirstRunAsk(): void {
  $firstRunAccountVersion.set($firstRunAccountVersion.get() + 1)
  $runner.set(null)
  $firstRunListOpen.set(false)
  $firstRunHasConnectedPlans.set(false)
  $firstRunLocalConnectedPlans.set([])
  $firstRunAccountHasConnectedPlans.set(false)
  $firstRunAccountConnectedPlans.set([])
  $firstRunAsk.set(ASK_START)
}
