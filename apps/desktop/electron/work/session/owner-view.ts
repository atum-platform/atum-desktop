import type { Session, WebContents } from 'electron'

import type { OwnerViewPort } from './pairing'
import { partitionFor } from './paths'

/** The slice of an Electron session the owner view needs. `session.fromPartition(...)` satisfies it. */
export interface OwnerSessionLike {
  cookies: { get(filter: { url: string }): Promise<{ name: string }[]> }
  fetch: Session['fetch']
  clearStorageData(): Promise<void>
  clearCache(): Promise<void>
  clearAuthCache(): Promise<void>
}

export interface OwnerWebContentsLike {
  getURL(): string
  loadURL(url: string): Promise<void>
  isDestroyed(): boolean
  close(): void
  once(event: 'destroyed', listener: () => void): unknown
  navigationHistory: { clear(): void }
}

/**
 * The real owner-view port over an Electron WebContents and the account's
 * `persist:atum-work-<key>` session. "Signed in" is read by main itself with
 * the partition's own cookies (`session.fetch`), so no script runs in the page.
 */
export function createElectronOwnerView(input: {
  contents: WebContents & OwnerWebContentsLike
  session: OwnerSessionLike
  origin: string
}): OwnerViewPort {
  const { contents, session, origin } = input

  return {
    contents,
    load: async (url, signal) => {
      signal?.throwIfAborted()
      const stop = () => {
        if (!contents.isDestroyed()) {
          contents.stop()
        }
      }

      signal?.addEventListener('abort', stop, { once: true })
      try {
        await contents.loadURL(url)
        signal?.throwIfAborted()
      } finally {
        signal?.removeEventListener('abort', stop)
      }
    },
    currentUrl: () => (contents.isDestroyed() ? '' : contents.getURL()),
    exchangePairingCredential: async (credential, signal) => {
      const response = await session.fetch(`${origin}/api/auth/browser-session`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ credential }),
        credentials: 'include',
        redirect: 'error',
        signal
      })

      await response.body?.cancel().catch(() => undefined)
      if (!response.ok) {
        throw new Error('work_pairing_exchange_failed')
      }
    },
    hasSessionCookie: async () =>
      (await session.cookies.get({ url: origin })).some(cookie => cookie.name.startsWith('t3_session_')),
    signedIn: async signal => {
      try {
        const response = await session.fetch(`${origin}/api/auth/session`, { credentials: 'include', redirect: 'error', signal })

        return response.ok && (await response.json() as { authenticated?: boolean })?.authenticated === true
      } catch {
        return false
      }
    },
    clearHistory: () => {
      if (!contents.isDestroyed()) {
        contents.navigationHistory.clear()
      }
    },
    clearPartition: async () => {
      await session.clearStorageData()
      await session.clearCache()
      await session.clearAuthCache()
    },
    close: () => {
      if (!contents.isDestroyed()) {
        contents.close()
      }
    },
    onClosed: listener => void contents.once('destroyed', listener)
  }
}

export { partitionFor }
