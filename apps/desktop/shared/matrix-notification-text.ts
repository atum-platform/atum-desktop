const SENSITIVE_URL = /\b(?:https?:\/\/|mxc:\/\/)[^\s<>]+/giu
const BIDI_CONTROLS = /[\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu

function countChar(text: string, target: string): number {
  let count = 0

  for (let i = 0; i < text.length; i++) {
    if (text[i] === target) {
      count++
    }
  }

  return count
}

/** Peel trailing sentence punctuation and unmatched closing brackets/parens from a URL match,
 * while preserving balanced or nested parentheses inside the URL itself (e.g. wiki paths). */
function splitTrailingUrlPunctuation(raw: string): { candidate: string; trailing: string } {
  let end = raw.length

  while (end > 0) {
    const ch = raw[end - 1]!

    if (ch === '.' || ch === ',' || ch === '!' || ch === '?' || ch === ';' || ch === ':') {
      end--
      continue
    }

    if (ch === ')') {
      const slice = raw.slice(0, end)

      if (countChar(slice, ')') > countChar(slice, '(')) {
        end--
        continue
      }
    }

    if (ch === ']') {
      const slice = raw.slice(0, end)

      if (countChar(slice, ']') > countChar(slice, '[')) {
        end--
        continue
      }
    }

    break
  }

  return { candidate: raw.slice(0, end), trailing: raw.slice(end) }
}

/** Redact `mxc://` URLs and strip credentials, query parameters, fragments, and opaque
 * token-like path segments from `http(s)://` URLs before text reaches native OS notifications. */
export function redactMatrixNotificationUrls(text: string): string {
  return text.replace(SENSITIVE_URL, raw => {
    const { candidate, trailing } = splitTrailingUrlPunctuation(raw)

    if (/^mxc:\/\//iu.test(candidate)) {
      return trailing
    }

    try {
      const parsed = new URL(candidate)
      const hasOpaquePathToken = parsed.pathname
        .split('/')
        .some(segment => segment.length >= 24 && /^[A-Za-z0-9_~.%-]+$/u.test(segment))

      if (parsed.username || parsed.password || parsed.search || parsed.hash || hasOpaquePathToken) {
        return `${parsed.origin}${trailing}`
      }

      return raw
    } catch {
      return trailing
    }
  })
}

/** Shared safe-text and URL-redaction policy for every native OS notification display field
 * (`title`, `subtitle`, `body`). Strips control/bidi chars first so embedded control bytes
 * cannot split or evade URL redaction, then collapses whitespace and bounds to `max` code points. */
export function sanitizeMatrixNotificationText(value: unknown, max: number): string | undefined {
  if (typeof value !== 'string') {
    return undefined
  }

  const bounded = value.length > max * 8 ? value.slice(0, max * 8) : value

  const stripped = bounded
    .replace(/[\r\n\t]+/gu, ' ')
    .replace(/\p{Cc}/gu, '')
    .replace(BIDI_CONTROLS, '')

  const cleaned = redactMatrixNotificationUrls(stripped).replace(/\s+/gu, ' ').trim()

  if (!cleaned) {
    return undefined
  }

  const chars = [...cleaned]

  return chars.length <= max ? cleaned : `${chars.slice(0, max - 1).join('').trimEnd()}…`
}
