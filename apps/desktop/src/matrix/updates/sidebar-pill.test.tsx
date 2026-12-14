import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import type { MatrixRestartOpenWork } from '../../../shared/matrix-desktop-services'
import { createInitialDesktopUpdateState } from '../../../vendor/t3-updates/apps/desktop/src/updates/updateMachine'
import type { DesktopUpdateState } from '../../../vendor/t3-updates/packages/contracts/src/desktopUpdates'

import { SidebarUpdatePill } from './sidebar-pill'

function state(overrides: Partial<DesktopUpdateState> = {}): DesktopUpdateState {
  const initial = createInitialDesktopUpdateState('1.0.0', {
    hostArch: 'arm64', appArch: 'arm64', runningUnderArm64Translation: false
  }, 'latest')

  return { ...initial, enabled: true, ...overrides }
}

function renderPill(
  overrides: Partial<DesktopUpdateState> = { status: 'downloaded', downloadedVersion: '1.1.0' },
  refusal: string | null = null,
  interrupts = false,
  extra: { openWork?: readonly MatrixRestartOpenWork[]; busy?: boolean; securityBusy?: boolean; installFailureCause?: string } = {}
) {
  const bridge = {
    checkUpdates: vi.fn(async () => true), downloadUpdate: vi.fn(async () => true), restart: vi.fn(async () => true),
    cancelRestart: vi.fn(async () => true)
  }

  const openReleaseHistory = vi.fn()

  const element = (next: Partial<DesktopUpdateState>) => (
    <SidebarUpdatePill
      bridge={bridge}
      busy={extra.busy}
      installFailureCause={extra.installFailureCause}
      interrupts={interrupts}
      locale="en"
      openReleaseHistory={openReleaseHistory}
      openWork={extra.openWork}
      refusal={refusal}
      securityBusy={extra.securityBusy}
      state={state(next)}
    />
  )

  const view = render(element(overrides))

  return { bridge, openReleaseHistory, view, update: (next: Partial<DesktopUpdateState>) => view.rerender(element(next)) }
}

it('warns as T3 Code does only while something running would be interrupted, and Restart still goes ahead', async () => {
  const warning = 'Any running tasks will be interrupted. Make sure you’re ready before continuing.'
  const quiet = renderPill()
  fireEvent.click(screen.getByRole('button', { name: 'Update ready — restart to install' }))
  expect(within(screen.getByRole('dialog')).queryByText(warning)).toBeNull()
  quiet.view.unmount()

  const { bridge } = renderPill(undefined, null, true)
  fireEvent.click(screen.getByRole('button', { name: 'Update ready — restart to install' }))
  const dialog = screen.getByRole('dialog')
  expect(within(dialog).getByText(warning)).toBeTruthy()
  expect((within(dialog).getByRole('button', { name: 'Restart' }) as HTMLButtonElement).disabled).toBe(false)
  await act(async () => {fireEvent.click(within(dialog).getByRole('button', { name: 'Restart' }))})
  expect(bridge.restart).toHaveBeenCalledExactlyOnceWith('1.1.0')
})

it('confirms the expected version before asking the bridge to restart', async () => {
  const { bridge } = renderPill()
  fireEvent.click(screen.getByRole('button', { name: 'Update ready — restart to install' }))
  fireEvent.click(screen.getByRole('button', { name: 'Later' }))
  expect(bridge.restart).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Update ready — restart to install' }))
  await act(async () => {fireEvent.click(screen.getByRole('button', { name: 'Restart' }))})
  expect(bridge.restart).toHaveBeenCalledExactlyOnceWith('1.1.0')
})

it('offers one Restart, never a second near-duplicate "Update everything" or a countdown', () => {
  renderPill()
  fireEvent.click(screen.getByRole('button', { name: 'Update ready — restart to install' }))
  const dialog = screen.getByRole('dialog')

  expect(within(dialog).getAllByRole('button').map(button => button.textContent)).toEqual(['Later', 'Restart', 'Close'])
  expect(within(dialog).queryByText('Update everything')).toBeNull()
})

