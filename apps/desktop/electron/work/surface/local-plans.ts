import { z } from 'zod'

import {
  classifyWorkLocalPlanFailure,
  isWorkLocalPlan,
  WORK_LOCAL_PLANS,
  type WorkLocalPlan,
  type WorkLocalPlanActionCode,
  type WorkLocalPlanAuthAction,
  workLocalPlanInteractionRequiresUserAction,
  type WorkLocalPlanStates
} from '../../../shared/work-local-plans'

import { nativeProvider } from './plan-capabilities'
import { type OwnerFetch, workOwnerSocketUrl } from './provider-config'

const nativeStatus = nativeProvider.omit({ models: true }).partial({ status: true }).extend({
  usageLimits: z.object({ windows: z.array(z.object({ id: z.string(), label: z.string() })) }).optional()
})

export function projectLocalPlanStates(providers: unknown): WorkLocalPlanStates {
  if (!Array.isArray(providers)) {
    return { readError: 'read_failed' }
  }

  const states: WorkLocalPlanStates = {}

  for (const value of providers) {
    const parsed = nativeStatus.safeParse(value)

    if (!parsed.success) {continue}

    const { instanceId, driver, enabled, installed, status, auth, usageLimits } = parsed.data

    if (!isWorkLocalPlan(instanceId) || driver !== WORK_LOCAL_PLANS[instanceId].driver || !enabled || status === 'disabled') {continue}
    if (installed && (status === 'error' || auth.status === 'unknown')) {continue}

    const state = !installed ? 'not_installed'
      : auth.status === 'authenticated' && auth.type !== 'api_key' && auth.type !== 'apiKey' ? 'ready' : 'signed_out'
    const allowance = instanceId === 'openrouter-free'
      ? usageLimits?.windows.find(window => window.id === 'openrouter-free-daily')?.label
      : undefined

    states[instanceId] = { state, ...(allowance && /^\d+ free requests left today$/u.test(allowance) ? { allowance } : {}) }
  }

  if (Object.keys(states).length < Object.keys(WORK_LOCAL_PLANS).length) {states.readError = 'read_failed'}
  return states
}

interface AuthFrame {
  _tag: string
  requestId: string
  exit?: { _tag: string; value?: AuthState; cause?: unknown }
  values?: AuthState[]
}

interface AuthState {
  instanceId: string
  phase: string
  flowId?: string | null
  message?: unknown
  interaction?: unknown
}

/**
 * Use the Work owner session for both the native sign-in request and its progress stream.
 * Returns `undefined` on verified success, or a closed `WorkLocalPlanActionCode` on non-success:
 * never leaks raw English messages, URLs, or credentials, and never claims `cancelled` unless
 * Work explicitly emitted `phase: 'cancelled'` for this flow.
 */
export async function setupWorkLocalPlan(
  origin: string,
  owner: OwnerFetch,
  plan: WorkLocalPlan,
  action: WorkLocalPlanAuthAction,
  signal: AbortSignal
): Promise<WorkLocalPlanActionCode | void> {
  if (signal.aborted) {
    return 'unavailable'
  }

  let url: URL | undefined

  try {
    url = await workOwnerSocketUrl(origin, owner, signal)
  } catch (error) {
    return signal.aborted ? 'unavailable' : classifyWorkLocalPlanFailure(error)
  }

  if (!url || signal.aborted) {
    return 'unavailable'
  }

  return new Promise<WorkLocalPlanActionCode | void>(resolve => {
    const socket = new WebSocket(url)
    let flowId: string | undefined
    let finished = false

    const methodId = action === 'setup-google' ? 'google' : action === 'setup-github' ? 'github' : undefined
    const send = (id: string, tag: string, method?: string) => socket.send(JSON.stringify({
      _tag: 'Request', id, tag, payload: { instanceId: plan, ...(method ? { methodId: method } : {}) }, headers: []
    }))
    const finish = (code?: WorkLocalPlanActionCode) => {
      if (finished) {return}
      finished = true
      clearTimeout(timer)
      signal.removeEventListener('abort', onAbort)
      socket.close()
      resolve(code)
    }
    const onAbort = () => finish('unavailable')
    const onDisconnect = () => finish(signal.aborted ? 'unavailable' : 'failed')
    const timer = setTimeout(() => finish('failed'), 310_000)

    signal.addEventListener('abort', onAbort, { once: true })
    socket.addEventListener('open', () => send('1', action === 'logout' ? 'provider.auth.logout' : 'provider.auth.start', methodId), { once: true })
    socket.addEventListener('message', event => {
      if (finished) {return}
      try {
        const frame = JSON.parse(event.data as string) as AuthFrame

        if (frame._tag === 'Exit' && frame.requestId === '1') {
          const state = frame.exit?.value

          if (frame.exit?._tag !== 'Success' || state?.instanceId !== plan) {
            return finish(classifyWorkLocalPlanFailure(frame.exit?.cause))
          }

          if (state.phase === 'failed') {
            return finish(classifyWorkLocalPlanFailure(state.message))
          }

          if (action === 'logout') {
            return finish()
          }

          if (state.phase === 'succeeded') {
            return finish()
          }

          if (state.phase === 'cancelled') {
            return finish('cancelled')
          }

          if (state.phase === 'waiting' && workLocalPlanInteractionRequiresUserAction(state.interaction)) {
            return finish('user_action_required')
          }

          if (!state.flowId) {
            return finish('failed')
          }

          flowId = state.flowId
          send('2', 'provider.auth.subscribe')
        } else if (frame._tag === 'Chunk' && frame.requestId === '2') {
          socket.send(JSON.stringify({ _tag: 'Ack', requestId: '2' }))

          for (const state of frame.values ?? []) {
            if (state.instanceId !== plan || state.flowId !== flowId) {continue}
            if (state.phase === 'succeeded') {return finish()}
            if (state.phase === 'cancelled') {return finish('cancelled')}
            if (state.phase === 'waiting' && workLocalPlanInteractionRequiresUserAction(state.interaction)) {
              return finish('user_action_required')
            }
            if (state.phase === 'failed') {return finish(classifyWorkLocalPlanFailure(state.message))}
          }
        } else if (frame._tag === 'Exit' && frame.requestId === '2') {
          finish(signal.aborted ? 'unavailable' : 'failed')
        }
      } catch {
        finish('failed')
      }
    })
    socket.addEventListener('error', onDisconnect, { once: true })
    socket.addEventListener('close', onDisconnect, { once: true })
  })
}
