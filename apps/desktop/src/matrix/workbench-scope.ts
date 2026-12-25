import { ATUM_DESTINATION_RAIL_WIDTH, ATUM_ROSTER_WIDTH } from '@/lib/atum-shell-geometry'

import type { MatrixSnapshot } from '../../shared/matrix'

import { MIN_CHAT_WIDTH_BESIDE_PANEL } from './app-bots/panel-width'

/** True when opening the side panel at `panelPercent` would squeeze the chat column too narrow,
 * so the roster collapses automatically. */
export function matrixWorkbenchCrowdsRoster(windowWidth: number, panelPercent: number): boolean {
  const split = windowWidth - ATUM_DESTINATION_RAIL_WIDTH - ATUM_ROSTER_WIDTH

  return split * (1 - panelPercent / 100) < MIN_CHAT_WIDTH_BESIDE_PANEL
}

export function matrixWorkbenchScope(snapshot: MatrixSnapshot): string {
  // A local document capability is scoped by the Matrix account/device and
  // selected room. Never let a previously selected room paint while this
  // component remains mounted across navigation.
  return `${snapshot.identity?.userId ?? ''}\u0000${snapshot.identity?.deviceId ?? ''}\u0000${snapshot.roomId ?? ''}`
}
