import { forwardRef } from 'react'

import { cn } from '@/lib/utils'

import type { AkIconPathsTuple } from '../../../../packages/atum-kit/dist/phosphor-icons.mjs'

import type { IconComponent, IconProps, PhosphorIconOptions } from './phosphor-icon'

/**
 * Tree-shakable Phosphor icon factory backed by a per-glyph `[light, fill]` path tuple.
 * Does not import the monolithic `phosphor-icons.json` catalog, so Vite/Rolldown only
 * bundles glyphs actually referenced in each chunk.
 */
export function phosphorIconFromPaths(
  name: string,
  pathsTuple: AkIconPathsTuple,
  { weight = 'light', mirror = false }: PhosphorIconOptions = {}
): IconComponent {
  const resting = weight === 'fill' ? pathsTuple[1] : pathsTuple[0]
  const filled = pathsTuple[1]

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
