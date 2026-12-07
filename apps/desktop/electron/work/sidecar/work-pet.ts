import { type AtumPetBinding, parsePetBinding } from '../../../shared/atum-account-preferences'
import { bundledMatrixPet, MATRIX_PET_DEFAULT_SCALE } from '../../../shared/matrix-pet'
import {
  parseWorkPetCatalog,
  parseWorkPetSnapshot,
  type WorkPetCatalog,
  workPetErrorHostState,
  type WorkPetHostState,
  type WorkPetSnapshot,
  type WorkPetView,
  workPetViewToHostState,
  type WorkPetWritePatch
} from '../../../shared/matrix-work-pet'
import type { PetInfo } from '../../../shared/pet'
import { readDomainJson } from '../../matrix/domain'

export type MatrixWorkPetErrorCode = 'denied' | 'conflict' | 'missing' | 'unavailable' | 'invalid'

export class MatrixWorkPetError extends Error {
  constructor(readonly code: MatrixWorkPetErrorCode) {
    super(`matrix_work_pet_${code}`)
    this.name = 'MatrixWorkPetError'
  }
}

export interface WorkPetScope {
  key: string
  generation: number
  owner: string
}

const STAND_IN = { slug: 'gigi', scale: MATRIX_PET_DEFAULT_SCALE } as const
const ROAMING_CACHE_PREFIX = 'matrix-pet-roaming:'
const ROAMING_MEMORY_LIMIT = 32

function endpoint(resource: string, pathname: string): string {
  let url: URL

  try {
    url = new URL(resource)
  } catch {
    throw new MatrixWorkPetError('invalid')
  }

  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) {
    throw new MatrixWorkPetError('invalid')
  }

  url.pathname = `${url.pathname.replace(/\/+$/u, '')}${pathname}`

  return url.href
}

async function requestWorkPetJson(
  resource: string,
  accessToken: string,
  pathname: string,
  init: { method?: 'GET' | 'PUT' | 'POST'; body?: string },
  signal: AbortSignal,
  maxBytes: number,
  transport: typeof fetch = fetch
): Promise<unknown> {
  const url = endpoint(resource, pathname)
  let response: Response

  try {
    response = await transport(url, {
      method: init.method ?? 'GET',
      redirect: 'error',
      signal,
      headers: {
        Authorization: `Bearer ${accessToken}`,
        ...(init.body === undefined ? {} : { 'Content-Type': 'application/json' })
      },
      ...(init.body === undefined ? {} : { body: init.body })
    })
  } catch (error) {
    if (signal.aborted) {
      throw error
    }

    throw new MatrixWorkPetError('unavailable')
  }

  if (response.status === 401) {
    await response.body?.cancel()
    throw new Error('matrix_s1_authentication')
  }

  if (response.status === 409) {
    await response.body?.cancel()
    throw new MatrixWorkPetError('conflict')
  }

  if (response.status === 403 || response.status === 400) {
    await response.body?.cancel()
    throw new MatrixWorkPetError('denied')
  }

  if (response.status === 404) {
    await response.body?.cancel()
    throw new MatrixWorkPetError('missing')
  }

  if (!response.ok || !response.headers.get('content-type')?.startsWith('application/json')) {
    await response.body?.cancel()
    throw new MatrixWorkPetError('unavailable')
  }

  try {
    return await readDomainJson(response, maxBytes)
  } catch (error) {
    if (signal.aborted) {
      throw error
    }

    throw new MatrixWorkPetError('invalid')
  }
}

/** Owner-level Work pet read or CAS write (`GET` / `PUT /api/matrix/v1/work/pet`). */
export async function requestMatrixWorkPet(
  resource: string,
  accessToken: string,
  owner: string,
  signal: AbortSignal,
  write?: { revision: number; pet: AtumPetBinding },
  transport: typeof fetch = fetch
): Promise<WorkPetSnapshot> {
  if (write && (!Number.isSafeInteger(write.revision) || write.revision < 0)) {
    throw new MatrixWorkPetError('invalid')
  }

  const pet = write ? parsePetBinding(write.pet) : undefined

  const value = await requestWorkPetJson(
    resource,
    accessToken,
    '/work/pet',
    write
      ? {
          method: 'PUT',
          body: JSON.stringify({ expected_revision: write.revision, pet })
        }
      : {},
    signal,
    4096,
    transport
  )

  let result: WorkPetSnapshot

  try {
    result = parseWorkPetSnapshot(value, owner)
  } catch {
    throw new MatrixWorkPetError('invalid')
  }

  if (
    write &&
    (result.provenance !== 'explicit' ||
      !result.pet ||
      result.revision < write.revision ||
      result.revision > write.revision + 1 ||
      result.pet.enabled !== pet!.enabled ||
      result.pet.scale !== pet!.scale ||
      JSON.stringify(result.pet.ref && Object.entries(result.pet.ref).sort()) !==
        JSON.stringify(pet!.ref && Object.entries(pet!.ref).sort()))
  ) {
    throw new MatrixWorkPetError('invalid')
  }

  return result
}

