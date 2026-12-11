import './rich-text.css'

import {
  createElement,
  type KeyboardEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState
} from 'react'

import { cn } from '@/lib/utils'

import { MatrixRichCode } from './code'
import { MatrixRichMath } from './math'
import {
  MATRIX_RICH_MAX_LIST_INDENT,
  type MatrixRichDocument,
  type MatrixRichMode,
  type MatrixRichNode,
  type MatrixRichRow
} from './matrix-html'
import { matrixRichSpanColors, type MatrixRichSurface, measureMatrixRichSurface } from './surface'

interface RenderContext {
  /** People's and agents' messages draw code and maths with the Markdown path's renderers; a
   * Bot API message keeps the v1.4 A1 contract's plain, bubble-styled code. */
  mode: MatrixRichMode
  open: (url: string) => void
  surface: MatrixRichSurface | null
  /** Inside a spoiler nobody has revealed: words stay, nothing in it is a link yet. */
  hidden: boolean
  revealed: ReadonlySet<number>
  reveal: (id: number) => void
  next: { spoiler: number }
}

function render(nodes: readonly MatrixRichNode[], context: RenderContext, prefix: string): ReactNode[] {
  return nodes.map((node, index) => renderNode(node, context, `${prefix}.${index}`))
}

function renderRows(rows: readonly MatrixRichRow[], context: RenderContext, prefix: string, head: boolean) {
  return rows.map((row, rowIndex) => (
    <tr key={`${prefix}.${rowIndex}`}>
      {row.cells.map((cell, cellIndex) =>
        createElement(
          cell.header ? 'th' : 'td',
          {
            key: cellIndex,
            ...(cell.header ? { scope: head ? 'col' : 'row' } : {})
          },
          render(cell.children, context, `${prefix}.${rowIndex}.${cellIndex}`)
        )
      )}
    </tr>
  ))
}

function renderNode(node: MatrixRichNode, context: RenderContext, key: string): ReactNode {
  switch (node.kind) {
    case 'text':
      return node.text

    case 'break':
      return <br key={key} />
    case 'mark': {
      const tag = { strong: 'strong', em: 'em', underline: 'u', strike: 's', sup: 'sup', sub: 'sub' }[node.mark]

      return createElement(tag, { key, className: `matrix-rich-${node.mark}` }, render(node.children, context, key))
    }

    case 'inline-code':
      return (
        <code className="matrix-rich-code" dir="ltr" key={key}>
          {node.text}
        </code>
      )
    case 'link': {
      if (context.hidden) {
        return <span key={key}>{render(node.children, context, key)}</span>
      }

      const href = node.href

      return (
        <a
          className="matrix-rich-link"
          data-matrix-rich-link
          href={href}
          key={key}
          onClick={event => {
            event.preventDefault()
            event.stopPropagation()
            context.open(href)
          }}
          rel="noopener noreferrer"
          target="_blank"
        >
          {render(node.children, context, key)}
        </a>
      )
    }

    case 'color': {
      const drawn = matrixRichSpanColors(node, context.surface)

      const inner =
        drawn.background && context.surface
          ? { ...context, surface: { fill: drawn.background, ink: drawn.color ?? context.surface.ink } }
          : drawn.color && context.surface
            ? { ...context, surface: { ...context.surface, ink: drawn.color } }
            : context

      return (
        <span
          className={drawn.background ? 'matrix-rich-highlight' : undefined}
          data-matrix-rich-background={drawn.background ?? undefined}
          data-matrix-rich-color={drawn.color ?? undefined}
          key={key}
          style={drawn.color || drawn.background ? { color: drawn.color, backgroundColor: drawn.background } : undefined}
        >
          {render(node.children, inner, key)}
        </span>
      )
    }

    case 'spoiler': {
      const id = context.next.spoiler++
      const hidden = !context.revealed.has(id)

      if (!hidden) {
        return (
          <span className="matrix-rich-spoiler" data-matrix-rich-spoiler="revealed" key={key}>
            {render(node.children, context, key)}
          </span>
        )
      }

      // Its words stay in the tree for assistive technology, as Matrix clients do; sighted
      // readers see a solid bar until they click it or press Enter or Space on it.
      return (
        <span
          className="matrix-rich-spoiler"
          data-hidden
          data-matrix-rich-spoiler="hidden"
          key={key}
          onClick={event => {
            event.stopPropagation()
            context.reveal(id)
          }}
          onKeyDown={(event: KeyboardEvent) => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault()
              context.reveal(id)
            }
          }}
          role="button"
          tabIndex={0}
        >
          <span className="matrix-rich-spoiler-words">{render(node.children, { ...context, hidden: true }, key)}</span>
        </span>
      )
    }

    case 'paragraph':
      return (
        <p className="matrix-rich-p" dir="auto" key={key}>
          {render(node.children, context, key)}
        </p>
      )

    case 'block':
      return (
        <div className="matrix-rich-p" dir="auto" key={key}>
          {render(node.children, context, key)}
        </div>
      )

    case 'heading':
      return createElement(
        `h${node.level}`,
        { key, className: `matrix-rich-h matrix-rich-h${node.level}`, dir: 'auto' },
        render(node.children, context, key)
      )

    case 'quote':
      return (
        <blockquote className="matrix-rich-quote" dir="auto" key={key}>
          {render(node.children, context, key)}
        </blockquote>
      )

    case 'math':
      return <MatrixRichMath display={node.display} key={key} tex={node.tex} />

    case 'code-block':
      return context.mode === 'person' ? (
        <div className="matrix-rich-code-card" data-matrix-rich-language={node.language ?? undefined} dir="ltr" key={key}>
          <MatrixRichCode language={node.language} text={node.text} />
        </div>
      ) : (
        <div className="matrix-rich-pre" data-matrix-rich-language={node.language ?? undefined} dir="ltr" key={key}>
          {node.language && <div className="matrix-rich-pre-language">{node.language}</div>}
          <pre>
            <code>{node.text}</code>
          </pre>
        </div>
      )
    case 'list': {
      const items = node.items.map((item, index) => <li key={index}>{render(item, context, `${key}.${index}`)}</li>)
      const className = cn('matrix-rich-list', node.depth > MATRIX_RICH_MAX_LIST_INDENT && 'matrix-rich-list--flat')

      return node.ordered ? (
        <ol className={className} dir="auto" key={key} start={node.start}>
          {items}
        </ol>
      ) : (
        <ul className={className} dir="auto" key={key}>
          {items}
        </ul>
      )
    }

    case 'rule':
      return <hr className="matrix-rich-hr" key={key} />

    case 'table':
      return (
        <div className="matrix-rich-table" key={key}>
          <table>
            {node.caption && <caption>{render(node.caption, context, `${key}.caption`)}</caption>}
            {node.head.length > 0 && <thead>{renderRows(node.head, context, `${key}.head`, true)}</thead>}
            {node.body.length > 0 && <tbody>{renderRows(node.body, context, `${key}.body`, false)}</tbody>}
          </table>
        </div>
      )

    case 'details':
      // Closed until its reader opens it; a closed section's links are not reachable.
      return (
        <details className="matrix-rich-details" key={key}>
          <summary dir="auto">{render(node.summary, context, `${key}.summary`)}</summary>
          <div className="matrix-rich-details-body">{render(node.children, context, `${key}.body`)}</div>
        </details>
      )
  }
}

