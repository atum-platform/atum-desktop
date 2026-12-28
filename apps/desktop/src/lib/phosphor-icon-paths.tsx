import { forwardRef } from 'react'

import { cn } from '@/lib/utils'

import type { AkIconPaths } from '../../../../packages/atum-kit/dist/phosphor-icons.mjs'

import type { IconComponent, IconProps, PhosphorIconOptions } from './phosphor-icon'

export interface PhosphorIconPathOptions extends PhosphorIconOptions {
  /** Optional Phosphor Fill SVG paths, supplied only for icons that can render solid (`fill-current` / `weight: 'fill'`). */
  fill?: AkIconPaths
}

/**
 * Tree-shakable Phosphor icon factory backed by per-glyph light (and optional fill) path arrays.
 * Does not import the monolithic `phosphor-icons.json` catalog, so Vite/Rolldown drops both unused
 * glyphs and unused fill path strings natively.
 */
export function phosphorIconFromPaths(
  name: string,
  resting: AkIconPaths,
  { fill, weight = 'light', mirror = false }: PhosphorIconPathOptions = {}
): IconComponent {
  const filled = fill ?? resting

  const Icon = forwardRef<SVGSVGElement, IconProps>(function PhosphorIcon(
    { className, size = 24, stroke: _stroke, title, style, ...props },
    ref
  ) {
    const solid = weight === 'fill' || /(^|\s)fill-current(\s|$)/.test(className ?? '')
    const paths = solid ? filled : resting

    return (
      <svg
        className={cn('atum-icon', `atum-icon-${name}`, solid && 'atum-icon-fill', className)}
        fill="currentColor"
        height={size}
        ref={ref}
        style={mirror ? { transform: 'scaleX(-1)', ...style } : style}
        viewBox="0 0 256 256"
        width={size}
        xmlns="http://www.w3.org/2000/svg"
        {...props}
      >
        {title ? <title>{title}</title> : null}
        {paths.map(d => (
          <path d={d} key={d} />
        ))}
      </svg>
    )
  })

  Icon.displayName = `Icon(${name}${weight === 'fill' ? ':fill' : ''})`

  return Icon as IconComponent
}
