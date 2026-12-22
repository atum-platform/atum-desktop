/**
 * Real-Electron C4B-1 integration proof entry (run by scripts/verify-c4b1-electron.mjs).
 *
 * Uses actual Electron 44.12.2, actual bundled sandboxed preloads (`matrix-ui-preload.js`,
 * `matrix-sdk-preload.js`, `matrix-security-sheet-preload.js`), actual `matrix-sdk.js`
 * (matrix-js-sdk + Rust Crypto WASM), actual `matrix-security-sheet.html/js`, actual
 * `MatrixDisplayPortBroker`, `MatrixSecuritySheetController`, `ipc-policy`,
 * `company-room-dispatch`, `MatrixRosterSnapshotCache`, production CSP, and custom
 * `atum-matrix://` origins against a local loopback synthetic Matrix CS API server in a
 * disposable profile. Never touches production profiles, Keychain, or paid endpoints.
 */
import { createHash, randomBytes } from 'node:crypto'
import { chmodSync, mkdirSync, readFileSync } from 'node:fs'
import http from 'node:http'
import path from 'node:path'

import { app, BrowserWindow, ipcMain, protocol, session } from 'electron'

import { projectAssistantRooms } from '../electron/matrix/assistant-policy'
import { matrixWindowCsp } from '../electron/matrix/call-permissions'
import { CompanyConversationConfirmations } from '../electron/matrix/company-conversation-confirmations'
import { createRoomCommandGuard } from '../electron/matrix/company-room-dispatch'
import { CompanyChannelConfirmations } from '../electron/matrix/company-room-guard'
import { MatrixDisplayPortBroker } from '../electron/matrix/display-port-broker'
import { parseMatrixCommand, requireMatrixCaller } from '../electron/matrix/ipc-policy'
import {
  buildMatrixDisplayDecision,
  buildMatrixUiControlState,
  controlFactsToMainSnapshot
} from '../electron/matrix/main-display-projection'
import { MatrixRosterSnapshotCache } from '../electron/matrix/roster-snapshot-cache'
import { MatrixSdkHost } from '../electron/matrix/sdk-host'
import { MatrixSecuritySheetController } from '../electron/matrix/security-sheet'
import { MATRIX_CHANNELS as channel, type MatrixIdentity, type MatrixMessage, type MatrixRoom, type MatrixSdkConfiguration, type MatrixSnapshot } from '../shared/matrix'
import { MATRIX_ASSISTANT_ROOM_TYPE } from '../shared/matrix-assistant-room'
import {
  MATRIX_COMPANY_CHANNEL_BINDING,
  MATRIX_COMPANY_CHANNEL_ROOM_VERSION,
  MATRIX_COMPANY_CHANNEL_TYPE
} from '../shared/matrix-company-channel-room'
import {
  isAdmittedOrdinaryPersonalRoom,
  isMatrixMainControlFacts,
  MATRIX_SDK_URL,
  MATRIX_UI_URL,
  type MatrixAppBotControlCandidate,
  type MatrixDisplayDecision,
  type MatrixUiControlState
} from '../shared/matrix-display-port'
import type { MatrixApprovalNumbers, MatrixApprovalView, MatrixVerification } from '../shared/matrix-security'
import { sanitizeMatrixSnapshotForUi } from '../shared/matrix-security-sheet'

app.on('window-all-closed', () => {})

protocol.registerSchemesAsPrivileged([
  { scheme: 'atum-matrix', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } }
])

const SENTINEL_ACCESS_TOKEN = 'syt_sentinel_access_token_never_ui'
const SENTINEL_STORAGE_KEY = Buffer.from('0123456789abcdef0123456789abcdef').toString('base64')
const SENTINEL_RECOVERY_KEY = 'EsTc SENT INEL KEY9 1111 2222 3333 4444 5555 6666'
const SENTINEL_SAS_DECIMALS: MatrixApprovalNumbers = [4821, 7392, 6104]
const SENTINEL_SAS_CHOICE_A: MatrixApprovalNumbers = [4821, 1111, 2222]
const SENTINEL_SAS_CHOICE_B: MatrixApprovalNumbers = [4821, 8888, 9999]
const ALL_SENTINELS = [
  SENTINEL_ACCESS_TOKEN,
  SENTINEL_STORAGE_KEY,
  SENTINEL_RECOVERY_KEY,
  '4821',
  '7392',
  '6104'
]

function arg(name: string): string {
  const value = process.argv.find(item => item.startsWith(`${name}=`))?.slice(name.length + 1)

  if (!value) {
    throw new Error(`missing_arg_${name}`)
  }

  return value
}

function privateDir(dir: string): string {
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  chmodSync(dir, 0o700)

  return dir
}

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms))
}

async function waitFor<T>(predicate: () => T | Promise<T>, label: string, timeoutMs = 20_000): Promise<NonNullable<T>> {
  const deadline = Date.now() + timeoutMs

  while (Date.now() < deadline) {
    const value = await predicate()

    if (value) {
      return value as NonNullable<T>
    }

    await sleep(40)
  }

  throw new Error(`timeout:${label}`)
}

function partitionFor(identity: MatrixIdentity): string {
  return `persist:matrix-sdk-${createHash('sha256').update(JSON.stringify(identity)).digest('hex')}`
}

/**
 * Lightweight local loopback Matrix Client-Server API stub driving real `matrix-js-sdk`
 * + Rust Crypto WASM in the hidden SDK window without external network dependencies.
 */
class LocalMatrixServer {
  private server: http.Server
  baseUrl = ''
  syncCount = 0
  sentEvents: Array<{ roomId: string; txnId: string; content: Record<string, unknown> }> = []
  private nextBatch = 1
  private roomsByUser = new Map<string, Map<string, {
    name: string
    membership: 'join' | 'invite'
    roomType?: string
    otherUser: string
    companyChannelClaim?: { companyId: string; channelId: string }
    companyConversationClaim?: { companyId: string; conversationId: string }
    events: Array<Record<string, unknown>>
    olderEvents: Array<Record<string, unknown>>
    typing: string[]
    readReceipts: Record<string, string[]>
  }>>()
  private pendingSyncDeltas = new Map<string, Array<{
    roomId: string
    events?: Array<Record<string, unknown>>
    typing?: string[]
    receipts?: Record<string, Record<string, Record<string, { ts: number }>>>
    leave?: boolean
  }>>()

  constructor() {
    this.server = http.createServer((req, res) => this.handle(req, res))
  }

  async start(): Promise<void> {
    await new Promise<void>(resolve => this.server.listen(0, '127.0.0.1', () => resolve()))
    const address = this.server.address()

    if (!address || typeof address === 'string') {
      throw new Error('matrix_stub_listen_failed')
    }

    this.baseUrl = `http://127.0.0.1:${address.port}`
  }

  async stop(): Promise<void> {
    this.server.closeAllConnections()
    await Promise.race([
      new Promise<void>(resolve => this.server.close(() => resolve())),
      sleep(500)
    ])
  }

  reset(): void {
    this.roomsByUser.clear()
    this.pendingSyncDeltas.clear()
    this.sentEvents.length = 0
  }

  seedUserRoom(
    userId: string,
    roomId: string,
    spec: {
      name: string
      membership?: 'join' | 'invite'
      roomType?: string
      companyChannelClaim?: { companyId: string; channelId: string }
      companyConversationClaim?: { companyId: string; conversationId: string }
      messages: Array<{ id: string; sender: string; body: string; ts: number }>
      olderMessages?: Array<{ id: string; sender: string; body: string; ts: number }>
      otherUser?: string
    }
  ): void {
    let map = this.roomsByUser.get(userId)

    if (!map) {
      map = new Map()
      this.roomsByUser.set(userId, map)
    }

    const toEvent = (m: { id: string; sender: string; body: string; ts: number }) => ({
      type: 'm.room.message',
      event_id: m.id,
      sender: m.sender,
      origin_server_ts: m.ts,
      content: { msgtype: 'm.text', body: m.body }
    })

    map.set(roomId, {
      name: spec.name,
      membership: spec.membership ?? 'join',
      roomType: spec.roomType,
      otherUser: spec.otherUser ?? '@peer:proof.test',
      companyChannelClaim: spec.companyChannelClaim,
      companyConversationClaim: spec.companyConversationClaim,
      events: spec.messages.map(toEvent),
      olderEvents: (spec.olderMessages ?? []).map(toEvent),
      typing: [],
      readReceipts: {}
    })
  }

  pushRoomEvent(userId: string, roomId: string, event: Record<string, unknown>): void {
    const room = this.roomsByUser.get(userId)?.get(roomId)

    if (room) {
      room.events.push(event)
    }

    const list = this.pendingSyncDeltas.get(userId) ?? []
    list.push({ roomId, events: [event] })
    this.pendingSyncDeltas.set(userId, list)
  }

  pushTyping(userId: string, roomId: string, users: string[]): void {
    const list = this.pendingSyncDeltas.get(userId) ?? []
    list.push({ roomId, typing: users })
    this.pendingSyncDeltas.set(userId, list)
  }

  pushReceipt(userId: string, roomId: string, eventId: string, reader: string): void {
    const list = this.pendingSyncDeltas.get(userId) ?? []
    list.push({
      roomId,
      receipts: { [eventId]: { 'm.read': { [reader]: { ts: Date.now() } } } }
    })
    this.pendingSyncDeltas.set(userId, list)
  }

