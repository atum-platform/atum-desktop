import { describe, expect, it } from 'vitest'

import { BOT_API_MAX_PHOTOS } from '../../shared/bot-api-protocol'
import { MATRIX_MAX_FILE_BYTES } from '../../shared/matrix'

import {
  botApiSendablePhotos,
  clipboardFiles,
  droppedFiles,
  isBotApiPhotoFile,
  isExternalFileDrag,
  MAX_STAGED_FILES,
  namePastedFile,
  pastedAttachments,
  planStagedFiles,
  stagedMediaKind
} from './composer-attachments'

type ItemSpec = { kind: 'file' | 'string'; type?: string; file?: File | null; directory?: boolean; noEntry?: boolean }

function items(specs: ItemSpec[]): DataTransferItemList {
  return specs.map(spec => ({
    kind: spec.kind,
    type: spec.type ?? spec.file?.type ?? '',
    getAsFile: () => spec.file ?? null,
    getAsString: () => {},
    ...(spec.noEntry ? {} : { webkitGetAsEntry: () => (spec.kind === 'file' ? { isDirectory: Boolean(spec.directory) } : null) })
  })) as unknown as DataTransferItemList
}

function fileList(files: File[]): FileList {
  return files as unknown as FileList
}

function clipboard({
  files = [],
  itemSpecs = [],
  text
}: {
  files?: File[]
  itemSpecs?: ItemSpec[]
  text?: Record<string, string>
}) {
  const types = [...(files.length || itemSpecs.some(spec => spec.kind === 'file') ? ['Files'] : []), ...Object.keys(text ?? {})]

  return {
    files: fileList(files),
    items: items([...itemSpecs, ...Object.keys(text ?? {}).map(type => ({ kind: 'string' as const, type }))]),
    types,
    getData: (type: string) => text?.[type] ?? ''
  }
}

const NOW = new Date(2026, 11, 6, 14, 3, 9)

function sized(name: string, size: number, type = ''): File {
  const file = new File(['x'], name, { type })
  Object.defineProperty(file, 'size', { value: size })

  return file
}

describe('isExternalFileDrag', () => {
  it('takes an OS file drag and ignores room, text and link drags', () => {
    expect(isExternalFileDrag(['Files'])).toBe(true)
    expect(isExternalFileDrag(['text/uri-list', 'Files'])).toBe(true)
    expect(isExternalFileDrag(['application/x-atum-team-space-room'])).toBe(false)
    expect(isExternalFileDrag(['Files', 'application/x-atum-team-space-room'])).toBe(false)
    expect(isExternalFileDrag(['text/plain'])).toBe(false)
    expect(isExternalFileDrag(['text/html', 'text/plain'])).toBe(false)
    expect(isExternalFileDrag(['text/uri-list'])).toBe(false)
    expect(isExternalFileDrag(undefined)).toBe(false)
  })
})

describe('droppedFiles', () => {
  it('returns the dropped files and counts folders without staging them', () => {
    const report = new File(['pdf'], 'report.pdf', { type: 'application/pdf' })
    const photo = new File(['png'], 'photo.png', { type: 'image/png' })
    const folder = new File([], 'Holiday')

    const result = droppedFiles({
      files: fileList([report, folder, photo]),
      items: items([
        { kind: 'file', file: report },
        { kind: 'file', file: folder, directory: true },
        { kind: 'file', file: photo },
        { kind: 'string', type: 'text/uri-list' }
      ])
    })

    expect(result.files).toEqual([report, photo])
    expect(result.directories).toBe(1)
  })

  it('falls back to an empty, untyped, extensionless File as a folder when entries are unavailable', () => {
    const folder = new File([], 'Projects')
    const empty = new File([], 'empty.txt', { type: 'text/plain' })
    const result = droppedFiles({ files: fileList([folder, empty]), items: items([]) })

    expect(result.files).toEqual([empty])
    expect(result.directories).toBe(1)

    const noEntries = droppedFiles({
      files: fileList([]),
      items: items([{ kind: 'file', file: folder, noEntry: true }, { kind: 'file', file: empty, noEntry: true }])
    })

    expect(noEntries).toEqual({ files: [empty], directories: 1 })
  })

  it('reads nothing from an absent DataTransfer', () => {
    expect(droppedFiles(null)).toEqual({ files: [], directories: 0 })
  })
})

