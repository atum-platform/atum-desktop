import { z } from 'zod'

import type { WorkAgentPlans } from '../../../shared/matrix-work'
import {
  WORK_RELAY_EFFORTS,
  WORK_RELAY_PLANS,
  type WorkPlanModel,
  type WorkRelayEffort,
  type WorkRelayMachine,
  workRelayMachineKind,
  type WorkRelayPlan,
  type WorkRelaySelection
} from '../../../shared/matrix-work-relay'

import { WorkRelaySelectionSchema, type WorkSubscriptionState, WorkSubscriptionStateSchema } from './plan-contract'
import { deviceServiceCall, type DeviceServicePlatformOptions } from './platform'

/**
 * The selection read. `efforts` (the levels the platform keeps with a plan selection) is read when
 * the platform sends it, so the picker offers a thinking column for plan models only once a level
 * can be saved; until then the reply carries no such field and the column stays away.
 */
const selectionSnapshot = z.object({
  revision: z.number().int().nonnegative(),
  selection: WorkRelaySelectionSchema.omit({ revision: true }).nullable(),
  efforts: z.array(z.enum(WORK_RELAY_EFFORTS)).max(WORK_RELAY_EFFORTS.length).optional()
}).strict()

/**
 * A Mac's plan fact is re-sent at least hourly while its Work runs (plan-facts.ts REFRESH_MS, checked
 * every minute). Silence for longer than this means the Mac is asleep, quit or off the network.
 */
export const WORK_RELAY_MACHINE_FRESH_MS = 90 * 60_000

/** The owner's Macs that report one plan, as the picker shows them: non-secret identity and state only. */
export function workRelayMachines(state: WorkSubscriptionState, now: number, thisDevice?: string): WorkRelayMachine[] {
  const consent = state.consent
  // Once the owner chose which Macs may answer with the plan, only those serve it.
  const allowed = consent.state === 'on' && consent.devices.length ? new Set(consent.devices) : undefined

  return state.facts
    .filter(fact => !allowed || allowed.has(fact.deviceServiceId))
    .map(fact => ({
      id: fact.deviceServiceId,
      name: fact.displayName ?? '',
      kind: workRelayMachineKind(fact.displayName),
      online: fact.status === 'connected' && (fact.observedAt === undefined || now - fact.observedAt <= WORK_RELAY_MACHINE_FRESH_MS),
      ...(fact.models ? { models: fact.models.map(model => model.id) } : {}),
      ...(thisDevice && fact.deviceServiceId === thisDevice ? { thisMac: true as const } : {})
    }))
}

