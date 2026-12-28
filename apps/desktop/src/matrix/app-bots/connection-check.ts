import type { AppManifest } from '../../../shared/app-view/protocol'

/** Lightweight, Zod-free mirror of `requiresPlatformConnection` in `shared/app-view/protocol.ts` (parity-tested). */
export function requiresPlatformConnection(link: AppManifest['link']): boolean {
  return link.mode === 'external_account' && link.state !== 'linked'
}
