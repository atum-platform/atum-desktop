import type { AppDescriptor } from '../../shared/app-catalog'
import type { MatrixAgentView, MatrixRoom, MatrixSnapshot } from '../../shared/matrix'
import { isAssistantRoom } from '../../shared/matrix-assistant-room'
import { isTeamSpaceRoom } from '../../shared/matrix-company-channel-room'
import type { MatrixFounderView } from '../../shared/matrix-founder'
import { matrixNotesSelfKnownRoom } from '../../shared/matrix-notes-self'

import { appRoster } from './app-roster'
import { founderRoom, isFounderAccount } from './founder/roster-founder'
import { primaryAgent } from './room-agent'
import { sortConversations } from './room-navigation'

export interface MatrixRosterAgentGroup { agent: MatrixAgentView; rooms: MatrixRoom[] }
export interface MatrixRosterApp { app: AppDescriptor; room?: MatrixRoom }
export interface MatrixRosterProjection {
  groups: MatrixRosterAgentGroup[]; rest: MatrixRoom[]; requests: MatrixRoom[]
  notesSelf?: MatrixRoom; founder?: MatrixRoom; founderDraft?: MatrixFounderView; apps?: MatrixRosterApp[]
}

const newestFirst = (a: MatrixRoom, b: MatrixRoom) => (b.lastActiveAt ?? 0) - (a.lastActiveAt ?? 0) || a.id.localeCompare(b.id)

export const isAppBotRoom = (room: MatrixRoom, app: AppDescriptor) =>
  Boolean(app.bot && room.appBot?.appId === app.app_id && room.appBot.botUserId === app.bot.user_id)

export const matrixLocalpart = (userId: string) => /^@([^:]+):/u.exec(userId)?.[1] || ''

export function matrixRosterAgentName(agent: MatrixAgentView, defaultName: string): string {
  const name = agent.name?.trim()
  const local = matrixLocalpart(agent.userId).replace(/^(?:user|agent|app|service|system)-[0-9a-f]{16,}$/u, '')
  return name || (agent.isDefault ? defaultName : local || defaultName)
}

export function matrixPrimaryAgentName(snapshot: MatrixSnapshot, defaultName: string): string {
  const primary = primaryAgent(snapshot)
  return primary ? matrixRosterAgentName(primary, defaultName) : defaultName
}

export const normalizeMatrixRosterQuery = (value: string) =>
  value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/đ/gu, 'd').trim().replace(/\s+/gu, ' ')

export function filterMatrixRoster(
  projection: MatrixRosterProjection,
  query: string,
  defaultName: string,
  founderNames: readonly string[] = [],
  appName: (app: AppDescriptor) => string = app => app.bot?.display_name ?? app.app,
  roomHandle: (room: MatrixRoom) => string | undefined = () => undefined,
  agentHandle: (agent: MatrixAgentView) => string | undefined = () => undefined
): MatrixRosterProjection {
  const normalized = normalizeMatrixRosterQuery(query.replace(/^@/u, ''))
  if (!normalized) { return projection }
  const matches = (name: string) => normalizeMatrixRosterQuery(name.replace(/^@/u, '')).includes(normalized)
  const roomMatches = (room: MatrixRoom) => [room.title, room.firstLine, room.name, roomHandle(room)].some(n => n && matches(n))

  const groups = projection.groups.flatMap(g => {
    const h = agentHandle(g.agent)
    if (matches(matrixRosterAgentName(g.agent, defaultName)) || Boolean(h && matches(h))) { return [g] }
    const rooms = g.rooms.filter(roomMatches)
    return rooms.length > 0 ? [{ ...g, rooms }] : []
  })
  const founder = projection.founder && (founderNames.some(matches) || roomMatches(projection.founder)) ? projection.founder : undefined
  const founderDraft = !founder && projection.founderDraft && founderNames.some(matches) ? projection.founderDraft : undefined
  const apps = (projection.apps ?? []).filter(({ app, room }) =>
    matches(appName(app)) || Boolean(app.bot?.handle && matches(app.bot.handle)) || Boolean(room && !room.appBot?.hidden && roomMatches(room))
  )
  return {
    groups, rest: projection.rest.filter(roomMatches), requests: projection.requests.filter(roomMatches),
    ...(projection.notesSelf ? { notesSelf: projection.notesSelf } : {}),
    ...(founder ? { founder } : {}), ...(founderDraft ? { founderDraft } : {}), ...(apps.length > 0 ? { apps } : {})
  }
}

export const isAgentHistoryRoom = (room: MatrixRoom, ownerId: string | undefined, agent: MatrixAgentView) =>
  room.agentPrincipal === agent.principal && isAssistantRoom(room, ownerId, agent.userId)

