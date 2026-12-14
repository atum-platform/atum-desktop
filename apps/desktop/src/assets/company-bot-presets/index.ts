import type { MatrixCompanyAvatarPhoto } from '../../../shared/matrix-company'
import {
  COMPANY_BOT_PRESET_DESCRIPTORS,
  COMPANY_BOT_PRESET_PACK_VERSION,
  type CompanyBotPresetDescriptor,
  type CompanyBotPresetId,
  defaultCompanyBotPresetIndex
} from '../../../shared/matrix-company-bot-presets'
import { matrixProfilePhoto } from '../../../shared/matrix-profile'

import preset01Evelyn from './preset-01-evelyn.jpg?inline'
import preset02Mark from './preset-02-mark.jpg?inline'
import preset03Linh from './preset-03-linh.jpg?inline'
import preset04David from './preset-04-david.jpg?inline'
import preset05Claire from './preset-05-claire.jpg?inline'
import preset06Kenji from './preset-06-kenji.jpg?inline'
import preset07Priya from './preset-07-priya.jpg?inline'
import preset08Mateo from './preset-08-mateo.jpg?inline'

export interface CompanyBotPresetAsset extends CompanyBotPresetDescriptor {
  readonly url: string
  readonly bytes: number
  readonly sha256: string
}

const BUNDLED_ASSETS: Readonly<
  Record<CompanyBotPresetId, { readonly url: string; readonly bytes: number; readonly sha256: string }>
> = {
  'preset-01-evelyn': {
    url: preset01Evelyn,
    bytes: 46130,
    sha256: 'ba4691719d0488bbc5bb5681c9259533f07a8cc1cdf15a0549ace10d5551f7a7'
  },
  'preset-02-mark': {
    url: preset02Mark,
    bytes: 36743,
    sha256: '9f128ebec83f5da6ce1eca235eaa297c114aa8cd91fa8a4396963518f72e1d25'
  },
  'preset-03-linh': {
    url: preset03Linh,
    bytes: 46201,
    sha256: 'afcbbac95a11c8746356bcbdf1b083009e3e0abf7d8f58eecfb28f3667202d81'
  },
  'preset-04-david': {
    url: preset04David,
    bytes: 42424,
    sha256: 'ea33f72dafe5da97205cd85820546429ea4796259d5aef4b6be039a05562fe2e'
  },
  'preset-05-claire': {
    url: preset05Claire,
    bytes: 41459,
    sha256: '3d1cd54e4527124dd9def61426c4ae3d2ccdb998698dc8877a0fcd392a7c38bb'
  },
  'preset-06-kenji': {
    url: preset06Kenji,
    bytes: 43227,
    sha256: 'f6f14a6c85ffc9fe9a94f47c681c6685ae174cb3d67aee9699b46dcb080c1241'
  },
  'preset-07-priya': {
    url: preset07Priya,
    bytes: 48411,
    sha256: '033bdd6ee479642d93216d3eece36a9b1b05ffb0e4089a02b613a068d40a9f56'
  },
  'preset-08-mateo': {
    url: preset08Mateo,
    bytes: 45317,
    sha256: '033cf528864f549cf2fd61c3c0fe272ab297348d2f84f4b54034393a3e06335e'
  }
}

export const COMPANY_BOT_PRESET_MANIFEST = Object.freeze({
  pack: COMPANY_BOT_PRESET_PACK_VERSION,
  count: COMPANY_BOT_PRESET_DESCRIPTORS.length,
  presets: Object.freeze(
    COMPANY_BOT_PRESET_DESCRIPTORS.map(descriptor =>
      Object.freeze({
        ...descriptor,
        ...BUNDLED_ASSETS[descriptor.id]
      })
    )
  ) as readonly CompanyBotPresetAsset[]
})

const PRESET_BY_ID: ReadonlyMap<CompanyBotPresetId, CompanyBotPresetAsset> = new Map(
  COMPANY_BOT_PRESET_MANIFEST.presets.map(preset => [preset.id, preset])
)

export function companyBotPresetAsset(id: CompanyBotPresetId): CompanyBotPresetAsset {
  return PRESET_BY_ID.get(id)!
}

export function defaultCompanyBotPresetAsset(companyId: string): CompanyBotPresetAsset {
  return COMPANY_BOT_PRESET_MANIFEST.presets[defaultCompanyBotPresetIndex(companyId)]!
}

/**
 * Deterministic renderer-side byte reader for a bundled preset portrait.
 * Returns validated `{ type: 'image/jpeg', bytes }` ready for Matrix media upload
 * (`mxc://` only — never submits the bundled asset URL to `bot-profile`).
 */
export function readBundledCompanyBotPresetPhoto(id: CompanyBotPresetId): MatrixCompanyAvatarPhoto {
  // The Matrix UI permits data images but cannot fetch assets (connect-src 'none').
  const asset = companyBotPresetAsset(id)
  const prefix = 'data:image/jpeg;base64,'

  if (!asset.url.startsWith(prefix)) {throw new Error('matrix_company_bot_preset_unavailable')}

  const bytes = Uint8Array.from(atob(asset.url.slice(prefix.length)), ch => ch.charCodeAt(0))
  const validated = matrixProfilePhoto({ type: asset.mimeType, bytes })

  return { type: validated.type, bytes: validated.bytes }
}
