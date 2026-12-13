import { atom, type ReadableAtom } from 'nanostores'

import {
  type CompanyMemberDescription,
  type CompanyPeopleRolesErrorCode,
  type CompanyPeopleRolesResponse,
  type CompanyPeopleRolesViewer,
  type CompanyPersonRoleEntry,
  isValidCompanyPeopleRolesCompanyId,
  type MatrixCompanyMemberDescriptionPatchResult,
  type MatrixCompanyMemberDescriptionUpdateInput,
  type MatrixCompanyPeopleRolesBridge,
  type MatrixCompanyPeopleRolesReadResult,
  parseMatrixCompanyMemberDescriptionUpdateInput
} from '../../../shared/matrix-company-people-roles'

export interface CompanyPeopleRolesStoreOwner {
  readonly userId: string
  readonly deviceId: string
}

export type CompanyPeopleRolesStatus = 'idle' | 'loading' | 'ready' | 'disabled' | 'denied' | 'error'

export interface CompanyPeopleRolesStoreState {
  readonly owner: CompanyPeopleRolesStoreOwner | null
  readonly companyId: string | null
  readonly generation: number
  readonly authorityGeneration: number | null
  readonly status: CompanyPeopleRolesStatus
  readonly stale: boolean
  readonly loading: boolean
  readonly savingMemberRefs: readonly string[]
  readonly viewer: CompanyPeopleRolesViewer | null
  readonly snapshotDigest: string | null
  readonly people: readonly CompanyPersonRoleEntry[]
  readonly lastError: CompanyPeopleRolesErrorCode | null
  readonly retryAfterSeconds: number | null
}

export interface CompanyPeopleRolesStoreDeps {
  readonly bridge: MatrixCompanyPeopleRolesBridge
}

export interface CompanyPeopleRolesStore {
  readonly $state: ReadableAtom<CompanyPeopleRolesStoreState>
  getState(): CompanyPeopleRolesStoreState
  subscribe(listener: (state: CompanyPeopleRolesStoreState) => void): () => void
  setScope(
    owner: CompanyPeopleRolesStoreOwner | null,
    companyId: string | null,
    authorityGeneration?: number | null
  ): void
  signOut(): void
  onCompanyLeave(companyId: string): void
  evictCompany(companyId: string): void
  invalidateForAuthorityGeneration(
    companyId: string,
    authorityGeneration: number
  ): Promise<MatrixCompanyPeopleRolesReadResult | null>
  load(): Promise<MatrixCompanyPeopleRolesReadResult>
  updateDescription(
    input: Omit<MatrixCompanyMemberDescriptionUpdateInput, 'companyId'> & { readonly companyId?: string }
  ): Promise<MatrixCompanyMemberDescriptionPatchResult>
}

function sameOwner(
  left: CompanyPeopleRolesStoreOwner | null,
  right: CompanyPeopleRolesStoreOwner | null
): boolean {
  if (left === right) {
    return true
  }

  return Boolean(left && right && left.userId === right.userId && left.deviceId === right.deviceId)
}

function emptyState(
  owner: CompanyPeopleRolesStoreOwner | null,
  companyId: string | null,
  generation: number,
  authorityGeneration: number | null
): CompanyPeopleRolesStoreState {
  return {
    owner: owner ? { userId: owner.userId, deviceId: owner.deviceId } : null,
    companyId,
    generation,
    authorityGeneration,
    status: 'idle',
    stale: false,
    loading: false,
    savingMemberRefs: [],
    viewer: null,
    snapshotDigest: null,
    people: [],
    lastError: null,
    retryAfterSeconds: null
  }
}

function recordKnownDescription(
  knownDescriptions: Map<string, CompanyMemberDescription>,
  description: CompanyMemberDescription
): void {
  const existing = knownDescriptions.get(description.memberRef)

  if (!existing || description.descriptionRevision > existing.descriptionRevision) {
    knownDescriptions.set(description.memberRef, description)
  }
}

