import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { $companySpacePreferences, companySpacePreferences, patchCompanySpacePreferences } from '../../company-space-store'
import { $teamSpaceDetailPane } from '../detail-pane'

import { $waveAAvailability } from './client'
import { $waveABoardPrefs, cardInView, defaultWaveABoardPrefs, type WaveABoardPrefs } from './state'
import { approval, BOT, id, renderBoard, SCOPE, waveAServer, waveCard } from './wave-a-test-support'

/*
 * Regressions for the Round 1 review of the Wave B board (REQ-TEAMSPACE-ARCH-01). The transport halves of
 * P1-1 (an HTML 404) and P1-2 (a page above 2 MiB) live in electron/matrix/company-board-wave-a.test.ts.
 */

beforeEach(() => {
  $waveABoardPrefs.set({})
  $waveAAvailability.set({})
  $companySpacePreferences.set({})
  $teamSpaceDetailPane.set(null)
})

afterEach(() => {
  cleanup()
  delete (window as unknown as { atumMatrix?: unknown }).atumMatrix
})

function usePrefs(patch: Partial<WaveABoardPrefs>) {
  $waveABoardPrefs.set({ [`wave-a:${SCOPE}`]: { ...defaultWaveABoardPrefs(), ...patch } })
}

async function openCard(title: string) {
  fireEvent.click(await screen.findByText(title, { selector: '[data-wave-a-card] *' }))

  const inspector = await screen.findByRole('complementary', { name: 'Task details' })
  await within(inspector).findByText(title, { selector: '[data-wave-a-title]' })

  return inspector
}

function groupCount(container: HTMLElement, group: string): string | null | undefined {
  return container.querySelector(`[data-wave-a-group="${group}"] [data-wave-a-group-count]`)?.textContent
}

const SEARCH = { category: 'research', label: 'Research', autoComplete: false, spendsMoney: false, externalSend: false }

function nativeAdapter(commandBoard: (...args: never[]) => unknown) {
  const adapter = Object.fromEntries([
    'readBoardView', 'listBoard', 'readBoardCard', 'searchBoard', 'readBoardActivity', 'openBoardAttachment',
    'readProjectBrain', 'correctProjectBrain', 'openCitation', 'readAI', 'configureAI', 'readWallet', 'readPacks',
    'createOrder', 'readOrder', 'openOrder', 'fundFromMember', 'readPendingFund'
  ].map(name => [name, vi.fn()]))

  ;(window as unknown as { atumMatrix?: unknown }).atumMatrix = { companyDesktop: { ...adapter, commandBoard } }
}

describe('P1-1: the flag-off board never flashes the Wave A loader', () => {
  it('renders the existing board on the first frame when the preload has no Wave A bridge', () => {
    ;(window as unknown as { atumMatrix?: unknown }).atumMatrix = { companies: {} }

    const { container } = renderBoard()

    // Synchronously: no probe, no loader, the existing board already in place.
    expect(container.querySelector('[data-wave-a-board-state]')).toBeNull()
    expect(container.querySelector('[data-company-board]')).not.toBeNull()
  })

  it('remembers availability per account and company, not per company alone', async () => {
    const server = waveAServer({ cards: [waveCard(1, { title: 'Other account task' })] })
    $waveAAvailability.set({ 'another-account-scope': 'off' })

    const { container } = renderBoard({ client: server.client })

    expect(container.querySelector('[data-wave-a-board-state="probing"]')).not.toBeNull()
    expect(await screen.findByText('Other account task')).toBeTruthy()
    expect($waveAAvailability.get()).toEqual({ 'another-account-scope': 'off', [SCOPE]: 'on' })
  })
})

