import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import type { MatrixCompanyAvatarPhoto } from '../../shared/matrix-company'
import {
  companyBotPresetDescriptor,
  type CompanyBotPresetId,
  isCompanyBotPresetId
} from '../../shared/matrix-company-bot-presets'
import { matrixProfilePhoto, matrixProfilePhotoType } from '../../shared/matrix-profile'

const MODULE_DIR = path.dirname(fileURLToPath(import.meta.url))

/**
 * Resolves the bundled portrait asset bytes for a closed allowlisted `CompanyBotPresetId`.
 * Checks the optimized JPEG pack under `src/assets/company-bot-presets/` first (dev/test),
 * then packaged `dist-matrix/company-bots/` (JPEG or PNG fallback).
 *
 * Returns validated `{ type, bytes }` ready for the existing Matrix SDK `companyAvatarUpload`
 * path so every preset portrait is uploaded as canonical `mxc://` media.
 */
export function readCompanyBotPresetPhoto(
  presetId: CompanyBotPresetId,
  candidateRoots?: readonly string[]
): MatrixCompanyAvatarPhoto {
  if (!isCompanyBotPresetId(presetId)) {
    throw new Error('matrix_company_bot_preset_invalid')
  }

  const descriptor = companyBotPresetDescriptor(presetId)
  const roots = candidateRoots ?? [
    path.resolve(MODULE_DIR, '../../src/assets/company-bot-presets'),
    path.resolve(MODULE_DIR, 'company-bots'),
    path.resolve(MODULE_DIR, '../../public/company-bots')
  ]

  const filenames = [descriptor.file, `${descriptor.id}.png`] as const

  for (const root of roots) {
    for (const filename of filenames) {
      const candidate = path.resolve(root, filename)

      if (!candidate.startsWith(path.resolve(root) + path.sep)) {
        continue
      }

      if (!existsSync(candidate)) {
        continue
      }

      const raw = new Uint8Array(readFileSync(candidate))
      const type = matrixProfilePhotoType(raw)

      if (!type) {
        continue
      }

      const validated = matrixProfilePhoto({ type, bytes: raw })

      return { type: validated.type, bytes: validated.bytes }
    }
  }

  throw new Error('matrix_company_bot_preset_unavailable')
}
