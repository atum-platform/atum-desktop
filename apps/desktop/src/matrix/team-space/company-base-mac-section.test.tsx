import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { StrictMode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { I18nProvider } from '@/i18n'

import {
  COMPANY_BASE_MAC_REFUSAL_STATUS,
  type CompanyBaseMacErrorCode,
  type CompanyBaseMacGetResult,
  type CompanyBaseMacStatus,
  type CompanyBaseMacStatusView,
  type MatrixCompanyBaseMacBridge
} from '../../../shared/matrix-company-base-mac'
import { settingsIndexCopy } from '../settings-index-copy'
import { $matrixSettingsRequest } from '../settings-requests'

import { companyBaseMacCopy } from './company-base-mac-copy'
import { COMPANY_BASE_MAC_LOADING_DELAY_MS, CompanyBaseMacSection } from './company-base-mac-section'

const COMPANY = '5b1e2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d'
const OTHER_COMPANY = '6c2f3d4e-5f60-4b7c-9d8e-0f1a2b3c4d5e'
const THIS_MAC = '06760000-0000-4000-8000-00000000d001'
const OTHER_MAC = '06760000-0000-4000-8000-00000000d002'
const ACCOUNT = '@owner:atum.example:DEVICEA'
const IDENTITY = { userId: '@owner:atum.example', deviceId: 'DEVICEA' }
const OTHER_MAC_NAME = 'Minh’s MacBook Pro'
const en = companyBaseMacCopy('en')
const vi_ = companyBaseMacCopy('vi')

type Bridge = MatrixCompanyBaseMacBridge

const status = (over: Partial<CompanyBaseMacStatus> = {}): CompanyBaseMacStatus => ({
  companyId: COMPANY, state: 'unset', epoch: 0, ready: false, expired: false, heartbeatFresh: false,
  deviceServiceId: null, enrollmentEpoch: null, enrollmentId: null, environmentId: null, environmentKeySha256: null,
  endpoint: null, custodianPrincipal: null, expiresAt: null, lastHeartbeatAt: null, clearReason: null, updatedBy: null,
  updatedAt: null, ...over
})

const makeView = (over: Partial<CompanyBaseMacStatusView> = {}, fields: Partial<CompanyBaseMacStatus> = {}): CompanyBaseMacStatusView => ({
  actorRole: 'owner', canManage: true, isThisMac: false, localDeviceServiceId: THIS_MAC, localMacReady: true,
  activeDeviceDisplayName: null, status: status(fields), ...over
})

const ACTIVE = { state: 'active', epoch: 7, ready: true, heartbeatFresh: true, expiresAt: '2027-01-06T05:00:00Z',
  lastHeartbeatAt: '2026-12-23T05:00:00Z' } as const

const thisMac = (fields: Partial<CompanyBaseMacStatus> = {}, over: Partial<CompanyBaseMacStatusView> = {}) =>
  makeView({ isThisMac: true, ...over }, { ...ACTIVE, deviceServiceId: THIS_MAC, ...fields })

const otherMac = (fields: Partial<CompanyBaseMacStatus> = {}, over: Partial<CompanyBaseMacStatusView> = {}) =>
  makeView({ activeDeviceDisplayName: OTHER_MAC_NAME, ...over }, { ...ACTIVE, deviceServiceId: OTHER_MAC, ...fields })

const ok = (view: CompanyBaseMacStatusView) => ({ ok: true as const, view })
const refused = (error: CompanyBaseMacErrorCode) => ({ ok: false as const, error })

function fakeBridge(first: CompanyBaseMacGetResult) {
  return {
    get: vi.fn<Bridge['get']>(async () => first),
    set: vi.fn<Bridge['set']>(async () => ({ ...ok(thisMac({ epoch: 8 })), replaced: null })),
    clear: vi.fn<Bridge['clear']>(async () => ({ ...ok(makeView({}, { state: 'cleared', epoch: 8 })), alreadyCleared: false }))
  }
}

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(next => { resolve = next })

  return { promise, resolve }
}

const tree = (bridge: Bridge, { account = ACCOUNT, company = COMPANY, locale = 'en', name = 'Skinexa' } = {}) => (
  <I18nProvider configClient={null} initialLocale={locale}>
    <CompanyBaseMacSection accountKey={account} bridge={bridge} companyId={company} companyName={name} />
  </I18nProvider>
)

