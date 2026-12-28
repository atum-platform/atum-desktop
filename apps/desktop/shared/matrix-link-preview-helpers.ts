/**
 * Zero-Zod types, constants, and pure helpers for Matrix link previews.
 * The Zod Open Graph / result decoders stay in `matrix-link-preview.ts` so eager renderer
 * startup does not pull `zod/v4-mini`.
 */
import { parseDiscoveryLink } from './discovery-links'
import { parseMatrixInviteLinkPaste } from './matrix-invite-link'

/** Preserve user-visible identity, state and recovery behavior across connection changes. */

export const MATRIX_LINK_PREVIEW_IPC = { read: 'matrix:link-previews:read' } as const

/** What one card shows. Every field is display text from the linked page, bounded here. */
export interface MatrixLinkPreview {
  url: string
  /** The page's host without `www.`, for when it names no site. */
  host: string
  siteName?: string
  title?: string
  description?: string
  /** The page's picture, downloaded through authenticated media, as a `data:image/…` URL. */
  image?: string
}

export interface MatrixLinkPreviewBridge {
  /** One message's preview; null when it has none, the room is encrypted, or the read failed. */
  read(roomId: string, eventId: string): Promise<MatrixLinkPreview | null>
}

export const MATRIX_LINK_PREVIEW_URL_MAX = 2048
export const MATRIX_LINK_PREVIEW_IMAGE_MAX = 4_000_000
const DAY_MS = 86_400_000

/** The cache's day: a preview is asked for at most once per link per UTC day. */
export function matrixLinkPreviewDay(now: number): number {
  return Math.floor(now / DAY_MS)
}

export function matrixLinkPreviewKey(url: string, now: number): string {
  return `${url}\n${matrixLinkPreviewDay(now)}`
}

/** Code (fenced or inline) and Markdown images are not links to preview: blank them out, keeping offsets. */
function withoutCodeAndImages(body: string): string {
  const blank = (value: string) => value.replace(/[^\n]/gu, ' ')

  return body
    .replace(/```[\s\S]*?(?:```|$)/gu, blank)
    .replace(/~~~[\s\S]*?(?:~~~|$)/gu, blank)
    .replace(/`[^`\n]*`/gu, blank)
    .replace(/!\[[^\]]*\]\([^)]*\)/gu, blank)
}

const CANDIDATE = /\bhttps?:\/\/[^\s<>"'`]+/giu
const TRAILING = /[.,;:!?*_~'">]+$/u

/** A link as typed, without the sentence punctuation after it or a closing bracket it does not open. */
function trimmed(raw: string): string {
  let value = raw

  for (;;) {
    const before = value
    value = value.replace(TRAILING, '')

    for (const [open, close] of [['(', ')'], ['[', ']'], ['{', '}']] as const) {
      if (value.endsWith(close) && value.split(open).length < value.split(close).length) {
        value = value.slice(0, -1)
      }
    }

    if (value === before) {
      return value
    }
  }
}

/** A web address a server may be asked to preview: plain http(s), no credentials, a real host. */
export function matrixPreviewableLinkUrl(value: string): string | null {
  if (value.length > MATRIX_LINK_PREVIEW_URL_MAX) {
    return null
  }

  let url: URL

  try {
    url = new URL(value)
  } catch {
    return null
  }

  if ((url.protocol !== 'https:' && url.protocol !== 'http:') || url.username || url.password || !url.hostname.includes('.')) {
    return null
  }

  // Atum's own links: an invite carries a bearer token that must never reach a fetcher, and a
  // discovery link already opens its own place in the app.
  if (parseMatrixInviteLinkPaste(value) || parseDiscoveryLink(value)) {
    return null
  }

  url.hash = ''

  return url.href
}

/**
 * An app bot's message never previews a link found in its text. Its card is only the one URL an
 * authenticated Bot API 1.2 rich block names with `link_preview: { mode: "url" }`, through the same
 * safety checks as any typed link; `mode: "off"` or no rich block means no card.
 */
export function matrixBotLinkPreviewUrl(
  rich: { linkPreview: { mode: 'off' } | { mode: 'url'; url: string } } | null | undefined
): string | null {
  return rich?.linkPreview.mode === 'url' ? matrixPreviewableLinkUrl(rich.linkPreview.url) : null
}

/** The first web link in a message's text worth a preview card, or null. */
export function matrixFirstPreviewLink(body: unknown): string | null {
  if (typeof body !== 'string' || !body) {
    return null
  }

  for (const match of withoutCodeAndImages(body).matchAll(CANDIDATE)) {
    const url = matrixPreviewableLinkUrl(trimmed(match[0]))

    if (url) {
      return url
    }
  }

  return null
}

export function matrixLinkPreviewHost(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./u, '')
  } catch {
    return ''
  }
}
