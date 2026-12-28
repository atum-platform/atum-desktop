import { lazy, Suspense } from 'react'

import { AGENT_HOMES_CLOUD_ONLY } from '../../shared/agent-home-cloud-only'
import type { MatrixAgentHomeBridge, MatrixAgentHomeView, MatrixAgentView } from '../../shared/matrix'

import { AgentPlaceIcon, useAgentPlace } from './agent-place-icon'

const LazyMatrixAgentHomeRow = lazy(() =>
  import('./agent-home-control').then(module => ({ default: module.MatrixAgentHomeRow }))
)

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
    <Suspense fallback={<AgentPlaceIcon labelId={labelId} place={place} />}>
      <LazyMatrixAgentHomeRow
        agentName={agent.name}
        agentPrincipal={agent.principal}
        bridge={bridge}
        cloudOnly={cloudOnly}
        display="icon"
        place={place}
        view={agent.home}
      />
    </Suspense>
  ) : (
    <AgentPlaceIcon labelId={labelId} place={place} />
  )
}
