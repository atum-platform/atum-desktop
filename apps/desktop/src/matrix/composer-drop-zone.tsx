import { type DragEvent, useCallback, useEffect, useRef, useState } from 'react'

import { ESCAPE_PRIORITY, pushEscapeLayer } from '@/lib/escape-layers'
import { Upload } from '@/lib/icons-core'
import { cn } from '@/lib/utils'

import { droppedFiles, isExternalFileDrag } from './composer-attachments'
import { useMatrixCopy } from './copy'

/** The composer seen from the chat around it: whether it takes files now, and how it takes a drop. */
export interface ComposerDropTarget {
  canAttach: boolean
  attachDropped(files: readonly File[], directories: number): void
}

export interface ComposerFileDrop {
  /** Files from the OS are over the pane and the box would take them. */
  active: boolean
  handlers: {
    onDragEnter(event: DragEvent<HTMLElement>): void
    onDragOver(event: DragEvent<HTMLElement>): void
    onDragLeave(event: DragEvent<HTMLElement>): void
    onDrop(event: DragEvent<HTMLElement>): void
  }
}

/**
 * Drag-and-drop for a chat pane: files dragged in from Finder stage in the pane's composer. Only an OS
 * file drag is taken (a room dragged in the sidebar, text or a link passes by), a depth count keeps
 * the overlay steady while the pointer crosses child elements, and where the box takes no files the
 * drop is still consumed (Electron never opens the file) but nothing is offered or staged. Esc is
 * "never mind" (as in the workspace's own file drop, use-file-drop-zone.ts): the frame goes and the
 * drop that ends the gesture is swallowed.
 */
export function useComposerFileDrop(target: ComposerDropTarget | null | undefined): ComposerFileDrop {
  const depth = useRef(0)
  // Esc cancelled this gesture. The depth count stays as it is, so crossing into a child (a nested
  // dragenter) never brings the frame back; a new gesture (depth 0) clears it.
  const aborted = useRef(false)
  const [over, setOver] = useState(false)
  const canAttach = Boolean(target?.canAttach)
  const active = over && canAttach
  const targetRef = useRef(target)
  targetRef.current = target

  // The box closing to files (an edit begins, the room changes) ends the overlay at once.
  useEffect(() => {
    if (!canAttach) {
      setOver(false)
    }
  }, [canAttach])

  // Native drag-and-drop can't be cancelled from the page: Esc takes the frame away and arms the guard
  // that swallows the trailing drop. The top Escape layer, stopped in capture, so nothing behind the
  // drag (a dialog, the reply bar) also takes this Esc.
  useEffect(() => {
    if (!active) {
      return
    }

    const releaseLayer = pushEscapeLayer(ESCAPE_PRIORITY.drag)

    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') {
        return
      }

      event.preventDefault()
      event.stopPropagation()
      aborted.current = true
      setOver(false)
    }

    window.addEventListener('keydown', onKey, true)

    return () => {
      window.removeEventListener('keydown', onKey, true)
      releaseLayer()
    }
  }, [active])

  const onDragEnter = useCallback((event: DragEvent<HTMLElement>) => {
    if (!isExternalFileDrag(event.dataTransfer?.types)) {
      return
    }

    event.preventDefault()

    // A new gesture (not a child re-entered) is taken again after an Esc.
    if (depth.current === 0) {
      aborted.current = false
    }

    depth.current += 1

    if (!aborted.current) {
      setOver(true)
    }
  }, [])

  const onDragOver = useCallback((event: DragEvent<HTMLElement>) => {
    if (!isExternalFileDrag(event.dataTransfer?.types)) {
      return
    }

    event.preventDefault()
    event.dataTransfer.dropEffect = targetRef.current?.canAttach && !aborted.current ? 'copy' : 'none'
  }, [])

  const onDragLeave = useCallback((event: DragEvent<HTMLElement>) => {
    if (!isExternalFileDrag(event.dataTransfer?.types)) {
      return
    }

    depth.current = Math.max(0, depth.current - 1)

    if (depth.current === 0) {
      setOver(false)
    }
  }, [])

  const onDrop = useCallback((event: DragEvent<HTMLElement>) => {
    if (!isExternalFileDrag(event.dataTransfer?.types)) {
      return
    }

    event.preventDefault()
    depth.current = 0
    setOver(false)
    const cancelled = aborted.current
    aborted.current = false
    const current = targetRef.current

    if (cancelled || !current?.canAttach) {
      return
    }

    const { files, directories } = droppedFiles(event.dataTransfer)
    current.attachDropped(files, directories)
  }, [])

  return { active, handlers: { onDragEnter, onDragOver, onDragLeave, onDrop } }
}

/** The pane's drop affordance: a quiet dashed frame over the chat, with one line saying what a drop does. */
export function ComposerDropOverlay({ active, className }: { active: boolean; className?: string }) {
  const copy = useMatrixCopy()

  if (!active) {
    return null
  }

  return (
    <div
      aria-live="polite"
      className={cn(
        'pointer-events-none absolute top-2 bottom-2 start-2 end-2 z-40 grid place-items-center rounded-(--ak-r-lg) border-2 border-dashed border-(--atum-accent) bg-(--atum-main-bg)/85 backdrop-blur-[2px]',
        className
      )}
      data-matrix-drop-overlay
      role="status"
    >
      <span className="flex items-center gap-2 text-sm font-medium text-(--atum-ink)">
        <Upload aria-hidden className="size-5" />
        {copy.dropFiles}
      </span>
    </div>
  )
}
