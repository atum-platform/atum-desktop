/**
 * Typed reader for Matrix `org.matrix.custom.html` (spec/bot-api/v1.4 A1 `html_full` subset &
 * people/agent messages). `DOMPurify` sanitizes into an inert DOM body with the Matrix allowlist
 * (`ALLOWED_TAGS`, `ALLOWED_ATTR`, `FORBID_TAGS`/`FORBID_CONTENTS` for `mx-reply` & embedded/script
 * tags), and a thin mapper produces the closed React AST (never `innerHTML`).
 */

import DOMPurify, { type Config as PurifyConfig } from 'dompurify'
import remarkMath from 'remark-math'
import remarkParse from 'remark-parse'
import { unified } from 'unified'
import { visitParents } from 'unist-util-visit-parents'

import { withinPersonHtmlLimit } from './limits'

export { MATRIX_RICH_PERSON_MAX_BYTES } from './limits'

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

export const MATRIX_RICH_BOT_MAX_UTF16 = 16_384
export const MATRIX_RICH_MAX_TAGS = 8_192
export const MATRIX_RICH_MAX_ELEMENTS = 4_096
export const MATRIX_RICH_MAX_DEPTH = 48
export const MATRIX_RICH_MAX_LIST_INDENT = 4
export const MATRIX_RICH_MAX_COLUMNS = 12
export const MATRIX_RICH_MAX_MATH_UTF16 = 4_096

