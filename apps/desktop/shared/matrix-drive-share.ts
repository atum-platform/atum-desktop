import { z } from 'zod'

/**
 * `atum.identity-forward/1` (contracts/atum-identity-forward-v1): one person shares one Drive file with
 * the other person of a two-person chat, and can take the access back. The desktop vendors no protocol
 * package, so the closed shapes of `packages/protocol/src/identity-forward.ts` are mirrored here and
 * checked against the vendored fixtures (drive-share-contract.test.ts).
 *
 * The room event carries only a grant ID and a kind. A file's name, size and type reach a client only
 * from the authenticated receipt and open responses; never from the event.
 */
export const IDENTITY_FORWARD_WIRE_HEADER = 'Atum-Identity-Forward'
export const IDENTITY_FORWARD_WIRE = '1'
export const DRIVE_SHARE_EVENT_KEY = 'io.atum.drive_share'
export const DRIVE_SHARE_EVENT_BODY = 'Shared a Drive item with you in Atum.'
export const DRIVE_SHARE_TRANSACTION_PREFIX = 'atum-ds-'
export const DRIVE_SHARE_STREAM_GRANT_TTL_MS = 120_000
export const DRIVE_SHARE_STREAM_HEADER = 'Atum-Drive-Share-Grant'
/** "Send a copy" of a Drive file sends the bytes as an ordinary file message, up to this size. */
export const DRIVE_SHARE_COPY_MAX_BYTES = 50 * 1024 * 1024

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u
const uuid = z.string().regex(UUID)
const matrixUser = z.string().min(4).max(512).regex(/^@[!-9;-~]{1,255}:[!-~]{1,255}$/u)
const roomId = z.string().min(4).max(512).regex(/^![!-9;-~]{1,255}:[!-~]{1,255}$/u)
const eventId = z.string().min(2).max(512).regex(/^\$[!-~]{1,511}$/u)
const transactionId = z.string().length(44).regex(/^atum-ds-[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u)
const printable = (max: number) => z.string().min(1).max(max).regex(/^[!-~]+$/u)
const revision = z.number().int().min(1).max(Number.MAX_SAFE_INTEGER)
const epochMs = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER)
// eslint-disable-next-line no-control-regex
const displayName = z.string().min(1).max(255).regex(/^[^/\\\u0000-\u001f]+$/u)

export const driveShareKind = z.enum(['file'])
export const driveShareState = z.enum(['prepared', 'active', 'revoked', 'cancelled'])
export type DriveShareState = z.infer<typeof driveShareState>

export const isDriveShareUuid = (value: unknown): value is string => typeof value === 'string' && UUID.test(value)

/** The grantor's deterministic Matrix transaction ID for one prepare request. */
export function driveShareTransactionId(requestId: string): string {
  return `${DRIVE_SHARE_TRANSACTION_PREFIX}${uuid.parse(requestId)}`
}

export const driveShareEventContent = z.object({
  msgtype: z.literal('m.text'),
  body: z.literal(DRIVE_SHARE_EVENT_BODY),
  [DRIVE_SHARE_EVENT_KEY]: z.object({ v: z.literal(1), grant_id: uuid, kind: driveShareKind }).strict()
}).strict()
export type DriveShareEventContent = z.infer<typeof driveShareEventContent>

/** The grant a received room message names, or undefined. Anything but the exact closed shape is not a share. */
export function driveShareEventGrant(content: unknown): { grantId: string; kind: 'file' } | undefined {
  const parsed = driveShareEventContent.safeParse(content)

  return parsed.success
    ? { grantId: parsed.data[DRIVE_SHARE_EVENT_KEY].grant_id, kind: parsed.data[DRIVE_SHARE_EVENT_KEY].kind }
    : undefined
}

export const driveSharePrepareRequest = z.object({
  requestId: uuid, roomId, recipientMatrixUser: matrixUser, itemId: printable(1024)
}).strict()
export type DriveSharePrepareRequest = z.infer<typeof driveSharePrepareRequest>

export const driveSharePrepareResponse = z.object({
  schemaVersion: z.literal(1),
  state: z.enum(['prepared', 'active']),
  grantId: uuid,
  requestId: uuid,
  revision,
  kind: driveShareKind,
  matrixTransactionId: transactionId,
  event: driveShareEventContent,
  replayed: z.boolean()
}).strict().superRefine((value, ctx) => {
  if (value.event[DRIVE_SHARE_EVENT_KEY].grant_id !== value.grantId) {
    ctx.addIssue({ code: 'custom', path: ['event'], message: 'the event must name this grant' })
  }

  if (value.event[DRIVE_SHARE_EVENT_KEY].kind !== value.kind) {
    ctx.addIssue({ code: 'custom', path: ['event'], message: 'the event kind must equal the grant kind' })
  }

  if (value.matrixTransactionId !== `${DRIVE_SHARE_TRANSACTION_PREFIX}${value.requestId}`) {
    ctx.addIssue({ code: 'custom', path: ['matrixTransactionId'], message: 'the transaction ID derives from the request ID' })
  }
})
export type DriveSharePrepareResponse = z.infer<typeof driveSharePrepareResponse>

export const driveShareConfirmRequest = z.object({ grantId: uuid, roomId, eventId, matrixTransactionId: transactionId }).strict()
export const driveShareConfirmResponse = z.object({
  schemaVersion: z.literal(1), state: z.literal('active'), grantId: uuid, revision, replayed: z.boolean()
}).strict()

