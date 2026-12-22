import { describe, expect, it, vi } from 'vitest'

import { MATRIX_CHANNELS as channel } from '../../shared/matrix'
import { MATRIX_SDK_URL, MATRIX_UI_URL } from '../../shared/matrix-display-port'

import { MatrixDisplayPortBroker } from './display-port-broker'

function fakePort() {
  return { close: vi.fn() } as unknown as Electron.MessagePortMain
}

function fakeWebContents(url: string) {
  let destroyed = false
  let mainFrame = { url }
  const sent: Array<{ channel: string; payload: unknown }> = []
  const posted: Array<{ channel: string; payload: unknown; ports: unknown[] }> = []

  const wc = {
    isDestroyed: () => destroyed,
    get mainFrame() {
      return mainFrame
    },
    send: vi.fn((ch: string, payload: unknown) => {
      sent.push({ channel: ch, payload })
    }),
    postMessage: vi.fn((ch: string, payload: unknown, ports: unknown[]) => {
      posted.push({ channel: ch, payload, ports })
    }),
    _destroy: () => {
      destroyed = true
    },
    _replaceFrame: (nextUrl = url) => {
      mainFrame = { url: nextUrl }
    },
    _sent: sent,
    _posted: posted
  }

  return wc as unknown as Electron.WebContents & {
    _destroy(): void
    _replaceFrame(url?: string): void
    _sent: typeof sent
    _posted: typeof posted
  }
}

function callerEvent(wc: Electron.WebContents) {
  return { sender: wc, senderFrame: wc.mainFrame }
}

