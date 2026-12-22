import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import { EncryptedStore } from '../encrypted-store'

import { invokeMatrixHermes, matrixConversationKey, matrixGrant, matrixInvocationRequestHash } from './invocation'
import { localInvocationRecords } from './local-authority'

const dirs: string[] = []

afterEach(() => {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true })
  }
})

describe('slimmed invocation contract (group invocation surface)', () => {
  const human = { userId: '@owner:test', deviceId: 'MAC' }
  const agent = {
    issuer: 'https://id.test/',
    subject: 'owner',
    principal: randomUUID(),
    agentPrincipal: randomUUID(),
    executorId: randomUUID(),
    userId: '@one:test',
    deviceId: 'AGENTDEV',
    expiresAt: Date.now() + 3_600_000
  }

  it('produces stable conversation keys and request hashes', () => {
    const key = matrixConversationKey(agent, human, '!room:test')
    expect(key).toMatch(/^matrix-conversation-[a-f0-9]{64}$/)
    expect(
      matrixInvocationRequestHash({
        roomId: '!room:test',
        eventId: '$e1',
        wireType: 'm.room.encrypted',
        sender: human.userId,
        senderDevice: human.deviceId,
        senderVerified: true,
        timestamp: Date.now(),
        related: false,
        content: { msgtype: 'm.text', body: 'Hello' }
      })
    ).toMatch(/^[a-f0-9]{64}$/)
  })

  it('executes canonical group invocation once and replays published outcome without re-running model', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'atum-inv-'))
    dirs.push(dir)
    const store = new EncryptedStore(path.join(dir, 'vault.json'), {
      isEncryptionAvailable: () => true,
      encryptString: text => Buffer.from(`fx:${text}`),
      decryptString: bytes => bytes.toString().slice(3)
    })
    const records = localInvocationRecords(store, {
      principal: agent.principal,
      agentPrincipal: agent.agentPrincipal,
      deviceId: agent.deviceId
    })
    const stamp = Date.now()
    const target = { roomId: '!room:test', eventId: '$first' }
    const invocationId = randomUUID()
    const groupLeaseToken = randomUUID()
    const transactionId = randomUUID()
    let models = 0
    let usage = 0
    const requests: Record<string, unknown>[] = []

    const run = () =>
      invokeMatrixHermes(
        {
          context: () => ({ human, agent }),
          store,
          group: { mode: 'meeting', participation: 'joins', ownAgentIds: [agent.userId], dailyTurns: 1 },
          groupLease: { leaseToken: groupLeaseToken },
          groupClaimed: async () => {
            usage += 1
          },
          watch: { id: 'group', roomId: target.roomId, sender: human, since: stamp - 1_000, until: stamp + 60_000 },
          local: { records, lease: { notBefore: stamp + 5_000, turnLimitMs: 1_800_000 } },
          read: async command =>
            command.kind === 'readInvocation'
              ? {
                  ...target,
                  wireType: 'm.room.encrypted',
                  sender: human.userId,
                  senderDevice: 'PHONE',
                  senderVerified: true,
                  timestamp: stamp,
                  related: false,
                  content: { msgtype: 'm.text', body: 'Discuss this' }
                }
              : '$answer-first',
          authorize: async input => {
            requests.push(input)
            const op = String(input.operation)
            return {
              owner: agent.principal,
              payer: agent.principal,
              capability: 'local-hermes-turn',
              agentPrincipal: agent.agentPrincipal,
              agentDevice: agent.deviceId,
              roomId: target.roomId,
              eventId: target.eventId,
              executorId: agent.executorId,
              senderDevice: 'PHONE',
              requestHash: input.requestHash,
              invocationId,
              state: op === 'claim' ? 'claimed' : op === 'dispatch' ? 'dispatched' : 'completed',
              expiresAt: Date.now() + 1_800_000,
              transactionId
            }
          },
          confirm: async () => true,
          prepare: async () => true,
          execute: async () => {
            models += 1
            return { text: 'answer', storedSession: 'fixed-room-session' }
          }
        },
        target,
        new AbortController().signal
      )

    expect(await run()).toEqual({ state: 'published', eventId: '$answer-first' })
    expect(models).toBe(1)
    expect(usage).toBe(1)
    expect(records.route(target.roomId, target.eventId)).toBe('platform')
    expect(await run()).toEqual({ state: 'published', eventId: '$answer-first' })
    expect(models).toBe(1)
    expect(usage).toBe(1)
    expect(requests.every(r => r.protocol === 2 && r.admission === 'automatic')).toBe(true)
    expect(
      matrixGrant(
        {
          owner: agent.principal,
          payer: agent.principal,
          capability: 'local-hermes-turn',
          agentPrincipal: agent.agentPrincipal,
          agentDevice: agent.deviceId,
          roomId: target.roomId,
          invocationId,
          state: 'claimed',
          expiresAt: Date.now() + 60_000
        },
        { agent, binding: { roomId: target.roomId }, capability: 'local-hermes-turn' }
      ).state
    ).toBe('claimed')
  })
})
