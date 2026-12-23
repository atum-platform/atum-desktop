import { readFileSync } from 'node:fs'
import path from 'node:path'

import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { type ReactNode, useRef } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { I18nProvider } from '@/i18n'

import type { PickerRoute, PickerSection } from './model-picker-sections'
import { SharedAgentModelEffort, SharedAgentModelEffortEmpty, SharedAgentModelPicker } from './shared-agent-model-picker'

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

describe('the list pane with nothing to list (REQ-MODEL-PICKER-REUSE-T3-01)', () => {
  /** The kit's own rules for the classes that decide what is in view, read from the stylesheet the app ships. */
  function kitRules(...names: string[]) {
    const css = readFileSync(path.join(process.cwd(), 'vendor/t3-picker-kit/picker-kit.css'), 'utf8')

    return names.map(name => {
      const rule = new RegExp(`\\.${name}\\{[^}]*\\}`, 'u').exec(css)?.[0]
      expect(rule, name).toBeTruthy()

      return rule!
    }).join('')
  }

  afterEach(() => {
    cleanup()
    document.head.querySelectorAll('style[data-kit-rules]').forEach(each => each.remove())
  })

  function mount(input: { sections: PickerSection[]; providerState?: ReactNode; children?: ReactNode; aside?: ReactNode }) {
    const style = document.createElement('style')
    style.dataset.kitRules = ''
    style.textContent = kitRules('size-full')
    document.head.append(style)

    function Host() {
      const search = useRef<HTMLInputElement>(null)

      return (
        <SharedAgentModelPicker
          aside={input.aside}
          busy={false}
          favorites={[]}
          filter={{ favoritesOnly: false, source: 'claude-plan' }}
          isCurrent={() => false}
          onChoose={() => {}}
          onFilterChange={() => {}}
          onQueryChange={() => {}}
          onToggleFavorite={() => {}}
          providerState={input.providerState}
          query=""
          searchRef={search}
          sections={input.sections}
          sources={[{ id: 'claude-plan', label: 'Claude', ready: false, status: 'error', message: 'Sign in again' }]}
          tooltip={() => 'Changes this assistant'}
        >
          {input.children}
        </SharedAgentModelPicker>
      )
    }

    render(<I18nProvider configClient={null} initialLocale="en"><Host /></I18nProvider>)

    return document.querySelector<HTMLElement>('[data-matrix-model-list]')!
  }

  const fullHeight = (pane: HTMLElement) =>
    [...pane.children].filter(each => getComputedStyle(each).height === '100%')

  it('mounts the kit’s full-height list only with rows, so a state is never pushed below the card', () => {
    // The kit's list does take the pane's whole height: anything drawn after it is out of view.
    const listed = mount({ sections: [{ current: false, id: 'claude', rows: [sonnet] }] })
    expect(fullHeight(listed)).toHaveLength(1)
    expect(listed.querySelector('[data-slot="combobox-list"]')).toBeTruthy()
    expect(listed.querySelector('[data-matrix-model-state]')).toBeNull()
    cleanup()

    for (const sections of [[], [{ current: false, id: 'subscriptions', rows: [], note: 'A note' }]]) {
      const pane = mount({ sections, providerState: <p>Sign in again with Claude</p> })
      expect(fullHeight(pane)).toEqual([])
      expect(pane.querySelector('[data-slot="combobox-list"]')).toBeNull()
      expect(pane.children).toHaveLength(1)
      expect(pane.firstElementChild!.matches('[data-matrix-model-state]')).toBe(true)
      expect(pane.textContent).toBe('Sign in again with Claude')
      cleanup()
    }

    const note = mount({ children: false, sections: [{ id: 'subscriptions', current: false, rows: [], note: 'Assistant unavailable' }] })
    expect(fullHeight(note)).toEqual([])
    expect(note.textContent).toBe('Assistant unavailable')
    cleanup()

    const fallback = mount({ sections: [], children: <p>Cloud</p> })
    expect(fullHeight(fallback)).toEqual([])
    expect(fallback.textContent).toBe('Cloud')
  })

  it('keeps the search in place above a state, and names why the provider is not ready in the rail', () => {
    mount({ sections: [], providerState: <p>State</p> })
    expect(screen.getByPlaceholderText('Search models…')).toBeTruthy()
    expect(document.querySelector('[data-model-picker-provider="claude-plan"] button')!.getAttribute('aria-label'))
      .toMatch(/^Claude.*: Unavailable\. Sign in again$/u)
  })

  it('gives the empty thinking column the same frame as a column of levels', () => {
    mount({
      sections: [{ current: false, id: 'claude', rows: [sonnet] }],
      aside: <SharedAgentModelEffort choice={{ levels: ['low', 'high'], selected: 'high' }} model="GPT-6 Luna" onChange={() => {}} />
    })
    const frame = () => document.querySelector<HTMLElement>('[data-matrix-model-effort-column]')!
    const levels = frame().className
    cleanup()

    mount({ sections: [], providerState: <p>State</p>, aside: <SharedAgentModelEffortEmpty label="Claude" message="Sign in to choose thinking." /> })
    expect(frame().className).toBe(levels)
    expect(frame().textContent).toBe('ThinkingClaudeSign in to choose thinking.')
    expect(frame().querySelector('[role="radio"]')).toBeNull()
  })
})
