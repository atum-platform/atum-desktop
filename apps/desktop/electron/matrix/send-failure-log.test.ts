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
      errorKind: 'connection',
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
        ' op=send phase=http outcome=failed_pending kind=connection' +
        ' http=502 errcode=M_UNKNOWN attempts=4 elapsedMs=1680 status=not_sent code=matrix_send_failed_pending'
    })
    expect(formatted!.line).not.toContain(roomId)
  })

  it('logs recoveries at info level and drops arbitrary errorKind, code, errcode, or extra fields', () => {
    const recovered = formatMatrixSendDiagnostic('human', {
      roomId: '!room:test',
      operation: 'send',
      phase: 'http',
      outcome: 'recovered_auto_retry',
      errorKind: 'connection',
      code: 'none',
      attempts: 2,
      elapsedMs: 320,
      eventStatus: 'sent'
    })

    expect(recovered?.level).toBe('info')
    expect(recovered?.line).toContain('outcome=recovered_auto_retry')

    const base = {
      roomId: '!room:test',
      operation: 'send',
      phase: 'http',
      outcome: 'failed_pending',
      errorKind: 'connection',
      code: 'matrix_send_failed_pending',
      attempts: 1,
      elapsedMs: 180,
      eventStatus: 'not_sent'
    }

    for (const bad of [
      { ...base, errorKind: 'secret body text' },
      { ...base, errorKind: 'ArbitraryIdentifierError' },
      { ...base, code: 'custom_arbitrary_code' },
      { ...base, code: 'matrix_custom_leak_secret' },
      { ...base, errcode: 'M_CUSTOM_LEAK_SECRET' },
      { ...base, body: 'private message' }
    ]) {
      expect(formatMatrixSendDiagnostic('human', bad)).toBeUndefined()
    }

    const unknownErrcode = formatMatrixSendDiagnostic('human', {
      ...base,
      errorKind: 'unknown',
      code: 'matrix_operation_failed',
      errcode: 'other'
    })

    expect(unknownErrcode?.line).toContain('kind=unknown')
    expect(unknownErrcode?.line).toContain('errcode=other')
    expect(unknownErrcode?.line).toContain('code=matrix_operation_failed')
  })
})
