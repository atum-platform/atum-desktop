/**
 * Test support for the D1 call suites (not shipped). Real `MatrixClient`s with real `RustCrypto`
 * (`initRustCrypto`, one `OlmMachine` per device); only HTTP is faked. Sync is driven by hand
 * through the SDK's own `processSyncCryptoChanges` (sync.ts:1999) → `RustCrypto.processSyncChanges`
 * → `OlmMachine.receiveSyncChanges`, then `onSyncCompleted`, exactly as the sync loop does, so a
 * test decides which sync carries which to-device message and `device_lists.changed`.
 *
 * Room membership state is a shared in-memory world: the SDK's membership writes land there and
 * are announced on each client as `RoomStateEvent.Events`, as a sync would.
 */
import { EventEmitter } from 'node:events'

import { createClient, type MatrixClient, MatrixEvent, RoomStateEvent } from 'matrix-js-sdk'
import { logger, type Logger } from 'matrix-js-sdk/lib/logger'
import { processSyncCryptoChanges } from 'matrix-js-sdk/lib/sync'
import { vi } from 'vitest'

type Json = Record<string, any>

export const quiet: Logger = {
  trace() {},
  debug() {},
  info() {},
  warn() {},
  error() {},
  getChild: () => quiet
} as unknown as Logger

export function muteSdkLogs() {
  for (const level of ['trace', 'debug', 'info', 'warn', 'error', 'log'] as const) {
    vi.spyOn(logger, level).mockImplementation(() => {})
  }

  vi.spyOn(logger, 'getChild').mockReturnValue(quiet)
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

interface ServerDevice {
  userId: string
  deviceId: string
  token: string
  keys?: Json
  otks: Map<string, Json>
  fallback: Map<string, Json>
  inbox: Json[]
}

export interface SentToDevice {
  sender: string
  senderDevice: string
  recipient: string
  recipientDevice: string
  type: string
}

/** A gate a test sets on one endpoint: refuse it, or hold it until a promise settles. */
export type RequestGate = (requester: ServerDevice, body: Json) => 'reject' | Promise<void> | undefined

export class CallTestServer {
  readonly baseUrl = 'https://calls.test'
  readonly devices = new Map<string, ServerDevice>()
  readonly requests: Array<{ requester: string; path: string; body: Json }> = []
  readonly sent: SentToDevice[] = []
  keysQuery?: RequestGate
  keysClaim?: RequestGate
  toDevice: (message: SentToDevice) => 'deliver' | 'drop' = () => 'deliver'
  private inFlight = 0

  register(userId: string, deviceId: string) {
    const token = `token-${userId}-${deviceId}`
    this.devices.set(token, { userId, deviceId, token, otks: new Map(), fallback: new Map(), inbox: [] })

    return token
  }

  of(userId: string, deviceId: string) {
    return [...this.devices.values()].find(d => d.userId === userId && d.deviceId === deviceId)!
  }

  count(path: string, requester?: string) {
    return this.requests.filter(r => r.path.startsWith(path) && (!requester || r.requester === requester)).length
  }

  /** The device's to-device inbox, handed to its next sync. */
  take(userId: string, deviceId: string) {
    const device = this.of(userId, deviceId)

    return device.inbox.splice(0)
  }

  /** Resolves once no request has been in flight for a few macrotask turns. */
  async settle() {
    for (let quiet = 0, turns = 0; quiet < 5; turns += 1) {
      await new Promise(resolve => setTimeout(resolve, 1))
      quiet = this.inFlight === 0 ? quiet + 1 : 0

      if (turns > 4000) {
        throw new Error('call_test_server_never_settled')
      }
    }
  }

  /** A held request is not "in flight" for `settle`: the test decides when it ends. */
  private async hold(gate: Promise<void> | undefined) {
    if (gate) {
      this.inFlight -= 1
      await gate
      this.inFlight += 1
    }
  }

  readonly fetch = async (input: string | URL | Request, init: RequestInit = {}): Promise<Response> => {
    this.inFlight += 1

    try {
      return await this.handle(input, init)
    } finally {
      this.inFlight -= 1
    }
  }

  private async handle(input: string | URL | Request, init: RequestInit): Promise<Response> {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url)
    const path = url.pathname.replace(/^\/_matrix\/client\/(v3|r0|v1|unstable)/, '')
    const token = new Headers(init.headers).get('authorization')?.replace(/^Bearer /, '')
    const device = token ? this.devices.get(token) : undefined
    const body = typeof init.body === 'string' && init.body ? (JSON.parse(init.body) as Json) : {}

    if (!device) {
      return json(401, { errcode: 'M_UNKNOWN_TOKEN' })
    }

    this.requests.push({ requester: `${device.userId}|${device.deviceId}`, path, body })

    if (path === '/keys/upload') {
      if (body.device_keys) {
        device.keys = body.device_keys
      }

      Object.entries((body.one_time_keys ?? {}) as Json).forEach(([id, key]) => device.otks.set(id, key))

      if (body.fallback_keys) {
        device.fallback = new Map(Object.entries(body.fallback_keys as Json))
      }

      return json(200, { one_time_key_counts: { signed_curve25519: device.otks.size } })
    }

    if (path === '/keys/query') {
      const gate = this.keysQuery?.(device, body)

      if (gate === 'reject') {
        return json(400, { errcode: 'M_UNKNOWN', error: 'test_rejected_keys_query' })
      }

      await this.hold(gate)

      const deviceKeys = Object.fromEntries(
        Object.keys(body.device_keys ?? {}).map(userId => [
          userId,
          Object.fromEntries(
            [...this.devices.values()].filter(d => d.userId === userId && d.keys).map(d => [d.deviceId, d.keys])
          )
        ])
      )

      return json(200, { device_keys: deviceKeys, failures: {} })
    }

    if (path === '/keys/claim') {
      const gate = this.keysClaim?.(device, body)

      if (gate === 'reject') {
        return json(400, { errcode: 'M_UNKNOWN' })
      }

      await this.hold(gate)
      const claimed: Json = {}

      for (const [userId, devices] of Object.entries((body.one_time_keys ?? {}) as Json)) {
        for (const deviceId of Object.keys(devices as Json)) {
          const target = this.of(userId, deviceId)
          const entry = target && ([...target.otks.entries()][0] ?? [...target.fallback.entries()][0])

          if (entry) {
            target.otks.delete(entry[0])
            ;(claimed[userId] ??= {})[deviceId] = { [entry[0]]: entry[1] }
          }
        }
      }

      return json(200, { one_time_keys: claimed, failures: {} })
    }

    const toDevice = path.match(/^\/sendToDevice\/([^/]+)\/([^/]+)$/)

    if (toDevice) {
      const type = decodeURIComponent(toDevice[1]!)

      for (const [userId, devices] of Object.entries((body.messages ?? {}) as Json)) {
        for (const [deviceId, content] of Object.entries(devices as Json)) {
          const message = {
            sender: device.userId,
            senderDevice: device.deviceId,
            recipient: userId,
            recipientDevice: deviceId,
            type
          }

          this.sent.push(message)

          if (this.toDevice(message) === 'deliver') {
            this.of(userId, deviceId)?.inbox.push({ type, sender: device.userId, content })
          }
        }
      }

      return json(200, {})
    }

    return json(404, { errcode: 'M_UNRECOGNIZED' })
  }
}

