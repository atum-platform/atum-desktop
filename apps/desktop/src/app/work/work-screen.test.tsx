import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { AtumWindowControlsSurface } from '@/app/atum/shell-surface'
import { I18nProvider, type Locale } from '@/i18n'
import { $matrixSettingsRequest, $workSettingsTrip, endWorkSettingsTrip, startWorkSettingsTrip } from '@/matrix/settings-requests'
import { AppViewOverlayHold } from '@/store/use-app-view-overlay'

import type { MatrixWorkBridge, MatrixWorkProjection, WorkHostSettingsTarget, WorkSettingsTripEnded } from '../../../shared/matrix-work'

import { $workActive, connectWorkBridge, resetWorkStoreForTests, setWorkActive } from './store'
import { WorkScreen } from './work-screen'

beforeEach(() => {
  resetWorkStoreForTests()
  window.localStorage.clear()
})

afterEach(() => {
  cleanup()
})

function bridge(): MatrixWorkBridge & { [K in keyof MatrixWorkBridge]: ReturnType<typeof vi.fn> } {
  return {
    getSurfaceMode: vi.fn(async () => null),
    setSurfaceMode: vi.fn(async () => {}),
    onSurfaceModeChanged: vi.fn(() => () => {}),
    runCommand: vi.fn(async () => true),
    read: vi.fn(async () => null),
    open: vi.fn(async () => {}),
    retry: vi.fn(async () => {}),
    openPlanConnect: vi.fn(async () => {}),
    readPlanConsent: vi.fn(async () => ({ state: 'off' as const, agents: [], eligible: [], macs: [], alsoWhenScheduled: false })),
    setPlanConsent: vi.fn(async () => ({ state: 'off' as const, agents: [], eligible: [], macs: [], alsoWhenScheduled: false })),
    revokePlanConsent: vi.fn(async () => ({ state: 'off' as const, agents: [], eligible: [], macs: [], alsoWhenScheduled: false })),
    setWork: vi.fn(async () => {}),
    subscribe: vi.fn(() => () => {})
  }
}

const READY: MatrixWorkProjection = { view: 'ready', protons: 'ok' }

const NAMES: Record<string, string> = { '@luna:example.invalid': 'Luna', '@nova:example.invalid': 'Nova' }

function show(
  projection: Partial<MatrixWorkProjection> = {},
  options: { locale?: Locale; work?: ReturnType<typeof bridge>; onAddProtons?: () => void } = {}
) {
  const work = options.work ?? bridge()
  const onAddProtons = options.onAddProtons ?? vi.fn()

  const element = (next: Partial<MatrixWorkProjection>, overlay = false, active = true) => (
    <I18nProvider configClient={null} initialLocale={options.locale ?? 'en'}>
      <WorkScreen
        active={active}
        bridge={work}
        onAddProtons={onAddProtons}
        projection={{ ...READY, ...next }}
      />
      {overlay && <div role="dialog"><AppViewOverlayHold />Account</div>}
    </I18nProvider>
  )

  const rendered = render(element(projection))

  return {
    work,
    onAddProtons,
    host: () => rendered.container.querySelector('[data-atum-work-host]')!,
    rerender: (next: Partial<MatrixWorkProjection>, overlay?: boolean, active?: boolean) =>
      rendered.rerender(element({ ...projection, ...next }, overlay, active))
  }
}

