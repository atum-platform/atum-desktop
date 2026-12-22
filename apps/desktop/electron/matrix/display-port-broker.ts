import { randomBytes, randomUUID } from 'node:crypto'

import { MessageChannelMain, type MessagePortMain, type WebContents } from 'electron'

import { MATRIX_CHANNELS as channel } from '../../shared/matrix'
import {
  MATRIX_SDK_URL,
  MATRIX_UI_URL,
  type MatrixDisplayChallenge,
  type MatrixDisplayPortEnvelope,
  type MatrixDisplayPortRole,
  type MatrixDisplayRevoke,
  parseDisplayAccept,
  parseDisplayReady,
  parseDisplayRevokeAck
} from '../../shared/matrix-display-port'

import { requireMatrixCaller } from './ipc-policy'

export interface DisplayPortEndpointState {
  role: MatrixDisplayPortRole
  webContents: WebContents
  mainFrame: WebContents['mainFrame']
  url: string
  docEpoch: number
  challengeId: string
  docNonce: string
  ready: boolean
  revoked?: boolean
  /** Optional host object identity (for `sdk`: exact current human Host). */
  hostRef?: object
}

export interface DisplayPortBinding {
  generation: string
  bindingEpoch: number
  ui: {
    webContents: WebContents
    mainFrame: WebContents['mainFrame']
    docEpoch: number
    docNonce: string
    accepted: boolean
  }
  sdk: {
    webContents: WebContents
    mainFrame: WebContents['mainFrame']
    docEpoch: number
    docNonce: string
    hostRef: object
    accepted: boolean
  }
  active: boolean
  handshakeTimer?: ReturnType<typeof setTimeout>
}

interface PendingTeardown {
  rearm: boolean
  generation: string
  reason: string
  uiPending: boolean
  sdkPending: boolean
  uiContents?: WebContents
  uiFrame?: WebContents['mainFrame']
  sdkContents?: WebContents
  sdkFrame?: WebContents['mainFrame']
  sdkHostRef?: object
  timer?: ReturnType<typeof setTimeout>
  resolve: () => void
  promise: Promise<void>
}

export interface DisplayPortBrokerTelemetry {
  mints: number
  activations: number
  revocations: number
  partialFailures: number
  handshakeTimeouts: number
  teardownTimeouts: number
  duplicateReadyCoalesced: number
  deniedMessages: number
  uiRevokeAcks: number
  sdkRevokeAcks: number
}

export interface DisplayPortBrokerOptions {
  handshakeTimeoutMs?: number
  teardownTimeoutMs?: number
  maxConsecutiveFailures?: number
  /** Checks whether main currently permits a live human display pair (signed in, not closing, human host ready/started). */
  canMint(): boolean
  /** Returns the current live human host object reference (exact identity check). */
  currentHumanHost(): { ref: object; webContents: WebContents } | undefined
  /** Returns the current live UI webContents. */
  currentUiContents(): WebContents | undefined
  /** Invoked when a pair becomes active (both SDK and UI acknowledged acceptance). */
  onPairActive(generation: string): void
  /** Invoked synchronously whenever the active pair is invalidated/revoked. */
  onPairInvalidated(generation: string | null, reason: string): void
  /** Invoked when an old peer fails to acknowledge teardown within the bounded timeout. */
  onUnresponsivePeer?(role: MatrixDisplayPortRole, webContents: WebContents, hostRef?: object): void
  /** Invoked when bounded handshake recovery is exhausted. */
  onRecoveryExhausted?(reason: string): void
  /** Optional MessageChannelMain factory for deterministic tests (production uses Electron's MessageChannelMain). */
  createChannel?: () => { port1: MessagePortMain; port2: MessagePortMain }
  /** Optional log hook (never logs secrets or message content). */
  log?: (line: string) => void
}

const DEFAULT_HANDSHAKE_TIMEOUT_MS = 10_000
const DEFAULT_TEARDOWN_TIMEOUT_MS = 2_500
const DEFAULT_MAX_CONSECUTIVE_FAILURES = 4

function safeClosePort(port: MessagePortMain | undefined): void {
  if (!port) {
    return
  }

  try {
    port.close()
  } catch {
    // Port may already be transferred or closed.
  }
}

