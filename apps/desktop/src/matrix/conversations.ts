import {
  EventType,
  type MatrixClient,
  type MatrixEvent,
  MsgType,
  Preset,
  RelationType,
  type Room
} from 'matrix-js-sdk'

import { APP_UUID } from '../../shared/app-shortcuts'
import { decodeLookRoomAccountData, LOOK_ROOM_ACCOUNT_DATA_TYPE, type LookRoomAccountData } from '../../shared/look-pack'
import { MATRIX_CHAT_TITLE_MAX, MATRIX_GROUP_TOPIC_MAX, type MatrixMember, type MatrixRoom, type MatrixRoomPreview } from '../../shared/matrix'
import { appGroupBinding, MATRIX_APP_GROUP_BINDING, MATRIX_APP_GROUP_TYPE } from '../../shared/matrix-app-room'
import { isManagedSignupRoom, MATRIX_ASSISTANT_ROOM_TYPE, plainAgentRoom } from '../../shared/matrix-assistant-room'
import { companyChannelRoomBinding, companyConversationRoomBinding } from '../../shared/matrix-company-channel-room'
import {
  MATRIX_COMPANY_PRIVATE_COS_STATE_EVENT,
  matrixCompanyPrivateCosPowerLevels,
  matrixCompanyPrivateCosRoomBinding
} from '../../shared/matrix-company-private-cos-claim'
import { type MatrixModelChoice, readMatrixModelChoice } from '../../shared/matrix-model-choice'
import { MATRIX_MODEL_ACCOUNT_DATA, type MatrixEffort, type MatrixModelId, parseMatrixEffort, parseMatrixModel } from '../../shared/matrix-models'
import { matrixProfileMxc } from '../../shared/matrix-profile'

import { APP_BOT_DM_MARKER, appBotDmMarker, appBotDmUsable } from './app-bot-dm'
import { listedDirect } from './assistant-room'
import { matrixCallsFor } from './calls'
import { privateCosPresentationBinding } from './company-presentation-binding'
import { matrixInvitationSender } from './ignore'
import { matrixMarkedUnread } from './message-commands'
import { matrixReadableRoomName } from './person-name'
import { plainRoomAnswer } from './plain-room'
import { readRoomNotificationMode } from './room-notification-mode'
import { matrixMutedDirectMentions, matrixRoomDialogue, matrixRoomPreviewMatch, type MatrixRoomPreviewMatch, matrixRoomUnread } from './room-preview'
import { roomPredecessor, roomSuccessor } from './room-upgrade'
import { teamSpaceAccountKey, teamSpaceKey } from './team-space/keys'
import { $companyPrivateCos } from './team-space/private-cos-store'
import { matrixContiguousTimelineEvents, matrixRoomTimelineEvents } from './threads'
import { visibleNotificationCounts } from './voice-transcript-events'

declare module 'matrix-js-sdk' {
  interface RoomAccountDataEvents {
    'io.atum.model': MatrixModelChoice | { model?: MatrixModelId; effort?: MatrixEffort }
    'io.atum.title': { title?: string }
    'io.atum.chat.look': LookRoomAccountData
  }
}

export const MATRIX_TITLE_ACCOUNT_DATA = 'io.atum.title'

const stateEvent = (room: Room, type: string) => {
  const ev = room.currentState.getStateEvents(type, '')
  return ev && !Array.isArray(ev) ? ev : undefined
}

function legacyAppBotMoved(room: Room) {
  const v = room.getAccountData('io.atum.app_bot.legacy_moved')?.getContent<Record<string, unknown>>()
  if (!v || v.v !== 1 || typeof v.app_id !== 'string' || !APP_UUID.test(v.app_id) ||
    typeof v.bot_user_id !== 'string' || !/^@[^:\s]+:[^\s]+$/u.test(v.bot_user_id) ||
    typeof v.moved_at !== 'number' || !Number.isSafeInteger(v.moved_at) || v.moved_at < 0 || Object.keys(v).length !== 4) {
    return undefined
  }
  return { appId: v.app_id, botUserId: v.bot_user_id, movedAt: v.moved_at }
}

