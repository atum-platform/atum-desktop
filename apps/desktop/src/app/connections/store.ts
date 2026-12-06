import { atom } from 'nanostores'

import { setWorkActive } from '@/app/work/store'

import type { AccountConnectionsView, AccountPlan } from '../../../shared/account-connections'
import { parseAccountConnectionsView } from '../../../shared/account-connections'
import { type MatrixWorkBridge, parseWorkAccountConsentRecord } from '../../../shared/matrix-work'
import type { WorkRelayPlan } from '../../../shared/matrix-work-relay'

import { hasConnectedAccountPlan, setFirstRunAccountHasConnectedPlans } from './first-run-controller'
import { accountPlanRow } from './view'
import {
  $workAccountConsent,
  grantWorkAccountConsent,
  refreshWorkAccountConsent,
  resetWorkAccountConsent,
  revokeWorkAccountConsent,
  syncWorkAccountConsentRecord,
  type WorkAccountConsentBridge,
  type WorkAccountConsentState,
  type WorkAccountConsentStatus
} from './work-account-consent'

export {
  $workAccountConsent,
  grantWorkAccountConsent,
  refreshWorkAccountConsent,
  resetWorkAccountConsent,
  revokeWorkAccountConsent,
  syncWorkAccountConsentRecord,
  type WorkAccountConsentBridge,
  type WorkAccountConsentState,
  type WorkAccountConsentStatus
}

/** The account's connections, one read for every feature. `undefined`: not read yet; `null`: nothing could answer here. */
export const $accountConnections = atom<AccountConnectionsView | null | undefined>(undefined)

$accountConnections.listen(view => {
  setFirstRunAccountHasConnectedPlans(hasConnectedAccountPlan(view))
})

/**
 * The one connect sheet, open for one plan. `allow`: the plan is connected already and only the account's consent is missing (the
 * same sheet, its one sentence is the whole step).
 */
export interface AccountConnectRequest {
  plan: AccountPlan
  mode?: 'connect' | 'allow'
}

export const $accountConnect = atom<AccountConnectRequest | null>(null)
/** After Continue: what the Work title band says until the plan is connected on this Mac. */
export interface AccountConnectProgress {
  plan: AccountPlan
  phase: 'signing_in' | 'done' | 'failed'
}

export const $accountConnectProgress = atom<AccountConnectProgress | null>(null)

export type ConnectionsBridge = Pick<MatrixWorkBridge, 'openPlanConnect' | 'readPlanConsent' | 'setPlanConsent'> &
  Partial<Pick<MatrixWorkBridge, 'readConnections'>> &
  WorkAccountConsentBridge

function workBridge(): ConnectionsBridge | undefined {
  return typeof window === 'undefined' ? undefined : window.atumMatrix?.work
}

let ownerGeneration = 0
let reading: Promise<AccountConnectionsView | null> | undefined

/** Read the account's connections once (concurrent callers share it). A failed read keeps the last good one. */
export function loadAccountConnections(bridge: Partial<Pick<MatrixWorkBridge, 'readConnections'>> | undefined = workBridge()) {
  if (!bridge?.readConnections) {
    if ($accountConnections.get() === undefined) {
      $accountConnections.set(null)
    }

    return Promise.resolve($accountConnections.get() ?? null)
  }

  const owner = ownerGeneration
  reading ??= bridge
    .readConnections()
    .then(
      value => {
        if (owner !== ownerGeneration) {return null}
        const view = value === null ? null : parseAccountConnectionsView(value)

        if (view || $accountConnections.get() === undefined) {
          $accountConnections.set(view)
        }

        return $accountConnections.get() ?? null
      },
      () => {
        if (owner !== ownerGeneration) {return null}
        if ($accountConnections.get() === undefined) {
          $accountConnections.set(null)
        }

        return $accountConnections.get() ?? null
      }
    )
    .finally(() => {
      if (owner === ownerGeneration) {reading = undefined}
    })

  return reading
}

/** Every Connect in Atum lands here: Settings, the picker's rail and its greyed rows, the assistant card, onboarding. */
export function openAccountConnect(plan: AccountPlan, mode: AccountConnectRequest['mode'] = 'connect'): void {
  $accountConnect.set({ plan, mode })
}

export function closeAccountConnect(): void {
  $accountConnect.set(null)
}

/**
 * Grant account-level once-and-done Work consent (`setAccountConsent({ alsoWhenScheduled: true })`)
 * across all connected plans, active Macs, and eligible assistants. Falls back to the legacy
 * per-plan consent path only when running against an older bridge without `setAccountConsent`.
 */
