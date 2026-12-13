import { atom, type ReadableAtom } from 'nanostores'

import {
  isValidPersonalContactId,
  type MatrixContactsBridge,
  parsePersonalContactRemoveRequest,
  parsePersonalContactSaveRequest,
  parsePersonalContactUpdateRequest,
  PERSONAL_CONTACTS_SCHEMA_VERSION,
  type PersonalContact,
  type PersonalContactBridgeIdentity,
  type PersonalContactListResult,
  type PersonalContactReadResult,
  type PersonalContactRemoveRequest,
  type PersonalContactRemoveResult,
  type PersonalContactSaveRequest,
  type PersonalContactSaveResult,
  type PersonalContactUpdateRequest,
  type PersonalContactUpdateResult
} from '../../../shared/matrix-contacts'

/**
 * Account-scoped, generation-fenced renderer store for Personal Contacts (`atum.contacts/1`).
 *
 * Guarantees:
 * - Keyed and fenced by `(owner, deviceId, generation)`; account switches and sign-out
 *   reset synchronously, discard any in-flight mutations, and return `{ outcome: 'unauthenticated' }`
 *   to awaiting callers from prior scopes (never leaking prior-account contact payloads).
 * - Monotonic ordering by server `bookRevision`, per-contact `revision`, and removal tombstones:
 *   delayed `GET /contacts` or `GET /contacts/{id}` responses never overwrite newer state or
 *   resurrect deleted contacts.
 * - One Cache Rule: cached contacts are mutated ONLY by authoritative `200`/`201` bodies,
 *   `409 conflict` `current` (`current: null` evicts), or `404 not_found` on item routes.
 *   `503`/network/timeout/`401`/`403`/`429` keep last known state marked `stale: true` and
 *   NEVER render an authoritative empty book.
 * - `404 not_found` on `GET /contacts` marks `status: 'disabled'` so UI hides the entry.
 * - Save retry safety: a first-attempt `POST` receiving definitive `409 scope: 'book'` with
 *   `current: null` re-issues ONCE with the returned `bookRevision`; repeats after an
 *   unknown outcome (`503`/timeout) freeze their original `expectedBookRevision` (never
 *   cleared by `load()` and never silently bumped to a newer `bookRevision`) and NEVER
 *   auto-reissue on `409 scope: 'book', current: null`.
 * - Zero unbound global singleton, zero dependency on OS Contacts, and zero coupling to
 *   Guest, Friends, or Team Space caches.
 */

export type PersonalContactsStatus = 'idle' | 'loading' | 'ready' | 'disabled' | 'error'

export type PersonalContactsErrorCode =
  | 'invalid'
  | 'unauthenticated'
  | 'denied'
  | 'too_large'
  | 'rate_limited'
  | 'unavailable'
  | 'subject_unavailable'
  | 'limit_reached'
  | 'conflict'

export interface PersonalContactsError {
  code: PersonalContactsErrorCode
  retryAfterSeconds?: number
}

export interface PersonalContactsState {
  owner: string
  deviceId: string
  generation: number
  status: PersonalContactsStatus
  refreshing: boolean
  hasAuthoritativeList: boolean
  bookRevision: number | null
  contacts: readonly PersonalContact[]
  byId: Readonly<Record<string, PersonalContact>>
  byMatrixUser: Readonly<Record<string, PersonalContact>>
  stale: boolean
  lastError: PersonalContactsError | null
}

export interface PersonalContactSaveInput {
  subject: { matrixUser: string }
  alias?: string | null
  relationship?: string | null
  note?: string | null
  expectedBookRevision?: number
}

export interface PersonalContactSaveOptions {
  /**
   * Set true when repeating a save whose previous attempt had an unknown outcome
   * (timeout / 503). Requires/freezes the original `expectedBookRevision` (never
   * silently substituting a newer `state.bookRevision`) and prevents automatic
   * re-issue on `409 scope: 'book', current: null`.
   */
  isRepeat?: boolean
  /** Alias for `isRepeat`. */
  isRepeatAfterUnknownOutcome?: boolean
}

export interface PersonalContactUpdateInput {
  expectedRevision?: number
  alias?: string | null
  relationship?: string | null
  note?: string | null
}

