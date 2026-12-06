import {
  ClientEvent,
  createClient,
  EventType,
  type MatrixClient,
  MatrixEvent,
  MemoryStore,
  Method,
  PushRuleActionName,
  Room,
  RoomEvent,
  SyncState
} from 'matrix-js-sdk'
import type * as MatrixSdk from 'matrix-js-sdk'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { MatrixIdentity, MatrixNotificationHint, MatrixSnapshot } from '../../shared/matrix'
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

async function sdkFixture(
  fetcher?: typeof fetch,
  onNotification: (hint: MatrixNotificationHint) => void = () => {}
) {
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
    },
    undefined,
    onNotification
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

    // Case 1: competing newer sync update from another device arrives while confirmation GET is in flight.
    const pendingGet = deferred<unknown>()
    const authed = vi.spyOn(client.http, 'authedRequest')
      .mockResolvedValueOnce({} as never)
      .mockReturnValueOnce(pendingGet.promise as never)

    const inFlight = privacy.set({ identity: IDENTITY, mode: 'contacts_only' })
    await vi.waitFor(() => expect(authed).toHaveBeenCalledTimes(2))

    // Another device writes friend_bots_off and its sync echo lands before our GET settles.
    client.store.storeAccountDataEvents([
      new MatrixEvent({ type: MATRIX_INVITE_PRIVACY_ACCOUNT_DATA, content: { mode: 'friend_bots_off' } })
    ])
    privacy.observed(MATRIX_INVITE_PRIVACY_ACCOUNT_DATA)

    // Even if our stale GET returned contacts_only, we must NOT clobber friend_bots_off.
    pendingGet.resolve({ mode: 'contacts_only' })
    await expect(inFlight).rejects.toThrow('conflict')
    expect(privacy.snapshot(true)).toEqual({ mode: 'friend_bots_off', writable: true })

    // Case 2: competing newer external update arrives after a write settled (before its own echo).
    vi.restoreAllMocks()
    vi.spyOn(client, 'isInitialSyncComplete').mockReturnValue(true)
    await privacy.set({ identity: IDENTITY, mode: 'everyone' })
    expect(privacy.snapshot(true)).toEqual({ mode: 'everyone', writable: true })

    server.records.set(`@alice:test:${MATRIX_INVITE_PRIVACY_ACCOUNT_DATA}`, { mode: 'contacts_only' })
    client.store.storeAccountDataEvents([
      new MatrixEvent({ type: MATRIX_INVITE_PRIVACY_ACCOUNT_DATA, content: { mode: 'contacts_only' } })
    ])
    privacy.observed(MATRIX_INVITE_PRIVACY_ACCOUNT_DATA)
    await vi.waitFor(() => expect(privacy.snapshot(true)).toEqual({ mode: 'contacts_only', writable: true }))
  })

  it('aborts a timed-out PUT on the wire so a subsequent retry cannot be overwritten by the late request', async () => {
    vi.useFakeTimers()
    const server = accountDataServer()
    let stalledPutSignal: AbortSignal | undefined
    let stalledPutCount = 0

    const abortAwareFetch = vi.fn<typeof fetch>((input, init) => {
      if (init?.method === 'PUT' && stalledPutCount === 0) {
        stalledPutCount++
        stalledPutSignal = init.signal ?? undefined

        return new Promise<Response>((resolve, reject) => {
          const timer = setTimeout(() => {
            // If not aborted, this late PUT would overwrite the server back to 'everyone'!
            if (!init.signal?.aborted) {
              void server.fetcher(input, init).then(resolve, reject)
            }
          }, 200)

          init.signal?.addEventListener('abort', () => {
            clearTimeout(timer)
            reject(new DOMException('Aborted', 'AbortError'))
          })
        })
      }

      return server.fetcher(input, init)
    })

    const client = await realClient(abortAwareFetch)
    const privacy = matrixInvitePrivacy(client, IDENTITY, () => true, undefined, 50)

    const first = privacy.set({ identity: IDENTITY, mode: 'everyone' })
    await expect(privacy.set({ identity: IDENTITY, mode: 'contacts_only' })).rejects.toThrow('pending')

    const rejection = expect(first).rejects.toThrow('timeout')
    await vi.advanceTimersByTimeAsync(50)
    await rejection

    // The in-flight HTTP PUT was genuinely aborted when the deadline expired.
    expect(stalledPutSignal?.aborted).toBe(true)

    // Retry saves contacts_only cleanly, and even well past the original 200ms delay nothing overwrites it.
    await expect(privacy.set({ identity: IDENTITY, mode: 'contacts_only' })).resolves.toBe('contacts_only')
    await vi.advanceTimersByTimeAsync(500)
    expect(server.records.get(`@alice:test:${MATRIX_INVITE_PRIVACY_ACCOUNT_DATA}`)).toEqual({ mode: 'contacts_only' })
    expect(privacy.snapshot(true)).toEqual({ mode: 'contacts_only', writable: true })
  })

  it('does not let a delayed sync echo from save #1 fail save #2 or revert the UI back to save #1', async () => {
    const server = accountDataServer()
    const client = await realClient(server.fetcher)
    vi.spyOn(client, 'isInitialSyncComplete').mockReturnValue(true)

    const privacy = matrixInvitePrivacy(client, IDENTITY, () => true)

    // Save #1 succeeds (contacts_only); its sync echo has NOT arrived yet.
    await expect(privacy.set({ identity: IDENTITY, mode: 'contacts_only' })).resolves.toBe('contacts_only')
    expect(privacy.snapshot(true)).toEqual({ mode: 'contacts_only', writable: true })

    // Sub-case A: Save #1's delayed sync echo arrives while Save #2's PUT is in flight.
    const put2 = deferred<Response>()
    let interceptPut2 = true

    const origFetch = server.fetcher
    const fetchSpy = vi.fn<typeof fetch>((input, init) => {
      if (init?.method === 'PUT' && interceptPut2) {
        interceptPut2 = false

        return put2.promise.then(async () => origFetch(input, init))
      }

      return origFetch(input, init)
    })

    const client2 = await realClient(fetchSpy)
    vi.spyOn(client2, 'isInitialSyncComplete').mockReturnValue(true)
    const privacy2 = matrixInvitePrivacy(client2, IDENTITY, () => true)

    // Save #1 on client2
    interceptPut2 = false
    await privacy2.set({ identity: IDENTITY, mode: 'contacts_only' })

    // Save #2 on client2 (PUT deferred while Save #1's delayed echo arrives)
    interceptPut2 = true
    const save2 = privacy2.set({ identity: IDENTITY, mode: 'friend_bots_off' })
    await vi.waitFor(() => expect(fetchSpy).toHaveBeenCalledTimes(3))

    client2.store.storeAccountDataEvents([
      new MatrixEvent({ type: MATRIX_INVITE_PRIVACY_ACCOUNT_DATA, content: { mode: 'contacts_only' } })
    ])
    privacy2.observed(MATRIX_INVITE_PRIVACY_ACCOUNT_DATA)

    put2.resolve(new Response('{}', { status: 200 }))
    await expect(save2).resolves.toBe('friend_bots_off')
    expect(privacy2.snapshot(true)).toEqual({ mode: 'friend_bots_off', writable: true })

    // Sub-case B: Save #2's delayed sync echo (friend_bots_off) arrives while Save #3's direct GET is in flight.
    const get3 = deferred<unknown>()
    const spy = vi.spyOn(client2.http, 'authedRequest')
      .mockImplementationOnce(async (method, path, query, body) => {
        expect(method).toBe(Method.Put)
        server.records.set(`@alice:test:${MATRIX_INVITE_PRIVACY_ACCOUNT_DATA}`, body as Record<string, unknown>)

        return {} as never
      })
      .mockReturnValueOnce(get3.promise as never)

    const save3 = privacy2.set({ identity: IDENTITY, mode: 'everyone' })
    await vi.waitFor(() => expect(spy).toHaveBeenCalledTimes(2))

    client2.store.storeAccountDataEvents([
      new MatrixEvent({ type: MATRIX_INVITE_PRIVACY_ACCOUNT_DATA, content: { mode: 'friend_bots_off' } })
    ])
    privacy2.observed(MATRIX_INVITE_PRIVACY_ACCOUNT_DATA)

    get3.resolve({ mode: 'everyone' })
    await expect(save3).resolves.toBe('everyone')
    expect(privacy2.snapshot(true)).toEqual({ mode: 'everyone', writable: true })
  })

  it('keeps save #2 confirmed when save #1 delayed sync echo arrives after save #2 resolved, while accepting genuine external updates via direct GET', async () => {
    const server = accountDataServer()
    const client = await realClient(server.fetcher)
    vi.spyOn(client, 'isInitialSyncComplete').mockReturnValue(true)

    const changed = vi.fn()
    const privacy = matrixInvitePrivacy(client, IDENTITY, () => true, changed)

    // Save #1 (everyone) completes; its sync echo has not arrived yet.
    await expect(privacy.set({ identity: IDENTITY, mode: 'everyone' })).resolves.toBe('everyone')

    // Save #2 (contacts_only) completes and confirms on the homeserver.
    await expect(privacy.set({ identity: IDENTITY, mode: 'contacts_only' })).resolves.toBe('contacts_only')
    expect(server.records.get(`@alice:test:${MATRIX_INVITE_PRIVACY_ACCOUNT_DATA}`)).toEqual({ mode: 'contacts_only' })
    expect(privacy.snapshot(true)).toEqual({ mode: 'contacts_only', writable: true })

    // Delayed sync echo from Save #1 ('everyone') arrives *after* Save #2 already resolved.
    const callsBeforeDelayedEcho = server.fetcher.mock.calls.length
    client.store.storeAccountDataEvents([
      new MatrixEvent({ type: MATRIX_INVITE_PRIVACY_ACCOUNT_DATA, content: { mode: 'everyone' } })
    ])
    privacy.observed(MATRIX_INVITE_PRIVACY_ACCOUNT_DATA)

    // Must not flicker back to 'everyone' even before reconcile GET finishes.
    expect(privacy.snapshot(true)).toEqual({ mode: 'contacts_only', writable: true })

    // Reconcile direct GET confirms the homeserver still holds 'contacts_only' -> stays 'contacts_only'.
    await vi.waitFor(() => expect(server.fetcher).toHaveBeenCalledTimes(callsBeforeDelayedEcho + 1))
    await vi.waitFor(() => expect(changed).toHaveBeenCalledTimes(3))
    expect(privacy.snapshot(true)).toEqual({ mode: 'contacts_only', writable: true })

    // A genuine external update from another device writes 'friend_bots_off' to the homeserver
    // and delivers its sync echo -> direct GET confirms 'friend_bots_off' and snapshot adopts it.
    server.records.set(`@alice:test:${MATRIX_INVITE_PRIVACY_ACCOUNT_DATA}`, { mode: 'friend_bots_off' })
    client.store.storeAccountDataEvents([
      new MatrixEvent({ type: MATRIX_INVITE_PRIVACY_ACCOUNT_DATA, content: { mode: 'friend_bots_off' } })
    ])
    privacy.observed(MATRIX_INVITE_PRIVACY_ACCOUNT_DATA)

    await vi.waitFor(() => expect(privacy.snapshot(true)).toEqual({ mode: 'friend_bots_off', writable: true }))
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

  it('keeps absent notificationPreviews fail-closed during cache-only PREPARED until a live non-cache sync arrives', async () => {
    const hints: MatrixNotificationHint[] = []
    const f = await sdkFixture(undefined, hint => hints.push(hint))

    const room = new Room('!room:test', f.client, IDENTITY.userId)
    room.updateMyMembership('join')
    f.client.store.storeRoom(room)
    f.client.pushRules = {
      global: {
        override: [{
          rule_id: 'fixture',
          default: false,
          enabled: true,
          conditions: [],
          actions: [PushRuleActionName.Notify]
        }]
      }
    }

    // Cache-only PREPARED must NOT default absent notificationPreviews to true.
    f.client.emit(ClientEvent.Sync, SyncState.Prepared, null, { fromCache: true } as never)
    expect(f.latest().displayPreferences?.notificationPreviews).toEqual({ value: false, writable: true })

    // Live message arriving before non-cache sync must NOT leak preview body.
    const cachedEra = new MatrixEvent({
      event_id: '$before-live-sync',
      room_id: room.roomId,
      type: EventType.RoomMessage,
      sender: '@bob:test',
      content: { msgtype: 'm.text', body: 'Should stay hidden before live sync' }
    })

    f.client.emit(RoomEvent.Timeline, cachedEra, room, false, false, {
      liveEvent: true,
      timeline: room.getLiveTimeline()
    })
    expect(hints).toHaveLength(1)
    expect(hints[0]).toEqual({ roomId: '!room:test', eventId: '$before-live-sync', sound: false, title: 'bob' })

    // Once a live non-cache homeserver sync arrives with absent record, default true unlocks cleanly.
    f.client.emit(ClientEvent.Sync, SyncState.Syncing, SyncState.Prepared, { fromCache: false } as never)
    expect(f.latest().displayPreferences?.notificationPreviews).toEqual({ value: true, writable: true })

    const afterLive = new MatrixEvent({
      event_id: '$after-live-sync',
      room_id: room.roomId,
      type: EventType.RoomMessage,
      sender: '@bob:test',
      content: { msgtype: 'm.text', body: 'Visible after live sync' }
    })

    f.client.emit(RoomEvent.Timeline, afterLive, room, false, false, {
      liveEvent: true,
      timeline: room.getLiveTimeline()
    })
    expect(hints).toHaveLength(2)
    expect(hints[1]).toEqual({
      roomId: '!room:test',
      eventId: '$after-live-sync',
      sound: false,
      title: 'bob',
      body: 'Visible after live sync'
    })
  })
})
