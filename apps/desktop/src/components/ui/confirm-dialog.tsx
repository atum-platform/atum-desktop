import { lazy, Suspense, useEffect, useState } from 'react'

import type { ConfirmDialogProps } from './confirm-dialog-body'

export type { ConfirmDialogProps }

const LazyConfirmDialogBody = lazy(() =>
  import('./confirm-dialog-body').then(module => ({ default: module.ConfirmDialogBody }))
)

// Eager shell: returns null while closed so Radix Dialog, focus-scope and react-remove-scroll
// stay out of cold startup; latches mounted on first open so exit animations and focus return work.
export function ConfirmDialog(props: ConfirmDialogProps) {
  const [mounted, setMounted] = useState(props.open)

  useEffect(() => {
    if (props.open) {
      setMounted(true)
    }
  }, [props.open])

  if (!mounted && !props.open) {
    return null
  }

  return (
    <Suspense fallback={null}>
      <LazyConfirmDialogBody {...props} />
    </Suspense>
  )
}
