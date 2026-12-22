import { useEffect, useState } from 'react'

import { Checkbox } from '@/components/ui/checkbox'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Tip } from '@/components/ui/tooltip'
import { useI18n } from '@/i18n'
import { ChevronRight, CircleIcon, Cloud, DeviceDesktop, Refresh } from '@/lib/icons'
import { cn } from '@/lib/utils'

import { AGENT_HOMES_CLOUD_ONLY, offeredHomeKinds } from '../../shared/agent-home-cloud-only'
import type {
  MatrixAgentHomeBridge,
  MatrixAgentHomeDestinationView,
  MatrixAgentHomePreflightView,
  MatrixAgentHomeView,
  MatrixAgentView
} from '../../shared/matrix'
import { matrixAgentAnswersInCloud } from '../../shared/matrix-agent-actions'
import type { MatrixAgentSourcesBridge } from '../../shared/matrix-agent-sources'

import { agentHomeCopy, agentHomeIssue, agentHomePlace, agentHomeStatus } from './agent-home-copy'
import type { AgentPlace } from './agent-place'
import { AgentPlaceGlyph, AgentPlaceIcon, useAgentPlace } from './agent-place-icon'
import { openMatrixYourMacs } from './connections-request'
import { MatrixCanUseList, useMatrixReachMacs } from './mac-reach-rows'
import { SettingsTip } from './settings-row'

export interface MatrixAgentHomeRowProps {
  agentPrincipal: string
  agentName?: string
  bridge: MatrixAgentHomeBridge
  view?: MatrixAgentHomeView
  display?: 'icon' | 'row'
  place?: AgentPlace
  cloudOnly?: boolean
  sources?: MatrixAgentSourcesBridge
}

function checkpointTime(ms: number, locale: string): string {
  try {
    return new Intl.DateTimeFormat(locale === 'zh-hant' ? 'zh-Hant' : locale, {
      dateStyle: 'medium',
      timeStyle: 'short'
    }).format(new Date(ms))
  } catch {
    return new Date(ms).toISOString()
  }
}

function placeName(copy: ReturnType<typeof agentHomeCopy>, destination: MatrixAgentHomeDestinationView): string {
  return destination.kind === 'cloud'
    ? copy.cloudPlace
    : destination.thisMac
      ? copy.placeHere(destination.name)
      : copy.place(destination.name)
}

type PlaceKind = 'cloud' | 'mac'

function PlaceIcon({ className, kind }: { className?: string; kind?: PlaceKind }) {
  const Icon = kind === 'cloud' ? Cloud : kind === 'mac' ? DeviceDesktop : CircleIcon

  return <Icon aria-hidden className={className} strokeWidth={1.7} />
}

type Readiness = 'ready' | 'checking' | 'asleep' | 'unavailable' | 'moving'

export function agentHomeTitleIconShown(
  view: MatrixAgentHomeView,
  cloudOnly: boolean = AGENT_HOMES_CLOUD_ONLY
): boolean {
  if (!cloudOnly) {
    return true
  }

  const moving = Boolean(
    view.move || (view.placement?.progress && !['ready', 'failed'].includes(view.placement.progress.state))
  )

  return view.lives.kind === 'mac' || moving
}

const READINESS_DOT: Record<Readiness, string> = {
  ready: 'bg-(--ak-ok)',
  checking: 'bg-(--ak-ink-3)',
  asleep: 'bg-(--ak-ink-3)',
  unavailable: 'bg-(--ak-warn)',
  moving: 'bg-(--ak-ink) motion-safe:animate-pulse'
}

/**
 * Cloud-only "Lives on" row & popover: shows where the assistant lives, the Macs it can use
 * (reach-down), and — only if an assistant still lives on a Mac — one action to move it to the cloud.
 */
