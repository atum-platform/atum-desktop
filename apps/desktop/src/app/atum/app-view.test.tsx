import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { I18nProvider } from '@/i18n'
import { holdAppViewOverlay, overlapsAppView, resetAppViewOverlayForTests } from '@/store/app-view-overlay'

import { APP_VIEW_FALLBACK_GROUND, type AppViewBridge, type AppViewState } from '../../../shared/app-view/ipc'

import { AtumAppView, hostGround } from './app-view'

type Bridge = AppViewBridge

function fakeBridge(
  openResult: { viewId: string } | { error: string } = { viewId: 'view-1' },
  sequence: string[] = []
) {
  let listener: ((state: AppViewState) => void) | null = null
  const calls: Array<{ name: string; args: unknown[] }> = []

  const record =
    (name: string) =>
    (...args: unknown[]) => {
      calls.push({ name, args })

      return Promise.resolve({ ok: true as const })
    }

  const bridge: Bridge = {
    open: vi.fn(async input => {
      calls.push({ name: 'open', args: [input] })
      const next = sequence.shift()

      return next ? { viewId: next } : openResult
    }),
    setBounds: record('setBounds') as Bridge['setBounds'],
    setVisibility: record('setVisibility') as Bridge['setVisibility'],
    focus: record('focus') as Bridge['focus'],
    reload: record('reload') as Bridge['reload'],
    close: record('close') as Bridge['close'],
    onState: callback => {
      listener = callback

      return () => {
        listener = null
      }
    }
  }

  return { bridge, calls, emit: (state: AppViewState) => listener?.(state) }
}

beforeEach(() => {
  resetAppViewOverlayForTests()

  class RO {
    observe() {}
    disconnect() {}
  }
  vi.stubGlobal('ResizeObserver', RO)
  vi.stubGlobal('IntersectionObserver', undefined)
})

afterEach(() => {
  // Vitest's stack-ordered hooks run this before RTL's auto-cleanup. Unmount
  // while the bridge and observers still exist, even when an assertion fails.
  cleanup()
  vi.unstubAllGlobals()
  delete (window as unknown as { hermesDesktop?: unknown }).hermesDesktop
})

function mount(bridge: Bridge | null, props: Partial<Parameters<typeof AtumAppView>[0]> = {}) {
  ;(window as unknown as { hermesDesktop: { appView?: Bridge } }).hermesDesktop = bridge ? { appView: bridge } : {}

  return render(
    <I18nProvider configClient={null} initialLocale="en">
      <AtumAppView app="moon" routeId="readings" {...props} />
    </I18nProvider>
  )
}

