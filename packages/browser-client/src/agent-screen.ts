/// <reference path="../../../apps/desktop/src/novnc.d.ts" />
/**
 * The agent's Screen in the browser: watch the agent's cloud browser and take over for a sign-in,
 * code or CAPTCHA (cloud-execution/2.3 owner-screen contract, `/v1/display`).
 *
 * Reused as is, never redefined here:
 * - wire schemas and types: apps/desktop/shared/matrix-agent-screen.ts
 * - the transport seam and noVNC raw channel: apps/desktop/src/matrix/agent-screen/transport.ts
 * - the connection/control reducer (eviction bound included): apps/desktop/src/matrix/agent-screen/connection.ts
 * - the words: apps/desktop/shared/matrix-agent-screen-copy.ts
 *
 * Browser-specific (the thin gap): `createBrowserAgentScreenBridge` is the browser counterpart of
 * desktop's Electron-main bridge (apps/desktop/electron/matrix/agent-screen.ts). A web page has no
 * privileged main process, so it opens the standard WebSocket itself and sends the owner's own
 * Matrix/MAS access token in the first JSON frame, exactly as main does. `AgentScreenController`
 * is a DOM-free port of the desktop pane's effects (apps/desktop/src/matrix/agent-screen/pane.tsx),
 * which is React bound. Tokens and tickets are never logged or rendered.
 */
import type RFB from '@novnc/novnc'

import type { MatrixMessage } from '../../../apps/desktop/shared/matrix'
import {
  agentScreenHandback,
  agentScreenOpen,
  type AgentScreenOpen,
  agentScreenRefusal,
  agentScreenRelease,
  type AgentScreenReply,
  agentScreenRequest,
  type AgentScreenRequest,
  agentScreenStatus,
  type AgentScreenStatus,
  type AgentScreenStreamEvent,
  agentScreenTicket,
  type MatrixAgentScreenBridge
} from '../../../apps/desktop/shared/matrix-agent-screen'
import { matrixAgentScreenText } from '../../../apps/desktop/shared/matrix-agent-screen-copy'
import {
  AGENT_SCREEN_INITIAL,
  agentScreenInputEnabled,
  agentScreenPhase,
  type AgentScreenEvent,
  type AgentScreenProblem,
  agentScreenReduce,
  type AgentScreenState
} from '../../../apps/desktop/src/matrix/agent-screen/connection'
import {
  type AgentScreenBinding,
  type AgentScreenChannel,
  type AgentScreenControl,
  AgentScreenError,
  type AgentScreenTransport,
  createAgentScreenTransport
} from '../../../apps/desktop/src/matrix/agent-screen/transport'

export { AgentScreenError, createAgentScreenTransport }
export type { AgentScreenBinding, AgentScreenTransport }

/** Same bounds as desktop main (electron/matrix/agent-screen.ts). */
const FRAME_LIMIT = 256 * 1024
const BUFFER_LIMIT = 8 * FRAME_LIMIT
const DEADLINE_MS = 27_000
const MAX_STREAMS = 4
/** The hub shares ten upgrades per minute per IP (apps/desktop/src/matrix/agent-screen/use-status.ts). */
export const AGENT_SCREEN_POLL_MS = 12_000
const MAX_POLL_MS = 60_000
/** The native RFB filter closes the socket on a ClientCutText over this (pane.tsx). */
const MAX_PASTE_CUT_TEXT = 256 * 1024
const UNAVAILABLE = { error: 'unavailable' } as const
const FORBIDDEN = { error: 'forbidden' } as const
const INVALID = { error: 'invalid_request' } as const

export const copy = matrixAgentScreenText('en')

/** The signed-in owner, read fresh for every socket. `undefined` refuses the operation. */
export interface AgentScreenOwner {
  ownerPrincipal: string
  userId: string
  deviceId: string
  accessToken: string
}

export interface BrowserAgentScreenOptions {
  /** Normalized `wss://…/v1/display` (configuration.ts). */
  url: string
  owner(): AgentScreenOwner | undefined
  /** Sends the visible continuation once the controller confirms a handback. */
  continue(input: AgentScreenRequest, transactionId: string): Promise<void>
  dial?: (url: string) => WebSocket
  deadlineMs?: number
}

export type BrowserAgentScreenBridge = MatrixAgentScreenBridge & {
  /** Closes every control and stream socket and refuses later calls (sign-out, page hide). */
  close(): void
}

interface Stream {
  socket: WebSocket
  close(clean: boolean): void
}

interface Grant {
  viewer: AgentScreenOpen['viewer']
  status: AgentScreenStatus
}

const holdsControl = ({ viewer, status }: Grant) => viewer.mode === 'control' && status.viewerHasControl && status.holder === 'human'

