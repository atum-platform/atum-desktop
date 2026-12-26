import { type MatrixClient, Method } from 'matrix-js-sdk'

export interface AccountDataReadOptions {
  /** Override the Matrix userId (defaults to `client.getSafeUserId()`). */
  userId?: string
  /** Optional room ID for room-scoped account data (`/rooms/<roomId>/account_data/<type>`). */
  roomId?: string
  abortSignal?: AbortSignal
  localTimeoutMs?: number
  prefix?: string
  /** When true, rethrows `M_NOT_FOUND` instead of returning `undefined`. */
  throwOnNotFound?: boolean
  /** Custom not-found classifier (defaults to `error?.errcode === 'M_NOT_FOUND'`). */
  isNotFound?: (error: unknown) => boolean
}

export interface AccountDataWriteOptions {
  /** Override the Matrix userId (defaults to `client.getSafeUserId()`). */
  userId?: string
  /** Optional room ID for room-scoped account data. */
  roomId?: string
  abortSignal?: AbortSignal
  localTimeoutMs?: number
  prefix?: string
}

/** Builds a properly percent-encoded Matrix user (or room) account-data HTTP path. */
export function accountDataPath(userId: string, type: string, roomId?: string): string {
  const encodedUser = encodeURIComponent(userId)
  const encodedType = encodeURIComponent(type)

  return roomId !== undefined
    ? `/user/${encodedUser}/rooms/${encodeURIComponent(roomId)}/account_data/${encodedType}`
    : `/user/${encodedUser}/account_data/${encodedType}`
}

function defaultIsNotFound(error: unknown): boolean {
  return Boolean(error && typeof error === 'object' && (error as { errcode?: unknown }).errcode === 'M_NOT_FOUND')
}

function buildRequestOptions(options?: {
  abortSignal?: AbortSignal
  localTimeoutMs?: number
  prefix?: string
}): { abortSignal?: AbortSignal; localTimeoutMs?: number; prefix?: string } | undefined {
  if (!options) {
    return undefined
  }

  const out: { abortSignal?: AbortSignal; localTimeoutMs?: number; prefix?: string } = {}

  if (options.abortSignal !== undefined) {
    out.abortSignal = options.abortSignal
  }

  if (options.localTimeoutMs !== undefined) {
    out.localTimeoutMs = options.localTimeoutMs
  }

  if (options.prefix !== undefined) {
    out.prefix = options.prefix
  }

  return Object.keys(out).length > 0 ? out : undefined
}

/**
 * Reads Matrix account data directly from the homeserver (bypassing the SDK sync cache),
 * returning `undefined` on `M_NOT_FOUND` unless `throwOnNotFound` is set.
 */
export async function readAccountDataFromServer<T = unknown>(
  client: MatrixClient,
  type: string,
  options?: AccountDataReadOptions
): Promise<T | undefined> {
  const userId = options?.userId ?? client.getSafeUserId()
  const path = accountDataPath(userId, type, options?.roomId)
  const reqOpts = buildRequestOptions(options)

  try {
    return reqOpts
      ? await client.http.authedRequest<T>(Method.Get, path, undefined, undefined, reqOpts)
      : await client.http.authedRequest<T>(Method.Get, path)
  } catch (error) {
    const isNotFound = options?.isNotFound ?? defaultIsNotFound

    if (!options?.throwOnNotFound && isNotFound(error)) {
      return undefined
    }

    throw error
  }
}

/**
 * Writes Matrix account data directly via `PUT /user/<userId>/account_data/<type>`
 * with properly encoded path segments and optional abort/timeout options.
 */
export async function writeAccountData(
  client: MatrixClient,
  type: string,
  content: Record<string, unknown>,
  options?: AccountDataWriteOptions
): Promise<void> {
  const userId = options?.userId ?? client.getSafeUserId()
  const path = accountDataPath(userId, type, options?.roomId)
  const reqOpts = buildRequestOptions(options)

  if (reqOpts) {
    await client.http.authedRequest(Method.Put, path, undefined, content, reqOpts)
  } else {
    await client.http.authedRequest(Method.Put, path, undefined, content)
  }
}