function isCrashedContents(contents: WebContents | undefined): boolean {
  if (!contents || contents.isDestroyed()) {
    return true
  }

  try {
    return typeof contents.isCrashed === 'function' && contents.isCrashed()
  } catch {
    return true
  }
}

function isLiveMainFrame(contents: WebContents | undefined, frame: WebContents['mainFrame'] | undefined, url: string): boolean {
  if (isCrashedContents(contents)) {
    return false
  }

  try {
    return contents!.mainFrame === frame && contents!.mainFrame.url === url
  } catch {
    return false
  }
}

/**
 * Main-process broker for the direct `sdk-host <-> ui` `MessageChannelMain` display port
 * (C4B-1 §§3.2 & 3.3).
 *
 * Enforces:
 * - Single active binding per live validated `(human sdk-host, ui)` document pair.
 * - Independent challenge/nonce per committed main document with readiness replay for both
 *   startup orders and coalescing of duplicate ready signals.
 * - Exact frame, URL, role, host object, and epoch validation immediately before every transfer.
 * - Partial transfer failure cleanup (closes untransferred port, revokes delivered side).
 * - Synchronous revocation & epoch bump before any `await`, with bounded teardown barrier
 *   requiring acknowledged teardown or confirmed destruction before any replacement activates.
 */
export class MatrixDisplayPortBroker {
  private uiEndpoint: DisplayPortEndpointState | null = null
  private sdkEndpoint: DisplayPortEndpointState | null = null
  private binding: DisplayPortBinding | null = null
  private teardown: PendingTeardown | null = null
  private docEpoch = 0
  private bindingEpoch = 0
  private consecutiveFailures = 0
  private exhausted = false
  /** Roles currently mid-navigation (`did-start-navigation` until `did-finish-load`): never re-arm old worlds. */
  private readonly navigatingRoles = new Set<MatrixDisplayPortRole>()

  readonly telemetry: DisplayPortBrokerTelemetry = {
    mints: 0,
    activations: 0,
    revocations: 0,
    partialFailures: 0,
    handshakeTimeouts: 0,
    teardownTimeouts: 0,
    duplicateReadyCoalesced: 0,
    deniedMessages: 0,
    uiRevokeAcks: 0,
    sdkRevokeAcks: 0
  }

  private readonly handshakeTimeoutMs: number
  private readonly teardownTimeoutMs: number
  private readonly maxConsecutiveFailures: number
  private readonly createChannel: () => { port1: MessagePortMain; port2: MessagePortMain }

  constructor(private readonly options: DisplayPortBrokerOptions) {
    this.handshakeTimeoutMs = options.handshakeTimeoutMs ?? DEFAULT_HANDSHAKE_TIMEOUT_MS
    this.teardownTimeoutMs = options.teardownTimeoutMs ?? DEFAULT_TEARDOWN_TIMEOUT_MS
    this.maxConsecutiveFailures = options.maxConsecutiveFailures ?? DEFAULT_MAX_CONSECUTIVE_FAILURES
    this.createChannel = options.createChannel ?? (() => new MessageChannelMain())
  }

  /** Currently active (both-sides accepted) display port generation, or null. */
  activeGeneration(): string | null {
    return this.binding?.active ? this.binding.generation : null
  }

  /** Currently minted (pending or active) display port generation, or null. */
  currentGeneration(): string | null {
    return this.binding ? this.binding.generation : null
  }

  /** Current binding epoch (monotonically incremented synchronously on every invalidation/mint). */
  currentEpoch(): number {
    return this.bindingEpoch
  }

  /** True if bounded handshake recovery was exhausted (caller exposes explicit retry state). */
  isExhausted(): boolean {
    return this.exhausted
  }

  /** Resets exhausted recovery state when the user explicitly retries or a new session starts. */
  resetRecovery(): void {
    this.consecutiveFailures = 0
    this.exhausted = false
  }

  /** Current pending teardown promise, if any (resolved immediately when idle). */
  teardownBarrier(): Promise<void> {
    return this.teardown?.promise ?? Promise.resolve()
  }

