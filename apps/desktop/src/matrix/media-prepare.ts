import { MATRIX_MAX_FILE_BYTES } from '../../shared/matrix'
import {
  MATRIX_MEDIA_MAX_DIMENSION,
  MATRIX_MEDIA_VIDEO_MIME_TYPES,
  type MatrixAttachMedia,
  type MatrixAttachMediaThumbnail,
  matrixMediaFilenameForMime
} from '../../shared/matrix-rich-content'
import { MATRIX_ROOM_SHARED_THUMBNAIL_MAX_BYTES } from '../../shared/matrix-room-shared'

import { photoFit, photoPreviewUrl } from './assistant-card/photo'

/** Parity bounds matching iOS `AttachmentPreparer`: 2560 px full photo, 800 px JPEG 0.8 thumbnail. */
export const MATRIX_MEDIA_IMAGE_MAX_EDGE = 2560
export const MATRIX_MEDIA_THUMBNAIL_MAX_EDGE = 800
export const MATRIX_MEDIA_JPEG_QUALITY = 0.8
/** Upper bound on decoded source pixels (~160 MiB RGBA) to block decompression bombs / huge panoramas. */
export const MATRIX_MEDIA_MAX_SOURCE_PIXELS = 40_000_000
const MATRIX_MEDIA_HEADER_PREFIX_BYTES = 262_144
const MATRIX_MEDIA_JPEG_FALLBACK_QUALITY = 0.6
const MATRIX_MEDIA_VIDEO_PROBE_TIMEOUT_MS = 5_000

const VIDEO_MIME_SET = new Set<string>(MATRIX_MEDIA_VIDEO_MIME_TYPES)
const ALPHA_IMAGE_MIMES = new Set(['image/png', 'image/webp', 'image/avif'])

export interface PreparedMediaAttachment {
  name: string
  bytes: Uint8Array
  contentType: string
  /** Present when ready to send as inline `m.image` / `m.video`; absent on `fallbackFile`. */
  media?: MatrixAttachMedia
  /** Readable video in an allowed container whose codec is unsupported in the browser decoder. */
  fallbackFile?: true
  /** CSP-safe `data:` URL for staged composer preview (never `blob:`), when available. */
  previewUrl?: string
}

export interface PrepareMediaOptions {
  signal?: AbortSignal
}

export interface PrepareVideoOptions extends PrepareMediaOptions {
  probeTimeoutMs?: number
}

function abortError(): Error {
  if (typeof DOMException === 'function') {
    return new DOMException('The operation was aborted.', 'AbortError')
  }

  return Object.assign(new Error('The operation was aborted.'), { name: 'AbortError' })
}

function throwIfAborted(signal: AbortSignal | undefined): void {
  if (signal?.aborted) {
    throw abortError()
  }
}

function normalizeMime(type: string): string {
  return type.split(';', 1)[0]!.trim().toLowerCase()
}

function readU16BE(bytes: Uint8Array, offset: number): number {
  return (bytes[offset]! << 8) | bytes[offset + 1]!
}

function readU16LE(bytes: Uint8Array, offset: number): number {
  return bytes[offset]! | (bytes[offset + 1]! << 8)
}

function readU24LE(bytes: Uint8Array, offset: number): number {
  return bytes[offset]! | (bytes[offset + 1]! << 8) | (bytes[offset + 2]! << 16)
}

function readU32BE(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset]! << 24) | (bytes[offset + 1]! << 16) | (bytes[offset + 2]! << 8) | bytes[offset + 3]!) >>> 0
  )
}

function readU32LE(bytes: Uint8Array, offset: number): number {
  return (
    (bytes[offset]! | (bytes[offset + 1]! << 8) | (bytes[offset + 2]! << 16) | (bytes[offset + 3]! << 24)) >>> 0
  )
}

function readI32LE(bytes: Uint8Array, offset: number): number {
  return bytes[offset]! | (bytes[offset + 1]! << 8) | (bytes[offset + 2]! << 16) | (bytes[offset + 3]! << 24)
}

