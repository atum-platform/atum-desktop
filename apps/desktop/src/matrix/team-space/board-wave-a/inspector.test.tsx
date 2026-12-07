import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { $companySpacePreferences } from '../../company-space-store'
import { $teamSpaceDetailPane } from '../detail-pane'

import { $waveAAvailability } from './client'
import { requiredApprovalKind } from './inspector'
import { $waveABoardPrefs } from './state'
import { approval, BOT, id, renderBoard, waveAServer, waveCard } from './wave-a-test-support'

beforeEach(() => {
  $waveABoardPrefs.set({})
  $waveAAvailability.set({})
  $companySpacePreferences.set({})
  $teamSpaceDetailPane.set(null)
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  delete (window as unknown as { atumMatrix?: unknown }).atumMatrix
})

async function openCard(title: string) {
  fireEvent.click(await screen.findByText(title))

  const inspector = await screen.findByRole('complementary', { name: 'Task details' })
  await within(inspector).findByText(title, { selector: '[data-wave-a-title]' })

  return inspector
}

describe('Task inspector: patches at a revision', () => {
  it('sets priority optimistically with the card’s revision and keeps the answer', async () => {
    const server = waveAServer({ cards: [waveCard(1, { title: 'Pitch deck', revision: 4 })] })
    renderBoard({ client: server.client })
    const inspector = await openCard('Pitch deck')

    fireEvent.change(within(inspector).getByRole('combobox', { name: 'Priority' }), { target: { value: 'urgent' } })

    await waitFor(() => expect(server.commands('patch')).toHaveLength(1))
    expect(server.commands('patch')[0]).toEqual({ operation: 'patch', cardId: id(1), expectedRevision: 4, patch: { priority: 'urgent' } })
    await waitFor(() => expect(server.cards.get(id(1))!.revision).toBe(5))
    expect((within(inspector).getByRole('combobox', { name: 'Priority' }) as HTMLSelectElement).value).toBe('urgent')
  })

  it('shows a 409 as “changed since you opened it”, rolls back, and reloads on request', async () => {
    const server = waveAServer({ cards: [waveCard(1, { title: 'Budget', labels: ['finance'] })] })
    renderBoard({ client: server.client })
    const inspector = await openCard('Budget')

    // Someone else edits the card after it was opened.
    server.touch(id(1), { title: 'Budget v2' })
    fireEvent.click(within(inspector).getByRole('button', { name: 'Remove label finance' }))

    expect((await within(inspector).findByRole('alert')).textContent).toContain('This task changed since you opened it.')
    expect(within(inspector).getByText('finance')).toBeTruthy()

    fireEvent.click(within(inspector).getByRole('button', { name: 'Reload task' }))
    expect(await within(inspector).findByText('Budget v2', { selector: '[data-wave-a-title]' })).toBeTruthy()
    await waitFor(() => expect(inspector.querySelector('[data-wave-a-conflict]')).toBeNull())

    // The retry now carries the fresh revision and applies.
    fireEvent.click(within(inspector).getByRole('button', { name: 'Remove label finance' }))
    await waitFor(() => expect(server.cards.get(id(1))!.labels).toEqual([]))
    expect(server.commands('patch').at(-1)).toMatchObject({ expectedRevision: 2, patch: { labels: [] } })
  })

  it('adds a label, cancels and restores a task', async () => {
    const server = waveAServer({ cards: [waveCard(1, { title: 'Launch' })] })
    renderBoard({ client: server.client })
    const inspector = await openCard('Launch')

    const label = within(inspector).getByRole('textbox', { name: 'Add label' })
    fireEvent.change(label, { target: { value: 'q1' } })
    fireEvent.submit(label.closest('form')!)
    await waitFor(() => expect(server.cards.get(id(1))!.labels).toEqual(['q1']))

    fireEvent.click(within(inspector).getByRole('button', { name: 'Cancel task' }))
    await waitFor(() => expect(server.cards.get(id(1))!.status).toBe('cancelled'))
    fireEvent.click(await within(inspector).findByRole('button', { name: 'Restore to To do' }))
    await waitFor(() => expect(server.cards.get(id(1))!.status).toBe('to_do'))
    expect(server.commands('patch').map(command => command.operation === 'patch' && command.patch)).toEqual([
      { labels: ['q1'] }, { status: 'cancelled' }, { status: 'to_do' }
    ])
  })

  it('snoozes a triage card and marks it a duplicate by key', async () => {
    const server = waveAServer({
      cards: [
        waveCard(1, { title: 'Idea', status: 'suggested', stateGroup: 'triage', ball: { kind: 'human', reason: 'triage', actor: null } }),
        waveCard(2, { title: 'Original idea' })
      ]
    })

    renderBoard({ client: server.client })
    const inspector = await openCard('Idea')

    fireEvent.click(within(inspector).getByRole('button', { name: 'Until tomorrow' }))
    await waitFor(() => expect(server.cards.get(id(1))!.snoozedUntil).toBeTruthy())

    const field = within(inspector).getByRole('textbox', { name: 'Duplicate of: Task key' })
    fireEvent.change(field, { target: { value: '2' } })
    fireEvent.submit(field.closest('form')!)

    await waitFor(() => expect(server.cards.get(id(1))!.duplicateOfCard).toBe(id(2)))
    expect(server.commands('key').at(-1)).toEqual({ operation: 'key', shortKey: 'TSK-2' })
    expect(await within(inspector).findByText('Original idea')).toBeTruthy()
  })

  it('moves status through the existing native board command, then re-reads the card', async () => {
    const server = waveAServer({ cards: [waveCard(1, { title: 'Move me', revision: 2 })] })

    const commandBoard = vi.fn(async () => {
      server.touch(id(1), { status: 'in_progress' })

      return { card: {} }
    })

    const adapter = Object.fromEntries([
      'readBoardView', 'listBoard', 'readBoardCard', 'searchBoard', 'readBoardActivity', 'openBoardAttachment',
      'readProjectBrain', 'correctProjectBrain', 'openCitation', 'readAI', 'configureAI', 'readWallet', 'readPacks',
      'createOrder', 'readOrder', 'openOrder', 'fundFromMember', 'readPendingFund'
    ].map(name => [name, vi.fn()]))

    ;(window as unknown as { atumMatrix?: unknown }).atumMatrix = { companyDesktop: { ...adapter, commandBoard } }
    renderBoard({ client: server.client })
    const inspector = await openCard('Move me')

    fireEvent.change(within(inspector).getByRole('combobox', { name: 'Status' }), { target: { value: 'in_progress' } })

    await waitFor(() => expect(commandBoard).toHaveBeenCalledTimes(1))
    expect(commandBoard).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({
      operation: 'patch', cardId: id(1), expectedCardRevision: 2, patch: { status: 'in_progress' }
    }), '1.1')
  })
})

