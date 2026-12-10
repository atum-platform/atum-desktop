/** View models for the native plan picker, turn presentation and plan usage. */

import type { WorkAgentPlans } from '../../../shared/matrix-work'
import {
  type WorkRelayFallbackReason,
  type WorkRelayLimit,
  type WorkRelayMachine,
  type WorkRelayOperation,
  type WorkRelayPlan,
  type WorkRelayReceipt,
  type WorkRelaySelection,
  type WorkRelayTurnChrome
} from '../../../shared/matrix-work-relay'

/** The UI wait for a plan turn (plan §3.6, proposed): after it, a running turn reads "Waiting for your Mac". It changes chrome only. */
export const WORK_RELAY_UI_WAIT_MS = 10 * 60_000

// ---------------------------------------------------------------------------------------------------------------------------------
// The picker (§3.1, O1, O4, O9)

/** Why a plan's rows are greyed. Only `connect` and `allow` have a fixing action in R1. */
export type WorkRelayGreyed = 'unavailable' | 'connect' | 'allow' | 'google' | 'encrypted'
export type WorkRelayFix = 'connect' | 'allow'

export interface WorkRelayPickerInput {
  plan: WorkRelayPlan
  published: boolean
  connected: boolean
  selection: WorkRelaySelection | null
  /** The plan's reported limit, when known. */
  limit?: WorkRelayLimit
  /** The chrome of the agent's latest turn here, for the composer chip. */
  lastTurn?: WorkRelayTurnChrome
  /** Whether the selected model's own row can answer (`workRelayModelServing`); the chip agrees with that row. */
  currentServing?: Pick<WorkRelayModelServing, 'ready'>
}

/** The composer chip's red warning (owner rule 11-11), only while the selection names this plan. Never for a held run. */
export type WorkRelayChip =
  | { kind: 'greyed'; greyed: WorkRelayGreyed }
  | { kind: 'limit'; resetsAt?: number }
  | { kind: 'fallback'; reason: WorkRelayFallbackReason }

export interface WorkRelayPickerView {
  plan: WorkRelayPlan
  /** `hidden`: the caller has no plan rows to show yet. */
  rows: 'hidden' | 'selectable' | 'greyed'
  greyed?: WorkRelayGreyed
  /** The one action that fixes `greyed`, when one exists. */
  fix?: WorkRelayFix
  /** The selected model of this plan, if the selection names it. */
  currentModel?: string
  chip?: WorkRelayChip
}

/** Readiness follows publication and the native plan sign-in, independent of reachability. */
export function workRelayPickerView(input: WorkRelayPickerInput): WorkRelayPickerView {
  const { plan } = input
  const currentModel = input.selection?.plan === plan ? input.selection.model : undefined
  const base = { plan, ...(currentModel ? { currentModel } : {}) }
  const greyed = !input.published ? 'unavailable' : !input.connected ? 'connect' : undefined

  const view: WorkRelayPickerView = greyed
    ? { ...base, rows: 'greyed', greyed, ...(greyed === 'connect' ? { fix: greyed } : {}) }
    : { ...base, rows: 'selectable' }

  // The selected model's row cannot answer (its Mac lacks the model, or every Mac serving it is off): the chip says so too.
  const chipGreyed = greyed ?? (input.currentServing && !input.currentServing.ready ? 'unavailable' : undefined)
  const chip = currentModel ? workRelayChip(chipGreyed, input.limit, input.lastTurn) : undefined

  return chip ? { ...view, chip } : view
}

/**
 * A plan's Macs as the picker's rows and the composer chip both judge them. A Mac the platform does not list as eligible
 * for this assistant (`eligibility`, from the bootstrap's per-assistant `planEligibility`) cannot answer here, so it
 * reads as off. Absent when the account read named no Macs.
 */
export function workRelayPlanMachines(
  plans: Pick<WorkAgentPlans, 'machines' | 'eligibility'>,
  plan: WorkRelayPlan
): readonly WorkRelayMachine[] | undefined {
  const rows = plans.machines?.[plan]
  const eligibility = plans.eligibility?.[plan]

  if (!rows || !eligibility) {
    return rows
  }

  const allowed = new Set(eligibility.status === 'selectable' ? eligibility.machines : [])

  return rows.map(machine => (machine.online && !allowed.has(machine.id) ? { ...machine, online: false } : machine))
}

/** Liveness is current only in a live read; a stale or failed one keeps old `online` facts that may no longer hold. */
export function workRelayLivenessKnown(plans: Pick<WorkAgentPlans, 'status'>): boolean {
  return plans.status === undefined || plans.status === 'ok'
}

/**
 * The plan can answer for this selection (the picker's `unavailable` reason when it cannot): this Mac's own publication
 * counts unless the selection is pinned to another Mac; otherwise an eligible Mac that is on, the pinned one if pinned.
 * Without current liveness (`livenessKnown` false: a stale or failed read, judged from the store entry, not its payload)
 * a remote Mac's old `online` never clears the warning. With no Macs named, this Mac's word alone.
 */
