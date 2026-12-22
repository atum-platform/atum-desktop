import type { AppDescriptor } from '../../shared/app-catalog'
import { isDirectAppBotRoom } from '../../shared/bot-api-room'
import type { MatrixMessage, MatrixRoom, MatrixSnapshot } from '../../shared/matrix'
import {
  isAdmittedOrdinaryPersonalRoom,
  type MatrixAppBotControlCandidate,
  type MatrixDisplayDecision,
  type MatrixDisplayRoomOverride,
  type MatrixMainControlFacts,
  type MatrixRoomControlFact,
  type MatrixUiControlState
} from '../../shared/matrix-display-port'
import { sanitizeMatrixSecurityForUi, stripNestedUiSecrets } from '../../shared/matrix-security-sheet'

/**
 * Converts typed `MatrixMainControlFacts` (no `messages[]` array) into a control-only
 * `MatrixSnapshot` shape suitable for main's existing non-ready/recovery/assistant/company
 * projections, always keeping `messages: []` so no human timeline array lives in main.
 */
export function controlFactsToMainSnapshot(facts: MatrixMainControlFacts): MatrixSnapshot {
  return {
    state: facts.state,
    ...(facts.degraded ? { degraded: true as const } : {}),
    ...(facts.cacheOnly ? { cacheOnly: true as const } : {}),
    error: facts.error,
    identity: facts.identity,
    ...(facts.ownProfile ? { ownProfile: facts.ownProfile } : {}),
    ...(facts.displayPreferences ? { displayPreferences: facts.displayPreferences } : {}),
    ...(facts.invitePrivacy ? { invitePrivacy: facts.invitePrivacy } : {}),
    ...(facts.notificationPolicy ? { notificationPolicy: facts.notificationPolicy } : {}),
    rooms: facts.rooms as MatrixRoom[],
    roomId: facts.roomId,
    ...(facts.destination !== undefined ? { destination: facts.destination } : {}),
    messages: [],
    ...(facts.canSend !== undefined ? { canSend: facts.canSend } : {}),
    ...(facts.departedRoomIds ? { departedRoomIds: facts.departedRoomIds } : {}),
    ...(facts.redactedEventIds ? { redactedEventIds: facts.redactedEventIds } : {}),
    ...(facts.firstRunMarker !== undefined ? { firstRunMarker: facts.firstRunMarker } : {}),
    ...(facts.firstRunWelcome !== undefined ? { firstRunWelcome: facts.firstRunWelcome } : {}),
    ...(facts.starterMarker !== undefined ? { starterMarker: facts.starterMarker } : {}),
    ...(facts.founderChat !== undefined ? { founderChat: facts.founderChat } : {}),
    ...(facts.security ? { security: facts.security } : {})
  }
}

/**
 * Builds main's versioned `MatrixDisplayDecision` for the human SDK from main's already-computed
 * assistant & company projections and authenticated app-bot evidence (§3.5.2).
 */
