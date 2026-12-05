import { MATRIX_MAX_FILE_BYTES } from '../../shared/matrix'
import {
  MATRIX_MEDIA_MAX_DIMENSION,
  MATRIX_MEDIA_VIDEO_MIME_TYPES,
  type MatrixAttachMedia,
  type MatrixAttachMediaThumbnail
} from '../../shared/matrix-rich-content'
import { MATRIX_ROOM_SHARED_THUMBNAIL_MAX_BYTES } from '../../shared/matrix-room-shared'

import { photoFit, photoPreviewUrl } from './assistant-card/photo'

/** Parity bounds matching iOS `AttachmentPreparer`: 2560 px full photo, 800 px JPEG 0.8 thumbnail. */
export const MATRIX_MEDIA_IMAGE_MAX_EDGE = 2560
export const MATRIX_MEDIA_THUMBNAIL_MAX_EDGE = 800
export const MATRIX_MEDIA_JPEG_QUALITY = 0.8
const MATRIX_MEDIA_JPEG_FALLBACK_QUALITY = 0.6
const MATRIX_MEDIA_VIDEO_PROBE_TIMEOUT_MS = 5_000

const VIDEO_MIME_SET = new Set<string>(MATRIX_MEDIA_VIDEO_MIME_TYPES)
const ALPHA_IMAGE_MIMES = new Set(['image/png', 'image/webp', 'image/avif'])

export interface PreparedMediaAttachment {
  name: string
  bytes: Uint8Array
  contentType: string
  media: MatrixAttachMedia
  /** CSP-safe `data:` URL for staged composer preview (never `blob:`), when available. */
  previewUrl?: string
}

function normalizeMime(type: string): string {
  return type.split(';', 1)[0]!.trim().toLowerCase()
}

function resolveVideoMime(file: Pick<File, 'type' | 'name'>): string | undefined {
  const normalized = normalizeMime(file.type)

  if (VIDEO_MIME_SET.has(normalized)) {
    return normalized
  }

  if (normalized) {
    return undefined
  }

  const lower = file.name.toLowerCase()

  if (lower.endsWith('.mp4') || lower.endsWith('.m4v')) {
    return 'video/mp4'
  }

  if (lower.endsWith('.webm')) {
    return 'video/webm'
  }

  if (lower.endsWith('.mov')) {
    return 'video/quicktime'
  }

  return undefined
}

function canvasHasAlpha(context: CanvasRenderingContext2D, width: number, height: number): boolean {
  if (typeof context.getImageData !== 'function') {
    return false
  }

  try {
    const { data } = context.getImageData(0, 0, width, height)

    for (let index = 3; index < data.length; index += 4) {
      if (data[index]! < 255) {
        return true
      }
    }
  } catch {
    return false
  }

  return false
}

async function canvasToBytes(
  canvas: HTMLCanvasElement,
  type: 'image/jpeg' | 'image/png',
  quality?: number
): Promise<Uint8Array | null> {
  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, type, quality))

  if (!blob || (blob.type && blob.type !== type) || blob.size === 0) {
    return null
  }

  const bytes = new Uint8Array(await blob.arrayBuffer())

  return bytes.byteLength > 0 ? bytes : null
}

async function encodeJpegThumbnail(
  source: CanvasImageSource,
  sourceWidth: number,
  sourceHeight: number
): Promise<MatrixAttachMediaThumbnail | undefined> {
  const size = photoFit(sourceWidth, sourceHeight, MATRIX_MEDIA_THUMBNAIL_MAX_EDGE)
  const canvas = document.createElement('canvas')
  canvas.width = size.width
  canvas.height = size.height
  const context = canvas.getContext('2d')

  if (!context) {
    return undefined
  }

  context.drawImage(source, 0, 0, size.width, size.height)

  for (const quality of [MATRIX_MEDIA_JPEG_QUALITY, MATRIX_MEDIA_JPEG_FALLBACK_QUALITY]) {
    const bytes = await canvasToBytes(canvas, 'image/jpeg', quality)

    if (bytes && bytes.byteLength <= MATRIX_ROOM_SHARED_THUMBNAIL_MAX_BYTES) {
      return { bytes, mimeType: 'image/jpeg', width: size.width, height: size.height }
    }
  }

  return undefined
}

async function decodeImageBitmap(file: File): Promise<ImageBitmap> {
  if (typeof createImageBitmap !== 'function') {
    throw new Error('media_unreadable')
  }

  let bitmap: ImageBitmap

  try {
    bitmap = await createImageBitmap(file)
  } catch {
    throw new Error('media_unreadable')
  }

  if (
    !Number.isFinite(bitmap.width) ||
    !Number.isFinite(bitmap.height) ||
    bitmap.width < 1 ||
    bitmap.height < 1
  ) {
    bitmap.close?.()
    throw new Error('media_unreadable')
  }

  return bitmap
}