/** The browser's `/v1/display` client, matching desktop main's wire and checks exactly. */
export function createBrowserAgentScreenBridge(options: BrowserAgentScreenOptions): BrowserAgentScreenBridge {
  const dial = options.dial ?? (url => new WebSocket(url))
  const deadline = options.deadlineMs ?? DEADLINE_MS
  const grants = new Map<string, Grant>()
  const streams = new Map<string, Stream>()
  const listeners = new Map<string, (event: AgentScreenStreamEvent) => void>()
  const pending = new Map<WebSocket, () => void>()
  const active = new Set<string>()
  let closed = false

  // `abortable: false` keeps a call alive through `close()`: a control acquisition whose result must
  // be released, and the release itself. Both stay bounded by the deadline.
  const rpc = (owner: AgentScreenOwner, request: AgentScreenRequest['request'], abortable = true) => new Promise<AgentScreenReply>(resolve => {
    const socket = dial(options.url)
    if (abortable) pending.set(socket, () => finish(FORBIDDEN))
    let settled = false
    const finish = (reply: AgentScreenReply) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      pending.delete(socket)
      resolve(reply)
      socket.close()
    }
    const timer = setTimeout(() => finish(UNAVAILABLE), deadline)
    socket.addEventListener('open', () => {
      if (settled) return
      socket.send(JSON.stringify({ ...request, ownerPrincipal: owner.ownerPrincipal, accessToken: owner.accessToken }))
    }, { once: true })
    socket.addEventListener('message', event => {
      try {
        if (typeof event.data !== 'string' || event.data.length > 8192) return finish(UNAVAILABLE)
        const value: unknown = JSON.parse(event.data)
        const refusal = agentScreenRefusal.safeParse(value)
        const schema = request.op === 'status' ? agentScreenStatus : request.op === 'open' ? agentScreenOpen :
          request.op === 'handback' ? agentScreenHandback : agentScreenRelease
        finish(refusal.success ? refusal.data : schema.parse(value))
      } catch {
        finish(UNAVAILABLE)
      }
    }, { once: true })
    socket.addEventListener('close', event => finish(event.code === 4401 ? FORBIDDEN : UNAVAILABLE), { once: true })
    socket.addEventListener('error', () => finish(UNAVAILABLE), { once: true })
  })

  const emit = (id: string, event: AgentScreenStreamEvent) => listeners.get(id)?.(event)

  /**
   * Best-effort, revision-checked release of a human lease no native stream will hand back: the
   * page left between a control grant and its stream's redemption (agent switch, Close, sign-out,
   * page hide). Fire and forget: bounded by the deadline, never throws, never logs, and a stale
   * revision is simply refused by the controller.
   */
  const releaseLease = (owner: AgentScreenOwner | undefined, { viewer, status }: Grant) => {
    if (!owner) return
    void rpc(owner, { op: 'release', agentPrincipal: viewer.binding.agentPrincipal, sessionId: viewer.sessionId,
      expectedControlRevision: status.controlRevision }, false)
  }

  return {
    async request(raw) {
      const parsed = agentScreenRequest.safeParse(raw)
      if (!parsed.success) return INVALID
      if (closed) return FORBIDDEN
      const input = parsed.data
      const { request } = input
      // The controller accepts one outstanding operation per agent. The caller retries a busy call.
      if (active.has(request.agentPrincipal)) return UNAVAILABLE
      active.add(request.agentPrincipal)
      try {
        const owner = options.owner()
        if (!owner) return FORBIDDEN
        const acquiring = request.op === 'open' && request.mode === 'control'
        const result = await rpc(owner, request, !acquiring)
        if (closed) {
          // The page left while the acquisition was in flight: hand the lease straight back.
          if (acquiring && 'viewer' in result && result.viewer.binding.agentPrincipal === request.agentPrincipal &&
              holdsControl(result)) releaseLease(owner, result)
          return FORBIDDEN
        }
        if ('viewer' in result) {
          const { viewer, status } = result
          if (request.op !== 'open' || viewer.mode !== request.mode ||
              (request.sessionId && viewer.sessionId !== request.sessionId) ||
              viewer.binding.ownerUserId !== owner.userId || viewer.binding.agentPrincipal !== request.agentPrincipal ||
              viewer.viewerDeviceId !== owner.deviceId || viewer.expiresAt <= Date.now() ||
              (viewer.mode === 'control' && (!status.viewerHasControl || status.holder !== 'human'))) return FORBIDDEN
          for (const [ticket, grant] of grants) {
            if (grant.viewer.expiresAt <= Date.now() || grant.viewer.sessionId === viewer.sessionId) grants.delete(ticket)
          }
          if (grants.size >= MAX_STREAMS) return UNAVAILABLE
          grants.set(viewer.ticket, { viewer, status })
        }
        if ('continuation' in result) {
          if (request.op !== 'handback' || !result.released || result.status.holder !== 'agent' ||
              result.status.viewerHasControl || result.status.controlRevision !== request.expectedControlRevision + 1 ||
              result.continuation.roomId !== input.roomId || result.continuation.askEventId !== request.askEventId) return FORBIDDEN
          await options.continue(input, result.continuation.transactionId)
          if (closed) return FORBIDDEN
        }
        return result
      } catch {
        return UNAVAILABLE
      } finally {
        active.delete(request.agentPrincipal)
      }
    },

    async connect(ticket, id) {
      if (closed || !agentScreenTicket.safeParse(ticket).success || !/^[0-9a-f-]{36}$/u.test(id) ||
          streams.has(id) || streams.size >= MAX_STREAMS) return false
      const grant = grants.get(ticket)
      const owner = options.owner()
      if (!grant || !owner || grant.viewer.expiresAt <= Date.now() || owner.userId !== grant.viewer.binding.ownerUserId ||
          owner.deviceId !== grant.viewer.viewerDeviceId) return false
      grants.delete(ticket)
      const socket = dial(options.url)
      socket.binaryType = 'arraybuffer'
      let ended = false
      let redeemed = false
      const close = (clean: boolean) => {
        if (ended) return
        ended = true
        streams.delete(id)
        clearTimeout(timer)
        socket.close(clean ? 1000 : 4001)
        // A redeemed control stream hands back with its clean close. One that never redeemed its
        // ticket cannot, so release the lease it was granted.
        if (!redeemed && holdsControl(grant)) releaseLease(options.owner() ?? owner, grant)
      }
      const fail = (code: number) => {
        if (ended) return
        emit(id, { kind: 'close', code, clean: false })
        close(false)
      }
      const timer = setTimeout(() => fail(4408), deadline)
      let sequence = 0
      socket.addEventListener('open', () => {
        if (ended) return
        socket.send(JSON.stringify({ op: 'redeem', accessToken: owner.accessToken, ticket }))
        redeemed = true
        emit(id, { kind: 'open' })
      }, { once: true })
      socket.addEventListener('message', event => {
        if (ended) return
        const bytes: unknown = event.data
        if (!(bytes instanceof ArrayBuffer) || bytes.byteLength > FRAME_LIMIT) return fail(1013)
        clearTimeout(timer)
        emit(id, { kind: 'frame', bytes, sequence: ++sequence })
      })
      socket.addEventListener('close', event => {
        if (ended) return
        emit(id, { kind: 'close', code: event.code, clean: event.wasClean && event.code === 1000 })
        close(false)
      }, { once: true })
      socket.addEventListener('error', () => fail(1006), { once: true })
      streams.set(id, { socket, close })
      return true
    },

    send(id, bytes) {
      const stream = streams.get(id)
      if (!stream || stream.socket.readyState !== WebSocket.OPEN || !(bytes instanceof ArrayBuffer) ||
          !bytes.byteLength || bytes.byteLength > FRAME_LIMIT) return
      if (stream.socket.bufferedAmount + bytes.byteLength > BUFFER_LIMIT) {
        emit(id, { kind: 'close', code: 1013, clean: false })
        stream.close(false)
        return
      }
      stream.socket.send(bytes)
    },
    // Frames are delivered to noVNC synchronously in this page; there is no cross-process queue.
    acknowledge() {},
    disconnect(id, clean) { streams.get(id)?.close(clean) },
    subscribe(id, listener) {
      listeners.set(id, listener)
      return () => { if (listeners.get(id) === listener) listeners.delete(id) }
    },
    close() {
      if (closed) return
      closed = true
      const owner = options.owner()
      // Control granted but never dialed: nothing else will hand it back.
      for (const grant of grants.values()) if (grant.viewer.expiresAt > Date.now() && holdsControl(grant)) releaseLease(owner, grant)
      grants.clear()
      for (const abort of [...pending.values()]) abort()
      pending.clear()
      // Closing the page hands back with a clean close, as desktop does on tab close.
      for (const stream of [...streams.values()]) stream.close(true)
      listeners.clear()
    }
  }
}