export function workRelayPlanPublished(
  plans: Pick<WorkAgentPlans, 'published'>,
  machines: readonly WorkRelayMachine[] | undefined,
  pinned?: string,
  livenessKnown = true
): boolean {
  if (!machines) {
    return plans.published
  }

  if (plans.published && (!pinned || machines.some(machine => machine.thisMac && machine.id === pinned))) {
    return true
  }

  return livenessKnown && machines.some(machine => machine.online && (!pinned || machine.id === pinned))
}

export interface WorkRelayModelServing {
  /** The Macs that could answer with this model. */
  eligible: readonly WorkRelayMachine[]
  /** The pinned Mac does not offer this model, or (unpinned) every Mac with a known inventory leaves it out. */
  unavailableOnMac: boolean
  /** Every Mac that could answer with it is off (only with liveness known). */
  macsOff: boolean
  ready: boolean
}

/**
 * The Macs that can answer with one plan model, shared by the picker's row and the composer chip so the two never
 * disagree: those that list it (a Mac with no known inventory serves the whole plan) and, with a pin, only the pinned
 * Mac, which must list it. With Macs known and none of them listing it or of unknown inventory, nothing serves it.
 */
export function workRelayModelServing(
  machines: readonly WorkRelayMachine[],
  model: string,
  pinned?: string,
  livenessKnown = true
): WorkRelayModelServing {
  const listing = machines.filter(machine => !machine.models || machine.models.includes(model))
  const eligible = pinned ? listing.filter(machine => machine.id === pinned && machine.models?.includes(model)) : listing
  const unavailableOnMac = pinned ? !eligible.length : machines.length > 0 && !listing.length
  const macsOff = livenessKnown && eligible.length > 0 && eligible.every(machine => !machine.online)

  return { eligible, unavailableOnMac, macsOff, ready: !unavailableOnMac && !macsOff }
}

function workRelayChip(
  greyed: WorkRelayGreyed | undefined,
  limit: WorkRelayLimit | undefined,
  lastTurn: WorkRelayTurnChrome | undefined
): WorkRelayChip | undefined {
  if (greyed) {
    return { kind: 'greyed', greyed }
  }

  if (limit?.state === 'exhausted') {
    return { kind: 'limit', ...(limit.resetsAt !== undefined ? { resetsAt: limit.resetsAt } : {}) }
  }

  return lastTurn?.kind === 'fallback' ? { kind: 'fallback', reason: lastTurn.reason } : undefined
}

// ---------------------------------------------------------------------------------------------------------------------------------
// One turn's line (§3.4 outcomes, §3.6 held, stop and late, O4, O12, O13)

export type { WorkRelayTurnChrome } from '../../../shared/matrix-work-relay'

export type WorkRelayTurnKind = WorkRelayTurnChrome['kind']

export interface WorkRelayTurnInput {
  /** `status.openOperation`, when it is this message's (`eventId` matches). */
  operation?: WorkRelayOperation | null
  /** This message's latest receipt, when read. */
  receipt?: WorkRelayReceipt
  /** The Atum model answered before dispatch, and why (from the reply's presentation notice or a non-dispatch receipt). */
  fallback?: WorkRelayFallbackReason
  /** This message waits in the queue behind an open operation. */
  queued?: boolean
  /** When the owner sent it (ms). Decides whether an answer is late. */
  sentAt?: number
  /** Now (ms), for the UI wait. */
  now?: number
  /** The plan's limit, for the reset time of a held run. */
  limit?: WorkRelayLimit
  /** The owner is on the Mac the run is bound to, so the OK can be given right here. */
  onBoundMac?: boolean
}

const NONE: WorkRelayTurnChrome = { kind: 'none' }

/**
 * Map a fallback code to the owner's short reason. Accepts the relay's own codes, the gate's 1.2/1.3 refusal reasons and the
 * agent-turns/1.7 fallback reasons; anything else is `other`. A stale snapshot is not "consent off": it reads as `other`.
 *
 * `mac_off` is only a Mac known to be offline or asleep. `timeout` (owner 12-01) is a Mac that was on but did not answer in time:
 * `mac_slow`, never "off". `unreachable` is the relay's transport failure (an ambiguous receipt, not a presence fact), so the Mac
 * may well be on: it reads as the neutral `other`, like any unknown code.
 */
export function workRelayFallbackReason(code: string): WorkRelayFallbackReason {
  switch (code) {
    case 'mac_off':

    case 'mac_offline':

    case 'offline':
      return 'mac_off'

    case 'timeout':
      return 'mac_slow'

    case 'consent_off':

    case 'plan_consent_off':
      return 'consent_off'

    case 'switch_off':

    case 'plan_switch_off':
      return 'switch_off'

    case 'limit':

    case 'plan_limit':

    case 'rate_limited':

    case 'exhausted':
      return 'limit'

    default:
      return 'other'
  }
}

