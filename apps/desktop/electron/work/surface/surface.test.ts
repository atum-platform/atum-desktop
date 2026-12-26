import { describe, expect, it, vi } from 'vitest'

import {
  MATRIX_WORK_IPC,
  type MatrixWorkGuest,
  type MatrixWorkProjection,
  WORK_SETTINGS_INSTANCES,
  WORK_STARTUP_PLAN_WAIT_MS,
  type WorkAccountConsentRecord,
  type WorkSettingsCloseAnswer,
  type WorkSettingsTripEnded
} from '../../../shared/matrix-work'
import type { WorkRelayEffort, WorkRelayPlan } from '../../../shared/matrix-work-relay'
import { WORK_LOCAL_PLANS } from '../../../shared/work-local-plans'
import { PLAN_PROVIDER_BY_INSTANCE } from '../plan-providers'
import type { OwnerViewPort } from '../session/pairing'
import type { OpenOwnerView } from '../session/session'
import type { WorkIncarnation } from '../sidecar/process'

import { registerMatrixWorkIpc } from './ipc'
import type { WorkConsentRecord, WorkSubscriptionState } from './plan-contract'
import { projectWorkConsent } from './projection'
import { createOwnerRelay } from './relay'
import { WorkSurface, type WorkSurfaceOptions, type WorkSurfaceParts } from './surface'

describe('Work consent projection', () => {
  const MAC = '00000000-0000-4000-8000-00000000a001'
  const OTHER = '00000000-0000-4000-8000-00000000a002'
  const GONE = '00000000-0000-4000-8000-00000000a003'
  const RIN = '00000000-0000-4000-8000-00000000b001'
  const LUNA = '00000000-0000-4000-8000-00000000b002'

  const record = {
    provider: 'codex' as const,
    state: 'off' as const,
    agents: [],
    devices: [],
    alsoWhenScheduled: false,
    revision: 0
  }

  it('an off record names nothing; this Mac comes first, then Macs with a connected plan', () => {
    const view = projectWorkConsent(
      {
        issuedAt: 1,
        consent: { ...record, alsoWhenScheduled: true, grantedAt: 5, revokedAt: 9 },
        facts: [
          { deviceServiceId: OTHER, provider: 'codex', status: 'connected', displayName: 'Studio Mac' },
          { deviceServiceId: GONE, provider: 'codex', status: 'stale' }
        ]
      },
      MAC,
      [RIN]
    )

    expect(view).toEqual({
      state: 'off',
      agents: [],
      eligible: [RIN],
      macs: [
        { id: MAC, thisMac: true, named: false },
        { id: OTHER, thisMac: false, named: false, name: 'Studio Mac' }
      ],
      alsoWhenScheduled: false,
      grantedAt: 5,
      revokedAt: 9
    })
  })

  it('an on record keeps what it names, even a Mac or assistant this read no longer lists', () => {
    const view = projectWorkConsent(
      {
        issuedAt: 1,
        consent: { ...record, state: 'on', agents: [LUNA], devices: [GONE], alsoWhenScheduled: true, revision: 3, grantedAt: 7 },
        facts: []
      },
      MAC,
      [RIN]
    )

    expect(view.agents).toEqual([LUNA])
    expect(view.eligible).toEqual([RIN, LUNA])
    expect(view.macs).toEqual([
      { id: MAC, thisMac: true, named: false },
      { id: GONE, thisMac: false, named: true }
    ])
    expect(view.alsoWhenScheduled).toBe(true)
  })
})

const INCARNATION = { id: 'i1', accountKey: 'acct', origin: 'http://127.0.0.1:1' } as WorkIncarnation

function harness(
  overrides: Partial<WorkSurfaceParts> = {},
  open?: () => Promise<OpenOwnerView>,
  prewarm?: Pick<WorkSurfaceOptions, 'canPrewarm' | 'bootstrapV2'>,
  viewOverrides?: Partial<OwnerViewPort>,
  surfaceOptions: Partial<WorkSurfaceOptions> = {}
) {
  const published: (MatrixWorkProjection | null)[] = []
  const closed: string[] = []
  const calls: string[] = []
  let views = 0

  const createView = async (_incarnation: WorkIncarnation, _signal: AbortSignal, publish: (guest: MatrixWorkGuest) => void) => {
    const id = ++views
    publish({ src: `about:blank#${id}`, partition: 'persist:atum-work-acct' })
    const onClosed: (() => void)[] = []

    const port = {
      close: () => {
        closed.push(`v${id}`)
        onClosed.splice(0).forEach(listener => listener())
      },
      onClosed: (listener: () => void) => void onClosed.push(listener),
      ...viewOverrides
    } as unknown as OwnerViewPort

    return port
  }

  const session = {
    openOwnerView: vi.fn(async (factory: (incarnation: WorkIncarnation) => Promise<OwnerViewPort>): Promise<OpenOwnerView> => {
      if (open) {
        return open()
      }

      const view = await factory(INCARNATION)

      return { state: 'paired', view, incarnation: INCARNATION }
    })
  }

  const enabledNow = { value: true }
  const parts: WorkSurfaceParts = { session, enabled: () => enabledNow.value, readAccess: async () => 'allowed', ...overrides }
  const log = vi.fn()

  const surface = new WorkSurface({
    createView,
    ...prewarm,
    runCommand: async command => {
      calls.push(`run:${command}`)

      return true
    },
    publish: value => void published.push(value),
    log,
    setWork: async on => {
      calls.push(`work:${on}`)
      enabledNow.value = on
    },
    ...surfaceOptions
  })

  return {
    surface,
    parts,
    session,
    published,
    closed,
    calls,
    log,
    last: () => published.at(-1),

  }
}