/**
 * The controller verifies the event in the bound room. Use a visible agent message or waiting line
 * from the current exchange; a missing ask still permits Hand back. Same rule as desktop's
 * `agentScreenAskEvent` (apps/desktop/src/matrix/agent-screen/use-status.ts, a React module).
 */
export function agentScreenAskEvent(messages: readonly MatrixMessage[], agentId: string): string | undefined {
  for (let i = messages.length - 1; i >= 0; i--) {
    const message = messages[i]!
    if (message.redacted || message.decryptionFailed || message.pending || message.failed) continue
    if (message.own) return undefined
    if (message.sender === agentId && /^\$[^\s]{1,511}$/u.test(message.id) &&
        (message.progress ? message.progress.phase === 'waiting' : !message.notice)) return message.id
  }
}

/** The page roster (`domain.request('agents')`): one unique row for this principal, as desktop's
 * cloud handoff reads it (apps/desktop/src/matrix/cloud-handoff-owner.ts `rosterUser`). */
export function agentRosterEntry(value: unknown, principal: string): { userId: string; name?: string } | undefined {
  const root = value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>).agents : value
  if (!Array.isArray(root) || root.length > 64) return undefined
  const matches = root.flatMap(item => {
    if (!item || typeof item !== 'object') return []
    const row = item as Record<string, unknown>
    const listed = row.principal ?? row.agentPrincipal
    const user = row.matrixUser ?? row.agentMatrixUser
    if ((row.principal !== undefined && row.agentPrincipal !== undefined && row.principal !== row.agentPrincipal) ||
        (row.matrixUser !== undefined && row.agentMatrixUser !== undefined && row.matrixUser !== row.agentMatrixUser)) return []
    if (listed !== principal || typeof user !== 'string' || !/^@[!-9;-~]+:[!-~]+$/u.test(user)) return []
    const name = [row.displayName, row.name].find((v): v is string => typeof v === 'string' && !!v.trim() && v.length <= 128)
    return [{ userId: user, ...(name ? { name: name.trim() } : {}) }]
  })
  return matches.length === 1 ? matches[0] : undefined
}