const cleanOneLine = (value: unknown) => typeof value === 'string' ? value.replace(/\p{Cc}/gu, ' ').trim().replace(/\s+/gu, ' ') : ''

export function matrixChatTitle(value: unknown): string | undefined {
  const title = cleanOneLine(value)
  return title && [...title].length <= MATRIX_CHAT_TITLE_MAX ? title : undefined
}

export function matrixGroupTopic(value: unknown): string | undefined {
  const topic = cleanOneLine(value)
  return topic ? [...topic].slice(0, MATRIX_GROUP_TOPIC_MAX).join('').trimEnd() : undefined
}

function oneLine(body: string, max = 60): string {
  const line = body.replace(/\s+/gu, ' ').trim()
  const chars = [...line]
  if (chars.length <= max) { return line }
  const cut = chars.slice(0, max).join('')
  const space = cut.lastIndexOf(' ')
  return `${(space > max / 2 ? cut.slice(0, space) : cut).trimEnd()}…`
}

function firstOwnLine(client: MatrixClient, room: Room): string | undefined {
  const events = room.getLiveTimeline().getEvents()
  if (events[0]?.getType() !== EventType.RoomCreate) { return undefined }
  const own = client.getUserId()
  for (const ev of events) {
    if (ev.getSender() !== own || ev.getType() !== EventType.RoomMessage || ev.isDecryptionFailure() || ev.isRelation(RelationType.Replace) || ev.isRedacted()) { continue }
    const content = ev.getContent()
    if (content.msgtype === MsgType.Text && typeof content.body === 'string' && content.body.trim()) { return oneLine(content.body) }
  }
  return undefined
}

export function canMentionMatrixRoom(room: Room, userId: string): boolean {
  if (room.getMyMembership() !== 'join') { return false }
  const member = room.getMember(userId)
  const notifications = stateEvent(room, EventType.RoomPowerLevels)?.getContent().notifications
  const threshold = notifications && typeof notifications === 'object' && !Array.isArray(notifications) ? Reflect.get(notifications, 'room') : undefined
  return Boolean(member && typeof threshold === 'number' && Number.isSafeInteger(threshold) && member.powerLevel >= threshold)
}

export function conversationMembers(room: Room, userId: string): MatrixMember[] {
  const own = room.getMember(userId)
  const creation = stateEvent(room, EventType.RoomCreate)
  const managerUserId = creation
    ? companyChannelRoomBinding(creation.getContent(), creation.getSender())?.managerUserId ??
      companyConversationRoomBinding(creation.getContent(), creation.getSender())?.managerUserId
    : undefined
  const joined = room.getMyMembership() === 'join'
  const mayRemove = joined && Boolean(own && room.currentState.hasSufficientPowerLevelFor('kick', own.powerLevel))
  const mayBan = joined && Boolean(own && room.currentState.hasSufficientPowerLevelFor('ban', own.powerLevel))

  return room.getMembers()
    .filter(m => m.userId !== managerUserId && ['join', 'invite', 'ban'].includes(m.membership ?? ''))
    .map(m => {
      const above = Boolean(own && m.userId !== userId && own.powerLevel > m.powerLevel)
      return {
        userId: m.userId, rawName: m.rawDisplayName, name: m.name, membership: m.membership ?? '',
        avatarMxc: matrixProfileMxc(m.getMxcAvatarUrl()),
        canRemove: Boolean(mayRemove && above && m.membership !== 'ban'),
        canBan: Boolean(mayBan && above && m.membership !== 'ban'),
        canUnban: Boolean(mayBan && mayRemove && above && m.membership === 'ban')
      }
    })
}

function directPeerAvatarMxc(room: Room, ownerId: string | null, direct: boolean, appGroup: unknown): string | null | undefined {
  if (!ownerId || !direct || room.getType() === MATRIX_ASSISTANT_ROOM_TYPE || appGroup) { return undefined }
  const members = room.getMembers().filter(m => ['join', 'invite'].includes(m.membership ?? ''))
  if (members.length !== 2 || !members.some(m => m.userId === ownerId)) { return undefined }
  const peer = members.find(m => m.userId !== ownerId)
  return peer ? matrixProfileMxc(peer.getMxcAvatarUrl()) : undefined
}