function asciiAt(bytes: Uint8Array, offset: number, length: number): string {
  if (offset < 0 || offset + length > bytes.length) {
    return ''
  }

  let text = ''

  for (let index = 0; index < length; index++) {
    text += String.fromCharCode(bytes[offset + index]!)
  }

  return text
}

function parseJpegDimensions(bytes: Uint8Array): { width: number; height: number } | undefined {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) {
    return undefined
  }

  let offset = 2

  while (offset + 1 < bytes.length) {
    while (offset < bytes.length && bytes[offset] === 0xff) {
      offset++
    }

    if (offset >= bytes.length) {
      break
    }

    const marker = bytes[offset++]!

    if (marker === 0xd9 || marker === 0xda) {
      break
    }

    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) {
      continue
    }

    if (offset + 2 > bytes.length) {
      break
    }

    const segmentLength = readU16BE(bytes, offset)

    if (segmentLength < 2) {
      break
    }

    const isSof =
      marker >= 0xc0 &&
      marker <= 0xcf &&
      marker !== 0xc4 &&
      marker !== 0xc8 &&
      marker !== 0xcc

    if (isSof && segmentLength >= 7 && offset + 7 <= bytes.length) {
      const height = readU16BE(bytes, offset + 3)
      const width = readU16BE(bytes, offset + 5)

      if (width > 0 && height > 0) {
        return { width, height }
      }
    }

    if (offset + segmentLength > bytes.length) {
      break
    }

    offset += segmentLength
  }

  return undefined
}

function parseWebpDimensions(bytes: Uint8Array): { width: number; height: number } | undefined {
  if (bytes.length < 30 || asciiAt(bytes, 0, 4) !== 'RIFF' || asciiAt(bytes, 8, 4) !== 'WEBP') {
    return undefined
  }

  const chunk = asciiAt(bytes, 12, 4)

  if (chunk === 'VP8X') {
    const width = readU24LE(bytes, 24) + 1
    const height = readU24LE(bytes, 27) + 1

    return width > 0 && height > 0 ? { width, height } : undefined
  }

  if (chunk === 'VP8L' && bytes[20] === 0x2f) {
    const bits = readU32LE(bytes, 21)
    const width = (bits & 0x3fff) + 1
    const height = ((bits >>> 14) & 0x3fff) + 1

    return width > 0 && height > 0 ? { width, height } : undefined
  }

  if (chunk === 'VP8 ' && bytes[23] === 0x9d && bytes[24] === 0x01 && bytes[25] === 0x2a) {
    const width = readU16LE(bytes, 26) & 0x3fff
    const height = readU16LE(bytes, 28) & 0x3fff

    return width > 0 && height > 0 ? { width, height } : undefined
  }

  return undefined
}