/** Shared room state for every device's room view (a plain room: no `m.room.encryption`). */
export class CallWorld {
  readonly joined = new Set<string>()
  readonly state = new Map<string, MatrixEvent>()
  readonly timeline: MatrixEvent[] = []
  private readonly clients = new Set<MatrixClient>()
  private readonly paused = new Map<MatrixClient, MatrixEvent[]>()
  private seq = 0

  constructor(readonly roomId = '!call:calls.test') {}

  /** A room view for one client: the session's room subset, plus `getJoinedMembers`. */
  view(client: MatrixClient) {
    this.clients.add(client)
    const emitter = new EventEmitter()

    return Object.assign(emitter, {
      roomId: this.roomId,
      getVersion: () => '10',
      hasMembershipState: (userId: string, membership: string) => membership === 'join' && this.joined.has(userId),
      _unstable_getStickyEvents: () => [],
      getJoinedMembers: () => [...this.joined].map(userId => ({ userId })),
      getLiveTimeline: () => ({
        getState: () => ({
          getStateEvents: (type: string, key?: string) =>
            key === undefined ? (type === 'org.matrix.msc3401.call.member' ? [...this.state.values()] : []) : null
        })
      })
    }) as never
  }

  /** While paused, state changes reach this client only on `resume` (its next room sync). */
  pause(client: MatrixClient) {
    this.paused.set(client, this.paused.get(client) ?? [])
  }

  resume(client: MatrixClient) {
    const queued = this.paused.get(client) ?? []
    this.paused.delete(client)
    queued.forEach(event => client.emit(RoomStateEvent.Events, event, null as never, null))
  }

  put(sender: string, stateKey: string, content: Json) {
    this.seq += 1

    const event = new MatrixEvent({
      type: 'org.matrix.msc3401.call.member',
      state_key: stateKey,
      sender,
      room_id: this.roomId,
      event_id: `$member-${this.seq}`,
      origin_server_ts: Date.now() + this.seq,
      content
    })

    this.state.set(stateKey, event)

    for (const client of this.clients) {
      const queued = this.paused.get(client)
      queued ? queued.push(event) : client.emit(RoomStateEvent.Events, event, null as never, null)
    }

    return event
  }