export interface PersonalContactsStore {
  readonly $state: ReadableAtom<PersonalContactsState>
  getState(): PersonalContactsState
  bindAccount(identity: PersonalContactBridgeIdentity | null | undefined): number
  setAccountScope(identity: PersonalContactBridgeIdentity | null | undefined): number
  reset(): number
  findById(contactId: string): PersonalContact | undefined
  findByMatrixUser(matrixUser: string): PersonalContact | undefined
  load(): Promise<PersonalContactListResult>
  read(contactId: string): Promise<PersonalContactReadResult>
  save(input: PersonalContactSaveInput, options?: PersonalContactSaveOptions): Promise<PersonalContactSaveResult>
  update(contactId: string, input: PersonalContactUpdateInput): Promise<PersonalContactUpdateResult>
  remove(contactId: string, expectedRevision?: number): Promise<PersonalContactRemoveResult>
}

export interface CreatePersonalContactsStoreOptions {
  getBridge?: () => MatrixContactsBridge | undefined
}

const FENCED_RESULT = { outcome: 'unauthenticated' } as const

function defaultBridge(): MatrixContactsBridge | undefined {
  try {
    return typeof window === 'undefined' ? undefined : window.atumMatrix?.contacts
  } catch {
    return undefined
  }
}

function sortContacts(contacts: readonly PersonalContact[]): readonly PersonalContact[] {
  return [...contacts].sort((a, b) => {
    const aLabel = a.alias ?? a.subject.matrixUser
    const bLabel = b.alias ?? b.subject.matrixUser
    const cmp = aLabel.localeCompare(bLabel)

    return cmp !== 0 ? cmp : a.contactId.localeCompare(b.contactId)
  })
}

function indexContacts(contacts: readonly PersonalContact[]): {
  contacts: readonly PersonalContact[]
  byId: Readonly<Record<string, PersonalContact>>
  byMatrixUser: Readonly<Record<string, PersonalContact>>
} {
  const sorted = sortContacts(contacts)
  const byId: Record<string, PersonalContact> = {}
  const byMatrixUser: Record<string, PersonalContact> = {}

  for (const contact of sorted) {
    byId[contact.contactId] = contact
    byMatrixUser[contact.subject.matrixUser] = contact
  }

  return { contacts: sorted, byId, byMatrixUser }
}

function upsertContactList(existing: readonly PersonalContact[], next: PersonalContact): readonly PersonalContact[] {
  const filtered = existing.filter(
    item => item.contactId !== next.contactId && item.subject.matrixUser !== next.subject.matrixUser
  )

  return [...filtered, next]
}

function evictByContactId(existing: readonly PersonalContact[], contactId: string): readonly PersonalContact[] {
  return existing.filter(item => item.contactId !== contactId)
}

function evictByMatrixUser(existing: readonly PersonalContact[], matrixUser: string): readonly PersonalContact[] {
  return existing.filter(item => item.subject.matrixUser !== matrixUser)
}

function nextBookRevision(current: number | null, incoming: number): number {
  return current === null ? incoming : Math.max(current, incoming)
}

function makeEmptyState(owner: string, deviceId: string, generation: number): PersonalContactsState {
  return {
    owner,
    deviceId,
    generation,
    status: 'idle',
    refreshing: false,
    hasAuthoritativeList: false,
    bookRevision: null,
    contacts: [],
    byId: {},
    byMatrixUser: {},
    stale: false,
    lastError: null
  }
}

function toStoreError(
  result:
    | { outcome: 'invalid' | 'unauthenticated' | 'denied' | 'too_large' | 'unavailable' | 'subject_unavailable' }
    | { outcome: 'rate_limited'; retryAfterSeconds?: number }
    | { outcome: 'limit_reached' }
    | { outcome: 'conflict' }
): PersonalContactsError {
  if (result.outcome === 'rate_limited') {
    return {
      code: 'rate_limited',
      ...(result.retryAfterSeconds !== undefined ? { retryAfterSeconds: result.retryAfterSeconds } : {})
    }
  }

  return { code: result.outcome }
}

function identityForState(state: PersonalContactsState): PersonalContactBridgeIdentity | undefined {
  return state.owner && state.deviceId ? { userId: state.owner, deviceId: state.deviceId } : undefined
}

