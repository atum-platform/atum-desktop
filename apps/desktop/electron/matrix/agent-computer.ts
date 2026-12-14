import type { IpcMain, IpcMainEvent, IpcMainInvokeEvent } from 'electron'
import { z } from 'zod'

import type { MatrixIdentity, MatrixSnapshot } from '../../shared/matrix'
import {
  type ComputerStage,
  type ComputerTarget,
  computerTarget,
  MATRIX_AGENT_COMPUTER_IPC as ipc
} from '../../shared/matrix-agent-computer'

import { matrixCloudAgentAnswersInCloud, type MatrixCloudAgentMacRole } from './cloud-agent-placement'
import { deviceHubUrl } from './device/connection'

const limit = 64 * 1024
const bounded = z.string().max(limit).refine(text => Buffer.byteLength(text) <= limit)
const opaque = z.string().min(1).max(1024)
const positive = z.number().int().positive().safe()

const stamp = z.strictObject({
  ownerEventId: opaque,
  instance: z.string().regex(/^[a-f0-9]{64}$/u),
  authorityEpoch: opaque.regex(/^[0-9]+$/u),
  admissionId: opaque,
  executionGeneration: positive
})

const tool = { op: z.literal('terminal'), stamp, seq: positive, toolId: opaque, command: bounded }

const frame = z.union([
  z.strictObject({ op: z.literal('unavailable') }),
  z.strictObject({ op: z.literal('turn'), stamp }),
  z.strictObject({ ...tool, state: z.literal('running') }),
  z.strictObject({
    ...tool, state: z.literal('completed'), output: bounded, exitCode: z.number().int().safe().nullable(), truncated: z.boolean()
  })
])

const request = z.strictObject({ roomId: opaque, agentPrincipal: opaque, eventId: opaque, threadId: z.string().max(512) })
const unavailable = { state: 'unavailable' } as const

interface ComputerOptions {
  assertSender(event: IpcMainEvent | IpcMainInvokeEvent): void
  scope(): string | undefined
  snapshot(): MatrixSnapshot
  device(): MatrixIdentity | null
  placement(target: ComputerTarget): { cloudRoute: boolean; role: MatrixCloudAgentMacRole | undefined } | undefined
  credentials(target: ComputerTarget): Promise<MatrixIdentity & { ownerPrincipal: string; accessToken: string }>
  dial?: () => WebSocket
}

/** One selected owner window, one socket, one latest command. Changes carry no content:
 * even a queued notification must pass a fresh native read before anything can paint. */
