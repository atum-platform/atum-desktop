import {
  openWorkWebSocket,
  type OwnerFetch,
  readWorkProviders,
  workOwnerSocketTarget,
  type WorkSocketTarget
} from '../surface/provider-config'

import type { ProviderUpdateWire } from './coordinator'

/**
 * T3 Work's own RPCs for background plan updates, over the Work owner socket (the same frames
 * `provider-config.ts` and `local-plans.ts` already speak):
 * - `server.refreshProviders` (via `readWorkProviders`): provider snapshots with `versionAdvisory`.
 * - `orchestration.subscribeShell`: the first `snapshot` item lists threads with `providerInstanceId`
 *   and `activeRunId`; the socket closes right after it.
 * - `server.updateProvider` `{ provider, instanceId }`: T3's one-click update (needs `providers:manage`).
 *   Tried on the loopback bootstrap socket first; only an authorization refusal falls back to the
 *   paired owner cookie (`writeOwner`, whose fetch pairs the owner once on a loopback 401).
 */

const SHELL_TIMEOUT_MS = 15_000
/** T3 runs the plan's own installer and verifies it; give it room. */
const UPDATE_TIMEOUT_MS = 10 * 60_000
const MAX_FRAME = 32_000_000
const ACTIVE_RUN_STATUSES = new Set(['preparing', 'queued', 'starting', 'running', 'waiting'])

type Outcome =
  | { kind: 'success'; value: unknown }
  | { kind: 'failure'; unauthorized: boolean }
  | { kind: 'chunk'; values: unknown[] }
  | { kind: 'transport' }

interface Frame {
  _tag?: string
  requestId?: string
  values?: unknown[]
  exit?: { _tag?: string; value?: unknown; cause?: unknown }
}

/** One request on its own socket; for a stream, the first chunk that `accept`s ends it. */
function requestOnce(
  target: WorkSocketTarget,
  tag: string,
  payload: object,
  timeoutMs: number,
  signal: AbortSignal,
  accept?: (values: unknown[]) => boolean
): Promise<Outcome> {
  return new Promise(resolve => {
    if (signal.aborted) {return resolve({ kind: 'transport' })}
    const socket = openWorkWebSocket(target)
    let settled = false

    const finish = (outcome: Outcome) => {
      if (settled) {return}
      settled = true
      clearTimeout(timer)
      signal.removeEventListener('abort', abort)
      resolve(outcome)
      socket.close()
    }

    const abort = () => finish({ kind: 'transport' })
    const timer = setTimeout(abort, timeoutMs)

    signal.addEventListener('abort', abort, { once: true })
    socket.addEventListener('open', () => {
      socket.send(JSON.stringify({ _tag: 'Request', id: '1', tag, payload, headers: [] }))
    }, { once: true })
    socket.addEventListener('message', event => {
      if (typeof event.data !== 'string' || event.data.length > MAX_FRAME) {return finish({ kind: 'transport' })}

      try {
        const frame = JSON.parse(event.data) as Frame

        if (frame.requestId !== '1') {return}

        if (frame._tag === 'Chunk') {
          socket.send(JSON.stringify({ _tag: 'Ack', requestId: '1' }))
          const values = Array.isArray(frame.values) ? frame.values : []

          if (accept?.(values)) {finish({ kind: 'chunk', values })}
        } else if (frame._tag === 'Exit') {
          finish(frame.exit?._tag === 'Success'
            ? { kind: 'success', value: frame.exit.value }
            : { kind: 'failure', unauthorized: JSON.stringify(frame.exit?.cause ?? null).includes('EnvironmentAuthorizationError') })
        }
      } catch {
        finish({ kind: 'transport' })
      }
    })
    socket.addEventListener('error', abort, { once: true })
    socket.addEventListener('close', abort, { once: true })
  })
}

/** Instance IDs whose thread has a run in flight, from a `subscribeShell` snapshot item. */
export function activeInstancesFromShell(values: unknown[]): Set<string> | undefined {
  const item = values.find(each => (each as { kind?: unknown } | null)?.kind === 'snapshot') as
    { snapshot?: { threads?: unknown } } | undefined

  if (!item || !Array.isArray(item.snapshot?.threads)) {return undefined}
  const active = new Set<string>()

  for (const each of item.snapshot.threads) {
    const thread = each as { providerInstanceId?: unknown; activeRunId?: unknown; status?: unknown } | null

    if (typeof thread?.providerInstanceId !== 'string') {continue}

    if ((thread.activeRunId !== null && thread.activeRunId !== undefined) ||
        (typeof thread.status === 'string' && ACTIVE_RUN_STATUSES.has(thread.status))) {
      active.add(thread.providerInstanceId)
    }
  }

  return active
}

export function createProviderUpdateWire(origin: string, readOwner: OwnerFetch, writeOwner: OwnerFetch): ProviderUpdateWire {
  return {
    async check() {
      const providers = await readWorkProviders(origin, readOwner, true)

      return Array.isArray(providers) ? providers : undefined
    },

    async activeInstances(signal) {
      for (const preferBootstrap of readOwner.bootstrapToken ? [true, false] : [false]) {
        const target = await workOwnerSocketTarget(origin, readOwner, signal, preferBootstrap).catch(() => undefined)

        if (!target) {continue}

        const outcome = await requestOnce(target, 'orchestration.subscribeShell', {}, SHELL_TIMEOUT_MS, signal,
          values => values.some(each => (each as { kind?: unknown } | null)?.kind === 'snapshot'))

        if (outcome.kind === 'chunk') {return activeInstancesFromShell(outcome.values)}

        if (target.authMode !== 'bootstrap' || signal.aborted) {return undefined}
      }

      return undefined
    },

    async update(input, signal) {
      const payload = { provider: input.provider, instanceId: input.instanceId }
      const attempts: Array<[OwnerFetch, boolean]> = readOwner.bootstrapToken ? [[readOwner, true], [writeOwner, false]] : [[writeOwner, false]]

      for (const [owner, preferBootstrap] of attempts) {
        const target = await workOwnerSocketTarget(origin, owner, signal, preferBootstrap).catch(() => undefined)

        if (!target) {continue}
        const outcome = await requestOnce(target, 'server.updateProvider', payload, UPDATE_TIMEOUT_MS, signal)

        if (outcome.kind === 'success') {
          const providers = (outcome.value as { providers?: unknown } | undefined)?.providers

          return { ok: true, ...(Array.isArray(providers) ? { providers } : {}) }
        }

        // A real update failure is T3's answer; only a refused bootstrap socket earns the owner-cookie retry.
        const refusedBootstrap = target.authMode === 'bootstrap' &&
          (outcome.kind === 'transport' || (outcome.kind === 'failure' && outcome.unauthorized))

        if (!refusedBootstrap || signal.aborted) {return { ok: false }}
      }

      return { ok: false }
    }
  }
}
