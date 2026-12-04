import { setTimeout as delay } from 'node:timers/promises'

import { ATUM_WORK_MODEL, ATUM_WORK_PROVIDER } from '../sidecar/process'

import { pickWorkSubscription } from './plan-capabilities'
import { type OwnerFetch, WORK_PROVIDER_REFRESH, workOwnerSocketUrl } from './provider-config'

const atum = { instanceId: ATUM_WORK_PROVIDER, model: ATUM_WORK_MODEL }
const SUBSCRIBE_ID = '1'
const REFRESH_ID = '2'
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
  let markReady!: () => void
  let markRefresh!: (providers: unknown[] | undefined) => void
  const ready = new Promise<void>(resolve => {markReady = resolve})
  const refresh = new Promise<unknown[] | undefined>(resolve => {markRefresh = resolve})
  let automatic: Selection = atum

  const watch = (url: URL, canRetry: boolean) =>
    new Promise<boolean>(resolve => {
      const socket = new WebSocket(url)
      const viewTimer = setTimeout(markReady, 2_000)
      const refreshTimer = setTimeout(() => {
        if (canRetry) {close()} else {finishRefresh(undefined)}
      }, WORK_PROVIDER_REFRESH.timeoutMs)
      let saved: unknown
      let providers: unknown
      let requestId = 2
      let writing: { id: string; selection: Selection } | undefined
      let defaultWriteAllowed = true
      let streamFinished = false
      let refreshFinished = false
      let closed = false

      const viewReady = () => {
        clearTimeout(viewTimer)
        markReady()
      }

      const finishRefresh = (result: unknown[] | undefined) => {
        clearTimeout(refreshTimer)
        refreshFinished = true
        markRefresh(result)
        if (streamFinished) {close()}
      }

      const close = () => {
        if (closed) {return}
        closed = true
        signal.removeEventListener('abort', close)
        clearTimeout(refreshTimer)
        viewReady()
        socket.close()
        resolve(refreshFinished)
      }

      const request = (id: string, tag: string, payload: object) => {
        socket.send(JSON.stringify({ _tag: 'Request', id, tag, payload, headers: [] }))
      }

      const reconcile = () => {
        if (!defaultWriteAllowed || writing || !Array.isArray(providers)) {return}
        const next = pickWorkSubscription(providers) ?? atum

        if (!sameModel(saved, automatic) || sameModel(saved, next)) {
          viewReady()

          return
        }

        writing = { id: String(++requestId), selection: next }
        request(writing.id, 'server.updateSettings', { patch: { defaultModelSelection: next } })
      }

      signal.addEventListener('abort', close, { once: true })
      socket.addEventListener('open', () => {
        if (signal.aborted || !current()) {return close()}
        request(SUBSCRIBE_ID, 'subscribeServerConfig', { workspaceSnapshotsOnDemand: true, providerCatalogsOnDemand: true })
        request(REFRESH_ID, WORK_PROVIDER_REFRESH.tag, WORK_PROVIDER_REFRESH.payload)
      }, { once: true })
      socket.addEventListener('message', event => {
        if (closed || signal.aborted || !current() || typeof event.data !== 'string' || event.data.length > 4_000_000) {return close()}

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
            if (providersChanged && Array.isArray(providers)) {onProviders?.(providers)}
            reconcile()
          } else if (frame._tag === 'Exit' && frame.requestId === REFRESH_ID) {
            const result = frame.exit?._tag === 'Success' ? frame.exit.value?.providers : undefined
            if (!Array.isArray(result) && canRetry && !refreshFinished) {return close()}
            finishRefresh(Array.isArray(result) ? result : undefined)
          } else if (frame._tag === 'Exit' && writing && frame.requestId === writing.id) {
            if (frame.exit?._tag !== 'Success' || !sameModel(frame.exit.value?.defaultModelSelection, writing.selection)) {
              defaultWriteAllowed = false
              writing = undefined
              viewReady()
              return
            }

            // Keep a concurrent user's selection if the stream already delivered it.
            if (sameModel(saved, automatic)) {saved = writing.selection}
            automatic = writing.selection
            writing = undefined
            reconcile()
          } else if (frame._tag === 'Exit' && frame.requestId === SUBSCRIBE_ID) {
            streamFinished = true
            viewReady()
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
    try {
      for (let attempt = 0; attempt < 2 && !signal.aborted && current(); attempt++) {
        const url = await workOwnerSocketUrl(origin, owner, signal).catch(() => undefined)
        if (signal.aborted || !current()) {return}
        if (url && await watch(url, attempt === 0).catch(() => false)) {return}

        markReady()
        if (attempt === 0 && !signal.aborted && current()) {
          await delay(250, undefined, { signal })
        }
      }
    } finally {
      markReady()
      markRefresh(undefined)
    }
  })().catch(() => undefined)

  return { ready, refresh }
}