function operationChrome(operation: WorkRelayOperation, input: WorkRelayTurnInput): WorkRelayTurnChrome {
  if (operation.stopOwed || operation.hold === 'stop_pending') {
    return { kind: 'stopping', at: 'message' }
  }

  switch (operation.phase) {
    case 'held':
      if (operation.hold === 'question' || operation.hold === 'question_invalid') {
        return { kind: 'waiting', at: 'message', action: 'stop', waitingForAnswer: true,
          ...(operation.hold === 'question_invalid' ? { invalidAnswer: true } : {}) }
      }

      if (operation.hold === 'approval') {
        return input.onBoundMac && operation.runId
          ? { kind: 'needs_ok', at: 'message', action: 'open_work', target: { threadId: operation.threadId, runId: operation.runId } }
          : { kind: 'needs_ok', at: 'message', action: 'stop' }
      }

      if (operation.hold === 'plan_limit') {
        const resetsAt = input.limit?.state === 'exhausted' ? input.limit.resetsAt : undefined

        return { kind: 'limit', at: 'message', action: 'stop', ...(resetsAt !== undefined ? { resetsAt } : {}) }
      }

      return { kind: 'waiting', at: 'message', action: 'stop' }

    case 'admitted':

    case 'running':
      // Working normally: the assistant's own typing state says so. After the UI wait, one line and Stop.
      return input.sentAt !== undefined && input.now !== undefined && input.now - input.sentAt >= WORK_RELAY_UI_WAIT_MS
        ? { kind: 'waiting', at: 'message', action: 'stop' }
        : NONE

    case 'answered':
      return NONE

    case 'stopped':

    case 'cut':
      return { kind: 'stopped', at: 'message' }

    case 'failed':
      return { kind: 'failed', at: 'message' }

    case 'empty':
      return { kind: 'empty', at: 'message' }
  }
}

function receiptChrome(receipt: WorkRelayReceipt, input: WorkRelayTurnInput): WorkRelayTurnChrome | undefined {
  switch (receipt.class) {
    case 'closed':

    case 'none':
      return undefined

    case 'pending':

    case 'accepted':
      return operationChrome(receipt.operation, input)

    // Proven never forwarded: the Atum model answered, and says why.
    case 'refused':
      return { kind: 'fallback', at: 'reply', reason: workRelayFallbackReason(receipt.reason) }

    // Hold, never fall back.
    case 'ambiguous':
      return { kind: 'waiting', at: 'message', action: 'stop' }

    case 'revoked':
      return receipt.stopConfirmed ? { kind: 'stopped', at: 'message' } : { kind: 'stopping', at: 'message' }

    case 'completed':
      return input.sentAt !== undefined && receipt.answer.finishedAt - input.sentAt >= WORK_RELAY_UI_WAIT_MS
        ? { kind: 'late', at: 'reply', finishedAt: receipt.answer.finishedAt }
        : NONE

    case 'terminal':
      if (receipt.receipt === 'empty') {
        return { kind: 'empty', at: 'message' }
      }

      if (receipt.receipt === 'failed') {
        return { kind: 'failed', at: 'message' }
      }

      return receipt.stopConfirmed ? { kind: 'stopped', at: 'message' } : { kind: 'stopping', at: 'message' }
  }
}

/** One turn's chrome. The order is the safety order: a real fallback, then the queue, then the receipt, then the open operation. */
export function workRelayTurnChrome(input: WorkRelayTurnInput): WorkRelayTurnChrome {
  if (input.fallback) {
    return { kind: 'fallback', at: 'reply', reason: input.fallback }
  }

  if (input.queued) {
    return { kind: 'queued', at: 'message' }
  }

  const fromReceipt = input.receipt ? receiptChrome(input.receipt, input) : undefined

  if (fromReceipt) {
    return fromReceipt
  }

  return input.operation ? operationChrome(input.operation, input) : NONE
}

// ---------------------------------------------------------------------------------------------------------------------------------
// The plan usage line (§3.10, §6): shown, never blocking; never a cost or a balance.

export type WorkRelayUsage =
  | { kind: 'used'; percent: number; resetsAt?: number }
  | { kind: 'limit'; resetsAt?: number }
  | { kind: 'unknown' }

export function workRelayUsage(limit: WorkRelayLimit | undefined): WorkRelayUsage {
  if (!limit || limit.state === 'unknown') {
    return { kind: 'unknown' }
  }

  const resets = limit.resetsAt !== undefined ? { resetsAt: limit.resetsAt } : {}

  if (limit.state === 'exhausted') {
    return { kind: 'limit', ...resets }
  }

  return limit.usedPercent === undefined
    ? { kind: 'unknown' }
    : { kind: 'used', percent: Math.round(Math.min(100, Math.max(0, limit.usedPercent))), ...resets }
}

/** The plan's own row in `status.limits`, if the gate reported one. */
export function workRelayLimitFor(limits: readonly WorkRelayLimit[], plan: WorkRelayPlan): WorkRelayLimit | undefined {
  return limits.find(limit => limit.plan === plan)
}

// ---------------------------------------------------------------------------------------------------------------------------------
// O14: the shared-context line in Work
