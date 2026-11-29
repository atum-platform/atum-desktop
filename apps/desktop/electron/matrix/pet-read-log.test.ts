import { describe, expect, it, vi } from 'vitest'

import type { MatrixPetView } from '../../shared/matrix-pet'

import { MatrixPetReadLog, matrixPetReadOutcome } from './pet-read-log'

const selection = (pet: MatrixPetView['selection']['pet']): MatrixPetView['selection'] => ({
  owner: '@o:test', agent: 'a', revision: 1, pet, provenance: 'explicit', access: 'owned', visitEndsAt: null,
  serverTime: '2026-11-29T00:00:00.000Z'
})

const bound = { ref: { kind: 'bundled' as const, slug: 'gigi' }, enabled: true, scale: 1 }

describe('the pet read outcome in main.log', () => {
  it('names why a pet is or is not drawn, with closed codes only', () => {
    expect(matrixPetReadOutcome({ selection: selection(bound), freshness: 'current', sprite: {} as never })).toBe('shown')
    expect(matrixPetReadOutcome({ selection: selection(bound), freshness: 'current', assetUnavailable: true })).toBe('asset_unavailable')
    expect(matrixPetReadOutcome({ selection: selection(null), freshness: 'current' })).toBe('none_selected')
    expect(matrixPetReadOutcome({ selection: selection({ ...bound, enabled: false }), freshness: 'current' })).toBe('off')
    expect(matrixPetReadOutcome(undefined, new Error('matrix_pet_cancelled'))).toBe('cancelled')
    expect(matrixPetReadOutcome(undefined, new Error('anything with a chat text'))).toBe('failed')
  })

  it('writes one line per agent each time its outcome changes', () => {
    const write = vi.fn()
    const log = new MatrixPetReadLog(write)

    log.observe('895ac081-f05d-4fe2', 'cancelled')
    log.observe('895ac081-f05d-4fe2', 'cancelled')
    log.observe('895ac081-f05d-4fe2', 'shown')
    log.observe('3e4e6736-9184-478c', 'none_selected')

    expect(write.mock.calls.map(([line]) => line)).toEqual([
      '[Matrix] pet read agent=895ac081 outcome=cancelled',
      '[Matrix] pet read agent=895ac081 outcome=shown',
      '[Matrix] pet read agent=3e4e6736 outcome=none_selected'
    ])
  })
})