describe('AtumAppView', () => {
  it('opens from {app, route_id}, reports bounds and visibility, and closes on unmount', async () => {
    const { bridge, calls } = fakeBridge()
    const view = mount(bridge)
    // Visibility is a layout effect; geometry is a later passive effect.
    await waitFor(() => expect(calls.some(call => call.name === 'setBounds')).toBe(true))
    expect(calls[0]).toEqual({ name: 'open', args: [{ app: 'moon', background: '#ffffff', fresh: true, route_id: 'readings', locale: 'en' }] })

    const bounds = calls.find(call => call.name === 'setBounds')!.args[0] as {
      viewId: string
      bounds: Record<string, number>
    }

    expect(bounds.viewId).toBe('view-1')
    expect(Object.keys(bounds.bounds).sort()).toEqual(['height', 'width', 'x', 'y'])
    expect(calls.find(call => call.name === 'setVisibility')!.args[0]).toEqual({
      viewId: 'view-1',
      visible: true,
      overlayActive: false
    })
    expect(JSON.stringify(calls)).not.toContain('http')
    view.unmount()
    expect(calls.at(-1)).toEqual({ name: 'close', args: ['view-1'] })
  })

  it('detaches while a renderer overlay is open and while hidden', async () => {
    const { bridge, calls } = fakeBridge()
    const view = mount(bridge)
    await waitFor(() => expect(calls.some(call => call.name === 'setVisibility')).toBe(true))
    let release: () => void = () => undefined
    act(() => {
      release = holdAppViewOverlay()
    })
    await waitFor(() =>
      expect(calls.at(-1)).toEqual({
        name: 'setVisibility',
        args: [{ viewId: 'view-1', visible: true, overlayActive: true }]
      })
    )
    act(() => release())
    await waitFor(() =>
      expect(calls.at(-1)).toEqual({
        name: 'setVisibility',
        args: [{ viewId: 'view-1', visible: true, overlayActive: false }]
      })
    )
    view.rerender(
      <I18nProvider configClient={null} initialLocale="en">
        <AtumAppView app="moon" hidden routeId="readings" />
      </I18nProvider>
    )
    await waitFor(() =>
      expect(calls.at(-1)).toEqual({
        name: 'setVisibility',
        args: [{ viewId: 'view-1', visible: false, overlayActive: false }]
      })
    )
  })

  it('keeps overlay geometry while detached but clears it when hidden or unmounted', async () => {
    let intersection = (_entries: Array<{ isIntersecting: boolean }>) => {}
    vi.stubGlobal('IntersectionObserver', class {
      constructor(callback: typeof intersection) { intersection = callback }
      observe() {}
      disconnect() {}
    })
    const rect = { height: 600, width: 500, x: 50, y: 60 }

    const measure = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      ...rect, bottom: 660, left: 50, right: 550, top: 60, toJSON: () => rect
    })

    const { bridge } = fakeBridge()

    let release = () => {}

    try {
      const view = mount(bridge)
      await waitFor(() => expect(overlapsAppView(rect)).toBe(true))
      await act(async () => { release = holdAppViewOverlay() })
      expect(overlapsAppView(rect)).toBe(true)
      await act(async () => { intersection([{ isIntersecting: false }]) })
      expect(overlapsAppView(rect)).toBe(false)
      await act(async () => { intersection([{ isIntersecting: true }]) })
      expect(overlapsAppView(rect)).toBe(true)
      view.rerender(
        <I18nProvider configClient={null} initialLocale="en">
          <AtumAppView app="moon" hidden routeId="readings" />
        </I18nProvider>
      )
      expect(overlapsAppView(rect)).toBe(false)
      view.rerender(
        <I18nProvider configClient={null} initialLocale="en">
          <AtumAppView app="moon" routeId="readings" />
        </I18nProvider>
      )
      await waitFor(() => expect(overlapsAppView(rect)).toBe(true))
      view.unmount()
      expect(overlapsAppView(rect)).toBe(false)
    } finally {
      act(() => release())
      measure.mockRestore()
    }
  })

  it('renders typed failure states from main and offers a retry only where a fresh launch is safe', async () => {
    const { bridge, calls, emit } = fakeBridge()
    mount(bridge)
    await waitFor(() => expect(calls.some(call => call.name === 'setVisibility')).toBe(true))
    expect(screen.getByRole('status').textContent).toBe('Opening…')
    act(() => emit({ viewId: 'view-1', status: 'error', error: 'security_failure' }))
    expect(screen.getByRole('alert').textContent).toContain('could not be verified')
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull()
    act(() => emit({ viewId: 'view-1', status: 'error', error: 'temporarily_unavailable', retryAfterMs: 2000 }))
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await waitFor(() => expect(calls.at(-1)).toEqual({ name: 'reload', args: ['view-1'] }))
    act(() => emit({ viewId: 'other', status: 'error', error: 'unlinked' }))
    expect(screen.queryByRole('alert')).toBeNull()
    act(() => emit({ viewId: 'view-1', status: 'ready' }))
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('a no-platform-link recovery returns to chat without offering Connect', async () => {
    const onConnect = vi.fn()
    const { bridge, emit, calls } = fakeBridge()
    mount(bridge, { onConnect, linkRecovery: { label: 'Back to chat', message: 'Link your account in chat to open this.' } })
    await waitFor(() => expect(calls.some(call => call.name === 'setBounds')).toBe(true))
    act(() => emit({ viewId: 'view-1', status: 'error', error: 'not_linked' }))
    expect(screen.queryByRole('button', { name: 'Connect' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Back to chat' }))
    expect(onConnect).toHaveBeenCalledOnce()
  })

  it('shows the connect state without any login navigation, and fails closed without a bridge', async () => {
    const onConnect = vi.fn()
    const { bridge, calls, emit } = fakeBridge()
    const connected = mount(bridge, { onConnect })
    await waitFor(() => expect(calls.some(call => call.name === 'setBounds')).toBe(true))
    act(() => emit({ viewId: 'view-1', status: 'error', error: 'unlinked' }))
    fireEvent.click(screen.getByRole('button', { name: 'Reconnect' }))
    expect(onConnect).toHaveBeenCalledTimes(1)
    connected.unmount()

    const refused = fakeBridge({ error: 'account_unavailable' })
    const view = mount(refused.bridge)
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('Sign in to Atum'))
    view.unmount()

    mount(null)
    expect(screen.getByRole('alert').textContent).toContain('Sign in to Atum')
  })

  it('uses an injected bridge, follows its identity, and contains an open rejection', async () => {
    const fallback = fakeBridge()
    const first = fakeBridge({ viewId: 'injected-1' })
    const second = fakeBridge({ viewId: 'injected-2' })
    const view = mount(fallback.bridge, { bridge: first.bridge })

    await waitFor(() => expect(first.calls.some(call => call.name === 'open')).toBe(true))
    expect(fallback.calls.some(call => call.name === 'open')).toBe(false)
    view.rerender(
      <I18nProvider configClient={null} initialLocale="en">
        <AtumAppView app="moon" bridge={second.bridge} routeId="readings" />
      </I18nProvider>
    )
    await waitFor(() => expect(first.calls).toContainEqual({ name: 'close', args: ['injected-1'] }))
    await waitFor(() => expect(second.calls.some(call => call.name === 'open')).toBe(true))
    view.unmount()

    const rejected = fakeBridge()
    rejected.bridge.open = vi.fn(async () => {
      throw new Error('offline')
    })
    mount(null, { bridge: rejected.bridge })
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('temporarily unavailable'))
  })
})

/**
 * A view is bound to the manifest it opened under, so when an app's declared
 * reach or version changes main answers `app_unavailable` for good. Reloading
 * that view can only repeat the refusal: recovery has to open a new one.
 */
it('recovers from a changed policy by opening a new view, not reloading the old one', async () => {
  const { bridge, calls, emit } = fakeBridge({ viewId: 'view-1' }, ['view-1', 'view-2'])
  mount(bridge)
  await waitFor(() => expect(calls.some(call => call.name === 'setVisibility')).toBe(true))

  act(() => emit({ viewId: 'view-1', status: 'error', error: 'app_unavailable' }))
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }))

  // Wait for the replacement view to be fully open, so its geometry effects
  // run inside the test rather than during teardown.
  await waitFor(() => expect(calls.filter(call => call.name === 'open')).toHaveLength(2))
  await waitFor(() =>
    expect(calls).toContainEqual({
      name: 'setBounds',
      args: [{ viewId: 'view-2', bounds: expect.any(Object) }]
    })
  )

  expect(calls.some(call => call.name === 'reload')).toBe(false)

  // The old view is closed before the replacement opens, and the replacement
  // reports its own geometry under its own id.
  const names = calls.map(call => call.name)
  const closeAt = names.indexOf('close')
  const secondOpenAt = names.indexOf('open', names.indexOf('open') + 1)

  expect(closeAt).toBeGreaterThan(-1)
  expect(secondOpenAt).toBeGreaterThan(closeAt)
  expect(calls.some(call => call.name === 'close' && call.args[0] === 'view-1')).toBe(true)
  expect(
    calls.some(call => call.name === 'setVisibility' && (call.args[0] as { viewId: string }).viewId === 'view-2')
  ).toBe(true)
})

