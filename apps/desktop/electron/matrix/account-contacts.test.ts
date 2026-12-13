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

const CONTACT_ID = '0b6f5c9b-1c2d-4e5f-8a9b-0c1d2e3f4a5b'

function createAccount(userId = '@alice:test', deviceId = 'DEV_A') {
  const directory = mkdtempSync(path.join(tmpdir(), 'atum-contacts-account-test-'))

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

describe('MatrixAccount.contacts fencing and 401 retry policy (Sol P1 #2)', () => {
  it('NEVER resends POST/PATCH/DELETE mutations after 401 unauthenticated', async () => {
    const { account } = createAccount()
    const fetchSpy = vi.fn(async () => jsonResponse({ schemaVersion: 1, error: 'unauthenticated' }, 401))

    vi.stubGlobal('fetch', fetchSpy)
    const signal = AbortSignal.timeout(5_000)

    expect(
      await account.contacts(
        {
          op: 'save',
          input: {
            schemaVersion: 1,
            expectedBookRevision: 0,
            subject: { matrixUser: '@binh:chat.example' },
            alias: 'B\u00ecnh'
          }
        },
        signal,
        { userId: '@alice:test', deviceId: 'DEV_A' }
      )
    ).toEqual({ outcome: 'unauthenticated' })

    expect(
      await account.contacts(
        {
          op: 'update',
          contactId: CONTACT_ID,
          input: { schemaVersion: 1, expectedRevision: 1, note: 'Updated' }
        },
        signal,
        { userId: '@alice:test', deviceId: 'DEV_A' }
      )
    ).toEqual({ outcome: 'unauthenticated' })

    expect(
      await account.contacts(
        {
          op: 'remove',
          contactId: CONTACT_ID,
          input: { schemaVersion: 1, expectedRevision: 1 }
        },
        signal,
        { userId: '@alice:test', deviceId: 'DEV_A' }
      )
    ).toEqual({ outcome: 'unauthenticated' })

    // Exactly 1 fetch per mutation (never refreshed or re-issued).
    expect(fetchSpy).toHaveBeenCalledTimes(3)
    expect(oidc.refreshTokenGrant).not.toHaveBeenCalled()
  })

  it('refreshes domain token once and retries idempotent GET reads on 401', async () => {
    const { account } = createAccount()

    vi.mocked(oidc.refreshTokenGrant).mockResolvedValueOnce({
      access_token: 'domain-access-2',
      refresh_token: 'domain-refresh-2'
    } as never)

    const fetchSpy = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ schemaVersion: 1, error: 'unauthenticated' }, 401))
      .mockResolvedValueOnce(jsonResponse({ schemaVersion: 1, bookRevision: 2, contacts: [] }, 200))

    vi.stubGlobal('fetch', fetchSpy)

    expect(
      await account.contacts({ op: 'list' }, AbortSignal.timeout(5_000), { userId: '@alice:test', deviceId: 'DEV_A' })
    ).toEqual({
      outcome: 'ok',
      bookRevision: 2,
      contacts: []
    })

    expect(fetchSpy).toHaveBeenCalledTimes(2)
    expect(new Headers(fetchSpy.mock.calls[0]![1]?.headers).get('authorization')).toBe('Bearer domain-access-1')
    expect(new Headers(fetchSpy.mock.calls[1]![1]?.headers).get('authorization')).toBe('Bearer domain-access-2')
  })

  it('drops in-flight response and returns unavailable when signed out mid-request', async () => {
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

    const pending = account.contacts({ op: 'list' }, AbortSignal.timeout(5_000), {
      userId: '@alice:test',
      deviceId: 'DEV_A'
    })

    await vi.waitFor(() => {
      expect(resolveFetch).toBeTypeOf('function')
    })

    await account.signOut()
    resolveFetch(jsonResponse({ schemaVersion: 1, bookRevision: 1, contacts: [] }, 200))

    expect(await pending).toEqual({ outcome: 'unavailable' })
  })
})
