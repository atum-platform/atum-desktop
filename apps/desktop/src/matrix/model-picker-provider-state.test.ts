import { describe, expect, it } from 'vitest'

import {
  type PickerProviderFacts,
  type PickerProviderTabState,
  pickerRailStatus,
  resolveProviderTabState
} from './model-picker-provider-state'

type PlanFacts = Extract<PickerProviderFacts, { service: 'plan' }>

const plan = (facts: Partial<PlanFacts> = {}): PlanFacts => ({
  service: 'plan',
  plan: 'claude',
  workView: 'ready',
  account: 'connected',
  planState: 'connected',
  pending: false,
  problem: false,
  usedBefore: false,
  ...facts
})

const tab = (facts: PickerProviderFacts, input: { query?: string; favoritesOnly?: boolean; rows?: number } = {}) =>
  resolveProviderTabState({
    query: input.query ?? '',
    favoritesOnly: input.favoritesOnly ?? false,
    visibleRowCount: input.rows ?? 0,
    provider: { id: 'claude-plan', label: 'Claude' },
    facts
  })

const named = { providerId: 'claude-plan', providerLabel: 'Claude' }

describe('what the picker’s middle pane shows', () => {
  it('lists rows whenever there are any, whatever else is wrong', () => {
    expect(tab(plan({ workView: 'off', account: 'needs_attention' }), { rows: 1 })).toEqual({ kind: 'rows' })
    expect(tab(plan(), { rows: 2, query: 'son' })).toEqual({ kind: 'rows' })
    expect(tab(plan(), { rows: 1, favoritesOnly: true })).toEqual({ kind: 'rows' })
  })

  it('answers a search or Favorites with nothing to show before the provider’s own state', () => {
    expect(tab(plan({ workView: 'off' }), { query: ' zz ' })).toEqual({ kind: 'no_matches' })
    expect(tab(plan({ workView: 'off' }), { favoritesOnly: true })).toEqual({ kind: 'favorites_empty' })
    expect(tab(plan(), { favoritesOnly: true, query: 'zz' })).toEqual({ kind: 'no_matches' })
    // A blank search is no search.
    expect(tab(plan({ workView: 'off' }), { query: '   ' }).kind).toBe('work_off')
  })

  it.each<[string, Partial<PlanFacts>, PickerProviderTabState]>([
    [
      'Work off comes first',
      { workView: 'off', account: 'needs_attention' },
      { kind: 'work_off', ...named, plan: 'claude' }
    ],
    ['Work starting', { workView: 'starting', pending: true }, { kind: 'work_starting', ...named }],
    [
      'Work starting does not hide a first sign-in',
      { workView: 'starting', account: 'not_connected', planState: 'disconnected' },
      { kind: 'not_signed_in', ...named, plan: 'claude', service: 'plan' }
    ],
    [
      'an expired sign-in, even while a read is out',
      { account: 'needs_attention', pending: true },
      { kind: 'needs_sign_in', ...named, plan: 'claude', service: 'plan' }
    ],
    ['the first read is out', { pending: true }, { kind: 'loading', ...named }],
    ['the account’s first read is out', { account: undefined, planState: undefined }, { kind: 'loading', ...named }],
    ['Work could not start', { workView: 'unavailable' }, { kind: 'work_offline', ...named, plan: 'claude' }],
    ['no Mac serves a connected plan', { greyed: 'unavailable' }, { kind: 'work_offline', ...named, plan: 'claude' }],
    [
      'an older host says no Mac serves it',
      { unreachable: true, account: 'not_connected', planState: undefined },
      { kind: 'work_offline', ...named, plan: 'claude' }
    ],
    ['the read failed', { problem: true, greyed: 'unavailable', planState: undefined }, { kind: 'error', ...named }],
    [
      'never connected, no Mac published',
      { account: 'not_connected', planState: undefined, greyed: 'unavailable' },
      { kind: 'not_signed_in', ...named, plan: 'claude', service: 'plan' }
    ],
    [
      'signed out of a plan this assistant uses',
      { account: 'not_connected', planState: 'disconnected', greyed: 'connect', usedBefore: true },
      { kind: 'needs_sign_in', ...named, plan: 'claude', service: 'plan' }
    ],
    ['connected with no models', {}, { kind: 'no_models_connected', ...named, plan: 'claude' }],
    [
      'last seen, with no models',
      { account: 'stale', planState: undefined },
      { kind: 'no_models_connected', ...named, plan: 'claude' }
    ],
    [
      'connected here before the account says so',
      { account: 'not_connected' },
      { kind: 'no_models_connected', ...named, plan: 'claude' }
    ],
    [
      'the Mac says signed out while the account still says connected',
      { planState: 'disconnected', greyed: 'connect', usedBefore: true },
      { kind: 'needs_sign_in', ...named, plan: 'claude', service: 'plan' }
    ],
    [
      'a device without Work',
      { workView: undefined, account: 'not_connected', planState: undefined },
      { kind: 'not_signed_in', ...named, plan: 'claude', service: 'plan' }
    ]
  ])('a plan: %s', (_name, facts, state) => {
    expect(tab(plan(facts))).toEqual(state)
  })

  it.each(['allow', 'google', 'encrypted'] as const)(
    'keeps this assistant’s own reason (%s): signing in would not fix it',
    greyed => {
      expect(tab(plan({ greyed }))).toEqual({ kind: 'rows' })
    }
  )

  it('OpenCode Go: its key in the cloud, or Work on a Mac when Work serves it', () => {
    const go = (facts: Partial<Extract<PickerProviderFacts, { service: 'opencode-go' }>>) =>
      tab({ service: 'opencode-go', connected: false, revoked: false, ...facts })

    expect(go({})).toEqual({ kind: 'not_signed_in', ...named, service: 'opencode-go' })
    expect(go({ revoked: true })).toEqual({ kind: 'needs_sign_in', ...named, service: 'opencode-go' })
    expect(go({ connected: true })).toEqual({ kind: 'error', ...named })
    expect(go({ greyed: 'unavailable', workView: 'off' }).kind).toBe('work_off')
    expect(go({ greyed: 'unavailable', workView: 'starting' }).kind).toBe('work_starting')
    expect(go({ greyed: 'unavailable', workView: 'ready' }).kind).toBe('work_offline')
    expect(go({ greyed: 'connect', workView: 'ready' })).toEqual({
      kind: 'needs_sign_in',
      ...named,
      plan: 'opencode-go',
      service: 'opencode-go'
    })
  })

  it('ChatGPT on this Mac, and any other provider', () => {
    const local = (catalog: 'idle' | 'loading' | 'failed' | 'ready', signedOut = false) =>
      tab({ service: 'chatgpt-local', catalog, signedOut })

    expect(local('idle').kind).toBe('loading')
    expect(local('loading').kind).toBe('loading')
    expect(local('failed').kind).toBe('error')
    expect(local('ready', true)).toEqual({ kind: 'needs_sign_in', ...named, plan: 'codex', service: 'chatgpt-local' })
    expect(local('ready').kind).toBe('not_signed_in')

    expect(tab({ service: 'other', pending: true, problem: false }).kind).toBe('loading')
    expect(tab({ service: 'other', pending: true, problem: true }).kind).toBe('error')
    expect(tab({ service: 'other', pending: false, problem: false }).kind).toBe('error')
  })

  it('answers every combination of plan facts with a state that has something to show', () => {
    for (const workView of [undefined, 'off', 'starting', 'unavailable', 'ready'] as const) {
      for (const account of [undefined, 'connected', 'stale', 'not_connected', 'needs_attention'] as const) {
        for (const planState of [undefined, 'connected', 'disconnected'] as const) {
          for (const greyed of [undefined, 'unavailable', 'connect'] as const) {
            for (const flags of [0, 1, 2, 3, 4, 5, 6, 7]) {
              const state = tab(
                plan({
                  workView,
                  account,
                  planState,
                  greyed,
                  pending: Boolean(flags & 1),
                  problem: Boolean(flags & 2),
                  usedBefore: Boolean(flags & 4)
                })
              )

              // `rows` with no row is the one answer that would leave the pane blank.
              expect(state.kind).not.toBe('rows')
              expect(state).toMatchObject(named)
            }
          }
        }
      }
    }
  })
})

describe('the rail tooltip for a provider that is not ready', () => {
  it.each<[Partial<PlanFacts>, boolean, ReturnType<typeof pickerRailStatus>]>([
    [{ account: 'not_connected', planState: 'disconnected' }, false, { status: 'error', reason: 'notSignedIn' }],
    [{ account: 'needs_attention' }, false, { status: 'error', reason: 'needsSignIn' }],
    [{}, false, { status: 'error', reason: 'needsSignIn' }],
    // Its models are listed, greyed: the sign-in works and every Mac that serves it is off.
    [{}, true, { status: 'error', reason: 'offline' }],
    [{ workView: 'off' }, true, { status: 'error', reason: 'offline' }],
    [{ workView: 'unavailable' }, false, { status: 'error', reason: 'offline' }],
    [{ workView: 'starting' }, false, { status: 'warning', reason: 'loading' }],
    [{ pending: true }, false, { status: 'warning', reason: 'loading' }],
    [{ problem: true }, false, { status: 'error' }],
    [{ greyed: 'google' }, true, { status: 'warning' }]
  ])('%j', (facts, listed, status) => {
    expect(pickerRailStatus(tab(plan(facts)), listed)).toEqual(status)
  })
})
