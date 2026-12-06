import { atom } from 'nanostores'

import {
  type MatrixWorkBridge,
  parseWorkAccountConsentRecord,
  parseWorkAccountConsentSetInput,
  type WorkAccountConsentRecord,
  type WorkAccountConsentSetInput
} from '../../../shared/matrix-work'
import { workConsentReceiptSatisfies } from '../../../shared/matrix-work-consent-ask'
import type { WorkRelayPendingSelection, WorkRelaySelection } from '../../../shared/matrix-work-relay'

export type WorkAccountConsentStatus = 'idle' | 'loading' | 'ready' | 'error'

export interface WorkAccountConsentState {
  status: WorkAccountConsentStatus
  record: WorkAccountConsentRecord | null
  error: string | null
}

const INITIAL_WORK_ACCOUNT_CONSENT: WorkAccountConsentState = {
  status: 'idle',
  record: null,
  error: null
}

/**
 * Account-level once-and-done Work subscription consent state.
 * Strict error-as-empty invariant: load or write errors NEVER fabricate `state: 'off'`;
 * they keep `status: 'error'` and preserve any last confirmed record for the current account.
 */
export const $workAccountConsent = atom<WorkAccountConsentState>(INITIAL_WORK_ACCOUNT_CONSENT)

export type WorkAccountConsentBridge = Partial<
  Pick<MatrixWorkBridge, 'readAccountConsent' | 'setAccountConsent' | 'revokeAccountConsent'>
>

export type CompletePendingRelayBridge = WorkAccountConsentBridge &
  Partial<Pick<MatrixWorkBridge, 'selectRelay'>>

export interface CompletePendingRelayResult {
  record: WorkAccountConsentRecord
  selection: WorkRelaySelection
}

function defaultWorkBridge(): CompletePendingRelayBridge | undefined {
  return typeof window === 'undefined' ? undefined : window.atumMatrix?.work
}

/** Monotonic per-account epoch; bumped on every account switch / sign-out reset. */
let accountEpoch = 0
/** Monotonic mutation sequence within the current account epoch; bumped on every confirmed write. */
let mutationSequence = 0
let accountConsentReading: Promise<WorkAccountConsentRecord | null> | undefined

function consentErrorCode(error: unknown, fallback: string): string {
  if (typeof error === 'string' && error) {
    return error
  }

  return error instanceof Error && error.message ? error.message : fallback
}

/** Capture the active account epoch so async callers can fence late responses after sign-out/switch. */
export function captureWorkAccountConsentEpoch(): number {
  return accountEpoch
}

interface ReconcileOptions {
  /** Account epoch captured when the operation started. Defaults to current epoch. */
  epoch?: number
  /** Mutation sequence captured when a read started; rejects pre-write reads once a newer write lands. */
  readMutationSeq?: number
  /** True for confirmed write receipts (`set`/`revoke`), false for passive reads. */
  isWrite?: boolean
}

type ReconcileResult =
  | { accepted: true; record: WorkAccountConsentRecord }
  | { accepted: false; reason: 'stale_epoch' | 'bad_reply' | 'stale_revision' }

/**
 * Single monotonic reconciliation gate for ALL account-level Work consent reads and write receipts.
 *
 * Guarantees:
 * - Rejects any response from a prior account epoch (account switch / sign-out).
 * - Rejects malformed or invariant-violating payloads fail-closed.
 * - Rejects any response whose `revision < current.revision` (e.g., delayed rev-1 read or delayed
 *   rev-1 grant arriving after a rev-2 revoke).
 * - Rejects an in-flight read started before a confirmed write unless its revision is strictly newer
 *   than the confirmed write's revision.
 * - On equal revision, never lets a stale `'on'` overwrite a confirmed `'off'` revoke.
 */
function reconcileWorkAccountConsentRecord(
  raw: unknown,
  options: ReconcileOptions = {}
): ReconcileResult {
  const epoch = options.epoch ?? accountEpoch

  if (epoch !== accountEpoch) {
    return { accepted: false, reason: 'stale_epoch' }
  }

  const parsed = parseWorkAccountConsentRecord(raw)

  if (!parsed) {
    return { accepted: false, reason: 'bad_reply' }
  }

  const current = $workAccountConsent.get().record

  if (current) {
    if (parsed.revision < current.revision) {
      return { accepted: false, reason: 'stale_revision' }
    }

    if (parsed.revision === current.revision && current.state === 'off' && parsed.state === 'on') {
      return { accepted: false, reason: 'stale_revision' }
    }

    if (
      !options.isWrite &&
      options.readMutationSeq !== undefined &&
      options.readMutationSeq !== mutationSequence &&
      parsed.revision <= current.revision
    ) {
      return { accepted: false, reason: 'stale_revision' }
    }
  } else if (
    !options.isWrite &&
    options.readMutationSeq !== undefined &&
    options.readMutationSeq !== mutationSequence
  ) {
    return { accepted: false, reason: 'stale_revision' }
  }

  if (options.isWrite) {
    mutationSequence += 1
    accountConsentReading = undefined
  }

  $workAccountConsent.set({ status: 'ready', record: parsed, error: null })

  return { accepted: true, record: parsed }
}

