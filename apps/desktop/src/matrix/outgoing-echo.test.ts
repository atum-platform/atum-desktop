import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { MatrixMessage } from '../../shared/matrix'

import {
  $outgoingEchoes,
  addOutgoingEcho,
  dropOutgoingEchoes,
  type MatrixEchoPlace,
  type MatrixOutgoingEcho,
  pendingOutgoingEchoes,
  settleOutgoingEcho
} from './outgoing-echo'

const roomId = '!room:test'
const me = '@owner:test'
const place: MatrixEchoPlace = { accountUserId: me, roomId }

const own = (id: string, body: string, timestamp: number, patch: Partial<MatrixMessage> = {}): MatrixMessage => ({
  id,
  sender: me,
  body,
  timestamp,
  own: true,
  encrypted: true,
  decryptionFailed: false,
  pending: false,
  failed: false,
  attachment: false,
  ...patch
})

const echo = (body: string, patch: Partial<Omit<MatrixOutgoingEcho, 'id' | 'createdAt'>> = {}, now = 5_000) =>
  addOutgoingEcho({ accountUserId: me, roomId, body, ...patch }, now)

const pending = (messages: readonly MatrixMessage[] = [], at = place) =>
  pendingOutgoingEchoes(messages, $outgoingEchoes.get(), at)

beforeEach(() => {
  vi.useFakeTimers()
  $outgoingEchoes.set([])
})

afterEach(() => {
  vi.useRealTimers()
})

describe('your message shows the moment you press Send', () => {
  it('draws a pending message of yours at once', () => {
    const id = echo('Hi Luna', { transactionId: 'atum-m-aaaaaaaa' })
    const { pending: shown, gone } = pending([own('$old', 'Earlier', 1_000)])

    expect(shown).toEqual([
      expect.objectContaining({ id, body: 'Hi Luna', own: true, pending: true, failed: false, sender: me, timestamp: 5_000 })
    ])
    expect(gone).toEqual([])
  })

  it('carries the message it answers and its mentions, so nothing jumps when the real one lands', () => {
    echo('Yes', { replyTo: '$asked', mentions: { userIds: ['@linh:test'], room: false } })
    echo('Plain', {}, 5_001)
    const [answer, plain] = pending().pending

    expect(answer).toMatchObject({ replyTo: '$asked', mentions: { userIds: ['@linh:test'], room: false } })
    expect(plain).not.toHaveProperty('replyTo')
    expect(plain).not.toHaveProperty('mentions')
  })

  it('only in the room and thread it was sent in', () => {
    echo('Room', { roomId: '!other:test' })
    echo('Thread', { threadRootId: '$root' })

    expect(pending().pending).toEqual([])
    expect(pending([], { ...place, threadRootId: '$root' }).pending.map(message => message.body)).toEqual(['Thread'])
    expect(pending([], { ...place, roomId: '!other:test' }).pending.map(message => message.body)).toEqual(['Room'])
    expect($outgoingEchoes.get()).toHaveLength(2)
  })

  it("gives way to the SDK's own row with its transaction, pending, failed or synced", () => {
    for (const patch of [{ pending: true }, { failed: true }, { sent: true as const }]) {
      $outgoingEchoes.set([])
      const id = echo('ok', { transactionId: 'atum-m-own-txn-1' })
      const { pending: shown, gone } = pending([own('~sdk', 'ok', 5_010, { transactionId: 'atum-m-own-txn-1', ...patch })])

      expect(shown).toEqual([])
      expect(gone).toEqual([id])
    }
  })

  it('never matches by words or time: two identical messages each wait for their own transaction', () => {
    const first = echo('ok', { transactionId: 'atum-m-first-001' }, 5_000)
    const second = echo('ok', { transactionId: 'atum-m-second-01' }, 5_001)

    // Same words, sent no earlier, but a different (or no) transaction: neither echo gives way.
    const strangers = [
      own('$older', 'ok', 1_000),
      own('$later', 'ok', 5_002),
      own('~other', 'ok', 5_003, { pending: true, transactionId: 'atum-m-someone-else' })
    ]

    expect(pending(strangers).pending.map(message => message.id)).toEqual([first, second])

    const { pending: shown, gone } = pending([...strangers, own('~one', 'ok', 5_004, { transactionId: 'atum-m-first-001' })])
    expect(shown.map(message => message.id)).toEqual([second])
    expect(gone).toEqual([first])
  })

  it("never gives way to someone else's message with the same transaction", () => {
    echo('ok', { transactionId: 'atum-m-shared-01' })

    expect(pending([own('$x', 'ok', 5_010, { own: false, sender: '@linh:test', transactionId: 'atum-m-shared-01' })]).pending).toHaveLength(1)
  })

  it('gives way to its local turn or event once main names it, and not before', () => {
    const turn = echo('Hi Luna')
    const cloud = echo('Hello cloud', {}, 5_001)
    const rows = [own('local-q-turn-1', 'Hi Luna', 5_002, { turn: 'turn-1' }), own('$cloud', 'Hello cloud', 5_003)]

    expect(pending(rows).gone).toEqual([])
    settleOutgoingEcho(turn, { turnId: 'turn-1' })
    settleOutgoingEcho(cloud, { eventId: '$cloud' })
    expect(pending(rows)).toEqual({ pending: [], gone: [turn, cloud] })
  })

  it("lets another account's echoes go on an account switch, and none while no one is signed in", () => {
    const mine = echo('Mine', { transactionId: 'atum-m-mine-0001' })
    const theirs = echo('Theirs', { accountUserId: '@other:test', roomId: '!elsewhere:test' })

    expect(pending([], { accountUserId: '', roomId })).toEqual({ pending: [], gone: [] })
    expect(pending([], { accountUserId: '@other:test', roomId })).toEqual({ pending: [], gone: [mine] })
    expect(pending()).toEqual({ pending: [expect.objectContaining({ id: mine })], gone: [theirs] })
  })

  it('keeps waiting with no timer and is never marked failed', () => {
    const id = echo('Hi', { transactionId: 'atum-m-waiting-1' })

    expect(vi.getTimerCount()).toBe(0)
    vi.advanceTimersByTime(60 * 60_000)
    expect(pending().pending).toEqual([expect.objectContaining({ id, pending: true, failed: false })])

    dropOutgoingEchoes([id])
    expect($outgoingEchoes.get()).toEqual([])
  })
})
