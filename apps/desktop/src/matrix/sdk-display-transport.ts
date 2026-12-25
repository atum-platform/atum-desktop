import type { MatrixRoom, MatrixSdkConfiguration, MatrixSnapshot } from '../../shared/matrix'
import {
  applyDisplayDecisionToSnapshot,
  carryDisconnectedDisplay,
  extractMainControlFacts,
  filterAllowlistedDisplayUpdate,
  MATRIX_DISPLAY_PORT_MAX_OUTSTANDING_REQUESTS,
  MATRIX_SDK_ORIGIN,
  MATRIX_SDK_URL,
  type MatrixDisplayDecision,
  type MatrixDisplayPortEnvelope,
  type MatrixDisplayPortErrorCode,
  type MatrixDisplayPortSdkMessage,
  type MatrixDisplayPortTelemetry,
  type MatrixSdkDisplayPortBridge,
  measureJsonUtf8Bytes,
  parseDisplayPortEnvelope,
  parseDisplayPortUiMessage
} from '../../shared/matrix-display-port'
import {
  createMatrixSnapshotEncoder,
  type MatrixEphemeralUpdate,
  matrixJsonSnapshotEquality,
  matrixSnapshotValueEqual
} from '../../shared/matrix-snapshot-lanes'

import { startMatrixSdk } from './sdk'
import type { MatrixSdkHostPort } from './sdk-host-port'
import { type MatrixSdk, serveMatrixSdk } from './sdk-host-serve'

export type DesktopMatrixSdkHostPort = MatrixSdkHostPort & {
  displayPort?: MatrixSdkDisplayPortBridge
}

/**
 * Desktop entry boundary for the human SDK window (C4B-1 §§3.2, 3.3, 3.4, 3.5).
 *
 * Keeps `serveMatrixSdk` and non-human/headless/browser/test hosts unchanged while splitting
 * the desktop human SDK projection BEFORE IPC:
 * - Main receives typed `MatrixMainControlFacts` (no `messages[]` array) over control IPC.
 * - Main returns a versioned `MatrixDisplayDecision` (room admission, assistant/company badges,
 *   authenticated app-bot evidence, personal-room pagination scope).
 * - UI receives allowlisted projected display updates and ephemeral typing/read ticks DIRECTLY
 *   over the validated `MessageChannelMain` `MessagePort`.
 * - UI -> SDK port accepts ONLY `resync` and `paginateTimeline` for the already-selected,
 *   joined, currently-admitted ordinary personal room.
 */