export function MatrixAgentHomeRow({
  agentPrincipal,
  agentName,
  bridge,
  cloudOnly = AGENT_HOMES_CLOUD_ONLY,
  display = 'row',
  place,
  sources = window.atumMatrix?.agentSources,
  view
}: MatrixAgentHomeRowProps) {
  const { locale } = useI18n()
  const copy = agentHomeCopy(locale)
  const [open, setOpen] = useState(false)
  const macs = useMatrixReachMacs(open, sources)
  const [shown, setShown] = useState(view)
  const [working, setWorking] = useState<'read' | 'preflight' | 'move' | 'cancel'>()
  const [failure, setFailure] = useState<string>()
  const [asked, setAsked] = useState(false)
  const [pending, setPending] = useState<MatrixAgentHomePreflightView>()
  const [acceptedLoss, setAcceptedLoss] = useState(false)

  useEffect(() => setShown(view), [view])
  useEffect(() => setAcceptedLoss(false), [pending?.preflightId])

  const placement = shown?.placement
  const destinations = placement?.destinations ?? []
  const currentDestination = destinations.find(each => each.id === placement?.current)
  const waitingForHome = placement?.waitingForHome === true
  const moving = Boolean(shown?.move || (placement?.progress && !['ready', 'failed'].includes(placement.progress.state)))

  const rowValue = (() => {
    if (placement?.progress) {
      return copy.progress[placement.progress.state](currentDestination?.name || copy.anotherMac)
    }

    if (waitingForHome) {
      return copy.waitingForMac(currentDestination?.name ?? '')
    }

    if (shown?.move) {
      return agentHomeStatus(copy, shown.move)
    }

    return shown ? agentHomePlace(copy, shown.lives) : copy.finding
  })()

  const currentPlace = currentDestination
    ? placeName(copy, currentDestination)
    : shown
      ? shown.lives.kind === 'cloud'
        ? copy.cloudPlace
        : copy.place(shown.lives.name)
      : undefined

  const readiness: Readiness | undefined = placement
    ? placement.reachability === 'asleep'
      ? 'asleep'
      : placement.reachability === 'offline'
        ? 'unavailable'
        : placement.modelStatus === 'pending'
          ? 'checking'
          : placement.modelStatus === 'unavailable'
            ? 'unavailable'
            : 'ready'
    : undefined
  const pill: Readiness | undefined = moving ? 'moving' : readiness
  const pillLabel = pill
    ? {
        ready: copy.ready,
        checking: copy.readinessChecking,
        asleep: copy.readinessAsleep,
        unavailable: copy.readinessUnavailable,
        moving: copy.moving
      }[pill]
    : undefined
  const currentKind: PlaceKind | undefined = currentDestination?.kind ?? shown?.lives.kind
  const triggerLabel = currentPlace
    ? `${copy.livesOn}: ${currentPlace}${pillLabel ? ` · ${pillLabel}` : ''}`
    : copy.finding

  const refresh = async (): Promise<MatrixAgentHomeView | undefined> => {
    setWorking('read')
    setFailure(undefined)

    try {
      const next = await bridge.read(agentPrincipal)

      if (next) {
        setShown(next)
      }

      return next
    } catch {
      setFailure(copy.refusals.unavailable)

      return undefined
    } finally {
      setAsked(true)
      setWorking(undefined)
    }
  }

  const onOpen = (next: boolean) => {
    setOpen(next)

    if (next) {
      setPending(undefined)
      setFailure(undefined)
      void refresh()
    }
  }

  const refused = (reason?: string) => {
    setFailure((reason ? copy.refusals[reason as keyof typeof copy.refusals] : undefined) ?? copy.issueFallback)
  }

  const move = async (preflight: MatrixAgentHomePreflightView, accept = acceptedLoss) => {
    setWorking('move')
    setFailure(undefined)

    try {
      const result = await bridge.move(agentPrincipal, preflight.preflightId, preflight.checkpointLossRequired && accept)

      if (result.ok) {
        setPending(undefined)
        await refresh()
      } else {
        refused(result.reason)
        setPending(current => (preflight.checkpointLossRequired ? current : undefined))
        setWorking(undefined)
      }
    } catch {
      setFailure(copy.refusals.unavailable)
      setPending(undefined)
      setWorking(undefined)
    }
  }

  const moveToCloud = async (cloudTarget: MatrixAgentHomeDestinationView) => {
    if (working || moving) {
      return
    }

    const choice = cloudTarget.models.find(each => each.available) ?? cloudTarget.models[0]

    if (!choice) {
      setFailure(copy.refusals.not_ready)

      return
    }

    setWorking('preflight')
    setFailure(undefined)

    try {
      const result = await bridge.preflight(agentPrincipal, 'cloud', choice)

      if (!result.ok) {
        refused(result.reason)
        setWorking(undefined)

        return
      }

      if (result.checkpointLossRequired) {
        setPending(result)
        setWorking(undefined)

        return
      }

      await move(result, false)
    } catch {
      setFailure(copy.refusals.unavailable)
      setWorking(undefined)
    }
  }

  const cancel = async () => {
    if (working) {
      return
    }

    setWorking('cancel')
    setFailure(undefined)

    try {
      const result = await bridge.cancel(agentPrincipal)

      if (result.ok) {
        await refresh()
      } else {
        setFailure((result.reason ? copy.refusals[result.reason as keyof typeof copy.refusals] : undefined) ?? copy.cancelFailed)
      }
    } catch {
      setFailure(copy.cancelFailed)
    } finally {
      setWorking(undefined)
    }
  }

  const offered = offeredHomeKinds(cloudOnly)
  const cloudTarget = destinations.find(
    each => each.kind === 'cloud' && each.id !== placement?.current && offered.has('cloud')
  )
  const status = failure ?? (shown?.issue ? agentHomeIssue(copy, shown.issue, moving) : undefined)
  const livesOnMac = currentKind === 'mac'
  const line = waitingForHome
    ? copy.waitingForCurrentMac(currentDestination?.name || copy.anotherMac)
    : shown && !moving && livesOnMac
      ? copy.macHomeNote
      : undefined
  const progressLine = placement?.progress
    ? copy.progress[placement.progress.state](currentDestination?.name ?? copy.anotherMac)
    : shown?.move
      ? agentHomeStatus(copy, shown.move)
      : undefined

  return (
    <Popover onOpenChange={onOpen} open={open}>
      {display === 'row' ? (
        <PopoverTrigger asChild>
          <button
            className="atum-settings-row atum-settings-link"
            data-agent-home-row={moving ? 'moving' : shown ? 'settled' : 'pending'}
            data-assistant-card-home
            type="button"
          >
            <span className="atum-settings-row-title shrink-0">{copy.rowTitle}</span>
            <span aria-live="polite" className="atum-card-row-value ms-auto" data-agent-home-value role="status" title={rowValue}>
              {rowValue}
            </span>
            <ChevronRight aria-hidden className="atum-settings-chevron" />
          </button>
        </PopoverTrigger>
      ) : (
        <Tip label={triggerLabel}>
          <PopoverTrigger asChild>
            <button
              aria-label={triggerLabel}
              className={cn(
                'atum-icon-btn relative size-7',
                (readiness === 'asleep' || readiness === 'unavailable') && 'text-(--atum-ink-ghost)'
              )}
              data-agent-home-place={currentKind ?? 'unknown'}
              data-agent-home-readiness-state={pill}
              data-matrix-agent-home
              type="button"
            >
              {place ? <AgentPlaceGlyph place={place} /> : <PlaceIcon className="size-4" kind={currentKind} />}
              {moving ? (
                <span
                  aria-hidden
                  className="absolute top-1 right-1 size-1.5 rounded-full bg-current motion-safe:animate-pulse"
                  data-agent-home-moving
                />
              ) : null}
            </button>
          </PopoverTrigger>
        </Tip>
      )}
      <PopoverContent
        align={display === 'icon' ? 'start' : 'end'}
        aria-label={copy.title}
        className="ak-glass ak-menu z-[140] w-80 max-w-[calc(100vw-1rem)] border-0 bg-transparent p-1.5"
        data-agent-home-popover
        sideOffset={8}
      >
        <div className="ak-menu-label">{copy.livesWhere}</div>
        <div className="flex items-start gap-2.5 px-2.5 pt-1 pb-2" data-agent-home-here>
          <span
            aria-hidden
            className="mt-px grid size-8 shrink-0 place-items-center rounded-full bg-(--ak-fill-quiet) text-(--ak-ink)"
          >
            <PlaceIcon className="size-[18px]" kind={currentKind} />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex min-w-0 items-center gap-2">
              <p className="min-w-0 flex-1 truncate [font:var(--ak-t-body-strong)] text-(--ak-ink)" data-agent-home-current>
                {currentPlace ?? (asked ? copy.unknownPlace : copy.finding)}
              </p>
              {pill && pillLabel ? (
                <span
                  className="ak-badge ak-badge--quiet inline-flex shrink-0 items-center gap-1.5 ps-2 pe-2"
                  data-agent-home-pill={pill}
                >
                  <span aria-hidden className={cn('size-1.5 rounded-full', READINESS_DOT[pill])} />
                  <span data-agent-home-readiness role="status">
                    {pillLabel}
                  </span>
                </span>
              ) : null}
            </div>
            {line ? <p className="mt-0.5 [font:var(--ak-t-callout)] text-(--ak-ink-3)" data-agent-home-mac-note={livesOnMac && !waitingForHome ? '' : undefined}>{line}</p> : null}
          </div>
        </div>
        {macs ? (
          <MatrixCanUseList
            emptyLabel={copy.noMac}
            label={copy.canUse}
            macs={macs}
            onFix={() => {
              setOpen(false)
              openMatrixYourMacs()
            }}
          />
        ) : null}
        {moving ? (
          <>
            <div className="ak-menu-sep" />
            <div className="grid gap-2 px-2.5 py-1.5" data-agent-home-progress>
              <p className="[font:var(--ak-t-callout)] text-(--ak-ink-3)" role="status">
                {progressLine ?? copy.moving}
              </p>
              <button
                className="ak-btn ak-btn--ghost ak-btn--sm w-full"
                disabled={Boolean(working)}
                onClick={() => void cancel()}
                type="button"
              >
                {copy.cancel}
              </button>
            </div>
          </>
        ) : cloudTarget ? (
          <div data-agent-home-targets>
            <div className="ak-menu-sep" />
            <button
              className="ak-menu-item w-full text-left"
              data-agent-home-destination="cloud"
              data-agent-home-move="cloud"
              disabled={Boolean(working)}
              onClick={() => void moveToCloud(cloudTarget)}
              type="button"
            >
              <Cloud aria-hidden className="size-4 shrink-0 text-(--ak-ink-2)" />
              <span className="min-w-0 flex-1 truncate">{copy.moveToCloud}</span>
            </button>
            {pending?.checkpointLossRequired ? (
              <section className="px-2.5 pt-2 pb-1" data-agent-home-checkpoint-loss>
                <label className="flex items-start gap-2 [font:var(--ak-t-body)] text-(--ak-ink)">
                  <Checkbox
                    aria-label={copy.acceptCheckpointLoss}
                    checked={acceptedLoss}
                    className="mt-0.5 border-(--atum-line-strong)"
                    data-agent-home-accept-checkpoint-loss
                    disabled={Boolean(working)}
                    onCheckedChange={value => setAcceptedLoss(value === true)}
                  />
                  <span>
                    {copy.acceptCheckpointLoss}
                    {pending.lastCheckpointAtPlatform !== null && (
                      <SettingsTip
                        label={copy.lastCheckpoint(checkpointTime(pending.lastCheckpointAtPlatform, locale))}
                      />
                    )}
                  </span>
                </label>
                <button
                  className="ak-btn ak-btn--primary ak-btn--sm mt-2 w-full"
                  disabled={Boolean(working) || !acceptedLoss}
                  onClick={() => void move(pending)}
                  type="button"
                >
                  {working === 'move' ? copy.moving : `${copy.move}${agentName ? ` ${agentName}` : ''}`}
                </button>
              </section>
            ) : null}
          </div>
        ) : !placement ? (
          <>
            <div className="ak-menu-sep" />
            <button
              className="ak-menu-item w-full text-left disabled:opacity-45"
              disabled={Boolean(working)}
              onClick={() => void refresh()}
              type="button"
            >
              <Refresh aria-hidden className="size-4 shrink-0 text-(--ak-ink-2)" />
              <span className="min-w-0 flex-1 truncate">{working === 'read' ? copy.finding : copy.retryRead}</span>
            </button>
          </>
        ) : null}
        {status ? (
          <>
            <div className="ak-menu-sep" />
            <p
              className={cn(
                'px-2.5 py-1.5 [font:var(--ak-t-callout)]',
                failure ? 'text-(--ak-danger)' : 'text-(--ak-ink-3)'
              )}
              data-agent-home-failure={failure ? true : undefined}
              role={failure ? 'alert' : 'status'}
            >
              {status}
            </p>
          </>
        ) : null}
      </PopoverContent>
    </Popover>
  )
}

