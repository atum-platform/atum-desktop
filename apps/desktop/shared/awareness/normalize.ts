import { createHash } from 'node:crypto'

import { z } from 'zod'

import { strictWireObject } from '../strict-wire-object'

import type {
  AwarenessAttachment,
  AwarenessAuthor,
  AwarenessEnvelopeContext,
  AwarenessNormalized,
  AwarenessObject,
  AwarenessRevision,
  AwarenessSource,
  AwarenessVisibility
} from './types'

const MAX_SAFE_INTEGER = Number.MAX_SAFE_INTEGER
const MAX_REF_LENGTH = 1024
const MAX_MIME_LENGTH = 255
const MAX_TEXT_CODEPOINTS = 65_536
const MAX_ATTACHMENTS = 16

const SOURCE_KINDS = [
  'assistant_chat',
  'human_dm',
  'human_group',
  'app_exchange',
  'drive_file',
  'native_memory',
  'owner_statement'
] as const satisfies readonly AwarenessSource['kind'][]

const OBJECT_KINDS = [
  'message',
  'edit',
  'redaction',
  'file_version',
  'memory_revision'
] as const satisfies readonly AwarenessObject['kind'][]

const AUTHOR_KINDS = ['owner', 'human', 'agent', 'app'] as const satisfies readonly AwarenessAuthor['kind'][]
const ATTACHMENT_KINDS = ['file', 'image', 'audio'] as const satisfies readonly AwarenessAttachment['kind'][]

const ATTACHMENT_PARSES = [
  'parsed',
  'pending',
  'unsupported'
] as const satisfies readonly AwarenessAttachment['parse'][]

const VISIBILITIES = [
  'joined',
  'invited',
  'shared',
  'world_readable',
  'not_applicable'
] as const satisfies readonly AwarenessVisibility[]

const recognizedCredentialPatterns = [
  /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/,
  /(?:^|[\s(])Bearer[ \t]+[A-Za-z0-9._~+/=-]{24,}(?=$|[\s,;)\]])/,
  /(?:^|[^A-Za-z0-9_])sk[-_][A-Za-z0-9_-]{24,}(?![A-Za-z0-9_])/,
  /(?:^|[^A-Za-z0-9_])ghp_[A-Za-z0-9]{30,}(?![A-Za-z0-9_])/,
  /(?:^|[^A-Za-z0-9_])github_pat_[A-Za-z0-9_]{30,}(?![A-Za-z0-9_])/
]

const REF_RE = /^[!-~]+$/
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

function isRecord(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object') {
    return false
  }

  const prototype = Object.getPrototypeOf(value)

  return prototype === Object.prototype || prototype === null
}

function hasOwn(value: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(value, key)
}

const zPlainRecord = z.custom<Record<string, unknown>>(isRecord)
const zRef = (maxLength = MAX_REF_LENGTH) => z.string().max(maxLength).regex(REF_RE)
const zUuid = z.string().regex(UUID_RE)
const zPositiveInt = z.number().int().min(1).max(MAX_SAFE_INTEGER)
const zTimestamp = z.number().int().min(0).max(MAX_SAFE_INTEGER)

const zSourceKind = z.enum(SOURCE_KINDS)
const zObjectKind = z.enum(OBJECT_KINDS)
const zAuthorKind = z.enum(AUTHOR_KINDS)
const zAttachmentKind = z.enum(ATTACHMENT_KINDS)
const zAttachmentParse = z.enum(ATTACHMENT_PARSES)
const zVisibility = z.enum(VISIBILITIES)

const SourceSchema = zPlainRecord
  .refine(r => !hasOwn(r, 'agentPrincipal') || typeof r.agentPrincipal === 'string')
  .pipe(z.object({ kind: zSourceKind, id: zRef(), agentPrincipal: zUuid.optional() }))
  .transform((row): AwarenessSource => ({
    kind: row.kind,
    id: row.id,
    ...(row.agentPrincipal !== undefined ? { agentPrincipal: row.agentPrincipal } : {})
  }))

const StrictSourceSchema = zPlainRecord
  .refine(r => !hasOwn(r, 'agentPrincipal') || typeof r.agentPrincipal === 'string')
  .pipe(strictWireObject({ kind: zSourceKind, id: zRef(), agentPrincipal: zUuid.optional() }))

const GoogleProvenanceSchema = zPlainRecord
  .refine(row => Object.keys(row).length === 2)
  .pipe(strictWireObject({ v: z.literal(1), google: z.literal(true) }))

const ContextSchema = zPlainRecord.pipe(
  z.object({
    destination: z.enum(['managed', 'local']),
    operationId: zUuid,
    observedTime: zTimestamp,
    epoch: zPositiveInt,
    visibility: zVisibility,
    accountFence: z.boolean()
  })
)

const AuthorSchema = zPlainRecord.pipe(z.object({ kind: zAuthorKind, id: zRef() }))

const ObjectSchema = zPlainRecord
  .refine(r => !hasOwn(r, 'replaces') || typeof r.replaces === 'string')
  .pipe(z.object({ kind: zObjectKind, id: zRef(), revision: zPositiveInt, replaces: zRef().optional() }))
  .refine(row => (row.kind !== 'edit' && row.kind !== 'redaction') || row.replaces !== undefined)
  .transform((row): AwarenessObject => ({
    kind: row.kind,
    id: row.id,
    revision: row.revision,
    ...(row.replaces !== undefined ? { replaces: row.replaces } : {})
  }))