describe('Task inspector: relations and documents', () => {
  it('blocks and unblocks another task in both directions', async () => {
    const server = waveAServer({
      cards: [waveCard(1, { title: 'API' }), waveCard(2, { title: 'Client' }), waveCard(3, { title: 'Schema' })]
    })

    renderBoard({ client: server.client })
    const inspector = await openCard('API')

    const blocks = within(inspector).getByRole('textbox', { name: 'Add a task this blocks' })
    fireEvent.change(blocks, { target: { value: 'TSK-2' } })
    fireEvent.submit(blocks.closest('form')!)
    await waitFor(() => expect(server.cards.get(id(1))!.blocks).toEqual([id(2)]))
    expect(server.commands('block')[0]).toEqual({ operation: 'block', cardId: id(1), expectedRevision: 1, targetCard: id(2) })

    // "Blocked by" writes on the other card at its own revision.
    const blockedBy = within(inspector).getByRole('textbox', { name: 'Add a blocking task' })
    fireEvent.change(blockedBy, { target: { value: 'TSK-3' } })
    fireEvent.submit(blockedBy.closest('form')!)
    await waitFor(() => expect(server.cards.get(id(1))!.blockedBy).toEqual([id(3)]))
    expect(server.commands('block')[1]).toEqual({ operation: 'block', cardId: id(3), expectedRevision: 1, targetCard: id(1) })
    expect(await within(inspector).findByText('Schema')).toBeTruthy()

    fireEvent.click(within(inspector).getByRole('button', { name: 'Remove: TSK-2' }))
    await waitFor(() => expect(server.cards.get(id(1))!.blocks).toEqual([]))
    fireEvent.click(within(inspector).getByRole('button', { name: 'Remove: TSK-3' }))
    await waitFor(() => expect(server.cards.get(id(1))!.blockedBy).toEqual([]))
    expect(server.commands('unblock').map(command => command.operation === 'unblock' && command.cardId)).toEqual([id(1), id(3)])
  })

  it('links and unlinks a company GBrain document and shows its other tasks', async () => {
    const server = waveAServer({
      cards: [
        waveCard(1, { title: 'Write brief' }),
        waveCard(2, { title: 'Review brief', documents: [{ path: '/Shared/launch/brief.md', kind: 'source' }] })
      ]
    })

    renderBoard({ client: server.client })
    const inspector = await openCard('Write brief')

    const path = within(inspector).getByRole('textbox', { name: 'Document path' })
    fireEvent.change(path, { target: { value: '/Private/secret.md' } })
    fireEvent.submit(path.closest('form')!)
    expect(await within(inspector).findByText('That change wasn’t accepted.')).toBeTruthy()
    expect(server.commands('link_doc')).toHaveLength(0)

    fireEvent.change(path, { target: { value: '/Shared/launch/brief.md' } })
    fireEvent.change(within(inspector).getByRole('combobox', { name: 'Link type' }), { target: { value: 'artifact' } })
    fireEvent.submit(path.closest('form')!)
    await waitFor(() => expect(server.commands('link_doc')).toHaveLength(1))
    expect(server.commands('link_doc')[0]).toMatchObject({ docPath: '/Shared/launch/brief.md', linkKind: 'artifact', expectedRevision: 1 })

    fireEvent.click(await within(inspector).findByRole('button', { name: 'Linked tasks' }))
    const links = await within(inspector).findByRole('group', { name: 'Tasks linking /Shared/launch/brief.md' })
    expect(within(links).getByText('Review brief')).toBeTruthy()
    expect(within(links).queryByText('Write brief')).toBeNull()

    fireEvent.click(within(inspector).getByRole('button', { name: 'Unlink: /Shared/launch/brief.md' }))
    await waitFor(() => expect(server.cards.get(id(1))!.documents).toEqual([]))
  })
})

