import { type ComponentType, type ReactNode, useEffect, useMemo, useState } from 'react'

import { safeWebLink } from '@/lib/external-link'

import { MATRIX_MARKDOWN_HOST, openMatrixMarkdownLink } from '../markdown-host'

import { getLoadedParseMatrixHtml, loadParseMatrixHtml, type ParseMatrixHtmlFn } from './load-matrix-html'
import type { MatrixRichTextView as MatrixRichTextViewType } from './matrix-rich-text'

type RichTextViewComponent = ComponentType<Parameters<typeof MatrixRichTextViewType>[0]>

let loadedRichTextView: RichTextViewComponent | null = null
let loadingRichTextView: Promise<RichTextViewComponent> | null = null

function loadMatrixRichTextView(): Promise<RichTextViewComponent> {
  if (loadedRichTextView) {
    return Promise.resolve(loadedRichTextView)
  }

  if (!loadingRichTextView) {
    loadingRichTextView = import('./matrix-rich-text')
      .then(module => {
        loadedRichTextView = module.MatrixRichTextView

        return loadedRichTextView
      })
      .catch(error => {
        loadingRichTextView = null
        throw error
      })
  }

  return loadingRichTextView
}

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
  const [loaded, setLoaded] = useState<{ parseHtml: ParseMatrixHtmlFn; View: RichTextViewComponent } | null>(() => {
    const parseHtml = getLoadedParseMatrixHtml()

    return parseHtml && loadedRichTextView ? { parseHtml, View: loadedRichTextView } : null
  })

  useEffect(() => {
    if (loaded) {
      return
    }

    let active = true

    void Promise.all([loadParseMatrixHtml(), loadMatrixRichTextView()])
      .then(([parseHtml, View]) => {
        if (active) {
          setLoaded({ parseHtml, View })
        }
      })
      .catch(() => {})

    return () => {
      active = false
    }
  }, [loaded])

  const document = useMemo(
    () => (loaded ? loaded.parseHtml(formattedBody, { mode: 'person', resolveLink: resolvePersonLink, sourceBody }) : null),
    [formattedBody, loaded, sourceBody]
  )

  if (!document || !loaded) {
    return <>{fallback}</>
  }

  const View = loaded.View

  // Keyed by its source: an edit starts with its spoilers hidden and its sections closed again.
  return <View document={document} key={formattedBody} mode="person" onOpenLink={onOpenLink} />
}
