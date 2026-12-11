import { describe, expect, it } from 'vitest'

import { workPinManifest } from './stage-work-runtime.mjs'

describe('workPinManifest', () => {
  it('records the Work release identity (version + archive digest) beside the server binary digest', () => {
    const pinned = { version: '0.1.40', sha256: 'f'.repeat(64) }

    expect(workPinManifest('1'.repeat(64), pinned)).toEqual({
      version: '0.1.40', sha256: '1'.repeat(64), archiveSha256: 'f'.repeat(64)
    })
  })

  it('defaults to the archive pinned in runtime-tools.json', async () => {
    const { work } = (await import('../runtime-tools.json', { with: { type: 'json' } })).default

    expect(workPinManifest('1'.repeat(64))).toMatchObject({ version: work.version, archiveSha256: work.sha256 })
  })
})
