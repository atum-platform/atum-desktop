import type { MatrixSnapshot } from '../../shared/matrix'

export function accountUsesAtumFree(agents: MatrixSnapshot['agents']): boolean {
  return agents?.some(agent => agent.modelDestinations?.choices.some(
    choice => choice.kind === 'cloud' && choice.external?.source === 'openrouter_free'
  )) ?? false
}