export type RfbConstructor = typeof RFB

function problemOf(error: unknown): AgentScreenProblem {
  if (error instanceof AgentScreenError) {
    return error.reason === 'forbidden' ? 'owner_only' : error.reason === 'unavailable' ? 'unavailable' : 'stream_lost'
  }
  return 'stream_lost'
}

/** Extra web copy (desktop's pane opens from the chat's Watch and has no Close/checking step of its own). */
export const webCopy = {
  title: 'Screen',
  checking: "Checking your agent's screen…",
  watch: 'Watch',
  close: 'Close',
  available: (name: string) => `${name}'s browser is running. Watch it here; you can take over to sign in or type a code.`,
  staleRevision: 'Control changed before your request arrived. The screen is up to date now; try again.',
  askRefused: 'That request has moved on. You can still hand back.',
  continueFailed: "Handing back didn't finish. Try again; your follow-up message is sent only once.",
  keyboardHint: 'Keys go to the cloud browser. Press Shift+Esc to leave the screen.',
  canvas: (name: string) => `${name}'s cloud browser`,
  noRoom: "Open your agent's private chat on this device to use its screen."
}

export interface AgentScreenAction { shown: boolean; disabled: boolean }
export interface AgentScreenView {
  kind: 'checking' | 'problem' | 'idle' | 'available' | 'live'
  phase: ReturnType<typeof agentScreenPhase>
  message: string
  chip: string
  line: string
  notice: string
  overlay: 'none' | 'connecting' | 'error'
  overlayText: string
  inControl: boolean
  watch: AgentScreenAction
  takeOver: AgentScreenAction
  handBack: AgentScreenAction & { label: string }
  force: AgentScreenAction
  reconnect: AgentScreenAction
  close: AgentScreenAction
}

export interface AgentScreenControllerOptions {
  transport: AgentScreenTransport
  binding: AgentScreenBinding
  name: string
  loadRfb: () => Promise<RfbConstructor>
  /** The element noVNC paints into. */
  host: () => HTMLElement | null
  askEventId: () => string | undefined
  changed: () => void
  pollMs?: number
  /** How long noVNC may take to reach RFB `connect` after dialing. Defaults to the bridge deadline. */
  setupMs?: number
}

const hidden: AgentScreenAction = { shown: false, disabled: true }

function baseView(phase: AgentScreenView['phase'], inControl: boolean, notice: string) {
  return { phase, chip: '', line: '', notice, overlay: 'none' as const, overlayText: '', inControl, message: '',
    watch: hidden, takeOver: hidden, handBack: { ...hidden, label: copy.handBack }, force: hidden, reconnect: hidden, close: hidden }
}

/** A view with no controller yet (resolving the agent's room) or none possible. */
export function staticAgentScreenView(kind: 'checking' | 'problem', message: string): AgentScreenView {
  return { ...baseView('watch', false, ''), kind, message }
}

/** DOM-free port of desktop's Screen pane effects over the shared reducer. */
export class AgentScreenController {
  state: AgentScreenState = AGENT_SCREEN_INITIAL
  /** The owner asked to see the stream (Watch); it re-attaches by itself only while set. */
  viewing = false
  private refusedAsk: string | undefined
  private handbackRetry: (AgentScreenControl & { askEventId: string }) | null = null
  private notice = ''
  private rfb: RFB | null = null
  private socket: AgentScreenChannel | null = null
  private pasteCleanup: (() => void) | null = null
  private generation = 0
  private polling: Promise<void> | null = null
  private nextPoll = { at: 0, delay: AGENT_SCREEN_POLL_MS }
  private operating = false
  private timer: ReturnType<typeof setInterval> | undefined
  private effectQueued = false
  private disposed = false
  private wasInControl = false

  constructor(private readonly options: AgentScreenControllerOptions) {}

  get busy(): boolean { return this.operating }

  start() {
    if (this.disposed || this.timer) return
    const pollMs = this.options.pollMs ?? AGENT_SCREEN_POLL_MS
    this.nextPoll = { at: 0, delay: pollMs }
    this.refresh()
    this.timer = setInterval(() => { if (Date.now() >= this.nextPoll.at) this.refresh() }, pollMs)
  }

  /** Sign-out, page hide, agent switch: close cleanly, never send a continuation. */
  dispose() {
    if (this.disposed) return
    this.disposed = true
    clearInterval(this.timer)
    this.timer = undefined
    this.detach(true)
    this.viewing = false
  }

  watch() { this.viewing = true; this.notice = ''; void this.attach(true) }
  takeOver() { this.viewing = true; this.notice = ''; void this.attach(true, true) }
  reconnect() {
    this.notice = ''
    if (this.state.problem === 'unavailable' || this.state.problem === 'owner_only' || !this.state.status) {
      this.nextPoll = { at: 0, delay: this.options.pollMs ?? AGENT_SCREEN_POLL_MS }
      this.refresh()
      return
    }
    this.viewing = true
    void this.attach(true)
  }
  /** Stop watching. A held control stream closes cleanly, as closing desktop's tab does. */
  close() {
    if (this.operating) return
    this.viewing = false
    this.notice = ''
    this.detach(true)
    this.dispatch({ type: 'disconnected', code: 1000, clean: true, at: Date.now() })
    this.refresh()
  }
  handBack() { return this.release(false) }
  forceHandBack() { return this.release(true) }

