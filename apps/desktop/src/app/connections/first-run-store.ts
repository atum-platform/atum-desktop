import { atom, computed } from 'nanostores'

import { $work, workPlansSettled } from '@/app/work/store'
import { acknowledgeAgentPlanSelectionForAgent } from '@/matrix/agent-plans-store'

import { type FirstRunLabels, parseFirstRunLabels } from '../../../shared/first-run-labels'
import {
  type FirstRunFacts,
  type FirstRunModel,
  type FirstRunPick,
  firstRunPick,
  type FirstRunProvider
} from '../../../shared/first-run-pick'
import type { MatrixCloudModelChoiceView } from '../../../shared/matrix-models'
import type { MatrixSubscriptionsStatus } from '../../../shared/matrix-subscriptions'
import {
  type MatrixWorkBridge,
  type MatrixWorkProjection,
  parseWorkAccountConsentRecord,
  type WorkAccountConsentRecord,
  type WorkAgentPlans
} from '../../../shared/matrix-work'
import { WORK_RELAY_PLANS, type WorkRelayPlan, type WorkRelaySelection } from '../../../shared/matrix-work-relay'

import { captureFirstRunAccount, resetFirstRunAsk, setFirstRunHasConnectedPlans } from './first-run-controller'
import {
  $workAccountConsent,
  beginWorkAccountConsentRead,
  captureWorkAccountConsentEpoch,
  grantAccountPlanUse,
  recordWorkAccountConsentError,
  resetAccountConnections,
  resetWorkAccountConsent,
  syncWorkAccountConsentRecord
} from './store'

/**
 * First-run automatic pick (owner 2026-11-27): while the launch screen shows, read what this Mac already has, choose the
 * default (shared/first-run-pick.ts) and write it through the existing owner paths, primary assistant first, then the rest of
 * the roster. Nothing here asks: there is no card and no tap. The chip, with its provider mark, is the only signal.
 *
 * Writes reuse what the picker writes:
 * - a plan: the account consent every Connect records (`grantAccountPlanUse`, store.ts), then `work.selectRelay`
 *   (`work_selection_set`, electron/work/surface/relay.ts), acknowledged into the shared picker store;
 * - OpenCode Go: `modelDestinations.writeSubscription(…, 'opencode_go', …)` (`atum.model-choice/1.4`).
 *
 * Never overrides a person's choice:
 * - a model picked by hand in the picker (`noteManualModelPick`) is never touched again;
 * - a plan or OpenCode Go selection this Mac did not write is treated as a person's choice;
 * - a plan whose consent the owner revoked ("Stop using": `grantedAt` survives a revoke) is never re-granted;
 * - the Settings switch off stops all of it.
 * Losing this Mac's local record only makes it more careful (an automatic write then reads as a person's).
 */

export interface FirstRunAgent {
  principal: string
  isDefault: boolean
  /** Only cloud-answering assistants take a relay or cloud selection. */
  cloud: boolean
  cloudModel?: MatrixCloudModelChoiceView
}

type AutoWrite = { kind: 'plan'; plan: WorkRelayPlan; model: string; revision: number } | { kind: 'opencode_go'; model: string }

interface FirstRunRecord {
  enabled: boolean
  manual: string[]
  auto: Record<string, AutoWrite>
}

const STORAGE_PREFIX = 'atum.first-run-auto.v1:'
const EMPTY: FirstRunRecord = { enabled: true, manual: [], auto: {} }

/** This Mac's four connections as T3 reports them; `undefined` before the first read. */
export const $firstRunLabels = atom<FirstRunLabels | undefined>(undefined)
/** The account-wide OpenCode Go key connection, from the subscriptions read. */
export const $firstRunOpenCodeGo = atom<boolean>(false)
function workPlanKey(work: MatrixWorkProjection | null | undefined): string {
  return `${work?.view ?? ''}:${work?.plansReady ?? ''}:${work?.planStatusRevision ?? 0}`
}

