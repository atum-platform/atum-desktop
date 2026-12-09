/**
 * download-name.ts
 *
 * The one file-name sanitizer every download surface (browser tabs, app views) hands to the
 * native save panel. Pure: no filesystem access, no I/O.
 */

/**
 * Invisible format characters a page can use to disguise a name: bidi embeddings, overrides and
 * isolates (`invoice\u202Efdp.exe` renders as `invoiceexe.pdf`), the Arabic letter mark, zero-width
 * joiners and spaces, and the byte-order mark. Removed outright so the real extension shows.
 */
const FORMAT_CHARACTERS = /[\u061C\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/gu

/** Windows reserved device stems (case-insensitive, with or without an extension). */
const WINDOWS_RESERVED_NAME = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/iu

/** At most this many UTF-8 bytes of a suggested name reach the save panel (fits APFS/ext4/NTFS). */
export const DOWNLOAD_NAME_MAX_LENGTH = 200

function unsafeCharacter(char: string): boolean {
  const code = char.codePointAt(0) ?? 0

  // C0 controls (NUL included), DEL, C1 controls, and the macOS/Windows path separators.
  return code < 0x20 || (code >= 0x7f && code <= 0x9f) || char === ':' || char === '/' || char === '\\'
}

function truncateUtf8Bytes(value: string, maxBytes: number): string {
  let bytes = 0
  let result = ''

  for (const char of value) {
    const charBytes = Buffer.byteLength(char, 'utf8')

    if (bytes + charBytes > maxBytes) {
      break
    }

    bytes += charBytes
    result += char
  }

  return result
}

/**
 * A file name the save panel can start from: the last path segment only (either separator), no
 * control or invisible format characters, no leading/trailing dots or whitespace, no Windows
 * reserved device name, bounded to 200 UTF-8 bytes without splitting code points. An empty result
 * becomes `download`. The person still picks the final name and folder.
 */
export function safeDownloadName(value: unknown): string {
  const text = String(value ?? '').replace(FORMAT_CHARACTERS, '')
  const segment = text.split(/[/\\]/u).at(-1) ?? ''

  const cleaned = [...segment]
    .map(char => (unsafeCharacter(char) ? '_' : char))
    .join('')
    .replace(/^[.\s]+|[.\s]+$/gu, '')

  if (!cleaned) {
    return 'download'
  }

  const guarded = WINDOWS_RESERVED_NAME.test(cleaned) ? `_${cleaned}` : cleaned
  const bounded = truncateUtf8Bytes(guarded, DOWNLOAD_NAME_MAX_LENGTH).replace(/^[.\s]+|[.\s]+$/gu, '')

  return bounded || 'download'
}
