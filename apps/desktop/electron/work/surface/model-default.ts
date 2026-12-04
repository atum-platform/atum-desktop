import { setTimeout as delay } from 'node:timers/promises'

import { ATUM_WORK_MODEL, ATUM_WORK_PROVIDER } from '../sidecar/process'

import { pickWorkSubscription } from './plan-capabilities'
import { type OwnerFetch, WORK_PROVIDER_REFRESH, workOwnerSocketUrl } from './provider-config'

const atum = { instanceId: ATUM_WORK_PROVIDER, model: ATUM_WORK_MODEL }
const SUBSCRIBE_ID = '1'
const REFRESH_ID = '2'
const STARTUP_RETRY_MS = [250, 750, 1_500, 3_000]
const RECONNECT_MAX_MS = 30_000
const HEALTHY_RUN_MS = 60_000
type Selection = typeof atum

function sameModel(value: unknown, expected: Selection): boolean {
  return !!value && typeof value === 'object' && 'instanceId' in value && 'model' in value &&
    value.instanceId === expected.instanceId && value.model === expected.model &&
    (!('options' in value) || (Array.isArray(value.options) && value.options.length === 0))
}

interface Config {
  providers?: unknown
  settings?: { defaultModelSelection?: unknown }
}

interface ConfigEvent {
  type: string
  config?: Config
  payload?: Config
}

interface RpcFrame {
  _tag: string
  requestId?: string
  values?: ConfigEvent[]
  exit?: { _tag: string; value?: { defaultModelSelection?: unknown; providers?: unknown } }
}