  /**
   * Called when a UI or human SDK main document commits (`did-finish-load`) or restarts.
   * Issues a fresh random challenge & nonce bound to this exact mainFrame.
   */
  documentLoaded(role: MatrixDisplayPortRole, webContents: WebContents, hostRef?: object): MatrixDisplayChallenge | null {
    const expectedUrl = role === 'ui' ? MATRIX_UI_URL : MATRIX_SDK_URL

    if (isCrashedContents(webContents)) {
      return null
    }

    const mainFrame = webContents.mainFrame

    if (!mainFrame || mainFrame.url !== expectedUrl) {
      return null
    }

    if (role === 'sdk') {
      const currentHuman = this.options.currentHumanHost()

      if (!currentHuman || currentHuman.webContents !== webContents || (hostRef && currentHuman.ref !== hostRef)) {
        return null
      }

      hostRef = currentHuman.ref
    } else if (this.options.currentUiContents() !== webContents) {
      return null
    }

    // The new document has committed: clear any in-flight navigation hold for this role.
    this.navigatingRoles.delete(role)

    // Same-origin reloads in Chromium can reuse the same RenderFrameHost (`WebFrameMain`),
    // so a new `did-finish-load` always supersedes the old document's teardown and binding.
    this.markFrameGoneIfTeardown(role, webContents, mainFrame)

    if (this.binding) {
      const boundSide = role === 'ui' ? this.binding.ui : this.binding.sdk

      if (boundSide.webContents === webContents && boundSide.mainFrame === mainFrame) {return null}
      void this.revoke(`${role}_document_replaced`, { rearmSurviving: true })
    }

    const endpoint: DisplayPortEndpointState = {
      role,
      webContents,
      mainFrame,
      url: expectedUrl,
      docEpoch: ++this.docEpoch,
      challengeId: randomUUID(),
      docNonce: randomBytes(16).toString('hex'),
      ready: false,
      ...(hostRef ? { hostRef } : {})
    }

    if (role === 'ui') {
      this.uiEndpoint = endpoint
    } else {
      this.sdkEndpoint = endpoint
    }

    const challenge: MatrixDisplayChallenge = {
      version: 1,
      role,
      challengeId: endpoint.challengeId,
      docNonce: endpoint.docNonce
    }

    this.sendChallenge(endpoint, challenge)

    // If the opposite side survived an earlier revoke while this side was absent (e.g., SDK crash
    // recovery or account switch) and is currently unready with no active binding/teardown, re-arm
    // the surviving peer now so the replacement pair can mint cleanly. Never overwrite an in-flight
    // un-revoked initial challenge on the opposite side.
    const otherRole: MatrixDisplayPortRole = role === 'ui' ? 'sdk' : 'ui'
    const otherEndpoint = otherRole === 'ui' ? this.uiEndpoint : this.sdkEndpoint

    if (!this.binding && !this.teardown && !this.exhausted && otherEndpoint?.revoked && !otherEndpoint.ready) {
      this.rearmPeerIfSurviving(otherRole)
    }

    return challenge
  }

  /**
   * Called synchronously when a window starts main-frame navigation, fails load, crashes,
   * navigates in-page unexpectedly, or is destroyed (§3.3).
   */
  documentLost(role: MatrixDisplayPortRole, webContents: WebContents, reason: string, destroyed = false): Promise<void> {
    if (!destroyed) {
      this.navigatingRoles.add(role)
    } else {
      this.navigatingRoles.delete(role)
    }

    const endpoint = role === 'ui' ? this.uiEndpoint : this.sdkEndpoint

    if (endpoint?.webContents === webContents) {
      if (role === 'ui') {
        this.uiEndpoint = null
      } else {
        this.sdkEndpoint = null
      }
    }

    if (this.teardown) {
      const targetContents = role === 'ui' ? this.teardown.uiContents : this.teardown.sdkContents

      if (targetContents === webContents && (destroyed || webContents.isDestroyed())) {
        this.markSideDetached(this.teardown, role)
      }
    }

    if (this.binding) {
      const boundContents = role === 'ui' ? this.binding.ui.webContents : this.binding.sdk.webContents

      if (boundContents === webContents) {
        return this.revoke(reason, {
          detachedRoles: destroyed || webContents.isDestroyed() ? [role] : [],
          rearmSurviving: true
        })
      }
    }

    return this.teardownBarrier()
  }

