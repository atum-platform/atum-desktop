import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { I18nProvider } from '@/i18n'

import type { MatrixAgentView, MatrixSnapshot, MatrixUiBridge } from '../../../shared/matrix'
import type {
  AssistantReachBlockEntry,
  AssistantReachBlockResult,
  AssistantReachBlocksResult,
  AssistantReachPolicy,
  AssistantReachReadResult,
  AssistantReachUnblockResult,
  MatrixAssistantReachBridge
} from '../../../shared/matrix-assistant-reach'
import type { PersonalContact } from '../../../shared/matrix-contacts'
import { blockFromAssistant, unblockFromAssistant, useAssistantReachBlocks } from '../assistant-reach-store'
import { contactsDiscoveryReachCopy, formatReachCopy } from '../contacts-discovery-reach-copy'

import { assistantAccessStatus, PersonAssistantAccessSection } from './assistant-access-section'

const copy = contactsDiscoveryReachCopy('en')
const assistantId = '0b6f5c9b-1c2d-4e5f-8a9b-0c1d2e3f4a5b'
const otherAssistantId = 'b49abe59-81ab-4f2d-9aa1-d8067ec9ef15'
const visitorPrincipal = '1a2b3c4d-5e6f-4a7b-8c9d-a0b1c2d3e4f5'
const owner = '@owner:test'
const binh = '@binh:test'
const primary = { assistantId: '6e6d919b-a274-4b68-843c-cdb4cda7409e', principal: assistantId, userId: '@agent-0123456789abcdef0123:test', isDefault: true } as MatrixAgentView

