import { describe, expect, it } from 'vitest'

import { formatMatrixSendDiagnostic } from './send-failure-log'
import { matrixRoomLogHash } from './undecryptable-log'

describe('formatMatrixSendDiagnostic', () => {
  it('formats a privacy-safe diagnostic line with hashed room ID and closed protocol scalars', () => {
    const roomId = '!rTyicGBiFxUyoVCZEb:chat.atumplatform.com'

    const formatted = formatMatrixSendDiagnostic('human', {
      roomId,
      operation: 'send',
      phase: 'http',
      outcome: 'failed_pending',
      errorKind: 'ConnectionError_TypeError',
      code: 'matrix_send_failed_pending',
      attempts: 4,
      elapsedMs: 1680,
      eventStatus: 'not_sent',
      httpStatus: 502,
      errcode: 'M_UNKNOWN'
    })

    expect(formatted).toEqual({
      level: 'warn',
      line:
        `[Matrix] send diagnostic host=human room=${matrixRoomLogHash(roomId)}` +
        ' op=send phase=http outcome=failed_pending kind=ConnectionError_TypeError' +
        ' http=502 errcode=M_UNKNOWN attempts=4 elapsedMs=1680 status=not_sent code=matrix_send_failed_pending'
    })
    expect(formatted!.line).not.toContain(roomId)
  })

  it('logs recoveries at info level and drops malformed or leaky observations', () => {
    const recovered = formatMatrixSendDiagnostic('human', {
      roomId: '!room:test',
      operation: 'send',
      phase: 'http',
      outcome: 'recovered_auto_retry',
      errorKind: 'ConnectionError',
      code: 'none',
      attempts: 2,
      elapsedMs: 320,
      eventStatus: 'sent'
    })

    expect(recovered?.level).toBe('info')
    expect(recovered?.line).toContain('outcome=recovered_auto_retry')

    expect(
      formatMatrixSendDiagnostic('human', {
        roomId: '!room:test',
        operation: 'send',
        phase: 'http',
        outcome: 'failed_pending',
        errorKind: 'secret body text',
        code: 'matrix_send_failed_pending',
        attempts: 1,
        elapsedMs: 180,
        eventStatus: 'not_sent'
      })
    ).toBeUndefined()

    expect(
      formatMatrixSendDiagnostic('human', {
        roomId: '!room:test',
        operation: 'send',
        phase: 'http',
        outcome: 'failed_pending',
        errorKind: 'ConnectionError',
        code: 'matrix_send_failed_pending',
        attempts: 1,
        elapsedMs: 180,
        eventStatus: 'not_sent',
        body: 'private message'
      })
    ).toBeUndefined()
  })
})
