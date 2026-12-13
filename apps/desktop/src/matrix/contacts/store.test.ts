import { describe, expect, it, vi } from 'vitest'

import type {
  MatrixContactsBridge,
  PersonalContact,
  PersonalContactListResult,
  PersonalContactReadResult,
  PersonalContactSaveResult,
  PersonalContactUpdateResult
} from '../../../shared/matrix-contacts'

import { createPersonalContactsStore } from './store'

function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(res => {
    resolve = res
  })

  return { promise, resolve }
}

const ALICE = { userId: '@alice:chat.example', deviceId: 'DEV_A' }
const BOB = { userId: '@bob:chat.example', deviceId: 'DEV_B' }

const BINH_ID = '0b6f5c9b-1c2d-4e5f-8a9b-0c1d2e3f4a5b'
const LAN_ID = '1c7a6d0c-2d3e-4f6a-9b0c-1d2e3f4a5b6c'

const BINH: PersonalContact = {
  contactId: BINH_ID,
  subject: { matrixUser: '@binh:chat.example', state: 'active' },
  alias: 'B\u00ecnh',
  relationship: 'friend',
  note: 'Met at Hanoi meetup',
  revision: 1,
  createdAt: '2026-12-13T02:00:00Z',
  updatedAt: '2026-12-13T02:00:00Z'
}

const LAN: PersonalContact = {
  contactId: LAN_ID,
  subject: { matrixUser: '@lan:chat.example', state: 'active' },
  alias: 'Lan',
  relationship: 'colleague',
  note: null,
  revision: 2,
  createdAt: '2026-12-13T02:05:00Z',
  updatedAt: '2026-12-13T02:10:00Z'
}

function makeBridge(overrides: Partial<MatrixContactsBridge> = {}): MatrixContactsBridge {
  return {
    list: vi.fn(async () => ({ outcome: 'ok' as const, bookRevision: 0, contacts: [] })),
    read: vi.fn(async () => ({ outcome: 'not_found' as const })),
    save: vi.fn(async () => ({ outcome: 'ok' as const, bookRevision: 1, contact: BINH })),
    update: vi.fn(async () => ({ outcome: 'ok' as const, bookRevision: 2, contact: { ...BINH, revision: 2 } })),
    remove: vi.fn(async () => ({ outcome: 'ok' as const, bookRevision: 3, contactId: BINH_ID, removed: true as const })),
    ...overrides
  }
}

