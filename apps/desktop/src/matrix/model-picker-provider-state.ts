import type { AccountPlanState } from '@/app/connections/view'
import type { WorkRelayGreyed } from '@/app/work/relay-view'

import type { MatrixWorkViewState } from '../../shared/matrix-work'
import type { WorkRelayPlan } from '../../shared/matrix-work-relay'

/**
 * What the picker's middle pane shows for the viewed rail tab, as T3 Code's picker decides it
 * (`shouldOfferModelPickerSetup` and `ModelPickerProviderNotices`): its models, or one state that says what is wrong and
 * offers the one action that fixes it. Pure. Every input resolves to a state, so the pane is never blank.
 */
export type PickerSignInService = 'plan' | 'opencode-go' | 'chatgpt-local'

interface ProviderNamed {
  providerId: string
  providerLabel: string
}

export type PickerProviderTabState =
  /** At least one row to list, or a reason of the assistant's own (`note`) that no sign-in fixes. */
  | { kind: 'rows' }
  | { kind: 'no_matches' }
  | { kind: 'favorites_empty' }
  | ({ kind: 'loading' } & ProviderNamed)
  | ({ kind: 'work_starting' } & ProviderNamed)
  | ({ kind: 'work_off'; plan: WorkRelayPlan } & ProviderNamed)
  | ({ kind: 'work_offline'; plan: WorkRelayPlan } & ProviderNamed)
  | ({ kind: 'needs_sign_in'; plan?: WorkRelayPlan; service: PickerSignInService } & ProviderNamed)
  | ({ kind: 'not_signed_in'; plan?: WorkRelayPlan; service: PickerSignInService } & ProviderNamed)
  | ({ kind: 'no_models_connected'; plan: WorkRelayPlan } & ProviderNamed)
  | ({ kind: 'error' } & ProviderNamed)

/** What is known about one provider, by the way its sign-in works. */
export type PickerProviderFacts =
  | {
      /** A plan Work runs on the owner's Macs (ChatGPT, Claude, Antigravity). */
      service: 'plan'
      plan: WorkRelayPlan
      /** This Mac's Work; absent when this device has none. */
      workView?: MatrixWorkViewState
      /** The account registry's word; absent while its first read is out. */
      account?: AccountPlanState
      /** The live plan read's word for this plan. */
      planState?: 'connected' | 'disconnected'
      /** Why the plan cannot answer for this assistant now. */
      greyed?: WorkRelayGreyed
      /** The first plan read, or Work's first publication on this Mac, has not settled. */
      pending: boolean
      /** The plan read failed or timed out. */
      problem: boolean
      /** The plan is linked, but no Mac serves it to assistants (an older host's account read says so). */
      unreachable?: boolean
      /** The assistant is set to this plan, or the plan was linked before: a lost sign-in is "again", not a first one. */
      usedBefore: boolean
    }
  | {
      service: 'opencode-go'
      connected: boolean
      revoked: boolean
      workView?: MatrixWorkViewState
      /** Set when Work on a Mac serves OpenCode Go rather than the cloud key. */
      greyed?: WorkRelayGreyed
    }
  | {
      /** ChatGPT as this Mac's own catalog lists it, for an assistant that answers here. */
      service: 'chatgpt-local'
      catalog: 'idle' | 'loading' | 'failed' | 'ready'
      signedOut: boolean
    }
  | {
      service: 'other'
      pending: boolean
      problem: boolean
    }

export interface PickerProviderTabInput {
  query: string
  favoritesOnly: boolean
  /** Model rows the tab, Favorites or search lists, greyed ones included; a section with only a note counts none. */
  visibleRowCount: number
  provider: { id: string; label: string }
  facts: PickerProviderFacts
}

/** A reason that belongs to this assistant or chat, which signing in or reconnecting would not change. */
function assistantReason(greyed: WorkRelayGreyed | undefined): boolean {
  return greyed === 'allow' || greyed === 'google' || greyed === 'encrypted'
}