/** Record a visible retryable consent error while preserving any last confirmed record for the active account. */
export function recordWorkAccountConsentError(error: unknown, epoch: number = accountEpoch): void {
  if (epoch !== accountEpoch) {
    return
  }

  const latest = $workAccountConsent.get()
  $workAccountConsent.set({
    status: 'error',
    record: latest.record,
    error: consentErrorCode(error, 'work_consent_unavailable')
  })
}

/**
 * Reconcile an externally obtained `WorkAccountConsentRecord` (from a write receipt or read) into
 * the store through the single monotonic gate. Returns the accepted record, or `null` if rejected
 * as stale/invalid.
 */
export function syncWorkAccountConsentRecord(
  record: WorkAccountConsentRecord,
  options: { epoch?: number; isWrite?: boolean } = {}
): WorkAccountConsentRecord | null {
  const result = reconcileWorkAccountConsentRecord(record, {
    epoch: options.epoch,
    isWrite: options.isWrite ?? true
  })

  return result.accepted ? result.record : null
}

/**
 * Read the account-level Work consent record (deduplicating concurrent reads per account generation).
 * Never collapses transport, bridge, or validation errors into `state: 'off'`, and never lets an
 * older in-flight read overwrite a newer confirmed write/revoke.
 */
export function refreshWorkAccountConsent(
  bridge: WorkAccountConsentBridge | undefined = defaultWorkBridge()
): Promise<WorkAccountConsentRecord | null> {
  if (!bridge?.readAccountConsent) {
    recordWorkAccountConsentError('work_consent_unavailable')

    return Promise.resolve(null)
  }

  const epoch = accountEpoch
  const startMutationSeq = mutationSequence
  const previous = $workAccountConsent.get()
  $workAccountConsent.set({ status: 'loading', record: previous.record, error: null })

  const currentRead = (accountConsentReading ??= bridge
    .readAccountConsent()
    .then(
      value => {
        const result = reconcileWorkAccountConsentRecord(value, {
          epoch,
          readMutationSeq: startMutationSeq,
          isWrite: false
        })

        if (result.accepted) {
          return result.record
        }

        if (result.reason === 'bad_reply' && startMutationSeq === mutationSequence) {
          recordWorkAccountConsentError('work_consent_bad_reply', epoch)
        } else if (result.reason === 'stale_revision') {
          // A newer confirmed write/revoke already owns the store; restore its ready record cleanly.
          const latest = $workAccountConsent.get()

          if (epoch === accountEpoch && latest.status === 'loading' && latest.record) {
            $workAccountConsent.set({ status: 'ready', record: latest.record, error: null })
          }

          return latest.record
        }

        return null
      },
      error => {
        if (epoch !== accountEpoch) {
          return null
        }

        // If a newer confirmed write succeeded while this read was failing, never clobber it with error.
        if (startMutationSeq !== mutationSequence) {
          const latest = $workAccountConsent.get()

          if (latest.status === 'loading' && latest.record) {
            $workAccountConsent.set({ status: 'ready', record: latest.record, error: null })
          }

          return latest.record
        }

        recordWorkAccountConsentError(error, epoch)

        return null
      }
    )
    .finally(() => {
      if (epoch === accountEpoch && accountConsentReading === currentRead) {
        accountConsentReading = undefined
      }
    }))

  return currentRead
}

/**
 * Grant or update account-level once-and-done Work consent.
 * Routes the receipt through monotonic reconciliation; preserves last known record on error.
 */
