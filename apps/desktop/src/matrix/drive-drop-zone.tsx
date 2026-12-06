import { type DragEvent, type ReactNode, type RefObject, useEffect, useRef, useState } from 'react'

import { NoticeBand } from '@/components/ui/error-state'
import { Loader } from '@/components/ui/loader'
import type { Locale } from '@/i18n'
import { ESCAPE_PRIORITY, pushEscapeLayer } from '@/lib/escape-layers'
import { Upload } from '@/lib/icons'

import type { MatrixDriveBridge, MatrixDriveRow, MatrixDriveView } from '../../shared/matrix-drive'

import { matrixDriveCopy } from './drive-copy'
import {
  DriveDropError,
  type DriveDropRead,
  hasDraggedFiles,
  isEditableTarget,
  readDroppedDriveItems,
  readPastedDriveItems
} from './drive-drop'

/** The listed folder row under the pointer, by the views' shared item attributes. */
function folderUnder(target: EventTarget | null): string | null {
  if (!target || typeof (target as Element).closest !== 'function') {
    return null
  }

  return (
    (target as Element)
      .closest('[data-matrix-drive-item][data-matrix-drive-kind="folder"]')
      ?.getAttribute('data-matrix-drive-item') || null
  )
}

function hasClipboardFiles(data: DataTransfer | null): boolean {
  return Boolean(data && (data.files?.length || Array.from(data.items ?? []).some(item => item.kind === 'file')))
}

type Notice = { text: string } | null

/**
 * Drop files and folders from Finder, or paste an image or copied files, into the open Drive folder, or
 * into a listed folder by dropping onto its row. A drag-depth counter keeps child rows from flickering
 * the overlay; Esc drops the overlay and ignores the trailing drop. Only names and bytes cross to main.
 *
 * Outside drops are always kept from the browser's own handling over Drive, even when Drive can't take
 * them (`enabled` false): then no overlay is shown and nothing is read.
 */
