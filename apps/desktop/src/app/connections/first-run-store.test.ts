import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { $work } from '@/app/work/store'
import { $agentPlans, agentPlansKey, beginAgentPlansRead, resetAgentPlansForTests, settleAgentPlansRead } from '@/matrix/agent-plans-store'

import type { FirstRunLabels } from '../../../shared/first-run-labels'
import type { MatrixSubscriptionsStatus } from '../../../shared/matrix-subscriptions'
import type { MatrixWorkPlanConsent, WorkAgentPlans } from '../../../shared/matrix-work'
import type { WorkRelayPlan, WorkRelaySelection } from '../../../shared/matrix-work-relay'

import {
  $firstRunJustReady,
  $firstRunLabels,
  $firstRunOpenCodeGo,
  $firstRunPick,
  $firstRunPlanSettled,
  bindFirstRunAccount,
  type FirstRunAgent,
  firstRunOrder,
  noteManualModelPick,
  resetFirstRunForTests,
  runFirstRunAutoPick,
  setFirstRunAutoEnabled
} from './first-run-store'
import { $workAccountConsent } from './store'

const MAC = { id: 'mac-1', name: 'MacBook', thisMac: true, named: true }
const PRIMARY = 'agent-primary'
const SECOND = 'agent-second'
const LOCAL = 'agent-local'

const CLAUDE_MODELS = [{ id: 'claude-sonnet-5-5', displayName: 'Sonnet 5.5' }, { id: 'claude-opus-5-5', displayName: 'Opus 5.5' }]
const CODEX_MODELS = [{ id: 'gpt-6.2-sol', displayName: 'GPT-6.2 Sol' }]
const CODEX_LABELS = { codex: { state: 'ready', label: 'ChatGPT Plus' } } satisfies FirstRunLabels

function consent(state: 'on' | 'off', grantedAt?: number): MatrixWorkPlanConsent {
  return { state, agents: [], eligible: [PRIMARY, SECOND], macs: [MAC], alsoWhenScheduled: true, ...(grantedAt ? { grantedAt } : {}) }
}

/** A fake Work bridge: this Mac's plans, per-agent selections and the account consent per plan. */
function fakeWork(input: {
  labels: FirstRunLabels
  connected: Partial<Record<WorkRelayPlan, readonly { id: string; displayName: string }[]>>
  selections?: Record<string, WorkRelaySelection | null>
  consents?: Partial<Record<WorkRelayPlan, MatrixWorkPlanConsent>>
}) {
  const selections: Record<string, WorkRelaySelection | null> = { ...(input.selections ?? {}) }
  const consents: Partial<Record<WorkRelayPlan, MatrixWorkPlanConsent>> = { ...(input.consents ?? {}) }
  let revision = 10

  const plans = (principal: string): WorkAgentPlans => ({
    published: true,
    plans: Object.fromEntries(
      (['codex', 'claude', 'antigravity', 'opencode-go'] as const).map(plan => [
        plan,
        input.connected[plan] ? { state: 'connected' as const, models: input.connected[plan] } : { state: 'disconnected' as const }
      ])
    ),
    selectionRevision: selections[principal]?.revision ?? 0,
    selection: selections[principal] ?? null
  })

  const bridge = {
    readPlanLabels: vi.fn(async () => input.labels),
    readAgentPlans: vi.fn(async (principal: string) => plans(principal)),
    selectRelay: vi.fn(async (principal: string, model: string, plan: WorkRelayPlan = 'codex') => {
      revision += 1
      const saved: WorkRelaySelection = { provider: 'atum-work', plan, model, revision }
      selections[principal] = saved

      return saved
    }),
    readPlanConsent: vi.fn(async (plan?: WorkRelayPlan) => consents[plan ?? 'codex'] ?? consent('off')),
    setPlanConsent: vi.fn(async (_input: unknown, plan?: WorkRelayPlan) => {
      consents[plan ?? 'codex'] = consent('on', 1)

      return consents[plan ?? 'codex']!
    })
  }

  return { bridge, selections, consents, input }
}

const AGENTS: FirstRunAgent[] = [
  { principal: SECOND, isDefault: false, cloud: true },
  { principal: LOCAL, isDefault: false, cloud: false },
  { principal: PRIMARY, isDefault: true, cloud: true }
]

beforeEach(() => {
  resetFirstRunForTests()
  resetAgentPlansForTests()
  window.localStorage.clear()
  bindFirstRunAccount('@an:atum.chat')
})

afterEach(() => {
  $work.set(undefined)
  vi.useRealTimers()
})

