import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { I18nProvider } from '@/i18n'

import type { MatrixWorkViewState } from '../../../shared/matrix-work'
import type {
  MatrixWorkPhoneBridge,
  WorkPhoneDirectoryPhone,
  WorkPhoneProjectSummary,
  WorkPhoneStatusSnapshot
} from '../../../shared/matrix-work-phone'

import { WorkPhoneSettings } from './phone-settings'
import { copies } from './phone-settings-copy'
import { workPhoneErrorKind } from './phone-settings-model'
import { $work, resetWorkStoreForTests } from './store'
import { MatrixWorkSettings } from './work-settings'

const en = copies.en
const PAIRED_ID = 'a1b2c3d4-1111-4111-8111-a1b2c3d4e5f6'
const READY_ID = 'b2c3d4e5-2222-4222-8222-b2c3d4e5f6a7'
const KEY_A = 'A'.repeat(43)
const KEY_B = 'B'.repeat(43)
const KEY_C = 'C'.repeat(43)

beforeEach(resetWorkStoreForTests)
afterEach(cleanup)

/** Electron's wrapping of a main-process throw, as the renderer sees it. */
const remote = (code: string) => new Error(`Error invoking remote method 'matrix:work-phone:request': Error: ${code}`)

const OFF: WorkPhoneStatusSnapshot = {
  enabled: false,
  managed: false,
  bound: false,
  pairedPhones: [],
  projects: [],
  statement: { active: false, grantCount: 0, classGen: 0 }
}

function project(overrides: Partial<WorkPhoneProjectSummary> & Pick<WorkPhoneProjectSummary, 'projectId' | 'title'>): WorkPhoneProjectSummary {
  return { classification: 'unknown', basis: null, phoneEnabled: false, inScope: false, ...overrides }
}

function bound(overrides: Partial<WorkPhoneStatusSnapshot> = {}): WorkPhoneStatusSnapshot {
  return {
    enabled: true,
    managed: false,
    bound: true,
    pairedPhones: [
      { phoneId: PAIRED_ID, displayName: 'Lan’s iPhone', phoneEpoch: 1, read: true, reply: true, decide: false, generation: 1, pairedAt: Date.UTC(2026, 11, 1) }
    ],
    projects: [
      project({ projectId: 'proj-new', title: 'Garden notes' }),
      project({ projectId: 'proj-mine', title: 'Side project', classification: 'personal', basis: 'owner_attested' }),
      project({ projectId: 'proj-org', title: 'Acme app', classification: 'company', basis: 'company_claim' })
    ],
    statement: { active: true, grantCount: 1, classGen: 1 },
    ...overrides
  }
}

function directory(): WorkPhoneDirectoryPhone[] {
  return [
    {
      phoneId: PAIRED_ID,
      displayName: 'Lan’s iPhone',
      phoneEpoch: 1,
      identityKey: KEY_A,
      approvalKey: KEY_B,
      enrollmentEpoch: 3,
      state: 'active',
      pairingCode: '111111',
      paired: true,
      grants: { read: true, reply: true, decide: false }
    },
    {
      phoneId: READY_ID,
      displayName: 'Work iPhone',
      phoneEpoch: 2,
      identityKey: KEY_C,
      approvalKey: KEY_A,
      enrollmentEpoch: 3,
      state: 'active',
      pairingCode: '042819',
      paired: false,
      grants: { read: false, reply: false, decide: false }
    }
  ]
}

function bridge(status: WorkPhoneStatusSnapshot = bound()) {
  return {
    status: vi.fn(async () => status),
    listPhones: vi.fn(async () => directory()),
    confirmPhone: vi.fn(async () => status),
    updatePhoneGrants: vi.fn(async () => status),
    removePhone: vi.fn(async () => status),
    attestPersonalProject: vi.fn(async () => status),
    setProjectPhoneSwitch: vi.fn(async () => status)
  } satisfies MatrixWorkPhoneBridge
}

function show(port: MatrixWorkPhoneBridge, workView: MatrixWorkViewState = 'ready') {
  return render(
    <I18nProvider configClient={null} initialLocale="en">
      <WorkPhoneSettings bridge={port} workView={workView} />
    </I18nProvider>
  )
}

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void

  const promise = new Promise<T>((yes, no) => {
    resolve = yes
    reject = no
  })

  return { promise, resolve, reject }
}

const pane = () => document.querySelector('[data-work-phone-settings]')