it.each([
  [{ status: 'idle' }, 'idle', 'Check for updates'],
  [{ status: 'up-to-date' }, 'idle', 'Up to date'],
  [{ status: 'checking' }, 'checking', 'Checking for updates…'],
  [{ status: 'available', availableVersion: '1.1.0' }, 'available', 'Update available'],
  [{ status: 'downloading', availableVersion: '1.1.0', downloadPercent: 42 }, 'downloading', 'Downloading update… 42%'],
  [{ status: 'downloading', availableVersion: '1.1.0', downloadPercent: 100 }, 'downloading', 'Preparing update…'],
  [{ status: 'downloaded', downloadedVersion: '1.1.0' }, 'ready', 'Update ready — restart to install'],
  [{ status: 'error', errorContext: 'check', message: 'offline' }, 'error', 'Try again']
] as const)('draws %o as one rail glyph, %s, with no words in the rail', (overrides, glyph, label) => {
  const { view } = renderPill(overrides as Partial<DesktopUpdateState>)
  const buttons = screen.getAllByRole('button')
  expect(buttons).toHaveLength(1)
  expect(buttons[0].getAttribute('data-atum-update-glyph')).toBe(glyph)
  expect(buttons[0].getAttribute('aria-label')).toBe(label)
  expect(buttons[0].querySelectorAll('svg')).toHaveLength(1)
  expect(view.container.textContent).toBe('')
})

it('fills a bare 20px download ring to the reported progress, with no circle and no dot', () => {
  const { view } = renderPill({ status: 'downloading', availableVersion: '1.1.0', downloadPercent: 42 })
  const ring = view.container.querySelector('[data-spinner-value]')!.closest('svg')!
  expect(ring.querySelector('[data-spinner-value]')!.getAttribute('data-spinner-value')).toBe('42')
  expect(ring.getAttribute('width')).toBe('20')
  expect(ring.classList.contains('atum-rail-foot-ring')).toBe(true)
  expect(view.container.querySelector('[data-atum-update-circle]')).toBeNull()
  expect(view.container.querySelector('[data-atum-nav-badge]')).toBeNull()
})

it('shows an indeterminate spinning preparing indicator instead of a fixed 100% ring once downloadPercent reaches 100', () => {
  const { view } = renderPill({ status: 'downloading', availableVersion: '1.1.0', downloadPercent: 100 })
  const button = screen.getByRole('button', { name: 'Preparing update…' })
  const spinner = button.querySelector('svg')!

  expect(button.getAttribute('data-atum-update-glyph')).toBe('downloading')
  expect(spinner.classList.contains('atum-rail-foot-ring')).toBe(true)
  expect(spinner.classList.contains('animate-spin')).toBe(true)
  expect(view.container.querySelector('[data-spinner-value]')).toBeNull()
})

it.each([
  [{ status: 'idle' }, undefined],
  [{ status: 'available', availableVersion: '1.1.0' }, undefined],
  [{ status: 'downloaded', downloadedVersion: '1.1.0' }, 'ready'],
  [{ status: 'error', errorContext: 'check', message: 'offline' }, 'error']
] as const)('draws %o as a 14px glyph in a 24px circle inside the 36px nav frame, tone %s', (overrides, tone) => {
  const { view } = renderPill(overrides as Partial<DesktopUpdateState>)
  const button = screen.getByRole('button')
  // The frame is the nav item itself: the same class the destinations above use.
  expect(button.classList.contains('atum-nav-item')).toBe(true)
  const circle = button.querySelector('[data-atum-update-circle]')!
  expect(circle.classList.contains('atum-rail-foot-circle')).toBe(true)
  expect(circle.getAttribute('data-tone') ?? undefined).toBe(tone)
  expect(circle.querySelector('svg')!.getAttribute('width')).toBe('14')
  // A ready update is the filled circle alone; the old 8px dot is gone.
  expect(view.container.querySelector('[data-atum-nav-badge]')).toBeNull()
})

it('checks for updates from the idle glyph and shows the failure as the glyph and its label', async () => {
  const { bridge } = renderPill({ status: 'idle' })
  bridge.checkUpdates.mockResolvedValueOnce(false)
  await act(async () => {fireEvent.click(screen.getByRole('button', { name: 'Check for updates' }))})
  expect(bridge.checkUpdates).toHaveBeenCalledOnce()
  const failed = screen.getByRole('button', { name: 'Could not check for updates. Please try again.' })
  expect(failed.getAttribute('data-atum-update-glyph')).toBe('error')
})