describe('Task inspector: delegation and approval custody', () => {
  it('lists eligible bots by plain name and assigns a dispatch at the card revision', async () => {
    const server = waveAServer({
      cards: [waveCard(1, { title: 'Research rivals', revision: 6 })],
      options: { agentIds: [BOT], categories: [{ category: 'research', label: 'Research', autoComplete: false, spendsMoney: false, externalSend: false }] }
    })

    renderBoard({ agents: [{ agentId: BOT, name: 'Gemini 4 Neon' }], client: server.client })
    const inspector = await openCard('Research rivals')

    fireEvent.click(within(inspector).getByRole('button', { name: 'Delegate to a bot' }))
    const bot = await within(inspector).findByRole('combobox', { name: 'Bot' })
    expect(within(bot).getByRole('option', { name: 'Gemini 4 Neon' })).toBeTruthy()

    fireEvent.click(within(inspector).getByRole('button', { name: 'Assign' }))
    await waitFor(() => expect(server.commands('assign')).toHaveLength(1))
    expect(server.commands('assign')[0]).toMatchObject({
      operation: 'assign', cardId: id(1), cardRevision: 6, agentId: BOT, category: 'research', dispatchId: expect.any(String)
    })
    expect(server.commands('assign')[0]).not.toHaveProperty('action')
    expect(await within(inspector).findByText('Assigned')).toBeTruthy()
  })

  it('requires an approval for spending work, requests it, and pins the approved payload on assignment', async () => {
    const server = waveAServer({
      cards: [waveCard(1, { title: 'Buy ads' })],
      options: { agentIds: [BOT], categories: [{ category: 'ads', label: 'Ad buying', autoComplete: false, spendsMoney: true, externalSend: false }] }
    })

    renderBoard({ agents: [{ agentId: BOT, name: 'GPT-6 Luna' }], client: server.client })
    const inspector = await openCard('Buy ads')

    fireEvent.click(within(inspector).getByRole('button', { name: 'Delegate to a bot' }))
    expect(await within(inspector).findByText('This needs approval before the bot can run it.', { exact: false })).toBeTruthy()
    expect((within(inspector).getByRole('button', { name: 'Assign' }) as HTMLButtonElement).disabled).toBe(true)

    fireEvent.change(within(inspector).getByRole('textbox', { name: 'What should the bot do?' }), { target: { value: 'Spend up to $50 on search ads' } })
    fireEvent.click(within(inspector).getByRole('button', { name: 'Request approval' }))
    await waitFor(() => expect(server.commands('request')).toHaveLength(1))
    expect(server.commands('request')[0]).toEqual({
      operation: 'request', cardId: id(1), expectedRevision: 1, kind: 'spend_override',
      summary: 'Spend up to $50 on search ads', payload: { agentId: BOT, category: 'ads' }
    })

    // The approver approves on the card; the assignment then carries the exact approval.
    const pending = await within(inspector).findByRole('article', { name: /Spend override/ })
    fireEvent.click(within(pending).getByRole('button', { name: 'Approve' }))
    await waitFor(() => expect(within(inspector).getByRole('article', { name: /Spend override/ }).getAttribute('data-wave-a-approval-state')).toBe('approved'))

    await waitFor(() => expect((within(inspector).getByRole('button', { name: 'Assign' }) as HTMLButtonElement).disabled).toBe(false))
    fireEvent.click(within(inspector).getByRole('button', { name: 'Assign' }))
    await waitFor(() => expect(server.commands('assign')).toHaveLength(1))
    const granted = server.cards.get(id(1))!.approvals[0]!
    expect(server.commands('assign')[0]).toMatchObject({
      action: { approvalId: granted.id, approvalKind: 'spend_override', actionPayload: { agentId: BOT, category: 'ads' } }
    })
  })

  it('shows the kind, summary, exact payload, digest and countdown, and rejects', async () => {
    const pending = approval(1, { expiresAt: new Date(Date.now() + 9 * 60_000 + 30_000).toISOString() })
    const server = waveAServer({ cards: [waveCard(1, { title: 'Send newsletter', approvals: [pending] })] })
    renderBoard({ client: server.client })
    const inspector = await openCard('Send newsletter')

    const item = within(inspector).getByRole('article', { name: 'External send: Email the launch list' })
    expect(within(item).getByText('Pending')).toBeTruthy()
    expect(within(item).getByText('Owner or admin')).toBeTruthy()
    expect(within(item).getByLabelText('Exact payload').textContent).toContain('"recipients": 12')
    expect(within(item).getByText('ab'.repeat(32))).toBeTruthy()
    expect(within(item).getByRole('timer').textContent).toMatch(/Expires in 9:(29|30)/)

    fireEvent.click(within(item).getByRole('button', { name: 'Reject' }))
    await waitFor(() => expect(server.cards.get(id(1))!.approvals[0]!.state).toBe('rejected'))
    expect(server.commands('reject')[0]).toEqual({ operation: 'reject', cardId: id(1), id: pending.id })
    await waitFor(() => expect(within(inspector).getByText('Rejected')).toBeTruthy())
  })

  it('reads an approval past its window as expired at once and hides its decision', async () => {
    const stale = approval(1, { expiresAt: new Date(Date.now() - 1_000).toISOString() })
    const server = waveAServer({ cards: [waveCard(1, { title: 'Old ask', approvals: [stale] })] })
    renderBoard({ client: server.client })
    const inspector = await openCard('Old ask')

    const item = within(inspector).getByRole('article', { name: /External send/ })
    expect(item.getAttribute('data-wave-a-approval-state')).toBe('expired')
    expect(within(item).queryByRole('button', { name: 'Approve' })).toBeNull()
    expect(within(item).queryByRole('timer')).toBeNull()
  })

  it('counts down and expires a live approval while it is on screen', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const live = approval(1, { expiresAt: new Date(Date.now() + 3_000).toISOString() })
    const server = waveAServer({ cards: [waveCard(1, { title: 'Quick ask', approvals: [live] })] })
    renderBoard({ client: server.client })
    const inspector = await openCard('Quick ask')

    expect(within(inspector).getByRole('button', { name: 'Approve' })).toBeTruthy()
    await act(async () => {
      vi.advanceTimersByTime(4_000)
    })

    await waitFor(() => expect(within(inspector).getByRole('article', { name: /External send/ }).getAttribute('data-wave-a-approval-state')).toBe('expired'))
    expect(within(inspector).queryByRole('button', { name: 'Approve' })).toBeNull()
  })

  it('surfaces a 409 expiry from the Shell and re-reads the card', async () => {
    const pending = approval(1)
    const server = waveAServer({ cards: [waveCard(1, { title: 'Raced ask', approvals: [pending] })] })
    renderBoard({ client: server.client })
    const inspector = await openCard('Raced ask')
    const reads = server.commands('card').length

    server.fail('approve', 'expired')
    fireEvent.click(within(inspector).getByRole('button', { name: 'Approve' }))

    expect(await within(inspector).findByText('This approval expired or the task changed. Request a new one.')).toBeTruthy()
    await waitFor(() => expect(server.commands('card').length).toBeGreaterThan(reads))
  })

  it('hides the payload from people who cannot decide', async () => {
    const hidden = approval(1, { payload: null, canDecide: false })
    const server = waveAServer({ cards: [waveCard(1, { title: 'Private ask', approvals: [hidden], canEdit: false })] })
    renderBoard({ client: server.client })
    const inspector = await openCard('Private ask')

    expect(within(inspector).getByText('Only reviewers can see the payload')).toBeTruthy()
    expect(within(inspector).queryByRole('button', { name: 'Approve' })).toBeNull()
    expect(within(inspector).queryByRole('button', { name: 'Delegate to a bot' })).toBeNull()
  })
})