function mergeMonotonicRead(
  existingPeople: readonly CompanyPersonRoleEntry[],
  knownDescriptions: Map<string, CompanyMemberDescription>,
  incoming: CompanyPeopleRolesResponse
): CompanyPeopleRolesResponse {
  const byMemberRef = new Map<string, CompanyMemberDescription>(knownDescriptions)

  for (const person of existingPeople) {
    recordKnownDescription(byMemberRef, {
      memberRef: person.memberRef,
      title: person.title,
      reportsTo: person.reportsTo,
      descriptionRevision: person.descriptionRevision
    })
  }

  let preservedNewer = false
  const mergedPeople = incoming.people.map(person => {
    const existing = byMemberRef.get(person.memberRef)

    if (existing && existing.descriptionRevision > person.descriptionRevision) {
      preservedNewer = true

      return {
        ...person,
        title: existing.title,
        reportsTo: existing.reportsTo,
        descriptionRevision: existing.descriptionRevision
      }
    }

    recordKnownDescription(knownDescriptions, {
      memberRef: person.memberRef,
      title: person.title,
      reportsTo: person.reportsTo,
      descriptionRevision: person.descriptionRevision
    })

    return person
  })

  return preservedNewer ? { ...incoming, people: mergedPeople } : incoming
}

function applyMonotonicDescription(
  people: readonly CompanyPersonRoleEntry[],
  description: CompanyMemberDescription
): readonly CompanyPersonRoleEntry[] {
  let changed = false
  const next = people.map(person => {
    if (person.memberRef !== description.memberRef) {
      return person
    }

    if (description.descriptionRevision < person.descriptionRevision) {
      return person
    }

    if (
      person.descriptionRevision === description.descriptionRevision &&
      person.title === description.title &&
      person.reportsTo === description.reportsTo
    ) {
      return person
    }

    changed = true

    return {
      ...person,
      title: description.title,
      reportsTo: description.reportsTo,
      descriptionRevision: description.descriptionRevision
    }
  })

  return changed ? next : people
}

function sortedSavingRefs(counts: ReadonlyMap<string, number>): readonly string[] {
  return [...counts.keys()].sort()
}

/**
 * Factory for a company-scoped Team Space People & Roles store (no global singleton).
 * Strictly keyed and fenced by `(owner.userId, owner.deviceId, companyId, generation)`.
 */
