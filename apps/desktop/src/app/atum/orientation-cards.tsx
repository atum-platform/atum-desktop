import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'

import { BrandMark } from '@/components/brand-mark'
import { useReducedMotion } from '@/hooks/use-reduced-motion'
import { type Locale, useI18n } from '@/i18n'
import { useAppViewOverlayHold } from '@/store/use-app-view-overlay'

import { ORIENTATION_CARDS, OrientationVignette } from './orientation-vignettes'

const STEP_COUNTER: Record<Locale, (current: number, total: number) => string> = {
  en: (current, total) => `${current} of ${total}`,
  vi: (current, total) => `${current} / ${total}`,
  ja: (current, total) => `${current} / ${total}`,
  zh: (current, total) => `${current} / ${total}`,
  'zh-hant': (current, total) => `${current} / ${total}`
}

/** The closing handoff: the mark flies into the assistant's avatar while the cards fade. */
export const ORIENTATION_HANDOFF_MS = 520
/** Under reduced motion the handoff is one opacity fade, nothing moves. */
export const ORIENTATION_REDUCED_HANDOFF_MS = 400

/** Where the mark lands: the first chat's assistant avatar, else any marked assistant avatar. */
const AVATAR_TARGETS = ['[data-matrix-first-run] > :first-child', '[data-atum-assistant-avatar]']

export interface AtumOrientationTransit {
  x: number
  y: number
  scale: number
}

/** Pure: the translate and scale that carry one rect's centre and width onto another's. */
export function calculateOrientationTransit(mark: DOMRect, target: DOMRect): AtumOrientationTransit {
  return {
    x: target.left + target.width / 2 - (mark.left + mark.width / 2),
    y: target.top + target.height / 2 - (mark.top + mark.height / 2),
    scale: target.width / mark.width
  }
}

function avatarTarget(): DOMRect | null {
  for (const selector of AVATAR_TARGETS) {
    const rect = document.querySelector<HTMLElement>(selector)?.getBoundingClientRect()

    if (rect && rect.width > 0) {
      return rect
    }
  }

  return null
}

export interface AtumOrientationCardsProps {
  /** The assistant's first message has arrived: the quiet line under the cards says so. */
  greetingReady: boolean
  /** Show the greeting status line (first-run welcome only; hidden on Help › How Atum works replay). */
  showGreetingStatus?: boolean
  /** Closing handoff has begun: the dialog is inert and returning focus to the window underneath. */
  onHandoff?: () => void
  /** The cards are gone; the chat underneath is the window again. */
  onComplete: () => void
}

/**
 * The first-run orientation (owner 2026-11-30): four cards over the first chat, right after sign-in,
 * while the assistant writes its first message underneath. Your assistants, Work, Discover, Leave
 * your Mac on: one picture and one line each. Next (Start chatting on the last), Skip, ← → Enter and
 * Esc. Nothing waits on it and it waits on nothing: the chat is already open behind it, and Start
 * chatting simply shows it, with the typing bubble if the greeting is still being written. The mark
 * above the cards flies into the assistant's avatar on the way out.
 */
