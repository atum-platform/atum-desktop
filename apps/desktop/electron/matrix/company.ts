import { z } from 'zod'

import type {
  MatrixCompany,
  MatrixCompanyChannel,
  MatrixCompanyChannel11,
  MatrixCompanyChannelDirectory,
  MatrixCompanyChannelDirectory11,
  MatrixCompanyChannelSnapshot,
  MatrixCompanyChannelSnapshot11,
  MatrixCompanyDirectory11,
  MatrixCompanyErrorCode,
  MatrixCompanyInvitation,
  MatrixCompanyInvitation11,
  MatrixCompanyLeave11,
  MatrixCompanyMember11,
  MatrixCompanyMutation,
  MatrixCompanyProject11,
  MatrixCompanyProjectReaderGapCode,
  MatrixCompanyProjectReaderSource,
  MatrixCompanyProjectReaderStatus,
  MatrixCompanyProjectSource,
  MatrixCompanyProjectSources,
  MatrixCompanyRemoval11,
  MatrixCompanyRequest,
  MatrixCompanySnapshot,
  MatrixCompanySnapshot11,
  MatrixCompanySnapshot112,
  MatrixCompanyValue,
  MatrixCompanyWallet
} from '../../shared/matrix-company'
import {
  decodeCompanyWorkspaceCreateBotResult,
  parseCompanyWorkspaceCreateBotInput
} from '../../shared/matrix-company-bot-profile'
import { matrixCompanyFileRef } from '../../shared/matrix-company-files'
import {
  isTeamSpaceAction,
  isTeamSpaceEphemeral,
  isTeamSpaceRead,
  type MatrixCompanyRefusalFamily,
  matrixCompanyRefusalFamily,
  type MatrixCompanyRefusalReason,
  parseMatrixCompanyRefusal,
  type TeamSpaceRequest
} from '../../shared/matrix-company-team-space'

import type { NativeGrant } from './authorization'
import { parseTeamSpaceRequest, parseTeamSpaceResponse, type TeamSpaceHeaders, teamSpaceRoute } from './company-team-space'
import { readDomainJson } from './domain'

const UUID_RE = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/
const ISO_TS_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/
const EVENT_ID_RE = /^\$[!-~]{1,511}$/
const ROOM_ID_RE = /^![!-9;-~]{1,255}:[!-~]{1,255}$/
const AVATAR_URI_RE = /^mxc:\/\/[A-Za-z0-9._-]{1,255}\/[A-Za-z0-9_-]{1,255}$/

const isCleanUtf8 = (v: string) =>
  v.trim() === v &&
  [...v].every(c => c.charCodeAt(0) > 31 && c.charCodeAt(0) !== 127) &&
  Buffer.from(v, 'utf8').toString('utf8') === v

const zUuid = z.string().regex(UUID_RE)
const zPosInt = z.number().int().min(1).max(Number.MAX_SAFE_INTEGER)
const zNonNegInt = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER)
const zTimestamp = z
  .string()
  .max(64)
  .regex(ISO_TS_RE)
  .refine(v => Number.isFinite(Date.parse(v)))
const zName = z.string().min(1).max(120).refine(isCleanUtf8)
const zChannelName = z.string().refine(v => [...v].length > 0 && [...v].length <= 80 && isCleanUtf8(v))
const zRole = z.enum(['admin', 'member'])
const zMemberRef = z.string().regex(/^[A-Za-z0-9_-]{43}$/)
const zHandle = z.string().regex(/^[a-z][a-z0-9_]{2,31}$/)
const zHandleInput = z
  .string()
  .regex(/^@?[A-Za-z][A-Za-z0-9_]{2,31}$/)
  .refine(v => Buffer.byteLength(v, 'utf8') <= 33)
const zAvatarUri = z.string().regex(AVATAR_URI_RE)
const zRoomId = z.string().regex(ROOM_ID_RE)
const zChannelState = z.enum(['provisioning', 'active', 'archived'])
const zMemberState = z.enum(['invited', 'active', 'revoking', 'removed'])
const zRevokingOrRemoved = z.enum(['revoking', 'removed'])
const zReaderGap = z.enum([
  'assignment_unavailable',
  'lease_contention',
  'roster_unresolved',
  'backfill_pending',
  'history_gap',
  'join_changed',
  'file_unavailable',
  'receipt_pending',
  'reader_unavailable'
])

