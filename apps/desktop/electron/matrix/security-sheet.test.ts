import { describe, expect, it } from 'vitest'

import type { MatrixSnapshot } from '../../shared/matrix'
import {
  parseMatrixSecuritySheetActionRequest,
  parseMatrixSecuritySheetIntent,
  sanitizeMatrixSecurityForUi,
  sanitizeMatrixSnapshotForUi,
  sanitizeMatrixSnapshotUpdateForUi,
  stripNestedUiSecrets
} from '../../shared/matrix-security-sheet'
import { createMatrixSnapshotEncoder } from '../../shared/matrix-snapshot-lanes'

import { matrixSecuritySheetCsp } from './security-sheet'

const SENTINEL_KEY = 'EsTc SENT INEL KEY0 1111 2222 3333 4444 5555 6666'

describe('C4B-1 §3.1 normal-UI secret stripping and isolated security sheet contracts', () => {
  it('strips verification decimals/emoji and approval numbers/choices from every normal UI security view', () => {
    const raw = {
      recovery: 'idle',
      storage: 'present',
      kept: true,
      custody: 'device',
      verification: {
        id: 'v-1',
        userId: '@bob:test',
        deviceId: 'DEVB',
        flowId: 'txn-1',
        incoming: true,
        state: 'compare',
        decimals: [1234, 5678, 9012],
        emoji: [['🐶', 'Dog']],
        extraSecret: SENTINEL_KEY
      },
      approval: {
        role: 'approve',
        state: 'compare',
        since: 100,
        deviceName: 'Mac mini',
        numbers: [1036, 4349, 6060],
        choices: [
          [1036, 2011, 3322],
          [1036, 4349, 6060],
          [1036, 7488, 8190]
        ]
      },
      recoveryKey: SENTINEL_KEY
    }

    const sanitized = sanitizeMatrixSecurityForUi(raw)!

    expect(sanitized.verification).toEqual({
      id: 'v-1',
      userId: '@bob:test',
      deviceId: 'DEVB',
      flowId: 'txn-1',
      incoming: true,
      state: 'compare'
    })
    expect(sanitized.approval).toEqual({
      role: 'approve',
      state: 'compare',
      since: 100,
      deviceName: 'Mac mini'
    })
    const serialized = JSON.stringify(sanitized)
    expect(serialized).not.toContain('1234')
    expect(serialized).not.toContain('1036')
    expect(serialized).not.toContain('Dog')
    expect(serialized).not.toContain(SENTINEL_KEY)
    expect(serialized).not.toContain('decimals')
    expect(serialized).not.toContain('emoji')
    expect(serialized).not.toContain('numbers')
    expect(serialized).not.toContain('choices')
  })

  it('recursively strips forbidden secret fields from nested objects across full and delta snapshot updates', () => {
    const encoder = createMatrixSnapshotEncoder('test')
    const base: MatrixSnapshot = {
      state: 'ready',
      identity: { userId: '@alice:test', deviceId: 'A' },
      rooms: [
        {
          id: '!r:test',
          name: 'Room',
          membership: 'join',
          encrypted: true,
          // Simulated stray nested leakage attempt:
          ...({ decimals: [9999, 8888, 7777], accessToken: 'tok-sentinel', recoveryKey: SENTINEL_KEY } as Record<string, unknown>)
        }
      ],
      roomId: '!r:test',
      messages: [],
      error: null,
      security: {
        recovery: 'idle',
        verification: {
          id: 'v1',
          userId: '@bob:test',
          deviceId: 'B',
          incoming: false,
          state: 'compare',
          decimals: [1111, 2222, 3333],
          emoji: [['🐱', 'Cat']]
        }
      }
    }

    const full = sanitizeMatrixSnapshotUpdateForUi(encoder.full(base))
    const fullText = JSON.stringify(full)
    expect(fullText).not.toContain('9999')
    expect(fullText).not.toContain('1111')
    expect(fullText).not.toContain('tok-sentinel')
    expect(fullText).not.toContain(SENTINEL_KEY)

    const sanitizedWhole = sanitizeMatrixSnapshotForUi(base)
    expect(sanitizedWhole.security?.verification?.decimals).toBeUndefined()
    expect(sanitizedWhole.security?.verification?.emoji).toBeUndefined()
  })

  it('strips nested custody data beyond the previous depth limit in both full and patch deliveries', () => {
    let nested: unknown = { kept: { key: SENTINEL_KEY }, ownerRecoveryKey: SENTINEL_KEY, storageKey: SENTINEL_KEY }
    for (let i = 0; i < 12; i++) { nested = { child: nested } }
    const encoder = createMatrixSnapshotEncoder('deep')
    const base: MatrixSnapshot = {
      state: 'ready', identity: { userId: '@owner:test', deviceId: 'A' }, rooms: [], roomId: null, messages: [], error: null
    }
    const room = { id: '!room:test', name: 'a', membership: 'join', encrypted: true, nested }
    encoder.full(base)
    const patch = encoder.encode({ ...base, rooms: [room] })!
    expect(patch.kind).toBe('delta')
    expect(JSON.stringify(sanitizeMatrixSnapshotUpdateForUi(patch))).not.toContain(SENTINEL_KEY)
    expect(JSON.stringify(sanitizeMatrixSnapshotForUi({ ...base, rooms: [room] }))).not.toContain(SENTINEL_KEY)
  })

  it('preserves status, model picker and clarification display fields while stripping nested SAS', () => {
    const display = {
      status: { dnd: false, emoji: '🌱' },
      models: { recommended: 'model', choices: [{ id: 'model' }] },
      clarification: { kind: 'clarify', choices: ['one', 'two'] }
    }
    expect(stripNestedUiSecrets(display)).toBe(display)
    expect(stripNestedUiSecrets({
      verification: { dnd: false, emoji: '🌱' },
      approval: { kind: 'clarify', choices: ['secret'] }
    })).toEqual({ verification: { dnd: false }, approval: { kind: 'clarify' } })
  })

  it('strictly validates security sheet intents and bound action requests', () => {
    expect(parseMatrixSecuritySheetIntent({ kind: 'recoveryWriteDown' })).toEqual({ kind: 'recoveryWriteDown' })
    expect(parseMatrixSecuritySheetIntent({ kind: 'verification', id: 'req-1' })).toEqual({
      kind: 'verification',
      id: 'req-1'
    })
    expect(() => parseMatrixSecuritySheetIntent({ kind: 'recoveryReveal' })).toThrow('matrix_security_sheet_invalid')
    expect(() => parseMatrixSecuritySheetIntent({ kind: 'approval', extra: true })).toThrow(
      'matrix_security_sheet_invalid'
    )

    const validAction = parseMatrixSecuritySheetActionRequest({
      version: 1,
      token: 'a'.repeat(32),
      operationId: 'op-12345678',
      action: { kind: 'approvalPick', index: 1 }
    })
    expect(validAction.action).toEqual({ kind: 'approvalPick', index: 1 })
    expect(() => parseMatrixSecuritySheetActionRequest({
      ...validAction, action: Object.create({ kind: 'approvalConfirm' })
    })).toThrow('matrix_security_sheet_invalid')

    expect(() =>
      parseMatrixSecuritySheetActionRequest({
        version: 1,
        token: 'a'.repeat(32),
        operationId: 'op-12345678',
        action: { kind: 'approvalPick', index: 9 }
      })
    ).toThrow('matrix_security_sheet_invalid')

    expect(() =>
      parseMatrixSecuritySheetActionRequest({
        version: 1,
        token: 'a'.repeat(32),
        operationId: 'op-12345678',
        action: { kind: 'sdkConfig' }
      })
    ).toThrow('matrix_security_sheet_invalid')
  })

  it('locks down the security sheet CSP with zero network, frames, eval, or remote media', () => {
    const csp = matrixSecuritySheetCsp()
    expect(csp).toContain("default-src 'none'")
    expect(csp).toContain("script-src 'self'")
    expect(csp).toContain("connect-src 'none'")
    expect(csp).toContain("frame-src 'none'")
    expect(csp).not.toContain('unsafe-eval')
    expect(csp).not.toContain('http:')
    expect(csp).not.toContain('https:')
  })
})
