import { EventType, type MatrixClient, type MatrixEvent, MatrixEventEvent, MsgType, type Room, RoomEvent } from 'matrix-js-sdk'
import type { IRoomTimelineData } from 'matrix-js-sdk/lib/models/event-timeline-set'

import type { DesktopLocale } from '../../shared/desktop-locale'
import {
  MATRIX_NOTIFICATION_BODY_MAX,
  MATRIX_NOTIFICATION_PUSH_PREVIEW_MAX,
  MATRIX_NOTIFICATION_SUBTITLE_MAX,
  MATRIX_NOTIFICATION_TITLE_MAX,
  type MatrixNotificationHint
} from '../../shared/matrix'
import { isCanonicalMatrixRoomId } from '../../shared/matrix-app-bot-dm'
import { MATRIX_ASSISTANT_ROOM_TYPE } from '../../shared/matrix-assistant-room'
import {
  MATRIX_COMPANY_CHANNEL_TYPE,
  MATRIX_COMPANY_CONVERSATION_TYPE
} from '../../shared/matrix-company-channel-room'
import {
  isCompanyPrivateCosClaim,
  MATRIX_COMPANY_PRIVATE_COS_STATE_EVENT
} from '../../shared/matrix-company-private-cos-claim'
import type { MatrixDisplayPreferences } from '../../shared/matrix-display-preferences'
import type { MatrixNotificationPolicyContent } from '../../shared/matrix-notification-policy'
import { sanitizeMatrixNotificationText } from '../../shared/matrix-notification-text'
import { isVoiceTranscriptNoticeContent } from '../../shared/matrix-voice-transcript'

import { isOfficialAppBotUser } from './app-bots/bot-api'
import { matrixEventAttentionKind, matrixEventThreadRoot } from './attention'
import { isCaptureRoom } from './capture-room'
import { MATRIX_TITLE_ACCOUNT_DATA, matrixChatTitle } from './conversations'
import { parseMatrixBotApiEvent, shownContent } from './message'
import { isOpaqueMatrixId, matrixPersonName, matrixReadableRoomName } from './person-name'
import { readRoomNotificationMode } from './room-notification-mode'

const PRIVATE_COS_NOTIFICATION_ROOM_LIMIT = 1_000

type AttachmentPreviewKind = 'image' | 'video' | 'audio' | 'file' | 'location'

const ATTACHMENT_LABELS: Record<DesktopLocale, Record<AttachmentPreviewKind, string>> = {
  en: {
    image: 'Sent a photo',
    video: 'Sent a video',
    audio: 'Sent a voice message',
    file: 'Sent a file',
    location: 'Sent a location'
  },
  vi: {
    image: 'Đã gửi một ảnh',
    video: 'Đã gửi một video',
    audio: 'Đã gửi một tin nhắn thoại',
    file: 'Đã gửi một tệp',
    location: 'Đã gửi một vị trí'
  },
  ja: {
    image: '写真を送信しました',
    video: '動画を送信しました',
    audio: 'ボイスメッセージを送信しました',
    file: 'ファイルを送信しました',
    location: '位置情報を送信しました'
  },
  zh: {
    image: '发送了一张照片',
    video: '发送了一段视频',
    audio: '发送了一条语音消息',
    file: '发送了一个文件',
    location: '发送了一个位置'
  },
  'zh-hant': {
    image: '傳送了一張相片',
    video: '傳送了一段影片',
    audio: '傳送了一則語音訊息',
    file: '傳送了一個檔案',
    location: '傳送了一個位置'
  }
}

export interface MatrixNotificationContext {
  displayPreferences?: () => MatrixDisplayPreferences | undefined
  directRooms?: () => ReadonlySet<string>
}

function withoutReplyFallback(body: string): string {
  const lines = body.replace(/\r\n?/gu, '\n').split('\n')
  let start = 0

  while (start < lines.length && lines[start]!.startsWith('>')) {
    start++
  }

  return start > 0 && start < lines.length && !lines[start]!.trim() ? lines.slice(start + 1).join('\n') : body
}