  private dispatch(event: AgentScreenEvent) {
    if (this.disposed) return
    this.state = agentScreenReduce(this.state, event)
    if (!this.effectQueued) {
      this.effectQueued = true
      queueMicrotask(() => { this.effectQueued = false; this.effects() })
    }
    this.options.changed()
  }

  private effects() {
    if (this.disposed) return
    const { status, conn } = this.state
    if (status?.running === false) this.detach()
    if (this.viewing && status?.running && conn === 'idle') void this.attach(false)
    const inControl = agentScreenInputEnabled(this.state)
    if (this.rfb) {
      this.rfb.viewOnly = !inControl
      if (inControl && !this.wasInControl) this.rfb.focus()
    }
    this.wasInControl = inControl
    this.options.changed()
  }

  private detach(handBack = false) {
    this.generation += 1
    this.socket?.close(handBack)
    this.rfb?.disconnect()
    this.rfb = null
    this.socket = null
    this.pasteCleanup?.()
    this.pasteCleanup = null
  }

  refresh() {
    if (this.disposed || this.operating || this.polling) return
    const current = this.generation
    const sessionId = this.state.sessionId
    const { transport, binding } = this.options
    const pollMs = this.options.pollMs ?? AGENT_SCREEN_POLL_MS
    const poll = async () => {
      try {
        let status
        try {
          status = await transport.status(binding, sessionId)
        } catch (error) {
          if (current !== this.generation) return
          if (!sessionId || problemOf(error) !== 'owner_only') throw error
          // A controller restart can retire the session while the owner still has access.
          status = await transport.status(binding)
          if (current === this.generation && !this.operating) {
            this.nextPoll = { at: 0, delay: pollMs }
            this.detach()
            this.dispatch({ type: 'session_expired', status })
          }
          return
        }
        if (current === this.generation) {
          this.nextPoll = { at: 0, delay: pollMs }
          this.dispatch({ type: 'status', status })
        }
      } catch (error) {
        if (current !== this.generation) return
        const problem = problemOf(error)
        const delay = Math.min(this.nextPoll.delay * 2, MAX_POLL_MS)
        this.nextPoll = { at: problem === 'owner_only' ? Infinity : Date.now() + delay, delay }
        // A concurrent caller can briefly occupy the controller. Keep the last good screen.
        if (!this.state.status || problem === 'owner_only') this.dispatch({ type: 'failed', problem })
      }
    }
    this.polling = poll().finally(() => { this.polling = null })
  }

  private async attach(manual: boolean, take = false) {
    if (this.operating || this.disposed) return
    this.operating = true
    this.detach()
    const current = this.generation
    this.dispatch({ type: 'attach', manual })
    if (take) this.dispatch({ type: 'take' })
    const { transport } = this.options
    try {
      await this.polling
      if (current !== this.generation) return
      const grant = await this.mint(current, take)
      if (!grant) return
      if (current !== this.generation) return this.abandon(grant)
      this.dispatch({ type: 'minted', sessionId: grant.viewer.sessionId, mode: grant.viewer.mode, status: grant.status, at: Date.now() })
      // The noVNC client loads before dialing (pane.tsx).
      const Rfb = await this.options.loadRfb()
      const host = this.options.host()
      if (current !== this.generation || !host) return this.abandon(grant)
      const channel = transport.connect(grant.viewer.ticket)
      if (!channel) return void this.dispatch({ type: 'connected' })
      this.socket = channel
      const client = new Rfb(host, channel, { shared: true })
      client.scaleViewport = true
      client.resizeSession = false
      client.focusOnClick = true
      client.background = 'transparent'
      client.qualityLevel = 7
      // Presentation only: the server drops input from anyone but the lease holder.
      client.viewOnly = true
      // One way out of this attach, whichever comes first: noVNC's RFB `connect` never arriving in
      // time, the tunnel closing (its raw code identifies eviction 4000 and refused redemption 4401;
      // noVNC itself only exposes clean/unclean), or noVNC giving up on the RFB handshake and closing
      // the raw channel itself, which reaches us only as its `disconnect` event.
      let ended = false
      const end = (code: number, clean: boolean) => {
        clearTimeout(setup)
        if (ended || current !== this.generation) return
        ended = true
        if (this.rfb === client && code !== 4408) this.rfb = null
        this.detach()
        this.dispatch({ type: 'disconnected', code, clean, at: Date.now() })
        // As on desktop, let the reducer retry 4401 with a fresh session. A status RPC
        // would occupy the same per-agent slot and delay each retry until it settles.
        if (code !== 4401) this.refresh()
      }
      const setup = setTimeout(() => end(4408, false), this.options.setupMs ?? DEADLINE_MS)
      client.addEventListener('connect', () => {
        clearTimeout(setup)
        if (!ended && current === this.generation) this.dispatch({ type: 'connected' })
      })
      // noVNC reaches `disconnect` on its own only after failing the RFB handshake or the stream; with
      // no raw code to go by, treat it as lost (Reconnect), never as a clean close that re-attaches.
      client.addEventListener('disconnect', () => end(1006, false))
      const rfbClose = channel.onclose
      channel.onclose = event => {
        // Settle with the server's close code BEFORE invoking noVNC's handler, because noVNC 1.7.0
        // synchronously dispatches `disconnect` from its raw onclose callback.
        end(event.code, event.wasClean)
        rfbClose?.(event)
      }
      this.rfb = client
      const paste = (event: ClipboardEvent) => {
        const text = event.clipboardData?.getData('text')
        if (!client.viewOnly && text && new TextEncoder().encode(text).byteLength <= MAX_PASTE_CUT_TEXT) {
          event.preventDefault()
          client.clipboardPasteFrom(text)
        }
      }
      host.addEventListener('paste', paste)
      this.pasteCleanup = () => host.removeEventListener('paste', paste)
    } catch (error) {
      if (current !== this.generation) return
      if (error instanceof AgentScreenError && error.reason === 'stale_revision') {
        // Still stale after the one automatic recovery: stop at Reconnect, never loop.
        this.notice = webCopy.staleRevision
        this.dispatch({ type: 'failed', problem: 'stream_lost' })
      } else {
        this.dispatch({ type: 'failed', problem: problemOf(error) })
      }
    } finally {
      this.operating = false
      if (this.notice) this.refresh()
      if (!this.disposed) this.options.changed()
    }
  }