/** Owner-level Work pet catalog (`GET /api/matrix/v1/work/pets`). */
export async function requestMatrixWorkPetCatalog(
  resource: string,
  accessToken: string,
  owner: string,
  signal: AbortSignal,
  transport: typeof fetch = fetch
): Promise<WorkPetCatalog> {
  const value = await requestWorkPetJson(resource, accessToken, '/work/pets', {}, signal, 256 * 1024, transport)

  try {
    return parseWorkPetCatalog(value, owner)
  } catch {
    throw new MatrixWorkPetError('invalid')
  }
}

/** Owner-level Work Gigi visit activation (`POST /api/matrix/v1/work/pets/visit`). */
export async function requestMatrixWorkPetVisit(
  resource: string,
  accessToken: string,
  signal: AbortSignal,
  transport: typeof fetch = fetch
): Promise<void> {
  const value = await requestWorkPetJson(
    resource,
    accessToken,
    '/work/pets/visit',
    { method: 'POST', body: '{}' },
    signal,
    4096,
    transport
  )

  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new MatrixWorkPetError('invalid')
  }
}

function sameScope(left: WorkPetScope | null | undefined, right: WorkPetScope | null | undefined): boolean {
  return Boolean(left && right && left.key === right.key && left.generation === right.generation && left.owner === right.owner)
}

/**
 * Owner-level Work pet coordinator in Electron main.
 *
 * Mirrors `MatrixPets` without any assistant identity: reads/writes `/api/matrix/v1/work/pet`,
 * resolves bundled & personal sprites via the existing sprite resolver, preserves verified
 * offline continuity on transient outages, and never returns error-as-empty to Work.
 */
export class WorkPets {
  private pending = new Map<string, Promise<unknown>>()
  private roamingAbort = new Map<string, AbortController>()
  private roamingMemory = new Map<string, boolean>()

  constructor(
    private readonly deps: {
      scope(): WorkPetScope | null | Promise<WorkPetScope | null>
      cache: { getItem(key: string): string | null; setItem(key: string, value: string): void }
      request(scope: WorkPetScope, write?: { revision: number; pet: AtumPetBinding }): Promise<WorkPetSnapshot>
      catalog(scope: WorkPetScope): Promise<WorkPetCatalog>
      visit(scope: WorkPetScope): Promise<void>
      sprite(scope: WorkPetScope, pet: AtumPetBinding, catalog?: WorkPetCatalog): Promise<PetInfo>
      roaming?(scope: WorkPetScope, signal: AbortSignal): Promise<boolean>
      onChanged?(view: WorkPetView): void
    }
  ) {}

  private rememberRoaming(key: string, value: boolean): void {
    this.roamingMemory.delete(key)
    this.roamingMemory.set(key, value)

    while (this.roamingMemory.size > ROAMING_MEMORY_LIMIT) {
      const oldest = this.roamingMemory.keys().next().value

      if (oldest === undefined) {
        break
      }

      this.roamingMemory.delete(oldest)
    }
  }

  private async roaming(scope: WorkPetScope, signal: AbortSignal): Promise<boolean> {
    if (!this.deps.roaming) {
      return true
    }

    const key = `${ROAMING_CACHE_PREFIX}${JSON.stringify([scope.key, scope.owner])}`

    try {
      const value = await this.deps.roaming(scope, signal)

      if (typeof value !== 'boolean') {
        throw new Error('matrix_pet_invalid')
      }

      this.rememberRoaming(key, value)

      try {
        this.deps.cache.setItem(key, String(value))
      } catch {
        // Local continuity failure must not hide a verified platform value.
      }

      return value
    } catch (error) {
      if (
        error instanceof Error &&
        (error.message === 'matrix_pet_invalid' || error.message === 'matrix_pet_cancelled')
      ) {
        throw error
      }

      const remembered = this.roamingMemory.get(key)

      if (remembered !== undefined) {
        return remembered
      }

      try {
        const saved = this.deps.cache.getItem(key)

        if (saved === 'true' || saved === 'false') {
          const value = saved === 'true'
          this.rememberRoaming(key, value)

          return value
        }
      } catch {
        // Default on when local continuity is absent.
      }

      return true
    }
  }

