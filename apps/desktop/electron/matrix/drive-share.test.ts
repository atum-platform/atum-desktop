import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it, vi } from 'vitest'

import {
  DRIVE_SHARE_EVENT_KEY,
  driveShareEventContent,
  driveShareEventGrant,
  driveShareListResponse,
  driveShareOpenResponse,
  type DriveShareOpenResponse,
  driveSharePrepareRequest,
  driveSharePrepareResponse,
  driveShareReceipt
} from '../../shared/matrix-drive-share'

import { readDomainIdentity } from './domain'
import {
  matrixDriveShareContentUrl,
  MatrixDriveShareHttpError,
  matrixDriveShareItemId,
  type MatrixDriveShareOperation,
  type MatrixDriveShareOutboxEntry,
  MatrixDriveShares,
  requestMatrixDriveShare,
  streamMatrixDriveShare
} from './drive-share'
import { freeDownloadName } from './drive-share-ipc'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../contracts/atum-identity-forward-v1')
const read = (file: string) => readFileSync(resolve(root, file))
const json = <T = Record<string, unknown>>(file: string): T => JSON.parse(read(file).toString('utf8')) as T
const vector = json<{ ids: Record<string, string>; messages: Record<string, Record<string, unknown>> }>('vectors/forward-share.vector.json')
const ids = vector.ids

function digest(files: string[]): string {
  const hash = createHash('sha256')

  for (const file of files) {
    const name = Buffer.from(file, 'utf8')
    const body = read(file)
    const nameLength = Buffer.alloc(4)
    const bodyLength = Buffer.alloc(8)
    nameLength.writeUInt32BE(name.length)
    bodyLength.writeBigUInt64BE(BigInt(body.length))
    hash.update(nameLength).update(name).update(bodyLength).update(body)
  }

  return hash.digest('hex')
}

describe('vendored identity-forward/1 contract', () => {
  it('pins the exact platform pack', () => {
    const contract = json<{ contract_id: string; version: string; pack_files: string[] }>('contract.json')
    const vendored = json<{ sha256: string; publicCopySha256: string; commit: string }>('VENDORED.json')

    expect(contract).toMatchObject({ contract_id: 'atum.identity-forward' })
    // The platform's pin, and this public copy (UUID tails rewritten for the outbound guard; VENDORED.json).
    expect(read('PINNED-SHA256').toString('utf8').trim()).toBe(vendored.sha256)
    expect(digest(contract.pack_files)).toBe(vendored.publicCopySha256)
  })

  it('accepts the valid fixtures and refuses every illegal one', () => {
    expect(driveSharePrepareRequest.safeParse(json('fixtures/prepare.request.json')).success).toBe(true)
    expect(driveSharePrepareResponse.safeParse(json('fixtures/prepare.response.json')).success).toBe(true)
    expect(driveShareOpenResponse.safeParse(json('fixtures/open.response.json')).success).toBe(true)
    expect(driveShareReceipt.safeParse(json('fixtures/receipt.grantor.json')).success).toBe(true)
    expect(driveShareReceipt.safeParse(json('fixtures/receipt.recipient.json')).success).toBe(true)
    expect(driveShareListResponse.safeParse(json('fixtures/list.response.json')).success).toBe(true)
    expect(driveShareEventContent.safeParse(json('fixtures/event.content.json')).success).toBe(true)

    for (const file of ['event-with-extra-key', 'event-with-name', 'event-with-token', 'event-with-url']) {
      expect(driveShareEventContent.safeParse(json(`fixtures/${file}.content.json`)).success, file).toBe(false)
      expect(driveShareEventGrant(json(`fixtures/${file}.content.json`)), file).toBeUndefined()
    }

    expect(driveShareOpenResponse.safeParse(json('fixtures/open-leaks-webdav.response.json')).success).toBe(false)
    expect(driveShareOpenResponse.safeParse(json('fixtures/open-long-stream-grant.response.json')).success).toBe(false)
    expect(driveSharePrepareResponse.safeParse(json('fixtures/prepare-bad-transaction.response.json')).success).toBe(false)
    expect(driveSharePrepareResponse.safeParse(json('fixtures/prepare-event-other-grant.response.json')).success).toBe(false)
    expect(driveSharePrepareRequest.safeParse(json('fixtures/prepare-names-path.request.json')).success).toBe(false)
    expect(driveSharePrepareRequest.safeParse(json('fixtures/prepare-names-principal.request.json')).success).toBe(false)
    expect(driveShareReceipt.safeParse(json('fixtures/receipt-unknown-state.json')).success).toBe(false)
  })

  it('reads only the grant from a share event', () => {
    expect(driveShareEventGrant(json('fixtures/event.content.json'))).toEqual({ grantId: ids.grant, kind: 'file' })
    expect(Object.keys(json('fixtures/event.content.json')[DRIVE_SHARE_EVENT_KEY] as object).sort()).toEqual(['grant_id', 'kind', 'v'])
  })
})