function parseAvifDimensions(bytes: Uint8Array): { width: number; height: number } | undefined {
  if (bytes.length < 12 || asciiAt(bytes, 4, 4) !== 'ftyp') {
    return undefined
  }

  const ftypSize = readU32BE(bytes, 0)
  const ftypEnd = Math.min(bytes.length, ftypSize >= 12 ? ftypSize : bytes.length)
  const brands: string[] = [asciiAt(bytes, 8, 4)]

  for (let offset = 16; offset + 4 <= ftypEnd; offset += 4) {
    brands.push(asciiAt(bytes, offset, 4))
  }

  if (!brands.includes('avif') && !brands.includes('avis')) {
    return undefined
  }

  let best: { width: number; height: number } | undefined

  const scanBoxes = (start: number, end: number, depth: number) => {
    if (depth > 6) {
      return
    }

    let offset = start

    while (offset + 8 <= end) {
      let boxSize = readU32BE(bytes, offset)
      let headerSize = 8
      const type = asciiAt(bytes, offset + 4, 4)

      if (boxSize === 1) {
        if (offset + 16 > end) {
          break
        }

        const hi = readU32BE(bytes, offset + 8)
        const lo = readU32BE(bytes, offset + 12)
        boxSize = hi * 2 ** 32 + lo
        headerSize = 16
      } else if (boxSize === 0) {
        boxSize = end - offset
      }

      if (boxSize < headerSize || offset + boxSize > end) {
        break
      }

      const payloadStart = offset + headerSize
      const boxEnd = offset + boxSize

      if (type === 'ispe' && payloadStart + 12 <= boxEnd) {
        const width = readU32BE(bytes, payloadStart + 4)
        const height = readU32BE(bytes, payloadStart + 8)

        if (width > 0 && height > 0) {
          const bestArea = best ? best.width * best.height : 0
          const area = width * height

          if (
            !best ||
            area > bestArea ||
            Math.max(width, height) > Math.max(best.width, best.height)
          ) {
            best = { width, height }
          }
        }
      } else if (type === 'meta' && payloadStart + 4 <= boxEnd) {
        scanBoxes(payloadStart + 4, boxEnd, depth + 1)
      } else if (type === 'iprp' || type === 'ipco') {
        scanBoxes(payloadStart, boxEnd, depth + 1)
      }

      offset = boxEnd
    }
  }

  scanBoxes(0, bytes.length, 0)

  return best
}

/**
 * Parses source image dimensions directly from PNG, JPEG, WebP, GIF, BMP, or AVIF header bytes
 * before full bitmap decoding, enabling decompression-bomb / huge-panorama rejection before OOM.
 */
export function parseImageHeaderDimensions(bytes: Uint8Array): { width: number; height: number } | undefined {
  // PNG: 8-byte signature + IHDR chunk at offset 12
  if (
    bytes.length >= 24 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a &&
    asciiAt(bytes, 12, 4) === 'IHDR'
  ) {
    const width = readU32BE(bytes, 16)
    const height = readU32BE(bytes, 20)

    return width > 0 && height > 0 ? { width, height } : undefined
  }

  // GIF: GIF87a / GIF89a logical screen descriptor
  if (bytes.length >= 10 && (asciiAt(bytes, 0, 6) === 'GIF87a' || asciiAt(bytes, 0, 6) === 'GIF89a')) {
    const width = readU16LE(bytes, 6)
    const height = readU16LE(bytes, 8)

    return width > 0 && height > 0 ? { width, height } : undefined
  }

  // BMP: BM + DIB header (CORE=12 or INFO>=40)
  if (bytes.length >= 22 && bytes[0] === 0x42 && bytes[1] === 0x4d) {
    const dibSize = readU32LE(bytes, 14)

    if (dibSize === 12) {
      const width = readU16LE(bytes, 18)
      const height = readU16LE(bytes, 20)

      return width > 0 && height > 0 ? { width, height } : undefined
    }

    if (dibSize >= 40 && bytes.length >= 26) {
      const width = readI32LE(bytes, 18)
      const height = Math.abs(readI32LE(bytes, 22))

      return width > 0 && height > 0 ? { width, height } : undefined
    }
  }

  return parseWebpDimensions(bytes) ?? parseJpegDimensions(bytes) ?? parseAvifDimensions(bytes)
}

function assertSourceDimensionsWithinBounds(width: number, height: number): void {
  if (
    width > MATRIX_MEDIA_MAX_DIMENSION ||
    height > MATRIX_MEDIA_MAX_DIMENSION ||
    width * height > MATRIX_MEDIA_MAX_SOURCE_PIXELS
  ) {
    throw new Error('matrix_file_invalid')
  }
}

async function readHeaderPrefix(file: File): Promise<Uint8Array> {
  const slice = file.size > MATRIX_MEDIA_HEADER_PREFIX_BYTES ? file.slice(0, MATRIX_MEDIA_HEADER_PREFIX_BYTES) : file

  return new Uint8Array(await slice.arrayBuffer())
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
  sourceHeight: number,
  signal?: AbortSignal
): Promise<MatrixAttachMediaThumbnail | undefined> {
  throwIfAborted(signal)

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
    throwIfAborted(signal)

    const bytes = await canvasToBytes(canvas, 'image/jpeg', quality)

    throwIfAborted(signal)

    if (bytes && bytes.byteLength <= MATRIX_ROOM_SHARED_THUMBNAIL_MAX_BYTES) {
      return { bytes, mimeType: 'image/jpeg', width: size.width, height: size.height }
    }
  }

  return undefined
}

