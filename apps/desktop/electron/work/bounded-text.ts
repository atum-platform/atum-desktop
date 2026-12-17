const utf8Encoder = new TextEncoder()

export async function readBoundedText(
  response: Response,
  maxBytes: number
): Promise<{ ok: true; text: string } | { ok: false; code: 'body_too_large' | 'unavailable' }> {
  const contentLengthHeader = response.headers.get('content-length')

  if (contentLengthHeader !== null) {
    const contentLength = Number(contentLengthHeader)

    if (Number.isFinite(contentLength) && contentLength > maxBytes) {
      await response.body?.cancel().catch(() => undefined)

      return { ok: false, code: 'body_too_large' }
    }
  }

  if (!response.body) {
    const text = await response.text().catch(() => null)

    if (text === null) {
      return { ok: false, code: 'unavailable' }
    }

    if (utf8Encoder.encode(text).byteLength > maxBytes) {
      return { ok: false, code: 'body_too_large' }
    }

    return { ok: true, text }
  }

  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0

  try {
    for (;;) {
      const next = await reader.read()

      if (next.done) {
        break
      }

      total += next.value.byteLength

      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined)

        return { ok: false, code: 'body_too_large' }
      }

      chunks.push(next.value)
    }
  } catch {
    return { ok: false, code: 'unavailable' }
  }

  const combined = new Uint8Array(total)
  let offset = 0

  for (const chunk of chunks) {
    combined.set(chunk, offset)
    offset += chunk.byteLength
  }

  try {
    return { ok: true, text: new TextDecoder('utf-8', { fatal: true }).decode(combined) }
  } catch {
    return { ok: false, code: 'unavailable' }
  }
}