  pushLeave(userId: string, roomId: string): void {
    this.roomsByUser.get(userId)?.delete(roomId)
    const list = this.pendingSyncDeltas.get(userId) ?? []
    list.push({ roomId, leave: true })
    this.pendingSyncDeltas.set(userId, list)
  }

  private userFromAuth(req: http.IncomingMessage): string {
    const auth = req.headers.authorization ?? ''

    if (auth.includes('token_account_b')) {
      return '@bob-b:proof.test'
    }

    return '@alice-a:proof.test'
  }

  private readBody(req: http.IncomingMessage): Promise<string> {
    return new Promise(resolve => {
      const chunks: Buffer[] = []
      req.on('data', chunk => chunks.push(chunk))
      req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    })
  }

  private async handle(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    const url = new URL(req.url ?? '/', this.baseUrl)
    const pathname = url.pathname
    const method = req.method ?? 'GET'
    const userId = this.userFromAuth(req)
    const bodyText = method === 'GET' || method === 'HEAD' ? '' : await this.readBody(req)

    const json = (status: number, payload: unknown) => {
      res.writeHead(status, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' })
      res.end(JSON.stringify(payload))
    }

    if (method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Headers': 'Authorization, Content-Type',
        'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS'
      })
      res.end()

      return
    }

    if (pathname === '/_matrix/client/versions') {
      return json(200, { versions: ['v1.11'], unstable_features: {} })
    }

    if (pathname.endsWith('/capabilities')) {
      return json(200, { capabilities: {} })
    }

    if (pathname.endsWith('/account/whoami')) {
      return json(200, { user_id: userId, device_id: userId.includes('bob-b') ? 'DEV_B' : 'DEV_A' })
    }

    if (pathname.includes('/pushrules')) {
      return json(200, { global: { content: [], override: [], room: [], sender: [], underride: [] } })
    }

    if (pathname.includes('/filter') && method === 'POST') {
      return json(200, { filter_id: 'f1' })
    }

    if (pathname.endsWith('/keys/upload')) {
      return json(200, { one_time_key_counts: { signed_curve25519: 50 } })
    }

    if (pathname.endsWith('/keys/query')) {
      return json(200, { device_keys: {}, master_keys: {}, self_signing_keys: {}, user_signing_keys: {} })
    }

    if (pathname.endsWith('/keys/claim')) {
      return json(200, { one_time_keys: {} })
    }

    if (pathname.endsWith('/room_keys/version')) {
      return json(404, { errcode: 'M_NOT_FOUND', error: 'No backup' })
    }

    if (pathname.includes('/devices')) {
      return json(200, { devices: [] })
    }

    if (pathname.includes('/profile/')) {
      return json(200, { displayname: userId.includes('bob-b') ? 'Bob B' : 'Alice A' })
    }

    if (pathname.includes('/account_data')) {
      return json(method === 'PUT' ? 200 : 404, method === 'PUT' ? {} : { errcode: 'M_NOT_FOUND' })
    }

    if (pathname.includes('/joined_members')) {
      const match = pathname.match(/\/rooms\/([^/]+)\/joined_members/)
      const roomId = match ? decodeURIComponent(match[1]!) : ''
      const room = this.roomsByUser.get(userId)?.get(roomId)

      return json(200, {
        joined: room
          ? { [userId]: { display_name: 'Owner' }, '@peer:proof.test': { display_name: 'Peer' } }
          : {}
      })
    }

    const msgMatch = pathname.match(/\/rooms\/([^/]+)\/messages$/)

    if (msgMatch && method === 'GET') {
      const roomId = decodeURIComponent(msgMatch[1]!)
      const room = this.roomsByUser.get(userId)?.get(roomId)
      const from = url.searchParams.get('from') ?? ''

      if (room && from === 'prev_tok_1' && room.olderEvents.length > 0) {
        return json(200, {
          start: 'prev_tok_1',
          end: '',
          chunk: [...room.olderEvents].reverse()
        })
      }

      return json(200, { start: from, end: '', chunk: [] })
    }

    const sendMatch = pathname.match(/\/rooms\/([^/]+)\/send\/([^/]+)\/([^/]+)$/)

    if (sendMatch && method === 'PUT') {
      const roomId = decodeURIComponent(sendMatch[1]!)
      const txnId = decodeURIComponent(sendMatch[3]!)
      const content = bodyText ? (JSON.parse(bodyText) as Record<string, unknown>) : {}
      const eventId = `$sent_${Date.now()}_${this.sentEvents.length}`
      this.sentEvents.push({ roomId, txnId, content })
      this.pushRoomEvent(userId, roomId, {
        type: 'm.room.message',
        event_id: eventId,
        sender: userId,
        origin_server_ts: Date.now(),
        content,
        unsigned: { transaction_id: txnId }
      })

      return json(200, { event_id: eventId })
    }

    if (pathname.includes('/members')) {
      return json(200, { chunk: [] })
    }

    if (pathname.endsWith('/sync')) {
      this.syncCount += 1
      const since = url.searchParams.get('since')
      const batch = `b_${++this.nextBatch}`

      if (!since) {
        const userRooms = this.roomsByUser.get(userId) ?? new Map()
        const join: Record<string, unknown> = {}
        const invite: Record<string, unknown> = {}

        for (const [roomId, room] of userRooms) {
          const createContent: Record<string, unknown> = {
            creator: userId,
            room_version: MATRIX_COMPANY_CHANNEL_ROOM_VERSION
          }

          if (room.roomType) {
            createContent.type = room.roomType
          }

          if (room.companyChannelClaim) {
            createContent[MATRIX_COMPANY_CHANNEL_BINDING] = room.companyChannelClaim
          }

          if (room.companyConversationClaim) {
            createContent['io.atum.company_conversation'] = room.companyConversationClaim
          }

          const stateEvents = [
            ...(roomId === '!upgrade:proof.test' ? [{
              type: 'm.room.encryption', state_key: '', sender: userId, event_id: '$enc', origin_server_ts: 5,
              content: { algorithm: 'm.megolm.v1.aes-sha2' }
            }] : []),
            { type: 'm.room.create', state_key: '', sender: userId, event_id: `$c_${roomId}`, origin_server_ts: 1, content: createContent },
            { type: 'm.room.name', state_key: '', sender: userId, event_id: `$n_${roomId}`, origin_server_ts: 2, content: { name: room.name } },
            { type: 'm.room.member', state_key: userId, sender: userId, event_id: `$m1_${roomId}`, origin_server_ts: 3, content: { membership: room.membership, displayname: 'Owner' } },
            { type: 'm.room.member', state_key: room.otherUser, sender: room.otherUser, event_id: `$m2_${roomId}`, origin_server_ts: 4, content: { membership: 'join', displayname: 'Peer' } }
          ]

          if (room.membership === 'invite') {
            invite[roomId] = { invite_state: { events: stateEvents } }
          } else {
            join[roomId] = {
              state: { events: stateEvents },
              timeline: {
                events: room.events,
                limited: room.olderEvents.length > 0,
                prev_batch: room.olderEvents.length > 0 ? 'prev_tok_1' : ''
              },
              ephemeral: { events: [] },
              account_data: { events: [] },
              unread_notifications: { notification_count: 0, highlight_count: 0 }
            }
          }
        }

        return json(200, {
          next_batch: batch,
          rooms: { join, invite, leave: {} },
          account_data: { events: [] },
          to_device: { events: [] },
          device_one_time_keys_count: { signed_curve25519: 50 }
        })
      }

      // Incremental sync: deliver queued deltas or wait briefly to avoid tight spin.
      const queued = this.pendingSyncDeltas.get(userId)

      if (queued && queued.length > 0) {
        this.pendingSyncDeltas.set(userId, [])
        const join: Record<string, { timeline: { events: Array<Record<string, unknown>> }; ephemeral: { events: Array<Record<string, unknown>> } }> = {}
        const leave: Record<string, { timeline: { events: Array<Record<string, unknown>> } }> = {}

        for (const item of queued) {
          if (item.leave) {
            leave[item.roomId] = {
              timeline: {
                events: [
                  {
                    type: 'm.room.member',
                    state_key: userId,
                    sender: userId,
                    event_id: `$leave_${Date.now()}_${this.nextBatch}`,
                    origin_server_ts: Date.now(),
                    content: { membership: 'leave' }
                  }
                ]
              }
            }
            continue
          }

          const entry = (join[item.roomId] ??= { timeline: { events: [] }, ephemeral: { events: [] } })

          if (item.events) {
            entry.timeline.events.push(...item.events)
          }

          if (item.typing) {
            entry.ephemeral.events.push({ type: 'm.typing', content: { user_ids: item.typing } })
          }

          if (item.receipts) {
            entry.ephemeral.events.push({ type: 'm.receipt', content: item.receipts })
          }
        }

        return json(200, {
          next_batch: batch,
          rooms: { join, invite: {}, leave },
          account_data: { events: [] },
          to_device: { events: [] },
          device_one_time_keys_count: { signed_curve25519: 50 }
        })
      }

      await sleep(120)

      return json(200, {
        next_batch: batch,
        rooms: { join: {}, invite: {}, leave: {} },
        account_data: { events: [] },
        to_device: { events: [] },
        device_one_time_keys_count: { signed_curve25519: 50 }
      })
    }

    return json(200, {})
  }
}