describe('WorkSurface', () => {
  it('has nothing to say before an account hands over its Work', async () => {
    const { surface } = harness()

    expect(await surface.read()).toBeNull()
  })

  it('starts the headless Work daemon immediately on attach without creating a hidden view until open()', async () => {
    vi.useFakeTimers()

    try {
      const startHeadless = vi.fn(async () => undefined)
      const { surface, parts, session } = harness({ startHeadless })
      surface.attach(parts)
      expect(startHeadless).not.toHaveBeenCalled()
      expect(session.openOwnerView).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(0)
      expect(startHeadless).toHaveBeenCalledTimes(1)
      // Heavy Electron WebContentsView stays lazy until the user opens the Work tab.
      expect(session.openOwnerView).not.toHaveBeenCalled()

      await surface.open()
      await surface.open()
      expect(session.openOwnerView).toHaveBeenCalledTimes(1)
      expect(surface.projection()?.guest?.src).toBe('about:blank#1')
      surface.attach(undefined)
    } finally {vi.useRealTimers()}
  })

  it('reverts cleanly to legacy hidden owner-view prewarm when bootstrapV2 is disabled', async () => {
    vi.useFakeTimers()

    try {
      const startHeadless = vi.fn(async () => undefined)
      const { surface, parts, session } = harness({ startHeadless }, undefined, { bootstrapV2: () => false })
      surface.attach(parts)
      await vi.advanceTimersByTimeAsync(0)
      expect(startHeadless).not.toHaveBeenCalled()
      expect(session.openOwnerView).toHaveBeenCalledTimes(1)
      expect(surface.projection()?.guest?.src).toBe('about:blank#1')
      surface.attach(undefined)
    } finally {vi.useRealTimers()}
  })

  it('starts headless Work immediately on first welcome without waiting for a load timer', async () => {
    vi.useFakeTimers()

    try {
      const startHeadless = vi.fn(async () => undefined)
      const { surface, parts, session } = harness({ startHeadless })
      surface.attach(parts)
      surface.startForFirstRun()
      expect(startHeadless).toHaveBeenCalledTimes(1)
      expect(session.openOwnerView).not.toHaveBeenCalled()
      surface.attach(undefined)
    } finally {vi.useRealTimers()}
  })

  it('keeps Work off and honors the update gate during a first welcome', () => {
    const off = harness({ enabled: () => false })
    const updating = harness({}, undefined, { canPrewarm: () => false })

    for (const { surface, parts, session } of [off, updating]) {
      surface.attach(parts)
      surface.startForFirstRun()
      expect(session.openOwnerView).not.toHaveBeenCalled()
      surface.attach(undefined)
    }
  })

  it('cancels pending warm-up on sign-out and Work off while waiting on canPrewarm', async () => {
    vi.useFakeTimers()

    try {
      let allow = false
      const startHeadless = vi.fn(async () => undefined)
      const { surface, parts, session } = harness({ startHeadless }, undefined, { canPrewarm: () => allow })
      surface.attach(parts)
      await vi.advanceTimersByTimeAsync(2_000)
      expect(startHeadless).not.toHaveBeenCalled()
      expect(session.openOwnerView).not.toHaveBeenCalled()
      surface.attach(undefined)
      allow = true
      await vi.advanceTimersByTimeAsync(10_000)
      expect(startHeadless).not.toHaveBeenCalled()
      allow = false
      surface.attach(parts)
      await vi.advanceTimersByTimeAsync(2_000)
      await surface.setWork(false)
      allow = true
      await vi.advanceTimersByTimeAsync(10_000)
      expect(startHeadless).not.toHaveBeenCalled()
    } finally {vi.useRealTimers()}
  })

  it('honors the planned-update gate until open() is explicitly invoked', async () => {
    vi.useFakeTimers()

    try {
      const startHeadless = vi.fn(async () => undefined)
      const { surface, parts, session } = harness({ startHeadless }, undefined, {
        canPrewarm: () => false
      })
      surface.attach(parts)
      await vi.advanceTimersByTimeAsync(60_000)
      expect(startHeadless).not.toHaveBeenCalled()
      expect(session.openOwnerView).not.toHaveBeenCalled()
      await surface.open()
      expect(session.openOwnerView).toHaveBeenCalledOnce()
      surface.attach(undefined)
    } finally {vi.useRealTimers()}
  })

  it('opens without waiting for the balance', async () => {
    const { surface, parts } = harness({
      readAccess: () => new Promise(() => {})
    })

    surface.attach(parts)
    await surface.open()
    expect(surface.projection()?.view).toBe('ready')
    surface.attach(undefined)
  })

  it('retries a cold Work process exit without publishing an unavailable catalog', async () => {
    const { surface, parts, published, session } = harness()
    const failedStart = new Error('work_start_failed')
    session.openOwnerView.mockRejectedValueOnce(failedStart)

    surface.attach(parts)
    try {
      await surface.open()
      expect(session.openOwnerView).toHaveBeenCalledTimes(2)
      expect(published.some(snapshot => snapshot?.view === 'unavailable')).toBe(false)
      expect(surface.projection()?.view).toBe('ready')
    } finally {
      surface.attach(undefined)
    }
  })

  it.each([
    ['work_listener_unavailable', 0, 2],
    ['work_update_rolled_back', 0, 1],
    ['work_desktop_control_unavailable', WORK_STARTUP_PLAN_WAIT_MS, 1]
  ])('uses a bounded cold-start retry for %s after %d ms', async (reason, elapsed, attempts) => {
    const { surface, parts, session } = harness()
    const now = Date.now()
    const clock = vi.spyOn(Date, 'now').mockReturnValue(now)
    session.openOwnerView.mockImplementation(async () => {
      clock.mockReturnValue(now + elapsed)
      throw new Error(reason)
    })

    surface.attach(parts)
    try {
      await surface.open()
      expect(session.openOwnerView).toHaveBeenCalledTimes(attempts)
      expect(surface.projection()?.view).toBe('unavailable')
    } finally {
      surface.attach(undefined)
      clock.mockRestore()
    }
  })

  it('cancels a cold-start retry when the account detaches', async () => {
    const { surface, parts, session } = harness()
    session.openOwnerView.mockRejectedValueOnce(new Error('work_desktop_control_unavailable'))

    surface.attach(parts)
    const opening = surface.open()
    await Promise.resolve()
    surface.attach(undefined)

    await opening
    expect(session.openOwnerView).toHaveBeenCalledOnce()
    expect(surface.projection()).toBeNull()
  })

  it('publishes one mount descriptor during pairing and keeps it when ready', async () => {
    const { last, parts, published, session, surface } = harness()

    surface.attach(parts)
    expect(last()).not.toHaveProperty('guest')
    await surface.open()
    await surface.open()
    expect(session.openOwnerView).toHaveBeenCalledOnce()
    const mounting = published.find(projection => projection?.guest)
    expect(mounting?.view).toBe('starting')
    expect(last()).toEqual({ view: 'ready', protons: 'ok', guest: mounting?.guest })
  })

  it('recovers a preloaded sidecar while its view is hidden', async () => {
    vi.useFakeTimers()

    try {
      let exit!: (unexpected: boolean) => void
      const unexpectedExit = new Promise<boolean>(resolve => { exit = resolve })
      const rig = harness()
      const incarnation = { ...INCARNATION, unexpectedExit }
      rig.session.openOwnerView.mockImplementationOnce(async factory => ({
        state: 'paired', incarnation, view: await factory(incarnation)
      }))
      rig.surface.attach(rig.parts)
      await vi.advanceTimersByTimeAsync(2000)
      expect(rig.session.openOwnerView).toHaveBeenCalledTimes(1)
      exit(true)
      await vi.advanceTimersByTimeAsync(1000)
      expect(rig.session.openOwnerView).toHaveBeenCalledTimes(2)
      expect(rig.surface.projection()?.guest?.src).toBe('about:blank#2')
      await rig.surface.open()
      expect(rig.session.openOwnerView).toHaveBeenCalledTimes(2)
      rig.surface.attach(undefined)
    } finally {vi.useRealTimers()}
  })

  it.each([false, true])('re-pairs once at one second after a sidecar exit (guest closes first: %s)', async guestClosesFirst => {
    vi.useFakeTimers()

    try {
      let exit!: (unexpected: boolean) => void
      const unexpectedExit = new Promise<boolean>(resolve => { exit = resolve })
      const rig = harness()
      rig.surface.attach(rig.parts)
      const delegateRecoveryToSurface = vi.fn()
      const first = { ...INCARNATION, unexpectedExit, delegateRecoveryToSurface }
      const replacement = { ...INCARNATION, id: 'replacement', delegateRecoveryToSurface: vi.fn() }
      let firstView!: OwnerViewPort
      rig.session.openOwnerView
        .mockImplementationOnce(async factory => {
          firstView = await factory(first)
          return { state: 'paired', incarnation: first, view: firstView }
        })
        .mockImplementationOnce(async factory => ({
          state: 'paired', incarnation: replacement, view: await factory(replacement)
        }))
      await rig.surface.open()
      expect(delegateRecoveryToSurface).toHaveBeenCalledOnce()
      if (guestClosesFirst) {firstView.close()}
      exit(true)
      await vi.advanceTimersByTimeAsync(999)
      expect(rig.session.openOwnerView).toHaveBeenCalledOnce()
      await vi.advanceTimersByTimeAsync(1)
      expect(rig.session.openOwnerView).toHaveBeenCalledTimes(2)
      expect(replacement.delegateRecoveryToSurface).toHaveBeenCalledOnce()
      expect(rig.surface.projection()).toMatchObject({ view: 'ready', guest: { src: 'about:blank#2' } })
      await vi.advanceTimersByTimeAsync(60_000)
      expect(rig.session.openOwnerView).toHaveBeenCalledTimes(2)
      rig.surface.attach(undefined)
    } finally {
      vi.useRealTimers()
    }
  })

  it('cancels a pending recovery when the Work account detaches', async () => {
    vi.useFakeTimers()

    try {
      let exit!: (unexpected: boolean) => void
      const unexpectedExit = new Promise<boolean>(resolve => { exit = resolve })
      const rig = harness()
      const incarnation = { ...INCARNATION, unexpectedExit }
      rig.session.openOwnerView.mockImplementationOnce(async factory => ({
        state: 'paired', incarnation, view: await factory(incarnation)
      }))
      rig.surface.attach(rig.parts)
      await rig.surface.open()
      exit(true)
      await vi.advanceTimersByTimeAsync(999)
      rig.surface.attach(undefined)
      await vi.advanceTimersByTimeAsync(60_000)
      expect(rig.session.openOwnerView).toHaveBeenCalledOnce()
      expect(rig.surface.projection()).toBeNull()
    } finally {vi.useRealTimers()}
  })

  it('keeps backing off when each reopened sidecar pairs and dies at once', async () => {
    vi.useFakeTimers()

    try {
      const rig = harness()
      rig.surface.attach(rig.parts)
      rig.session.openOwnerView.mockImplementation(async factory => {
        const incarnation = { ...INCARNATION, unexpectedExit: Promise.resolve(true) }

        return { state: 'paired', incarnation, view: await factory(incarnation) }
      })
      await rig.surface.open()
      // Crash-looping runs reopen after 1s, 2s, 4s: the delay grows instead of staying at 1s.
      await vi.advanceTimersByTimeAsync(1000)
      expect(rig.session.openOwnerView).toHaveBeenCalledTimes(2)
      await vi.advanceTimersByTimeAsync(1999)
      expect(rig.session.openOwnerView).toHaveBeenCalledTimes(2)
      await vi.advanceTimersByTimeAsync(1)
      expect(rig.session.openOwnerView).toHaveBeenCalledTimes(3)
      await vi.advanceTimersByTimeAsync(3999)
      expect(rig.session.openOwnerView).toHaveBeenCalledTimes(3)
      await vi.advanceTimersByTimeAsync(1)
      expect(rig.session.openOwnerView).toHaveBeenCalledTimes(4)
      rig.surface.attach(undefined)
    } finally {
      vi.useRealTimers()
    }
  })

  it('reopens after a dead sidecar when Retry is clicked', async () => {
    let exit!: (unexpected: boolean) => void
    const unexpectedExit = new Promise<boolean>(resolve => { exit = resolve })
    const rig = harness()
    rig.surface.attach(rig.parts)
    const incarnation = { ...INCARNATION, unexpectedExit }
    rig.session.openOwnerView.mockImplementationOnce(async factory => ({
      state: 'paired', incarnation, view: await factory(incarnation)
    }))
    await rig.surface.open()
    exit(true)
    await Promise.resolve()
    expect(rig.surface.projection()?.view).toBe('unavailable')
    await rig.surface.retry()
    expect(rig.session.openOwnerView).toHaveBeenCalledTimes(2)
    expect(rig.surface.projection()?.view).toBe('ready')
    rig.surface.attach(undefined)
  })

  it('says it could not open, and opens again on retry', async () => {
    let fail = true

    const { last, log, parts, session, surface } = harness({}, async () =>
      fail ? { state: 'failed', reason: 'timeout' } : { state: 'paired', view: { onClosed: () => {}, close: () => {} } as unknown as OwnerViewPort, incarnation: INCARNATION }
    )

    surface.attach(parts)
    await surface.open()
    expect(last()?.view).toBe('unavailable')
    expect(log).toHaveBeenCalledWith('[work-surface] view_failed timeout')

    await surface.open()
    expect(session.openOwnerView).toHaveBeenCalledTimes(1)

    fail = false
    await surface.retry()
    expect(session.openOwnerView).toHaveBeenCalledTimes(2)
    expect(last()?.view).toBe('ready')
  })

  it('opens again after the view goes away underneath it', async () => {
    const { closed, last, parts, session, surface } = harness()

    surface.attach(parts)
    await surface.open()
    surface.attach(parts)
    expect(closed).toEqual(['v1'])
    expect(last()?.view).toBe('starting')
    await surface.open()
    expect(session.openOwnerView).toHaveBeenCalledTimes(2)
  })

  it('a view that dies underneath the page says so and waits for "Try again"', async () => {
    const { last, parts, session, surface } = harness()

    surface.attach(parts)
    await surface.open()
    // the view's own close (a crash) reaches the surface as the port's onClosed
    const view = (await session.openOwnerView.mock.results[0]!.value).view as unknown as { close(): void }
    view.close()
    expect(last()?.view).toBe('unavailable')
    expect(session.openOwnerView).toHaveBeenCalledTimes(1)

    await surface.retry()
    expect(session.openOwnerView).toHaveBeenCalledTimes(2)
    expect(last()?.view).toBe('ready')
  })

  it('says whether Work’s providers have answered, and republishes when they do (owner 2026-11-29)', async () => {
    const ready = { value: false }
    const { last, parts, surface } = harness({ plansReady: () => ready.value })

    surface.attach(parts)
    await surface.open()
    expect(last()?.view).toBe('ready')
    expect(last()?.plansReady).toBe(false)

    ready.value = true
    surface.planStatusChanged()
    expect(last()?.plansReady).toBe(true)
  })

  it('starts nothing while Work is off on this Mac', async () => {
    const { last, parts, session, surface } = harness({ enabled: () => false })

    surface.attach(parts)
    await surface.open()
    expect(session.openOwnerView).not.toHaveBeenCalled()
    expect(last()?.view).toBe('off')
  })

  it('closes the old account’s view and forgets it on sign-out', async () => {
    const { closed, last, parts, surface } = harness()

    surface.attach(parts)
    await surface.open()
    surface.attach(undefined)
    expect(closed).toEqual(['v1'])
    expect(last()).toBeNull()
  })

  it('closes a view that finished opening for an account that has gone', async () => {
    let finish!: () => void
    const wait = new Promise<void>(resolve => (finish = resolve))
    const { closed, last, parts, surface } = harness()

    parts.session.openOwnerView = async factory => {
      const view = await factory(INCARNATION)
      await wait

      return { state: 'paired', view, incarnation: INCARNATION }
    }

    surface.attach(parts)
    const opening = surface.open()
    surface.attach(undefined)
    finish()
    await opening
    expect(closed.length).toBeGreaterThan(0)
    expect(last()).toBeNull()
  })

  it('refreshes the balance', async () => {
    let access: 'allowed' | 'empty' = 'empty'
    const { last, parts, surface } = harness({ readAccess: async () => access })

    surface.attach(parts)
    await surface.open()
    expect(last()?.protons).toBe('empty')
    access = 'allowed'
    expect((await surface.read())?.protons).toBe('ok')
  })

  it('Work off: the view leaves the window first, then the switch runs; Work on opens nothing until shown', async () => {
    const { calls, closed, last, published, surface, parts, session } = harness()

    surface.attach(parts)
    await surface.open()
    expect(last()?.view).toBe('ready')

    await surface.setWork(false)
    expect(closed).toEqual(['v1'])
    expect(last()).not.toHaveProperty('guest')
    expect(calls).toContain('work:false')
    expect(last()?.view).toBe('off')

    await surface.setWork(true)
    expect(calls.at(-1)).toBe('work:true')
    // on again: the page shows the quiet "starting" state and no view exists until the page asks for one
    expect(last()?.view).toBe('starting')
    expect(session.openOwnerView).toHaveBeenCalledTimes(1)

    await surface.open()
    expect(session.openOwnerView).toHaveBeenCalledTimes(2)
    expect(last()?.view).toBe('ready')
    expect(published.length).toBeGreaterThan(0)
  })

  it('Work off still publishes when the switch fails, and does nothing without an account', async () => {
    const { calls, last, surface, parts } = harness()

    await surface.setWork(false)
    expect(calls).toEqual([])

    surface.attach(parts)

    const failing = new WorkSurface({
      createView: () => {
        throw new Error('unused')
      },
      publish: () => {},
      setWork: async () => {
        throw new Error('work_off_failed')
      }
    })

    failing.attach(parts)
    await expect(failing.setWork(false)).rejects.toThrow('work_off_failed')
    expect(failing.projection()?.view).toBe('starting')
    expect(last()).not.toBeUndefined()
  })


})

