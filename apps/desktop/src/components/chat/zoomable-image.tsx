'use client'

import { type ComponentProps, useState } from 'react'

import { Dialog, DialogClose, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { useImageDownload } from '@/hooks/use-image-download'
import { useI18n } from '@/i18n'
import { Download, Spinner, X } from '@/lib/icons'
import { cn } from '@/lib/utils'

export interface ZoomableImageProps extends ComponentProps<'img'> {
  containerClassName?: string
  slot?: string
}

export interface ImageActionCopy {
  downloadImage: string
  savingImage: string
}

export function ZoomableImage({ className, containerClassName, src, alt, slot, ...props }: ZoomableImageProps) {
  const { t } = useI18n()
  const copy = t.desktop
  const { download, saving } = useImageDownload(src)
  const [lightboxOpen, setLightboxOpen] = useState(false)
  const canOpen = Boolean(src)

  return (
    <>
      <span
        className={cn('group/image relative inline-block max-w-full align-top', containerClassName)}
        data-slot={slot ?? 'aui_zoomable-image'}
      >
        <button
          className="contents"
          disabled={!canOpen}
          onClick={() => canOpen && setLightboxOpen(true)}
          title={canOpen ? copy.openImage : undefined}
          type="button"
        >
          <img alt={alt ?? ''} className={className} src={src} {...props} />
        </button>
        {src && (
          <ImageActionButton className="group-hover/image:opacity-100" copy={copy} onClick={download} saving={saving} />
        )}
      </span>
      {src && (
        <ImageLightbox
          alt={alt}
          copy={copy}
          onClick={download}
          onOpenChange={setLightboxOpen}
          open={lightboxOpen}
          saving={saving}
          src={src}
        />
      )}
    </>
  )
}

/** While a lightbox upgrades from a thumbnail to the full picture: still loading, or it could not. */
export interface ImageLightboxStatus {
  state: 'loading' | 'error'
  /** Announced while loading, shown on error. */
  label: string
  /** Error only: the action that loads it again. */
  retry?: { label: string; onRetry: () => void }
}

const LIGHTBOX_CONTROL =
  'absolute top-2 grid size-8 place-items-center rounded-full border border-border/70 bg-background/80 text-muted-foreground shadow-sm backdrop-blur transition-opacity hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring'

export function ImageLightbox({
  alt,
  copy,
  onClick,
  onDecodeError,
  onOpenChange,
  open,
  saving,
  showCloseButton = false,
  src,
  status,
  title
}: {
  alt?: string
  copy: ImageActionCopy
  onClick: () => void
  /** A new `src` that could not be decoded: the picture already on screen stays, and the caller says so. */
  onDecodeError?: () => void
  onOpenChange: (open: boolean) => void
  open: boolean
  saving: boolean
  /** A visible Close control beside Download (the picture itself also closes it). */
  showCloseButton?: boolean
  /** Undefined while the first picture is still on its way. */
  src?: string
  status?: ImageLightboxStatus
  /** The dialog's accessible name; the picture's alt text when omitted. */
  title?: string
}) {
  const { t } = useI18n()
  // What is on screen changes only once its replacement has decoded: a full picture that fails to decode
  // never replaces the good thumbnail with a broken image.
  const [shown, setShown] = useState(src)
  const [rejected, setRejected] = useState<string>()
  const [previous, setPrevious] = useState(src)

  if (src !== previous) {
    setPrevious(src)
    setRejected(undefined)
  }

  // Closed, it keeps nothing older than its current `src` (a full picture is never held after the lightbox goes).
  if (!open && shown !== src) {
    setShown(src)
  }

  const pending = src && src !== shown && src !== rejected ? src : undefined

  return (
    <Dialog onOpenChange={onOpenChange} open={open}>
      <DialogContent
        aria-describedby={undefined}
        className="block w-auto max-h-[calc(100vh-12rem)] max-w-[calc(100vw-12rem)] overflow-visible border-0 bg-transparent p-0 shadow-none"
        showCloseButton={false}
      >
        <DialogTitle className="sr-only">{title || alt || copy.downloadImage}</DialogTitle>
        <div className="group/lightbox relative inline-block" data-image-lightbox-state={status?.state ?? 'ready'}>
          {shown ? (
            <img
              alt={alt ?? ''}
              className="block max-h-[calc(100vh-12rem)] max-w-[calc(100vw-12rem)] cursor-zoom-out select-auto rounded-lg object-contain shadow-2xl"
              onClick={() => onOpenChange(false)}
              onError={() => {
                const failed = shown
                setShown(undefined)
                setRejected(failed)

                if (failed === src) {
                  onDecodeError?.()
                }
              }}
              src={shown}
            />
          ) : (
            <div aria-hidden className="block size-64 rounded-lg bg-background/80 shadow-2xl" data-image-lightbox-placeholder />
          )}
          {pending && (
            <img
              alt=""
              aria-hidden
              className="hidden"
              data-image-lightbox-pending
              onError={() => {
                setRejected(pending)
                onDecodeError?.()
              }}
              onLoad={() => setShown(pending)}
              src={pending}
            />
          )}
          {status?.state === 'loading' && (
            <span className="pointer-events-none absolute bottom-2 left-2 grid size-8 place-items-center rounded-full bg-background/80 text-muted-foreground shadow-sm backdrop-blur">
              <Spinner className="size-4 animate-spin" label={status.label} />
            </span>
          )}
          {status?.state === 'error' && (
            <div
              className="absolute inset-x-2 bottom-2 flex items-center gap-2 rounded-md bg-background/90 px-3 py-2 text-sm text-foreground shadow-sm backdrop-blur"
            >
              <span className="min-w-0 flex-1" role="status">{status.label}</span>
              {status.retry && (
                <button
                  className="shrink-0 rounded-md px-2 py-1 font-medium hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring"
                  onClick={event => {
                    event.stopPropagation()
                    setRejected(undefined)
                    status.retry?.onRetry()
                  }}
                  type="button"
                >
                  {status.retry.label}
                </button>
              )}
            </div>
          )}
          {/* Download, then Close at the corner: each its own 32 px target, never one over the other. */}
          <ImageActionButton
            className={showCloseButton ? 'right-12 opacity-100' : 'group-hover/lightbox:opacity-100'}
            copy={copy}
            onClick={onClick}
            saving={saving}
          />
          {showCloseButton && (
            <DialogClose asChild>
              <button aria-label={t.common.close} className={cn(LIGHTBOX_CONTROL, 'right-2')} title={t.common.close} type="button">
                <X aria-hidden className="size-4" />
              </button>
            </DialogClose>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}

export function ImageActionButton({
  className,
  copy,
  onClick,
  saving
}: {
  className?: string
  copy: ImageActionCopy
  onClick: () => void
  saving: boolean
}) {
  return (
    <button
      aria-label={saving ? copy.savingImage : copy.downloadImage}
      className={cn(
        'absolute right-2 top-2 grid size-8 place-items-center rounded-full border border-border/70 bg-background/80 text-muted-foreground opacity-0 shadow-sm backdrop-blur transition-opacity hover:bg-accent hover:text-foreground focus-visible:opacity-100 disabled:opacity-50',
        className
      )}
      disabled={saving}
      onClick={event => {
        event.stopPropagation()
        void onClick()
      }}
      title={saving ? copy.savingImage : copy.downloadImage}
      type="button"
    >
      <Download className={cn('size-4', saving && 'animate-pulse')} />
    </button>
  )
}