export function buildMatrixDisplayDecision(input: {
  generation: string
  scopeKey: string
  decisionRevision: number
  selectionRevision: number
  authorityRevision?: number
  rawRooms: readonly (MatrixRoom | MatrixRoomControlFact)[]
  projectedSnapshot: MatrixSnapshot
  clearDisplay: boolean
  appBotEvidence: ReadonlyMap<string, NonNullable<MatrixMessage['appBot']>>
}): MatrixDisplayDecision {
  if (input.clearDisplay) {
    return {
      version: 1,
      generation: input.generation,
      authorityRevision: input.authorityRevision ?? 0,
      scopeKey: input.scopeKey,
      decisionRevision: input.decisionRevision,
      selectionRevision: input.selectionRevision,
      clearDisplay: true,
      approvedRoomId: null,
      approvedDestination: null,
      admittedRoomIds: [],
      roomOverrides: {},
      appBotEvidence: {},
      personalPaginateRoomId: null
    }
  }

  const rawById = new Map(input.rawRooms.map(room => [room.id, room]))
  const admittedRoomIds: string[] = []
  const roomOverrides: Record<string, MatrixDisplayRoomOverride> = {}

  for (const room of input.projectedSnapshot.rooms) {
    admittedRoomIds.push(room.id)
    const raw = rawById.get(room.id)
    const override: MatrixDisplayRoomOverride = {}
    let hasOverride = false

    if (room.roomType !== raw?.roomType) {
      override.roomType = room.roomType ?? null
      hasOverride = true
    }

    if (room.assistant !== raw?.assistant) {
      override.assistant = room.assistant
      hasOverride = true
    }

    if (room.managedSignupRoom) {
      override.managedSignupRoom = true
      override.plainAgent = room.plainAgent
      override.canInvite = room.canInvite
      hasOverride = true
    }

    if (room.agentPrincipal !== raw?.agentPrincipal) {
      if (room.agentPrincipal === undefined) { override.stripAgentPrincipal = true }
      else { override.agentPrincipal = room.agentPrincipal }
      hasOverride = true
    }

    if (raw?.companyChannel && !room.companyChannel) {
      override.stripCompanyChannel = true
      hasOverride = true
    } else if (room.companyChannel && room.companyChannel !== raw?.companyChannel) {
      override.companyChannel = room.companyChannel
      hasOverride = true
    }

    if (raw?.companyConversation && !room.companyConversation) {
      override.stripCompanyConversation = true
      hasOverride = true
    } else if (room.companyConversation && room.companyConversation !== raw?.companyConversation) {
      override.companyConversation = room.companyConversation
      hasOverride = true
    }

    if (hasOverride) {
      roomOverrides[room.id] = override
    }
  }

  const selected = input.projectedSnapshot.roomId
  const approvedRoomId = selected && admittedRoomIds.includes(selected) ? selected : null
  const selectedRoom = approvedRoomId
    ? input.projectedSnapshot.rooms.find(room => room.id === approvedRoomId)
    : undefined

  const personalPaginateRoomId =
    input.projectedSnapshot.state === 'ready' && !input.projectedSnapshot.cacheOnly &&
    approvedRoomId && isAdmittedOrdinaryPersonalRoom(rawById.get(approvedRoomId)) && isAdmittedOrdinaryPersonalRoom(selectedRoom)
      ? approvedRoomId
      : null

  const appBotEvidence: Record<string, NonNullable<MatrixMessage['appBot']>> = {}

  if (approvedRoomId) {
    for (const [eventId, badge] of input.appBotEvidence) {
      appBotEvidence[eventId] = badge
    }
  }

  return {
    version: 1,
    generation: input.generation,
    authorityRevision: input.authorityRevision ?? 0,
    scopeKey: input.scopeKey,
    decisionRevision: input.decisionRevision,
    selectionRevision: input.selectionRevision,
    clearDisplay: false,
    approvedRoomId,
    approvedDestination: input.projectedSnapshot.destination ?? null,
    admittedRoomIds,
    roomOverrides,
    appBotEvidence,
    personalPaginateRoomId
  }
}

/**
 * Builds the sanitized host-domain `MatrixUiControlState` sent directly from main to UI
 * over control IPC (§3.5.3). Never includes `rooms[]`, `messages[]`, or secret-bearing
 * security fields (`decimals`, `emoji`, `numbers`, `choices`, tokens, or keys).
 */
