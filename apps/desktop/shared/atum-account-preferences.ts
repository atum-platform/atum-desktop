import { z } from 'zod'

import { strictWireObject } from './strict-wire-object'

export interface AtumPetBinding {
  ref:
    | null
    | { kind: 'personal'; pet_id: string }
    | { kind: 'catalog'; item_id: string }
    | { kind: 'bundled' | 'petdex'; slug: string }
  enabled: boolean
  scale: number
}
export interface AtumAccountPreferences {
  schema_version: 1
  app?: {
    language?: 'vi' | 'en'
    appearance_mode?: 'system' | 'light' | 'dark'
    text_size_percent?: number
    notifications?: {
      enabled: boolean
      kinds: Record<'approval' | 'input' | 'turnDone' | 'turnError' | 'backgroundDone' | 'credits', boolean>
    }
    completion_sound_variant?: number
    pet_roaming?: boolean
  }
  roster?: { pins: string[]; order: string[] }
  chat_pins?: string[]
  assistants?: Record<string, { pet: AtumPetBinding }>
}
export interface AtumCloudPreferences {
  accountId: string
  revision: number
  snapshot: AtumAccountPreferences
}
export interface AtumPreferencesStatus extends AtumCloudPreferences {
  status: 'pending' | 'synced' | 'error'
}
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u
const slug = /^[a-z0-9][a-z0-9._-]{0,79}$/u
const UuidSchema = z.string().regex(uuid)
const SlugSchema = z.string().regex(slug)

function invalid(): never {
  throw new Error('invalid_account_preferences')
}

const uniqueUuids = (max: number) =>
  z.array(UuidSchema).max(max).refine(list => new Set(list).size === list.length)

const PetRefSchema = z.union([
  z.null(),
  strictWireObject({ kind: z.literal('personal'), pet_id: UuidSchema }),
  strictWireObject({ kind: z.literal('catalog'), item_id: SlugSchema }),
  strictWireObject({ kind: z.enum(['bundled', 'petdex']), slug: SlugSchema })
])

const PetBindingSchema = strictWireObject({
  ref: PetRefSchema,
  enabled: z.boolean(),
  scale: z.number().finite().min(0.1).max(3)
})

const AppPreferencesSchema = strictWireObject({
  language: z.enum(['vi', 'en']).optional(),
  appearance_mode: z.enum(['system', 'light', 'dark']).optional(),
  text_size_percent: z.int().min(19).max(516).optional(),
  notifications: strictWireObject({
    enabled: z.boolean(),
    kinds: strictWireObject({
      approval: z.boolean(),
      input: z.boolean(),
      turnDone: z.boolean(),
      turnError: z.boolean(),
      backgroundDone: z.boolean(),
      credits: z.boolean()
    })
  }).optional(),
  completion_sound_variant: z.int().min(1).max(14).optional(),
  pet_roaming: z.boolean().optional()
})

const AccountPreferencesSchema = strictWireObject({
  schema_version: z.literal(1),
  app: AppPreferencesSchema.optional(),
  roster: strictWireObject({
    pins: uniqueUuids(200),
    order: uniqueUuids(200)
  }).optional(),
  chat_pins: uniqueUuids(5).optional(),
  // Check the original keys before z.record can discard __proto__.
  assistants: z.custom<Record<string, unknown>>(value => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) { return false }
    const keys = Object.keys(value)

    return keys.length <= 200 && keys.every(id => uuid.test(id))
  }).pipe(z.record(z.string(), strictWireObject({ pet: PetBindingSchema })))
    .optional()
})

const CloudPreferencesSchema = strictWireObject({
  account_id: UuidSchema,
  revision: z.int().min(0),
  snapshot: z.unknown()
})

export function parsePetBinding(value: unknown): AtumPetBinding {
  const parsed = PetBindingSchema.safeParse(value)

  if (!parsed.success) {
    invalid()
  }

  return structuredClone(parsed.data) as AtumPetBinding
}

/** A narrow wire allowlist: never serialize config.yaml or localStorage wholesale. */
export function parseAccountPreferences(value: unknown): AtumAccountPreferences {
  const parsed = AccountPreferencesSchema.safeParse(value)

  if (!parsed.success || new TextEncoder().encode(JSON.stringify(value)).byteLength > 32_768) {
    invalid()
  }

  return structuredClone(parsed.data) as AtumAccountPreferences
}

export function parseCloudPreferences(value: unknown): AtumCloudPreferences {
  const parsed = CloudPreferencesSchema.safeParse(value)

  if (!parsed.success) {
    invalid()
  }

  return {
    accountId: parsed.data.account_id,
    revision: parsed.data.revision,
    snapshot: parseAccountPreferences(parsed.data.snapshot)
  }
}
/** Lists and pet bindings are atomic groups; app preferences merge independently. */
export function preferenceFields(snapshot: AtumAccountPreferences): Record<string, unknown> {
  return {
    ...Object.fromEntries(Object.entries(snapshot.app ?? {}).map(([key, value]) => [`app.${key}`, value])),
    ...(snapshot.roster ? { roster: snapshot.roster } : {}),
    ...(snapshot.chat_pins ? { chat_pins: snapshot.chat_pins } : {}),
    ...Object.fromEntries(Object.entries(snapshot.assistants ?? {}).map(([id, value]) => [`assistant.${id}`, value]))
  }
}
export function preferencesFromFields(fields: Record<string, unknown>): AtumAccountPreferences {
  const result: AtumAccountPreferences = { schema_version: 1 }
  for (const [key, value] of Object.entries(fields)) {
    if (key.startsWith('app.')) {
      ;(result.app ??= {} as NonNullable<AtumAccountPreferences['app']>)[
        key.slice(4) as keyof NonNullable<AtumAccountPreferences['app']>
      ] = value as never
    } else if (key.startsWith('assistant.')) {
      ;(result.assistants ??= {})[key.slice(10)] = value as { pet: AtumPetBinding }
    } else if (key === 'roster') {
      result.roster = value as AtumAccountPreferences['roster']
    } else if (key === 'chat_pins') {
      result.chat_pins = value as string[]
    } else {
      invalid()
    }
  }

  return parseAccountPreferences(result)
}
