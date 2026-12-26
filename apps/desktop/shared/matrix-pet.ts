import { z } from 'zod'

import type { AtumPersonalPet } from './atum-account-pets'
import { type AtumPetBinding, parsePetBinding } from './atum-account-preferences'
import type { MatrixPetDiagnostic } from './matrix-pet-diagnostic'
import type { MatrixStoreOffer } from './matrix-store'
import type { PetInfo } from './pet'
import type { AtumPetChatLocale, AtumPetChatRef } from './pet-chat/atum-pet-chat'
import { strictWireObject } from './strict-wire-object'

export const MATRIX_BUNDLED_PETS = ['gigi', 'cookie', 'bailey', 'mochi'] as const
/** The size a pet gets when none was saved: the platform seeds new accounts' Gigi at
 * this scale (atum-platform 0171 `matrix_seed_default_pet`), the unsaved stand-in is
 * drawn at it, and a first pick from the picker saves it, so choosing never resizes. */
export const MATRIX_PET_DEFAULT_SCALE = 1
// Pet scale bounds — mirror `agent/pet/constants.py` (MIN_SCALE / MAX_SCALE) so
// every slider and the server clamp to the same range without pulling legacy stores
// into the Matrix renderer bundle.
export const PET_SCALE_MIN = 0.1
export const PET_SCALE_MAX = 3.0
export const clampPetScale = (n: number) => Math.max(PET_SCALE_MIN, Math.min(PET_SCALE_MAX, n))
export interface MatrixPetSnapshot {
  owner: string
  agent: string
  revision: number
  pet: AtumPetBinding | null
  provenance: 'default' | 'explicit' | null
  /** Platform-authoritative access for the selected pet.  A cached visit never
   * remains visible after its server time is no longer current. */
  access: MatrixPetAccess | null
  visitEndsAt: string | null
  serverTime: string
}
export type MatrixPetAccess = 'owned' | 'visiting' | 'available'
export type MatrixPetReference =
  | { kind: 'bundled'; slug: (typeof MATRIX_BUNDLED_PETS)[number] }
  | { kind: 'personal'; pet_id: string }
export interface MatrixPetCatalogItem {
  ref: MatrixPetReference
  slug: string
  name: string
  access: MatrixPetAccess
  offer: MatrixStoreOffer | null
  visitEndsAt?: string
}
export interface MatrixPetVisit {
  state: 'visiting' | 'expired' | 'owned' | 'none'
  startedAt: string | null
  endsAt: string | null
}
export interface MatrixPetCatalog {
  owner: string
  agent: string
  serverTime: string
  items: MatrixPetCatalogItem[]
  personal: AtumPersonalPet[]
  visit: MatrixPetVisit
  hatch: { offer: MatrixStoreOffer | null; creditEntitlementId: string | null; roundsLeft: number }
}
export interface MatrixPetTarget {
  scope: string
  agent: string
}
export interface MatrixPetView {
  selection: MatrixPetSnapshot
  freshness: 'current' | 'offline'
  sprite?: PetInfo
  assetUnavailable?: boolean
  /** A server-timed visit is intentionally not rendered from an offline cache. */
  visitUnavailable?: boolean
  /** Nothing is chosen yet for the creation-default agent, so `sprite` is Gigi, whom
   * the account owns or is visiting (platform catalog), shown without saving a choice.
   * Accounts older than the creation-time seed have no saved pet; this keeps their
   * default agent's companion visible until the person picks one or picks none. */
  standIn?: true
  /** When the stand-in is a server-timed visit, its end (the selection's own
   * `visitEndsAt` is null because nothing is saved). */
  visitEndsAt?: string
  /** The catalog this read already fetched, so the picker does not ask again. */
  catalog?: MatrixPetCatalog
  /** This read asked the platform for the catalog and got no answer: asking again at once
   * would fail the same way, so the picker waits for the next read. */
  catalogUnavailable?: true
  cacheUnavailable?: boolean
  /** Read-only projection of portable app.pet_roaming; absent keeps its default on. */
  roaming?: boolean
}
/** Bytes are selected by native main and returned only as a bounded data URL;
 * renderer code never learns the source path. */
export interface MatrixPetPhoto {
  dataUrl: string
  mimeType: 'image/png' | 'image/jpeg' | 'image/webp'
}
export interface MatrixPetDraft {
  token: string
  index: number
  dataUri: string
  kind: 'voxel'
  draftId: string
  summary?: string
}
export interface MatrixPetHatchProgress {
  operationId: string
  phase: 'designing' | 'rendering_previews' | 'ready' | 'rendering' | 'validating' | 'publishing' | 'failed'
  index?: number
  count?: number
}
export interface MatrixPetGenerateInput {
  target: MatrixPetTarget
  operationId: string
  prompt: string
  count: number
  photo?: MatrixPetPhoto
}
/** The renderer confirms an exact price (or a no-charge credit) before main
 * does potentially expensive rendering. Main compares it with a fresh catalog
 * before it can create an artifact or begin a Store purchase. */