const zRoomState = z.union([
  z.strictObject({ state: z.literal('ready'), roomId: zRoomId }),
  z.strictObject({
    state: z.enum(['not_provisioned', 'provisioning', 'reconciling', 'failed']),
    roomId: z.null()
  })
])

const uniqueBy = <T>(items: readonly T[], key: (item: T) => string): boolean =>
  new Set(items.map(key)).size === items.length

const zUniqueArray = <T>(schema: z.ZodType<T>, key: (item: T) => string, min = 0) =>
  z
    .array(schema)
    .min(min)
    .max(100)
    .refine(items => uniqueBy(items, key))

export class MatrixCompanyError extends Error {
  constructor(
    readonly code: MatrixCompanyErrorCode,
    readonly retryAfterSeconds?: number,
    readonly reason?: MatrixCompanyRefusalReason
  ) {
    super(`matrix_company_${code}`)
  }
}

const LEGACY_READ_ACTIONS: ReadonlySet<string> = new Set([
  'list',
  'read',
  'wallet',
  'list-channels',
  'read-channel',
  'project-sources',
  'project-reader'
])

/** One answer for every caller: a read is retried freely, anything else is a journalled intent. */
export function isMatrixCompanyRead(action: string): boolean {
  return LEGACY_READ_ACTIONS.has(action) || isTeamSpaceRead(action)
}

export function isMatrixCompanyMutation(input: MatrixCompanyRequest): input is MatrixCompanyMutation {
  return !isMatrixCompanyRead(input.action) && !isTeamSpaceEphemeral(input.action)
}

function invalid(): never {
  throw new MatrixCompanyError('invalid')
}

function parseOrInvalid<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value)

  return result.success ? result.data : invalid()
}

const LegacyRequestSchema = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('list') }),
  z.strictObject({ action: z.enum(['read', 'wallet', 'list-channels']), companyId: zUuid }),
  z.strictObject({ action: z.literal('read-channel'), companyId: zUuid, channelId: zUuid }),
  z.strictObject({ action: z.enum(['project-sources', 'project-reader']), companyId: zUuid, projectId: zUuid }),
  z.strictObject({
    action: z.literal('create-channel'),
    companyId: zUuid,
    requestId: zUuid,
    displayName: zChannelName,
    projectId: zUuid.optional()
  }),
  z.strictObject({
    action: z.enum(['archive-channel', 'restore-channel']),
    companyId: zUuid,
    channelId: zUuid,
    requestId: zUuid
  }),
  z.strictObject({
    action: z.literal('include-project-channel-source'),
    companyId: zUuid,
    projectId: zUuid,
    requestId: zUuid,
    channelId: zUuid,
    expectedSourceGeneration: zNonNegInt
  }),
  z.strictObject({
    action: z.literal('include-project-file-source'),
    companyId: zUuid,
    projectId: zUuid,
    requestId: zUuid,
    fileId: zUuid,
    revision: z.literal(1),
    expectedSourceGeneration: zNonNegInt
  }),
  z.strictObject({
    action: z.literal('withdraw-project-source'),
    companyId: zUuid,
    projectId: zUuid,
    requestId: zUuid,
    sourceId: zUuid,
    expectedSourceGeneration: zNonNegInt
  }),
  z.strictObject({
    action: z.literal('funding'),
    companyId: zUuid,
    requestId: zUuid,
    enabled: z.boolean(),
    taskLimit: zPosInt
  }),
  z.strictObject({
    action: z.literal('create'),
    requestId: zUuid,
    displayName: zName,
    bot: z.unknown().optional()
  }),
  z.strictObject({ action: z.literal('accept'), companyId: zUuid, requestId: zUuid, invitationId: zUuid }),
  z.strictObject({ action: z.literal('create-project'), companyId: zUuid, requestId: zUuid, displayName: zName }),
  z.strictObject({
    action: z.literal('invite'),
    companyId: zUuid,
    requestId: zUuid,
    memberHandle: zHandleInput,
    role: zRole
  }),
  z.strictObject({ action: z.literal('remove-member'), companyId: zUuid, requestId: zUuid, memberRef: zMemberRef }),
  z.strictObject({ action: z.literal('leave'), companyId: zUuid, requestId: zUuid })
])

