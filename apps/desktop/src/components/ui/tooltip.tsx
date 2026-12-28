import { Slot, type Tooltip as TooltipPrimitive } from 'radix-ui'
import * as React from 'react'

import { useI18n } from '@/i18n'
import { useKeybindHint } from '@/lib/keybinds/use-keybind-hint'

import type { RadixTipProps } from './tooltip-radix'

/** Zero-Radix passthrough provider: `<Tip>` is self-contained and loads Radix lazily on hover/focus. */
function TooltipProvider({
  children
}: {
  children?: React.ReactNode
  delayDuration?: number
  disableHoverableContent?: boolean
  skipDelayDuration?: number
}) {
  return <>{children}</>
}

// Radix opens a tooltip on ANY trigger focus (its pointer-down guard only
// covers clicks on the trigger itself). Menus and dialogs return focus to
// their trigger when they close, so "open the model menu, pick a model" left
// the trigger's tip stuck open over the fresh selection. Gate focus-opens to
// KEYBOARD focus (:focus-visible): Chromium keeps modality, so a mouse pick's
// focus restore is suppressed while Tab-focus still shows the tip for a11y.
// preventDefault doesn't cancel the focus itself — Radix's composed handler
// just skips its onOpen when the event is defaultPrevented.
export function suppressNonKeyboardFocusOpen(event: React.FocusEvent<HTMLElement>): void {
  let keyboardFocus = true

  try {
    keyboardFocus = event.currentTarget.matches(':focus-visible')
  } catch {
    // Selector unsupported (older jsdom) — keep Radix's default focus-open.
  }

  if (!keyboardFocus) {
    event.preventDefault()
  }
}

type RadixTipComponent = React.ComponentType<RadixTipProps>

let cachedRadixTip: RadixTipComponent | null = null
let pendingRadixTip: Promise<RadixTipComponent> | null = null
let prewarmScheduled = false

function loadRadixTip(): Promise<RadixTipComponent> {
  if (cachedRadixTip) {
    return Promise.resolve(cachedRadixTip)
  }

  if (!pendingRadixTip) {
    pendingRadixTip = import('./tooltip-radix').then(module => {
      cachedRadixTip = module.RadixTip

      return module.RadixTip
    })
  }

  return pendingRadixTip
}

function scheduleRadixTipPrewarm(): void {
  if (prewarmScheduled || cachedRadixTip || typeof window === 'undefined' || typeof window.requestIdleCallback !== 'function') {
    return
  }

  prewarmScheduled = true
  window.requestIdleCallback(() => {
    void loadRadixTip().catch(() => {
      prewarmScheduled = false
      pendingRadixTip = null
    })
  })
}

interface TipProps extends Omit<React.ComponentProps<typeof TooltipPrimitive.Content>, 'content'> {
  label: React.ReactNode
  children: React.ReactNode
  delayDuration?: number
}

type TipSideValue = React.ComponentProps<typeof TooltipPrimitive.Content>['side']

const TipSideContext = React.createContext<TipSideValue>(undefined)

/**
 * The side every Tip inside opens on unless it names its own. The title bar uses it (owner
 * 2026-11-27): a tip under a title-bar button lands where a native view (Work, a document) paints over
 * every DOM node, so tips in the band open sideways and stay in it.
 */
function TipSide({ side, children }: { side: TipSideValue; children: React.ReactNode }) {
  return <TipSideContext.Provider value={side}>{children}</TipSideContext.Provider>
}

const TipNativeContext = React.createContext(false)

/**
 * While `native` is on, every Tip inside with a text label is the system's own tooltip (`title`)
 * instead of the Kit chip. The rail uses it while the Work view sits beside it (owner 2026-11-28:
 * "Work … covering tooltips"): a rail tip has no room inside the 52 px rail, so it opens over the
 * workspace, where a native view paints above every DOM node. Only a system tooltip floats above
 * that view; detaching the view for each hover would blank Work on every pass across the rail.
 */
function TipNative({ native, children }: { native: boolean; children: React.ReactNode }) {
  return <TipNativeContext.Provider value={native}>{children}</TipNativeContext.Provider>
}