/** A fake platform that keeps the contract's idempotency rules (section 7). */
function platform() {
  const grants = new Map<string, { requestId: string; state: 'prepared' | 'active' | 'revoked'; eventId?: string; revision: number }>()
  const calls: MatrixDriveShareOperation[] = []
  let failNextConfirm = false

  const call = vi.fn(async (operation: MatrixDriveShareOperation) => {
    calls.push(operation)

    if (operation.op === 'prepare') {
      const existing = [...grants.entries()].find(([, grant]) => grant.requestId === operation.body.requestId)

      if (!existing && [...grants.values()].some(grant => grant.state !== 'revoked')) {
        throw new MatrixDriveShareHttpError(409, 'grant_exists', ids.grant)
      }

      if (!existing) {
        grants.set(ids.grant, { requestId: operation.body.requestId, state: 'prepared', revision: 1 })
      }

      return {
        ...vector.messages['share.prepare.response'],
        requestId: operation.body.requestId,
        matrixTransactionId: `atum-ds-${operation.body.requestId}`,
        replayed: Boolean(existing)
      }
    }

    if (operation.op === 'confirm') {
      if (failNextConfirm) {
        failNextConfirm = false
        throw new MatrixDriveShareHttpError(503, 'provider_unavailable')
      }

      const grant = grants.get(operation.grantId)!
      const replayed = grant.state === 'active'

      if (replayed && grant.eventId !== operation.body.eventId) {
        throw new MatrixDriveShareHttpError(409, 'delivery_unconfirmed')
      }

      Object.assign(grant, { state: 'active', eventId: operation.body.eventId, revision: 2 })

      return { schemaVersion: 1, state: 'active', grantId: operation.grantId, revision: 2, replayed }
    }

    throw new Error('unexpected')
  })

  return { call, calls, grants, failConfirmOnce: () => { failNextConfirm = true } }
}

function memoryOutbox(initial: MatrixDriveShareOutboxEntry[] = []) {
  let entries = initial

  return { read: () => entries, write: (next: MatrixDriveShareOutboxEntry[]) => { entries = next } }
}

const target = { roomId: ids.room, recipientMatrixUser: ids.B, itemId: ids.item }

