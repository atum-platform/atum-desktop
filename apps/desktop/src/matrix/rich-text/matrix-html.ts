/**
 * One typed reader for Matrix `org.matrix.custom.html`, shared by people's messages and a catalog
 * bot's Bot API text (atum-platform `spec/bot-api/v1.4` A1, the `html_full` subset; iOS 1.0.16
 * `AtumRichText/MatrixHTML.swift` for the degradation rules). The HTML is parsed by an inert
 * `DOMParser` document (no script runs, nothing is fetched) and walked into the closed node set
 * below; React draws only these nodes, never `innerHTML`.
 *
 * Degradation is per element: an unsupported element keeps its text (a block-level one starts a
 * new paragraph), a few carry no text at all (`mx-reply`, `script`, `style`, …), an invalid
 * attribute is ignored and an unsafe link keeps its words, inert. Only the bounds below, a parse
 * failure or nothing visible send the whole message back to its plain `body`.
 */

import remarkMath from 'remark-math'
import remarkParse from 'remark-parse'
import { unified } from 'unified'
import { visitParents } from 'unist-util-visit-parents'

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

export interface MatrixRichCell {
  header: boolean
  children: MatrixRichNode[]
}

export interface MatrixRichRow {
  cells: MatrixRichCell[]
}

export interface MatrixRichDocument {
  nodes: MatrixRichNode[]
  /** Any `data-mx-color` / `data-mx-bg-color` survived: the renderer measures its surface. */
  colors: boolean
  /** Any spoiler: its reveal state belongs to this exact document. */
  spoilers: number
}

/** People's formatted bodies: iOS's bound, in UTF-8 bytes. */
export const MATRIX_RICH_PERSON_MAX_BYTES = 65_536
/** A Bot API formatted body: the platform's 16,384 UTF-16 units. */
export const MATRIX_RICH_BOT_MAX_UTF16 = 16_384
export const MATRIX_RICH_MAX_TAGS = 8_192
export const MATRIX_RICH_MAX_ELEMENTS = 4_096
export const MATRIX_RICH_MAX_DEPTH = 48
/** Lists indent at most this deep; deeper lists keep their markers at this indent. */
export const MATRIX_RICH_MAX_LIST_INDENT = 4
export const MATRIX_RICH_MAX_COLUMNS = 12
/** The longest TeX one `data-mx-maths` may carry before it shows as its text instead. */
export const MATRIX_RICH_MAX_MATH_UTF16 = 4_096
const MAX_ORDERED_START = 999_999
const MAX_IMAGE_ALT = 256

