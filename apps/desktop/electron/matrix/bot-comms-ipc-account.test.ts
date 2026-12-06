import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import * as oidc from 'openid-client'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { EncryptedStore } from '../encrypted-store'

import { MatrixAccount } from './account'
import { MatrixAgentAttributionError } from './agent-attribution'
import { matrixConfigurationKey } from './config'
import { MatrixGuestIntroError } from './guest-intro'
import {
  handleMatrixAgentAttributionRequest,
  handleMatrixGuestIntroRequest,
  handleMatrixGuestListRequest,
  handleMatrixGuestSetRequest,
  handleMatrixPeerBotRequest
} from './main-bot-comms'
import { MatrixPeerBotError } from './peer-bots'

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

const config = {
  issuer: 'https://id.test/',
  server: 'https://matrix.test',
  nativeClientId: 'matrix',
  callbackPort: 21881,
  domain: { nativeClientId: 'domain', resource: 'https://api.test/api/matrix/v1' }
}

const assistantId = '00000000-0000-4000-8000-aaaaaaaa1111'
const agentMxid = '@agent-0123456789abcdef0123:test'
const uiUrl = 'atum-matrix://ui/index.html'

function createAccount(userId = '@alice:test', deviceId = 'DEV_A') {
  const directory = mkdtempSync(path.join(tmpdir(), 'atum-bot-comms-test-'))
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
      configurationKey: matrixConfigurationKey(config),
      issuer: config.issuer,
      subject: userId.slice(1).split(':')[0],
      userId,
      deviceId,
      storageKey: Buffer.alloc(32, 1).toString('base64'),
      accessToken: 'matrix-access',
      refreshToken: 'matrix-refresh',
      domain: {
        issuer: config.issuer,
        subject: userId.slice(1).split(':')[0],
        accessToken: 'domain-access-1',
        refreshToken: 'domain-refresh-1',
        sessionId: 'domain-session-1'
      }
    })
  )

  return { account: new MatrixAccount(config, store, async () => {}), store }
}

function callerFixture() {
  const mainFrame = { url: uiUrl }
  const ui = { mainFrame }
  const event = { sender: ui, senderFrame: mainFrame }

  return { event, ui }
}