describe('first-run automatic pick', () => {
  it('orders the primary assistant first, then the cloud roster', () => {
    expect(firstRunOrder(AGENTS).map(agent => agent.principal)).toEqual([PRIMARY, SECOND])
  })

  it('picks Claude Sonnet per the table, records consent, and writes the primary before the roster', async () => {
    const work = fakeWork({ labels: { claude: { state: 'ready', label: 'Claude Pro' } }, connected: { claude: CLAUDE_MODELS } })

    const result = await runFirstRunAutoPick({ work: work.bridge, agents: AGENTS })

    expect(result).toMatchObject({ status: 'done', pick: { kind: 'plan', plan: 'claude', model: 'claude-sonnet-5-5' }, wrote: [PRIMARY, SECOND] })
    expect(work.bridge.selectRelay).toHaveBeenNthCalledWith(1, PRIMARY, 'claude-sonnet-5-5', 'claude', undefined, 0)
    expect(work.bridge.setPlanConsent).toHaveBeenCalledWith({ agents: [PRIMARY, SECOND], macs: ['mac-1'], alsoWhenScheduled: true }, 'claude')
    expect(work.bridge.selectRelay.mock.calls.map(call => call[0])).toEqual([PRIMARY, SECOND])
    expect($firstRunPick.get()).toEqual({ kind: 'plan', plan: 'claude', model: 'claude-sonnet-5-5' })
  })

  it('selects a confirmed native subscription while the lower-priority account lookup is pending', async () => {
    const work = fakeWork({ labels: { codex: { state: 'ready', label: 'ChatGPT Plus' } }, connected: { codex: CODEX_MODELS } })
    let release!: () => void
    const accountRead = new Promise<void>(resolve => { release = resolve })
    const run = runFirstRunAutoPick({
      work: work.bridge, agents: AGENTS,
      subscriptions: { status: async () => { await accountRead; return { scope: 'account', providers: [] } } }
    })
    try {
      await vi.waitFor(() => expect($firstRunPick.get()).toEqual({ kind: 'plan', plan: 'codex', model: 'gpt-6.2-sol' }))
      expect(work.selections[PRIMARY]?.plan).toBe('codex')
    } finally {
      release()
      await run
    }
  })

  it('moves every mounted picker chip for the agent at once', async () => {
    const key = agentPlansKey('room-1', PRIMARY)
    settleAgentPlansRead(beginAgentPlansRead(key), { published: true, plans: {}, selection: null })
    const work = fakeWork({ labels: { claude: { state: 'ready', label: 'Claude Pro' } }, connected: { claude: CLAUDE_MODELS } })

    await runFirstRunAutoPick({ work: work.bridge, agents: AGENTS })

    expect($agentPlans.get()[key]?.value?.selection).toMatchObject({ plan: 'claude', model: 'claude-sonnet-5-5' })
  })

  it('never overrides a hand pick or a selection this Mac did not write', async () => {
    noteManualModelPick(PRIMARY)

    const work = fakeWork({
      labels: { claude: { state: 'ready', label: 'Claude Max' } },
      connected: { claude: CLAUDE_MODELS, codex: CODEX_MODELS },
      selections: { [SECOND]: { provider: 'atum-work', plan: 'codex', model: 'gpt-6.2-sol', revision: 3 } }
    })

    const result = await runFirstRunAutoPick({ work: work.bridge, agents: AGENTS })

    expect(result.wrote).toEqual([])
    expect(work.bridge.selectRelay).not.toHaveBeenCalled()
  })

  it('leaves an OpenCode Go or ChatGPT cloud choice someone made', async () => {
    const work = fakeWork({ labels: { claude: { state: 'ready' } }, connected: { claude: CLAUDE_MODELS } })

    const agents: FirstRunAgent[] = [
      { principal: PRIMARY, isDefault: true, cloud: true, cloudModel: { offered: [], subscription: { source: 'opencode_go', model: 'x', effort: 'medium', displayName: 'X' } } }
    ]

    expect((await runFirstRunAutoPick({ work: work.bridge, agents })).wrote).toEqual([])
  })

  it('never re-grants a plan the owner stopped using; the next plan wins', async () => {
    const work = fakeWork({
      labels: { claude: { state: 'ready', label: 'Claude Pro' }, codex: { state: 'ready', label: 'ChatGPT Plus' } },
      connected: { claude: CLAUDE_MODELS, codex: CODEX_MODELS },
      consents: { claude: consent('off', 1_700_000_000_000) }
    })

    const result = await runFirstRunAutoPick({ work: work.bridge, agents: AGENTS })

    expect(result.pick).toEqual({ kind: 'plan', plan: 'codex', model: 'gpt-6.2-sol' })
    expect(work.bridge.setPlanConsent).toHaveBeenCalledTimes(1)
    expect(work.bridge.setPlanConsent.mock.calls[0]?.[1]).toBe('codex')
  })

  it('does nothing with the switch off', async () => {
    setFirstRunAutoEnabled(false)
    const work = fakeWork({ labels: { claude: { state: 'ready' } }, connected: { claude: CLAUDE_MODELS } })

    expect((await runFirstRunAutoPick({ work: work.bridge, agents: AGENTS })).status).toBe('off')
    expect(work.bridge.selectRelay).not.toHaveBeenCalled()
  })

  it('after Connect: the row turns Ready and the default re-picks over its own earlier pick', async () => {
    vi.useFakeTimers()
    const work = fakeWork({ labels: { codex: { state: 'ready', label: 'ChatGPT Plus' } }, connected: { codex: CODEX_MODELS } })

    await runFirstRunAutoPick({ work: work.bridge, agents: AGENTS })
    expect(work.selections[PRIMARY]).toMatchObject({ plan: 'codex' })

    // The person connects Claude: T3 now reports it signed in.
    work.input.labels.claude = { state: 'ready', label: 'Claude Pro' }
    work.input.connected.claude = CLAUDE_MODELS
    const result = await runFirstRunAutoPick({ work: work.bridge, agents: AGENTS })

    expect($firstRunLabels.get()?.claude?.state).toBe('ready')
    expect($firstRunJustReady.get().has('claude')).toBe(true)
    expect(result.wrote).toEqual([PRIMARY, SECOND])
    expect(work.selections[PRIMARY]).toMatchObject({ plan: 'claude', model: 'claude-sonnet-5-5' })
  })

  it('uses the existing Mac Go login for the primary without a cloud key or scheduled consent', async () => {
    const model = 'opencode-go/deepseek-v4.1-flash'
    const work = fakeWork({ labels: { opencode: { state: 'ready' } },
      connected: { 'opencode-go': [{ id: model, displayName: 'DeepSeek Flash' }] } })
    const result = await runFirstRunAutoPick({ agents: AGENTS, work: work.bridge })
    expect(result.pick).toEqual({ kind: 'plan', plan: 'opencode-go', model })
    expect(result.wrote[0]).toBe(PRIMARY)
    expect(work.bridge.setPlanConsent).toHaveBeenCalledWith(expect.objectContaining({ alsoWhenScheduled: false }), 'opencode-go')
    expect(work.selections[PRIMARY]).toMatchObject({ plan: 'opencode-go', model })
  })

  it('writes OpenCode Go through the cloud model choice when it is the only paid connection', async () => {
    const work = fakeWork({ labels: {}, connected: {} })
    const writeSubscription = vi.fn(async (_agent: string, _source: 'opencode_go', _model: string, _effort: 'low' | 'medium' | 'high') => ({ status: 'saved' as const }))

    const subscriptions = {
      status: async () => ({
        scope: 'account' as const,
        providers: [{ id: 'opencode-go' as const, connected: true, models: ['deepseek-v4.1-flash', 'muse-spark-1.3'] }]
      })
    }

    const result = await runFirstRunAutoPick({ work: work.bridge, subscriptions, writeSubscription, agents: AGENTS })

    expect(result.pick).toEqual({ kind: 'opencode_go', model: 'deepseek-v4.1-flash' })
    expect(writeSubscription.mock.calls.map(call => call[0])).toEqual([PRIMARY, SECOND])
  })

  it('keeps Atum when nothing usable is connected (free plan only)', async () => {
    const work = fakeWork({ labels: { codex: { state: 'ready', label: 'ChatGPT Free' } }, connected: { codex: CODEX_MODELS } })

    const result = await runFirstRunAutoPick({ work: work.bridge, agents: AGENTS })

    expect(result).toMatchObject({ status: 'done', pick: { kind: 'atum' }, wrote: [] })
  })
})

