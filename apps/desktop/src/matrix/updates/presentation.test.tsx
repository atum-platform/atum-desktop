import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

import type { AtumUpdateState, AtumUpdateStatus } from '../../../shared/atum-update-flow'

import { SoftwareUpdate } from './presentation'

class TestResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}

beforeAll(() => vi.stubGlobal('ResizeObserver', TestResizeObserver))
afterEach(() => {cleanup(); vi.restoreAllMocks()})

const baseStatus: AtumUpdateStatus = {
  armed: true, channel: 'latest', checkedAt: null, error: null, notes: [], packaged: true,
  progress: null, requiredBelow: null, state: 'idle', version: null
}

function status(state: AtumUpdateState, patch: Partial<AtumUpdateStatus> = {}): AtumUpdateStatus {
  return { ...baseStatus, state, ...patch }
}

function actions() {
  return {
    checkNow: vi.fn(async () => true), openDownload: vi.fn(async () => true), openUpdates: vi.fn(),
    restart: vi.fn(async () => true), setChannel: vi.fn(async () => true)
  }
}

function settings(props: Partial<React.ComponentProps<typeof SoftwareUpdate>> = {}) {
  const calls = actions()

  return {
    calls,
    ...render(
      <SoftwareUpdate
        busy={false}
        checkNow={calls.checkNow}
        currentVersion="1.0.0"
        locale="en"
        openDownload={calls.openDownload}
        restart={calls.restart}
        setChannel={calls.setChannel}
        status={baseStatus}
        {...props}
      />
    )
  }
}

