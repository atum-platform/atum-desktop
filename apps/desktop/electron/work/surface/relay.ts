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

import {
  type AgentModelBootstrap,
  AgentModelBootstrapSchema,
  WorkRelaySelectionSchema,
  type WorkSubscriptionState
} from './plan-contract'
import {
  createWorkConsentClient,
  deviceServiceCall,
  type DeviceServicePlatformOptions,
  isWorkBootstrapV2Enabled
} from './platform'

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
 * Used only for legacy facts that predate `0606_work_liveness_and_bootstrap.sql`.
 */
export const WORK_RELAY_MACHINE_FRESH_MS = 90 * 60_000

/** In-memory TTL for coalesced account/bootstrap reads; invalidated immediately on writes/revisions. */
export const WORK_RELAY_CACHE_TTL_MS = 30_000

const BOOTSTRAP_TIMEOUT_MS = 20_000

/** The owner's Macs that report one plan, as the picker shows them: non-secret identity and state only. */
function workRelayMachines(
  state: WorkSubscriptionState, now: number, thisDevice: string | undefined, disconnectedHere: boolean
): WorkRelayMachine[] {
  const consent = state.consent
  // Once the owner chose which Macs may answer with the plan, only those serve it.
  const allowed = consent.state === 'on' && consent.devices.length ? new Set(consent.devices) : undefined

  return state.facts
    .filter(fact => !allowed || allowed.has(fact.deviceServiceId))
    .map(fact => {
      const online = fact.liveness !== undefined
        ? fact.liveness === 'online' && fact.status === 'connected' && !(disconnectedHere && fact.deviceServiceId === thisDevice)
        : fact.status === 'connected' && !(disconnectedHere && fact.deviceServiceId === thisDevice) &&
          (fact.observedAt === undefined || now - fact.observedAt <= WORK_RELAY_MACHINE_FRESH_MS)

      return {
        id: fact.deviceServiceId,
        name: fact.displayName ?? '',
        kind: workRelayMachineKind(fact.displayName),
        online,
        ...(fact.liveness !== undefined ? { liveness: fact.liveness } : {}),
        ...(fact.livenessSource !== undefined ? { livenessSource: fact.livenessSource } : {}),
        ...(fact.lastHeartbeatAt !== undefined ? { lastHeartbeatAt: fact.lastHeartbeatAt } : {}),
        ...(fact.models ? { models: fact.models.map(model => model.id) } : {}),
        ...(thisDevice && fact.deviceServiceId === thisDevice ? { thisMac: true as const } : {})
      }
    })
}

function bootstrapEndpointFor(deviceServicesEndpoint: string): string | undefined {
  try {
    const url = new URL(deviceServicesEndpoint)

    if (!url.pathname.endsWith('/device-services')) {
      return undefined
    }

    url.pathname = `${url.pathname.slice(0, -'/device-services'.length)}/agents/model-bootstrap`
    url.search = '?includeAccount=1'
    url.hash = ''

    return url.href
  } catch {
    return undefined
  }
}

function errorCodeFrom(error: unknown): string {
  if (error instanceof Error) {
    if ('status' in error && typeof error.status === 'number') {
      return `http_${error.status}`
    }

    if (error.name === 'TimeoutError') {
      return 'timeout'
    }

    return error.message || 'request_failed'
  }

  return 'request_failed'
}

