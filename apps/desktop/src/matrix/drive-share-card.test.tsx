import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { I18nProvider } from '@/i18n'

import type { MatrixRoom } from '../../shared/matrix'
import type { DriveShareReceipt, MatrixDriveShareBridge } from '../../shared/matrix-drive-share'

import { MatrixDriveShareCard } from './drive-share-card'
import { matrixDriveShareCopy } from './drive-share-copy'
import { MatrixDriveSendDialog, matrixDriveShareTargets } from './drive-share-dialog'
import { refreshDriveShareAvailability, resetDriveShareState, useDriveShareAvailable } from './drive-share-store'
import { MatrixDriveSharedByMe, sharedWithPerson } from './drive-shared-by-me'

const copy = matrixDriveShareCopy.en
const GRANT = '91000000-0000-4000-8000-f00000000001'
const A = '@user-a1b2c3d4:atum.test'
const B = '@user-b1b2c3d4:atum.test'

// The contract pack's receipts (contracts/atum-identity-forward-v1/fixtures/receipt.*.json).
const recipientReceipt: DriveShareReceipt = {
  schemaVersion: 1, grantId: GRANT, role: 'recipient', state: 'active', revision: 2, kind: 'file',
  counterpartMatrixUser: A, name: 'Q4 budget.pdf', createdAtMs: 1764547200000, activatedAtMs: 1764547201000
}

const grantorReceipt: DriveShareReceipt = { ...recipientReceipt, role: 'grantor', counterpartMatrixUser: B }

function bridge(overrides: Partial<MatrixDriveShareBridge> = {}): MatrixDriveShareBridge {
  return {
    available: vi.fn(async () => true),
    share: vi.fn(async () => ({ ok: true as const, value: { grantId: GRANT, eventId: '$e' } })),
    sendCopy: vi.fn(async () => ({ ok: true as const, value: { eventId: '$c' } })),
    receipt: vi.fn(async () => ({ state: 'active' as const, receipt: recipientReceipt })),
    open: vi.fn(async () => ({ ok: true as const, value: { name: 'Q4 budget.pdf' } })),
    revoke: vi.fn(async () => ({ ok: true as const, value: { state: 'revoked' as const } })),
    sharedByMe: vi.fn(async () => ({ ok: true as const, value: [grantorReceipt] })),
    ...overrides
  }
}

function install(shares: MatrixDriveShareBridge) {
  Object.defineProperty(window, 'atumMatrix', { configurable: true, value: { driveShares: shares } })
}

const draw = (node: React.ReactNode) => render(<I18nProvider configClient={null} initialLocale="en">{node}</I18nProvider>)

beforeEach(() => resetDriveShareState())

afterEach(() => {
  cleanup()
  Reflect.deleteProperty(window, 'atumMatrix')
})