export function AtumOrientationCards({
  greetingReady,
  onComplete,
  onHandoff,
  showGreetingStatus = true
}: AtumOrientationCardsProps) {
  // It covers the window, including during Help › How Atum works replay over Work: native views step aside.
  useAppViewOverlayHold()
  const { locale, t } = useI18n()
  const copy = t.atum.orientation
  const reduced = useReducedMotion()
  const [index, setIndex] = useState(0)
  const [handoff, setHandoff] = useState(false)
  const [transit, setTransit] = useState<AtumOrientationTransit | null>(null)
  const markRef = useRef<HTMLSpanElement>(null)
  const nextRef = useRef<HTMLButtonElement>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  const returnFocus = useRef<HTMLElement | null>(null)
  const closing = useRef(false)
  // The parent passes inline callbacks; they must never restart the handoff timer.
  const onCompleteRef = useRef(onComplete)
  onCompleteRef.current = onComplete
  const onHandoffRef = useRef(onHandoff)
  onHandoffRef.current = onHandoff

  const last = ORIENTATION_CARDS.length - 1
  const card = ORIENTATION_CARDS[index]!

  const finish = useCallback(() => {
    if (closing.current) {
      return
    }

    closing.current = true
    const mark = markRef.current?.getBoundingClientRect()
    const target = reduced ? null : avatarTarget()

    if (mark && target && mark.width > 0) {
      setTransit(calculateOrientationTransit(mark, target))
    }

    onHandoffRef.current?.()
    setHandoff(true)
  }, [reduced])

  const next = useCallback(() => {
    if (index >= last) {
      finish()
    } else {
      setIndex(index + 1)
    }
  }, [finish, index, last])

  const previous = useCallback(() => setIndex(current => Math.max(0, current - 1)), [])

  useEffect(() => {
    const previous = document.activeElement
    if (previous instanceof HTMLElement && previous !== document.body) {
      returnFocus.current = previous
    }
    // Focus for the keyboard without drawing a ring before anyone has pressed a key.
    nextRef.current?.focus({ focusVisible: false } as FocusOptions)
  }, [])

  useLayoutEffect(() => {
    if (!handoff) {return}

    const previous = returnFocus.current
    if (previous?.isConnected) {previous.focus({ preventScroll: true })}
    if (window.document.activeElement !== previous) {
      const composer = window.document.getElementById('matrix-composer')
      composer?.focus({ preventScroll: true })

      if (!composer || window.document.activeElement !== composer) {
        window.document.querySelector<HTMLElement>('[data-matrix-rail-account]')?.focus({ preventScroll: true })
      }
    }
  }, [handoff])

  useEffect(() => {
    if (!handoff) {
      return
    }

    const timer = window.setTimeout(
      () => onCompleteRef.current(),
      reduced ? ORIENTATION_REDUCED_HANDOFF_MS : ORIENTATION_HANDOFF_MS
    )

    return () => window.clearTimeout(timer)
  }, [handoff, reduced])

  // The keys belong to the cards while they are up; the chat underneath never sees them.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (closing.current) {
        return
      }

      const onButton = event.target instanceof HTMLButtonElement && rootRef.current?.contains(event.target)

      if (event.key === 'ArrowRight' || (event.key === 'Enter' && !onButton)) {
        next()
      } else if (event.key === 'ArrowLeft') {
        previous()
      } else if (event.key === 'Escape') {
        finish()
      } else if (event.key === 'Tab') {
        const buttons = [...(rootRef.current?.querySelectorAll<HTMLButtonElement>('button:not([data-gone])') ?? [])]
        const at = buttons.indexOf(document.activeElement as HTMLButtonElement)
        const to = buttons[(at + (event.shiftKey ? -1 : 1) + buttons.length) % buttons.length]
        to?.focus()
      } else {
        return
      }

      if (!(event.key === 'Enter' && onButton)) {
        event.preventDefault()
      }

      event.stopPropagation()
    }

    window.addEventListener('keydown', onKey, true)

    return () => window.removeEventListener('keydown', onKey, true)
  }, [finish, next, previous])

  return (
    <div
      aria-hidden={handoff || undefined}
      aria-label={copy.label}
      aria-modal={handoff ? undefined : true}
      className="atum-orient"
      data-handoff={handoff || undefined}
      data-reduced={reduced || undefined}
      data-slot="atum-orientation"
      data-transit={transit ? true : undefined}
      inert={handoff}
      ref={rootRef}
      role="dialog"
    >
      <div className="atum-orient-sheet">
        <div className="atum-orient-brand">
          <span
            className="atum-orient-mark"
            ref={markRef}
            style={
              transit
                ? ({
                    '--atum-orient-mark-x': transit.x,
                    '--atum-orient-mark-y': transit.y,
                    '--atum-orient-mark-scale': transit.scale
                  } as React.CSSProperties)
                : undefined
            }
          >
            <BrandMark className="size-6 rounded-full" />
          </span>
          <span className="atum-orient-name">Atum</span>
        </div>
        <div className="atum-orient-cards">
          {ORIENTATION_CARDS.map((id, at) => (
            <div
              aria-hidden={at !== index || undefined}
              className="atum-orient-card"
              data-orientation-card={id}
              data-state={at === index ? 'on' : at < index ? 'past' : 'next'}
              key={id}
            >
              <OrientationVignette card={id} copy={copy.vignette} />
            </div>
          ))}
        </div>
        <div aria-atomic="true" aria-live="polite">
          <span className="sr-only">{(STEP_COUNTER[locale] ?? STEP_COUNTER.en)(index + 1, ORIENTATION_CARDS.length)}</span>
          <h2 className="atum-orient-title">{copy.cards[card].title}</h2>
          <p className="atum-orient-line">{copy.cards[card].line}</p>
        </div>
        <div aria-hidden className="atum-orient-dots">
          {ORIENTATION_CARDS.map((id, at) => (
            <i data-on={at === index || undefined} key={id} />
          ))}
        </div>
        <div className="atum-orient-actions">
          <button className="atum-orient-next" onClick={next} ref={nextRef} type="button">
            {index === last ? copy.start : copy.next}
          </button>
          <button
            aria-hidden={index === last || undefined}
            className="atum-orient-skip"
            data-gone={index === last || undefined}
            onClick={finish}
            tabIndex={index === last ? -1 : undefined}
            type="button"
          >
            {copy.skip}
          </button>
        </div>
        {showGreetingStatus && (
          <p className="atum-orient-hint" data-ready={greetingReady || undefined} role="status">
            <i aria-hidden />
            {greetingReady ? copy.ready : copy.writing}
          </p>
        )}
      </div>
    </div>
  )
}
