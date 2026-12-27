import { normalizeMathDelimiters } from '@assistant-ui/react-streamdown'

import { isLikelyProseFence, sanitizeLanguageTag } from '@/lib/markdown-code'
import { stripPreviewTargets } from '@/lib/preview-targets'

const REASONING_BLOCK_RE = /<(think|thinking|reasoning|scratchpad|analysis)>[\s\S]*?<\/\1>\s*/gi
const PREVIEW_MARKER_RE = /\[Preview:[^\]]+\]\(#preview[:/][^)]+\)/gi

// A list marker may introduce a fence, but cannot close it. Quote markers
// belong to the container and must stay on the original source lines.
const FENCE_LINE_RE = /^([ \t]*(?:>[ \t]*)*)((?:[-+*]|\d{1,9}[.)])[ \t]+)?(`{3,}|~{3,})([^\n]*)$/
const INLINE_CODE_SPLIT_RE = /(`[^`\n]+`)/g
const LATEX_DISPLAY_OPEN_LINE_RE = /^([ \t]*(?:>[ \t]*)*(?:(?:[-+*]|\d+[.)])[ \t]+)?[ \t]*)\\{1,2}\[[ \t]*\r?$/
const LATEX_DISPLAY_CLOSE_LINE_RE = /^([ \t]*(?:>[ \t]*)*(?:(?:[-+*]|\d+[.)])[ \t]+)?[ \t]*)\\{1,2}\][ \t]*\r?$/
const CUSTOM_DISPLAY_MATH_LINE_RE = /^([ \t]*(?:>[ \t]*)*(?:(?:[-+*]|\d+[.)])[ \t]+)?[ \t]*)\[\/math\][ \t]*\r?$/
// Every spelling this module (or remark-math) turns into a math node: `$`, LaTeX `\(` / `\[`,
// the `[/math]` line pair and a `math` fence. Deliberately loose: a false positive only loads
// KaTeX early, a false negative leaves the equation as raw text.
const MATH_SIGNAL_RE = /\$|\\[([]|\[\/math\]|(?:`{3,}|~{3,})[ \t]*math\b/i
// Bare-URL autolink matcher. The character classes EXCLUDE `*` so a URL that
// abuts markdown emphasis with no separating space (e.g. `**label: https://x**`,
// a very common LLM pattern) doesn't swallow the trailing `**` into the href.
// `*` is never meaningful in a real URL path, and GFM's own autolink extension
// likewise strips trailing emphasis/punctuation — so dropping it here is safe
// and keeps the emphasis run intact. Other trailing punctuation is still peeled
// off by the final `[^\s<>"'`*.,;:!?]` class.
const RAW_URL_RE = /https?:\/\/[^\s<>"'`*]+[^\s<>"'`*.,;:!?]/g
const LOCAL_PREVIEW_URL_RE = /(^|\s)https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])(?::\d+)?\/?[^\s<>"'`]*/gi
const LOCAL_PREVIEW_ONLY_RE = /^https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])(?::\d+)?\/?$/i
const URL_ONLY_LINE_RE = /^\s*https?:\/\/\S+\s*$/i
const CITATION_MARKER_RE = /(?<=[\p{L}\p{N})\].,!?:;"'”’])\[(?:\d+(?:\s*,\s*\d+)*)\](?!\()/gu
// OpenAI web-grounding references are transport metadata, not user-facing
// text. Some providers forward private-use control blocks verbatim (for
// example `\uE200cite\uE202turn1search0\uE201`), which Chromium renders as tofu
// glyphs around `cite`/`turn…`. Payloads may contain spaces, URLs, and the wider
// U+E200–U+E206 delimiter family, so match the bounded block rather than trying
// to parse its provider-specific fields. This runs only on visible prose:
// fenced and inline code are already excluded by the caller.
const PROVIDER_CONTROL_BLOCK_RE = /\uE200(?:cite|navlist)[\s\S]{0,4096}?\uE201/gu
const PROVIDER_CONTROL_DELIMITER_RE = /[\uE200-\uE206]/gu

function scrubBacktickNoise(text: string): string {
  let out = text.replace(/`{3,}/g, '')

  for (let pass = 0; pass < 2; pass += 1) {
    out = out.replace(/(?<!`)``(?!`)\s*(?<!`)``(?!`)/g, '')
    out = out.replace(/(^|[^`])``(?=\s|[.,;:!?)\]'"\u2014\u2013-]|$)/g, '$1')
  }

  return out
}

