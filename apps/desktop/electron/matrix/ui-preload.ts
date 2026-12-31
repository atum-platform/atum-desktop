import { contextBridge, ipcRenderer } from 'electron'

import { APP_VIEW_IPC, type AppViewState } from '../../shared/app-view/ipc'
import { CONSUMER_BROWSER_IPC, type ConsumerBrowserNotice, type ConsumerBrowserPopup } from '../../shared/browser/ipc'
import type { CompanyWorkHostSnapshot } from '../../shared/company-work/ipc'
import { MATRIX_COMPANY_WORK_IPC } from '../../shared/company-work/ipc-channels'
import {
  MATRIX_CHANNELS as channel,
  isMatrixIdentityFence,
  type MatrixCloudAgentRequest,
  type MatrixCommand,
  type MatrixUiBridge
} from '../../shared/matrix'
import { MATRIX_AGENT_COMPUTER_IPC } from '../../shared/matrix-agent-computer'
import type { AgentScreenStreamEvent } from '../../shared/matrix-agent-screen'
import { MATRIX_AGENT_SCREEN_IPC } from '../../shared/matrix-agent-screen-ipc'
import { MATRIX_AGENT_SOURCES_IPC } from '../../shared/matrix-agent-sources'
import { MATRIX_APPLE_MAC_IPC } from '../../shared/matrix-apple-mac'
import {
  isValidAssistantReachAssistantId,
  parseAssistantReachUnblockInput,
  parseContactAssistantStartInput
} from '../../shared/matrix-assistant-reach-helpers'
import { MATRIX_CLIPBOARD_IPC } from '../../shared/matrix-clipboard'
import type { MatrixCompanyDesktopRequest } from '../../shared/matrix-company-desktop'
import {
  composeUiSnapshot,
  MATRIX_UI_ORIGIN,
  MATRIX_UI_URL,
  type MatrixDisplayChallenge,
  type MatrixDisplayPortEnvelope,
  type MatrixDisplayRevoke,
  type MatrixUiControlState,
  type MatrixUiDisplayPortBridge,
  parseDisplayPortEnvelope
} from '../../shared/matrix-display-port'
import { MATRIX_DRIVE_IPC, type MatrixDriveView } from '../../shared/matrix-drive'
import { MATRIX_FOLDER_ACCESS_IPC } from '../../shared/matrix-folder-access'
import { MATRIX_GOOGLE_CONNECTION_IPC, MATRIX_GOOGLE_WRITE_IPC } from '../../shared/matrix-google-connections'
import { MATRIX_INVITE_LINK_IPC } from '../../shared/matrix-invite-link'
import { MATRIX_LINK_PREVIEW_IPC } from '../../shared/matrix-link-preview-helpers'
import { MATRIX_MESSAGE_LINK_IPC, type MatrixMessageLinkTarget } from '../../shared/matrix-message-link'
import { MATRIX_NATIVE_APPS } from '../../shared/matrix-native-apps'
import { MATRIX_NATIVE_MAC_IPC } from '../../shared/matrix-native-mac'
import { MATRIX_PAGES_IPC, type MatrixPagesState } from '../../shared/matrix-pages'
import { MATRIX_PERMISSIONS_IPC } from '../../shared/matrix-permissions'
import type { ProviderUpdatesSnapshot } from '../../shared/matrix-provider-updates'
import { type MatrixSecuritySheetIntent, sanitizeMatrixSnapshotForUi } from '../../shared/matrix-security-sheet'
import type {
  MatrixChatGptTrainingConfirmResult,
  MatrixChatGptTrainingRevokeResult,
  MatrixChatGptTrainingStatus,
  MatrixSubscriptionKeyResult,
  MatrixSubscriptionPoll,
  MatrixSubscriptionSignIn,
  MatrixSubscriptionsStatus
} from '../../shared/matrix-subscriptions'
import type {
  MatrixVideoConsentAllowResult,
  MatrixVideoConsentRevokeResult,
  MatrixVideoConsentStatus
} from '../../shared/matrix-video-consent'
import { MATRIX_VOICE_IPC } from '../../shared/matrix-voice'
import { MATRIX_WINDOW_CHANNELS, type MatrixWindowFacts } from '../../shared/matrix-window'
import type {
  MatrixWorkProjection,
  WorkAttentionSnapshot,
  WorkBootstrapUpdatedEvent,
  WorkHostSettingsTarget,
  WorkSettingsTripEnded,
  WorkSidebarSnapshot,
  WorkSurfaceModeSnapshot
} from '../../shared/matrix-work'
import { MATRIX_WORK_IPC } from '../../shared/matrix-work-ipc'

import { exposeMatrixBrowserImport } from './browser-import-preload'
import { createMatrixCompanyDesktopBridge } from './company-desktop-preload'
import { exposeMatrixDesktopServices } from './desktop-services-preload'
import { exposeMatrixDeviceBridge } from './device/bridge-preload'
import { exposeMatrixKeepAwake } from './keep-awake-preload'
import { exposeMatrixLoginStartup } from './login-startup-preload'
import { createMatrixPetDisplayBridge } from './pet-display-preload'

exposeMatrixDesktopServices(true)
exposeMatrixKeepAwake()
exposeMatrixLoginStartup()
exposeMatrixBrowserImport()
exposeMatrixDeviceBridge()

const PERMISSIONS_POLL_INTERVAL_MS = 5_000

const ui = (kind: string, extra?: Record<string, unknown>) =>
  ipcRenderer.invoke(channel.ui, extra ? { kind, ...extra } : { kind })

const uiAction = (kind: string) => () => ui(kind)

const uiFire = (kind: string) => (value: unknown) => {
  void Promise.resolve(ui(kind, { value })).catch(() => {})
}

const chReq = (ch: string) => (kind: string, extra?: Record<string, unknown>) =>
  ipcRenderer.invoke(ch, extra ? { kind, ...extra } : { kind })

function channelActions<K extends Record<string, string>>(ch: string, kinds: K): { [P in keyof K]: () => Promise<any> } {
  const out: Record<string, () => Promise<unknown>> = {}

  for (const [method, kind] of Object.entries(kinds)) {
    out[method] = () => ipcRenderer.invoke(ch, { kind })
  }

  return out as { [P in keyof K]: () => Promise<any> }
}

const onIpc =
  <T>(ch: string) =>
  (listener: (value: T) => void) => {
    const receive = (_event: Electron.IpcRendererEvent, value: T) => listener(value)
    ipcRenderer.on(ch, receive)

    return () => ipcRenderer.removeListener(ch, receive)
  }

const onIpcVoid = (ch: string) => (listener: () => void) => {
  const receive = () => listener()
  ipcRenderer.on(ch, receive)

  return () => ipcRenderer.removeListener(ch, receive)
}

const onStream =
  <T>(ch: string) =>
  (id: string, fn: (value: T) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, streamId: string, value: T) => {
      if (streamId === id) {
        fn(value)
      }
    }

    ipcRenderer.on(ch, listener)

    return () => ipcRenderer.removeListener(ch, listener)
  }

const onLinkOpened =
  <T>(openedCh: string, pendingCh: string) =>
  (listener: (value: T) => void) => {
    const receive = (_event: Electron.IpcRendererEvent, value: T) => {
      listener(value)
      // A live listener consumed the broker's retained copy. Clear it without logging or persisting it.
      void Promise.resolve(ipcRenderer.invoke(pendingCh)).catch(() => {})
    }

    ipcRenderer.on(openedCh, receive)

    return () => ipcRenderer.removeListener(openedCh, receive)
  }

const idFence = (identity?: { userId: string; deviceId: string }) =>
  identity ? { identity: { userId: identity.userId, deviceId: identity.deviceId } } : {}

