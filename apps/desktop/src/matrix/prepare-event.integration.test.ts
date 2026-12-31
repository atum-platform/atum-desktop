// @vitest-environment node
import 'fake-indexeddb/auto'

import { Attachment, EncryptedAttachment, initAsync } from '@matrix-org/matrix-sdk-crypto-wasm'
import { createClient, EventType, type MatrixClient, MatrixEvent, Room } from 'matrix-js-sdk'
import { DecryptionFailureCode } from 'matrix-js-sdk/lib/crypto-api'
import { logger, type Logger } from 'matrix-js-sdk/lib/logger'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { initializeMatrixDeviceIsolation } from './device-isolation'
import { prepareMatrixDocument } from './prepare-document'
import { prepareMatrixEvent } from './prepare-event'
import { TestHomeserver } from './test-homeserver'

const OWNER = '@prepare-proof:atum.test'
const quiet: Logger = { trace() {}, debug() {}, info() {}, warn() {}, error() {}, getChild: () => quiet }
const running: MatrixClient[] = []

beforeEach(() => {
  for (const level of ['trace', 'debug', 'info', 'warn', 'error', 'log'] as const) {
    vi.spyOn(logger, level).mockImplementation(() => {})
  }

  vi.spyOn(logger, 'getChild').mockReturnValue(quiet)
})

afterEach(() => {
  for (const client of running.splice(0)) {
    client.stopClient()
  }

  vi.restoreAllMocks()
})

async function until(check: () => boolean | Promise<boolean>) {
  const deadline = Date.now() + 30_000

  while (!(await check())) {
    if (Date.now() > deadline) {
      throw new Error('prepare_proof_timeout')
    }

    await new Promise(resolve => setTimeout(resolve, 25))
  }
}

async function device(server: TestHomeserver, deviceId: string) {
  const client = createClient({
    baseUrl: server.baseUrl,
    userId: OWNER,
    deviceId,
    accessToken: server.signIn(deviceId),
    fetchFn: server.fetch,
    logger: quiet
  })

  await client.initRustCrypto({
    cryptoDatabasePrefix: globalThis.crypto.randomUUID(),
    storageKey: globalThis.crypto.getRandomValues(new Uint8Array(32))
  })
  // The legacy policy: keys go to every device of the room, and nothing needs to be cross-signed for this proof.
  initializeMatrixDeviceIsolation(client.getCrypto()!, 'all', 'all')
  running.push(client)
  await client.startClient({ initialSyncLimit: 10, pollTimeout: 100 })
  await until(() => client.isInitialSyncComplete())

  return client
}

// The encrypted event can reach a device before its to-device Megolm key; wait only for that race.
async function decryptWhenKeyArrives(client: MatrixClient, roomId: string, eventId: string) {
  let event: MatrixEvent
  await until(async () => {
    event = new MatrixEvent(await client.fetchRoomEvent(roomId, eventId))
    await client.decryptEventIfNeeded(event)

    return event.decryptionFailureReason !== DecryptionFailureCode.MEGOLM_UNKNOWN_INBOUND_SESSION_ID
  })

  return event!
}