export function projectMatrixRoster(snapshot: MatrixSnapshot): MatrixRosterProjection {
  const ownerId = snapshot.identity?.userId
  const reportedAgents = snapshot.agents ?? []
  const defaultAgent = primaryAgent(snapshot)
  const agents = defaultAgent
    ? [{ ...defaultAgent, isDefault: true }, ...reportedAgents.filter(a => a !== defaultAgent).map(a => ({ ...a, isDefault: false }))]
    : !snapshot.assistant
      ? reportedAgents
      : [{ principal: snapshot.assistant.userId, userId: snapshot.assistant.userId, isDefault: true, ready: snapshot.state === 'ready', hermes: snapshot.hermes ?? 'unconfigured', atumModel: Boolean(snapshot.atumModel) }, ...reportedAgents]

  const personalRooms = snapshot.rooms.filter(r => !isTeamSpaceRoom(r))
  const homeRooms = personalRooms.filter(r => r.membership === 'join')
  const requests = personalRooms.filter(r => r.membership === 'invite').sort(newestFirst)
  const founder = founderRoom({ ...snapshot, rooms: homeRooms })
  const founderDraft = !founder && snapshot.founder?.offer && !isFounderAccount(snapshot) ? snapshot.founder : undefined
  const assigned = new Set<string>(founder ? [founder.id] : [])

  const groups = agents.map(agent => ({
    agent,
    rooms: homeRooms.filter(room => {
      if (assigned.has(room.id)) { return false }
      const belongs = agent.isDefault
        ? (!defaultAgent || !room.agentPrincipal || room.agentPrincipal === agent.principal) && isAssistantRoom(room, ownerId, agent.userId)
        : isAgentHistoryRoom(room, ownerId, agent)
      if (belongs) { assigned.add(room.id) }
      return belongs
    }).sort(newestFirst)
  }))

  const apps = (snapshot.apps ? appRoster(snapshot.apps.apps, snapshot.appShortcuts) : []).map(app => {
    const room = homeRooms.find(v => v.appBot?.current && isAppBotRoom(v, app))
    return room ? { app, room } : { app }
  })
  const inBotRow = (room: MatrixRoom) => Boolean(
    room.appBot && (room.appBot.hidden || ((!room.encrypted || room.encryptionPending || room.appBot.current) && apps.some(({ app }) => isAppBotRoom(room, app))))
  )
  const notesSelf = snapshot.notesSelf?.state === 'ready' ? homeRooms.find(r => r.id === snapshot.notesSelf?.roomId) : undefined

  return {
    groups, requests,
    rest: sortConversations(homeRooms.filter(r => (!assigned.has(r.id) || r.id === founder?.id) && !matrixNotesSelfKnownRoom(snapshot.notesSelf, r.id) && !inBotRow(r))),
    ...(notesSelf ? { notesSelf } : {}), ...(founder ? { founder } : {}), ...(founderDraft ? { founderDraft } : {}), ...(apps.length > 0 ? { apps } : {})
  }
}

export function personalChatActions(room: MatrixRoom, snapshot: MatrixSnapshot): { end: 'delete' | 'leave' | null; person?: string } {
  const roster = projectMatrixRoster(snapshot), self = snapshot.identity?.userId
  const founderIsSelf = isFounderAccount(snapshot) || snapshot.officialAccounts?.some(a => a.role === 'founder' && a.userId === self)
  if (room.membership !== 'join' || room.assistant || room.agentPrincipal || room.plainAgent || room.appBot || room.roomType ||
    !roster.rest.some(v => v.id === room.id) || (founderIsSelf && room.id === snapshot.founder?.roomId)) {
    return { end: null }
  }
  const person = room.direct ? room.participants?.find(m => m.userId !== self && ['join', 'invite'].includes(m.membership))?.userId : undefined
  return { end: room.direct ? 'delete' : 'leave', ...(person ? { person } : {}) }
}

export const personalGroupDetails = (room: MatrixRoom, snapshot: MatrixSnapshot): { name: boolean; topic: boolean } | null =>
  personalChatActions(room, snapshot).end === 'leave' ? { name: Boolean(room.canName), topic: Boolean(room.canTopic) } : null

export function lowPriorityEligible(room: MatrixRoom, snapshot: MatrixSnapshot): boolean {
  if (room.membership !== 'join') { return false }
  const roster = projectMatrixRoster(snapshot)
  return room.id !== roster.founder?.id && roster.rest.some(v => v.id === room.id)
}

export function reportablePerson(room: MatrixRoom, snapshot: MatrixSnapshot, userId: string | undefined): boolean {
  if (!userId || userId === snapshot.identity?.userId || personalChatActions(room, snapshot).end === null) { return false }
  const assistant = snapshot.assistant?.userId === userId || Boolean(snapshot.agents?.some(a => a.userId === userId))
  return !assistant && !snapshot.apps?.apps.some(a => a.bot?.user_id === userId)
}
