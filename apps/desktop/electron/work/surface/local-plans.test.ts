import { afterEach, describe, expect, it, vi } from 'vitest'

import { parseMatrixWorkRequest } from '../../../shared/matrix-work'
import { WORK_RELAY_PLANS } from '../../../shared/matrix-work-relay'
import { classifyWorkLocalPlanFailure, WORK_LOCAL_PLAN_ACTION_CODES } from '../../../shared/work-local-plans'

import { projectLocalPlanStates, setupWorkLocalPlan } from './local-plans'
import { WorkSurface, type WorkSurfaceParts } from './surface'

afterEach(() => {
  vi.unstubAllGlobals()
})

function stubOwnerSocket(respond: (request: { _tag: string; tag?: string; payload?: unknown }, socket: EventTarget) => void) {
  const requests: Array<{ _tag: string; tag?: string; payload?: unknown }> = []

  class OwnerSocket extends EventTarget {
    constructor() {
      super()
      queueMicrotask(() => this.dispatchEvent(new Event('open')))
    }

    send(value: string) {
      const request = JSON.parse(value) as { _tag: string; tag?: string; payload?: unknown }
      if (request._tag !== 'Request') {return}
      requests.push(request)
      respond(request, this)
    }

    close() {}
  }

  vi.stubGlobal('WebSocket', OwnerSocket)

  return requests
}