  /**
   * Mints the stream grant for this attach. A `stale_revision` refusal means the lease moved before
   * the request arrived: within the same operation and generation, read the fresh status, apply it,
   * then retry once with the new revision (re-acquiring only a lease the fresh status says is still
   * ours; a Take over against a moved lease falls back to watching). A second refusal surfaces.
   */
  private async mint(current: number, take: boolean): Promise<AgentScreenOpen | undefined> {
    const { transport, binding } = this.options
    const controlRequest = (wanted: boolean) => {
      const { sessionId, status, evicted } = this.state
      return sessionId && status && (wanted || (status.viewerHasControl && !evicted))
        ? { sessionId, expectedControlRevision: status.controlRevision } : undefined
    }
    const first = controlRequest(take)
    try {
      return first ? await transport.acquire(binding, first) : await transport.observe(binding, this.state.sessionId)
    } catch (error) {
      if (!first || current !== this.generation || !(error instanceof AgentScreenError && error.reason === 'stale_revision')) throw error
    }
    this.notice = webCopy.staleRevision
    let fresh: AgentScreenStatus
    try {
      fresh = await transport.status(binding, first.sessionId)
    } catch {
      throw new AgentScreenError('stale_revision')
    }
    if (current !== this.generation) return undefined
    this.dispatch({ type: 'status', status: fresh })
    const retry = controlRequest(false)
    if (!retry) return transport.observe(binding, this.state.sessionId)
    const grant = await transport.acquire(binding, retry)
    this.notice = ''
    return grant
  }

  /** A control grant this attach will never dial: hand it straight back (revision checked). */
  private abandon(grant: AgentScreenOpen) {
    const { viewer, status } = grant
    if (viewer.mode !== 'control' || !status.viewerHasControl) return
    void this.options.transport.release(this.options.binding,
      { sessionId: viewer.sessionId, expectedControlRevision: status.controlRevision }).catch(() => {})
  }

  private currentAsk(): string | undefined {
    const ask = this.options.askEventId()
    return ask !== this.refusedAsk ? ask : undefined
  }

  private async release(force: boolean) {
    const { sessionId, status } = this.state
    if (this.disposed || !status || (!sessionId && !force && !this.handbackRetry) || this.operating) return
    const { transport, binding } = this.options
    const control = { sessionId: sessionId ?? '', expectedControlRevision: status.controlRevision }
    const ask = this.currentAsk()
    const continuation = force ? null : this.handbackRetry ?? (ask ? { ...control, askEventId: ask } : null)
    this.operating = true
    this.notice = ''
    this.dispatch({ type: 'hand_back' })
    if (this.rfb) this.rfb.viewOnly = true
    if (continuation) this.handbackRetry = continuation
    try {
      await this.polling
      const result = force ? await transport.forceRelease(binding, status.controlRevision) :
        continuation ? await transport.handback(binding, continuation) : await transport.release(binding, control)
      if (result.released) {
        this.handbackRetry = null
        this.detach()
        this.dispatch({ type: 'handed_back', status: result.status })
      }
    } catch (error) {
      // A lost handback response or failed Matrix send is retried with the same journal key.
      if (continuation && error instanceof AgentScreenError && error.reason !== 'unavailable') {
        this.handbackRetry = null
        if (error.reason === 'forbidden') { this.refusedAsk = continuation.askEventId; this.notice = webCopy.askRefused }
      } else if (continuation) {
        this.notice = webCopy.continueFailed
      }
      if (error instanceof AgentScreenError && error.reason === 'stale_revision') this.notice = webCopy.staleRevision
      this.dispatch({ type: 'failed', problem: continuation ? 'stream_lost' : problemOf(error) })
    } finally {
      this.operating = false
      this.refresh()
      if (!this.disposed) this.options.changed()
    }
  }

