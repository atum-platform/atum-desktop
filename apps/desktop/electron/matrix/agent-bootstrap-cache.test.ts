import { describe, expect, it, vi } from 'vitest'

import { AGENT_MODEL_BOOTSTRAP_PROFILE, type AgentModelBootstrap } from '../work/surface/plan-contract'

import {
  decodeCachedMatrixAvatar,
  MatrixAgentBootstrapCache,
  type MatrixAgentCacheScope
} from './agent-bootstrap-cache'
import type { MatrixAgentDefinitionRecord } from './agent-definition'

const PRINCIPAL_A = '11111111-1111-4111-8111-11111111a001'
const PRINCIPAL_B = '22222222-2222-4222-8222-22222222b002'
const ASSISTANT_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const ASSISTANT_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const DIGEST = 'a'.repeat(64)

const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64'
)

const PNG_DATA_URL = `data:image/png;base64,${PNG_1X1.toString('base64')}`
const AVATAR_URL_A = `https://public-config.example.invalid/storage/v1/object/public/atum-avatars-v1/assistants/principals/${PRINCIPAL_A}/${ASSISTANT_A}/cccccccc-cccc-4ccc-8ccc-cccccccccccc.png`

const SCOPE_A: MatrixAgentCacheScope = {
  homeserver: 'https://matrix.example.test',
  accountKey: 'acct-a',
  userId: '@alice:example.test'
}

const SCOPE_B: MatrixAgentCacheScope = {
  homeserver: 'https://matrix.example.test',
  accountKey: 'acct-b',
  userId: '@bob:example.test'
}

const SCOPE_OTHER_SERVER: MatrixAgentCacheScope = {
  homeserver: 'https://staging.example.test',
  accountKey: 'acct-a',
  userId: '@alice:staging.example.test'
}

function makeRoster(): MatrixAgentDefinitionRecord[] {
  return [
    {
      id: ASSISTANT_A,
      identityId: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
      principal: PRINCIPAL_A,
      isDefault: true,
      lifecycleRevision: 1,
      status: 'active',
      identityRevision: 2,
      definitionRevision: 3,
      displayName: 'Atum Moon',
      avatar: '',
      title: 'Chief of Staff',
      avatarUrl: AVATAR_URL_A,
      matrixUser: '@moon:example.test',
      answering: 'cloud',
      runtime: 'hermes',
      mark: { shape: 'circle', color: 'blue' },
      managedSignupRoomId: '!room-a:example.test'
    },
    {
      id: ASSISTANT_B,
      identityId: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
      principal: PRINCIPAL_B,
      isDefault: false,
      lifecycleRevision: 1,
      status: 'active',
      identityRevision: 1,
      definitionRevision: 1,
      displayName: 'Raymond',
      avatar: '',
      title: 'Researcher',
      avatarUrl: null,
      matrixUser: '@raymond:example.test',
      answering: 'cloud',
      runtime: 'hermes'
    }
  ]
}

function makeBootstrap(principals: readonly string[] = [PRINCIPAL_A]): AgentModelBootstrap {
  return {
    profile: AGENT_MODEL_BOOTSTRAP_PROFILE,
    issuedAt: 1_700_000_000_000,
    snapshotRevision: 7,
    agents: principals.map(agentPrincipal => ({
      agentPrincipal,
      cloudOffer: {
        profile: 'atum.model-choice/1.1',
        agentPrincipal,
        revision: 4,
        policyDigest: DIGEST,
        choice: { v: 2, source: 'atum', model: 'nhat-thuc', effort: 'high' },
        models: [
          {
            alias: 'nhat-thuc',
            providerModel: 'openai/gpt-5.4',
            efforts: ['medium', 'high'],
            defaultEffort: 'medium',
            eligibility: { state: 'ready' }
          }
        ]
      },
      destinations: {
        profile: 'atum.model-choice/1.3',
        agentPrincipal,
        revision: 3,
        policyDigest: DIGEST,
        recommended: { source: 'atum', model: 'nguyet-thuc', effort: 'medium' },
        choices: [{ destination: 'cloud', source: 'atum', model: 'nhat-thuc', effort: 'high' }],
        dailyCap: { dailyProtons: 0, timeZone: 'Asia/Ho_Chi_Minh', warningPercent: 80, counts: 'atum_billed_only' },
        spend: { day: '2026-12-06', usedProtons: 0, state: 'normal', notice: 'none' }
      },
      workSelection: {
        revision: 1,
        selection: null,
        efforts: ['low', 'medium', 'high']
      },
      planEligibility: { plans: [] },
      homePlacementSummary: null
    }))
  }
}

