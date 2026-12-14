import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { I18nProvider } from '@/i18n'
import { en } from '@/i18n/en'
import { vi as viCopy } from '@/i18n/vi'

import type { MatrixSnapshot, MatrixUiBridge } from '../../shared/matrix'

import { NewAssistantButton } from './agent-roster'
import { MatrixRosterConversations } from './roster-conversations'
import { DiscoverRosterButton } from './roster-foot-button'

const owner = '@owner:test'

afterEach(() => {
  cleanup()
  Reflect.deleteProperty(window, 'atumMatrix')
})

function snapshot(): MatrixSnapshot {
  return {
    state: 'ready',
    identity: { userId: owner, deviceId: 'OWNER' },
    assistant: { userId: '@atum:test', deviceId: 'ATUM' },
    agents: [{ principal: 'default', userId: '@atum:test', isDefault: true, ready: true, hermes: 'ready', atumModel: true }],
    rooms: [
      {
        id: '!eve:test',
        name: 'Eve',
        membership: 'join',
        encrypted: true,
        direct: true,
        participants: [
          { userId: owner, membership: 'join' },
          { userId: '@eve:test', membership: 'join' }
        ]
      }
    ],
    roomId: null,
    messages: [],
    error: null
  }
}

function setup(locale: 'en' | 'vi' = 'en') {
  const openDiscover = vi.fn()
  window.atumMatrix = { command: vi.fn().mockResolvedValue(null) } as unknown as MatrixUiBridge

  const content = (query: string) => (
    <I18nProvider configClient={null} initialLocale={locale}>
      <MatrixRosterConversations
        agentActions={<NewAssistantButton onClick={() => undefined} />}
        assistantOpening={false}
        fail={() => undefined}
        onOpen={() => undefined}
        openAgentChat={() => undefined}
        openAssistant={() => undefined}
        query={query}
        snapshot={snapshot()}
      >
        <DiscoverRosterButton onClick={openDiscover} />
      </MatrixRosterConversations>
    </I18nProvider>
  )

  const view = render(content(''))

  return { openDiscover, search: (query: string) => view.rerender(content(query)) }
}

const roster = () => window.document.querySelector<HTMLElement>('[data-matrix-roster-conversations]')!

describe('the chats’ Discover row (REQ-CHATS-DISCOVER-FOOTER-01)', () => {
  it('closes the chat rows with the rail’s own Discover label, and opens Discover', () => {
    const { openDiscover } = setup()

    const discover = within(roster()).getByRole('button', { name: en.matrixShell.discover })
    const rows = [...roster().querySelectorAll('[data-roster-row], [data-matrix-room]')]
    // After the chats (Eve's row), the very last row.
    expect(rows.indexOf(roster().querySelector('[data-matrix-room="!eve:test"]')!)).toBeGreaterThanOrEqual(0)
    expect(rows.at(-1)).toBe(discover)
    expect(discover.closest('[data-atum-chats-foot]')).toBeTruthy()
    expect(discover.hasAttribute('data-atum-roster-discover')).toBe(true)

    fireEvent.click(discover)
    expect(openDiscover).toHaveBeenCalledOnce()
  })

  it('wears New assistant’s row: the same classes, the dashed circle, and a different glyph', () => {
    setup()

    const discover = screen.getByRole('button', { name: en.matrixShell.discover })
    const create = roster().querySelector<HTMLElement>('[data-atum-create-agent]')!

    expect(discover.className).toBe(create.className)
    expect(discover.parentElement?.className).toBe(create.parentElement?.className)
    expect(discover.firstElementChild?.className).toBe(create.firstElementChild?.className)
    expect(create.closest('[data-atum-agents-foot]')).toBeTruthy()
  })

  it('reads in the person’s language', () => {
    setup('vi')

    expect(within(roster()).getByRole('button', { name: viCopy.matrixShell.discover })).toBeTruthy()
  })

  it('stands down while searching, as New assistant does', () => {
    const { search } = setup()

    search('eve')
    expect(within(roster()).queryByRole('button', { name: en.matrixShell.discover })).toBeNull()
    expect(roster().querySelector('[data-atum-create-agent]')).toBeNull()

    search('')
    expect(within(roster()).getByRole('button', { name: en.matrixShell.discover })).toBeTruthy()
  })
})