/** Closed IPC vocabulary: no URL, token, actor, owner or payer from the renderer. */
export function parseMatrixCompanyRequest(v: unknown, homeserverName?: string | null): MatrixCompanyRequest {
  if (v === null || typeof v !== 'object' || Array.isArray(v)) {
    invalid()
  }

  const raw = v as Record<string, unknown>

  if (isTeamSpaceAction(raw.action)) {
    return parseTeamSpaceRequest(raw) ?? invalid()
  }

  const parsed = parseOrInvalid(LegacyRequestSchema, raw)

  if (parsed.action === 'create-channel') {
    return {
      action: 'create-channel',
      companyId: parsed.companyId,
      requestId: parsed.requestId,
      displayName: parsed.displayName,
      ...(parsed.projectId !== undefined ? { projectId: parsed.projectId } : {})
    }
  }

  if (parsed.action === 'create') {
    if (parsed.bot === undefined) {
      return { action: 'create', requestId: parsed.requestId, displayName: parsed.displayName }
    }

    const bot = parseCompanyWorkspaceCreateBotInput(parsed.bot, homeserverName)

    if (!bot) {
      invalid()
    }

    return { action: 'create', requestId: parsed.requestId, displayName: parsed.displayName, bot }
  }

  return parsed
}

const CompanySchema: z.ZodType<MatrixCompany> = z.strictObject({
  id: zUuid,
  displayName: zName,
  role: zRole,
  authorityGeneration: zPosInt
})

const InvitationSchema: z.ZodType<MatrixCompanyInvitation> = z.strictObject({
  id: zUuid,
  companyId: zUuid,
  displayName: zName,
  role: zRole
})

const channelSchema = (companyId: string, channelId?: string): z.ZodType<MatrixCompanyChannel> =>
  z.strictObject({
    id: channelId !== undefined ? z.literal(channelId) : zUuid,
    companyId: z.literal(companyId),
    displayName: zChannelName,
    visibility: z.literal('company'),
    state: zChannelState,
    projectId: zUuid.nullable(),
    authorityGeneration: zPosInt,
    channelGeneration: zPosInt
  }) as z.ZodType<MatrixCompanyChannel>

const channelSnapshotSchema = (companyId: string, channelId?: string): z.ZodType<MatrixCompanyChannelSnapshot> =>
  z.strictObject({
    schemaVersion: z.literal(1),
    channel: channelSchema(companyId, channelId),
    memberPrincipals: zUniqueArray(zUuid, x => x, 1),
    room: zRoomState
  }) as z.ZodType<MatrixCompanyChannelSnapshot>