const AttachmentSchema = zPlainRecord.pipe(
  z.object({
    kind: zAttachmentKind,
    ref: zRef(),
    mime: zRef(MAX_MIME_LENGTH),
    bytes: zTimestamp,
    parse: zAttachmentParse
  })
)

/** True only for a source reference the normalizer can reconstruct safely. */
export function validSource(source: unknown): source is AwarenessSource {
  return StrictSourceSchema.safeParse(source).success
}

/** Collision-free stable key for an already validated source reference. */
export function sourceKey(source: AwarenessSource): string {
  return JSON.stringify([source.kind, source.id, source.agentPrincipal ?? null])
}

function unknownEnumKind(value: unknown, key: string, schema: z.ZodType): boolean {
  return isRecord(value) && typeof value[key] === 'string' && !schema.safeParse(value[key]).success
}

function normalizeText(value: string): string {
  return value.replace(/\r\n/g, '\n').normalize('NFC')
}

function containsRecognizedCredential(text: string): boolean {
  return recognizedCredentialPatterns.some(pattern => pattern.test(text))
}

/**
 * Produces the compact awareness contract envelope from one untrusted revision.
 * Only CRLF is canonicalized to LF; text is NFC-normalized but never trimmed or
 * truncated. The result deliberately copies only contract fields, so source-only
 * adapter metadata (including any owner, audience, or token-shaped fields) cannot
 * enter an envelope. Its narrow credential screen recognizes complete PEM private
 * key headers and long Bearer/sk-/sk_/ghp_/github_pat_ forms only; it is defense in
 * depth, not a replacement for trusted source adapters stripping hidden reasoning
 * and private app instructions.
 */
export function normalizeAwarenessRevision(
  revision: AwarenessRevision,
  context: AwarenessEnvelopeContext
): AwarenessNormalized {
  const parsedContext = ContextSchema.safeParse(context)

  if (!parsedContext.success || !isRecord(revision)) {
    return { kind: 'invalid' }
  }

  const ctx = parsedContext.data
  // A present marker is never silently treated as unmarked. For managed output,
  // fence it before inspecting payload content so marked content cannot escape.
  const hasProvenance = hasOwn(revision, 'provenance')
  const googleDerived = hasProvenance && GoogleProvenanceSchema.safeParse(revision.provenance).success

  if (hasProvenance && !googleDerived) {
    return ctx.destination === 'managed' ? { kind: 'blocked', reason: 'google_fence' } : { kind: 'invalid' }
  }

  if (ctx.destination === 'managed' && googleDerived) {
    return { kind: 'blocked', reason: 'google_fence' }
  }

  if (unknownEnumKind(revision.source, 'kind', zSourceKind)) {
    return { kind: 'unsupported' }
  }

  const parsedSource = SourceSchema.safeParse(revision.source)

  if (!parsedSource.success) {
    return { kind: 'invalid' }
  }

  const source = parsedSource.data

  if (ctx.destination === 'managed' && source.kind === 'drive_file' && ctx.accountFence) {
    return { kind: 'blocked', reason: 'google_fence' }
  }

  if (unknownEnumKind(revision.object, 'kind', zObjectKind)) {
    return { kind: 'unsupported' }
  }

  const parsedObject = ObjectSchema.safeParse(revision.object)

  if (!parsedObject.success) {
    return { kind: 'invalid' }
  }

  if (unknownEnumKind(revision.author, 'kind', zAuthorKind)) {
    return { kind: 'unsupported' }
  }

  const parsedAuthor = AuthorSchema.safeParse(revision.author)
  const parsedEventTime = zTimestamp.safeParse(revision.eventTime)

  if (!parsedAuthor.success || !parsedEventTime.success) {
    return { kind: 'invalid' }
  }

  const content = revision.content
  const redaction = parsedObject.data.kind === 'redaction'

  if (!isRecord(content) || typeof content.text !== 'string' || !Array.isArray(content.attachments)) {
    return { kind: 'invalid' }
  }

  if (redaction && (content.text !== '' || content.attachments.length !== 0)) {
    return { kind: 'invalid' }
  }

  const normalizedText = normalizeText(content.text)

  if (Array.from(normalizedText).length > MAX_TEXT_CODEPOINTS || content.attachments.length > MAX_ATTACHMENTS) {
    return { kind: 'invalid' }
  }

  if (containsRecognizedCredential(normalizedText)) {
    return { kind: 'unsupported' }
  }

  const attachments: AwarenessAttachment[] = []

  for (const item of content.attachments) {
    // Kind is checked before parse. A missing kind is malformed even for a future parse mode.
    if (!isRecord(item) || typeof item.kind !== 'string') {
      return { kind: 'invalid' }
    }

    if (unknownEnumKind(item, 'kind', zAttachmentKind) || unknownEnumKind(item, 'parse', zAttachmentParse)) {
      return { kind: 'unsupported' }
    }

    const parsedAttachment = AttachmentSchema.safeParse(item)

    if (!parsedAttachment.success) {
      return { kind: 'invalid' }
    }

    attachments.push(parsedAttachment.data)
  }

  const text = redaction ? '' : normalizedText

  return {
    kind: 'envelope',
    envelope: {
      contract: 'atum.awareness/1',
      operationId: ctx.operationId,
      source,
      object: parsedObject.data,
      author: parsedAuthor.data,
      eventTime: parsedEventTime.data,
      observedTime: ctx.observedTime,
      policy: {
        epoch: ctx.epoch,
        visibility: ctx.visibility,
        googleDerived,
        accountFence: ctx.accountFence
      },
      content: { text, attachments: redaction ? [] : attachments },
      digest: createHash('sha256').update(text, 'utf8').digest('hex')
    }
  }
}
