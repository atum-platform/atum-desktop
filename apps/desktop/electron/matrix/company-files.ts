import { z } from 'zod'

import type { MatrixCompanyFileRefV1 as MatrixCompanyFileRef } from '../../shared/matrix-company-files'
import { strictWireObject } from '../../shared/strict-wire-object'

import type { NativeGrant } from './authorization'
import { readDomainJson } from './domain'
import { isJsonContentType } from './domain-http'

const UUID = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/u
const ROOM_ID = /^![!-9;-~]{1,255}:[!-~]{1,255}$/u
const EVENT_ID = /^\$[!-~]{1,511}$/u
const TRANSACTION_ID = /^atum-cf-[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/u
const CONTENT_TYPE = /^[A-Za-z0-9!#$&^_.+-]{1,64}\/[A-Za-z0-9!#$&^_.+-]{1,63}$/u
const SHA256 = /^[a-f0-9]{64}$/u
const TOKEN = /^[A-Za-z0-9_-]{43}$/u

const isFileName = (value: string): boolean =>
  value.trim().length > 0 && [...value].length <= 255 &&
  [...value].every(character => character.codePointAt(0)! > 31 && character.codePointAt(0) !== 127)

const UuidSchema = z.string().regex(UUID)
const RoomIdSchema = z.string().regex(ROOM_ID)
const EventIdSchema = z.string().regex(EVENT_ID)
const TransactionIdSchema = z.string().regex(TRANSACTION_ID)
const FileNameSchema = z.string().refine(isFileName)
const ContentTypeSchema = z.string().regex(CONTENT_TYPE)
const ByteSizeSchema = z.int().min(0).max(20 * 1024 * 1024)
const Sha256Schema = z.string().regex(SHA256)
const EtagSchema = z.string().min(1).max(512).regex(/^[!-~]+$/u)
const ResourcePartSchema = z.string().min(1).max(255).regex(/^[!-~]+$/u)

const ReadyResourceSchema = strictWireObject({
  storage: ResourcePartSchema,
  space: ResourcePartSchema,
  opaque: ResourcePartSchema
})

const GrantSchema = strictWireObject({
  token: z.string().regex(TOKEN),
  expiresAtMs: z.int().min(0).max(Number.MAX_SAFE_INTEGER)
})

const FileRefSchema = strictWireObject({
  v: z.literal(1),
  company_id: UuidSchema,
  channel_id: UuidSchema,
  file_id: UuidSchema,
  revision: z.literal(1),
  name: FileNameSchema,
  content_type: ContentTypeSchema,
  size: ByteSizeSchema,
  sha256: Sha256Schema
})

const RequestSchema = z.union([
  strictWireObject({
    action: z.literal('reserve'),
    companyId: UuidSchema,
    channelId: UuidSchema,
    requestId: UuidSchema,
    name: FileNameSchema,
    contentType: ContentTypeSchema,
    size: ByteSizeSchema,
    sha256: Sha256Schema
  }),
  strictWireObject({
    action: z.literal('status'),
    companyId: UuidSchema,
    channelId: UuidSchema,
    requestId: UuidSchema
  }),
  strictWireObject({
    action: z.literal('publish'),
    companyId: UuidSchema,
    channelId: UuidSchema,
    requestId: UuidSchema,
    fileId: UuidSchema,
    revision: z.literal(1),
    roomId: RoomIdSchema,
    eventId: EventIdSchema,
    matrixTransactionId: TransactionIdSchema
  }),
  strictWireObject({
    action: z.literal('download'),
    companyId: UuidSchema,
    channelId: UuidSchema,
    fileId: UuidSchema,
    revision: z.literal(1)
  })
])

export type MatrixCompanyFileErrorCode =
  | 'invalid'
  | 'authentication'
  | 'denied'
  | 'missing'
  | 'conflict'
  | 'limit'
  | 'unavailable'
  | 'unsupported'
  | 'cancelled'

export type MatrixCompanyFileFailureReason =
  | 'invalid'
  | 'denied'
  | 'revoked'
  | 'not_found'
  | 'space_preparing'
  | 'upload_incomplete'
  | 'upload_unknown'
  | 'version_conflict'
  | 'limit'
  | 'provider_unavailable'

/** Closed error vocabulary for the native-only company Drive adapter. */
export class MatrixCompanyFileError extends Error {
  constructor(
    readonly code: MatrixCompanyFileErrorCode,
    readonly retryAfterSeconds?: number,
    readonly reason?: MatrixCompanyFileFailureReason
  ) {
    super(reason === 'space_preparing'
      ? 'matrix_company_file_preparing'
      : reason === 'revoked' || reason === 'denied'
        ? 'matrix_company_file_denied'
        : reason === 'not_found'
          ? 'matrix_company_file_missing'
          : reason === 'version_conflict'
            ? 'matrix_company_file_version_conflict'
            : code === 'unsupported'
              ? 'matrix_company_file_unsupported'
            : `matrix_company_file_${code}`)
  }
}

export interface MatrixCompanyFileReserveRequest {
  action: 'reserve'
  companyId: string
  channelId: string
  requestId: string
  name: string
  contentType: string
  size: number
  sha256: string
}

export interface MatrixCompanyFileStatusRequest {
  action: 'status'
  companyId: string
  channelId: string
  requestId: string
}

export interface MatrixCompanyFilePublishRequest {
  action: 'publish'
  companyId: string
  channelId: string
  requestId: string
  fileId: string
  revision: 1
  roomId: string
  eventId: string
  matrixTransactionId: string
}

export interface MatrixCompanyFileDownloadRequest {
  action: 'download'
  companyId: string
  channelId: string
  fileId: string
  revision: 1
}

export type MatrixCompanyFileRequest =
  | MatrixCompanyFileReserveRequest
  | MatrixCompanyFileStatusRequest
  | MatrixCompanyFilePublishRequest
  | MatrixCompanyFileDownloadRequest

export interface MatrixCompanyFileGrant {
  token: string
  expiresAtMs: number
}

export interface MatrixCompanyFileNativeGrant {
  /** Native-only raw grant. It never crosses the renderer boundary or enters a journal. */
  nativeGrant: string
  expiresAtMs: number
}

export interface MatrixCompanyFileReserved {
  schemaVersion: 1
  state: 'reserved'
  requestId: string
  file: MatrixCompanyFileRef
  serverUrl: string
  uploadGrant: MatrixCompanyFileNativeGrant
}

export interface MatrixCompanyFileStatusReady {
  schemaVersion: 1
  state: 'ready'
  requestId: string
  file: MatrixCompanyFileRef
  resource: { storage: string; space: string; opaque: string }
  etag: string
}

export interface MatrixCompanyFileStatusPublished {
  schemaVersion: 1
  state: 'published'
  requestId: string
  file: MatrixCompanyFileRef
  roomId: string
  eventId: string
  matrixTransactionId: string
  resource?: { storage: string; space: string; opaque: string }
  etag?: string
}

export interface MatrixCompanyFileStatusPending {
  schemaVersion: 1
  state: 'reserved' | 'writing' | 'unknown' | 'cancelled'
  requestId: string
  file: MatrixCompanyFileRef
}

export type MatrixCompanyFileStatus =
  | MatrixCompanyFileStatusReady
  | MatrixCompanyFileStatusPublished
  | MatrixCompanyFileStatusPending

export interface MatrixCompanyFilePublished {
  schemaVersion: 1
  state: 'published'
  file: MatrixCompanyFileRef
  roomId: string
  eventId: string
  matrixTransactionId: string
}

export interface MatrixCompanyFileDownloadGrant {
  schemaVersion: 1
  state: 'ready'
  file: MatrixCompanyFileRef
  serverUrl: string
  downloadGrant: MatrixCompanyFileNativeGrant
}

export type MatrixCompanyFileValue =
  | MatrixCompanyFileReserved
  | MatrixCompanyFileStatus
  | MatrixCompanyFilePublished
  | MatrixCompanyFileDownloadGrant

function invalid(): never {
  throw new MatrixCompanyFileError('invalid')
}

/** No renderer URL, bearer, principal, provider object, or filesystem handle is admitted. */
export function parseMatrixCompanyFileRequest(value: unknown): MatrixCompanyFileRequest {
  const parsed = RequestSchema.safeParse(value)

  return parsed.success ? parsed.data : invalid()
}

function parseFile(value: unknown, companyId: string, channelId: string): MatrixCompanyFileRef {
  const parsed = FileRefSchema.safeParse(value)

  if (!parsed.success || parsed.data.company_id !== companyId || parsed.data.channel_id !== channelId) {
    return invalid()
  }

  return parsed.data
}

function parseGrant(value: unknown): MatrixCompanyFileGrant {
  const parsed = GrantSchema.safeParse(value)

  return parsed.success ? parsed.data : invalid()
}

function parseServerUrl(value: unknown): string {
  if (typeof value !== 'string' || value.length > 2048) {
    return invalid()
  }

  try {
    const url = new URL(value)

    if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash ||
      !/^[A-Za-z0-9.-]+$/u.test(url.hostname)) {
      return invalid()
    }

    return url.origin
  } catch {
    return invalid()
  }
}

const StatusReadySchema = strictWireObject({
  schemaVersion: z.literal(1),
  state: z.literal('ready'),
  requestId: UuidSchema,
  file: z.unknown(),
  resource: ReadyResourceSchema,
  etag: EtagSchema
})

const StatusPublishedPlainSchema = strictWireObject({
  schemaVersion: z.literal(1),
  state: z.literal('published'),
  requestId: UuidSchema,
  file: z.unknown(),
  roomId: RoomIdSchema,
  eventId: EventIdSchema,
  matrixTransactionId: TransactionIdSchema
})

const StatusPublishedWithResourceSchema = strictWireObject({
  schemaVersion: z.literal(1),
  state: z.literal('published'),
  requestId: UuidSchema,
  file: z.unknown(),
  roomId: RoomIdSchema,
  eventId: EventIdSchema,
  matrixTransactionId: TransactionIdSchema,
  resource: ReadyResourceSchema,
  etag: EtagSchema
})

const StatusPendingSchema = strictWireObject({
  schemaVersion: z.literal(1),
  state: z.enum(['reserved', 'writing', 'unknown', 'cancelled']),
  requestId: UuidSchema,
  file: z.unknown()
})

const StatusSchema = z.union([
  StatusReadySchema,
  StatusPublishedWithResourceSchema,
  StatusPublishedPlainSchema,
  StatusPendingSchema
])

const ReserveResponseSchema = strictWireObject({
  schemaVersion: z.literal(1),
  state: z.literal('reserved'),
  requestId: UuidSchema,
  file: z.unknown(),
  serverUrl: z.unknown(),
  uploadGrant: z.unknown()
})

const PublishResponseSchema = strictWireObject({
  schemaVersion: z.literal(1),
  state: z.literal('published'),
  file: z.unknown(),
  roomId: RoomIdSchema,
  eventId: EventIdSchema,
  matrixTransactionId: TransactionIdSchema
})

const DownloadResponseSchema = strictWireObject({
  schemaVersion: z.literal(1),
  state: z.literal('ready'),
  file: z.unknown(),
  serverUrl: z.unknown(),
  downloadGrant: z.unknown()
})

const PlatformErrorEnvelopeSchema = strictWireObject({
  schemaVersion: z.literal(1),
  status: z.int(),
  headers: z.union([
    strictWireObject({ cacheControl: z.literal('no-store') }),
    strictWireObject({ cacheControl: z.literal('no-store'), retryAfterSeconds: z.int().min(1).max(86400) })
  ]),
  body: strictWireObject({
    errcode: z.enum(['matrix_invalid', 'matrix_denied', 'matrix_not_found', 'matrix_conflict', 'matrix_limit', 'matrix_unavailable']),
    reason: z.enum(['invalid', 'denied', 'revoked', 'not_found', 'space_preparing', 'upload_incomplete', 'upload_unknown', 'version_conflict', 'limit', 'provider_unavailable'])
  })
})

function status(value: unknown, input: MatrixCompanyFileReserveRequest | MatrixCompanyFileStatusRequest): MatrixCompanyFileStatus {
  const parsed = StatusSchema.safeParse(value)

  if (!parsed.success || parsed.data.requestId !== input.requestId) {
    return invalid()
  }

  const row = parsed.data

  // A reserve reply in this state must have passed ReserveResponseSchema with a grant.
  if (input.action === 'reserve' && row.state === 'reserved') { return invalid() }

  const file = parseFile(row.file, input.companyId, input.channelId)

  if (row.state === 'ready') {
    return { schemaVersion: 1, state: 'ready', requestId: input.requestId, file, resource: row.resource, etag: row.etag }
  }

  if (row.state === 'published') {
    if (row.matrixTransactionId !== `atum-cf-${input.requestId}`) {
      return invalid()
    }

    return {
      schemaVersion: 1,
      state: 'published',
      requestId: input.requestId,
      file,
      roomId: row.roomId,
      eventId: row.eventId,
      matrixTransactionId: row.matrixTransactionId,
      ...('resource' in row ? { resource: row.resource, etag: row.etag } : {})
    }
  }

  return { schemaVersion: 1, state: row.state, requestId: input.requestId, file }
}

function response(value: unknown, input: MatrixCompanyFileRequest): MatrixCompanyFileValue {
  if (input.action === 'reserve') {
    const reserved = ReserveResponseSchema.safeParse(value)

    if (!reserved.success) {
      return status(value, input)
    }

    if (reserved.data.requestId !== input.requestId) {
      return invalid()
    }

    const file = parseFile(reserved.data.file, input.companyId, input.channelId)

    if (file.name !== input.name || file.content_type !== input.contentType || file.size !== input.size || file.sha256 !== input.sha256) {
      return invalid()
    }

    const uploadGrant = parseGrant(reserved.data.uploadGrant)

    return {
      schemaVersion: 1,
      state: 'reserved',
      requestId: input.requestId,
      file,
      serverUrl: parseServerUrl(reserved.data.serverUrl),
      uploadGrant: { expiresAtMs: uploadGrant.expiresAtMs, nativeGrant: uploadGrant.token }
    }
  }

  if (input.action === 'status') {
    return status(value, input)
  }

  if (input.action === 'publish') {
    const parsed = PublishResponseSchema.safeParse(value)

    if (!parsed.success || parsed.data.roomId !== input.roomId || parsed.data.eventId !== input.eventId ||
      parsed.data.matrixTransactionId !== input.matrixTransactionId) {
      return invalid()
    }

    const file = parseFile(parsed.data.file, input.companyId, input.channelId)

    if (file.file_id !== input.fileId || file.revision !== input.revision) {
      return invalid()
    }

    return { schemaVersion: 1, state: 'published', file, roomId: input.roomId, eventId: input.eventId, matrixTransactionId: input.matrixTransactionId }
  }

  const parsed = DownloadResponseSchema.safeParse(value)

  if (!parsed.success) {
    return invalid()
  }

  const file = parseFile(parsed.data.file, input.companyId, input.channelId)

  if (file.file_id !== input.fileId || file.revision !== input.revision) {
    return invalid()
  }

  const downloadGrant = parseGrant(parsed.data.downloadGrant)

  return {
    schemaVersion: 1,
    state: 'ready',
    file,
    serverUrl: parseServerUrl(parsed.data.serverUrl),
    downloadGrant: { expiresAtMs: downloadGrant.expiresAtMs, nativeGrant: downloadGrant.token }
  }
}

async function platformError(response: Response): Promise<never> {
  if (response.status === 401) {
    await response.body?.cancel()
    throw new MatrixCompanyFileError('authentication')
  }

  const code = ({ 400: 'invalid', 403: 'denied', 404: 'missing', 409: 'conflict', 429: 'limit', 503: 'unavailable' } as const)[response.status]

  if (!code || !isJsonContentType(response)) {
    await response.body?.cancel()
    throw new MatrixCompanyFileError('unavailable')
  }

  try {
    const parsed = PlatformErrorEnvelopeSchema.safeParse(await readDomainJson(response, 16_384))

    if (!parsed.success || parsed.data.status !== response.status) {
      throw new Error('invalid')
    }

    const retry = 'retryAfterSeconds' in parsed.data.headers ? parsed.data.headers.retryAfterSeconds : undefined

    throw new MatrixCompanyFileError(
      code,
      code === 'limit' ? retry : undefined,
      parsed.data.body.reason
    )
  } catch (error) {
    if (error instanceof MatrixCompanyFileError) {
      throw error
    }

    throw new MatrixCompanyFileError('unavailable')
  }
}

/**
 * Fixed configured domain route only. The platform creates ingress grants; this
 * adapter keeps their raw values in the main process rather than widening IPC.
 */
export async function requestMatrixCompanyFile(
  resource: string,
  grant: NativeGrant,
  value: MatrixCompanyFileRequest,
  signal: AbortSignal
): Promise<MatrixCompanyFileValue> {
  const input = parseMatrixCompanyFileRequest(value)
  const path = input.action === 'reserve'
    ? `/companies/${input.companyId}/channels/${input.channelId}/files`
    : input.action === 'status'
      ? `/companies/${input.companyId}/channels/${input.channelId}/files/by-request/${input.requestId}`
      : input.action === 'publish'
        ? `/companies/${input.companyId}/channels/${input.channelId}/files/${input.fileId}/publish`
        : `/companies/${input.companyId}/channels/${input.channelId}/files/${input.fileId}/download`
  const read = input.action === 'status'
  const body = input.action === 'reserve'
    ? { requestId: input.requestId, name: input.name, contentType: input.contentType, size: input.size, sha256: input.sha256 }
    : input.action === 'publish'
      ? { requestId: input.requestId, fileId: input.fileId, revision: input.revision, roomId: input.roomId, eventId: input.eventId, matrixTransactionId: input.matrixTransactionId }
      : input.action === 'download' ? { revision: input.revision } : undefined
  signal.throwIfAborted()
  let responseValue: Response
  try {
    responseValue = await fetch(`${resource}${path}`, {
      method: read ? 'GET' : 'POST',
      headers: {
        Authorization: `Bearer ${grant.accessToken}`,
        Accept: 'application/json',
        ...(!read ? { 'Content-Type': 'application/json' } : {})
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
      redirect: 'error',
      credentials: 'omit',
      cache: 'no-store',
      signal
    })
  } catch {
    throw new MatrixCompanyFileError(signal.aborted ? 'cancelled' : 'unavailable')
  }
  if (responseValue.status !== 200) {
    return platformError(responseValue)
  }
  if (!isJsonContentType(responseValue)) {
    await responseValue.body?.cancel()
    throw new MatrixCompanyFileError('unavailable')
  }
  try {
    const parsed = response(await readDomainJson(responseValue, 64 * 1024), input)
    signal.throwIfAborted()
    return parsed
  } catch (error) {
    if (error instanceof MatrixCompanyFileError) {
      throw error
    }
    throw new MatrixCompanyFileError('unavailable')
  }
}
