import {
  ConnectionError,
  EventStatus,
  EventType,
  HTTPError,
  M_POLL_RESPONSE,
  M_POLL_START,
  MatrixError,
  MatrixEvent,
  RelationType,
  TokenRefreshError,
  TokenRefreshLogoutError
} from 'matrix-js-sdk'
import { describe, expect, it } from 'vitest'

import { parseMatrixSendDiagnostic } from '../../shared/matrix-send-failure'
import { WORK_LEARNING_MSGTYPE } from '../../shared/work-question'

import {
  classifyMatrixSendFailure,
  isBlockedByUnsentError,
  isRetryablePendingBubbleEvent,
  MATRIX_SEND_CONNECTION_BACKOFFS_MS,
  matrixSendRetryBackoff,
  txnIdFromLocalEventId
} from './send-retry'

describe('matrixSendRetryBackoff', () => {
  it('auto-retries transient ConnectionErrors with fast bounded delays before giving up', () => {
    const err = new ConnectionError('fetch failed', new TypeError('Failed to fetch'))
    const ctx = { stopped: false, state: 'ready' as const, online: true }

    expect(matrixSendRetryBackoff(1, err, ctx)).toBe(MATRIX_SEND_CONNECTION_BACKOFFS_MS[0])
    expect(matrixSendRetryBackoff(2, err, ctx)).toBe(MATRIX_SEND_CONNECTION_BACKOFFS_MS[1])
    expect(matrixSendRetryBackoff(3, err, ctx)).toBe(MATRIX_SEND_CONNECTION_BACKOFFS_MS[2])
    expect(matrixSendRetryBackoff(4, err, ctx)).toBe(-1)
  })

  it('gives up immediately when stopped, offline, or browser reports offline', () => {
    const err = new ConnectionError('fetch failed')

    expect(matrixSendRetryBackoff(1, err, { stopped: true, state: 'ready', online: true })).toBe(-1)
    expect(matrixSendRetryBackoff(1, err, { stopped: false, state: 'offline', online: true })).toBe(-1)
    expect(matrixSendRetryBackoff(1, err, { stopped: false, state: 'ready', online: false })).toBe(-1)
  })

  it('bounds 5xx and 429 retries well inside the 30s IPC deadline and refuses non-429 4xx', () => {
    const ctx = { stopped: false, state: 'ready' as const, online: true }
    const server502 = new HTTPError('Bad gateway', 502)
    const rateLimited = new MatrixError({ errcode: 'M_LIMIT_EXCEEDED', retry_after_ms: 25_000 }, 429)
    const forbidden = new MatrixError({ errcode: 'M_FORBIDDEN' }, 403)
    const abort = new DOMException('Aborted', 'AbortError')

    expect(matrixSendRetryBackoff(1, server502, ctx)).toBeLessThanOrEqual(5_000)
    expect(matrixSendRetryBackoff(3, server502, ctx)).toBeLessThanOrEqual(5_000)
    expect(matrixSendRetryBackoff(4, server502, ctx)).toBe(-1)

    expect(matrixSendRetryBackoff(1, rateLimited, ctx)).toBe(8_000)
    expect(matrixSendRetryBackoff(4, rateLimited, ctx)).toBe(-1)

    expect(matrixSendRetryBackoff(1, forbidden, ctx)).toBe(-1)
    expect(matrixSendRetryBackoff(1, abort, ctx)).toBe(-1)
  })
})