it(
  'prepares the bytes of an encrypted room without sending, and another session sends them as they are',
  async () => {
    const server = new TestHomeserver(OWNER)
    const agent = await device(server, 'AGENT')
    const reader = await device(server, 'READER')

    const { room_id: roomId } = await agent.createRoom({
      initial_state: [{ type: 'm.room.encryption', state_key: '', content: { algorithm: 'm.megolm.v1.aes-sha2' } }]
    })

    await until(() => !!agent.getRoom(roomId)?.hasEncryptionStateEvent() && !!reader.getRoom(roomId)?.hasEncryptionStateEvent())
    // Each device must know the other before the room key can go to it.
    await until(async () => !!(await agent.getCrypto()!.getDeviceVerificationStatus(OWNER, 'READER')))

    const content = {
      msgtype: 'm.text',
      body: 'prepared here, sent elsewhere',
      'm.relates_to': { 'm.in_reply_to': { event_id: '$question:atum.test' } },
      'io.atum.result': { invocation: 'invocation-1', transaction: 'atum-prepared-1' }
    }

    const prepared = await prepareMatrixEvent(agent, agent.getRoom(roomId)!, EventType.RoomMessage, content)

    // The wire form: megolm ciphertext, the session and the device that encrypted it. Not a word of the answer.
    expect(prepared.eventType).toBe('m.room.encrypted')
    expect(prepared.content).toMatchObject({ algorithm: 'm.megolm.v1.aes-sha2', device_id: 'AGENT' })
    expect(typeof prepared.content.ciphertext).toBe('string')
    expect(typeof prepared.content.session_id).toBe('string')
    expect(JSON.stringify(prepared.content)).not.toContain('prepared here')
    // Plain JSON the platform can store byte for byte.
    expect(JSON.parse(JSON.stringify(prepared.content))).toEqual(prepared.content)

    // Nothing was sent: the other device sees no message in the room.
    await new Promise(resolve => setTimeout(resolve, 300))
    expect(reader.getRoom(roomId)!.getLiveTimeline().getEvents().filter(event => event.getWireType() === EventType.RoomMessageEncrypted)).toHaveLength(0)

    // Another session of the same user (the platform's publisher) puts the bytes into the room under a fixed transaction.
    const worker = server.signIn('PUBLISHER')

    const send = () =>
      server.fetch(
        `${server.baseUrl}/_matrix/client/v3/rooms/${encodeURIComponent(roomId)}/send/${prepared.eventType}/atum-prepared-1`,
        {
          method: 'PUT',
          headers: { authorization: `Bearer ${worker}`, 'content-type': 'application/json' },
          body: JSON.stringify(prepared.content)
        }
      )

    const response = await send()
    expect(response.status).toBe(200)
    const { event_id: eventId } = (await response.json()) as { event_id: string }

    const received = await decryptWhenKeyArrives(reader, roomId, eventId)
    expect(received.isDecryptionFailure()).toBe(false)
    expect(received.getContent()).toMatchObject({
      body: 'prepared here, sent elsewhere',
      'm.relates_to': { 'm.in_reply_to': { event_id: '$question:atum.test' } },
      'io.atum.result': { transaction: 'atum-prepared-1' }
    })
  },
  90_000
)

it('prepares what a room without encryption would be sent: the message itself, unchanged', async () => {
  const client = createClient({ baseUrl: 'https://matrix.test', userId: '@agent:test' })
  const room = new Room('!plain:test', client, client.getSafeUserId())
  const content = { msgtype: 'm.text', body: 'in the clear', 'm.relates_to': { 'm.in_reply_to': { event_id: '$q' } } }

  await expect(prepareMatrixEvent(client, room, EventType.RoomMessage, content)).resolves.toEqual({
    eventType: 'm.room.message',
    content
  })
})

it('refuses, rather than send in the clear, an encrypted room whose client cannot encrypt', async () => {
  const client = createClient({ baseUrl: 'https://matrix.test', userId: '@agent:test' })
  const room = new Room('!secret:test', client, client.getSafeUserId())

  room.currentState.setStateEvents([
    new MatrixEvent({
      type: EventType.RoomEncryption,
      state_key: '',
      room_id: room.roomId,
      event_id: '$encryption',
      sender: '@owner:test',
      content: { algorithm: 'm.megolm.v1.aes-sha2' }
    })
  ])

  await expect(prepareMatrixEvent(client, room, EventType.RoomMessage, { msgtype: 'm.text', body: 'secret' })).rejects.toThrow(
    'matrix_prepare_unsupported'
  )
})

it('refuses when the client no longer has the members of its send path it relies on', async () => {
  const client = createClient({ baseUrl: 'https://matrix.test', userId: '@agent:test' })
  const room = new Room('!any:test', client, client.getSafeUserId())
  // Only this instance: the member is shadowed, the client class itself is left alone.
  Object.defineProperty(client, 'shouldEncryptEventForRoom', { value: undefined, configurable: true })

  await expect(prepareMatrixEvent(client, room, EventType.RoomMessage, { msgtype: 'm.text', body: 'x' })).rejects.toThrow(
    'matrix_prepare_unsupported'
  )
})