const fwd0 = (ch: string) => () => ipcRenderer.invoke(ch)
const fwd1 = (ch: string) => (a: unknown) => ipcRenderer.invoke(ch, a)
const fwd2 = (ch: string) => (a: unknown, b: unknown) => ipcRenderer.invoke(ch, a, b)
const fwd3 = (ch: string) => (a: unknown, b: unknown, c: unknown) => ipcRenderer.invoke(ch, a, b, c)

const voidOf =
  <A extends unknown[]>(fn: (...args: A) => Promise<unknown>) =>
  async (...args: A): Promise<void> => {
    await fn(...args)
  }

const driveReq = chReq(MATRIX_DRIVE_IPC.request)
const workReq = chReq(MATRIX_WORK_IPC.request)
const companyWorkReq = chReq(MATRIX_COMPANY_WORK_IPC.request)
const googleReq = chReq(MATRIX_GOOGLE_CONNECTION_IPC)
const googleWriteReq = chReq(MATRIX_GOOGLE_WRITE_IPC)
const voiceReq = chReq(MATRIX_VOICE_IPC.request)

function closeUnexpectedPorts(ports: readonly MessagePort[] | undefined): void {
  if (!ports) {
    return
  }

  for (const port of ports) {
    try {
      port.close()
    } catch {
      // Already closed.
    }
  }
}

/**
 * Direct UI <-> human SDK display port control bridge installed synchronously in top frame only
 * (C4B-1 §3.2). Validates exact local URL, role, challenge, nonce, generation, and single port
 * before transferring to the page via `window.postMessage(envelope, 'atum-matrix://ui', [port])`.
 */
function createUiDisplayPortBridge(): MatrixUiDisplayPortBridge | undefined {
  if (typeof process !== 'undefined' && process.isMainFrame === false) {
    return undefined
  }

  const bus = <T>() => {
    const set = new Set<(value: T) => void>()

    return {
      emit: (value: T) => {
        for (const fn of set) {
          fn(value)
        }
      },
      on: (fn: (value: T) => void) => {
        set.add(fn)

        return () => {
          set.delete(fn)
        }
      }
    }
  }

  let currentChallenge: MatrixDisplayChallenge | null = null
  const challengeBus = bus<MatrixDisplayChallenge>()
  const expectedBus = bus<MatrixDisplayPortEnvelope>()
  const revokeBus = bus<MatrixDisplayRevoke>()
  const controlStateBus = bus<MatrixUiControlState>()

  ipcRenderer.on(channel.uiDisplayChallenge, (_event, value: MatrixDisplayChallenge) => {
    if (
      !value ||
      value.version !== 1 ||
      value.role !== 'ui' ||
      typeof value.challengeId !== 'string' ||
      typeof value.docNonce !== 'string'
    ) {
      return
    }

    currentChallenge = value
    challengeBus.emit(value)
  })

  ipcRenderer.on(channel.uiDisplayPort, (event, rawEnvelope: unknown) => {
    const ports = event.ports

    if (
      (typeof process !== 'undefined' && process.isMainFrame === false) ||
      typeof window === 'undefined' ||
      window.location.href !== MATRIX_UI_URL ||
      !currentChallenge ||
      !Array.isArray(ports) ||
      ports.length !== 1
    ) {
      closeUnexpectedPorts(ports)

      return
    }

    const envelope = parseDisplayPortEnvelope(rawEnvelope, 'ui')

    if (!envelope || envelope.challengeId !== currentChallenge.challengeId || envelope.docNonce !== currentChallenge.docNonce) {
      closeUnexpectedPorts(ports)

      return
    }

    currentChallenge = null
    expectedBus.emit(envelope)

    try {
      // Transfer strictly to this window's own exact custom origin, never peer/wildcard/null.
      window.postMessage(envelope, MATRIX_UI_ORIGIN, [ports[0]!])
    } catch {
      closeUnexpectedPorts(ports)
    }
  })

  ipcRenderer.on(channel.uiDisplayRevoke, (_event, value: MatrixDisplayRevoke) => {
    if (value?.version === 1 && value.role === 'ui' && typeof value.generation === 'string') {
      revokeBus.emit(value)
    }
  })

  ipcRenderer.on(channel.uiDisplayControlState, (_event, value: MatrixUiControlState) => {
    if (value?.version === 1 && value.host) {
      controlStateBus.emit(value)
    }
  })

  return {
    signalReady: (challengeId: string, docNonce: string) =>
      ipcRenderer.invoke(channel.uiDisplayReady, { version: 1, role: 'ui', challengeId, docNonce }),
    requestChallenge: async () => {
      const challenge = (await ipcRenderer.invoke(channel.uiDisplayChallenge)) as MatrixDisplayChallenge | null

      if (challenge?.version === 1 && challenge.role === 'ui') {
        currentChallenge = challenge

        return challenge
      }

      return null
    },
    acceptPort: (generation: string, docNonce: string) =>
      ipcRenderer.invoke(channel.uiDisplayAccept, { version: 1, role: 'ui', generation, docNonce }),
    ackRevoke: (generation: string) => {
      ipcRenderer.send(channel.uiDisplayRevokeAck, { version: 1, role: 'ui', generation })
    },
    onChallenge: listener => {
      const off = challengeBus.on(listener)

      if (currentChallenge) {
        listener(currentChallenge)
      }

      return off
    },
    onPortExpected: expectedBus.on,
    onRevoke: revokeBus.on,
    onControlState: controlStateBus.on,
    readControlState: fwd0(channel.uiDisplayControlState)
  }
}

const uiDisplayPort = createUiDisplayPortBridge()

