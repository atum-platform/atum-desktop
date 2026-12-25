import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { beats, kindsSent, macApp } from './app.fixture'
import { HomeToolError } from './home-tool'
import { AgentHomeJournal } from './journal'
import { cancelMove, createWorld, requestMove } from './world.fixture'

describe('the model assembled for the app', () => {
  it('moves an agent between two Macs and back through the same objects the app builds', async () => {
    const w = await createWorld({ at: 'a' })
    const a = macApp(w, w.a)
    const b = macApp(w, w.b)
    await beats(w, [a, b], 2)

    expect(a.app.isHeld(w.agent) || b.app.isHeld(w.agent)).toBe(false)
    await requestMove(w, w.b)
    await beats(w, [a, b])

    expect(w.stub.placement(w.agent).location).toEqual({ kind: 'mac', deviceServiceId: w.b.deviceServiceId })
    expect(a.app.isHeld(w.agent)).toBe(true)
    expect(b.app.isHeld(w.agent)).toBe(false)

    await requestMove(w, w.a)
    await beats(w, [a, b])

    expect(w.stub.placement(w.agent).location).toEqual({ kind: 'mac', deviceServiceId: w.a.deviceServiceId })
    expect(a.app.isHeld(w.agent)).toBe(false)
    expect(b.app.isHeld(w.agent)).toBe(true)
    expect(a.changes()).toBeGreaterThan(0)
  })

  it('keeps the answering lease for the drain and the checkpoint, and gives it up only when the move is over', async () => {
    const w = await createWorld({ at: 'a' })
    const a = macApp(w, w.a)
    const b = macApp(w, w.b)
    await beats(w, [a, b], 2)
    await requestMove(w, w.b)

    // The source drains and checkpoints: held, but the lease is still its own.
    a.app.service.kick()
    await a.app.service.tick()

    expect(a.app.isHeld(w.agent)).toBe(true)
    expect(a.app.holds.keepsLease(w.agent)).toBe(true)
    expect(w.stub.lease(w.agent)?.executorDevice).toBe(w.a.deviceServiceId)

    await beats(w, [a, b])
    expect(a.app.holds.keepsLease(w.agent)).toBe(false)
    expect(a.handle.calls).toContain('stopWriters(keepLease)')
    expect(a.handle.calls).toContain('stopWriters')
  })

  it('publishes nothing from a managed agent on a Mac that is not its home', async () => {
    const w = await createWorld({ at: 'a' })
    const a = macApp(w, w.a)
    const b = macApp(w, w.b)
    await beats(w, [a, b], 2)
    await requestMove(w, w.b)
    await beats(w, [a, b])

    expect(await a.handle.say('I am still here')).toBe('refused')
    expect(await b.handle.say('I am here')).toBe('sent')
  })

  it('refuses on its own word, before asking anyone, to publish for an agent this Mac stood down', async () => {
    const w = await createWorld({ at: 'a' })
    const a = macApp(w, w.a)
    const b = macApp(w, w.b)
    await beats(w, [a, b], 2)
    await requestMove(w, w.b)
    await beats(w, [a, b])
    expect(a.app.isHeld(w.agent)).toBe(true)

    // The platform now says this Mac is the home again (nobody activated the agent here): the stand-down still
    // stands, and nothing is asked to say no.
    w.stub.hijack(w.agent, { kind: 'mac', deviceServiceId: w.a.deviceServiceId })
    w.clock.advance(10_000)
    const asked = w.stub.requests.length

    expect(await a.handle.say('I am the home again?')).toBe('refused')
    expect(w.stub.requests.length).toBe(asked)
  })

  it('ends a move cleanly when the Hermes runtime is not there: the agent keeps answering where it is', async () => {
    const w = await createWorld({ at: 'a' })
    const a = macApp(w, w.a, { runtime: false })
    const b = macApp(w, w.b)
    await beats(w, [a, b], 2)
    await requestMove(w, w.b)
    await beats(w, [a, b], 16)

    expect(w.stub.placement(w.agent).location).toEqual({ kind: 'mac', deviceServiceId: w.a.deviceServiceId })
    expect(w.stub.placement(w.agent).activeMove).toBeNull()
    expect(a.app.isHeld(w.agent)).toBe(false)
    expect(await a.handle.say('still here')).toBe('sent')
    await expect(a.app.controller.ctx.tool.capture({ home: a.home, out: '/x', homeId: w.agent, generation: 2, parentGeneration: 1, homeEpoch: 1 }, new AbortController().signal)).rejects.toBeInstanceOf(HomeToolError)
  })

  it('sweeps what a killed process left in its work folder when the app starts, keeping only the checkpoint the journal names', async () => {
    const w = await createWorld({ at: 'a' })
    const live = randomUUID()
    let kept = ''
    let gone: string[] = []

    macApp(w, w.a, {
      beforeStart: ({ work }) => {
        // What the dead process had staged: the checkpoint the journal still names, an older one, and a restore.
        const stage = (name: string) => {
          mkdirSync(path.join(work, w.agent, name), { recursive: true })
          writeFileSync(path.join(work, w.agent, name, 'checkpoint.sealed'), 'sealed')

          return path.join(work, w.agent, name)
        }

        kept = stage(live)
        gone = [stage(randomUUID()), stage(`restore-2-${randomUUID()}`)]

        new AgentHomeJournal(w.a.store).update(w.agent, entry => {
          entry.checkpoint = { checkpointId: live, reason: 'idle', phase: 'reserved', startedAt: w.clock.now() }
        })
      }
    })

    expect(existsSync(path.join(kept, 'checkpoint.sealed'))).toBe(true)

    for (const folder of gone) {
      expect(existsSync(folder), folder).toBe(false)
    }
  })

  it('does nothing at all until the account is ready', async () => {
    const w = await createWorld({ at: 'a' })
    const a = macApp(w, w.a, { ready: () => false })

    await a.app.service.tick()
    expect(w.stub.requests).toHaveLength(0)
    expect(a.app.isHeld(w.agent)).toBe(false)
  })
})