function memoryStore() {
  const data = new Map<string, string>()

  return {
    data,
    store: {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => {
        data.set(key, value)
      },
      removeItem: (key: string) => {
        data.delete(key)
      }
    }
  }
}

describe('MatrixAgentBootstrapCache', () => {
  it('persists and reloads roster, verified CSP-safe avatars, and model bootstrap across cold restarts', () => {
    const { store } = memoryStore()
    const first = new MatrixAgentBootstrapCache(store, 0)

    expect(first.saveRoster(SCOPE_A, makeRoster())).toBe(true)
    expect(first.saveAvatar(SCOPE_A, ASSISTANT_A, AVATAR_URL_A, PNG_DATA_URL)).toBe(true)
    expect(first.saveModelBootstrap(SCOPE_A, makeBootstrap([PRINCIPAL_A]))).toBe(true)

    const restarted = new MatrixAgentBootstrapCache(store, 0)
    const hydrated = restarted.load(SCOPE_A)

    expect(hydrated?.roster?.map(entry => ({
      principal: entry.principal,
      displayName: entry.displayName,
      matrixUser: entry.matrixUser,
      answering: entry.answering,
      runtime: entry.runtime
    }))).toEqual([
      {
        principal: PRINCIPAL_A,
        displayName: 'Atum Moon',
        matrixUser: '@moon:example.test',
        answering: 'cloud',
        runtime: 'hermes'
      },
      {
        principal: PRINCIPAL_B,
        displayName: 'Raymond',
        matrixUser: '@raymond:example.test',
        answering: 'cloud',
        runtime: 'hermes'
      }
    ])
    expect(hydrated?.avatars[ASSISTANT_A]).toEqual({ source: AVATAR_URL_A, dataUrl: PNG_DATA_URL })
    expect(hydrated?.modelBootstrap?.agents).toHaveLength(1)
    expect(hydrated?.modelBootstrap?.agents[0]?.agentPrincipal).toBe(PRINCIPAL_A)
  })

  it('strictly isolates by account and homeserver and erases foreign data on scope switch', () => {
    const { data, store } = memoryStore()
    const cache = new MatrixAgentBootstrapCache(store, 0)

    cache.saveRoster(SCOPE_A, makeRoster())
    cache.saveModelBootstrap(SCOPE_A, makeBootstrap([PRINCIPAL_A]))
    expect(data.size).toBe(1)

    // Different account on same homeserver never sees SCOPE_A and clears disk immediately.
    expect(cache.load(SCOPE_B)).toBeUndefined()
    expect(data.size).toBe(0)

    // Different homeserver never sees SCOPE_A either.
    cache.saveRoster(SCOPE_A, makeRoster())
    expect(cache.load(SCOPE_OTHER_SERVER)).toBeUndefined()
    expect(data.size).toBe(0)
  })

  it('replaces cached roster with an authoritative empty 200 roster and prunes retired avatars', () => {
    const { store } = memoryStore()
    const cache = new MatrixAgentBootstrapCache(store, 0)

    cache.saveRoster(SCOPE_A, makeRoster())
    cache.saveAvatar(SCOPE_A, ASSISTANT_A, AVATAR_URL_A, PNG_DATA_URL)
    expect(cache.avatar(SCOPE_A, ASSISTANT_A, AVATAR_URL_A)?.type).toBe('image/png')
    expect(cache.avatar(SCOPE_A, ASSISTANT_A, 'changed')).toBeUndefined()
    expect(cache.avatar(SCOPE_B, ASSISTANT_A, AVATAR_URL_A)).toBeUndefined()
    expect(cache.load(SCOPE_A)?.roster).toHaveLength(2)
    expect(cache.load(SCOPE_A)?.avatars[ASSISTANT_A]).toBeDefined()

    // Authoritative empty 200 response replaces the cached roster and drops stale avatars.
    expect(cache.saveRoster(SCOPE_A, [])).toBe(true)
    const reloaded = new MatrixAgentBootstrapCache(store, 0).load(SCOPE_A)
    expect(reloaded?.roster).toEqual([])
    expect(reloaded?.avatars).toEqual({})
    expect(cache.saveAvatar(SCOPE_A, ASSISTANT_A, AVATAR_URL_A, PNG_DATA_URL)).toBe(false)
  })

  it('rejects invalid default roles and fences late avatar writes after sign-out or account switch', () => {
    const { store, data } = memoryStore()
    const cache = new MatrixAgentBootstrapCache(store, 0)

    expect(cache.saveRoster(SCOPE_A, makeRoster().slice(1))).toBe(false)
    expect(cache.saveRoster(SCOPE_A, makeRoster())).toBe(true)
    expect(cache.load({ ...SCOPE_A, userId: SCOPE_B.userId })).toBeUndefined()
    expect(cache.saveAvatar(SCOPE_A, ASSISTANT_A, AVATAR_URL_A, PNG_DATA_URL)).toBe(false)
    expect(data.size).toBe(0)
    expect(cache.saveRoster(SCOPE_B, makeRoster())).toBe(true)
    expect(cache.saveAvatar(SCOPE_A, ASSISTANT_A, AVATAR_URL_A, PNG_DATA_URL)).toBe(false)
    expect(cache.load(SCOPE_B)?.avatars).toEqual({})
    cache.clear()
    expect(cache.saveAvatar(SCOPE_B, ASSISTANT_A, AVATAR_URL_A, PNG_DATA_URL)).toBe(false)
    expect(data.size).toBe(0)
  })

  it('merges targeted model-bootstrap updates without wiping previously cached agents', () => {
    const { store } = memoryStore()
    const cache = new MatrixAgentBootstrapCache(store, 0)

    expect(cache.saveModelBootstrap(SCOPE_A, makeBootstrap([PRINCIPAL_A]))).toBe(true)
    expect(cache.saveModelBootstrap(SCOPE_A, makeBootstrap([PRINCIPAL_B]), { targeted: true })).toBe(true)

    const loaded = new MatrixAgentBootstrapCache(store, 0).load(SCOPE_A)
    expect(loaded?.modelBootstrap?.agents.map(entry => entry.agentPrincipal)).toEqual([PRINCIPAL_A, PRINCIPAL_B])
  })

  it('fails closed on corrupted JSON, tampered avatars, and retries deferred clear on storage errors', () => {
    const { data, store } = memoryStore()
    data.set('agent-bootstrap-v1', '{not valid json')
    expect(new MatrixAgentBootstrapCache(store, 0).load(SCOPE_A)).toBeUndefined()

    const cache = new MatrixAgentBootstrapCache(store, 0)
    expect(cache.saveAvatar(SCOPE_A, ASSISTANT_A, AVATAR_URL_A, 'https://evil.example/a.png')).toBe(false)
    expect(cache.saveAvatar(SCOPE_A, ASSISTANT_A, AVATAR_URL_A, 'data:image/png;base64,AAAA')).toBe(false)
    expect(decodeCachedMatrixAvatar(PNG_DATA_URL)?.type).toBe('image/png')

    // Storage failure during clear defers erasure to the next operation.
    let failRemove = true

    const flakyStore = {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => {
        data.set(key, value)
      },
      removeItem: vi.fn((key: string) => {
        if (failRemove) {
          throw new Error('disk_busy')
        }

        data.delete(key)
      })
    }

    const flaky = new MatrixAgentBootstrapCache(flakyStore, 0)
    flaky.saveRoster(SCOPE_A, makeRoster())
    flaky.clear()
    expect(flaky.load(SCOPE_A)).toBeUndefined()

    failRemove = false
    expect(flaky.load(SCOPE_A)).toBeUndefined()
    expect(data.size).toBe(0)
  })
})
