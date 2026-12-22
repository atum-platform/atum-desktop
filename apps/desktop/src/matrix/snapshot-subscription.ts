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
import { sanitizeMatrixSnapshotForUi, sanitizeMatrixSnapshotUpdateForUi } from '../../shared/matrix-security-sheet'
import { createMatrixSnapshotDecoder, matrixSnapshotUpdate } from '../../shared/matrix-snapshot-lanes'

/** How long an asked-for full snapshot may take before a refused delta may ask again. */
export const MATRIX_SNAPSHOT_RESYNC_WAIT_MS = 5_000

/** How long a direct-port personal-room pagination call may wait before timing out. */
export const MATRIX_DIRECT_PAGINATE_TIMEOUT_MS = 30_000

interface DirectPersonalPaginator {
  eligible(roomId: string): boolean
  paginate(roomId: string): Promise<MatrixTimelinePagePayload>
}

let activeDirectPaginator: DirectPersonalPaginator | null = null

/**
 * True when the current desktop UI display decision designates `roomId` as an admitted
 * ordinary personal room served by the direct `sdk-host <-> ui` display port (§3.4).
 */
export function isDirectPersonalPaginationRoom(roomId: string): boolean {
  return Boolean(activeDirectPaginator?.eligible(roomId))
}

/**
 * Runs bounded `paginateTimeline` directly over the validated `sdk-host <-> ui` MessagePort.
 * Callers must NEVER retry a rejection from this function over another transport (§3.4).
 */
