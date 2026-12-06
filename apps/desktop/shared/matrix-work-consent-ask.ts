import type { MatrixRoom } from './matrix'
import { isAssistantRoom } from './matrix-assistant-room'
import { MATRIX_PRESENTATION_KEY } from './matrix-subscription-fallback'
import type { WorkAccountConsentRecord, WorkAccountConsentSetInput } from './matrix-work'
import { WORK_RELAY_PLANS, type WorkRelayPlan } from './matrix-work-relay'

/**
 * Structured Matrix presentation event emitted when a Work subscription turn (interactive chat or
 * scheduled routine) could not use a connected plan for want of account-level or per-plan consent.
 *
 * Wire shape (`m.notice`, empty `body`, optional `m.relates_to.m.in_reply_to`):
 * `io.atum.presentation: { version: 1, code: "work_consent_required", args: { plan, scope, trigger } }`
 *
 * Fail-closed parser: unknown versions, codes, plans, scopes, triggers, non-empty bodies, empty
 * `m.relates_to`, or extra keys on any level are rejected as `undefined`.
 */
export const WORK_CONSENT_PRESENTATION_PLANS = ['chatgpt', 'claude', 'antigravity', 'opencode_go'] as const
export type WorkConsentPresentationPlan = (typeof WORK_CONSENT_PRESENTATION_PLANS)[number]

export const WORK_CONSENT_REQUIRED_SCOPES = ['all', 'scheduled', 'plan_paused'] as const
export type WorkConsentRequiredScope = (typeof WORK_CONSENT_REQUIRED_SCOPES)[number]

export const WORK_CONSENT_REQUIRED_TRIGGERS = ['chat', 'routine'] as const
export type WorkConsentRequiredTrigger = (typeof WORK_CONSENT_REQUIRED_TRIGGERS)[number]

export interface WorkConsentRequiredAsk {
  plan: WorkConsentPresentationPlan
  scope: WorkConsentRequiredScope
  trigger: WorkConsentRequiredTrigger
}

/** Room context checked before surfacing an in-chat Work consent prompt. */
export type WorkConsentAskRoomContext = Pick<MatrixRoom, 'id'> &
  Partial<
    Pick<
      MatrixRoom,
      | 'assistant'
      | 'roomType'
      | 'managedSignupRoom'
      | 'encrypted'
      | 'plainAgent'
      | 'membership'
      | 'participants'
      | 'companyPrivateCosClaim'
      | 'companyPrivateCosBound'
    >
  > & {
    companyChannel?: unknown
    companyConversation?: unknown
    companyPrivateCos?: unknown
    appGroup?: unknown
    appBot?: unknown
  }

export type WorkConsentSatisfactionTarget =
  | WorkConsentRequiredAsk
  | { plan: WorkRelayPlan | WorkConsentPresentationPlan; scope?: WorkConsentRequiredScope }

const PLANS = new Set<string>(WORK_CONSENT_PRESENTATION_PLANS)
const SCOPES = new Set<string>(WORK_CONSENT_REQUIRED_SCOPES)
const TRIGGERS = new Set<string>(WORK_CONSENT_REQUIRED_TRIGGERS)
const NOTICE_TOP_LEVEL_KEYS = new Set<string>(['msgtype', 'body', 'm.relates_to', MATRIX_PRESENTATION_KEY])
const EVENT_ID = /^[$][!-~]+$/u
const EVENT_ID_MIN_LENGTH = 2
const EVENT_ID_MAX_LENGTH = 1024

function record(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function exactKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
  const own = Object.keys(value)

  return own.length === keys.length && keys.every(key => Object.hasOwn(value, key))
}

/** Map a Matrix presentation plan code to the platform Work relay plan identifier. */
export function presentationPlanToWorkRelayPlan<T extends string | undefined>(
  plan: T
): T extends WorkConsentPresentationPlan ? WorkRelayPlan : WorkRelayPlan | undefined {
  let mapped: WorkRelayPlan | undefined

  switch (plan) {
    case 'chatgpt':
      mapped = 'codex'

      break

    case 'claude':
      mapped = 'claude'

      break

    case 'antigravity':
      mapped = 'antigravity'

      break

    case 'opencode_go':
      mapped = 'opencode-go'

      break

    default:
      mapped = undefined
  }

  return mapped as T extends WorkConsentPresentationPlan ? WorkRelayPlan : WorkRelayPlan | undefined
}

/** Map a platform Work relay plan identifier to its Matrix presentation plan code. */
export function workRelayPlanToPresentationPlan(plan: WorkRelayPlan): WorkConsentPresentationPlan {
  switch (plan) {
    case 'codex':
      return 'chatgpt'

    case 'claude':
      return 'claude'

    case 'antigravity':
      return 'antigravity'

    case 'opencode-go':
      return 'opencode_go'
  }
}