type FindRoomPreview = (redacted?: ReadonlySet<string>, accept?: (match: MatrixRoomPreviewMatch) => boolean) => MatrixRoomPreviewMatch | undefined

export function conversationRoom(
  client: MatrixClient,
  room: Room,
  roster?: {
    directRooms?: ReadonlySet<string>
    ignored?: ReadonlySet<string>
    plainConfirmed?: boolean
    encryptionPending?: boolean
    projectEvent?: (event: MatrixEvent) => MatrixEvent
    resolvePreview?: (find: FindRoomPreview) => MatrixRoomPreview | undefined
    pendingPreviewEvents?: MatrixEvent[]
  }
): MatrixRoom {
  const notificationMode = readRoomNotificationMode(client, room)
  const rawChoice = room.getAccountData(MATRIX_MODEL_ACCOUNT_DATA)?.getContent()
  const choice = readMatrixModelChoice(rawChoice)
  const order: unknown = room.tags['m.favourite']?.order
  const creation = stateEvent(room, EventType.RoomCreate)
  const companyChannel = creation ? companyChannelRoomBinding(creation.getContent(), creation.getSender()) : undefined
  const companyConversation = creation ? companyConversationRoomBinding(creation.getContent(), creation.getSender()) : undefined
  const companyRoomManagerUserId = companyChannel?.managerUserId ?? companyConversation?.managerUserId
  const privateCosClaims = room.currentState.getStateEvents(MATRIX_COMPANY_PRIVATE_COS_STATE_EVENT)
  const hasPrivateCosClaim = Array.isArray(privateCosClaims) ? privateCosClaims.length > 0 : Boolean(privateCosClaims)
  const privateCosMarker = stateEvent(room, MATRIX_COMPANY_PRIVATE_COS_STATE_EVENT)
  const companyPrivateCos = privateCosMarker
    ? matrixCompanyPrivateCosRoomBinding(room.getType(), privateCosMarker.getType(), privateCosMarker.getStateKey(), privateCosMarker.getContent())
    : undefined
  const historyVisibility = stateEvent(room, EventType.RoomHistoryVisibility)?.getContent()?.history_visibility
  const joinedBy = stateEvent(room, EventType.RoomJoinRules)?.getContent()?.join_rule
  const powerContent = stateEvent(room, EventType.RoomPowerLevels)?.getContent()
  const privateCosPower = powerContent ? matrixCompanyPrivateCosPowerLevels(powerContent) : undefined
  const roomVersion = creation?.getContent()?.room_version
  const roomAvatarMxc = companyChannel ? matrixProfileMxc(stateEvent(room, EventType.RoomAvatar)?.getContent()?.url) : undefined
  const appGroup = creation ? appGroupBinding(creation.getContent(), creation.getSender()) : undefined
  const own = client.getUserId()
  const inviterId = matrixInvitationSender(client, room)
  const inviterName = inviterId ? room.getMember(inviterId)?.rawDisplayName?.trim().slice(0, 200) : undefined
  const topic = matrixGroupTopic(stateEvent(room, EventType.RoomTopic)?.getContent()?.topic)
  const joined = room.getMyMembership() === 'join'
  const canName = Boolean(own && joined && room.currentState.maySendStateEvent(EventType.RoomName, own))
  const canTopic = Boolean(own && joined && room.currentState.maySendStateEvent(EventType.RoomTopic, own))
  const botChat = own ? appBotDmMarker(room, own) : null
  const direct = Boolean(room.getDMInviter()) || listedDirect(client, room.roomId, roster?.directRooms) ||
    Boolean(own && botChat && appBotDmUsable(room, own, botChat.appId, botChat.botUserId))
  const ignored = roster?.ignored ?? new Set(client.getIgnoredUsers())
  const timeline = room.getLiveTimeline()
  const timelineEvents = matrixRoomTimelineEvents(room, timeline, matrixContiguousTimelineEvents(timeline), roster?.directRooms)
  const counts = visibleNotificationCounts(room, own, timelineEvents, roster?.projectEvent)
  const successor = roomSuccessor(client, room)
  const predecessor = roomPredecessor(client, room)
  const encrypted = room.hasEncryptionStateEvent() || roster?.plainConfirmed === false
  const encryptionPending = encrypted && !room.hasEncryptionStateEvent() && roster?.encryptionPending === true

  const view: MatrixRoom = {
    id: room.roomId,
    name: matrixReadableRoomName(room.name),
    membership: room.getMyMembership(),
    ...(inviterId ? { inviterId } : {}),
    ...(inviterName && inviterName !== inviterId ? { inviterName } : {}),
    canSend: room.maySendMessage(),
    encrypted,
    ...(encryptionPending ? { encryptionPending: true as const } : {}),
    plainAgent: !encrypted && plainAgentRoom(room),
    roomType: room.getType(),
    ...(typeof roomVersion === 'string' ? { roomVersion } : {}),
    ...(typeof joinedBy === 'string' ? { joinRule: joinedBy } : {}),
    ...(typeof historyVisibility === 'string' ? { historyVisibility } : {}),
    ...(privateCosPower ? { powerLevels: privateCosPower } : {}),
    ...(companyChannel ? { companyChannel: { companyId: companyChannel.companyId, channelId: companyChannel.channelId, managerUserId: companyChannel.managerUserId }, roomAvatarMxc } : {}),
    ...(companyConversation ? { companyConversation: { companyId: companyConversation.companyId, conversationId: companyConversation.conversationId, managerUserId: companyConversation.managerUserId } } : {}),
    ...(companyPrivateCos ? { companyPrivateCos } : {}),
    ...(hasPrivateCosClaim && !companyPrivateCos ? { companyPrivateCosClaim: true as const } : {}),
    appGroup,
    legacyAppBotMoved: legacyAppBotMoved(room),
    unreadNotifications: counts.unreadNotifications,
    highlights: (companyChannel || companyConversation) && notificationMode?.mode === 'nothing' && own
      ? matrixMutedDirectMentions(room, own, ignored, timelineEvents, roster?.projectEvent)
      : counts.highlights,
    ...(companyChannel && own && canMentionMatrixRoom(room, own) ? { canMentionRoom: true } : {}),
    unread: own ? matrixRoomUnread(room, own, ignored, timelineEvents, roster?.projectEvent) : false,
    favourite: Object.hasOwn(room.tags, 'm.favourite'),
    favouriteOrder: typeof order === 'number' && Number.isFinite(order) && order >= 0 && order <= 1 ? order : undefined,
    ...(Object.hasOwn(room.tags, 'm.lowpriority') ? { lowPriority: true } : {}),
    lastActiveAt: joined ? creation?.getTs() : room.getLastActiveTimestamp(),
    direct,
    ...(direct ? { peerAvatarMxc: directPeerAvatarMxc(room, own, direct, appGroup) } : {}),
    canInvite: room.getType() !== MATRIX_ASSISTANT_ROOM_TYPE && joined && room.canInvite(client.getSafeUserId()),
    ...(topic ? { topic } : {}),
    ...(successor ? { successor } : {}),
    ...(predecessor ? { predecessor } : {}),
    ...(canName ? { canName: true as const } : {}),
    ...(canTopic ? { canTopic: true as const } : {}),
    participants: room.getMembers()
      .filter(m => m.userId !== companyRoomManagerUserId && (room.getType() !== MATRIX_ASSISTANT_ROOM_TYPE || m.membership === 'join' || m.membership === 'invite'))
      .map(m => ({ userId: m.userId, membership: m.membership ?? '' })),
    modelChoice: choice,
    modelChoiceInvalid: rawChoice !== undefined && !choice ? true : undefined,
    model: choice?.source === 'atum' ? parseMatrixModel(choice.model) : undefined,
    effort: choice?.source === 'atum' ? parseMatrixEffort(choice.effort) : undefined,
    title: matrixChatTitle(room.getAccountData(MATRIX_TITLE_ACCOUNT_DATA)?.getContent()?.title),
    look: decodeLookRoomAccountData(room.getAccountData(LOOK_ROOM_ACCOUNT_DATA_TYPE)?.getContent()),
    firstLine: room.getType() === MATRIX_ASSISTANT_ROOM_TYPE ? firstOwnLine(client, room) : undefined,
    createdAt: creation?.getTs(),
    ...(notificationMode ? { notificationMode } : {}),
    muted: notificationMode?.mode === 'nothing',
    ...(matrixMarkedUnread(room) ? { markedUnread: true } : {})
  }

  const peer = own && view.roomType === undefined && view.participants?.length === 2
    ? view.participants.find(m => m.userId !== own)?.userId
    : undefined
  const dialogue = view.roomType === MATRIX_ASSISTANT_ROOM_TYPE || (peer && !botChat && isManagedSignupRoom(view, own ?? undefined, peer))
    ? matrixRoomDialogue(room, timelineEvents)
    : undefined
  const companyAgent = companyPrivateCos && own
    ? privateCosPresentationBinding(
        $companyPrivateCos.get()[teamSpaceKey(teamSpaceAccountKey({ userId: own, deviceId: client.getDeviceId() ?? '' }), companyPrivateCos.companyId)],
        view
      )?.agentUserId
    : undefined
  const previewEvents = roster?.pendingPreviewEvents?.length ? [...timelineEvents, ...roster.pendingPreviewEvents] : timelineEvents
  const find: FindRoomPreview = (redacted, accept) => own
    ? matrixRoomPreviewMatch(room, own, ignored, previewEvents, companyAgent, roster?.projectEvent, redacted, accept)
    : undefined
  const preview = roster?.resolvePreview ? roster.resolvePreview(find) : find()?.preview

  return { ...view, ...(dialogue ? { dialogue } : {}), ...(preview ? { preview, lastActiveAt: preview.at } : {}) }
}

