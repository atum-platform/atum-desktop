import { atom } from 'nanostores'

import {
  type MatrixWorkBridge,
  parseWorkAccountConsentRecord,
  parseWorkAccountConsentSetInput,
  type WorkAccountConsentRecord,
  type WorkAccountConsentSetInput
} from '../../../shared/matrix-work'
import { workConsentReceiptSatisfies } from '../../../shared/matrix-work-consent-ask'
import type { WorkRelayPendingSelection, WorkRelayPlan, WorkRelaySelection } from '../../../shared/matrix-work-relay'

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

export type PauseWorkPlanBridge = WorkAccountConsentBridge &
  Partial<Pick<MatrixWorkBridge, 'revokePlanConsent'>>

export type CompletePendingRelayBridge = WorkAccountConsentBridge &
  Partial<Pick<MatrixWorkBridge, 'selectRelay'>>

export interface CompletePendingRelayResult {
  record: WorkAccountConsentRecord
  selection: WorkRelaySelection
}

export interface WorkAccountConsentReadToken {
  epoch: number
  readSeq: number
}

function defaultWorkBridge(): CompletePendingRelayBridge | undefined {
  return typeof window === 'undefined' ? undefined : window.atumMatrix?.work
}

/** Monotonic per-account epoch; bumped on every account switch / sign-out reset. */
let accountEpoch = 0
/** Monotonic per-epoch operation sequence shared by started reads and committed writes. */
let operationSequence = 0
/** Sequence number of the latest committed consent write (account set/revoke or per-plan pause/resume). */
let lastWriteSeq = 0
/** Highest read sequence accepted by the store in the active epoch. */
let lastAcceptedReadSeq = 0
let accountConsentReading:
  | { epoch: number; readSeq: number; promise: Promise<WorkAccountConsentRecord | null> }
  | undefined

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

/**
 * Capture a monotonic `(epoch, readSeq)` token BEFORE awaiting any `readAccountConsent` IPC/network
 * call so delayed reads cannot overwrite a newer write (including same-revision per-plan pause) or
 * a newer overlapping read.
 */
export function beginWorkAccountConsentRead(): WorkAccountConsentReadToken {
  return {
    epoch: accountEpoch,
    readSeq: ++operationSequence
  }
}

/**
 * Mark an out-of-band consent mutation (such as per-plan `revokePlanConsent` pause, which does not
 * increment `work_account_consents.revision`) so any earlier in-flight read is rejected as stale.
 */
export function noteWorkAccountConsentMutation(epoch: number = accountEpoch): void {
  if (epoch !== accountEpoch) {
    return
  }

  lastWriteSeq = ++operationSequence
  accountConsentReading = undefined
}

/** True when any consent write/mutation committed after `readSeq` in `epoch` (or the epoch changed). */
export function hasWorkAccountConsentWriteSince(epoch: number, readSeq: number): boolean {
  return epoch !== accountEpoch || lastWriteSeq > readSeq
}

interface ReconcileOptions {
  /** Account epoch captured when the operation started. Defaults to current epoch. */
  epoch?: number
  /** Operation sequence captured BEFORE starting a passive read (`beginWorkAccountConsentRead().readSeq`). */
  readSeq?: number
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
 * - Rejects any non-write read whose `readSeq < lastWriteSeq` (even at the SAME revision, e.g.,
 *   a delayed read racing with a per-plan pause or resume).
 * - Rejects older overlapping reads (`readSeq < lastAcceptedReadSeq`) at the same revision.
 * - Rejects any response whose `revision < current.revision` (e.g., delayed rev-0 read or delayed
 *   rev-1 grant arriving after a rev-2 revoke).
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

  if (!options.isWrite && options.readSeq !== undefined) {
    if (options.readSeq < lastWriteSeq) {
      return { accepted: false, reason: 'stale_revision' }
    }

    if (current && parsed.revision === current.revision && options.readSeq < lastAcceptedReadSeq) {
      return { accepted: false, reason: 'stale_revision' }
    }
  }

  if (current) {
    if (parsed.revision < current.revision) {
      return { accepted: false, reason: 'stale_revision' }
    }

    if (parsed.revision === current.revision && current.state === 'off' && parsed.state === 'on') {
      return { accepted: false, reason: 'stale_revision' }
    }
  }