/**
 * Build the `work_account_consent_set` input that resolves a `work_consent_required` ask in one click.
 * When resuming a single paused plan (`scope === 'plan_paused'`), requires a confirmed `state === 'on'`
 * account consent record and preserves its `alsoWhenScheduled` verbatim; returns `null` when the
 * account record is missing or revoked (`state !== 'on'`) so single-plan resume can never silently
 * flip `alsoWhenScheduled: true` or re-enable a revoked account.
 */
export function workConsentRequiredSetInput(
  ask: WorkConsentRequiredAsk,
  currentRecord?: WorkAccountConsentRecord | null
): WorkAccountConsentSetInput | null {
  if (ask.scope === 'plan_paused') {
    if (currentRecord?.state !== 'on') {
      return null
    }

    const resumePlan = presentationPlanToWorkRelayPlan(ask.plan)

    return { alsoWhenScheduled: currentRecord.alsoWhenScheduled, resumePlan }
  }

  return { alsoWhenScheduled: true }
}

/**
 * Verify that a confirmed `WorkAccountConsentRecord` satisfies the requested ask or plan target:
 * `state === 'on'`, the target plan is not in `pausedPlans`, and when `scope === 'scheduled'`,
 * `alsoWhenScheduled === true`.
 */
export function workConsentReceiptSatisfies(
  consent: WorkAccountConsentRecord | null | undefined,
  target: WorkConsentSatisfactionTarget
): boolean {
  if (!consent || consent.state !== 'on') {
    return false
  }

  const relayPlan: WorkRelayPlan | undefined = (WORK_RELAY_PLANS as readonly string[]).includes(target.plan)
    ? (target.plan as WorkRelayPlan)
    : presentationPlanToWorkRelayPlan(target.plan)

  if (!relayPlan || consent.pausedPlans.includes(relayPlan)) {
    return false
  }

  if (target.scope === 'scheduled' && !consent.alsoWhenScheduled) {
    return false
  }

  return true
}

/**
 * Canonical owner-private personal assistant DM check for Work consent prompts and inline fallback
 * actions. Delegates to `isAssistantRoom(room, ownerUserId, assistantUserId)` so rooms with a 3rd
 * participant, unjoined rooms, company channels/conversations, private CoS rooms, app groups, and
 * app bots are strictly rejected fail-closed.
 */
export function isOwnerPrivateAssistantRoom(
  room: MatrixRoom | WorkConsentAskRoomContext | null | undefined,
  ownerUserId?: string,
  assistantUserId?: string
): boolean {
  if (
    !room ||
    !ownerUserId ||
    !assistantUserId ||
    room.companyChannel ||
    room.companyConversation ||
    room.appGroup ||
    room.appBot
  ) {
    return false
  }

  return isAssistantRoom(room as MatrixRoom, ownerUserId, assistantUserId)
}

/** Parse a `work_consent_required` `m.notice` event content, or return `undefined` on any mismatch. */
export function parseWorkConsentRequiredNotice(content: unknown): WorkConsentRequiredAsk | undefined {
  if (!record(content) || content.msgtype !== 'm.notice' || content.body !== '') {
    return undefined
  }

  const topKeys = Object.keys(content)

  if (topKeys.some(key => !NOTICE_TOP_LEVEL_KEYS.has(key))) {
    return undefined
  }

  if (Object.hasOwn(content, 'm.relates_to')) {
    const relation = content['m.relates_to']

    if (!record(relation) || !exactKeys(relation, ['m.in_reply_to'])) {
      return undefined
    }

    const reply = relation['m.in_reply_to']

    if (
      !record(reply) ||
      !exactKeys(reply, ['event_id']) ||
      typeof reply.event_id !== 'string' ||
      reply.event_id.length < EVENT_ID_MIN_LENGTH ||
      reply.event_id.length > EVENT_ID_MAX_LENGTH ||
      !EVENT_ID.test(reply.event_id)
    ) {
      return undefined
    }
  }

  const descriptor = content[MATRIX_PRESENTATION_KEY]

  if (!record(descriptor) || !exactKeys(descriptor, ['version', 'code', 'args'])) {
    return undefined
  }

  const args = descriptor.args

  if (
    descriptor.version !== 1 ||
    descriptor.code !== 'work_consent_required' ||
    !record(args) ||
    !exactKeys(args, ['plan', 'scope', 'trigger']) ||
    typeof args.plan !== 'string' ||
    !PLANS.has(args.plan) ||
    typeof args.scope !== 'string' ||
    !SCOPES.has(args.scope) ||
    typeof args.trigger !== 'string' ||
    !TRIGGERS.has(args.trigger)
  ) {
    return undefined
  }

  return {
    plan: args.plan as WorkConsentPresentationPlan,
    scope: args.scope as WorkConsentRequiredScope,
    trigger: args.trigger as WorkConsentRequiredTrigger
  }
}
