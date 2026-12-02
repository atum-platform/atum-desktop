import { randomUUID } from 'node:crypto'

import {
  DRIVE_SHARE_STREAM_HEADER,
  driveShareConfirmResponse,
  driveShareError,
  type DriveShareErrorReason,
  driveShareListResponse,
  type DriveShareOpenResponse,
  driveShareOpenResponse,
  driveSharePrepareRequest,
  type DriveSharePrepareResponse,
  driveSharePrepareResponse,
  type DriveShareReceipt,
  driveShareReceipt,
  driveShareRevokeResponse,
  driveShareTransactionId,
  IDENTITY_FORWARD_WIRE,
  IDENTITY_FORWARD_WIRE_HEADER,
  isDriveShareUuid,
  type MatrixDriveShareFailure,
  type MatrixDriveShareResult,
  type MatrixDriveShareView
} from '../../shared/matrix-drive-share'

import type { NativeGrant } from './authorization'
import { readDomainJson } from './domain'

/** One platform refusal: the HTTP status and the typed reason, never provider text. */
export class MatrixDriveShareHttpError extends Error {
  constructor(
    readonly status: number,
    readonly reason?: DriveShareErrorReason,
    readonly grantId?: string
  ) {
    super(`matrix_drive_share_${reason ?? status}`)
  }
}

export type MatrixDriveShareOperation =
  | { op: 'prepare'; body: { requestId: string; roomId: string; recipientMatrixUser: string; itemId: string } }
  | { op: 'confirm'; grantId: string; body: { grantId: string; roomId: string; eventId: string; matrixTransactionId: string } }
  | { op: 'open'; grantId: string }
  | { op: 'revoke'; grantId: string; requestId: string }
  | { op: 'get'; grantId: string }
  | { op: 'list'; role: 'grantor' | 'recipient' }

function route(operation: MatrixDriveShareOperation): { method: 'GET' | 'POST'; path: string; body?: unknown } {
  switch (operation.op) {
    case 'prepare':
      return { method: 'POST', path: '/drive-shares/prepare', body: driveSharePrepareRequest.parse(operation.body) }

    case 'confirm':
      return { method: 'POST', path: `/drive-shares/${operation.grantId}/confirm`, body: operation.body }

    case 'open':
      return { method: 'POST', path: `/drive-shares/${operation.grantId}/open`, body: { grantId: operation.grantId } }

    case 'revoke':
      return {
        method: 'POST',
        path: `/drive-shares/${operation.grantId}/revoke`,
        body: { grantId: operation.grantId, requestId: operation.requestId }
      }

    case 'get':
      return { method: 'GET', path: `/drive-shares/${operation.grantId}` }

    case 'list':
      return { method: 'GET', path: `/drive-shares?role=${operation.role}&limit=100` }
  }
}

/** One Shell call under the native domain bearer. The path ID always equals the body's `grantId`. */
export async function requestMatrixDriveShare(
  resource: string,
  grant: Pick<NativeGrant, 'accessToken'>,
  operation: MatrixDriveShareOperation,
  signal: AbortSignal,
  request: typeof fetch = fetch
): Promise<unknown> {
  if ('grantId' in operation && !isDriveShareUuid(operation.grantId)) {
    throw new MatrixDriveShareHttpError(400)
  }

  const { method, path, body } = route(operation)
  let response: Response

  try {
    response = await request(`${resource}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${grant.accessToken}`,
        Accept: 'application/json',
        [IDENTITY_FORWARD_WIRE_HEADER]: IDENTITY_FORWARD_WIRE,
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' })
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      redirect: 'error',
      credentials: 'omit',
      cache: 'no-store',
      signal
    })
  } catch {
    throw new MatrixDriveShareHttpError(signal.aborted ? 499 : 503, signal.aborted ? undefined : 'provider_unavailable')
  }

  const json = response.headers.get('content-type')?.startsWith('application/json')

  if (response.status !== 200) {
    let reason: DriveShareErrorReason | undefined
    let grantId: string | undefined

    if (json) {
      try {
        const parsed = driveShareError.safeParse(await readDomainJson(response, 4_096))

        if (parsed.success) {
          reason = parsed.data.reason
          grantId = parsed.data.grantId
        }
      } catch {
        // The status alone decides.
      }
    } else {
      await response.body?.cancel()
    }

    throw new MatrixDriveShareHttpError(response.status, reason, grantId)
  }

  if (!json) {
    await response.body?.cancel()
    throw new MatrixDriveShareHttpError(503, 'provider_unavailable')
  }

  return readDomainJson(response, 256 * 1024)
}