it(
  'prepares a document as an encrypted file event: only ciphertext is uploaded, nothing is sent, and another session delivers it',
  async () => {
    const server = new TestHomeserver(OWNER)
    const mac = await device(server, 'MAC')
    const reader = await device(server, 'READER')

    const { room_id: roomId } = await mac.createRoom({
      initial_state: [{ type: 'm.room.encryption', state_key: '', content: { algorithm: 'm.megolm.v1.aes-sha2' } }]
    })

    await until(() => !!mac.getRoom(roomId)?.hasEncryptionStateEvent() && !!reader.getRoom(roomId)?.hasEncryptionStateEvent())
    await until(async () => !!(await mac.getCrypto()!.getDeviceVerificationStatus(OWNER, 'READER')))

    const bytes = new TextEncoder().encode('the whole document, word for word')
    const uploads: Uint8Array[] = []
    const guard = vi.fn(async () => {})

    const prepared = await prepareMatrixDocument(
      mac,
      { kind: 'prepareDocument', roomId, name: 'Quarterly plan.pdf', bytes },
      {
        guard,
        upload: async ciphertext => {
          uploads.push(ciphertext)

          return { content_uri: 'mxc://atum.test/document' }
        }
      }
    )

    // The wire form says nothing of the name, the media or its key; the one upload is not the document.
    expect(prepared.eventType).toBe('m.room.encrypted')
    expect(prepared.content).toMatchObject({ algorithm: 'm.megolm.v1.aes-sha2', device_id: 'MAC' })
    expect(JSON.stringify(prepared.content)).not.toMatch(/Quarterly|mxc:|octet-stream/)
    expect(uploads).toHaveLength(1)
    expect(uploads[0]).not.toEqual(bytes)
    expect(new TextDecoder().decode(uploads[0])).not.toContain('word for word')
    // Asked before the upload and again after it.
    expect(guard.mock.calls).toEqual([[roomId], [roomId]])

    await new Promise(resolve => setTimeout(resolve, 300))
    expect(reader.getRoom(roomId)!.getLiveTimeline().getEvents().filter(event => event.getWireType() === EventType.RoomMessageEncrypted)).toHaveLength(0)

    // The publication worker: another session of the same user sends the bytes as they are.
    const response = await server.fetch(
      `${server.baseUrl}/_matrix/client/v3/rooms/${encodeURIComponent(roomId)}/send/${prepared.eventType}/atum-document-1`,
      {
        method: 'PUT',
        headers: { authorization: `Bearer ${server.signIn('PUBLISHER')}`, 'content-type': 'application/json' },
        body: JSON.stringify(prepared.content)
      }
    )

    expect(response.status).toBe(200)
    const { event_id: eventId } = (await response.json()) as { event_id: string }
    const received = await decryptWhenKeyArrives(reader, roomId, eventId)

    expect(received.isDecryptionFailure()).toBe(false)
    expect(received.getType()).toBe('m.room.message')
    const content = received.getContent()
    expect(content).toEqual({
      msgtype: 'm.file',
      body: 'Quarterly plan.pdf',
      info: { mimetype: 'application/octet-stream', size: bytes.byteLength },
      file: expect.objectContaining({ url: 'mxc://atum.test/document', v: 'v2' })
    })

    // The reader opens the uploaded ciphertext with the key that came inside the event.
    const media = new EncryptedAttachment(uploads[0]!, JSON.stringify(content.file))

    try {
      expect(Attachment.decrypt(media)).toEqual(bytes)
    } finally {
      media.free()
    }
  },
  90_000
)

/** A room this client holds as joined, with or without encryption state, on a client that has no crypto. */
function heldRoom(encrypted: boolean) {
  const client = createClient({ baseUrl: 'https://matrix.test', userId: '@owner:test' })
  const room = new Room('!held:test', client, client.getSafeUserId())

  if (encrypted) {
    room.currentState.setStateEvents([
      new MatrixEvent({
        type: EventType.RoomEncryption,
        state_key: '',
        room_id: room.roomId,
        event_id: '$encryption',
        sender: '@owner:test',
        content: { algorithm: 'm.megolm.v1.aes-sha2' }
      })
    ])
  }

  room.updateMyMembership('join')
  client.store.storeRoom(room)

  const ports = { guard: vi.fn(async () => {}), upload: vi.fn(async () => ({ content_uri: 'mxc://matrix.test/document' })) }

  const prepare = (over: Record<string, unknown> = {}) =>
    prepareMatrixDocument(
      client,
      { kind: 'prepareDocument', roomId: room.roomId, name: 'plan.pdf', bytes: new Uint8Array([1, 2, 3]), ...over } as never,
      ports
    )

  return { client, room, ports, prepare }
}