export function personalGroupStateAllowed(client: MatrixClient, room: Room, type: EventType.RoomName | EventType.RoomTopic): boolean {
  const own = client.getUserId()
  const view = conversationRoom(client, room)
  return Boolean(
    own && view.membership === 'join' && !view.direct && !view.roomType && !view.plainAgent && !view.appGroup &&
    !view.companyChannel && !view.companyConversation && !view.companyPrivateCos && !view.companyPrivateCosClaim &&
    !appBotDmMarker(room, own) && room.currentState.maySendStateEvent(type, own)
  )
}

export function joinedConversation(client: MatrixClient, roomId: string): Room {
  const room = client.getRoom(roomId)
  if (!room || room.getMyMembership() !== 'join') { throw new Error('matrix_encrypted_room_required') }
  return room
}

export async function agentPostRoom(client: Pick<MatrixClient, 'getCrypto'>, room: Room | null | undefined, group?: boolean): Promise<boolean | undefined> {
  if (room?.getMyMembership() !== 'join') { return false }
  if (room.hasEncryptionStateEvent()) { return true }
  const plain = await plainRoomAnswer(client, room)
  if (plain === false || plainAgentRoom(room) || group === true) { return true }
  return plain === undefined ? undefined : false
}

export async function requireAgentPostRoom(client: Pick<MatrixClient, 'getCrypto'>, room: Room | null | undefined, group?: boolean): Promise<Room> {
  const admitted = await agentPostRoom(client, room, group)
  if (admitted === undefined) { throw new Error('matrix_operation_failed') }
  if (!admitted || !room) { throw new Error('matrix_encrypted_room_required') }
  return room
}