  /**
   * Handles a `requestChallenge` IPC call from UI or human SDK (supports readiness replay in
   * either load order when the page mounts before main's `did-finish-load` challenge arrives).
   */
  handleRequestChallenge(
    role: MatrixDisplayPortRole,
    event: Parameters<typeof requireMatrixCaller>[0],
    hostRef?: object
  ): MatrixDisplayChallenge | null {
    const validated = this.validateLiveCaller(role, event, hostRef)

    if (!validated) {
      this.telemetry.deniedMessages += 1
      throw new Error('matrix_ipc_denied')
    }

    if (this.binding || this.teardown) {return null}
    const existing = role === 'ui' ? this.uiEndpoint : this.sdkEndpoint

    if (
      existing &&
      existing.webContents === validated.webContents &&
      existing.mainFrame === validated.mainFrame &&
      !this.binding &&
      !this.navigatingRoles.has(role)
    ) {
      return {
        version: 1,
        role,
        challengeId: existing.challengeId,
        docNonce: existing.docNonce
      }
    }

    if (this.navigatingRoles.has(role)) {
      return null
    }

    return this.documentLoaded(role, validated.webContents, validated.hostRef)
  }

  /**
   * Handles a `ready` IPC signal from UI or human SDK. Coalesces duplicates, rejects late or
   * mismatched replies, and mints a fresh pair once both current documents are ready.
   */
  handleReady(
    role: MatrixDisplayPortRole,
    event: Parameters<typeof requireMatrixCaller>[0],
    raw: unknown,
    hostRef?: object
  ): void {
    const validated = this.validateLiveCaller(role, event, hostRef)
    const parsed = parseDisplayReady(raw, role)

    if (!validated || !parsed) {
      this.telemetry.deniedMessages += 1
      throw new Error('matrix_ipc_denied')
    }

    const endpoint = role === 'ui' ? this.uiEndpoint : this.sdkEndpoint

    if (
      !endpoint || endpoint.revoked ||
      endpoint.webContents !== validated.webContents ||
      endpoint.mainFrame !== validated.mainFrame ||
      endpoint.challengeId !== parsed.challengeId ||
      endpoint.docNonce !== parsed.docNonce
    ) {
      // Stale/superseded challenge reply: reject deterministically.
      this.telemetry.deniedMessages += 1
      throw new Error('matrix_display_port_stale')
    }

    if (endpoint.ready) {
      // Coalesce duplicate ready events for the same committed document challenge.
      this.telemetry.duplicateReadyCoalesced += 1
      this.tryMint()

      return
    }

    endpoint.ready = true
    this.tryMint()
  }

  /**
   * Handles validated port acceptance over control IPC. Activates the pair ONLY once BOTH
   * SDK and UI have acknowledged the exact current generation and their own document nonce.
   */
  handleAccept(
    role: MatrixDisplayPortRole,
    event: Parameters<typeof requireMatrixCaller>[0],
    raw: unknown,
    hostRef?: object
  ): boolean {
    const validated = this.validateLiveCaller(role, event, hostRef)
    const parsed = parseDisplayAccept(raw, role)

    if (!validated || !parsed) {
      this.telemetry.deniedMessages += 1
      throw new Error('matrix_ipc_denied')
    }

    const current = this.binding

    if (!current || current.generation !== parsed.generation) {
      this.telemetry.deniedMessages += 1

      return false
    }

    const side = role === 'ui' ? current.ui : current.sdk

    if (
      side.webContents !== validated.webContents ||
      side.mainFrame !== validated.mainFrame ||
      side.docNonce !== parsed.docNonce
    ) {
      this.telemetry.deniedMessages += 1

      return false
    }

    if (role === 'sdk' && current.sdk.hostRef !== validated.hostRef) {
      this.telemetry.deniedMessages += 1

      return false
    }

    if (!this.bindingLive(current)) {
      void this.revoke('admission_lost')
      return false
    }
    side.accepted = true

    if (!current.active && current.ui.accepted && current.sdk.accepted) {
      clearTimeout(current.handshakeTimer)
      current.handshakeTimer = undefined
      current.active = true
      this.consecutiveFailures = 0
      this.exhausted = false
      this.telemetry.activations += 1
      this.options.onPairActive(current.generation)
    }

    return true
  }