export function createPersonalContactsStore(options: CreatePersonalContactsStoreOptions = {}): PersonalContactsStore {
  const resolveBridge = options.getBridge ?? defaultBridge
  let generationCounter = 0
  const $state = atom<PersonalContactsState>(makeEmptyState('', '', generationCounter))

  let inFlightLoad: { generation: number; promise: Promise<PersonalContactListResult> } | null = null
  // Tracks subjects whose previous POST ended in an unknown outcome (503 / network / timeout)
  // within this generation -> frozen original expectedBookRevision. Never cleared by `load()`.
  const unknownOutcomeSaves = new Map<string, number>()
  // Hard-deleted contactIds (proven by DELETE 200 or 409 current: null) can never legitimately reappear.
  const permanentlyRemovedContactIds = new Set<string>()
  // Highest bookRevision at which a subject was proven removed or absent (`DELETE 200` / `409 current: null`).
  const removedSubjectAtBookRevision = new Map<string, number>()
  // Highest bookRevision observed per subject so concurrent edits across different contacts never drop each other.
  const subjectBookRevision = new Map<string, number>()
  // Highest bookRevision of any applied authoritative `GET /contacts` list within this account generation.
  let authoritativeListBookRevision: number | null = null

  function resetInternal(owner: string, deviceId: string): number {
    generationCounter += 1
    inFlightLoad = null
    unknownOutcomeSaves.clear()
    permanentlyRemovedContactIds.clear()
    removedSubjectAtBookRevision.clear()
    subjectBookRevision.clear()
    authoritativeListBookRevision = null
    $state.set(makeEmptyState(owner, deviceId, generationCounter))

    return generationCounter
  }

  function recordSubjectBookRevision(matrixUser: string, bookRevision: number): void {
    const prev = subjectBookRevision.get(matrixUser)

    if (prev === undefined || bookRevision > prev) {
      subjectBookRevision.set(matrixUser, bookRevision)
    }
  }

  function isCurrentGeneration(generation: number): boolean {
    return $state.get().generation === generation
  }

  function recordSubjectRemovedAt(matrixUser: string, bookRevision: number): void {
    const prev = removedSubjectAtBookRevision.get(matrixUser)

    if (prev === undefined || bookRevision > prev) {
      removedSubjectAtBookRevision.set(matrixUser, bookRevision)
    }
  }

  function applyAuthoritativeList(
    generation: number,
    bookRevision: number,
    contacts: readonly PersonalContact[]
  ): void {
    if (!isCurrentGeneration(generation)) {
      return
    }

    const prev = $state.get()

    // Monotonic bookRevision guard: a delayed list older than already-applied state must not overwrite it.
    if (
      (prev.bookRevision !== null && bookRevision < prev.bookRevision) ||
      (authoritativeListBookRevision !== null && bookRevision < authoritativeListBookRevision)
    ) {
      $state.set({
        ...prev,
        refreshing: false
      })

      return
    }

    authoritativeListBookRevision =
      authoritativeListBookRevision === null ? bookRevision : Math.max(authoritativeListBookRevision, bookRevision)

    const filtered: PersonalContact[] = []

    for (const incoming of contacts) {
      if (permanentlyRemovedContactIds.has(incoming.contactId)) {
        continue
      }

      const subjectRemovedAt = removedSubjectAtBookRevision.get(incoming.subject.matrixUser)

      if (subjectRemovedAt !== undefined && bookRevision <= subjectRemovedAt) {
        continue
      }

      const existing = Object.hasOwn(prev.byId, incoming.contactId) ? prev.byId[incoming.contactId] : undefined

      if (existing && prev.bookRevision === bookRevision && incoming.revision < existing.revision) {
        filtered.push(existing)

        continue
      }

      filtered.push(incoming)
      recordSubjectBookRevision(incoming.subject.matrixUser, bookRevision)
    }

    const indexed = indexContacts(filtered)

    $state.set({
      ...prev,
      status: 'ready',
      refreshing: false,
      hasAuthoritativeList: true,
      bookRevision,
      contacts: indexed.contacts,
      byId: indexed.byId,
      byMatrixUser: indexed.byMatrixUser,
      stale: false,
      lastError: null
    })
  }

  function applyDisabled(generation: number): void {
    if (!isCurrentGeneration(generation)) {
      return
    }

    const prev = $state.get()

    // Keep confirmed tombstones, unknownOutcomeSaves, and authoritativeListBookRevision for the
    // account generation so a transient 404 (feature toggle) never lets stale pre-delete reads or
    // repeat saves resurrect deleted contacts.
    $state.set({
      ...makeEmptyState(prev.owner, prev.deviceId, prev.generation),
      status: 'disabled'
    })
  }

  function applyContactUpsert(generation: number, bookRevision: number, contact: PersonalContact): void {
    if (!isCurrentGeneration(generation)) {
      return
    }

    const prev = $state.get()

    // Never resurrect a confirmed hard-deleted contactId.
    if (permanentlyRemovedContactIds.has(contact.contactId)) {
      return
    }

    // Never resurrect a contact that a newer or equal authoritative list already omitted (including an empty list).
    const existingById = Object.hasOwn(prev.byId, contact.contactId) ? prev.byId[contact.contactId] : undefined

    if (
      authoritativeListBookRevision !== null &&
      bookRevision <= authoritativeListBookRevision &&
      !existingById
    ) {
      return
    }

    // Never resurrect a subject from a response at or before its confirmed removal revision.
    const subjectRemovedAt = removedSubjectAtBookRevision.get(contact.subject.matrixUser)

    if (subjectRemovedAt !== undefined && bookRevision <= subjectRemovedAt) {
      return
    }

    // Never revert an existing contact to an older per-contact revision.
    if (existingById && contact.revision < existingById.revision) {
      return
    }

    // Never replace a newer re-saved contact for the same subject with a stale/same-revision payload.
    const existingBySubject = Object.hasOwn(prev.byMatrixUser, contact.subject.matrixUser)
      ? prev.byMatrixUser[contact.subject.matrixUser]
      : undefined
    const existingSubjectBookRevision = subjectBookRevision.get(contact.subject.matrixUser)

    if (
      existingBySubject &&
      existingBySubject.contactId !== contact.contactId &&
      existingSubjectBookRevision !== undefined &&
      bookRevision <= existingSubjectBookRevision
    ) {
      return
    }

    recordSubjectBookRevision(contact.subject.matrixUser, bookRevision)

    const indexed = indexContacts(upsertContactList(prev.contacts, contact))

    $state.set({
      ...prev,
      status: prev.hasAuthoritativeList ? 'ready' : prev.status,
      bookRevision: nextBookRevision(prev.bookRevision, bookRevision),
      contacts: indexed.contacts,
      byId: indexed.byId,
      byMatrixUser: indexed.byMatrixUser,
      lastError: null
    })
  }

  function applyEvictContactId(
    generation: number,
    contactId: string,
    bookRevision?: number,
    options: { permanent?: boolean } = {}
  ): void {
    if (!isCurrentGeneration(generation)) {
      return
    }

    const prev = $state.get()
    const permanent = options.permanent === true
    const existing = Object.hasOwn(prev.byId, contactId) ? prev.byId[contactId] : undefined

    const effectiveBookRevision =
      bookRevision !== undefined ? nextBookRevision(prev.bookRevision, bookRevision) : prev.bookRevision

    // Only permanently tombstone on authoritative removal (`DELETE 200` / `409 current: null`).
    // A bare item `404` can also come from the feature flag being off and must not hide rows
    // from a later authoritative `GET /contacts` list.
    if (permanent) {
      permanentlyRemovedContactIds.add(contactId)

      if (existing) {
        const removalRevision = bookRevision ?? effectiveBookRevision ?? 0

        recordSubjectRemovedAt(existing.subject.matrixUser, removalRevision)
        recordSubjectBookRevision(existing.subject.matrixUser, removalRevision)
      }
    }

    const indexed = indexContacts(evictByContactId(prev.contacts, contactId))

    $state.set({
      ...prev,
      status: prev.hasAuthoritativeList ? 'ready' : prev.status,
      bookRevision: effectiveBookRevision,
      contacts: indexed.contacts,
      byId: indexed.byId,
      byMatrixUser: indexed.byMatrixUser,
      lastError: null
    })
  }

  function applyEvictMatrixUser(generation: number, matrixUser: string, bookRevision: number): void {
    if (!isCurrentGeneration(generation)) {
      return
    }

    const prev = $state.get()

    // A stale `409 current: null` older than this subject's last known revision must not evict a newer save.
    const seenAt = subjectBookRevision.get(matrixUser)

    if (seenAt !== undefined && bookRevision < seenAt) {
      return
    }

    recordSubjectRemovedAt(matrixUser, bookRevision)
    recordSubjectBookRevision(matrixUser, bookRevision)

    const existing = Object.hasOwn(prev.byMatrixUser, matrixUser) ? prev.byMatrixUser[matrixUser] : undefined

    if (existing) {
      permanentlyRemovedContactIds.add(existing.contactId)
    }

    const indexed = indexContacts(evictByMatrixUser(prev.contacts, matrixUser))

    $state.set({
      ...prev,
      status: prev.hasAuthoritativeList ? 'ready' : prev.status,
      bookRevision: nextBookRevision(prev.bookRevision, bookRevision),
      contacts: indexed.contacts,
      byId: indexed.byId,
      byMatrixUser: indexed.byMatrixUser,
      lastError: null
    })
  }

  function applyNonAuthoritativeFailure(
    generation: number,
    error: PersonalContactsError,
    options: { isListLoad?: boolean; markStale?: boolean } = {}
  ): void {
    if (!isCurrentGeneration(generation)) {
      return
    }

    const prev = $state.get()
    const hasData = prev.hasAuthoritativeList || prev.contacts.length > 0

    if (options.isListLoad) {
      $state.set({
        ...prev,
        // One Cache Rule: if we already hold authoritative state, keep it marked stale
        // and NEVER flip to an empty list; if we never loaded, surface explicit error.
        status: hasData ? 'ready' : 'error',
        refreshing: false,
        stale: true,
        lastError: error
      })

      return
    }

    $state.set({
      ...prev,
      stale: options.markStale && hasData ? true : prev.stale,
      lastError: error
    })
  }

  async function callBridgeSafely<T extends { outcome: string }>(
    invoke: () => Promise<T>,
    fallback: T
  ): Promise<T> {
    try {
      const result = await invoke()

      return result ?? fallback
    } catch {
      return fallback
    }
  }

  function bindAccountScope(identity: PersonalContactBridgeIdentity | null | undefined): number {
    const current = $state.get()
    const nextOwner = identity?.userId ?? ''
    const nextDeviceId = identity?.deviceId ?? ''

    if (current.owner !== nextOwner || current.deviceId !== nextDeviceId) {
      return resetInternal(nextOwner, nextDeviceId)
    }

    return current.generation
  }

  return {
    $state,

    getState(): PersonalContactsState {
      return $state.get()
    },

    bindAccount: bindAccountScope,

    setAccountScope: bindAccountScope,

    reset(): number {
      return resetInternal('', '')
    },

    findById(contactId: string): PersonalContact | undefined {
      const state = $state.get()

      return Object.hasOwn(state.byId, contactId) ? state.byId[contactId] : undefined
    },

    findByMatrixUser(matrixUser: string): PersonalContact | undefined {
      const state = $state.get()

      return Object.hasOwn(state.byMatrixUser, matrixUser) ? state.byMatrixUser[matrixUser] : undefined
    },

    async load(): Promise<PersonalContactListResult> {
      const state = $state.get()
      const bridge = resolveBridge()

      if (!state.owner) {
        return { outcome: 'unauthenticated' }
      }

      if (!bridge) {
        applyNonAuthoritativeFailure(state.generation, { code: 'unavailable' }, { isListLoad: true })

        return { outcome: 'unavailable' }
      }

      if (inFlightLoad && inFlightLoad.generation === state.generation) {
        return inFlightLoad.promise
      }

      const generation = state.generation
      const identity = identityForState(state)

      $state.set({
        ...state,
        status: state.hasAuthoritativeList ? 'ready' : 'loading',
        refreshing: true,
        lastError: null
      })

      let promise!: Promise<PersonalContactListResult>

      promise = (async (): Promise<PersonalContactListResult> => {
        try {
          const result = await callBridgeSafely<PersonalContactListResult>(
            () => bridge.list(identity),
            { outcome: 'unavailable' }
          )

          if (!isCurrentGeneration(generation)) {
            return FENCED_RESULT
          }

          if (result.outcome === 'ok') {
            applyAuthoritativeList(generation, result.bookRevision, result.contacts)
          } else if (result.outcome === 'not_found') {
            applyDisabled(generation)
          } else {
            applyNonAuthoritativeFailure(generation, toStoreError(result), { isListLoad: true })
          }

          return isCurrentGeneration(generation) ? result : FENCED_RESULT
        } finally {
          if (inFlightLoad?.promise === promise) {
            inFlightLoad = null
          }
        }
      })()

      inFlightLoad = { generation, promise }

      return promise
    },

    async read(contactId: string): Promise<PersonalContactReadResult> {
      const state = $state.get()
      const bridge = resolveBridge()

      if (!state.owner) {
        return { outcome: 'unauthenticated' }
      }

      if (!isValidPersonalContactId(contactId)) {
        return { outcome: 'invalid' }
      }

      if (!bridge) {
        applyNonAuthoritativeFailure(state.generation, { code: 'unavailable' }, { markStale: true })

        return { outcome: 'unavailable' }
      }

      const generation = state.generation
      const identity = identityForState(state)

      const result = await callBridgeSafely<PersonalContactReadResult>(
        () => bridge.read(contactId, identity),
        { outcome: 'unavailable' }
      )

      if (!isCurrentGeneration(generation)) {
        return FENCED_RESULT
      }

      if (result.outcome === 'ok') {
        applyContactUpsert(generation, result.bookRevision, result.contact)
      } else if (result.outcome === 'not_found') {
        applyEvictContactId(generation, contactId, undefined, { permanent: false })
      } else {
        applyNonAuthoritativeFailure(generation, toStoreError(result), {
          markStale: result.outcome === 'unavailable' || result.outcome === 'unauthenticated'
        })
      }

      return isCurrentGeneration(generation) ? result : FENCED_RESULT
    },

    async save(
      input: PersonalContactSaveInput,
      saveOptions: PersonalContactSaveOptions = {}
    ): Promise<PersonalContactSaveResult> {
      const state = $state.get()
      const bridge = resolveBridge()

      if (!state.owner) {
        return { outcome: 'unauthenticated' }
      }

      const buildRequest = (expectedBookRevision: number): PersonalContactSaveRequest | null =>
        parsePersonalContactSaveRequest({
          schemaVersion: PERSONAL_CONTACTS_SCHEMA_VERSION,
          expectedBookRevision,
          subject: input.subject,
          ...(input.alias !== undefined ? { alias: input.alias } : {}),
          ...(input.relationship !== undefined ? { relationship: input.relationship } : {}),
          ...(input.note !== undefined ? { note: input.note } : {})
        })

      const subjectKey = typeof input.subject?.matrixUser === 'string' ? input.subject.matrixUser : ''
      const explicitRepeat = saveOptions.isRepeat === true || saveOptions.isRepeatAfterUnknownOutcome === true
      const frozenRevision = subjectKey ? unknownOutcomeSaves.get(subjectKey) : undefined
      const isRepeat = explicitRepeat || frozenRevision !== undefined

      // Repeat safety: when a frozen revision is known for this subject, NEVER allow a caller
      // (explicit repeat or not) to override it with a different revision; and when explicitRepeat
      // is set with no tracked frozen revision, require the caller's original expectedBookRevision.
      if (
        frozenRevision !== undefined &&
        input.expectedBookRevision !== undefined &&
        input.expectedBookRevision !== frozenRevision
      ) {
        return { outcome: 'invalid' }
      }

      const initialExpectedBookRevision =
        frozenRevision !== undefined
          ? frozenRevision
          : explicitRepeat
            ? input.expectedBookRevision
            : (input.expectedBookRevision ?? state.bookRevision ?? 0)

      if (initialExpectedBookRevision === undefined) {
        return { outcome: 'invalid' }
      }

      const initialRequest = buildRequest(initialExpectedBookRevision)

      if (!initialRequest) {
        return { outcome: 'invalid' }
      }

      if (!bridge) {
        applyNonAuthoritativeFailure(state.generation, { code: 'unavailable' }, { markStale: true })

        return { outcome: 'unavailable' }
      }

      const generation = state.generation
      const identity = identityForState(state)
      const subjectMxid = initialRequest.subject.matrixUser

      const first = await callBridgeSafely<PersonalContactSaveResult>(
        () => bridge.save(initialRequest, identity),
        { outcome: 'unavailable' }
      )

      if (!isCurrentGeneration(generation)) {
        return FENCED_RESULT
      }

      if (first.outcome === 'ok') {
        unknownOutcomeSaves.delete(subjectMxid)
        applyContactUpsert(generation, first.bookRevision, first.contact)

        return isCurrentGeneration(generation) ? first : FENCED_RESULT
      }

      if (first.outcome === 'conflict') {
        unknownOutcomeSaves.delete(subjectMxid)

        if (first.current !== null) {
          // Present record exists on the server: adopt it and never re-issue.
          applyContactUpsert(generation, first.bookRevision, first.current)

          return isCurrentGeneration(generation) ? first : FENCED_RESULT
        }

        // `current: null` means the subject is not saved on the server; evict any local entry.
        applyEvictMatrixUser(generation, subjectMxid, first.bookRevision)

        if (!isCurrentGeneration(generation)) {
          return FENCED_RESULT
        }

        // Retry rule: a definitive `409 scope: 'book'` with `current: null` on a FIRST
        // attempt (known not to have applied) MAY re-issue ONCE with the returned bookRevision.
        // Repeats after an unknown outcome MUST NOT re-issue automatically.
        if (first.scope === 'book' && !isRepeat) {
          const retryRequest = buildRequest(first.bookRevision)

          if (!retryRequest) {
            return isCurrentGeneration(generation) ? first : FENCED_RESULT
          }

          const second = await callBridgeSafely<PersonalContactSaveResult>(
            () => bridge.save(retryRequest, identity),
            { outcome: 'unavailable' }
          )

          if (!isCurrentGeneration(generation)) {
            return FENCED_RESULT
          }

          if (second.outcome === 'ok') {
            unknownOutcomeSaves.delete(subjectMxid)
            applyContactUpsert(generation, second.bookRevision, second.contact)
          } else if (second.outcome === 'conflict') {
            unknownOutcomeSaves.delete(subjectMxid)

            if (second.current !== null) {
              applyContactUpsert(generation, second.bookRevision, second.current)
            } else {
              applyEvictMatrixUser(generation, subjectMxid, second.bookRevision)
            }
          } else if (second.outcome === 'limit_reached') {
            unknownOutcomeSaves.delete(subjectMxid)
            const prev = $state.get()

            $state.set({
              ...prev,
              bookRevision: nextBookRevision(prev.bookRevision, second.bookRevision),
              lastError: { code: 'limit_reached' }
            })
          } else if (second.outcome === 'not_found') {
            applyDisabled(generation)
          } else if (second.outcome === 'unavailable') {
            unknownOutcomeSaves.set(subjectMxid, retryRequest.expectedBookRevision)
            applyNonAuthoritativeFailure(generation, toStoreError(second), { markStale: true })
          } else {
            applyNonAuthoritativeFailure(generation, toStoreError(second), {
              markStale: second.outcome === 'unauthenticated'
            })
          }

          return isCurrentGeneration(generation) ? second : FENCED_RESULT
        }

        return isCurrentGeneration(generation) ? first : FENCED_RESULT
      }

      if (first.outcome === 'limit_reached') {
        unknownOutcomeSaves.delete(subjectMxid)
        const prev = $state.get()

        $state.set({
          ...prev,
          bookRevision: nextBookRevision(prev.bookRevision, first.bookRevision),
          lastError: { code: 'limit_reached' }
        })

        return isCurrentGeneration(generation) ? first : FENCED_RESULT
      }

      if (first.outcome === 'not_found') {
        applyDisabled(generation)

        return isCurrentGeneration(generation) ? first : FENCED_RESULT
      }

      if (first.outcome === 'unavailable') {
        if (!unknownOutcomeSaves.has(subjectMxid)) {
          unknownOutcomeSaves.set(subjectMxid, initialExpectedBookRevision)
        }

        applyNonAuthoritativeFailure(generation, toStoreError(first), { markStale: true })

        return isCurrentGeneration(generation) ? first : FENCED_RESULT
      }

      applyNonAuthoritativeFailure(generation, toStoreError(first), {
        markStale: first.outcome === 'unauthenticated'
      })

      return isCurrentGeneration(generation) ? first : FENCED_RESULT
    },

    async update(contactId: string, input: PersonalContactUpdateInput): Promise<PersonalContactUpdateResult> {
      const state = $state.get()
      const bridge = resolveBridge()

      if (!state.owner) {
        return { outcome: 'unauthenticated' }
      }

      if (!isValidPersonalContactId(contactId)) {
        return { outcome: 'invalid' }
      }

      const expectedRevision = input.expectedRevision ?? state.byId[contactId]?.revision

      const request: PersonalContactUpdateRequest | null = parsePersonalContactUpdateRequest({
        schemaVersion: PERSONAL_CONTACTS_SCHEMA_VERSION,
        expectedRevision,
        ...(input.alias !== undefined ? { alias: input.alias } : {}),
        ...(input.relationship !== undefined ? { relationship: input.relationship } : {}),
        ...(input.note !== undefined ? { note: input.note } : {})
      })

      if (!request) {
        return { outcome: 'invalid' }
      }

      if (!bridge) {
        applyNonAuthoritativeFailure(state.generation, { code: 'unavailable' }, { markStale: true })

        return { outcome: 'unavailable' }
      }

      const generation = state.generation
      const identity = identityForState(state)

      const result = await callBridgeSafely<PersonalContactUpdateResult>(
        () => bridge.update(contactId, request, identity),
        { outcome: 'unavailable' }
      )

      if (!isCurrentGeneration(generation)) {
        return FENCED_RESULT
      }

      if (result.outcome === 'ok') {
        applyContactUpsert(generation, result.bookRevision, result.contact)
      } else if (result.outcome === 'conflict') {
        if (result.current !== null) {
          applyContactUpsert(generation, result.bookRevision, result.current)
        } else {
          applyEvictContactId(generation, contactId, result.bookRevision, { permanent: true })
        }
      } else if (result.outcome === 'not_found') {
        applyEvictContactId(generation, contactId, undefined, { permanent: false })
      } else {
        applyNonAuthoritativeFailure(generation, toStoreError(result), {
          markStale: result.outcome === 'unavailable' || result.outcome === 'unauthenticated'
        })
      }

      return isCurrentGeneration(generation) ? result : FENCED_RESULT
    },

    async remove(contactId: string, expectedRevision?: number): Promise<PersonalContactRemoveResult> {
      const state = $state.get()
      const bridge = resolveBridge()

      if (!state.owner) {
        return { outcome: 'unauthenticated' }
      }

      if (!isValidPersonalContactId(contactId)) {
        return { outcome: 'invalid' }
      }

      const revision = expectedRevision ?? state.byId[contactId]?.revision

      const request: PersonalContactRemoveRequest | null = parsePersonalContactRemoveRequest({
        schemaVersion: PERSONAL_CONTACTS_SCHEMA_VERSION,
        expectedRevision: revision
      })

      if (!request) {
        return { outcome: 'invalid' }
      }

      if (!bridge) {
        applyNonAuthoritativeFailure(state.generation, { code: 'unavailable' }, { markStale: true })

        return { outcome: 'unavailable' }
      }

      const generation = state.generation
      const identity = identityForState(state)

      const result = await callBridgeSafely<PersonalContactRemoveResult>(
        () => bridge.remove(contactId, request, identity),
        { outcome: 'unavailable' }
      )

      if (!isCurrentGeneration(generation)) {
        return FENCED_RESULT
      }

      if (result.outcome === 'ok') {
        applyEvictContactId(generation, result.contactId, result.bookRevision, { permanent: true })
      } else if (result.outcome === 'conflict') {
        if (result.current !== null) {
          applyContactUpsert(generation, result.bookRevision, result.current)
        } else {
          applyEvictContactId(generation, contactId, result.bookRevision, { permanent: true })
        }
      } else if (result.outcome === 'not_found') {
        // 404 on DELETE evicts locally without permanently tombstoning against a later authoritative list
        // (since the feature flag off also returns 404).
        applyEvictContactId(generation, contactId, undefined, { permanent: false })
      } else {
        applyNonAuthoritativeFailure(generation, toStoreError(result), {
          markStale: result.outcome === 'unavailable' || result.outcome === 'unauthenticated'
        })
      }

      return isCurrentGeneration(generation) ? result : FENCED_RESULT
    }
  }
}