export function MatrixAgentPlaceRow({
  agent,
  sources = window.atumMatrix?.agentSources
}: {
  agent: Pick<MatrixAgentView, 'answering' | 'macRole'>
  sources?: MatrixAgentSourcesBridge
}) {
  const { locale } = useI18n()
  const copy = agentHomeCopy(locale)
  const [open, setOpen] = useState(false)
  const macs = useMatrixReachMacs(open, sources)
  const cloud = matrixAgentAnswersInCloud(agent)
  const place = cloud ? copy.cloudPlace : copy.thisMac

  return (
    <Popover onOpenChange={setOpen} open={open}>
      <PopoverTrigger asChild>
        <button className="atum-settings-row atum-settings-link" data-agent-home-row="read-only" data-assistant-card-place type="button">
          <span className="atum-settings-row-title shrink-0">{copy.rowTitle}</span>
          <span className="atum-card-row-value ms-auto" data-agent-home-value title={place}>
            {place}
          </span>
          <ChevronRight aria-hidden className="atum-settings-chevron" />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        aria-label={copy.title}
        className="ak-glass ak-menu z-[140] w-80 max-w-[calc(100vw-1rem)] border-0 bg-transparent p-1.5"
        data-agent-home-popover
        sideOffset={8}
      >
        <div className="ak-menu-label">{copy.livesWhere}</div>
        <div className="flex items-center gap-2.5 px-2.5 pt-1 pb-2" data-agent-home-here>
          <span
            aria-hidden
            className="grid size-8 shrink-0 place-items-center rounded-full bg-(--ak-fill-quiet) text-(--ak-ink)"
          >
            <PlaceIcon className="size-[18px]" kind={cloud ? 'cloud' : 'mac'} />
          </span>
          <p className="min-w-0 flex-1 truncate [font:var(--ak-t-body-strong)] text-(--ak-ink)" data-agent-home-current>
            {place}
          </p>
        </div>
        {macs ? (
          <MatrixCanUseList
            emptyLabel={copy.noMac}
            label={copy.canUse}
            macs={macs}
            onFix={() => {
              setOpen(false)
              openMatrixYourMacs()
            }}
          />
        ) : null}
      </PopoverContent>
    </Popover>
  )
}

