import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { MatrixSnapshot, MatrixUiBridge } from '../../shared/matrix'
import { MATRIX_UI_ORIGIN, MATRIX_UI_URL, type MatrixUiControlState } from '../../shared/matrix-display-port'
import { createMatrixSnapshotEncoder, type MatrixSnapshotUpdate } from '../../shared/matrix-snapshot-lanes'

import { MATRIX_DISPLAY_HANDOFF_WAIT_MS, MATRIX_SNAPSHOT_RESYNC_WAIT_MS, subscribeMatrixSnapshots } from './snapshot-subscription'

const snapshot = (userId: string, extra: Partial<MatrixSnapshot> = {}): MatrixSnapshot => ({
  state: 'ready',
  identity: { userId, deviceId: 'DEV' },
  rooms: [],
  roomId: null,
  messages: [],
  error: null,
  ...extra
})

function bridge() {
  let push!: (update: MatrixSnapshotUpdate) => void
  const snapshotResync = vi.fn(async () => {})
  const unsubscribe = vi.fn()

  return {
    snapshotResync,
    unsubscribe,
    push: (update: MatrixSnapshotUpdate) => push(update),
    value: {
      subscribe: vi.fn(() => () => {}),
      subscribeUpdates: (listener: (update: MatrixSnapshotUpdate) => void) => {
        push = listener

        return unsubscribe
      },
      snapshotResync
    }
  }
}

let generation = 0
const encoder = () => createMatrixSnapshotEncoder(`main.${++generation}`)

describe('the window’s split snapshot subscription (M-C2)', () => {
  it('asks for a fresh full snapshot on (re)load and hydrates from it', () => {
    const b = bridge()
    const seen: MatrixSnapshot[] = []
    subscribeMatrixSnapshots(b.value, value => seen.push(value))

    expect(b.snapshotResync).toHaveBeenCalledTimes(1)

    const lanes = encoder()
    const first = snapshot('@owner:test', { rooms: [{ id: '!a:test', name: 'A', membership: 'join', encrypted: true }] })
    b.push(lanes.encode(first)!)
    b.push(lanes.ephemeral({ roomId: null, roomTyping: { '!a:test': ['@friend:test'] } })!)

    expect(seen).toHaveLength(2)
    expect(seen[1]?.rooms[0]?.typing).toEqual(['@friend:test'])
  })

  it('never merges a delta from a stale account or session, and asks again once', () => {
    const b = bridge()
    const seen: MatrixSnapshot[] = []
    subscribeMatrixSnapshots(b.value, value => seen.push(value))

    const old = encoder()
    const current = encoder()
    const a = snapshot('@a:test')
    old.encode(a)
    b.push(current.encode(snapshot('@b:test'))!)
    // An update from account A's generation arrives after B's full snapshot.
    b.push(old.encode({ ...a, roomId: '!leak:test' })!)
    b.push(old.encode({ ...a, roomId: '!leak2:test' })!)

    expect(seen.map(value => value.identity?.userId)).toEqual(['@b:test'])
    // One ask on load, one after the first refused delta; not one per refused delta.
    expect(b.snapshotResync).toHaveBeenCalledTimes(2)

    // The answer is a new full snapshot: the window starts over from it.
    b.push(current.full(snapshot('@b:test', { roomId: '!b:test' })))
    expect(seen.at(-1)?.roomId).toBe('!b:test')
  })

  it('lets the next refused delta ask again when an ask fails or never delivers (Sol R1 P2)', async () => {
    vi.useFakeTimers()

    try {
      const b = bridge()
      b.snapshotResync.mockRejectedValueOnce(new Error('main busy'))
      subscribeMatrixSnapshots(b.value, () => {})
      await vi.advanceTimersByTimeAsync(0)

      const stale = encoder()
      stale.encode(snapshot('@x:test'))
      // The failed ask lapsed: a refused delta asks again at once.
      b.push(stale.encode(snapshot('@x:test', { roomId: '!r:test' }))!)
      expect(b.snapshotResync).toHaveBeenCalledTimes(2)

      // This ask is accepted but no full snapshot comes: it lapses after its wait.
      b.push(stale.encode(snapshot('@x:test', { roomId: '!s:test' }))!)
      expect(b.snapshotResync).toHaveBeenCalledTimes(2)
      await vi.advanceTimersByTimeAsync(MATRIX_SNAPSHOT_RESYNC_WAIT_MS)
      b.push(stale.encode(snapshot('@x:test', { roomId: '!t:test' }))!)
      expect(b.snapshotResync).toHaveBeenCalledTimes(3)
    } finally {
      vi.useRealTimers()
    }
  })

  it('falls back to whole snapshots on a bridge without split delivery', () => {
    const subscribe = vi.fn(() => () => {})
    const listener = vi.fn()

    subscribeMatrixSnapshots({ subscribe }, listener)

    expect(subscribe).toHaveBeenCalledWith(listener)
  })
})