export type MatrixPetHatchQuote =
  | { kind: 'offer'; id: string; version: number; priceMicroProtons: number }
  | { kind: 'credit'; entitlementId: string }
export interface MatrixPetHatchInput {
  target: MatrixPetTarget
  operationId: string
  token: string
  index: number
  displayName: string
  description: string
  quote: MatrixPetHatchQuote
}
export interface MatrixPetRecovery {
  state: 'none' | 'pending' | 'parked' | 'adopt' | 'quarantined'
  canDiscard: boolean
}
export interface MatrixPetChatInput {
  ref: AtumPetChatRef
  message_id: string
  message: string
  locale: AtumPetChatLocale
}

export interface MatrixPetBridge {
  read(target: MatrixPetTarget): Promise<MatrixPetView>
  write(target: MatrixPetTarget, revision: number, pet: AtumPetBinding): Promise<MatrixPetView>
  catalog(target: MatrixPetTarget): Promise<MatrixPetCatalog>
  beginVisit(target: MatrixPetTarget): Promise<void>
  choosePhoto(): Promise<MatrixPetPhoto | null>
  generate(input: MatrixPetGenerateInput): Promise<{ token: string; drafts: MatrixPetDraft[] }>
  hatch(input: MatrixPetHatchInput): Promise<MatrixPetView>
  adoptPending(target: MatrixPetTarget): Promise<MatrixPetView>
  recovery(target: MatrixPetTarget): Promise<MatrixPetRecovery>
  retryPending(target: MatrixPetTarget): Promise<MatrixPetView>
  discardPending(target: MatrixPetTarget): Promise<void>
  cancel(operationId: string): Promise<void>
  onHatchProgress(listener: (progress: MatrixPetHatchProgress) => void): () => void
  /** One closed diagnostics line for main.log (`matrix-pet-diagnostic.ts`); fire and forget. */
  diagnostic?(line: MatrixPetDiagnostic): void
}

export function matrixPetHatchQuoteMatches(catalog: MatrixPetCatalog, quote: MatrixPetHatchQuote): boolean {
  if (quote.kind === 'credit') {
    return catalog.hatch.creditEntitlementId === quote.entitlementId
  }

  const offer = catalog.hatch.offer

  return (
    catalog.hatch.creditEntitlementId === null &&
    offer !== null &&
    offer.id === quote.id &&
    offer.version === quote.version &&
    offer.priceMicroProtons === quote.priceMicroProtons
  )
}

const UUID_V18 = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu
const UUID_ANY = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/iu
const SLUG_RE = /^[a-z0-9][a-z0-9._-]{0,79}$/u
const SHA256_RE = /^[a-f0-9]{64}$/u

const zSafeNonNegInt = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER)
const zSafePositiveInt = z.number().int().min(1).max(Number.MAX_SAFE_INTEGER)
const zUuid = z.string().regex(UUID_V18)
const zOfferUuid = z.string().regex(UUID_ANY)
const zSlug = z.string().regex(SLUG_RE)

/** Strict enough for a server clock while retaining normal ISO-8601 offsets. */
const zValidTime = z
  .string()
  .max(40)
  .regex(/^\d{4}-\d{2}-\d{2}T/u)
  .refine(s => Number.isFinite(Date.parse(s)))

const zAccess = z.enum(['owned', 'visiting', 'available'])
const zBundledSlug = z.enum(MATRIX_BUNDLED_PETS)

const PetSnapshotSchema = z
  .object({
    owner: z.string(),
    agent: z.string(),
    revision: zSafeNonNegInt,
    pet: z.unknown(),
    provenance: z.enum(['default', 'explicit']).nullable(),
    access: zAccess.nullable(),
    visitEndsAt: zValidTime.nullable(),
    serverTime: zValidTime
  })
  .refine(row => (row.pet === null) === (row.provenance === null))

export function parseMatrixPetSnapshot(value: unknown, owner: string, agent: string): MatrixPetSnapshot {
  const parsed = PetSnapshotSchema.safeParse(value)

  if (!parsed.success || parsed.data.owner !== owner || parsed.data.agent !== agent) {
    throw new Error('matrix_pet_invalid')
  }

  const row = parsed.data

  return {
    owner,
    agent,
    revision: row.revision,
    pet: row.pet === null ? null : parsePetBinding(row.pet),
    provenance: row.provenance,
    access: row.access,
    visitEndsAt: row.visitEndsAt,
    serverTime: row.serverTime
  }
}

const StoreOfferSchema = strictWireObject({
  id: zOfferUuid,
  version: zSafePositiveInt,
  priceMicroProtons: zSafeNonNegInt,
  renewalPriceMicroProtons: zSafeNonNegInt.optional(),
  scope: z.enum(['account', 'agent']),
  billingInterval: z.enum(['one_time', 'month']),
  delivery: z.enum(['cloud', 'bundled'])
})
  .refine(o => (o.billingInterval === 'month') === (o.renewalPriceMicroProtons !== undefined))
  .transform((o): MatrixStoreOffer => ({
    id: o.id,
    version: o.version,
    priceMicroProtons: o.priceMicroProtons,
    scope: o.scope,
    billingInterval: o.billingInterval,
    delivery: o.delivery,
    ...(o.billingInterval === 'month' ? { renewalPriceMicroProtons: o.renewalPriceMicroProtons! } : {})
  }))

