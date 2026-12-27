import { useStore } from '@nanostores/react'
import { atom, onMount } from 'nanostores'

// Theme repaints (themes/context.tsx) toggle `.dark` + rewrite inline custom
// props/data-hermes-* on <html>. Canvas/probe consumers that rasterize the
// *computed* color-mix()/oklch tokens must re-resolve AFTER the paint — useTheme()
// can't, since a child's effect runs before the provider's applyTheme. A
// MutationObserver fires post-mutation, so the next getComputedStyle is fresh.
// One observer, mounted only while listeners exist and disconnected on teardown.
const ATTRS = ['class', 'style', 'data-hermes-mode', 'data-hermes-theme']
const $themeEpoch = atom(0)

onMount($themeEpoch, () => {
  if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') {
    return
  }

  const observer = new MutationObserver(() => {
    $themeEpoch.set($themeEpoch.get() + 1)
  })

  observer.observe(document.documentElement, { attributeFilter: ATTRS, attributes: true })

  return () => {
    observer.disconnect()
  }
})

/** Subscribe to theme repaints imperatively (ref/canvas, no re-render). */
export function onThemeRepaint(fn: () => void): () => void {
  return $themeEpoch.listen(() => fn())
}

/** A counter that ticks on every theme repaint — depend on it to re-resolve colors. */
export function useThemeEpoch(): number {
  return useStore($themeEpoch)
}