  read(): Promise<WorkPetView> {
    return this.run()
  }

  async write(revision: number, pet: AtumPetBinding, pinnedScope?: WorkPetScope): Promise<WorkPetView> {
    if (!Number.isSafeInteger(revision) || revision < 0) {
      throw new Error('matrix_pet_invalid')
    }

    const view = await this.run({ revision, pet: parsePetBinding(pet) }, pinnedScope)
    this.deps.onChanged?.(view)

    return view
  }

  /**
   * Read projected into the exact `WorkPetHostState` shape consumed by `atum-work` W1.
   * Never collapses errors into `null` or `status: 'none'`.
   */
  async readHostState(): Promise<WorkPetHostState> {
    try {
      const view = await this.read()

      return workPetViewToHostState(view)
    } catch (error) {
      return workPetErrorHostState(error)
    }
  }

  /**
   * Revision-fenced visibility toggle for `window.atumWork.writePet({ enabled, expectedRevision })`.
   * Captures the initiating account scope + generation across both GET and PUT so an account switch
   * mid-flight can never issue a PUT under another account, checks expectedRevision before returning
   * `none`, and never replays on conflict (409) or transport failure.
   */
  async writeEnabled(
    patch: WorkPetWritePatch,
    expectedAccount?: { key: string; generation: number }
  ): Promise<WorkPetHostState> {
    try {
      const initiatingScope = await this.deps.scope()

      if (
        !initiatingScope ||
        (expectedAccount &&
          (initiatingScope.key !== expectedAccount.key || initiatingScope.generation !== expectedAccount.generation))
      ) {
        return { enabled: false, status: 'unavailable' }
      }

      const current = await this.run(undefined, initiatingScope)

      if (current.freshness !== 'current') {
        return { enabled: false, status: 'unavailable' }
      }

      if (patch.expectedRevision !== undefined && patch.expectedRevision !== current.selection.revision) {
        return { enabled: false, status: 'unavailable', conflict: true }
      }

      const binding: AtumPetBinding | undefined =
        current.selection.pet ??
        (current.standIn && current.sprite?.slug === STAND_IN.slug
          ? { ref: { kind: 'bundled', slug: STAND_IN.slug }, enabled: true, scale: current.sprite.scale ?? STAND_IN.scale }
          : undefined)

      if (!binding || binding.ref === null) {
        return {
          enabled: false,
          status: 'none',
          revision: current.selection.revision,
          roaming: current.roaming ?? true,
          canEdit: true
        }
      }

      if (!sameScope(await this.deps.scope(), initiatingScope)) {
        return { enabled: false, status: 'unavailable' }
      }

      const expectedRevision = patch.expectedRevision ?? current.selection.revision
      const updated = await this.write(expectedRevision, { ...binding, enabled: patch.enabled }, initiatingScope)

      return workPetViewToHostState(updated)
    } catch (error) {
      return workPetErrorHostState(error)
    }
  }

  async catalog(): Promise<WorkPetCatalog> {
    const scope = await this.deps.scope()

    if (!scope) {
      throw new Error('matrix_pet_cancelled')
    }

    const catalog = await this.deps.catalog(scope)

    if (!sameScope(await this.deps.scope(), scope)) {
      throw new Error('matrix_pet_cancelled')
    }

    return catalog
  }

  async beginVisit(): Promise<void> {
    const scope = await this.deps.scope()

    if (!scope) {
      throw new Error('matrix_pet_cancelled')
    }

    await this.deps.visit(scope)

    if (!sameScope(await this.deps.scope(), scope)) {
      throw new Error('matrix_pet_cancelled')
    }
  }

  private async standIn(
    scope: WorkPetScope,
    catalog: WorkPetCatalog | undefined
  ): Promise<{ sprite: PetInfo; visitEndsAt?: string } | undefined> {
    const gigi = catalog?.items.find(
      item =>
        item.ref.kind === 'bundled' &&
        item.ref.slug === STAND_IN.slug &&
        (item.access === 'owned' || item.access === 'visiting')
    )

    if (!gigi) {
      return undefined
    }

    try {
      const sprite = await this.deps.sprite(scope, { ref: gigi.ref, enabled: true, scale: STAND_IN.scale })
      const visitEndsAt = gigi.access === 'visiting' ? (gigi.visitEndsAt ?? catalog?.visit.endsAt ?? undefined) : undefined

      return { sprite, ...(visitEndsAt ? { visitEndsAt } : {}) }
    } catch {
      return undefined
    }
  }