const section = () => document.querySelector<HTMLElement>('[data-company-base-mac]')
const statusTone = () => document.querySelector('[data-company-base-mac-status]')?.getAttribute('data-company-base-mac-status')
const button = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name })
const settle = () => act(async () => { await Promise.resolve() })

class TestResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}

beforeEach(() => { vi.stubGlobal('ResizeObserver', TestResizeObserver) })

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

async function confirmUse() {
  const dialog = within(await screen.findByRole('dialog'))

  expect(dialog.getByText(en.planConsent)).toBeTruthy()
  fireEvent.click(dialog.getByRole('button', { name: en.actionEnable }))
}

describe('Company Base Mac — reading the state', () => {
  it('offers this Mac when nothing is set, reading for this account and company', async () => {
    const bridge = fakeBridge(ok(makeView()))
    render(tree(bridge))

    expect(await screen.findByText(en.statusUnset)).toBeTruthy()
    expect(bridge.get).toHaveBeenCalledWith(COMPANY, IDENTITY)
    expect(screen.getByRole('region', { name: en.sectionTitleGeneric })).toBe(section())
    expect(screen.getByText(en.sectionTitle('Skinexa'))).toBeTruthy()
    expect(screen.getByText(en.sectionDescription('Skinexa'))).toBeTruthy()
    expect(statusTone()).toBe('off')
    expect(button(en.actionEnable).disabled).toBe(false)
    expect(screen.queryByRole('button', { name: en.actionTurnOff })).toBeNull()
  })

  it('says it was turned off once cleared', async () => {
    render(tree(fakeBridge(ok(makeView({}, { state: 'cleared', epoch: 4, clearReason: 'manual_clear' })))))

    expect(await screen.findByText(en.statusCleared)).toBeTruthy()
    expect(button(en.actionEnable)).toBeTruthy()
  })

  it('shows this Mac as ready only while it really is', async () => {
    render(tree(fakeBridge(ok(thisMac()))))

    expect(await screen.findByText(en.statusActiveThisMacReady)).toBeTruthy()
    expect(statusTone()).toBe('ready')
    expect(screen.getByText(en.thisMacBadge)).toBeTruthy()
    expect(screen.getByText(en.expiresOn('Jan 6, 2027'))).toBeTruthy()
    expect(button(en.actionTurnOff)).toBeTruthy()
    expect(screen.queryByRole('button', { name: en.actionEnable })).toBeNull()
  })

  it.each([
    ['a stale last contact', { heartbeatFresh: false }],
    ['a server that is not ready', { ready: false }]
  ])('explains the fallback when this Mac is set but has %s', async (_reason, fields) => {
    render(tree(fakeBridge(ok(thisMac(fields)))))

    expect(await screen.findByText(en.statusActiveThisMacOffline)).toBeTruthy()
    expect(statusTone()).toBe('attention')
    expect(document.querySelector('[data-company-base-mac-detail]')?.textContent).toContain('Last active')
    expect(button(en.actionTurnOff)).toBeTruthy()
    // It is already chosen: there is nothing to turn on until it reconnects.
    expect(screen.queryByRole('button', { name: en.actionEnable })).toBeNull()
  })

  it('lets an expired connection on this Mac be turned on again without a replace warning', async () => {
    const bridge = fakeBridge(ok(thisMac({ expired: true, ready: false })))
    render(tree(bridge))

    expect(await screen.findByText(en.statusActiveThisMacExpired)).toBeTruthy()
    fireEvent.click(button(en.actionEnable))
    expect(bridge.set).not.toHaveBeenCalled()
    await confirmUse()
    await waitFor(() => expect(bridge.set).toHaveBeenCalledWith(COMPANY, { expectedEpoch: 7 }, IDENTITY))
  })

  it.each([
    ['ready', {}, OTHER_MAC_NAME, en.statusActiveOtherMacReady(OTHER_MAC_NAME)],
    ['offline', { heartbeatFresh: false }, OTHER_MAC_NAME, en.statusActiveOtherMacOffline(OTHER_MAC_NAME)],
    ['expired', { expired: true }, OTHER_MAC_NAME, en.statusActiveOtherMacExpired(OTHER_MAC_NAME)],
    ['ready and unnamed', {}, null, en.statusActiveOtherMacReady(en.otherMacFallbackLabel)]
  ])('names another Mac that is %s', async (_state, fields, name, text) => {
    render(tree(fakeBridge(ok(otherMac(fields, { activeDeviceDisplayName: name })))))

    expect(await screen.findByText(text)).toBeTruthy()
    expect(screen.queryByText(en.thisMacBadge)).toBeNull()
    expect(button(en.actionSwitchToThisMac)).toBeTruthy()
    expect(button(en.actionTurnOff)).toBeTruthy()
  })

  it('is read-only for a member', async () => {
    render(tree(fakeBridge(ok(otherMac({}, { actorRole: 'member', canManage: false, localMacReady: false })))))

    expect(await screen.findByText(en.readOnlyNotice)).toBeTruthy()
    expect(screen.getByText(en.statusActiveOtherMacReady(OTHER_MAC_NAME))).toBeTruthy()
    expect(screen.getAllByRole('button').map(item => item.textContent)).toEqual([en.actionRefresh])
    expect(screen.queryByText(en.sectionTitle('Skinexa'))).toBeNull()
    expect(document.querySelector('[data-company-base-mac-not-ready]')).toBeNull()
  })

  it('explains why this Mac cannot be used yet, and still allows turning another Mac off', async () => {
    const bridge = fakeBridge(ok(otherMac({}, { localMacReady: false })))
    render(tree(bridge))

    const note = await screen.findByText(en.errorMessage('local_device_not_ready'))
    const settings = settingsIndexCopy('en').sections
    fireEvent.click(button(settings.devices))
    expect($matrixSettingsRequest.get()?.pane).toBe('devices')
    fireEvent.click(button(settings.connections))
    expect($matrixSettingsRequest.get()?.pane).toBe('aiPlans')
    $matrixSettingsRequest.set(null)
    const use = button(en.actionSwitchToThisMac)
    expect(use.disabled).toBe(true)
    expect(use.getAttribute('aria-describedby')?.split(' ')).toContain(note.id)
    expect(button(en.actionTurnOff).disabled).toBe(false)
    fireEvent.click(use)
    expect(bridge.set).not.toHaveBeenCalled()
  })

  it.each([
    refused('capability_off'), refused('rollout_held'), refused('contract_unsupported'),
    { ...refused('grant_not_found'), status: 404 }
  ])('draws nothing for a company with $error', async refusal => {
    const bridge = fakeBridge(refusal)
    const { container } = render(tree(bridge))
    expect(container.innerHTML).toBe('')
    await waitFor(() => expect(bridge.get).toHaveBeenCalled())
    await settle()

    expect(container.innerHTML).toBe('')
  })

  it('hides the setting when rollout is held during a conflict refresh', async () => {
    const bridge = fakeBridge(ok(makeView()))
    bridge.set.mockResolvedValueOnce(refused('epoch_conflict'))
    render(tree(bridge))
    const use = await screen.findByRole('button', { name: en.actionEnable })
    bridge.get.mockResolvedValueOnce(refused('rollout_held'))
    fireEvent.click(use)
    await confirmUse()
    await waitFor(() => expect(section()).toBeNull())
    expect(bridge.set).toHaveBeenCalledTimes(1)
    expect(bridge.get).toHaveBeenCalledTimes(2)
  })

  it('draws nothing and asks nothing without a signed-in identity', () => {
    const bridge = fakeBridge(ok(makeView()))
    const { container } = render(tree(bridge, { account: 'signed-out' }))

    expect(container.innerHTML).toBe('')
    expect(bridge.get).not.toHaveBeenCalled()
  })

  it('shows a wait only once the first read is slow', async () => {
    vi.useFakeTimers()
    const answer = deferred<CompanyBaseMacGetResult>()
    const bridge = fakeBridge(ok(makeView()))
    bridge.get.mockReturnValueOnce(answer.promise)
    const { container } = render(tree(bridge))
    expect(container.innerHTML).toBe('')

    act(() => { vi.advanceTimersByTime(COMPANY_BASE_MAC_LOADING_DELAY_MS) })
    expect(screen.getByRole('status').textContent).toBe(en.statusLoading)
    expect(section()?.getAttribute('aria-busy')).toBe('true')

    await act(async () => { answer.resolve(ok(makeView())) })
    expect(screen.getByRole('status').textContent).toBe(en.statusUnset)
  })

  it('offers a retry when the first read fails, and recovers', async () => {
    const bridge = fakeBridge(ok(makeView()))
    bridge.get.mockRejectedValueOnce(new Error('ipc'))
    render(tree(bridge))

    expect((await screen.findByRole('alert')).textContent).toBe(en.errorMessage('unavailable'))
    fireEvent.click(button(en.actionRetry))
    expect(await screen.findByText(en.statusUnset)).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('keeps the last answer when a refresh is lost, but drops it when access is refused', async () => {
    const bridge = fakeBridge(ok(thisMac()))
    render(tree(bridge))
    await screen.findByText(en.statusActiveThisMacReady)

    bridge.get.mockResolvedValueOnce(refused('unavailable'))
    fireEvent.click(button(en.actionRefresh))
    expect(await screen.findByText(en.errorMessage('unavailable'))).toBeTruthy()
    expect(screen.getByText(en.statusActiveThisMacReady)).toBeTruthy()

    bridge.get.mockResolvedValueOnce(refused('unauthenticated'))
    fireEvent.click(button(en.actionRefresh))
    expect(await screen.findByText(en.errorMessage('unauthenticated'))).toBeTruthy()
    expect(screen.queryByText(en.statusActiveThisMacReady)).toBeNull()
    expect(screen.queryByRole('button', { name: en.actionTurnOff })).toBeNull()
  })

  it('refuses an answer about another company', async () => {
    render(tree(fakeBridge(ok(thisMac({ companyId: OTHER_COMPANY })))))

    expect(await screen.findByText(en.errorMessage('unavailable'))).toBeTruthy()
    expect(screen.queryByText(en.statusActiveThisMacReady)).toBeNull()
  })
})

describe('Company Base Mac — changing it', () => {
  it('turns this Mac on once, with the epoch that was read', async () => {
    const bridge = fakeBridge(ok(makeView({}, { epoch: 3 })))
    const answer = deferred<Awaited<ReturnType<Bridge['set']>>>()
    bridge.set.mockReturnValueOnce(answer.promise)
    render(<StrictMode>{tree(bridge)}</StrictMode>)

    const use = await screen.findByRole('button', { name: en.actionEnable })
    fireEvent.click(use)
    fireEvent.click(use)
    expect(bridge.set).not.toHaveBeenCalled()
    await confirmUse()

    expect(bridge.set).toHaveBeenCalledTimes(1)
    expect(bridge.set).toHaveBeenCalledWith(COMPANY, { expectedEpoch: 3 }, IDENTITY)
    expect((await screen.findByRole('status')).textContent).toBe(en.statusSwitching)
    expect(screen.getAllByRole<HTMLButtonElement>('button').every(item => item.disabled)).toBe(true)
    await waitFor(() => expect(document.activeElement).toBe(section()))

    await act(async () => { answer.resolve({ ...ok(thisMac({ epoch: 4 })), replaced: null }) })
    expect(screen.getByText(en.statusActiveThisMacReady)).toBeTruthy()
    expect(button(en.actionTurnOff).disabled).toBe(false)
  })

  it('asks before switching from another Mac; Cancel sends nothing', async () => {
    const bridge = fakeBridge(ok(otherMac()))
    render(tree(bridge))

    fireEvent.click(await screen.findByRole('button', { name: en.actionSwitchToThisMac }))
    const dialog = await screen.findByRole('dialog', { name: en.confirmReplaceTitle })
    expect(within(dialog).getByText(en.confirmReplaceBody(OTHER_MAC_NAME, 'Skinexa'))).toBeTruthy()
    fireEvent.click(within(dialog).getByRole('button', { name: en.actionCancel }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(bridge.set).not.toHaveBeenCalled()

    fireEvent.click(button(en.actionSwitchToThisMac))
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: en.confirmReplaceConfirm }))
    await waitFor(() => expect(bridge.set).toHaveBeenCalledWith(COMPANY, { expectedEpoch: 7 }, IDENTITY))
    expect(await screen.findByText(en.statusActiveThisMacReady)).toBeTruthy()
    expect(screen.queryByRole('dialog')).toBeNull()
    await waitFor(() => expect(document.activeElement).toBe(section()))
  })

  it('turns an offline Mac off, after asking', async () => {
    const bridge = fakeBridge(ok(otherMac({ heartbeatFresh: false, ready: false }, { localMacReady: false })))
    render(tree(bridge))

    fireEvent.click(await screen.findByRole('button', { name: en.actionTurnOff }))
    const dialog = await screen.findByRole('dialog', { name: en.confirmClearTitle })
    expect(within(dialog).getByText(en.confirmClearBody)).toBeTruthy()
    expect(bridge.clear).not.toHaveBeenCalled()
    fireEvent.click(within(dialog).getByRole('button', { name: en.confirmClearConfirm }))

    await waitFor(() => expect(bridge.clear).toHaveBeenCalledWith(COMPANY, { expectedEpoch: 7 }, IDENTITY))
    expect(await screen.findByText(en.statusCleared)).toBeTruthy()
  })

  it('on a conflict shows what changed and never resends; the next try asks again with the new epoch', async () => {
    const bridge = fakeBridge(ok(makeView({}, { epoch: 3 })))
    bridge.set.mockResolvedValueOnce({ ...refused('epoch_conflict'), currentEpoch: 9 })
    render(tree(bridge))
    const use = await screen.findByRole('button', { name: en.actionEnable })

    bridge.get.mockResolvedValue(ok(otherMac({ epoch: 9 })))
    fireEvent.click(use)
    await confirmUse()

    expect(await screen.findByText(en.statusActiveOtherMacReady(OTHER_MAC_NAME))).toBeTruthy()
    expect(screen.getByRole('alert').textContent).toBe(en.errorMessage('epoch_conflict'))
    expect(bridge.get).toHaveBeenCalledTimes(2)
    expect(bridge.set).toHaveBeenCalledTimes(1)

    fireEvent.click(button(en.actionSwitchToThisMac))
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: en.confirmReplaceConfirm }))
    await waitFor(() => expect(bridge.set).toHaveBeenLastCalledWith(COMPANY, { expectedEpoch: 9 }, IDENTITY))
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
  })

  it('reads again after a lost answer, because the change may have landed', async () => {
    const bridge = fakeBridge(ok(makeView()))
    bridge.set.mockRejectedValueOnce(new Error('ipc'))
    render(tree(bridge))
    const use = await screen.findByRole('button', { name: en.actionEnable })

    bridge.get.mockResolvedValue(ok(thisMac()))
    fireEvent.click(use)
    await confirmUse()

    expect(await screen.findByText(en.statusActiveThisMacReady)).toBeTruthy()
    expect(screen.getByRole('alert').textContent).toBe(en.errorMessage('unavailable'))
  })

  it('takes the controls away when the refusal is about standing', async () => {
    const bridge = fakeBridge(ok(thisMac()))
    bridge.clear.mockResolvedValueOnce(refused('authority_denied'))
    render(tree(bridge))
    fireEvent.click(await screen.findByRole('button', { name: en.actionTurnOff }))

    bridge.get.mockResolvedValue(ok(thisMac({}, { actorRole: 'member', canManage: false })))
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: en.confirmClearConfirm }))

    expect(await screen.findByText(en.readOnlyNotice)).toBeTruthy()
    expect(screen.getByRole('alert').textContent).toBe(en.errorMessage('authority_denied'))
    expect(screen.queryByRole('button', { name: en.actionTurnOff })).toBeNull()
  })

  it.each([...Object.keys(COMPANY_BASE_MAC_REFUSAL_STATUS), 'local_device_not_ready'] as CompanyBaseMacErrorCode[])(
    'answers %s in locked words', async code => {
      const bridge = fakeBridge(ok(makeView()))
      bridge.set.mockResolvedValueOnce(refused(code))
      render(tree(bridge))
      fireEvent.click(await screen.findByRole('button', { name: en.actionEnable }))
      await confirmUse()

      if (code === 'capability_off' || code === 'rollout_held' || code === 'contract_unsupported') {
        await waitFor(() => expect(section()).toBeNull())
        expect(bridge.set).toHaveBeenCalledTimes(1)

        return
      }

      expect((await screen.findByRole('alert')).textContent).toBe(en.errorMessage(code))
      // Nothing is left spinning, and there is always a way on.
      await waitFor(() => expect(section()?.getAttribute('aria-busy')).toBe('false'))
      expect(screen.getAllByRole<HTMLButtonElement>('button').some(item => !item.disabled)).toBe(true)
    })
})

