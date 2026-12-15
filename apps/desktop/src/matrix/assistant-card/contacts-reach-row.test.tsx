import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { I18nProvider } from '@/i18n'

import type { MatrixAgentView, MatrixSnapshot, MatrixUiBridge } from '../../../shared/matrix'
import {
  type AssistantReachBlockEntry,
  type AssistantReachBlocksResult,
  type AssistantReachPolicy,
  type AssistantReachReadResult,
  type AssistantReachUnblockResult,
  type AssistantReachUpdateResult,
  type MatrixAssistantReachBridge
} from '../../../shared/matrix-assistant-reach'
import { contactsDiscoveryReachCopy, formatReachCopy } from '../contacts-discovery-reach-copy'

import { ContactsReachRow } from './contacts-reach-row'

const copy = contactsDiscoveryReachCopy('en')
const assistantId = '0b6f5c9b-1c2d-4e5f-8a9b-0c1d2e3f4a5b'
const visitorPrincipal = '1a2b3c4d-5e6f-4a7b-8c9d-a0b1c2d3e4f5'
const binh = '@binh:test'
const agent = { assistantId: '6e6d919b-a274-4b68-843c-cdb4cda7409e', principal: assistantId, userId: '@agent-0123456789abcdef0123:test', isDefault: true } as MatrixAgentView

function snapshot(userId = '@owner:test'): MatrixSnapshot {
  return {
    state: 'ready',
    identity: { userId, deviceId: 'DEV' },
    rooms: [],
    messages: [],
    members: [{ userId: binh, name: 'Bình' }],
    error: null
  } as unknown as MatrixSnapshot
}

function blockEntry(patch: Partial<AssistantReachBlockEntry> = {}): AssistantReachBlockEntry {
  return {
    visitorMxid: binh,
    visitorPrincipal,
    blockAllAssistants: false,
    blockedAt: '2026-12-14T01:00:00Z',
    ...patch
  }
}

function policy(patch: Partial<AssistantReachPolicy> = {}): AssistantReachPolicy {
  return {
    revision: 4,
    audienceMode: 'only_me',
    supported: true,
    contactsReach: false,
    contactMonthlyMicroUsd: 500_000,
    contactsMonthlyBudgetMicroUsd: 10_000_000,
    contactsAllocatedMicroUsd: 0,
    contactsSpendMicroUsd: 0,
    fundingReady: true,
    ...patch
  }
}

let bridge: {
  read: ReturnType<typeof vi.fn<MatrixAssistantReachBridge['read']>>
  update: ReturnType<typeof vi.fn<MatrixAssistantReachBridge['update']>>
  block: ReturnType<typeof vi.fn<MatrixAssistantReachBridge['block']>>
  listBlocks: ReturnType<typeof vi.fn<MatrixAssistantReachBridge['listBlocks']>>
  unblock: ReturnType<typeof vi.fn<MatrixAssistantReachBridge['unblock']>>
}

beforeEach(() => {
  bridge = {
    read: vi.fn(async (): Promise<AssistantReachReadResult> => ({ ok: true, policy: policy() })),
    update: vi.fn(async (): Promise<AssistantReachUpdateResult> => ({ ok: false, code: 'unavailable' })),
    block: vi.fn(async () => ({ ok: false, code: 'unavailable' }) as const),
    listBlocks: vi.fn(async (): Promise<AssistantReachBlocksResult> => ({ ok: true, blocks: [] })),
    unblock: vi.fn(
      async (): Promise<AssistantReachUnblockResult> => ({
        ok: true,
        receipt: { blocked: false, unblocked: true, visitorMxid: binh, blockedAllAssistants: false, clearedRows: 1 }
      })
    )
  }
  window.atumMatrix = { assistantReach: bridge } as unknown as MatrixUiBridge
})

afterEach(() => {
  cleanup()
})

const wrap = (children: ReactNode) => (
  <I18nProvider configClient={null} initialLocale="en">
    {children}
  </I18nProvider>
)

async function openRow() {
  const row = await screen.findByText(copy.reachSectionTitle)
  fireEvent.click(row)
}

