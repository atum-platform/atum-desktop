/** People's formatted bodies: iOS's bound, in UTF-8 bytes. */
export const MATRIX_RICH_PERSON_MAX_BYTES = 65_536

export const MATRIX_RICH_MAX_LIST_INDENT = 4

export type MatrixRichMode = 'person' | 'bot'
export type MatrixRichMark = 'strong' | 'em' | 'underline' | 'strike' | 'sup' | 'sub'
export type MatrixRichNode =
  | { kind: 'text'; text: string }
  | { kind: 'break' }
  | { kind: 'mark'; mark: MatrixRichMark; children: MatrixRichNode[] }
  | { kind: 'inline-code'; text: string }
  | { kind: 'link'; href: string; children: MatrixRichNode[] }
  | { kind: 'color'; color: string | null; background: string | null; children: MatrixRichNode[] }
  | { kind: 'spoiler'; children: MatrixRichNode[] }
  | { kind: 'paragraph'; children: MatrixRichNode[] }
  | { kind: 'block'; children: MatrixRichNode[] }
  | { kind: 'heading'; level: 1 | 2 | 3 | 4 | 5 | 6; children: MatrixRichNode[] }
  | { kind: 'quote'; children: MatrixRichNode[] }
  | { kind: 'code-block'; language: string | null; text: string }
  | { kind: 'list'; ordered: boolean; start: number; depth: number; items: MatrixRichNode[][] }
  | { kind: 'rule' }
  | { kind: 'table'; caption: MatrixRichNode[] | null; head: MatrixRichRow[]; body: MatrixRichRow[] }
  | { kind: 'details'; summary: MatrixRichNode[]; children: MatrixRichNode[] }
  | { kind: 'math'; display: boolean; tex: string }
export interface MatrixRichCell { header: boolean; children: MatrixRichNode[] }
export interface MatrixRichRow { cells: MatrixRichCell[] }
export interface MatrixRichDocument { nodes: MatrixRichNode[]; colors: boolean; spoilers: number }
export interface MatrixRichOptions {
  sourceBody?: string
  mode: MatrixRichMode
  resolveLink: (href: string) => string | null
}

const BARE_LINK = /\bhttps?:\/\/[^\s<>"'`\u00a0]+/giu
const TRAILING = /[.,;:!?'"»”’\]}>]$/u

function trimLink(value: string): string {
  while (TRAILING.test(value) || (value.endsWith(')') && (value.match(/\(/gu)?.length ?? 0) < (value.match(/\)/gu)?.length ?? 0))) {
    value = value.slice(0, -1)
  }

  return value
}

export function linkifyMatrixText(text: string, resolveLink: (href: string) => string | null): MatrixRichNode[] {
  const nodes: MatrixRichNode[] = []
  let cursor = 0

  for (const match of text.matchAll(BARE_LINK)) {
    const raw = trimLink(match[0])
    const href = /^https?:\/\//iu.test(raw) ? resolveLink(raw) : null

    if (!href || raw.length <= 'https://'.length) { continue }

    if (match.index > cursor) { nodes.push({ kind: 'text', text: text.slice(cursor, match.index) }) }
    nodes.push({ kind: 'link', href, children: [{ kind: 'text', text: raw }] })
    cursor = match.index + raw.length
  }

  if (cursor < text.length) { nodes.push({ kind: 'text', text: text.slice(cursor) }) }

  return nodes
}

export function matrixPlainDocument(body: string, resolveLink: (href: string) => string | null): MatrixRichDocument {
  return { nodes: linkifyMatrixText(body, resolveLink), colors: false, spoilers: 0 }
}

/** Shared by the headless message projection and the renderer. Keep this module parser-free. */
export function withinPersonHtmlLimit(html: string): boolean {
  // A UTF-16 unit is at most 3 UTF-8 bytes: skip the encode for anything clearly inside.
  return html.length * 3 <= MATRIX_RICH_PERSON_MAX_BYTES ||
    new TextEncoder().encode(html).length <= MATRIX_RICH_PERSON_MAX_BYTES
}
