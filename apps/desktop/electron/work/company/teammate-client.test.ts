import { sign as cryptoSign, generateKeyPairSync, randomUUID } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  COMPANY_WORK_ASSERTION_TYP,
  COMPANY_WORK_AUTH_SCHEME,
  COMPANY_WORK_CONTRACT,
  COMPANY_WORK_CONTRACT_HEADER,
  COMPANY_WORK_DOOR_PREFIX,
  COMPANY_WORK_LIMITS,
  companyWorkActionBytes,
  companyWorkKeyId,
  companyWorkSha256Hex,
  companyWorkSignedBytes,
  type CompanyWorkTeammateErrorCode,
  isReservedCompanyWorkIpcAttempt,
  parseMatrixCompanyWorkRequest
} from '../../../shared/company-work'
import type { DeviceSigner } from '../../matrix/device/device-key'
import { workSessionPaths } from '../session/paths'

import { verifyCompanyWorkDeviceSignature } from './crypto'
import { writeCompanyCustodyLock, writeSignedCompanySyncContext } from './custody'
import {
  computeCompanyWorkRootDigest,
  computeCompanyWorkWorkspaceDigest,
  readCompanyWorkEligibleLocalProjects,
  resolveCompanyWorkDesignationTarget
} from './designation-target'
import { createCompanyWorkIpcDispatcher } from './ipc'
import {
  CompanyWorkTeammateClient,
  mapDoorRefusalToTeammateError,
  mapPlatformRefusalToTeammateError
} from './teammate-client'

const COMPANY_ID = 'c1111111-1111-4111-8111-a11111111111'
const OTHER_COMPANY_ID = 'c1111111-1111-4111-8111-a11111111199'
const PROJECT_ID = 'c2222222-2222-4222-8222-a22222222222'
const DESIGNATION_ID = 'c3333333-3333-4333-8333-a33333333333'
const HOME_ID = 'c4444444-4444-4444-8444-a44444444444'
const HOST_DEVICE_ID = 'c5555555-5555-4555-8555-a55555555551'
const CLIENT_DEVICE_ID = 'c6666666-6666-4666-8666-a66666666661'
const ENV_ID = 'c7777777-7777-4777-8777-a77777777777'
const MEMBER_REF = 'mref_alice_company_work_test_00000000000001'
const OTHER_MEMBER_REF = 'mref_bob_company_work_test_0000000000000002'
const PLATFORM_ORIGIN = 'https://shell.atum.test'
const DOOR_ORIGIN = 'https://door.atum.test'
const THREAD_ID = 'thr_company_01'
const REQUEST_ID = 'req_cw_01'
const RUN_ID = 'run_cw_01'
const SAMPLE_CURSOR = `eyJraW5kIjoiaGlzdG9yeSJ9.${'a'.repeat(43)}`
const SAMPLE_EVENTS_CURSOR = `eyJraW5kIjoiZXZlbnRzIn0.${'b'.repeat(43)}`

const tempDirs: string[] = []
const closeables: Array<() => Promise<void>> = []

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  tempDirs.push(dir)

  return dir
}

afterEach(async () => {
  while (closeables.length > 0) {
    const close = closeables.pop()!
    await close().catch(() => undefined)
  }

  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!
    rmSync(dir, { recursive: true, force: true })
  }
})

function createSoftwareDeviceSigner() {
  const idPair = generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
  const appPair = generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
  const idSpki = idPair.publicKey.export({ type: 'spki', format: 'der' })
  const appSpki = appPair.publicKey.export({ type: 'spki', format: 'der' })
  const idJwk = idPair.publicKey.export({ format: 'jwk' }) as { kty: 'EC'; crv: 'P-256'; x: string; y: string }
  const idKid = companyWorkKeyId(idSpki)
  const appKid = companyWorkKeyId(appSpki)

  const signer: DeviceSigner = {
    publicKeys: async () => ({
      identity: { kid: idKid, spki: idSpki.toString('base64url') },
      approval: { kid: appKid, spki: appSpki.toString('base64url') }
    }),
    signIdentity: async bytes => ({
      kid: idKid,
      sig: cryptoSign('sha256', Buffer.from(bytes), {
        key: idPair.privateKey,
        dsaEncoding: 'ieee-p1363'
      }).toString('base64url')
    }),
    signEnrollment: async bytes => ({
      kid: appKid,
      sig: cryptoSign('sha256', Buffer.from(bytes), {
        key: appPair.privateKey,
        dsaEncoding: 'ieee-p1363'
      }).toString('base64url')
    }),
    approve: async bytes => ({
      kid: appKid,
      sig: cryptoSign('sha256', Buffer.from(bytes), {
        key: appPair.privateKey,
        dsaEncoding: 'ieee-p1363'
      }).toString('base64url')
    })
  }

  return { signer, idSpkiB64u: idSpki.toString('base64url'), idKid, idJwk }
}

function createEd25519Issuer() {
  const pair = generateKeyPairSync('ed25519')
  const spki = pair.publicKey.export({ type: 'spki', format: 'der' })
  const kid = companyWorkKeyId(spki)

  const signJwt = (claims: Record<string, unknown>): string => {
    const headerB64 = Buffer.from(
      JSON.stringify({ alg: 'EdDSA', typ: COMPANY_WORK_ASSERTION_TYP, kid }),
      'utf8'
    ).toString('base64url')
    const payloadB64 = Buffer.from(JSON.stringify(claims), 'utf8').toString('base64url')
    const input = `${headerB64}.${payloadB64}`
    const sigB64 = cryptoSign(null, Buffer.from(input, 'ascii'), pair.privateKey).toString('base64url')

    return `${input}.${sigB64}`
  }

  return { kid, signJwt }
}

async function startHttpServer(
  handler: (req: IncomingMessage, res: ServerResponse, rawBody: string) => void | Promise<void>
): Promise<{ origin: string }> {
  const server = createServer((req, res) => {
    const chunks: Buffer[] = []
    req.on('data', chunk => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)))
    req.on('end', () => {
      const body = Buffer.concat(chunks).toString('utf8')
      void Promise.resolve(handler(req, res, body)).catch(() => {
        res.statusCode = 500
        res.end(JSON.stringify({ error: 'unavailable' }))
      })
    })
  })

  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  const port = (server.address() as AddressInfo).port
  closeables.push(() => new Promise(resolve => server.close(() => resolve())))

  return { origin: `http://127.0.0.1:${port}` }
}