const COLOR = /^#[0-9a-f]{6}$/iu
const LANGUAGE = /^language-([A-Za-z0-9_+#.-]{1,32})$/u

/** Gone with everything inside them: reply fallbacks, executable or embedded content, metadata. */
const DROPPED = new Set([
  'mx-reply',
  'script',
  'style',
  'template',
  'head',
  'title',
  'iframe',
  'object',
  'embed',
  'noscript',
  'svg',
  'math',
  'link',
  'meta',
  'base',
  'audio',
  'video',
  'source',
  'track',
  'canvas',
  'input',
  'select',
  'textarea',
  'button'
])

/** Unknown containers that still mean "a new paragraph": the tag goes, its text stays. */
const PARAGRAPHISH = new Set([
  'div',
  'section',
  'article',
  'header',
  'footer',
  'main',
  'nav',
  'aside',
  'figure',
  'figcaption',
  'address',
  'dl',
  'dt',
  'dd',
  'center',
  'hgroup',
  'fieldset',
  'legend',
  'form',
  'caption',
  'summary',
  'li',
  'body'
])

const BLOCK_KINDS = new Set<MatrixRichNode['kind']>([
  'paragraph',
  'block',
  'heading',
  'quote',
  'code-block',
  'list',
  'rule',
  'table',
  'details'
])

/** Elements whose whitespace-only text carries no meaning (as the platform drops it). */
const CONTAINERS = new Set(['ul', 'ol', 'table', 'thead', 'tbody', 'tfoot', 'tr'])

export interface MatrixRichOptions {
  sourceBody?: string
  mode: MatrixRichMode
  /** The one link policy: a safe target, or null to keep the words inert. */
  resolveLink: (href: string) => string | null
}

export function isMatrixRichBlock(node: MatrixRichNode): boolean {
  return BLOCK_KINDS.has(node.kind)
}

class Bounded extends Error {}

function withinSize(html: string, mode: MatrixRichMode): boolean {
  if (mode === 'bot') {
    return html.length <= MATRIX_RICH_BOT_MAX_UTF16
  }

  // A UTF-16 unit is at most 3 UTF-8 bytes: skip the encode for anything clearly inside.
  return html.length * 3 <= MATRIX_RICH_PERSON_MAX_BYTES ||
    new TextEncoder().encode(html).length <= MATRIX_RICH_PERSON_MAX_BYTES
}

/** A cheap tag count before the tree parser; markup inside comments does not count. */
function withinTagScan(html: string): boolean {
  const scanned = html.replace(/<!--[\s\S]*?(?:-->|$)/gu, '')

  return (scanned.match(/<[A-Za-z]/gu)?.length ?? 0) <= MATRIX_RICH_MAX_TAGS
}

/** Bare `http(s)://` links in ordinary text, with sentence punctuation left outside. */
const BARE_LINK = /\bhttps?:\/\/[^\s<>"'`\u00a0]+/giu
const TRAILING = /[.,;:!?'"»”’\]}>]$/u

function trimLink(candidate: string): string {
  let value = candidate

  for (;;) {
    if (TRAILING.test(value)) {
      value = value.slice(0, -1)

      continue
    }

    if (value.endsWith(')') && (value.match(/\(/gu)?.length ?? 0) < (value.match(/\)/gu)?.length ?? 0)) {
      value = value.slice(0, -1)

      continue
    }

    return value
  }
}

/**
 * Text with its bare web links as link nodes (the platform's Telegram semantics, and iOS's: a
 * visible `http(s)://` address is a link). Only http(s) addresses the policy admits become links;
 * `mailto:` and anything else stay words.
 */
export function linkifyMatrixText(text: string, resolveLink: (href: string) => string | null): MatrixRichNode[] {
  const nodes: MatrixRichNode[] = []
  let cursor = 0

  for (const match of text.matchAll(BARE_LINK)) {
    const start = match.index
    const raw = trimLink(match[0])
    const href = /^https?:\/\//iu.test(raw) ? resolveLink(raw) : null

    if (!href || raw.length <= 'https://'.length) {
      continue
    }

    if (start > cursor) {
      nodes.push({ kind: 'text', text: text.slice(cursor, start) })
    }

    nodes.push({ kind: 'link', href, children: [{ kind: 'text', text: raw }] })
    cursor = start + raw.length
  }

  if (cursor < text.length) {
    nodes.push({ kind: 'text', text: text.slice(cursor) })
  }

  return nodes
}

interface Walk {
  sourceLiterals?: { code: Map<string, string[]>; equations: string[] }
  options: MatrixRichOptions
  elements: number
  colors: boolean
  spoilers: number
}

interface Context {
  depth: number
  listDepth: number
  inLink: boolean
}

function isElement(node: Node): node is Element {
  return node.nodeType === 1
}

function isText(node: Node): node is Text {
  return node.nodeType === 3
}

function tagOf(element: Element): string {
  return element.localName.toLowerCase()
}

function blockElement(node: Node | null): boolean {
  if (!node || !isElement(node)) {
    return false
  }

  const tag = tagOf(node)

  return (
    PARAGRAPHISH.has(tag) ||
    CONTAINERS.has(tag) ||
    ['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote', 'pre', 'hr', 'details', 'li'].includes(tag)
  )
}

function brElement(node: Node | null): boolean {
  return Boolean(node && isElement(node) && tagOf(node) === 'br')
}

/** Meaningful siblings only: comments and dropped elements do not separate text from a block. */
function previousSibling(node: Node): Node | null {
  let sibling = node.previousSibling

  while (sibling && !isText(sibling) && !(isElement(sibling) && !DROPPED.has(tagOf(sibling)))) {
    sibling = sibling.previousSibling
  }

  return sibling
}

function nextSibling(node: Node): Node | null {
  let sibling = node.nextSibling

  while (sibling && !isText(sibling) && !(isElement(sibling) && !DROPPED.has(tagOf(sibling)))) {
    sibling = sibling.nextSibling
  }

  return sibling
}

/**
 * The text a message keeps around blocks: Telegram's newlines are line breaks (the renderer keeps
 * them), but a newline that only separates a block from its neighbour, or follows a `<br>`, is
 * source formatting and goes, so `<p>a</p>\n<p>b</p>` is two paragraphs, not a blank line.
 */
function textValue(node: Text, parentTag: string): string | null {
  let value = node.data

  if (CONTAINERS.has(parentTag) && /^\s*$/u.test(value)) {
    return null
  }

  const previous = previousSibling(node)
  const next = nextSibling(node)
  const parentBlock = blockElement(node.parentNode)
  const afterBlock = blockElement(previous) || (previous === null && parentBlock)
  const beforeBlock = blockElement(next) || (next === null && parentBlock)

  if (/^\s*$/u.test(value) && (afterBlock || beforeBlock)) {
    return null
  }

  if (afterBlock || brElement(previous)) {
    value = value.replace(/^\r?\n/u, '')
  }

  if (beforeBlock) {
    value = value.replace(/\r?\n$/u, '')
  }

  return value.length > 0 ? value : null
}

function color(value: string | null): string | null {
  return value !== null && COLOR.test(value.trim()) ? value.trim().toUpperCase() : null
}

function orderedStart(value: string | null): number {
  if (value === null || !/^-?\d{1,9}$/u.test(value.trim())) {
    return 1
  }

  return Math.min(MAX_ORDERED_START, Math.max(0, Number(value.trim())))
}

function codeLanguage(pre: Element): string | null {
  const children = [...pre.childNodes].filter(node => isElement(node) || (isText(node) && node.data.trim() !== ''))
  const only = children.length === 1 && isElement(children[0]!) ? children[0] : undefined

  if (!only || tagOf(only) !== 'code') {
    return null
  }

  for (const token of (only.getAttribute('class') ?? '').split(/\s+/u)) {
    const match = LANGUAGE.exec(token)

    if (match) {
      return match[1]!
    }
  }

  return null
}

// Legacy producers interpreted dollar pairs even in code. Compare the recovered
// delimiters to actual Markdown code nodes to retain spaces the producer trimmed.
// Markdown is only a source of literal strings here; it never renders the message.
function codeKey(kind: string, value: string): string {
  return kind + ':' + value.replace(/(\$\$|\$)([^\n$]+?)\1/gu, (_, delimiter: string, content: string) =>
    delimiter + content.trim() + delimiter)
}

// Read literal source nodes only; none of the Markdown tree is rendered.
function sourceLiterals(walk: Walk, source: string) {
  if (walk.sourceLiterals) {return walk.sourceLiterals}
  const code = new Map<string, string[]>()
  const equations: string[] = []
  try {
    visitParents(unified().use(remarkParse).use(remarkMath).parse(source), node => {
      if (node.type === 'code' || node.type === 'inlineCode') {
        const key = codeKey(node.type, node.value)
        const matches = code.get(key)
        if (matches) {matches.push(node.value)}
        else {code.set(key, [node.value])}
      } else if (node.type === 'math') {
        const tex = boundedTex(node.value.replace(/\r\n?/gu, '\n'))
        if (tex) {equations.push(tex)}
      }
    })
  } catch {
    code.clear()
    equations.length = 0
  }
  walk.sourceLiterals = { code, equations }
  return walk.sourceLiterals
}

function originalCode(element: Element, walk: Walk, value: string): string {
  const source = walk.options.sourceBody
  if (walk.options.mode !== 'person' || !source || !withinSize(source, 'person') ||
      !element.querySelector('[data-mx-maths]')) {return value}
  const kind = tagOf(element) === 'pre' ? 'code' : 'inlineCode'
  return sourceLiterals(walk, source).code.get(kind + ':' + value)?.shift() ?? value
}

/** Everything a subtree says as text, `<br>` as a newline (code, inline code). */
function plainText(node: Node, walk: Walk, depth: number): string {
  if (isText(node)) {
    return node.data
  }

  if (!isElement(node)) {
    return ''
  }

  count(walk, depth)
  const tag = tagOf(node)

  if (DROPPED.has(tag)) {
    return ''
  }

  const tex = mathTex(node, walk)
  const emptyCodeLiteral = walk.options.mode === 'person' && (tag === 'div' || tag === 'span') &&
    node.getAttribute('data-mx-maths') === '' && node.textContent === ''
  if (tex !== null || emptyCodeLiteral) {
    const delimiter = tag === 'div' ? '$$' : '$'
    return delimiter + (tex ?? '') + delimiter
  }

  if (tag === 'br') {
    return '\n'
  }

  return [...node.childNodes].map(child => plainText(child, walk, depth + 1)).join('')
}

function count(walk: Walk, depth: number) {
  walk.elements += 1

  if (walk.elements > MATRIX_RICH_MAX_ELEMENTS || depth > MATRIX_RICH_MAX_DEPTH) {
    throw new Bounded()
  }
}

function children(element: Element, walk: Walk, context: Context): MatrixRichNode[] {
  const nodes: MatrixRichNode[] = []
  const tag = tagOf(element)

  for (const child of element.childNodes) {
    if (isText(child)) {
      const value = textValue(child, tag)

      if (value !== null) {
        nodes.push(
          ...(context.inLink ? [{ kind: 'text' as const, text: value }] : linkifyMatrixText(value, walk.options.resolveLink))
        )
      }

      continue
    }

    if (isElement(child)) {
      nodes.push(...convert(child, walk, { ...context, depth: context.depth + 1 }).filter(node => !emptyBlock(node)))
    }
  }

  // Legacy display equations consist of delimiter-only lines separated by <br>.
  // Recover just that group of siblings, preserving links, spoilers and code around it.
  const source = walk.options.sourceBody
  if (walk.options.mode === 'person' && (tag === 'body' || tag === 'p' || tag === 'div') &&
      source && nodes.some(node => node.kind === 'text' && node.text.trim() === '$$') && withinSize(source, 'person')) {
    let start = -1
    for (let i = 0; i < nodes.length; i++) {
      const node = nodes[i]!
      if (node.kind === 'text' && node.text.trim() === '$$') {
        if (start >= 0 && nodes[i - 1]?.kind === 'break') {
          const tex = nodes.slice(start + 2, i - 1).map(part => part.kind === 'text' ? part.text : '\n').join('')
          // The legacy HTML converter can collapse a TeX row separator. Match its
          // projection, then consume the original once, in message order.
          const equations = sourceLiterals(walk, source).equations
          const match = equations.findIndex(original => original === tex || original.replace(/\\\\/gu, '\\') === tex)
          if (match >= 0) {
            const original = equations.splice(match, 1)[0]!
            nodes.splice(start, i - start + 1, { kind: 'math', display: true, tex: original })
            i = start
          }
          start = -1
        } else {
          start = nodes[i + 1]?.kind === 'break' ? i : -1
        }
      } else if (node.kind !== 'text' && node.kind !== 'break') {
        start = -1
      }
    }
  }
  return nodes
}

/** Inside a table cell blocks become lines: a cell holds text, never structure. */
function flatten(nodes: MatrixRichNode[]): MatrixRichNode[] {
  const out: MatrixRichNode[] = []

  const line = () => {
    if (out.length > 0 && out.at(-1)?.kind !== 'break') {
      out.push({ kind: 'break' })
    }
  }

  for (const node of nodes) {
    switch (node.kind) {
      case 'paragraph':

      case 'block':

      case 'heading':

      case 'quote':
        line()
        out.push(...flatten(node.children))
        line()

        break

      case 'details':
        line()
        out.push(...flatten(node.summary))
        line()
        out.push(...flatten(node.children))
        line()

        break

      case 'list':
        line()

        for (const item of node.items) {
          out.push(...flatten(item))
          line()
        }

        break

      case 'code-block':
        out.push({ kind: 'inline-code', text: node.text })

        break

      case 'math':
        out.push({ ...node, display: false })

        break

      case 'rule':
        line()

        break

      case 'table':
        line()

        for (const row of [...node.head, ...node.body]) {
          row.cells.forEach((cell, index) => {
            if (index > 0) {
              out.push({ kind: 'text', text: ' ' })
            }

            out.push(...flatten(cell.children))
          })
          line()
        }

        break

      case 'mark':

      case 'link':

      case 'color':

      case 'spoiler':
        out.push({ ...node, children: flatten(node.children) })

        break

      default:
        out.push(node)
    }
  }

  while (out.at(-1)?.kind === 'break') {
    out.pop()
  }

  while (out[0]?.kind === 'break') {
    out.shift()
  }

  return out
}

function table(element: Element, walk: Walk, context: Context): MatrixRichNode {
  let caption: MatrixRichNode[] | null = null
  const head: MatrixRichRow[] = []
  const body: MatrixRichRow[] = []

  const row = (tr: Element, depth: number): MatrixRichRow | null => {
    count(walk, depth)
    const cells: MatrixRichCell[] = []

    for (const cell of tr.children) {
      const tag = tagOf(cell)

      if (tag !== 'td' && tag !== 'th') {
        continue
      }

      count(walk, depth + 1)
      cells.push({ header: tag === 'th', children: flatten(children(cell, walk, { ...context, depth: depth + 1 })) })
    }

    if (cells.length > MATRIX_RICH_MAX_COLUMNS) {
      const last = cells[MATRIX_RICH_MAX_COLUMNS - 1]!
      const extra = cells.splice(MATRIX_RICH_MAX_COLUMNS)

      for (const cell of extra) {
        last.children.push({ kind: 'text', text: ' ' }, ...cell.children)
      }
    }

    return cells.length > 0 ? { cells } : null
  }

  for (const child of element.children) {
    const tag = tagOf(child)
    const depth = context.depth + 1

    if (tag === 'caption' && caption === null) {
      count(walk, depth)
      caption = flatten(children(child, walk, { ...context, depth }))
    } else if (tag === 'tr') {
      const parsed = row(child, depth)

      if (parsed) {
        body.push(parsed)
      }
    } else if (tag === 'thead' || tag === 'tbody' || tag === 'tfoot') {
      count(walk, depth)

      for (const tr of child.children) {
        if (tagOf(tr) !== 'tr') {
          continue
        }

        const parsed = row(tr, depth + 1)

        if (parsed) {
          ;(tag === 'thead' ? head : body).push(parsed)
        }
      }
    }
  }

  // No `thead`: a first row of only header cells is the header.
  if (head.length === 0 && body[0]?.cells.every(cell => cell.header)) {
    head.push(body.shift()!)
  }

  return { kind: 'table', caption: caption && caption.length > 0 ? caption : null, head, body }
}

function list(element: Element, walk: Walk, context: Context): MatrixRichNode {
  const ordered = tagOf(element) === 'ol'
  const depth = context.listDepth + 1
  const items: MatrixRichNode[][] = []

  for (const child of element.childNodes) {
    if (isText(child)) {
      const value = textValue(child, tagOf(element))

      if (value !== null) {
        ;(items.at(-1) ?? (items[items.length] = [])).push(...linkifyMatrixText(value, walk.options.resolveLink))
      }

      continue
    }

    if (!isElement(child)) {
      continue
    }

    if (tagOf(child) === 'li') {
      count(walk, context.depth + 1)
      items.push(children(child, walk, { ...context, depth: context.depth + 1, listDepth: depth }))
    } else {
      // Anything but an item belongs to the item before it (or starts one).
      const converted = convert(child, walk, { ...context, depth: context.depth + 1, listDepth: depth })

      ;(items.at(-1) ?? (items[items.length] = [])).push(...converted)
    }
  }

  return {
    kind: 'list',
    ordered,
    start: ordered ? orderedStart(element.getAttribute('start')) : 1,
    depth,
    items: items.filter(item => item.length > 0)
  }
}

/**
 * Matrix's maths extension (`data-mx-maths` on `span` for inline and `div` for display, as the
 * Atum agent adapter and Element send it): the attribute's TeX, bounded and free of control
 * characters other than line breaks and tabs, or null so the element keeps its fallback text.
 * People's and agents' messages only: the Bot API subset (v1.4 A1) deliberately omits it.
 */
function mathTex(element: Element, walk: Walk): string | null {
  const tag = tagOf(element)
  const raw = element.getAttribute('data-mx-maths')

  if (walk.options.mode !== 'person' || (tag !== 'span' && tag !== 'div') || raw === null) {
    return null
  }

  return boundedTex(raw)
}

function boundedTex(raw: string): string | null {
  const tex = raw.trim()

  // eslint-disable-next-line no-control-regex
  return tex.length > 0 && tex.length <= MATRIX_RICH_MAX_MATH_UTF16 && !/[\u0000-\u0008\u000b-\u001f\u007f]/u.test(tex)
    ? tex
    : null
}

/** A paragraph or block with nothing in it (e.g. what `<p><div>…</div></p>` leaves behind). */
function emptyBlock(node: MatrixRichNode): boolean {
  return (node.kind === 'paragraph' || node.kind === 'block') && node.children.length === 0
}

function convert(element: Element, walk: Walk, context: Context): MatrixRichNode[] {
  count(walk, context.depth)
  const tag = tagOf(element)

  if (DROPPED.has(tag)) {
    return []
  }

  const tex = mathTex(element, walk)

  if (tex !== null) {
    return [{ kind: 'math', display: tag === 'div', tex }]
  }

  const inner = () => children(element, walk, context)

  switch (tag) {
    case 'br':
      return [{ kind: 'break' }]

    case 'hr':
      return [{ kind: 'rule' }]

    case 'b':

    case 'strong':
      return [{ kind: 'mark', mark: 'strong', children: inner() }]

    case 'i':

    case 'em':
      return [{ kind: 'mark', mark: 'em', children: inner() }]

    case 'u':

    case 'ins':
      return [{ kind: 'mark', mark: 'underline', children: inner() }]

    case 's':

    case 'del':

    case 'strike':
      return [{ kind: 'mark', mark: 'strike', children: inner() }]

    case 'sup':
      return [{ kind: 'mark', mark: 'sup', children: inner() }]

    case 'sub':
      return [{ kind: 'mark', mark: 'sub', children: inner() }]

    case 'code':
      return [{ kind: 'inline-code', text: originalCode(element, walk, plainText(element, walk, context.depth).replace(/^\n+|\n+$/gu, '')) }]

    case 'pre':
      return [
        {
          kind: 'code-block',
          language: codeLanguage(element),
          text: originalCode(element, walk, plainText(element, walk, context.depth).replace(/\n$/u, ''))
        }
      ]

    case 'p':
      return [{ kind: 'paragraph', children: inner() }]

    case 'h1':

    case 'h2':

    case 'h3':

    case 'h4':

    case 'h5':

    case 'h6':
      return [{ kind: 'heading', level: Number(tag[1]) as 1 | 2 | 3 | 4 | 5 | 6, children: inner() }]

    case 'blockquote':
      return [{ kind: 'quote', children: inner() }]

    case 'ul':

    case 'ol':
      return [list(element, walk, context)]

    case 'table':
      return [table(element, walk, context)]
    case 'details': {
      const summary = [...element.children].find(child => tagOf(child) === 'summary')
      const rest: MatrixRichNode[] = []

      for (const child of element.childNodes) {
        if (child === summary) {
          continue
        }

        if (isText(child)) {
          const value = textValue(child, tag)

          if (value !== null) {
            rest.push(...linkifyMatrixText(value, walk.options.resolveLink))
          }
        } else if (isElement(child)) {
          rest.push(...convert(child, walk, { ...context, depth: context.depth + 1 }))
        }
      }

      if (!summary) {
        // No summary: nothing to open it with, so its content shows.
        return [{ kind: 'block', children: rest }]
      }

      count(walk, context.depth + 1)
      const label = children(summary, walk, { ...context, depth: context.depth + 1 })

      return [{ kind: 'details', summary: label, children: rest }]
    }

    case 'a': {
      const raw = element.getAttribute('href')
      const href = raw === null || context.inLink ? null : walk.options.resolveLink(raw.trim())
      const label = children(element, walk, { ...context, inLink: true })

      return href ? [{ kind: 'link', href, children: label }] : label
    }

    case 'span':
    case 'font': {
      const label = inner()

      const spoiler = tag === 'span' &&
        (element.hasAttribute('data-mx-spoiler') || (element.getAttribute('class') ?? '').split(/\s+/u).includes('tg-spoiler'))

      const foreground = color(element.getAttribute('data-mx-color')) ??
        (tag === 'font' ? color(element.getAttribute('color')) : null)

      const background = color(element.getAttribute('data-mx-bg-color'))
      let nodes: MatrixRichNode[] = label

      if (foreground || background) {
        walk.colors = true
        nodes = [{ kind: 'color', color: foreground, background, children: nodes }]
      }

      if (spoiler) {
        walk.spoilers += 1
        nodes = [{ kind: 'spoiler', children: nodes }]
      }

      return nodes
    }

    case 'img': {
      const alt = (element.getAttribute('alt') ?? '').trim()

      return alt ? [{ kind: 'text', text: alt.slice(0, MAX_IMAGE_ALT) }] : []
    }

    default:
      return PARAGRAPHISH.has(tag) ? [{ kind: 'block', children: inner() }] : inner()
  }
}

function visible(nodes: MatrixRichNode[]): boolean {
  return nodes.some(node => {
    switch (node.kind) {
      case 'text':

      case 'inline-code':

      case 'code-block':
        return node.text.trim().length > 0

      case 'math':
        return true

      case 'break':

      case 'rule':
        return false

      case 'list':
        return node.items.some(visible)

      case 'table':
        return [...(node.caption ? [node.caption] : []), ...[...node.head, ...node.body].flatMap(row => row.cells.map(cell => cell.children))].some(visible)

      case 'details':
        return visible(node.summary) || visible(node.children)

      default:
        return visible(node.children)
    }
  })
}

/**
 * The typed document of one formatted body, or null when its plain `body` must show instead
 * (too large, too many tags or elements, nested too deep, unparseable or nothing visible).
 */
export function parseMatrixHtml(html: string, options: MatrixRichOptions): MatrixRichDocument | null {
  if (typeof html !== 'string' || html.trim() === '' || !withinSize(html, options.mode) || !withinTagScan(html)) {
    return null
  }

  try {
    const parsed = new DOMParser().parseFromString(html, 'text/html')
    const walk: Walk = { options, elements: 0, colors: false, spoilers: 0 }
    const nodes = children(parsed.body, walk, { depth: 1, listDepth: 0, inLink: false })

    return visible(nodes) ? { nodes, colors: walk.colors, spoilers: walk.spoilers } : null
  } catch {
    return null
  }
}

/** The plain body with its bare web links, for a bot message that sent no formatting. */
export function matrixPlainDocument(body: string, resolveLink: (href: string) => string | null): MatrixRichDocument {
  return { nodes: linkifyMatrixText(body, resolveLink), colors: false, spoilers: 0 }
}
