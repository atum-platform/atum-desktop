import { EventEmitter, once } from 'node:events'

import type { IpcMain } from 'electron'
import { describe, expect, it, vi } from 'vitest'
import { WebSocketServer } from 'ws'

import type { MatrixAgentView, MatrixMessage, MatrixRoom, MatrixSnapshot } from '../../shared/matrix'
import { computerTarget, MATRIX_AGENT_COMPUTER_IPC as ipc } from '../../shared/matrix-agent-computer'
import { MATRIX_ASSISTANT_ROOM_TYPE } from '../../shared/matrix-assistant-room'
import { createMatrixSnapshotEncoder } from '../../shared/matrix-snapshot-lanes'

import watchFrame from './__fixtures__/agent-screen/watch.json'
import { registerMatrixAgentComputerIpc } from './agent-computer'
import type { MatrixCloudAgentMacRole } from './cloud-agent-placement'
import { runMatrixHermesTurn } from './hermes-turn'
import { requireMatrixCaller } from './ipc-policy'

const { agentPrincipal, ownerPrincipal, accessToken } = watchFrame
const owner = { userId: '@owner:test', deviceId: 'DEVICE' }

const agent: MatrixAgentView = {
  principal: agentPrincipal, userId: '@agent:test', ready: true, atumModel: true,
  isDefault: true, hermes: 'ready', answering: 'cloud'
}

const target = { roomId: '!private:test', agentPrincipal, threadId: '', eventId: '$question' }

const question: MatrixMessage = {
  id: target.eventId, sender: owner.userId, body: 'Question', own: true, timestamp: 1, encrypted: true,
  pending: false, failed: false, attachment: false, decryptionFailed: false
}

const stamp = {
  ownerEventId: target.eventId, instance: 'a'.repeat(64), authorityEpoch: '17',
  admissionId: 'admission', executionGeneration: 2
}

const turn = { op: 'turn', stamp }
const running = { op: 'terminal', stamp, toolId: 'tool', seq: 1, state: 'running', command: 'echo [REDACTED]' }

const completed = {
  ...running, seq: 2, state: 'completed', output: '[REDACTED]', exitCode: 0, truncated: false
}

const id = 'dddddddd-aaaa-4bbb-8ccc-abcdef123456'

class Socket extends EventTarget {
  close = vi.fn()
  send = vi.fn()
  reply(value: unknown) {
    this.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(value) }))
  }
}

function setup(loopback = false) {
  const room: MatrixRoom = {
    id: target.roomId, name: 'Private', assistant: true, membership: 'join',
    encrypted: true, roomType: MATRIX_ASSISTANT_ROOM_TYPE, agentPrincipal,
    participants: [owner, agent].map(({ userId }) => ({ userId, membership: 'join' }))
  }

  const snapshot: MatrixSnapshot = {
    state: 'ready', identity: { ...owner }, rooms: [room], roomId: room.id, agents: [{ ...agent }],
    messages: [{ ...question }], error: null
  }

  const handle = vi.fn()
  const on = vi.fn()

  const sender = Object.assign(new EventEmitter(), {
    mainFrame: { url: 'app://owner' }, isDestroyed: () => false, send: vi.fn()
  })

  const event = { sender, senderFrame: sender.mainFrame }
  const sockets: Socket[] = []

  const dial = vi.fn(() => {
    const socket = new Socket()
    sockets.push(socket)
    queueMicrotask(() => socket.dispatchEvent(new Event('open')))

    return socket as unknown as WebSocket
  })

  const session = { scope: 'account:1', device: { ...owner }, cloudRoute: true, role: 'standby' as MatrixCloudAgentMacRole | undefined }
  const credentials = vi.fn(async () => ({ ...owner, ownerPrincipal, accessToken }))

  const service = registerMatrixAgentComputerIpc({ handle, on } as unknown as IpcMain, {
    assertSender: incoming => requireMatrixCaller(incoming, sender as unknown as Electron.WebContents, 'app://owner'),
    scope: () => session.scope, snapshot: () => snapshot, device: () => session.device, placement: () => session,
    dial: loopback ? undefined : dial, credentials
  })

  const watch = handle.mock.calls.find(([name]) => name === ipc.watch)![1]
  const read = handle.mock.calls.find(([name]) => name === ipc.read)![1]
  const close = on.mock.calls.find(([name]) => name === ipc.close)![1]

  const open = async (input = target, streamId = id) => {
    expect(watch(event, streamId, input)).toBe(true)
    await Promise.resolve()
    await Promise.resolve()

    return sockets.at(-1)!
  }

  return { room, snapshot, session, service, credentials, sender, event, dial, open, watch,
    read: (streamId = id) => read(event, streamId), close: () => close(event, id) }
}

