const CHUNK_SIZE = 0x8000

/** Standard RFC 4648 base64 encoding using native Web/Node globals (zero matrix-js-sdk dependency). */
export function encodeBase64(bytes: Uint8Array): string {
  let binary = ''

  for (let offset = 0; offset < bytes.length; offset += CHUNK_SIZE) {
    const end = Math.min(offset + CHUNK_SIZE, bytes.length)
    let chunk = ''

    for (let index = offset; index < end; index += 1) {
      chunk += String.fromCharCode(bytes[index]!)
    }

    binary += chunk
  }

  return btoa(binary)
}

/** Unpadded RFC 4648 base64url encoding. */
export function encodeUnpaddedBase64Url(bytes: Uint8Array): string {
  return encodeBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/u, '')
}

/** Decodes standard base64 or base64url (padded or unpadded) into bytes. */
export function decodeBase64(value: string): Uint8Array {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/')
  const padding = normalized.length % 4

  if (padding === 1) {
    throw new Error('invalid_base64')
  }

  const padded = padding === 0 ? normalized : normalized + '='.repeat(4 - padding)
  const binary = atob(padded)
  const bytes = new Uint8Array(binary.length)

  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index)
  }

  return bytes
}