  /**
   * Handles teardown acknowledgement over control IPC. Validated against the OLD bound
   * document and OLD generation for teardown ONLY (§3.3).
   */
  handleRevokeAck(
    role: MatrixDisplayPortRole,
    event: Parameters<typeof requireMatrixCaller>[0],
    raw: unknown
  ): void {
    const parsed = parseDisplayRevokeAck(raw, role)

    if (!parsed) {
      this.telemetry.deniedMessages += 1

      return
    }

    const pending = this.teardown

    if (!pending && this.binding?.generation === parsed.generation) {
      // A peer closed unexpectedly (message error/pagehide). Revoke its counterpart.
      const side = role === 'ui' ? this.binding.ui : this.binding.sdk
      if (event.senderFrame !== side.mainFrame || !this.validateLiveCaller(role, event)) {return}
      void this.revoke('peer_lost', { detachedRoles: [role], rearmSurviving: true })
      return
    }
    if (!pending || pending.generation !== parsed.generation) {
      return
    }

    const expectedContents = role === 'ui' ? pending.uiContents : pending.sdkContents
    const expectedFrame = role === 'ui' ? pending.uiFrame : pending.sdkFrame
    const expectedUrl = role === 'ui' ? MATRIX_UI_URL : MATRIX_SDK_URL

    if (!expectedContents || expectedContents.isDestroyed()) {
      this.markSideDetached(pending, role)

      return
    }

    try {
      requireMatrixCaller(event, expectedContents, expectedUrl)
    } catch {
      this.telemetry.deniedMessages += 1

      return
    }

    if (expectedFrame && event.senderFrame !== expectedFrame) {
      this.telemetry.deniedMessages += 1

      return
    }

    if (role === 'ui') {
      this.telemetry.uiRevokeAcks += 1
    } else {
      this.telemetry.sdkRevokeAcks += 1
    }

    this.markSideDetached(pending, role)
  }

  /**
   * Re-checks preconditions and mints a pair if both endpoints are ready, the human engine is
   * started, and no teardown barrier is outstanding.
   */
  private bindingLive(pair: DisplayPortBinding): boolean {
    const host = this.options.currentHumanHost()

    return this.binding === pair && this.options.canMint() &&
      this.uiEndpoint?.docEpoch === pair.ui.docEpoch && this.sdkEndpoint?.docEpoch === pair.sdk.docEpoch &&
      this.options.currentUiContents() === pair.ui.webContents &&
      host?.ref === pair.sdk.hostRef && host.webContents === pair.sdk.webContents &&
      isLiveMainFrame(pair.ui.webContents, pair.ui.mainFrame, MATRIX_UI_URL) &&
      isLiveMainFrame(pair.sdk.webContents, pair.sdk.mainFrame, MATRIX_SDK_URL)
  }