const $firstRunDecision = atom<{ pick: FirstRunPick; workKey: string } | undefined>(undefined)
export const $firstRunPick = computed($firstRunDecision, decision => decision?.pick)
/** Settings › Connections › "Pick the best plan automatically". */
export const $firstRunAutoEnabled = atom<boolean>(true)
/** The welcome uses a decision made for the provider catalog the account can currently use. */
export const $firstRunPlanSettled = computed([$firstRunAutoEnabled, $firstRunDecision, $work], (enabled, decision, work) =>
  !enabled || (decision?.workKey === workPlanKey(work) && workPlansSettled(work)))
/** Rows that just turned Ready after a Connect, for their brief tint. */
export const $firstRunJustReady = atom<ReadonlySet<FirstRunProvider>>(new Set())

let account: string | null = null
let record: FirstRunRecord = { ...EMPTY }

function storage(): Storage | undefined {
  try {
    return typeof window === 'undefined' ? undefined : window.localStorage
  } catch {
    return undefined
  }
}

function load(key: string): FirstRunRecord {
  try {
    const raw = storage()?.getItem(STORAGE_PREFIX + key)
    const parsed = raw ? (JSON.parse(raw) as Partial<FirstRunRecord>) : undefined

    return {
      enabled: parsed?.enabled !== false,
      manual: Array.isArray(parsed?.manual) ? parsed.manual.filter(each => typeof each === 'string') : [],
      auto: parsed?.auto && typeof parsed.auto === 'object' ? parsed.auto : {}
    }
  } catch {
    return { ...EMPTY, manual: [], auto: {} }
  }
}

function save(): void {
  if (!account) {
    return
  }

  try {
    storage()?.setItem(STORAGE_PREFIX + account, JSON.stringify(record))
  } catch {
    // Best effort: without it the next launch is only more careful.
  }
}

/** The signed-in account (its Matrix user ID). A change starts from that account's own record. */
export function bindFirstRunAccount(next: string | null): void {
  if (next === account) {
    return
  }

  if (account !== null) {resetAccountConnections()}
  resetFirstRunAsk()
  supersedeReads?.()
  supersedeReads = undefined
  pending = undefined
  running = undefined
  account = next
  $firstRunLabels.set(undefined)
  $firstRunOpenCodeGo.set(false)
  $firstRunJustReady.set(new Set())
  record = next ? load(next) : { ...EMPTY, manual: [], auto: {} }
  $firstRunAutoEnabled.set(record.enabled)
  $firstRunDecision.set(undefined)
}

/** The picker's hand pick for this assistant: the automatic step never touches it again. */
export function noteManualModelPick(agentPrincipal: string | undefined): void {
  if (!agentPrincipal || record.manual.includes(agentPrincipal)) {
    return
  }

  record = { ...record, manual: [...record.manual, agentPrincipal] }
  save()
}

export function setFirstRunAutoEnabled(enabled: boolean): void {
  record = { ...record, enabled }
  $firstRunAutoEnabled.set(enabled)
  save()
}

/** Marks rows that turned Ready since the last read, for a short tint. */
function flagJustReady(before: FirstRunLabels | undefined, after: FirstRunLabels): void {
  if (!before) {
    return
  }

  const turned = (Object.keys(after) as FirstRunProvider[]).filter(
    provider => after[provider]?.state === 'ready' && before[provider]?.state !== 'ready'
  )

  if (!turned.length) {
    return
  }

  $firstRunJustReady.set(new Set([...$firstRunJustReady.get(), ...turned]))
  const sameAccount = captureFirstRunAccount()
  setTimeout(() => {
    if (!sameAccount()) {return}
    const left = new Set($firstRunJustReady.get())
    turned.forEach(provider => left.delete(provider))
    $firstRunJustReady.set(left)
  }, FIRST_RUN_READY_TINT_MS)
}

export const FIRST_RUN_READY_TINT_MS = 1_600

