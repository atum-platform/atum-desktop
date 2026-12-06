import {
  ClientEvent,
  createClient,
  type MatrixClient,
  MatrixEvent,
  MemoryStore,
  SyncState
} from 'matrix-js-sdk'
import type * as MatrixSdk from 'matrix-js-sdk'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { MatrixIdentity, MatrixSnapshot } from '../../shared/matrix'
import { MATRIX_INVITE_PRIVACY_ACCOUNT_DATA } from '../../shared/matrix-invite-privacy'

import { matrixInvitePrivacy } from './invite-privacy'
import { startMatrixSdk } from './sdk'

vi.mock('matrix-js-sdk', async importOriginal => {
  const actual = await importOriginal<typeof MatrixSdk>()

  return {
    ...actual,
    createClient: vi.fn(),
    IndexedDBStore: class extends actual.MemoryStore {
      async startup() {}
      async save() {}
    }
  }
})

const IDENTITY: MatrixIdentity = { userId: '@alice:test', deviceId: 'ONE' }
const stops: Array<() => Promise<void>> = []

afterEach(async () => {
  while (stops.length) {
    await stops.pop()!()
  }

  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void

  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })

  return { promise, resolve, reject }
}

/** Real SDK HTTP serialization + local MemoryStore with explicit sync-echo delivery.
 * PUT persists on the mock homeserver without immediately mutating the local sync store,
 * reproducing real Matrix PUT-before-sync-echo behavior after initial sync completes. */
function accountDataServer() {
  const records = new Map<string, Record<string, unknown>>()

  const fetcher = vi.fn<typeof fetch>(async (input, init) => {
    const url = new URL(String(input))
    const match = url.pathname.match(/\/user\/([^/]+)\/account_data\/(.+)$/)!
    const key = `${decodeURIComponent(match[1]!)}:${decodeURIComponent(match[2]!)}`

    if (init?.method === 'PUT') {
      records.set(key, JSON.parse(String(init.body)))

      return new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } })
    }

    const value = records.get(key)

    return new Response(JSON.stringify(value ?? { errcode: 'M_NOT_FOUND', error: 'Not found' }), {
      status: value ? 200 : 404,
      headers: { 'Content-Type': 'application/json' }
    })
  })

  return { records, fetcher }
}

async function realClient(
  fetcher?: typeof fetch,
  identity: MatrixIdentity = IDENTITY
) {
  const store = new MemoryStore()
  const mod = await vi.importActual<typeof MatrixSdk>('matrix-js-sdk')

  const client = mod.createClient({
    baseUrl: 'https://matrix.test',
    userId: identity.userId,
    deviceId: identity.deviceId,
    accessToken: 'fixture',
    store,
    ...(fetcher ? { fetchFn: fetcher } : {})
  })

  vi.spyOn(client, 'startClient').mockResolvedValue(undefined)
  vi.spyOn(client, 'stopClient').mockImplementation(() => {})
  vi.spyOn(client, 'initRustCrypto').mockResolvedValue(undefined)
  vi.spyOn(client, 'getCrypto').mockReturnValue({ globalBlacklistUnverifiedDevices: false } as unknown as ReturnType<
    MatrixClient['getCrypto']
  >)

  return client
}

async function sdkFixture(fetcher?: typeof fetch) {
  vi.stubGlobal('indexedDB', {})
  const client = await realClient(fetcher)
  vi.mocked(createClient).mockReturnValue(client as unknown as MatrixClient)
  const snapshots: MatrixSnapshot[] = []

  const sdk = await startMatrixSdk(
    {
      baseUrl: 'https://matrix.test',
      userId: IDENTITY.userId,
      deviceId: IDENTITY.deviceId,
      accessToken: 'fixture',
      storageKey: btoa('0'.repeat(32))
    },
    vi.fn(async () => ({ ok: false as const, reauthenticate: false })),
    snap => {
      snapshots.push(snap)
    }
  )

  stops.push(() => sdk.stop())

  return { client, sdk, snapshots, latest: () => snapshots.at(-1)! }
}

