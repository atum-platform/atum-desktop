import { atom, computed } from 'nanostores'

import type { WorkSettingsOrigin } from '@/matrix/settings-requests'

import type { AccountPlan } from '../../../shared/account-connections'
import type { FirstRunPick } from '../../../shared/first-run-pick'
import type { MatrixWorkProjection, WorkAccountConsentRecord } from '../../../shared/matrix-work'

/**
 * Lightweight nanostore atoms shared between eager shell chrome (`app.tsx`, `work/store.ts`,
 * `useFirstRunAutoPick`, `FirstRunGreetingSender`) and the heavier lazy-loaded connection stores
 * (`store.ts`, `first-run-store.ts`, `first-run-controller.ts`). Keeping these atoms in a
 * zero-Zod, zero-IPC module allows personal chat boot to defer connection store code until
 * post-mount effects run.
 */

export interface AccountConnectRequest {
  plan: AccountPlan
  mode?: 'connect' | 'allow'
  reconnect?: true
  skipConsentGrant?: boolean
  origin?: WorkSettingsOrigin
}

export interface AccountConnectProgress {
  plan: AccountPlan
  phase: 'signing_in' | 'done' | 'failed'
  reconnect?: true
  /** Only on failure. A retry must preserve the original scope and sign-in-only intent. */
  retry?: AccountConnectRequest
}

export const $accountConnect = atom<AccountConnectRequest | null>(null)
export const $accountConnectProgress = atom<AccountConnectProgress | null>(null)

export type FirstRunAskPhase = 'ask' | 'done' | 'later'

export interface FirstRunAskState {
  phase: FirstRunAskPhase
  connectedGates: readonly string[]
  autoPass: 'new' | 'running' | 'waiting-for-google' | 'done'
  /** Not now on the AI-plan opt-in: this account is not asked again here, however often the block is drawn. */
  aiPlansRefused: boolean
}

export const FIRST_RUN_ASK_START: FirstRunAskState = { phase: 'ask', connectedGates: [], autoPass: 'new', aiPlansRefused: false }

export const $firstRunAsk = atom<FirstRunAskState>(FIRST_RUN_ASK_START)
export const $firstRunAccountVersion = atom(0)
export const $firstRunListOpen = atom(false)

/** A prompt can outlive its window. Only its original account may take the next step. */
export function captureFirstRunAccount(): () => boolean {
  const version = $firstRunAccountVersion.get()

  return () => $firstRunAccountVersion.get() === version
}

export function firstRunAskOpen(state: FirstRunAskState): boolean {
  return state.phase === 'ask'
}

export function firstRunHoldsNotices(input: { firstRunHere: boolean; listOpen: boolean; askOpen?: boolean }): boolean {
  return input.firstRunHere || input.listOpen || Boolean(input.askOpen)
}

export type WorkAccountConsentStatus = 'idle' | 'loading' | 'ready' | 'error'

export interface WorkAccountConsentState {
  status: WorkAccountConsentStatus
  record: WorkAccountConsentRecord | null
  error: string | null
}

export const INITIAL_WORK_ACCOUNT_CONSENT: WorkAccountConsentState = {
  status: 'idle',
  record: null,
  error: null
}

export const $workAccountConsent = atom<WorkAccountConsentState>(INITIAL_WORK_ACCOUNT_CONSENT)

// A consent tap must capture its account before the first lazy import or IPC.
export let workAccountConsentEpoch = 0

export function advanceWorkAccountConsentEpoch(): void {
  workAccountConsentEpoch += 1
}

export function workPlanKey(work: MatrixWorkProjection | null | undefined): string {
  return `${work?.view ?? ''}:${work?.plansReady ?? ''}:${work?.planStatusRevision ?? 0}`
}

export const $firstRunDecision = atom<{ pick: FirstRunPick; workKey: string } | undefined>(undefined)
export const $firstRunPick = computed($firstRunDecision, decision => decision?.pick)
export const $firstRunAutoEnabled = atom<boolean>(true)
export const $firstRunRepick = atom(0)

let boundFirstRunAccount: string | null = null

/**
 * Synchronously binds the active account in `useLayoutEffect` so `$firstRunAccountVersion`
 * and `$firstRunAsk` / `$firstRunDecision` reset BEFORE `FirstRunGreetingSender`'s passive
 * `useEffect` fires, preventing duplicate greeting sends when `first-run-store.ts` finishes
 * lazy-loading later. Returns true if the account changed.
 */
export function bindFirstRunAccountSync(next: string | null): boolean {
  if (next === boundFirstRunAccount) {
    return false
  }

  boundFirstRunAccount = next
  $firstRunAccountVersion.set($firstRunAccountVersion.get() + 1)
  $firstRunListOpen.set(false)
  $firstRunAsk.set(FIRST_RUN_ASK_START)
  $firstRunDecision.set(undefined)

  return true
}

/** Tests only: resets the synchronous account-binding marker alongside first-run atoms. */
export function resetFirstRunAccountAtomState(): void {
  boundFirstRunAccount = null
  $firstRunAccountVersion.set($firstRunAccountVersion.get() + 1)
  $firstRunListOpen.set(false)
  $firstRunAsk.set(FIRST_RUN_ASK_START)
  $firstRunDecision.set(undefined)
}
