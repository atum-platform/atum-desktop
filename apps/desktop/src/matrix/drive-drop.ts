import {
  MATRIX_DRIVE_UPLOAD_LIMITS,
  type MatrixDriveUploadItem,
  validDriveUploadSegment
} from '../../shared/matrix-drive'

/**
 * What a drop or paste into Drive becomes before it crosses to main: plain name segments and bytes,
 * never a native path. The same limits as main's check, so the window says "too much" before it reads
 * any bytes; main checks again anyway.
 */
export type DriveDropProblem = 'too_large' | 'too_many'

export class DriveDropError extends Error {
  constructor(readonly problem: DriveDropProblem) {
    super(`matrix_drive_drop_${problem}`)
  }
}

export interface DriveDropRead {
  items: MatrixDriveUploadItem[]
  /** Hidden files (`.DS_Store`), names Drive can't hold, and folders deeper than the limit. */
  skipped: number
}

interface Candidate {
  segments: string[]
  file: File
}

/** Only a drag of files from outside (Finder, the desktop): never text or an item dragged within the page. */
export function hasDraggedFiles(dataTransfer: Pick<DataTransfer, 'types'> | null | undefined): boolean {
  return Boolean(dataTransfer && Array.from(dataTransfer.types ?? []).includes('Files'))
}

/** Focus in a field (search, a name being typed): the paste is its text, not a file for Drive. */
export function isEditableTarget(target: EventTarget | null): boolean {
  if (!target || typeof (target as Element).closest !== 'function') {
    return false
  }

  const element = target as HTMLElement

  return Boolean(
    element.isContentEditable ||
    element.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])')
  )
}

function segmentOf(name: string): string | null {
  const segment = name.normalize('NFC')

  return validDriveUploadSegment(segment) ? segment : null
}

function admit(candidates: Candidate[], candidate: Candidate): void {
  if (candidates.length >= MATRIX_DRIVE_UPLOAD_LIMITS.items) {
    throw new DriveDropError('too_many')
  }

  candidates.push(candidate)
}

function entryFile(entry: FileSystemFileEntry): Promise<File> {
  return new Promise((resolve, reject) => entry.file(resolve, reject))
}

/** A folder's children: `readEntries` answers in batches until an empty one. */
async function entryChildren(entry: FileSystemDirectoryEntry): Promise<FileSystemEntry[]> {
  const reader = entry.createReader()
  const children: FileSystemEntry[] = []

  for (;;) {
    const batch = await new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject))

    if (!batch.length) {
      return children
    }

    children.push(...batch)

    if (children.length > MATRIX_DRIVE_UPLOAD_LIMITS.items * 4) {
      throw new DriveDropError('too_many')
    }
  }
}

async function walk(
  entry: FileSystemEntry,
  parents: string[],
  candidates: Candidate[],
  skip: () => void
): Promise<void> {
  const segment = segmentOf(entry.name)

  if (!segment) {
    skip()

    return
  }

  const segments = [...parents, segment]

  if (entry.isFile) {
    if (segments.length > MATRIX_DRIVE_UPLOAD_LIMITS.depth) {
      skip()

      return
    }

    admit(candidates, { segments, file: await entryFile(entry as FileSystemFileEntry) })

    return
  }

  if (!entry.isDirectory || segments.length >= MATRIX_DRIVE_UPLOAD_LIMITS.depth) {
    skip()

    return
  }

  for (const child of await entryChildren(entry as FileSystemDirectoryEntry)) {
    await walk(child, segments, candidates, skip)
  }
}

function readBytes(file: File): Promise<Uint8Array> {
  if (typeof file.arrayBuffer === 'function') {
    return file.arrayBuffer().then(buffer => new Uint8Array(buffer))
  }

  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer))
    reader.onerror = () => reject(reader.error)
    reader.readAsArrayBuffer(file)
  })
}

/** Sizes are known before reading: too much is refused without reading a byte. */
async function materialize(candidates: Candidate[], skipped: number): Promise<DriveDropRead> {
  let total = 0

  for (const { file } of candidates) {
    total += file.size

    if (file.size > MATRIX_DRIVE_UPLOAD_LIMITS.fileBytes || total > MATRIX_DRIVE_UPLOAD_LIMITS.totalBytes) {
      throw new DriveDropError('too_large')
    }
  }

  const items = await Promise.all(
    candidates.map(async ({ segments, file }) => ({ pathSegments: segments, bytes: await readBytes(file) }))
  )

  return { items, skipped }
}

/**
 * The files and folders of an outside drop. Folders are read through `webkitGetAsEntry` (their hidden
 * files skipped); without it, the plain files. The entries are taken before the first `await`, while
 * the drop's `DataTransfer` is still readable.
 */
export async function readDroppedDriveItems(dataTransfer: DataTransfer): Promise<DriveDropRead> {
  const items = Array.from(dataTransfer.items ?? []).filter(item => item.kind === 'file')

  const entries =
    items.length > 0 && items.every(item => typeof item.webkitGetAsEntry === 'function')
      ? items.map(item => item.webkitGetAsEntry())
      : null

  const files = Array.from(dataTransfer.files ?? [])
  const candidates: Candidate[] = []
  let skipped = 0

  const skip = () => {
    skipped += 1
  }

  if (entries && entries.every(Boolean)) {
    for (const entry of entries as FileSystemEntry[]) {
      await walk(entry, [], candidates, skip)
    }
  } else {
    for (const file of files) {
      const segment = segmentOf(file.name)

      if (segment) {
        admit(candidates, { segments: [segment], file })
      } else {
        skip()
      }
    }
  }

  return materialize(candidates, skipped)
}

const IMAGE_EXTENSIONS: Record<string, string> = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/gif': '.gif',
  'image/webp': '.webp',
  'image/heic': '.heic',
  'image/tiff': '.tiff',
  'image/bmp': '.bmp',
  'image/svg+xml': '.svg'
}

/**
 * Files on the clipboard: a screenshot or copied image (named `pastedImageName` with its type's
 * extension, as the clipboard gives it only a stand-in name) or files copied in Finder. Null when the
 * clipboard holds no file, so a text paste is left alone.
 */
export async function readPastedDriveItems(
  clipboardData: Pick<DataTransfer, 'files' | 'items'> | null | undefined,
  pastedImageName: string
): Promise<DriveDropRead | null> {
  if (!clipboardData) {
    return null
  }

  let files = Array.from(clipboardData.files ?? [])

  if (!files.length) {
    files = Array.from(clipboardData.items ?? [])
      .filter(item => item.kind === 'file')
      .map(item => item.getAsFile())
      .filter((file): file is File => Boolean(file))
  }

  if (!files.length) {
    return null
  }

  const candidates: Candidate[] = []
  let skipped = 0

  for (const file of files) {
    const extension = IMAGE_EXTENSIONS[file.type]
    // Chromium names every clipboard image `image.png`: that is not the person's name for it.
    const anonymous = !file.name || (extension !== undefined && /^image\.[a-z]+$/u.test(file.name))
    const segment = segmentOf(anonymous ? `${pastedImageName}${extension ?? ''}` : file.name)

    if (segment) {
      admit(candidates, { segments: [segment], file })
    } else {
      skipped += 1
    }
  }

  return materialize(candidates, skipped)
}