it('after a rolled-back update, says what happened without an error glyph, and one click retries', async () => {
  // The install breaker's state once the previous Restart came back on this version (t3-updates/service.ts effectiveState).
  const { bridge } = renderPill({
    status: 'error', errorContext: 'install', availableVersion: '1.1.0', notAppliedVersion: '1.1.0', canRetry: true,
    message: 'Update to 1.1.0 did not finish: Rolled back after launch failure (restore-failed-update: work:work_update_rolled_back)'
  })
  const buttons = screen.getAllByRole('button')
  expect(buttons).toHaveLength(1)
  expect(buttons[0].getAttribute('data-atum-update-glyph')).toBe('retry')
  expect(buttons[0].getAttribute('aria-label')).toBe('Still on previous version. Click to retry.')
  // The internal reason stays in main.log; the screen-reader status uses the same plain words.
  expect(screen.getByRole('status').textContent).toBe('Still on previous version. Click to retry.')
  await act(async () => {fireEvent.click(buttons[0])})
  expect(bridge.checkUpdates).toHaveBeenCalledOnce()
  expect(bridge.downloadUpdate).not.toHaveBeenCalled()
})

it('shows immediate Restarting feedback in the dialog and rail while restart IPC is in flight, and surfaces refusal', async () => {
  let resolveRestart!: (accepted: boolean) => void
  const { bridge, view } = renderPill()
  bridge.restart.mockImplementationOnce(() => new Promise<boolean>(resolve => {resolveRestart = resolve}))

  fireEvent.click(screen.getByRole('button', { name: 'Update ready — restart to install' }))
  const dialog = screen.getByRole('dialog')
  fireEvent.click(within(dialog).getByRole('button', { name: 'Restart' }))

  // Dialog stays visible showing Restarting Atum… and rail glyph switches to restarting immediately.
  expect(within(dialog).getByRole('status').textContent).toContain('Restarting Atum…')
  expect(view.container.querySelector('[data-atum-update-glyph]')?.getAttribute('data-atum-update-glyph')).toBe('restarting')

  // If restart is refused with no cause main can name, the dialog says it could not restart, and Restart stays.
  await act(async () => {resolveRestart(false)})
  expect(within(dialog).getByRole('status').textContent).toBe('The update could not restart Atum. Please try again.')
  expect(within(dialog).getByRole('button', { name: 'Restart' })).toBeTruthy()
})