export function createCompanyPeopleRolesStore(deps: CompanyPeopleRolesStoreDeps): CompanyPeopleRolesStore {
  const $state = atom<CompanyPeopleRolesStoreState>(emptyState(null, null, 0, null))

  let nextReadSeq = 0
  let readEpoch = 0
  let latestAppliedReadSeq = 0
  const inFlightReads = new Set<number>()
  const savingCounts = new Map<string, number>()
  const knownDescriptions = new Map<string, CompanyMemberDescription>()

  function resetScope(
    owner: CompanyPeopleRolesStoreOwner | null,
    companyId: string | null,
    authorityGeneration: number | null
  ): void {
    const nextGeneration = $state.get().generation + 1

    readEpoch += 1
    latestAppliedReadSeq = 0
    inFlightReads.clear()
    savingCounts.clear()
    knownDescriptions.clear()
    $state.set(emptyState(owner, companyId, nextGeneration, authorityGeneration))
  }

  function isCurrentScope(
    owner: CompanyPeopleRolesStoreOwner,
    companyId: string,
    generation: number
  ): boolean {
    const current = $state.get()

    return (
      current.generation === generation &&
      current.companyId === companyId &&
      sameOwner(current.owner, owner)
    )
  }

  function evictActiveScope(status: 'denied' | 'disabled', error: 'denied' | 'not_found'): number {
    const current = $state.get()
    const nextGeneration = current.generation + 1

    readEpoch += 1
    latestAppliedReadSeq = 0
    inFlightReads.clear()
    savingCounts.clear()
    knownDescriptions.clear()
    $state.set({
      ...current,
      generation: nextGeneration,
      status,
      stale: false,
      loading: false,
      savingMemberRefs: [],
      viewer: null,
      snapshotDigest: null,
      people: [],
      lastError: error,
      retryAfterSeconds: null
    })

    return nextGeneration
  }

  function setScope(
    owner: CompanyPeopleRolesStoreOwner | null,
    companyId: string | null,
    authorityGeneration?: number | null
  ): void {
    const validCompanyId = companyId && isValidCompanyPeopleRolesCompanyId(companyId) ? companyId : null
    const validAuthorityGeneration =
      typeof authorityGeneration === 'number' && Number.isSafeInteger(authorityGeneration) && authorityGeneration >= 1
        ? authorityGeneration
        : null

    if (!owner || !validCompanyId) {
      const current = $state.get()

      if (current.owner !== null || current.companyId !== null || current.people.length > 0 || current.status !== 'idle') {
        resetScope(null, null, null)
      }

      return
    }

    const current = $state.get()

    if (!sameOwner(current.owner, owner) || current.companyId !== validCompanyId) {
      resetScope(owner, validCompanyId, validAuthorityGeneration)

      return
    }

    if (validAuthorityGeneration !== null) {
      void invalidateForAuthorityGeneration(validCompanyId, validAuthorityGeneration)
    }
  }

  function signOut(): void {
    resetScope(null, null, null)
  }

  function evictCompany(companyId: string): void {
    const current = $state.get()

    if (current.companyId !== companyId) {
      return
    }

    resetScope(current.owner, null, null)
  }

  async function invalidateForAuthorityGeneration(
    companyId: string,
    authorityGeneration: number
  ): Promise<MatrixCompanyPeopleRolesReadResult | null> {
    if (!Number.isSafeInteger(authorityGeneration) || authorityGeneration < 1) {
      return null
    }

    const current = $state.get()

    if (!current.owner || current.companyId !== companyId) {
      return null
    }

    if (current.authorityGeneration !== null && authorityGeneration <= current.authorityGeneration) {
      return null
    }

    const wasColdIdle = current.authorityGeneration === null && current.status === 'idle' && !current.loading

    if (wasColdIdle) {
      $state.set({
        ...current,
        authorityGeneration
      })

      return null
    }

    readEpoch += 1
    $state.set({
      ...current,
      authorityGeneration,
      stale: current.snapshotDigest !== null ? true : current.stale
    })

    if (!isCurrentScope(current.owner, companyId, current.generation)) {
      return null
    }

    return load()
  }

  async function load(): Promise<MatrixCompanyPeopleRolesReadResult> {
    const initial = $state.get()

    if (!initial.owner) {
      return { outcome: 'unauthenticated' }
    }

    if (!initial.companyId) {
      return { outcome: 'unavailable' }
    }

    const capturedOwner: CompanyPeopleRolesStoreOwner = {
      userId: initial.owner.userId,
      deviceId: initial.owner.deviceId
    }
    const capturedCompanyId = initial.companyId
    const capturedGeneration = initial.generation
    const capturedReadEpoch = readEpoch
    const readSeq = ++nextReadSeq

    inFlightReads.add(readSeq)
    $state.set({
      ...initial,
      loading: true,
      status: initial.snapshotDigest === null ? 'loading' : initial.status
    })

    if (!isCurrentScope(capturedOwner, capturedCompanyId, capturedGeneration)) {
      return { outcome: 'unavailable' }
    }

    let result: MatrixCompanyPeopleRolesReadResult

    try {
      result = await deps.bridge.read(capturedCompanyId, capturedOwner)
    } catch {
      result = { outcome: 'unavailable' }
    }

    if (!isCurrentScope(capturedOwner, capturedCompanyId, capturedGeneration)) {
      return { outcome: 'unavailable' }
    }

    inFlightReads.delete(readSeq)
    const stillLoading = inFlightReads.size > 0

    // Drop responses from an invalidated read epoch (e.g., authorityGeneration advanced).
    if (capturedReadEpoch !== readEpoch) {
      const current = $state.get()

      if (current.loading !== stillLoading) {
        $state.set({ ...current, loading: stillLoading })
      }

      return { outcome: 'unavailable' }
    }

    // Definitive refusals within the current epoch MUST evict immediately even if a newer
    // concurrent GET already resolved in the same epoch.
    if (result.outcome === 'denied') {
      const evictedGeneration = evictActiveScope('denied', 'denied')

      if (!isCurrentScope(capturedOwner, capturedCompanyId, evictedGeneration)) {
        return { outcome: 'unavailable' }
      }

      return result
    }

    if (result.outcome === 'not_found') {
      const evictedGeneration = evictActiveScope('disabled', 'not_found')

      if (!isCurrentScope(capturedOwner, capturedCompanyId, evictedGeneration)) {
        return { outcome: 'unavailable' }
      }

      return result
    }

    // Drop older non-evicting GET responses overtaken by a newer GET in the same epoch.
    if (readSeq < latestAppliedReadSeq) {
      const current = $state.get()

      if (current.loading !== stillLoading) {
        $state.set({ ...current, loading: stillLoading })
      }

      return { outcome: 'unavailable' }
    }

    if (result.outcome === 'ok') {
      if (result.data.companyId !== capturedCompanyId) {
        result = { outcome: 'unavailable' }
      } else {
        latestAppliedReadSeq = readSeq
        const current = $state.get()
        const merged = mergeMonotonicRead(current.people, knownDescriptions, result.data)

        $state.set({
          ...current,
          status: 'ready',
          stale: false,
          loading: stillLoading,
          viewer: merged.viewer,
          snapshotDigest: merged.snapshotDigest,
          people: merged.people,
          lastError: null,
          retryAfterSeconds: null
        })

        // Post-apply generation check: synchronous sign-out or company switch inside subscribers
        // must never return prior-account or prior-company data to the awaiting caller.
        if (!isCurrentScope(capturedOwner, capturedCompanyId, capturedGeneration)) {
          return { outcome: 'unavailable' }
        }

        return { outcome: 'ok', data: merged }
      }
    }

    const current = $state.get()
    const hasCachedSnapshot = current.snapshotDigest !== null

    $state.set({
      ...current,
      status: hasCachedSnapshot ? 'ready' : 'error',
      stale: hasCachedSnapshot,
      loading: stillLoading,
      lastError: result.outcome,
      retryAfterSeconds: result.retryAfterSeconds ?? null
    })

    if (!isCurrentScope(capturedOwner, capturedCompanyId, capturedGeneration)) {
      return { outcome: 'unavailable' }
    }

    return result
  }

  async function updateDescription(
    input: Omit<MatrixCompanyMemberDescriptionUpdateInput, 'companyId'> & { readonly companyId?: string }
  ): Promise<MatrixCompanyMemberDescriptionPatchResult> {
    const initial = $state.get()

    if (!initial.owner) {
      return { outcome: 'unauthenticated' }
    }

    if (!initial.companyId) {
      return { outcome: 'unavailable' }
    }

    const targetCompanyId = input.companyId ?? initial.companyId

    if (targetCompanyId !== initial.companyId) {
      return { outcome: 'unavailable' }
    }

    const parsed = parseMatrixCompanyMemberDescriptionUpdateInput({
      companyId: targetCompanyId,
      memberRef: input.memberRef,
      expectedRevision: input.expectedRevision,
      ...(input.title !== undefined ? { title: input.title } : {}),
      ...(input.reportsTo !== undefined ? { reportsTo: input.reportsTo } : {})
    })

    if (!parsed) {
      return { outcome: 'invalid' }
    }

    const capturedOwner: CompanyPeopleRolesStoreOwner = {
      userId: initial.owner.userId,
      deviceId: initial.owner.deviceId
    }
    const capturedCompanyId = initial.companyId
    const capturedGeneration = initial.generation

    savingCounts.set(parsed.memberRef, (savingCounts.get(parsed.memberRef) ?? 0) + 1)
    $state.set({
      ...initial,
      savingMemberRefs: sortedSavingRefs(savingCounts)
    })

    if (!isCurrentScope(capturedOwner, capturedCompanyId, capturedGeneration)) {
      return { outcome: 'unavailable' }
    }

    let result: MatrixCompanyMemberDescriptionPatchResult

    try {
      result = await deps.bridge.updateDescription(parsed, capturedOwner)
    } catch {
      result = { outcome: 'unavailable' }
    }

    if (!isCurrentScope(capturedOwner, capturedCompanyId, capturedGeneration)) {
      return { outcome: 'unavailable' }
    }

    const remaining = (savingCounts.get(parsed.memberRef) ?? 1) - 1

    if (remaining <= 0) {
      savingCounts.delete(parsed.memberRef)
    } else {
      savingCounts.set(parsed.memberRef, remaining)
    }

    const nextSavingRefs = sortedSavingRefs(savingCounts)

    if (result.outcome === 'ok') {
      if (result.companyId !== capturedCompanyId || result.description.memberRef !== parsed.memberRef) {
        const current = $state.get()
        const hasCachedSnapshot = current.snapshotDigest !== null

        $state.set({
          ...current,
          savingMemberRefs: nextSavingRefs,
          stale: hasCachedSnapshot ? true : current.stale,
          lastError: 'unavailable',
          retryAfterSeconds: null
        })

        return { outcome: 'unavailable' }
      }

      const current = $state.get()

      recordKnownDescription(knownDescriptions, result.description)
      const nextPeople = applyMonotonicDescription(current.people, result.description)

      $state.set({
        ...current,
        savingMemberRefs: nextSavingRefs,
        people: nextPeople,
        lastError: null,
        retryAfterSeconds: null
      })

      if (!isCurrentScope(capturedOwner, capturedCompanyId, capturedGeneration)) {
        return { outcome: 'unavailable' }
      }

      return result
    }

    if (result.outcome === 'conflict') {
      if (result.current.memberRef !== parsed.memberRef) {
        const current = $state.get()
        const hasCachedSnapshot = current.snapshotDigest !== null

        $state.set({
          ...current,
          savingMemberRefs: nextSavingRefs,
          stale: hasCachedSnapshot ? true : current.stale,
          lastError: 'unavailable',
          retryAfterSeconds: null
        })

        return { outcome: 'unavailable' }
      }

      const current = $state.get()

      recordKnownDescription(knownDescriptions, result.current)
      const nextPeople = applyMonotonicDescription(current.people, result.current)

      $state.set({
        ...current,
        savingMemberRefs: nextSavingRefs,
        people: nextPeople,
        lastError: null,
        retryAfterSeconds: null
      })

      if (!isCurrentScope(capturedOwner, capturedCompanyId, capturedGeneration)) {
        return { outcome: 'unavailable' }
      }

      return result
    }

    if (result.outcome === 'denied') {
      const evictedGeneration = evictActiveScope('denied', 'denied')

      if (!isCurrentScope(capturedOwner, capturedCompanyId, evictedGeneration)) {
        return { outcome: 'unavailable' }
      }

      return result
    }

    if (result.outcome === 'not_found') {
      const evictedGeneration = evictActiveScope('disabled', 'not_found')

      if (!isCurrentScope(capturedOwner, capturedCompanyId, evictedGeneration)) {
        return { outcome: 'unavailable' }
      }

      return result
    }

    const current = $state.get()
    const hasCachedSnapshot = current.snapshotDigest !== null
    const marksStale =
      result.outcome === 'unavailable' || result.outcome === 'unauthenticated' || result.outcome === 'rate_limited'

    $state.set({
      ...current,
      savingMemberRefs: nextSavingRefs,
      stale: hasCachedSnapshot && marksStale ? true : current.stale,
      lastError: result.outcome,
      retryAfterSeconds: result.retryAfterSeconds ?? null
    })

    if (!isCurrentScope(capturedOwner, capturedCompanyId, capturedGeneration)) {
      return { outcome: 'unavailable' }
    }

    return result
  }

  return {
    $state,
    getState: () => $state.get(),
    subscribe: listener => $state.subscribe(listener),
    setScope,
    signOut,
    onCompanyLeave: evictCompany,
    evictCompany,
    invalidateForAuthorityGeneration,
    load,
    updateDescription
  }
}