describe('clipboardFiles', () => {
  it('keeps one copy of a file exposed through both files and items', () => {
    const shot = new File(['png'], 'image.png', { type: 'image/png', lastModified: 1 })
    const twin = new File(['png'], 'image.png', { type: 'image/png', lastModified: 1 })

    expect(clipboardFiles({ files: fileList([shot]), items: items([{ kind: 'file', file: twin }]) })).toEqual([shot])
    expect(clipboardFiles({ files: fileList([]), items: items([{ kind: 'file', file: twin }]) })).toEqual([twin])
  })

  it('stages one pasted screenshot when Chromium gives its files and items copies different lastModified times', () => {
    // Chromium 152 builds a new PNG File per read: same bytes, `lastModified` 5 ms apart.
    const shot = new File(['png-bytes'], 'image.png', { type: 'image/png', lastModified: 1_765_000_000_000 })
    const twin = new File(['png-bytes'], 'image.png', { type: 'image/png', lastModified: 1_765_000_000_005 })

    expect(clipboardFiles({ files: fileList([shot]), items: items([{ kind: 'file', file: twin }]) })).toEqual([shot])
    expect(pastedAttachments(clipboard({ files: [shot], itemSpecs: [{ kind: 'file', file: twin }] }), true, NOW)).toHaveLength(1)
  })

  it('reads every file item when files is empty, skipping items with no file', () => {
    const one = new File(['1'], 'one.txt')
    const two = new File(['2'], 'two.txt')

    expect(clipboardFiles({
      files: fileList([]),
      items: items([{ kind: 'file', file: one }, { kind: 'string', type: 'text/plain' }, { kind: 'file', file: null }, { kind: 'file', file: two }])
    })).toEqual([one, two])
  })
})

describe('namePastedFile', () => {
  it('names a nameless or generic pasted image by date, with its type’s extension', () => {
    const generic = namePastedFile(new File(['png'], 'image.png', { type: 'image/png' }), NOW)
    expect(generic.name).toBe('Pasted image 2026-12-06 at 14.03.09.png')
    expect(generic.type).toBe('image/png')

    expect(namePastedFile(new File(['jpg'], '', { type: 'image/jpeg' }), NOW).name).toBe('Pasted image 2026-12-06 at 14.03.09.jpg')
    expect(namePastedFile(new File(['x'], '', { type: 'image/x-icon' }), NOW).name).toBe('Pasted image 2026-12-06 at 14.03.09.xicon')
    expect(namePastedFile(new File(['x'], '', { type: '' }), NOW).name).toBe('Pasted file 2026-12-06 at 14.03.09')
  })

  it('keeps a real file name', () => {
    const file = new File(['png'], 'Screenshot 2026-12-06.png', { type: 'image/png' })
    expect(namePastedFile(file, NOW)).toBe(file)

    const pdf = new File(['pdf'], 'contract.pdf', { type: 'application/pdf' })
    expect(namePastedFile(pdf, NOW)).toBe(pdf)
  })
})

describe('pastedAttachments', () => {
  it('attaches a pasted screenshot under a clean name', () => {
    const shot = new File(['png'], 'image.png', { type: 'image/png' })
    const [file] = pastedAttachments(clipboard({ files: [shot], itemSpecs: [{ kind: 'file', file: shot }] }), true, NOW)

    expect(file!.name).toBe('Pasted image 2026-12-06 at 14.03.09.png')
    expect(file!.type).toBe('image/png')
  })

  it('attaches a browser “Copy Image” (an image with its <img> markup and no words)', () => {
    const shot = new File(['png'], 'image.png', { type: 'image/png' })

    expect(
      pastedAttachments(clipboard({ files: [shot], text: { 'text/html': '<img src="https://example.test/a.png">' } }), true, NOW)
    ).toHaveLength(1)
  })

  it('attaches a Finder file whose name the clipboard also holds as plain text', () => {
    const pdf = new File(['pdf'], 'contract.pdf', { type: 'application/pdf' })
    const files = pastedAttachments(clipboard({ files: [pdf], text: { 'text/plain': 'contract.pdf' } }), true, NOW)

    expect(files).toEqual([pdf])
  })

  it('leaves words alone: plain text, rich text, and rich text with an invented picture of itself', () => {
    expect(pastedAttachments(clipboard({ text: { 'text/plain': 'hello' } }), true, NOW)).toEqual([])
    expect(pastedAttachments(clipboard({ text: { 'text/html': '<b>hello</b>', 'text/plain': 'hello' } }), true, NOW)).toEqual([])

    const picture = new File(['png'], 'image.png', { type: 'image/png' })

    expect(
      pastedAttachments(clipboard({ files: [picture], text: { 'text/html': '<p>Quarterly</p>', 'text/plain': 'Quarterly' } }), true, NOW)
    ).toEqual([])
  })

  it('attaches nothing where the box takes no files', () => {
    const shot = new File(['png'], 'image.png', { type: 'image/png' })
    expect(pastedAttachments(clipboard({ files: [shot] }), false, NOW)).toEqual([])
    expect(pastedAttachments(null, true, NOW)).toEqual([])
  })
})