describe('matrixInvitePrivacy helper', () => {
  it('succeeds on PUT-before-sync-echo even when initial sync is complete and local cache still holds the old mode', async () => {
    const server = accountDataServer()
    server.records.set(`@alice:test:${MATRIX_INVITE_PRIVACY_ACCOUNT_DATA}`, { mode: 'everyone' })
    const client = await realClient(server.fetcher)

    // Populate stale sync cache and simulate post-initial-sync state where
    // matrix-js-sdk's getAccountDataFromServer() reads only the local store.
    client.store.storeAccountDataEvents([
      new MatrixEvent({ type: MATRIX_INVITE_PRIVACY_ACCOUNT_DATA, content: { mode: 'everyone' } })
    ])
    vi.spyOn(client, 'isInitialSyncComplete').mockReturnValue(true)

    // Sanity check: matrix-js-sdk's built-in helper would return the stale local value.
    expect(await client.getAccountDataFromServer(MATRIX_INVITE_PRIVACY_ACCOUNT_DATA)).toEqual({ mode: 'everyone' })

    let ready = true
    const changed = vi.fn()
    const privacy = matrixInvitePrivacy(client, IDENTITY, () => ready, changed)

    expect(privacy.snapshot(false)).toEqual({ mode: 'everyone', writable: false })
    expect(privacy.snapshot(true)).toEqual({ mode: 'everyone', writable: true })

    await expect(privacy.set({ identity: IDENTITY, mode: 'contacts_only' })).resolves.toBe('contacts_only')

    // Exact 1-key payload saved on the server; local sync store still holds the old mode.
    expect(server.records.get(`@alice:test:${MATRIX_INVITE_PRIVACY_ACCOUNT_DATA}`)).toEqual({ mode: 'contacts_only' })
    expect(client.getAccountData(MATRIX_INVITE_PRIVACY_ACCOUNT_DATA)?.getContent()).toEqual({ mode: 'everyone' })
    expect(changed).toHaveBeenCalledOnce()
    expect(privacy.snapshot(true)).toEqual({ mode: 'contacts_only', writable: true })

    // Delayed sync echo arrives and seamlessly hands authority back to the sync store.
    client.store.storeAccountDataEvents([
      new MatrixEvent({ type: MATRIX_INVITE_PRIVACY_ACCOUNT_DATA, content: { mode: 'contacts_only' } })
    ])
    privacy.observed(MATRIX_INVITE_PRIVACY_ACCOUNT_DATA)
    expect(privacy.snapshot(true)).toEqual({ mode: 'contacts_only', writable: true })

    // Offline refuses writes without issuing HTTP.
    ready = false
    const callsBefore = server.fetcher.mock.calls.length
    await expect(privacy.set({ identity: IDENTITY, mode: 'everyone' })).rejects.toThrow('unavailable')
    expect(server.fetcher).toHaveBeenCalledTimes(callsBefore)
  })

  it('preserves a competing newer sync update arriving while a write is in flight and after a write settles', async () => {
    const server = accountDataServer()
    const client = await realClient(server.fetcher)
    vi.spyOn(client, 'isInitialSyncComplete').mockReturnValue(true)

    const changed = vi.fn()
    const privacy = matrixInvitePrivacy(client, IDENTITY, () => true, changed)

    // Case 1: competing newer sync update arrives while PUT/GET is in flight.
    const pendingGet = deferred<unknown>()
    vi.spyOn(client.http, 'authedRequest').mockReturnValueOnce(pendingGet.promise as never)
    vi.spyOn(client, 'setAccountDataRaw').mockResolvedValueOnce({})

    const inFlight = privacy.set({ identity: IDENTITY, mode: 'contacts_only' })
    await vi.waitFor(() => expect(client.http.authedRequest).toHaveBeenCalledOnce())

    // Another device writes friend_bots_off and its sync echo lands before our GET settles.
    client.store.storeAccountDataEvents([
      new MatrixEvent({ type: MATRIX_INVITE_PRIVACY_ACCOUNT_DATA, content: { mode: 'friend_bots_off' } })
    ])
    privacy.observed(MATRIX_INVITE_PRIVACY_ACCOUNT_DATA)

    // Even if our stale GET returned contacts_only, we must NOT clobber friend_bots_off.
    pendingGet.resolve({ mode: 'contacts_only' })
    await expect(inFlight).rejects.toThrow('conflict')
    expect(privacy.snapshot(true)).toEqual({ mode: 'friend_bots_off', writable: true })

    // Case 2: competing newer sync update arrives after a write settled (before its own echo).
    vi.restoreAllMocks()
    vi.spyOn(client, 'isInitialSyncComplete').mockReturnValue(true)
    await privacy.set({ identity: IDENTITY, mode: 'everyone' })
    expect(privacy.snapshot(true)).toEqual({ mode: 'everyone', writable: true })

    client.store.storeAccountDataEvents([
      new MatrixEvent({ type: MATRIX_INVITE_PRIVACY_ACCOUNT_DATA, content: { mode: 'contacts_only' } })
    ])
    privacy.observed(MATRIX_INVITE_PRIVACY_ACCOUNT_DATA)
    expect(privacy.snapshot(true)).toEqual({ mode: 'contacts_only', writable: true })
  })

  it('bounds stalled SDK writes so a hung PUT cannot wedge busy forever', async () => {
    vi.useFakeTimers()
    const server = accountDataServer()
    const client = await realClient(server.fetcher)
    const privacy = matrixInvitePrivacy(client, IDENTITY, () => true, undefined, 50)

    const hung = deferred<{}>()
    vi.spyOn(client, 'setAccountDataRaw').mockReturnValueOnce(hung.promise)

    const first = privacy.set({ identity: IDENTITY, mode: 'contacts_only' })
    await expect(privacy.set({ identity: IDENTITY, mode: 'friend_bots_off' })).rejects.toThrow('pending')

    const rejection = expect(first).rejects.toThrow('timeout')
    await vi.advanceTimersByTimeAsync(50)
    await rejection

    // Busy flag is released and a subsequent real write succeeds cleanly.
    await expect(privacy.set({ identity: IDENTITY, mode: 'friend_bots_off' })).resolves.toBe('friend_bots_off')
    expect(privacy.snapshot(true)).toEqual({ mode: 'friend_bots_off', writable: true })
  })

  it('rejects stale account or device identity before performing any HTTP write', async () => {
    const server = accountDataServer()
    const client = await realClient(server.fetcher)
    const privacy = matrixInvitePrivacy(client, IDENTITY, () => true)

    for (const stale of [
      { userId: '@bob:test', deviceId: 'ONE' },
      { userId: '@alice:test', deviceId: 'TWO' }
    ]) {
      await expect(privacy.set({ identity: stale, mode: 'contacts_only' })).rejects.toThrow('stale')
    }

    expect(server.fetcher).not.toHaveBeenCalled()
  })
})