let bitmapDecodeChain: Promise<void> = Promise.resolve()

function waitForPriorOrAbort(prior: Promise<void>, signal: AbortSignal | undefined): Promise<void> {
  if (!signal) {
    return prior
  }

  if (signal.aborted) {
    return Promise.reject(abortError())
  }

  return new Promise<void>((resolve, reject) => {
    const onAbort = () => reject(abortError())

    signal.addEventListener('abort', onAbort, { once: true })
    void prior.then(
      () => {
        signal.removeEventListener('abort', onAbort)
        resolve()
      },
      () => {
        signal.removeEventListener('abort', onAbort)
        resolve()
      }
    )
  })
}

/**
 * Serializes `createImageBitmap` allocations across rapid file replacements: waits for any prior
 * in-flight decode + `bitmap.close()` to settle before allocating the next bitmap, while still
 * letting an aborted queued caller exit immediately.
 */
async function runSerializedImagePreparation<T>(
  signal: AbortSignal | undefined,
  work: () => Promise<T>
): Promise<T> {
  throwIfAborted(signal)

  const prior = bitmapDecodeChain
  let release!: () => void

  const gate = new Promise<void>(resolve => {
    release = resolve
  })

  bitmapDecodeChain = prior.then(
    () => gate,
    () => gate
  )

  try {
    await waitForPriorOrAbort(prior, signal)
    throwIfAborted(signal)

    return await work()
  } finally {
    release()
  }
}

async function decodeImageBitmap(file: File, signal?: AbortSignal): Promise<ImageBitmap> {
  throwIfAborted(signal)

  if (typeof createImageBitmap !== 'function') {
    throw new Error('media_unreadable')
  }

  let bitmap: ImageBitmap

  try {
    bitmap = await createImageBitmap(file)
  } catch {
    throwIfAborted(signal)
    throw new Error('media_unreadable')
  }

  if (signal?.aborted) {
    bitmap.close?.()
    throw abortError()
  }

  if (
    !bitmap ||
    !Number.isFinite(bitmap.width) ||
    !Number.isFinite(bitmap.height) ||
    bitmap.width < 1 ||
    bitmap.height < 1
  ) {
    bitmap?.close?.()
    throw new Error('media_unreadable')
  }

  try {
    assertSourceDimensionsWithinBounds(Math.round(bitmap.width), Math.round(bitmap.height))
  } catch (error) {
    bitmap.close?.()
    throw error
  }

  return bitmap
}

/**
 * Prepares an image for Matrix upload: validates source header dimensions before decode, decodes
 * via `createImageBitmap`, re-encodes through a 2D `<canvas>` (max long side 2560 px, baking EXIF
 * orientation and stripping EXIF/GPS metadata), preserves animated GIF bytes under
 * `MATRIX_MAX_FILE_BYTES`, derives the filename extension from the final encoding, and builds an
 * 800 px JPEG thumbnail plus a CSP-safe `data:` preview URL. Never falls back to raw unstripped bytes.
 */
