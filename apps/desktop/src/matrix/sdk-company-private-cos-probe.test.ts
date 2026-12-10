import { ClientEvent, createClient, EventType, type MatrixClient, MatrixEvent, Room, SyncState } from 'matrix-js-sdk'
import type * as MatrixSdk from 'matrix-js-sdk'
import { afterEach, describe, expect, it, vi } from 'vitest'

import greetingContent from '../../contracts/atum-company-private-cos-v1.2/fixtures/greeting.matrix-content.json'
import type { MatrixSdkConfiguration } from '../../shared/matrix'

import type { MatrixSdkHostCommand, MatrixSdkHostPort } from './sdk-host-port'
import { serveMatrixSdk } from './sdk-host-serve'

// The welcome probe through the SDK host seam (the engine command port's desktop half):
// host command → serveMatrixSdk → the sdk.ts command switch → probe → result under its id.

vi.mock('matrix-js-sdk', async importOriginal => {
  const actual = await importOriginal<typeof MatrixSdk>()

  return {
    ...actual,
    createClient: vi.fn(),
    IndexedDBStore: class extends actual.IndexedDBStore {
      async startup() {}
      async save() {}
    }
  }
})

const companyId = '00000000-0000-4000-8000-540eb3b6436f'
const agentUserId = '@private-cos:atum.example'
const memberUserId = '@member:atum.example'
const roomId = '!private-cos:test'
const incarnation = '00000000-0000-4000-8000-77b665e3862d'
const executorId = '00000000-0000-4000-8000-81dca3a207ec'
const attemptId = '00000000-0000-4000-8000-ea69cba7080b'
const stops: Array<() => Promise<void>> = []

const powerLevels = {users: {'@manager:test': 100 as const, [memberUserId]: 0 as const, [agentUserId]: 0 as const},
  users_default: 0 as const, events_default: 0 as const, state_default: 100 as const, invite: 100 as const,
  kick: 100 as const, ban: 100 as const, redact: 100 as const, events: {'m.room.name': 100 as const}}

const scope = {roomId, companyId, memberPrincipal: '00000000-0000-4000-8000-ef2223ad86ad',
  membershipIncarnation: incarnation, executorId, attemptId, memberUserId, agentUserId, managerUserId: '@manager:test',
  roomName: 'Chief of Staff' as const, historyVisibility: 'joined' as const, joinRule: 'invite' as const,
  guestAccess: 'forbidden' as const, powerLevels}

