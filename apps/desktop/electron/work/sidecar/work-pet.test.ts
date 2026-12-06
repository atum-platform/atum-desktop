import { describe, expect, it, vi } from 'vitest'

import { parseWorkAttention } from '../../../shared/matrix-work'
import {
  type parseWorkPetCatalog,
  parseWorkPetSnapshot,
  parseWorkPetWritePatch,
  workPetErrorHostState,
  type WorkPetView,
  workPetViewToHostState
} from '../../../shared/matrix-work-pet'

import {
  MatrixWorkPetError,
  requestMatrixWorkPet,
  requestMatrixWorkPetCatalog,
  requestMatrixWorkPetVisit,
  WorkPets,
  type WorkPetScope
} from './work-pet'

const OWNER = '00000000-0000-4000-8000-a00000000001'
const PERSONAL_ID = '00000000-0000-4000-8000-a00000000099'
const RESOURCE = 'https://atum.test/api/matrix/v1'
const SERVER_TIME = '2026-12-06T12:00:00Z'

const baseSprite = {
  enabled: true,
  slug: 'gigi',
  displayName: 'Gigi',
  mime: 'image/webp',
  spritesheetBase64: 'UklGRg==',
  frameW: 192,
  frameH: 208,
  scale: 1,
  size: 1,
  stateRows: ['idle', 'run', 'wave', 'sleep']
}

function makeCatalog(overrides: Partial<ReturnType<typeof parseWorkPetCatalog>> = {}) {
  return {
    owner: OWNER,
    serverTime: SERVER_TIME,
    items: [
      { ref: { kind: 'bundled' as const, slug: 'gigi' as const }, slug: 'gigi', name: 'Gigi', access: 'visiting' as const, offer: null, visitEndsAt: '2026-12-13T12:00:00Z' },
      { ref: { kind: 'bundled' as const, slug: 'cookie' as const }, slug: 'cookie', name: 'Cookie', access: 'owned' as const, offer: null },
      { ref: { kind: 'bundled' as const, slug: 'mochi' as const }, slug: 'mochi', name: 'Mochi', access: 'available' as const, offer: null },
      { ref: { kind: 'bundled' as const, slug: 'bailey' as const }, slug: 'bailey', name: 'Bailey', access: 'available' as const, offer: null }
    ],
    personal: [
      {
        pet_id: PERSONAL_ID,
        revision: 1,
        display_name: 'Pixel',
        description: 'A custom pup',
        content_sha256: 'a'.repeat(64),
        byte_size: 2048,
        updated_at: SERVER_TIME,
        deleted_at: null
      }
    ],
    visit: { state: 'visiting' as const, startedAt: SERVER_TIME, endsAt: '2026-12-13T12:00:00Z' },
    hatch: { offer: null, creditEntitlementId: null, roundsLeft: 2 },
    ...overrides
  }
}

describe('Work attention parser', () => {
  it('defaults omitted working count to 0 for older Work runtimes and preserves explicit working count', () => {
    expect(parseWorkAttention({ waiting: 2, finished: 1 })).toEqual({ waiting: 2, finished: 1, working: 0 })
    expect(parseWorkAttention({ waiting: 0, finished: 3, working: 4 })).toEqual({ waiting: 0, finished: 3, working: 4 })
    expect(parseWorkAttention({ waiting: 0, finished: 0, working: -1 })).toBeNull()
    expect(parseWorkAttention({ waiting: 0, finished: 0, working: '2' })).toBeNull()
  })
})