const projectSourcesSchema = (companyId: string, projectId: string): z.ZodType<MatrixCompanyProjectSources> => {
  const zEligibleChannel = z.strictObject({
    channelId: zUuid,
    displayName: zChannelName,
    state: z.literal('ready')
  })

  const zEligibleFile = z
    .strictObject({
      file: z.unknown(),
      channelId: zUuid,
      eventId: z.string().regex(EVENT_ID_RE),
      publishedAt: zTimestamp
    })
    .transform((row, ctx) => {
      const file = matrixCompanyFileRef(row.file, { companyId, target: { kind: 'channel', channelId: row.channelId } })

      if (!file) {
        ctx.addIssue({ code: 'custom' })

        return z.NEVER
      }

      return { file, channelId: row.channelId, eventId: row.eventId, publishedAt: row.publishedAt }
    })

  const zSourceBase = {
    id: zUuid,
    state: z.enum(['active', 'withdrawn']),
    channelId: zUuid,
    enrolledAt: zTimestamp,
    withdrawnAt: zTimestamp.nullable()
  }

  const zSource: z.ZodType<MatrixCompanyProjectSource> = z
    .discriminatedUnion('kind', [
      z.strictObject({ ...zSourceBase, kind: z.literal('channel') }),
      z.strictObject({ ...zSourceBase, kind: z.literal('company_file'), file: z.unknown() })
    ])
    .transform((row, ctx): MatrixCompanyProjectSource => {
      if ((row.state === 'active') !== (row.withdrawnAt === null)) {
        ctx.addIssue({ code: 'custom' })

        return z.NEVER
      }

      if (row.kind === 'channel') {
        return row as MatrixCompanyProjectSource
      }

      const file = matrixCompanyFileRef(row.file, { companyId, target: { kind: 'channel', channelId: row.channelId } })

      if (!file) {
        ctx.addIssue({ code: 'custom' })

        return z.NEVER
      }

      return { ...row, file } as MatrixCompanyProjectSource
    })

  return z
    .strictObject({
      schemaVersion: z.literal(1),
      companyId: z.literal(companyId),
      projectId: z.literal(projectId),
      authorityGeneration: zPosInt,
      sourceGeneration: zNonNegInt,
      eligibleChannels: zUniqueArray(zEligibleChannel, c => c.channelId),
      eligibleFiles: zUniqueArray(zEligibleFile, f => f.file.file_id),
      sources: zUniqueArray(zSource, s => s.id),
      coverage: z.strictObject({ state: z.enum(['empty', 'pending']) })
    })
    .refine(row => {
      const active = row.sources.filter(s => s.state === 'active')

      return (
        active.filter(s => s.kind === 'channel').length <= 1 &&
        active.filter(s => s.kind === 'company_file').length <= 1 &&
        (row.sourceGeneration === 0) === (row.sources.length === 0) &&
        (row.coverage.state === 'empty') === (active.length === 0)
      )
    })
}

const projectReaderStatusSchema = (companyId: string, projectId: string): z.ZodType<MatrixCompanyProjectReaderStatus> => {
  const zCoverage = z.union([
    z.strictObject({ state: z.enum(['empty', 'pending']) }),
    z.strictObject({ state: z.literal('live'), lastIngestedAt: zTimestamp }),
    z.strictObject({
      state: z.enum(['paused', 'attention']),
      gapCode: zReaderGap,
      lastIngestedAt: zTimestamp.optional()
    })
  ])

  const zReaderSource = z
    .strictObject({
      sourceId: zUuid,
      kind: z.enum(['channel', 'company_file']),
      state: z.enum(['active', 'withdrawn']),
      channelId: zUuid,
      receiptState: z.enum(['none', 'live', 'paused', 'attention', 'stale']),
      file: z.unknown().optional(),
      lastIngestedAt: zTimestamp.optional(),
      gapCode: zReaderGap.optional()
    })
    .transform((row, ctx): MatrixCompanyProjectReaderSource => {
      const hasFile = row.file !== undefined
      const hasLast = row.lastIngestedAt !== undefined
      const hasGap = row.gapCode !== undefined

      if (
        (row.kind === 'company_file') !== hasFile ||
        (row.receiptState === 'live' && !hasLast) ||
        (row.receiptState === 'none' && (hasLast || hasGap))
      ) {
        ctx.addIssue({ code: 'custom' })

        return z.NEVER
      }

      const file = hasFile
        ? matrixCompanyFileRef(row.file, { companyId, target: { kind: 'channel', channelId: row.channelId } })
        : undefined

      if (hasFile && !file) {
        ctx.addIssue({ code: 'custom' })

        return z.NEVER
      }

      return {
        sourceId: row.sourceId,
        kind: row.kind,
        state: row.state,
        channelId: row.channelId,
        receiptState: row.receiptState,
        ...(file ? { file } : {}),
        ...(row.lastIngestedAt !== undefined ? { lastIngestedAt: row.lastIngestedAt } : {}),
        ...(row.gapCode !== undefined ? { gapCode: row.gapCode as MatrixCompanyProjectReaderGapCode } : {})
      } as MatrixCompanyProjectReaderSource
    })

  return z
    .strictObject({
      schemaVersion: z.literal(2),
      companyId: z.literal(companyId),
      projectId: z.literal(projectId),
      authorityGeneration: zPosInt,
      sourceGeneration: zNonNegInt,
      coverage: zCoverage,
      sources: zUniqueArray(zReaderSource, s => s.sourceId)
    })
    .refine(row => {
      const active = row.sources.filter(s => s.state === 'active')

      return (
        (row.coverage.state === 'empty') === (active.length === 0) &&
        !(row.coverage.state === 'live' && (active.length === 0 || active.some(s => s.receiptState !== 'live'))) &&
        !(row.coverage.state === 'pending' && active.length === 0)
      )
    }) as z.ZodType<MatrixCompanyProjectReaderStatus>
}

