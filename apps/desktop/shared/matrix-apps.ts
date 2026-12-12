/**
 * Public Matrix app-link state. This crosses the main/renderer bridge, so it
 * deliberately excludes the loopback URI, initiation id, and return code.
 */
export interface MatrixAppConnection {
  state: 'never_linked' | 'linked' | 'unlinked'
  connectionRequired: boolean
  available: boolean
  readiness: 'not_linked' | 'pending' | 'ready' | 'unavailable'
  cleanup?: 'pending' | 'complete' | 'unconfirmed'
}

/** A per-app, display-only view of the native linking lifetime. */
export interface MatrixAppConnectionState {
  phase: 'idle' | 'opening' | 'waiting' | 'confirm' | 'confirming' | 'failed'
  connection?: MatrixAppConnection
  /** Deliberately coarse: authority and callback details stay in main. */
  error?: 'unavailable' | 'timed_out'
}

/** What the disconnect POST itself said about Atum's executor sessions for the app. */
export type MatrixAppProxyCleanup = 'complete' | 'pending' | 'unconfirmed'

/**
 * The outcome of one Disconnect, as four separate facts (account-settings plan R3-B1). None of
 * them stands in for another: a delivered provider receipt says nothing about Atum's own sessions,
 * and a later successful connection read never confirms cleanup the POST did not confirm.
 *
 * - `unlink`: the POST answer. Only a parsed `unlinked` / `never_linked` confirms the unlink;
 *   anything else (timeout, error, lost or unreadable answer) is `unknown`, never "not done".
 * - `receipt`: the provider's `link.unlinked` delivery, from the post-mutation connection read.
 * - `proxyCleanup`: the POST's executor-session drain. `not_reported` when a confirmed answer
 *   carried no drain (the platform has no proxy sessions to close); `unknown` without a parsed answer.
 * - `localCleanup`: this Mac's own app views and participant closure.
 *
 * `connection` is the post-mutation read itself (null when it failed): the observed state only.
 */
export interface MatrixAppDisconnectResult {
  unlink: 'unlinked' | 'never_linked' | 'unknown'
  receipt: MatrixAppProxyCleanup | 'not_applicable' | 'unknown'
  proxyCleanup: MatrixAppProxyCleanup | 'not_reported' | 'unknown'
  localCleanup: 'complete' | 'unconfirmed'
  connection: MatrixAppConnection | null
}