describe('WorkSurface: native Connect and account consent', () => {
  const MAC = '00000000-0000-4000-8000-00000000a001'

  function navigable() {
    const loads: string[] = []

    const h = harness({}, undefined, undefined, {
      currentUrl: () => 'http://127.0.0.1:61275/?pairing=done',
      load: async (url: string) => void loads.push(url)
    })

    return { ...h, loads }
  }

  it('Connect opens T3\'s own provider screen on the view\'s own origin, after pairing', async () => {
    const { loads, parts, surface } = navigable()

    surface.attach(parts)
    await surface.openPlanConnect()
    expect(loads).toEqual([])
    await surface.open()
    expect(loads).toEqual(['http://127.0.0.1:61275/settings/providers?instanceId=codex'])

    await surface.openPlanConnect()
    expect(loads).toHaveLength(2)
  })

  it('Settings › Work opens one of T3\'s own Settings pages by name, after pairing, and nothing else', async () => {
    const { loads, parts, surface } = navigable()

    surface.attach(parts)
    await surface.openSettingsPage('chat')
    expect(loads).toEqual([])
    await surface.open()
    expect(loads).toEqual(['http://127.0.0.1:61275/settings/chat'])

    await surface.openSettingsPage('keybindings')
    await surface.openSettingsPage('../providers' as never)
    expect(loads).toEqual(['http://127.0.0.1:61275/settings/chat', 'http://127.0.0.1:61275/settings/keybindings'])
  })

  function routed(answers: { entry: string | null; routed: boolean }[] | (() => never)) {
    const routeSettings = vi.fn(async () => (typeof answers === 'function' ? answers() : answers.shift() ?? null))
    const returnToEntry = vi.fn(async () => true)
    const loads: string[] = []

    const h = harness({}, undefined, undefined, {
      currentUrl: () => 'http://127.0.0.1:61275/thread/abc',
      load: async (url: string) => void loads.push(url)
    }, { routeSettings, returnToEntry })

    return { ...h, loads, routeSettings, returnToEntry }
  }

  it('Settings › Work routes in place in the one live view: no reload, no second view; Back returns to the first entry', async () => {
    const { loads, parts, published, returnToEntry, routeSettings, session, surface } = routed([
      { entry: 'thread-1', routed: true },
      { entry: 'settings-chat', routed: true }
    ])

    surface.attach(parts)
    await surface.open()
    const guest = surface.projection()?.guest
    await surface.openSettingsPage('chat', { trip: 1 })
    surface.settingsRouteChanged(true)
    expect(surface.projection()?.settingsRoute).toBe(true)
    // A second page in the same trip.
    await surface.openSettingsPage('appearance', { trip: 2 })

    expect(routeSettings.mock.calls).toEqual([['chat', { machine: 'local' }], ['appearance', { machine: 'local' }]])
    expect(loads).toEqual([])
    expect(session.openOwnerView).toHaveBeenCalledOnce()
    expect(published.every(each => !each?.guest || each.guest === guest)).toBe(true)

    expect(await surface.leaveSettings()).toBe(true)
    expect(returnToEntry).toHaveBeenCalledWith('thread-1')
    // One Back per trip.
    expect(await surface.leaveSettings()).toBe(false)
    expect(returnToEntry).toHaveBeenCalledOnce()
    surface.settingsRouteChanged(false)
    expect(surface.projection()?.settingsRoute).toBeUndefined()
  })

  it('an older Work runtime (no Atum shell in the page) loads the page instead, and Back still returns', async () => {
    const { loads, parts, returnToEntry, surface } = routed([{ entry: 'thread-1', routed: false }])

    surface.attach(parts)
    await surface.openSettingsPage('keybindings', { trip: 3 })
    expect(loads).toEqual([])
    await surface.open()
    expect(loads).toEqual(['http://127.0.0.1:61275/settings/keybindings'])
    expect(await surface.leaveSettings()).toBe(true)
    expect(returnToEntry).toHaveBeenCalledWith('thread-1')
  })

  it('a view that cannot be routed (offline, gone mid-call) falls back to loading the page; Back then has nothing to return to', async () => {
    const { loads, log, parts, returnToEntry, surface } = routed(() => {
      throw new Error('view_gone')
    })

    surface.attach(parts)
    await surface.open()
    await surface.openSettingsPage('chat', { trip: 4 })
    expect(log).toHaveBeenCalledWith('[work-surface] settings_route_failed')
    expect(loads).toEqual(['http://127.0.0.1:61275/settings/chat'])
    expect(await surface.leaveSettings()).toBe(false)
    expect(returnToEntry).not.toHaveBeenCalled()
  })

  it('leaving Work\'s Settings pages in the view, or the view closing, ends the trip', async () => {
    const { closed, parts, returnToEntry, surface } = routed([
      { entry: 'thread-1', routed: true },
      { entry: 'thread-2', routed: true }
    ])

    surface.attach(parts)
    await surface.open()
    await surface.openSettingsPage('chat', { trip: 5 })
    surface.settingsRouteChanged(true)
    surface.settingsRouteChanged(false)
    expect(await surface.leaveSettings()).toBe(false)

    await surface.openSettingsPage('chat', { trip: 6 })
    surface.settingsRouteChanged(true)
    await surface.setWork(false)
    expect(closed).toEqual(['v1'])
    expect(surface.projection()?.settingsRoute).toBeUndefined()
    expect(await surface.leaveSettings()).toBe(false)
    expect(returnToEntry).not.toHaveBeenCalled()
  })

  it('Work off on this Mac: Settings › Work opens nothing', async () => {
    const { loads, parts, routeSettings, surface } = routed([{ entry: 'thread-1', routed: true }])

    surface.attach(parts)
    await surface.open()
    await surface.setWork(false)
    await surface.openSettingsPage('chat')
    expect(routeSettings).not.toHaveBeenCalled()
    expect(loads).toEqual([])
  })

  it('opens each plan\'s own built-in screen; only ChatGPT waits for its old cloud copy to retire', async () => {
    const { loads, parts, surface } = navigable()
    const prepareChatGptConnect = vi.fn(async () => undefined)

    surface.attach({ ...parts, prepareChatGptConnect })
    await surface.open()
    await surface.openPlanConnect('claude')
    await surface.openPlanConnect('antigravity')

    expect(loads).toEqual([
      'http://127.0.0.1:61275/settings/providers?instanceId=claudeAgent',
      'http://127.0.0.1:61275/settings/providers?instanceId=antigravity'
    ])
    expect(prepareChatGptConnect).not.toHaveBeenCalled()
  })

  it('reads the account\'s connections through its parts, and nothing while no account is attached', async () => {
    const { parts, surface } = navigable()
    const view = { source: 'this_mac' as const, connections: [] }

    expect(await surface.readConnections()).toBeNull()
    surface.attach({ ...parts, readConnections: async () => view })
    expect(await surface.readConnections()).toBe(view)
  })

  it('keeps the latest provider screen when ChatGPT preparation finishes late', async () => {
    const { loads, parts, surface } = navigable()
    let prepared!: () => void
    const pending = new Promise<void>(resolve => { prepared = resolve })
    surface.attach({ ...parts, prepareChatGptConnect: () => pending })
    await surface.open()
    const first = surface.openPlanConnect('codex')
    await surface.openPlanConnect('claude')
    prepared()
    await first
    expect(loads).toEqual(['http://127.0.0.1:61275/settings/providers?instanceId=claudeAgent'])
  })

  it('keeps the setup offer and waits for custody retirement before navigating', async () => {
    const { loads, parts, surface } = navigable()

    const prepareChatGptConnect = vi.fn(async () => undefined)
      .mockRejectedValueOnce(new Error('work_chatgpt_custody_pending'))

    surface.attach({ ...parts, prepareChatGptConnect })
    await surface.open()
    await expect(surface.openPlanConnect()).rejects.toThrow('work_chatgpt_custody_pending')
    expect(loads).toEqual([])

    await surface.openPlanConnect()
    expect(loads).toEqual(['http://127.0.0.1:61275/settings/providers?instanceId=codex'])
  })

  it('uses the owner consent acknowledgments without rereading the account after a write', async () => {
    const off = { provider: 'codex' as const, state: 'off' as const, agents: [], devices: [], alsoWhenScheduled: false, revision: 0 }

    const consent = {
      readAgentPlans: vi.fn(),
      selectRelay: vi.fn(),
      read: vi.fn(async () => ({ issuedAt: 1, consent: off, facts: [] })),
      set: vi.fn(async (): Promise<WorkConsentRecord> => ({ ...off, state: 'on', revision: 1 })),
      revoke: vi.fn(async () => off)
    }

    const eligiblePlanAgents = vi.fn(async () => [])
    const { parts, surface } = harness({ consent, deviceServiceId: () => MAC, eligiblePlanAgents })

    surface.attach(parts)
    expect((await surface.readPlanConsent()).macs).toEqual([{ id: MAC, thisMac: true, named: false }])
    await expect(surface.setPlanConsent({ agents: ['00000000-0000-4000-8000-00000000b001'], macs: [MAC], alsoWhenScheduled: false }))
      .resolves.toEqual({ state: 'on' })
    expect(consent.set).toHaveBeenCalledWith({
      agents: ['00000000-0000-4000-8000-00000000b001'],
      devices: [MAC],
      alsoWhenScheduled: false
    })
    await expect(surface.revokePlanConsent()).resolves.toEqual({ state: 'off' })
    expect(consent.revoke).toHaveBeenCalledOnce()
    expect(consent.read).toHaveBeenCalledOnce()
    expect(eligiblePlanAgents).toHaveBeenCalledOnce()

    consent.set.mockResolvedValueOnce(off)
    await expect(surface.setPlanConsent({ agents: ['00000000-0000-4000-8000-00000000b001'], macs: [MAC], alsoWhenScheduled: false }))
      .rejects.toThrow('work_consent_not_confirmed')

    const none = harness()
    none.surface.attach(none.parts)
    await expect(none.surface.readPlanConsent()).rejects.toThrow('work_consent_unavailable')
  })

  it('uses fresh account plan reads across catalog changes and consent writes', async () => {
    const readPlans = vi.fn(async (_principal: string, _revision?: number) => null)
    const off = { provider: 'codex' as const, state: 'off' as const, agents: [], devices: [], alsoWhenScheduled: false, revision: 0 }
    let release!: (value: WorkConsentRecord) => void
    const saving = new Promise<WorkConsentRecord>(resolve => {release = resolve})
    const consent = {
      read: vi.fn(),
      set: vi.fn(() => saving),
      revoke: vi.fn(async () => off)
    }
    const { parts, surface } = harness({ relay: { readPlans, select: vi.fn() }, consent })
    surface.attach(parts)
    await surface.readAgentPlans('assistant')
    await surface.readAgentPlans('assistant')
    surface.planStatusChanged()
    await surface.readAgentPlans('assistant')

    const write = surface.setPlanConsent({ agents: [], macs: [MAC], alsoWhenScheduled: false })
    await surface.readAgentPlans('assistant')
    await surface.readAgentPlans('assistant')
    release({ ...off, state: 'on' })
    await write
    await surface.readAgentPlans('assistant')

    const [first, overlap, catalog, during, nextDuring, after] = readPlans.mock.calls.map(call => call[1])
    expect(overlap).toBe(first)
    expect(new Set([first, catalog, during, nextDuring, after]).size).toBe(5)
  })

  it('distinguishes a failed eligible-assistant lookup from an empty roster', async () => {
    const off: WorkConsentRecord = { provider: 'codex', state: 'off', agents: [], devices: [], alsoWhenScheduled: false, revision: 0 }
    const consent = {
      read: vi.fn(async () => ({ issuedAt: 1, consent: off, facts: [] })),
      set: vi.fn(async () => off),
      revoke: vi.fn(async () => off)
    }
    const eligiblePlanAgents = vi.fn(async () => []).mockRejectedValueOnce(new Error('roster_offline'))
    const { parts, surface } = harness({ consent, eligiblePlanAgents })

    surface.attach(parts)
    await expect(surface.readPlanConsent()).rejects.toThrow('roster_offline')
    await expect(surface.readPlanConsent()).resolves.toMatchObject({ state: 'off', eligible: [] })
    surface.attach(undefined)
  })
})