function isHttpStatus(error: unknown, status: number): boolean {
  return error instanceof Error && 'status' in error && error.status === status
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

interface AccountCacheEntry {
  revision: number
  cacheEpoch: number
  fetchedAt: number
  etag?: string
  snapshotRevision?: number
  bootstrap?: AgentModelBootstrap
  account: Map<WorkRelayPlan, WorkSubscriptionState>
  selections: Map<string, z.infer<typeof selectionSnapshot>>
  errorCode?: string
}

export type WorkRelaySharedBootstrapResult =
  | { status: 'ok'; bootstrap: AgentModelBootstrap; etag?: string }
  | { status: 'stale_cached'; bootstrap: AgentModelBootstrap; etag?: string; errorCode: string }
  | { status: 'fallback' }
  | { status: 'error'; errorCode: string }
  | { status: 'inactive' }

export interface CreateOwnerRelayOptions {
  /** Override `ATUM_WORK_BOOTSTRAP_V2` check (tests or explicit config). */
  bootstrapV2?: () => boolean
  /** Current signed-in account epoch/generation string; changes abort in-flight bootstrap writes/callbacks. */
  accountEpoch?: () => string | undefined
  /** Shared account-scoped bootstrap coordinator (deduplicates Main + Work into 1 HTTP GET). */
  sharedBootstrap?: () => Promise<WorkRelaySharedBootstrapResult>
  /** Notifies the shared bootstrap coordinator on local writes/invalidations. */
  onInvalidate?: () => void
  /** Callback invoked whenever a standalone `WorkRelay` fetches a fresh `model-bootstrap` payload. */
  onBootstrap?: (bootstrap: AgentModelBootstrap, meta?: { isCurrent: () => boolean }) => void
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
  const bootstrapV2 = relayOptions?.bootstrapV2 ?? (() => isWorkBootstrapV2Enabled())

  async function readSelection(call: ReturnType<typeof deviceServiceCall>, principal: string) {
    return selectionSnapshot.parse(await call('work_selection_read', { agentPrincipal: principal }))
  }

  /** All operations in one read or write belong to the same signed-in owner. */
  async function ownerOptions() {
    const options = platform()
    const bearer = await options.bearer()

    return { bearer, options: { ...options, bearer: async () => bearer } }
  }

  async function readLegacyAccountPlans(
    options: DeviceServicePlatformOptions,
    previous?: ReadonlyMap<WorkRelayPlan, WorkSubscriptionState>
  ): Promise<{ account: Map<WorkRelayPlan, WorkSubscriptionState>; errorCode?: string; hadFailure: boolean }> {
    const consent = createWorkConsentClient(options)
    let firstError: string | undefined
    let hadFailure = false

    const rows = await Promise.all(WORK_RELAY_PLANS.map(async plan => {
      try {
        return [plan, await consent.read(plan, plan !== 'opencode-go')] as const
      } catch (error) {
        // Legacy endpoints return 404 when a plan has never been reported for the account.
        if (isHttpStatus(error, 404)) {
          return undefined
        }

        hadFailure = true
        firstError ??= errorCodeFrom(error)
        const preserved = previous?.get(plan)

        return preserved ? ([plan, preserved] as const) : undefined
      }
    }))

    return {
      account: new Map(rows.filter((row): row is readonly [WorkRelayPlan, WorkSubscriptionState] => row !== undefined)),
      ...(firstError ? { errorCode: firstError } : {}),
      hadFailure
    }
  }

  // Account-scoped in-memory cache keyed by [endpoint, bearer].
  const cache = new Map<string, AccountCacheEntry>()
  const bootstrapUnsupportedEndpoints = new Set<string>()
  let cacheEpoch = 0
  type BootstrapFetchOutcome = { entry?: AccountCacheEntry; fallback?: true; errorCode?: string; aborted?: true }
  const pendingBootstrap = new Map<string, Promise<BootstrapFetchOutcome>>()
  const pendingLegacyAccount = new Map<string, ReturnType<typeof readLegacyAccountPlans>>()

  function ownerKey(endpoint: string, bearer: string, epoch?: string): string {
    return JSON.stringify([endpoint, bearer, epoch ?? ''])
  }

  function isEpochCurrent(initiatingEpoch: string | undefined): boolean {
    if (!relayOptions?.accountEpoch) {
      return true
    }

    const current = relayOptions.accountEpoch()

    return current !== undefined && current === initiatingEpoch
  }

  function entryFromBootstrap(
    bootstrap: AgentModelBootstrap,
    etag: string | undefined,
    existing: AccountCacheEntry | undefined,
    revision: number
  ): AccountCacheEntry {
    const selections = new Map(existing?.selections ?? [])

    for (const agent of bootstrap.agents) {
      selections.set(agent.agentPrincipal, {
        revision: agent.workSelection.revision,
        selection: agent.workSelection.selection,
        efforts: agent.workSelection.efforts
      })
    }

    return {
      revision,
      cacheEpoch,
      fetchedAt: now(),
      etag: etag ?? existing?.etag,
      snapshotRevision: bootstrap.snapshotRevision,
      bootstrap,
      account: bootstrap.accountSnapshot ? accountMapFromBootstrap(bootstrap) : (existing?.account ?? new Map()),
      selections
    }
  }

  function invalidate(): void {
    cacheEpoch += 1
    pendingBootstrap.clear()
    for (const entry of cache.values()) {
      entry.fetchedAt = 0
    }
    relayOptions?.onInvalidate?.()
  }

  function seedBootstrap(
    endpoint: string,
    bearer: string,
    bootstrap: AgentModelBootstrap,
    etag?: string,
    expectedEpoch?: string
  ): void {
    if (expectedEpoch !== undefined && !isEpochCurrent(expectedEpoch)) {
      return
    }

    const key = ownerKey(endpoint, bearer, expectedEpoch ?? relayOptions?.accountEpoch?.())
    const existing = cache.get(key)
    cache.set(key, entryFromBootstrap(bootstrap, etag, existing, existing?.revision ?? 0))
  }

  async function fetchBootstrap(
    owner: Awaited<ReturnType<typeof ownerOptions>>,
    revision: number,
    initiatingEpoch: string | undefined
  ): Promise<BootstrapFetchOutcome> {
    if (!isEpochCurrent(initiatingEpoch)) {
      return { aborted: true }
    }

    const endpoint = owner.options.endpoint
    const key = ownerKey(endpoint, owner.bearer, initiatingEpoch)
    const existing = cache.get(key)

    // When Main supplies a shared coordinator, both Main and Work share ONE in-flight GET and
    // ONE cached snapshot independent of per-surface `surfaceRevision`.
    if (relayOptions?.sharedBootstrap) {
      const shared = await relayOptions.sharedBootstrap()

      if (!isEpochCurrent(initiatingEpoch)) {
        return { aborted: true }
      }

      if (shared.status === 'inactive') {
        return { aborted: true }
      }

      if (shared.status === 'fallback') {
        return { fallback: true }
      }

      if (shared.status === 'error') {
        return {
          ...(existing ? { entry: existing } : {}),
          errorCode: shared.errorCode
        }
      }

      if (!shared.bootstrap.accountSnapshot) {
        return {
          ...(existing ? { entry: existing } : {}),
          errorCode: 'bootstrap_bad_reply'
        }
      }

      const updated = entryFromBootstrap(shared.bootstrap, shared.etag, existing, revision)
      cache.set(key, updated)

      if (shared.status === 'stale_cached') {
        return { entry: updated, errorCode: shared.errorCode }
      }

      return { entry: updated }
    }

    const url = bootstrapEndpointFor(endpoint)

    if (!url || bootstrapUnsupportedEndpoints.has(endpoint)) {
      return { fallback: true }
    }

    const at = now()

    // Key V2 bootstrap freshness by invalidation epoch (never per-surface `surfaceRevision`), so
    // seeded snapshots and concurrent reads across revisions coalesce into a single GET.
    if (
      existing?.bootstrap &&
      existing.cacheEpoch === cacheEpoch &&
      at - existing.fetchedAt < WORK_RELAY_CACHE_TTL_MS &&
      !existing.errorCode
    ) {
      return { entry: existing }
    }

    const runEpoch = cacheEpoch
    const inflightKey = JSON.stringify([endpoint, owner.bearer, runEpoch])
    const pending = pendingBootstrap.get(inflightKey)

    if (pending) {
      return pending
    }

    const run = (async (): Promise<BootstrapFetchOutcome> => {
      const doFetch = owner.options.fetch ?? fetch

      try {
        const response = await doFetch(url, {
          method: 'GET',
          redirect: 'error',
          headers: {
            accept: 'application/json',
            authorization: `Bearer ${owner.bearer}`,
            ...(existing?.etag ? { 'if-none-match': existing.etag } : {})
          },
          signal: AbortSignal.timeout(BOOTSTRAP_TIMEOUT_MS)
        })

        if (!isEpochCurrent(initiatingEpoch)) {
          await response.body?.cancel().catch(() => undefined)

          return { aborted: true }
        }

        // Older Shells before Slice 1 may reject model-bootstrap with 400, 404, or 405.
        if (response.status === 400 || response.status === 404 || response.status === 405) {
          await response.body?.cancel().catch(() => undefined)
          bootstrapUnsupportedEndpoints.add(endpoint)

          return { fallback: true }
        }

        if (response.status === 304 && existing?.bootstrap) {
          const nextEtag = response.headers.get('etag') ?? existing.etag
          const updated: AccountCacheEntry = {
            ...existing,
            revision,
            cacheEpoch: runEpoch,
            fetchedAt: now(),
            etag: nextEtag,
            errorCode: undefined
          }

          if (runEpoch === cacheEpoch && isEpochCurrent(initiatingEpoch)) {
            cache.set(key, updated)
          }

          return { entry: updated }
        }

        if (!response.ok) {
          await response.body?.cancel().catch(() => undefined)

          return {
            ...(existing ? { entry: existing } : {}),
            errorCode: `bootstrap_${response.status}`
          }
        }

        const raw: unknown = await response.json()

        if (!isEpochCurrent(initiatingEpoch)) {
          return { aborted: true }
        }

        const parsed = AgentModelBootstrapSchema.safeParse(raw)

        if (!parsed.success || !parsed.data.accountSnapshot) {
          return {
            ...(existing ? { entry: existing } : {}),
            errorCode: 'bootstrap_bad_reply'
          }
        }

        const etag = response.headers.get('etag') ?? undefined
        const selections = new Map<string, z.infer<typeof selectionSnapshot>>()

        for (const agent of parsed.data.agents) {
          selections.set(agent.agentPrincipal, {
            revision: agent.workSelection.revision,
            selection: agent.workSelection.selection,
            efforts: agent.workSelection.efforts
          })
        }

        const updated: AccountCacheEntry = {
          revision,
          cacheEpoch: runEpoch,
          fetchedAt: now(),
          etag,
          snapshotRevision: parsed.data.snapshotRevision,
          bootstrap: parsed.data,
          account: accountMapFromBootstrap(parsed.data),
          selections
        }

        if (!isEpochCurrent(initiatingEpoch)) {
          return { aborted: true }
        }

        if (runEpoch === cacheEpoch) {
          cache.set(key, updated)
        }

        relayOptions?.onBootstrap?.(parsed.data, { isCurrent: () => isEpochCurrent(initiatingEpoch) })

        return { entry: updated }
      } catch (error) {
        if (!isEpochCurrent(initiatingEpoch)) {
          return { aborted: true }
        }

        return {
          ...(existing ? { entry: existing } : {}),
          errorCode: errorCodeFrom(error)
        }
      }
    })().finally(() => {
      if (pendingBootstrap.get(inflightKey) === run) {
        pendingBootstrap.delete(inflightKey)
      }
    })

    pendingBootstrap.set(inflightKey, run)

    return run
  }

  function sharedLegacyAccountPlans(
    { options, bearer }: Awaited<ReturnType<typeof ownerOptions>>,
    revision: number,
    initiatingEpoch?: string
  ) {
    const key = ownerKey(options.endpoint, bearer, initiatingEpoch)
    const existing = cache.get(key)
    const at = now()

    if (
      existing &&
      existing.revision === revision &&
      at - existing.fetchedAt < WORK_RELAY_CACHE_TTL_MS &&
      !existing.errorCode
    ) {
      return Promise.resolve({ account: existing.account, hadFailure: false as const })
    }

    const inflightKey = JSON.stringify([options.endpoint, bearer, revision, initiatingEpoch ?? ''])
    const pending = pendingLegacyAccount.get(inflightKey)

    if (pending) {
      return pending
    }

    const result = readLegacyAccountPlans(options, existing?.account)
      .then(outcome => {
        if (!isEpochCurrent(initiatingEpoch)) {
          return outcome
        }

        const prev = cache.get(key)
        cache.set(key, {
          revision,
          cacheEpoch,
          fetchedAt: now(),
          etag: prev?.etag,
          snapshotRevision: prev?.snapshotRevision,
          bootstrap: prev?.bootstrap,
          account: outcome.account,
          selections: prev?.selections ?? new Map(),
          errorCode: outcome.errorCode
        })

        return outcome
      })
      .finally(() => {
        if (pendingLegacyAccount.get(inflightKey) === result) {
          pendingLegacyAccount.delete(inflightKey)
        }
      })
    pendingLegacyAccount.set(inflightKey, result)

    return result
  }

  function projectPlans(
    catalog: Omit<WorkAgentPlans, 'selection'>,
    account: ReadonlyMap<WorkRelayPlan, WorkSubscriptionState>,
    selectionRow: z.infer<typeof selectionSnapshot>,
    statusInfo?: { status: 'ok' | 'stale_cached' | 'error'; errorCode?: string; staleAt?: number }
  ): WorkAgentPlans {
    const at = now()
    const device = thisDevice?.()
    const machines: NonNullable<WorkAgentPlans['machines']> = {}

    for (const [plan, state] of account) {
      const rows = workRelayMachines(state, at, device, catalog.plans[plan]?.state === 'disconnected')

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
      ...(statusInfo ? statusInfo : { status: 'ok' as const })
    }
  }

  return {
    invalidate,
    seedBootstrap,
    async readPlans(principal: string, revision = 0): Promise<WorkAgentPlans | null> {
      const initiatingEpoch = relayOptions?.accountEpoch?.()
      const catalog = await readCatalog()

      if (!catalog || !isEpochCurrent(initiatingEpoch)) {return null}

      const owner = await ownerOptions()

      if (!isEpochCurrent(initiatingEpoch)) {return null}

      const key = ownerKey(owner.options.endpoint, owner.bearer, initiatingEpoch)

      if (bootstrapV2()) {
        const result = await fetchBootstrap(owner, revision, initiatingEpoch)

        if (result.aborted || !isEpochCurrent(initiatingEpoch)) {
          return null
        }

        if (!result.fallback) {
          if (result.errorCode) {
            const cachedSelection = result.entry?.selections.get(principal)

            if (result.entry && cachedSelection) {
              return projectPlans(catalog, result.entry.account, cachedSelection, {
                status: 'stale_cached',
                errorCode: result.errorCode,
                staleAt: now()
              })
            }

            return {
              ...catalog,
              selection: null,
              status: 'error',
              errorCode: result.errorCode,
              staleAt: now()
            }
          }

          if (result.entry) {
            let selectionRow = result.entry.selections.get(principal)

            if (!selectionRow) {
              // Newly created agent beyond bootstrap's 64-agent page: read its selection while reusing accountSnapshot.
              try {
                selectionRow = await readSelection(deviceServiceCall(owner.options), principal)

                if (!isEpochCurrent(initiatingEpoch)) {
                  return null
                }

                result.entry.selections.set(principal, selectionRow)
              } catch (error) {
                return {
                  ...catalog,
                  selection: null,
                  status: 'error',
                  errorCode: errorCodeFrom(error),
                  staleAt: now()
                }
              }
            }

            return projectPlans(catalog, result.entry.account, selectionRow, { status: 'ok' })
          }
        }
      }

      // Legacy fallback path (400/404/405 on pre-Slice-1 Shell or ATUM_WORK_BOOTSTRAP_V2=0).
      if (!isEpochCurrent(initiatingEpoch)) {return null}

      const prior = cache.get(key)
      let selectionValue: z.infer<typeof selectionSnapshot> | undefined
      let selectionError: unknown
      const [, accountOutcome] = await Promise.all([
        readSelection(deviceServiceCall(owner.options), principal).then(
          value => { selectionValue = value },
          error => { selectionError = error }
        ),
        sharedLegacyAccountPlans(owner, revision, initiatingEpoch)
      ])

      if (!isEpochCurrent(initiatingEpoch)) {
        return null
      }

      if (!selectionValue) {
        const cachedSelection = prior?.selections.get(principal)

        if (cachedSelection) {
          return projectPlans(catalog, accountOutcome.account.size ? accountOutcome.account : prior!.account, cachedSelection, {
            status: 'stale_cached',
            errorCode: errorCodeFrom(selectionError),
            staleAt: now()
          })
        }

        throw selectionError
      }

      if (!isEpochCurrent(initiatingEpoch)) {
        return null
      }

      const currentEntry = cache.get(key)

      if (currentEntry) {
        currentEntry.selections.set(principal, selectionValue)
      }

      const statusInfo = accountOutcome.hadFailure
        ? {
            status: accountOutcome.account.size > 0 ? ('stale_cached' as const) : ('error' as const),
            errorCode: accountOutcome.errorCode ?? 'account_plans_failed',
            staleAt: now()
          }
        : { status: 'ok' as const }

      return projectPlans(catalog, accountOutcome.account, selectionValue, statusInfo)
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
