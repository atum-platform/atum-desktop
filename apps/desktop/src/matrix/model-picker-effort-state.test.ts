import { describe, expect, it } from 'vitest'

import { type PickerEffortColumnInput, resolveEffortColumnState } from './model-picker-effort-state'
import type { PickerProviderTabState } from './model-picker-provider-state'

/** The report: GPT-6 Luna answers, with levels, and the person opens another tab. */
const luna = (input: Partial<PickerEffortColumnInput> = {}): PickerEffortColumnInput => ({
  hasLevels: true,
  latched: true,
  activeProvider: 'openai-codex',
  activeModel: 'GPT-6 Luna',
  activeListed: true,
  tabChosen: true,
  viewed: { favoritesOnly: false, source: 'openai-codex', label: 'ChatGPT' },
  query: '',
  tab: { kind: 'rows' },
  ...input
})

const claude = { favoritesOnly: false, source: 'claude-plan', label: 'Claude' }
const named = { providerId: 'claude-plan', providerLabel: 'Claude' }

describe('the thinking column beside the list', () => {
  it('shows the selected model’s levels in its own tab, in Favorites and in search', () => {
    expect(resolveEffortColumnState(luna())).toEqual({ kind: 'active' })
    expect(resolveEffortColumnState(luna({ viewed: { favoritesOnly: true } }))).toEqual({ kind: 'active' })
    expect(resolveEffortColumnState(luna({ viewed: claude, query: 'sonnet' }))).toEqual({ kind: 'active' })
  })

  it.each<[PickerProviderTabState, string]>([
    [{ kind: 'rows' }, 'choose_model'],
    [{ kind: 'not_signed_in', ...named, service: 'plan' }, 'sign_in'],
    [{ kind: 'needs_sign_in', ...named, service: 'plan' }, 'sign_in'],
    [{ kind: 'no_models_connected', ...named, plan: 'claude' }, 'sign_in'],
    [{ kind: 'work_off', ...named, plan: 'claude' }, 'reconnect'],
    [{ kind: 'work_offline', ...named, plan: 'claude' }, 'reconnect'],
    [{ kind: 'error', ...named }, 'reconnect'],
    [{ kind: 'loading', ...named }, 'loading'],
    [{ kind: 'work_starting', ...named }, 'loading']
  ])('names Claude in Claude’s tab, never GPT-6 Luna (%j)', (tab, reason) => {
    const state = resolveEffortColumnState(luna({ viewed: claude, tab }))
    expect(state).toEqual({ kind: 'contextual', label: 'Claude', reason })
    expect(JSON.stringify(state)).not.toContain('Luna')
  })

  it('shows a picked model’s levels at once, in the tab it was picked from', () => {
    const picked = { activeProvider: 'claude-plan', activeModel: 'Sonnet 5.5', viewed: claude }
    expect(resolveEffortColumnState(luna(picked))).toEqual({ kind: 'active' })
    // A picked model without levels keeps the column's place and says so.
    expect(resolveEffortColumnState(luna({ ...picked, hasLevels: false }))).toEqual({
      kind: 'contextual',
      label: 'Sonnet 5.5',
      reason: 'none'
    })
  })

  it('is absent until something has levels, then stays until the card closes', () => {
    expect(resolveEffortColumnState(luna({ hasLevels: false, latched: false }))).toEqual({ kind: 'hidden' })
    expect(resolveEffortColumnState(luna({ hasLevels: false, latched: false, viewed: claude }))).toEqual({
      kind: 'hidden'
    })
    expect(resolveEffortColumnState(luna({ hasLevels: false, viewed: claude })).kind).toBe('contextual')
  })

  it('keeps a model whose provider has no tab beside the first list, until a tab is chosen', () => {
    const unlisted = { activeListed: false, activeProvider: 'anthropic', viewed: claude }
    expect(resolveEffortColumnState(luna({ ...unlisted, tabChosen: false }))).toEqual({ kind: 'active' })
    expect(resolveEffortColumnState(luna(unlisted)).kind).toBe('contextual')
  })
})
