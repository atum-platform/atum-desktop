import { describe, expect, it } from 'vitest'

import type { MatrixAgentHomeView } from '../../shared/matrix'
import type { WorkAgentPlans } from '../../shared/matrix-work'
import type { WorkRelayMachine, WorkRelaySelection } from '../../shared/matrix-work-relay'

import { agentPlace } from './agent-place'
import { agentPlaceLabel } from './agent-place-copy'

const cloudAgent = { answering: 'cloud' as const }

const mini: WorkRelayMachine = { id: '00000000-0000-4000-8000-0000000000a2', name: 'Mac mini', kind: 'mac-mini', online: true }
const air: WorkRelayMachine = { id: '00000000-0000-4000-8000-0000000000a1', name: 'MacBook Air', kind: 'laptop', online: true }
const pro: WorkRelayMachine = { id: '00000000-0000-4000-8000-0000000000a3', name: 'MacBook Pro', kind: 'laptop', online: true }

function plans(machines: readonly WorkRelayMachine[], plan: 'codex' | 'claude' = 'claude'): WorkAgentPlans {
  return { published: true, plans: { [plan]: { state: 'connected' } }, selection: null, machines: { [plan]: machines } }
}

const onClaude: WorkRelaySelection = { provider: 'atum-work', plan: 'claude', model: 'claude-opus', revision: 3 }

describe('agentPlace', () => {
  it('is the cloud for a cloud agent on an Atum or connected model (no plan selection)', () => {
    expect(agentPlace({ agent: cloudAgent, plans: plans([mini]), selection: null })).toEqual({ kind: 'cloud' })
  })

  it('is the one Mac that serves the selected plan model, picked by Automatic', () => {
    expect(agentPlace({ agent: cloudAgent, plans: plans([mini]), selection: onClaude })).toEqual({
      kind: 'mac',
      name: 'Mac mini',
      machine: 'mac-mini',
      online: true,
      automatic: true
    })
  })

  it('picks the Mac that is on when another serving Mac is off', () => {
    const place = agentPlace({ agent: cloudAgent, plans: plans([{ ...mini, online: false }, air]), selection: onClaude })

    expect(place).toEqual({ kind: 'mac', name: 'MacBook Air', machine: 'laptop', online: true, automatic: true })
  })

  it('skips a Mac that lists models without the selected one', () => {
    const place = agentPlace({ agent: cloudAgent, plans: plans([{ ...mini, models: ['claude-haiku'] }, air]), selection: onClaude })

    expect(place).toMatchObject({ kind: 'mac', name: 'MacBook Air' })
  })

  it('names the only serving Mac, dimmed, while it is off', () => {
    expect(agentPlace({ agent: cloudAgent, plans: plans([{ ...mini, online: false }]), selection: onClaude })).toEqual({
      kind: 'mac',
      name: 'Mac mini',
      machine: 'mac-mini',
      online: false,
      automatic: true
    })
  })

  // Regression (Mac choice, 2026-12-03): the icon once picked the Mac the window runs on whenever two serving Macs were
  // online. That is the Mac you are viewing from, not the one doing the work.
  it('never shows the viewing Mac when both are online: the receipt names the Mac, else the platform order does', () => {
    const viewing = { ...air, thisMac: true as const }

    // No receipt: the first online Mac in the platform's Automatic order (the mini ranks first), never this Mac.
    expect(agentPlace({ agent: cloudAgent, plans: plans([mini, viewing]), selection: onClaude })).toEqual({
      kind: 'mac',
      name: 'Mac mini',
      machine: 'mac-mini',
      online: true,
      automatic: true
    })
    // The receipt says the mini served the latest turn, even though this Mac is listed first.
    expect(
      agentPlace({
        agent: cloudAgent,
        plans: plans([viewing, mini]),
        selection: onClaude,
        served: { place: 'mac', deviceServiceId: mini.id }
      })
    ).toMatchObject({ kind: 'mac', name: 'Mac mini' })
  })

  it('a served receipt beats the prediction', () => {
    expect(
      agentPlace({ agent: cloudAgent, plans: plans([mini, air]), selection: onClaude, served: { place: 'mac', deviceServiceId: air.id } })
    ).toEqual({ kind: 'mac', name: 'MacBook Air', machine: 'laptop', online: true, automatic: true })
  })

  it('shows the Mac the owner chose, dimmed while it sleeps, and not as Automatic', () => {
    const chosen = { ...onClaude, deviceServiceId: pro.id }

    expect(agentPlace({ agent: cloudAgent, plans: plans([mini, { ...pro, online: false }]), selection: chosen })).toEqual({
      kind: 'mac',
      name: 'MacBook Pro',
      machine: 'laptop',
      online: false
    })
    // A receipt from another Mac is from before the switch: the chosen Mac shows.
    expect(
      agentPlace({ agent: cloudAgent, plans: plans([mini, pro]), selection: chosen, served: { place: 'mac', deviceServiceId: mini.id } })
    ).toEqual({ kind: 'mac', name: 'MacBook Pro', machine: 'laptop', online: true })
  })

  it('shows the cloud when the chosen Mac slept and the turn fell back, and the Mac again once it is awake', () => {
    const chosen = { ...onClaude, deviceServiceId: pro.id }
    const cloud = { place: 'cloud' as const }
    const place = agentPlace({ agent: cloudAgent, plans: plans([mini, { ...pro, online: false }]), selection: chosen, served: cloud })

    expect(place).toEqual({ kind: 'cloud', asleep: { name: 'MacBook Pro' } })
    expect(agentPlaceLabel(place!, 'en')).toBe('Cloud · MacBook Pro asleep')
    expect(agentPlace({ agent: cloudAgent, plans: plans([mini, pro]), selection: chosen, served: cloud })).toMatchObject({
      kind: 'mac',
      name: 'MacBook Pro',
      online: true
    })
  })

  it('under Automatic, a cloud receipt stands only while every serving Mac is asleep', () => {
    const cloud = { place: 'cloud' as const }
    const off = [{ ...mini, online: false }, { ...air, online: false }]

    expect(agentPlace({ agent: cloudAgent, plans: plans(off), selection: onClaude, served: cloud })).toEqual({ kind: 'cloud', asleep: {} })
    expect(agentPlace({ agent: cloudAgent, plans: plans([{ ...mini, online: false }]), selection: onClaude, served: cloud })).toEqual({
      kind: 'cloud',
      asleep: { name: 'Mac mini' }
    })
    expect(agentPlace({ agent: cloudAgent, plans: plans([mini, air]), selection: onClaude, served: cloud })).toMatchObject({
      kind: 'mac',
      name: 'Mac mini'
    })
  })

  it('is "your Macs", dimmed, when every one of several serving Macs is off', () => {
    const off = [{ ...mini, online: false }, { ...air, online: false }]

    expect(agentPlace({ agent: cloudAgent, plans: plans(off), selection: onClaude })).toEqual({ kind: 'macs', online: false })
  })

  it('is "your Macs" when no Mac list came with the plan (a plan always answers on a Mac)', () => {
    expect(agentPlace({ agent: cloudAgent, plans: plans([mini], 'codex'), selection: onClaude })).toEqual({ kind: 'macs', online: true })
    expect(
      agentPlace({ agent: cloudAgent, plans: { published: true, plans: {}, selection: onClaude }, selection: onClaude })
    ).toEqual({ kind: 'macs', online: true })
  })

  it('is unknown before the plan read settles and when it failed', () => {
    expect(agentPlace({ agent: cloudAgent, plans: undefined, selection: null })).toBeUndefined()
    expect(agentPlace({ agent: cloudAgent, plans: null, selection: null })).toBeUndefined()
  })

  it('is unknown for an agent this Mac answers for, or one off the cloud route', () => {
    expect(agentPlace({ agent: { answering: 'cloud', macRole: 'answering' }, plans: plans([mini]), selection: null })).toBeUndefined()
    expect(agentPlace({ agent: {}, plans: plans([mini]), selection: null })).toBeUndefined()
  })

  it('is the Mac an agent lives on (agent home), dimmed while that Mac sleeps', () => {
    const home = (reachability?: 'reachable' | 'asleep' | 'offline') =>
      ({
        lives: { kind: 'mac', name: 'MacBook Pro', thisMac: false },
        ...(reachability ? { placement: { reachability } } : {})
      }) as unknown as MatrixAgentHomeView

    expect(agentPlace({ agent: { home: home('reachable') }, plans: undefined, selection: null })).toEqual({
      kind: 'mac',
      name: 'MacBook Pro',
      machine: 'laptop',
      online: true
    })
    expect(agentPlace({ agent: { home: home('asleep') }, plans: undefined, selection: null })).toMatchObject({ online: false })
  })
})