  private async run(
    write?: { revision: number; pet: AtumPetBinding },
    pinnedScope?: WorkPetScope
  ): Promise<WorkPetView> {
    const scope = pinnedScope ?? (await this.deps.scope())

    if (!scope || (pinnedScope && !sameScope(await this.deps.scope(), pinnedScope))) {
      throw new Error('matrix_pet_cancelled')
    }

    const key = `matrix-work-pet:${scope.key}`
    const roamingAbort = new AbortController()
    this.roamingAbort.get(key)?.abort()
    this.roamingAbort.set(key, roamingAbort)

    const live = async () => {
      if (!sameScope(await this.deps.scope(), scope)) {
        roamingAbort.abort(new Error('matrix_pet_cancelled'))
        throw new Error('matrix_pet_cancelled')
      }
    }

    let catalogRequest: Promise<WorkPetCatalog> | undefined
    const catalog = () => (catalogRequest ??= this.deps.catalog(scope))
    const catalogIfAvailable = () => catalog().catch(() => undefined)

    const next = (this.pending.get(key) ?? Promise.resolve())
      .catch(() => {})
      .then(async (): Promise<WorkPetView> => {
        await live()

        const roaming = this.roaming(scope, roamingAbort.signal)

        if (!write) {
          await this.deps.visit(scope).catch(() => {})
          await live()
        }

        let selection: WorkPetSnapshot
        let freshness: WorkPetView['freshness'] = 'current'

        try {
          selection = parseWorkPetSnapshot(await this.deps.request(scope, write), scope.owner)
          await live()
        } catch (error) {
          await live()

          if (write || !(error instanceof MatrixWorkPetError) || error.code !== 'unavailable') {
            throw error
          }

          const saved = this.deps.cache.getItem(key)

          if (!saved) {
            throw error
          }

          selection = parseWorkPetSnapshot(JSON.parse(saved), scope.owner)
          freshness = 'offline'
        }

        if (!write && freshness === 'current') {
          void catalogIfAvailable()
        }

        let cacheUnavailable = false

        if (freshness === 'current') {
          try {
            this.deps.cache.setItem(key, JSON.stringify(selection))
          } catch {
            cacheUnavailable = true
          }
        }

        const roam = await roaming
        await live()
        const result: WorkPetView = {
          selection,
          freshness,
          roaming: roam,
          ...(cacheUnavailable ? { cacheUnavailable } : {})
        }

        const withCatalog = async (view: WorkPetView): Promise<WorkPetView> => {
          if (write || freshness !== 'current') {
            return view
          }

          const fresh = await catalogIfAvailable()
          await live()

          return fresh ? { ...view, catalog: fresh } : { ...view, catalogUnavailable: true as const }
        }

        if (selection.pet === null && freshness === 'current') {
          const standIn = await this.standIn(scope, await catalogIfAvailable())
          await live()

          if (standIn) {
            return withCatalog({ ...result, ...standIn, standIn: true as const })
          }
        }

        if (selection.pet?.enabled && selection.pet.ref) {
          const slug = bundledMatrixPet(selection.pet)

          if (freshness === 'offline' && selection.access === 'visiting') {
            result.visitUnavailable = true
          } else if (slug) {
            try {
              result.sprite = await this.deps.sprite(scope, selection.pet)
            } catch {
              result.assetUnavailable = true
            }
          } else if (selection.pet.ref.kind === 'personal') {
            try {
              if (freshness === 'offline') {
                result.sprite = await this.deps.sprite(scope, selection.pet)
              } else {
                const fresh = await catalog()
                const id = selection.pet.ref.pet_id

                if (!fresh.personal.some(pet => pet.pet_id === id)) {
                  throw new Error('matrix_pet_asset_unavailable')
                }

                result.sprite = await this.deps.sprite(scope, selection.pet, fresh)
              }
            } catch {
              result.assetUnavailable = true
            }
          } else {
            return withCatalog({ ...result, assetUnavailable: true })
          }
        }

        await live()

        return withCatalog(result)
      })

    this.pending.set(key, next)
    void next
      .finally(() => {
        if (this.pending.get(key) === next) {
          this.pending.delete(key)
        }

        if (this.roamingAbort.get(key) === roamingAbort) {
          this.roamingAbort.delete(key)
        }
      })
      .catch(() => {})

    return next
  }
}
