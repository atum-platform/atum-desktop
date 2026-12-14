import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import { describe, expect, it, vi } from 'vitest'

import { I18nProvider } from '@/i18n'

import type { CompanyWorkHostSnapshot } from '../../../shared/company-work/ipc'
import { COMPANY_WORK_CUSTODY_ATTESTATION } from '../../../shared/company-work/protocol'
import { companyWorkCopy } from '../company-work-copy'

import { CompanyWorkPane } from './company-work-pane'
import {
  activeDesignation,
  COMPANY,
  custody,
  DESIGNATION,
  fakeBridge,
  HOME,
  hostSnapshot,
  OTHER_COMPANY,
  PROJECT
} from './test-support'

const en = companyWorkCopy('en')
const projects = [{ id: PROJECT, displayName: 'Atlas' }]
const target = { workProjectId: 'atlas', workspaceDigest: 'a'.repeat(64), rootDigest: 'b'.repeat(64) }

function view(node: ReactNode) {
  return render(<I18nProvider configClient={null} initialLocale="en">{node}</I18nProvider>)
}

function pane(snapshot: CompanyWorkHostSnapshot, options: { manages?: boolean; designation?: boolean } = {}) {
  const bridge = fakeBridge(snapshot)
  const onRefresh = vi.fn()
  const resolver = vi.fn(async () => target)
  view(
    <CompanyWorkPane
      bridge={bridge}
      companyId={COMPANY}
      companyName="Acme"
      designationTarget={options.designation ? resolver : undefined}
      manages={options.manages ?? true}
      onRefresh={onRefresh}
      projects={projects}
      snapshot={snapshot}
    />
  )

  return { bridge, onRefresh, resolver }
}

