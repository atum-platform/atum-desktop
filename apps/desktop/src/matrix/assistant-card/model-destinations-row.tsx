import { useStore } from '@nanostores/react'
import { lazy, type ReactNode, Suspense, useEffect, useState } from 'react'

import { useI18n } from '@/i18n'
import { ChevronRight } from '@/lib/icons'

import { AGENT_HOMES_CLOUD_ONLY } from '../../../shared/agent-home-cloud-only'
import type {
  MatrixAgentHomeBridge,
  MatrixAgentHomeModelOption,
  MatrixAgentHomeView,
  MatrixAgentView,
  MatrixSubscriptionsBridge
} from '../../../shared/matrix'
import { matrixAgentAnswersInCloud } from '../../../shared/matrix-agent-actions'
import {
  MATRIX_MODEL_NAME_PENDING,
  type MatrixModelDestinationsView,
  type MatrixModelDestinationView,
  type MatrixModelId,
  matrixModelName,
  matrixShowableModelName,
  parseMatrixModel
} from '../../../shared/matrix-models'
import { MATRIX_SHELF_PROVIDER } from '../../../shared/matrix-shelf-models'
import {
  MATRIX_SUBSCRIPTION_PROVIDERS,
  type MatrixSubscriptionCatalog,
  type MatrixSubscriptionProvider,
  type MatrixSubscriptionsStatus
} from '../../../shared/matrix-subscriptions'
import { $agentPlans, agentPlansKey, agentPlansShownSelection } from '../agent-plans-store'
import { executionDeviceRealName } from '../execution-device-name'
import { executionMachinesCopy } from '../execution-machines-copy'
import { MacPinNotice } from '../mac-pin-notice'
import { agentModelName, lastAgentModelLabel } from '../model-names'
import { useModelPickerCopy } from '../model-picker-copy'

import { ModelDailyCapRow } from './model-daily-cap-row'

const LazyMatrixModelPicker = lazy(() =>
  import('../model-picker').then(module => ({ default: module.MatrixModelPicker }))
)

const BADGE = 'shrink-0 rounded-full bg-(--atum-hover) px-1.5 py-0.5 text-[10px] leading-none text-(--atum-ink-muted)'

/** Launch kill switch. The platform still owns and returns the cap; the card does not expose it. */
const SHOW_DAILY_CAP = false

/**
 * The card shows the model that answers for this assistant now. Cloud-only assistants get the
 * cloud choice; a not-yet-moved Mac assistant keeps its current Mac choice. The dormant legacy
 * projection remains available while older placements are retired.
 */