it('selects for the current roster without waiting for a superseded plan read', async () => {
  const work = fakeWork({ labels: { codex: { state: 'ready', label: 'ChatGPT Plus' } }, connected: { codex: CODEX_MODELS } })
  let finish!: (plans: WorkAgentPlans) => void
  work.bridge.readAgentPlans.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
  const deps = { work: work.bridge, agents: AGENTS }
  const first = runFirstRunAutoPick({ ...deps, agents: [AGENTS[2]!] })
  await vi.waitFor(() => expect(work.bridge.readAgentPlans).toHaveBeenCalledOnce())
  const ready = runFirstRunAutoPick(deps)
  const roster = runFirstRunAutoPick(deps)

  try {
    await vi.waitFor(() => expect(work.bridge.selectRelay).toHaveBeenCalledTimes(2))
    expect(await first).toMatchObject({ pick: { kind: 'plan', plan: 'codex' }, wrote: [PRIMARY, SECOND] })
  } finally {
    finish({ published: false, plans: {}, selection: null })
  }

  await Promise.all([ready, roster])
  expect(work.bridge.readPlanLabels).toHaveBeenCalledTimes(2)
  expect(work.bridge.readPlanConsent).toHaveBeenCalledTimes(1)
  expect(work.bridge.setPlanConsent).toHaveBeenCalledOnce()
  expect(work.bridge.selectRelay.mock.calls.map(call => call[0])).toEqual([PRIMARY, SECOND])
})

