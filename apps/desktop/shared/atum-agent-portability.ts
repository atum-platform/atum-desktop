import { z } from 'zod'

/**
 * The closed, owner-authorized assistant-definition contract.  This module is
 * deliberately free of Electron and renderer concerns so both transport sides
 * agree on the exact data that may cross the local materialization boundary.
 */

export const ATUM_AGENT_PORTABILITY_SCHEMA_VERSION = 1 as const

export type AtumPortableReasoningEffort = null | 'minimal' | 'low' | 'medium' | 'high' | 'xhigh' | 'max'

export interface AtumPortableReasoning {
  enabled: boolean
  effort: AtumPortableReasoningEffort
}

export interface AtumPortableSkillRef {
  name: string
  sha256: string
}

export interface AtumPortableAssistantDefinition {
  schemaVersion: typeof ATUM_AGENT_PORTABILITY_SCHEMA_VERSION
  soul: string
  modelAlias: 'binh-minh' | 'nguyet-thuc' | 'nhat-thuc'
  reasoning: AtumPortableReasoning | null
  skills: AtumPortableSkillRef[]
}

export interface AtumPortableAssistantIdentity {
  identityId: string
  displayName: string
  avatar: string
}

export const ATUM_ASSISTANT_MARK_SHAPES = [
  'circle', 'rounded_square', 'diamond', 'spark', 'clover', 'heart', 'flower',
  'drop', 'pebble', 'triangle', 'pentagon', 'star', 'hexagon'
] as const
export const ATUM_ASSISTANT_MARK_COLORS = [
  'snow', 'earth', 'coral', 'orange', 'amber', 'mint', 'teal', 'blue', 'violet', 'pink', 'stone'
] as const

export interface AtumAssistantMark {
  shape: (typeof ATUM_ASSISTANT_MARK_SHAPES)[number]
  color: (typeof ATUM_ASSISTANT_MARK_COLORS)[number]
}

/** Existing owner registry projection carried beside a private definition. */
export interface AtumPortableAssistantRecord extends AtumPortableAssistantIdentity {
  id: string
  avatarUrl: string | null
  isDefault: boolean
  lifecycleRevision: number
  status: 'active' | 'retired'
  identityRevision: number
  definitionRevision: number
  title?: string
  mark?: AtumAssistantMark
}

export interface AtumAssistantDefinitionSnapshot {
  assistant: AtumPortableAssistantRecord
  definition: AtumPortableAssistantDefinition
  definitionRevision: number
  identityRevision: number
}