describe('PersonalContactsStore (atum.contacts/1)', () => {
  it('fences all state by account generation and neither mutates store nor returns prior-account data across switch or sign-out', async () => {
    let resolveList!: (result: PersonalContactListResult) => void

    const deferredList = new Promise<PersonalContactListResult>(resolve => {
      resolveList = resolve
    })

    let resolveRead!: (result: PersonalContactReadResult) => void

    const deferredRead = new Promise<PersonalContactReadResult>(resolve => {
      resolveRead = resolve
    })

    const bridge = makeBridge({
      list: vi.fn(() => deferredList),
      read: vi.fn(() => deferredRead)
    })

    const store = createPersonalContactsStore({ getBridge: () => bridge })

    store.setAccountScope(ALICE)
    const pendingList = store.load()
    const pendingRead = store.read(BINH_ID)

    expect(store.getState().status).toBe('loading')

    // Account switches to Bob before Alice's in-flight calls resolve.
    store.setAccountScope(BOB)

    expect(store.getState().owner).toBe(BOB.userId)
    expect(store.getState().status).toBe('idle')
    expect(store.getState().contacts).toEqual([])

    resolveList({ outcome: 'ok', bookRevision: 4, contacts: [BINH] })
    resolveRead({ outcome: 'ok', bookRevision: 4, contact: BINH })

    // Awaiting callers MUST NOT receive Alice's contacts payload.
    expect(await pendingList).toEqual({ outcome: 'unauthenticated' })
    expect(await pendingRead).toEqual({ outcome: 'unauthenticated' })

    // Bob's store MUST remain completely untouched.
    expect(store.getState().owner).toBe(BOB.userId)
    expect(store.getState().status).toBe('idle')
    expect(store.getState().contacts).toEqual([])
    expect(store.getState().bookRevision).toBeNull()

    // Sign-out wipes loaded state synchronously and fences in-flight refresh.
    let resolveSignOutList!: (result: PersonalContactListResult) => void

    const list2 = vi
      .fn<MatrixContactsBridge['list']>()
      .mockResolvedValueOnce({ outcome: 'ok', bookRevision: 2, contacts: [LAN] })
      .mockImplementationOnce(
        () =>
          new Promise<PersonalContactListResult>(resolve => {
            resolveSignOutList = resolve
          })
      )

    const store2 = createPersonalContactsStore({ getBridge: () => makeBridge({ list: list2 }) })

    store2.bindAccount(ALICE)
    await store2.load()

    expect(store2.getState().contacts).toEqual([LAN])

    const inflightBeforeSignOut = store2.load()

    store2.bindAccount(null)

    expect(store2.getState().owner).toBe('')
    expect(store2.getState().contacts).toEqual([])
    expect(store2.getState().bookRevision).toBeNull()
    expect(store2.getState().status).toBe('idle')

    resolveSignOutList({ outcome: 'ok', bookRevision: 3, contacts: [LAN, BINH] })
    expect(await inflightBeforeSignOut).toEqual({ outcome: 'unauthenticated' })
    expect(store2.getState().contacts).toEqual([])
    expect(await store2.load()).toEqual({ outcome: 'unauthenticated' })
  })

  it('drops delayed GET /contacts list older than current bookRevision (Sol P1 #1 race 1)', async () => {
    let resolveDelayedList!: (result: PersonalContactListResult) => void

    const delayedList = new Promise<PersonalContactListResult>(resolve => {
      resolveDelayedList = resolve
    })

    const bridge = makeBridge({
      list: vi.fn(() => delayedList),
      save: vi.fn(async () => ({ outcome: 'ok' as const, bookRevision: 2, contact: BINH }))
    })

    const store = createPersonalContactsStore({ getBridge: () => bridge })

    store.setAccountScope(ALICE)
    const pendingList = store.load()

    // Save completes at bookRevision 2 while the earlier list@rev1 is still in flight.
    expect(
      await store.save({
        subject: { matrixUser: '@binh:chat.example' },
        alias: 'B\u00ecnh',
        expectedBookRevision: 1
      })
    ).toEqual({ outcome: 'ok', bookRevision: 2, contact: BINH })

    expect(store.getState().bookRevision).toBe(2)
    expect(store.findById(BINH_ID)).toEqual(BINH)

    // Delayed list arrives at bookRevision 1 (without BINH): MUST NOT overwrite rev 2 state.
    resolveDelayedList({ outcome: 'ok', bookRevision: 1, contacts: [LAN] })
    await pendingList

    expect(store.getState().bookRevision).toBe(2)
    expect(store.findById(BINH_ID)).toEqual(BINH)
    expect(store.findById(LAN_ID)).toBeUndefined()
    expect(store.getState().refreshing).toBe(false)
  })

  it('drops delayed GET /contacts/{id} after delete or newer update so deleted/updated contacts never revert (Sol P1 #1 race 2)', async () => {
    let resolveDelayedRead!: (result: PersonalContactReadResult) => void

    const delayedRead = new Promise<PersonalContactReadResult>(resolve => {
      resolveDelayedRead = resolve
    })

    let resolveDelayedReadForUpdate!: (result: PersonalContactReadResult) => void

    const delayedReadForUpdate = new Promise<PersonalContactReadResult>(resolve => {
      resolveDelayedReadForUpdate = resolve
    })

    const read = vi
      .fn<MatrixContactsBridge['read']>()
      .mockImplementationOnce(() => delayedRead)
      .mockImplementationOnce(() => delayedReadForUpdate)

    const updatedLan: PersonalContact = { ...LAN, note: 'Updated note', revision: 3 }

    const store = createPersonalContactsStore({
      getBridge: () =>
        makeBridge({
          list: vi.fn(async () => ({ outcome: 'ok' as const, bookRevision: 1, contacts: [BINH, LAN] })),
          read,
          remove: vi.fn(async () => ({ outcome: 'ok' as const, bookRevision: 2, contactId: BINH_ID, removed: true as const })),
          update: vi.fn(async () => ({ outcome: 'ok' as const, bookRevision: 3, contact: updatedLan }))
        })
    })

    store.setAccountScope(ALICE)
    await store.load()

    // Start item read for BINH, then delete BINH at bookRevision 2 before read resolves.
    const pendingRead = store.read(BINH_ID)

    expect(await store.remove(BINH_ID, 1)).toEqual({
      outcome: 'ok',
      bookRevision: 2,
      contactId: BINH_ID,
      removed: true
    })
    expect(store.findById(BINH_ID)).toBeUndefined()

    // Delayed item read@rev1 resolves -> MUST NOT resurrect BINH.
    resolveDelayedRead({ outcome: 'ok', bookRevision: 1, contact: BINH })
    await pendingRead
    expect(store.findById(BINH_ID)).toBeUndefined()
    expect(store.getState().bookRevision).toBe(2)

    // Start item read for LAN@rev2, then update LAN to rev3@bookRevision 3 before read resolves.
    const pendingLanRead = store.read(LAN_ID)

    expect(await store.update(LAN_ID, { expectedRevision: 2, note: 'Updated note' })).toEqual({
      outcome: 'ok',
      bookRevision: 3,
      contact: updatedLan
    })
    expect(store.findById(LAN_ID)).toEqual(updatedLan)

    // Delayed read at older revision resolves -> MUST NOT revert LAN to rev 2.
    resolveDelayedReadForUpdate({ outcome: 'ok', bookRevision: 2, contact: LAN })
    await pendingLanRead
    expect(store.findById(LAN_ID)).toEqual(updatedLan)
    expect(store.getState().bookRevision).toBe(3)
  })

  it('enforces the One Cache Rule: keeps last known state marked stale on 503/network/401 and never renders empty', async () => {
    const list = vi
      .fn<MatrixContactsBridge['list']>()
      .mockResolvedValueOnce({ outcome: 'ok', bookRevision: 5, contacts: [BINH, LAN] })
      .mockResolvedValueOnce({ outcome: 'unavailable' })
      .mockRejectedValueOnce(new Error('ipc timeout'))
      .mockResolvedValueOnce({ outcome: 'unauthenticated' })
      .mockResolvedValueOnce({ outcome: 'ok', bookRevision: 6, contacts: [] })

    const store = createPersonalContactsStore({ getBridge: () => makeBridge({ list }) })

    store.bindAccount(ALICE)
    await store.load()

    expect(store.getState().status).toBe('ready')
    expect(store.getState().stale).toBe(false)
    expect(store.getState().bookRevision).toBe(5)
    expect(store.getState().contacts).toHaveLength(2)

    // 503 unavailable -> retains contacts, marks stale: true
    expect(await store.load()).toEqual({ outcome: 'unavailable' })
    expect(store.getState().status).toBe('ready')
    expect(store.getState().stale).toBe(true)
    expect(store.getState().contacts).toHaveLength(2)
    expect(store.getState().lastError).toEqual({ code: 'unavailable' })

    // Thrown network/IPC error -> retains contacts, marks stale: true
    expect(await store.load()).toEqual({ outcome: 'unavailable' })
    expect(store.getState().status).toBe('ready')
    expect(store.getState().stale).toBe(true)
    expect(store.getState().contacts).toHaveLength(2)

    // 401 unauthenticated -> retains contacts, marks stale: true
    expect(await store.load()).toEqual({ outcome: 'unauthenticated' })
    expect(store.getState().status).toBe('ready')
    expect(store.getState().stale).toBe(true)
    expect(store.getState().contacts).toHaveLength(2)
    expect(store.getState().lastError).toEqual({ code: 'unauthenticated' })

    // Authoritative 200 with empty contacts[] replaces cache and clears stale
    expect(await store.load()).toEqual({ outcome: 'ok', bookRevision: 6, contacts: [] })
    expect(store.getState().status).toBe('ready')
    expect(store.getState().stale).toBe(false)
    expect(store.getState().hasAuthoritativeList).toBe(true)
    expect(store.getState().contacts).toEqual([])
    expect(store.getState().bookRevision).toBe(6)
  })

  it('marks initial load failure as explicit error (never ready/empty)', async () => {
    const bridge = makeBridge({
      list: vi.fn(async () => ({ outcome: 'unavailable' as const }))
    })

    const store = createPersonalContactsStore({ getBridge: () => bridge })

    store.bindAccount(ALICE)
    await store.load()

    expect(store.getState().status).toBe('error')
    expect(store.getState().stale).toBe(true)
    expect(store.getState().hasAuthoritativeList).toBe(false)
    expect(store.getState().lastError).toEqual({ code: 'unavailable' })
  })

  it('marks feature disabled on 404 from GET /contacts and evicts locally on 404 from item routes', async () => {
    const list = vi
      .fn<MatrixContactsBridge['list']>()
      .mockResolvedValueOnce({ outcome: 'ok', bookRevision: 2, contacts: [BINH, LAN] })
      .mockResolvedValueOnce({ outcome: 'not_found' })

    const remove = vi.fn<MatrixContactsBridge['remove']>().mockResolvedValueOnce({ outcome: 'not_found' })
    const read = vi.fn<MatrixContactsBridge['read']>().mockResolvedValueOnce({ outcome: 'not_found' })

    const store = createPersonalContactsStore({ getBridge: () => makeBridge({ list, remove, read }) })

    store.bindAccount(ALICE)
    await store.load()

    expect(store.findById(BINH_ID)).toEqual(BINH)
    expect(store.findById(LAN_ID)).toEqual(LAN)

    // 404 on DELETE evicts BINH locally (already removed) without disabling the feature.
    expect(await store.remove(BINH_ID, 1)).toEqual({ outcome: 'not_found' })
    expect(store.findById(BINH_ID)).toBeUndefined()
    expect(store.findById(LAN_ID)).toEqual(LAN)
    expect(store.getState().status).toBe('ready')

    // 404 on GET item evicts LAN locally without disabling the feature.
    expect(await store.read(LAN_ID)).toEqual({ outcome: 'not_found' })
    expect(store.findById(LAN_ID)).toBeUndefined()
    expect(store.getState().status).toBe('ready')

    // 404 on GET /contacts marks feature disabled so UI hides entry.
    expect(await store.load()).toEqual({ outcome: 'not_found' })
    expect(store.getState().status).toBe('disabled')
    expect(store.getState().contacts).toEqual([])
  })

  it('re-issues POST ONCE on first-attempt 409 scope:book with current:null, and never loops', async () => {
    const save = vi
      .fn<MatrixContactsBridge['save']>()
      .mockResolvedValueOnce({ outcome: 'conflict', scope: 'book', current: null, bookRevision: 9 })
      .mockResolvedValueOnce({ outcome: 'ok', bookRevision: 10, contact: BINH })

    const store = createPersonalContactsStore({
      getBridge: () =>
        makeBridge({
          list: vi.fn(async () => ({ outcome: 'ok' as const, bookRevision: 8, contacts: [] })),
          save
        })
    })

    store.bindAccount(ALICE)
    await store.load()

    const result = await store.save({
      subject: { matrixUser: '@binh:chat.example' },
      alias: 'B\u00ecnh',
      relationship: 'friend'
    })

    expect(result).toEqual({ outcome: 'ok', bookRevision: 10, contact: BINH })
    expect(save).toHaveBeenCalledTimes(2)
    expect(save.mock.calls[0]![0].expectedBookRevision).toBe(8)
    expect(save.mock.calls[1]![0].expectedBookRevision).toBe(9)
    expect(store.findByMatrixUser('@binh:chat.example')).toEqual(BINH)
    expect(store.getState().bookRevision).toBe(10)

    // If second attempt also returns 409 book/null, it stops after 2 calls (never infinite loop).
    const saveAlwaysConflict = vi.fn<MatrixContactsBridge['save']>().mockResolvedValue({
      outcome: 'conflict',
      scope: 'book',
      current: null,
      bookRevision: 11
    })

    const store2 = createPersonalContactsStore({
      getBridge: () => makeBridge({ save: saveAlwaysConflict })
    })

    store2.bindAccount(ALICE)

    const conflictRes = await store2.save({
      subject: { matrixUser: '@binh:chat.example' },
      expectedBookRevision: 10
    })

    expect(conflictRes).toEqual({ outcome: 'conflict', scope: 'book', current: null, bookRevision: 11 })
    expect(saveAlwaysConflict).toHaveBeenCalledTimes(2)
  })

  it('adopts non-null current on 409 conflict without re-issuing (Mobile edit interleaving)', async () => {
    const mobileEdited: PersonalContact = { ...BINH, note: 'Edited on Mobile', revision: 2 }

    const save = vi.fn<MatrixContactsBridge['save']>().mockResolvedValueOnce({
      outcome: 'conflict',
      scope: 'book',
      current: mobileEdited,
      bookRevision: 12
    })

    const store = createPersonalContactsStore({ getBridge: () => makeBridge({ save }) })

    store.bindAccount(ALICE)

    const result = await store.save({
      subject: { matrixUser: '@binh:chat.example' },
      alias: 'B\u00ecnh',
      expectedBookRevision: 10
    })

    expect(result).toEqual({
      outcome: 'conflict',
      scope: 'book',
      current: mobileEdited,
      bookRevision: 12
    })
    expect(save).toHaveBeenCalledTimes(1)
    expect(store.findById(BINH_ID)).toEqual(mobileEdited)
    expect(store.getState().bookRevision).toBe(12)
  })

  it('preserves frozen unknown-outcome revision across load() refresh and NEVER auto-reissues repeat POST (Sol P1 #2)', async () => {
    const list = vi
      .fn<MatrixContactsBridge['list']>()
      .mockResolvedValueOnce({ outcome: 'ok', bookRevision: 5, contacts: [LAN] })
      // Mobile deleted BINH (book moved 5 -> 6 -> 7) before Desktop refreshes:
      .mockResolvedValueOnce({ outcome: 'ok', bookRevision: 7, contacts: [LAN] })

    const save = vi
      .fn<MatrixContactsBridge['save']>()
      // Attempt 1: 503 / lost response at expectedBookRevision 5 (outcome unknown)
      .mockResolvedValueOnce({ outcome: 'unavailable' })
      // Repeat after refresh: MUST still send frozen expectedBookRevision 5 (NOT 7!), gets 409 book/null
      .mockResolvedValueOnce({ outcome: 'conflict', scope: 'book', current: null, bookRevision: 7 })
      // Subsequent brand-new user action CAN retry once on a fresh book conflict
      .mockResolvedValueOnce({ outcome: 'conflict', scope: 'book', current: null, bookRevision: 8 })
      .mockResolvedValueOnce({ outcome: 'ok', bookRevision: 9, contact: BINH })

    const store = createPersonalContactsStore({
      getBridge: () => makeBridge({ list, save })
    })

    store.bindAccount(ALICE)
    await store.load()

    // Step 1: Save ends with unknown outcome (503) at bookRevision 5 -> cache NOT mutated, marked stale.
    expect(
      await store.save({
        subject: { matrixUser: '@binh:chat.example' },
        alias: 'B\u00ecnh'
      })
    ).toEqual({ outcome: 'unavailable' })

    expect(save.mock.calls[0]![0].expectedBookRevision).toBe(5)
    expect(store.findByMatrixUser('@binh:chat.example')).toBeUndefined()
    expect(store.getState().stale).toBe(true)

    // Step 2: Refresh (`load()`) advances state.bookRevision to 7 — MUST NOT clear unknown-outcome marker!
    await store.load()
    expect(store.getState().bookRevision).toBe(7)

    // Step 3: Repeat save (even without passing expectedBookRevision) uses frozen rev 5 and NEVER auto-reissues!
    expect(
      await store.save({
        subject: { matrixUser: '@binh:chat.example' },
        alias: 'B\u00ecnh'
      })
    ).toEqual({ outcome: 'conflict', scope: 'book', current: null, bookRevision: 7 })

    expect(save).toHaveBeenCalledTimes(2)
    expect(save.mock.calls[1]![0].expectedBookRevision).toBe(5)
    expect(store.findByMatrixUser('@binh:chat.example')).toBeUndefined()

    // Step 4: Brand-new user save after definitive 409 can use single first-attempt retry again.
    expect(
      await store.save({
        subject: { matrixUser: '@binh:chat.example' },
        alias: 'B\u00ecnh'
      })
    ).toEqual({ outcome: 'ok', bookRevision: 9, contact: BINH })

    expect(save).toHaveBeenCalledTimes(4)
    expect(save.mock.calls[2]![0].expectedBookRevision).toBe(7)
    expect(save.mock.calls[3]![0].expectedBookRevision).toBe(8)
    expect(store.findByMatrixUser('@binh:chat.example')).toEqual(BINH)
  })

  it('refuses explicit isRepeat:true without a frozen expectedBookRevision instead of silently using a newer bookRevision (Sol P1 #2)', async () => {
    const save = vi.fn<MatrixContactsBridge['save']>().mockResolvedValue({
      outcome: 'conflict',
      scope: 'book',
      current: null,
      bookRevision: 4
    } satisfies PersonalContactSaveResult)

    const store = createPersonalContactsStore({
      getBridge: () =>
        makeBridge({
          list: vi.fn(async () => ({ outcome: 'ok' as const, bookRevision: 7, contacts: [BINH] })),
          save
        })
    })

    store.bindAccount(ALICE)
    await store.load()

    // Explicit `isRepeat: true` with NO expectedBookRevision and NO tracked unknown outcome
    // MUST fail closed as `invalid` with ZERO network calls (never substitute state.bookRevision=7).
    expect(
      await store.save({ subject: { matrixUser: '@lan:chat.example' } }, { isRepeat: true })
    ).toEqual({ outcome: 'invalid' })
    expect(save).not.toHaveBeenCalled()

    // Explicit `isRepeat: true` WITH frozen expectedBookRevision sends that exact revision and never auto-reissues.
    expect(
      await store.save(
        { subject: { matrixUser: '@lan:chat.example' }, expectedBookRevision: 3 },
        { isRepeat: true }
      )
    ).toEqual({ outcome: 'conflict', scope: 'book', current: null, bookRevision: 4 })
    expect(save).toHaveBeenCalledTimes(1)
    expect(save.mock.calls[0]![0].expectedBookRevision).toBe(3)
  })

  it('handles PATCH/DELETE conflicts, limit_reached, and subject_unavailable cleanly', async () => {
    const updatedServer: PersonalContact = { ...BINH, relationship: 'mentor', revision: 3 }

    const update = vi.fn<MatrixContactsBridge['update']>().mockResolvedValueOnce({
      outcome: 'conflict',
      scope: 'contact',
      current: updatedServer,
      bookRevision: 6
    })

    const remove = vi.fn<MatrixContactsBridge['remove']>().mockResolvedValueOnce({
      outcome: 'conflict',
      scope: 'contact',
      current: null,
      bookRevision: 7
    })

    const save = vi
      .fn<MatrixContactsBridge['save']>()
      .mockResolvedValueOnce({ outcome: 'limit_reached', limit: 500, bookRevision: 500 })
      .mockResolvedValueOnce({ outcome: 'subject_unavailable' })

    const store = createPersonalContactsStore({
      getBridge: () =>
        makeBridge({
          list: vi.fn(async () => ({ outcome: 'ok' as const, bookRevision: 3, contacts: [BINH] })),
          save,
          update,
          remove
        })
    })

    store.bindAccount(ALICE)
    await store.load()

    // PATCH conflict adopts server `current`
    expect(await store.update(BINH_ID, { expectedRevision: 1, relationship: 'friend' })).toEqual({
      outcome: 'conflict',
      scope: 'contact',
      current: updatedServer,
      bookRevision: 6
    })
    expect(store.findById(BINH_ID)).toEqual(updatedServer)

    // DELETE conflict with current: null evicts contact
    expect(await store.remove(BINH_ID, 2)).toEqual({
      outcome: 'conflict',
      scope: 'contact',
      current: null,
      bookRevision: 7
    })
    expect(store.findById(BINH_ID)).toBeUndefined()

    // limit_reached and subject_unavailable do not disable feature or corrupt state
    expect(await store.save({ subject: { matrixUser: '@other:chat.example' } })).toEqual({
      outcome: 'limit_reached',
      limit: 500,
      bookRevision: 500
    })
    expect(store.getState().status).toBe('ready')
    expect(store.getState().bookRevision).toBe(500)

    expect(await store.save({ subject: { matrixUser: '@bot:chat.example' } })).toEqual({
      outcome: 'subject_unavailable'
    })
    expect(store.getState().status).toBe('ready')
  })

  it('keeps concurrent edits to different contacts even when the later bookRevision returns first', async () => {
    const updateA = deferred<PersonalContactUpdateResult>()
    const updateB = deferred<PersonalContactUpdateResult>()
    const editedBinh: PersonalContact = { ...BINH, relationship: 'best friend', revision: 2 }
    const editedLan: PersonalContact = { ...LAN, relationship: 'cofounder', revision: 2 }

    const update = vi
      .fn<MatrixContactsBridge['update']>()
      .mockImplementationOnce(() => updateA.promise)
      .mockImplementationOnce(() => updateB.promise)

    const store = createPersonalContactsStore({
      getBridge: () =>
        makeBridge({
          list: vi.fn(async () => ({ outcome: 'ok' as const, bookRevision: 1, contacts: [BINH, LAN] })),
          update
        })
    })

    store.bindAccount(ALICE)
    await store.load()

    const pA = store.update(BINH_ID, { expectedRevision: 1, relationship: 'best friend' })
    const pB = store.update(LAN_ID, { expectedRevision: 1, relationship: 'cofounder' })

    // Contact B commits at bookRevision 3 and returns BEFORE Contact A (bookRevision 2).
    updateB.resolve({ outcome: 'ok', bookRevision: 3, contact: editedLan })
    await pB
    updateA.resolve({ outcome: 'ok', bookRevision: 2, contact: editedBinh })
    await pA

    expect(store.getState().bookRevision).toBe(3)
    expect(store.findById(LAN_ID)?.relationship).toBe('cofounder')
    expect(store.findById(BINH_ID)?.relationship).toBe('best friend')
  })

  it('does not permanently tombstone contacts after an item 404 when a later authoritative list returns them', async () => {
    const list = vi
      .fn<MatrixContactsBridge['list']>()
      .mockResolvedValueOnce({ outcome: 'ok', bookRevision: 1, contacts: [BINH] })
      .mockResolvedValueOnce({ outcome: 'ok', bookRevision: 2, contacts: [BINH] })

    const read = vi.fn<MatrixContactsBridge['read']>().mockResolvedValueOnce({ outcome: 'not_found' })

    const store = createPersonalContactsStore({
      getBridge: () => makeBridge({ list, read })
    })

    store.bindAccount(ALICE)
    await store.load()
    expect(store.findById(BINH_ID)).toEqual(BINH)

    // Feature flag toggled off yields 404 on item route -> evicted locally, not permanently hidden.
    expect(await store.read(BINH_ID)).toEqual({ outcome: 'not_found' })
    expect(store.findById(BINH_ID)).toBeUndefined()

    // Later authoritative list at bookRevision 2 restores BINH cleanly.
    expect(await store.load()).toEqual({ outcome: 'ok', bookRevision: 2, contacts: [BINH] })
    expect(store.findById(BINH_ID)).toEqual(BINH)
  })

  it('preserves frozen unknown-outcome save revision across list 404 and rejects newer-revision overrides', async () => {
    const list = vi
      .fn<MatrixContactsBridge['list']>()
      .mockResolvedValueOnce({ outcome: 'ok', bookRevision: 1, contacts: [] })
      .mockResolvedValueOnce({ outcome: 'not_found' })
      .mockResolvedValueOnce({ outcome: 'ok', bookRevision: 3, contacts: [] })

    const save = vi
      .fn<MatrixContactsBridge['save']>()
      .mockResolvedValueOnce({ outcome: 'unavailable' })
      .mockResolvedValueOnce({ outcome: 'conflict', scope: 'book', current: null, bookRevision: 3 })

    const store = createPersonalContactsStore({
      getBridge: () => makeBridge({ list, save })
    })

    store.bindAccount(ALICE)
    await store.load()

    // Save at bookRevision 1 ends in unknown outcome -> freezes revision 1 for @lan:chat.example.
    expect(await store.save({ subject: { matrixUser: '@lan:chat.example' }, alias: 'Lan' })).toEqual({
      outcome: 'unavailable'
    })

    // Transient list 404 (feature disabled) + later list at bookRevision 3 must NOT clear frozen revision 1.
    expect(await store.load()).toEqual({ outcome: 'not_found' })
    expect(await store.load()).toEqual({ outcome: 'ok', bookRevision: 3, contacts: [] })

    // Explicit repeat attempting to override frozen revision 1 with newer revision 3 fails closed.
    expect(
      await store.save(
        { subject: { matrixUser: '@lan:chat.example' }, alias: 'Lan', expectedBookRevision: 3 },
        { isRepeat: true }
      )
    ).toEqual({ outcome: 'invalid' })
    expect(save).toHaveBeenCalledTimes(1)

    // Repeat without overriding revision uses frozen revision 1 and never auto-reissues on 409 current: null.
    expect(
      await store.save({ subject: { matrixUser: '@lan:chat.example' }, alias: 'Lan' }, { isRepeat: true })
    ).toEqual({ outcome: 'conflict', scope: 'book', current: null, bookRevision: 3 })
    expect(save).toHaveBeenCalledTimes(2)
    expect(save.mock.calls[1]![0].expectedBookRevision).toBe(1)
  })

  it('returns unauthenticated from load() if sign-out runs synchronously while applying the list response', async () => {
    const pendingList = deferred<PersonalContactListResult>()
    const store = createPersonalContactsStore({
      getBridge: () => makeBridge({ list: vi.fn(() => pendingList.promise) })
    })

    store.bindAccount(ALICE)

    let signedOutDuringApply = false
    const unsubscribe = store.$state.listen(next => {
      if (!signedOutDuringApply && next.contacts.length > 0) {
        signedOutDuringApply = true
        store.bindAccount(null)
      }
    })

    const loadPromise = store.load()
    pendingList.resolve({ outcome: 'ok', bookRevision: 2, contacts: [BINH] })

    const result = await loadPromise
    unsubscribe()

    expect(signedOutDuringApply).toBe(true)
    expect(result).toEqual({ outcome: 'unauthenticated' })
    expect(store.getState().contacts).toEqual([])
  })

  it('fences save() 409 conflict current payload when a subscriber switches accounts synchronously during apply', async () => {
    const privateContact: PersonalContact = { ...BINH, note: 'Private secret note', revision: 2 }
    const store = createPersonalContactsStore({
      getBridge: () =>
        makeBridge({
          save: vi.fn(async () => ({
            outcome: 'conflict' as const,
            scope: 'contact' as const,
            current: privateContact,
            bookRevision: 2
          }))
        })
    })

    store.bindAccount(ALICE)

    let switched = false
    const unsubscribe = store.$state.listen(next => {
      if (!switched && next.contacts.length > 0) {
        switched = true
        store.bindAccount(BOB)
      }
    })

    const result = await store.save({ subject: { matrixUser: '@binh:chat.example' }, alias: 'Binh' })
    unsubscribe()

    expect(switched).toBe(true)
    expect(result).toEqual({ outcome: 'unauthenticated' })
    expect(store.getState().owner).toBe(BOB.userId)
    expect(store.getState().contacts).toEqual([])
  })

  it('drops a delayed item read from bookRevision 1 after an authoritative empty list at bookRevision 2', async () => {
    const delayedRead = deferred<PersonalContactReadResult>()
    const list = vi
      .fn<MatrixContactsBridge['list']>()
      .mockResolvedValueOnce({ outcome: 'ok', bookRevision: 1, contacts: [BINH] })
      .mockResolvedValueOnce({ outcome: 'ok', bookRevision: 2, contacts: [] })

    const store = createPersonalContactsStore({
      getBridge: () => makeBridge({ list, read: vi.fn(() => delayedRead.promise) })
    })

    store.bindAccount(ALICE)
    await store.load()

    const readPromise = store.read(BINH_ID)

    // Authoritative empty list at bookRevision 2 proves BINH was deleted.
    await store.load()
    expect(store.getState().contacts).toEqual([])

    // Delayed read at bookRevision 1 must NOT restore BINH.
    delayedRead.resolve({ outcome: 'ok', bookRevision: 1, contact: BINH })
    await readPromise
    expect(store.getState().contacts).toEqual([])
    expect(store.findById(BINH_ID)).toBeUndefined()
  })

  it('keeps confirmed DELETE tombstones across a transient list 404 so pre-delete reads cannot restore the contact', async () => {
    const delayedRead = deferred<PersonalContactReadResult>()
    const list = vi
      .fn<MatrixContactsBridge['list']>()
      .mockResolvedValueOnce({ outcome: 'ok', bookRevision: 1, contacts: [BINH] })
      .mockResolvedValueOnce({ outcome: 'not_found' })

    const store = createPersonalContactsStore({
      getBridge: () =>
        makeBridge({
          list,
          read: vi.fn(() => delayedRead.promise),
          remove: vi.fn(async () => ({ outcome: 'ok' as const, bookRevision: 2, contactId: BINH_ID, removed: true as const }))
        })
    })

    store.bindAccount(ALICE)
    await store.load()

    const readPromise = store.read(BINH_ID)

    await store.remove(BINH_ID, 1)
    expect(store.findById(BINH_ID)).toBeUndefined()

    // Transient list 404 (feature toggle) must NOT clear confirmed DELETE tombstones.
    await store.load()
    expect(store.getState().status).toBe('disabled')

    delayedRead.resolve({ outcome: 'ok', bookRevision: 1, contact: BINH })
    await readPromise
    expect(store.findById(BINH_ID)).toBeUndefined()
  })
})
