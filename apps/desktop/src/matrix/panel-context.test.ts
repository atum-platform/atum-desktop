import { readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

import {
  ClientEvent,
  ConnectionError,
  createClient,
  EventStatus,
  EventType,
  type MatrixClient,
  MatrixEvent,
  PendingEventOrdering,
  Room,
  RoomEvent,
  SyncState
} from 'matrix-js-sdk'
import type * as MatrixSdk from 'matrix-js-sdk'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { type AppViewPanelContextSnapshot, createPanelContextTracker, type PanelContextPage } from '../../electron/app-view/panel-context'
import { matrixPanelContextSend } from '../../electron/matrix/app-panel-context'
import { parseMatrixCommand } from '../../electron/matrix/ipc-policy'
import type { AppDescriptor } from '../../shared/app-catalog'
import { APP_PANEL_CONTEXT_CONTENT_KEY, type AppPanelContextContent } from '../../shared/app-panel-context'
import type { MatrixSdkCommand, MatrixSnapshot } from '../../shared/matrix'

import {
  $panelContext,
  $panelContextDismissed,
  dismissPanelContext,
  forgetPanelContextDismissal,
  type MatrixPanelContext,
  panelContextCopy,
  panelContextDraft,
  panelContextIntent,
  setPanelContext,
  shownPanelContext
} from './panel-context'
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

/** The pinned public examples, or, in the platform's assembled run, the bytes the app SDK just wrote. */
const PINNED = resolve(__dirname, '../../shared/__fixtures__/panel-context-v1')
const SEAM_DIR = process.env.PANEL_SEAM_DIR
const read = (dir: string, name: string) => JSON.parse(readFileSync(join(dir, name), 'utf8'))

const guest = read(SEAM_DIR || PINNED, 'guest.context.json')
const wire = read(PINNED, 'matrix.event.json')
const context: AppPanelContextContent = wire[APP_PANEL_CONTEXT_CONTENT_KEY]
/** The same value for the page whose message was read: equal to `context` for the pinned pair. */
const { path: _path, entity: _entity, ...route } = context
const observed: AppPanelContextContent = { ...route, ...guest.context }

const owner = '@owner:test'
const bot = '@app-report:test'
const roomId = '!report-dm:test'
const appId = context.app_id
const txn = (id: number) => `atum-m-00000000-0000-4000-8000-${String(id).padStart(12, '0')}`

type Send = Extract<MatrixSdkCommand, { kind: 'send' }> & {
  appPanelContext?: { botUserId: string; content: AppPanelContextContent }
}

const withContext = (more: Record<string, unknown> = {}): Send =>
  ({ kind: 'send', roomId, body: wire.body, appPanelContext: { botUserId: bot, content: context }, ...more }) as Send

const stops: Array<() => Promise<void>> = []

afterEach(async () => {
  await Promise.all(stops.splice(0).map(stop => stop()))
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  localStorage.clear()
})

/** The real SDK command path over a real js-sdk client and its real scheduler; only HTTP is faked. */
async function sdkFor({ encrypted = false } = {}) {
  const actual = await vi.importActual<typeof MatrixSdk>('matrix-js-sdk')
  let client!: MatrixClient
  /** What was asked to be encrypted, as the crypto layer received it. */
  const sealed: Array<Record<string, unknown>> = []

  vi.stubGlobal('indexedDB', {})
  vi.mocked(createClient).mockImplementation(options => {
    client = actual.createClient({
      baseUrl: 'https://matrix.test', userId: owner, deviceId: 'DEVICE', scheduler: options.scheduler, fetchFn: options.fetchFn
    })
    vi.spyOn(client, 'initRustCrypto').mockResolvedValue(undefined)
    vi.spyOn(client, 'getCrypto').mockReturnValue({
      globalBlacklistUnverifiedDevices: false,
      isEncryptionEnabledInRoom: async () => encrypted
    } as unknown as ReturnType<MatrixClient['getCrypto']>)
    Reflect.set(client, 'cryptoBackend', {
      stop: () => {},
      isEncryptionEnabledInRoom: async () => encrypted,
      encryptEvent: async (event: MatrixEvent) => {
        sealed.push(structuredClone(event.getContent()))
        event.makeEncrypted(
          EventType.RoomMessageEncrypted,
          { algorithm: 'm.megolm.v1.aes-sha2', ciphertext: `sealed-${sealed.length}` },
          'curve',
          'ed'
        )
      }
    })
    vi.spyOn(client, 'startClient').mockResolvedValue(undefined)
    vi.spyOn(client, 'stopClient').mockImplementation(() => {})
    vi.spyOn(client, 'getAccountDataFromServer').mockResolvedValue({})
    vi.spyOn(client, 'setAccountDataRaw').mockResolvedValue({})

    return client
  })

  const sdk = await startMatrixSdk(
    {
      baseUrl: 'https://matrix.test', userId: owner, deviceId: 'DEVICE', accessToken: 'fixture',
      storageKey: btoa('0'.repeat(32)), threadSupport: true
    },
    vi.fn(),
    () => {}
  )

  stops.push(sdk.stop)

  const room = new Room(roomId, client, owner, { pendingEventOrdering: PendingEventOrdering.Detached })

  const state = (type: string, state_key: string, content: Record<string, unknown>) =>
    new MatrixEvent({ type, state_key, room_id: roomId, sender: owner, content })

  room.currentState.setStateEvents([
    state(EventType.RoomCreate, '', {}),
    ...(encrypted ? [state(EventType.RoomEncryption, '', { algorithm: 'm.megolm.v1.aes-sha2' })] : []),
    state(EventType.RoomMember, owner, { membership: 'join', is_direct: true }),
    state(EventType.RoomMember, bot, { membership: 'join' }),
    state('io.atum.app_bot.dm', '', { v: 1, app_id: appId, bot_user_id: bot })
  ])
  room.updateMyMembership('join')
  client.store.storeRoom(room)
  client.reEmitter.reEmit(room, [RoomEvent.LocalEchoUpdated])

  const point = (at: string) =>
    client.store.storeAccountDataEvents([
      new MatrixEvent({ type: `io.atum.app_bot.dm.${appId}`, content: { v: 1, room_id: at, bot_user_id: bot } })
    ])

  point(roomId)

  /** The server's member list, former members included. */
  const server = { members: { [owner]: 'join', [bot]: 'join' } as Record<string, string> }

  const members = vi.spyOn(client, 'members').mockImplementation(
    async () =>
      ({
        chunk: Object.entries(server.members).map(([state_key, membership]) => ({ state_key, content: { membership } }))
      }) as never
  )

  /** Every message PUT, as serialized. `respond` may fail one. */
  const puts: Array<{ txnId: string; type: string; content: Record<string, unknown> }> = []
  const http: { respond: (attempt: number) => Promise<void> | void } = { respond: () => {} }

  vi.spyOn(client.http, 'authedRequest').mockImplementation((async (_method: string, path: string, _query: unknown, body: unknown) => {
    const at = /\/send\/([^/]+)\/([^/]+)$/.exec(path)

    if (!at) {
      return {}
    }

    puts.push({ type: decodeURIComponent(at[1]!), txnId: decodeURIComponent(at[2]!), content: JSON.parse(JSON.stringify(body)) })
    await http.respond(puts.length)

    return { event_id: `$sent-${puts.length}` }
  }) as never)

  client.emit(ClientEvent.Sync, SyncState.Prepared, null)

  return { client, sdk, room, server, members, puts, http, sealed, point }
}

const offline = () => {
  throw new ConnectionError('fetch failed')
}

const refused = async () => {
  const { MatrixError } = await vi.importActual<typeof MatrixSdk>('matrix-js-sdk')

  throw new MatrixError({ errcode: 'M_RESOURCE_LIMIT_EXCEEDED', error: 'limit' }, 403)
}

describe('sending panel context', () => {
  it('puts the exact snapshot on a plain message, mentions intact', async () => {
    const f = await sdkFor()

    await expect(f.sdk.command(withContext())).resolves.toBe('$sent-1')
    expect(f.puts[0]).toMatchObject({ type: 'm.room.message', content: wire })
    expect(Object.keys(f.puts[0]!.content).sort()).toEqual([...Object.keys(wire), 'm.mentions'].filter(key => key in f.puts[0]!.content).sort())

    await f.sdk.command(withContext({ body: '@Report xin chào', mentions: [bot] }))
    expect(f.puts[1]!.content).toMatchObject({
      msgtype: 'm.text', body: '@Report xin chào', 'm.mentions': { user_ids: [bot] }, [APP_PANEL_CONTEXT_CONTENT_KEY]: context
    })
  })

  it('carries it inside an encrypted message and never beside it', async () => {
    const f = await sdkFor({ encrypted: true })

    await f.sdk.command(withContext())
    expect(f.sealed).toEqual([expect.objectContaining(wire)])
    expect(f.puts[0]!.type).toBe('m.room.encrypted')
    expect(JSON.stringify(f.puts)).not.toContain('panel_context')
    expect(JSON.stringify(f.puts)).not.toContain('bao-cao')
  })

  it('sends an ordinary message exactly as before, and asks the server nothing for it', async () => {
    const f = await sdkFor()
    const text = vi.spyOn(f.client, 'sendTextMessage')

    await f.sdk.command({ kind: 'send', roomId, body: 'xin chào', transactionId: txn(1) })
    expect(text).toHaveBeenCalledExactlyOnceWith(roomId, 'xin chào', txn(1))
    expect(f.puts).toEqual([{ type: 'm.room.message', txnId: txn(1), content: { msgtype: 'm.text', body: 'xin chào' } }])
    expect(f.members).not.toHaveBeenCalled()
  })

  it.each<[string, (f: Awaited<ReturnType<typeof sdkFor>>) => void]>([
    ['a third member', f => void (f.server.members['@third:test'] = 'join')],
    ['an invited third member', f => void (f.server.members['@third:test'] = 'invite')],
    ['someone who has since left', f => void (f.server.members['@former:test'] = 'leave')],
    ['a bot that left', f => void (f.server.members[bot] = 'leave')],
    ['a pointer that names another chat', f => f.point('!another:test')],
    ['a member list that cannot be read', f => void f.members.mockRejectedValue(new Error('offline'))]
  ])('sends the words alone with %s', async (_case, change) => {
    const f = await sdkFor()
    change(f)

    await f.sdk.command(withContext())
    expect(f.puts).toHaveLength(1)
    expect(f.puts[0]!.content).toEqual({ msgtype: 'm.text', body: wire.body })
  })

  it('omits context on a start command even when offered directly to the SDK', async () => {
    const f = await sdkFor()
    for (const body of ['/start', '/start payload', ' /start@ReportBot payload']) {
      expect(page().send({ body })).not.toHaveProperty('appPanelContext')
      await f.sdk.command(withContext({ body }))
      expect(f.puts.at(-1)?.content).toEqual({ msgtype: 'm.text', body })
    }
    expect(f.members).not.toHaveBeenCalled()
  })

  it('does not filter a malformed third member out of the audience', async () => {
    const f = await sdkFor()
    f.members.mockResolvedValueOnce({ chunk: [
      { state_key: owner, content: { membership: 'join' } },
      { state_key: bot, content: { membership: 'join' } },
      { state_key: '@third:test', content: {} }
    ] } as never)
    await f.sdk.command(withContext())
    expect(f.puts[0]!.content).toEqual({ msgtype: 'm.text', body: wire.body })
  })

  it('does not hold a message back for a slow member list', async () => {
    const f = await sdkFor()
    vi.useFakeTimers()
    f.members.mockImplementation(() => new Promise(() => {}))

    const sent = f.sdk.command(withContext())
    await vi.advanceTimersByTimeAsync(3_100)
    await sent
    expect(f.puts[0]!.content).toEqual({ msgtype: 'm.text', body: wire.body })
  })

  it('refuses context for another bot, a malformed value and anything shaped like the window’s own claim', async () => {
    const f = await sdkFor()

    await f.sdk.command(withContext({ appPanelContext: { botUserId: '@other:test', content: context } }))
    await f.sdk.command(withContext({ appPanelContext: { botUserId: bot, content: { ...context, path: '/bao-cao?x=1' } } }))
    await f.sdk.command(withContext({ appPanelContext: { botUserId: bot, content: { ...context, app_id: '00000000-0000-4000-8000-0000000000a9' } } }))
    expect(f.puts.map(put => Object.keys(put.content).includes(APP_PANEL_CONTEXT_CONTENT_KEY))).toEqual([false, false, false])

    await expect(
      f.sdk.command({ kind: 'send', roomId, body: 'x', panelContext: { appId, viewId: 'v', revision: 'r'.repeat(16) } })
    ).rejects.toThrow('matrix_command_invalid')
    expect(f.puts).toHaveLength(3)
  })
})

describe('replaying panel context', () => {
  /** A message left unsent, carrying the snapshot it was written with. */
  async function unsent(options?: { encrypted?: boolean }) {
    const f = await sdkFor(options)
    f.http.respond = refused
    await expect(f.sdk.command(withContext({ transactionId: txn(7) }))).rejects.toThrow('matrix_send_failed_pending')
    const event = f.room.getPendingEvents()[0]!
    expect(event.status).toBe(EventStatus.NOT_SENT)

    f.http.respond = () => {}

    return { ...f, event }
  }

  it.each([false, true])('repeats the first payload and transaction, whatever page is open now (encrypted: %s)', async encrypted => {
    const f = await unsent({ encrypted })
    const other = { botUserId: bot, content: { ...context, path: '/bao-cao', entity: undefined } }

    await expect(f.sdk.command(withContext({ transactionId: txn(7), appPanelContext: other }))).resolves.toBe('$sent-2')
    expect(f.puts[1]).toEqual(f.puts[0])
    expect(f.event.getContent()[APP_PANEL_CONTEXT_CONTENT_KEY]).toEqual(context)
    expect(f.sealed).toHaveLength(encrypted ? 1 : 0)
  })

  it('repeats it from Try again once the audience is confirmed anew', async () => {
    const f = await unsent()
    f.members.mockClear()

    await expect(f.sdk.command({ kind: 'resend', roomId, eventId: f.event.getId()! })).resolves.toBe('$sent-2')
    expect(f.members).toHaveBeenCalled()
    expect(f.puts[1]).toEqual(f.puts[0])
  })

  it.each<[string, (f: Awaited<ReturnType<typeof unsent>>) => void]>([
    ['someone joined', f => void (f.server.members['@third:test'] = 'join')],
    ['someone came and went', f => void (f.server.members['@third:test'] = 'leave')],
    ['the app has another chat now', f => f.point('!another:test')]
  ])('never replays it once %s', async (_case, change) => {
    const f = await unsent()
    change(f)

    await expect(f.sdk.command({ kind: 'resend', roomId, eventId: f.event.getId()! })).rejects.toThrow(
      'matrix_app_bot_audience_changed'
    )
    await expect(f.sdk.command(withContext({ transactionId: txn(7) }))).rejects.toThrow('matrix_app_bot_audience_changed')
    expect(f.puts).toHaveLength(1)
    // It stays with the person, unsent and unchanged, to read or discard.
    expect(f.event.status).toBe(EventStatus.NOT_SENT)
    expect(f.event.getContent()[APP_PANEL_CONTEXT_CONTENT_KEY]).toEqual(context)
  })

  it('rechecks a message held behind a prior PUT even for less than five seconds', async () => {
    const f = await sdkFor()
    let release!: () => void
    const wait = new Promise<void>(resolve => {release = resolve})
    f.http.respond = () => wait
    const first = f.sdk.command({ kind: 'send', roomId, body: 'first', transactionId: txn(21) })
    await vi.waitFor(() => expect(f.puts).toHaveLength(1))
    const second = f.sdk.command(withContext({ transactionId: txn(22) }))
    await vi.waitFor(() => expect(f.room.getEventForTxnId(txn(22))?.status).toBe(EventStatus.QUEUED))
    f.server.members['@third:test'] = 'join'
    release()
    await expect(first).resolves.toBe('$sent-1')
    await expect(second).rejects.toThrow('matrix_send_failed_pending')
    expect(f.puts).toHaveLength(1)
  })

  it.each([false, true])('guards the SDK’s internal retry after a token changes (encrypted: %s)', async encrypted => {
    const f = await sdkFor({ encrypted })
    vi.mocked(f.client.http.authedRequest).mockRestore()
    const send = vi.fn(async () => {
      f.server.members['@third:test'] = 'join'
      f.client.setAccessToken('refreshed')
      return Response.json({ errcode: 'M_UNKNOWN_TOKEN', error: 'expired' }, { status: 401 })
    })
    vi.stubGlobal('fetch', (_input: unknown, init?: RequestInit) =>
      init?.method === 'PUT' ? send() : Promise.resolve(Response.json({ chunk: [] })))
    await expect(f.sdk.command(withContext({ transactionId: txn(23) }))).rejects.toThrow('matrix_send_failed_pending')
    expect(send).toHaveBeenCalledTimes(1)
    expect(f.members.mock.calls.length).toBeGreaterThan(encrypted ? 2 : 1)
  })

  it('checks again before an automatic retry, and stops there when the audience changed', async () => {
    const f = await sdkFor()

    f.http.respond = () => {
      f.server.members['@third:test'] = 'join'
      offline()
    }

    await expect(f.sdk.command(withContext({ transactionId: txn(8) }))).rejects.toThrow('matrix_send_failed_pending')
    // Once to admit the page, once for the retry, which then never left this device.
    expect(f.members).toHaveBeenCalledTimes(2)
    expect(f.puts).toHaveLength(1)
    expect(f.room.getPendingEvents()[0]!.status).toBe(EventStatus.NOT_SENT)
  })

  it('delivers an automatic retry unchanged when the audience is the same', async () => {
    const f = await sdkFor()

    f.http.respond = attempt => {
      if (attempt === 1) {
        offline()
      }
    }

    await expect(f.sdk.command(withContext({ transactionId: txn(9) }))).resolves.toBe('$sent-2')
    expect(f.members).toHaveBeenCalledTimes(2)
    expect(f.puts[1]).toEqual(f.puts[0])
  })

  it('leaves behind a message it may not replay when the next one goes out', async () => {
    const f = await unsent()
    f.server.members['@third:test'] = 'join'

    await expect(f.sdk.command({ kind: 'send', roomId, body: 'tiếp theo', transactionId: txn(10) })).resolves.toBe('$sent-2')
    expect(f.puts.map(put => put.txnId)).toEqual([txn(7), txn(10)])
    expect(f.event.status).toBe(EventStatus.NOT_SENT)
  })
})

const app = {
  app: 'report', app_id: appId, availability: 'available',
  bot: { user_id: bot, state: 'active', transport_mode: 'bot_api' }
} as unknown as AppDescriptor

const state = {
  state: 'ready', identity: { userId: owner, deviceId: 'DEVICE' }, roomId,
  rooms: [
    { id: roomId, direct: true, membership: 'join',
      participants: [{ userId: owner, membership: 'join' }, { userId: bot, membership: 'join' }] },
    { id: '!team:test', direct: false, membership: 'join', participants: [{ userId: owner, membership: 'join' }] }
  ]
} as unknown as MatrixSnapshot

/** A page as main watches it: the real tracker, driven by the bytes a page posts. */
function page() {
  let ids = 0
  let current: PanelContextPage | null = { visit: '1', appId, routeId: context.route_id, path: guest.context.path }
  let shown: { revision: string } | null = null
  let nonce = ''

  const tracker = createPanelContextTracker({
    page: () => current,
    interactive: () => true,
    publish: next => void (shown = next),
    sendReady: message => void (nonce = message.nonce),
    now: () => Date.now(),
    randomId: () => `00000000-0000-4000-8000-${String(++ids).padStart(12, '0')}`
  })

  tracker.sync()
  tracker.guest({ ...guest, nonce })

  const account = { accountKey: 'account', generation: 1 }
  const intent = () => ({ appId, viewId: 'view-1', revision: shown!.revision })

  const main = {
    state: state as MatrixSnapshot,
    apps: [app],
    account: account as { accountKey: string; generation: number } | null,
    snapshot: (input: { viewId: string; revision: string }): AppViewPanelContextSnapshot | null => {
      const value = input.viewId === 'view-1' ? tracker.snapshot(input.revision) : null

      return value && { app: 'report', roomId, ...account, ...value }
    }
  }

  return {
    intent,
    main,
    turn: (next: PanelContextPage | null) => {
      current = next
      tracker.sync()
    },
    send: (more: Record<string, unknown> = {}) =>
      matrixPanelContextSend(
        parseMatrixCommand({ kind: 'send', roomId, body: wire.body, panelContext: intent(), ...more }),
        main
      ) as Send
  }
}

describe('from the page to the wire', () => {
  it('turns the page’s own bytes into the pinned Matrix event', async () => {
    const f = await sdkFor()
    const command = page().send()

    expect(command).not.toHaveProperty('panelContext')
    await f.sdk.command(command)

    const { 'm.mentions': _mentions, ...content } = f.puts[0]!.content
    expect(content).toEqual({
      ...wire,
      [APP_PANEL_CONTEXT_CONTENT_KEY]: observed
    })

    if (SEAM_DIR) {
      writeFileSync(join(SEAM_DIR, 'matrix.event.json'), `${JSON.stringify(f.puts[0]!.content, null, 2)}\n`)
    }
  })

  it('believes nothing the window says about the page itself', () => {
    const f = page()
    const forged = { ...context, path: '/bao-cao', entity: { kind: 'report', id: 'forged' } }

    // A field beyond the three opaque ones voids the claim; a privileged one is never read.
    expect(f.send({ panelContext: { ...f.intent(), path: '/bao-cao' } })).toEqual({ kind: 'send', roomId, body: wire.body })
    expect(f.send({ panelContext: undefined, appPanelContext: { botUserId: bot, content: forged } })).toEqual({
      kind: 'send', roomId, body: wire.body
    })
    expect(f.send({ panelContext: { ...f.intent(), viewId: 'view-2' } })).not.toHaveProperty('appPanelContext')
    expect(f.send({ panelContext: { ...f.intent(), appId: '00000000-0000-4000-8000-0000000000a9' } })).not.toHaveProperty('appPanelContext')
    expect(f.send().appPanelContext).toEqual({ botUserId: bot, content: observed })
  })

  it.each<[string, (f: ReturnType<typeof page>) => void]>([
    ['another conversation is on screen', f => void (f.main.state = { ...state, roomId: '!team:test' })],
    ['a third person already left', f => void (f.main.state = {
      ...state,
      rooms: [{ ...state.rooms[0]!, participants: [...state.rooms[0]!.participants!, { userId: '@third:test', membership: 'leave' }] }]
    } as MatrixSnapshot)],
    ['the bot has not joined yet', f => void (f.main.state = {
      ...state,
      rooms: [{ ...state.rooms[0]!, participants: [{ userId: owner, membership: 'join' }, { userId: bot, membership: 'invite' }] }]
    } as MatrixSnapshot)],
    ['a third person joined the chat', f => void (f.main.state = {
      ...state,
      rooms: [{ ...state.rooms[0]!, participants: [...state.rooms[0]!.participants!, { userId: '@third:test', membership: 'join' }] }]
    } as MatrixSnapshot)],
    ['the account is not ready', f => void (f.main.state = { ...state, state: 'connecting' } as MatrixSnapshot)],
    ['another account signed in', f => void (f.main.account = { accountKey: 'account', generation: 2 })],
    ['nobody is signed in', f => void (f.main.account = null)],
    ['the app left the catalog', f => void (f.main.apps = [])],
    ['the app is not a Bot API app', f => void (f.main.apps = [{ ...app, bot: { ...app.bot!, transport_mode: undefined } } as unknown as AppDescriptor])]
  ])('sends the words alone when %s', (_case, change) => {
    const f = page()
    change(f)

    expect(f.send()).toEqual({ kind: 'send', roomId, body: wire.body })
  })

  it('drops a claim about a page the person has since left, even after coming back to it', () => {
    const f = page()
    const before = f.intent()

    f.turn({ visit: '2', appId, routeId: 'home', path: '/home' })
    expect(f.send({ panelContext: before })).not.toHaveProperty('appPanelContext')
    f.turn({ visit: '3', appId, routeId: context.route_id, path: guest.context.path })
    expect(f.send({ panelContext: before })).not.toHaveProperty('appPanelContext')
    // The page they see now is offered by its own claim, without the item it has not named again.
    expect(f.send().appPanelContext?.content).toEqual({ ...route, path: guest.context.path })
  })

  it('names no page on a reply, a thread message or a room mention', () => {
    const f = page()

    for (const more of [{ replyTo: '$a' }, { threadRootId: '$a' }, { roomMention: true }]) {
      expect(f.send(more)).not.toHaveProperty('appPanelContext')
    }
  })
})

describe('the composer pill', () => {
  const draft = panelContextDraft(owner, roomId)
  const shown: MatrixPanelContext = { appId, viewId: 'view-1', revision: 'revision-one-000', label: 'Báo cáo · Báo cáo tuần 51', scope: 'scope' }

  const pill = (more: Partial<Parameters<typeof shownPanelContext>[0]> = {}) =>
    shownPanelContext({
      context: $panelContext.get(), dismissed: $panelContextDismissed.get(), draft, scope: 'scope', appId, ordinary: true, ...more
    })

  beforeEach(() => {
    $panelContextDismissed.set(new Set())
    setPanelContext(shown)
  })

  it('shows for this app’s own chat and an ordinary message only', () => {
    expect(pill()).toBe(shown)
    expect(pill({ ordinary: false })).toBeNull()
    expect(pill({ scope: 'another room' })).toBeNull()
    expect(pill({ appId: 'another app' })).toBeNull()
    expect(pill({ appId: undefined })).toBeNull()
    setPanelContext(null)
    expect(pill()).toBeNull()
  })

  it('claims three opaque strings and never what the pill reads', () => {
    expect(panelContextIntent(shown)).toEqual({ appId, viewId: 'view-1', revision: 'revision-one-000' })
  })

  it('stays dismissed for the draft across pages, items and rooms, until the draft is sent', () => {
    dismissPanelContext(draft)
    expect(pill()).toBeNull()
    setPanelContext({ ...shown, revision: 'revision-two-000', label: 'Trang khác' })
    expect(pill()).toBeNull()
    setPanelContext(null)
    setPanelContext(shown)
    expect(pill()).toBeNull()
    // Another chat's draft, or another account's in the same room, was never dismissed.
    expect(pill({ draft: panelContextDraft(owner, '!another:test') })).toBe(shown)
    expect(pill({ draft: panelContextDraft('@second:test', roomId) })).toBe(shown)

    forgetPanelContextDismissal(draft)
    expect(pill()).toBe(shown)
  })

  it('uses the agreed words', () => {
    expect(panelContextCopy('vi').viewing('Báo cáo')).toBe('Đang xem: Báo cáo')
    expect(panelContextCopy('vi').dismiss).toBe('Không gửi kèm trang này')
    expect(panelContextCopy('en').viewing('Reports')).toBe('Viewing: Reports')
    expect(panelContextCopy('ja').dismiss).toBe("Don't include this page")
  })
})
