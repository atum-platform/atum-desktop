import type { MatrixHermesActivitySnapshot } from '../../../shared/matrix-hermes-activity'

/** A tool that drives the agent's screen: its browser, or its whole desktop. */
export function agentScreenTool(name: string): boolean {
  return /^browser_[a-z0-9_]+$/u.test(name) || /^computer_use(?:_[a-z0-9_]+)?$/u.test(name)
}

/** A local run is using its screen, so Watch can offer it. The Screen itself never opens on its own. */
export function agentScreenNativeRunning(
  activity: Pick<MatrixHermesActivitySnapshot, 'state' | 'tools'> | undefined
): boolean {
  return activity?.state === 'running' && activity.tools.some(tool => agentScreenTool(tool.name))
}