describe('Phone access — default OFF, fail closed', () => {
  it('draws no phone chrome and never asks for phones while the feature is off', async () => {
    const port = bridge(OFF)
    show(port)

    await waitFor(() => expect(port.status).toHaveBeenCalled())
    await act(async () => {})
    expect(pane()).toBeNull()
    expect(screen.queryByText(en.paneTitle)).toBeNull()
    expect(screen.queryByText(en.managedMacTitle)).toBeNull()
    expect(port.listPhones).not.toHaveBeenCalled()
  })

  it('stays undrawn when the first status read fails', async () => {
    const port = bridge()
    port.status.mockRejectedValue(remote('matrix_work_phone_request_invalid'))
    show(port)

    await waitFor(() => expect(port.status).toHaveBeenCalled())
    await act(async () => {})
    expect(pane()).toBeNull()
    expect(port.listPhones).not.toHaveBeenCalled()
  })

  it('sits under the Work switch in Settings › This Mac only when main reports it on', async () => {
    $work.set({ view: 'ready', protons: 'ok' })
    const off = bridge(OFF)
    render(
      <I18nProvider configClient={null} initialLocale="en">
        <MatrixWorkSettings bridge={{ setWork: vi.fn(async () => {}) }} phoneBridge={off} />
      </I18nProvider>
    )

    await waitFor(() => expect(off.status).toHaveBeenCalled())
    await act(async () => {})
    expect(document.querySelector('[data-matrix-work-settings]')).not.toBeNull()
    expect(pane()).toBeNull()

    cleanup()
    const on = bridge()
    render(
      <I18nProvider configClient={null} initialLocale="en">
        <MatrixWorkSettings bridge={{ setWork: vi.fn(async () => {}) }} phoneBridge={on} />
      </I18nProvider>
    )
    expect(await screen.findByText(en.paneTitle)).toBeTruthy()
  })
})

describe('Phone access — blocked states', () => {
  it('explains a managed Mac and asks for nothing more', async () => {
    const port = bridge({ ...OFF, managed: true })
    show(port)

    expect(await screen.findByText(en.managedMacTitle)).toBeTruthy()
    expect(screen.getByText(en.managedMacBody)).toBeTruthy()
    expect(document.querySelector('[data-work-phone-pill]')?.textContent).toBe(en.statusUnavailable)
    expect(document.querySelector('[data-work-phone-phones]')).toBeNull()
    expect(port.listPhones).not.toHaveBeenCalled()
  })

  it('explains a company Mac', async () => {
    const port = bridge(
      bound({ projects: [project({ projectId: 'p', title: 'P', classification: 'restricted', basis: 'company_host' })] })
    )

    show(port)

    expect(await screen.findByText(en.companyMacTitle)).toBeTruthy()
    expect(document.querySelector('[data-work-phone-projects]')).toBeNull()
    expect(port.listPhones).not.toHaveBeenCalled()
  })

  it('says Work is off, with an Off pill', async () => {
    const port = bridge()
    show(port, 'off')

    expect(await screen.findByText(en.workOffTitle)).toBeTruthy()
    expect(document.querySelector('[data-work-phone-pill]')?.textContent).toBe(en.statusOff)
    expect(port.listPhones).not.toHaveBeenCalled()
  })

  it('says Work is getting ready while this Mac is not bound yet', async () => {
    const port = bridge({ ...OFF, enabled: true })
    show(port, 'starting')

    expect(await screen.findByText(en.workNotReadyTitle)).toBeTruthy()
    expect(port.listPhones).not.toHaveBeenCalled()
  })

  it('asks for an update when the phone list needs a newer Atum, and retries a lost connection', async () => {
    const port = bridge()
    port.listPhones.mockRejectedValueOnce(remote('device_services_426'))
    show(port)

    expect(await screen.findByText(en.workUpdateRequiredTitle)).toBeTruthy()

    cleanup()
    const flaky = bridge()
    flaky.listPhones.mockRejectedValueOnce(remote('device_services_503'))
    show(flaky)

    expect(await screen.findByText(en.connectionUnavailableTitle)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: en.retryAction }))
    expect(await screen.findByText('Work iPhone')).toBeTruthy()
    expect(screen.queryByText(en.connectionUnavailableTitle)).toBeNull()
  })
})

