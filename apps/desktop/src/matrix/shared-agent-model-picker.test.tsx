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
})
