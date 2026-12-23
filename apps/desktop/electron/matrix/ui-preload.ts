import { contextBridge, ipcRenderer } from 'electron'

import type { WorkSidebarSnapshot, WorkSurfaceModeSnapshot } from "../../shared/matrix-work"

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

import { APP_VIEW_IPC, type AppViewState } from '../../shared/app-view/ipc'
import { CONSUMER_BROWSER_IPC, type ConsumerBrowserNotice, type ConsumerBrowserPopup } from '../../shared/browser/ipc'
import {
  type CompanyWorkHostSnapshot,
  MATRIX_COMPANY_WORK_IPC
} from '../../shared/company-work/ipc'
import {
  MATRIX_CHANNELS as channel,
  isMatrixIdentityFence,
  type MatrixCloudAgentRequest,
  type MatrixCommand,
  type MatrixUiBridge
} from '../../shared/matrix'
import { MATRIX_AGENT_COMPUTER_IPC } from '../../shared/matrix-agent-computer'
import { type AgentScreenStreamEvent, MATRIX_AGENT_SCREEN_IPC } from '../../shared/matrix-agent-screen'
import { MATRIX_AGENT_SOURCES_IPC } from '../../shared/matrix-agent-sources'
import { MATRIX_APPLE_MAC_IPC } from '../../shared/matrix-apple-mac'
import {
  isValidAssistantReachAssistantId,
  parseAssistantReachUnblockInput,
  parseContactAssistantStartInput
} from '../../shared/matrix-assistant-reach'
import { MATRIX_CLIPBOARD_IPC } from '../../shared/matrix-clipboard'
import type { MatrixCompanyDesktopRequest } from '../../shared/matrix-company-desktop'
import {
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
import { MATRIX_LINK_PREVIEW_IPC } from '../../shared/matrix-link-preview'
import { MATRIX_MESSAGE_LINK_IPC, type MatrixMessageLinkTarget } from '../../shared/matrix-message-link'
import { MATRIX_NATIVE_APPS } from '../../shared/matrix-native-apps'
import { MATRIX_NATIVE_MAC_IPC } from '../../shared/matrix-native-mac'
import { MATRIX_PAGES_IPC, type MatrixPagesState } from '../../shared/matrix-pages'
import { MATRIX_PERMISSIONS_IPC } from '../../shared/matrix-permissions'
import type { ProviderUpdatesSnapshot } from '../../shared/matrix-provider-updates'
import {
  type MatrixSecuritySheetIntent,
  sanitizeMatrixSnapshotForUi,
  sanitizeMatrixSnapshotUpdateForUi
} from '../../shared/matrix-security-sheet'
import {
  createMatrixSnapshotDecoder,
  matrixSnapshotUpdate,
  type MatrixSnapshotUpdate
} from '../../shared/matrix-snapshot-lanes'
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
import {
  MATRIX_WORK_IPC,
  type MatrixWorkProjection,
  type WorkAttentionSnapshot,
  type WorkBootstrapUpdatedEvent,
  type WorkHostSettingsTarget,
  type WorkSettingsTripEnded
} from '../../shared/matrix-work'

const invoke = (kind: string) => ipcRenderer.invoke(channel.ui, { kind })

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

  let currentChallenge: MatrixDisplayChallenge | null = null
  const challengeListeners = new Set<(challenge: MatrixDisplayChallenge) => void>()
  const expectedListeners = new Set<(envelope: MatrixDisplayPortEnvelope) => void>()
  const revokeListeners = new Set<(revoke: MatrixDisplayRevoke) => void>()
  const controlStateListeners = new Set<(state: MatrixUiControlState) => void>()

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

    for (const listener of challengeListeners) {
      listener(value)
    }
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

    if (
      !envelope ||
      envelope.challengeId !== currentChallenge.challengeId ||
      envelope.docNonce !== currentChallenge.docNonce
    ) {
      closeUnexpectedPorts(ports)

      return
    }

    currentChallenge = null

    for (const listener of expectedListeners) {
      listener(envelope)
    }

    try {
      // Transfer strictly to this window's own exact custom origin, never peer/wildcard/null.
      window.postMessage(envelope, MATRIX_UI_ORIGIN, [ports[0]!])
    } catch {
      closeUnexpectedPorts(ports)
    }
  })

  ipcRenderer.on(channel.uiDisplayRevoke, (_event, value: MatrixDisplayRevoke) => {
    if (!value || value.version !== 1 || value.role !== 'ui' || typeof value.generation !== 'string') {
      return
    }

    for (const listener of revokeListeners) {
      listener(value)
    }
  })

  ipcRenderer.on(channel.uiDisplayControlState, (_event, value: MatrixUiControlState) => {
    if (!value || value.version !== 1 || !value.host) {
      return
    }

    for (const listener of controlStateListeners) {
      listener(value)
    }
  })

  return {
    signalReady: (challengeId: string, docNonce: string) =>
      ipcRenderer.invoke(channel.uiDisplayReady, { version: 1, role: 'ui', challengeId, docNonce }),
    requestChallenge: async () => {
      const challenge = (await ipcRenderer.invoke(channel.uiDisplayChallenge)) as MatrixDisplayChallenge | null

      if (challenge && challenge.version === 1 && challenge.role === 'ui') {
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
      challengeListeners.add(listener)

      if (currentChallenge) {
        listener(currentChallenge)
      }

      return () => {
        challengeListeners.delete(listener)
      }
    },
    onPortExpected: listener => {
      expectedListeners.add(listener)

      return () => {
        expectedListeners.delete(listener)
      }
    },
    onRevoke: listener => {
      revokeListeners.add(listener)

      return () => {
        revokeListeners.delete(listener)
      }
    },
    onControlState: listener => {
      controlStateListeners.add(listener)

      return () => {
        controlStateListeners.delete(listener)
      }
    },
    readControlState: () => ipcRenderer.invoke(channel.uiDisplayControlState)
  }
}

const uiDisplayPort = createUiDisplayPortBridge()

