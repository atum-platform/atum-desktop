// F-T1-C7: the Desktop send queue in sdk.ts (REQ-CHAT-CANT-SEND-RETRY-01) overrides
// MatrixScheduler.queueEvent / setProcessFunction per instance and reconciles events left
// detached by Room.updatePendingEvent. Pin the private matrix-js-sdk 42.4 behaviour that
// wrapper relies on, so an SDK bump that changes it fails here instead of in production.
import { createClient, EventStatus, MatrixEvent, MatrixScheduler, Room } from 'matrix-js-sdk'
import { describe, expect, it, vi } from 'vitest'

const message = (txn: string) =>
  new MatrixEvent({ type: 'm.room.message', room_id: '!room:atum.test', event_id: `~${txn}`, content: { body: txn } })

describe('matrix-js-sdk send scheduler contract', () => {
  it('keeps the overridable instance methods, statics and pending-event shape', () => {
    for (const name of ['queueEvent', 'setProcessFunction', 'getQueueForEvent', 'removeEventFromQueue'] as const) {
      expect(typeof MatrixScheduler.prototype[name]).toBe('function')
    }

    expect(MatrixScheduler.QUEUE_MESSAGES(message('a'))).toBe('message')
    expect(MatrixScheduler.QUEUE_MESSAGES(new MatrixEvent({ type: 'm.room.topic', state_key: '' }))).toBeNull()
    expect(Room.prototype.updatePendingEvent).toHaveLength(3)
    expect([
      EventStatus.QUEUED,
      EventStatus.SENDING,
      EventStatus.SENT,
      EventStatus.NOT_SENT,
      EventStatus.ENCRYPTING
    ]).toEqual(['queued', 'sending', 'sent', 'not_sent', 'encrypting'])
  })

  it('wires the client process function through the instance setProcessFunction override', () => {
    const scheduler = new MatrixScheduler()
    const original = scheduler.setProcessFunction.bind(scheduler)
    const override = vi.fn((fn: Parameters<typeof original>[0]) => original(fn))
    scheduler.setProcessFunction = override

    createClient({ baseUrl: 'https://matrix.atum.test', scheduler })

    expect(override).toHaveBeenCalledOnce()
  })

  it('keeps the head tracked while sending and clears successors when retry returns -1', async () => {
    const retry = vi.fn((_event: MatrixEvent | null, _attempts: number, _err: unknown) => -1)

    const scheduler = new MatrixScheduler(
      retry,
      event => `${MatrixScheduler.QUEUE_MESSAGES(event)}:${event.getRoomId()}`
    )

    const [head, next] = [message('head'), message('next')]
    let fail!: (err: Error) => void
    scheduler.setProcessFunction(() => new Promise((_resolve, reject) => (fail = reject)))

    const sent = [scheduler.queueEvent(head), scheduler.queueEvent(next)]
    await vi.waitFor(() => expect(fail).toBeTypeOf('function'))
    expect(scheduler.getQueueForEvent(head)).toEqual([head, next])

    const err = new Error('terminal')
    fail(err)
    await expect(sent[0]).rejects.toBe(err)
    await expect(sent[1]).rejects.toBe(err)
    expect(retry).toHaveBeenCalledWith(head, 1, err)
    expect(scheduler.getQueueForEvent(head) ?? []).toEqual([])
  })
})
