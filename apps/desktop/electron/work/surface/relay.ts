import { z } from 'zod'

import type { WorkAgentPlans } from '../../../shared/matrix-work'
import {
  WORK_RELAY_EFFORTS,
  WORK_RELAY_PLANS,
  type WorkRelayEffort,
  type WorkRelayMachine,
  workRelayMachineKind,
  type WorkRelayPlan
} from '../../../shared/matrix-work-relay'

import { WorkRelaySelectionSchema, type WorkSubscriptionState } from './plan-contract'
import { createWorkConsentClient, deviceServiceCall, type DeviceServicePlatformOptions } from './platform'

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
function workRelayMachines(
  state: WorkSubscriptionState, now: number, thisDevice: string | undefined, disconnectedHere: boolean
): WorkRelayMachine[] {
  const consent = state.consent
  // Once the owner chose which Macs may answer with the plan, only those serve it.
  const allowed = consent.state === 'on' && consent.devices.length ? new Set(consent.devices) : undefined

  return state.facts
    .filter(fact => !allowed || allowed.has(fact.deviceServiceId))
    .map(fact => ({
      id: fact.deviceServiceId,
      name: fact.displayName ?? '',
      kind: workRelayMachineKind(fact.displayName),
      online: fact.status === 'connected' && !(disconnectedHere && fact.deviceServiceId === thisDevice) &&
        (fact.observedAt === undefined || now - fact.observedAt <= WORK_RELAY_MACHINE_FRESH_MS),
      ...(fact.models ? { models: fact.models.map(model => model.id) } : {}),
      ...(thisDevice && fact.deviceServiceId === thisDevice ? { thisMac: true as const } : {})
    }))
}

/** The native plan catalog and the existing owner-scoped selection protocol. */
export function createOwnerRelay(
  readCatalog: () => Promise<Omit<WorkAgentPlans, 'selection'> | null>,
  platform: () => DeviceServicePlatformOptions,
  now: () => number = Date.now,
  beforeSelect?: (plan: WorkRelayPlan) => Promise<void>,
  /** This Mac's device service id, so its own row can be told apart (the place icon). */
  thisDevice?: () => string | undefined
) {
  async function readSelection(call: ReturnType<typeof deviceServiceCall>, principal: string) {
    return selectionSnapshot.parse(await call('work_selection_read', { agentPrincipal: principal }))
  }

  /** All operations in one read or write belong to the same signed-in owner. */
  async function ownerOptions() {
    const options = platform()
    const bearer = await options.bearer()

    return { bearer, options: { ...options, bearer: async () => bearer } }
  }

  async function readAccountPlans(options: DeviceServicePlatformOptions) {
    const consent = createWorkConsentClient(options)
    const rows = await Promise.all(WORK_RELAY_PLANS.map(async plan => {
      try {
        return [plan, await consent.read(plan)] as const
      } catch {
        return undefined
      }
    }))

    return new Map(rows.filter(row => row !== undefined))
  }

  const pendingAccountPlans = new Map<string, ReturnType<typeof readAccountPlans>>()

  function sharedAccountPlans({ options, bearer }: Awaited<ReturnType<typeof ownerOptions>>, revision: number) {
    const key = JSON.stringify([options.endpoint, bearer, revision])
    const pending = pendingAccountPlans.get(key)

    if (pending) {return pending}

    const result = readAccountPlans(options).finally(() => {pendingAccountPlans.delete(key)})
    pendingAccountPlans.set(key, result)

    return result
  }

  return {
    async readPlans(principal: string, revision = 0): Promise<WorkAgentPlans | null> {
      const catalog = await readCatalog()

      if (!catalog) {return null}

      const owner = await ownerOptions()
      const [{ revision: selectionRevision, selection, efforts }, account] = await Promise.all([
        readSelection(deviceServiceCall(owner.options), principal), sharedAccountPlans(owner, revision)
      ])
      const at = now()
      const device = thisDevice?.()
      const machines: NonNullable<WorkAgentPlans['machines']> = {}

      for (const [plan, state] of account) {
        const rows = workRelayMachines(state, at, device, catalog.plans[plan]?.state === 'disconnected')

        if (rows.length) {machines[plan] = rows}
      }

      return {
        ...withAccountModels(catalog, account, machines),
        selectionRevision,
        selection: selection && { ...selection, revision: selectionRevision },
        ...(machines && Object.keys(machines).length ? { machines } : {}),
        ...(efforts && efforts.length > 1 ? { efforts } : {})
      }
    },
    async select(principal: string, model: string, plan: WorkRelayPlan = 'codex', effort?: WorkRelayEffort, expectedRevision?: number) {
      await beforeSelect?.(plan)
      const { options } = await ownerOptions()
      const call = deviceServiceCall(options)

      const write = async (revision: number) => WorkRelaySelectionSchema.parse(
        await call('work_selection_set', {
          agentPrincipal: principal, expectedRevision: revision, selection: { provider: 'atum-work', plan, model, ...(effort ? { effort } : {}) }
        })
      )

      // An automatic choice may replace only what the onboarding pass observed.
      if (expectedRevision !== undefined) {return write(expectedRevision)}

      const { revision } = await readSelection(call, principal)

      try {
        return await write(revision)
      } catch (error) {
        // The selection write's only 409 is a revision conflict. A concurrent pick can win again.
        if (!(error instanceof Error && 'status' in error && error.status === 409)) {
          throw error
        }

        const latest = await readSelection(call, principal)

        if (latest.revision === revision) {
          throw error
        }

        return write(latest.revision)
      }
    }
  }
}

/**
 * A plan another of the owner's Macs serves is a real choice even when this Mac lacks it: the
 * platform checks the pick against every Mac's facts (0540 `work_selection_set`). This Mac's own
 * catalog wins; another Mac's signed-in plan fills in what this Mac does not list.
 */
function withAccountModels(
  catalog: Omit<WorkAgentPlans, 'selection'>,
  account: ReadonlyMap<WorkRelayPlan, WorkSubscriptionState>,
  machines: NonNullable<WorkAgentPlans['machines']>
): Omit<WorkAgentPlans, 'selection'> {
  const plans = { ...catalog.plans }

  for (const plan of WORK_RELAY_PLANS) {
    const own = plans[plan]
    const online = new Set(machines[plan]?.filter(machine => machine.online).map(machine => machine.id))

    if ((own?.state === 'connected' && own.models?.length) || !online.size) {continue}

    const models = (account.get(plan)?.facts ?? [])
      .filter(fact => online.has(fact.deviceServiceId))
      .flatMap(fact => fact.models ?? [])
      .filter((model, index, all) => all.findIndex(each => each.id === model.id) === index)

    if (models.length) {
      plans[plan] = { state: 'connected', models }
    }
  }

  return { ...catalog, plans }
}