function senderDisplayName(room: Room | null | undefined, sender: string): string | undefined {
  const memberName = matrixPersonName(room?.getMember(sender)?.name, sender)
  const raw = memberName ?? (isOpaqueMatrixId(sender) ? undefined : /^@([^:]+):/u.exec(sender)?.[1])

  return sanitizeMatrixNotificationText(raw, MATRIX_NOTIFICATION_TITLE_MAX)
}

function roomDisplayName(room: Room | null | undefined): string | undefined {
  if (!room) {
    return undefined
  }

  const custom = matrixChatTitle(room.getAccountData(MATRIX_TITLE_ACCOUNT_DATA)?.getContent()?.title)

  if (custom) {
    return sanitizeMatrixNotificationText(custom, MATRIX_NOTIFICATION_SUBTITLE_MAX)
  }

  if (!room.name || room.name === room.roomId || room.name === 'Empty room') {
    return undefined
  }

  const readable = matrixReadableRoomName(room.name)

  return sanitizeMatrixNotificationText(readable, MATRIX_NOTIFICATION_SUBTITLE_MAX)
}

/** Fail-closed preview body builder for OS notifications. Returns `undefined` whenever
 * previews are not explicitly enabled, decryption failed, the room is Private CoS,
 * or the payload contains encrypted/unsupported fields. */
export function buildMatrixNotificationPreviewBody(
  event: MatrixEvent,
  options: {
    displayPreferences?: MatrixDisplayPreferences
    privateCos?: boolean
    room?: Room
  }
): string | undefined {
  if (
    options.privateCos ||
    options.displayPreferences?.notificationPreviews?.value !== true ||
    event.isDecryptionFailure() ||
    event.isRedacted() ||
    event.getType() !== EventType.RoomMessage
  ) {
    return undefined
  }

  // Validate any replacement (including server-bundled edits) before reading effective content.
  if (
    isVoiceTranscriptNoticeContent(event.getOriginalContent()) ||
    isVoiceTranscriptNoticeContent(event.getContent())
  ) {
    return undefined
  }

  const { content: rawContent } = shownContent(event, options.room)

  if (
    !rawContent ||
    typeof rawContent !== 'object' ||
    Array.isArray(rawContent) ||
    isVoiceTranscriptNoticeContent(rawContent) ||
    'ciphertext' in rawContent ||
    'algorithm' in rawContent ||
    'session_id' in rawContent ||
    'sender_key' in rawContent
  ) {
    return undefined
  }

  const locale: DesktopLocale = options.displayPreferences.language?.value ?? 'vi'
  const labels = ATTACHMENT_LABELS[locale] ?? ATTACHMENT_LABELS.vi
  const msgtype = rawContent.msgtype

  if (msgtype === MsgType.Image) {
    return labels.image
  }

  if (msgtype === MsgType.Video) {
    return labels.video
  }

  if (msgtype === MsgType.Audio) {
    return labels.audio
  }

  if (msgtype === MsgType.File) {
    return labels.file
  }

  if (msgtype === MsgType.Location) {
    return labels.location
  }

  if (msgtype === MsgType.Text || msgtype === MsgType.Notice || msgtype === MsgType.Emote) {
    if (typeof rawContent.body !== 'string') {
      return undefined
    }

    const relation = rawContent['m.relates_to'] as { 'm.in_reply_to'?: unknown } | undefined
    const unwrapped = relation?.['m.in_reply_to'] ? withoutReplyFallback(rawContent.body) : rawContent.body

    return sanitizeMatrixNotificationText(unwrapped, MATRIX_NOTIFICATION_BODY_MAX)
  }

  return undefined
}

/**
 * An app bot's Bot API 1.2 delivery wishes (`notify`, `push_preview`), read only from a plain
 * event in a plain room whose rich block is bound to its own valid v1 metadata. The SDK does not
 * know the catalog: native applies these only after matching the sender to a catalog app's bot.
 */
