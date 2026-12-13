import { fireEvent, render, screen } from '@testing-library/react'
import { useRef } from 'react'
import { describe, expect, it, vi } from 'vitest'

import { I18nProvider } from '@/i18n'

import type { PickerRoute } from './model-picker-sections'
import { SharedAgentModelEffort, SharedAgentModelPicker } from './shared-agent-model-picker'

const sonnet: PickerRoute = {
  route: {
    id: 'claude-plan:claude-sonnet-5-5',
    model: 'claude-sonnet-5-5',
    name: 'Sonnet 5.5',
    provider: 'claude-plan',
    providerLabel: 'Claude',
    accountLabel: 'Claude Plan',
    connection: 'plan',
    target: 'agent_default',
    destination: 'cloud',
    current: false,
    ready: true,
    efforts: []
  }
}

describe('Work’s shared picker in the agent chat host', () => {
  it('uses the host route verbatim and forwards native effort independently of the row pick', () => {
    const pick = vi.fn()
    const effort = vi.fn()

    function Host() {
      const search = useRef<HTMLInputElement>(null)

      return (
        <SharedAgentModelPicker
          aside={<SharedAgentModelEffort choice={{ levels: ['high', 'max'], selected: 'high', defaultLevel: 'high' }}
            model="Sonnet 5.5" onChange={effort} />}
          busy={false}
          favorites={[]}
          filter={{ favoritesOnly: false, source: 'claude-plan' }}
          isCurrent={() => false}
          onChoose={pick}
          onFilterChange={() => {}}
          onQueryChange={() => {}}
          onToggleFavorite={() => {}}
          query=""
          searchRef={search}
          sections={[{ current: false, id: 'claude', rows: [sonnet] }]}
          sources={[{ id: 'claude-plan', label: 'Claude', ready: true }]}
          tooltip={() => 'Changes this assistant'}
        />
      )
    }

    render(<I18nProvider configClient={null} initialLocale="en"><Host /></I18nProvider>)
    fireEvent.click(screen.getByRole('option', { name: /Sonnet 5.5/u }))

    expect(pick).toHaveBeenCalledExactlyOnceWith(sonnet)
    expect(effort).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('radio', { name: 'Max' }))

    expect(effort).toHaveBeenCalledExactlyOnceWith('max')
    expect(pick).toHaveBeenCalledTimes(1)
  })

  function host(rows: PickerRoute[], pick: (row: PickerRoute) => void, current?: string) {
    function Host() {
      const search = useRef<HTMLInputElement>(null)

      return (
        <SharedAgentModelPicker
          aside={<SharedAgentModelEffort choice={{ levels: ['low', 'high'], selected: 'high' }} model="Claude Sonnet 5.5"
            onChange={() => {}} provider="claude-plan" />}
          busy={false}
          favorites={[]}
          filter={{ favoritesOnly: false, source: 'claude-plan' }}
          isCurrent={route => route.id === current}
          onChoose={pick}
          onFilterChange={() => {}}
          onQueryChange={() => {}}
          onToggleFavorite={() => {}}
          query=""
          searchRef={search}
          sections={[{ current: false, id: 'claude', rows }]}
          sources={[{ id: 'claude-plan', label: 'Claude', ready: true }]}
          tooltip={() => 'Changes this assistant'}
        />
      )
    }

    return render(<I18nProvider configClient={null} initialLocale="en"><Host /></I18nProvider>)
  }

  const older: PickerRoute = {
    route: { ...sonnet.route, id: 'claude-plan:claude-sonnet-4-5', model: 'claude-sonnet-4-5', name: 'Sonnet 4.5' },
    legacy: true
  }

  it('folds older models behind Show more, and Show fewer folds them again', () => {
    host([sonnet, older], vi.fn())
    expect(screen.queryByRole('option', { name: /Sonnet 4\.5/u })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Show more' }))
    expect(screen.getByRole('option', { name: /Sonnet 4\.5/u })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Show fewer' }))
    expect(screen.queryByRole('option', { name: /Sonnet 4\.5/u })).toBeNull()
  })

  it('heads the thinking column with T3’s short name beside the provider', () => {
    host([sonnet], vi.fn())
    expect(window.document.querySelector('[data-matrix-model-effort-model]')?.textContent).toBe('Sonnet 5.5')
  })

  it('right arrow in the search picks the highlighted row; highlighting alone picks nothing', () => {
    const pick = vi.fn()
    const other: PickerRoute = { route: { ...sonnet.route, id: 'claude-plan:claude-opus-5-5', model: 'claude-opus-5-5', name: 'Opus 5.5' } }
    host([sonnet, other], pick, sonnet.route.id)
    const search = screen.getByRole('combobox')
    search.focus()
    const opus = screen.getByRole('option', { name: /Opus 5\.5/u })

    for (let step = 0; step < 3 && !opus.hasAttribute('data-highlighted'); step++) {
      fireEvent.keyDown(search, { key: 'ArrowDown' })
    }

    expect(opus.hasAttribute('data-highlighted')).toBe(true)
    expect(pick).not.toHaveBeenCalled()
    fireEvent.keyDown(search, { key: 'ArrowRight' })
    expect(pick).toHaveBeenCalledExactlyOnceWith(other)
  })
})
