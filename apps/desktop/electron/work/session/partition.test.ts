import { existsSync } from 'node:fs'

import { afterEach, describe, expect, it } from 'vitest'

import { WORK_VIEW_STATE_KEYS } from '../sidecar/view-state-contract'

import { writeFileDurably } from './files'
import { createElectronOwnerView } from './owner-view'
import { pairOwnerView } from './pairing'
import { clearWorkPartition, WORK_CREDENTIAL_WIPE_STORAGES, type WorkClearStorageType, type WorkPartitionSessionLike } from './partition'
import { partitionFor } from './paths'
import { recordWorkPort } from './port-store'
import { WorkSession } from './session'
import { FakeHost, FakeView, removeAccount, tempAccount } from './test-support'

/**
 * Multi-origin Electron partition simulator implementing Electron's `clearStorageData({ origin?, storages? })`,
 * `clearCache()`, and `clearAuthCache()` semantics across multiple loopback origins.
 */
class SeededPartitionStore implements WorkPartitionSessionLike {
  readonly indexedDb = new Map<string, Map<string, Record<string, unknown>>>()
  readonly localStorage = new Map<string, Map<string, string>>()
  readonly cookies = new Map<string, Map<string, string>>()
  readonly serviceWorkers = new Set<string>()
  readonly cacheStorage = new Set<string>()
  httpCacheEntries = 0
  authCacheEntries = 0
  readonly calls: Array<{ method: string; options?: { origin?: string; storages?: WorkClearStorageType[] } }> = []

  seedOrigin(origin: string, data: {
    cookie?: [string, string]
    connectionRuntimeCatalog?: Record<string, unknown>
    localStorage?: Record<string, string>
  }): void {
    if (data.cookie) {
      const jar = this.cookies.get(origin) ?? new Map<string, string>()
      jar.set(data.cookie[0], data.cookie[1])
      this.cookies.set(origin, jar)
    }

    if (data.connectionRuntimeCatalog) {
      const dbs = this.indexedDb.get(origin) ?? new Map<string, Record<string, unknown>>()
      dbs.set('t3code:connection-runtime', { catalog: data.connectionRuntimeCatalog })
      this.indexedDb.set(origin, dbs)
    }

    if (data.localStorage) {
      const ls = this.localStorage.get(origin) ?? new Map<string, string>()
      for (const [k, v] of Object.entries(data.localStorage)) {
        ls.set(k, v)
      }
      this.localStorage.set(origin, ls)
    }

    this.serviceWorkers.add(origin)
    this.cacheStorage.add(origin)
    this.httpCacheEntries += 1
    this.authCacheEntries += 1
  }

  async clearStorageData(options?: { origin?: string; storages?: WorkClearStorageType[] }): Promise<void> {
    this.calls.push({ method: 'clearStorageData', options })
    const all: WorkClearStorageType[] = [
      'cookies', 'filesystem', 'indexdb', 'localstorage', 'shadercache', 'serviceworkers', 'cachestorage'
    ]
    const storages = new Set<WorkClearStorageType>(options?.storages ?? all)
    const targetOrigin = options?.origin

    const clearMap = <T>(map: Map<string, T>) => {
      if (targetOrigin) {
        map.delete(targetOrigin)
      } else {
        map.clear()
      }
    }
    const clearSet = (set: Set<string>) => {
      if (targetOrigin) {
        set.delete(targetOrigin)
      } else {
        set.clear()
      }
    }

    if (storages.has('cookies')) {clearMap(this.cookies)}
    if (storages.has('indexdb')) {clearMap(this.indexedDb)}
    if (storages.has('localstorage')) {clearMap(this.localStorage)}
    if (storages.has('serviceworkers')) {clearSet(this.serviceWorkers)}
    if (storages.has('cachestorage')) {clearSet(this.cacheStorage)}
  }

  async clearCache(): Promise<void> {
    this.calls.push({ method: 'clearCache' })
    this.httpCacheEntries = 0
  }

  async clearAuthCache(): Promise<void> {
    this.calls.push({ method: 'clearAuthCache' })
    this.authCacheEntries = 0
  }
}

const roots: string[] = []

afterEach(() => {
  for (const root of roots.splice(0)) {
    removeAccount(root)
  }
})

const CURRENT_ORIGIN = 'http://127.0.0.1:40001'
const ORPHANED_ORIGIN = 'http://127.0.0.1:50237'

