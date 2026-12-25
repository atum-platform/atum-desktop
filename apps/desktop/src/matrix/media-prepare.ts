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
const ASCII = new TextDecoder('ascii')

export interface PreparedMediaAttachment {
  name: string
  bytes: Uint8Array
  contentType: string
  media?: MatrixAttachMedia
  fallbackFile?: true
  previewUrl?: string
}

export interface PrepareMediaOptions {
  signal?: AbortSignal
}

export interface PrepareVideoOptions extends PrepareMediaOptions {
  probeTimeoutMs?: number
}

type Dimensions = { width: number; height: number }

const abortError = (): Error =>
  typeof DOMException === 'function'
    ? new DOMException('The operation was aborted.', 'AbortError')
    : Object.assign(new Error('The operation was aborted.'), { name: 'AbortError' })

const throwIfAborted = (signal?: AbortSignal): void => {
  if (signal?.aborted) { throw abortError() }
}

const normalizeMime = (type: string) => type.split(';', 1)[0]!.trim().toLowerCase()
const validDims = (width: number, height: number): Dimensions | undefined =>
  width > 0 && height > 0 ? { width, height } : undefined
const asciiAt = (bytes: Uint8Array, offset: number, length: number) =>
  offset >= 0 && offset + length <= bytes.length ? ASCII.decode(bytes.subarray(offset, offset + length)) : ''

function parseJpegDimensions(bytes: Uint8Array, view: DataView): Dimensions | undefined {
  if (bytes.length < 4 || view.getUint16(0, false) !== 0xffd8) { return undefined }

  let offset = 2

  while (offset + 1 < bytes.length) {
    while (offset < bytes.length && bytes[offset] === 0xff) { offset++ }
    if (offset >= bytes.length) { break }

    const marker = bytes[offset++]!
    if (marker === 0xd9 || marker === 0xda) { break }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) { continue }
    if (offset + 2 > bytes.length) { break }

    const len = view.getUint16(offset, false)
    if (len < 2) { break }

    const isSof = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc
    if (isSof && len >= 7 && offset + 7 <= bytes.length) {
      const dims = validDims(view.getUint16(offset + 5, false), view.getUint16(offset + 3, false))
      if (dims) { return dims }
    }

    if (offset + len > bytes.length) { break }
    offset += len
  }

  return undefined
}

