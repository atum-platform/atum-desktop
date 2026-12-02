import { act, cleanup, render, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { I18nProvider } from '@/i18n'

import type { MatrixAgentView, MatrixRoom, MatrixSnapshot, MatrixUiBridge } from '../../shared/matrix'
import { MATRIX_ASSISTANT_ROOM_TYPE } from '../../shared/matrix-assistant-room'
import type { WorkAgentPlans } from '../../shared/matrix-work'
import type { WorkRelayMachine } from '../../shared/matrix-work-relay'

import { AgentPlaceFor, agentPlacePlansKey, resetAgentPlaceReadsForTests } from './agent-place-icon'
import {
  $agentPlans,
  beginAgentPlansRead,
  bindAgentPlansAccount,
  resetAgentPlansForTests,
  settleAgentPlansRead
} from './agent-plans-store'
import { $agentServed } from './agent-served-store'
import { MatrixRosterConversations } from './roster-conversations'

const owner = '@owner:test'
const mini: WorkRelayMachine = { id: '00000000-0000-4000-8000-0000000000a2', name: 'Mac mini', kind: 'mac-mini', online: true }
const air: WorkRelayMachine = { id: '00000000-0000-4000-8000-0000000000a1', name: 'MacBook Air', kind: 'laptop', online: true }

function plansFor(selection: WorkAgentPlans['selection'], machines: readonly WorkRelayMachine[]): WorkAgentPlans {
  return { published: true, plans: { claude: { state: 'connected' } }, selection, machines: { claude: machines } }
}

const onPlan = (model: string): WorkAgentPlans['selection'] => ({ provider: 'atum-work', plan: 'claude', model, revision: 1 })

function agent(principal: string, extra: Partial<MatrixAgentView> = {}): MatrixAgentView {
  return { principal, userId: `@${principal}:test`, name: principal, isDefault: false, ready: true, hermes: 'ready', atumModel: true, answering: 'cloud', ...extra }
}

function bridge(readAgentPlans: (principal: string) => Promise<WorkAgentPlans | null>) {
  window.atumMatrix = { command: vi.fn(async () => undefined), work: { readAgentPlans } } as unknown as MatrixUiBridge
}

beforeEach(() => {
  $agentServed.set({})
  resetAgentPlansForTests()
  resetAgentPlaceReadsForTests()
})

afterEach(() => {
  cleanup()
  Reflect.deleteProperty(window, 'atumMatrix')
})

const wrap = (node: React.ReactNode) => (
  <I18nProvider configClient={null} initialLocale="en">
    {node}
  </I18nProvider>
)

describe('AgentPlaceFor', () => {
  it('draws the cloud with its label for an agent on an Atum model', async () => {
    bridge(async () => plansFor(null, [mini]))
    const view = render(wrap(<AgentPlaceFor accountUserId={owner} agent={agent('moon')} labelId="place" />))

    await waitFor(() => expect(view.container.querySelector('[data-agent-place="cloud"]')).toBeTruthy())
    expect(view.container.querySelector('#place')?.textContent).toBe('Working in the cloud')
  })

  it('draws the serving Mac with the picker’s machine icon, dimmed while it is off', async () => {
    bridge(async () => plansFor(onPlan('opus'), [{ ...mini, online: false }]))
    const view = render(wrap(<AgentPlaceFor accountUserId={owner} agent={agent('moon')} labelId="place" />))

    const icon = await waitFor(() => {
      const found = view.container.querySelector<HTMLElement>('[data-agent-place="mac"]')
      expect(found).toBeTruthy()

      return found!
    })

    expect(icon.dataset.agentPlaceMachine).toBe('mac-mini')
    expect(icon.dataset.agentPlaceOnline).toBe('false')
    expect(icon.querySelector('svg')?.getAttribute('class')).toContain('opacity-40')
    expect(view.container.querySelector('#place')?.textContent).toBe('Mac mini · asleep')
  })

  it('draws nothing before the read, then the first Mac in the platform’s order for two Macs on (Mac choice 2026-12-03)', async () => {
    let settle: (value: WorkAgentPlans | null) => void = () => undefined
    bridge(() => new Promise(resolve => (settle = resolve)))
    const view = render(wrap(<AgentPlaceFor accountUserId={owner} agent={agent('moon')} labelId="place" />))

    expect(view.container.querySelector('[data-agent-place]')).toBeNull()
    await act(async () => settle(plansFor(onPlan('opus'), [mini, air])))

    const icon = view.container.querySelector<HTMLElement>('[data-agent-place]')

    expect(icon?.dataset.agentPlace).toBe('mac')
    expect(icon?.dataset.agentPlaceMachine).toBe('mac-mini')
    expect(view.container.querySelector('#place')?.textContent).toBe('Mac mini · Automatic')
  })

  it('follows the latest served receipt in the agent’s chat (agent-turns/1.7), not the viewing Mac', async () => {
    bridge(async () => plansFor(onPlan('opus'), [mini, { ...air, thisMac: true }]))
    const view = render(wrap(<AgentPlaceFor accountUserId={owner} agent={agent('moon')} labelId="place" />))

    await waitFor(() => expect(view.container.querySelector('#place')?.textContent).toBe('Mac mini · Automatic'))
    act(() => $agentServed.set({ moon: { place: 'mac', deviceServiceId: air.id, at: 2 } }))
    expect(view.container.querySelector('#place')?.textContent).toBe('MacBook Air · Automatic')
    expect(view.container.querySelector<HTMLElement>('[data-agent-place]')?.dataset.agentPlaceMachine).toBe('laptop')
  })

  it('draws nothing after a failed read', async () => {
    bridge(async () => null)
    const view = render(wrap(<AgentPlaceFor accountUserId={owner} agent={agent('moon')} />))

    await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })
    expect(view.container.querySelector('[data-agent-place]')).toBeNull()
  })

  it('reuses the pickers’ shared entry and reads once for many surfaces', async () => {
    const read = vi.fn(async () => plansFor(null, []))
    bridge(read)
    const key = agentPlacePlansKey(owner, 'moon')
    const started = beginAgentPlansRead(key)
    settleAgentPlansRead(started, plansFor(onPlan('opus'), [air]))

    const view = render(
      wrap(
        <>
          <AgentPlaceFor accountUserId={owner} agent={agent('moon')} />
          <AgentPlaceFor accountUserId={owner} agent={agent('moon')} />
        </>
      )
    )

    // The entry already says MacBook Air; the one background read then settles (cloud here).
    expect(read).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(view.container.querySelectorAll('[data-agent-place="cloud"]')).toHaveLength(2))
    expect(Object.keys($agentPlans.get())).toEqual([key])
  })

  it('reads again when the account is bound after its first read began, and draws the place', async () => {
    // The window's first rows can read before the snapshot binds the account; the binding retires that read.
    let first: (value: WorkAgentPlans) => void = () => {}
    const read = vi
      .fn<(principal: string) => Promise<WorkAgentPlans | null>>()
      .mockImplementationOnce(() => new Promise(resolve => (first = resolve)))
      .mockImplementation(async () => plansFor(null, [mini]))
    bridge(read)
    const view = render(wrap(<AgentPlaceFor accountUserId={owner} agent={agent('moon')} />))

    await waitFor(() => expect(read).toHaveBeenCalledTimes(1))
    act(() => bindAgentPlansAccount(owner))
    await act(async () => first(plansFor(null, [mini])))

    await waitFor(() => expect(view.container.querySelector('[data-agent-place="cloud"]')).toBeTruthy())
    expect(read).toHaveBeenCalledTimes(2)
  })

  it('reads nothing for an agent this Mac answers for and draws nothing', () => {
    const read = vi.fn(async () => plansFor(null, []))
    bridge(read)
    const view = render(wrap(<AgentPlaceFor accountUserId={owner} agent={agent('moon', { macRole: 'answering' })} />))

    expect(read).not.toHaveBeenCalled()
    expect(view.container.querySelector('[data-agent-place]')).toBeNull()
  })
})

