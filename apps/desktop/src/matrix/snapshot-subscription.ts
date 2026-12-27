import type { MatrixSnapshot, MatrixUiBridge } from '../../shared/matrix'
import {
  composeUiSnapshot,
  MATRIX_DISPLAY_PORT_MAX_OUTSTANDING_REQUESTS,
  MATRIX_UI_ORIGIN,
  MATRIX_UI_URL,
  type MatrixDisplayPortEnvelope,
  type MatrixDisplayPortUiMessage,
  type MatrixTimelinePagePayload,
  type MatrixUiControlState,
  parseDisplayPortEnvelope,
  parseDisplayPortSdkMessage
} from '../../shared/matrix-display-port'
import {
  sanitizeMatrixSecurityForUi,
  sanitizeMatrixSnapshotUpdateForUi,
  stripNestedUiSecrets
} from '../../shared/matrix-security-sheet'
import { createMatrixSnapshotDecoder, matrixSnapshotUpdate } from '../../shared/matrix-snapshot-lanes'

export const MATRIX_SNAPSHOT_RESYNC_WAIT_MS = 5_000
export const MATRIX_DIRECT_PAGINATE_TIMEOUT_MS = 30_000
/** How long the chat on screen may wait for its successor before the window fails closed to no chat. */
export const MATRIX_DISPLAY_HANDOFF_WAIT_MS = 2_000

interface DirectPersonalPaginator {
  eligible(roomId: string): boolean
  paginate(roomId: string): Promise<MatrixTimelinePagePayload>
}

interface PendingPaginate {
  resolve: (page: MatrixTimelinePagePayload) => void
  reject: (error: Error) => void
  timer: ReturnType<typeof setTimeout>
}

export interface DirectUiSubscriptionTelemetry {
  directUpdatesApplied: number
  directUpdatesDropped: number
  directEphemeralUpdates: number
  directResyncsSent: number
  directPaginateCalls: number
  controlStatesReceived: number
  revokesHandled: number
}

let activeDirectPaginator: DirectPersonalPaginator | null = null

export function isDirectPersonalPaginationRoom(roomId: string): boolean {
  return Boolean(activeDirectPaginator?.eligible(roomId))
}

export function paginateDirectPersonalTimeline(roomId: string): Promise<MatrixTimelinePagePayload> {
  return activeDirectPaginator
    ? activeDirectPaginator.paginate(roomId)
    : Promise.reject(new Error('matrix_display_port_closed'))
}

function closePorts(ports: readonly MessagePort[] | undefined) {
  if (!ports) { return }

  for (const port of ports) {
    try { port.close() } catch { /* already closed */ }
  }
}

function subscribeLegacyHost(
  bridge: Pick<MatrixUiBridge, 'subscribe' | 'subscribeUpdates' | 'snapshotResync'>,
  listener: (snapshot: MatrixSnapshot) => void
): () => void {
  if (!bridge.subscribeUpdates || !bridge.snapshotResync) { return bridge.subscribe(listener) }
  const resync = bridge.snapshotResync.bind(bridge)
  const lanes = createMatrixSnapshotDecoder()
  let asking: ReturnType<typeof setTimeout> | undefined

  const settle = () => { clearTimeout(asking); asking = undefined }

  const ask = () => {
    if (asking) { return }
    asking = setTimeout(settle, MATRIX_SNAPSHOT_RESYNC_WAIT_MS)
    void resync().catch(settle)
  }

  const unsubscribe = bridge.subscribeUpdates(update => {
    const safe = matrixSnapshotUpdate(update) ? sanitizeMatrixSnapshotUpdateForUi(update) : null
    const snapshot = safe ? lanes.apply(safe) : null

    if (snapshot) {
      if (update.kind === 'full') { settle() }
      listener(snapshot)
    } else if (snapshot === null) { ask() }
  })

  ask()

  return () => { settle(); unsubscribe() }
}

/**
 * Post-C4B-1 display subscription: direct `MessageChannelMain` `MessagePort` for human desktop
 * chat composed with main's sanitized `onControlState` lane; minimal fallback for non-desktop/test hosts.
 */