function sameSurface(a: MatrixRichSurface | null, b: MatrixRichSurface | null): boolean {
  return a === b || (a !== null && b !== null && a.fill === b.fill && a.ink === b.ink)
}

/**
 * The surface under this text, measured only when the message declares colours, again on every
 * render and whenever the window's theme or appearance changes.
 */
function useMeasuredSurface(enabled: boolean) {
  const ref = useRef<HTMLDivElement>(null)
  const [surface, setSurface] = useState<MatrixRichSurface | null>(null)

  const measure = useCallback(() => {
    const next = enabled ? measureMatrixRichSurface(ref.current) : null

    setSurface(previous => (sameSurface(previous, next) ? previous : next))
  }, [enabled])

  useLayoutEffect(measure)

  useEffect(() => {
    if (!enabled || typeof window === 'undefined') {
      return
    }

    const observer = typeof MutationObserver === 'function' ? new MutationObserver(measure) : null
    observer?.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'style', 'data-theme'] })
    const scheme = window.matchMedia?.('(prefers-color-scheme: dark)')
    scheme?.addEventListener?.('change', measure)

    return () => {
      observer?.disconnect()
      scheme?.removeEventListener?.('change', measure)
    }
  }, [enabled, measure])

  return { ref, surface }
}

/**
 * Draws one typed rich-text document (matrix-html.ts). Links open through `onOpenLink`, which
 * validates again before anything leaves the window. Spoilers and closed sections start hidden;
 * the caller keys this component by its source, so an edit starts hidden again too.
 */
export function MatrixRichTextView({
  className,
  document,
  mode,
  onOpenLink
}: {
  className?: string
  document: MatrixRichDocument
  mode: MatrixRichMode
  onOpenLink: (url: string) => void
}) {
  const { ref, surface } = useMeasuredSurface(document.colors)
  const [revealed, setRevealed] = useState<ReadonlySet<number>>(() => new Set())

  const reveal = useCallback((id: number) => {
    setRevealed(previous => (previous.has(id) ? previous : new Set([...previous, id])))
  }, [])

  const context: RenderContext = { mode, open: onOpenLink, surface, hidden: false, revealed, reveal, next: { spoiler: 0 } }

  return (
    <div
      className={cn('matrix-rich-text', className)}
      data-matrix-bot-api-text={mode === 'bot' ? '' : undefined}
      data-matrix-rich-text={mode}
      ref={ref}
    >
      {render(document.nodes, context, 'n')}
    </div>
  )
}