/** What each kind of command would be, as the app sends it. */
const EMISSIONS: Record<string, { kind: string; [key: string]: unknown }> = {
  publishCron: { kind: 'publishCron', roomId: '!room:atum.example', body: 'daily', runId: 'run-1', jobId: 'job-1' },
  publishNotice: { kind: 'publishNotice', roomId: '!room:atum.example', body: 'working' },
  publishGroupNotice: { kind: 'publishGroupNotice', roomId: '!room:atum.example', body: 'joined' },
  sendAgentTask: { kind: 'sendAgentTask', roomId: '!room:atum.example', taskId: 't-1', action: 'stopped', body: 'stopped' }
}

const wait = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms))

describe('one writer for an agent, whatever it says', () => {
  /** An agent that has moved to the Mac mini: the MacBook has stood it down, the Mac mini is the home. */
  async function movedToMini() {
    const w = await createWorld({ at: 'a' })
    const a = macApp(w, w.a)
    const b = macApp(w, w.b)
    await beats(w, [a, b], 2)
    await requestMove(w, w.b)
    await beats(w, [a, b])
    expect(w.stub.placement(w.agent).location).toEqual({ kind: 'mac', deviceServiceId: w.b.deviceServiceId })
    expect(a.app.isHeld(w.agent)).toBe(true)

    return { w, a, b }
  }

  it.each(Object.keys(EMISSIONS))('refuses %s from the Mac that stood the agent down, asks nobody, and sends nothing', async name => {
    const { w, a } = await movedToMini()
    const asked = w.stub.requests.length
    const sent = a.handle.queue.sent.length

    expect(await a.handle.emit(EMISSIONS[name]!)).toBe('refused')

    expect(w.stub.requests.length).toBe(asked)
    expect(a.handle.queue.sent.length).toBe(sent)
  })

  it('refuses a result too from the Mac that stood the agent down, ledgered or not', async () => {
    const { w, a } = await movedToMini()
    const asked = w.stub.requests.length

    expect(await a.handle.say('a result from the old home')).toBe('refused')
    expect(await a.handle.say('a notice with no invocation', { ledger: false })).toBe('refused')

    expect(w.stub.requests.length).toBe(asked)
    expect(a.handle.queue.sent).toEqual([])
  })

  it('refuses the owner’s task files for an agent this Mac stood down, before anything is sent', async () => {
    const { w, a } = await movedToMini()
    const asked = w.stub.requests.length
    let sent = 0

    await expect(a.app.fence(w.agent, 'sendTaskFiles', async () => { sent += 1 })).rejects.toMatchObject({ name: 'NotTheHomeError' })

    expect(sent).toBe(0)
    expect(w.stub.requests.length).toBe(asked)
  })

  it('answers "not available" for the owner’s task files on a Mac that stood the agent down, and "available" on the home, without sending anything', async () => {
    const { w, a, b } = await movedToMini()
    const asked = w.stub.requests.length

    expect(await a.app.allows(w.agent, 'sendTaskFiles')).toBe(false)
    expect(w.stub.requests.length).toBe(asked)

    expect(await b.app.allows(w.agent, 'sendTaskFiles')).toBe(true)
    expect(w.stub.requests.length).toBe(asked + 1)
  })

  it('does not ask the platform whether the owner’s task files may go for an agent that was never moved', async () => {
    const w = await createWorld({ at: 'a' })
    const a = macApp(w, w.a)
    await beats(w, [a], 2)
    const asked = w.stub.requests.length

    expect(await a.app.allows(w.agent, 'sendTaskFiles')).toBe(true)
    expect(w.stub.requests.length).toBe(asked)
  })

  it.each(Object.keys(EMISSIONS))('lets the new home say %s, after asking the platform right then', async name => {
    const { w, b } = await movedToMini()
    const before = w.stub.requests.filter(request => request.method === 'GET').length

    expect(await b.handle.emit(EMISSIONS[name]!)).toBe('sent')
    expect(await b.handle.emit(EMISSIONS[name]!)).toBe('sent')

    expect(kindsSent(b).filter(kind => kind === EMISSIONS[name]!.kind)).toHaveLength(2)
    // Two sends, two questions: no verdict from the first stands in for the second.
    expect(w.stub.requests.filter(request => request.method === 'GET').length - before).toBe(2)
  })

  it('lets the new home send the owner’s task files, and counts them while they go', async () => {
    const { w, b } = await movedToMini()
    let sent = 0

    await expect(b.app.fence(w.agent, 'sendTaskFiles', async () => { sent += 1;

 return '$task' })).resolves.toBe('$task')

    expect(sent).toBe(1)
  })

  it('does not acknowledge the drain until what the agent was saying directly has landed, then says nothing more directly', async () => {
    const w = await createWorld({ at: 'a' })
    const a = macApp(w, w.a)
    const b = macApp(w, w.b)
    await beats(w, [a, b], 2)

    // A status notice is on its way to the room when the owner asks for the move.
    let land!: () => void
    a.handle.queue.pause = command => (command.kind === 'publishNotice' ? new Promise<void>(resolve => { land = resolve }) : undefined)
    const notice = a.handle.emit(EMISSIONS.publishNotice!)
    await wait(5)

    await requestMove(w, w.b)
    a.app.service.kick(w.agent)
    const pass = a.app.service.tick()
    await wait(120)

    // The Mac is waiting for the notice: the move has not been told the agent is quiet.
    expect(w.stub.requests.some(request => request.action === 'DrainAck')).toBe(false)
    expect(w.stub.moves(w.agent)[0]!.status).toBe('requested')

    // Nothing new starts meanwhile: the barrier is up.
    a.handle.queue.pause = null
    expect(await a.handle.emit(EMISSIONS.publishCron!)).toBe('refused')
    expect(kindsSent(a)).not.toContain('publishCron')

    const requestsBefore = w.stub.requests.length
    land()
    expect(await notice).toBe('sent')
    await pass

    // Only now is the drain acknowledged, after the notice and never before it.
    const ack = w.stub.requests.findIndex(request => request.action === 'DrainAck')
    expect(ack).toBeGreaterThanOrEqual(requestsBefore)
    expect(w.stub.moves(w.agent)[0]!.status).not.toBe('requested')
  })

  it('does not acknowledge a drain it cannot make quiet: the move ends and the agent speaks again', async () => {
    const w = await createWorld({ at: 'a' })
    const a = macApp(w, w.a)
    const b = macApp(w, w.b)
    await beats(w, [a, b], 2)

    // A send that never lands (a window that stopped answering).
    a.handle.queue.pause = command => (command.kind === 'publishNotice' ? new Promise<void>(() => undefined) : undefined)
    void a.handle.emit(EMISSIONS.publishNotice!)
    await wait(5)
    a.handle.queue.pause = null

    await requestMove(w, w.b)
    await beats(w, [a, b], 6)

    // The drain ran out of time and said so: the platform ended the move, the agent is where it was, and speaks.
    expect(w.stub.moves(w.agent)[0]).toMatchObject({ status: 'aborted' })
    expect(w.stub.placement(w.agent).location).toEqual({ kind: 'mac', deviceServiceId: w.a.deviceServiceId })
    expect(await a.handle.emit(EMISSIONS.publishCron!)).toBe('sent')
  })

  it('lets a move that ends without a commit leave the agent able to speak directly again', async () => {
    const w = await createWorld({ at: 'a' })
    const a = macApp(w, w.a)
    const b = macApp(w, w.b)
    await beats(w, [a, b], 2)
    await requestMove(w, w.b)
    a.app.service.kick(w.agent)
    await a.app.service.tick()
    expect(await a.handle.emit(EMISSIONS.publishNotice!)).toBe('refused')

    expect(await cancelMove(w)).toBe(true)
    await beats(w, [a, b], 4)

    expect(w.stub.placement(w.agent).activeMove).toBeNull()
    expect(await a.handle.emit(EMISSIONS.publishNotice!)).toBe('sent')
  })

  describe('an agent that was never moved', () => {
    it('speaks without waiting for a platform that never answers', async () => {
      const w = await createWorld({ at: 'a' })
      const never: typeof fetch = () => new Promise<Response>(() => undefined)
      const a = macApp(w, w.a, { fetch: never })

      for (const name of Object.keys(EMISSIONS)) {
        const outcome = await Promise.race([a.handle.emit(EMISSIONS[name]!), wait(100).then(() => 'still waiting')])

        expect(outcome).toBe('sent')
      }

      expect(await Promise.race([a.handle.say('an answer'), wait(100).then(() => 'still waiting')])).toBe('sent')
    })

    it('is looked at in the background while it speaks, not before it may', async () => {
      const w = await createWorld({ at: 'a' })
      const a = macApp(w, w.a)
      const kicked: Array<string | undefined> = []
      const kick = a.app.service.kick.bind(a.app.service)

      a.app.service.kick = (agent?: string) => {
        kicked.push(agent)
        kick(agent)
      }

      expect(await a.handle.emit(EMISSIONS.publishNotice!)).toBe('sent')
      expect(await a.handle.emit(EMISSIONS.publishCron!)).toBe('sent')

      // Once, not once per word: the throttle is a quarter minute.
      expect(kicked).toEqual([w.agent])

      w.clock.advance(16_000)
      expect(await a.handle.emit(EMISSIONS.publishNotice!)).toBe('sent')
      expect(kicked).toEqual([w.agent, w.agent])
    })

    it('is noticed as moved by its own background look, even if it never spoke', async () => {
      const w = await createWorld({ at: 'a' })
      const a = macApp(w, w.a)
      const b = macApp(w, w.b)
      await beats(w, [a, b], 2)
      expect(a.app.controller.ctx.journal.read(w.agent).managed).toBe(false)

      // The owner asks for the agent to move to the Mac mini. The MacBook was not asked anything.
      await requestMove(w, w.b)
      expect(a.app.controller.ctx.journal.read(w.agent).managed).toBe(false)

      // Its slow loop (every thirty seconds, no kick) is what finds out; the agent never had to speak first.
      w.clock.advance(31_000)
      await a.app.service.tick()

      expect(a.app.controller.ctx.journal.read(w.agent).managed).toBe(true)
      expect(a.app.service.view(w.agent)?.move?.role).toBe('source')
    })
  })
})