// Drop-in replacement for native `title=`: wrap any single element. Instant,
// position-aware, themed. Self-contained (carries its own Provider) so it works
// anywhere without a provider ancestor. Renders the child untouched when label
// is falsy. Open state is trigger-hover only — never sticky, never click-blocking.
//
// Cold startup renders the child directly via Slot (zero Radix Tooltip / Floating UI
// code on initial paint) and loads the Radix implementation on idle or first hover/focus.
function Tip({ label, children, delayDuration = 0, side, ...props }: TipProps) {
  const contextSide = React.useContext(TipSideContext)
  const native = React.useContext(TipNativeContext)
  const [target, setTarget] = React.useState<HTMLElement | null>(null)
  const pending = React.useRef<HTMLElement | null>(null)
  const timer = React.useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const hovering = React.useRef(false)
  const enabled = Boolean(label) && !(native && typeof label === 'string')

  React.useEffect(scheduleRadixTipPrewarm, [])
  React.useLayoutEffect(() => {
    if (!enabled) { setTarget(null) }

    return () => {
      pending.current = null
      hovering.current = false
      clearTimeout(timer.current)
    }
  }, [enabled])

  if (!label) {
    return <>{children}</>
  }

  if (native && typeof label === 'string') {
    return <Slot.Root title={label}>{children}</Slot.Root>
  }

  const activate = (element: HTMLElement, delay: number) => {
    clearTimeout(timer.current)
    pending.current = element
    const open = () => {
      if (pending.current === element && element.isConnected) { setTarget(element) }
    }

    if (delay > 0) {
      timer.current = setTimeout(() => activate(element, 0), delay)
    } else if (cachedRadixTip) {
      open()
    } else {
      void loadRadixTip().then(open, () => { pendingRadixTip = null })
    }
  }

  const cancelOpen = () => {
    clearTimeout(timer.current)
    pending.current = null
    setTarget(null)
  }

  const hover = (event: React.PointerEvent<HTMLElement>) => {
    if (!hovering.current && !event.defaultPrevented && event.pointerType !== 'touch') {
      hovering.current = true
      activate(event.currentTarget, delayDuration)
    }
  }

  // Never replace the trigger subtree when the chunk arrives: a remount
  // loses keyboard focus and can swallow the click following pointerdown.
  const RadixTip = cachedRadixTip

  return (
    <>
      <Slot.Root
        data-slot="tooltip-trigger"
        onBlur={cancelOpen}
        onClick={cancelOpen}
        onFocus={event => {
          suppressNonKeyboardFocusOpen(event)
          if (!event.defaultPrevented) { activate(event.currentTarget, 0) }
        }}
        onKeyDown={event => { if (event.key === 'Escape') { cancelOpen() } }}
        onPointerDown={cancelOpen}
        onPointerEnter={hover}
        onPointerLeave={() => { hovering.current = false; cancelOpen() }}
        onPointerMove={hover}
      >
        {children}
      </Slot.Root>
      {target && RadixTip && (
        <RadixTip anchor={target} dismiss={cancelOpen} label={label} side={side ?? contextSide} {...props} />
      )}
    </>
  )
}

interface TipHintLabelProps {
  text: string
  hint?: string
}

/** Tooltip label with an optional trailing hotkey hint. Uses `inline-flex` so it
 *  stays safe inside Tip's decoration wrapper — prefer this over a bespoke
 *  flex/gap span at the call site (see #62022). */
function TipHintLabel({ text, hint }: TipHintLabelProps) {
  if (!hint) {
    return <>{text}</>
  }

  return (
    <span className="inline-flex items-center gap-2">
      <span>{text}</span>
      <span className="opacity-55">{hint}</span>
    </span>
  )
}

interface TipKeybindLabelProps {
  /** Keybind action id — pulls the label from i18n AND the combo from the store. */
  actionId: string
  /** Override the i18n label (for context-dependent text like "Show"/"Hide"). */
  text?: string
}

/** TipHintLabel that auto-reads both its label and keybind from the action
 *  registry. Pass only `actionId` for the common case; pass `text` to override
 *  when the button's tooltip is context-dependent. */
function TipKeybindLabel({ actionId, text }: TipKeybindLabelProps) {
  const { t } = useI18n()
  const hint = useKeybindHint(actionId)

  const label = text ?? t.keybinds.actions[actionId] ?? actionId

  return <TipHintLabel hint={hint ?? undefined} text={label} />
}

export { Tip, TipHintLabel, TipKeybindLabel, TipNative, TipSide, TooltipProvider }