const PetReferenceSchema = z.union([
  strictWireObject({ kind: z.literal('bundled'), slug: zBundledSlug }),
  strictWireObject({ kind: z.literal('personal'), pet_id: zUuid })
])

const CatalogItemSchema = z
  .object({
    ref: PetReferenceSchema,
    slug: zSlug,
    name: z.string().max(100).refine(s => s.trim().length > 0),
    access: zAccess,
    offer: StoreOfferSchema.nullable(),
    visitEndsAt: zValidTime.optional()
  })
  .refine(item => (item.access === 'visiting') === (item.visitEndsAt !== undefined))
  .transform((item): MatrixPetCatalogItem => ({
    ref: item.ref,
    slug: item.slug,
    name: item.name,
    access: item.access,
    offer: item.offer,
    ...(item.visitEndsAt !== undefined ? { visitEndsAt: item.visitEndsAt } : {})
  }))

const PersonalPetSchema = z
  .object({
    pet_id: zUuid,
    revision: zSafePositiveInt,
    display_name: z.string().max(100).refine(s => s.trim().length > 0),
    description: z.string().max(2000),
    content_sha256: z.string().regex(SHA256_RE),
    byte_size: z.number().int().min(1).max(4_300_000),
    updated_at: zValidTime,
    deleted_at: zValidTime.nullable()
  })
  .loose()
  .transform(pet => structuredClone(pet) as unknown as AtumPersonalPet)

const VisitSchema = z
  .object({
    state: z.enum(['visiting', 'expired', 'owned', 'none']),
    startedAt: zValidTime.nullable(),
    endsAt: zValidTime.nullable()
  })
  .refine(visit => (visit.state === 'visiting') === Boolean(visit.startedAt && visit.endsAt))

const HatchSchema = z.object({
  offer: StoreOfferSchema.nullable(),
  creditEntitlementId: zUuid.nullable(),
  roundsLeft: z.number().int().min(0).max(3)
})

const PetCatalogFieldsSchema = z.object({
  owner: z.string(),
  serverTime: zValidTime,
  items: z
    .array(CatalogItemSchema)
    .max(64)
    .refine(items => new Set(items.map(item => JSON.stringify(item.ref))).size === items.length),
  personal: z
    .array(PersonalPetSchema)
    .max(500)
    .refine(pets => new Set(pets.map(pet => pet.pet_id)).size === pets.length),
  visit: VisitSchema,
  hatch: HatchSchema
})

export function parseMatrixPetCatalog(value: unknown, owner: string, agent: string): MatrixPetCatalog {
  const row = value as Record<string, unknown>

  if (!row || typeof row !== 'object' || Array.isArray(row) || row.agent !== agent) {
    throw new Error('matrix_pet_invalid')
  }

  return {
    ...parseMatrixPetCatalogFields(row, owner),
    agent
  }
}

/** Shared owner-level catalog validator used by both legacy `/agents/{id}/pets` and `/work/pets`. */
export function parseMatrixPetCatalogFields(
  value: unknown,
  owner: string
): Omit<MatrixPetCatalog, 'agent'> {
  const parsed = PetCatalogFieldsSchema.safeParse(value)

  if (!parsed.success || parsed.data.owner !== owner) {
    throw new Error('matrix_pet_invalid')
  }

  return parsed.data as Omit<MatrixPetCatalog, 'agent'>
}

/** Unsupported sources retain their identity; never resolve one by its slug. */
export function bundledMatrixPet(pet: AtumPetBinding | null): string | undefined {
  return pet?.ref?.kind === 'bundled' &&
    MATRIX_BUNDLED_PETS.includes(pet.ref.slug as (typeof MATRIX_BUNDLED_PETS)[number])
    ? pet.ref.slug
    : undefined
}

/** The companion a visible pet talks as. A saved choice wins; the account's
 * creation-default stand-in talks as the bundled sprite it already draws. */
export function matrixPetChatRef(view: MatrixPetView | undefined): AtumPetChatRef | undefined {
  const ref = view?.selection.pet?.ref

  if (ref?.kind === 'personal') {
    return { kind: 'personal', pet_id: ref.pet_id }
  }

  if (ref?.kind === 'bundled' && MATRIX_BUNDLED_PETS.includes(ref.slug as (typeof MATRIX_BUNDLED_PETS)[number])) {
    return { kind: 'bundled', slug: ref.slug as (typeof MATRIX_BUNDLED_PETS)[number] }
  }

  const slug = view?.sprite?.slug

  return view?.standIn && slug && MATRIX_BUNDLED_PETS.includes(slug as (typeof MATRIX_BUNDLED_PETS)[number])
    ? { kind: 'bundled', slug: slug as (typeof MATRIX_BUNDLED_PETS)[number] }
    : undefined
}
