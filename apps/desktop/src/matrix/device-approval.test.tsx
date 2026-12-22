import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { I18nProvider } from '@/i18n'

import type { MatrixSnapshot } from '../../shared/matrix'
import { matrixApprovalCopy } from '../../shared/matrix-approval-copy'
import type { MatrixApprovalNumbers, MatrixApprovalView } from '../../shared/matrix-security'

import { MATRIX_APPROVAL_SLOW_MS, MatrixApprovalSheet } from './device-approval'
import { RecoveryKeyPanel, VerificationPrompt } from './security-panel'

const SAS: MatrixApprovalNumbers = [1036, 4349, 6060]

const base: MatrixSnapshot = {
  state: 'ready',
  identity: { userId: '@fixture-owner:atumplatform.com', deviceId: 'ATUM_newmac' },
  rooms: [],
  roomId: null,
  messages: [],
  error: null
}

function bridge() {
  const securitySheet = {
    open: vi.fn(async () => ({ status: 'opened' as const, operationId: 'op-1' })),
    cancel: vi.fn(async () => {})
  }

  const value = { securitySheet, command: vi.fn(async () => null) }
  Object.defineProperty(window, 'atumMatrix', { configurable: true, value })

  return value
}

function withApproval(approval: MatrixApprovalView): MatrixSnapshot {
  return { ...base, security: { recovery: 'idle', storage: 'present', approval } }
}

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  Reflect.deleteProperty(window, 'atumMatrix')
})