it('refuses a document for a room that is plain, or that it cannot confirm is encrypted, before any upload', async () => {
  const unknown = heldRoom(false)

  // No crypto to ask: not known to be encrypted is not encrypted.
  await expect(unknown.prepare()).rejects.toThrow('matrix_encrypted_room_required')
  expect(unknown.ports.upload).not.toHaveBeenCalled()

  const plain = heldRoom(false)
  vi.spyOn(plain.client, 'getCrypto').mockReturnValue({ isEncryptionEnabledInRoom: async () => false } as never)

  await expect(plain.prepare()).rejects.toThrow('matrix_encrypted_room_required')
  await expect(plain.prepare({ roomId: '!elsewhere:test' })).rejects.toThrow('matrix_encrypted_room_required')
  expect(plain.ports.upload).not.toHaveBeenCalled()
  expect(plain.ports.guard).not.toHaveBeenCalled()
})

it('refuses a document whose name or size is not an attachment’s, and one the room’s guard refuses, before any upload', async () => {
  const held = heldRoom(true)

  for (const name of ['', '   ', '../plan.pdf', 'a\\b.pdf', 'line\nbreak.pdf', 'x'.repeat(201), 7]) {
    await expect(held.prepare({ name })).rejects.toThrow('matrix_command_invalid')
  }

  await expect(held.prepare({ bytes: [1, 2, 3] })).rejects.toThrow('matrix_file_invalid')
  await expect(held.prepare({ bytes: { byteLength: 3 } })).rejects.toThrow('matrix_file_invalid')

  held.ports.guard.mockRejectedValueOnce(new Error('matrix_identity_review_required'))
  await expect(held.prepare()).rejects.toThrow('matrix_identity_review_required')
  expect(held.ports.upload).not.toHaveBeenCalled()
})

it('asks the room and its guard again after the upload, and prepares nothing when either has changed', async () => {
  await initAsync()
  const left = heldRoom(true)
  const encrypt = vi.fn()
  Object.assign(left.client, { cryptoBackend: { encryptEvent: encrypt } })
  left.ports.upload.mockImplementationOnce(async () => {
    left.room.updateMyMembership('leave')

    return { content_uri: 'mxc://matrix.test/document' }
  })

  await expect(left.prepare()).rejects.toThrow('matrix_encrypted_room_required')

  const reviewed = heldRoom(true)
  Object.assign(reviewed.client, { cryptoBackend: { encryptEvent: encrypt } })
  reviewed.ports.guard.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('matrix_identity_review_required'))

  await expect(reviewed.prepare()).rejects.toThrow('matrix_identity_review_required')
  expect(reviewed.ports.upload).toHaveBeenCalledTimes(1)
  expect(encrypt).not.toHaveBeenCalled()
})

it.each([
  { during: 'first guard', uploads: 0, encryptions: 0 },
  { during: 'second guard', uploads: 1, encryptions: 0 },
  { during: 'event encryption', uploads: 1, encryptions: 1 }
])('refuses a document if membership ends during $during', async ({ during, uploads, encryptions }) => {
  await initAsync()
  const { client, room, ports, prepare } = heldRoom(true)
  const encryptEvent = vi.fn(async (event: MatrixEvent) => {
    if (during === 'event encryption') { room.updateMyMembership('leave') }
    event.makeEncrypted(EventType.RoomMessageEncrypted, { algorithm: 'm.megolm.v1.aes-sha2', ciphertext: 'sealed' }, 'curve', 'ed')
  })
  Object.assign(client, { cryptoBackend: { encryptEvent } })
  ports.guard.mockImplementationOnce(async () => {
    if (during === 'first guard') { room.updateMyMembership('leave') }
  }).mockImplementationOnce(async () => {
    if (during === 'second guard') { room.updateMyMembership('leave') }
  })

  await expect(prepare()).rejects.toThrow('matrix_encrypted_room_required')
  expect(ports.upload).toHaveBeenCalledTimes(uploads)
  expect(encryptEvent).toHaveBeenCalledTimes(encryptions)
})
