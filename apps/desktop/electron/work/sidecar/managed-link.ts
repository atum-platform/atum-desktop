import { setTimeout as delay } from 'node:timers/promises'

import { ensureConnectMcpUrl } from '../surface/connect-endpoint'
import { withLoopbackTimeout } from '../surface/provider-config'

import type { SecretStore } from './t3-mcp-session'

export type ManagedLinkConsumer = 'mcp' | 'phone'

/** Retain the existing SecretStore key so already-linked Work homes keep their custody across upgrades. */
export const MANAGED_LINK_STORE_KEY = 't3-mcp-desktop-link'

const INITIAL_LINK_RETRY_DELAYS_MS = [1_000, 2_000, 5_000]
const FIRST_LINK_RETRY_MS = 2 * 60_000
const MAX_LINK_RETRY_MS = 30 * 60_000
const LOOPBACK_ORIGIN_RE = /^http:\/\/127\.0\.0\.1:[1-9][0-9]{0,4}$/u
const TUNNEL_HOSTNAME_RE = /^[a-z0-9][a-z0-9.-]{0,251}[a-z0-9]$/iu

export interface ManagedLinkEndpoint {
  /** Base tunnel origin (`https://<tunnelHostname>`), used for phone door statements. */
  tunnelOrigin: string
  /** MCP endpoint URL (`https://<tunnelHostname>/mcp`), used for cloud MCP publication. */
  mcpUrl: string
}

export interface ManagedLinkAcquireTarget {
  accountKey: string
  store: SecretStore
  workOrigin: string
  ownerFetch: typeof fetch
  assertion(): Promise<string>
  current(): boolean
  signal: AbortSignal
  disconnect?(): Promise<void>
}

export interface ManagedLinkReleaseOptions {
  accountKey: string
  /** Invoked ONLY when no consumer (`mcp` or `phone`) still holds the managed link for this account. */
  onNoHolders?(): Promise<void> | void
}

/**
 * Shared managed-link owner factored out of `WorkT3McpPublication` (§7.1, D-RD7).
 *
 * Either consumer (`mcp` publication or `phone` access) may hold the managed tunnel link;
 * the link is released only when neither consumer needs it. Generic Connect client access
 * stays OFF (`ensureConnectMcpUrl` requests managed tunnels only).
 */
export class WorkManagedLinkOwner {
  private readonly holdersByAccount = new Map<string, Set<ManagedLinkConsumer>>()
  private linkRetry?: { accountKey: string; delay: number; at: number }

  constructor(
    private readonly request: typeof fetch = fetch,
    private readonly now: () => number = Date.now
  ) {}

  /** Register `consumer` as holding the managed link and ensure/read the tunnel endpoint. */
  async hold(
    consumer: ManagedLinkConsumer,
    target: ManagedLinkAcquireTarget
  ): Promise<ManagedLinkEndpoint | undefined> {
    if (!target.current() || target.signal.aborted) {
      return undefined
    }

    const { accountKey, store, workOrigin, ownerFetch, assertion, signal, current } = target
    const retry = this.linkRetry?.accountKey === accountKey ? this.linkRetry : undefined
    let attemptedLink = false

    const ensureUrl = () =>
      ensureConnectMcpUrl({
        origin: workOrigin,
        ownerFetch,
        relayFetch: this.request,
        assertion,
        signal,
        current,
        canLink: () => {
          attemptedLink = !store.get(MANAGED_LINK_STORE_KEY) && (!retry || this.now() >= retry.at)

          return attemptedLink
        },
        rememberLink: () => store.set(MANAGED_LINK_STORE_KEY, 'linked'),
        disconnect: async () => {
          if (!current()) {
            return
          }

          await target.disconnect?.()
        }
      })

    let connectUrl: string | undefined
    const initialLinkWaits = retry ? [] : INITIAL_LINK_RETRY_DELAYS_MS

    for (const wait of [...initialLinkWaits, undefined]) {
      try {
        connectUrl = await ensureUrl()

        break
      } catch (error) {
        if (!attemptedLink || !current() || store.get(MANAGED_LINK_STORE_KEY)) {
          throw error
        }

        if (wait === undefined) {
          const cooldown = retry ? Math.min(retry.delay * 2, MAX_LINK_RETRY_MS) : FIRST_LINK_RETRY_MS
          this.linkRetry = { accountKey, delay: cooldown, at: this.now() + cooldown }
          throw error
        }

        await delay(wait, undefined, { signal })

        if (!current()) {
          return undefined
        }
      }
    }

    if (attemptedLink || connectUrl) {
      this.linkRetry = undefined
    }

    if (!connectUrl || !current()) {
      return undefined
    }

    this.addHolder(accountKey, consumer)
    const parsed = new URL(connectUrl)

    return {
      tunnelOrigin: parsed.origin,
      mcpUrl: parsed.href
    }
  }

