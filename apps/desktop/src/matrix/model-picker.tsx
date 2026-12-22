import { useStore } from '@nanostores/react'
import { type ReactNode, useEffect, useRef, useState } from 'react'

import { AccountPlanConnectState } from '@/app/connections/connect-sheet'
import { ACCOUNT_PLAN_NAMES, connectionsCopy } from '@/app/connections/copy'
import { noteManualModelPick } from '@/app/connections/first-run-store'
import {
  $accountConnections,
  $workAccountConsent,
  accountConnectOrigin,
  completePendingRelaySelection,
  grantWorkAccountConsent,
  loadAccountConnections,
  openAccountConnect
} from '@/app/connections/store'
import { ACCOUNT_PLAN_PICKER_PROVIDER, accountPickerPlans, accountPlanOfPickerProvider, accountPlanRows } from '@/app/connections/view'
import { workRelayServedByName } from '@/app/work/relay-chrome'
import { WORK_RELAY_PLAN_NAMES, workRelayChipText, workRelayCopy } from '@/app/work/relay-copy'
import {
  workRelayFallbackReason,
  workRelayLivenessKnown,
  workRelayModelServing,
  workRelayPickerView,
  workRelayPlanMachines,
  workRelayPlanPublished
} from '@/app/work/relay-view'
import type { WorkRelayFix, WorkRelayPickerView } from '@/app/work/relay-view'
import {
  $work,
  $workBootstrapRevision,
  setWorkActive,
  useWorkPlanAvailabilitySettled,
  useWorkPlansSettled,
  WORK_PLANS_GRACE_MS
} from '@/app/work/store'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Tip } from '@/components/ui/tooltip'
import { useI18n } from '@/i18n'
import { AlertCircle, Refresh, Spinner } from '@/lib/icons'
import { cn } from '@/lib/utils'

// Source path, not '@atum/kit/composer': worktrees link node_modules to a shared checkout (see lib/phosphor-icon.tsx).
import { ComposerModelPickerTrigger } from '../../../../packages/atum-kit/src/composer'
import { AGENT_HOMES_CLOUD_ONLY } from '../../shared/agent-home-cloud-only'
import type {
  MatrixAgentHomeBridge,
  MatrixAgentHomeModelOption,
  MatrixAgentHomeView,
  MatrixRoom,
  MatrixSubscriptionsBridge
} from '../../shared/matrix'
import { parseMatrixModelCapabilities } from '../../shared/matrix-model-choice'
import { matrixModelDisplayName } from '../../shared/matrix-model-display-name'
import {
  MATRIX_DEFAULT_EFFORT,
  MATRIX_DEFAULT_MODEL,
  MATRIX_MODEL_EFFORTS,
  MATRIX_MODEL_LINEUP,
  MATRIX_MODEL_NAME_PENDING,
  matrixCloudModelAlias,
  type MatrixCloudModelChoiceView,
  type MatrixConnectedModel,
  matrixConnectedModelEfforts,
  matrixConnectedModelLabel,
  type MatrixConnectedModelProblem,
  matrixConnectedModelProblem,
  type MatrixEffort,
  type MatrixModelAccount,
  type MatrixModelCatalog,
  type MatrixModelId,
  matrixModelName,
  type MatrixModelRoute,
  matrixModelRouteId,
  matrixRouteIdOfChoice,
  matrixShowableModelName,
  parseMatrixEffort,
  parseMatrixModel
} from '../../shared/matrix-models'
import {
  MATRIX_SHELF_PROVIDER,
  type MatrixShelfModelId,
  type MatrixShelfModelView,
  parseMatrixShelfModel
} from '../../shared/matrix-shelf-models'
import {
  matrixAccountPlanAvailability,
  matrixCloudPlanAvailability,
  matrixCloudPlanProvider,
  matrixCurrentPlanAvailability,
  type MatrixPlanAvailability
} from '../../shared/matrix-subscription-availability'
import type { MatrixSubscriptionFallback } from '../../shared/matrix-subscription-fallback'
import {
  type MatrixChatGptTrainingStatus,
  type MatrixSubscriptionCatalog,
  matrixSubscriptionProviderLabel,
  type MatrixSubscriptionProviderStatus,
  type MatrixSubscriptionsStatus,
  parseMatrixSubscriptionProvider
} from '../../shared/matrix-subscriptions'
import type { WorkAgentPlans } from '../../shared/matrix-work'
import { workConsentReceiptSatisfies } from '../../shared/matrix-work-consent-ask'
import {
  WORK_RELAY_PLANS,
  WORK_RELAY_PROVIDER,
  type WorkPlanModel,
  type WorkRelayEffort,
  type WorkRelayMachine,
  workRelayNoticePlan,
  type WorkRelayPendingSelection,
  type WorkRelayPlan
} from '../../shared/matrix-work-relay'

import {
  $agentPlans,
  acknowledgeAgentPlanCleared,
  acknowledgeAgentPlanSelection,
  acknowledgeAgentPlanSelectionForAgent,
  agentPlansKey,
  agentPlansReadAfterAvailability,
  agentPlansShownSelection,
  beginAgentPlansRead,
  beginAgentPlansWrite,
  failAgentPlansRead,
  failAgentPlansWrite,
  isAgentPlansFresh,
  settleAgentPlansRead
} from './agent-plans-store'
import { ChatGptTrainingConfirm } from './chatgpt-training-confirm'
import { MacPinNotice } from './mac-pin-notice'
import {
  AGENT_MODEL_FACE_PROVIDERS,
  type AgentModelFaceProvider,
  type AgentModelFaceSnapshot,
  agentModelName,
  keepAgentModelFace,
  keepAgentModelLabel,
  lastAgentModelFace,
  lastAgentModelLabel
} from './model-names'
import { useModelPickerCopy } from './model-picker-copy'
import { pickerEffortChoice } from './model-picker-effort-column'
import { type PickerFilterSource } from './model-picker-filter'
import { PickerRouteMark, shelfPrice } from './model-picker-list'
import { MODEL_PICKER_CARD, MODEL_PICKER_CARD_COMPACT } from './model-picker-panel'
import { matrixHomeModelProvider as homeProvider } from './model-picker-popover'
import {
  matrixModelEffortReconciliation,
  matrixModelFavoriteToggle,
  type MatrixModelPickerPreferences,
  matrixModelRecentAdd,
  readMatrixModelPickerPreferences,
  writeMatrixModelPickerPreferences
} from './model-picker-preferences'
import {
  type PickerFilter,
  type PickerProvider,
  type PickerRoute,
  pickerSections
} from './model-picker-sections'
import { MODEL_PICKER_VARS, PICKER_NOTE, PICKER_ROW } from './model-picker-style'
import { pickerDisplayLabel, SharedAgentModelEffort, SharedAgentModelPicker } from './shared-agent-model-picker'
import { MATRIX_FALLBACK_WHY } from './subscription-fallback-line'
import { SubscriptionConnectFlow } from './subscriptions'
import { type WorkConsentPickerProblem, WorkConsentPickerPrompt } from './work-consent-card'

type ConnectedCatalog =
  | { status: 'idle' | 'loading' | 'failed' | 'unavailable' }
  | { status: 'ready'; value: MatrixModelCatalog }

type SubscriptionCatalog =
  | { status: 'idle' | 'loading' | 'failed' }
  | { status: 'ready'; value: MatrixSubscriptionCatalog }

type EffortNotice = { kind: 'reconciled' | 'failed'; level?: MatrixEffort }

/** What a managed pick can name: Atum's line-up anywhere, an OpenRouter shelf model in the cloud. */
type ManagedPick = MatrixModelId | MatrixShelfModelId

/** A pick saved but not yet back from sync: held so the menu doesn't flick back. */
function usePendingPick<T>(saved: T | undefined) {
  const [pending, setPending] = useState<{ value: T; saved: boolean } | null>(null)

  useEffect(() => {
    if (!pending?.saved) {
      return
    }

    if (saved === pending.value) {
      setPending(null)

      return
    }

    // Hold the pick through ordinary sync; if sync stalls, show what the SDK knows.
    const timer = setTimeout(() => setPending(null), 5000)

    return () => clearTimeout(timer)
  }, [pending, saved])

  return [pending, setPending] as const
}

function localStorageOrUndefined(): Storage | undefined {
  try {
    return window.localStorage
  } catch {
    return undefined
  }
}

function readPreferences(scope: string): MatrixModelPickerPreferences {
  return readMatrixModelPickerPreferences(localStorageOrUndefined(), scope)
}

function savePreferences(scope: string, preferences: MatrixModelPickerPreferences): void {
  writeMatrixModelPickerPreferences(localStorageOrUndefined(), scope, preferences)
}

/** "ChatGPT · GPT-6", or the model alone when the provider's name is the model's own. */
function routeName(route: MatrixModelRoute): string {
  const name = matrixModelDisplayName(route.model, route.name !== route.model ? route.name : undefined)

  return route.providerLabel && route.providerLabel !== name ? `${route.providerLabel} · ${name}` : name
}

/**
 * A shelf row's tooltip: the price in full, a "costs more" note, what the provider keeps (when the
 * offer says), and what the pick changes.
 */
export function shelfTooltip(
  shelf: MatrixShelfModelView,
  words: ReturnType<typeof useModelPickerCopy>,
  locale: string,
  changes: string
): string {
  return [
    shelfPrice(shelf, locale, words.shelfPriceDetail),
    shelf.costly ? words.shelfCostlyDetail : undefined,
    shelf.retention ? words.shelfRetention[shelf.retention] : undefined,
    changes
  ]
    .filter(Boolean)
    .join(' ')
}

function cloudSubscriptionOption(input: {
  model: { id: string; displayName: string; efforts: readonly MatrixEffort[]; defaultEffort: MatrixEffort }
  available: boolean
  source: 'opencode_go' | 'chatgpt_plan' | 'openrouter_free'
}): MatrixAgentHomeModelOption {
  const chatgpt = input.source === 'chatgpt_plan'

  return {
    connectionRef: `${input.source}:${input.model.id}`,
    source: input.source,
    providerLabel: chatgpt ? 'ChatGPT' : input.source === 'openrouter_free' ? 'Atum Free' : 'OpenCode Go',
    model: input.model.id,
    modelLabel: input.model.displayName,
    effort: input.model.defaultEffort,
    efforts: [...input.model.efforts],
    available: input.available
  }
}

function homeRouteId(option: MatrixAgentHomeModelOption): string {
  return matrixModelRouteId(homeProvider(option).id, option.model)
}

function sameHomeModel(left: MatrixAgentHomeModelOption | undefined, right: MatrixAgentHomeModelOption | undefined) {
  return Boolean(
    left &&
    right &&
    left.connectionRef === right.connectionRef &&
    left.model === right.model &&
    left.effort === right.effort
  )
}

function defaultPickerSource(input: {
  managed: boolean
  cloud: boolean
  here?: 'cloud' | 'this_mac'
  connected?: MatrixConnectedModel
  home?: MatrixAgentHomeView
  subscription?: 'opencode_go' | 'chatgpt_plan' | 'openrouter_free'
  /** The cloud's saved choice is an OpenRouter shelf model. */
  shelf?: boolean
}): string | undefined {
  const current = input.home?.placement?.currentModel

  if (current) {
    return homeProvider(current).id
  }

  if (input.subscription) {
    return input.subscription === 'openrouter_free' ? 'atum-free' : input.subscription === 'chatgpt_plan' ? 'openai-codex' : 'opencode-go'
  }

  if (input.shelf && input.managed && input.cloud && input.here !== 'this_mac') {
    return MATRIX_SHELF_PROVIDER.id
  }

  if (input.managed && (!input.cloud || input.here === 'cloud')) {
    return 'atum'
  }

  return input.connected?.provider
}

interface PendingHomePick {
  option: MatrixAgentHomeModelOption
  route: MatrixModelRoute
  saved: boolean
}

/**
 * The model the agent actually uses at its current answering home, as one Atum card. The 2.5
 * placement projection is authoritative when present: only that home's models are listed, exactly
 * one is current, and `agentHome.model` writes the same current home. Older projections keep their
 * existing cloud-choice or native local-route write, but never mix both destinations in one list.
 * Connections still owns sign-in, keys and endpoints; the picker only deep-links there.
 *
 * The card's layout is the owner's 2026-10-26 T3 Code desktop reference: one popover, a narrow
 * Favorites/provider/Connect icon rail, an underline search at the top, and one flat scrolling
 * list with model/provider lines, ⌘1…⌘9 hints and star toggles. There are no group headers or
 * explanatory/settings footers.
 */
/**
 * A cloud assistant's plan rows and revisioned selection action.
 */
export interface MatrixModelPickerRelay {
  view: WorkRelayPickerView
  /**
   * Writes the selection (`work_selection_set`), with a thinking level once the platform keeps one.
   * Anything but `saved` keeps the pick retryable. A pick that needs the account's AI plans allowed first comes back unsaved
   * (`needs_consent`, with `pendingSelection`), and the picker asks for it in one click instead of dropping it; after the allow,
   * `completePendingRelaySelection` saves it.
   */
  select(model: string, effort?: WorkRelayEffort): Promise<{
    status: string
    needsConsent?: true
    consentProblem?: WorkConsentPickerProblem
    pendingSelection?: WorkRelayPendingSelection
  } | undefined>
  /** The owner's Macs that report this plan (`work_subscription_read`), each on or off. */
  machines?: readonly WorkRelayMachine[]
  deviceServiceId?: string
  /** The levels the platform keeps with a plan selection; absent offers no thinking column. */
  efforts?: readonly WorkRelayEffort[]
  /** The saved selection's level, when it names this plan and carries one. */
  effort?: WorkRelayEffort
  /** The greyed rows' one action (Connect: the plan's Connect step; Allow: the consent sheet). */
  fix?(fix: WorkRelayFix): void
  /** The plan's models as T3 advertises them, when the account read does not carry them. */
  models?: readonly WorkPlanModel[]
}

