/**
 * The one rule for a public link an app declares (About: website, privacy, terms, support).
 *
 * Vendored verbatim from atum-platform 7a6297b69 (`packages/protocol/src/app-catalog.ts`,
 * `isAppPublicUrl` / `APP_PUBLIC_URL_PATTERN_SOURCE`, shared with
 * `spec/app-catalog/v1.2/contract.json#types.app_public_url.pattern`). It is the intersection of
 * the platform HTTPS rule and the phone's `validLegalURL`:
 *
 * - 1..2048 printable ASCII characters (no whitespace or control characters);
 * - lowercase `https` scheme and lowercase canonical DNS host (no IP literal), optional non-default
 *   port; no credentials, no query, no fragment;
 * - WHATWG parser-canonical (`new URL(value).href === value`): the root carries its `/` and no
 *   dot segment survives;
 * - path limited to RFC 3986 unreserved characters, `/`, `%XX` and sub-delimiters.
 *
 * The cross-language vectors (`shared/__fixtures__/app-catalog-v1.2/public-urls.json`) are the
 * platform's own file, byte for byte.
 */
export const APP_PUBLIC_URL_PATTERN_SOURCE =
  "https://(?=[a-z0-9.-]{1,253}(?::|/))(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\\.)*(?!0x[0-9a-f]*(?::|/))(?=[a-z0-9-]*[a-z])[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?::(?!443(?=/))(?:[1-9][0-9]{0,3}|[1-5][0-9]{4}|6[0-4][0-9]{3}|65[0-4][0-9]{2}|655[0-2][0-9]|6553[0-5]))?(?!/(?:[^/]*/)*(?:\\.|%2[eE]){1,2}(?:/|$))/(?:[A-Za-z0-9._~!$&'()*+,;=-]|%[0-9A-Fa-f]{2}|/)*"

const APP_PUBLIC_URL_PATTERN = new RegExp(`^(?:${APP_PUBLIC_URL_PATTERN_SOURCE})$`, 'u')
const APP_PUBLIC_URL_PATH_PATTERN = /^\/(?:[A-Za-z0-9._~!$&'()*+,;=-]|%[0-9A-Fa-f]{2}|\/)*$/u

export function isAppPublicUrl(value: unknown): value is string {
  if (typeof value !== 'string' || value.length < 1 || value.length > 2_048) {
    return false
  }

  if (!/^[\x21-\x7e]+$/u.test(value) || value.includes('?') || value.includes('#')) {
    return false
  }

  if (!APP_PUBLIC_URL_PATTERN.test(value)) {
    return false
  }

  let url: URL

  try {
    url = new URL(value)
  } catch {
    return false
  }

  if (url.protocol !== 'https:' || url.hostname.length === 0 || url.hostname.length > 253) {
    return false
  }

  if (url.username !== '' || url.password !== '' || url.search !== '' || url.hash !== '') {
    return false
  }

  return url.href === value && APP_PUBLIC_URL_PATH_PATTERN.test(url.pathname)
}

/** The host a link row shows as its trailing value; null for anything outside the rule. */
export function appPublicUrlHost(value: unknown): string | null {
  return isAppPublicUrl(value) ? new URL(value).host : null
}