it('follows geometry by events only: no polling timer while a view is open', async () => {
  const interval = vi.spyOn(window, 'setInterval')
  const bridge = {
    open: vi.fn(async () => ({ viewId: 'view-poll' })),
    setBounds: vi.fn(async () => ({ ok: true as const })),
    setVisibility: vi.fn(async () => ({ ok: true as const })),
    focus: vi.fn(async () => ({ ok: true as const })),
    reload: vi.fn(async () => ({ ok: true as const })),
    close: vi.fn(async () => ({ ok: true as const })),
    onState: () => () => {}
  }

  render(
    <I18nProvider configClient={null} initialLocale="en">
      <AtumAppView app="partner" background="#101010" bridge={bridge} routeId="home" />
    </I18nProvider>
  )
  await waitFor(() => expect(bridge.open).toHaveBeenCalledWith({ app: 'partner', route_id: 'home', background: '#101010', fresh: true, locale: 'en' }))
  await waitFor(() => expect(bridge.setVisibility).toHaveBeenCalled())
  // Testing Library's own `waitFor` polls at 50 ms; the view itself starts no timer.
  expect(interval.mock.calls.filter(([, ms]) => ms !== 50)).toEqual([])
  interval.mockRestore()
})

describe('Try again while the first open is still pending (Sol R1 P1 #1)', () => {
  function deferredBridge() {
    const pending: Array<(value: { viewId: string } | { error: string }) => void> = []
    const calls: Array<{ name: string; args: unknown[] }> = []

    const record = (name: string) => (...args: unknown[]) => {
      calls.push({ name, args })

      return Promise.resolve({ ok: true as const })
    }

    const bridge: Bridge = {
      open: vi.fn(input => {
        calls.push({ name: 'open', args: [input] })

        return new Promise<{ viewId: string } | { error: string }>(resolve => pending.push(resolve))
      }),
      setBounds: record('setBounds') as Bridge['setBounds'],
      setVisibility: record('setVisibility') as Bridge['setVisibility'],
      focus: record('focus') as Bridge['focus'],
      reload: record('reload') as Bridge['reload'],
      close: record('close') as Bridge['close'],
      onState: () => () => {}
    }

    return { bridge, calls, pending }
  }

  const flush = async () => {
    for (let index = 0; index < 10; index += 1) {
      await act(async () => {
        await Promise.resolve()
      })
    }
  }

  const tryAgainWhilePending = async (first: string, second: string) => {
    vi.useFakeTimers()
    const { bridge, calls, pending } = deferredBridge()
    mount(bridge, { panelPresentation: { failed: 'Failed', offline: 'Offline', slow: 'Still opening', retry: 'Try again' } })
    expect(pending).toHaveLength(1)
    act(() => {
      vi.advanceTimersByTime(8_000)
    })
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(pending).toHaveLength(2)
    // Both the initial mount and the retry ask main for a distinct opening, never a join of a departing/pending one.
    expect(calls.filter(call => call.name === 'open').map(call => (call.args[0] as { fresh?: boolean }).fresh)).toEqual([
      true,
      true
    ])
    // Both answers arrive, the superseded one first.
    pending[0]!({ viewId: first })
    pending[1]!({ viewId: second })
    await flush()
    vi.useRealTimers()

    return calls
  }

  it('never closes the view the retry adopted, even when main hands both callbacks the same id', async () => {
    const calls = await tryAgainWhilePending('view-same', 'view-same')

    expect(calls.some(call => call.name === 'close')).toBe(false)
    expect(
      calls.some(call => call.name === 'setVisibility' && (call.args[0] as { viewId: string }).viewId === 'view-same')
    ).toBe(true)
  })

  it('closes only the superseded view when the retry got its own', async () => {
    const calls = await tryAgainWhilePending('view-old', 'view-new')

    expect(calls.filter(call => call.name === 'close').map(call => call.args[0])).toEqual(['view-old'])
    expect(
      calls.some(call => call.name === 'setVisibility' && (call.args[0] as { viewId: string }).viewId === 'view-new')
    ).toBe(true)
  })
})