export async function grantAccountPlanUse(
  bridge: Pick<ConnectionsBridge, 'readPlanConsent' | 'setPlanConsent'> &
    Partial<Pick<MatrixWorkBridge, 'setAccountConsent'>>,
  plan: WorkRelayPlan,
  knownConsent?: Awaited<ReturnType<ConnectionsBridge['readPlanConsent']>>,
  current?: () => boolean,
  propagateErrors = false
): Promise<boolean> {
  try {
    if (bridge.setAccountConsent) {
      if (current && !current()) {return false}

      const owner = ownerGeneration
      const paused = $workAccountConsent.get().record?.pausedPlans.includes(plan)
      const raw = await bridge.setAccountConsent(
        paused ? { alsoWhenScheduled: true, resumePlan: plan } : { alsoWhenScheduled: true }
      )

      if (owner !== ownerGeneration || (current && !current())) {return false}

      const parsed = parseWorkAccountConsentRecord(raw)

      if (parsed?.state === 'on') {
        $workAccountConsent.set({ status: 'ready', record: parsed, error: null })

        return true
      }

      return false
    }

    const consent = knownConsent ?? await bridge.readPlanConsent(plan)

    if (current && !current()) {return false}

    // Reader-first rollout: retain the server's all-owner scope without sending "all" yet.
    if (consent.state === 'on' && consent.allOwnerAgents) {
      return true
    }

    const thisMac = consent.macs.find(mac => mac.thisMac)
    const agents = [...new Set([...(consent.state === 'on' ? consent.agents : []), ...consent.eligible])]

    if (!thisMac || agents.length === 0) {
      return false
    }

    const macs = [...new Set([...(consent.state === 'on' ? consent.macs.filter(mac => mac.named).map(mac => mac.id) : []), thisMac.id])]

    const receipt = await bridge.setPlanConsent({ agents, macs, alsoWhenScheduled: plan !== 'opencode-go' }, plan)

    return receipt.state === 'on' && (current?.() ?? true)
  } catch (error) {
    if (propagateErrors) {throw error}

    return false
  }
}

export const ACCOUNT_CONNECT_POLL_MS = 3_000
export const ACCOUNT_CONNECT_WAIT_MS = 10 * 60_000
export const ACCOUNT_CONNECT_DONE_MS = 2_500

let attempt = 0
let progressTimer: ReturnType<typeof setTimeout> | undefined

function cancelAttempt(): void {
  attempt++
  clearTimeout(progressTimer)
}

function connectedHere(view: AccountConnectionsView | null | undefined, plan: AccountPlan): boolean {
  return accountPlanRow(view, plan).here
}

/**
 * Continue on the sheet. `allow`: record the consent and finish. `connect`: show Work on T3's own sign-in screen for the plan (the
 * maker's own page; Atum never sees the login), then follow the account read until this Mac reports the plan connected.
 */
export async function continueAccountConnect(
  request: AccountConnectRequest,
  bridge: ConnectionsBridge | undefined = workBridge()
): Promise<void> {
  closeAccountConnect()
  cancelAttempt()
  const id = attempt
  const current = () => id === attempt

  if (!bridge) {
    return
  }

  const finishGrant = async () => {
    const granted = await grantAccountPlanUse(bridge, request.plan, undefined, current)
    if (current()) {finish(request.plan, granted ? 'done' : 'failed')}
  }

  if (request.mode === 'allow') {
    await finishGrant()

    return
  }

  $accountConnectProgress.set({ plan: request.plan, phase: 'signing_in' })
  setWorkActive(true)

  try {
    await bridge.openPlanConnect(request.plan)
  } catch {
    if (current()) {finish(request.plan, 'failed')}

    return
  }

  if (!current()) {return}
  const started = Date.now()
  const check = async () => {
    const view = await loadAccountConnections(bridge)

    if (!current()) {
      return
    }

    if (connectedHere(view, request.plan)) {
      await finishGrant()

      return
    }

    if (Date.now() - started >= ACCOUNT_CONNECT_WAIT_MS) {
      finish(request.plan, 'failed')

      return
    }

    progressTimer = setTimeout(() => void check(), ACCOUNT_CONNECT_POLL_MS)
  }

  void check()
}

function finish(plan: AccountPlan, phase: 'done' | 'failed'): void {
  $accountConnectProgress.set({ plan, phase })

  if (phase === 'done') {
    progressTimer = setTimeout(() => {
      const now = $accountConnectProgress.get()

      if (now?.plan === plan && now.phase === 'done') {
        $accountConnectProgress.set(null)
      }
    }, ACCOUNT_CONNECT_DONE_MS)
  }
}

export function dismissAccountConnectProgress(): void {
  cancelAttempt()
  $accountConnectProgress.set(null)
}

/** Drop the departing account’s registry, account consent, pending reads and connection flow. */
export function resetAccountConnections(): void {
  cancelAttempt()
  ownerGeneration++
  reading = undefined
  resetWorkAccountConsent()
  $accountConnections.set(undefined)
  $accountConnect.set(null)
  $accountConnectProgress.set(null)
}
