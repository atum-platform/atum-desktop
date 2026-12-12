import type { MatrixRoom } from './matrix'
import { MATRIX_ROOM_SHARED_THUMBNAIL_MAX_BYTES, matrixRoomSharedImageType } from './matrix-room-shared'

export const MATRIX_VOICE_MIME = 'audio/ogg'
export const MATRIX_VOICE_MAX_MS = 120_000
export const MATRIX_VOICE_MIN_MS = 500
export const MATRIX_VOICE_WAVEFORM_MAX = 100

export const MATRIX_MEDIA_IMAGE_MIME_TYPES = [
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
  'image/avif'
] as const

export const MATRIX_MEDIA_VIDEO_MIME_TYPES = [
  'video/mp4',
  'video/webm',
  'video/quicktime'
] as const

export const MATRIX_MEDIA_THUMBNAIL_MIME_TYPES = [
  'image/jpeg',
  'image/webp',
  'image/png'
] as const

export const MATRIX_MEDIA_MAX_DIMENSION = 16_384

const MATRIX_MEDIA_IMAGE_MIME_SET = new Set<string>(MATRIX_MEDIA_IMAGE_MIME_TYPES)
const MATRIX_MEDIA_VIDEO_MIME_SET = new Set<string>(MATRIX_MEDIA_VIDEO_MIME_TYPES)
const MATRIX_MEDIA_THUMBNAIL_MIME_SET = new Set<string>(MATRIX_MEDIA_THUMBNAIL_MIME_TYPES)

export const MATRIX_VOICE_TRANSCRIPTION_PROFILE = 'io.atum.voice_transcription_provider'
export const MATRIX_VOICE_TRANSCRIPTION_CONSENT_PREFIX = 'io.atum.voice_transcription_consent.'

export const MATRIX_VOICE_TRANSCRIPTION_NAMES = {
  deepinfra: 'DeepInfra',
  elevenlabs: 'ElevenLabs',
  groq: 'Groq',
  local: 'Local speech model',
  mistral: 'Mistral',
  nous: 'External speech provider',
  openai: 'OpenAI',
  openrouter: 'OpenRouter',
  xai: 'xAI'
} as const

export type MatrixVoiceTranscriptionProvider = keyof typeof MATRIX_VOICE_TRANSCRIPTION_NAMES

export function matrixVoiceTranscriptionProvider(value: unknown): MatrixVoiceTranscriptionProvider | undefined {
  return typeof value === 'string' && Object.hasOwn(MATRIX_VOICE_TRANSCRIPTION_NAMES, value)
    ? value as MatrixVoiceTranscriptionProvider
    : undefined
}

export interface MatrixVoiceNote {
  duration: number
  waveform: number[]
}

export interface MatrixPoll {
  question: string
  answers: { id: string; text: string; votes?: number }[]
  selected: string[]
  maxSelections: number
  ended: boolean
  undisclosed: boolean
  ready?: true
  canVote?: true
  canEnd?: true
}

export type MatrixAttachMediaThumbnailMimeType = (typeof MATRIX_MEDIA_THUMBNAIL_MIME_TYPES)[number]

export interface MatrixAttachMediaThumbnail {
  bytes: Uint8Array
  mimeType: MatrixAttachMediaThumbnailMimeType
  width: number
  height: number
}

export interface MatrixAttachMedia {
  kind: 'image' | 'video'
  mimeType: string
  width?: number
  height?: number
  duration?: number
  thumbnail?: MatrixAttachMediaThumbnail
}

export type MatrixRichMessage =
  | { kind: 'voice'; duration?: number; waveform: number[]; mimeType: string }
  | { kind: 'poll'; poll: MatrixPoll }
  | { kind: 'location'; geoUri: string }
  | { kind: 'sticker'; mimeType: string }
  | { kind: 'image'; mimeType: string; width?: number; height?: number; hasThumbnail?: true }
  | { kind: 'video'; mimeType: string; width?: number; height?: number; duration?: number; hasThumbnail?: true }

/** People chats can send voice notes without selecting a transcription provider. */
export function matrixHumanVoiceRoom(room: MatrixRoom | undefined, assistants: readonly (string | undefined)[]): boolean {
  return Boolean(room?.membership === 'join' && !room.assistant && !room.plainAgent && !room.appBot && !room.appGroup &&
    room.participants && !room.participants.some(participant =>
      ['join', 'invite'].includes(participant.membership) && assistants.includes(participant.userId)
    ))
}