/** Bumped when a connection changed here (a Connect finished, Settings' switch turned on): the next pass re-picks. */
export const $firstRunRepick = atom(0)

export function requestFirstRunRepick(): void {
  $firstRunRepick.set($firstRunRepick.get() + 1)
}

export type FirstRunWorkBridge = Pick<MatrixWorkBridge, 'readPlanConsent' | 'setPlanConsent'> &
  Partial<Pick<MatrixWorkBridge, 'readPlanLabels' | 'readAgentPlans' | 'selectRelay' | 'readAccountConsent' | 'setAccountConsent'>>

let labelLookupVersion = 0

/** Read this Mac's four connections (T3's own status). A failed read keeps what is known. */
export async function loadFirstRunLabels(bridge: Partial<Pick<MatrixWorkBridge, 'readPlanLabels'>> | undefined): Promise<FirstRunLabels> {
  if (!bridge?.readPlanLabels) {
    return $firstRunLabels.get() ?? {}
  }

  try {
    const sameAccount = captureFirstRunAccount()
    const version = ++labelLookupVersion
    const workKey = workPlanKey($work.get())
    const next = parseFirstRunLabels(await bridge.readPlanLabels())

    if (!sameAccount()) {return {}}
    if (version === labelLookupVersion && workKey === workPlanKey($work.get())) {
      flagJustReady($firstRunLabels.get(), next)
      $firstRunLabels.set(next)
      const readyPlans = WORK_RELAY_PLANS.filter(plan => {
        const key = plan === 'opencode-go' ? 'opencode' : plan

        return next[key]?.state === 'ready'
      })
      setFirstRunHasConnectedPlans(readyPlans.length > 0, readyPlans)
    }

    return next
  } catch {
    return $firstRunLabels.get() ?? {}
  }
}

let accountLookupVersion = 0

export async function loadFirstRunOpenCodeGo(
  subscriptions: { status(): Promise<MatrixSubscriptionsStatus> } | undefined
): Promise<{ connected: boolean; models: FirstRunModel[] }> {
  const version = ++accountLookupVersion

  try {
    const sameAccount = captureFirstRunAccount()
    const status = subscriptions ? await subscriptions.status() : undefined

    if (!sameAccount()) {return { connected: false, models: [] }}
    const row = status?.providers.find(each => each.id === 'opencode-go')
    const connected = row?.connected === true

    const models = connected
      ? row?.modelDetails?.map(({ id, displayName }) => ({ id, displayName })) ??
        (row?.models ?? []).map(id => ({ id, displayName: id }))
      : []

    if (version === accountLookupVersion) {$firstRunOpenCodeGo.set(connected)}

    return { connected, models }
  } catch {
    return { connected: $firstRunOpenCodeGo.get(), models: [] }
  }
}

export interface FirstRunAutoPickDeps {
  work: FirstRunWorkBridge | undefined
  subscriptions?: { status(): Promise<MatrixSubscriptionsStatus> }
  writeSubscription?: (
    agentPrincipal: string,
    source: 'opencode_go',
    model: string,
    effort: 'low' | 'medium' | 'high'
  ) => Promise<{ status: 'saved' | 'refused' }>
  agents: readonly FirstRunAgent[]
}

export interface FirstRunAutoPickResult {
  status: 'off' | 'unavailable' | 'done'
  pick?: FirstRunPick
  /** Assistants whose selection this run wrote, in order. */
  wrote: string[]
}

function nativeFacts(plans: WorkAgentPlans | null, labels: FirstRunLabels): FirstRunFacts {
  return {
    published: plans?.published === true,
    plans: Object.fromEntries(
      WORK_RELAY_PLANS.map(plan => [
        plan,
        {
          connected: plans?.plans[plan]?.state === 'connected',
          label: labels[plan === 'opencode-go' ? 'opencode' : plan]?.label,
          models: plans?.plans[plan]?.models ?? []
        }
      ])
    ),
    opencodeGo: { connected: false, models: [] }
  }
}

