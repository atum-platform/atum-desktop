import { setTimeout as delay } from 'node:timers/promises'

import type { WebContents } from 'electron'

import { type WorkIncarnation, workPairingOrigin } from '../sidecar/process'

import type { WorkPartitionWipeScope } from './partition'
import type { PairingGrantLookup, T3AuthCli } from './t3-auth'

/**
 * What pairing needs from one Work view. `createElectronOwnerView` is the real
 * one; tests drive a fake. Every method answers from the view's own partition.
 */
export interface OwnerViewPort {
  /** The WebContents handed to `WorkHost.bindOwnerView` (isolated preload). */
  contents: WebContents
  load(url: string, signal?: AbortSignal): Promise<void>
  currentUrl(): string
  /** Exchange the startup credential through Work's browser session endpoint. */
  exchangePairingCredential(credential: string, signal: AbortSignal): Promise<void>
  /** True when the partition holds the server's owner session cookie (`t3_session_*`). */
  hasSessionCookie(): Promise<boolean>
  /** True when `/api/auth/session` answers `authenticated` with that partition's cookies. */
  signedIn(signal?: AbortSignal): Promise<boolean>
  /** Authenticated owner session ID from `/api/auth/session` (§6.7 A-7), when reported by the Work server. */
  sessionId?(signal?: AbortSignal): Promise<string | undefined>
  /** Drop the initial navigation history. */
  clearHistory(): void
  /** Wipe cookies and storage of the partition (`credentials` keeps `localStorage`; `all` clears everything). */
  clearPartition(scope: WorkPartitionWipeScope): Promise<void>
  close(): void
  /** Fires once when the view goes away for any reason (user closed it, crash, `close()`). */
  onClosed(listener: () => void): void
}

export type PairingOutcome =
  | { state: 'paired' }
  | { state: 'failed'; reason: 'grant_unavailable' | 'grant_invalid' | 'exchange_failed' | 'load_failed' | 'timeout' | 'lookup_failed' }

export interface PairingOptions {
  incarnation: WorkIncarnation
  view: OwnerViewPort
  cli: T3AuthCli
  grants: PairingGrantLookup
  signal?: AbortSignal
  timeoutMs?: number
  pollMs?: number
}

const TOKEN = /#token=([A-Za-z0-9_-]{1,512})$/u

/**
 * Exchange the startup grant in the owner partition before opening Work.
 * Confirm the cookie and native session so the first navigation is signed in.
 * If an exchange or navigation fails, revoke the grant and every session in
 * this home. A failed response may still have minted a server-side session.
 */
export async function pairOwnerView(options: PairingOptions): Promise<PairingOutcome> {
  const { incarnation, view, cli, grants } = options
  const timeoutMs = options.timeoutMs ?? 20_000
  const pollMs = options.pollMs ?? 100

  const url = incarnation.takePairingUrl()

  if (!url) {
    return { state: 'failed', reason: 'grant_unavailable' }
  }

  // Exact form, the child's own port, nothing else. The origin of the URL is
  // compared to the origin the supervisor verified for this incarnation.
  const token = TOKEN.exec(url)?.[1]

  if (!token || workPairingOrigin(url) !== incarnation.origin) {
    return { state: 'failed', reason: 'grant_invalid' }
  }

  let grantId: string | undefined

  try {
    grantId = grants.idForCredential(token)
  } catch {
    return await abandon(options, undefined, 'lookup_failed')
  }

  const deadline = AbortSignal.timeout(timeoutMs)
  const signal = options.signal ? AbortSignal.any([options.signal, deadline]) : deadline
  let failure: 'exchange_failed' | 'load_failed' = 'exchange_failed'

  try {
    signal.throwIfAborted()
    await view.exchangePairingCredential(token, signal)
    signal.throwIfAborted()

    while (!(await view.hasSessionCookie()) || !(await view.signedIn(signal))) {
      await delay(pollMs, undefined, { signal })
    }

    failure = 'load_failed'
    await view.load(`${incarnation.origin}/`, signal)
    const current = URL.parse(view.currentUrl())

    if (current?.origin === incarnation.origin && current.pathname !== '/pair' &&
        !current.href.includes('#') && !current.searchParams.has('token')) {
      view.clearHistory()

      return { state: 'paired' }
    }
  } catch {
    // Close the view and revoke any owner session the request may have minted.
  }

  return await abandon(options, grantId, signal.aborted ? 'timeout' : failure)
}

async function abandon(
  { view, cli }: PairingOptions,
  grantId: string | undefined,
  reason: Extract<PairingOutcome, { state: 'failed' }>['reason']
): Promise<PairingOutcome> {
  view.close()

  // Each step runs even when an earlier one fails: the full reset on the
  // stopped home that follows is the backstop, this is the immediate cut.
  await view.clearPartition('credentials').catch(() => undefined)

  if (grantId) {
    await cli.revokePairing(grantId).catch(() => undefined)
  }

  try {
    for (const id of await cli.sessionIds()) {
      await cli.revokeSession(id).catch(() => undefined)
    }
  } catch {
    // The reset after the restart revokes what this could not.
  }

  return { state: 'failed', reason }
}
