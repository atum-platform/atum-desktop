import type katex from 'katex'
import { useLayoutEffect, useRef } from 'react'

/** Lenient KaTeX errors are painted in the ink around them, as the Markdown path paints them. */
const ERROR_COLOR = 'currentColor'

type KatexModule = typeof katex

let katexModule: KatexModule | undefined
let katexPromise: Promise<KatexModule> | undefined

function loadKatex(): Promise<KatexModule> {
  if (katexModule) {
    return Promise.resolve(katexModule)
  }

  katexPromise ??= import('katex')
    .then(module => {
      katexModule = module.default

      return katexModule
    })
    .catch(error => {
      katexPromise = undefined
      throw error
    })

  return katexPromise
}

function renderKatex(katex: KatexModule, element: HTMLSpanElement, display: boolean, tex: string): void {
  element.textContent = ''

  try {
    katex.render(tex, element, { displayMode: display, throwOnError: true })
  } catch {
    try {
      element.textContent = ''
      katex.render(tex, element, { displayMode: display, errorColor: ERROR_COLOR, strict: 'ignore', throwOnError: false })
    } catch {
      element.textContent = tex
    }
  }
}

/**
 * One validated `data-mx-maths` expression through KaTeX, the renderer the Markdown path already
 * uses (`lib/katex-memo.ts`): strict first, then lenient, with KaTeX's defaults (`trust: false`,
 * so `\href`, `\url`, `\includegraphics` and HTML extensions stay disabled). KaTeX builds the DOM
 * nodes itself (`katex.render`); no HTML string is parsed. If even the lenient pass throws, the
 * TeX shows as plain text. Colour inherits the bubble ink.
 */
export function MatrixRichMath({ display, tex }: { display: boolean; tex: string }) {
  const ref = useRef<HTMLSpanElement>(null)

  useLayoutEffect(() => {
    const element = ref.current

    if (!element) {
      return
    }

    if (katexModule) {
      renderKatex(katexModule, element, display, tex)

      return
    }

    element.textContent = tex
    let cancelled = false

    void loadKatex()
      .then(loaded => {
        if (!cancelled && ref.current === element) {
          renderKatex(loaded, element, display, tex)
        }
      })
      .catch(() => {})

    return () => {
      cancelled = true
    }
  }, [display, tex])

  return (
    <span
      className={display ? 'matrix-rich-math matrix-rich-math--display' : 'matrix-rich-math'}
      data-matrix-rich-math={display ? 'display' : 'inline'}
      dir="ltr"
      ref={ref}
    />
  )
}
