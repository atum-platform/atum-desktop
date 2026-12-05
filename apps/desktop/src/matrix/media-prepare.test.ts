import { afterEach, describe, expect, it, vi } from 'vitest'

import { MATRIX_MAX_FILE_BYTES } from '../../shared/matrix'
import { matrixAttachMedia } from '../../shared/matrix-rich-content'

import {
  MATRIX_MEDIA_IMAGE_MAX_EDGE,
  MATRIX_MEDIA_JPEG_QUALITY,
  MATRIX_MEDIA_THUMBNAIL_MAX_EDGE,
  parseImageHeaderDimensions,
  prepareImageAttachment,
  prepareVideoAttachment
} from './media-prepare'

const JPEG_BYTES = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10])
const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00])
const GIF_BYTES = new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0x01, 0x00, 0x01, 0x00])
const MP4_BYTES = new Uint8Array([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x6d, 0x70, 0x34, 0x32])

function pngHeader(width: number, height: number): Uint8Array {
  const bytes = new Uint8Array(24)
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0)
  bytes.set([0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52], 8)
  const view = new DataView(bytes.buffer)
  view.setUint32(16, width, false)
  view.setUint32(20, height, false)

  return bytes
}

function jpegHeader(width: number, height: number): Uint8Array {
  // SOI (2) + APP1 (2 + 6) + SOF0 (2 + 11) = 23 bytes
  const bytes = new Uint8Array(23)
  bytes.set([0xff, 0xd8, 0xff, 0xe1, 0x00, 0x06, 0x45, 0x78, 0x69, 0x66], 0)
  bytes.set([0xff, 0xc0, 0x00, 0x0b, 0x08], 10)
  const view = new DataView(bytes.buffer)
  view.setUint16(15, height, false)
  view.setUint16(17, width, false)

  return bytes
}

function webpVp8xHeader(width: number, height: number): Uint8Array {
  const bytes = new Uint8Array(30)
  bytes.set([0x52, 0x49, 0x46, 0x46], 0)
  bytes.set([0x57, 0x45, 0x42, 0x50], 8)
  bytes.set([0x56, 0x50, 0x38, 0x58], 12)
  const w = width - 1
  const h = height - 1
  bytes[24] = w & 0xff
  bytes[25] = (w >> 8) & 0xff
  bytes[26] = (w >> 16) & 0xff
  bytes[27] = h & 0xff
  bytes[28] = (h >> 8) & 0xff
  bytes[29] = (h >> 16) & 0xff

  return bytes
}

function bmpHeader(width: number, height: number): Uint8Array {
  const bytes = new Uint8Array(26)
  bytes[0] = 0x42
  bytes[1] = 0x4d
  const view = new DataView(bytes.buffer)
  view.setUint32(14, 40, true)
  view.setInt32(18, width, true)
  view.setInt32(22, height, true)

  return bytes
}

function gifHeader(width: number, height: number): Uint8Array {
  const bytes = new Uint8Array(10)
  bytes.set([0x47, 0x49, 0x46, 0x38, 0x39, 0x61], 0)
  const view = new DataView(bytes.buffer)
  view.setUint16(6, width, true)
  view.setUint16(8, height, true)

  return bytes
}

function avifHeader(width: number, height: number): Uint8Array {
  const box = (type: string, payload: Uint8Array) => {
    const out = new Uint8Array(8 + payload.length)
    new DataView(out.buffer).setUint32(0, out.length, false)

    for (let i = 0; i < 4; i++) {
      out[4 + i] = type.charCodeAt(i)
    }

    out.set(payload, 8)

    return out
  }

  const ftypPayload = new Uint8Array(12)

  for (let i = 0; i < 4; i++) {
    ftypPayload[i] = 'avif'.charCodeAt(i)
    ftypPayload[8 + i] = 'mif1'.charCodeAt(i)
  }

  const ispePayload = new Uint8Array(12)
  const ispeView = new DataView(ispePayload.buffer)
  ispeView.setUint32(4, width, false)
  ispeView.setUint32(8, height, false)

  const ipco = box('ipco', box('ispe', ispePayload))
  const iprp = box('iprp', ipco)
  const metaPayload = new Uint8Array(4 + iprp.length)
  metaPayload.set(iprp, 4)
  const meta = box('meta', metaPayload)
  const ftyp = box('ftyp', ftypPayload)

  const out = new Uint8Array(ftyp.length + meta.length)
  out.set(ftyp, 0)
  out.set(meta, ftyp.length)

  return out
}