describe('isRetryablePendingBubbleEvent', () => {
  const me = '@owner:test'

  const make = (partial: Partial<ConstructorParameters<typeof MatrixEvent>[0]>) =>
    new MatrixEvent({
      event_id: '~!room:test:m1',
      room_id: '!room:test',
      sender: me,
      type: EventType.RoomMessage,
      content: { msgtype: 'm.text', body: 'hi' },
      ...partial
    })

  it('keeps visible own pending messages, stickers, polls, and encrypted messages', () => {
    expect(isRetryablePendingBubbleEvent(make({}), me)).toBe(true)
    expect(isRetryablePendingBubbleEvent(make({ type: EventType.Sticker }), me)).toBe(true)
    expect(isRetryablePendingBubbleEvent(make({ type: M_POLL_START.name }), me)).toBe(true)
    expect(isRetryablePendingBubbleEvent(make({ type: EventType.RoomMessageEncrypted }), me)).toBe(true)
  })

  it('filters out non-bubble events so they cannot poison the room queue', () => {
    expect(
      isRetryablePendingBubbleEvent(
        make({
          content: {
            msgtype: 'm.text',
            body: '* edit',
            'm.relates_to': { rel_type: RelationType.Replace, event_id: '$orig' }
          }
        }),
        me
      )
    ).toBe(false)
    expect(isRetryablePendingBubbleEvent(make({ type: EventType.Reaction }), me)).toBe(false)
    expect(isRetryablePendingBubbleEvent(make({ type: EventType.RoomRedaction }), me)).toBe(false)
    expect(isRetryablePendingBubbleEvent(make({ type: M_POLL_RESPONSE.name }), me)).toBe(false)
    expect(
      isRetryablePendingBubbleEvent(
        make({ content: { msgtype: WORK_LEARNING_MSGTYPE, body: 'hidden' } }),
        me
      )
    ).toBe(false)
    expect(isRetryablePendingBubbleEvent(make({ event_id: '$server' }), me)).toBe(false)
    expect(isRetryablePendingBubbleEvent(make({ sender: '@other:test' }), me)).toBe(false)
  })
})

describe('classifyMatrixSendFailure & parseMatrixSendDiagnostic', () => {
  it('extracts closed diagnostic fields without ever exposing message text or private details', () => {
    const conn = classifyMatrixSendFailure(
      new ConnectionError('secret message body https://token=abc', new TypeError('Failed to fetch'))
    )

    expect(conn).toEqual({ phase: 'http', errorKind: 'ConnectionError' })

    const matrix = classifyMatrixSendFailure(
      new MatrixError({ errcode: 'M_RESOURCE_LIMIT_EXCEEDED', error: 'private host detail' }, 403)
    )

    expect(matrix).toEqual({
      phase: 'http',
      errorKind: 'MatrixError',
      httpStatus: 403,
      errcode: 'M_RESOURCE_LIMIT_EXCEEDED'
    })

    expect(classifyMatrixSendFailure(new TokenRefreshError())).toMatchObject({
      phase: 'http',
      errorKind: 'TokenRefreshError'
    })
    expect(classifyMatrixSendFailure(new TokenRefreshLogoutError())).toMatchObject({
      phase: 'http',
      errorKind: 'TokenRefreshLogoutError'
    })

    const blocked = new Error('Event blocked by other events not yet sent')
    expect(isBlockedByUnsentError(blocked)).toBe(true)
    expect(classifyMatrixSendFailure(blocked)).toEqual({
      phase: 'scheduler',
      errorKind: 'BlockedByUnsentEvent'
    })

    const encrypting = new MatrixEvent({ event_id: '~!room:test:m1', type: EventType.RoomMessage, content: {} })
    encrypting.setStatus(EventStatus.ENCRYPTING)
    expect(classifyMatrixSendFailure(new Error('megolm key secret'), 'unknown', encrypting)).toEqual({
      phase: 'encrypt',
      errorKind: 'Error'
    })
  })

  it('extracts txnId from detached local event IDs and strictly validates diagnostic payloads', () => {
    expect(txnIdFromLocalEventId('!room:test', '~!room:test:m1796632676970.1')).toBe('m1796632676970.1')
    expect(txnIdFromLocalEventId('!room:test', '$server')).toBeUndefined()
    expect(txnIdFromLocalEventId('!room:test', '~!other:test:m1')).toBeUndefined()

    const valid = {
      roomId: '!room:test',
      operation: 'send',
      phase: 'http',
      outcome: 'failed_pending',
      errorKind: 'ConnectionError_TypeError',
      code: 'matrix_send_failed_pending',
      attempts: 4,
      elapsedMs: 1850,
      eventStatus: 'not_sent'
    } as const

    expect(parseMatrixSendDiagnostic(valid)).toEqual(valid)
    expect(parseMatrixSendDiagnostic({ ...valid, extra: 'secret' })).toBeUndefined()
    expect(parseMatrixSendDiagnostic({ ...valid, errorKind: 'Error with spaces/secret' })).toBeUndefined()
    expect(parseMatrixSendDiagnostic({ ...valid, errcode: 'not_a_matrix_code' })).toBeUndefined()
    expect(parseMatrixSendDiagnostic({ ...valid, roomId: 'not-a-room' })).toBeUndefined()
  })
})
