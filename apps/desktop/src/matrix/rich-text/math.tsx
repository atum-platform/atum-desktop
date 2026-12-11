import katex from 'katex'
import { useLayoutEffect, useRef } from 'react'

/** Lenient KaTeX errors are painted in the ink around them, as the Markdown path paints them. */
const ERROR_COLOR = 'currentColor'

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
