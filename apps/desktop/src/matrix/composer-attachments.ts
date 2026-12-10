/**
 * The chat composer's attachment intake: which drags are files from the OS, what a drop or a paste
 * carries, how a pasted screenshot is named, and which of several files fit the box.
 *
 * Pure helpers over the browser's own DataTransfer/File types, so `app.tsx` keeps one staging path
 * (the `+` pickers, drag-and-drop and paste all end in the same list) and these rules stay testable.
 */

import { BOT_API_MAX_PHOTOS, BOT_API_PHOTO_MIME_TYPES } from '../../shared/bot-api-protocol'
import { MATRIX_MAX_FILE_BYTES, MATRIX_MAX_TURN_INPUTS } from '../../shared/matrix'
import { MATRIX_MEDIA_VIDEO_MIME_TYPES } from '../../shared/matrix-rich-content'

/** The most files the box holds at once: the controller's ten-input bound for one turn. */
export const MAX_STAGED_FILES = MATRIX_MAX_TURN_INPUTS

/** Atum's own drag payloads (a Team Space room being reordered, for one) all use this prefix. */
const ATUM_DRAG_TYPE_PREFIX = 'application/x-atum-'

/**
 * A drag carrying files from Finder or another app: `Files` is in its types. A room dragged in the
 * sidebar, selected text or a link never is, and an Atum drag payload is never a file drop either.
 */
export function isExternalFileDrag(types: readonly string[] | DOMStringList | null | undefined): boolean {
  if (!types) {
    return false
  }

  const list = Array.from(types as ArrayLike<string>)

  return list.includes('Files') && !list.some(type => type.startsWith(ATUM_DRAG_TYPE_PREFIX))
}

/** What a drop carried: the files it can attach, and how many folders it held (never staged). */
export interface DroppedFiles {
  files: File[]
  directories: number
}

type EntryItem = DataTransferItem & { webkitGetAsEntry?: () => { isDirectory: boolean } | null }

/**
 * A folder dropped where `webkitGetAsEntry` isn't offered still arrives as a File: empty, untyped and
 * named without an extension. Only that fallback treats such a File as a folder.
 */
function looksLikeDirectory(file: File): boolean {
  return file.size === 0 && !file.type && !/\.[^./\\]+$/.test(file.name)
}

/** The files a drop carries, read synchronously (the browser empties the DataTransfer after the event). */
export function droppedFiles(data: Pick<DataTransfer, 'files' | 'items'> | null | undefined): DroppedFiles {
  const files: File[] = []
  let directories = 0

  if (!data) {
    return { files, directories }
  }

  const items = data.items ? Array.from(data.items as ArrayLike<DataTransferItem>) : []
  const fileItems = items.filter(item => item.kind === 'file')

  if (fileItems.length > 0) {
    for (const item of fileItems) {
      const entry = (item as EntryItem).webkitGetAsEntry?.()

      if (entry?.isDirectory) {
        directories += 1

        continue
      }

      const file = item.getAsFile()

      if (!file) {
        continue
      }

      if (!entry && looksLikeDirectory(file)) {
        directories += 1

        continue
      }

      files.push(file)
    }

    return { files, directories }
  }

  for (const file of Array.from((data.files ?? []) as ArrayLike<File>)) {
    if (looksLikeDirectory(file)) {
      directories += 1
    } else {
      files.push(file)
    }
  }

  return { files, directories }
}

/**
 * Every file the clipboard holds. Chromium exposes a pasted file through both `files` and `items`, and
 * builds a separate File for each read: a pasted screenshot's two copies can even differ in
 * `lastModified` by a few milliseconds, so no key can tell them apart. `files` is the list when it holds
 * anything; `items` is read only when `files` is empty.
 */
export function clipboardFiles(data: Pick<DataTransfer, 'files' | 'items'> | null | undefined): File[] {
  if (!data) {
    return []
  }

  const files = Array.from((data.files ?? []) as ArrayLike<File>)

  if (files.length > 0) {
    return files
  }

  const items = data.items ? Array.from(data.items as ArrayLike<DataTransferItem>) : []

  return items.filter(item => item.kind === 'file').map(item => item.getAsFile()).filter((file): file is File => Boolean(file))
}

const IMAGE_EXTENSIONS: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/heic': 'heic',
  'image/heif': 'heif',
  'image/avif': 'avif',
  'image/bmp': 'bmp',
  'image/tiff': 'tiff'
}

/** A name the clipboard invents for an image it holds (Chromium: `image.png`), not the file's own. */
const GENERIC_IMAGE_NAME = /^image\.[a-z0-9]+$/i

const pad = (value: number) => String(value).padStart(2, '0')

