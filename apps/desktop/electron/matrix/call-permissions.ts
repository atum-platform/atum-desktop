/**
 * MatrixRTC Phase 1 `D4`: the desktop window policy for human calls (plan Rev 3 §3.8, §3.9).
 *
 * - CSP: the UI window keeps `connect-src 'none'` unless calls are on for this session, and then
 *   lists only the compiled SFU origins. The SDK window's CSP never changes.
 * - Permissions: camera and microphone for a call go only to the UI window's main frame, only
 *   while a call the person started or accepted is active. The UI main frame has one media purpose
 *   at a time (`none`, `assistant` or `call`); the consent-gated assistant microphone rule
 *   (`matrixVoiceFramePermission`) is kept verbatim for `assistant` and never consulted for `call`.
 * - Admission: a call begins only when both windows' main documents have loaded, the UI committed
 *   the CSP calls need, and no hold (hidden, signing out, quitting) is in force.
 * - Key channel: main creates one `MessageChannelMain` per active call and hands one end to the
 *   SDK window and the other to the UI window. Main never listens on, reads or logs either port.
 * - Power: one `prevent-display-sleep` blocker, held only while a call is active.
 */
import type { KeepAwake } from '../power-save'

import { matrixVoiceFramePermission } from './voice-binding'

/** IPC between the two Matrix windows and main. Preload wiring lands with D1 and D3. */
export const MATRIX_CALL_WINDOW_IPC = Object.freeze({
  /** Human SDK window → main: whether this session is eligible for calls (boolean). */
  policy: 'matrix-call:policy',
  /** Human SDK window → main: the SFU URL the homeserver gave for the call. Unapproved disables calls. */
  transport: 'matrix-call:transport',
  /** UI window → main: the person started or accepted a call in this room. */
  begin: 'matrix-call:begin',
  /** UI or human SDK window → main: the call ended. */
  end: 'matrix-call:end',
  /** Main → SDK and UI windows: this window's end of the call's key channel, `{ roomId }`. */
  keyPort: 'matrix-call:key-port',
  /** Main → SDK and UI windows: main ended the call, `{ roomId, reason }`. Close the key port. */
  ended: 'matrix-call:ended'
})

/**
 * Production SFU origins, exact `wss://` origins only, never a wildcard such as `*.livekit.cloud`.
 * Empty until O1 names the LiveKit project host; with no approved origin, calls stay off.
 */
export const RTC_PRODUCTION_SFU_ORIGINS: readonly string[] = Object.freeze([])
/** The local `livekit-server --dev` used by development and proof builds only. */
export const RTC_DEV_SFU_ORIGINS: readonly string[] = Object.freeze(['ws://127.0.0.1:7880'])

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]'])

/**
 * The build-time proof marker: `build-matrix-candidate.mjs` writes it beside `matrix-main.mjs` only
 * when built with `ATUM_RTC_PROOF_BUILD=1`. The release builder excludes it and the ship-artifact
 * audit refuses any artifact that contains it.
 */
export const RTC_PROOF_BUILD_MARKER = 'matrix-rtc-proof-build.json'

/**
 * Development (unpackaged) builds; or a packaged build carrying the build-time proof marker, started
 * with `ATUM_RTC_PROOF=1`, talking to a loopback homeserver. A release package never qualifies.
 */
export function rtcDevOrProofBuild(input: {
  isPackaged: boolean
  proofMarker: boolean
  proofFlag: string | undefined
  server: string
}) {
  if (!input.isPackaged) {
    return true
  }

  try {
    return input.proofMarker && input.proofFlag === '1' && LOOPBACK_HOSTS.has(new URL(input.server).hostname)
  } catch {
    return false
  }
}

export function compiledSfuOrigins(devOrProof: boolean): readonly string[] {
  return devOrProof ? [...RTC_PRODUCTION_SFU_ORIGINS, ...RTC_DEV_SFU_ORIGINS] : RTC_PRODUCTION_SFU_ORIGINS
}

/** The approved origin of an SFU URL, by exact origin match, or undefined. */
export function approvedSfuOrigin(url: unknown, allowlist: readonly string[]): string | undefined {
  if (typeof url !== 'string' || url.length > 2048) {
    return undefined
  }

  try {
    const parsed = new URL(url)

    return !parsed.username && !parsed.password && allowlist.includes(parsed.origin) ? parsed.origin : undefined
  } catch {
    return undefined
  }
}