describe('a refused restart names its cause, never "finish current work" (owner P0 2026-12-12)', () => {
  async function refuse(code: string) {
    const rendered = renderPill(undefined, code)
    rendered.bridge.restart.mockResolvedValueOnce(false)
    fireEvent.click(screen.getByRole('button', { name: 'Update ready — restart to install' }))
    const dialog = screen.getByRole('dialog')
    await act(async () => {fireEvent.click(within(dialog).getByRole('button', { name: 'Restart' }))})

    return { ...rendered, dialog }
  }

  it.each([
    ['work_update_owner_busy', 'workBusy', 'Work is still starting. Try again in a moment.'],
    ['work_update_pin_incompatible', 'workPair', 'This update isn’t compatible with your current version of Work. Check for updates to look for a newer version.'],
    ['work_update_pin_legacy_mismatch', 'workPair', 'This update isn’t compatible with your current version of Work. Check for updates to look for a newer version.']
  ] as const)('%s: says %s in the dialog, and Restart stays enabled to try again', async (code, kind, text) => {
    const { dialog } = await refuse(code)
    const line = within(dialog).getByRole('status')

    expect(line.textContent).toBe(text)
    expect(line.getAttribute('data-atum-update-refusal')).toBe(kind)
    expect(dialog.textContent).not.toContain('Finish current work')
    expect((within(dialog).getByRole('button', { name: 'Restart' }) as HTMLButtonElement).disabled).toBe(false)
  })

  it('a Work pair the staged update cannot take over offers Check for updates as the way through', async () => {
    const { bridge, dialog } = await refuse('work_update_pin_incompatible')

    await act(async () => {fireEvent.click(within(dialog).getByRole('button', { name: 'Check for updates' }))})
    expect(bridge.checkUpdates).toHaveBeenCalledOnce()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('a Mac that cannot restart to update offers Download Atum', async () => {
    const { dialog, openReleaseHistory } = await refuse('update_restart_unavailable')

    fireEvent.click(within(dialog).getByRole('button', { name: 'Download Atum' }))
    expect(openReleaseHistory).toHaveBeenCalledOnce()
  })

  it('does not read a raw refusal code out to screen readers', () => {
    renderPill({ status: 'downloaded', downloadedVersion: '1.1.0', errorContext: 'install', message: 'update_restart_account_busy' },
      'update_restart_account_busy')

    expect(screen.getByRole('status').textContent).toBe('Atum is finishing a sign-in or account change. Try again in a moment.')
  })
})

describe('open work is a warning with Restart anyway, never a refusal (owner ruling 2026-12-12)', () => {
  async function warn(openWork: readonly MatrixRestartOpenWork[], refusal = 'update_restart_open_work') {
    const rendered = renderPill(undefined, refusal, false, { openWork })
    rendered.bridge.restart.mockResolvedValueOnce(false)
    fireEvent.click(screen.getByRole('button', { name: 'Update ready — restart to install' }))
    const dialog = screen.getByRole('dialog')
    await act(async () => {fireEvent.click(within(dialog).getByRole('button', { name: 'Restart' }))})

    return { ...rendered, dialog }
  }

  it.each([
    [[{ kind: 'document', count: 1 }], '1 document with unsaved changes. If you restart now, unfinished work there will be lost.'],
    [[{ kind: 'download', count: 1 }], '1 download in progress. If you restart now, unfinished work there will be lost.'],
    [[{ kind: 'terminal', count: 1 }], '1 terminal open. If you restart now, unfinished work there will be lost.'],
    [[{ kind: 'work_terminal', count: 1 }], '1 terminal running in Work. If you restart now, unfinished work there will be lost.'],
    [[{ kind: 'browser', count: 1 }], 'A page loading or unsaved input in Atum’s browser. If you restart now, unfinished work there will be lost.'],
    [[{ kind: 'terminal', count: 1 }, { kind: 'download', count: 1 }], '1 terminal open, 1 download in progress. If you restart now, unfinished work there will be lost.']
  ] as const)('%j: names what is open, and Restart anyway goes ahead', async (openWork, text) => {
    const { bridge, dialog } = await warn(openWork)
    const line = within(dialog).getByRole('status')

    expect(line.textContent).toBe(text)
    expect(line.getAttribute('data-atum-update-refusal')).toBe('open_work')
    expect(within(dialog).getByRole('button', { name: 'Later' })).toBeTruthy()
    const anyway = within(dialog).getByRole('button', { name: 'Restart anyway' }) as HTMLButtonElement
    expect(anyway.disabled).toBe(false)

    await act(async () => {fireEvent.click(anyway)})
    expect(bridge.restart).toHaveBeenLastCalledWith('1.1.0', { anyway: true })
  })

  it('while Restart waits on a sign-in write it says "Finishing sign-in…"', async () => {
    const { bridge } = renderPill(undefined, null, false, { busy: true })
    bridge.restart.mockImplementationOnce(() => new Promise<boolean>(() => {}))
    fireEvent.click(screen.getByRole('button', { name: 'Update ready — restart to install' }))
    const dialog = screen.getByRole('dialog')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Restart' }))

    expect(within(dialog).getByRole('status').textContent).toBe('Finishing sign-in…')
  })

  it.each([
    ['update_restart_account_busy', 'Atum is finishing a sign-in or account change. Try again in a moment.'],
    ['update_restart_security_failed', 'Security setup didn’t finish, so Atum didn’t restart. Try again, or restart later.'],
    ['update_restart_security_timeout', 'Security setup is taking longer than expected, so Atum didn’t restart. Try again, or restart later.'],
    ['update_restart_expired', 'Getting the update ready took longer than expected, so Atum didn’t restart. Try again, or restart later.']
  ])('%s: named, with Try again or Later, never Restart anyway (Sol R1 P1 #1)', async (code, words) => {
    const { bridge, dialog } = await warn([], code)

    expect(within(dialog).getByRole('status').textContent).toBe(words)
    expect(within(dialog).getByRole('button', { name: 'Later' })).toBeTruthy()
    expect(within(dialog).queryByRole('button', { name: 'Restart anyway' })).toBeNull()
    await act(async () => {fireEvent.click(within(dialog).getByRole('button', { name: 'Try again' }))})
    expect(bridge.restart).toHaveBeenLastCalledWith('1.1.0')
  })
})

describe('Restart waiting on a security write: "Finishing security setup…", then it restarts by itself (Sol R1 P1 #1)', () => {
  it('says so while it waits, offers Later, and restarts with no second click when the write completes', async () => {
    const { bridge } = renderPill(undefined, null, false, { securityBusy: true })
    let finish!: (restarted: boolean) => void
    bridge.restart.mockImplementationOnce(() => new Promise<boolean>(resolve => {finish = resolve}))

    fireEvent.click(screen.getByRole('button', { name: 'Update ready — restart to install' }))
    await act(async () => {fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Restart' }))})

    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByText('Finishing security setup…')).toBeTruthy()
    expect(within(dialog).getByText('Atum will restart when it’s done.')).toBeTruthy()
    expect(within(dialog).getByRole('button', { name: 'Later' })).toBeTruthy()

    // The write completes: main goes ahead on its own.
    await act(async () => {finish(true)})
    expect(bridge.restart).toHaveBeenCalledExactlyOnceWith('1.1.0')
    expect(bridge.cancelRestart).not.toHaveBeenCalled()
  })

  it('Later stops the wait, does not restart, and is not shown as a refusal', async () => {
    const { bridge } = renderPill(undefined, 'update_restart_cancelled', false, { securityBusy: true })
    let finish!: (restarted: boolean) => void
    bridge.restart.mockImplementationOnce(() => new Promise<boolean>(resolve => {finish = resolve}))

    fireEvent.click(screen.getByRole('button', { name: 'Update ready — restart to install' }))
    await act(async () => {fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Restart' }))})
    await act(async () => {fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Later' }))})
    expect(bridge.cancelRestart).toHaveBeenCalledOnce()

    await act(async () => {finish(false)})
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByRole('button').getAttribute('aria-label')).toBe('Update ready — restart to install')
  })
})

describe('after an update that couldn’t install, the next launch says why and Retry restarts to update', () => {
  const failed = {
    status: 'error', errorContext: 'install', availableVersion: '1.1.0', notAppliedVersion: '1.1.0', canRetry: true,
    message: 'Update to 1.1.0 did not finish: update_shutdown_unclean step=work'
  } as const

  it('names the cause, and Retry re-checks then restarts once the update is ready again', async () => {
    const { bridge, update } = renderPill(failed, null, false, { installFailureCause: 'work' })
    const button = screen.getByRole('button')

    expect(button.getAttribute('aria-label')).toBe('The update couldn’t install because Work didn’t shut down cleanly.')
    expect(button.getAttribute('data-atum-update-glyph')).toBe('retry')
    await act(async () => {fireEvent.click(button)})
    expect(bridge.checkUpdates).toHaveBeenCalledOnce()
    expect(bridge.restart).not.toHaveBeenCalled()

    await act(async () => {update({ status: 'downloaded', downloadedVersion: '1.1.0', errorContext: null })})
    expect(bridge.restart).toHaveBeenCalledExactlyOnceWith('1.1.0')
  })

  it('names a security write still running after the drain: the update was skipped, not cut off (Sol R2 P1 #1)', () => {
    renderPill({ ...failed, message: 'Update to 1.1.0 did not finish: update_shutdown_unclean step=security' }, null, false,
      { installFailureCause: 'security' })

    expect(screen.getByRole('button').getAttribute('aria-label'))
      .toBe('The update couldn’t install because security setup hadn’t finished.')
  })

  it('names an account that changed during the drain: the update was skipped, the old build kept (Sol R3 P1 #3)', () => {
    renderPill({ ...failed, message: 'Update to 1.1.0 did not finish: update_shutdown_unclean step=owner' }, null, false,
      { installFailureCause: 'owner' })

    expect(screen.getByRole('button').getAttribute('aria-label'))
      .toBe('The update couldn’t install because the active account changed.')
    expect(screen.getByRole('button').getAttribute('data-atum-update-glyph')).toBe('retry')
  })

  it('asks first, as T3 Code does, when Retry would interrupt something running', async () => {
    const { bridge, update } = renderPill(failed, null, true, { installFailureCause: 'turn' })

    expect(screen.getByRole('button').getAttribute('aria-label'))
      .toBe('The update couldn’t install because an assistant’s reply didn’t stop in time.')
    await act(async () => {fireEvent.click(screen.getByRole('button'))})
    await act(async () => {update({ status: 'downloaded', downloadedVersion: '1.1.0', errorContext: null })})

    const dialog = screen.getByRole('dialog')
    expect(bridge.restart).not.toHaveBeenCalled()
    await act(async () => {fireEvent.click(within(dialog).getByRole('button', { name: 'Restart' }))})
    expect(bridge.restart).toHaveBeenCalledExactlyOnceWith('1.1.0')
  })
})

describe('background AI plan updates folded into the one pill (REQ-PROVIDER-AUTO-UPDATE-01)', () => {
  function renderFolded(overrides: Partial<DesktopUpdateState>, plans: 'failed' | 'available' | 'updating' | null, plansQueued = false) {
    const bridge = {
      checkUpdates: vi.fn(async () => true), downloadUpdate: vi.fn(async () => true), restart: vi.fn(async () => true)
    }
    const openAiPlans = vi.fn()
    const view = render(<SidebarUpdatePill
      bridge={bridge}
      locale="en"
      openAiPlans={openAiPlans}
      openReleaseHistory={vi.fn()}
      plans={plans}
      plansQueued={plansQueued}
      state={state(overrides)}
    />)

    return { bridge, openAiPlans, view }
  }

  it.each([
    ['failed', 'AI plan update needs attention', 'error'],
    ['available', 'AI plan update available', 'available'],
    ['updating', 'Updating AI plans in background…', 'idle']
  ] as const)('plan-only %s: the same single control says so and opens AI plans', async (plans, label, glyph) => {
    const { bridge, openAiPlans, view } = renderFolded({ status: 'up-to-date' }, plans)
    const button = screen.getByRole('button', { name: label })

    expect(view.container.querySelectorAll('button')).toHaveLength(1)
    expect(button.dataset.atumUpdateGlyph).toBe(glyph)
    await act(async () => {fireEvent.click(button)})
    expect(openAiPlans).toHaveBeenCalledOnce()
    expect(bridge.checkUpdates).not.toHaveBeenCalled()
  })

  it('app-only: nothing about plans when none is actionable', () => {
    const { view } = renderFolded({ status: 'up-to-date' }, null)

    expect(screen.getByRole('button', { name: 'Up to date' })).toBeTruthy()
    expect(view.container.querySelector('[data-atum-update-plans]')).toBeNull()
  })

  it('combined: Atum’s own update wins the pill, and its one Restart says in one line that the plans ride along', async () => {
    const { bridge, view } = renderFolded({ status: 'downloaded', downloadedVersion: '1.1.0' }, 'failed', true)

    expect(view.container.querySelectorAll('button')).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: 'Update ready — restart to install' }))
    const dialog = screen.getByRole('dialog')

    expect(within(dialog).getByText('Your AI plans will also update.')).toBeTruthy()
    expect(within(dialog).queryByRole('button', { name: 'Open AI plans' })).toBeNull()
    await act(async () => {fireEvent.click(within(dialog).getByRole('button', { name: 'Restart' }))})
    expect(bridge.restart).toHaveBeenCalledExactlyOnceWith('1.1.0')
  })

  it('combined while Atum checks or downloads: the plan state waits its turn', () => {
    renderFolded({ status: 'downloading', downloadPercent: 40 }, 'available')

    expect(screen.queryByRole('button', { name: 'AI plan update available' })).toBeNull()
  })
})

describe('disk-space download failure surfaces localized requirement and keeps one-click retry', () => {
  const stagedDiskMessage =
    'Electron updater failed to download the update on channel latest. Error: Staged swap ineligible: disk (needs 5.1 GB free)'

  it.each([
    ['en', 'This update needs 5.1 GB free. Free up space, then try again.'],
    ['vi', 'Bản cập nhật này cần 5.1 GB trống. Hãy giải phóng dung lượng rồi thử lại.'],
    ['ja', 'この更新には 5.1 GB の空き容量が必要です。空き容量を増やして再試行してください。'],
    ['zh', '此更新需要 5.1 GB 可用空间。请释放空间后重试。'],
    ['zh-hant', '此更新需要 5.1 GB 可用空間。請釋放空間後再試一次。']
  ] as const)('surfaces %s disk-space tooltip and retries via downloadUpdate on click', async (locale, expected) => {
    const bridge = {
      checkUpdates: vi.fn(async () => true),
      downloadUpdate: vi.fn(async () => true),
      restart: vi.fn(async () => true),
      cancelRestart: vi.fn(async () => true)
    }

    render(
      <SidebarUpdatePill
        bridge={bridge}
        locale={locale}
        openReleaseHistory={vi.fn()}
        state={state({
          status: 'available',
          availableVersion: '1.1.0',
          errorContext: 'download',
          canRetry: true,
          message: stagedDiskMessage
        })}
      />
    )

    const button = screen.getByRole('button', { name: expected })
    expect(button.getAttribute('data-atum-update-glyph')).toBe('error')
    expect(screen.getByRole('status').textContent).toBe(expected)

    await act(async () => {fireEvent.click(button)})
    expect(bridge.downloadUpdate).toHaveBeenCalledOnce()
    expect(bridge.checkUpdates).not.toHaveBeenCalled()
  })

  it('falls back to generic disk-space copy when no GB figure is present, including status=error', async () => {
    const { bridge } = renderPill({
      status: 'error',
      errorContext: 'download',
      canRetry: true,
      message: 'Electron updater failed to download the update on channel latest. Error [ENOSPC]: ENOSPC: no space left on device'
    })

    const expected = 'Not enough free disk space to download this update. Free up space, then try again.'
    const button = screen.getByRole('button', { name: expected })
    expect(button.getAttribute('data-atum-update-glyph')).toBe('error')
    expect(screen.getByRole('status').textContent).toBe(expected)

    await act(async () => {fireEvent.click(button)})
    expect(bridge.checkUpdates).toHaveBeenCalledOnce()
  })

  it('keeps generic Try again for non-disk download errors', () => {
    renderPill({
      status: 'available',
      availableVersion: '1.1.0',
      errorContext: 'download',
      canRetry: true,
      message: 'Electron updater failed to download the update on channel latest. Error: Signature verification failed.'
    })

    const button = screen.getByRole('button', { name: 'Try again' })
    expect(button.getAttribute('data-atum-update-glyph')).toBe('error')
  })
})

describe('self-healing Restart dialog reactivity (REQ-DESKTOP-UPDATER-RESTART-P0-01)', () => {
  it('shows Preparing / Downloading progress with Later cancel across ready -> preparing -> downloading -> ready -> restarting, never flashing red error or disabled Restart', async () => {
    let finishRestart!: (ok: boolean) => void
    const { bridge, update } = renderPill()

    bridge.restart.mockImplementationOnce(() => new Promise<boolean>(resolve => {finishRestart = resolve}))

    fireEvent.click(screen.getByRole('button', { name: 'Update ready — restart to install' }))
    const dialog = screen.getByRole('dialog')

    fireEvent.click(within(dialog).getByRole('button', { name: 'Restart' }))
    expect(within(dialog).getByRole('status').textContent).toContain('Restarting Atum…')

    // Staged dir vanished -> self-healing transitions to preparing (100%)
    await act(async () => {
      update({ status: 'downloading', availableVersion: '1.1.0', downloadedVersion: null, downloadPercent: 100 })
    })
    expect(within(dialog).getByRole('status').textContent).toContain('Preparing update…')
    expect(within(dialog).queryByText('The update could not restart Atum. Please try again.')).toBeNull()
    expect(within(dialog).queryByRole('button', { name: 'Restart' })).toBeNull()
    expect(within(dialog).getByRole('button', { name: 'Later' })).toBeTruthy()

    // Local archive missing -> falls back to fresh download with live percent
    await act(async () => {
      update({ status: 'downloading', availableVersion: '1.1.0', downloadedVersion: null, downloadPercent: 42 })
    })
    expect(within(dialog).getByRole('status').textContent).toContain('Downloading update… 42%')
    expect(within(dialog).queryByText('The update could not restart Atum. Please try again.')).toBeNull()

    // Verification passes -> returns to downloaded, still restarting automatically!
    await act(async () => {
      update({ status: 'downloaded', availableVersion: '1.1.0', downloadedVersion: '1.1.0', downloadPercent: 100 })
    })
    expect(within(dialog).getByRole('status').textContent).toContain('Restarting Atum…')
    expect(within(dialog).queryByText('The update could not restart Atum. Please try again.')).toBeNull()

    await act(async () => {finishRestart(true)})
    expect(bridge.restart).toHaveBeenCalledExactlyOnceWith('1.1.0')
  })

  it('cancels self-healing cleanly when user clicks Later with no error flash', async () => {
    let finishRestart!: (ok: boolean) => void
    const { bridge, update } = renderPill()

    bridge.restart.mockImplementationOnce(() => new Promise<boolean>(resolve => {finishRestart = resolve}))
    fireEvent.click(screen.getByRole('button', { name: 'Update ready — restart to install' }))
    const dialog = screen.getByRole('dialog')

    fireEvent.click(within(dialog).getByRole('button', { name: 'Restart' }))
    await act(async () => {
      update({ status: 'downloading', availableVersion: '1.1.0', downloadedVersion: null, downloadPercent: 100 })
    })
    await act(async () => {fireEvent.click(within(dialog).getByRole('button', { name: 'Later' }))})
    expect(bridge.cancelRestart).toHaveBeenCalledOnce()

    await act(async () => {finishRestart(false)})
    expect(screen.queryByRole('dialog')).toBeNull()
    await act(async () => {
      update({ status: 'downloaded', availableVersion: '1.1.0', downloadedVersion: '1.1.0', downloadPercent: 100 })
    })
    expect(screen.getByRole('button').getAttribute('aria-label')).toBe('Update ready — restart to install')
  })

  it('clears stale failure text on transition to downloading/ready and never leaves [Restart] disabled when a newer version finishes', async () => {
    const { bridge, update } = renderPill()

    bridge.restart.mockResolvedValueOnce(false)
    fireEvent.click(screen.getByRole('button', { name: 'Update ready — restart to install' }))
    const dialog = screen.getByRole('dialog')

    await act(async () => {fireEvent.click(within(dialog).getByRole('button', { name: 'Restart' }))})
    expect(within(dialog).getByRole('status').textContent).toBe('The update could not restart Atum. Please try again.')

    // Transition to preparing/downloading clears stale error.
    await act(async () => {
      update({ status: 'downloading', availableVersion: '1.2.0', downloadedVersion: null, downloadPercent: 100 })
    })
    expect(within(dialog).queryByText('The update could not restart Atum. Please try again.')).toBeNull()

    // Newer version finishes downloading -> [Restart] is enabled and targets the synced version!
    await act(async () => {
      update({ status: 'downloaded', availableVersion: '1.2.0', downloadedVersion: '1.2.0', downloadPercent: 100 })
    })
    const restartButton = within(dialog).getByRole('button', { name: 'Restart' }) as HTMLButtonElement

    expect(restartButton.disabled).toBe(false)
    expect(within(dialog).queryByText('The update could not restart Atum. Please try again.')).toBeNull()
    await act(async () => {fireEvent.click(restartButton)})
    expect(bridge.restart).toHaveBeenLastCalledWith('1.2.0')
  })

  it('Later cancels a queued dialog retry even when its download succeeds afterward', async () => {
    const { bridge, update } = renderPill()
    let finish!: (ok: boolean) => void

    bridge.downloadUpdate.mockImplementationOnce(() => new Promise(resolve => {finish = resolve}))
    fireEvent.click(screen.getByRole('button', { name: 'Update ready — restart to install' }))
    const dialog = within(screen.getByRole('dialog'))

    update({ status: 'available', availableVersion: '1.1.0', errorContext: 'download', message: 'offline' })
    fireEvent.click(dialog.getByRole('button', { name: 'Try again' }))
    update({ status: 'downloading', availableVersion: '1.1.0', downloadPercent: 30 })
    fireEvent.click(dialog.getByRole('button', { name: 'Later' }))
    update({ status: 'downloaded', downloadedVersion: '1.1.0' })
    await act(async () => {finish(true)})
    expect(bridge.restart).not.toHaveBeenCalled()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('offers an enabled Try again action (never a dead disabled Restart) when self-healing hits a genuine download/verification error', async () => {
    let finishRestart!: (ok: boolean) => void
    const { bridge, update } = renderPill()

    bridge.restart.mockImplementationOnce(() => new Promise<boolean>(resolve => {finishRestart = resolve}))
    fireEvent.click(screen.getByRole('button', { name: 'Update ready — restart to install' }))
    const dialog = screen.getByRole('dialog')

    fireEvent.click(within(dialog).getByRole('button', { name: 'Restart' }))
    await act(async () => {
      update({
        status: 'available',
        availableVersion: '1.1.0',
        downloadedVersion: null,
        errorContext: 'download',
        canRetry: true,
        message: 'The verified update changed before restart.'
      })
    })
    await act(async () => {finishRestart(false)})

    expect(within(dialog).getByRole('status').textContent).toBe('The downloaded update could not be verified.')
    expect(within(dialog).queryByRole('button', { name: 'Restart' })).toBeNull()
    const retryButton = within(dialog).getByRole('button', { name: 'Try again' }) as HTMLButtonElement

    expect(retryButton.disabled).toBe(false)
    await act(async () => {fireEvent.click(retryButton)})
    expect(bridge.downloadUpdate).toHaveBeenCalledOnce()
  })
})
