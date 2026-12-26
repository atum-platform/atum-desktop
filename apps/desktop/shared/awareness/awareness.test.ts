import { describe, expect, it, vi } from 'vitest'

import { normalizeAwarenessRevision, sourceKey, validSource } from './normalize'
import { awarenessEvidenceId, AwarenessReader } from './reader'
import type {
  AwarenessEnvelope,
  AwarenessEnvelopeContext,
  AwarenessRevision,
  AwarenessSource,
  AwarenessStore,
  AwarenessTransport
} from './types'

const OP_ID = '11111111-1111-4111-8111-abcdef010101'
const AGENT_ID = '22222222-2222-4222-8222-abcdef020202'
const SUPPRESSION_ID = '33333333-3333-4333-8333-abcdef030303'

const source: AwarenessSource = { kind: 'human_group', id: '!room:test' }

const baseContext = (overrides: Partial<AwarenessEnvelopeContext> = {}): AwarenessEnvelopeContext => ({
  destination: 'managed',
  operationId: OP_ID,
  observedTime: 2_000,
  epoch: 1,
  visibility: 'joined',
  accountFence: false,
  ...overrides
})

const baseRevision = (overrides: Partial<AwarenessRevision> = {}): AwarenessRevision => ({
  source,
  object: { kind: 'message', id: '$msg1', revision: 1 },
  author: { kind: 'human', id: '@member:test' },
  eventTime: 1_000,
  content: { text: 'hello\r\nworld', attachments: [] },
  ...overrides
})

describe('awareness/normalize', () => {
  it('validates strict sources and stable source keys', () => {
    expect(validSource(source)).toBe(true)
    expect(validSource({ ...source, agentPrincipal: AGENT_ID })).toBe(true)
    expect(validSource({ ...source, extra: 1 })).toBe(false)
    expect(validSource({ ...source, agentPrincipal: undefined })).toBe(false)
    expect(validSource(Object.assign(new (class Trap {})(), source))).toBe(false)
    expect(sourceKey(source)).toBe('["human_group","!room:test",null]')
  })

  it('keeps malformed attachment kinds invalid before classifying future parse modes', () => {
    const content = { text: '', attachments: [{ parse: 'future' }] } as unknown as AwarenessRevision['content']

    expect(normalizeAwarenessRevision(baseRevision({ content }), baseContext())).toEqual({ kind: 'invalid' })
    content.attachments[0]!.kind = 'file'
    expect(normalizeAwarenessRevision(baseRevision({ content }), baseContext())).toEqual({ kind: 'unsupported' })
  })

  it.each(['__proto__', 'constructor', 'prototype'])('refuses extra source and provenance key %s', key => {
    expect(validSource({ ...source, [key]: true })).toBe(false)
    const revision = baseRevision({ provenance: { v: 1, google: true, [key]: true } })

    expect(normalizeAwarenessRevision(revision, baseContext({ destination: 'local' }))).toEqual({ kind: 'invalid' })
    expect(normalizeAwarenessRevision(revision, baseContext())).toEqual({ kind: 'blocked', reason: 'google_fence' })
  })

  it('normalizes valid revisions, strips extra keys, and enforces google fence', () => {
    const ok = normalizeAwarenessRevision(
      { ...baseRevision(), source: { ...source, extra: 'drop' } as AwarenessSource },
      baseContext()
    )

    expect(ok.kind).toBe('envelope')

    if (ok.kind === 'envelope') {
      expect(ok.envelope.content.text).toBe('hello\nworld')
      expect(ok.envelope.source).toEqual(source)
      expect(ok.envelope.policy.googleDerived).toBe(false)
    }

    expect(
      normalizeAwarenessRevision(baseRevision({ provenance: { v: 1, google: true } }), baseContext())
    ).toEqual({ kind: 'blocked', reason: 'google_fence' })

    expect(
      normalizeAwarenessRevision(baseRevision({ provenance: { v: 2, google: true } }), baseContext())
    ).toEqual({ kind: 'blocked', reason: 'google_fence' })

    expect(
      normalizeAwarenessRevision(baseRevision({ provenance: { v: 2, google: true } }), baseContext({ destination: 'local' }))
    ).toEqual({ kind: 'invalid' })

    const localGoogle = normalizeAwarenessRevision(
      baseRevision({ provenance: { v: 1, google: true } }),
      baseContext({ destination: 'local' })
    )

    expect(localGoogle.kind).toBe('envelope')

    if (localGoogle.kind === 'envelope') {
      expect(localGoogle.envelope.policy.googleDerived).toBe(true)
    }

    expect(
      normalizeAwarenessRevision(
        baseRevision({ source: { kind: 'drive_file', id: 'file-1' } }),
        baseContext({ accountFence: true })
      )
    ).toEqual({ kind: 'blocked', reason: 'google_fence' })
  })

  it('distinguishes unsupported enum kinds and credentials from invalid payloads', () => {
    expect(
      normalizeAwarenessRevision(
        baseRevision({ source: { kind: 'future_source' as AwarenessSource['kind'], id: '!r:t' } }),
        baseContext()
      )
    ).toEqual({ kind: 'unsupported' })

    expect(
      normalizeAwarenessRevision(
        baseRevision({ object: { kind: 'edit', id: '$e1', revision: 2 } }),
        baseContext()
      )
    ).toEqual({ kind: 'invalid' })

    expect(
      normalizeAwarenessRevision(
        baseRevision({ content: { text: `Bearer ${'a'.repeat(28)}`, attachments: [] } }),
        baseContext()
      )
    ).toEqual({ kind: 'unsupported' })

    expect(
      normalizeAwarenessRevision(
        baseRevision({
          object: { kind: 'redaction', id: '$r1', revision: 2, replaces: '$msg1' },
          content: { text: 'non-empty', attachments: [] }
        }),
        baseContext()
      )
    ).toEqual({ kind: 'invalid' })
  })
})