/** CSP sources for an allowlist: each SFU's websocket origin and its HTTP(S) twin (`/rtc/validate`). */
export function sfuConnectSources(allowlist: readonly string[]): readonly string[] {
  return allowlist.flatMap(origin => [origin, origin.replace(/^ws(s?):/u, 'http$1:')])
}

/** The CSP every `atum-matrix://` response carries. Only the UI window's `connect-src` varies. */
export function matrixWindowCsp(host: 'ui' | 'sdk', serverOrigin: string, callSources: readonly string[] = []) {
  const connect = host === 'sdk' ? `'self' ${serverOrigin}` : callSources.length > 0 ? callSources.join(' ') : "'none'"

  return `default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: atum-look:; font-src 'self' data:; media-src ${host === 'ui' ? 'data: blob:' : "'none'"}; connect-src ${connect}; worker-src 'self' blob:; base-uri 'none'; form-action 'none'; frame-src 'none'`
}

type PermissionDetails = { isMainFrame?: boolean; requestingUrl?: string; mediaTypes?: unknown; mediaType?: unknown }

/** Camera and microphone for an active call, UI main frame only. */
export function callFramePermission(input: {
  trustedContents: boolean
  callActive: boolean
  permission: string
  uiUrl: string
  details: PermissionDetails
}) {
  const { details } = input

  if (
    !input.trustedContents ||
    !input.callActive ||
    input.permission !== 'media' ||
    details.isMainFrame !== true ||
    details.requestingUrl !== input.uiUrl
  ) {
    return false
  }

  const types =
    Array.isArray(details.mediaTypes) && details.mediaTypes.length > 0 ? details.mediaTypes : [details.mediaType]

  return types.every(type => type === 'audio' || type === 'video')
}

/**
 * The one purpose the UI main frame may capture for. Electron cannot tell an assistant request from
 * a call request (same frame, same details), so the two are never live together: an active call
 * wins, and main refuses assistant consent during a call and clears it when a call begins.
 */
export type MatrixMediaPurpose = 'none' | 'assistant' | 'call'

export function matrixMediaPurpose(input: { callActive: boolean; assistantConsent: boolean }): MatrixMediaPurpose {
  return input.callActive ? 'call' : input.assistantConsent ? 'assistant' : 'none'
}

/** What `lockWindow` grants: only the active purpose's own rule, unchanged for the assistant. */
export function matrixWindowMediaPermission(input: {
  trustedContents: boolean
  purpose: MatrixMediaPurpose
  permission: string
  uiUrl: string
  details: PermissionDetails
}) {
  const { purpose, ...shared } = input

  if (purpose === 'assistant') {
    return matrixVoiceFramePermission({ ...shared, currentConsent: true })
  }

  return purpose === 'call' && callFramePermission({ ...shared, callActive: true })
}

export interface MatrixMediaSession {
  setPermissionRequestHandler(
    handler: (
      contents: unknown,
      permission: string,
      callback: (granted: boolean) => void,
      details: PermissionDetails
    ) => void
  ): void
  setPermissionCheckHandler(
    handler: (contents: unknown, permission: string, origin: string, details: PermissionDetails) => boolean
  ): void
}

/** Installs both Electron permission handlers on one window's session; both ask the same question. */
export function bindMatrixMediaPermissions(
  session: MatrixMediaSession,
  input: { uiUrl: string; trusted(contents: unknown): boolean; purpose(): MatrixMediaPurpose }
) {
  const allowed = (contents: unknown, permission: string, details: PermissionDetails) =>
    matrixWindowMediaPermission({
      trustedContents: input.trusted(contents),
      purpose: input.purpose(),
      permission,
      uiUrl: input.uiUrl,
      details
    })

  session.setPermissionRequestHandler((contents, permission, callback, details) =>
    callback(allowed(contents, permission, details))
  )
  session.setPermissionCheckHandler((contents, permission, _origin, details) => allowed(contents, permission, details))
}

export interface CallKeyPort {
  close(): void
}

export interface CallWindowContents {
  isDestroyed(): boolean
  postMessage(channel: string, message: unknown, transfer?: CallKeyPort[]): void
}

export interface CallWindowPolicyDeps {
  allowlist: readonly string[]
  /** `createKeepAwake(powerSaveBlocker, 'prevent-display-sleep')`: idempotent, one blocker. */
  keepAwake: KeepAwake
  createChannel(): { port1: CallKeyPort; port2: CallKeyPort }
  sdk(): CallWindowContents | undefined
  ui(): CallWindowContents | undefined
  /** An assistant microphone consent is in flight or its capture is held (`AssistantMicGate`). */
  assistantMicBusy?(): boolean
  log?(line: string): void
}