function createRoutingFetch(routes: Record<string, string>): typeof fetch {
  return (input, init) => {
    const rawUrl = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url

    for (const [virtualOrigin, realOrigin] of Object.entries(routes)) {
      if (rawUrl.startsWith(virtualOrigin)) {
        return fetch(`${realOrigin}${rawUrl.slice(virtualOrigin.length)}`, init)
      }
    }

    return fetch(input, init)
  }
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.statusCode = status
  res.setHeader('content-type', 'application/json; charset=utf-8')
  res.end(JSON.stringify(body))
}

function makeWireSummary(overrides: Record<string, unknown> = {}) {
  return {
    companyId: COMPANY_ID,
    contract: COMPANY_WORK_CONTRACT,
    workEnabled: true,
    allowOnce: false,
    callerRole: 'member',
    callerAuthority: 'reply',
    projectAccess: 'on_project',
    spend: null,
    host: {
      designationId: DESIGNATION_ID,
      designationEpoch: 2,
      agen: 5,
      homeId: HOME_ID,
      companyProjectId: PROJECT_ID,
      projectName: 'Atlas',
      state: 'active',
      suspendReason: null,
      eraseAuthorized: false,
      memberAuthority: 'reply',
      lastSyncAt: '2026-12-14T01:00:00Z',
      online: true,
      endpoint: DOOR_ORIGIN
    },
    ...overrides
  }
}

function makeWireRow(overrides: Record<string, unknown> = {}) {
  return {
    id: THREAD_ID,
    title: 'Fix settlement race',
    project: 'Atlas',
    branch: 'feat/settlement-fix',
    state: 'needs_you',
    steps: 4,
    elapsedMs: 120_000,
    updatedAt: '2026-12-14T01:00:00Z',
    diff: { files: 1, additions: 3, deletions: 1 },
    pending: { id: REQUEST_ID, kind: 'approval', createdAt: '2026-12-14T00:59:55Z' },
    pendingCount: 1,
    ...overrides
  }
}

function makeWireThreadDetail(overrides: Record<string, unknown> = {}) {
  return {
    view: 'view:1:2:3',
    companyBinding: { designation: DESIGNATION_ID, homeId: HOME_ID },
    row: makeWireRow(),
    activeRunId: RUN_ID,
    items: [
      { id: 'msg_01', at: '2026-12-14T00:59:30Z', type: 'message', role: 'owner', text: 'Check the test.' },
      {
        id: 'msg_02',
        at: '2026-12-14T00:59:35Z',
        type: 'message',
        role: 'member',
        actor: {
          ref: OTHER_MEMBER_REF,
          role: 'member',
          authority: 'reply',
          via: 'desktop',
          ticket: randomUUID(),
          stampedAt: '2026-12-14T00:59:35Z'
        },
        text: 'Looking now.'
      },
      {
        id: 'msg_03',
        at: '2026-12-14T00:59:38Z',
        type: 'message',
        role: 'member',
        actor: {
          ref: null,
          role: 'member',
          authority: 'reply',
          via: 'desktop',
          ticket: randomUUID(),
          stampedAt: '2026-12-14T00:59:38Z'
        },
        text: 'From erased teammate.'
      },
      { id: 'msg_04', at: '2026-12-14T00:59:40Z', type: 'message', role: 'assistant', text: 'Done.' },
      {
        id: 'q_01',
        at: '2026-12-14T00:59:45Z',
        type: 'queued_reply',
        state: 'queued',
        actor: {
          ref: MEMBER_REF,
          role: 'member',
          authority: 'reply',
          via: 'desktop',
          ticket: randomUUID(),
          stampedAt: '2026-12-14T00:59:45Z'
        },
        text: 'Queued follow-up.'
      },
      {
        id: REQUEST_ID,
        at: '2026-12-14T00:59:55Z',
        type: 'request',
        kind: 'approval',
        status: 'pending',
        decision: null,
        resolver: null,
        delivery: null,
        remote: { allow: false, deny: true, answer: false, reason: 'review_on_host' }
      }
    ],
    older: SAMPLE_CURSOR,
    events: SAMPLE_EVENTS_CURSOR,
    ...overrides
  }
}