/** The native plan catalog and the existing owner-scoped selection protocol. */
export function createOwnerRelay(
  readCatalog: () => Promise<Omit<WorkAgentPlans, 'selection'> | null>,
  platform: () => DeviceServicePlatformOptions,
  now: () => number = Date.now,
  beforeSelect?: () => Promise<void>,
  /** This Mac's device service id, so its own row can be told apart (the place icon). */
  thisDevice?: () => string | undefined
) {
  async function readSelection(call: ReturnType<typeof deviceServiceCall>, principal: string) {
    return selectionSnapshot.parse(await call('work_selection_read', { agentPrincipal: principal }))
  }

  /** Each plan's account read. A plan whose read fails shows no Macs; nothing else changes. */
  async function readAccountPlans(call: ReturnType<typeof deviceServiceCall>) {
    const rows = await Promise.all(WORK_RELAY_PLANS.map(async plan => {
      try {
        let value: unknown
        try {
          value = await call('work_subscription_read', { provider: plan, modelEfforts: true })
        } catch (error) {
          if (!(error instanceof Error && 'status' in error && error.status === 400)) {throw error}

          value = await call('work_subscription_read', { provider: plan })
        }
        const state = WorkSubscriptionStateSchema.parse(value)

        return state.consent.provider === plan && state.facts.every(fact => fact.provider === plan)
          ? [plan, state] as const
          : undefined
      } catch {
        return undefined
      }
    }))

    return new Map(rows.filter(row => row !== undefined))
  }

  return {
    async readPlans(principal: string): Promise<WorkAgentPlans | null> {
      const catalog = await readCatalog()

      if (!catalog) {return null}

      const call = deviceServiceCall(platform())
      const [{ revision, selection, efforts }, account] = await Promise.all([readSelection(call, principal), readAccountPlans(call)])
      const at = now()
      const device = thisDevice?.()
      const machines: NonNullable<WorkAgentPlans['machines']> = {}

      for (const [plan, state] of account) {
        const rows = workRelayMachines(state, at, device)

        if (rows.length) {machines[plan] = rows}
      }

      return {
        ...withAccountModels(catalog, account, machines, selection),
        selection: selection && { ...selection, revision },
        ...(machines && Object.keys(machines).length ? { machines } : {}),
        ...(efforts && efforts.length > 1 ? { efforts } : {})
      }
    },
    async select(principal: string, model: string, plan: WorkRelayPlan = 'codex', effort?: WorkRelayEffort) {
      await beforeSelect?.()
      const options = platform()
      // The read, write and possible retry all belong to the same signed-in owner.
      const bearer = await options.bearer()
      const call = deviceServiceCall({ ...options, bearer: async () => bearer })

      const snapshot = await readSelection(call, principal)
      const pin = snapshot.selection?.deviceServiceId
      const deviceServiceId = pin ? (snapshot.selection?.plan === plan ? pin : null) : undefined
      const write = async (expectedRevision: number) => {
        const saved = WorkRelaySelectionSchema.parse(await call('work_selection_set', {
          agentPrincipal: principal, expectedRevision,
          selection: { provider: 'atum-work', plan, model, ...(effort ? { effort } : {}),
            ...(deviceServiceId === undefined ? {} : { deviceServiceId }) }
        }))
        if (saved.plan !== plan || saved.model !== model || saved.effort !== effort ||
            saved.deviceServiceId !== (deviceServiceId ?? undefined)) {
          throw new Error('work_selection_receipt_mismatch')
        }

        return saved
      }

      try {
        return await write(snapshot.revision)
      } catch (error) {
        // The selection write's only 409 is a revision conflict. A concurrent pick can win again.
        if (!(error instanceof Error && 'status' in error && error.status === 409)) {
          throw error
        }

        const latest = await readSelection(call, principal)

        if (latest.revision === snapshot.revision ||
            latest.selection?.deviceServiceId !== pin ||
            (pin && latest.selection?.plan !== snapshot.selection?.plan)) {
          throw error
        }

        return write(latest.revision)
      }
    }
  }
}

/**
 * Keep every reachable model while retaining its device-specific observations. Automatic routing
 * may use any consented Mac that serves a model, so only advertise levels they all support.
 */
function withAccountModels(
  catalog: Omit<WorkAgentPlans, 'selection'>,
  account: ReadonlyMap<WorkRelayPlan, WorkSubscriptionState>,
  machines: NonNullable<WorkAgentPlans['machines']>,
  selection: Omit<WorkRelaySelection, 'revision'> | null
): Omit<WorkAgentPlans, 'selection'> {
  const plans = { ...catalog.plans }

  for (const plan of WORK_RELAY_PLANS) {
    const own = plans[plan]
    const serving = machines[plan] ?? []
    const facts = new Map(account.get(plan)?.facts.map(fact => [fact.deviceServiceId, fact]))
    const models = new Map((own?.models ?? []).map(model => [model.id, model]))

    for (const machine of serving) {
      if (!machine.online) {continue}

      for (const model of facts.get(machine.id)?.models ?? []) {
        if (!models.has(model.id)) {models.set(model.id, model)}
      }
    }
    if (!models.size) {continue}

    const eligible = serving.filter(machine => facts.get(machine.id)?.status !== 'disconnected')
    const advertised = [...models.values()].map(({ id, displayName }): WorkPlanModel => {
      const pinned = selection?.plan === plan ? selection.deviceServiceId : undefined
      const candidates = eligible.flatMap(machine => {
        if (pinned && machine.id !== pinned) {return []}
        const catalog = facts.get(machine.id)?.models
        if (pinned ? !catalog?.some(model => model.id === id) : catalog?.length && !catalog.some(model => model.id === id)) {
          return []
        }

        const fact = catalog?.find(model => model.id === id)
        const native = machine.thisMac ? own?.models?.find(model => model.id === id) : undefined

        return [native ?? fact]
      })
      const efforts = candidates.length
        ? WORK_RELAY_EFFORTS.filter(level => candidates.every(model => model?.efforts?.includes(level)))
        : []
      const defaultEffort = efforts.find(level => candidates.every(model => model?.defaultEffort === level))

      return { id, displayName, ...(efforts.length ? { efforts } : {}), ...(defaultEffort ? { defaultEffort } : {}) }
    })

    plans[plan] = { state: 'connected', models: advertised }
  }

  return { ...catalog, plans }
}
