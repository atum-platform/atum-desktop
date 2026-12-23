import { atom } from 'nanostores'

import { $workActive, setWorkActive } from '@/app/work/store'
import type { MatrixSettingsPane } from '@/matrix/settings-index'
import { startWorkSettingsTrip, type WorkSettingsOrigin, workSettingsOrigin } from '@/matrix/settings-requests'

import type { AccountConnectionsView, AccountPlan } from '../../../shared/account-connections'
import { parseAccountConnectionsView } from '../../../shared/account-connections'
import { type MatrixWorkBridge, parseWorkAccountConsentRecord } from '../../../shared/matrix-work'
import type { WorkRelayPlan } from '../../../shared/matrix-work-relay'

import { accountPlanRow } from './view'
import {
  $workAccountConsent,
  beginWorkAccountConsentRead,
  captureWorkAccountConsentEpoch,
  type CompletePendingRelayBridge,
  type CompletePendingRelayResult,
  completePendingRelaySelection,
  grantWorkAccountConsent,
  hasWorkAccountConsentWriteSince,
  noteWorkAccountConsentMutation,
  type PauseWorkPlanBridge,
  pauseWorkPlanConsent,
  recordWorkAccountConsentError,
  refreshWorkAccountConsent,
  resetWorkAccountConsent,
  revokeWorkAccountConsent,
  syncWorkAccountConsentRecord,
  type WorkAccountConsentBridge,
  type WorkAccountConsentReadToken,
  type WorkAccountConsentState,
  type WorkAccountConsentStatus
} from './work-account-consent'

export {
  $workAccountConsent,
  beginWorkAccountConsentRead,
  captureWorkAccountConsentEpoch,
  type CompletePendingRelayBridge,
  type CompletePendingRelayResult,
  completePendingRelaySelection,
  grantWorkAccountConsent,
  hasWorkAccountConsentWriteSince,
  noteWorkAccountConsentMutation,
  type PauseWorkPlanBridge,
  pauseWorkPlanConsent,
  recordWorkAccountConsentError,
  refreshWorkAccountConsent,
  resetWorkAccountConsent,
  revokeWorkAccountConsent,
  syncWorkAccountConsentRecord,
  type WorkAccountConsentBridge,
  type WorkAccountConsentReadToken,
  type WorkAccountConsentState,
  type WorkAccountConsentStatus
}

/** The account's connections, one read for every feature. `undefined`: not read yet; `null`: nothing could answer here. */
export const $accountConnections = atom<AccountConnectionsView | null | undefined>(undefined)

/**
 * The one connect sheet, open for one plan. `allow`: the plan is connected already and only the account's consent is missing (the
 * same sheet, its one sentence is the whole step).
 */
export interface AccountConnectRequest {
  plan: AccountPlan
  mode?: 'connect' | 'allow'
  /** The plan was connected before and its sign-in expired: the sheet says "Sign in again with {Plan}". The steps are the same. */
  reconnect?: true
  /**
   * True when signing in should NOT grant or modify account-level Work consent (e.g., an already-on
   * skipped sheet or an undisclosed onboarding plan row).
   */
  skipConsentGrant?: boolean
  /**
   * Where Back returns once T3's provider page closes (REQ-SETTINGS-STREAMLINE-01 S3), captured by the opener before the sheet is
   * dismissed or Work is shown. Absent (onboarding, Work's own title bar): no trip starts and nothing is restored.
   */
  origin?: WorkSettingsOrigin
}

