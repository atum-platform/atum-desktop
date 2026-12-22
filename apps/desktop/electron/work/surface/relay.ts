import { z } from 'zod'

import type { WorkAgentPlans } from '../../../shared/matrix-work'
import { sortByWorkRelayRank, type WorkRelayPriority, workRelayPriorityRank } from '../../../shared/matrix-work-priority'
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

import {
  type AgentModelBootstrap,
  WorkRelaySelectionSchema,
  type WorkSubscriptionState
} from './plan-contract'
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

/** The owner's Macs that report one plan, as the picker shows them: server `liveness` is the sole authority. */
function workRelayMachines(
  state: WorkSubscriptionState, thisDevice: string | undefined, disconnectedHere: boolean, priority?: WorkRelayPriority
): WorkRelayMachine[] {
  const consent = state.consent
  // Once the owner chose which Macs may answer with the plan, only those serve it.
  const allowed = consent.state === 'on' && consent.devices.length ? new Set(consent.devices) : undefined

  return sortByWorkRelayRank(state.facts
    .filter(fact => !allowed || allowed.has(fact.deviceServiceId))
    .map(fact => {
      const online =
        fact.liveness === 'online' &&
        fact.status === 'connected' &&
        !(disconnectedHere && fact.deviceServiceId === thisDevice)

      const priorityRank = workRelayPriorityRank(priority, fact.deviceServiceId)

      return {
        id: fact.deviceServiceId,
        name: fact.displayName ?? '',
        kind: workRelayMachineKind(fact.displayName),
        online,
        ...(fact.liveness !== undefined ? { liveness: fact.liveness } : {}),
        ...(fact.livenessSource !== undefined ? { livenessSource: fact.livenessSource } : {}),
        ...(fact.lastHeartbeatAt !== undefined ? { lastHeartbeatAt: fact.lastHeartbeatAt } : {}),
        ...(fact.models ? { models: fact.models.map(model => model.id) } : {}),
        ...(thisDevice && fact.deviceServiceId === thisDevice ? { thisMac: true as const } : {}),
        ...(priorityRank ? { priorityRank } : {})
      }
    }))
}

function accountMapFromBootstrap(bootstrap: AgentModelBootstrap): Map<WorkRelayPlan, WorkSubscriptionState> {
  const map = new Map<WorkRelayPlan, WorkSubscriptionState>()
  const snapshot = bootstrap.accountSnapshot

  if (!snapshot) {
    return map
  }

  for (const plan of WORK_RELAY_PLANS) {
    const entry = snapshot.plans[plan]

    if (entry) {
      map.set(plan, {
        issuedAt: snapshot.issuedAt,
        consent: entry.consent,
        facts: entry.facts
      })
    }
  }

  return map
}

export type WorkRelaySharedBootstrapResult =
  | { status: 'ok'; bootstrap: AgentModelBootstrap; etag?: string }
  | { status: 'stale_cached'; bootstrap: AgentModelBootstrap; etag?: string; errorCode: string }
  | { status: 'error'; errorCode: string }
  | { status: 'inactive' }

export interface CreateOwnerRelayOptions {
  /** Current signed-in account epoch/generation string; changes abort in-flight reads. */
  accountEpoch?: () => string | undefined
  /** Shared account-scoped bootstrap coordinator (the single HTTP reader for model/relay state). */
  sharedBootstrap?: (principal?: string) => Promise<WorkRelaySharedBootstrapResult>
  /** Notifies the shared bootstrap coordinator on local writes/invalidations. */
  onInvalidate?: () => void
  /** The owner's saved Mac order, when one is known. It only sorts and labels rows; it never adds or removes a Mac. */
  priority?: () => Promise<WorkRelayPriority | undefined>
}