describe('Phone access — phones', () => {
  it('shows the summary, paired phones with their access, and phones ready to pair', async () => {
    const port = bridge()
    show(port)

    const paired = await screen.findByText('Lan’s iPhone')
    expect(screen.getByText(en.summaryPhonesOne)).toBeTruthy()
    expect(screen.getByText(en.summaryNoSharedProjects)).toBeTruthy()
    expect(document.querySelector('[data-work-phone-pill]')?.textContent).toBe(en.statusActive)
    expect(paired.closest('[data-work-phone-paired]')?.textContent).toContain('Access: Read, Reply')
    expect(screen.getByText(en.pairedPhonesHeading)).toBeTruthy()
    expect(screen.getByText(en.availablePhonesHeading)).toBeTruthy()
    expect(screen.getByText(en.pairedNoProjectsNotice)).toBeTruthy()
    expect(screen.getByText(en.privacyFootnote)).toBeTruthy()
  })

  it('pairs with the exact facts the code on screen was computed from, Read locked on', async () => {
    const port = bridge()
    show(port)

    fireEvent.click(await screen.findByRole('button', { name: en.setUpPhoneAction }))
    const dialog = await screen.findByRole('dialog')

    expect(within(dialog).getByText('Pair Work iPhone')).toBeTruthy()
    const code = within(dialog).getByRole('img', { name: 'Six-digit pairing code 0 4 2 8 1 9' })
    expect(code.getAttribute('data-work-phone-pairing-code')).toBe('042819')
    expect(within(dialog).getByText(en.pairModalCodeWarning)).toBeTruthy()

    const read = within(dialog).getByRole('checkbox', { name: 'Allow Read for Work iPhone' })
    expect(read.getAttribute('data-state')).toBe('checked')
    expect(read.hasAttribute('disabled')).toBe(true)
    expect(within(dialog).getByText(en.permissionReadRequiredBadge)).toBeTruthy()

    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Allow Approve for Work iPhone' }))
    const confirm = within(dialog).getByRole('button', { name: en.pairModalConfirmAction })
    fireEvent.click(confirm)
    fireEvent.click(confirm)

    await waitFor(() => expect(port.confirmPhone).toHaveBeenCalledTimes(1))
    expect(port.confirmPhone).toHaveBeenCalledWith({
      phoneId: READY_ID,
      phoneEpoch: 2,
      identityKey: KEY_C,
      approvalKey: KEY_A,
      enrollmentEpoch: 3,
      pairingCode: '042819',
      reply: false,
      decide: true
    })
    expect(await screen.findByText('Paired Work iPhone with this Mac.')).toBeTruthy()
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('opens a phone picker from the header and keeps Confirm off until a phone is chosen', async () => {
    const port = bridge()
    show(port)

    fireEvent.click(await screen.findByRole('button', { name: en.pairPhoneAction }))
    const dialog = await screen.findByRole('dialog')

    expect(within(dialog).getByText(en.pairModalSelectPhoneHint)).toBeTruthy()
    expect(within(dialog).getByRole('button', { name: en.pairModalConfirmAction }).hasAttribute('disabled')).toBe(true)
    fireEvent.click(within(dialog).getByRole('radio', { name: 'Work iPhone' }))
    expect(within(dialog).getByRole('img', { name: 'Six-digit pairing code 0 4 2 8 1 9' })).toBeTruthy()
    expect(within(dialog).getByRole('button', { name: en.pairModalConfirmAction }).hasAttribute('disabled')).toBe(false)
  })

  it('maps a failed pairing to plain words, never a code', async () => {
    const port = bridge()
    port.confirmPhone.mockRejectedValueOnce(remote('device_services_429'))
    show(port)

    fireEvent.click(await screen.findByRole('button', { name: en.setUpPhoneAction }))
    const dialog = await screen.findByRole('dialog')
    fireEvent.click(within(dialog).getByRole('button', { name: en.pairModalConfirmAction }))

    expect(await within(dialog).findByText(en.errorRateLimited)).toBeTruthy()
    expect(dialog.textContent).not.toMatch(/device_services|work_phone|Error invoking/u)
  })

  it('shows the fresh code when the phone’s keys rotated, and sends the fresh facts', async () => {
    const port = bridge()
    port.confirmPhone.mockRejectedValueOnce(remote('work_phone_key_rotated'))
    show(port)

    fireEvent.click(await screen.findByRole('button', { name: en.setUpPhoneAction }))
    const dialog = await screen.findByRole('dialog')
    const rotated = directory().map(phone => (phone.phoneId === READY_ID ? { ...phone, phoneEpoch: 3, identityKey: KEY_B, pairingCode: '777000' } : phone))
    port.listPhones.mockResolvedValue(rotated)
    fireEvent.click(within(dialog).getByRole('button', { name: en.pairModalConfirmAction }))

    expect(await within(dialog).findByRole('img', { name: 'Six-digit pairing code 7 7 7 0 0 0' })).toBeTruthy()
    expect(within(dialog).getAllByText(en.errorStateChangedNotice).length).toBeGreaterThan(0)

    fireEvent.click(within(dialog).getByRole('button', { name: en.pairModalConfirmAction }))
    await waitFor(() => expect(port.confirmPhone).toHaveBeenCalledTimes(2))
    expect(port.confirmPhone).toHaveBeenLastCalledWith(expect.objectContaining({ phoneEpoch: 3, identityKey: KEY_B, pairingCode: '777000' }))
  })

  it('edits Reply and Approve for a paired phone', async () => {
    const port = bridge()
    show(port)

    fireEvent.click(await screen.findByRole('button', { name: en.editPhoneAccessAction }))
    const dialog = await screen.findByRole('dialog')

    expect(within(dialog).getByText('Access for Lan’s iPhone')).toBeTruthy()
    expect(within(dialog).getByRole('checkbox', { name: 'Allow Reply for Lan’s iPhone' }).getAttribute('data-state')).toBe('checked')
    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Allow Reply for Lan’s iPhone' }))
    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Allow Approve for Lan’s iPhone' }))
    fireEvent.click(within(dialog).getByRole('button', { name: en.editAccessSaveAction }))

    await waitFor(() => expect(port.updatePhoneGrants).toHaveBeenCalledWith({ phoneId: PAIRED_ID, reply: false, decide: true }))
    expect(await screen.findByText('Updated access for Lan’s iPhone.')).toBeTruthy()
  })

  it('keeps saved grants in the next edit even if the directory refresh fails', async () => {
    const port = bridge()
    const saved = bound()
    saved.pairedPhones[0]!.reply = false
    port.updatePhoneGrants.mockResolvedValue(saved)
    show(port)

    fireEvent.click(await screen.findByRole('button', { name: en.editPhoneAccessAction }))
    const dialog = await screen.findByRole('dialog')
    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Allow Reply for Lan’s iPhone' }))
    port.listPhones.mockRejectedValueOnce(remote('device_services_429'))
    fireEvent.click(within(dialog).getByRole('button', { name: en.editAccessSaveAction }))

    await screen.findByText(en.errorRateLimited)
    fireEvent.click(screen.getByRole('button', { name: en.editPhoneAccessAction }))
    const reopened = await screen.findByRole('dialog')
    expect(within(reopened).getByRole('checkbox', { name: 'Allow Reply for Lan’s iPhone' }).getAttribute('data-state')).toBe('unchecked')
    fireEvent.click(within(reopened).getByRole('checkbox', { name: 'Allow Approve for Lan’s iPhone' }))
    fireEvent.click(within(reopened).getByRole('button', { name: en.editAccessSaveAction }))
    expect(port.updatePhoneGrants).toHaveBeenLastCalledWith({ phoneId: PAIRED_ID, reply: false, decide: true })
  })

  it('removes a phone only after its own confirmation', async () => {
    const port = bridge()
    port.removePhone.mockResolvedValue(bound({ pairedPhones: [] }))
    show(port)

    fireEvent.click(await screen.findByRole('button', { name: en.removePhoneAction }))
    const dialog = await screen.findByRole('dialog')

    expect(within(dialog).getByText('Remove Lan’s iPhone?')).toBeTruthy()
    expect(port.removePhone).not.toHaveBeenCalled()
    port.listPhones.mockRejectedValueOnce(remote('device_services_429'))
    fireEvent.click(within(dialog).getByRole('button', { name: en.removePhoneConfirmAction }))

    await waitFor(() => expect(port.removePhone).toHaveBeenCalledWith({ phoneId: PAIRED_ID }))
    expect(await screen.findByText('Removed access for Lan’s iPhone.')).toBeTruthy()
    await screen.findByText(en.errorRateLimited)
    expect(document.querySelector('[data-work-phone-paired]')).toBeNull()
    expect(document.querySelector(`[data-work-phone-ready="${PAIRED_ID}"]`)).not.toBeNull()
  })
})

describe('Phone access — projects: two separate owner acts', () => {
  it('keeps the switch off and disabled until a project is confirmed personal; organization projects cannot be confirmed', async () => {
    const port = bridge()
    show(port)

    const fresh = await screen.findByRole('switch', { name: 'Allow Garden notes on paired phones' })
    expect(fresh.hasAttribute('disabled')).toBe(true)
    expect(document.querySelector('[data-work-phone-project="proj-new"]')?.textContent).toContain(en.projectStatusNotConfirmed)

    const org = screen.getByRole('switch', { name: 'Allow Acme app on paired phones' })
    expect(org.hasAttribute('disabled')).toBe(true)
    expect(document.querySelector('[data-work-phone-attest="proj-org"]')).toBeNull()

    const mine = screen.getByRole('switch', { name: 'Allow Side project on paired phones' })
    expect(mine.hasAttribute('disabled')).toBe(false)
    expect(mine.getAttribute('data-state')).toBe('unchecked')
  })

  it('Act 1 confirms the project as personal and never turns its phone access on', async () => {
    const port = bridge()
    port.attestPersonalProject.mockResolvedValue(
      bound({
        projects: [
          project({ projectId: 'proj-new', title: 'Garden notes', classification: 'personal', basis: 'owner_attested' }),
          project({ projectId: 'proj-mine', title: 'Side project', classification: 'personal', basis: 'owner_attested' })
        ]
      })
    )
    show(port)

    fireEvent.click(await screen.findByRole('button', { name: en.projectConfirmPersonalAction }))
    const dialog = await screen.findByRole('dialog')

    expect(within(dialog).getByText('Confirm Garden notes is personal')).toBeTruthy()
    expect(within(dialog).getByText(en.attestModalSeparateStepNote)).toBeTruthy()
    const confirm = within(dialog).getByRole('button', { name: en.attestModalConfirmAction })
    expect(confirm.hasAttribute('disabled')).toBe(true)

    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'I confirm Garden notes is my personal project.' }))
    fireEvent.click(confirm)

    await waitFor(() => expect(port.attestPersonalProject).toHaveBeenCalledWith({ projectId: 'proj-new' }))
    expect(await screen.findByText(/Confirmed Garden notes as a personal project/u)).toBeTruthy()
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

    const toggle = screen.getByRole('switch', { name: 'Allow Garden notes on paired phones' })
    expect(toggle.hasAttribute('disabled')).toBe(false)
    expect(toggle.getAttribute('data-state')).toBe('unchecked')
    expect(port.setProjectPhoneSwitch).not.toHaveBeenCalled()
  })

  it('Act 2 turns phone access on for a confirmed personal project', async () => {
    const port = bridge()
    port.setProjectPhoneSwitch.mockResolvedValue(
      bound({ projects: [project({ projectId: 'proj-mine', title: 'Side project', classification: 'personal', basis: 'owner_attested', phoneEnabled: true })] })
    )
    show(port)

    fireEvent.click(await screen.findByRole('switch', { name: 'Allow Side project on paired phones' }))

    await waitFor(() => expect(port.setProjectPhoneSwitch).toHaveBeenCalledWith({ projectId: 'proj-mine', enabled: true }))
    expect(await screen.findByText('Phone access turned on for Side project.')).toBeTruthy()
    expect(screen.getByRole('switch', { name: 'Allow Side project on paired phones' }).getAttribute('data-state')).toBe('checked')
    expect(port.attestPersonalProject).not.toHaveBeenCalled()
  })

  it('says the folder changed when main no longer holds the project personal, and offers to confirm again', async () => {
    const port = bridge()
    port.setProjectPhoneSwitch.mockRejectedValueOnce(remote('work_phone_project_not_personal'))
    show(port)

    const toggle = await screen.findByRole('switch', { name: 'Allow Side project on paired phones' })
    port.status.mockResolvedValue(bound({ projects: [project({ projectId: 'proj-mine', title: 'Side project' })] }))
    fireEvent.click(toggle)

    expect(
      await screen.findByText('The folder for Side project changed before this update finished. Confirm it as personal again before turning on phone access.')
    ).toBeTruthy()
    await waitFor(() =>
      expect(document.querySelector('[data-work-phone-project="proj-mine"]')?.getAttribute('data-work-phone-project-badge')).toBe('folderChanged')
    )
    expect(screen.getByRole('button', { name: en.projectReconfirmPersonalAction })).toBeTruthy()
    expect(screen.getByRole('switch', { name: 'Allow Side project on paired phones' }).getAttribute('data-state')).toBe('unchecked')
  })

  it('drops a status read that started before a newer answer landed', async () => {
    const port = bridge()
    show(port)

    const toggle = await screen.findByRole('switch', { name: 'Allow Side project on paired phones' })
    const slow = deferred<WorkPhoneStatusSnapshot>()
    port.status.mockImplementationOnce(() => slow.promise)
    act(() => void window.dispatchEvent(new Event('focus')))

    port.setProjectPhoneSwitch.mockResolvedValue(
      bound({ projects: [project({ projectId: 'proj-mine', title: 'Side project', classification: 'personal', basis: 'owner_attested', phoneEnabled: true })] })
    )
    fireEvent.click(toggle)
    await waitFor(() => expect(screen.getByRole('switch', { name: 'Allow Side project on paired phones' }).getAttribute('data-state')).toBe('checked'))

    await act(async () => slow.resolve(bound()))
    expect(screen.getByRole('switch', { name: 'Allow Side project on paired phones' }).getAttribute('data-state')).toBe('checked')
  })

  it('draws nothing after unmount, whatever lands late', async () => {
    const port = bridge()
    const late = deferred<WorkPhoneDirectoryPhone[]>()
    port.listPhones.mockImplementationOnce(() => late.promise)
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
    const view = show(port)

    await waitFor(() => expect(port.listPhones).toHaveBeenCalled())
    view.unmount()
    await act(async () => late.resolve(directory()))
    expect(errors).not.toHaveBeenCalled()
    errors.mockRestore()
  })

  it('Sol R1 P1 #1: re-reads status when Work transitions off -> ready and drops open pairing dialogs & cached codes across Work restart', async () => {
    let currentStatus = bound({ bound: false, statement: { active: false, grantCount: 0, classGen: 0 } })
    let dirCall = 0
    const port = bridge()
    port.status.mockImplementation(async () => currentStatus)
    port.listPhones.mockImplementation(async () => {
      dirCall += 1

      return directory().map(item =>
        item.phoneId === READY_ID ? { ...item, pairingCode: dirCall === 1 ? '042819' : '991122' } : item
      )
    })

    const view = show(port, 'off')
    expect(await screen.findByText(en.workOffTitle)).toBeTruthy()
    expect(port.listPhones).not.toHaveBeenCalled()

    // Turning Work on transitions straight into ready without manual refresh or window focus.
    currentStatus = bound()
    view.rerender(
      <I18nProvider configClient={null} initialLocale="en">
        <WorkPhoneSettings bridge={port} workView="ready" />
      </I18nProvider>
    )
    expect(await screen.findByText('Work iPhone')).toBeTruthy()

    // Open pairing modal showing code 042819, then turn Work off and back on -> modal must NOT reopen with cached code.
    fireEvent.click(screen.getByRole('button', { name: en.setUpPhoneAction }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByLabelText('Six-digit pairing code 0 4 2 8 1 9')).toBeTruthy()

    view.rerender(
      <I18nProvider configClient={null} initialLocale="en">
        <WorkPhoneSettings bridge={port} workView="off" />
      </I18nProvider>
    )
    expect(await screen.findByText(en.workOffTitle)).toBeTruthy()
    expect(screen.queryByRole('dialog')).toBeNull()

    view.rerender(
      <I18nProvider configClient={null} initialLocale="en">
        <WorkPhoneSettings bridge={port} workView="ready" />
      </I18nProvider>
    )
    expect(await screen.findByText('Work iPhone')).toBeTruthy()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(port.listPhones).toHaveBeenCalledTimes(2)
  })

  it('Sol R1 P1 #2: Refresh does not call listPhones() when refreshed status reports the flag is OFF', async () => {
    const port = bridge()
    show(port)

    await screen.findByText('Work iPhone')
    expect(port.listPhones).toHaveBeenCalledTimes(1)

    port.status.mockResolvedValueOnce({
      enabled: false,
      managed: false,
      bound: false,
      pairedPhones: [],
      projects: [],
      statement: { active: false, grantCount: 0, classGen: 0 }
    })

    fireEvent.click(screen.getByRole('button', { name: en.refreshAction }))
    await waitFor(() => expect(screen.queryByText(en.paneTitle)).toBeNull())
    expect(port.listPhones).toHaveBeenCalledTimes(1)
  })

  it('Sol R1 P1 #3: phone removal blocks duplicate clicks and blocks cancel while in flight', async () => {
    const pending = deferred<WorkPhoneStatusSnapshot>()
    const port = bridge()
    port.removePhone.mockImplementation(() => pending.promise)
    show(port)

    fireEvent.click(await screen.findByRole('button', { name: en.removePhoneAction }))
    const dialog = await screen.findByRole('dialog')
    const confirmBtn = within(dialog).getByRole('button', { name: en.removePhoneConfirmAction })
    const cancelBtn = within(dialog).getByRole('button', { name: en.cancelAction })

    fireEvent.click(confirmBtn)
    fireEvent.click(confirmBtn)
    expect(port.removePhone).toHaveBeenCalledTimes(1)
    expect(cancelBtn.hasAttribute('disabled')).toBe(true)

    fireEvent.click(cancelBtn)
    expect(screen.getByRole('dialog')).toBeTruthy()

    await act(async () => pending.resolve(bound({ pairedPhones: [] })))
    expect(await screen.findByText('Removed access for Lan’s iPhone.')).toBeTruthy()
  })

  it('Sol R1 P1 #4: Act 1 shows restricted alert instead of a false personal-confirmation toast when Platform returns restricted', async () => {
    const port = bridge()
    port.attestPersonalProject.mockResolvedValueOnce(
      bound({
        projects: [
          project({ projectId: 'proj-new', title: 'Garden notes', classification: 'restricted', basis: 'company_claim' }),
          project({ projectId: 'proj-mine', title: 'Side project', classification: 'personal', basis: 'owner_attested' })
        ]
      })
    )
    show(port)

    fireEvent.click(await screen.findByRole('button', { name: en.projectConfirmPersonalAction }))
    const dialog = await screen.findByRole('dialog')
    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'I confirm Garden notes is my personal project.' }))
    fireEvent.click(within(dialog).getByRole('button', { name: en.attestModalConfirmAction }))

    await waitFor(() => expect(port.attestPersonalProject).toHaveBeenCalledWith({ projectId: 'proj-new' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

    expect(screen.queryByText(/Confirmed Garden notes as a personal project/u)).toBeNull()
    expect((await screen.findByRole('alert')).textContent).toContain(
      'Garden notes can’t be confirmed as personal because of an organization restriction.'
    )
    expect(screen.getByText(en.projectStatusRestricted)).toBeTruthy()
    expect(port.setProjectPhoneSwitch).not.toHaveBeenCalled()
  })

  it('Sol R2 P1 #3: pending removal of Phone A across a Work restart does not schedule a stale close timer onto Phone B’s dialog', async () => {
    const SECOND_PAIRED_ID = 'c3d4e5f6-3333-4333-8333-c3d4e5f6a7b8'
    const twoPairedStatus = bound({
      pairedPhones: [
        { phoneId: PAIRED_ID, displayName: 'Lan’s iPhone', phoneEpoch: 1, read: true, reply: true, decide: false, generation: 1, pairedAt: Date.UTC(2026, 11, 1) },
        { phoneId: SECOND_PAIRED_ID, displayName: 'Backup iPhone', phoneEpoch: 1, read: true, reply: false, decide: false, generation: 1, pairedAt: Date.UTC(2026, 11, 2) }
      ]
    })
    const twoPairedDir: WorkPhoneDirectoryPhone[] = [
      directory()[0]!,
      {
        phoneId: SECOND_PAIRED_ID,
        displayName: 'Backup iPhone',
        phoneEpoch: 1,
        identityKey: KEY_C,
        approvalKey: KEY_A,
        enrollmentEpoch: 3,
        state: 'active',
        pairingCode: '222222',
        paired: true,
        grants: { read: true, reply: false, decide: false }
      }
    ]
    const pendingRemovalA = deferred<WorkPhoneStatusSnapshot>()
    const port = bridge(twoPairedStatus)
    port.listPhones.mockResolvedValue(twoPairedDir)
    port.removePhone.mockImplementationOnce(() => pendingRemovalA.promise)

    const view = show(port, 'ready')
    const removeButtons = await screen.findAllByRole('button', { name: en.removePhoneAction })
    fireEvent.click(removeButtons[0]!)
    const dialogA = await screen.findByRole('dialog')
    expect(within(dialogA).getByText('Remove Lan’s iPhone?')).toBeTruthy()
    fireEvent.click(within(dialogA).getByRole('button', { name: en.removePhoneConfirmAction }))
    expect(port.removePhone).toHaveBeenCalledWith({ phoneId: PAIRED_ID })

    // Work turns off and returns while Phone A's removal is still pending -> dialog unmounts cleanly.
    view.rerender(
      <I18nProvider configClient={null} initialLocale="en">
        <WorkPhoneSettings bridge={port} workView="off" />
      </I18nProvider>
    )
    expect(await screen.findByText(en.workOffTitle)).toBeTruthy()
    expect(screen.queryByRole('dialog')).toBeNull()

    view.rerender(
      <I18nProvider configClient={null} initialLocale="en">
        <WorkPhoneSettings bridge={port} workView="ready" />
      </I18nProvider>
    )
    const removingBtnA = await screen.findByRole('button', { name: en.removePhoneRemovingAction })
    expect(removingBtnA.hasAttribute('disabled')).toBe(true)
    const removeBtnB = await screen.findByRole('button', { name: en.removePhoneAction })
    fireEvent.click(removeBtnB)
    const dialogB = await screen.findByRole('dialog')
    expect(within(dialogB).getByText('Remove Backup iPhone?')).toBeTruthy()

    // Now Phone A's stale removal resolves -> must NOT schedule ConfirmDialog's 600ms close timer onto Phone B!
    await act(async () => {
      pendingRemovalA.resolve(twoPairedStatus)
    })
    await new Promise(resolve => setTimeout(resolve, 750))
    const stillOpenDialogB = screen.getByRole('dialog')
    expect(within(stillOpenDialogB).getByText('Remove Backup iPhone?')).toBeTruthy()
  })

  it('Sol R2 P1 #1/#2: waits for fresh status across a Work restart before calling listPhones() and skips listPhones() if removal returns flag-OFF', async () => {
    const port = bridge()
    const view = show(port, 'ready')
    await screen.findByText('Work iPhone')
    expect(port.listPhones).toHaveBeenCalledTimes(1)

    // 1. Restart with delayed status replies where the fresh status reports flag OFF -> zero extra listPhones()!
    const delayedOff = deferred<WorkPhoneStatusSnapshot>()
    const delayedReady = deferred<WorkPhoneStatusSnapshot>()
    port.status
      .mockImplementationOnce(() => delayedOff.promise)
      .mockImplementationOnce(() => delayedReady.promise)

    view.rerender(
      <I18nProvider configClient={null} initialLocale="en">
        <WorkPhoneSettings bridge={port} workView="off" />
      </I18nProvider>
    )
    view.rerender(
      <I18nProvider configClient={null} initialLocale="en">
        <WorkPhoneSettings bridge={port} workView="ready" />
      </I18nProvider>
    )
    expect(port.listPhones).toHaveBeenCalledTimes(1)

    await act(async () => {
      delayedOff.resolve(bound())
      delayedReady.resolve({
        enabled: false,
        managed: false,
        bound: false,
        pairedPhones: [],
        projects: [],
        statement: { active: false, grantCount: 0, classGen: 0 }
      })
    })
    await waitFor(() => expect(screen.queryByText(en.paneTitle)).toBeNull())
    expect(port.listPhones).toHaveBeenCalledTimes(1)

    // 2. Removal returning flag-OFF status must NOT trigger listPhones()!
    const port2 = bridge()
    port2.removePhone.mockResolvedValueOnce({
      enabled: false,
      managed: false,
      bound: false,
      pairedPhones: [],
      projects: [],
      statement: { active: false, grantCount: 0, classGen: 0 }
    })
    view.unmount()
    show(port2, 'ready')
    await screen.findByText('Work iPhone')
    expect(port2.listPhones).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByRole('button', { name: en.removePhoneAction }))
    const dialog = await screen.findByRole('dialog')
    fireEvent.click(within(dialog).getByRole('button', { name: en.removePhoneConfirmAction }))
    await waitFor(() => expect(screen.queryByText(en.paneTitle)).toBeNull())
    expect(port2.listPhones).toHaveBeenCalledTimes(1)
  })

  it('retires old controls and ignores late switch errors while the new Work view waits for status', async () => {
    const port = bridge()
    const view = show(port)
    await screen.findByText('Work iPhone')
    const pending = deferred<WorkPhoneStatusSnapshot>()
    port.setProjectPhoneSwitch.mockImplementationOnce(() => pending.promise)
    fireEvent.click(screen.getByRole('switch', { name: 'Allow Side project on paired phones' }))
    fireEvent.click(screen.getByRole('button', { name: en.setUpPhoneAction }))
    await screen.findByRole('dialog')

    const fresh = deferred<WorkPhoneStatusSnapshot>()
    port.status.mockImplementationOnce(() => fresh.promise)
    view.rerender(
      <I18nProvider configClient={null} initialLocale="en">
        <WorkPhoneSettings bridge={port} workView="starting" />
      </I18nProvider>
    )
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.querySelector('[data-work-phone-projects]')).toBeNull()
    expect(port.listPhones).toHaveBeenCalledTimes(1)

    await act(async () => fresh.resolve(bound()))
    await screen.findByText('Work iPhone')
    expect(screen.queryByRole('dialog')).toBeNull()
    const toggle = screen.getByRole('switch', { name: 'Allow Side project on paired phones' })
    expect(toggle.getAttribute('data-state')).toBe('unchecked')
    expect(toggle.hasAttribute('disabled')).toBe(true)

    await act(async () => pending.reject(remote('work_phone_project_not_personal')))
    expect(toggle.hasAttribute('disabled')).toBe(false)
    expect(port.status).toHaveBeenCalledTimes(2)
    expect(port.listPhones).toHaveBeenCalledTimes(2)
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('does not let a stale pairing failure start a new status or directory read after restart', async () => {
    const port = bridge()
    const view = show(port)
    const pending = deferred<WorkPhoneStatusSnapshot>()
    port.confirmPhone.mockImplementationOnce(() => pending.promise)
    fireEvent.click(await screen.findByRole('button', { name: en.setUpPhoneAction }))
    fireEvent.click(await screen.findByRole('button', { name: en.pairModalConfirmAction }))
    expect(port.confirmPhone).toHaveBeenCalledTimes(1)

    const fresh = deferred<WorkPhoneStatusSnapshot>()
    port.status.mockImplementationOnce(() => fresh.promise)
    view.rerender(
      <I18nProvider configClient={null} initialLocale="en">
        <WorkPhoneSettings bridge={port} workView="starting" />
      </I18nProvider>
    )
    await act(async () => pending.reject(remote('work_phone_key_rotated')))
    expect(port.status).toHaveBeenCalledTimes(2)
    expect(port.listPhones).toHaveBeenCalledTimes(1)
    await act(async () => fresh.resolve(OFF))
    expect(pane()).toBeNull()
  })

  it('Sol R3 P1: drops pre-restart refresh/mutation snapshots and keeps in-flight Remove disabled after restart', async () => {
    const port = bridge()
    const view = show(port, 'ready')
    await screen.findByText('Work iPhone')
    expect(port.listPhones).toHaveBeenCalledTimes(1)

    // Start Refresh AND Remove BEFORE Work restarts; both resolve AFTER restart while fresh post-restart status returns flag-OFF.
    const staleRefreshStatus = deferred<WorkPhoneStatusSnapshot>()
    const staleRemoval = deferred<WorkPhoneStatusSnapshot>()
    const postRestartOffStatus = deferred<WorkPhoneStatusSnapshot>()
    port.status
      .mockImplementationOnce(() => staleRefreshStatus.promise)
      .mockImplementationOnce(async () => bound())
      .mockImplementationOnce(() => postRestartOffStatus.promise)
    port.removePhone.mockImplementationOnce(() => staleRemoval.promise)

    fireEvent.click(screen.getByRole('button', { name: en.refreshAction }))
    fireEvent.click(screen.getByRole('button', { name: en.removePhoneAction }))
    const dialog = await screen.findByRole('dialog')
    fireEvent.click(within(dialog).getByRole('button', { name: en.removePhoneConfirmAction }))

    // Restart Work (off -> ready).
    view.rerender(
      <I18nProvider configClient={null} initialLocale="en">
        <WorkPhoneSettings bridge={port} workView="off" />
      </I18nProvider>
    )
    view.rerender(
      <I18nProvider configClient={null} initialLocale="en">
        <WorkPhoneSettings bridge={port} workView="ready" />
      </I18nProvider>
    )

    // Pre-restart Refresh and Removal resolve with old ready snapshots -> MUST NOT call listPhones() or overwrite post-restart status!
    await act(async () => {
      staleRefreshStatus.resolve(bound())
      staleRemoval.resolve(bound())
    })
    expect(port.listPhones).toHaveBeenCalledTimes(1)

    // Fresh post-restart status reports flag OFF -> pane hides cleanly with zero extra listPhones()!
    await act(async () => {
      postRestartOffStatus.resolve({
        enabled: false,
        managed: false,
        bound: false,
        pairedPhones: [],
        projects: [],
        statement: { active: false, grantCount: 0, classGen: 0 }
      })
    })
    await waitFor(() => expect(screen.queryByText(en.paneTitle)).toBeNull())
    expect(port.listPhones).toHaveBeenCalledTimes(1)
  })
})

describe('workPhoneErrorKind', () => {
  it('reads main’s codes through Electron’s wrapping, and falls back to offline when the Mac is offline', () => {
    expect(workPhoneErrorKind(remote('work_phone_disabled'))).toBe('disabled')
    expect(workPhoneErrorKind(remote('work_phone_managed_restricted'))).toBe('managed')
    expect(workPhoneErrorKind(remote('work_phone_pairing_code_stale'))).toBe('stateChanged')
    expect(workPhoneErrorKind(remote('work_phone_project_not_personal'))).toBe('folderChanged')
    expect(workPhoneErrorKind(remote('device_services_401'))).toBe('sessionExpired')
    expect(workPhoneErrorKind(remote('device_services_403'))).toBe('restricted')
    expect(workPhoneErrorKind(remote('device_services_426'))).toBe('updateRequired')
    expect(workPhoneErrorKind(remote('device_services_503'), true)).toBe('connection')
    expect(workPhoneErrorKind(new Error('fetch failed'), false)).toBe('offline')
    expect(workPhoneErrorKind(new Error('boom'), true)).toBe('generic')
  })
})