/** Resolve the pick, recording consent for a plan first. A plan the owner stopped (or that cannot be granted) is skipped. */
async function resolvePick(work: FirstRunWorkBridge, input: FirstRunFacts,
  accountGo: Promise<FirstRunFacts['opencodeGo']>, superseded: Promise<undefined>, current: () => boolean, retried: boolean): Promise<FirstRunPick> {
  const stopped = new Set<FirstRunProvider | WorkRelaySelection['plan']>()
  let accountConsent: WorkAccountConsentRecord | undefined
  let accountConsentLoaded = false

  for (;;) {
    if (!current()) {return { kind: 'atum' }}
    const pick = firstRunPick(input, stopped)

    if (pick.kind !== 'plan') {
      // Only the fallback depends on the cloud account lookup. Native login and consent win first.
      const opencodeGo = await Promise.race([accountGo, superseded])

      return opencodeGo ? firstRunPick({ ...input, opencodeGo }, stopped) : { kind: 'atum' }
    }

    try {
      if (work.readAccountConsent) {
        if (!accountConsentLoaded) {
          const { epoch, readSeq } = beginWorkAccountConsentRead()
          let rawAccount: unknown
          try {
            rawAccount = await Promise.race([work.readAccountConsent(), superseded])
          } catch (readError) {
            if (current()) {recordWorkAccountConsentError(readError, epoch)}
            throw readError
          }

          if (!rawAccount || !current()) {return { kind: 'atum' }}

          const parsed = parseWorkAccountConsentRecord(rawAccount)

          if (!parsed) {
            recordWorkAccountConsentError('work_consent_bad_reply', epoch)
            throw new Error('work_consent_bad_reply')
          }

          const accepted = syncWorkAccountConsentRecord(parsed, { epoch, isWrite: false, readSeq })
          const effective = accepted ?? (epoch === captureWorkAccountConsentEpoch() ? $workAccountConsent.get().record : null)

          if (!effective) {
            throw new Error('work_consent_stale')
          }

          accountConsent = effective
          accountConsentLoaded = true
        }

        if (accountConsent!.state === 'on') {
          if (!accountConsent!.pausedPlans.includes(pick.plan)) {
            return pick
          }

          stopped.add(pick.plan)
          continue
        }

        // Unattended auto-pick NEVER silently grants or re-grants account consent behind the user's
        // back. Leave Work plans unselected so onboarding / 1-click consent prompts handle approval.
        for (const plan of WORK_RELAY_PLANS) {stopped.add(plan)}
        continue
      }

      // Legacy fallback when talking to an older bridge without account-level consent methods.
      if ($workAccountConsent.get().record?.revokedAt !== undefined) {
        for (const plan of WORK_RELAY_PLANS) {stopped.add(plan)}
        continue
      }

      const consent = await Promise.race([work.readPlanConsent(pick.plan), superseded])

      if (!consent || !current()) {return { kind: 'atum' }}

      if (consent.state === 'on') {
        return pick
      }

      // A revoke keeps `grantedAt`: the owner pressed Stop using, so it is never re-granted automatically.
      if (consent.grantedAt === undefined && (await grantAccountPlanUse(work, pick.plan, consent, current, true))) {
        return pick
      }
    } catch (error) {
      // Attempt 1 throws so the caller runs its 1s transient retry on the top-ranked plan.
      // After retrying, skip the failing plan so secondary plans and cloud OpenCode Go still act as fallbacks.
      if (!retried) {throw error}
    }

    stopped.add(pick.plan)
  }
}

function ours(agent: string, selection: WorkRelaySelection | null): boolean {
  const mine = record.auto[agent]

  return !selection || (mine?.kind === 'plan' && mine.revision === selection.revision)
}

/** The ordered roster: the primary assistant first, then the rest as the roster lists them. */
export function firstRunOrder(agents: readonly FirstRunAgent[]): FirstRunAgent[] {
  return [...agents.filter(agent => agent.isDefault), ...agents.filter(agent => !agent.isDefault)].filter(agent => agent.cloud)
}

