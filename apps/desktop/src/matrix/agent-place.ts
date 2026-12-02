import type { MatrixAgentView } from '../../shared/matrix'
import { matrixAgentAnswersInCloud } from '../../shared/matrix-agent-actions'
import type { MatrixAgentServed } from '../../shared/matrix-agent-served'
import type { WorkAgentPlans } from '../../shared/matrix-work'
import {
  type WorkRelayMachine,
  type WorkRelayMachineKind,
  workRelayMachineKind,
  type WorkRelaySelection
} from '../../shared/matrix-work-relay'

/**
 * Where an assistant is working, as the icon beside its name shows it (owner 2026-11-28): the
 * cloud, or the one Mac its turns relay through. `online: false` is that Mac while it is asleep
 * or off, drawn dimmed as the picker's machine rows draw an offline Mac. `automatic` is a Mac the
 * platform's Automatic order picked (no Mac chosen). `asleep` on the cloud says the plan's last
 * turn fell back because its Mac was asleep (its name, when one Mac was meant). `macs` is the
 * owner's Macs when nothing names one, drawn as T3's generic Mac.
 */
export type AgentPlace =
  | { kind: 'cloud'; asleep?: { name?: string } }
  | { kind: 'mac'; name: string; machine: WorkRelayMachineKind; online: boolean; automatic?: true }
  | { kind: 'macs'; online: boolean }

export interface AgentPlaceInput {
  agent: Pick<MatrixAgentView, 'answering' | 'home' | 'macRole'>
  /** The agent's plan read (`work.readAgentPlans`, agent-plans-store.ts): undefined before it settles, null when it failed. */
  plans: WorkAgentPlans | null | undefined
  /** The selection the pickers name (`agentPlansShownSelection`): a pick in flight first, then the server's. */
  selection: WorkRelaySelection | null
  /** The latest `io.atum.served` in the agent's chat (agent-turns/1.7, agent-served-store.ts): where its latest turn ran. */
  served?: MatrixAgentServed
}

function macPlace(machine: WorkRelayMachine, automatic: boolean): AgentPlace {
  return { kind: 'mac', name: machine.name, machine: machine.kind, online: machine.online, ...(automatic ? { automatic: true as const } : {}) }
}

/**
 * One rule, from state the window already holds; never a guess. In order:
 *
 * 1. An assistant whose home is a Mac (atum.agent-home/2.1 `lives`) works on that Mac.
 * 2. An assistant this Mac answers for, or one not on the cloud route: unknown (the retired local paths).
 * 3. A cloud assistant on an Atum or connected model (no plan selection) works in the cloud.
 * 4. A cloud assistant on a Mac plan works where its latest turn ran (`served`, agent-turns/1.7):
 *    the Mac that served it, or the cloud when the plan fell back while its Mac slept. A receipt
 *    from before the owner chose another Mac, or a cloud receipt once a Mac that can answer is
 *    online again, is stale and gives way to the prediction.
 * 5. With no current receipt, the prediction: the Mac the owner chose (dimmed while asleep), else
 *    the first online Mac serving the model in the platform's Automatic order (work-route/1.5
 *    `machines`, the order the agent tries them in). Never the Mac this window runs on merely
 *    because it is this one. With every serving Mac off, the only one there is, dimmed; several
 *    off are "your Macs", dimmed. A plan with no Mac list (its account read failed) is "your
 *    Macs" too: a plan always answers on a Mac.
 *
 * Until the plan read settles, or when it failed, the place is unknown and nothing is drawn.
 */
export function agentPlace({ agent, plans, selection, served }: AgentPlaceInput): AgentPlace | undefined {
  const lives = agent.home?.lives

  if (lives?.kind === 'mac') {
    const reach = agent.home?.placement?.reachability

    return { kind: 'mac', name: lives.name, machine: workRelayMachineKind(lives.name), online: reach !== 'asleep' && reach !== 'offline' }
  }

  if (!matrixAgentAnswersInCloud(agent) || !plans) {
    return undefined
  }

  if (!selection) {
    return { kind: 'cloud' }
  }

  const all = plans.machines?.[selection.plan] ?? []
  const serving = all.filter(machine => !machine.models || machine.models.includes(selection.model))
  const chosen = selection.deviceServiceId
  const automatic = !chosen
  const named = chosen ? all.find(machine => machine.id === chosen) : undefined
  const on = serving.filter(machine => machine.online)

  if (served?.place === 'mac') {
    const mac = all.find(machine => machine.id === served.deviceServiceId)

    if (mac && (automatic || mac.id === chosen)) {
      return macPlace(mac, automatic)
    }
  }

  if (served?.place === 'cloud') {
    // The plan fell back. Once the Mac meant for it can answer again, the next turn goes there.
    if (named && !named.online) {
      return { kind: 'cloud', asleep: { name: named.name } }
    }

    if (automatic && serving.length > 0 && on.length === 0) {
      return { kind: 'cloud', asleep: serving.length === 1 ? { name: serving[0]!.name } : {} }
    }
  }

  if (named) {
    return macPlace(named, false)
  }

  const mac = on[0] ?? (serving.length === 1 ? serving[0] : undefined)

  if (mac) {
    return macPlace(mac, true)
  }

  return { kind: 'macs', online: on.length > 0 || serving.length === 0 }
}