describe('WorkScreen: the owner view', () => {
  it('starts Work on demand and mounts the requested guest before pairing completes', () => {
    const { host, rerender, work } = show({ view: 'starting' })

    expect(screen.getByRole('status').textContent).toContain('Opening Work…')
    expect(work.open).toHaveBeenCalledOnce()
    const guest = { src: 'about:blank#mount', partition: 'persist:atum-work-test' }
    rerender({ guest })
    const embedded = host().querySelector('webview')
    expect(embedded?.getAttribute('src')).toBe(guest.src)
    expect(embedded?.getAttribute('partition')).toBe(guest.partition)
    rerender({ guest, view: 'ready' })
    expect(host().querySelector('webview')).toBe(embedded)
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('keeps the guest mounted and visible under shell overlays and preserves it across destinations', () => {
    const guest = { src: 'about:blank#mount', partition: 'persist:atum-work-test' }
    const { host, rerender, work } = show({ guest })
    const embedded = host().querySelector('webview')!
    const section = host().closest('section')!
    const visible = () => !section.hasAttribute('inert') && !embedded.classList.contains('invisible')

    rerender({}, true)
    expect(screen.getByRole('dialog')).toBeTruthy()
    expect(host().querySelector('webview')).toBe(embedded)
    expect(visible()).toBe(true)
    rerender({}, false, false)
    expect(section.hasAttribute('inert')).toBe(true)
    rerender({})
    expect(host().querySelector('webview')).toBe(embedded)
    expect(visible()).toBe(true)
    expect(work.open).not.toHaveBeenCalled()
  })

  it('says it could not open, in one line, and tries again on request', async () => {
    const { work } = show({ view: 'unavailable' })

    expect(screen.getByText('Work couldn’t open just now.')).toBeTruthy()
    expect(work.open).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await waitFor(() => expect(work.retry).toHaveBeenCalledTimes(1))
  })

  it('shows Work off quietly and paints nothing', () => {
    const { work } = show({ view: 'off' })

    expect(screen.getByText('Work is off on this Mac.')).toBeTruthy()
    expect(work.open).not.toHaveBeenCalled()
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull()
  })

  it('offers Add Protons only on an empty balance, and only once the view is there', () => {
    const { onAddProtons, rerender } = show({ protons: 'empty' })

    fireEvent.click(screen.getByRole('button', { name: 'Add Protons' }))
    expect(onAddProtons).toHaveBeenCalledTimes(1)
    rerender({ protons: 'ok' })
    expect(screen.queryByRole('button', { name: 'Add Protons' })).toBeNull()
    rerender({ protons: 'empty', view: 'starting' })
    expect(screen.queryByRole('button', { name: 'Add Protons' })).toBeNull()
  })

  it('re-reads on window focus so Add Protons leaves after a top-up', () => {
    const { work } = show()

    act(() => void window.dispatchEvent(new Event('focus')))
    expect(work.read).toHaveBeenCalledTimes(1)
  })
})

describe('WorkScreen: the title band (spec §1.4, §8.2)', () => {
  it('keeps the page name in B and puts Work · Code in C before the panel toggle, switches the open project, and puts the switch back when the view refuses', async () => {
    const work = bridge()
    let report: ((snapshot: { projectId: string; mode: 'work' | 'code' } | null) => void) | undefined

    work.getSurfaceMode.mockResolvedValue({ projectId: 'p1', mode: 'work' })
    work.onSurfaceModeChanged.mockImplementation(listener => {
      report = listener

      return () => {}
    })
    show({}, { work })

    const code = await screen.findByRole('button', { name: 'Code' })

    // Layout r1 B and C: the switch sits in the band's right cluster, where every screen with modes wears it.
    // Owner 2026-12-01: the switch already says Work, so with no thread named the page's name is for assistive tech.
    const heading = screen.getByRole('heading', { name: 'Work' })
    expect(heading.className).toContain('sr-only')
    const header = heading.closest('[data-atum-main-header]')!
    const right = header.lastElementChild!
    expect(right.contains(screen.getByRole('group', { name: 'Mode' }))).toBe(true)
    expect(heading.compareDocumentPosition(screen.getByRole('group', { name: 'Mode' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Work' }).getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(code)
    expect(work.setSurfaceMode).toHaveBeenCalledWith('p1', 'code')
    expect(code.getAttribute('aria-pressed')).toBe('true')

    work.setSurfaceMode.mockRejectedValueOnce(new Error('work_mode_not_saved'))
    fireEvent.click(screen.getByRole('button', { name: 'Work' }))
    await waitFor(() => expect(code.getAttribute('aria-pressed')).toBe('true'))

    // A project with no mode to switch (nothing open) shows no switch at all.
    act(() => report?.(null))
    expect(screen.queryByRole('group', { name: 'Mode' })).toBeNull()
    expect(screen.getByRole('heading', { name: 'Work' }).className).toContain('sr-only')
  })

  // Owner 2026-12-01: the view's "No project / Untitled" line moves up into the title bar, where "Work" was.
  it('names the open thread as project / thread in B once the view reports it', async () => {
    const work = Object.assign(bridge(), {
      getSidebar: vi.fn(async () => ({ open: true, edge: 280, thread: { title: 'Untitled', repo: 'No project' } })),
      onSidebarChanged: vi.fn(() => () => {})
    })

    show({}, { work })

    const heading = await screen.findByRole('heading', { name: 'No project / Untitled' })
    expect(heading.className).not.toContain('sr-only')
    expect(screen.queryByRole('heading', { name: 'Work' })).toBeNull()
  })

  // REQ-DESKTOP-SHELL-POLISH-ISOLATION-01 (owner 2026-12-10): "No project / New thread" showed twice in Code mode,
  // in the band and in the view's own header. The view drops its breadcrumb only in Work mode (atum-work
  // `hostNamesThread`) and keeps it, with its thread actions, in Code mode, so the band names the thread only
  // outside Code mode, and follows the switch at once.
  it('names the thread in B only while the view is not in Code mode, where the view’s own breadcrumb is the title', async () => {
    let report: ((snapshot: { projectId: string; mode: 'work' | 'code' } | null) => void) | undefined

    const work = Object.assign(bridge(), {
      getSidebar: vi.fn(async () => ({ open: true, edge: 280, thread: { title: 'New thread', repo: 'No project' } })),
      onSidebarChanged: vi.fn(() => () => {})
    })

    work.getSurfaceMode.mockResolvedValue({ projectId: 'p1', mode: 'code' })
    work.onSurfaceModeChanged.mockImplementation(listener => {
      report = listener

      return () => {}
    })
    show({}, { work })

    const code = await screen.findByRole('button', { name: 'Code' })
    await waitFor(() => expect(code.getAttribute('aria-pressed')).toBe('true'))
    await waitFor(() => expect(work.getSidebar).toHaveBeenCalled())
    expect(screen.queryByRole('heading', { name: 'No project / New thread' })).toBeNull()
    expect(screen.getByRole('heading', { name: 'Work' }).className).toContain('sr-only')

    // The switch to Work names it at once (optimistic), as the view drops its own breadcrumb.
    fireEvent.click(screen.getByRole('button', { name: 'Work' }))
    expect(work.setSurfaceMode).toHaveBeenCalledWith('p1', 'work')
    expect((await screen.findByRole('heading', { name: 'No project / New thread' })).className).not.toContain('sr-only')

    // The view reporting Code again (another project, or its own settings) hands the title back to the view.
    act(() => report?.({ projectId: 'p2', mode: 'code' }))
    expect(screen.queryByRole('heading', { name: 'No project / New thread' })).toBeNull()

    // No project open (no mode to report): the view names it in Work mode, so the band keeps the name.
    act(() => report?.(null))
    expect(await screen.findByRole('heading', { name: 'No project / New thread' })).toBeTruthy()
  })

  // Owner 2026-12-01 round 2: the Atum mark and name stay at the left as on every screen, and the thread's name
  // starts over the thread's card, as Chats names the agent over its main card. The leading cluster spans the
  // view's list by the list's reported edge (the shared left-panel rule in styles.css); the name follows it.
  it('keeps the Atum mark in the leading cluster and names the thread after it, by the list edge', async () => {
    const work = Object.assign(bridge(), {
      getSidebar: vi.fn(async () => ({ open: true, edge: 280, thread: { title: 'Untitled', repo: 'No project' } })),
      onSidebarChanged: vi.fn(() => () => {})
    })

    render(
      <I18nProvider configClient={null} initialLocale="en">
        <WorkScreen
          active
          bridge={work}
          leadsRow
          onAddProtons={vi.fn()}
          projection={READY}
          windowControls={<AtumWindowControlsSurface onToggleSidebar={() => {}} reserveLights sidebarLabel="Hide sidebar" />}
        />
      </I18nProvider>
    )

    const heading = await screen.findByRole('heading', { name: 'No project / Untitled' })
    const header = heading.closest('[data-atum-main-header]')!
    const leading = header.firstElementChild!
    expect(leading.querySelector('[data-atum-titlebar-mark]')?.textContent).toBe('Atum')
    expect(leading.contains(heading)).toBe(false)
    expect(leading.nextElementSibling!.contains(heading)).toBe(true)

    const section = heading.closest<HTMLElement>('[data-atum-work]')!
    expect(section.hasAttribute('data-atum-work-roster')).toBe(true)
    expect(section.style.getPropertyValue('--atum-work-roster-edge')).toBe('280px')
  })

  // Owner 2026-11-28: the band's plus opened the same menu as the view list's own plus. New lives on
  // the list (and the home composer), so the band keeps history, the title, the mode and the panel.
  it('draws no plus in the title band, before or after the view is ready', () => {
    const work = bridge()
    const { rerender } = show({ view: 'starting' }, { work })

    expect(screen.queryByRole('button', { name: 'New…' })).toBeNull()
    rerender({ view: 'ready' })
    expect(screen.queryByRole('button', { name: 'New…' })).toBeNull()
    expect(screen.getByRole('heading', { name: 'Work' })).toBeTruthy()
    expect(work.runCommand).not.toHaveBeenCalled()
  })
})

describe('Work page Google write card', () => {
  afterEach(() => {
    delete (window as { atumMatrix?: unknown }).atumMatrix
  })

  it('shows a Work request above the view for the account on screen, and nothing without an account', async () => {
    const { googleWorkEntry, GOOGLE_WORK_OWNER } = await import('../../../shared/matrix-google-write-proposal.test-support')
    const { parseMatrixGoogleWorkProposalList } = await import('../../../shared/matrix-google-write-proposal')
    const entry = await googleWorkEntry()

    const writeProposals = vi.fn(async () => ({
      state: 'ok' as const,
      proposals: [],
      work: parseMatrixGoogleWorkProposalList({ proposals: [entry] }) ?? [],
      owner: GOOGLE_WORK_OWNER
    }))

    ;(window as { atumMatrix?: unknown }).atumMatrix = { googleConnections: { writeProposals, writeProposalAction: vi.fn() } }

    const work = bridge()

    const page = (owner?: string) => (
      <I18nProvider configClient={null} initialLocale="en">
        <WorkScreen active bridge={work} onAddProtons={vi.fn()} owner={owner} projection={READY} />
      </I18nProvider>
    )

    const view = render(page(GOOGLE_WORK_OWNER))
    const region = await screen.findByRole('region', { name: 'Send this email?' })
    const host = view.container.querySelector('[data-atum-work-host]')!

    // Above the host, never inside it: main paints the view natively over the host region.
    expect(host.contains(region)).toBe(false)
    expect(region.compareDocumentPosition(host) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()

    view.rerender(page(undefined))
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Send this email?' })).toBeNull())
  })
})

describe('WorkScreen: a Settings trip into Work’s own pages (mockup st-11)', () => {
  const guest = { src: 'about:blank#mount', partition: 'persist:atum-work-test' }

  beforeEach(() => {
    endWorkSettingsTrip()
    $matrixSettingsRequest.set(null)
  })

  const back = () => screen.queryByRole('button', { name: 'Back to Work settings' })

  it('shows Back only once the view is on its Settings page; Back returns to Settings › Work over the chat it left', () => {
    const work = { ...bridge(), leaveSettings: vi.fn(async () => true) }
    setWorkActive(true)
    startWorkSettingsTrip(false)
    const { host, rerender } = show({ guest }, { work })
    const embedded = host().querySelector('webview')!

    // The view has not routed yet: nothing to go back from.
    expect(back()).toBeNull()
    rerender({ guest, settingsRoute: true })
    expect(back()?.textContent).toBe('Work settings')
    // The view moves down under the Back; it is the same element, so nothing reloads or signs in again.
    expect(host().querySelector('webview')).toBe(embedded)

    fireEvent.click(back()!)
    expect(work.leaveSettings).toHaveBeenCalledOnce()
    expect($workActive.get()).toBe(false)
    expect($matrixSettingsRequest.get()?.pane).toBe('work')
    expect($workSettingsTrip.get()).toBeNull()
  })

  it('keeps Work on screen when the trip started from Work itself', () => {
    const work = { ...bridge(), leaveSettings: vi.fn(async () => true) }
    setWorkActive(true)
    startWorkSettingsTrip(true)
    show({ guest, settingsRoute: true }, { work })

    fireEvent.click(back()!)
    expect($workActive.get()).toBe(true)
    expect($matrixSettingsRequest.get()?.pane).toBe('work')
  })

  it('ends the trip when the person leaves Work’s Settings pages in the view, or leaves Work', () => {
    const work = { ...bridge(), leaveSettings: vi.fn(async () => true) }
    startWorkSettingsTrip(false)
    const { rerender } = show({ guest, settingsRoute: true }, { work })

    rerender({ guest, settingsRoute: undefined })
    expect($workSettingsTrip.get()).toBeNull()
    expect(back()).toBeNull()

    startWorkSettingsTrip(false)
    rerender({ guest, settingsRoute: true })
    expect(back()).not.toBeNull()
    rerender({ guest, settingsRoute: true }, false, false)
    expect($workSettingsTrip.get()).toBeNull()
    expect(work.leaveSettings).not.toHaveBeenCalled()
  })

  it('drops the trip when the view goes away (offline, crashed, Work turned off)', () => {
    for (const view of ['unavailable', 'off'] as const) {
      startWorkSettingsTrip(false)
      const { rerender } = show({ guest, settingsRoute: true })

      rerender({ view })
      expect($workSettingsTrip.get()).toBeNull()
      expect(back()).toBeNull()
      cleanup()
    }
  })
})

describe('WorkScreen: one frame and one exit for Work’s own pages (REQ-SETTINGS-STREAMLINE-01 S2)', () => {
  const guest = { src: 'about:blank#mount', partition: 'persist:atum-work-test' }

  function requestBridge() {
    const ended: ((event: WorkSettingsTripEnded) => void)[] = []
    const gear: ((target: WorkHostSettingsTarget) => void)[] = []

    const work = {
      ...bridge(),
      leaveSettings: vi.fn(async () => true),
      closeSettings: vi.fn(async () => 'closing' as const),
      cancelSettingsTrip: vi.fn(async () => true),
      onSettingsTripEnded: vi.fn((listener: (event: WorkSettingsTripEnded) => void) => {
        ended.push(listener)

        return () => void ended.splice(ended.indexOf(listener), 1)
      }),
      onHostSettingsRequested: vi.fn((listener: (target: WorkHostSettingsTarget) => void) => {
        gear.push(listener)

        return () => void gear.splice(gear.indexOf(listener), 1)
      })
    }

    return {
      work,
      end: (event: WorkSettingsTripEnded) => act(() => ended.forEach(listener => listener(event))),
      gear: (target: WorkHostSettingsTarget) => act(() => gear.forEach(listener => listener(target)))
    }
  }

  beforeEach(() => {
    endWorkSettingsTrip()
    $matrixSettingsRequest.set(null)
  })

  const frame = () => document.querySelector('[data-atum-work-preferences-frame]')
  const frameBack = () => document.querySelector<HTMLButtonElement>('[data-atum-work-frame-back]')

  it('S1: Work’s own gear opens Atum’s Settings › Work', () => {
    const { gear, work } = requestBridge()
    show({ guest }, { work })

    gear('work')
    expect($matrixSettingsRequest.get()?.pane).toBe('work')
  })

  it('draws the frame on any of Work’s Settings routes, however the person got there, and names where they are', () => {
    const { work } = requestBridge()
    const { host, rerender } = show({ guest, settingsExit: 'request' }, { work })

    expect(frame()).toBeNull()
    rerender({ guest, settingsExit: 'request', settingsRoute: true })
    expect(frame()?.textContent).toContain('Settings/Work/Work preferences')
    // No trip (opened from inside Work): Back just says Back.
    expect(frameBack()?.textContent).toBe('Back')
    expect(host().querySelector('webview')?.className).toContain('top-11')
    // The legacy Back is not drawn as well.
    expect(screen.queryByRole('button', { name: 'Back to Work settings' })).toBeNull()
  })

  it('Back asks the guest to close and restores Settings only on main’s `closed`, on the section the trip left', async () => {
    const { end, work } = requestBridge()
    setWorkActive(true)
    const serial = startWorkSettingsTrip(false, { pane: 'aiPlans' })
    show({ guest, settingsExit: 'request', settingsRoute: true }, { work })

    expect(frameBack()?.getAttribute('aria-label')).toBe('Back to Connections')
    expect(frame()?.textContent).toContain('Settings/Connections/Providers & models')
    fireEvent.click(frameBack()!)
    expect(work.closeSettings).toHaveBeenCalledOnce()
    expect(work.leaveSettings).not.toHaveBeenCalled()
    await waitFor(() => expect(work.closeSettings).toHaveReturned())
    // The guest is closing; nothing is restored until it has closed.
    expect($matrixSettingsRequest.get()).toBeNull()
    expect($workActive.get()).toBe(true)

    end({ serial: serial + 100, outcome: 'closed' })
    expect($workSettingsTrip.get()?.serial).toBe(serial)

    end({ serial, outcome: 'closed' })
    expect($workSettingsTrip.get()).toBeNull()
    expect($matrixSettingsRequest.get()?.pane).toBe('aiPlans')
    expect($workActive.get()).toBe(false)
  })

  it('left or cancelled restores nothing (an archived thread opened from a settings page)', () => {
    const { end, work } = requestBridge()
    setWorkActive(true)

    for (const outcome of ['left', 'cancelled'] as const) {
      const serial = startWorkSettingsTrip(false, { pane: 'work' })
      show({ guest, settingsExit: 'request', settingsRoute: true }, { work })
      end({ serial, outcome })
      expect($workSettingsTrip.get()).toBeNull()
      expect($matrixSettingsRequest.get()).toBeNull()
      expect($workActive.get()).toBe(true)
      cleanup()
    }
  })

  it('declined (an editor is open above the page): nothing closes, the Work view gets focus, and the frame stays', async () => {
    const { work } = requestBridge()
    work.closeSettings.mockResolvedValueOnce('declined' as never)
    setWorkActive(true)
    startWorkSettingsTrip(true, { pane: 'work' })
    const { host } = show({ guest, settingsExit: 'request', settingsRoute: true }, { work })
    const embedded = host().querySelector('webview') as HTMLElement
    const focus = vi.spyOn(embedded, 'focus')

    fireEvent.click(frameBack()!)
    await waitFor(() => expect(focus).toHaveBeenCalled())
    expect(frame()).not.toBeNull()
    expect($workSettingsTrip.get()).not.toBeNull()
    expect($matrixSettingsRequest.get()).toBeNull()
  })

  it('Escape while focus is in the frame is Back', () => {
    const { work } = requestBridge()
    show({ guest, settingsExit: 'request', settingsRoute: true }, { work })

    frameBack()!.focus()
    fireEvent.keyDown(frameBack()!, { key: 'Escape' })
    expect(work.closeSettings).toHaveBeenCalledOnce()
  })

  it('leaving Work through the rail cancels the trip in main by serial; back in Work, Back returns to the thread and the old sheet stays closed', async () => {
    const { work } = requestBridge()
    setWorkActive(true)
    const serial = startWorkSettingsTrip(false, { pane: 'aiPlans' })
    const { rerender } = show({ guest, settingsExit: 'request', settingsRoute: true }, { work })

    // The rail switches to Chats: the guest stays mounted behind it, still on its Settings page.
    rerender({ guest, settingsExit: 'request', settingsRoute: true }, false, false)
    expect(work.cancelSettingsTrip).toHaveBeenCalledExactlyOnceWith(serial)
    expect($workSettingsTrip.get()).toBeNull()

    // Back to Work, then Back: a close request with no trip; nothing reopens the Connections sheet.
    rerender({ guest, settingsExit: 'request', settingsRoute: true }, false, true)
    fireEvent.click(frameBack()!)
    expect(work.closeSettings).toHaveBeenCalledOnce()
    await waitFor(() => expect(work.closeSettings).toHaveReturned())
    expect($matrixSettingsRequest.get()).toBeNull()
  })

  it('Work 0.1.31 (legacy exit): no frame on an in-Work trigger, and the Atum-started trip keeps today’s Back', () => {
    const { work } = requestBridge()
    const { rerender } = show({ guest, settingsExit: 'legacy', settingsRoute: true }, { work })

    expect(frame()).toBeNull()
    expect(screen.queryByRole('button', { name: 'Back to Work settings' })).toBeNull()

    setWorkActive(true)
    act(() => void startWorkSettingsTrip(false))
    rerender({ guest, settingsExit: 'legacy', settingsRoute: true })
    fireEvent.click(screen.getByRole('button', { name: 'Back to Work settings' }))
    expect(work.leaveSettings).toHaveBeenCalledOnce()
    expect(work.closeSettings).not.toHaveBeenCalled()
    expect($matrixSettingsRequest.get()?.pane).toBe('work')
  })

  it('names Connections as the legacy provider manager’s Back destination', () => {
    const { work } = requestBridge()
    setWorkActive(true)
    act(() => void startWorkSettingsTrip(false, { pane: 'aiPlans' }))
    show({ guest, settingsExit: 'legacy', settingsRoute: true }, { work })

    fireEvent.click(screen.getByRole('button', { name: 'Back to Connections' }))
    expect(work.leaveSettings).toHaveBeenCalledOnce()
    expect($matrixSettingsRequest.get()?.pane).toBe('aiPlans')
  })

  it('Sol R1 P1-3: Work 0.1.31 Back on a trip with no Settings section (chat model picker) returns to Chat and opens no Settings sheet', () => {
    const { work } = requestBridge()
    setWorkActive(true)
    act(() => void startWorkSettingsTrip(false, { pane: null }))
    show({ guest, settingsExit: 'legacy', settingsRoute: true }, { work })

    fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    expect(work.leaveSettings).toHaveBeenCalledOnce()
    expect($workActive.get()).toBe(false)
    expect($matrixSettingsRequest.get()).toBeNull()
    expect($workSettingsTrip.get()).toBeNull()
  })

  it('Sol R1 P1-3: the same Back keeps Work on screen and opens nothing when the null-section trip started over Work', () => {
    const { work } = requestBridge()
    setWorkActive(true)
    act(() => void startWorkSettingsTrip(true, { pane: null }))
    show({ guest, settingsExit: 'legacy', settingsRoute: true }, { work })

    fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    expect($workActive.get()).toBe(true)
    expect($matrixSettingsRequest.get()).toBeNull()
  })

  it('Sol R1 P1-1: on a cold start the rail unmounts the Work screen before its guest exists, and the pending trip is still cancelled in main', () => {
    const { end, work } = requestBridge()
    const disconnect = connectWorkBridge(work)

    try {
      setWorkActive(true)
      const serial = startWorkSettingsTrip(false, { pane: 'aiPlans' })
      // No guest yet: the window draws the Work screen only while it is the rail's place.
      show({ view: 'starting' }, { work })
      cleanup()

      // The rail switches away; the Work screen is gone, so only the store sees Work go inactive.
      act(() => setWorkActive(false))
      expect(work.cancelSettingsTrip).toHaveBeenCalledExactlyOnceWith(serial)
      expect($workSettingsTrip.get()).toBeNull()

      // Main's late word changes nothing: no Providers trip restores the Connections sheet.
      end({ serial, outcome: 'cancelled' })
      expect($matrixSettingsRequest.get()).toBeNull()

      // Back in Work later: no trip, so no Back and nothing reopens.
      act(() => setWorkActive(true))
      show({ guest, settingsExit: 'request', settingsRoute: true }, { work })
      expect(frameBack()).not.toBeNull()
      expect($workSettingsTrip.get()).toBeNull()
      expect(work.cancelSettingsTrip).toHaveBeenCalledOnce()
    } finally {
      disconnect()
    }
  })
})