describe('SDK invitePrivacy projection and setInvitePrivacy command', () => {
  it('reactively projects io.atum.privacy.invites on sync and AccountData, flags malformed state, rejects stale identity, and repairs via real HTTP', async () => {
    const server = accountDataServer()
    const f = await sdkFixture(server.fetcher)

    expect(f.latest().invitePrivacy).toEqual({ mode: 'everyone', writable: false })
    await expect(
      f.sdk.command({ kind: 'setInvitePrivacy', identity: IDENTITY, mode: 'contacts_only' })
    ).rejects.toThrow('unavailable')

    f.client.emit(ClientEvent.Sync, SyncState.Prepared, null)
    vi.spyOn(f.client, 'isInitialSyncComplete').mockReturnValue(true)
    expect(f.latest().invitePrivacy).toEqual({ mode: 'everyone', writable: true })

    // Stale account/device identity is rejected before HTTP
    await expect(
      f.sdk.command({
        kind: 'setInvitePrivacy',
        identity: { userId: '@other:test', deviceId: 'ONE' },
        mode: 'contacts_only'
      })
    ).rejects.toThrow('stale')
    expect(server.fetcher).not.toHaveBeenCalled()

    // Reactive cross-device AccountData update (including extra keys accepted by Synapse guard)
    const remote = new MatrixEvent({
      type: MATRIX_INVITE_PRIVACY_ACCOUNT_DATA,
      content: { mode: 'friend_bots_off', extra_from_other_client: true }
    })

    f.client.store.storeAccountDataEvents([remote])
    f.client.emit(ClientEvent.AccountData, remote, undefined)
    await vi.waitFor(() =>
      expect(f.latest().invitePrivacy).toEqual({ mode: 'friend_bots_off', writable: true })
    )

    // Malformed server payload surfaces invalid: true while remaining writable for repair
    const malformed = new MatrixEvent({
      type: MATRIX_INVITE_PRIVACY_ACCOUNT_DATA,
      content: { mode: 'bogus_mode' }
    })

    f.client.store.storeAccountDataEvents([malformed])
    f.client.emit(ClientEvent.AccountData, malformed, undefined)
    await vi.waitFor(() =>
      expect(f.latest().invitePrivacy).toEqual({ mode: 'everyone', writable: true, invalid: true })
    )

    // Repair via setInvitePrivacy command: writes exact 1-key payload & confirms via direct GET before sync echo
    await f.sdk.command({ kind: 'setInvitePrivacy', identity: IDENTITY, mode: 'contacts_only' })

    expect(server.records.get(`@alice:test:${MATRIX_INVITE_PRIVACY_ACCOUNT_DATA}`)).toEqual({
      mode: 'contacts_only'
    })
    await vi.waitFor(() =>
      expect(f.latest().invitePrivacy).toEqual({ mode: 'contacts_only', writable: true })
    )

    // Going offline flips writable to false while retaining last confirmed mode
    f.client.emit(ClientEvent.Sync, SyncState.Stopped, SyncState.Prepared)
    expect(f.latest().invitePrivacy).toEqual({ mode: 'contacts_only', writable: false })
  })
})
