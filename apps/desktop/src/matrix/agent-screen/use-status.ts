import { useEffect, useRef, useState } from 'react'

import type { MatrixMessage } from '../../../shared/matrix'
import { matrixWorkingLine } from '../../../shared/matrix-transient-lines'

import { type AgentScreenBinding, AgentScreenError, type AgentScreenStatus, type AgentScreenTransport } from './transport'

// The hub shares ten upgrades per minute with other requests from this IP.
export const AGENT_SCREEN_STATUS_POLL_MS = 12_000
// Brisk poll while the user actively opens Screen or transitions states (idle -> running, taking, handing back).
export const AGENT_SCREEN_ACTIVE_POLL_MS = 2_500

export function agentScreenStatusBackoff(delay: number): number {
  return Math.min(delay * 2, 60_000)
}

/** Follow a cold display during work and a human lease until it is released. */
function watchAgentScreenStatus(
  transport: AgentScreenTransport,
  binding: AgentScreenBinding,
  follow: () => boolean,
  receive: (status: AgentScreenStatus | null, refused?: boolean) => void
): () => void {
  let stopped = false
  let timer: ReturnType<typeof setTimeout> | undefined
  let delay = AGENT_SCREEN_STATUS_POLL_MS

  const probe = async () => {
    try {
      const status = await transport.status(binding)
      if (stopped) {return}
      delay = AGENT_SCREEN_STATUS_POLL_MS
      receive(status)
      if (status.running && status.holder === 'agent') {return}
    } catch (error) {
      if (stopped) {return}
      const refused = error instanceof AgentScreenError && error.reason === 'forbidden'
      receive(null, refused)
      if (refused) {return}
      delay = agentScreenStatusBackoff(delay)
    }

    if (follow()) {
      timer = setTimeout(() => void probe(), delay)
    }
  }

  void probe()

  return () => {
    stopped = true
    clearTimeout(timer)
  }
}

interface ScreenProbe {
  scope: string
  available: boolean
  running: boolean
  humanHolder: boolean
}

export interface AgentScreenStatusView {
  available: boolean
  /** The display daemon is warm. A warm idle container is not activity. */
  running: boolean
  /** A person holds control of the screen (`display.status` holder). */
  humanHolder: boolean
}

const NO_SCREEN: AgentScreenStatusView = { available: false, running: false, humanHolder: false }

export function useAgentScreenStatus(
  transport: AgentScreenTransport | null,
  scope: string | undefined,
  roomId: string | undefined,
  agentPrincipal: string | undefined,
  run: string | undefined,
  idlePaneActive = false
): AgentScreenStatusView {
  const [probe, setProbe] = useState<ScreenProbe | null>(null)
  const lastResult = useRef<AgentScreenStatus['holder'] | 'forbidden' | undefined>(undefined)

  // Retire the proof even when the next room has no screen or its probe never finishes.
  useEffect(() => {
    lastResult.current = undefined
    setProbe(null)
  }, [transport, scope, roomId, agentPrincipal])

  useEffect(() => {
    // The open pane tracks its own lease. Re-probe when returning to the desk, even
    // after a plain release (which deliberately sends no new Matrix event).
    if (!transport || !scope || !roomId || !agentPrincipal || idlePaneActive) {return}
    if (lastResult.current === 'forbidden') {return}

    const follow = () => run !== undefined || lastResult.current === 'human'

    return watchAgentScreenStatus(transport, { roomId, agentPrincipal }, follow, (status, refused) => {
      if (refused) {
        lastResult.current = 'forbidden'
        setProbe({ scope, available: false, running: false, humanHolder: false })

        return
      }

      if (status !== null) {
        lastResult.current = status.holder
        setProbe({
          scope,
          available: true,
          running: status.running === true,
          humanHolder: status.holder === 'human'
        })

        return
      }

      // Once this room scope's screen is proven available, latch availability across transient
      // errors so a brief status hiccup (e.g., right after Hand Back) never unmounts the tab.
      setProbe(current =>
        current?.scope === scope && current.available
          ? current
          : { scope, available: false, running: false, humanHolder: false }
      )
    })
  }, [transport, scope, roomId, agentPrincipal, run, idlePaneActive])

  if (!probe || probe.scope !== scope || !transport) {return NO_SCREEN}

  // Losing a typing pulse or changing turns must not tear down an existing browser lease.
  return { available: probe.available, running: probe.running, humanHolder: probe.humanHolder }
}

/** The desk, composer and pane must agree on whether a waiting line is still actionable. */
export function agentScreenWorkingLine(messages: MatrixMessage[], agentId: string): MatrixMessage | undefined {
  // The health publisher sends a plain m.notice with this fixed opening and no marker.
  // Keep other outcome notices in the timeline so they still end the turn.
  const timeline = messages.filter(message => !(message.sender === agentId && message.notice &&
    !message.progress && !message.cloudStatus && message.body.startsWith('Something is keeping me from working normally')))
  const line = matrixWorkingLine(timeline, new Set([agentId]), agentId)

  if (line?.progress?.phase !== 'waiting') {return line}
  if (!/^\$[^\s]{1,511}$/u.test(line.id)) {return undefined}

  for (let i = messages.lastIndexOf(line) + 1; i < messages.length; i++) {
    const message = messages[i]!

    if (message.own && !message.redacted && !message.decryptionFailed && !message.pending && !message.failed) {
      return undefined
    }
  }

  return line
}

/** Only a live waiting event can be continued. The controller verifies it in the bound room. */
export function agentScreenAskEvent(messages: MatrixMessage[], agentId: string): string | undefined {
  const line = agentScreenWorkingLine(messages, agentId)

  return line?.progress?.phase === 'waiting' ? line.id : undefined
}