afterEach(async () => {
  await Promise.all(stops.splice(0).map(stop => stop()))
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function holdPrivateRoom(client: MatrixClient) {
  const state = (type: string, content: Record<string, unknown>, stateKey = '') =>
    new MatrixEvent({type, state_key: stateKey, room_id: roomId, sender: '@manager:test', content})

  const room = new Room(roomId, client, agentUserId)

  room.currentState.setStateEvents([
    state(EventType.RoomCreate, {type: 'io.atum.assistant'}),
    state('io.atum.company_private_cos', {v: 1, classification: 'company_private_cos', companyId,
      membershipIncarnation: incarnation, executorId, attemptId}),
    state(EventType.RoomPowerLevels, powerLevels),
    state(EventType.RoomName, {name: 'Chief of Staff'}),
    state(EventType.RoomHistoryVisibility, {history_visibility: 'joined'}),
    state(EventType.RoomJoinRules, {join_rule: 'invite'}),
    state(EventType.RoomGuestAccess, {guest_access: 'forbidden'}),
    state(EventType.RoomMember, {membership: 'join'}, agentUserId),
    state(EventType.RoomMember, {membership: 'join'}, memberUserId)
  ])
  room.updateMyMembership('join')
  client.store.storeRoom(room)
}

async function hostedSdk() {
  const actual = await vi.importActual<typeof MatrixSdk>('matrix-js-sdk')
  let client!: MatrixClient
  let listener!: (id: string, command: MatrixSdkHostCommand) => void
  const results = new Map<string, (value: {ok: boolean; value: unknown}) => void>()

  vi.stubGlobal('indexedDB', {})
  vi.mocked(createClient).mockImplementation(options => {
    client = actual.createClient({baseUrl: 'https://matrix.test', userId: agentUserId, deviceId: 'DEVICE',
      scheduler: options.scheduler, fetchFn: options.fetchFn})
    vi.spyOn(client, 'initRustCrypto').mockResolvedValue(undefined)
    vi.spyOn(client, 'getCrypto').mockReturnValue({globalBlacklistUnverifiedDevices: false,
      isEncryptionEnabledInRoom: async () => false} as unknown as ReturnType<MatrixClient['getCrypto']>)
    vi.spyOn(client, 'startClient').mockImplementation(async startOptions => {
      Reflect.set(client, 'clientOpts', startOptions ?? {})
    })
    vi.spyOn(client, 'stopClient').mockImplementation(() => {})
    vi.spyOn(client, 'getAccountDataFromServer').mockResolvedValue({})
    holdPrivateRoom(client)

    return client
  })

  const host: MatrixSdkHostPort = {
    configuration: async () => ({baseUrl: 'https://matrix.test', userId: agentUserId, deviceId: 'DEVICE',
      accessToken: 'fixture', storageKey: btoa('0'.repeat(32))}) as MatrixSdkConfiguration,
    refresh: vi.fn(),
    snapshot: vi.fn(),
    invocation: vi.fn(),
    commands: next => { listener = next },
    result: (id, ok, value) => results.get(id)?.({ok, value})
  }

  const sdk = await serveMatrixSdk(host).started

  stops.push(sdk.stop)
  client.emit(ClientEvent.Sync, SyncState.Prepared, null)
  let next = 0

  const command = (value: unknown) => new Promise<{ok: boolean; value: unknown}>(resolve => {
    const id = `command-${next++}`

    results.set(id, resolve)
    listener(id, value as MatrixSdkHostCommand)
  })

  return {client, command}
}

describe('companyPrivateCosGreetingProbe through the SDK host seam', () => {
  it('returns found, verified absence and incomplete from the sdk.ts command switch', async () => {
    const {client, command} = await hostedSdk()

    const welcome = {type: EventType.RoomMessage, event_id: '$welcome', room_id: roomId, sender: agentUserId,
      origin_server_ts: 1, content: greetingContent}

    const messages = vi.spyOn(client, 'createMessagesRequest')
      .mockResolvedValueOnce({start: 's0', chunk: [welcome]} as never)
      .mockResolvedValueOnce({start: 's0', chunk: []} as never)
      .mockRejectedValueOnce(new Error('matrix_http_502'))

    await expect(command({kind: 'companyPrivateCosGreetingProbe', ...scope}))
      .resolves.toEqual({ok: true, value: {state: 'found', eventId: '$welcome'}})
    await expect(command({kind: 'companyPrivateCosGreetingProbe', ...scope}))
      .resolves.toEqual({ok: true, value: {state: 'absent'}})
    await expect(command({kind: 'companyPrivateCosGreetingProbe', ...scope}))
      .resolves.toEqual({ok: true, value: {state: 'incomplete', reason: 'request_failed'}})
    expect(messages).toHaveBeenCalledTimes(3)
    expect(messages.mock.calls[0]?.slice(0, 4)).toEqual([roomId, null, 100, 'f'])
  })

  it('refuses a probe outside the bound room scope; an unknown command kind never probes', async () => {
    const {client, command} = await hostedSdk()
    const messages = vi.spyOn(client, 'createMessagesRequest')

    await expect(command({kind: 'companyPrivateCosGreetingProbe', ...scope,
      companyId: '00000000-0000-4000-8000-876425eb0072'}))
      .resolves.toEqual({ok: false, value: 'matrix_company_ai_unavailable'})
    // The sdk.ts switch has no default arm: an unknown kind runs nothing and yields no probe state, so the
    // controller's strict result check (found | absent | incomplete) is what refuses it.
    await expect(command({kind: 'companyPrivateCosGreetingProbeAll', ...scope}))
      .resolves.toEqual({ok: true, value: undefined})
    expect(messages).not.toHaveBeenCalled()
  })
})
