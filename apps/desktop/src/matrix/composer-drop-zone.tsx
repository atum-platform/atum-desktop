import { type DragEvent, useCallback, useEffect, useRef, useState } from 'react'

import { Upload } from '@/lib/icons'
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
 * drop is still consumed (Electron never opens the file) but nothing is offered or staged.
 */
export function useComposerFileDrop(target: ComposerDropTarget | null | undefined): ComposerFileDrop {
  const depth = useRef(0)
  const [over, setOver] = useState(false)
  const canAttach = Boolean(target?.canAttach)
  const targetRef = useRef(target)
  targetRef.current = target

  // The box closing to files (an edit begins, the room changes) ends the overlay at once.
  useEffect(() => {
    if (!canAttach) {
      setOver(false)
    }
  }, [canAttach])

  const onDragEnter = useCallback((event: DragEvent<HTMLElement>) => {
    if (!isExternalFileDrag(event.dataTransfer?.types)) {
      return
    }

    event.preventDefault()
    depth.current += 1
    setOver(true)
  }, [])

  const onDragOver = useCallback((event: DragEvent<HTMLElement>) => {
    if (!isExternalFileDrag(event.dataTransfer?.types)) {
      return
    }

    event.preventDefault()
    event.dataTransfer.dropEffect = targetRef.current?.canAttach ? 'copy' : 'none'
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
    const current = targetRef.current

    if (!current?.canAttach) {
      return
    }

    const { files, directories } = droppedFiles(event.dataTransfer)
    current.attachDropped(files, directories)
  }, [])

  return { active: over && canAttach, handlers: { onDragEnter, onDragOver, onDragLeave, onDrop } }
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