  if (options.isWrite) {
    lastWriteSeq = ++operationSequence
    accountConsentReading = undefined
  } else if (options.readSeq !== undefined && options.readSeq > lastAcceptedReadSeq) {
    lastAcceptedReadSeq = options.readSeq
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
  options: { epoch?: number; isWrite?: boolean; readSeq?: number } = {}
): WorkAccountConsentRecord | null {
  const result = reconcileWorkAccountConsentRecord(record, {
    epoch: options.epoch,
    readSeq: options.readSeq,
    isWrite: options.isWrite ?? true
  })

  return result.accepted ? result.record : null
}

/**
 * Read the account-level Work consent record (deduplicating concurrent reads per account generation).
 * Never collapses transport, bridge, or validation errors into `state: 'off'`, and never lets an
 * older in-flight read overwrite a newer confirmed write/revoke or same-revision per-plan pause.
 */
export function refreshWorkAccountConsent(
  bridge: WorkAccountConsentBridge | undefined = defaultWorkBridge()
): Promise<WorkAccountConsentRecord | null> {
  if (!bridge?.readAccountConsent) {
    recordWorkAccountConsentError('work_consent_unavailable')

    return Promise.resolve(null)
  }

  if (accountConsentReading && accountConsentReading.epoch === accountEpoch) {
    return accountConsentReading.promise
  }

  const { epoch, readSeq } = beginWorkAccountConsentRead()
  const startWriteSeq = lastWriteSeq
  const previous = $workAccountConsent.get()
  $workAccountConsent.set({ status: 'loading', record: previous.record, error: null })

  const promise = bridge
    .readAccountConsent()
    .then(
      value => {
        const result = reconcileWorkAccountConsentRecord(value, {
          epoch,
          readSeq,
          isWrite: false
        })

        if (result.accepted) {
          return result.record
        }

        if (result.reason === 'bad_reply' && startWriteSeq === lastWriteSeq && readSeq >= lastAcceptedReadSeq) {
          recordWorkAccountConsentError('work_consent_bad_reply', epoch)
        } else if (result.reason === 'stale_revision') {
          // A newer confirmed write/revoke or newer read already owns the store; restore its ready record cleanly.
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

        // If a newer confirmed write or newer read succeeded while this read was failing, never clobber it with error.
        if (startWriteSeq !== lastWriteSeq || readSeq < lastAcceptedReadSeq) {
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
      if (epoch === accountEpoch && accountConsentReading?.promise === promise) {
        accountConsentReading = undefined
      }
    })

  accountConsentReading = { epoch, readSeq, promise }

  return promise
}

/**
 * Pause one plan via `revokePlanConsent` while fencing earlier same-revision account consent reads
 * so a delayed pre-pause read can never clear the newly paused plan from `$workAccountConsent`.
 */
export async function pauseWorkPlanConsent(
  plan: WorkRelayPlan,
  bridge: PauseWorkPlanBridge | undefined = defaultWorkBridge()
): Promise<WorkAccountConsentRecord | null> {
  const epoch = accountEpoch

  if (!bridge?.revokePlanConsent) {
    throw new Error('work_consent_unavailable')
  }

  await bridge.revokePlanConsent(plan)
  noteWorkAccountConsentMutation(epoch)

  if (epoch !== accountEpoch) {
    return null
  }

  if (!bridge.readAccountConsent) {
    return $workAccountConsent.get().record
  }

  return refreshWorkAccountConsent(bridge)
}

/**
 * Inspect fresh server account consent before resuming a single paused plan:
 * - Always reads `readAccountConsent` when available (validated + monotonically synced).
 * - Refuses when the account is not `on` (e.g. revoked / `off`) so a single-plan resume can NEVER
 *   silently re-enable a revoked account or flip `alsoWhenScheduled: true`.
 * - Returns the confirmed `state === 'on'` record so callers preserve `alsoWhenScheduled` verbatim.
 */
async function resolveSinglePlanResumeConsent(
  bridge: WorkAccountConsentBridge | undefined,
  epoch: number
): Promise<WorkAccountConsentRecord> {
  if (bridge?.readAccountConsent) {
    const read = beginWorkAccountConsentRead()

    if (read.epoch !== epoch) {
      throw new Error('work_account_changed')
    }

    const raw = await bridge.readAccountConsent()

    if (epoch !== accountEpoch) {
      throw new Error('work_account_changed')
    }

    const parsed = parseWorkAccountConsentRecord(raw)

    if (!parsed) {
      recordWorkAccountConsentError('work_consent_bad_reply', epoch)
      throw new Error('work_consent_bad_reply')
    }

    const reconciled = reconcileWorkAccountConsentRecord(parsed, {
      epoch,
      readSeq: read.readSeq,
      isWrite: false
    })
    const effective = reconciled.accepted
      ? reconciled.record
      : epoch === accountEpoch
        ? $workAccountConsent.get().record
        : null

    if (!effective) {
      recordWorkAccountConsentError('work_consent_unavailable', epoch)
      throw new Error('work_consent_unavailable')
    }

    if (effective.state !== 'on') {
      throw new Error('work_consent_revoked')
    }

    return effective
  }

  const cached = epoch === accountEpoch ? $workAccountConsent.get().record : null

  if (!cached) {
    recordWorkAccountConsentError('work_consent_unavailable', epoch)
    throw new Error('work_consent_unavailable')
  }

  if (cached.state !== 'on') {
    throw new Error('work_consent_revoked')
  }

  return cached
}

/**
 * Grant or update account-level once-and-done Work consent.
 * When `input.resumePlan` is set (resuming one paused plan), inspects fresh server state first so
 * `alsoWhenScheduled` is preserved verbatim and a revoked (`state !== 'on'`) account is refused.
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
    let payload: WorkAccountConsentSetInput = validated

    if (validated.resumePlan) {
      const live = await resolveSinglePlanResumeConsent(bridge, epoch)
      payload = { alsoWhenScheduled: live.alsoWhenScheduled, resumePlan: validated.resumePlan }
    }

    const raw = await bridge.setAccountConsent(payload)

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
      !(
        error instanceof Error &&
        (error.message === 'work_account_changed' ||
          error.message === 'work_consent_stale' ||
          error.message === 'work_consent_revoked')
      )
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
 * `pendingSelection`) after the user explicitly clicks "Allow & use {Model}" or "Turn {Plan} back on":
 * 1. When resuming one paused plan (`resumePlan`), inspects fresh server state via
 *    `grantWorkAccountConsent`, preserves `server.alsoWhenScheduled` verbatim, and refuses if the
 *    account was revoked (`state !== 'on'`).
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

  const record = await grantWorkAccountConsent(
    isResume
      ? {
          alsoWhenScheduled: current?.state === 'on' ? current.alsoWhenScheduled : false,
          resumePlan: pending.plan
        }
      : { alsoWhenScheduled: options.alsoWhenScheduled ?? true },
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
  operationSequence = 0
  lastWriteSeq = 0
  lastAcceptedReadSeq = 0
  accountConsentReading = undefined
  $workAccountConsent.set(INITIAL_WORK_ACCOUNT_CONSENT)
}