  tryMint(): boolean {
    if (this.binding || this.teardown || this.exhausted) {
      return false
    }

    if (!this.options.canMint()) {
      return false
    }

    const ui = this.uiEndpoint
    const sdk = this.sdkEndpoint
    const liveUi = this.options.currentUiContents()
    const liveHuman = this.options.currentHumanHost()

    if (!ui || !sdk || !ui.ready || !sdk.ready || !liveUi || !liveHuman) {
      return false
    }

    // Recheck exact frame objects, URLs, host reference, and epochs immediately before transfer (§3.2.2).
    if (
      ui.webContents !== liveUi ||
      sdk.webContents !== liveHuman.webContents ||
      sdk.hostRef !== liveHuman.ref ||
      !isLiveMainFrame(ui.webContents, ui.mainFrame, MATRIX_UI_URL) ||
      !isLiveMainFrame(sdk.webContents, sdk.mainFrame, MATRIX_SDK_URL)
    ) {
      return false
    }

    const generation = randomUUID()
    const epoch = ++this.bindingEpoch
    const { port1, port2 } = this.createChannel()

    const sdkEnvelope: MatrixDisplayPortEnvelope = {
      version: 1,
      role: 'sdk',
      generation,
      challengeId: sdk.challengeId,
      docNonce: sdk.docNonce
    }

    const uiEnvelope: MatrixDisplayPortEnvelope = {
      version: 1,
      role: 'ui',
      generation,
      challengeId: ui.challengeId,
      docNonce: ui.docNonce
    }

    const nextBinding: DisplayPortBinding = {
      generation,
      bindingEpoch: epoch,
      ui: {
        webContents: ui.webContents,
        mainFrame: ui.mainFrame,
        docEpoch: ui.docEpoch,
        docNonce: ui.docNonce,
        accepted: false
      },
      sdk: {
        webContents: sdk.webContents,
        mainFrame: sdk.mainFrame,
        docEpoch: sdk.docEpoch,
        docNonce: sdk.docNonce,
        hostRef: liveHuman.ref,
        accepted: false
      },
      active: false
    }

    this.binding = nextBinding
    this.telemetry.mints += 1

    // Transfer port1 to human SDK first.
    let sdkTransferred = false

    try {
      if (!this.bindingLive(nextBinding)) {
        throw new Error('sdk_frame_changed')
      }

      sdk.webContents.postMessage(channel.sdkDisplayPort, sdkEnvelope, [port1])
      sdkTransferred = true
    } catch {
      safeClosePort(port1)
      safeClosePort(port2)
      this.binding = null
      this.telemetry.partialFailures += 1
      this.handleMintFailure('sdk_transfer_failed')

      return false
    }

    // Transfer port2 to UI second; on partial failure close port2, revoke SDK, and restart handshake.
    try {
      if (!this.bindingLive(nextBinding)) {
        throw new Error('ui_frame_changed')
      }

      ui.webContents.postMessage(channel.uiDisplayPort, uiEnvelope, [port2])
    } catch {
      safeClosePort(port2)
      this.telemetry.partialFailures += 1

      if (sdkTransferred) {
        void this.revoke('partial_transfer_ui_failed', { detachedRoles: ['ui'], rearmSurviving: true }).then(() => {
          this.handleMintFailure('partial_transfer_ui_failed')
        })
      }

      return false
    }

    nextBinding.handshakeTimer = setTimeout(() => {
      if (this.binding === nextBinding && !nextBinding.active) {
        this.telemetry.handshakeTimeouts += 1
        void this.revoke('handshake_timeout', { rearmSurviving: true }).then(() => {
          this.handleMintFailure('handshake_timeout')
        })
      }
    }, this.handshakeTimeoutMs)
    nextBinding.handshakeTimer.unref?.()

    return true
  }