describe('Company Base Mac — switching company or account', () => {
  it('drops a late read from the company just left', async () => {
    const slow = deferred<CompanyBaseMacGetResult>()
    const bridge = fakeBridge(ok(makeView({}, { companyId: OTHER_COMPANY })))
    bridge.get.mockReturnValueOnce(slow.promise)
    const { rerender } = render(tree(bridge))

    rerender(tree(bridge, { company: OTHER_COMPANY, name: 'Atum Studio' }))
    expect(await screen.findByText(en.sectionTitle('Atum Studio'))).toBeTruthy()
    expect(bridge.get).toHaveBeenLastCalledWith(OTHER_COMPANY, IDENTITY)

    await act(async () => { slow.resolve(ok(thisMac())) })
    expect(screen.getByText(en.statusUnset)).toBeTruthy()
    expect(screen.queryByText(en.statusActiveThisMacReady)).toBeNull()
  })

  it('drops an open question, and a late change, from the company just left', async () => {
    const slow = deferred<Awaited<ReturnType<Bridge['clear']>>>()
    const bridge = fakeBridge(ok(thisMac()))
    bridge.get.mockImplementation(async companyId => ok(companyId === COMPANY ? thisMac() : makeView({}, { companyId })))
    bridge.clear.mockReturnValueOnce(slow.promise)
    const { rerender } = render(tree(bridge))

    fireEvent.click(await screen.findByRole('button', { name: en.actionTurnOff }))
    await screen.findByRole('dialog')
    rerender(tree(bridge, { company: OTHER_COMPANY, name: 'Atum Studio' }))
    await screen.findByText(en.statusUnset)
    expect(screen.queryByRole('dialog')).toBeNull()

    rerender(tree(bridge))
    fireEvent.click(await screen.findByRole('button', { name: en.actionTurnOff }))
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: en.confirmClearConfirm }))
    rerender(tree(bridge, { company: OTHER_COMPANY, name: 'Atum Studio' }))
    await screen.findByText(en.statusUnset)
    await act(async () => { slow.resolve(refused('epoch_conflict')) })

    expect(screen.queryByRole('alert')).toBeNull()
    expect(bridge.get.mock.calls.filter(([companyId]) => companyId === COMPANY)).toHaveLength(2)
  })

  it('reads again as the new account', async () => {
    const slow = deferred<CompanyBaseMacGetResult>()
    const bridge = fakeBridge(ok(makeView()))
    bridge.get.mockReturnValueOnce(slow.promise)
    const { rerender } = render(tree(bridge))

    rerender(tree(bridge, { account: '@other:atum.example:DEVICEB' }))
    await screen.findByText(en.statusUnset)
    expect(bridge.get).toHaveBeenLastCalledWith(COMPANY, { userId: '@other:atum.example', deviceId: 'DEVICEB' })

    await act(async () => { slow.resolve(ok(thisMac())) })
    expect(screen.queryByText(en.statusActiveThisMacReady)).toBeNull()
  })
})

