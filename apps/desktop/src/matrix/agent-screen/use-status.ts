import { useEffect, useRef, useState } from 'react'

import type { MatrixMessage } from '../../../shared/matrix'

import { type AgentScreenBinding, AgentScreenError, type AgentScreenStatus, type AgentScreenTransport } from './transport'

// The hub shares ten upgrades per minute with other requests from this IP.
export const AGENT_SCREEN_STATUS_POLL_MS = 12_000
// Brisk poll while the user actively opens Screen or transitions states (idle -> running, taking, handing back).
export const AGENT_SCREEN_ACTIVE_POLL_MS = 2_500

export function agentScreenStatusBackoff(delay: number): number {
  return Math.min(delay * 2, 60_000)
}

/** One authenticated probe per room on entry, then follow display.status while a turn works. */
function watchAgentScreenStatus(
  transport: AgentScreenTransport,
  binding: AgentScreenBinding,
  follow: boolean,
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
      if (status.running) {return}
    } catch (error) {
      if (stopped) {return}
      const refused = error instanceof AgentScreenError && error.reason === 'forbidden'
      receive(null, refused)
      if (refused) {return}
      delay = agentScreenStatusBackoff(delay)
    }

    if (follow) {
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
}

export function useAgentScreenStatus(
  transport: AgentScreenTransport | null,
  scope: string | undefined,
  roomId: string | undefined,
  agentPrincipal: string | undefined,
  run: string | undefined
): { available: boolean; running: boolean } {
  const [probe, setProbe] = useState<ScreenProbe | null>(null)
  const refusedScope = useRef<string | undefined>(undefined)

  // Retire the proof even when the next room has no screen or its probe never finishes.
  useEffect(() => {
    refusedScope.current = undefined
    setProbe(null)
  }, [transport, scope, roomId, agentPrincipal])

  useEffect(() => {
    if (!transport || !scope || !roomId || !agentPrincipal) {return}
    if (refusedScope.current === scope) {return}
    refusedScope.current = undefined

    return watchAgentScreenStatus(transport, { roomId, agentPrincipal }, run !== undefined, (status, refused) => {
      if (refused) {
        refusedScope.current = scope
        setProbe({ scope, available: false, running: false })

        return
      }

      if (status !== null) {
        setProbe({
          scope,
          available: true,
          running: status.running === true
        })

        return
      }

      // Once this room scope's screen is proven available, latch availability across transient
      // errors so a brief status hiccup (e.g., right after Hand Back) never unmounts the tab.
      setProbe(current =>
        current?.scope === scope && current.available
          ? current
          : { scope, available: false, running: false }
      )
    })
  }, [transport, scope, roomId, agentPrincipal, run])

  if (probe?.scope !== scope || !transport) {return { available: false, running: false }}

  // Losing a typing pulse or changing turns must not tear down an existing browser lease.
  return { available: probe?.available === true, running: probe?.running === true }
}

/** The controller verifies the event in the bound room. Use a visible agent message or waiting
 * line from the current exchange. A missing ask still permits handing back control. */
export function agentScreenAskEvent(messages: MatrixMessage[], agentId: string): string | undefined {
  for (let i = messages.length - 1; i >= 0; i--) {
    const message = messages[i]!
    if (message.redacted || message.decryptionFailed || message.pending || message.failed) {continue}
    if (message.own) {return undefined}
    if (message.sender === agentId && /^\$[^\s]{1,511}$/u.test(message.id) &&
        (message.progress ? message.progress.phase === 'waiting' : !message.notice)) {
      return message.id
    }
  }
}