const bridge: MatrixUiBridge = {
  agentComputer: {
    watch: fwd2(MATRIX_AGENT_COMPUTER_IPC.watch),
    read: fwd1(MATRIX_AGENT_COMPUTER_IPC.read),
    close: id => ipcRenderer.send(MATRIX_AGENT_COMPUTER_IPC.close, id),
    subscribe: onStream<boolean>(MATRIX_AGENT_COMPUTER_IPC.change)
  },
  agentScreen: {
    request: fwd1(MATRIX_AGENT_SCREEN_IPC.request),
    connect: fwd2(MATRIX_AGENT_SCREEN_IPC.stream),
    send: (id, bytes) => ipcRenderer.send(MATRIX_AGENT_SCREEN_IPC.data, id, 'send', bytes),
    acknowledge: (id, sequence) => ipcRenderer.send(MATRIX_AGENT_SCREEN_IPC.data, id, 'ack', sequence),
    disconnect: (id, clean) => ipcRenderer.send(MATRIX_AGENT_SCREEN_IPC.data, id, 'close', clean),
    subscribe: onStream<AgentScreenStreamEvent>(MATRIX_AGENT_SCREEN_IPC.data)
  },
  // Fire and forget: main validates the three closed fields before writing main.log.
  windowFailureDiagnostic: uiFire('windowFailureDiagnostic'),
  awareness: {
    read: uiAction('awarenessRead'),
    change: (identity, roomId, action) => ui('awarenessChange', { identity, roomId, action })
  },
  betaFeatures: uiAction('betaFeaturesRead'),
  ownerLocation: {
    read: uiAction('ownerLocationRead'),
    setEnabled: enabled => ui('ownerLocationSetEnabled', { enabled })
  },
  drive: {
    ...channelActions(MATRIX_DRIVE_IPC.request, {
      read: 'read',
      connect: 'connect',
      chooseFolder: 'chooseFolder',
      cancelSignIn: 'cancelSignIn',
      disconnect: 'disconnect',
      back: 'back',
      reveal: 'reveal',
      share: 'share',
      importPlan: 'importPlan'
    }),
    search: (query, scope, requestId) => driveReq('search', { query, scope, requestId }),
    cancelSearch: requestId => driveReq('cancelSearch', { requestId }),
    enter: id => driveReq('enter', { id }),
    preview: id => driveReq('preview', { id }),
    closePreview: token => driveReq('closePreview', { token }),
    open: id => driveReq('open', { id }),
    create: (entry, name) => driveReq('create', { entry, name }),
    upload: entry => driveReq('upload', { entry }),
    uploadItems: (items, destination) =>
      // Only the named fields cross: main refuses anything else on an item or the request.
      driveReq('uploadItems', {
        items: items.map(({ pathSegments, bytes }) => ({ pathSegments, bytes })),
        ...('targetFolderId' in destination
          ? { targetFolderId: destination.targetFolderId }
          : { openFolderId: destination.openFolderId })
      }),
    taskStatus: roomId => driveReq('taskStatus', { roomId }),
    sendTask: input => driveReq('sendTask', { input }),
    importRun: planId => driveReq('importRun', { planId }),
    importCancel: planId => driveReq('importCancel', { planId }),
    subscribe: onIpc<MatrixDriveView>(MATRIX_DRIVE_IPC.changed)
  },
  work: {
    ...channelActions(MATRIX_WORK_IPC.request, {
      getSurfaceMode: 'getSurfaceMode',
      getSidebar: 'getSidebar',
      getAttention: 'getAttention',
      read: 'read',
      open: 'open',
      retry: 'retry',
      readPet: 'readPet',
      readPetCatalog: 'readPetCatalog',
      beginPetVisit: 'beginPetVisit',
      openPetOverlay: 'openPetOverlay',
      notifyPetChanged: 'notifyPetChanged',
      leaveSettings: 'leaveSettings',
      closeSettings: 'closeSettings',
      readConnections: 'readConnections',
      readLocalPlans: 'readLocalPlans',
      readPlanLabels: 'readPlanLabels',
      readProviderUpdates: 'readProviderUpdates',
      readRelayPriority: 'readRelayPriority',
      readOwnerMacs: 'readOwnerMacs',
      readAccountConsent: 'readAccountConsent',
      revokeAccountConsent: 'revokeAccountConsent'
    }),
    runCommand: command => workReq('runCommand', { command }),
    openRelayApproval: ({ threadId, runId }) => workReq('openRelayApproval', { threadId, runId }),
    setSurfaceMode: (projectId, mode) => workReq('setSurfaceMode', { projectId, mode }),
    onSurfaceModeChanged: onIpc<WorkSurfaceModeSnapshot | null>(MATRIX_WORK_IPC.surfaceModeChanged),
    onAttentionChanged: onIpc<WorkAttentionSnapshot | null>(MATRIX_WORK_IPC.attentionChanged),
    onSidebarChanged: onIpc<WorkSidebarSnapshot | null>(MATRIX_WORK_IPC.sidebarChanged),
    writePet: (revision, pet) => workReq('writePet', { revision, pet }),
    publishGeneratedPet: input => workReq('publishGeneratedPet', { input }),
    setWork: on => workReq('setWork', { on }),
    openPlanConnect: (plan, trip) =>
      workReq('openPlanConnect', { ...(plan ? { plan } : {}), ...(trip === undefined ? {} : { trip }) }),
    openSettings: (page, options) =>
      workReq('openSettings', {
        page,
        ...(options?.instance ? { instance: options.instance } : {}),
        ...(options?.trip === undefined ? {} : { trip: options.trip })
      }),
    cancelSettingsTrip: serial => workReq('cancelSettingsTrip', { serial }),
    onSettingsTripEnded: onIpc<WorkSettingsTripEnded>(MATRIX_WORK_IPC.settingsTripEnded),
    onHostSettingsRequested: onIpc<WorkHostSettingsTarget>(MATRIX_WORK_IPC.hostSettingsRequested),
    localPlanAction: (plan, action, trip) =>
      workReq('localPlanAction', { plan, action, ...(trip === undefined ? {} : { trip }) }),
    providerUpdateAction: (action, plan) => workReq('providerUpdateAction', { action, ...(plan ? { plan } : {}) }),
    onProviderUpdatesChanged: onIpc<ProviderUpdatesSnapshot | null>(MATRIX_WORK_IPC.providerUpdatesChanged),
    readAgentPlans: principal => workReq('readAgentPlans', { principal }),
    selectRelay: (principal, model, plan, effort, expectedRevision) =>
      workReq('selectRelay', {
        principal,
        model,
        ...(plan ? { plan } : {}),
        ...(effort ? { effort } : {}),
        ...(expectedRevision !== undefined ? { expectedRevision } : {})
      }),
    setRelayPriority: (expectedRevision, deviceOrder) =>
      workReq('setRelayPriority', { expectedRevision, deviceOrder: [...deviceOrder] }),
    readPlanConsent: plan => workReq('readPlanConsent', { ...(plan ? { plan } : {}) }),
    setPlanConsent: (consent, plan) => workReq('setPlanConsent', { consent, ...(plan ? { plan } : {}) }),
    revokePlanConsent: plan => workReq('revokePlanConsent', { ...(plan ? { plan } : {}) }),
    setAccountConsent: input =>
      workReq('setAccountConsent', {
        input: {
          alsoWhenScheduled: input.alsoWhenScheduled,
          ...(input.resumePlan !== undefined ? { resumePlan: input.resumePlan } : {}),
          ...(input.onlyIfUntouched ? { onlyIfUntouched: true } : {})
        }
      }),
    subscribe: onIpc<MatrixWorkProjection | null>(MATRIX_WORK_IPC.changed),
    onBootstrapUpdated: onIpc<WorkBootstrapUpdatedEvent>(MATRIX_WORK_IPC.bootstrapUpdated)
  },
  companyWork: {
    ...channelActions(MATRIX_COMPANY_WORK_IPC.request, {
      syncHost: 'syncHost',
      readPersonalFloor: 'readPersonalFloor',
      drainPersonalFloor: 'drainPersonalFloor',
      acceptPersonalFloor: 'acceptPersonalFloor'
    }),
    hostStatus: companyId => companyWorkReq('hostStatus', { ...(companyId !== undefined ? { companyId } : {}) }),
    designateHost: input =>
      companyWorkReq('designateHost', {
        company: input.company,
        companyProject: input.companyProject,
        workProjectId: input.workProjectId,
        workspaceDigest: input.workspaceDigest,
        rootDigest: input.rootDigest,
        custodyAttestation: input.custodyAttestation
      }),
    resumeHost: input =>
      companyWorkReq('resumeHost', {
        company: input.company,
        companyProject: input.companyProject,
        designation: input.designation,
        workProjectId: input.workProjectId,
        workspaceDigest: input.workspaceDigest,
        rootDigest: input.rootDigest,
        custodyAttestation: input.custodyAttestation
      }),
    sealHost: reason => companyWorkReq('sealHost', { ...(reason !== undefined ? { reason } : {}) }),
    cleanupStatus: homeId => companyWorkReq('cleanupStatus', { ...(homeId !== undefined ? { homeId } : {}) }),
    executeCleanup: input =>
      companyWorkReq('executeCleanup', {
        homeId: input.homeId,
        designation: input.designation,
        transition: input.transition,
        cleanupKind: input.cleanupKind
      }),
    onHostChanged: onIpc<CompanyWorkHostSnapshot>(MATRIX_COMPANY_WORK_IPC.changed),
    designationTarget: (companyId, companyProjectId) =>
      companyWorkReq('designationTarget', { companyId, companyProjectId }),
    teammate: {
      summary: companyId => companyWorkReq('teammateSummary', { companyId }),
      roster: companyId => companyWorkReq('teammateRoster', { companyId }),
      threads: companyId => companyWorkReq('teammateThreads', { companyId }),
      thread: (companyId, threadId, cursor) =>
        companyWorkReq('teammateThread', { companyId, threadId, ...(cursor !== undefined ? { cursor } : {}) }),
      diff: (companyId, threadId, turn) => companyWorkReq('teammateDiff', { companyId, threadId, turn }),
      reply: (companyId, threadId, text, clientRequestId) =>
        companyWorkReq('teammateReply', { companyId, threadId, text, clientRequestId }),
      deny: (companyId, threadId, requestId, clientRequestId) =>
        companyWorkReq('teammateDeny', { companyId, threadId, requestId, clientRequestId }),
      stop: (companyId, threadId, runId, clientRequestId) =>
        companyWorkReq('teammateStop', { companyId, threadId, runId, clientRequestId })
    }
  },
  companies: {
    pending: uiAction('company-pending'),
    request: companyRequest => ui('company', { companyRequest }),
    uploadAvatar: photo => ui('company-avatar-upload', { photo }),
    avatar: roomId => ui('company-avatar-read', { roomId }),
    search: companySearch => ui('company-search', { companySearch }),
    open: companySearchOpen => ui('company-search-open', { companySearchOpen }),
    scheduledPosts: {
      available: () => ui('company-scheduled', { companyScheduled: { op: 'available' } }),
      list: input => ui('company-scheduled', { companyScheduled: { op: 'list', ...input } }),
      schedule: input => ui('company-scheduled', { companyScheduled: { op: 'schedule', ...input } }),
      update: input => ui('company-scheduled', { companyScheduled: { op: 'update', ...input } }),
      cancel: input => ui('company-scheduled', { companyScheduled: { op: 'cancel', ...input } })
    },
    boardWaveA: {
      call: input => ui('company-board-wave-a', { companyBoardWaveA: input })
    },
    native: (family, request) => ui('company-native', { companyNativeFamily: family, companyNativeRequest: request })
  },
  companyDesktop: createMatrixCompanyDesktopBridge(request =>
    ui('company-desktop', { companyDesktop: request as MatrixCompanyDesktopRequest })
  ),
  companyPeopleRoles: {
    read: (companyId, identity) => ui('company-people-roles-read', { companyId, ...idFence(identity) }),
    updateDescription: (input, identity) =>
      ui('company-people-roles-update', {
        input: {
          companyId: input.companyId,
          memberRef: input.memberRef,
          expectedRevision: input.expectedRevision,
          ...(input.title !== undefined ? { title: input.title } : {}),
          ...(input.reportsTo !== undefined ? { reportsTo: input.reportsTo } : {})
        },
        ...idFence(identity)
      })
  },
  companyBotProfile: {
    readCompanyBotProfile: (companyId, identity) => ui('company-bot-profile-read', { companyId, ...idFence(identity) }),
    updateCompanyBotProfile: (companyId, payload, identity) =>
      ui('company-bot-profile-update', {
        input:
          payload && typeof payload === 'object'
            ? {
                companyId,
                requestId: payload.requestId,
                expectedProfileRevision: payload.expectedProfileRevision,
                ...(payload.expectedDefinitionRevision !== undefined
                  ? { expectedDefinitionRevision: payload.expectedDefinitionRevision }
                  : {}),
                ...(payload.displayName !== undefined ? { displayName: payload.displayName } : {}),
                ...(Object.hasOwn(payload, 'avatarMxc') && payload.avatarMxc !== undefined
                  ? { avatarMxc: payload.avatarMxc }
                  : {}),
                ...(payload.definition !== undefined ? { definition: payload.definition } : {})
              }
            : payload,
        ...idFence(identity)
      }),
    checkCompanyBotHandle: (companyId, handle, identity) =>
      ui('company-bot-handle-check', { companyId, handle, ...idFence(identity) }),
    setCompanyBotHandle: (companyId, handle, requestId, identity) =>
      ui('company-bot-handle-set', {
        input: { companyId, requestId: requestId ?? globalThis.crypto.randomUUID(), handle },
        ...idFence(identity)
      }),
    uploadCompanyBotPresetAvatar: (companyId, presetId, identity) =>
      ui('company-bot-preset-avatar-upload', { companyId, presetId, ...idFence(identity) }),
    uploadCompanyBotAvatarFile: (companyId, photo, identity) =>
      ui('company-bot-avatar-file-upload', {
        companyId,
        photo: photo && typeof photo === 'object' ? { type: photo.type, bytes: photo.bytes } : photo,
        ...idFence(identity)
      })
  },
  companyBaseMac: {
    get: (companyId, identity) => ui('companyBaseMacGet', { companyId, ...idFence(identity) }),
    set: (companyId, input, identity) =>
      ui('companyBaseMacSet', {
        companyId,
        expectedEpoch: input && typeof input === 'object' ? input.expectedEpoch : undefined,
        ...(input && typeof input === 'object' && input.expirySeconds !== undefined
          ? { expirySeconds: input.expirySeconds }
          : {}),
        ...idFence(identity)
      }),
    clear: (companyId, input, identity) =>
      ui('companyBaseMacClear', {
        companyId,
        ...(input && typeof input === 'object' && input.expectedEpoch !== undefined
          ? { expectedEpoch: input.expectedEpoch }
          : {}),
        ...idFence(identity)
      })
  },
  companyOnboarding: {
    get: (companyId, identity) => ui('companyOnboardingGet', { companyId, ...idFence(identity) }),
    retry: (companyId, input, identity) =>
      ui('companyOnboardingRetry', {
        companyId,
        requestId: input && typeof input === 'object' ? input.requestId : undefined,
        ...idFence(identity)
      })
  },
  googleConnections: {
    status: context => googleReq('status', { ...(context ? { context } : {}) }),
    connect: (grant, context) => googleReq('connect', { grant, ...(context ? { context } : {}) }),
    connectReadOnly: (input, context) =>
      googleReq('connect-read-only', {
        services: Array.isArray(input?.services) ? [...input.services] : input?.services,
        ...(input?.expectedRevision !== undefined ? { expectedRevision: input.expectedRevision } : {}),
        ...(context ? { context } : {})
      }),
    disconnect: groupId => googleReq('disconnect', { groupId }),
    disconnectAccount: expectedRevision => googleReq('disconnect-account', expectedRevision === undefined ? {} : { expectedRevision }),
    setSourcePreferences: preferences => googleReq('preferences', { preferences }),
    writeProposals: () => googleWriteReq('list'),
    writeProposalAction: input => googleWriteReq('action', { input })
  },
  aliases: {
    pending: uiAction('alias-pending'),
    request: aliasRequest => ui('alias', { aliasRequest }),
    // Fire and forget: main validates the closed line and writes it to main.log.
    diagnostic: uiFire('aliasDiagnostic')
  },
  chatMemory: {
    list: identity => ui('chat-memory', { op: 'list', ...idFence(identity) }),
    readRoom: (roomId, identity) => ui('chat-memory', { op: 'readRoom', roomId, ...idFence(identity) }),
    set: (input, identity) => {
      // Reject malformed mutations before projection can turn them into valid requests.
      if (
        !input ||
        typeof input !== 'object' ||
        Object.keys(input).some(key => !['v', 'roomId', 'excluded', 'expectedGeneration', 'requestId'].includes(key))
      ) {
        return Promise.resolve({ outcome: 'invalid' })
      }

      return ui('chat-memory', { op: 'set', input, ...idFence(identity) })
    }
  },
  contacts: {
    list: identity => ui('contacts', { op: 'list', ...idFence(identity) }),
    read: (contactId, identity) => ui('contacts', { op: 'read', contactId, ...idFence(identity) }),
    save: (input, identity) =>
      ui('contacts', {
        op: 'save',
        input:
          input && typeof input === 'object'
            ? {
                schemaVersion: input.schemaVersion,
                expectedBookRevision: input.expectedBookRevision,
                subject:
                  input.subject && typeof input.subject === 'object'
                    ? { matrixUser: input.subject.matrixUser }
                    : input.subject,
                ...(Object.hasOwn(input, 'alias') && input.alias !== undefined ? { alias: input.alias } : {}),
                ...(Object.hasOwn(input, 'relationship') && input.relationship !== undefined
                  ? { relationship: input.relationship }
                  : {}),
                ...(Object.hasOwn(input, 'note') && input.note !== undefined ? { note: input.note } : {})
              }
            : input,
        ...idFence(identity)
      }),
    update: (contactId, input, identity) =>
      ui('contacts', {
        op: 'update',
        contactId,
        input:
          input && typeof input === 'object'
            ? {
                schemaVersion: input.schemaVersion,
                expectedRevision: input.expectedRevision,
                ...(Object.hasOwn(input, 'alias') && input.alias !== undefined ? { alias: input.alias } : {}),
                ...(Object.hasOwn(input, 'relationship') && input.relationship !== undefined
                  ? { relationship: input.relationship }
                  : {}),
                ...(Object.hasOwn(input, 'note') && input.note !== undefined ? { note: input.note } : {})
              }
            : input,
        ...idFence(identity)
      }),
    remove: (contactId, input, identity) =>
      ui('contacts', {
        op: 'remove',
        contactId,
        input:
          input && typeof input === 'object'
            ? { schemaVersion: input.schemaVersion, expectedRevision: input.expectedRevision }
            : input,
        ...idFence(identity)
      })
  },
  agentAttribution: {
    lookup: (mxids, identity) =>
      ui('agent-attribution', { mxids: Array.isArray(mxids) ? [...mxids] : mxids, ...idFence(identity) })
  },
  guestIntro: {
    list: (assistantId, identity) => ui('guest-list', { assistantId, ...idFence(identity) }),
    send: (input, identity) =>
      ui('guest-intro', {
        input: {
          assistantId: input.assistantId,
          mxid: input.mxid,
          monthlyMicroUsd: input.monthlyMicroUsd,
          introMessage: input.introMessage
        },
        ...idFence(identity)
      }),
    set: (input, identity) =>
      ui('guest-set', {
        input: {
          assistantId: input.assistantId,
          mxid: input.mxid,
          room: input.room,
          enabled: input.enabled,
          monthlyMicroUsd: input.monthlyMicroUsd
        },
        ...idFence(identity)
      })
  },
  assistantReach: {
    read: (assistantId, identity) => ui('assistant-reach', { op: 'read', assistantId, ...idFence(identity) }),
    update: (input, identity) =>
      ui('assistant-reach', {
        op: 'update',
        input:
          input && typeof input === 'object'
            ? {
                assistantId: input.assistantId,
                expectedRevision: input.expectedRevision,
                audienceMode: input.audienceMode,
                contactsReach: input.contactsReach,
                ...(input.contactMonthlyMicroUsd !== undefined ? { contactMonthlyMicroUsd: input.contactMonthlyMicroUsd } : {}),
                ...(input.contactsMonthlyBudgetMicroUsd !== undefined
                  ? { contactsMonthlyBudgetMicroUsd: input.contactsMonthlyBudgetMicroUsd }
                  : {})
              }
            : input,
        ...idFence(identity)
      }),
    block: (input, identity) =>
      ui('assistant-reach', {
        op: 'block',
        input:
          input && typeof input === 'object'
            ? { assistantId: input.assistantId, visitorMxid: input.visitorMxid, blockAllAssistants: input.blockAllAssistants }
            : input,
        ...idFence(identity)
      }),
    listBlocks: (assistantId, identity) => {
      if (!isValidAssistantReachAssistantId(assistantId) || (identity !== undefined && !isMatrixIdentityFence(identity))) {
        return Promise.resolve({ ok: false, code: 'invalid' as const })
      }

      return ui('assistant-reach', { op: 'list-blocks', assistantId, ...idFence(identity) })
    },
    unblock: (value, identity) => {
      const input = parseAssistantReachUnblockInput(value, identity?.userId)

      if (!input || (identity !== undefined && !isMatrixIdentityFence(identity))) {
        return Promise.resolve({ ok: false, code: 'invalid' as const })
      }

      return ui('assistant-reach', { op: 'unblock', input, ...idFence(identity) })
    },
    startContactAssistant: (value, identity) => {
      const input = parseContactAssistantStartInput(value, identity?.userId)

      if (!input || (identity !== undefined && !isMatrixIdentityFence(identity))) {
        return Promise.resolve({ ok: false, code: 'invalid' as const })
      }

      return ui('assistant-reach', { op: 'start-contact-assistant', input, ...idFence(identity) })
    }
  },
  peerBots: {
    request: (input, identity) =>
      ui('peer-bots', {
        input:
          input.action === 'list'
            ? { action: 'list', assistantId: input.assistantId }
            : input.action === 'propose'
              ? {
                  action: 'propose',
                  assistantId: input.assistantId,
                  requestId: input.requestId,
                  peerOwnerMxid: input.peerOwnerMxid,
                  ...(input.peerAgentMxid !== undefined ? { peerAgentMxid: input.peerAgentMxid } : {}),
                  ...(input.dailyTurns !== undefined ? { dailyTurns: input.dailyTurns } : {}),
                  ...(input.maxDepth !== undefined ? { maxDepth: input.maxDepth } : {}),
                  ...(input.scope !== undefined ? { scope: input.scope } : {})
                }
              : input.action === 'accept'
                ? {
                    action: 'accept',
                    assistantId: input.assistantId,
                    roomId: input.roomId,
                    ...(input.dailyTurns !== undefined ? { dailyTurns: input.dailyTurns } : {}),
                    ...(input.scope !== undefined ? { scope: input.scope } : {})
                  }
                : {
                    action: 'revoke',
                    assistantId: input.assistantId,
                    roomId: input.roomId,
                    leaveRoom: input.leaveRoom
                  },
        ...idFence(identity)
      })
  },
  people: {
    search: input => ui('people-search', { input }),
    privacy: () => ui('people-privacy', { input: {} }),
    setPrivacy: enabled => ui('people-privacy', { input: { enabled } })
  },
  founder: {
    contact: uiAction('founder-contact')
  },
  clipboard: {
    writeText: voidOf(fwd1(MATRIX_CLIPBOARD_IPC.write))
  },
  messageLinks: {
    takePending: fwd0(MATRIX_MESSAGE_LINK_IPC.pending),
    subscribe: onLinkOpened<MatrixMessageLinkTarget>(MATRIX_MESSAGE_LINK_IPC.opened, MATRIX_MESSAGE_LINK_IPC.pending)
  },
  inviteLinks: {
    takePending: fwd0(MATRIX_INVITE_LINK_IPC.pending),
    subscribe: onLinkOpened<string>(MATRIX_INVITE_LINK_IPC.opened, MATRIX_INVITE_LINK_IPC.pending)
  },
  // The two account subscriptions: booleans, safe model names and one opaque sign-in handle.
  subscriptions: {
    status: () => ui('subscriptionsStatus') as Promise<MatrixSubscriptionsStatus>,
    startChatGpt: () => ui('subscriptionChatGptStart') as Promise<MatrixSubscriptionSignIn | { status: 'cancelled' }>,
    pollChatGpt: session => ui('subscriptionChatGptPoll', { session }) as Promise<MatrixSubscriptionPoll>,
    cancelChatGpt: voidOf((session: string) => ui('subscriptionChatGptCancel', { session })),
    disconnectChatGpt: voidOf(uiAction('subscriptionChatGptDisconnect')),
    chatGptTraining: () => ui('subscriptionChatGptTraining') as Promise<MatrixChatGptTrainingStatus>,
    confirmChatGptTraining: connectionId =>
      ui('subscriptionChatGptTrainingConfirm', { connectionId }) as Promise<MatrixChatGptTrainingConfirmResult>,
    revokeChatGptTraining: () =>
      ui('subscriptionChatGptTrainingRevoke') as Promise<MatrixChatGptTrainingRevokeResult>,
    videoConsent: () => ui('videoConsent') as Promise<MatrixVideoConsentStatus>,
    allowVideoConsent: () => ui('videoConsentAllow') as Promise<MatrixVideoConsentAllowResult>,
    revokeVideoConsent: () => ui('videoConsentRevoke') as Promise<MatrixVideoConsentRevokeResult>,
    connectAtumFree: uiAction('subscriptionAtumFreeConnect'),
    cancelAtumFree: uiAction('subscriptionAtumFreeCancel'),
    disconnectAtumFree: uiAction('subscriptionAtumFreeDisconnect'),
    connectOpenCode: value => ui('subscriptionOpenCodeSave', { value }) as Promise<MatrixSubscriptionKeyResult>,
    disconnectOpenCode: voidOf(uiAction('subscriptionOpenCodeDisconnect'))
  },
  permissions: {
    status: fwd0(MATRIX_PERMISSIONS_IPC.status),
    openSettings: fwd1(MATRIX_PERMISSIONS_IPC.settings),
    relaunch: fwd0(MATRIX_PERMISSIONS_IPC.relaunch),
    watch: listener => {
      let stopped = false
      let inFlight = false
      let latestSeq = 0
      let timer: ReturnType<typeof setInterval> | undefined

      const isHidden = () => typeof document !== 'undefined' && document.visibilityState === 'hidden'

      const stopTimer = () => {
        if (timer !== undefined) {
          clearInterval(timer)
          timer = undefined
        }
      }

      const poll = () => {
        if (stopped || inFlight) {
          return
        }

        inFlight = true
        const seq = ++latestSeq

        void ipcRenderer
          .invoke(MATRIX_PERMISSIONS_IPC.status)
          .then(snapshot => {
            if (!stopped && seq === latestSeq) {
              listener(snapshot)
            }
          })
          .catch(() => {})
          .finally(() => {
            inFlight = false
          })
      }

      const pollIfVisible = () => {
        if (!stopped && !isHidden()) {
          poll()
        }
      }

      const startTimer = () => {
        if (stopped || timer !== undefined) {
          return
        }

        timer = setInterval(pollIfVisible, PERMISSIONS_POLL_INTERVAL_MS)
      }

      const onVisibilityChange = () => {
        if (stopped) {
          return
        }

        if (isHidden()) {
          stopTimer()

          return
        }

        startTimer()
        poll()
      }

      if (typeof document !== 'undefined') {
        document.addEventListener('visibilitychange', onVisibilityChange)
      }

      if (typeof window !== 'undefined') {
        window.addEventListener('focus', pollIfVisible)
      }

      if (!isHidden()) {
        startTimer()
        poll()
      }

      return () => {
        stopped = true
        stopTimer()

        if (typeof document !== 'undefined') {
          document.removeEventListener('visibilitychange', onVisibilityChange)
        }

        if (typeof window !== 'undefined') {
          window.removeEventListener('focus', pollIfVisible)
        }
      }
    }
  },
  nativeMac: {
    ssh: fwd1(MATRIX_NATIVE_MAC_IPC.ssh),
    confirmCommand: fwd1(MATRIX_NATIVE_MAC_IPC.confirmCommand)
  },
  appleMac: {
    appleMacStatus: fwd0(MATRIX_APPLE_MAC_IPC.status),
    appleMacSetSourceEnabled: fwd3(MATRIX_APPLE_MAC_IPC.setSourceEnabled),
    appleMacRequestPermission: fwd1(MATRIX_APPLE_MAC_IPC.requestPermission),
    appleMacOpenSettings: fwd1(MATRIX_APPLE_MAC_IPC.openSettings)
  },
  agentSources: {
    read: fwd0(MATRIX_AGENT_SOURCES_IPC.read),
    presented: fwd0(MATRIX_AGENT_SOURCES_IPC.presented),
    set: fwd2(MATRIX_AGENT_SOURCES_IPC.set),
    enable: gates => ipcRenderer.invoke(MATRIX_AGENT_SOURCES_IPC.set, gates, true),
    subscribe: onIpcVoid(MATRIX_AGENT_SOURCES_IPC.changed)
  },
  folderAccess: {
    read: fwd0(MATRIX_FOLDER_ACCESS_IPC.read),
    apply: fwd1(MATRIX_FOLDER_ACCESS_IPC.apply),
    add: fwd0(MATRIX_FOLDER_ACCESS_IPC.add),
    remove: fwd1(MATRIX_FOLDER_ACCESS_IPC.remove)
  },
  checkout: {
    ...channelActions(channel.ui, {
      refresh: 'checkoutRefresh',
      status: 'checkoutStatus',
      resume: 'checkoutResume',
      openCheckout: 'checkoutOpen',
      dismissTerminal: 'checkoutDismiss'
    }),
    start: packId => ui('checkoutStart', { packId })
  },
  companyStore: {
    refresh: companyId => ui('company-store', { companyStoreRequest: { action: 'refresh', companyId } }),
    purchase: (companyId, input) => ui('company-store', { companyStoreRequest: { action: 'purchase', companyId, input } }),
    resume: (companyId, idempotencyKey) =>
      ui('company-store', { companyStoreRequest: { action: 'resume', companyId, idempotencyKey } }),
    cancel: (companyId, entitlementId) =>
      ui('company-store', { companyStoreRequest: { action: 'cancel', companyId, entitlementId } })
  },
  store: {
    refresh: uiAction('storeRefresh'),
    purchase: input => ui('storePurchase', { input }),
    resume: idempotencyKey => ui('storeResume', { idempotencyKey }),
    cancel: entitlementId => ui('storeCancel', { entitlementId })
  },
  wallet: {
    refresh: uiAction('walletRefresh'),
    history: before => ui('walletHistory', { before })
  },
  voice: {
    microphone: fwd2(MATRIX_VOICE_IPC.microphone),
    settings: roomId => voiceReq('settings', { roomId }),
    transcribe: (roomId, dataUrl, mimeType) => voiceReq('transcribe', { roomId, dataUrl, mimeType }),
    speak: (roomId, text) => voiceReq('speak', { roomId, text })
  },
  profiles: {
    read: fwd1('matrix:profiles:read'),
    open: fwd1('matrix:profiles:open'),
    change: fwd2('matrix:profiles:change'),
    close: fwd1('matrix:profiles:close'),
    member: fwd1('matrix:profiles:member')
  },
  linkPreviews: {
    read: fwd2(MATRIX_LINK_PREVIEW_IPC.read)
  },
  assistants: {
    read: fwd1('matrix:assistants:read'),
    save: fwd1('matrix:assistants:save'),
    avatar: fwd1('matrix:assistants:avatar')
  },
  agentMcp: {
    request: fwd2('matrix:agent-mcp:request')
  },
  routines: {
    read: fwd1('matrix:routines:read'),
    create: fwd1('matrix:routines:create'),
    update: fwd1('matrix:routines:update'),
    run: fwd1('matrix:routines:run'),
    delete: fwd1('matrix:routines:delete'),
    runs: fwd2('matrix:routines:runs'),
    ownerZone: fwd0('matrix:routines:owner-zone')
  },
  backgroundSweep: {
    read: agentPrincipal => ui('backgroundSweep', { action: 'read', agentPrincipal }),
    save: (agentPrincipal, write) => ui('backgroundSweep', { action: 'save', agentPrincipal, write })
  },
  nativeApps: {
    list: fwd1(MATRIX_NATIVE_APPS.list),
    launch: fwd1(MATRIX_NATIVE_APPS.launch),
    end: fwd1(MATRIX_NATIVE_APPS.end),
    openArrangementSettings: fwd0(MATRIX_NATIVE_APPS.settings),
    readiness: fwd2(MATRIX_NATIVE_APPS.readiness),
    onEnded: onIpc<string>(MATRIX_NATIVE_APPS.ended)
  },
  petDisplay: createMatrixPetDisplayBridge(),
  pets: {
    read: target => ui('petRead', { target }),
    write: (target, revision, pet) => ui('petWrite', { target, revision, pet }),
    catalog: target => ui('petCatalog', { target }),
    beginVisit: target => ui('petVisit', { target }),
    choosePhoto: uiAction('petPhoto'),
    generate: input => ui('petGenerate', { input }),
    hatch: input => ui('petHatch', { input }),
    adoptPending: target => ui('petAdoptPending', { target }),
    recovery: target => ui('petRecovery', { target }),
    retryPending: target => ui('petRetryPending', { target }),
    discardPending: target => ui('petDiscardPending', { target }),
    cancel: operationId => ui('petCancel', { operationId }),
    onHatchProgress: onIpc<never>('matrix:pet:hatch-progress'),
    // Fire and forget: main validates the closed line and writes it to main.log.
    diagnostic: uiFire('petDiagnostic')
  },
  pages: {
    open: fwd1(MATRIX_PAGES_IPC.open),
    setBounds: fwd1(MATRIX_PAGES_IPC.bounds),
    setVisibility: fwd1(MATRIX_PAGES_IPC.visibility),
    focus: fwd1(MATRIX_PAGES_IPC.focus),
    close: fwd1(MATRIX_PAGES_IPC.close),
    onState: onIpc<MatrixPagesState>(MATRIX_PAGES_IPC.state)
  },
  apps: {
    onReturn: onIpcVoid('matrix:apps:return'),
    refresh: uiAction('appsRefresh'),
    menu: appId => ui('appMenu', { appId }),
    history: (appId, cursor) => ui('appHistory', { appId, cursor: cursor ?? null }),
    connection: (appId, action, options) =>
      ui('appConnection', {
        appId,
        action,
        ...(options?.autoConfirm === true ? { autoConfirm: true } : {}),
        ...(options?.panelFlowId !== undefined ? { panelFlowId: options.panelFlowId } : {}),
        // The management dialog's binding: main refuses (`not_sent`) when its state differs.
        ...(options?.expect ? { expect: options.expect } : {})
      }),
    connectionStatus: appId => ui('appConnectionStatus', { appId }),
    chat: (appId, locale) => ui('appChat', { appId, locale }),
    group: (appId, name, locale) => ui('appGroup', { appId, name, locale }),
    botInvite: (appId, roomId) => ui('appBotInvite', { appId, roomId }),
    withdraw: appId => ui('appWithdraw', { appId }),
    botStatus: appId => ui('appBotStatus', { appId }),
    botConsent: (appId, disclosureVersion, locale) => ui('appBotConsent', { appId, disclosureVersion, locale }),
    botRevoke: (appId, expect) => ui('appBotRevoke', { appId, ...(expect ? { expect } : {}) }),
    botOutcome: (appId, roomId, eventId) => ui('appBotOutcome', { appId, roomId, eventId }),
    botApiMedia: input => ui('appBotMedia', { ...input }),
    botChips: (appId, roomId) => ui('appBotChips', { appId, roomId }),
    botChipsDismiss: (appId, input) =>
      ui('appBotChipsDismiss', {
        appId,
        roomId: input.roomId,
        instanceId: input.instanceId,
        expectedRevision: input.expectedRevision
      }),
    botIntakeSetup: (appId, target) => ui('appBotIntakeSetup', { appId, intakeTarget: target }),
    botIntakeBegin: (appId, target, intakeLifetime) =>
      ui('appBotIntakeBegin', { appId, intakeTarget: target, intakeLifetime }),
    botIntakeCancel: intakeLifetime => ui('appBotIntakeCancel', { intakeLifetime }),
    botIntakeStatus: (appId, target, intakeLifetime) =>
      ui('appBotIntakeStatus', { appId, intakeTarget: target, ...(intakeLifetime ? { intakeLifetime } : {}) }),
    botIntakeSubmit: (appId, values, target, draft, intakeLifetime) =>
      ui('appBotIntakeSubmit', {
        appId,
        values,
        intakeTarget: target,
        intakeLifetime,
        ...(draft ? { intakeDraft: draft } : {})
      }),
    send: (appId, roomId, body, locale, replyTo, quote) =>
      ui('appSend', { appId, roomId, body, locale, replyTo, quote }),
    invoke: (appId, roomId, eventId) => ui('appInvoke', { appId, roomId, eventId }),
    view: {
      open: fwd1(APP_VIEW_IPC.open),
      setBounds: fwd1(APP_VIEW_IPC.bounds),
      setVisibility: fwd1(APP_VIEW_IPC.visibility),
      focus: fwd1(APP_VIEW_IPC.focus),
      back: fwd1(APP_VIEW_IPC.back),
      forward: fwd1(APP_VIEW_IPC.forward),
      external: fwd1(APP_VIEW_IPC.external),
      reload: fwd1(APP_VIEW_IPC.reload),
      close: fwd1(APP_VIEW_IPC.close),
      onState: onIpc<AppViewState>(APP_VIEW_IPC.state)
    }
  },
  consumerBrowser: {
    onPopup: onIpc<ConsumerBrowserPopup>(CONSUMER_BROWSER_IPC.popup),
    onNotice: onIpc<ConsumerBrowserNotice>(CONSUMER_BROWSER_IPC.state),
    prepare: fwd1(CONSUMER_BROWSER_IPC.prepare),
    release: fwd1(CONSUMER_BROWSER_IPC.release)
  },
  windowFacts: fwd0(MATRIX_WINDOW_CHANNELS.facts),
  onDocumentClose: prepare => {
    const receive = (_event: Electron.IpcRendererEvent, id: unknown, updating: unknown) => {
      if (typeof id !== 'string') {
        return
      }

      void Promise.resolve()
        .then(() => prepare(updating === true))
        .then(
          () => ipcRenderer.send(MATRIX_WINDOW_CHANNELS.documentCloseReady, id, true),
          () => ipcRenderer.send(MATRIX_WINDOW_CHANNELS.documentCloseReady, id, false)
        )
    }

    ipcRenderer.on(MATRIX_WINDOW_CHANNELS.prepareDocumentClose, receive)

    return () => ipcRenderer.removeListener(MATRIX_WINDOW_CHANNELS.prepareDocumentClose, receive)
  },
  onDocumentCloseReleased: onIpcVoid(MATRIX_WINDOW_CHANNELS.documentCloseReleased),
  setWindowAppearance: fwd1(MATRIX_WINDOW_CHANNELS.setAppearance),
  setWindowMode: async mode => {
    const result = await ipcRenderer.invoke(MATRIX_WINDOW_CHANNELS.setMode, mode)

    if (!result?.ok) {
      throw new Error('matrix_window_mode_unavailable')
    }
  },
  subscribeWindow: onIpc<MatrixWindowFacts>(MATRIX_WINDOW_CHANNELS.factsChanged),
  terminals: {
    open: (roomId, id) => ui('terminalOpen', { roomId, id }),
    close: (roomId, id) => ui('terminalClose', { roomId, id }),
    read: (roomId, id) => ui('terminalRead', { roomId, id }),
    respond: (roomId, id, result) => ui('terminalRespond', { roomId, id, result }),
    subscribe: onIpc(channel.terminal)
  },
  ...channelActions(channel.ui, {
    snapshot: 'snapshot',
    cancelSignIn: 'cancelSignIn',
    cancelOwnerDeviceRepair: 'cancelOwnerDeviceRepair',
    retry: 'retry',
    readDomain: 'readDomain',
    cancelDomain: 'cancelDomain',
    enrollment: 'enrollment',
    repairDeviceAccess: 'repairDeviceAccess',
    enrollHermes: 'enrollHermes',
    setupAssistant: 'setupAssistant',
    revokeHermes: 'revokeHermes',
    retryReadiness: 'retryReadiness',
    openStorageSettings: 'openStorageSettings',
    openTopUp: 'openTopUp',
    openAgents: 'openAgents',
    useAtumModel: 'useAtumModel'
  }),
  signIn: (method, language) => ui('signIn', { method, language }),
  repairOwnerDevice: method => ui('repairOwnerDevice', { method }),
  signOut: options => ui('signOut', { forgetKey: options?.forgetKey === true }),
  endDeviceSession: deviceId => ui('endDeviceSession', { deviceId }),
  dismissNewSignIn: deviceId => ui('newSignInDismiss', { deviceId }),
  document: (roomId, action) => ui('document', { roomId, action }),
  previewDocument: roomId => ui('previewDocument', { roomId }),
  closeDocumentPreview: token => ui('closeDocumentPreview', { token }),
  textDocument: {
    read: token => ui('textDocument', { action: 'read', token }),
    write: (token, input) => ui('textDocument', { action: 'write', token, input }),
    recoveryRead: token => ui('textDocument', { action: 'recoveryRead', token }),
    recoveryWrite: (token, input) => ui('textDocument', { action: 'recoveryWrite', token, input }),
    recoveryDiscard: (token, draftRevision) => ui('textDocument', { action: 'recoveryDiscard', token, draftRevision })
  },
  pdf: {
    show: (token, bounds) => ui('pdfShow', { token, bounds }),
    hide: token => ui('pdfHide', { token }),
    close: token => ui('pdfClose', { token })
  },
  connectHermes: roomId => ui('connectHermes', { roomId }),
  sendAssistant: (roomId, body, locale, transactionId, replyTo) =>
    ui('sendAssistant', {
      roomId,
      body,
      locale,
      ...(replyTo !== undefined ? { replyTo } : {}),
      ...(transactionId ? { transactionId } : {})
    }),
  // S1: this Mac's device service and moving an agent to the cloud (main asks the owner natively).
  cloudAgent: (request: MatrixCloudAgentRequest) =>
    ui('cloudAgent', {
      action: request.action,
      ...(request.action === 'moveToCloud' || request.action === 'serviceStatus' ? { principal: request.principal } : {}),
      ...(request.action === 'stopTurn' ? { roomId: request.roomId, eventId: request.eventId } : {}),
      ...(request.action === 'stopSchedule' ? { roomId: request.roomId, schedule: request.schedule } : {}),
      ...(request.action === 'trialAccept'
        ? { offerVersion: request.offerVersion, disclosureVersion: request.disclosureVersion }
        : {})
    }),
  executionPolicy: {
    read: agentPrincipal => ui('executionPolicy', { action: 'read', agentPrincipal })
  },
  agentDesk: {
    control: (agentPrincipal, request) =>
      ui('agentControl', {
        agentPrincipal,
        action: request.action,
        ...(request.action === 'routine_on' || request.action === 'routine_off' ? { job: request.job } : {})
      }),
    read: (agentPrincipal, request) =>
      ui('agentDesk', {
        agentPrincipal,
        read: request.read,
        ...(request.read === 'schedule' && request.summary ? { summary: true } : {}),
        ...(request.read === 'files' && request.path !== undefined ? { path: request.path } : {})
      })
  },
  agentHome: {
    read: agentPrincipal => ui('agentHome', { action: 'read', agentPrincipal }),
    preflight: (agentPrincipal, target, model) => ui('agentHome', { action: 'preflight', agentPrincipal, target, model }),
    move: (agentPrincipal, preflightId, acceptCheckpointLoss) =>
      ui('agentHome', { action: 'move', agentPrincipal, preflightId, acceptCheckpointLoss: acceptCheckpointLoss === true }),
    cancel: agentPrincipal => ui('agentHome', { action: 'cancel', agentPrincipal }),
    model: (agentPrincipal, model) => ui('agentHome', { action: 'model', agentPrincipal, model })
  },
  modelDestinations: {
    read: agentPrincipal => ui('modelDestinations', { action: 'read', agentPrincipal }),
    write: (agentPrincipal, destination, model) =>
      ui('modelDestinations', { action: 'write', agentPrincipal, destination, model }),
    writeSubscription: (agentPrincipal, source, model, effort) =>
      ui('modelDestinations', { action: 'writeSubscription', agentPrincipal, source, model, effort }),
    cap: (agentPrincipal, dailyProtons) => ui('modelDestinations', { action: 'cap', agentPrincipal, dailyProtons })
  },
  reconnectAgent: principal => ui('reconnectAgent', { principal }),
  icloudKeychain: enabled => ui('icloudKeychain', { enabled: enabled === true }),
  // Isolated local security sheet (C4B-1 §3.1): normal UI sends only open/cancel intent.
  securitySheet: {
    open: (intent: MatrixSecuritySheetIntent) => ui('securitySheetOpen', { intent }),
    cancel: uiAction('securitySheetCancel')
  },
  ...(uiDisplayPort ? { displayPort: uiDisplayPort } : {}),
  firstRun: {
    start: input =>
      ui('firstRunStart', { locale: input.locale, ending: input.ending, ...(input.roomId ? { roomId: input.roomId } : {}) }),
    allow: input => ui('firstRunAllow', { locale: input.locale, ...(input.roomId ? { roomId: input.roomId } : {}) }),
    decline: uiAction('firstRunDecline'),
    finish: uiAction('firstRunFinish')
  },
  cancelHermes: roomId => ui('cancelHermes', { roomId }),
  createAgent: (name, persona, hireConfirmed) => ui('createAgent', { name, persona, hireConfirmed }),
  importAgent: (name, hireConfirmed) => ui('importAgent', { name, hireConfirmed }),
  hireAgent: (name, listingId, hireConfirmed) => ui('hireAgent', { name, listingId, hireConfirmed }),
  retireAgent: principal => ui('retireAgent', { principal }),
  renewAgent: assistantId => ui('renewAgent', { assistantId }),
  command: (command: MatrixCommand) => ui('command', { command }),
  attend: roomId => ui('command', { command: { kind: 'attend', roomId } }),
  typing: (roomId, typing) => ui('command', { command: { kind: 'typing', roomId, typing } }),
  cacheRoster: rows => ui('command', { command: { kind: 'cacheRoster', rows } }),
  openLink: url => ui('openLink', { url }),
  openSourceNotices: title => ui('openSourceNotices', { title }),
  // Post-C4B-1 host-domain snapshot subscription (no legacy human chat relay over main IPC).
  subscribe: listener => {
    if (!uiDisplayPort) {
      return () => {}
    }

    return uiDisplayPort.onControlState(controlState => {
      listener(sanitizeMatrixSnapshotForUi(composeUiSnapshot(controlState, undefined)))
    })
  }
}

contextBridge.exposeInMainWorld('atumMatrix', bridge)
