import { describe, expect, it, vi } from 'vitest'

import type {
  CompanyPeopleRolesResponse,
  MatrixCompanyMemberDescriptionPatchResult,
  MatrixCompanyPeopleRolesBridge,
  MatrixCompanyPeopleRolesReadResult
} from '../../../shared/matrix-company-people-roles'

import { createCompanyPeopleRolesStore } from './people-roles-store'

const COMPANY_A = '11111111-1111-4111-8111-1111111111aa'
const COMPANY_B = '22222222-2222-4222-8222-2222222222bb'
const CHANNEL_ID = '33333333-3333-4333-8333-3333333333cc'
const MEMBER_A = 'A'.repeat(43)
const MEMBER_B = 'B'.repeat(43)
const MEMBER_C = 'C'.repeat(43)
const DIGEST_1 = '1a'.repeat(32)
const DIGEST_2 = '2b'.repeat(32)
const OWNER_1 = { userId: '@alice:test', deviceId: 'DEV_A' }
const OWNER_2 = { userId: '@bob:test', deviceId: 'DEV_B' }

function deferred<T>() {
  let resolve!: (value: T) => void

  const promise = new Promise<T>(done => {
    resolve = done
  })

  return { promise, resolve }
}

function sampleResponse(overrides: Partial<CompanyPeopleRolesResponse> = {}): CompanyPeopleRolesResponse {
  return {
    schemaVersion: 1,
    companyId: COMPANY_A,
    viewer: { memberRef: MEMBER_A, role: 'admin' },
    snapshotDigest: DIGEST_1,
    people: [
      {
        memberRef: MEMBER_A,
        role: 'admin',
        channelLeadOf: [{ channelId: CHANNEL_ID, revision: 1 }],
        title: 'Engineering Manager',
        reportsTo: MEMBER_B,
        descriptionRevision: 2
      },
      {
        memberRef: MEMBER_B,
        role: 'owner',
        channelLeadOf: [],
        title: 'Founder',
        reportsTo: null,
        descriptionRevision: 1
      }
    ],
    ...overrides
  }
}