describe('P1-3: refusals clear what the board showed', () => {
  it('clears the tasks, closes the open task and says why when Refresh is refused', async () => {
    const server = waveAServer({ cards: [waveCard(1, { title: 'Secret plan' }), waveCard(2, { title: 'Other plan' })] })
    const { container } = renderBoard({ client: server.client })
    await openCard('Secret plan')

    server.fail('list', 'denied')
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }))

    expect(await screen.findByText('You don’t have access to this board.')).toBeTruthy()
    expect(container.querySelector('[data-wave-a-board-state="denied"]')).not.toBeNull()
    expect(screen.queryByText('Secret plan')).toBeNull()
    expect(screen.queryByText('Other plan')).toBeNull()
    expect(screen.queryByRole('complementary', { name: 'Task details' })).toBeNull()
    expect(companySpacePreferences(SCOPE).selectedCardId).toBeNull()
  })

  it('drops the seeded card and says it is gone when the fresh read answers 404', async () => {
    const server = waveAServer({ cards: [waveCard(1, { title: 'Deleted elsewhere' }), waveCard(2, { title: 'Still here' })] })
    const { container } = renderBoard({ client: server.client })
    await screen.findByText('Deleted elsewhere')

    server.cards.delete(id(1))
    fireEvent.click(screen.getByText('Deleted elsewhere'))

    const inspector = await screen.findByRole('complementary', { name: 'Task details' })
    expect(await within(inspector).findByText('This task was deleted or is no longer shared with you.')).toBeTruthy()
    expect(inspector.querySelector('[data-wave-a-title]')).toBeNull()
    expect(within(inspector).queryByText('Deleted elsewhere')).toBeNull()

    // The board forgets it too, and its group count follows.
    await waitFor(() => expect(container.querySelector(`[data-wave-a-card="${id(1)}"]`)).toBeNull())
    expect(groupCount(container, 'backlog')).toBe('1')

    fireEvent.click(within(inspector).getByRole('button', { name: 'Close' }))
    await waitFor(() => expect(screen.queryByRole('complementary', { name: 'Task details' })).toBeNull())
  })
})

describe('P1-4: a fresher answer at the same revision reaches the open task', () => {
  it('shows a decision made elsewhere and unblocks assignment on Refresh, though the revision did not move', async () => {
    const ask = approval(1, { kind: 'workspace_tools', summary: 'Run research tools', payload: { agentId: BOT, category: 'research' } })

    const server = waveAServer({
      cards: [waveCard(1, { title: 'Research rivals', revision: 4, requiresApproval: true, approvals: [ask] })],
      options: { agentIds: [BOT], categories: [SEARCH] }
    })

    renderBoard({ agents: [{ agentId: BOT, name: 'Gemini 4 Neon' }], client: server.client })
    const inspector = await openCard('Research rivals')

    fireEvent.click(within(inspector).getByRole('button', { name: 'Delegate to a bot' }))
    await within(inspector).findByRole('combobox', { name: 'Bot' })
    expect((within(inspector).getByRole('button', { name: 'Assign' }) as HTMLButtonElement).disabled).toBe(true)

    // The second reviewer approves on another Mac: approval decisions leave card.revision unchanged.
    const stored = server.cards.get(id(1))!
    stored.approvals = [{ ...stored.approvals[0]!, state: 'approved', decidedAt: new Date().toISOString() }]
    expect(stored.revision).toBe(4)

    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }))

    await waitFor(() => expect(within(inspector).getByRole('article', { name: /Workspace tools/ })
      .getAttribute('data-wave-a-approval-state')).toBe('approved'))
    await waitFor(() => expect((within(inspector).getByRole('button', { name: 'Assign' }) as HTMLButtonElement).disabled).toBe(false))
  })

  it('takes the re-read after its own decision even when the revision is unchanged', async () => {
    const ask = approval(1)
    const server = waveAServer({ cards: [waveCard(1, { title: 'Send it', revision: 7, approvals: [ask] })] })
    renderBoard({ client: server.client })
    const inspector = await openCard('Send it')

    fireEvent.click(within(inspector).getByRole('button', { name: 'Approve' }))

    await waitFor(() => expect(within(inspector).getByRole('article', { name: /External send/ })
      .getAttribute('data-wave-a-approval-state')).toBe('approved'))
    expect(server.cards.get(id(1))!.revision).toBe(7)
  })
})

