import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { I18nProvider } from '@/i18n'

import type { MatrixAgentView, MatrixSnapshot, MatrixUiBridge } from '../../../shared/matrix'
import type {
  AssistantReachBlockResult,
  AssistantReachPolicy,
  AssistantReachReadResult,
  MatrixAssistantReachBridge
} from '../../../shared/matrix-assistant-reach'
import type { PersonalContact } from '../../../shared/matrix-contacts'
import { contactsDiscoveryReachCopy, formatReachCopy } from '../contacts-discovery-reach-copy'

import { assistantAccessStatus, PersonAssistantAccessSection } from './assistant-access-section'

const copy = contactsDiscoveryReachCopy('en')
const assistantId = '0b6f5c9b-1c2d-4e5f-8a9b-0c1d2e3f4a5b'
const owner = '@owner:test'
const binh = '@binh:test'
const primary = { assistantId: '6e6d919b-a274-4b68-843c-cdb4cda7409e', principal: assistantId, userId: '@agent-0123456789abcdef0123:test', isDefault: true } as MatrixAgentView

function snapshot(userId = owner): MatrixSnapshot {
  return {
    state: 'ready',
    identity: { userId, deviceId: 'DEV' },
    agents: [primary],
    rooms: [],
    messages: [],
    members: [],
    error: null
  } as unknown as MatrixSnapshot
}

function policy(patch: Partial<AssistantReachPolicy> = {}): AssistantReachPolicy {
  return {
    revision: 4,
    audienceMode: 'friends',
    supported: true,
    contactsReach: true,
    contactMonthlyMicroUsd: 500_000,
    contactsMonthlyBudgetMicroUsd: 10_000_000,
    contactsAllocatedMicroUsd: 0,
    contactsSpendMicroUsd: 0,
    fundingReady: true,
    ...patch
  }
}

function contact(patch: Partial<PersonalContact> = {}): PersonalContact {
  return {
    contactId: '00000000-0000-4000-8000-00000000000a',
    subject: { matrixUser: binh, state: 'active' },
    alias: 'Bình',
    relationship: null,
    note: null,
    revision: 1,
    createdAt: '2026-12-13T00:00:00Z',
    updatedAt: '2026-12-13T00:00:00Z',
    ...patch
  }
}

let bridge: {
  read: ReturnType<typeof vi.fn<MatrixAssistantReachBridge['read']>>
  update: ReturnType<typeof vi.fn<MatrixAssistantReachBridge['update']>>
  block: ReturnType<typeof vi.fn<MatrixAssistantReachBridge['block']>>
}