describe('createCompanyPeopleRolesStore (company-scoped Team Space cache fence)', () => {
  it('replaces cache on authoritative 200 and keeps last known state stale on 503/network/401 (never error-as-empty)', async () => {
    const read = vi.fn<MatrixCompanyPeopleRolesBridge['read']>()
    const updateDescription = vi.fn<MatrixCompanyPeopleRolesBridge['updateDescription']>()
    const store = createCompanyPeopleRolesStore({ bridge: { read, updateDescription } })

    store.setScope(OWNER_1, COMPANY_A, 1)

    // Cold error sets status='error' with empty people.
    read.mockResolvedValueOnce({ outcome: 'unavailable' })
    expect(await store.load()).toEqual({ outcome: 'unavailable' })
    expect(store.getState()).toMatchObject({
      status: 'error',
      stale: false,
      loading: false,
      people: [],
      lastError: 'unavailable'
    })

    // Authoritative 200 populates cache.
    const data = sampleResponse()

    read.mockResolvedValueOnce({ outcome: 'ok', data })
    expect(await store.load()).toEqual({ outcome: 'ok', data })
    expect(read).toHaveBeenLastCalledWith(COMPANY_A, OWNER_1)
    expect(store.getState()).toMatchObject({
      status: 'ready',
      stale: false,
      loading: false,
      snapshotDigest: DIGEST_1,
      people: data.people,
      lastError: null
    })

    // Subsequent 503 / network / 401 keeps cached people and marks stale: true.
    for (const failure of [
      { outcome: 'unavailable' as const },
      { outcome: 'unauthenticated' as const },
      { outcome: 'rate_limited' as const, retryAfterSeconds: 30 }
    ]) {
      read.mockResolvedValueOnce(failure)
      expect(await store.load()).toEqual(failure)
      expect(store.getState()).toMatchObject({
        status: 'ready',
        stale: true,
        loading: false,
        snapshotDigest: DIGEST_1,
        people: data.people,
        lastError: failure.outcome
      })
    }

    // Bridge throw also preserves cache as stale rather than rendering error-as-empty.
    read.mockRejectedValueOnce(new Error('ipc crash'))
    expect(await store.load()).toEqual({ outcome: 'unavailable' })
    expect(store.getState()).toMatchObject({
      status: 'ready',
      stale: true,
      people: data.people,
      lastError: 'unavailable'
    })
  })

  it('evicts immediately on 403 denied (denied) and 404 not_found (disabled), and on company switch, leave, and sign-out', async () => {
    const read = vi.fn<MatrixCompanyPeopleRolesBridge['read']>(async () => ({
      outcome: 'ok',
      data: sampleResponse()
    }))
    const updateDescription = vi.fn<MatrixCompanyPeopleRolesBridge['updateDescription']>()
    const store = createCompanyPeopleRolesStore({ bridge: { read, updateDescription } })

    store.setScope(OWNER_1, COMPANY_A, 1)
    await store.load()
    expect(store.getState().people).toHaveLength(2)

    // 403 denied -> evicts immediately with status: 'denied'.
    read.mockResolvedValueOnce({ outcome: 'denied' })
    expect(await store.load()).toEqual({ outcome: 'denied' })
    expect(store.getState()).toMatchObject({
      status: 'denied',
      stale: false,
      viewer: null,
      snapshotDigest: null,
      people: [],
      lastError: 'denied'
    })

    // Reload, then 404 not_found -> evicts immediately with status: 'disabled'.
    read.mockResolvedValueOnce({ outcome: 'ok', data: sampleResponse() })
    await store.load()
    read.mockResolvedValueOnce({ outcome: 'not_found' })
    expect(await store.load()).toEqual({ outcome: 'not_found' })
    expect(store.getState()).toMatchObject({
      status: 'disabled',
      stale: false,
      viewer: null,
      snapshotDigest: null,
      people: [],
      lastError: 'not_found'
    })

    // Reload, then company switch -> evicts immediately and bumps generation.
    read.mockResolvedValueOnce({ outcome: 'ok', data: sampleResponse() })
    await store.load()
    const genBeforeSwitch = store.getState().generation

    store.setScope(OWNER_1, COMPANY_B, 1)
    expect(store.getState()).toMatchObject({
      companyId: COMPANY_B,
      generation: genBeforeSwitch + 1,
      status: 'idle',
      viewer: null,
      snapshotDigest: null,
      people: []
    })

    // Reload company B, then onCompanyLeave -> evicts immediately.
    read.mockResolvedValueOnce({ outcome: 'ok', data: sampleResponse({ companyId: COMPANY_B }) })
    await store.load()
    expect(store.getState().people).toHaveLength(2)

    store.onCompanyLeave(COMPANY_B)
    expect(store.getState()).toMatchObject({
      owner: OWNER_1,
      companyId: null,
      status: 'idle',
      viewer: null,
      snapshotDigest: null,
      people: []
    })

    // Reload company A, then signOut -> evicts immediately.
    store.setScope(OWNER_1, COMPANY_A, 1)
    read.mockResolvedValueOnce({ outcome: 'ok', data: sampleResponse() })
    await store.load()
    store.signOut()
    expect(store.getState()).toMatchObject({
      owner: null,
      companyId: null,
      status: 'idle',
      viewer: null,
      snapshotDigest: null,
      people: []
    })
  })

  it('preserves monotonic descriptionRevision against delayed GET and delayed PATCH, and merges concurrent edits to different members', async () => {
    const readDeferred = deferred<MatrixCompanyPeopleRolesReadResult>()
    const patchADeferred = deferred<MatrixCompanyMemberDescriptionPatchResult>()
    const patchBDeferred = deferred<MatrixCompanyMemberDescriptionPatchResult>()
    const delayedPatchADeferred = deferred<MatrixCompanyMemberDescriptionPatchResult>()

    const read = vi.fn<MatrixCompanyPeopleRolesBridge['read']>()
    const updateDescription = vi.fn<MatrixCompanyPeopleRolesBridge['updateDescription']>()
    const store = createCompanyPeopleRolesStore({ bridge: { read, updateDescription } })

    store.setScope(OWNER_1, COMPANY_A, 1)
    read.mockResolvedValueOnce({ outcome: 'ok', data: sampleResponse() })
    await store.load()

    // Start a slow GET #2 that will arrive with stale descriptionRevision=2 for MEMBER_A.
    read.mockReturnValueOnce(readDeferred.promise)
    const slowReadPromise = store.load()

    // Concurrently edit MEMBER_A and MEMBER_B.
    updateDescription.mockReturnValueOnce(patchADeferred.promise)
    updateDescription.mockReturnValueOnce(patchBDeferred.promise)
    updateDescription.mockReturnValueOnce(delayedPatchADeferred.promise)

    const editA = store.updateDescription({
      memberRef: MEMBER_A,
      expectedRevision: 2,
      title: 'Staff Engineer',
      reportsTo: MEMBER_B
    })
    const editB = store.updateDescription({
      memberRef: MEMBER_B,
      expectedRevision: 1,
      title: 'Co-Founder'
    })
    const staleEditA = store.updateDescription({
      memberRef: MEMBER_A,
      expectedRevision: 2,
      title: 'Older Title'
    })

    expect(store.getState().savingMemberRefs).toEqual([MEMBER_A, MEMBER_B])

    // Edit A resolves with descriptionRevision 4 (e.g., via 409 conflict current).
    patchADeferred.resolve({
      outcome: 'conflict',
      scope: 'description',
      current: {
        memberRef: MEMBER_A,
        title: 'Principal Engineer',
        reportsTo: null,
        descriptionRevision: 4
      }
    })
    await editA

    // Delayed PATCH for MEMBER_A arrives with lower revision 3 — must NOT revert revision 4!
    delayedPatchADeferred.resolve({
      outcome: 'ok',
      companyId: COMPANY_A,
      description: {
        memberRef: MEMBER_A,
        title: 'Older Title',
        reportsTo: MEMBER_B,
        descriptionRevision: 3
      }
    })
    await staleEditA

    // Edit B resolves with descriptionRevision 2 — must NOT drop MEMBER_A's revision 4!
    patchBDeferred.resolve({
      outcome: 'ok',
      companyId: COMPANY_A,
      description: {
        memberRef: MEMBER_B,
        title: 'Co-Founder',
        reportsTo: null,
        descriptionRevision: 2
      }
    })
    await editB

    expect(store.getState().savingMemberRefs).toEqual([])
    expect(store.getState().people.find(p => p.memberRef === MEMBER_A)).toMatchObject({
      title: 'Principal Engineer',
      reportsTo: null,
      descriptionRevision: 4
    })
    expect(store.getState().people.find(p => p.memberRef === MEMBER_B)).toMatchObject({
      title: 'Co-Founder',
      reportsTo: null,
      descriptionRevision: 2
    })

    // Now the delayed GET resolves with older descriptionRevisions (2 and 1), a new member C, and updated role/lead.
    readDeferred.resolve({
      outcome: 'ok',
      data: sampleResponse({
        snapshotDigest: DIGEST_2,
        people: [
          {
            memberRef: MEMBER_A,
            role: 'member',
            channelLeadOf: [],
            title: 'Stale Old Title',
            reportsTo: MEMBER_B,
            descriptionRevision: 2
          },
          {
            memberRef: MEMBER_B,
            role: 'owner',
            channelLeadOf: [],
            title: 'Stale Founder',
            reportsTo: null,
            descriptionRevision: 1
          },
          {
            memberRef: MEMBER_C,
            role: 'member',
            channelLeadOf: [],
            title: 'Designer',
            reportsTo: MEMBER_A,
            descriptionRevision: 1
          }
        ]
      })
    })
    const readRes = await slowReadPromise

    // Role/lead/membership from GET are adopted, while newer descriptionRevision 4 and 2 are preserved!
    expect(readRes.outcome).toBe('ok')
    expect(store.getState().snapshotDigest).toBe(DIGEST_2)
    expect(store.getState().people).toHaveLength(3)
    expect(store.getState().people.find(p => p.memberRef === MEMBER_A)).toMatchObject({
      role: 'member',
      channelLeadOf: [],
      title: 'Principal Engineer',
      reportsTo: null,
      descriptionRevision: 4
    })
    expect(store.getState().people.find(p => p.memberRef === MEMBER_B)).toMatchObject({
      role: 'owner',
      title: 'Co-Founder',
      descriptionRevision: 2
    })
    expect(store.getState().people.find(p => p.memberRef === MEMBER_C)).toMatchObject({
      title: 'Designer',
      descriptionRevision: 1
    })
  })

  it('refetches via invalidateForAuthorityGeneration when company authorityGeneration advances and ignores older reads', async () => {
    const firstRead = deferred<MatrixCompanyPeopleRolesReadResult>()
    const secondRead = deferred<MatrixCompanyPeopleRolesReadResult>()
    const read = vi.fn<MatrixCompanyPeopleRolesBridge['read']>()
    const updateDescription = vi.fn<MatrixCompanyPeopleRolesBridge['updateDescription']>()
    const store = createCompanyPeopleRolesStore({ bridge: { read, updateDescription } })

    store.setScope(OWNER_1, COMPANY_A, 1)

    // Same or lower authority generation is a no-op.
    expect(await store.invalidateForAuthorityGeneration(COMPANY_A, 1)).toBeNull()
    expect(read).not.toHaveBeenCalled()

    // Other company is a no-op.
    expect(await store.invalidateForAuthorityGeneration(COMPANY_B, 5)).toBeNull()
    expect(read).not.toHaveBeenCalled()

    // Start load at authorityGeneration=1.
    read.mockReturnValueOnce(firstRead.promise)
    const p1 = store.load()

    // Authority generation advances to 2 while first read is in flight -> triggers refetch and fences first read.
    read.mockReturnValueOnce(secondRead.promise)
    const p2 = store.invalidateForAuthorityGeneration(COMPANY_A, 2)

    expect(store.getState().authorityGeneration).toBe(2)

    const newerData = sampleResponse({ snapshotDigest: DIGEST_2 })

    secondRead.resolve({ outcome: 'ok', data: newerData })
    expect(await p2).toEqual({ outcome: 'ok', data: newerData })

    // Delayed first read resolves after authorityGeneration moved -> must be dropped!
    firstRead.resolve({ outcome: 'ok', data: sampleResponse({ snapshotDigest: DIGEST_1 }) })
    expect(await p1).toEqual({ outcome: 'unavailable' })
    expect(store.getState().snapshotDigest).toBe(DIGEST_2)
  })

  it('enforces post-apply generation check on EVERY bridge branch so synchronous sign-out or company switch during apply never leaks prior data', async () => {
    const read = vi.fn<MatrixCompanyPeopleRolesBridge['read']>()
    const updateDescription = vi.fn<MatrixCompanyPeopleRolesBridge['updateDescription']>()

    // 1. Synchronous signOut during load() 200 apply.
    {
      const store = createCompanyPeopleRolesStore({ bridge: { read, updateDescription } })

      store.setScope(OWNER_1, COMPANY_A, 1)
      read.mockResolvedValueOnce({ outcome: 'ok', data: sampleResponse() })

      const unsub = store.subscribe(state => {
        if (state.status === 'ready') {
          store.signOut()
        }
      })

      const result = await store.load()

      unsub()
      expect(result).toEqual({ outcome: 'unavailable' })
      expect(store.getState()).toMatchObject({ owner: null, companyId: null, people: [] })
    }

    // 2. Synchronous company switch during load() 403 denied apply.
    {
      const store = createCompanyPeopleRolesStore({ bridge: { read, updateDescription } })

      store.setScope(OWNER_1, COMPANY_A, 1)
      read.mockResolvedValueOnce({ outcome: 'denied' })

      const unsub = store.subscribe(state => {
        if (state.status === 'denied') {
          store.setScope(OWNER_1, COMPANY_B, 1)
        }
      })

      const result = await store.load()

      unsub()
      expect(result).toEqual({ outcome: 'unavailable' })
      expect(store.getState()).toMatchObject({ companyId: COMPANY_B, status: 'idle', people: [] })
    }

    // 3. Synchronous signOut during updateDescription() 200 ok apply.
    {
      const store = createCompanyPeopleRolesStore({ bridge: { read, updateDescription } })

      store.setScope(OWNER_1, COMPANY_A, 1)
      read.mockResolvedValueOnce({ outcome: 'ok', data: sampleResponse() })
      await store.load()

      updateDescription.mockResolvedValueOnce({
        outcome: 'ok',
        companyId: COMPANY_A,
        description: {
          memberRef: MEMBER_A,
          title: 'Director',
          reportsTo: MEMBER_B,
          descriptionRevision: 3
        }
      })

      const unsub = store.subscribe(state => {
        if (state.people.some(p => p.memberRef === MEMBER_A && p.descriptionRevision === 3)) {
          store.signOut()
        }
      })

      const result = await store.updateDescription({
        memberRef: MEMBER_A,
        expectedRevision: 2,
        title: 'Director'
      })

      unsub()
      expect(result).toEqual({ outcome: 'unavailable' })
      expect(store.getState()).toMatchObject({ owner: null, companyId: null, people: [] })
    }

    // 4. Synchronous company switch during updateDescription() 409 conflict apply.
    {
      const store = createCompanyPeopleRolesStore({ bridge: { read, updateDescription } })

      store.setScope(OWNER_1, COMPANY_A, 1)
      read.mockResolvedValueOnce({ outcome: 'ok', data: sampleResponse() })
      await store.load()

      updateDescription.mockResolvedValueOnce({
        outcome: 'conflict',
        scope: 'description',
        current: {
          memberRef: MEMBER_A,
          title: 'VP Engineering',
          reportsTo: null,
          descriptionRevision: 5
        }
      })

      const unsub = store.subscribe(state => {
        if (state.people.some(p => p.memberRef === MEMBER_A && p.descriptionRevision === 5)) {
          store.setScope(OWNER_2, COMPANY_B, 1)
        }
      })

      const result = await store.updateDescription({
        memberRef: MEMBER_A,
        expectedRevision: 2,
        title: 'Director'
      })

      unsub()
      expect(result).toEqual({ outcome: 'unavailable' })
      expect(store.getState()).toMatchObject({ owner: OWNER_2, companyId: COMPANY_B, people: [] })
    }

    // 5. Synchronous signOut during updateDescription() 503 error apply.
    {
      const store = createCompanyPeopleRolesStore({ bridge: { read, updateDescription } })

      store.setScope(OWNER_1, COMPANY_A, 1)
      read.mockResolvedValueOnce({ outcome: 'ok', data: sampleResponse() })
      await store.load()

      updateDescription.mockResolvedValueOnce({ outcome: 'rate_limited', retryAfterSeconds: 60 })

      const unsub = store.subscribe(state => {
        if (state.lastError === 'rate_limited') {
          store.signOut()
        }
      })

      const result = await store.updateDescription({
        memberRef: MEMBER_A,
        expectedRevision: 2,
        title: 'Director'
      })

      unsub()
      expect(result).toEqual({ outcome: 'unavailable' })
      expect(store.getState()).toMatchObject({ owner: null, companyId: null, people: [] })
    }
  })

  it('keeps separate store instances strictly isolated with zero global singleton state', async () => {
    const bridgeA: MatrixCompanyPeopleRolesBridge = {
      read: vi.fn(async () => ({ outcome: 'ok' as const, data: sampleResponse({ companyId: COMPANY_A }) })),
      updateDescription: vi.fn()
    }
    const bridgeB: MatrixCompanyPeopleRolesBridge = {
      read: vi.fn(async () => ({ outcome: 'ok' as const, data: sampleResponse({ companyId: COMPANY_B }) })),
      updateDescription: vi.fn()
    }

    const storeA = createCompanyPeopleRolesStore({ bridge: bridgeA })
    const storeB = createCompanyPeopleRolesStore({ bridge: bridgeB })

    storeA.setScope(OWNER_1, COMPANY_A, 1)
    storeB.setScope(OWNER_2, COMPANY_B, 1)

    await Promise.all([storeA.load(), storeB.load()])
    expect(storeA.getState().companyId).toBe(COMPANY_A)
    expect(storeB.getState().companyId).toBe(COMPANY_B)

    storeA.signOut()
    expect(storeA.getState().people).toEqual([])
    expect(storeB.getState().people).toHaveLength(2)
  })

  it('fences pending PATCH ok and 409 conflict results across 403/404 access eviction (Sol R1 P1 #1)', async () => {
    for (const eviction of [
      { outcome: 'denied' as const, status: 'denied' as const, error: 'denied' as const },
      { outcome: 'not_found' as const, status: 'disabled' as const, error: 'not_found' as const }
    ]) {
      const read = vi.fn<MatrixCompanyPeopleRolesBridge['read']>()
      const updateDescription = vi.fn<MatrixCompanyPeopleRolesBridge['updateDescription']>()
      const store = createCompanyPeopleRolesStore({ bridge: { read, updateDescription } })

      store.setScope(OWNER_1, COMPANY_A, 1)
      read.mockResolvedValueOnce({ outcome: 'ok', data: sampleResponse() })
      await store.load()

      const patchOk = deferred<MatrixCompanyMemberDescriptionPatchResult>()
      const patchConflict = deferred<MatrixCompanyMemberDescriptionPatchResult>()

      updateDescription.mockReturnValueOnce(patchOk.promise)
      updateDescription.mockReturnValueOnce(patchConflict.promise)

      const pOk = store.updateDescription({
        memberRef: MEMBER_A,
        expectedRevision: 2,
        title: 'Staff Engineer'
      })
      const pConflict = store.updateDescription({
        memberRef: MEMBER_B,
        expectedRevision: 1,
        title: 'CEO'
      })

      expect(store.getState().savingMemberRefs).toEqual([MEMBER_A, MEMBER_B])

      const genBeforeEviction = store.getState().generation

      read.mockResolvedValueOnce({ outcome: eviction.outcome })
      expect(await store.load()).toEqual({ outcome: eviction.outcome })
      expect(store.getState()).toMatchObject({
        generation: genBeforeEviction + 1,
        status: eviction.status,
        lastError: eviction.error,
        people: [],
        viewer: null,
        snapshotDigest: null,
        savingMemberRefs: []
      })

      // Delayed pre-eviction PATCHes must return unavailable and must NOT touch state or clear lastError.
      patchOk.resolve({
        outcome: 'ok',
        companyId: COMPANY_A,
        description: {
          memberRef: MEMBER_A,
          title: 'Staff Engineer',
          reportsTo: MEMBER_B,
          descriptionRevision: 3
        }
      })
      patchConflict.resolve({
        outcome: 'conflict',
        scope: 'description',
        current: {
          memberRef: MEMBER_B,
          title: 'Secret Title',
          reportsTo: null,
          descriptionRevision: 9
        }
      })

      expect(await pOk).toEqual({ outcome: 'unavailable' })
      expect(await pConflict).toEqual({ outcome: 'unavailable' })
      expect(store.getState()).toMatchObject({
        status: eviction.status,
        lastError: eviction.error,
        people: [],
        savingMemberRefs: []
      })
    }
  })

  it('evicts immediately when an earlier concurrent GET in the same epoch returns 403/404 after a newer GET succeeded (Sol R1 P1 #2)', async () => {
    for (const eviction of [
      { outcome: 'denied' as const, status: 'denied' as const, error: 'denied' as const },
      { outcome: 'not_found' as const, status: 'disabled' as const, error: 'not_found' as const }
    ]) {
      const read1 = deferred<MatrixCompanyPeopleRolesReadResult>()
      const read2 = deferred<MatrixCompanyPeopleRolesReadResult>()
      const read = vi.fn<MatrixCompanyPeopleRolesBridge['read']>()
      const updateDescription = vi.fn<MatrixCompanyPeopleRolesBridge['updateDescription']>()
      const store = createCompanyPeopleRolesStore({ bridge: { read, updateDescription } })

      store.setScope(OWNER_1, COMPANY_A, 1)
      read.mockReturnValueOnce(read1.promise)
      read.mockReturnValueOnce(read2.promise)

      const p1 = store.load()
      const p2 = store.load()

      // Newer GET resolves first with 200 ok.
      read2.resolve({ outcome: 'ok', data: sampleResponse() })
      expect((await p2).outcome).toBe('ok')
      expect(store.getState().status).toBe('ready')
      expect(store.getState().people).toHaveLength(2)

      // Earlier GET in the SAME authority epoch returns 403/404 -> MUST evict immediately.
      read1.resolve({ outcome: eviction.outcome })
      expect(await p1).toEqual({ outcome: eviction.outcome })
      expect(store.getState()).toMatchObject({
        status: eviction.status,
        lastError: eviction.error,
        loading: false,
        people: [],
        viewer: null,
        snapshotDigest: null
      })
    }

    // Contrast: a delayed 403 from an OLDER authorityGeneration epoch must NOT evict the newer epoch's roster.
    const oldRead = deferred<MatrixCompanyPeopleRolesReadResult>()
    const newRead = deferred<MatrixCompanyPeopleRolesReadResult>()
    const read = vi.fn<MatrixCompanyPeopleRolesBridge['read']>()
    const store = createCompanyPeopleRolesStore({ bridge: { read, updateDescription: vi.fn() } })

    store.setScope(OWNER_1, COMPANY_A, 1)
    read.mockReturnValueOnce(oldRead.promise)
    const pOld = store.load()

    read.mockReturnValueOnce(newRead.promise)
    const pNew = store.invalidateForAuthorityGeneration(COMPANY_A, 2)

    newRead.resolve({ outcome: 'ok', data: sampleResponse({ snapshotDigest: DIGEST_2 }) })
    expect((await pNew)?.outcome).toBe('ok')

    oldRead.resolve({ outcome: 'denied' })
    expect(await pOld).toEqual({ outcome: 'unavailable' })
    expect(store.getState()).toMatchObject({
      status: 'ready',
      snapshotDigest: DIGEST_2,
      lastError: null
    })
  })

  it('preserves a PATCH descriptionRevision applied before the first roster load when the delayed first GET arrives (Sol R1 P2)', async () => {
    const firstRead = deferred<MatrixCompanyPeopleRolesReadResult>()
    const read = vi.fn<MatrixCompanyPeopleRolesBridge['read']>()
    const updateDescription = vi.fn<MatrixCompanyPeopleRolesBridge['updateDescription']>()
    const store = createCompanyPeopleRolesStore({ bridge: { read, updateDescription } })

    store.setScope(OWNER_1, COMPANY_A, 1)
    read.mockReturnValueOnce(firstRead.promise)
    const pLoad = store.load()

    // Edit completes before the first GET has populated `people`.
    updateDescription.mockResolvedValueOnce({
      outcome: 'ok',
      companyId: COMPANY_A,
      description: {
        memberRef: MEMBER_A,
        title: 'Founding Engineer',
        reportsTo: MEMBER_B,
        descriptionRevision: 1
      }
    })
    updateDescription.mockResolvedValueOnce({
      outcome: 'conflict',
      scope: 'description',
      current: {
        memberRef: MEMBER_B,
        title: 'Executive Chair',
        reportsTo: null,
        descriptionRevision: 3
      }
    })

    expect(
      (
        await store.updateDescription({
          memberRef: MEMBER_A,
          expectedRevision: 0,
          title: 'Founding Engineer',
          reportsTo: MEMBER_B
        })
      ).outcome
    ).toBe('ok')
    expect(
      (
        await store.updateDescription({
          memberRef: MEMBER_B,
          expectedRevision: 0,
          title: 'Founder'
        })
      ).outcome
    ).toBe('conflict')

    // Delayed first GET arrives with stale descriptionRevision 0 for both members.
    firstRead.resolve({
      outcome: 'ok',
      data: sampleResponse({
        people: [
          {
            memberRef: MEMBER_A,
            role: 'admin',
            channelLeadOf: [{ channelId: CHANNEL_ID, revision: 1 }],
            title: null,
            reportsTo: null,
            descriptionRevision: 0
          },
          {
            memberRef: MEMBER_B,
            role: 'owner',
            channelLeadOf: [],
            title: 'Old Title',
            reportsTo: null,
            descriptionRevision: 0
          }
        ]
      })
    })
    const loadResult = await pLoad

    expect(loadResult.outcome).toBe('ok')
    expect(store.getState().people.find(p => p.memberRef === MEMBER_A)).toMatchObject({
      role: 'admin',
      title: 'Founding Engineer',
      reportsTo: MEMBER_B,
      descriptionRevision: 1
    })
    expect(store.getState().people.find(p => p.memberRef === MEMBER_B)).toMatchObject({
      role: 'owner',
      title: 'Executive Chair',
      reportsTo: null,
      descriptionRevision: 3
    })

    // Access eviction wipes buffered known descriptions so a subsequent reload adopts fresh server state cleanly.
    read.mockResolvedValueOnce({ outcome: 'denied' })
    await store.load()
    read.mockResolvedValueOnce({
      outcome: 'ok',
      data: sampleResponse({
        people: [
          {
            memberRef: MEMBER_A,
            role: 'member',
            channelLeadOf: [],
            title: 'Fresh Title',
            reportsTo: null,
            descriptionRevision: 0
          }
        ]
      })
    })
    await store.load()
    expect(store.getState().people.find(p => p.memberRef === MEMBER_A)).toMatchObject({
      title: 'Fresh Title',
      descriptionRevision: 0
    })
  })
})