describe('P1-5: edits that leave the lens or filter leave the list', () => {
  it('takes a snoozed card out of Triage at once, with the count, and the Shell agrees', async () => {
    usePrefs({ lens: 'triage' })
    const triage = { status: 'suggested', stateGroup: 'triage', ball: { kind: 'human', reason: 'triage', actor: null } } as const
    const server = waveAServer({ cards: [waveCard(1, { title: 'Idea one', ...triage }), waveCard(2, { title: 'Idea two', ...triage })] })
    const { container } = renderBoard({ client: server.client })
    const inspector = await openCard('Idea one')
    expect(groupCount(container, 'triage')).toBe('2')

    fireEvent.click(within(inspector).getByRole('button', { name: 'Until tomorrow' }))

    await waitFor(() => expect(container.querySelector(`[data-wave-a-card="${id(1)}"]`)).toBeNull())
    expect(groupCount(container, 'triage')).toBe('1')
    expect(screen.getByText('1 task')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }))
    await waitFor(() => expect(server.commands('list')).toHaveLength(2))
    expect(container.querySelector(`[data-wave-a-card="${id(1)}"]`)).toBeNull()
    expect(groupCount(container, 'triage')).toBe('1')
  })

  it('takes a card out of a label-filtered view when that label is removed', async () => {
    usePrefs({ filters: { label: 'finance' } })

    const server = waveAServer({
      cards: [waveCard(1, { title: 'Budget', labels: ['finance'] }), waveCard(2, { title: 'Payroll', labels: ['finance'] })]
    })

    const { container } = renderBoard({ client: server.client })
    const inspector = await openCard('Budget')
    expect(groupCount(container, 'backlog')).toBe('2')

    fireEvent.click(within(inspector).getByRole('button', { name: 'Remove label finance' }))

    await waitFor(() => expect(container.querySelector(`[data-wave-a-card="${id(1)}"]`)).toBeNull())
    expect(groupCount(container, 'backlog')).toBe('1')
    expect(server.cards.get(id(1))!.labels).toEqual([])
  })

  it('decides lens membership the way the Shell read does', () => {
    const now = Date.parse('2026-12-07T12:00:00Z')
    const snoozed = waveCard(1, { status: 'suggested', snoozedUntil: '2026-12-08T02:00:00Z' })
    const woke = waveCard(1, { status: 'suggested', snoozedUntil: '2026-12-07T02:00:00Z' })

    expect(cardInView(snoozed, { lens: 'triage', filters: {} }, undefined, now)).toBe(false)
    expect(cardInView(woke, { lens: 'triage', filters: {} }, undefined, now)).toBe(true)
    expect(cardInView(waveCard(1, { priority: 'low' }), { lens: 'board', filters: { priority: 'high' } })).toBe(false)
    expect(cardInView(waveCard(1, { ball: { kind: 'bot', reason: 'bot_running', actor: BOT } }), { lens: 'running', filters: {} })).toBe(true)

    const mine = waveCard(1, { ball: { kind: 'human', reason: 'needs_action', actor: 'member-lan' } })
    expect(cardInView(mine, { lens: 'needs_me', filters: {} }, 'member-lan')).toBe(true)
    expect(cardInView(mine, { lens: 'waiting', filters: {} }, 'member-lan')).toBe(false)
    // Without knowing who is looking, a viewer-relative lens is left to the Shell's own read.
    expect(cardInView(mine, { lens: 'needs_me', filters: {} })).toBeUndefined()
  })
})