// Owner report REQ-DESKTOP-CHAT-SWITCH-FLASH-01: "theres a flashing behavior when i switch between chats".
// Main's control state and the SDK's display move to a new selection over two channels, never together.
describe('the hand-off from one chat to the next over the direct display port', () => {
  const GENERATION = 'gen-1'
  const rooms = ['!a:test', '!b:test'].map(id => ({ id, name: id, membership: 'join' as const, encrypted: true }))

  async function connected() {
    let control!: (state: MatrixUiControlState) => void
    let expected!: (envelope: unknown) => void
    let revoke!: (value: { generation: string; reason: string }) => void
    let deliver!: (event: unknown) => void
    const envelope = { version: 1, role: 'ui', generation: GENERATION, challengeId: 'c1', docNonce: 'n1' }

    const fakeWindow = {
      location: { href: MATRIX_UI_URL },
      addEventListener: (type: string, listener: (event: unknown) => void) => {
        if (type === 'message') { deliver = listener }
      },
      removeEventListener: () => {}
    } as Record<string, unknown>

    fakeWindow.top = fakeWindow
    vi.stubGlobal('window', fakeWindow)

    const closed: (() => void)[] = []

    const port = {
      onmessage: null as ((event: unknown) => void) | null,
      addEventListener: (_type: string, listener: () => void) => closed.push(listener),
      start: () => {},
      close: () => {},
      postMessage: () => {}
    }

    const seen: MatrixSnapshot[] = []

    const displayPort = {
      signalReady: async () => {},
      requestChallenge: async () => null,
      acceptPort: async () => true,
      ackRevoke: () => {},
      readControlState: async () => null,
      onChallenge: () => () => {},
      onPortExpected: (listener: typeof expected) => {
        expected = listener

        return () => {}
      },
      onRevoke: (listener: typeof revoke) => {
        revoke = listener

        return () => {}
      },
      onControlState: (listener: typeof control) => {
        control = listener

        return () => {}
      }
    }

    const stop = subscribeMatrixSnapshots(
      { subscribe: () => () => {}, displayPort } as unknown as MatrixUiBridge,
      value => seen.push(value)
    )

    expected(envelope)
    deliver({ source: fakeWindow, origin: MATRIX_UI_ORIGIN, isTrusted: true, ports: [port], data: envelope })
    await vi.advanceTimersByTimeAsync(0)
    const lanes = encoder()

    return {
      seen,
      stop,
      lose: () => closed.forEach(each => each()),
      revoke: (reason: string) => revoke({ generation: GENERATION, reason }),
      control: (revision: number, extra: Partial<MatrixUiControlState> = {}) =>
        control({
          version: 1,
          displayGeneration: GENERATION,
          scopeKey: 'scope',
          decisionRevision: revision,
          selectionRevision: revision,
          clearChat: false,
          personalPaginateRoomId: null,
          host: { state: 'ready', identity: { userId: '@owner:test', deviceId: 'DEV' }, error: null },
          ...extra
        } as MatrixUiControlState),
      display: (revision: number, roomId: string) =>
        port.onmessage!({
          ports: [],
          data: {
            kind: 'displayUpdate',
            generation: GENERATION,
            scopeKey: 'scope',
            decisionRevision: revision,
            selectionRevision: revision,
            update: lanes.full(snapshot('@owner:test', { rooms, roomId }))
          }
        })
    }
  }

  const frames = (seen: MatrixSnapshot[]) => seen.map(value => [value.roomId, value.rooms.length])

  beforeEach(() => void vi.useFakeTimers())
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('goes A → B → A with no empty window in between, whichever half arrives first', async () => {
    const link = await connected()
    link.control(1)
    link.display(1, '!a:test')
    link.seen.length = 0

    // Main's control state first, the usual order.
    link.control(2)
    expect(link.seen).toEqual([])
    link.display(2, '!b:test')
    // The SDK's display first.
    link.display(3, '!a:test')
    link.control(3)

    expect(frames(link.seen)).toEqual([
      ['!b:test', 2],
      ['!a:test', 2]
    ])
    await vi.advanceTimersByTimeAsync(MATRIX_DISPLAY_HANDOFF_WAIT_MS * 2)
    expect(link.seen).toHaveLength(2)
    link.stop()
  })

  it('shows no chat when the next display never comes, and recovers when it does', async () => {
    const link = await connected()
    link.control(1)
    link.display(1, '!a:test')
    link.control(2)
    await vi.advanceTimersByTimeAsync(MATRIX_DISPLAY_HANDOFF_WAIT_MS - 1)
    expect(link.seen.at(-1)?.roomId).toBe('!a:test')

    await vi.advanceTimersByTimeAsync(1)
    expect(frames(link.seen).at(-1)).toEqual([null, 0])
    link.display(2, '!b:test')
    expect(frames(link.seen).at(-1)).toEqual(['!b:test', 2])
    link.stop()
  })

  it.each<[string, (link: Awaited<ReturnType<typeof connected>>) => void]>([
    ['a cleared chat', link => link.control(2, { clearChat: true })],
    ['another scope', link => link.control(2, { scopeKey: 'other' })],
    ['another port generation', link => link.control(2, { displayGeneration: 'gen-2' })],
    ['a lost port', link => link.lose()],
    ['a sign-out', link => link.revoke('sign_out')]
  ])('never holds the last chat through %s', async (_name, end) => {
    const link = await connected()
    link.control(1)
    link.display(1, '!a:test')
    expect(link.seen.at(-1)?.roomId).toBe('!a:test')

    end(link)
    expect(frames(link.seen).at(-1)).toEqual([null, 0])
    link.stop()
  })

  it('empties at once when the chat is cleared while a hand-off is waiting', async () => {
    const link = await connected()
    link.control(1)
    link.display(1, '!a:test')
    link.control(2)
    link.control(3, { clearChat: true })
    expect(frames(link.seen).at(-1)).toEqual([null, 0])
    link.stop()
  })
})