describe('awareness/reader', () => {
  it('persists state, validates receipts, fence acks, withdrawals, and reopens cleanly', async () => {
    let persisted: unknown = null

    const store: AwarenessStore = {
      read: async () => structuredClone(persisted),
      write: async value => {
        persisted = structuredClone(value)
      }
    }

    const transport: AwarenessTransport = {
      prepare: vi.fn(async () => {}),
      ingest: vi.fn(async (env: AwarenessEnvelope) => ({
        operationId: env.operationId,
        source: env.source,
        object: { kind: env.object.kind, id: env.object.id, revision: env.object.revision },
        state: 'accepted',
        acceptedRevision: env.object.revision
      })),
      withdraw: vi.fn(async req => ({
        withdrawalId: req.withdrawalId,
        state: 'recorded',
        recordedAt: 3_000,
        purgeBy: 4_000,
        suppressionIds: [SUPPRESSION_ID]
      })),
      fence: vi.fn(async notice => ({ active: true, since: notice.since })),
      coverage: vi.fn(async () => {})
    }

    const opts = {
      binding: 'device-binding-1',
      destination: 'managed' as const,
      store,
      transport,
      readAccess: () => ({ active: true, keysAvailable: true, visibility: 'joined' as const, readable: () => true }),
      live: () => true,
      now: () => 2_500
    }

    await expect(AwarenessReader.open(opts)).rejects.toThrow('awareness_store_missing')
    const reader = await AwarenessReader.open({ ...opts, create: true })
    await reader.register(source)
    expect(() => reader.observeFence(Object.create({ v: 1, since: 1 }))).toThrow('awareness_fence_invalid')
    expect(() => reader.withdraw(Object.create({ kind: 'account' }), 'forget')).toThrow('awareness_withdrawal_invalid')

    const cov = await reader.ingest({
      source,
      revisions: [baseRevision()],
      after: null,
      through: 2_000,
      complete: true
    })

    expect(cov.state).toBe('ready')
    expect(cov.processedThrough).toBe(2_000)

    await expect(reader.observeFence({ v: 1, since: 1_500 })).resolves.toBe(true)
    await expect(
      reader.withdraw({ kind: 'fact', evidenceId: awarenessEvidenceId(source, '$msg1') }, 'forget')
    ).resolves.toBe(true)

    // Reopen validates persisted Zod state schema including receipts and withdrawals
    const reopened = await AwarenessReader.open(opts)
    expect(reopened.coverage(source).state).toBe('catching_up')

    // Reject corrupted persisted store fail-closed
    const corrupt = structuredClone(persisted) as Record<string, unknown>
    persisted = { ...corrupt, ['__proto__']: true }
    await expect(AwarenessReader.open(opts)).rejects.toThrow('awareness_store_invalid')
    corrupt.extra = true
    persisted = corrupt
    await expect(AwarenessReader.open(opts)).rejects.toThrow('awareness_store_invalid')
  })
})
