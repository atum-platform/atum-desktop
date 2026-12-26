import { z } from 'zod'

import type { MatrixDriveProgress } from '../../shared/matrix-drive'

/** Wire boundary shared by the native receiver and the canonical 1.1 conformance tests. */
export const MATRIX_DRIVE_FRAME_BYTES = 16_384
export const MATRIX_DRIVE_FACT_FEATURES = ['progress', 'sync', 'quota', 'exclusions', 'file_status'] as const
const features = [...MATRIX_DRIVE_FACT_FEATURES, 'trash'] as const
export type MatrixDriveEngineFeature = (typeof MATRIX_DRIVE_FACT_FEATURES)[number] | 'trash'

export interface MatrixDriveSync {
  lastSyncAt: number
  conflicts: number
  errors: number
  excluded: number
}
export interface MatrixDriveFrameContext {
  phase: 'awaiting_hello' | 'hello' | 'started'
  offered: readonly string[]
  accepted: readonly string[]
  issuer: string
  origin: string
  previousProgress?: MatrixDriveProgress
  lastSyncAt?: number
  pending?: { requestId: string; kind: 'trash' | 'trash_result'; id?: string; after?: string }
}

function reject(code: string): never {
  throw new Error(code)
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function hasControl(value: string): boolean {
  return [...value].some(character => {
    const code = character.codePointAt(0)!

    return code < 0x20 || (code >= 0x7f && code <= 0x9f)
  })
}

const zSafeNonNegInt = z
  .number({ error: 'number_range' })
  .int({ error: 'number_range' })
  .min(0, { error: 'number_range' })
  .max(Number.MAX_SAFE_INTEGER, { error: 'number_range' })

const zHandle = z.string({ error: 'handle' }).regex(/^[A-Za-z0-9_-]{1,64}$/, { error: 'handle' })

const zFeature = z.enum(features, { error: 'feature_unknown' })

const FeaturesSchema = z
  .array(z.unknown(), { error: 'field_type' })
  .max(8, { error: 'feature_limit' })
  .pipe(z.array(zFeature))
  .refine(items => new Set(items).size === items.length, { error: 'feature_duplicate' })

const CredentialSchema = z.strictObject(
  {
    accessToken: z
      .string({ error: 'credential_token' })
      .min(1, { error: 'credential_token' })
      .max(4096, { error: 'credential_token' })
      .refine(
        token =>
          ![...token].some(character => {
            const code = character.codePointAt(0)!

            return /\s/.test(character) || code < 0x20 || code === 0x7f
          }),
        { error: 'credential_token' }
      ),
    expiresAt: zSafeNonNegInt.exactOptional()
  },
  { error: 'object' }
)

const FileStatusSchema = z.strictObject({
  kind: z.literal('file_status'),
  path: z
    .string({ error: 'file_status_path' })
    .min(1, { error: 'file_status_path' })
    .refine(
      value =>
        Buffer.byteLength(value) <= 4096 &&
        !/^[\\/]|^[a-zA-Z]:/u.test(value) &&
        !value.includes('\\') &&
        !hasControl(value) &&
        !value.split('/').some(part => !part || part.startsWith('.')),
      { error: 'file_status_path' }
    ),
  state: z.enum(['conflict', 'error', 'uploading', 'clear'], { error: 'enum' })
})

const ProgressCounterSchema = z
  .strictObject({ done: zSafeNonNegInt, total: zSafeNonNegInt }, { error: 'object' })
  .refine(counter => counter.done <= counter.total, { error: 'counter_total' })

// The wire contract checks each counter (including regression) before the
// next field. Validate the closed envelope first and decode in that order.
const ProgressSchema = z.strictObject({
  kind: z.literal('progress'),
  active: z.boolean({ error: 'field_type' }),
  files: z.unknown(),
  bytes: z.unknown(),
  etaSeconds: z.unknown(),
  direction: z.unknown()
})
const zEta = zSafeNonNegInt.nullable()
const zDirection = z.enum(['up', 'down', 'mixed'], { error: 'enum' })

const SyncSchema = z.strictObject({
  kind: z.literal('sync'),
  lastSyncAt: zSafeNonNegInt,
  conflicts: zSafeNonNegInt,
  errors: zSafeNonNegInt,
  excluded: zSafeNonNegInt
})

const QuotaSchema = z.strictObject({
  kind: z.literal('quota'),
  total: zSafeNonNegInt,
  used: zSafeNonNegInt,
  remaining: zSafeNonNegInt,
  state: z.unknown()
})
const zQuotaState = z.enum(['normal', 'nearing', 'critical', 'exceeded'], { error: 'enum' })

const ExclusionPatternSchema = z
  .string({ error: 'exclusion_pattern' })
  .min(1, { error: 'exclusion_pattern' })
  .refine(
    pattern =>
      Buffer.byteLength(pattern) <= 256 &&
      !/^[\\/]|^[a-zA-Z]:/.test(pattern) &&
      !hasControl(pattern) &&
      !pattern.split(/[\\/]/).includes('..'),
    { error: 'exclusion_pattern' }
  )

const ExclusionsSchema = z.strictObject({
  kind: z.literal('exclusions'),
  patterns: z
    .array(z.unknown(), { error: 'field_type' })
    .min(1, { error: 'exclusion_limit' })
    .max(256, { error: 'exclusion_limit' })
    .pipe(z.array(ExclusionPatternSchema))
    .refine(patterns => new Set(patterns).size === patterns.length, { error: 'exclusion_duplicate' })
})

const trashItemSchema = (ids: Set<string>) => z.strictObject(
  {
    id: zHandle.refine(id => !ids.has(id), { error: 'trash_duplicate' }),
    name: z
      .string({ error: 'trash_name' })
      .min(1, { error: 'trash_name' })
      .refine(
        name =>
          !['.', '..'].includes(name) &&
          Buffer.byteLength(name) <= 255 &&
          !/[\\/]/.test(name) &&
          !hasControl(name),
        { error: 'trash_name' }
      ),
    deletedAt: zSafeNonNegInt,
    size: zSafeNonNegInt,
    type: z.enum(['file', 'folder'], { error: 'enum' })
  },
  { error: 'object' }
)

const TrashEnvelopeSchemas: Record<
  'trash' | 'trash_result' | 'trash_restore' | 'trash_list',
  z.ZodType<{ requestId: string }>
> = {
  trash: z.strictObject({ kind: z.literal('trash'), requestId: zHandle, items: z.unknown(), next: zHandle.exactOptional() }),
  trash_result: z.strictObject({ kind: z.literal('trash_result'), requestId: zHandle, id: zHandle, result: z.unknown() }),
  trash_restore: z.strictObject({ kind: z.literal('trash_restore'), requestId: zHandle, id: zHandle }),
  trash_list: z.strictObject({ kind: z.literal('trash_list'), requestId: zHandle, after: zHandle.exactOptional() })
}

const TrashResultValueSchema = z.enum(['restored', 'renamed', 'not_found', 'no_room', 'failed'], { error: 'enum' })

function parseFrame<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value)

  if (result.success) {
    return result.data
  }

  const issues = result.error.issues

  // Match legacy `keys()` precedence: unknown keys -> missing required keys -> field errors.
  if (issues.some(issue => issue.code === 'unrecognized_keys')) {
    reject('field_unknown')
  }

  if (isPlainRecord(value) && issues.some(issue => issue.path.length === 1 && !Object.hasOwn(value, issue.path[0]!))) {
    reject('field_type')
  }

  reject(issues[0]?.message ?? 'field_type')
}