describe('CompanyWorkTeammateClient + IPC + DesignationTarget (D1-teammate)', () => {
  it('stays strictly default OFF with zero Shell/Door network calls when flag or capability is off', async () => {
    const fetchSpy = vi.fn()
    const rosterSpy = vi.fn()
    const { signer } = createSoftwareDeviceSigner()

    const flagOffClient = new CompanyWorkTeammateClient({
      isEnabled: () => false,
      capabilityFor: () => ({ capable: true, entitled: true, enabled: true, allowOnce: false as const }),
      platformResourceUrl: () => `${PLATFORM_ORIGIN}/api/matrix/v1`,
      bearer: async () => 'tok-1',
      deviceIdentity: () => ({ deviceServiceId: CLIENT_DEVICE_ID, enrollmentEpoch: 1 }),
      deviceSigner: () => signer,
      readCompanyRoster: rosterSpy,
      fetch: fetchSpy as unknown as typeof fetch
    })

    expect(await flagOffClient.summary(COMPANY_ID)).toEqual({ ok: false, code: 'capability_off' })
    expect(await flagOffClient.roster(COMPANY_ID)).toEqual({ ok: true, value: { names: null } })
    expect(await flagOffClient.threads(COMPANY_ID)).toEqual({ ok: false, code: 'capability_off' })
    expect(await flagOffClient.thread(COMPANY_ID, THREAD_ID)).toEqual({ ok: false, code: 'capability_off' })
    expect(await flagOffClient.diff(COMPANY_ID, THREAD_ID, 1)).toEqual({ ok: false, code: 'capability_off' })
    expect(await flagOffClient.reply(COMPANY_ID, THREAD_ID, 'hi', randomUUID())).toEqual({
      ok: false,
      code: 'capability_off'
    })
    expect(await flagOffClient.deny(COMPANY_ID, THREAD_ID, REQUEST_ID, randomUUID())).toEqual({
      ok: false,
      code: 'capability_off'
    })
    expect(await flagOffClient.stop(COMPANY_ID, THREAD_ID, RUN_ID, randomUUID())).toEqual({
      ok: false,
      code: 'capability_off'
    })
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(rosterSpy).not.toHaveBeenCalled()

    const capOffClient = new CompanyWorkTeammateClient({
      isEnabled: () => true,
      capabilityFor: () => ({ capable: false, entitled: false, enabled: false, allowOnce: false }),
      platformResourceUrl: () => `${PLATFORM_ORIGIN}/api/matrix/v1`,
      bearer: async () => 'tok-1',
      deviceIdentity: () => ({ deviceServiceId: CLIENT_DEVICE_ID, enrollmentEpoch: 1 }),
      deviceSigner: () => signer,
      readCompanyRoster: rosterSpy,
      fetch: fetchSpy as unknown as typeof fetch
    })

    expect(await capOffClient.summary(COMPANY_ID)).toEqual({ ok: false, code: 'capability_off' })
    expect(await capOffClient.threads(COMPANY_ID)).toEqual({ ok: false, code: 'capability_off' })
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('completes end-to-end Shell + Door flow: summary, roster, signed read assertion, threads, detail, diff, Reply, Deny, Stop', async () => {
    const { signer, idSpkiB64u, idKid, idJwk } = createSoftwareDeviceSigner()
    const issuer = createEd25519Issuer()
    let nowMs = Date.UTC(2026, 11, 14, 1, 0, 0)
    const nowSec = Math.floor(nowMs / 1000)

    let mintCalls = 0
    const seenTicketIds: string[] = []
    const seenDigests: string[] = []
    let mismatch = false
    const seenDoorActions: Array<{ path: string; actionId: string }> = []
    let seenCursorQuery: string | null = null
    let bearerRefreshCount = 0

    const shellServer = await startHttpServer((req, res, rawBody) => {
      expect(req.headers[COMPANY_WORK_CONTRACT_HEADER]).toBe('1')

      if (req.headers.authorization === 'Bearer stale-token') {
        sendJson(res, 401, { error: 'grant_superseded' })

        return
      }

      expect(req.headers.authorization).toBe('Bearer fresh-token')

      if (req.method === 'GET' && req.url === `/api/matrix/v1/companies/${COMPANY_ID}/work`) {
        sendJson(res, 200, makeWireSummary())

        return
      }

      if (req.method === 'POST' && req.url === `/api/matrix/v1/companies/${COMPANY_ID}/work/assertion`) {
        mintCalls += 1
        const parsed = JSON.parse(rawBody) as { body: Record<string, unknown>; sig: string }
        const bytes = companyWorkSignedBytes('MintRequest', parsed.body)
        expect(verifyCompanyWorkDeviceSignature(idSpkiB64u, bytes, parsed.sig)).toBe(true)

        const exp = nowSec + 60
        const assertion = issuer.signJwt({
          iss: PLATFORM_ORIGIN,
          aud: `atum-company-work:${HOST_DEVICE_ID}`,
          sub: MEMBER_REF,
          iat: nowSec,
          exp,
          jti: randomUUID(),
          space: 'company',
          purpose: 'read',
          company: COMPANY_ID,
          cgen: 3,
          inc: 1,
          host: { id: HOST_DEVICE_ID, epoch: 1, link: 2 },
          designation: { id: DESIGNATION_ID, epoch: 2, agen: 5 },
          env: ENV_ID,
          authority: 'reply',
          client: { kind: 'desktop', id: CLIENT_DEVICE_ID, epoch: 1, jkt: idKid }
        })

        sendJson(res, 200, { assertion, expiresAt: exp, endpoint: DOOR_ORIGIN })

        return
      }

      if (req.method === 'POST' && req.url === `/api/matrix/v1/companies/${COMPANY_ID}/work/tickets`) {
        const parsed = JSON.parse(rawBody) as { kind: 'Reply' | 'Deny' | 'Stop'; action: Record<string, unknown>; sig: string }
        expect(['Reply', 'Deny', 'Stop']).toContain(parsed.kind)
        const actionBytes = companyWorkActionBytes(parsed.kind, parsed.action as never)
        expect(verifyCompanyWorkDeviceSignature(idSpkiB64u, actionBytes.bytes, parsed.sig)).toBe(true)

        const ticketId = randomUUID()
        const actionId = String(parsed.action.actionId)
        seenTicketIds.push(actionId)
        seenDigests.push(actionBytes.sha256)
        const stampedAt = '2026-12-14T01:00:05Z'
        const exp = nowSec + COMPANY_WORK_LIMITS.ticketLifetimeSeconds
        const ticket = issuer.signJwt({
          iss: PLATFORM_ORIGIN,
          aud: `atum-company-work:${HOST_DEVICE_ID}`,
          sub: MEMBER_REF,
          iat: nowSec,
          exp,
          jti: randomUUID(),
          space: 'company',
          purpose: parsed.kind,
          company: COMPANY_ID,
          cgen: 3,
          inc: 1,
          host: { id: HOST_DEVICE_ID, epoch: 1, link: 2 },
          designation: { id: DESIGNATION_ID, epoch: 2, agen: 5 },
          env: ENV_ID,
          authority: 'reply',
          client: { kind: 'desktop', id: CLIENT_DEVICE_ID, epoch: 1, jkt: idKid },
          act: { ticket: ticketId, actionId, digest: actionBytes.sha256 },
          actor: { ref: MEMBER_REF, role: 'member', authority: 'reply' },
          cnf: { purpose: 'identity', jkt: idKid, jwk: idJwk },
          stampedAt
        })

        sendJson(res, 200, {
          ticket,
          ticketId,
          actionId,
          kind: parsed.kind,
          digest: actionBytes.sha256,
          expiresAt: exp,
          stampedAt,
          endpoint: DOOR_ORIGIN
        })

        return
      }

      sendJson(res, 404, { error: 'host_unknown' })
    })

    const doorServer = await startHttpServer((req, res, rawBody) => {
      expect(req.headers[COMPANY_WORK_CONTRACT_HEADER]).toBe('1')
      expect(req.headers.authorization?.startsWith(`${COMPANY_WORK_AUTH_SCHEME} `)).toBe(true)

      if (req.method === 'GET' && req.url === `${COMPANY_WORK_DOOR_PREFIX}/threads?group=needs_you`) {
        sendJson(res, 200, {
          view: 'view:1:2:3',
          counts: { needs_you: 31, running: 1, recent: 0 },
          threads: [makeWireRow()],
          next: SAMPLE_CURSOR
        })
        return
      }

      if (req.method === 'GET' && req.url === `${COMPANY_WORK_DOOR_PREFIX}/threads?group=needs_you&cursor=${SAMPLE_CURSOR}`) {
        sendJson(res, 200, {
          view: 'view:1:2:3',
          threads: [makeWireRow({ id: 'thr_older' })],
          next: null
        })

        return
      }

      if (req.method === 'GET' && req.url === `${COMPANY_WORK_DOOR_PREFIX}/threads?group=running`) {
        sendJson(res, 200, {
          view: 'view:1:2:3',
          counts: { needs_you: 1, running: 1, recent: 0 },
          threads: [
            makeWireRow({
              id: 'thr_company_02',
              title: 'Add lint rule',
              state: 'running',
              pending: null,
              pendingCount: 0
            })
          ],
          next: null
        })

        return
      }

      if (req.method === 'GET' && req.url === `${COMPANY_WORK_DOOR_PREFIX}/threads/${THREAD_ID}`) {
        sendJson(res, 200, mismatch ? makeWireThreadDetail({ row: makeWireRow({ id: 'other' }) }) : makeWireThreadDetail())

        return
      }

      if (req.method === 'GET' && req.url?.startsWith(`${COMPANY_WORK_DOOR_PREFIX}/threads/${THREAD_ID}/history?cursor=`)) {
        seenCursorQuery = new URL(req.url, 'http://127.0.0.1').searchParams.get('cursor')
        const { view, items } = makeWireThreadDetail()
        sendJson(res, 200, { view, items, older: null })

        return
      }

      if (req.method === 'GET' && req.url === `${COMPANY_WORK_DOOR_PREFIX}/threads/${THREAD_ID}/turns/1/diff`) {
        const diffText = '--- a/src/a.ts\n+++ b/src/a.ts\n+const ok = true\n'
        sendJson(res, 200, {
          thread: THREAD_ID,
          ordinal: 1,
          view: 'view:1:2:3',
          byteLength: Buffer.byteLength(diffText, 'utf8'),
          files: [{ path: 'src/a.ts', additions: 1, deletions: 0 }],
          diffText
        })

        return
      }

      if (req.method === 'POST' && req.url === `${COMPANY_WORK_DOOR_PREFIX}/threads/${THREAD_ID}/reply`) {
        const body = JSON.parse(rawBody) as { action: { actionId: string; messageId: string; textSha256: string }; text: string }
        expect(body.action.messageId).toBe(body.action.actionId)
        expect(body.action.textSha256).toBe(companyWorkSha256Hex(body.text))
        seenDoorActions.push({ path: req.url, actionId: body.action.actionId })
        sendJson(res, 200, {
          recorded: {
            state: 'queued',
            messageId: mismatch ? randomUUID() : body.action.messageId,
            runId: RUN_ID,
            at: '2026-12-14T01:00:06Z'
          }
        })

        return
      }

      if (req.method === 'POST' && req.url === `${COMPANY_WORK_DOOR_PREFIX}/threads/${THREAD_ID}/requests/${REQUEST_ID}/deny`) {
        const body = JSON.parse(rawBody) as { action: { actionId: string; request: string } }
        expect(body.action.request).toBe(REQUEST_ID)
        seenDoorActions.push({ path: req.url, actionId: body.action.actionId })
        sendJson(res, 200, {
          recorded: { decision: 'deny', request: mismatch ? 'other' : REQUEST_ID, at: '2026-12-14T01:00:07Z' },
          delivery: 'pending'
        })

        return
      }

      if (req.method === 'POST' && req.url === `${COMPANY_WORK_DOOR_PREFIX}/threads/${THREAD_ID}/stop`) {
        const body = JSON.parse(rawBody) as { action: { actionId: string; run: string } }
        expect(body.action.run).toBe(RUN_ID)
        seenDoorActions.push({ path: req.url, actionId: body.action.actionId })
        sendJson(res, 200, {
          recorded: { run: mismatch ? 'other' : RUN_ID, stopped: true, at: '2026-12-14T01:00:08Z' }
        })

        return
      }

      sendJson(res, 404, { error: 'not_available' })
    })

    const client = new CompanyWorkTeammateClient({
      isEnabled: () => true,
      capabilityFor: () => ({ capable: true, entitled: true, enabled: true, allowOnce: false as const }),
      platformResourceUrl: () => `${PLATFORM_ORIGIN}/api/matrix/v1`,
      bearer: async req => {
        if (req?.forceRefresh) {
          bearerRefreshCount += 1

          return 'fresh-token'
        }

        return bearerRefreshCount > 0 ? 'fresh-token' : 'stale-token'
      },
      deviceIdentity: () => ({ deviceServiceId: CLIENT_DEVICE_ID, enrollmentEpoch: 1 }),
      deviceSigner: () => signer,
      readCompanyRoster: async () => ({
        viewerRef: MEMBER_REF,
        names: { [OTHER_MEMBER_REF]: 'Bình' }
      }),
      fetch: createRoutingFetch({
        [PLATFORM_ORIGIN]: shellServer.origin,
        [DOOR_ORIGIN]: doorServer.origin
      }),
      now: () => nowMs
    })

    // 1. Summary retries stale 401 bearer once and succeeds.
    const sum = await client.summary(COMPANY_ID)
    expect(bearerRefreshCount).toBe(1)
    expect(sum).toEqual({
      ok: true,
      value: {
        workEnabled: true,
        callerRole: 'member',
        callerAuthority: 'reply',
        projectAccess: 'on_project',
        viewerRef: MEMBER_REF,
        host: {
          state: 'ready',
          projectName: 'Atlas',
          hostName: null,
          custodianName: null,
          lastSeen: '2026-12-14T01:00:00Z'
        }
      }
    })

    // 2. Roster returns display names.
    expect(await client.roster(COMPANY_ID)).toEqual({
      ok: true,
      value: { names: { [OTHER_MEMBER_REF]: 'Bình' } }
    })

    // 3. Threads mints read assertion once, fetches needs_you + running.
    const list = await client.threads(COMPANY_ID)
    expect(list.ok).toBe(true)
    if (list.ok) {
      expect(list.value.map(r => r.id)).toEqual([THREAD_ID, 'thr_older', 'thr_company_02'])
    }
    expect(mintCalls).toBe(1)

    // 4. Thread detail & history cursor reuse cached assertion.
    const detailRes = await client.thread(COMPANY_ID, THREAD_ID)
    expect(detailRes.ok).toBe(true)
    if (detailRes.ok) {
      expect(detailRes.value.partial).toBe(true)
      expect(detailRes.value.diffTurns).toEqual([1])
      expect(detailRes.value.items.some(i => i.type === 'message' && i.role === 'member' && i.actor.ref === null)).toBe(true)
      expect(detailRes.value.items.some(i => i.type === 'queued_reply' && i.position === 1)).toBe(true)
    }

    const olderRes = await client.thread(COMPANY_ID, THREAD_ID, SAMPLE_CURSOR)
    expect(olderRes.ok).toBe(true)
    expect(seenCursorQuery).toBe(SAMPLE_CURSOR)
    if (olderRes.ok) {
      expect(olderRes.value.partial).toBe(false)
    }

    // 5. Diff read succeeds within 1 MiB.
    const diffRes = await client.diff(COMPANY_ID, THREAD_ID, 1)
    expect(diffRes.ok).toBe(true)
    if (diffRes.ok) {
      expect(diffRes.value.files).toEqual([{ path: 'src/a.ts', additions: 1, deletions: 0 }])
      expect(diffRes.value.diffText).toContain('+const ok = true')
    }

    // 6. Reply, Deny, Stop preserve exact clientRequestId for idempotency.
    const replyReqId = randomUUID()
    const denyReqId = randomUUID()
    const stopReqId = randomUUID()

    expect(await client.reply(COMPANY_ID, THREAD_ID, 'Please re-run tests.', replyReqId)).toEqual({
      ok: true,
      value: { state: 'queued', position: 1 }
    })
    expect(await client.deny(COMPANY_ID, THREAD_ID, REQUEST_ID, denyReqId)).toEqual({
      ok: true,
      value: { delivery: 'pending' }
    })
    expect(await client.stop(COMPANY_ID, THREAD_ID, RUN_ID, stopReqId)).toEqual({
      ok: true,
      value: { stopped: true }
    })

    expect(seenTicketIds).toEqual([replyReqId, denyReqId, stopReqId])
    expect(seenDoorActions.map(a => a.actionId)).toEqual([replyReqId, denyReqId, stopReqId])
    expect(mintCalls).toBe(1)

    // Same logical actions several seconds later must produce identical signing bytes.
    nowMs += 5_000
    expect((await client.reply(COMPANY_ID, THREAD_ID, 'Please re-run tests.', replyReqId)).ok).toBe(true)
    expect((await client.deny(COMPANY_ID, THREAD_ID, REQUEST_ID, denyReqId)).ok).toBe(true)
    expect((await client.stop(COMPANY_ID, THREAD_ID, RUN_ID, stopReqId)).ok).toBe(true)
    expect(seenDigests.slice(3)).toEqual(seenDigests.slice(0, 3))
    expect(await client.reply(COMPANY_ID, THREAD_ID, 'Changed text', replyReqId)).toEqual({ ok: false, code: 'conflict' })
    expect(seenTicketIds).toHaveLength(6)

    mismatch = true
    expect(await client.thread(COMPANY_ID, THREAD_ID)).toEqual({ ok: false, code: 'view_changed' })
    expect((await client.reply(COMPANY_ID, THREAD_ID, 'Reply', randomUUID())).ok).toBe(false)
    expect((await client.deny(COMPANY_ID, THREAD_ID, REQUEST_ID, randomUUID())).ok).toBe(false)
    expect((await client.stop(COMPANY_ID, THREAD_ID, RUN_ID, randomUUID())).ok).toBe(false)
    client.reset()
    expect((await client.threads(COMPANY_ID)).ok).toBe(true)
    expect(mintCalls).toBe(2)

    // 7. G-ACP HOLD: AllowOnce and Answer do not exist on client.
    expect('allowOnce' in client).toBe(false)
    expect('answer' in client).toBe(false)
  })

  it('enforces 1 MiB diff cap (both Door 413 and oversized JSON) and 16 KiB reply cap', async () => {
    const { signer, idKid } = createSoftwareDeviceSigner()
    const issuer = createEd25519Issuer()
    const nowMs = Date.UTC(2026, 11, 14, 1, 0, 0)
    const nowSec = Math.floor(nowMs / 1000)

    let diffMode: '413' | 'oversized_json' | 'raw' = '413'

    const shellServer = await startHttpServer((req, res) => {
      if (req.url === `/api/matrix/v1/companies/${COMPANY_ID}/work`) {
        sendJson(res, 200, makeWireSummary())

        return
      }

      if (req.url === `/api/matrix/v1/companies/${COMPANY_ID}/work/assertion`) {
        const exp = nowSec + 60
        const assertion = issuer.signJwt({
          iss: PLATFORM_ORIGIN,
          aud: `atum-company-work:${HOST_DEVICE_ID}`,
          sub: MEMBER_REF,
          iat: nowSec,
          exp,
          jti: randomUUID(),
          space: 'company',
          purpose: 'read',
          company: COMPANY_ID,
          cgen: 1,
          inc: 1,
          host: { id: HOST_DEVICE_ID, epoch: 1, link: 1 },
          designation: { id: DESIGNATION_ID, epoch: 1, agen: 1 },
          env: ENV_ID,
          authority: 'reply',
          client: { kind: 'desktop', id: CLIENT_DEVICE_ID, epoch: 1, jkt: idKid }
        })
        sendJson(res, 200, { assertion, expiresAt: exp, endpoint: DOOR_ORIGIN })

        return
      }

      sendJson(res, 404, { error: 'host_unknown' })
    })

    const doorServer = await startHttpServer((req, res) => {
      if (req.url === `${COMPANY_WORK_DOOR_PREFIX}/threads/${THREAD_ID}/turns/1/diff`) {
        if (diffMode === '413') {
          sendJson(res, 413, { error: 'body_too_large' })

          return
        }

        if (diffMode === 'raw') {
          res.write(' '.repeat(COMPANY_WORK_LIMITS.diffMaxBytes))
          res.end(JSON.stringify({ thread: THREAD_ID, ordinal: 1, view: 'view:1:2:3', byteLength: 1, files: [], diffText: 'x' }))
          return
        }

        const big = 'x'.repeat(COMPANY_WORK_LIMITS.diffMaxBytes + 1)
        sendJson(res, 200, {
          thread: THREAD_ID,
          ordinal: 1,
          view: 'view:1:2:3',
          byteLength: big.length,
          files: [{ path: 'big.txt', additions: 1, deletions: 0 }],
          diffText: big
        })

        return
      }

      sendJson(res, 404, { error: 'not_available' })
    })

    const client = new CompanyWorkTeammateClient({
      isEnabled: () => true,
      capabilityFor: () => ({ capable: true, entitled: true, enabled: true, allowOnce: false as const }),
      platformResourceUrl: () => `${PLATFORM_ORIGIN}/api/matrix/v1`,
      bearer: async () => 'tok',
      deviceIdentity: () => ({ deviceServiceId: CLIENT_DEVICE_ID, enrollmentEpoch: 1 }),
      deviceSigner: () => signer,
      fetch: createRoutingFetch({
        [PLATFORM_ORIGIN]: shellServer.origin,
        [DOOR_ORIGIN]: doorServer.origin
      }),
      now: () => nowMs
    })

    expect(await client.diff(COMPANY_ID, THREAD_ID, 1)).toEqual({ ok: false, code: 'body_too_large' })

    diffMode = 'oversized_json'
    expect(await client.diff(COMPANY_ID, THREAD_ID, 1)).toEqual({ ok: false, code: 'body_too_large' })
    diffMode = 'raw'
    expect(await client.diff(COMPANY_ID, THREAD_ID, 1)).toEqual({ ok: false, code: 'body_too_large' })

    // Reply > 16 KiB UTF-8 rejected before network calls.
    expect(await client.reply(COMPANY_ID, THREAD_ID, 'a'.repeat(16_385), randomUUID())).toEqual({
      ok: false,
      code: 'body_too_large'
    })
  })

  it('discards late roster results on reset and never retries an old 401 under the next account', async () => {
    let scope: string | undefined = 'account-a'
    let finishRoster!: () => void
    let finishResponse!: () => void
    const lookup = vi.fn().mockImplementationOnce(async () => {
      await new Promise<void>(resolve => { finishRoster = resolve })
      return { viewerRef: MEMBER_REF, names: { [MEMBER_REF]: 'Alice' } }
    }).mockResolvedValue(null)
    const bearer = vi.fn(async () => 'test')
    const send = vi.fn<typeof fetch>().mockImplementationOnce(async () => {
      await new Promise<void>(resolve => { finishResponse = resolve })
      return new Response(null, { status: 401 })
    })
      .mockImplementation(async () => Response.json(makeWireSummary()))
    const client = new CompanyWorkTeammateClient({
      accountScope: () => scope,
      isEnabled: () => true,
      capabilityFor: () => ({ capable: true, entitled: true, enabled: true, allowOnce: false }),
      platformResourceUrl: () => PLATFORM_ORIGIN,
      deviceIdentity: () => undefined,
      deviceSigner: () => null,
      readCompanyRoster: lookup,
      bearer,
      fetch: send
    })
    const pendingRoster = client.roster(COMPANY_ID)
    await vi.waitFor(() => expect(lookup).toHaveBeenCalledOnce())
    client.reset()
    finishRoster()
    expect(await pendingRoster).toEqual({ ok: false, code: 'session_expired' })
    const pendingSummary = client.summary(COMPANY_ID)
    await vi.waitFor(() => expect(send).toHaveBeenCalledOnce())
    scope = 'account-b'
    finishResponse()
    expect(await pendingSummary).toEqual({ ok: false, code: 'session_expired' })
    expect(bearer).toHaveBeenCalledOnce()
    expect(await client.summary(COMPANY_ID)).toMatchObject({ ok: true, value: { viewerRef: null } })
    scope = undefined
    expect(await client.summary(COMPANY_ID)).toEqual({ ok: false, code: 'session_expired' })
    expect(send).toHaveBeenCalledTimes(2)
  })

  it('returns { names: null } on roster errors (never failing to Former member) and fails closed on invalid wire schemas', async () => {
    const { signer } = createSoftwareDeviceSigner()

    const shellServer = await startHttpServer((_req, res) => {
      // Schema violation: allowOnce: true must be rejected fail-closed!
      sendJson(res, 200, makeWireSummary({ allowOnce: true }))
    })

    const client = new CompanyWorkTeammateClient({
      isEnabled: () => true,
      capabilityFor: () => ({ capable: true, entitled: true, enabled: true, allowOnce: false as const }),
      platformResourceUrl: () => `${PLATFORM_ORIGIN}/api/matrix/v1`,
      bearer: async () => 'tok',
      deviceIdentity: () => ({ deviceServiceId: CLIENT_DEVICE_ID, enrollmentEpoch: 1 }),
      deviceSigner: () => signer,
      readCompanyRoster: async () => {
        throw new Error('roster_network_down')
      },
      fetch: createRoutingFetch({ [PLATFORM_ORIGIN]: shellServer.origin })
    })

    expect(await client.roster(COMPANY_ID)).toEqual({ ok: true, value: { names: null } })
    expect(await client.summary(COMPANY_ID)).toEqual({ ok: false, code: 'unavailable' })
  })

  it('maps every Platform and Door refusal code accurately to CompanyWorkTeammateErrorCode', () => {
    const platformCases: Array<[number, unknown, CompanyWorkTeammateErrorCode]> = [
      [403, { error: 'capability_off' }, 'capability_off'],
      [404, { error: 'host_unknown' }, 'host_unknown'],
      [403, { error: 'not_member' }, 'not_member'],
      [403, { error: 'no_project' }, 'no_project'],
      [403, { error: 'authority_denied' }, 'authority_denied'],
      [403, { error: 'kind_not_enabled' }, 'authority_denied'],
      [403, { error: 'device_not_registered' }, 'device_not_registered'],
      [426, { error: 'contract_unsupported' }, 'contract_unsupported'],
      [503, { error: 'host_unavailable' }, 'host_unavailable'],
      [403, { error: 'host_suspended' }, 'host_unavailable'],
      [402, { error: 'funding_unavailable' }, 'funding_unavailable'],
      [402, { error: 'payer_stopped' }, 'payer_stopped'],
      [429, { error: 'daily_limit' }, 'daily_limit'],
      [429, { error: 'rate_limited' }, 'rate_limited'],
      [409, { error: 'idempotency_conflict' }, 'conflict'],
      [401, { error: 'grant_superseded' }, 'session_expired'],
      [503, { error: 'unavailable' }, 'unavailable']
    ]

    for (const [status, body, expected] of platformCases) {
      expect(mapPlatformRefusalToTeammateError(status, body)).toBe(expected)
    }

    const doorCases: Array<[number, unknown, CompanyWorkTeammateErrorCode]> = [
      [403, { error: 'authority_changed' }, 'authority_changed'],
      [503, { error: 'authority_unavailable' }, 'authority_unavailable'],
      [404, { error: 'not_available' }, 'not_available'],
      [409, { error: 'cursor_stale' }, 'cursor_stale'],
      [409, { error: 'view_changed' }, 'view_changed'],
      [503, { error: 'visibility_unavailable' }, 'visibility_unavailable'],
      [409, { error: 'run_changed' }, 'run_changed'],
      [409, { error: 'already_resolved', decision: 'deny', resolver: { via: 'host_local' } }, 'already_resolved'],
      [429, { error: 'queue_full' }, 'queue_full'],
      [413, { error: 'body_too_large' }, 'body_too_large'],
      [426, { error: 'contract_unsupported' }, 'contract_unsupported'],
      [403, { error: 'diff_forbidden' }, 'diff_forbidden'],
      [409, { error: 'idempotency_conflict' }, 'conflict'],
      [403, { error: 'kind_not_enabled' }, 'authority_denied'],
      [503, { error: 'unavailable' }, 'unavailable']
    ]

    for (const [status, body, expected] of doorCases) {
      expect(mapDoorRefusalToTeammateError(status, body)).toBe(expected)
    }
  })

  it('refuses reserved G-ACP AllowOnce and Answer attempts with 403 kind_not_enabled in IPC dispatcher', async () => {
    const teammateClient = {
      summary: vi.fn(async () => ({ ok: false as const, code: 'capability_off' as const })),
      roster: vi.fn(async () => ({ ok: true as const, value: { names: null } })),
      threads: vi.fn(async () => ({ ok: false as const, code: 'capability_off' as const })),
      thread: vi.fn(async () => ({ ok: false as const, code: 'capability_off' as const })),
      diff: vi.fn(async () => ({ ok: false as const, code: 'capability_off' as const })),
      reply: vi.fn(async () => ({ ok: false as const, code: 'capability_off' as const })),
      deny: vi.fn(async () => ({ ok: false as const, code: 'capability_off' as const })),
      stop: vi.fn(async () => ({ ok: false as const, code: 'capability_off' as const }))
    }
    const resolveDesignationTarget = vi.fn(async () => null)
    const handleHostRequest = vi.fn(async () => ({ ok: true }))

    const dispatch = createCompanyWorkIpcDispatcher({
      handleHostRequest,
      teammateClient,
      resolveDesignationTarget
    })

    for (const bad of [
      { kind: 'teammateAllowOnce', companyId: COMPANY_ID, threadId: THREAD_ID, requestId: REQUEST_ID },
      { kind: 'teammateAnswer', companyId: COMPANY_ID, threadId: THREAD_ID, requestId: REQUEST_ID },
      { kind: 'allowOnce', companyId: COMPANY_ID },
      { kind: 'answer', companyId: COMPANY_ID },
      { kind: 'teammateDeny', actionKind: 'AllowOnce', companyId: COMPANY_ID }
    ]) {
      expect(isReservedCompanyWorkIpcAttempt(bad)).toBe(true)
      expect(parseMatrixCompanyWorkRequest(bad)).toBeNull()
      await expect(dispatch(bad)).rejects.toMatchObject({
        message: 'kind_not_enabled',
        status: 403,
        code: 'kind_not_enabled'
      })
    }

    await expect(dispatch({ kind: 'unknownKind' })).rejects.toThrow('matrix_company_work_request_invalid')

    await dispatch({ kind: 'teammateSummary', companyId: COMPANY_ID })
    expect(teammateClient.summary).toHaveBeenCalledWith(COMPANY_ID)

    await dispatch({ kind: 'designationTarget', companyId: COMPANY_ID, companyProjectId: PROJECT_ID })
    expect(resolveDesignationTarget).toHaveBeenCalledWith(COMPANY_ID, PROJECT_ID)
  })

  it('resolves designation target from local Work SQLite for first designation and signed sync-context for resume, failing closed when OFF', async () => {
    const homeDir = makeTempDir('cw-target-home-')
    const accountRoot = makeTempDir('cw-target-acct-')
    const workspaceDir = makeTempDir('cw-target-ws-')
    const { signer } = createSoftwareDeviceSigner()

    // Populate a real local Work SQLite DB with one deleted, one scratch, and one eligible project.
    const paths = workSessionPaths({ root: accountRoot })
    mkdirSync(paths.userdata, { recursive: true })
    const db = new DatabaseSync(paths.database)
    db.exec(`
      CREATE TABLE orchestration_v2_projection_projects (
        project_id TEXT PRIMARY KEY,
        title TEXT,
        workspace_root TEXT,
        deleted_at TEXT,
        payload_json TEXT
      );
    `)
    db.prepare('INSERT INTO orchestration_v2_projection_projects VALUES (?, ?, ?, ?, ?)').run(
      'proj-deleted',
      'Deleted',
      workspaceDir,
      '2026-12-01T00:00:00Z',
      '{}'
    )
    db.prepare('INSERT INTO orchestration_v2_projection_projects VALUES (?, ?, ?, ?, ?)').run(
      'proj-scratch',
      'Scratch',
      workspaceDir,
      null,
      JSON.stringify({ isScratch: true })
    )
    db.prepare('INSERT INTO orchestration_v2_projection_projects VALUES (?, ?, ?, ?, ?)').run(
      'proj-atlas',
      'Atlas',
      workspaceDir,
      null,
      '{}'
    )
    db.close()

    const localProjects = readCompanyWorkEligibleLocalProjects(paths.database)
    expect(localProjects).toHaveLength(1)
    expect(localProjects[0]?.projectId).toBe('proj-atlas')

    const baseOpts = {
      homeDir,
      accountRoot: () => accountRoot,
      deviceIdentity: () => ({ deviceServiceId: HOST_DEVICE_ID, enrollmentEpoch: 1 }),
      deviceSigner: () => signer,
      capabilityFor: () => ({ capable: true, entitled: true, enabled: true, allowOnce: false as const })
    }

    // 1. Rollout OFF -> null.
    expect(
      await resolveCompanyWorkDesignationTarget({ ...baseOpts, isEnabled: () => false }, COMPANY_ID, PROJECT_ID)
    ).toBeNull()

    // 2. Capability OFF -> null.
    expect(
      await resolveCompanyWorkDesignationTarget(
        {
          ...baseOpts,
          isEnabled: () => true,
          capabilityFor: () => ({ capable: false, entitled: false, enabled: false, allowOnce: false })
        },
        COMPANY_ID,
        PROJECT_ID
      )
    ).toBeNull()

    // 3. Unenrolled Mac -> null.
    expect(
      await resolveCompanyWorkDesignationTarget(
        { ...baseOpts, isEnabled: () => true, deviceIdentity: () => undefined },
        COMPANY_ID,
        PROJECT_ID
      )
    ).toBeNull()

    // 4. First designation resolves eligible local project with stable 64-hex digests (no raw path!).
    const target1 = await resolveCompanyWorkDesignationTarget(
      { ...baseOpts, isEnabled: () => true },
      COMPANY_ID,
      PROJECT_ID
    )
    expect(target1).not.toBeNull()
    expect(target1!.workProjectId).toBe('proj-atlas')
    expect(target1!.workspaceDigest).toMatch(/^[0-9a-f]{64}$/u)
    expect(target1!.rootDigest).toBe(computeCompanyWorkRootDigest(localProjects[0]!.canonicalWorkspaceRoot))
    expect(JSON.stringify(target1)).not.toContain(workspaceDir)

    const target2 = await resolveCompanyWorkDesignationTarget(
      { ...baseOpts, isEnabled: () => true },
      COMPANY_ID,
      PROJECT_ID
    )
    expect(target2).toEqual(target1)
    const enabled = { ...baseOpts, isEnabled: () => true }
    expect(await resolveCompanyWorkDesignationTarget({
      ...enabled, env: { ATUM_COMPANY_WORK_PROJECT_ID: 'missing' }
    }, COMPANY_ID, PROJECT_ID)).toBeNull()
    expect(await resolveCompanyWorkDesignationTarget({
      ...enabled, env: {}, listProjects: () => [...localProjects, { ...localProjects[0]!, projectId: 'proj-other' }]
    }, COMPANY_ID, PROJECT_ID)).toBeNull()
    expect(await resolveCompanyWorkDesignationTarget({
      ...enabled, listProjects: () => { throw new Error(workspaceDir) }
    }, COMPANY_ID, PROJECT_ID)).toBeNull()

    // 5. Resume returns the exact persisted signed sync-context digests; conflicting company returns null!
    const envPair = generateKeyPairSync('ed25519')
    const envPem = envPair.publicKey.export({ type: 'spki', format: 'pem' }).toString().trim()
    const resumeWorkspaceDigest = computeCompanyWorkWorkspaceDigest(Buffer.from('secret-key-bytes'), '/canonical/root')
    const resumeRootDigest = computeCompanyWorkRootDigest('/canonical/root')

    writeCompanyCustodyLock(
      {
        company: COMPANY_ID,
        companyProject: PROJECT_ID,
        designation: DESIGNATION_ID,
        homeId: HOME_ID,
        state: 'sealed'
      },
      homeDir
    )
    await writeSignedCompanySyncContext(
      {
        schemaVersion: 1,
        company: COMPANY_ID,
        companyProject: PROJECT_ID,
        designationId: DESIGNATION_ID,
        designationEpoch: 2,
        agen: 5,
        homeId: HOME_ID,
        deviceServiceId: HOST_DEVICE_ID,
        enrollmentEpoch: 1,
        workProjectId: 'proj-persisted',
        workspaceDigest: resumeWorkspaceDigest,
        rootDigest: resumeRootDigest,
        profileDigest: 'a'.repeat(64),
        environmentId: ENV_ID,
        environmentKeyPem: envPem,
        endpoint: DOOR_ORIGIN,
        linkEpoch: 1,
        lastAppliedSeq: 0,
        switchRevision: 0,
        state: 'suspended',
        suspendReason: 'work_off'
      },
      signer,
      homeDir
    )

    expect(
      await resolveCompanyWorkDesignationTarget({ ...baseOpts, isEnabled: () => true }, COMPANY_ID, PROJECT_ID)
    ).toEqual({
      workProjectId: 'proj-persisted',
      workspaceDigest: resumeWorkspaceDigest,
      rootDigest: resumeRootDigest
    })

    // Conflicting company custody -> null.
    expect(
      await resolveCompanyWorkDesignationTarget({ ...baseOpts, isEnabled: () => true }, OTHER_COMPANY_ID, PROJECT_ID)
    ).toBeNull()
    writeCompanyCustodyLock({
      company: COMPANY_ID, companyProject: PROJECT_ID, designation: DESIGNATION_ID, homeId: randomUUID(), state: 'sealed'
    }, homeDir)
    expect(await resolveCompanyWorkDesignationTarget(enabled, COMPANY_ID, PROJECT_ID)).toBeNull()
  })
})