export function useDriveDropZone({
  enabled,
  uploadItems,
  locale,
  rows,
  folderLabel,
  openFolderId,
  container,
  onView,
  onFailed
}: {
  enabled: boolean
  uploadItems: MatrixDriveBridge['uploadItems']
  locale: Locale
  rows: readonly MatrixDriveRow[]
  /** The open folder's name; absent at Drive's root. */
  folderLabel?: string
  /** Main's opaque name for the open folder (`view.folderId`). Captured at the drop or paste, so files
   * read while the person moved to another folder never land there instead. */
  openFolderId?: string
  /** Where a paste counts as "in Drive" (with nothing focused, the page body also does). */
  container: RefObject<HTMLElement | null>
  onView(view: MatrixDriveView): void
  /** Some of a failed drop may already be written: the listing is read again. */
  onFailed(): void
}) {
  const copy = matrixDriveCopy[locale].drop
  const [dragging, setDragging] = useState(false)
  const [targetId, setTargetId] = useState<string | null>(null)
  const [uploading, setUploading] = useState(false)
  const [notice, setNotice] = useState<Notice>(null)
  const depth = useRef(0)
  const aborted = useRef(false)
  const alive = useRef(true)
  const busy = useRef(false)
  const shownFolder = useRef(openFolderId)
  shownFolder.current = openFolderId
  const active = enabled && Boolean(uploadItems) && Boolean(openFolderId)

  useEffect(() => {
    alive.current = true

    return () => {
      alive.current = false
    }
  }, [])

  const reset = () => {
    depth.current = 0
    setDragging(false)
    setTargetId(null)
  }

  useEffect(() => {
    if (!active) {
      reset()
    }
  }, [active])

  // Esc during a drag: the overlay goes and the drop that follows is ignored, as chat's file drop does.
  // The drag depth stays: a nested dragenter later in the same gesture must not bring the overlay back.
  useEffect(() => {
    if (!dragging) {
      return
    }

    const release = pushEscapeLayer(ESCAPE_PRIORITY.drag)

    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        aborted.current = true
        setDragging(false)
        setTargetId(null)
      }
    }

    window.addEventListener('keydown', onKey, true)

    return () => {
      window.removeEventListener('keydown', onKey, true)
      release()
    }
  }, [dragging])

  const start = async (
    reading: Promise<DriveDropRead | null>,
    destination: { openFolderId: string } | { targetFolderId: string }
  ) => {
    if (!uploadItems) {
      return
    }

    busy.current = true
    setUploading(true)
    setNotice(null)

    try {
      const read = await reading

      if (!read) {
        return
      }

      // Reading took a moment: if another folder is open now, nothing goes anywhere (main checks too).
      if ('openFolderId' in destination && shownFolder.current !== destination.openFolderId) {
        if (alive.current) {
          setNotice({ text: copy.moved })
        }

        return
      }

      if (read.items.length) {
        const next = await uploadItems(read.items, destination)

        if (alive.current) {
          onView(next)
        }
      }

      if (read.skipped && alive.current) {
        setNotice({ text: copy.skipped.replace('{count}', String(read.skipped)) })
      }
    } catch (error) {
      if (!alive.current) {
        return
      }

      const message = error instanceof Error ? error.message : ''

      setNotice({
        text:
          error instanceof DriveDropError
            ? error.problem === 'too_many'
              ? copy.tooMany
              : copy.tooLarge
            : message.includes('matrix_drive_upload_too_large')
              ? copy.tooLarge
              : message.includes('matrix_drive_folder_changed')
                ? copy.moved
                : copy.failed
      })

      if (!(error instanceof DriveDropError)) {
        onFailed()
      }
    } finally {
      busy.current = false

      if (alive.current) {
        setUploading(false)
      }
    }
  }

  const onDragEnter = (event: DragEvent<HTMLElement>) => {
    if (!hasDraggedFiles(event.dataTransfer)) {
      return
    }

    event.preventDefault()

    if (!active) {
      return
    }

    if (depth.current === 0) {
      aborted.current = false
    }

    depth.current += 1
    setDragging(!aborted.current)
  }

  const onDragOver = (event: DragEvent<HTMLElement>) => {
    if (!hasDraggedFiles(event.dataTransfer)) {
      return
    }

    event.preventDefault()

    if (!active || aborted.current || busy.current) {
      event.dataTransfer.dropEffect = 'none'

      return
    }

    event.dataTransfer.dropEffect = 'copy'
    setDragging(true)
    setTargetId(folderUnder(event.target))
  }

  const onDragLeave = (event: DragEvent<HTMLElement>) => {
    if (!active || !hasDraggedFiles(event.dataTransfer)) {
      return
    }

    depth.current = Math.max(0, depth.current - 1)

    if (depth.current === 0) {
      setDragging(false)
      setTargetId(null)
    }
  }

  const onDrop = (event: DragEvent<HTMLElement>) => {
    if (!hasDraggedFiles(event.dataTransfer)) {
      return
    }

    // Never `defaultPrevented`: the app-wide react-dnd backend prevents every native file drop first.
    event.preventDefault()
    const claimed = aborted.current
    reset()
    aborted.current = false

    if (!active || claimed || busy.current || !openFolderId) {
      return
    }

    const row = folderUnder(event.target)

    // Read now, inside the event: the drop's items can't be read once it returns.
    void start(readDroppedDriveItems(event.dataTransfer), row ? { targetFolderId: row } : { openFolderId })
  }

  // Paste: on the page with nothing focused, or anywhere in Drive outside a text field.
  const paste = useRef<(event: ClipboardEvent) => void>(() => {})

  paste.current = (event: ClipboardEvent) => {
    const target = event.target as Node | null

    const inDrive =
      target === document.body ||
      target === document.documentElement ||
      Boolean(target && container.current?.contains(target))

    if (
      !active ||
      !inDrive ||
      isEditableTarget(event.target) ||
      !hasClipboardFiles(event.clipboardData) ||
      busy.current ||
      !openFolderId
    ) {
      return
    }

    event.preventDefault()
    void start(readPastedDriveItems(event.clipboardData, copy.pastedImage), { openFolderId })
  }

  useEffect(() => {
    const listener = (event: ClipboardEvent) => paste.current(event)
    document.addEventListener('paste', listener)

    return () => document.removeEventListener('paste', listener)
  }, [])

  const target = targetId ? rows.find(row => row.id === targetId && row.kind === 'folder') : undefined
  const place = target?.name ?? folderLabel

  const overlay: ReactNode = dragging && active && (
    <div
      aria-live="polite"
      className="pointer-events-none absolute inset-0 z-20"
      data-matrix-drive-drop-overlay={target ? 'folder' : 'here'}
      role="status"
    >
      {!target && (
        <div className="absolute inset-(--ak-s2) rounded-(--ak-r-lg) border-2 border-dashed border-(--ak-focus)" />
      )}
      <div className="absolute inset-x-0 bottom-(--ak-s6) flex justify-center px-(--ak-s4)">
        <p className="ak-glass flex max-w-full min-w-0 items-center gap-(--ak-s2) rounded-(--ak-r-full) px-(--ak-s4) py-(--ak-s2) [font:var(--ak-t-body-strong)] text-(--ak-ink)">
          <Upload aria-hidden className="size-4 shrink-0" />
          <span className="truncate">{place ? copy.into.replace('{folder}', place) : copy.overlay}</span>
        </p>
      </div>
    </div>
  )

  const status: ReactNode = uploading ? (
    <div
      className="flex items-center gap-(--ak-s2) [font:var(--ak-t-callout)] text-(--ak-ink-3)"
      data-matrix-drive-uploading
      role="status"
    >
      <Loader aria-hidden role="presentation" size="sm" />
      <span>{copy.uploading}</span>
    </div>
  ) : (
    notice && (
      <NoticeBand data-matrix-drive-drop-notice role="alert" tone="notice">
        {notice.text}
      </NoticeBand>
    )
  )

  return {
    dropTargetId: dragging && active ? targetId : null,
    handlers: { onDragEnter, onDragLeave, onDragOver, onDrop },
    overlay,
    status
  }
}