export function matrixVoiceNote(value: unknown): MatrixVoiceNote | undefined {
  if (!value || typeof value !== 'object') {
    return undefined
  }

  const { duration, waveform } = value as Partial<MatrixVoiceNote>

  if (typeof duration !== 'number' || !Number.isInteger(duration) ||
    duration < MATRIX_VOICE_MIN_MS || duration > MATRIX_VOICE_MAX_MS ||
    !Array.isArray(waveform) || waveform.length > MATRIX_VOICE_WAVEFORM_MAX ||
    !waveform.every(sample => Number.isInteger(sample) && sample >= 0 && sample <= 1024)) {
    return undefined
  }

  return { duration, waveform }
}

export function isMatrixOggOpus(bytes: Uint8Array): boolean {
  return bytes.length > 46 &&
    bytes[26] === 1 &&
    new TextDecoder().decode(bytes.subarray(0, 4)) === 'OggS' &&
    new TextDecoder().decode(bytes.subarray(28, 36)) === 'OpusHead'
}

function validMediaDimension(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= MATRIX_MEDIA_MAX_DIMENSION
}

export function matrixAttachMedia(value: unknown): MatrixAttachMedia | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return undefined
  }

  const raw = value as Record<string, unknown>
  const kind = raw.kind

  if (kind !== 'image' && kind !== 'video') {
    return undefined
  }

  const mimeType = raw.mimeType
  const allowedMimes = kind === 'image' ? MATRIX_MEDIA_IMAGE_MIME_SET : MATRIX_MEDIA_VIDEO_MIME_SET

  if (typeof mimeType !== 'string' || !allowedMimes.has(mimeType)) {
    return undefined
  }

  let width: number | undefined
  let height: number | undefined

  if (kind === 'image') {
    if (!validMediaDimension(raw.width) || !validMediaDimension(raw.height)) {
      return undefined
    }

    width = raw.width
    height = raw.height
  } else if (raw.width !== undefined || raw.height !== undefined) {
    if (!validMediaDimension(raw.width) || !validMediaDimension(raw.height)) {
      return undefined
    }

    width = raw.width
    height = raw.height
  }

  let duration: number | undefined

  if (raw.duration !== undefined) {
    if (
      kind !== 'video' ||
      typeof raw.duration !== 'number' ||
      !Number.isSafeInteger(raw.duration) ||
      raw.duration < 0
    ) {
      return undefined
    }

    duration = raw.duration
  }

  let thumbnail: MatrixAttachMediaThumbnail | undefined

  if (raw.thumbnail !== undefined) {
    if (!raw.thumbnail || typeof raw.thumbnail !== 'object' || Array.isArray(raw.thumbnail)) {
      return undefined
    }

    const thumb = raw.thumbnail as Record<string, unknown>

    if (
      !(thumb.bytes instanceof Uint8Array) ||
      thumb.bytes.byteLength < 1 ||
      thumb.bytes.byteLength > MATRIX_ROOM_SHARED_THUMBNAIL_MAX_BYTES ||
      typeof thumb.mimeType !== 'string' ||
      !MATRIX_MEDIA_THUMBNAIL_MIME_SET.has(thumb.mimeType) ||
      !validMediaDimension(thumb.width) ||
      !validMediaDimension(thumb.height)
    ) {
      return undefined
    }

    thumbnail = {
      bytes: thumb.bytes,
      mimeType: thumb.mimeType as MatrixAttachMediaThumbnailMimeType,
      width: thumb.width,
      height: thumb.height
    }
  }

  return {
    kind,
    mimeType,
    ...(width !== undefined && height !== undefined ? { width, height } : {}),
    ...(duration !== undefined ? { duration } : {}),
    ...(thumbnail ? { thumbnail } : {})
  }
}

/** Map links carry only coordinates. Altitude and uncertainty never become URL parameters. */
export function matrixGeoPoint(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.length > 128) {
    return undefined
  }

  const match = /^(?:geo:)?(-?\d{1,3}(?:\.\d+)?),\s*(-?\d{1,3}(?:\.\d+)?)(?:,-?\d+(?:\.\d+)?)?(?:;u=\d+(?:\.\d+)?)?$/iu.exec(value.trim())

  if (!match || Math.abs(Number(match[1])) > 90 || Math.abs(Number(match[2])) > 180) {
    return undefined
  }

  return `geo:${match[1]},${match[2]}`
}

export type MatrixPollCommand =
  | { kind: 'pollRead' | 'pollEnd'; roomId: string; eventId: string }
  | { kind: 'pollVote'; roomId: string; eventId: string; answers: string[] }
  | { kind: 'pollCreate'; roomId: string; question: string; options: string[]; undisclosed: boolean }

