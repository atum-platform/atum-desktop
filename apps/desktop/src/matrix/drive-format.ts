import { formatFileUnit } from '@/lib/format'

const SIZE_UNITS = ['byte', 'kilobyte', 'megabyte', 'gigabyte', 'terabyte'] as const

/** Finder decimal units; storage comparisons can share the total's unit. */
export function formatDriveSize(bytes: number, locale: string, unitFromBytes = bytes): string {
  let value = Math.max(0, bytes)
  let reference = Math.max(0, unitFromBytes)
  let unit = 0

  while (reference >= 1000 && unit < SIZE_UNITS.length - 1) {
    value /= 1000
    reference /= 1000
    unit += 1
  }

  const digits = unit === 0 || value >= 10 ? 0 : 1

  return formatFileUnit(value, locale, SIZE_UNITS[unit]!, digits)
}