describe('bot comms IPC policy & account-generation fencing', () => {
  it('rejects non-main-frame callers and malformed IPC payloads', async () => {
    const { event, ui } = callerFixture()

    await expect(
      handleMatrixAgentAttributionRequest(
        { kind: 'agent-attribution', mxids: [agentMxid] },
        {
          event: { sender: ui, senderFrame: { url: 'https://evil.test' } },
          ui,
          uiUrl,
          closing: false,
          available: () => true,
          currentIdentity: () => ({ userId: '@alice:test', deviceId: 'DEV_A' }),
          lookup: vi.fn()
        }
      )
    ).rejects.toThrow('matrix_ipc_denied')

    const lookup = vi.fn()

    const invalid = await handleMatrixAgentAttributionRequest(
      { kind: 'agent-attribution', mxids: ['@human:test'] },
      {
        event,
        ui,
        uiUrl,
        closing: false,
        available: () => true,
        currentIdentity: () => ({ userId: '@alice:test', deviceId: 'DEV_A' }),
        lookup
      }
    )

    expect(invalid).toEqual({ ok: false, code: 'invalid' })
    expect(lookup).not.toHaveBeenCalled()
  })

  it('refuses stale renderer views whose identity (userId or deviceId) does not match active account', async () => {
    const { event, ui } = callerFixture()
    const lookup = vi.fn()
    const list = vi.fn()
    const send = vi.fn()
    const set = vi.fn()
    const peerReq = vi.fn()

    const currentIdentity = () => ({ userId: '@bob:test', deviceId: 'DEV_B' })
    const staleAlice = { userId: '@alice:test', deviceId: 'DEV_A' }
    const staleDevice = { userId: '@bob:test', deviceId: 'DEV_OLD' }

    expect(
      await handleMatrixAgentAttributionRequest(
        { kind: 'agent-attribution', mxids: [agentMxid], identity: staleAlice },
        { event, ui, uiUrl, closing: false, available: () => true, currentIdentity, lookup }
      )
    ).toEqual({ ok: false, code: 'authentication' })

    expect(
      await handleMatrixGuestListRequest(
        { kind: 'guest-list', assistantId, identity: staleDevice },
        { event, ui, uiUrl, closing: false, available: () => true, currentIdentity, list }
      )
    ).toEqual({ ok: false, code: 'authentication' })

    expect(
      await handleMatrixGuestIntroRequest(
        {
          kind: 'guest-intro',
          input: { assistantId, mxid: '@carol:test', monthlyMicroUsd: 1000, introMessage: 'Hi' },
          identity: staleAlice
        },
        { event, ui, uiUrl, closing: false, available: () => true, currentIdentity, send }
      )
    ).toEqual({ ok: false, code: 'authentication' })

    expect(
      await handleMatrixGuestSetRequest(
        {
          kind: 'guest-set',
          input: {
            assistantId,
            mxid: '@carol:test',
            room: '!room:test',
            enabled: false,
            monthlyMicroUsd: 1000
          },
          identity: staleAlice
        },
        { event, ui, uiUrl, closing: false, available: () => true, currentIdentity, set }
      )
    ).toEqual({ ok: false, code: 'authentication' })

    expect(
      await handleMatrixPeerBotRequest(
        { kind: 'peer-bots', input: { action: 'list', assistantId }, identity: staleAlice },
        { event, ui, uiUrl, closing: false, available: () => true, currentIdentity, request: peerReq }
      )
    ).toEqual({ ok: false, code: 'authentication' })

    expect(lookup).not.toHaveBeenCalled()
    expect(list).not.toHaveBeenCalled()
    expect(send).not.toHaveBeenCalled()
    expect(set).not.toHaveBeenCalled()
    expect(peerReq).not.toHaveBeenCalled()
  })

  it('refreshes domain token once on 401 and fences in-flight calls against account switch/sign-out', async () => {
    const { account } = createAccount('@alice:test', 'DEV_A')

    vi.mocked(oidc.refreshTokenGrant).mockResolvedValueOnce({
      access_token: 'domain-access-2',
      refresh_token: 'domain-refresh-2'
    } as never)

    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: 'matrix_401' }), { status: 401 }))
      .mockResolvedValueOnce(
        Response.json({
          agents: {
            [agentMxid]: {
              ownerMxid: '@bob:test',
              ownerDisplayName: 'Bob',
              assistantDisplayName: 'Atum',
              kind: 'assistant'
            }
          }
        })
      )

    vi.stubGlobal('fetch', fetcher)

    const resolved = await account.agentAttribution([agentMxid], AbortSignal.timeout(2000), {
      userId: '@alice:test',
      deviceId: 'DEV_A'
    })

    expect(resolved[agentMxid]?.ownerDisplayName).toBe('Bob')
    expect(fetcher).toHaveBeenCalledTimes(2)
    expect(fetcher.mock.calls[1][1]?.headers).toMatchObject({ Authorization: 'Bearer domain-access-2' })

    // Stale identity check directly on account rejects before any network call
    await expect(
      account.guestList(assistantId, AbortSignal.timeout(2000), { userId: '@other:test', deviceId: 'DEV_X' })
    ).rejects.toSatisfy(
      (error: unknown) => error instanceof MatrixGuestIntroError && error.code === 'authentication'
    )

    // In-flight request aborted/fenced when signOut bumps account generation
    let releaseFetch!: (response: Response) => void

    const pendingFetch = new Promise<Response>(resolve => {
      releaseFetch = resolve
    })

    vi.stubGlobal('fetch', vi.fn(() => pendingFetch))

    const inFlight = account.peerBots(
      { action: 'list', assistantId },
      AbortSignal.timeout(5000),
      { userId: '@alice:test', deviceId: 'DEV_A' }
    )

    // Wait a microtask so fetch has started, then sign out
    await Promise.resolve()
    await Promise.resolve()
    await account.signOut()

    releaseFetch(Response.json({ rooms: [] }))

    await expect(inFlight).rejects.toSatisfy(
      (error: unknown) => error instanceof MatrixPeerBotError && error.code === 'cancelled'
    )
  })

  it('rejects self-targeting ownerMxid in account guestIntro and peerBots before network', async () => {
    const { account } = createAccount('@alice:test', 'DEV_A')
    const fetcher = vi.fn()
    vi.stubGlobal('fetch', fetcher)

    await expect(
      account.guestIntro(
        { assistantId, mxid: '@alice:test', monthlyMicroUsd: 1000, introMessage: 'Hi self' },
        AbortSignal.timeout(2000)
      )
    ).rejects.toSatisfy(
      (error: unknown) => error instanceof MatrixGuestIntroError && error.code === 'invalid'
    )

    await expect(
      account.peerBots(
        { action: 'propose', assistantId, requestId: 'req-1', peerOwnerMxid: '@alice:test' },
        AbortSignal.timeout(2000)
      )
    ).rejects.toSatisfy((error: unknown) => error instanceof MatrixPeerBotError && error.code === 'invalid')

    await expect(
      account.agentAttribution(['@alice:test'], AbortSignal.timeout(2000))
    ).rejects.toSatisfy(
      (error: unknown) => error instanceof MatrixAgentAttributionError && error.code === 'invalid'
    )

    expect(fetcher).not.toHaveBeenCalled()
  })
})
