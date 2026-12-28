import { cloneElement, createElement, Fragment, isValidElement, type ReactNode } from 'react'

export { detectEmbed, type EmbedDescriptor, isEmbeddableUrl } from './providers'

export type AlertType = 'caution' | 'important' | 'note' | 'tip' | 'warning'

const MARKER_RE = /^\s*\[!(note|tip|important|warning|caution)\]\s*\n?/i

function firstText(node: ReactNode): string {
  if (typeof node === 'string') {
    return node
  }

  if (typeof node === 'number') {
    return String(node)
  }

  if (Array.isArray(node)) {
    for (const child of node) {
      const text = firstText(child)

      if (text.trim()) {
        return text
      }
    }

    return ''
  }

  if (isValidElement(node)) {
    return firstText((node.props as { children?: ReactNode }).children)
  }

  return ''
}

function stripMarker(node: ReactNode, state: { done: boolean }): ReactNode {
  if (state.done) {
    return node
  }

  if (typeof node === 'string') {
    const replaced = node.replace(MARKER_RE, '')

    if (replaced !== node) {
      state.done = true

      return replaced
    }

    return node
  }

  if (Array.isArray(node)) {
    return node.map((child, index) => createElement(Fragment, { key: index }, stripMarker(child, state)))
  }

  if (isValidElement(node)) {
    const children = (node.props as { children?: ReactNode }).children

    if (children == null) {
      return node
    }

    return cloneElement(node, undefined, stripMarker(children, state))
  }

  return node
}

/**
 * Detect a GitHub-style alert blockquote (`> [!NOTE]`). Returns the alert kind
 * and the body with the marker stripped, or null for a plain blockquote.
 */
export function extractAlert(children: ReactNode): { body: ReactNode; type: AlertType } | null {
  const match = firstText(children).match(MARKER_RE)

  if (!match) {
    return null
  }

  return { body: stripMarker(children, { done: false }), type: match[1]!.toLowerCase() as AlertType }
}

const RICH_LANGUAGES = new Set(['mermaid', 'svg'])

export function isRichFenceLanguage(language: string | undefined): boolean {
  return Boolean(language && RICH_LANGUAGES.has(language.toLowerCase()))
}
