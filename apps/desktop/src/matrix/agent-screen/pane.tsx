/**
 * The agent's Screen: a live view of the agent's own cloud browser in the side panel, with Take
 * control and Hand back & continue (plan 2026-11-28 "Agent browser the owner can watch and take
 * over", step S4; owner decisions D2-D4; REQ-AGENT-BROWSER-TAKEOVER-01).
 *
 * Adapted from upstream Hermes Desktop's Bot Screen (`apps/desktop/src/plugins/hermes-bots/
 * screen-pane.tsx`, NousResearch/hermes-agent at 266360dd, Copyright (c) 2026 Nous Research, MIT;
 * the full notice is in connection.ts and third-party/licenses/app/hermes-desktop-bot-screen-
 * LICENSE.txt). Kept from upstream: the server owns the lease and this pane paints a cache of it;
 * the RFB stream uses a raw channel handed to noVNC (MPL-2.0, unmodified dependency); `viewOnly` is
 * presentation only, because the server drops input from anyone but the lease holder; the noVNC
 * client preloads in parallel; a 4000 eviction re-attaches in watch mode; closing the tab hands
 * back with a clean close; paste goes through only while in control. Changed for Atum: Atum Kit,
 * one transport seam (`transport.ts`), the state in a tested reducer (`connection.ts`), 0ms
 * in-place handback when the server keeps the downgraded RFB stream open, lease-gated RFB
 * `SetDesktopSize` with minimum-size guard & debounce, Expand/Collapse panel control, and one
 * explicit "Hand back & continue" whose message is sent once, only after the server confirms.
 */
import './pane.css'

import type RFB from '@novnc/novnc'
import { useCallback, useEffect, useLayoutEffect, useReducer, useRef, useState } from 'react'

import { Tip } from '@/components/ui/tooltip'
import { useI18n } from '@/i18n'
import { ArrowsDiagonal, ArrowsDiagonalMinimize } from '@/lib/icons'
import { phosphorIcon } from '@/lib/phosphor-icon'

import { matrixAgentScreenText } from '../../../shared/matrix-agent-screen-copy'

import {
  AGENT_SCREEN_INITIAL,
  agentScreenInputEnabled,
  agentScreenPhase,
  type AgentScreenProblem,
  agentScreenReduce
} from './connection'
import {
  type AgentScreenBinding,
  type AgentScreenChannel,
  type AgentScreenControl,
  AgentScreenError,
  type AgentScreenTransport
} from './transport'
import { AGENT_SCREEN_ACTIVE_POLL_MS, AGENT_SCREEN_STATUS_POLL_MS, agentScreenStatusBackoff } from './use-status'

const ReconnectIcon = phosphorIcon('arrows-clockwise')
const MonitorIcon = phosphorIcon('monitor')

/** The native RFB filter closes the socket on a ClientCutText over this; never send one. */
const MAX_PASTE_CUT_TEXT = 256 * 1024

/** Minimum stage dimensions for RFB SetDesktopSize; narrower stages scale proportionally instead. */
export const AGENT_SCREEN_MIN_RESIZE_WIDTH = 420
export const AGENT_SCREEN_MIN_RESIZE_HEIGHT = 320
export const AGENT_SCREEN_RESIZE_DEBOUNCE_MS = 180

export function agentScreenAllowsRemoteResize(width: number, height: number): boolean {
  if (width <= 0 || height <= 0) {return false}

  return width >= AGENT_SCREEN_MIN_RESIZE_WIDTH && height >= AGENT_SCREEN_MIN_RESIZE_HEIGHT
}

let rfbModule: Promise<{ default: typeof RFB }> | null = null

/** Preload `@novnc/novnc` once and share it across status/observe/acquire waterfalls. */
export function loadAgentScreenRfb(): Promise<{ default: typeof RFB }> {
  if (!rfbModule) {
    rfbModule = import('@novnc/novnc').catch(error => {
      rfbModule = null
      throw error
    })
  }

  return rfbModule
}

function problemOf(error: unknown): AgentScreenProblem {
  if (error instanceof AgentScreenError) {
    return error.reason === 'forbidden' ? 'owner_only' : error.reason === 'unavailable' ? 'unavailable' : 'stream_lost'
  }

  return 'stream_lost'
}