export function MatrixModelPicker({
  room,
  disabled,
  fail,
  managed = true,
  cloud = false,
  cloudChoice,
  cloudChoicePending,
  cloudChoiceFailed,
  destinationDefault,
  destinationDefaultConfirmed,
  connected,
  capability,
  preferenceScope,
  local = true,
  here,
  onAdvanced,
  onSubscriptions,
  onBackToAtum,
  agentPrincipal,
  home,
  agentHome,
  subscriptionBridge,
  lastFallback,
  workRelay: providedWorkRelay,
  trigger,
  open: controlledOpen,
  onOpenChange,
  contentClassName,
  side = 'top',
  assistantName,
  cloudOnly = AGENT_HOMES_CLOUD_ONLY
}: {
  room: MatrixRoom
  disabled: boolean
  fail: () => void
  /** Managed room picks do not change an agent's own provider or subscription. */
  managed?: boolean
  /** This agent answers in the cloud: its model is the platform's choice. */
  cloud?: boolean
  /** The platform's offer for this cloud agent; absent falls back to the everyday model only. */
  cloudChoice?: MatrixCloudModelChoiceView
  /** No read of that offer has answered yet: the chip names the agent's last known model, or loads. */
  cloudChoicePending?: boolean
  /** The offer read answered without an offer (it failed, or the route is off): nothing confirms the
   * model, so the chip keeps its last confirmed name, else the neutral "Atum"; it never guesses. */
  cloudChoiceFailed?: boolean
  /** The default for the destination that answers here (`atum.model-choice/1.3`); a room pick wins. */
  destinationDefault?: MatrixModelId
  /**
   * `destinationDefault` is the destination's SAVED choice (or the card's agent has its offer held).
   * Otherwise it is a synthesized default (the recommendation): with no offer held a cloud chip never
   * names it as the agent's model nor keeps it as the last confirmed label (r3 P2).
   */
  destinationDefaultConfirmed?: boolean
  /** The model the person connected for this agent, when it answers with one. */
  connected?: MatrixConnectedModel
  /** Descriptor from main’s offer; unknown capabilities offer no levels. */
  capability?: unknown
  /** Local presentation scope: the human account and this device. */
  preferenceScope?: string
  /** The saved policy keeps this Mac a destination, so its connections are selectable too. */
  local?: boolean
  /** Which destination answers here now; a cloud agent standing by answers in the cloud. */
  here?: 'cloud' | 'this_mac'
  /** Opens the room's agent's Connections page. */
  onAdvanced?: () => void
  /** Opens Settings › Advanced › Subscriptions, where account-wide plans are connected. */
  onSubscriptions?: () => void
  /** Switches this agent back to Atum's AI (Settings › Advanced › Use your own model does the same). */
  onBackToAtum?: () => void
  /** Current-home model changes use main's owner-authoritative placement path. */
  agentPrincipal?: string
  /** The current home and its model catalog, when the platform supports atum.agent-home/2.5. */
  home?: MatrixAgentHomeView
  /** A surface that brings its own scoped home bridge (the assistant card's destination rows). */
  agentHome?: MatrixAgentHomeBridge
  /** A surface that reads subscriptions for one host instead of a live room. */
  subscriptionBridge?: MatrixSubscriptionsBridge
  /** The fallback that answered the agent's latest reply here (agent-turns/1.7), if one did. */
  lastFallback?: MatrixSubscriptionFallback
  /** Optional preloaded plan rows for the playground. */
  workRelay?: readonly MatrixModelPickerRelay[]
  /**
   * A row that opens this picker, replacing the composer's model pill. As a function it learns the
   * Mac plan's model when one answers (the chip's own name), so the row and the chip never disagree.
   */
  trigger?: ReactNode | ((answering: { plan?: string; effort?: string; pending?: string; loading?: boolean }) => ReactNode)
  /** Controlled open state, for a surface whose row owns it. */
  open?: boolean
  onOpenChange?: (open: boolean) => void
  /** Extra classes on the popover card (z-index above a dialog, for the assistant card). */
  contentClassName?: string
  side?: 'top' | 'bottom' | 'left' | 'right'
  /** The assistant's display name, for the plain menu's heading. */
  assistantName?: string
  /** Keeps the retired Mac-answer picker paths testable until their contracts can be removed. */
  cloudOnly?: boolean
}) {
  const { locale, t } = useI18n()
  const copy = t.matrixShell
  const words = useModelPickerCopy()
  const work = useStore($work)
  const bootstrapRevision = useStore($workBootstrapRevision)
  const workPlansReady = useWorkPlansSettled()
  const workPlanAvailabilitySettled = useWorkPlanAvailabilitySettled()
  const workHere = Boolean(work)
  const accountConnections = useStore($accountConnections)
  const planStatusRevision = work?.planStatusRevision
  const connectionWords = connectionsCopy(locale)
  const scope = preferenceScope ?? room.id

  const [openState, setOpenState] = useState(false)
  const open = controlledOpen ?? openState
  const readAgentPlans = cloud && agentPrincipal && !providedWorkRelay ? window.atumMatrix.work?.readAgentPlans : undefined
  const selectAgentPlan = window.atumMatrix.work?.selectRelay
  // One entry per account and agent, shared by the composer's chip and the panel's Model row, so a
  // switch acknowledged in either shows in both at once (agent-plans-store.ts).
  const plansKey = agentPrincipal ? agentPlansKey(scope, agentPrincipal) : undefined
  const sharedPlans = useStore($agentPlans)
  const agentPlansEntry = plansKey ? sharedPlans[plansKey] : undefined
  const agentPlans: WorkAgentPlans | null | undefined = agentPlansEntry?.value
  // A pick in flight in either picker is named at once, and stays named through the picker closing.
  const shownPlanSelection = agentPlansShownSelection(agentPlansEntry)

  // Durable account-scoped SWR face for 0 ms first paint on cold restart: renders immediately
  // without a skeleton hold while live bootstrap reconciles in the background.
  const cachedFace = cloud ? lastAgentModelFace(agentPrincipal) : undefined
  const hasDurableFace = Boolean(cachedFace)

  // Bound true first-ever cold loading (no durable cached face and no plans yet) to 4 s:
  // if the read stalls past WORK_PLANS_GRACE_MS, exit the pulsing skeleton into an explicit
  // retryable error state while preserving any cached face on subsequent refresh failures.
  const [coldPlansTimedOut, setColdPlansTimedOut] = useState(false)
  const [coldRetryNonce, setColdRetryNonce] = useState(0)

  useEffect(() => {
    if (!readAgentPlans || !plansKey || agentPlans !== undefined || hasDurableFace) {
      setColdPlansTimedOut(false)

      return
    }

    setColdPlansTimedOut(false)
    const timer = setTimeout(() => {
      setColdPlansTimedOut(true)
    }, WORK_PLANS_GRACE_MS)

    return () => clearTimeout(timer)
  }, [agentPlans, coldRetryNonce, hasDurableFace, plansKey, readAgentPlans])

  const refreshPlans = (force = false) => {
    if (!readAgentPlans || !agentPrincipal || !plansKey) {return}
    if (!force && isAgentPlansFresh(plansKey)) {return}

    if (force) {
      setColdPlansTimedOut(false)
      setColdRetryNonce(previous => previous + 1)
    }

    const read = beginAgentPlansRead(plansKey)
    void readAgentPlans(agentPrincipal).then(
      value => settleAgentPlansRead(read, value),
      error => failAgentPlansRead(read, error instanceof Error ? error.message : 'read_failed')
    )
  }

  const lastInvalidationRef = useRef<{
    plansKey?: string
    planStatusRevision?: number
    bootstrapRevision: number
    workView?: string
  }>({ bootstrapRevision })

  // Reconcile on mount, push invalidations (`matrix:work:bootstrap-updated` / `planStatusRevision`),
  // and stale focus/open — skipping redundant IPC/HTTP storms while cache is fresh within 30 s.
  useEffect(() => {
    if (!readAgentPlans || !agentPrincipal || !plansKey) {return}

    const prev = lastInvalidationRef.current
    const invalidated =
      prev.plansKey === plansKey &&
      (prev.planStatusRevision !== planStatusRevision ||
        prev.bootstrapRevision !== bootstrapRevision ||
        prev.workView !== work?.view)
    lastInvalidationRef.current = { plansKey, planStatusRevision, bootstrapRevision, workView: work?.view }

    const run = (force = false) => {
      if (!force && isAgentPlansFresh(plansKey)) {return}

      const read = beginAgentPlansRead(plansKey)
      void readAgentPlans(agentPrincipal).then(
        value => settleAgentPlansRead(read, value),
        error => failAgentPlansRead(read, error instanceof Error ? error.message : 'read_failed')
      )
    }

    run(invalidated)

    const onFocus = () => run(false)
    window.addEventListener('focus', onFocus)

    return () => window.removeEventListener('focus', onFocus)
  }, [agentPrincipal, bootstrapRevision, open, plansKey, readAgentPlans, work?.view, planStatusRevision])

  useEffect(() => {
    if (open) {void loadAccountConnections()}
  }, [open, work?.view, planStatusRevision, bootstrapRevision])

  const planReadReason = readAgentPlans && agentPlans === undefined ? words.modelsLoading : words.modelsUnavailable

  // Liveness from a stale or failed read is old: no remote Mac's `online` may clear a warning, nor raise "Macs off". The
  // store entry says so (a failed refresh keeps the old payload, marked `stale_cached`), not only the payload itself.
  const relayLivenessKnown = agentPlans
    ? workRelayLivenessKnown(agentPlans) && !agentPlansEntry?.hydratedFromCache &&
      agentPlansEntry?.status !== 'stale_cached' && agentPlansEntry?.status !== 'error'
    : true
  // A plan's Macs, the pin and the selected model, judged once for both the chip and the card's rows.
  const relayMachines = (plan: WorkRelayPlan) => (agentPlans ? workRelayPlanMachines(agentPlans, plan) : undefined)
  const relayPin = (plan: WorkRelayPlan) => (shownPlanSelection?.plan === plan ? shownPlanSelection.deviceServiceId : undefined)

  const workRelay: readonly MatrixModelPickerRelay[] | undefined = providedWorkRelay ?? (
    readAgentPlans && selectAgentPlan && agentPrincipal && agentPlans !== undefined
      ? WORK_RELAY_PLANS.filter(plan => plan !== 'opencode-go' || agentPlans?.plans[plan]?.models?.length || shownPlanSelection?.plan === plan).map(plan => ({
          view: workRelayPickerView({
            plan,
            published: agentPlans ? workRelayPlanPublished(agentPlans, relayMachines(plan), relayPin(plan), relayLivenessKnown) : false,
            currentServing: shownPlanSelection?.plan === plan
              ? workRelayModelServing(relayMachines(plan) ?? [], shownPlanSelection.model, relayPin(plan), relayLivenessKnown)
              : undefined,
            connected: agentPlans?.plans[plan]?.state === 'connected',
            selection: shownPlanSelection,
            limit: work?.planLimits?.find(each => each.plan === plan),
            lastTurn: lastFallback && workRelayNoticePlan(lastFallback.plan) === plan
              ? { kind: 'fallback', at: 'reply', reason: workRelayFallbackReason(lastFallback.reason) }
              : undefined
          }),
          models: agentPlans?.plans[plan]?.models ?? [],
          ...(relayMachines(plan) ? { machines: relayMachines(plan) } : {}),
          ...(plan !== 'opencode-go' && agentPlans?.efforts ? { efforts: agentPlans.efforts } : {}),
          ...(shownPlanSelection?.plan === plan && shownPlanSelection.effort ? { effort: shownPlanSelection.effort } : {}),
          ...(shownPlanSelection?.plan === plan && shownPlanSelection.deviceServiceId
            ? { deviceServiceId: shownPlanSelection.deviceServiceId } : {}),
          select: async (model: string, effort?: WorkRelayEffort) => {
            // Numbered before it goes, so a later Atum write acknowledged first keeps the plan cleared;
            // its intent is every picker's pick until it settles.
            const write = plansKey ? beginAgentPlansWrite(plansKey, { kind: 'select', plan, model }) : undefined
            let saved: Awaited<ReturnType<typeof selectAgentPlan>>

            try {
              saved = await (effort ? selectAgentPlan(agentPrincipal, model, plan, effort) : selectAgentPlan(agentPrincipal, model, plan))
            } catch (error) {
              if (write) {failAgentPlansWrite(write)}

              throw error
            }

            // Nothing was saved: the account's AI plans must be allowed first. The pick is not persisted, so every picker
            // drops it; the ask carries the pending selection to save after the allow.
            if (saved?.pendingSelection) {
              if (write) {failAgentPlansWrite(write)}

              return {
                status: 'needs_consent',
                needsConsent: true,
                consentProblem: saved.consentProblem ?? 'unavailable',
                pendingSelection: saved.pendingSelection
              }
            }

            // Every picker for this agent sees the acknowledged selection; reads begun before it retire.
            if (write) {acknowledgeAgentPlanSelection(write, saved)}

            return saved?.needsConsent
              ? { status: 'saved', needsConsent: true, consentProblem: saved.consentProblem ?? 'unavailable' }
              : { status: 'saved' }
          },
          fix: () => plan === 'opencode-go'
            ? window.atumMatrix.work?.openPlanConnect(plan)
            : openAccountConnect(plan, 'connect', { origin: accountConnectOrigin(null) })
        }))
      : undefined
  )

  // What a late result sees: the card is still open (its own line says why), or it is not.
  const shown = useRef(false)
  const content = useRef<HTMLDivElement>(null)
  const search = useRef<HTMLInputElement>(null)
  const catalogRead = useRef(0)
  const subscriptionRead = useRef(0)
  // A selection continuation belongs to one room/scope/open lifetime. Any lifecycle change
  // retires it; the native write may already have happened, so this only stops stale UI,
  // recents and follow-on effort writes.
  const selection = useRef(0)
  const currentRoom = useRef(room.id)
  const currentScope = useRef(scope)
  const currentEffort = useRef(room.effort)
  currentRoom.current = room.id
  currentScope.current = scope
  currentEffort.current = room.effort

  // The server's current choice for a cloud agent; the room's own record never decides it.
  // A saved OpenRouter shelf model is the cloud's current model as itself.
  const cloudCurrent: ManagedPick | undefined = cloud
    ? (parseMatrixShelfModel(cloudChoice?.current) ?? matrixCloudModelAlias(cloudChoice?.current) ?? destinationDefault)
    : undefined

  // The account-wide OpenCode Go source: the model the cloud runs, its connection state, and
  // the models the connected account serves. A revoked choice never reads as Atum.
  const cloudSubscription = cloud ? cloudChoice?.subscription : undefined
  const cloudSubscriptionState = cloud ? cloudChoice?.subscriptionState : undefined

  const cloudSubscriptionRevoked =
    Boolean(cloudSubscription) && (cloudSubscriptionState === 'revoked' || cloudSubscriptionState === 'disconnected')

  const cloudSubscriptionName = cloudSubscription
    ? cloudSubscriptionRevoked
      ? cloudSubscription.source === 'opencode_go'
        ? words.reconnectOpencode
        : cloudSubscription.source === 'openrouter_free' ? 'Reconnect OpenRouter' : 'ChatGPT'
      : cloudSubscription.displayName
    : undefined

  // Only aliases the server lists as eligible now; with no offer, the everyday model alone.
  const cloudOffered = cloud
    ? new Set<MatrixModelId>([
        MATRIX_DEFAULT_MODEL,
        ...(cloudChoice?.offered ?? []).flatMap(alias => {
          const model = matrixCloudModelAlias(alias)

          return model ? [model] : []
        })
      ])
    : undefined

  // Atum's models by the plain name of what the server serves for each alias: this agent's own offer
  // first, then the name this agent's own last offer gave, and only then the last name any offer in
  // this account gave (an agent on this Mac has no offer of its own). Another agent's older offer
  // never outranks this agent's own. There is no built-in name to fall back to.
  const knownAtumName = (model: MatrixModelId) =>
    matrixShowableModelName(cloudChoice?.models?.find(row => row.alias === model)?.name) ??
    agentModelName(agentPrincipal, model) ??
    matrixModelName(model)

  // A name not known yet reads "Loading model…" only while the reads that decide it are pending;
  // once they settled (a failed read included) it is the neutral "Atum", never an endless load.
  const atumModelName = (model: MatrixModelId, homeLabel?: string) =>
    knownAtumName(model) ??
    // A placement label is shown only when it is a plain name: another Mac's older build may still send a moniker.
    (homeLabel && homeLabel !== MATRIX_MODEL_NAME_PENDING ? matrixShowableModelName(homeLabel) : undefined) ??
    (choiceReadsPending ? words.modelLoading : MATRIX_MODEL_NAME_PENDING)

  // A cloud Atum pick is held until the snapshot shows it SAVED: the alias the 1.1 row carries
  // under a plan choice is not a saved Atum choice, so it never settles the pick early.
  const [pendingModel, setPendingModel] = usePendingPick<ManagedPick>(
    cloud ? (cloudSubscription ? undefined : cloudCurrent) : (room.model ?? destinationDefault ?? MATRIX_DEFAULT_MODEL)
  )

  const savedEffort = managed && cloud && here !== 'this_mac' ? cloudChoice?.effort : room.effort
  const [pendingEffort, setPendingEffort] = usePendingPick<MatrixEffort>(savedEffort)
  // A cloud plan's thinking level, saved with its model (`atum.model-choice/1.4`), held until sync.
  const [pendingPlanEffort, setPendingPlanEffort] = usePendingPick<WorkRelayEffort | null>((shownPlanSelection ? shownPlanSelection.effort : cloudSubscription?.effort) ?? null)
  const [pendingConnected, setPendingConnected] = useState<{ route: MatrixModelRoute; saved: boolean } | null>(null)

  const [pendingCloudSubscription, setPendingCloudSubscription] = useState<{
    route: MatrixModelRoute
    saved: boolean
  } | null>(null)

  const [pendingHome, setPendingHome] = useState<PendingHomePick | null>(null)
  const [retryPick, setRetryPick] = useState<PickerRoute | null>(null)
  // A plan pick (or its thinking level) that needs the account's AI plans allowed: asked here, in one click, never dropped.
  // `pending` is the unsaved selection to save after the allow; without it the pick was saved and only the allow is left.
  const [consentAsk, setConsentAsk] = useState<{
    roomId: string
    plan: WorkRelayPlan
    model: string
    problem: WorkConsentPickerProblem
    pending?: WorkRelayPendingSelection
    routeId?: string
  } | null>(null)
  const [catalog, setCatalog] = useState<ConnectedCatalog>({ status: 'idle' })
  const [subscriptions, setSubscriptions] = useState<SubscriptionCatalog>({ status: 'idle' })
  const [accountSubscriptions, setAccountSubscriptions] = useState<MatrixSubscriptionsStatus | null>(null)
  // The account's one-time ChatGPT-with-Google confirmation, read with the account subscriptions,
  // and the ChatGPT pick waiting on it (shown in place of the list until confirmed or kept).
  const [training, setTraining] = useState<MatrixChatGptTrainingStatus | null>(null)

  const [confirming, setConfirming] = useState<{ picked: PickerRoute; training: MatrixChatGptTrainingStatus } | null>(
    null
  )

  const trainingRead = useRef(0)
  const [filterTouched, setFilterTouched] = useState(false)

  // The chooser opened from the rail, with the account state as the card last read it (the card
  // closes first, and a closed card drops its reads).
  const [connecting, setConnecting] = useState<{ providers?: readonly MatrixSubscriptionProviderStatus[] } | null>(
    null
  )

  const [problem, setProblem] = useState<MatrixConnectedModelProblem>()
  const [effortNotice, setEffortNotice] = useState<EffortNotice>()

  // A saved plan that cannot answer now (its Mac is offline, its key lapsed): the card opens on
  // what can answer, and the chip says why. The pick itself is never changed here.
  const savedPlanDown = cloud && matrixCloudPlanAvailability(cloudChoice)?.available === false

  const pickerSourceInput = {
    managed,
    cloud,
    here,
    connected,
    home,
    subscription: cloudSubscriptionState === 'connected' ? cloudSubscription?.source : undefined,
    shelf: Boolean(cloud && parseMatrixShelfModel(cloudChoice?.current))
  }

  const initialSource = savedPlanDown ? 'atum' : defaultPickerSource(pickerSourceInput)

  const initialSourceRef = useRef(initialSource)
  initialSourceRef.current = initialSource

  const [filter, setFilter] = useState<PickerFilter>({ favoritesOnly: false, source: initialSource })
  const [query, setQuery] = useState('')
  const [preferences, setPreferences] = useState<MatrixModelPickerPreferences>(() => readPreferences(scope))

  // Cloud runs the server's choice, whatever this Mac stored; a pick in flight shows first.
  const managedCurrent: ManagedPick = cloud
    ? (pendingModel?.value ?? cloudCurrent ?? destinationDefault ?? MATRIX_DEFAULT_MODEL)
    : (pendingModel?.value ?? room.model ?? destinationDefault ?? MATRIX_DEFAULT_MODEL)

  const chosenEffort = pendingEffort?.value ?? savedEffort
  const placement = home?.placement
  const currentDestination = placement?.destinations.find(destination => destination.id === placement.current)
  const homeBridge = agentHome ?? window.atumMatrix.agentHome
  const subscriptionsService = subscriptionBridge ?? window.atumMatrix.subscriptions
  const homeMode = Boolean(agentPrincipal && placement && currentDestination && homeBridge)
  const currentHomeOption = pendingHome?.option ?? placement?.currentModel
  // A model change in flight (or not yet back from sync) holds every other pick.
  const switching = Boolean(pendingModel || pendingConnected || pendingHome || pendingCloudSubscription)
  const effortSaving = Boolean(pendingEffort && !pendingEffort.saved)

  // One picker means one answering home. A cloud home never exposes a Mac's private catalog,
  // and a Mac home never shows a second cloud selection.
  const macAnswers = homeMode ? currentDestination?.kind === 'mac' : !cloud || here === 'this_mac'
  const cloudSubscriptions = cloud && !macAnswers

  // The reads that decide what a cloud agent runs: its offer, and its Mac-plan selection. Until both
  // settle, nothing the chip could name is confirmed, whatever a placement or destination row says.
  const planReadPending = Boolean(cloudSubscriptions && readAgentPlans && agentPlans === undefined)
  // A placed home answering from a Mac names that Mac's model, which neither read decides.
  const cloudAnswersHere = cloud && (!homeMode || currentDestination?.kind === 'cloud')
  const choiceReadsPending = Boolean(cloudAnswersHere && (cloudChoicePending || planReadPending))

  const legacyListable =
    !homeMode &&
    macAnswers &&
    local &&
    Boolean(connected && window.atumMatrix.modelCatalog && window.atumMatrix.selectModelRoute)

  const listable = homeMode || legacyListable

  const readyCatalog = catalog.status === 'ready' ? catalog.value : undefined
  const atumProvider = words.atumProvider
  const atumDefault = destinationDefault ?? MATRIX_DEFAULT_MODEL

  const homeOptions = (() => {
    if (!homeMode || !currentDestination) {
      return [] as MatrixAgentHomeModelOption[]
    }

    const visible = (option: MatrixAgentHomeModelOption) =>
      !(cloudOnly && currentDestination.kind === 'cloud' && option.source.startsWith('own_key:'))

    const options = currentDestination.models.filter(visible)

    if (
      placement?.currentModel &&
      visible(placement.currentModel) &&
      !options.some(option => sameHomeModel(option, placement.currentModel))
    ) {
      options.push(placement.currentModel)
    }

    // A cloud agent's account subscription is not in the agent-home projection (R1 keeps the
    // destination record in atum.model-choice/1.4). Add its current model and every model the
    // connected account serves, so the one picker lists exactly what the cloud can run.
    if (cloud && currentDestination.kind === 'cloud') {
      const known = new Set(options.map(option => option.model))

      if (cloudSubscription && !known.has(cloudSubscription.model)) {
        options.push(
          cloudSubscriptionOption({
            model: {
              id: cloudSubscription.model,
              displayName: cloudSubscription.displayName,
              efforts: [cloudSubscription.effort],
              defaultEffort: cloudSubscription.effort
            },
            available: false,
            source: cloudSubscription.source
          })
        )
        known.add(cloudSubscription.model)
      }

      for (const model of cloudChoice?.subscriptionModels ?? []) {
        if (!known.has(model.id)) {
          options.push(
            cloudSubscriptionOption({
              model,
              available: cloudSubscriptionState === 'connected',
              source: cloudSubscription?.source ?? 'opencode_go'
            })
          )
          known.add(model.id)
        }
      }
    }

    return options
  })()

  // A placed home's model by the one name this agent resolves for it, the same everywhere it is
  // drawn (its row, the thinking column): one of Atum's aliases by this agent's own offer, then its
  // own last one, before any account-wide or placement label (r3 P4). Every other label is shown
  // only when it is a plain name, since another Mac's older build may still send a moniker.
  const homeOptionName = (option: MatrixAgentHomeModelOption): string => {
    const atum = option.source === 'atum' ? parseMatrixModel(option.model) : undefined

    return atum
      ? atumModelName(atum, option.modelLabel)
      : (matrixShowableModelName(matrixModelDisplayName(option.model, option.modelLabel)) ??
          matrixShowableModelName(matrixModelDisplayName(option.model)) ??
          MATRIX_MODEL_NAME_PENDING)
  }

  const homeRouteFor = (option: MatrixAgentHomeModelOption): MatrixModelRoute => {
    const provider = homeProvider(option)

    return {
      id: homeRouteId(option),
      provider: provider.id,
      model: option.model,
      name: homeOptionName(option),
      providerLabel: provider.label,
      accountLabel: provider.label,
      connection:
        option.source === 'chatgpt_plan' || option.source === 'opencode_go' || option.source === 'openrouter_free'
          ? 'plan'
          : option.source === 'atum'
            ? 'local'
            : 'key',
      target: 'agent_default',
      destination: currentDestination?.kind === 'cloud' ? 'cloud' : 'this_mac',
      efforts: option.efforts.filter(
        (effort): effort is MatrixEffort => effort === 'low' || effort === 'medium' || effort === 'high'
      ),
      current:
        option.source === 'opencode_go' || option.source === 'chatgpt_plan' || option.source === 'openrouter_free'
          ? cloudSubscription?.model === option.model && !cloudSubscriptionRevoked
          : sameHomeModel(option, currentHomeOption),
      ready:
        option.available &&
        !((option.source === 'opencode_go' || option.source === 'chatgpt_plan' || option.source === 'openrouter_free') && cloudSubscriptionRevoked)
    }
  }

  const homeOptionByRoute = new Map(homeOptions.map(option => [homeRouteId(option), option]))
  const homeCurrentRouteId = currentHomeOption ? homeRouteId(currentHomeOption) : undefined

  // Atum's line-up is always listed where this Mac answers, also while the assistant uses its own
  // Preserve user-visible identity, state and recovery behavior across connection changes.
  // way back to Atum's AI, never a separate "switch back" step.
  const atumVisible = homeMode
    ? homeOptions.some(option => option.source === 'atum') || currentDestination?.kind === 'cloud'
    : managed
      ? !cloud || !macAnswers
      : macAnswers

  const atumRoutes: PickerRoute[] = atumVisible
    ? MATRIX_MODEL_LINEUP.map(row => {
        const model = row.id
        const homeOption = homeOptions.find(option => option.source === 'atum' && option.model === model)

        const available = homeMode
          ? Boolean(homeOption?.available)
          : Boolean(!cloud || cloudOffered?.has(model))

        return {
          route: {
            id: homeOption ? homeRouteId(homeOption) : matrixModelRouteId('atum', model),
            provider: 'atum',
            model,
            name: atumModelName(model, homeOption?.modelLabel),
            providerLabel: atumProvider,
            accountLabel: atumProvider,
            connection: 'local',
            target: homeMode || cloud ? 'agent_default' : 'conversation_override',
            destination: homeMode
              ? currentDestination?.kind === 'cloud'
                ? 'cloud'
                : 'this_mac'
              : cloud
                ? 'cloud'
                : 'this_mac',
            efforts: homeOption
              ? homeOption.efforts.filter(
                  (effort): effort is MatrixEffort => effort === 'low' || effort === 'medium' || effort === 'high'
                )
              : cloud
                ? [...(cloudChoice?.models?.find(row => matrixCloudModelAlias(row.alias) === model)?.efforts ?? [])]
                : [...MATRIX_MODEL_EFFORTS[model]],
            current: homeMode
              ? Boolean(homeOption && sameHomeModel(homeOption, currentHomeOption))
              : model === managedCurrent,
            ready: available
          },
          note: !available ? 'soon' : row.tagline === 'everyday' ? 'default' : undefined,
          tagline: row.tagline,
          disabled: !available,
          ...(available && model === atumDefault ? { badges: ['default' as const] } : {})
        }
      })
    : []

  // Atum-funded OpenRouter models (owner 2026-11-09): the cloud's own offer, under their own rail.
  // Only rows the platform lists as eligible arrive here, so with no active shelf row there is no
  // OpenRouter rail at all. A pick takes the same path as Atum's line-up for this home.
  const shelfRoutes: PickerRoute[] = homeMode
    ? currentDestination?.kind === 'cloud'
      ? homeOptions.flatMap(option => {
          if (option.source !== 'atum' || !option.shelf) {
            return []
          }

          const route = homeRouteFor(option)

          return [{ route, shelf: option.shelf, ...(route.ready ? {} : { disabled: true }) }]
        })
      : []
    : managed && cloud && !macAnswers
      ? (cloudChoice?.shelf ?? []).map(shelf => ({
          route: {
            id: matrixModelRouteId(MATRIX_SHELF_PROVIDER.id, shelf.alias),
            provider: MATRIX_SHELF_PROVIDER.id,
            model: shelf.alias,
            name: shelf.name,
            providerLabel: MATRIX_SHELF_PROVIDER.label,
            accountLabel: MATRIX_SHELF_PROVIDER.label,
            connection: 'local' as const,
            target: 'agent_default' as const,
            destination: 'cloud' as const,
            efforts: [...shelf.efforts],
            current: shelf.alias === managedCurrent,
            ready: true
          },
          shelf
        }))
      : []

  const shelfById = new Map(shelfRoutes.flatMap(({ route, shelf }) => (shelf ? [[route.id, shelf] as const] : [])))

  // The chip's name for a shelf model the offer no longer lists is its alias, never Atum's.
  const managedName = (model: ManagedPick) =>
    parseMatrixShelfModel(model)
      ? (shelfRoutes.find(({ route }) => route.model === model)?.route.name ?? model)
      : atumModelName(model as MatrixModelId)

  const localRows = legacyListable
  // The connected model is still this destination's model when this build cannot read the
  // native list: the card keeps its name and released effort fallback, as before.
  const localMode = !homeMode && macAnswers && (!managed || legacyListable)

  const connectedRoutes: PickerRoute[] = homeMode
    ? homeOptions
        // Cloud subscription choices come from the account status below. Keeping the stale
        // agent-home projection too creates a disabled look-alike row when a relay is off.
        .filter(
          option =>
            option.source !== 'atum' &&
            !(cloudSubscriptions && (option.source === 'chatgpt_plan' || option.source === 'opencode_go' || option.source === 'openrouter_free'))
        )
        .map(option => {
          const route = homeRouteFor(option)

          return { route, disabled: !route.ready }
        })
    : legacyListable
      ? (readyCatalog?.routes ?? []).map(route => ({ route, disabled: !route.ready }))
      : []

  const readyAccounts: MatrixModelAccount[] = legacyListable
    ? (readyCatalog?.accounts ?? []).filter(account => account.ready && account.models > 0)
    : []

  const disconnectedAccounts: MatrixModelAccount[] = legacyListable
    ? (readyCatalog?.accounts ?? []).filter(
        account => !account.ready && (account.models > 0 || account.connection === 'plan')
      )
    : []

  const providerAccounts = [...readyAccounts, ...disconnectedAccounts].filter(
    (each, index, accounts) => accounts.findIndex(candidate => candidate.id === each.id) === index
  )

  const sectionProviders: PickerProvider[] = connectedRoutes
    .map(({ route }) => ({ id: route.provider, label: route.providerLabel }))
    .filter((provider, index, providers) => providers.findIndex(candidate => candidate.id === provider.id) === index)

  const accountLabel = (each: MatrixModelAccount) =>
    each.connection === 'plan'
      ? words.planAccount(each.providerLabel)
      : each.connection === 'key'
        ? `${each.providerLabel} · ${words.keyAccount}`
        : each.accountLabel

  const routeSubtitle = (route: MatrixModelRoute, withDestination = true) => {
    const account =
      route.connection === 'plan'
        ? words.planAccount(route.providerLabel)
        : route.connection === 'key'
          ? words.keyAccount
          : route.accountLabel

    const parts = account && account.includes(route.providerLabel) ? [account] : [route.providerLabel, account]

    if (withDestination && route.destination === 'this_mac') {
      parts.push(words.thisMac)
    }

    return parts.filter(Boolean).join(' · ')
  }

  const subscriptionListable = macAnswers && local && Boolean(subscriptionsService?.catalog)

  // The agent's own catalog may already name a subscription model; the name it carries is a
  // display name only when it differs from the id.
  const catalogModelName = (provider: string, model: string) =>
    readyCatalog?.routes.find(route => route.provider === provider && route.model === model)?.name

  // The account subscriptions: only connected providers list models. A Mac-hosted agent gets
  // one compact connect row for an absent plan, or a single combined row when neither is
  // connected. A cloud agent gets real platform/relay models, or one quiet Mac note while a
  // connected ChatGPT plan has no relay; it never gets Connect rows because Settings owns those.
  const subscriptionValue = subscriptions.status === 'ready' ? subscriptions.value : undefined
  const currentSubscriptionRoute = connected ? matrixRouteIdOfChoice(connected) : readyCatalog?.current

  const subscriptionRoutes: PickerRoute[] =
    subscriptionListable && subscriptionValue
      ? subscriptionValue.providers.flatMap(provider => {
          if (!provider.connected) {
            return []
          }

          const providerLabel = matrixSubscriptionProviderLabel(provider.id)

          return (provider.models ?? []).map(model => {
            const id = matrixModelRouteId(provider.id, model)

            return {
              route: {
                id,
                provider: provider.id,
                model,
                name: matrixModelDisplayName(model, catalogModelName(provider.id, model)),
                providerLabel,
                accountLabel: provider.id === 'openai-codex' ? words.planAccount(providerLabel) : words.keyAccount,
                connection: provider.id === 'openai-codex' ? 'plan' : 'key',
                target: 'agent_default',
                destination: 'this_mac',
                efforts: [],
                current: currentSubscriptionRoute === id,
                ready: true
              },
              subscription: true
            }
          })
        })
      : []

  // A saved ChatGPT sign-in that stopped working (main read the account store): one line and
  // one Reconnect row, never a plain "Connect" that reads as if the plan was never linked.
  const chatgptNeedsSignIn =
    subscriptionListable &&
    subscriptionValue?.providers.some(
      provider => provider.id === 'openai-codex' && !provider.connected && provider.needsSignIn === true
    ) === true

  const cloudProvider = (id: string) =>
    cloudSubscriptions ? accountSubscriptions?.providers.find(provider => provider.id === id) : undefined

  const chatgptProvider = cloudProvider('openai-codex')
  // Whether the relay Mac can serve the plan now: the availability adapter alone decides.
  const chatgptAvailability = matrixAccountPlanAvailability(chatgptProvider)
  // A plan carried to cloud custody (S2) is the account's connection even with no local sign-in left.
  const chatgptCarried = chatgptProvider?.relay?.state === 'carried'

  const cloudChatGptConnected =
    (chatgptProvider?.connected === true || chatgptCarried) && chatgptAvailability?.available === true

  // A linked plan cloud assistants cannot reach now (no relay Mac, or its Mac is offline): its
  // models stay listed, greyed, with one line saying why and the one fix in the tooltip.
  const cloudChatGptPending =
    cloudSubscriptions &&
    (chatgptProvider?.connected === true || chatgptProvider?.localConnected === true || chatgptCarried) &&
    chatgptAvailability?.available !== true

  // D6 (self-work plan §10.3): an assistant never answers with the plan; the plan works in Work on the owner's Mac. One line,
  // the rows greyed without a reason of their own, and one action (Open Work) when this account has Work here.
  const chatgptReason = readAgentPlans ? planReadReason : words.chatgptInWork
  const chatgptHint = chatgptReason
  const opencodeProvider = cloudProvider('opencode-go')
  const opencodeConnected = opencodeProvider?.connected === true

  const opencodeModels = opencodeProvider
    ? (opencodeProvider.modelDetails ??
      (opencodeProvider.models ?? []).map(model => ({
        id: model,
        displayName: matrixModelDisplayName(model),
        efforts: [] as MatrixEffort[],
        defaultEffort: 'medium' as MatrixEffort
      })))
    : []

  const chatgptModels = chatgptProvider
    ? (chatgptProvider.modelDetails ??
      (chatgptProvider.models ?? []).map(model => ({
        id: model,
        displayName: matrixModelDisplayName(model),
        efforts: [] as MatrixEffort[],
        defaultEffort: 'medium' as MatrixEffort
      })))
    : []

  // Direct T3 plans use the native catalog and let the plan choose its thinking level.
  const relays = cloudSubscriptions ? (workRelay ?? []).filter(each => each.view.rows !== 'hidden') : []

  const relay = relays.find(each => WORK_RELAY_PROVIDER[each.view.plan].picker === filter.source) ??
    relays.find(each => each.view.currentModel) ?? relays[0]

  const selectedRelay = workRelay?.find(each => each.view.currentModel)
  const hasCodexRelay = relays.some(each => each.view.plan === 'codex')
  const relayWords = workRelayCopy(locale)
  const relayPlanName = WORK_RELAY_PLAN_NAMES[selectedRelay?.view.plan ?? 'codex']

  // The Mac plan's selection answers, on a placed cloud home too; an Atum pick in flight holds it back.
  const relayCurrent =
    cloudSubscriptions && !(cloud && pendingModel) && !pendingHome ? selectedRelay?.view.currentModel : undefined

  const isRelayCurrent = (route: MatrixModelRoute) =>
    Boolean(
      relayCurrent &&
        selectedRelay &&
        route.provider === WORK_RELAY_PROVIDER[selectedRelay.view.plan].picker &&
        route.model === relayCurrent
    )

  // Any Atum write for a cloud agent replaces the plan selection on the server (0536's clear
  // trigger), so every picker for this agent forgets it at once instead of naming the plan until a
  // re-read. The write is numbered when it starts and acknowledged in the store whatever happens to
  // this picker meanwhile (closed, or its selection superseded): the store, not the card, owns it.
  const planClearWrite = (applies: boolean) =>
    applies && plansKey ? beginAgentPlansWrite(plansKey, { kind: 'clear' }) : undefined

  const modelsFor = (each: MatrixModelPickerRelay): readonly WorkPlanModel[] => each.models ??
    (each.view.plan === 'codex' && !readAgentPlans ? chatgptModels : accountPickerPlans(accountConnections).flatMap(
      pick => pick.plan === each.view.plan && pick.kind !== 'connect' ? pick.models : []
    ))

  const relayCurrentName = relayCurrent
    ? ((selectedRelay ? modelsFor(selectedRelay) : []).find(model => model.id === relayCurrent)?.displayName ??
      matrixModelDisplayName(relayCurrent))
    : undefined

  const relayNote =
    relay?.view.rows === 'greyed' && relay.view.greyed
      ? { provider: WORK_RELAY_PROVIDER[relay.view.plan].picker, text: relayWords.greyed[relay.view.greyed](WORK_RELAY_PLAN_NAMES[relay.view.plan]) }
      : undefined

  const relayRoutes: PickerRoute[] = relays.flatMap(each => {
    const plan = each.view.plan
    const provider = WORK_RELAY_PROVIDER[plan].picker
    const name = WORK_RELAY_PLAN_NAMES[plan]

    return modelsFor(each).map(model => {
    // The Macs that list this model, the pin, and whether any is on: the same judgement the chip makes for the selected
    // model (`workRelayModelServing`). With Macs known and every one of them off, the row waits.
    const { eligible, unavailableOnMac, macsOff } =
      workRelayModelServing(each.machines ?? [], model.id, each.deviceServiceId, relayLivenessKnown)
    const ready = each.view.rows === 'selectable' && !unavailableOnMac && !macsOff

    return {
    relayPlan: plan,
    relayDefaultEffort: model.defaultEffort,
    relayEfforts: (model.efforts ?? []).filter(level => each.efforts?.includes(level)),
    ...(eligible.length ? { machines: eligible } : {}),
    ...(each.view.rows === 'selectable' && unavailableOnMac ? { reason: words.modelUnavailableOnMac } :
      each.view.rows === 'selectable' && macsOff ? { reason: words.macsOff } : {}),
    route: {
      id: matrixModelRouteId(provider, model.id),
      provider,
      model: model.id,
      name: model.displayName,
      providerLabel: name,
      accountLabel: words.planAccount(name),
      connection: 'plan' as const,
      target: 'agent_default' as const,
      destination: 'cloud' as const,
      efforts: [],
      current: selectedRelay?.view.plan === plan && relayCurrent === model.id,
      ready
    },
    subscription: true,
    ...(ready ? {} : { disabled: true })
    }
    })
  })

  const free = accountSubscriptions?.atumFree
  const [freeSignIn, setFreeSignIn] = useState<PickerRoute | null>(null)
  const [freeConnecting, setFreeConnecting] = useState(false)
  const [freeError, setFreeError] = useState(false)
  const freeEligible = Boolean(agentPrincipal && free?.eligibleAgents?.includes(agentPrincipal))

  const lastFreeModel = cloudSubscription?.source === 'openrouter_free'
    ? free?.models.find(model => model.id === cloudSubscription.model)
    : undefined

  const disconnectedFreeModels = lastFreeModel ? [lastFreeModel] : (free?.models.slice(0, 1) ?? [])

  const freeRoutes: PickerRoute[] = free && agentPrincipal
    ? (free.state === 'connected' && freeEligible ? free.models : disconnectedFreeModels).map((model, index) => ({
        route: {
          id: matrixModelRouteId('atum-free', model.id),
          provider: 'atum-free',
          model: model.id,
          name: index === 0 ? 'Atum Free' : model.displayName,
          providerLabel: 'Atum Free',
          accountLabel: 'OpenRouter',
          connection: 'plan',
          target: 'agent_default',
          destination: 'cloud',
          efforts: [],
          current: free.state === 'connected' && cloudSubscription?.source === 'openrouter_free' &&
            cloudSubscription.model === model.id,
          ready: freeEligible
        },
        subscription: true,
        disabled: !freeEligible,
        reason: !freeEligible ? 'Atum Free works only on accounts without Google connected.'
          : free.state === 'disconnected' ? 'Connect OpenRouter' : 'Uses your OpenRouter account'
      }))
    : []

  const cloudSubscriptionRoutes: PickerRoute[] = cloudSubscriptions
    ? [
        ...freeRoutes,
        ...relayRoutes,
        // ChatGPT plan models are served by the selected owner Mac (R2).
        ...(!readAgentPlans && !hasCodexRelay && (cloudChatGptConnected || cloudChatGptPending)
          ? chatgptModels.map(model => ({
              route: {
                id: matrixModelRouteId('openai-codex', model.id),
                provider: 'openai-codex',
                model: model.id,
                name: model.displayName,
                providerLabel: 'ChatGPT',
                accountLabel: words.planAccount('ChatGPT'),
                connection: 'plan' as const,
                target: 'agent_default' as const,
                destination: 'cloud' as const,
                efforts: [...model.efforts],
                current:
                  cloudSubscription?.source === 'chatgpt_plan' &&
                  cloudSubscription.model === model.id &&
                  !cloudSubscriptionRevoked,
                ready: cloudChatGptConnected
              },
              subscription: true,
              defaultEffort: model.defaultEffort,
              ...(cloudChatGptConnected ? {} : { disabled: true, hint: chatgptHint })
            }))
          : []),
        // OpenCode Go is account-wide in R1: every served model is a real cloud choice, and the
        // server writes it into atum.model-choice/1.4. A revoked choice shows Reconnect below.
        ...(opencodeConnected
          ? opencodeModels.map(model => ({
              route: {
                id: matrixModelRouteId('opencode-go', model.id),
                provider: 'opencode-go',
                model: model.id,
                name: model.displayName,
                providerLabel: 'OpenCode Go',
                accountLabel: words.planAccount('OpenCode Go'),
                connection: 'plan' as const,
                target: 'agent_default' as const,
                destination: 'cloud' as const,
                efforts: [...model.efforts],
                current:
                  cloudSubscription?.source === 'opencode_go' &&
                  cloudSubscription.model === model.id &&
                  !cloudSubscriptionRevoked,
                ready: true
              },
              subscription: true,
              defaultEffort: model.defaultEffort
            }))
          : [])
      ]
    : []

  // ChatGPT is a provider of its own in every picker: not linked yet is one quiet row that opens
  // the sign-in; a saved sign-in that stopped working is one Reconnect row; a plan the cloud
  // cannot reach yet keeps its models (disabled above) and one row that opens Settings.
  const chatgptRead = cloudSubscriptions ? Boolean(accountSubscriptions) : subscriptionListable && Boolean(subscriptionValue)

  const chatgptLinked = cloudSubscriptions
    ? chatgptProvider?.connected === true || chatgptProvider?.localConnected === true
    : subscriptionValue?.providers.some(provider => provider.id === 'openai-codex' && provider.connected) === true

  const chatgptSignedOut = cloudSubscriptions
    ? chatgptProvider?.needsSignIn === true && !chatgptLinked
    : chatgptNeedsSignIn

  // One short note in a subscription's own list when it has nothing choosable; the fix is the
  // rail's Connect, never a row here.
  const subscriptionNote: { provider: string; text: string } | undefined =
    subscriptionListable && subscriptions.status === 'failed'
      ? { provider: 'openai-codex', text: words.modelsFailed }
      : relayNote
        ? relayNote
        : chatgptSignedOut && !hasCodexRelay
        ? { provider: 'openai-codex', text: words.chatgptSignedOut }
        : cloudChatGptPending && !hasCodexRelay
          ? { provider: 'openai-codex', text: chatgptReason }
          : cloudSubscriptions && cloudSubscriptionRevoked && cloudSubscription?.source === 'opencode_go'
            ? { provider: 'opencode-go', text: words.modelsSignedOut }
            : undefined


  // The account's plans (`atum.account-connections/1`): every plan has a rail entry, connected or not. ChatGPT's rows come from the
  // direct catalog above when available. The registry can still label disabled rows while the catalog loads.
  const accountPicks = cloudSubscriptions ? accountPickerPlans(accountConnections) : []
  const listedPlanProviders = new Set(cloudSubscriptionRoutes.map(({ route }) => route.provider))

  const accountPlanRoutes: PickerRoute[] = accountPicks.flatMap(pick => {
    const provider = ACCOUNT_PLAN_PICKER_PROVIDER[pick.plan]

    if (pick.kind === 'connect' || listedPlanProviders.has(provider) || (pick.kind === 'relay' && relays.some(each => each.view.plan === pick.plan))) {
      return []
    }

    const planName = ACCOUNT_PLAN_NAMES[pick.plan]

    return pick.models.map(model => ({
      route: {
        id: matrixModelRouteId(provider, model.id),
        provider,
        model: model.id,
        name: model.displayName,
        providerLabel: planName,
        accountLabel: words.planAccount(planName),
        connection: 'plan' as const,
        target: 'agent_default' as const,
        destination: 'cloud' as const,
        efforts: [],
        current: false,
        ready: false
      },
      subscription: true,
      disabled: true,
      reason: pick.kind === 'relay' ? planReadReason : connectionWords.picker.inWork
    }))
  })

  // The rail lists the plans this account has linked, as T3's rail lists only enabled instances (owner 2026-11-29: "only
  // those enabled/auto detected"). A plan never connected anywhere has no entry: the rail's Connect adds it. A linked plan
  // that needs a new sign-in keeps its entry (T3's Not ready), and so does the plan this assistant is set to.
  const linkedPlans = new Set(
    accountPlanRows(accountConnections)
      .filter(row => row.state !== 'not_connected')
      .map(row => row.plan)
  )

  const selectedPlanProviders = new Set<string>([
    ...(cloudSubscription && cloudSubscription.source !== 'openrouter_free'
      ? [matrixCloudPlanProvider(cloudSubscription.source)]
      : []),
    ...(selectedRelay ? [WORK_RELAY_PROVIDER[selectedRelay.view.plan].picker] : [])
  ])

  const railPicks = accountPicks.filter(
    pick =>
      pick.kind !== 'connect' ||
      linkedPlans.has(pick.plan) ||
      selectedPlanProviders.has(ACCOUNT_PLAN_PICKER_PROVIDER[pick.plan])
  )

  const accountPlanSources: PickerFilterSource[] = railPicks.map(pick => ({
    id: ACCOUNT_PLAN_PICKER_PROVIDER[pick.plan],
    label: ACCOUNT_PLAN_NAMES[pick.plan],
    ready: pick.kind !== 'connect'
  }))

  // Favorites first in the rail, then Atum's line-up and every current-home provider (including
  // the subscription sources, so a cloud OpenCode Go model has a rail entry of its own).
  const subscriptionProviders = [
    ...relays.map(each => ({ id: WORK_RELAY_PROVIDER[each.view.plan].picker, label: WORK_RELAY_PLAN_NAMES[each.view.plan] })),
    ...(cloudSubscriptions ? [...cloudSubscriptionRoutes, ...accountPlanRoutes] : subscriptionRoutes).map(({ route }) => ({
      id: route.provider,
      label: route.providerLabel
    })),
    // A provider with a note (signed out, not ready) keeps its rail entry; one never linked has none.
    ...(subscriptionNote
      ? [{ id: subscriptionNote.provider, label: matrixSubscriptionProviderLabel(subscriptionNote.provider === 'openai-codex' ? 'openai-codex' : 'opencode-go') }]
      : [])
  ]
    .filter((provider, index, providers) => providers.findIndex(candidate => candidate.id === provider.id) === index)

  const filterSources: PickerFilterSource[] = [
    ...(atumRoutes.length ? [{ id: 'atum', label: atumProvider, ready: true, atum: true }] : []),
    ...(shelfRoutes.length
      ? [{ ...MATRIX_SHELF_PROVIDER, ready: shelfRoutes.some(({ route }) => route.ready) }]
      : []),
    ...sectionProviders.map(provider => ({ ...provider, ready: true })),
    ...subscriptionProviders.map(provider => ({
      ...provider,
      ready: (cloudSubscriptions ? cloudSubscriptionRoutes : subscriptionRoutes).some(
        ({ route }) => route.provider === provider.id && route.ready
      )
    })),
    ...providerAccounts.map(each => ({
      id: each.id,
      label: each.providerLabel,
      ready: each.ready && each.models > 0
    })),
    // Connected plans first (in the account's order), then the ones to connect.
    ...accountPlanSources.filter(source => source.ready),
    ...accountPlanSources.filter(source => !source.ready)
  ].filter((source, index, sources) => sources.findIndex(candidate => candidate.id === source.id) === index)

  // Exactly one route is current: the current home's projection, or the one legacy destination
  // this picker exposes. Models for another place never enter these arrays. On a cloud agent the
  // Preserve user-visible identity, state and recovery behavior across connection changes.
  // as itself, and an Atum alias the 1.1 row still carries under it is never current. A pick in
  // flight wins over both until the snapshot catches up.
  const atumPickHeld = cloud && Boolean(pendingModel)
  const savedCloudPlan = atumPickHeld ? undefined : cloudSubscription
  // On this Mac an assistant answering with its own connection (a ChatGPT plan route, a key) is
  // not on an Atum model, whatever the room's stored Atum choice says: the chip names the
  // connection, so no Atum row may be checked until an Atum pick is made.
  const answersWithConnection = !homeMode && macAnswers && Boolean(connected) && !pendingModel

  const isCurrent = (route: MatrixModelRoute) =>
    homeMode
      ? pendingCloudSubscription
        ? route.id === pendingCloudSubscription.route.id
        : relayCurrent
          ? isRelayCurrent(route)
          : route.id === homeCurrentRouteId
      : route.provider === 'atum' || route.provider === MATRIX_SHELF_PROVIDER.id
        ? route.current && !savedCloudPlan && !relayCurrent && !pendingCloudSubscription && !answersWithConnection
        : pendingCloudSubscription
          ? route.id === pendingCloudSubscription.route.id
          : atumPickHeld
            ? false
            : pendingConnected
              ? route.id === pendingConnected.route.id
              : route.current

  const shownSubscriptionRoutes = cloudSubscriptions ? [...cloudSubscriptionRoutes, ...accountPlanRoutes] : subscriptionRoutes

  // Never a mixed list: with no (or a vanished) provider chosen, the first provider in the rail.
  const shownFilter: PickerFilter =
    filter.favoritesOnly || (filter.source !== undefined && filterSources.some(source => source.id === filter.source))
      ? filter
      : { favoritesOnly: false, ...(filterSources[0] ? { source: filterSources[0].id } : {}) }

  const sections = pickerSections({
    atum: atumRoutes,
    connected: [...shelfRoutes, ...connectedRoutes],
    subscriptions: shownSubscriptionRoutes,
    ...(subscriptionNote ? { subscriptionNote: subscriptionNote.text, subscriptionNoteFor: subscriptionNote.provider } : {}),
    ...(relayNote && relay?.view.fix && relay.fix
      ? {
          subscriptionNoteAction: {
            label: relayWords.fix[relay.view.fix],
            run: () => {
              const fix = relay.view.fix

              changeOpen(false)

              if (fix) {
                relay.fix?.(fix)
              }
            }
          }
        }
      : {}),
    ...(!relay && subscriptionNote?.provider === 'openai-codex' && cloudChatGptPending && workHere
      ? {
          subscriptionNoteAction: {
            label: words.openWork,
            run: () => {
              changeOpen(false)
              setWorkActive(true)
            }
          }
        }
      : {}),
    providers: [...(shelfRoutes.length ? [{ ...MATRIX_SHELF_PROVIDER }] : []), ...sectionProviders],
    favorites: preferences.favorites,
    query,
    filter: query.trim() ? { favoritesOnly: false } : shownFilter,
    isCurrent
  })

  // A plan connected nowhere, chosen in the rail, with nothing of its own to list: one Connect state instead of the list.
  const railPlan = shownFilter.favoritesOnly ? undefined : accountPlanOfPickerProvider(shownFilter.source)

  const connectPlan =
    railPlan &&
    filterTouched &&
    !query.trim() &&
    accountPicks.some(pick => pick.plan === railPlan && pick.kind === 'connect') &&
    !sections.some(section => section.rows.some(({ route }) => route.provider === shownFilter.source)) &&
    (!readAgentPlans || agentPlans?.plans[railPlan]?.state !== 'connected')
      ? railPlan
      : undefined

  // Preserve user-visible identity, state and recovery behavior across connection changes.
  // answers now (Atum's by default) and lists only that provider's models until the rail changes.
  const currentRoute = [...atumRoutes, ...shelfRoutes, ...connectedRoutes, ...shownSubscriptionRoutes].find(({ route }) =>
    isCurrent(route)
  )?.route

  const currentProvider = currentRoute?.provider

  useEffect(() => {
    if (filterTouched || !currentProvider || savedPlanDown) {
      return
    }

    setFilter(previous =>
      previous.favoritesOnly || previous.source === currentProvider
        ? previous
        : { favoritesOnly: false, source: currentProvider }
    )
  }, [currentProvider, filterTouched, savedPlanDown])

  // The catalog is read (or failed), so what opens by itself can be chosen from what answers.
  const settled = homeMode || !legacyListable || (catalog.status !== 'idle' && catalog.status !== 'loading')

  // The catalog's current row is exact; without one, keep the released profile-descriptor
  // fallback only so an older backend without per-model levels still shows its dial.
  const exactRoute = localRows ? readyCatalog?.routes.find(route => route.current) : undefined
  // While a pick is in flight, show the model being chosen with its own exact levels.
  const effortRoute = pendingConnected?.route ?? exactRoute
  const connectedCapability = parseMatrixModelCapabilities(capability ?? connected?.capability)

  const fallbackCapability =
    localMode && effortRoute
      ? undefined
      : localMode && connectedCapability?.id === connected?.model
        ? connectedCapability
        : localMode && connected && capability === undefined && connected.capability === undefined
          ? { id: connected.model, displayName: connected.model, efforts: matrixConnectedModelEfforts(connected) }
          : undefined

  const offered = localMode
    ? effortRoute
      ? { id: effortRoute.model, displayName: effortRoute.name, efforts: effortRoute.efforts }
      : fallbackCapability
    : undefined

  const efforts = parseMatrixModelCapabilities(offered)?.efforts ?? []

  const effortIssue =
    localMode && exactRoute ? matrixModelEffortReconciliation(exactRoute.efforts, chosenEffort) : { supported: true }

  // The thinking column: the current model's levels, where a level can be saved for it. A cloud
  // plan model (ChatGPT, OpenCode Go) saves its level with the plan choice; a model connected on
  // this Mac saves it per conversation; a placed home (including Atum's own models) saves it with
  // the home's current model, through the owner-authoritative placement path. A model whose
  // choice advertises fewer than two savable levels gets no column: never a control that does
  // nothing. Standard managed cloud rows use the server offer too.
  const currentPlan = cloudSubscriptions && !atumPickHeld
    ? cloudSubscriptionRoutes.find(({ route }) => isCurrent(route))
    : undefined

  const relayEffort = currentPlan?.relayPlan
    ? relays.find(each => each.view.plan === currentPlan.relayPlan)?.effort
    : undefined
  const displayedPlanEffort = pendingPlanEffort
    ? pendingPlanEffort.value ?? undefined
    : currentPlan?.relayPlan ? relayEffort
      : !pendingCloudSubscription && cloudSubscription?.model === currentPlan?.route.model ? cloudSubscription?.effort
        : undefined
  const unsupportedRelayEffort = currentPlan?.relayPlan && displayedPlanEffort &&
    !currentPlan.relayEfforts?.includes(displayedPlanEffort) ? displayedPlanEffort : undefined
  const planEffortChoice = currentPlan
    ? pickerEffortChoice({
        efforts: currentPlan.relayPlan ? currentPlan.relayEfforts : currentPlan.route.efforts,
        defaultEffort: currentPlan.relayPlan ? currentPlan.relayDefaultEffort : currentPlan.defaultEffort,
        native: Boolean(currentPlan.relayPlan),
        value: displayedPlanEffort
      })
    : undefined

  const managedEffortRoute = !homeMode && managed && (!connected || !macAnswers) && !currentPlan && !savedCloudPlan
    ? [...atumRoutes, ...shelfRoutes].find(({ route }) => route.current && route.ready)?.route
    : undefined

  const managedEffortChoice = managedEffortRoute
    ? pickerEffortChoice({
        efforts: managedEffortRoute.efforts,
        value: chosenEffort,
        defaultEffort: cloudChoice?.models?.find(row => row.alias === managedCurrent)?.defaultEffort ??
          cloudChoice?.shelf?.find(row => row.alias === managedCurrent)?.defaultEffort
      })
    : undefined

  const localEffortChoice =
    !currentPlan && !managed && !homeMode ? pickerEffortChoice({ efforts, value: chosenEffort }) : undefined

  // A placed home names its own levels on its current model (the platform's advertisement, as
  // validated by the placement write); only those levels are ever offered.
  const homeEffortChoice =
    homeMode && !currentPlan && currentHomeOption
      ? pickerEffortChoice({ efforts: currentHomeOption.efforts, value: parseMatrixEffort(currentHomeOption.effort) })
      : undefined

  // The column belongs to the selected model, a pick in flight included (T3's docked effort column, which shows the
  // selected model's levels whatever rail tab, favourites or search is showing): picking a model on another provider's
  // list shows its own levels at once. Hovering or arrowing onto a row never changes it; only a pick does.
  const effortColumn = planEffortChoice && currentPlan
    ? { model: currentPlan.route.name, provider: currentPlan.route.provider, choice: planEffortChoice, plan: currentPlan }
    : managedEffortChoice && managedEffortRoute
      ? { model: managedEffortRoute.name, provider: managedEffortRoute.provider, choice: managedEffortChoice }
      : localEffortChoice
        ? { model: offered?.displayName ?? '', provider: effortRoute?.provider ?? connected?.provider, choice: localEffortChoice }
        : homeEffortChoice && currentHomeOption
          ? { model: homeOptionName(currentHomeOption), provider: currentProvider, choice: homeEffortChoice, home: true as const }
          : undefined

  const displayRoute = localRows ? (pendingConnected?.route ?? exactRoute) : undefined

  const homeDisplayRoute = homeMode
    ? (pendingHome?.route ?? [...atumRoutes, ...shelfRoutes, ...connectedRoutes].find(({ route }) => isCurrent(route))?.route)
    : undefined

  const connectedName = displayRoute
    ? routeName(displayRoute)
    : connected
      ? matrixConnectedModelLabel(connected)
      : undefined

  // The chip names what actually answers here; a cloud agent standing by keeps the cloud's name.
  const connectedLabel = connected ? matrixConnectedModelLabel(connected) : undefined
  // An Atum pick in flight names Atum on the chip, exactly as the card's check does.
  const connectedHere = !homeMode && macAnswers && Boolean(connectedLabel) && !pendingModel

  // The chip and the card's check read the same saved choice (a pick in flight first).
  const shownPlanName = pendingCloudSubscription
    ? pendingCloudSubscription.route.name
    : relayCurrentName
      ? relayCurrentName
      : savedCloudPlan
      ? cloudSubscriptionName
      : undefined

  const name = homeDisplayRoute
    ? homeDisplayRoute.name
    : shownPlanName
      ? shownPlanName
      : connectedHere
        ? pendingConnected?.route
          ? routeName(pendingConnected.route)
          : (connectedLabel ?? copy.modelPicker)
        : managed || pendingModel
          ? managedName(managedCurrent)
          : (connectedName ?? copy.modelPicker)

  // Never name a saved level the model on the chip does not advertise.
  const namedEffort = chosenEffort && efforts.includes(chosenEffort) ? chosenEffort : undefined

  // As T3's trigger: a level other than the model's default follows its name, on the chip and the
  // card's Model row, from the same choice the thinking column shows (whichever list is open).
  const answeringChoice = planEffortChoice ?? managedEffortChoice ?? localEffortChoice ?? homeEffortChoice

  const answeringEffort =
    answeringChoice?.selected && answeringChoice.selected !== answeringChoice.defaultLevel
      ? words.efforts[answeringChoice.selected]
      : undefined

  const label =
    connectedHere && namedEffort && namedEffort !== MATRIX_DEFAULT_EFFORT
      ? `${name} · ${words.efforts[namedEffort]}`
      : answeringEffort && !connectedHere
        ? `${name} · ${answeringEffort}`
        : name

  const displayName =
    homeDisplayRoute?.name ??
    shownPlanName ??
    (localMode && !pendingModel ? (displayRoute?.name ?? connectedName) : managedName(managedCurrent))

  const displaySubtitle = localMode
    ? displayRoute
      ? routeSubtitle(displayRoute, true)
      : undefined
    : managed && cloud
      ? words.cloud
      : undefined

  const changeOpen = (next: boolean) => {
    setOpenState(next)
    onOpenChange?.(next)
    shown.current = next

    if (next) {
      setProblem(undefined)
      setEffortNotice(undefined)
      setRetryPick(null)
      loadCatalog()

      if (cloudSubscriptions) {
        void loadAccountSubscriptions()
        void loadTraining().catch(() => undefined)
      } else {
        void loadSubscriptions()
      }
    } else {
      catalogRead.current += 1
      subscriptionRead.current += 1
      setCatalog({ status: 'idle' })
      setSubscriptions({ status: 'idle' })
      setAccountSubscriptions(null)

      if (freeSignIn) {
        void subscriptionsService?.cancelAtumFree?.()
        setFreeSignIn(null)
      }

      trainingRead.current += 1
      setTraining(null)
      setConfirming(null)
      setFilterTouched(false)
      setProblem(undefined)
      setEffortNotice(undefined)
      // Picks in flight or saved but not yet synced stay held (each clears itself once what runs
      // names it, or after its timeout): dropping them here painted the previous model until the
      // re-read came back.
      setRetryPick(null)
      setQuery('')
      setFilter({ favoritesOnly: false, source: initialSource })
    }
  }

  const loadCatalog = (): Promise<MatrixModelCatalog | undefined> => {
    const listCatalog = window.atumMatrix.modelCatalog

    if (!listCatalog || !legacyListable) {
      return Promise.resolve(undefined)
    }

    const token = ++catalogRead.current
    const roomAtRequest = room.id

    // A list already on screen stays while it is read again, so a pick never blanks the card.
    if (shown.current) {
      setCatalog(previous => (previous.status === 'ready' ? previous : { status: 'loading' }))
    }

    return listCatalog(room.id).then(
      value => {
        if (shown.current && catalogRead.current === token && roomAtRequest === currentRoom.current) {
          setCatalog({ status: 'ready', value })
        }

        return value
      },
      (error: unknown) => {
        if (shown.current && catalogRead.current === token && roomAtRequest === currentRoom.current) {
          setCatalog({
            status: matrixConnectedModelProblem(error) === 'unavailable' ? 'unavailable' : 'failed'
          })
        }

        return undefined
      }
    )
  }

  const loadSubscriptions = (): Promise<MatrixSubscriptionCatalog | undefined> => {
    const catalogOfSubscriptions = subscriptionsService?.catalog

    if (!catalogOfSubscriptions || !subscriptionListable) {
      return Promise.resolve(undefined)
    }

    const token = ++subscriptionRead.current
    const roomAtRequest = room.id

    if (shown.current) {
      setSubscriptions(previous => (previous.status === 'ready' ? previous : { status: 'loading' }))
    }

    return catalogOfSubscriptions(room.id).then(
      value => {
        if (shown.current && subscriptionRead.current === token && roomAtRequest === currentRoom.current) {
          setSubscriptions({ status: 'ready', value })
        }

        return value
      },
      () => {
        if (shown.current && subscriptionRead.current === token && roomAtRequest === currentRoom.current) {
          setSubscriptions({ status: 'failed' })
        }

        return undefined
      }
    )
  }

  const loadAccountSubscriptions = (): Promise<MatrixSubscriptionsStatus | undefined> => {
    const readSubscriptions = subscriptionsService?.status

    if (!readSubscriptions || !cloudSubscriptions) {
      return Promise.resolve(undefined)
    }

    const token = ++subscriptionRead.current
    const roomAtRequest = room.id

    return readSubscriptions().then(
      value => {
        if (shown.current && subscriptionRead.current === token && roomAtRequest === currentRoom.current) {
          setAccountSubscriptions(value)
        }

        return value
      },
      () => {
        if (shown.current && subscriptionRead.current === token && roomAtRequest === currentRoom.current) {
          setAccountSubscriptions(null)
        }

        return undefined
      }
    )
  }

  /** The confirmation state, read once per open card; a failed read never counts as confirmed. */
  const loadTraining = (): Promise<MatrixChatGptTrainingStatus> => {
    const read = subscriptionsService?.chatGptTraining

    if (!read) {
      return Promise.reject(new Error('matrix_chatgpt_training_unavailable'))
    }

    const token = ++trainingRead.current
    const roomAtRequest = room.id

    return read().then(value => {
      if (shown.current && trainingRead.current === token && roomAtRequest === currentRoom.current) {
        setTraining(value)
      }

      return value
    })
  }

  const rememberRecent = (routeId: string) => {
    setPreferences(previous => {
      const next = matrixModelRecentAdd(previous, routeId)
      savePreferences(scope, next)

      return next
    })
  }

  const toggleFavorite = (routeId: string) => {
    setPreferences(previous => {
      const next = matrixModelFavoriteToggle(previous, routeId)
      savePreferences(scope, next)

      return next
    })
  }

  const beginSelection = () => {
    const generation = ++selection.current
    const roomId = room.id
    const scopeAtStart = currentScope.current

    // Closing the card does not retire the pick (owner 2026-11-27: closing flashed the old model):
    // the chip keeps naming it until its write settles. A newer pick, another room or scope does.
    return {
      current: () => generation === selection.current && roomId === currentRoom.current && scopeAtStart === currentScope.current
    }
  }

  const save = (
    change: { model?: ManagedPick; effort?: MatrixEffort },
    undo: () => void,
    done: () => void,
    current: () => boolean,
    refused?: () => void,
    failed: () => void = fail,
    /** Store-level effect of an accepted write; runs even when this picker has moved on. */
    accepted?: () => void,
    /** Store-level effect of a refused or failed write; runs even when this picker has moved on. */
    rejected?: () => void
  ) => {
    void window.atumMatrix
      .command({ kind: 'setModel', roomId: room.id, ...change })
      .then(result => {
        const refusedByServer = (result as { status?: unknown } | null)?.status === 'refused'

        if (refusedByServer) {
          rejected?.()
        } else {
          accepted?.()
        }

        if (!current()) {
          return
        }

        // A cloud choice the server refused (ineligible alias, policy changed): the row goes
        // back to what runs, said by the row itself, never as the chat's failure line.
        if (refusedByServer) {
          undo()
          refused?.()

          return
        }

        done()
      })
      .catch(() => {
        rejected?.()

        if (!current()) {
          return
        }

        undo()
        failed()
      })
  }

  const chooseModel = (model: ManagedPick, routeId = matrixModelRouteId('atum', model), refused?: () => void) => {
    // A no-op only when this Atum model is the SAVED choice: under a plan choice the 1.1 alias is
    // not saved, so the click writes (and the write replaces the plan choice).
    if (
      (model === managedCurrent && !savedCloudPlan && !relayCurrent && !pendingCloudSubscription && !answersWithConnection) ||
      switching ||
      pendingEffort
    ) {
      return
    }

    // An assistant answering with its own connection on this Mac goes back to Atum's AI first, then
    // takes the clicked line-up model: one click. Only the default assistant can be switched from
    // here (main's useAtumModel); for another the write is refused and the card says so in place.
    const backToAtumFirst = answersWithConnection && onBackToAtum ? window.atumMatrix.useAtumModel : undefined
    const refusedHere = answersWithConnection && !backToAtumFirst ? () => setProblem('unavailable') : undefined

    const context = beginSelection()
    setRetryPick(null)
    setPendingModel({ value: model, saved: false })

    // Switching back to Atum's AI changes this assistant's projection, which retires the card's
    // selection generation on purpose. The model the person clicked still belongs to the same
    // room and account scope, so the second write is kept by those, not by the generation.
    const roomAtRequest = room.id
    const scopeAtRequest = scope
    const sameHost = () => currentRoom.current === roomAtRequest && currentScope.current === scopeAtRequest
    const current = backToAtumFirst ? sameHost : context.current

    const write = () => {
      const planWrite = planClearWrite(cloud && !macAnswers)

      save(
        { model },
        () => setPendingModel(null),
        () => {
          setPendingModel({ value: model, saved: true })
          rememberRecent(routeId)
        },
        current,
        refused,
        refusedHere,
        planWrite ? () => acknowledgeAgentPlanCleared(planWrite) : undefined,
        planWrite ? () => failAgentPlansWrite(planWrite) : undefined
      )
    }

    if (!backToAtumFirst) {
      write()

      return
    }

    void backToAtumFirst().then(
      result => {
        if (!sameHost()) {
          return
        }

        if (result.state === 'ready') {
          // The switch may have cleared the in-flight pick with the projection: hold it again.
          setPendingModel({ value: model, saved: false })
          write()

          return
        }

        setPendingModel(null)
        fail()
      },
      () => {
        if (sameHost()) {
          setPendingModel(null)
          fail()
        }
      }
    )
  }

  const chooseEffort = (value: string | MatrixEffort) => {
    const next = parseMatrixEffort(value)

    // A level saved but not yet back from sync may be changed again; one still saving may not.
    if (!next || next === chosenEffort || switching || effortSaving) {
      return
    }

    const context = beginSelection()
    setPendingEffort({ value: next, saved: false })
    save(
      { effort: next },
      () => setPendingEffort(null),
      () => setPendingEffort({ value: next, saved: true }),
      context.current
    )
  }

  const reconcileEffort = async (route: MatrixModelRoute, current: () => boolean) => {
    if (!current()) {
      return
    }

    const reconciliation = matrixModelEffortReconciliation(route.efforts, currentEffort.current)

    if (reconciliation.supported || !reconciliation.suggested) {
      return
    }

    const effort = reconciliation.suggested

    if (!current()) {
      return
    }

    setPendingEffort({ value: effort, saved: false })

    try {
      await window.atumMatrix.command({ kind: 'setModel', roomId: room.id, effort })

      if (!current()) {
        return
      }

      setPendingEffort({ value: effort, saved: true })
      setEffortNotice({ kind: 'reconciled', level: effort })
    } catch {
      if (!current()) {
        return
      }

      setPendingEffort(null)
      setEffortNotice({ kind: 'failed' })
    }
  }

  const pickBusy = switching || Boolean(pendingEffort) || pendingPlanEffort?.saved === false

  const chooseRoute = (picked: PickerRoute) => {
    if (picked.disabled || isCurrent(picked.route) || pickBusy) {
      return
    }

    // A hand pick is this assistant's own: the first-run automatic pick never changes it afterwards.
    noteManualModelPick(agentPrincipal)

    if (picked.route.provider === 'atum-free') {
      if (free?.state === 'connected') {
        writeCloudSubscription(picked)
      } else {
        setFreeError(false)
        setFreeSignIn(picked)
      }

      return
    }

    if (picked.relayPlan) {
      writeRelaySelection(picked)

      return
    }

    // A cloud agent's OpenCode Go pick is the owner's per-destination choice
    // (`atum.model-choice/1.4`), not a Mac profile switch and not the managed 1.1 offer.
    if (cloud && !macAnswers && (picked.route.provider === 'opencode-go' || picked.route.provider === 'openai-codex')) {
      // ChatGPT for an account whose assistants touch Google asks once, inside this card; until
      // the person confirms, nothing is written and the saved model stays as it is.
      if (picked.route.provider === 'openai-codex' && subscriptionsService?.chatGptTraining) {
        const decide = (status: MatrixChatGptTrainingStatus) => {
          if (status.required && !status.current) {
            setRetryPick(null)
            setConfirming({ picked, training: status })
          } else {
            writeCloudSubscription(picked)
          }
        }

        if (training) {
          decide(training)

          return
        }

        const context = beginSelection()

        loadTraining().then(
          status => {
            if (context.current()) {
              decide(status)
            }
          },
          () => {
            if (context.current()) {
              setRetryPick(picked)
            }
          }
        )

        return
      }

      writeCloudSubscription(picked)

      return
    }

    chooseLocalRoute(picked)
  }

  /** Relay R1: the selection write (`work_selection_set`), held as a pick until the relay's view names it. */
  const writeRelaySelection = (picked: PickerRoute) => {
    const target = relays.find(each => each.view.plan === picked.relayPlan)

    if (!target) {
      return
    }

    const context = beginSelection()
    setProblem(undefined)
    setEffortNotice(undefined)
    setRetryPick(null)
    setConsentAsk(null)
    setPendingCloudSubscription({ route: picked.route, saved: false })

    setPendingPlanEffort(null)
    void target.select(picked.route.model).then(
      result => {
        if (!context.current()) {
          return
        }

        // Not saved yet: ask for the allow, then save it (never treated as persisted before that).
        if (result?.needsConsent && result.pendingSelection && picked.relayPlan) {
          setPendingCloudSubscription(null)
          setConsentAsk({
            roomId: room.id,
            plan: picked.relayPlan,
            model: picked.route.name,
            problem: result.consentProblem ?? 'unavailable',
            pending: result.pendingSelection,
            routeId: picked.route.id
          })

          return
        }

        if (result?.status !== 'saved') {
          setPendingCloudSubscription(null)
          setRetryPick(picked)

          return
        }

        setPendingCloudSubscription({ route: picked.route, saved: true })
        rememberRecent(picked.route.id)

        if (result.needsConsent && picked.relayPlan) {
          setConsentAsk({
            roomId: room.id,
            plan: picked.relayPlan,
            model: picked.route.name,
            problem: result.consentProblem ?? 'unavailable'
          })
        }
      },
      () => {
        if (!context.current()) {
          return
        }

        setPendingCloudSubscription(null)
        setRetryPick(picked)
      }
    )
  }

  /** The cloud plan write itself (`atum.model-choice/1.4`), once nothing else is asked. */
  const writeCloudSubscription = (picked: PickerRoute) => {
    const write = window.atumMatrix.modelDestinations?.writeSubscription

    if (!write || !agentPrincipal) {
      setRetryPick(picked)

      return
    }

    const effort =
      picked.defaultEffort && picked.route.efforts.includes(picked.defaultEffort)
        ? picked.defaultEffort
        : (picked.route.efforts[0] ?? 'medium')

    const context = beginSelection()
    setProblem(undefined)
    setEffortNotice(undefined)
    setRetryPick(null)
    setPendingCloudSubscription({ route: picked.route, saved: false })

    void write(
      agentPrincipal,
      picked.route.provider === 'atum-free' ? 'openrouter_free'
        : picked.route.provider === 'openai-codex' ? 'chatgpt_plan' : 'opencode_go',
      picked.route.model,
      effort
    ).then(
      result => {
        if (!context.current()) {
          return
        }

        if (result?.status !== 'saved') {
          setPendingCloudSubscription(null)
          setRetryPick(picked)

          return
        }

        setPendingCloudSubscription({ route: picked.route, saved: true })
        rememberRecent(picked.route.id)
      },
      () => {
        if (!context.current()) {
          return
        }

        setPendingCloudSubscription(null)
        setRetryPick(picked)
      }
    )
  }

  const connectFree = async (picked: PickerRoute) => {
    const context = beginSelection()
    setFreeConnecting(true)
    setFreeError(false)

    try {
      const connected = await subscriptionsService?.connectAtumFree?.()

      if (context.current() && shown.current) {
        if (connected) {
          setFreeSignIn(null)
          void loadAccountSubscriptions()
          writeCloudSubscription(picked)
        } else {
          setFreeError(true)
        }
      }
    } catch {
      if (context.current()) {
        setFreeError(true)
      }
    } finally {
      setFreeConnecting(false)
    }
  }

  /** A new thinking level for the cloud plan model that answers now: the same plan write, same model. */
  const chooseCloudPlanEffort = (plan: PickerRoute, level: WorkRelayEffort) => {
    if (plan.relayPlan) {
      chooseRelayEffort(plan, level)

      return
    }

    const write = window.atumMatrix.modelDestinations?.writeSubscription
    const effort = parseMatrixEffort(level)

    if (!write || !effort || !agentPrincipal || switching || pendingPlanEffort?.saved === false) {
      return
    }

    const context = beginSelection()
    setPendingPlanEffort({ value: level, saved: false })

    void write(
      agentPrincipal,
      plan.route.provider === 'openai-codex' ? 'chatgpt_plan' : 'opencode_go',
      plan.route.model,
      effort
    ).then(
      result => {
        if (!context.current()) {
          return
        }

        if (result?.status !== 'saved') {
          setPendingPlanEffort(null)
          fail()

          return
        }

        setPendingPlanEffort({ value: level, saved: true })
      },
      () => {
        if (context.current()) {
          setPendingPlanEffort(null)
          fail()
        }
      }
    )
  }

  /**
   * The picker's one-click allow. With a pending (unsaved) selection: allow, check the receipt covers the plan, and save the
   * selection (`completePendingRelaySelection`), then every picker for this agent shows it. Without one, the pick was already
   * saved and only the allow is left. `resume` turns just this plan back on and keeps the account's routines setting.
   */
  const allowRelayConsent = async (ask: NonNullable<typeof consentAsk>, resume: boolean) => {
    if (ask.pending) {
      const { selection } = await completePendingRelaySelection(ask.pending, { resumePlan: resume })

      acknowledgeAgentPlanSelectionForAgent(ask.pending.principal, selection)

      if (ask.routeId) {
        rememberRecent(ask.routeId)
      }

      return
    }

    const record = $workAccountConsent.get().record
    const receipt = await grantWorkAccountConsent(
      resume
        ? { alsoWhenScheduled: record?.state === 'on' ? record.alsoWhenScheduled : true, resumePlan: ask.plan }
        : { alsoWhenScheduled: true }
    )

    if (!workConsentReceiptSatisfies(receipt, { plan: ask.plan })) {
      throw new Error('work_consent_not_confirmed')
    }
  }

  /** A Mac plan's new level: the same selection write with the same model and the level beside it. */
  const chooseRelayEffort = (plan: PickerRoute, level?: WorkRelayEffort) => {
    const target = relays.find(each => each.view.plan === plan.relayPlan)

    if (!target || !plan.route.ready || (level && !plan.relayEfforts?.includes(level)) || switching || pendingPlanEffort?.saved === false) {
      return
    }

    const context = beginSelection()
    setPendingPlanEffort({ value: level ?? null, saved: false })
    setConsentAsk(null)

    void target.select(plan.route.model, level).then(
      result => {
        if (!context.current()) {
          return
        }

        // A level change runs into the same allow: ask for it here, then save model and level together.
        if (result?.needsConsent && plan.relayPlan) {
          setConsentAsk({
            roomId: room.id,
            plan: plan.relayPlan,
            model: plan.route.name,
            problem: result.consentProblem ?? 'unavailable',
            ...(result.pendingSelection ? { pending: result.pendingSelection } : {})
          })

          if (result.pendingSelection) {
            setPendingPlanEffort(null)

            return
          }
        }

        if (result?.status !== 'saved') {
          setPendingPlanEffort(null)
          fail()

          return
        }

        setPendingPlanEffort({ value: level ?? null, saved: true })
      },
      () => {
        if (context.current()) {
          setPendingPlanEffort(null)
          fail()
        }
      }
    )
  }

  /**
   * A new thinking level for the placed home's current model: the same model with the new level,
   * through the owner-authoritative placement path. Main refuses a level the home's catalog does
   * not advertise for that model, and the pending pick clears when the projection carries it.
   */
  const chooseHomeEffort = (value: WorkRelayEffort) => {
    const level = parseMatrixEffort(value)
    if (!level) {return}

    if (
      !homeMode ||
      !homeBridge ||
      !agentPrincipal ||
      !currentHomeOption ||
      switching ||
      effortSaving ||
      pendingPlanEffort?.saved === false
    ) {
      return
    }

    const advertised = currentHomeOption.efforts.filter(
      (each): each is MatrixEffort => each === 'low' || each === 'medium' || each === 'high'
    )

    if (!advertised.includes(level) || currentHomeOption.effort === level) {
      return
    }

    const context = beginSelection()
    const nextOption = { ...currentHomeOption, effort: level }
    setPendingHome({ option: nextOption, route: homeRouteFor(nextOption), saved: false })

    void homeBridge.model(agentPrincipal, nextOption).then(
      result => {
        if (!context.current()) {
          return
        }

        if (result.status !== 'saved') {
          setPendingHome(null)
          fail()

          return
        }

        setPendingHome({ option: nextOption, route: homeRouteFor(nextOption), saved: true })
      },
      () => {
        if (context.current()) {
          setPendingHome(null)
          fail()
        }
      }
    )
  }

  const chooseLocalRoute = (picked: PickerRoute) => {
    const homeOption = homeOptionByRoute.get(picked.route.id)

    if (homeMode && homeOption && homeBridge && agentPrincipal) {
      const context = beginSelection()
      setProblem(undefined)
      setEffortNotice(undefined)
      setRetryPick(null)
      setPendingHome({ option: homeOption, route: picked.route, saved: false })
      const planWrite = planClearWrite(Boolean(cloudSubscriptions))

      void homeBridge.model(agentPrincipal, homeOption).then(
        result => {
          // The store hears an accepted (or refused) write even when this card has moved on.
          if (planWrite) {
            if (result.status === 'saved') {acknowledgeAgentPlanCleared(planWrite)} else {failAgentPlansWrite(planWrite)}
          }

          if (!context.current()) {
            return
          }

          if (result.status !== 'saved') {
            setPendingHome(null)
            setRetryPick(picked)

            return
          }

          setPendingHome({ option: homeOption, route: picked.route, saved: true })
          rememberRecent(picked.route.id)
        },
        () => {
          if (planWrite) {failAgentPlansWrite(planWrite)}

          if (!context.current()) {
            return
          }

          setPendingHome(null)
          setRetryPick(picked)
        }
      )

      return
    }

    // Atum's own rows keep the existing per-conversation/per-cloud write; a connected row is
    // the agent's own profile on this Mac and goes through native main's validated switch.
    if (picked.route.provider === 'atum') {
      const model = picked.route.model as MatrixModelId
      chooseModel(model, picked.route.id, () => setRetryPick(picked))

      return
    }

    // A cloud agent's OpenRouter shelf pick is the same cloud write as Atum's line-up; main
    // refuses one for an agent that does not answer in the cloud.
    if (picked.route.provider === MATRIX_SHELF_PROVIDER.id) {
      const model = parseMatrixShelfModel(picked.route.model)

      if (model && cloud && !macAnswers) {
        chooseModel(model, picked.route.id, () => setRetryPick(picked))
      }

      return
    }

    const select = window.atumMatrix.selectModelRoute
    const subscriptionPick = parseMatrixSubscriptionProvider(picked.route.provider) !== undefined

    if (!select || (!connected && !subscriptionPick)) {
      return
    }

    const context = beginSelection()
    setProblem(undefined)
    setEffortNotice(undefined)
    setRetryPick(null)
    setPendingConnected({ route: picked.route, saved: false })

    void select(room.id, picked.route.id, picked.route.target).then(
      async result => {
        if (!context.current()) {
          return
        }

        if (result.status === 'cancelled') {
          setPendingConnected(null)
          void loadCatalog()

          return
        }

        setPendingConnected({ route: picked.route, saved: true })
        const next = await loadCatalog()

        if (!context.current()) {
          return
        }

        const settled =
          next?.routes.find(route => route.id === result.current) ??
          (result.current ? next?.routes.find(route => route.id === result.current) : undefined) ??
          picked.route

        rememberRecent(picked.route.id)
        await reconcileEffort(settled, context.current)
      },
      (error: unknown) => {
        if (!context.current()) {
          return
        }

        setPendingConnected(null)
        setProblem(matrixConnectedModelProblem(error))
        void loadCatalog()
      }
    )
  }

  // A new room or account/device scope is a new picker lifetime: nothing about the old host
  // leaks. Live answer-source and home projections are deliberately excluded; those arrive
  // asynchronously while the same card/composer interaction is open.
  useEffect(() => {
    selection.current += 1
    setOpenState(false)
    shown.current = false
    catalogRead.current += 1
    subscriptionRead.current += 1
    setCatalog({ status: 'idle' })
    setSubscriptions({ status: 'idle' })
    setAccountSubscriptions(null)
    trainingRead.current += 1
    setTraining(null)
    setConfirming(null)
    setFilterTouched(false)
    setProblem(undefined)
    setEffortNotice(undefined)
    setPendingConnected(null)
    setFreeSignIn(null)
    setPendingCloudSubscription(null)
    setPendingHome(null)
    setPendingModel(null)
    setPendingEffort(null)
    setPendingPlanEffort(null)
    setRetryPick(null)
    setQuery('')
    setFilter({ favoritesOnly: false, source: initialSourceRef.current })
  }, [room.id, scope, setPendingEffort, setPendingModel, setPendingPlanEffort])

  // Reconcile a refreshed projection in place. Changing provider/home can change which rows are
  // valid, but it is still the same host and must not dismiss the shared picker.
  useEffect(() => {
    selection.current += 1
    setPreferences(readPreferences(scope))

    // The account's subscriptions are the same account's after a pick: keep them (the ChatGPT
    // rail and its models must not vanish once a ChatGPT model is chosen) and re-read them while
    // the card is open, so a refreshed relay or connection shows up in place.
    if (shown.current) {
      if (cloudSubscriptions) {
        void loadAccountSubscriptions()
      } else {
        void loadSubscriptions()
      }
    }

    setFilterTouched(false)
    setPendingConnected(null)
    setFreeSignIn(null)
    setPendingCloudSubscription(null)
    setPendingHome(null)
    setPendingModel(null)
    setPendingEffort(null)
    setPendingPlanEffort(null)
    setRetryPick(null)
    setQuery('')
    setFilter({ favoritesOnly: false, source: initialSource })
  }, [initialSource, macAnswers, scope, setPendingEffort, setPendingModel, setPendingPlanEffort])

  useEffect(
    () => () => {
      selection.current += 1
      shown.current = false
    },
    []
  )

  // A pick can change what this card lists while it is open (a plan model makes this Mac's own
  // connections the catalog): read that catalog then, instead of a spinner until the card reopens.
  useEffect(() => {
    if (open && legacyListable && catalog.status === 'idle') {
      void loadCatalog()
    }
    // loadCatalog is recreated every render; the three facts above are what this read depends on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, legacyListable, catalog.status])

  useEffect(() => {
    if (!pendingConnected?.saved) {
      return
    }

    if (connected && matrixRouteIdOfChoice(connected) === pendingConnected.route.id) {
      setPendingConnected(null)

      return
    }

    const timer = setTimeout(() => setPendingConnected(null), 5000)

    return () => clearTimeout(timer)
  }, [pendingConnected, connected])

  useEffect(() => {
    if (!pendingCloudSubscription?.saved) {
      return
    }

    if (
      (cloudSubscription?.model === pendingCloudSubscription.route.model && !cloudSubscriptionRevoked) ||
      (selectedRelay && pendingCloudSubscription.route.provider === WORK_RELAY_PROVIDER[selectedRelay.view.plan].picker && selectedRelay.view.currentModel === pendingCloudSubscription.route.model)
    ) {
      setPendingCloudSubscription(null)

      return
    }

    const timer = setTimeout(() => setPendingCloudSubscription(null), 5000)

    return () => clearTimeout(timer)
  }, [cloudSubscription, cloudSubscriptionRevoked, pendingCloudSubscription, selectedRelay])

  useEffect(() => {
    if (!pendingHome?.saved) {
      return
    }

    if (sameHomeModel(home?.placement?.currentModel, pendingHome.option)) {
      setPendingHome(null)

      return
    }

    const timer = setTimeout(() => setPendingHome(null), 5000)

    return () => clearTimeout(timer)
  }, [home?.placement?.currentModel, pendingHome])

  // The model that answers is on screen when the card opens, however long the list is.
  useEffect(() => {
    if (open && settled) {
      content.current?.querySelector('[role="option"][aria-selected="true"]')?.scrollIntoView?.({ block: 'nearest' })
    }
  }, [open, settled])

  const openSubscriptions = () => {
    changeOpen(false)
    onSubscriptions?.()
  }

  const disconnectedForView =
    filter.source === undefined ? disconnectedAccounts : disconnectedAccounts.filter(each => each.id === filter.source)

  const disconnectedNames = disconnectedForView.map(accountLabel).join(', ')
  // A connection that lapsed is a note under the list, with the way to fix it; searching hides it.
  const signInNote = Boolean(onSubscriptions) && disconnectedForView.length > 0 && !query.trim() && !filter.favoritesOnly

  const emptyState = (() => {
    if (query.trim()) {
      return <p className={PICKER_NOTE}>{words.noMatches}</p>
    }

    if (filter.favoritesOnly) {
      return <p className={PICKER_NOTE}>{words.favoritesEmpty}</p>
    }

    if (signInNote) {
      return null
    }

    if (disconnectedForView.length) {
      return <p className={PICKER_NOTE}>{words.needsSignIn(disconnectedNames)}</p>
    }

    return <p className={PICKER_NOTE}>{words.noModels}</p>
  })()

  // This Mac's models are read natively: say so while they load, and why when they do not.
  const catalogState = (() => {
    if (!legacyListable) {
      return null
    }

    if (catalog.status === 'loading' || catalog.status === 'idle') {
      return (
        <div className="flex items-center gap-2 px-2 py-3 text-xs text-(--atum-ink-muted)" role="status">
          <Spinner aria-hidden className="size-3.5 animate-spin" />
          {words.modelsLoading}
        </div>
      )
    }

    if (catalog.status === 'failed' || catalog.status === 'unavailable') {
      return (
        <div className="grid gap-1 px-1 py-1">
          <p className={PICKER_NOTE} role="alert">
            {catalog.status === 'unavailable' ? words.modelsUnavailable : words.modelsFailed}
          </p>
          <div className="flex flex-wrap items-center gap-1">
            <Button onClick={() => void loadCatalog()} size="sm" type="button" variant="ghost">
              <Refresh aria-hidden className="size-3.5" />
              {words.modelsRetry}
            </Button>
          </div>
        </div>
      )
    }

    return null
  })()

  const choosesModel = managed || homeMode
  const backToAtum = !managed && onBackToAtum
  const named = choosesModel || Boolean(connected) || Boolean(displayRoute) || Boolean(homeDisplayRoute)
  const targetName = readyCatalog?.agentName ?? words.thisAssistant

  // The chip's name and full durable SWR face once this cloud agent's real model is known, kept for 0 ms cold paint.
  const shownChipLabel = useRef<string | undefined>(undefined)
  const shownChipFace = useRef<Omit<AgentModelFaceSnapshot, 'confirmedAt'> | undefined>(undefined)

  useEffect(() => {
    keepAgentModelLabel(agentPrincipal, shownChipLabel.current)
    keepAgentModelFace(agentPrincipal, shownChipFace.current)
  })

  if (!choosesModel && !listable && !efforts.length && !onAdvanced && !onSubscriptions && !backToAtum) {
    shownChipLabel.current = undefined
    shownChipFace.current = undefined

    return null
  }

  // Connect is always the rail's final item when the account destination is available. It never
  // falls back to the assistant-scoped native Hermes page.
  const showConnections = Boolean(onSubscriptions || subscriptionsService?.startChatGpt)
  const catalogReady = homeMode || !legacyListable || catalog.status === 'ready'

  // The rail's Connect: choose a service and sign in right here (ChatGPT, OpenCode Go, and any
  // service added later). An older main without the bridge opens Settings instead.
  const openConnections = () => {
    const providers = (cloudSubscriptions ? accountSubscriptions : subscriptionValue)?.providers

    changeOpen(false)

    if (subscriptionsService?.startChatGpt) {
      setConnecting({ ...(providers ? { providers } : {}) })
    } else {
      onSubscriptions?.()
    }
  }


  // Only hold on `!workPlansReady` when this agent's selection actually depends on this Mac
  // (or on true first-ever cold launch with no durable cached face, bounded to WORK_PLANS_GRACE_MS = 4 s).
  const needsThisMacWork =
    agentPlans === undefined
      ? !hasDurableFace
      : Boolean(
          agentPlans?.selection &&
            (!agentPlans.selection.deviceServiceId ||
              agentPlans.machines?.[agentPlans.selection.plan]?.some(
                machine => machine.id === agentPlans.selection?.deviceServiceId && machine.thisMac
              ))
        )

  const coldPlansFailed = Boolean(
    readAgentPlans &&
      !hasDurableFace &&
      ((agentPlans === undefined && coldPlansTimedOut) ||
        (agentPlans == null && agentPlansEntry?.status === 'error'))
  )

  // Until this Mac's Work has finished its first relay publication attempt and a plan read begun after it has landed, an
  // unavailable plan is not known yet: it is held in the neutral face (the cached face or the pulse), never shown as an
  // error (owner P0 2026-12-10). A cached snapshot is held the same way until a live read replaces it. Bounded by
  // WORK_PLAN_AVAILABILITY_WAIT_MS. A selection pinned to another Mac does not wait on this Mac, and a limit or a
  // fallback is a reported fact: neither is held.
  const selectedPin = selectedRelay ? relayPin(selectedRelay.view.plan) : undefined

  // Pinned to another Mac only when this Mac's own id is known and differs; with it unknown, the hold stays.
  const pinnedElsewhere = Boolean(selectedPin && work?.deviceServiceId && selectedPin !== work.deviceServiceId)

  const relayGreyedPending =
    Boolean(readAgentPlans) && selectedRelay?.view.chip?.kind === 'greyed' && !pinnedElsewhere &&
    (!workPlanAvailabilitySettled || !agentPlansReadAfterAvailability(agentPlansEntry))

  // The first plan read is still out while Work starts: the chip stays neutral (its card keeps the Retry).
  const chipColdFailed = coldPlansFailed && !(agentPlans === undefined && !workPlanAvailabilitySettled)

  const swrReconciling = Boolean(
    hasDurableFace &&
      !pendingCloudSubscription &&
      !pendingModel &&
      !pendingHome &&
      Boolean(readAgentPlans) &&
      (agentPlans === undefined ||
        agentPlansEntry?.hydratedFromCache ||
        (agentPlans == null && agentPlansEntry?.status === 'error') ||
        (!workPlansReady && needsThisMacWork) ||
        relayGreyedPending)
  )

  const chipUnknown =
    Boolean(readAgentPlans) &&
    !pendingCloudSubscription &&
    !pendingModel &&
    !pendingHome &&
    !hasDurableFace &&
    !chipColdFailed &&
    ((!workPlansReady && needsThisMacWork) || agentPlans === undefined || relayGreyedPending)

  const plansReadProblem = Boolean(
    readAgentPlans &&
      (coldPlansFailed ||
        (agentPlansEntry &&
          (agentPlansEntry.status === 'error' ||
            (agentPlansEntry.status === 'stale_cached' && Boolean(agentPlansEntry.errorCode)))))
  )

  // The saved plan cannot answer now: the chip carries one danger glyph and says why. The account
  // read (while the card is open) is fresher than the snapshot; both go through the adapter.
  // Only while the chip names that plan: a home whose current model is another one answers.
  const chipPlan: MatrixPlanAvailability | undefined =
    cloud && savedCloudPlan && !pendingCloudSubscription && !homeDisplayRoute
      ? matrixCurrentPlanAvailability({
          choice: cloudChoice,
          account: cloudSubscriptions ? accountSubscriptions?.providers : null
        })
      : undefined

  // A lapsed key's chip already reads "Reconnect …", so its name does not say it twice.
  const chipDown = chipPlan?.available === false ? chipPlan.reason : undefined

  // The plan the chip names now, whichever projection names it (a saved cloud plan, or the
  // current home's subscription route). A pick in flight names nothing yet.
  const chipPlanProvider = pendingCloudSubscription || pendingHome
    ? undefined
    : homeDisplayRoute
      ? parseMatrixSubscriptionProvider(homeDisplayRoute.provider)
      : savedCloudPlan && savedCloudPlan.source !== 'openrouter_free'
        ? matrixCloudPlanProvider(savedCloudPlan.source)
        : undefined

  // The latest reply came from a fallback while the chip still names that plan: the same glyph,
  // and the tip says why in one line. A later reply from the plan clears it. Never a cost.
  const fellBack =
    !chipDown &&
    lastFallback &&
    chipPlanProvider === (lastFallback.plan === 'opencode_go' ? 'opencode-go' : WORK_RELAY_PROVIDER[workRelayNoticePlan(lastFallback.plan)!].picker)
      ? lastFallback
      : undefined

  // Relay R1: the selected plan's own warning (greyed, at its limit, or the last turn fell back). Never for a held run.
  const relayChip =
    !chipUnknown && !relayGreyedPending && relayCurrent && !pendingCloudSubscription && selectedRelay?.view.chip
      ? workRelayChipText(selectedRelay.view.chip, {
          words: relayWords,
          plan: relayPlanName,
          model: workRelayServedByName(),
          now: Date.now(),
          locale
        })
      : undefined

  const chipWarning = chipUnknown ? undefined : chipColdFailed ? words.modelsUnavailable : relayChip ??
    (chipDown && savedCloudPlan
      ? words.planUnavailable[chipDown](
          savedCloudPlan.source === 'openrouter_free' ? 'Atum Free'
            : matrixSubscriptionProviderLabel(savedCloudPlan.source === 'chatgpt_plan' ? 'openai-codex' : 'opencode-go')
        )
      : fellBack && chipPlanProvider
        ? words.fallbackWhy[MATRIX_FALLBACK_WHY[fellBack.reason]](matrixSubscriptionProviderLabel(chipPlanProvider))
        : undefined)

  const atumChipModel = parseMatrixModel(cloud ? cloudCurrent : managedCurrent)
  const atumChipName = atumChipModel ? knownAtumName(atumChipModel) : undefined

  const knownChipLabel =
    !connectedHere && !shownPlanName && (!homeDisplayRoute || homeDisplayRoute.provider === 'atum')
      ? atumChipName
        ? answeringEffort
          ? `${atumChipName} · ${answeringEffort}`
          : atumChipName
        : label
      : label

  // Until this cloud agent's real model is known (its offer, or its Mac plan selection, is still
  // being read), the chip names the model it last showed, or a loading word: never the everyday
  // model as a guess that then switches (owner 2026-11-28). A placement or destination row that
  // arrives first does not end the wait: its Atum label is a fallback, not the selection. A pick
  // in flight names itself.
  const choiceLoading = Boolean(!switching && choiceReadsPending)
  // The reads settled without an offer: the Atum name on the chip would be the everyday model's
  // guess, so it keeps the last confirmed name, else the neutral word. A plan or connection that
  // is known still names itself.
  const atumNamed = !connectedHere && !shownPlanName && (!homeDisplayRoute || homeDisplayRoute.provider === 'atum')
  // The chip would name the destination default, no offer is held, and that default is not a saved
  // choice: it is the recommendation standing in for none, a guess. It is never shown as confirmed,
  // nor kept (r3 P2). A placed home names its placement's own current model instead.

  const defaultUnconfirmed = Boolean(
    !homeMode && !cloudChoice && destinationDefault !== undefined && !destinationDefaultConfirmed
  )

  const choiceUnconfirmed = Boolean(
    cloudAnswersHere && !macAnswers && !switching && !choiceLoading && (cloudChoiceFailed || defaultUnconfirmed) && atumNamed
  )

  const chipLabel = swrReconciling && cachedFace
    ? cachedFace.displayName
    : chipColdFailed
      ? words.modelsUnavailable
      : choiceLoading
        ? (lastAgentModelLabel(agentPrincipal) ?? words.modelLoading)
        : choiceUnconfirmed
          ? (lastAgentModelLabel(agentPrincipal) ?? MATRIX_MODEL_NAME_PENDING)
          : knownChipLabel

  const chipPlaceholder = !swrReconciling && (chipColdFailed || choiceLoading || choiceUnconfirmed)
  const chipNameKnown =
    !chipPlaceholder &&
    !chipLabel.startsWith(words.modelLoading) &&
    chipLabel !== MATRIX_MODEL_NAME_PENDING &&
    !chipLabel.startsWith(`${MATRIX_MODEL_NAME_PENDING} · `)

  // The chip's mark names the same connection as its name: the cached SWR face while reconciling,
  // else the current row's, else the saved plan's, else Atum's own line-up.
  const chipRoute: Pick<MatrixModelRoute, 'provider' | 'providerLabel'> =
    swrReconciling && cachedFace
      ? {
          provider: cachedFace.provider,
          providerLabel: cachedFace.providerLabel ?? (cachedFace.provider === 'atum' ? atumProvider : cachedFace.provider)
        }
      : currentRoute ??
        (savedCloudPlan?.source === 'openrouter_free'
          ? { provider: 'atum-free', providerLabel: 'Atum Free' }
          : chipPlanProvider
            ? { provider: chipPlanProvider, providerLabel: matrixSubscriptionProviderLabel(chipPlanProvider) }
            : { provider: 'atum', providerLabel: atumProvider })

  // Kept after this render commits (the effect sits above the early return, hooks keep their order).
  // Only a live confirmed name/face is kept: never a loading word, neutral word, or SWR placeholder.
  const liveConfirmed = Boolean(
    cloud && chipNameKnown && !switching && !chipUnknown && !swrReconciling && !chipColdFailed && !agentPlansEntry?.hydratedFromCache
  )
  shownChipLabel.current = liveConfirmed ? chipLabel : undefined

  const chipShelf = currentRoute ? shelfById.get(currentRoute.id) : undefined
  const chipProvider = chipShelf?.maker.id ?? chipRoute.provider

  const faceProvider = AGENT_MODEL_FACE_PROVIDERS.find(each => each === chipRoute.provider) as AgentModelFaceProvider | undefined
  const activePlanMachines = shownPlanSelection ? agentPlans?.machines?.[shownPlanSelection.plan] : undefined
  const onlineMachines = activePlanMachines?.filter(machine => machine.online) ?? []
  const primaryMachine = onlineMachines[0] ?? activePlanMachines?.[0]
  shownChipFace.current = liveConfirmed && faceProvider
    ? {
        displayName: chipLabel,
        provider: faceProvider,
        providerLabel: chipRoute.providerLabel,
        ...(shownPlanSelection ? { plan: shownPlanSelection.plan, model: shownPlanSelection.model } : {}),
        ...(answeringEffort ? { effort: answeringEffort } : {}),
        ...(shownPlanSelection?.revision !== undefined || agentPlans?.selectionRevision !== undefined
          ? { selectionRevision: shownPlanSelection?.revision ?? agentPlans?.selectionRevision }
          : {}),
        ...(activePlanMachines?.length
          ? {
              machineSummary: {
                onlineCount: onlineMachines.length,
                totalCount: activePlanMachines.length,
                ...(primaryMachine?.name ? { primaryName: primaryMachine.name } : {}),
                ...(primaryMachine?.thisMac ? { thisMac: true } : {}),
                ...(shownPlanSelection?.deviceServiceId ? { pinnedDeviceId: shownPlanSelection.deviceServiceId } : {})
              }
            }
          : {})
      }
    : undefined

  const rowTooltip = (route: MatrixModelRoute) => {
    const shelf = shelfById.get(route.id)

    if (shelf) {
      return shelfTooltip(shelf, words, locale, words.changesCloudAssistant)
    }

    if (route.destination === 'cloud' && (route.provider === 'opencode-go' || route.provider === 'openai-codex')) {
      return words.changesCloudAssistant
    }

    if (homeMode) {
      return currentDestination?.kind === 'cloud' ? words.changesCloudAssistant : words.changesAssistant(targetName)
    }

    return route.provider === 'atum'
      ? cloud
        ? words.changesCloudAssistant
        : words.changesConversation
      : words.changesAssistant(targetName)
  }

  return (
    <>
    <Popover onOpenChange={changeOpen} open={open}>
      {trigger ? (
        <PopoverTrigger asChild>{typeof trigger === 'function'
          ? trigger(chipUnknown
            ? { loading: true }
            : {
                ...(shownPlanName ? { plan: shownPlanName } : {}),
                ...(answeringEffort ? { effort: answeringEffort } : {}),
                ...(chipPlaceholder ? { pending: chipLabel } : {})
              })
          : trigger}</PopoverTrigger>
      ) : (
        <Tip label={chipWarning ?? copy.modelPicker}>
          <PopoverTrigger asChild>
            {/* T3's chip (ProviderModelPicker's trigger, grafted into packages/atum-kit/src/composer): the answering
                model's mark before its name, no chevron (owner 2026-11-24). In a narrow composer it drops the mark
                before it truncates the name, and it is the footer's one control that shrinks. */}
            <ComposerModelPickerTrigger
              aria-label={
                named && !chipUnknown
                  ? `${copy.modelPicker}: ${swrReconciling || chipPlaceholder ? chipLabel : label}${chipWarning && chipDown !== 'reconnect' ? ` · ${chipWarning}` : ''}`
                  : copy.modelPicker
              }
              data-matrix-model-picker
              data-matrix-model-unavailable={
                relayChip && selectedRelay?.view.chip
                  ? `relay_${selectedRelay.view.chip.kind}`
                  : chipWarning
                    ? (chipDown ?? 'fell_back')
                    : undefined
              }
              disabled={disabled}
              label={
                chipUnknown ? (
                  <span aria-hidden className="inline-block h-2.5 w-16 animate-pulse rounded-sm bg-current/20" data-matrix-model-loading />
                ) : (
                  // T3's trigger title (getTriggerDisplayModelName): beside the mark the family word is dropped,
                  // "Sonnet 5.5" by Claude's mark. Without the mark (a warning) the full name stays.
                  chipNameKnown && !chipWarning ? pickerDisplayLabel(chipLabel, chipProvider) : chipLabel
                )
              }
              mark={
                !chipWarning && !chipUnknown ? (
                  <PickerRouteMark
                    className="size-(--mp-trigger-mark)"
                    route={chipRoute}
                    shelf={chipShelf}
                  />
                ) : undefined
              }
              status={
                chipWarning ? (
                  <AlertCircle
                    aria-hidden
                    className="-ms-0.5 size-3.5 shrink-0"
                    data-matrix-model-warning
                    style={{ color: 'var(--ak-danger)' }}
                  />
                ) : undefined
              }
              style={MODEL_PICKER_VARS}
            />
          </PopoverTrigger>
        </Tip>
      )}
      <PopoverContent
        align="end"
        aria-label={copy.modelPicker}
        className={cn(effortColumn ? MODEL_PICKER_CARD : MODEL_PICKER_CARD_COMPACT, contentClassName)}
        onKeyDown={event => {
          if (!event.defaultPrevented && event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey &&
              /^[1-9]$/u.test(event.key) && !confirming && !freeSignIn && !connectPlan) {
            // Only visible rows carry jump labels. A folded route must never receive a shortcut.
            const visible = event.currentTarget.querySelectorAll<HTMLElement>('[data-matrix-model-route]')
            const id = visible[Number(event.key) - 1]?.dataset.matrixModelRoute
            const picked = sections.flatMap(section => section.rows).find(each => each.route.id === id)
            if (picked?.route.ready && !picked.disabled) {
              event.preventDefault()
              chooseRoute(picked)
            }
          }
          if (event.target === event.currentTarget && event.key.length === 1 && event.key !== ' ' &&
              !event.metaKey && !event.ctrlKey && !event.altKey) {
            event.preventDefault()
            if (event.key !== '/') {setQuery(previous => previous + event.key)}
            search.current?.focus()
          }
        }}
        // A card opened by a click focuses itself (DESIGN.md), never the search field or a row.
        onOpenAutoFocus={event => {
          event.preventDefault()
          content.current?.focus()
        }}
        ref={content}
        side={side}
        sideOffset={8}
        style={MODEL_PICKER_VARS}
        tabIndex={-1}
      >
        <SharedAgentModelPicker
          aside={
            effortColumn ? (
              <SharedAgentModelEffort
                choice={effortColumn.choice}
                // A plan model that cannot answer now (its Mac is offline) shows its levels, read only.
                disabled={
                  switching ||
                  effortSaving ||
                  pendingPlanEffort?.saved === false ||
                  pendingHome?.saved === false ||
                  (effortColumn.plan ? !effortColumn.plan.route.ready : false)
                }
                model={effortColumn.model}
                {...(effortColumn.provider ? { provider: effortColumn.provider } : {})}
                onChange={level =>
                  effortColumn.plan
                    ? chooseCloudPlanEffort(effortColumn.plan, level)
                    : 'home' in effortColumn
                      ? chooseHomeEffort(level)
                      : chooseEffort(level)
                }
              />
            ) : undefined
          }
          busy={pickBusy}
          favorites={preferences.favorites}
          filter={shownFilter}
          footer={
            <>
              <MacPinNotice
                className="shrink-0 border-t border-(--atum-line) px-3 py-2 text-(length:--atum-t-caption) leading-snug text-(--atum-ink-muted)"
                machines={agentPlans?.machines}
                selection={shownPlanSelection}
              />
              {currentPlan?.relayPlan && relayEffort && (
                <div className="shrink-0 border-t border-(--atum-line) px-2 py-1.5" data-matrix-relay-effort-override>
                  {unsupportedRelayEffort && (
                    <p className="text-xs text-(--atum-ink-muted)" role="status">
                      {words.effortUnsupported(words.efforts[unsupportedRelayEffort])}
                    </p>
                  )}
                  <Button disabled={!currentPlan.route.ready || switching || pendingPlanEffort?.saved === false}
                    onClick={() => chooseRelayEffort(currentPlan)} size="sm" type="button" variant="ghost">
                    {words.useModelDefault}
                  </Button>
                </div>
              )}
              {!managed && !homeMode && !effortIssue.supported && chosenEffort && (
                <div
                  className="shrink-0 border-t border-(--atum-line) px-2 py-1.5"
                  data-matrix-model-effort-unsupported
                  role="status"
                >
                  <p className="text-(length:--atum-t-caption) leading-snug text-(--atum-ink-muted)">
                    {efforts.length
                      ? words.effortUnsupported(words.efforts[chosenEffort])
                      : words.effortNoLevels(words.efforts[chosenEffort])}
                  </p>
                  {effortIssue.suggested && (
                    <Button
                      className="mt-1"
                      disabled={effortSaving || switching}
                      onClick={() => chooseEffort(effortIssue.suggested!)}
                      size="sm"
                      type="button"
                      variant="ghost"
                    >
                      {words.useEffort(words.efforts[effortIssue.suggested])}
                    </Button>
                  )}
                </div>
              )}

              {plansReadProblem && (
                <p
                  className="shrink-0 border-t border-(--atum-line) px-2 py-1.5 text-xs leading-snug text-(--atum-danger)"
                  data-matrix-plans-error={agentPlansEntry?.status ?? 'timeout'}
                  role="alert"
                >
                  {words.modelsUnavailable}{' '}
                  <button
                    className="underline underline-offset-2"
                    onClick={() => refreshPlans(true)}
                    type="button"
                  >
                    {words.modelsRetry}
                  </button>
                </p>
              )}
              {problem && (
                <p
                  className="shrink-0 px-2 py-1 text-xs leading-snug text-(--atum-danger)"
                  data-matrix-model-problem
                  role="alert"
                >
                  {words.switchProblem[problem]}
                </p>
              )}
              {consentAsk && consentAsk.roomId === room.id && (
                <WorkConsentPickerPrompt
                  allow={resume => allowRelayConsent(consentAsk, resume)}
                  key={`${consentAsk.plan}:${consentAsk.model}:${consentAsk.pending?.effort ?? ''}`}
                  model={consentAsk.model}
                  onDone={() => setConsentAsk(null)}
                  plan={consentAsk.plan}
                  problem={consentAsk.problem}
                />
              )}
              {retryPick && (
                <p
                  className="shrink-0 px-2 py-1 text-xs leading-snug text-(--atum-danger)"
                  data-matrix-model-retry
                  role="alert"
                >
                  {words.switchRefused}{' '}
                  <button
                    className="underline underline-offset-2"
                    onClick={() => {
                      const picked = retryPick
                      setRetryPick(null)
                      chooseRoute(picked)
                    }}
                    type="button"
                  >
                    {words.modelsRetry}
                  </button>
                </p>
              )}
              {effortNotice && (
                <p
                  className={cn(
                    'shrink-0 px-2 py-1 text-xs leading-snug',
                    effortNotice.kind === 'failed' ? 'text-(--atum-danger)' : 'text-(--atum-ink-muted)'
                  )}
                  data-matrix-model-effort-notice
                  role={effortNotice.kind === 'failed' ? 'alert' : 'status'}
                >
                  {effortNotice.kind === 'failed'
                    ? words.effortReconcileFailed
                    : words.effortReconciled(words.efforts[effortNotice.level ?? MATRIX_DEFAULT_EFFORT])}
                </p>
              )}
            </>
          }
          isCurrent={isCurrent}
          onChoose={chooseRoute}
          onConnect={showConnections ? openConnections : undefined}
          onFilterChange={next => {
            setFilterTouched(true)
            setFilter(next)
            setConfirming(null)
          }}
          onQueryChange={setQuery}
          onToggleFavorite={toggleFavorite}
          query={query}
          searchRef={search}
          sections={connectPlan ? [] : sections}
          sources={filterSources}
          takeover={
            freeSignIn ? (
              <div className="space-y-3 p-3" data-atum-free-auth>
                <p>Atum never pays and only uses OpenRouter's free models. Atum creates this key with a 1-cent spending cap.</p>
                <p>Your cloud agent sends messages to OpenRouter. Some free providers may store or train on them.</p>
                <button className="ak-btn ak-btn--sm ak-btn--plain"
                  onClick={() => void window.atumMatrix.openLink('https://openrouter.ai/settings/privacy')}
                  type="button">
                  OpenRouter privacy settings
                </button>
                {freeError && <p role="alert">OpenRouter sign-in could not finish. Try again.</p>}
                <div className="flex gap-2">
                  <button className="ak-btn ak-btn--sm" disabled={freeConnecting}
                    onClick={() => void connectFree(freeSignIn)} type="button">
                    {freeConnecting ? 'Waiting for OpenRouter…' : 'Connect OpenRouter'}
                  </button>
                  <button className="ak-btn ak-btn--sm ak-btn--plain" onClick={() => {
                    selection.current += 1
                    void subscriptionsService?.cancelAtumFree?.()
                    setFreeSignIn(null)
                  }} type="button">Cancel</button>
                </div>
              </div>
            ) : confirming && subscriptionsService ? (
              <ChatGptTrainingConfirm
                bridge={subscriptionsService}
                onConfirmed={next => {
                  const { picked } = confirming
                  setTraining(next)
                  setConfirming(null)
                  writeCloudSubscription(picked)
                }}
                onKeep={() => setConfirming(null)}
                training={confirming.training}
              />
            ) : undefined
          }
          tooltip={rowTooltip}
        >
          {connectPlan ? (
            <AccountPlanConnectState
              onConnect={() => {
                // A screen, not a Settings section: Back returns to it (S3). Read before the picker closes.
                const origin = accountConnectOrigin(null)
                changeOpen(false)
                openAccountConnect(connectPlan, 'connect', { origin })
              }}
              plan={connectPlan}
            />
          ) : managed || listable || atumRoutes.length ? (
            <>
              {catalogState}
              {catalogReady && sections.length === 0 && emptyState && (
                <div className="px-2 py-3">{emptyState}</div>
              )}
              {signInNote && catalogReady && (
                <p className="px-2 py-2 text-(length:--atum-t-caption) text-(--atum-ink-muted)">
                  {words.needsSignIn(disconnectedNames)}
                </p>
              )}
            </>
          ) : displayName ? (
            <div
              aria-current="true"
              className={cn(PICKER_ROW, 'bg-(--atum-hover)')}
              data-matrix-model-current
              role="listitem"
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium text-(--atum-ink)">{displayName}</span>
                <span className="mt-0.5 block truncate text-(length:--atum-t-caption) text-(--atum-ink-muted)">
                  {displaySubtitle ?? (cloud ? words.cloud : words.thisMac)}
                </span>
              </span>
            </div>
          ) : null}
        </SharedAgentModelPicker>
      </PopoverContent>
      {connecting && (
        <SubscriptionConnectFlow
          bridge={subscriptionsService}
          onClose={() => setConnecting(null)}
          onConnected={() => undefined}
          providers={connecting.providers}
        />
      )}
    </Popover>
    {coldPlansFailed && (
      <button
        className="ms-1 text-xs text-(--atum-danger) underline underline-offset-2"
        data-matrix-plans-retry
        onClick={() => refreshPlans(true)}
        type="button"
      >
        {words.modelsRetry}
      </button>
    )}
    </>
  )
}