export async function prepareImageAttachment(
  file: File,
  options: PrepareMediaOptions = {}
): Promise<PreparedMediaAttachment> {
  const { signal } = options

  throwIfAborted(signal)

  const mime = normalizeMime(file.type)

  if (file.size === 0 || mime === 'image/svg+xml') {
    throw new Error('media_unreadable')
  }

  if (mime === 'image/gif') {
    if (file.size > MATRIX_MAX_FILE_BYTES) {
      throw new Error('matrix_file_invalid')
    }

    const bytes = new Uint8Array(await file.arrayBuffer())

    throwIfAborted(signal)

    if (!bytes.byteLength || bytes.byteLength > MATRIX_MAX_FILE_BYTES) {
      throw new Error('matrix_file_invalid')
    }

    const headerDimensions = parseImageHeaderDimensions(bytes)

    if (headerDimensions) {
      assertSourceDimensionsWithinBounds(headerDimensions.width, headerDimensions.height)
    }

    return runSerializedImagePreparation(signal, async () => {
      const bitmap = await decodeImageBitmap(file, signal)

      try {
        const width = Math.round(bitmap.width)
        const height = Math.round(bitmap.height)

        assertSourceDimensionsWithinBounds(width, height)

        const thumbnail = await encodeJpegThumbnail(bitmap, width, height, signal)

        throwIfAborted(signal)

        const previewUrl = thumbnail ? photoPreviewUrl({ bytes: thumbnail.bytes, type: 'image/jpeg' }) : undefined

        return {
          name: matrixMediaFilenameForMime(file.name, 'image/gif'),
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
    })
  }

  const headerBytes = await readHeaderPrefix(file)

  throwIfAborted(signal)

  const headerDimensions = parseImageHeaderDimensions(headerBytes)

  if (headerDimensions) {
    assertSourceDimensionsWithinBounds(headerDimensions.width, headerDimensions.height)
  }

  return runSerializedImagePreparation(signal, async () => {
    const bitmap = await decodeImageBitmap(file, signal)

    try {
      throwIfAborted(signal)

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
        throwIfAborted(signal)

        const candidate = await canvasToBytes(canvas, type, quality)

        throwIfAborted(signal)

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

      const thumbnail = await encodeJpegThumbnail(bitmap, fullSize.width, fullSize.height, signal)

      throwIfAborted(signal)

      const previewUrl = thumbnail ? photoPreviewUrl({ bytes: thumbnail.bytes, type: 'image/jpeg' }) : undefined

      return {
        name: matrixMediaFilenameForMime(file.name, encoded.mimeType),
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
  })
}

function waitForVideoEvent(
  video: HTMLVideoElement,
  events: readonly string[],
  timeoutMs: number,
  signal?: AbortSignal
): Promise<'ok' | 'error' | 'timeout' | 'aborted'> {
  if (signal?.aborted) {
    return Promise.resolve('aborted')
  }

  return new Promise(resolve => {
    let settled = false

    const finish = (outcome: 'ok' | 'error' | 'timeout' | 'aborted') => {
      if (settled) {
        return
      }

      settled = true
      clearTimeout(timer)

      for (const name of events) {
        video.removeEventListener(name, onSuccess)
      }

      video.removeEventListener('error', onError)
      signal?.removeEventListener('abort', onAbort)
      resolve(outcome)
    }

    const onSuccess = () => finish('ok')
    const onError = () => finish('error')
    const onAbort = () => finish('aborted')
    const timer = setTimeout(() => finish('timeout'), Math.max(0, timeoutMs))

    for (const name of events) {
      video.addEventListener(name, onSuccess, { once: true })
    }

    video.addEventListener('error', onError, { once: true })
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

async function probeVideoMedia(
  file: File,
  timeoutMs: number,
  signal?: AbortSignal
): Promise<
  | { playable: false }
  | {
      playable: true
      width: number
      height: number
      duration?: number
      thumbnail?: MatrixAttachMediaThumbnail
      previewUrl?: string
    }
> {
  throwIfAborted(signal)

  if (typeof URL.createObjectURL !== 'function' || typeof URL.revokeObjectURL !== 'function') {
    return { playable: false }
  }

  const objectUrl = URL.createObjectURL(file)
  const video = document.createElement('video')
  const deadline = Date.now() + timeoutMs

  try {
    video.preload = 'auto'
    video.muted = true
    video.playsInline = true
    const metadataPromise = waitForVideoEvent(video, ['loadedmetadata'], timeoutMs, signal)
    video.src = objectUrl

    const metadataOutcome = await metadataPromise

    if (metadataOutcome === 'aborted' || signal?.aborted) {
      throw abortError()
    }

    if (metadataOutcome !== 'ok') {
      return { playable: false }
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

    if (!hasDimensions) {
      return { playable: false }
    }

    const duration =
      typeof video.duration === 'number' && Number.isFinite(video.duration) && video.duration >= 0
        ? Math.round(video.duration * 1000)
        : undefined

    let thumbnail: MatrixAttachMediaThumbnail | undefined

    const remaining = deadline - Date.now()

    const frameOutcome =
      video.readyState >= 2
        ? 'ok'
        : remaining > 0
          ? await waitForVideoEvent(video, ['loadeddata', 'canplay', 'seeked'], remaining, signal)
          : 'timeout'

    if (frameOutcome === 'aborted' || signal?.aborted) {
      throw abortError()
    }

    // Container metadata parsed, but the video decoder failed to decode a first frame
    // (e.g., unsupported video codec inside MP4/MOV): fall back to ordinary m.file.
    if (frameOutcome !== 'ok') {
      return { playable: false }
    }

    try {
      thumbnail = await encodeJpegThumbnail(video, rawWidth, rawHeight, signal)
    } catch (error) {
      if ((error as Error)?.name === 'AbortError' || signal?.aborted) {
        throw abortError()
      }

      thumbnail = undefined
    }

    throwIfAborted(signal)

    const previewUrl = thumbnail ? photoPreviewUrl({ bytes: thumbnail.bytes, type: 'image/jpeg' }) : undefined

    return {
      playable: true,
      width: rawWidth,
      height: rawHeight,
      ...(duration !== undefined ? { duration } : {}),
      ...(thumbnail ? { thumbnail } : {}),
      ...(previewUrl ? { previewUrl } : {})
    }
  } catch (error) {
    if ((error as Error)?.name === 'AbortError' || signal?.aborted) {
      throw abortError()
    }

    return { playable: false }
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
 * When a readable video container's codec is unsupported in the browser decoder, returns
 * `{ name, bytes, contentType, fallbackFile: true }` (with `media` omitted) so the caller can
 * fall back to sending a plain `m.file`. Playable videos whose poster extraction fails still send
 * as `m.video` without a thumbnail. Always revokes temporary object URLs in `finally`.
 */
export async function prepareVideoAttachment(
  file: File,
  options: PrepareVideoOptions = {}
): Promise<PreparedMediaAttachment> {
  const { signal } = options

  throwIfAborted(signal)

  if (file.size === 0 || file.size > MATRIX_MAX_FILE_BYTES) {
    throw new Error('matrix_file_invalid')
  }

  const mimeType = resolveVideoMime(file)

  if (!mimeType) {
    throw new Error('matrix_file_invalid')
  }

  const bytes = new Uint8Array(await file.arrayBuffer())

  throwIfAborted(signal)

  if (!bytes.byteLength || bytes.byteLength > MATRIX_MAX_FILE_BYTES) {
    throw new Error('matrix_file_invalid')
  }

  const probe = await probeVideoMedia(file, options.probeTimeoutMs ?? MATRIX_MEDIA_VIDEO_PROBE_TIMEOUT_MS, signal)

  throwIfAborted(signal)

  if (!probe.playable) {
    return {
      name: file.name || matrixMediaFilenameForMime('', mimeType),
      bytes,
      contentType: mimeType,
      fallbackFile: true
    }
  }

  return {
    name: matrixMediaFilenameForMime(file.name, mimeType),
    bytes,
    contentType: mimeType,
    media: {
      kind: 'video',
      mimeType,
      width: probe.width,
      height: probe.height,
      ...(probe.duration !== undefined ? { duration: probe.duration } : {}),
      ...(probe.thumbnail ? { thumbnail: probe.thumbnail } : {})
    },
    ...(probe.previewUrl ? { previewUrl: probe.previewUrl } : {})
  }
}