export interface MatrixAgentScreenPaneProps {
  binding: AgentScreenBinding
  /** The agent's name as the roster shows it. */
  name: string
  transport: AgentScreenTransport
  /** The tab is on screen (polling runs only then; the stream stays attached while hidden). */
  active: boolean
  /** The current agent ask in this private room, when one can be identified. */
  askEventId?: string
  /** Whether the enclosing side panel is expanded to full frame. */
  expanded?: boolean
  /** Toggles expanding/collapsing the enclosing side panel. */
  onExpand?: (value: boolean) => void
  /** Bumped by a 1-click "Take control" action from chat to acquire immediately on open. */
  takeRequest?: number
}

export function MatrixAgentScreenPane({
  active,
  askEventId,
  binding,
  expanded,
  name,
  onExpand,
  takeRequest,
  transport
}: MatrixAgentScreenPaneProps) {
  const { locale } = useI18n()
  const copy = matrixAgentScreenText(locale)
  const [state, dispatch] = useReducer(agentScreenReduce, AGENT_SCREEN_INITIAL)
  const [refusedAsk, setRefusedAsk] = useState<string>()
  const [answeredAsk, setAnsweredAsk] = useState<string>()
  const [handbackRetry, setHandbackRetry] = useState<(AgentScreenControl & { askEventId: string }) | null>(null)
  const stateRef = useRef(state)
  stateRef.current = state
  const phase = agentScreenPhase(state)
  const currentAsk = askEventId && askEventId !== refusedAsk && askEventId !== answeredAsk ? askEventId : undefined
  const canvasHost = useRef<HTMLDivElement | null>(null)
  const rfb = useRef<RFB | null>(null)
  const socket = useRef<AgentScreenChannel | null>(null)
  const clientCleanup = useRef<(() => void) | null>(null)
  const generation = useRef(0)
  const polling = useRef<Promise<void> | null>(null)
  const pollTimer = useRef<number | null>(null)
  const backoffDelay = useRef(0)
  const operating = useRef(false)
  const pendingTake = useRef(false)
  const pendingHandBack = useRef<(() => void) | null>(null)
  const handledTakeRequest = useRef<number | undefined>(undefined)
  const activeRef = useRef(active)
  activeRef.current = active
  const activeTransition =
    !state.status || !state.status.running || state.conn !== 'live' || state.handingBack || state.taking
  const activeTransitionRef = useRef(activeTransition)
  activeTransitionRef.current = activeTransition
  const inControl = active && agentScreenInputEnabled(state)
  const inControlRef = useRef(inControl)
  inControlRef.current = inControl
  const { agentPrincipal, roomId } = binding

  const hostAllowsResize = useCallback((): boolean => {
    const node = canvasHost.current
    if (!node) {return false}
    const rect = node.getBoundingClientRect()

    return agentScreenAllowsRemoteResize(rect.width, rect.height)
  }, [])

  const clearPollTimer = useCallback(() => {
    if (pollTimer.current !== null) {
      window.clearTimeout(pollTimer.current)
      pollTimer.current = null
    }
  }, [])

  const detach = useCallback((handBack = false) => {
    generation.current += 1
    socket.current?.close(handBack)
    rfb.current?.disconnect()
    rfb.current = null
    socket.current = null
    clientCleanup.current?.()
    clientCleanup.current = null
  }, [])

  const refreshRef = useRef<() => void>(() => {})

  const schedulePoll = useCallback(() => {
    clearPollTimer()
    if (!activeRef.current || backoffDelay.current === Infinity) {return}
    const base = activeTransitionRef.current ? AGENT_SCREEN_ACTIVE_POLL_MS : AGENT_SCREEN_STATUS_POLL_MS
    const delay = backoffDelay.current > 0 ? backoffDelay.current : base
    pollTimer.current = window.setTimeout(() => {
      pollTimer.current = null
      refreshRef.current()
    }, delay)
  }, [clearPollTimer])

  const refresh = useCallback(() => {
    if (operating.current || polling.current) {return}
    clearPollTimer()
    const current = generation.current
    const sessionId = stateRef.current.sessionId
    const target = { agentPrincipal, roomId }

    const poll = async () => {
      try {
        let status
        try {
          status = await transport.status(target, sessionId)
        } catch (error) {
          if (current !== generation.current) {return}
          if (!sessionId || problemOf(error) !== 'owner_only') {throw error}

          // A controller restart can retire the session while the owner still has access.
          status = await transport.status(target)
          if (current === generation.current && !operating.current) {
            backoffDelay.current = 0
            detach()
            dispatch({ type: 'session_expired', status })
          }

          return
        }

        if (current === generation.current) {
          backoffDelay.current = 0
          dispatch({ type: 'status', status })
        }
      } catch (error) {
        if (current !== generation.current) {return}
        const problem = problemOf(error)
        if (problem === 'owner_only') {
          detach()
          backoffDelay.current = Infinity
        } else {
          const base = activeTransitionRef.current ? AGENT_SCREEN_ACTIVE_POLL_MS : AGENT_SCREEN_STATUS_POLL_MS
          backoffDelay.current = agentScreenStatusBackoff(backoffDelay.current || base)
        }
        // A concurrent caller can temporarily occupy the controller. Keep the last good screen.
        if (!stateRef.current.status || problem === 'owner_only') {
          dispatch({ type: 'failed', problem })
        }
      }
    }

    polling.current = poll().finally(() => {
      polling.current = null
      schedulePoll()
    })
  }, [agentPrincipal, clearPollTimer, detach, roomId, schedulePoll, transport])

  refreshRef.current = refresh

  const attach = useCallback(async (manual: boolean, take = false) => {
    if (operating.current) {
      // Never drop a Take control click that lands while initial attach is in flight.
      if (take) {
        pendingTake.current = true
        dispatch({ type: 'take' })
      }

      return
    }
    operating.current = true
    const wantTake = take || pendingTake.current
    pendingTake.current = false
    detach()
    const current = generation.current
    dispatch({ type: 'attach', manual })
    if (wantTake) {dispatch({ type: 'take' })}

    try {
      // Preload noVNC in parallel with status/observe/acquire instead of waiting serially.
      const rfbPromise = loadAgentScreenRfb()
      const resolveGrant = async () => {
        await polling.current
        if (current !== generation.current) {return null}
        const { sessionId, status, evicted } = stateRef.current
        const target = { agentPrincipal, roomId }
        const shouldAcquire = wantTake || pendingTake.current || Boolean(status?.viewerHasControl && !evicted)

        if (shouldAcquire) {
          pendingTake.current = false
          if (sessionId && status) {
            return transport.acquire(target, { sessionId, expectedControlRevision: status.controlRevision })
          }
          const observed = await transport.observe(target, sessionId)
          if (current !== generation.current) {return null}

          return transport.acquire(target, {
            sessionId: observed.viewer.sessionId,
            expectedControlRevision: observed.status.controlRevision
          })
        }

        const observed = await transport.observe(target, sessionId)
        if (current !== generation.current) {return null}
        // Promote straight to control if the user clicked Take control while observe() was in flight.
        if (pendingTake.current) {
          pendingTake.current = false

          return transport.acquire(target, {
            sessionId: observed.viewer.sessionId,
            expectedControlRevision: observed.status.controlRevision
          })
        }

        return observed
      }

      const [grant, { default: Rfb }] = await Promise.all([resolveGrant(), rfbPromise])
      if (!grant || current !== generation.current || !canvasHost.current) {return}
      if (!grant.status.running) {
        dispatch({ type: 'session_expired', status: grant.status })

        return
      }

      dispatch({ type: 'minted', sessionId: grant.viewer.sessionId, mode: grant.viewer.mode, status: grant.status, at: Date.now() })

      const channel = transport.connect(grant.viewer.ticket)
      if (!channel) {
        dispatch({ type: 'connected' })

        return
      }

      socket.current = channel
      const targetNode = canvasHost.current
      // Observe this canvas before noVNC registers its own resize handler. Pause native
      // SetDesktopSize while dragging and let noVNC request the final, measured size once.
      let timer: number | undefined
      const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(() => {
        const client = rfb.current
        if (current !== generation.current || !client || client.viewOnly) {return}
        window.clearTimeout(timer)
        client.resizeSession = false
        if (!hostAllowsResize()) {return}
        timer = window.setTimeout(() => {
          if (client === rfb.current && !client.viewOnly && inControlRef.current && hostAllowsResize()) {
            client.resizeSession = true
          }
        }, AGENT_SCREEN_RESIZE_DEBOUNCE_MS)
      })
      clientCleanup.current = () => {
        window.clearTimeout(timer)
        observer?.disconnect()
      }
      const client = new Rfb(targetNode, channel, { shared: true })
      observer?.observe(targetNode)
      // RfcClientFilter gates SetDesktopSize (type 251) to the human control lease holder so
      // Watch-mode resizes never shift coordinates under computer_use. Always start in Watch mode.
      client.scaleViewport = true
      client.resizeSession = false
      client.focusOnClick = true
      client.background = 'transparent'
      client.qualityLevel = 7
      client.viewOnly = true
      client.addEventListener('connect', () => {
        if (current === generation.current) {dispatch({ type: 'connected' })}
      })

      // noVNC only exposes clean/unclean. The tunnel's raw close code identifies eviction.
      const rfbClose = channel.onclose
      channel.onclose = event => {
        rfbClose?.(event)
        if (current !== generation.current) {return}
        clientCleanup.current?.()
        clientCleanup.current = null
        rfb.current = null
        socket.current = null
        dispatch({ type: 'disconnected', code: event.code, clean: event.wasClean, at: Date.now() })
        if (!stateRef.current.handingBack && event.code !== 4401) {refresh()}
      }
      rfb.current = client

      const paste = (event: ClipboardEvent) => {
        const text = event.clipboardData?.getData('text')
        if (!client.viewOnly && text && new TextEncoder().encode(text).byteLength <= MAX_PASTE_CUT_TEXT) {
          event.preventDefault()
          client.clipboardPasteFrom(text)
        }
      }
      targetNode.addEventListener('paste', paste)
      const stopResize = clientCleanup.current
      clientCleanup.current = () => {
        stopResize()
        targetNode.removeEventListener('paste', paste)
      }
    } catch (error) {
      if (current === generation.current) {
        if (socket.current) {detach()}
        dispatch({ type: 'failed', problem: problemOf(error) })
      }
    } finally {
      operating.current = false
      const release = pendingHandBack.current
      pendingHandBack.current = null
      if (release && current === generation.current) {
        release()
      } else if (pendingTake.current && current === generation.current && activeRef.current) {
        pendingTake.current = false
        void attach(true, true)
      }
    }
  }, [agentPrincipal, detach, hostAllowsResize, refresh, roomId, transport])

  // Unmount closes the stream cleanly. Only the explicit handback operation can send a message.
  useEffect(() => () => {
    activeRef.current = false
    clearPollTimer()
    detach(true)
  }, [clearPollTimer, detach])

  useEffect(() => {
    activeRef.current = active
    if (!active) {
      clearPollTimer()

      return
    }

    // Warm the noVNC chunk immediately in parallel with the initial status probe.
    void loadAgentScreenRfb().catch(() => {})
    backoffDelay.current = 0
    refresh()

    return () => clearPollTimer()
  }, [active, clearPollTimer, refresh])

  // Tighten or relax the poll cadence as transitions start or settle into steady-state live.
  useEffect(() => {
    if (!active || polling.current || backoffDelay.current !== 0) {return}
    schedulePoll()
  }, [active, activeTransition, state.conn, state.handingBack, schedulePoll])

  // Retire the old stream before Start computer becomes clickable. A passive
  // cleanup can otherwise invalidate the new connection while observe is pending.
  useLayoutEffect(() => {
    if (state.status?.running === false && state.conn !== 'attaching' && !state.handingBack) {detach()}
  }, [detach, state.conn, state.handingBack, state.status?.running])

  useEffect(() => {
    if (active && state.status?.running && state.conn === 'idle' && !state.handingBack) {
      void attach(false)
    }
  }, [active, attach, state.conn, state.handingBack, state.status?.running])

  // 1-click "Take control" from chat: queue or acquire as soon as the screen is running.
  useEffect(() => {
    if (!active || !takeRequest || takeRequest === handledTakeRequest.current) {return}
    handledTakeRequest.current = takeRequest
    if (phase === 'control' || phase === 'handing_back') {return}
    if (stateRef.current.status?.running) {
      void attach(true, true)
    } else {
      pendingTake.current = true
    }
  }, [active, attach, phase, takeRequest])

  // Toggle RFB input and SetDesktopSize together when the human lease activates or releases.
  useLayoutEffect(() => {
    if (!rfb.current) {return}
    rfb.current.viewOnly = !inControl
    rfb.current.resizeSession = inControl && hostAllowsResize()
    if (inControl) {rfb.current.focus()}
  }, [hostAllowsResize, inControl, state.dialedAt])

  const handBack = async (force: boolean, snapshot = stateRef.current) => {
    const { sessionId, status } = snapshot
    if (!status || (!sessionId && !force && !handbackRetry)) {return}
    if (operating.current) {
      // A reconnect uses the controller's only RPC slot. Preserve the click and its lease
      // revision until that operation finishes, without targeting a replacement holder.
      if (snapshot.conn === 'attaching' && !snapshot.handingBack && !snapshot.taking) {
        pendingHandBack.current = () => void handBack(force, snapshot)
        pendingTake.current = false
        dispatch({ type: 'hand_back' })
      }

      return
    }
    const target = { agentPrincipal, roomId }
    const control = { sessionId: sessionId ?? '', expectedControlRevision: status.controlRevision }
    const continuation = force ? null : handbackRetry ?? (currentAsk ? { ...control, askEventId: currentAsk } : null)
    const current = generation.current
    operating.current = true
    pendingTake.current = false
    dispatch({ type: 'hand_back' })
    if (rfb.current) {
      rfb.current.viewOnly = true
      rfb.current.resizeSession = false
    }
    if (continuation) {setHandbackRetry(continuation)}

    let released = false
    try {
      await polling.current
      if (current !== generation.current) {return}
      const result = force ? await transport.forceRelease(target, status.controlRevision) :
        continuation ? await transport.handback(target, continuation) : await transport.release(target, control)
      if (current !== generation.current) {return}
      if (result.released) {
        released = true
        setHandbackRetry(null)
        if (continuation) {setAnsweredAsk(continuation.askEventId)}
        // Platform keeps the existing RFB WebSocket open and downgrades it to view-only in place:
        // retain the live stream & canvas for 0ms, zero-flash handback whenever still connected.
        const keepLive =
          result.status.running &&
          stateRef.current.conn === 'live' &&
          (!socket.current || socket.current.readyState === 1)
        if (!keepLive) {detach()}
        dispatch({ type: 'handed_back', status: result.status, keepLive })
      }
    } catch (error) {
      // A lost handback response or failed Matrix send can be retried with the same journal key.
      if (continuation && error instanceof AgentScreenError && error.reason !== 'unavailable') {
        setHandbackRetry(null)
        if (error.reason === 'forbidden') {setRefusedAsk(continuation.askEventId)}
      }
      dispatch({ type: 'failed', problem: continuation ? 'stream_lost' : problemOf(error) })
    } finally {
      operating.current = false
      if (!released && current === generation.current) {refresh()}
    }
  }

  const humanHoldsControl = state.status?.holder === 'human'

  if (!handbackRetry && !humanHoldsControl && (state.problem === 'owner_only' || state.problem === 'unavailable')) {
    return (
      <div className="atum-screen atum-screen--state" data-agent-screen="problem">
        <div className="ak-state" role="status">
          <span className="ak-state-mark">
            <MonitorIcon aria-hidden className="ak-icon" />
          </span>
          <p className="ak-state-title">{state.problem === 'owner_only' ? copy.ownerOnly : copy.unavailable}</p>
        </div>
      </div>
    )
  }

  if (!handbackRetry && !humanHoldsControl && state.status && !state.status.running && state.conn !== 'attaching' && state.conn !== 'live') {
    return (
      <div className="atum-screen atum-screen--state" data-agent-screen="idle">
        <div className="ak-state" role="status">
          <span className="ak-state-mark">
            <MonitorIcon aria-hidden className="ak-icon" />
          </span>
          <p className="ak-state-body">{copy.idle(name)}</p>
          <button
            className="ak-btn ak-btn--sm ak-btn--primary"
            data-agent-screen-start
            onClick={() => void attach(true)}
            type="button"
          >
            {copy.startComputer}
          </button>
        </div>
      </div>
    )
  }

  const waitingForYou = phase === 'watch' && Boolean(currentAsk)

  const chip =
    phase === 'control'
      ? copy.youControl
      : phase === 'handing_back'
        ? copy.handingBack
        : phase === 'other'
          ? copy.elsewhere
          : waitingForYou
            ? copy.agentWaiting(name)
            : copy.agentUsing(name)

  const line = state.evicted
    ? copy.controlMoved
    : phase === 'other'
      ? copy.handBackForceHint
      : waitingForYou
        ? copy.waitingLine(name)
        : phase === 'watch'
          ? copy.watchLine(name)
          : copy.controlLine(name)

  const attaching = state.conn === 'attaching'
  const busy = state.taking || state.handingBack
  const expandLabel = expanded ? copy.collapse : copy.expand
  const ownsControl = Boolean(state.status?.viewerHasControl && state.sessionId)
  const showHandBack = ownsControl || Boolean(handbackRetry && !humanHoldsControl)
  const showForceRelease = !showHandBack && humanHoldsControl
  const handBackLabel = handbackRetry || currentAsk ? copy.handBackContinue : copy.handBack

  return (
    <div className="atum-screen" data-agent-screen={waitingForYou ? 'waiting' : phase}>
      <div className="atum-screen-bar">
        <span
          className="atum-screen-chip"
          data-agent-screen-chip
          data-control={inControl || undefined}
          data-waiting={waitingForYou || undefined}
          role="status"
        >
          <span
            aria-hidden
            className="ak-dot atum-screen-dot"
            data-on={inControl || undefined}
            data-waiting={waitingForYou || undefined}
          />
          {chip}
        </span>
        <span className="flex-1" />
        {showHandBack ? (
          <button
            className="ak-btn ak-btn--sm ak-btn--primary"
            data-agent-screen-hand-back
            disabled={busy}
            onClick={() => void handBack(false)}
            type="button"
          >
            {handBackLabel}
          </button>
        ) : (
          <>
            {showForceRelease && (
              <Tip label={copy.handBackForceHint}>
                <button
                  className="ak-btn ak-btn--sm"
                  data-agent-screen-force
                  disabled={busy}
                  onClick={() => void handBack(true)}
                  type="button"
                >
                  {copy.handBackForce}
                </button>
              </Tip>
            )}
            <button
              className="ak-btn ak-btn--sm ak-btn--primary"
              data-agent-screen-take-over
              disabled={busy || !state.status?.running}
              onClick={() => void attach(true, true)}
              type="button"
            >
              {copy.takeOver}
            </button>
          </>
        )}
        {onExpand && (
          <Tip label={expandLabel}>
            <button
              aria-label={expandLabel}
              aria-pressed={Boolean(expanded)}
              className="ak-iconbtn ak-iconbtn--sm"
              data-agent-screen-expand
              onClick={() => onExpand(!expanded)}
              type="button"
            >
              {expanded ? (
                <ArrowsDiagonalMinimize aria-hidden className="ak-icon ak-icon--sm" />
              ) : (
                <ArrowsDiagonal aria-hidden className="ak-icon ak-icon--sm" />
              )}
            </button>
          </Tip>
        )}
        <Tip label={copy.reconnect}>
          <button
            aria-label={copy.reconnect}
            className="ak-iconbtn ak-iconbtn--sm"
            data-agent-screen-reconnect
            disabled={attaching}
            onClick={() => void attach(true)}
            type="button"
          >
            <ReconnectIcon aria-hidden className="ak-icon ak-icon--sm" />
          </button>
        </Tip>
      </div>
      <div
        className="atum-screen-stage"
        data-control={inControl || undefined}
        data-waiting={waitingForYou || undefined}
      >
        {/* data-terminal: the app's type-to-focus and bare-key shortcuts leave these keys alone.
            data-remote-screen: ⌘W belongs to the remote screen, not a local tab. */}
        <div className="atum-screen-canvas" data-agent-screen-canvas data-remote-screen="" data-terminal="" ref={canvasHost} />
        {phase === 'handing_back' && state.conn !== 'error' && (
          <div className="atum-screen-pill" data-agent-screen-transition role="status">
            <span aria-hidden className="ak-spinner" />
            {copy.handingBack}
          </div>
        )}
        {(attaching || !state.status) && state.conn !== 'error' && phase !== 'handing_back' && (
          <div className="atum-screen-overlay" role="status">
            <span aria-hidden className="ak-spinner" />
            {copy.connecting}
          </div>
        )}
        {state.conn === 'error' && (
          <div className="atum-screen-overlay atum-screen-overlay--solid">
            <div className="ak-state" role="alert">
              <p className="ak-state-title">
                {state.problem === 'owner_only' ? copy.ownerOnly :
                  state.problem === 'control_moved' ? copy.controlMoved :
                    state.problem === 'unavailable' ? copy.unavailable : copy.streamLost}
              </p>
              <div className="atum-screen-actions">
                {(showHandBack || showForceRelease) && (
                  <button
                    className="ak-btn ak-btn--sm ak-btn--primary"
                    data-agent-screen-overlay-hand-back={showHandBack ? 'release' : 'force'}
                    disabled={busy}
                    onClick={() => void handBack(!showHandBack)}
                    type="button"
                  >
                    {showHandBack ? handBackLabel : copy.handBackForce}
                  </button>
                )}
                <button
                  className="ak-btn ak-btn--sm"
                  data-agent-screen-retry
                  disabled={busy}
                  onClick={() => void attach(true)}
                  type="button"
                >
                  {copy.reconnect}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
      {state.status && <p className="atum-screen-line">{line}</p>}
    </div>
  )
}