const walletSchema = (companyId: string): z.ZodType<MatrixCompanyWallet> =>
  z.strictObject({
    schemaVersion: z.literal(1),
    companyId: z.literal(companyId),
    unit: z.literal('micro_proton'),
    checkoutOpen: z.literal(false),
    balances: z
      .strictObject({
        paid: zNonNegInt,
        earned: zNonNegInt,
        promo: zNonNegInt,
        held: zNonNegInt,
        available: zNonNegInt
      })
      .refine(b => b.available === b.paid + b.earned + b.promo),
    funding: z
      .strictObject({
        enabled: z.boolean(),
        taskLimit: zPosInt.nullable(),
        revision: zNonNegInt
      })
      .refine(p => (p.revision === 0 ? !p.enabled && p.taskLimit === null : p.taskLimit !== null))
  }) as z.ZodType<MatrixCompanyWallet>

const Invitation11Schema: z.ZodType<MatrixCompanyInvitation11> = z.strictObject({
  id: zUuid,
  companyId: zUuid,
  displayName: zName,
  role: zRole,
  inviter: z.strictObject({ handle: zHandle.nullable(), displayName: zName.nullable() })
}) as z.ZodType<MatrixCompanyInvitation11>

const Member11Schema: z.ZodType<MatrixCompanyMember11> = z
  .strictObject({
    memberRef: zMemberRef,
    role: zRole,
    state: zMemberState,
    self: z.boolean(),
    handle: zHandle.nullable(),
    displayName: zName.nullable(),
    avatarUri: zAvatarUri.optional()
  })
  .refine(m => (m.state === 'removed' ? m.handle === null && m.displayName === null && !m.self && m.avatarUri === undefined : true))
  .transform(({ avatarUri, ...rest }) => ({ ...rest, ...(avatarUri !== undefined ? { avatarUri } : {}) })) as z.ZodType<MatrixCompanyMember11>

const snapshot11Schema = (companyId?: string): z.ZodType<MatrixCompanySnapshot11> =>
  z
    .strictObject({
      schemaVersion: z.literal(2),
      company: CompanySchema,
      members: zUniqueArray(Member11Schema, m => m.memberRef, 1),
      projects: zUniqueArray(
        z.strictObject({
          id: zUuid,
          displayName: zName,
          memberRefs: zUniqueArray(zMemberRef, x => x),
          collaboration: z.literal('not_provisioned')
        }),
        p => p.id
      ),
      defaultChannelId: zUuid.nullable()
    })
    .refine(row => {
      if (companyId !== undefined && row.company.id !== companyId) {
        return false
      }

      if (row.company.role === 'member' && row.members.some(m => m.state !== 'active')) {
        return false
      }

      const active = new Set(row.members.filter(m => m.state === 'active').map(m => m.memberRef))

      return row.projects.every(p => p.memberRefs.every(ref => active.has(ref)))
    }) as z.ZodType<MatrixCompanySnapshot11>

const Snapshot112Schema: z.ZodType<MatrixCompanySnapshot112> = z
  .strictObject({
    schemaVersion: z.literal(2),
    company: CompanySchema,
    members: z.unknown(),
    projects: z.unknown(),
    defaultChannelId: z.unknown(),
    bot: z.unknown()
  })
  .transform((row, ctx): MatrixCompanySnapshot112 => {
    const { bot: rawBot, ...baseRecord } = row
    const base = snapshot11Schema().safeParse(baseRecord)
    const bot = decodeCompanyWorkspaceCreateBotResult(rawBot)

    if (!base.success || !bot) {
      ctx.addIssue({ code: 'custom' })

      return z.NEVER
    }

    return { ...base.data, bot }
  })