const MEDIA_MIME_EXTENSIONS: Record<string, { canonical: string; compatible: readonly string[] }> = {
  'image/jpeg': { canonical: '.jpg', compatible: ['.jpg', '.jpeg', '.jpe'] },
  'image/png': { canonical: '.png', compatible: ['.png'] },
  'image/webp': { canonical: '.webp', compatible: ['.webp'] },
  'image/gif': { canonical: '.gif', compatible: ['.gif'] },
  'image/avif': { canonical: '.avif', compatible: ['.avif'] },
  'video/mp4': { canonical: '.mp4', compatible: ['.mp4', '.m4v'] },
  'video/webm': { canonical: '.webm', compatible: ['.webm'] },
  'video/quicktime': { canonical: '.mov', compatible: ['.mov', '.qt'] },
  'audio/ogg': { canonical: '.ogg', compatible: ['.ogg', '.oga', '.opus'] }
}

const KNOWN_MEDIA_EXTENSIONS = new Set([
  '.jpg',
  '.jpeg',
  '.jpe',
  '.png',
  '.webp',
  '.gif',
  '.avif',
  '.heic',
  '.heif',
  '.bmp',
  '.tif',
  '.tiff',
  '.svg',
  '.ico',
  '.mp4',
  '.m4v',
  '.webm',
  '.mov',
  '.qt',
  '.mkv',
  '.avi',
  '.ogg',
  '.oga',
  '.opus'
])

const MP4_BRANDS = new Set(['isom', 'iso2', 'iso5', 'iso6', 'mp41', 'mp42', 'avc1', 'm4v ', 'f4v ', 'mp4v', 'dash'])

function asciiAt(bytes: Uint8Array, offset: number, length: number): string {
  if (offset < 0 || offset + length > bytes.length) {
    return ''
  }

  let out = ''

  for (let index = 0; index < length; index++) {
    out += String.fromCharCode(bytes[offset + index]!)
  }

  return out
}

/** Sniffs image/video container MIME directly from bytes (never trusting untrusted metadata). */
export function sniffMatrixMediaMime(bytes: Uint8Array): string | undefined {
  const image = matrixRoomSharedImageType(bytes)

  if (image) {
    return image
  }

  if (bytes.length >= 12 && asciiAt(bytes, 4, 4) === 'ftyp') {
    const boxSize =
      ((bytes[0]! << 24) | (bytes[1]! << 16) | (bytes[2]! << 8) | bytes[3]!) >>> 0

    const end = Math.min(bytes.length, boxSize >= 12 ? boxSize : bytes.length, 64)
    const brands: string[] = [asciiAt(bytes, 8, 4).toLowerCase()]

    for (let offset = 16; offset + 4 <= end; offset += 4) {
      brands.push(asciiAt(bytes, offset, 4).toLowerCase())
    }

    if (brands.includes('avif') || brands.includes('avis')) {
      return 'image/avif'
    }

    if (brands[0] === 'qt  ' || brands.includes('qt  ')) {
      return 'video/quicktime'
    }

    if (brands.some(brand => MP4_BRANDS.has(brand))) {
      return 'video/mp4'
    }
  }

  if (
    bytes.length >= 4 &&
    bytes[0] === 0x1a &&
    bytes[1] === 0x45 &&
    bytes[2] === 0xdf &&
    bytes[3] === 0xa3
  ) {
    const header = asciiAt(bytes, 0, Math.min(bytes.length, 64)).toLowerCase()

    if (header.includes('webm')) {
      return 'video/webm'
    }
  }

  return undefined
}

/**
 * Aligns a media filename's extension with its actual encoded MIME type so staging, Matrix
 * `body`/`filename`, and Desktop Save dialogs agree with the bytes on disk.
 */
export function matrixMediaFilenameForMime(
  name: string,
  mimeType: string | undefined,
  options: { replaceOnlyKnownMediaExt?: boolean } = {}
): string {
  const trimmed = name.trim()
  const normalizedMime = mimeType ? mimeType.split(';', 1)[0]!.trim().toLowerCase() : ''
  const spec = MEDIA_MIME_EXTENSIONS[normalizedMime]

  if (!spec) {
    return trimmed || 'attachment'
  }

  if (!trimmed) {
    const stem = normalizedMime.startsWith('video/')
      ? 'video'
      : normalizedMime.startsWith('audio/')
        ? 'audio'
        : 'image'

    return `${stem}${spec.canonical}`
  }

  const dot = trimmed.lastIndexOf('.')
  const ext = dot > 0 && dot < trimmed.length - 1 ? trimmed.slice(dot).toLowerCase() : ''

  if (ext && spec.compatible.includes(ext)) {
    return trimmed
  }

  if (ext && KNOWN_MEDIA_EXTENSIONS.has(ext)) {
    return `${trimmed.slice(0, dot)}${spec.canonical}`
  }

  if (ext && options.replaceOnlyKnownMediaExt) {
    return trimmed
  }

  return `${trimmed}${spec.canonical}`
}