export function ModelDestinationsRow({
  agent,
  preferenceScope,
  cloudOnly = AGENT_HOMES_CLOUD_ONLY,
  glyph,
  label: rowLabel
}: {
  agent: MatrixAgentView
  /** The card's leading glyph and its label for the one cloud row ("Answers with"). */
  glyph?: ReactNode
  label?: string
  /** The same account scope the composer uses, so one set of favorites follows the person. */
  preferenceScope?: string
  cloudOnly?: boolean
}) {
  const { locale, t } = useI18n()
  const copy = t.matrixShell
  const pickerWords = useModelPickerCopy()
  // Pending until the cloud agent's first offer read answers. A row's own destination snapshot
  // (`atum.model-choice/1.3`) confirms its alias, so a failed offer read leaves the row named by
  // that alias (or the neutral word), never by an endless load.
  const cloudPending = matrixAgentAnswersInCloud(agent) && agent.cloudModelPending === true
  // The same plan entry the picker below reads, so the two never disagree about a pin.
  const agentPlans = useStore($agentPlans)[agentPlansKey(preferenceScope ?? '', agent.principal)]
  const bridge = window.atumMatrix?.modelDestinations
  const [view, setView] = useState<MatrixModelDestinationsView | undefined>(agent.modelDestinations)
  const [homeView, setHomeView] = useState<MatrixAgentHomeView | undefined>(agent.home)
  const [picks, setPicks] = useState<Record<string, MatrixAgentHomeModelOption>>({})
  const [openFor, setOpenFor] = useState<string>()

  // Snapshot refreshes replace the projection object even when the same assistant and
  // destinations remain. Reconcile the data without ending an interaction in progress.
  useEffect(() => {
    setView(agent.modelDestinations)
    setPicks({})
  }, [agent.modelDestinations])

  // A different assistant is a different card lifetime; this is the only prop change that
  // retires the destination picker owned by the row group.
  useEffect(() => {
    setOpenFor(undefined)
  }, [agent.principal])

  // If an authoritative refresh actually removes the open destination, close the orphaned
  // controller. Ordinary fresh objects with the same destination leave it alone.
  useEffect(() => {
    setOpenFor(current => (current && !view?.choices.some(choice => choice.id === current) ? undefined : current))
  }, [view])

  useEffect(() => {
    setHomeView(agent.home)
  }, [agent.home, agent.principal])

  // The roster snapshot can predate an account-wide subscription connection. Refresh the native
  // owner projection in the background while the card is open so this Mac's row converges on the
  // same current catalog (and opaque connection references) as the composer without delaying a
  // click on any destination.
  useEffect(() => {
    const home = window.atumMatrix?.agentHome

    if (!home) {
      return
    }

    let current = true
    void home.read(agent.principal).then(
      next => {
        if (current && next) {
          setHomeView(next)
        }
      },
      () => {}
    )

    return () => {
      current = false
    }
  }, [agent.principal])

  // The snapshot's rows can be a minute old; opening the card asks once, quietly.
  useEffect(() => {
    if (!bridge) {
      return
    }

    let current = true
    void bridge.read(agent.principal).then(
      next => {
        if (current && next) {
          setView(next)
        }
      },
      () => {}
    )

    return () => {
      current = false
    }
  }, [agent.principal, bridge])

  if (!bridge || !view?.choices.length) {
    return null
  }

  const currentHome = homeView?.placement?.current
  const choices = cardModelChoice(view, agent, currentHome, cloudOnly)

  const choose = async (choice: MatrixModelDestinationView, option: MatrixAgentHomeModelOption) => {
    if (option.source === 'atum') {
      const model = parseMatrixModel(option.model)

      if (!model) {
        return { status: 'refused' as const }
      }

      const result = await bridge.write(agent.principal, choice.id, model)

      if (result.status === 'saved') {
        setPicks(current => ({ ...current, [choice.id]: option }))
        setView(current =>
          current
            ? {
                ...current,
                choices: current.choices.map(each =>
                  each.id === choice.id
                    ? (({ external: _external, ...rest }) => ({
                        ...rest,
                        current: model,
                        recommended: model === current.recommended,
                        saved: true
                      }))(each)
                    : each
                )
              }
            : current
        )
      }

      return result
    }

    // A cloud subscription pick is account-wide (`atum.model-choice/1.4` or `/1.5`).
    if (choice.kind === 'cloud' && (option.source === 'opencode_go' || option.source === 'chatgpt_plan')) {
      if (option.effort !== 'low' && option.effort !== 'medium' && option.effort !== 'high') {
        return { status: 'refused' as const }
      }

      const source = option.source
      const result = await bridge.writeSubscription(agent.principal, source, option.model, option.effort)

      if (result.status === 'saved') {
        setPicks(current => ({ ...current, [choice.id]: option }))
        setView(current =>
          current
            ? {
                ...current,
                choices: current.choices.map(each =>
                  each.id === choice.id
                    ? {
                        ...each,
                        saved: true,
                        external: {
                          source,
                          providerLabel: option.providerLabel,
                          model: option.model,
                          modelLabel: option.modelLabel,
                          effort: option.effort
                        }
                      }
                    : each
                )
              }
            : current
        )
      }

      return result
    }

    // A subscription belongs to the Mac where it is connected; only the assistant's current
    // home can be written through that Mac's home bridge.
    const homeBridge = window.atumMatrix.agentHome

    if (!homeBridge || choice.kind !== 'mac' || choice.id !== currentHome) {
      return { status: 'refused' as const }
    }

    const result = await homeBridge.model(agent.principal, option)
    const source = option.source as 'chatgpt_plan' | 'opencode_go' | `own_key:${string}`

    if (result.status === 'saved') {
      setPicks(current => ({ ...current, [choice.id]: option }))
      setView(current =>
        current
          ? {
              ...current,
              choices: current.choices.map(each =>
                each.id === choice.id
                  ? {
                      ...each,
                      saved: true,
                      external: {
                        source,
                        providerLabel: option.providerLabel,
                        model: option.model,
                        modelLabel: option.modelLabel,
                        effort: option.effort
                      }
                    }
                  : each
              )
            }
          : current
      )
    }

    return result
  }

  const homeFor = (choice: MatrixModelDestinationView): MatrixAgentHomeView => {
    const allModels = destinationModels(choice, homeView, picks[choice.id])

    // Another Mac's connections are not writable from this window: keep them visible only as
    // the row's current, disabled value so the picker never offers a choice that cannot save.
    const models =
      cloudOnly && choice.kind === 'cloud'
        ? allModels.filter(model => !model.source.startsWith('own_key:'))
        : choice.kind === 'mac' && choice.id !== currentHome
        ? allModels.flatMap(model => {
            if (model.source === 'atum') {
              return [model]
            }

            return choice.external && model.source === choice.external.source && model.model === choice.external.model
              ? [{ ...model, available: false }]
              : []
          })
        : allModels

    const current =
      picks[choice.id] ??
      (choice.external
        ? models.find(
            model =>
              model.source === choice.external?.source &&
              model.model === choice.external.model &&
              model.effort === choice.external.effort
          )
        : undefined) ??
      // A saved OpenRouter shelf model is the cloud's current model; `current` is then the Atum fallback.
      models.find(model => model.source === 'atum' && model.model === (choice.shelf ?? choice.current))

    const lives =
      homeView?.lives ??
      (choice.kind === 'cloud'
        ? { kind: 'cloud' as const }
        : { kind: 'mac' as const, name: destinationName(locale, choice), thisMac: choice.thisMac === true })

    return {
      lives,
      move: homeView?.move ?? null,
      targets: homeView?.targets ?? [],
      issue: homeView?.issue ?? null,
      placement: {
        profile: 'atum.agent-home/2.5',
        moveAvailable: false,
        current: choice.id,
        reachability: homeView?.placement?.reachability ?? 'reachable',
        ...(current ? { currentModel: current } : {}),
        destinations: [
          {
            id: choice.id,
            kind: choice.kind,
            name: destinationName(locale, choice),
            thisMac: choice.thisMac === true,
            eligibility: 'ready',
            catalogRevision: 0,
            models
          }
        ]
      }
    }
  }

  const cardHome = (choice: MatrixModelDestinationView): MatrixAgentHomeBridge => ({
    read: async () => homeFor(choice),
    preflight: async () => ({ ok: false as const, reason: 'unused' }),
    move: async () => ({ ok: false as const, reason: 'unused' }),
    cancel: async () => ({ ok: false }),
    model: async (_principal, choiceModel) => {
      const option = homeFor(choice).placement?.destinations[0]?.models.find(
        each =>
          each.connectionRef === choiceModel.connectionRef &&
          each.model === choiceModel.model &&
          each.effort === choiceModel.effort
      )

      return option ? choose(choice, option) : { status: 'refused' as const }
    }
  })

  return (
    <>
      {!cloudOnly && (
        <div className="atum-settings-row atum-settings-row-quiet" data-assistant-card-model-heading>
          <span className="atum-settings-row-text atum-settings-row-title">{copy.modelPicker}</span>
        </div>
      )}
      {choices.map(choice => {
        // An Atum row's name comes from this agent's own offer, then its own last one, and only then
        // the last name any offer in this account gave: another agent's older offer never outranks it.
        const cloudAtumName = (model: MatrixModelId) =>
          matrixShowableModelName(agent.cloudModel?.models?.find(row => row.alias === model)?.name) ??
          agentModelName(agent.principal, model) ??
          matrixModelName(model)

        const shelfModel = choice.shelf
          ? homeView?.placement?.destinations
              .find(destination => destination.id === choice.id)
              ?.models.find(model => model.source === 'atum' && model.model === choice.shelf)
          : undefined

        // A cloud row without a saved choice carries a synthesized default (the recommendation). With
        // no offer held either, nothing confirms it: the row keeps the agent's last confirmed label,
        // else loads or reads neutral, and never names the default as the agent's model (r3 P2).
        const cloudConfirmed = choice.kind !== 'cloud' || choice.saved === true || Boolean(agent.cloudModel)

        const label = choice.external
          ? `${choice.external.providerLabel} · ${choice.external.modelLabel}`
          : choice.shelf
            ? `${shelfModel?.providerLabel ?? MATRIX_SHELF_PROVIDER.label} · ${shelfModel?.modelLabel ?? choice.shelf}`
            : ((cloudConfirmed ? cloudAtumName(choice.current) : lastAgentModelLabel(agent.principal)) ??
              (choice.kind === 'cloud' && cloudPending ? pickerWords.modelLoading : MATRIX_MODEL_NAME_PENDING))

        const local = choice.kind === 'mac' && choice.thisMac === true && currentHome === choice.id

        const fallbackTrigger = (
          <button
            aria-haspopup="dialog"
            className="atum-settings-row atum-settings-link"
            data-assistant-card-model-destination={choice.kind}
            onClick={() => setOpenFor(choice.id)}
            type="button"
          >
            {glyph}
            <span className="atum-settings-row-title shrink-0">
              {cloudOnly ? (rowLabel ?? copy.modelPicker) : destinationName(locale, choice)}
            </span>
            <span className="atum-card-row-value ms-auto" title={label}>
              {label}
            </span>
            <ChevronRight aria-hidden className="atum-settings-chevron" />
          </button>
        )

        return (
          <Suspense fallback={fallbackTrigger} key={choice.id}>
            <LazyMatrixModelPicker
              agentHome={cardHome(choice)}
              agentPrincipal={agent.principal}
              cloud={choice.kind === 'cloud'}
              cloudChoiceFailed={choice.kind === 'cloud' && !cloudPending && !cloudConfirmed}
              cloudChoicePending={choice.kind === 'cloud' && cloudPending}
              connected={
                choice.external
                  ? {
                      provider:
                        choice.external.source === 'chatgpt_plan'
                          ? 'openai-codex'
                          : choice.external.source.slice('own_key:'.length),
                      model: choice.external.model
                    }
                  : undefined
              }
              contentClassName="z-[150] w-[27rem]"
              destinationDefault={choice.external ? undefined : choice.current}
              destinationDefaultConfirmed={cloudConfirmed}
              disabled={false}
              fail={() => undefined}
              home={homeFor(choice)}
              local={local}
              managed
              onOpenChange={next => {
                if (next) {
                  setOpenFor(choice.id)
                } else {
                  setOpenFor(current => (current === choice.id ? undefined : current))
                }
              }}
              open={openFor === choice.id}
              preferenceScope={preferenceScope}
              room={{
                id: `assistant-card:${agent.principal}:${choice.id}`,
                name: destinationName(locale, choice),
                membership: 'join',
                encrypted: true,
                assistant: true
              }}
              side="bottom"
              subscriptionBridge={local ? cardSubscriptions(homeView, choice) : undefined}
              trigger={answering => {
                // A cloud row names what answers now, as the composer's chip does: a Mac plan's
                // model while one is selected, else this choice's own model.
                // Until the agent's real model is known, the chip's own placeholder (its last known model, or loading).
                const named = choice.kind === 'cloud' && answering.pending
                  ? answering.pending
                  : choice.kind === 'cloud' && answering.plan ? answering.plan : label

                // The level other than the model's default, as the chip says it (T3's trigger).
                const shown = choice.kind === 'cloud' && answering.effort ? `${named} · ${answering.effort}` : named

                return (
                <button
                  aria-haspopup="dialog"
                  className="atum-settings-row atum-settings-link"
                  data-assistant-card-model-destination={choice.kind}
                  type="button"
                >
                  {glyph}
                  <span className="atum-settings-row-title shrink-0">
                    {cloudOnly ? (rowLabel ?? copy.modelPicker) : destinationName(locale, choice)}
                  </span>
                  {/* Before Work's plans are known a cloud row names nothing, never a guess (owner 2026-11-29). */}
                  {choice.kind === 'cloud' && answering.loading ? (
                    <span aria-hidden className="atum-card-row-value ms-auto" data-assistant-card-model-loading>
                      <span className="inline-block h-2.5 w-16 animate-pulse rounded-sm bg-current/20" />
                    </span>
                  ) : (
                    <span className="atum-card-row-value ms-auto" title={shown}>
                      {shown}
                    </span>
                  )}
                  {!cloudOnly && !choice.external && !choice.shelf && choice.current === view.recommended && (
                    <span className={BADGE} data-assistant-card-model-recommended>
                      {copy.modelRecommended}
                    </span>
                  )}
                  <ChevronRight aria-hidden className="atum-settings-chevron" />
                </button>
                )
              }}
            />
          </Suspense>
        )
      })}
      <MacPinNotice
        className="atum-settings-row-help mt-0 px-3.5 pb-2"
        machines={agentPlans?.value?.machines}
        selection={agentPlansShownSelection(agentPlans)}
      />
      {SHOW_DAILY_CAP && view.dailyCap && (
        <ModelDailyCapRow bridge={bridge} cap={view.dailyCap} onView={setView} principal={agent.principal} />
      )}
    </>
  )
}