describe('WorkSurface: Model Picker consent', () => {
  const principal = '00000000-0000-4000-8000-00000000b001'
  const otherAgent = '00000000-0000-4000-8000-00000000b002'
  const mac = '00000000-0000-4000-8000-00000000a001'
  const otherMac = '00000000-0000-4000-8000-00000000a002'
  const off: WorkConsentRecord = { provider: 'codex', state: 'off', agents: [], devices: [], alsoWhenScheduled: false, revision: 0 }

  const on: WorkConsentRecord = {
    ...off, state: 'on', agents: [otherAgent], devices: [otherMac], alsoWhenScheduled: true, revision: 1, grantedAt: 1
  }

  function picker(
    record: WorkConsentRecord,
    facts: WorkSubscriptionState['facts'] = [{ deviceServiceId: mac, provider: record.provider, status: 'connected' }],
    thisDevice: () => string | undefined = () => mac
  ) {
    const { provider: plan } = record
    const selection = { provider: 'atum-work' as const, plan, model: 'test-model', revision: 1 }
    const select = vi.fn(async () => selection)

    const snapshot: WorkSubscriptionState = { issuedAt: 2, consent: record, facts }

    const consent = {
      read: vi.fn(async () => snapshot),
      set: vi.fn<NonNullable<WorkSurfaceParts['consent']>['set']>(async input => ({ ...on, ...input, provider: plan })),
      revoke: vi.fn(async () => ({ ...record, state: 'off' as const, revision: 2, revokedAt: 2 }))
    }

    const { parts, surface } = harness({
      relay: { readPlans: vi.fn(), select }, consent, deviceServiceId: thisDevice, eligiblePlanAgents: async () => [principal, otherAgent]
    })
    surface.attach(parts)

    return { surface, consent, select, selection, snapshot, pick: () => surface.selectRelay(principal, selection.model, plan) }
  }

  it.each<WorkRelayPlan>(['codex', 'antigravity', 'claude', 'opencode-go'])(
    'checks consent before saving %s and never auto-grants silently when consent is off',
    async provider => {
      const { pick, select, consent } = picker({ ...off, provider })

      await expect(pick()).resolves.toEqual({
        provider: 'atum-work',
        plan: provider,
        model: 'test-model',
        revision: 0,
        needsConsent: true,
        consentProblem: 'revoked',
        pendingSelection: { principal, plan: provider, model: 'test-model' }
      })
      expect(consent.read).toHaveBeenCalledExactlyOnceWith(provider)
      expect(consent.set).not.toHaveBeenCalled()
      expect(select).not.toHaveBeenCalled()
    }
  )

  it('saves immediately when consent is already on', async () => {
    const { pick, selection, select, consent } = picker({ ...on, agents: 'all', devices: [mac, otherMac] })

    await expect(pick()).resolves.toEqual(selection)
    expect(select).toHaveBeenCalledOnce()
    expect(consent.set).not.toHaveBeenCalled()
  })

  it('leaves first-run conditional writes (expectedRevision) to their own consent path', async () => {
    const firstRun = picker(off)

    await expect(firstRun.surface.selectRelay(principal, firstRun.selection.model, 'codex', undefined, 0))
      .resolves.toEqual(firstRun.selection)
    expect(firstRun.consent.read).not.toHaveBeenCalled()
    expect(firstRun.select).toHaveBeenCalledOnce()
  })

  it('returns a pending needsConsent result when consent read fails before saving', async () => {
    const { pick, select, consent } = picker(off)
    consent.read.mockRejectedValueOnce(new Error('offline'))

    await expect(pick()).resolves.toEqual({
      provider: 'atum-work',
      plan: 'codex',
      model: 'test-model',
      revision: 0,
      needsConsent: true,
      consentProblem: 'unavailable',
      pendingSelection: { principal, plan: 'codex', model: 'test-model' }
    })
    expect(select).not.toHaveBeenCalled()
  })

  it('propagates relay selection refusal when consent is already on', async () => {
    const { pick, select } = picker(on)
    select.mockRejectedValueOnce(new Error('device_services_403'))

    await expect(pick()).rejects.toThrow('device_services_403')
  })

  it('keeps Stop using serialized with an in-flight picker consent check', async () => {
    const { pick, surface, consent, snapshot } = picker(off)
    let finishRead!: (value: WorkSubscriptionState) => void
    consent.read.mockReturnValueOnce(new Promise(resolve => {finishRead = resolve}))

    const picking = pick()
    await vi.waitFor(() => expect(consent.read).toHaveBeenCalledOnce())
    const revoking = surface.revokePlanConsent()
    expect(consent.revoke).not.toHaveBeenCalled()
    finishRead(snapshot)

    await picking
    await expect(revoking).resolves.toEqual({ state: 'off' })
  })

  it('aborts selection with work_account_changed when the owner changes while the consent check is in flight', async () => {
    const { pick, surface, consent, select, snapshot } = picker(on)
    consent.read.mockImplementationOnce(async () => {
      surface.attach(undefined)

      return snapshot
    })

    await expect(pick()).rejects.toThrow('work_account_changed')
    expect(select).not.toHaveBeenCalled()
  })
})

describe('WorkSurface: account-level Work consent', () => {
  const principal = '00000000-0000-4000-8000-00000000b001'
  const neverGranted: WorkAccountConsentRecord = { state: 'off', alsoWhenScheduled: false, revision: 0, pausedPlans: [] }
  const granted: WorkAccountConsentRecord = { state: 'on', alsoWhenScheduled: true, revision: 1, grantedAt: 100, pausedPlans: [] }
  const revoked: WorkAccountConsentRecord = { state: 'off', alsoWhenScheduled: false, revision: 2, grantedAt: 100, revokedAt: 200, pausedPlans: [] }

  function accountHarness(
    initial: WorkAccountConsentRecord = neverGranted,
    plan: WorkRelayPlan = 'codex'
  ) {
    let currentAccount = initial
    const select = vi.fn(async (_p: string, model: string, selectedPlan?: WorkRelayPlan, effort?: WorkRelayEffort) => {
      const targetPlan = selectedPlan ?? plan

      // Realistic 0605 server rule: opencode-go selection is rejected 403 unless account consent is already on and not paused.
      if (
        targetPlan === 'opencode-go' &&
        (currentAccount.state !== 'on' || currentAccount.pausedPlans.includes('opencode-go'))
      ) {
        throw Object.assign(new Error('device_services_403'), { status: 403 })
      }

      return {
        provider: 'atum-work' as const,
        plan: targetPlan,
        model,
        ...(effort ? { effort } : {}),
        revision: 1
      }
    })
    const consent = {
      read: vi.fn(),
      set: vi.fn(),
      revoke: vi.fn(),
      readAccountConsent: vi.fn(async () => currentAccount),
      setAccountConsent: vi.fn(async input => {
        currentAccount = {
          state: 'on',
          alsoWhenScheduled: input.alsoWhenScheduled,
          revision: currentAccount.revision + 1,
          grantedAt: 100,
          pausedPlans: currentAccount.pausedPlans.filter(each => each !== input.resumePlan)
        }

        return currentAccount
      }),
      revokeAccountConsent: vi.fn(async () => {
        currentAccount = revoked

        return revoked
      })
    }
    const { parts, surface } = harness({
      relay: { readPlans: vi.fn(), select },
      consent
    })
    surface.attach(parts)

    return { surface, consent, select }
  }

  it.each<WorkRelayPlan>(['codex', 'claude', 'antigravity', 'opencode-go'])(
    'checks account consent BEFORE saving %s and returns pendingSelection instead of auto-granting or hitting 403 (P1-1 / P1-2)',
    async plan => {
      const { surface, consent, select } = accountHarness(neverGranted, plan)

      await expect(surface.selectRelay(principal, 'test-model', plan, 'high')).resolves.toEqual({
        provider: 'atum-work',
        plan,
        model: 'test-model',
        effort: 'high',
        revision: 0,
        needsConsent: true,
        consentProblem: 'revoked',
        pendingSelection: { principal, plan, model: 'test-model', effort: 'high' }
      })
      expect(consent.readAccountConsent).toHaveBeenCalledOnce()
      expect(consent.setAccountConsent).not.toHaveBeenCalled()
      expect(select).not.toHaveBeenCalled()

      // After explicit user consent, completing the pending selection succeeds cleanly (including opencode-go!).
      await expect(surface.setAccountConsent({ alsoWhenScheduled: true })).resolves.toMatchObject({ state: 'on' })
      await expect(surface.selectRelay(principal, 'test-model', plan, 'high')).resolves.toEqual({
        provider: 'atum-work',
        plan,
        model: 'test-model',
        effort: 'high',
        revision: 1
      })
      expect(select).toHaveBeenCalledOnce()
    }
  )

  it('never auto-re-grants when account consent was explicitly revoked and returns pendingSelection', async () => {
    const { surface, consent, select } = accountHarness(revoked, 'codex')

    await expect(surface.selectRelay(principal, 'test-model', 'codex')).resolves.toEqual({
      provider: 'atum-work',
      plan: 'codex',
      model: 'test-model',
      revision: 0,
      needsConsent: true,
      consentProblem: 'revoked',
      pendingSelection: { principal, plan: 'codex', model: 'test-model' }
    })
    expect(consent.setAccountConsent).not.toHaveBeenCalled()
    expect(select).not.toHaveBeenCalled()
  })

  it('never silently resumes a paused plan and returns pendingSelection with plan_paused before saving', async () => {
    const paused: WorkAccountConsentRecord = { ...granted, pausedPlans: ['claude'] }
    const { surface, consent, select } = accountHarness(paused, 'claude')

    await expect(surface.selectRelay(principal, 'test-model', 'claude')).resolves.toEqual({
      provider: 'atum-work',
      plan: 'claude',
      model: 'test-model',
      revision: 0,
      needsConsent: true,
      consentProblem: 'plan_paused',
      pendingSelection: { principal, plan: 'claude', model: 'test-model' }
    })
    expect(consent.setAccountConsent).not.toHaveBeenCalled()
    expect(select).not.toHaveBeenCalled()
  })

  it('surfaces unavailable needsConsent + pendingSelection instead of swallowing account consent read errors', async () => {
    const { surface, consent, select } = accountHarness(neverGranted, 'opencode-go')
    consent.readAccountConsent.mockRejectedValueOnce(new Error('device_services_503'))

    await expect(surface.selectRelay(principal, 'test-model', 'opencode-go')).resolves.toEqual({
      provider: 'atum-work',
      plan: 'opencode-go',
      model: 'test-model',
      revision: 0,
      needsConsent: true,
      consentProblem: 'unavailable',
      pendingSelection: { principal, plan: 'opencode-go', model: 'test-model' }
    })
    expect(select).not.toHaveBeenCalled()
  })

  it.each<WorkRelayPlan>(['codex', 'opencode-go'])(
    'maps concurrent server-side 403 work_consent_required on %s to needsConsent + pendingSelection (P1-6)',
    async plan => {
      const { surface, consent, select } = accountHarness(granted, plan)
      // Pre-check sees `on`, then a concurrent revoke happens before `work_selection_set` runs:
      // the server's atomic `requireConsent: true` check rejects with HTTP 403 `work_consent_required`.
      consent.readAccountConsent
        .mockResolvedValueOnce(granted)
        .mockResolvedValueOnce(revoked)
      select.mockRejectedValueOnce(
        Object.assign(new Error('device_services_403'), { status: 403, code: 'work_consent_required' })
      )

      await expect(surface.selectRelay(principal, 'test-model', plan, 'high')).resolves.toEqual({
        provider: 'atum-work',
        plan,
        model: 'test-model',
        effort: 'high',
        revision: 0,
        needsConsent: true,
        consentProblem: 'revoked',
        pendingSelection: { principal, plan, model: 'test-model', effort: 'high' }
      })
      expect(select).toHaveBeenCalledOnce()

      // Also maps a concurrent per-plan pause to `plan_paused`.
      const paused: WorkAccountConsentRecord = { ...granted, pausedPlans: [plan] }
      consent.readAccountConsent
        .mockResolvedValueOnce(granted)
        .mockResolvedValueOnce(paused)
      select.mockRejectedValueOnce(
        Object.assign(new Error('device_services_403'), { status: 403, code: 'work_consent_required' })
      )

      await expect(surface.selectRelay(principal, 'test-model', plan)).resolves.toEqual({
        provider: 'atum-work',
        plan,
        model: 'test-model',
        revision: 0,
        needsConsent: true,
        consentProblem: 'plan_paused',
        pendingSelection: { principal, plan, model: 'test-model' }
      })
    }
  )

  it('parses Shell HTTP 403 { error: "matrix_403", details: { reason: "work_consent_required" } } end-to-end even when account recheck still returns state: "on" (R4-2)', async () => {
    const fetcher = vi.fn<typeof fetch>(async (_url, init) => {
      const body = JSON.parse(init?.body as string) as { operation: string }

      if (body.operation === 'work_selection_read') {
        return Response.json({ revision: 1, selection: null })
      }

      if (body.operation === 'work_selection_set') {
        return Response.json(
          { error: 'matrix_403', details: { reason: 'work_consent_required' } },
          { status: 403 }
        )
      }

      return new Response(null, { status: 404 })
    })
    const relay = createOwnerRelay(
      async () => ({ published: true, plans: { codex: { state: 'connected' } } }),
      () => ({ endpoint: 'https://example.test/device-services', bearer: async () => 'synthetic-test-bearer', fetch: fetcher })
    )
    const readAccountConsent = vi.fn(async () => granted)
    const { parts, surface } = harness({
      relay,
      consent: {
        read: vi.fn(),
        set: vi.fn(),
        revoke: vi.fn(),
        readAccountConsent,
        setAccountConsent: vi.fn(),
        revokeAccountConsent: vi.fn()
      }
    })
    surface.attach(parts)

    await expect(surface.selectRelay(principal, 'gpt-6-sol', 'codex', 'high')).resolves.toEqual({
      provider: 'atum-work',
      plan: 'codex',
      model: 'gpt-6-sol',
      effort: 'high',
      revision: 0,
      needsConsent: true,
      consentProblem: 'revoked',
      pendingSelection: { principal, plan: 'codex', model: 'gpt-6-sol', effort: 'high' }
    })
    expect(readAccountConsent).toHaveBeenCalledTimes(2)
  })

  it('reads, sets, revokes account consent with account fencing and confirmation checks', async () => {
    const { surface, consent } = accountHarness(neverGranted)

    await expect(surface.readAccountConsent()).resolves.toEqual(neverGranted)
    await expect(surface.setAccountConsent({ alsoWhenScheduled: true, resumePlan: 'claude' })).resolves.toMatchObject({
      state: 'on', alsoWhenScheduled: true, revision: 1, pausedPlans: []
    })
    expect(consent.setAccountConsent).toHaveBeenCalledExactlyOnceWith({ alsoWhenScheduled: true, resumePlan: 'claude' })
    await expect(surface.revokeAccountConsent()).resolves.toEqual(revoked)

    consent.setAccountConsent.mockResolvedValueOnce(neverGranted)
    await expect(surface.setAccountConsent({ alsoWhenScheduled: true })).rejects.toThrow('work_consent_not_confirmed')

    consent.readAccountConsent.mockImplementationOnce(async () => {
      surface.attach(undefined)

      return neverGranted
    })
    await expect(surface.readAccountConsent()).rejects.toThrow('work_account_changed')
  })
})