describe('Computer private owner activity', () => {
  it('uses the configured hub activity path and JSON text framing over a real loopback socket', async () => {
    const hub = new WebSocketServer({ host: '127.0.0.1', port: 0, path: '/v1/activity' })
    const f = setup(true)

    try {
      await once(hub, 'listening')
      const address = hub.address()

      if (!address || typeof address === 'string') {throw new Error('loopback unavailable')}
      vi.stubEnv('ATUM_DEVICE_HUB_URL', `ws://127.0.0.1:${address.port}/v1`)
      let request: unknown
      hub.once('connection', peer => {
        peer.once('message', (data, binary) => {
          if (binary) {return}
          request = JSON.parse(data.toString())
          peer.send(JSON.stringify(turn))
          peer.send(JSON.stringify(running))
          peer.send(JSON.stringify(completed))
        })
      })
      expect(f.watch(f.event, id, target)).toBe(true)
      await vi.waitFor(() => expect(f.read().state).toBe('complete'))
      expect(request).toEqual({
        op: 'activity', accessToken, ownerPrincipal, agentPrincipal, deviceId: owner.deviceId,
        roomId: target.roomId, threadId: '', ownerEventId: question.id
      })
      f.room.participants!.push({ userId: '@third:test', membership: 'join' })
      f.service.reconcile()
      await vi.waitFor(() => expect(hub.clients.size).toBe(0))
      expect(f.read().state).toBe('unavailable')
    } finally {
      f.service.stop()

      for (const peer of hub.clients) {peer.terminate()}
      hub.close()
      vi.unstubAllEnvs()
    }
  })

  it('uses a separate device-bound activity socket, only accepts independently stamped, ordered frames, and never pushes content', async () => {
    const f = setup()
    const socket = await f.open()
    expect(JSON.parse(socket.send.mock.calls[0][0])).toEqual({
      op: 'activity', accessToken, ownerPrincipal, agentPrincipal, deviceId: owner.deviceId,
      roomId: target.roomId, threadId: '', ownerEventId: question.id
    })
    socket.reply(completed)
    expect(f.read()).toEqual({ state: 'waiting' })
    socket.reply(turn)
    socket.reply(running)

    for (const change of [
      { ownerEventId: '$other' }, { instance: 'b'.repeat(64) }, { authorityEpoch: '18' }, { admissionId: 'other' },
      { executionGeneration: 1 }
    ]) {
      socket.reply({ ...completed, stamp: { ...stamp, ...change } })
      expect(f.read()).toEqual({ state: 'running', command: running.command })
    }

    socket.reply(completed)
    socket.reply(running)
    expect(f.read()).toEqual({
      state: 'complete', command: running.command, output: completed.output, exitCode: 0, truncated: false
    })
    expect(JSON.stringify(f.sender.send.mock.calls)).not.toContain('REDACTED')
    expect(JSON.stringify(createMatrixSnapshotEncoder('ui').full(f.snapshot))).not.toContain('REDACTED')
    expect(f.read('other')).toEqual({ state: 'unavailable' })
    f.close()
    expect(socket.close).toHaveBeenCalledOnce()
    expect(f.read()).toEqual({ state: 'unavailable' })
  })

  it('publishes labels through the real Hermes projection and snapshot lanes, never the command or Computer output', async () => {
    const f = setup()
    const socket = await f.open()
    socket.reply(turn)
    socket.reply(completed)
    expect(f.read().command).toBe(running.command)
    const encoder = createMatrixSnapshotEncoder('ui')
    const emitted: unknown[] = [encoder.full(f.snapshot)]
    const context = 'echo token=synthetic-private'
    let emit!: Parameters<Parameters<typeof runMatrixHermesTurn>[0]['onAny']>[0]

    const pending = runMatrixHermesTurn({
      onAny(callback) {
        emit = callback

        return () => {}
      },
      onState(callback) {
        callback('open')

        return () => {}
      },
      async request<T>(method: string) {
        return (method === 'session.create' ? { session_id: 'own', stored_session_id: 'stored', async_delivery: false }
          : method === 'config.get' ? { value: 'all' } : { status: 'streaming' }) as T
      }
    }, {
      invocationId: 'fence', text: 'Question', workspace: '/disposable',
      onActivity: activity => {
        const row = { ...activity, roomId: target.roomId }
        emitted.push(encoder.encode({ ...f.snapshot, hermesActivity: row, agentTurns: [{ roomId: target.roomId, activity: row }] }))
      }
    })

    await vi.waitFor(() => expect(emit).toBeTypeOf('function'))

    for (const name of ['terminal', 'execute_code']) {
      emit({ type: 'tool.start', session_id: 'own', payload: { name, context, args: { command: context } } })
      emit({ type: 'tool.complete', session_id: 'own', payload: { name, result: context } })
    }

    emit({ type: 'message.complete', session_id: 'own', payload: { text: 'done', status: 'complete' } })
    emit({ type: 'session.info', session_id: 'own', payload: { running: false, stored_session_id: 'stored' } })
    await pending
    expect(encoder.last()?.hermesActivity?.tools).toEqual([
      { name: 'Terminal', state: 'complete', summary: 'Completed' },
      { name: 'Run code', state: 'complete', summary: 'Completed' }
    ])
    expect(JSON.stringify(emitted)).toContain('Running')
    expect(JSON.stringify(emitted)).not.toMatch(/synthetic-private|REDACTED|detail/u)
    f.close()
  })

  it('clears on a gap or new turn, refuses late and pre-claim replay, then accepts the new admission', async () => {
    const f = setup()
    const first = await f.open()
    first.reply(turn)
    first.reply(completed)
    first.reply({ op: 'unavailable' })
    first.reply({ ...running, seq: 3 })
    expect(f.read()).toEqual({ state: 'unavailable' })
    first.reply(turn)
    first.reply(completed)
    expect(f.read()).toEqual({ state: 'waiting' })
    first.reply({ ...completed, seq: 4 })
    expect(f.read().state).toBe('complete')
    f.snapshot.messages.push({ ...question, id: '$next' })
    f.service.reconcile()
    expect(first.close).toHaveBeenCalledOnce()
    const second = await f.open({ ...target, eventId: '$next' })
    second.reply({ op: 'unavailable' })
    first.reply(completed)
    second.reply(completed)
    expect(f.read()).toEqual({ state: 'unavailable' })
    const next = { ...stamp, ownerEventId: '$next', admissionId: 'next', executionGeneration: 3 }
    second.reply({ op: 'turn', stamp: next })
    second.reply(completed)
    expect(f.read()).toEqual({ state: 'waiting' })
    second.reply({ ...completed, stamp: next, seq: 5, command: 'pwd' })
    expect(f.read().command).toBe('pwd')
    second.reply({ op: 'turn', stamp: { ...next, instance: 'c'.repeat(64) } })
    expect(f.read()).toEqual({ state: 'disconnected' })
    f.service.stop()
  })

  it.each(['membership', 'partial', 'company', 'generation', 'device', 'agent', 'room', 'role', 'owner', 'quit'])(
    'clears and revokes on %s changes before a queued delivery', async reason => {
      const f = setup()
      const socket = await f.open()
      socket.reply(turn)
      socket.reply(running)
      expect(f.read().state).toBe('running')

      if (reason === 'membership') {f.room.participants!.push({ userId: '@other:test', membership: 'join' })}

      if (reason === 'partial') {f.room.membersPartial = true}

      if (reason === 'company') {f.room.companyPrivateCosBound = true}

      if (reason === 'generation') {f.session.scope = 'account:2'}

      if (reason === 'device') {f.session.device.deviceId = 'WRONG'}

      if (reason === 'agent') {f.snapshot.agents = []}

      if (reason === 'room') {f.snapshot.roomId = '!other:test'}

      if (reason === 'role') {f.session.role = 'answering'}

      if (reason === 'owner') {f.snapshot.identity = undefined}

      if (reason === 'quit') {f.service.stop()}

      if (reason === 'generation') {f.service.reconcile()}
      socket.reply(completed)
      expect(socket.close).toHaveBeenCalledOnce()
      expect(f.sender.send).toHaveBeenLastCalledWith(ipc.change, id, true)
      expect(f.read()).toEqual({ state: 'unavailable' })
    })

  it('refuses a foreign caller, sender, room, thread, event, device and incomplete membership before dialing', async () => {
    const f = setup()
    expect(() => f.watch({ ...f.event, senderFrame: {} }, id, target)).toThrow('matrix_ipc_denied')

    for (const patch of [{ roomId: '!other:test' }, { agentPrincipal: 'other' }, { threadId: '$wrong' },
      { eventId: '$wrong' }, { accessToken: 'forged' }]) {
      expect(f.watch(f.event, id, { ...target, ...patch })).toBe(false)
    }

    for (const patch of [{ sender: '@other:test' }, { pending: true }, { inThread: true }, { redacted: true }]) {
      f.snapshot.messages = [question, { ...question, ...patch } as MatrixMessage]
      expect(f.watch(f.event, id, target)).toBe(false)
    }

    f.snapshot.messages = [question]
    f.room.membersPartial = true
    expect(f.watch(f.event, id, target)).toBe(false)
    delete f.room.membersPartial
    f.credentials.mockResolvedValueOnce({ ...owner, deviceId: 'foreign', ownerPrincipal, accessToken })
    await f.open()
    expect(f.dial).not.toHaveBeenCalled()
    expect(f.read().state).toBe('unavailable')
  })

  it('requires a current authenticated roster match for an untyped signup room', async () => {
    const f = setup()
    Object.assign(f.room, {
      roomType: undefined, plainAgent: true, encrypted: false, managedSignupRoom: true,
      joinRule: 'invite', historyVisibility: 'joined'
    })
    expect(f.watch(f.event, id, target)).toBe(false)
    f.snapshot.agents![0].managedSignupRoomId = f.room.id
    const socket = await f.open()
    socket.reply(turn)
    socket.reply(running)
    expect(f.read().state).toBe('running')
    f.snapshot.agents![0].managedSignupRoomId = null
    f.service.reconcile()
    expect(f.read()).toEqual({ state: 'unavailable' })
  })

  it('binds the exact thread and does not dial if the owner changes during credential acquisition', async () => {
    const f = setup()
    f.snapshot.messages = [{ ...question, inThread: true, flatThreadRootId: '$root' }]
    const threaded = { ...target, threadId: '$root' }
    expect(computerTarget(f.snapshot, agent)).toEqual(threaded)
    expect(f.watch(f.event, id, target)).toBe(false)
    const socket = await f.open(threaded)
    expect(JSON.parse(socket.send.mock.calls[0][0]).threadId).toBe('$root')
    f.close()
    f.watch(f.event, id, threaded)
    f.session.scope = 'other'
    await Promise.resolve()
    expect(f.dial).toHaveBeenCalledOnce()
    expect(f.read().state).toBe('unavailable')
  })

  it('keeps Mac answers off the cloud even for a cloud roster row', async () => {
    const f = setup()
    f.session.role = 'answering'
    await f.open()
    expect(f.read()).toEqual({ state: 'unsupported' })
    f.room.participants!.push({ userId: '@third:test', membership: 'join' })
    f.service.reconcile()
    expect(f.read()).toEqual({ state: 'unavailable' })
    expect(f.credentials).not.toHaveBeenCalled()
    expect(f.dial).not.toHaveBeenCalled()
  })

  it('closes on a renderer reload, leaving nested-frame navigation alone', async () => {
    const f = setup()
    const socket = await f.open()
    socket.reply(turn)
    socket.reply(completed)
    f.sender.emit('did-start-navigation', { isMainFrame: false, isSameDocument: false })
    expect(f.read().state).toBe('complete')
    f.sender.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false })
    expect(f.read().state).toBe('unavailable')
    expect(socket.close).toHaveBeenCalledOnce()
  })

  it.each(['extra', 'oversized', 'partial', 'binary', 'lost', 'epoch', 'instance'])('fails closed on %s frames or lost streams', async kind => {
    const f = setup()
    const socket = await f.open()
    socket.reply(turn)
    socket.reply(running)

    if (kind === 'extra') {socket.reply({ ...completed, args: { raw: true } })}

    if (kind === 'oversized') {socket.reply({ ...completed, output: 'é'.repeat(32769) })}

    if (kind === 'partial') {socket.reply({ ...completed, stamp: { ...stamp, admissionId: undefined } })}

    if (kind === 'binary') {socket.dispatchEvent(new MessageEvent('message', { data: new ArrayBuffer(1) }))}

    if (kind === 'epoch') {socket.reply({ ...turn, stamp: { ...stamp, authorityEpoch: 'invalid' } })}

    if (kind === 'instance') {socket.reply({ ...turn, stamp: { ...stamp, instance: 'A'.repeat(64) } })}

    if (kind === 'lost') {socket.dispatchEvent(new Event('close'))}
    expect(f.read()).toEqual({ state: 'disconnected' })
    socket.reply(completed)
    expect(f.read()).toEqual({ state: 'disconnected' })
    f.service.stop()
  })

  it.each(['silent', 'pre-bind tool'])('times out an open activity socket without a bind reply (%s)', async kind => {
    vi.useFakeTimers()
    try {
      const f = setup()
      const socket = await f.open()
      expect(socket.send).toHaveBeenCalledOnce()
      if (kind === 'pre-bind tool') {socket.reply(running)}
      await vi.advanceTimersByTimeAsync(26_999)
      expect(f.read()).toEqual({ state: 'waiting' })
      await vi.advanceTimersByTimeAsync(1)
      expect(socket.close).toHaveBeenCalledOnce()
      socket.reply(turn)
      expect(f.read()).toEqual({ state: 'disconnected' })
      f.service.stop()
    } finally {
      vi.useRealTimers()
    }
  })

  it.each(['turn', 'unavailable'])('keeps an idle activity socket alive after %s', async reply => {
    vi.useFakeTimers()
    try {
      const f = setup()
      const socket = await f.open()

      socket.reply(reply === 'turn' ? turn : { op: 'unavailable' })
      await vi.advanceTimersByTimeAsync(600_000)
      expect(f.read()).toEqual({ state: reply === 'turn' ? 'waiting' : 'unavailable' })
      expect(socket.close).not.toHaveBeenCalled()

      if (reply === 'unavailable') {socket.reply(turn)}
      socket.reply(running)
      expect(f.read()).toEqual({ state: 'running', command: running.command })
      f.service.stop()
    } finally {
      vi.useRealTimers()
    }
  })

  it('still disconnects after 27s when the activity socket never opens', async () => {
    vi.useFakeTimers()
    try {
      const f = setup()
      const stalled = new Socket()
      f.dial.mockImplementationOnce(() => stalled as unknown as WebSocket)
      expect(f.watch(f.event, id, target)).toBe(true)
      await Promise.resolve()

      await vi.advanceTimersByTimeAsync(26_999)
      expect(f.read()).toEqual({ state: 'waiting' })
      expect(stalled.close).not.toHaveBeenCalled()

      await vi.advanceTimersByTimeAsync(1)
      expect(f.read()).toEqual({ state: 'disconnected' })
      expect(stalled.close).toHaveBeenCalledOnce()
      f.service.stop()
    } finally {
      vi.useRealTimers()
    }
  })

  it.each([1006, 1008, 1011, 1012, 1013])(
    'transitions to disconnected on transient close code %i and fetches fresh credentials on re-watch',
    async code => {
      const f = setup()
      const first = await f.open()
      first.reply(turn)
      first.reply(running)
      expect(f.read()).toEqual({ state: 'running', command: running.command })

      first.dispatchEvent(Object.assign(new Event('close'), { code, wasClean: false }))
      expect(f.read()).toEqual({ state: 'disconnected' })

      const second = await f.open(target, 'eeeeeeee-aaaa-4bbb-8ccc-abcdef123456')
      expect(f.credentials).toHaveBeenCalledTimes(2)
      second.reply(turn)
      second.reply(completed)
      expect(f.read('eeeeeeee-aaaa-4bbb-8ccc-abcdef123456').state).toBe('complete')
      f.service.stop()
    }
  )
})