describe('Company Base Mac — Vietnamese', () => {
  it('draws every part from the locked table', async () => {
    const bridge = fakeBridge(ok(otherMac({ heartbeatFresh: false })))
    render(tree(bridge, { locale: 'vi' }))

    expect(await screen.findByText(vi_.statusActiveOtherMacOffline(OTHER_MAC_NAME))).toBeTruthy()
    expect(screen.getByRole('region', { name: 'Máy chính của công ty' })).toBeTruthy()
    expect(screen.getByText('Dùng máy tính này làm máy chính cho Skinexa')).toBeTruthy()
    expect(screen.getByText(vi_.sectionDescription('Skinexa'))).toBeTruthy()
    expect(screen.getAllByRole('button').map(item => item.textContent))
      .toEqual(['Chuyển sang máy Mac này', 'Tắt', 'Làm mới trạng thái'])

    fireEvent.click(button(vi_.actionSwitchToThisMac))
    const dialog = await screen.findByRole('dialog', { name: 'Chuyển máy chính sang máy Mac này?' })
    expect(within(dialog).getByText(vi_.planConsent)).toBeTruthy()
    expect(within(dialog).getByText(vi_.confirmReplaceBody(OTHER_MAC_NAME, 'Skinexa'))).toBeTruthy()
    expect(within(dialog).getByRole('button', { name: 'Hủy' })).toBeTruthy()

    bridge.set.mockResolvedValueOnce(refused('device_not_owned'))
    fireEvent.click(within(dialog).getByRole('button', { name: vi_.confirmReplaceConfirm }))
    expect((await screen.findByRole('alert')).textContent).toBe(vi_.errorMessage('device_not_owned'))
  })
})