describe('ContactsReachRow (D2)', () => {
  it('draws nothing while Shell does not offer reach (older or switched-off Shell)', async () => {
    bridge.read.mockResolvedValueOnce({ ok: false, code: 'unsupported' })
    const { container } = render(wrap(<ContactsReachRow agent={agent} snapshot={snapshot()} />))
    await waitFor(() => expect(bridge.read).toHaveBeenCalled())
    await act(async () => {})
    expect(container.querySelector('[data-assistant-card-contacts-reach]')).toBeNull()

    cleanup()
    bridge.read.mockResolvedValueOnce({ ok: true, policy: policy({ supported: false }) })
    const second = render(wrap(<ContactsReachRow agent={agent} snapshot={snapshot()} />))
    await act(async () => {})
    expect(second.container.querySelector('[data-assistant-card-contacts-reach]')).toBeNull()
  })

  it.each(['unavailable', 'denied'] as const)('shows the read-error banner on %s, never "Off"', async code => {
    bridge.read.mockResolvedValueOnce({ ok: false, code })
    const { container } = render(wrap(<ContactsReachRow agent={agent} snapshot={snapshot()} />))
    expect(await screen.findByText(copy.reachReadErrorBanner)).toBeTruthy()
    expect(container.querySelector('[data-contacts-reach-toggle]')).toBeNull()
    expect(screen.queryByText(copy.reachToggleSubtitleOff)).toBeNull()
  })

  it('renders the server default-ON state with caps, blocklist summary and one-tap Off confirmation', async () => {
    bridge.read.mockResolvedValueOnce({
      ok: true,
      policy: policy({ revision: 1, audienceMode: 'friends', contactsReach: true })
    })
    bridge.update.mockResolvedValueOnce({
      ok: true,
      policy: policy({ revision: 2, audienceMode: 'friends', contactsReach: false })
    })
    const { container } = render(wrap(<ContactsReachRow agent={agent} snapshot={snapshot()} />))

    const expectedSubtitle = formatReachCopy(copy.reachToggleSubtitleOn, 'US$0.50', 'US$10')
    expect(await screen.findByText(expectedSubtitle)).toBeTruthy()
    await openRow()

    const toggle = (await screen.findByRole('switch', { name: copy.reachToggleTitle })) as HTMLButtonElement
    expect(toggle.getAttribute('aria-checked')).toBe('true')
    expect(container.querySelector('[data-contacts-reach-state="on"]')).not.toBeNull()
    expect(screen.getByText(copy.reachDefaultsNote)).toBeTruthy()
    expect(screen.getByText(copy.reachBlocklistSummary)).toBeTruthy()
    expect(screen.getByText(copy.reachConfirmInviteKeepLine)).toBeTruthy()
    expect((screen.getByLabelText(copy.reachPerContactCapLabel) as HTMLInputElement).value).toBe('0.50')
    expect((screen.getByLabelText(copy.reachMonthlyBudgetLabel) as HTMLInputElement).value).toBe('10')

    fireEvent.click(toggle)
    const dialog = await screen.findByRole('dialog')
    expect(dialog.textContent).toContain(copy.reachTurnOffConfirmTitle)
    expect(dialog.textContent).toContain(copy.reachTurnOffConfirmBody)
    fireEvent.click(screen.getByRole('button', { name: copy.reachTurnOffConfirmAction }))

    await waitFor(() => expect(bridge.update).toHaveBeenCalledTimes(1))
    expect(bridge.update.mock.calls[0][0]).toEqual({
      assistantId,
      expectedRevision: 1,
      audienceMode: 'friends',
      contactsReach: false,
      contactMonthlyMicroUsd: 500_000,
      contactsMonthlyBudgetMicroUsd: 10_000_000
    })
    await waitFor(() => expect(container.querySelector('[data-contacts-reach-state="off"]')).not.toBeNull())
    expect(screen.getAllByText(copy.reachToggleSubtitleOff).length).toBeGreaterThan(0)
  })

  it('honors a server OFF policy with the defaults, blocklist summary and Keep note, and turns on only after the full confirmation', async () => {
    bridge.update.mockResolvedValueOnce({
      ok: true,
      policy: policy({ revision: 5, audienceMode: 'friends', contactsReach: true, contactsAllocatedMicroUsd: 500_000 })
    })
    const { container } = render(wrap(<ContactsReachRow agent={agent} snapshot={snapshot()} />))
    await openRow()

    const toggle = (await screen.findByRole('switch', { name: copy.reachToggleTitle })) as HTMLButtonElement
    expect(bridge.read).toHaveBeenCalledWith(agent.principal, snapshot().identity)
    expect(toggle.getAttribute('aria-checked')).toBe('false')
    expect(screen.getAllByText(copy.reachToggleSubtitleOff).length).toBeGreaterThan(0)
    expect(
      screen.getByText('On for saved contacts by default — capped at US$0.50 per contact and US$10 total per month.')
    ).toBeTruthy()
    expect(
      screen.getByText('Block any contact anytime from their profile, or turn this off with one tap.')
    ).toBeTruthy()
    expect(screen.getByText(copy.reachConfirmInviteKeepLine)).toBeTruthy()

    fireEvent.click(toggle)
    const dialog = await screen.findByRole('dialog')
    expect(dialog.textContent).toContain(copy.reachConfirmTitle)
    expect(dialog.textContent).toContain('Up to US$0.50 per contact and at most US$10 a month in total, from your prepaid Protons.')
    expect(dialog.textContent).toContain(copy.reachConfirmBillingLine)
    expect(dialog.textContent).toContain(copy.reachConfirmFriendsLine)
    expect(dialog.textContent).toContain(copy.reachConfirmInviteKeepLine)
    expect(dialog.textContent).toContain(copy.reachConfirmVisibilityLine)
    expect(bridge.update).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: copy.reachConfirmAction }))
    await waitFor(() => expect(bridge.update).toHaveBeenCalledTimes(1))
    expect(bridge.update.mock.calls[0][0]).toEqual({
      assistantId,
      expectedRevision: 4,
      audienceMode: 'friends',
      contactsReach: true,
      contactMonthlyMicroUsd: 500_000,
      contactsMonthlyBudgetMicroUsd: 10_000_000
    })
    expect(bridge.update.mock.calls[0][1]).toEqual({ userId: '@owner:test', deviceId: 'DEV' })

    await waitFor(() => expect(container.querySelector('[data-contacts-reach-state="on"]')).not.toBeNull())
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(
      screen.getAllByText(formatReachCopy(copy.reachToggleSubtitleOn, 'US$0.50', 'US$10')).length
    ).toBeGreaterThan(0)
    expect(screen.getByText('US$0.50 of US$10 monthly limit reserved this month')).toBeTruthy()
    expect(screen.getByText(copy.reachNonRecyclingNote)).toBeTruthy()
  })

  it('keeps the confirmation open with the locked refusal when the wallet is not funded', async () => {
    bridge.update.mockResolvedValueOnce({ ok: false, code: 'funding_required' })
    render(wrap(<ContactsReachRow agent={agent} snapshot={snapshot()} />))
    await openRow()
    fireEvent.click(await screen.findByRole('switch', { name: copy.reachToggleTitle }))
    fireEvent.click(await screen.findByRole('button', { name: copy.reachConfirmAction }))
    expect(await screen.findByText(copy.reachErrorFundingRequired)).toBeTruthy()
    expect(screen.getByRole('dialog')).toBeTruthy()
  })

  it('turns off through its own confirmation, keeping the audience as stored', async () => {
    bridge.read.mockResolvedValueOnce({ ok: true, policy: policy({ audienceMode: 'friends', contactsReach: true }) })
    bridge.update.mockResolvedValueOnce({ ok: true, policy: policy({ audienceMode: 'friends', revision: 5 }) })
    render(wrap(<ContactsReachRow agent={agent} snapshot={snapshot()} />))
    await openRow()
    fireEvent.click(await screen.findByRole('switch', { name: copy.reachToggleTitle }))
    const dialog = await screen.findByRole('dialog')
    expect(dialog.textContent).toContain(copy.reachTurnOffConfirmBody)
    fireEvent.click(screen.getByRole('button', { name: copy.reachTurnOffConfirmAction }))
    await waitFor(() => expect(bridge.update).toHaveBeenCalledTimes(1))
    expect(bridge.update.mock.calls[0][0]).toMatchObject({ audienceMode: 'friends', contactsReach: false, expectedRevision: 4 })
  })

  it('saves limits, refusing a per-contact cap above the monthly total and naming the reserved floor', async () => {
    bridge.read.mockResolvedValueOnce({ ok: true, policy: policy({ audienceMode: 'friends', contactsReach: true }) })
    bridge.update.mockResolvedValueOnce({ ok: false, code: 'budget_below_allocated', allocatedMicroUsd: 1_500_000 })
    const { container } = render(wrap(<ContactsReachRow agent={agent} snapshot={snapshot()} />))
    await openRow()

    const cap = (await screen.findByLabelText(copy.reachPerContactCapLabel)) as HTMLInputElement
    const budget = screen.getByLabelText(copy.reachMonthlyBudgetLabel) as HTMLInputElement
    expect(cap.value).toBe('0.50')
    expect(budget.value).toBe('10')

    fireEvent.change(cap, { target: { value: '5' } })
    fireEvent.change(budget, { target: { value: '2' } })
    fireEvent.submit(container.querySelector('[data-contacts-reach-limits]')!)
    expect(await screen.findByText(copy.reachErrorCapAboveBudget)).toBeTruthy()
    expect(bridge.update).not.toHaveBeenCalled()

    fireEvent.change(cap, { target: { value: '0.25' } })
    fireEvent.change(budget, { target: { value: '1' } })
    fireEvent.click(screen.getByRole('button', { name: copy.reachSaveChangesAction }))
    await waitFor(() => expect(bridge.update).toHaveBeenCalledTimes(1))
    expect(bridge.update.mock.calls[0][0]).toMatchObject({
      contactsReach: true,
      contactMonthlyMicroUsd: 250_000,
      contactsMonthlyBudgetMicroUsd: 1_000_000
    })
    expect(await screen.findByText(formatReachCopy(copy.reachErrorBudgetBelowAllocated, 'US$1.50'))).toBeTruthy()
  })

  it('does not flash a loading row or carry a pending confirmation over to another assistant', async () => {
    let finish!: (result: AssistantReachUpdateResult) => void
    bridge.update.mockImplementationOnce(() => new Promise(resolve => (finish = resolve)))
    const view = render(wrap(<ContactsReachRow agent={agent} snapshot={snapshot()} />))
    expect(view.container.innerHTML).toBe('')
    await openRow()
    fireEvent.click(await screen.findByRole('switch'))
    const confirm = await screen.findByRole('button', { name: copy.reachConfirmAction })
    fireEvent.click(confirm)
    fireEvent.click(confirm)
    expect(bridge.update).toHaveBeenCalledTimes(1)
    const next = { ...agent, principal: 'b49abe59-81ab-4f2d-9aa1-d8067ec9ef15' }
    view.rerender(wrap(<ContactsReachRow agent={next} snapshot={snapshot()} />))
    await waitFor(() => expect(bridge.read).toHaveBeenCalledWith(next.principal, snapshot().identity))
    await act(async () => finish({ ok: true, policy: policy({ contactsReach: true, audienceMode: 'friends' }) }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect((await screen.findByRole('switch')).getAttribute('aria-checked')).toBe('false')
  })

  it('ignores a late read for a previous account', async () => {
    let resolveFirst!: (value: AssistantReachReadResult) => void
    bridge.read
      .mockImplementationOnce(() => new Promise(resolve => (resolveFirst = resolve)))
      .mockResolvedValueOnce({ ok: false, code: 'unavailable' })
    const view = render(wrap(<ContactsReachRow agent={agent} snapshot={snapshot('@first:test')} />))
    view.rerender(wrap(<ContactsReachRow agent={agent} snapshot={snapshot('@second:test')} />))
    await waitFor(() => expect(bridge.read).toHaveBeenCalledTimes(2))
    await act(async () => resolveFirst({ ok: true, policy: policy({ audienceMode: 'friends', contactsReach: true }) }))
    expect(await screen.findByText(copy.reachReadErrorBanner)).toBeTruthy()
    expect(view.container.querySelector('[data-contacts-reach-toggle]')).toBeNull()
  })

  it('hydrates persistent blocks in ReachPanel, distinguishes global blocks, and unblocks honestly', async () => {
    bridge.listBlocks.mockResolvedValue({
      ok: true,
      blocks: [
        blockEntry({ visitorMxid: binh, blockAllAssistants: false }),
        blockEntry({
          visitorMxid: '@ana:test',
          visitorPrincipal: '2b3c4d5e-6f7a-4b8c-9d0e-f1a2b3c4d5e6',
          blockAllAssistants: true
        })
      ]
    })
    bridge.unblock
      .mockResolvedValueOnce({
        ok: true,
        receipt: { blocked: true, unblocked: false, visitorMxid: binh, blockedAllAssistants: true, clearedRows: 1 }
      })
      .mockResolvedValueOnce({
        ok: true,
        receipt: { blocked: false, unblocked: true, visitorMxid: binh, blockedAllAssistants: false, clearedRows: 1 }
      })

    const { container } = render(wrap(<ContactsReachRow agent={agent} snapshot={snapshot()} />))
    await openRow()

    expect(await screen.findByText(copy.personCardReachBlockedBadge)).toBeTruthy()
    expect(container.querySelector(`[data-contacts-reach-block-row="${binh}"][data-contacts-reach-block-scope="assistant"]`)).not.toBeNull()
    expect(container.querySelector('[data-contacts-reach-block-row="@ana:test"][data-contacts-reach-block-scope="all"]')).not.toBeNull()
    expect(screen.getByText(formatReachCopy(copy.blockAllSuccessToast, '@ana:test'))).toBeTruthy()

    // Honest read-back on Bình keeps Bình blocked with global scope until confirmed with unblockAllAssistants: true
    fireEvent.click(container.querySelector(`[data-contacts-reach-unblock="${binh}"]`)!)
    fireEvent.click(await screen.findByRole('button', { name: copy.unblockConfirmAction }))
    await waitFor(() => expect(bridge.unblock).toHaveBeenCalledTimes(1))
    expect(bridge.unblock.mock.calls[0][0]).toEqual({ assistantId, visitorMxid: binh, unblockAllAssistants: false })
    expect(container.querySelector(`[data-contacts-reach-block-row="${binh}"][data-contacts-reach-block-scope="all"]`)).not.toBeNull()

    fireEvent.click(screen.getByRole('button', { name: copy.unblockConfirmAction }))
    await waitFor(() => expect(bridge.unblock).toHaveBeenCalledTimes(2))
    expect(bridge.unblock.mock.calls[1][0]).toEqual({ assistantId, visitorMxid: binh, unblockAllAssistants: true })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(container.querySelector(`[data-contacts-reach-block-row="${binh}"]`)).toBeNull()
    expect(screen.getByText(formatReachCopy(copy.unblockSuccessToast, 'Bình'))).toBeTruthy()
  })

  it('shows one global row when both scopes apply and hides the list and dialog on a disabled write', async () => {
    bridge.listBlocks.mockResolvedValueOnce({ ok: true, blocks: [blockEntry(), blockEntry({ blockAllAssistants: true })] })
    bridge.unblock.mockResolvedValueOnce({ ok: false, code: 'disabled' })
    const { container } = render(wrap(<ContactsReachRow agent={agent} snapshot={snapshot()} />))
    await openRow()
    const button = await screen.findByText(copy.personCardUnblockAction)
    expect(container.querySelector('[data-contacts-reach-block-scope="all"]')).toBeTruthy()
    fireEvent.click(button)
    fireEvent.click(await screen.findByRole('button', { name: copy.unblockConfirmAction }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(bridge.unblock.mock.calls[0][0].unblockAllAssistants).toBe(true)
    expect(container.querySelector('[data-contacts-reach-blocks]')).toBeNull()
    expect(container.querySelector('[data-contacts-reach-unblock-done]')).toBeNull()
  })

  it('hides the blocked list cleanly on 503 disabled and shows the locked banner on listBlocks error', async () => {
    bridge.listBlocks.mockResolvedValueOnce({ ok: false, code: 'disabled' })
    const first = render(wrap(<ContactsReachRow agent={agent} snapshot={snapshot()} />))
    await openRow()
    await waitFor(() => expect(bridge.listBlocks).toHaveBeenCalledTimes(1))
    await act(async () => {})
    expect(first.container.querySelector('[data-contacts-reach-blocks]')).toBeNull()
    expect(first.container.querySelector('[data-contacts-reach-blocks-error]')).toBeNull()

    cleanup()
    bridge.listBlocks.mockResolvedValueOnce({ ok: false, code: 'unavailable' })
    render(wrap(<ContactsReachRow agent={agent} snapshot={snapshot()} />))
    await openRow()
    expect(await screen.findByText(copy.reachReadErrorBanner)).toBeTruthy()
  })
})