describe('the share card', () => {
  it('recipient: shows the receipt name and opens through main', async () => {
    const shares = bridge()
    install(shares)
    draw(<MatrixDriveShareCard grantId={GRANT} />)

    expect(await screen.findByText('Q4 budget.pdf')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: copy.open }))
    await waitFor(() => expect(shares.open).toHaveBeenCalledWith(GRANT))
  })

  it('sender: "Shared, can be revoked", and Stop sharing is confirmed once', async () => {
    const shares = bridge({ receipt: vi.fn(async () => ({ state: 'active' as const, receipt: grantorReceipt })) })
    install(shares)
    draw(<MatrixDriveShareCard grantId={GRANT} />)

    expect(await screen.findByText(copy.sharedState)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: copy.stopSharing }))
    expect(shares.revoke).not.toHaveBeenCalled()
    expect(screen.getByText(copy.copiesStay)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: copy.stopConfirm }))
    await waitFor(() => expect(shares.revoke).toHaveBeenCalledTimes(1))
  })

  it('revoked: "Access was removed", with no action', async () => {
    install(bridge({ receipt: vi.fn(async () => ({ state: 'revoked' as const, receipt: { ...recipientReceipt, state: 'revoked' as const } })) }))
    const { container } = draw(<MatrixDriveShareCard grantId={GRANT} />)

    expect(await screen.findByText(copy.revoked)).toBeTruthy()
    expect(container.querySelector('[data-matrix-drive-share="revoked"]')).toBeTruthy()
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('unavailable: never a name, never an action', async () => {
    install(bridge({ receipt: vi.fn(async () => ({ state: 'unavailable' as const })) }))
    draw(<MatrixDriveShareCard grantId={GRANT} />)

    expect(await screen.findByText(copy.unavailable)).toBeTruthy()
    expect(screen.getByText(copy.sharedFile)).toBeTruthy()
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('an open the platform refuses as revoked turns the card to "Access was removed"', async () => {
    const receipt = vi.fn()
      .mockResolvedValueOnce({ state: 'active', receipt: recipientReceipt })
      .mockResolvedValue({ state: 'revoked' })

    install(bridge({ receipt, open: vi.fn(async () => ({ ok: false as const, failure: 'revoked' as const })) }))
    draw(<MatrixDriveShareCard grantId={GRANT} />)

    fireEvent.click(await screen.findByRole('button', { name: copy.open }))
    await waitFor(() => expect(screen.queryByRole('button', { name: copy.open })).toBeNull())
    expect(screen.getByText(copy.failure.revoked)).toBeTruthy()
  })
})

function Gate() {
  return <span>{useDriveShareAvailable() ? 'on' : 'off'}</span>
}

describe('the capability gate', () => {
  it('stays hidden until main reports that /me advertises it', async () => {
    install(bridge({ available: vi.fn(async () => false) }))
    draw(<><Gate /><MatrixDriveSharedByMe userId={B} /></>)

    await waitFor(() => expect(screen.getByText('off')).toBeTruthy())
    expect(screen.queryByText(copy.sharedByMe)).toBeNull()
  })

  it('a "not known now" answer keeps the last one', async () => {
    const available = vi.fn().mockResolvedValueOnce(true).mockResolvedValueOnce(null)
    install(bridge({ available }))

    await refreshDriveShareAvailability(true)
    await refreshDriveShareAvailability(true)
    draw(<Gate />)
    expect(screen.getByText('on')).toBeTruthy()
  })

  it('shows "Shared by me" with Stop sharing once advertised', async () => {
    install(bridge())
    draw(<MatrixDriveSharedByMe userId={B} />)

    expect(await screen.findByText(copy.sharedByMe)).toBeTruthy()
    expect(screen.getByText('Q4 budget.pdf')).toBeTruthy()
    expect(sharedWithPerson([grantorReceipt, { ...grantorReceipt, grantId: '91000000-0000-4000-8000-f00000000002', state: 'revoked' }], B))
      .toHaveLength(1)
  })
})

const room = (id: string, extra: Partial<MatrixRoom>): MatrixRoom => ({
  id, name: id, membership: 'join', ...extra
} as MatrixRoom)

const rooms = [
  room('!dm:atum.test', { direct: true, participants: [{ userId: A, membership: 'join' }, { userId: B, membership: 'join' }] as never }),
  room('!group:atum.test', { participants: [{ userId: A, membership: 'join' }, { userId: B, membership: 'join' }, { userId: '@c:atum.test', membership: 'join' }] as never })
]

describe('the Forward picker for a Drive file', () => {
  it('offers only two-person chats with a person', () => {
    expect(matrixDriveShareTargets({ rooms, ownerUserId: A, defaultAssistantName: 'Atum' }).map(item => [item.room.id, item.recipientMatrixUser]))
      .toEqual([['!dm:atum.test', B]])
  })

  it('defaults to Share access and shares with the other person', async () => {
    const shares = bridge()
    install(shares)
    draw(<MatrixDriveSendDialog bridge={shares} defaultAssistantName="Atum" driveRevision={7} onClose={() => {}}
      ownerName="You" ownerUserId={A} rooms={rooms} row={{ id: '91000000-0000-4000-8000-0000000000d1', name: 'Q4 budget.pdf', size: 482113 }} />)

    expect(screen.getByRole('radio', { name: new RegExp(copy.shareAccess) }).getAttribute('aria-checked')).toBe('true')
    expect(screen.getByText(new RegExp(copy.copiesStay))).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /Send to/u }))
    await waitFor(() => expect(shares.share).toHaveBeenCalledWith({
      rowId: '91000000-0000-4000-8000-0000000000d1', driveRevision: 7, roomId: '!dm:atum.test', recipientMatrixUser: B
    }))
    expect(shares.sendCopy).not.toHaveBeenCalled()
  })

  it('Send a copy sends the bytes instead, and a refusal shows its own words', async () => {
    const shares = bridge({ sendCopy: vi.fn(async () => ({ ok: false as const, failure: 'item_unavailable' as const })) })
    install(shares)
    draw(<MatrixDriveSendDialog bridge={shares} defaultAssistantName="Atum" driveRevision={7} onClose={() => {}}
      ownerName="You" ownerUserId={A} rooms={rooms} row={{ id: '91000000-0000-4000-8000-0000000000d1', name: 'Q4 budget.pdf', size: 1 }} />)

    fireEvent.click(screen.getByRole('radio', { name: new RegExp(copy.sendCopy) }))
    fireEvent.click(screen.getByRole('button', { name: /Send to/u }))
    expect(await screen.findByText(copy.failure.item_unavailable)).toBeTruthy()
    expect(shares.share).not.toHaveBeenCalled()
  })
})
