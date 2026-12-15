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

import {
  parseMatrixSendDiagnostic,
  sanitizeMatrixSendCode,
  sanitizeMatrixSendErrcode,
  sanitizeMatrixSendErrorKind
} from '../../shared/matrix-send-failure'
import { WORK_LEARNING_MSGTYPE } from '../../shared/work-question'

import {
  classifyMatrixSendFailure,
  isBlockedByUnsentError,
  isRetryablePendingBubbleEvent,
  MATRIX_SEND_CONNECTION_BACKOFFS_MS,
  MATRIX_SEND_REQUEST_TIMEOUT_MS,
  MATRIX_SEND_RETRY_BUDGET_MS,
  matrixSendAttemptTimeoutMs,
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

  it('enforces the total retry deadline budget so stalled PUTs settle well inside the 30s IPC limit', () => {
    const ctx = {
      stopped: false,
      state: 'ready' as const,
      online: true,
      retryBudgetMs: MATRIX_SEND_RETRY_BUDGET_MS,
      attemptTimeoutMs: MATRIX_SEND_REQUEST_TIMEOUT_MS
    }
    const timeoutConn = new ConnectionError('fetch failed', new DOMException('timed out', 'TimeoutError'))

    // Attempt 1 hung for 10s -> 10s + 150ms + 10s = 20.15s <= 22s -> allows one fresh retry.
    expect(matrixSendRetryBackoff(1, timeoutConn, { ...ctx, elapsedMs: 10_000 })).toBe(150)

    // Attempt 2 also hung for 10s -> 20.15s + 450ms + 10s > 22s -> gives up immediately.
    expect(matrixSendRetryBackoff(2, timeoutConn, { ...ctx, elapsedMs: 20_150 })).toBe(-1)

    // Slow 429 that would cross the budget also gives up immediately.
    const rateLimited = new MatrixError({ errcode: 'M_LIMIT_EXCEEDED', retry_after_ms: 8_000 }, 429)

    expect(matrixSendRetryBackoff(1, rateLimited, { ...ctx, elapsedMs: 5_000 })).toBe(-1)

    // Already-exhausted budget refuses any retry even with zero attempt timeout.
    expect(matrixSendRetryBackoff(1, timeoutConn, { ...ctx, elapsedMs: MATRIX_SEND_RETRY_BUDGET_MS, attemptTimeoutMs: 0 })).toBe(-1)
  })

  it('clamps per-attempt send timeouts to the remaining wall-clock budget and fails fast when exhausted', () => {
    expect(matrixSendAttemptTimeoutMs(0)).toBe(MATRIX_SEND_REQUEST_TIMEOUT_MS)
    expect(matrixSendAttemptTimeoutMs(12_000)).toBe(MATRIX_SEND_REQUEST_TIMEOUT_MS)
    expect(matrixSendAttemptTimeoutMs(20_100)).toBe(MATRIX_SEND_RETRY_BUDGET_MS - 20_100)
    expect(matrixSendAttemptTimeoutMs(MATRIX_SEND_RETRY_BUDGET_MS)).toBe(0)
    expect(matrixSendAttemptTimeoutMs(MATRIX_SEND_RETRY_BUDGET_MS + 500)).toBe(0)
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
    for (const type of [EventType.RoomMessage, EventType.Sticker, M_POLL_START.name]) {
      expect(isRetryablePendingBubbleEvent(make({ type, content: { 'io.atum.voice_transcript': null } }), me)).toBe(false)
    }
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

    expect(conn).toEqual({ phase: 'http', errorKind: 'connection' })

    const connTimeout = classifyMatrixSendFailure(
      new ConnectionError('fetch failed', new DOMException('secret timeout text', 'TimeoutError'))
    )

    expect(connTimeout).toEqual({ phase: 'http', errorKind: 'timeout' })

    const matrix = classifyMatrixSendFailure(
      new MatrixError({ errcode: 'M_RESOURCE_LIMIT_EXCEEDED', error: 'private host detail' }, 403)
    )

    expect(matrix).toEqual({
      phase: 'http',
      errorKind: 'matrix_error',
      httpStatus: 403,
      errcode: 'M_RESOURCE_LIMIT_EXCEEDED'
    })

    const customErrcode = classifyMatrixSendFailure(
      new MatrixError({ errcode: 'M_CUSTOM_LEAK_SECRET', error: 'secret body text' }, 400)
    )

    expect(customErrcode).toEqual({
      phase: 'http',
      errorKind: 'matrix_error',
      httpStatus: 400,
      errcode: 'other'
    })

    expect(classifyMatrixSendFailure(new TokenRefreshError())).toEqual({
      phase: 'http',
      errorKind: 'token_refresh'
    })
    expect(classifyMatrixSendFailure(new TokenRefreshLogoutError())).toEqual({
      phase: 'http',
      errorKind: 'token_logout'
    })

    const blocked = new Error('Event blocked by other events not yet sent')
    expect(isBlockedByUnsentError(blocked)).toBe(true)
    expect(classifyMatrixSendFailure(blocked)).toEqual({
      phase: 'scheduler',
      errorKind: 'blocked'
    })

    expect(classifyMatrixSendFailure(new Error('matrix_offline'))).toEqual({
      phase: 'precheck',
      errorKind: 'offline'
    })

    const encrypting = new MatrixEvent({ event_id: '~!room:test:m1', type: EventType.RoomMessage, content: {} })
    encrypting.setStatus(EventStatus.ENCRYPTING)
    expect(classifyMatrixSendFailure(new Error('megolm key secret'), 'unknown', encrypting)).toEqual({
      phase: 'encrypt',
      errorKind: 'crypto'
    })

    const customError = new Error('secret body text')
    customError.name = 'CustomLeakedErrorName'
    expect(classifyMatrixSendFailure(customError, 'http')).toEqual({
      phase: 'http',
      errorKind: 'unknown'
    })
  })

  it('coerces arbitrary errorKind, code, and errcode inputs to closed enum values and rejects them at parseMatrixSendDiagnostic', () => {
    expect(txnIdFromLocalEventId('!room:test', '~!room:test:m1796632676970.1')).toBe('m1796632676970.1')
    expect(txnIdFromLocalEventId('!room:test', '$server')).toBeUndefined()
    expect(txnIdFromLocalEventId('!room:test', '~!other:test:m1')).toBeUndefined()

    expect(sanitizeMatrixSendErrorKind('secret body text')).toBe('unknown')
    expect(sanitizeMatrixSendErrorKind('ConnectionError_Custom')).toBe('unknown')
    expect(sanitizeMatrixSendCode('secret body text')).toBe('matrix_operation_failed')
    expect(sanitizeMatrixSendCode('custom_arbitrary_code')).toBe('matrix_operation_failed')
    expect(sanitizeMatrixSendCode('matrix_custom_leak_secret')).toBe('matrix_operation_failed')
    expect(sanitizeMatrixSendErrcode('M_CUSTOM_LEAK_SECRET')).toBe('other')
    expect(sanitizeMatrixSendErrcode('secret body text')).toBe('other')
    expect(sanitizeMatrixSendErrcode('M_FORBIDDEN')).toBe('M_FORBIDDEN')

    const valid = {
      roomId: '!room:test',
      operation: 'send',
      phase: 'http',
      outcome: 'failed_pending',
      errorKind: 'connection',
      code: 'matrix_send_failed_pending',
      attempts: 4,
      elapsedMs: 1850,
      eventStatus: 'not_sent'
    } as const

    expect(parseMatrixSendDiagnostic(valid)).toEqual(valid)
    expect(parseMatrixSendDiagnostic({ ...valid, errcode: 'other' })).toEqual({ ...valid, errcode: 'other' })
    expect(parseMatrixSendDiagnostic({ ...valid, extra: 'secret' })).toBeUndefined()
    expect(parseMatrixSendDiagnostic({ ...valid, errorKind: 'secret body text' })).toBeUndefined()
    expect(parseMatrixSendDiagnostic({ ...valid, errorKind: 'ConnectionError_Custom' })).toBeUndefined()
    expect(parseMatrixSendDiagnostic({ ...valid, code: 'custom_arbitrary_code' })).toBeUndefined()
    expect(parseMatrixSendDiagnostic({ ...valid, code: 'matrix_secret_leak' })).toBeUndefined()
    expect(parseMatrixSendDiagnostic({ ...valid, errcode: 'M_CUSTOM_LEAK_SECRET' })).toBeUndefined()
    expect(parseMatrixSendDiagnostic({ ...valid, errcode: 'not_a_matrix_code' })).toBeUndefined()
    expect(parseMatrixSendDiagnostic({ ...valid, roomId: 'not-a-room' })).toBeUndefined()
  })
})
