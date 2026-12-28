import { type ReactNode, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'

import { AppCatalogAvatar } from '@/app/atum/app-catalog-presentation'
import { AtumConsumerBrowser, type ConsumerBrowserTab, createConsumerBrowserTab } from '@/app/atum/consumer-browser'
import { AtumPdfPane } from '@/app/atum/pdf-pane'
import type { AtumShellFrameMotion } from '@/app/atum/shell-frame'
import { AtumWorkspaceSurface } from '@/app/atum/workspace-surface'
import { ImagePreview, SourcePreview } from '@/components/chat/source-preview'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { ErrorState, NoticeBand } from '@/components/ui/error-state'
import { Tip } from '@/components/ui/tooltip'
import { useI18n } from '@/i18n'
import { appSurfaceIcon } from '@/lib/atum-app-surface-icons'
import { ATUM_SIDE_PANEL_DEFAULT_WIDTH } from '@/lib/atum-shell-geometry'
import { ChevronLeft, Code, FileText, RefreshCw, Spinner, World } from '@/lib/icons'
import { shikiLanguageForFilename } from '@/lib/markdown-code'
import { phosphorIcon } from '@/lib/phosphor-icon'

import { appLocalizedCopy } from '../../shared/app-catalog'
import { isBotApiRoomForApp } from '../../shared/bot-api-room'
import { browserUpdateUrl } from '../../shared/browser/update-restore'
import type { MatrixDocumentPreview, MatrixSnapshot } from '../../shared/matrix'
import { computerRoom, computerTarget } from '../../shared/matrix-agent-computer'
import { computerCopy } from '../../shared/matrix-agent-computer-copy'
import type { MatrixDrivePreview, MatrixDriveRow } from '../../shared/matrix-drive'

import { MatrixAgentDeskFace } from './agent-desk'
import { matrixAgentDeskAgent } from './agent-desk-model'
import { MatrixAgentComputerPane } from './agent-screen/computer'
import type { AgentScreenTransport } from './agent-screen/transport'
import { agentScreenAskEvent } from './agent-screen/use-status'
import { directAppBot } from './app-bots/direct-app'
import { type AppPageTab, type AppPanelPages, closePageTab, openPageTab, reconcilePageTabs } from './app-bots/page-tabs'
import { AppBotPanel } from './app-bots/panel'
import { APP_PANEL_MIN_WIDTH, fitAppPanelWidth, readAppPanelWidth, saveAppPanelWidth } from './app-bots/panel-width'
import type { AppBotRouteRequest } from './app-bots/route-request'
import { MatrixAgentPanel, type MatrixAgentPanelFocus } from './assistant-info-panel'
import { registerBrowserUpdateCheckpoint, saveBrowserUpdate, takeBrowserUpdate } from './browser-update-checkpoint'
import { useMatrixCopy } from './copy'
import { MatrixDocumentStatus, useDocumentCopy } from './document-link'
import { formatDriveSize } from './drive'
import { matrixDriveCopy } from './drive-copy'
import { $matrixDrivePdfLease } from './drive-finder'
import type { MatrixPanelContext } from './panel-context'
import { roomAgentActivity, snapshotForRoom } from './room-agent'
import { matrixRosterAgentName } from './roster-model'
import { useOptionalMatrixSnapshotStore, useOptionalStore } from './snapshot-atoms'
import { MatrixTerminalPane, useMatrixTerminalRead } from './terminal'
import { registerMatrixDocumentDetach, runMatrixDocumentAction } from './text-document-actions'
import { matrixTextDocumentLease } from './text-document-lease'
import { MatrixTextDocumentPane } from './text-document-pane'
import { useMatrixCloudStop } from './use-cloud-stop'
import { useLiveRoomMessages } from './use-live-room-messages'
import { useMatrixWorkbenchCopy } from './workbench-copy'
import { MatrixWorkbenchLauncher } from './workbench-launcher'
import { matrixWorkbenchCrowdsRoster, matrixWorkbenchScope } from './workbench-scope'

export { matrixWorkbenchCrowdsRoster, matrixWorkbenchScope }
import {
  activateMatrixWorkbenchRecentAccount,
  type MatrixWorkbenchRecent,
  matrixWorkbenchRecentFromBrowser,
  matrixWorkbenchRecentFromDocument,
  matrixWorkbenchRecentStorage,
  readMatrixWorkbenchRecents,
  recordMatrixWorkbenchRecent
} from './workbench-recents'

type MatrixWorkbenchSelection =
  | 'agent'
  | 'document'
  | 'drive'
  /** An app room's pinned root tab; the new tab (`launcher`) while the room has no app. */
  | 'home'
  | 'launcher'
  | 'screen'
  | `app-page:${string}`
  | `browser:${string}`
  | `terminal:${string}`

const ScreenIcon = phosphorIcon('monitor')

export interface MatrixDrivePreviewRequest extends MatrixDriveRow {
  scope: string
  serial: number
}

interface MatrixWorkbenchTabState {
  /** The app's own pages, open beside its root tab, for the app and version they were opened under. */
  appPages?: { owner: string; tabs: readonly AppPageTab[] }
  /** Bumped by every press on the app's root tab. */
  appHomeSerial?: number
  browsers: ConsumerBrowserTab[]
  scope: string
  deskRequest?: number
  documentOpen: boolean
  /** Only Watch opens Computer. A replacement agent never inherits an open tab. */
  screenBinding?: string
  /** Preserved across onScreenRequestConsumed so a fresh Screen pane honors 1-click Take control. */
  screenTakeSerial?: number
  /** Bumped when opening Computer from the Agent Card / Desk so Browser opens immediately. */
  screenBrowserSerial?: number
  selected: MatrixWorkbenchSelection
}

interface DrivePreviewKinds {
  pdf: string
  image: string
  text: string
  word: string
  spreadsheet: string
  presentation: string
  file: string
}

function drivePreviewKind(
  name: string,
  previewKind: MatrixDrivePreview['kind'] | undefined,
  kinds: DrivePreviewKinds
): string {
  const extension = name.split('.').at(-1)?.toLocaleLowerCase() ?? ''

  if (['doc', 'docx'].includes(extension)) {
    return kinds.word
  }

  if (['xls', 'xlsx', 'csv'].includes(extension)) {
    return kinds.spreadsheet
  }

  if (['ppt', 'pptx'].includes(extension)) {
    return kinds.presentation
  }

  if (previewKind === 'pdf') {
    return kinds.pdf
  }

  if (previewKind === 'image') {
    return kinds.image
  }

  if (previewKind === 'text') {
    return kinds.text
  }

  return kinds.file
}

function formatDrivePreviewDate(value: number, locale: string): string {
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(value)
}

/**
 * Whether opening the side panel should fold the roster away: at a narrow (but not
 * compact) window, rail + roster + an even split leave the chat a column a few words
 * wide. The sidebar toggle brings the roster back.
 */
/** Keyed by account/room/selection, never the legacy workbench store. */
export function MatrixWorkbench({
  snapshot,
  hidden,
  compact,
  expanded,
  percent,
  motion,
  windowControls,
  obstructed,
  onClose,
  onExpand,
  onPercentChange,
  preferredWidth,
  onWidthChange,
  onTabCountChange,
  appRouteRequest,
  onAppRouteRequestConsumed,
  onBrowserUpdateRestored,
  documentRequest,
  deskRequest,
  agentFocus,
  screenRequest,
  screenRunning,
  screenTakeRequest,
  screenPreferBrowser,
  onScreenRequestConsumed,
  onScreenActiveChange,
  screenTransport,
  browserRequest,
  terminalRequest,
  driveRequest,
  onDriveRequestClose,
  onAskDrivePreview,
  onOpenDrive,
  onConversationFail,
  onConversationBackground,
  onPanelContext
}: {
  snapshot: MatrixSnapshot
  hidden: boolean
  compact: boolean
  expanded: boolean
  percent: number
  motion: AtumShellFrameMotion
  windowControls: ReactNode
  obstructed: boolean
  onClose(): void
  onExpand(value: boolean): void
  onPercentChange(value: number): void
  /**
   * The panel's px width to keep while it fits (Work's 540 px until dragged), and where a drag reports it. An app's
   * panel keeps its own remembered width instead (A4-S1D), opening at the same default.
   */
  preferredWidth?: number
  onWidthChange?(width: number): void
  /** The shell consumes this for its collapsed plus/count affordance. */
  onTabCountChange?(count: number): void
  appRouteRequest?: AppBotRouteRequest
  onBrowserUpdateRestored?(scope: string): void
  onAppRouteRequestConsumed?(serial: number): void
  /** Parent increments this from an explicit “show linked document” action. */
  documentRequest?: number
  /** Bumped by the chat's Watch or its panel toggle: bring the agent's own tab to the front. */
  deskRequest?: number
  /** The agent's tab opened for a field: its name to rename, or its routines. */
  agentFocus?: MatrixAgentPanelFocus
  /** Bumped only by the chat's Watch (on demand): open the agent's Computer tab. */
  screenRequest?: number
  /** Whether the agent's cloud browser is currently running (opens Computer straight to Browser). */
  screenRunning?: boolean
  /** Bumped by a 1-click "Take control" prompt in chat to acquire control on open. */
  screenTakeRequest?: number
  /** Bumped when opening Computer directly to the browser (e.g. from the Agent Card). */
  screenPreferBrowser?: boolean
  onScreenRequestConsumed?(serial: number): void
  /** Reports whether the Screen tab is currently open and visible to the user. */
  onScreenActiveChange?(active: boolean): void
  /** null revokes the transport. An omitted value can bridge a transient parent update. */
  screenTransport?: AgentScreenTransport | null
  browserRequest?: { id: string; url: string; scope: string }
  terminalRequest?: { id: string; scope: string; serial: number }
  driveRequest?: MatrixDrivePreviewRequest
  onDriveRequestClose?(): void
  onAskDrivePreview?(request: MatrixDrivePreviewRequest): void
  /** The new tab's Files tool: Atum Drive, the file browser. Absent without Drive. */
  onOpenDrive?(): void
  /** The chat's own failure reporter: with it, an app's panel offers the chat's Conversation controls. */
  onConversationFail?(cause?: unknown): void
  /** Opens the open chat's background picker (the chat header's own); absent where it cannot show. */
  onConversationBackground?(): void
  /** The app page beside this very chat, for its composer; null once it is out of sight. */
  onPanelContext?(context: MatrixPanelContext | null): void
}) {
  const { locale, t } = useI18n()
  const copy = useDocumentCopy()
  const workbenchCopy = useMatrixWorkbenchCopy()
  const matrixCopy = useMatrixCopy()
  const driveCopy = matrixDriveCopy[locale]
  const panelId = useId()
  const scope = matrixWorkbenchScope(snapshot)
  const recentAccountId = snapshot.identity?.userId
  const recentRoomId = snapshot.roomId

  const recentScope = useMemo(
    () => recentAccountId && recentRoomId ? { accountId: recentAccountId, roomId: recentRoomId } : null,
    [recentAccountId, recentRoomId]
  )

  const recentScopeKey = recentScope ? `${recentScope.accountId}\u0000${recentScope.roomId}` : ''
  const recentStorage = useMemo(matrixWorkbenchRecentStorage, [])
  const liveMessages = useLiveRoomMessages(snapshot)
  const liveSnapshot = useMemo(
    () => (liveMessages === snapshot.messages ? snapshot : { ...snapshot, messages: liveMessages }),
    [liveMessages, snapshot]
  )
  const botApp = directAppBot(snapshot)
  const room = snapshot.rooms.find(value => value.id === snapshot.roomId)

  const botApiRoom = Boolean(
    botApp &&
      room &&
      isBotApiRoomForApp(liveMessages, botApp, room.encrypted, {
        room,
        ownUserId: snapshot.identity?.userId
      })
  )

  // An agent's own 1:1 chat opens the panel on that agent's desk (plan P1), and an app's on its own
  // root tab; every other chat keeps the new tab as its home.
  const deskAgent = botApp ? undefined : matrixAgentDeskAgent(snapshot, room)
  const home: MatrixWorkbenchSelection = deskAgent ? 'agent' : 'home'
  const deskName = deskAgent ? matrixRosterAgentName(deskAgent, t.matrixShell.assistantName) : ''
  const computer = window.atumMatrix.agentComputer
  const [retainedScreenTransport, setRetainedScreenTransport] = useState<{
    scope: string
    binding: string
    transport: AgentScreenTransport
  } | null>(null)
  const candidateScreenBinding = deskAgent && room ? JSON.stringify([deskAgent.principal, deskAgent.userId]) : undefined
  const effectiveScreenTransport =
    screenTransport ??
    (screenTransport !== null && retainedScreenTransport?.scope === scope && retainedScreenTransport.binding === candidateScreenBinding
      ? retainedScreenTransport.transport
      : undefined)
  const screenBinding =
    deskAgent &&
    room &&
    (computer ? computerRoom(room, snapshot.identity?.userId, deskAgent) : effectiveScreenTransport)
      ? candidateScreenBinding
      : undefined

  const snapshotStore = useOptionalMatrixSnapshotStore(snapshot.identity)
  const ephemeral = useOptionalStore(snapshotStore?.$ephemeral, undefined)
  const liveAgentSnapshot = useMemo(() => {
    if (!ephemeral || ephemeral.roomId !== room?.id) {
      return liveSnapshot
    }

    return {
      ...liveSnapshot,
      hermesActivity: ephemeral.rawHermesActivity,
      typing: [...ephemeral.typing]
    }
  }, [ephemeral, liveSnapshot, room?.id])

  // The agent's panel reads the snapshot as this room's agent sees it, so another agent's state shows.
  const agentView = useMemo(() => snapshotForRoom(liveAgentSnapshot), [liveAgentSnapshot])

  // The panel's Stop is the composer's: one hook over the same chat signals. The room's own agent
  // activity (room-agent.ts), so another Mac-run agent's work shows here too.
  const cloudStop = useMatrixCloudStop({
    messages: agentView.messages,
    room: deskAgent ? room : undefined,
    snapshot: agentView,
    working: Boolean(
      deskAgent &&
        room &&
        (roomAgentActivity(liveAgentSnapshot, room.id)?.state === 'running' ||
          Boolean(deskAgent.userId && liveAgentSnapshot.typing?.includes(deskAgent.userId)))
    )
  })

  const link = snapshot.linkedDocument

  const hasLink = Boolean(link)
  const hasDrivePreview = driveRequest?.scope === scope

  const initialTabState = useCallback(
    (): MatrixWorkbenchTabState => ({
      scope,
      browsers: [],
      documentOpen: hasLink,
      selected: hasDrivePreview ? 'drive' : hasLink ? 'document' : home
    }),
    [scope, hasLink, hasDrivePreview, home]
  )

  const [tabState, setTabState] = useState<MatrixWorkbenchTabState>(initialTabState)

  const [recentState, setRecentState] = useState<{ entries: MatrixWorkbenchRecent[]; scopeKey: string }>(() => ({
    entries: readMatrixWorkbenchRecents(recentStorage, recentScope),
    scopeKey: recentScopeKey
  }))

  const [reload, setReload] = useState(0)
  const [loadedPreview, setLoadedPreview] = useState<{ scope: string; value: MatrixDocumentPreview } | null>(null)

  const [loadedDrivePreview, setLoadedDrivePreview] = useState<{
    scope: string
    serial: number
    value: MatrixDrivePreview
  } | null>(null)

  const drivePreview =
    loadedDrivePreview?.scope === scope && loadedDrivePreview.serial === driveRequest?.serial
      ? loadedDrivePreview.value
      : null

  // Scope guards paint synchronously; effect cleanup retires the native grant.
  // A room/account/device change must never paint the outgoing saved bytes.
  const preview = loadedPreview?.scope === scope ? loadedPreview.value : null

  const textLease = useMemo(() => preview?.kind === 'editable'
    ? matrixTextDocumentLease(window.atumMatrix, preview.token, preview.name, preview.recovery) : null, [preview])

  const detachRegistration = useRef<(() => void) | null>(null)

  const onDetachReady = useCallback((prepare: (() => Promise<void>) | null) => {
    detachRegistration.current?.()
    detachRegistration.current = prepare ? registerMatrixDocumentDetach(prepare) : null
  }, [])

  useEffect(() => () => {detachRegistration.current?.()}, [])

  const closeWorkbench = useCallback(() => {
    void runMatrixDocumentAction(async () => onClose()).catch(() => {})
  }, [onClose])

  const refreshDocument = useCallback(() => {
    void runMatrixDocumentAction(async () => setReload(value => value + 1)).catch(() => {})
  }, [])

  const [error, setError] = useState(false)
  const [driveError, setDriveError] = useState(false)
  const available = snapshot.state === 'ready' && link?.state === 'linked'
  const availableRef = useRef(available)
  const wasAvailableRef = useRef(available)
  availableRef.current = available
  const roomId = snapshot.roomId!
  const requestRef = useRef(documentRequest)
  const browserRequestRef = useRef<string | undefined>(undefined)
  const terminalRequestRef = useRef<number | undefined>(undefined)
  const driveRequestRef = useRef<number | undefined>(undefined)
  const scopedTabState = tabState.scope === scope ? tabState : initialTabState()
  const tabOpen = scopedTabState.documentOpen && Boolean(link)
  const screenOpen = Boolean(scopedTabState.screenBinding)

  useEffect(() => {
    if (!screenOpen || screenTransport === null || candidateScreenBinding !== scopedTabState.screenBinding) {
      setRetainedScreenTransport(null)
    } else if (screenTransport && scopedTabState.screenBinding) {
      setRetainedScreenTransport({ scope, binding: scopedTabState.screenBinding, transport: screenTransport })
    }
  }, [scope, screenOpen, screenTransport, scopedTabState.screenBinding, candidateScreenBinding])
  const browserTabs = scopedTabState.browsers
  const recents = recentState.scopeKey === recentScopeKey ? recentState.entries : []
  const scopeReady = Boolean(snapshot.identity && snapshot.roomId)

  useEffect(() => {
    if (!scopeReady) {return}

    return registerBrowserUpdateCheckpoint(() => {
      const tabs = browserTabs.filter(tab => tab.url !== 'about:blank' && tab.status !== 'start')
      const urls = tabs.flatMap(tab => tab.status === 'ready' ? browserUpdateUrl(tab.url) ?? [] : [])

      if (urls.length !== tabs.length) {
        throw new Error('browser_update_tab_unavailable')
      }

      saveBrowserUpdate(window.localStorage, scope, {
        urls, selected: tabs.findIndex(tab => scopedTabState.selected === `browser:${tab.id}`), open: !hidden
      })
    })
  }, [scopeReady, scope, browserTabs, scopedTabState.selected, hidden])

  useEffect(() => {
    if (!scopeReady || tabState.scope !== scope) {return}
    const restore = new AbortController()

    void takeBrowserUpdate(window.localStorage, scope, restore.signal).then(saved => {
      if (restore.signal.aborted || !saved) {return}
      const browsers = saved.urls.map(url => createConsumerBrowserTab(url))
      const active = browsers[saved.selected]
      setTabState(current =>
        current.scope === scope
          ? { ...current, browsers, selected: active ? `browser:${active.id}` : current.selected }
          : current
      )

      if (saved.open) {onBrowserUpdateRestored?.(scope)}
    })

    return () => restore.abort()
  }, [scope, scopeReady, tabState.scope, onBrowserUpdateRestored])

  // An editable preview has its own opaque, room-scoped lease. While Matrix
  // reconnects we retain that pane and its local buffer, but mark its I/O
  // unavailable. Other preview kinds keep the usual offline behaviour.
  const retainedEditablePreview = preview?.kind === 'editable' && textLease !== null

  const activeBrowserId = scopedTabState.selected.startsWith('browser:')
    ? scopedTabState.selected.slice('browser:'.length)
    : null

  const terminalTabs = useMemo(() => snapshot.terminals?.filter(tab => tab.open) ?? [], [snapshot.terminals])

  const activeTerminalId = scopedTabState.selected.startsWith('terminal:')
    ? scopedTabState.selected.slice('terminal:'.length) : null

  // Apply a request on the first render too. Focus effects must run with a visible card,
  // even when the panel first mounts with a linked document or another tab was selected.
  const appOwner = botApp ? `${snapshot.petScope ?? ''}:${botApp.app_id}:${botApp.app_version_id}` : null
  const appPages = useMemo(
    () => (appOwner && scopedTabState.appPages?.owner === appOwner ? scopedTabState.appPages.tabs : []),
    [appOwner, scopedTabState.appPages]
  )
  const selectedPageId = scopedTabState.selected.startsWith('app-page:')
    ? scopedTabState.selected.slice('app-page:'.length)
    : null

  const showDesk = Boolean(deskAgent && deskRequest && deskRequest !== scopedTabState.deskRequest)
  const resolved: MatrixWorkbenchSelection =
    showDesk ? 'agent' :
    selectedPageId !== null && !appPages.some(tab => tab.route.id === selectedPageId) ? home :
    activeTerminalId && !terminalTabs.some(tab => tab.id === activeTerminalId) ? home :
    scopedTabState.selected === 'drive' && !hasDrivePreview
      ? home
      : scopedTabState.selected === 'document' && !tabOpen
      ? home
      : activeBrowserId && !browserTabs.some(tab => tab.id === activeBrowserId)
        ? home
        : scopedTabState.selected === 'agent' && !deskAgent
          ? 'launcher'
          : scopedTabState.selected === 'screen' && !screenOpen
            ? home
            : scopedTabState.selected

  const selected: MatrixWorkbenchSelection = resolved === 'home' && !botApp ? 'launcher' : resolved
  const activePageId = selected.startsWith('app-page:') ? selected.slice('app-page:'.length) : null
  // The app's root tab and its pages are one panel, over the app's one native view.
  const appSurface = Boolean(botApp) && (selected === 'home' || activePageId !== null)

  const tabCount =
    (tabOpen ? 1 : 0) + (hasDrivePreview ? 1 : 0) + (screenOpen ? 1 : 0) + appPages.length + browserTabs.length + terminalTabs.length
  const panelAppId = botApp?.app_id
  const [panelWidth, setPanelWidth] = useState<{ appId: string; width: number | null } | null>(null)
  const storedPanelWidth = useMemo(() => (panelAppId ? readAppPanelWidth(panelAppId) : null), [panelAppId])
  const preferredPanelWidth = panelAppId
    ? ((panelWidth?.appId === panelAppId ? panelWidth.width : storedPanelWidth) ?? ATUM_SIDE_PANEL_DEFAULT_WIDTH)
    : preferredWidth
  useMatrixTerminalRead(snapshot, scope, selected.startsWith('terminal:') ? activeTerminalId : null, !hidden && !obstructed)
  const matrixBrowser = window.atumMatrix.consumerBrowser

  const updateScopedTabState = useCallback(
    (update: (current: MatrixWorkbenchTabState) => MatrixWorkbenchTabState) => {
      setTabState(current => (current.scope === scope ? update(current) : current))
    },
    [scope]
  )

  const openAppPage = useCallback<AppPanelPages['open']>(
    (route, purpose) => {
      if (!appOwner) {
        return
      }

      updateScopedTabState(current => ({
        ...current,
        appPages: {
          owner: appOwner,
          tabs: openPageTab(current.appPages?.owner === appOwner ? current.appPages.tabs : [], route, purpose)
        },
        selected: `app-page:${route.id}`
      }))
    },
    [appOwner, updateScopedTabState]
  )

  const reconcileAppPages = useCallback<AppPanelPages['reconcile']>(
    offer =>
      updateScopedTabState(current => {
        if (!current.appPages) {
          return current
        }

        const tabs = current.appPages.owner === appOwner ? reconcilePageTabs(current.appPages.tabs, offer) : []

        // A selected page that closed here leaves the root tab selected (`resolved`), never a
        // page of the same name opened later.
        return tabs === current.appPages.tabs
          ? current
          : {
              ...current,
              appPages: appOwner && tabs.length > 0 ? { owner: appOwner, tabs } : undefined,
              selected:
                current.selected.startsWith('app-page:') && !tabs.some(tab => current.selected === `app-page:${tab.route.id}`)
                  ? 'home'
                  : current.selected
            }
      }),
    [appOwner, updateScopedTabState]
  )

  const recordRecent = useCallback(
    (recent: MatrixWorkbenchRecent | null) => {
      if (!recentScope || !recent) {
        return
      }

      setRecentState({
        entries: recordMatrixWorkbenchRecent(recentStorage, recentScope, recent),
        scopeKey: recentScopeKey
      })
    },
    [recentScope, recentScopeKey, recentStorage]
  )

  const openBrowser = (url: string) => {
    updateScopedTabState(current => {
      if (current.browsers.length + (current.documentOpen && link ? 1 : 0) + terminalTabs.length >= 32) {
        return current
      }

      const browser = createConsumerBrowserTab(url, t.atum.browser.newTab)

      return { ...current, browsers: [...current.browsers, browser], selected: `browser:${browser.id}` }
    })
  }

  const updateBrowser = (next: ConsumerBrowserTab) => {
    recordRecent(matrixWorkbenchRecentFromBrowser(next))
    updateScopedTabState(current => {
      if (!current.browsers.some(tab => tab.id === next.id)) {
        return current
      }

      return { ...current, browsers: current.browsers.map(tab => (tab.id === next.id ? next : tab)) }
    })
  }

  useEffect(() => {
    if (!recentScope) {
      setRecentState({ entries: [], scopeKey: '' })

      return
    }

    activateMatrixWorkbenchRecentAccount(recentStorage, recentScope.accountId)
    setRecentState({
      entries: readMatrixWorkbenchRecents(recentStorage, recentScope),
      scopeKey: recentScopeKey
    })
  }, [recentScope, recentScopeKey, recentStorage])

  useEffect(() => {
    if (!browserRequest || browserRequest.scope !== scope || browserRequestRef.current === browserRequest.id) {
      return
    }

    browserRequestRef.current = browserRequest.id
    updateScopedTabState(current => {
      if (current.browsers.length + (current.documentOpen && link ? 1 : 0) + terminalTabs.length >= 32) {
        return current
      }

      const browser = createConsumerBrowserTab(browserRequest.url, t.atum.browser.newTab)

      return { ...current, browsers: [...current.browsers, browser], selected: `browser:${browser.id}` }
    })
  }, [browserRequest, scope, updateScopedTabState, link, terminalTabs.length, t.atum.browser.newTab])

  useEffect(() => {
    if (terminalRequest?.scope === scope && terminalRequestRef.current !== terminalRequest.serial &&
      terminalTabs.some(tab => tab.id === terminalRequest.id)) {
      terminalRequestRef.current = terminalRequest.serial
      updateScopedTabState(current => ({ ...current, selected: `terminal:${terminalRequest.id}` }))
    }
  }, [terminalRequest, scope, updateScopedTabState, terminalTabs])

  useEffect(() => {
    if (
      !driveRequest ||
      driveRequest.scope !== scope ||
      driveRequest.kind !== 'file' ||
      driveRequestRef.current === driveRequest.serial
    ) {
      return
    }

    driveRequestRef.current = driveRequest.serial
    updateScopedTabState(current => ({ ...current, selected: 'drive' }))
  }, [driveRequest, scope, updateScopedTabState])

  useEffect(() => {
    let disposed = false
    let token: string | undefined
    setLoadedDrivePreview(null)
    setDriveError(false)

    if (!driveRequest || driveRequest.scope !== scope || driveRequest.kind !== 'file') {
      return
    }

    const bridge = window.atumMatrix.drive

    if (!bridge?.preview || !bridge.closePreview) {
      setDriveError(true)

      return
    }

    void bridge
      .preview(driveRequest.id)
      .then(value => {
        token = value.token

        if (disposed) {
          void bridge.closePreview!(token).catch(() => {})
        } else {
          setLoadedDrivePreview({ scope, serial: driveRequest.serial, value })
          // The PDF pane reopens its pages through this lease: Drive's gallery leaves it alone.
          $matrixDrivePdfLease.set(value.kind === 'pdf')
        }
      })
      .catch(() => {
        if (!disposed) {
          setDriveError(true)
        }
      })

    return () => {
      disposed = true
      $matrixDrivePdfLease.set(false)

      if (token) {
        void bridge.closePreview!(token).catch(() => {})
      }
    }
  }, [driveRequest, scope])

  useEffect(() => {
    if (tabState.scope !== scope) {
      setTabState(initialTabState())
    }
  }, [scope, tabState.scope, initialTabState])

  useEffect(() => {
    if (documentRequest === requestRef.current) {
      return
    }

    requestRef.current = documentRequest

    if (link) {
      updateScopedTabState(current => ({ ...current, documentOpen: true, selected: 'document' }))
    }
  }, [documentRequest, link, scope, updateScopedTabState])

  useEffect(() => {
    if (showDesk) {
      updateScopedTabState(current => ({ ...current, deskRequest, selected: 'agent' }))
    }
  }, [deskRequest, showDesk, updateScopedTabState])

  // Selecting an app route (from a chip, message button, or menu) must bring the app pane
  // forward even when a browser or document tab is currently selected in the workbench.
  const appRouteRequestRef = useRef<AppBotRouteRequest | undefined>(undefined)

  useEffect(() => {
    if (!appRouteRequest || appRouteRequest.scope !== scope || appRouteRequestRef.current === appRouteRequest) {
      return
    }

    appRouteRequestRef.current = appRouteRequest

    if (botApp) {
      // The panel opens the page's own tab as soon as it holds the app's menu (it may have already,
      // in this same pass); until then the app's root tab shows it is on its way.
      updateScopedTabState(current =>
        current.selected.startsWith('app-page:') ? current : { ...current, selected: 'home' }
      )
    }
  }, [appRouteRequest, botApp, scope, updateScopedTabState])

  // Watch may be the click that first mounts this panel, so a pending request applies on mount.
  // The shell clears it once consumed, so a later mount never reopens the Screen by itself.
  const screenRequestRef = useRef<number | undefined>(undefined)

  useEffect(() => {
    if (!screenRequest) {
      screenRequestRef.current = undefined

      return
    }

    if (screenRequest === screenRequestRef.current) {
      return
    }

    screenRequestRef.current = screenRequest

    if (screenBinding) {
      updateScopedTabState(current => ({
        ...current,
        screenBinding,
        screenTakeSerial: screenTakeRequest,
        ...(screenPreferBrowser || screenTakeRequest || effectiveScreenTransport
          ? { screenBrowserSerial: (current.screenBrowserSerial ?? 0) + 1 }
          : {}),
        selected: 'screen'
      }))
    }

    onScreenRequestConsumed?.(screenRequest)
  }, [effectiveScreenTransport, onScreenRequestConsumed, screenBinding, screenPreferBrowser, screenRequest, screenTakeRequest, updateScopedTabState])

  const screenTabActive = screenOpen && selected === 'screen' && !hidden

  // A fresh mount after revocation or a binding change must never replay a prior Take control.
  useEffect(() => {
    if (scopedTabState.screenTakeSerial && (!effectiveScreenTransport || screenBinding !== scopedTabState.screenBinding)) {
      updateScopedTabState(current => ({ ...current, screenTakeSerial: undefined }))
    }
  }, [effectiveScreenTransport, screenBinding, scopedTabState.screenBinding, scopedTabState.screenTakeSerial, updateScopedTabState])

  useEffect(() => {
    onScreenActiveChange?.(screenTabActive)
  }, [onScreenActiveChange, screenTabActive])

  useEffect(() => () => onScreenActiveChange?.(false), [onScreenActiveChange])

  useEffect(() => onTabCountChange?.(tabCount), [onTabCountChange, tabCount])

  useEffect(() => {
    if (hidden || obstructed) {
      return
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing) {return}

      // The strip handles its own shortcuts. The chat and panel body normally hold focus.
      if (deskAgent && (event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 't') {
        event.preventDefault()
        updateScopedTabState(current => ({ ...current, selected: 'launcher' }))
      } else if (event.key === 'Escape') {
        if (compact) {
          closeWorkbench()
        } else if (expanded) {
          onExpand(false)
        }
      }
    }

    window.addEventListener('keydown', onKeyDown)

    return () => window.removeEventListener('keydown', onKeyDown)
  }, [hidden, obstructed, compact, expanded, closeWorkbench, onExpand, deskAgent, updateScopedTabState])

  useEffect(() => {
    let disposed = false
    let token: string | undefined
    setLoadedPreview(null)
    setError(false)

    if (!tabOpen || !availableRef.current) {
      return
    }

    void window.atumMatrix
      .previewDocument(roomId)
      .then(value => {
        token = value.token

        if (disposed) {
          void window.atumMatrix.closeDocumentPreview(token).catch(() => {})
        } else {
          recordRecent(matrixWorkbenchRecentFromDocument(value, link?.revision))
          setLoadedPreview({ scope, value })
        }
      })
      .catch(() => {
        if (!disposed) {
          setError(true)
        }
      })

    return () => {
      disposed = true

      if (token) {
        void window.atumMatrix.closeDocumentPreview(token).catch(() => {})
      }
    }
  }, [link?.name, link?.revision, link?.state, recordRecent, reload, roomId, scope, tabOpen])

  useEffect(() => {
    const reconnected = available && !wasAvailableRef.current
    wasAvailableRef.current = available

    // A retained editable preview owns its existing token and lease. Do not
    // fetch another token merely because the transport reconnected. If there
    // was no preview to retain, retry the normal scoped request once.
    if (reconnected && !loadedPreview) { setReload(value => value + 1) }
  }, [available, loadedPreview])

  return (
    <AtumWorkspaceSurface
      activeId={
        selected === 'agent' && deskAgent
          ? 'agent'
          : selected === 'screen' && screenOpen
          ? 'screen'
          : selected === 'drive' && hasDrivePreview
          ? 'drive'
          : selected === 'document' && tabOpen
          ? 'document'
          : selected === 'launcher' || selected === 'home' || activePageId !== null
            ? selected
            : activeTerminalId && selected.startsWith('terminal:')
              ? `terminal:${activeTerminalId}`
              : activeBrowserId
              ? `browser:${activeBrowserId}`
              : undefined
      }
      drawer={compact}
      fitWidth={botApp ? fitAppPanelWidth : undefined}
      fullFrame={expanded}
      hidden={hidden}
      minWidth={botApp ? APP_PANEL_MIN_WIDTH : undefined}
      motionPhase={motion.phase}
      onActivate={id =>
        updateScopedTabState(current => ({
          ...current,
          // The root tab always leads to the app's home, also from one of its own screens.
          ...(id === 'home' ? { appHomeSerial: (current.appHomeSerial ?? 0) + 1 } : {}),
          selected: id as MatrixWorkbenchSelection
        }))
      }
      onAdd={() => updateScopedTabState(current => ({ ...current, selected: 'launcher' }))}
      onClose={closeWorkbench}
      onCloseTab={id => {
        if (id.startsWith('terminal:')) {
          void window.atumMatrix.terminals?.close(roomId, id.slice('terminal:'.length)).catch(() => {})

          return
        }

        if (id.startsWith('app-page:')) {
          updateScopedTabState(current => {
            if (!current.appPages) {
              return current
            }

            const { tabs, next } = closePageTab(current.appPages.tabs, id.slice('app-page:'.length))

            return {
              ...current,
              appPages: tabs.length > 0 ? { ...current.appPages, tabs } : undefined,
              selected: current.selected !== id ? current.selected : next === null ? 'home' : `app-page:${next}`
            }
          })

          return
        }

        if (id === 'launcher') {
          if (tabCount === 0 && !deskAgent && !botApp) {
            closeWorkbench()
          } else {
            updateScopedTabState(current => ({
              ...current,
              selected: current.documentOpen && link ? 'document' : current.browsers.length ? `browser:${current.browsers.at(-1)!.id}` : terminalTabs.at(-1) ? `terminal:${terminalTabs.at(-1)!.id}` : home
            }))
          }

          return
        }

        if (id === 'document') {
          void runMatrixDocumentAction(async () => {
            updateScopedTabState(current => ({
              ...current, documentOpen: false,
              selected: current.selected === 'document' ? home : current.selected
            }))
          }).catch(() => {})

          return
        }

        if (id === 'screen') {
          // Closing the tab unmounts the screen, which hands control back (never a message).
          updateScopedTabState(current => ({
            ...current,
            screenBinding: undefined,
            screenTakeSerial: undefined,
            screenBrowserSerial: undefined,
            selected: current.selected === 'screen' ? home : current.selected
          }))

          return
        }

        if (id === 'drive') {
          onDriveRequestClose?.()
          updateScopedTabState(current => ({
            ...current,
            selected: current.selected === 'drive' ? home : current.selected
          }))

          return
        }

        updateScopedTabState(current => {
          const browsers = current.browsers.filter(tab => `browser:${tab.id}` !== id)

          return {
            ...current,
            browsers,
            selected:
              current.selected === id ? (current.documentOpen && link ? 'document' : home) : current.selected
          }
        })
      }}
      onExpand={onExpand}
      onMotionEnd={motion.finishExit}
      onPercentChange={onPercentChange}
      onWidthChange={
        panelAppId
          ? width => {
              saveAppPanelWidth(panelAppId, width)
              setPanelWidth({ appId: panelAppId, width: readAppPanelWidth(panelAppId) })
            }
          : onWidthChange
      }
      panelId={panelId}
      percent={percent}
      preferredWidth={preferredPanelWidth}
      tabs={[
        // The agent's own tab, pinned first: its face and name, no ×.
        ...(deskAgent
          ? [
              {
                id: 'agent',
                title: deskName,
                icon: <MatrixAgentDeskFace agent={deskAgent} className="ak-avatar ak-avatar--sm atum-desk-tab-face" name={deskName} />,
                pinned: true
              }
            ]
          : []),
        // An app room's panel is its pinned root tab on the left: its pages and new browser/document
        // tabs open to its right instead of pushing the app tab away. Close panel is its way out.
        ...(botApp
          ? [
              {
                id: 'home',
                title: botApp.bot?.display_name ?? appLocalizedCopy(botApp.name, locale, botApp.app),
                icon: <AppCatalogAvatar app={botApp} className="size-5 text-[0.5625rem]" locale={locale} tile />,
                pinned: true
              },
              // The app's own pages, each an ordinary tab right after it.
              ...appPages.map(({ route }) => {
                const Glyph = appSurfaceIcon(route.icon)

                return {
                  id: `app-page:${route.id}`,
                  title: appLocalizedCopy(route.label, locale, route.id),
                  icon: <Glyph aria-hidden className="size-3.5" />
                }
              })
            ]
          : []),
        // The agent's Computer, beside its own tab.
        ...(screenOpen
          ? [{ id: 'screen', title: computerCopy[locale].computer, icon: <ScreenIcon aria-hidden className="size-3.5" /> }]
          : []),
        ...(hasDrivePreview && driveRequest
          ? [{ id: 'drive', title: driveRequest.name, icon: <FileText aria-hidden className="size-3.5" /> }]
          : []),
        ...(tabOpen && link
          ? [{ id: 'document', title: link.name, icon: <FileText aria-hidden className="size-3.5" /> }]
          : []),
        ...terminalTabs.map(tab => ({ id: `terminal:${tab.id}`, title: `${t.rightSidebar.terminal} ${tab.ordinal}`, icon: <Code aria-hidden className="size-3.5" /> })),
        ...browserTabs.map(tab => ({
          id: `browser:${tab.id}`,
          title: tab.title,
          icon: <World aria-hidden className="size-3.5" />
        })),
        ...(selected === 'launcher'
          ? [
              {
                id: 'launcher',
                title: t.atum.workspace.launcherTab,
                icon: <World aria-hidden className="size-3.5" />
              }
            ]
          : [])
      ]}
      windowControls={
        compact ? (
          <>
            {windowControls}
            {/* At compact width the panel covers the chat: a visible way back, not only the far-right icon. */}
            <button
              aria-label={workbenchCopy.backToChatLabel}
              className="flex h-7 shrink-0 items-center gap-0.5 rounded-(--atum-r-control) ps-1 pe-2 text-(length:--atum-t-control) text-(--atum-ink-muted) transition-colors hover:bg-(--atum-hover) hover:text-(--atum-ink) [-webkit-app-region:no-drag]"
              data-matrix-workbench-back
              onClick={closeWorkbench}
              type="button"
            >
              <ChevronLeft aria-hidden className="size-4" strokeWidth={1.8} />
              {workbenchCopy.backToChat}
            </button>
          </>
        ) : (
          windowControls
        )
      }
    >
      <div className="flex h-full min-h-0 flex-col" data-matrix-workbench>
        {/* The agent's one panel, kept while the workbench shows (tab switches keep its state), gone with it. */}
        {deskAgent && room && !hidden && (
          <div className={selected === 'agent' ? 'flex h-full min-h-0 flex-col' : 'hidden'}>
            <MatrixAgentPanel
              active={selected === 'agent'}
              agent={deskAgent}
              cloudStop={cloudStop}
              focus={agentFocus}
              focusRequest={agentFocus ? deskRequest : undefined}
              key={`${snapshot.petScope ?? ''}:${scope}:${deskAgent.principal}`}
              onClose={closeWorkbench}
              onOpenScreen={
                effectiveScreenTransport && screenBinding
                  ? () =>
                      updateScopedTabState(current => ({
                        ...current,
                        screenBinding,
                        screenBrowserSerial: (current.screenBrowserSerial ?? 0) + 1,
                        selected: 'screen'
                      }))
                  : undefined
              }
              room={room}
              screenRunning={screenRunning}
              snapshot={agentView}
            />
          </div>
        )}
        {screenOpen && (
          <div className={selected === 'screen' ? 'flex h-full min-h-0 flex-col' : 'hidden'} data-matrix-agent-screen-tab>
            {room && deskAgent && screenBinding === scopedTabState.screenBinding ? <MatrixAgentComputerPane
              active={selected === 'screen' && !hidden}
              agent={deskAgent}
              askEventId={agentScreenAskEvent(liveMessages, deskAgent.userId)}
              binding={{ agentPrincipal: deskAgent.principal, roomId: room.id }}
              bridge={computer}
              browserFocusRequest={scopedTabState.screenBrowserSerial}
              expanded={expanded}
              key={`${scope}:${deskAgent.principal}`}
              name={deskName}
              onExpand={onExpand}
              takeRequest={scopedTabState.screenTakeSerial}
              target={computerTarget(liveSnapshot, deskAgent)}
              transport={effectiveScreenTransport}
            /> : <p className="atum-screen-line" role="status">{computerCopy[locale].unavailable}</p>}
          </div>
        )}
        {terminalTabs.map(tab => <div className={selected === `terminal:${tab.id}` ? 'flex h-full min-h-0 flex-col' : 'hidden'} key={tab.id}>
          <MatrixTerminalPane active={!hidden && !obstructed && selected === `terminal:${tab.id}`} roomId={roomId} scope={scope} tab={tab} />
        </div>)}
        {tabOpen && link && (
          <div className={selected === 'document' ? 'flex h-full min-h-0 flex-col' : 'hidden'}>
            {/* One slim status row, not a paragraph over every document. */}
            {preview && (
              <div className="flex h-9 shrink-0 items-center gap-2 border-b border-(--atum-line) ps-3 pe-2">
                <MatrixDocumentStatus
                  help={preview.kind === 'editable' ? copy.help : `${copy.previewHelp} ${copy.help}`}
                  label={preview.kind === 'editable' ? workbenchCopy.saves : workbenchCopy.viewOnly}
                />
                <span className="flex-1" />
                <Tip label={t.common.refresh}>
                  <button
                    aria-label={t.common.refresh}
                    className="atum-icon-btn size-7"
                    data-icon-only
                    disabled={!available}
                    onClick={refreshDocument}
                    type="button"
                  >
                    <RefreshCw aria-hidden className="size-3.5" />
                  </button>
                </Tip>
              </div>
            )}
            <div className="min-h-0 flex-1">
              {!available && !retainedEditablePreview ? (
                <NoticeBand className="m-4" role="status" tone="notice">
                  {snapshot.state !== 'ready'
                    ? matrixCopy.offline
                    : link.state === 'reconnect_required'
                      ? copy.reconnect
                      : copy.unavailable}
                </NoticeBand>
              ) : error ? (
                <div className="grid h-full place-items-center p-4" role="alert">
                  <ErrorState title={t.atum.workspace.filesOpenError}>
                    <Button onClick={refreshDocument} size="sm" variant="secondary">
                      {t.common.retry}
                    </Button>
                  </ErrorState>
                </div>
              ) : !preview ? (
                <div className="grid h-full place-items-center p-4">
                  <Spinner className="size-5 animate-spin text-(--atum-ink-muted)" label={t.atum.workspace.documentLoading} />
                </div>
              ) : preview.kind === 'pdf' ? (
                <AtumPdfPane
                  bridge={window.atumMatrix.pdf}
                  hidden={hidden || obstructed || selected !== 'document' || (compact && motion.phase !== 'open')}
                  title={preview.name}
                  token={preview.token}
                />
              ) : preview.kind === 'image' ? (
                <ImagePreview dataUrl={preview.dataUrl} name={preview.name} />
              ) : preview.kind === 'editable' && textLease ? (
                <MatrixTextDocumentPane enabled={available} key={preview.token} lease={textLease} name={preview.name} onDetachReady={onDetachReady} />
              ) : preview.kind === 'text' ? (
                <SourcePreview language={shikiLanguageForFilename(preview.name)} text={preview.text} />
              ) : (
                <EmptyState className="h-full p-4" title={copy.unsupported} />
              )}
            </div>
          </div>
        )}
        {hasDrivePreview && driveRequest && (
          <div
            className={selected === 'drive' ? 'flex h-full min-h-0 flex-col' : 'hidden'}
            data-matrix-drive-preview
          >
            <div className="min-h-0 flex-1 p-(--ak-s4)">
              <div className="h-full min-h-48 overflow-hidden rounded-(--ak-r-lg) border border-(--ak-line) bg-(--ak-fill-quiet)">
                {driveError ? (
                  <div className="grid h-full place-items-center p-(--ak-s4)" role="alert">
                    <ErrorState title={driveCopy.preview.error} />
                  </div>
                ) : !drivePreview ? (
                  <div className="grid h-full place-items-center p-(--ak-s4)">
                    <Spinner className="size-5 animate-spin text-(--atum-ink-muted)" label={driveCopy.preview.loading} />
                  </div>
                ) : drivePreview.kind === 'pdf' ? (
                  <AtumPdfPane
                    bridge={window.atumMatrix.pdf}
                    hidden={hidden || obstructed || selected !== 'drive' || (compact && motion.phase !== 'open')}
                    title={drivePreview.name}
                    token={drivePreview.token}
                  />
                ) : drivePreview.kind === 'image' ? (
                  <ImagePreview dataUrl={drivePreview.dataUrl} name={drivePreview.name} />
                ) : drivePreview.kind === 'text' ? (
                  <SourcePreview language={shikiLanguageForFilename(drivePreview.name)} text={drivePreview.text} />
                ) : (
                  <EmptyState className="h-full p-(--ak-s4)" title={driveCopy.preview.unavailable} />
                )}
              </div>
            </div>
            <div className="shrink-0 border-t border-(--ak-line) p-(--ak-s4)">
              <dl className="grid grid-cols-[auto_1fr] gap-x-(--ak-s4) gap-y-(--ak-s1) [font:var(--ak-t-body)]">
                <dt className="text-(--ak-ink-3)">{driveCopy.preview.kind}</dt>
                <dd className="text-(--ak-ink)">{drivePreviewKind(driveRequest.name, drivePreview?.kind, driveCopy.preview.kinds)}</dd>
                <dt className="text-(--ak-ink-3)">{driveCopy.preview.modified}</dt>
                <dd className="text-(--ak-ink)">{formatDrivePreviewDate(driveRequest.modifiedAt, locale)}</dd>
                <dt className="text-(--ak-ink-3)">{driveCopy.preview.size}</dt>
                <dd className="text-(--ak-ink)">{formatDriveSize(driveRequest.size, locale)}</dd>
              </dl>
              <div className="mt-(--ak-s4) flex items-center gap-(--ak-s2)">
                <Button
                  className="min-w-0 flex-1"
                  disabled={!onAskDrivePreview}
                  onClick={() => onAskDrivePreview?.(driveRequest)}
                >
                  {driveCopy.preview.ask}
                </Button>
                <Button
                  disabled={!window.atumMatrix.drive}
                  onClick={() => void window.atumMatrix.drive?.open(driveRequest.id).catch(() => setDriveError(true))}
                  variant="secondary"
                >
                  {driveCopy.preview.open}
                </Button>
              </div>
            </div>
          </div>
        )}
        {browserTabs.map(tab => (
          <AtumConsumerBrowser
            browser={matrixBrowser}
            hidden={hidden || obstructed || selected !== `browser:${tab.id}` || (compact && motion.phase !== 'open')}
            key={tab.id}
            onOpenExternal={url => window.atumMatrix.openLink(url)}
            onOpenTab={openBrowser}
            onUpdate={updateBrowser}
            tab={tab}
          />
        ))}
        {botApp && <div className={appSurface ? 'h-full min-h-0' : 'hidden'} hidden={!appSurface}>
          <AppBotPanel
            app={botApp}
            botApiRoom={botApiRoom}
            conversation={
              // The app chat's own room and handlers (slice 4): Pin, Notifications, Background.
              room && room.membership === 'join' && onConversationFail
                ? {
                    room,
                    fail: onConversationFail,
                    ...(onConversationBackground
                      ? {
                          onBackground: () => {
                            // The picker sits over the chat: focus mode gives the chat its column back first.
                            if (expanded) {
                              onExpand(false)
                            }

                            onConversationBackground()
                          }
                        }
                      : {})
                  }
                : undefined
            }
            hidden={hidden || !appSurface}
            key={`${snapshot.petScope ?? ''}:${scope}:${botApp.app_version_id}`}
            obstructed={obstructed || (compact && motion.phase !== 'open')}
            onBackToChat={closeWorkbench}
            onPanelContext={context => onPanelContext?.(context && { ...context, scope })}
            onRequestConsumed={onAppRouteRequestConsumed}
            pages={{
              tabs: appPages,
              active: activePageId,
              homeSerial: scopedTabState.appHomeSerial ?? 0,
              open: openAppPage,
              reconcile: reconcileAppPages
            }}
            request={appRouteRequest?.scope === scope ? appRouteRequest : undefined}
            snapshot={snapshot}
          />
        </div>}
        {(!botApp || selected === 'launcher') && <div className={selected === 'launcher' ? 'h-full min-h-0' : 'hidden'} hidden={selected !== 'launcher'}>
          <MatrixWorkbenchLauncher
            active={selected === 'launcher' && !hidden && !obstructed}
            browser={matrixBrowser}
            onDocumentChosen={() =>
              updateScopedTabState(current => ({ ...current, documentOpen: true, selected: 'document' }))
            }
            onOpenBrowser={openBrowser}
            onOpenDrive={
              onOpenDrive
                ? () => {
                    onOpenDrive()

                    // A compact panel covers the main area Drive opens in.
                    if (compact) {
                      closeWorkbench()
                    }
                  }
                : undefined
            }
            onReopenDocument={() =>
              updateScopedTabState(current => ({ ...current, documentOpen: true, selected: 'document' }))
            }
            recents={recents}
            snapshot={snapshot}
          />
        </div>}
      </div>
    </AtumWorkspaceSurface>
  )
}