/**
 * Prepares an image for Matrix upload: decodes via `createImageBitmap`, re-encodes through a 2D
 * `<canvas>` (max long side 2560 px, baking EXIF orientation and stripping all EXIF/GPS metadata),
 * preserves animated GIF bytes under `MATRIX_MAX_FILE_BYTES`, and builds an 800 px JPEG thumbnail
 * plus a CSP-safe `data:` preview URL. Never falls back to sending raw unstripped bytes.
 */
export async function prepareImageAttachment(file: File): Promise<PreparedMediaAttachment> {
  const mime = normalizeMime(file.type)

  if (file.size === 0 || mime === 'image/svg+xml') {
    throw new Error('media_unreadable')
  }

  if (mime === 'image/gif') {
    if (file.size > MATRIX_MAX_FILE_BYTES) {
      throw new Error('matrix_file_invalid')
    }

    const bytes = new Uint8Array(await file.arrayBuffer())

    if (!bytes.byteLength || bytes.byteLength > MATRIX_MAX_FILE_BYTES) {
      throw new Error('matrix_file_invalid')
    }

    const bitmap = await decodeImageBitmap(file)

    try {
      const width = Math.round(bitmap.width)
      const height = Math.round(bitmap.height)

      if (width > MATRIX_MEDIA_MAX_DIMENSION || height > MATRIX_MEDIA_MAX_DIMENSION) {
        throw new Error('matrix_file_invalid')
      }

      const thumbnail = await encodeJpegThumbnail(bitmap, width, height)
      const previewUrl = thumbnail ? photoPreviewUrl({ bytes: thumbnail.bytes, type: 'image/jpeg' }) : undefined

      return {
        name: file.name || 'image.gif',
        bytes,
        contentType: 'image/gif',
        media: {
          kind: 'image',
          mimeType: 'image/gif',
          width,
          height,
          ...(thumbnail ? { thumbnail } : {})
        },
        ...(previewUrl ? { previewUrl } : {})
      }
    } finally {
      bitmap.close?.()
    }
  }

  const bitmap = await decodeImageBitmap(file)

  try {
    const fullSize = photoFit(bitmap.width, bitmap.height, MATRIX_MEDIA_IMAGE_MAX_EDGE)
    const canvas = document.createElement('canvas')
    canvas.width = fullSize.width
    canvas.height = fullSize.height
    const context = canvas.getContext('2d')

    if (!context) {
      throw new Error('media_unreadable')
    }

    context.drawImage(bitmap, 0, 0, fullSize.width, fullSize.height)

    const attempts: Array<readonly ['image/png' | 'image/jpeg', number | undefined]> =
      ALPHA_IMAGE_MIMES.has(mime) && canvasHasAlpha(context, fullSize.width, fullSize.height)
        ? [
            ['image/png', undefined],
            ['image/jpeg', MATRIX_MEDIA_JPEG_QUALITY],
            ['image/jpeg', MATRIX_MEDIA_JPEG_FALLBACK_QUALITY]
          ]
        : [
            ['image/jpeg', MATRIX_MEDIA_JPEG_QUALITY],
            ['image/jpeg', MATRIX_MEDIA_JPEG_FALLBACK_QUALITY]
          ]

    let encoded: { bytes: Uint8Array; mimeType: 'image/png' | 'image/jpeg' } | undefined
    let sawOversized = false

    for (const [type, quality] of attempts) {
      const candidate = await canvasToBytes(canvas, type, quality)

      if (!candidate) {
        continue
      }

      if (candidate.byteLength <= MATRIX_MAX_FILE_BYTES) {
        encoded = { bytes: candidate, mimeType: type }

        break
      }

      sawOversized = true
    }

    if (!encoded) {
      throw new Error(sawOversized ? 'matrix_file_invalid' : 'media_unreadable')
    }

    const thumbnail = await encodeJpegThumbnail(bitmap, fullSize.width, fullSize.height)
    const previewUrl = thumbnail ? photoPreviewUrl({ bytes: thumbnail.bytes, type: 'image/jpeg' }) : undefined

    return {
      name: file.name || (encoded.mimeType === 'image/png' ? 'image.png' : 'image.jpg'),
      bytes: encoded.bytes,
      contentType: encoded.mimeType,
      media: {
        kind: 'image',
        mimeType: encoded.mimeType,
        width: fullSize.width,
        height: fullSize.height,
        ...(thumbnail ? { thumbnail } : {})
      },
      ...(previewUrl ? { previewUrl } : {})
    }
  } finally {
    bitmap.close?.()
  }
}

