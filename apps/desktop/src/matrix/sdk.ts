import { Attachment, type EncryptedAttachment } from '@matrix-org/matrix-sdk-crypto-wasm'
import {
  ClientEvent,
  ConnectionError,
  ContentHelpers,
  createClient,
  Direction,
  EventStatus,
  type EventTimeline,
  EventType,
  type IEvent,
  IndexedDBStore,
  LocationAssetType,
  type MatrixClient,
  MatrixError,
  MatrixEvent,
  MatrixEventEvent,
  MatrixScheduler,
  Method,
  MsgType,
  NotificationCountType,
  PendingEventOrdering,
  RelationType,
  type Room,
  RoomEvent,
  type RoomMember,
  RoomMemberEvent,
  RoomStateEvent,
  safeGetRetryAfterMs,
  THREAD_RELATION_TYPE,
  ThreadEvent,
  TokenRefreshLogoutError,
  type User,
  UserEvent
} from 'matrix-js-sdk'
import { EventShieldReason } from 'matrix-js-sdk/lib/crypto-api/index'
import type { Logger } from 'matrix-js-sdk/lib/logger'

import {
  APP_BOT_AUDIENCE_CHANGED,
  APP_BOT_AUDIENCE_UNKNOWN,
  AppBotAudienceError,
  type AppBotAudienceMember,
  appBotDirectSafe
} from '../../../../packages/app-bot-audience'
import { AGENT_ONE_CONVERSATION } from '../../shared/agent-conversation/enabled'
import { APP_PANEL_CONTEXT_CONTENT_KEY, type AppPanelContextContent, isPanelContextStart, parseAppPanelContextContent } from '../../shared/app-panel-context'
import { APP_UUID } from '../../shared/app-shortcuts'
import { BOT_API_MATRIX_METADATA } from '../../shared/bot-api-protocol'
import { DEFAULT_DESKTOP_LOCALE, desktopLocaleFor } from '../../shared/desktop-locale'
import { LOOK_ROOM_ACCOUNT_DATA_TYPE } from '../../shared/look-pack'
import {
  isMatrixComposerSendTransactionId,
  MATRIX_COMPOSER_ATTACH_TXN,
  MATRIX_MAX_FILE_BYTES,
  MATRIX_PLAIN_SENDER_DEVICE,
  matrixAttachmentMsgtype,
  type MatrixDestination,
  type MatrixDevice,
  type MatrixInvocationHint,
  type MatrixMessage,
  type MatrixNotificationHint,
  type MatrixRefreshResult,
  type MatrixRoom,
  type MatrixSdkCommand,
  type MatrixSdkConfiguration,
  type MatrixSnapshot
} from '../../shared/matrix'
import {
  type AppBotDmFound,
  type AppBotDmHidden,
  type AppBotDmLeft,
  type AppBotDmMade,
  type AppBotDmOpened,
  type AppBotDmPointer,
  type AppBotDmShown,
  isCanonicalMatrixRoomId
} from '../../shared/matrix-app-bot-dm'
import { appGroupBinding, MATRIX_APP_GROUP_TYPE } from '../../shared/matrix-app-room'
import { MATRIX_ASSISTANT_ROOM_TYPE, plainAgentRoom, plainRoom } from '../../shared/matrix-assistant-room'
import {
  companyRoomTargetBinding,
  MATRIX_COMPANY_CHANNEL_TYPE,
  MATRIX_COMPANY_CONVERSATION_TYPE
} from '../../shared/matrix-company-channel-room'
import { MATRIX_COMPANY_FILE } from '../../shared/matrix-company-files'
import type { MatrixGoogleFenceObservation } from '../../shared/matrix-google-fence'
import { MATRIX_GOOGLE_PROVENANCE_KEY } from '../../shared/matrix-google-tools'
import { MATRIX_GROUP_AGENT_LIMIT } from '../../shared/matrix-group-room'
import { MATRIX_MODEL_ACCOUNT_DATA, matrixModelChoiceContent, parseMatrixModel } from '../../shared/matrix-models'
import { MATRIX_NOTES_SELF_ROOM_TYPE } from '../../shared/matrix-notes-self'
import {
  isMatrixOggOpus,
  MATRIX_VOICE_MIME,
  MATRIX_VOICE_TRANSCRIPTION_PROFILE,
  matrixAttachMedia,
  matrixGeoPoint,
  matrixVoiceNote
} from '../../shared/matrix-rich-content'
import {
  type MatrixSendDiagnosticObservation,
  type MatrixSendDiagnosticOperation,
  type MatrixSendDiagnosticOutcome,
  type MatrixSendDiagnosticPhase,
  sanitizeMatrixSendCode
} from '../../shared/matrix-send-failure'
import {
  applyMatrixEphemeral,
  type MatrixEphemeralUpdate,
  matrixSnapshotValueEqual
} from '../../shared/matrix-snapshot-lanes'
import { createMatrixSyncHealth, matrixSyncTokenRefused } from '../../shared/matrix-sync-health'
import { MATRIX_TASK_FILES_KEY, parseMatrixTaskFilesPromise } from '../../shared/matrix-task-files'
import { MATRIX_TRANSIENT_REDACTION_REASON } from '../../shared/matrix-transient-lines'
import type { MatrixUndecryptableObservation } from '../../shared/matrix-undecryptable'

import { agentIdentityCarrier } from './agent-identity-carrier'
import { sendMatrixAgentSeen, sendMatrixAgentTyping } from './agent-signals'
import {
  createAgentTaskRoom,
  queryAgentTaskRooms,
  readAgentTaskRoom,
  reconcileAgentTaskCoordinators,
  scanAgentTasks,
  sendAgentTaskEvent,
  watchAgentTasks
} from './agent-tasks'
import { APP_BOT_UNSYNCED_PROBES, appBotCreatedRooms } from './app-bot-created'
import {
  APP_BOT_DM_MARKER,
  appBotDmCandidate,
  appBotDmMarker,
  appBotDmPointer,
  appBotDmRooms,
  appBotDmUsable,
  chooseAppBotDm,
  hideAppBotDm,
  showAppBotDm
} from './app-bot-dm'
import { waitForRoom } from './app-bot-room-wait'
import {
  appBotChatChipsRevision,
  type AppBotReceipts,
  sendAppBotChipsSignal,
  sendAppBotRead
} from './app-bots/bot-room-signals'
import { appShortcuts } from './app-shortcuts'
import {
  adoptAssistantRoomInvitation,
  AssistantRoomAdoptionUncertainError,
  directRoomIds,
  findAssistantRoom,
  inviteAgentToGroup,
  isMatrixPrivateChat,
  readAppRoom,
  readAssistantRoom,
  readConversationMarker,
  readGroupRoom,
  readRetiredAgentRoom,
  requireHumanInvitation
} from './assistant-room'
import { matrixBackupAvailability } from './backup-availability'
import { registerMatrixCalls } from './calls'
import { captureRoomAccountDataId, isCaptureRoom } from './capture-room'
import { matrixCheckIns } from './check-ins'
import { matrixCompanyActivity } from './company-activity'
import {
  companyPrivateCosRecipient,
  findCompanyThread,
  joinCompanyAIChannel,
  joinCompanyPrivateCosRoom,
  leaveCompanyPrivateCosRoom,
  openCompanyCitation,
  probeCompanyPrivateCosGreeting,
  publishCompanyOnboardingWelcome,
  publishCompanyPresentation,
  publishCompanyPrivateCos,
  publishCompanyPrivateCosGreeting,
  publishCompanyThread,
  publishCompanyThreadMessage,
  readCompanyAIEvent,
  readCompanyAIJoinedMembers,
  readCompanyAIQuestion,
  readCompanyPrivateCosQuestion,
  watchCompanyAI,
  watchCompanyPrivateCos
} from './company-ai-sdk'
import {
  createCompanyChannelRoom,
  createCompanyRoomTarget,
  findCompanyChannelRoom,
  findCompanyRoomTarget,
  readCompanyChannelRoom,
  readCompanyRoomTarget,
  reconcileCompanyChannelRoom,
  reconcileCompanyRoomTarget
} from './company-channel-room'
import { companyFileContext, companyFileReference, sendCompanyFile } from './company-files'
import { matrixCompanyMentionsPage } from './company-mentions'
import {
  companyMessageRoom,
  openCompanyMessage,
  resolveCompanySearchHits,
  searchCompanyMessages
} from './company-message-search'
import { privateCosPresentationBinding } from './company-presentation-binding'
import {
  createCompanyPrivateCosRoom,
  findCompanyPrivateCosRoom,
  finishCompanyPrivateCosRoom
} from './company-private-cos-room'
import {
  createCompanyProjectRoom,
  findCompanyProjectRoom,
  joinCompanyProjectRoom,
  readCompanyProjectRoom,
  reconcileCompanyProjectRoom,
  rotateCompanyProjectSession
} from './company-room'
import { readMatrixContinuity } from './continuity'
import { projectedConversationMarker } from './conversation-marker'
import {
  conversationAppVersions,
  readConversationCandidates,
  writeConversationMarker
} from './conversation-marker-write'
import {
  canMentionMatrixRoom,
  changeConversationMembership,
  conversationMembers,
  conversationRoom,
  createConversation,
  joinedConversation,
  MATRIX_TITLE_ACCOUNT_DATA,
  personalGroupStateAllowed,
  rememberDirectConversation,
  requireAgentPostRoom
} from './conversations'
import { initializeMatrixDeviceIsolation } from './device-isolation'
import { matrixDisplayPreferences } from './display-preferences'
import { matrixDrafts } from './drafts'
import { matrixFirstRunOnboarding } from './first-run-onboarding'
import { matrixForwardContent, matrixForwardTransactionId } from './forward-content'
import { matrixFounderChat } from './founder/sdk-founder-chat'
import { matrixGoogleFencePublisher, observeMatrixGoogleFence } from './google-fence'
import { readGroupSettled } from './group-settled'
import { changeIgnoredUser, ignoredInvitation, matrixInvitationSender } from './ignore'
import { matrixInvitePrivacy } from './invite-privacy'
import { scanMatrixInvocations, watchMatrixInvocations } from './invocation-listener'
import { discoveryReport } from './joined-room-discovery'
import {
  MATRIX_MEMBER_GATE_MS,
  matrixDepartedMembers,
  matrixEagerMemberRoom,
  matrixLazyMemberLoader,
  matrixMembersComplete
} from './lazy-members'
import { matrixLinkPreviews } from './link-preview-media'
import { boundedMatrixFetch, downloadMatrixAttachment } from './media'
import { matrixMemberAvatars } from './member-avatar-media'
import { matrixMembershipLines } from './membership-lines'
import { indexMatrixVoiceTranscripts, matrixMessage, parseMatrixBotApiEvent, shownContent } from './message'
import {
  editMatrixMessage,
  markMatrixRoomUnread,
  markMatrixRoomUnreadFrom,
  matrixLocalUnreadClears,
  matrixMarkedUnread,
  matrixPendingEvents,
  matrixTyping,
  matrixUnreadFrom,
  matrixUnreadFromWritten,
  matrixUnreadLineAfterSync,
  reactToMatrixMessage,
  redactMatrixMessage,
  sendMatrixPanelContextText,
  sendMatrixReply,
  sendMatrixText,
  sendMatrixTyping
} from './message-commands'
import { matrixNotesSelf } from './notes-self'
import { matrixNotificationPolicy } from './notification-policy'
import {
  matrixCompanyPrivateCosNotificationRoomIds,
  watchMatrixNotifications
} from './notifications'
import { ownerRecoveryCarrier } from './owner-recovery-carrier'
import { requireMatrixRoomPeerTrust } from './peer-identity'
import { readPeoplePrivacy, searchMatrixPeople, writePeoplePrivacy } from './people-search-sdk'
import {
  rosterSearchEventTimeline,
  rosterSearchRoom,
  rosterSearchWindowEnd,
  searchLoadedPrivateMessages,
  searchPersonalMessages
} from './personal-message-search'
import { changeMatrixMessagePin, matrixPinnedMessages } from './pinned-events'
import { confirmedPlainRoom, plainRoomAnswer, withJoinedWireType } from './plain-room'
import { matrixPollCommand } from './poll/model'
import { matrixPresence } from './presence'
import { confirmedPreview, invalidatedPreview, reconcilePreview } from './preview-reconciliation'
import { openPreviewSummaries, previewMetadata, type RoomPreviewRecord } from './preview-summary-store'
import { matrixProfile } from './profile'
import { prepareMatrixResult, publishMatrixGroupNotice, publishMatrixNotice, publishMatrixResult } from './publish-result'
import { readMatrixInvocation } from './read-invocation'
import { matrixReadReceipts } from './read-receipts'
import { readMatrixResult } from './read-result'
import { publicReaderLookup } from './read-state'
import { readMatrixReplyQuote } from './reply-quote'
import { matrixRichMedia } from './rich-media'
import { roomSelection } from './room-navigation'
import { ensureChatChipsQuietRule, writeRoomMute, writeRoomNotificationMode } from './room-notification-mode'
import { matrixRoomPolicy } from './room-policy'
import { readMatrixRoomShared, readMatrixRoomSharedThumbnail } from './room-shared'
import { joinRoomSuccessor, replacedRoomIds, roomPredecessor, roomSuccessor, tombstoneReplacement } from './room-upgrade'
import { matrixSavedMessages } from './saved-messages'
import { appBotPinnedShield, type MatrixAppBotEvent } from './sdk-app-bot'
import { loadDeviceForVerification } from './sdk-device-verification'
import { matrixSdkErrorCode, MatrixSdkSendError } from './sdk-error-code'
import { createRoomProjectionCache, type RoomProjectionGuard } from './sdk-room-projection'
import { matrixSecurity, recoveryKeyCache } from './security'
import {
  classifyMatrixSendFailure,
  findDeliveredEventForTxn,
  isBlockedByUnsentError,
  isRetryablePendingBubbleEvent,
  MATRIX_SEND_REQUEST_TIMEOUT_MS,
  matrixSendAttemptTimeoutMs,
  matrixSendEventStatus,
  matrixSendRetryBackoff,
  txnIdFromLocalEventId
} from './send-retry'
import { matrixStarterOnboarding } from './starter-onboarding'
import { markTeamSpaceRoomsRead, matrixTeamSpaceSidebar } from './team-space-categories'
import { teamSpaceAccountKey, teamSpaceKey } from './team-space/keys'
import { $companyPrivateCos } from './team-space/private-cos-store'
import { matrixThreadRoomKind } from './thread-room'
import {
  companyThreadContinuation,
  followMatrixThreadOnMention,
  followMatrixThreadsOnOfflineMentions,
  loadOlderMatrixThreads,
  MATRIX_COMPANY_THREADS_MAX,
  MATRIX_THREAD_REPLIES_MAX,
  matrixBackwardTimeline,
  matrixCompanyThreads,
  matrixContiguousTimelineEvents,
  matrixRoomTimelineEvents,
  matrixThreads,
  readMatrixThread,
  sendMatrixThreadReply,
  setMatrixThreadFollow
} from './threads'
import {
  MATRIX_TIMELINE_EVENT_BOUND,
  MATRIX_TIMELINE_INITIAL_EVENTS,
  MATRIX_TIMELINE_PAGE_EVENTS,
  type MatrixTimelinePage,
  nextTimelineEventLimit,
  previewHistoryReachesStart,
  previewRetryDelay,
  timelineReachesStart
} from './timeline-history'
import { matrixTimelineKeyRetry } from './timeline-key-retry'
import { findMatrixTurn, prepareMatrixCron, publishMatrixCron, sendMatrixTurn, sendWithTransaction } from './turn'
import { observeMatrixUndecryptable } from './undecryptable'
import { matrixVoiceConsent } from './voice-note/consent'
import { readWorkAnswer, sendWorkQuestion } from './work-question'

const quietLogger: Logger = {
  trace() {},
  debug() {},
  info() {},
  warn() {},
  error() {},
  getChild() {
    return quietLogger
  }
}

export const MATRIX_ATTACHMENT_UPLOAD_TIMEOUT_MS = 90_000
export const MATRIX_ASSISTANT_INVITE_WAIT_MS = 1_500
export const MATRIX_ASSISTANT_POST_CREATE_SETTLE_MS = 400
export const MATRIX_ASSISTANT_LATE_INVITE_WINDOW_MS = 10_000

const MATRIX_REPORT_DEFAULT_REASON = 'abuse'
const APP_BOT_TURN_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u
const APP_SLUG = /^[a-z][a-z0-9_-]{0,63}$/u
const APP_ROUTE_ID = /^[a-z][a-z0-9_-]{0,63}$/u
const MATRIX_USER_ID_RE = /^@[^:\s]+:[^\s]+$/u
const appBotUserOf = (slug: string) => `@app-${slug}:atumplatform.com`

interface AppBotIdentity {
  appId: string
  slug: string
  guest: boolean
}

const APP_BOT_NOTICE_CODES = new Set([
  'needs_intake', 'unsupported_content', 'message_too_long', 'cannot_read', 'unverified_sender',
  'needs_setup', 'link_pending', 'allowance_exhausted', 'guest_limit_reached', 'quota_unavailable',
  'groups_unavailable', 'busy', 'rate_limited', 'app_unavailable', 'app_timeout', 'outcome_unknown',
  'missed_while_offline', 'sent_before_link', 'andy_group_declined', 'joined', 'now_group',
  'andy_leaving', 'direct_only_leaving'
])

const GUEST_RECOVERY_ACTIONS: Readonly<Record<string, string>> = {
  guest_limit_reached: 'connect_account',
  quota_unavailable: 'retry_later',
  busy: 'wait',
  outcome_unknown: 'acknowledge_unknown'
}

const record = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value)

const errcodeOf = (error: unknown): unknown => (error as { errcode?: unknown } | null)?.errcode

async function reportableMatrixEvent(client: MatrixClient, room: Room, event: MatrixEvent, userId: string) {
  return (
    event.status === null &&
    event.getRoomId() === room.roomId &&
    Boolean(event.getId()?.startsWith('$')) &&
    event.getSender() === userId &&
    userId !== client.getSafeUserId() &&
    event.getType() === EventType.RoomMessage &&
    !event.isRedacted() &&
    !event.isDecryptionFailure() &&
    event.getWireType() ===
      ((await confirmedPlainRoom(client, room)) ? EventType.RoomMessage : EventType.RoomMessageEncrypted)
  )
}

async function reportMatrixEvent(client: MatrixClient, roomId: string, eventId: string, reason?: string) {
  await client.http.authedRequest(
    Method.Post,
    `/rooms/${encodeURIComponent(roomId)}/report/${encodeURIComponent(eventId)}`,
    undefined,
    { reason: reason ?? MATRIX_REPORT_DEFAULT_REASON, score: -100 },
    { prefix: '/_matrix/client/v3' }
  )
}

const matrixEndpointUnsupported = (error: unknown): boolean =>
  record(error) && (error.errcode === 'M_UNRECOGNIZED' || error.httpStatus === 404 || error.httpStatus === 405)

const matrixUploadTooLarge = (error: unknown): boolean =>
  record(error) && (error.httpStatus === 413 || error.errcode === 'M_TOO_LARGE' || error.name === 'M_TOO_LARGE')

async function uploadMatrixAttachment(
  client: Pick<MatrixClient, 'uploadContent'>,
  bytes: Uint8Array,
  options: { type: string; includeFilename: false },
  deadlineAt: number
) {
  const abortController = new AbortController()
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
  let timedOut = false
  let timer: ReturnType<typeof setTimeout> | undefined
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      timedOut = true
      abortController.abort()
      reject(new Error('matrix_send_failed'))
    }, Math.max(0, deadlineAt - Date.now()))
  })
  try {
    return await Promise.race([
      client.uploadContent(new Blob([buffer], { type: options.type }), { ...options, abortController }),
      deadline
    ])
  } catch (error) {
    if (timedOut) { throw new Error('matrix_send_failed') }
    if (matrixUploadTooLarge(error)) { throw new Error('matrix_file_invalid') }
    throw error
  } finally {
    clearTimeout(timer)
  }
}

/** How long a message waits to learn whether its panel context may go with it. */
const PANEL_CONTEXT_ADMIT_MS = 3_000
function appBotAction(value: unknown, bot: AppBotIdentity, code: unknown) {
  const guestAction = bot.guest && typeof code === 'string' ? GUEST_RECOVERY_ACTIONS[code] : undefined
  if (value === null) { return guestAction ? undefined : null }
  if (!record(value) || typeof value.kind !== 'string') { return undefined }
  if (
    (value.kind === 'retry_later' || value.kind === 'wait' || value.kind === 'acknowledge_unknown') &&
    value.kind === guestAction &&
    (value.app === undefined || value.app === bot.slug)
  ) {
    return { kind: value.kind } as const
  }
  if (value.app !== bot.slug) { return undefined }
  const app = bot.slug
  if (value.kind === 'open_setup' || value.kind === 'open_bot_dm') { return { kind: value.kind, app } as const }
  if (value.kind === 'open_app_route' && typeof value.route_id === 'string' && APP_ROUTE_ID.test(value.route_id)) {
    return { kind: value.kind, app, route_id: value.route_id } as const
  }
  if (value.kind === 'connect_account' && guestAction === 'connect_account') {
    return { kind: value.kind, app } as const
  }
  return undefined
}

type AppBotInviteMemberEvent = {
  getStateKey(): string | undefined
  getSender(): string | undefined
  getContent(): Record<string, unknown>
}

export function appBotInviteSnapshot(
  membership: string | undefined,
  encrypted: boolean | undefined,
  ownUserId: string,
  stateEvents: readonly AppBotInviteMemberEvent[]
) {
  const members = stateEvents
    .flatMap(event => {
      const content = event.getContent()
      const userId = event.getStateKey()
      if (
        typeof userId !== 'string' ||
        typeof content.membership !== 'string' ||
        !['join', 'invite'].includes(content.membership)
      ) {
        return []
      }
      return [{ userId, membership: content.membership }]
    })
    .sort((left, right) => left.userId.localeCompare(right.userId) || left.membership.localeCompare(right.membership))
  const ownInvite =
    membership === 'invite'
      ? stateEvents.find(event => event.getStateKey() === ownUserId && event.getContent().membership === 'invite')
      : undefined
  const content = ownInvite?.getContent()
  return {
    membership: membership ?? 'leave',
    encrypted,
    inviter: typeof ownInvite?.getSender() === 'string' ? ownInvite.getSender() : null,
    isDirect: typeof content?.is_direct === 'boolean' ? content.is_direct : null,
    members
  }
}

async function appBotCurrentMembers(
  client: MatrixClient,
  roomId: string,
  requirePair = false
): Promise<Array<AppBotAudienceMember & { displayName?: string }>> {
  const current = await client.members(roomId)
  // A malformed or redacted third row must not disappear in the projection below.
  if (requirePair && current.chunk.length !== 2) {
    throw new AppBotAudienceError(APP_BOT_AUDIENCE_CHANGED)
  }
  return current.chunk
    .filter(member => typeof member.content.membership === 'string' && typeof member.state_key === 'string')
    .map(member => ({
      userId: member.state_key,
      membership: member.content.membership as string,
      ...(typeof member.content.displayname === 'string' ? { displayName: member.content.displayname } : {})
    }))
}

function appBotMessageEvidence(content: Record<string, unknown>, bot: AppBotIdentity) {
  const raw = content['io.atum.app_bot']
  if (record(raw) && raw.v === 1 && raw.app_id === bot.appId && typeof raw.kind === 'string') {
    if (
      raw.kind === 'reply' &&
      typeof raw.turn_id === 'string' &&
      APP_BOT_TURN_ID.test(raw.turn_id) &&
      typeof raw.part === 'number' && Number.isInteger(raw.part) &&
      typeof raw.parts === 'number' && Number.isInteger(raw.parts) &&
      raw.part >= 1 && raw.parts >= raw.part && raw.parts <= 4
    ) {
      return { appId: bot.appId, kind: 'reply' as const, authenticated: true as const, turnId: raw.turn_id, part: raw.part, parts: raw.parts }
    }
    const action = appBotAction(raw.action, bot, raw.code)
    if (raw.kind === 'notice' && raw.turn_id === null && typeof raw.code === 'string' && APP_BOT_NOTICE_CODES.has(raw.code) && action !== undefined) {
      return { appId: bot.appId, kind: 'notice' as const, authenticated: true as const, code: raw.code, action }
    }
  }
  const api = content['io.atum.bot_api']
  if (
    record(api) &&
    api.version === BOT_API_MATRIX_METADATA &&
    APP_UUID.test(String(api.bot_id)) &&
    Number.isSafeInteger(api.public_message_id) &&
    Number(api.public_message_id) >= 1
  ) {
    return {
      appId: bot.appId,
      kind: 'bot_api' as const,
      authenticated: true as const,
      botId: String(api.bot_id),
      publicMessageId: Number(api.public_message_id)
    }
  }
  return null
}

export function appBotDurableSync(sync: Parameters<IndexedDBStore['setSyncData']>[0]) {
  const copy = structuredClone(sync)
  for (const bucket of [copy.rooms?.join, copy.rooms?.leave]) {
    if (!bucket) { continue }
    for (const room of Object.values(bucket)) {
      if (Array.isArray(room.timeline?.events)) {
        room.timeline.events = room.timeline.events.filter(event => event.type !== EventType.RoomMessage)
      }
    }
  }
  return copy
}

class AppBotIndexedDBStore extends IndexedDBStore {
  constructor(options: ConstructorParameters<typeof IndexedDBStore>[0]) {
    super(options)
    const save = this.setSyncData
    this.setSyncData = sync => save(appBotDurableSync(sync))
  }
  override setPendingEvents(roomId: string, _events: Parameters<IndexedDBStore['setPendingEvents']>[1]) {
    return super.setPendingEvents(roomId, [])
  }
}

class DesktopIndexedDBStore extends IndexedDBStore {
  override async setPendingEvents(roomId: string, events: Parameters<IndexedDBStore['setPendingEvents']>[1]) {
    try {
      await super.setPendingEvents(roomId, events.filter(event => event.event_id?.startsWith('~')))
    } catch {
      console.warn('[Matrix] pending event storage write failed')
    }
  }
}

const isSafeRawMatrixEvent = (value: unknown): value is Partial<IEvent> => {
  if (!value || typeof value !== 'object') { return false }
  const ev = value as { room_id?: unknown; sender?: unknown; event_id?: unknown }
  const unsafe = (v: unknown) => v === '__proto__' || v === 'prototype' || v === 'constructor'
  return !unsafe(ev.room_id) && !unsafe(ev.sender) && !unsafe(ev.event_id)
}