beforeEach(() => {
  bridge = {
    read: vi.fn(async (): Promise<AssistantReachReadResult> => ({ ok: true, policy: policy() })),
    update: vi.fn(async () => ({ ok: false, code: 'unavailable' }) as const),
    block: vi.fn(async (): Promise<AssistantReachBlockResult> => ({ ok: true, receipt: { visitorMxid: binh, blockAllAssistants: false } }))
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

describe('person card assistant access (D2)', () => {
  it('derives the status: blocked > off > invitation not kept (OD-7) > allowed', () => {
    expect(assistantAccessStatus({ blocked: true, contactsReach: true, contact: contact() })).toBe('blocked')
    expect(assistantAccessStatus({ blocked: false, contactsReach: false, contact: contact() })).toBe('disabled')
    expect(assistantAccessStatus({ blocked: false, contactsReach: true, contact: undefined })).toBe('disabled')
    expect(assistantAccessStatus({ blocked: false, contactsReach: true, contact: contact({ origin: 'invite' }) })).toBe('needs_keep')
    expect(assistantAccessStatus({ blocked: false, contactsReach: true, contact: contact({ origin: 'manual' }) })).toBe('allowed')
    expect(assistantAccessStatus({ blocked: false, contactsReach: true, contact: contact() })).toBe('unknown')
  })

  it('shows the allowed badge with the monthly cap for a saved contact', async () => {
    render(wrap(<PersonAssistantAccessSection contact={contact({ origin: 'manual' })} name="Bình" snapshot={snapshot()} userId={binh} />))
    expect(await screen.findByText(copy.personCardReachAllowedBadge)).toBeTruthy()
    expect(screen.getByText(formatReachCopy(copy.personCardReachCapDetail, 'US$0.50'))).toBeTruthy()
  })

  it('asks an invitation contact to be kept first', async () => {
    render(wrap(<PersonAssistantAccessSection contact={contact({ origin: 'invite' })} name="Bình" snapshot={snapshot()} userId={binh} />))
    expect(await screen.findByText(copy.personCardReachNeedsKeepBadge)).toBeTruthy()
  })

  it('draws nothing while Shell does not offer reach', async () => {
    bridge.read.mockResolvedValue({ ok: false, code: 'disabled' })
    const { container } = render(wrap(<PersonAssistantAccessSection contact={contact()} name="Bình" snapshot={snapshot()} userId={binh} />))
    await waitFor(() => expect(bridge.read).toHaveBeenCalled())
    await act(async () => {})
    expect(container.innerHTML).toBe('')
  })

  it('does not assert access without provenance, and drops an open confirmation when the person changes', async () => {
    const view = render(wrap(<PersonAssistantAccessSection contact={contact()} name="Bình" snapshot={snapshot()} userId={binh} />))
    fireEvent.click(await screen.findByText(copy.personCardBlockAssistantAction))
    expect(screen.queryByText(copy.personCardReachAllowedBadge)).toBeNull()
    expect(screen.getByRole('dialog')).toBeTruthy()
    view.rerender(wrap(<PersonAssistantAccessSection contact={undefined} name="Ana" snapshot={snapshot()} userId="@ana:test" />))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(bridge.block).not.toHaveBeenCalled()
  })

  it('shows the locked error on a failed read without claiming access is off', async () => {
    bridge.read.mockResolvedValueOnce({ ok: false, code: 'denied' })
    render(wrap(<PersonAssistantAccessSection contact={contact()} name="Bình" snapshot={snapshot()} userId={binh} />))
    expect(await screen.findByText(copy.reachReadErrorBanner)).toBeTruthy()
    expect(screen.queryByText(copy.personCardReachDisabledBadge)).toBeNull()
  })

  it('blocks from the assistant only after the confirmation, with the all-assistants option', async () => {
    bridge.block.mockResolvedValueOnce({ ok: true, receipt: { visitorMxid: binh, blockAllAssistants: true } })
    const { container, rerender } = render(wrap(<PersonAssistantAccessSection contact={contact()} name="Bình" snapshot={snapshot()} userId={binh} />))
    fireEvent.click(await screen.findByText(copy.personCardBlockAssistantAction))

    const dialog = await screen.findByRole('dialog')
    expect(dialog.textContent).toContain('Block Bình from your assistant?')
    expect(dialog.textContent).toContain(formatReachCopy(copy.blockAssistantConfirmBody, 'Bình'))
    expect(bridge.block).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('checkbox'))
    fireEvent.click(screen.getByRole('button', { name: copy.blockConfirmAction }))
    await waitFor(() => expect(bridge.block).toHaveBeenCalledTimes(1))
    expect(bridge.block.mock.calls[0]).toEqual([
      { assistantId, visitorMxid: binh, blockAllAssistants: true },
      { userId: owner, deviceId: 'DEV' }
    ])

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(screen.getByText(copy.personCardReachBlockedBadge)).toBeTruthy()
    expect(screen.getByText(formatReachCopy(copy.blockAllSuccessToast, 'Bình'))).toBeTruthy()
    // #1220 has no unblock route for this receipt: nothing to click.
    expect(container.querySelector('[data-person-assistant-block]')).toBeNull()
    expect(screen.queryByText(copy.personCardUnblockAction)).toBeNull()
    const other = { ...snapshot(), agents: [{ ...primary, principal: 'b49abe59-81ab-4f2d-9aa1-d8067ec9ef15' }] }
    rerender(wrap(<PersonAssistantAccessSection contact={contact()} name="Bình" snapshot={other} userId={binh} />))
    expect(await screen.findByText(copy.personCardReachBlockedBadge)).toBeTruthy()
    expect(screen.queryByText(formatReachCopy(copy.blockAllSuccessToast, 'Bình'))).toBeNull()
  })

  it('keeps the dialog with the locked error when the block fails', async () => {
    bridge.block.mockResolvedValueOnce({ ok: false, code: 'unavailable' })
    render(wrap(<PersonAssistantAccessSection contact={contact()} name="Bình" snapshot={snapshot('@owner2:test')} userId={binh} />))
    fireEvent.click(await screen.findByText(copy.personCardBlockAssistantAction))
    fireEvent.click(await screen.findByRole('button', { name: copy.blockConfirmAction }))
    expect(await screen.findByText(copy.blockActionError)).toBeTruthy()
    expect(screen.getByRole('dialog')).toBeTruthy()
    expect(screen.queryByText(copy.personCardReachBlockedBadge)).toBeNull()
  })

  it('says nothing when the panel unmounts while the block is out', async () => {
    let resolve!: (value: AssistantReachBlockResult) => void
    bridge.block.mockImplementationOnce(() => new Promise(done => (resolve = done)))
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
    const view = render(wrap(<PersonAssistantAccessSection contact={contact()} name="Bình" snapshot={snapshot('@owner3:test')} userId={binh} />))
    fireEvent.click(await screen.findByText(copy.personCardBlockAssistantAction))
    fireEvent.click(await screen.findByRole('button', { name: copy.blockConfirmAction }))
    await waitFor(() => expect(bridge.block).toHaveBeenCalled())
    view.unmount()
    await act(async () => resolve({ ok: true, receipt: { visitorMxid: binh, blockAllAssistants: false } }))
    expect(errors).not.toHaveBeenCalled()
    errors.mockRestore()
    render(wrap(<PersonAssistantAccessSection contact={contact()} name="Bình" snapshot={snapshot('@owner3:test')} userId={binh} />))
    expect(await screen.findByText(copy.personCardBlockAssistantAction)).toBeTruthy()
    expect(screen.queryByText(copy.personCardReachBlockedBadge)).toBeNull()
  })

  it('never offers itself for the owner or one of their assistants', async () => {
    const own = render(wrap(<PersonAssistantAccessSection contact={undefined} name="Me" snapshot={snapshot()} userId={owner} />))
    await act(async () => {})
    expect(own.container.innerHTML).toBe('')
    const bot = render(wrap(<PersonAssistantAccessSection contact={undefined} name="Bot" snapshot={snapshot()} userId={primary.userId} />))
    await act(async () => {})
    expect(bot.container.innerHTML).toBe('')
  })
})