export const $accountConnect = atom<AccountConnectRequest | null>(null)
/** After Continue: what the Work title band says until the plan is connected on this Mac. */
export interface AccountConnectProgress {
  plan: AccountPlan
  phase: 'signing_in' | 'done' | 'failed'
  reconnect?: true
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

/** An opener's origin, read now: before it dismisses its own sheet or shows Work (S3). */
export function accountConnectOrigin(pane: MatrixSettingsPane | null): WorkSettingsOrigin {
  return workSettingsOrigin(pane, $workActive.get())
}

/** Every Connect in Atum lands here: Settings, the picker's rail and its greyed rows, the assistant card, onboarding. */
export function openAccountConnect(
  plan: AccountPlan,
  mode: AccountConnectRequest['mode'] = 'connect',
  options?: { skipConsentGrant?: boolean; reconnect?: boolean; origin?: WorkSettingsOrigin }
): void {
  $accountConnect.set({
    plan,
    mode,
    ...(options?.reconnect ? { reconnect: true } : {}),
    ...(options?.skipConsentGrant ? { skipConsentGrant: true } : {}),
    ...(options?.origin ? { origin: options.origin } : {})
  })
}

export function closeAccountConnect(): void {
  $accountConnect.set(null)
}

/**
 * Grant account-level once-and-done Work consent (`setAccountConsent`) across all connected plans,
 * active Macs, and eligible assistants. When resuming a single paused plan on an already-`on`
 * account, preserves the owner's existing `alsoWhenScheduled` setting instead of silently expanding
 * chats-only accounts. Falls back to the legacy per-plan consent path only when running against an
 * older bridge without `setAccountConsent`.
 */
export async function grantAccountPlanUse(
  bridge: Pick<ConnectionsBridge, 'readPlanConsent' | 'setPlanConsent'> &
    Partial<Pick<MatrixWorkBridge, 'readAccountConsent' | 'setAccountConsent'>>,
  plan: WorkRelayPlan,
  knownConsent?: Awaited<ReturnType<ConnectionsBridge['readPlanConsent']>>,
  current?: () => boolean,
  propagateErrors = false
): Promise<boolean> {
  try {
    if (bridge.setAccountConsent) {
      if (current && !current()) {return false}

      const owner = ownerGeneration
      const epoch = captureWorkAccountConsentEpoch()
      const existing = $workAccountConsent.get().record
      const paused = Boolean(existing?.state === 'on' && existing.pausedPlans.includes(plan))

      if (paused) {
        const record = await grantWorkAccountConsent(
          { alsoWhenScheduled: existing!.alsoWhenScheduled, resumePlan: plan },
          bridge
        )

        if (owner !== ownerGeneration || (current && !current())) {return false}

        return record.state === 'on' && !record.pausedPlans.includes(plan)
      }

      const raw = await bridge.setAccountConsent({ alsoWhenScheduled: true })

      if (owner !== ownerGeneration || (current && !current())) {return false}

      const parsed = parseWorkAccountConsentRecord(raw)

      if (parsed?.state === 'on' && !parsed.pausedPlans.includes(plan)) {
        const reconciled = syncWorkAccountConsentRecord(parsed, { epoch, isWrite: true })

        return reconciled !== null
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
let attemptDeadline: ReturnType<typeof setTimeout> | undefined

function cancelAttempt(): void {
  attempt++
  clearTimeout(progressTimer)
  clearTimeout(attemptDeadline)
}

/** A poll re-stamps this Mac's observedAt even for cached data. Only the plan itself can prove recovery. */
function connectionState(view: AccountConnectionsView, plan: AccountPlan) {
  const row = accountPlanRow(view, plan)

  if (!row.here || row.state !== 'connected') {return 'disconnected'}

  return row.models.length ? 'ready' : 'empty'
}

export interface ContinueAccountConnectOptions {
  /**
   * True when the consent sheet was skipped because account consent was already `on` and this plan
   * was not paused: sign-in completes WITHOUT calling `setAccountConsent` / `grantAccountPlanUse`
   * so chats-only accounts are never expanded and a mid-sign-in revoke is never undone.
   */
  skipConsentGrant?: boolean
  /**
   * Account consent revision the user confirmed on the Connect sheet (when known). If a newer
   * revoke landed while the user was completing sign-in, the grant is skipped rather than undoing it.
   */
  acceptedConsentRevision?: number | null
}

/**
 * Sign-in-only completion path when the Connect sheet was skipped (consent already `on` and plan
 * not paused). Opens T3's sign-in screen and polls until connected here without touching consent.
 */
export function completeAccountSignInOnly(
  plan: AccountPlan,
  bridge: ConnectionsBridge | undefined = workBridge(),
  origin?: WorkSettingsOrigin,
  reconnect?: boolean
): Promise<void> {
  return continueAccountConnect(
    { plan, mode: 'connect', ...(origin ? { origin } : {}), ...(reconnect ? { reconnect: true } : {}) },
    bridge,
    { skipConsentGrant: true }
  )
}

/**
 * Continue on the sheet. `allow`: record the consent and finish. `connect`: show Work on T3's own sign-in screen for the plan (the
 * maker's own page; Atum never sees the login), then follow the account read until this Mac reports the plan connected.
 */
export async function continueAccountConnect(
  request: AccountConnectRequest,
  bridge: ConnectionsBridge | undefined = workBridge(),
  options: ContinueAccountConnectOptions = {}
): Promise<void> {
  closeAccountConnect()
  cancelAttempt()
  const id = attempt
  const current = () => id === attempt

  if (!bridge) {
    return
  }

  const epoch = captureWorkAccountConsentEpoch()
  const stale = () => !current() || epoch !== captureWorkAccountConsentEpoch()
  const skipConsentGrant = options.skipConsentGrant === true || request.skipConsentGrant === true
  const initialAcceptedRevision =
    options.acceptedConsentRevision !== undefined
      ? options.acceptedConsentRevision
      : ($workAccountConsent.get().record?.revision ?? null)

  // Capture the tap-time revision from the server if the sheet opened before `$workAccountConsent` loaded.
  const baselineRead =
    !skipConsentGrant && initialAcceptedRevision === null && request.mode !== 'allow' && bridge.readAccountConsent
      ? beginWorkAccountConsentRead()
      : undefined

  type BaselineConsentResult =
    | { status: 'accepted'; revision: number }
    | { status: 'stale' }
    | { status: 'unavailable' }

  const baselineConsentRead: Promise<BaselineConsentResult> | undefined =
    baselineRead && bridge.readAccountConsent
      ? bridge.readAccountConsent().then(
          raw => {
            const parsed = parseWorkAccountConsentRecord(raw)

            if (!parsed) {return { status: 'unavailable' }}

            const accepted = syncWorkAccountConsentRecord(parsed, {
              epoch: baselineRead.epoch,
              isWrite: false,
              readSeq: baselineRead.readSeq
            })

            // Never adopt a newer store record (e.g., a post-tap revoke) as the tap-time baseline revision.
            if (!accepted) {
              return { status: 'stale' }
            }

            return { status: 'accepted', revision: accepted.revision }
          },
          () => ({ status: 'unavailable' })
        )
      : undefined

  const finishGrant = async () => {
    if (skipConsentGrant) {
      if (!stale()) {finish(request.plan, 'done')}

      return
    }

    // Verify the latest server consent state before writing so an already-on chats-only account is
    // never expanded and an explicit mid-sign-in revoke (even against a stale read) is never undone.
    if (bridge.readAccountConsent && bridge.setAccountConsent) {
      try {
        const baseline = baselineConsentRead ? await baselineConsentRead : null

        if (stale()) {return}

        // If the tap-time baseline read was rejected as stale or a consent write/revoke landed after
        // the tap, treat it as a post-tap state change rather than adopting the new revision.
        const postTapChange =
          baseline?.status === 'stale' ||
          (baselineRead !== undefined && hasWorkAccountConsentWriteSince(baselineRead.epoch, baselineRead.readSeq))

        if (postTapChange) {
          const latest = epoch === captureWorkAccountConsentEpoch() ? $workAccountConsent.get().record : null

          if (
            latest &&
            ((latest.state === 'off' && latest.revokedAt !== undefined) ||
              (latest.state === 'on' && !latest.pausedPlans.includes(request.plan)))
          ) {
            finish(request.plan, 'done')

            return
          }

          finish(request.plan, 'failed')

          return
        }

        const acceptedRevision = initialAcceptedRevision ?? (baseline?.status === 'accepted' ? baseline.revision : null)
        const freshRead = beginWorkAccountConsentRead()
        const rawFresh = await bridge.readAccountConsent()

        if (stale()) {return}

        const fresh = parseWorkAccountConsentRecord(rawFresh)

        if (!fresh) {
          recordWorkAccountConsentError('work_consent_bad_reply', epoch)
          finish(request.plan, 'failed')

          return
        }

        const accepted = syncWorkAccountConsentRecord(fresh, {
          epoch,
          isWrite: false,
          readSeq: freshRead.readSeq
        })
        const effective = accepted ?? (epoch === captureWorkAccountConsentEpoch() ? $workAccountConsent.get().record : null)

        if (!effective) {
          finish(request.plan, 'failed')

          return
        }

        // Already covered (e.g., enabled on another device or chats-only): never overwrite/expand.
        if (effective.state === 'on' && !effective.pausedPlans.includes(request.plan)) {
          finish(request.plan, 'done')

          return
        }

        // Explicitly revoked AFTER the user clicked Continue (or a concurrent revoke rejected our
        // stale read): honor the newer revoke and never overwrite it!
        if (
          effective.state === 'off' &&
          effective.revokedAt !== undefined &&
          (accepted === null || (acceptedRevision !== null && effective.revision !== acceptedRevision))
        ) {
          finish(request.plan, 'done')

          return
        }

        // If our fresh read was rejected as stale and the store isn't holding a live paused-plan
        // account we can safely resume, fail closed rather than writing on a stale read.
        if (accepted === null && !(effective.state === 'on' && effective.pausedPlans.includes(request.plan))) {
          finish(request.plan, 'failed')

          return
        }

        // Re-verify right before invoking `grantAccountPlanUse` in case a newer write landed.
        if (stale()) {return}

        const beforeWrite = $workAccountConsent.get().record

        if (beforeWrite) {
          if (beforeWrite.state === 'on' && !beforeWrite.pausedPlans.includes(request.plan)) {
            finish(request.plan, 'done')

            return
          }

          if (
            beforeWrite.state === 'off' &&
            beforeWrite.revokedAt !== undefined &&
            (acceptedRevision === null
              ? hasWorkAccountConsentWriteSince(epoch, freshRead.readSeq)
              : beforeWrite.revision !== acceptedRevision)
          ) {
            finish(request.plan, 'done')

            return
          }
        }
      } catch (error) {
        if (!stale()) {
          recordWorkAccountConsentError(error, epoch)
          finish(request.plan, 'failed')
        }

        return
      }
    }

    const granted = await grantAccountPlanUse(bridge, request.plan, undefined, () => !stale())
    if (!stale()) {finish(request.plan, granted ? 'done' : 'failed')}
  }

  if (request.mode === 'allow') {
    await finishGrant()

    return
  }

  const initial = $accountConnections.get()
  let previous = initial ? connectionState(initial, request.plan) : undefined

  $accountConnectProgress.set({ plan: request.plan, phase: 'signing_in', ...(request.reconnect ? { reconnect: true } : {}) })
  // Bound navigation, a stalled bridge read and the consent step as well as the time between polls.
  attemptDeadline = setTimeout(() => {
    if (!current()) {return}
    cancelAttempt()
    finish(request.plan, 'failed')
  }, ACCOUNT_CONNECT_WAIT_MS)
  setWorkActive(true)
  // A trip only when the opener gave its origin, so the picker, onboarding and Work's title bar never "return" to a Settings
  // section the person did not come from.
  const trip = request.origin ? startWorkSettingsTrip(request.origin.workBefore, request.origin.returnTo) : undefined

  try {
    await (trip === undefined ? bridge.openPlanConnect(request.plan) : bridge.openPlanConnect(request.plan, trip))
  } catch {
    if (current()) {finish(request.plan, 'failed')}

    return
  }

  if (!current()) {return}
  const check = async () => {
    const cached = $accountConnections.get()
    const view = await loadAccountConnections(bridge)

    if (!current()) {
      return
    }

    // Failed reads retain the previous object. A reconnect needs a new local connection or
    // an empty catalog becoming usable, never another copy of the pre-click connected row.
    if (view && view !== cached) {
      const state = connectionState(view, request.plan)
      const recovered = state === 'ready' && (previous === 'disconnected' || previous === 'empty')

      if (request.reconnect ? recovered : state !== 'disconnected') {
        await finishGrant()

        return
      }

      previous = state
    }

    progressTimer = setTimeout(() => void check(), ACCOUNT_CONNECT_POLL_MS)
  }

  void check()
}

function finish(plan: AccountPlan, phase: 'done' | 'failed'): void {
  clearTimeout(attemptDeadline)
  const retry = phase === 'failed' && $accountConnectProgress.get()?.reconnect
  $accountConnectProgress.set({ plan, phase, ...(retry ? { reconnect: true } : {}) })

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