describe('Work pet shared contracts', () => {
  it('parses inherited and explicit owner-level Work pet snapshots and rejects foreign owners', () => {
    const inherited = parseWorkPetSnapshot(
      {
        owner: OWNER,
        revision: 4,
        pet: { ref: { kind: 'bundled', slug: 'cookie' }, enabled: true, scale: 1.2 },
        provenance: 'inherited',
        access: 'owned',
        visitEndsAt: null,
        serverTime: SERVER_TIME
      },
      OWNER
    )
    expect(inherited.provenance).toBe('inherited')
    expect(inherited.pet).toEqual({ ref: { kind: 'bundled', slug: 'cookie' }, enabled: true, scale: 1.2 })

    expect(() =>
      parseWorkPetSnapshot(
        {
          owner: '00000000-0000-4000-8000-a00000000002',
          revision: 0,
          pet: null,
          provenance: null,
          access: null,
          visitEndsAt: null,
          serverTime: SERVER_TIME
        },
        OWNER
      )
    ).toThrow('matrix_pet_invalid')
  })

  it('validates writePet patches fail-closed', () => {
    expect(parseWorkPetWritePatch({ enabled: false })).toEqual({ enabled: false })
    expect(parseWorkPetWritePatch({ enabled: true, expectedRevision: 7 })).toEqual({ enabled: true, expectedRevision: 7 })
    expect(parseWorkPetWritePatch({ enabled: false, expectedRevision: -1 })).toBeNull()
    expect(parseWorkPetWritePatch({ enabled: false, extra: true })).toBeNull()
    expect(parseWorkPetWritePatch({ enabled: 'yes' })).toBeNull()
    expect(parseWorkPetWritePatch(null)).toBeNull()
  })

  it('maps WorkPetView honestly without collapsing errors or outages into none', () => {
    const ready: WorkPetView = {
      freshness: 'current',
      roaming: false,
      sprite: baseSprite,
      selection: {
        owner: OWNER,
        revision: 3,
        pet: { ref: { kind: 'bundled', slug: 'gigi' }, enabled: true, scale: 1 },
        provenance: 'explicit',
        access: 'owned',
        visitEndsAt: null,
        serverTime: SERVER_TIME
      }
    }
    expect(workPetViewToHostState(ready)).toEqual({
      enabled: true,
      status: 'ready',
      revision: 3,
      roaming: false,
      canEdit: true,
      sprite: baseSprite
    })

    expect(
      workPetViewToHostState({
        ...ready,
        sprite: undefined,
        selection: { ...ready.selection, pet: { ref: { kind: 'bundled', slug: 'gigi' }, enabled: false, scale: 1 } }
      })
    ).toMatchObject({ enabled: false, status: 'hidden', revision: 3 })

    expect(
      workPetViewToHostState({
        ...ready,
        sprite: undefined,
        selection: { ...ready.selection, pet: null, provenance: null, access: null }
      })
    ).toMatchObject({ enabled: false, status: 'none', revision: 3 })

    // Unconfirmed catalog when pet is null must report unavailable, never none.
    expect(
      workPetViewToHostState({
        ...ready,
        sprite: undefined,
        catalogUnavailable: true,
        selection: { ...ready.selection, pet: null, provenance: null, access: null }
      })
    ).toMatchObject({ enabled: false, status: 'unavailable', canEdit: false })

    expect(workPetViewToHostState({ ...ready, sprite: undefined, assetUnavailable: true })).toMatchObject({
      enabled: false,
      status: 'unavailable',
      canEdit: false
    })

    expect(workPetErrorHostState(new MatrixWorkPetError('conflict'))).toEqual({
      enabled: false,
      status: 'unavailable',
      conflict: true
    })
    expect(workPetErrorHostState(new MatrixWorkPetError('unavailable'))).toEqual({
      enabled: false,
      status: 'unavailable'
    })
  })
})

describe('Work pet HTTP client', () => {
  it('calls /work/pet, /work/pets, and /work/pets/visit and maps 401/409/503 cleanly', async () => {
    const transport = vi.fn<typeof fetch>()

    transport.mockResolvedValueOnce(
      Response.json({
        owner: OWNER,
        revision: 2,
        pet: { ref: { kind: 'bundled', slug: 'cookie' }, enabled: true, scale: 1 },
        provenance: 'inherited',
        access: 'owned',
        visitEndsAt: null,
        serverTime: SERVER_TIME
      })
    )
    const read = await requestMatrixWorkPet(RESOURCE, 'token-1', OWNER, AbortSignal.timeout(5000), undefined, transport)
    expect(read.provenance).toBe('inherited')
    expect(transport).toHaveBeenCalledWith(
      `${RESOURCE}/work/pet`,
      expect.objectContaining({ method: 'GET', headers: { Authorization: 'Bearer token-1' } })
    )

    transport.mockResolvedValueOnce(new Response(null, { status: 409 }))
    await expect(
      requestMatrixWorkPet(
        RESOURCE,
        'token-1',
        OWNER,
        AbortSignal.timeout(5000),
        { revision: 1, pet: { ref: { kind: 'bundled', slug: 'cookie' }, enabled: false, scale: 1 } },
        transport
      )
    ).rejects.toMatchObject({ code: 'conflict' })

    transport.mockResolvedValueOnce(new Response(null, { status: 401 }))
    await expect(
      requestMatrixWorkPet(RESOURCE, 'token-1', OWNER, AbortSignal.timeout(5000), undefined, transport)
    ).rejects.toThrow('matrix_s1_authentication')

    transport.mockResolvedValueOnce(Response.json(makeCatalog()))
    const catalog = await requestMatrixWorkPetCatalog(RESOURCE, 'token-1', OWNER, AbortSignal.timeout(5000), transport)
    expect(catalog.items).toHaveLength(4)

    transport.mockResolvedValueOnce(Response.json({ startedAt: SERVER_TIME, endsAt: '2026-12-13T12:00:00Z', serverTime: SERVER_TIME }))
    await requestMatrixWorkPetVisit(RESOURCE, 'token-1', AbortSignal.timeout(5000), transport)
    expect(transport).toHaveBeenLastCalledWith(
      `${RESOURCE}/work/pets/visit`,
      expect.objectContaining({ method: 'POST', body: '{}' })
    )
  })
})