function snapshot(userId = owner, principal = assistantId): MatrixSnapshot {
  return {
    state: 'ready',
    identity: { userId, deviceId: 'DEV' },
    agents: [{ ...primary, principal }],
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

function blockEntry(patch: Partial<AssistantReachBlockEntry> = {}): AssistantReachBlockEntry {
  return {
    visitorMxid: binh,
    visitorPrincipal,
    blockAllAssistants: false,
    blockedAt: '2026-12-14T01:00:00Z',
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
  listBlocks: ReturnType<typeof vi.fn<MatrixAssistantReachBridge['listBlocks']>>
  unblock: ReturnType<typeof vi.fn<MatrixAssistantReachBridge['unblock']>>
}

beforeEach(() => {
  bridge = {
    read: vi.fn(async (): Promise<AssistantReachReadResult> => ({ ok: true, policy: policy() })),
    update: vi.fn(async () => ({ ok: false, code: 'unavailable' }) as const),
    block: vi.fn(async (): Promise<AssistantReachBlockResult> => ({ ok: true, receipt: { visitorMxid: binh, blockAllAssistants: false } })),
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

  it('draws nothing while Shell does not offer reach or listBlocks returns 503 disabled', async () => {
    bridge.read.mockResolvedValueOnce({ ok: false, code: 'disabled' })
    const { container } = render(wrap(<PersonAssistantAccessSection contact={contact()} name="Bình" snapshot={snapshot()} userId={binh} />))
    await waitFor(() => expect(bridge.read).toHaveBeenCalled())
    await act(async () => {})
    expect(container.innerHTML).toBe('')

    cleanup()
    bridge.listBlocks.mockResolvedValueOnce({ ok: false, code: 'disabled' })
    const second = render(wrap(<PersonAssistantAccessSection contact={contact({ origin: 'manual' })} name="Bình" snapshot={snapshot()} userId={binh} />))
    await waitFor(() => expect(bridge.listBlocks).toHaveBeenCalledTimes(2))
    await act(async () => {})
    expect(second.container.innerHTML).toBe('')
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

  it('shows the locked error on a failed read or failed block-status read without claiming access is allowed', async () => {
    bridge.read.mockResolvedValueOnce({ ok: false, code: 'denied' })
    render(wrap(<PersonAssistantAccessSection contact={contact({ origin: 'manual' })} name="Bình" snapshot={snapshot()} userId={binh} />))
    expect(await screen.findByText(copy.reachReadErrorBanner)).toBeTruthy()
    expect(screen.queryByText(copy.personCardReachDisabledBadge)).toBeNull()

    cleanup()
    bridge.listBlocks.mockResolvedValueOnce({ ok: false, code: 'unavailable' })
    render(wrap(<PersonAssistantAccessSection contact={contact({ origin: 'manual' })} name="Bình" snapshot={snapshot()} userId={binh} />))
    expect(await screen.findByText(copy.reachReadErrorBanner)).toBeTruthy()
    expect(screen.queryByText(copy.personCardReachAllowedBadge)).toBeNull()
    expect(screen.queryByText(copy.personCardBlockAssistantAction)).toBeNull()
  })

  it('hydrates persistent per-assistant block state across remount/reload and unblocks cleanly', async () => {
    let persisted: AssistantReachBlockEntry[] = [blockEntry({ blockAllAssistants: false })]
    bridge.listBlocks.mockImplementation(async () => ({ ok: true, blocks: [...persisted] }))
    bridge.unblock.mockImplementationOnce(async () => {
      persisted = []

      return {
        ok: true,
        receipt: { blocked: false, unblocked: true, visitorMxid: binh, blockedAllAssistants: false, clearedRows: 1 }
      }
    })

    const first = render(wrap(<PersonAssistantAccessSection contact={contact({ origin: 'manual' })} name="Bình" snapshot={snapshot()} userId={binh} />))
    expect(await screen.findByText(copy.personCardReachBlockedBadge)).toBeTruthy()
    expect(first.container.querySelector('[data-person-assistant-block-scope="assistant"]')).not.toBeNull()
    expect(first.container.querySelector('[data-person-assistant-access-block-all]')).toBeNull()
    expect(screen.getByText(copy.personCardUnblockAction)).toBeTruthy()

    // Survives remount / reload by re-fetching GET .../contacts/blocks
    first.unmount()
    const second = render(wrap(<PersonAssistantAccessSection contact={contact({ origin: 'manual' })} name="Bình" snapshot={snapshot()} userId={binh} />))
    await waitFor(() => expect(bridge.listBlocks).toHaveBeenCalledTimes(2))
    expect(await screen.findByText(copy.personCardReachBlockedBadge)).toBeTruthy()

    fireEvent.click(screen.getByText(copy.personCardUnblockAction))
    const dialog = await screen.findByRole('dialog')
    expect(dialog.textContent).toContain(formatReachCopy(copy.unblockConfirmTitle, 'Bình'))
    expect(dialog.textContent).toContain(formatReachCopy(copy.unblockConfirmBody, 'Bình'))
    expect(bridge.unblock).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: copy.unblockConfirmAction }))
    await waitFor(() => expect(bridge.unblock).toHaveBeenCalledTimes(1))
    expect(bridge.unblock.mock.calls[0]).toEqual([
      { assistantId, visitorMxid: binh, unblockAllAssistants: false },
      { userId: owner, deviceId: 'DEV' }
    ])

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(screen.getByText(formatReachCopy(copy.unblockSuccessToast, 'Bình'))).toBeTruthy()
    expect(screen.getByText(copy.personCardReachAllowedBadge)).toBeTruthy()
    expect(second.container.querySelector('[data-person-assistant-block]')).not.toBeNull()
  })

  it('blocks with blockAllAssistants, distinguishes global block, and unblocks across all assistants', async () => {
    let persisted: AssistantReachBlockEntry[] = []
    bridge.listBlocks.mockImplementation(async () => ({ ok: true, blocks: [...persisted] }))
    bridge.block.mockImplementationOnce(async () => {
      persisted = [blockEntry({ blockAllAssistants: true })]

      return { ok: true, receipt: { visitorMxid: binh, blockAllAssistants: true } }
    })

    const { container, rerender } = render(
      wrap(<PersonAssistantAccessSection contact={contact({ origin: 'manual' })} name="Bình" snapshot={snapshot()} userId={binh} />)
    )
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
    expect(container.querySelector('[data-person-assistant-block-scope="all"]')).not.toBeNull()
    expect(container.querySelector('[data-person-assistant-block]')).toBeNull()
    expect(screen.getByText(copy.personCardUnblockAction)).toBeTruthy()

    // Switching to another assistant re-fetches persisted blocks and reflects the global block
    rerender(
      wrap(
        <PersonAssistantAccessSection
          contact={contact({ origin: 'manual' })}
          name="Bình"
          snapshot={snapshot(owner, otherAssistantId)}
          userId={binh}
        />
      )
    )
    await waitFor(() => expect(bridge.listBlocks).toHaveBeenCalledWith(otherAssistantId, { userId: owner, deviceId: 'DEV' }))
    expect(await screen.findByText(copy.personCardReachBlockedBadge)).toBeTruthy()
    expect(container.querySelector('[data-person-assistant-block-scope="all"]')).not.toBeNull()
    expect(container.querySelector('[data-person-assistant-block-done]')).toBeNull()

    // Unblocking a global block sends unblockAllAssistants: true
    fireEvent.click(screen.getByText(copy.personCardUnblockAction))
    const unblockDialog = await screen.findByRole('dialog')
    expect(unblockDialog.textContent).toContain(formatReachCopy(copy.blockAllSuccessToast, 'Bình'))
    fireEvent.click(screen.getByRole('button', { name: copy.unblockConfirmAction }))
    await waitFor(() => expect(bridge.unblock).toHaveBeenCalledTimes(1))
    expect(bridge.unblock.mock.calls[0]).toEqual([
      { assistantId: otherAssistantId, visitorMxid: binh, unblockAllAssistants: true },
      { userId: owner, deviceId: 'DEV' }
    ])
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(screen.getByText(copy.personCardReachAllowedBadge)).toBeTruthy()
  })

  it('honors server read-back when per-assistant unblock leaves a global block active (no fake unblocked state)', async () => {
    bridge.listBlocks.mockResolvedValue({ ok: true, blocks: [blockEntry({ blockAllAssistants: false })] })
    bridge.unblock
      .mockResolvedValueOnce({
        ok: true,
        receipt: { blocked: true, unblocked: false, visitorMxid: binh, blockedAllAssistants: true, clearedRows: 1 }
      })
      .mockResolvedValueOnce({
        ok: true,
        receipt: { blocked: false, unblocked: true, visitorMxid: binh, blockedAllAssistants: false, clearedRows: 1 }
      })

    const { container } = render(
      wrap(<PersonAssistantAccessSection contact={contact({ origin: 'manual' })} name="Bình" snapshot={snapshot()} userId={binh} />)
    )
    fireEvent.click(await screen.findByText(copy.personCardUnblockAction))
    fireEvent.click(await screen.findByRole('button', { name: copy.unblockConfirmAction }))

    await waitFor(() => expect(bridge.unblock).toHaveBeenCalledTimes(1))
    expect(bridge.unblock.mock.calls[0][0]).toEqual({
      assistantId,
      visitorMxid: binh,
      unblockAllAssistants: false
    })

    // Must remain blocked with global scope, dialog still open, no fake unblocked toast!
    const stillBlockedNote = await screen.findByRole('dialog')
    expect(stillBlockedNote.querySelector('[data-person-assistant-unblock-still-blocked="true"]')).not.toBeNull()
    expect(container.querySelector('[data-person-assistant-block-scope="all"]')).not.toBeNull()
    expect(screen.queryByText(formatReachCopy(copy.unblockSuccessToast, 'Bình'))).toBeNull()
    expect(screen.queryByText(copy.personCardReachAllowedBadge)).toBeNull()

    // Second confirm sends unblockAllAssistants: true and clears the global block
    fireEvent.click(screen.getByRole('button', { name: copy.unblockConfirmAction }))
    await waitFor(() => expect(bridge.unblock).toHaveBeenCalledTimes(2))
    expect(bridge.unblock.mock.calls[1][0]).toEqual({
      assistantId,
      visitorMxid: binh,
      unblockAllAssistants: true
    })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(screen.getByText(formatReachCopy(copy.unblockSuccessToast, 'Bình'))).toBeTruthy()
    expect(screen.getByText(copy.personCardReachAllowedBadge)).toBeTruthy()
  })

  it('keeps the dialog with the locked error when block or unblock fails', async () => {
    bridge.block.mockResolvedValueOnce({ ok: false, code: 'unavailable' })
    render(wrap(<PersonAssistantAccessSection contact={contact()} name="Bình" snapshot={snapshot('@owner2:test')} userId={binh} />))
    fireEvent.click(await screen.findByText(copy.personCardBlockAssistantAction))
    fireEvent.click(await screen.findByRole('button', { name: copy.blockConfirmAction }))
    expect(await screen.findByText(copy.blockActionError)).toBeTruthy()
    expect(screen.getByRole('dialog')).toBeTruthy()
    expect(screen.queryByText(copy.personCardReachBlockedBadge)).toBeNull()

    cleanup()
    bridge.listBlocks.mockResolvedValueOnce({ ok: true, blocks: [blockEntry({ blockAllAssistants: false })] })
    bridge.unblock.mockResolvedValueOnce({ ok: false, code: 'unavailable' })
    render(wrap(<PersonAssistantAccessSection contact={contact({ origin: 'manual' })} name="Bình" snapshot={snapshot('@owner2:test')} userId={binh} />))
    fireEvent.click(await screen.findByText(copy.personCardUnblockAction))
    fireEvent.click(await screen.findByRole('button', { name: copy.unblockConfirmAction }))
    expect(await screen.findByText(copy.blockActionError)).toBeTruthy()
    expect(screen.getByRole('dialog')).toBeTruthy()
    expect(screen.getByText(copy.personCardReachBlockedBadge)).toBeTruthy()
  })

  it('drops stale listBlocks responses on account switch and assistant switch', async () => {
    let resolveFirstAccount!: (value: AssistantReachBlocksResult) => void
    bridge.listBlocks
      .mockImplementationOnce(() => new Promise(resolve => (resolveFirstAccount = resolve)))
      .mockResolvedValueOnce({ ok: true, blocks: [] })

    const view = render(
      wrap(<PersonAssistantAccessSection contact={contact({ origin: 'manual' })} name="Bình" snapshot={snapshot('@first:test')} userId={binh} />)
    )
    view.rerender(
      wrap(<PersonAssistantAccessSection contact={contact({ origin: 'manual' })} name="Bình" snapshot={snapshot('@second:test')} userId={binh} />)
    )
    await waitFor(() => expect(bridge.listBlocks).toHaveBeenCalledTimes(2))
    await act(async () => resolveFirstAccount({ ok: true, blocks: [blockEntry({ blockAllAssistants: true })] }))
    expect(await screen.findByText(copy.personCardReachAllowedBadge)).toBeTruthy()
    expect(screen.queryByText(copy.personCardReachBlockedBadge)).toBeNull()

    // Assistant switch: late blocks response for previous assistant is dropped
    let resolveFirstAssistant!: (value: AssistantReachBlocksResult) => void
    bridge.listBlocks
      .mockImplementationOnce(() => new Promise(resolve => (resolveFirstAssistant = resolve)))
      .mockResolvedValueOnce({ ok: true, blocks: [] })

    view.rerender(
      wrap(<PersonAssistantAccessSection contact={contact({ origin: 'manual' })} name="Bình" snapshot={snapshot('@third:test', assistantId)} userId={binh} />)
    )
    view.rerender(
      wrap(<PersonAssistantAccessSection contact={contact({ origin: 'manual' })} name="Bình" snapshot={snapshot('@third:test', otherAssistantId)} userId={binh} />)
    )
    await waitFor(() => expect(bridge.listBlocks).toHaveBeenCalledTimes(4))
    await act(async () => resolveFirstAssistant({ ok: true, blocks: [blockEntry({ blockAllAssistants: false })] }))
    expect(await screen.findByText(copy.personCardReachAllowedBadge)).toBeTruthy()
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

  it('does not infer access when the bridge cannot list blocks', async () => {
    window.atumMatrix = { assistantReach: { read: bridge.read } } as unknown as MatrixUiBridge
    const view = render(wrap(<PersonAssistantAccessSection contact={contact({ origin: 'manual' })} name="Bình" snapshot={snapshot()} userId={binh} />))
    await act(async () => {})
    expect(view.container.innerHTML).toBe('')
  })

  it('does not replay a receipt into a reopened card or allow competing writes for the same visitor', async () => {
    let finish!: (result: AssistantReachUnblockResult) => void
    bridge.listBlocks.mockResolvedValue({ ok: true, blocks: [blockEntry()] })
    bridge.unblock.mockImplementationOnce(() => new Promise(resolve => (finish = resolve)))
    const card = wrap(<PersonAssistantAccessSection contact={contact({ origin: 'manual' })} name="Bình" snapshot={snapshot()} userId={binh} />)
    const first = render(card)
    fireEvent.click(await screen.findByText(copy.personCardUnblockAction))
    const confirm = await screen.findByRole('button', { name: copy.unblockConfirmAction })
    fireEvent.click(confirm)
    fireEvent.click(confirm)
    expect(bridge.unblock).toHaveBeenCalledTimes(1)
    expect(screen.getByText(copy.personCardReachBlockedBadge)).toBeTruthy()
    first.unmount()
    render(card)
    expect(await screen.findByText(copy.personCardReachBlockedBadge)).toBeTruthy()
    const result = await blockFromAssistant(snapshot(), { assistantId, visitorMxid: binh, blockAllAssistants: true }, () => owner + '|DEV')
    expect(result).toEqual({ ok: false, code: 'conflict' })
    expect(bridge.block).not.toHaveBeenCalled()

    bridge.listBlocks.mockResolvedValueOnce({ ok: true, blocks: [] })
    await act(async () => finish({
      ok: true,
      receipt: { blocked: false, unblocked: true, visitorMxid: binh, blockedAllAssistants: false, clearedRows: 1 }
    }))
    expect(bridge.listBlocks).toHaveBeenCalledTimes(3)
    expect(await screen.findByText(copy.personCardReachAllowedBadge)).toBeTruthy()
    expect(screen.queryByText(formatReachCopy(copy.unblockSuccessToast, 'Bình'))).toBeNull()
  })

  it('ignores a stale refresh and a late global unblock after the account changes', async () => {
    let finish!: (result: AssistantReachUnblockResult) => void
    bridge.listBlocks.mockResolvedValue({ ok: true, blocks: [blockEntry()] })
    bridge.unblock.mockImplementationOnce(() => new Promise(resolve => (finish = resolve)))
    const view = renderHook(user => useAssistantReachBlocks(snapshot(user), assistantId), { initialProps: owner })
    await waitFor(() => expect(view.result.current.view.status).toBe('ready'))
    const staleRefresh = view.result.current.refresh
    const pending = unblockFromAssistant(snapshot(), { assistantId, visitorMxid: binh, unblockAllAssistants: true }, () => owner + '|DEV')
    view.rerender('@other:test')
    await waitFor(() => expect(view.result.current.view.status).toBe('ready'))
    await act(async () => {
      staleRefresh()
      finish({
        ok: true,
        receipt: { blocked: false, unblocked: true, visitorMxid: binh, blockedAllAssistants: false, clearedRows: 1 }
      })
      await pending
    })
    expect(bridge.listBlocks).toHaveBeenCalledTimes(2)
    expect(view.result.current.view).toEqual({ status: 'ready', blocks: [blockEntry()] })
  })

  it.each([true, false])('ignores a stale list during a global write (blocking = %s) and retains other visitors', async blocking => {
    const global = blockEntry({ blockAllAssistants: true })
    const other = blockEntry({ visitorMxid: '@ana:test', visitorPrincipal: '2b3c4d5e-6f7a-4b8c-9d0e-f1a2b3c4d5e6' })
    const before = blocking ? [] : [global]
    const after = blocking ? [global, other] : [other]
    let finish!: (result: AssistantReachBlocksResult) => void
    bridge.listBlocks.mockResolvedValueOnce({ ok: true, blocks: before })
      .mockImplementationOnce(() => new Promise(resolve => (finish = resolve)))
      .mockResolvedValueOnce({ ok: true, blocks: after })
    bridge.block.mockResolvedValueOnce({ ok: true, receipt: { visitorMxid: binh, blockAllAssistants: true } })
    const first = renderHook(() => useAssistantReachBlocks(snapshot(), assistantId))
    await waitFor(() => expect(first.result.current.view.status).toBe('ready'))
    const second = renderHook(() => useAssistantReachBlocks(snapshot(), otherAssistantId))
    const account = () => owner + '|DEV'

    await act(async () => {
      if (blocking) {
        await blockFromAssistant(snapshot(), { assistantId, visitorMxid: binh, blockAllAssistants: true }, account)
      } else {
        await unblockFromAssistant(snapshot(), { assistantId, visitorMxid: binh, unblockAllAssistants: true }, account)
      }
    })
    await act(async () => finish({ ok: true, blocks: before }))
    expect(second.result.current.view).toEqual({ status: 'ready', blocks: after })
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