function parseWebpDimensions(bytes: Uint8Array, view: DataView): Dimensions | undefined {
  if (bytes.length < 30 || asciiAt(bytes, 0, 4) !== 'RIFF' || asciiAt(bytes, 8, 4) !== 'WEBP') { return undefined }

  const chunk = asciiAt(bytes, 12, 4)
  if (chunk === 'VP8X') {
    const u24 = (o: number) => (bytes[o]! | (bytes[o + 1]! << 8) | (bytes[o + 2]! << 16)) + 1

    return validDims(u24(24), u24(27))
  }
  if (chunk === 'VP8L' && bytes[20] === 0x2f) {
    const bits = view.getUint32(21, true)

    return validDims((bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1)
  }
  if (chunk === 'VP8 ' && bytes[23] === 0x9d && bytes[24] === 0x01 && bytes[25] === 0x2a) {
    return validDims(view.getUint16(26, true) & 0x3fff, view.getUint16(28, true) & 0x3fff)
  }

  return undefined
}

function parseAvifDimensions(bytes: Uint8Array, view: DataView): Dimensions | undefined {
  if (bytes.length < 12 || asciiAt(bytes, 4, 4) !== 'ftyp') { return undefined }

  const ftypSize = view.getUint32(0, false)
  const ftypEnd = Math.min(bytes.length, ftypSize >= 12 ? ftypSize : bytes.length)
  const brands = [asciiAt(bytes, 8, 4)]

  for (let offset = 16; offset + 4 <= ftypEnd; offset += 4) { brands.push(asciiAt(bytes, offset, 4)) }
  if (!brands.includes('avif') && !brands.includes('avis')) { return undefined }

  let best: Dimensions | undefined

  const scan = (start: number, end: number, depth: number) => {
    if (depth > 6) { return }

    for (let offset = start; offset + 8 <= end;) {
      let boxSize = view.getUint32(offset, false)
      let headerSize = 8
      const type = asciiAt(bytes, offset + 4, 4)

      if (boxSize === 1) {
        if (offset + 16 > end) { break }
        boxSize = view.getUint32(offset + 8, false) * 2 ** 32 + view.getUint32(offset + 12, false)
        headerSize = 16
      } else if (boxSize === 0) {
        boxSize = end - offset
      }

      if (boxSize < headerSize || offset + boxSize > end) { break }

      const payloadStart = offset + headerSize
      const boxEnd = offset + boxSize

      if (type === 'ispe' && payloadStart + 12 <= boxEnd) {
        const dims = validDims(view.getUint32(payloadStart + 4, false), view.getUint32(payloadStart + 8, false))

        if (dims && (!best || dims.width * dims.height > best.width * best.height ||
          Math.max(dims.width, dims.height) > Math.max(best.width, best.height))) {
          best = dims
        }
      } else if (type === 'meta' && payloadStart + 4 <= boxEnd) {
        scan(payloadStart + 4, boxEnd, depth + 1)
      } else if (type === 'iprp' || type === 'ipco') {
        scan(payloadStart, boxEnd, depth + 1)
      }

      offset = boxEnd
    }
  }

  scan(0, bytes.length, 0)

  return best
}

/**
 * Parses source image dimensions from PNG, JPEG, WebP, GIF, BMP, or AVIF header bytes
 * before bitmap decoding so decompression bombs / oversized panoramas fail before OOM.
 */
export function parseImageHeaderDimensions(bytes: Uint8Array): Dimensions | undefined {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)

  if (bytes.length >= 24 && view.getUint32(0, false) === 0x89504e47 && view.getUint32(4, false) === 0x0d0a1a0a && asciiAt(bytes, 12, 4) === 'IHDR') {
    return validDims(view.getUint32(16, false), view.getUint32(20, false))
  }

  if (bytes.length >= 10 && (asciiAt(bytes, 0, 6) === 'GIF87a' || asciiAt(bytes, 0, 6) === 'GIF89a')) {
    return validDims(view.getUint16(6, true), view.getUint16(8, true))
  }

  if (bytes.length >= 22 && bytes[0] === 0x42 && bytes[1] === 0x4d) {
    const dibSize = view.getUint32(14, true)
    if (dibSize === 12) { return validDims(view.getUint16(18, true), view.getUint16(20, true)) }
    if (dibSize >= 40 && bytes.length >= 26) { return validDims(view.getInt32(18, true), Math.abs(view.getInt32(22, true))) }
  }

  return parseWebpDimensions(bytes, view) ?? parseJpegDimensions(bytes, view) ?? parseAvifDimensions(bytes, view)
}

function assertSourceDimensionsWithinBounds(width: number, height: number): void {
  if (width > MATRIX_MEDIA_MAX_DIMENSION || height > MATRIX_MEDIA_MAX_DIMENSION || width * height > MATRIX_MEDIA_MAX_SOURCE_PIXELS) {
    throw new Error('matrix_file_invalid')
  }
}

async function readHeaderPrefix(file: File): Promise<Uint8Array> {
  const slice = file.size > MATRIX_MEDIA_HEADER_PREFIX_BYTES ? file.slice(0, MATRIX_MEDIA_HEADER_PREFIX_BYTES) : file

  return new Uint8Array(await slice.arrayBuffer())
}

const VIDEO_EXT_MIMES: ReadonlyArray<readonly [string, string]> = [
  ['.mp4', 'video/mp4'],
  ['.m4v', 'video/mp4'],
  ['.webm', 'video/webm'],
  ['.mov', 'video/quicktime']
]

function resolveVideoMime(file: Pick<File, 'type' | 'name'>): string | undefined {
  const normalized = normalizeMime(file.type)
  if (VIDEO_MIME_SET.has(normalized)) { return normalized }
  if (normalized) { return undefined }

  const lower = file.name.toLowerCase()

  return VIDEO_EXT_MIMES.find(([ext]) => lower.endsWith(ext))?.[1]
}

function canvasHasAlpha(context: CanvasRenderingContext2D, width: number, height: number): boolean {
  if (typeof context.getImageData !== 'function') { return false }

  try {
    const { data } = context.getImageData(0, 0, width, height)

    for (let i = 3; i < data.length; i += 4) {
      if (data[i]! < 255) { return true }
    }
  } catch { /* tainted/unavailable */ }

  return false
}

async function canvasToBytes(
  canvas: HTMLCanvasElement,
  type: 'image/jpeg' | 'image/png',
  quality?: number
): Promise<Uint8Array | null> {
  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, type, quality))

  if (!blob || (blob.type && blob.type !== type) || blob.size === 0) { return null }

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

  if (!context) { return undefined }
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

