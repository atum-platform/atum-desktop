import { z } from 'zod'

import { parseAppPanelContextIntent } from '../../shared/app-panel-context'
import { APP_UUID } from '../../shared/app-shortcuts'
import { APP_VIEW_IPC } from '../../shared/app-view/ipc'
import { ATUM_MAILBOXES } from '../../shared/atum-company'
import { parseLookRoomAccountData } from '../../shared/look-pack'
import {
  isMatrixComposerSendTransactionId,
  isMatrixIdentityFence,
  MATRIX_CHAT_TITLE_MAX,
  MATRIX_COMPANY_THREADS_MORE_ROOMS_MAX,
  MATRIX_COMPOSER_ATTACH_TXN,
  MATRIX_GROUP_TOPIC_MAX,
  MATRIX_MAX_FILE_BYTES,
  MATRIX_NOTIFICATION_BODY_MAX,
  MATRIX_NOTIFICATION_PUSH_PREVIEW_MAX,
  MATRIX_NOTIFICATION_SUBTITLE_MAX,
  MATRIX_NOTIFICATION_TITLE_MAX,
  MATRIX_PROMPT_MAX,
  MATRIX_REACTION_KEY_MAX,
  MATRIX_REPORT_REASON_MAX,
  MATRIX_SEND_MENTIONS_MAX,
  MATRIX_TURN_QUOTE_MAX,
  type MatrixCommand,
  type MatrixIdentity,
  matrixMessageTooLong,
  type MatrixNewSignIn,
  type MatrixNotificationHint,
  type MatrixSignInMethod,
  type MatrixTurnReply
} from '../../shared/matrix'
import {
  type AssistantReachBlockInput,
  type AssistantReachUnblockInput,
  type AssistantReachUpdateInput,
  type ContactAssistantStartInput,
  isValidAssistantReachAssistantId,
  parseAssistantReachBlockInput,
  parseAssistantReachUnblockInput,
  parseAssistantReachUpdateInput,
  parseContactAssistantStartInput
} from '../../shared/matrix-assistant-reach'
import { isValidChatMemoryRoomId, parseChatMemoryPutRequest } from '../../shared/matrix-chat-memory'
import { matrixCheckInChange, matrixCheckInFeedbackChange } from '../../shared/matrix-check-ins'
import type { MatrixCompanyAvatarPhoto } from '../../shared/matrix-company'
import { type CompanyBotPresetId, isCompanyBotPresetId } from '../../shared/matrix-company-bot-presets'
import {
  companyBotHomeserver,
  isValidCompanyBotHandleCheckQuery,
  isValidCompanyBotUuid,
  type MatrixCompanyBotHandleSetInput,
  type MatrixCompanyBotProfileUpdateInput,
  parseMatrixCompanyBotHandleSetInput,
  parseMatrixCompanyBotProfileUpdateInput
} from '../../shared/matrix-company-bot-profile'
import {
  isValidCompanyPeopleRolesCompanyId,
  type MatrixCompanyMemberDescriptionUpdateInput,
  parseMatrixCompanyMemberDescriptionUpdateInput
} from '../../shared/matrix-company-people-roles'
import {
  isValidPersonalContactId,
  parsePersonalContactRemoveRequest,
  parsePersonalContactSaveRequest,
  parsePersonalContactUpdateRequest
} from '../../shared/matrix-contacts'
import { matrixDisplayPreferenceChange } from '../../shared/matrix-display-preferences'
import { MATRIX_DRAFT_TEXT_MAX_BYTES } from '../../shared/matrix-drafts'
import type { MatrixGuestIntroRequest, MatrixGuestSetRequest } from '../../shared/matrix-guest-intro'
import { isMatrixInvitePrivacyMode } from '../../shared/matrix-invite-privacy'
import { parseMatrixEffort, parseMatrixModel } from '../../shared/matrix-models'
import { MATRIX_NOTES_SELF_COMPANY_ID } from '../../shared/matrix-notes-self'
import { matrixNotificationPolicyChange, validMatrixNotificationOverride } from '../../shared/matrix-notification-policy'
import { sanitizeMatrixNotificationText } from '../../shared/matrix-notification-text'
import type { MatrixPeerBotRequest } from '../../shared/matrix-peer-bots'
import { MATRIX_PET_OVERLAY_IPC, type MatrixPetOverlayAction } from '../../shared/matrix-pet-overlay'
import {
  MATRIX_STATUS_EMOJI_MAX,
  MATRIX_STATUS_TEXT_MAX,
  normalizeMatrixStatusText,
  validMatrixStatusInput
} from '../../shared/matrix-presence'
import { matrixProfilePhoto } from '../../shared/matrix-profile'
import {
  matrixAttachMedia,
  matrixGeoPoint,
  matrixMediaFilenameForMime,
  matrixVoiceNote,
  matrixVoiceTranscriptionProvider,
  sniffMatrixMediaMime
} from '../../shared/matrix-rich-content'
import {
  MATRIX_ROOM_SHARED_MAX_ITEMS,
  MATRIX_ROOM_SHARED_SECTIONS,
  type MatrixRoomSharedSection,
  validMatrixRoomSharedToken
} from '../../shared/matrix-room-shared'
import { parseMatrixCachedRoster } from '../../shared/matrix-roster-cache'
import { parseMatrixShelfModel } from '../../shared/matrix-shelf-models'
import { parseTeamSpaceSidebarChange } from '../../shared/matrix-team-space-sidebar'

import { parseMatrixAgentAttributionRequest } from './agent-attribution'
import type { MatrixChatMemoryAction } from './chat-memory'
import type { MatrixContactsAction } from './contacts'
import {
  parseMatrixGuestIntroRequest,
  parseMatrixGuestListRequest,
  parseMatrixGuestSetRequest
} from './guest-intro'
import { parseMatrixPeerBotRequest } from './peer-bots'

