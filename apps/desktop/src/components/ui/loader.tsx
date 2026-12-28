import { type ComponentProps, lazy, Suspense } from 'react'

import { cn } from '@/lib/utils'

// The old engine's curve loaders, kept only for the legacy (unshipped) window's surfaces that
// name one explicitly. The default is the Kit spinner (`.ak-spinner`, packages/atum-kit/STYLE.md
// §12): a wait for the app is never Atum's atom, which only means the assistant is at work (§10).
export const LOADER_TYPES = [
  'original-thinking',
  'thinking-five',
  'thinking-nine',
  'rose-orbit',
  'rose-curve',
  'rose-two',
  'rose-three',
  'rose-four',
  'lissajous-drift',
  'lemniscate-bloom',
  'hypotrochoid-loop',
  'three-petal-spiral',
  'four-petal-spiral',
  'five-petal-spiral',
  'six-petal-spiral',
  'butterfly-phase',
  'cardioid-glow',
  'cardioid-heart',
  'heart-wave',
  'spiral-search',
  'fourier-flow'
] as const

export type LoaderType = (typeof LOADER_TYPES)[number]

interface LoaderProps extends Omit<ComponentProps<'div'>, 'children'> {
  label?: string
  pathSteps?: number
  /** The Kit's two spinner sizes: `lg` (22 px) for a wait that fills an area, `sm` (16 px) in a row or beside words. */
  size?: 'lg' | 'sm'
  strokeScale?: number
  type?: LoaderType
}

const LazyCurveLoader = lazy(() =>
  import('./curve-loader').then(module => ({ default: module.CurveLoader }))
)

/** The one loader: the Kit spinner, unless a legacy surface names one of the old curves. */
export function Loader({ size, type, ...props }: LoaderProps) {
  if (!type) {
    return <KitSpinner {...props} size={size} />
  }

  return (
    <Suspense fallback={<KitSpinner {...props} size={size} />}>
      <LazyCurveLoader {...props} type={type} />
    </Suspense>
  )
}

function KitSpinner({
  className,
  label = 'Loading',
  // Curve-only knobs: the ring is the same at every size.
  pathSteps: _pathSteps,
  role = 'status',
  size = 'lg',
  strokeScale: _strokeScale,
  ...props
}: Omit<LoaderProps, 'type'>) {
  return (
    <div
      {...props}
      aria-label={props['aria-label'] ?? label}
      className={cn('inline-grid place-items-center', className)}
      data-loader=""
      role={role}
    >
      <span aria-hidden className={cn('ak-spinner', size === 'lg' && 'ak-spinner--lg')} />
    </div>
  )
}