export function matrixDriveFrameFeatures(value: unknown): MatrixDriveEngineFeature[] {
  return [...parseFrame(FeaturesSchema, value)]
}

/** Cap each complete or pending line, not an OS read containing several valid frames. */
export class MatrixDriveFrameReader {
  private pending = Buffer.alloc(0)
  private failed = false

  push(chunk: Buffer): Record<string, unknown>[] {
    if (this.failed) {
      reject('protocol')
    }

    const frames: Record<string, unknown>[] = []

    try {
      let start = 0

      while (start < chunk.length) {
        const end = chunk.indexOf(10, start)
        const complete = end !== -1
        const part = chunk.subarray(start, complete ? end : chunk.length)

        if (this.pending.length + part.length + (complete ? 1 : 0) > MATRIX_DRIVE_FRAME_BYTES) {
          reject('line_cap')
        }

        const line = this.pending.length ? Buffer.concat([this.pending, part]) : part

        if (!complete) {
          this.pending = Buffer.from(line)

          break
        }

        this.pending = Buffer.alloc(0)

        if (line.at(-1) === 13) {
          reject('line_ending')
        }

        let decoded: string

        try {
          decoded = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(line)
        } catch {
          reject('utf8')
        }

        let value: unknown

        try {
          value = JSON.parse(decoded)
        } catch {
          reject('json')
        }

        if (!isPlainRecord(value)) {
          reject('object')
        }

        frames.push(value)
        start = end + 1
      }

      return frames
    } catch (error) {
      this.pending = Buffer.alloc(0)
      this.failed = true
      throw error
    }
  }
}

