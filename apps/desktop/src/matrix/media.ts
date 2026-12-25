import { Attachment, EncryptedAttachment } from '@matrix-org/matrix-sdk-crypto-wasm'
import { type IContent, type MatrixClient, Method } from 'matrix-js-sdk'

import { MATRIX_MAX_FILE_BYTES, MATRIX_MEDIA_TIMEOUT_MS, matrixAttachmentMsgtype } from '../../shared/matrix'
import { matrixMediaFilenameForMime, sniffMatrixMediaMime } from '../../shared/matrix-rich-content'
import { MATRIX_ROOM_SHARED_THUMBNAIL_MAX_BYTES } from '../../shared/matrix-room-shared'

import { matrixRichMedia } from './rich-media'
import { MATRIX_SEND_REQUEST_TIMEOUT_MS } from './send-retry'

/**
 * One download/decrypt path for Save and the trusted invocation reader. An encrypted file
 * (`file`) is decrypted. A plain one (`url`) is taken as downloaded, and only when the caller
 * says the event arrived as plaintext in a room without encryption (`plain`): in an encrypted
 * room a file must be an encrypted one (no downgrade).
 */
export async function downloadMatrixAttachment(
  client: MatrixClient,
  content: IContent,
  options: { plain?: boolean } = {}
) {
  const file = content.file
  const url: unknown = file ? file.url : options.plain ? content.url : undefined
  const richKind = matrixRichMedia('m.room.message', content)?.kind

  if (
    (!matrixAttachmentMsgtype(content.msgtype) && richKind !== 'voice' && richKind !== 'video') ||
    typeof url !== 'string'
  ) {
    throw new Error('matrix_file_unavailable')
  }

  const match = /^mxc:\/\/([^/]+)\/([^/?#]+)$/.exec(url)

  if (!match) {
    throw new Error('matrix_file_unavailable')
  }

  const blob = await client.http.authedRequest<Blob>(
    Method.Get,
    `/media/download/${encodeURIComponent(match[1]!)}/${encodeURIComponent(match[2]!)}`,
    undefined,
    undefined,
    { prefix: '/_matrix/client/v1', rawResponseBody: true, localTimeoutMs: MATRIX_MEDIA_TIMEOUT_MS }
  )

  const bytes = new Uint8Array(await blob.arrayBuffer())

  if (bytes.byteLength > MATRIX_MAX_FILE_BYTES) {
    throw new Error('matrix_file_invalid')
  }

  const rawName =
    typeof content.filename === 'string'
      ? content.filename
      : typeof content.body === 'string'
        ? content.body
        : 'attachment'

  let resolvedBytes: Uint8Array

  if (!file) {
    resolvedBytes = bytes
  } else {
    const encrypted = new EncryptedAttachment(bytes, JSON.stringify(file))

    try {
      resolvedBytes = Attachment.decrypt(encrypted)
    } finally {
      encrypted.free()
    }
  }

  const isRichMedia = content.msgtype === 'm.image' || content.msgtype === 'm.video' || richKind === 'voice'
  const infoMime =
    typeof (content.info as { mimetype?: unknown } | undefined)?.mimetype === 'string'
      ? (content.info as { mimetype: string }).mimetype
      : undefined
  const effectiveMime = isRichMedia ? (sniffMatrixMediaMime(resolvedBytes) ?? infoMime) : undefined
  const name = effectiveMime ? matrixMediaFilenameForMime(rawName, effectiveMime) : rawName

  return { name, bytes: resolvedBytes }
}

/** Deadline for one lazy-loaded `/members` read (M-C2). */
export const MATRIX_MEMBERS_TIMEOUT_MS = 20_000
/** Default per-request deadline for non-`/sync` Matrix Client-Server API calls (`/keys/*`, `/sendToDevice/*`, `/room_keys/*`, etc.). */
export const MATRIX_DEFAULT_API_TIMEOUT_MS = 30_000

export interface BoundedMatrixFetchOptions {
  /**
   * Per-attempt timeout (ms) for room `/send/` and `/redact/` writes, or a dynamic resolver
   * invoked per request URL (e.g. clamped to remaining wall-clock send budget). Returning `<= 0`
   * fails fast with a `TimeoutError` before issuing the network request. Defaults to 10_000 ms.
   */
  sendTimeoutMs?: number | ((url: URL) => number)
  /**
   * Optional live guard invoked before issuing a room `/send/` or `/redact/` network request.
   * Returning `false` rejects immediately before calling `fetch`, preventing already-scheduled
   * `MatrixScheduler` retry timers from dispatching after offline/stop.
   */
  canSend?: () => boolean
}

/** Keep SDK auth/refresh; bound media, room send/redact writes, `/members`, and explicit read/moderation requests, not sync. */
export function boundedMatrixFetch(
  fetcher?: typeof fetch,
  options: BoundedMatrixFetchOptions = {}
): typeof fetch {
  return async (input, init) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url)
    // SDK resetKeyBackup deletes versions it finds after our absence check. Desktop
    // never authorizes deleting an existing backup, even if another Mac just made it.
    const method = init?.method ?? (typeof input === 'object' && 'method' in input ? input.method : 'GET')

    if (method.toUpperCase() === 'DELETE' && /\/_matrix\/client\/[^/]+\/room_keys\/version\//.test(url.pathname)) {
      throw new Error('matrix_recovery_exists')
    }

    // A homeserver may be mounted below a configured path prefix. Thumbnails (the info panel's
    // pictures) get the smaller thumbnail cap; downloads the file cap.
    const thumbnail = url.pathname.includes('/_matrix/client/v1/media/thumbnail/')
    const media = thumbnail || url.pathname.includes('/_matrix/client/v1/media/download/')
    const maxBytes = thumbnail ? MATRIX_ROOM_SHARED_THUMBNAIL_MAX_BYTES : MATRIX_MAX_FILE_BYTES
    // read_markers consults /versions first. Bound both, including response body
    // consumption, without shortening the SDK's long-poll /sync requests.
    const read = url.pathname.endsWith('/read_markers') || url.pathname.endsWith('/_matrix/client/versions')

    const moderation =
      url.pathname.endsWith('/account_data/m.ignored_user_list') ||
      /\/rooms\/[^/]+\/(ban|unban|report\/[^/]+)$/.test(url.pathname)

    const sendWrite = /\/_matrix\/client\/[^/]+\/rooms\/[^/]+\/(?:send|redact)\//.test(url.pathname)
    // Lazy-loaded members (M-C2): a stalled /members must reject, so the SDK clears its
    // member-load promise and the room can be asked again instead of holding a slot forever.
    const members = /\/_matrix\/client\/[^/]+\/rooms\/[^/]+\/members$/.test(url.pathname)
    const isSync = /\/_matrix\/client\/(?:[^/]+\/)*sync$/.test(url.pathname)
    const isMediaUpload =
      /\/_matrix\/(?:client|media)\/[^/]+\/media\/upload(?:\/|$)/.test(url.pathname) ||
      /\/_matrix\/media\/[^/]+\/upload(?:\/|$)/.test(url.pathname)
    const isClientApi = url.pathname.includes('/_matrix/client/') && !isSync && !isMediaUpload

    if (sendWrite && options.canSend && !options.canSend()) {
      throw new DOMException('matrix_offline', 'AbortError')
    }

    const sendTimeoutMs = sendWrite
      ? typeof options.sendTimeoutMs === 'function'
        ? options.sendTimeoutMs(url)
        : (options.sendTimeoutMs ?? MATRIX_SEND_REQUEST_TIMEOUT_MS)
      : undefined

    if (sendWrite && sendTimeoutMs !== undefined && sendTimeoutMs <= 0) {
      throw new DOMException('matrix_send_budget_exhausted', 'TimeoutError')
    }

    const timeoutMs = media
      ? MATRIX_MEDIA_TIMEOUT_MS
      : sendWrite
        ? sendTimeoutMs
        : members
          ? MATRIX_MEMBERS_TIMEOUT_MS
          : read || moderation
            ? 10000
            : isClientApi
              ? MATRIX_DEFAULT_API_TIMEOUT_MS
              : undefined

    const response = await (fetcher ?? fetch)(input, {
      ...init,
      redirect: 'error',
      ...(timeoutMs !== undefined
        ? {
            signal: AbortSignal.any([
              ...(init?.signal ? [init.signal] : []),
              AbortSignal.timeout(timeoutMs)
            ])
          }
        : {})
    })

    if (!media || !response.ok || !response.body) {
      return response
    }

    if (Number(response.headers.get('content-length')) > maxBytes) {
      await response.body.cancel()
      throw new Error('matrix_file_invalid')
    }

    const reader = response.body.getReader()
    let size = 0

    return new Response(
      new ReadableStream<Uint8Array>({
        async pull(controller) {
          try {
            const part = await reader.read()

            if (part.done) {
              controller.close()

              return
            }

            size += part.value.byteLength

            if (size > maxBytes) {
              await reader.cancel()
              throw new Error('matrix_file_invalid')
            }

            controller.enqueue(part.value)
          } catch (error) {
            controller.error(error)
          }
        },
        cancel: reason => reader.cancel(reason)
      }),
      { status: response.status, statusText: response.statusText, headers: response.headers }
    )
  }
}