describe('registerMatrixWorkIpc', () => {
  function registered() {
    let handler!: (event: unknown, value: unknown) => Promise<unknown>
    const ipc = { handle: vi.fn((channel: string, fn: typeof handler) => void (handler = fn)) }

    const surface = {
      getSurfaceMode: vi.fn(async () => null),
      getSidebar: vi.fn(async () => null),
      getAttention: vi.fn(async () => null),
      setSurfaceMode: vi.fn(async () => {}),
      runCommand: vi.fn(async () => true),
      openRelayApproval: vi.fn(async () => true),
      readAgentPlans: vi.fn(),
      selectRelay: vi.fn(),
      read: vi.fn(async () => null),
      open: vi.fn(async () => {}),
      retry: vi.fn(async () => {}),
      setWork: vi.fn(async () => {}),
      openPlanConnect: vi.fn(async () => {}),
      openSettingsPage: vi.fn(async () => {}),
      leaveSettings: vi.fn(async () => true),
      closeSettings: vi.fn(async () => 'closing' as const),
      cancelSettingsTrip: vi.fn(() => true),
      readConnections: vi.fn(async () => null),
      readLocalPlans: vi.fn(async () => ({})),
      localPlanAction: vi.fn(async () => {}),
      readPlanLabels: vi.fn(async () => ({ claude: { state: 'ready' as const, label: 'Claude Pro' } })),
      readPlanConsent: vi.fn(async () => ({ state: 'off' as const, agents: [], eligible: [], macs: [], alsoWhenScheduled: false })),
      setPlanConsent: vi.fn(async () => ({ state: 'on' as const, agents: [], eligible: [], macs: [], alsoWhenScheduled: false })),
      revokePlanConsent: vi.fn(async () => ({ state: 'off' as const, agents: [], eligible: [], macs: [], alsoWhenScheduled: false })),
      readAccountConsent: vi.fn(async () => ({ state: 'off' as const, alsoWhenScheduled: false, revision: 0, pausedPlans: [] })),
      setAccountConsent: vi.fn(async () => ({ state: 'on' as const, alsoWhenScheduled: true, revision: 1, grantedAt: 1, pausedPlans: [] })),
      revokeAccountConsent: vi.fn(async () => ({ state: 'off' as const, alsoWhenScheduled: false, revision: 2, grantedAt: 1, revokedAt: 2, pausedPlans: [] })),
      readPet: vi.fn(async () => ({
        freshness: 'current' as const,
        selection: {
          owner: 'owner-1',
          revision: 1,
          pet: null,
          provenance: null,
          access: 'available' as const,
          visitEndsAt: null,
          serverTime: '2026-12-06T00:00:00Z'
        },
        roaming: false,
        sprite: null
      })),
      writePet: vi.fn(async () => ({
        freshness: 'current' as const,
        selection: {
          owner: 'owner-1',
          revision: 2,
          pet: { ref: { kind: 'bundled' as const, slug: 'gigi' as const }, enabled: true, scale: 1 },
          provenance: 'explicit' as const,
          access: 'owned' as const,
          visitEndsAt: null,
          serverTime: '2026-12-06T00:00:01Z'
        },
        roaming: false,
        sprite: null
      })),
      readPetCatalog: vi.fn(async () => ({
        owner: 'owner-1',
        serverTime: '2026-12-06T00:00:00Z',
        items: [],
        personal: [],
        visit: { state: 'none' as const, startedAt: null, endsAt: null },
        hatch: { offer: null, creditEntitlementId: null, roundsLeft: 0 }
      })),
      publishGeneratedPet: vi.fn(async () => ({
        freshness: 'current' as const,
        selection: {
          owner: 'owner-1',
          revision: 3,
          pet: {
            ref: { kind: 'personal' as const, pet_id: '00000000-0000-4000-8000-a00000000077' },
            enabled: true,
            scale: 1
          },
          provenance: 'explicit' as const,
          access: 'owned' as const,
          visitEndsAt: null,
          serverTime: '2026-12-06T00:00:02Z'
        },
        roaming: false,
        sprite: null
      })),
      beginPetVisit: vi.fn(async () => {}),
      openPetOverlay: vi.fn(async () => {}),
      notifyPetChanged: vi.fn(async () => true)
    }

    const requireUi = vi.fn()

    const priority = {
      read: vi.fn(async () => ({ ok: false as const, status: 409 as const, code: 'matrix_conflict' as const })),
      set: vi.fn(async (expectedRevision: number, deviceOrder: readonly string[]) => ({ ok: true as const, revision: expectedRevision + 1, deviceOrder })),
      macs: vi.fn(async () => ({ ok: true as const, macs: [] }))
    }

    registerMatrixWorkIpc(ipc as never, surface, requireUi, undefined, undefined, priority)

    return { ipc, surface, priority, requireUi, call: (value: unknown) => handler({}, value) }
  }

  it('answers only the Matrix UI, on its one channel', async () => {
    const { call, ipc, requireUi, surface } = registered()

    expect(ipc.handle).toHaveBeenCalledWith(MATRIX_WORK_IPC.request, expect.any(Function))
    requireUi.mockImplementationOnce(() => {
      throw new Error('matrix_ui_sender_invalid')
    })
    await expect(call({ kind: 'read' })).rejects.toThrow('matrix_ui_sender_invalid')
    expect(surface.read).not.toHaveBeenCalled()
  })

  it('carries the Mac order and its refusals as they are, and refuses a malformed one', async () => {
    const { call, priority } = registered()
    const order = ['00000000-0000-4000-8000-00000000a002', '00000000-0000-4000-8000-00000000a001']

    expect(await call({ kind: 'readRelayPriority' })).toEqual({ ok: false, status: 409, code: 'matrix_conflict' })
    expect(await call({ kind: 'setRelayPriority', expectedRevision: 0, deviceOrder: order })).toEqual({ ok: true, revision: 1, deviceOrder: order })
    expect(await call({ kind: 'setRelayPriority', expectedRevision: 1, deviceOrder: [] })).toEqual({ ok: true, revision: 2, deviceOrder: [] })
    expect(await call({ kind: 'readOwnerMacs' })).toEqual({ ok: true, macs: [] })
    expect(priority.set).toHaveBeenCalledTimes(2)

    for (const invalid of [
      { kind: 'readRelayPriority', owner: order[0] }, { kind: 'readOwnerMacs', id: order[0] },
      { kind: 'setRelayPriority', deviceOrder: order }, { kind: 'setRelayPriority', expectedRevision: -1, deviceOrder: order },
      { kind: 'setRelayPriority', expectedRevision: 1, deviceOrder: [order[0], order[0]] },
      { kind: 'setRelayPriority', expectedRevision: 1, deviceOrder: ['Mac mini'] },
      { kind: 'setRelayPriority', expectedRevision: 1, deviceOrder: order, owner: order[0] },
      { kind: 'setRelayPriority', expectedRevision: 1, deviceOrder: Array.from({ length: 17 }, (_, n) => `00000000-0000-4000-8000-0000000000${n + 10}`) }
    ]) {
      await expect(call(invalid)).rejects.toThrow('matrix_work_request_invalid')
    }

    expect(priority.set).toHaveBeenCalledTimes(2)
  })

  it('passes an observed revision of zero and refuses malformed conditional writes', async () => {
    const { call, surface } = registered()
    const request = { kind: 'selectRelay', principal: '00000000-0000-4000-8000-00000000b001', model: 'test-model', plan: 'codex' }
    await call({ ...request, expectedRevision: 0 })
    expect(surface.selectRelay).toHaveBeenCalledExactlyOnceWith(request.principal, request.model, request.plan, undefined, 0)
    for (const invalid of [-1, 1.5, Number.MAX_SAFE_INTEGER + 1, '0', null]) {
      await expect(call({ ...request, expectedRevision: invalid })).rejects.toThrow()
    }
    expect(surface.selectRelay).toHaveBeenCalledOnce()
  })

  it('routes each request and refuses anything else rather than trimming it', async () => {
    const { call, surface } = registered()

    await call({ kind: 'open' })
    await call({ kind: 'setWork', on: true })
    expect(surface.setWork).toHaveBeenCalledWith(true)
    expect(surface.open).toHaveBeenCalledOnce()

    const consent = { agents: ['00000000-0000-4000-8000-00000000b001'], macs: ['00000000-0000-4000-8000-00000000a001'], alsoWhenScheduled: true }
    await call({ kind: 'openPlanConnect' })
    await call({ kind: 'openPlanConnect', plan: 'claude' })
    await call({ kind: 'readConnections' })
    await call({ kind: 'readPlanConsent' })
    await call({ kind: 'setPlanConsent', consent })
    await call({ kind: 'revokePlanConsent' })
    await call({ kind: 'readAccountConsent' })
    await call({ kind: 'setAccountConsent', input: { alsoWhenScheduled: true, resumePlan: 'opencode-go' } })
    await call({ kind: 'revokeAccountConsent' })
    expect(surface.openPlanConnect).toHaveBeenNthCalledWith(1, undefined)
    expect(surface.openPlanConnect).toHaveBeenNthCalledWith(2, 'claude')
    expect(surface.readConnections).toHaveBeenCalledOnce()
    expect(surface.readPlanConsent).toHaveBeenCalledOnce()
    expect(surface.setPlanConsent).toHaveBeenCalledWith(consent)
    expect(surface.revokePlanConsent).toHaveBeenCalledOnce()
    expect(surface.readAccountConsent).toHaveBeenCalledOnce()
    expect(surface.setAccountConsent).toHaveBeenCalledWith({ alsoWhenScheduled: true, resumePlan: 'opencode-go' })
    expect(surface.revokeAccountConsent).toHaveBeenCalledOnce()
    // Settings › Work names one of T3's own Settings pages; never a path or URL.
    await call({ kind: 'openSettings', page: 'keybindings' })
    expect(surface.openSettingsPage).toHaveBeenCalledWith('keybindings', {})
    // S3/S4: a provider instance from the closed list, and the window's trip serial.
    await call({ kind: 'openSettings', page: 'providers', instance: 'claudeAgent', trip: 7 })
    expect(surface.openSettingsPage).toHaveBeenLastCalledWith('providers', { instance: 'claudeAgent', trip: 7 })
    await call({ kind: 'openPlanConnect', plan: 'codex', trip: 8 })
    expect(surface.openPlanConnect).toHaveBeenLastCalledWith('codex', 8)
    await call({ kind: 'localPlanAction', plan: 'kiro', action: 'manage', trip: 9 })
    expect(surface.localPlanAction).toHaveBeenLastCalledWith('kiro', 'manage', 9)
    expect(await call({ kind: 'leaveSettings' })).toBe(true)
    expect(surface.leaveSettings).toHaveBeenCalledOnce()
    // S2: Back is a request; the rail's cancel names its trip.
    expect(await call({ kind: 'closeSettings' })).toBe('closing')
    expect(await call({ kind: 'cancelSettingsTrip', serial: 9 })).toBe(true)
    expect(surface.cancelSettingsTrip).toHaveBeenCalledWith(9)
    await call({ kind: 'runCommand', command: 'chat.new' })
    expect(surface.runCommand).toHaveBeenCalledWith('chat.new')
    await call({ kind: 'openRelayApproval', threadId: 'mcp:launch:t1', runId: 'run-1' })
    expect(surface.openRelayApproval).toHaveBeenCalledWith({ threadId: 'mcp:launch:t1', runId: 'run-1' })

    for (const value of [
      { kind: 'runCommand', command: 'terminal.toggle' },
      { kind: 'runCommand', command: 'sidebar.toggle', extra: 1 },
      { kind: 'openRelayApproval', threadId: 'mcp:launch:t1' },
      { kind: 'openRelayApproval', threadId: '../thread', runId: 'run-1' },
      { kind: 'openRelayApproval', threadId: 'thread-1', runId: 'run-1', environmentId: 'remote-mac' },
      { kind: 'openPlanConnect', url: 'https://example.invalid' },
      { kind: 'openSettings', page: '../providers?instanceId=x' },
      { kind: 'openSettings', page: 'chat', path: '/settings/chat' },
      { kind: 'openSettings' },
      { kind: 'leaveSettings', entry: 'thread-1' },
      { kind: 'openSettings', page: 'chat', instance: 'codex' },
      { kind: 'openSettings', page: 'providers', instance: 'evil' },
      { kind: 'openSettings', page: 'providers', machine: 'remote-mac' },
      { kind: 'openSettings', page: 'providers', environmentId: 'env-1' },
      { kind: 'openSettings', page: 'chat', trip: 0 },
      { kind: 'openSettings', page: 'chat', trip: 1.5 },
      { kind: 'openSettings', page: 'chat', trip: '3' },
      { kind: 'openPlanConnect', plan: 'codex', trip: -1 },
      { kind: 'localPlanAction', plan: 'kiro', action: 'setup', trip: 1 },
      { kind: 'closeSettings', serial: 1 },
      { kind: 'cancelSettingsTrip' },
      { kind: 'cancelSettingsTrip', serial: 0 },
      { kind: 'cancelSettingsTrip', serial: 1, outcome: 'closed' },
      { kind: 'openPlanConnect', plan: 'gemini' },
      { kind: 'readConnections', owner: 'someone' },
      { kind: 'setPlanConsent' },
      { kind: 'setPlanConsent', consent: { ...consent, agents: [] } },
      { kind: 'setPlanConsent', consent: { ...consent, agents: ['all'] } },
      { kind: 'setPlanConsent', consent: { ...consent, macs: [consent.macs[0], consent.macs[0]] } },
      { kind: 'setPlanConsent', consent: { ...consent, provider: 'claude' } },
      { kind: 'setPlanConsent', consent: { ...consent, alsoWhenScheduled: 'yes' } },
      { kind: 'readAccountConsent', extra: 1 },
      { kind: 'revokeAccountConsent', plan: 'codex' },
      { kind: 'setAccountConsent', input: { alsoWhenScheduled: 'yes' } },
      { kind: 'setAccountConsent', input: { alsoWhenScheduled: true, resumePlan: 'chatgpt' } },
      { kind: 'setAccountConsent', input: { alsoWhenScheduled: true, owner: 'attacker' } },
      null,
      [],
      { kind: 'launch' },
      { kind: 'read', extra: 1 },
      { kind: 'setAssistants', on: 'yes' },
      { kind: 'setPlan', on: 'yes' },
      { kind: 'setPlan' },
      { kind: 'setPlan', on: true, provider: 'claude' },
      { kind: 'setWork', on: 1 },
      { kind: 'setWork' },
      { kind: 'open', url: 'http://127.0.0.1' },
      { kind: 'show' },
      { kind: 'hide' },
      { kind: 'publishGeneratedPet', input: { operationId: 'not-a-uuid', displayName: 'Pepper', description: '', bundle: {} } },
      { kind: 'publishGeneratedPet', input: { operationId: '00000000-0000-4000-8000-a00000000077', displayName: '   ', description: '', bundle: {} } },
      { kind: 'publishGeneratedPet', input: { operationId: '00000000-0000-4000-8000-a00000000077', displayName: 'Pepper', description: '', bundle: null } }
    ]) {
      await expect(call(value)).rejects.toThrow('matrix_work_request_invalid')
    }
  })

  it('routes valid publishGeneratedPet requests through WorkSurface', async () => {
    const { call, surface } = registered()
    const payload = {
      operationId: '00000000-0000-4000-8000-a00000000078',
      displayName: 'Pepper',
      description: 'Spicy voxel pup',
      bundle: { format: 'atum-pet-bundle/v1', files: [] }
    }

    await call({ kind: 'publishGeneratedPet', input: payload })

    expect(surface.publishGeneratedPet).toHaveBeenCalledExactlyOnceWith(payload)
  })
})

