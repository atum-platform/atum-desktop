import { contextBridge, ipcRenderer } from 'electron'

import { exposeMatrixDesktopServices } from './desktop-services-preload'

exposeMatrixDesktopServices(false)

import {
  MATRIX_CHANNELS as channel,
  type MatrixInvocationHint,
  type MatrixNotificationHint,
  type MatrixSnapshot
} from '../../shared/matrix'
import {
  MATRIX_SDK_ORIGIN,
  MATRIX_SDK_URL,
  type MatrixDisplayChallenge,
  type MatrixDisplayDecision,
  type MatrixDisplayPortEnvelope,
  type MatrixDisplayRevoke,
  type MatrixMainControlFacts,
  type MatrixSdkDisplayPortBridge,
  parseDisplayPortEnvelope
} from '../../shared/matrix-display-port'
import type { MatrixGoogleFenceObservation } from '../../shared/matrix-google-fence'
import type { MatrixSendDiagnosticObservation } from '../../shared/matrix-send-failure'
import type { MatrixSnapshotUpdate } from '../../shared/matrix-snapshot-lanes'
import type { MatrixUndecryptableObservation } from '../../shared/matrix-undecryptable'
import type { MatrixSdkHostCommand, MatrixSdkHostPort } from '../../src/matrix/sdk-host-port'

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
 * Direct human SDK <-> UI display port control bridge installed synchronously in top frame only
 * (C4B-1 §3.2). Validates exact local URL, role, challenge, nonce, generation, and single port
 * before transferring to the page via `window.postMessage(envelope, 'atum-matrix://sdk', [port])`.
 */
function createSdkDisplayPortBridge(): MatrixSdkDisplayPortBridge | undefined {
  if (typeof process !== 'undefined' && process.isMainFrame === false) {
    return undefined
  }

  let currentChallenge: MatrixDisplayChallenge | null = null
  const challengeListeners = new Set<(challenge: MatrixDisplayChallenge) => void>()
  const expectedListeners = new Set<(envelope: MatrixDisplayPortEnvelope) => void>()
  const revokeListeners = new Set<(revoke: MatrixDisplayRevoke) => void>()
  const decisionListeners = new Set<(decision: MatrixDisplayDecision) => void>()

  ipcRenderer.on(channel.sdkDisplayChallenge, (_event, value: MatrixDisplayChallenge) => {
    if (
      !value ||
      value.version !== 1 ||
      value.role !== 'sdk' ||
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

  ipcRenderer.on(channel.sdkDisplayPort, (event, rawEnvelope: unknown) => {
    const ports = event.ports

    if (
      (typeof process !== 'undefined' && process.isMainFrame === false) ||
      typeof window === 'undefined' ||
      window.location.href !== MATRIX_SDK_URL ||
      !currentChallenge ||
      !Array.isArray(ports) ||
      ports.length !== 1
    ) {
      closeUnexpectedPorts(ports)

      return
    }

    const envelope = parseDisplayPortEnvelope(rawEnvelope, 'sdk')

    if (
      !envelope ||
      envelope.challengeId !== currentChallenge.challengeId ||
      envelope.docNonce !== currentChallenge.docNonce
    ) {
      closeUnexpectedPorts(ports)

      return
    }

    // Consume this one-use challenge before announcing and transferring the port.
    currentChallenge = null

    for (const listener of expectedListeners) {
      listener(envelope)
    }

    try {
      // Transfer strictly to this window's own exact custom origin, never peer/wildcard/null.
      window.postMessage(envelope, MATRIX_SDK_ORIGIN, [ports[0]!])
    } catch {
      closeUnexpectedPorts(ports)
    }
  })

  ipcRenderer.on(channel.sdkDisplayRevoke, (_event, value: MatrixDisplayRevoke) => {
    if (!value || value.version !== 1 || value.role !== 'sdk' || typeof value.generation !== 'string') {
      return
    }

    for (const listener of revokeListeners) {
      listener(value)
    }
  })

  ipcRenderer.on(channel.sdkDisplayDecision, (_event, value: MatrixDisplayDecision) => {
    if (!value || value.version !== 1 || typeof value.generation !== 'string') {
      return
    }

    for (const listener of decisionListeners) {
      listener(value)
    }
  })

  return {
    signalReady: (challengeId: string, docNonce: string) =>
      ipcRenderer.invoke(channel.sdkDisplayReady, { version: 1, role: 'sdk', challengeId, docNonce }),
    requestChallenge: async () => {
      const challenge = (await ipcRenderer.invoke(channel.sdkDisplayChallenge)) as MatrixDisplayChallenge | null

      if (challenge && challenge.version === 1 && challenge.role === 'sdk') {
        currentChallenge = challenge

        return challenge
      }

      return null
    },
    acceptPort: (generation: string, docNonce: string) =>
      ipcRenderer.invoke(channel.sdkDisplayAccept, { version: 1, role: 'sdk', generation, docNonce }),
    ackRevoke: (generation: string) => {
      ipcRenderer.send(channel.sdkDisplayRevokeAck, { version: 1, role: 'sdk', generation })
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
    sendControlFacts: (facts: MatrixMainControlFacts) => {
      ipcRenderer.send(channel.sdkControlFacts, facts)
    },
    onDisplayDecision: listener => {
      decisionListeners.add(listener)

      return () => {
        decisionListeners.delete(listener)
      }
    },
    requestDisplayDecision: () => ipcRenderer.invoke(channel.sdkDisplayDecision)
  }
}

const displayPort = createSdkDisplayPortBridge()

// The desktop's side of the SDK seam (src/matrix/sdk-host-port.ts): the port, over IPC to
// the main process, which keeps this window's command queue.
contextBridge.exposeInMainWorld('matrixSdkHost', {
  configuration: () => ipcRenderer.invoke(channel.sdkConfig),
  refresh: (handle: string) => ipcRenderer.invoke(channel.sdkRefresh, handle),
  snapshot: (value: MatrixSnapshot) => ipcRenderer.send(channel.sdkSnapshot, value),
  snapshotUpdate: (value: MatrixSnapshotUpdate) => ipcRenderer.send(channel.sdkSnapshotUpdate, value),
  invocation: (value: MatrixInvocationHint) => ipcRenderer.send(channel.sdkInvocation, value),
  notification: (value: MatrixNotificationHint) => ipcRenderer.send(channel.sdkNotification, value),
  googleFence: (value: MatrixGoogleFenceObservation) => ipcRenderer.send(channel.sdkGoogleFence, value),
  undecryptable: (value: MatrixUndecryptableObservation) => ipcRenderer.send(channel.sdkUndecryptable, value),
  sendDiagnostic: (value: MatrixSendDiagnosticObservation) => ipcRenderer.send(channel.sdkSendDiagnostic, value),
  commands: (listener: (id: string, command: MatrixSdkHostCommand) => void) => {
    ipcRenderer.on(channel.sdkCommand, (_event, id: string, command: MatrixSdkHostCommand) => listener(id, command))
  },
  result: (id: string, ok: boolean, value: unknown) => ipcRenderer.send(channel.sdkResult, id, ok, value),
  ...(displayPort ? { displayPort } : {})
} satisfies MatrixSdkHostPort & { displayPort?: MatrixSdkDisplayPortBridge })