function waitForPriorOrAbort(prior: Promise<void>, signal?: AbortSignal): Promise<void> {
  if (!signal) { return prior }
  if (signal.aborted) { return Promise.reject(abortError()) }

  return new Promise<void>((resolve, reject) => {
    const onAbort = () => reject(abortError())
    const done = () => { signal.removeEventListener('abort', onAbort); resolve() }
    signal.addEventListener('abort', onAbort, { once: true })
    void prior.then(done, done)
  })
}

async function runSerializedImagePreparation<T>(signal: AbortSignal | undefined, work: () => Promise<T>): Promise<T> {
  throwIfAborted(signal)

  const prior = bitmapDecodeChain
  let release!: () => void
  const gate = new Promise<void>(resolve => { release = resolve })
  bitmapDecodeChain = prior.then(() => gate, () => gate)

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
  if (typeof createImageBitmap !== 'function') { throw new Error('media_unreadable') }

  let bitmap: ImageBitmap

  try {
    bitmap = await createImageBitmap(file)
  } catch {
    throwIfAborted(signal)
    throw new Error('media_unreadable')
  }

  if (signal?.aborted) { bitmap.close?.(); throw abortError() }

  if (!bitmap || !Number.isFinite(bitmap.width) || !Number.isFinite(bitmap.height) || bitmap.width < 1 || bitmap.height < 1) {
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

async function buildPreparedImageResult(
  bitmap: ImageBitmap,
  originalName: string,
  bytes: Uint8Array,
  mimeType: 'image/gif' | 'image/png' | 'image/jpeg',
  width: number,
  height: number,
  signal?: AbortSignal
): Promise<PreparedMediaAttachment> {
  const thumbnail = await encodeJpegThumbnail(bitmap, width, height, signal)
  throwIfAborted(signal)
  const previewUrl = thumbnail ? photoPreviewUrl({ bytes: thumbnail.bytes, type: 'image/jpeg' }) : undefined

  return {
    name: matrixMediaFilenameForMime(originalName, mimeType),
    bytes,
    contentType: mimeType,
    media: { kind: 'image', mimeType, width, height, ...(thumbnail ? { thumbnail } : {}) },
    ...(previewUrl ? { previewUrl } : {})
  }
}

export async function prepareImageAttachment(
  file: File,
  options: PrepareMediaOptions = {}
): Promise<PreparedMediaAttachment> {
  const { signal } = options
  throwIfAborted(signal)

  const mime = normalizeMime(file.type)
  if (file.size === 0 || mime === 'image/svg+xml') { throw new Error('media_unreadable') }

  let gifBytes: Uint8Array | undefined

  if (mime === 'image/gif') {
    if (file.size > MATRIX_MAX_FILE_BYTES) { throw new Error('matrix_file_invalid') }
    gifBytes = new Uint8Array(await file.arrayBuffer())
    throwIfAborted(signal)
    if (!gifBytes.byteLength || gifBytes.byteLength > MATRIX_MAX_FILE_BYTES) { throw new Error('matrix_file_invalid') }
  }

  const headerBytes = gifBytes ?? (await readHeaderPrefix(file))
  throwIfAborted(signal)

  const headerDimensions = parseImageHeaderDimensions(headerBytes)
  if (headerDimensions) { assertSourceDimensionsWithinBounds(headerDimensions.width, headerDimensions.height) }

  return runSerializedImagePreparation(signal, async () => {
    const bitmap = await decodeImageBitmap(file, signal)

    try {
      throwIfAborted(signal)

      if (gifBytes) {
        const width = Math.round(bitmap.width)
        const height = Math.round(bitmap.height)
        assertSourceDimensionsWithinBounds(width, height)

        return await buildPreparedImageResult(bitmap, file.name, gifBytes, 'image/gif', width, height, signal)
      }

      const fullSize = photoFit(bitmap.width, bitmap.height, MATRIX_MEDIA_IMAGE_MAX_EDGE)
      const canvas = document.createElement('canvas')
      canvas.width = fullSize.width
      canvas.height = fullSize.height
      const context = canvas.getContext('2d')

      if (!context) { throw new Error('media_unreadable') }
      context.drawImage(bitmap, 0, 0, fullSize.width, fullSize.height)

      const jpegAttempts: Array<readonly ['image/png' | 'image/jpeg', number | undefined]> = [
        ['image/jpeg', MATRIX_MEDIA_JPEG_QUALITY],
        ['image/jpeg', MATRIX_MEDIA_JPEG_FALLBACK_QUALITY]
      ]
      const attempts = ALPHA_IMAGE_MIMES.has(mime) && canvasHasAlpha(context, fullSize.width, fullSize.height)
        ? ([['image/png', undefined], ...jpegAttempts] as const)
        : jpegAttempts

      let encoded: { bytes: Uint8Array; mimeType: 'image/png' | 'image/jpeg' } | undefined
      let sawOversized = false

      for (const [type, quality] of attempts) {
        throwIfAborted(signal)
        const candidate = await canvasToBytes(canvas, type, quality)
        throwIfAborted(signal)

        if (!candidate) { continue }
        if (candidate.byteLength <= MATRIX_MAX_FILE_BYTES) { encoded = { bytes: candidate, mimeType: type }; break }
        sawOversized = true
      }

      if (!encoded) { throw new Error(sawOversized ? 'matrix_file_invalid' : 'media_unreadable') }

      return await buildPreparedImageResult(bitmap, file.name, encoded.bytes, encoded.mimeType, fullSize.width, fullSize.height, signal)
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
  if (signal?.aborted) { return Promise.resolve('aborted') }

  return new Promise(resolve => {
    let settled = false
    const finish = (outcome: 'ok' | 'error' | 'timeout' | 'aborted') => {
      if (settled) { return }
      settled = true
      clearTimeout(timer)
      for (const name of events) { video.removeEventListener(name, onSuccess) }
      video.removeEventListener('error', onError)
      signal?.removeEventListener('abort', onAbort)
      resolve(outcome)
    }

    const onSuccess = () => finish('ok')
    const onError = () => finish('error')
    const onAbort = () => finish('aborted')
    const timer = setTimeout(() => finish('timeout'), Math.max(0, timeoutMs))

    for (const name of events) { video.addEventListener(name, onSuccess, { once: true }) }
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
  | { playable: true; width: number; height: number; duration?: number; thumbnail?: MatrixAttachMediaThumbnail; previewUrl?: string }
> {
  throwIfAborted(signal)
  if (typeof URL.createObjectURL !== 'function' || typeof URL.revokeObjectURL !== 'function') { return { playable: false } }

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
    if (metadataOutcome === 'aborted' || signal?.aborted) { throw abortError() }
    if (metadataOutcome !== 'ok') { return { playable: false } }

    const rawWidth = Math.round(video.videoWidth)
    const rawHeight = Math.round(video.videoHeight)
    const valid = (n: number) => Number.isInteger(n) && n >= 1 && n <= MATRIX_MEDIA_MAX_DIMENSION

    if (!valid(rawWidth) || !valid(rawHeight)) { return { playable: false } }

    const duration =
      typeof video.duration === 'number' && Number.isFinite(video.duration) && video.duration >= 0
        ? Math.round(video.duration * 1000)
        : undefined

    const remaining = deadline - Date.now()
    const frameOutcome =
      video.readyState >= 2
        ? 'ok'
        : remaining > 0
          ? await waitForVideoEvent(video, ['loadeddata', 'canplay', 'seeked'], remaining, signal)
          : 'timeout'

    if (frameOutcome === 'aborted' || signal?.aborted) { throw abortError() }
    if (frameOutcome !== 'ok') { return { playable: false } }

    let thumbnail: MatrixAttachMediaThumbnail | undefined

    try {
      thumbnail = await encodeJpegThumbnail(video, rawWidth, rawHeight, signal)
    } catch (error) {
      if ((error as Error)?.name === 'AbortError' || signal?.aborted) { throw abortError() }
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
    if ((error as Error)?.name === 'AbortError' || signal?.aborted) { throw abortError() }

    return { playable: false }
  } finally {
    try { video.removeAttribute('src'); video.load?.() } catch { /* jsdom media load stub */ }
    URL.revokeObjectURL(objectUrl)
  }
}

export async function prepareVideoAttachment(
  file: File,
  options: PrepareVideoOptions = {}
): Promise<PreparedMediaAttachment> {
  const { signal } = options
  throwIfAborted(signal)

  if (file.size === 0 || file.size > MATRIX_MAX_FILE_BYTES) { throw new Error('matrix_file_invalid') }

  const mimeType = resolveVideoMime(file)
  if (!mimeType) { throw new Error('matrix_file_invalid') }

  const bytes = new Uint8Array(await file.arrayBuffer())
  throwIfAborted(signal)
  if (!bytes.byteLength || bytes.byteLength > MATRIX_MAX_FILE_BYTES) { throw new Error('matrix_file_invalid') }

  const probe = await probeVideoMedia(file, options.probeTimeoutMs ?? MATRIX_MEDIA_VIDEO_PROBE_TIMEOUT_MS, signal)
  throwIfAborted(signal)

  if (!probe.playable) {
    return { name: file.name || matrixMediaFilenameForMime('', mimeType), bytes, contentType: mimeType, fallbackFile: true }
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