describe('WorkSurface: the Settings trip (REQ-SETTINGS-STREAMLINE-01 S2/S3)', () => {
  function trips(routing: { entry: string | null; routed: boolean } | null = { entry: 'thread-1', routed: true }, extra: Partial<WorkSurfaceOptions> = {}) {
    const ended: WorkSettingsTripEnded[] = []
    const routeSettings = vi.fn(async () => routing)
    const requestSettingsClose = vi.fn(async (): Promise<WorkSettingsCloseAnswer | null> => 'closing')
    const returnToEntry = vi.fn(async () => true)
    const loads: string[] = []

    const h = harness({}, undefined, undefined, {
      currentUrl: () => 'http://127.0.0.1:61275/thread/abc',
      load: async (url: string) => void loads.push(url)
    }, { routeSettings, requestSettingsClose, returnToEntry, publishSettingsTripEnded: event => void ended.push(event), ...extra })

    return { ...h, ended, loads, requestSettingsClose, returnToEntry, routeSettings }
  }

  async function ready(routing?: { entry: string | null; routed: boolean } | null, extra?: Partial<WorkSurfaceOptions>) {
    const h = trips(routing, extra)
    h.surface.attach(h.parts)
    await h.surface.open()

    return h
  }

  it('closed: the guest’s report and the route change are accepted in either order, and end the trip once', async () => {
    const { ended, surface } = await ready()

    // Report first, then the route leaves Settings.
    await surface.openSettingsPage('chat', { trip: 1 })
    surface.settingsRouteChanged(true)
    surface.settingsClosed()
    expect(ended).toEqual([])
    surface.settingsRouteChanged(false)
    expect(ended).toEqual([{ serial: 1, outcome: 'closed' }])

    // The route leaves first, then the report arrives.
    await surface.openSettingsPage('appearance', { trip: 2 })
    surface.settingsRouteChanged(true)
    surface.settingsRouteChanged(false)
    surface.settingsClosed()
    surface.settingsClosed()
    expect(ended).toEqual([{ serial: 1, outcome: 'closed' }, { serial: 2, outcome: 'closed' }])
  })

  it('left: leaving Settings without the guest’s close (an archived thread) restores nothing; the next Settings visit ends it', async () => {
    const { ended, surface } = await ready()

    await surface.openSettingsPage('general', { trip: 3 })
    surface.settingsRouteChanged(true)
    surface.settingsRouteChanged(false)
    expect(ended).toEqual([])
    // A later, unrelated visit to Work's pages cannot restore the old trip, and a late report changes nothing.
    surface.settingsRouteChanged(true)
    expect(ended).toEqual([{ serial: 3, outcome: 'left' }])
    surface.settingsClosed()
    surface.settingsRouteChanged(false)
    expect(ended).toHaveLength(1)
  })

  it('pending stays pending until the page was dispatched: a Settings route seen before that opens nothing', async () => {
    const { ended, parts, routeSettings, surface } = trips()

    surface.attach(parts)
    await surface.openSettingsPage('chat', { trip: 4 })
    // The view is not ready: nothing dispatched, so this route-on and a close report belong to something else.
    surface.settingsRouteChanged(true)
    surface.settingsClosed()
    surface.settingsRouteChanged(false)
    expect(ended).toEqual([])
    await surface.open()
    expect(routeSettings).toHaveBeenCalledExactlyOnceWith('chat', { machine: 'local' })
    surface.settingsRouteChanged(true)
    surface.settingsClosed()
    surface.settingsRouteChanged(false)
    expect(ended).toEqual([{ serial: 4, outcome: 'closed' }])
  })

  it('opens at once when the view already shows a Settings route (the page changed in place, or is the same page)', async () => {
    const { ended, surface } = await ready()

    surface.settingsRouteChanged(true)
    await surface.openSettingsPage('keybindings', { trip: 5 })
    surface.settingsClosed()
    surface.settingsRouteChanged(false)
    expect(ended).toEqual([{ serial: 5, outcome: 'closed' }])
  })

  it('cancelSettingsTrip(serial): leaving Work through the rail cancels the matching trip whether pending, open or left; a stale serial changes nothing', async () => {
    const { ended, parts, routeSettings, surface } = trips()

    // Pending (Work still starting): the trip ends and its page is not opened later.
    surface.attach(parts)
    await surface.openSettingsPage('chat', { trip: 6 })
    expect(surface.cancelSettingsTrip(5)).toBe(false)
    expect(surface.cancelSettingsTrip(6)).toBe(true)
    expect(ended).toEqual([{ serial: 6, outcome: 'cancelled' }])
    await surface.open()
    expect(routeSettings).not.toHaveBeenCalled()

    // Open.
    await surface.openSettingsPage('chat', { trip: 7 })
    surface.settingsRouteChanged(true)
    expect(surface.cancelSettingsTrip(6)).toBe(false)
    expect(surface.cancelSettingsTrip(7)).toBe(true)
    // Back later, from the re-entered Work: the guest closes and returns to its thread; nothing restores the old sheet.
    surface.settingsClosed()
    surface.settingsRouteChanged(false)

    // Left.
    await surface.openSettingsPage('chat', { trip: 8 })
    surface.settingsRouteChanged(true)
    surface.settingsRouteChanged(false)
    expect(surface.cancelSettingsTrip(8)).toBe(true)
    expect(surface.cancelSettingsTrip(8)).toBe(false)

    expect(ended).toEqual([
      { serial: 6, outcome: 'cancelled' },
      { serial: 7, outcome: 'cancelled' },
      { serial: 8, outcome: 'cancelled' }
    ])
  })

  it('attach (account switch, sign-out) cancels a pending trip and opens nothing in the next account’s Work', async () => {
    const { ended, parts, routeSettings, surface } = trips()

    surface.attach(parts)
    await surface.openPlanConnect('claude', 9)
    surface.attach({ ...parts })
    expect(ended).toEqual([{ serial: 9, outcome: 'cancelled' }])
    await surface.open()
    expect(routeSettings).not.toHaveBeenCalled()
  })

  it('a newer page supersedes: the earlier trip is cancelled (pending or open); one already off its pages is left', async () => {
    const { ended, parts, returnToEntry, routeSettings, surface } = trips()

    surface.attach(parts)
    // Cold guest: a second Connect pressed while Work starts replaces the first — one page, one trip.
    await surface.openPlanConnect('claude', 10)
    await surface.openPlanConnect('antigravity', 11)
    await surface.open()
    expect(routeSettings).toHaveBeenCalledExactlyOnceWith('providers', { machine: 'local', instance: 'antigravity' })
    expect(ended).toEqual([{ serial: 10, outcome: 'cancelled' }])

    surface.settingsRouteChanged(true)
    await surface.openSettingsPage('general', { trip: 12 })
    expect(ended.at(-1)).toEqual({ serial: 11, outcome: 'cancelled' })
    // The legacy Back still returns to the thread the first page left.
    expect(await surface.leaveSettings()).toBe(true)
    expect(returnToEntry).toHaveBeenCalledWith('thread-1')

    await surface.openSettingsPage('chat', { trip: 13 })
    surface.settingsRouteChanged(true)
    surface.settingsRouteChanged(false)
    await surface.openSettingsPage('chat', { trip: 14 })
    expect(ended.at(-1)).toEqual({ serial: 13, outcome: 'left' })
  })

  it('the view closing ends a routed trip; one still waiting for a view keeps waiting', async () => {
    const { ended, surface } = await ready()

    await surface.openSettingsPage('chat', { trip: 15 })
    surface.settingsRouteChanged(true)
    await surface.setWork(false)
    expect(ended).toEqual([{ serial: 15, outcome: 'cancelled' }])
    expect(surface.projection()?.settingsRoute).toBeUndefined()
  })

  it('a close report for a trip routed into an earlier view is ignored', async () => {
    const { ended, surface } = await ready()

    await surface.openSettingsPage('chat', { trip: 16 })
    surface.settingsRouteChanged(true)
    await surface.retry()
    expect(ended).toEqual([{ serial: 16, outcome: 'cancelled' }])
    surface.settingsClosed()
    expect(ended).toHaveLength(1)
  })

  it('S3: plan connect and local Manage use the one pending settings record, in place, on this Mac', async () => {
    const prepareChatGptConnect = vi.fn(async () => undefined)
    const { loads, parts, routeSettings, surface } = trips()

    surface.attach({ ...parts, prepareChatGptConnect })
    await surface.open()
    await surface.openPlanConnect('codex', 17)
    await surface.localPlanAction('kiro', 'manage', 18)
    await surface.openSettingsPage('providers', { trip: 19 })

    expect(prepareChatGptConnect).toHaveBeenCalledOnce()
    expect(routeSettings.mock.calls).toEqual([
      ['providers', { machine: 'local', instance: 'codex' }],
      ['providers', { machine: 'local', instance: 'kiro' }],
      ['providers', { machine: 'local' }]
    ])
    expect(loads).toEqual([])
  })

  it('S3: Work 0.1.31 loads a provider page that names an instance (a fresh document, so it resolves to this Mac)', async () => {
    const { loads, surface } = await ready({ entry: 'thread-1', routed: false })

    await surface.openPlanConnect('claude', 20)
    await surface.localPlanAction('copilot', 'manage')
    expect(loads).toEqual([
      'http://127.0.0.1:61275/settings/providers?instanceId=claudeAgent',
      'http://127.0.0.1:61275/settings/providers?instanceId=copilot'
    ])
  })

  it('Sol R1 P1-1: cancelling a trip while its ChatGPT preparation is still running makes the late finish a no-op (Providers never opens)', async () => {
    let finish!: () => void
    const preparation = new Promise<void>(resolve => { finish = resolve })
    const prepareChatGptConnect = vi.fn(() => preparation)
    const { ended, loads, parts, routeSettings, surface } = trips()

    surface.attach({ ...parts, prepareChatGptConnect })
    await surface.open()
    const connecting = surface.openPlanConnect('codex', 30)
    await vi.waitFor(() => expect(prepareChatGptConnect).toHaveBeenCalledOnce())

    // The rail leaves Work while ChatGPT is still being prepared.
    expect(surface.cancelSettingsTrip(30)).toBe(true)
    expect(ended).toEqual([{ serial: 30, outcome: 'cancelled' }])

    finish()
    await connecting
    expect(routeSettings).not.toHaveBeenCalled()
    expect(loads).toEqual([])
    expect(ended).toHaveLength(1)

    // A later route-on and close belong to nothing: no second outcome.
    surface.settingsRouteChanged(true)
    surface.settingsClosed()
    surface.settingsRouteChanged(false)
    expect(ended).toHaveLength(1)
  })

  it('Sol R1 P1-1: cancelling a pending trip while its route is in flight skips the fallback load on an older runtime', async () => {
    let answer!: (routing: { entry: string | null; routed: boolean } | null) => void

    const { ended, loads, surface } = await ready(null, {
      routeSettings: vi.fn(() => new Promise<{ entry: string | null; routed: boolean } | null>(resolve => { answer = resolve }))
    })

    const opening = surface.openSettingsPage('providers', { instance: 'codex', trip: 31 })
    await vi.waitFor(() => expect(answer).toBeTypeOf('function'))
    expect(surface.cancelSettingsTrip(31)).toBe(true)
    answer({ entry: 'thread-1', routed: false })
    await opening
    expect(loads).toEqual([])
    expect(ended).toEqual([{ serial: 31, outcome: 'cancelled' }])
  })

  it('a ChatGPT connect whose preparation fails ends its trip as cancelled', async () => {
    const prepareChatGptConnect = vi.fn(async () => { throw new Error('work_chatgpt_custody_pending') })
    const { ended, parts, surface } = trips()

    surface.attach({ ...parts, prepareChatGptConnect })
    await surface.open()
    await expect(surface.openPlanConnect('codex', 21)).rejects.toThrow('work_chatgpt_custody_pending')
    expect(ended).toEqual([{ serial: 21, outcome: 'cancelled' }])
  })

  it('refuses names outside the closed lists', async () => {
    const { routeSettings, surface } = await ready()

    await surface.openSettingsPage('chat', { instance: 'codex' })
    await surface.openSettingsPage('providers', { instance: 'evil' as never })
    await surface.openSettingsPage('providers', { trip: 0 })
    expect(routeSettings).not.toHaveBeenCalled()
  })

  it('closeSettings asks the guest and returns its answer; absent when it cannot be asked', async () => {
    const { requestSettingsClose, surface } = await ready()

    expect(await surface.closeSettings()).toBe('closing')
    requestSettingsClose.mockResolvedValueOnce('declined')
    expect(await surface.closeSettings()).toBe('declined')
    requestSettingsClose.mockResolvedValueOnce(null)
    expect(await surface.closeSettings()).toBe('absent')
    requestSettingsClose.mockRejectedValueOnce(new Error('view_gone'))
    expect(await surface.closeSettings()).toBe('absent')

    const idle = trips()
    idle.surface.attach(idle.parts)
    expect(await idle.surface.closeSettings()).toBe('absent')
    expect(idle.requestSettingsClose).not.toHaveBeenCalled()
  })

  it('projects how the live view exits its Settings pages, only while that view lives', async () => {
    const { surface } = await ready()

    expect(surface.projection()?.settingsExit).toBeUndefined()
    surface.settingsExitChanged('request')
    expect(surface.projection()?.settingsExit).toBe('request')
    await surface.retry()
    expect(surface.projection()?.settingsExit).toBeUndefined()
  })
})

