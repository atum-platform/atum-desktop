import {
  isWorkRelayPriorityRevision,
  parseWorkRelayDeviceOrder,
  parseWorkRelayPriority,
  type WorkRelayPriority,
  workRelayPriorityFailure,
  type WorkRelayPriorityResult
} from '../../../shared/matrix-work-priority'

import type { deviceServiceCall } from './platform'

export const RELAY_PRIORITY_REFRESH_MS = 30_000
/** Ranks only sort rows that show anyway, so a slow read never holds a Mac list back for long. */
export const RELAY_PRIORITY_WAIT_MS = 2_500

export interface RelayPriorityOptions {
  /** The signed-in account and generation. Nothing read under one is ever an answer for another. */
  scope(): string | undefined
  /** The owner-authenticated device-services call for the current account. */
  call(): ReturnType<typeof deviceServiceCall> | undefined
  /** This Mac saved a new order. */
  onSaved?(): void
  now?(): number
  waitMs?: number
}

function failure(error: unknown): WorkRelayPriorityResult {
  const { status, code } = (error instanceof Error ? error : {}) as { status?: unknown; code?: unknown }

  // The Work floor also answers 409. That is this Mac's custody, not a newer order.
  if (status === 409 && code === 'fresh_acceptance_required') {return workRelayPriorityFailure(503)}

  return workRelayPriorityFailure(status === 400 || status === 403 || status === 409 ? status : 503)
}

/** The owner's Mac order: the window's read and compare-and-set, and the last confirmed order for ranking rows. */
export class RelayPriority {
  private known?: { scope: string; at: number; value: WorkRelayPriority }
  private pending?: { scope: string; read: Promise<WorkRelayPriorityResult> }

  constructor(private readonly options: RelayPriorityOptions) {}

  private now(): number {
    return this.options.now?.() ?? Date.now()
  }

  private keep(scope: string, value: WorkRelayPriority): void {
    // A read that began before a save can finish after it.
    if (this.known?.scope === scope && this.known.value.revision > value.revision) {return}
    this.known = { scope, at: this.now(), value }
  }

  private async run(
    operation: string, body: Record<string, unknown>, accept: (value: WorkRelayPriority) => boolean
  ): Promise<WorkRelayPriorityResult> {
    const scope = this.options.scope()
    const call = scope === undefined ? undefined : this.options.call()

    if (scope === undefined || !call) {return workRelayPriorityFailure(503)}

    try {
      const value = parseWorkRelayPriority(await call(operation, body))

      if (this.options.scope() !== scope || !value || !accept(value)) {return workRelayPriorityFailure(503)}
      this.keep(scope, value)

      return { ok: true, ...value }
    } catch (error) {
      if (this.options.scope() !== scope) {return workRelayPriorityFailure(503)}
      const result = failure(error)

      // No longer this owner's to see: ranks must not outlive the refusal.
      if (result.ok === false && result.status === 403) {this.known = undefined}

      return result
    }
  }

  read(): Promise<WorkRelayPriorityResult> {
    return this.run('work_relay_priority_read', {}, () => true)
  }

  async set(expectedRevision: number, order: readonly string[]): Promise<WorkRelayPriorityResult> {
    const deviceOrder = parseWorkRelayDeviceOrder(order)

    if (!deviceOrder || !isWorkRelayPriorityRevision(expectedRevision)) {return workRelayPriorityFailure(400)}

    // Never retried here: after a conflict the owner reviews the newer order before saving again.
    const result = await this.run('work_relay_priority_set', { expectedRevision, deviceOrder }, value =>
      // Saving the order the platform already holds keeps its revision.
      value.revision >= expectedRevision && value.deviceOrder.length === deviceOrder.length &&
      value.deviceOrder.every((id, index) => id === deviceOrder[index]))

    if (result.ok) {this.options.onSaved?.()}

    return result
  }

  /** The last order the platform confirmed for this account, refreshed as it ages. Undefined when none is known. */
  async current(): Promise<WorkRelayPriority | undefined> {
    const scope = this.options.scope()

    if (scope === undefined) {return undefined}
    const known = () => this.known?.scope === scope && this.options.scope() === scope ? this.known : undefined
    const kept = known()

    if (kept && this.now() - kept.at < RELAY_PRIORITY_REFRESH_MS) {return kept.value}

    if (this.pending?.scope !== scope) {
      const read = this.read()
      const entry = { scope, read }
      this.pending = entry
      void read.finally(() => {
        if (this.pending === entry) {this.pending = undefined}
      })
    }

    let timer: ReturnType<typeof setTimeout> | undefined
    await Promise.race([
      this.pending.read,
      new Promise<void>(resolve => {
        timer = setTimeout(resolve, this.options.waitMs ?? RELAY_PRIORITY_WAIT_MS)
        timer.unref?.()
      })
    ])
    clearTimeout(timer)

    return known()?.value
  }
}
