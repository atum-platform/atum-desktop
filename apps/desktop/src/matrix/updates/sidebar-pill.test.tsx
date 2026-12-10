import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import { createInitialDesktopUpdateState } from '../../../vendor/t3-updates/apps/desktop/src/updates/updateMachine'
import type { DesktopUpdateState } from '../../../vendor/t3-updates/packages/contracts/src/desktopUpdates'

import { SidebarUpdatePill } from './sidebar-pill'

function state(overrides: Partial<DesktopUpdateState> = {}): DesktopUpdateState {
  const initial = createInitialDesktopUpdateState('1.0.0', {
    hostArch: 'arm64', appArch: 'arm64', runningUnderArm64Translation: false
  }, 'latest')

  return { ...initial, enabled: true, ...overrides }
}

function renderPill(overrides: Partial<DesktopUpdateState> = { status: 'downloaded', downloadedVersion: '1.1.0' }) {
  const bridge = {
    checkUpdates: vi.fn(async () => true), downloadUpdate: vi.fn(async () => true), restart: vi.fn(async () => true)
  }

  const view = render(<SidebarUpdatePill
    bridge={bridge}
    busy={false}
    locale="en"
    openReleaseHistory={vi.fn()}
    state={state(overrides)}
  />)

  return { bridge, view }
}

it('confirms the expected version before asking the bridge to restart', async () => {
  const { bridge } = renderPill()
  fireEvent.click(screen.getByRole('button', { name: 'Update ready — restart to install' }))
  fireEvent.click(screen.getByRole('button', { name: 'Later' }))
  expect(bridge.restart).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Update ready — restart to install' }))
  await act(async () => {fireEvent.click(screen.getByRole('button', { name: 'Restart' }))})
  expect(bridge.restart).toHaveBeenCalledExactlyOnceWith('1.1.0')
})

it('allows postponement throughout the five-second countdown, from the dialog', async () => {
  vi.useFakeTimers()

  try {
    const { bridge } = renderPill()
    fireEvent.click(screen.getByRole('button', { name: 'Update ready — restart to install' }))
    const dialog = screen.getByRole('dialog')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Update everything' }))
    expect(within(dialog).getByRole('status').textContent).toBe('Restarting in 5s')
    await act(async () => {await vi.advanceTimersByTimeAsync(4000)})
    expect(bridge.restart).not.toHaveBeenCalled()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Later' }))
    await act(async () => {await vi.advanceTimersByTimeAsync(2000)})
    expect(bridge.restart).not.toHaveBeenCalled()
  } finally {
    vi.useRealTimers()
  }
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
  expect(buttons[0].getAttribute('aria-label')).toBe('The update didn’t finish. Please try again.')
  // The internal reason stays in main.log; the screen-reader status uses the same plain words.
  expect(screen.getByRole('status').textContent).toBe('The update didn’t finish. Please try again.')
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

  // If restart is refused, the error is shown inside the dialog so the user can retry or dismiss.
  await act(async () => {resolveRestart(false)})
  expect(within(dialog).getByRole('status').textContent).toContain('Finish current work to restart.')
  expect(within(dialog).getByRole('button', { name: 'Restart' })).toBeTruthy()
})

describe('background AI plan updates folded into the one pill (REQ-PROVIDER-AUTO-UPDATE-01)', () => {
  function renderFolded(overrides: Partial<DesktopUpdateState>, plans: 'failed' | 'available' | 'updating' | null, plansQueued = false) {
    const bridge = {
      checkUpdates: vi.fn(async () => true), downloadUpdate: vi.fn(async () => true), restart: vi.fn(async () => true)
    }
    const openAiPlans = vi.fn()
    const view = render(<SidebarUpdatePill
      bridge={bridge}
      busy={false}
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

  it('combined: Atum’s own update wins the pill, and its restart dialog notes the plans and links to them', () => {
    const { openAiPlans, view } = renderFolded({ status: 'downloaded', downloadedVersion: '1.1.0' }, 'failed', true)

    expect(view.container.querySelectorAll('button')).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: 'Update ready — restart to install' }))
    const dialog = screen.getByRole('dialog')

    expect(within(dialog).getByText('Your AI plans will also update.')).toBeTruthy()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Open AI plans' }))
    expect(openAiPlans).toHaveBeenCalledOnce()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('combined while Atum checks or downloads: the plan state waits its turn', () => {
    renderFolded({ status: 'downloading', downloadPercent: 40 }, 'available')

    expect(screen.queryByRole('button', { name: 'AI plan update available' })).toBeNull()
  })
})
