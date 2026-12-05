import { EventType, type IContent, MsgType } from 'matrix-js-sdk'
import { M_LOCATION, type MLocationContent } from 'matrix-js-sdk/lib/@types/location'

import {
  MATRIX_MEDIA_IMAGE_MIME_TYPES,
  MATRIX_MEDIA_MAX_DIMENSION,
  MATRIX_MEDIA_VIDEO_MIME_TYPES,
  matrixGeoPoint,
  type MatrixRichMessage
} from '../../shared/matrix-rich-content'

const IMAGE_TYPES = new Set<string>(MATRIX_MEDIA_IMAGE_MIME_TYPES)
const VIDEO_TYPES = new Set<string>(MATRIX_MEDIA_VIDEO_MIME_TYPES)
const AUDIO_TYPES = new Set(['audio/ogg', 'audio/opus', 'audio/mp4', 'audio/mpeg', 'audio/webm', 'audio/wav', 'audio/aac'])
const MXC = /^mxc:\/\/[^/\s?#]+\/[^/\s?#]+$/u

function safeDimension(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 && value <= MATRIX_MEDIA_MAX_DIMENSION
    ? value
    : undefined
}

function mediaHasThumbnail(
  info: { thumbnail_file?: unknown; thumbnail_url?: unknown } | undefined,
  plain?: boolean
): boolean {
  const file = info?.thumbnail_file

  if (
    file &&
    typeof file === 'object' &&
    !Array.isArray(file) &&
    typeof (file as { url?: unknown }).url === 'string' &&
    MXC.test((file as { url: string }).url)
  ) {
    return true
  }

  return plain !== false && typeof info?.thumbnail_url === 'string' && MXC.test(info.thumbnail_url)
}

export function matrixRichMedia(
  type: string,
  content: IContent,
  options?: { plain?: boolean }
): Exclude<MatrixRichMessage, { kind: 'poll' }> | undefined {
  const info = content.info as
    | {
        mimetype?: unknown
        duration?: unknown
        w?: unknown
        h?: unknown
        thumbnail_file?: unknown
        thumbnail_url?: unknown
      }
    | undefined

  const mime = typeof info?.mimetype === 'string' ? info.mimetype.split(';', 1)[0]!.trim().toLowerCase() : ''

  if (type === EventType.Sticker) {
    return { kind: 'sticker', mimeType: IMAGE_TYPES.has(mime) ? mime : 'image/png' }
  }

  if (content.msgtype === MsgType.Location) {
    const location = M_LOCATION.findIn<MLocationContent>(content as Record<string, MLocationContent>)
    const geoUri = matrixGeoPoint(location?.uri ?? content.geo_uri)

    return geoUri ? { kind: 'location', geoUri } : undefined
  }

  if (content.msgtype === MsgType.Image) {
    const width = safeDimension(info?.w)
    const height = safeDimension(info?.h)

    return {
      kind: 'image',
      mimeType: IMAGE_TYPES.has(mime) ? mime : 'image/png',
      ...(width !== undefined ? { width } : {}),
      ...(height !== undefined ? { height } : {}),
      ...(mediaHasThumbnail(info, options?.plain) ? { hasThumbnail: true as const } : {})
    }
  }

  if (content.msgtype === MsgType.Video) {
    const width = safeDimension(info?.w)
    const height = safeDimension(info?.h)

    const duration =
      typeof info?.duration === 'number' && Number.isSafeInteger(info.duration) && info.duration >= 0
        ? info.duration
        : undefined

    return {
      kind: 'video',
      mimeType: VIDEO_TYPES.has(mime) ? mime : 'video/mp4',
      ...(width !== undefined ? { width } : {}),
      ...(height !== undefined ? { height } : {}),
      ...(duration !== undefined ? { duration } : {}),
      ...(mediaHasThumbnail(info, options?.plain) ? { hasThumbnail: true as const } : {})
    }
  }

  const marker = content['org.matrix.msc3245.voice']

  if (content.msgtype !== MsgType.Audio || !marker || typeof marker !== 'object' || Array.isArray(marker)) {
    return undefined
  }

  const audio = content['org.matrix.msc1767.audio'] as { duration?: unknown; waveform?: unknown } | undefined
  const milliseconds = audio?.duration ?? info?.duration

  const duration = typeof milliseconds === 'number' && Number.isFinite(milliseconds) && milliseconds >= 0
    ? milliseconds
    : undefined

  const samples = Array.isArray(audio?.waveform) ? audio.waveform : []

  const waveform = samples.slice(0, 100).map(peak =>
    typeof peak === 'number' && Number.isFinite(peak) ? Math.round(Math.max(0, Math.min(1024, peak))) : 0
  )

  return { kind: 'voice', mimeType: AUDIO_TYPES.has(mime) ? mime : 'audio/ogg', duration, waveform }
}