type ConversationKind = 'assistant' | 'app_bot' | 'direct' | 'group' | 'app_pair' | 'app_group'
const PLAIN_HISTORY: Record<ConversationKind, 'invited' | 'shared'> = {
  assistant: 'invited', app_bot: 'invited', direct: 'shared', group: 'shared', app_pair: 'invited', app_group: 'shared'
}

export async function createConversation(
  client: MatrixClient,
  input: {
    name: string
    invite: string[]
    direct?: boolean
    appPair?: boolean
    /** Correlate an early m.room.create with its own bot DM request, before initial state syncs. */
    botDmCreateId?: string
    /** Trusted lifecycle bootstrap only: when the agent creates the room, its
     * owner must receive room-administration power in the create transaction. */
    ownerAdmin?: string
    initialState?: Array<{ type: string; state_key: string; content: Record<string, unknown> }>
  },
  assistant = false,
  appGroup?: string
) {
  const invite = [...new Set(input.invite)]
  if (
    invite.some(id => id === client.getUserId()) ||
    (input.direct && invite.length !== 1) ||
    (assistant && !input.direct) ||
    (appGroup !== undefined && (assistant || input.direct || invite.length !== 1 || invite[0] !== appGroup)) ||
    (input.appPair && (assistant || !input.direct || appGroup !== undefined || input.initialState !== undefined)) ||
    (input.ownerAdmin !== undefined && (!assistant || !input.direct || invite.length !== 1 || invite[0] !== input.ownerAdmin))
  ) {
    throw new Error('matrix_invite_invalid')
  }

  const kind: ConversationKind = assistant ? 'assistant' : appGroup !== undefined ? 'app_group' : input.appPair ? 'app_pair' :
    input.initialState?.some(s => s.type === APP_BOT_DM_MARKER && s.state_key === '') ? 'app_bot' : input.direct ? 'direct' : 'group'

  const created = await client.createRoom({
    ...(input.direct ? {} : { name: input.name }),
    invite,
    is_direct: input.direct === true,
    preset: Preset.PrivateChat,
    ...(kind === 'app_bot' && input.botDmCreateId ? { creation_content: { [APP_BOT_DM_MARKER]: input.botDmCreateId } } : {}),
    ...(assistant ? { creation_content: { type: MATRIX_ASSISTANT_ROOM_TYPE } } : {}),
    ...(input.ownerAdmin ? { power_level_content_override: { users: { [client.getUserId()!]: 100, [input.ownerAdmin]: 100 } } } : {}),
    ...(appGroup ? { creation_content: { type: MATRIX_APP_GROUP_TYPE, [MATRIX_APP_GROUP_BINDING]: { app: appGroup } } } : {}),
    initial_state: [
      { type: EventType.RoomHistoryVisibility, state_key: '', content: { history_visibility: PLAIN_HISTORY[kind] } },
      { type: EventType.RoomGuestAccess, state_key: '', content: { guest_access: 'forbidden' } },
      ...(input.initialState ?? [])
    ]
  })
  if (kind === 'direct' || kind === 'group') { await matrixCallsFor(client)?.roomCreated(created.room_id, invite) }
  return created
}