describe('Company Work host panel', () => {
  it('designates only after the custody terms are shown and attested, with Personal Work exclusion stated first', async () => {
    const { bridge, resolver } = pane(hostSnapshot(), { designation: true })
    fireEvent.click(screen.getByRole('button', { name: en.designateAction }))
    const dialog = await screen.findByRole('dialog')

    expect(within(dialog).getByText(en.designateBulletPersonalSeparated)).toBeTruthy()
    expect(within(dialog).getByText(en.designateBulletDedicatedAccount)).toBeTruthy()
    expect(within(dialog).getByText('This Mac hosts only Atlas for Acme. Moving to another project or company later requires a confirmed erase.')).toBeTruthy()
    expect(within(dialog).getByText('Coding sessions here are billed only to Acme’s company wallet—never your personal wallet.')).toBeTruthy()

    const confirm = within(dialog).getByRole('button', { name: en.designateConfirmAction })
    expect((confirm as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(within(dialog).getByRole('checkbox'))
    fireEvent.click(confirm)

    await waitFor(() => expect(bridge.designateHost).toHaveBeenCalledTimes(1))
    expect(resolver).toHaveBeenCalledWith(PROJECT)
    expect(bridge.designateHost).toHaveBeenCalledWith({
      company: COMPANY,
      companyProject: PROJECT,
      ...target,
      custodyAttestation: COMPANY_WORK_CUSTODY_ATTESTATION
    })
    expect(await screen.findByText('Designated this Mac for Atlas.')).toBeTruthy()
  })

  it('draws no Designate button without a designation target, and none for members', () => {
    pane(hostSnapshot(), { designation: false })
    expect(screen.queryByRole('button', { name: en.designateAction })).toBeNull()
  })

  it('shows the active host with Personal Work locked and releases through a sealing confirmation', async () => {
    const snapshot = hostSnapshot({
      hostMode: 'active',
      custody: custody('active'),
      designation: activeDesignation(),
      personalFloor: { routeEpoch: 7, minimumAcceptanceEpoch: 8, acceptance: 'none', cutoffPending: false, companyHost: true, drainRequired: false, freshAcceptanceRequired: false }
    })
    const { bridge } = pane(snapshot)

    expect(screen.getByText('Hosting Atlas for Acme. Personal Work is separated and locked on this Mac account while designated.')).toBeTruthy()
    expect(screen.getByText(en.personalWorkLockedOnCompanyHostTitle)).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: en.releaseAction }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText(en.releaseDialogBody)).toBeTruthy()
    fireEvent.click(within(dialog).getByRole('button', { name: en.releaseConfirmAction }))

    await waitFor(() => expect(bridge.sealHost).toHaveBeenCalledWith('release'))
    expect(await screen.findByText(en.releaseSuccessToast)).toBeTruthy()
  })

  it('resumes a suspended host for the same project with a fresh attestation', async () => {
    const snapshot = hostSnapshot({ hostMode: 'suspended', custody: custody('sealed'), designation: { ...activeDesignation(), state: 'suspended', suspendReason: 'work_off' } })
    const { bridge } = pane(snapshot, { designation: true })

    expect(screen.getByText(en.hostModeSuspendedTitle)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: en.resumeAction }))
    const dialog = await screen.findByRole('dialog')
    fireEvent.click(within(dialog).getByRole('checkbox'))
    fireEvent.click(within(dialog).getByRole('button', { name: en.resumeConfirmAction }))

    await waitFor(() => expect(bridge.resumeHost).toHaveBeenCalledWith({
      company: COMPANY,
      companyProject: PROJECT,
      designation: DESIGNATION,
      ...target,
      custodyAttestation: COMPANY_WORK_CUSTODY_ATTESTATION
    }))
  })

  it('finishes an authorized erase on this Mac and reports the confirmed erase', async () => {
    const snapshot = hostSnapshot({
      hostMode: 'cleanup_pending',
      custody: custody('erasing'),
      cleanup: { status: 'erase_required', pendingTransition: 3, pendingKind: 'erase', hasPendingJournal: false }
    })
    const { bridge } = pane(snapshot)
    bridge.executeCleanup.mockResolvedValue(hostSnapshot({ hostMode: 'erased' }))

    expect(screen.getByText(en.hostModeCleanupPendingTitle)).toBeTruthy()
    expect(screen.getByText(en.eraseDialogWarning)).toBeTruthy()
    expect(screen.queryByRole('button', { name: en.resumeAction })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: en.hostModeCleanupCompleteAction }))
    const dialog = await screen.findByRole('dialog')
    fireEvent.click(within(dialog).getByRole('button', { name: en.cleanupConfirmAction }))

    await waitFor(() => expect(bridge.executeCleanup).toHaveBeenCalledWith({ homeId: HOME, designation: DESIGNATION, transition: 3, cleanupKind: 'erase' }))
    expect(await screen.findByText(en.cleanupSuccessToast)).toBeTruthy()
  })

  it('says nothing was deleted when the host was resumed before cleanup ran', async () => {
    const snapshot = hostSnapshot({
      hostMode: 'cleanup_pending',
      custody: custody('sealed'),
      cleanup: { status: 'erase_required', pendingTransition: 3, pendingKind: 'seal', hasPendingJournal: false }
    })
    const { bridge } = pane(snapshot)
    bridge.executeCleanup.mockResolvedValue(hostSnapshot({ hostMode: 'sealed', cleanup: { status: 'resumable', pendingTransition: null, pendingKind: null, hasPendingJournal: false } }))

    fireEvent.click(screen.getByRole('button', { name: en.hostModeCleanupCompleteAction }))
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: en.cleanupConfirmAction }))
    expect(await screen.findByText(en.cleanupSupersededNotice)).toBeTruthy()
  })

  it('drains the Personal floor before fresh acceptance after an erase', async () => {
    const snapshot = hostSnapshot({
      hostMode: 'erased',
      personalFloor: { routeEpoch: 7, minimumAcceptanceEpoch: 8, acceptance: 'none', cutoffPending: true, companyHost: false, drainRequired: true, freshAcceptanceRequired: true }
    })
    const bridge = fakeBridge(snapshot)
    const order: string[] = []
    bridge.drainPersonalFloor.mockImplementation(async () => {
      order.push('drain')

      return { routeEpoch: 8, minimumAcceptanceEpoch: 8, acceptance: 'none', cutoffPending: false, companyHost: false, drainRequired: false, freshAcceptanceRequired: true }
    })
    bridge.acceptPersonalFloor.mockImplementation(async () => {
      order.push('accept')

      return { routeEpoch: 8, minimumAcceptanceEpoch: 8, acceptance: 'current', cutoffPending: false, companyHost: false, drainRequired: false, freshAcceptanceRequired: false }
    })
    const onRefresh = vi.fn()
    // Custody is gone after a confirmed erase; the floor recovery alone keeps the panel, even with rollout off.
    view(<CompanyWorkPane bridge={bridge} companyId={COMPANY} companyName="Acme" manages onRefresh={onRefresh} projects={projects}
      snapshot={{ ...snapshot, capability: { capable: false, entitled: false, enabled: false, allowOnce: false } }} />)

    expect(screen.getByText(en.hostModeErasedTitle)).toBeTruthy()
    expect(screen.getByText(en.personalWorkReacceptAfterEraseBody)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: en.personalWorkReacceptAction }))

    await waitFor(() => expect(order).toEqual(['drain', 'accept']))
    expect(onRefresh).toHaveBeenCalled()
  })

  it('rechecks even a previously drained floor and refuses a new cutoff', async () => {
    const floor = { routeEpoch: 8, minimumAcceptanceEpoch: 8, acceptance: 'none' as const, cutoffPending: false, companyHost: false, drainRequired: false, freshAcceptanceRequired: true }
    const { bridge } = pane(hostSnapshot({ hostMode: 'erased', personalFloor: floor }))
    bridge.drainPersonalFloor.mockResolvedValue({ ...floor, cutoffPending: true })
    fireEvent.click(screen.getByRole('button', { name: en.personalWorkReacceptAction }))
    await waitFor(() => expect(bridge.drainPersonalFloor).toHaveBeenCalledOnce())
    expect(bridge.acceptPersonalFloor).not.toHaveBeenCalled()
  })

  it('never accepts the Personal floor when the drain is still owed', async () => {
    const snapshot = hostSnapshot({
      hostMode: 'erased',
      personalFloor: { routeEpoch: 7, minimumAcceptanceEpoch: 8, acceptance: 'none', cutoffPending: true, companyHost: false, drainRequired: true, freshAcceptanceRequired: true }
    })
    const { bridge } = pane(snapshot)
    bridge.drainPersonalFloor.mockResolvedValue(snapshot.personalFloor!)

    fireEvent.click(screen.getByRole('button', { name: en.personalWorkReacceptAction }))
    expect(await screen.findByText(en.errorActionUnavailable)).toBeTruthy()
    expect(bridge.acceptPersonalFloor).not.toHaveBeenCalled()
  })

  it('reads another company’s custody on this Mac as the one-project refusal, with no controls', () => {
    pane(hostSnapshot({ custody: custody('active', OTHER_COMPANY) }), { designation: true })
    // Not custody for this company, but an entitled owner with a designation target still sees why they cannot designate.
    expect(screen.getByText(en.hostModeRefusedOtherProjectTitle)).toBeTruthy()
    expect(screen.queryByRole('button', { name: en.designateAction })).toBeNull()
    expect(screen.queryByRole('button', { name: en.releaseAction })).toBeNull()
  })
})