describe('first-paint ground (Sol R1 P1 #6a)', () => {
  it('skips a translucent card for the nearest opaque theme ground', () => {
    const node = document.createElement('div')
    node.style.backgroundColor = 'rgba(255, 255, 255, 0.06)'
    node.style.setProperty('--atum-bg', '#17181C')
    document.body.append(node)
    expect(hostGround(node)).toBe('#17181c')
    node.remove()
  })

  it("falls back to Atum's opaque light or dark ground when no token resolves", () => {
    const dark = document.createElement('div')
    dark.className = 'dark'
    const inner = document.createElement('div')
    inner.style.backgroundColor = 'rgba(255, 255, 255, 0.7)'
    dark.append(inner)
    document.body.append(dark)
    expect(hostGround(inner)).toBe(APP_VIEW_FALLBACK_GROUND.dark)
    dark.className = 'ak-light'
    expect(hostGround(inner)).toBe(APP_VIEW_FALLBACK_GROUND.light)
    dark.remove()
    expect(hostGround(null)).toMatch(/^#[0-9a-f]{6}$/)
  })

  it('always sends main an opaque ground when no look pack declares one', async () => {
    const { bridge } = fakeBridge()
    mount(bridge)
    await waitFor(() => expect(bridge.open).toHaveBeenCalled())
    const input = vi.mocked(bridge.open).mock.calls[0]![0]
    expect(input.background).toMatch(/^#[0-9a-f]{6}$/)
  })
})

describe('A4-S2D mounted container reuse and error preservation', () => {
  it('reuses the live viewId across routeId, startParam, and navigationRevision updates without calling close()', async () => {
    const { bridge, calls, emit } = fakeBridge({ viewId: 'view-reused' })

    const view = render(
      <I18nProvider configClient={null} initialLocale="en">
        <AtumAppView app="demo" bridge={bridge} navigationRevision={1} routeId="home" />
      </I18nProvider>
    )

    await waitFor(() => expect(calls.filter(c => c.name === 'open')).toHaveLength(1))
    act(() => emit({ viewId: 'view-reused', status: 'ready' }))

    // Route switch + start_param CTA keeps the component mounted and never closes the reused viewId.
    view.rerender(
      <I18nProvider configClient={null} initialLocale="en">
        <AtumAppView app="demo" bridge={bridge} navigationRevision={2} routeId="shop" startParam="cta_1" />
      </I18nProvider>
    )
    await waitFor(() => expect(calls.filter(c => c.name === 'open')).toHaveLength(2))
    expect(calls.some(c => c.name === 'close')).toBe(false)
    expect(calls.filter(c => c.name === 'open')[1]!.args[0]).toMatchObject({
      app: 'demo',
      route_id: 'shop',
      start_param: 'cta_1'
    })
    expect((calls.filter(c => c.name === 'open')[1]!.args[0] as { fresh?: boolean }).fresh).toBeUndefined()

    // Unmount closes the reused view immediately.
    view.unmount()
    expect(calls.filter(c => c.name === 'close')).toEqual([{ name: 'close', args: ['view-reused'] }])
  })

  it('closes the previous view only when main returns a distinct replacement viewId', async () => {
    const { bridge, calls } = fakeBridge({ viewId: 'view-2' }, ['view-1', 'view-2'])

    const view = render(
      <I18nProvider configClient={null} initialLocale="en">
        <AtumAppView app="demo" bridge={bridge} navigationRevision={1} routeId="home" />
      </I18nProvider>
    )

    await waitFor(() => expect(calls.filter(c => c.name === 'open')).toHaveLength(1))
    view.rerender(
      <I18nProvider configClient={null} initialLocale="en">
        <AtumAppView app="demo" bridge={bridge} navigationRevision={2} routeId="shop" />
      </I18nProvider>
    )
    await waitFor(() => expect(calls.filter(c => c.name === 'open')).toHaveLength(2))
    expect(calls.filter(c => c.name === 'close')).toEqual([{ name: 'close', args: ['view-1'] }])

    view.unmount()
    expect(calls.filter(c => c.name === 'close')).toEqual([
      { name: 'close', args: ['view-1'] },
      { name: 'close', args: ['view-2'] }
    ])
  })

  it('preserves a typed error refusal when a destroyed event arrives, and does not stick fresh: true on later route switches', async () => {
    const { bridge, calls, emit } = fakeBridge({ viewId: 'view-2' }, ['view-1', 'view-2', 'view-2'])

    const view = render(
      <I18nProvider configClient={null} initialLocale="en">
        <AtumAppView app="demo" bridge={bridge} navigationRevision={1} routeId="home" />
      </I18nProvider>
    )

    await waitFor(() => expect(calls.filter(c => c.name === 'open')).toHaveLength(1))
    act(() => emit({ viewId: 'view-1', status: 'error', error: 'app_unavailable' }))
    act(() => emit({ viewId: 'view-1', status: 'destroyed' }))
    expect(screen.getByRole('alert')).toBeTruthy()

    // Try again passes fresh: true once.
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await waitFor(() => expect(calls.filter(c => c.name === 'open')).toHaveLength(2))
    expect((calls.filter(c => c.name === 'open')[1]!.args[0] as { fresh?: boolean }).fresh).toBe(true)

    // Subsequent route switch must NOT send fresh: true and reuses view-2 without closing it.
    view.rerender(
      <I18nProvider configClient={null} initialLocale="en">
        <AtumAppView app="demo" bridge={bridge} navigationRevision={2} routeId="shop" />
      </I18nProvider>
    )
    await waitFor(() => expect(calls.filter(c => c.name === 'open')).toHaveLength(3))
    expect((calls.filter(c => c.name === 'open')[2]!.args[0] as { fresh?: boolean }).fresh).toBeUndefined()
    expect(calls.filter(c => c.name === 'close')).toEqual([{ name: 'close', args: ['view-1'] }])
    view.unmount()
  })

  it('destroys a panel view when hidden and reopens fresh on show, while obstructed detaches without closing (Sol R1 P1 #2)', async () => {
    const { bridge, calls } = fakeBridge({ viewId: 'view-2' }, ['view-1', 'view-2'])
    const panelCopy = { failed: 'Failed', offline: 'Offline' }

    const view = render(
      <I18nProvider configClient={null} initialLocale="en">
        <AtumAppView app="demo" bridge={bridge} panelPresentation={panelCopy} routeId="home" />
      </I18nProvider>
    )

    await waitFor(() => expect(calls.some(c => c.name === 'setVisibility')).toBe(true))

    // Obstructed (modal/drawer scrim) detaches via overlayActive without closing.
    view.rerender(
      <I18nProvider configClient={null} initialLocale="en">
        <AtumAppView app="demo" bridge={bridge} obstructed panelPresentation={panelCopy} routeId="home" />
      </I18nProvider>
    )
    await waitFor(() =>
      expect(calls.at(-1)).toEqual({
        name: 'setVisibility',
        args: [{ viewId: 'view-1', visible: true, overlayActive: true }]
      })
    )
    expect(calls.some(c => c.name === 'close')).toBe(false)

    // Hidden (panel closed) destroys immediately — zero parked views.
    view.rerender(
      <I18nProvider configClient={null} initialLocale="en">
        <AtumAppView app="demo" bridge={bridge} hidden panelPresentation={panelCopy} routeId="home" />
      </I18nProvider>
    )
    await waitFor(() => expect(calls.filter(c => c.name === 'close')).toEqual([{ name: 'close', args: ['view-1'] }]))

    // Reopening performs a fresh signed open().
    view.rerender(
      <I18nProvider configClient={null} initialLocale="en">
        <AtumAppView app="demo" bridge={bridge} panelPresentation={panelCopy} routeId="home" />
      </I18nProvider>
    )
    await waitFor(() => expect(calls.filter(c => c.name === 'open')).toHaveLength(2))
    expect((calls.filter(c => c.name === 'open')[1]!.args[0] as { fresh?: boolean }).fresh).toBe(true)
    view.unmount()
  })
})

describe('A4-S3 download notices', () => {
  const opened = async (props: Partial<Parameters<typeof AtumAppView>[0]> = {}) => {
    const fake = fakeBridge()
    const onNavigation = vi.fn()
    const view = mount(fake.bridge, { onNavigation, ...props })
    await waitFor(() => expect(fake.calls.some(call => call.name === 'setVisibility')).toBe(true))
    act(() => fake.emit({ viewId: 'view-1', status: 'ready', canGoBack: true, matchedRouteId: 'readings' }))
    onNavigation.mockClear()

    return { ...fake, onNavigation, view }
  }

  it('shows the existing download copy for each notice without touching lifecycle or navigation state', async () => {
    const { emit, onNavigation, view } = await opened()
    const container = view.container

    for (const [notice, copy] of [
      ['download_refused', 'Downloads aren’t available in this view.'],
      ['download_busy', 'Wait for your other downloads to finish first.'],
      ['download_failed', 'The download didn’t finish. Try again.']
    ] as const) {
      act(() => emit({ viewId: 'view-1', status: 'ready', notice }))
      expect(screen.getByRole('status').textContent).toContain(copy)
      expect(container.querySelector(`[data-atum-app-view-notice="${notice}"]`)).not.toBeNull()
    }

    expect(onNavigation).not.toHaveBeenCalled()
    expect(container.querySelector('[data-atum-app-view-state="ready"]')).not.toBeNull()
  })

  it('ignores a notice for another view and an unknown notice', async () => {
    const { emit, view } = await opened()
    const container = view.container

    act(() => emit({ viewId: 'view-2', status: 'ready', notice: 'download_refused' }))
    act(() => emit({ viewId: 'view-1', status: 'ready', notice: 'download_unknown' as never }))
    expect(container.querySelector('[data-atum-app-view-notice]')).toBeNull()
  })

  it('clears itself after a few seconds and can be dismissed', async () => {
    const { emit, view } = await opened()
    const container = view.container

    vi.useFakeTimers()

    try {
      act(() => emit({ viewId: 'view-1', status: 'ready', notice: 'download_busy' }))
      expect(container.querySelector('[data-atum-app-view-notice]')).not.toBeNull()
      act(() => {
        vi.advanceTimersByTime(5_999)
      })
      expect(container.querySelector('[data-atum-app-view-notice]')).not.toBeNull()
      act(() => {
        vi.advanceTimersByTime(1)
      })
      expect(container.querySelector('[data-atum-app-view-notice]')).toBeNull()

      act(() => emit({ viewId: 'view-1', status: 'ready', notice: 'download_failed' }))
      fireEvent.click(screen.getByRole('button', { name: 'Dismiss notification' }))
      expect(container.querySelector('[data-atum-app-view-notice]')).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })

  it('renders above the native view host, never inside it, and yields to a failure state', async () => {
    const { emit, view } = await opened()
    const container = view.container

    act(() => emit({ viewId: 'view-1', status: 'ready', notice: 'download_refused' }))
    const notice = container.querySelector('[data-atum-app-view-notice]')!
    const host = notice.nextElementSibling as HTMLElement
    expect(host.className).toContain('flex-1')
    expect(host.contains(notice)).toBe(false)

    act(() => emit({ viewId: 'view-1', status: 'error', error: 'load_failed' }))
    expect(container.querySelector('[data-atum-app-view-notice]')).toBeNull()
  })
})

describe('the panel’s own view (OR-EXT-6)', () => {
  const panel = (bridge: Bridge, props: Partial<Parameters<typeof AtumAppView>[0]> = {}) => (
    <I18nProvider configClient={null} initialLocale="en">
      <div data-app-bot-panel="demo" style={{ borderBottomLeftRadius: '14px' }}>
        <AtumAppView app="demo" bridge={bridge} panelPresentation={{ failed: 'Failed', offline: 'Offline' }} routeId="home" {...props} />
      </div>
    </I18nProvider>
  )

  const sized = (width: number) =>
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(() =>
      ({ left: width ? 600 : 0, top: width ? 90 : 0, width, height: width, right: 0, bottom: 0, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect)

  afterEach(() => { vi.restoreAllMocks() })

  it('sends the card’s corner radius with its bounds, and again when only the corner changes', async () => {
    const { bridge, calls } = fakeBridge()
    const bounds = () => calls.filter(call => call.name === 'setBounds').map(call => call.args[0])
    sized(500)
    const view = render(panel(bridge))
    await waitFor(() => expect(bounds()).toEqual([
      { viewId: 'view-1', bounds: { x: 600, y: 90, width: 500, height: 500 }, borderRadius: 14 }
    ]))

    view.container.setAttribute('data-atum-full-frame', 'true')
    act(() => { window.dispatchEvent(new Event('resize')) })
    expect(bounds().at(-1)).toMatchObject({ borderRadius: 0 })
    view.container.removeAttribute('data-atum-full-frame')
    view.container.querySelector<HTMLElement>('[data-app-bot-panel]')!.style.borderBottomLeftRadius = '0px'
    act(() => { window.dispatchEvent(new Event('resize')) })
    expect(bounds()).toHaveLength(2)
  })

  it('keeps main’s last real bounds while the root tab leaves the page no box', async () => {
    const { bridge, calls } = fakeBridge()
    const bounds = () => calls.filter(call => call.name === 'setBounds')
    sized(500)
    const view = render(panel(bridge))
    await waitFor(() => expect(bounds()).toHaveLength(1))

    sized(0)
    view.rerender(panel(bridge, { obstructed: true }))
    act(() => { window.dispatchEvent(new Event('resize')) })
    expect(bounds()).toHaveLength(1)
    expect(calls.at(-1)).toEqual({ name: 'setVisibility', args: [{ viewId: 'view-1', visible: true, overlayActive: true }] })

    sized(500)
    view.rerender(panel(bridge))
    expect(calls.at(-1)).toEqual({ name: 'setVisibility', args: [{ viewId: 'view-1', visible: true, overlayActive: false }] })
    expect(bounds()).toHaveLength(1)
    expect(calls.filter(call => call.name === 'open')).toHaveLength(1)
  })

  it('comes back for another page only after main was asked for that page', async () => {
    const { bridge, calls } = fakeBridge()
    const view = render(panel(bridge, { navigationRevision: 1 }))
    await waitFor(() => expect(calls.some(call => call.name === 'setVisibility')).toBe(true))
    view.rerender(panel(bridge, { navigationRevision: 1, obstructed: true }))
    const from = calls.length

    view.rerender(panel(bridge, { navigationRevision: 2, routeId: 'shop' }))
    const shown = () => calls.slice(from).findIndex(call =>
      call.name === 'setVisibility' && !(call.args[0] as { overlayActive: boolean }).overlayActive)
    await waitFor(() => expect(shown()).toBeGreaterThan(-1))
    expect(calls.slice(from).findIndex(call => call.name === 'open')).toBeLessThan(shown())
    expect(calls.slice(from).some(call => call.name === 'open')).toBe(true)
  })
})
