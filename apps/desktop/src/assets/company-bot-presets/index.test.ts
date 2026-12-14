import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

import {
  COMPANY_BOT_PRESET_MANIFEST,
  companyBotPresetAsset,
  defaultCompanyBotPresetAsset,
  readBundledCompanyBotPresetPhoto
} from './index'

const here = dirname(fileURLToPath(import.meta.url))

describe('bundled company bot preset portrait assets', () => {
  it('bundles all 8 portraits as crisp <= 80 KiB JPEGs matching manifest byte size and SHA-256', () => {
    expect(COMPANY_BOT_PRESET_MANIFEST.pack).toBe(1)
    expect(COMPANY_BOT_PRESET_MANIFEST.count).toBe(8)
    expect(COMPANY_BOT_PRESET_MANIFEST.presets).toHaveLength(8)

    for (const preset of COMPANY_BOT_PRESET_MANIFEST.presets) {
      const diskBytes = readFileSync(resolve(here, preset.file))

      expect(diskBytes.byteLength, preset.id).toBe(preset.bytes)
      expect(diskBytes.byteLength, preset.id).toBeLessThanOrEqual(80 * 1024)
      expect([...diskBytes.subarray(0, 3)], preset.id).toEqual([0xff, 0xd8, 0xff])
      expect(createHash('sha256').update(diskBytes).digest('hex'), preset.id).toBe(preset.sha256)
      expect(typeof preset.url, preset.id).toBe('string')
      expect(preset.url.length, preset.id).toBeGreaterThan(0)
      expect(companyBotPresetAsset(preset.id)).toBe(preset)
    }

    expect(defaultCompanyBotPresetAsset('d6e07954-be2e-42d0-bcda-7b9efe7e02ce').id).toBe('preset-05-claire')
  })

  it('decodes the inlined portraits byte-for-byte without renderer fetch', () => {
    for (const asset of COMPANY_BOT_PRESET_MANIFEST.presets) {
      const photo = readBundledCompanyBotPresetPhoto(asset.id)
      expect(photo.type).toBe('image/jpeg')
      expect(Buffer.from(photo.bytes).equals(readFileSync(resolve(here, asset.file)))).toBe(true)
    }
  })
})