it('keeps a superseded label reply from replacing the current Mac connection', async () => {
  const starting = fakeWork({ labels: {}, connected: {} })
  const labels = { codex: { state: 'ready', label: 'ChatGPT Plus' } } satisfies FirstRunLabels
  const ready = fakeWork({ labels, connected: { codex: CODEX_MODELS } })
  let finish!: (labels: FirstRunLabels) => void
  starting.bridge.readPlanLabels.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
  const first = runFirstRunAutoPick({ work: starting.bridge, agents: AGENTS })
  await vi.waitFor(() => expect(starting.bridge.readPlanLabels).toHaveBeenCalledOnce())
  const latest = runFirstRunAutoPick({ work: ready.bridge, agents: AGENTS })

  try {
    await vi.waitFor(() => expect(ready.bridge.selectRelay).toHaveBeenCalledTimes(2))
    await latest
  } finally {
    finish({})
    await first
  }

  expect($firstRunLabels.get()).toEqual(labels)
  expect(starting.bridge.selectRelay).not.toHaveBeenCalled()
})

it('waits to start a new catalog pass until an active consent write finishes', async () => {
  const old = fakeWork({ labels: { codex: { state: 'ready', label: 'ChatGPT Plus' } }, connected: { codex: CODEX_MODELS } })
  const ready = fakeWork({ labels: { claude: { state: 'ready', label: 'Claude Max' } }, connected: { claude: CLAUDE_MODELS } })
  let finish!: (value: MatrixWorkPlanConsent) => void
  old.bridge.setPlanConsent.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
  const first = runFirstRunAutoPick({ work: old.bridge, agents: AGENTS })
  await vi.waitFor(() => expect(old.bridge.setPlanConsent).toHaveBeenCalledOnce())
  const latest = runFirstRunAutoPick({ work: ready.bridge, agents: AGENTS })
  await new Promise(resolve => setTimeout(resolve, 0))
  expect(ready.bridge.readPlanLabels).not.toHaveBeenCalled()
  expect(ready.bridge.readPlanConsent).not.toHaveBeenCalled()
  expect(ready.bridge.selectRelay).not.toHaveBeenCalled()

  finish(consent('on'))
  expect(await latest).toMatchObject({ pick: { kind: 'plan', plan: 'claude' }, wrote: [PRIMARY, SECOND] })
  await first
  expect(old.bridge.selectRelay).not.toHaveBeenCalled()
  expect(ready.bridge.setPlanConsent).toHaveBeenCalledOnce()
})

it('uses a newly ready native plan while the older account fallback is still pending', async () => {
  const starting = fakeWork({ labels: {}, connected: {} })
  const ready = fakeWork({ labels: { codex: { state: 'ready', label: 'ChatGPT Plus' } }, connected: { codex: CODEX_MODELS } })
  let finishFallback!: (status: MatrixSubscriptionsStatus) => void
  let finishCurrent!: (status: MatrixSubscriptionsStatus) => void
  const connected: MatrixSubscriptionsStatus = {
    scope: 'account', providers: [{ id: 'opencode-go', connected: true, models: ['deepseek-v4.1-flash'] }]
  }
  const subscriptions = {
    status: vi.fn<() => Promise<MatrixSubscriptionsStatus>>()
      .mockImplementationOnce(() => new Promise(resolve => { finishFallback = resolve }))
      .mockImplementationOnce(() => new Promise(resolve => { finishCurrent = resolve }))
  }
  const first = runFirstRunAutoPick({ work: starting.bridge, subscriptions, agents: AGENTS })
  await vi.waitFor(() => expect(starting.bridge.readAgentPlans).toHaveBeenCalledOnce())
  const followUp = runFirstRunAutoPick({ work: ready.bridge, subscriptions, agents: AGENTS })

  try {
    await vi.waitFor(() => expect(ready.bridge.selectRelay).toHaveBeenCalledWith(PRIMARY, 'gpt-6.2-sol', 'codex', undefined, 0))
    await expect(followUp).resolves.toMatchObject({ pick: { kind: 'plan', plan: 'codex' } })
    expect($firstRunPick.get()).toEqual({ kind: 'plan', plan: 'codex', model: 'gpt-6.2-sol' })
    finishCurrent(connected)
    await vi.waitFor(() => expect($firstRunOpenCodeGo.get()).toBe(true))
  } finally {
    finishFallback({ scope: 'account', providers: [] })
    finishCurrent?.(connected)
    await first
  }

  expect($firstRunOpenCodeGo.get()).toBe(true)
  expect(starting.bridge.selectRelay).not.toHaveBeenCalled()
})