function fileWithBytes(bytes: Uint8Array, name: string, type: string, sizeOverride?: number): File {
  const file = new File([new Uint8Array(bytes)], name, { type })
  Object.defineProperty(file, 'arrayBuffer', { value: async () => bytes.slice().buffer })

  if (sizeOverride !== undefined) {
    Object.defineProperty(file, 'size', { value: sizeOverride })
  }

  return file
}

function mockCanvasEncoding(options: {
  jpeg?: Uint8Array | null
  png?: Uint8Array | null
  alpha?: boolean
  contextAvailable?: boolean
} = {}) {
  const drawImage = vi.fn()
  const canvasSizes: Array<{ width: number; height: number }> = []
  const toBlobCalls: Array<{ type?: string; quality?: number }> = []

  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
    if (options.contextAvailable === false) {
      return null
    }

    canvasSizes.push({ width: this.width, height: this.height })

    return {
      drawImage,
      getImageData: () => ({
        data: new Uint8ClampedArray(options.alpha ? [255, 0, 0, 128] : [255, 0, 0, 255])
      })
    } as unknown as CanvasRenderingContext2D
  })

  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((done, type, quality) => {
    toBlobCalls.push({ type, quality })
    const bytes = type === 'image/png' ? (options.png ?? PNG_BYTES) : (options.jpeg === undefined ? JPEG_BYTES : options.jpeg)

    if (!bytes) {
      done(null)

      return
    }

    const blob = new Blob([new Uint8Array(bytes)], { type })
    Object.defineProperty(blob, 'arrayBuffer', { value: async () => bytes.slice().buffer })
    done(blob)
  })

  return { drawImage, canvasSizes, toBlobCalls }
}

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('parseImageHeaderDimensions', () => {
  it('reads dimensions directly from PNG, JPEG, WebP, GIF, BMP, and AVIF headers', () => {
    expect(parseImageHeaderDimensions(pngHeader(3840, 2160))).toEqual({ width: 3840, height: 2160 })
    expect(parseImageHeaderDimensions(jpegHeader(4032, 3024))).toEqual({ width: 4032, height: 3024 })
    expect(parseImageHeaderDimensions(webpVp8xHeader(1600, 900))).toEqual({ width: 1600, height: 900 })
    expect(parseImageHeaderDimensions(gifHeader(640, 480))).toEqual({ width: 640, height: 480 })
    expect(parseImageHeaderDimensions(bmpHeader(1024, -768))).toEqual({ width: 1024, height: 768 })
    expect(parseImageHeaderDimensions(avifHeader(2048, 1536))).toEqual({ width: 2048, height: 1536 })
  })
})