export function buildMatrixUiControlState(input: {
  snapshot: MatrixSnapshot
  cachedRoster: MatrixSnapshot['cachedRoster']
  displayGeneration: string | null
  scopeKey: string
  decisionRevision: number
  selectionRevision: number
  clearChat: boolean
  personalPaginateRoomId: string | null
}): MatrixUiControlState {
  const s = input.snapshot
  const safeSecurity = sanitizeMatrixSecurityForUi(s.security)

  return {
    version: 1,
    displayGeneration: input.displayGeneration,
    scopeKey: input.scopeKey,
    decisionRevision: input.decisionRevision,
    clearChat: input.clearChat,
    personalPaginateRoomId: input.clearChat ? null : input.personalPaginateRoomId,
    selectionRevision: input.selectionRevision,
    host: stripNestedUiSecrets({
      state: s.state,
      identity: s.identity,
      roomId: input.clearChat ? null : s.roomId,
      destination: input.clearChat ? null : (s.destination ?? null),
      error: s.error,
      ...(s.degraded ? { degraded: true as const } : {}),
      ...(s.cacheOnly ? { cacheOnly: true as const } : {}),
      ...(safeSecurity ? { security: safeSecurity } : {}),
      ...(input.cachedRoster ? { cachedRoster: input.cachedRoster } : {}),
      ...(s.deviceIsolation !== undefined ? { deviceIsolation: s.deviceIsolation } : {}),
      ...(s.disk !== undefined ? { disk: s.disk } : {}),
      ...(s.deviceDamaged ? { deviceDamaged: true as const } : {}),
      ...(s.ownerDeviceRepair !== undefined ? { ownerDeviceRepair: s.ownerDeviceRepair } : {}),
      ...(s.deviceAccessRepair !== undefined ? { deviceAccessRepair: s.deviceAccessRepair } : {}),
      ...(s.deviceControlRequired ? { deviceControlRequired: true as const } : {}),
      ...(s.firstRunWorkPending ? { firstRunWorkPending: true as const } : {}),
      ...(s.newSignIn !== undefined ? { newSignIn: s.newSignIn } : {}),
      ...(s.firstRun !== undefined ? { firstRun: s.firstRun } : {}),
      ...(s.firstRunProgress !== undefined ? { firstRunProgress: s.firstRunProgress } : {}),
      ...(s.firstRunOpen ? { firstRunOpen: true as const } : {}),
      ...(s.firstRunMarker !== undefined ? { firstRunMarker: s.firstRunMarker } : {}),
      ...(s.firstRunWelcome !== undefined ? { firstRunWelcome: s.firstRunWelcome } : {}),
      ...(s.ownerLanguage !== undefined ? { ownerLanguage: s.ownerLanguage } : {}),
      ...(s.wallet !== undefined ? { wallet: s.wallet } : {}),
      ...(s.store !== undefined ? { store: s.store } : {}),
      ...(s.checkout !== undefined ? { checkout: s.checkout } : {}),
      ...(s.starter !== undefined ? { starter: s.starter } : {}),
      ...(s.starterMarker !== undefined ? { starterMarker: s.starterMarker } : {}),
      ...(s.ownProfile !== undefined ? { ownProfile: s.ownProfile } : {}),
      ...(s.petScope !== undefined ? { petScope: s.petScope } : {}),
      ...(s.apps !== undefined ? { apps: s.apps } : {}),
      ...(s.assistant !== undefined ? { assistant: s.assistant } : {}),
      ...(s.appParticipants !== undefined ? { appParticipants: s.appParticipants } : {}),
      ...(s.appTurn !== undefined ? { appTurn: s.appTurn } : {}),
      ...(s.hermesActivity !== undefined ? { hermesActivity: s.hermesActivity } : {}),
      ...(s.hermesListening !== undefined ? { hermesListening: s.hermesListening } : {}),
      ...(s.linkedDocument !== undefined ? { linkedDocument: s.linkedDocument } : {}),
      ...(s.webPreview !== undefined ? { webPreview: s.webPreview } : {}),
      ...(s.terminals !== undefined ? { terminals: s.terminals } : {}),
      ...(s.terminalRead !== undefined ? { terminalRead: s.terminalRead } : {}),
      ...(s.domainEnabled !== undefined ? { domainEnabled: s.domainEnabled } : {}),
      ...(s.companyWorkspaceEnabled !== undefined ? { companyWorkspaceEnabled: s.companyWorkspaceEnabled } : {}),
      ...(s.companyDriveFilesEnabled !== undefined ? { companyDriveFilesEnabled: s.companyDriveFilesEnabled } : {}),
      ...(s.companyProjectSourcesEnabled !== undefined
        ? { companyProjectSourcesEnabled: s.companyProjectSourcesEnabled }
        : {}),
      ...(s.companyProjectReaderEnabled !== undefined
        ? { companyProjectReaderEnabled: s.companyProjectReaderEnabled }
        : {}),
      ...(s.companyFundingEnabled !== undefined ? { companyFundingEnabled: s.companyFundingEnabled } : {}),
      ...(s.homeserver !== undefined ? { homeserver: s.homeserver } : {}),
      ...(s.readiness !== undefined ? { readiness: s.readiness } : {}),
      ...(s.assistantPath !== undefined ? { assistantPath: s.assistantPath } : {}),
      ...(s.atumModel !== undefined ? { atumModel: s.atumModel } : {}),
      ...(s.ownModel !== undefined ? { ownModel: s.ownModel } : {}),
      ...(s.connectedModel !== undefined ? { connectedModel: s.connectedModel } : {}),
      ...(s.assistantSetup !== undefined ? { assistantSetup: s.assistantSetup } : {}),
      ...(s.startup !== undefined ? { startup: s.startup } : {}),
      ...(s.agentCleanupRequired !== undefined ? { agentCleanupRequired: s.agentCleanupRequired } : {}),
      ...(s.hermesPromptNotice !== undefined ? { hermesPromptNotice: s.hermesPromptNotice } : {}),
      ...(s.hermes !== undefined ? { hermes: s.hermes } : {}),
      ...(s.agents !== undefined ? { agents: s.agents } : {}),
      ...(s.agentRoster !== undefined ? { agentRoster: s.agentRoster } : {}),
      ...(s.agentCreation !== undefined ? { agentCreation: s.agentCreation } : {}),
      ...(s.googleAssistant !== undefined ? { googleAssistant: s.googleAssistant } : {}),
      ...(s.signInMethods !== undefined ? { signInMethods: s.signInMethods } : {}),
      ...(s.signInReturned !== undefined ? { signInReturned: s.signInReturned } : {}),
      ...(s.signInBrowser !== undefined ? { signInBrowser: s.signInBrowser } : {}),
      ...(s.officialAccounts !== undefined ? { officialAccounts: s.officialAccounts } : {}),
      ...(s.founder !== undefined ? { founder: s.founder } : {}),
      ...(s.founderChat !== undefined ? { founderChat: s.founderChat } : {})
    })
  }
}

/**
 * Evaluates Bot API room eligibility for panel opening using identifier-only control candidates
 * plus main-verified app-bot evidence, without holding `state.messages[]` in main.
 */
export function isBotApiRoomFromControlCandidates(
  candidates: readonly MatrixAppBotControlCandidate[],
  evidence: ReadonlyMap<string, NonNullable<MatrixMessage['appBot']>>,
  app: AppDescriptor | undefined,
  room: Pick<MatrixRoom, 'id' | 'direct' | 'membership' | 'participants' | 'encrypted'> | undefined,
  ownUserId: string | undefined
): boolean {
  if (!app || !room) {
    return false
  }

  if (app.bot?.transport_mode === 'bot_api' && isDirectAppBotRoom(app, { room, ownUserId })) {
    return true
  }

  const botUserId = app.bot?.user_id

  if (!botUserId) {
    return false
  }

  return candidates.some(candidate => {
    if (candidate.roomId !== room.id || candidate.own || !candidate.botApi || candidate.sender !== botUserId) {
      return false
    }

    if (!room.encrypted) {
      return true
    }

    const badge = evidence.get(candidate.eventId)

    return Boolean(badge && badge.authenticated === true && badge.appId === app.app_id)
  })
}