/** Legacy fields retain their existing receiver guards; only extensions add strict schemas. */
export function validateMatrixDriveFrame(
  message: Record<string, unknown>,
  context: MatrixDriveFrameContext,
  direction: 'engine_to_app' | 'app_to_engine' = 'engine_to_app'
): void {
  const kind = message.kind

  if (kind === 'hello') {
    if (direction !== 'engine_to_app') {
      reject('direction')
    }

    if (context.phase !== 'awaiting_hello') {
      reject('phase')
    }

    if (message.protocol !== 1) {
      reject('protocol_version')
    }

    if (
      message.issuer !== context.issuer ||
      typeof message.origin !== 'string' ||
      message.origin.replace(/\/$/, '') !== context.origin
    ) {
      reject('identity_mismatch')
    }

    if (Object.hasOwn(message, 'features')) {
      matrixDriveFrameFeatures(message.features)
    }

    return
  }

  if (kind === 'start') {
    if (direction !== 'app_to_engine') {
      reject('direction')
    }

    if (context.phase !== 'hello') {
      reject('phase')
    }

    if (Object.hasOwn(message, 'features')) {
      if (matrixDriveFrameFeatures(message.features).some(feature => !context.offered.includes(feature))) {
        reject('feature_not_offered')
      }
    }

    if (Object.hasOwn(message, 'credential')) {
      parseFrame(CredentialSchema, message.credential)
    }

    return
  }

  const feature =
    typeof kind === 'string' && ['trash', 'trash_result', 'trash_list', 'trash_restore'].includes(kind) ? 'trash' : kind

  if (typeof feature !== 'string' || !features.includes(feature as MatrixDriveEngineFeature)) {
    reject('kind_unknown')
  }

  const command = kind === 'trash_list' || kind === 'trash_restore'

  if (direction !== (command ? 'app_to_engine' : 'engine_to_app')) {
    reject('direction')
  }

  if (context.phase !== 'started') {
    reject('phase')
  }

  if (!context.accepted.includes(feature)) {
    reject('feature_not_accepted')
  }

  if (kind === 'file_status') {
    parseFrame(FileStatusSchema, message)
  } else if (kind === 'progress') {
    const progress = parseFrame(ProgressSchema, message)
    const previous = context.previousProgress

    for (const field of ['files', 'bytes'] as const) {
      const counter = parseFrame(ProgressCounterSchema, progress[field])

      if (previous?.active && (counter.done < previous[field].done || counter.total < previous[field].total)) {
        reject('progress_regression')
      }
    }

    parseFrame(zEta, progress.etaSeconds)
    parseFrame(zDirection, progress.direction)
  } else if (kind === 'sync') {
    const sync = parseFrame(SyncSchema, message)

    if (sync.lastSyncAt < (context.lastSyncAt ?? 0)) {
      reject('sync_regression')
    }
  } else if (kind === 'quota') {
    const quota = parseFrame(QuotaSchema, message)

    if (!quota.total) {
      reject('quota_total')
    }

    if (quota.remaining !== Math.max(quota.total - quota.used, 0)) {
      reject('quota_remaining')
    }

    if ((parseFrame(zQuotaState, quota.state) === 'exceeded') !== (quota.used >= quota.total)) {
      reject('quota_state')
    }
  } else if (kind === 'exclusions') {
    parseFrame(ExclusionsSchema, message)
  } else {
    const trashKind = kind as keyof typeof TrashEnvelopeSchemas
    const envelope = parseFrame(TrashEnvelopeSchemas[trashKind], message)

    if (command) {
      return
    }

    const pending = context.pending

    if (
      !pending ||
      envelope.requestId !== pending.requestId ||
      pending.kind !== kind ||
      (kind === 'trash_result' && pending.id !== message.id)
    ) {
      reject('request_mismatch')
    }

    if (kind === 'trash_result') {
      parseFrame(TrashResultValueSchema, message.result)

      return
    }

    if (!Array.isArray(message.items)) {
      reject('field_type')
    }

    if (message.items.length > 40) {
      reject('trash_limit')
    }

    if (message.next && (!message.items.length || message.next === pending.after)) {
      reject('trash_page')
    }

    const ids = new Set<string>()
    const itemSchema = trashItemSchema(ids)
    let previousTime = Number.MAX_SAFE_INTEGER
    let previousId = ''

    for (const value of message.items) {
      const item = parseFrame(itemSchema, value)
      ids.add(item.id)

      if (item.deletedAt > previousTime || (item.deletedAt === previousTime && item.id < previousId)) {
        reject('trash_order')
      }

      previousTime = item.deletedAt
      previousId = item.id
    }
  }
}