export async function grantWorkAccountConsent(
  input: WorkAccountConsentSetInput = { alsoWhenScheduled: true },
  bridge: WorkAccountConsentBridge | undefined = defaultWorkBridge()
): Promise<WorkAccountConsentRecord> {
  const validated = parseWorkAccountConsentSetInput(input)

  if (!validated) {
    throw new Error('work_consent_input_invalid')
  }

  const epoch = accountEpoch

  if (!bridge?.setAccountConsent) {
    recordWorkAccountConsentError('work_consent_unavailable', epoch)
    throw new Error('work_consent_unavailable')
  }

  try {
    const raw = await bridge.setAccountConsent(validated)

    if (epoch !== accountEpoch) {
      throw new Error('work_account_changed')
    }

    const parsed = parseWorkAccountConsentRecord(raw)

    if (!parsed || parsed.state !== 'on') {
      recordWorkAccountConsentError('work_consent_not_confirmed', epoch)
      throw new Error('work_consent_not_confirmed')
    }

    const reconciled = reconcileWorkAccountConsentRecord(parsed, { epoch, isWrite: true })

    if (!reconciled.accepted) {
      if (reconciled.reason === 'stale_epoch') {
        throw new Error('work_account_changed')
      }

      throw new Error('work_consent_stale')
    }

    return reconciled.record
  } catch (error) {
    if (
      epoch === accountEpoch &&
      !(error instanceof Error && (error.message === 'work_account_changed' || error.message === 'work_consent_stale'))
    ) {
      recordWorkAccountConsentError(error, epoch)
    }

    throw error
  }
}

/**
 * Revoke account-level Work consent across all Macs and plans.
 * Routes the receipt through monotonic reconciliation; preserves last known record on error.
 */
export async function revokeWorkAccountConsent(
  bridge: WorkAccountConsentBridge | undefined = defaultWorkBridge()
): Promise<WorkAccountConsentRecord> {
  const epoch = accountEpoch

  if (!bridge?.revokeAccountConsent) {
    recordWorkAccountConsentError('work_consent_unavailable', epoch)
    throw new Error('work_consent_unavailable')
  }

  try {
    const raw = await bridge.revokeAccountConsent()

    if (epoch !== accountEpoch) {
      throw new Error('work_account_changed')
    }

    const parsed = parseWorkAccountConsentRecord(raw)

    if (!parsed || parsed.state !== 'off') {
      recordWorkAccountConsentError('work_consent_not_confirmed', epoch)
      throw new Error('work_consent_not_confirmed')
    }

    const reconciled = reconcileWorkAccountConsentRecord(parsed, { epoch, isWrite: true })

    if (!reconciled.accepted) {
      if (reconciled.reason === 'stale_epoch') {
        throw new Error('work_account_changed')
      }

      throw new Error('work_consent_stale')
    }

    return reconciled.record
  } catch (error) {
    if (
      epoch === accountEpoch &&
      !(error instanceof Error && (error.message === 'work_account_changed' || error.message === 'work_consent_stale'))
    ) {
      recordWorkAccountConsentError(error, epoch)
    }

    throw error
  }
}

/**
 * Complete a pending Work relay selection returned by `selectRelay` (`needsConsent: true`,
 * `pendingSelection`) after the user explicitly clicks "Allow & use {Model}":
 * 1. Grants account consent (or resumes the paused plan while preserving `alsoWhenScheduled` when
 *    account consent is already `on`).
 * 2. Validates the server receipt satisfies `pending.plan`.
 * 3. Replays `selectRelay` to persist the pending selection and verifies it settled without
 *    `needsConsent`.
 */
export async function completePendingRelaySelection(
  pending: WorkRelayPendingSelection,
  options: {
    alsoWhenScheduled?: boolean
    resumePlan?: boolean
    bridge?: CompletePendingRelayBridge
  } = {}
): Promise<CompletePendingRelayResult> {
  const bridge = options.bridge ?? defaultWorkBridge()
  const current = $workAccountConsent.get().record
  const isResume = Boolean(options.resumePlan || (current?.state === 'on' && current.pausedPlans.includes(pending.plan)))
  const alsoWhenScheduled =
    options.alsoWhenScheduled !== undefined
      ? options.alsoWhenScheduled
      : isResume && current?.state === 'on'
        ? current.alsoWhenScheduled
        : true

  const record = await grantWorkAccountConsent(
    isResume ? { alsoWhenScheduled, resumePlan: pending.plan } : { alsoWhenScheduled },
    bridge
  )

  if (!workConsentReceiptSatisfies(record, { plan: pending.plan })) {
    recordWorkAccountConsentError('work_consent_not_confirmed')
    throw new Error('work_consent_not_confirmed')
  }

  if (!bridge?.selectRelay) {
    throw new Error('work_relay_unavailable')
  }

  const selection = await bridge.selectRelay(pending.principal, pending.model, pending.plan, pending.effort)

  if (selection.needsConsent || selection.pendingSelection) {
    throw new Error('work_consent_not_confirmed')
  }

  return { record, selection }
}

/** Drop the departing account's consent state and cancel in-flight read/write attribution. */
export function resetWorkAccountConsent(): void {
  accountEpoch += 1
  mutationSequence += 1
  accountConsentReading = undefined
  $workAccountConsent.set(INITIAL_WORK_ACCOUNT_CONSENT)
}