export function matrixBotApiNotificationHint(
  event: MatrixEvent,
  room: Room | null | undefined,
  displayPreferences: MatrixDisplayPreferences | undefined
): MatrixNotificationHint['botApi'] | undefined {
  const sender = event.getSender()

  if (
    !sender ||
    !isOfficialAppBotUser(sender) ||
    event.isEncrypted() ||
    event.isRedacted() ||
    event.isDecryptionFailure() ||
    event.getType() !== EventType.RoomMessage ||
    !room ||
    room.hasEncryptionStateEvent()
  ) {
    return undefined
  }

  const { shown, botApi } = parseMatrixBotApiEvent(event, undefined, room)
  const rich = shown.replacementEncrypted ? undefined : botApi?.rich

  if (!rich) {
    return undefined
  }

  const pushPreview =
    displayPreferences?.notificationPreviews?.value === true
      ? sanitizeMatrixNotificationText(rich.pushPreview, MATRIX_NOTIFICATION_PUSH_PREVIEW_MAX)
      : undefined

  return { sender, silent: rich.notify === 'silent', ...(pushPreview ? { pushPreview } : {}) }
}

/** Strictly bounded trusted-host projection; an invalid update leaves the SDK's prior set intact. */
export function matrixCompanyPrivateCosNotificationRoomIds(value: unknown): Set<string> | undefined {
  if (!Array.isArray(value) || value.length > PRIVATE_COS_NOTIFICATION_ROOM_LIMIT ||
    value.some(roomId => !isCanonicalMatrixRoomId(roomId))) {
    return undefined
  }

  return new Set(value)
}

/** The SDK admits deliveries. Atum can suppress their presentation further.
 * Late decryption may finish a live candidate without alerting for recovered history. */