/** Why `start` admitted or refused a call; the UI window shows the refusal. */
export type CallAdmission =
  'started' | 'calls_off' | 'held' | 'invalid_room' | 'assistant_mic_active' | 'not_ready' | 'relay_failed'

/**
 * Assistant microphone sessions as main sees them: consent requests in flight, and captures main
 * granted that the renderer has not released, per room. A held capture counts whether or not its
 * consent still authorizes new access, because its tracks may still be live. A missed release is
 * bounded by `maxMs` (the longest assistant recording) and by `reset` (UI reload, crash, close, or
 * sign-out).
 */
export class AssistantMicGate {
  #epoch = 0
  #pending = 0
  readonly #held: { roomId: string; until: number }[] = []

  constructor(
    private readonly maxMs: number,
    private readonly now: () => number = Date.now
  ) {}

  /** A consent request starts; the returned function ends it exactly once. */
  request() {
    const epoch = this.#epoch
    let done = false
    this.#pending++

    return () => {
      if (!done && epoch === this.#epoch) {
        this.#pending--
      }

      done = true
    }
  }

  granted(roomId: string) {
    this.#held.push({ roomId, until: this.now() + this.maxMs })
  }

  /** The renderer's capture in `roomId` ended: releases one capture held for that room only. */
  release(roomId: unknown) {
    const index = this.#held.findIndex(each => each.roomId === roomId)

    if (index !== -1) {
      this.#held.splice(index, 1)
    }
  }

  /** Whether a capture is still held for `roomId`, within its bound. */
  held(roomId: unknown) {
    return this.#held.some(each => each.roomId === roomId && this.now() < each.until)
  }

  reset() {
    this.#epoch++
    this.#pending = 0
    this.#held.length = 0
  }

  /** A request in flight, or any held capture within its bound. */
  busy() {
    return this.#pending > 0 || this.#held.some(each => this.now() < each.until)
  }
}

/** Conditions that close admission synchronously until they lift. */
export type CallHold = 'hidden' | 'signing_out' | 'quitting'

export type CallEndReason =
  | 'hangup'
  | 'replaced'
  | 'calls_off'
  | 'transport_refused'
  | 'sign_out'
  | 'ui_closed'
  | 'ui_hidden'
  | 'ui_reloaded'
  | 'sdk_closed'
  | 'sdk_reloaded'
  | 'quit'

const HOLD_REASON: Record<CallHold, CallEndReason> = { hidden: 'ui_hidden', signing_out: 'sign_out', quitting: 'quit' }

/** `!opaque:server`, or a room-version-12 `!hash` with no server part. */
const ROOM_ID = /^![^\s]{1,511}$/u

export class MatrixCallWindowPolicy {
  #enabled = false
  #active: { roomId: string; ports: CallKeyPort[]; sdk: CallWindowContents; ui: CallWindowContents } | undefined
  readonly #holds = new Set<CallHold>()
  /** Windows whose current main document has finished loading; cleared when a navigation starts. */
  readonly #ready = new WeakSet<object>()
  /**
   * UI main-document CSP: a navigation generation, the `connect-src` served for the current one
   * (pending until it loads), the latest served (for staleness), and what each window committed.
   */
  #uiNavigation = 0
  #pendingUi: string | undefined
  #servedUi: string | undefined
  readonly #committedUi = new WeakMap<object, string>()

  constructor(private readonly deps: CallWindowPolicyDeps) {}

  enabled() {
    return this.#enabled
  }

  /** Media may be granted only now: calls on and a call the person started or accepted is active. */
  callActive() {
    return this.#enabled && this.#holds.size === 0 && this.#active !== undefined
  }

  activeRoom() {
    return this.#active?.roomId
  }

  /** The UI window's `connect-src` sources right now; empty means `'none'`. */
  uiConnectSources(): readonly string[] {
    return this.#enabled ? sfuConnectSources(this.deps.allowlist) : []
  }

  /** Session eligibility from the SDK window. Calls stay off with no compiled origin. Returns whether it changed. */
  setEnabled(enabled: boolean) {
    const next = enabled && this.deps.allowlist.length > 0
    const changed = next !== this.#enabled

    if (!next) {
      this.end('calls_off')
    }

    this.#enabled = next

    return changed
  }

  /** A homeserver-advertised SFU URL: approved by exact origin, or calls go off for this session. */
  admitTransport(url: unknown) {
    if (this.#enabled && approvedSfuOrigin(url, this.deps.allowlist)) {
      return true
    }

    this.end('transport_refused')
    this.#enabled = false
    this.deps.log?.('[Matrix] call transport refused; calls off for this session')

    return false
  }