interface SenderEvent { sender: unknown; senderFrame: unknown }
interface Caller { mainFrame: { url: string } }

const INVALID_COMMAND = 'matrix_command_invalid'
const INVALID_LINK = 'matrix_link_invalid'
const MIME_REGEX = /^[A-Za-z0-9!#$&^_.+-]{1,64}\/[A-Za-z0-9!#$&^_.+-]{1,63}$/u

const zNonEmpty = (max: number, prefix?: string) =>
  prefix ? z.string().min(1).max(max).startsWith(prefix) : z.string().min(1).max(max)

const zRoomId = zNonEmpty(1024, '!')
const zEventId = zNonEmpty(1024, '$')
const zLocalEventId = zNonEmpty(2048, '~')
const zAtId = zNonEmpty(1024, '@')
const zMxid = z.string().max(1024).regex(/^@[^:\s]+:[^\s]+$/)
const zDeviceId = zNonEmpty(255)
const zIdentity = z.object({ userId: zMxid, deviceId: zDeviceId })
const zLooseIdentity = z.object({ userId: zAtId, deviceId: zDeviceId })
const zCompanyId = zNonEmpty(256)

const zCompanyRoomIds = z.array(zRoomId).min(1).max(MATRIX_COMPANY_THREADS_MORE_ROOMS_MAX)
  .refine(ids => new Set(ids).size === ids.length)

const zAppUuid = z.string().min(1).max(36).transform(v => v.toLowerCase()).pipe(z.string().regex(APP_UUID))
const zScope = z.enum(['plain', 'device'])
const zPredicate = <T>(check: (v: unknown) => v is T) => z.custom<T>(check)

const zParsed = <T>(parse: (v: unknown) => T | null | undefined) =>
  z.unknown().transform((v, ctx): T => {
    const out = parse(v)

    if (!out) { ctx.addIssue({ code: 'custom' });

 return z.NEVER }

    return out
  })

const zOptionalIdentity = z.unknown().optional().transform((val, ctx): MatrixIdentity | undefined => {
  if (val === undefined) {return undefined}

  if (!isMatrixIdentityFence(val)) { ctx.addIssue({ code: 'custom' });

 return z.NEVER }

  return { userId: val.userId, deviceId: val.deviceId }
})

const zOneLine = (rawMax: number, cpMax: number, nonEmpty = false) =>
  z.string().max(rawMax)
    .transform(v => v.replace(/\p{Cc}/gu, ' ').trim().replace(/\s+/gu, ' '))
    .refine(v => [...v].length <= cpMax && (!nonEmpty || v.length > 0))

const zOptionalReason = zOneLine(4096, MATRIX_REPORT_REASON_MAX).optional().transform(v => (v ? v : undefined))

function parseOrThrow<T>(schema: z.ZodType<T>, value: unknown, code = INVALID_COMMAND): T {
  const parsed = schema.safeParse(value)

  if (!parsed.success) {throw new Error(code)}

  return parsed.data
}

function stripUndefined<T extends Record<string, unknown>>(obj: T): T {
  const out: Record<string, unknown> = {}

  for (const [k, v] of Object.entries(obj)) {if (v !== undefined) {out[k] = v}}

  return out as T
}

function withIdentity<T extends Record<string, unknown>>(
  data: T,
  identity: MatrixIdentity | undefined
): T & { identity?: MatrixIdentity } {
  return identity ? { ...data, identity } : data
}

function requireParsed<T>(value: T | null | undefined): T {
  if (!value) {throw new Error(INVALID_COMMAND)}

  return value
}

/** Readiness gates acquisition, never the ability to detach/close an owned
 * native view while offline or during account teardown. Caller checks still apply. */
export function matrixAppViewCommandAllowed(channel: string, ready: boolean) {
  return ready || (channel !== APP_VIEW_IPC.open && channel !== APP_VIEW_IPC.reload)
}

/** Renderer geometry is CSS px; native controls occupy 40 DIP after zoom. */
export function matrixPdfBelowTitlebar(bounds: unknown, zoom: number): boolean {
  const y = (bounds as { y?: unknown } | null)?.y

  return typeof y === 'number' && Number.isFinite(y) && Number.isFinite(zoom) && zoom > 0 && y * zoom >= 40
}

export function requireMatrixCaller(event: SenderEvent, expected: Caller | undefined, url: string): void {
  if (!expected || event.sender !== expected || event.senderFrame !== expected.mainFrame || expected.mainFrame.url !== url) {
    throw new Error('matrix_ipc_denied')
  }
}

/** Sanitizes a downloaded Matrix attachment's Save dialog filename and aligns its extension with the actual bytes. */
export function matrixSaveDialogFilename(name: string, bytes: Uint8Array): string {
  const sanitized = name.replace(/[\\/]|\p{Cc}/gu, '_') || 'attachment'
  const sniffed = sniffMatrixMediaMime(bytes)

  return sniffed ? matrixMediaFilenameForMime(sanitized, sniffed, { replaceOnlyKnownMediaExt: true }) : sanitized
}

const PET_OVERLAY_ACTIONS = [
  'chat', 'wave', 'sit', 'lounge', 'hide', 'change', 'size', 'store', 'settings'
] as const satisfies readonly MatrixPetOverlayAction[]

const petOverlaySchemas: Record<string, z.ZodType<string | boolean | undefined>> = {
  [MATRIX_PET_OVERLAY_IPC.click]: z.undefined(),
  [MATRIX_PET_OVERLAY_IPC.popIn]: z.undefined(),
  [MATRIX_PET_OVERLAY_IPC.drag]: z.enum(['start', 'end']),
  [MATRIX_PET_OVERLAY_IPC.setInteractive]: z.boolean(),
  [MATRIX_PET_OVERLAY_IPC.menu]: z.enum(PET_OVERLAY_ACTIONS),
  [MATRIX_PET_OVERLAY_IPC.submit]: z.string().refine(v => Boolean(v.trim()) && [...v].length <= 500)
}

/** An overlay names no agent, position, room or file; main owns all authority. */
export function parseMatrixPetOverlayInput(channel: string, value: unknown): string | boolean | undefined {
  const schema = Object.hasOwn(petOverlaySchemas, channel) ? petOverlaySchemas[channel] : undefined

  if (!schema) {throw new Error('matrix_pet_overlay_invalid')}

  return parseOrThrow(schema, value, 'matrix_pet_overlay_invalid')
}

function parseBoundedUrl(value: unknown): URL {
  if (typeof value !== 'string' || !value.length || value.length > 4096) {throw new Error(INVALID_LINK)}

  try { return new URL(value) } catch { throw new Error(INVALID_LINK) }
}

/** A link from rendered messages may open in the browser: http(s) only, never a
 * file, app or custom scheme, and never with embedded credentials. */
export function matrixExternalLink(value: unknown): string {
  const url = parseBoundedUrl(value)

  if ((url.protocol !== 'https:' && url.protocol !== 'http:') || url.username || url.password) {
    throw new Error(INVALID_LINK)
  }

  return url.href
}

/** One message email link: a single recipient and optional subject/body, never copies or an
 * attachment parameter. */
export function matrixMessageMail(value: unknown): string {
  const url = parseBoundedUrl(value)
  const fields = [...url.searchParams.keys()]
  let address = ''

  try { address = decodeURIComponent(url.pathname) } catch { throw new Error(INVALID_LINK) }

  if (
    url.protocol !== 'mailto:' || url.hash || !/^[^@\s,;]+@[^@\s,;]+$/u.test(address) ||
    fields.some(f => f !== 'subject' && f !== 'body') || new Set(fields).size !== fields.length
  ) {
    throw new Error(INVALID_LINK)
  }

  return url.href
}

/** An email to one of Atum's own role mailboxes, used by Settings account actions. */
export function matrixAtumMail(value: unknown): string {
  const href = matrixMessageMail(value)

  if (!(Object.values(ATUM_MAILBOXES) as readonly string[]).includes(new URL(href).pathname.toLowerCase())) {
    throw new Error(INVALID_LINK)
  }

  return href
}

/** What the window's `openLink` opens: a plain web link or one bounded message email. */
export function matrixOpenLink(value: unknown): string {
  if (typeof value === 'string' && value.startsWith('geo:')) {
    const point = matrixGeoPoint(value)?.slice(4)

    if (!point) {throw new Error(INVALID_LINK)}

    return process.platform === 'darwin'
      ? `maps://?ll=${point}&q=${point}`
      : `https://www.openstreetmap.org/?mlat=${point.split(',')[0]}&mlon=${point.split(',')[1]}`
  }

  return typeof value === 'string' && /^mailto:/i.test(value) ? matrixMessageMail(value) : matrixExternalLink(value)
}

const useAtumModelSchema = z.strictObject({ kind: z.literal('useAtumModel') })

/** Back to Atum's AI (`useAtumModel`): closed 1-key request; main chooses agent, endpoint and key. */
export function parseMatrixUseAtumModel(value: unknown): { kind: 'useAtumModel' } {
  return parseOrThrow(useAtumModelSchema, value)
}

const signInMethodSchema = z.enum(['apple', 'google', 'email', 'create']).default('google')

/** The way in the sign-in window chose; omitted means Google, as older windows ask. */
export function parseMatrixSignInMethod(value: unknown): MatrixSignInMethod {
  return parseOrThrow(signInMethodSchema, value)
}

/** Dismissing the new sign-in banner names exactly the device shown, in a ready account. */
export function parseMatrixNewSignInDismiss(input: {
  closing: boolean
  ready: boolean
  identity: MatrixIdentity | null | undefined
  shown: MatrixNewSignIn | undefined
  deviceId: unknown
}): { identity: MatrixIdentity; deviceId: string } {
  if (
    input.closing || !input.ready || !input.identity || typeof input.deviceId !== 'string' ||
    !/^[\x21-\x7e]{1,255}$/u.test(input.deviceId) || input.shown?.deviceId !== input.deviceId
  ) {
    throw new Error(INVALID_COMMAND)
  }

  return { identity: input.identity, deviceId: input.deviceId }
}

const turnReplySchema = z.object({
  eventId: zEventId,
  quote: z.string().max(MATRIX_TURN_QUOTE_MAX).refine(v => Boolean(v.trim()))
})

/** A local turn's reply: the message it answers and its bounded quote; absent means an ordinary question. */
export function parseMatrixTurnReply(value: unknown): MatrixTurnReply | undefined {
  return value === undefined ? undefined : parseOrThrow(turnReplySchema, value)
}

export { sanitizeMatrixNotificationText }

const notificationBotApiSchema = z.object({
  sender: z.string().max(255).startsWith('@'),
  silent: z.boolean(),
  pushPreview: z.string().optional()
})

const notificationHintSchema = z.object({
  roomId: z.string().min(2).max(1024).startsWith('!'),
  eventId: z.string().min(2).max(1024).startsWith('$'),
  sound: z.boolean(),
  title: z.string().optional(),
  subtitle: z.string().optional(),
  body: z.string().optional(),
  botApi: z.unknown().optional()
})

/** Validate and sanitize an SDK notification hint at the main-process IPC boundary. */
export function parseMatrixNotificationHint(value: unknown): MatrixNotificationHint | null {
  const parsed = notificationHintSchema.safeParse(value)

  if (!parsed.success) {return null}
  const { roomId, eventId, sound, title, subtitle, body, botApi: rawBotApi } = parsed.data
  const botApiParsed = notificationBotApiSchema.safeParse(rawBotApi)

  const botApi = botApiParsed.success
    ? stripUndefined({
        sender: botApiParsed.data.sender,
        silent: botApiParsed.data.silent,
        pushPreview: sanitizeMatrixNotificationText(botApiParsed.data.pushPreview, MATRIX_NOTIFICATION_PUSH_PREVIEW_MAX) || undefined
      })
    : undefined

  return stripUndefined({
    roomId,
    eventId,
    sound,
    title: sanitizeMatrixNotificationText(title, MATRIX_NOTIFICATION_TITLE_MAX) || undefined,
    subtitle: sanitizeMatrixNotificationText(subtitle, MATRIX_NOTIFICATION_SUBTITLE_MAX) || undefined,
    body: sanitizeMatrixNotificationText(body, MATRIX_NOTIFICATION_BODY_MAX) || undefined,
    botApi
  })
}

const cmd = <K extends string, S extends z.ZodRawShape>(kind: K, shape: S) =>
  z.object({ kind: z.literal(kind), ...shape }).transform(stripUndefined)

const roomCmd = <K extends string, S extends z.ZodRawShape>(kind: K, shape: S = {} as S) =>
  cmd(kind, { roomId: zRoomId, ...shape })

const roomEventCmd = <K extends string, S extends z.ZodRawShape>(kind: K, shape: S = {} as S) =>
  cmd(kind, { roomId: zRoomId, eventId: zEventId, ...shape })

const roomUserCmd = <K extends string, S extends z.ZodRawShape>(kind: K, shape: S = {} as S) =>
  cmd(kind, { roomId: zRoomId, userId: zMxid, ...shape })

const setStatusPayloadSchema = z.object({
  dnd: z.boolean(),
  expiresAt: z.number(),
  emoji: z.string().transform(v => v.trim()).refine(v => [...v].length <= MATRIX_STATUS_EMOJI_MAX).optional(),
  text: z.string().transform(normalizeMatrixStatusText).refine(v => [...v].length <= MATRIX_STATUS_TEXT_MAX).optional()
})
  .transform(raw => stripUndefined({ dnd: raw.dnd, expiresAt: raw.expiresAt, emoji: raw.emoji || undefined, text: raw.text || undefined }))
  .refine(validMatrixStatusInput)

const groupPolicyChangeSchema = z.union([
  z.strictObject({ agentId: zMxid, mode: z.enum(['off', 'addressed', 'joins']) }),
  z.strictObject({ dailyTurns: z.int().min(1).max(200) })
])

const botApiReplySchema: z.ZodType<{ appId: string; sourceEventId: string }> = z.strictObject({
  appId: zAppUuid,
  sourceEventId: zEventId
}) as z.ZodType<{ appId: string; sourceEventId: string }>

const commandSchemas: Record<string, z.ZodType> = {
  setStatus: cmd('setStatus', { status: setStatusPayloadSchema.nullable() }),
  starterSeen: cmd('starterSeen', { identity: zIdentity, scope: zNonEmpty(2048) }),
  groupPolicy: roomCmd('groupPolicy', { identity: zIdentity, change: groupPolicyChangeSchema.optional() }),
  deviceIsolation: cmd('deviceIsolation', { identity: zIdentity, value: z.enum(['all', 'signed']) }),
  peerIdentity: roomUserCmd('peerIdentity', { identity: zIdentity, action: z.enum(['read', 'review', 'continue']) }),
  setInvitePrivacy: cmd('setInvitePrivacy', {
    identity: zIdentity,
    mode: z.custom<Parameters<typeof isMatrixInvitePrivacyMode>[0] & string>(isMatrixInvitePrivacyMode)
  }) as z.ZodType<MatrixCommand>,
  discoverApps: cmd('discoverApps', {}),
  notesSelfOpen: z.strictObject({
    kind: z.literal('notesSelfOpen'),
    companyId: z.string().regex(MATRIX_NOTES_SELF_COMPANY_ID).exactOptional()
  }).transform(stripUndefined),
  selectApp: cmd('selectApp', { appId: zAppUuid }),
  appShortcut: cmd('appShortcut', { appId: zAppUuid, visibility: z.enum(['shown', 'hidden']) }),
  verificationStart: cmd('verificationStart', { userId: zAtId, deviceId: zDeviceId }),
  rosterMessageSearch: cmd('rosterMessageSearch', {
    scope: zScope,
    query: z.string().min(1).max(400).transform(v => v.trim()).refine(v => [...v].length >= 2 && [...v].length <= 200),
    roomIds: z.array(zRoomId).transform(ids => [...new Set(ids)])
  }),
  selectSearchEvent: roomEventCmd('selectSearchEvent', { scope: zScope, threadRootId: zEventId.optional() }),
  select: roomCmd('select', {}),
  paginateTimeline: roomCmd('paginateTimeline', {}),
  leave: roomCmd('leave', {}),
  forget: roomCmd('forget', {}),
  joinSuccessor: roomCmd('joinSuccessor', {}),
  join: roomCmd('join', { select: z.literal(false).optional() }),
  invite: roomUserCmd('invite', {}),
  removeMember: roomUserCmd('removeMember', {}),
  ban: roomUserCmd('ban', {}),
  unban: roomUserCmd('unban', {}),
  favourite: roomCmd('favourite', { favourite: z.boolean() }),
  lowPriority: roomCmd('lowPriority', { lowPriority: z.boolean() }),
  ignore: cmd('ignore', { userId: zMxid, ignored: z.boolean() }),
  declineAndBlock: roomUserCmd('declineAndBlock', {}),
  cacheRoster: cmd('cacheRoster', { rows: zParsed(parseMatrixCachedRoster) }),
  rosterPreviewViewport: cmd('rosterPreviewViewport', {
    roomIds: z.array(z.string().max(1024).regex(/^![^:\s]+(?::[^\s]+)?$/u)).max(64)
  }),
  edit: roomEventCmd('edit', { body: z.string().min(1).max(16000).refine(v => Boolean(v.trim())) }),
  redact: roomEventCmd('redact', {}),
  pinMessage: roomEventCmd('pinMessage', { pinned: z.boolean() }),
  react: roomEventCmd('react', {
    key: z.string().min(1).max(MATRIX_REACTION_KEY_MAX * 2)
      .refine(k => k.trim() === k && [...k].length <= MATRIX_REACTION_KEY_MAX && !/\p{Cc}/u.test(k)),
    reacted: z.boolean()
  }),
  savedMessage: roomEventCmd('savedMessage', { saved: z.boolean() }),
  savedMessagesRead: cmd('savedMessagesRead', {}),
  savedMessageOpen: roomEventCmd('savedMessageOpen', {}),
  draft: z.object({
    kind: z.literal('draft'),
    identity: zIdentity,
    roomId: zRoomId,
    threadRootId: zEventId.optional(),
    text: z.string().max(MATRIX_DRAFT_TEXT_MAX_BYTES),
    expectedUpdatedAt: z.int().optional(),
    expectedText: z.string().max(MATRIX_DRAFT_TEXT_MAX_BYTES).optional()
  }).refine(d => (d.expectedUpdatedAt === undefined && d.expectedText === undefined) || d.text === '').transform(stripUndefined),
  typing: roomCmd('typing', { typing: z.boolean() }),
  markUnread: roomCmd('markUnread', { unread: z.boolean() }),
  markUnreadFrom: roomEventCmd('markUnreadFrom', {}),
  threadFollow: roomCmd('threadFollow', { rootId: zEventId, followed: z.boolean() }),
  threadRead: roomCmd('threadRead', { rootId: zEventId }),
  companyMentions: cmd('companyMentions', { companyId: zCompanyId, roomIds: zCompanyRoomIds, from: zNonEmpty(2048).optional() }),
  companyThreadsMore: cmd('companyThreadsMore', { companyId: zCompanyId, roomIds: zCompanyRoomIds }),
  teamSpaceSidebar: cmd('teamSpaceSidebar', { companyId: zCompanyId, change: zParsed(parseTeamSpaceSidebarChange) }),
  companyMarkRead: cmd('companyMarkRead', { companyId: zCompanyId, roomIds: zCompanyRoomIds }),
  forward: roomEventCmd('forward', { toRoomId: zRoomId, dialogNonce: zNonEmpty(128) }),
  locationSend: roomCmd('locationSend', { geoUri: zParsed(matrixGeoPoint) }),
  pollRead: roomEventCmd('pollRead', {}),
  pollEnd: roomEventCmd('pollEnd', {}),
  pollVote: roomEventCmd('pollVote', {
    answers: z.array(z.string().min(1).max(255)).max(20).refine(a => new Set(a).size === a.length)
  }),
  pollCreate: roomCmd('pollCreate', {
    undisclosed: z.boolean(),
    question: z.string().min(1).max(500).transform(v => v.trim()).refine(Boolean),
    options: z.array(z.string().transform(v => v.trim()).refine(v => v.length > 0 && v.length <= 240))
      .min(2).max(20).refine(o => new Set(o).size === o.length)
  }),
  download: z.object({
    kind: z.literal('download'),
    roomId: zRoomId,
    eventId: zEventId,
    companyFile: z.literal(true).optional(),
    inline: z.literal(true).optional()
  }).refine(d => !(d.inline && d.companyFile)).transform(stripUndefined),
  roomShared: roomCmd('roomShared', {
    section: z.enum(MATRIX_ROOM_SHARED_SECTIONS as unknown as [MatrixRoomSharedSection, ...MatrixRoomSharedSection[]]),
    limit: z.int().min(1).max(MATRIX_ROOM_SHARED_MAX_ITEMS),
    from: z.string().refine(validMatrixRoomSharedToken).optional()
  }),
  roomSharedThumbnail: roomEventCmd('roomSharedThumbnail', { thumbnailOnly: z.literal(true).optional() }),
  resend: roomCmd('resend', { eventId: zLocalEventId }),
  discard: roomCmd('discard', { eventId: zLocalEventId }),
  roomNotificationMode: roomCmd('roomNotificationMode', {
    mode: z.custom<Parameters<typeof validMatrixNotificationOverride>[0] & string>(validMatrixNotificationOverride)
  }) as z.ZodType<MatrixCommand>,
  mute: roomCmd('mute', { muted: z.boolean() }),
  chatTitle: roomCmd('chatTitle', { title: zOneLine(1024, MATRIX_CHAT_TITLE_MAX) }),
  groupName: roomCmd('groupName', { name: zOneLine(4096, MATRIX_CHAT_TITLE_MAX, true) }),
  groupTopic: roomCmd('groupTopic', { topic: zOneLine(4096, MATRIX_GROUP_TOPIC_MAX) }),
  chatLook: roomCmd('chatLook', { look: zParsed(parseLookRoomAccountData) }),
  attend: cmd('attend', { roomId: zRoomId.nullable() }),
  reportEvent: roomEventCmd('reportEvent', { userId: zMxid, reason: zOptionalReason }),
  reportUser: roomUserCmd('reportUser', { reason: zOptionalReason }),
  devices: cmd('devices', { userId: zAtId })
}

const agentConversationBaseSchema = z.object({
  identity: zLooseIdentity,
  agentId: zAtId,
  action: z.enum(['preview', 'keep', 'makeMain', 'replaceMain', 'retry'])
})

const createBaseSchema = z.object({ invite: z.array(zMxid).max(20), direct: z.boolean().optional() })
  .refine(d => d.direct !== true || d.invite.length === 1)

const sendBaseSchema = z.object({
  roomId: zRoomId,
  replyTo: zEventId.optional(),
  threadRootId: zEventId.optional(),
  mentions: z.array(zMxid).max(MATRIX_SEND_MENTIONS_MAX).optional(),
  transactionId: z.string().refine(isMatrixComposerSendTransactionId).optional()
})

const attachTailSchema = z.object({
  roomId: zRoomId,
  name: zNonEmpty(200).transform(v => v.replace(/[\\/]|\p{Cc}/gu, '_')),
  matrixTransactionId: z.string().regex(MATRIX_COMPOSER_ATTACH_TXN).optional(),
  threadRootId: zEventId.optional(),
  replyTo: zEventId.optional()
})

export function parseMatrixCommand(value: unknown): MatrixCommand {
  if (!value || typeof value !== 'object') {throw new Error(INVALID_COMMAND)}
  const row = value as Record<string, unknown>
  const kind = row.kind

  if (typeof kind === 'string' && Object.hasOwn(commandSchemas, kind)) {
    return parseOrThrow(commandSchemas[kind]!, row) as MatrixCommand
  }

  switch (kind) {
    case 'displayPreference':
      return {
        kind,
        identity: parseOrThrow(zIdentity, row.identity),
        ...(row.onlyIfUnset === true ? { onlyIfUnset: true } : {}),
        ...matrixDisplayPreferenceChange(row.field, row.value)
      }
    case 'notificationPolicy': {
      const identity = parseOrThrow(zLooseIdentity, row.identity)

      try { return { kind, identity, ...matrixNotificationPolicyChange(row) } } catch { throw new Error(INVALID_COMMAND) }
    }

    case 'checkInsChange':
    case 'checkInsFeedback': {
      const identity = parseOrThrow(zIdentity, row.identity)

      try {
        return kind === 'checkInsChange'
          ? { kind, identity, change: matrixCheckInChange(row.change) }
          : { kind, identity, feedback: matrixCheckInFeedbackChange(row.feedback) }
      } catch {
        throw new Error(INVALID_COMMAND)
      }
    }

    case 'agentConversation': {
      const { identity, agentId, action } = parseOrThrow(agentConversationBaseSchema, row)

      const needsRoom =
        action === 'keep' || action === 'makeMain' || ((action === 'preview' || action === 'retry') && row.roomId !== undefined)

      return { kind, identity, agentId, action, ...(needsRoom ? { roomId: parseOrThrow(zRoomId, row.roomId) } : {}) }
    }

    case 'setModel': {
      const model = row.model === undefined ? undefined : (parseMatrixModel(row.model) ?? parseMatrixShelfModel(row.model))
      const effort = row.effort === undefined ? undefined : parseMatrixEffort(row.effort)

      if ((row.model !== undefined && !model) || (row.effort !== undefined && !effort) || (!model && !effort)) {
        throw new Error(INVALID_COMMAND)
      }

      return stripUndefined({ kind: 'setModel' as const, roomId: parseOrThrow(zRoomId, row.roomId), model, effort })
    }

    case 'create': {
      const { invite, direct } = parseOrThrow(createBaseSchema, row)

      return stripUndefined({
        kind: 'create' as const,
        name: direct === true ? '' : parseOrThrow(zNonEmpty(200), row.name),
        invite,
        direct
      })
    }

    case 'send': {
      const body = parseOrThrow(zNonEmpty(MATRIX_PROMPT_MAX), row.body)

      if (matrixMessageTooLong(body)) {throw new Error('matrix_message_too_long')}
      const base = parseOrThrow(sendBaseSchema, row)
      const roomMention = row.roomMention === true ? true : undefined
      let botApiReply: { appId: string; sourceEventId: string } | undefined

      if (row.botApiReply !== undefined) {
        if (base.replyTo !== undefined || base.threadRootId !== undefined || base.mentions !== undefined || roomMention) {
          throw new Error(INVALID_COMMAND)
        }

        botApiReply = parseOrThrow(botApiReplySchema, row.botApiReply)
      }

      const panelContext =
        base.replyTo === undefined && base.threadRootId === undefined && !botApiReply && !roomMention
          ? parseAppPanelContextIntent(row.panelContext)
          : null

      return stripUndefined({
        kind: 'send' as const,
        roomId: base.roomId,
        body,
        replyTo: base.replyTo,
        threadRootId: base.threadRootId,
        mentions: base.mentions?.length ? [...new Set(base.mentions)] : undefined,
        roomMention,
        transactionId: base.transactionId,
        botApiReply,
        panelContext: panelContext ?? undefined
      })
    }

    case 'attach': {
      const voiceNote = matrixVoiceNote(row.voiceNote)
      const transcriptionProvider = matrixVoiceTranscriptionProvider(row.transcriptionProvider)
      const media = matrixAttachMedia(row.media)

      if (
        (row.voiceNote !== undefined && (!voiceNote || row.threadRootId !== undefined)) ||
        (row.transcriptionProvider !== undefined && (!voiceNote || !transcriptionProvider)) ||
        (row.media !== undefined && (!media || voiceNote))
      ) {
        throw new Error(INVALID_COMMAND)
      }

      if (!(row.bytes instanceof Uint8Array) || row.bytes.byteLength > MATRIX_MAX_FILE_BYTES) {
        throw new Error('matrix_file_invalid')
      }

      if (row.replyTo !== undefined && row.threadRootId === undefined) {throw new Error(INVALID_COMMAND)}
      const tail = parseOrThrow(attachTailSchema, row)

      const contentType =
        typeof row.contentType === 'string' && MIME_REGEX.test(row.contentType)
          ? row.contentType
          : 'application/octet-stream'

      return stripUndefined({
        kind: 'attach' as const,
        roomId: tail.roomId,
        name: tail.name,
        contentType,
        bytes: row.bytes,
        media: media ?? undefined,
        voiceNote: voiceNote ?? undefined,
        transcriptionProvider: transcriptionProvider ?? undefined,
        matrixTransactionId: tail.matrixTransactionId,
        threadRootId: tail.threadRootId,
        replyTo: tail.replyTo
      })
    }

    default:
      throw new Error(INVALID_COMMAND)
  }
}

/** Optional renderer-supplied account fence (`userId` + `deviceId`); closed 2-key shape when present. */
export function parseMatrixOptionalIdentity(value: unknown): MatrixIdentity | undefined {
  return parseOrThrow(zOptionalIdentity, value)
}

/** Verifies a renderer-supplied identity fence matches main's active signed-in account and device. */
export function matchesMatrixIdentity(
  expected: MatrixIdentity | undefined,
  actual: MatrixIdentity | null | undefined
): boolean {
  return !expected || Boolean(actual && actual.userId === expected.userId && actual.deviceId === expected.deviceId)
}

const strictEnvelope = <S extends z.ZodRawShape>(kind: string, shape: S) =>
  z.strictObject({ kind: z.literal(kind), ...shape, identity: zOptionalIdentity })

const zCompanyBotUuid = zPredicate(isValidCompanyBotUuid)
const zInputEnvelope = (kind: string) => strictEnvelope(kind, { input: z.unknown() })

const envelopes = {
  agentAttribution: strictEnvelope('agent-attribution', { mxids: z.unknown() }),
  guestList: strictEnvelope('guest-list', { assistantId: z.unknown() }),
  guestIntro: zInputEnvelope('guest-intro'),
  guestSet: zInputEnvelope('guest-set'),
  peerBots: zInputEnvelope('peer-bots'),
  companyPeopleRolesRead: strictEnvelope('company-people-roles-read', {
    companyId: zPredicate(isValidCompanyPeopleRolesCompanyId)
  }),
  companyPeopleRolesUpdate: zInputEnvelope('company-people-roles-update'),
  companyBotProfileRead: strictEnvelope('company-bot-profile-read', { companyId: zCompanyBotUuid }),
  companyBotProfileUpdate: zInputEnvelope('company-bot-profile-update'),
  companyBotHandleCheck: strictEnvelope('company-bot-handle-check', {
    companyId: zCompanyBotUuid,
    handle: zPredicate(isValidCompanyBotHandleCheckQuery)
  }),
  companyBotHandleSet: zInputEnvelope('company-bot-handle-set'),
  companyBotPresetAvatar: strictEnvelope('company-bot-preset-avatar-upload', {
    companyId: zCompanyBotUuid,
    presetId: zPredicate(isCompanyBotPresetId)
  }),
  companyBotAvatarFile: strictEnvelope('company-bot-avatar-file-upload', {
    companyId: zCompanyBotUuid,
    photo: z.unknown()
  }),
  assistantReach: z.discriminatedUnion('op', [
    strictEnvelope('assistant-reach', {
      op: z.enum(['read', 'list-blocks']),
      assistantId: zPredicate(isValidAssistantReachAssistantId)
    }),
    strictEnvelope('assistant-reach', {
      op: z.enum(['update', 'block', 'unblock', 'start-contact-assistant']),
      input: z.unknown()
    })
  ]),
  contacts: z.discriminatedUnion('op', [
    strictEnvelope('contacts', { op: z.literal('list') }),
    strictEnvelope('contacts', { op: z.literal('read'), contactId: zPredicate(isValidPersonalContactId) }),
    strictEnvelope('contacts', { op: z.literal('save'), input: z.unknown() }),
    strictEnvelope('contacts', {
      op: z.enum(['update', 'remove']),
      contactId: zPredicate(isValidPersonalContactId),
      input: z.unknown()
    })
  ]),
  chatMemory: z.discriminatedUnion('op', [
    strictEnvelope('chat-memory', { op: z.literal('list') }),
    strictEnvelope('chat-memory', { op: z.literal('readRoom'), roomId: zPredicate(isValidChatMemoryRoomId) }),
    strictEnvelope('chat-memory', { op: z.literal('set'), input: z.unknown() })
  ])
}

export function parseMatrixAgentAttributionIpc(value: unknown): { mxids: string[]; identity?: MatrixIdentity } {
  const { mxids, identity } = parseOrThrow(envelopes.agentAttribution, value)

  return withIdentity({ mxids: parseMatrixAgentAttributionRequest({ mxids }).mxids }, identity)
}

export function parseMatrixGuestListIpc(value: unknown): { assistantId: string; identity?: MatrixIdentity } {
  const { assistantId, identity } = parseOrThrow(envelopes.guestList, value)

  return withIdentity({ assistantId: parseMatrixGuestListRequest({ assistantId }).assistantId }, identity)
}

export function parseMatrixGuestIntroIpc(value: unknown): { input: MatrixGuestIntroRequest; identity?: MatrixIdentity } {
  const { input, identity } = parseOrThrow(envelopes.guestIntro, value)

  return withIdentity({ input: parseMatrixGuestIntroRequest(input, identity ? { ownerMxid: identity.userId } : undefined) }, identity)
}

export function parseMatrixGuestSetIpc(value: unknown): { input: MatrixGuestSetRequest; identity?: MatrixIdentity } {
  const { input, identity } = parseOrThrow(envelopes.guestSet, value)

  return withIdentity({ input: parseMatrixGuestSetRequest(input, identity ? { ownerMxid: identity.userId } : undefined) }, identity)
}

export type MatrixAssistantReachIpcRequest =
  | { op: 'read'; assistantId: string; identity?: MatrixIdentity }
  | { op: 'update'; input: AssistantReachUpdateInput; identity?: MatrixIdentity }
  | { op: 'block'; input: AssistantReachBlockInput; identity?: MatrixIdentity }
  | { op: 'list-blocks'; assistantId: string; identity?: MatrixIdentity }
  | { op: 'unblock'; input: AssistantReachUnblockInput; identity?: MatrixIdentity }
  | { op: 'start-contact-assistant'; input: ContactAssistantStartInput; identity?: MatrixIdentity }

export function parseMatrixAssistantReachIpc(value: unknown): MatrixAssistantReachIpcRequest {
  const parsed = parseOrThrow(envelopes.assistantReach, value)
  const { identity } = parsed

  if (parsed.op === 'read' || parsed.op === 'list-blocks') {
    return withIdentity({ op: parsed.op, assistantId: parsed.assistantId }, identity)
  }

  const owner = identity?.userId
  const rawInput = 'input' in parsed ? parsed.input : undefined

  const inputMap = {
    update: () => ({ op: 'update' as const, input: requireParsed(parseAssistantReachUpdateInput(rawInput)) }),
    block: () => ({ op: 'block' as const, input: requireParsed(parseAssistantReachBlockInput(rawInput, owner)) }),
    unblock: () => ({ op: 'unblock' as const, input: requireParsed(parseAssistantReachUnblockInput(rawInput, owner)) }),
    'start-contact-assistant': () => ({
      op: 'start-contact-assistant' as const,
      input: requireParsed(parseContactAssistantStartInput(rawInput, owner))
    })
  }

  return withIdentity(inputMap[parsed.op](), identity)
}

export function parseMatrixPeerBotIpc(value: unknown): { input: MatrixPeerBotRequest; identity?: MatrixIdentity } {
  const { input, identity } = parseOrThrow(envelopes.peerBots, value)

  return withIdentity({ input: parseMatrixPeerBotRequest(input, identity ? { ownerMxid: identity.userId } : undefined) }, identity)
}

export function parseMatrixCompanyPeopleRolesReadIpc(value: unknown): { companyId: string; identity?: MatrixIdentity } {
  const { companyId, identity } = parseOrThrow(envelopes.companyPeopleRolesRead, value)

  return withIdentity({ companyId }, identity)
}

export function parseMatrixCompanyPeopleRolesUpdateIpc(value: unknown): {
  input: MatrixCompanyMemberDescriptionUpdateInput
  identity?: MatrixIdentity
} {
  const { input, identity } = parseOrThrow(envelopes.companyPeopleRolesUpdate, value)

  return withIdentity({ input: requireParsed(parseMatrixCompanyMemberDescriptionUpdateInput(input)) }, identity)
}

export function parseMatrixCompanyBotProfileReadIpc(value: unknown): { companyId: string; identity?: MatrixIdentity } {
  const { companyId, identity } = parseOrThrow(envelopes.companyBotProfileRead, value)

  return withIdentity({ companyId }, identity)
}

export function parseMatrixCompanyBotProfileUpdateIpc(
  value: unknown,
  homeserverName?: string | null
): { input: MatrixCompanyBotProfileUpdateInput; identity?: MatrixIdentity } {
  const { input, identity } = parseOrThrow(envelopes.companyBotProfileUpdate, value)
  const resolved = homeserverName === undefined ? companyBotHomeserver(identity) : homeserverName

  return withIdentity({ input: requireParsed(parseMatrixCompanyBotProfileUpdateInput(input, resolved)) }, identity)
}

export function parseMatrixCompanyBotHandleCheckIpc(value: unknown): {
  companyId: string
  handle: string
  identity?: MatrixIdentity
} {
  const { companyId, handle, identity } = parseOrThrow(envelopes.companyBotHandleCheck, value)

  return withIdentity({ companyId, handle }, identity)
}

export function parseMatrixCompanyBotHandleSetIpc(value: unknown): {
  input: MatrixCompanyBotHandleSetInput
  identity?: MatrixIdentity
} {
  const { input, identity } = parseOrThrow(envelopes.companyBotHandleSet, value)

  return withIdentity({ input: requireParsed(parseMatrixCompanyBotHandleSetInput(input)) }, identity)
}

export function parseMatrixCompanyBotPresetAvatarUploadIpc(value: unknown): {
  companyId: string
  presetId: CompanyBotPresetId
  identity?: MatrixIdentity
} {
  const { companyId, presetId, identity } = parseOrThrow(envelopes.companyBotPresetAvatar, value)

  return withIdentity({ companyId, presetId }, identity)
}

export function parseMatrixCompanyBotAvatarFileUploadIpc(value: unknown): {
  companyId: string
  photo: MatrixCompanyAvatarPhoto
  identity?: MatrixIdentity
} {
  const { companyId, photo, identity } = parseOrThrow(envelopes.companyBotAvatarFile, value)
  let validated: ReturnType<typeof matrixProfilePhoto>

  try { validated = matrixProfilePhoto(photo) } catch { throw new Error(INVALID_COMMAND) }

  return withIdentity({ companyId, photo: { type: validated.type, bytes: validated.bytes } }, identity)
}

export function parseMatrixContactsIpc(value: unknown): { action: MatrixContactsAction; identity?: MatrixIdentity } {
  const parsed = parseOrThrow(envelopes.contacts, value)
  const { identity } = parsed

  if (parsed.op === 'list') {return withIdentity({ action: { op: 'list' as const } }, identity)}

  if (parsed.op === 'read') {return withIdentity({ action: { op: 'read' as const, contactId: parsed.contactId } }, identity)}

  if (parsed.op === 'save') {
    return withIdentity({ action: { op: 'save' as const, input: requireParsed(parsePersonalContactSaveRequest(parsed.input)) } }, identity)
  }

  const input = parsed.op === 'update'
    ? requireParsed(parsePersonalContactUpdateRequest(parsed.input))
    : requireParsed(parsePersonalContactRemoveRequest(parsed.input))

  return withIdentity({ action: { op: parsed.op, contactId: parsed.contactId, input } as MatrixContactsAction }, identity)
}

export function parseMatrixChatMemoryIpc(value: unknown): { action: MatrixChatMemoryAction; identity?: MatrixIdentity } {
  const parsed = parseOrThrow(envelopes.chatMemory, value)
  const { identity } = parsed

  if (parsed.op === 'list') {return withIdentity({ action: { op: 'list' as const } }, identity)}

  if (parsed.op === 'readRoom') {return withIdentity({ action: { op: 'readRoom' as const, roomId: parsed.roomId } }, identity)}

  return withIdentity({ action: { op: 'set' as const, input: requireParsed(parseChatMemoryPutRequest(parsed.input)) } }, identity)
}
