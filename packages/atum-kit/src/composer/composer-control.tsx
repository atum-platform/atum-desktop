/**
 * T3 Code's composer control, grafted from apps/web/src/components/chat/ComposerControl.tsx
 * (pingdotgg/t3code v0.1.11, vendored byte for byte in t3/upstream/; MIT, Copyright (c) 2026 T3 Tools Inc.).
 *
 * The class recipe is upstream's, verbatim (test/composer.test.tsx reads it back out of the vendored file).
 * The one seam: upstream renders through base-ui's `useRender` + `mergeProps`; here it is a `forwardRef`
 * button, so a Radix trigger (`asChild`) merges its props and ref into it the same way.
 */
import { type ComponentPropsWithoutRef, type ComponentType, forwardRef, type SVGProps } from 'react'

import { cn } from './cn'

export type ComposerControlSize = 'sm' | 'xs'

export function composerControlClassName(size: ComposerControlSize, className?: string) {
  return cn(
    "relative inline-flex shrink-0 cursor-pointer items-center justify-center whitespace-nowrap rounded-(--control-radius) border border-transparent text-base outline-none hover:bg-accent data-pressed:bg-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background disabled:pointer-events-none disabled:opacity-64 data-disabled:pointer-events-none data-disabled:opacity-64 pointer-coarse:after:absolute pointer-coarse:after:size-full pointer-coarse:after:min-h-11 pointer-coarse:after:min-w-11 [&:active:not([aria-haspopup])]:scale-[0.97] [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg]:-mx-0.5 [&_svg[data-composer-control-icon]]:mx-0",
    "[&_:is([data-composer-control-label],[data-chat-provider-model-picker-label])]:[text-box:trim-both_cap_alphabetic] supports-[text-box:trim-both_cap_alphabetic]:[&_:is([data-composer-control-label],[data-chat-provider-model-picker-label])]:py-1.5",
    size === "xs"
      ? "h-7 gap-1 has-[[data-composer-label]]:gap-1.5 px-1.75 font-normal text-foreground/70 text-sm hover:text-foreground dark:text-muted-foreground sm:h-6 sm:text-xs [&_svg:not([class*='size-'])]:size-4 sm:[&_svg:not([class*='size-'])]:size-3.5 [&_svg]:mx-0 [&_svg[data-composer-control-chevron]]:ms-0 [&_svg[data-composer-control-chevron]]:-me-1"
      : "h-7 gap-1.5 px-2 font-medium text-foreground/80 [&_svg:not([class*='text-'])]:text-muted-foreground hover:text-foreground sm:text-sm [&_svg:not([class*='size-'])]:size-4.5 sm:[&_svg:not([class*='size-'])]:size-4",
    "aria-pressed:bg-accent aria-pressed:text-accent-foreground aria-pressed:hover:bg-accent/80",
    className,
  )
}

export type ComposerControlProps = ComponentPropsWithoutRef<'button'> & {
  size?: ComposerControlSize
}

export const ComposerControl = forwardRef<HTMLButtonElement, ComposerControlProps>(function ComposerControl(
  { className, size = 'sm', type = 'button', ...props },
  ref
) {
  return <button {...props} className={composerControlClassName(size, className)} ref={ref} type={type} />
})

export function ComposerControlIcon({
  icon: Icon,
  className,
  opticalSize = 'default',
  size = 'sm'
}: {
  icon: ComponentType<SVGProps<SVGSVGElement>>
  className?: string | undefined
  opticalSize?: 'default' | 'large'
  size?: ComposerControlSize
}) {
  return (
    <Icon
      aria-hidden="true"
      className={cn('shrink-0', size === 'xs' ? 'size-3' : opticalSize === 'large' ? 'size-4.5' : 'size-4', className)}
      data-composer-control-icon
    />
  )
}