function planTabState(
  facts: Extract<PickerProviderFacts, { service: 'plan' }>,
  named: ProviderNamed
): PickerProviderTabState {
  const { account, greyed, plan, planState, workView } = facts

  if (workView === 'off') {
    return { kind: 'work_off', ...named, plan }
  }

  if (workView === 'starting' && account !== 'not_connected') {
    return { kind: 'work_starting', ...named }
  }

  if (account === 'needs_attention') {
    return { kind: 'needs_sign_in', ...named, plan, service: 'plan' }
  }

  if (facts.pending) {
    return { kind: 'loading', ...named }
  }

  // A plan nothing says is connected is not "offline": it falls through to its sign-in.
  const maybeConnected =
    planState === undefined ? account !== undefined && account !== 'not_connected' : planState === 'connected'

  if (
    workView === 'unavailable' ||
    facts.unreachable ||
    (greyed === 'unavailable' && !facts.problem && maybeConnected)
  ) {
    return { kind: 'work_offline', ...named, plan }
  }

  if (facts.problem) {
    return { kind: 'error', ...named }
  }

  if (planState === 'connected' || (greyed !== 'connect' && (account === 'connected' || account === 'stale'))) {
    return { kind: 'no_models_connected', ...named, plan }
  }

  // The registry's first read is still out, and nothing above settled it: not yet a reason to ask for a sign-in.
  if (account === undefined && planState === undefined && greyed !== 'connect') {
    return { kind: 'loading', ...named }
  }

  return { kind: facts.usedBefore ? 'needs_sign_in' : 'not_signed_in', ...named, plan, service: 'plan' }
}

function openCodeTabState(
  facts: Extract<PickerProviderFacts, { service: 'opencode-go' }>,
  named: ProviderNamed
): PickerProviderTabState {
  // Served by Work on a Mac: Work's own state comes first, as for any plan.
  if (facts.greyed) {
    if (facts.workView === 'off') {
      return { kind: 'work_off', ...named, plan: 'opencode-go' }
    }

    if (facts.workView === 'starting') {
      return { kind: 'work_starting', ...named }
    }

    if (facts.greyed === 'unavailable') {
      return { kind: 'work_offline', ...named, plan: 'opencode-go' }
    }

    return { kind: 'needs_sign_in', ...named, plan: 'opencode-go', service: 'opencode-go' }
  }

  if (facts.revoked) {
    return { kind: 'needs_sign_in', ...named, service: 'opencode-go' }
  }

  return facts.connected ? { kind: 'error', ...named } : { kind: 'not_signed_in', ...named, service: 'opencode-go' }
}

/** The viewed tab's state, in strict priority: search, Favorites, rows, then why the provider has none. */
export function resolveProviderTabState(input: PickerProviderTabInput): PickerProviderTabState {
  const { facts } = input

  if (input.visibleRowCount > 0) {
    return { kind: 'rows' }
  }

  if (input.query.trim()) {
    return { kind: 'no_matches' }
  }

  if (input.favoritesOnly) {
    return { kind: 'favorites_empty' }
  }

  const named = { providerId: input.provider.id, providerLabel: input.provider.label }

  if ('greyed' in facts && assistantReason(facts.greyed)) {
    return { kind: 'rows' }
  }

  switch (facts.service) {
    case 'plan':
      return planTabState(facts, named)

    case 'opencode-go':
      return openCodeTabState(facts, named)

    case 'chatgpt-local':
      return facts.catalog === 'loading' || facts.catalog === 'idle'
        ? { kind: 'loading', ...named }
        : facts.catalog === 'failed'
          ? { kind: 'error', ...named }
          : {
              kind: facts.signedOut ? 'needs_sign_in' : 'not_signed_in',
              ...named,
              plan: 'codex',
              service: 'chatgpt-local'
            }

    case 'other':
      return !facts.problem && facts.pending ? { kind: 'loading', ...named } : { kind: 'error', ...named }
  }
}

/** The rail tooltip for a provider that has no model to choose: T3's status, and which short reason follows it. */
export interface PickerRailStatus {
  status: 'warning' | 'error'
  reason?: 'notSignedIn' | 'needsSignIn' | 'offline' | 'loading'
}

/**
 * `listed`: the provider still lists its models, greyed. A connected plan then has a sign-in that works and no Mac
 * that is on, so it is offline, not signed out.
 */
export function pickerRailStatus(state: PickerProviderTabState, listed: boolean): PickerRailStatus {
  switch (state.kind) {
    case 'not_signed_in':
      return { status: 'error', reason: 'notSignedIn' }

    case 'needs_sign_in':
      return { status: 'error', reason: 'needsSignIn' }

    case 'no_models_connected':
      return { status: 'error', reason: listed ? 'offline' : 'needsSignIn' }

    case 'work_off':

    case 'work_offline':
      return { status: 'error', reason: 'offline' }

    case 'loading':

    case 'work_starting':
      return { status: 'warning', reason: 'loading' }

    case 'error':
      return { status: 'error' }

    default:
      return { status: 'warning' }
  }
}