let running: Promise<FirstRunAutoPickResult> | undefined
let pending: FirstRunAutoPickDeps | undefined
let supersedeReads: (() => void) | undefined
const FIRST_RUN_RETRY_MS = 1_000

async function waitForRetry(superseded: Promise<undefined>): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined

  try {
    return (await Promise.race([superseded, new Promise<true>(resolve => {
      timer = setTimeout(() => resolve(true), FIRST_RUN_RETRY_MS)
    })])) === true
  } finally {
    clearTimeout(timer)
  }
}

function relaySelectionConflict(error: unknown): boolean {
  // Electron invoke preserves the platform error's message across IPC.
  return error instanceof Error && (('status' in error && error.status === 409) ||
    /\bdevice_services_409\b/.test(error.message))
}

/** Move past superseded reads and finish any active write before the latest pass. */
export function runFirstRunAutoPick(deps: FirstRunAutoPickDeps): Promise<FirstRunAutoPickResult> {
  pending = deps

  if (running) {
    supersedeReads?.()

    return running
  }

  const sameAccount = captureFirstRunAccount()
  running = Promise.resolve().then(async () => {
    let result: FirstRunAutoPickResult = { status: 'unavailable', wrote: [] }

    try {
      while (sameAccount() && pending) {
        const latest = pending
        pending = undefined
        // Only reads race this signal. Consent and model writes still finish and commit their receipts.
        const superseded = new Promise<undefined>(resolve => {
          supersedeReads = () => resolve(undefined)
        })
        const workKey = workPlanKey($work.get())
        const current = () => sameAccount() && !pending && record.enabled && workKey === workPlanKey($work.get())
        const accountGo = loadFirstRunOpenCodeGo(latest.subscriptions)
        const firstAttempt = await pass(latest, sameAccount, current, workKey, accountGo, superseded, false)

        if (firstAttempt) {
          result = firstAttempt
        } else {
          result = { status: 'unavailable', wrote: [] }
          if (current() && workPlansSettled($work.get()) && await waitForRetry(superseded) && current()) {
            result = await pass(latest, sameAccount, current, workKey, accountGo, superseded, true) ?? result
          }
        }
      }

      return result
    } finally {
      if (sameAccount()) {
        supersedeReads = undefined
        running = undefined
      }
    }
  })

  return running
}

