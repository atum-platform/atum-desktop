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

import type { MatrixSnapshot } from '../../shared/matrix'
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

const stops: Array<() => Promise<void>> = []

afterEach(async () => {
  while (stops.length) {
    await stops.pop()!()
  }

  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

async function realClient() {
  const store = new MemoryStore()
  const mod = await vi.importActual<typeof MatrixSdk>('matrix-js-sdk')

  const client = mod.createClient({
    baseUrl: 'https://matrix.test',
    userId: '@alice:test',
    deviceId: 'ONE',
    accessToken: 'fixture',
    store
  })

  vi.spyOn(client, 'startClient').mockResolvedValue(undefined)
  vi.spyOn(client, 'stopClient').mockImplementation(() => {})
  vi.spyOn(client, 'initRustCrypto').mockResolvedValue(undefined)
  vi.spyOn(client, 'getCrypto').mockReturnValue({ globalBlacklistUnverifiedDevices: false } as unknown as ReturnType<
    MatrixClient['getCrypto']
  >)
  vi.spyOn(client, 'setAccountDataRaw').mockResolvedValue({})
  vi.spyOn(client, 'getAccountDataFromServer').mockResolvedValue(null as never)

  return client
}

async function sdkFixture() {
  vi.stubGlobal('indexedDB', {})
  const client = await realClient()
  vi.mocked(createClient).mockReturnValue(client as unknown as MatrixClient)
  const snapshots: MatrixSnapshot[] = []

  const sdk = await startMatrixSdk(
    {
      baseUrl: 'https://matrix.test',
      userId: '@alice:test',
      deviceId: 'ONE',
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
  it('writes exact 1-key payload and confirms via getAccountDataFromServer', async () => {
    const client = await realClient()
    let ready = true
    const changed = vi.fn()
    const privacy = matrixInvitePrivacy(client, () => ready, changed)

    expect(privacy.snapshot(false)).toEqual({ mode: 'everyone', writable: false })
    expect(privacy.snapshot(true)).toEqual({ mode: 'everyone', writable: true })

    vi.spyOn(client, 'getAccountDataFromServer').mockResolvedValueOnce({ mode: 'contacts_only' } as never)
    await privacy.set('contacts_only')

    expect(client.setAccountDataRaw).toHaveBeenCalledWith(MATRIX_INVITE_PRIVACY_ACCOUNT_DATA, {
      mode: 'contacts_only'
    })
    expect(client.getAccountDataFromServer).toHaveBeenCalledWith(MATRIX_INVITE_PRIVACY_ACCOUNT_DATA)
    expect(changed).toHaveBeenCalledOnce()
    expect(privacy.snapshot(true)).toEqual({ mode: 'contacts_only', writable: true })

    // Server confirmation mismatch fails closed without overwriting snapshot
    vi.spyOn(client, 'getAccountDataFromServer').mockResolvedValueOnce({ mode: 'everyone' } as never)
    await expect(privacy.set('friend_bots_off')).rejects.toThrow('unconfirmed')
    expect(privacy.snapshot(true)).toEqual({ mode: 'contacts_only', writable: true })

    // Offline refuses writes
    ready = false
    await expect(privacy.set('everyone')).rejects.toThrow('unavailable')
  })
})

describe('SDK invitePrivacy projection and setInvitePrivacy command', () => {
  it('reactively projects io.atum.privacy.invites on sync and AccountData, flags malformed state, and repairs via setInvitePrivacy', async () => {
    const f = await sdkFixture()

    expect(f.latest().invitePrivacy).toEqual({ mode: 'everyone', writable: false })
    await expect(f.sdk.command({ kind: 'setInvitePrivacy', mode: 'contacts_only' })).rejects.toThrow('unavailable')

    f.client.emit(ClientEvent.Sync, SyncState.Prepared, null)
    expect(f.latest().invitePrivacy).toEqual({ mode: 'everyone', writable: true })

    // Reactive cross-device AccountData update
    const remote = new MatrixEvent({
      type: MATRIX_INVITE_PRIVACY_ACCOUNT_DATA,
      content: { mode: 'friend_bots_off' }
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

    // Repair via setInvitePrivacy command: writes exact 1-key payload and confirms from server
    vi.spyOn(f.client, 'getAccountDataFromServer').mockResolvedValueOnce({ mode: 'contacts_only' } as never)
    await f.sdk.command({ kind: 'setInvitePrivacy', mode: 'contacts_only' })

    expect(f.client.setAccountDataRaw).toHaveBeenCalledWith(MATRIX_INVITE_PRIVACY_ACCOUNT_DATA, {
      mode: 'contacts_only'
    })
    expect(f.client.getAccountDataFromServer).toHaveBeenCalledWith(MATRIX_INVITE_PRIVACY_ACCOUNT_DATA)
    await vi.waitFor(() =>
      expect(f.latest().invitePrivacy).toEqual({ mode: 'contacts_only', writable: true })
    )

    // Going offline flips writable to false while retaining last confirmed mode
    f.client.emit(ClientEvent.Sync, SyncState.Stopped, SyncState.Prepared)
    expect(f.latest().invitePrivacy).toEqual({ mode: 'contacts_only', writable: false })
  })
})
