import { type AtumPetBinding, parsePetBinding } from './atum-account-preferences'
import {
  MATRIX_BUNDLED_PETS,
  type MatrixPetAccess,
  type MatrixPetCatalog,
  parseMatrixPetCatalogFields
} from './matrix-pet'
import type { PetInfo } from './pet'
import type { AtumPetChatRef } from './pet-chat/atum-pet-chat'

/**
 * Owner-level Work pet selection returned by `GET` / `PUT /api/matrix/v1/work/pet`.
 * Carries no assistant identity: `provenance: 'inherited'` means the platform read through
 * from the primary assistant without mutating it.
 */
export interface WorkPetSnapshot {
  owner: string
  revision: number
  pet: AtumPetBinding | null
  provenance: 'inherited' | 'default' | 'explicit' | null
  access: MatrixPetAccess | null
  visitEndsAt: string | null
  serverTime: string
}

/** Owner-level Work pet catalog returned by `GET /api/matrix/v1/work/pets`. */
export type WorkPetCatalog = Omit<MatrixPetCatalog, 'agent'>

/** Resolved owner-level Work pet view for Settings, Store, and Pop-out overlay. */
export interface WorkPetView {
  selection: WorkPetSnapshot
  freshness: 'current' | 'offline'
  sprite?: PetInfo
  assetUnavailable?: boolean
  visitUnavailable?: boolean
  standIn?: true
  visitEndsAt?: string
  catalog?: WorkPetCatalog
  catalogUnavailable?: true
  cacheUnavailable?: boolean
  roaming?: boolean
}

/**
 * Exact host bridge shape consumed by `atum-work` W1 (`normalizeWorkPetHostState`).
 * Never collapses an error into `none` or `null`: errors stay `status: 'unavailable'`.
 */
export interface WorkPetHostState {
  enabled: boolean
  revision?: number
  sprite?: PetInfo | null
  roaming?: boolean
  canEdit?: boolean
  status?: 'ready' | 'hidden' | 'none' | 'unavailable' | 'error'
  conflict?: boolean
}

/** Exact write patch accepted by `window.atumWork.writePet`. */
export interface WorkPetWritePatch {
  enabled: boolean
  expectedRevision?: number
}

function validTime(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length <= 40 &&
    /^\d{4}-\d{2}-\d{2}T/u.test(value) &&
    Number.isFinite(Date.parse(value))
  )
}

export function parseWorkPetSnapshot(value: unknown, owner: string): WorkPetSnapshot {
  const row = value as WorkPetSnapshot

  if (
    !row ||
    typeof row !== 'object' ||
    Array.isArray(row) ||
    row.owner !== owner ||
    !Number.isSafeInteger(row.revision) ||
    row.revision < 0 ||
    ![null, 'inherited', 'default', 'explicit'].includes(row.provenance) ||
    (row.pet === null) !== (row.provenance === null) ||
    ![null, 'owned', 'visiting', 'available'].includes(row.access) ||
    !(row.visitEndsAt === null || validTime(row.visitEndsAt)) ||
    !validTime(row.serverTime)
  ) {
    throw new Error('matrix_pet_invalid')
  }

  return {
    owner,
    revision: row.revision,
    pet: row.pet === null ? null : parsePetBinding(row.pet),
    provenance: row.provenance,
    access: row.access,
    visitEndsAt: row.visitEndsAt,
    serverTime: row.serverTime
  }
}

export function parseWorkPetCatalog(value: unknown, owner: string): WorkPetCatalog {
  return parseMatrixPetCatalogFields(value, owner)
}

/** Strict fail-closed validator for `window.atumWork.writePet(patch)`. */
export function parseWorkPetWritePatch(value: unknown): WorkPetWritePatch | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return null
  }

  const row = value as Record<string, unknown>
  const keys = Object.keys(row)

  if (keys.some(key => key !== 'enabled' && key !== 'expectedRevision')) {
    return null
  }

  if (typeof row.enabled !== 'boolean') {
    return null
  }

  if (row.expectedRevision !== undefined) {
    if (
      typeof row.expectedRevision !== 'number' ||
      !Number.isSafeInteger(row.expectedRevision) ||
      row.expectedRevision < 0
    ) {
      return null
    }
  }

  return {
    enabled: row.enabled,
    ...(typeof row.expectedRevision === 'number' ? { expectedRevision: row.expectedRevision } : {})
  }
}

/** The companion a visible Work pet talks as in Pet Chat (owner + pet_key). */
export function workPetChatRef(view: WorkPetView | undefined): AtumPetChatRef | undefined {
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

/**
 * Projects a resolved `WorkPetView` into the exact `WorkPetHostState` contract expected by
 * `atum-work` (`W1` `normalizeWorkPetHostState`). Distinguishes `ready`, `hidden`, `none`,
 * and `unavailable` honestly and never reports an error/asset outage as `none`.
 */
export function workPetViewToHostState(view: WorkPetView): WorkPetHostState {
  // Never surface a warm-cache offline fallback as a live ready/hidden/none display decision to W1.
  if (view.freshness !== 'current') {
    return { enabled: false, status: 'unavailable' }
  }

  const revision = view.selection.revision
  const roaming = view.roaming ?? true
  const canEdit = true

  if (view.visitUnavailable || view.assetUnavailable) {
    return { enabled: false, status: 'unavailable', revision, roaming, canEdit: false }
  }

  if (view.sprite?.enabled) {
    return {
      enabled: true,
      status: 'ready',
      revision,
      roaming,
      canEdit,
      sprite: view.sprite
    }
  }

  if (view.selection.pet === null) {
    // When nothing is saved and we could not confirm the catalog for stand-in Gigi,
    // surface unavailable rather than fabricating an empty state.
    if (view.catalogUnavailable) {
      return { enabled: false, status: 'unavailable', revision, roaming, canEdit: false }
    }

    return { enabled: false, status: 'none', revision, roaming, canEdit }
  }

  if (view.selection.pet.ref === null) {
    return { enabled: false, status: 'none', revision, roaming, canEdit }
  }

  if (!view.selection.pet.enabled) {
    return { enabled: false, status: 'hidden', revision, roaming, canEdit }
  }

  return { enabled: false, status: 'unavailable', revision, roaming, canEdit: false }
}

/** Maps a host-side Work pet failure to an honest `WorkPetHostState` (never `none` or `null`). */
export function workPetErrorHostState(error: unknown): WorkPetHostState {
  const isConflict =
    (typeof error === 'object' &&
      error !== null &&
      ((error as { code?: unknown }).code === 'conflict' ||
        (error as { status?: unknown }).status === 409 ||
        (error as { conflict?: unknown }).conflict === true)) ||
    (error instanceof Error && /conflict|409|stale/iu.test(error.message))

  return isConflict
    ? { enabled: false, status: 'unavailable', conflict: true }
    : { enabled: false, status: 'unavailable' }
}