describe('Work Settings instances', () => {
  it('names exactly T3’s built-in plan instances and the local plans', () => {
    expect([...WORK_SETTINGS_INSTANCES].sort()).toEqual([...Object.keys(PLAN_PROVIDER_BY_INSTANCE), ...Object.keys(WORK_LOCAL_PLANS)].sort())
  })
})

describe('WorkSurface background pairing retry after transient attach timeout', () => {
  it('allows open({ retryUnavailable: true }) to attach a fresh guest after an initial unavailable timeout', async () => {
    let attempts = 0
    const view: OwnerViewPort = {
      load: vi.fn(async () => undefined),
      close: vi.fn(),
      onClosed: vi.fn()
    } as unknown as OwnerViewPort
    const incarnation = {
      id: 'inc-retry-1',
      accountKey: 'acct-1',
      generation: 1,
      origin: 'http://127.0.0.1:4325',
      home: '/tmp/work-home',
      token: () => 'tok',
      exited: new Promise<void>(() => undefined)
    } as unknown as WorkIncarnation

    const createView = vi.fn(async (_inc: WorkIncarnation, _signal: AbortSignal, publishGuest: (guest: MatrixWorkGuest) => void) => {
      attempts += 1
      publishGuest({ partition: 'persist:work-acct-1', src: `about:blank#attempt-${attempts}` })
      if (attempts === 1) {
        throw new Error('work_guest_unavailable')
      }

      return view
    })

    const surface = new WorkSurface({
      canPrewarm: () => false,
      createView,
      publish: vi.fn()
    })

    const parts: WorkSurfaceParts = {
      enabled: () => true,
      session: {
        openOwnerView: async (makeView, signal): Promise<OpenOwnerView> => {
          const created = await makeView(incarnation)
          if (signal?.aborted) {
            return { state: 'failed', reason: 'cancelled' }
          }

          return { state: 'paired', incarnation, view: created }
        }
      }
    }

    surface.attach(parts)

    // First cold-boot attach misses the renderer's 10 s window -> marks surface unavailable.
    await surface.open({ retryUnavailable: true })
    expect(attempts).toBe(1)
    expect(surface.projection()?.view).toBe('unavailable')

    // Plain open() still preserves manual unavailable state.
    await surface.open()
    expect(attempts).toBe(1)
    expect(surface.projection()?.view).toBe('unavailable')

    // Next background pairing attempt (retryUnavailable: true) resets and attaches a fresh guest.
    await surface.open({ retryUnavailable: true })
    expect(attempts).toBe(2)
    expect(surface.projection()?.view).toBe('ready')
  })
})

