import { describe, expect, it } from 'vitest'

import { appManageTarget, appManageTargetHolds } from './app-manage-target'

const target = { scope: 'acct:1', userId: '@o:test', deviceId: 'DEVICE', roomId: '!dm:test', appVersionId: 'v1' }

describe('the management dialog binding main checks (review R1 P1-5)', () => {
  it('reads exactly the five fields, and nothing more or less', () => {
    expect(appManageTarget(target)).toEqual(target)
    expect(appManageTarget({ ...target, roomId: null })).toEqual({ ...target, roomId: null })

    for (const bad of [
      null,
      'acct:1',
      [target],
      { ...target, extra: 1 },
      { ...target, scope: '' },
      { ...target, userId: 7 },
      { ...target, roomId: undefined },
      { ...target, appVersionId: 'x'.repeat(513) },
      (({ deviceId: _drop, ...rest }) => rest)(target)
    ]) {
      expect(appManageTarget(bad)).toBeNull()
    }
  })

  it.each([
    ['a newer account generation', { scope: 'acct:2' }],
    ['another account', { userId: '@other:test' }],
    ['another device', { deviceId: 'OTHER' }],
    ['another room', { roomId: '!other:test' }],
    ['no room', { roomId: null }],
    ['a newer app version', { appVersionId: 'v2' }]
  ])('refuses a stale renderer target when main moved to %s', (_name, change) => {
    expect(appManageTargetHolds(target, { ...target, ...change })).toBe(false)
  })

  it('holds only while every field matches, and never without live state', () => {
    expect(appManageTargetHolds(target, { ...target })).toBe(true)
    expect(appManageTargetHolds(target, null)).toBe(false)
  })
})