async function pass({ agents, work, writeSubscription }: FirstRunAutoPickDeps, sameAccount: () => boolean,
  current: () => boolean, workKey: string, accountGo: Promise<FirstRunFacts['opencodeGo']>, superseded: Promise<undefined>,
  retried: boolean): Promise<FirstRunAutoPickResult | undefined> {
  const order = firstRunOrder(agents)
  const first = order[0]

  const inputs = await Promise.race([superseded, Promise.all([
    loadFirstRunLabels(work),
    first && record.enabled && work?.readAgentPlans
      ? work.readAgentPlans(first.principal).catch(() => undefined)
      : null
  ])])

  if (!record.enabled) {
    return { status: 'off', wrote: [] }
  }

  if (!inputs || !current() || !work || !first) {
    return { status: 'unavailable', wrote: [] }
  }

  const [labels, firstPlans] = inputs
  // An unread catalog after the retry still has no decision. The welcome owns the deadline.
  if (firstPlans === undefined) {return retried ? { status: 'unavailable', wrote: [] } : undefined}

  const wrote: string[] = []
  const fallback = (): FirstRunAutoPickResult => {
    if (!current()) {return { status: 'unavailable', wrote }}
    const pick = { kind: 'atum' } as const
    $firstRunDecision.set({ pick, workKey })

    return { status: 'done', pick, wrote }
  }

  let pick: FirstRunPick
  try {
    pick = await resolvePick(work, nativeFacts(firstPlans, labels), accountGo, superseded, current, retried)
  } catch {
    return retried ? fallback() : undefined
  }

  if (!current()) {return { status: 'unavailable', wrote }}

  if (pick.kind === 'atum') {return fallback()}

  for (const agent of order) {
    let selectionSettled = true

    try {
      if (!current() || record.manual.includes(agent.principal)) {continue}

      const plans = agent === first ? firstPlans : await Promise.race([work.readAgentPlans?.(agent.principal), superseded])

      if (!current() || record.manual.includes(agent.principal)) {continue}
      const selection = plans?.selection ?? null
      const mine = record.auto[agent.principal]
      const subscription = agent.cloudModel?.subscription

      // An OpenCode Go or ChatGPT cloud choice this Mac did not write is a person's.
      const cloudChoiceTheirs =
        subscription !== undefined && !(mine?.kind === 'opencode_go' && subscription.source === 'opencode_go')

      const matchingPlanSelection = pick.kind === 'plan' && selection && selection.plan === pick.plan && selection.model === pick.model
        ? selection
        : undefined
      if (!ours(agent.principal, selection) || cloudChoiceTheirs) {
        if (matchingPlanSelection) {acknowledgeAgentPlanSelectionForAgent(agent.principal, matchingPlanSelection)}
        continue
      }

      if (pick.kind === 'plan') {
        if (matchingPlanSelection) {
          acknowledgeAgentPlanSelectionForAgent(agent.principal, matchingPlanSelection)
          continue
        }

        selectionSettled = false
        if (!plans?.published || !work.selectRelay) {
          if (agent === first) {return fallback()}
          continue
        }
        const saved = await work.selectRelay(agent.principal, pick.model, pick.plan, undefined, plans.selectionRevision)

        if (!sameAccount()) {break}
        if (saved.needsConsent || saved.pendingSelection) {
          if (agent === first) {return fallback()}
          continue
        }
        selectionSettled = true
        record = { ...record, auto: { ...record.auto, [agent.principal]: { kind: 'plan', plan: pick.plan, model: pick.model, revision: saved.revision } } }
        save()
        acknowledgeAgentPlanSelectionForAgent(agent.principal, saved)
        wrote.push(agent.principal)
      } else {
        // A plan selection (ours) would win over the cloud choice; leave it rather than clear what the relay holds.
        if (selection || (subscription?.source === 'opencode_go' && subscription.model === pick.model)) {
          continue
        }

        selectionSettled = false
        if (!writeSubscription) {
          if (agent === first) {return fallback()}
          continue
        }
        const result = await writeSubscription(agent.principal, 'opencode_go', pick.model, 'medium')

        if (!sameAccount()) {break}

        if (result.status === 'saved') {
          selectionSettled = true
          record = { ...record, auto: { ...record.auto, [agent.principal]: { kind: 'opencode_go', model: pick.model } } }
          save()
          wrote.push(agent.principal)
        } else if (agent === first) {
          return fallback()
        }
      }
    } catch (error) {
      if (agent === first) {
        return pick.kind === 'plan' && !retried && !relaySelectionConflict(error) ? undefined : fallback()
      }
    } finally {
      // The greeting can start once the primary's selection settles, before updating other agents.
      if (agent === first && selectionSettled && current()) {$firstRunDecision.set({ pick, workKey })}
    }
  }

  return { status: 'done', pick, wrote }
}

/** Tests only. */
export function resetFirstRunForTests(): void {
  supersedeReads?.()
  supersedeReads = undefined
  pending = undefined
  account = null
  record = { ...EMPTY, manual: [], auto: {} }
  running = undefined
  $firstRunLabels.set(undefined)
  $firstRunOpenCodeGo.set(false)
  $firstRunDecision.set(undefined)
  $firstRunAutoEnabled.set(true)
  $firstRunJustReady.set(new Set())
  resetWorkAccountConsent()
  resetFirstRunAsk()
}

/** Tests only. */
export function settleFirstRunPickForTests(pick: FirstRunPick): void {
  $firstRunDecision.set({ pick, workKey: workPlanKey($work.get()) })
}