describe('approval rule', () => {
  it('asks for the approval the Shell will require', () => {
    const card = waveCard(1)
    const category = { category: 'x', label: 'x', autoComplete: false, spendsMoney: false, externalSend: false }

    expect(requiredApprovalKind(card, category)).toBeNull()
    expect(requiredApprovalKind({ ...card, requiresApproval: true }, category)).toBe('workspace_tools')
    expect(requiredApprovalKind(card, { ...category, externalSend: true })).toBe('external_send')
    expect(requiredApprovalKind(card, { ...category, spendsMoney: true, externalSend: true })).toBe('spend_override')
  })
})

describe('inspector chrome', () => {
  it('closes with Escape and returns focus to the row it came from', async () => {
    const server = waveAServer({ cards: [waveCard(1, { title: 'Focus me' })] })
    const { container } = renderBoard({ client: server.client })
    const row = await screen.findByText('Focus me')
    const card = row.closest<HTMLElement>('[data-wave-a-card]')!
    card.focus()
    fireEvent.keyDown(card, { key: 'Enter' })
    const inspector = await screen.findByRole('complementary', { name: 'Task details' })

    fireEvent.keyDown(inspector, { key: 'Escape' })

    await waitFor(() => expect(screen.queryByRole('complementary', { name: 'Task details' })).toBeNull())
    await waitFor(() => expect(window.document.activeElement).toBe(container.querySelector(`[data-wave-a-card="${id(1)}"]`)))
  })
})