describe('Share access: prepare, send, confirm', () => {
  it('sends the exact returned event under atum-ds-<requestId>, then confirms', async () => {
    const fake = platform()
    const sendEvent = vi.fn(async () => ids.event)
    const outbox = memoryOutbox()
    const shares = new MatrixDriveShares({ platform: fake.call, sendEvent, outbox, newId: () => ids.request })

    await expect(shares.share(target, AbortSignal.timeout(1_000))).resolves.toEqual({
      ok: true, value: { grantId: ids.grant, eventId: ids.event }
    })
    expect(sendEvent).toHaveBeenCalledWith({
      roomId: ids.room, content: vector.messages['share.event.content'], matrixTransactionId: ids.txn
    })
    expect(fake.calls.find(call => call.op === 'confirm')).toMatchObject({
      body: { grantId: ids.grant, roomId: ids.room, eventId: ids.event, matrixTransactionId: ids.txn }
    })
    expect(outbox.read()).toEqual([])
  })

  it('resumes a lost confirm with the same request and transaction IDs: one grant, one event', async () => {
    const fake = platform()
    fake.failConfirmOnce()
    const sendEvent = vi.fn(async () => ids.event)
    const outbox = memoryOutbox()
    let id = 0
    const newId = () => [ids.request, '91000000-0000-4000-8000-0000000000ff'][id++]!
    const shares = new MatrixDriveShares({ platform: fake.call, sendEvent, outbox, newId })

    await expect(shares.share(target, AbortSignal.timeout(1_000))).resolves.toEqual({ ok: false, failure: 'unavailable' })
    expect(outbox.read()).toMatchObject([{ requestId: ids.request, grantId: ids.grant, eventId: ids.event, matrixTransactionId: ids.txn }])

    // A restart: a new controller over the same durable outbox.
    const again = new MatrixDriveShares({ platform: fake.call, sendEvent, outbox, newId })
    await again.resume(AbortSignal.timeout(1_000))

    expect(fake.calls.filter(call => call.op === 'prepare').map(call => call.op === 'prepare' && call.body.requestId))
      .toEqual([ids.request, ids.request])
    // The event already has its ID: it is never sent a second time.
    expect(sendEvent).toHaveBeenCalledTimes(1)
    expect(fake.grants.size).toBe(1)
    expect(fake.grants.get(ids.grant)?.state).toBe('active')
    expect(outbox.read()).toEqual([])
  })

  it('re-sends under the same transaction ID when the send reply was lost', async () => {
    const fake = platform()

    const sendEvent = vi.fn()
      .mockRejectedValueOnce(new Error('timeout'))
      .mockResolvedValueOnce(ids.event)

    const outbox = memoryOutbox()
    const shares = new MatrixDriveShares({ platform: fake.call, sendEvent, outbox, newId: () => ids.request })

    await expect(shares.share(target, AbortSignal.timeout(1_000))).resolves.toEqual({ ok: false, failure: 'send_unknown' })
    await expect(shares.share(target, AbortSignal.timeout(1_000))).resolves.toMatchObject({ ok: true })
    expect(sendEvent.mock.calls.map(([input]) => (input as { matrixTransactionId: string }).matrixTransactionId))
      .toEqual([ids.txn, ids.txn])
    expect(fake.grants.size).toBe(1)
  })

  it('a second share of the same file to the same person is "already shared" and sends nothing', async () => {
    const fake = platform()
    const sendEvent = vi.fn(async () => ids.event)
    let id = 0
    const newId = () => [ids.request, '91000000-0000-4000-8000-0000000000b1'][id++]!
    const shares = new MatrixDriveShares({ platform: fake.call, sendEvent, outbox: memoryOutbox(), newId })

    await shares.share(target, AbortSignal.timeout(1_000))
    await expect(shares.share(target, AbortSignal.timeout(1_000))).resolves.toEqual({ ok: false, failure: 'already_shared' })
    expect(sendEvent).toHaveBeenCalledTimes(1)
  })

  it('joins a double click into one run', async () => {
    const fake = platform()
    const sendEvent = vi.fn(async () => ids.event)
    const shares = new MatrixDriveShares({ platform: fake.call, sendEvent, outbox: memoryOutbox(), newId: () => ids.request })
    const [first, second] = await Promise.all([shares.share(target, AbortSignal.timeout(1_000)), shares.share(target, AbortSignal.timeout(1_000))])

    expect(first).toEqual(second)
    expect(fake.calls.filter(call => call.op === 'prepare')).toHaveLength(1)
  })
})

describe('receipt states', () => {
  const shares = (answer: () => Promise<unknown>) =>
    new MatrixDriveShares({ platform: answer, sendEvent: vi.fn(), outbox: memoryOutbox() })

  it('active, revoked and unavailable come from the platform', async () => {
    const signal = AbortSignal.timeout(1_000)

    await expect(shares(async () => json('fixtures/receipt.recipient.json')).receipt(ids.grant, signal))
      .resolves.toMatchObject({ state: 'active', receipt: { role: 'recipient', name: 'Q4 budget.pdf' } })
    await expect(shares(async () => ({ ...json<Record<string, unknown>>('fixtures/receipt.recipient.json'), state: 'revoked', revision: 3 })).receipt(ids.grant, signal))
      .resolves.toMatchObject({ state: 'revoked' })
    await expect(shares(async () => { throw new MatrixDriveShareHttpError(410, 'share_revoked') }).receipt(ids.grant, signal))
      .resolves.toEqual({ state: 'revoked' })
    await expect(shares(async () => { throw new MatrixDriveShareHttpError(404, 'share_unavailable') }).receipt(ids.grant, signal))
      .resolves.toEqual({ state: 'unavailable' })
    // A recipient never sees a prepared or cancelled grant as anything but unavailable.
    await expect(shares(async () => ({ ...json<Record<string, unknown>>('fixtures/receipt.recipient.json'), state: 'cancelled', activatedAtMs: undefined })).receipt(ids.grant, signal))
      .resolves.toEqual({ state: 'unavailable' })
  })
})