const MAX_ORDERED_START = 999_999
const MAX_IMAGE_ALT = 256
const COLOR = /^#[0-9a-f]{6}$/iu
const LANGUAGE = /^language-([A-Za-z0-9_+#.-]{1,32})$/u
const BARE_LINK = /\bhttps?:\/\/[^\s<>"'`\u00a0]+/giu
const TRAILING = /[.,;:!?'"»”’\]}>]$/u

const FORBIDDEN = [
  'mx-reply', 'script', 'style', 'template', 'head', 'title', 'iframe', 'object', 'embed',
  'noscript', 'svg', 'math', 'link', 'meta', 'base', 'audio', 'video', 'source', 'track',
  'canvas', 'input', 'select', 'textarea', 'button'
]

const PARAGRAPHISH = new Set([
  'div', 'section', 'article', 'header', 'footer', 'main', 'nav', 'aside', 'figure', 'figcaption',
  'address', 'dl', 'dt', 'dd', 'center', 'hgroup', 'fieldset', 'legend', 'form', 'caption', 'summary', 'li', 'body'
])

const CONTAINERS = new Set(['ul', 'ol', 'table', 'thead', 'tbody', 'tfoot', 'tr'])
const BLOCK_TAGS = new Set(['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote', 'pre', 'hr', 'details', 'li'])

const BLOCK_KINDS = new Set<MatrixRichNode['kind']>([
  'paragraph', 'block', 'heading', 'quote', 'code-block', 'list', 'rule', 'table', 'details'
])

const MARK_TAGS: Readonly<Record<string, MatrixRichMark>> = {
  b: 'strong', strong: 'strong', i: 'em', em: 'em', u: 'underline', ins: 'underline',
  s: 'strike', del: 'strike', strike: 'strike', sup: 'sup', sub: 'sub'
}

const PURIFY_CONFIG: PurifyConfig & { RETURN_DOM: true } = {
  RETURN_DOM: true,
  ALLOW_ARIA_ATTR: false,
  ALLOW_DATA_ATTR: false,
  ALLOWED_TAGS: [
    ...Object.keys(MARK_TAGS), 'br', 'hr', 'code', 'pre', 'p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
    'blockquote', 'ul', 'ol', 'li', 'table', 'caption', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td',
    'details', 'summary', 'a', 'span', 'font', 'img', ...PARAGRAPHISH
  ],
  ALLOWED_ATTR: ['href', 'start', 'class', 'color', 'alt', 'data-mx-color', 'data-mx-bg-color', 'data-mx-spoiler', 'data-mx-maths'],
  FORBID_TAGS: FORBIDDEN,
  FORBID_CONTENTS: FORBIDDEN
}

class Bounded extends Error {}
interface Walk {
  sourceLiterals?: { code: Map<string, string[]>; equations: string[] }
  options: MatrixRichOptions
  elements: number
  colors: boolean
  spoilers: number
}
interface Context { depth: number; listDepth: number; inLink: boolean }

export const isMatrixRichBlock = (node: MatrixRichNode): boolean => BLOCK_KINDS.has(node.kind)

const withinSize = (html: string, mode: MatrixRichMode) =>
  mode === 'bot' ? html.length <= MATRIX_RICH_BOT_MAX_UTF16 : withinPersonHtmlLimit(html)

const withinTagScan = (html: string) =>
  (html.replace(/<!--[\s\S]*?(?:-->|$)/gu, '').match(/<[A-Za-z]/gu)?.length ?? 0) <= MATRIX_RICH_MAX_TAGS

const isEl = (node: Node | null): node is Element => Boolean(node && node.nodeType === 1)
const isTxt = (node: Node | null): node is Text => Boolean(node && node.nodeType === 3)
const tagOf = (el: Element) => el.localName.toLowerCase()

const isBlockEl = (node: Node | null) =>
  isEl(node) && (PARAGRAPHISH.has(tagOf(node)) || CONTAINERS.has(tagOf(node)) || BLOCK_TAGS.has(tagOf(node)))

const parseColor = (v: string | null) => (v !== null && COLOR.test(v.trim()) ? v.trim().toUpperCase() : null)

const orderedStart = (v: string | null) =>
  v !== null && /^-?\d{1,9}$/u.test(v.trim()) ? Math.min(MAX_ORDERED_START, Math.max(0, Number(v.trim()))) : 1

const boundedTex = (raw: string): string | null => {
  const tex = raw.trim()

  // eslint-disable-next-line no-control-regex
  return tex.length > 0 && tex.length <= MATRIX_RICH_MAX_MATH_UTF16 && !/[\u0000-\u0008\u000b-\u001f\u007f]/u.test(tex) ? tex : null
}

const mathTex = (el: Element, walk: Walk): string | null => {
  const tag = tagOf(el)
  const raw = el.getAttribute('data-mx-maths')

  return walk.options.mode === 'person' && (tag === 'span' || tag === 'div') && raw !== null ? boundedTex(raw) : null
}

const count = (walk: Walk, depth: number) => {
  if (++walk.elements > MATRIX_RICH_MAX_ELEMENTS || depth > MATRIX_RICH_MAX_DEPTH) { throw new Bounded() }
}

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

function textValue(node: Text, parentTag: string): string | null {
  let value = node.data

  if (CONTAINERS.has(parentTag) && /^\s*$/u.test(value)) { return null }

  const seek = (dir: 'previousSibling' | 'nextSibling') => {
    let cur = node[dir]

    while (cur && !isTxt(cur) && !isEl(cur)) { cur = cur[dir] }

    return cur
  }

  const prev = seek('previousSibling')
  const next = seek('nextSibling')
  const parentBlock = isBlockEl(node.parentNode)
  const afterBlock = isBlockEl(prev) || (prev === null && parentBlock)
  const beforeBlock = isBlockEl(next) || (next === null && parentBlock)

  if (/^\s*$/u.test(value) && (afterBlock || beforeBlock)) { return null }

  if (afterBlock || (isEl(prev) && tagOf(prev) === 'br')) { value = value.replace(/^\r?\n/u, '') }

  if (beforeBlock) { value = value.replace(/\r?\n$/u, '') }

  return value.length > 0 ? value : null
}

function codeLanguage(pre: Element): string | null {
  const kids = [...pre.childNodes].filter(n => isEl(n) || (isTxt(n) && n.data.trim() !== ''))
  const only = kids.length === 1 && isEl(kids[0]!) && tagOf(kids[0]!) === 'code' ? kids[0]! : null

  return (only?.getAttribute('class') ?? '').split(/\s+/u).map(t => LANGUAGE.exec(t)?.[1]).find(Boolean) ?? null
}

function sourceLiterals(walk: Walk, source: string) {
  if (walk.sourceLiterals) { return walk.sourceLiterals }
  const code = new Map<string, string[]>()
  const equations: string[] = []

  try {
    visitParents(unified().use(remarkParse).use(remarkMath).parse(source), node => {
      if (node.type === 'code' || node.type === 'inlineCode') {
        const key = node.type + ':' + node.value.replace(/(\$\$|\$)([^\n$]+?)\1/gu, (_, d: string, c: string) => d + c.trim() + d)

        ;(code.get(key) ?? (code.set(key, []), code.get(key)!)).push(node.value)
      } else if (node.type === 'math') {
        const tex = boundedTex(node.value.replace(/\r\n?/gu, '\n'))

        if (tex) { equations.push(tex) }
      }
    })
  } catch { code.clear(); equations.length = 0 }

  return (walk.sourceLiterals = { code, equations })
}

function originalCode(el: Element, walk: Walk, value: string): string {
  const source = walk.options.sourceBody

  return walk.options.mode === 'person' && source && withinSize(source, 'person') && el.querySelector('[data-mx-maths]')
    ? (sourceLiterals(walk, source).code.get((tagOf(el) === 'pre' ? 'code:' : 'inlineCode:') + value)?.shift() ?? value)
    : value
}

function plainText(node: Node, walk: Walk, depth: number): string {
  if (isTxt(node)) { return node.data }

  if (!isEl(node)) { return '' }
  count(walk, depth)
  const tag = tagOf(node)
  const tex = mathTex(node, walk)

  if (tex !== null || (walk.options.mode === 'person' && (tag === 'div' || tag === 'span') && node.getAttribute('data-mx-maths') === '' && node.textContent === '')) {
    return (tag === 'div' ? '$$' : '$') + (tex ?? '') + (tag === 'div' ? '$$' : '$')
  }

  return tag === 'br' ? '\n' : [...node.childNodes].map(c => plainText(c, walk, depth + 1)).join('')
}

function recoverDisplayMath(nodes: MatrixRichNode[], tag: string, walk: Walk) {
  const source = walk.options.sourceBody

  if (walk.options.mode !== 'person' || !source || (tag !== 'body' && tag !== 'p' && tag !== 'div') ||
      !nodes.some(n => n.kind === 'text' && n.text.trim() === '$$') || !withinSize(source, 'person')) { return }

  let start = -1

  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i]!

    if (node.kind === 'text' && node.text.trim() === '$$') {
      if (start >= 0 && nodes[i - 1]?.kind === 'break') {
        const tex = nodes.slice(start + 2, i - 1).map(p => (p.kind === 'text' ? p.text : '\n')).join('')
        const equations = sourceLiterals(walk, source).equations
        const idx = equations.findIndex(o => o === tex || o.replace(/\\\\/gu, '\\') === tex)

        if (idx >= 0) {
          nodes.splice(start, i - start + 1, { kind: 'math', display: true, tex: equations.splice(idx, 1)[0]! })
          i = start
        }

        start = -1
      } else { start = nodes[i + 1]?.kind === 'break' ? i : -1 }
    } else if (node.kind !== 'text' && node.kind !== 'break') { start = -1 }
  }
}

function children(el: Element, walk: Walk, ctx: Context): MatrixRichNode[] {
  const nodes: MatrixRichNode[] = []
  const tag = tagOf(el)

  for (const child of el.childNodes) {
    if (isTxt(child)) {
      const value = textValue(child, tag)

      if (value !== null) {
        nodes.push(...(ctx.inLink ? [{ kind: 'text' as const, text: value }] : linkifyMatrixText(value, walk.options.resolveLink)))
      }
    } else if (isEl(child)) {
      for (const n of convert(child, walk, { ...ctx, depth: ctx.depth + 1 })) {
        if (!((n.kind === 'paragraph' || n.kind === 'block') && n.children.length === 0)) { nodes.push(n) }
      }
    }
  }

  recoverDisplayMath(nodes, tag, walk)

  return nodes
}

function flatten(nodes: MatrixRichNode[]): MatrixRichNode[] {
  const out: MatrixRichNode[] = []

  const br = () => { if (out.length > 0 && out.at(-1)?.kind !== 'break') { out.push({ kind: 'break' }) } }

  for (const n of nodes) {
    if (n.kind === 'paragraph' || n.kind === 'block' || n.kind === 'heading' || n.kind === 'quote') {
      br(); out.push(...flatten(n.children)); br()
    } else if (n.kind === 'details') {
      br(); out.push(...flatten(n.summary)); br(); out.push(...flatten(n.children)); br()
    } else if (n.kind === 'list') {
      br();

 for (const item of n.items) { out.push(...flatten(item)); br() }
    } else if (n.kind === 'code-block') { out.push({ kind: 'inline-code', text: n.text }) }
    else if (n.kind === 'math') { out.push({ ...n, display: false }) }
    else if (n.kind === 'rule') { br() }
    else if (n.kind === 'table') {
      br()

      for (const r of [...n.head, ...n.body]) {
        r.cells.forEach((c, i) => { if (i > 0) { out.push({ kind: 'text', text: ' ' }) }; out.push(...flatten(c.children)) })
        br()
      }
    } else if (n.kind === 'mark' || n.kind === 'link' || n.kind === 'color' || n.kind === 'spoiler') {
      out.push({ ...n, children: flatten(n.children) })
    } else { out.push(n) }
  }

  while (out.at(-1)?.kind === 'break') { out.pop() }

  while (out[0]?.kind === 'break') { out.shift() }

  return out
}

function table(el: Element, walk: Walk, ctx: Context): MatrixRichNode {
  let caption: MatrixRichNode[] | null = null
  const head: MatrixRichRow[] = []
  const body: MatrixRichRow[] = []

  const parseRow = (tr: Element, depth: number): MatrixRichRow | null => {
    count(walk, depth)
    const cells: MatrixRichCell[] = []

    for (const cell of tr.children) {
      const t = tagOf(cell)

      if (t !== 'td' && t !== 'th') { continue }
      count(walk, depth + 1)
      cells.push({ header: t === 'th', children: flatten(children(cell, walk, { ...ctx, depth: depth + 1 })) })
    }

    if (cells.length > MATRIX_RICH_MAX_COLUMNS) {
      const last = cells[MATRIX_RICH_MAX_COLUMNS - 1]!

      for (const extra of cells.splice(MATRIX_RICH_MAX_COLUMNS)) { last.children.push({ kind: 'text', text: ' ' }, ...extra.children) }
    }

    return cells.length > 0 ? { cells } : null
  }

  for (const child of el.children) {
    const t = tagOf(child)
    const depth = ctx.depth + 1

    if (t === 'caption' && caption === null) { count(walk, depth); caption = flatten(children(child, walk, { ...ctx, depth })) }
    else if (t === 'tr') { const r = parseRow(child, depth);

 if (r) { body.push(r) } }
    else if (t === 'thead' || t === 'tbody' || t === 'tfoot') {
      count(walk, depth)

      for (const tr of child.children) {
        const r = tagOf(tr) === 'tr' ? parseRow(tr, depth + 1) : null

        if (r) { (t === 'thead' ? head : body).push(r) }
      }
    }
  }

  if (head.length === 0 && body[0]?.cells.every(c => c.header)) { head.push(body.shift()!) }

  return { kind: 'table', caption: caption?.length ? caption : null, head, body }
}

function list(el: Element, walk: Walk, ctx: Context): MatrixRichNode {
  const ordered = tagOf(el) === 'ol'
  const depth = ctx.listDepth + 1
  const items: MatrixRichNode[][] = []
  const append = (nodes: MatrixRichNode[]) => (items.at(-1) ?? (items[items.length] = [])).push(...nodes)

  for (const child of el.childNodes) {
    if (isTxt(child)) {
      const value = textValue(child, tagOf(el))

      if (value !== null) { append(linkifyMatrixText(value, walk.options.resolveLink)) }
    } else if (isEl(child)) {
      if (tagOf(child) === 'li') {
        count(walk, ctx.depth + 1)
        items.push(children(child, walk, { ...ctx, depth: ctx.depth + 1, listDepth: depth }))
      } else { append(convert(child, walk, { ...ctx, depth: ctx.depth + 1, listDepth: depth })) }
    }
  }

  return { kind: 'list', ordered, start: ordered ? orderedStart(el.getAttribute('start')) : 1, depth, items: items.filter(i => i.length > 0) }
}

function convert(el: Element, walk: Walk, ctx: Context): MatrixRichNode[] {
  count(walk, ctx.depth)
  const tag = tagOf(el)
  const tex = mathTex(el, walk)

  if (tex !== null) { return [{ kind: 'math', display: tag === 'div', tex }] }
  const inner = () => children(el, walk, ctx)
  const mark = Object.hasOwn(MARK_TAGS, tag) ? MARK_TAGS[tag] : undefined

  if (mark) { return [{ kind: 'mark', mark, children: inner() }] }
  else if (tag === 'br') { return [{ kind: 'break' }] }
  else if (tag === 'hr') { return [{ kind: 'rule' }] }
  else if (tag === 'code') {
    return [{ kind: 'inline-code', text: originalCode(el, walk, plainText(el, walk, ctx.depth).replace(/^\n+|\n+$/gu, '')) }]
  } else if (tag === 'pre') {
    return [{ kind: 'code-block', language: codeLanguage(el), text: originalCode(el, walk, plainText(el, walk, ctx.depth).replace(/\n$/u, '')) }]
  } else if (tag === 'p' || tag === 'blockquote') { return [{ kind: tag === 'p' ? 'paragraph' : 'quote', children: inner() }] }
  else if (/^h[1-6]$/.test(tag)) { return [{ kind: 'heading', level: Number(tag[1]) as 1 | 2 | 3 | 4 | 5 | 6, children: inner() }] }
  else if (tag === 'ul' || tag === 'ol') { return [list(el, walk, ctx)] }
  else if (tag === 'table') { return [table(el, walk, ctx)] }
  else if (tag === 'details') {
    const summary = [...el.children].find(c => tagOf(c) === 'summary')
    const rest: MatrixRichNode[] = []

    for (const child of el.childNodes) {
      if (child === summary) { continue }
      else if (isTxt(child)) {
        const value = textValue(child, tag)

        if (value !== null) { rest.push(...linkifyMatrixText(value, walk.options.resolveLink)) }
      } else if (isEl(child)) { rest.push(...convert(child, walk, { ...ctx, depth: ctx.depth + 1 })) }
    }

    if (!summary) { return [{ kind: 'block', children: rest }] }
    count(walk, ctx.depth + 1)

    return [{ kind: 'details', summary: children(summary, walk, { ...ctx, depth: ctx.depth + 1 }), children: rest }]
  } else if (tag === 'a') {
    const raw = el.getAttribute('href')
    const href = raw === null || ctx.inLink ? null : walk.options.resolveLink(raw.trim())
    const label = children(el, walk, { ...ctx, inLink: true })

    return href ? [{ kind: 'link', href, children: label }] : label
  } else if (tag === 'span' || tag === 'font') {
    let nodes = inner()
    const spoiler = tag === 'span' && (el.hasAttribute('data-mx-spoiler') || (el.getAttribute('class') ?? '').split(/\s+/u).includes('tg-spoiler'))
    const fg = parseColor(el.getAttribute('data-mx-color')) ?? (tag === 'font' ? parseColor(el.getAttribute('color')) : null)
    const bg = parseColor(el.getAttribute('data-mx-bg-color'))

    if (fg || bg) { walk.colors = true; nodes = [{ kind: 'color', color: fg, background: bg, children: nodes }] }

    if (spoiler) { walk.spoilers += 1; nodes = [{ kind: 'spoiler', children: nodes }] }

    return nodes
  } else if (tag === 'img') {
    const alt = (el.getAttribute('alt') ?? '').trim()

    return alt ? [{ kind: 'text', text: alt.slice(0, MAX_IMAGE_ALT) }] : []
  }

  return PARAGRAPHISH.has(tag) ? [{ kind: 'block', children: inner() }] : inner()
}

function visible(nodes: MatrixRichNode[]): boolean {
  return nodes.some(n => {
    if (n.kind === 'text' || n.kind === 'inline-code' || n.kind === 'code-block') { return n.text.trim().length > 0 }
    else if (n.kind === 'math') { return true }
    else if (n.kind === 'break' || n.kind === 'rule') { return false }
    else if (n.kind === 'list') { return n.items.some(visible) }
    else if (n.kind === 'table') {
      return [...(n.caption ? [n.caption] : []), ...[...n.head, ...n.body].flatMap(r => r.cells.map(c => c.children))].some(visible)
    }

    return n.kind === 'details' ? visible(n.summary) || visible(n.children) : visible(n.children)
  })
}

export function parseMatrixHtml(html: string, options: MatrixRichOptions): MatrixRichDocument | null {
  if (typeof html !== 'string' || html.trim() === '' || !withinSize(html, options.mode) || !withinTagScan(html)) {
    return null
  }

  try {
    const walk: Walk = { options, elements: 0, colors: false, spoilers: 0 }
    const nodes = children(DOMPurify.sanitize(html, PURIFY_CONFIG), walk, { depth: 1, listDepth: 0, inLink: false })

    return visible(nodes) ? { nodes, colors: walk.colors, spoilers: walk.spoilers } : null
  } catch { return null }
}

export function matrixPlainDocument(body: string, resolveLink: (href: string) => string | null): MatrixRichDocument {
  return { nodes: linkifyMatrixText(body, resolveLink), colors: false, spoilers: 0 }
}
