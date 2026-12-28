import { type ReactNode, useEffect, useMemo, useState } from 'react'

import { safeWebLink } from '@/lib/external-link'

import { MATRIX_MARKDOWN_HOST, openMatrixMarkdownLink } from '../markdown-host'

import { getLoadedParseMatrixHtml, loadParseMatrixHtml, type ParseMatrixHtmlFn } from './load-matrix-html'
import { MatrixRichTextView } from './matrix-rich-text'

/**
 * A link in a person's Matrix HTML follows the same policy as their Markdown (markdown-host.ts):
 * a web address without credentials, or one of Atum's own message and board links. Everything
 * else (`javascript:`, `data:`, `mxc:`, `mailto:`, relative paths) keeps its words, inert.
 */
export function resolvePersonLink(href: string): string | null {
  if (href.length === 0 || href.length > 4_096) {
    return null
  }

  return MATRIX_MARKDOWN_HOST.resolveLink?.(href) ?? safeWebLink(href)
}

/** A person's link opens as their Markdown links do: Atum's own targets in place, the web in Atum's browser. */
function openPersonLink(url: string): void {
  void openMatrixMarkdownLink(url).catch(() => {})
}

/**
 * A person's `org.matrix.custom.html` message (one formatted in Element, a bridge or a phone):
 * drawn through the typed renderer, or `fallback` (their plain `body`, as today) whenever the
 * HTML is out of bounds, unparseable or shows nothing.
 */
export function MatrixPersonRichText({
  fallback,
  sourceBody,
  formattedBody,
  onOpenLink = openPersonLink
}: {
  fallback: ReactNode
  sourceBody?: string
  formattedBody: string
  onOpenLink?: (url: string) => void
}) {
  const [parseHtml, setParseHtml] = useState<ParseMatrixHtmlFn | null>(() => getLoadedParseMatrixHtml())

  useEffect(() => {
    if (parseHtml) {
      return
    }

    let active = true

    void loadParseMatrixHtml()
      .then(fn => {
        if (active) {
          setParseHtml(() => fn)
        }
      })
      .catch(() => {})

    return () => {
      active = false
    }
  }, [parseHtml])

  const document = useMemo(
    () => (parseHtml ? parseHtml(formattedBody, { mode: 'person', resolveLink: resolvePersonLink, sourceBody }) : null),
    [formattedBody, parseHtml, sourceBody]
  )

  if (!document) {
    return <>{fallback}</>
  }

  // Keyed by its source: an edit starts with its spoilers hidden and its sections closed again.
  return <MatrixRichTextView document={document} key={formattedBody} mode="person" onOpenLink={onOpenLink} />
}