describe('the roster row', () => {
  /** Owner 2026-11-29: the place icon sits at the row's bottom right, under the unread badge. */
  const assistantRoom = (principal: string, extra: Partial<MatrixRoom> = {}): MatrixRoom => ({
    id: `!${principal}:test`,
    name: principal,
    membership: 'join',
    encrypted: true,
    roomType: MATRIX_ASSISTANT_ROOM_TYPE,
    agentPrincipal: principal,
    participants: [
      { userId: owner, membership: 'join' },
      { userId: `@${principal}:test`, membership: 'join' }
    ],
    ...extra
  })

  const said = (text: string): Partial<MatrixRoom> => ({ preview: { kind: 'text', text, own: false, at: 1 } })

  function snapshot(rooms: Record<string, Partial<MatrixRoom>> = {}, extra: Partial<MatrixSnapshot> = {}): MatrixSnapshot {
    return {
      state: 'ready',
      identity: { userId: owner, deviceId: 'OWNER' },
      ownProfile: { userId: owner, displayName: 'Owner', avatarMxc: null },
      agents: [agent('sky', { name: 'Sky' }), agent('mini', { name: 'Mini' }), agent('lap', { name: 'Lap' })],
      rooms: ['sky', 'mini', 'lap'].map(principal => assistantRoom(principal, rooms[principal])),
      ...extra
    } as MatrixSnapshot
  }

  const roster = (value: MatrixSnapshot) =>
    render(
      wrap(
        <MatrixRosterConversations
          assistantOpening={false}
          cloudOnly
          fail={vi.fn()}
          onOpen={vi.fn()}
          openAgentChat={vi.fn()}
          openAssistant={vi.fn()}
          snapshot={value}
        />
      )
    )

  /** The row's second line: the one holding its preview. */
  const secondLine = (row: HTMLElement) => row.querySelector('[data-roster-preview]')!.parentElement!

  it('puts the place in the second line’s trailing slot, under the badge, after a preview that truncates', async () => {
    bridge(async () => plansFor(null, [mini]))
    const long = 'Three sources agree on the date, and the fourth one only disagrees about the time zone it was written in.'
    const view = roster(snapshot({ sky: { ...said(long), unreadNotifications: 3 }, mini: { ...said('Done.'), highlights: 1 } }))
    const row = (principal: string) => view.container.querySelector<HTMLElement>(`[data-matrix-agent="${principal}"]`)!

    await waitFor(() => expect(row('sky').querySelector('[data-agent-place]')).toBeTruthy())

    for (const principal of ['sky', 'mini']) {
      const line = secondLine(row(principal))
      const preview = line.querySelector('[data-roster-preview]')!
      const slot = line.querySelector('[data-roster-place]')!
      // The trailing slot: last in the line, right after the preview, holding the icon.
      expect(line.lastElementChild).toBe(slot)
      expect(preview.nextElementSibling).toBe(slot)
      expect(slot.querySelector('[data-agent-place]')?.getAttribute('data-agent-place')).toBe('cloud')
      // The preview gives way and ends in an ellipsis; the slot never shrinks.
      expect(preview.className).toMatch(/\bmin-w-0\b/)
      expect(preview.className).toMatch(/\bflex-1\b/)
      expect(preview.className).toMatch(/\btruncate\b/)
      expect(slot.className).toMatch(/\bshrink-0\b/)
      // The badge moved up beside the name; nothing but the place shares the preview's line.
      const badge = row(principal).querySelector('[data-roster-unread]')!
      expect(line.contains(badge)).toBe(false)
      expect(line.previousElementSibling?.contains(badge)).toBe(true)
    }

    expect(row('sky').querySelector('[data-roster-preview]')?.textContent).toBe(long)
    expect(row('sky').querySelector('[data-roster-unread]')?.getAttribute('data-roster-unread')).toBe('count')
    expect(row('mini').querySelector('[data-roster-unread]')?.getAttribute('data-roster-unread')).toBe('mention')
    // The name keeps its own line with nothing wedged after it.
    expect(row('sky').querySelector('[data-roster-name]')).toBeNull()
  })

  it('keeps the place at the bottom right with no badge, and with neither a preview nor a badge', async () => {
    bridge(async () => plansFor(null, [mini]))
    const view = roster(snapshot({ sky: said('Draft two is in Drive.'), mini: {} }))
    const row = (principal: string) => view.container.querySelector<HTMLElement>(`[data-matrix-agent="${principal}"]`)!

    await waitFor(() => expect(row('mini').querySelector('[data-agent-place]')).toBeTruthy())

    expect(row('sky').querySelector('[data-roster-unread]')).toBeNull()
    expect(secondLine(row('sky')).lastElementChild?.matches('[data-roster-place]')).toBe(true)

    // No preview (and no title to stand in for one): an empty preview still holds the line, so the
    // icon keeps the bottom-right corner rather than climbing up beside the name.
    const bare = secondLine(row('mini'))
    expect(bare.querySelector('[data-roster-preview]')?.textContent).toBe('')
    expect(bare.lastElementChild?.querySelector('[data-agent-place]')).toBeTruthy()
    expect(row('mini').querySelector('[data-roster-unread]')).toBeNull()
  })

  it('keeps one line and the badge in its usual place until the place is known', () => {
    bridge(() => new Promise<WorkAgentPlans | null>(() => undefined))
    const view = roster(snapshot({ sky: { unreadNotifications: 2 } }))
    const row = view.container.querySelector<HTMLElement>('[data-matrix-agent="sky"]')!

    expect(row.querySelector('[data-roster-place]')).toBeNull()
    expect(secondLine(row).lastElementChild?.matches('[data-roster-unread]')).toBe(true)
  })

  it('leaves people and group rows as they were: badge at the end of the preview’s line, no place', async () => {
    bridge(async () => plansFor(null, [mini]))

    const person: MatrixRoom = {
      id: '!eve:test',
      name: 'Eve',
      membership: 'join',
      encrypted: true,
      direct: true,
      unreadNotifications: 4,
      lastActiveAt: 2,
      ...said('See you tomorrow'),
      participants: [
        { userId: owner, membership: 'join' },
        { userId: '@eve:test', membership: 'join' }
      ]
    }

    const group: MatrixRoom = { id: '!team:test', name: 'Team', membership: 'join', encrypted: true, lastActiveAt: 1, highlights: 1, ...said('Lunch?') }

    const value = snapshot()
    value.rooms = [...value.rooms, person, group]
    const view = roster(value)

    await waitFor(() => expect(view.container.querySelector('[data-matrix-agent="sky"] [data-agent-place]')).toBeTruthy())

    for (const id of ['!eve:test', '!team:test']) {
      const row = view.container.querySelector<HTMLElement>(`[data-matrix-room="${id}"]`)!
      expect(row.querySelector('[data-roster-place]')).toBeNull()
      expect(row.querySelector('[data-agent-place]')).toBeNull()
      expect(secondLine(row).lastElementChild?.matches('[data-roster-unread]')).toBe(true)
    }
  })

  it('shows each assistant’s place and names it to screen readers', async () => {
    bridge(async principal =>
      principal === 'sky'
        ? plansFor(null, [mini])
        : principal === 'mini'
          ? plansFor(onPlan('opus'), [mini])
          : plansFor(onPlan('opus'), [{ ...mini, online: false }, air])
    )

    const view = render(
      wrap(
        <MatrixRosterConversations
          assistantOpening={false}
          cloudOnly
          fail={vi.fn()}
          onOpen={vi.fn()}
          openAgentChat={vi.fn()}
          openAssistant={vi.fn()}
          snapshot={snapshot()}
        />
      )
    )

    const row = (principal: string) => view.container.querySelector<HTMLElement>(`[data-matrix-agent="${principal}"]`)!

    await waitFor(() => expect(row('lap').querySelector('[data-agent-place]')).toBeTruthy())
    expect(row('sky').querySelector('[data-roster-place] [data-agent-place]')?.getAttribute('data-agent-place')).toBe('cloud')
    expect(row('mini').querySelector('[data-agent-place]')?.getAttribute('data-agent-place-machine')).toBe('mac-mini')
    expect(row('lap').querySelector('[data-agent-place]')?.getAttribute('data-agent-place-machine')).toBe('laptop')

    const button = row('mini').querySelector<HTMLElement>('[data-roster-row]')!
    const described = (button.getAttribute('aria-describedby') ?? '').split(' ').map(id => window.document.getElementById(id)?.textContent)
    expect(described).toContain('Mac mini · Automatic')
    // Icon only: the words are for screen readers, never shown in the row.
    expect(row('mini').querySelector('[data-roster-place] .sr-only')?.textContent).toBe('Mac mini · Automatic')
  })
})