function waitForVideoEvent(
  video: HTMLVideoElement,
  events: readonly string[],
  timeoutMs: number
): Promise<boolean> {
  return new Promise(resolve => {
    let settled = false

    const finish = (ok: boolean) => {
      if (settled) {
        return
      }

      settled = true
      clearTimeout(timer)

      for (const name of events) {
        video.removeEventListener(name, onSuccess)
      }

      video.removeEventListener('error', onError)
      resolve(ok)
    }

    const onSuccess = () => finish(true)
    const onError = () => finish(false)
    const timer = setTimeout(() => finish(false), Math.max(0, timeoutMs))

    for (const name of events) {
      video.addEventListener(name, onSuccess, { once: true })
    }

    video.addEventListener('error', onError, { once: true })
  })
}

async function probeVideoMedia(
  file: File,
  timeoutMs: number
): Promise<{
  width?: number
  height?: number
  duration?: number
  thumbnail?: MatrixAttachMediaThumbnail
  previewUrl?: string
}> {
  if (typeof URL.createObjectURL !== 'function' || typeof URL.revokeObjectURL !== 'function') {
    return {}
  }

  const objectUrl = URL.createObjectURL(file)
  const video = document.createElement('video')
  const deadline = Date.now() + timeoutMs

  try {
    video.preload = 'auto'
    video.muted = true
    video.playsInline = true
    const metadataPromise = waitForVideoEvent(video, ['loadedmetadata'], timeoutMs)
    video.src = objectUrl

    const metadataReady = await metadataPromise

    if (!metadataReady) {
      return {}
    }

    const rawWidth = Math.round(video.videoWidth)
    const rawHeight = Math.round(video.videoHeight)

    const hasDimensions =
      Number.isInteger(rawWidth) &&
      rawWidth >= 1 &&
      rawWidth <= MATRIX_MEDIA_MAX_DIMENSION &&
      Number.isInteger(rawHeight) &&
      rawHeight >= 1 &&
      rawHeight <= MATRIX_MEDIA_MAX_DIMENSION

    const duration =
      typeof video.duration === 'number' && Number.isFinite(video.duration) && video.duration >= 0
        ? Math.round(video.duration * 1000)
        : undefined

    let thumbnail: MatrixAttachMediaThumbnail | undefined

    if (hasDimensions) {
      const remaining = deadline - Date.now()

      const frameReady =
        video.readyState >= 2 ||
        (remaining > 0 && (await waitForVideoEvent(video, ['loadeddata', 'canplay', 'seeked'], remaining)))

      if (frameReady) {
        try {
          thumbnail = await encodeJpegThumbnail(video, rawWidth, rawHeight)
        } catch {
          thumbnail = undefined
        }
      }
    }

    const previewUrl = thumbnail ? photoPreviewUrl({ bytes: thumbnail.bytes, type: 'image/jpeg' }) : undefined

    return {
      ...(hasDimensions ? { width: rawWidth, height: rawHeight } : {}),
      ...(duration !== undefined ? { duration } : {}),
      ...(thumbnail ? { thumbnail } : {}),
      ...(previewUrl ? { previewUrl } : {})
    }
  } catch {
    return {}
  } finally {
    try {
      video.removeAttribute('src')
      video.load?.()
    } catch {
      /* jsdom media load stub */
    }

    URL.revokeObjectURL(objectUrl)
  }
}

/**
 * Validates a video against `MATRIX_MAX_FILE_BYTES` and the video MIME allowlist, probes its
 * metadata (`videoWidth`, `videoHeight`, `duration`), and extracts an 800 px JPEG poster frame.
 * Gracefully omits the thumbnail when codec/metadata decode fails rather than blocking upload,
 * and always revokes temporary object URLs in `finally`.
 */
export async function prepareVideoAttachment(
  file: File,
  options: { probeTimeoutMs?: number } = {}
): Promise<PreparedMediaAttachment> {
  if (file.size === 0 || file.size > MATRIX_MAX_FILE_BYTES) {
    throw new Error('matrix_file_invalid')
  }

  const mimeType = resolveVideoMime(file)

  if (!mimeType) {
    throw new Error('matrix_file_invalid')
  }

  const bytes = new Uint8Array(await file.arrayBuffer())

  if (!bytes.byteLength || bytes.byteLength > MATRIX_MAX_FILE_BYTES) {
    throw new Error('matrix_file_invalid')
  }

  const probe = await probeVideoMedia(file, options.probeTimeoutMs ?? MATRIX_MEDIA_VIDEO_PROBE_TIMEOUT_MS)

  return {
    name: file.name || 'video.mp4',
    bytes,
    contentType: mimeType,
    media: {
      kind: 'video',
      mimeType,
      ...(probe.width !== undefined && probe.height !== undefined ? { width: probe.width, height: probe.height } : {}),
      ...(probe.duration !== undefined ? { duration: probe.duration } : {}),
      ...(probe.thumbnail ? { thumbnail: probe.thumbnail } : {})
    },
    ...(probe.previewUrl ? { previewUrl: probe.previewUrl } : {})
  }
}
