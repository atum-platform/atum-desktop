import { lazy, Suspense } from 'react'

import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'

const LazyMatrixBotApiText = lazy(() =>
  import('./bot-api-text').then(module => ({ default: module.MatrixBotApiText }))
)

export function BotPhotoLightbox({
  formattedBody,
  hasDescription,
  label,
  onOpenChange,
  open,
  plainText,
  url
}: {
  formattedBody?: string
  hasDescription: boolean
  label: string
  onOpenChange(open: boolean): void
  open: boolean
  plainText: string
  url: string
}) {
  return (
    <Dialog onOpenChange={onOpenChange} open={open}>
      <DialogContent className="max-w-[min(92vw,56rem)]" showCloseButton>
        <DialogTitle className="sr-only">{label}</DialogTitle>
        <img alt={label} className="max-h-[78vh] w-full object-contain" src={url} />
        {hasDescription && (
          <div className="text-center text-sm text-(--atum-ink-muted)">
            <Suspense fallback={<span className="whitespace-pre-wrap break-words">{plainText}</span>}>
              <LazyMatrixBotApiText body={plainText} formattedBody={formattedBody} />
            </Suspense>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