export function subscribeMatrixSnapshots(
  bridge: Pick<MatrixUiBridge, 'subscribe' | 'subscribeUpdates' | 'snapshotResync' | 'displayPort'>,
  listener: (snapshot: MatrixSnapshot) => void
): () => void {
  const displayBridge = bridge.displayPort

  if (!displayBridge) { return subscribeLegacyHost(bridge, listener) }

  let disposed = false
  let controlState: MatrixUiControlState | null = null
  let displaySnapshot: MatrixSnapshot | undefined
  let displayDecoder = createMatrixSnapshotDecoder()
  let displayScopeKey: string | null = null
  let displayDecisionRevision = -1
  let displaySelectionRevision = -1
  let expectedEnvelope: MatrixDisplayPortEnvelope | null = null
  let activePort: MessagePort | null = null
  let activeGeneration: string | null = null
  let portActivated = false
  let outboundSequence = 0
  let resyncTimer: ReturnType<typeof setTimeout> | undefined
  let handoffTimer: ReturnType<typeof setTimeout> | undefined
  /** The joined room actually on screen, which may be older than BOTH pending revisions. */
  let drawnRoomId: string | null = null
  let revoked = false
  let requestCounter = 0
  let oneShotListenerInstalled = false

  const pendingPaginations = new Map<string, PendingPaginate>()

  const telemetry: DirectUiSubscriptionTelemetry = {
    directUpdatesApplied: 0,
    directUpdatesDropped: 0,
    directEphemeralUpdates: 0,
    directResyncsSent: 0,
    directPaginateCalls: 0,
    controlStatesReceived: 0,
    revokesHandled: 0
  }

  if (typeof window !== 'undefined') {
    ;(window as unknown as { __atumUiDisplayTelemetry?: () => DirectUiSubscriptionTelemetry }).__atumUiDisplayTelemetry =
      () => ({ ...telemetry })
  }

  const clearResyncTimer = () => { clearTimeout(resyncTimer); resyncTimer = undefined }

  const rejectAllPendingPaginations = (code: string) => {
    for (const pending of pendingPaginations.values()) {
      clearTimeout(pending.timer)
      pending.reject(new Error(code))
    }

    pendingPaginations.clear()
  }

  const postToSdk = (message: MatrixDisplayPortUiMessage): boolean => {
    if (!activePort || !portActivated || !activeGeneration || message.generation !== activeGeneration) { return false }

    try { activePort.postMessage(message);

 return true }
    catch { return false }
  }

  const askDirectResync = () => {
    if (resyncTimer || !activePort || !portActivated || !activeGeneration) { return }
    resyncTimer = setTimeout(clearResyncTimer, MATRIX_SNAPSHOT_RESYNC_WAIT_MS)

    if (postToSdk({ kind: 'resync', generation: activeGeneration, sequence: ++outboundSequence })) {
      telemetry.directResyncsSent += 1
    } else { clearResyncTimer() }
  }

  const sanitizeControlState = (raw: MatrixUiControlState): MatrixUiControlState => {
    const security = raw.host.security ? sanitizeMatrixSecurityForUi(raw.host.security) : undefined
    const strippedHost = stripNestedUiSecrets(raw.host)
    const host =
      security === strippedHost.security
        ? strippedHost
        : { ...strippedHost, ...(security ? { security } : { security: undefined }) }

    return host === raw.host ? raw : { ...raw, host }
  }

  const endHandoff = () => { clearTimeout(handoffTimer); handoffTimer = undefined }

  const commitComposed = () => {
    if (disposed || !controlState) { return }

    const samePair =
      !controlState.clearChat &&
      Boolean(controlState.displayGeneration) &&
      activeGeneration === controlState.displayGeneration &&
      displayScopeKey === controlState.scopeKey

    const agreed =
      samePair &&
      displayDecisionRevision === controlState.decisionRevision &&
      displaySelectionRevision === controlState.selectionRevision

    // Selecting a chat moves main's control state and the SDK's display to the next revision over two
    // channels, a few milliseconds apart. Between the two there is nothing new to draw: keep the frame
    // the window already has and swap once both halves agree. Drawing the gap would empty the whole
    // window (roster, chat, language and appearance) on every switch. Sign-out, revocation, another
    // account or scope and a lost port never wait, and a display that stays away fails closed.
    const { host } = controlState

    if (samePair && !agreed && drawnRoomId &&
        host.state === 'ready' && host.roomId && !host.cacheOnly && !host.degraded &&
        (!host.destination || host.destination.kind === 'room') &&
        displaySnapshot?.state === 'ready' && displaySnapshot.roomId && !displaySnapshot.cacheOnly && !displaySnapshot.degraded &&
        (!displaySnapshot.destination || displaySnapshot.destination.kind === 'room') &&
        displaySnapshot.identity?.userId === host.identity?.userId &&
        displaySnapshot.identity?.deviceId === host.identity?.deviceId &&
        !displaySnapshot.departedRoomIds?.includes(drawnRoomId) &&
        displaySnapshot.rooms.some(room => room.id === drawnRoomId && room.membership === 'join')) {
      handoffTimer ??= setTimeout(() => {
        handoffTimer = undefined
        drawnRoomId = null
        commitComposed()
      }, MATRIX_DISPLAY_HANDOFF_WAIT_MS)

      return
    }

    endHandoff()

    // Both `controlState.host` (sanitized once in `applyControlState`) and `displaySnapshot`
    // (built solely from `parseDisplayPortSdkMessage` -> `filterAllowlistedDisplayUpdate`)
    // are already sanitized; avoid re-walking the entire snapshot tree on every delta/ephemeral tick.
    const composed = composeUiSnapshot(controlState, agreed ? displaySnapshot : undefined)
    drawnRoomId = composed.roomId
    listener(composed)
  }

  const clearChatBuffers = () => {
    clearResyncTimer()
    endHandoff()
    drawnRoomId = null
    displaySnapshot = undefined
    displayScopeKey = null
    displayDecisionRevision = -1
    displaySelectionRevision = -1
    displayDecoder = createMatrixSnapshotDecoder()
  }

  const detachActivePort = (ackGeneration?: string) => {
    const closingPort = activePort
    const prevGeneration = activeGeneration

    activePort = null
    activeGeneration = null
    portActivated = false
    expectedEnvelope = null
    outboundSequence = 0
    rejectAllPendingPaginations('matrix_display_port_closed')
    clearChatBuffers()

    if (closingPort) {
      closingPort.onmessage = null
      closingPort.onmessageerror = null
      closePorts([closingPort])
    }

    const generationToAck = ackGeneration ?? prevGeneration

    if (generationToAck) { displayBridge.ackRevoke(generationToAck) }
  }

  const handleSdkPortMessage = (event: MessageEvent) => {
    if (event.ports?.length) { closePorts(event.ports); telemetry.directUpdatesDropped += 1;

 return }

    const parsed = parseDisplayPortSdkMessage(event.data)

    if (!parsed || !activeGeneration || parsed.generation !== activeGeneration || !portActivated) {
      telemetry.directUpdatesDropped += 1

      return
    }

    if (parsed.kind === 'paginateResult') {
      const pending = pendingPaginations.get(parsed.requestId)

      if (!pending) { return }
      pendingPaginations.delete(parsed.requestId)
      clearTimeout(pending.timer)

      if (parsed.ok) { pending.resolve(parsed.page) } else { pending.reject(new Error(parsed.code)) }

      return
    }

    if (controlState?.clearChat || parsed.decisionRevision < displayDecisionRevision ||
        (parsed.decisionRevision === displayDecisionRevision && parsed.selectionRevision < displaySelectionRevision)) {
      telemetry.directUpdatesDropped += 1

      return
    }

    if (displayScopeKey !== parsed.scopeKey) { displayDecoder = createMatrixSnapshotDecoder() }

    const applied = displayDecoder.apply(parsed.update)

    if (applied === undefined) { return }

    if (applied === null) {
      telemetry.directUpdatesDropped += 1
      // An undecodable change of scope/selection cannot attest that the old room is still joined.
      // Clear it even if the control channel never catches up. A same-room gap can just resync.
      if (displayScopeKey !== parsed.scopeKey ||
          displayDecisionRevision !== parsed.decisionRevision || displaySelectionRevision !== parsed.selectionRevision) {
        if (displaySnapshot) {
          clearChatBuffers()
          commitComposed()
        }
        // Preserve the revision fence until the replacement full snapshot arrives.
        displayDecisionRevision = parsed.decisionRevision
        displaySelectionRevision = parsed.selectionRevision
      }
      askDirectResync()

      return
    }

    if (parsed.update.kind === 'full') { clearResyncTimer() }
    else if (parsed.update.ephemeral && !parsed.update.roster && !parsed.update.openRoom) {
      telemetry.directEphemeralUpdates += 1
    }

    displaySnapshot = applied
    displayScopeKey = parsed.scopeKey
    displayDecisionRevision = parsed.decisionRevision
    displaySelectionRevision = parsed.selectionRevision
    telemetry.directUpdatesApplied += 1
    commitComposed()
  }

  const setWindowListener = (installed: boolean) => {
    if (typeof window === 'undefined' || oneShotListenerInstalled === installed) { return }
    oneShotListenerInstalled = installed

    if (installed) { window.addEventListener('message', onWindowMessage) }
    else { window.removeEventListener('message', onWindowMessage) }
  }

  const onWindowMessage = (event: MessageEvent) => {
    const incomingPorts = event.ports

    if (
      typeof window === 'undefined' || window !== window.top || window.location.href !== MATRIX_UI_URL ||
      event.source !== window || event.origin !== MATRIX_UI_ORIGIN || event.isTrusted !== true ||
      !expectedEnvelope || !Array.isArray(incomingPorts) || incomingPorts.length !== 1
    ) {
      closePorts(incomingPorts)

      return
    }

    const envelope = parseDisplayPortEnvelope(event.data, 'ui')

    if (!envelope || envelope.generation !== expectedEnvelope.generation ||
        envelope.challengeId !== expectedEnvelope.challengeId || envelope.docNonce !== expectedEnvelope.docNonce) {
      closePorts(incomingPorts)

      return
    }

    const acceptedEnvelope = expectedEnvelope

    expectedEnvelope = null
    setWindowListener(false)

    if (activePort) { detachActivePort(); commitComposed() }

    const port = incomingPorts[0]!

    activePort = port
    activeGeneration = acceptedEnvelope.generation
    portActivated = false
    outboundSequence = 0
    displayDecoder = createMatrixSnapshotDecoder()

    const lost = () => { if (activePort === port) { detachActivePort(); commitComposed() } }

    port.onmessage = handleSdkPortMessage
    port.onmessageerror = lost
    port.addEventListener('close', lost, { once: true })
    port.start()

    void displayBridge.acceptPort(acceptedEnvelope.generation, acceptedEnvelope.docNonce).then(
      accepted => {
        if (disposed || !accepted || activePort !== port || activeGeneration !== acceptedEnvelope.generation) {
          lost()

          return
        }

        portActivated = true
        askDirectResync()
      },
      lost
    )
  }

  const armForChallenge = (challenge: { challengeId: string; docNonce: string }) => {
    if (disposed) { return }
    setWindowListener(true)
    void displayBridge.signalReady(challenge.challengeId, challenge.docNonce).catch(() => {})
  }

  const paginator: DirectPersonalPaginator = {
    eligible: roomId =>
      Boolean(
        !disposed && portActivated && activePort && activeGeneration && controlState &&
        !controlState.clearChat && controlState.displayGeneration === activeGeneration &&
        controlState.personalPaginateRoomId === roomId
      ),
    paginate: roomId => {
      if (!paginator.eligible(roomId) || !activeGeneration || !controlState) {
        return Promise.reject(new Error('matrix_display_port_denied'))
      }

      if (pendingPaginations.size >= MATRIX_DISPLAY_PORT_MAX_OUTSTANDING_REQUESTS) {
        return Promise.reject(new Error('matrix_display_port_busy'))
      }

      const requestId = `pg-${++requestCounter}-${Date.now().toString(36)}`
      const generation = activeGeneration
      const selectionRevision = controlState.selectionRevision

      telemetry.directPaginateCalls += 1

      return new Promise<MatrixTimelinePagePayload>((resolve, reject) => {
        const timer = setTimeout(() => {
          pendingPaginations.delete(requestId)
          reject(new Error('matrix_timeline_unavailable'))
        }, MATRIX_DIRECT_PAGINATE_TIMEOUT_MS)

        pendingPaginations.set(requestId, { resolve, reject, timer })

        if (!postToSdk({ kind: 'paginateTimeline', generation, requestId, sequence: ++outboundSequence, roomId, selectionRevision })) {
          clearTimeout(timer)
          pendingPaginations.delete(requestId)
          reject(new Error('matrix_display_port_closed'))
        }
      })
    }
  }

  activeDirectPaginator = paginator

  const applyControlState = (next: MatrixUiControlState) => {
    if (disposed || (controlState && (next.decisionRevision < controlState.decisionRevision ||
        (next.decisionRevision === controlState.decisionRevision && next.selectionRevision < controlState.selectionRevision)))) { return }

    if (controlState && (controlState.selectionRevision !== next.selectionRevision ||
        controlState.personalPaginateRoomId !== next.personalPaginateRoomId)) {
      rejectAllPendingPaginations('matrix_display_port_stale')
    }

    telemetry.controlStatesReceived += 1
    const prevId = controlState?.host.identity
    const nextId = next.host.identity

    const ownerChanged =
      Boolean(prevId && nextId && (prevId.userId !== nextId.userId || prevId.deviceId !== nextId.deviceId)) ||
      (Boolean(prevId) && !nextId)

    const safeNext = sanitizeControlState(next)
    controlState = safeNext

    if (safeNext.clearChat || ownerChanged) {
      clearChatBuffers()
      rejectAllPendingPaginations('matrix_display_port_stale')
    }

    if (!safeNext.clearChat && safeNext.displayGeneration && activeGeneration === safeNext.displayGeneration &&
        (!displaySnapshot || displayScopeKey !== safeNext.scopeKey)) {
      clearResyncTimer()
      askDirectResync()
    }

    commitComposed()
  }

  const offChallenge = displayBridge.onChallenge(armForChallenge)

  const offExpected = displayBridge.onPortExpected(envelope => {
    if (!disposed) { expectedEnvelope = envelope; setWindowListener(true) }
  })

  const offRevoke = displayBridge.onRevoke(revoke => {
    if (disposed) { return }
    revoked = true
    telemetry.revokesHandled += 1
    setWindowListener(false)
    const ended = /sign_out|account|device_replaced|revoked|session_ended|expired|quitting/.test(revoke.reason)

    controlState = null
    detachActivePort(revoke.generation)
    listener({ state: ended ? 'signed_out' : 'connecting', identity: null, rooms: [], messages: [], roomId: null, error: null })
  })

  const offControlState = displayBridge.onControlState(applyControlState)

  const onPageHide = () => { setWindowListener(false); detachActivePort(); commitComposed() }

  if (typeof window !== 'undefined') { window.addEventListener('pagehide', onPageHide) }
  void displayBridge.readControlState().then(initial => { if (!disposed && !revoked && !controlState && initial) { applyControlState(initial) } }).catch(() => {})
  setWindowListener(true)
  void displayBridge.requestChallenge().then(challenge => { if (challenge) { armForChallenge(challenge) } }).catch(() => {})

  return () => {
    disposed = true
    endHandoff()

    if (activeDirectPaginator === paginator) { activeDirectPaginator = null }
    offChallenge(); offExpected(); offRevoke(); offControlState(); setWindowListener(false)

    if (typeof window !== 'undefined') { window.removeEventListener('pagehide', onPageHide) }
    detachActivePort()
  }
}