describe('the approving device in normal UI (C4B-1 §3.1): safe status + isolated security sheet trigger only', () => {
  const compare: MatrixApprovalView = {
    role: 'approve',
    state: 'compare',
    since: 1,
    deviceName: 'Atum · Mac mini mẫu',
    // Even if choices were ever supplied in a test fixture, normal UI NEVER renders SAS choices.
    choices: [[SAS[0], 2011, 3322], SAS, [SAS[0], 7488, 8190]]
  }

  function sheet(approval: MatrixApprovalView, locale: 'vi' | 'en' = 'vi') {
    return render(
      <I18nProvider configClient={null} initialLocale={locale}>
        <MatrixApprovalSheet snapshot={withApproval(approval)} />
      </I18nProvider>
    )
  }

  it('never renders SAS choices in normal UI and opens the isolated security sheet on user action', async () => {
    const native = bridge()
    sheet(compare)

    const dialog = await screen.findByRole('dialog', { name: 'Bạn vừa đăng nhập trên một máy mới?' })
    expect(within(dialog).getByText('Atum · Mac mini mẫu')).toBeTruthy()
    expect(within(dialog).getByText('Atum không bao giờ gọi điện hay nhắn tin bảo bạn chọn mã số.')).toBeTruthy()
    expect(dialog.textContent).not.toContain('1036')
    expect(dialog.textContent).not.toContain('4349')
    expect(within(dialog).queryByRole('button', { name: /^1036, / })).toBeNull()

    fireEvent.click(within(dialog).getByRole('button', { name: 'Đúng, là tôi' }))
    await waitFor(() => expect(native.securitySheet.open).toHaveBeenCalledWith({ kind: 'approval' }))

    fireEvent.click(within(dialog).getByRole('button', { name: 'Đóng' }))
    await waitFor(() => expect(native.securitySheet.cancel).toHaveBeenCalledOnce())
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('shows safe asked status and delegates confirmation to the isolated security sheet', async () => {
    const native = bridge()
    sheet({ role: 'approve', state: 'asked', since: 1, deviceName: 'Atum · Mac mini mẫu' })

    const dialog = await screen.findByRole('dialog', { name: 'Bạn vừa đăng nhập trên một máy mới?' })
    expect(within(dialog).getByText('Máy đó đang xin quyền đọc tin nhắn và dùng trợ lý của bạn.')).toBeTruthy()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Đúng, là tôi' }))
    await waitFor(() => expect(native.securitySheet.open).toHaveBeenCalledWith({ kind: 'approval' }))
  })

  it('offers isolated sheet sign-out or close on declined/mismatch and never shows a device ID', async () => {
    const native = bridge()
    const { container } = sheet({ role: 'approve', state: 'declined', since: 1 })

    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('Một máy mới')).toBeTruthy()
    expect(within(dialog).getByText(/hãy đổi mật khẩu Google rồi đăng xuất máy đó/)).toBeTruthy()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Đăng xuất máy đó' }))
    await waitFor(() => expect(native.securitySheet.open).toHaveBeenCalledWith({ kind: 'approval' }))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Đóng' }))
    await waitFor(() => expect(native.securitySheet.cancel).toHaveBeenCalledOnce())
    expect(container.ownerDocument.body.textContent).not.toContain('ATUM_')
  })

  it('when it did not finish, says what happened by its reason, with one button', async () => {
    const native = bridge()

    const { unmount } = sheet({
      role: 'approve',
      state: 'failed',
      failure: 'there',
      since: 1,
      deviceName: 'iPhone mẫu'
    })

    let dialog = await screen.findByRole('dialog')
    expect(
      within(dialog).getByText('Đã cho phép iPhone mẫu, nhưng tin nhắn cũ có thể chưa mở được ở đó.')
    ).toBeTruthy()
    expect(
      within(dialog)
        .getAllByRole('button')
        .map(button => button.textContent)
    ).toEqual(['Đóng'])
    fireEvent.click(within(dialog).getByRole('button', { name: 'Đóng' }))
    await waitFor(() => expect(native.securitySheet.cancel).toHaveBeenCalledOnce())
    unmount()

    const second = sheet({ role: 'approve', state: 'failed', failure: 'here', since: 1, deviceName: 'iPhone mẫu' })
    dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('Chưa cho phép được iPhone mẫu. Hãy thử lại sau ít phút.')).toBeTruthy()
    second.unmount()

    sheet({ role: 'approve', state: 'failed', since: 1 })
    expect(await screen.findByText('Chưa cho phép được máy đó. Hãy thử lại sau ít phút.')).toBeTruthy()
  })

  it('says every locale’s two failure lines apart, naming the device', () => {
    for (const locale of ['en', 'vi', 'ja', 'zh', 'zh-hant'] as const) {
      const copy = matrixApprovalCopy(locale)
      expect(copy.approveFailed('iPhone 15')).toContain('iPhone 15')
      expect(copy.approveUnfinished('iPhone 15')).toContain('iPhone 15')
      expect(copy.approveUnfinished('iPhone 15')).not.toEqual(copy.approveFailed('iPhone 15'))
      expect(copy.approveFailed(undefined).length).toBeGreaterThan(0)
      expect(copy.approveUnfinished(undefined).length).toBeGreaterThan(0)
      expect(copy.actionFailed.length).toBeGreaterThan(0)
    }
  })

  it('reports sheet-open failure calmly', async () => {
    const native = bridge()
    native.securitySheet.open.mockResolvedValueOnce({ status: 'unavailable' as never, operationId: '' })
    sheet({ role: 'approve', state: 'asked', since: 1, deviceName: 'iPhone mẫu' })

    const dialog = await screen.findByRole('dialog')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Đúng, là tôi' }))
    expect(await within(dialog).findByText('Chưa làm được. Hãy thử lại.')).toBeTruthy()
  })

  it('stays closed on the new Mac itself and when nothing is asked', () => {
    bridge()
    sheet({ role: 'request', state: 'waiting', since: 1 })
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})

describe('the new Mac in normal UI (C4B-1 §3.1): safe status + isolated security sheet triggers', () => {
  function panel(approval: MatrixApprovalView, locale: 'vi' | 'en' = 'vi') {
    return render(
      <I18nProvider configClient={null} initialLocale={locale}>
        <RecoveryKeyPanel intent="restore" launch snapshot={withApproval(approval)} />
      </I18nProvider>
    )
  }

  it('names the device to open, and says what it needs once the wait is slow', () => {
    vi.useFakeTimers()
    bridge()
    panel({ role: 'request', state: 'waiting', since: Date.now(), deviceName: 'Atum · MacBook Pro mẫu' })

    expect(screen.getByText('Mở Atum trên Atum · MacBook Pro mẫu. Một yêu cầu sẽ hiện ở đó.')).toBeTruthy()
    expect(screen.queryByText(/Chưa thấy máy kia trả lời/)).toBeNull()

    act(() => {
      vi.advanceTimersByTime(MATRIX_APPROVAL_SLOW_MS)
    })
    expect(screen.getByText('Chưa thấy máy kia trả lời. Máy đó cần đang bật, có mạng và mở Atum.')).toBeTruthy()
  })

  it('never renders SAS numbers in normal UI and opens the isolated security sheet instead', async () => {
    const native = bridge()
    const { container } = panel({ role: 'request', state: 'compare', since: 1, numbers: SAS, confirm: true }, 'en')

    expect(container.textContent).not.toContain('1036')
    expect(container.textContent).not.toContain('4349')
    expect(container.querySelector('[data-matrix-approval-code]')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'I picked this code' }))
    await waitFor(() => expect(native.securitySheet.open).toHaveBeenCalledWith({ kind: 'approval' }))
  })

  it('says a key kept here stopped working and opens the isolated restore sheet', async () => {
    const native = bridge()
    render(
      <I18nProvider configClient={null} initialLocale="en">
        <RecoveryKeyPanel
          intent="restore"
          launch
          snapshot={{ ...base, security: { recovery: 'idle', storage: 'present', kept: true, keyStale: true } }}
        />
      </I18nProvider>
    )

    expect(
      screen.getByText(
        'Your account’s security was changed from another device or sign-in. If that wasn’t you, change your Google password.'
      )
    ).toBeTruthy()
    expect(screen.queryByLabelText('Recovery key')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Unlock' }))
    await waitFor(() => expect(native.securitySheet.open).toHaveBeenCalledWith({ kind: 'recoveryRestore' }))
  })

  it('offers isolated sheet retry after timeout/mismatch and restore sheet via Use recovery key', async () => {
    const native = bridge()
    const late = panel({ role: 'request', state: 'timeout', since: 1 })

    expect(screen.getByText('Mất quá lâu — hãy thử lại.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }))
    await waitFor(() => expect(native.securitySheet.open).toHaveBeenCalledWith({ kind: 'approval' }))
    late.unmount()

    panel({ role: 'request', state: 'mismatch', since: 1 })
    fireEvent.click(screen.getByRole('button', { name: 'Dùng khóa khôi phục' }))
    await waitFor(() => expect(native.securitySheet.open).toHaveBeenCalledWith({ kind: 'recoveryRestore' }))
  })

  it('leaves the comparison to the approval, never to the generic verification prompt', () => {
    bridge()
    const snapshot = withApproval({ role: 'request', state: 'compare', since: 1, numbers: SAS })
    snapshot.security!.verification = {
      id: 'v',
      userId: base.identity!.userId,
      deviceId: 'ATUM_macbook',
      incoming: false,
      state: 'compare',
      decimals: SAS
    }

    const { container } = render(
      <I18nProvider configClient={null} initialLocale="en">
        <VerificationPrompt snapshot={snapshot} />
      </I18nProvider>
    )

    expect(container.textContent).toBe('')
  })
})