const channel11Schema = (companyId: string, channelId?: string): z.ZodType<MatrixCompanyChannel11> =>
  z
    .strictObject({
      id: channelId !== undefined ? z.literal(channelId) : zUuid,
      companyId: z.literal(companyId),
      displayName: zChannelName,
      visibility: z.literal('company'),
      state: zChannelState,
      projectId: zUuid.nullable(),
      authorityGeneration: zPosInt,
      channelGeneration: zPosInt,
      systemKey: z.literal('default').optional()
    })
    .transform(({ systemKey, ...rest }) => ({ ...rest, ...(systemKey !== undefined ? { systemKey } : {}) })) as z.ZodType<MatrixCompanyChannel11>

const channelSnapshot11Schema = (companyId: string, channelId?: string): z.ZodType<MatrixCompanyChannelSnapshot11> =>
  z.strictObject({
    schemaVersion: z.literal(2),
    channel: channel11Schema(companyId, channelId),
    memberCount: z.number().int().min(1).max(100),
    room: zRoomState
  }) as z.ZodType<MatrixCompanyChannelSnapshot11>

const Directory11Schema: z.ZodType<MatrixCompanyDirectory11> = z.strictObject({
  schemaVersion: z.literal(2),
  companies: zUniqueArray(CompanySchema, c => c.id),
  invitations: zUniqueArray(Invitation11Schema, i => i.id),
  canCreate: z.boolean()
})

const DirectoryV1Schema = z.strictObject({
  schemaVersion: z.literal(1),
  companies: zUniqueArray(CompanySchema, c => c.id),
  invitations: zUniqueArray(InvitationSchema, i => i.id)
})

const snapshotV1Schema = (companyId?: string): z.ZodType<MatrixCompanySnapshot> =>
  z
    .strictObject({
      schemaVersion: z.literal(1),
      company: CompanySchema,
      members: zUniqueArray(
        z.strictObject({ principal: zUuid, role: zRole, state: zMemberState }),
        m => m.principal
      ),
      projects: zUniqueArray(
        z.strictObject({
          id: zUuid,
          displayName: zName,
          memberPrincipals: zUniqueArray(zUuid, x => x),
          collaboration: z.literal('not_provisioned')
        }),
        p => p.id
      )
    })
    .refine(row => {
      if (companyId !== undefined && row.company.id !== companyId) {
        return false
      }

      if (row.company.role === 'member' && row.members.some(m => m.state !== 'active')) {
        return false
      }

      const active = new Set(row.members.filter(m => m.state === 'active').map(m => m.principal))

      return row.projects.every(p => p.memberPrincipals.every(ref => active.has(ref)))
    })

/** Exact 1.1 parser. The v1 parser above never widens for these shapes. */
function parseCompanyResponse11(v: Record<string, unknown>, input: MatrixCompanyRequest): MatrixCompanyValue {
  if (input.action === 'list') {
    return parseOrInvalid(Directory11Schema, v)
  }

  if (input.action === 'list-channels') {
    return parseOrInvalid(
      z.strictObject({
        schemaVersion: z.literal(2),
        channels: zUniqueArray(channelSnapshot11Schema(input.companyId), c => c.channel.id)
      }) satisfies z.ZodType<MatrixCompanyChannelDirectory11>,
      v
    )
  }

  if (
    input.action === 'read-channel' ||
    input.action === 'create-channel' ||
    input.action === 'archive-channel' ||
    input.action === 'restore-channel'
  ) {
    return parseOrInvalid(
      channelSnapshot11Schema(input.companyId, 'channelId' in input ? input.channelId : undefined),
      v
    )
  }

  if (input.action === 'remove-member') {
    return parseOrInvalid(
      z.strictObject({
        schemaVersion: z.literal(2),
        companyId: z.literal(input.companyId),
        memberRef: z.literal(input.memberRef),
        state: zRevokingOrRemoved,
        authorityGeneration: zPosInt
      }) satisfies z.ZodType<MatrixCompanyRemoval11>,
      v
    )
  }

  if (input.action === 'leave') {
    return parseOrInvalid(
      z.strictObject({
        schemaVersion: z.literal(2),
        companyId: z.literal(input.companyId),
        state: zRevokingOrRemoved,
        retired: z.boolean(),
        authorityGeneration: zPosInt
      }) satisfies z.ZodType<MatrixCompanyLeave11>,
      v
    )
  }

  if (input.action === 'create') {
    return parseOrInvalid(snapshot11Schema(), v)
  }

  if (input.action === 'invite' || input.action === 'accept' || input.action === 'read') {
    return parseOrInvalid(snapshot11Schema(input.companyId), v)
  }

  invalid()
}