  /** A remote device's membership written without a session (as another client would). */
  member(userId: string, deviceId: string, content: Json | 'left' = membershipContent(deviceId)) {
    return this.put(userId, `_${userId}_${deviceId}_m.call`, content === 'left' ? {} : content)
  }
}

export const membershipContent = (deviceId: string): Json => ({
  application: 'm.call',
  call_id: '',
  scope: 'm.room',
  device_id: deviceId,
  expires: 4 * 60 * 60 * 1000,
  focus_active: { type: 'livekit', focus_selection: 'oldest_membership' },
  foci_preferred: [{ type: 'livekit', livekit_service_url: 'https://calls.test/livekit' }]
})

export interface CallTestDevice {
  client: MatrixClient
  userId: string
  deviceId: string
  /** One sync: this device's to-device inbox and `device_lists.changed`, through real Olm. */
  sync(changed?: string[]): Promise<void>
}

/** A real client with real Rust crypto on the fake server, its device keys already uploaded. */
export async function callDevice(server: CallTestServer, world: CallWorld, userId: string, deviceId: string) {
  const client = createClient({
    baseUrl: server.baseUrl,
    userId,
    deviceId,
    accessToken: server.register(userId, deviceId),
    fetchFn: server.fetch as typeof fetch,
    logger: quiet
  })

  await client.initRustCrypto({ useIndexedDB: false })
  let n = 0
  // Room writes go to the shared world (the HTTP shape of state and delayed events is not under test).
  client.sendStateEvent = (async (_room: string, _type: string, content: Json, stateKey: string) => ({
    event_id: world.put(userId, stateKey, content).getId()!
  })) as never
  // Delayed events (MSC4140): the scheduled leave lands in the world when it is sent.
  const delayed = new Map<string, { stateKey: string; content: Json }>()
  client._unstable_sendDelayedStateEvent = (async (
    _room: string,
    _delay: unknown,
    _type: string,
    content: Json,
    stateKey: string
  ) => {
    const id = `delay-${deviceId}-${delayed.size}`
    delayed.set(id, { stateKey, content })

    return { delay_id: id }
  }) as never

  const sendDelayed = async (id: string) => {
    const pending = delayed.get(id)
    delayed.delete(id)
    pending && world.put(userId, pending.stateKey, pending.content)

    return {}
  }

  client._unstable_sendScheduledDelayedEvent = sendDelayed as never
  client._unstable_updateDelayedEvent = (async (id: string, action: string) =>
    action === 'send' ? sendDelayed(id) : {}) as never
  client._unstable_cancelScheduledDelayedEvent = (async (id: string) => (delayed.delete(id), {})) as never
  client._unstable_restartScheduledDelayedEvent = (async () => ({})) as never

  client.sendEvent = (async (_room: string, type: string, content: Json) => {
    n += 1

    const event = new MatrixEvent({
      type,
      content,
      sender: userId,
      event_id: `$${deviceId}-${n}`,
      room_id: world.roomId
    })

    world.timeline.push(event)

    return { event_id: event.getId()! }
  }) as never

  const device: CallTestDevice = {
    client,
    userId,
    deviceId,
    async sync(changed = []) {
      const own = server.of(userId, deviceId)

      await processSyncCryptoChanges(client, client.getCrypto() as never, {
        toDeviceEvents: server.take(userId, deviceId) as never,
        deviceLists: { changed, left: [] },
        oneTimeKeysCounts: { signed_curve25519: own.otks.size },
        unusedFallbackKeys: [...own.fallback.keys()].map(id => id.split(':')[0]!)
      })
      ;(client.getCrypto() as unknown as { onSyncCompleted(data: object): void }).onSyncCompleted({})
      await server.settle()
    }
  }

  await device.sync()

  return device
}

/** A valid key payload as `ToDeviceKeyTransport.sendKey` builds it (for hand-made senders). */
export function keyContent(roomId: string, userId: string, claimedDeviceId: string, index = 0) {
  return {
    keys: { index, key: Buffer.from(globalThis.crypto.getRandomValues(new Uint8Array(16))).toString('base64') },
    room_id: roomId,
    member: { claimed_device_id: claimedDeviceId, id: `${userId}:${claimedDeviceId}` },
    session: { call_id: '', application: 'm.call', scope: 'm.room' },
    sent_ts: Date.now()
  }
}

export const KEY_TYPE = 'io.element.call.encryption_keys'
export const listenerCount = (client: MatrixClient, event: string) => client.listenerCount(event as never)

/** Test device policies (F-2): allow every device, or confirm the named devices excluded. */
export const allowAll = async () => 'allowed' as const
export const excluding =
  (...deviceIds: string[]) =>
  async (_userId: string, deviceId: string) =>
    deviceIds.includes(deviceId) ? ('excluded' as const) : ('allowed' as const)