  view(): AgentScreenView {
    const { state, handbackRetry } = this
    const name = this.options.name
    const phase = agentScreenPhase(state)
    const inControl = agentScreenInputEnabled(state)
    const busy = state.taking || state.handingBack || this.operating
    const base = baseView(phase, inControl, this.notice)
    if (!handbackRetry && (state.problem === 'owner_only' || state.problem === 'unavailable')) {
      return { ...base, kind: 'problem', message: state.problem === 'owner_only' ? copy.ownerOnly : copy.unavailable,
        reconnect: { shown: state.problem === 'unavailable', disabled: busy } }
    }
    if (!state.status) {
      return state.conn === 'error'
        ? { ...base, kind: 'problem', message: copy.unavailable, reconnect: { shown: true, disabled: busy } }
        : { ...base, kind: 'checking', message: webCopy.checking }
    }
    if (!handbackRetry && !state.status.running) return { ...base, kind: 'idle', message: copy.idle(name) }
    const chip = phase === 'control' ? copy.youControl : phase === 'handing_back' ? copy.handingBack :
      phase === 'other' ? copy.elsewhere : copy.agentUsing(name)
    const handingBackShown = phase === 'control' || phase === 'handing_back' || !!handbackRetry
    const handBack = { shown: handingBackShown, disabled: busy,
      label: handbackRetry || this.currentAsk() ? copy.handBackContinue : copy.handBack }
    const force = { shown: !handingBackShown && phase === 'other', disabled: busy }
    if (!this.viewing) {
      return { ...base, kind: 'available', chip, message: webCopy.available(name),
        line: phase === 'other' ? copy.handBackForceHint : '', handBack, force,
        watch: { shown: true, disabled: busy } }
    }
    const attaching = state.conn === 'attaching'
    const line = state.evicted ? copy.controlMoved : phase === 'other' ? copy.handBackForceHint :
      phase === 'watch' ? copy.watchLine(name) : copy.controlLine(name)
    return {
      ...base, kind: 'live', chip, message: '', line: inControl ? `${line} ${webCopy.keyboardHint}` : line,
      overlay: state.conn === 'error' ? 'error' : attaching || state.conn === 'idle' ? 'connecting' : 'none',
      overlayText: state.conn === 'error' ? (state.problem === 'control_moved' ? copy.controlMoved : copy.streamLost) : copy.connecting,
      handBack, force,
      takeOver: { shown: !handingBackShown, disabled: busy || attaching || !state.sessionId || state.conn !== 'live' },
      reconnect: { shown: true, disabled: attaching || busy },
      close: { shown: true, disabled: this.operating }
    }
  }
}

/** The fixed `#agent-screen` elements (index.html). */
export interface AgentScreenElements {
  section: HTMLElement
  chip: HTMLElement
  chipText: HTMLElement
  message: HTMLElement
  notice: HTMLElement
  stage: HTMLElement
  canvas: HTMLElement
  overlay: HTMLElement
  overlayText: HTMLElement
  line: HTMLElement
  watch: HTMLButtonElement
  takeOver: HTMLButtonElement
  handBack: HTMLButtonElement
  force: HTMLButtonElement
  reconnect: HTMLButtonElement
  close: HTMLButtonElement
}

export function agentScreenElements(root: Document | HTMLElement = document): AgentScreenElements {
  const get = <T extends HTMLElement>(id: string) => {
    const found = (root as Document).querySelector?.(`#${id}`) as T | null
    if (!found) throw new Error(`missing #${id}`)
    return found
  }
  return {
    section: get('agent-screen'), chip: get('agent-screen-chip'), chipText: get('agent-screen-chip-text'),
    message: get('agent-screen-message'), notice: get('agent-screen-notice'), stage: get('agent-screen-stage'),
    canvas: get('agent-screen-canvas'), overlay: get('agent-screen-overlay'), overlayText: get('agent-screen-overlay-text'),
    line: get('agent-screen-line'), watch: get('agent-screen-watch'), takeOver: get('agent-screen-take'),
    handBack: get('agent-screen-hand-back'), force: get('agent-screen-force'), reconnect: get('agent-screen-reconnect'),
    close: get('agent-screen-close')
  }
}

const setText = (element: HTMLElement, text: string) => { if (element.textContent !== text) element.textContent = text }
const setAction = (button: HTMLButtonElement, action: AgentScreenAction, label?: string) => {
  button.hidden = !action.shown
  button.disabled = action.disabled
  if (label) setText(button, label)
}

