import { EventEmitter } from 'node:events'

import type { BrowserWindowConstructorOptions, IpcMainInvokeEvent } from 'electron'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { MatrixPetChatInput } from '../../shared/matrix-pet'
import { MATRIX_PET_OVERLAY_IPC as IPC } from '../../shared/matrix-pet-overlay'
import type { WorkAttentionSnapshot } from '../../shared/matrix-work'
import type { WorkPetView } from '../../shared/matrix-work-pet'

import { MatrixPetDisplay } from './pet-overlay-preferences'
import {
  type MatrixPetOverlayContext,
  type MatrixPetOverlayPorts,
  MatrixPetOverlayService,
  workSignalForAttention
} from './pet-overlay-service'

const url = 'file:///app/matrix-pet.html'
const scope = 'account:1'

const view: WorkPetView = {
  freshness: 'current',
  sprite: { enabled: true, spritesheetBase64: 'sprite', scale: 1 },
  selection: {
    owner: 'owner',
    revision: 1,
    pet: { ref: { kind: 'bundled', slug: 'gigi' }, enabled: true, scale: 1 },
    provenance: 'explicit',
    access: 'owned',
    visitEndsAt: null,
    serverTime: '2026-10-07T00:00:00Z'
  }
}

class WindowDouble extends EventEmitter {
  destroyed = false
  webContents = Object.assign(new EventEmitter(), {
    mainFrame: { url },
    send: vi.fn(),
    setWindowOpenHandler: vi.fn(),
    session: { setPermissionRequestHandler: vi.fn(), setPermissionCheckHandler: vi.fn() }
  })
  bounds: { x: number; y: number; width: number; height: number }
  constructor(options: BrowserWindowConstructorOptions) {
    super()
    this.bounds = { x: options.x!, y: options.y!, width: options.width!, height: options.height! }
  }
  getBounds() {
    return { ...this.bounds }
  }
  setBounds(value: typeof this.bounds) {
    this.bounds = value
  }
  isDestroyed() {
    return this.destroyed
  }
  destroy() {
    this.destroyed = true
    this.emit('closed')
  }
  setAlwaysOnTop() {}
  setVisibleOnAllWorkspaces() {}
  setIgnoreMouseEvents() {}
  setFocusable() {}
  focus() {}
  showInactive() {}
  async loadURL() {}
}

