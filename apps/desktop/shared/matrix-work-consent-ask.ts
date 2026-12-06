import { MATRIX_PRESENTATION_KEY } from './matrix-subscription-fallback'
import type { WorkAccountConsentSetInput } from './matrix-work'
import type { WorkRelayPlan } from './matrix-work-relay'

/**
 * Structured Matrix presentation event emitted when a Work subscription turn (interactive chat or
 * scheduled routine) could not use a connected plan for want of account-level or per-plan consent.
 *
 * Wire shape (`m.notice`, empty `body`, optional `m.relates_to.m.in_reply_to`):
 * `io.atum.presentation: { version: 1, code: "work_consent_required", args: { plan, scope, trigger } }`
 *
 * Fail-closed parser: unknown versions, codes, plans, scopes, triggers, non-empty bodies, or extra
 * keys are rejected as `undefined`.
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
export interface WorkConsentAskRoomContext {
  id: string
  assistant?: boolean
  companyChannel?: unknown
  companyConversation?: unknown
  companyPrivateCos?: unknown
  appGroup?: unknown
  appBot?: unknown
}

const PLANS = new Set<string>(WORK_CONSENT_PRESENTATION_PLANS)
const SCOPES = new Set<string>(WORK_CONSENT_REQUIRED_SCOPES)
const TRIGGERS = new Set<string>(WORK_CONSENT_REQUIRED_TRIGGERS)
const EVENT_ID = /^\$[^\s]{1,254}$/u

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

/** Build the `work_account_consent_set` input that resolves a `work_consent_required` ask in one click. */
export function workConsentRequiredSetInput(ask: WorkConsentRequiredAsk): WorkAccountConsentSetInput {
  return ask.scope === 'plan_paused'
    ? { alsoWhenScheduled: true, resumePlan: presentationPlanToWorkRelayPlan(ask.plan) }
    : { alsoWhenScheduled: true }
}

/**
 * Only an owner-private personal assistant DM room may surface an actionable Work consent prompt.
 * Company channels, company conversations, private CoS rooms, app groups, app bots, and ordinary
 * human/group rooms are strictly excluded.
 */
export function isOwnerPrivateAssistantRoom(room: WorkConsentAskRoomContext | null | undefined): boolean {
  return Boolean(
    room &&
      room.assistant === true &&
      !room.companyChannel &&
      !room.companyConversation &&
      !room.companyPrivateCos &&
      !room.appGroup &&
      !room.appBot
  )
}

/** Parse a `work_consent_required` `m.notice` event content, or return `undefined` on any mismatch. */
export function parseWorkConsentRequiredNotice(content: unknown): WorkConsentRequiredAsk | undefined {
  if (!record(content) || content.msgtype !== 'm.notice' || content.body !== '') {
    return undefined
  }

  if (Object.hasOwn(content, 'm.relates_to') && content['m.relates_to'] !== undefined) {
    const relation = content['m.relates_to']

    if (!record(relation)) {
      return undefined
    }

    if (Object.hasOwn(relation, 'm.in_reply_to') && relation['m.in_reply_to'] !== undefined) {
      const reply = relation['m.in_reply_to']

      if (!record(reply) || typeof reply.event_id !== 'string' || !EVENT_ID.test(reply.event_id)) {
        return undefined
      }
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