function rangeServer(bytes: Uint8Array, options: { revokeAfter?: number; expireOnce?: number } = {}) {
  const ranges: string[] = []
  const grants: string[] = []
  let served = 0

  const request = vi.fn(async (_url: unknown, init?: RequestInit) => {
    const headers = init?.headers as Record<string, string>
    const range = headers.Range!
    ranges.push(range)
    grants.push(headers['Atum-Drive-Share-Grant']!)

    if (options.expireOnce !== undefined && served === options.expireOnce) {
      options.expireOnce = undefined

      return new Response(JSON.stringify({ schemaVersion: 1, error: 'matrix_403', reason: 'stream_grant_expired' }), {
        status: 403, headers: { 'content-type': 'application/json' }
      })
    }

    if (options.revokeAfter !== undefined && served >= options.revokeAfter) {
      return new Response(JSON.stringify({ schemaVersion: 1, error: 'matrix_403', reason: 'share_revoked' }), {
        status: 403, headers: { 'content-type': 'application/json' }
      })
    }

    const [, start, end] = /bytes=(\d+)-(\d+)/u.exec(range)!.map(Number)
    served += 1

    return new Response(bytes.slice(start, end! + 1), {
      status: 206,
      headers: { 'content-range': `bytes ${start}-${end}/${bytes.byteLength}` }
    })
  })

  return { request: request as unknown as typeof fetch, ranges, grants }
}

describe('ranged download through the 120 s grant', () => {
  const opened = (size: number, value = 'BwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwc'): DriveShareOpenResponse => ({
    ...(json('fixtures/open.response.json') as unknown as DriveShareOpenResponse),
    item: { kind: 'file', name: 'Q4 budget.pdf', size },
    streamGrant: { value, issuedAtMs: 1_000, expiresAtMs: 121_000 }
  })

  const bytes = new Uint8Array(10).map((_, index) => index)
  const url = matrixDriveShareContentUrl('https://api.atum.test/api/matrix/v1', ids.grant)

  it('asks in ranges and gets exactly those bytes', async () => {
    const server = rangeServer(bytes)
    const written: number[] = []

    const result = await streamMatrixDriveShare({
      url, opened: opened(10), reopen: vi.fn(), signal: AbortSignal.timeout(1_000), request: server.request,
      rangeBytes: 4, now: () => 2_000, sink: { write: async part => { written.push(...part) } }
    })

    expect(url.href).toBe(`https://api.atum.test/atum/drive-shares/${ids.grant}/content`)
    expect(server.ranges).toEqual(['bytes=0-3', 'bytes=4-7', 'bytes=8-9'])
    expect(written).toEqual([...bytes])
    expect(result).toEqual({ bytes: 10, requests: 3 })
  })

  it('renews an expired credential through open and continues', async () => {
    const server = rangeServer(bytes, { expireOnce: 1 })
    const renewed = 'CwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwc'
    const reopen = vi.fn(async () => opened(10, renewed))

    await streamMatrixDriveShare({
      url, opened: opened(10), reopen, signal: AbortSignal.timeout(1_000), request: server.request,
      rangeBytes: 4, now: () => 2_000, sink: { write: async () => {} }
    })

    expect(reopen).toHaveBeenCalledTimes(1)
    expect(server.grants.at(-1)).toBe(renewed)
  })

  it('stops at the next range after a revoke', async () => {
    const server = rangeServer(bytes, { revokeAfter: 1 })
    const written: number[] = []

    await expect(streamMatrixDriveShare({
      url, opened: opened(10), reopen: vi.fn(), signal: AbortSignal.timeout(1_000), request: server.request,
      rangeBytes: 4, now: () => 2_000, sink: { write: async part => { written.push(...part) } }
    })).rejects.toMatchObject({ status: 403, reason: 'share_revoked' })
    expect(written).toEqual([0, 1, 2, 3])
  })

  it('refuses a whole-file answer to a ranged request', async () => {
    const request = vi.fn(async () => new Response(bytes, { status: 200 })) as unknown as typeof fetch

    await expect(streamMatrixDriveShare({
      url, opened: opened(10), reopen: vi.fn(), signal: AbortSignal.timeout(1_000), request,
      rangeBytes: 4, now: () => 2_000, sink: { write: async () => {} }
    })).rejects.toBeInstanceOf(MatrixDriveShareHttpError)
  })
})