it('ignores a late consent read after switching accounts', async () => {
  const work = fakeWork({ labels: { codex: { state: 'ready', label: 'ChatGPT Plus' } }, connected: { codex: CODEX_MODELS } })
  let finish!: (value: MatrixWorkPlanConsent) => void
  work.bridge.readPlanConsent.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
  const previous = runFirstRunAutoPick({ work: work.bridge, agents: AGENTS })
  await vi.waitFor(() => expect(work.bridge.readPlanConsent).toHaveBeenCalledOnce())
  bindFirstRunAccount('@next:test')
  const other = fakeWork({ labels: {}, connected: {} })
  await runFirstRunAutoPick({ work: other.bridge, agents: AGENTS })
  finish(consent('off'))
  await previous

  expect($firstRunPick.get()).toEqual({ kind: 'atum' })
  expect($firstRunLabels.get()).toEqual({})
  expect(work.bridge.setPlanConsent).not.toHaveBeenCalled()
  expect(work.bridge.selectRelay).not.toHaveBeenCalled()
})

it('discards an old owner’s native Go selection receipt after an account switch', async () => {
  const model = 'opencode-go/deepseek-v4.1-flash'
  const first = fakeWork({ labels: { opencode: { state: 'ready' } },
    connected: { 'opencode-go': [{ id: model, displayName: 'DeepSeek Flash' }] } })
  let settle!: (value: WorkRelaySelection) => void
  first.bridge.selectRelay.mockImplementationOnce(() => new Promise(resolve => { settle = resolve }))
  const previous = runFirstRunAutoPick({ agents: AGENTS, work: first.bridge })
  await vi.waitFor(() => expect(first.bridge.selectRelay).toHaveBeenCalledOnce())

  bindFirstRunAccount('@second:fixture.test')
  const second = fakeWork({ labels: {}, connected: {} })
  await runFirstRunAutoPick({ agents: AGENTS, work: second.bridge })
  settle({ provider: 'atum-work', plan: 'opencode-go', model, revision: 3 })
  expect((await previous).wrote).toEqual([])
  expect($firstRunPick.get()).toEqual({ kind: 'atum' })
  expect(first.bridge.selectRelay).toHaveBeenCalledTimes(1)
  expect(second.bridge.setPlanConsent).not.toHaveBeenCalled()
  expect(second.bridge.selectRelay).not.toHaveBeenCalled()
})

it('releases the welcome after the primary relay write settles', async () => {
  const work = fakeWork({ labels: { codex: { state: 'ready', label: 'ChatGPT Plus' } }, connected: { codex: CODEX_MODELS } })
  let finish!: (value: WorkRelaySelection) => void
  work.bridge.selectRelay.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
  const pass = runFirstRunAutoPick({ work: work.bridge, agents: AGENTS })
  await vi.waitFor(() => expect(work.bridge.selectRelay).toHaveBeenCalledOnce())
  expect($firstRunPick.get()).toBeUndefined()
  finish({ provider: 'atum-work', plan: 'codex', model: 'gpt-6.2-sol', revision: 1 })
  await pass
  expect($firstRunPick.get()).toEqual({ kind: 'plan', plan: 'codex', model: 'gpt-6.2-sol' })
})

it.each(['readAgentPlans', 'readPlanConsent', 'setPlanConsent', 'selectRelay'] as const)(
  'keeps the welcome waiting while a transient %s failure is retried',
  async method => {
    vi.useFakeTimers()

    try {
      $work.set({ view: 'ready', plansReady: true, protons: 'ok' })
      const work = fakeWork({ labels: CODEX_LABELS, connected: { codex: CODEX_MODELS } })
      const rpc = work.bridge[method]
      rpc.mockRejectedValueOnce(new Error('temporarily unavailable'))
      const result = runFirstRunAutoPick({ work: work.bridge, agents: [AGENTS[2]!] })

      await vi.advanceTimersByTimeAsync(999)
      expect(rpc).toHaveBeenCalledOnce()
      expect($firstRunPick.get()).toBeUndefined()
      expect($firstRunPlanSettled.get()).toBe(false)
      await vi.advanceTimersByTimeAsync(1)
      expect(rpc).toHaveBeenCalledTimes(2)
      await expect(result).resolves.toMatchObject({
        status: 'done', pick: { kind: 'plan', plan: 'codex' }, wrote: [PRIMARY]
      })
      expect($firstRunPlanSettled.get()).toBe(true)
    } finally {vi.useRealTimers()}
  }
)

