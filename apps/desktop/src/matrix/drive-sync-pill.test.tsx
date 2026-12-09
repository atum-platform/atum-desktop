// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { I18nProvider, type Locale } from '@/i18n'

import type { MatrixDriveBridge, MatrixDriveView } from '../../shared/matrix-drive'

import { MatrixDriveSyncPill, MatrixDriveSyncSettings, matrixSyncPillLabel } from './drive-sync-pill'
import { type MatrixSyncPillInput, matrixSyncPillInputFromDrive, matrixSyncPillState } from './drive-sync-pill-state'

const NOW = Date.UTC(2026, 11, 9, 12)

// The popover measures its anchor.
vi.stubGlobal(
  'ResizeObserver',
  class {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
)

afterEach(() => {
  cleanup()
})

function view(overrides: Partial<MatrixDriveView> = {}): MatrixDriveView {
  return { state: 'ready', revision: 1, rows: [], canGoBack: false, truncated: false, ...overrides }
}

describe('matrixSyncPillState', () => {
  const everything: MatrixSyncPillInput = {
    loaded: true,
    offline: true,
    pausedLowDisk: true,
    googleDenied: true,
    conflictCount: 2,
    deleteSafety: true,
    cleanupFailed: true,
    error: true,
    syncing: true,
    paused: true,
    notConnected: true,
    healthy: true,
    skipped: 3
  }

  it('follows the fixed priority, highest first', () => {
    const steps: Array<[keyof MatrixSyncPillInput, string, string | undefined]> = [
      ['offline', 'offline', 'refresh'],
      ['pausedLowDisk', 'pausedLowDisk', 'manageStorage'],
      ['googleDenied', 'needsAttention', 'reconnectGoogle'],
      ['conflictCount', 'needsAttention', 'openDriveFolder'],
      ['deleteSafety', 'needsAttention', 'openDriveFolder'],
      ['cleanupFailed', 'needsAttention', 'retryCleanup'],
      ['error', 'needsAttention', 'retry'],
      ['syncing', 'syncing', 'refresh'],
      ['paused', 'paused', undefined],
      ['notConnected', 'notConnected', undefined],
      ['skipped', 'synced', 'refresh']
    ]

    const input: MatrixSyncPillInput = { ...everything }

    for (const [fact, tone, action] of steps) {
      const state = matrixSyncPillState(input)

      expect([fact, state.tone, state.action]).toEqual([fact, tone, action])
      delete input[fact]
    }

    // Atum Drive alone is healthy: Synced, without claiming memory is up to date too.
    expect(matrixSyncPillState(input)).toEqual({ tone: 'synced', action: 'refresh' })
    expect(matrixSyncPillState({ ...input, sources: [{ source: 'chatMemory', state: 'ready' }] }).detail).toEqual({
      key: 'syncPill.detail.synced'
    })
    // Without positive evidence of health, never Synced.
    delete input.healthy
    expect(matrixSyncPillState(input)).toEqual({
      tone: 'needsAttention',
      detail: { key: 'syncPill.detail.statusUnavailable' },
      action: 'refresh'
    })
  })

  it('explains each attention reason with its own closed line', () => {
    expect(matrixSyncPillState({ loaded: true, googleDenied: true }).detail).toEqual({
      key: 'syncPill.detail.googleReconnect'
    })
    expect(matrixSyncPillState({ loaded: true, conflictCount: 1 }).detail).toEqual({
      key: 'syncPill.detail.conflictsOne'
    })
    expect(matrixSyncPillState({ loaded: true, conflictCount: 4 }).detail).toEqual({
      key: 'syncPill.detail.conflictsMany',
      count: 4
    })
    expect(matrixSyncPillState({ loaded: true, deleteSafety: true }).detail).toEqual({
      key: 'syncPill.detail.safetyPause'
    })
    expect(matrixSyncPillState({ loaded: true, error: true }).detail).toEqual({ key: 'syncPill.detail.needsAttention' })
  })

  it('stays synced while Google Drive waits on a limit or the network, and notes too-large files', () => {
    expect(matrixSyncPillState({ loaded: true, healthy: true, googleRateLimited: true })).toMatchObject({
      tone: 'synced',
      detail: { key: 'syncPill.detail.googleRateLimited' }
    })
    expect(matrixSyncPillState({ loaded: true, healthy: true, googleOffline: true }).detail).toEqual({
      key: 'syncPill.detail.googleOffline'
    })
    expect(matrixSyncPillState({ loaded: true, healthy: true, skipped: 1 }).detail).toEqual({
      key: 'syncPill.detail.partialTooLargeOne'
    })
    expect(matrixSyncPillState({ loaded: true, healthy: true, skipped: 5 }).detail).toEqual({
      key: 'syncPill.detail.partialTooLargeMany',
      count: 5
    })
  })

  it('checks before the first answer, and says when the status could not be read', () => {
    expect(matrixSyncPillState({ loaded: false })).toEqual({ tone: 'checking' })
    expect(matrixSyncPillState({ loaded: true, unavailable: true })).toEqual({
      tone: 'needsAttention',
      detail: { key: 'syncPill.detail.statusUnavailable' },
      action: 'refresh'
    })
  })
})

describe('matrixSyncPillInputFromDrive', () => {
  it('reads the closed Drive facts the window already has', () => {
    expect(matrixSyncPillInputFromDrive(null)).toEqual({ loaded: false })
    expect(matrixSyncPillState(matrixSyncPillInputFromDrive(view({ state: 'offline' }))).tone).toBe('offline')
    expect(
      matrixSyncPillState(matrixSyncPillInputFromDrive(view({ issues: [{ id: 'full', code: 'drive_full' }] }))).tone
    ).toBe('pausedLowDisk')
    expect(
      matrixSyncPillState(
        matrixSyncPillInputFromDrive(view({ quota: { total: 10, used: 10, remaining: 0, state: 'exceeded' } }))
      ).tone
    ).toBe('pausedLowDisk')
    expect(
      matrixSyncPillState(matrixSyncPillInputFromDrive(view({ issues: [{ id: 'c', code: 'conflicts', count: 3 }] })))
    ).toMatchObject({ tone: 'needsAttention', detail: { key: 'syncPill.detail.conflictsMany', count: 3 } })
    expect(matrixSyncPillState(matrixSyncPillInputFromDrive(view({ state: 'reauthenticate' }))).action).toBe('retry')
    expect(matrixSyncPillState(matrixSyncPillInputFromDrive(view({ state: 'syncing' }))).tone).toBe('syncing')
    expect(matrixSyncPillInputFromDrive(view({ lastSyncAt: NOW }))).toMatchObject({
      loaded: true,
      lastSyncAt: NOW,
      sources: [{ source: 'atumDrive', state: 'ready' }]
    })
  })

  it('says Synced only for a ready Drive with current facts, never for paused, off or unavailable', () => {
    const pill = (overrides: Partial<MatrixDriveView>) =>
      matrixSyncPillState(matrixSyncPillInputFromDrive(view(overrides)))

    expect(pill({ state: 'ready' })).toEqual({ tone: 'synced', action: 'refresh' })
    expect(pill({ state: 'paused' })).toEqual({ tone: 'paused' })
    expect(pill({ state: 'disconnected' })).toEqual({ tone: 'notConnected' })
    expect(pill({ state: 'unavailable' })).toEqual({ tone: 'notConnected' })
    expect(pill({ state: 'ready', factsStale: true })).toMatchObject({
      tone: 'needsAttention',
      detail: { key: 'syncPill.detail.statusUnavailable' }
    })
    // Its Atum Drive row never says "Up to date" under that headline.
    expect(matrixSyncPillInputFromDrive(view({ state: 'ready', factsStale: true })).sources).toEqual([
      { source: 'atumDrive', state: 'attention' }
    ])
    expect(matrixSyncPillLabel('en', matrixSyncPillInputFromDrive(view({ state: 'paused' })), NOW)).toBe('Paused')
    expect(matrixSyncPillLabel('vi', matrixSyncPillInputFromDrive(view({ state: 'disconnected' })), NOW)).toBe(
      'Chưa kết nối'
    )
    expect(matrixSyncPillLabel('en', matrixSyncPillInputFromDrive(view({ state: 'unavailable' })), NOW)).not.toMatch(
      /Synced/
    )
  })

  it('retries a Drive that did not finish turning off by finishing the cleanup', () => {
    expect(matrixSyncPillState(matrixSyncPillInputFromDrive(view({ state: 'cleanup_failed' })))).toEqual({
      tone: 'needsAttention',
      detail: { key: 'syncPill.detail.needsAttention' },
      action: 'retryCleanup'
    })
  })

  it('never carries a file name or folder into the pill', () => {
    const input = matrixSyncPillInputFromDrive(
      view({
        rootLocation: '~/Private/Taxes',
        rows: [{ id: 'r', name: 'secret-plan.pdf', kind: 'file', size: 1, modifiedAt: 1, syncStatus: 'conflict' }],
        issues: [{ id: 'c', code: 'conflicts', count: 1 }]
      })
    )

    expect(JSON.stringify(input)).not.toMatch(/secret-plan|Taxes|Private/)
  })
})

function renderPill(props: Parameters<typeof MatrixDriveSyncPill>[0], locale: Locale = 'en') {
  return render(
    <I18nProvider configClient={null} initialLocale={locale}>
      <MatrixDriveSyncPill now={NOW} {...props} />
    </I18nProvider>
  )
}

describe('MatrixDriveSyncPill', () => {
  it('names its state for assistive tech and explains it in the popover with one quick action', async () => {
    const refresh = vi.fn()
    const openSettings = vi.fn()
    renderPill({
      input: {
        loaded: true,
        healthy: true,
        lastSyncAt: NOW - 5 * 60_000,
        sources: [
          { source: 'atumDrive', state: 'ready', count: 12 },
          { source: 'chatMemory', state: 'ready' }
        ]
      },
      onAction: { refresh },
      onOpenSettings: openSettings
    })

    const pill = screen.getByRole('button', { name: 'Atum Drive and memory sync status: Synced · 5m ago' })
    expect(pill.textContent).toBe('Synced · 5m ago')
    fireEvent.click(pill)

    const popover = await screen.findByRole('dialog')
    expect(within(popover).getByText('Drive and memory sync')).toBeTruthy()
    expect(within(popover).getByText('Your Atum Drive files and searchable memory are up to date.')).toBeTruthy()
    expect(within(popover).getByText('Last synced 5m ago')).toBeTruthy()
    expect(within(popover).getByText('12 files ready')).toBeTruthy()
    expect(within(popover).getByText('Chat memory')).toBeTruthy()

    fireEvent.click(within(popover).getByRole('button', { name: 'Refresh' }))
    expect(refresh).toHaveBeenCalledOnce()
    fireEvent.click(within(popover).getByRole('button', { name: 'Open Settings' }))
    expect(openSettings).toHaveBeenCalledOnce()
  })

  it.each([
    [{ loaded: true, conflictCount: 2 }, 'Needs attention', 'Open Atum Drive', 'openDriveFolder'],
    [{ loaded: true, pausedLowDisk: true }, 'Paused — low disk space', 'Manage storage', 'manageStorage'],
    [{ loaded: true, googleDenied: true }, 'Needs attention', 'Reconnect Google', 'reconnectGoogle'],
    [{ loaded: true, error: true }, 'Needs attention', 'Retry', 'retry'],
    [{ loaded: true, offline: true }, 'Offline', 'Refresh', 'refresh']
  ] as const)('offers the quick action for %o', async (input, label, action, handler) => {
    const run = vi.fn()
    renderPill({ input, onAction: { [handler]: run } })

    expect(screen.getByRole('button', { name: `Atum Drive and memory sync status: ${label}` })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /sync status/ }))
    fireEvent.click(await screen.findByRole('button', { name: action }))
    expect(run).toHaveBeenCalledOnce()
  })

  it('offers no action the surface cannot do, and shows Refreshing… while it reads again', async () => {
    const { unmount } = renderPill({ input: { loaded: true, googleDenied: true }, onAction: { refresh: vi.fn() } })
    fireEvent.click(screen.getByRole('button', { name: /sync status/ }))
    const popover = await screen.findByRole('dialog')
    expect(within(popover).queryByRole('button')).toBeNull()
    unmount()

    renderPill({ input: { loaded: true, healthy: true }, onAction: { refresh: vi.fn() }, refreshing: true })
    fireEvent.click(screen.getByRole('button', { name: /sync status/ }))
    const busy = await screen.findByRole<HTMLButtonElement>('button', { name: 'Refreshing…' })
    expect(busy.disabled).toBe(true)
  })

  it('says Checking… with nothing to press before the first answer', async () => {
    renderPill({ input: { loaded: false }, onAction: { refresh: vi.fn() } })
    expect(screen.getByRole('button', { name: 'Atum Drive and memory sync status: Checking…' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /sync status/ }))
    const popover = await screen.findByRole('dialog')
    expect(within(popover).queryByRole('button')).toBeNull()
    expect(within(popover).queryByText(/Last synced|Not synced yet/)).toBeNull()
  })

  it('speaks Vietnamese', async () => {
    renderPill({ input: { loaded: true, conflictCount: 1 }, onAction: { openDriveFolder: vi.fn() } }, 'vi')
    fireEvent.click(screen.getByRole('button', { name: 'Trạng thái đồng bộ Atum Drive và trí nhớ: Cần kiểm tra' }))
    expect(
      await screen.findByText(
        'Có 1 tệp bị xung đột đồng bộ. Mở thư mục Atum Drive để xem và giữ lại phiên bản bạn muốn.'
      )
    ).toBeTruthy()
    expect(screen.getByText('Chưa đồng bộ')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Mở Atum Drive' })).toBeTruthy()
  })

  it('labels the synced pill without a time when Drive has never finished a sync', () => {
    expect(matrixSyncPillLabel('en', { loaded: true, healthy: true }, NOW)).toBe('Synced')
    expect(matrixSyncPillLabel('ja', { loaded: true, syncing: true }, NOW)).toBe('同期中')
  })
})

