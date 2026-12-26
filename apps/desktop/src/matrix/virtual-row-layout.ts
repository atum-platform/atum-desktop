import { defaultRangeExtractor, measureElement, observeElementRect, type Range } from '@tanstack/react-virtual'
import { type RefObject, useLayoutEffect, useState } from 'react'

// As in the transcript, retain estimates while a panel is hidden. A zero
// viewport drops the whole window, and zero-height rows collapse the spacer.
const observeViewport: typeof observeElementRect = (instance, report) =>
  observeElementRect(instance, rect => {
    if (rect.height > 0) {report(rect)}
  })

const measureRow: typeof measureElement = (element, entry, instance) =>
  measureElement(element, entry, instance) || instance.options.estimateSize(instance.indexFromElement(element))

export const virtualRowLayout = { observeElementRect: observeViewport, measureElement: measureRow }

/** Roving tab stops, active descendants and drag sources must survive scrolling. */
export function includeRows(...pinned: number[]) {
  return (range: Range) => {
    const rows = defaultRangeExtractor(range)

    for (const index of pinned) {
      if (index >= 0 && index < range.count && !rows.includes(index)) {rows.push(index)}
    }

    return rows.sort((left, right) => left - right)
  }
}

/** Lists sharing a scroller with expandable sections start below scroll offset zero. */
export function useListOffset(ref: RefObject<HTMLElement | null>, getScroller: () => HTMLElement | null, enabled: boolean) {
  const [offset, setOffset] = useState(0)

  useLayoutEffect(() => {
    const list = ref.current
    const scroller = getScroller()
    if (!enabled || !list || !scroller) {return}

    const measure = () => {
      setOffset(Math.round(list.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop))
    }
    measure()
    if (typeof ResizeObserver === 'undefined') {return}

    const observer = new ResizeObserver(measure)
    observer.observe(scroller)
    for (let node: HTMLElement | null = list; node && node !== scroller; node = node.parentElement) {
      observer.observe(node)
    }

    return () => observer.disconnect()
  }, [enabled, getScroller, ref])

  return offset
}