export function registerMatrixAgentComputerIpc(main: IpcMain, options: ComputerOptions) {
  const dial = options.dial ?? (() => new WebSocket(`${deviceHubUrl(process.env.ATUM_DEVICE_HUB_URL)}/activity`))

  let current: {
    id: string
    valid(): boolean
    read(): ComputerStage
    stop(): void
  } | undefined

  const reconcile = () => {
    if (current && !current.valid()) {current.stop()}
  }

  main.handle(ipc.read, (event, id: unknown) => {
    options.assertSender(event)
    reconcile()

    return current && current.id === id ? current.read() : unavailable
  })

  main.on(ipc.close, (event, id: unknown) => {
    try {options.assertSender(event)} catch {return}

    if (current && current.id === id) {current.stop()}
  })

  main.handle(ipc.watch, (event, id: unknown, raw: unknown) => {
    options.assertSender(event)
    const parsed = request.safeParse(raw)

    if (!parsed.success || typeof id !== 'string' || !/^[0-9a-f-]{36}$/u.test(id)) {return false}

    const target = parsed.data
    const { sender, senderFrame } = event

    const binding = () => {
      try {
        if (sender.isDestroyed() || sender.mainFrame !== senderFrame) {return}
        options.assertSender(event)
        const scope = options.scope()
        const owner = options.device()
        const snapshot = options.snapshot()
        const agent = snapshot.agents?.find(each => each.principal === target.agentPrincipal)

        if (!scope || !owner || !agent || owner.userId !== snapshot.identity?.userId ||
            owner.deviceId !== snapshot.identity.deviceId) {return}

        const source = computerTarget(snapshot, agent)

        if (!source || source.roomId !== target.roomId || source.threadId !== target.threadId ||
            source.eventId !== target.eventId) {return}

        const placement = options.placement(target)

        if (!placement) {return}

        return {
          key: JSON.stringify([scope, owner.userId, owner.deviceId, agent.userId, placement.cloudRoute, placement.role]),
          owner, cloud: matrixCloudAgentAnswersInCloud(placement)
        }
      } catch {return}
    }

    const initial = binding()

    if (!initial) {return false}
    current?.stop()
    let stage: ComputerStage = { state: initial.cloud ? 'waiting' : 'unsupported' }
    let socket: WebSocket | undefined
    let timer: ReturnType<typeof setTimeout> | undefined
    let accepted: string | undefined
    let bound = false
    let sequence = 0
    let running: string | undefined

    const notify = (clear: boolean) => {
      try {
        if (!sender.isDestroyed() && sender.mainFrame === senderFrame) {sender.send(ipc.change, id, clear)}
      } catch { /* Window teardown. */ }
    }

    const navigate = (details: { isMainFrame: boolean; isSameDocument: boolean }) => {
      if (details.isMainFrame && !details.isSameDocument) {stop()}
    }

    const stop = () => {
      if (current !== watch) {return}
      current = undefined
      stage = unavailable
      clearTimeout(timer)
      timer = undefined
      sender.off('destroyed', stop)
      sender.off('render-process-gone', stop)
      sender.off('did-start-navigation', navigate)
      socket?.close()
      notify(true)
    }

    const watch = { id, valid: () => binding()?.key === initial.key, read: () => stage, stop }
    current = watch
    sender.once('destroyed', stop)
    sender.once('render-process-gone', stop)
    sender.on('did-start-navigation', navigate)

    if (!initial.cloud) {return true}

    const live = () => {
      if (current !== watch) {return false}
      reconcile()

      return current === watch && stage.state !== 'disconnected'
    }

    const disconnect = () => {
      if (!live()) {return}
      clearTimeout(timer)
      timer = undefined
      stage = { state: 'disconnected' }
      socket?.close()
      notify(true)
    }

    // Handshake timeout only: cleared once the socket opens and sends the activity bind frame.
    timer = setTimeout(disconnect, 27_000)
    void options.credentials(target).then(grant => {
      if (!live()) {return}

      if (grant.userId !== initial.owner.userId || grant.deviceId !== initial.owner.deviceId ||
          !grant.accessToken || !grant.ownerPrincipal) {
        stop()

        return
      }

      const stream = dial()
      socket = stream
      stream.addEventListener('open', () => {
        if (!live()) {return}

        try {
          stream.send(JSON.stringify({
            op: 'activity', accessToken: grant.accessToken, ownerPrincipal: grant.ownerPrincipal,
            agentPrincipal: target.agentPrincipal, deviceId: grant.deviceId, roomId: target.roomId,
            threadId: target.threadId, ownerEventId: target.eventId
          }))
          clearTimeout(timer)
          timer = undefined
        } catch {disconnect()}
      }, { once: true })
      stream.addEventListener('error', disconnect, { once: true })
      stream.addEventListener('close', disconnect, { once: true })
      stream.addEventListener('message', message => {
        if (!live()) {return}

        try {
          // Two UTF-8 fields, each possibly JSON escaped, plus bounded metadata.
          if (typeof message.data !== 'string' || message.data.length > 13 * limit) {
            disconnect()

            return
          }

          const value = frame.parse(JSON.parse(message.data))
          clearTimeout(timer)
          timer = undefined

          if (value.op === 'unavailable') {
            bound = false
            running = undefined
            stage = unavailable
            notify(true)

            return
          }

          // Key order is canonical after the strict stamp schema above. Only a turn
          // control may establish authority, never a replayed tool event.
          const key = JSON.stringify(value.stamp)

          if (value.stamp.ownerEventId !== target.eventId || (accepted && key !== accepted)) {
            if (value.op === 'turn') {disconnect()}

            return
          }

          if (value.op === 'turn') {
            accepted = key
            bound = true
            running = undefined
            stage = { state: 'waiting' }
            notify(true)

            return
          }

          if (!bound || !accepted || value.seq <= sequence) {return}
          sequence = value.seq

          if (value.state === 'running') {
            running = value.toolId
            stage = { state: 'running', command: value.command }
          } else {
            if (running && running !== value.toolId) {return}
            stage = {
              state: 'complete', command: value.command, output: value.output,
              exitCode: value.exitCode, truncated: value.truncated
            }
          }

          notify(false)
        } catch {disconnect()}
      })
    }).catch(disconnect)

    return true
  })

  return { reconcile, stop: () => current?.stop() }
}
