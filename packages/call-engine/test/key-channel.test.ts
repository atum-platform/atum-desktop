/**
 * T8.7 key channel: per-participant key updates over a real `MessagePort` (the shape the main
 * process relays from the SDK window). Keys stay in memory only, never reach a log, and are
 * zeroed and released on teardown.
 */
import { randomBytes } from 'node:crypto'

import { afterEach, describe, expect, it, vi } from 'vitest'

import { CallEngine } from '../src/engine'
import { consumeKeyPort, type KeyChannelSink, parseKeyChannelMessage } from '../src/key-channel'

import { FakeRoom, FakeSfu, FakeWorker, makeToken, ROOM } from './support/sfu'

const ALICE = '@alice:atumplatform.com:ALICE1'
const BOB = '@bob:atumplatform.com:BOB1'
const settle = () => new Promise(resolve => setTimeout(resolve, 30))
const ports: MessagePort[] = []

afterEach(() => {
  ports.splice(0).forEach(port => port.close())
  vi.restoreAllMocks()
})

function channel() {
  const { port1, port2 } = new MessageChannel()
  ports.push(port1, port2)

  return { receiver: port2, sender: port1 }
}

describe('parseKeyChannelMessage', () => {
  it('accepts well-formed key and member messages only', () => {
    const keyBytes = new Uint8Array(16)
    expect(parseKeyChannelMessage({ keyBytes, keyIndex: 255, kind: 'key', participantIdentity: ALICE })).toMatchObject({ keyIndex: 255, kind: 'key' })
    expect(parseKeyChannelMessage({ identities: [ALICE, BOB], kind: 'members' })).toEqual({ identities: [ALICE, BOB], kind: 'members' })

    for (const bad of [
      null,
      'key',
      { kind: 'key', keyBytes: new Uint8Array(15), keyIndex: 0, participantIdentity: ALICE },
      { kind: 'key', keyBytes: new Uint8Array(16), keyIndex: 256, participantIdentity: ALICE },
      { kind: 'key', keyBytes: new Uint8Array(16), keyIndex: 1.5, participantIdentity: ALICE },
      { kind: 'key', keyBytes: new Uint8Array(16), keyIndex: 0, participantIdentity: '' },
      { kind: 'key', keyBytes: [1, 2, 3], keyIndex: 0, participantIdentity: ALICE },
      { identities: [ALICE, 7], kind: 'members' },
      { identities: Array(65).fill(ALICE), kind: 'members' },
      { kind: 'other' }
    ]) {
      expect(parseKeyChannelMessage(bad)).toBeNull()
    }
  })

  it('zeroes the bytes of a refused key message', () => {
    const keyBytes = new Uint8Array(randomBytes(16))
    expect(parseKeyChannelMessage({ keyBytes, keyIndex: 999, kind: 'key', participantIdentity: ALICE })).toBeNull()
    expect(keyBytes.every(byte => byte === 0)).toBe(true)
  })
})

describe('T8.7 MessagePort consumer', () => {
  it('feeds members and keys into the engine, in memory only, with no log output carrying key material', async () => {
    const logged: string[] = []

    for (const method of ['log', 'info', 'warn', 'error', 'debug', 'trace'] as const) {
      vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
        logged.push(args.map(String).join(' '))
      })
    }

    const room = new FakeRoom(new FakeSfu())
    const engine = new CallEngine({ createRoom: () => room.asRoom(), createWorker: () => new FakeWorker().asWorker(), expectedIdentity: BOB, expectedRoom: ROOM })
    await engine.connect('ws://sfu.test', makeToken(BOB))
    const { receiver, sender } = channel()
    const handle = engine.consumeKeyPort(receiver)
    const secret = new Uint8Array(randomBytes(16))
    const forms = [Buffer.from(secret).toString('hex'), Buffer.from(secret).toString('base64'), Array.from(secret).join(',')]

    sender.postMessage({ identities: [ALICE], kind: 'members' })
    sender.postMessage({ keyBytes: secret.slice(), keyIndex: 0, kind: 'key', participantIdentity: ALICE })
    sender.postMessage({ keyBytes: secret.slice(), keyIndex: 0, kind: 'key', participantIdentity: '@eve:atumplatform.com:X' })
    sender.postMessage({ keyBytes: 'not bytes', kind: 'key' })
    await settle()

    expect(engine.keyProvider.hasKey(ALICE)).toBe(true)
    expect(engine.keyProvider.hasKey('@eve:atumplatform.com:X')).toBe(false)
    expect(handle.dropped).toBe(2)
    const visible = [...logged, JSON.stringify(engine.state)].join('\n')

    for (const form of forms) {
      expect(visible).not.toContain(form)
    }

    await engine.dispose()
    expect(engine.keyProvider.installedIdentities()).toEqual([])
    sender.postMessage({ keyBytes: secret.slice(), keyIndex: 1, kind: 'key', participantIdentity: ALICE })
    await settle()
    expect(engine.keyProvider.hasKey(ALICE)).toBe(false)
  })

  it('close removes the listener and closes the port; later messages are ignored', async () => {
    const sink: KeyChannelSink = { installKey: vi.fn(async () => true), setAuthorizedIdentities: vi.fn() }
    const { receiver, sender } = channel()
    const removed = vi.spyOn(receiver, 'removeEventListener')
    const handle = consumeKeyPort(receiver, sink)
    sender.postMessage({ identities: [ALICE], kind: 'members' })
    await settle()
    expect(sink.setAuthorizedIdentities).toHaveBeenCalledWith([ALICE])
    handle.close()
    handle.close()
    expect(removed).toHaveBeenCalledTimes(1)
    sender.postMessage({ identities: [BOB], kind: 'members' })
    await settle()
    expect(sink.setAuthorizedIdentities).toHaveBeenCalledTimes(1)
  })
})