it.each(['readAgentPlans', 'readPlanConsent', 'setPlanConsent', 'selectRelay'] as const)(
  'bounds repeated %s failures to one retry',
  async method => {
    vi.useFakeTimers()

    try {
      $work.set({ view: 'ready', plansReady: true, protons: 'ok' })
      const work = fakeWork({ labels: CODEX_LABELS, connected: { codex: CODEX_MODELS } })
      const rpc = work.bridge[method]
      rpc.mockRejectedValue(new Error('offline'))
      const result = runFirstRunAutoPick({ work: work.bridge, agents: [AGENTS[2]!] })

      await vi.advanceTimersByTimeAsync(1_000)
      await expect(result).resolves.toEqual(method === 'readAgentPlans'
        ? { status: 'unavailable', wrote: [] }
        : { status: 'done', pick: { kind: 'atum' }, wrote: [] })
      await vi.advanceTimersByTimeAsync(10_000)
      expect(rpc).toHaveBeenCalledTimes(2)
      expect($firstRunPlanSettled.get()).toBe(method !== 'readAgentPlans')
    } finally {vi.useRealTimers()}
  }
)

it.each(['switch account', 'reset', 'catalog changes'] as const)('discards a queued catalog retry when %s', async change => {
  vi.useFakeTimers()

  try {
    $work.set({ view: 'ready', plansReady: true, protons: 'ok' })
    const work = fakeWork({ labels: CODEX_LABELS, connected: { codex: CODEX_MODELS } })
    work.bridge.readAgentPlans.mockRejectedValueOnce(new Error('catalog_offline'))
    const result = runFirstRunAutoPick({ work: work.bridge, agents: AGENTS })
    await vi.advanceTimersByTimeAsync(500)
    expect(vi.getTimerCount()).toBe(1)
    if (change === 'switch account') {bindFirstRunAccount('@new:atum.chat')}
    if (change === 'reset') {resetFirstRunForTests()}
    if (change === 'catalog changes') {$work.set({ view: 'starting', plansReady: false, protons: 'ok' })}
    await vi.advanceTimersByTimeAsync(0)
    if (change !== 'catalog changes') {expect(vi.getTimerCount()).toBe(0)}
    await vi.advanceTimersByTimeAsync(1_000)

    await expect(result).resolves.toEqual({ status: 'unavailable', wrote: [] })
    expect(work.bridge.readAgentPlans).toHaveBeenCalledOnce()
    expect($firstRunPick.get()).toBeUndefined()
  } finally {vi.useRealTimers()}
})

it('rereads consent before retrying an ambiguous grant and honors an intervening revoke', async () => {
  vi.useFakeTimers()

  try {
    const work = fakeWork({ labels: CODEX_LABELS, connected: { codex: CODEX_MODELS } })
    work.bridge.setPlanConsent.mockRejectedValueOnce(new Error('receipt lost'))
    const result = runFirstRunAutoPick({ work: work.bridge, agents: [AGENTS[2]!] })
    await vi.advanceTimersByTimeAsync(500)
    work.consents.codex = consent('off', 1)
    await vi.advanceTimersByTimeAsync(500)
    await expect(result).resolves.toMatchObject({ status: 'done', pick: { kind: 'atum' } })
    expect(work.bridge.setPlanConsent).toHaveBeenCalledOnce()
    expect(work.bridge.selectRelay).not.toHaveBeenCalled()
  } finally {vi.useRealTimers()}
})

it('preserves a concurrent relay choice on a conflict returned across IPC', async () => {
  const work = fakeWork({ labels: CODEX_LABELS, connected: { codex: CODEX_MODELS } })
  work.bridge.selectRelay.mockRejectedValueOnce(new Error("Error invoking remote method 'matrix:work:request': Error: device_services_409"))

  await expect(runFirstRunAutoPick({ work: work.bridge, agents: AGENTS })).resolves.toMatchObject({
    status: 'done', pick: { kind: 'atum' }, wrote: []
  })
  expect(work.bridge.selectRelay).toHaveBeenCalledOnce()
  expect($firstRunPick.get()).toEqual({ kind: 'atum' })
})