export interface AtumAssistantDefinitionWrite {
  expectedDefinitionRevision: number
  expectedIdentityRevision: number
  displayName: string
  avatar: string
  definition: AtumPortableAssistantDefinition
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu
const SHA256 = /^[a-f0-9]{64}$/u
const encoder = new TextEncoder()

function printable(value: string): boolean {
  return !Array.from(value).some(character => {
    const point = character.codePointAt(0) ?? 0

    return point < 0x20 || point === 0x7f
  })
}

const ReasoningSchema = z.union([
  z.object({ enabled: z.literal(true), effort: z.enum(['minimal', 'low', 'medium', 'high', 'xhigh', 'max']) }),
  z.object({ enabled: z.literal(false), effort: z.null() })
]).nullable()

const SkillRefSchema = z.object({
  name: z.string().min(1).max(200).refine(
    name => !name.split('/').some(part => part === '' || part === '.' || part === '..') && printable(name) && !name.includes('\\')
  ),
  sha256: z.string().regex(SHA256)
})

const PortableDefinitionWireSchema = z.object({
  schema_version: z.literal(ATUM_AGENT_PORTABILITY_SCHEMA_VERSION),
  soul: z.string().refine(soul => encoder.encode(soul).byteLength <= 65_536),
  model_alias: z.enum(['binh-minh', 'nguyet-thuc', 'nhat-thuc']),
  reasoning: ReasoningSchema,
  skills: z.array(SkillRefSchema).max(512).refine(skills => new Set(skills.map(s => s.name)).size === skills.length)
})

const PortableAssistantRecordWireSchema = z.object({
  id: z.string().regex(UUID),
  identity_id: z.string().regex(UUID),
  display_name: z.string().min(1).refine(name => Array.from(name).length <= 40 && printable(name)),
  avatar: z.unknown().optional().transform(v => (typeof v === 'string' ? v : '')).refine(v => printable(v) && Array.from(v).length <= 16),
  avatar_url: z.union([z.null(), z.undefined(), z.string().min(1).max(2048)]).optional(),
  is_default: z.boolean(),
  lifecycle_revision: z.int().min(1),
  status: z.enum(['active', 'retired']),
  identity_revision: z.int().min(1),
  definition_revision: z.int().min(0),
  title: z.union([
    z.null(),
    z.undefined(),
    z.string().min(1).max(80).refine(t => printable(t) && t.trim() === t)
  ]).optional(),
  mark_shape: z.unknown().optional(),
  mark_color: z.unknown().optional()
})

const DefinitionSnapshotWireSchema = z.object({
  assistant: z.unknown(),
  definition: z.unknown(),
  definition_revision: z.int().min(0),
  identity_revision: z.int().min(1)
})

function formatIssueLabel(label: string, path: readonly PropertyKey[]): string {
  if (!path.length) {
    return label
  }

  let suffix = ''

  for (const part of path) {
    suffix += typeof part === 'number' ? `[${part}]` : `.${String(part)}`
  }

  return `${label}${suffix}`
}

export function parseAtumPortableDefinition(value: unknown, label = 'definition'): AtumPortableAssistantDefinition {
  const parsed = PortableDefinitionWireSchema.safeParse(value)

  if (!parsed.success) {
    throw new Error(`invalid_response:${formatIssueLabel(label, parsed.error.issues[0]?.path ?? [])}`)
  }

  return {
    schemaVersion: 1,
    soul: parsed.data.soul,
    modelAlias: parsed.data.model_alias,
    reasoning: parsed.data.reasoning,
    skills: parsed.data.skills
  }
}

/** The owner registry projection accepted beside a portable definition. */
export function parseAtumPortableAssistantRecord(
  value: unknown,
  label = 'assistant_definition.assistant',
  allowRetired = false
): AtumPortableAssistantRecord {
  const parsed = PortableAssistantRecordWireSchema.safeParse(value)

  if (!parsed.success) {
    throw new Error(`invalid_response:${formatIssueLabel(label, parsed.error.issues[0]?.path ?? [])}`)
  }

  const data = parsed.data

  if (data.status !== 'active' && !(allowRetired && data.status === 'retired')) {
    throw new Error(`invalid_response:${label}`)
  }

  let mark: AtumAssistantMark | undefined

  if (data.mark_shape !== undefined || data.mark_color !== undefined) {
    const parsedMark = z.object({
      shape: z.enum(ATUM_ASSISTANT_MARK_SHAPES),
      color: z.enum(ATUM_ASSISTANT_MARK_COLORS)
    }).safeParse({ shape: data.mark_shape, color: data.mark_color })

    if (!parsedMark.success) {
      throw new Error(`invalid_response:${label}`)
    }

    mark = parsedMark.data
  }

  const avatarUrl = data.avatar_url ?? null
  const title = data.title ?? undefined

  return {
    id: data.id,
    identityId: data.identity_id,
    displayName: data.display_name,
    avatar: data.avatar,
    avatarUrl,
    isDefault: data.is_default,
    lifecycleRevision: data.lifecycle_revision,
    status: data.status,
    identityRevision: data.identity_revision,
    definitionRevision: data.definition_revision,
    ...(title === undefined ? {} : { title }),
    ...(mark === undefined ? {} : { mark })
  }
}

export function parseAtumAssistantDefinitionSnapshot(value: unknown): AtumAssistantDefinitionSnapshot {
  const parsed = DefinitionSnapshotWireSchema.safeParse(value)

  if (!parsed.success) {
    throw new Error(`invalid_response:${formatIssueLabel('assistant_definition', parsed.error.issues[0]?.path ?? [])}`)
  }

  const assistant = parseAtumPortableAssistantRecord(parsed.data.assistant)
  const definitionRevision = parsed.data.definition_revision
  const identityRevision = parsed.data.identity_revision

  if (
    assistant.definitionRevision !== definitionRevision ||
    assistant.identityRevision !== identityRevision
  ) {
    throw new Error('invalid_response:assistant_definition.assistant')
  }

  return {
    assistant,
    definition: parseAtumPortableDefinition(parsed.data.definition),
    definitionRevision,
    identityRevision
  }
}

/** Canonical wire shape shared by hosted writes and main-owned tickets. */
export function portableDefinitionWire(definition: AtumPortableAssistantDefinition): Record<string, unknown> {
  return {
    schema_version: definition.schemaVersion,
    soul: definition.soul,
    model_alias: definition.modelAlias,
    reasoning: definition.reasoning,
    skills: definition.skills
  }
}

export function assistantDefinitionWriteWire(input: AtumAssistantDefinitionWrite): Record<string, unknown> {
  const snapshot = parseAtumAssistantDefinitionSnapshot({
    assistant: {
      id: '00000000-0000-4000-8000-000000000000',
      identity_id: '00000000-0000-4000-8000-000000000000',
      display_name: input.displayName,
      avatar: input.avatar,
      avatar_url: null,
      is_default: false,
      lifecycle_revision: 1,
      status: 'active',
      identity_revision: input.expectedIdentityRevision,
      definition_revision: input.expectedDefinitionRevision
    },
    definition: portableDefinitionWire(input.definition),
    definition_revision: input.expectedDefinitionRevision,
    identity_revision: input.expectedIdentityRevision
  })

  return {
    expected_definition_revision: snapshot.definitionRevision,
    expected_identity_revision: snapshot.identityRevision,
    display_name: snapshot.assistant.displayName,
    avatar: snapshot.assistant.avatar,
    definition: portableDefinitionWire(snapshot.definition)
  }
}