export function parseMatrixCompanyResponse(
  v: unknown,
  input: MatrixCompanyRequest,
  headers?: TeamSpaceHeaders
): MatrixCompanyValue {
  if (v === null || typeof v !== 'object' || Array.isArray(v)) {
    invalid()
  }

  const row = v as Record<string, unknown>

  if (isTeamSpaceAction(input.action)) {
    return parseTeamSpaceResponse(input as TeamSpaceRequest, row, headers) ?? invalid()
  }

  if (input.action === 'project-reader') {
    return parseOrInvalid(projectReaderStatusSchema(input.companyId, input.projectId), row)
  }

  if (input.action === 'create' && input.bot !== undefined) {
    return parseOrInvalid(Snapshot112Schema, row)
  }

  if (row.schemaVersion === 2) {
    return parseCompanyResponse11(row, input)
  }

  if (row.schemaVersion !== 1) {
    invalid()
  }

  if (input.action === 'wallet' || input.action === 'funding') {
    return parseOrInvalid(walletSchema(input.companyId), row)
  }

  if (
    input.action === 'project-sources' ||
    input.action === 'include-project-channel-source' ||
    input.action === 'include-project-file-source' ||
    input.action === 'withdraw-project-source'
  ) {
    return parseOrInvalid(projectSourcesSchema(input.companyId, input.projectId), row)
  }

  if (input.action === 'list-channels') {
    return parseOrInvalid(
      z.strictObject({
        schemaVersion: z.literal(1),
        channels: zUniqueArray(channelSnapshotSchema(input.companyId), c => c.channel.id)
      }) satisfies z.ZodType<MatrixCompanyChannelDirectory>,
      row
    )
  }

  if (
    input.action === 'read-channel' ||
    input.action === 'create-channel' ||
    input.action === 'archive-channel' ||
    input.action === 'restore-channel'
  ) {
    return parseOrInvalid(
      channelSnapshotSchema(input.companyId, 'channelId' in input ? input.channelId : undefined),
      row
    )
  }

  if (input.action === 'list') {
    return parseOrInvalid(DirectoryV1Schema, row)
  }

  return parseOrInvalid(snapshotV1Schema('companyId' in input ? input.companyId : undefined), row)
}

interface CompanyRoute {
  method: 'GET' | 'POST' | 'PUT'
  path: string
  /** The `Atum-Company-Wire` value this message family selects. */
  wire: string
  /** An additive command profile the request also names, in its own header (company channel command 1.1). */
  profile?: { header: string; value: string }
  body?: unknown
}

type LegacyCompanyRequest = Exclude<MatrixCompanyRequest, TeamSpaceRequest>

function isTeamSpaceRequest(input: MatrixCompanyRequest): input is TeamSpaceRequest {
  return isTeamSpaceAction(input.action)
}

function legacyRoute(input: LegacyCompanyRequest): CompanyRoute {
  const projectSource =
    input.action === 'project-sources' ||
    input.action === 'include-project-channel-source' ||
    input.action === 'include-project-file-source' ||
    input.action === 'withdraw-project-source'

  const path =
    input.action === 'list' || input.action === 'create'
      ? '/companies'
      : input.action === 'project-reader'
        ? `/companies/${input.companyId}/projects/${input.projectId}/reader`
        : projectSource
          ? `/companies/${input.companyId}/projects/${input.projectId}/sources`
          : input.action === 'list-channels' || input.action === 'create-channel'
            ? `/companies/${input.companyId}/channels`
            : input.action === 'read-channel'
              ? `/companies/${input.companyId}/channels/${input.channelId}`
              : input.action === 'archive-channel' || input.action === 'restore-channel'
                ? `/companies/${input.companyId}/channels/${input.channelId}/${input.action === 'archive-channel' ? 'archive' : 'restore'}`
                : `/companies/${input.companyId}${input.action === 'read' ? '' : `/${input.action}`}`

  const body =
    input.action === 'include-project-channel-source'
      ? {
          requestId: input.requestId,
          operation: 'include_channel',
          channelId: input.channelId,
          expectedSourceGeneration: input.expectedSourceGeneration
        }
      : input.action === 'include-project-file-source'
        ? {
            requestId: input.requestId,
            operation: 'include_file',
            fileId: input.fileId,
            revision: input.revision,
            expectedSourceGeneration: input.expectedSourceGeneration
          }
        : input.action === 'withdraw-project-source'
          ? {
              requestId: input.requestId,
              operation: 'withdraw',
              sourceId: input.sourceId,
              expectedSourceGeneration: input.expectedSourceGeneration
            }
          : (() => {
              const { action: _action, ...fields } = input
              const { companyId: _companyId, channelId: _channelId, projectId: _projectId, ...rest } = fields as Record<
                string,
                unknown
              >

              return rest
            })()

  const wire =
    input.action === 'create' && input.bot !== undefined ? '1.12' : input.action === 'leave' ? '1.11' : '1.1'

  return { method: isMatrixCompanyRead(input.action) ? 'GET' : 'POST', path, wire, body }
}