it('accepts a matching relay selection after the first write loses its receipt', async () => {
  vi.useFakeTimers()

  try {
    const key = agentPlansKey('room-1', PRIMARY)
    settleAgentPlansRead(beginAgentPlansRead(key), { published: true, plans: {}, selection: null })
    const work = fakeWork({ labels: CODEX_LABELS, connected: { codex: CODEX_MODELS } })
    work.bridge.selectRelay.mockImplementationOnce(async () => {
      work.selections[PRIMARY] = { provider: 'atum-work', plan: 'codex', model: 'gpt-6.2-sol', revision: 1 }
      throw new Error('receipt lost')
    })
    const result = runFirstRunAutoPick({ work: work.bridge, agents: [AGENTS[2]!] })
    await vi.advanceTimersByTimeAsync(999)
    expect(work.selections[PRIMARY]).toBeDefined()
    expect($firstRunPick.get()).toBeUndefined()

    await vi.advanceTimersByTimeAsync(1)
    await expect(result).resolves.toMatchObject({ status: 'done', pick: { kind: 'plan', plan: 'codex' }, wrote: [] })
    expect(work.bridge.selectRelay).toHaveBeenCalledOnce()
    expect($agentPlans.get()[key]?.value?.selection).toEqual({ provider: 'atum-work', plan: 'codex', model: 'gpt-6.2-sol', revision: 1 })
  } finally {vi.useRealTimers()}
})

it('falls back to a secondary plan when the top-ranked plan consent fails twice', async () => {
  vi.useFakeTimers()

  try {
    const work = fakeWork({
      labels: { claude: { state: 'ready', label: 'Claude Pro' }, codex: { state: 'ready', label: 'ChatGPT Plus' } },
      connected: { claude: CLAUDE_MODELS, codex: CODEX_MODELS }
    })
    work.bridge.readPlanConsent.mockImplementation(async (plan?: WorkRelayPlan) => {
      if (plan === 'claude') {throw new Error('claude consent unavailable')}

      return work.consents[plan ?? 'codex'] ?? consent('off')
    })

    const result = runFirstRunAutoPick({ work: work.bridge, agents: [AGENTS[2]!] })
    await vi.advanceTimersByTimeAsync(999)
    expect($firstRunPick.get()).toBeUndefined()
    expect(work.bridge.setPlanConsent).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(1)
    await expect(result).resolves.toMatchObject({ status: 'done', pick: { kind: 'plan', plan: 'codex', model: 'gpt-6.2-sol' }, wrote: [PRIMARY] })
    expect(work.bridge.setPlanConsent).toHaveBeenCalledOnce()
    expect(work.bridge.setPlanConsent.mock.calls[0]?.[1]).toBe('codex')
    expect(work.selections[PRIMARY]).toMatchObject({ plan: 'codex', model: 'gpt-6.2-sol' })
  } finally {vi.useRealTimers()}
})

it('falls back to cloud OpenCode Go when the top-ranked plan consent write fails twice', async () => {
  vi.useFakeTimers()

  try {
    const work = fakeWork({
      labels: { claude: { state: 'ready', label: 'Claude Pro' } },
      connected: { claude: CLAUDE_MODELS }
    })
    work.bridge.setPlanConsent.mockRejectedValue(new Error('consent write failed'))
    const writeSubscription = vi.fn(async (_agent: string, _source: 'opencode_go', _model: string, _effort: 'low' | 'medium' | 'high') => ({ status: 'saved' as const }))
    const subscriptions = {
      status: async () => ({
        scope: 'account' as const,
        providers: [{ id: 'opencode-go' as const, connected: true, models: ['deepseek-v4.1-flash', 'muse-spark-1.3'] }]
      })
    }

    const result = runFirstRunAutoPick({ work: work.bridge, subscriptions, writeSubscription, agents: [AGENTS[2]!] })
    await vi.advanceTimersByTimeAsync(999)
    expect($firstRunPick.get()).toBeUndefined()
    expect(writeSubscription).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(1)
    await expect(result).resolves.toMatchObject({ status: 'done', pick: { kind: 'opencode_go', model: 'deepseek-v4.1-flash' }, wrote: [PRIMARY] })
    expect(work.bridge.setPlanConsent).toHaveBeenCalledTimes(2)
    expect(writeSubscription).toHaveBeenCalledOnce()
    expect(writeSubscription).toHaveBeenCalledWith(PRIMARY, 'opencode_go', 'deepseek-v4.1-flash', expect.any(String))
  } finally {vi.useRealTimers()}
})

it('settles an explicitly absent Work catalog without retrying', async () => {
  const work = fakeWork({ labels: {}, connected: {} })
  const readAgentPlans = vi.fn(async () => null)

  await expect(runFirstRunAutoPick({ work: { ...work.bridge, readAgentPlans }, agents: AGENTS })).resolves.toEqual({
    status: 'done', pick: { kind: 'atum' }, wrote: []
  })
  expect(readAgentPlans).toHaveBeenCalledOnce()
})

