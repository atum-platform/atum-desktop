import type { MatrixAliasErrorCode } from './matrix-aliases'

export const MATRIX_PEOPLE_DISCOVERY_ACCOUNT_DATA = 'io.atum.profile.discovery'

export interface MatrixPeopleSearchRequest { query: string; limit: number }
export interface MatrixPeopleSearchPerson {
  userId: string
  name: string
  /** Present only when the public alias directory proved this exact handle. */
  handle?: string
  avatarUrl?: string
}
export interface MatrixPeopleSearchValue { results: MatrixPeopleSearchPerson[]; limited: boolean }
export type MatrixPeopleSearchResponse =
  | { ok: true; value: MatrixPeopleSearchValue }
  | { ok: false; error: MatrixAliasErrorCode; retryAfterSeconds?: number }
export type MatrixPeoplePrivacyResponse =
  | { ok: true; enabled: boolean }
  | { ok: false; error: MatrixAliasErrorCode }

export interface MatrixPeopleSearchBridge {
  search(input: MatrixPeopleSearchRequest): Promise<MatrixPeopleSearchResponse>
  privacy(): Promise<MatrixPeoplePrivacyResponse>
  setPrivacy(enabled: boolean): Promise<MatrixPeoplePrivacyResponse>
}

export type MatrixPeopleSearchSdkCommand =
  | { kind: 'peopleSearch'; query: string; limit: number; exactUserId?: string }
  | { kind: 'peoplePrivacyRead' }
  | { kind: 'peoplePrivacyWrite'; enabled: boolean }

/** Closed failure codes for the native directory. They cross the SDK seam as plain
 * strings (only protocol scalars: no server message, URL or body). */
const PEOPLE_SEARCH_FAILURE =
  /^matrix_people_search_(?:unavailable|authentication|limit(?::retry_after_ms=([1-9][0-9]{0,6}))?)$/u
const RETRY_AFTER_MAX_MS = 3_600_000

export function isMatrixPeopleSearchFailureCode(value: string): boolean {
  return PEOPLE_SEARCH_FAILURE.test(value)
}

/** Classifies a homeserver directory failure (Matrix `errcode` / HTTP status / retry delay). */
export function matrixPeopleSearchFailureCode(error: unknown): string {
  const value = error as {
    httpStatus?: unknown
    errcode?: unknown
    data?: { retry_after_ms?: unknown } | null
    getRetryAfterMs?: () => number | null
    isRateLimitError?: () => boolean
  } | null
  const status = typeof value?.httpStatus === 'number' ? value.httpStatus : undefined
  const errcode = typeof value?.errcode === 'string' ? value.errcode : undefined
  if (errcode === 'M_LIMIT_EXCEEDED' || status === 429) {
    let retry: unknown
    try { retry = typeof value?.getRetryAfterMs === 'function' ? value.getRetryAfterMs() : undefined } catch { retry = undefined }
    if (typeof retry !== 'number') { retry = value?.data?.retry_after_ms }
    return typeof retry === 'number' && Number.isFinite(retry) && retry > 0
      ? `matrix_people_search_limit:retry_after_ms=${Math.min(Math.ceil(retry), RETRY_AFTER_MAX_MS)}`
      : 'matrix_people_search_limit'
  }
  if (errcode === 'M_UNKNOWN_TOKEN' || errcode === 'M_MISSING_TOKEN' || status === 401) {
    return 'matrix_people_search_authentication'
  }
  return 'matrix_people_search_unavailable'
}

/** The bridge refusal for a failure code that crossed the SDK seam; anything else is `unavailable`. */
export function matrixPeopleSearchRefusal(error: unknown): Extract<MatrixPeopleSearchResponse, { ok: false }> {
  const text = error instanceof Error ? error.message : typeof error === 'string' ? error : ''
  const match = PEOPLE_SEARCH_FAILURE.exec(text)
  if (!match) { return { ok: false, error: 'unavailable' } }
  if (text === 'matrix_people_search_authentication') { return { ok: false, error: 'authentication' } }
  if (text.startsWith('matrix_people_search_limit')) {
    const ms = match[1] ? Number(match[1]) : 0
    return { ok: false, error: 'limit', ...(ms > 0 ? { retryAfterSeconds: Math.ceil(ms / 1000) } : {}) }
  }
  return { ok: false, error: 'unavailable' }
}