export const driveShareOpenResponse = z.object({
  schemaVersion: z.literal(1),
  state: z.literal('ready'),
  grantId: uuid,
  revision,
  item: z.object({
    kind: driveShareKind,
    name: displayName,
    size: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
    contentType: z.string().min(3).max(128).regex(/^[A-Za-z0-9!#$&^_.+-]{1,64}\/[A-Za-z0-9!#$&^_.+-]{1,63}$/u).optional()
  }).strict(),
  streamGrant: z.object({
    value: z.string().regex(/^[A-Za-z0-9_-]{43}$/u),
    issuedAtMs: epochMs,
    expiresAtMs: epochMs
  }).strict()
}).strict().superRefine((value, ctx) => {
  const { issuedAtMs, expiresAtMs } = value.streamGrant

  if (expiresAtMs <= issuedAtMs || expiresAtMs - issuedAtMs > DRIVE_SHARE_STREAM_GRANT_TTL_MS) {
    ctx.addIssue({ code: 'custom', path: ['streamGrant', 'expiresAtMs'], message: 'a stream grant lives at most 120 seconds' })
  }
})
export type DriveShareOpenResponse = z.infer<typeof driveShareOpenResponse>

export const driveShareRevokeRequest = z.object({ grantId: uuid, requestId: uuid }).strict()
export const driveShareRevokeResponse = z.object({
  schemaVersion: z.literal(1), state: z.enum(['revoked', 'cancelled']), grantId: uuid, revision, replayed: z.boolean()
}).strict()

export const driveShareReceipt = z.object({
  schemaVersion: z.literal(1),
  grantId: uuid,
  role: z.enum(['grantor', 'recipient']),
  state: driveShareState,
  revision,
  kind: driveShareKind,
  counterpartMatrixUser: matrixUser,
  name: displayName.optional(),
  createdAtMs: epochMs,
  activatedAtMs: epochMs.optional(),
  endedAtMs: epochMs.optional()
}).strict()
export type DriveShareReceipt = z.infer<typeof driveShareReceipt>

export const driveShareListResponse = z.object({
  schemaVersion: z.literal(1),
  items: z.array(driveShareReceipt).max(100),
  nextCursor: z.union([z.null(), printable(512)])
}).strict()
export type DriveShareListResponse = z.infer<typeof driveShareListResponse>

export const DRIVE_SHARE_ERROR_REASONS = [
  'recipient_unavailable', 'room_not_direct', 'item_not_owned', 'item_unavailable', 'grant_exists',
  'delivery_unconfirmed', 'share_unavailable', 'share_revoked', 'grant_state_conflict',
  'stream_grant_expired', 'revision_stale', 'rate_limited', 'provider_unavailable'
] as const
export type DriveShareErrorReason = (typeof DRIVE_SHARE_ERROR_REASONS)[number]

/** The error envelope. `reason` may be absent (a reused request ID is `matrix_409` with no reason). */
export const driveShareError = z.object({
  schemaVersion: z.literal(1),
  error: z.enum(['matrix_400', 'matrix_401', 'matrix_403', 'matrix_404', 'matrix_409', 'matrix_410', 'matrix_429', 'matrix_503']),
  reason: z.enum(DRIVE_SHARE_ERROR_REASONS).optional(),
  grantId: uuid.optional(),
  retryAfterSeconds: z.number().int().min(1).max(86_400).optional()
}).strict()

/**
 * What the window is told about one share. `state` is the platform's, never derived here; `unavailable`
 * is the one answer for "unknown, not yours, not active yet, or the file can't be read now".
 */
export type MatrixDriveShareView =
  | { state: 'active' | 'prepared'; receipt: DriveShareReceipt }
  | { state: 'revoked'; receipt?: DriveShareReceipt }
  | { state: 'unavailable' }

/** Main-process failure codes the window may show. Never provider text. */
export type MatrixDriveShareFailure =
  | 'unavailable'
  | 'already_shared'
  | 'not_direct'
  | 'not_owned'
  | 'recipient_unavailable'
  | 'item_unavailable'
  | 'revoked'
  | 'rate_limited'
  | 'send_unknown'

export type MatrixDriveShareResult<T> = { ok: true; value: T } | { ok: false; failure: MatrixDriveShareFailure }

/** The window's narrow bridge. Main owns every platform call, the outbox, and the byte stream. */
export interface MatrixDriveShareBridge {
  /** True only while `/me` advertises `Atum-Identity-Forward: 1`. null: not known now. */
  available(): Promise<boolean | null>
  /** Share access to one Drive row with the other person of a two-person chat. */
  share(input: { rowId: string; driveRevision: number; roomId: string; recipientMatrixUser: string }):
    Promise<MatrixDriveShareResult<{ grantId: string; eventId: string }>>
  /** Send a plain copy of one Drive row into a chat, as an ordinary file message. */
  sendCopy(input: { rowId: string; roomId: string }): Promise<MatrixDriveShareResult<{ eventId: string }>>
  receipt(grantId: string): Promise<MatrixDriveShareView>
  /** Stream the file through the 120 s grant in ranges, save it under Downloads, and open it. */
  open(grantId: string): Promise<MatrixDriveShareResult<{ name: string }>>
  revoke(grantId: string): Promise<MatrixDriveShareResult<{ state: 'revoked' | 'cancelled' }>>
  sharedByMe(): Promise<MatrixDriveShareResult<DriveShareReceipt[]>>
}

/** Trusted main -> hidden human SDK only: send the exact event prepare returned, under its transaction ID. */
export interface MatrixDriveShareSdkCommand {
  kind: 'driveShareSend'
  roomId: string
  content: DriveShareEventContent
  matrixTransactionId: string
}

export const MATRIX_DRIVE_SHARE_IPC = 'matrix:drive-share:request' as const