  /**
   * Release `consumer`'s hold on the managed link for `accountKey`.
   * Returns `true` (and runs `onNoHolders`) ONLY when no other consumer still holds the link.
   */
  async release(consumer: ManagedLinkConsumer, options: ManagedLinkReleaseOptions): Promise<boolean> {
    const holders = this.holdersByAccount.get(options.accountKey)

    if (holders) {
      holders.delete(consumer)

      if (holders.size > 0) {
        return false
      }

      this.holdersByAccount.delete(options.accountKey)
    }

    await options.onNoHolders?.()

    return true
  }

  /** Force-release all holders for an account (e.g. sign-out, unlink, device revoke, Work off). */
  async releaseAll(accountKey: string, onRelease?: () => Promise<void> | void): Promise<void> {
    this.holdersByAccount.delete(accountKey)
    await onRelease?.()
  }

  isHeld(accountKey: string, consumer?: ManagedLinkConsumer): boolean {
    const holders = this.holdersByAccount.get(accountKey)

    if (!holders || holders.size === 0) {
      return false
    }

    return consumer ? holders.has(consumer) : true
  }

  holders(accountKey: string): readonly ManagedLinkConsumer[] {
    const holders = this.holdersByAccount.get(accountKey)

    return holders ? [...holders].sort() : []
  }

  allowConnectLink(accountKey: string, store: SecretStore): void {
    store.delete(MANAGED_LINK_STORE_KEY)

    if (this.linkRetry?.accountKey === accountKey) {
      this.linkRetry = undefined
    }
  }

  resetBackoff(accountKey?: string): void {
    if (!accountKey || this.linkRetry?.accountKey === accountKey) {
      this.linkRetry = undefined
    }
  }

  /**
   * Read an already-linked managed tunnel origin from `GET {origin}/api/connect/link-state`
   * without running link setup (§7.1 normal start & §14.2 already-linked host).
   */
  async readExistingTunnelOrigin(input: {
    origin: string
    ownerFetch: typeof fetch
    current(): boolean
    signal: AbortSignal
  }): Promise<string | undefined> {
    const { origin, ownerFetch, current, signal } = input

    if (!LOOPBACK_ORIGIN_RE.test(origin) || !current() || signal.aborted) {
      return undefined
    }

    const response = await ownerFetch(`${origin}/api/connect/link-state`, {
      credentials: 'include',
      redirect: 'error',
      signal: withLoopbackTimeout(signal, 5_000)
    })

    if (!current() || signal.aborted || !response.ok) {
      return undefined
    }

    const state = (await response.json()) as {
      linked?: unknown
      linkRevoked?: unknown
      tunnelHostname?: unknown
    }

    if (
      state.linked !== true ||
      state.linkRevoked === true ||
      typeof state.tunnelHostname !== 'string' ||
      !TUNNEL_HOSTNAME_RE.test(state.tunnelHostname)
    ) {
      return undefined
    }

    return `https://${state.tunnelHostname.toLowerCase()}`
  }

  private addHolder(accountKey: string, consumer: ManagedLinkConsumer): void {
    let set = this.holdersByAccount.get(accountKey)

    if (!set) {
      set = new Set<ManagedLinkConsumer>()
      this.holdersByAccount.set(accountKey, set)
    }

    set.add(consumer)
  }
}