/** The ingress byte route beside `/atum/company-files/`, on the configured domain's origin. */
export function matrixDriveShareContentUrl(resource: string, grantId: string): URL {
  const configured = new URL(resource)
  const local = configured.hostname === '127.0.0.1' || configured.hostname === 'localhost'

  if ((configured.protocol !== 'https:' && !(local && configured.protocol === 'http:')) ||
      configured.username || configured.password || !isDriveShareUuid(grantId)) {
    throw new MatrixDriveShareHttpError(400)
  }

  return new URL(`/atum/drive-shares/${grantId}/content`, configured.origin)
}

export const DRIVE_SHARE_RANGE_BYTES = 4 * 1024 * 1024

export interface MatrixDriveShareSink {
  write(bytes: Uint8Array): Promise<void>
}

/**
 * Download one shared file in ranges (identity-forward/1 section 6.3: the ingress rechecks the grant's
 * revision at the start of every ranged request, so a revoke between two ranges stops the next one).
 * An expired or stale credential is renewed through `reopen` (a fresh `open`, which answers why when the
 * share has ended); anything else stops the download. Every range must come back as exactly the bytes asked.
 */
export async function streamMatrixDriveShare(input: {
  url: URL
  opened: DriveShareOpenResponse
  reopen(): Promise<DriveShareOpenResponse>
  sink: MatrixDriveShareSink
  signal: AbortSignal
  request?: typeof fetch
  rangeBytes?: number
  now?: () => number
}): Promise<{ bytes: number; requests: number }> {
  const request = input.request ?? fetch
  const rangeBytes = input.rangeBytes ?? DRIVE_SHARE_RANGE_BYTES
  const now = input.now ?? Date.now
  const size = input.opened.item.size
  const revision = input.opened.revision
  let current = input.opened
  let offset = 0
  let requests = 0
  let renewals = 0

  const renew = async () => {
    // One renewal per range is plenty: a second refusal in a row is not a lapse, it is the answer.
    if (++renewals > 1) {
      throw new MatrixDriveShareHttpError(403, 'revision_stale')
    }

    current = await input.reopen()

    if (current.revision !== revision || current.item.size !== size) {
      throw new MatrixDriveShareHttpError(409, 'revision_stale')
    }
  }

  while (offset < size) {
    input.signal.throwIfAborted()

    if (current.streamGrant.expiresAtMs <= now() + 1_000) {
      await renew()
    }

    const end = Math.min(size, offset + rangeBytes) - 1
    let response: Response
    requests += 1

    try {
      response = await request(input.url, {
        method: 'GET',
        headers: { [DRIVE_SHARE_STREAM_HEADER]: current.streamGrant.value, Range: `bytes=${offset}-${end}` },
        redirect: 'error',
        credentials: 'omit',
        cache: 'no-store',
        signal: input.signal
      })
    } catch {
      throw new MatrixDriveShareHttpError(input.signal.aborted ? 499 : 503, input.signal.aborted ? undefined : 'provider_unavailable')
    }

    if (response.status === 403) {
      let reason: DriveShareErrorReason | undefined

      try {
        const parsed = driveShareError.safeParse(await readDomainJson(response, 4_096))
        reason = parsed.success ? parsed.data.reason : undefined
      } catch {
        reason = undefined
      }

      if (reason === 'stream_grant_expired' || reason === 'revision_stale') {
        await renew()

        continue
      }

      throw new MatrixDriveShareHttpError(403, reason ?? 'share_revoked')
    }

    const expected = end - offset + 1
    const range = response.headers.get('content-range')

    if (response.status !== 206 || range !== `bytes ${offset}-${end}/${size}` || !response.body) {
      await response.body?.cancel()
      throw new MatrixDriveShareHttpError(response.status === 410 ? 410 : 503,
        response.status === 410 ? 'share_revoked' : 'provider_unavailable')
    }

    let received = 0

    for await (const part of response.body as unknown as AsyncIterable<Uint8Array>) {
      received += part.byteLength

      if (received > expected) {
        throw new MatrixDriveShareHttpError(503, 'provider_unavailable')
      }

      await input.sink.write(part)
    }

    if (received !== expected) {
      throw new MatrixDriveShareHttpError(503, 'provider_unavailable')
    }

    offset += expected
    renewals = 0
  }

  return { bytes: offset, requests }
}