function setup() {
  let context: MatrixPetOverlayContext | undefined = {
    scope,
    accountKey: 'account',
    locale: 'en',
    reducedMotion: true,
    attention: null
  }

  const handlers = new Map<string, (event: IpcMainInvokeEvent, value?: unknown) => Promise<void>>()
  const windows: WindowDouble[] = []
  const values = new Map<string, string>()

  const ports = {
    context: () => context,
    read: vi.fn(async () => view),
    chat: vi.fn<MatrixPetOverlayPorts['chat']>(async (_input: MatrixPetChatInput) => ({
      ok: true as const,
      reply: {
        v: 1 as const,
        reply: 'Mình nghe nè.',
        action: null,
        recent: [
          { role: 'user' as const, text: 'Hello', at: '2026-10-27T02:00:00.000Z' },
          { role: 'pet' as const, text: 'Mình nghe nè.', at: '2026-10-27T02:00:01.000Z' }
        ],
        messages_today: 1,
        daily_cap: 200 as const
      }
    })),
    history: vi.fn<MatrixPetOverlayPorts['history']>(async () => ({
      ok: true as const,
      history: {
        v: 1 as const,
        pet_key: 'bundled:gigi',
        display_name: 'Gigi',
        personality: 'Poised.',
        memory_summary: '',
        recent: [{ role: 'pet' as const, text: 'Earlier.', at: '2026-10-27T01:00:00.000Z' }],
        messages_today: 0,
        daily_cap: 200 as const
      }
    })),
    action: vi.fn(async () => undefined)
  }

  const service = new MatrixPetOverlayService(
    ports,
    new MatrixPetDisplay({
      getItem: key => values.get(key) ?? null,
      setItem: (key, value) => {
        values.set(key, value)
      }
    }),
    {
      createWindow: options => {
        const window = new WindowDouble(options)
        windows.push(window)

        return window as never
      },
      ipc: {
        handle: (key, callback) => {
          handlers.set(key, callback as never)
        },
        removeHandler: key => {
          handlers.delete(key)
        }
      },
      screen: {
        getAllDisplays: () =>
          [
            { bounds: { x: 0, y: 0, width: 1200, height: 900 }, workArea: { x: 0, y: 24, width: 1200, height: 850 } }
          ] as never,
        getCursorScreenPoint: () => ({ x: 0, y: 0 })
      },
      url,
      preload: '/app/matrix-pet-preload.js',
      signed: true
    }
  )

  const receive = (channel: string, value?: unknown) => {
    const window = windows.at(-1)!

    return handlers.get(channel)!(
      { sender: window.webContents, senderFrame: window.webContents.mainFrame } as never,
      value
    )
  }

  const open = async () => {
    await service.open()
    windows.at(-1)!.webContents.emit('did-finish-load')
  }

  return {
    service,
    ports,
    windows,
    handlers,
    receive,
    open,
    setAttention: (attention: WorkAttentionSnapshot | null) => {
      context = context && { ...context, attention }
    },
    setReducedMotion: (reducedMotion: boolean) => {
      context = context && { ...context, reducedMotion }
    },
    swap: () => {
      context = context && { ...context, scope: 'account:2' }
    },
    stop: () => {
      context = undefined
    }
  }
}

let current: ReturnType<typeof setup>
beforeEach(() => {
  vi.useFakeTimers()
  current = setup()
})
afterEach(() => {
  current.service.dispose()
  vi.useRealTimers()
})

describe('Work attention signal mapping', () => {
  it('maps waiting > working > idle from WorkHost attention counts', () => {
    expect(workSignalForAttention(null)).toBe('idle')
    expect(workSignalForAttention({ waiting: 0, finished: 2, working: 0 })).toBe('idle')
    expect(workSignalForAttention({ waiting: 0, finished: 0, working: 2 })).toBe('working')
    expect(workSignalForAttention({ waiting: 1, finished: 0, working: 2 })).toBe('waiting')
  })
})