describe('first-run auto-pick with account-level Work consent', () => {
  it('never silently grants account consent behind the user’s back when consent is off (P1-2)', async () => {
    const work = fakeWork({
      labels: { claude: { state: 'ready', label: 'Claude Pro' }, codex: { state: 'ready', label: 'ChatGPT Plus' } },
      connected: { claude: CLAUDE_MODELS, codex: CODEX_MODELS }
    })
    const readAccountConsent = vi.fn(async () => ({
      state: 'off' as const, alsoWhenScheduled: false, revision: 0, pausedPlans: []
    }))
    const setAccountConsent = vi.fn()

    const result = await runFirstRunAutoPick({
      work: { ...work.bridge, readAccountConsent, setAccountConsent },
      agents: AGENTS
    })

    expect(result).toEqual({ status: 'done', pick: { kind: 'atum' }, wrote: [] })
    expect(readAccountConsent).toHaveBeenCalledOnce()
    expect(setAccountConsent).not.toHaveBeenCalled()
    expect(work.bridge.setPlanConsent).not.toHaveBeenCalled()
    expect(work.bridge.selectRelay).not.toHaveBeenCalled()
  })

  it('picks the top connected plan when account consent is already on', async () => {
    const work = fakeWork({
      labels: { claude: { state: 'ready', label: 'Claude Pro' }, codex: { state: 'ready', label: 'ChatGPT Plus' } },
      connected: { claude: CLAUDE_MODELS, codex: CODEX_MODELS }
    })
    const readAccountConsent = vi.fn(async () => ({
      state: 'on' as const, alsoWhenScheduled: true, revision: 1, grantedAt: 1_700_000_000_000, pausedPlans: []
    }))
    const setAccountConsent = vi.fn()

    const result = await runFirstRunAutoPick({
      work: { ...work.bridge, readAccountConsent, setAccountConsent },
      agents: AGENTS
    })

    expect(result).toMatchObject({ status: 'done', pick: { kind: 'plan', plan: 'claude', model: 'claude-sonnet-5-5' }, wrote: [PRIMARY, SECOND] })
    expect(setAccountConsent).not.toHaveBeenCalled()
  })

  it('never auto-re-grants when accountConsent.revokedAt is set', async () => {
    const work = fakeWork({
      labels: { claude: { state: 'ready', label: 'Claude Pro' }, codex: { state: 'ready', label: 'ChatGPT Plus' } },
      connected: { claude: CLAUDE_MODELS, codex: CODEX_MODELS }
    })
    const readAccountConsent = vi.fn(async () => ({
      state: 'off' as const,
      alsoWhenScheduled: false,
      revision: 2,
      grantedAt: 1_700_000_000_000,
      revokedAt: 1_700_000_100_000,
      pausedPlans: []
    }))
    const setAccountConsent = vi.fn()

    const result = await runFirstRunAutoPick({
      work: { ...work.bridge, readAccountConsent, setAccountConsent },
      agents: AGENTS
    })

    expect(result).toEqual({ status: 'done', pick: { kind: 'atum' }, wrote: [] })
    expect(setAccountConsent).not.toHaveBeenCalled()
    expect(work.bridge.selectRelay).not.toHaveBeenCalled()
  })

  it('preserves a visible retryable error in $workAccountConsent when readAccountConsent fails (P1-6)', async () => {
    vi.useFakeTimers()

    try {
      const work = fakeWork({
        labels: { claude: { state: 'ready', label: 'Claude Pro' } },
        connected: { claude: CLAUDE_MODELS }
      })
      const readAccountConsent = vi.fn(async () => {
        throw new Error('device_services_503')
      })

      const run = runFirstRunAutoPick({
        work: { ...work.bridge, readAccountConsent, setAccountConsent: vi.fn() },
        agents: [AGENTS[2]!]
      })

      await vi.advanceTimersByTimeAsync(1_000)
      await expect(run).resolves.toEqual({ status: 'done', pick: { kind: 'atum' }, wrote: [] })
      expect($workAccountConsent.get()).toEqual({
        status: 'error',
        record: null,
        error: 'device_services_503'
      })
    } finally {
      vi.useRealTimers()
    }
  })

  it('skips an individually paused plan without unpausing it and picks the next connected plan', async () => {
    const work = fakeWork({
      labels: { claude: { state: 'ready', label: 'Claude Pro' }, codex: { state: 'ready', label: 'ChatGPT Plus' } },
      connected: { claude: CLAUDE_MODELS, codex: CODEX_MODELS }
    })
    const readAccountConsent = vi.fn(async () => ({
      state: 'on' as const,
      alsoWhenScheduled: true,
      revision: 3,
      grantedAt: 1_700_000_000_000,
      pausedPlans: ['claude' as const]
    }))
    const setAccountConsent = vi.fn()

    const result = await runFirstRunAutoPick({
      work: { ...work.bridge, readAccountConsent, setAccountConsent },
      agents: AGENTS
    })

    expect(result.pick).toEqual({ kind: 'plan', plan: 'codex', model: 'gpt-6.2-sol' })
    expect(setAccountConsent).not.toHaveBeenCalled()
  })
})