export function agentTitleHomeControlShown(
  agent: Pick<MatrixAgentView, 'home'>,
  bridge: MatrixAgentHomeBridge | undefined,
  cloudOnly: boolean = AGENT_HOMES_CLOUD_ONLY
): boolean {
  return Boolean(agent.home && bridge && agentHomeTitleIconShown(agent.home, cloudOnly))
}

export function MatrixAgentTitlePlace({
  accountUserId,
  agent,
  bridge = window.atumMatrix?.agentHome,
  cloudOnly = AGENT_HOMES_CLOUD_ONLY,
  labelId
}: {
  accountUserId: string | undefined
  agent: Pick<MatrixAgentView, 'answering' | 'home' | 'macRole' | 'name' | 'principal'>
  bridge?: MatrixAgentHomeBridge
  cloudOnly?: boolean
  labelId?: string
}) {
  const place = useAgentPlace(agent, accountUserId)

  return bridge && agent.home && agentTitleHomeControlShown(agent, bridge, cloudOnly) ? (
    <MatrixAgentHomeRow
      agentName={agent.name}
      agentPrincipal={agent.principal}
      bridge={bridge}
      cloudOnly={cloudOnly}
      display="icon"
      place={place}
      view={agent.home}
    />
  ) : (
    <AgentPlaceIcon labelId={labelId} place={place} />
  )
}
