import { setTimeout as delay } from 'node:timers/promises'

import { type ConnectDisconnectReason, ensureConnectMcpUrl } from '../surface/connect-endpoint'
import { withLoopbackTimeout } from '../surface/provider-config'

import type { SecretStore } from './t3-mcp-session'

export type ManagedLinkConsumer = 'mcp' | 'phone' | 'company'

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
  relayFetch?: typeof fetch
  assertion(): Promise<string>
  current(): boolean
  signal: AbortSignal
  tunnelUnavailable?(): void
  disconnect?(reason?: ConnectDisconnectReason): Promise<void>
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
  private readonly pendingByAccount = new Map<string, Map<ManagedLinkConsumer, number>>()
  private readonly everLinkedByAccount = new Set<string>()
  private readonly accountEpoch = new Map<string, number>()
  private readonly consumerReleaseEpoch = new Map<string, number>()
  private readonly consumerHoldEpoch = new Map<string, number>()
  private readonly deferredCleanupByAccount = new Map<string, () => Promise<void> | void>()
  private linkRetry?: { accountKey: string; delay: number; at: number }

  constructor(
    private readonly request: typeof fetch = fetch,
    private readonly now: () => number = Date.now,
    private readonly defaultOnNoHolders?: (accountKey: string) => Promise<void> | void,
    private readonly onUnlinked?: (
      accountKey: string,
      reason: ConnectDisconnectReason,
      observer: ManagedLinkConsumer
    ) => Promise<void> | void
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
    const startAccountEpoch = this.getAccountEpoch(accountKey)
    const startConsumerEpoch = this.getConsumerReleaseEpoch(accountKey, consumer)
    const startHoldEpoch = this.getConsumerHoldEpoch(accountKey, consumer)
    const retry = this.linkRetry?.accountKey === accountKey ? this.linkRetry : undefined
    const previouslyLinked =
      Boolean(store.get(MANAGED_LINK_STORE_KEY)) ||
      this.isHeld(accountKey) ||
      this.everLinkedByAccount.has(accountKey)
    let attemptedLink = false
    let disconnected = false
    let acquired = false

    const backOff = () => {
      const cooldown = retry ? Math.min(retry.delay * 2, MAX_LINK_RETRY_MS) : FIRST_LINK_RETRY_MS
      this.linkRetry = { accountKey, delay: cooldown, at: this.now() + cooldown }
    }

    this.incrementPending(accountKey, consumer)

    try {
      const ensureUrl = () =>
        ensureConnectMcpUrl({
          origin: workOrigin,
          ownerFetch,
          relayFetch: target.relayFetch ?? this.request,
          assertion,
          signal,
          current,
          canRepairTunnel: () => {
            // Only MCP repairs a previously managed connector. Phone and company
            // consumers must not provision another tunnel while it is restarting.
            if (consumer !== 'mcp' || !previouslyLinked || !current() || signal.aborted) {return false}

            target.tunnelUnavailable?.()

            if (retry && this.now() < retry.at) {return false}

            backOff()

            return true
          },
          canLink: () => {
            attemptedLink =
              !previouslyLinked &&
              !store.get(MANAGED_LINK_STORE_KEY) &&
              !this.isHeld(accountKey) &&
              !this.everLinkedByAccount.has(accountKey) &&
              (!retry || this.now() >= retry.at)

            return attemptedLink
          },
          rememberLink: () => {
            this.everLinkedByAccount.add(accountKey)
            store.set(MANAGED_LINK_STORE_KEY, 'linked')
          },
          disconnect: async (reason = 'unlinked') => {
            if (!current()) {
              return
            }

            disconnected = true

            const isRealUnlink =
              reason === 'revoked' ||
              previouslyLinked ||
              Boolean(store.get(MANAGED_LINK_STORE_KEY)) ||
              this.isHeld(accountKey) ||
              this.everLinkedByAccount.has(accountKey)

            if (consumer === 'mcp' || isRealUnlink) {
              await target.disconnect?.(reason)
            }

            if (isRealUnlink) {
              await Promise.resolve()
                .then(() => this.onUnlinked?.(accountKey, reason, consumer))
                .catch(() => undefined)
            }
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
            backOff()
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

      const released =
        this.getAccountEpoch(accountKey) !== startAccountEpoch ||
        this.getConsumerReleaseEpoch(accountKey, consumer) !== startConsumerEpoch
      const supersededByNewerHold =
        this.getConsumerHoldEpoch(accountKey, consumer) !== startHoldEpoch

      if (!connectUrl || !current() || signal.aborted || released) {
        // A missing hostname during sleep or network loss is not a release. Dropping
        // the last holder here would POST /unlink and erase native link intent.
        if (disconnected && current() && !signal.aborted && !released && !supersededByNewerHold) {
          const hadHolder = this.isHeld(accountKey, consumer)
          this.removeHolder(accountKey, consumer)

          if (hadHolder && this.defaultOnNoHolders && !this.deferredCleanupByAccount.has(accountKey)) {
            this.deferredCleanupByAccount.set(accountKey, () => this.defaultOnNoHolders!(accountKey))
          }
        }

        return undefined
      }

      this.addHolder(accountKey, consumer)
      this.everLinkedByAccount.add(accountKey)

      if (!store.get(MANAGED_LINK_STORE_KEY)) {
        try {
          store.set(MANAGED_LINK_STORE_KEY, 'linked')
        } catch {
          // Best-effort marker write for externally linked homes.
        }
      }

      this.bumpConsumerHoldEpoch(accountKey, consumer)
      this.deferredCleanupByAccount.delete(accountKey)
      acquired = true
      const parsed = new URL(connectUrl)

      return {
        tunnelOrigin: parsed.origin,
        mcpUrl: parsed.href
      }
    } finally {
      this.decrementPending(accountKey, consumer)

      if (!acquired && !this.hasAnyHolderOrPending(accountKey)) {
        const deferred = this.deferredCleanupByAccount.get(accountKey)

        if (deferred) {
          this.deferredCleanupByAccount.delete(accountKey)
          await Promise.resolve()
            .then(() => deferred())
            .catch(() => undefined)
        }
      }
    }
  }

  /**
   * Release `consumer`'s hold on the managed link for `accountKey`.
   * Returns `true` (and runs `onNoHolders`) ONLY when no other consumer still holds or is
   * actively acquiring the link. If another consumer has an in-flight acquisition, cleanup is
   * deferred and runs only if that acquisition fails to establish a hold.
   */
  async release(consumer: ManagedLinkConsumer, options: ManagedLinkReleaseOptions): Promise<boolean> {
    const { accountKey } = options
    this.bumpConsumerReleaseEpoch(accountKey, consumer)

    const holders = this.holdersByAccount.get(accountKey)

    if (holders) {
      holders.delete(consumer)

      if (holders.size === 0) {
        this.holdersByAccount.delete(accountKey)
      }
    }

    const cleanup =
      options.onNoHolders ??
      (this.defaultOnNoHolders ? () => this.defaultOnNoHolders!(accountKey) : undefined)

    if (this.hasOtherHolder(accountKey, consumer)) {
      return false
    }

    if (this.hasOtherPending(accountKey, consumer)) {
      if (cleanup) {
        this.deferredCleanupByAccount.set(accountKey, cleanup)
      }

      return false
    }

    const finalCleanup = cleanup ?? this.deferredCleanupByAccount.get(accountKey)
    this.deferredCleanupByAccount.delete(accountKey)
    await finalCleanup?.()

    return true
  }

  /** Force-release all holders for an account (e.g. sign-out, unlink, device revoke, Work off). */
  async releaseAll(accountKey: string, onRelease?: () => Promise<void> | void): Promise<void> {
    this.bumpAccountEpoch(accountKey)
    this.holdersByAccount.delete(accountKey)
    const deferred = this.deferredCleanupByAccount.get(accountKey)
    this.deferredCleanupByAccount.delete(accountKey)
    const cleanup =
      onRelease ??
      deferred ??
      (this.defaultOnNoHolders ? () => this.defaultOnNoHolders!(accountKey) : undefined)
    await cleanup?.()
  }

  isPending(accountKey: string, consumer?: ManagedLinkConsumer): boolean {
    const pending = this.pendingByAccount.get(accountKey)

    if (!pending || pending.size === 0) {
      return false
    }

    if (consumer) {
      return (pending.get(consumer) ?? 0) > 0
    }

    return true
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
    this.everLinkedByAccount.delete(accountKey)
    store.delete(MANAGED_LINK_STORE_KEY)

    if (this.linkRetry?.accountKey === accountKey) {
      this.linkRetry = undefined
    }
  }

  /**
   * Request native Connect tunnel teardown on Work (`POST {origin}/api/connect/unlink`)
   * when no consumer (`mcp` or `phone`) still holds the managed link.
   */
  async disconnectNativeTunnel(input: {
    origin: string
    ownerFetch: typeof fetch
    signal?: AbortSignal
  }): Promise<boolean> {
    const { origin, ownerFetch } = input

    if (!LOOPBACK_ORIGIN_RE.test(origin) || input.signal?.aborted) {
      return false
    }

    const signal = input.signal ?? new AbortController().signal

    try {
      const response = await ownerFetch(`${origin}/api/connect/unlink`, {
        method: 'POST',
        credentials: 'include',
        redirect: 'error',
        signal: withLoopbackTimeout(signal, 5_000)
      })

      await response.body?.cancel().catch(() => undefined)

      return response.ok
    } catch {
      return false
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

  private removeHolder(accountKey: string, consumer: ManagedLinkConsumer): void {
    const holders = this.holdersByAccount.get(accountKey)

    if (!holders) {
      return
    }

    holders.delete(consumer)

    if (holders.size === 0) {
      this.holdersByAccount.delete(accountKey)
    }
  }

  private incrementPending(accountKey: string, consumer: ManagedLinkConsumer): void {
    let map = this.pendingByAccount.get(accountKey)

    if (!map) {
      map = new Map<ManagedLinkConsumer, number>()
      this.pendingByAccount.set(accountKey, map)
    }

    map.set(consumer, (map.get(consumer) ?? 0) + 1)
  }

  private decrementPending(accountKey: string, consumer: ManagedLinkConsumer): void {
    const map = this.pendingByAccount.get(accountKey)

    if (!map) {
      return
    }

    const next = (map.get(consumer) ?? 0) - 1

    if (next <= 0) {
      map.delete(consumer)
    } else {
      map.set(consumer, next)
    }

    if (map.size === 0) {
      this.pendingByAccount.delete(accountKey)
    }
  }

  private hasOtherHolder(accountKey: string, consumer: ManagedLinkConsumer): boolean {
    const holders = this.holdersByAccount.get(accountKey)

    if (!holders) {
      return false
    }

    for (const active of holders) {
      if (active !== consumer) {
        return true
      }
    }

    return false
  }

  private hasOtherPending(accountKey: string, consumer: ManagedLinkConsumer): boolean {
    const pending = this.pendingByAccount.get(accountKey)

    if (!pending) {
      return false
    }

    for (const [other, count] of pending.entries()) {
      if (other !== consumer && count > 0) {
        return true
      }
    }

    return false
  }

  private hasAnyHolderOrPending(accountKey: string): boolean {
    const holders = this.holdersByAccount.get(accountKey)

    if (holders && holders.size > 0) {
      return true
    }

    const pending = this.pendingByAccount.get(accountKey)

    return Boolean(pending && pending.size > 0)
  }

  private getAccountEpoch(accountKey: string): number {
    return this.accountEpoch.get(accountKey) ?? 0
  }

  private bumpAccountEpoch(accountKey: string): void {
    this.accountEpoch.set(accountKey, this.getAccountEpoch(accountKey) + 1)
  }

  private consumerKey(accountKey: string, consumer: ManagedLinkConsumer): string {
    return `${accountKey}\0${consumer}`
  }

  private getConsumerReleaseEpoch(accountKey: string, consumer: ManagedLinkConsumer): number {
    return this.consumerReleaseEpoch.get(this.consumerKey(accountKey, consumer)) ?? 0
  }

  private bumpConsumerReleaseEpoch(accountKey: string, consumer: ManagedLinkConsumer): void {
    const key = this.consumerKey(accountKey, consumer)
    this.consumerReleaseEpoch.set(key, (this.consumerReleaseEpoch.get(key) ?? 0) + 1)
  }

  private getConsumerHoldEpoch(accountKey: string, consumer: ManagedLinkConsumer): number {
    return this.consumerHoldEpoch.get(this.consumerKey(accountKey, consumer)) ?? 0
  }

  private bumpConsumerHoldEpoch(accountKey: string, consumer: ManagedLinkConsumer): void {
    const key = this.consumerKey(accountKey, consumer)
    this.consumerHoldEpoch.set(key, (this.consumerHoldEpoch.get(key) ?? 0) + 1)
  }
}