/** One durable outbox entry (section 4.2): kept from before prepare until confirm succeeds. */
export interface MatrixDriveShareOutboxEntry {
  requestId: string
  roomId: string
  recipientMatrixUser: string
  itemId: string
  grantId?: string
  matrixTransactionId?: string
  eventId?: string
  createdAtMs: number
}

/** A stored outbox entry is read back only in its exact shape. */
export function matrixDriveShareOutboxEntry(value: unknown): value is MatrixDriveShareOutboxEntry {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return false
  }

  const entry = value as Record<string, unknown>
  const optional = (key: string, test: (item: unknown) => boolean) => entry[key] === undefined || test(entry[key])

  return Object.keys(entry).every(key =>
    ['requestId', 'roomId', 'recipientMatrixUser', 'itemId', 'grantId', 'matrixTransactionId', 'eventId', 'createdAtMs'].includes(key)) &&
    isDriveShareUuid(entry.requestId) &&
    typeof entry.roomId === 'string' && entry.roomId.startsWith('!') &&
    typeof entry.recipientMatrixUser === 'string' && entry.recipientMatrixUser.startsWith('@') &&
    typeof entry.itemId === 'string' && /^[!-~]{1,1024}$/u.test(entry.itemId) &&
    optional('grantId', isDriveShareUuid) &&
    optional('matrixTransactionId', item => item === `atum-ds-${String(entry.requestId)}`) &&
    optional('eventId', item => typeof item === 'string' && /^\$[!-~]{1,511}$/u.test(item)) &&
    Number.isSafeInteger(entry.createdAtMs)
}

export interface MatrixDriveShareOutbox {
  read(): MatrixDriveShareOutboxEntry[]
  write(entries: MatrixDriveShareOutboxEntry[]): void
}

export interface MatrixDriveSharePorts {
  platform(operation: MatrixDriveShareOperation, signal: AbortSignal): Promise<unknown>
  sendEvent(input: { roomId: string; content: DriveSharePrepareResponse['event']; matrixTransactionId: string }): Promise<string>
  outbox: MatrixDriveShareOutbox
  newId?: () => string
  now?: () => number
}

/** A prepared grant with no confirm for a day is cancelled by the platform sweeper; the outbox drops it too. */
const OUTBOX_MAX_AGE_MS = 24 * 60 * 60 * 1000

export function matrixDriveShareFailure(error: unknown): MatrixDriveShareFailure {
  if (!(error instanceof MatrixDriveShareHttpError)) {
    return 'unavailable'
  }

  switch (error.reason) {
    case 'grant_exists':
      return 'already_shared'

    case 'room_not_direct':
      return 'not_direct'

    case 'item_not_owned':
      return 'not_owned'

    case 'recipient_unavailable':
      return 'recipient_unavailable'

    case 'item_unavailable':
      return 'item_unavailable'

    case 'share_revoked':
      return 'revoked'

    case 'rate_limited':
      return 'rate_limited'

    default:
      return error.status === 410 ? 'revoked' : 'unavailable'
  }
}