interface ProofCounters {
  mints: number
  activations: number
  revocations: number
  duplicateReadyCoalesced: number
  deniedControlMessages: number
  deniedPrivilegedCommands: number
  mainHumanTimelineArraysRelayed: number
  sentinelLeaks: number
  directDisplayFramesReceived: number
  directEphemeralFramesReceived: number
  directPaginateSucceeded: number
  directResyncsSent: number
  securitySheetFlowsCompleted: number
  priorDecrypted: number
  gapsRecovered: number
  directDenials: number
  profilesVerified: number
}

function setStage(name: string): void {
  if (typeof process.send === 'function') {
    process.send({ type: 'c4b1-electron-proof-stage', stage: name })
  }
}

async function runProfile(
  profileName: 'fresh' | 'upgraded',
  workspace: string,
  assetsDir: string,
  server: LocalMatrixServer,
  counters: ProofCounters,
  checks: string[]
): Promise<void> {
  server.reset()
  const accountA: MatrixIdentity = {
    userId: '@alice-a:proof.test',
    deviceId: profileName === 'fresh' ? 'DEV_A' : 'DEV_A_UPGRADED'
  }
  const accountB: MatrixIdentity = {
    userId: '@bob-b:proof.test',
    deviceId: profileName === 'fresh' ? 'DEV_B' : 'DEV_B_UPGRADED'
  }

  const companyId = '00000000-0000-4000-8000-a00000000001'
  const confirmedChannelId = '00000000-0000-4000-8000-a00000000011'
  const spoofChannelId = '00000000-0000-4000-8000-a00000000099'
  const personalRoomId = `!personal-${profileName}:proof.test`
  const companyRoomId = `!company-${profileName}:proof.test`
  const spoofCompanyRoomId = `!spoof-${profileName}:proof.test`
  const assistantMainRoomId = `!assistant-main-${profileName}:proof.test`
  const hiddenInviteRoomId = `!assistant-invite-${profileName}:proof.test`
  const accountBRoomId = `!bob-personal-${profileName}:proof.test`

  server.seedUserRoom(accountA.userId, personalRoomId, {
    name: 'Personal Chat',
    messages: [
      { id: '$p1', sender: '@peer:proof.test', body: 'Hello direct port', ts: 1000 },
      { id: '$p2', sender: accountA.userId, body: 'Replying directly', ts: 2000 }
    ],
    olderMessages: [{ id: '$p0', sender: '@peer:proof.test', body: 'Older paginated history', ts: 500 }]
  })

  server.seedUserRoom(accountA.userId, companyRoomId, {
    name: 'Company General',
    roomType: MATRIX_COMPANY_CHANNEL_TYPE,
    companyChannelClaim: { companyId, channelId: confirmedChannelId },
    messages: [{ id: '$c1', sender: '@peer:proof.test', body: 'Company update', ts: 1500 }]
  })

  server.seedUserRoom(accountA.userId, spoofCompanyRoomId, {
    name: 'Spoofed Company Channel',
    roomType: MATRIX_COMPANY_CHANNEL_TYPE,
    companyChannelClaim: { companyId, channelId: spoofChannelId },
    messages: [{ id: '$s1', sender: '@peer:proof.test', body: 'Spoof message', ts: 1600 }]
  })

  server.seedUserRoom(accountA.userId, assistantMainRoomId, {
    name: 'Atum Assistant',
    membership: 'join',
    roomType: MATRIX_ASSISTANT_ROOM_TYPE,
    otherUser: '@assistant:proof.test',
    messages: [{ id: '$a1', sender: '@assistant:proof.test', body: 'Assistant ready', ts: 1700 }]
  })

  server.seedUserRoom(accountA.userId, hiddenInviteRoomId, {
    name: 'Hidden Assistant Invite',
    membership: 'invite',
    roomType: MATRIX_ASSISTANT_ROOM_TYPE,
    otherUser: '@assistant:proof.test',
    messages: []
  })

  server.seedUserRoom(accountB.userId, accountBRoomId, {
    name: 'Bob Room',
    messages: [{ id: '$b1', sender: '@peer:proof.test', body: 'Account B timeline', ts: 3000 }]
  })

  // Main-owned state for this proof profile.
  let closing = false
  let operationBusy = false
  let domainRevoked = false
  let companyDirectoryAvailable = true
  let currentIdentity: MatrixIdentity | null = accountA
  let currentAccessToken = SENTINEL_ACCESS_TOKEN
  let uiWindow: BrowserWindow | undefined
  let humanWindow: BrowserWindow | undefined
  let humanQueue: MatrixSdkHost | undefined
  let humanHostRef: object | undefined
  let appHostWindow: BrowserWindow | undefined
  let authorityRevision = 0
  let selectionRevision = 0
  let decisionRevision = 0
  let unprojectedRooms: MatrixRoom[] = []
  let appBotCandidates: MatrixAppBotControlCandidate[] = []
  const appBotEvidence = new Map<string, NonNullable<MatrixMessage['appBot']>>()
  let lastControlState: MatrixUiControlState | null = null
  let lastDecision: MatrixDisplayDecision | null = null
  let keptKeyWritten = false
  let approvalState: MatrixApprovalView = {
    role: 'approve',
    state: 'compare',
    since: Date.now(),
    deviceName: 'Mac mini proof',
    choices: [SENTINEL_SAS_CHOICE_A, SENTINEL_SAS_DECIMALS, SENTINEL_SAS_CHOICE_B]
  }
  const liveVerification: MatrixVerification = {
    id: 'verify-proof-1',
    userId: '@peer:proof.test',
    deviceId: 'PEER_DEV',
    incoming: true,
    state: 'compare',
    decimals: SENTINEL_SAS_DECIMALS,
    emoji: [['🐶', 'Dog'], ['🐱', 'Cat'], ['🦁', 'Lion'], ['🐎', 'Horse'], ['🦄', 'Unicorn'], ['🐷', 'Pig'], ['🐘', 'Elephant']]
  }

  let state: MatrixSnapshot = {
    state: 'connecting',
    identity: accountA,
    rooms: [],
    roomId: null,
    messages: [],
    error: null,
    security: {
      recovery: 'idle',
      storage: 'present',
      kept: true,
      custody: 'device',
      verification: liveVerification,
      approval: approvalState
    }
  }

  // Disk-backed roster cache for Bucket 4 eviction verification.
  const cacheMap = new Map<string, string>()
  const rosterCache = new MatrixRosterSnapshotCache(
    {
      getItem: k => cacheMap.get(k) ?? null,
      setItem: (k, v) => cacheMap.set(k, v),
      removeItem: k => cacheMap.delete(k)
    },
    0
  )

  const channelConfirmations = new CompanyChannelConfirmations({
    read: async cid => {
      if (!companyDirectoryAvailable || domainRevoked) {
        throw new Error('matrix_company_unavailable')
      }

      return cid === companyId
        ? {
            channels: [
              {
                channel: {
                  id: confirmedChannelId,
                  slug: 'general',
                  name: 'Company General',
                  visibility: 'public'
                },
                room: {
                  state: 'ready',
                  roomId: companyRoomId
                }
              }
            ]
          }
        : { channels: [] }
    },
    changed: () => emitControlAndDecision()
  })
  channelConfirmations.activate({ accountKey: accountA.userId, generation: 1 })

  const conversationConfirmations = new CompanyConversationConfirmations({
    read: async () => ({ conversations: [] }),
    changed: () => emitControlAndDecision()
  })
  conversationConfirmations.activate({ accountKey: accountA.userId, generation: 1 })

  const guardRoomCommand = createRoomCommandGuard({
    rooms: () => state.rooms,
    directory: async cid => {
      if (!companyDirectoryAvailable || domainRevoked) {
        throw new Error('matrix_company_unavailable')
      }

      return cid === companyId
        ? {
            channels: [
              {
                channel: {
                  id: confirmedChannelId,
                  slug: 'general',
                  name: 'Company General',
                  visibility: 'public'
                },
                room: {
                  state: 'ready',
                  roomId: companyRoomId
                }
              }
            ]
          }
        : { channels: [] }
    },
    confirmsConversation: room => conversationConfirmations.confirms(room)
  })

  const scanForSentinels = (payload: unknown) => {
    const text = JSON.stringify(payload)

    for (const secret of ALL_SENTINELS) {
      if (text.includes(secret)) {
        counters.sentinelLeaks += 1
      }
    }
  }

  const projectState = (): MatrixSnapshot => {
    const assistantProjected = projectAssistantRooms(
      domainRevoked || !currentIdentity ? [] : state.rooms,
      domainRevoked || !currentIdentity ? null : state.roomId,
      { userId: '@assistant:proof.test', deviceId: 'ASST' },
      [{ principal: 'assistant', userId: '@assistant:proof.test', deviceId: 'ASST', isDefault: true, ready: true }],
      currentIdentity?.userId
    )
    const withAssistant: MatrixSnapshot = {
      ...state,
      rooms: assistantProjected.rooms,
      roomId: assistantProjected.roomId,
      messages: []
    }

    return conversationConfirmations.project(channelConfirmations.project(withAssistant))
  }

  const broker = new MatrixDisplayPortBroker({
    handshakeTimeoutMs: 4_000,
    teardownTimeoutMs: 600,
    canMint: () => Boolean(!closing && !domainRevoked && currentIdentity && uiWindow && !uiWindow.isDestroyed() && humanWindow && !humanWindow.isDestroyed() && humanHostRef),
    currentHumanHost: () => (humanWindow && !humanWindow.isDestroyed() && humanHostRef ? { ref: humanHostRef, webContents: humanWindow.webContents } : undefined),
    currentUiContents: () => (uiWindow && !uiWindow.isDestroyed() ? uiWindow.webContents : undefined),
    onPairActive: () => emitControlAndDecision(),
    onPairInvalidated: () => {
      lastDecision = null
      if (lastControlState) {
        lastControlState = { ...lastControlState, displayGeneration: null, personalPaginateRoomId: null }
      }
    },
    onUnresponsivePeer: (role, contents) => {
      if (role === 'sdk' && !contents.isDestroyed()) {
        contents.forcefullyCrashRenderer()
      }
    }
  })

  function emitControlAndDecision(): void {
    const clearChat = Boolean(!currentIdentity || domainRevoked || state.state === 'signed_out')
    const projected = projectState()
    const activeGen = clearChat ? null : broker.activeGeneration()
    const scopeKey = currentIdentity ? `${currentIdentity.userId}:${currentIdentity.deviceId}:${domainRevoked ? 'revoked' : 'ok'}` : 'signed_out'
    const rev = ++decisionRevision
    const selectedRoom = projected.roomId ? projected.rooms.find(r => r.id === projected.roomId) : undefined
    const personalPaginateRoomId =
      !clearChat && projected.state === 'ready' && projected.roomId && isAdmittedOrdinaryPersonalRoom(selectedRoom)
        ? projected.roomId
        : null

    const control = buildMatrixUiControlState({
      snapshot: projected,
      cachedRoster: rosterCache.view(projected, { revoked: domainRevoked }),
      displayGeneration: activeGen,
      scopeKey,
      decisionRevision: rev,
      selectionRevision,
      clearChat,
      personalPaginateRoomId
    })

    // Sentinel scan every normal UI outbound control state!
    scanForSentinels(control)

    if (Object.hasOwn(control.host, 'messages')) {
      counters.mainHumanTimelineArraysRelayed += 1
    }

    lastControlState = control

    if (uiWindow && !uiWindow.isDestroyed()) {
      uiWindow.webContents.send(channel.uiDisplayControlState, control)
    }

    if (activeGen && humanWindow && !humanWindow.isDestroyed()) {
      const decision = buildMatrixDisplayDecision({
        generation: activeGen,
        scopeKey,
        decisionRevision: rev,
        selectionRevision,
        rawRooms: unprojectedRooms,
        authorityRevision,
        projectedSnapshot: projected,
        clearDisplay: clearChat,
        appBotEvidence
      })
      lastDecision = decision
      humanWindow.webContents.send(channel.sdkDisplayDecision, decision)
    }
  }

  const securitySheet = new MatrixSecuritySheetController({
    assetsDir,
    ipcMain,
    parentWindow: () => (uiWindow && !uiWindow.isDestroyed() ? uiWindow : null),
    currentOwner: () => currentIdentity,
    isClosing: () => closing,
    isReady: () => state.state === 'ready',
    locale: () => 'en',
    keptRecoveryKey: () => ({ key: SENTINEL_RECOVERY_KEY, custody: 'device' }),
    markRecoveryWritten: () => {
      keptKeyWritten = true
      if (state.security) {
        const { custody: _c, ...rest } = state.security
        state = { ...state, security: rest }
      }
    },
    sdkCommand: async (_owner, cmd) => {
      if (cmd.kind === 'recoveryCreateKey') {
        return { id: 'created-1', key: SENTINEL_RECOVERY_KEY }
      }

      return null
    },
    liveVerification: () => ({ verification: liveVerification, peerLabel: 'Peer' }),
    liveApproval: () => approvalState,
    isKeyStale: () => false,
    approval: {
      accept: async () => {
        approvalState = { ...approvalState, state: 'compare' }
      },
      pick: async index => {
        approvalState = { ...approvalState, state: index === 1 ? 'done' : 'mismatch' }

        return index === 1 ? undefined : 'OTHER_DEV'
      },
      confirm: async () => {},
      decline: async () => 'OTHER_DEV',
      signOutDevice: async () => {},
      retry: async () => {},
      dismiss: () => {}
    },
    onStateChanged: () => emitControlAndDecision()
  })
  securitySheet.registerIpc()

  const registerProtocol = async (sess: Electron.Session, host: 'ui' | 'sdk') => {
    if (await sess.protocol.isProtocolHandled('atum-matrix')) {
      return
    }

    sess.protocol.handle('atum-matrix', async request => {
      const parsed = new URL(request.url)

      if (parsed.host !== host) {
        return new Response(null, { status: 403 })
      }

      const rel = decodeURIComponent(parsed.pathname).replace(/^\//, '')
      setStage(`${profileName}:proto:${host}:${rel}`)
      const target = path.resolve(assetsDir, rel)

      if (!target.startsWith(`${path.resolve(assetsDir)}${path.sep}`)) {
        return new Response(null, { status: 404 })
      }

      let bytes: Buffer

      try {
        bytes = readFileSync(target)
      } catch {
        return new Response(null, { status: 404 })
      }

      const headers = new Headers()
      headers.set('Content-Security-Policy', matrixWindowCsp(host, new URL(server.baseUrl).origin, []))

      if (target.endsWith('.html')) {
        headers.set('Content-Type', 'text/html; charset=utf-8')
      } else if (target.endsWith('.js') || target.endsWith('.mjs')) {
        headers.set('Content-Type', 'text/javascript; charset=utf-8')
      } else if (target.endsWith('.wasm')) {
        headers.set('Content-Type', 'application/wasm')
      } else if (target.endsWith('.css')) {
        headers.set('Content-Type', 'text/css; charset=utf-8')
      }

      return new Response(new Uint8Array(bytes), { status: 200, headers })
    })
  }

  // Register main IPC handlers (same boundary rules as main.ts).
  const handlers: string[] = []
  const listeners: Array<[string, (...args: unknown[]) => void]> = []
  const handle = (name: string, fn: (event: Electron.IpcMainInvokeEvent, ...args: unknown[]) => unknown) => {
    handlers.push(name)
    ipcMain.handle(name, fn)
  }
  const on = (name: string, fn: (...args: unknown[]) => void) => {
    listeners.push([name, fn])
    ipcMain.on(name, fn)
  }

  const requireHuman = (event: Electron.IpcMainInvokeEvent | Electron.IpcMainEvent) => {
    if (!humanWindow || humanWindow.isDestroyed() || !humanHostRef) {
      throw new Error('matrix_ipc_denied')
    }

    requireMatrixCaller(event, humanWindow.webContents, MATRIX_SDK_URL)

    return humanHostRef
  }

  handle(channel.sdkConfig, event => {
    requireHuman(event)

    if (!currentIdentity) {
      throw new Error('matrix_not_ready')
    }

    const config: MatrixSdkConfiguration = {
      baseUrl: server.baseUrl,
      userId: currentIdentity.userId,
      deviceId: currentIdentity.deviceId,
      accessToken: currentAccessToken,
      storageKey: SENTINEL_STORAGE_KEY,
      threadSupport: true,
      lazyLoadMembers: true
    }

    return config
  })

  handle(channel.sdkRefresh, event => {
    requireHuman(event)

    return { ok: false, reauthenticate: false }
  })

  on(channel.sdkSnapshot, (event: unknown) => {
    // Human sdkSnapshot MUST NOT be emitted or relayed! Non-human/app hosts may still emit on this channel (§3.5.4).
    const sender = (event as Electron.IpcMainEvent | undefined)?.sender

    if (humanWindow && !humanWindow.isDestroyed() && sender === humanWindow.webContents) {
      counters.mainHumanTimelineArraysRelayed += 1
    }
  })
  on(channel.sdkSnapshotUpdate, (event: unknown) => {
    const sender = (event as Electron.IpcMainEvent | undefined)?.sender

    if (humanWindow && !humanWindow.isDestroyed() && sender === humanWindow.webContents) {
      counters.mainHumanTimelineArraysRelayed += 1
    }
  })

  on(channel.sdkControlFacts, (event: unknown, facts: unknown) => {
    try {
      requireHuman(event as Electron.IpcMainEvent)

      if (!isMatrixMainControlFacts(facts)) {
        if (facts && typeof facts === 'object' && Object.hasOwn(facts, 'messages')) {
          counters.mainHumanTimelineArraysRelayed += 1
        }

        return
      }

      authorityRevision = facts.authorityRevision
      selectionRevision = facts.selectionRevision
      unprojectedRooms = facts.rooms as MatrixRoom[]
      appBotCandidates = facts.appBotCandidates ?? []
      const mainSnap = controlFactsToMainSnapshot(facts)

      if (mainSnap.departedRoomIds?.length && currentIdentity) {
        rosterCache.evictRooms(mainSnap.departedRoomIds, {
          identity: currentIdentity,
          homeserver: server.baseUrl
        })
      }

      state = {
        ...state,
        ...mainSnap,
        messages: [],
        security: state.security
      }
      emitControlAndDecision()
      broker.tryMint()
    } catch {
      counters.deniedControlMessages += 1
    }
  })

  on(channel.sdkResult, (event: unknown, id: unknown, ok: unknown, value: unknown) => {
    try {
      requireHuman(event as Electron.IpcMainEvent)
      humanQueue?.result(typeof id === 'string' ? id : '', ok === true, value)
    } catch {
      counters.deniedControlMessages += 1
    }
  })
  on(channel.sdkInvocation, () => {})
  on(channel.sdkNotification, () => {})
  on(channel.sdkGoogleFence, () => {})
  on(channel.sdkUndecryptable, () => {})
  on(channel.sdkSendDiagnostic, () => {})

  handle(channel.uiDisplayChallenge, event => broker.handleRequestChallenge('ui', event))
  handle(channel.uiDisplayReady, (event, value) => {
    broker.handleReady('ui', event, value)

    return null
  })
  let delayFirstAccept = true
  handle(channel.uiDisplayAccept, async (event, value) => {
    if (delayFirstAccept) {
      delayFirstAccept = false
      // Drop this accept until the real broker has revoked its pending generation.
      await waitFor(() => broker.telemetry.handshakeTimeouts > 0, 'handshake_timeout')
    }
    return broker.handleAccept('ui', event, value)
  })
  on(channel.uiDisplayRevokeAck, (event: unknown, value: unknown) =>
    broker.handleRevokeAck('ui', event as Electron.IpcMainEvent, value)
  )
  handle(channel.uiDisplayControlState, event => {
    requireMatrixCaller(event, uiWindow?.webContents, MATRIX_UI_URL)

    if (!lastControlState) {
      emitControlAndDecision()
    }

    return lastControlState
  })

  handle(channel.sdkDisplayChallenge, event => broker.handleRequestChallenge('sdk', event, requireHuman(event)))
  handle(channel.sdkDisplayReady, (event, value) => {
    broker.handleReady('sdk', event, value, requireHuman(event))

    return null
  })
  handle(channel.sdkDisplayAccept, (event, value) => broker.handleAccept('sdk', event, value, requireHuman(event)))
  let loseSdkAck = false
  on(channel.sdkDisplayRevokeAck, (event: unknown, value: unknown) => {
    if (!loseSdkAck) { broker.handleRevokeAck('sdk', event as Electron.IpcMainEvent, value) }
  })
  handle(channel.sdkDisplayDecision, event => {
    requireHuman(event)

    return lastDecision
  })

  handle(channel.ui, async (event, rawReq: unknown) => {
    requireMatrixCaller(event, uiWindow?.webContents, MATRIX_UI_URL)
    const req = rawReq as Record<string, unknown>

    if (req?.kind === 'securitySheetOpen') {
      return securitySheet.open(req.intent)
    }

    if (req?.kind === 'securitySheetCancel') {
      securitySheet.cancel('ui_cancel')

      return null
    }

    if (req?.kind === 'snapshot') {
      const snap = sanitizeMatrixSnapshotForUi({ ...projectState(), rooms: [], messages: [] })
      scanForSentinels(snap)

      return snap
    }

    if (req?.kind === 'signOut') {
      if (operationBusy) {
        throw new Error('matrix_operation_pending')
      }

      const barrier = broker.revoke('sign_out')
      securitySheet.cancel('sign_out')
      currentIdentity = null
      state = { state: 'signed_out', identity: null, rooms: [], roomId: null, messages: [], error: null }
      emitControlAndDecision()
      await barrier

      return null
    }

    if (req?.kind === 'command') {
      let parsed: ReturnType<typeof parseMatrixCommand>

      try {
        parsed = parseMatrixCommand(req.command)
      } catch {
        counters.deniedPrivilegedCommands += 1
        throw new Error('matrix_command_invalid')
      }

      await guardRoomCommand(parsed.kind, 'roomId' in parsed ? parsed.roomId : undefined)

      if (!humanQueue) {
        throw new Error('matrix_not_ready')
      }

      return humanQueue.command(parsed, 15_000)
    }

    counters.deniedPrivilegedCommands += 1
    throw new Error('matrix_command_invalid')
  })

  const createUiWindow = async () => {
    const uiSession = session.fromPartition(`persist:matrix-ui-proof-${profileName}`)
    await registerProtocol(uiSession, 'ui')
    const win = new BrowserWindow({
      show: false,
      webPreferences: {
        preload: path.join(assetsDir, 'matrix-ui-preload.js'),
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        partition: `persist:matrix-ui-proof-${profileName}`,
        webSecurity: true
      }
    })
    // Fault injection only. The SDK receives a genuine port before the first UI transfer fails.
    const post = win.webContents.postMessage.bind(win.webContents)
    win.webContents.postMessage = (...args) => {
      if (args[0] === channel.uiDisplayPort) {
        win.webContents.postMessage = post
        throw new Error('simulated_ui_transfer_failure')
      }
      post(...args)
    }
    win.webContents.on('did-finish-load', () => {
      if (!win.isDestroyed() && win.webContents.mainFrame?.url === MATRIX_UI_URL) {
        broker.documentLoaded('ui', win.webContents)
      }
    })
    win.webContents.on('did-start-navigation', details => {
      if (details.isMainFrame && !details.isSameDocument) {
        void broker.documentLost('ui', win.webContents, 'ui_navigated', false)
      }
    })
    win.webContents.on('destroyed', () => {
      void broker.documentLost('ui', win.webContents, 'ui_destroyed', true)
    })
    uiWindow = win
    await win.loadURL(MATRIX_UI_URL)

    return win
  }

  const createHumanSdkWindow = async (identity: MatrixIdentity) => {
    setStage(`${profileName}:sdk:proto`)
    const part = partitionFor(identity)
    const sdkSession = session.fromPartition(part)
    await registerProtocol(sdkSession, 'sdk')
    setStage(`${profileName}:sdk:new_win`)
    const win = new BrowserWindow({
      show: false,
      webPreferences: {
        preload: path.join(assetsDir, 'matrix-sdk-preload.js'),
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        partition: part,
        webSecurity: true
      }
    })
    const ref = { identity }
    const queue = new MatrixSdkHost(
      (id, value) => win.webContents.send(channel.sdkCommand, id, value),
      () => {
        if (!win.isDestroyed() && !win.webContents.isCrashed()) {
          win.close()
        }
      }
    )
    humanWindow = win
    humanQueue = queue
    humanHostRef = ref
    win.webContents.on('did-start-loading', () => {
      setStage(`${profileName}:sdk:did-start-loading`)
    })
    win.webContents.on('dom-ready', () => {
      setStage(`${profileName}:sdk:dom-ready`)
    })
    win.webContents.on('did-finish-load', () => {
      setStage(`${profileName}:sdk:did-finish-load`)
      if (!win.isDestroyed() && win.webContents.mainFrame?.url === MATRIX_SDK_URL) {
        broker.documentLoaded('sdk', win.webContents, ref)
      }
    })
    win.webContents.on('did-fail-load', (_e, code, desc) => {
      setStage(`${profileName}:sdk:fail_load:${code}:${desc}`)
    })
    win.webContents.on('render-process-gone', (_e, details) => {
      if (humanWindow === win) {
        humanWindow = undefined
        humanHostRef = undefined
        humanQueue?.close()
        humanQueue = undefined
      }

      void broker.documentLost('sdk', win.webContents, 'sdk_renderer_gone', true)
      setStage(`${profileName}:sdk:gone:${details.reason}`)
    })
    win.webContents.on('destroyed', () => {
      void broker.documentLost('sdk', win.webContents, 'sdk_destroyed', true)
    })
    setStage(`${profileName}:sdk:loading`)
    await win.loadURL(MATRIX_SDK_URL)
    setStage(`${profileName}:sdk:loaded`)

    return { win, queue, ref }
  }

  try {
    const oldRoom = '!upgrade:proof.test'
    let oldEvent: Record<string, unknown> | undefined
    const oldBody = randomBytes(24).toString('hex')
    if (profileName === 'upgraded') {
      setStage('upgraded:seed')
      const partition = partitionFor(accountA)
      await registerProtocol(session.fromPartition(partition), 'sdk')
      const seed = new BrowserWindow({ show: false, webPreferences: {
        sandbox: true, contextIsolation: true, nodeIntegration: false, partition
      } })
      try {
        await seed.loadURL('atum-matrix://sdk/seed.html')
        const args = [accountA, SENTINEL_STORAGE_KEY, oldRoom, oldBody]
        const ciphertext = await seed.webContents.executeJavaScript(`window.seed(...${JSON.stringify(args)})`)
        const content = JSON.parse(ciphertext)
        if (!content.ciphertext || ciphertext.includes(oldBody)) {throw Error('invalid_upgrade_fixture')}
        server.seedUserRoom(accountA.userId, oldRoom, { name: 'Upgrade', messages: [] })
        oldEvent = {
          type: 'm.room.encrypted', event_id: '$prior', sender: accountA.userId,
          origin_server_ts: 1000, content
        }
      } finally {
        seed.destroy()
      }
    }

    // ── BUCKET 1: Startup orders, direct timeline, ephemeral ticks, personal pagination, gap repair, zero main relay ──
    setStage(`${profileName}:bucket1:start`)
    // Startup Order A ('fresh'): UI loads first, then human SDK loads.
    // Startup Order B ('upgraded'): human SDK loads first and reaches ready, then UI loads.
    if (profileName === 'fresh') {
      await createUiWindow()
      await createHumanSdkWindow(accountA)
    } else {
      await createHumanSdkWindow(accountA)
      await waitFor(() => state.state === 'ready' && state.rooms.length >= 2, `${profileName}:sdk_first_ready`)
      await createUiWindow()
    }

    await waitFor(() => broker.activeGeneration(), `${profileName}:active_pair_ready`)
    await waitFor(() => state.state === 'ready' && state.rooms.length >= 2, `${profileName}:sdk_ready`)

    if (broker.telemetry.partialFailures !== 1 || broker.telemetry.handshakeTimeouts !== 1 ||
        broker.telemetry.activations !== 1 || broker.telemetry.teardownTimeouts !== 0) {
      throw new Error('handshake_recovery_failed')
    }
    checks.push(`${profileName}:partial_transfer_timeout_single_activation`)

    // Select personal room via main command and verify direct timeline delivery over MessagePort!
    await humanQueue!.command({ kind: 'select', roomId: personalRoomId }, 15_000)

    const uiState1 = await waitFor(async () => {
      const snap = (await uiWindow!.webContents.executeJavaScript('window.__proofLastSnapshot')) as MatrixSnapshot | null

      return snap && snap.roomId === personalRoomId && snap.messages.length >= 2 ? snap : null
    }, `${profileName}:direct_timeline_received`)

    // Verify real custom origins in both windows!
    const uiOrigin = await uiWindow!.webContents.executeJavaScript('window.location.origin')
    const sdkOrigin = await humanWindow!.webContents.executeJavaScript('window.location.origin')

    if (uiOrigin !== 'atum-matrix://ui' || sdkOrigin !== 'atum-matrix://sdk') {
      throw new Error(`origin_mismatch:${uiOrigin}:${sdkOrigin}`)
    }

    // Verify direct ephemeral typing & receipt updates arrive without main round-trip!
    server.pushTyping(accountA.userId, personalRoomId, ['@peer:proof.test'])
    server.pushReceipt(accountA.userId, personalRoomId, '$p2', '@peer:proof.test')

    await waitFor(async () => {
      const snap = (await uiWindow!.webContents.executeJavaScript('window.__proofLastSnapshot')) as MatrixSnapshot | null

      return snap?.typing?.includes('@peer:proof.test') &&
        snap.messages.some(message => message.id === '$p2' && message.readBy?.includes('@peer:proof.test'))
    }, `${profileName}:direct_ephemeral_typing`)

    // Verify direct UI -> SDK personal room pagination over MessagePort!
    const pageResult = (await uiWindow!.webContents.executeJavaScript(
      `window.__proofPaginate(${JSON.stringify(personalRoomId)})`
    )) as { ok: boolean; page?: { visible: number; loaded: number } }

    if (!pageResult.ok || !pageResult.page || pageResult.page.visible < 3) {
      throw new Error('direct_paginate_failed')
    }

    counters.directPaginateSucceeded += 1

    await waitFor(async () => {
      const snap = (await uiWindow!.webContents.executeJavaScript('window.__proofLastSnapshot')) as MatrixSnapshot | null

      return snap?.messages.some(m => m.id === '$p0') ? true : false
    }, `${profileName}:paginated_message_arrived`)

    // Drop one real delta, then require the decoder to request and consume a full base.
    const beforeGap = await uiWindow!.webContents.executeJavaScript(
      'window.__dropNext = true; window.__atumUiDisplayTelemetry().directResyncsSent'
    )
    server.pushTyping(accountA.userId, personalRoomId, [])
    await waitFor(() => uiWindow!.webContents.executeJavaScript('!window.__dropNext'), 'delta_dropped')
    server.pushTyping(accountA.userId, personalRoomId, ['@peer:proof.test'])
    await waitFor(() => uiWindow!.webContents.executeJavaScript(
      `window.__atumUiDisplayTelemetry().directResyncsSent > ${beforeGap} &&
       window.__proofLastSnapshot?.typing?.includes('@peer:proof.test')`
    ), 'gap_repaired')
    counters.gapsRecovered += 1

    // Capture pre-reload UI telemetry (including direct ephemeral ticks) before reloading UI.
    const preReloadTelemetry = (await uiWindow!.webContents.executeJavaScript(
      'window.__atumUiDisplayTelemetry ? window.__atumUiDisplayTelemetry() : null'
    )) as { directUpdatesApplied: number; directEphemeralUpdates: number; directResyncsSent: number } | null

    if (preReloadTelemetry) {
      counters.directDisplayFramesReceived += preReloadTelemetry.directUpdatesApplied
      counters.directEphemeralFramesReceived += preReloadTelemetry.directEphemeralUpdates
      counters.directResyncsSent += preReloadTelemetry.directResyncsSent
    }

    // Verify UI reload without new sync retains healthy SDK and receives fresh full base!
    const sdkIdBeforeReload = humanWindow!.webContents.id
    const genBeforeReload = broker.activeGeneration()!
    const reloaded = new Promise<void>(resolve => uiWindow!.webContents.once('did-finish-load', () => resolve()))
    uiWindow!.webContents.reload()
    await reloaded
    await waitFor(() => {
      const next = broker.activeGeneration()

      return next && next !== genBeforeReload ? next : null
    }, `${profileName}:ui_reload_rebind`)
    await waitFor(async () => {
      const snap = (await uiWindow!.webContents.executeJavaScript('window.__proofLastSnapshot')) as MatrixSnapshot | null

      return snap && snap.roomId === personalRoomId && snap.messages.length >= 2 ? snap : null
    }, `${profileName}:ui_reload_full_base`, 8_000)

    if (humanWindow!.webContents.id !== sdkIdBeforeReload) {
      throw new Error('ui_reload_did_not_retain_sdk')
    }

    checks.push(`${profileName}:bucket1_direct_transport_and_zero_main_relay`)
    setStage(`${profileName}:bucket2:start`)

    // ── BUCKET 2: Negative access denial, sentinel secret scan, isolated security sheet positive & cancel ──
    // Launch a separate app host window with the exact SDK_URL -> broker MUST reject it!
    const appSession = session.fromPartition(`persist:matrix-app-proof-${profileName}`)
    await registerProtocol(appSession, 'sdk')
    appHostWindow = new BrowserWindow({
      show: false,
      webPreferences: {
        preload: path.join(assetsDir, 'matrix-sdk-preload.js'),
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        partition: `persist:matrix-app-proof-${profileName}`,
        webSecurity: true
      }
    })
    await appHostWindow.loadURL(MATRIX_SDK_URL)

    const appDenied = await appHostWindow.webContents.executeJavaScript(
      'window.matrixSdkHost.displayPort.requestChallenge().then(() => false, () => true)'
    )

    if (appDenied !== true) {
      throw new Error('app_host_not_denied')
    }

    appHostWindow.destroy()
    appHostWindow = undefined

    // These go to the actual SDK endpoint, independently of the generic command IPC parser.
    const deniedKinds = ['ownerRestore', 'recoveryCheck', 'ownerRecoverySetup', 'verificationRespond',
      'ownDevices', 'sdkConfig', 'stop', 'renewed', 'send', 'companyMentions', 'companyThreadsMore', 'select']
    const beforeDenials = await humanWindow!.webContents.executeJavaScript(
      'window.__atumSdkDisplayTelemetry().directPaginateRejected'
    )
    const priorSends = server.sentEvents.length
    await uiWindow!.webContents.executeJavaScript(`(() => {
      const { port, generation } = window.__direct
      for (const kind of ${JSON.stringify(deniedKinds)}) port.postMessage({kind, generation, sequence: 1000})
      port.postMessage({kind: 'resync', generation, sequence: 1001, extra: true})
      port.postMessage({kind: 'resync', generation: 'stale', sequence: 1002})
      const mc = new MessageChannel()
      port.postMessage({kind: 'resync', generation, sequence: 1003}, [mc.port1])
      mc.port2.close()
    })()`)
    const denials = deniedKinds.length + 3
    await waitFor(() => humanWindow!.webContents.executeJavaScript(
      `window.__atumSdkDisplayTelemetry().directPaginateRejected >= ${beforeDenials + denials}`
    ), 'port_denials')
    if (server.sentEvents.length !== priorSends) { throw Error('privileged_send') }
    counters.directDenials += denials

    // Attempt privileged commands and removed secret/approval routes from normal UI -> ALL MUST fail!
    const privilegedAttempts = [
      { kind: 'recoveryReveal' },
      { kind: 'recoveryWritten' },
      { kind: 'approvalAccept' },
      { kind: 'approvalPick', index: 1 },
      { kind: 'command', command: { kind: 'verificationRespond', id: 'v1', action: 'confirm' } },
      { kind: 'command', command: { kind: 'recoveryCreateKey' } },
      { kind: 'command', command: { kind: 'recoveryRestore', key: SENTINEL_RECOVERY_KEY } },
      { kind: 'command', command: { kind: 'ownerRestore', key: SENTINEL_RECOVERY_KEY } },
      { kind: 'command', command: { kind: 'recoveryCheck', key: SENTINEL_RECOVERY_KEY } },
      { kind: 'command', command: { kind: 'ownerRecoverySetup', id: 'x', key: SENTINEL_RECOVERY_KEY } },
      { kind: 'command', command: { kind: 'ownDevices' } },
      { kind: 'command', command: { kind: 'sdkConfig' } },
      { kind: 'command', command: { kind: 'stop' } },
      { kind: 'command', command: { kind: 'renewed' } }
    ]

    for (const attempt of privilegedAttempts) {
      const denied = await uiWindow!.webContents.executeJavaScript(
        `window.__proofInvokeRawUi(${JSON.stringify(attempt)})`
      )

      if (denied !== 'denied') {
        throw new Error('privileged_not_denied')
      }
    }

    // Attempt forged window.postMessage and unsolicited MessagePort in UI -> MUST be ignored/closed!
    const forgedSafe = await uiWindow!.webContents.executeJavaScript(`(async () => {
      const generation = window.__direct.generation
      const mc = new MessageChannel();
      window.postMessage({ version: 1, role: 'ui', generation: 'forged-gen', challengeId: 'c', docNonce: 'n' }, 'atum-matrix://ui', [mc.port2]);
      await new Promise(resolve => setTimeout(resolve, 40))
      return window.__direct.generation === 'forged-gen' && window.__atumUiDisplayTelemetry().revokesHandled === 0 &&
        (await window.atumMatrix.displayPort.readControlState()).displayGeneration === generation;
    })()`)

    if (!forgedSafe) {
      throw new Error('forged_postmessage_not_ignored')
    }

    // Sentinel scan on ALL snapshots and bridge surfaces observed inside the real UI window!
    const uiCheck = (await uiWindow!.webContents.executeJavaScript(
      '({ dump: JSON.stringify({ last: window.__proofLastSnapshot, all: window.__proofAllSnapshots }), bridgeKeys: Object.keys(window.atumMatrix) })'
    )) as { dump: string; bridgeKeys: string[] }

    for (const secret of ALL_SENTINELS) {
      if (uiCheck.dump.includes(secret)) {
        counters.sentinelLeaks += 1
      }
    }

    if (
      uiCheck.dump.includes('"decimals"') ||
      uiCheck.dump.includes('"emoji"') ||
      uiCheck.dump.includes('"numbers"') ||
      uiCheck.dump.includes('"choices"')
    ) {
      counters.sentinelLeaks += 1
    }

    if (uiCheck.bridgeKeys.includes('recoveryKey') || uiCheck.bridgeKeys.includes('approval')) {
      throw new Error('removed_bridge_routes_still_exposed')
    }

    // Positive isolated security sheet flow: recoveryWriteDown inside dedicated ephemeral BrowserWindow!
    const openedWriteDown = await uiWindow!.webContents.executeJavaScript(
      `window.atumMatrix.securitySheet.open({ kind: 'recoveryWriteDown' })`
    )

    if (openedWriteDown?.status !== 'opened') {
      throw new Error('security_sheet_write_down_open_failed')
    }

    const sheetWin1 = BrowserWindow.getAllWindows().find(w => w !== uiWindow && w !== humanWindow)

    if (!sheetWin1) {
      throw new Error('security_sheet_window_missing')
    }

    const sheetResult1 = await waitFor(async () => {
      const keyVal = await sheetWin1.webContents.executeJavaScript(
        'document.querySelector("[data-sheet-recovery-key]")?.value ?? null'
      )

      return keyVal === SENTINEL_RECOVERY_KEY ? true : false
    }, `${profileName}:sheet_rendered_recovery_key`)

    if (!sheetResult1) {
      throw new Error('sheet_missing_key')
    }

    // Confirm write-down inside the isolated sheet!
    await sheetWin1.webContents.executeJavaScript(`(() => {
      const box = document.querySelector('[data-sheet-written-check]');
      box.checked = true;
      box.dispatchEvent(new Event('change'));
      document.querySelector('[data-sheet-written-confirm]').click();
    })()`)
    await waitFor(() => keptKeyWritten && !securitySheet.isOpen(), `${profileName}:sheet_write_down_completed`)
    counters.securitySheetFlowsCompleted += 1

    // Positive isolated security sheet flow: approval pick!
    const openedApproval = await uiWindow!.webContents.executeJavaScript(
      `window.atumMatrix.securitySheet.open({ kind: 'approval' })`
    )

    if (openedApproval?.status !== 'opened') {
      throw new Error('security_sheet_approval_open_failed')
    }

    const sheetWin2 = BrowserWindow.getAllWindows().find(w => w !== uiWindow && w !== humanWindow)

    if (!sheetWin2) {
      throw new Error('security_sheet_approval_window_missing')
    }

    await waitFor(
      () => sheetWin2.webContents.executeJavaScript('Boolean(document.querySelector("[data-sheet-approval-choice=\\"1\\"]"))'),
      `${profileName}:sheet_approval_choices`
    )
    await sheetWin2.webContents.executeJavaScript('document.querySelector("[data-sheet-approval-choice=\\"1\\"]").click()')
    await waitFor(() => approvalState.state === 'done', `${profileName}:sheet_approval_done`)
    securitySheet.cancel('proof_done')
    counters.securitySheetFlowsCompleted += 1

    // Cancel flow: recoveryCreate cancelled cleanly destroys sheet!
    const openedCreate = await uiWindow!.webContents.executeJavaScript(
      `window.atumMatrix.securitySheet.open({ kind: 'recoveryCreate' })`
    )

    if (openedCreate?.status !== 'opened') {
      throw new Error('security_sheet_create_open_failed')
    }

    await uiWindow!.webContents.executeJavaScript('window.atumMatrix.securitySheet.cancel()')
    await waitFor(() => !securitySheet.isOpen(), `${profileName}:sheet_create_cancelled`)
    counters.securitySheetFlowsCompleted += 1

    checks.push(`${profileName}:bucket2_negative_denial_sentinel_scan_and_security_sheet`)
    setStage(`${profileName}:bucket4:start`)

    // ── BUCKET 4: Authority revocation, spoofed company room, hidden invite, cache eviction, bot evidence, cloud txn ID ──
    // Spoofed company room claim MUST NOT have companyChannel badge in UI; confirmed companyRoom MUST!
    await waitFor(async () => {
      const rooms = (await uiWindow!.webContents.executeJavaScript(
        'window.__proofLastSnapshot?.rooms ?? []'
      )) as MatrixRoom[]
      const confirmedUiRoom = rooms.find(r => r.id === companyRoomId)
      const spoofedUiRoom = rooms.find(r => r.id === spoofCompanyRoomId)
      const hiddenUiRoom = rooms.find(r => r.id === hiddenInviteRoomId)

      return Boolean(confirmedUiRoom?.companyChannel) && !spoofedUiRoom?.companyChannel && !hiddenUiRoom
    }, `${profileName}:authority_projection_confirmed_spoof_hidden`, 10_000)

    // Official bot evidence resolved in main & attached via DisplayDecision on direct port!
    appBotEvidence.set('$p1', { authenticated: true, appId: '00000000-0000-4000-8000-11e594f48195', kind: 'reply' })
    emitControlAndDecision()
    await waitFor(async () => {
      const snap = (await uiWindow!.webContents.executeJavaScript('window.__proofLastSnapshot')) as MatrixSnapshot | null

      return snap?.messages.find(m => m.id === '$p1')?.appBot?.authenticated === true
    }, `${profileName}:bot_evidence_attached_via_decision`)

    // Cloud reply transaction ID (`atum-m-...`) preserved end-to-end via main send!
    const txnId = `atum-m-${randomBytes(8).toString('hex')}`
    await uiWindow!.webContents.executeJavaScript(
      `window.atumMatrix.command({ kind: 'send', roomId: ${JSON.stringify(personalRoomId)}, body: 'Cloud txn proof', transactionId: ${JSON.stringify(txnId)} })`
    )

    if (!server.sentEvents.some(e => e.txnId === txnId)) {
      throw new Error('cloud_txn_id_not_preserved')
    }

    // Directory revocation mid-action refuses guarded company room command (`leave` fails closed)!
    companyDirectoryAvailable = false
    const companyLeaveDenied = await uiWindow!.webContents.executeJavaScript(
      `window.atumMatrix.command({ kind: 'leave', roomId: ${JSON.stringify(companyRoomId)} }).then(() => false, () => true)`
    )

    if (companyLeaveDenied !== true) {
      throw new Error('company_directory_revocation_not_refused')
    }

    // Save roster cache, then depart room and verify disk cache eviction!
    const savedCache = rosterCache.save({ ...state, homeserver: server.baseUrl }, [
      { roomId: personalRoomId, slot: 'chat', name: 'Personal Chat' }
    ])

    if (!savedCache) {
      throw new Error('roster_cache_save_failed')
    }

    rosterCache.flush()

    if (!rosterCache.view({ ...state, homeserver: server.baseUrl, state: 'connecting', rooms: [] })?.some(r => r.roomId === personalRoomId)) {
      throw new Error('roster_cache_missing_before_leave')
    }

    server.pushLeave(accountA.userId, personalRoomId)
    await waitFor(() => !rosterCache.view({ ...state, homeserver: server.baseUrl, state: 'connecting', rooms: [] }), `${profileName}:departed_room_cache_evicted`)

    checks.push(`${profileName}:bucket4_authority_spoof_cache_eviction_and_bot_evidence`)
    setStage(`${profileName}:bucket3:start`)

    // ── BUCKET 3: Rejected sign-out, SDK crash/recovery + E2EE store retention, Account A -> B switch, accepted sign-out ──
    // Rejected sign-out (while operationBusy === true) MUST leave the active pair completely usable!
    operationBusy = true
    const genBeforeRejectedSignOut = broker.activeGeneration()!
    const signOutRefused = await uiWindow!.webContents.executeJavaScript(
      `window.__proofInvokeRawUi({ kind: 'signOut' })`
    )
    operationBusy = false

    if (signOutRefused !== 'denied' || broker.activeGeneration() !== genBeforeRejectedSignOut) {
      throw new Error('rejected_signout_stranded_live_pair')
    }

    // Forced SDK renderer crash & recovery using SAME persist:matrix-sdk-<hash> partition (pre-upgrade crypto store retained)!
    setStage(`${profileName}:bucket3:crash`)
    const genBeforeCrash = broker.activeGeneration()!
    const crashedWin = humanWindow!
    const gone = new Promise<string>(resolve =>
      crashedWin.webContents.once('render-process-gone', (_e, d) => resolve(d.reason))
    )
    crashedWin.webContents.forcefullyCrashRenderer()
    if (!(await Promise.race([gone, sleep(5_000)]))) {throw Error('sdk_did_not_crash')}

    setStage(`${profileName}:bucket3:after_gone`)
    await waitFor(() => broker.activeGeneration() === null, `${profileName}:crash_revoked_pair`)
    setStage(`${profileName}:bucket3:after_wait_null`)
    await sleep(100)
    setStage(`${profileName}:bucket3:after_sleep_100`)

    // Re-seed room and restart human SDK in the SAME partition!
    setStage(`${profileName}:bucket3:restart_after_crash`)
    server.seedUserRoom(accountA.userId, personalRoomId, {
      name: 'Personal Chat',
      messages: [{ id: '$p_after_crash', sender: '@peer:proof.test', body: 'Recovered after crash', ts: 9000 }]
    })
    setStage(`${profileName}:bucket3:restart_load`)
    state = { state: 'connecting', identity: accountA, rooms: [], roomId: null, messages: [], error: null }
    await createHumanSdkWindow(accountA)
    setStage(`${profileName}:bucket3:restart_wait_pair`)
    await waitFor(() => {
      const next = broker.activeGeneration()

      return next && next !== genBeforeCrash ? next : null
    }, `${profileName}:sdk_crash_recovered_new_pair`, 10_000)
    setStage(`${profileName}:bucket3:restart_wait_ready`)
    await waitFor(() => state.state === 'ready', `${profileName}:sdk_crash_ready`, 10_000)

    if (profileName === 'upgraded') {
      setStage('upgraded:decrypt')
      await waitFor(() => state.rooms.some(r => r.id === oldRoom), 'old_room')
      await humanQueue!.command({ kind: 'select', roomId: oldRoom }, 15_000)
      server.pushRoomEvent(accountA.userId, oldRoom, oldEvent!)
      const body = await waitFor(() => uiWindow!.webContents.executeJavaScript(
        "window.__proofLastSnapshot?.messages.find(m => m.id === '$prior')?.body"
      ), 'prior_decryption', 5000).catch(async () => {
        const reason = await uiWindow!.webContents.executeJavaScript(
          "window.__proofLastSnapshot?.messages.find(m => m.id === '$prior')?.decryptionReason ?? 'absent'"
        )
        throw Error('prior_decryption_' + reason)
      })
      if (body !== oldBody) {throw Error('prior_decryption_failed')}
      counters.priorDecrypted += 1
      checks.push('upgraded:megolm_decrypted_after_crash')
    }

    // Account A -> B switch: revoke A cleanly, zero old-account paint, mint fresh pair for B!
    setStage(`${profileName}:bucket3:account_switch`)
    await broker.revoke('account_switch')
    await Promise.race([humanQueue!.stop().catch(() => {}), sleep(2_000)])
    humanQueue?.close()
    if (humanWindow && !humanWindow.isDestroyed() && !humanWindow.webContents.isCrashed()) {
      humanWindow.close()
    }
    humanWindow = undefined
    humanHostRef = undefined
    await sleep(50)
    currentIdentity = accountB
    currentAccessToken = 'token_account_b'
    state = { state: 'connecting', identity: accountB, rooms: [], roomId: null, messages: [], error: null }
    emitControlAndDecision()
    await createHumanSdkWindow(accountB)
    await waitFor(() => broker.activeGeneration(), `${profileName}:account_b_active`)
    await waitFor(async () => {
      const snap = (await uiWindow!.webContents.executeJavaScript('window.__proofLastSnapshot')) as MatrixSnapshot | null

      return snap?.identity?.userId === accountB.userId && snap.rooms.some(r => r.id === accountBRoomId) && !snap.rooms.some(r => r.id === personalRoomId)
        ? true
        : false
    }, `${profileName}:account_b_clean_switch`)

    // Accepted sign-out: synchronous revoke + teardown barrier + zero surviving pair!
    setStage(`${profileName}:bucket3:signout`)
    loseSdkAck = true
    const signingOut = humanWindow!
    await uiWindow!.webContents.executeJavaScript(`window.atumMatrix.signOut()`)
    if (broker.telemetry.teardownTimeouts !== 1 || (!signingOut.isDestroyed() && !signingOut.webContents.isCrashed())) {
      throw new Error('lost_ack_barrier_not_enforced')
    }
    humanQueue?.close()
    humanQueue = undefined
    checks.push(`${profileName}:lost_ack_sdk_destroyed_before_signout`)
    await waitFor(() => broker.activeGeneration() === null && broker.currentGeneration() === null, `${profileName}:signout_zero_surviving_pair`)

    const uiTelemetry = (await uiWindow!.webContents.executeJavaScript(
      'window.__atumUiDisplayTelemetry ? window.__atumUiDisplayTelemetry() : null'
    )) as { directUpdatesApplied: number; directEphemeralUpdates: number; directResyncsSent: number } | null

    if (uiTelemetry) {
      counters.directDisplayFramesReceived += uiTelemetry.directUpdatesApplied
      counters.directEphemeralFramesReceived += uiTelemetry.directEphemeralUpdates
      counters.directResyncsSent += uiTelemetry.directResyncsSent
    }

    counters.mints += broker.telemetry.mints
    counters.activations += broker.telemetry.activations
    counters.revocations += broker.telemetry.revocations
    counters.duplicateReadyCoalesced += broker.telemetry.duplicateReadyCoalesced
    counters.profilesVerified += 1

    checks.push(`${profileName}:bucket3_crash_recovery_account_switch_and_signout_barrier`)
  } finally {
    setStage(`${profileName}:finally:start`)
    closing = true
    securitySheet.dispose()
    await broker.revoke('cleanup').catch(() => {})
    setStage(`${profileName}:finally:revoked`)
    await Promise.race([humanQueue?.stop().catch(() => {}), sleep(1_500)])
    setStage(`${profileName}:finally:stopped`)
    humanQueue?.close()
    if (appHostWindow && !appHostWindow.isDestroyed() && !appHostWindow.webContents.isCrashed()) {
      appHostWindow.close()
    }
    if (humanWindow && !humanWindow.isDestroyed() && !humanWindow.webContents.isCrashed()) {
      humanWindow.close()
    }
    if (uiWindow && !uiWindow.isDestroyed() && !uiWindow.webContents.isCrashed()) {
      uiWindow.close()
    }
    setStage(`${profileName}:finally:destroyed`)

    for (const name of handlers) {
      ipcMain.removeHandler(name)
    }

    for (const [name, fn] of listeners) {
      ipcMain.removeListener(name, fn)
    }
  }
}

async function main(): Promise<{ checks: string[]; counters: ProofCounters }> {
  const workspace = arg('--workspace')
  const assetsDir = arg('--assets')

  app.setPath('userData', privateDir(path.join(workspace, 'user-data')))
  app.setPath('sessionData', privateDir(path.join(workspace, 'session-data')))

  await app.whenReady()

  const server = new LocalMatrixServer()
  await server.start()

  const checks: string[] = []
  const counters: ProofCounters = {
    mints: 0,
    activations: 0,
    revocations: 0,
    duplicateReadyCoalesced: 0,
    deniedControlMessages: 0,
    deniedPrivilegedCommands: 0,
    mainHumanTimelineArraysRelayed: 0,
    sentinelLeaks: 0,
    directDisplayFramesReceived: 0,
    directEphemeralFramesReceived: 0,
    directPaginateSucceeded: 0,
    directResyncsSent: 0,
    securitySheetFlowsCompleted: 0,
    priorDecrypted: 0,
    gapsRecovered: 0,
    directDenials: 0,
    profilesVerified: 0
  }

  try {
    await runProfile('fresh', workspace, assetsDir, server, counters, checks)
    await runProfile('upgraded', workspace, assetsDir, server, counters, checks)

    if (counters.mainHumanTimelineArraysRelayed !== 0) {
      throw new Error(`human_timeline_relayed_via_main:${counters.mainHumanTimelineArraysRelayed}`)
    }

    if (counters.sentinelLeaks !== 0) {
      throw new Error(`sentinel_secret_leaked:${counters.sentinelLeaks}`)
    }

    return { checks, counters }
  } finally {
    await server.stop()
  }
}

function report(message: Record<string, unknown>): Promise<void> {
  return new Promise(resolve => {
    if (typeof process.send !== 'function') {
      console.log(JSON.stringify(message))
      resolve()

      return
    }

    let settled = false
    const done = () => {
      if (!settled) {
        settled = true
        resolve()
      }
    }
    const timer = setTimeout(done, 300)
    process.send(message, () => {
      clearTimeout(timer)
      done()
    })
  })
}

// Electron on macOS can hang shutting down the deliberately crashed renderer.
// Exit this disposable child only after the server stops and the IPC result flushes.
// The parent requires both a valid result and a clean zero exit.
const finishProof = (process as NodeJS.Process & { reallyExit(code: number): never }).reallyExit.bind(process)

void main()
  .then(async result => {
    await report({ type: 'c4b1-electron-proof', ...result })
    finishProof(0)
  })
  .catch(async error => {
    await report({
      type: 'c4b1-electron-proof-failed',
      code: error instanceof Error && /^[a-z0-9_:.-]{1,100}$/i.test(error.message) ? error.message : 'unexpected'
    })
    finishProof(1)
  })
