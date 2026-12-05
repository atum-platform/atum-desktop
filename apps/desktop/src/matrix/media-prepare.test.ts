import { afterEach, describe, expect, it, vi } from 'vitest'

import { MATRIX_MAX_FILE_BYTES } from '../../shared/matrix'
import { matrixAttachMedia } from '../../shared/matrix-rich-content'

import {
  MATRIX_MEDIA_IMAGE_MAX_EDGE,
  MATRIX_MEDIA_JPEG_QUALITY,
  MATRIX_MEDIA_THUMBNAIL_MAX_EDGE,
  prepareImageAttachment,
  prepareVideoAttachment
} from './media-prepare'

const JPEG_BYTES = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10])
const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00])
const GIF_BYTES = new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0x01, 0x00, 0x01, 0x00])
const MP4_BYTES = new Uint8Array([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x6d, 0x70, 0x34, 0x32])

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

describe('prepareImageAttachment', () => {
  it('downscales images above 2560 px preserving aspect ratio, re-encodes via canvas, and builds <=800 px thumbnail + data: preview URL', async () => {
    const close = vi.fn()
    vi.stubGlobal('createImageBitmap', vi.fn(async () => ({ width: 4000, height: 2000, close }) as unknown as ImageBitmap))
    const { drawImage, canvasSizes, toBlobCalls } = mockCanvasEncoding()
    const rawWithExif = new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0xde, 0xad, 0xbe, 0xef])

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

  it('keeps PNG format for images with transparency while producing a JPEG thumbnail', async () => {
    const close = vi.fn()
    vi.stubGlobal('createImageBitmap', vi.fn(async () => ({ width: 1200, height: 900, close }) as unknown as ImageBitmap))
    mockCanvasEncoding({ alpha: true })

    const prepared = await prepareImageAttachment(fileWithBytes(PNG_BYTES, 'sticker.png', 'image/png'))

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

  it('gracefully omits thumbnail when video codec/metadata decode fails and still revokes object URL', async () => {
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:video-fixture-err')
    const revokeObjectURL = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})

    mockVideoElement(video => {
      video.dispatchEvent(new Event('error'))
    })

    const prepared = await prepareVideoAttachment(fileWithBytes(MP4_BYTES, 'hevc.mov', 'video/quicktime'))

    expect(revokeObjectURL).toHaveBeenCalledExactlyOnceWith('blob:video-fixture-err')
    expect(prepared.bytes).toEqual(MP4_BYTES)
    expect(prepared.contentType).toBe('video/quicktime')
    expect(prepared.media).toEqual({ kind: 'video', mimeType: 'video/quicktime' })
    expect(prepared.media.thumbnail).toBeUndefined()
    expect(prepared.previewUrl).toBeUndefined()
    expect(matrixAttachMedia(prepared.media)).toEqual(prepared.media)
  })

  it('keeps metadata and omits thumbnail when poster canvas encoding fails, still revoking object URL', async () => {
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:video-fixture-canvas-fail')
    const revokeObjectURL = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
    mockCanvasEncoding({ contextAvailable: false })

    mockVideoElement(video => {
      Object.defineProperty(video, 'videoWidth', { value: 1280, configurable: true })
      Object.defineProperty(video, 'videoHeight', { value: 720, configurable: true })
      Object.defineProperty(video, 'duration', { value: 4.5, configurable: true })
      Object.defineProperty(video, 'readyState', { value: 2, configurable: true })
      video.dispatchEvent(new Event('loadedmetadata'))
    })

    const prepared = await prepareVideoAttachment(fileWithBytes(MP4_BYTES, 'clip.webm', 'video/webm'))

    expect(revokeObjectURL).toHaveBeenCalledExactlyOnceWith('blob:video-fixture-canvas-fail')
    expect(prepared.media).toEqual({
      kind: 'video',
      mimeType: 'video/webm',
      width: 1280,
      height: 720,
      duration: 4500
    })
    expect(prepared.previewUrl).toBeUndefined()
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