/** Paints a view. Keeps focus inside the section when the focused control disappears. */
export function renderAgentScreen(elements: AgentScreenElements, view: AgentScreenView) {
  const focused = elements.section.ownerDocument.activeElement
  const hadFocus = focused instanceof HTMLButtonElement && elements.section.contains(focused)
  elements.section.dataset.state = view.kind
  elements.section.dataset.phase = view.phase
  elements.chip.hidden = !view.chip
  elements.chip.toggleAttribute('data-control', view.inControl)
  setText(elements.chipText, view.chip)
  elements.message.hidden = !view.message
  setText(elements.message, view.message)
  elements.notice.hidden = !view.notice
  setText(elements.notice, view.notice)
  elements.stage.hidden = view.kind !== 'live'
  elements.stage.toggleAttribute('data-control', view.inControl)
  elements.overlay.hidden = view.overlay === 'none'
  elements.overlay.dataset.kind = view.overlay
  elements.overlay.setAttribute('role', view.overlay === 'error' ? 'alert' : 'status')
  setText(elements.overlayText, view.overlay === 'none' ? '' : view.overlayText)
  elements.line.hidden = !view.line
  setText(elements.line, view.line)
  setAction(elements.watch, view.watch, webCopy.watch)
  setAction(elements.takeOver, view.takeOver, copy.takeOver)
  setAction(elements.handBack, view.handBack, view.handBack.label)
  setAction(elements.force, view.force, copy.handBackForce)
  elements.force.title = copy.handBackForceHint
  setAction(elements.reconnect, view.reconnect, copy.reconnect)
  setAction(elements.close, view.close, webCopy.close)
  if (hadFocus && (focused.hidden || focused.disabled)) {
    const next = [elements.handBack, elements.takeOver, elements.watch, elements.reconnect, elements.close]
      .find(button => !button.hidden && !button.disabled)
    next?.focus()
  }
}

export interface AgentScreenSessionOptions {
  elements: AgentScreenElements
  displayUrl: string
  agentPrincipal: string
  owner(): AgentScreenOwner | undefined
  /** The agent's Matrix user and the owner's private room with it, or `undefined`. */
  resolve(): Promise<{ roomId: string; agentUserId: string; name?: string } | undefined>
  askEventId(roomId: string, agentUserId: string): string | undefined
  sendContinuation(roomId: string, body: string, transactionId: string): Promise<void>
  loadRfb?: () => Promise<RfbConstructor>
  dial?: (url: string) => WebSocket
  pollMs?: number
}

export interface AgentScreenSession {
  readonly agentPrincipal: string
  readonly controller: () => AgentScreenController | undefined
  /** Re-render (for example after a new Matrix snapshot changes the ask). */
  update(): void
  dispose(): void
}

/** Lazily bundled noVNC (build.mjs emits it as `/novnc.js`; see README). */
export const loadNoVnc = (): Promise<RfbConstructor> => import('@novnc/novnc').then(module => module.default)

/**
 * One Screen for one selected agent: resolves its private room, then runs the controller and wires
 * the fixed buttons. `dispose` removes every listener, closes every socket and disconnects noVNC.
 */
export function openAgentScreen(options: AgentScreenSessionOptions): AgentScreenSession {
  const { elements } = options
  let disposed = false
  let controller: AgentScreenController | undefined
  let bridge: BrowserAgentScreenBridge | undefined
  const cleanup: Array<() => void> = []
  const paint = () => {
    if (disposed) return
    if (controller) renderAgentScreen(elements, controller.view())
  }
  elements.section.hidden = false
  renderAgentScreen(elements, staticAgentScreenView('checking', webCopy.checking))

  void options.resolve().then(target => {
    if (disposed) return
    if (!target) {
      renderAgentScreen(elements, staticAgentScreenView('problem', webCopy.noRoom))
      return
    }
    const binding = { agentPrincipal: options.agentPrincipal, roomId: target.roomId }
    bridge = createBrowserAgentScreenBridge({
      url: options.displayUrl, owner: options.owner, dial: options.dial,
      continue: (input, transactionId) => options.sendContinuation(input.roomId, copy.continueMessage, transactionId)
    })
    controller = new AgentScreenController({
      transport: createAgentScreenTransport(bridge), binding, name: target.name ?? 'Your agent',
      loadRfb: options.loadRfb ?? loadNoVnc, host: () => elements.canvas,
      askEventId: () => options.askEventId(target.roomId, target.agentUserId), changed: paint, pollMs: options.pollMs
    })
    elements.canvas.setAttribute('aria-label', webCopy.canvas(target.name ?? 'Your agent'))
    const on = <K extends keyof HTMLElementEventMap>(node: HTMLElement, type: K, listener: (event: HTMLElementEventMap[K]) => void, capture = false) => {
      node.addEventListener(type, listener, capture)
      cleanup.push(() => node.removeEventListener(type, listener, capture))
    }
    const c = controller
    on(elements.watch, 'click', () => c.watch())
    on(elements.takeOver, 'click', () => c.takeOver())
    on(elements.handBack, 'click', () => void c.handBack())
    on(elements.force, 'click', () => void c.forceHandBack())
    on(elements.reconnect, 'click', () => c.reconnect())
    on(elements.close, 'click', () => c.close())
    // noVNC owns every key while its canvas is focused; Shift+Esc always leaves the screen.
    on(elements.stage, 'keydown', event => {
      if (event.key !== 'Escape' || !event.shiftKey) return
      event.preventDefault()
      event.stopPropagation()
      const next = [elements.handBack, elements.takeOver, elements.close].find(button => !button.hidden && !button.disabled)
      next?.focus()
    }, true)
    controller.start()
    paint()
  }, () => {
    if (!disposed) renderAgentScreen(elements, staticAgentScreenView('problem', copy.unavailable))
  })

  return {
    agentPrincipal: options.agentPrincipal,
    controller: () => controller,
    update: paint,
    dispose() {
      if (disposed) return
      disposed = true
      controller?.dispose()
      bridge?.close()
      for (const remove of cleanup.splice(0)) remove()
      elements.canvas.replaceChildren()
      elements.section.hidden = true
    }
  }
}