describe('WorkPets coordinator', () => {
  function createHarness() {
    let scope: WorkPetScope | null = { key: 'account-a', generation: 1, owner: OWNER }
    const store = new Map<string, string>()
    const request = vi.fn()
    const catalog = vi.fn(async () => makeCatalog())
    const visit = vi.fn(async () => undefined)
    const sprite = vi.fn(async (_scope: WorkPetScope, pet: { scale: number }) => ({ ...baseSprite, scale: pet.scale }))
    const roaming = vi.fn(async () => true)
    const onChanged = vi.fn()

    const workPets = new WorkPets({
      scope: () => scope,
      cache: {
        getItem: key => store.get(key) ?? null,
        setItem: (key, value) => {
          store.set(key, value)
        }
      },
      request,
      catalog,
      visit,
      sprite,
      roaming,
      onChanged
    })

    return {
      workPets,
      request,
      catalog,
      visit,
      sprite,
      roaming,
      onChanged,
      setScope: (next: WorkPetScope | null) => {
        scope = next
      }
    }
  }

  it('reads inherited primary assistant pet and returns ready WorkPetHostState', async () => {
    const h = createHarness()
    h.request.mockResolvedValueOnce({
      owner: OWNER,
      revision: 5,
      pet: { ref: { kind: 'bundled', slug: 'cookie' }, enabled: true, scale: 1.25 },
      provenance: 'inherited',
      access: 'owned',
      visitEndsAt: null,
      serverTime: SERVER_TIME
    })

    const state = await h.workPets.readHostState()
    expect(state).toMatchObject({
      enabled: true,
      status: 'ready',
      revision: 5,
      roaming: true,
      canEdit: true,
      sprite: { ...baseSprite, scale: 1.25 }
    })
  })

  it('never returns error-as-empty when read fails with no cache', async () => {
    const h = createHarness()
    h.request.mockRejectedValueOnce(new MatrixWorkPetError('unavailable'))

    const state = await h.workPets.readHostState()
    expect(state).toEqual({ enabled: false, status: 'unavailable' })
  })

  it('persists stand-in Gigi hide via revision-fenced PUT and surfaces 409 conflict without replay', async () => {
    const h = createHarness()
    h.request
      .mockResolvedValueOnce({
        owner: OWNER,
        revision: 0,
        pet: null,
        provenance: null,
        access: null,
        visitEndsAt: null,
        serverTime: SERVER_TIME
      })
      .mockResolvedValueOnce({
        owner: OWNER,
        revision: 1,
        pet: { ref: { kind: 'bundled', slug: 'gigi' }, enabled: false, scale: 1 },
        provenance: 'explicit',
        access: 'visiting',
        visitEndsAt: '2026-12-13T12:00:00Z',
        serverTime: SERVER_TIME
      })

    const hidden = await h.workPets.writeEnabled({ enabled: false, expectedRevision: 0 })
    expect(hidden).toMatchObject({ enabled: false, status: 'hidden', revision: 1 })
    expect(h.onChanged).toHaveBeenCalledOnce()

    // 409 conflict surfaces cleanly without retrying the PUT.
    h.request
      .mockResolvedValueOnce({
        owner: OWNER,
        revision: 2,
        pet: { ref: { kind: 'bundled', slug: 'gigi' }, enabled: true, scale: 1 },
        provenance: 'explicit',
        access: 'visiting',
        visitEndsAt: '2026-12-13T12:00:00Z',
        serverTime: SERVER_TIME
      })
      .mockRejectedValueOnce(new MatrixWorkPetError('conflict'))

    const conflict = await h.workPets.writeEnabled({ enabled: false, expectedRevision: 1 })
    expect(conflict).toEqual({ enabled: false, status: 'unavailable', conflict: true })
    expect(h.request).toHaveBeenCalledTimes(4)
  })
})