const bridge: MatrixUiBridge = {
  agentComputer: {
    watch: (id, target) => ipcRenderer.invoke(MATRIX_AGENT_COMPUTER_IPC.watch, id, target),
    read: id => ipcRenderer.invoke(MATRIX_AGENT_COMPUTER_IPC.read, id),
    close: id => ipcRenderer.send(MATRIX_AGENT_COMPUTER_IPC.close, id),
    subscribe: (id, change) => {
      const listener = (_event: Electron.IpcRendererEvent, streamId: string, clear: boolean) => {
        if (streamId === id) {change(clear)}
      }

      ipcRenderer.on(MATRIX_AGENT_COMPUTER_IPC.change, listener)

      return () => ipcRenderer.removeListener(MATRIX_AGENT_COMPUTER_IPC.change, listener)
    }
  },
  agentScreen: {
    request: input => ipcRenderer.invoke(MATRIX_AGENT_SCREEN_IPC.request, input),
    connect: (ticket, id) => ipcRenderer.invoke(MATRIX_AGENT_SCREEN_IPC.stream, ticket, id),
    send: (id, bytes) => ipcRenderer.send(MATRIX_AGENT_SCREEN_IPC.data, id, 'send', bytes),
    acknowledge: (id, sequence) => ipcRenderer.send(MATRIX_AGENT_SCREEN_IPC.data, id, 'ack', sequence),
    disconnect: (id, clean) => ipcRenderer.send(MATRIX_AGENT_SCREEN_IPC.data, id, 'close', clean),
    subscribe: (id, receive) => {
      const listener = (_event: Electron.IpcRendererEvent, streamId: string, value: AgentScreenStreamEvent) => {
        if (streamId === id) {receive(value)}
      }

      ipcRenderer.on(MATRIX_AGENT_SCREEN_IPC.data, listener)

      return () => ipcRenderer.removeListener(MATRIX_AGENT_SCREEN_IPC.data, listener)
    }
  },
  // Fire and forget: main validates the three closed fields before writing main.log.
  windowFailureDiagnostic: value => {
    void Promise.resolve(ipcRenderer.invoke(channel.ui, { kind: 'windowFailureDiagnostic', value })).catch(() => {})
  },
  awareness: {
    read: () => invoke('awarenessRead'),
    change: (identity, roomId, action) => ipcRenderer.invoke(channel.ui, {kind:'awarenessChange', identity, roomId, action})
  },
  betaFeatures: () => invoke('betaFeaturesRead'),
  ownerLocation: {
    read: () => invoke('ownerLocationRead'),
    setEnabled: enabled => ipcRenderer.invoke(channel.ui, { kind: 'ownerLocationSetEnabled', enabled })
  },
  drive: {
    read: () => ipcRenderer.invoke(MATRIX_DRIVE_IPC.request, { kind: 'read' }),
    search: (query, scope, requestId) => ipcRenderer.invoke(MATRIX_DRIVE_IPC.request, { kind: 'search', query, scope, requestId }),
    cancelSearch: requestId => ipcRenderer.invoke(MATRIX_DRIVE_IPC.request, { kind: 'cancelSearch', requestId }),
    connect: () => ipcRenderer.invoke(MATRIX_DRIVE_IPC.request, { kind: 'connect' }),
    chooseFolder: () => ipcRenderer.invoke(MATRIX_DRIVE_IPC.request, { kind: 'chooseFolder' }),
    cancelSignIn: () => ipcRenderer.invoke(MATRIX_DRIVE_IPC.request, { kind: 'cancelSignIn' }),
    disconnect: () => ipcRenderer.invoke(MATRIX_DRIVE_IPC.request, { kind: 'disconnect' }),
    enter: id => ipcRenderer.invoke(MATRIX_DRIVE_IPC.request, { kind: 'enter', id }),
    back: () => ipcRenderer.invoke(MATRIX_DRIVE_IPC.request, { kind: 'back' }),
    preview: id => ipcRenderer.invoke(MATRIX_DRIVE_IPC.request, { kind: 'preview', id }),
    closePreview: token => ipcRenderer.invoke(MATRIX_DRIVE_IPC.request, { kind: 'closePreview', token }),
    open: id => ipcRenderer.invoke(MATRIX_DRIVE_IPC.request, { kind: 'open', id }),
    reveal: () => ipcRenderer.invoke(MATRIX_DRIVE_IPC.request, { kind: 'reveal' }),
    share: () => ipcRenderer.invoke(MATRIX_DRIVE_IPC.request, { kind: 'share' }),
    create: (entry, name) => ipcRenderer.invoke(MATRIX_DRIVE_IPC.request, { kind: 'create', entry, name }),
    upload: entry => ipcRenderer.invoke(MATRIX_DRIVE_IPC.request, { kind: 'upload', entry }),
    uploadItems: (items, destination) =>
      // Only the named fields cross: main refuses anything else on an item or the request.
      ipcRenderer.invoke(MATRIX_DRIVE_IPC.request, {
        kind: 'uploadItems',
        items: items.map(({ pathSegments, bytes }) => ({ pathSegments, bytes })),
        ...('targetFolderId' in destination
          ? { targetFolderId: destination.targetFolderId }
          : { openFolderId: destination.openFolderId })
      }),
    taskStatus: roomId => ipcRenderer.invoke(MATRIX_DRIVE_IPC.request, { kind: 'taskStatus', roomId }),
    sendTask: input => ipcRenderer.invoke(MATRIX_DRIVE_IPC.request, { kind: 'sendTask', input }),
    importPlan: () => ipcRenderer.invoke(MATRIX_DRIVE_IPC.request, { kind: 'importPlan' }),
    importRun: planId => ipcRenderer.invoke(MATRIX_DRIVE_IPC.request, { kind: 'importRun', planId }),
    importCancel: planId => ipcRenderer.invoke(MATRIX_DRIVE_IPC.request, { kind: 'importCancel', planId }),
    subscribe: listener => {
      const receive = (_event: Electron.IpcRendererEvent, view: MatrixDriveView) => listener(view)
      ipcRenderer.on(MATRIX_DRIVE_IPC.changed, receive)

      return () => ipcRenderer.removeListener(MATRIX_DRIVE_IPC.changed, receive)
    }
  },
  work: {
    getSurfaceMode: () => ipcRenderer.invoke(MATRIX_WORK_IPC.request, { kind: 'getSurfaceMode' }),
    runCommand: command => ipcRenderer.invoke(MATRIX_WORK_IPC.request, { kind: 'runCommand', command }),
    openRelayApproval: ({ threadId, runId }) => ipcRenderer.invoke(MATRIX_WORK_IPC.request, { kind: 'openRelayApproval', threadId, runId }),
    setSurfaceMode: (projectId, mode) => ipcRenderer.invoke(MATRIX_WORK_IPC.request, { kind: 'setSurfaceMode', projectId, mode }),
    onSurfaceModeChanged: listener => {
      const receive = (_event: Electron.IpcRendererEvent, snapshot: WorkSurfaceModeSnapshot | null) => listener(snapshot)
      ipcRenderer.on(MATRIX_WORK_IPC.surfaceModeChanged, receive)

      return () => { ipcRenderer.removeListener(MATRIX_WORK_IPC.surfaceModeChanged, receive) }
    },
    getSidebar: () => ipcRenderer.invoke(MATRIX_WORK_IPC.request, { kind: 'getSidebar' }),
    getAttention: () => ipcRenderer.invoke(MATRIX_WORK_IPC.request, { kind: 'getAttention' }),
    onAttentionChanged: listener => {
      const receive = (_event: Electron.IpcRendererEvent, snapshot: WorkAttentionSnapshot | null) => listener(snapshot)
      ipcRenderer.on(MATRIX_WORK_IPC.attentionChanged, receive)

      return () => { ipcRenderer.removeListener(MATRIX_WORK_IPC.attentionChanged, receive) }
    },
    onSidebarChanged: listener => {
      const receive = (_event: Electron.IpcRendererEvent, snapshot: WorkSidebarSnapshot | null) => listener(snapshot)
      ipcRenderer.on(MATRIX_WORK_IPC.sidebarChanged, receive)

      return () => { ipcRenderer.removeListener(MATRIX_WORK_IPC.sidebarChanged, receive) }
    },
    read: () => ipcRenderer.invoke(MATRIX_WORK_IPC.request, { kind: 'read' }),
    open: () => ipcRenderer.invoke(MATRIX_WORK_IPC.request, { kind: 'open' }),
    retry: () => ipcRenderer.invoke(MATRIX_WORK_IPC.request, { kind: 'retry' }),
    readPet: () => ipcRenderer.invoke(MATRIX_WORK_IPC.request, { kind: 'readPet' }),
    writePet: (revision, pet) => ipcRenderer.invoke(MATRIX_WORK_IPC.request, { kind: 'writePet', revision, pet }),
    readPetCatalog: () => ipcRenderer.invoke(MATRIX_WORK_IPC.request, { kind: 'readPetCatalog' }),
    publishGeneratedPet: input => ipcRenderer.invoke(MATRIX_WORK_IPC.request, { kind: 'publishGeneratedPet', input }),
    beginPetVisit: () => ipcRenderer.invoke(MATRIX_WORK_IPC.request, { kind: 'beginPetVisit' }),
    openPetOverlay: () => ipcRenderer.invoke(MATRIX_WORK_IPC.request, { kind: 'openPetOverlay' }),
    notifyPetChanged: () => ipcRenderer.invoke(MATRIX_WORK_IPC.request, { kind: 'notifyPetChanged' }),
    setWork: on => ipcRenderer.invoke(MATRIX_WORK_IPC.request, { kind: 'setWork', on }),
    openPlanConnect: (plan, trip) => ipcRenderer.invoke(MATRIX_WORK_IPC.request, {
      kind: 'openPlanConnect', ...(plan ? { plan } : {}), ...(trip === undefined ? {} : { trip })
    }),
    openSettings: (page, options) => ipcRenderer.invoke(MATRIX_WORK_IPC.request, {
      kind: 'openSettings', page, ...(options?.instance ? { instance: options.instance } : {}), ...(options?.trip === undefined ? {} : { trip: options.trip })
    }),
    leaveSettings: () => ipcRenderer.invoke(MATRIX_WORK_IPC.request, { kind: 'leaveSettings' }),
    closeSettings: () => ipcRenderer.invoke(MATRIX_WORK_IPC.request, { kind: 'closeSettings' }),
    cancelSettingsTrip: serial => ipcRenderer.invoke(MATRIX_WORK_IPC.request, { kind: 'cancelSettingsTrip', serial }),
    onSettingsTripEnded: listener => {
      const receive = (_event: Electron.IpcRendererEvent, event: WorkSettingsTripEnded) => listener(event)
      ipcRenderer.on(MATRIX_WORK_IPC.settingsTripEnded, receive)

      return () => { ipcRenderer.removeListener(MATRIX_WORK_IPC.settingsTripEnded, receive) }
    },
    onHostSettingsRequested: listener => {
      const receive = (_event: Electron.IpcRendererEvent, target: WorkHostSettingsTarget) => listener(target)
      ipcRenderer.on(MATRIX_WORK_IPC.hostSettingsRequested, receive)

      return () => { ipcRenderer.removeListener(MATRIX_WORK_IPC.hostSettingsRequested, receive) }
    },
    readConnections: () => ipcRenderer.invoke(MATRIX_WORK_IPC.request, { kind: 'readConnections' }),
    readLocalPlans: () => ipcRenderer.invoke(MATRIX_WORK_IPC.request, { kind: 'readLocalPlans' }),
    localPlanAction: (plan, action, trip) => ipcRenderer.invoke(MATRIX_WORK_IPC.request, {
      kind: 'localPlanAction', plan, action, ...(trip === undefined ? {} : { trip })
    }),
    readPlanLabels: () => ipcRenderer.invoke(MATRIX_WORK_IPC.request, { kind: 'readPlanLabels' }),
    readProviderUpdates: () => ipcRenderer.invoke(MATRIX_WORK_IPC.request, { kind: 'readProviderUpdates' }),
    providerUpdateAction: (action, plan) => ipcRenderer.invoke(MATRIX_WORK_IPC.request, {
      kind: 'providerUpdateAction', action, ...(plan ? { plan } : {})
    }),
    onProviderUpdatesChanged: listener => {
      const receive = (_event: Electron.IpcRendererEvent, snapshot: ProviderUpdatesSnapshot | null) => listener(snapshot)
      ipcRenderer.on(MATRIX_WORK_IPC.providerUpdatesChanged, receive)

      return () => { ipcRenderer.removeListener(MATRIX_WORK_IPC.providerUpdatesChanged, receive) }
    },
    readAgentPlans: principal => ipcRenderer.invoke(MATRIX_WORK_IPC.request, { kind: 'readAgentPlans', principal }),
    selectRelay: (principal, model, plan, effort, expectedRevision) => ipcRenderer.invoke(MATRIX_WORK_IPC.request, {
      kind: 'selectRelay', principal, model, ...(plan ? { plan } : {}), ...(effort ? { effort } : {}),
      ...(expectedRevision !== undefined ? { expectedRevision } : {})
    }),
    readRelayPriority: () => ipcRenderer.invoke(MATRIX_WORK_IPC.request, { kind: 'readRelayPriority' }),
    setRelayPriority: (expectedRevision, deviceOrder) => ipcRenderer.invoke(MATRIX_WORK_IPC.request, {
      kind: 'setRelayPriority', expectedRevision, deviceOrder: [...deviceOrder]
    }),
    readOwnerMacs: () => ipcRenderer.invoke(MATRIX_WORK_IPC.request, { kind: 'readOwnerMacs' }),
    readPlanConsent: plan => ipcRenderer.invoke(MATRIX_WORK_IPC.request, { kind: 'readPlanConsent', ...(plan ? { plan } : {}) }),
    setPlanConsent: (consent, plan) => ipcRenderer.invoke(MATRIX_WORK_IPC.request, { kind: 'setPlanConsent', consent, ...(plan ? { plan } : {}) }),
    revokePlanConsent: plan => ipcRenderer.invoke(MATRIX_WORK_IPC.request, { kind: 'revokePlanConsent', ...(plan ? { plan } : {}) }),
    readAccountConsent: () => ipcRenderer.invoke(MATRIX_WORK_IPC.request, { kind: 'readAccountConsent' }),
    setAccountConsent: input => ipcRenderer.invoke(MATRIX_WORK_IPC.request, {
      kind: 'setAccountConsent',
      input: {
        alsoWhenScheduled: input.alsoWhenScheduled,
        ...(input.resumePlan !== undefined ? { resumePlan: input.resumePlan } : {}),
        ...(input.onlyIfUntouched ? { onlyIfUntouched: true } : {})
      }
    }),
    revokeAccountConsent: () => ipcRenderer.invoke(MATRIX_WORK_IPC.request, { kind: 'revokeAccountConsent' }),
    subscribe: listener => {
      const receive = (_event: Electron.IpcRendererEvent, projection: MatrixWorkProjection | null) => listener(projection)
      ipcRenderer.on(MATRIX_WORK_IPC.changed, receive)

      return () => ipcRenderer.removeListener(MATRIX_WORK_IPC.changed, receive)
    },
    onBootstrapUpdated: listener => {
      const receive = (_event: Electron.IpcRendererEvent, event: WorkBootstrapUpdatedEvent) => listener(event)
      ipcRenderer.on(MATRIX_WORK_IPC.bootstrapUpdated, receive)

      return () => ipcRenderer.removeListener(MATRIX_WORK_IPC.bootstrapUpdated, receive)
    }
  },
  companyWork: {
    hostStatus: companyId =>
      ipcRenderer.invoke(MATRIX_COMPANY_WORK_IPC.request, {
        kind: 'hostStatus',
        ...(companyId !== undefined ? { companyId } : {})
      }),
    designateHost: input =>
      ipcRenderer.invoke(MATRIX_COMPANY_WORK_IPC.request, {
        kind: 'designateHost',
        company: input.company,
        companyProject: input.companyProject,
        workProjectId: input.workProjectId,
        workspaceDigest: input.workspaceDigest,
        rootDigest: input.rootDigest,
        custodyAttestation: input.custodyAttestation
      }),
    resumeHost: input =>
      ipcRenderer.invoke(MATRIX_COMPANY_WORK_IPC.request, {
        kind: 'resumeHost',
        company: input.company,
        companyProject: input.companyProject,
        designation: input.designation,
        workProjectId: input.workProjectId,
        workspaceDigest: input.workspaceDigest,
        rootDigest: input.rootDigest,
        custodyAttestation: input.custodyAttestation
      }),
    sealHost: reason =>
      ipcRenderer.invoke(MATRIX_COMPANY_WORK_IPC.request, {
        kind: 'sealHost',
        ...(reason !== undefined ? { reason } : {})
      }),
    syncHost: () => ipcRenderer.invoke(MATRIX_COMPANY_WORK_IPC.request, { kind: 'syncHost' }),
    cleanupStatus: homeId =>
      ipcRenderer.invoke(MATRIX_COMPANY_WORK_IPC.request, {
        kind: 'cleanupStatus',
        ...(homeId !== undefined ? { homeId } : {})
      }),
    executeCleanup: input =>
      ipcRenderer.invoke(MATRIX_COMPANY_WORK_IPC.request, {
        kind: 'executeCleanup',
        homeId: input.homeId,
        designation: input.designation,
        transition: input.transition,
        cleanupKind: input.cleanupKind
      }),
    readPersonalFloor: () => ipcRenderer.invoke(MATRIX_COMPANY_WORK_IPC.request, { kind: 'readPersonalFloor' }),
    drainPersonalFloor: () => ipcRenderer.invoke(MATRIX_COMPANY_WORK_IPC.request, { kind: 'drainPersonalFloor' }),
    acceptPersonalFloor: () => ipcRenderer.invoke(MATRIX_COMPANY_WORK_IPC.request, { kind: 'acceptPersonalFloor' }),
    onHostChanged: listener => {
      const receive = (_event: Electron.IpcRendererEvent, snapshot: CompanyWorkHostSnapshot) => listener(snapshot)
      ipcRenderer.on(MATRIX_COMPANY_WORK_IPC.changed, receive)

      return () => {
        ipcRenderer.removeListener(MATRIX_COMPANY_WORK_IPC.changed, receive)
      }
    },
    designationTarget: (companyId, companyProjectId) =>
      ipcRenderer.invoke(MATRIX_COMPANY_WORK_IPC.request, {
        kind: 'designationTarget',
        companyId,
        companyProjectId
      }),
    teammate: {
      summary: companyId =>
        ipcRenderer.invoke(MATRIX_COMPANY_WORK_IPC.request, {
          kind: 'teammateSummary',
          companyId
        }),
      roster: companyId =>
        ipcRenderer.invoke(MATRIX_COMPANY_WORK_IPC.request, {
          kind: 'teammateRoster',
          companyId
        }),
      threads: companyId =>
        ipcRenderer.invoke(MATRIX_COMPANY_WORK_IPC.request, {
          kind: 'teammateThreads',
          companyId
        }),
      thread: (companyId, threadId, cursor) =>
        ipcRenderer.invoke(MATRIX_COMPANY_WORK_IPC.request, {
          kind: 'teammateThread',
          companyId,
          threadId,
          ...(cursor !== undefined ? { cursor } : {})
        }),
      diff: (companyId, threadId, turn) =>
        ipcRenderer.invoke(MATRIX_COMPANY_WORK_IPC.request, {
          kind: 'teammateDiff',
          companyId,
          threadId,
          turn
        }),
      reply: (companyId, threadId, text, clientRequestId) =>
        ipcRenderer.invoke(MATRIX_COMPANY_WORK_IPC.request, {
          kind: 'teammateReply',
          companyId,
          threadId,
          text,
          clientRequestId
        }),
      deny: (companyId, threadId, requestId, clientRequestId) =>
        ipcRenderer.invoke(MATRIX_COMPANY_WORK_IPC.request, {
          kind: 'teammateDeny',
          companyId,
          threadId,
          requestId,
          clientRequestId
        }),
      stop: (companyId, threadId, runId, clientRequestId) =>
        ipcRenderer.invoke(MATRIX_COMPANY_WORK_IPC.request, {
          kind: 'teammateStop',
          companyId,
          threadId,
          runId,
          clientRequestId
        })
    }
  },
  companies: {
    pending: () => ipcRenderer.invoke(channel.ui, { kind: 'company-pending' }),
    request: companyRequest => ipcRenderer.invoke(channel.ui, { kind: 'company', companyRequest }),
    uploadAvatar: photo => ipcRenderer.invoke(channel.ui, { kind: 'company-avatar-upload', photo }),
    avatar: roomId => ipcRenderer.invoke(channel.ui, { kind: 'company-avatar-read', roomId }),
    search: companySearch => ipcRenderer.invoke(channel.ui, { kind: 'company-search', companySearch }),
    open: companySearchOpen => ipcRenderer.invoke(channel.ui, { kind: 'company-search-open', companySearchOpen }),
    scheduledPosts: {
      available: () => ipcRenderer.invoke(channel.ui, { kind: 'company-scheduled', companyScheduled: { op: 'available' } }),
      list: input => ipcRenderer.invoke(channel.ui, { kind: 'company-scheduled', companyScheduled: { op: 'list', ...input } }),
      schedule: input => ipcRenderer.invoke(channel.ui, { kind: 'company-scheduled', companyScheduled: { op: 'schedule', ...input } }),
      update: input => ipcRenderer.invoke(channel.ui, { kind: 'company-scheduled', companyScheduled: { op: 'update', ...input } }),
      cancel: input => ipcRenderer.invoke(channel.ui, { kind: 'company-scheduled', companyScheduled: { op: 'cancel', ...input } })
    },
    boardWaveA: {
      call: input => ipcRenderer.invoke(channel.ui, { kind: 'company-board-wave-a', companyBoardWaveA: input })
    },
    native: (family, request) =>
      ipcRenderer.invoke(channel.ui, {
        kind: 'company-native',
        companyNativeFamily: family,
        companyNativeRequest: request
      })
  },
  companyDesktop: createMatrixCompanyDesktopBridge(request =>
    ipcRenderer.invoke(channel.ui, { kind: 'company-desktop', companyDesktop: request as MatrixCompanyDesktopRequest })),
  companyPeopleRoles: {
    read: (companyId, identity) =>
      ipcRenderer.invoke(channel.ui, {
        kind: 'company-people-roles-read',
        companyId,
        ...(identity ? { identity: { userId: identity.userId, deviceId: identity.deviceId } } : {})
      }),
    updateDescription: (input, identity) =>
      ipcRenderer.invoke(channel.ui, {
        kind: 'company-people-roles-update',
        input: {
          companyId: input.companyId,
          memberRef: input.memberRef,
          expectedRevision: input.expectedRevision,
          ...(input.title !== undefined ? { title: input.title } : {}),
          ...(input.reportsTo !== undefined ? { reportsTo: input.reportsTo } : {})
        },
        ...(identity ? { identity: { userId: identity.userId, deviceId: identity.deviceId } } : {})
      })
  },
  companyBotProfile: {
    readCompanyBotProfile: (companyId, identity) =>
      ipcRenderer.invoke(channel.ui, {
        kind: 'company-bot-profile-read',
        companyId,
        ...(identity ? { identity: { userId: identity.userId, deviceId: identity.deviceId } } : {})
      }),
    updateCompanyBotProfile: (companyId, payload, identity) =>
      ipcRenderer.invoke(channel.ui, {
        kind: 'company-bot-profile-update',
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
        ...(identity ? { identity: { userId: identity.userId, deviceId: identity.deviceId } } : {})
      }),
    checkCompanyBotHandle: (companyId, handle, identity) =>
      ipcRenderer.invoke(channel.ui, {
        kind: 'company-bot-handle-check',
        companyId,
        handle,
        ...(identity ? { identity: { userId: identity.userId, deviceId: identity.deviceId } } : {})
      }),
    setCompanyBotHandle: (companyId, handle, requestId, identity) =>
      ipcRenderer.invoke(channel.ui, {
        kind: 'company-bot-handle-set',
        input: {
          companyId,
          requestId: requestId ?? globalThis.crypto.randomUUID(),
          handle
        },
        ...(identity ? { identity: { userId: identity.userId, deviceId: identity.deviceId } } : {})
      }),
    uploadCompanyBotPresetAvatar: (companyId, presetId, identity) =>
      ipcRenderer.invoke(channel.ui, {
        kind: 'company-bot-preset-avatar-upload',
        companyId,
        presetId,
        ...(identity ? { identity: { userId: identity.userId, deviceId: identity.deviceId } } : {})
      }),
    uploadCompanyBotAvatarFile: (companyId, photo, identity) =>
      ipcRenderer.invoke(channel.ui, {
        kind: 'company-bot-avatar-file-upload',
        companyId,
        photo:
          photo && typeof photo === 'object'
            ? { type: photo.type, bytes: photo.bytes }
            : photo,
        ...(identity ? { identity: { userId: identity.userId, deviceId: identity.deviceId } } : {})
      })
  },
  companyBaseMac: {
    get: (companyId, identity) =>
      ipcRenderer.invoke(channel.ui, {
        kind: 'companyBaseMacGet',
        companyId,
        ...(identity ? { identity: { userId: identity.userId, deviceId: identity.deviceId } } : {})
      }),
    set: (companyId, input, identity) =>
      ipcRenderer.invoke(channel.ui, {
        kind: 'companyBaseMacSet',
        companyId,
        expectedEpoch: input && typeof input === 'object' ? input.expectedEpoch : undefined,
        ...(input && typeof input === 'object' && input.expirySeconds !== undefined
          ? { expirySeconds: input.expirySeconds }
          : {}),
        ...(identity ? { identity: { userId: identity.userId, deviceId: identity.deviceId } } : {})
      }),
    clear: (companyId, input, identity) =>
      ipcRenderer.invoke(channel.ui, {
        kind: 'companyBaseMacClear',
        companyId,
        ...(input && typeof input === 'object' && input.expectedEpoch !== undefined
          ? { expectedEpoch: input.expectedEpoch }
          : {}),
        ...(identity ? { identity: { userId: identity.userId, deviceId: identity.deviceId } } : {})
      })
  },
  companyOnboarding: {
    get: (companyId, identity) =>
      ipcRenderer.invoke(channel.ui, {
        kind: 'companyOnboardingGet',
        companyId,
        ...(identity ? { identity: { userId: identity.userId, deviceId: identity.deviceId } } : {})
      }),
    retry: (companyId, input, identity) =>
      ipcRenderer.invoke(channel.ui, {
        kind: 'companyOnboardingRetry',
        companyId,
        requestId: input && typeof input === 'object' ? input.requestId : undefined,
        ...(identity ? { identity: { userId: identity.userId, deviceId: identity.deviceId } } : {})
      })
  },
  googleConnections: {
    status: context => ipcRenderer.invoke(MATRIX_GOOGLE_CONNECTION_IPC, { kind: 'status', ...(context ? { context } : {}) }),
    connect: (grant, context) =>
      ipcRenderer.invoke(MATRIX_GOOGLE_CONNECTION_IPC, { kind: 'connect', grant, ...(context ? { context } : {}) }),
    disconnect: groupId => ipcRenderer.invoke(MATRIX_GOOGLE_CONNECTION_IPC, { kind: 'disconnect', groupId }),
    disconnectAccount: () => ipcRenderer.invoke(MATRIX_GOOGLE_CONNECTION_IPC, { kind: 'disconnect-account' }),
    setSourcePreferences: preferences =>
      ipcRenderer.invoke(MATRIX_GOOGLE_CONNECTION_IPC, { kind: 'preferences', preferences }),
    writeProposals: () => ipcRenderer.invoke(MATRIX_GOOGLE_WRITE_IPC, { kind: 'list' }),
    writeProposalAction: input => ipcRenderer.invoke(MATRIX_GOOGLE_WRITE_IPC, { kind: 'action', input })
  },
  aliases: {
    pending: () => ipcRenderer.invoke(channel.ui, { kind: 'alias-pending' }),
    request: aliasRequest => ipcRenderer.invoke(channel.ui, { kind: 'alias', aliasRequest }),
    // Fire and forget: main validates the closed line and writes it to main.log.
    diagnostic: line => {
      void Promise.resolve(ipcRenderer.invoke(channel.ui, { kind: 'aliasDiagnostic', value: line })).catch(() => {})
    }
  },
  chatMemory: {
    list: identity =>
      ipcRenderer.invoke(channel.ui, {
        kind: 'chat-memory',
        op: 'list',
        ...(identity ? { identity: { userId: identity.userId, deviceId: identity.deviceId } } : {})
      }),
    readRoom: (roomId, identity) =>
      ipcRenderer.invoke(channel.ui, {
        kind: 'chat-memory',
        op: 'readRoom',
        roomId,
        ...(identity ? { identity: { userId: identity.userId, deviceId: identity.deviceId } } : {})
      }),
    set: (input, identity) => {
      // Reject malformed mutations before projection can turn them into valid requests.
      if (!input || typeof input !== 'object' ||
          Object.keys(input).some(key => !['v', 'roomId', 'excluded', 'expectedGeneration', 'requestId'].includes(key))) {
        return Promise.resolve({ outcome: 'invalid' })
      }

      return ipcRenderer.invoke(channel.ui, {
        kind: 'chat-memory',
        op: 'set',
        input,
        ...(identity ? { identity: { userId: identity.userId, deviceId: identity.deviceId } } : {})
      })
    }
  },
  contacts: {
    list: identity =>
      ipcRenderer.invoke(channel.ui, {
        kind: 'contacts',
        op: 'list',
        ...(identity ? { identity: { userId: identity.userId, deviceId: identity.deviceId } } : {})
      }),
    read: (contactId, identity) =>
      ipcRenderer.invoke(channel.ui, {
        kind: 'contacts',
        op: 'read',
        contactId,
        ...(identity ? { identity: { userId: identity.userId, deviceId: identity.deviceId } } : {})
      }),
    save: (input, identity) =>
      ipcRenderer.invoke(channel.ui, {
        kind: 'contacts',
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
        ...(identity ? { identity: { userId: identity.userId, deviceId: identity.deviceId } } : {})
      }),
    update: (contactId, input, identity) =>
      ipcRenderer.invoke(channel.ui, {
        kind: 'contacts',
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
        ...(identity ? { identity: { userId: identity.userId, deviceId: identity.deviceId } } : {})
      }),
    remove: (contactId, input, identity) =>
      ipcRenderer.invoke(channel.ui, {
        kind: 'contacts',
        op: 'remove',
        contactId,
        input:
          input && typeof input === 'object'
            ? {
                schemaVersion: input.schemaVersion,
                expectedRevision: input.expectedRevision
              }
            : input,
        ...(identity ? { identity: { userId: identity.userId, deviceId: identity.deviceId } } : {})
      })
  },
  agentAttribution: {
    lookup: (mxids, identity) =>
      ipcRenderer.invoke(channel.ui, {
        kind: 'agent-attribution',
        mxids: Array.isArray(mxids) ? [...mxids] : mxids,
        ...(identity ? { identity: { userId: identity.userId, deviceId: identity.deviceId } } : {})
      })
  },
  guestIntro: {
    list: (assistantId, identity) =>
      ipcRenderer.invoke(channel.ui, {
        kind: 'guest-list',
        assistantId,
        ...(identity ? { identity: { userId: identity.userId, deviceId: identity.deviceId } } : {})
      }),
    send: (input, identity) =>
      ipcRenderer.invoke(channel.ui, {
        kind: 'guest-intro',
        input: {
          assistantId: input.assistantId,
          mxid: input.mxid,
          monthlyMicroUsd: input.monthlyMicroUsd,
          introMessage: input.introMessage
        },
        ...(identity ? { identity: { userId: identity.userId, deviceId: identity.deviceId } } : {})
      }),
    set: (input, identity) =>
      ipcRenderer.invoke(channel.ui, {
        kind: 'guest-set',
        input: {
          assistantId: input.assistantId,
          mxid: input.mxid,
          room: input.room,
          enabled: input.enabled,
          monthlyMicroUsd: input.monthlyMicroUsd
        },
        ...(identity ? { identity: { userId: identity.userId, deviceId: identity.deviceId } } : {})
      })
  },
  assistantReach: {
    read: (assistantId, identity) =>
      ipcRenderer.invoke(channel.ui, {
        kind: 'assistant-reach',
        op: 'read',
        assistantId,
        ...(identity ? { identity: { userId: identity.userId, deviceId: identity.deviceId } } : {})
      }),
    update: (input, identity) =>
      ipcRenderer.invoke(channel.ui, {
        kind: 'assistant-reach',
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
        ...(identity ? { identity: { userId: identity.userId, deviceId: identity.deviceId } } : {})
      }),
    block: (input, identity) =>
      ipcRenderer.invoke(channel.ui, {
        kind: 'assistant-reach',
        op: 'block',
        input:
          input && typeof input === 'object'
            ? { assistantId: input.assistantId, visitorMxid: input.visitorMxid, blockAllAssistants: input.blockAllAssistants }
            : input,
        ...(identity ? { identity: { userId: identity.userId, deviceId: identity.deviceId } } : {})
      }),
    listBlocks: (assistantId, identity) => {
      if (!isValidAssistantReachAssistantId(assistantId) || (identity !== undefined && !isMatrixIdentityFence(identity))) {
        return Promise.resolve({ ok: false, code: 'invalid' as const })
      }

      return ipcRenderer.invoke(channel.ui, {
        kind: 'assistant-reach',
        op: 'list-blocks',
        assistantId,
        ...(identity ? { identity: { userId: identity.userId, deviceId: identity.deviceId } } : {})
      })
    },
    unblock: (value, identity) => {
      const input = parseAssistantReachUnblockInput(value, identity?.userId)

      if (!input || (identity !== undefined && !isMatrixIdentityFence(identity))) {
        return Promise.resolve({ ok: false, code: 'invalid' as const })
      }

      return ipcRenderer.invoke(channel.ui, {
        kind: 'assistant-reach',
        op: 'unblock',
        input,
        ...(identity ? { identity: { userId: identity.userId, deviceId: identity.deviceId } } : {})
      })
    },
    startContactAssistant: (value, identity) => {
      const input = parseContactAssistantStartInput(value, identity?.userId)

      if (!input || (identity !== undefined && !isMatrixIdentityFence(identity))) {
        return Promise.resolve({ ok: false, code: 'invalid' as const })
      }

      return ipcRenderer.invoke(channel.ui, {
        kind: 'assistant-reach',
        op: 'start-contact-assistant',
        input,
        ...(identity ? { identity: { userId: identity.userId, deviceId: identity.deviceId } } : {})
      })
    }
  },
  peerBots: {
    request: (input, identity) =>
      ipcRenderer.invoke(channel.ui, {
        kind: 'peer-bots',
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
        ...(identity ? { identity: { userId: identity.userId, deviceId: identity.deviceId } } : {})
      })
  },
  people: {
    search: input => ipcRenderer.invoke(channel.ui, { kind: 'people-search', input }),
    privacy: () => ipcRenderer.invoke(channel.ui, { kind: 'people-privacy', input: {} }),
    setPrivacy: enabled => ipcRenderer.invoke(channel.ui, { kind: 'people-privacy', input: { enabled } })
  },
  founder: {
    contact: () => ipcRenderer.invoke(channel.ui, { kind: 'founder-contact' })
  },
  clipboard: {
    writeText: async text => {
      await ipcRenderer.invoke(MATRIX_CLIPBOARD_IPC.write, text)
    }
  },
  messageLinks: {
    takePending: () => ipcRenderer.invoke(MATRIX_MESSAGE_LINK_IPC.pending),
    subscribe: listener => {
      const receive = (_event: Electron.IpcRendererEvent, target: MatrixMessageLinkTarget) => {
        listener(target)
        // A live listener consumed the broker's retained copy. Clearing it prevents a later
        // renderer reload from reopening the same OS delivery.
        void Promise.resolve(ipcRenderer.invoke(MATRIX_MESSAGE_LINK_IPC.pending)).catch(() => {})
      }

      ipcRenderer.on(MATRIX_MESSAGE_LINK_IPC.opened, receive)

      return () => ipcRenderer.removeListener(MATRIX_MESSAGE_LINK_IPC.opened, receive)
    }
  },
  inviteLinks: {
    takePending: () => ipcRenderer.invoke(MATRIX_INVITE_LINK_IPC.pending),
    subscribe: listener => {
      const receive = (_event: Electron.IpcRendererEvent, token: string) => {
        listener(token)
        // A live listener owns the process-memory handoff now. Clear the broker's retained copy
        // without logging or persisting it.
        void Promise.resolve(ipcRenderer.invoke(MATRIX_INVITE_LINK_IPC.pending)).catch(() => {})
      }

      ipcRenderer.on(MATRIX_INVITE_LINK_IPC.opened, receive)

      return () => ipcRenderer.removeListener(MATRIX_INVITE_LINK_IPC.opened, receive)
    }
  },
  // The two account subscriptions: booleans, safe model names and one opaque sign-in handle.
  subscriptions: {
    status: () => ipcRenderer.invoke(channel.ui, { kind: 'subscriptionsStatus' }) as Promise<MatrixSubscriptionsStatus>,
    startChatGpt: () =>
      ipcRenderer.invoke(channel.ui, { kind: 'subscriptionChatGptStart' }) as Promise<
        MatrixSubscriptionSignIn | { status: 'cancelled' }
      >,
    pollChatGpt: session =>
      ipcRenderer.invoke(channel.ui, { kind: 'subscriptionChatGptPoll', session }) as Promise<MatrixSubscriptionPoll>,
    cancelChatGpt: async session => {
      await ipcRenderer.invoke(channel.ui, { kind: 'subscriptionChatGptCancel', session })
    },
    disconnectChatGpt: async () => {
      await ipcRenderer.invoke(channel.ui, { kind: 'subscriptionChatGptDisconnect' })
    },
    chatGptTraining: () =>
      ipcRenderer.invoke(channel.ui, { kind: 'subscriptionChatGptTraining' }) as Promise<MatrixChatGptTrainingStatus>,
    confirmChatGptTraining: connectionId =>
      ipcRenderer.invoke(channel.ui, { kind: 'subscriptionChatGptTrainingConfirm', connectionId }) as Promise<MatrixChatGptTrainingConfirmResult>,
    revokeChatGptTraining: () =>
      ipcRenderer.invoke(channel.ui, { kind: 'subscriptionChatGptTrainingRevoke' }) as Promise<MatrixChatGptTrainingRevokeResult>,
    videoConsent: () => ipcRenderer.invoke(channel.ui, { kind: 'videoConsent' }) as Promise<MatrixVideoConsentStatus>,
    allowVideoConsent: () =>
      ipcRenderer.invoke(channel.ui, { kind: 'videoConsentAllow' }) as Promise<MatrixVideoConsentAllowResult>,
    revokeVideoConsent: () =>
      ipcRenderer.invoke(channel.ui, { kind: 'videoConsentRevoke' }) as Promise<MatrixVideoConsentRevokeResult>,
    connectAtumFree: () => ipcRenderer.invoke(channel.ui, { kind: 'subscriptionAtumFreeConnect' }),
    cancelAtumFree: () => ipcRenderer.invoke(channel.ui, { kind: 'subscriptionAtumFreeCancel' }),
    disconnectAtumFree: () => ipcRenderer.invoke(channel.ui, { kind: 'subscriptionAtumFreeDisconnect' }),
    connectOpenCode: value =>
      ipcRenderer.invoke(channel.ui, { kind: 'subscriptionOpenCodeSave', value }) as Promise<MatrixSubscriptionKeyResult>,
    disconnectOpenCode: async () => {
      await ipcRenderer.invoke(channel.ui, { kind: 'subscriptionOpenCodeDisconnect' })
    }
  },
  permissions: {
    status: () => ipcRenderer.invoke(MATRIX_PERMISSIONS_IPC.status),
    openSettings: permission => ipcRenderer.invoke(MATRIX_PERMISSIONS_IPC.settings, permission),
    relaunch: () => ipcRenderer.invoke(MATRIX_PERMISSIONS_IPC.relaunch),
    watch: listener => {
      let stopped = false

      const poll = () => {
        void ipcRenderer
          .invoke(MATRIX_PERMISSIONS_IPC.status)
          .then(snapshot => {
            if (!stopped) {
              listener(snapshot)
            }
          })
          .catch(() => {})
      }

      const timer = setInterval(poll, 1_500)
      poll()

      return () => {
        stopped = true
        clearInterval(timer)
      }
    }
  },
  nativeMac: {
    ssh: action => ipcRenderer.invoke(MATRIX_NATIVE_MAC_IPC.ssh, action),
    confirmCommand: command => ipcRenderer.invoke(MATRIX_NATIVE_MAC_IPC.confirmCommand, command)
  },
  appleMac: {
    appleMacStatus: () => ipcRenderer.invoke(MATRIX_APPLE_MAC_IPC.status),
    appleMacSetSourceEnabled: (source, enabled, options) =>
      ipcRenderer.invoke(MATRIX_APPLE_MAC_IPC.setSourceEnabled, source, enabled, options),
    appleMacRequestPermission: source => ipcRenderer.invoke(MATRIX_APPLE_MAC_IPC.requestPermission, source),
    appleMacOpenSettings: source => ipcRenderer.invoke(MATRIX_APPLE_MAC_IPC.openSettings, source)
  },
  agentSources: {
    read: () => ipcRenderer.invoke(MATRIX_AGENT_SOURCES_IPC.read),
    presented: () => ipcRenderer.invoke(MATRIX_AGENT_SOURCES_IPC.presented),
    set: (gate, enabled) => ipcRenderer.invoke(MATRIX_AGENT_SOURCES_IPC.set, gate, enabled),
    enable: gates => ipcRenderer.invoke(MATRIX_AGENT_SOURCES_IPC.set, gates, true),
    subscribe: listener => {
      const receive = () => listener()
      ipcRenderer.on(MATRIX_AGENT_SOURCES_IPC.changed, receive)

      return () => ipcRenderer.removeListener(MATRIX_AGENT_SOURCES_IPC.changed, receive)
    }
  },
  folderAccess: {
    read: () => ipcRenderer.invoke(MATRIX_FOLDER_ACCESS_IPC.read),
    apply: choices => ipcRenderer.invoke(MATRIX_FOLDER_ACCESS_IPC.apply, choices),
    add: () => ipcRenderer.invoke(MATRIX_FOLDER_ACCESS_IPC.add),
    remove: id => ipcRenderer.invoke(MATRIX_FOLDER_ACCESS_IPC.remove, id)
  },
  checkout: {
    refresh: () => invoke('checkoutRefresh'),
    start: packId => ipcRenderer.invoke(channel.ui, { kind: 'checkoutStart', packId }),
    status: () => invoke('checkoutStatus'),
    resume: () => invoke('checkoutResume'),
    openCheckout: () => invoke('checkoutOpen'),
    dismissTerminal: () => invoke('checkoutDismiss')
  },
  companyStore: {
    refresh: companyId => ipcRenderer.invoke(channel.ui, { kind: 'company-store', companyStoreRequest: { action: 'refresh', companyId } }),
    purchase: (companyId, input) => ipcRenderer.invoke(channel.ui, { kind: 'company-store', companyStoreRequest: { action: 'purchase', companyId, input } }),
    resume: (companyId, idempotencyKey) => ipcRenderer.invoke(channel.ui, { kind: 'company-store', companyStoreRequest: { action: 'resume', companyId, idempotencyKey } }),
    cancel: (companyId, entitlementId) => ipcRenderer.invoke(channel.ui, { kind: 'company-store', companyStoreRequest: { action: 'cancel', companyId, entitlementId } })
  },
  store: {
    refresh: () => invoke('storeRefresh'),
    purchase: input => ipcRenderer.invoke(channel.ui, { kind: 'storePurchase', input }),
    resume: idempotencyKey => ipcRenderer.invoke(channel.ui, { kind: 'storeResume', idempotencyKey }),
    cancel: entitlementId => ipcRenderer.invoke(channel.ui, { kind: 'storeCancel', entitlementId })
  },
  wallet: {
    refresh: () => invoke('walletRefresh'),
    history: before => ipcRenderer.invoke(channel.ui, { kind: 'walletHistory', before })
  },
  voice: {
    microphone: (roomId, mode) => ipcRenderer.invoke(MATRIX_VOICE_IPC.microphone, roomId, mode),
    settings: roomId => ipcRenderer.invoke(MATRIX_VOICE_IPC.request, { kind: 'settings', roomId }),
    transcribe: (roomId, dataUrl, mimeType) =>
      ipcRenderer.invoke(MATRIX_VOICE_IPC.request, { kind: 'transcribe', roomId, dataUrl, mimeType }),
    speak: (roomId, text) => ipcRenderer.invoke(MATRIX_VOICE_IPC.request, { kind: 'speak', roomId, text })
  },
  profiles: {
    read: target => ipcRenderer.invoke('matrix:profiles:read', target),
    open: target => ipcRenderer.invoke('matrix:profiles:open', target),
    change: (scope, change) => ipcRenderer.invoke('matrix:profiles:change', scope, change),
    close: scope => ipcRenderer.invoke('matrix:profiles:close', scope),
    member: userId => ipcRenderer.invoke('matrix:profiles:member', userId)
  },
  linkPreviews: {
    read: (roomId, eventId) => ipcRenderer.invoke(MATRIX_LINK_PREVIEW_IPC.read, roomId, eventId)
  },
  assistants: {
    read: principal => ipcRenderer.invoke('matrix:assistants:read', principal),
    save: change => ipcRenderer.invoke('matrix:assistants:save', change),
    avatar: change => ipcRenderer.invoke('matrix:assistants:avatar', change)
  },
  agentMcp: {
    request: (principal, request) => ipcRenderer.invoke('matrix:agent-mcp:request', principal, request)
  },
  routines: {
    read: principal => ipcRenderer.invoke('matrix:routines:read', principal),
    create: input => ipcRenderer.invoke('matrix:routines:create', input),
    update: input => ipcRenderer.invoke('matrix:routines:update', input),
    run: input => ipcRenderer.invoke('matrix:routines:run', input),
    delete: input => ipcRenderer.invoke('matrix:routines:delete', input),
    runs: (principal, routineId) => ipcRenderer.invoke('matrix:routines:runs', principal, routineId),
    ownerZone: () => ipcRenderer.invoke('matrix:routines:owner-zone')
  },
  backgroundSweep: {
    read: agentPrincipal =>
      ipcRenderer.invoke(channel.ui, { kind: 'backgroundSweep', action: 'read', agentPrincipal }),
    save: (agentPrincipal, write) =>
      ipcRenderer.invoke(channel.ui, { kind: 'backgroundSweep', action: 'save', agentPrincipal, write })
  },
  nativeApps: {
    list: refresh => ipcRenderer.invoke(MATRIX_NATIVE_APPS.list, refresh),
    launch: request => ipcRenderer.invoke(MATRIX_NATIVE_APPS.launch, request),
    end: id => ipcRenderer.invoke(MATRIX_NATIVE_APPS.end, id),
    openArrangementSettings: () => ipcRenderer.invoke(MATRIX_NATIVE_APPS.settings),
    readiness: (roomId, refresh) => ipcRenderer.invoke(MATRIX_NATIVE_APPS.readiness, roomId, refresh),
    onEnded: listener => {
      const receive = (_event: Electron.IpcRendererEvent, id: string) => listener(id)
      ipcRenderer.on(MATRIX_NATIVE_APPS.ended, receive)

      return () => ipcRenderer.removeListener(MATRIX_NATIVE_APPS.ended, receive)
    }
  },
  petDisplay: createMatrixPetDisplayBridge(),
  pets: {
    read: target => ipcRenderer.invoke(channel.ui, { kind: 'petRead', target }),
    write: (target, revision, pet) => ipcRenderer.invoke(channel.ui, { kind: 'petWrite', target, revision, pet }),
    catalog: target => ipcRenderer.invoke(channel.ui, { kind: 'petCatalog', target }),
    beginVisit: target => ipcRenderer.invoke(channel.ui, { kind: 'petVisit', target }),
    choosePhoto: () => ipcRenderer.invoke(channel.ui, { kind: 'petPhoto' }),
    generate: input => ipcRenderer.invoke(channel.ui, { kind: 'petGenerate', input }),
    hatch: input => ipcRenderer.invoke(channel.ui, { kind: 'petHatch', input }),
    adoptPending: target => ipcRenderer.invoke(channel.ui, { kind: 'petAdoptPending', target }),
    recovery: target => ipcRenderer.invoke(channel.ui, { kind: 'petRecovery', target }),
    retryPending: target => ipcRenderer.invoke(channel.ui, { kind: 'petRetryPending', target }),
    discardPending: target => ipcRenderer.invoke(channel.ui, { kind: 'petDiscardPending', target }),
    cancel: operationId => ipcRenderer.invoke(channel.ui, { kind: 'petCancel', operationId }),
    onHatchProgress: listener => {
      const receive = (_event: Electron.IpcRendererEvent, progress: unknown) => listener(progress as never)
      ipcRenderer.on('matrix:pet:hatch-progress', receive)

      return () => ipcRenderer.removeListener('matrix:pet:hatch-progress', receive)
    },
    // Fire and forget: main validates the closed line and writes it to main.log.
    diagnostic: line => {
      void Promise.resolve(ipcRenderer.invoke(channel.ui, { kind: 'petDiagnostic', value: line })).catch(() => {})
    }
  },
  pages: {
    open: input => ipcRenderer.invoke(MATRIX_PAGES_IPC.open, input),
    setBounds: input => ipcRenderer.invoke(MATRIX_PAGES_IPC.bounds, input),
    setVisibility: input => ipcRenderer.invoke(MATRIX_PAGES_IPC.visibility, input),
    focus: viewId => ipcRenderer.invoke(MATRIX_PAGES_IPC.focus, viewId),
    close: viewId => ipcRenderer.invoke(MATRIX_PAGES_IPC.close, viewId),
    onState: listener => {
      const receive = (_event: Electron.IpcRendererEvent, state: MatrixPagesState) => listener(state)
      ipcRenderer.on(MATRIX_PAGES_IPC.state, receive)

      return () => {
        ipcRenderer.removeListener(MATRIX_PAGES_IPC.state, receive)
      }
    }
  },
  apps: {
    onReturn: listener => {
      ipcRenderer.on('matrix:apps:return', listener)

      return () => {
        ipcRenderer.removeListener('matrix:apps:return', listener)
      }
    },
    refresh: () => invoke('appsRefresh'),
    menu: appId => ipcRenderer.invoke(channel.ui, { kind: 'appMenu', appId }),
    history: (appId, cursor) => ipcRenderer.invoke(channel.ui, { kind: 'appHistory', appId, cursor: cursor ?? null }),
    connection: (appId, action, options) =>
      ipcRenderer.invoke(channel.ui, {
        kind: 'appConnection',
        appId,
        action,
        ...(options?.autoConfirm === true ? { autoConfirm: true } : {}),
        ...(options?.panelFlowId !== undefined ? { panelFlowId: options.panelFlowId } : {}),
        // The management dialog's binding: main refuses (`not_sent`) when its state differs.
        ...(options?.expect ? { expect: options.expect } : {})
      }),
    connectionStatus: appId => ipcRenderer.invoke(channel.ui, { kind: 'appConnectionStatus', appId }),
    chat: (appId, locale) => ipcRenderer.invoke(channel.ui, { kind: 'appChat', appId, locale }),
    group: (appId, name, locale) => ipcRenderer.invoke(channel.ui, { kind: 'appGroup', appId, name, locale }),
    botInvite: (appId, roomId) => ipcRenderer.invoke(channel.ui, { kind: 'appBotInvite', appId, roomId }),
    withdraw: appId => ipcRenderer.invoke(channel.ui, { kind: 'appWithdraw', appId }),
    botStatus: appId => ipcRenderer.invoke(channel.ui, { kind: 'appBotStatus', appId }),
    botConsent: (appId, disclosureVersion, locale) => ipcRenderer.invoke(channel.ui, { kind: 'appBotConsent', appId, disclosureVersion, locale }),
    botRevoke: (appId, expect) => ipcRenderer.invoke(channel.ui, { kind: 'appBotRevoke', appId, ...(expect ? { expect } : {}) }),
    botOutcome: (appId, roomId, eventId) => ipcRenderer.invoke(channel.ui, { kind: 'appBotOutcome', appId, roomId, eventId }),
    botApiMedia: input => ipcRenderer.invoke(channel.ui, { kind: 'appBotMedia', ...input }),
    botChips: (appId, roomId) => ipcRenderer.invoke(channel.ui, { kind: 'appBotChips', appId, roomId }),
    botChipsDismiss: (appId, input) =>
      ipcRenderer.invoke(channel.ui, {
        kind: 'appBotChipsDismiss',
        appId,
        roomId: input.roomId,
        instanceId: input.instanceId,
        expectedRevision: input.expectedRevision
      }),
    botIntakeSetup: (appId, target) => ipcRenderer.invoke(channel.ui, { kind: 'appBotIntakeSetup', appId, intakeTarget: target }),
    botIntakeBegin: (appId, target, intakeLifetime) =>
      ipcRenderer.invoke(channel.ui, { kind: 'appBotIntakeBegin', appId, intakeTarget: target, intakeLifetime }),
    botIntakeCancel: intakeLifetime => ipcRenderer.invoke(channel.ui, { kind: 'appBotIntakeCancel', intakeLifetime }),
    botIntakeStatus: (appId, target, intakeLifetime) =>
      ipcRenderer.invoke(channel.ui, { kind: 'appBotIntakeStatus', appId, intakeTarget: target, ...(intakeLifetime ? { intakeLifetime } : {}) }),
    botIntakeSubmit: (appId, values, target, draft, intakeLifetime) =>
      ipcRenderer.invoke(channel.ui, { kind: 'appBotIntakeSubmit', appId, values, intakeTarget: target, intakeLifetime, ...(draft ? { intakeDraft: draft } : {}) }),
    send: (appId, roomId, body, locale, replyTo, quote) =>
      ipcRenderer.invoke(channel.ui, { kind: 'appSend', appId, roomId, body, locale, replyTo, quote }),
    invoke: (appId, roomId, eventId) => ipcRenderer.invoke(channel.ui, { kind: 'appInvoke', appId, roomId, eventId }),
    view: {
      open: input => ipcRenderer.invoke(APP_VIEW_IPC.open, input),
      setBounds: input => ipcRenderer.invoke(APP_VIEW_IPC.bounds, input),
      setVisibility: input => ipcRenderer.invoke(APP_VIEW_IPC.visibility, input),
      focus: id => ipcRenderer.invoke(APP_VIEW_IPC.focus, id),
      back: id => ipcRenderer.invoke(APP_VIEW_IPC.back, id),
      forward: id => ipcRenderer.invoke(APP_VIEW_IPC.forward, id),
      external: id => ipcRenderer.invoke(APP_VIEW_IPC.external, id),
      reload: id => ipcRenderer.invoke(APP_VIEW_IPC.reload, id),
      close: id => ipcRenderer.invoke(APP_VIEW_IPC.close, id),
      onState: listener => {
        const receive = (_event: Electron.IpcRendererEvent, state: AppViewState) => listener(state)
        ipcRenderer.on(APP_VIEW_IPC.state, receive)

        return () => {
          ipcRenderer.removeListener(APP_VIEW_IPC.state, receive)
        }
      }
    }
  },
  consumerBrowser: {
    onPopup: listener => {
      const receive = (_event: Electron.IpcRendererEvent, payload: ConsumerBrowserPopup) => listener(payload)
      ipcRenderer.on(CONSUMER_BROWSER_IPC.popup, receive)

      return () => {
        ipcRenderer.removeListener(CONSUMER_BROWSER_IPC.popup, receive)
      }
    },
    onNotice: listener => {
      const receive = (_event: Electron.IpcRendererEvent, payload: ConsumerBrowserNotice) => listener(payload)
      ipcRenderer.on(CONSUMER_BROWSER_IPC.state, receive)

      return () => {
        ipcRenderer.removeListener(CONSUMER_BROWSER_IPC.state, receive)
      }
    },
    prepare: input => ipcRenderer.invoke(CONSUMER_BROWSER_IPC.prepare, input),
    release: partition => ipcRenderer.invoke(CONSUMER_BROWSER_IPC.release, partition)
  },
  windowFacts: () => ipcRenderer.invoke(MATRIX_WINDOW_CHANNELS.facts),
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
  onDocumentCloseReleased: release => {
    const receive = () => release()

    ipcRenderer.on(MATRIX_WINDOW_CHANNELS.documentCloseReleased, receive)

    return () => ipcRenderer.removeListener(MATRIX_WINDOW_CHANNELS.documentCloseReleased, receive)
  },
  setWindowAppearance: appearance => ipcRenderer.invoke(MATRIX_WINDOW_CHANNELS.setAppearance, appearance),
  setWindowMode: async mode => {
    const result = await ipcRenderer.invoke(MATRIX_WINDOW_CHANNELS.setMode, mode)

    if (!result?.ok) {
      throw new Error('matrix_window_mode_unavailable')
    }
  },
  subscribeWindow: listener => {
    const receive = (_event: Electron.IpcRendererEvent, facts: MatrixWindowFacts) => listener(facts)
    ipcRenderer.on(MATRIX_WINDOW_CHANNELS.factsChanged, receive)

    return () => {
      ipcRenderer.removeListener(MATRIX_WINDOW_CHANNELS.factsChanged, receive)
    }
  },
  terminals: {
    open: (roomId, id) => ipcRenderer.invoke(channel.ui, { kind: 'terminalOpen', roomId, id }),
    close: (roomId, id) => ipcRenderer.invoke(channel.ui, { kind: 'terminalClose', roomId, id }),
    read: (roomId, id) => ipcRenderer.invoke(channel.ui, { kind: 'terminalRead', roomId, id }),
    respond: (roomId, id, result) => ipcRenderer.invoke(channel.ui, { kind: 'terminalRespond', roomId, id, result }),
    subscribe: listener => {
      const receive = (_event: Electron.IpcRendererEvent, value: Parameters<typeof listener>[0]) => listener(value)
      ipcRenderer.on(channel.terminal, receive)

      return () => ipcRenderer.removeListener(channel.terminal, receive)
    }
  },
  snapshot: () => invoke('snapshot'),
  signIn: (method, language) => ipcRenderer.invoke(channel.ui, { kind: 'signIn', method, language }),
  repairOwnerDevice: method => ipcRenderer.invoke(channel.ui, { kind: 'repairOwnerDevice', method }),
  cancelOwnerDeviceRepair: () => ipcRenderer.invoke(channel.ui, { kind: 'cancelOwnerDeviceRepair' }),
  cancelSignIn: () => invoke('cancelSignIn'),
  signOut: options => ipcRenderer.invoke(channel.ui, { kind: 'signOut', forgetKey: options?.forgetKey === true }),
  retry: () => invoke('retry'),
  endDeviceSession: deviceId => ipcRenderer.invoke(channel.ui, { kind: 'endDeviceSession', deviceId }),
  dismissNewSignIn: deviceId => ipcRenderer.invoke(channel.ui, { kind: 'newSignInDismiss', deviceId }),
  document: (roomId, action) => ipcRenderer.invoke(channel.ui, { kind: 'document', roomId, action }),
  previewDocument: roomId => ipcRenderer.invoke(channel.ui, { kind: 'previewDocument', roomId }),
  closeDocumentPreview: token => ipcRenderer.invoke(channel.ui, { kind: 'closeDocumentPreview', token }),
  textDocument: {
    read: token => ipcRenderer.invoke(channel.ui, { kind: 'textDocument', action: 'read', token }),
    write: (token, input) => ipcRenderer.invoke(channel.ui, { kind: 'textDocument', action: 'write', token, input }),
    recoveryRead: token => ipcRenderer.invoke(channel.ui, { kind: 'textDocument', action: 'recoveryRead', token }),
    recoveryWrite: (token, input) =>
      ipcRenderer.invoke(channel.ui, { kind: 'textDocument', action: 'recoveryWrite', token, input }),
    recoveryDiscard: (token, draftRevision) =>
      ipcRenderer.invoke(channel.ui, { kind: 'textDocument', action: 'recoveryDiscard', token, draftRevision })
  },
  pdf: {
    show: (token, bounds) => ipcRenderer.invoke(channel.ui, { kind: 'pdfShow', token, bounds }),
    hide: token => ipcRenderer.invoke(channel.ui, { kind: 'pdfHide', token }),
    close: token => ipcRenderer.invoke(channel.ui, { kind: 'pdfClose', token })
  },
  readDomain: () => invoke('readDomain'),
  cancelDomain: () => invoke('cancelDomain'),
  enrollment: () => invoke('enrollment'),
  repairDeviceAccess: () => invoke('repairDeviceAccess'),
  enrollHermes: () => invoke('enrollHermes'),
  setupAssistant: () => invoke('setupAssistant'),
  revokeHermes: () => invoke('revokeHermes'),
  connectHermes: roomId => ipcRenderer.invoke(channel.ui, { kind: 'connectHermes', roomId }),
  sendAssistant: (roomId, body, locale, transactionId, replyTo) =>
    ipcRenderer.invoke(channel.ui, {
      kind: 'sendAssistant',
      roomId,
      body,
      locale,
      ...(replyTo !== undefined ? { replyTo } : {}),
      ...(transactionId ? { transactionId } : {})
    }),
  // S1: this Mac's device service and moving an agent to the cloud (main asks the owner natively).
  cloudAgent: (request: MatrixCloudAgentRequest) =>
    ipcRenderer.invoke(channel.ui, {
      kind: 'cloudAgent',
      action: request.action,
      ...(request.action === 'moveToCloud' || request.action === 'serviceStatus'
        ? { principal: request.principal }
        : {}),
      ...(request.action === 'stopTurn' ? { roomId: request.roomId, eventId: request.eventId } : {}),
      ...(request.action === 'stopSchedule' ? { roomId: request.roomId, schedule: request.schedule } : {}),
      ...(request.action === 'trialAccept'
        ? { offerVersion: request.offerVersion, disclosureVersion: request.disclosureVersion }
        : {})
    }),
  executionPolicy: {
    read: agentPrincipal => ipcRenderer.invoke(channel.ui, { kind: 'executionPolicy', action: 'read', agentPrincipal })
  },
  agentDesk: {
    control: (agentPrincipal, request) =>
      ipcRenderer.invoke(channel.ui, {
        kind: 'agentControl',
        agentPrincipal,
        action: request.action,
        ...(request.action === 'routine_on' || request.action === 'routine_off' ? { job: request.job } : {})
      }),
    read: (agentPrincipal, request) =>
      ipcRenderer.invoke(channel.ui, {
        kind: 'agentDesk',
        agentPrincipal,
        read: request.read,
        ...(request.read === 'schedule' && request.summary ? { summary: true } : {}),
        ...(request.read === 'files' && request.path !== undefined ? { path: request.path } : {})
      })
  },
  agentHome: {
    read: agentPrincipal => ipcRenderer.invoke(channel.ui, { kind: 'agentHome', action: 'read', agentPrincipal }),
    preflight: (agentPrincipal, target, model) =>
      ipcRenderer.invoke(channel.ui, { kind: 'agentHome', action: 'preflight', agentPrincipal, target, model }),
    move: (agentPrincipal, preflightId, acceptCheckpointLoss) =>
      ipcRenderer.invoke(channel.ui, {
        kind: 'agentHome',
        action: 'move',
        agentPrincipal,
        preflightId,
        acceptCheckpointLoss: acceptCheckpointLoss === true
      }),
    cancel: agentPrincipal => ipcRenderer.invoke(channel.ui, { kind: 'agentHome', action: 'cancel', agentPrincipal }),
    model: (agentPrincipal, model) =>
      ipcRenderer.invoke(channel.ui, { kind: 'agentHome', action: 'model', agentPrincipal, model })
  },
  modelDestinations: {
    read: agentPrincipal => ipcRenderer.invoke(channel.ui, { kind: 'modelDestinations', action: 'read', agentPrincipal }),
    write: (agentPrincipal, destination, model) =>
      ipcRenderer.invoke(channel.ui, {
        kind: 'modelDestinations',
        action: 'write',
        agentPrincipal,
        destination,
        model
      }),
    writeSubscription: (agentPrincipal, source, model, effort) =>
      ipcRenderer.invoke(channel.ui, {
        kind: 'modelDestinations',
        action: 'writeSubscription',
        agentPrincipal,
        source,
        model,
        effort
      }),
    cap: (agentPrincipal, dailyProtons) =>
      ipcRenderer.invoke(channel.ui, { kind: 'modelDestinations', action: 'cap', agentPrincipal, dailyProtons })
  },
  retryReadiness: () => ipcRenderer.invoke(channel.ui, { kind: 'retryReadiness' }),
  reconnectAgent: principal => ipcRenderer.invoke(channel.ui, { kind: 'reconnectAgent', principal }),
  openStorageSettings: () => ipcRenderer.invoke(channel.ui, { kind: 'openStorageSettings' }),
  icloudKeychain: enabled => ipcRenderer.invoke(channel.ui, { kind: 'icloudKeychain', enabled: enabled === true }),
  // Isolated local security sheet (C4B-1 §3.1): normal UI sends only open/cancel intent.
  securitySheet: {
    open: (intent: MatrixSecuritySheetIntent) => ipcRenderer.invoke(channel.ui, { kind: 'securitySheetOpen', intent }),
    cancel: () => invoke('securitySheetCancel')
  },
  ...(uiDisplayPort ? { displayPort: uiDisplayPort } : {}),
  firstRun: {
    start: input =>
      ipcRenderer.invoke(channel.ui, {
        kind: 'firstRunStart',
        locale: input.locale,
        ending: input.ending,
        ...(input.roomId ? { roomId: input.roomId } : {})
      }),
    allow: input =>
      ipcRenderer.invoke(channel.ui, {
        kind: 'firstRunAllow',
        locale: input.locale,
        ...(input.roomId ? { roomId: input.roomId } : {})
      }),
    decline: () => invoke('firstRunDecline'),
    finish: () => invoke('firstRunFinish')
  },
  openTopUp: () => ipcRenderer.invoke(channel.ui, { kind: 'openTopUp' }),
  cancelHermes: roomId => ipcRenderer.invoke(channel.ui, { kind: 'cancelHermes', roomId }),
  createAgent: (name, persona, hireConfirmed) => ipcRenderer.invoke(channel.ui, { kind: 'createAgent', name, persona, hireConfirmed }),
  importAgent: (name, hireConfirmed) => ipcRenderer.invoke(channel.ui, { kind: 'importAgent', name, hireConfirmed }),
  openAgents: () => ipcRenderer.invoke(channel.ui, { kind: 'openAgents' }),
  hireAgent: (name, listingId, hireConfirmed) =>
    ipcRenderer.invoke(channel.ui, { kind: 'hireAgent', name, listingId, hireConfirmed }),
  retireAgent: principal => ipcRenderer.invoke(channel.ui, { kind: 'retireAgent', principal }),
  renewAgent: assistantId => ipcRenderer.invoke(channel.ui, { kind: 'renewAgent', assistantId }),
  useAtumModel: () => ipcRenderer.invoke(channel.ui, { kind: 'useAtumModel' }),
  command: (command: MatrixCommand) => ipcRenderer.invoke(channel.ui, { kind: 'command', command }),
  attend: roomId => ipcRenderer.invoke(channel.ui, { kind: 'command', command: { kind: 'attend', roomId } }),
  typing: (roomId, typing) =>
    ipcRenderer.invoke(channel.ui, { kind: 'command', command: { kind: 'typing', roomId, typing } }),
  cacheRoster: rows => ipcRenderer.invoke(channel.ui, { kind: 'command', command: { kind: 'cacheRoster', rows } }),
  openLink: url => ipcRenderer.invoke(channel.ui, { kind: 'openLink', url }),
  openSourceNotices: title => ipcRenderer.invoke(channel.ui, { kind: 'openSourceNotices', title }),
  // Sanitize any fallback/legacy snapshot surface as defense in depth; desktop human chat
  // streams over the direct MessageChannelMain `displayPort` bridge above.
  subscribeUpdates: listener => {
    const receive = (_event: Electron.IpcRendererEvent, update: MatrixSnapshotUpdate) => {
      if (matrixSnapshotUpdate(update)) {
        listener(sanitizeMatrixSnapshotUpdateForUi(update))
      }
    }
    ipcRenderer.on(channel.snapshot, receive)

    return () => {
      ipcRenderer.removeListener(channel.snapshot, receive)
    }
  },
  snapshotResync: () => ipcRenderer.invoke(channel.ui, { kind: 'snapshotResync' }).then(() => {}),
  // Whole snapshots for a listener that wants them: merged here, generation-fenced and sanitized.
  subscribe: listener => {
    const lanes = createMatrixSnapshotDecoder()
    const receive = (_event: Electron.IpcRendererEvent, update: MatrixSnapshotUpdate) => {
      const safe = matrixSnapshotUpdate(update) ? sanitizeMatrixSnapshotUpdateForUi(update) : null
      const snapshot = safe ? lanes.apply(safe) : null

      if (snapshot) {
        listener(sanitizeMatrixSnapshotForUi(snapshot))
      } else if (snapshot === null) {
        void ipcRenderer.invoke(channel.ui, { kind: 'snapshotResync' }).catch(() => {})
      }
    }
    ipcRenderer.on(channel.snapshot, receive)
    void ipcRenderer.invoke(channel.ui, { kind: 'snapshotResync' }).catch(() => {})

    return () => {
      ipcRenderer.removeListener(channel.snapshot, receive)
    }
  }
}

contextBridge.exposeInMainWorld('atumMatrix', bridge)