describe('MatrixDisplayPortBroker (C4B-1 §§3.2 & 3.3)', () => {
  it('mints exactly once across both startup orders, coalesces duplicate ready, and activates only after both accepts', () => {
    const ui = fakeWebContents(MATRIX_UI_URL)
    const sdk = fakeWebContents(MATRIX_SDK_URL)
    const hostRef = { role: 'human' }
    const active = vi.fn()
    const invalidated = vi.fn()
    const portsCreated: Array<{ port1: ReturnType<typeof fakePort>; port2: ReturnType<typeof fakePort> }> = []

    const broker = new MatrixDisplayPortBroker({
      canMint: () => true,
      currentHumanHost: () => ({ ref: hostRef, webContents: sdk }),
      currentUiContents: () => ui,
      onPairActive: active,
      onPairInvalidated: invalidated,
      createChannel: () => {
        const pair = { port1: fakePort(), port2: fakePort() }
        portsCreated.push(pair)

        return pair
      }
    })

    // Order A: UI loads & signals ready first, then SDK loads & signals ready.
    const uiChallenge = broker.documentLoaded('ui', ui)!
    expect(uiChallenge.role).toBe('ui')
    broker.handleReady('ui', callerEvent(ui), { version: 1, role: 'ui', challengeId: uiChallenge.challengeId, docNonce: uiChallenge.docNonce })
    // Duplicate ready is coalesced without minting early.
    broker.handleReady('ui', callerEvent(ui), { version: 1, role: 'ui', challengeId: uiChallenge.challengeId, docNonce: uiChallenge.docNonce })
    expect(broker.telemetry.duplicateReadyCoalesced).toBe(1)
    expect(broker.telemetry.mints).toBe(0)

    const sdkChallenge = broker.documentLoaded('sdk', sdk, hostRef)!
    broker.handleReady('sdk', callerEvent(sdk), { version: 1, role: 'sdk', challengeId: sdkChallenge.challengeId, docNonce: sdkChallenge.docNonce }, hostRef)

    expect(broker.telemetry.mints).toBe(1)
    expect(portsCreated).toHaveLength(1)
    expect(sdk._posted).toHaveLength(1)
    expect(ui._posted).toHaveLength(1)
    expect(sdk._posted[0]?.channel).toBe(channel.sdkDisplayPort)
    expect(ui._posted[0]?.channel).toBe(channel.uiDisplayPort)

    const generation = broker.currentGeneration()!
    expect(broker.activeGeneration()).toBeNull()

    // Accepting only SDK does NOT activate yet.
    expect(
      broker.handleAccept('sdk', callerEvent(sdk), { version: 1, role: 'sdk', generation, docNonce: sdkChallenge.docNonce }, hostRef)
    ).toBe(true)
    expect(broker.activeGeneration()).toBeNull()
    expect(active).not.toHaveBeenCalled()

    // Accepting UI activates the pair.
    expect(
      broker.handleAccept('ui', callerEvent(ui), { version: 1, role: 'ui', generation, docNonce: uiChallenge.docNonce })
    ).toBe(true)
    expect(broker.activeGeneration()).toBe(generation)
    expect(active).toHaveBeenCalledExactlyOnceWith(generation)
    expect(broker.handleRequestChallenge('ui', callerEvent(ui))).toBeNull()
    expect(broker.activeGeneration()).toBe(generation)
    void broker.revoke('sign_out')
    broker.handleRevokeAck('ui', callerEvent(ui), { version: 1, role: 'ui', generation })
    broker.handleRevokeAck('sdk', callerEvent(sdk), { version: 1, role: 'sdk', generation })
    expect(() => broker.handleReady('ui', callerEvent(ui), uiChallenge)).toThrow('matrix_display_port_stale')
    expect(broker.currentGeneration()).toBeNull()
  })

  it('rejects wrong frame, wrong URL, wrong host ref, and stale nonce replies', () => {
    const ui = fakeWebContents(MATRIX_UI_URL)
    const sdk = fakeWebContents(MATRIX_SDK_URL)
    const agentSdk = fakeWebContents(MATRIX_SDK_URL)
    const hostRef = { role: 'human' }
    const otherHostRef = { role: 'agent' }

    const broker = new MatrixDisplayPortBroker({
      canMint: () => true,
      currentHumanHost: () => ({ ref: hostRef, webContents: sdk }),
      currentUiContents: () => ui,
      onPairActive: vi.fn(),
      onPairInvalidated: vi.fn(),
      createChannel: () => ({ port1: fakePort(), port2: fakePort() })
    })

    const uiChallenge = broker.documentLoaded('ui', ui)!
    const sdkChallenge = broker.documentLoaded('sdk', sdk, hostRef)!

    // Non-human SDK host (even with matching SDK_URL!) is strictly denied.
    expect(() =>
      broker.handleReady('sdk', callerEvent(agentSdk), { version: 1, role: 'sdk', challengeId: sdkChallenge.challengeId, docNonce: sdkChallenge.docNonce }, otherHostRef)
    ).toThrow('matrix_ipc_denied')

    // Stale/wrong nonce is rejected.
    expect(() =>
      broker.handleReady('ui', callerEvent(ui), { version: 1, role: 'ui', challengeId: uiChallenge.challengeId, docNonce: 'wrong-nonce' })
    ).toThrow('matrix_display_port_stale')

    // Subframe / wrong senderFrame is denied.
    expect(() =>
      broker.handleReady('ui', { sender: ui, senderFrame: { url: MATRIX_UI_URL } }, { version: 1, role: 'ui', challengeId: uiChallenge.challengeId, docNonce: uiChallenge.docNonce })
    ).toThrow('matrix_ipc_denied')

    expect(broker.telemetry.mints).toBe(0)
  })

  it('handles partial transfer failure by closing the untransferred port and revoking the delivered side', async () => {
    const ui = fakeWebContents(MATRIX_UI_URL)
    const sdk = fakeWebContents(MATRIX_SDK_URL)
    const hostRef = { role: 'human' }
    const port1 = fakePort()
    const port2 = fakePort()

    ;(ui.postMessage as ReturnType<typeof vi.fn>).mockImplementationOnce(() => {
      throw new Error('ui_transfer_boom')
    })

    const broker = new MatrixDisplayPortBroker({
      canMint: () => true,
      currentHumanHost: () => ({ ref: hostRef, webContents: sdk }),
      currentUiContents: () => ui,
      onPairActive: vi.fn(),
      onPairInvalidated: vi.fn(),
      teardownTimeoutMs: 50,
      createChannel: () => ({ port1, port2 })
    })

    const uiCh = broker.documentLoaded('ui', ui)!
    const sdkCh = broker.documentLoaded('sdk', sdk, hostRef)!
    broker.handleReady('ui', callerEvent(ui), { version: 1, role: 'ui', challengeId: uiCh.challengeId, docNonce: uiCh.docNonce })
    broker.handleReady('sdk', callerEvent(sdk), { version: 1, role: 'sdk', challengeId: sdkCh.challengeId, docNonce: sdkCh.docNonce }, hostRef)

    expect(port2.close).toHaveBeenCalledOnce()
    expect(broker.telemetry.partialFailures).toBe(1)
    expect(broker.activeGeneration()).toBeNull()
    expect(sdk._sent.some(entry => entry.channel === channel.sdkDisplayRevoke)).toBe(true)
  })

  it('enforces synchronous revocation and teardown barrier before replacement activates, destroying unresponsive peers on timeout', async () => {
    vi.useFakeTimers()

    try {
      const ui = fakeWebContents(MATRIX_UI_URL)
      const sdk = fakeWebContents(MATRIX_SDK_URL)
      const hostRef = { role: 'human' }
      const onInvalidated = vi.fn()
      const onUnresponsive = vi.fn()

      const broker = new MatrixDisplayPortBroker({
        canMint: () => true,
        currentHumanHost: () => ({ ref: hostRef, webContents: sdk }),
        currentUiContents: () => ui,
        onPairActive: vi.fn(),
        onPairInvalidated: onInvalidated,
        onUnresponsivePeer: onUnresponsive,
        teardownTimeoutMs: 100,
        createChannel: () => ({ port1: fakePort(), port2: fakePort() })
      })

      const uiCh = broker.documentLoaded('ui', ui)!
      const sdkCh = broker.documentLoaded('sdk', sdk, hostRef)!
      broker.handleReady('ui', callerEvent(ui), { version: 1, role: 'ui', challengeId: uiCh.challengeId, docNonce: uiCh.docNonce })
      broker.handleReady('sdk', callerEvent(sdk), { version: 1, role: 'sdk', challengeId: sdkCh.challengeId, docNonce: sdkCh.docNonce }, hostRef)
      const gen = broker.currentGeneration()!
      broker.handleAccept('ui', callerEvent(ui), { version: 1, role: 'ui', generation: gen, docNonce: uiCh.docNonce })
      broker.handleAccept('sdk', callerEvent(sdk), { version: 1, role: 'sdk', generation: gen, docNonce: sdkCh.docNonce }, hostRef)

      expect(broker.activeGeneration()).toBe(gen)
      const epochBefore = broker.currentEpoch()

      // Revoke synchronously BEFORE any await.
      let barrierSettled = false
      const barrier = broker.revoke('sign_out').then(() => {
        barrierSettled = true
      })

      expect(broker.activeGeneration()).toBeNull()
      expect(broker.currentEpoch()).toBeGreaterThan(epochBefore)
      expect(onInvalidated).toHaveBeenCalledWith(gen, 'sign_out')
      expect(barrierSettled).toBe(false)

      // Only UI acks; SDK is unresponsive -> barrier holds until timeout and destroys unresponsive SDK.
      broker.handleRevokeAck('ui', callerEvent(ui), { version: 1, role: 'ui', generation: gen })
      await Promise.resolve()
      expect(barrierSettled).toBe(false)

      await vi.advanceTimersByTimeAsync(110)
      expect(barrierSettled).toBe(false)
      expect(broker.tryMint()).toBe(false)
      sdk._destroy()
      await broker.documentLost('sdk', sdk, 'renderer_gone', true)
      await barrier

      expect(barrierSettled).toBe(true)
      expect(broker.telemetry.teardownTimeouts).toBe(1)
      expect(onUnresponsive).toHaveBeenCalledWith('sdk', sdk, hostRef)
    } finally {
      vi.useRealTimers()
    }
  })

  it('triggers bounded handshake timeout recovery and reports exhaustion after consecutive failures', async () => {
    vi.useFakeTimers()

    try {
      const ui = fakeWebContents(MATRIX_UI_URL)
      const sdk = fakeWebContents(MATRIX_SDK_URL)
      const hostRef = { role: 'human' }
      const exhausted = vi.fn()

      const broker = new MatrixDisplayPortBroker({
        canMint: () => true,
        currentHumanHost: () => ({ ref: hostRef, webContents: sdk }),
        currentUiContents: () => ui,
        onPairActive: vi.fn(),
        onPairInvalidated: vi.fn(),
        onRecoveryExhausted: exhausted,
        handshakeTimeoutMs: 50,
        teardownTimeoutMs: 20,
        maxConsecutiveFailures: 2,
        createChannel: () => ({ port1: fakePort(), port2: fakePort() })
      })

      for (let attempt = 0; attempt < 2; attempt++) {
        const uiCh = broker.documentLoaded('ui', ui)!
        const sdkCh = broker.documentLoaded('sdk', sdk, hostRef)!
        broker.handleReady('ui', callerEvent(ui), { version: 1, role: 'ui', challengeId: uiCh.challengeId, docNonce: uiCh.docNonce })
        broker.handleReady('sdk', callerEvent(sdk), { version: 1, role: 'sdk', challengeId: sdkCh.challengeId, docNonce: sdkCh.docNonce }, hostRef)

        // Time out acceptance, then acknowledge teardown before retrying.
        const generation = broker.currentGeneration()
        await vi.advanceTimersByTimeAsync(55)
        broker.handleRevokeAck('ui', callerEvent(ui), { version: 1, role: 'ui', generation })
        broker.handleRevokeAck('sdk', callerEvent(sdk), { version: 1, role: 'sdk', generation })
        await vi.advanceTimersByTimeAsync(25)
      }

      expect(broker.telemetry.handshakeTimeouts).toBe(2)
      expect(broker.isExhausted()).toBe(true)
      expect(exhausted).toHaveBeenCalledOnce()
    } finally {
      vi.useRealTimers()
    }
  })

  it('re-arms surviving UI when human SDK crashes and restarts after a temporary canMint() gap', async () => {
    const ui = fakeWebContents(MATRIX_UI_URL)
    const sdk1 = fakeWebContents(MATRIX_SDK_URL)
    const hostRef1 = { role: 'human', seq: 1 }
    let currentHuman: { ref: object; webContents: ReturnType<typeof fakeWebContents> } | undefined = {
      ref: hostRef1,
      webContents: sdk1
    }

    const broker = new MatrixDisplayPortBroker({
      canMint: () => Boolean(currentHuman),
      currentHumanHost: () => currentHuman,
      currentUiContents: () => ui,
      onPairActive: vi.fn(),
      onPairInvalidated: vi.fn(),
      createChannel: () => ({ port1: fakePort(), port2: fakePort() })
    })

    const uiCh1 = broker.documentLoaded('ui', ui)!
    const sdkCh1 = broker.documentLoaded('sdk', sdk1, hostRef1)!
    broker.handleReady('ui', callerEvent(ui), { version: 1, role: 'ui', challengeId: uiCh1.challengeId, docNonce: uiCh1.docNonce })
    broker.handleReady('sdk', callerEvent(sdk1), { version: 1, role: 'sdk', challengeId: sdkCh1.challengeId, docNonce: sdkCh1.docNonce }, hostRef1)
    const gen1 = broker.currentGeneration()!
    broker.handleAccept('ui', callerEvent(ui), { version: 1, role: 'ui', generation: gen1, docNonce: uiCh1.docNonce })
    broker.handleAccept('sdk', callerEvent(sdk1), { version: 1, role: 'sdk', generation: gen1, docNonce: sdkCh1.docNonce }, hostRef1)
    expect(broker.activeGeneration()).toBe(gen1)

    // SDK crashes: currentHuman clears so canMint() becomes false while teardown runs.
    currentHuman = undefined
    const lost = broker.documentLost('sdk', sdk1, 'sdk_renderer_gone', true)
    broker.handleRevokeAck('ui', callerEvent(ui), { version: 1, role: 'ui', generation: gen1 })
    await lost
    await Promise.resolve()

    // Replacement human SDK loads: broker must have re-armed surviving UI and mint a fresh pair.
    const sdk2 = fakeWebContents(MATRIX_SDK_URL)
    const hostRef2 = { role: 'human', seq: 2 }
    currentHuman = { ref: hostRef2, webContents: sdk2 }
    const sdkCh2 = broker.documentLoaded('sdk', sdk2, hostRef2)!

    const uiChallenges = vi.mocked(ui.send).mock.calls.filter(([ch]) => ch === channel.uiDisplayChallenge)
    const latestUiChallenge = uiChallenges[uiChallenges.length - 1]![1] as { challengeId: string; docNonce: string }
    expect(latestUiChallenge.challengeId).not.toBe(uiCh1.challengeId)

    broker.handleReady('ui', callerEvent(ui), {
      version: 1,
      role: 'ui',
      challengeId: latestUiChallenge.challengeId,
      docNonce: latestUiChallenge.docNonce
    })
    broker.handleReady('sdk', callerEvent(sdk2), {
      version: 1,
      role: 'sdk',
      challengeId: sdkCh2.challengeId,
      docNonce: sdkCh2.docNonce
    }, hostRef2)

    const gen2 = broker.currentGeneration()!
    expect(gen2).toBeTruthy()
    expect(gen2).not.toBe(gen1)
  })
})