export function serveDesktopMatrixSdk(host: DesktopMatrixSdkHostPort): { started: Promise<MatrixSdk> } {
  const displayBridge = host.displayPort

  if (!displayBridge) {
    return serveMatrixSdk(host)
  }

  let isHumanDesktop = false
  let sdkRef: MatrixSdk | undefined
  let authorityRevision = 0
  let lastAuthority: {
    state: MatrixSnapshot['state']
    cacheOnly: MatrixSnapshot['cacheOnly']
    rev: number
    roomId: string | null
    rooms: readonly MatrixRoom[]
  } | null = null
  let latestRawSnapshot: MatrixSnapshot | undefined
  let activeDecision: MatrixDisplayDecision | null = null
  let expectedEnvelope: MatrixDisplayPortEnvelope | null = null
  let activePort: MessagePort | null = null
  let activeGeneration: string | null = null
  let portActivated = false
  let lastUiSequence = -1
  const inFlightPaginations = new Set<string>()
  const recentRequestIds = new Set<string>()
  const engineId = `sdk.${Date.now().toString(36)}.${Math.random().toString(36).slice(2, 10)}`
  const displayEncoder = createMatrixSnapshotEncoder(engineId, matrixJsonSnapshotEquality())
  let sentInitialBaseForDecision = -1
  let pendingResync = false

  const telemetry: MatrixDisplayPortTelemetry = {
    directDisplayFramesSent: 0,
    directDisplayBytesSent: 0,
    directEphemeralFramesSent: 0,
    directPaginateRequests: 0,
    directPaginateRejected: 0,
    controlFactsSent: 0,
    controlFactsBytesSent: 0,
    controlFactsWithMessagesArray: 0
  }

  const estimateBytes = (value: unknown): number => {
    const measured = measureJsonUtf8Bytes(value, Number.MAX_SAFE_INTEGER)

    return measured >= 0 ? measured : 0
  }

  const sameRoomAuthority = (a: MatrixRoom, b: MatrixRoom): boolean =>
    a === b || (
      a.id === b.id &&
      a.membership === b.membership &&
      a.roomType === b.roomType &&
      a.assistant === b.assistant &&
      a.agentPrincipal === b.agentPrincipal &&
      a.plainAgent === b.plainAgent &&
      a.managedSignupRoom === b.managedSignupRoom &&
      a.encryptionPending === b.encryptionPending &&
      a.conversation === b.conversation &&
      a.conversationOwnerId === b.conversationOwnerId &&
      a.legacyAppBotMoved === b.legacyAppBotMoved &&
      a.encrypted === b.encrypted &&
      matrixSnapshotValueEqual(a.companyChannel, b.companyChannel) &&
      matrixSnapshotValueEqual(a.companyConversation, b.companyConversation) &&
      matrixSnapshotValueEqual(a.companyPrivateCos, b.companyPrivateCos) &&
      matrixSnapshotValueEqual(a.companyPrivateCosClaim, b.companyPrivateCosClaim) &&
      matrixSnapshotValueEqual(a.participants, b.participants) &&
      matrixSnapshotValueEqual(a.appGroup, b.appGroup) &&
      matrixSnapshotValueEqual(a.appBot, b.appBot)
    )

  const sameDisplayAuthority = (
    prev: NonNullable<typeof lastAuthority>,
    snapshot: MatrixSnapshot,
    rev: number
  ): boolean => {
    if (
      prev.state !== snapshot.state ||
      prev.cacheOnly !== snapshot.cacheOnly ||
      prev.rev !== rev ||
      prev.roomId !== snapshot.roomId
    ) {
      return false
    }

    if (prev.rooms === snapshot.rooms) {
      return true
    }

    if (prev.rooms.length !== snapshot.rooms.length) {
      return false
    }

    for (let i = 0; i < prev.rooms.length; i++) {
      if (!sameRoomAuthority(prev.rooms[i]!, snapshot.rooms[i]!)) {
        return false
      }
    }

    return true
  }

  const detachActivePort = (ackGeneration?: string) => {
    const closingPort = activePort
    const prevGeneration = activeGeneration

    // Invalidate binding FIRST so no async callback can publish or reply on the dead port (§3.3).
    activePort = null
    activeGeneration = null
    portActivated = false
    expectedEnvelope = null
    activeDecision = null
    sentInitialBaseForDecision = -1
    pendingResync = false
    lastUiSequence = -1
    inFlightPaginations.clear()
    recentRequestIds.clear()
    displayEncoder.reset()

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

  const postToUi = (message: MatrixDisplayPortSdkMessage): boolean => {
    if (!activePort || !portActivated || !activeGeneration || message.generation !== activeGeneration) {
      return false
    }

    try {
      activePort.postMessage(message)

      if (message.kind === 'displayUpdate') {
        telemetry.directDisplayFramesSent += 1
        telemetry.directDisplayBytesSent += estimateBytes(message)

        if (message.update.kind === 'delta' && message.update.ephemeral && !message.update.roster && !message.update.openRoom) {
          telemetry.directEphemeralFramesSent += 1
        }
      }

      return true
    } catch {
      return false
    }
  }

  const publishProjectedDisplay = (forceFull = false) => {
    if (!isHumanDesktop || !portActivated || !activePort || !activeGeneration || !activeDecision || !latestRawSnapshot) {
      return
    }

    if (activeDecision.generation !== activeGeneration || activeDecision.authorityRevision !== authorityRevision) {
      return
    }

    const projected = applyDisplayDecisionToSnapshot(latestRawSnapshot, activeDecision)
    const needsFull = forceFull || pendingResync || sentInitialBaseForDecision < 0
    const rawUpdate = needsFull ? displayEncoder.full(projected) : displayEncoder.encode(projected) ??
      (activeDecision.decisionRevision !== sentInitialBaseForDecision ? displayEncoder.full(projected) : null)

    if (!rawUpdate) {
      return
    }

    pendingResync = false
    sentInitialBaseForDecision = activeDecision.decisionRevision
    const update = filterAllowlistedDisplayUpdate(rawUpdate)

    postToUi({
      kind: 'displayUpdate',
      generation: activeGeneration,
      scopeKey: activeDecision.scopeKey,
      decisionRevision: activeDecision.decisionRevision,
      selectionRevision: activeDecision.selectionRevision,
      update
    })
  }

  const publishDirectEphemeral = (ephemeral: MatrixEphemeralUpdate, snapshot: MatrixSnapshot) => {
    if (!isHumanDesktop || !portActivated || !activePort || !activeGeneration || !activeDecision || activeDecision.clearDisplay) {
      return
    }

    if (activeDecision.authorityRevision !== authorityRevision || activeDecision.generation !== activeGeneration || sentInitialBaseForDecision < 0) {
      return
    }

    const admitted = new Set(activeDecision.admittedRoomIds)
    const filteredRoomTyping = ephemeral.roomTyping
      ? Object.fromEntries(Object.entries(ephemeral.roomTyping).filter(([id]) => admitted.has(id)))
      : undefined
    const sameSelectedRoom = Boolean(activeDecision.approvedRoomId && ephemeral.roomId === activeDecision.approvedRoomId)

    const safeEphemeral: MatrixEphemeralUpdate = {
      roomId: sameSelectedRoom ? activeDecision.approvedRoomId : null,
      ...(filteredRoomTyping && Object.keys(filteredRoomTyping).length > 0 ? { roomTyping: filteredRoomTyping } : {}),
      ...(sameSelectedRoom && ephemeral.typing ? { typing: ephemeral.typing } : {}),
      ...(sameSelectedRoom && ephemeral.readBy ? { readBy: ephemeral.readBy } : {})
    }

    const rawUpdate = displayEncoder.last()
      ? displayEncoder.ephemeral(safeEphemeral)
      : displayEncoder.ephemeral(safeEphemeral, applyDisplayDecisionToSnapshot(snapshot, activeDecision))

    if (!rawUpdate) {
      return
    }

    postToUi({
      kind: 'displayUpdate',
      generation: activeGeneration,
      scopeKey: activeDecision.scopeKey,
      decisionRevision: activeDecision.decisionRevision,
      selectionRevision: activeDecision.selectionRevision,
      update: filterAllowlistedDisplayUpdate(rawUpdate)
    })
  }

  const handleUiPortMessage = (event: MessageEvent) => {
    // Reject unexpected transfer lists on UI -> SDK port messages (§3.4).
    if (event.ports && event.ports.length > 0) {
      for (const port of event.ports) {
        try {
          port.close()
        } catch {
          // Ignore.
        }
      }

      telemetry.directPaginateRejected += 1

      return
    }

    const parsed = parseDisplayPortUiMessage(event.data)

    if (!parsed || !activeGeneration || parsed.generation !== activeGeneration || !portActivated) {
      telemetry.directPaginateRejected += 1

      return
    }

    if (parsed.sequence <= lastUiSequence) {
      telemetry.directPaginateRejected += 1

      if (parsed.kind === 'paginateTimeline') {
        postToUi({
          kind: 'paginateResult',
          generation: activeGeneration,
          requestId: parsed.requestId,
          ok: false,
          code: 'matrix_display_port_stale'
        })
      }

      return
    }

    lastUiSequence = parsed.sequence

    if (parsed.kind === 'resync') {
      pendingResync = true
      publishProjectedDisplay(true)

      return
    }

    // `paginateTimeline`: ONLY for the already-selected, joined, currently-admitted ordinary
    // personal room authorized by main's current `MatrixDisplayDecision` (§3.4).
    telemetry.directPaginateRequests += 1
    const boundGeneration = activeGeneration
    const requestId = parsed.requestId

    const reject = (code: MatrixDisplayPortErrorCode) => {
      telemetry.directPaginateRejected += 1
      postToUi({
        kind: 'paginateResult',
        generation: boundGeneration,
        requestId,
        ok: false,
        code
      })
    }

    if (
      recentRequestIds.has(requestId) || inFlightPaginations.has(requestId) ||
      inFlightPaginations.size >= MATRIX_DISPLAY_PORT_MAX_OUTSTANDING_REQUESTS
    ) {
      reject('matrix_display_port_busy')

      return
    }

    const decision = activeDecision
    const sdk = sdkRef

    const isStillAdmitted = (): boolean => {
      if (
        !portActivated ||
        activeGeneration !== boundGeneration ||
        !activePort ||
        !activeDecision ||
        activeDecision.generation !== boundGeneration ||
        activeDecision.clearDisplay ||
        !sdk?.paginatePersonalTimeline ||
        !sdk.getSelectionRevision
      ) {
        return false
      }

      return (
        activeDecision.authorityRevision === authorityRevision &&
        activeDecision.personalPaginateRoomId === parsed.roomId &&
        activeDecision.approvedRoomId === parsed.roomId &&
        activeDecision.selectionRevision === parsed.selectionRevision &&
        sdk.getSelectionRevision() === parsed.selectionRevision
      )
    }

    if (!decision || !sdk?.paginatePersonalTimeline || !isStillAdmitted()) {
      reject('matrix_display_port_denied')

      return
    }

    recentRequestIds.add(requestId)
    if (recentRequestIds.size > 512) { recentRequestIds.delete(recentRequestIds.values().next().value!) }
    inFlightPaginations.add(requestId)
    void sdk
      .paginatePersonalTimeline(parsed.roomId, isStillAdmitted)
      .then(
        page => {
          if (!isStillAdmitted()) {
            reject('matrix_display_port_stale')

            return
          }

          postToUi({
            kind: 'paginateResult',
            generation: boundGeneration,
            requestId,
            ok: true,
            page
          })
        },
        () => {
          reject(isStillAdmitted() ? 'matrix_timeline_unavailable' : 'matrix_display_port_stale')
        }
      )
      .finally(() => {
        if (activeGeneration === boundGeneration) { inFlightPaginations.delete(requestId) }
      })
  }

  let oneShotListenerInstalled = false

  const onWindowMessage = (event: MessageEvent) => {
    const incomingPorts = event.ports

    // Strict §3.2.5 validation on every incoming window message.
    if (
      typeof window === 'undefined' ||
      window !== window.top ||
      window.location.href !== MATRIX_SDK_URL ||
      event.source !== window ||
      event.origin !== MATRIX_SDK_ORIGIN ||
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

    const envelope = parseDisplayPortEnvelope(event.data, 'sdk')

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

    // Consume expected one-use envelope and remove one-shot listener.
    const acceptedEnvelope = expectedEnvelope
    expectedEnvelope = null
    uninstallWindowListener()

    // Close any previous port cleanly before installing the new one.
    if (activePort) {
      detachActivePort()
    }

    const port = incomingPorts[0]!
    activePort = port
    activeGeneration = acceptedEnvelope.generation
    portActivated = false
    displayEncoder.reset()
    sentInitialBaseForDecision = -1
    pendingResync = false
    lastUiSequence = -1

    port.onmessage = handleUiPortMessage
    const lost = () => {
      if (activePort === port) { detachActivePort() }
    }
    port.onmessageerror = lost
    port.addEventListener('close', lost, { once: true })
    port.start()

    void displayBridge
      .acceptPort(acceptedEnvelope.generation, acceptedEnvelope.docNonce)
      .then(accepted => {
        if (!accepted || activePort !== port || activeGeneration !== acceptedEnvelope.generation) {
          if (activePort === port) {
            detachActivePort()
          }

          return
        }

        portActivated = true

        // Request/apply the latest display decision if one is already ready.
        if (activeDecision && activeDecision.generation === activeGeneration) {
          publishProjectedDisplay(true)
        } else {
          void displayBridge
            .requestDisplayDecision()
            .then(decision => {
              if (decision && decision.generation === activeGeneration && portActivated &&
                  (!activeDecision || decision.decisionRevision > activeDecision.decisionRevision)) {
                activeDecision = decision
                publishProjectedDisplay(true)
              }
            })
            .catch(() => {})
        }
      })
      .catch(() => {
        if (activePort === port) {
          detachActivePort()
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
    if (!isHumanDesktop) {
      return
    }

    installWindowListener()
    void displayBridge.signalReady(challenge.challengeId, challenge.docNonce).catch(() => {})
  }

  displayBridge.onChallenge(challenge => {
    armForChallenge(challenge)
  })

  displayBridge.onPortExpected(envelope => {
    if (!isHumanDesktop) {
      return
    }

    expectedEnvelope = envelope
    installWindowListener()
  })

  displayBridge.onRevoke(revoke => {
    uninstallWindowListener()
    detachActivePort(revoke.generation)
  })

  displayBridge.onDisplayDecision(decision => {
    if (!isHumanDesktop || !activeGeneration || decision.generation !== activeGeneration) {
      return
    }

    if (activeDecision && decision.decisionRevision < activeDecision.decisionRevision) {
      // Reject late/stale display decisions (§3.5.2).
      return
    }

    const firstForPair = activeDecision === null || activeDecision.scopeKey !== decision.scopeKey
    activeDecision = decision
    publishProjectedDisplay(firstForPair)
  })

  if (typeof window !== 'undefined') {
    window.addEventListener('pagehide', () => {
      uninstallWindowListener()
      detachActivePort()
    })
  }

  // Expose read-only telemetry counters on window for real-Electron verification (§3.5.4, §7.2).
  if (typeof window !== 'undefined') {
    ;(window as unknown as { __atumSdkDisplayTelemetry?: () => MatrixDisplayPortTelemetry }).__atumSdkDisplayTelemetry = () => ({
      ...telemetry
    })
  }

  const wrappedHost: MatrixSdkHostPort = {
    configuration: async (): Promise<MatrixSdkConfiguration> => {
      const config = await host.configuration()
      // Only the person's desktop host (`threadSupport: true` set exclusively by main for role === 'human')
      // activates the split control-facts + direct display port path.
      isHumanDesktop = config.threadSupport === true && config.mode !== 'app-bot'

      if (isHumanDesktop) {
        installWindowListener()
        void displayBridge
          .requestChallenge()
          .then(challenge => {
            if (challenge) {
              armForChallenge(challenge)
            }
          })
          .catch(() => {})
      }

      return config
    },
    refresh: handle => host.refresh(handle),
    snapshot: value => {
      if (!isHumanDesktop) {
        host.snapshot(value)

        return
      }

      latestRawSnapshot = value
      const rev = sdkRef?.getSelectionRevision?.() ?? 0
      const facts = extractMainControlFacts(value, engineId, rev, authorityRevision)
      telemetry.controlFactsSent += 1
      telemetry.controlFactsBytesSent += estimateBytes(facts)
      displayBridge.sendControlFacts(facts)
      publishProjectedDisplay(false)
    },
    snapshotUpdate: value => {
      if (!isHumanDesktop) {
        host.snapshotUpdate?.(value)

        return
      }

      if (value.kind === 'full' && value.snapshot.error === 'matrix_sdk_start_failed') {
        displayBridge.sendControlFacts(extractMainControlFacts(value.snapshot, engineId, 0, authorityRevision))
        return
      }

      // Human desktop SDK never forwards full/delta display updates over `sdkSnapshotUpdate` IPC!
      // Ephemeral ticks go straight over the direct MessagePort under unchanged authority.
      if (value.kind === 'delta' && value.ephemeral && !value.roster && !value.openRoom && latestRawSnapshot) {
        publishDirectEphemeral(value.ephemeral, latestRawSnapshot)
      }
    },
    invocation: value => host.invocation(value),
    notification: value => host.notification?.(value),
    googleFence: value => host.googleFence?.(value),
    appBotEvent: value => host.appBotEvent?.(value),
    undecryptable: value => host.undecryptable?.(value),
    sendDiagnostic: value => host.sendDiagnostic?.(value),
    commands: listener => {
      host.commands((id, command) => {
        if (isHumanDesktop && command.kind === 'stop') {
          uninstallWindowListener()
          detachActivePort()
        }

        listener(id, command)
      })
    },
    result: (id, ok, value) => host.result(id, ok, value)
  }

  // Note: for human desktop, we intercept `startMatrixSdk`'s `deliver` callback via a thin
  // wrapper around `startMatrixSdk` so ephemeral ticks AND full snapshots are split cleanly
  // before `serveMatrixSdk`'s lane encoder even runs!
  const { started } = serveMatrixSdk(wrappedHost, (config, refresh, deliver, invocation, notification, googleFence, appBotEvent, undecryptable, sendDiagnostic) => {
    const wrappedDeliver = (snapshot: MatrixSnapshot, ephemeral?: MatrixEphemeralUpdate) => {
      if (!isHumanDesktop) {
        deliver(snapshot, ephemeral)

        return
      }

      latestRawSnapshot = carryDisconnectedDisplay(latestRawSnapshot, snapshot)

      if (ephemeral) {
        publishDirectEphemeral(ephemeral, snapshot)

        return
      }

      const rev = sdkRef?.getSelectionRevision?.() ?? 0
      // Never apply the last decision to a new claim, selection or membership.
      if (!lastAuthority || !sameDisplayAuthority(lastAuthority, snapshot, rev)) {
        lastAuthority = {
          state: snapshot.state,
          cacheOnly: snapshot.cacheOnly,
          rev,
          roomId: snapshot.roomId,
          rooms: snapshot.rooms
        }
        authorityRevision += 1
      }
      const facts = extractMainControlFacts(snapshot, engineId, rev, authorityRevision)
      telemetry.controlFactsSent += 1
      telemetry.controlFactsBytesSent += estimateBytes(facts)
      displayBridge.sendControlFacts(facts)
      publishProjectedDisplay(false)
    }

    return startMatrixSdk(
      config,
      refresh,
      wrappedDeliver,
      invocation,
      notification,
      googleFence,
      appBotEvent,
      undecryptable,
      sendDiagnostic
    )
  })

  void started.then(sdk => {
    sdkRef = sdk
  }).catch(() => {})

  return { started }
}