export async function rememberDirectConversation(client: MatrixClient, userId: string, roomId: string, active: () => boolean = () => true) {
  const current = (await client.getAccountDataFromServer(EventType.Direct)) ?? {}
  if (!active()) { return }
  const rooms = Array.isArray(current[userId]) ? current[userId] : []
  await client.setAccountData(EventType.Direct, { ...current, [userId]: [...new Set([...rooms, roomId])] })
}

export async function changeConversationMembership(
  client: MatrixClient,
  input: { kind: 'invite' | 'removeMember' | 'ban' | 'unban'; roomId: string; userId: string }
) {
  const room = joinedConversation(client, input.roomId)
  const ownId = client.getSafeUserId()
  if (input.kind === 'invite') {
    if (!room.canInvite(ownId) || input.userId === ownId) { throw new Error('matrix_invite_denied') }
    await client.invite(input.roomId, input.userId)
    return
  }
  const member = conversationMembers(room, ownId).find(m => m.userId === input.userId)
  const allowed = input.kind === 'ban' ? member?.canBan : input.kind === 'unban' ? member?.canUnban : member?.canRemove
  if (!allowed) { throw new Error('matrix_remove_denied') }
  if (input.kind === 'ban') { await client.ban(input.roomId, input.userId) }
  else if (input.kind === 'unban') { await client.unban(input.roomId, input.userId) }
  else { await client.kick(input.roomId, input.userId) }
}