/** Refresh and watch the paired owner's native catalog on the same T3 connection. */
export function watchWorkModelDefault(
  origin: string, owner: OwnerFetch, signal: AbortSignal, current: () => boolean, onProviders?: (providers: unknown[]) => void
): { ready: Promise<void>; refresh: Promise<unknown[] | undefined> } {
  let resolveReady!: () => void
  let markRefresh!: (providers: unknown[] | undefined) => void
  const ready = new Promise<void>(resolve => {resolveReady = resolve})
  const refresh = new Promise<unknown[] | undefined>(resolve => {markRefresh = resolve})
  const viewTimer = setTimeout(() => resolveReady(), 2_000)
  const markReady = () => {
    clearTimeout(viewTimer)
    resolveReady()
  }
  const active = () => !signal.aborted && current()
  let automatic: Selection = atum
  let hasConnected = false
  let refreshSettled = false
  const settleRefresh = (result: unknown[] | undefined) => {
    if (refreshSettled) {return}
    refreshSettled = true
    markRefresh(result)
  }

  const watch = (url: URL, retryRefresh: boolean) =>
    new Promise<boolean>(resolve => {
      const socket = new WebSocket(url)
      const refreshTimer = refreshSettled ? undefined : setTimeout(() => {
        if (retryRefresh || !receivedConfig) {close()} else {finishRefresh(undefined)}
      }, WORK_PROVIDER_REFRESH.timeoutMs)
      let saved: unknown
      let providers: unknown
      let requestId = 2
      let writing: { id: string; selection: Selection } | undefined
      let defaultWriteAllowed = true
      let streamFinished = false
      let refreshFinished = refreshSettled
      let receivedConfig = false
      let closed = false

      const finishRefresh = (result: unknown[] | undefined) => {
        if (refreshTimer !== undefined) {clearTimeout(refreshTimer)}
        refreshFinished = true
        settleRefresh(result)
        if (streamFinished) {close()}
      }

      const close = () => {
        if (closed) {return}
        closed = true
        signal.removeEventListener('abort', close)
        if (refreshTimer !== undefined) {clearTimeout(refreshTimer)}
        markReady()
        socket.close()
        resolve(receivedConfig || refreshFinished)
      }

      const request = (id: string, tag: string, payload: object) => {
        socket.send(JSON.stringify({ _tag: 'Request', id, tag, payload, headers: [] }))
      }

      const reconcile = () => {
        if (!defaultWriteAllowed || writing || !Array.isArray(providers)) {return}
        const next = pickWorkSubscription(providers) ?? atum

        if (!sameModel(saved, automatic) || sameModel(saved, next)) {
          markReady()

          return
        }

        writing = { id: String(++requestId), selection: next }
        request(writing.id, 'server.updateSettings', { patch: { defaultModelSelection: next } })
      }

      signal.addEventListener('abort', close, { once: true })
      socket.addEventListener('open', () => {
        if (closed || !active()) {return close()}
        try {
          request(SUBSCRIBE_ID, 'subscribeServerConfig', { workspaceSnapshotsOnDemand: true, providerCatalogsOnDemand: true })
          if (!refreshSettled) {
            request(REFRESH_ID, WORK_PROVIDER_REFRESH.tag, WORK_PROVIDER_REFRESH.payload)
          }
        } catch {
          close()
        }
      }, { once: true })
      socket.addEventListener('message', event => {
        if (closed || !active() || typeof event.data !== 'string' || event.data.length > 4_000_000) {return close()}

        try {
          const frame = JSON.parse(event.data) as RpcFrame

          if (frame._tag === 'Chunk' && frame.requestId === SUBSCRIBE_ID) {
            let providersChanged = false

            for (const update of frame.values ?? []) {
              if (update.type === 'snapshot') {
                saved = update.config?.settings?.defaultModelSelection
                providers = update.config?.providers
                providersChanged = true
              } else if (update.type === 'providerStatuses') {
                providers = update.payload?.providers
                providersChanged = true
              } else if (update.type === 'settingsUpdated') {
                saved = update.payload?.settings?.defaultModelSelection
              }
            }

            socket.send(JSON.stringify({ _tag: 'Ack', requestId: SUBSCRIBE_ID }))
            receivedConfig = true
            hasConnected = true
            if (providersChanged && Array.isArray(providers)) {onProviders?.(providers)}
            reconcile()
          } else if (frame._tag === 'Exit' && frame.requestId === REFRESH_ID) {
            const result = frame.exit?._tag === 'Success' ? frame.exit.value?.providers : undefined
            if (!Array.isArray(result) && !refreshFinished && (retryRefresh || !receivedConfig)) {return close()}
            if (Array.isArray(result)) {hasConnected = true}
            finishRefresh(Array.isArray(result) ? result : undefined)
          } else if (frame._tag === 'Exit' && writing && frame.requestId === writing.id) {
            if (frame.exit?._tag !== 'Success' || !sameModel(frame.exit.value?.defaultModelSelection, writing.selection)) {
              defaultWriteAllowed = false
              writing = undefined
              markReady()
              return
            }

            // Keep a concurrent user's selection if the stream already delivered it.
            if (sameModel(saved, automatic)) {saved = writing.selection}
            automatic = writing.selection
            writing = undefined
            reconcile()
          } else if (frame._tag === 'Exit' && frame.requestId === SUBSCRIBE_ID) {
            streamFinished = true
            markReady()
            if (refreshFinished) {close()}
          }
        } catch {
          close()
        }
      })
      socket.addEventListener('error', close, { once: true })
      socket.addEventListener('close', close, { once: true })
    })

  void (async () => {
    let startupRetry = 0
    let refreshAttempt = 0
    let reconnectMs = STARTUP_RETRY_MS[0]

    try {
      while (active()) {
        const startedAt = Date.now()
        const url = await workOwnerSocketUrl(origin, owner, signal).catch(() => undefined)
        if (!active()) {return}
        const retryRefresh = !refreshSettled && refreshAttempt < STARTUP_RETRY_MS.length
        const connected = Boolean(url && await watch(url, retryRefresh).catch(() => false))

        markReady()
        if (!active()) {return}
        if (!refreshSettled) {
          refreshAttempt++
          if (refreshAttempt > STARTUP_RETRY_MS.length) {settleRefresh(undefined)}
        }
        if (connected && Date.now() - startedAt >= HEALTHY_RUN_MS) {reconnectMs = STARTUP_RETRY_MS[0]}
        // An unreachable startup has a finite retry budget. After a reply, keep recovering the live watch for this owner.
        const wait = hasConnected ? reconnectMs : STARTUP_RETRY_MS[startupRetry++]
        if (wait === undefined) {return}
        if (hasConnected) {reconnectMs = Math.min(RECONNECT_MAX_MS, reconnectMs * 2)}
        await delay(wait, undefined, { signal, ref: false })
      }
    } finally {
      markReady()
      settleRefresh(undefined)
    }
  })().catch(() => undefined)

  return { ready, refresh }
}