  /**
   * Synchronous revocation & teardown barrier (§3.3).
   *
   * Synchronously invalidates the active binding, advances `bindingEpoch`, notifies main's
   * invalidation hook, and sends targeted revoke IPC ONLY to still-live old bound frames
   * BEFORE the first `await`. Returns a bounded promise that settles once both old endpoints
   * acknowledge teardown or are confirmed destroyed.
   */
  revoke(
    reason: string,
    options: { detachedRoles?: readonly MatrixDisplayPortRole[]; rearmSurviving?: boolean } = {}
  ): Promise<void> {
    const previous = this.binding
    this.bindingEpoch += 1

    if (!previous) {
      if (this.teardown && !options.rearmSurviving) {this.teardown.rearm = false}
      this.options.onPairInvalidated(null, reason)

      return this.teardownBarrier()
    }

    clearTimeout(previous.handshakeTimer)
    previous.handshakeTimer = undefined
    this.binding = null
    this.telemetry.revocations += 1

    // Invalidate synchronously before any await or IPC callback!
    this.options.onPairInvalidated(previous.generation, reason)

    const detached = new Set<MatrixDisplayPortRole>(options.detachedRoles ?? [])
    const uiAlive =
      !detached.has('ui') && isLiveMainFrame(previous.ui.webContents, previous.ui.mainFrame, MATRIX_UI_URL)
    const sdkAlive =
      !detached.has('sdk') && isLiveMainFrame(previous.sdk.webContents, previous.sdk.mainFrame, MATRIX_SDK_URL)

    // Invalidate readiness on endpoints bound to this revoked pair; surviving peers will re-arm
    // fresh challenges once teardown completes.
    if (this.uiEndpoint?.mainFrame === previous.ui.mainFrame) {
      this.uiEndpoint.ready = false
      this.uiEndpoint.revoked = true
    }

    if (this.sdkEndpoint?.mainFrame === previous.sdk.mainFrame) {
      this.sdkEndpoint.ready = false
      this.sdkEndpoint.revoked = true
    }

    // Complete any earlier superseded teardown cleanly.
    if (this.teardown) {
      this.finishTeardown(this.teardown)
    }

    let resolveBarrier!: () => void
    const promise = new Promise<void>(resolve => {
      resolveBarrier = resolve
    })

    const pending: PendingTeardown = {
      rearm: Boolean(options.rearmSurviving),
      generation: previous.generation,
      reason,
      uiPending: uiAlive,
      sdkPending: sdkAlive,
      uiContents: uiAlive ? previous.ui.webContents : undefined,
      uiFrame: uiAlive ? previous.ui.mainFrame : undefined,
      sdkContents: sdkAlive ? previous.sdk.webContents : undefined,
      sdkFrame: sdkAlive ? previous.sdk.mainFrame : undefined,
      sdkHostRef: previous.sdk.hostRef,
      resolve: resolveBarrier,
      promise
    }

    this.teardown = pending

    if (uiAlive) {
      this.sendRevoke(previous.ui.webContents, {
        version: 1,
        role: 'ui',
        generation: previous.generation,
        reason
      })
    }

    if (sdkAlive) {
      this.sendRevoke(previous.sdk.webContents, {
        version: 1,
        role: 'sdk',
        generation: previous.generation,
        reason
      })
    }

    if (!pending.uiPending && !pending.sdkPending) {
      this.finishTeardown(pending, pending.rearm)

      return pending.promise
    }

    pending.timer = setTimeout(() => {
      if (this.teardown !== pending) {
        return
      }

      this.telemetry.teardownTimeouts += 1
      this.options.log?.(`[Matrix] display port teardown timeout reason=${reason} ui=${pending.uiPending} sdk=${pending.sdkPending}`)

      if (pending.sdkPending && pending.sdkContents && !pending.sdkContents.isDestroyed()) {
        this.options.onUnresponsivePeer?.('sdk', pending.sdkContents, pending.sdkHostRef)
      }

      if (pending.uiPending && pending.uiContents && !pending.uiContents.isDestroyed()) {
        this.options.onUnresponsivePeer?.('ui', pending.uiContents)
      }

      // Requesting termination isn't evidence that an old document has stopped.
      // documentLost also handles the asynchronous render-process-gone case.
      if (pending.sdkPending && isCrashedContents(pending.sdkContents)) { this.markSideDetached(pending, 'sdk') }
      if (pending.uiPending && isCrashedContents(pending.uiContents)) { this.markSideDetached(pending, 'ui') }
    }, this.teardownTimeoutMs)
    pending.timer.unref?.()

    return pending.promise
  }

  /** Re-issues fresh challenges to any live surviving document(s) so a replacement pair can mint. */
  rearmSurvivingDocuments(): void {
    this.rearmPeerIfSurviving('ui')
    this.rearmPeerIfSurviving('sdk')
  }

  private rearmPeerIfSurviving(role: MatrixDisplayPortRole): void {
    if (this.navigatingRoles.has(role)) {
      return
    }

    if (role === 'ui') {
      const liveUi = this.options.currentUiContents()

      if (liveUi && !isCrashedContents(liveUi) && liveUi.mainFrame?.url === MATRIX_UI_URL) {
        const endpoint: DisplayPortEndpointState = {
          role: 'ui',
          webContents: liveUi,
          mainFrame: liveUi.mainFrame,
          url: MATRIX_UI_URL,
          docEpoch: ++this.docEpoch,
          challengeId: randomUUID(),
          docNonce: randomBytes(16).toString('hex'),
          ready: false
        }
        this.uiEndpoint = endpoint
        this.sendChallenge(endpoint, {
          version: 1,
          role: 'ui',
          challengeId: endpoint.challengeId,
          docNonce: endpoint.docNonce
        })
      }

      return
    }

    const liveHuman = this.options.currentHumanHost()

    if (
      liveHuman &&
      !isCrashedContents(liveHuman.webContents) &&
      liveHuman.webContents.mainFrame?.url === MATRIX_SDK_URL
    ) {
      const endpoint: DisplayPortEndpointState = {
        role: 'sdk',
        webContents: liveHuman.webContents,
        mainFrame: liveHuman.webContents.mainFrame,
        url: MATRIX_SDK_URL,
        docEpoch: ++this.docEpoch,
        challengeId: randomUUID(),
        docNonce: randomBytes(16).toString('hex'),
        ready: false,
        hostRef: liveHuman.ref
      }
      this.sdkEndpoint = endpoint
      this.sendChallenge(endpoint, {
        version: 1,
        role: 'sdk',
        challengeId: endpoint.challengeId,
        docNonce: endpoint.docNonce
      })
    }
  }