  /** Synchronously closes admission and ends any call. Idempotent. */
  hold(reason: CallHold) {
    this.#holds.add(reason)
    this.end(HOLD_REASON[reason])
  }

  releaseHold(reason: CallHold) {
    this.#holds.delete(reason)
  }

  /** The current UI navigation generation; capture it when a UI main-document request starts. */
  uiNavigation() {
    return this.#uiNavigation
  }

  /** A UI main-document response and its `connect-src`. A response from an older navigation is ignored. */
  uiDocumentServed(connect: string, navigation = this.#uiNavigation) {
    if (navigation === this.#uiNavigation) {
      this.#pendingUi = connect
      this.#servedUi = connect
    }
  }

  /** Whether the UI's latest main document carries a `connect-src` other than the one calls need now. */
  uiCspStale() {
    return this.#servedUi !== undefined && this.#servedUi !== this.uiConnectSources().join(' ')
  }

  /** A main-frame navigation or reload is starting: not ready, and any call on it ends now. */
  navigationStarted(contents: object, reason: CallEndReason) {
    if (reason === 'ui_reloaded') {
      this.#uiNavigation++
      this.#pendingUi = undefined
    }

    this.#ready.delete(contents)
    this.release(contents, reason)
  }

  /** A main-frame load failed: nothing it was served may commit, and the window is not ready. */
  navigationFailed(contents: object, reason: CallEndReason) {
    this.navigationStarted(contents, reason)
  }

  /** A window's main document finished loading; the UI window commits this navigation's CSP only. */
  documentLoaded(contents: object, host: 'ui' | 'sdk') {
    if (host === 'ui') {
      if (this.#pendingUi === undefined) {
        return
      }

      this.#committedUi.set(contents, this.#pendingUi)
      this.#pendingUi = undefined
    }

    this.#ready.add(contents)
  }

  begin(roomId: unknown) {
    return this.start(roomId) === 'started'
  }

  /** The person started or accepted a call. Idempotent for the same room; another room replaces it. */
  start(roomId: unknown): CallAdmission {
    if (!this.#enabled) {
      return 'calls_off'
    }

    if (this.#holds.size > 0) {
      return 'held'
    }

    if (typeof roomId !== 'string' || !ROOM_ID.test(roomId)) {
      return 'invalid_room'
    }

    if (this.#active?.roomId === roomId) {
      return 'started'
    }

    // One media purpose: never over an assistant capture, nor one waiting on its consent.
    if (this.deps.assistantMicBusy?.()) {
      return 'assistant_mic_active'
    }

    this.end('replaced')
    const sdk = this.deps.sdk()
    const ui = this.deps.ui()

    if (
      !sdk ||
      !ui ||
      sdk.isDestroyed() ||
      ui.isDestroyed() ||
      !this.#ready.has(sdk) ||
      !this.#ready.has(ui) ||
      this.#committedUi.get(ui) !== this.uiConnectSources().join(' ')
    ) {
      return 'not_ready'
    }

    const { port1, port2 } = this.deps.createChannel()
    this.#active = { roomId, ports: [port1, port2], sdk, ui }
    this.deps.keepAwake.set(true)

    try {
      sdk.postMessage(MATRIX_CALL_WINDOW_IPC.keyPort, { roomId }, [port1])
      ui.postMessage(MATRIX_CALL_WINDOW_IPC.keyPort, { roomId }, [port2])
    } catch {
      this.end('replaced')

      return 'relay_failed'
    }

    return 'started'
  }

  /** A window went away or reloaded: end the call only if it uses that window. */
  release(contents: unknown, reason: CallEndReason) {
    if (this.#active && (this.#active.sdk === contents || this.#active.ui === contents)) {
      this.end(reason)
    }
  }

  /** Idempotent. Revokes the media grant, closes the key channel and releases the blocker. */
  end(reason: CallEndReason) {
    const active = this.#active
    this.#active = undefined
    this.deps.keepAwake.set(false)

    if (!active) {
      return
    }

    for (const port of active.ports) {
      try {
        port.close()
      } catch {
        // A transferred port is closed by its window; nothing is left to release here.
      }
    }

    for (const contents of [active.sdk, active.ui]) {
      if (!contents.isDestroyed()) {
        try {
          contents.postMessage(MATRIX_CALL_WINDOW_IPC.ended, { roomId: active.roomId, reason })
        } catch {
          // The window is going away; its end of the channel goes with it.
        }
      }
    }
  }
}