/** Leave selects 1.11, earlier actions keep 1.1, and every Team Space action carries its own family's. */
export function matrixCompanyRoute(input: MatrixCompanyRequest): CompanyRoute {
  return isTeamSpaceRequest(input) ? teamSpaceRoute(input) : legacyRoute(input)
}

const REFUSAL_STATUS: Readonly<Record<number, MatrixCompanyErrorCode>> = {
  400: 'invalid',
  401: 'authentication',
  403: 'denied',
  404: 'missing',
  409: 'conflict',
  429: 'limit'
}

/**
 * The typed reason of a refusal, when the platform named one the contract defines for that very
 * status. A body that is not a closed refusal says nothing: the status code stands alone.
 */
async function refusalReason(
  response: Response,
  family: MatrixCompanyRefusalFamily
): Promise<MatrixCompanyRefusalReason | undefined> {
  if (!response.headers.get('content-type')?.startsWith('application/json')) {
    await response.body?.cancel()

    return undefined
  }

  try {
    const refusal = parseMatrixCompanyRefusal(await readDomainJson(response, 4096), family)

    return refusal && refusal.error === `matrix_${response.status}` ? refusal.reason : undefined
  } catch {
    return undefined
  }
}

/** The configured native domain resource only; redirects cannot move a bearer token. */
export async function requestMatrixCompany(
  resource: string,
  grant: NativeGrant,
  value: MatrixCompanyRequest,
  signal: AbortSignal
): Promise<MatrixCompanyValue> {
  const input = parseMatrixCompanyRequest(value)
  const route = matrixCompanyRoute(input)
  const read = route.method === 'GET'

  signal.throwIfAborted()

  const response = await fetch(`${resource}${route.path}`, {
    method: route.method,
    headers: {
      Authorization: `Bearer ${grant.accessToken}`,
      Accept: 'application/json',
      'Atum-Company-Wire': route.wire,
      ...(route.profile ? { [route.profile.header]: route.profile.value } : {}),
      ...(!read ? { 'Content-Type': 'application/json' } : {})
    },
    ...(!read ? { body: JSON.stringify(route.body) } : {}),
    redirect: 'error',
    credentials: 'omit',
    cache: 'no-store',
    signal
  })

  if (response.status !== 200) {
    const code: MatrixCompanyErrorCode = REFUSAL_STATUS[response.status] ?? 'unavailable'
    const retry = response.headers.get('Retry-After')
    const seconds =
      retry !== null && /^\d+$/.test(retry) && Number(retry) >= 1 && Number(retry) <= 86400
        ? Number(retry)
        : undefined
    const reason = await refusalReason(response, matrixCompanyRefusalFamily(input.action))
    throw new MatrixCompanyError(code, code === 'limit' ? seconds : undefined, reason)
  }

  if (!response.headers.get('content-type')?.startsWith('application/json')) {
    await response.body?.cancel()
    throw new MatrixCompanyError('unavailable')
  }

  try {
    const data = await readDomainJson(response, 2 * 1024 * 1024)
    signal.throwIfAborted()

    return parseMatrixCompanyResponse(data, input, response.headers)
  } catch {
    throw new MatrixCompanyError('unavailable')
  }
}
