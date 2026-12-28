import type { MatrixSnapshot } from '../../shared/matrix'

import { matrixSetupCooldown } from './readiness-copy'

/**
 * What an assistant's readiness asks of its chat, if anything: still starting (the window
 * opened with the person's chats while the assistant wakes up), stopped with a reason and
 * the one action that helps, or paused while the watch sees trouble. A setup waiting out a
 * platform limit is said once for the whole window (app.tsx), so not here.
 */
export function matrixLaunchNoticeKind(
  readiness: MatrixSnapshot['readiness']
): 'starting' | 'blocked' | 'degraded' | null {
  if (!readiness || readiness.phase === 'ready' || matrixSetupCooldown(readiness) !== undefined) {
    return null
  }

  return readiness.phase
}