export function watchMatrixNotifications(
  client: MatrixClient,
  ready: () => boolean,
  offer: (hint: MatrixNotificationHint) => void,
  policy?: () => MatrixNotificationPolicyContent | undefined,
  privateCosBoundRoom?: (roomId: string) => boolean,
  context?: MatrixNotificationContext
) {
  const candidates = new WeakSet<MatrixEvent>()
  const delivered = new Set<string>()
  let stopped = false

  function incoming(event: MatrixEvent) {
    const sender = event.getSender()

    return (
      !stopped &&
      ready() &&
      event.status === null &&
      !event.isRedacted() &&
      Boolean(sender && sender !== client.getUserId() && !client.isUserIgnored(sender)) &&
      client.getRoom(event.getRoomId())?.getMyMembership() === 'join'
    )
  }

  function deliver(event: MatrixEvent) {
    if (
      !candidates.has(event) ||
      !incoming(event) ||
      event.isDecryptionFailure() ||
      event.getType() !== EventType.RoomMessage
    ) {
      return
    }

    // Edits are not new messages. Replies and genuine threads still may notify,
    // according to the user's SDK push rules.
    if (event.getContent()['m.relates_to']?.rel_type === 'm.replace') {
      candidates.delete(event)

      return
    }

    // Voice transcript sidecar notices (`atum.voice-transcript/1`) are fail-closed
    // suppressed from desktop notifications regardless of version or payload validity.
    if (
      isVoiceTranscriptNoticeContent(event.getOriginalContent()) ||
      isVoiceTranscriptNoticeContent(event.getContent())
    ) {
      candidates.delete(event)

      return
    }

    const roomId = event.getRoomId(),
      eventId = event.getId(),
      sender = event.getSender()

    if (!roomId || !eventId || !sender || eventId.startsWith('~') || delivered.has(eventId)) {
      return
    }

    const room = client.getRoom(roomId)

    if (isCaptureRoom(client, room)) {
      candidates.delete(event)

      return
    }

    const privateCosEvents = room?.currentState.getStateEvents(MATRIX_COMPANY_PRIVATE_COS_STATE_EVENT)
    const privateCosClaim = Array.isArray(privateCosEvents)
      ? privateCosEvents.length > 0
      : Boolean(privateCosEvents)
    const isPrivateCos = Boolean(
      privateCosBoundRoom?.(roomId) ||
      isCompanyPrivateCosClaim(privateCosClaim ? { companyPrivateCosClaim: true } : undefined)
    )

    // Private CoS messages stay inside their authenticated company DM. Treat every marker
    // state key as a claim; only the empty key is trusted elsewhere for classification.
    if (isPrivateCos) {
      candidates.delete(event)

      return
    }

    const actions = client.getPushActionsForEvent(event, true)

    if (!actions?.notify) {
      candidates.delete(event)

      return
    }

    const currentPolicy = policy?.()

    if (
      currentPolicy && room &&
      [MATRIX_COMPANY_CHANNEL_TYPE, MATRIX_COMPANY_CONVERSATION_TYPE].includes(room.getType() ?? '')
    ) {
      const root = matrixEventThreadRoot(event)
      const thread = root ? currentPolicy.threadOverrides[roomId]?.[root] ?? currentPolicy.accountLevel : undefined
      const legacyLevel = currentPolicy.channelOverrides[roomId]

      const legacy = legacyLevel && readRoomNotificationMode(client, room)?.mode === 'inherit'
        ? legacyLevel
        : undefined

      if (thread === 'nothing' || legacy === 'nothing' ||
        ((thread === 'mentions' || legacy === 'mentions') &&
          !matrixEventAttentionKind(event, room, client.getSafeUserId()))) {
        candidates.delete(event)

        return
      }
    }

    candidates.delete(event)
    delivered.add(eventId)

    if (delivered.size > 256) {
      delivered.delete(delivered.values().next().value!)
    }

    const senderName = senderDisplayName(room, sender)
    const roomName = roomDisplayName(room)
    const activeMembers = room
      ? room.getMembers().filter(member => member.membership === 'join' || member.membership === 'invite').length
      : 0
    const isDirect = Boolean(
      room && (
        room.getDMInviter() ||
        context?.directRooms?.().has(room.roomId) ||
        room.getType() === MATRIX_ASSISTANT_ROOM_TYPE
      )
    )
    const isMultiPersonOrChannel = Boolean(
      room && (
        room.getType() === MATRIX_COMPANY_CHANNEL_TYPE ||
        activeMembers > 2 ||
        (!isDirect && Boolean(roomName))
      )
    )
    const title = senderName ?? roomName
    const subtitle = isMultiPersonOrChannel && senderName && roomName && roomName !== senderName ? roomName : undefined
    const displayPreferences = context?.displayPreferences?.()

    const body = buildMatrixNotificationPreviewBody(event, {
      displayPreferences,
      privateCos: isPrivateCos,
      room: room ?? undefined
    })

    const botApi = matrixBotApiNotificationHint(event, room, displayPreferences)

    try {
      offer({
        roomId,
        eventId,
        sound: Boolean(actions.tweaks.sound),
        ...(title ? { title } : {}),
        ...(subtitle ? { subtitle } : {}),
        ...(body ? { body } : {}),
        ...(botApi ? { botApi } : {})
      })
    } catch {
      // A retired/unsupported native host must not break SDK timeline handling.
    }
  }

  const timeline = (
    event: MatrixEvent,
    _room: unknown,
    toStart: boolean | undefined,
    removed: boolean,
    data: IRoomTimelineData
  ) => {
    if (toStart || removed || !data?.liveEvent || !incoming(event)) {
      return
    }

    candidates.add(event)
    deliver(event)
  }

  client.on(RoomEvent.Timeline, timeline)
  client.on(MatrixEventEvent.Decrypted, deliver)

  return {
    stop() {
      stopped = true
      delivered.clear()
      client.off(RoomEvent.Timeline, timeline)
      client.off(MatrixEventEvent.Decrypted, deliver)
    }
  }
}