const PANEL_STATE_TWO_TABS = JSON.stringify({
  version: 2,
  state: {
    byThreadKey: {
      'env-1:thread-1': {
        isOpen: true,
        activeSurfaceId: 'tab-deck',
        surfaces: [
          { id: 'tab-deck', kind: 'file', path: 'deck.pptx' },
          { id: 'tab-notes', kind: 'file', path: 'notes.md' }
        ]
      }
    }
  }
})

const SLIDE_SEVEN_STATE = JSON.stringify({
  version: 1,
  state: { slidesByKey: { 'env-1:thread-1:deck.pptx': 7 } }
})

function seedCatalogAndViewState(store: SeededPartitionStore): void {
  store.seedOrigin(CURRENT_ORIGIN, {
    cookie: ['t3_session_40001_a1', 'session-cookie-current'],
    connectionRuntimeCatalog: {
      credentials: { token: 'bearer-current-secret' },
      remoteDpopTokens: { hostA: 'dpop-current-secret' }
    },
    localStorage: {
      [WORK_VIEW_STATE_KEYS.rightPanel]: PANEL_STATE_TWO_TABS,
      [WORK_VIEW_STATE_KEYS.presentationSlide]: SLIDE_SEVEN_STATE
    }
  })

  store.seedOrigin(ORPHANED_ORIGIN, {
    cookie: ['t3_session_50237_b2', 'session-cookie-orphaned'],
    connectionRuntimeCatalog: {
      credentials: { token: 'bearer-orphaned-secret' },
      remoteDpopTokens: { hostB: 'dpop-orphaned-secret' }
    },
    localStorage: {
      [WORK_VIEW_STATE_KEYS.rightPanel]: PANEL_STATE_TWO_TABS,
      [WORK_VIEW_STATE_KEYS.presentationSlide]: SLIDE_SEVEN_STATE
    }
  })
}

function expectCredentialsWipedAndLocalStoragePreserved(store: SeededPartitionStore): void {
  // No IndexedDB database (including t3code:connection-runtime) exists under ANY origin.
  expect(store.indexedDb.size).toBe(0)
  expect(store.indexedDb.get(CURRENT_ORIGIN)?.get('t3code:connection-runtime')).toBeUndefined()
  expect(store.indexedDb.get(ORPHANED_ORIGIN)?.get('t3code:connection-runtime')).toBeUndefined()

  // Cookies, service workers, cache storage, HTTP cache, and auth cache are all wiped across all origins.
  expect(store.cookies.size).toBe(0)
  expect(store.serviceWorkers.size).toBe(0)
  expect(store.cacheStorage.size).toBe(0)
  expect(store.httpCacheEntries).toBe(0)
  expect(store.authCacheEntries).toBe(0)

  // localStorage (two tabs + slide 7) survives under both origins.
  expect(store.localStorage.get(CURRENT_ORIGIN)?.get(WORK_VIEW_STATE_KEYS.rightPanel)).toBe(PANEL_STATE_TWO_TABS)
  expect(store.localStorage.get(CURRENT_ORIGIN)?.get(WORK_VIEW_STATE_KEYS.presentationSlide)).toBe(SLIDE_SEVEN_STATE)
  expect(store.localStorage.get(ORPHANED_ORIGIN)?.get(WORK_VIEW_STATE_KEYS.rightPanel)).toBe(PANEL_STATE_TWO_TABS)
  expect(store.localStorage.get(ORPHANED_ORIGIN)?.get(WORK_VIEW_STATE_KEYS.presentationSlide)).toBe(SLIDE_SEVEN_STATE)

  // Verified no origin filter was passed on the credentials clearStorageData call.
  const clearCalls = store.calls.filter(c => c.method === 'clearStorageData')
  expect(clearCalls.at(-1)?.options).toEqual({ storages: [...WORK_CREDENTIAL_WIPE_STORAGES] })
  expect(clearCalls.at(-1)?.options?.origin).toBeUndefined()
}