function stamp(now: Date): string {
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} at ${pad(now.getHours())}.${pad(now.getMinutes())}.${pad(now.getSeconds())}`
}

/**
 * A pasted screenshot or copied image arrives nameless or as `image.png`: it gets a clean, dated name
 * whose extension follows its type (`Pasted image 2026-12-06 at 14.03.09.png`). A file copied in Finder
 * keeps its own name.
 */
export function namePastedFile(file: File, now: Date = new Date()): File {
  const type = file.type.split(';', 1)[0]!.trim().toLowerCase()
  const image = type.startsWith('image/')

  if (file.name && !(image && GENERIC_IMAGE_NAME.test(file.name))) {
    return file
  }

  const extension = image
    ? (IMAGE_EXTENSIONS[type] ?? (type.slice('image/'.length).replace(/[^a-z0-9]/g, '') || 'png'))
    : ''

  const name = `${image ? 'Pasted image' : 'Pasted file'} ${stamp(now)}${extension ? `.${extension}` : ''}`

  return new File([file], name, { type: file.type, lastModified: file.lastModified || now.getTime() })
}

type ClipboardLike = Pick<DataTransfer, 'files' | 'items' | 'types' | 'getData'>

/**
 * What a paste into the box attaches. Nothing (so the paste goes on as typing) when attachments are
 * closed here, when the clipboard holds no file, or when it is formatted text whose only "files" are
 * images the clipboard invented for it: copying text from Word or Pages also offers a picture of it,
 * and that paste is the words, never a screenshot. A file copied in Finder also carries its name as
 * plain text; attaching it consumes the paste so that name never lands in the box.
 */
export function pastedAttachments(data: ClipboardLike | null | undefined, canAttach: boolean, now: Date = new Date()): File[] {
  if (!canAttach || !data) {
    return []
  }

  const files = clipboardFiles(data)

  if (files.length === 0) {
    return []
  }

  const types = Array.from((data.types ?? []) as ArrayLike<string>)
  const words = types.includes('text/plain') ? data.getData('text/plain').trim() : ''
  const inventedOnly = files.every(file => file.type.startsWith('image/') && (!file.name || GENERIC_IMAGE_NAME.test(file.name)))

  if (types.includes('text/html') && words && inventedOnly) {
    return []
  }

  return files.map(file => namePastedFile(file, now))
}

/**
 * The transaction a staged file keeps until it went (MATRIX_COMPOSER_ATTACH_TXN): Send after a failure
 * retries the same message, so a file is never posted twice.
 */
export function stagedTransactionId(): string {
  return `atum-a-${crypto.randomUUID()}`
}

/** Which inline media a file becomes outside Team Space: a decodable picture, a playable video, or neither (a file). */
export function stagedMediaKind(file: File): 'image' | 'video' | undefined {
  const type = file.type.split(';', 1)[0]!.trim().toLowerCase()

  if (type.startsWith('image/') && type !== 'image/svg+xml') {
    return 'image'
  }

  if ((MATRIX_MEDIA_VIDEO_MIME_TYPES as readonly string[]).includes(type) || (!type && /\.(mp4|m4v|webm|mov)$/i.test(file.name))) {
    return 'video'
  }

  return undefined
}

/** Which of several new files the box takes, and why the rest stay out. */
export interface StagingPlan {
  accepted: File[]
  /** Larger than one Matrix file may be (20 MB). */
  tooLarge: File[]
  /** Past the box's limit: these were not staged. */
  overflow: File[]
}

/**
 * Splits new files against the box's room: each is at most `maxBytes`, and the box holds at most
 * `MAX_STAGED_FILES` inputs counting what it already holds and the Drive files a turn will read
 * (`max` lowers that bound, as a Bot API app's chat does to `BOT_API_MAX_PHOTOS`).
 * Files that fit stage in order; the others are reported, never silently dropped.
 */
export function planStagedFiles(
  files: readonly File[],
  { staged, driveInputs = 0, maxBytes = MATRIX_MAX_FILE_BYTES, max = MAX_STAGED_FILES }:
    { staged: number; driveInputs?: number; maxBytes?: number; max?: number }
): StagingPlan {
  const room = Math.max(0, Math.min(max, MAX_STAGED_FILES - driveInputs) - staged)
  const plan: StagingPlan = { accepted: [], tooLarge: [], overflow: [] }

  for (const file of files) {
    if (file.size > maxBytes) {
      plan.tooLarge.push(file)
    } else if (plan.accepted.length < room) {
      plan.accepted.push(file)
    } else {
      plan.overflow.push(file)
    }
  }

  return plan
}

/**
 * A photo a Bot API app can read: JPEG, PNG or WebP by its declared type (the controller's ingress schema,
 * `BOT_API_PHOTO_MIME_TYPES`). A GIF, HEIC, video or any other file stays out of that app's chat.
 */
export function isBotApiPhotoFile(file: File): boolean {
  const type = file.type.split(';', 1)[0]!.trim().toLowerCase()

  return (BOT_API_PHOTO_MIME_TYPES as readonly string[]).includes(type)
}

/**
 * What a Bot API app's chat sends of the staged list: its readable photos only, prepared as inline images,
 * at most `BOT_API_MAX_PHOTOS`. Anything else staged before (where the chat still took files) waits, unsent.
 */
export function botApiSendablePhotos<T extends { file: File; media?: 'image' | 'video' }>(staged: readonly T[]): readonly T[] {
  const photos = staged.filter(entry => entry.media === 'image' && isBotApiPhotoFile(entry.file))

  return photos.length === staged.length && photos.length <= BOT_API_MAX_PHOTOS ? staged : photos.slice(0, BOT_API_MAX_PHOTOS)
}