describe('Shell transport', () => {
  it('sends the wire header and the bearer, with the grant ID on the path and in the body', async () => {
    const request = vi.fn(async () => new Response(JSON.stringify(json('fixtures/open.response.json')), {
      status: 200, headers: { 'content-type': 'application/json' }
    }))

    await requestMatrixDriveShare('https://api.atum.test/api/matrix/v1', { accessToken: 'token' }, { op: 'open', grantId: ids.grant },
      AbortSignal.timeout(1_000), request as unknown as typeof fetch)

    const [href, init] = request.mock.calls[0] as unknown as [string, RequestInit]
    expect(href).toBe(`https://api.atum.test/api/matrix/v1/drive-shares/${ids.grant}/open`)
    expect(init.headers).toMatchObject({ Authorization: 'Bearer token', 'Atum-Identity-Forward': '1' })
    expect(JSON.parse(String(init.body))).toEqual({ grantId: ids.grant })
  })

  it('maps the error envelope to a typed reason, never provider text', async () => {
    const request = vi.fn(async () => new Response(JSON.stringify(json('fixtures/error.grant-exists.response.json')), {
      status: 409, headers: { 'content-type': 'application/json' }
    }))

    await expect(requestMatrixDriveShare('https://api.atum.test/api/matrix/v1', { accessToken: 't' },
      { op: 'prepare', body: vector.messages['share.prepare.request'] as never }, AbortSignal.timeout(1_000), request as unknown as typeof fetch))
      .rejects.toMatchObject({ status: 409, reason: 'grant_exists', grantId: ids.grant })
  })
})

describe('the capability gate on /me', () => {
  const me = (headers: Record<string, string>) => vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({
    issuer: 'https://auth.atum.test/', subject: 'sub', principal: '91000000-0000-4000-8000-f00000000009'
  }), { status: 200, headers: { 'content-type': 'application/json', ...headers } }))

  const grant = { issuer: 'https://auth.atum.test/', subject: 'sub', accessToken: 't' } as never

  it('is on only when /me answers Atum-Identity-Forward: 1', async () => {
    me({ 'Atum-Identity-Forward': '1' })
    await expect(readDomainIdentity('https://api.atum.test/api/matrix/v1', grant)).resolves.toMatchObject({ identityForward: true })

    me({})
    expect(await readDomainIdentity('https://api.atum.test/api/matrix/v1', grant)).not.toHaveProperty('identityForward')

    me({ 'Atum-Identity-Forward': '2' })
    expect(await readDomainIdentity('https://api.atum.test/api/matrix/v1', grant)).not.toHaveProperty('identityForward')
    vi.restoreAllMocks()
  })
})

describe('helpers', () => {
  it('joins a Drive resource into the contract item ID once', () => {
    expect(matrixDriveShareItemId({ space: 'a-space-id', opaque: '8c1f4b7e-0000-4000-8000-f00000000001' })).toBe(ids.item)
    expect(matrixDriveShareItemId({ space: 'a-space-id', opaque: ids.item })).toBe(ids.item)
  })

  it('picks a free Downloads name', () => {
    const taken = new Set(['/d/Q4 budget.pdf', '/d/Q4 budget (2).pdf'])

    expect(freeDownloadName('/d', 'Q4 budget.pdf', file => taken.has(file))).toBe('/d/Q4 budget (3).pdf')
  })
})