describe('W1a Step 2 — seeded credential-catalogue wipe tests', () => {
  it('session wipe (pairing-failed and update): wipes IndexedDB credentials/DPoP, cookies, cache and auth cache across all origins while keeping localStorage', async () => {
    const { account, home } = tempAccount('cred-session')
    roots.push(account.root)
    const host = new FakeHost(home, [], '0.1.35')
    const nextHost = new FakeHost(home, [], '0.1.36')
    const store = new SeededPartitionStore()

    const session = new WorkSession({
      account: () => account,
      host,
      authTools: () => ({ cli: home.cli(), grants: home.grants() }),
      clearPartition: async (_partition, scope) => {
        await clearWorkPartition(store, scope)
      },
      homeRunning: () => home.running,
      pairing: { timeoutMs: 80, pollMs: 15 },
      update: {
        currentPin: () => ({ version: '0.1.35', resources: '/p1' }),
        hostFor: pin => (pin.version === '0.1.36' ? nextHost : host),
        freeBytes: () => 1e12,
        verifyPin: async () => undefined
      }
    })

    // 1. Seed both current & orphaned origins and run pairing-failed path (session.ts:234).
    seedCatalogAndViewState(store)
    let attempt = 0
    const opened = await session.openOwnerView(() => new FakeView(home, attempt++ === 0 ? 'mint_then_hang' : 'ok', {}))
    expect(opened.state).toBe('paired')
    expectCredentialsWipedAndLocalStoragePreserved(store)

    // 2. Re-seed credentials/DPoP/cookies/cache under both origins and run runtime update path (session.ts:293).
    seedCatalogAndViewState(store)
    const updateOutcome = await session.update({ version: '0.1.36', resources: '/p2' })
    expect(updateOutcome.outcome).toBe('committed')
    expectCredentialsWipedAndLocalStoragePreserved(store)
  })

  it('view wipe (abandoned pairing via pairing.ts:121 -> owner-view.ts): wipes IndexedDB credentials/DPoP, cookies, cache and auth cache across all origins while keeping localStorage', async () => {
    const { account, home } = tempAccount('cred-view')
    roots.push(account.root)
    const host = new FakeHost(home)
    const incarnation = await host.start({ continuation: false })
    const store = new SeededPartitionStore()
    seedCatalogAndViewState(store)

    const contents = {
      getURL: () => `${incarnation.origin}/`,
      loadURL: async () => { throw new Error('load_failed') },
      stop: () => undefined,
      isDestroyed: () => false,
      close: () => undefined,
      once: () => undefined,
      navigationHistory: { clear: () => undefined }
    }

    const ownerView = createElectronOwnerView({
      contents: contents as never,
      session: {
        cookies: { get: async () => [{ name: 't3_session_40001_a1' }] },
        fetch: (async (url: string) => {
          if (url.endsWith('/api/auth/browser-session')) {
            return new Response(null, { status: 401 })
          }

          return new Response(JSON.stringify({ authenticated: false }), { status: 200 })
        }) as never,
        clearStorageData: opts => store.clearStorageData(opts),
        clearCache: () => store.clearCache(),
        clearAuthCache: () => store.clearAuthCache()
      },
      origin: incarnation.origin
    })

    const outcome = await pairOwnerView({
      incarnation,
      view: ownerView,
      cli: home.cli(),
      grants: home.grants(),
      timeoutMs: 80,
      pollMs: 15
    })

    expect(outcome).toEqual({ state: 'failed', reason: 'exchange_failed' })
    expectCredentialsWipedAndLocalStoragePreserved(store)
  })

  it('retire (sign-out / account switch): wipes everything including localStorage, work/port.json, and work/view-state-import.json', async () => {
    const { account, home } = tempAccount('cred-retire')
    roots.push(account.root)
    const host = new FakeHost(home)
    const store = new SeededPartitionStore()
    seedCatalogAndViewState(store)

    recordWorkPort(home.paths.port, 54300)
    writeFileDurably(home.paths.viewStateImport, JSON.stringify({
      version: 1,
      targetOrigin: CURRENT_ORIGIN,
      importedOrigins: [ORPHANED_ORIGIN],
      updatedAt: '2026-12-08T12:00:00.000Z'
    }))

    expect(existsSync(home.paths.port)).toBe(true)
    expect(existsSync(home.paths.viewStateImport)).toBe(true)

    const clearedPartitions: Array<{ partition: string; scope: string }> = []
    const session = new WorkSession({
      account: () => account,
      host,
      authTools: () => ({ cli: home.cli(), grants: home.grants() }),
      clearPartition: async (partition, scope) => {
        clearedPartitions.push({ partition, scope })
        await clearWorkPartition(store, scope)
      },
      homeRunning: () => home.running
    })

    await session.start()
    await session.retire(account, 'sign-out')

    expect(clearedPartitions).toEqual([{ partition: partitionFor(account.key), scope: 'all' }])
    expect(store.indexedDb.size).toBe(0)
    expect(store.localStorage.size).toBe(0)
    expect(store.cookies.size).toBe(0)
    expect(store.serviceWorkers.size).toBe(0)
    expect(store.cacheStorage.size).toBe(0)
    expect(store.httpCacheEntries).toBe(0)
    expect(store.authCacheEntries).toBe(0)
    expect(existsSync(home.paths.port)).toBe(false)
    expect(existsSync(home.paths.viewStateImport)).toBe(false)
  })
})