/** The native plan catalog and the existing owner-scoped selection protocol. */
export function createOwnerRelay(
  readCatalog: () => Promise<Omit<WorkAgentPlans, 'selection'> | null>,
  platform: () => DeviceServicePlatformOptions,
  now: () => number = Date.now,
  beforeSelect?: (plan: WorkRelayPlan) => Promise<void>,
  /** This Mac's device service id, so its own row can be told apart (the place icon). */
  thisDevice?: () => string | undefined,
  relayOptions?: CreateOwnerRelayOptions
) {
  async function readSelection(call: ReturnType<typeof deviceServiceCall>, principal: string) {
    return selectionSnapshot.parse(await call('work_selection_read', { agentPrincipal: principal }))
  }

  /** All operations in one read or write belong to the same signed-in owner. */
  async function ownerOptions() {
    const options = platform()
    let bearer = await options.bearer()

    return {
      bearer,
      options: {
        ...options,
        bearer: async (request?: Parameters<DeviceServicePlatformOptions['bearer']>[0]) => {
          if (request?.forceRefresh) {
            bearer = await options.bearer(request)
          }

          return bearer
        }
      }
    }
  }

  function isEpochCurrent(initiatingEpoch: string | undefined): boolean {
    if (!relayOptions?.accountEpoch) {
      return true
    }

    const current = relayOptions.accountEpoch()

    return current !== undefined && current === initiatingEpoch
  }

  function invalidate(): void {
    relayOptions?.onInvalidate?.()
  }

  function projectPlans(
    catalog: Omit<WorkAgentPlans, 'selection'>,
    account: ReadonlyMap<WorkRelayPlan, WorkSubscriptionState>,
    selectionRow: z.infer<typeof selectionSnapshot>,
    statusInfo?: { status: 'ok' | 'stale_cached' | 'error'; errorCode?: string; staleAt?: number },
    eligibility?: WorkAgentPlans['eligibility'],
    priority?: WorkRelayPriority
  ): WorkAgentPlans {
    const device = thisDevice?.()
    const machines: NonNullable<WorkAgentPlans['machines']> = {}

    for (const [plan, state] of account) {
      const rows = workRelayMachines(state, device, catalog.plans[plan]?.state === 'disconnected', priority)

      if (rows.length) {
        machines[plan] = rows
      }
    }

    const { revision: selectionRevision, selection, efforts } = selectionRow

    return {
      ...withAccountModels(catalog, account, machines, selection),
      selectionRevision,
      selection: selection && { ...selection, revision: selectionRevision },
      ...(machines && Object.keys(machines).length ? { machines } : {}),
      ...(efforts && efforts.length > 1 ? { efforts } : {}),
      ...(eligibility && Object.keys(eligibility).length ? { eligibility } : {}),
      ...(statusInfo ? statusInfo : { status: 'ok' as const })
    }
  }

  return {
    invalidate,
    async readPlans(principal: string, _revision = 0): Promise<WorkAgentPlans | null> {
      const initiatingEpoch = relayOptions?.accountEpoch?.()
      const catalog = await readCatalog()

      if (!catalog || !isEpochCurrent(initiatingEpoch)) {return null}

      if (!relayOptions?.sharedBootstrap) {
        const owner = await ownerOptions()

        if (!isEpochCurrent(initiatingEpoch)) {return null}

        const selectionRow = await readSelection(deviceServiceCall(owner.options), principal)

        if (!isEpochCurrent(initiatingEpoch)) {return null}

        return projectPlans(catalog, new Map(), selectionRow, { status: 'ok' })
      }

      const [shared, priority] = await Promise.all([
        relayOptions.sharedBootstrap(principal),
        relayOptions.priority?.().catch(() => undefined)
      ])

      if (!isEpochCurrent(initiatingEpoch) || shared.status === 'inactive') {
        return null
      }

      if (shared.status === 'error') {
        if (shared.errorCode === 'bootstrap_bad_schema') {
          try {
            const owner = await ownerOptions()

            if (!isEpochCurrent(initiatingEpoch)) {return null}

            const selectionRow = await readSelection(deviceServiceCall(owner.options), principal)

            if (!isEpochCurrent(initiatingEpoch)) {return null}

            return projectPlans(catalog, new Map(), selectionRow, {
              status: 'stale_cached',
              errorCode: shared.errorCode,
              staleAt: now()
            })
          } catch {
            if (!isEpochCurrent(initiatingEpoch)) {return null}
          }
        }

        return {
          ...catalog,
          selection: null,
          status: 'error',
          errorCode: shared.errorCode,
          staleAt: now()
        }
      }

      if (!shared.bootstrap.accountSnapshot) {
        return {
          ...catalog,
          selection: null,
          status: 'error',
          errorCode: 'bootstrap_bad_reply',
          staleAt: now()
        }
      }

      const entry = shared.bootstrap.agents.find(each => each.agentPrincipal === principal)

      if (!entry) {
        return {
          ...catalog,
          selection: null,
          status: 'error',
          errorCode: shared.status === 'stale_cached' ? shared.errorCode : 'bootstrap_agent_missing',
          staleAt: now()
        }
      }

      const selectionRow: z.infer<typeof selectionSnapshot> = {
        revision: entry.workSelection.revision,
        selection: entry.workSelection.selection,
        efforts: entry.workSelection.efforts
      }

      return projectPlans(
        catalog,
        accountMapFromBootstrap(shared.bootstrap),
        selectionRow,
        shared.status === 'stale_cached'
          ? { status: 'stale_cached', errorCode: shared.errorCode, staleAt: now() }
          : { status: 'ok' },
        Object.fromEntries(entry.planEligibility.plans.map(row => [row.plan, { status: row.status, machines: row.machines }])),
        priority
      )
    },
    async select(principal: string, model: string, plan: WorkRelayPlan = 'codex', effort?: WorkRelayEffort, expectedRevision?: number) {
      await beforeSelect?.(plan)
      const { options } = await ownerOptions()
      const call = deviceServiceCall(options)

      const write = async (revision: number, deviceServiceId?: string | null) => {
        const saved = WorkRelaySelectionSchema.parse(await call('work_selection_set', {
          agentPrincipal: principal, expectedRevision: revision, requireConsent: true,
          selection: { provider: 'atum-work', plan, model, ...(effort ? { effort } : {}),
            ...(deviceServiceId === undefined ? {} : { deviceServiceId }) }
        }))
        if (saved.plan !== plan || saved.model !== model || saved.effort !== effort ||
            saved.deviceServiceId !== (deviceServiceId ?? undefined)) {
          throw new Error('work_selection_receipt_mismatch')
        }

        invalidate()

        return saved
      }

      // Onboarding writes only against the revision it observed, without retrying a newer choice.
      if (expectedRevision !== undefined) {return write(expectedRevision)}

      const snapshot = await readSelection(call, principal)
      const pin = snapshot.selection?.deviceServiceId
      const deviceServiceId = pin ? (snapshot.selection?.plan === plan ? pin : null) : undefined

      try {
        return await write(snapshot.revision, deviceServiceId)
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

        return write(latest.revision, deviceServiceId)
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

    const disconnectedHere = own?.state === 'disconnected'
    const eligible = serving.filter(
      machine => facts.get(machine.id)?.status !== 'disconnected' && !(disconnectedHere && machine.thisMac)
    )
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