describe('P1-6: task links and owner/due editing on the Wave A board', () => {
  it('opens a task link in the Wave A inspector through the workspace selection', async () => {
    const server = waveAServer({ cards: [waveCard(1, { title: 'First' }), waveCard(2, { title: 'Linked task' })] })
    renderBoard({ client: server.client })
    await screen.findByText('First')

    // What company-workspace does for a board link.
    act(() => patchCompanySpacePreferences(SCOPE, { tab: 'board', selectedCardId: id(2) }))

    const inspector = await screen.findByRole('complementary', { name: 'Task details' })
    expect(await within(inspector).findByText('Linked task', { selector: '[data-wave-a-title]' })).toBeTruthy()
  })

  it('opens a link that arrived before the board mounted, even for a card off the first page', async () => {
    const server = waveAServer({
      cards: [waveCard(1, { title: 'On the page' }), waveCard(2, { title: 'Done long ago', status: 'done', stateGroup: 'completed' })]
    })

    usePrefs({ lens: 'running' })
    patchCompanySpacePreferences(SCOPE, { tab: 'board', selectedCardId: id(2) })
    renderBoard({ client: server.client })

    const inspector = await screen.findByRole('complementary', { name: 'Task details' })
    expect(await within(inspector).findByText('Done long ago', { selector: '[data-wave-a-title]' })).toBeTruthy()
  })

  it('edits owners and the due date on the existing board command, and keeps the answers', async () => {
    const server = waveAServer({ cards: [waveCard(1, { title: 'Plan offsite', revision: 3, participants: ['member-lan'] })] })

    const commandBoard = vi.fn(async (_company: string, command: { cardId: string; patch?: Record<string, unknown> }) => {
      const patch = command.patch ?? {}
      const due = patch.due as { date: string } | null | undefined

      server.touch(command.cardId, {
        ...('owners' in patch ? { owners: patch.owners as string[], primaryOwner: patch.primaryOwner as string | null } : {}),
        ...('due' in patch ? { due: due ? { kind: 'date' as const, date: due.date } : null } : {})
      })

      return { card: {} }
    })

    nativeAdapter(commandBoard as never)
    renderBoard({ client: server.client })
    const inspector = await openCard('Plan offsite')

    fireEvent.keyDown(within(inspector).getByRole('button', { name: 'Choose owners: Unassigned' }), { key: 'Enter' })
    fireEvent.click(within(await screen.findByRole('menu')).getByRole('menuitemcheckbox', { name: 'Minh' }))

    await waitFor(() => expect(commandBoard).toHaveBeenCalledTimes(1))
    expect(commandBoard).toHaveBeenLastCalledWith(expect.any(String), expect.objectContaining({
      operation: 'patch', cardId: id(1), expectedCardRevision: 3,
      patch: { owners: ['member-minh'], primaryOwner: 'member-minh', participants: ['member-lan'] }
    }), '1.1')
    await waitFor(() => expect(server.cards.get(id(1))!.owners).toEqual(['member-minh']))

    // The menu stays open between picks (as on the existing board); close it, then the trigger names the owner.
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())
    expect(await within(inspector).findByRole('button', { name: 'Choose owners: Minh' })).toBeTruthy()

    fireEvent.change(within(inspector).getByLabelText('Due'), { target: { value: '2026-12-20' } })

    await waitFor(() => expect(commandBoard).toHaveBeenCalledTimes(2))
    expect(commandBoard).toHaveBeenLastCalledWith(expect.any(String), expect.objectContaining({
      expectedCardRevision: 4,
      patch: { due: expect.objectContaining({ kind: 'date', date: '2026-12-20', originalText: '2026-12-20' }) }
    }), '1.1')
    await waitFor(() => expect((within(inspector).getByLabelText('Due') as HTMLInputElement).value).toBe('2026-12-20'))
    expect(server.cards.get(id(1))!.due).toEqual({ kind: 'date', date: '2026-12-20' })

    fireEvent.click(within(inspector).getByRole('button', { name: 'Clear due date' }))
    await waitFor(() => expect(server.cards.get(id(1))!.due).toBeNull())
    expect(commandBoard).toHaveBeenLastCalledWith(expect.any(String), expect.objectContaining({
      expectedCardRevision: 5, patch: { due: null }
    }), '1.1')
  })

  it('names an unlisted bot plainly, never by a fragment of its id', async () => {
    const server = waveAServer({
      cards: [waveCard(1, { title: 'Bot task', executorBot: BOT, ball: { kind: 'bot', reason: 'bot_running', actor: BOT } })]
    })

    renderBoard({ client: server.client })
    await screen.findByText('Bot task')

    expect(screen.getAllByText(/Company bot/).length).toBeGreaterThan(0)
    expect(screen.queryByText(new RegExp(`Bot ${BOT.slice(0, 4)}`))).toBeNull()
  })
})