describe('SoftwareUpdate', () => {
  it.each([
    ['unavailable', 'Updates are unavailable for this build.'],
    ['checking', 'Checking for updates…'],
    ['downloading', 'Downloading update… 42%'],
    ['preparing', 'Preparing update…'],
    ['downloaded', 'Update ready'],
    ['error', 'Could not reach the update server.']
  ] as const satisfies readonly [AtumUpdateState, string][])('renders the %s state', (state, label) => {
    const error = state === 'error'
      ? { code: 'transport' as const, message: 'Could not reach the update server.', stage: 'check' as const }
      : null
    const { container } = settings({ status: status(state, { error, progress: state === 'downloading' ? 42 : null }) })

    expect(container.querySelector('[data-update-status]')?.textContent).toContain(label)
  })

  it('shows download progress in Settings', () => {
    const { container } = settings({ status: status('downloading', { progress: 42 }) })

    expect(container.querySelector('[data-update-progress] progress')).toBeTruthy()
  })

  it('shows honest mapped errors and a retry action without legacy cleanup copy', async () => {
    const { calls } = settings({
      status: status('error', {
        error: { code: 'hash_mismatch', message: 'The downloaded update could not be verified.', stage: 'download' }
      })
    })
    expect(screen.getByRole('status').textContent).toContain('The downloaded update could not be verified.')
    expect(screen.queryByText(/clear the previous update safely/i)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await waitFor(() => expect(calls.checkNow).toHaveBeenCalledOnce())
  })

  it('offers the existing manual download instead of a dead Retry after stock staging stalls', async () => {
    const { calls } = settings({
      status: status('error', {
        error: {
          code: 'failed', message: 'ignored', recovery: 'manual_download', stage: 'download'
        }
      })
    })
    expect(screen.getByRole('status').textContent).toContain('Update stalled. Download Atum to continue.')
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Download Atum' }))
    await waitFor(() => expect(calls.openDownload).toHaveBeenCalledOnce())
    expect(calls.checkNow).not.toHaveBeenCalled()
  })

  it('says plainly that a Restart did not finish and offers Try again', async () => {
    const view = settings({
      status: status('error', { error: { code: 'failed', message: 'ignored', stage: 'install' } })
    })
    expect(screen.getByRole('status').textContent).toContain('The update didn’t finish. Please try again.')
    expect(screen.getByRole('status').textContent).not.toContain('Could not download')
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await waitFor(() => expect(view.calls.checkNow).toHaveBeenCalledOnce())
  })

  it('uses check-stage copy for an unclassified check failure', () => {
    settings({
      locale: 'vi',
      status: status('error', {
        error: { code: 'failed', message: 'ignored', stage: 'check' }
      })
    })
    expect(screen.getByRole('status').textContent).toContain('Chưa kiểm tra được bản cập nhật. Hãy thử lại.')
    expect(screen.getByRole('status').textContent).not.toContain('Chưa tải được bản cập nhật.')
  })

  it.each([
    ['en', 'Could not reach the update server.', 'The downloaded update could not be verified.'],
    ['vi', 'Chưa kết nối được với máy chủ cập nhật.', 'Không thể xác minh bản cập nhật đã tải xuống.'],
    ['ja', 'アップデートサーバーに接続できませんでした。', 'ダウンロードしたアップデートを検証できませんでした。'],
    ['zh', '无法连接更新服务器。', '无法验证已下载的更新。'],
    ['zh-hant', '無法連線更新伺服器。', '無法驗證已下載的更新。']
  ] as const)('localizes updater error codes in %s without rendering main-process copy', (locale, transport, hash) => {
    const view = settings({
      locale,
      status: status('error', {
        error: { code: 'transport', message: 'UNTRUSTED MAIN COPY', stage: 'check' } as any
      })
    })
    expect(screen.getByRole('status').textContent).toContain(transport)
    expect(screen.queryByText(/UNTRUSTED MAIN COPY/)).toBeNull()
    view.rerender(
      <SoftwareUpdate
        busy={false} checkNow={view.calls.checkNow} currentVersion="1.0.0" locale={locale}
        openDownload={view.calls.openDownload} restart={view.calls.restart} setChannel={view.calls.setChannel}
        status={status('error', { error: { code: 'hash_mismatch', message: 'WRONG', stage: 'download' } as any })}
      />
    )
    expect(screen.getByRole('status').textContent).toContain(hash)
  })

  it.each([
    ['en', 'This update needs 5.1 GB free. Free up space, then try again.', 'Not enough free disk space to download this update. Free up space, then try again.'],
    ['vi', 'Bản cập nhật này cần 5.1 GB trống. Hãy giải phóng dung lượng rồi thử lại.', 'Không đủ dung lượng trống để tải bản cập nhật này. Hãy giải phóng dung lượng rồi thử lại.'],
    ['ja', 'この更新には 5.1 GB の空き容量が必要です。空き容量を増やして再試行してください。', 'このアップデートをダウンロードする空き容量が足りません。空き容量を確保してから、もう一度お試しください。'],
    ['zh', '此更新需要 5.1 GB 可用空间。请释放空间后重试。', '没有足够的磁盘空间下载此更新。请释放空间后重试。'],
    ['zh-hant', '此更新需要 5.1 GB 可用空間。請釋放空間後再試一次。', '沒有足夠的磁碟空間下載此更新。請釋放空間後再試一次。']
  ] as const)('renders localized disk-space requirement and fallback in %s, with Try again', async (locale, needed, fallback) => {
    const view = settings({
      locale,
      status: status('error', {
        version: '1.1.0',
        error: {
          code: 'disk_space',
          message: 'Electron updater failed to download the update on channel latest. Error: Staged swap ineligible: disk (needs 5.1 GB free)',
          requiredBytes: 5_100_000_000,
          stage: 'download'
        }
      })
    })
    expect(screen.getByRole('status').textContent).toContain(needed)
    fireEvent.click(screen.getByRole('button'))
    await waitFor(() => expect(view.calls.checkNow).toHaveBeenCalledOnce())

    view.rerender(
      <SoftwareUpdate
        busy={false} checkNow={view.calls.checkNow} currentVersion="1.0.0" locale={locale}
        openDownload={view.calls.openDownload} restart={view.calls.restart} setChannel={view.calls.setChannel}
        status={status('error', {
          version: '1.1.0',
          error: { code: 'disk_space', message: 'Staged swap ineligible: disk', stage: 'download' }
        })}
      />
    )
    expect(screen.getByRole('status').textContent).toContain(fallback)
  })

  it('shows restarting instead of the busy restart explanation after Restart is accepted', () => {
    settings({ busy: true, status: status('restarting' as AtumUpdateState, { version: '1.1.0' }) })
    expect(screen.getByRole('status').textContent).toContain('Restarting Atum…')
    expect(screen.queryByText('Finish current work to restart.')).toBeNull()
  })

  it('waits for authoritative channel readback and disables channel changes during download', async () => {
    const { calls, rerender } = settings({ status: status('idle') })
    const beta = screen.getByRole('switch', { name: 'Try beta updates' })
    fireEvent.click(beta)
    await waitFor(() => expect(calls.setChannel).toHaveBeenCalledWith('beta'))
    expect(beta.getAttribute('data-state')).toBe('unchecked')
    rerender(
      <SoftwareUpdate
        busy={false} checkNow={calls.checkNow} currentVersion="1.0.0" locale="en"
        openDownload={calls.openDownload} restart={calls.restart} setChannel={calls.setChannel}
        status={status('idle', { channel: 'beta' })}
      />
    )
    expect(screen.getByRole('switch', { name: 'Try beta updates' }).getAttribute('data-state')).toBe('checked')
    rerender(
      <SoftwareUpdate
        busy={false} checkNow={calls.checkNow} currentVersion="1.0.0" locale="en"
        openDownload={calls.openDownload} restart={calls.restart} setChannel={calls.setChannel}
        status={status('downloading', { channel: 'beta', progress: 10 })}
      />
    )
    expect((screen.getByRole('switch', { name: 'Try beta updates' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('busy-gates Check now, never the single Restart to update action', () => {
    const calls = actions()
    const { rerender } = render(
      <SoftwareUpdate
        busy checkNow={calls.checkNow} currentVersion="1.0.0" locale="en"
        openDownload={calls.openDownload} restart={calls.restart} setChannel={calls.setChannel} status={status('idle')}
      />
    )
    expect((screen.getByRole('button', { name: 'Check for updates' }) as HTMLButtonElement).disabled).toBe(true)
    rerender(
      <SoftwareUpdate
        busy checkNow={calls.checkNow} currentVersion="1.0.0" locale="en"
        openDownload={calls.openDownload} restart={calls.restart} setChannel={calls.setChannel}
        status={status('downloaded', { version: '1.1.0' })}
      />
    )
    expect(screen.getAllByRole('button', { name: 'Restart to update' })).toHaveLength(1)
    expect((screen.getByRole('button', { name: 'Restart to update' }) as HTMLButtonElement).disabled).toBe(false)
  })

  it('gives immediate disabled Restarting feedback on click and recovers cleanly if restart is refused', async () => {
    let resolveRestart!: (accepted: boolean) => void
    const restart = vi.fn(() => new Promise<boolean>(resolve => {resolveRestart = resolve}))
    settings({ restart, status: status('downloaded', { version: '1.1.0' }) })

    const button = screen.getByRole('button', { name: 'Restart to update' }) as HTMLButtonElement
    fireEvent.click(button)

    // Synchronously disables button and shows Restarting Atum… before IPC resolves.
    expect(button.disabled).toBe(true)
    expect(button.textContent).toBe('Restarting Atum…')
    expect(screen.getByRole('status').textContent).toBe('Restarting Atum…')

    await waitFor(() => expect(restart).toHaveBeenCalledOnce())
    // Refusal re-enables the button and surfaces the error.
    resolveRestart(false)
    await waitFor(() => expect(button.disabled).toBe(false))
    expect(button.textContent).toBe('Restart to update')
    expect(screen.getByText('The update could not restart Atum. Please try again.')).toBeTruthy()
  })

  it('after a refused Restart, says the coded cause main recorded instead of a generic line', async () => {
    const restart = vi.fn(async () => false)
    const { container } = settings({ refusal: 'work_update_pin_incompatible', restart, status: status('downloaded', { version: '1.1.0' }) })

    fireEvent.click(screen.getByRole('button', { name: 'Restart to update' }))
    await waitFor(() => expect(screen.getByText(
      'This update isn’t compatible with your current version of Work. Check for updates to look for a newer version.'
    )).toBeTruthy())
    expect(container.textContent).not.toContain('Finish current work')
  })

  it('names the account step when main refuses for it, never "finish current work"', async () => {
    const restart = vi.fn(async () => false)

    const { container } = settings({
      busy: true, refusal: 'update_restart_account_busy', restart, status: status('downloaded', { version: '1.1.0' })
    })

    fireEvent.click(screen.getByRole('button', { name: 'Restart to update' }))
    await waitFor(() => expect(screen.getByText('Atum is finishing a sign-in or account change. Try again in a moment.')).toBeTruthy())
    expect(restart).toHaveBeenCalledOnce()
    expect(container.textContent).not.toContain('Finish current work')
  })

  it.each([
    ['update_restart_account_busy', 'Atum is finishing a sign-in or account change. Try again in a moment.'],
    ['update_restart_security_failed', 'Security setup didn’t finish, so Atum didn’t restart. Try again, or restart later.'],
    ['update_restart_security_timeout', 'Security setup is taking longer than expected, so Atum didn’t restart. Try again, or restart later.'],
    ['update_restart_expired', 'Getting the update ready took longer than expected, so Atum didn’t restart. Try again, or restart later.']
  ])('%s: named, with Try again, never Restart anyway (Sol R1 P1 #1)', async (code, words) => {
    const restart = vi.fn(async (_anyway?: boolean) => false)

    settings({ refusal: code, restart, status: status('downloaded', { version: '1.1.0' }) })
    fireEvent.click(screen.getByRole('button', { name: 'Restart to update' }))
    await waitFor(() => expect(screen.getByText(words)).toBeTruthy())
    expect(screen.queryByRole('button', { name: 'Restart anyway' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await waitFor(() => expect(restart).toHaveBeenCalledTimes(2))
    expect(restart).toHaveBeenLastCalledWith(false)
  })

  it('says "Finishing security setup…" while Restart waits on a security write, and Later stops it without a refusal', async () => {
    let finish!: (restarted: boolean) => void
    const restart = vi.fn(() => new Promise<boolean>(resolve => {finish = resolve}))
    const cancelRestart = vi.fn(async () => true)

    const { container } = settings({
      busy: true, securityBusy: true, cancelRestart, restart, status: status('downloaded', { version: '1.1.0' })
    })

    fireEvent.click(screen.getByRole('button', { name: 'Restart to update' }))
    await waitFor(() => expect(screen.getAllByText('Finishing security setup…').length).toBeGreaterThan(0))
    expect(screen.getByText('Atum will restart when it’s done.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Later' }))
    await waitFor(() => expect(cancelRestart).toHaveBeenCalledOnce())

    await act(async () => {finish(false)})
    expect(container.querySelector('[data-update-refusal]')).toBeNull()
    expect(screen.getByText('Restart to update')).toBeTruthy()
  })

  it('after a second failure, keeps the known cause and Try again beside Download Atum (Sol R1 P2)', async () => {
    const failed = status('error', {
      version: '1.1.0', error: { code: 'failed', message: 'ignored', stage: 'install', recovery: 'manual_download' }
    })

    const view = settings({ installFailureCause: 'work', status: failed })

    expect(screen.getByRole('status').textContent).toContain('The update couldn’t install because Work didn’t shut down cleanly.')
    expect(screen.getByRole('button', { name: 'Download Atum' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await waitFor(() => expect(view.calls.checkNow).toHaveBeenCalledOnce())
  })

  it('open work is a warning that names it, and Restart anyway goes ahead', async () => {
    const restart = vi.fn(async (_anyway?: boolean) => false)

    const { container } = settings({
      openWork: [{ kind: 'terminal', count: 1 }, { kind: 'download', count: 1 }],
      refusal: 'update_restart_open_work',
      restart,
      status: status('downloaded', { version: '1.1.0' })
    })

    fireEvent.click(screen.getByRole('button', { name: 'Restart to update' }))
    await waitFor(() => expect(screen.getByText(
      '1 terminal open, 1 download in progress. If you restart now, unfinished work there will be lost.'
    )).toBeTruthy())
    expect(container.querySelector('[data-update-refusal="open_work"]')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Restart anyway' }))
    await waitFor(() => expect(restart).toHaveBeenLastCalledWith(true))
  })

  it('says "Finishing sign-in…" while Restart waits on a sign-in write', async () => {
    settings({ busy: true, restart: vi.fn(() => new Promise<boolean>(() => {})), status: status('downloaded', { version: '1.1.0' }) })

    fireEvent.click(screen.getByRole('button', { name: 'Restart to update' }))
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Finishing sign-in…'))
  })

  it('after an unclean shutdown, says why the update didn’t install, and Retry restarts to it once ready', async () => {
    const failed = status('error', { version: '1.1.0', error: { code: 'failed', message: 'ignored', stage: 'install' } })
    const view = settings({ installFailureCause: 'drive', status: failed })

    expect(screen.getByRole('status').textContent).toContain('The update couldn’t install because Drive didn’t shut down cleanly.')
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await waitFor(() => expect(view.calls.checkNow).toHaveBeenCalledOnce())
    expect(view.calls.restart).not.toHaveBeenCalled()

    view.rerender(
      <SoftwareUpdate
        busy={false} checkNow={view.calls.checkNow} currentVersion="1.0.0" locale="en"
        openDownload={view.calls.openDownload} restart={view.calls.restart} setChannel={view.calls.setChannel}
        status={status('downloaded', { version: '1.1.0' })}
      />
    )
    await waitFor(() => expect(view.calls.restart).toHaveBeenCalledOnce())
  })

  it('restarts at once when nothing is running, with no warning', async () => {
    const { calls } = settings({ status: status('downloaded', { version: '1.1.0' }) })

    fireEvent.click(screen.getByRole('button', { name: 'Restart to update' }))
    await waitFor(() => expect(calls.restart).toHaveBeenCalledOnce())
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('asks first with T3 Code’s warning while something running would be interrupted', async () => {
    const { calls } = settings({ interrupts: true, status: status('downloaded', { version: '1.1.0' }) })

    fireEvent.click(screen.getByRole('button', { name: 'Restart to update' }))
    expect(calls.restart).not.toHaveBeenCalled()
    expect(screen.getByText('Any running tasks will be interrupted. Make sure you’re ready before continuing.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Later' }))
    expect(calls.restart).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Restart to update' }))
    fireEvent.click(screen.getByRole('button', { name: 'Restart' }))
    await waitFor(() => expect(calls.restart).toHaveBeenCalledOnce())
  })

  it('shows immediate Checking feedback on click and an indeterminate progress indicator while preparing', async () => {
    let resolveCheck!: (ok: boolean) => void
    const checkNow = vi.fn(() => new Promise<boolean>(resolve => {resolveCheck = resolve}))
    const { container, rerender } = settings({ checkNow, status: status('idle') })

    const button = screen.getByRole('button', { name: 'Check for updates' }) as HTMLButtonElement
    fireEvent.click(button)
    expect(button.disabled).toBe(true)
    expect(container.querySelector('[data-update-status]')?.textContent).toContain('Checking for updates…')

    await waitFor(() => expect(checkNow).toHaveBeenCalledOnce())
    resolveCheck(true)
    await waitFor(() => expect(button.disabled).toBe(false))

    rerender(
      <SoftwareUpdate
        busy={false} checkNow={checkNow} currentVersion="1.0.0" locale="en"
        openDownload={vi.fn(async () => true)} restart={vi.fn(async () => true)}
        setChannel={vi.fn(async () => true)} status={status('preparing', { progress: 100 })}
      />
    )
    const progress = container.querySelector('[data-update-progress] progress')
    expect(progress).toBeTruthy()
    expect(progress?.getAttribute('value')).toBeNull()
  })

  it('shows self-healing progress with Later cancel and clears stale restartFailed across preparing -> downloading -> downloaded', async () => {
    let resolveRestart!: (ok: boolean) => void
    const restart = vi.fn(() => new Promise<boolean>(resolve => {resolveRestart = resolve}))
    const cancelRestart = vi.fn(async () => true)
    const checkNow = vi.fn(async () => true)
    const openDownload = vi.fn(async () => true)
    const setChannel = vi.fn(async () => true)

    const { container, rerender } = settings({
      restart,
      cancelRestart,
      checkNow,
      openDownload,
      setChannel,
      status: status('downloaded', { version: '1.1.0' })
    })

    const renderWith = (next: AtumUpdateStatus) => rerender(
      <SoftwareUpdate
        busy={false}
        cancelRestart={cancelRestart}
        checkNow={checkNow}
        currentVersion="1.0.0"
        locale="en"
        openDownload={openDownload}
        restart={restart}
        setChannel={setChannel}
        status={next}
      />
    )

    // 1. Trigger a refusal first so restartFailed becomes true.
    fireEvent.click(screen.getByRole('button', { name: 'Restart to update' }))
    await waitFor(() => expect(restart).toHaveBeenCalledTimes(1))
    await act(async () => {resolveRestart(false)})
    expect(screen.getByText('The update could not restart Atum. Please try again.')).toBeTruthy()

    // 2. Click Restart again; self-healing transitions through preparing -> downloading (42%) -> downloaded.
    restart.mockImplementationOnce(() => new Promise<boolean>(resolve => {resolveRestart = resolve}))
    fireEvent.click(screen.getByRole('button', { name: 'Restart to update' }))
    await waitFor(() => expect(restart).toHaveBeenCalledTimes(2))

    renderWith(status('preparing', { version: '1.1.0', progress: 100 }))
    expect(container.querySelector('[data-update-status]')?.textContent).toBe('Preparing update…')
    expect(container.querySelector('[data-update-refusal]')).toBeNull()
    expect(screen.getByRole('button', { name: 'Later' })).toBeTruthy()

    renderWith(status('downloading', { version: '1.1.0', progress: 42 }))
    expect(container.querySelector('[data-update-status]')?.textContent).toBe('Downloading update… 42%')
    expect(container.querySelector('[data-update-refusal]')).toBeNull()

    // Cancel via Later during self-healing stops cleanly with no refusal text.
    fireEvent.click(screen.getByRole('button', { name: 'Later' }))
    await waitFor(() => expect(cancelRestart).toHaveBeenCalledOnce())
    await act(async () => {resolveRestart(false)})

    renderWith(status('downloaded', { version: '1.1.0', progress: 100 }))
    expect(container.querySelector('[data-update-refusal]')).toBeNull()
    const readyButton = screen.getByRole('button', { name: 'Restart to update' }) as HTMLButtonElement

    expect(readyButton.disabled).toBe(false)
  })

  it('does not show duplicate generic restartFailed when self-healing ends in a mapped error state', async () => {
    let resolveRestart!: (ok: boolean) => void
    const restart = vi.fn(() => new Promise<boolean>(resolve => {resolveRestart = resolve}))
    const checkNow = vi.fn(async () => true)
    const openDownload = vi.fn(async () => true)
    const setChannel = vi.fn(async () => true)

    const { container, rerender } = settings({
      restart,
      checkNow,
      openDownload,
      setChannel,
      status: status('downloaded', { version: '1.1.0' })
    })

    fireEvent.click(screen.getByRole('button', { name: 'Restart to update' }))
    await waitFor(() => expect(restart).toHaveBeenCalledOnce())
    rerender(
      <SoftwareUpdate
        busy={false}
        checkNow={checkNow}
        currentVersion="1.0.0"
        locale="en"
        openDownload={openDownload}
        restart={restart}
        setChannel={setChannel}
        status={status('error', {
          version: '1.1.0',
          error: { code: 'hash_mismatch', message: 'The verified update changed before restart.', stage: 'download' }
        })}
      />
    )
    await act(async () => {resolveRestart(false)})

    expect(container.querySelector('[data-update-status]')?.textContent).toContain('The downloaded update could not be verified.')
    expect(container.querySelector('[data-update-refusal]')).toBeNull()
    const retryButton = screen.getByRole('button', { name: 'Try again' }) as HTMLButtonElement

    expect(retryButton.disabled).toBe(false)
  })
})