describe('prepareImageAttachment', () => {
  it('downscales images above 2560 px preserving aspect ratio, re-encodes via canvas, and builds <=800 px thumbnail + data: preview URL', async () => {
    const close = vi.fn()
    vi.stubGlobal('createImageBitmap', vi.fn(async () => ({ width: 4000, height: 2000, close }) as unknown as ImageBitmap))
    const { drawImage, canvasSizes, toBlobCalls } = mockCanvasEncoding()
    const rawWithExif = jpegHeader(4000, 2000)

    const prepared = await prepareImageAttachment(fileWithBytes(rawWithExif, 'camera.jpg', 'image/jpeg'))

    expect(close).toHaveBeenCalledTimes(1)
    expect(canvasSizes).toEqual([
      { width: MATRIX_MEDIA_IMAGE_MAX_EDGE, height: 1280 },
      { width: MATRIX_MEDIA_THUMBNAIL_MAX_EDGE, height: 400 }
    ])
    expect(drawImage).toHaveBeenCalledTimes(2)
    expect(toBlobCalls).toEqual([
      { type: 'image/jpeg', quality: MATRIX_MEDIA_JPEG_QUALITY },
      { type: 'image/jpeg', quality: MATRIX_MEDIA_JPEG_QUALITY }
    ])
    expect(prepared.name).toBe('camera.jpg')
    expect(prepared.bytes).toEqual(JPEG_BYTES)
    expect(prepared.bytes).not.toEqual(rawWithExif)
    expect(prepared.contentType).toBe('image/jpeg')
    expect(prepared.media).toEqual({
      kind: 'image',
      mimeType: 'image/jpeg',
      width: 2560,
      height: 1280,
      thumbnail: { bytes: JPEG_BYTES, mimeType: 'image/jpeg', width: 800, height: 400 }
    })
    expect(matrixAttachMedia(prepared.media)).toEqual(prepared.media)
    expect(prepared.previewUrl?.startsWith('data:image/jpeg;base64,')).toBe(true)
    expect(prepared.previewUrl?.startsWith('blob:')).toBe(false)
  })

  it('derives output filename extension from the final encoding when opaque PNG/WebP/HEIC re-encodes to JPEG', async () => {
    vi.stubGlobal('createImageBitmap', vi.fn(async () => ({ width: 1200, height: 800, close: vi.fn() }) as unknown as ImageBitmap))
    mockCanvasEncoding({ alpha: false })

    const fromPng = await prepareImageAttachment(fileWithBytes(pngHeader(1200, 800), 'camera.png', 'image/png'))
    expect(fromPng.contentType).toBe('image/jpeg')
    expect(fromPng.name).toBe('camera.jpg')

    const fromWebp = await prepareImageAttachment(fileWithBytes(webpVp8xHeader(1200, 800), 'photo.webp', 'image/webp'))
    expect(fromWebp.contentType).toBe('image/jpeg')
    expect(fromWebp.name).toBe('photo.jpg')

    const fromJpeg = await prepareImageAttachment(fileWithBytes(jpegHeader(1200, 800), 'IMG_1.jpeg', 'image/jpeg'))
    expect(fromJpeg.name).toBe('IMG_1.jpeg')
  })

  it('keeps PNG format and .png extension for images with transparency while producing a JPEG thumbnail', async () => {
    const close = vi.fn()
    vi.stubGlobal('createImageBitmap', vi.fn(async () => ({ width: 1200, height: 900, close }) as unknown as ImageBitmap))
    mockCanvasEncoding({ alpha: true })

    const prepared = await prepareImageAttachment(fileWithBytes(webpVp8xHeader(1200, 900), 'sticker.webp', 'image/webp'))

    expect(prepared.name).toBe('sticker.png')
    expect(prepared.contentType).toBe('image/png')
    expect(prepared.bytes).toEqual(PNG_BYTES)
    expect(prepared.media).toMatchObject({
      kind: 'image',
      mimeType: 'image/png',
      width: 1200,
      height: 900,
      thumbnail: { mimeType: 'image/jpeg', width: 800, height: 600 }
    })
    expect(prepared.previewUrl?.startsWith('data:image/jpeg;base64,')).toBe(true)
  })

  it('rejects decompression bombs and oversized panoramas from header bytes before calling createImageBitmap', async () => {
    const decodeSpy = vi.fn()
    vi.stubGlobal('createImageBitmap', decodeSpy)

    const bombCases = [
      fileWithBytes(pngHeader(20_000, 1_000), 'panorama.png', 'image/png'),
      fileWithBytes(jpegHeader(10_000, 10_000), 'bomb.jpg', 'image/jpeg'),
      fileWithBytes(webpVp8xHeader(16_385, 100), 'wide.webp', 'image/webp'),
      fileWithBytes(avifHeader(9_000, 9_000), 'bomb.avif', 'image/avif'),
      fileWithBytes(gifHeader(16_385, 64), 'wide.gif', 'image/gif')
    ]

    for (const file of bombCases) {
      await expect(prepareImageAttachment(file)).rejects.toThrow('matrix_file_invalid')
    }

    expect(decodeSpy).not.toHaveBeenCalled()
  })

  it('aborts cleanly on AbortSignal before decode and closes bitmap when aborted mid-decode', async () => {
    const preAborted = new AbortController()
    preAborted.abort()
    const decodeSpy = vi.fn()
    vi.stubGlobal('createImageBitmap', decodeSpy)

    await expect(
      prepareImageAttachment(fileWithBytes(jpegHeader(800, 600), 'photo.jpg', 'image/jpeg'), { signal: preAborted.signal })
    ).rejects.toMatchObject({ name: 'AbortError' })
    expect(decodeSpy).not.toHaveBeenCalled()

    const midController = new AbortController()
    const close = vi.fn()
    vi.stubGlobal(
      'createImageBitmap',
      vi.fn(async () => {
        midController.abort()

        return { width: 800, height: 600, close } as unknown as ImageBitmap
      })
    )

    await expect(
      prepareImageAttachment(fileWithBytes(jpegHeader(800, 600), 'photo.jpg', 'image/jpeg'), { signal: midController.signal })
    ).rejects.toMatchObject({ name: 'AbortError' })
    expect(close).toHaveBeenCalledTimes(1)
  })

  it('serializes createImageBitmap across concurrent photo replacements so two large decodes never overlap', async () => {
    mockCanvasEncoding()
    const events: string[] = []
    let activeBitmaps = 0
    let maxActiveBitmaps = 0
    let resolveFirst!: (bitmap: ImageBitmap) => void

    const closeFirst = vi.fn(() => {
      activeBitmaps--
      events.push('close:1')
    })

    const closeSecond = vi.fn(() => {
      activeBitmaps--
      events.push('close:2')
    })

    const decodeSpy = vi.fn((file: File) => {
      events.push(`decode:${file.name}`)
      activeBitmaps++
      maxActiveBitmaps = Math.max(maxActiveBitmaps, activeBitmaps)

      if (file.name === 'photo-1.jpg') {
        return new Promise<ImageBitmap>(resolve => {
          resolveFirst = resolve
        })
      }

      return Promise.resolve({ width: 6000, height: 6000, close: closeSecond } as unknown as ImageBitmap)
    })

    vi.stubGlobal('createImageBitmap', decodeSpy)

    const firstController = new AbortController()
    const secondController = new AbortController()

    const first = prepareImageAttachment(fileWithBytes(jpegHeader(6000, 6000), 'photo-1.jpg', 'image/jpeg'), {
      signal: firstController.signal
    })

    first.catch(() => {})

    await vi.waitFor(() => expect(decodeSpy).toHaveBeenCalledTimes(1))

    // User replaces the staged 36 MP photo: abort first, immediately start second.
    firstController.abort()

    const second = prepareImageAttachment(fileWithBytes(jpegHeader(6000, 6000), 'photo-2.jpg', 'image/jpeg'), {
      signal: secondController.signal
    })

    // Give microtasks a turn: second decode must NOT start until first settles and closes.
    await Promise.resolve()
    await Promise.resolve()
    expect(decodeSpy).toHaveBeenCalledTimes(1)

    resolveFirst({ width: 6000, height: 6000, close: closeFirst } as unknown as ImageBitmap)

    await expect(first).rejects.toMatchObject({ name: 'AbortError' })
    const prepared = await second

    expect(prepared.name).toBe('photo-2.jpg')
    expect(maxActiveBitmaps).toBe(1)
    expect(events).toEqual(['decode:photo-1.jpg', 'close:1', 'decode:photo-2.jpg', 'close:2'])
  })

  it('preserves animated GIF bytes <= 20 MiB without canvas flattening and rejects GIF > 20 MiB', async () => {
    const close = vi.fn()
    vi.stubGlobal('createImageBitmap', vi.fn(async () => ({ width: 640, height: 480, close }) as unknown as ImageBitmap))
    const { canvasSizes } = mockCanvasEncoding()

    const prepared = await prepareImageAttachment(fileWithBytes(GIF_BYTES, 'party.gif', 'image/gif'))

    expect(prepared.bytes).toEqual(GIF_BYTES)
    expect(prepared.contentType).toBe('image/gif')
    // Canvas is used only for the JPEG thumbnail, never to re-encode the GIF payload.
    expect(canvasSizes).toEqual([{ width: 640, height: 480 }])
    expect(prepared.media).toEqual({
      kind: 'image',
      mimeType: 'image/gif',
      width: 640,
      height: 480,
      thumbnail: { bytes: JPEG_BYTES, mimeType: 'image/jpeg', width: 640, height: 480 }
    })
    expect(prepared.previewUrl?.startsWith('data:image/jpeg;base64,')).toBe(true)

    await expect(
      prepareImageAttachment(fileWithBytes(GIF_BYTES, 'huge.gif', 'image/gif', MATRIX_MAX_FILE_BYTES + 1))
    ).rejects.toThrow('matrix_file_invalid')
  })

  it('rejects corrupt, scriptable SVG, or unencodable images cleanly without falling back to raw bytes', async () => {
    vi.stubGlobal('createImageBitmap', vi.fn(async () => {
      throw new Error('decode failed')
    }))

    await expect(
      prepareImageAttachment(fileWithBytes(new Uint8Array([1, 2, 3]), 'corrupt.jpg', 'image/jpeg'))
    ).rejects.toThrow('media_unreadable')

    await expect(
      prepareImageAttachment(fileWithBytes(new TextEncoder().encode('<svg/>'), 'xss.svg', 'image/svg+xml'))
    ).rejects.toThrow('media_unreadable')

    vi.stubGlobal('createImageBitmap', vi.fn(async () => ({ width: 100, height: 100, close: vi.fn() }) as unknown as ImageBitmap))
    mockCanvasEncoding({ jpeg: null })

    await expect(
      prepareImageAttachment(fileWithBytes(JPEG_BYTES, 'broken-encode.jpg', 'image/jpeg'))
    ).rejects.toThrow('media_unreadable')
  })
})