export function paginateDirectPersonalTimeline(roomId: string): Promise<MatrixTimelinePagePayload> {
  if (!activeDirectPaginator) {
    return Promise.reject(new Error('matrix_display_port_closed'))
  }

  return activeDirectPaginator.paginate(roomId)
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

/**
 * The window's side of split snapshot delivery (M-C2 + C4B-1).
 *
 * In desktop production (`bridge.displayPort` present):
 * - Host-domain state (signed-out/startup, sanitized security status, cached roster, Work,
 *   apps, agents, wallet, etc.) arrives independently from main via `onControlState`.
 * - Projected chat rooms, open-room timeline, and ephemeral typing/read ticks arrive DIRECTLY
 *   from the human SDK over the validated `MessageChannelMain` `MessagePort`.
 * - Both are composed in one atomic update against the active generation, scopeKey, and
 *   decisionRevision. On revocation/sign-out/switch, the port closes, pending RPCs reject,
 *   in-memory display buffers clear immediately, and the window acknowledges teardown.
 *
 * In non-desktop, playground, and unit-test hosts without `displayPort`, preserves the
 * existing `subscribeUpdates` + `snapshotResync` / `subscribe` contract unchanged.
 */
export function subscribeMatrixSnapshots(
  bridge: Pick<MatrixUiBridge, 'subscribe' | 'subscribeUpdates' | 'snapshotResync' | 'displayPort'>,
  listener: (snapshot: MatrixSnapshot) => void
): () => void {
  const displayBridge = bridge.displayPort

  if (!displayBridge) {
    if (!bridge.subscribeUpdates || !bridge.snapshotResync) {
      return bridge.subscribe(listener)
    }

    const resync = bridge.snapshotResync.bind(bridge)
    const lanes = createMatrixSnapshotDecoder()
    let asking: ReturnType<typeof setTimeout> | undefined

    const settle = () => {
      clearTimeout(asking)
      asking = undefined
    }

    const ask = () => {
      if (asking) {
        return
      }

      asking = setTimeout(settle, MATRIX_SNAPSHOT_RESYNC_WAIT_MS)
      // A failed ask lets the next refused delta ask again.
      void resync().catch(settle)
    }

    const unsubscribe = bridge.subscribeUpdates(update => {
      const safe = matrixSnapshotUpdate(update) ? sanitizeMatrixSnapshotUpdateForUi(update) : null
      const snapshot = safe ? lanes.apply(safe) : null

      if (snapshot) {
        if (update.kind === 'full') {
          settle()
        }

        listener(sanitizeMatrixSnapshotForUi(snapshot))
      } else if (snapshot === null) {
        ask()
      }
    })

    ask()

    return () => {
      settle()
      unsubscribe()
    }
  }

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
  let requestCounter = 0

  interface PendingPaginate {
    resolve: (page: MatrixTimelinePagePayload) => void
    reject: (error: Error) => void
    timer: ReturnType<typeof setTimeout>
  }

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
    ;(window as unknown as { __atumUiDisplayTelemetry?: () => DirectUiSubscriptionTelemetry }).__atumUiDisplayTelemetry = () => ({
      ...telemetry
    })
  }

  const clearResyncTimer = () => {
    clearTimeout(resyncTimer)
    resyncTimer = undefined
  }

  const rejectAllPendingPaginations = (code: string) => {
    for (const [, pending] of pendingPaginations) {
      clearTimeout(pending.timer)
      pending.reject(new Error(code))
    }

    pendingPaginations.clear()
  }

  const postToSdk = (message: MatrixDisplayPortUiMessage): boolean => {
    if (!activePort || !portActivated || !activeGeneration || message.generation !== activeGeneration) {
      return false
    }

    try {
      activePort.postMessage(message)

      return true
    } catch {
      return false
    }
  }

  const askDirectResync = () => {
    if (resyncTimer || !activePort || !portActivated || !activeGeneration) {
      return
    }

    resyncTimer = setTimeout(clearResyncTimer, MATRIX_SNAPSHOT_RESYNC_WAIT_MS)
    const sent = postToSdk({
      kind: 'resync',
      generation: activeGeneration,
      sequence: ++outboundSequence
    })

    if (sent) {
      telemetry.directResyncsSent += 1
    } else {
      clearResyncTimer()
    }
  }

  const commitComposed = () => {
    if (disposed || !controlState) {
      return
    }

    const matchingDisplay =
      !controlState.clearChat &&
      controlState.displayGeneration &&
      activeGeneration === controlState.displayGeneration &&
      displayDecisionRevision === controlState.decisionRevision &&
      displaySelectionRevision === controlState.selectionRevision &&
      displayScopeKey === controlState.scopeKey
        ? displaySnapshot
        : undefined

    const composed = sanitizeMatrixSnapshotForUi(composeUiSnapshot(controlState, matchingDisplay))
    listener(composed)
  }

  const clearChatBuffers = (keepSameOwnerCarry: boolean) => {
    clearResyncTimer()

    if (!keepSameOwnerCarry) {
      displaySnapshot = undefined
      displayScopeKey = null
      displayDecisionRevision = -1
    }

    displayDecoder = createMatrixSnapshotDecoder()
  }

  const detachActivePort = (ackGeneration?: string, clearCarry = false) => {
    const closingPort = activePort
    const prevGeneration = activeGeneration

    activePort = null
    activeGeneration = null
    portActivated = false
    expectedEnvelope = null
    outboundSequence = 0
    rejectAllPendingPaginations('matrix_display_port_closed')
    clearChatBuffers(!clearCarry)

    if (closingPort) {
      closingPort.onmessage = null
      closingPort.onmessageerror = null

      try {
        closingPort.close()
      } catch {
        // Already closed.
      }
    }

    const generationToAck = ackGeneration ?? prevGeneration

    if (generationToAck) {
      displayBridge.ackRevoke(generationToAck)
    }
  }

  const handleSdkPortMessage = (event: MessageEvent) => {
    // Reject unexpected transfer lists on SDK -> UI port messages (§3.4).
    if (event.ports && event.ports.length > 0) {
      for (const port of event.ports) {
        try {
          port.close()
        } catch {
          // Ignore.
        }
      }

      telemetry.directUpdatesDropped += 1

      return
    }

    const parsed = parseDisplayPortSdkMessage(event.data)

    if (!parsed || !activeGeneration || parsed.generation !== activeGeneration || !portActivated) {
      telemetry.directUpdatesDropped += 1

      return
    }

    if (parsed.kind === 'paginateResult') {
      const pending = pendingPaginations.get(parsed.requestId)

      if (!pending) {
        return
      }

      pendingPaginations.delete(parsed.requestId)
      clearTimeout(pending.timer)

      if (parsed.ok) {
        pending.resolve(parsed.page)
      } else {
        pending.reject(new Error(parsed.code))
      }

      return
    }

    // Reject updates only when controlState explicitly cleared chat; if controlState is still
    // catching up via main IPC to our already-accepted `activeGeneration`, buffer the decoded
    // display snapshot and commit it the moment matching controlState arrives.
    if (controlState?.clearChat) {
      telemetry.directUpdatesDropped += 1

      return
    }

    if (displayScopeKey === parsed.scopeKey && parsed.decisionRevision < displayDecisionRevision) {
      telemetry.directUpdatesDropped += 1

      return
    }

    if (displayScopeKey !== parsed.scopeKey) {
      // Scope changed: require a full base before applying any delta.
      if (parsed.update.kind !== 'full') {
        telemetry.directUpdatesDropped += 1
        askDirectResync()

        return
      }

      displayDecoder = createMatrixSnapshotDecoder()
    }

    const applied = displayDecoder.apply(parsed.update)

    if (applied === undefined) {
      // Delayed update from an older generation of the same SDK encoder: ignore cleanly.
      return
    }

    if (applied === null) {
      // Gap or missing base: ask for a fresh full display base over the direct port.
      telemetry.directUpdatesDropped += 1
      askDirectResync()

      return
    }

    if (parsed.update.kind === 'full') {
      clearResyncTimer()
    } else if (parsed.update.ephemeral && !parsed.update.roster && !parsed.update.openRoom) {
      telemetry.directEphemeralUpdates += 1
    }

    displaySnapshot = applied
    displayScopeKey = parsed.scopeKey
    displayDecisionRevision = parsed.decisionRevision
    displaySelectionRevision = parsed.selectionRevision
    telemetry.directUpdatesApplied += 1
    commitComposed()
  }

  let oneShotListenerInstalled = false

  const onWindowMessage = (event: MessageEvent) => {
    const incomingPorts = event.ports

    // Strict §3.2.5 checks: top frame, exact URL, exact own origin, trusted event, announced envelope, single port.
    if (
      typeof window === 'undefined' ||
      window !== window.top ||
      window.location.href !== MATRIX_UI_URL ||
      event.source !== window ||
      event.origin !== MATRIX_UI_ORIGIN ||
      event.isTrusted !== true ||
      !expectedEnvelope ||
      !Array.isArray(incomingPorts) ||
      incomingPorts.length !== 1
    ) {
      if (incomingPorts) {
        for (const p of incomingPorts) {
          try {
            p.close()
          } catch {
            // Ignore.
          }
        }
      }

      return
    }

    const envelope = parseDisplayPortEnvelope(event.data, 'ui')

    if (
      !envelope ||
      envelope.generation !== expectedEnvelope.generation ||
      envelope.challengeId !== expectedEnvelope.challengeId ||
      envelope.docNonce !== expectedEnvelope.docNonce
    ) {
      for (const p of incomingPorts) {
        try {
          p.close()
        } catch {
          // Ignore.
        }
      }

      return
    }

    const acceptedEnvelope = expectedEnvelope
    expectedEnvelope = null
    uninstallWindowListener()

    if (activePort) {
      detachActivePort(undefined, false)
    }

    const port = incomingPorts[0]!
    activePort = port
    activeGeneration = acceptedEnvelope.generation
    portActivated = false
    outboundSequence = 0
    displayDecoder = createMatrixSnapshotDecoder()

    port.onmessage = handleSdkPortMessage
    const lost = () => {
      if (activePort !== port) { return }
      detachActivePort(undefined, true)
      commitComposed()
    }
    port.onmessageerror = lost
    port.addEventListener('close', lost, { once: true })
    port.start()

    void displayBridge
      .acceptPort(acceptedEnvelope.generation, acceptedEnvelope.docNonce)
      .then(accepted => {
        if (disposed || !accepted || activePort !== port || activeGeneration !== acceptedEnvelope.generation) {
          if (activePort === port) {
            detachActivePort(undefined, false)
          }

          return
        }

        portActivated = true
        askDirectResync()
      })
      .catch(() => {
        if (activePort === port) {
          detachActivePort(undefined, false)
        }
      })
  }

  const installWindowListener = () => {
    if (typeof window === 'undefined' || oneShotListenerInstalled) {
      return
    }

    oneShotListenerInstalled = true
    window.addEventListener('message', onWindowMessage)
  }

  const uninstallWindowListener = () => {
    if (typeof window === 'undefined' || !oneShotListenerInstalled) {
      return
    }

    oneShotListenerInstalled = false
    window.removeEventListener('message', onWindowMessage)
  }

  const armForChallenge = (challenge: { challengeId: string; docNonce: string }) => {
    if (disposed) {
      return
    }

    installWindowListener()
    void displayBridge.signalReady(challenge.challengeId, challenge.docNonce).catch(() => {})
  }

  const paginator: DirectPersonalPaginator = {
    eligible: roomId =>
      Boolean(
        !disposed &&
          portActivated &&
          activePort &&
          activeGeneration &&
          controlState &&
          !controlState.clearChat &&
          controlState.displayGeneration === activeGeneration &&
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

        const sent = postToSdk({
          kind: 'paginateTimeline',
          generation,
          requestId,
          sequence: ++outboundSequence,
          roomId,
          selectionRevision
        })

        if (!sent) {
          clearTimeout(timer)
          pendingPaginations.delete(requestId)
          reject(new Error('matrix_display_port_closed'))
        }
      })
    }
  }

  activeDirectPaginator = paginator

  const offChallenge = displayBridge.onChallenge(challenge => {
    armForChallenge(challenge)
  })

  const offExpected = displayBridge.onPortExpected(envelope => {
    if (disposed) {
      return
    }

    expectedEnvelope = envelope
    installWindowListener()
  })

  const offRevoke = displayBridge.onRevoke(revoke => {
    telemetry.revokesHandled += 1
    uninstallWindowListener()
    const ended = /sign_out|account|device_replaced|revoked|session_ended|expired|quitting/.test(revoke.reason)
    // Clear the listener's account stores before acknowledging the old binding.
    controlState = null
    listener({ state: ended ? 'signed_out' : 'connecting', identity: null, rooms: [], messages: [], roomId: null, error: null })
    detachActivePort(revoke.generation, true)
  })

  const applyControlState = (next: MatrixUiControlState) => {
    if (disposed) {
      return
    }

    if (controlState && next.decisionRevision < controlState.decisionRevision) { return }
    if (controlState && (controlState.selectionRevision !== next.selectionRevision ||
        controlState.personalPaginateRoomId !== next.personalPaginateRoomId)) {
      rejectAllPendingPaginations('matrix_display_port_stale')
    }
    telemetry.controlStatesReceived += 1
    const prevIdentity = controlState?.host.identity
    const nextIdentity = next.host.identity
    const ownerChanged =
      Boolean(prevIdentity && nextIdentity && (prevIdentity.userId !== nextIdentity.userId || prevIdentity.deviceId !== nextIdentity.deviceId)) ||
      (Boolean(prevIdentity) && !nextIdentity)

    controlState = next

    if (next.clearChat || ownerChanged) {
      clearChatBuffers(false)
      rejectAllPendingPaginations('matrix_display_port_stale')
    } else if (
      next.displayGeneration &&
      activeGeneration === next.displayGeneration &&
      (!displaySnapshot || displayScopeKey !== next.scopeKey)
    ) {
      clearResyncTimer()
      askDirectResync()
    }

    commitComposed()
  }

  const offControlState = displayBridge.onControlState(applyControlState)

  const onPageHide = () => {
    uninstallWindowListener()
    detachActivePort(undefined, true)
  }

  if (typeof window !== 'undefined') {
    window.addEventListener('pagehide', onPageHide)
  }

  // Pull initial sanitized host-domain state (so signed-out/connecting renders immediately without a port)
  // AND request challenge replay (handles both UI-first and SDK-first startup orders).
  void displayBridge
    .readControlState()
    .then(initial => {
      if (!disposed && !controlState && initial) {
        applyControlState(initial)
      }
    })
    .catch(() => {})

  installWindowListener()
  void displayBridge
    .requestChallenge()
    .then(challenge => {
      if (challenge) {
        armForChallenge(challenge)
      }
    })
    .catch(() => {})

  return () => {
    disposed = true

    if (activeDirectPaginator === paginator) {
      activeDirectPaginator = null
    }

    offChallenge()
    offExpected()
    offRevoke()
    offControlState()
    uninstallWindowListener()

    if (typeof window !== 'undefined') {
      window.removeEventListener('pagehide', onPageHide)
    }

    detachActivePort(undefined, true)
  }
}