const sameTarget = (entry: MatrixDriveShareOutboxEntry, target: Omit<MatrixDriveShareOutboxEntry, 'requestId' | 'createdAtMs'>) =>
  entry.roomId === target.roomId && entry.recipientMatrixUser === target.recipientMatrixUser && entry.itemId === target.itemId

/**
 * The grantor's side of identity-forward/1: prepare, send the exact returned event under
 * `atum-ds-<requestId>`, confirm. The request ID is written to the outbox before prepare, so a retry,
 * a crash or a lost reply resumes with the same request ID and transaction ID and creates nothing twice.
 */
export class MatrixDriveShares {
  private readonly running = new Map<string, Promise<MatrixDriveShareResult<{ grantId: string; eventId: string }>>>()

  constructor(private readonly ports: MatrixDriveSharePorts) {}

  private now(): number {
    return (this.ports.now ?? Date.now)()
  }

  private entries(): MatrixDriveShareOutboxEntry[] {
    const cutoff = this.now() - OUTBOX_MAX_AGE_MS

    return this.ports.outbox.read().filter(entry => entry.createdAtMs > cutoff)
  }

  private save(entry: MatrixDriveShareOutboxEntry): void {
    this.ports.outbox.write([...this.entries().filter(item => item.requestId !== entry.requestId), entry])
  }

  private drop(requestId: string): void {
    this.ports.outbox.write(this.entries().filter(item => item.requestId !== requestId))
  }

  share(
    target: { roomId: string; recipientMatrixUser: string; itemId: string },
    signal: AbortSignal
  ): Promise<MatrixDriveShareResult<{ grantId: string; eventId: string }>> {
    const key = `${target.roomId}\n${target.recipientMatrixUser}\n${target.itemId}`
    const running = this.running.get(key)

    if (running) {
      return running
    }

    const existing = this.entries().find(entry => sameTarget(entry, target))
    const entry = existing ?? { ...target, requestId: (this.ports.newId ?? randomUUID)(), createdAtMs: this.now() }

    if (!existing) {
      this.save(entry)
    }

    const task = this.run(entry, signal).finally(() => this.running.delete(key))
    this.running.set(key, task)

    return task
  }

  /** Finish every share a restart or a lost reply interrupted, with the same request and transaction IDs. */
  async resume(signal: AbortSignal): Promise<void> {
    for (const entry of this.entries()) {
      await this.share(entry, signal).catch(() => undefined)
    }
  }

  private async run(
    entry: MatrixDriveShareOutboxEntry,
    signal: AbortSignal
  ): Promise<MatrixDriveShareResult<{ grantId: string; eventId: string }>> {
    let prepared: DriveSharePrepareResponse

    try {
      prepared = driveSharePrepareResponse.parse(await this.ports.platform({
        op: 'prepare',
        body: { requestId: entry.requestId, roomId: entry.roomId, recipientMatrixUser: entry.recipientMatrixUser, itemId: entry.itemId }
      }, signal))
    } catch (error) {
      // A refusal that no retry changes ends this entry; an outage keeps it for the next try.
      if (error instanceof MatrixDriveShareHttpError && error.status >= 400 && error.status < 500 && error.status !== 429) {
        this.drop(entry.requestId)
      }

      return { ok: false, failure: matrixDriveShareFailure(error) }
    }

    if (prepared.requestId !== entry.requestId || prepared.matrixTransactionId !== driveShareTransactionId(entry.requestId)) {
      return { ok: false, failure: 'unavailable' }
    }

    const sent = { ...entry, grantId: prepared.grantId, matrixTransactionId: prepared.matrixTransactionId }
    this.save(sent)

    let eventId: string

    try {
      eventId = entry.eventId ?? await this.ports.sendEvent({
        roomId: entry.roomId,
        content: prepared.event,
        matrixTransactionId: prepared.matrixTransactionId
      })

      if (!/^\$[!-~]{1,511}$/u.test(eventId)) {
        throw new Error('matrix_drive_share_send_unknown')
      }
    } catch {
      return { ok: false, failure: 'send_unknown' }
    }

    this.save({ ...sent, eventId })

    try {
      driveShareConfirmResponse.parse(await this.ports.platform({
        op: 'confirm',
        grantId: prepared.grantId,
        body: { grantId: prepared.grantId, roomId: entry.roomId, eventId, matrixTransactionId: prepared.matrixTransactionId }
      }, signal))
    } catch (error) {
      if (error instanceof MatrixDriveShareHttpError && (error.reason === 'grant_state_conflict' || error.status === 404)) {
        this.drop(entry.requestId)
      }

      return { ok: false, failure: matrixDriveShareFailure(error) }
    }

    this.drop(entry.requestId)

    return { ok: true, value: { grantId: prepared.grantId, eventId } }
  }

