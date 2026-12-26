import { z } from 'zod'

import { type AtumPetBinding, parsePetBinding } from './atum-account-preferences'
import { type AtumSkillBundle, parseSkillBundle } from './atum-agent-content'

export interface AtumPersonalPet {
  pet_id: string
  revision: number
  display_name: string
  description: string
  content_sha256: string
  byte_size: number
  deleted_at: string | null
  updated_at: string
}
export interface AtumLocalPet {
  slug: string
  display_name: string
  description: string
  ref: NonNullable<AtumPetBinding['ref']>
  content_sha256: string
  byte_size: number
  published_revision: number
}
export interface AtumPetInspection {
  pets: AtumLocalPet[]
  active: AtumPetBinding
  explicit: boolean
}
export type AtumPetWrite = Pick<AtumPersonalPet, 'display_name' | 'description' | 'content_sha256'> & {
  expected_revision: number
}

const digest = /^[a-f0-9]{64}$/u
const slug = /^[a-z0-9][a-z0-9._-]{0,79}$/u

const PersonalPetSchema = z.object({
  pet_id: z.string(),
  revision: z.int().min(1),
  display_name: z.string().max(100).refine(v => v.trim().length > 0),
  description: z.string().max(2000),
  content_sha256: z.string().regex(digest),
  byte_size: z.int().min(1).max(4_300_000),
  deleted_at: z.string().nullable(),
  updated_at: z.string()
}).passthrough()

const PetListSchema = z.object({
  pets: z.array(z.unknown()).max(500)
})

const LocalPetSchema = z.object({
  slug: z.string().regex(slug),
  display_name: z.string(),
  description: z.string(),
  ref: z.unknown(),
  content_sha256: z.string().regex(digest),
  byte_size: z.int().min(1),
  published_revision: z.int().min(0)
}).passthrough()

const PetInspectionSchema = z.object({
  ok: z.literal(true),
  pets: z.array(LocalPetSchema).max(500),
  active: z.unknown(),
  explicit: z.boolean()
})

export function parsePersonalPet(value: unknown): AtumPersonalPet {
  const parsed = PersonalPetSchema.safeParse(value)

  if (!parsed.success) {
    throw new Error('invalid_pet_content')
  }

  parsePetBinding({ ref: { kind: 'personal', pet_id: parsed.data.pet_id }, enabled: true, scale: 1 })

  return structuredClone(parsed.data) as AtumPersonalPet
}

export function parsePetList(value: unknown): AtumPersonalPet[] {
  const parsed = PetListSchema.safeParse(value)

  if (!parsed.success) {
    throw new Error('invalid_pet_content')
  }

  const result = parsed.data.pets.map(parsePersonalPet)

  if (new Set(result.map(pet => pet.pet_id)).size !== result.length) {
    throw new Error('invalid_pet_content')
  }

  return result
}

export function parsePetInspection(value: unknown): AtumPetInspection {
  const parsed = PetInspectionSchema.safeParse(value)

  if (!parsed.success) {
    throw new Error('invalid_pet_content')
  }

  const pets = parsed.data.pets.map(pet => {
    const ref = parsePetBinding({ ref: pet.ref, enabled: true, scale: 1 }).ref

    if (!ref) {
      throw new Error('invalid_pet_content')
    }

    return { ...pet, ref } as AtumLocalPet
  })

  return { pets, active: parsePetBinding(parsed.data.active), explicit: parsed.data.explicit }
}

/** Hermes verifies canonical bytes, image decoding and hashes again before installation. */
export function parsePetBundle(value: unknown): AtumSkillBundle {
  const bundle = parseSkillBundle(value)
  const paths = bundle.files.map(file => file.path)

  if (
    bundle.files.length < 2 ||
    bundle.files.length > 3 ||
    new Set(paths).size !== paths.length ||
    !paths.includes('pet.json') ||
    paths.filter(path => ['spritesheet.webp', 'spritesheet.png'].includes(path)).length !== 1 ||
    paths.some(path => !['pet.json', 'spec.json', 'spritesheet.webp', 'spritesheet.png'].includes(path)) ||
    new TextEncoder().encode(JSON.stringify(bundle)).byteLength > 4_300_000
  ) {
    throw new Error('invalid_pet_content')
  }

  return bundle
}