describe('stagedMediaKind', () => {
  it('prepares decodable pictures and playable videos, never SVG', () => {
    expect(stagedMediaKind(new File([''], 'a.png', { type: 'image/png' }))).toBe('image')
    expect(stagedMediaKind(new File([''], 'a.svg', { type: 'image/svg+xml' }))).toBeUndefined()
    expect(stagedMediaKind(new File([''], 'a.mp4', { type: 'video/mp4' }))).toBe('video')
    expect(stagedMediaKind(new File([''], 'clip.mov'))).toBe('video')
    expect(stagedMediaKind(new File([''], 'a.pdf', { type: 'application/pdf' }))).toBeUndefined()
  })
})

describe('planStagedFiles', () => {
  it('keeps files over 20 MB out and stages the rest', () => {
    const big = sized('huge.mov', MATRIX_MAX_FILE_BYTES + 1)
    const small = sized('notes.txt', 5)
    const plan = planStagedFiles([big, small], { staged: 0 })

    expect(plan).toEqual({ accepted: [small], tooLarge: [big], overflow: [] })
  })

  it('caps the box at ten inputs, counting staged files and Drive files the turn reads', () => {
    const files = Array.from({ length: 12 }, (_, index) => sized(`f${index}.txt`, 1))

    const fresh = planStagedFiles(files, { staged: 0 })
    expect(fresh.accepted).toHaveLength(MAX_STAGED_FILES)
    expect(fresh.overflow).toEqual(files.slice(MAX_STAGED_FILES))

    const withStaged = planStagedFiles(files.slice(0, 3), { staged: 8 })
    expect(withStaged.accepted).toEqual(files.slice(0, 2))
    expect(withStaged.overflow).toEqual([files[2]])

    const withDrive = planStagedFiles(files.slice(0, 3), { staged: 0, driveInputs: 9 })
    expect(withDrive.accepted).toEqual([files[0]])

    expect(planStagedFiles(files.slice(0, 1), { staged: 0, driveInputs: 12 }).accepted).toEqual([])
  })
})

describe('Bot API photos', () => {
  it('reads JPEG, PNG and WebP as photos, nothing else', () => {
    expect(isBotApiPhotoFile(new File([''], 'a.jpg', { type: 'image/jpeg' }))).toBe(true)
    expect(isBotApiPhotoFile(new File([''], 'a.png', { type: 'image/png' }))).toBe(true)
    expect(isBotApiPhotoFile(new File([''], 'a.webp', { type: 'image/webp' }))).toBe(true)
    expect(isBotApiPhotoFile(new File([''], 'a.gif', { type: 'image/gif' }))).toBe(false)
    expect(isBotApiPhotoFile(new File([''], 'a.heic', { type: 'image/heic' }))).toBe(false)
    expect(isBotApiPhotoFile(new File([''], 'a.mp4', { type: 'video/mp4' }))).toBe(false)
    expect(isBotApiPhotoFile(new File([''], 'a.pdf', { type: 'application/pdf' }))).toBe(false)
    expect(isBotApiPhotoFile(new File([''], 'a.jpg'))).toBe(false)
  })

  it('caps the box at four photos with `max`, still keeping files over 20 MB out', () => {
    const photos = Array.from({ length: 6 }, (_, index) => new File(['x'], `p${index}.jpg`, { type: 'image/jpeg' }))

    const fresh = planStagedFiles(photos, { staged: 0, max: BOT_API_MAX_PHOTOS })
    expect(fresh.accepted).toEqual(photos.slice(0, 4))
    expect(fresh.overflow).toEqual(photos.slice(4))

    expect(planStagedFiles(photos.slice(0, 2), { staged: 3, max: BOT_API_MAX_PHOTOS })).toEqual({
      accepted: [photos[0]], tooLarge: [], overflow: [photos[1]]
    })

    const big = sized('huge.jpg', MATRIX_MAX_FILE_BYTES + 1)
    expect(planStagedFiles([big], { staged: 0, max: BOT_API_MAX_PHOTOS }).tooLarge).toEqual([big])
  })

  it('sends only readable inline photos, at most four, keeping the list as is when it all fits', () => {
    const photo = (name: string) => ({ file: new File(['x'], name, { type: 'image/png' }), media: 'image' as const })
    const fits = [photo('a.png'), photo('b.png')]
    expect(botApiSendablePhotos(fits)).toBe(fits)

    const mixed = [photo('a.png'), { file: new File(['x'], 'notes.pdf', { type: 'application/pdf' }) }, photo('b.png')]
    expect(botApiSendablePhotos(mixed)).toEqual([mixed[0], mixed[2]])

    const many = Array.from({ length: 5 }, (_, index) => photo(`${index}.png`))
    expect(botApiSendablePhotos(many)).toEqual(many.slice(0, 4))
  })
})