describe('owner-level Work pop-out overlay and pet-scoped chat', () => {
  it('reacts to Work attention signals (working / waiting / idle) without any assistant room', async () => {
    current.setReducedMotion(false)
    await current.open()
    current.setAttention({ waiting: 0, finished: 0, working: 1 })
    current.service.observe()
    expect(current.windows[0]!.webContents.send.mock.calls.at(-1)![1].intent.pose).toBe('run')

    current.setAttention({ waiting: 1, finished: 0, working: 1 })
    current.service.observe()
    expect(current.windows[0]!.webContents.send.mock.calls.at(-1)![1].bubble).toEqual({ kind: 'yourTurn' })

    current.setAttention({ waiting: 0, finished: 0, working: 0 })
    current.service.observe()
    expect(current.windows[0]!.webContents.send.mock.calls.at(-1)![1].bubble).toBeUndefined()
  })

  it('sends only the pet ref and text through companion chat, never a room', async () => {
    await current.open()
    expect(current.ports.read).toHaveBeenCalledOnce()
    await current.receive(IPC.click)
    await current.receive(IPC.submit, 'Hello')
    expect(current.ports.chat).toHaveBeenCalledOnce()
    const input = current.ports.chat.mock.calls[0]![0]
    expect(input).toMatchObject({ ref: { kind: 'bundled', slug: 'gigi' }, message: 'Hello', locale: 'en' })
    expect(input.message_id).toMatch(/^[0-9a-f-]{36}$/u)
    expect(current.ports.history).toHaveBeenCalledExactlyOnceWith({ kind: 'bundled', slug: 'gigi' })
    const snapshot = current.windows[0]!.webContents.send.mock.calls.at(-1)![1]
    expect(snapshot).not.toHaveProperty('roomId')
    expect(snapshot.recent.at(-1)).toMatchObject({ role: 'pet', text: 'Mình nghe nè.' })
  })

  it('shows the answer to the panel when the reply carries no history (a first chat, or the fallback)', async () => {
    await current.open()
    await current.receive(IPC.click)
    current.ports.chat.mockResolvedValueOnce({
      ok: true,
      reply: { v: 1, reply: 'Gâu! Mình ở đây.', action: null, recent: [], messages_today: 1, daily_cap: 200 }
    })
    await current.receive(IPC.submit, 'Hello')
    const snapshot = current.windows[0]!.webContents.send.mock.calls.at(-1)![1]
    expect(snapshot.recent).toEqual([])
    expect(snapshot.unsaved.map((turn: { role: string; text: string }) => [turn.role, turn.text])).toEqual([
      ['user', 'Hello'],
      ['pet', 'Gâu! Mình ở đây.']
    ])
  })

  it('applies the returned pet action and keeps a typed refusal for the panel', async () => {
    await current.open()
    await current.receive(IPC.click)
    current.ports.chat.mockResolvedValueOnce({
      ok: true,
      reply: {
        v: 1,
        reply: 'Mình ngồi đây.',
        action: { action: 'sit' },
        recent: [{ role: 'pet', text: 'Mình ngồi đây.', at: '2026-10-27T02:00:01.000Z' }],
        messages_today: 2,
        daily_cap: 200
      }
    })
    const apply = vi.spyOn(current.service.windows, 'applyCommand')
    await current.receive(IPC.submit, 'sit')
    expect(apply).toHaveBeenCalledWith(expect.any(String), { action: 'sit' })

    current.ports.chat.mockResolvedValueOnce({ ok: false, code: 'insufficient_protons' })
    await expect(current.receive(IPC.submit, 'hello')).rejects.toThrow('insufficient_protons')
  })

  it('rejects stale scope before any pet read or window creation', async () => {
    await expect(current.service.open({ scope: 'other' })).rejects.toThrow('unavailable')
    expect(current.ports.read).not.toHaveBeenCalled()
    expect(current.windows).toHaveLength(0)
  })

  it.each(['account switch', 'runtime clear'] as const)('cannot resurrect a late open after %s', async reason => {
    let finish!: (value: WorkPetView) => void
    current.ports.read.mockImplementationOnce(
      () =>
        new Promise(resolve => {
          finish = resolve
        })
    )
    const opening = current.service.open()

    if (reason === 'account switch') {
      current.swap()
    } else {
      current.service.clear()
    }

    finish(view)
    await expect(opening).rejects.toThrow('unavailable')
    expect(current.windows).toHaveLength(0)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('fences a pending submit before it can reach the new account', async () => {
    await current.open()
    await current.receive(IPC.click)
    let finish!: (value: Awaited<ReturnType<typeof current.ports.chat>>) => void
    current.ports.chat.mockImplementationOnce(
      () =>
        new Promise(resolve => {
          finish = resolve
        })
    )
    const sending = current.receive(IPC.submit, 'Old account draft')
    current.swap()
    finish({
      ok: true,
      reply: {
        v: 1,
        reply: 'Too late.',
        action: null,
        recent: [],
        messages_today: 1,
        daily_cap: 200
      }
    })
    await expect(sending).rejects.toThrow('matrix_pet_overlay_unavailable')
    current.service.observe()
    expect(current.windows.every(window => window.destroyed)).toBe(true)
  })

  it('closes immediately via sync() when the Work pet is hidden elsewhere and never revives after clear', async () => {
    await current.open()
    current.ports.read.mockResolvedValueOnce({
      ...view,
      sprite: undefined,
      selection: { ...view.selection, pet: { ref: { kind: 'bundled', slug: 'gigi' }, enabled: false, scale: 1 } }
    })
    current.service.sync()
    await Promise.resolve()
    await Promise.resolve()
    expect(current.windows[0]!.destroyed).toBe(true)
  })

  it('refuses disabled selection and disposes every native channel on quit', async () => {
    current.ports.read.mockResolvedValueOnce({ ...view, sprite: { ...view.sprite!, enabled: false } })
    await expect(current.open()).rejects.toThrow('unavailable')
    await current.open()
    current.service.dispose()
    expect(current.handlers.size).toBe(0)
    expect(vi.getTimerCount()).toBe(0)
    await expect(current.service.open()).rejects.toThrow('unavailable')
  })

  it('P1-5(a): refuses to open and closes an existing pop-out when Work is turned off', async () => {
    await current.open()
    expect(current.windows).toHaveLength(1)
    expect(current.windows[0]!.destroyed).toBe(false)

    // Work turned off makes overlay context unavailable.
    current.stop()
    current.service.observe()
    expect(current.windows[0]!.destroyed).toBe(true)
    await expect(current.service.open()).rejects.toThrow('matrix_pet_overlay_unavailable')
    expect(current.windows).toHaveLength(1)
  })

  it('P1-5(b): isolates chat bindings across pet switches so Gigi’s delayed reply never appears on Mochi', async () => {
    const mochiView: WorkPetView = {
      ...view,
      sprite: { enabled: true, slug: 'mochi', spritesheetBase64: 'mochi-sprite', scale: 1 },
      selection: {
        ...view.selection,
        revision: 2,
        pet: { ref: { kind: 'bundled', slug: 'mochi' }, enabled: true, scale: 1 }
      }
    }

    await current.open()
    await current.receive(IPC.click)

    let resolveGigiReply!: (value: Awaited<ReturnType<MatrixPetOverlayPorts['chat']>>) => void
    current.ports.chat.mockImplementationOnce(
      () =>
        new Promise(resolve => {
          resolveGigiReply = resolve
        })
    )

    // Start sending a message to Gigi.
    const gigiSubmit = current.receive(IPC.submit, 'Hi Gigi')

    // Before Gigi answers, the owner switches their Work pet to Mochi.
    current.ports.read.mockResolvedValueOnce(mochiView)
    current.ports.history.mockResolvedValueOnce({
      ok: true as const,
      history: {
        v: 1 as const,
        pet_key: 'bundled:mochi',
        display_name: 'Mochi',
        personality: 'Cozy.',
        memory_summary: '',
        recent: [{ role: 'pet' as const, text: 'Mochi remembers.', at: '2026-10-27T01:30:00.000Z' }],
        messages_today: 0,
        daily_cap: 200 as const
      }
    })
    current.service.sync()
    await Promise.resolve()
    await Promise.resolve()
    await Promise.resolve()

    // Gigi's delayed reply arrives AFTER the switch to Mochi: it must be rejected and discarded.
    resolveGigiReply({
      ok: true as const,
      reply: {
        v: 1 as const,
        reply: 'Gigi late answer',
        action: null,
        recent: [{ role: 'pet' as const, text: 'Gigi late answer', at: '2026-10-27T02:00:01.000Z' }],
        messages_today: 1,
        daily_cap: 200 as const
      }
    })
    await expect(gigiSubmit).rejects.toThrow('matrix_pet_overlay_unavailable')

    // Latest snapshot on Mochi's overlay must contain ONLY Mochi's history, NEVER Gigi's reply.
    const activeWindow = current.windows.at(-1)!
    const latestPayload = activeWindow.webContents.send.mock.calls.at(-1)![1]
    expect(JSON.stringify(latestPayload)).not.toContain('Gigi late answer')
    expect(JSON.stringify(latestPayload)).toContain('Mochi remembers.')
  })
})
