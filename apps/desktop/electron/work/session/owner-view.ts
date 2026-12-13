import type { Session, WebContents } from 'electron'

import type { OwnerViewPort } from './pairing'
import { clearWorkPartition, type WorkPartitionSessionLike } from './partition'
import { partitionFor } from './paths'

/** The slice of an Electron session the owner view needs. `session.fromPartition(...)` satisfies it. */
export interface OwnerSessionLike extends WorkPartitionSessionLike {
  cookies: { get(filter: { url: string }): Promise<{ name: string }[]> }
  fetch: Session['fetch']
}

export interface OwnerWebContentsLike {
  getURL(): string
  loadURL(url: string): Promise<void>
  isDestroyed(): boolean
  close(): void
  once(event: 'destroyed', listener: () => void): unknown
  navigationHistory: { clear(): void }
}

const SAFE_SESSION_ID_RE = /^[A-Za-z0-9:._-]{1,256}$/u

function parseAuthenticatedSessionId(body: unknown): string | undefined {
  if (!body || typeof body !== 'object' || (body as { authenticated?: unknown }).authenticated !== true) {
    return undefined
  }

  const record = body as {
    sessionId?: unknown
    session?: { id?: unknown; sessionId?: unknown }
  }

  const candidate =
    typeof record.sessionId === 'string'
      ? record.sessionId
      : typeof record.session?.sessionId === 'string'
        ? record.session.sessionId
        : typeof record.session?.id === 'string'
          ? record.session.id
          : undefined

  return candidate && SAFE_SESSION_ID_RE.test(candidate) ? candidate : undefined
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
  let lastSessionId: string | undefined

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

        if (!response.ok) {
          lastSessionId = undefined

          return false
        }

        const body = (await response.json()) as { authenticated?: unknown }

        if (body?.authenticated === true) {
          lastSessionId = parseAuthenticatedSessionId(body)

          return true
        }

        lastSessionId = undefined

        return false
      } catch {
        lastSessionId = undefined

        return false
      }
    },
    sessionId: async signal => {
      if (lastSessionId) {
        return lastSessionId
      }

      try {
        const response = await session.fetch(`${origin}/api/auth/session`, { credentials: 'include', redirect: 'error', signal })

        if (!response.ok) {
          return undefined
        }

        lastSessionId = parseAuthenticatedSessionId(await response.json())

        return lastSessionId
      } catch {
        return undefined
      }
    },
    clearHistory: () => {
      if (!contents.isDestroyed()) {
        contents.navigationHistory.clear()
      }
    },
    clearPartition: async scope => {
      lastSessionId = undefined
      await clearWorkPartition(session, scope)
    },
    close: () => {
      lastSessionId = undefined

      if (!contents.isDestroyed()) {
        contents.close()
      }
    },
    onClosed: listener => void contents.once('destroyed', listener)
  }
}

export { partitionFor }