export function cardModelChoice(
  view: Pick<MatrixModelDestinationsView, 'choices'>,
  agent: Pick<MatrixAgentView, 'answering' | 'macRole'>,
  currentHomeId: string | undefined,
  cloudOnly: boolean = AGENT_HOMES_CLOUD_ONLY
): readonly MatrixModelDestinationView[] {
  if (!cloudOnly) {
    return view.choices
  }

  const currentMac = view.choices.find(choice => choice.kind === 'mac' && choice.id === currentHomeId)

  const localWithoutPlacement =
    currentHomeId === undefined && !matrixAgentAnswersInCloud(agent)
      ? view.choices.find(choice => choice.kind === 'mac' && choice.thisMac === true)
      : undefined

  const choice = currentMac ?? localWithoutPlacement ?? view.choices.find(each => each.kind === 'cloud')

  return choice ? [choice] : []
}

function destinationModels(
  choice: MatrixModelDestinationView,
  home: MatrixAgentHomeView | undefined,
  picked: MatrixAgentHomeModelOption | undefined
): MatrixAgentHomeModelOption[] {
  const fromHome = home?.placement?.destinations.find(destination => destination.id === choice.id)?.models ?? []
  const models = [...fromHome]

  const add = (option: MatrixAgentHomeModelOption) => {
    if (!models.some(each => each.source === option.source && each.model === option.model)) {
      models.push(option)
    }
  }

  for (const model of choice.models) {
    // A cloud row's name is the picker's to resolve from this agent's own offer first; a Mac row's
    // is the last name known here.
    add(atumOption(model, !choice.unavailable.includes(model), choice.kind === 'cloud' ? undefined : matrixModelName(model)))
  }

  if (picked) {
    add(picked)
  }

  if (choice.external) {
    add({
      connectionRef: `${choice.external.source}:${choice.external.model}`,
      source: choice.external.source,
      providerLabel: choice.external.providerLabel,
      model: choice.external.model,
      modelLabel: choice.external.modelLabel,
      effort: choice.external.effort,
      efforts: [choice.external.effort],
      available: true
    })
  }

  return models.map(model => {
    const unavailable = model.source === 'atum' && choice.unavailable.some(id => id === model.model)

    return unavailable ? { ...model, available: false } : model
  })
}