describe('prepareVideoAttachment', () => {
  function mockVideoElement(behavior: (video: HTMLVideoElement) => void) {
    const createElement = document.createElement.bind(document)

    return vi.spyOn(document, 'createElement').mockImplementation(((tagName: string) => {
      const element = createElement(tagName)

      if (tagName.toLowerCase() === 'video') {
        const video = element as HTMLVideoElement
        video.load = vi.fn()
        let currentSrc = ''
        Object.defineProperty(video, 'src', {
          configurable: true,
          get: () => currentSrc,
          set: (value: string) => {
            currentSrc = value

            if (value) {
              queueMicrotask(() => behavior(video))
            }
          }
        })
      }

      return element
    }) as typeof document.createElement)
  }

  it('extracts video dimensions, duration, and <=800 px JPEG poster frame and revokes object URLs in finally', async () => {
    const createObjectURL = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:video-fixture-1')
    const revokeObjectURL = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
    const { canvasSizes } = mockCanvasEncoding()

    mockVideoElement(video => {
      Object.defineProperty(video, 'videoWidth', { value: 1920, configurable: true })
      Object.defineProperty(video, 'videoHeight', { value: 1080, configurable: true })
      Object.defineProperty(video, 'duration', { value: 12.345, configurable: true })
      Object.defineProperty(video, 'readyState', { value: 2, configurable: true })
      video.dispatchEvent(new Event('loadedmetadata'))
    })

    const prepared = await prepareVideoAttachment(fileWithBytes(MP4_BYTES, 'clip.mp4', 'video/mp4'))

    expect(createObjectURL).toHaveBeenCalledTimes(1)
    expect(revokeObjectURL).toHaveBeenCalledExactlyOnceWith('blob:video-fixture-1')
    expect(canvasSizes).toEqual([{ width: 800, height: 450 }])
    expect(prepared.bytes).toEqual(MP4_BYTES)
    expect(prepared.contentType).toBe('video/mp4')
    expect(prepared.fallbackFile).toBeUndefined()
    expect(prepared.media).toEqual({
      kind: 'video',
      mimeType: 'video/mp4',
      width: 1920,
      height: 1080,
      duration: 12_345,
      thumbnail: { bytes: JPEG_BYTES, mimeType: 'image/jpeg', width: 800, height: 450 }
    })
    expect(matrixAttachMedia(prepared.media)).toEqual(prepared.media)
    expect(prepared.previewUrl?.startsWith('data:image/jpeg;base64,')).toBe(true)
  })

  it('returns fallbackFile: true with no inline m.video media when container codec is unsupported (hevc.mov) and revokes object URL', async () => {
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:video-fixture-err')
    const revokeObjectURL = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})

    mockVideoElement(video => {
      video.dispatchEvent(new Event('error'))
    })

    const prepared = await prepareVideoAttachment(fileWithBytes(MP4_BYTES, 'hevc.mov', 'video/quicktime'))

    expect(revokeObjectURL).toHaveBeenCalledExactlyOnceWith('blob:video-fixture-err')
    expect(prepared).toEqual({
      name: 'hevc.mov',
      bytes: MP4_BYTES,
      contentType: 'video/quicktime',
      fallbackFile: true
    })
    expect(prepared.media).toBeUndefined()
    expect(prepared.previewUrl).toBeUndefined()
  })

  it('keeps throwing on unreadable file I/O errors instead of falling back to plain file', async () => {
    const file = new File([new Uint8Array(MP4_BYTES)], 'broken.mp4', { type: 'video/mp4' })
    Object.defineProperty(file, 'arrayBuffer', {
      value: async () => {
        throw new Error('disk_read_failed')
      }
    })

    await expect(prepareVideoAttachment(file)).rejects.toThrow('disk_read_failed')
  })

  it('falls back to ordinary file when loadedmetadata succeeds but first-frame decode errors', async () => {
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:video-fixture-frame-err')
    const revokeObjectURL = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})

    mockVideoElement(video => {
      Object.defineProperty(video, 'videoWidth', { value: 1920, configurable: true })
      Object.defineProperty(video, 'videoHeight', { value: 1080, configurable: true })
      Object.defineProperty(video, 'duration', { value: 5.0, configurable: true })
      Object.defineProperty(video, 'readyState', { value: 1, configurable: true })
      video.dispatchEvent(new Event('loadedmetadata'))
      queueMicrotask(() => video.dispatchEvent(new Event('error')))
    })

    const prepared = await prepareVideoAttachment(fileWithBytes(MP4_BYTES, 'hevc-track.mp4', 'video/mp4'))

    expect(revokeObjectURL).toHaveBeenCalledExactlyOnceWith('blob:video-fixture-frame-err')
    expect(prepared).toEqual({
      name: 'hevc-track.mp4',
      bytes: MP4_BYTES,
      contentType: 'video/mp4',
      fallbackFile: true
    })
    expect(prepared.media).toBeUndefined()
    expect(prepared.previewUrl).toBeUndefined()
  })

  it('keeps inline m.video metadata and omits only thumbnail when poster canvas encoding fails after a frame decoded cleanly', async () => {
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:video-fixture-canvas-fail')
    const revokeObjectURL = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
    mockCanvasEncoding({ contextAvailable: false })

    mockVideoElement(video => {
      Object.defineProperty(video, 'videoWidth', { value: 1280, configurable: true })
      Object.defineProperty(video, 'videoHeight', { value: 720, configurable: true })
      Object.defineProperty(video, 'duration', { value: 4.5, configurable: true })
      Object.defineProperty(video, 'readyState', { value: 1, configurable: true })
      video.dispatchEvent(new Event('loadedmetadata'))
      queueMicrotask(() => {
        Object.defineProperty(video, 'readyState', { value: 2, configurable: true })
        video.dispatchEvent(new Event('loadeddata'))
      })
    })

    const prepared = await prepareVideoAttachment(fileWithBytes(MP4_BYTES, 'clip.webm', 'video/webm'))

    expect(revokeObjectURL).toHaveBeenCalledExactlyOnceWith('blob:video-fixture-canvas-fail')
    expect(prepared.fallbackFile).toBeUndefined()
    expect(prepared.media).toEqual({
      kind: 'video',
      mimeType: 'video/webm',
      width: 1280,
      height: 720,
      duration: 4500
    })
    expect(prepared.previewUrl).toBeUndefined()
  })

  it('aborts video probing immediately on AbortSignal and revokes object URL in finally', async () => {
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:video-fixture-abort')
    const revokeObjectURL = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
    const controller = new AbortController()

    mockVideoElement(() => {
      // Never emits metadata; aborted by caller.
      controller.abort()
    })

    await expect(
      prepareVideoAttachment(fileWithBytes(MP4_BYTES, 'clip.mp4', 'video/mp4'), { signal: controller.signal })
    ).rejects.toMatchObject({ name: 'AbortError' })
    expect(revokeObjectURL).toHaveBeenCalledExactlyOnceWith('blob:video-fixture-abort')
  })

  it('rejects oversized or disallowed video types before probing', async () => {
    const createObjectURL = vi.spyOn(URL, 'createObjectURL')

    await expect(
      prepareVideoAttachment(fileWithBytes(MP4_BYTES, 'huge.mp4', 'video/mp4', MATRIX_MAX_FILE_BYTES + 1))
    ).rejects.toThrow('matrix_file_invalid')

    await expect(
      prepareVideoAttachment(fileWithBytes(MP4_BYTES, 'clip.mkv', 'video/x-matroska'))
    ).rejects.toThrow('matrix_file_invalid')

    expect(createObjectURL).not.toHaveBeenCalled()
  })
})
