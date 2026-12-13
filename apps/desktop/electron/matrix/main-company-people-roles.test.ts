import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import * as oidc from 'openid-client'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { EncryptedStore } from '../encrypted-store'

import { MatrixAccount } from './account'
import { matrixConfigurationKey } from './config'
import {
  handleMatrixCompanyPeopleRolesRead,
  handleMatrixCompanyPeopleRolesUpdate,
  type MatrixCompanyPeopleRolesIpcContext
} from './main-company-people-roles'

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

const COMPANY_ID = '11111111-1111-4111-8111-1111111111aa'
const CHANNEL_ID = '22222222-2222-4222-8222-2222222222bb'
const MEMBER_REF_A = 'A'.repeat(43)
const MEMBER_REF_B = 'B'.repeat(43)
const SNAPSHOT_DIGEST = 'ab'.repeat(32)
const OWNER = { userId: '@alice:test', deviceId: 'DEV_A' }
const OTHER_OWNER = { userId: '@bob:test', deviceId: 'DEV_B' }

const sampleData = {
  schemaVersion: 1 as const,
  companyId: COMPANY_ID,
  viewer: { memberRef: MEMBER_REF_A, role: 'admin' as const },
  snapshotDigest: SNAPSHOT_DIGEST,
  people: [
    {
      memberRef: MEMBER_REF_A,
      role: 'admin' as const,
      channelLeadOf: [{ channelId: CHANNEL_ID, revision: 1 }],
      title: 'Engineering Manager',
      reportsTo: null,
      descriptionRevision: 2
    }
  ]
}

const directories: string[] = []

afterEach(() => {
  directories.splice(0).forEach(directory => rmSync(directory, { recursive: true, force: true }))
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function ipcFixture(): MatrixCompanyPeopleRolesIpcContext {
  const ui = { mainFrame: { url: 'atum-matrix://ui/matrix.html' } }

  return {
    event: { sender: ui, senderFrame: ui.mainFrame },
    ui,
    uiUrl: ui.mainFrame.url,
    enabled: true,
    closing: false,
    available: vi.fn(() => true),
    currentIdentity: vi.fn(() => OWNER)
  }
}

function accountFixture() {
  const directory = mkdtempSync(path.join(tmpdir(), 'atum-people-roles-test-'))
  directories.push(directory)

  const config = {
    issuer: 'https://id.test/',
    server: 'https://matrix.test',
    nativeClientId: 'matrix',
    callbackPort: 21881,
    domain: { nativeClientId: 'domain', resource: 'https://api.test/api/matrix/v1' }
  }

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
      subject: 'alice',
      userId: OWNER.userId,
      deviceId: OWNER.deviceId,
      storageKey: Buffer.alloc(32, 1).toString('base64'),
      accessToken: 'matrix-access',
      refreshToken: 'matrix-refresh',
      domain: {
        issuer: config.issuer,
        subject: 'alice',
        accessToken: 'domain-access-1',
        refreshToken: 'domain-refresh-1',
        sessionId: 'domain-session-1'
      }
    })
  )

  const account = new MatrixAccount(config, store, async () => {})

  return { account, config, store }
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' }
  })
}