function driveBridge(read: () => Promise<MatrixDriveView>) {
  let listener: ((view: MatrixDriveView) => void) | undefined

  const bridge = {
    read: vi.fn(read),
    connect: vi.fn(async () => view({ revision: 9 })),
    disconnect: vi.fn(async () => view({ state: 'disconnected', revision: 10 })),
    reveal: vi.fn(async () => {}),
    subscribe: vi.fn((next: (view: MatrixDriveView) => void) => {
      listener = next

      return () => {
        listener = undefined
      }
    })
  } as unknown as MatrixDriveBridge &
    Record<'read' | 'connect' | 'disconnect' | 'reveal' | 'subscribe', ReturnType<typeof vi.fn>>

  return { bridge, push: (next: MatrixDriveView) => listener?.(next) }
}

describe('MatrixDriveSyncSettings', () => {
  it('reads once when the row opens, then follows the Drive view the app pushes, with no timers', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'setTimeout'] })

    try {
      const { bridge, push } = driveBridge(async () => view({ state: 'syncing', revision: 2 }))
      render(
        <I18nProvider configClient={null} initialLocale="en">
          <MatrixDriveSyncSettings bridge={bridge} />
        </I18nProvider>
      )

      expect(screen.getByText('Atum Drive & memory')).toBeTruthy()
      expect(screen.getByText('Keeps your files and searchable memory ready across devices.')).toBeTruthy()
      expect(screen.getByRole('button', { name: /sync status: Checking…/ })).toBeTruthy()
      await act(async () => {})
      expect(screen.getByRole('button', { name: /sync status: Syncing/ })).toBeTruthy()

      act(() => push(view({ state: 'offline', revision: 3 })))
      expect(screen.getByRole('button', { name: /sync status: Offline/ })).toBeTruthy()
      expect(vi.getTimerCount()).toBe(0)
      expect(bridge.read).toHaveBeenCalledOnce()
    } finally {
      vi.useRealTimers()
    }
  })

  it('says a failed first read plainly and reads again only on Refresh', async () => {
    const reads = [Promise.reject(new Error('private detail')), Promise.resolve(view({ revision: 4 }))]
    const { bridge } = driveBridge(() => reads.shift()!)
    render(
      <I18nProvider configClient={null} initialLocale="en">
        <MatrixDriveSyncSettings bridge={bridge} />
      </I18nProvider>
    )

    fireEvent.click(await screen.findByRole('button', { name: /sync status: Needs attention/ }))
    expect(await screen.findByText('Couldn’t check sync status right now. Try refreshing.')).toBeTruthy()
    expect(screen.queryByText(/private detail/)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }))
    await waitFor(() => expect(bridge.read).toHaveBeenCalledTimes(2))
    expect(await screen.findByRole('button', { name: /sync status: Synced/ })).toBeTruthy()
  })

  it('finishes turning Drive off on Retry after a failed cleanup, and never turns it back on', async () => {
    const { bridge } = driveBridge(async () => view({ state: 'cleanup_failed', revision: 2 }))
    render(
      <I18nProvider configClient={null} initialLocale="en">
        <MatrixDriveSyncSettings bridge={bridge} />
      </I18nProvider>
    )

    fireEvent.click(await screen.findByRole('button', { name: /sync status: Needs attention/ }))
    fireEvent.click(await screen.findByRole('button', { name: 'Retry' }))
    await waitFor(() => expect(bridge.disconnect).toHaveBeenCalledOnce())
    expect(bridge.connect).not.toHaveBeenCalled()
  })

  it('draws nothing in a build without Drive', () => {
    const { container } = render(
      <I18nProvider configClient={null} initialLocale="en">
        <MatrixDriveSyncSettings bridge={undefined} />
      </I18nProvider>
    )

    expect(container.querySelector('[data-matrix-drive-sync-settings]')).toBeNull()
  })
})
