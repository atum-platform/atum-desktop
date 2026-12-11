/**
 * One link from a Bot API message's Matrix HTML (the platform already validated it; v1.1 §5 and
 * v1.4 A1: `http:`, `https:` and a plain `mailto:`). Main validates again before opening it; this
 * pass keeps unsafe schemes and embedded credentials out of the DOM.
 */
export function safeBotApiLink(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.length === 0 || value.length > 4_096) {
    return undefined
  }

  try {
    const url = new URL(value)

    if ((url.protocol === 'http:' || url.protocol === 'https:') && !url.username && !url.password) {
      return value
    }

    if (url.protocol !== 'mailto:' || url.hash) {
      return undefined
    }

    const fields = [...url.searchParams.keys()]
    const address = decodeURIComponent(url.pathname)

    return /^[^@\s,;]+@[^@\s,;]+$/u.test(address) &&
      fields.every(field => field === 'subject' || field === 'body') &&
      new Set(fields).size === fields.length
      ? value
      : undefined
  } catch {
    return undefined
  }
}

export const resolveBotApiLink = (href: string): string | null => safeBotApiLink(href) ?? null