describe('main-company-people-roles IPC handlers', () => {
  it.each(['wrong-window', 'child-frame', 'navigated', 'absent'] as const)(
    'rejects %s via requireMatrixCaller before touching account',
    async kind => {
      const context = ipcFixture()
      const read = vi.fn(async () => ({ outcome: 'ok' as const, data: sampleData }))

      if (kind === 'wrong-window') {
        context.event.sender = {}
      }

      if (kind === 'child-frame') {
        context.event.senderFrame = { url: context.uiUrl }
      }

      if (kind === 'navigated') {
        context.ui!.mainFrame.url = 'https://foreign.test'
      }

      if (kind === 'absent') {
        context.ui = undefined
      }

      await expect(
        handleMatrixCompanyPeopleRolesRead(
          { kind: 'company-people-roles-read', companyId: COMPANY_ID },
          { ...context, read }
        )
      ).rejects.toThrow('matrix_ipc_denied')

      expect(context.available).not.toHaveBeenCalled()
      expect(read).not.toHaveBeenCalled()
    }
  )

  it('rejects disabled, closing, malformed envelopes, extra keys, and mismatched identity before calling account', async () => {
    const read = vi.fn(async () => ({ outcome: 'ok' as const, data: sampleData }))
    const updateDescription = vi.fn(async () => ({
      outcome: 'ok' as const,
      companyId: COMPANY_ID,
      description: {
        memberRef: MEMBER_REF_A,
        title: 'Lead',
        reportsTo: MEMBER_REF_B,
        descriptionRevision: 3
      }
    }))

    expect(
      await handleMatrixCompanyPeopleRolesRead(
        { kind: 'company-people-roles-read', companyId: COMPANY_ID },
        { ...ipcFixture(), enabled: false, read }
      )
    ).toEqual({ outcome: 'unavailable' })

    expect(
      await handleMatrixCompanyPeopleRolesUpdate(
        {
          kind: 'company-people-roles-update',
          input: { companyId: COMPANY_ID, memberRef: MEMBER_REF_A, expectedRevision: 2, title: 'Lead' }
        },
        { ...ipcFixture(), closing: true, updateDescription }
      )
    ).toEqual({ outcome: 'unavailable' })

    // Extra keys & forged fields rejected as invalid.
    expect(
      await handleMatrixCompanyPeopleRolesRead(
        { kind: 'company-people-roles-read', companyId: COMPANY_ID, url: 'https://evil.test' },
        { ...ipcFixture(), read }
      )
    ).toEqual({ outcome: 'invalid' })

    expect(
      await handleMatrixCompanyPeopleRolesUpdate(
        {
          kind: 'company-people-roles-update',
          input: {
            companyId: COMPANY_ID,
            memberRef: MEMBER_REF_A,
            expectedRevision: 2,
            title: 'Lead',
            role: 'owner'
          }
        },
        { ...ipcFixture(), updateDescription }
      )
    ).toEqual({ outcome: 'invalid' })

    // Identity fence mismatch rejected as unauthenticated.
    expect(
      await handleMatrixCompanyPeopleRolesRead(
        { kind: 'company-people-roles-read', companyId: COMPANY_ID, identity: OTHER_OWNER },
        { ...ipcFixture(), read }
      )
    ).toEqual({ outcome: 'unauthenticated' })

    expect(
      await handleMatrixCompanyPeopleRolesUpdate(
        {
          kind: 'company-people-roles-update',
          input: { companyId: COMPANY_ID, memberRef: MEMBER_REF_A, expectedRevision: 2, title: 'Lead' },
          identity: OTHER_OWNER
        },
        { ...ipcFixture(), updateDescription }
      )
    ).toEqual({ outcome: 'unauthenticated' })

    expect(read).not.toHaveBeenCalled()
    expect(updateDescription).not.toHaveBeenCalled()
  })

  it('drops in-flight response if identity changes or window starts closing during await', async () => {
    let activeIdentity: { userId: string; deviceId: string } | null = OWNER
    let isClosingFlag = false

    const context: MatrixCompanyPeopleRolesIpcContext = {
      ...ipcFixture(),
      isClosing: () => isClosingFlag,
      currentIdentity: () => activeIdentity
    }

    const readResult = await handleMatrixCompanyPeopleRolesRead(
      { kind: 'company-people-roles-read', companyId: COMPANY_ID, identity: OWNER },
      {
        ...context,
        read: async () => {
          activeIdentity = OTHER_OWNER

          return { outcome: 'ok', data: sampleData }
        }
      }
    )

    expect(readResult).toEqual({ outcome: 'unavailable' })

    activeIdentity = OWNER

    const updateResult = await handleMatrixCompanyPeopleRolesUpdate(
      {
        kind: 'company-people-roles-update',
        input: { companyId: COMPANY_ID, memberRef: MEMBER_REF_A, expectedRevision: 2, title: 'Lead' },
        identity: OWNER
      },
      {
        ...context,
        updateDescription: async () => {
          isClosingFlag = true

          return {
            outcome: 'ok',
            companyId: COMPANY_ID,
            description: {
              memberRef: MEMBER_REF_A,
              title: 'Lead',
              reportsTo: null,
              descriptionRevision: 3
            }
          }
        }
      }
    )

    expect(updateResult).toEqual({ outcome: 'unavailable' })
  })
})

describe('MatrixAccount companyPeopleRolesRead & companyPeopleRolesUpdateDescription', () => {
  it('refreshes token and retries ONCE on 401 for idempotent GET read', async () => {
    const { account } = accountFixture()
    const fetchMock = vi.fn<typeof fetch>()

    vi.mocked(oidc.refreshTokenGrant).mockResolvedValueOnce({
      access_token: 'domain-access-2',
      refresh_token: 'domain-refresh-2',
      expires_in: 300
    } as never)

    fetchMock
      .mockResolvedValueOnce(jsonResponse({ schemaVersion: 1, error: 'unauthenticated' }, 401))
      .mockResolvedValueOnce(jsonResponse(sampleData, 200))

    vi.stubGlobal('fetch', fetchMock)

    const result = await account.companyPeopleRolesRead(COMPANY_ID, AbortSignal.timeout(5_000), OWNER)

    expect(result).toEqual({ outcome: 'ok', data: sampleData })
    expect(oidc.refreshTokenGrant).toHaveBeenCalledTimes(1)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(new Headers(fetchMock.mock.calls[0]![1]?.headers).get('authorization')).toBe('Bearer domain-access-1')
    expect(new Headers(fetchMock.mock.calls[1]![1]?.headers).get('authorization')).toBe('Bearer domain-access-2')
  })

  it('does NOT refresh or retry on 401 for PATCH updateDescription (returns unauthenticated immediately)', async () => {
    const { account } = accountFixture()
    const fetchMock = vi.fn<typeof fetch>(async () =>
      jsonResponse({ schemaVersion: 1, error: 'unauthenticated' }, 401)
    )

    vi.mocked(oidc.refreshTokenGrant).mockClear()
    vi.stubGlobal('fetch', fetchMock)

    const result = await account.companyPeopleRolesUpdateDescription(
      {
        companyId: COMPANY_ID,
        memberRef: MEMBER_REF_A,
        expectedRevision: 2,
        title: 'Staff Engineer'
      },
      AbortSignal.timeout(5_000),
      OWNER
    )

    expect(result).toEqual({ outcome: 'unauthenticated' })
    expect(oidc.refreshTokenGrant).not.toHaveBeenCalled()
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock.mock.calls[0]![1]?.method).toBe('PATCH')
  })

  it('drops in-flight read or patch result if account signs out before response arrives', async () => {
    const { account } = accountFixture()

    const fetchMock = vi.fn<typeof fetch>(async () => {
      account.signOut()

      return jsonResponse(sampleData, 200)
    })

    vi.stubGlobal('fetch', fetchMock)

    const result = await account.companyPeopleRolesRead(COMPANY_ID, AbortSignal.timeout(5_000), OWNER)

    expect(result).toEqual({ outcome: 'unavailable' })
  })
})
