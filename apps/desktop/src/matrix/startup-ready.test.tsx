import { act, cleanup, render, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { MatrixSnapshot, MatrixUiBridge } from '../../shared/matrix'

import { MatrixApp } from './app'

// The launch screen is a lazy chunk. It stays out until `load()`, as on a slow disk or a busy start.
const launch = vi.hoisted(() => {
  let load!: () => void

  return { loaded: new Promise<void>(resolve => { load = resolve }), load: () => load() }
})

vi.mock('./startup-screen', async importOriginal => {
  await launch.loaded

  return importOriginal()
})

vi.mock('qrcode', () => ({ default: { toDataURL: vi.fn(async () => 'data:image/png;base64,ZmFrZQ==') } }))

const OWNER = '@owner:test'
const CHAT = '!chat:test'

const signedOut: MatrixSnapshot = { state: 'signed_out', identity: null, rooms: [], roomId: null, messages: [], error: null }

const ready: MatrixSnapshot = {
  state: 'ready',
  identity: { userId: OWNER, deviceId: 'MAC' },
  readiness: { phase: 'ready', since: 1 },
  agentRoster: { state: 'ready', since: 1 },
  rooms: [{
    id: CHAT, name: 'Friend', membership: 'join', encrypted: true, direct: true,
    participants: [{ userId: OWNER, membership: 'join' }, { userId: '@friend:test', membership: 'join' }]
  }],
  roomId: CHAT,
  messages: [],
  canSend: true,
  error: null,
  displayPreferences: {
    appearance: { value: 'system', writable: true },
    textSize: { value: 100, writable: true },
    language: { value: 'en', writable: true }
  }
}

const connecting: MatrixSnapshot = { ...ready, state: 'connecting', readiness: { phase: 'starting', step: 'signed_in', since: 1 } }

const recovery: MatrixSnapshot = {
  ...ready,
  readiness: { phase: 'blocked', step: 'assistant', code: 'recovery_required', since: 1 },
  security: { recovery: 'idle' }
}

/** The real window on native snapshots, with the capabilities it reads on opening answered harmlessly. */
function open(first: MatrixSnapshot) {
  window.localStorage.setItem('io.atum.desktop.language', 'en')
  window.localStorage.setItem('io.atum.welcome.played', '1')
  let push!: (state: MatrixSnapshot) => void
  const noop = vi.fn(async () => {})

  window.atumMatrix = {
    windowFacts: vi.fn(async () => ({
      platform: 'darwin', isFullscreen: false, windowButtonPosition: { x: 12, y: 13 }, overlayWidth: 0
    })),
    subscribeWindow: vi.fn(() => vi.fn()),
    setWindowMode: noop,
    snapshot: async () => first,
    subscribe: vi.fn((listener: typeof push) => {
      push = listener

      return vi.fn()
    }),
    enrollment: vi.fn(async () => ({ state: 'absent' as const, identity: null })),
    command: vi.fn(async () => null),
    connectHermes: noop,
    retry: noop,
    signIn: noop,
    signOut: noop,
    cancelSignIn: noop
  } as unknown as MatrixUiBridge
  render(<MatrixApp />)

  return (state: MatrixSnapshot) => act(async () => push(state))
}

const shell = () => window.document.querySelector('[data-matrix-shell-layer]')
const cover = () => window.document.querySelector('[data-matrix-startup-cover]')
const plate = () => window.document.querySelector('[data-slot="matrix-startup"]')
const composer = () => window.document.getElementById('matrix-composer')

/** The chat behind can't be used, and doesn't look as if it could. */
function expectCovered() {
  expect(shell()?.hasAttribute('inert')).toBe(true)
  expect(cover() ?? plate()).toBeTruthy()
}

beforeEach(() => {
  vi.stubGlobal('innerWidth', 1220)
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
  Object.defineProperty(Element.prototype, 'scrollIntoView', { configurable: true, value: vi.fn() })
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  Reflect.deleteProperty(Element.prototype, 'scrollIntoView')
  Reflect.deleteProperty(window, 'atumMatrix')
  window.localStorage.clear()
})

// In order: the chunk is out for every case but the last, which lets it load.
describe('opening the window before the launch screen has loaded', () => {
  it('an already usable chat takes typing from its first frame, with no launch', async () => {
    const inert: boolean[] = []
    const watch = new MutationObserver(() => { if (composer()) { inert.push(Boolean(composer()!.closest('[inert]'))) } })
    watch.observe(window.document.body, { attributes: true, childList: true, subtree: true })
    open(ready)

    await waitFor(() => expect(window.document.activeElement).toBe(composer()))
    watch.disconnect()
    expect(composer()).toBeTruthy()
    expect(inert).not.toContain(true)
    expect(cover()).toBeNull()
    expect(plate()).toBeNull()
  })

  it('a chat still connecting stays covered, also when it becomes ready before the launch can say so', async () => {
    const push = open(connecting)

    await waitFor(expectCovered)
    await push(ready)
    expectCovered()
  })

  it('a required recovery key keeps the chat covered', async () => {
    open(recovery)
    await waitFor(expectCovered)
  })

  it('each sign-in is decided afresh: signing back in while connecting is covered again', async () => {
    const push = open(ready)
    await waitFor(() => expect(shell()?.hasAttribute('inert')).toBe(false))

    await push(signedOut)
    await push(connecting)
    expectCovered()
  })

  it('hands over from the cover to the launch once it loads, which still asks for the recovery key', async () => {
    open(recovery)
    await waitFor(() => expect(cover()).toBeTruthy())

    await act(async () => launch.load())
    await waitFor(() => expect(plate()).toBeTruthy(), { timeout: 10_000 })
    expect(cover()).toBeNull()
    expect(shell()?.hasAttribute('inert')).toBe(true)
    expect(plate()!.querySelector('[data-slot="matrix-startup-action"]')).toBeTruthy()
  })
})
