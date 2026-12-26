import { randomUUID } from 'node:crypto'

import { z } from 'zod'

import {
  type MatrixCompanyFileAudience,
  matrixCompanyFileRef,
  type MatrixCompanyFileRefV2
} from '../../shared/matrix-company-files'
import { strictWireObject } from '../../shared/strict-wire-object'

import type { NativeGrant } from './authorization'
import { MatrixCompanyFileError } from './company-files'
import { readDomainJson } from './domain'
import { isJsonContentType } from './domain-http'

const UUID = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/u
const CONTENT_TYPE = /^[A-Za-z0-9!#$&^_.+-]{1,64}\/[A-Za-z0-9!#$&^_.+-]{1,63}$/u
const SHA256 = /^[a-f0-9]{64}$/u

const UuidSchema = z.string().regex(UUID)
const GenerationSchema = z.int().min(1)

const AudienceSchema = z.union([
  strictWireObject({ kind: z.literal('channel'), channel_id: UuidSchema, visibility: z.enum(['public', 'private']) }),
  strictWireObject({ kind: z.literal('conversation'), conversation_id: UuidSchema })
])

const RequestV2Schema = z.union([
  strictWireObject({
    action: z.literal('reserve-v2'),
    companyId: UuidSchema,
    audience: AudienceSchema,
    viewerAdmissionEpoch: GenerationSchema,
    audienceGeneration: GenerationSchema,
    requestId: UuidSchema,
    name: z.string().refine(v => v.trim().length > 0 && [...v].length <= 255),
    contentType: z.string().regex(CONTENT_TYPE),
    size: z.int().min(0).max(20 * 1024 * 1024),
    sha256: z.string().regex(SHA256)
  }),
  strictWireObject({
    action: z.literal('status-v2'),
    companyId: UuidSchema,
    audience: AudienceSchema,
    viewerAdmissionEpoch: GenerationSchema,
    audienceGeneration: GenerationSchema,
    file: z.unknown()
  }),
  strictWireObject({
    action: z.enum(['publish-v2', 'download-v2']),
    companyId: UuidSchema,
    audience: AudienceSchema,
    viewerAdmissionEpoch: GenerationSchema,
    audienceGeneration: GenerationSchema,
    file: z.unknown(),
    requestId: UuidSchema
  })
])

const ReserveV2ResponseSchema = strictWireObject({
  schemaVersion: z.literal(2),
  file: z.unknown(),
  uploadSessionId: UuidSchema,
  audienceGeneration: GenerationSchema,
  replayed: z.boolean()
})

const PublishV2ResponseSchema = strictWireObject({
  schemaVersion: z.literal(2),
  file: z.unknown(),
  status: z.literal('ready'),
  audienceGeneration: GenerationSchema,
  replayed: z.boolean()
})

const StatusV2ResponseSchema = strictWireObject({
  schemaVersion: z.literal(2),
  fileId: UuidSchema,
  status: z.enum(['reserved', 'uploading', 'ready', 'failed']),
  audienceGeneration: GenerationSchema,
  viewerAdmissionEpoch: GenerationSchema
})

const DownloadV2ResponseSchema = strictWireObject({
  schemaVersion: z.literal(2),
  fileId: UuidSchema,
  downloadGrantId: UuidSchema,
  expiresAt: z.int().min(1),
  audienceGeneration: GenerationSchema,
  viewerAdmissionEpoch: GenerationSchema,
  replayed: z.boolean()
})

const PlatformErrorV2Schema = strictWireObject({
  schemaVersion: z.literal(2),
  status: z.int(),
  headers: strictWireObject({ cacheControl: z.literal('no-store') }),
  body: strictWireObject({
    errcode: z.unknown(),
    reason: z.enum([
      'audience_revoked', 'target_mismatch', 'admission_epoch_stale', 'audience_generation_stale',
      'preview_scope_mismatch', 'preview_unavailable', 'provider_unavailable'
    ])
  })
})

export interface MatrixCompanyFileAuthorityV2 {
  companyId: string
  audience: MatrixCompanyFileAudience
  viewerAdmissionEpoch: number
  audienceGeneration: number
}

interface AuthorityFields extends MatrixCompanyFileAuthorityV2 {
  file: MatrixCompanyFileRefV2
}

export type MatrixCompanyFileRequestV2 =
  | (MatrixCompanyFileAuthorityV2 & {
      action: 'reserve-v2'
      requestId: string
      name: string
      contentType: string
      size: number
      sha256: string
    })
  | (AuthorityFields & { action: 'publish-v2'; requestId: string })
  | (AuthorityFields & { action: 'status-v2' })
  | (AuthorityFields & { action: 'download-v2'; requestId: string })

export type MatrixCompanyFileValueV2 =
  | {
      schemaVersion: 2
      state: 'reserved'
      file: MatrixCompanyFileRefV2
      uploadSessionId: string
      audienceGeneration: number
      replayed: boolean
    }
  | {
      schemaVersion: 2
      state: 'ready'
      file: MatrixCompanyFileRefV2
      audienceGeneration: number
      replayed: boolean
    }
  | {
      schemaVersion: 2
      state: 'reserved' | 'uploading' | 'ready' | 'failed'
      fileId: string
      audienceGeneration: number
      viewerAdmissionEpoch: number
    }
  | {
      schemaVersion: 2
      state: 'download'
      fileId: string
      downloadGrantId: string
      expiresAtMs: number
      audienceGeneration: number
      viewerAdmissionEpoch: number
      replayed: boolean
    }

function invalid(): never {
  throw new MatrixCompanyFileError('invalid')
}

function sameAudience(left: MatrixCompanyFileAudience, right: MatrixCompanyFileAudience): boolean {
  return left.kind === 'channel' && right.kind === 'channel'
    ? left.channel_id === right.channel_id && left.visibility === right.visibility
    : left.kind === 'conversation' && right.kind === 'conversation' && left.conversation_id === right.conversation_id
}

function sameFile(left: MatrixCompanyFileRefV2, right: MatrixCompanyFileRefV2): boolean {
  return left.v === right.v && left.company_id === right.company_id && sameAudience(left.audience, right.audience) &&
    left.file_id === right.file_id && left.revision === right.revision && left.name === right.name &&
    left.content_type === right.content_type && left.size === right.size && left.sha256 === right.sha256
}

export function parseMatrixCompanyFileRequestV2(value: unknown): MatrixCompanyFileRequestV2 {
  const parsed = RequestV2Schema.safeParse(value)

  if (!parsed.success) {return invalid()}

  const data = parsed.data

  if (data.action === 'reserve-v2') {
    return data as MatrixCompanyFileRequestV2
  }

  const file = matrixCompanyFileRef(data.file)

  if (!file || file.v !== 2 || file.company_id !== data.companyId || !sameAudience(file.audience, data.audience as MatrixCompanyFileAudience)) {return invalid()}

  return { ...data, file } as MatrixCompanyFileRequestV2
}

function response(value: unknown, input: MatrixCompanyFileRequestV2): MatrixCompanyFileValueV2 {
  if (input.action === 'reserve-v2') {
    const parsed = ReserveV2ResponseSchema.safeParse(value)
    const file = parsed.success ? matrixCompanyFileRef(parsed.data.file) : null

    if (!parsed.success || !file || file.v !== 2 || file.company_id !== input.companyId ||
        !sameAudience(file.audience, input.audience) || parsed.data.audienceGeneration !== input.audienceGeneration ||
        file.name !== input.name || file.content_type !== input.contentType ||
        file.size !== input.size || file.sha256 !== input.sha256) {return invalid()}

    return { schemaVersion: 2, state: 'reserved', file, uploadSessionId: parsed.data.uploadSessionId,
      audienceGeneration: parsed.data.audienceGeneration, replayed: parsed.data.replayed }
  }

  if (input.action === 'publish-v2') {
    const parsed = PublishV2ResponseSchema.safeParse(value)
    const file = parsed.success ? matrixCompanyFileRef(parsed.data.file) : null

    if (!parsed.success || !file || file.v !== 2 || !sameFile(file, input.file) ||
        parsed.data.audienceGeneration !== input.audienceGeneration) {return invalid()}

    return { schemaVersion: 2, state: 'ready', file, audienceGeneration: parsed.data.audienceGeneration, replayed: parsed.data.replayed }
  }

  if (input.action === 'status-v2') {
    const parsed = StatusV2ResponseSchema.safeParse(value)

    if (!parsed.success || parsed.data.fileId !== input.file.file_id ||
        parsed.data.audienceGeneration !== input.audienceGeneration ||
        parsed.data.viewerAdmissionEpoch !== input.viewerAdmissionEpoch) {return invalid()}

    return { schemaVersion: 2, state: parsed.data.status, fileId: parsed.data.fileId,
      audienceGeneration: parsed.data.audienceGeneration, viewerAdmissionEpoch: parsed.data.viewerAdmissionEpoch }
  }

  const parsed = DownloadV2ResponseSchema.safeParse(value)

  if (!parsed.success || parsed.data.fileId !== input.file.file_id ||
      parsed.data.audienceGeneration !== input.audienceGeneration ||
      parsed.data.viewerAdmissionEpoch !== input.viewerAdmissionEpoch) {return invalid()}

  return { schemaVersion: 2, state: 'download', fileId: parsed.data.fileId, downloadGrantId: parsed.data.downloadGrantId,
    expiresAtMs: parsed.data.expiresAt * 1000, audienceGeneration: parsed.data.audienceGeneration,
    viewerAdmissionEpoch: parsed.data.viewerAdmissionEpoch, replayed: parsed.data.replayed }
}

async function platformError(responseValue: Response): Promise<never> {
  if (responseValue.status === 401) {
    await responseValue.body?.cancel()
    throw new MatrixCompanyFileError('authentication')
  }

  if (responseValue.status === 404) {
    await responseValue.body?.cancel()
    throw new MatrixCompanyFileError('unsupported')
  }

  const code = ({ 400: 'invalid', 403: 'denied', 409: 'conflict', 429: 'limit', 503: 'unavailable' } as const)[responseValue.status]

  if (!code || !isJsonContentType(responseValue)) {
    await responseValue.body?.cancel()
    throw new MatrixCompanyFileError('unavailable')
  }

  try {
    const parsed = PlatformErrorV2Schema.safeParse(await readDomainJson(responseValue, 16_384))

    if (!parsed.success || parsed.data.status !== responseValue.status) {invalid()}

    const { reason } = parsed.data.body

    throw new MatrixCompanyFileError(code, undefined, reason === 'audience_revoked' ? 'revoked' :
      reason === 'provider_unavailable' ? 'provider_unavailable' : 'version_conflict')
  } catch (error) {
    if (error instanceof MatrixCompanyFileError) {throw error}
    throw new MatrixCompanyFileError('unavailable')
  }
}

export async function requestMatrixCompanyFileV2(
  resource: string,
  grant: NativeGrant,
  value: MatrixCompanyFileRequestV2,
  signal: AbortSignal
): Promise<MatrixCompanyFileValueV2> {
  const input = parseMatrixCompanyFileRequestV2(value)
  const fileId = input.action === 'reserve-v2' ? undefined : input.file.file_id

  const operation = input.action === 'reserve-v2' ? 'reserve' : input.action === 'publish-v2' ? 'publish'
    : input.action === 'status-v2' ? 'status' : 'download-grant'

  const path = `/companies/${input.companyId}/files${fileId ? `/${fileId}` : ''}/${operation}`

  const body = input.action === 'reserve-v2'
    ? { requestId: input.requestId, companyId: input.companyId, audience: input.audience,
        viewerAdmissionEpoch: input.viewerAdmissionEpoch, audienceGeneration: input.audienceGeneration,
        name: input.name, contentType: input.contentType, size: input.size, sha256: input.sha256 }
    : input.action === 'status-v2'
      ? { file: input.file, viewerAdmissionEpoch: input.viewerAdmissionEpoch,
          audienceGeneration: input.audienceGeneration }
      : { requestId: input.requestId, file: input.file, viewerAdmissionEpoch: input.viewerAdmissionEpoch,
          audienceGeneration: input.audienceGeneration }

  signal.throwIfAborted()
  let responseValue: Response

  try {
    responseValue = await fetch(`${resource}${path}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${grant.accessToken}`, Accept: 'application/json',
        'Content-Type': 'application/json', 'Atum-Company-Wire': '1.5' },
      body: JSON.stringify(body), redirect: 'error', credentials: 'omit', cache: 'no-store', signal
    })
  } catch {
    throw new MatrixCompanyFileError(signal.aborted ? 'cancelled' : 'unavailable')
  }

  if (responseValue.status !== 200) {return platformError(responseValue)}

  if (!responseValue.headers.get('content-type')?.startsWith('application/json')) {
    await responseValue.body?.cancel()
    throw new MatrixCompanyFileError('unavailable')
  }

  return response(await readDomainJson(responseValue, 64 * 1024), input)
}

export const newCompanyFileRequestId = () => randomUUID()