export async function startMatrixSdk(
  configuration: MatrixSdkConfiguration,
  refresh: (handle: string) => Promise<MatrixRefreshResult>,
  publish: (snapshot: MatrixSnapshot, ephemeral?: MatrixEphemeralUpdate) => void,
  offerInvocation: (hint: MatrixInvocationHint) => void = () => {},
  offerNotification: (hint: MatrixNotificationHint) => void = () => {},
  offerGoogleFence: (observation: MatrixGoogleFenceObservation) => void = () => {},
  offerAppBotEvent: (hint: MatrixAppBotEvent) => void = () => {},
  offerUndecryptable: (observation: MatrixUndecryptableObservation) => void = () => {},
  offerSendDiagnostic: (observation: MatrixSendDiagnosticObservation) => void = () => {}
) {
  const appBotMode = configuration.mode === 'app-bot'
  const detachedPendingEvents = !appBotMode && configuration.threadSupport === true
  const lazyMembers = !appBotMode && configuration.lazyLoadMembers === true

  const initialPrivateCosNotificationRoomIds = matrixCompanyPrivateCosNotificationRoomIds(
    configuration.companyPrivateCosNotificationRoomIds ?? []
  )
  if (!initialPrivateCosNotificationRoomIds) {
    throw new Error('matrix_company_private_cos_notifications_invalid')
  }

  const store = appBotMode
    ? new AppBotIndexedDBStore({ indexedDB, localStorage, dbName: `sync-${configuration.deviceId}` })
    : detachedPendingEvents
      ? new DesktopIndexedDBStore({ indexedDB, localStorage, dbName: `sync-${configuration.deviceId}` })
      : new IndexedDBStore({ indexedDB, localStorage, dbName: `sync-${configuration.deviceId}` })

  const recoveryKeys = recoveryKeyCache()
  let security: ReturnType<typeof matrixSecurity> | undefined
  let refreshing: Promise<MatrixRefreshResult> | undefined
  const refreshOnce = (handle: string) =>
    (refreshing ??= refresh(handle).finally(() => { refreshing = undefined }))

  let state: MatrixSnapshot['state'] = 'connecting'
  let stopped = false

  const sendRetryState = new WeakMap<
    MatrixEvent,
    { attempts: number; startedAt: number; lastError?: unknown; hadTransientRetry: boolean }
  >()
  const sendTransactionStartedAt = new Map<string, number>()
  /** One scheduler attempt can include a second PUT after matrix-js-sdk refreshes its token. */
  const panelWrites = new Map<string, { event: MatrixEvent; attempted: boolean }>()
  const sendTxnKey = (r?: string, t?: string) => (r && t ? `${r}\0${t}` : undefined)
  const registerSendStartedAt = (r: string | undefined, t: string | undefined, at: number) => {
    const k = sendTxnKey(r, t); if (k) { sendTransactionStartedAt.set(k, at) }
  }
  const clearSendStartedAt = (r: string | undefined, t: string | undefined) => {
    const k = sendTxnKey(r, t); if (k) { sendTransactionStartedAt.delete(k) }
  }
  const sendKeyForUrl = (url: URL): string | undefined => {
    const match = /\/_matrix\/client\/[^/]+\/rooms\/([^/]+)\/(?:send|redact)\/[^/]+\/([^/]+)$/.exec(url.pathname)
    if (!match) { return undefined }
    try {
      return sendTxnKey(decodeURIComponent(match[1]!), decodeURIComponent(match[2]!))
    } catch {
      return undefined
    }
  }
  const resolveSendTimeoutMs = (url: URL): number => {
    const key = sendKeyForUrl(url)
    const startedAt = key ? sendTransactionStartedAt.get(key) : undefined
    return startedAt === undefined ? MATRIX_SEND_REQUEST_TIMEOUT_MS : matrixSendAttemptTimeoutMs(Date.now() - startedAt)
  }

  let resolveDeliveredId: (event: MatrixEvent) => string | undefined = () => undefined
  let onSchedulerEventSettled: (event: MatrixEvent, deliveredId?: string) => void = () => {}
  const canDispatchSend = () =>
    !stopped && state !== 'offline' && (typeof navigator === 'undefined' || navigator.onLine !== false)

  const emitSendDiagnostic = (input: {
    roomId: string
    operation: MatrixSendDiagnosticOperation
    phase: MatrixSendDiagnosticPhase
    outcome: MatrixSendDiagnosticOutcome
    error?: unknown
    event?: MatrixEvent | null
    code?: string
    attempts?: number
    startedAt: number
  }) => {
    try {
      const classified = input.error !== undefined
        ? classifyMatrixSendFailure(input.error, input.phase, input.event)
        : {
            phase: input.phase,
            errorKind: (input.code === 'matrix_offline' || input.code === 'matrix_sdk_stopped' ? 'offline' : 'none') as 'offline' | 'none'
          }
      const retryInfo = input.event ? sendRetryState.get(input.event) : undefined
      offerSendDiagnostic({
        roomId: input.roomId,
        operation: input.operation,
        phase: classified.phase,
        outcome: input.outcome,
        errorKind: classified.errorKind,
        code: sanitizeMatrixSendCode(input.code ?? 'none'),
        attempts: Math.min(50, Math.max(0, Math.trunc(input.attempts ?? retryInfo?.attempts ?? 1))),
        elapsedMs: Math.min(600_000, Math.max(0, Math.round(Date.now() - input.startedAt))),
        eventStatus: matrixSendEventStatus(input.event),
        ...(classified.httpStatus !== undefined ? { httpStatus: classified.httpStatus } : {}),
        ...(classified.errcode !== undefined ? { errcode: classified.errcode } : {})
      })
    } catch {
      /* Diagnostics are best-effort. */
    }
  }

  let sendScheduler: MatrixScheduler | undefined
  if (detachedPendingEvents) {
    const scheduler = new MatrixScheduler(
      (event, attempts, err) => {
        if (event && resolveDeliveredId(event)) { return 0 }
        if (err instanceof AppBotAudienceError) {
          // The chat is no longer only this bot's: the message stays unsent, for the person to decide.
          return -1
        }
        const online = typeof navigator === 'undefined' ? true : navigator.onLine !== false
        const prior = event ? sendRetryState.get(event) : undefined
        const delay = matrixSendRetryBackoff(attempts, err, {
          stopped, state, online, elapsedMs: prior ? Math.max(0, Date.now() - prior.startedAt) : undefined
        })
        if (event) {
          sendRetryState.set(event, {
            attempts,
            startedAt: prior?.startedAt ?? Date.now(),
            lastError: err,
            hadTransientRetry: Boolean(prior?.hadTransientRetry) || delay >= 0
          })
        }
        return delay
      },
      event => {
        const queue = MatrixScheduler.QUEUE_MESSAGES(event)
        return queue && `${queue}:${event.getRoomId()}`
      }
    )

    const queueSchedulerEvent = scheduler.queueEvent.bind(scheduler)
    scheduler.queueEvent = event => {
      const key = sendTxnKey(event.getRoomId(), event.getTxnId())
      const commandStartedAt = key ? sendTransactionStartedAt.get(key) : undefined
      const ownedKey = Boolean(key && commandStartedAt === undefined)
      const startedAt = commandStartedAt ?? Date.now()
      sendRetryState.set(event, { attempts: 0, startedAt, hadTransientRetry: false })
      if (ownedKey) { registerSendStartedAt(event.getRoomId(), event.getTxnId(), startedAt) }
      const promise = queueSchedulerEvent(event)
      if (!promise) {
        if (ownedKey) { clearSendStartedAt(event.getRoomId(), event.getTxnId()) }
        return null
      }
      return promise.then(
        res => {
          if (ownedKey) { clearSendStartedAt(event.getRoomId(), event.getTxnId()) }
          onSchedulerEventSettled(event, res?.event_id)
          return res
        },
        err => {
          if (ownedKey) { clearSendStartedAt(event.getRoomId(), event.getTxnId()) }
          throw err
        }
      )
    }

    const setSchedulerProcessFunction = scheduler.setProcessFunction.bind(scheduler)
    scheduler.setProcessFunction = fn => {
      setSchedulerProcessFunction(async eventToSend => {
        const already = resolveDeliveredId(eventToSend)
        if (already) { return { event_id: already } }
        if (!canDispatchSend()) { throw new Error(stopped ? 'matrix_sdk_stopped' : 'matrix_offline') }
        const entry = sendRetryState.get(eventToSend)
        const startedAt = entry?.startedAt ?? Date.now()
        if (!entry) { sendRetryState.set(eventToSend, { attempts: 0, startedAt, hadTransientRetry: false }) }
        if (matrixSendAttemptTimeoutMs(Date.now() - startedAt) <= 0) {
          throw new ConnectionError('fetch failed', new DOMException('matrix_send_budget_exhausted', 'TimeoutError'))
        }
        const panelKey = carriesPanelContext(eventToSend)
          ? sendTxnKey(eventToSend.getRoomId(), eventToSend.getTxnId())
          : undefined

        if (panelKey) {
          // A queue wait or encryption can outlive the audience checked when the event was built.
          if (eventToSend.status === EventStatus.QUEUED || eventToSend.isEncrypted() || entry?.attempts) {
            await confirmPanelContextAudience(eventToSend)
            const delivered = resolveDeliveredId(eventToSend)
            if (delivered) { return { event_id: delivered } }
          }

          panelWrites.set(panelKey, { event: eventToSend, attempted: false })
        }
        try {
          return await fn(eventToSend)
        } catch (err) {
          const deliveredId = resolveDeliveredId(eventToSend)
          if (deliveredId) { return { event_id: deliveredId } }
          throw err
        } finally {
          if (panelKey) {panelWrites.delete(panelKey)}
        }
      })
    }
    sendScheduler = scheduler
  }

  const matrixFetch = boundedMatrixFetch(undefined, { canSend: canDispatchSend, sendTimeoutMs: resolveSendTimeoutMs })
  const client = createClient({
    ...configuration,
    timelineSupport: !appBotMode,
    store,
    ...(sendScheduler ? { scheduler: sendScheduler } : {}),
    logger: quietLogger,
    cryptoCallbacks: recoveryKeys.callbacks,
    verificationMethods: ['m.sas.v1'],
    fetchFn: async (input, init) => {
      if (panelWrites.size && init?.method === Method.Put) {
        const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url)
        const key = sendKeyForUrl(url)
        const write = key && panelWrites.get(key)

        if (write) {
          // Token refresh retries bypass MatrixScheduler, even for encrypted messages.
          if (write.attempted) {await confirmPanelContextAudience(write.event)}
          write.attempted = true
        }
      }

      return matrixFetch(input, init)
    },
    tokenRefreshFunction: configuration.refreshToken
      ? async handle => {
          const result = await refreshOnce(handle)
          if (result.ok) {
            return {
              accessToken: result.accessToken,
              refreshToken: result.refreshToken,
              ...(result.expiresAt ? { expiry: new Date(result.expiresAt) } : {})
            }
          }
          if (result.reauthenticate) { throw new TokenRefreshLogoutError(new Error('matrix_signed_out')) }
          throw new Error('matrix_refresh_unavailable')
        }
      : undefined
  })

  const isSchedulerTracked = (event: MatrixEvent): boolean => {
    if (!client.scheduler) { return false }
    const localId = event.getId()
    return Boolean(client.scheduler.getQueueForEvent(event)?.some(e => e === event || (localId !== undefined && e.getId() === localId)))
  }
  const isActivePendingEvent = (event: MatrixEvent): boolean =>
    event.status === EventStatus.ENCRYPTING || isSchedulerTracked(event)

  resolveDeliveredId = (event: MatrixEvent): string | undefined => {
    const id = event.getId()
    if ((event.status === null || event.status === EventStatus.SENT) && id?.startsWith('$')) { return id }
    const room = event.getRoomId() ? client.getRoom(event.getRoomId()!) : null
    const txnId = event.getTxnId()
    const ownUserId = client.getUserId()
    const delivered = room && txnId && ownUserId ? findDeliveredEventForTxn(room, txnId, ownUserId) : undefined
    return delivered?.getId()?.startsWith('$') ? delivered.getId()! : undefined
  }

  const reconcileDeliveredPendingEvent = (room: Room, event: MatrixEvent, deliveredId?: string): boolean => {
    if (!detachedPendingEvents || isActivePendingEvent(event)) { return false }
    const isMatch = (candidate?: MatrixEvent): candidate is MatrixEvent =>
      Boolean(
        candidate && candidate !== event && candidate.getId()?.startsWith('$') &&
        (candidate.status === null || candidate.status === EventStatus.SENT) &&
        room.findEventById(candidate.getId()!) === candidate
      )
    const ownUserId = client.getUserId()
    const txnId = event.getTxnId()
    const deliveredEvent =
      (deliveredId?.startsWith('$') ? room.findEventById(deliveredId) : undefined) ??
      (event.getId()?.startsWith('$') ? room.findEventById(event.getId()!) : undefined) ??
      (txnId && ownUserId ? findDeliveredEventForTxn(room, txnId, ownUserId) : undefined)
    if (!isMatch(deliveredEvent)) { return false }
    const pendingId = event.getId()
    let removed = false
    if (pendingId && room.getPendingEvent(pendingId)) {
      try { removed = room.removePendingEvent(pendingId) } catch { /* already reconciled */ }
    }
    const resolvedId = deliveredEvent.getId()
    if (txnId && deliveredEvent.getSender() === ownUserId && !deliveredEvent.getTxnId() && !deliveredEvent.getUnsigned()?.transaction_id) {
      deliveredEvent.setTxnId(txnId)
    }
    if (removed && resolvedId?.startsWith('$')) {
      if (pendingId?.startsWith('~')) { event.replaceLocalEventId(resolvedId) }
      if (event.status !== null && event.status !== EventStatus.SENT) { event.setStatus(EventStatus.SENT) }
    }
    return removed
  }

  onSchedulerEventSettled = (event, deliveredId) => {
    const room = event.getRoomId() ? client.getRoom(event.getRoomId()!) : null
    if (room && reconcileDeliveredPendingEvent(room, event, deliveredId)) {
      roomProjection.markRoomDirty(room.roomId)
      changed()
    }
  }

  const pruneDeliveredPendingEvents = (room: Room) => {
    if (!detachedPendingEvents) { return }
    const ownUserId = client.getUserId()
    for (const pendingEvent of [...(matrixPendingEvents(room) ?? [])]) {
      if (isActivePendingEvent(pendingEvent)) { continue }
      const localId = pendingEvent.getId()
      const txnId = pendingEvent.getTxnId()
      if (
        (localId?.startsWith('$') && room.findEventById(localId)) ||
        (localId?.startsWith('~') && txnId && ownUserId && findDeliveredEventForTxn(room, txnId, ownUserId))
      ) {
        reconcileDeliveredPendingEvent(room, pendingEvent)
      } else if (pendingEvent.status === EventStatus.NOT_SENT && !isRetryablePendingBubbleEvent(pendingEvent, ownUserId)) {
        try { client.cancelPendingEvent(pendingEvent) } catch { /* already reconciled */ }
      }
    }
  }

  const awaitInFlightPendingEvent = (
    room: Room,
    event: MatrixEvent,
    transactionId: string
  ): Promise<{ kind: 'delivered'; eventId: string } | { kind: 'not_sent' } | { kind: 'cancelled' } | { kind: 'timeout' }> =>
    new Promise(resolve => {
      const ownUserId = client.getSafeUserId()
      let settled = false
      const finish = (result: { kind: 'delivered'; eventId: string } | { kind: 'not_sent' } | { kind: 'cancelled' } | { kind: 'timeout' }) => {
        if (settled) { return }
        settled = true
        clearTimeout(timer)
        event.off(MatrixEventEvent.Status, check)
        room.off(RoomEvent.LocalEchoUpdated, check)
        resolve(result)
      }
      const check = () => {
        if (stopped) { return finish({ kind: 'cancelled' }) }
        const delivered = findDeliveredEventForTxn(room, transactionId, ownUserId)
        if (delivered?.getId()?.startsWith('$')) { return finish({ kind: 'delivered', eventId: delivered.getId()! }) }
        const id = event.getId()
        if ((event.status === EventStatus.SENT || event.status === null) && id?.startsWith('$')) { return finish({ kind: 'delivered', eventId: id }) }
        if (event.status === EventStatus.NOT_SENT) { return finish({ kind: 'not_sent' }) }
        if (event.status === EventStatus.CANCELLED) { return finish({ kind: 'cancelled' }) }
      }
      const timer = setTimeout(() => finish({ kind: 'timeout' }), 25_000)
      event.on(MatrixEventEvent.Status, check)
      room.on(RoomEvent.LocalEchoUpdated, check)
      check()
    })

  const listener = watchMatrixInvocations(client, offerInvocation)
  const agentTasks = watchAgentTasks(client, offerInvocation)
  const roomPolicy = matrixRoomPolicy(client, () => !stopped && state === 'ready')
  const stopGoogleFence = observeMatrixGoogleFence(client, offerGoogleFence)
  const stopUndecryptable = appBotMode ? () => {} : observeMatrixUndecryptable(client, offerUndecryptable)

  let roomId: string | null = null
  let readMarkerRoomId: string | null = null
  let readMarkerEventId: string | undefined
  let unreadFromEventId: string | undefined
  let unreadVisit = 0
  let unreadVisitConsumed: string | undefined
  const visitKey = () => `${unreadVisit}\0${roomId ?? ''}`
  const unreadFromSeen = new Map<string, string | undefined>()
  let lastProjectedRooms: MatrixRoom[] = []
  let destination: MatrixDestination | null = null
  let appIds: string[] | null = null
  const selection = roomSelection(localStorage, configuration.userId, configuration.deviceId)
  let restoredSelection = false
  let preparedFromCache = false
  let chatChipsQuietRuleTried = false
  let selectionRevision = 0
  let conversationNotice: string | null = null
  let degraded = false
  let observingSync = false

  const selectRoom = (nextRoomId: string | null, opts?: { clearNotice?: boolean; destination?: MatrixDestination | null }) => {
    roomId = nextRoomId
    destination = opts?.destination ?? null
    if (nextRoomId) {
      selection.write(nextRoomId)
    } else if (destination) {
      selection.writeDestination(destination)
    } else {
      selection.write(null)
    }
    selectionRevision++
    if (opts?.clearNotice) { conversationNotice = null }
  }

  const isReady = () => !stopped && state === 'ready'
  const requireReady = (code: string) => { if (state !== 'ready') { throw new Error(code) } }

  const roomProjection = createRoomProjectionCache()
  const companyPrivateCosAccountKey = teamSpaceAccountKey({ userId: configuration.userId, deviceId: configuration.deviceId })
  let lastIgnoredKey: string | undefined
  let lastCaptureRoomId: string | null | undefined
  let lastPushRulesRef: unknown = client.pushRules

  const markRoomAndUpgradeLinksDirty = (targetRoomId: string | undefined) => {
    if (!targetRoomId) { roomProjection.markAllDirty(); return }
    roomProjection.markRoomDirty(targetRoomId)
    const target = client.getRoom(targetRoomId)
    if (target) {
      const replacementId = tombstoneReplacement(target)
      if (replacementId) { roomProjection.markRoomDirty(replacementId) }
      const predecessorId = target.findPredecessor()?.roomId
      if (predecessorId) { roomProjection.markRoomDirty(predecessorId) }
    }
  }

  const roomCompanyPrivateCosAgent = (projected: MatrixRoom | undefined): string | undefined => {
    const privateCos = projected?.companyPrivateCos
    return privateCos
      ? privateCosPresentationBinding($companyPrivateCos.get()[teamSpaceKey(companyPrivateCosAccountKey, privateCos.companyId)], projected)?.agentUserId
      : undefined
  }

  const syncHealth = createMatrixSyncHealth({
    onChange: next => {
      if (!observingSync && next === 'offline' && state === 'ready' && !stopped) {
        degraded = false
        state = 'offline'
        roomProjection.markAllDirty()
        snapshot()
      }
    }
  })

  const keyRetry = matrixTimelineKeyRetry(client, () => { roomProjection.markAllDirty(); changed() })
  const backupAvailability = matrixBackupAvailability(client, changed)
  let appBotWatching = false
  let markAppBotReady: () => void = () => {}
  const appBotReceipts: AppBotReceipts = new Map()
  const appBotReady = appBotMode ? new Promise<void>(resolve => { markAppBotReady = resolve }) : Promise.resolve()

  const publishGoogleFence = matrixGoogleFencePublisher(client, configuration, isReady)
  let changingIgnore = false
  let directUpdates = Promise.resolve()
  const retainedAppBotDms = appBotCreatedRooms(localStorage, configuration.userId, configuration.deviceId)
  const createdAppBotDms = new Map(retainedAppBotDms.read())
  const restoredAppBotDms = new Set(createdAppBotDms.keys())
  // The same chats by room id, for the roster: a room made here is the bot's from the first frame it
  // is in the store, even while its marker or the bot's invitation has not synced (`appBotDmRooms`).
  const madeAppBotRooms = new Map<string, { appId: string; botUserId: string }>(
    [...createdAppBotDms].map(([appId, { botUserId, roomId }]) => [roomId, { appId, botUserId }])
  )
  const makingAppBotRooms = new Map<string, { appId: string; botUserId: string }>()
  const openingAppBotDms = new Map<string, Promise<AppBotDmOpened>>()
  // The waits for a bot's room to reach the store (`selectAppBotDirectRoom`): `stop` ends them.
  const appBotRoomWaits = new Set<() => void>()

  /** A chat this device made: kept in memory, and on this device until the room is in the store (when
   * sync won the race with `createRoom`'s answer, there is nothing to keep it for). */
  const rememberCreatedAppBotDm = (appId: string, direct: { botUserId: string; roomId: string }) => {
    createdAppBotDms.set(appId, direct)
    restoredAppBotDms.delete(appId)

    if (!client.getRoom(direct.roomId)) {
      retainedAppBotDms.write(appId, direct)
    }
  }

  const forgetCreatedAppBotDm = (appId: string) => {
    const direct = createdAppBotDms.get(appId)

    if (direct) {
      madeAppBotRooms.delete(direct.roomId)
    }

    createdAppBotDms.delete(appId)
    restoredAppBotDms.delete(appId)
    retainedAppBotDms.remove(appId)
  }

  const lateAssistantReconciliations = new Map<string, { ownerRoomId: string; selectionRevision: number; expiresAt: number }>()

  let dirtyTimer: ReturnType<typeof setTimeout> | undefined
  let lastPublished: MatrixSnapshot | undefined
  let ephemeralTimer: ReturnType<typeof setTimeout> | undefined
  const ephemeralRooms = new Set<string>()
  const memberLoader = matrixLazyMemberLoader({ changed: () => changed(), active: () => !stopped })
  let memberGate: 'idle' | 'running' | 'done' = lazyMembers ? 'idle' : 'done'

  const timelineWindows = new Map<string, { timeline: ReturnType<Room['getLiveTimeline']>; limit: number }>()
  const backwardPaginationInFlight = new WeakMap<EventTimeline, Promise<MatrixEvent[]>>()
  let emptyTimelineRecovered = new WeakMap<EventTimeline, number>()
  const recoveryWaits = new Set<() => void>()
  const emptyTimelineInFlightRooms = new Set<string>()
  let previewBackfillTried = new WeakSet<EventTimeline>()
  const previewExhausted = new WeakSet<EventTimeline>()
  const previewBackfillInFlight = new Set<string>()
  let previewBackfillTimer: ReturnType<typeof setTimeout> | undefined
  let latestPreviewBackfillQueue: Room[] = []
  let ignoreRevision = 0
  const previewDecryptTried = new WeakSet<MatrixEvent>()
  let retainedSelectedMessages:
    | { roomId: string; timeline: EventTimeline; entries: Array<{ message: MatrixMessage; eventIds: string[] }> }
    | undefined
  let previewStore: Awaited<ReturnType<typeof openPreviewSummaries>>
  const rememberedPreviews = new Map<string, RoomPreviewRecord>()
  const durablePreviews = new Map<string, RoomPreviewRecord>()
  const unpersistedPreviews = new Set<string>()
  const departedRoomIds = new Set<string>()
  const previewDirectRooms = new WeakMap<Room, boolean>()

  let searchFocus:
    | { revision: number; room: Room; timeline: ReturnType<Room['getLiveTimeline']>; eventId: string; limit: number; threadRootId?: string }
    | undefined
  let rosterPrivateHistoryRevision = 0

  const timelineWindow = (room: Room) => {
    if (searchFocus?.room === room && searchFocus.revision === selectionRevision &&
      room.getMyMembership() === 'join' && !searchFocus.threadRootId) {
      return searchFocus
    }
    const timeline = room.getLiveTimeline()
    const previous = timelineWindows.get(room.roomId)
    if (previous?.timeline === timeline) { return previous }
    const next = { timeline, limit: MATRIX_TIMELINE_INITIAL_EVENTS }
    timelineWindows.set(room.roomId, next)
    return next
  }

  const shortcuts = appShortcuts(client, () => !stopped, changed)
  const systemLanguage = desktopLocaleFor(globalThis.navigator?.languages) ?? DEFAULT_DESKTOP_LOCALE
  let liveSynced = false
  const displayPreferences = matrixDisplayPreferences(client, configuration, () => !stopped, systemLanguage, () => liveSynced)
  const invitePrivacy = matrixInvitePrivacy(client, configuration, isReady, changed)
  const notificationPolicy = matrixNotificationPolicy(client, configuration, isReady)
  const changingNotificationModes = new Set<string>()
  let privateCosNotificationRoomIds = initialPrivateCosNotificationRoomIds

  const receipts = matrixReadReceipts(client, {
    selected: () => roomId,
    ready: isReady,
    shareActivity: () => displayPreferences.snapshot(state === 'ready').shareActivity?.value !== false
  })
  const profile = matrixProfile(client, () => !stopped, changed)
  const presence = matrixPresence(client, configuration.userId, isReady, changed)
  const memberAvatars = matrixMemberAvatars(client, () => !stopped)
  const linkPreviews = matrixLinkPreviews(client, () => !stopped)
  const starter = matrixStarterOnboarding(client, configuration, isReady, changed)
  const firstRun = matrixFirstRunOnboarding(client, configuration, isReady, changed)
  const founderChat = matrixFounderChat(client, configuration, {
    active: isReady,
    changed,
    rememberDirect: (userId, id) => rememberDirect(userId, id)
  })
  const checkIns = matrixCheckIns(client, configuration, isReady)
  const savedMessages = matrixSavedMessages(client, configuration, isReady)
  const notesSelf = matrixNotesSelf(client, configuration.userId, isReady, changed)

  type NotesSelfProjection = ReturnType<typeof notesSelf.snapshot>
  let lastNotesSelfProjection: NotesSelfProjection = {
    state: 'uncreated', duplicates: [], quarantinedRoomIds: [], retiredRoomIds: [], pointerWritable: false
  }
  const notesSelfSnapshot = (): NotesSelfProjection => {
    try { lastNotesSelfProjection = notesSelf.snapshot() } catch { console.warn('[matrix] notes-self projection failed (snapshot)') }
    return lastNotesSelfProjection
  }
  const notesSelfCanUse = (id: string): boolean => {
    try { return notesSelf.canUse(id) } catch { console.warn('[matrix] notes-self projection failed (can-use)'); return false }
  }
  const notesSelfAssertSend = (id: string): void => {
    try {
      notesSelf.assertSend(id)
    } catch (error) {
      if (error instanceof Error && error.message === 'matrix_notes_self_quarantined') { throw error }
      console.warn('[matrix] notes-self projection failed (assert-send)')
      throw new Error('matrix_notes_self_unavailable')
    }
  }

  const threadContinuation = companyThreadContinuation()
  const redactedEventIds: string[] = []
  const drafts = matrixDrafts(client, configuration, isReady, Date.now, room => notesSelfCanUse(room.roomId))
  const teamSpaceSidebar = matrixTeamSpaceSidebar(client, isReady)

  const notifications = watchMatrixNotifications(
    client,
    () => isReady() && displayPreferences.snapshot(true).notifications?.value === true,
    hint => {
      snapshot()
      offerNotification({
        ...hint,
        sound: hint.sound && client.getRoom(hint.roomId)?.getMyMembership() === 'join' &&
          displayPreferences.snapshot(true).sound?.value === true
      })
    },
    () => notificationPolicy.snapshot(state === 'ready'),
    id => privateCosNotificationRoomIds.has(id),
    {
      displayPreferences: () => displayPreferences.snapshot(state === 'ready', liveSynced),
      directRooms: () => directRoomIds(client)
    }
  )

  const plainVerdicts = new Map<string, boolean | 'asking'>()
  const threadRooms = new Set<Room>()

  const isRoomEncryptedNow = (id: string, room?: Room | null): boolean => {
    const target = room ?? client.getRoom(id)
    return Boolean(
      target?.hasEncryptionStateEvent() ||
      target?.currentState?.getStateEvents(EventType.RoomEncryption, '') ||
      plainVerdicts.get(id) === false ||
      (typeof client.isRoomEncrypted === 'function' && client.isRoomEncrypted(id))
    )
  }

  const isRoomConfirmedPlain = (id: string, room?: Room | null): boolean => {
    const target = room ?? client.getRoom(id)
    return Boolean(target && !isRoomEncryptedNow(id, target) && plainVerdicts.get(id) === true)
  }

  const scrubPreviewRecord = (rec: RoomPreviewRecord): RoomPreviewRecord => {
    if (!rec.summary) { return { ...rec, encrypted: true } }
    const { original: _original, preview, ...identity } = rec.summary
    return {
      ...rec,
      encrypted: true,
      summary: { ...identity, preview: { ...previewMetadata(preview), kind: preview.kind === 'deleted' ? 'deleted' : 'unreadable' } }
    }
  }

  const plainConfirmed = (room: Room): boolean => {
    if (!plainRoom(room)) { return false }
    const known = plainVerdicts.get(room.roomId)
    if (known === undefined) {
      plainVerdicts.set(room.roomId, 'asking')
      void plainRoomAnswer(client, room).then(plain => {
        if (stopped) { return }
        if (plain === undefined) { plainVerdicts.delete(room.roomId); return }
        plainVerdicts.set(room.roomId, plain)
        roomProjection.markRoomDirty(room.roomId)
        const pendingRecord = unpersistedPreviews.has(room.roomId) ? rememberedPreviews.get(room.roomId) : undefined
        if (pendingRecord) {
          if (plain && !isRoomEncryptedNow(room.roomId, room)) {
            rememberPreview(room.roomId, pendingRecord, true, room)
          } else {
            unpersistedPreviews.delete(room.roomId)
            rememberPreview(room.roomId, scrubPreviewRecord(pendingRecord), true, room)
          }
        }
        changed()
      })
    }
    return known === true
  }

  function writeDurablePreview(targetRoomId: string, rec?: RoomPreviewRecord) {
    if (rec) { durablePreviews.set(targetRoomId, rec) } else { durablePreviews.delete(targetRoomId) }
    void previewStore?.write(targetRoomId, rec).catch(() => { console.warn('[Matrix] Room preview storage write failed') })
  }

  function rememberPreview(targetRoomId: string, rec?: RoomPreviewRecord, persist = true, room?: Room | null, invalidateDurableOnDefer = false) {
    let effective = rec
    if (effective && !effective.encrypted && isRoomEncryptedNow(targetRoomId, room)) {
      effective = scrubPreviewRecord(effective)
    }
    const canPersist = persist && !(effective && !effective.encrypted && effective.summary && !isRoomConfirmedPlain(targetRoomId, room))
    const unchanged = matrixSnapshotValueEqual(rememberedPreviews.get(targetRoomId), effective)
    if (unchanged && (!canPersist || !unpersistedPreviews.has(targetRoomId))) { return }
    if (!unchanged) { roomProjection.markRoomDirty(targetRoomId) }
    if (effective) { rememberedPreviews.set(targetRoomId, effective) } else { rememberedPreviews.delete(targetRoomId) }
    if (!canPersist) {
      unpersistedPreviews.add(targetRoomId)
      if (invalidateDurableOnDefer && durablePreviews.has(targetRoomId)) {
        writeDurablePreview(
          targetRoomId,
          effective?.redactions.length ? { encrypted: Boolean(effective.encrypted), redactions: effective.redactions, summary: undefined } : undefined
        )
      }
      return
    }
    unpersistedPreviews.delete(targetRoomId)
    writeDurablePreview(targetRoomId, effective)
  }

  const message = (
    event: MatrixEvent,
    ignored: ReadonlySet<string>,
    room: Room,
    groupThreads = false,
    voiceTranscripts?: ReadonlyMap<string, NonNullable<MatrixMessage['voiceTranscript']>>
  ): MatrixMessage | null =>
    matrixMessage(keyRetry.project(event), client.getUserId(), ignored, room, false, plainConfirmed(room), groupThreads, voiceTranscripts)

  let activityIgnored: ReadonlySet<string> = new Set()
  let activityProjectionRevision = 0
  const activityMessage = (event: MatrixEvent, eventRoom: Room) => message(event, activityIgnored, eventRoom)
  const typingIn = (room: Room, ignored: ReadonlySet<string>) => matrixTyping(room, configuration.userId, ignored)

  const unreadHandlers = new Map<Room, () => void>()
  const threadHandlers = new Map<Room, () => void>()
  const unreadCounts = (room: Room) =>
    [
      `${room.getUnreadNotificationCount(NotificationCountType.Total)}:${room.getUnreadNotificationCount(NotificationCountType.Highlight)}`,
      ...room.getThreads().map(t => `${t.id}:${room.getThreadUnreadNotificationCount(t.id, NotificationCountType.Total)}:${room.getThreadUnreadNotificationCount(t.id, NotificationCountType.Highlight)}`)
    ].join('\n')

  const forgetThreadRoom = (room: Room) => {
    const unread = unreadHandlers.get(room)
    if (unread) { room.off(RoomEvent.UnreadNotifications, unread); unreadHandlers.delete(room) }
    const onThread = threadHandlers.get(room)
    if (onThread) {
      room.off(ThreadEvent.New, onThread); room.off(ThreadEvent.Update, onThread); room.off(ThreadEvent.NewReply, onThread); room.off(ThreadEvent.Delete, onThread)
      threadHandlers.delete(room)
    }
    threadRooms.delete(room)
  }

  const ensureThreadList = (room: Room) => {
    if (threadRooms.has(room)) { return }
    const onThread = () => { roomProjection.markRoomDirty(room.roomId); changed() }
    let seen = unreadCounts(room)
    const onUnread = () => {
      const next = unreadCounts(room)
      if (next !== seen) { seen = next; roomProjection.markRoomDirty(room.roomId); changed() }
    }
    threadRooms.add(room)
    threadHandlers.set(room, onThread)
    unreadHandlers.set(room, onUnread)
    room.on(RoomEvent.UnreadNotifications, onUnread)
    room.on(ThreadEvent.New, onThread); room.on(ThreadEvent.Update, onThread); room.on(ThreadEvent.NewReply, onThread); room.on(ThreadEvent.Delete, onThread)
    void room.createThreadsTimelineSets().then(sets => {
      if (sets) { roomProjection.markRoomDirty(room.roomId); changed() } else { forgetThreadRoom(room) }
    }).catch(() => forgetThreadRoom(room))
  }

  function historyStartProven(timeline: EventTimeline) {
    const target = matrixBackwardTimeline(timeline)
    return previewHistoryReachesStart(target.getEvents(), target.getPaginationToken(Direction.Backward), previewExhausted.has(target))
  }

  function snapshot() {
    if (stopped || appBotMode) { return false }

    const ignoredUsers = client.getIgnoredUsers()
    const ignored = new Set(ignoredUsers)
    const captureRoomId = captureRoomAccountDataId(client)
    let room = roomId ? client.getRoom(roomId) : null

    const selectedExplicitMembership = room?.currentState.getStateEvents(EventType.RoomMember, configuration.userId)?.getContent().membership
    const selectedLeftOrBanned = Boolean(
      room && (room.getMyMembership() === 'leave' || room.getMyMembership() === 'ban') &&
      (liveSynced || selectedExplicitMembership === 'leave' || selectedExplicitMembership === 'ban')
    )
    const selectedCaptureRoom = Boolean(room && isCaptureRoom(client, room, captureRoomId))

    if (room && (ignoredInvitation(client, room, ignored) || selectedLeftOrBanned || selectedCaptureRoom)) {
      if (!selectedCaptureRoom) { departedRoomIds.add(room.roomId) }
      if (retainedSelectedMessages?.roomId === room.roomId) { retainedSelectedMessages = undefined }
      room = null
      searchFocus = undefined
      selectRoom(null, { clearNotice: true })
    }

    if (readMarkerRoomId !== roomId) {
      readMarkerRoomId = roomId
      const marker = room?.getAccountData(EventType.FullyRead)?.getContent()?.event_id
      readMarkerEventId = typeof marker === 'string' && marker.startsWith('$') ? marker : undefined
      unreadFromEventId = room ? matrixUnreadFrom(room) : undefined
      unreadVisit += 1
    } else if (room) {
      const seen = unreadFromSeen.get(room.roomId)
      const ownClear = matrixLocalUnreadClears.has(room.roomId) && matrixLocalUnreadClears.get(room.roomId) === seen
      const next = matrixUnreadLineAfterSync({ marked: matrixUnreadFrom(room), seen, shown: unreadFromEventId, ownClear })
      if (next.consumedOwnClear) { matrixLocalUnreadClears.delete(room.roomId) }
      unreadFromEventId = next.shown
    }
    if (room) { unreadFromSeen.set(room.roomId, matrixUnreadFrom(room)) }

    const history = room ? timelineWindow(room) : null
    const focus = searchFocus?.room === room && searchFocus.revision === selectionRevision && room?.getMyMembership() === 'join' ? searchFocus : undefined
    const historyEvents = history ? matrixContiguousTimelineEvents(history.timeline) : []
    const historyEnd = rosterSearchWindowEnd(historyEvents, focus?.threadRootId ? undefined : focus?.eventId)
    const visibleHistory = history ? historyEvents.slice(Math.max(0, historyEnd - history.limit), historyEnd) : []

    const ownUserId = client.getSafeUserId()
    const liveEvents = room ? [...historyEvents, ...(room.getThreads?.().flatMap(t => t.events) ?? [])] : historyEvents
    const liveTxnIds = new Set(
      liveEvents
        .filter(e => e.status == null && e.getSender() === ownUserId && Boolean(e.getId()?.startsWith('$')))
        .map(e => e.getUnsigned()?.transaction_id ?? e.getTxnId())
        .filter((v): v is string => typeof v === 'string' && v.length > 0)
    )
    const pending = room && detachedPendingEvents
      ? matrixPendingEvents(room)?.filter(e => {
          const id = e.getId() ?? ''
          const txn = e.getTxnId() ?? txnIdFromLocalEventId(room.roomId, id)
          return !room.findEventById(id) && !(txn && liveTxnIds.has(txn))
        }) ?? []
      : []

    const threadEvents = focus?.threadRootId ? focus.timeline.getEvents() : []
    const threadEnd = rosterSearchWindowEnd(threadEvents, focus?.eventId)
    activityIgnored = ignored

    const roster = { directRooms: directRoomIds(client), ignored }
    const threadKind = room?.getMyMembership() === 'join' ? matrixThreadRoomKind(room, roster.directRooms) : undefined
    const showThreads = threadKind === 'team' || threadKind === 'group'
    for (const threaded of threadRooms) {
      if (threaded !== room || !showThreads) { forgetThreadRoom(threaded) }
    }
    if (room && showThreads) { ensureThreadList(room) }

    // Moon's and Andy's chats: the roster draws each inside its bot's row, once.
    const appBots = appBotDmRooms(client, { rooms: madeAppBotRooms, making: makingAppBotRooms })
    const replaced = replacedRoomIds(client)
    const hiddenCaptureRoomIds = new Set<string>(captureRoomId ? [captureRoomId] : [])
    for (const candidate of client.getRooms()) {
      if (isCaptureRoom(client, candidate, captureRoomId)) { hiddenCaptureRoomIds.add(candidate.roomId) }
    }

    for (const [id, rec] of rememberedPreviews) {
      const knownRoom = client.getRoom(id)
      const membership = knownRoom?.currentState.getStateEvents(EventType.RoomMember, configuration.userId)?.getContent().membership
      if ((knownRoom?.getMyMembership() !== 'join' && ['leave', 'ban', 'invite', 'knock'].includes(String(membership))) ||
          replaced.has(id) || hiddenCaptureRoomIds.has(id)) {
        rememberPreview(id)
      } else if (rec.summary && ignored.has(rec.summary.senderId)) {
        rememberPreview(id, rec.redactions.length ? { ...rec, summary: undefined } : undefined)
      }
    }

    const ignoredKey = ignoredUsers.toSorted().join('\0')
    if (ignoredKey !== lastIgnoredKey || captureRoomId !== lastCaptureRoomId || client.pushRules !== lastPushRulesRef) {
      lastIgnoredKey = ignoredKey
      lastCaptureRoomId = captureRoomId
      lastPushRulesRef = client.pushRules
      roomProjection.markAllDirty()
    }

    const visibleRooms = client
      .getRooms()
      .filter(r => ['join', 'invite'].includes(r.getMyMembership()) && (r.roomId === roomId || !replaced.has(r.roomId)))
      .filter(r => !ignoredInvitation(client, r, ignored) && !hiddenCaptureRoomIds.has(r.roomId))

    const activeRoomIds = new Set<string>()
    const readyForDecrypt = state === 'ready' && !degraded
    let selectedPreviewUnreadable = false
    const previewBackfillQueue: Room[] = []

    const nextProjectedRooms = visibleRooms.map(r => {
      activeRoomIds.add(r.roomId)
      const appBot = appBots.get(r.roomId)
      const membership = r.getMyMembership()
      const joined = membership === 'join'
      const liveTimeline = r.getLiveTimeline()
      const rLiveEvents = liveTimeline.getEvents()
      const pendingEvents = detachedPendingEvents ? matrixPendingEvents(r) : undefined
      const membersPartial = lazyMembers && joined && !matrixMembersComplete(r)
      const hasEncryptionState = r.hasEncryptionStateEvent()
      const plainVerdict = plainVerdicts.get(r.roomId)
      const tags = r.tags ?? {}
      const cached = roomProjection.cachedEntry(r.roomId)

      if (
        (cached?.projected.successor && !matrixSnapshotValueEqual(cached.projected.successor, roomSuccessor(client, r))) ||
        (cached?.projected.predecessor && !matrixSnapshotValueEqual(cached.projected.predecessor, roomPredecessor(client, r)))
      ) {
        roomProjection.markRoomDirty(r.roomId)
      }

      const guard: RoomProjectionGuard = {
        room: r,
        membership,
        name: r.name,
        liveTimeline,
        liveEventCount: rLiveEvents.length,
        liveLastEventId: rLiveEvents.at(-1)?.getId(),
        pendingCount: pendingEvents?.length ?? 0,
        unreadTotal: r.getUnreadNotificationCount(NotificationCountType.Total),
        unreadHighlight: r.getUnreadNotificationCount(NotificationCountType.Highlight),
        plainVerdict,
        plainNeedsAsk: plainVerdict === undefined && plainRoom(r),
        hasEncryptionState,
        membersPartial,
        direct: roster.directRooms.has(r.roomId),
        replaced: replaced.has(r.roomId),
        appBot,
        companyPrivateCosAgent: roomCompanyPrivateCosAgent(cached?.projected),
        threadCount: r.getThreads?.().length ?? 0,
        joinedMemberCount: r.getJoinedMemberCount(),
        invitedMemberCount: r.getInvitedMemberCount(),
        favouriteTag: Object.hasOwn(tags, 'm.favourite'),
        favouriteOrder: tags['m.favourite']?.order,
        lowPriorityTag: Object.hasOwn(tags, 'm.lowpriority'),
        markedUnread: matrixMarkedUnread(r),
        modelAccountData: r.getAccountData(MATRIX_MODEL_ACCOUNT_DATA),
        titleAccountData: r.getAccountData(MATRIX_TITLE_ACCOUNT_DATA),
        lookAccountData: r.getAccountData(LOOK_ROOM_ACCOUNT_DATA_TYPE),
        legacyMovedAccountData: r.getAccountData('io.atum.app_bot.legacy_moved'),
        readyForDecrypt
      }

      const hydrateLazyMembers = () => {
        if (!membersPartial) { return }
        if (r.roomId === roomId) { void memberLoader.complete(r) }
        else if (matrixEagerMemberRoom(r)) { memberLoader.request(r) }
      }

      const canBackfillPreview = (r: Room, liveTimeline: EventTimeline, plainVerdict: boolean | 'asking' | undefined, hasEncryptionState: boolean) =>
        !historyStartProven(liveTimeline) &&
        !previewBackfillTried.has(liveTimeline) &&
        (matrixBackwardTimeline(liveTimeline).getPaginationToken(Direction.Backward) !== null ||
          Boolean(rememberedPreviews.get(r.roomId)?.summary) ||
          Boolean(r.currentState.getStateEvents(EventType.RoomCreate, ''))) &&
        (plainVerdict === true || hasEncryptionState || plainVerdict === false || plainVerdict === 'asking')

      const reusable = roomProjection.getReusable(r.roomId, guard, () => (joined ? typingIn(r, ignored) : undefined))
      if (reusable) {
        if (r === room) { selectedPreviewUnreadable = reusable.previewUnreadable }
        if (reusable.needsPreviewBackfill && canBackfillPreview(r, liveTimeline, plainVerdict, hasEncryptionState)) {
          previewBackfillQueue.push(r)
        }
        hydrateLazyMembers()
        return reusable.projected
      }

      const chatChipsRevision = appBot && joined ? appBotChatChipsRevision(rLiveEvents, appBot.botUserId) : undefined
      const roomTyping = joined ? typingIn(r, ignored) : undefined
      const plain = plainConfirmed(r)
      const encryptionPending = !plain && !hasEncryptionState && plainVerdicts.get(r.roomId) !== false
      const encrypted = hasEncryptionState || plainVerdicts.get(r.roomId) === false
      let needsPreviewBackfill = false
      let roomPreviewUnreadable = false

      const projectedRoom = conversationRoom(client, r, {
        ...roster,
        plainConfirmed: plain,
        encryptionPending,
        pendingPreviewEvents: pendingEvents?.filter(e =>
          e.status !== EventStatus.NOT_SENT && e.status !== EventStatus.CANCELLED && !r.findEventById(e.getId() ?? '')),
        projectEvent: event => keyRetry.project(event),
        resolvePreview: find => {
          if (!joined || appBotMode || replaced.has(r.roomId)) { return joined ? find()?.preview : undefined }
          const direct = roster.directRooms.has(r.roomId)
          if (r.getType() !== MATRIX_ASSISTANT_ROOM_TYPE && previewDirectRooms.get(r) !== undefined && previewDirectRooms.get(r) !== direct) {
            const saved = rememberedPreviews.get(r.roomId)
            rememberPreview(r.roomId, saved?.redactions.length ? { ...saved, summary: undefined } : undefined, true, r)
          }
          previewDirectRooms.set(r, direct)

          const saved = rememberedPreviews.get(r.roomId)
          const redactions = new Set(saved?.redactions)
          let known = saved?.summary
          if (encrypted && saved && !saved.encrypted && known) {
            const scrubbed = scrubPreviewRecord(saved)
            known = scrubbed.summary
            rememberPreview(r.roomId, scrubbed, true, r)
          }

          let match = find(redactions)
          if (match?.preview.kind === 'deleted' && match.event.isRedacted() && match.eventId &&
              match.eventId === known?.rootId && known.preview.kind !== 'deleted') {
            redactions.add(match.eventId)
            known = invalidatedPreview(known, match.eventId, false)
            const eventEncrypted = match.event.isEncrypted()
            rememberPreview(r.roomId, { redactions: [...redactions].slice(-32), encrypted: encrypted || eventEncrypted, summary: known }, !encryptionPending || eventEncrypted, r, true)
            match = find(redactions)
          }
          roomPreviewUnreadable = match?.preview.kind === 'unreadable'
          if (r === room) { selectedPreviewUnreadable = roomPreviewUnreadable }
          if (match && roomPreviewUnreadable && readyForDecrypt && !previewDecryptTried.has(match.event)) {
            previewDecryptTried.add(match.event)
            if (!match.event.isDecryptionFailure()) { void client.decryptEventIfNeeded(match.event).catch(() => {}) }
          }

          const confirmed = match && confirmedPreview(match)
          const slower = !confirmed && match ? find(redactions, item => Boolean(confirmedPreview(item))) : undefined
          const candidate = confirmed ?? (slower && confirmedPreview(slower))
          const result = reconcilePreview(r, known, candidate, redactions)
          needsPreviewBackfill = !roomPreviewUnreadable && result.state !== 'resolved'
          if (result.state === 'resolved') {
            const source = slower ?? match
            const eventEncrypted = Boolean(source?.event.isEncrypted() || source?.replacement?.isEncrypted())
            rememberPreview(r.roomId, { summary: result.summary, redactions: [...redactions], encrypted: encrypted || eventEncrypted }, !encryptionPending || eventEncrypted, r)
          }
          const isPending = match?.event.status != null || (match?.eventId === result.summary?.rootId && match?.replacement?.status != null)
          if (match && !roomPreviewUnreadable && (isPending || !result.summary)) { return match.preview }
          return result.summary?.preview ?? match?.preview
        }
      })

      if (needsPreviewBackfill && canBackfillPreview(r, liveTimeline, plainVerdicts.get(r.roomId), hasEncryptionState)) {
        previewBackfillQueue.push(r)
      }
      hydrateLazyMembers()

      const nextProjected: MatrixRoom = {
        ...projectedRoom,
        conversation: projectedConversationMarker(r, configuration.userId),
        conversationOwnerId: configuration.userId,
        ...(roomTyping?.length ? { typing: roomTyping } : {}),
        ...(membersPartial ? { membersPartial: true as const, ...matrixDepartedMembers(r) } : {}),
        ...(appBot ? { appBot } : {}),
        ...(chatChipsRevision !== undefined ? { chatChipsRevision } : {})
      }

      const nextPlainVerdict = plainVerdicts.get(r.roomId)
      return roomProjection.commitProjected(
        r.roomId,
        {
          ...guard,
          plainVerdict: nextPlainVerdict,
          plainNeedsAsk: nextPlainVerdict === undefined && plainRoom(r),
          companyPrivateCosAgent: roomCompanyPrivateCosAgent(nextProjected)
        },
        nextProjected,
        needsPreviewBackfill,
        roomPreviewUnreadable
      )
    })

    const projectedRooms = roomProjection.finalizeRooms(nextProjectedRooms, activeRoomIds)
    lastProjectedRooms = projectedRooms

    const presenceUsers = new Set<string>([configuration.userId])
    for (const projected of projectedRooms) {
      if (projected.membership === 'join' && (projected.companyChannel || projected.companyConversation)) {
        for (const p of projected.participants ?? []) {
          if (p.membership === 'join') { presenceUsers.add(p.userId) }
        }
      }
    }

    let readers: ReturnType<typeof publicReaderLookup> | undefined
    const roomTimelineEvents = room && history ? matrixRoomTimelineEvents(room, history.timeline, visibleHistory, roster.directRooms) : []
    const roomVoiceTranscripts = room
      ? indexMatrixVoiceTranscripts(room, ignored, { events: roomTimelineEvents, projectEvent: event => keyRetry.project(event) })
      : undefined
    const rawEntries: Array<{ message: MatrixMessage; eventIds: string[] }> = room && history
      ? roomTimelineEvents.concat(focus ? [] : pending).flatMap(event => {
          const projected = message(event, ignored, room, threadKind === 'group', roomVoiceTranscripts)
          if (!projected || projected.thread === true) { return [] }
          const withReadBy = projected.own
            ? { ...projected, readBy: (readers ??= publicReaderLookup(room))(projected.id) }
            : { ...projected, readBy: [] }
          const ids = new Set<string>()
          const rootId = event.getId()
          if (rootId) { ids.add(rootId) }
          const repId = event.replacingEvent()?.getId()
          if (repId) { ids.add(repId) }
          if (rootId) {
            for (const edit of room.relations?.getChildEventsForEvent(rootId, RelationType.Replace, EventType.RoomMessage)?.getRelations() ?? []) {
              if (edit.getId()) { ids.add(edit.getId()!) }
            }
          }
          if (projected.voiceTranscript?.eventId) { ids.add(projected.voiceTranscript.eventId) }
          return [{ message: withReadBy, eventIds: [...ids] }]
        })
      : []

    const rawMessages = rawEntries.map(entry => entry.message)
    const hasVisibleMessages = rawMessages.some(v => !v.transientRemoved && !v.progress && !v.subscriptionFallback)
    let messages = rawMessages

    if (!room || !history || focus || room.getMyMembership() !== 'join') {
      retainedSelectedMessages = undefined
    } else if (hasVisibleMessages) {
      retainedSelectedMessages = { roomId: room.roomId, timeline: history.timeline, entries: rawEntries }
    } else if (historyStartProven(history.timeline)) {
      retainedSelectedMessages = undefined
    } else if (retainedSelectedMessages?.roomId === room.roomId && retainedSelectedMessages.timeline !== history.timeline) {
      const redactedSet = new Set(redactedEventIds)
      const preserved = retainedSelectedMessages.entries
        .filter(e => !e.message.pending && !e.message.failed && !ignored.has(e.message.sender) && !e.eventIds.some(id => redactedSet.has(id)))
        .map(e => e.message)
      if (preserved.length > 0) {
        const preservedIds = new Set(preserved.map(v => v.id))
        messages = [...preserved, ...rawMessages.filter(v => !preservedIds.has(v.id))]
      } else {
        retainedSelectedMessages = undefined
      }
    } else if (retainedSelectedMessages && retainedSelectedMessages.roomId !== room.roomId) {
      retainedSelectedMessages = undefined
    }

    const stableMessages = roomProjection.stabilizeMessages(roomId, messages)
    const latestIncomingMessageId = room ? latestIncomingIdInRoom(room, ignored, threadKind === 'group') : undefined
    const activityCacheKey = `${activityProjectionRevision}\0${ignoredKey}`
    const publishedDepartedRoomIds = hiddenCaptureRoomIds.size > 0
      ? [...new Set([...departedRoomIds, ...hiddenCaptureRoomIds])]
      : [...departedRoomIds]

    publishSnapshot({
      state: state === 'ready' && memberGate === 'running' ? 'connecting' : state,
      ...(degraded && state === 'ready' && memberGate !== 'running' ? { degraded: true as const } : {}),
      ...(state === 'ready' && memberGate !== 'running' && preparedFromCache && !liveSynced ? { cacheOnly: true as const } : {}),
      ...(publishedDepartedRoomIds.length > 0 ? { departedRoomIds: publishedDepartedRoomIds } : {}),
      displayPreferences: displayPreferences.snapshot(state === 'ready', liveSynced),
      invitePrivacy: invitePrivacy.snapshot(state === 'ready'),
      notificationPolicy: notificationPolicy.snapshot(state === 'ready'),
      checkIns: checkIns.snapshot(state === 'ready'),
      savedMessages: savedMessages.snapshot(state === 'ready'),
      drafts: drafts.snapshot(state === 'ready'),
      teamSpaceSidebar: teamSpaceSidebar.snapshot(state === 'ready'),
      notesSelf: notesSelfSnapshot(),
      starterMarker: starter.snapshot(),
      firstRunMarker: firstRun.snapshot(),
      firstRunWelcome: firstRun.welcome(),
      founderChat: founderChat.snapshot(),
      security: security ? { ...security.snapshot(), backupAvailable: backupAvailability.available() } : undefined,
      identity: { userId: configuration.userId, deviceId: configuration.deviceId },
      ownProfile: profile.snapshot(),
      presence: presence.snapshot(presenceUsers),
      rooms: projectedRooms,
      redactedEventIds: [...redactedEventIds],
      companyActivity: matrixCompanyActivity(projectedRooms, id => client.getRoom(id), configuration.userId, activityMessage, activityCacheKey),
      companyThreads: matrixCompanyThreads(projectedRooms, id => client.getRoom(id), configuration.userId, activityMessage, MATRIX_COMPANY_THREADS_MAX, activityCacheKey, cid => threadContinuation.budget(cid)),
      roomId,
      destination: roomId ? { kind: 'room', roomId } : destination,
      appShortcuts: shortcuts.snapshot(appIds ?? [], state === 'ready'),
      members: room ? conversationMembers(room, configuration.userId) : [],
      ignoredUsers,
      rosterPrivateHistoryRevision,
      ...(focus ? { historyFocused: true as const } : {}),
      canSend: room?.maySendMessage() ?? false,
      typing: room && room.getMyMembership() === 'join' ? typingIn(room, ignored) : [],
      messages: stableMessages,
      ...(latestIncomingMessageId ? { latestIncomingMessageId } : {}),
      ...(readMarkerEventId ? { readMarkerEventId } : {}),
      ...(unreadFromEventId ? { unreadFromEventId } : {}),
      ...(room && threadKind
        ? { pinnedMessages: matrixPinnedMessages(room, configuration.userId, event => message(event, ignored, room, threadKind === 'group')) }
        : {}),
      ...(room && showThreads
        ? {
            threads: matrixThreads(
              room,
              configuration.userId,
              event => message(event, ignored, room, threadKind === 'group'),
              focus?.threadRootId ? { rootId: focus.threadRootId, events: threadEvents.slice(Math.max(0, threadEnd - MATRIX_THREAD_REPLIES_MAX), threadEnd) } : undefined,
              pending
            )
          }
        : {}),
      ...(room && history && room.getType() === MATRIX_COMPANY_CHANNEL_TYPE
        ? { membershipLines: matrixMembershipLines(room, visibleHistory, ignored) }
        : {}),
      ...(room && history && room.getType() === MATRIX_COMPANY_CHANNEL_TYPE &&
        timelineReachesStart(historyEvents, history.limit, matrixBackwardTimeline(history.timeline).getPaginationToken(Direction.Backward))
        ? { historyStart: true as const }
        : {}),
      ...(room && history && state === 'ready' && !(preparedFromCache && !liveSynced) && !focus &&
        room.getMyMembership() === 'join' && historyStartProven(history.timeline) &&
        historyEvents.length <= history.limit && pending.length === 0 && !messages.some(v => v.own) &&
        !historyEvents.some(e => e.getSender() === ownUserId && [EventType.RoomMessage, EventType.RoomMessageEncrypted, EventType.Sticker].includes(e.getType() as EventType))
        ? { confirmedZeroOwnMessages: true as const }
        : {}),
      error: state === 'error' ? 'matrix_signed_out' : conversationNotice
    })

    if (room && history && readyForDecrypt && !focus && !hasVisibleMessages && !selectedPreviewUnreadable &&
        room.getMyMembership() === 'join' && !historyStartProven(history.timeline) &&
        (matrixBackwardTimeline(history.timeline).getPaginationToken(Direction.Backward) !== null ||
          Boolean(rememberedPreviews.get(room.roomId)?.summary) ||
          Boolean(room.currentState.getStateEvents(EventType.RoomCreate, '')) ||
          retainedSelectedMessages?.roomId === room.roomId) &&
        (room.hasEncryptionStateEvent() || plainConfirmed(room) || plainVerdicts.get(room.roomId) === false) &&
        emptyTimelineRecovered.get(history.timeline) !== selectionRevision &&
        !emptyTimelineInFlightRooms.has(room.roomId) && !previewBackfillInFlight.has(room.roomId)) {
      void recoverEmptyTimeline(room, history).catch(() => {})
    }

    latestPreviewBackfillQueue = previewBackfillQueue
    if (readyForDecrypt && previewBackfillQueue.length > 0 && !previewBackfillTimer) {
      previewBackfillTimer = setTimeout(() => {
        previewBackfillTimer = undefined
        if (!isReady() || degraded) { return }
        for (const candidate of latestPreviewBackfillQueue.slice(0, Math.max(0, 2 - previewBackfillInFlight.size))) {
          if (!emptyTimelineInFlightRooms.has(candidate.roomId) && client.getRoom(candidate.roomId) === candidate) {
            void backfillRoomPreviewOnce(candidate).catch(() => {})
          }
        }
      }, 150)
    }

    return hasVisibleMessages
  }

  async function paginateRoomTimeline(room: Room, timeline: EventTimeline, recovery?: () => boolean, active = recovery): Promise<MatrixEvent[]> {
    const target = matrixBackwardTimeline(timeline)
    const token = target.getPaginationToken(Direction.Backward)
    if (
      (recovery || client.supportsThreads?.()) &&
      typeof client.createMessagesRequest === 'function' &&
      typeof client.getEventMapper === 'function' &&
      typeof room.partitionThreadedEvents === 'function' &&
      typeof client.processThreadEvents === 'function' &&
      typeof target.getTimelineSet === 'function'
    ) {
      const pending = backwardPaginationInFlight.get(target)
      if (pending) { return pending }
      if (token === null && !recovery) { return [] }
      const request = (async (): Promise<MatrixEvent[]> => {
        const res = await client.createMessagesRequest(room.roomId, token, MATRIX_TIMELINE_PAGE_EVENTS, Direction.Backward, target.getFilter())
        if (active && !active()) { return [] }
        const mapper = client.getEventMapper()
        if (Array.isArray(res.state)) {
          target.getState(Direction.Backward)?.setUnknownStateEvents(res.state.filter(isSafeRawMatrixEvent).map(mapper))
        }
        const chunk = Array.isArray(res.chunk) ? res.chunk : []
        const matrixEvents = chunk.filter(isSafeRawMatrixEvent)
          .filter(ev => !ev.room_id || ev.room_id === room.roomId)
          .map(ev => mapper({ ...ev, room_id: room.roomId }))
        const [timelineEvents, threadedEvents, unknownRelations] = room.partitionThreadedEvents(matrixEvents)
        const atEnd = res.end == null || res.end === res.start || res.end === token
        const nextToken = atEnd ? null : (res.end ?? null)
        target.getTimelineSet().addEventsToTimeline(timelineEvents, true, false, target, nextToken)
        client.processAggregatedTimelineEvents?.(room, timelineEvents)
        client.processThreadEvents(room, threadedEvents, true)
        client.processThreadRoots?.(room, timelineEvents.filter(ev => Boolean(ev.getServerAggregatedRelation?.(THREAD_RELATION_TYPE.name))), false)
        unknownRelations.forEach(ev => room.relations?.aggregateChildEvent(ev))
        if (atEnd) { previewExhausted.add(target) }
        if (recovery || atEnd || timelineEvents.length === 0) { target.setPaginationToken(nextToken, Direction.Backward) }
        return threadedEvents
      })().finally(() => {
        if (backwardPaginationInFlight.get(target) === request) { backwardPaginationInFlight.delete(target) }
      })
      backwardPaginationInFlight.set(target, request)
      return request
    }
    if (typeof client.paginateEventTimeline === 'function') {
      const more = await client.paginateEventTimeline(target, { backwards: true, limit: MATRIX_TIMELINE_PAGE_EVENTS })
      if (token !== null && !more) { previewExhausted.add(target) }
    } else {
      await client.scrollback(room, MATRIX_TIMELINE_PAGE_EVENTS)
    }
    return []
  }

  async function paginateTimeline(id: string, active = () => isReady() && roomId === id, recovery = false) {
    if (!active()) { throw new Error('matrix_timeline_unavailable') }
    const selected = joinedRoom(id)
    const history = timelineWindow(selected)
    const timeline = history.timeline
    const timelineEvents = matrixContiguousTimelineEvents(timeline)
    const focusEventId = history === searchFocus ? searchFocus?.eventId : undefined
    const end = rosterSearchWindowEnd(timelineEvents, focusEventId)
    const current = history.limit
    const cached = end > current

    if (
      current >= MATRIX_TIMELINE_EVENT_BOUND ||
      (!cached && (recovery ? historyStartProven(timeline) : matrixBackwardTimeline(timeline).getPaginationToken(Direction.Backward) === null))
    ) {
      return { page: { loaded: 0, visible: Math.min(end, current), hasMore: false, capped: current >= MATRIX_TIMELINE_EVENT_BOUND }, hasVisibleMessages: false }
    }

    const beforeCount = timelineEvents.length
    const beforeEvents = new Set(timelineEvents)
    const threaded = cached ? [] : await paginateRoomTimeline(selected, timeline, recovery ? active : undefined, active)
    if (!active()) { throw new Error('matrix_timeline_unavailable') }

    const nextHistory = timelineWindow(selected)
    const nextTimeline = nextHistory.timeline
    const sameTimeline = nextTimeline === timeline
    const nextEvents = matrixContiguousTimelineEvents(nextTimeline)
    const nextEnd = rosterSearchWindowEnd(nextEvents, focusEventId)
    const nextCurrent = sameTimeline ? current : nextHistory.limit
    const limit = sameTimeline ? nextTimelineEventLimit(nextCurrent) : nextCurrent
    const admittedStart = Math.max(0, nextEnd - limit)
    const previousStart = Math.max(0, nextEnd - nextCurrent)
    const learned = sameTimeline ? nextEvents.filter(e => !beforeEvents.has(e)) : nextEvents.slice(admittedStart, nextEnd)
    const toDecrypt = new Set([...learned, ...threaded, ...nextEvents.slice(admittedStart, previousStart)])
    await Promise.allSettled([...toDecrypt].filter(e => e.isEncrypted()).map(e => client.decryptEventIfNeeded(e)))
    if (!active() || timelineWindow(selected).timeline !== nextTimeline) { throw new Error('matrix_timeline_unavailable') }

    const capped = limit >= MATRIX_TIMELINE_EVENT_BOUND
    nextHistory.limit = limit
    roomProjection.markRoomDirty(id)
    const hasVisibleMessages = snapshot()
    const page: MatrixTimelinePage = {
      loaded: sameTimeline ? Math.max(0, nextEvents.length - beforeCount) : 0,
      visible: Math.min(nextEnd, limit),
      hasMore: !capped && (nextEnd > limit || (recovery ? !historyStartProven(nextTimeline) : matrixBackwardTimeline(nextTimeline).getPaginationToken(Direction.Backward) !== null)),
      capped
    }
    return { page, hasVisibleMessages }
  }

  async function retryHistoryPage<T>(active: () => boolean, read: () => Promise<T>): Promise<T> {
    for (let failures = 1; ; failures++) {
      try { return await read() } catch (error) {
        if (!active() || failures >= 5) { throw error }
        const delay = previewRetryDelay(failures, safeGetRetryAfterMs(error, 0))
        await new Promise<void>(resolve => {
          const finish = () => { clearTimeout(timer); recoveryWaits.delete(finish); resolve() }
          const timer = setTimeout(finish, Math.min(delay, 2 ** 31 - 1))
          recoveryWaits.add(finish)
        })
        if (!active()) { throw error }
      }
    }
  }

  async function recoverEmptyTimeline(room: Room, history: ReturnType<typeof timelineWindow>) {
    const { timeline } = history
    const revision = selectionRevision
    emptyTimelineRecovered.set(timeline, revision)
    emptyTimelineInFlightRooms.add(room.roomId)
    const startIgnore = ignoreRevision
    const active = () =>
      isReady() && !degraded && roomId === room.roomId && selectionRevision === revision &&
      startIgnore === ignoreRevision && client.getRoom(room.roomId) === room &&
      room.getMyMembership() === 'join' && room.getLiveTimeline() === timeline
    try {
      // Each admitted page advances the bounded window, even when /messages only returns hidden events.
      while (active()) {
        const previous = history.limit
        const { page, hasVisibleMessages } = await retryHistoryPage(active, () => paginateTimeline(room.roomId, active, true))
        if (hasVisibleMessages || !page.hasMore || history.limit <= previous || historyStartProven(timeline)) { return }
      }
    } finally {
      emptyTimelineInFlightRooms.delete(room.roomId)
      if (!active()) { emptyTimelineRecovered.delete(timeline); changed() }
    }
  }

  async function backfillRoomPreviewOnce(room: Room) {
    const timeline = room.getLiveTimeline()
    if (previewBackfillInFlight.has(room.roomId) || previewBackfillTried.has(timeline)) { return }
    previewBackfillTried.add(timeline)
    previewBackfillInFlight.add(room.roomId)
    const startIgnore = ignoreRevision
    const active = () =>
      isReady() && !degraded && ignoreRevision === startIgnore &&
      client.getRoom(room.roomId) === room && room.getMyMembership() === 'join' && room.getLiveTimeline() === timeline
    try {
      for (let step = 0; step < 3 && active(); step++) {
        const before = new Set(matrixContiguousTimelineEvents(timeline))
        const threaded = await retryHistoryPage(active, () => paginateRoomTimeline(room, timeline, active))
        if (!active()) { return }
        const learned = [...matrixContiguousTimelineEvents(timeline).filter(e => !before.has(e)), ...threaded]
        for (const ev of learned) { if (ev.getType() === EventType.RoomRedaction) { recordRedaction(ev, room) } }
        await Promise.allSettled(learned.filter(e => e.isEncrypted()).map(e => client.decryptEventIfNeeded(e)))
        if (!active() || historyStartProven(timeline)) { break }
        // State-only and older fallback pages do not necessarily resolve the preview.
        roomProjection.markRoomDirty(room.roomId)
        previewBackfillTried.delete(timeline)
        snapshot()
        previewBackfillTried.add(timeline)
        if (!latestPreviewBackfillQueue.includes(room)) { break }
      }
    } finally {
      previewBackfillInFlight.delete(room.roomId)
      if (!stopped) { roomProjection.markRoomDirty(room.roomId); changed() }
    }
  }

  function changed() {
    if (!dirtyTimer && !stopped) {
      dirtyTimer = setTimeout(() => { dirtyTimer = undefined; snapshot() }, 40)
    }
  }

  function publishSnapshot(value: MatrixSnapshot) {
    lastPublished = value
    publish(value)
  }

  function ephemeralChanged(id: string) {
    if (stopped || appBotMode) { return }
    ephemeralRooms.add(id)
    ephemeralTimer ??= setTimeout(publishEphemeral, 40)
  }

  function publishEphemeral() {
    ephemeralTimer = undefined
    const ids = [...ephemeralRooms]
    ephemeralRooms.clear()
    const last = lastPublished
    if (stopped || !last) { return }
    const ignored = new Set(client.getIgnoredUsers())
    const shown = new Map(last.rooms.map(v => [v.id, v]))
    const update: MatrixEphemeralUpdate = { roomId: last.roomId }
    const sameList = (a: readonly string[] | undefined, b: readonly string[]) =>
      (a ?? []).length === b.length && b.every((v, i) => a?.[i] === v)

    for (const id of ids) {
      const room = client.getRoom(id)
      const projected = shown.get(id)
      if (!room || !projected) { continue }
      const typing = room.getMyMembership() === 'join' ? typingIn(room, ignored) : []
      if (!sameList(projected.typing, typing)) { (update.roomTyping ??= {})[id] = typing }
      if (id !== last.roomId) { continue }
      if (!sameList(last.typing, typing)) { update.typing = typing }
      const readers = publicReaderLookup(room)
      for (const value of last.messages) {
        if (!value.own || !room.findEventById(value.id)) { continue }
        const readBy = readers(value.id)
        if (!sameList(value.readBy, readBy)) { (update.readBy ??= {})[value.id] = readBy }
      }
    }

    if (!update.roomTyping && !update.typing && !update.readBy) {
      roomProjection.clearTypingDirty(ids)
      return
    }
    lastPublished = applyMatrixEphemeral(last, update)
    roomProjection.syncEphemeral(lastPublished.rooms, ids)
    if (update.readBy) {
      roomProjection.syncEphemeralMessages(lastPublished.roomId, lastPublished.messages)
      if (retainedSelectedMessages?.roomId === last.roomId) {
        for (const entry of retainedSelectedMessages.entries) {
          const readers = update.readBy[entry.message.id]
          if (readers && entry.message.own) { entry.message = { ...entry.message, readBy: readers } }
        }
      }
    }
    publish(lastPublished, update)
  }

  function receiptChanged(event: MatrixEvent, room: Room) {
    const content = event.getContent<Record<string, Record<string, Record<string, unknown>>>>()
    const own = Object.values(content ?? {}).some(types =>
      Object.values(types ?? {}).some(readers => Boolean(readers && Object.hasOwn(readers, configuration.userId)))
    )
    if (own) { roomProjection.markRoomDirty(room.roomId); changed() }
    else if (room.roomId === lastPublished?.roomId) { ephemeralChanged(room.roomId) }
  }

  const activityContentChanged = (targetRoomId?: string) => {
    activityProjectionRevision++
    rosterPrivateHistoryRevision++
    roomProjection.markRoomDirty(targetRoomId)
    changed()
  }

  const userProfileChanged = (event: MatrixEvent | undefined, user: User) => {
    const targetUserId = user?.userId
    if (!targetUserId || targetUserId === configuration.userId) {
      roomProjection.markAllDirty()
    } else {
      let affected = false
      for (const c of client.getRooms()) {
        if (c.getMember(targetUserId)) { roomProjection.markRoomDirty(c.roomId); affected = true }
      }
      if (affected) { changed() }
    }
    profile.synced(event, user)
  }

  client.on(UserEvent.AvatarUrl, userProfileChanged)
  client.on(UserEvent.DisplayName, userProfileChanged)

  client.on(ClientEvent.Sync, (status, previous, data) => {
    const before = { state, degraded, liveSynced, preparedFromCache, roomId, destination, memberGate }
    observingSync = true
    const health = syncHealth.observe(status, data)
    observingSync = false
    degraded = health === 'degraded'
    if (status === 'SYNCING' && previous === 'RECONNECTING') {
      emptyTimelineRecovered = new WeakMap()
      previewBackfillTried = new WeakSet()
    }
    state = health === 'offline' ? 'offline' : 'ready'

    const fromCache = Boolean(data && typeof data === 'object' && 'fromCache' in data && data.fromCache === true)
    if (!fromCache && (status === 'PREPARED' || status === 'SYNCING')) { liveSynced = true }
    if (state === 'ready' && !liveSynced && client.getRooms().length === 0 && ['PREPARED', 'RECONNECTING', 'SYNCING'].includes(status)) {
      degraded = false
      state = 'connecting'
    }

    if (status === 'PREPARED') {
      markAppBotReady()
      if (!appBotMode) {
        const captureRoomId = captureRoomAccountDataId(client)
        for (const room of client.getRooms()) {
          if (!isCaptureRoom(client, room, captureRoomId)) {
            void followMatrixThreadsOnOfflineMentions(client, room).catch(() => {})
          }
        }
      }
    }
    if (state === 'ready' && !appBotMode) { void notesSelf.observedSync().catch(() => {}) }
    if (matrixSyncTokenRefused(data)) { state = 'error' }
    if (status === 'PREPARED' && fromCache) { preparedFromCache = true }
    if (!appBotMode && configuration.threadSupport === true && !chatChipsQuietRuleTried && !fromCache && status === 'PREPARED') {
      chatChipsQuietRuleTried = true
      void ensureChatChipsQuietRule(client, () => !stopped).catch(() => undefined)
    }

    const canRestoreSelection = status === 'PREPARED' || (liveSynced && client.getRooms().length > 0)
    const canClearSavedSelection = (status === 'PREPARED' && !fromCache) || (preparedFromCache && status === 'SYNCING' && !fromCache)
    if (state === 'ready' && !restoredSelection && canRestoreSelection) {
      if (!roomId && selectionRevision === 0) {
        const saved = selection.readDestination()
        const savedId = saved?.kind === 'room' ? saved.roomId : null
        const savedRoom = savedId ? client.getRoom(savedId) : null
        if (savedRoom && ['join', 'invite'].includes(savedRoom.getMyMembership()) && !ignoredInvitation(client, savedRoom) && !isCaptureRoom(client, savedRoom)) {
          roomId = savedId
          restoredSelection = true
        } else if (saved?.kind === 'discover' || (saved?.kind === 'app' && (appIds === null || appIds.includes(saved.appId)))) {
          destination = saved
          restoredSelection = true
        } else if (canClearSavedSelection) {
          restoredSelection = true
          selection.write(null)
        }
      } else {
        restoredSelection = true
      }
    }

    if (state === 'ready' && memberGate === 'idle') {
      memberGate = 'running'
      const gateFirst = (r: Room) => r.getType() === MATRIX_ASSISTANT_ROOM_TYPE || Boolean(appBotDmMarker(r, configuration.userId))
      const rooms = client.getRooms()
        .filter(r => r.getMyMembership() === 'join' && matrixEagerMemberRoom(r) && !matrixMembersComplete(r))
        .sort((a, b) => Number(gateFirst(b)) - Number(gateFirst(a)))
      void memberLoader.hydrate(rooms, MATRIX_MEMBER_GATE_MS).finally(() => {
        memberGate = 'done'
        if (!stopped) { roomProjection.markAllDirty(); snapshot() }
      })
    }

    const steady =
      status === 'SYNCING' && previous === 'SYNCING' &&
      before.state === state && before.degraded === degraded &&
      before.liveSynced === liveSynced && before.preparedFromCache === preparedFromCache &&
      before.roomId === roomId && before.destination === destination &&
      before.memberGate === memberGate && lastPublished !== undefined
    if (steady && !roomProjection.observeUnreadCounts(client.getRooms())) { return }
    if (!steady) { roomProjection.markAllDirty() }
    snapshot()
  })

  const roomChanged = (room: Room) => {
    markRoomAndUpgradeLinksDirty(room.roomId)
    void reconcileLateAssistantInvite(room).catch(() => {})
    void notesSelf.observedRoom().catch(() => {})
    changed()
  }

  const redactionTargetId = (event: MatrixEvent): string | undefined => {
    const raw = (event.event as { redacts?: unknown } | undefined)?.redacts ?? event.getContent?.()?.redacts ?? event.getAssociatedId?.()
    return typeof raw === 'string' && raw ? raw : undefined
  }

  const recordRedaction = (redaction: MatrixEvent, room?: Room): { recorded: boolean; evicted: boolean } => {
    const redacted = redactionTargetId(redaction)
    if (!redacted) { return { recorded: false, evicted: false } }
    const existingIndex = redactedEventIds.indexOf(redacted)
    const recorded = existingIndex === -1
    if (!recorded) { redactedEventIds.splice(existingIndex, 1) }
    redactedEventIds.push(redacted)
    if (redactedEventIds.length > 500) { redactedEventIds.splice(0, redactedEventIds.length - 500) }

    const targetRoomId = room?.roomId ?? redaction.getRoomId()
    const targetRoom = room ?? (targetRoomId ? client.getRoom(targetRoomId) : undefined)
    const saved = targetRoomId ? rememberedPreviews.get(targetRoomId) : undefined
    const summary = saved?.summary
    const evicted = Boolean(summary && (summary.rootId === redacted || summary.replacementId === redacted))

    if (targetRoomId && saved && summary && evicted) {
      const transient = redaction.getSender() === summary.senderId && redaction.getContent()?.reason === MATRIX_TRANSIENT_REDACTION_REASON
      const becameEncrypted = !saved.encrypted && isRoomEncryptedNow(targetRoomId, targetRoom)
      const nextRec: RoomPreviewRecord = {
        ...saved,
        encrypted: Boolean(saved.encrypted || becameEncrypted),
        redactions: [...new Set([...saved.redactions, redacted])].slice(-32),
        summary: invalidatedPreview(summary, redacted, transient)
      }
      rememberPreview(targetRoomId, becameEncrypted ? scrubPreviewRecord(nextRec) : nextRec, true, targetRoom, true)
    } else if (targetRoomId && saved && !saved.redactions.includes(redacted)) {
      rememberedPreviews.set(targetRoomId, { ...saved, redactions: [...saved.redactions, redacted].slice(-32) })
    }

    const durable = targetRoomId ? durablePreviews.get(targetRoomId) : undefined
    if (targetRoomId && durable) {
      const ds = durable.summary
      const nextRedactions = [...new Set([...durable.redactions, redacted])].slice(-32)
      const durableMatches = Boolean(ds && (ds.rootId === redacted || ds.replacementId === redacted))
      if (durableMatches || nextRedactions.length !== durable.redactions.length) {
        const enc = Boolean(durable.encrypted || isRoomEncryptedNow(targetRoomId, targetRoom))
        const plainOk = !enc && isRoomConfirmedPlain(targetRoomId, targetRoom)
        const nextSummary = durableMatches
          ? (plainOk && ds ? invalidatedPreview(ds, redacted, redaction.getSender() === ds.senderId && redaction.getContent()?.reason === MATRIX_TRANSIENT_REDACTION_REASON) : undefined)
          : (enc || plainOk ? ds : undefined)
        writeDurablePreview(targetRoomId, { encrypted: enc, redactions: nextRedactions, summary: nextSummary })
      }
    }

    if (recorded || evicted) { roomProjection.markRoomDirty(targetRoomId) }
    return { recorded, evicted }
  }

  const handleClientEvent = (event: MatrixEvent) => {
    if (stopped || event.getType() !== EventType.RoomRedaction || event.status != null) { return }
    const result = recordRedaction(event)
    if (result.recorded || result.evicted) { activityContentChanged(event.getRoomId()) }
  }

  client.on(ClientEvent.Event, handleClientEvent)
  client.on(ClientEvent.Room, roomChanged)
  client.on(RoomEvent.Timeline, (event, room, toStart, removed, data) => {
    const timelineRoomId = room?.roomId ?? event.getRoomId()
    const eventType = event.getType()
    if (eventType === EventType.RoomTombstone || eventType === EventType.RoomCreate) {
      markRoomAndUpgradeLinksDirty(timelineRoomId)
    } else {
      roomProjection.markRoomDirty(timelineRoomId)
    }
    if (room?.hasEncryptionStateEvent()) { rosterPrivateHistoryRevision++ }
    if (room?.getType() === MATRIX_NOTES_SELF_ROOM_TYPE) { void notesSelf.observedRoom().catch(() => {}) }
    if (room && !stopped && !appBotMode && state === 'ready' && !toStart && !removed && data?.liveEvent === true &&
        event.status == null && !isCaptureRoom(client, room)) {
      void followMatrixThreadOnMention(client, room, event).catch(() => {})
    }
    if (!removed && eventType === EventType.RoomRedaction && event.status == null) {
      const result = recordRedaction(event, room)
      if (result.recorded || result.evicted) { activityContentChanged(timelineRoomId); return }
    }
    const deliveredId = event.getId()
    if (detachedPendingEvents && room && !removed && event.status == null &&
        event.getSender() === client.getUserId() && deliveredId?.startsWith('$')) {
      const txn = event.getUnsigned()?.transaction_id
      const pending = room.getPendingEvent(deliveredId) ?? (typeof txn === 'string' && txn ? room.getEventForTxnId(txn) : undefined)
      if (pending && pending !== event) { reconcileDeliveredPendingEvent(room, pending, deliveredId) }
    }
    changed()
  })
  client.on(RoomEvent.TimelineReset, room => {
    roomProjection.markRoomDirty(room?.roomId)
    if (room?.hasEncryptionStateEvent()) { rosterPrivateHistoryRevision++ }
    changed()
  })
  client.on(RoomEvent.MyMembership, (room, membership) => {
    if (membership !== 'join') { rememberPreview(room.roomId) }
    if (membership === 'join' || membership === 'invite') {
      departedRoomIds.delete(room.roomId)
    } else if (membership === 'leave' || membership === 'ban') {
      departedRoomIds.add(room.roomId)
      if (retainedSelectedMessages?.roomId === room.roomId) { retainedSelectedMessages = undefined }
      if (room.roomId === roomId) {
        searchFocus = undefined
        selectRoom(null, { clearNotice: true })
      } else if (selection.read() === room.roomId) {
        selection.write(null)
      }
    }
    roomChanged(room)
  })
  client.on(RoomEvent.LocalEchoUpdated, (event, room) => {
    const echoRoomId = room?.roomId ?? event.getRoomId()
    roomProjection.markRoomDirty(echoRoomId)
    if (detachedPendingEvents && event.status === EventStatus.NOT_SENT && !isActivePendingEvent(event) &&
        !isRetryablePendingBubbleEvent(event, client.getUserId())) {
      queueMicrotask(() => {
        if (event.status === EventStatus.NOT_SENT && !isActivePendingEvent(event)) {
          try { client.cancelPendingEvent(event) } catch { /* reconciled */ }
        }
      })
    }
    if (echoRoomId && echoRoomId === roomId && !stopped) {
      if (dirtyTimer) { clearTimeout(dirtyTimer); dirtyTimer = undefined }
      snapshot()
      return
    }
    changed()
  })
  client.on(RoomEvent.Name, r => { roomProjection.markRoomDirty(r?.roomId); changed() })
  client.on(RoomEvent.Receipt, receiptChanged)
  client.on(RoomEvent.AccountData, (ev, r) => { roomProjection.markRoomDirty(r?.roomId ?? ev?.getRoomId()); changed() })
  client.on(RoomStateEvent.Members, (_ev, rs, m) => { markRoomAndUpgradeLinksDirty(rs?.roomId ?? m?.roomId); changed() })
  client.on(RoomStateEvent.Events, (ev, rs) => { markRoomAndUpgradeLinksDirty(rs?.roomId ?? ev?.getRoomId()); changed() })
  client.on(RoomMemberEvent.PowerLevel, (_ev, m) => { roomProjection.markRoomDirty(m?.roomId); changed() })
  client.on(ClientEvent.AccountData, event => {
    const type = event.getType()
    invitePrivacy.observed(type)
    shortcuts.observed(type, event.getContent())
    if (type === EventType.IgnoredUserList) {
      ignoreRevision++
      previewBackfillTried = new WeakSet()
      const users = new Set(client.getIgnoredUsers())
      for (const [id, rec] of rememberedPreviews) {
        if (rec.summary && users.has(rec.summary.senderId)) {
          rememberPreview(id, rec.redactions.length ? { ...rec, summary: undefined } : undefined)
        }
      }
    }
    if (type === EventType.Direct || type === EventType.IgnoredUserList || type === EventType.PushRules || type.startsWith('io.atum.app_bot.dm.')) {
      roomProjection.markAllDirty()
    }
    changed()
  })
  client.on(MatrixEventEvent.Decrypted, event => {
    const decRoomId = event?.getRoomId()
    if (decRoomId && (event.isRelation(RelationType.Replace) || event.getType() === EventType.RoomRedaction)) {
      const decRoom = client.getRoom(decRoomId)
      if (decRoom) { previewBackfillTried.delete(decRoom.getLiveTimeline()) }
    }
    activityContentChanged(decRoomId)
  })

  if (appBotMode) {
    client.on(RoomEvent.Timeline, (event, room, toStart, removed, data) => {
      if (!appBotWatching || stopped || toStart || removed || !data?.liveEvent || event.status != null || !room) { return }
      const eventId = event.getId()
      const arrived = event.getWireType()
      if (room.roomId && eventId?.startsWith('$')) {
        withJoinedWireType(client, room.roomId, wireType => {
          if ((wireType === undefined || arrived === wireType) && appBotWatching && !stopped) {
            offerAppBotEvent({ roomId: room.roomId, eventId })
          }
        })
      }
      if (arrived === EventType.RoomMessage && eventId) { room.removeEvent(eventId) }
      const retained = room.getLiveTimeline().getEvents()
      for (const old of retained.slice(0, Math.max(0, retained.length - 50))) {
        if (old.getId()) { room.removeEvent(old.getId()!) }
      }
    })
    client.on(MatrixEventEvent.Decrypted, event => {
      setTimeout(() => { (event as unknown as { clearEvent?: unknown }).clearEvent = undefined }, 0)
    })
  }

  client.on(MatrixEventEvent.Replaced, ev => { activityContentChanged(ev?.getRoomId()) })
  client.on(RoomEvent.Redaction, (redaction: MatrixEvent, room?: Room) => {
    if (redaction.status == null) { recordRedaction(redaction, room) }
    activityContentChanged(room?.roomId ?? redaction?.getRoomId())
  })
  client.on(RoomEvent.RedactionCancelled, (ev: MatrixEvent, room?: Room) => { activityContentChanged(room?.roomId ?? ev?.getRoomId()) })
  client.on(RoomMemberEvent.Typing, (_ev: MatrixEvent, m: RoomMember) => { roomProjection.markTypingDirty(m.roomId); ephemeralChanged(m.roomId) })
  client.on(ClientEvent.DeleteRoom, deletedRoomId => {
    rememberPreview(deletedRoomId)
    for (const [appId, direct] of createdAppBotDms) {
      if (direct.roomId === deletedRoomId) { forgetCreatedAppBotDm(appId) }
    }
    roomProjection.evictRoom(deletedRoomId)
    changed()
  })

  // The store holds a chat this device made: its own marker and the pointer find it from here, and
  // what was kept for the moment before is no longer needed (for this run's retries it stays in memory).
  client.on(ClientEvent.Room, arrived => {
    for (const [appId, direct] of createdAppBotDms) {
      if (direct.roomId === arrived.roomId) {
        restoredAppBotDms.delete(appId)
        retainedAppBotDms.remove(appId, arrived.roomId)
      }
    }
  })
  if (!appBotMode) {
    previewStore = await openPreviewSummaries(indexedDB, configuration).catch(() => undefined)
    for (const [id, rec] of previewStore?.records ?? []) {
      durablePreviews.set(id, rec)
      rememberedPreviews.set(id, rec.encrypted && rec.summary && rec.summary.preview.kind !== 'deleted' ? scrubPreviewRecord(rec) : rec)
    }
  }

  await store.startup()
  await client.initRustCrypto({
    cryptoDatabasePrefix: `crypto-${configuration.deviceId}`,
    storageKey: Uint8Array.from(atob(configuration.storageKey), c => c.charCodeAt(0))
  })
  const crypto = client.getCrypto()!
  security = matrixSecurity(client, recoveryKeys, changed)
  const agentIdentity = agentIdentityCarrier(client)
  const ownerRecovery = ownerRecoveryCarrier(client)
  initializeMatrixDeviceIsolation(crypto, configuration.deviceIsolation, configuration.keySharing)
  registerMatrixCalls(client, configuration)
  await client.startClient({
    initialSyncLimit: 50,
    ...(lazyMembers ? { lazyLoadMembers: true } : {}),
    ...(configuration.threadSupport ? { threadSupport: true } : {}),
    ...(detachedPendingEvents ? { pendingEventOrdering: PendingEventOrdering.Detached } : {})
  })
  snapshot()

  const joinedRoom = (id: string) => joinedConversation(client, id)

  async function forgetRoom(id: string): Promise<AppBotDmHidden | null> {
    const room = client.getRoom(id)
    if (state !== 'ready' || !room || !['join', 'invite', 'leave', 'ban'].includes(room.getMyMembership())) {
      throw new Error('matrix_membership_required')
    }
    const bot = appBotDmMarker(room, client.getSafeUserId())
    if (bot && room.getMyMembership() === 'join' && !(await memberLoader.complete(room, { force: true }))) {
      throw new Error('matrix_app_bot_syncing')
    }
    const keep = Boolean(bot && appBotDmUsable(room, client.getSafeUserId(), bot.appId, bot.botUserId))
    if (keep) {
      await hideAppBotDm(client, room)
    } else {
      if (['join', 'invite'].includes(room.getMyMembership())) { await client.leave(id) }
      for (const draft of drafts.snapshot(true).records.filter(v => v.room_id === id)) {
        await drafts.change({ roomId: id, ...(draft.thread_root_id ? { threadRootId: draft.thread_root_id } : {}) }, '')
      }
      for (const tag of ['m.favourite', 'm.lowpriority']) {
        if (room.tags?.[tag]) { await client.deleteRoomTag(id, tag) }
      }
      await markMatrixRoomUnread(client, room, false, { acknowledge: false })
      await client.forget(id, true)
    }
    departedRoomIds.add(id)
    if (retainedSelectedMessages?.roomId === id) { retainedSelectedMessages = undefined }
    if (!stopped && roomId === id) { selectRoom(null) }
    if (keep) { roomProjection.markRoomDirty(id) } else { roomProjection.evictRoom(id) }
    snapshot()
    return keep && bot ? { outcome: 'hidden', appId: bot.appId } : null
  }

  function latestIncomingIdInRoom(targetRoom: Room, ignoredSet: ReadonlySet<string>, groupThreads: boolean): string | undefined {
    const liveEvents = targetRoom.getLiveTimeline().getEvents()
    for (let i = liveEvents.length - 1; i >= 0; i -= 1) {
      const projected = message(liveEvents[i]!, ignoredSet, targetRoom, groupThreads)
      if (projected && !projected.own && !projected.redacted) { return projected.id }
    }
    return undefined
  }

  async function assertBotApiReplyAllowed(targetRoom: Room, constraint: { botUserId: string; sourceEventId: string }): Promise<void> {
    if (targetRoom.hasEncryptionStateEvent() || !(await confirmedPlainRoom(client, targetRoom))) {
      throw new AppBotAudienceError(APP_BOT_AUDIENCE_CHANGED)
    }
    let members: AppBotAudienceMember[]
    try { members = await appBotCurrentMembers(client, targetRoom.roomId) } catch { throw new AppBotAudienceError(APP_BOT_AUDIENCE_UNKNOWN) }
    const own = configuration.userId
    if (!members.some(m => m.userId === own && m.membership === 'join') ||
        !members.some(m => m.userId === constraint.botUserId && m.membership === 'join') ||
        members.some(m => m.userId !== own && m.userId !== constraint.botUserId)) {
      throw new AppBotAudienceError(APP_BOT_AUDIENCE_CHANGED)
    }
    const source = targetRoom.findEventById(constraint.sourceEventId)
    if (!source || source.isEncrypted() || source.isRedacted() || source.isDecryptionFailure() ||
        source.getType() !== EventType.RoomMessage || source.getSender() !== constraint.botUserId) {
      throw new AppBotAudienceError(APP_BOT_AUDIENCE_CHANGED)
    }
    const wireRel = source.getWireContent()?.['m.relates_to'] as Record<string, unknown> | undefined
    const origRel = source.getOriginalContent()?.['m.relates_to'] as Record<string, unknown> | undefined
    const rel = (record(wireRel) ? wireRel : undefined) ?? (record(origRel) ? origRel : undefined)
    if (rel?.rel_type === 'm.thread') { throw new AppBotAudienceError(APP_BOT_AUDIENCE_CHANGED) }
    const parsed = parseMatrixBotApiEvent(source, client.getSafeUserId(), targetRoom)
    if (parsed.shown.replacementEncrypted || !parsed.botApi?.rich ||
        latestIncomingIdInRoom(targetRoom, new Set(client.getIgnoredUsers()), false) !== constraint.sourceEventId) {
      throw new AppBotAudienceError(APP_BOT_AUDIENCE_CHANGED)
    }
  }

  /** Fresh membership: this account and the pointer's bot, and nobody else now or ever before. */
  async function panelContextBot(appId: string, targetRoomId: string): Promise<string> {
    const pointed = () => officialAppBotDirectRoom(appId, client.getSafeUserId(), targetRoomId)
    const botUserId = pointed()

    if (!botUserId) {
      throw new AppBotAudienceError(APP_BOT_AUDIENCE_CHANGED)
    }

    const members = await appBotCurrentMembers(client, targetRoomId, true)
    const pair = [client.getSafeUserId(), botUserId]

    if (
      stopped || state !== 'ready' || pair[0] === pair[1] ||
      pointed() !== botUserId ||
      !pair.every(userId => members.some(member => member.userId === userId && member.membership === 'join')) ||
      members.some(member => !pair.includes(member.userId))
    ) {
      throw new AppBotAudienceError(APP_BOT_AUDIENCE_CHANGED)
    }

    return botUserId
  }

  /** Clear content for an encrypted event too: the key rides inside its payload. */
  function carriesPanelContext(event: MatrixEvent): boolean {
    return event.getOriginalContent()[APP_PANEL_CONTEXT_CONTENT_KEY] !== undefined
  }

  /**
   * A stored message that names an app page may be replayed only to the audience it was written for.
   * The payload stays exactly as first sent; a changed chat refuses it, and a failed read is the
   * network's failure, retried as one.
   */
  async function confirmPanelContextAudience(event: MatrixEvent): Promise<void> {
    const context = parseAppPanelContextContent(event.getOriginalContent()[APP_PANEL_CONTEXT_CONTENT_KEY])

    if (!context) {
      throw new AppBotAudienceError(APP_BOT_AUDIENCE_CHANGED)
    }

    await panelContextBot(context.app_id, event.getRoomId()!)
  }

  /**
   * Main's own snapshot, once this SDK agrees who is reading. Any doubt, a slow answer included,
   * sends the person's words alone: a hint never delays or refuses a message.
   */
  async function admittedPanelContext(
    targetRoomId: string,
    offered: { botUserId: string; content: AppPanelContextContent }
  ): Promise<AppPanelContextContent | undefined> {
    const context = parseAppPanelContextContent(offered.content)

    if (!context) {
      return undefined
    }

    let timer: ReturnType<typeof setTimeout> | undefined

    try {
      const bot = await Promise.race([
        panelContextBot(context.app_id, targetRoomId),
        new Promise<null>(resolve => {
          timer = setTimeout(() => resolve(null), PANEL_CONTEXT_ADMIT_MS)
        })
      ])

      return bot !== null && bot === offered.botUserId ? context : undefined
    } catch {
      return undefined
    } finally {
      clearTimeout(timer)
    }
  }

  async function assertAppBotDirectAudience(targetRoomId: string, directPerson: string): Promise<void> {
    let members: AppBotAudienceMember[]
    try { members = await appBotCurrentMembers(client, targetRoomId) } catch { throw new AppBotAudienceError(APP_BOT_AUDIENCE_UNKNOWN) }
    if (!appBotDirectSafe(members, configuration.userId, directPerson)) {
      throw new AppBotAudienceError(APP_BOT_AUDIENCE_CHANGED)
    }
  }

  async function appBotPlainRoom(id: string): Promise<boolean | undefined> {
    const room = client.getRoom(id)
    if (room) { return plainRoomAnswer(client, room) }
    try {
      await client.getStateEvent(id, EventType.RoomEncryption, '')
      return false
    } catch (error) {
      return errcodeOf(error) === 'M_NOT_FOUND'
        ? plainRoomAnswer(client, { roomId: id, hasEncryptionStateEvent: () => false })
        : false
    }
  }

  function joinableAgentRoom(room: Room, cmd: { ownerId: string; scope: 'assistant' | 'group' | 'app' }): boolean {
    if (room.hasEncryptionStateEvent()) { return true }
    if (cmd.scope === 'assistant') { return plainAgentRoom(room) }
    const self = client.getSafeUserId()
    const fromOwner = room.getMyMembership() === 'join' ||
      room.currentState.getStateEvents(EventType.RoomMember, self)?.getSender() === cmd.ownerId
    if (!fromOwner || !cmd.ownerId || cmd.ownerId === self) { return false }
    if (cmd.scope === 'group') { return room.getType() === undefined && !isMatrixPrivateChat(client, room) }
    const creation = room.currentState.getStateEvents(EventType.RoomCreate, '')
    const binding = creation ? appGroupBinding(creation.getContent(), creation.getSender()) : undefined
    return room.getType() === MATRIX_APP_GROUP_TYPE ? (binding?.owner === cmd.ownerId && binding.app === self) : room.getType() === undefined
  }

  function rememberDirect(userId: string, id: string) {
    directUpdates = directUpdates.then(async () => {
      if (stopped) { return }
      try { await rememberDirectConversation(client, userId, id, () => !stopped); conversationNotice = null }
      catch { conversationNotice = 'matrix_direct_mapping_pending' }
      roomProjection.markRoomDirty(id)
      snapshot()
    })
  }

  async function devices(userId: string): Promise<MatrixDevice[]> {
    const info = await crypto.getUserDeviceInfo([userId], true)
    const own = userId === configuration.userId
      ? new Map(((await client.getDevices().catch(() => null))?.devices ?? []).map(d => [d.device_id, d]))
      : undefined
    const result = await Promise.all(
      [...(info.get(userId)?.values() ?? [])].map(async device => {
        const listed = own?.get(device.deviceId)
        const name = (listed?.display_name ?? device.displayName)?.trim().slice(0, 120)
        const lastSeenAt = listed?.last_seen_ts
        return {
          userId,
          deviceId: device.deviceId,
          fingerprint: device.getFingerprint() ?? '',
          verified: Boolean((await crypto.getDeviceVerificationStatus(userId, device.deviceId))?.isVerified()),
          ...(name ? { name } : {}),
          ...(typeof lastSeenAt === 'number' && Number.isFinite(lastSeenAt) ? { lastSeenAt } : {})
        }
      })
    )
    if (userId === configuration.userId && !result.some(d => d.deviceId === configuration.deviceId)) {
      result.push({ userId, deviceId: configuration.deviceId, fingerprint: (await crypto.getOwnDeviceKeys()).ed25519, verified: true })
    }
    return result
  }

  async function leaveEmptyCreatedRoom(id: string): Promise<boolean> {
    try {
      const page = await client.createMessagesRequest(id, null, 50, Direction.Backward)
      const events: Array<{ type?: unknown; state_key?: unknown } | undefined> = Array.isArray(page?.chunk) ? page.chunk : []
      if (events.some(e => e?.type === EventType.RoomCreate) && events.every(e => typeof e?.state_key === 'string')) {
        await client.leave(id)
        return true
      }
    } catch { /* keep on doubt */ }
    return false
  }

  async function reconcileLateAssistantInvite(room: Room): Promise<void> {
    if (!isReady() || room.getMyMembership() !== 'invite') { return }
    const now = Date.now()
    for (const [agentId, pending] of lateAssistantReconciliations) {
      if (pending.expiresAt < now) { lateAssistantReconciliations.delete(agentId); continue }
      const creation = room.currentState.getStateEvents(EventType.RoomCreate, '')
      const members = room.currentState.getStateEvents(EventType.RoomMember)
      const ownerInvite = members.find(e => e.getStateKey() === configuration.userId)
      const agentMember = members.find(e => e.getStateKey() === agentId)
      if (creation?.getContent().type !== MATRIX_ASSISTANT_ROOM_TYPE || creation.getSender() !== agentId ||
          members.length !== 2 || ownerInvite?.getContent().membership !== 'invite' ||
          ownerInvite.getSender() !== agentId || agentMember?.getContent().membership !== 'join') {
        continue
      }
      lateAssistantReconciliations.delete(agentId)
      const adopted = await adoptAssistantRoomInvitation(client, { ownerId: configuration.userId, agentId, createdBy: 'agent' }, isReady)
      if (!adopted || adopted === pending.ownerRoomId) { continue }
      await leaveEmptyCreatedRoom(pending.ownerRoomId)
      rememberDirect(agentId, adopted)
      if (isReady() && roomId === pending.ownerRoomId && selectionRevision === pending.selectionRevision) {
        selectRoom(adopted)
        snapshot()
      }
    }
  }

  // Standard m.direct + room tag/marker AppBot DM resolution (replaces bespoke multi-round-trip labyrinth).
  async function selectAppBotDirectRoom(id: string, revision: number) {
    if (stopped || selectionRevision !== revision) { return }
    if (!client.getRoom(id)) {
      const wait = waitForRoom({
        has: v => Boolean(client.getRoom(v)),
        watch: listener => {
          const onRoom = (r: Room) => listener(r.roomId)
          client.on(ClientEvent.Room, onRoom)
          return () => { client.off(ClientEvent.Room, onRoom) }
        }
      }, id)
      appBotRoomWaits.add(wait.cancel)
      const arrived = await wait.arrived.finally(() => appBotRoomWaits.delete(wait.cancel))
      if (stopped) { throw new Error('matrix_sdk_stopped') }
      if (selectionRevision !== revision) { return }
      if (!arrived) { throw new Error('matrix_app_bot_syncing') }
    }
    selectRoom(id)
    snapshot()
  }

  async function repairAppBotDirectPointer(pointerType: `io.atum.app_bot.dm.${string}`, botUserId: string, id: string): Promise<boolean> {
    try {
      await client.setAccountData(pointerType, { v: 1, room_id: id, bot_user_id: botUserId })
      return true
    } catch {
      return false
    }
  }

  async function markAppBotRoomMoved(id: string, appId: string, botUserId: string, movedAt: number) {
    const content = { v: 1, app_id: appId, bot_user_id: botUserId, moved_at: movedAt }
    await client.setRoomAccountData(id, 'io.atum.app_bot.legacy_moved' as never, content as never)
    client.getRoom(id)?.addAccountData([new MatrixEvent({ type: 'io.atum.app_bot.legacy_moved', content })])
    roomProjection.markRoomDirty(id)
  }

  async function plainAppBotDmCandidates(appId: string, botUserId: string, pointedId: string | undefined) {
    const ownerId = client.getSafeUserId()
    const ids = new Set<string>()
    for (const room of client.getRooms()) {
      const marker = appBotDmMarker(room, ownerId)
      if (marker?.appId === appId && marker.botUserId === botUserId) { ids.add(room.roomId) }
    }
    if (pointedId) { ids.add(pointedId) }
    const direct = client.getAccountData(EventType.Direct)?.getContent<Record<string, unknown>>()?.[botUserId]
    for (const id of Array.isArray(direct) ? direct : []) {
      if (typeof id === 'string' && id.startsWith('!') && id.length <= 1024) { ids.add(id) }
    }
    const created = createdAppBotDms.get(appId)
    const pending = created?.botUserId === botUserId && !restoredAppBotDms.has(appId) && !client.getRoom(created.roomId) ? created.roomId : undefined
    if (pending) { ids.add(pending) }

    return Promise.all([...ids].map(async id => {
      if (id === pending) {
        return { roomId: id, membership: 'join' as const, usable: true, invitedByBot: false, encrypted: false, lastMessageAt: 0, lastActiveAt: Date.now() }
      }
      const candidate = appBotDmCandidate(client, id, appId, botUserId)
      const room = candidate.membership === 'join' && !candidate.encrypted ? client.getRoom(candidate.roomId) : null
      return room && (await plainRoomAnswer(client, room)) === false ? { ...candidate, encrypted: true } : candidate
    }))
  }

  /** The bot's new plain one-to-one chat: `is_direct`, the bot invited, this account's marker in
   * its initial state. Nothing is selected and no pointer is written. The room is the bot's in the
   * roster from here on: sync can bring it before `createRoom` answers, and long before the pointer. */
  async function createAppBotRoom(appId: string, botUserId: string) {
    const marker = { appId, botUserId }
    const making = globalThis.crypto.randomUUID()
    makingAppBotRooms.set(making, marker)

    try {
      const room = await createConversation(client, {
        name: '',
        direct: true,
        botDmCreateId: making,
        invite: [botUserId],
        initialState: [{ type: APP_BOT_DM_MARKER, state_key: '', content: { v: 1, app_id: appId, bot_user_id: botUserId } }]
      })

      madeAppBotRooms.set(room.room_id, marker)

      return room
    } finally {
      makingAppBotRooms.delete(making)
      changed()
    }
  }

  /** The room the account's pointer names on the server right now, never this device's sync cache
   * (which lags a write another device, or this one, made a moment ago). `undefined` when it names
   * none; throws when the server cannot say. */
  async function serverAppBotPointerRoom(
    pointerType: `io.atum.app_bot.dm.${string}`,
    botUserId: string
  ): Promise<string | undefined> {
    try {
      const pointer = await client.http.authedRequest<Record<string, unknown>>(
        Method.Get,
        `/user/${encodeURIComponent(client.getSafeUserId())}/account_data/${encodeURIComponent(pointerType)}`
      )

      return pointer?.v === 1 &&
        pointer.bot_user_id === botUserId &&
        typeof pointer.room_id === 'string' &&
        pointer.room_id.startsWith('!') &&
        pointer.room_id.length <= 1024
        ? pointer.room_id
        : undefined
    } catch (error) {
      if ((error as { errcode?: unknown } | null)?.errcode === 'M_NOT_FOUND') {
        return undefined
      }

      throw error
    }
  }

  /**
   * The bot's chat as the server's pointer names it right now, when that room works as the bot's
   * plain chat: one another of this person's Macs made while this one was choosing (each Mac
   * writes the pointer right after making the room). Read from the server, never the sync cache
   * (which lags another Mac's write); the room too when this device has not synced it yet. Any
   * failure is "none", and the open goes on as chosen.
   */
  async function serverAppBotDm(
    pointerType: `io.atum.app_bot.dm.${string}`,
    appId: string,
    botUserId: string
  ): Promise<string | undefined> {
    const ownerId = client.getSafeUserId()

    try {
      const id = await serverAppBotPointerRoom(pointerType, botUserId)

      if (!id || stopped) {
        return undefined
      }

      const synced = client.getRoom(id)

      // A room this device holds is plain only when the crypto store agrees (`confirmedPlainRoom`):
      // an encrypted chat made before 0.20 whose encryption state has not synced is never reused.
      if (synced?.getMyMembership() === 'join') {
        return appBotDmUsable(synced, ownerId, appId, botUserId) && (await confirmedPlainRoom(client, synced))
          ? id
          : undefined
      }

      if (!(await client.getJoinedRooms()).joined_rooms.includes(id)) {
        return undefined
      }

      return (await serverAppBotRoomWorks(id, appId, botUserId)) ? id : undefined
    } catch {
      return undefined
    }
  }

  /** Whether a room the account is in works as the bot's plain chat, from the room's own state on
   * the server: this account's marker for this bot, no encryption, the bot in it and nobody else but
   * the account. Throws when the server cannot say. */
  async function serverAppBotRoomWorks(id: string, appId: string, botUserId: string): Promise<boolean> {
    const ownerId = client.getSafeUserId()
    const state = await client.roomState(id)
    const marker = state.find(event => event.type === APP_BOT_DM_MARKER && event.state_key === '')

    const present = state.filter(
      event =>
        event.type === EventType.RoomMember && ['join', 'invite'].includes(String(event.content?.membership ?? ''))
    )

    return (
      marker?.sender === ownerId &&
      marker.content?.v === 1 &&
      marker.content.app_id === appId &&
      marker.content.bot_user_id === botUserId &&
      !state.some(event => event.type === EventType.RoomEncryption) &&
      present.some(event => event.state_key === botUserId) &&
      present.every(event => event.state_key === ownerId || event.state_key === botUserId)
    )
  }

  /**
   * The chat the account already has with the bot that this device's store does not hold yet: a room
   * this device made before a restart and never saw arrive (the record), or any room the server shows the
   * account is in that carries its marker for this bot. Asked before a second chat is made, because
   * the store only knows what sync has brought: `createRoom` answers before sync does, and when the
   * pointer write failed too, nothing else names the room after a restart. Read from the server's
   * list of rooms the account is in (never the sync cache), only the rooms the store lacks, a bounded
   * few (`APP_BOT_UNSYNCED_PROBES`), the record's room and the `m.direct` ones first.
   *
   * Throws `matrix_app_bot_syncing` when the server cannot say: a chat made on a guess cannot be taken
   * back, and the retry asks again. A room the server refuses to show is not the bot's chat.
   */
  async function unsyncedAppBotDm(appId: string, botUserId: string): Promise<string | undefined> {
    let joined: string[]

    try {
      joined = (await client.getJoinedRooms()).joined_rooms
    } catch {
      throw new Error('matrix_app_bot_syncing')
    }

    if (stopped) {
      throw new Error('matrix_sdk_stopped')
    }

    const kept = createdAppBotDms.get(appId)
    const restored = kept?.botUserId === botUserId && restoredAppBotDms.has(appId) ? kept.roomId : undefined
    const direct = client.getAccountData(EventType.Direct)?.getContent<Record<string, unknown>>()?.[botUserId]
    const likely = new Set<unknown>([restored, ...(Array.isArray(direct) ? direct : [])])
    const unsynced = joined.filter(id => !client.getRoom(id))

    const order = [...unsynced.filter(id => likely.has(id)), ...unsynced.filter(id => !likely.has(id))].slice(
      0,
      APP_BOT_UNSYNCED_PROBES
    )

    for (const id of order) {
      let works: boolean

      try {
        works = await serverAppBotRoomWorks(id, appId, botUserId)
      } catch (error) {
        const errcode = (error as { errcode?: unknown } | null)?.errcode

        if (errcode === 'M_FORBIDDEN' || errcode === 'M_NOT_FOUND') {
          continue
        }

        throw new Error('matrix_app_bot_syncing')
      }

      if (stopped) {
        throw new Error('matrix_sdk_stopped')
      }

      if (works) {
        // Confirmed by the server: from here it is this run's own pending room.
        if (id === restored) {
          restoredAppBotDms.delete(appId)
        }

        return id
      }
    }

    // What a previous run made is not among the rooms the account is in (or no longer works as the
    // bot's chat): nothing is waiting for it any more, unless a newer chat has replaced it meanwhile.
    if (restored && createdAppBotDms.get(appId)?.roomId === restored) {
      forgetCreatedAppBotDm(appId)
    }

    return undefined
  }

  /** Open the bot's one chat (app-bot-dm.ts `chooseAppBotDm`): reuse, recover or rejoin a room
   * the person has with it, and make a new one only when none can be used.
   *
   * Two Macs opening the bot at once must not leave two chats: before making a room, just before
   * writing the pointer to one it made, and again right after that write, the server's pointer is
   * read (`serverAppBotDm`). A working room another Mac made meanwhile is opened instead, and the
   * room this Mac made in the same moment is left while it is still empty
   * (`leaveEmptyCreatedRoom`), so both end in the same chat. A room with messages is never left. */
  async function performOpenAppBotDm(appId: string, botUserId: string): Promise<AppBotDmOpened> {
    const pointerType: `io.atum.app_bot.dm.${string}` = `io.atum.app_bot.dm.${appId}`
    const revision = selectionRevision
    const pointedId = appBotDmPointer(client, appId, botUserId)

    const candidates = await plainAppBotDmCandidates(appId, botUserId, pointedId)
    let choice = chooseAppBotDm(pointedId, candidates)
    // The server's pointer already names the room opened: nothing to write.
    let serverPointed = false
    // This Mac made the room opened, and points the account at it.
    let made = false
    // The server shows a chat this device's store lacks (`unsyncedAppBotDm`): opened, its pointer written.
    let unsynced = false
    let id: string

    if (choice.action === 'create') {
      const made = await serverAppBotDm(pointerType, appId, botUserId)

      if (made) {
        choice = { action: 'open', roomId: made, outcome: 'recovered', reason: 'pointer' }
        serverPointed = true
      }
    }

    if (choice.action === 'create') {
      // Before a second chat: one the store does not hold yet (made here before a restart, or by a
      // client whose room has not synced) is the person's chat, and opens when sync brings it.
      const found = await unsyncedAppBotDm(appId, botUserId)

      if (found) {
        choice = { action: 'open', roomId: found, outcome: 'recovered', reason: 'pointer_missing' }
        unsynced = true
      }
    }

    if (choice.action === 'create') {
      if (choice.retire) {
        // Moving out of an encrypted chat (before 0.20): mark it moved first, while the
        // pointer may still name it. The note is display only, so a failed write does not stop
        // the move; the next open finds the plain room and reuses it.
        await markAppBotRoomMoved(choice.retire, appId, botUserId, Date.now()).catch(() => {})
      }

      const room = await createAppBotRoom(appId, botUserId)
      const raced = await serverAppBotDm(pointerType, appId, botUserId)

      if (raced && raced !== room.room_id) {
        // Another Mac made the bot's chat in the same moment and its pointer landed first: use
        // that one, and leave the room made here while it is empty so only one chat remains.
        await leaveEmptyCreatedRoom(room.room_id)
        id = raced
        serverPointed = true
      } else {
        // Remember the committed room before either optional m.direct metadata or the canonical
        // pointer can fail. A retry in this SDK session opens this exact room.
        rememberCreatedAppBotDm(appId, { botUserId, roomId: room.room_id })
        id = room.room_id
        made = true
      }
    } else {
      if (choice.action === 'join') {
        await client.joinRoom(choice.roomId)
      }

      id = choice.roomId
    }

    let pointer: AppBotDmPointer = 'kept'

    if (pointedId !== id) {
      if (!serverPointed) {
        pointer = (await repairAppBotDirectPointer(pointerType, botUserId, id)) ? 'written' : 'write_failed'
      }

      // Read back: another Mac that made its room in the same moment may have written its pointer
      // just after this one. The last write names the chat both open; the room made here is left
      // while it is empty, and kept (never left) once anyone has written in it.
      const winner = made ? await serverAppBotDm(pointerType, appId, botUserId) : undefined

      if (winner && winner !== id) {
        await leaveEmptyCreatedRoom(id)

        if (createdAppBotDms.get(appId)?.roomId === id) {
          forgetCreatedAppBotDm(appId)
        }

        id = winner
        pointer = 'kept'
      }

      rememberDirect(botUserId, id)
    }

    // Delete chat kept this room out of sight; opening the bot shows the same room again. A
    // failed write leaves it flagged (main logs `shown=failed`), and the room still opens.
    const shown: AppBotDmShown = await showAppBotDm(client, id).then(
      showed => (showed ? 'shown' : 'none'),
      () => 'failed'
    )

    await selectAppBotDirectRoom(id, revision)

    return {
      roomId: id,
      outcome: choice.outcome,
      reason: choice.reason,
      // Plain chats only: an encrypted one made before 0.20 is no longer opened as the bot's chat.
      joined:
        candidates.filter(candidate => candidate.usable && !candidate.encrypted).length +
        (choice.action === 'open' && !serverPointed && !unsynced ? 0 : 1),
      left: candidates.filter(candidate => candidate.membership === 'gone').length,
      pointer,
      shown
    }
  }

  function openAppBotDm(appId: string, botUserId: string): Promise<AppBotDmOpened> {
    const key = `${appId}\0${botUserId}`
    const pending = openingAppBotDms.get(key)
    if (pending) { return pending }
    const opening = performOpenAppBotDm(appId, botUserId)
    openingAppBotDms.set(key, opening)
    const clear = () => { if (openingAppBotDms.get(key) === opening) { openingAppBotDms.delete(key) } }
    void opening.then(clear, clear)
    return opening
  }

  async function findAppBotDm(appId: string, botUserId: string): Promise<AppBotDmFound> {
    const selection = selectionRevision
    const pointedId = appBotDmPointer(client, appId, botUserId)
    const choice = chooseAppBotDm(pointedId, await plainAppBotDmCandidates(appId, botUserId, pointedId))

    // Where this device's store has none: a chat it lacks (made here before a restart) is the one to
    // offer, not nothing. An invitation back is not offered.
    const roomId =
      choice.action === 'open'
        ? choice.roomId
        : choice.action === 'create'
          ? await unsyncedAppBotDm(appId, botUserId)
          : undefined

    return { roomId: roomId && isCanonicalMatrixRoomId(roomId) ? roomId : null, selection }
  }

  async function makeAppBotDm(appId: string, botUserId: string): Promise<AppBotDmMade> {
    const pointedId = appBotDmPointer(client, appId, botUserId)
    const choice = chooseAppBotDm(pointedId, await plainAppBotDmCandidates(appId, botUserId, pointedId))
    const retire = choice.action === 'create' ? choice.retire : undefined
    if (retire) { await markAppBotRoomMoved(retire, appId, botUserId, Date.now()).catch(() => {}) }
    const room = await createAppBotRoom(appId, botUserId)
    if (!isCanonicalMatrixRoomId(room.room_id)) { throw new Error('matrix_app_bot_dm_invalid') }
    rememberCreatedAppBotDm(appId, { botUserId, roomId: room.room_id })
    return { roomId: room.room_id, moved: retire !== undefined }
  }

  const appBotRoomRefusal = (error: unknown) =>
    new Error(['M_FORBIDDEN', 'M_NOT_FOUND'].includes(String(errcodeOf(error))) ? 'matrix_app_bot_dm_invalid' : 'matrix_app_bot_resting')

  async function openAppBotRoom(appId: string, botUserId: string, id: string, sel: number | undefined): Promise<AppBotDmOpened> {
    const revision = sel ?? selectionRevision
    const ownerId = client.getSafeUserId()
    const pointerType: `io.atum.app_bot.dm.${string}` = `io.atum.app_bot.dm.${appId}`
    const pointedId = appBotDmPointer(client, appId, botUserId)
    const roomState = await client.roomState(id).catch((err: unknown) => { throw appBotRoomRefusal(err) })
    if (stopped) { throw new Error('matrix_sdk_stopped') }
    if (roomState.some(e => e.type === EventType.RoomEncryption)) { throw new Error('matrix_app_bot_dm_encrypted') }
    const present = roomState.filter(e => e.type === EventType.RoomMember && ['join', 'invite'].includes(String(e.content?.membership ?? '')))
    if (!present.some(e => e.state_key === ownerId && e.content?.membership === 'join') ||
        !present.some(e => e.state_key === botUserId) ||
        !present.every(e => e.state_key === ownerId || e.state_key === botUserId)) {
      throw new Error('matrix_app_bot_dm_invalid')
    }
    const marker = roomState.find(e => e.type === APP_BOT_DM_MARKER && e.state_key === '')
    if ((marker?.content?.app_id !== undefined && marker.content.app_id !== appId) ||
        (marker?.content?.bot_user_id !== undefined && marker.content.bot_user_id !== botUserId)) {
      throw new Error('matrix_app_bot_dm_invalid')
    }
    if (!(marker?.sender === ownerId && marker.content?.v === 1 && marker.content.app_id === appId && marker.content.bot_user_id === botUserId)) {
      const content = { v: 1, app_id: appId, bot_user_id: botUserId }
      await client.sendStateEvent(id, APP_BOT_DM_MARKER as never, content as never, '').catch((err: unknown) => { throw appBotRoomRefusal(err) })
      client.getRoom(id)?.currentState.setStateEvents([new MatrixEvent({ type: APP_BOT_DM_MARKER, state_key: '', room_id: id, sender: ownerId, content })])
    }
    let pointer: AppBotDmPointer = 'kept'
    if (pointedId !== id) {
      pointer = (await repairAppBotDirectPointer(pointerType, botUserId, id)) ? 'written' : 'write_failed'
      rememberDirect(botUserId, id)
    }
    const shown: AppBotDmShown = await showAppBotDm(client, id).then(s => (s ? 'shown' : 'none'), () => 'failed')
    const candidates = await plainAppBotDmCandidates(appId, botUserId, pointedId)
    await selectAppBotDirectRoom(id, revision)
    return {
      roomId: id,
      outcome: pointedId === id ? 'reused' : createdAppBotDms.get(appId)?.roomId === id ? 'created' : 'recovered',
      reason: 'canonical',
      joined: candidates.filter(c => c.usable && !c.encrypted).length + (candidates.some(c => c.roomId === id && c.usable && !c.encrypted) ? 0 : 1),
      left: candidates.filter(c => c.membership === 'gone').length,
      pointer,
      shown
    }
  }

  async function leaveAppBotDm(appId: string, botUserId: string, id: string): Promise<AppBotDmLeft> {
    const pointerType: `io.atum.app_bot.dm.${string}` = `io.atum.app_bot.dm.${appId}`
    const pointed = await serverAppBotPointerRoom(pointerType, botUserId).then(room => room === id, () => true)
    const left = pointed ? false : await leaveEmptyCreatedRoom(id)

    if (createdAppBotDms.get(appId)?.roomId === id) {
      forgetCreatedAppBotDm(appId)
    }

    return { left }
  }

  function officialAppBotDirectRoom(appId: string, userId: string, candidateId: string): string | null {
    if (!APP_UUID.test(appId) || userId !== client.getSafeUserId()) { return null }
    const pointer = client.getAccountData(`io.atum.app_bot.dm.${appId}`)?.getContent<Record<string, unknown>>()
    const botUserId = typeof pointer?.bot_user_id === 'string' ? pointer.bot_user_id : undefined
    const room = client.getRoom(candidateId)
    return botUserId && appBotDmPointer(client, appId, botUserId) === candidateId && room && appBotDmUsable(room, userId, appId, botUserId)
      ? botUserId
      : null
  }

  const preSendGuard = async (targetRoomId: string) => {
    if (client.getRoom(targetRoomId)?.getType() === MATRIX_NOTES_SELF_ROOM_TYPE) { notesSelfAssertSend(targetRoomId) }
    await requireMatrixRoomPeerTrust(client, targetRoomId, configuration.deviceIsolation, isReady)
    await founderChat.beforeSend(targetRoomId)
  }

  async function recoverFailedSend(
    room: Room,
    event: MatrixEvent | undefined,
    txnId: string | undefined,
    operation: MatrixSendDiagnosticOperation,
    phase: MatrixSendDiagnosticPhase,
    startedAt: number,
    error: unknown,
    allowPendingSurface: boolean,
    allowUnblock = true
  ): Promise<string> {
    let sendFailure: unknown = error
    if (allowUnblock && isBlockedByUnsentError(sendFailure) && event && event.status === EventStatus.NOT_SENT &&
        room.getPendingEvent(event.getId() ?? '') && isReady()) {
      try {
        if (carriesPanelContext(event)) {
          await confirmPanelContextAudience(event)
        }
        sendRetryState.delete(event)
        const unblocked = await client.resendEvent(event, room)
        reconcileDeliveredPendingEvent(room, event, unblocked.event_id)
        emitSendDiagnostic({ roomId: room.roomId, operation, phase: 'scheduler', outcome: 'recovered_unblocked', error: sendFailure, event, attempts: (sendRetryState.get(event)?.attempts ?? 0) + 1, startedAt })
        snapshot()
        return unblocked.event_id
      } catch (retryError) {
        sendFailure = retryError
      }
    }
    const delivered = txnId ? findDeliveredEventForTxn(room, txnId, client.getSafeUserId()) : undefined
    if (delivered?.getId()?.startsWith('$')) {
      if (event) { reconcileDeliveredPendingEvent(room, event, delivered.getId()!) }
      emitSendDiagnostic({ roomId: room.roomId, operation, phase, outcome: 'recovered_already_delivered', error: sendFailure, event: delivered, startedAt })
      snapshot()
      return delivered.getId()!
    }
    if (allowPendingSurface && event && event.status === EventStatus.NOT_SENT && room.getPendingEvent(event.getId() ?? '')) {
      emitSendDiagnostic({ roomId: room.roomId, operation, phase: 'http', outcome: 'failed_pending', error: sendFailure, event, code: 'matrix_send_failed_pending', startedAt })
      snapshot()
      throw new MatrixSdkSendError('matrix_send_failed_pending', { cause: sendFailure })
    }
    emitSendDiagnostic({ roomId: room.roomId, operation, phase: 'http', outcome: 'failed_terminal', error: sendFailure, event, code: matrixSdkErrorCode(sendFailure), startedAt })
    throw sendFailure
  }

  async function scanRoomBackwards(
    targetRoomId: string,
    pageCap: number,
    stopBeforeTs: number,
    invalidError: string,
    onEvent: (raw: Partial<IEvent>, event: MatrixEvent, eventId: string, ts: number) => void
  ): Promise<boolean> {
    const tokens = new Set<string>()
    let from: string | null = null
    let complete = false
    for (let page = 0; page < pageCap && !complete; page++) {
      const batch = await client.createMessagesRequest(targetRoomId, from, 100, Direction.Backward)
      if (!Array.isArray(batch.chunk) || batch.chunk.length > 100) { throw new Error(invalidError) }
      let oldest = Number.POSITIVE_INFINITY
      for (const raw of batch.chunk) {
        const ev = new MatrixEvent(raw)
        const ts = ev.getTs()
        const eventId = ev.getId()
        if (Number.isFinite(ts)) { oldest = Math.min(oldest, ts) }
        if (eventId?.startsWith('$') && Number.isFinite(ts)) { onEvent(raw, ev, eventId, ts) }
      }
      if (!batch.end || (Number.isFinite(oldest) && oldest < stopBeforeTs)) { complete = true }
      else if (tokens.has(batch.end)) { break }
      else { tokens.add(batch.end); from = batch.end }
    }
    return complete
  }

  const requireAppBotMode = () => { if (!appBotMode) { throw new Error('matrix_app_bot_mode_required') } }

  async function command(cmd: MatrixSdkCommand): Promise<unknown> {
    const attachmentUploadDeadline =
      cmd.kind === 'attach' || cmd.kind === 'forward' || (cmd.kind === 'appBotApiSend' && cmd.photo)
        ? Date.now() + MATRIX_ATTACHMENT_UPLOAD_TIMEOUT_MS
        : 0

    if (stopped) { throw new Error('matrix_sdk_stopped') }

    switch (cmd.kind) {
      case 'companyPrivateCosNotificationRooms': {
        const next = matrixCompanyPrivateCosNotificationRoomIds(cmd.roomIds)
        if (!next) { throw new Error('matrix_company_private_cos_notifications_invalid') }
        privateCosNotificationRoomIds = next
        return null
      }
      case 'publishGoogleFence': return publishGoogleFence(cmd.identity)
      case 'starterSeen': await starter.acknowledge(cmd.identity); snapshot(); return null
      case 'firstRunAnswered': await firstRun.answer(cmd.identity, cmd.answer, cmd.welcome); snapshot(); return null
      case 'firstRunWelcome': await firstRun.settle(cmd.identity, cmd.state); snapshot(); return null
      case 'founderChat': return founderChat.apply(cmd)
      case 'profileRead':
      case 'profileOpen':
      case 'profileUpload':
      case 'profileCommit':
      case 'profileName':
      case 'profileSyncName':
      case 'profileDiscard':
        if (state !== 'ready' && cmd.kind !== 'profileDiscard') { throw new Error('matrix_profile_unavailable') }
        return profile.command(cmd)
      case 'setOwnPresence': return presence.setAvailability(cmd.presence)
      case 'setStatus': return presence.setStatus(cmd.status)
      case 'memberAvatar': requireReady('matrix_member_avatar_unavailable'); return memberAvatars.read(cmd.roomId, cmd.userId)
      case 'linkPreview': return state === 'ready' ? linkPreviews.read(cmd.roomId, cmd.eventId, cmd.catalogBotUserIds) : null
      case 'companyAvatarUpload': requireReady('matrix_company_avatar_unavailable'); return memberAvatars.uploadCompany(cmd.photo)
      case 'companyAvatarRead': requireReady('matrix_company_avatar_unavailable'); return memberAvatars.readCompanyRoom(cmd.roomId)
      case 'displayPreference': requireReady('matrix_display_preference_unavailable'); await displayPreferences.change(cmd); return null
      case 'setInvitePrivacy': await invitePrivacy.set(cmd); return null
      case 'notificationPolicy': await notificationPolicy.change(cmd); return null
      case 'checkInsChange': await checkIns.change(cmd); return null
      case 'checkInsFeedback': await checkIns.feedback(cmd); return null
      case 'agentIdentityToDeviceSend':
      case 'agentIdentityToDeviceRead': return agentIdentity.command(cmd)
      case 'agentRecoveryGenerate': return agentIdentity.generateRecoveryKey()
      case 'awarenessPrepareControls': return (await import('./awareness-controls')).prepareAwarenessControls(client, isReady)
      case 'awarenessControl': return (await import('./awareness-controls')).sendAwarenessControl(client, cmd.control, isReady)
      case 'awarenessRooms': return (await import('./awareness-controls')).readAwarenessRooms(client, isReady)
      case 'awarenessRoomChange': return (await import('./awareness-controls')).changeAwarenessRoom(client, cmd.roomId, cmd.action, isReady)
      case 'deviceIsolation':
      case 'peerIdentity': throw new Error('matrix_command_invalid')
      case 'agentVerificationStart':
      case 'peerIdentityRead':
      case 'peerIdentityStart':
      case 'peerIdentityContinue':
      case 'securityStatus':
      case 'ownerReaderCrossSignDevice':
      case 'ownerReaderVerificationPrepare':
      case 'ownerReaderVerificationRead':
      case 'ownerReaderVerificationRespond':
      case 'agentIdentityStatus':
      case 'agentIdentityCreate':
      case 'agentIdentityRestore':
      case 'agentRecoveryKey':
      case 'ownerRecovery':
      case 'ownerRecoverySetup':
      case 'ownerStatus':
      case 'recoveryCheck':
      case 'ownerRestore':
      case 'agentTrustStatus':
      case 'approvalRequest':
      case 'ownDevices':
      case 'approvalMarker':
      case 'approveOwnDevice':
      case 'nameOwnDevice':
        return security!.nativeCommand(cmd)
      case 'ownerRecoveryToDeviceSend':
      case 'ownerRecoveryToDeviceRead':
      case 'ownerRecoveryChannelOpen':
      case 'ownerRecoveryDrops':
        return ownerRecovery.command(cmd)
      case 'verificationStart':
      case 'verificationRespond':
      case 'recoveryCreateKey':
      case 'recoverySetUp':
      case 'recoveryDiscard':
      case 'recoveryRestore':
        return security!.command(cmd)
      case 'watchInvocations':
        for (const id of cmd.watch ? (cmd.watch.roomIds?.length ? cmd.watch.roomIds : [cmd.watch.roomId]) : []) { joinedRoom(id) }
        listener.set(cmd.watch)
        return null
      case 'scanInvocations': joinedRoom(cmd.watch.roomId); return scanMatrixInvocations(client, cmd.watch)
      case 'watchAgentTasks': agentTasks.set(cmd.watch); return null
      case 'scanAgentTasks': return scanAgentTasks(client, cmd.watch, isReady)
      case 'reconcileAgentTaskCoordinators': return reconcileAgentTaskCoordinators(client, cmd, isReady)
      case 'listAgentTasks': return queryAgentTaskRooms(client, cmd, isReady)
      case 'readAgentTaskRoom': return readAgentTaskRoom(client, cmd, isReady)
      case 'createAgentTask': return createAgentTaskRoom(client, cmd, isReady)
      case 'sendAgentTask': return sendAgentTaskEvent(client, cmd, isReady)
      case 'readGroupRoom': return readGroupRoom(client, cmd, () => !stopped)
      case 'ownerGroupPolicy': return roomPolicy.settings(cmd)
      case 'readRoomPolicy': return roomPolicy.read(cmd)
      case 'readGroupSettled': return readGroupSettled(client, cmd, isReady)
      case 'writeRoomUsage': return roomPolicy.usage(cmd)
      case 'inviteAgent':
        requireReady('matrix_offline')
        await inviteAgentToGroup(client, cmd, isReady)
        roomProjection.markRoomDirty(cmd.roomId)
        snapshot()
        return null
      case 'joinAgentRoom': {
        const deadline = Date.now() + 15_000
        while (!stopped && !client.getRoom(cmd.roomId) && Date.now() < deadline) {
          await new Promise(resolve => setTimeout(resolve, 100))
        }
        const room = client.getRoom(cmd.roomId)
        if (stopped || !room || !['invite', 'join'].includes(room.getMyMembership()) || !joinableAgentRoom(room, cmd)) {
          throw new Error('matrix_encrypted_invite_required')
        }
        if (room.getMyMembership() === 'invite') { await client.joinRoom(cmd.roomId) }
        return null
      }
      case 'ensureAssistantConversation': {
        if (!isReady() || cmd.ownerId === configuration.userId || !MATRIX_USER_ID_RE.test(cmd.ownerId) || cmd.ownerId.length > 1024) {
          throw new Error('matrix_agent_conversation_invalid')
        }
        const existing = await findAssistantRoom(client, { ownerId: cmd.ownerId, agentId: configuration.userId, allowOwnerInviteByAgent: true }, isReady)
        if (existing) { return existing }
        const invited = AGENT_ONE_CONVERSATION
          ? await adoptAssistantRoomInvitation(client, { ownerId: cmd.ownerId, agentId: configuration.userId, createdBy: 'owner' }, isReady)
          : null
        if (invited) { rememberDirect(cmd.ownerId, invited); return invited }
        const room = await createConversation(client, { name: '', invite: [cmd.ownerId], direct: true, ownerAdmin: cmd.ownerId }, true)
        rememberDirect(cmd.ownerId, room.room_id)
        return room.room_id
      }
      case 'readAssistantRoom': return readAssistantRoom(client, cmd, () => !stopped)
      case 'readConversationMarker': return readConversationMarker(client, cmd, () => !stopped)
      case 'readConversationCandidates': return readConversationCandidates(client, cmd, () => !stopped)
      case 'writeConversationMarker': return writeConversationMarker(client, cmd, () => !stopped)
      case 'conversationAppVersions': return conversationAppVersions(client, cmd, () => !stopped)
      case 'createCompanyChannelRoom': return createCompanyChannelRoom(client, cmd, isReady)
      case 'findCompanyChannelRoom': return findCompanyChannelRoom(client, cmd, isReady)
      case 'reconcileCompanyChannelRoom': return reconcileCompanyChannelRoom(client, cmd, isReady)
      case 'readCompanyChannelRoom': return readCompanyChannelRoom(client, cmd, isReady)
      case 'createCompanyRoomTarget': return createCompanyRoomTarget(client, cmd, isReady)
      case 'createCompanyPrivateCosRoom': return createCompanyPrivateCosRoom(client, cmd.plan, isReady)
      case 'finishCompanyPrivateCosRoom': return finishCompanyPrivateCosRoom(client, cmd.plan, cmd.roomId, isReady)
      case 'findCompanyPrivateCosRoom': return findCompanyPrivateCosRoom(client, cmd.plan, isReady)
      case 'findCompanyRoomTarget': return findCompanyRoomTarget(client, cmd, isReady)
      case 'reconcileCompanyRoomTarget': return reconcileCompanyRoomTarget(client, cmd, isReady)
      case 'readCompanyRoomTarget': return readCompanyRoomTarget(client, cmd, isReady)
      case 'reportCompanyChannelDiscovery': return discoveryReport(client)
      case 'createCompanyProjectRoom': return createCompanyProjectRoom(client, cmd, isReady)
      case 'findCompanyProjectRoom': return findCompanyProjectRoom(client, cmd, isReady)
      case 'reconcileCompanyProjectRoom': return reconcileCompanyProjectRoom(client, cmd, isReady)
      case 'readCompanyProjectRoom': return readCompanyProjectRoom(client, cmd, isReady)
      case 'joinCompanyProjectRoom': return joinCompanyProjectRoom(client, cmd, isReady)
      case 'rotateCompanyProjectSession': return rotateCompanyProjectSession(client, cmd, isReady)
      case 'findAssistantRoom': return findAssistantRoom(client, cmd, () => !stopped)
      case 'readAppRoom': return readAppRoom(client, cmd, () => !stopped)
      case 'inviteHuman':
        requireReady('matrix_offline')
        await requireHumanInvitation(client, cmd, isReady)
        return changeConversationMembership(client, { ...cmd, kind: 'invite' })
      case 'readInvocation': return readMatrixInvocation(client, cmd)
      case 'readReplyQuote': return readMatrixReplyQuote(client, cmd)
      case 'readContinuity': return readMatrixContinuity(client, cmd)
      case 'readResult': return readMatrixResult(client, cmd)
      case 'publishResult': return publishMatrixResult(client, cmd, configuration.deviceIsolation)
      case 'prepareResult': return prepareMatrixResult(client, cmd, configuration.deviceIsolation)
      case 'sendAgentScreenContinuation':
        await requireAgentPostRoom(client, joinedRoom(cmd.roomId))
        await requireMatrixRoomPeerTrust(client, cmd.roomId, configuration.deviceIsolation, isReady)
        return sendWithTransaction(client, cmd.roomId, cmd.transactionId, () =>
          client.sendEvent(cmd.roomId, EventType.RoomMessage, { msgtype: MsgType.Text, body: cmd.body }, cmd.transactionId))
      case 'sendTurn': return sendMatrixTurn(client, cmd)
      case 'findTurn': return findMatrixTurn(client, cmd)
      case 'prepareCron': return prepareMatrixCron(client, cmd)
      case 'publishCron': return publishMatrixCron(client, cmd)
      case 'publishNotice': return publishMatrixNotice(client, cmd, () => !stopped, configuration.deviceIsolation)
      case 'publishGroupNotice': return publishMatrixGroupNotice(client, cmd, configuration.deviceIsolation)
      case 'agentSeen': return sendMatrixAgentSeen(client, cmd, () => !stopped)
      case 'agentTyping': return sendMatrixAgentTyping(client, cmd)
      case 'appCatalog': {
        appIds = cmd.appIds
        if (destination?.kind === 'app' && !appIds.includes(destination.appId)) {
          selectRoom(null, { destination: { kind: 'discover' } })
        }
        snapshot()
        return null
      }
      case 'selectApp':
      case 'discoverApps': {
        if (cmd.kind === 'selectApp' && !appIds?.includes(cmd.appId)) { throw new Error('matrix_app_unavailable') }
        selectRoom(null, { destination: cmd.kind === 'selectApp' ? { kind: 'app', appId: cmd.appId } : { kind: 'discover' } })
        snapshot()
        return null
      }
      case 'appShortcut':
        if (!appIds?.includes(cmd.appId) || state !== 'ready') { throw new Error('matrix_app_unavailable') }
        await shortcuts.change(cmd.appId, cmd.visibility)
        return null
      case 'selectSearchEvent':
      case 'select': {
        const selected = client.getRoom(cmd.roomId)
        if (!selected || ignoredInvitation(client, selected) || isCaptureRoom(client, selected)) {
          throw new Error('matrix_room_missing')
        }
        let targetThread: string | undefined
        if (cmd.kind === 'selectSearchEvent') {
          const revision = selectionRevision
          const active = () => isReady() && selectionRevision === revision && rosterSearchRoom(client, cmd.roomId) === selected
          if (!active() || (cmd.scope === 'device' ? !selected.hasEncryptionStateEvent() : !(await confirmedPlainRoom(client, selected)))) {
            throw new Error('matrix_roster_search_result_unavailable')
          }
          const { timeline, event } = await rosterSearchEventTimeline(client, selected, cmd.eventId, cmd.scope, cmd.threadRootId)
          if (!active() || selected.hasEncryptionStateEvent() !== (cmd.scope === 'device') || event.isRedacted() || event.localRedactionEvent()) {
            throw new Error('matrix_roster_search_result_unavailable')
          }
          const threadKind = matrixThreadRoomKind(selected)
          targetThread = cmd.threadRootId && message(event, new Set(client.getIgnoredUsers()), selected, threadKind === 'group')?.thread
            ? cmd.threadRootId
            : undefined
          const tail = timeline.getEvents().slice(-MATRIX_TIMELINE_INITIAL_EVENTS)
          searchFocus = (targetThread || timeline !== selected.getLiveTimeline() || !tail.includes(event))
            ? { revision: revision + 1, room: selected, timeline, eventId: cmd.eventId, limit: MATRIX_TIMELINE_INITIAL_EVENTS, ...(targetThread ? { threadRootId: targetThread } : {}) }
            : undefined
        } else {
          searchFocus = undefined
        }
        selectRoom(cmd.roomId, { clearNotice: true })
        snapshot()
        return targetThread ?? null
      }
      case 'notesSelfOpen': {
        requireReady('matrix_notes_self_offline')
        const notesRoomId = await notesSelf.ensure(cmd.companyId)
        if (!client.getRoom(notesRoomId) || !notesSelfCanUse(notesRoomId)) { throw new Error('matrix_notes_self_unavailable') }
        selectRoom(notesRoomId, { clearNotice: true })
        snapshot()
        return { roomId: notesRoomId }
      }
      case 'paginateTimeline': return (await paginateTimeline(cmd.roomId)).page
      case 'rosterMessageSearch':
        if (!isReady() || appBotMode) { throw new Error('matrix_roster_search_unavailable') }
        return cmd.scope === 'device'
          ? searchLoadedPrivateMessages(client, cmd.roomIds, cmd.query)
          : searchPersonalMessages(client, cmd.roomIds, cmd.query, isReady)
      case 'companyMessageSearch': requireReady('matrix_company_search_unavailable'); return searchCompanyMessages(client, cmd, isReady)
      case 'companySearchHits': requireReady('matrix_company_search_unavailable'); return resolveCompanySearchHits(client, cmd, isReady)
      case 'peopleSearch': requireReady('matrix_people_search_unavailable'); return searchMatrixPeople(client, cmd)
      case 'peoplePrivacyRead': requireReady('matrix_people_privacy_unavailable'); return readPeoplePrivacy(client)
      case 'peoplePrivacyWrite': requireReady('matrix_people_privacy_unavailable'); return writePeoplePrivacy(client, cmd.enabled)
      case 'companyMessageOpen': requireReady('matrix_company_search_unavailable'); await openCompanyMessage(client, cmd, isReady); return null
      case 'companyCitationOpen': requireReady('matrix_company_ai_unavailable'); return openCompanyCitation(client, cmd, isReady)
      case 'companyAIWatch': requireReady('matrix_company_ai_unavailable'); return watchCompanyAI(client, cmd, isReady)
      case 'companyAIJoin': requireReady('matrix_company_ai_unavailable'); return joinCompanyAIChannel(client, cmd, configuration.userId, isReady)
      case 'companyAIReadEvent': requireReady('matrix_company_ai_unavailable'); return readCompanyAIEvent(client, cmd, isReady)
      case 'companyAIJoinedMembers': requireReady('matrix_company_ai_unavailable'); return readCompanyAIJoinedMembers(client, cmd, isReady)
      case 'companyAIQuestion': requireReady('matrix_company_ai_unavailable'); return readCompanyAIQuestion(client, cmd, configuration.userId, isReady)
      case 'companyPresentation': requireReady('matrix_company_ai_unavailable'); return publishCompanyPresentation(client, cmd)
      case 'companyAIPublish': requireReady('matrix_company_ai_unavailable'); return publishCompanyThread(client, cmd)
      case 'companyAIFindPublished': requireReady('matrix_company_ai_unavailable'); return findCompanyThread(client, cmd)
      case 'companyAIThreadMessage': requireReady('matrix_company_ai_unavailable'); return publishCompanyThreadMessage(client, cmd)
      case 'companyAIOnboardingWelcome': requireReady('matrix_company_ai_unavailable'); return publishCompanyOnboardingWelcome(client, cmd)
      case 'companyPrivateCosJoin': requireReady('matrix_company_ai_unavailable'); return joinCompanyPrivateCosRoom(client, cmd, isReady)
      case 'companyPrivateCosWatch': requireReady('matrix_company_ai_unavailable'); return watchCompanyPrivateCos(client, cmd, isReady)
      case 'companyPrivateCosQuestion': requireReady('matrix_company_ai_unavailable'); return readCompanyPrivateCosQuestion(client, cmd, isReady)
      case 'companyPrivateCosPublish': requireReady('matrix_company_ai_unavailable'); return publishCompanyPrivateCos(client, cmd)
      case 'companyPrivateCosGreeting': requireReady('matrix_company_ai_unavailable'); return publishCompanyPrivateCosGreeting(client, cmd)
      case 'companyPrivateCosGreetingProbe': requireReady('matrix_company_ai_unavailable'); return probeCompanyPrivateCosGreeting(client, cmd, isReady)
      case 'companyPrivateCosLeave': requireReady('matrix_company_ai_unavailable'); return leaveCompanyPrivateCosRoom(client, cmd)
      case 'companyMessageSelect':
        requireReady('matrix_company_search_unavailable')
        companyMessageRoom(client, cmd)
        selectRoom(cmd.roomId, { clearNotice: true })
        snapshot()
        return null
      case 'favourite':
      case 'lowPriority': {
        const room = client.getRoom(cmd.roomId)
        const isFav = cmd.kind === 'favourite'
        if (state !== 'ready' || !room || room.getMyMembership() !== 'join') {
          throw new Error(isFav ? 'matrix_favourite_unavailable' : 'matrix_low_priority_unavailable')
        }
        const tag = isFav ? 'm.favourite' : 'm.lowpriority'
        const opposite = isFav ? 'm.lowpriority' : 'm.favourite'
        const on = isFav ? cmd.favourite : cmd.lowPriority
        if (on) {
          await client.setRoomTag(cmd.roomId, tag)
          if (room.tags?.[opposite]) { await client.deleteRoomTag(cmd.roomId, opposite) }
        } else {
          await client.deleteRoomTag(cmd.roomId, tag)
        }
        return null
      }
      case 'setModel': {
        const room = client.getRoom(cmd.roomId)
        const model = cmd.model === undefined ? undefined : parseMatrixModel(cmd.model)
        if (state !== 'ready' || !room || room.getMyMembership() !== 'join' || (cmd.model && !model)) {
          throw new Error('matrix_model_unavailable')
        }
        await client.setRoomAccountData(
          cmd.roomId,
          MATRIX_MODEL_ACCOUNT_DATA,
          matrixModelChoiceContent(room.getAccountData(MATRIX_MODEL_ACCOUNT_DATA)?.getContent(), {
            ...(model ? { model } : {}),
            ...(cmd.effort ? { effort: cmd.effort } : {})
          })
        )
        return null
      }
      case 'create':
      case 'createGroup':
      case 'createAssistant':
      case 'createAppGroup': {
        if (cmd.kind === 'createGroup' && new Set(cmd.agents).size > MATRIX_GROUP_AGENT_LIMIT) {
          throw new Error('matrix_group_agents_full')
        }
        let existingAssistant: string | null = null
        if (AGENT_ONE_CONVERSATION && cmd.kind === 'createAssistant' && (!cmd.replaceMain || cmd.adoptAgentInvite)) {
          const rev = selectionRevision
          existingAssistant = await findAssistantRoom(client, { ownerId: configuration.userId, agentId: cmd.invite[0] }, () => !stopped)
          if (existingAssistant && !cmd.replaceMain) {
            if (!stopped && selectionRevision === rev) { selectRoom(existingAssistant); snapshot() }
            return existingAssistant
          }
          if (!existingAssistant && (!cmd.replaceMain || cmd.adoptAgentInvite)) {
            const adopted = await adoptAssistantRoomInvitation(client, {
              ownerId: configuration.userId,
              agentId: cmd.invite[0],
              createdBy: 'agent',
              ...(cmd.adoptAgentInvite ? { waitMs: MATRIX_ASSISTANT_INVITE_WAIT_MS } : {})
            }, () => !stopped)
            if (adopted) {
              if (!stopped && selectionRevision === rev) { selectRoom(adopted); snapshot() }
              rememberDirect(cmd.invite[0], adopted)
              return adopted
            }
          }
        }
        const revision = selectionRevision
        conversationNotice = null
        const input = cmd.kind === 'createAppGroup'
          ? { name: cmd.name, invite: [cmd.app] }
          : cmd.kind === 'createGroup'
            ? { name: cmd.name, invite: [...cmd.invite, ...cmd.agents], direct: false }
            : cmd
        const room = await createConversation(client, input, cmd.kind === 'createAssistant', cmd.kind === 'createAppGroup' ? cmd.app : undefined)

        if (AGENT_ONE_CONVERSATION && cmd.kind === 'createAssistant' && cmd.adoptAgentInvite && !existingAssistant) {
          let adopted: string | null = null
          try {
            adopted = await adoptAssistantRoomInvitation(client, {
              ownerId: configuration.userId, agentId: cmd.invite[0], createdBy: 'agent', waitMs: MATRIX_ASSISTANT_POST_CREATE_SETTLE_MS
            }, () => !stopped)
          } catch (error) {
            if (error instanceof AssistantRoomAdoptionUncertainError) { throw error }
          }
          if (adopted && adopted !== room.room_id) {
            await leaveEmptyCreatedRoom(room.room_id)
            if (!stopped && selectionRevision === revision) { selectRoom(adopted); snapshot() }
            rememberDirect(cmd.invite[0], adopted)
            return adopted
          }
        }
        if (stopped) { return room.room_id }
        if (selectionRevision === revision) { selectRoom(room.room_id) }
        snapshot()
        if ('direct' in input && input.direct) { rememberDirect(input.invite[0], room.room_id) }
        if (AGENT_ONE_CONVERSATION && cmd.kind === 'createAssistant' && cmd.adoptAgentInvite && !existingAssistant) {
          lateAssistantReconciliations.set(cmd.invite[0], { ownerRoomId: room.room_id, selectionRevision, expiresAt: Date.now() + MATRIX_ASSISTANT_LATE_INVITE_WINDOW_MS })
        }
        return room.room_id
      }
      case 'openAppBotDm':
      case 'findAppBotDm':
      case 'makeAppBotDm':
      case 'openAppBotRoom':
      case 'leaveAppBotDm': {
        if (!APP_UUID.test(cmd.appId) || !MATRIX_USER_ID_RE.test(cmd.botUserId) ||
            (cmd.kind === 'openAppBotRoom' && cmd.selection !== undefined && !(Number.isSafeInteger(cmd.selection) && cmd.selection >= 0)) ||
            ((cmd.kind === 'openAppBotRoom' || cmd.kind === 'leaveAppBotDm') && !isCanonicalMatrixRoomId(cmd.roomId))) {
          throw new Error('matrix_app_bot_dm_invalid')
        }
        if (cmd.kind === 'openAppBotDm') { return openAppBotDm(cmd.appId, cmd.botUserId) }
        if (cmd.kind === 'findAppBotDm') { return findAppBotDm(cmd.appId, cmd.botUserId) }
        if (cmd.kind === 'makeAppBotDm') { return makeAppBotDm(cmd.appId, cmd.botUserId) }
        if (cmd.kind === 'openAppBotRoom') { return openAppBotRoom(cmd.appId, cmd.botUserId, cmd.roomId, cmd.selection) }
        return leaveAppBotDm(cmd.appId, cmd.botUserId, cmd.roomId)
      }
      case 'isOfficialAppBotDm':
        return officialAppBotDirectRoom(cmd.appId, cmd.userId, cmd.roomId) !== null
      case 'appBotDisplayEvidence': {
        let evidenceRoom: Room
        try { evidenceRoom = joinedRoom(cmd.roomId) } catch { return null }
        if (!APP_UUID.test(cmd.appId) || typeof cmd.app !== 'string' || !APP_SLUG.test(cmd.app) ||
            cmd.userId !== appBotUserOf(cmd.app) || !Array.isArray(cmd.devices)) {
          return null
        }
        const bot: AppBotIdentity = { appId: cmd.appId, slug: cmd.app, guest: cmd.guest === true }
        if (await confirmedPlainRoom(client, evidenceRoom)) {
          const raw = await client.fetchRoomEvent(cmd.roomId, cmd.eventId).catch(() => null)
          if (!raw || raw.type !== EventType.RoomMessage) { return null }
          const event = new MatrixEvent(raw)
          const metadata = appBotMessageEvidence(event.getContent(), bot)
          return metadata && event.getRoomId() === cmd.roomId && event.getSender() === cmd.userId &&
            !event.isRedacted() && !evidenceRoom.hasEncryptionStateEvent() ? metadata : null
        }
        if (cmd.devices.length < 1 || cmd.devices.length > 64 || cmd.devices.some(d =>
            !d || typeof d.deviceId !== 'string' || !d.deviceId || typeof d.ed25519 !== 'string' || typeof d.curve25519 !== 'string' ||
            (d.retiredAt !== null && (!Number.isSafeInteger(d.retiredAt) || d.retiredAt < 0)))) {
          return null
        }
        const raw = await client.fetchRoomEvent(cmd.roomId, cmd.eventId).catch(() => null)
        if (!raw) { return null }
        const event = new MatrixEvent(raw)
        try { await client.decryptEventIfNeeded(event) } catch { return null }
        const wire = event.getWireContent()
        const ts = event.getTs()
        const encryption = await crypto.getEncryptionInfoForEvent(event).catch(() => null)
        const matched = cmd.devices.find(d =>
          d.curve25519 === event.getSenderKey() && d.ed25519 === event.getClaimedEd25519Key() &&
          wire.device_id === d.deviceId && (d.retiredAt === null || ts < d.retiredAt))
        const metadata = appBotMessageEvidence(event.getContent(), bot)
        return metadata && matched && event.getRoomId() === cmd.roomId && event.getSender() === cmd.userId &&
          event.getWireType() === EventType.RoomMessageEncrypted && wire.algorithm === 'm.megolm.v1.aes-sha2' &&
          !event.isDecryptionFailure() && appBotPinnedShield(encryption?.shieldReason) ? metadata : null
      }
      case 'retireLegacyAppBotRoom': {
        const botUserId = officialAppBotDirectRoom(cmd.appId, cmd.userId, cmd.roomId)
        if (!botUserId || !Number.isSafeInteger(cmd.movedAt) || cmd.movedAt < 0) { throw new Error('matrix_app_bot_dm_invalid') }
        await markAppBotRoomMoved(cmd.roomId, cmd.appId, botUserId, cmd.movedAt)
        return null
      }
      case 'join': {
        const revision = selectionRevision
        const room = client.getRoom(cmd.roomId)
        if (!room || room.getMyMembership() !== 'invite' || ignoredInvitation(client, room) || isCaptureRoom(client, room)) {
          throw new Error('matrix_encrypted_invite_required')
        }
        const inviter = room.getType() === MATRIX_COMPANY_CONVERSATION_TYPE ? null : room.getDMInviter()
        await client.joinRoom(cmd.roomId)
        departedRoomIds.delete(cmd.roomId)
        if (!stopped && inviter) { rememberDirect(inviter, cmd.roomId) }
        if (!stopped && cmd.select !== false && selectionRevision === revision) { selectRoom(cmd.roomId) }
        markRoomAndUpgradeLinksDirty(cmd.roomId)
        snapshot()
        return null
      }
      case 'joinSuccessor': {
        const revision = selectionRevision
        const successorId = await joinRoomSuccessor(client, cmd.roomId, () => !stopped)
        departedRoomIds.delete(successorId)
        if (!stopped && selectionRevision === revision) { selectRoom(successorId) }
        markRoomAndUpgradeLinksDirty(cmd.roomId)
        markRoomAndUpgradeLinksDirty(successorId)
        snapshot()
        return null
      }
      case 'invite':
      case 'removeMember':
      case 'ban':
      case 'unban':
        requireReady('matrix_offline')
        await changeConversationMembership(client, cmd)
        roomProjection.markRoomDirty(cmd.roomId)
        snapshot()
        return null
      case 'rosterPreviewViewport':
        return null
      case 'ignore':
        if (state !== 'ready' || changingIgnore) { throw new Error('matrix_ignore_unavailable') }
        changingIgnore = true
        try { await changeIgnoredUser(client, cmd.userId, cmd.ignored, isReady) } finally { changingIgnore = false }
        roomProjection.markAllDirty()
        snapshot()
        return null
      case 'declineAndBlock':
      case 'leave': {
        const revision = selectionRevision
        const room = client.getRoom(cmd.roomId)
        if (!room || !['join', 'invite'].includes(room.getMyMembership())) { throw new Error('matrix_membership_required') }
        if (cmd.kind === 'declineAndBlock') {
          const current = () => isReady() && client.getRoom(cmd.roomId) === room && matrixInvitationSender(client, room) === cmd.userId
          if (changingIgnore || !current()) { throw new Error('matrix_ignore_unavailable') }
          if (cmd.userId === client.getSafeUserId() || room.getType() === MATRIX_ASSISTANT_ROOM_TYPE) { throw new Error('matrix_block_refused') }
          changingIgnore = true
          try {
            await changeIgnoredUser(client, cmd.userId, true, current)
            if (!current()) { throw new Error('matrix_invitation_blocked_not_declined') }
            await client.leave(cmd.roomId).catch(() => { throw new Error('matrix_invitation_blocked_not_declined') })
          } finally { changingIgnore = false }
        } else {
          await client.leave(cmd.roomId)
        }
        departedRoomIds.add(cmd.roomId)
        if (retainedSelectedMessages?.roomId === cmd.roomId) { retainedSelectedMessages = undefined }
        if (!stopped && selectionRevision === revision && roomId === cmd.roomId) { selectRoom(null) }
        if (cmd.kind === 'declineAndBlock') { roomProjection.markAllDirty() } else { markRoomAndUpgradeLinksDirty(cmd.roomId) }
        snapshot()
        return null
      }
      case 'resend':
      case 'discard': {
        const startedAt = Date.now()
        const room = joinedRoom(cmd.roomId)
        if (cmd.kind === 'resend' && state !== 'ready') {
          const code = state === 'offline' ? 'matrix_offline' : 'matrix_not_ready'
          emitSendDiagnostic({ roomId: cmd.roomId, operation: 'resend', phase: 'precheck', outcome: 'failed_transient', code, attempts: 0, startedAt })
          throw state === 'offline' ? new Error('matrix_offline') : new MatrixSdkSendError('matrix_not_ready')
        }
        const inferredTxnId = txnIdFromLocalEventId(cmd.roomId, cmd.eventId)
        let event = room.getPendingEvent(cmd.eventId) ?? room.findEventById(cmd.eventId)
        if (cmd.kind === 'resend' && !event && inferredTxnId) {
          const already = findDeliveredEventForTxn(room, inferredTxnId, client.getSafeUserId())
          if (already?.getId()?.startsWith('$')) {
            emitSendDiagnostic({ roomId: cmd.roomId, operation: 'resend', phase: 'precheck', outcome: 'recovered_already_delivered', event: already, attempts: 0, startedAt })
            snapshot()
            return already.getId()!
          }
          event = room.getEventForTxnId(inferredTxnId)
        }
        if (!cmd.eventId.startsWith('~') || !event || event.getSender() !== client.getSafeUserId() || event.getRoomId() !== cmd.roomId) {
          if (cmd.kind === 'resend') {
            emitSendDiagnostic({ roomId: cmd.roomId, operation: 'resend', phase: 'precheck', outcome: 'failed_terminal', event, code: 'matrix_unsent_message_changed', attempts: 0, startedAt })
            snapshot()
          }
          throw new Error('matrix_unsent_message_changed')
        }
        if (cmd.kind === 'discard') {
          if (event.status !== EventStatus.NOT_SENT) { throw new Error('matrix_unsent_message_changed') }
          client.cancelPendingEvent(event)
          roomProjection.markRoomDirty(cmd.roomId)
          snapshot()
          return null
        }
        const currentRoom = () => !stopped && client.getRoom(room.roomId) === room && room.getMyMembership() === 'join'
        if ((event.status === null || event.status === EventStatus.SENT) && event.getId()?.startsWith('$')) {
          reconcileDeliveredPendingEvent(room, event, event.getId()!)
          emitSendDiagnostic({ roomId: cmd.roomId, operation: 'resend', phase: 'precheck', outcome: 'recovered_already_delivered', event, attempts: 0, startedAt })
          snapshot()
          return event.getId()!
        }
        const transactionId = event.getTxnId()
        if (!transactionId || room.getEventForTxnId(transactionId) !== event) {
          emitSendDiagnostic({ roomId: cmd.roomId, operation: 'resend', phase: 'precheck', outcome: 'failed_terminal', event, code: 'matrix_unsent_message_changed', attempts: 0, startedAt })
          throw new Error('matrix_unsent_message_changed')
        }
        const deliveredForTxn = () => {
          const id = event.getId()
          if (currentRoom() && event.status === null && id?.startsWith('$') && event.getUnsigned().transaction_id === transactionId) { return id }
          const synced = currentRoom() ? findDeliveredEventForTxn(room, transactionId, client.getSafeUserId()) : undefined
          return synced?.getId()?.startsWith('$') ? synced.getId()! : undefined
        }
        const beforeDelivered = deliveredForTxn()
        if (beforeDelivered) {
          reconcileDeliveredPendingEvent(room, event, beforeDelivered)
          emitSendDiagnostic({ roomId: cmd.roomId, operation: 'resend', phase: 'precheck', outcome: 'recovered_already_delivered', event, attempts: 0, startedAt })
          snapshot()
          return beforeDelivered
        }
        if (event.status === EventStatus.QUEUED && client.scheduler && !isSchedulerTracked(event)) {
          room.updatePendingEvent(event, EventStatus.NOT_SENT)
        }
        if (event.status === EventStatus.SENDING || event.status === EventStatus.ENCRYPTING || event.status === EventStatus.QUEUED) {
          snapshot()
          const inFlight = await awaitInFlightPendingEvent(room, event, transactionId)
          if (inFlight.kind === 'delivered') {
            reconcileDeliveredPendingEvent(room, event, inFlight.eventId)
            snapshot()
            return inFlight.eventId
          }
          const cause = inFlight.kind === 'not_sent' ? event.error : undefined
          if (inFlight.kind === 'cancelled') {
            emitSendDiagnostic({ roomId: cmd.roomId, operation: 'resend', phase: 'scheduler', outcome: 'failed_terminal', error: cause, event, code: 'matrix_unsent_message_changed', startedAt })
            snapshot()
            throw new Error('matrix_unsent_message_changed')
          }
          const code = cause instanceof ConnectionError ? 'matrix_send_connection_failed'
            : cause instanceof MatrixError && cause.errcode === 'M_RESOURCE_LIMIT_EXCEEDED' ? 'matrix_send_server_limit'
            : 'matrix_send_failed_pending'
          emitSendDiagnostic({ roomId: cmd.roomId, operation: 'resend', phase: inFlight.kind === 'not_sent' ? 'http' : 'scheduler', outcome: 'failed_pending', error: cause, event, code, startedAt })
          snapshot()
          throw new MatrixSdkSendError(code, cause !== undefined ? { cause } : undefined)
        }
        if (event.status !== EventStatus.NOT_SENT) {
          emitSendDiagnostic({ roomId: cmd.roomId, operation: 'resend', phase: 'precheck', outcome: 'failed_terminal', event, code: 'matrix_unsent_message_changed', attempts: 0, startedAt })
          snapshot()
          throw new Error('matrix_unsent_message_changed')
        }
        try {
          await preSendGuard(room.roomId)
          if (carriesPanelContext(event)) {
            await confirmPanelContextAudience(event)
          }
        } catch (error) {
          emitSendDiagnostic({ roomId: cmd.roomId, operation: 'resend', phase: 'trust', outcome: 'failed_terminal', error, event, code: matrixSdkErrorCode(error), attempts: 0, startedAt })
          throw error
        }
        const afterGuardDelivered = deliveredForTxn()
        if (afterGuardDelivered) {
          reconcileDeliveredPendingEvent(room, event, afterGuardDelivered)
          emitSendDiagnostic({ roomId: cmd.roomId, operation: 'resend', phase: 'precheck', outcome: 'recovered_already_delivered', event, attempts: 0, startedAt })
          snapshot()
          return afterGuardDelivered
        }
        if (!currentRoom() || state !== 'ready' || room.getEventForTxnId(transactionId) !== event || event.status !== EventStatus.NOT_SENT) {
          emitSendDiagnostic({ roomId: cmd.roomId, operation: 'resend', phase: 'precheck', outcome: 'failed_terminal', event, code: 'matrix_unsent_message_changed', attempts: 0, startedAt })
          snapshot()
          throw new Error('matrix_unsent_message_changed')
        }
        sendRetryState.delete(event)
        registerSendStartedAt(cmd.roomId, transactionId, startedAt)
        try {
          const resend = client.resendEvent(event, room)
          snapshot()
          const res = await resend
          reconcileDeliveredPendingEvent(room, event, res.event_id)
          const retryInfo = sendRetryState.get(event)
          if (retryInfo?.hadTransientRetry) {
            emitSendDiagnostic({ roomId: cmd.roomId, operation: 'resend', phase: 'http', outcome: 'recovered_auto_retry', error: retryInfo.lastError, event, attempts: retryInfo.attempts + 1, startedAt })
          }
          return res.event_id
        } catch (error) {
          const delivered = deliveredForTxn()
          if (delivered) {
            reconcileDeliveredPendingEvent(room, event, delivered)
            emitSendDiagnostic({ roomId: cmd.roomId, operation: 'resend', phase: 'http', outcome: 'recovered_already_delivered', error, event, startedAt })
            return delivered
          }
          if (currentRoom() && room.getEventForTxnId(transactionId) === event && event.status === EventStatus.NOT_SENT) {
            const code = error instanceof ConnectionError ? 'matrix_send_connection_failed'
              : error instanceof MatrixError && error.errcode === 'M_RESOURCE_LIMIT_EXCEEDED' ? 'matrix_send_server_limit'
              : 'matrix_send_failed_pending'
            emitSendDiagnostic({ roomId: cmd.roomId, operation: 'resend', phase: 'http', outcome: 'failed_pending', error, event, code, startedAt })
            throw new MatrixSdkSendError(code, { cause: error })
          }
          emitSendDiagnostic({ roomId: cmd.roomId, operation: 'resend', phase: 'http', outcome: 'failed_terminal', error, event, code: matrixSdkErrorCode(error), startedAt })
          throw error
        } finally {
          clearSendStartedAt(cmd.roomId, transactionId)
          roomProjection.markRoomDirty(cmd.roomId)
          snapshot()
        }
      }
      case 'roomNotificationMode':
      case 'mute': {
        const active = () => isReady() && client.getRoom(cmd.roomId)?.getMyMembership() === 'join'
        if (!active() || changingNotificationModes.has(cmd.roomId)) { throw new Error('matrix_mute_unavailable') }
        changingNotificationModes.add(cmd.roomId)
        try {
          if (cmd.kind === 'mute') {
            await writeRoomMute(client, cmd.roomId, cmd.muted, active)
          } else {
            await writeRoomNotificationMode(client, cmd.roomId, cmd.mode, active)
            if (notificationPolicy.snapshot(true).channelOverrides[cmd.roomId] !== undefined) {
              await notificationPolicy.change({ identity: configuration, scope: 'channel', roomId: cmd.roomId, level: 'inherit' })
            }
          }
          await client.getPushRules()
        } finally {
          changingNotificationModes.delete(cmd.roomId)
          roomProjection.markRoomDirty(cmd.roomId)
          snapshot()
        }
        return null
      }
      case 'chatTitle': {
        const room = client.getRoom(cmd.roomId)
        if (state !== 'ready' || !room || room.getMyMembership() !== 'join') { throw new Error('matrix_title_unavailable') }
        await client.setRoomAccountData(cmd.roomId, MATRIX_TITLE_ACCOUNT_DATA, cmd.title ? { title: cmd.title } : {})
        return null
      }
      case 'groupName':
      case 'groupTopic': {
        const room = client.getRoom(cmd.roomId)
        const type = cmd.kind === 'groupName' ? EventType.RoomName : EventType.RoomTopic
        if (state !== 'ready' || !room || !personalGroupStateAllowed(client, room, type)) { throw new Error('matrix_group_details_unavailable') }
        if (cmd.kind === 'groupName') {
          await client.setRoomName(cmd.roomId, cmd.name)
          if (room.getAccountData(MATRIX_TITLE_ACCOUNT_DATA)?.getContent()?.title) {
            await client.setRoomAccountData(cmd.roomId, MATRIX_TITLE_ACCOUNT_DATA, {})
          }
        } else {
          await client.setRoomTopic(cmd.roomId, cmd.topic)
        }
        return null
      }
      case 'chatLook': {
        const room = client.getRoom(cmd.roomId)
        if (state !== 'ready' || !room || room.getMyMembership() !== 'join') { throw new Error('matrix_look_unavailable') }
        await client.setRoomAccountData(cmd.roomId, LOOK_ROOM_ACCOUNT_DATA_TYPE, cmd.look)
        return null
      }
      case 'attend': {
        receipts.attend(cmd.roomId)
        const attended = cmd.roomId ? client.getRoom(cmd.roomId) : null
        if (attended && state === 'ready' && attended.getMyMembership() === 'join' && attended.roomId === roomId && unreadVisitConsumed !== visitKey()) {
          unreadVisitConsumed = visitKey()
          if (matrixMarkedUnread(attended)) {
            void markMatrixRoomUnread(client, attended, false, { acknowledge: false, consumes: { eventId: matrixUnreadFromWritten(attended) } }).catch(() => {})
          }
        }
        return null
      }
      case 'markUnread':
      case 'markUnreadFrom': {
        const room = client.getRoom(cmd.roomId)
        if (state !== 'ready' || !room || room.getMyMembership() !== 'join') { throw new Error('matrix_unread_unavailable') }
        if (cmd.kind === 'markUnread') {
          await markMatrixRoomUnread(client, room, cmd.unread)
        } else {
          await markMatrixRoomUnreadFrom(client, room, cmd.eventId)
        }
        roomProjection.markRoomDirty(room.roomId)
        if (roomId === room.roomId) {
          unreadFromEventId = cmd.kind === 'markUnreadFrom' ? cmd.eventId : undefined
          snapshot()
        }
        return null
      }
      case 'threadFollow': {
        const room = client.getRoom(cmd.roomId)
        if (state !== 'ready' || !room) { throw new Error('matrix_thread_unavailable') }
        await setMatrixThreadFollow(client, room, cmd.rootId, cmd.followed)
        return null
      }
      case 'companyFileContext': return companyFileContext(joinedRoom(cmd.roomId), cmd.threadRootId, cmd.replyTo)
      case 'companyFileSend': {
        const startedAt = Date.now()
        const companyRoom = joinedRoom(cmd.roomId)
        pruneDeliveredPendingEvents(companyRoom)
        registerSendStartedAt(cmd.roomId, cmd.matrixTransactionId, startedAt)
        try {
          return await sendCompanyFile(client, companyRoom, cmd)
        } catch (error) {
          return await recoverFailedSend(
            companyRoom,
            companyRoom.getEventForTxnId(cmd.matrixTransactionId),
            cmd.matrixTransactionId,
            'company_file_send',
            'http',
            startedAt,
            error,
            detachedPendingEvents && cmd.file.v === 2
          )
        } finally {
          clearSendStartedAt(cmd.roomId, cmd.matrixTransactionId)
        }
      }
      case 'companyFileReference': return companyFileReference(client, joinedRoom(cmd.roomId), cmd.eventId)
      case 'companyMentions':
        requireReady('matrix_company_activity_unavailable')
        return matrixCompanyMentionsPage(client, () => lastProjectedRooms, cmd.companyId, new Set(cmd.roomIds), activityMessage, cmd.from)
      case 'teamSpaceSidebar':
        requireReady('matrix_team_space_sidebar_unavailable')
        await teamSpaceSidebar.change(cmd.companyId, cmd.change)
        return null
      case 'companyMarkRead':
        requireReady('matrix_unread_unavailable')
        return {
          read: await markTeamSpaceRoomsRead(client, cmd.roomIds.filter(id => {
            const p = lastProjectedRooms.find(item => item.id === id)
            return (p?.companyChannel ?? p?.companyConversation)?.companyId === cmd.companyId
          }))
        }
      case 'companyThreadsMore': {
        requireReady('matrix_thread_unavailable')
        const admitted = cmd.roomIds.flatMap(id => {
          const r = client.getRoom(id)
          const p = lastProjectedRooms.find(item => item.id === id)
          return r && r.getMyMembership() === 'join' && (p?.companyChannel ?? p?.companyConversation)?.companyId === cmd.companyId ? [r] : []
        })
        admitted.forEach(ensureThreadList)
        const page = await threadContinuation.page(cmd.companyId, admitted, r => loadOlderMatrixThreads(client, r))
        admitted.forEach(r => roomProjection.markRoomDirty(r.roomId))
        snapshot()
        return page
      }
      case 'threadRead': {
        const room = client.getRoom(cmd.roomId)
        if (state !== 'ready' || !room) { throw new Error('matrix_thread_unavailable') }
        await readMatrixThread(client, room, cmd.rootId)
        roomProjection.markRoomDirty(room.roomId)
        snapshot()
        return null
      }
      case 'typing': {
        const room = client.getRoom(cmd.roomId)
        if (state !== 'ready' || !room || displayPreferences.snapshot(true).shareActivity?.value === false) { return null }
        await sendMatrixTyping(client, room, cmd.typing)
        return null
      }
      case 'edit': return editMatrixMessage(client, joinedRoom(cmd.roomId), cmd.eventId, cmd.body, cmd)
      case 'redact':
        await redactMatrixMessage(client, joinedRoom(cmd.roomId), cmd.eventId)
        roomProjection.markRoomDirty(cmd.roomId)
        snapshot()
        return null
      case 'pinMessage': {
        const room = joinedRoom(cmd.roomId)
        if (!matrixThreadRoomKind(room)) { throw new Error('matrix_pin_forbidden') }
        await changeMatrixMessagePin(client, room, cmd.eventId, cmd.pinned)
        roomProjection.markRoomDirty(cmd.roomId)
        snapshot()
        return null
      }
      case 'react':
        await reactToMatrixMessage(client, joinedRoom(cmd.roomId), cmd.eventId, cmd.key, cmd.reacted)
        roomProjection.markRoomDirty(cmd.roomId)
        snapshot()
        return null
      case 'savedMessage': requireReady('matrix_saved_messages_unavailable'); await savedMessages.change(cmd); return null
      case 'savedMessagesRead': requireReady('matrix_saved_messages_unavailable'); return savedMessages.read()
      case 'savedMessageOpen': {
        requireReady('matrix_saved_messages_unavailable')
        const opened = await savedMessages.open(cmd)
        selectRoom(cmd.roomId, { clearNotice: true })
        snapshot()
        return opened
      }
      case 'draft':
        if (state !== 'ready' || cmd.identity.userId !== configuration.userId || cmd.identity.deviceId !== configuration.deviceId) {
          throw new Error('matrix_drafts_unavailable')
        }
        await drafts.change(
          { roomId: cmd.roomId, ...(cmd.threadRootId ? { threadRootId: cmd.threadRootId } : {}) },
          cmd.text,
          cmd.expectedUpdatedAt === undefined && cmd.expectedText === undefined ? undefined : {
            ...(cmd.expectedUpdatedAt === undefined ? {} : { updatedAt: cmd.expectedUpdatedAt }),
            ...(cmd.expectedText === undefined ? {} : { text: cmd.expectedText })
          }
        )
        return null
      case 'forget': return forgetRoom(cmd.roomId)
      case 'forgetAgentRoom':
        if (state !== 'ready' || !client.getRoom(cmd.roomId)) { throw new Error('matrix_membership_required') }
        try { await readRetiredAgentRoom(client, cmd, isReady) } catch (error) {
          if (error instanceof Error && error.message === 'matrix_retired_agent_room_required') { return 'kept' }
          throw error
        }
        await forgetRoom(cmd.roomId)
        return 'forgotten'
      case 'sendTaskFiles': {
        const promise = parseMatrixTaskFilesPromise(cmd.taskFiles)
        if (!promise || !cmd.body.trim()) { throw new Error('matrix_task_files_invalid') }
        await readAssistantRoom(client, { roomId: cmd.roomId, ownerId: configuration.userId, agentId: cmd.userId, forTurn: true }, isReady)
        joinedRoom(cmd.roomId)
        return (await client.sendEvent(cmd.roomId, EventType.RoomMessage, { msgtype: MsgType.Text as const, body: cmd.body, [MATRIX_TASK_FILES_KEY]: promise } as never)).event_id
      }
      case 'reportEvent': {
        const room = joinedRoom(cmd.roomId)
        const event = room.getLiveTimeline().getEvents().find(v => v.getId() === cmd.eventId)
        if (state !== 'ready' || !event || !(await reportableMatrixEvent(client, room, event, cmd.userId))) {
          throw new Error('matrix_report_target_changed')
        }
        await reportMatrixEvent(client, cmd.roomId, cmd.eventId, cmd.reason)
        if (stopped) { throw new Error('matrix_sdk_stopped') }
        return null
      }
      case 'reportUser': {
        const room = joinedRoom(cmd.roomId)
        if (state !== 'ready' || cmd.userId === client.getSafeUserId() || !room.getMember(cmd.userId)) {
          throw new Error('matrix_report_target_changed')
        }
        try {
          await client.http.authedRequest(Method.Post, ['/users', encodeURIComponent(cmd.userId), 'report'].join('/'), undefined, { reason: cmd.reason ?? MATRIX_REPORT_DEFAULT_REASON }, { prefix: '/_matrix/client/v3' })
        } catch (error) {
          if (!matrixEndpointUnsupported(error)) { throw error }
          const events = room.getLiveTimeline().getEvents()
          let latest: MatrixEvent | undefined
          for (let i = events.length - 1; i >= 0 && !latest; i--) {
            if (await reportableMatrixEvent(client, room, events[i]!, cmd.userId)) { latest = events[i] }
          }
          if (!latest?.getId()) { throw new Error('matrix_report_unavailable') }
          await reportMatrixEvent(client, cmd.roomId, latest.getId()!, cmd.reason)
        }
        if (stopped) { throw new Error('matrix_sdk_stopped') }
        return null
      }
      case 'sendWorkQuestion': joinedRoom(cmd.roomId); return sendWorkQuestion(client, cmd)
      case 'readWorkAnswer': return readWorkAnswer(client, cmd)
      case 'sendAppMessage':
        joinedRoom(cmd.roomId)
        return (await client.sendEvent(cmd.roomId, EventType.RoomMessage, { msgtype: MsgType.Text, body: cmd.body, 'm.mentions': { user_ids: [cmd.userId] } })).event_id
      case 'sendAppBotMessage': {
        const room = joinedRoom(cmd.roomId)
        if (room.getMember(cmd.userId)?.membership !== 'join') { throw new Error('matrix_app_bot_membership_required') }
        if (!cmd.body.trim() || cmd.body.length > 4_000 || (cmd.quote && cmd.quote !== cmd.replyTo)) { throw new Error('matrix_app_bot_message_invalid') }
        return (await client.sendEvent(cmd.roomId, EventType.RoomMessage, {
          msgtype: MsgType.Text,
          body: cmd.body,
          'm.mentions': { user_ids: [cmd.userId] },
          ...(cmd.replyTo ? { 'm.relates_to': { 'm.in_reply_to': { event_id: cmd.replyTo } } } : {}),
          ...(cmd.quote ? { 'io.atum.app_bot.quote': { v: 1, event_id: cmd.quote } } : {})
        })).event_id
      }
      case 'appBotWatch': requireAppBotMode(); appBotWatching = cmd.watch; return null
      case 'appBotRooms':
        requireAppBotMode()
        return client.getRooms().filter(r => ['join', 'invite'].includes(r.getMyMembership())).map(r => ({ roomId: r.roomId, membership: r.getMyMembership() }))
      case 'appBotReadEvent': {
        requireAppBotMode()
        const raw = await client.fetchRoomEvent(cmd.roomId, cmd.eventId)
        const event = new MatrixEvent(raw)
        const encrypted = event.getWireType() === EventType.RoomMessageEncrypted
        const plain = encrypted ? false : await appBotPlainRoom(cmd.roomId)
        if (plain === undefined) { throw new Error('matrix_operation_failed') }
        try {
          let decrypted = false
          try { await client.decryptEventIfNeeded(event); decrypted = encrypted && !event.isDecryptionFailure() } catch { /* closed metadata */ }
          const sender = event.getSender()
          const userDevices = decrypted && sender
            ? await crypto.getUserDeviceInfo([sender], true).catch(() => crypto.getUserDeviceInfo([sender], false)).catch(() => new Map())
            : new Map()
          const device = sender
            ? [...(userDevices.get(sender)?.values() ?? [])].find(c => c.getIdentityKey() === event.getSenderKey() && c.getFingerprint() === event.getClaimedEd25519Key())
            : undefined
          const wireDeviceId = event.getWireContent().device_id
          const wireDeviceBound = Boolean(device && typeof wireDeviceId === 'string' && wireDeviceId === device.deviceId)
          const trust = wireDeviceBound && sender ? await crypto.getDeviceVerificationStatus(sender, device!.deviceId).catch(() => null) : null
          const encryption = decrypted ? await crypto.getEncryptionInfoForEvent(event).catch(() => null) : null
          return {
            roomId: cmd.roomId,
            eventId: cmd.eventId,
            sender: sender ?? null,
            senderDevice: plain ? MATRIX_PLAIN_SENDER_DEVICE : (device?.deviceId ?? null),
            senderKey: event.getSenderKey() ?? null,
            claimedEd25519: event.getClaimedEd25519Key() ?? null,
            encrypted,
            decrypted,
            decryptionFailure: event.decryptionFailureReason,
            wireDeviceBound,
            wireDeviceId: typeof wireDeviceId === 'string' ? wireDeviceId : null,
            pinnedBotDecryption: decrypted && event.getWireContent().algorithm === 'm.megolm.v1.aes-sha2' && appBotPinnedShield(encryption?.shieldReason),
            verifiedDecryption: decrypted && wireDeviceBound && (encryption?.shieldReason === null || encryption?.shieldReason === EventShieldReason.UNVERIFIED_IDENTITY),
            keyBinding: Boolean(device) && wireDeviceBound,
            ownerSigned: Boolean(trust?.signedByOwner),
            shieldReason: encryption?.shieldReason ?? null,
            type: event.getType(),
            content: decrypted || plain ? event.getContent() : {},
            wireRelation: event.getWireContent()['m.relates_to'] ?? null,
            redacted: event.isRedacted(),
            originServerTs: event.getTs()
          }
        } finally {
          (event as unknown as { clearEvent?: unknown }).clearEvent = undefined
        }
      }
      case 'appBotReadMedia': {
        const room = joinedRoom(cmd.roomId)
        const event = new MatrixEvent(await client.fetchRoomEvent(cmd.roomId, cmd.eventId))
        const encrypted = event.getWireType() === EventType.RoomMessageEncrypted
        const plain = encrypted ? false : await plainRoomAnswer(client, room)
        if (plain === undefined) { throw new Error('matrix_operation_failed') }
        try {
          await client.decryptEventIfNeeded(event)
          if (encrypted && event.isDecryptionFailure()) { throw new Error('matrix_file_unavailable') }
          const content = event.getContent()
          if (content.msgtype !== MsgType.Image || !record(content.info)) { throw new Error('matrix_file_unavailable') }
          const mxc = record(content.file) && typeof content.file.url === 'string' ? content.file.url : (plain && typeof content.url === 'string' ? content.url : undefined)
          if (!mxc) { throw new Error('matrix_file_unavailable') }
          const media = await downloadMatrixAttachment(client, content, { plain })
          if (!['image/jpeg', 'image/png', 'image/webp'].includes(String(content.info.mimetype)) || !Number.isSafeInteger(content.info.w) || !Number.isSafeInteger(content.info.h)) {
            throw new Error('matrix_file_invalid')
          }
          const caption = typeof content.body === 'string' && typeof content.filename === 'string' && content.body !== content.filename ? content.body : undefined
          return { bytes: media.bytes, mxc, mimeType: content.info.mimetype, width: content.info.w, height: content.info.h, ...(caption ? { caption } : {}) }
        } finally {
          (event as unknown as { clearEvent?: unknown }).clearEvent = undefined
        }
      }
      case 'appBotScan': {
        if (!appBotMode || !Number.isFinite(cmd.since) || !Number.isInteger(cmd.pageCap) || cmd.pageCap < 1 || cmd.pageCap > 10) {
          throw new Error('matrix_app_bot_scan_invalid')
        }
        const scanPlain = await plainRoomAnswer(client, joinedRoom(cmd.roomId))
        if (scanPlain === undefined) { return { hints: [], complete: false } }
        const scanWireType = scanPlain ? EventType.RoomMessage : EventType.RoomMessageEncrypted
        const hints: Array<{ roomId: string; eventId: string; timestamp: number }> = []
        const seen = new Set<string>()
        const complete = await scanRoomBackwards(cmd.roomId, cmd.pageCap, cmd.since, 'matrix_app_bot_scan_invalid', (raw, ev, eventId, ts) => {
          if (raw.type === scanWireType && ev.getRoomId() === cmd.roomId && ts >= cmd.since && !seen.has(eventId)) {
            seen.add(eventId)
            hints.push({ roomId: cmd.roomId, eventId, timestamp: ts })
          }
        })
        hints.sort((a, b) => a.timestamp - b.timestamp || a.eventId.localeCompare(b.eventId))
        return { hints, complete }
      }
      case 'appBotMembers': requireAppBotMode(); return appBotCurrentMembers(client, cmd.roomId)
      case 'appBotInviteState': {
        requireAppBotMode()
        const room = client.getRoom(cmd.roomId)
        const members = room?.currentState.getStateEvents(EventType.RoomMember)
        const plain = room ? await plainRoomAnswer(client, room) : false
        return appBotInviteSnapshot(room?.getMyMembership(), plain === undefined ? undefined : !plain, configuration.userId, Array.isArray(members) ? members : [])
      }
      case 'appBotJoin': requireAppBotMode(); await client.joinRoom(cmd.roomId); return null
      case 'appBotReject':
        requireAppBotMode()
        await client.http.authedRequest(Method.Post, `/rooms/${encodeURIComponent(cmd.roomId)}/leave`, undefined, { reason: cmd.reason }, { prefix: '/_matrix/client/v3' })
        return null
      case 'appBotLeave': requireAppBotMode(); await client.leave(cmd.roomId); return null
      case 'appBotTyping': requireAppBotMode(); await client.sendTyping(cmd.roomId, cmd.typing, 30_000); return null
      case 'appBotRead': requireAppBotMode(); return sendAppBotRead(client, cmd.roomId, cmd.eventId, appBotReceipts)
      case 'appBotChipsSignal': requireAppBotMode(); return sendAppBotChipsSignal(client, cmd)
      case 'appBotProfile': {
        if (!appBotMode || !cmd.displayName.trim() || cmd.displayName.length > 120 || (cmd.avatar && (!cmd.mimeType || cmd.avatar.byteLength > 131_072))) {
          throw new Error('matrix_app_bot_profile_invalid')
        }
        await client.setDisplayName(cmd.displayName)
        if (cmd.avatar) {
          const bytes = cmd.avatar.buffer.slice(cmd.avatar.byteOffset, cmd.avatar.byteOffset + cmd.avatar.byteLength) as ArrayBuffer
          const upload = await client.uploadContent(new Blob([bytes], { type: cmd.mimeType }))
          await client.setAvatarUrl(upload.content_uri)
        }
        return null
      }
      case 'appBotRoomState':
        requireAppBotMode()
        if (cmd.content === undefined) { return client.getRoom(cmd.roomId)?.getAccountData(cmd.type)?.getContent() ?? {} }
        await client.setRoomAccountData(cmd.roomId, cmd.type as never, cmd.content as never)
        client.getRoom(cmd.roomId)?.addAccountData([new MatrixEvent({ type: cmd.type, content: cmd.content })])
        return null
      case 'appBotDeviceKeys': {
        requireAppBotMode()
        if (state !== 'ready') { await appBotReady }
        const own = await crypto.getOwnDeviceKeys()
        if (!own.ed25519 || !own.curve25519) { throw new Error('matrix_bot_device_keys_unavailable') }
        const serverDevice = async () => {
          const res = (await client.http.authedRequest(Method.Post, '/keys/query', undefined, { device_keys: { [configuration.userId]: [configuration.deviceId] } }, { prefix: '/_matrix/client/v3' })) as { device_keys?: Record<string, Record<string, { keys?: Record<string, string> }>> }
          return res.device_keys?.[configuration.userId]?.[configuration.deviceId]
        }
        const sameKeys = (d: Awaited<ReturnType<typeof serverDevice>>) =>
          d?.keys?.[`ed25519:${configuration.deviceId}`] === own.ed25519 && d?.keys?.[`curve25519:${configuration.deviceId}`] === own.curve25519
        const served = await serverDevice()
        if (served && !sameKeys(served)) { throw new Error('matrix_bot_device_keys_mismatch') }
        if (!served) {
          const deviceKeys = {
            user_id: configuration.userId,
            device_id: configuration.deviceId,
            algorithms: ['m.olm.v1.curve25519-aes-sha2', 'm.megolm.v1.aes-sha2'],
            signatures: {} as Record<string, Record<string, string>>,
            keys: { [`ed25519:${configuration.deviceId}`]: own.ed25519, [`curve25519:${configuration.deviceId}`]: own.curve25519 }
          }
          const signer = crypto as unknown as { signObject(value: object): Promise<void> }
          if (typeof signer.signObject !== 'function') { throw new Error('matrix_bot_device_keys_unavailable') }
          await signer.signObject(deviceKeys)
          await client.uploadKeysRequest({ device_keys: deviceKeys })
          if (!sameKeys(await serverDevice())) { throw new Error('matrix_bot_device_keys_mismatch') }
          client.retryImmediately()
        }
        return { deviceId: configuration.deviceId, ed25519: own.ed25519, curve25519: own.curve25519 }
      }
      case 'appBotRecent': {
        if (!appBotMode || !Number.isFinite(cmd.untilTs) || !Number.isInteger(cmd.pageCap) || cmd.pageCap < 1 || cmd.pageCap > 10 ||
            !Array.isArray(cmd.botDevices) || cmd.botDevices.length > 64 ||
            cmd.botDevices.some(d => !d || typeof d.deviceId !== 'string' || typeof d.ed25519 !== 'string' || typeof d.curve25519 !== 'string')) {
          throw new Error('matrix_app_bot_recent_invalid')
        }
        joinedRoom(cmd.roomId)
        const eventIds: string[] = []
        const seen = new Set<string>()
        const complete = await scanRoomBackwards(cmd.roomId, cmd.pageCap, cmd.untilTs, 'matrix_app_bot_recent_invalid', (_raw, ev, eventId) => {
          if (ev.getSender() === configuration.userId && !seen.has(eventId)) { seen.add(eventId); eventIds.push(eventId) }
        })
        return { eventIds, complete }
      }
      case 'appBotDirectRoomWith': {
        if (!appBotMode || !MATRIX_USER_ID_RE.test(cmd.userId)) { throw new Error('matrix_app_bot_direct_invalid') }
        const direct = client.getAccountData(EventType.Direct)?.getContent()?.[cmd.userId]
        const classified = client.getRooms().find(r => {
          const st = r.getAccountData('io.atum.app_bot.state')?.getContent()
          return r.getMyMembership() === 'join' && st?.v === 2 && st.classification === 'direct' && st.direct_person === cmd.userId
        })?.roomId
        const known = Array.isArray(direct) ? direct.find((id): id is string => typeof id === 'string' && client.getRoom(id)?.getMyMembership() === 'join') : classified
        return known ?? classified ?? (await createConversation(client, { name: '', invite: [cmd.userId], direct: true })).room_id
      }
      case 'appBotSend': {
        requireAppBotMode()
        joinedRoom(cmd.roomId)
        const reply = !cmd.notice
        if (!APP_UUID.test(cmd.appId) || !cmd.body.trim() ||
            (reply && (!cmd.turnId || !Number.isInteger(cmd.part) || !Number.isInteger(cmd.parts) || cmd.part! < 1 || cmd.parts! < cmd.part! || cmd.parts! > 4)) ||
            (!reply && (typeof cmd.code !== 'string' || !cmd.code || cmd.turnId !== null))) {
          throw new Error('matrix_app_bot_message_invalid')
        }
        const content: Record<string, unknown> = {
          msgtype: cmd.notice ? MsgType.Notice : MsgType.Text,
          body: cmd.body,
          'm.mentions': { user_ids: cmd.mentions ?? [] },
          'io.atum.app_bot': reply
            ? { v: 1, app_id: cmd.appId, turn_id: cmd.turnId, kind: 'reply', part: cmd.part, parts: cmd.parts }
            : { v: 1, app_id: cmd.appId, turn_id: null, kind: 'notice', code: cmd.code, action: cmd.action ?? null },
          ...(cmd.replyTo ? { 'm.relates_to': { 'm.in_reply_to': { event_id: cmd.replyTo } } } : {})
        }
        return (await client.sendEvent(cmd.roomId, EventType.RoomMessage, content as never, cmd.transactionId)).event_id
      }
      case 'appBotApiSend': {
        requireAppBotMode()
        const room = joinedRoom(cmd.roomId)
        if (!/^atum-bot-[A-Za-z0-9_-]{16,192}$/.test(cmd.transactionId) || !cmd.body.trim() || cmd.body.length > 4096 ||
            (cmd.formattedBody !== undefined && (!cmd.formattedBody.trim() || cmd.formattedBody.length > 16_384)) ||
            cmd.metadata.version !== BOT_API_MATRIX_METADATA || !APP_UUID.test(String(cmd.metadata.bot_id)) || !Number.isSafeInteger(cmd.metadata.public_message_id) ||
            (cmd.rich !== undefined && (!record(cmd.rich) || cmd.rich.version !== 'io.atum.bot_api.rich/1' || String(cmd.rich.bot_id ?? '').toLowerCase() !== String(cmd.metadata.bot_id).toLowerCase() || cmd.rich.public_message_id !== cmd.metadata.public_message_id))) {
          throw new Error('matrix_app_bot_message_invalid')
        }
        const extra = {
          ...(cmd.formattedBody ? { format: 'org.matrix.custom.html', formatted_body: cmd.formattedBody } : {}),
          ...(cmd.replyTo ? { 'm.relates_to': { 'm.in_reply_to': { event_id: cmd.replyTo } } } : {}),
          'io.atum.bot_api': cmd.metadata,
          ...(cmd.rich ? { 'io.atum.bot_api.rich': cmd.rich } : {})
        }
        if (cmd.rich && Buffer.byteLength(JSON.stringify({ body: cmd.body, ...extra }), 'utf8') > 48 * 1024) {
          throw new Error('matrix_app_bot_message_invalid')
        }
        const send = async () => {
          await assertAppBotDirectAudience(cmd.roomId, cmd.directPerson)
          if (!cmd.photo) {
            return client.sendEvent(cmd.roomId, EventType.RoomMessage, { msgtype: MsgType.Text, body: cmd.body, ...extra } as never, cmd.transactionId)
          }
          const bytes = Buffer.from(cmd.photo.bytes_base64, 'base64')
          if (!bytes.byteLength || bytes.byteLength > MATRIX_MAX_FILE_BYTES) { throw new Error('matrix_file_invalid') }
          const info = { mimetype: cmd.photo.mime_type, size: bytes.byteLength, w: cmd.photo.width, h: cmd.photo.height }
          if (await confirmedPlainRoom(client, room)) {
            const upload = await uploadMatrixAttachment(client, bytes, { type: cmd.photo.mime_type, includeFilename: false }, attachmentUploadDeadline)
            await assertAppBotDirectAudience(cmd.roomId, cmd.directPerson)
            return client.sendEvent(cmd.roomId, EventType.RoomMessage, { msgtype: MsgType.Image, body: cmd.body, url: upload.content_uri, info, ...extra } as never, cmd.transactionId)
          }
          const encrypted = Attachment.encrypt(bytes)
          try {
            const upload = await uploadMatrixAttachment(client, new Uint8Array(encrypted.encryptedData), { type: 'application/octet-stream', includeFilename: false }, attachmentUploadDeadline)
            await assertAppBotDirectAudience(cmd.roomId, cmd.directPerson)
            return client.sendEvent(cmd.roomId, EventType.RoomMessage, { msgtype: MsgType.Image, body: cmd.body, file: { ...JSON.parse(encrypted.mediaEncryptionInfo!), url: upload.content_uri }, info, ...extra } as never, cmd.transactionId)
          } finally { encrypted.free() }
        }
        await assertAppBotDirectAudience(cmd.roomId, cmd.directPerson)
        return sendWithTransaction(client, cmd.roomId, cmd.transactionId, send)
      }
      case 'sendBotApiReply': {
        if (cmd.transactionId !== undefined && !isMatrixComposerSendTransactionId(cmd.transactionId)) { throw new Error('matrix_command_invalid') }
        if (!isReady()) { throw new Error(state === 'offline' ? 'matrix_offline' : 'matrix_not_ready') }
        const room = joinedRoom(cmd.roomId)
        await preSendGuard(cmd.roomId)
        const txnId = cmd.transactionId ?? client.makeTxnId()
        const ownUserId = client.getSafeUserId()
        const sendPath = `/rooms/${encodeURIComponent(cmd.roomId)}/send/${encodeURIComponent(EventType.RoomMessage)}/${encodeURIComponent(txnId)}`
        const attempt = async (): Promise<string> => {
          await assertBotApiReplyAllowed(room, { botUserId: cmd.botUserId, sourceEventId: cmd.sourceEventId })
          const delivered = findDeliveredEventForTxn(room, txnId, ownUserId)
          if (delivered?.getId()?.startsWith('$')) { return delivered.getId()! }
          const token = client.getAccessToken()
          if (!token || !isReady() || client.getRoom(cmd.roomId) !== room || room.getMyMembership() !== 'join') { throw new Error('matrix_not_ready') }
          const res = (await client.http.request(Method.Put, sendPath, undefined, { msgtype: MsgType.Text, body: cmd.body }, { headers: { Authorization: `Bearer ${token}` } })) as { event_id?: unknown }
          if (typeof res?.event_id !== 'string' || !res.event_id.startsWith('$')) { throw new Error('matrix_send_failed') }
          return res.event_id
        }
        try {
          return await attempt()
        } catch (error) {
          const recovered = findDeliveredEventForTxn(room, txnId, ownUserId)
          if (recovered?.getId()?.startsWith('$')) { return recovered.getId()! }
          if (error instanceof MatrixError && error.errcode === 'M_UNKNOWN_TOKEN') {
            try { return await attempt() } catch (retryError) {
              const after = findDeliveredEventForTxn(room, txnId, ownUserId)
              if (after?.getId()?.startsWith('$')) { return after.getId()! }
              throw retryError
            }
          }
          throw error
        }
      }
      case 'send': {
        // The window's own words never reach here: main has already resolved or dropped both.
        if (cmd.botApiReply !== undefined || 'panelContext' in cmd || (cmd.transactionId !== undefined && !isMatrixComposerSendTransactionId(cmd.transactionId))) {
          throw new Error('matrix_command_invalid')
        }
        const startedAt = Date.now()
        try {
          await preSendGuard(cmd.roomId)
        } catch (error) {
          emitSendDiagnostic({ roomId: cmd.roomId, operation: 'send', phase: 'trust', outcome: 'failed_terminal', error, code: matrixSdkErrorCode(error), attempts: 0, startedAt })
          throw error
        }
        const offered = detachedPendingEvents && 'appPanelContext' in cmd && !cmd.threadRootId &&
          !cmd.replyTo && !cmd.roomMention && !isPanelContextStart(cmd.body) &&
          !(cmd.transactionId && client.getRoom(cmd.roomId)?.getEventForTxnId(cmd.transactionId))
          ? cmd.appPanelContext
          : undefined

        const panelContext = offered ? await admittedPanelContext(cmd.roomId, offered) : undefined

        const room = joinedRoom(cmd.roomId)
        pruneDeliveredPendingEvents(room)
        let existingNotSent: MatrixEvent | undefined

        if (cmd.transactionId) {
          const ownUserId = client.getSafeUserId()
          const deliveredEvent = findDeliveredEventForTxn(room, cmd.transactionId, ownUserId)
          const candidate = room.getEventForTxnId(cmd.transactionId)
          const existingPending = candidate?.getSender() === ownUserId ? candidate : undefined
          if (deliveredEvent) {
            if (existingPending) { reconcileDeliveredPendingEvent(room, existingPending, deliveredEvent.getId()!) }
            emitSendDiagnostic({ roomId: cmd.roomId, operation: 'send', phase: 'precheck', outcome: 'recovered_already_delivered', event: deliveredEvent, attempts: 0, startedAt })
            snapshot()
            return deliveredEvent.getId()!
          }
          if (existingPending) {
            if (existingPending.status === EventStatus.QUEUED && client.scheduler && !isSchedulerTracked(existingPending)) {
              room.updatePendingEvent(existingPending, EventStatus.NOT_SENT)
            }
            if ([EventStatus.SENDING, EventStatus.ENCRYPTING, EventStatus.QUEUED].includes(existingPending.status!)) {
              snapshot()
              const inFlight = await awaitInFlightPendingEvent(room, existingPending, cmd.transactionId)
              if (inFlight.kind === 'delivered') {
                reconcileDeliveredPendingEvent(room, existingPending, inFlight.eventId)
                snapshot()
                return inFlight.eventId
              }
              const isPendingFail = inFlight.kind === 'not_sent' || inFlight.kind === 'timeout'
              const cause = inFlight.kind === 'not_sent' ? existingPending.error : undefined
              emitSendDiagnostic({
                roomId: cmd.roomId, operation: 'send', phase: inFlight.kind === 'not_sent' ? 'http' : 'scheduler',
                outcome: isPendingFail ? 'failed_pending' : 'failed_terminal', ...(cause !== undefined ? { error: cause } : {}),
                event: existingPending, code: isPendingFail ? 'matrix_send_failed_pending' : 'matrix_unsent_message_changed', startedAt
              })
              snapshot()
              throw isPendingFail
                ? new MatrixSdkSendError('matrix_send_failed_pending', cause !== undefined ? { cause } : undefined)
                : new Error('matrix_unsent_message_changed')
            }
            const existingId = existingPending.getId() ?? ''
            if (existingPending.status === EventStatus.NOT_SENT && (room.getPendingEvent(existingId) || room.findEventById(existingId) === existingPending)) {
              existingNotSent = existingPending

              // The message as first written, to the audience it was written for, or not at all.
              try {
                if (carriesPanelContext(existingPending)) {
                  await confirmPanelContextAudience(existingPending)

                  if (
                    stopped ||
                    (existingPending.status as EventStatus | null) !== EventStatus.NOT_SENT ||
                    room.getEventForTxnId(cmd.transactionId) !== existingPending
                  ) {
                    throw new Error('matrix_unsent_message_changed')
                  }
                }
              } catch (error) {
                emitSendDiagnostic({
                  roomId: cmd.roomId,
                  operation: 'send',
                  phase: 'precheck',
                  outcome: 'failed_terminal',
                  error,
                  event: existingPending,
                  code: matrixSdkErrorCode(error),
                  startedAt
                })

                throw error
              }
            }
          }
        }

        const roomMention = Boolean(cmd.roomMention && room.getType() === MATRIX_COMPANY_CHANNEL_TYPE && canMentionMatrixRoom(room, client.getSafeUserId()))
        const privateRecipient = companyPrivateCosRecipient(room, client.getSafeUserId())
        const mentions = [...new Set([...(cmd.mentions ?? []), ...(privateRecipient ? [privateRecipient] : [])])]
        const transaction: [transactionId?: string] = cmd.transactionId
          ? [cmd.transactionId]
          : detachedPendingEvents && matrixPendingEvents(room) ? [client.makeTxnId()] : []
        if (transaction[0]) { registerSendStartedAt(cmd.roomId, transaction[0], startedAt) }

        let sent: Promise<string>
        if (existingNotSent) {
          sendRetryState.delete(existingNotSent)
          sent = client.resendEvent(existingNotSent, room).then(r => r.event_id)
          snapshot()
        } else if (cmd.threadRootId) {
          sent = sendMatrixThreadReply(client, room, cmd.body, cmd.threadRootId, cmd.replyTo, mentions, roomMention, ...transaction)
        } else if (cmd.replyTo) {
          sent = sendMatrixReply(client, room, cmd.body, cmd.replyTo, mentions, roomMention, ...transaction)
        } else if (panelContext) {
          sent = sendMatrixPanelContextText(client, room, cmd.body, panelContext, mentions, ...transaction)
        } else if (mentions.length || roomMention || cmd.body.startsWith('$')) {
          sent = sendMatrixText(client, room, cmd.body, mentions, roomMention, ...transaction)
        } else {
          sent = client.sendTextMessage(cmd.roomId, cmd.body, ...transaction).then(r => r.event_id)
        }

        try {
          const deliveredId = await sent
          const [txnId] = transaction
          const event = existingNotSent ?? (txnId ? room.getEventForTxnId(txnId) : undefined)
          if (event) {
            reconcileDeliveredPendingEvent(room, event, deliveredId)
            const retryInfo = sendRetryState.get(event)
            if (retryInfo?.hadTransientRetry) {
              emitSendDiagnostic({ roomId: cmd.roomId, operation: 'send', phase: 'http', outcome: 'recovered_auto_retry', error: retryInfo.lastError, event, attempts: retryInfo.attempts + 1, startedAt })
              snapshot()
            } else if (existingNotSent) {
              snapshot()
            }
          }
          return deliveredId
        } catch (error) {
          const [txnId] = transaction
          const event = existingNotSent ?? (txnId ? room.getEventForTxnId(txnId) : undefined)
          return await recoverFailedSend(room, event, txnId, 'send', 'http', startedAt, error, Boolean(event), !existingNotSent)
        } finally {
          if (transaction[0]) { clearSendStartedAt(cmd.roomId, transaction[0]) }
        }
      }
      case 'forward': {
        const sourceRoom = joinedRoom(cmd.roomId)
        const targetRoom = joinedRoom(cmd.toRoomId)
        const sourceEvent = sourceRoom.findEventById(cmd.eventId)
        if (!sourceEvent || sourceEvent.getType() !== EventType.RoomMessage || sourceEvent.isRedacted() ||
            sourceEvent.isDecryptionFailure() || sourceEvent.status !== null ||
            Object.hasOwn(sourceEvent.getOriginalContent(), MATRIX_COMPANY_FILE) ||
            !targetRoom.maySendMessage() || appBotDmMarker(targetRoom, configuration.userId)) {
          throw new Error('matrix_forward_invalid')
        }
        const createBinding = (r: Room) => {
          const create = r.currentState.getStateEvents(EventType.RoomCreate, '')
          return create && !Array.isArray(create) ? companyRoomTargetBinding(create.getContent(), create.getSender()) : undefined
        }
        const sourceBinding = createBinding(sourceRoom)
        const targetBinding = createBinding(targetRoom)
        await memberLoader.complete(targetRoom, { force: true })
        const members = targetRoom.getMembers().filter(m => ['join', 'invite'].includes(m.membership ?? ''))
        const ownAssistant = matrixMembersComplete(targetRoom) && targetRoom.getType() === MATRIX_ASSISTANT_ROOM_TYPE &&
          members.length === 2 && members.some(m => m.userId === configuration.userId && m.membership === 'join')
        if (sourceBinding && sourceBinding.companyId !== targetBinding?.companyId && !ownAssistant) {
          throw new Error('matrix_forward_scope')
        }
        const sourceContent = shownContent(sourceEvent).content
        const content = matrixForwardContent(sourceContent)
        const orig = sourceEvent.getOriginalContent()
        if (Object.hasOwn(orig, MATRIX_GOOGLE_PROVENANCE_KEY) && !Object.hasOwn(content, MATRIX_GOOGLE_PROVENANCE_KEY)) {
          content[MATRIX_GOOGLE_PROVENANCE_KEY] = orig[MATRIX_GOOGLE_PROVENANCE_KEY]
        }
        const encryptedFile = matrixAttachmentMsgtype(content.msgtype) && Boolean(content.file)
        const plainFile = matrixAttachmentMsgtype(content.msgtype) && typeof content.url === 'string'
        const targetPlain = await confirmedPlainRoom(client, targetRoom)
        if (encryptedFile && targetPlain) { throw new Error('matrix_forward_encrypted_target') }
        if (plainFile && !(await confirmedPlainRoom(client, sourceRoom))) { throw new Error('matrix_forward_invalid') }
        await preSendGuard(cmd.toRoomId)
        if (plainFile && !targetPlain) {
          const media = await downloadMatrixAttachment(client, sourceContent, { plain: true })
          const encrypted = Attachment.encrypt(media.bytes)
          try {
            const upload = await uploadMatrixAttachment(client, new Uint8Array(encrypted.encryptedData), { type: 'application/octet-stream', includeFilename: false }, attachmentUploadDeadline)
            content.file = { ...JSON.parse(encrypted.mediaEncryptionInfo!), url: upload.content_uri }
            delete content.url
            const info: Record<string, unknown> = record(content.info) ? { ...content.info } : {}
            delete info.thumbnail_url
            delete info.thumbnail_info
            content.info = info
          } finally { encrypted.free() }
        }
        const txnId = await matrixForwardTransactionId(cmd.roomId, cmd.eventId, cmd.toRoomId, cmd.dialogNonce)
        return sendWithTransaction(client, cmd.toRoomId, txnId, () => client.sendEvent(cmd.toRoomId, EventType.RoomMessage, content as never, txnId))
      }
      case 'pollRead':
        return matrixPollCommand(client, joinedRoom(cmd.roomId), configuration.userId, cmd, changed)
      case 'pollCreate':
      case 'pollVote':
      case 'pollEnd':
      case 'locationSend': {
        const room = joinedRoom(cmd.roomId)
        await preSendGuard(cmd.roomId)
        if (cmd.kind !== 'locationSend') { return matrixPollCommand(client, room, configuration.userId, cmd, changed) }
        const geoUri = matrixGeoPoint(cmd.geoUri)
        if (!geoUri) { throw new Error('matrix_command_invalid') }
        const content = ContentHelpers.makeLocationContent(`Location: ${geoUri.slice(4)}`, geoUri, undefined, undefined, LocationAssetType.Pin)
        return client.sendEvent(cmd.roomId, EventType.RoomMessage, { ...content, msgtype: MsgType.Location, info: {} })
      }
      case 'attach': {
        await preSendGuard(cmd.roomId)
        const attachRoom = joinedRoom(cmd.roomId)
        if (cmd.bytes.byteLength > MATRIX_MAX_FILE_BYTES) { throw new Error('matrix_file_invalid') }
        if (cmd.matrixTransactionId !== undefined && !/^[A-Za-z0-9._-]{1,64}$/.test(cmd.matrixTransactionId)) { throw new Error('matrix_command_invalid') }
        const voice = matrixVoiceNote(cmd.voiceNote)
        if (cmd.voiceNote !== undefined && (!voice || !isMatrixOggOpus(cmd.bytes))) { throw new Error('matrix_file_invalid') }
        const attachMedia = matrixAttachMedia(cmd.media)
        if (cmd.media !== undefined && (!attachMedia || voice)) { throw new Error('matrix_command_invalid') }

        let transcriptionProvider
        if (voice && 'voiceNoteAssistant' in cmd) {
          await readAssistantRoom(client, { roomId: cmd.roomId, ownerId: configuration.userId, agentId: cmd.voiceNoteAssistant, forTurn: true }, isReady)
          const consent = await matrixVoiceConsent(client, cmd.voiceNoteAssistant, cmd.transcriptionProvider)
          if (consent.kind !== 'transcriptionAllowed') { return consent }
          if (!isReady()) { throw new MatrixSdkSendError('matrix_not_ready') }
          transcriptionProvider = consent.provider
        }

        const mimeType = voice ? MATRIX_VOICE_MIME : attachMedia ? attachMedia.mimeType : 'application/octet-stream'
        const info: Record<string, unknown> = voice
          ? { mimetype: MATRIX_VOICE_MIME, size: cmd.bytes.byteLength, duration: voice.duration }
          : attachMedia
            ? {
                mimetype: attachMedia.mimeType,
                size: cmd.bytes.byteLength,
                ...(attachMedia.width !== undefined && attachMedia.height !== undefined ? { w: attachMedia.width, h: attachMedia.height } : {}),
                ...(attachMedia.duration !== undefined ? { duration: attachMedia.duration } : {})
              }
            : { mimetype: 'application/octet-stream', size: cmd.bytes.byteLength }
        const media = voice
          ? { msgtype: MsgType.Audio as const, body: cmd.name, info, 'org.matrix.msc3245.voice': {}, 'org.matrix.msc1767.audio': voice, ...(transcriptionProvider ? { [MATRIX_VOICE_TRANSCRIPTION_PROFILE]: transcriptionProvider } : {}) }
          : attachMedia
            ? { msgtype: attachMedia.kind === 'image' ? (MsgType.Image as const) : (MsgType.Video as const), body: cmd.name, info }
            : { msgtype: MsgType.File as const, body: cmd.name, info }

        const isStillPlainRoom = async () => (await confirmedPlainRoom(client, joinedRoom(cmd.roomId))) && plainRoom(joinedRoom(cmd.roomId))

        const sendEncryptedFile = async () => {
          let encrypted: EncryptedAttachment | undefined
          let encryptedThumb: EncryptedAttachment | undefined
          try {
            encrypted = Attachment.encrypt(cmd.bytes)
            encryptedThumb = attachMedia?.thumbnail ? Attachment.encrypt(attachMedia.thumbnail.bytes) : undefined
            const upload = await uploadMatrixAttachment(client, new Uint8Array(encrypted.encryptedData), { type: 'application/octet-stream', includeFilename: false }, attachmentUploadDeadline)
            let eventInfo = info
            if (attachMedia?.thumbnail && encryptedThumb) {
              const thumbUpload = await uploadMatrixAttachment(client, new Uint8Array(encryptedThumb.encryptedData), { type: 'application/octet-stream', includeFilename: false }, attachmentUploadDeadline)
              eventInfo = {
                ...info,
                thumbnail_file: { ...JSON.parse(encryptedThumb.mediaEncryptionInfo!), url: thumbUpload.content_uri },
                thumbnail_info: { mimetype: attachMedia.thumbnail.mimeType, size: attachMedia.thumbnail.bytes.byteLength, w: attachMedia.thumbnail.width, h: attachMedia.thumbnail.height }
              }
            }
            return await client.sendEvent(cmd.roomId, EventType.RoomMessage, { ...media, info: eventInfo, file: { ...JSON.parse(encrypted.mediaEncryptionInfo!), url: upload.content_uri } } as never, cmd.matrixTransactionId)
          } finally {
            encryptedThumb?.free()
            encrypted?.free()
          }
        }

        const sendFile = async () => {
          if (!(await isStillPlainRoom()) || !plainRoom(joinedRoom(cmd.roomId))) { return sendEncryptedFile() }
          const upload = await uploadMatrixAttachment(client, new Uint8Array(cmd.bytes), { type: mimeType, includeFilename: false }, attachmentUploadDeadline)
          let eventInfo = info
          if (attachMedia?.thumbnail) {
            if (!(await isStillPlainRoom()) || !plainRoom(joinedRoom(cmd.roomId))) { return sendEncryptedFile() }
            const thumbUpload = await uploadMatrixAttachment(client, new Uint8Array(attachMedia.thumbnail.bytes), { type: attachMedia.thumbnail.mimeType, includeFilename: false }, attachmentUploadDeadline)
            eventInfo = {
              ...info,
              thumbnail_url: thumbUpload.content_uri,
              thumbnail_info: { mimetype: attachMedia.thumbnail.mimeType, size: attachMedia.thumbnail.bytes.byteLength, w: attachMedia.thumbnail.width, h: attachMedia.thumbnail.height }
            }
          }
          if (!(await isStillPlainRoom()) || !plainRoom(joinedRoom(cmd.roomId))) { return sendEncryptedFile() }
          return client.sendEvent(cmd.roomId, EventType.RoomMessage, { ...media, info: eventInfo, filename: cmd.name, url: upload.content_uri } as never, cmd.matrixTransactionId)
        }

        const attachStartedAt = Date.now()
        pruneDeliveredPendingEvents(attachRoom)
        if (!cmd.matrixTransactionId) { return (await sendFile()).event_id }
        try {
          return await sendWithTransaction(client, cmd.roomId, cmd.matrixTransactionId, sendFile)
        } catch (error) {
          return await recoverFailedSend(
            attachRoom,
            attachRoom.getEventForTxnId(cmd.matrixTransactionId),
            cmd.matrixTransactionId,
            'attach',
            'http',
            attachStartedAt,
            error,
            detachedPendingEvents && MATRIX_COMPOSER_ATTACH_TXN.test(cmd.matrixTransactionId)
          )
        }
      }
      case 'download': {
        const room = joinedRoom(cmd.roomId)
        const event = new MatrixEvent(await client.fetchRoomEvent(cmd.roomId, cmd.eventId))
        const plain = !event.isEncrypted() && (await confirmedPlainRoom(client, room))
        if (!plain) { await client.decryptEventIfNeeded(event) }
        if ((!plain && !event.isEncrypted()) || event.isDecryptionFailure() || event.isRedacted()) { throw new Error('matrix_file_unavailable') }
        const content = event.getContent()
        const media = matrixRichMedia(event.getType(), content)
        if (cmd.inline && (Object.hasOwn(content, MATRIX_COMPANY_FILE) || !['voice', 'sticker', 'image', 'video'].includes(media?.kind ?? ''))) {
          throw new Error('matrix_file_unavailable')
        }
        return downloadMatrixAttachment(client, media?.kind === 'sticker' ? { ...content, msgtype: MsgType.Image } : content, { plain })
      }
      case 'roomShared': {
        requireReady('matrix_room_shared_unavailable')
        const room = joinedRoom(cmd.roomId)
        return readMatrixRoomShared(client, { ...cmd, encrypted: !(await confirmedPlainRoom(client, room)) }, isReady)
      }
      case 'roomSharedThumbnail': {
        const room = joinedRoom(cmd.roomId)
        const event = new MatrixEvent(await client.fetchRoomEvent(cmd.roomId, cmd.eventId))
        const plain = !event.isEncrypted() && (await confirmedPlainRoom(client, room))
        if (!plain) { await client.decryptEventIfNeeded(event) }
        if ((!plain && !event.isEncrypted()) || event.isDecryptionFailure() || event.isRedacted()) { return null }
        return readMatrixRoomSharedThumbnail(client, event.getContent(), plain, { thumbnailOnly: cmd.thumbnailOnly === true })
      }
      case 'devices': return devices(cmd.userId)
      case 'verify': {
        await loadDeviceForVerification(crypto, cmd.userId, cmd.deviceId)
        const device = (await devices(cmd.userId)).find(d => d.deviceId === cmd.deviceId)
        if (!device?.fingerprint || device.fingerprint !== cmd.fingerprint) { throw new Error('matrix_fingerprint_mismatch') }
        await crypto.setDeviceVerified(cmd.userId, cmd.deviceId, true)
        return null
      }
      case 'retireDevice': await crypto.setDeviceVerified(cmd.userId, cmd.deviceId, false); return null
      case 'rotateOutboundKeys': joinedRoom(cmd.roomId); await crypto.forceDiscardSession(cmd.roomId); return null
      default: throw new Error('matrix_command_invalid')
    }
  }

  return {
    command,
    /** Current monotonic selection revision (for direct display port decision & pagination checks). */
    getSelectionRevision: () => selectionRevision,
    /**
     * Bounded personal-room pagination invoked directly by the validated human display port
     * (C4B-1 §3.4). Passes the caller's live activity predicate into `paginateTimeline` and
     * re-checks membership, readiness, and selection before and after pagination.
     */
    async paginatePersonalTimeline(targetRoomId: string, active: () => boolean): Promise<MatrixTimelinePage> {
      const selected = client.getRoom(targetRoomId)
      const guard = () => {
        if (stopped || !isReady() || roomId !== targetRoomId || !active()) {
          return false
        }

        const target = client.getRoom(targetRoomId)

        return Boolean(target && target === selected && target.getMyMembership() === 'join' &&
          target.getType() === undefined && target.currentState.getStateEvents(EventType.RoomCreate, '') &&
          !appBotDmMarker(target, configuration.userId))
      }

      if (!guard()) {
        throw new Error('matrix_timeline_unavailable')
      }

      const result = await paginateTimeline(targetRoomId, guard)

      if (!guard()) {
        throw new Error('matrix_timeline_unavailable')
      }

      return result.page
    },
    async renewed(): Promise<boolean> {
      if (stopped || !configuration.refreshToken) { return false }
      const result = await refreshOnce(client.getRefreshToken() ?? configuration.refreshToken)
      if (!result.ok || stopped) { return false }
      client.setAccessToken(result.accessToken)
      client.retryImmediately()
      return true
    },
    async stop() {
      stopped = true
      for (const cancel of [...appBotRoomWaits]) { cancel() }
      lateAssistantReconciliations.clear()
      syncHealth.dispose()
      keyRetry.stop()
      backupAvailability.stop()
      stopGoogleFence()
      stopUndecryptable()
      starter.stop()
      firstRun.stop()
      founderChat.stop()
      notesSelf.stop()
      profile.stop()
      presence.stop()
      shortcuts.dispose()
      security?.stop()
      agentIdentity.stop()
      ownerRecovery.stop()
      listener.stop()
      agentTasks.stop()
      notifications.stop()
      receipts.stop()
      for (const room of threadRooms) { forgetThreadRoom(room) }
      clearTimeout(dirtyTimer)
      clearTimeout(ephemeralTimer)
      clearTimeout(previewBackfillTimer)
      ephemeralTimer = undefined
      previewBackfillTimer = undefined
      retainedSelectedMessages = undefined
      for (const finish of recoveryWaits) { finish() }
      emptyTimelineInFlightRooms.clear()
      previewBackfillInFlight.clear()
      rememberedPreviews.clear()
      durablePreviews.clear()
      unpersistedPreviews.clear()
      departedRoomIds.clear()
      roomProjection.reset()
      client.off(ClientEvent.Event, handleClientEvent)
      client.stopClient()
      await Promise.all([previewStore?.close(), store.save(true)])
    }
  }
}
