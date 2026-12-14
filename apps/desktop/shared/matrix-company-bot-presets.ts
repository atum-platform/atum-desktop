/**
 * Canonical preset portrait pack (`pack: 1`, fixed order of 8 illustrated portraits)
 * for Team Space company bots.
 *
 * Shared metadata between Electron main (deterministic byte upload to Matrix media
 * returning `mxc://`) and Renderer (preset picker + deterministic local fallback
 * for unnamed/un-avatared workspaces).
 */

export const COMPANY_BOT_PRESET_PACK_VERSION = 1 as const
export const COMPANY_BOT_PRESET_COUNT = 8 as const

export const COMPANY_BOT_PRESET_IDS = [
  'preset-01-evelyn',
  'preset-02-mark',
  'preset-03-linh',
  'preset-04-david',
  'preset-05-claire',
  'preset-06-kenji',
  'preset-07-priya',
  'preset-08-mateo'
] as const

export type CompanyBotPresetId = (typeof COMPANY_BOT_PRESET_IDS)[number]

export interface CompanyBotPresetDescriptor {
  readonly index: number
  readonly id: CompanyBotPresetId
  readonly label: string
  readonly file: `${CompanyBotPresetId}.jpg`
  readonly backdrop: string
  readonly width: 512
  readonly height: 512
  readonly mimeType: 'image/jpeg'
}

export const COMPANY_BOT_PRESET_DESCRIPTORS: readonly CompanyBotPresetDescriptor[] = Object.freeze([
  Object.freeze({
    index: 0,
    id: 'preset-01-evelyn',
    label: 'Evelyn',
    file: 'preset-01-evelyn.jpg',
    backdrop: '#F3E8DD',
    width: 512,
    height: 512,
    mimeType: 'image/jpeg'
  }),
  Object.freeze({
    index: 1,
    id: 'preset-02-mark',
    label: 'Mark',
    file: 'preset-02-mark.jpg',
    backdrop: '#DCE8F2',
    width: 512,
    height: 512,
    mimeType: 'image/jpeg'
  }),
  Object.freeze({
    index: 2,
    id: 'preset-03-linh',
    label: 'Linh',
    file: 'preset-03-linh.jpg',
    backdrop: '#DFEAE2',
    width: 512,
    height: 512,
    mimeType: 'image/jpeg'
  }),
  Object.freeze({
    index: 3,
    id: 'preset-04-david',
    label: 'David',
    file: 'preset-04-david.jpg',
    backdrop: '#F2EBD5',
    width: 512,
    height: 512,
    mimeType: 'image/jpeg'
  }),
  Object.freeze({
    index: 4,
    id: 'preset-05-claire',
    label: 'Claire',
    file: 'preset-05-claire.jpg',
    backdrop: '#E7E4F2',
    width: 512,
    height: 512,
    mimeType: 'image/jpeg'
  }),
  Object.freeze({
    index: 5,
    id: 'preset-06-kenji',
    label: 'Kenji',
    file: 'preset-06-kenji.jpg',
    backdrop: '#F3E6DC',
    width: 512,
    height: 512,
    mimeType: 'image/jpeg'
  }),
  Object.freeze({
    index: 6,
    id: 'preset-07-priya',
    label: 'Priya',
    file: 'preset-07-priya.jpg',
    backdrop: '#F2E2E4',
    width: 512,
    height: 512,
    mimeType: 'image/jpeg'
  }),
  Object.freeze({
    index: 7,
    id: 'preset-08-mateo',
    label: 'Mateo',
    file: 'preset-08-mateo.jpg',
    backdrop: '#DCECEB',
    width: 512,
    height: 512,
    mimeType: 'image/jpeg'
  })
] as const)

const PRESET_ID_SET: ReadonlySet<string> = new Set(COMPANY_BOT_PRESET_IDS)

export function isCompanyBotPresetId(value: unknown): value is CompanyBotPresetId {
  return typeof value === 'string' && PRESET_ID_SET.has(value)
}

export function companyBotPresetDescriptor(id: CompanyBotPresetId): CompanyBotPresetDescriptor {
  return COMPANY_BOT_PRESET_DESCRIPTORS.find(entry => entry.id === id)!
}

/**
 * Deterministic default preset selection per workspace ID:
 * `parseInt(companyId[0..8], 16) mod 8`.
 *
 * Shared across desktop and mobile clients so workspaces without a committed
 * `avatarMxc` render the exact same portrait everywhere. Falls back to `0` if
 * `companyId` does not begin with 8 hex characters.
 */
export function defaultCompanyBotPresetIndex(companyId: string): number {
  const prefix = companyId.slice(0, 8)

  if (!/^[0-9a-f]{8}$/iu.test(prefix)) {
    return 0
  }

  return Number.parseInt(prefix, 16) % COMPANY_BOT_PRESET_COUNT
}

export function defaultCompanyBotPreset(companyId: string): CompanyBotPresetDescriptor {
  return COMPANY_BOT_PRESET_DESCRIPTORS[defaultCompanyBotPresetIndex(companyId)]!
}
