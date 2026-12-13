import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import * as oidc from 'openid-client'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { EncryptedStore } from '../encrypted-store'

import { MatrixAccount } from './account'
import { matrixConfigurationKey } from './config'

vi.mock('./authorization', () => ({ authorizeNative: vi.fn() }))
vi.mock('openid-client', () => ({
  discovery: vi.fn(async (_url, clientId) => ({ clientId })),
  None: () => ({}),
  allowInsecureRequests: () => {},
  refreshTokenGrant: vi.fn(),
  tokenRevocation: vi.fn(async () => {}),
  ResponseBodyError: class extends Error {
    constructor(public error: string) {
      super(error)
    }
  }
}))

const directories: string[] = []

afterEach(() => {
  directories.splice(0).forEach(directory => rmSync(directory, { recursive: true, force: true }))
  vi.resetAllMocks()
  vi.unstubAllGlobals()
})

const CONFIG = {
  issuer: 'https://id.test/',
  server: 'https://matrix.test',
  nativeClientId: 'matrix',
  callbackPort: 21881,
  domain: { nativeClientId: 'domain', resource: 'https://api.test/api/matrix/v1' }
}

const ROOM_ID = '!personal1:chat.example'
const REQUEST_ID = '11111111-1111-4111-8111-1111111111aa'

function createAccount(userId = '@alice:test', deviceId = 'DEV_A') {
  const directory = mkdtempSync(path.join(tmpdir(), 'atum-chat-memory-account-test-'))

  directories.push(directory)

  const store = new EncryptedStore(path.join(directory, 'vault.json'), {
    isEncryptionAvailable: () => true,
    encryptString: value => Buffer.from(value),
    decryptString: value => value.toString()
  })

  store.setItem(
    'matrix-account',
    JSON.stringify({
      version: 1,
      configurationKey: matrixConfigurationKey(CONFIG),
      issuer: CONFIG.issuer,
      subject: userId.slice(1).split(':')[0],
      userId,
      deviceId,
      storageKey: Buffer.alloc(32, 1).toString('base64'),
      accessToken: 'matrix-access',
      refreshToken: 'matrix-refresh',
      domain: {
        issuer: CONFIG.issuer,
        subject: userId.slice(1).split(':')[0],
        accessToken: 'domain-access-1',
        refreshToken: 'domain-refresh-1',
        sessionId: 'domain-session-1'
      }
    })
  )

  return { account: new MatrixAccount(CONFIG, store, async () => {}), store }
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' }
  })
}

describe('MatrixAccount.chatMemory account fencing and 401 retry policy', () => {
  it('refuses mismatched identity without hitting network', async () => {
    const { account } = createAccount()
    const fetchSpy = vi.fn()

    vi.stubGlobal('fetch', fetchSpy)

    expect(
      await account.chatMemory({ op: 'list' }, AbortSignal.timeout(5_000), {
        userId: '@bob:test',
        deviceId: 'DEV_B'
      })
    ).toEqual({ outcome: 'unauthorized' })
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('refreshes domain token once and retries idempotent GET reads (list and readRoom) on 401', async () => {
    const { account } = createAccount()

    vi.mocked(oidc.refreshTokenGrant).mockResolvedValueOnce({
      access_token: 'domain-access-2',
      refresh_token: 'domain-refresh-2'
    } as never)

    const room = {
      roomId: ROOM_ID,
      eligible: true,
      capability: { enforced: true },
      state: 'excluded',
      generation: 1,
      enforcement: 'confirmed',
      knowledgeBase: 'purged'
    }

    const fetchSpy = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ error: 'unauthorized' }, 401))
      .mockResolvedValueOnce(jsonResponse(room, 200))

    vi.stubGlobal('fetch', fetchSpy)

    expect(
      await account.chatMemory({ op: 'readRoom', roomId: ROOM_ID }, AbortSignal.timeout(5_000), {
        userId: '@alice:test',
        deviceId: 'DEV_A'
      })
    ).toEqual({ outcome: 'ok', room })

    expect(fetchSpy).toHaveBeenCalledTimes(2)
    expect(new Headers(fetchSpy.mock.calls[0]![1]?.headers).get('authorization')).toBe('Bearer domain-access-1')
    expect(new Headers(fetchSpy.mock.calls[1]![1]?.headers).get('authorization')).toBe('Bearer domain-access-2')
  })

  it('NEVER silently re-issues PUT mutations after 401 unauthorized', async () => {
    const { account } = createAccount()
    const fetchSpy = vi.fn(async () => jsonResponse({ error: 'unauthorized' }, 401))

    vi.stubGlobal('fetch', fetchSpy)

    expect(
      await account.chatMemory(
        {
          op: 'set',
          input: {
            v: 1,
            roomId: ROOM_ID,
            excluded: true,
            expectedGeneration: 0,
            requestId: REQUEST_ID
          }
        },
        AbortSignal.timeout(5_000),
        { userId: '@alice:test', deviceId: 'DEV_A' }
      )
    ).toEqual({ outcome: 'unauthorized' })

    expect(fetchSpy).toHaveBeenCalledTimes(1)
    expect(oidc.refreshTokenGrant).not.toHaveBeenCalled()
  })

  it('drops in-flight response and returns unknown/unavailable when signed out mid-request', async () => {
    const { account } = createAccount()
    let resolveFetch!: (response: Response) => void

    vi.stubGlobal(
      'fetch',
      vi.fn(
        () =>
          new Promise<Response>(resolve => {
            resolveFetch = resolve
          })
      )
    )

    const pending = account.chatMemory({ op: 'list' }, AbortSignal.timeout(5_000), {
      userId: '@alice:test',
      deviceId: 'DEV_A'
    })

    await vi.waitFor(() => {
      expect(resolveFetch).toBeTypeOf('function')
    })

    await account.signOut()
    resolveFetch(jsonResponse({ v: 1, revision: 1, rooms: [] }, 200))

    expect(await pending).toEqual({ outcome: 'unknown', reason: 'unavailable' })
  })
})