  private handleMintFailure(reason: string): void {
    this.consecutiveFailures += 1

    if (this.consecutiveFailures >= this.maxConsecutiveFailures) {
      this.exhausted = true
      this.options.onRecoveryExhausted?.(reason)

      return
    }

    this.rearmSurvivingDocuments()
  }

  private validateLiveCaller(
    role: MatrixDisplayPortRole,
    event: Parameters<typeof requireMatrixCaller>[0],
    hostRef?: object
  ): { webContents: WebContents; mainFrame: WebContents['mainFrame']; hostRef?: object } | null {
    if (role === 'ui') {
      const uiContents = this.options.currentUiContents()

      if (!uiContents || uiContents.isDestroyed()) {
        return null
      }

      try {
        requireMatrixCaller(event, uiContents, MATRIX_UI_URL)
      } catch {
        return null
      }

      return { webContents: uiContents, mainFrame: uiContents.mainFrame }
    }

    const human = this.options.currentHumanHost()

    if (!human || human.webContents.isDestroyed()) {
      return null
    }

    if (hostRef !== undefined && human.ref !== hostRef) {
      return null
    }

    try {
      requireMatrixCaller(event, human.webContents, MATRIX_SDK_URL)
    } catch {
      return null
    }

    return { webContents: human.webContents, mainFrame: human.webContents.mainFrame, hostRef: human.ref }
  }

  private sendChallenge(endpoint: DisplayPortEndpointState, challenge: MatrixDisplayChallenge): void {
    if (isCrashedContents(endpoint.webContents)) {
      return
    }

    try {
      const targetChannel = endpoint.role === 'ui' ? channel.uiDisplayChallenge : channel.sdkDisplayChallenge
      endpoint.webContents.send(targetChannel, challenge)
    } catch {
      // Document may be unloading.
    }
  }

  private sendRevoke(webContents: WebContents, revoke: MatrixDisplayRevoke): void {
    if (isCrashedContents(webContents)) {
      return
    }

    try {
      const targetChannel = revoke.role === 'ui' ? channel.uiDisplayRevoke : channel.sdkDisplayRevoke
      webContents.send(targetChannel, revoke)
    } catch {
      // Document may be unloading.
    }
  }

  private markFrameGoneIfTeardown(
    role: MatrixDisplayPortRole,
    webContents: WebContents,
    newFrame: WebContents['mainFrame']
  ): void {
    const pending = this.teardown

    if (!pending) {
      return
    }

    if (role === 'ui' && pending.uiPending && (isCrashedContents(pending.uiContents) || (pending.uiContents === webContents && pending.uiFrame !== newFrame))) {
      this.markSideDetached(pending, 'ui')
    } else if (role === 'sdk' && pending.sdkPending && (isCrashedContents(pending.sdkContents) || (pending.sdkContents === webContents && pending.sdkFrame !== newFrame))) {
      this.markSideDetached(pending, 'sdk')
    }
  }

  private markSideDetached(pending: PendingTeardown, role: MatrixDisplayPortRole): void {
    if (this.teardown !== pending) {
      return
    }

    if (role === 'ui') {
      pending.uiPending = false
    } else {
      pending.sdkPending = false
    }

    if (!pending.uiPending && !pending.sdkPending) {
      this.finishTeardown(pending, pending.rearm)
    }
  }

  private finishTeardown(pending: PendingTeardown, rearmSurviving = false): void {
    clearTimeout(pending.timer)
    pending.timer = undefined

    if (this.teardown === pending) {
      this.teardown = null
    }

    pending.resolve()

    if (rearmSurviving && !this.binding && !this.exhausted) {
      queueMicrotask(() => {
        if (!this.binding && !this.teardown && !this.exhausted) {
          this.rearmSurvivingDocuments()
        }
      })
    }
  }
}