describe('Work-only plan status', () => {
  it('derives status and free allowance from the exact Work instances and reports read failure honestly', () => {
    const provider = (instanceId: string, driver: string, installed: boolean, status: string, type?: string) => ({
      instanceId, driver, enabled: true, installed, auth: { status, type }
    })
    const ready = provider('openrouter-free', 'opencode', true, 'authenticated')
    expect(projectLocalPlanStates([
      provider('copilot', 'acpRegistry', false, 'unknown'),
      provider('kiro', 'kiro', true, 'authenticated', 'api_key'),
      provider('opencode', 'opencode', true, 'authenticated'),
      { ...ready, usageLimits: { windows: [{ id: 'openrouter-free-daily', label: '8 free requests left today' }] } }
    ])).toEqual({
      copilot: { state: 'not_installed' },
      kiro: { state: 'signed_out' },
      'openrouter-free': { state: 'ready', allowance: '8 free requests left today' }
    })

    // Unreadable or non-array provider reads never masquerade as an empty healthy state.
    expect(projectLocalPlanStates(undefined)).toEqual({ readError: 'read_failed' })
    expect(projectLocalPlanStates(null)).toEqual({ readError: 'read_failed' })
  })

  it('keeps valid providers without calling an unknown probe signed out or an errored provider ready', () => {
    const base = { enabled: true, installed: true, status: 'ready', auth: { status: 'authenticated' } }
    expect(projectLocalPlanStates([
      { ...base, instanceId: 'kiro', driver: 'kiro', status: 'error' },
      { ...base, instanceId: 'copilot', driver: 'acpRegistry', auth: { status: 'unknown' } },
      { ...base, instanceId: 'openrouter-free', driver: 'opencode' }
    ])).toEqual({ 'openrouter-free': { state: 'ready' }, readError: 'read_failed' })
  })

  it.each(['copilot', 'kiro', 'openrouter-free'])('accepts a local action for %s only', plan => {
    expect(WORK_RELAY_PLANS).not.toContain(plan)
    const action = plan === 'kiro' ? 'setup-github' : 'setup'
    expect(parseMatrixWorkRequest({ kind: 'localPlanAction', action, plan })).toEqual({
      kind: 'localPlanAction', action, plan
    })
    expect(parseMatrixWorkRequest({ kind: 'readPlanConsent', plan })).toBeNull()
  })

  it('sends the selected Kiro method and maps disk-space failure to typed out_of_space without raw English', async () => {
    const detail = 'Free up 1.5 GB of disk space to install Kiro.'
    const requests = stubOwnerSocket((request, socket) => {
      const state = { instanceId: 'kiro', flowId: 'new-flow' }
      const frame = request.tag === 'provider.auth.start'
        ? { _tag: 'Exit', requestId: '1', exit: { _tag: 'Success', value: { ...state, phase: 'starting' } } }
        : { _tag: 'Chunk', requestId: '2', values: [
          { ...state, flowId: 'old-flow', phase: 'failed', message: 'Old result' },
          { ...state, phase: 'failed', message: detail }
        ] }
      socket.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(frame) }))
    })

    const owner = { fetch: async () => Response.json({ ticket: 'fixture' }) }
    const result = await setupWorkLocalPlan('http://127.0.0.1:1234', owner, 'kiro', 'setup-github', new AbortController().signal)

    expect(result).toBe('out_of_space')
    expect(WORK_LOCAL_PLAN_ACTION_CODES).toContain(result)
    expect(requests[0]).toMatchObject({
      tag: 'provider.auth.start', payload: { instanceId: 'kiro', methodId: 'github' }
    })
  })

  it('carries explicit cancellation, user-action, success, and retry cleanly', async () => {
    let attempt = 0
    stubOwnerSocket((request, socket) => {
      const state = { instanceId: 'copilot', flowId: `flow-${attempt}` }

      if (request.tag === 'provider.auth.start') {
        attempt++
        socket.dispatchEvent(new MessageEvent('message', {
          data: JSON.stringify({ _tag: 'Exit', requestId: '1', exit: { _tag: 'Success', value: { instanceId: 'copilot', flowId: `flow-${attempt}`, phase: 'starting' } } })
        }))

        return
      }

      const values = attempt === 1
        ? [{ ...state, phase: 'cancelled', message: 'Sign-in cancelled.' }]
        : attempt === 2
          ? [{ ...state, phase: 'waiting', interaction: { type: 'deviceCode', id: 'i1', url: 'https://example.test', userCode: 'SECRET-CODE' } }]
          : [
              // Non-interactive browser launch keeps waiting until succeeded.
              { ...state, phase: 'waiting', interaction: { type: 'browser', id: 'i2', url: 'https://example.test', requiresConsent: false } },
              { ...state, phase: 'succeeded', message: 'Sign-in complete.' }
            ]

      socket.dispatchEvent(new MessageEvent('message', {
        data: JSON.stringify({ _tag: 'Chunk', requestId: '2', values })
      }))
    })

    const owner = { fetch: async () => Response.json({ ticket: 'fixture' }) }
    const signal = new AbortController().signal

    await expect(setupWorkLocalPlan('http://127.0.0.1:1234', owner, 'copilot', 'setup', signal)).resolves.toBe('cancelled')
    await expect(setupWorkLocalPlan('http://127.0.0.1:1234', owner, 'copilot', 'setup', signal)).resolves.toBe('user_action_required')
    await expect(setupWorkLocalPlan('http://127.0.0.1:1234', owner, 'copilot', 'setup', signal)).resolves.toBeUndefined()
  })

  it('never claims cancellation on socket drop or Work shutdown abort, and reports unavailable honestly', async () => {
    const controller = new AbortController()

    stubOwnerSocket((request, socket) => {
      if (request.tag === 'provider.auth.start') {
        socket.dispatchEvent(new MessageEvent('message', {
          data: JSON.stringify({ _tag: 'Exit', requestId: '1', exit: { _tag: 'Success', value: { instanceId: 'kiro', flowId: 'flow-drop', phase: 'starting' } } })
        }))

        return
      }

      socket.dispatchEvent(new Event('close'))
    })

    const owner = { fetch: async () => Response.json({ ticket: 'fixture' }) }
    await expect(setupWorkLocalPlan('http://127.0.0.1:1234', owner, 'kiro', 'setup-google', controller.signal)).resolves.toBe('failed')

    // Missing ticket / unavailable socket -> unavailable.
    const refusedOwner = { fetch: async () => new Response('', { status: 503 }) }
    await expect(setupWorkLocalPlan('http://127.0.0.1:1234', refusedOwner, 'kiro', 'setup-google', controller.signal)).resolves.toBe('unavailable')

    // Aborted signal (Work exited / account switched) -> unavailable, never cancelled.
    controller.abort()
    await expect(setupWorkLocalPlan('http://127.0.0.1:1234', owner, 'kiro', 'setup-google', controller.signal)).resolves.toBe('unavailable')
  })

  it('classifies ENOSPC errors (including nested cause) without leaking raw text', () => {
    expect(classifyWorkLocalPlanFailure(Object.assign(new Error('write failed'), { code: 'ENOSPC' }))).toBe('out_of_space')
    expect(classifyWorkLocalPlanFailure(new Error('boom', { cause: { code: 'ENOSPC' } }))).toBe('out_of_space')
    expect(classifyWorkLocalPlanFailure('Not enough free disk space to back up')).toBe('out_of_space')
    expect(classifyWorkLocalPlanFailure('Install OpenCode 2.3.x to connect OpenRouter Free.')).toBe('user_action_required')
    expect(classifyWorkLocalPlanFailure('work_setup_unavailable')).toBe('unavailable')
    expect(classifyWorkLocalPlanFailure('secret=sk-test-token')).toBe('failed')
  })

  it('fences stale accounts and unavailable/ENOSPC failures through WorkSurface without raw errors', async () => {
    const surface = new WorkSurface({
      createView: vi.fn(),
      publish: vi.fn()
    })

    // Detached surface -> unavailable, never empty healthy state.
    await expect(surface.readLocalPlans()).resolves.toEqual({ readError: 'unavailable' })
    await expect(surface.localPlanAction('kiro', 'setup-google')).resolves.toBe('unavailable')

    let resolveSetup!: (value: undefined) => void
    const pendingSetup = new Promise<undefined>(resolve => { resolveSetup = resolve })
    const makeParts = (overrides?: Partial<WorkSurfaceParts>): WorkSurfaceParts => ({
      session: { openOwnerView: vi.fn() },
      enabled: () => true,
      readLocalPlans: vi.fn(async () => ({ copilot: { state: 'signed_out' as const } })),
      setupLocalPlan: vi.fn(() => pendingSetup),
      ...overrides
    })

    const accountA = makeParts({
      setupLocalPlan: vi.fn(async () => {
        throw Object.assign(new Error('disk full'), { code: 'ENOSPC' })
      })
    })
    // Simulate an attached ready surface by opening with a stubbed headless start.
    const readyA = makeParts({
      startHeadless: vi.fn(async () => {}),
      setupLocalPlan: accountA.setupLocalPlan
    })
    surface.attach(readyA)
    await surface.open()

    await expect(surface.localPlanAction('copilot', 'setup')).resolves.toBe('out_of_space')

    // Stale account switch mid-setup: completion from departing account returns unavailable, never success.
    const slowA = makeParts({ startHeadless: vi.fn(async () => {}), setupLocalPlan: vi.fn(() => pendingSetup) })
    surface.attach(slowA)
    await surface.open()
    const inFlight = surface.localPlanAction('copilot', 'setup')
    surface.attach(makeParts({ startHeadless: vi.fn(async () => {}) }))
    resolveSetup(undefined)
    await expect(inFlight).resolves.toBe('unavailable')
  })
})