describe('agentPlaceLabel', () => {
  it('says where in words, for the tooltip and screen readers', () => {
    expect(agentPlaceLabel({ kind: 'cloud' }, 'en')).toBe('Working in the cloud')
    // The DESIGN's tooltips (Mac choice §1.2).
    expect(agentPlaceLabel({ kind: 'mac', name: 'Mac mini', machine: 'mac-mini', online: true, automatic: true }, 'en')).toBe(
      'Mac mini · Automatic'
    )
    expect(agentPlaceLabel({ kind: 'mac', name: 'MacBook Pro', machine: 'laptop', online: true }, 'en')).toBe('MacBook Pro')
    expect(agentPlaceLabel({ kind: 'mac', name: 'MacBook Pro', machine: 'laptop', online: false }, 'en')).toBe('MacBook Pro · asleep')
    expect(agentPlaceLabel({ kind: 'cloud', asleep: { name: 'MacBook Pro' } }, 'en')).toBe('Cloud · MacBook Pro asleep')
    expect(agentPlaceLabel({ kind: 'cloud', asleep: {} }, 'en')).toBe('Cloud · your Macs asleep')
    expect(agentPlaceLabel({ kind: 'mac', name: '', machine: 'desktop', online: true }, 'en')).toBe('a Mac')
    expect(agentPlaceLabel({ kind: 'cloud' }, 'vi')).toBe('Đang làm việc trên đám mây')
    expect(agentPlaceLabel({ kind: 'macs', online: true }, 'en')).toBe('Working on your Macs')
    expect(agentPlaceLabel({ kind: 'macs', online: false }, 'en')).toBe('Works on your Macs, which are off')
    for (const locale of ['vi', 'ja', 'zh', 'zh-hant'] as const) {
      expect(agentPlaceLabel({ kind: 'macs', online: true }, locale)).not.toBe('Working on your Macs')
      expect(agentPlaceLabel({ kind: 'mac', name: 'Mac mini', machine: 'mac-mini', online: true, automatic: true }, locale)).not.toBe(
        'Mac mini · Automatic'
      )
      expect(agentPlaceLabel({ kind: 'cloud', asleep: { name: 'Mac mini' } }, locale)).toContain('Mac mini')
    }
  })
})