describe('WorkSurface headless startup retry and error logging', () => {
  it('logs safe error codes on headless_start_failed and never leaks URLs, paths, or tokens', async () => {
    vi.useFakeTimers()

    try {
      const errors: unknown[] = [
        Object.assign(new Error('No space left on /tmp/work-home'), { code: 'work_update_insufficient_space' }),
        new Error('work_start_failed'),
        new Error('Failed http://127.0.0.1:4321/pair#token=SECRETTOKEN123'),
        new Error('/tmp/example/secret.key'),
        new Error('a'.repeat(80)),
        new Error('opaque-private-value'),
        Object.assign(new Error('unavailable'), { code: 'token:opaque' }),
        Object.assign(new Error('disk full'), { code: 'ENOSPC' })
      ]
      let index = 0
      const startHeadless = vi.fn(async () => {
        if (index < errors.length) {
          throw errors[index++]
        }
      })

      const { surface, parts, log } = harness({ startHeadless })
      surface.attach(parts)

      await vi.advanceTimersByTimeAsync(0)
      await vi.advanceTimersByTimeAsync(15_000)
      await vi.advanceTimersByTimeAsync(30_000)
      await vi.advanceTimersByTimeAsync(60_000)
      await vi.advanceTimersByTimeAsync(120_000)
      await vi.advanceTimersByTimeAsync(240_000)
      await vi.advanceTimersByTimeAsync(900_000)

      expect(log.mock.calls.map(([line]) => line)).toEqual([
        '[work-surface] headless_start_failed work_update_insufficient_space',
        '[work-surface] headless_start_failed work_start_failed',
        '[work-surface] headless_start_failed unknown',
        '[work-surface] headless_start_failed unknown',
        '[work-surface] headless_start_failed unknown',
        '[work-surface] headless_start_failed unknown',
        '[work-surface] headless_start_failed unknown',
        '[work-surface] headless_start_failed ENOSPC'
      ])
      expect(log.mock.calls.map(([line]) => String(line)).join('\n')).not.toMatch(/SECRETTOKEN123|\/tmp\/|http:\/\//u)
      surface.attach(undefined)
    } finally {vi.useRealTimers()}
  })

  it('ignores a late failure from before Work off, including after a new first-run start', async () => {
    vi.useFakeTimers()

    try {
      let fail!: (error: Error) => void
      const startHeadless = vi.fn(async (): Promise<void> => undefined)
        .mockImplementationOnce(() => new Promise<void>((_resolve, reject) => { fail = reject }))
      const { surface, parts, log } = harness({ startHeadless })
      surface.attach(parts)
      surface.startForFirstRun()
      await surface.setWork(false)
      await surface.setWork(true)
      surface.startForFirstRun()
      fail(new Error('work_start_failed'))
      await vi.advanceTimersByTimeAsync(60_000)
      expect(startHeadless).toHaveBeenCalledTimes(2)
      expect(log).not.toHaveBeenCalled()
      surface.attach(undefined)
    } finally {vi.useRealTimers()}
  })

  it('repeated first-run activation respects a failed headless start’s retry budget', async () => {
    vi.useFakeTimers()

    try {
      const startHeadless = vi.fn(async () => { throw new Error('work_start_failed') })
      const { surface, parts } = harness({ startHeadless })
      surface.attach(parts)
      await vi.advanceTimersByTimeAsync(0)
      surface.startForFirstRun()
      await vi.advanceTimersByTimeAsync(14_999)
      expect(startHeadless).toHaveBeenCalledTimes(1)
      await vi.advanceTimersByTimeAsync(1)
      expect(startHeadless).toHaveBeenCalledTimes(2)
      surface.attach(undefined)
    } finally {vi.useRealTimers()}
  })

  it('retries failed headless startup with bounded exponential backoff (15s -> 30s -> 60s -> 120s -> 240s -> 300s cap) until it succeeds', async () => {
    vi.useFakeTimers()

    try {
      let remainingFailures = 7
      const startHeadless = vi.fn(async () => {
        if (remainingFailures-- > 0) {
          throw Object.assign(new Error('disk full'), { code: 'work_update_insufficient_space' })
        }
      })
      const { surface, parts } = harness({ startHeadless })
      surface.attach(parts)

      // Initial attempt at 0 ms fails -> schedules 15 s retry.
      await vi.advanceTimersByTimeAsync(0)
      expect(startHeadless).toHaveBeenCalledTimes(1)

      const expectedDelays = [15_000, 30_000, 60_000, 120_000, 240_000, 300_000, 300_000]

      for (const [i, delayMs] of expectedDelays.entries()) {
        await vi.advanceTimersByTimeAsync(delayMs - 1)
        expect(startHeadless).toHaveBeenCalledTimes(i + 1)
        await vi.advanceTimersByTimeAsync(1)
        expect(startHeadless).toHaveBeenCalledTimes(i + 2)
      }

      // 8th attempt succeeded: no more retries should ever fire.
      await vi.advanceTimersByTimeAsync(1_000_000)
      expect(startHeadless).toHaveBeenCalledTimes(8)
      surface.attach(undefined)
    } finally {vi.useRealTimers()}
  })

  it('waits on canPrewarm() at retry fire time without burning backoff', async () => {
    vi.useFakeTimers()

    try {
      let allow = true
      let calls = 0
      const startHeadless = vi.fn(async () => {
        calls += 1
        if (calls <= 2) {
          throw new Error('work_start_failed')
        }
      })
      const { surface, parts } = harness({ startHeadless }, undefined, { canPrewarm: () => allow })
      surface.attach(parts)

      await vi.advanceTimersByTimeAsync(0)
      expect(startHeadless).toHaveBeenCalledTimes(1)

      // Gate closes before the 15 s retry fires: should poll every 2 s without incrementing backoff.
      allow = false
      await vi.advanceTimersByTimeAsync(15_000)
      expect(startHeadless).toHaveBeenCalledTimes(1)
      await vi.advanceTimersByTimeAsync(4_000)
      expect(startHeadless).toHaveBeenCalledTimes(1)

      // Gate re-opens: next 2 s check runs attempt 2, which fails and schedules 30 s (not 60 s+).
      allow = true
      await vi.advanceTimersByTimeAsync(2_000)
      expect(startHeadless).toHaveBeenCalledTimes(2)
      await vi.advanceTimersByTimeAsync(29_999)
      expect(startHeadless).toHaveBeenCalledTimes(2)
      await vi.advanceTimersByTimeAsync(1)
      expect(startHeadless).toHaveBeenCalledTimes(3)

      await vi.advanceTimersByTimeAsync(600_000)
      expect(startHeadless).toHaveBeenCalledTimes(3)
      surface.attach(undefined)
    } finally {vi.useRealTimers()}
  })

  it('cancels pending headless retry timers on attach(), open(), and setWork(false)', async () => {
    vi.useFakeTimers()

    try {
      // 1. Cancel on attach(undefined)
      const start1 = vi.fn(async () => { throw new Error('work_start_failed') })
      const rig1 = harness({ startHeadless: start1 })
      rig1.surface.attach(rig1.parts)
      await vi.advanceTimersByTimeAsync(0)
      expect(start1).toHaveBeenCalledTimes(1)
      rig1.surface.attach(undefined)
      await vi.advanceTimersByTimeAsync(60_000)
      expect(start1).toHaveBeenCalledTimes(1)

      // 2. Cancel on open()
      const start2 = vi.fn(async () => { throw new Error('work_start_failed') })
      const rig2 = harness({ startHeadless: start2 })
      rig2.surface.attach(rig2.parts)
      await vi.advanceTimersByTimeAsync(0)
      expect(start2).toHaveBeenCalledTimes(1)
      await rig2.surface.open()
      await vi.advanceTimersByTimeAsync(60_000)
      expect(start2).toHaveBeenCalledTimes(1)
      rig2.surface.attach(undefined)

      // 3. Cancel on setWork(false)
      const start3 = vi.fn(async () => { throw new Error('work_start_failed') })
      const rig3 = harness({ startHeadless: start3 })
      rig3.surface.attach(rig3.parts)
      await vi.advanceTimersByTimeAsync(0)
      expect(start3).toHaveBeenCalledTimes(1)
      await rig3.surface.setWork(false)
      await vi.advanceTimersByTimeAsync(60_000)
      expect(start3).toHaveBeenCalledTimes(1)
      rig3.surface.attach(undefined)

      // 4. Race: open() starts while startHeadless() is in flight -> rejection does NOT schedule retry.
      let rejectHeadless!: (error: Error) => void
      const start4 = vi.fn(() => new Promise<void>((_resolve, reject) => { rejectHeadless = reject }))
      const rig4 = harness({ startHeadless: start4 })
      rig4.surface.attach(rig4.parts)
      await vi.advanceTimersByTimeAsync(0)
      expect(start4).toHaveBeenCalledTimes(1)
      await rig4.surface.open()
      rejectHeadless(new Error('work_start_failed'))
      await vi.advanceTimersByTimeAsync(60_000)
      expect(start4).toHaveBeenCalledTimes(1)
      rig4.surface.attach(undefined)
    } finally {vi.useRealTimers()}
  })

  it('retryHeadlessIfNeeded() immediately retries when waiting in backoff and is a no-op otherwise', async () => {
    vi.useFakeTimers()

    try {
      // No-op when headless already succeeded.
      const healthy = vi.fn(async () => undefined)
      const rigHealthy = harness({ startHeadless: healthy })
      rigHealthy.surface.attach(rigHealthy.parts)
      // No-op before prewarm has even failed.
      rigHealthy.surface.retryHeadlessIfNeeded()
      expect(healthy).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(0)
      expect(healthy).toHaveBeenCalledTimes(1)
      rigHealthy.surface.retryHeadlessIfNeeded()
      expect(healthy).toHaveBeenCalledTimes(1)
      rigHealthy.surface.attach(undefined)

      // Immediately retries when waiting in backoff and resets backoff if it fails again.
      let calls = 0
      const flaky = vi.fn(async () => {
        calls += 1
        if (calls <= 3) {
          throw Object.assign(new Error('no space'), { code: 'work_update_insufficient_space' })
        }
      })
      const rig = harness({ startHeadless: flaky })
      rig.surface.attach(rig.parts)
      await vi.advanceTimersByTimeAsync(0) // attempt 1 fails -> 15 s
      await vi.advanceTimersByTimeAsync(15_000) // attempt 2 fails -> 30 s
      expect(flaky).toHaveBeenCalledTimes(2)

      // System wake / networkOnline triggers immediate retry without waiting 30 s.
      rig.surface.retryHeadlessIfNeeded()
      await Promise.resolve()
      expect(flaky).toHaveBeenCalledTimes(3)

      // Because attempt 3 failed after reset, next retry is fresh 15 s (not 60 s).
      await vi.advanceTimersByTimeAsync(14_999)
      expect(flaky).toHaveBeenCalledTimes(3)
      await vi.advanceTimersByTimeAsync(1)
      expect(flaky).toHaveBeenCalledTimes(4)

      // Now succeeded -> retryHeadlessIfNeeded is a no-op.
      rig.surface.retryHeadlessIfNeeded()
      await vi.advanceTimersByTimeAsync(60_000)
      expect(flaky).toHaveBeenCalledTimes(4)
      rig.surface.attach(undefined)
    } finally {vi.useRealTimers()}
  })
})