function isUrlOnlyBlock(lines: string[]): boolean {
  const nonEmpty = lines.filter(line => line.trim())

  return nonEmpty.length > 0 && nonEmpty.every(line => URL_ONLY_LINE_RE.test(line))
}

function autoLinkRawUrls(text: string): string {
  return text.replace(RAW_URL_RE, (url: string, index: number) => {
    const previous = text[index - 1] || ''
    const beforePrevious = text[index - 2] || ''

    if (previous === '<' || (beforePrevious === ']' && previous === '(')) {
      return url
    }

    return `<${url}>`
  })
}

function normalizeVisibleProse(text: string): string {
  return text
    .split(INLINE_CODE_SPLIT_RE)
    .map(part =>
      part.startsWith('`')
        ? part
        : autoLinkRawUrls(
            part
              .replace(/`{3,}/g, '')
              .replace(LOCAL_PREVIEW_URL_RE, '$1')
              .replace(PROVIDER_CONTROL_BLOCK_RE, '')
              .replace(PROVIDER_CONTROL_DELIMITER_RE, '')
              .replace(CITATION_MARKER_RE, '')
          )
    )
    .join('')
}

function isEscapedAt(text: string, index: number): boolean {
  let slashCount = 0

  for (let cursor = index - 1; cursor >= 0 && text[cursor] === '\\'; cursor -= 1) {
    slashCount += 1
  }

  return slashCount % 2 === 1
}

function findClosingSingleDollar(text: string, openingIndex: number): number {
  for (let cursor = openingIndex + 1; cursor < text.length && text[cursor] !== '\n'; cursor += 1) {
    if (text[cursor] !== '$' || isEscapedAt(text, cursor)) {
      continue
    }

    // A `$$` run belongs to display math, not to this inline candidate.
    if (text[cursor - 1] === '$' || text[cursor + 1] === '$') {
      continue
    }

    return cursor
  }

  return -1
}

function isLikelyNumericInlineMath(body: string, followingCharacter: string): boolean {
  const value = body.trim()

  if (!/^\d/u.test(value)) {
    return false
  }

  // Currency ranges and prose fragments can sit between two price openers,
  // e.g. `$5-$10` or `$5, then $10`. They are not balanced math spans.
  if (/[+\-*/=<>^_,;:(]$/u.test(value)) {
    return false
  }

  if (/https?:\/\//iu.test(value)) {
    return false
  }

  // A dollar immediately followed by a letter/number is more likely the next
  // opener in prose such as `$5 and $10` or `$5 and $x$`. Preserve it only
  // when the candidate body itself carries an unambiguous math signal.
  if (/^\p{N}/u.test(followingCharacter)) {
    return false
  }

  if (/^[\p{L}\\]/u.test(followingCharacter)) {
    return /\\[A-Za-z]+|[+*/=<>^_{}]/u.test(value)
  }

  return true
}

function opensCompleteInlineMath(text: string, openingIndex: number): boolean {
  const closingIndex = findClosingSingleDollar(text, openingIndex)

  if (closingIndex === -1) {
    return false
  }

  const body = text.slice(openingIndex + 1, closingIndex)

  return /^[\p{L}\p{N}\\{([|+\-=_^]/u.test(body)
}

/**
 * Escape price openers without corrupting balanced numeric inline math.
 *
 * The upstream helper deliberately treats every `$` followed by a digit as
 * currency. That turns `$4\in A$` into `\$4\in A$`; remark-math then pairs
 * the orphan closing dollar with a later formula and renders the intervening
 * prose as math. We retain the price behavior for `$5 and $10` and `$5-$10`,
 * but preserve balanced, same-line numeric math spans.
 */
function escapeCurrencyDollarsPreservingMath(text: string): string {
  let out = ''
  let copiedThrough = 0

  for (let cursor = 0; cursor < text.length; cursor += 1) {
    if (
      text[cursor] !== '$' ||
      !/\d/u.test(text[cursor + 1] || '') ||
      text[cursor - 1] === '$' ||
      isEscapedAt(text, cursor)
    ) {
      continue
    }

    const closingIndex = findClosingSingleDollar(text, cursor)

    if (
      closingIndex !== -1 &&
      !opensCompleteInlineMath(text, closingIndex) &&
      isLikelyNumericInlineMath(text.slice(cursor + 1, closingIndex), text[closingIndex + 1] || '')
    ) {
      cursor = closingIndex

      continue
    }

    out += `${text.slice(copiedThrough, cursor)}\\$`
    copiedThrough = cursor + 1
  }

  return out + text.slice(copiedThrough)
}

function normalizeDisplayMathForMarkdown(text: string): string {
  const lines = text.split('\n')

  for (let index = 0; index < lines.length; index += 1) {
    const latexMatch = lines[index].match(LATEX_DISPLAY_OPEN_LINE_RE)
    const customMatch = lines[index].match(CUSTOM_DISPLAY_MATH_LINE_RE)
    const openingMatch = latexMatch || customMatch

    if (!openingMatch) {
      continue
    }

    const prefix = openingMatch[1] || ''
    const closingPattern = latexMatch ? LATEX_DISPLAY_CLOSE_LINE_RE : CUSTOM_DISPLAY_MATH_LINE_RE

    for (let closingIndex = index + 1; closingIndex < lines.length; closingIndex += 1) {
      const closingMatch = lines[closingIndex].match(closingPattern)

      if (!closingMatch) {
        continue
      }

      const openingCarriageReturn = lines[index].endsWith('\r') ? '\r' : ''
      const closingCarriageReturn = lines[closingIndex].endsWith('\r') ? '\r' : ''
      const closingPrefix = closingMatch[1] || ''

      lines[index] = `${prefix}$$${openingCarriageReturn}`
      lines[closingIndex] = `${closingPrefix}$$${closingCarriageReturn}`
      index = closingIndex

      break
    }
  }

  return lines.join('\n')
}

function normalizeProseMath(text: string): string {
  // remark-math requires multiline display delimiters on their own lines.
  // Normalize those locally before the dependency handles inline forms;
  // its compact `$$body$$` rewrite makes the first equation line metadata
  // and leaks the trailing `$$` into KaTeX's error fallback.
  const normalized = normalizeMathDelimiters(normalizeDisplayMathForMarkdown(text))

  return escapeCurrencyDollarsPreservingMath(normalized)
}

function extend(out: string[], lines: string[]) {
  for (const line of lines) {
    out.push(line)
  }
}

// Split before removing backtick noise or applying prose rewrites. In
// particular, two adjacent delimiters can be a closer and the next opener,
// or literal Markdown inside a longer fence. Only the active opener knows.
function splitMarkdownFenceSegments(text: string): { isFence: boolean; text: string }[] {
  const lines = text.split('\n')
  const segments: { isFence: boolean; text: string }[] = []
  let proseLines: string[] = []

  const flushProse = () => {
    if (proseLines.length > 0) {
      segments.push({ isFence: false, text: proseLines.join('\n') })
      proseLines = []
    }
  }

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]
    const match = line.match(FENCE_LINE_RE)

    if (!match) {
      proseLines.push(line)

      continue
    }

    const [, prefix, list = '', marker, raw] = match
    const info = raw.trim()
    const language = sanitizeLanguageTag(info)

    if (marker[0] === '`' && info.includes('`')) {
      proseLines.push(prefix + list + raw)

      continue
    }

    const invalidInfo = Boolean(info && !language)
    const quoteDepth = prefix.split('>').length - 1
    let end = index + 1
    let closed = false

    for (; end < lines.length; end += 1) {
      const candidate = lines[end]

      if (quoteDepth) {
        const container = candidate.match(/^[ \t]*(?:>[ \t]*)*/)?.[0] ?? ''

        if (container.split('>').length - 1 < quoteDepth) {
          break
        }
      }

      const close = candidate.match(FENCE_LINE_RE)

      if (!close) {
        continue
      }

      // A malformed URL opener must not consume the next named block.
      if (invalidInfo && close[4].trim()) {
        break
      }

      if (
        !close[2] &&
        !close[4].trim() &&
        close[3][0] === marker[0] &&
        close[3].length >= marker.length &&
        close[1].split('>').length - 1 === quoteDepth
      ) {
        closed = true
        break
      }
    }

    const bodyLines = lines.slice(index + 1, end)
    const body = bodyLines.join('\n')
    index = closed ? end : end - 1

    if (invalidInfo || isLikelyProseFence(info, body, { closed })) {
      if (info) {
        proseLines.push(prefix + list + info)
      }
      extend(proseLines, bodyLines)

      continue
    }

    if (!body.trim()) {
      continue
    }

    // A standalone preview link in a bare fence is a known malformed
    // response. Named fences can legitimately contain literal URL samples.
    if (!info && closed && LOCAL_PREVIEW_ONLY_RE.test(body.trim())) {
      continue
    }

    if (!info && closed && isUrlOnlyBlock(bodyLines)) {
      extend(proseLines, bodyLines)

      continue
    }

    flushProse()
    // Keep the actual closer (including its indentation and container).
    // Normalizing the language also routes `math` through remark-math.
    const opener = prefix + list + marker + language + (line.endsWith('\r') ? '\r' : '')
    const closer = closed ? '\n' + lines[end] : ''
    segments.push({ isFence: true, text: opener + '\n' + body + closer })
  }

  flushProse()

  return segments
}

/** Whether `text` can render math, so the lazily loaded KaTeX plugin is needed for it. */
export function markdownMayContainMath(text: string): boolean {
  return MATH_SIGNAL_RE.test(text)
}

export function preprocessMarkdown(text: string): string {
  const cleaned = text.replace(REASONING_BLOCK_RE, '').replace(PREVIEW_MARKER_RE, '')

  return splitMarkdownFenceSegments(cleaned)
    .map(segment => {
      // Closed and streaming fence blocks pass through untouched.
      if (segment.isFence) {
        return segment.text
      }

      const part = scrubBacktickNoise(segment.text)

      // Whitespace-only segments (e.g. the blank line between two adjacent
      // fences) must NOT go through stripPreviewTargets — its internal
      // .trim() would collapse them to '' and glue the surrounding
      // fences together, producing things like ``````math which the
      // markdown parser then reads as a single 6-backtick block.
      if (!part.trim()) {
        return part
      }

      // Preserve leading/trailing whitespace around the prose body so
      // that fence-prose-fence sequences keep their blank-line gaps.
      // stripPreviewTargets internally calls .trim() on its result for
      // the benefit of its other (single-segment) callers; here we're
      // operating on a SEGMENT of a larger document where outer
      // whitespace is structural and must survive.
      const leading = part.match(/^\s*/)?.[0] ?? ''
      const trailing = part.match(/\s*$/)?.[0] ?? ''

      // Run only on prose segments so `$5` literals and `\(` inside code
      // blocks stay intact.
      const transformed = normalizeVisibleProse(stripPreviewTargets(normalizeProseMath(part)))

      return leading + transformed + trailing
    })
    .join('\n')
}
