import { type ClassValue, clsx } from 'clsx'
import { twMerge } from 'tailwind-merge'

/** T3 Code's `cn` (apps/web/src/lib/utils.ts): later classes win, so a host's className overrides the recipe. */
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}
