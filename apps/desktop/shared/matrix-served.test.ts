import { describe, expect, it } from 'vitest'

import { matrixServedDevice } from './matrix-served'

const deviceServiceId = '69000000-0000-4000-8000-00000000abcd'
const served = { version: 1, place: 'mac', deviceServiceId }

describe('io.atum.served', () => {
  it('reads exactly the contract', () => {
    expect(matrixServedDevice({ 'io.atum.served': served })).toBe(deviceServiceId)
  })

  it.each([
    undefined, null, 'mac', [served], {}, { ...served, version: 2 }, { ...served, version: '1' }, { ...served, place: 'cloud' },
    { ...served, deviceServiceId: deviceServiceId.toUpperCase() }, { ...served, deviceServiceId: 'My Mac' },
    { ...served, deviceServiceId: ` ${deviceServiceId}` }, { ...served, name: 'My Mac' }, { version: 1, place: 'mac' }
  ])('refuses the lookalike %j', value => {
    expect(matrixServedDevice({ 'io.atum.served': value })).toBeUndefined()
  })

  it('is not taken from a neighbouring key', () => {
    expect(matrixServedDevice({ served, 'io.atum.presentation': served })).toBeUndefined()
  })
})