  async receipt(grantId: string, signal: AbortSignal): Promise<MatrixDriveShareView> {
    try {
      const receipt = driveShareReceipt.parse(await this.ports.platform({ op: 'get', grantId }, signal))

      return matrixDriveShareView(receipt)
    } catch (error) {
      if (error instanceof MatrixDriveShareHttpError && error.status === 410) {
        return { state: 'revoked' }
      }

      if (error instanceof MatrixDriveShareHttpError && error.status === 404) {
        return { state: 'unavailable' }
      }

      throw error
    }
  }

  async open(grantId: string, signal: AbortSignal): Promise<DriveShareOpenResponse> {
    return driveShareOpenResponse.parse(await this.ports.platform({ op: 'open', grantId }, signal))
  }

  async revoke(grantId: string, signal: AbortSignal): Promise<MatrixDriveShareResult<{ state: 'revoked' | 'cancelled' }>> {
    try {
      const value = driveShareRevokeResponse.parse(await this.ports.platform({
        op: 'revoke',
        grantId,
        requestId: (this.ports.newId ?? randomUUID)()
      }, signal))

      return { ok: true, value: { state: value.state } }
    } catch (error) {
      return { ok: false, failure: matrixDriveShareFailure(error) }
    }
  }

  async sharedByMe(signal: AbortSignal): Promise<MatrixDriveShareResult<DriveShareReceipt[]>> {
    try {
      const list = driveShareListResponse.parse(await this.ports.platform({ op: 'list', role: 'grantor' }, signal))

      return { ok: true, value: list.items.filter(item => item.role === 'grantor') }
    } catch (error) {
      return { ok: false, failure: matrixDriveShareFailure(error) }
    }
  }
}

/** The window's view of one receipt; the state is the platform's, never derived from the event. */
export function matrixDriveShareView(receipt: DriveShareReceipt): MatrixDriveShareView {
  switch (receipt.state) {
    case 'active':
      return { state: 'active', receipt }

    case 'prepared':
      return receipt.role === 'grantor' ? { state: 'prepared', receipt } : { state: 'unavailable' }

    case 'revoked':
      return { state: 'revoked', receipt }

    case 'cancelled':
      return { state: 'unavailable' }
  }
}

/** A Drive row's metadata resource as the contract's item ID: `<space>!<node>`. */
export function matrixDriveShareItemId(resource: { space: string; opaque: string }): string {
  if (!/^[!-~]{1,255}$/u.test(resource.space) || !/^[!-~]{1,255}$/u.test(resource.opaque)) {
    throw new MatrixDriveShareHttpError(400)
  }

  // OpenCloud's own IDs already join space and node with `!`; a resource whose opaque part carries the
  // space is passed through unchanged rather than doubled.
  return resource.opaque.startsWith(`${resource.space}!`) ? resource.opaque : `${resource.space}!${resource.opaque}`
}
