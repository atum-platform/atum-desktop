import { beforeEach, describe, expect, it } from 'vitest'

import { $agentServed, agentServedOfRooms, bindAgentServedFromSnapshot } from './agent-served-store'

const mini = '00000000-0000-4000-8000-0000000000a2'

describe('each assistant’s latest served receipt', () => {
  beforeEach(() => $agentServed.set({}))

  it('keeps the newest receipt across an agent’s rooms and ignores rooms of no agent', () => {
    expect(
      agentServedOfRooms([
        { agentPrincipal: 'moon', served: { place: 'cloud', at: 5 } },
        { agentPrincipal: 'moon', served: { place: 'mac', deviceServiceId: mini, at: 9 } },
        { agentPrincipal: 'sun' },
        { served: { place: 'cloud', at: 20 } }
      ])
    ).toEqual({ moon: { place: 'mac', deviceServiceId: mini, at: 9 } })
  })

  it('follows each snapshot, keeps the same value when nothing moved, and empties for a signed-out window', () => {
    bindAgentServedFromSnapshot({ rooms: [{ id: '!a', name: 'a', membership: 'join', encrypted: true, agentPrincipal: 'moon', served: { place: 'cloud', at: 1 } }] })
    const first = $agentServed.get()

    bindAgentServedFromSnapshot({ rooms: [{ id: '!a', name: 'a', membership: 'join', encrypted: true, agentPrincipal: 'moon', served: { place: 'cloud', at: 1 } }] })
    expect($agentServed.get()).toBe(first)

    bindAgentServedFromSnapshot(null)
    expect($agentServed.get()).toEqual({})
  })
})