function atumOption(model: MatrixModelId, available: boolean, name: string | undefined): MatrixAgentHomeModelOption {
  return {
    connectionRef: 'atum',
    source: 'atum',
    providerLabel: 'Atum',
    model,
    modelLabel: name ?? MATRIX_MODEL_NAME_PENDING,
    effort: 'medium',
    efforts: ['low', 'medium', 'high'],
    available
  }
}

function subscriptionProvider(model: MatrixAgentHomeModelOption): MatrixSubscriptionProvider | undefined {
  if (model.source === 'chatgpt_plan') {
    return 'openai-codex'
  }

  if (model.source === 'opencode_go') {
    return 'opencode-go'
  }

  const own = model.source.startsWith('own_key:') ? model.source.slice('own_key:'.length) : undefined

  return MATRIX_SUBSCRIPTION_PROVIDERS.find(provider => provider === own)
}

/** The host's own connected subscriptions, from the same model list its home picker shows. */
function cardSubscriptions(
  home: MatrixAgentHomeView | undefined,
  choice: MatrixModelDestinationView
): MatrixSubscriptionsBridge {
  const models =
    home?.placement?.destinations.find(destination => destination.id === choice.id)?.models ??
    destinationModels(choice, home, undefined)

  const providers = MATRIX_SUBSCRIPTION_PROVIDERS.map(provider => {
    const connected = models.filter(model => subscriptionProvider(model) === provider)

    return connected.length
      ? { id: provider, connected: true, models: [...new Set(connected.map(model => model.model))] }
      : { id: provider, connected: false }
  })

  return {
    catalog: async (): Promise<MatrixSubscriptionCatalog> => ({ destination: 'this_mac', providers }),
    status: async (): Promise<MatrixSubscriptionsStatus> => ({
      scope: 'account',
      providers: providers.map(({ id, connected }) => ({ id, connected }))
    }),
    startChatGpt: async () => ({ status: 'cancelled' }),
    pollChatGpt: async () => ({ status: 'pending' }),
    cancelChatGpt: async () => undefined,
    disconnectChatGpt: async () => undefined,
    connectOpenCode: async () => ({ status: 'cancelled' }),
    disconnectOpenCode: async () => undefined
  }
}

function destinationName(locale: string, choice: MatrixModelDestinationView): string {
  const copy = executionMachinesCopy(locale)

  if (choice.kind === 'cloud') {
    return copy.cloud
  }

  const named = executionDeviceRealName({
    displayName: choice.deviceName ?? '',
    ...(choice.deviceModel ? { model: choice.deviceModel } : {})
  })

  const name = named ?? copy.mac(choice.macOrdinal ?? 1)

  return choice.thisMac ? `${name} ${copy.thisMac}` : name
}
