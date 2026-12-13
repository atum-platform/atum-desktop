import { useStore } from '@nanostores/react'
import { atom } from 'nanostores'
import { useCallback, useEffect, useRef, useState } from 'react'

import type { MatrixAgentView, MatrixSnapshot } from '../../shared/matrix'
import {
  type AssistantReachBlockResult,
  type AssistantReachFailure,
  type AssistantReachPolicy,
  type AssistantReachUpdateInput,
  type AssistantReachUpdateResult,
  isValidAssistantReachAssistantId,
  type MatrixAssistantReachBridge
} from '../../shared/matrix-assistant-reach'

/**
 * D2 renderer state for one owned assistant's contacts reach (Platform #1220).
 *
 * - `hidden`: this build or Shell does not offer reach (`404`, `matrix_503`, or a policy without the reach
 *   fields). Nothing is drawn; the owner never sees a guessed "Off".
 * - `error`: the read failed for another reason. The settings row shows the locked read-error banner.
 *
 * Every answer is fenced by the account, the assistant, and a generation: a late reply for a previous
 * account, assistant, or an older request never overwrites newer state, and nothing lands after unmount.
 */
export type AssistantReachView =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'hidden' }
  | { status: 'error' }
  | { status: 'ready'; policy: AssistantReachPolicy }

function reachBridge(): MatrixAssistantReachBridge | undefined {
  try {
    return typeof window === 'undefined' ? undefined : window.atumMatrix?.assistantReach
  } catch {
    return undefined
  }
}

function identityOf(snapshot: MatrixSnapshot): { userId: string; deviceId: string } | undefined {
  const identity = snapshot.state === 'signed_out' ? undefined : snapshot.identity

  return identity?.userId && identity.deviceId ? { userId: identity.userId, deviceId: identity.deviceId } : undefined
}

/** `hidden` for a switched-off or older Shell; `error` for anything that may be transient. */
export function assistantReachReadOutcome(failure: AssistantReachFailure): 'hidden' | 'error' {
  return failure.code === 'unsupported' || failure.code === 'disabled' ? 'hidden' : 'error'
}

// Shell forwards the route's [assistantId] directly as p_agent (assistants.principal).
// The separate roster record ID only indicates an owner-authorized platform record.
export function reachAgentPrincipal(agent: MatrixAgentView | undefined): string | undefined {
  return isValidAssistantReachAssistantId(agent?.assistantId) ? agent?.principal : undefined
}

export interface UseAssistantReach {
  view: AssistantReachView
  refresh(): void
  /** Sends one owner-confirmed write; a stale or superseded answer resolves but changes nothing on screen. */
  update(input: Omit<AssistantReachUpdateInput, 'assistantId'>): Promise<AssistantReachUpdateResult>
}

export function useAssistantReach(snapshot: MatrixSnapshot, assistantId: string | undefined): UseAssistantReach {
  const identity = identityOf(snapshot)
  const valid = isValidAssistantReachAssistantId(assistantId) ? assistantId : undefined
  const key = identity && valid && reachBridge() ? `${identity.userId}|${identity.deviceId}|${valid}` : ''
  const [state, setState] = useState<{ key: string; view: AssistantReachView }>({ key: '', view: { status: 'idle' } })
  const generation = useRef(0)
  const latest = useRef({ identity, key, valid })
  latest.current = { identity, key, valid }

  const load = useCallback(() => {
    const { identity: who, key: current, valid: id } = latest.current
    const bridge = reachBridge()
    const serial = ++generation.current

    if (!current || !who || !id || !bridge) {
      setState({ key: current, view: { status: 'idle' } })

      return
    }

    setState({ key: current, view: { status: 'loading' } })

    void bridge
      .read(id, who)
      .catch((): AssistantReachFailure => ({ ok: false, code: 'unavailable' }))
      .then(result => {
        if (serial !== generation.current || latest.current.key !== current) {
          return
        }

        if (result.ok) {
          setState({ key: current, view: result.policy.supported ? { status: 'ready', policy: result.policy } : { status: 'hidden' } })
        } else {
          setState({ key: current, view: { status: assistantReachReadOutcome(result) } })
        }
      })
  }, [])

  useEffect(() => {
    load()

    return () => {
      // Unmount or a new account/assistant: every answer still in flight is now stale.
      generation.current += 1
    }
  }, [key, load])

  const update = useCallback(
    async (input: Omit<AssistantReachUpdateInput, 'assistantId'>): Promise<AssistantReachUpdateResult> => {
      const { identity: who, key: current, valid: id } = latest.current
      const bridge = reachBridge()

      if (!current || !who || !id || !bridge) {
        return { ok: false, code: 'authentication' }
      }

      const serial = ++generation.current
      let result: AssistantReachUpdateResult

      try {
        result = await bridge.update({ ...input, assistantId: id }, who)
      } catch {
        result = { ok: false, code: 'unavailable' }
      }

      if (serial === generation.current && latest.current.key === current) {
        if (result.ok) {
          setState({ key: current, view: { status: 'ready', policy: result.policy } })
        } else if (result.code === 'conflict') {
          // Someone else changed the policy: show what is stored now.
          load()
        }
      }

      return result
    },
    [load]
  )

  const view = state.key === key && key ? state.view : key ? { status: 'loading' as const } : { status: 'idle' as const }

  return { view, refresh: load, update }
}

/**
 * Blocks made in this window, per account, for the person card's badge. #1220 offers no read of block
 * state, so only a block confirmed by the server in this session is shown; it is memory only.
 */
const $blocked = atom<{ account: string; keys: ReadonlySet<string> }>({ account: '', keys: new Set() })

function blockKey(assistantId: string, visitorMxid: string): string {
  return `${assistantId}|${visitorMxid}`
}

export function useAssistantReachBlocked(snapshot: MatrixSnapshot, assistantId: string | undefined, visitorMxid: string): boolean {
  const blocked = useStore($blocked)
  const identity = identityOf(snapshot)
  const account = identity ? `${identity.userId}|${identity.deviceId}` : ''

  return Boolean(assistantId && blocked.account === account &&
    (blocked.keys.has(blockKey(assistantId, visitorMxid)) || blocked.keys.has(blockKey('*', visitorMxid))))
}

/**
 * One block from the person card. The server's receipt is recorded only if the same account is still signed
 * in; the caller decides whether its dialog is still there to show the outcome.
 */
export async function blockFromAssistant(
  snapshot: MatrixSnapshot,
  input: { assistantId: string; visitorMxid: string; blockAllAssistants: boolean },
  currentAccount: () => string
): Promise<AssistantReachBlockResult> {
  const identity = identityOf(snapshot)
  const bridge = reachBridge()

  if (!identity || !bridge) {
    return { ok: false, code: 'authentication' }
  }

  const account = `${identity.userId}|${identity.deviceId}`
  let result: AssistantReachBlockResult

  try {
    result = await bridge.block(input, identity)
  } catch {
    result = { ok: false, code: 'unavailable' }
  }

  if (result.ok && currentAccount() === account) {
    const previous = $blocked.get()
    const keys = new Set(previous.account === account ? previous.keys : [])
    keys.add(blockKey(result.receipt.blockAllAssistants ? '*' : input.assistantId, input.visitorMxid))
    $blocked.set({ account, keys })
  }

  return result
}

export function assistantReachAccountKey(snapshot: MatrixSnapshot): string {
  const identity = identityOf(snapshot)

  return identity ? `${identity.userId}|${identity.deviceId}` : ''
}
