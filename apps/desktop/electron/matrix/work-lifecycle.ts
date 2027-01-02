import { WORK_STARTUP_PLAN_READY_WAIT_MS } from '../../shared/matrix-work'
import { Serial } from '../work/session/serial'
import type { WorkSurfaceParts } from '../work/surface'

// How the Matrix composition holds Work for one signed-in account: `MatrixWorkLifecycle` binds Work to the account the
// Matrix window is signed in as (surface on, built once per account) and retires it (never merely hides it) when the
// sign-in ends or the account changes. Nothing here talks to Electron; `main-work.ts` supplies the real ports.

export interface WorkAccount {
  key: string
  generation: number
  root: string
  accountId: string
}

export interface MatrixWorkScope {
  accountKey: string
  generation: number
}

/**
 * What a Matrix sign-in gives Work as "the account": its key and generation (the Matrix account's own scope), the
 * directory this Mac keeps its Work state in, and the owner principal the platform knows it by. Undefined until both
 * the owner principal and this Mac's device enrollment exist: Work needs both identities.
 */
export function workAccountFor(input: {
  scope: MatrixWorkScope | null
  ownerPrincipal: string | undefined
  deviceServiceId: string | undefined
  rootFor(accountKey: string): string
}): WorkAccount | undefined {
  return input.deviceServiceId ? workOwnerFor(input) : undefined
}

export function workOwnerFor(input: {
  scope: MatrixWorkScope | null
  ownerPrincipal: string | undefined
  rootFor(accountKey: string): string
}): WorkAccount | undefined {
  const { scope, ownerPrincipal } = input
  if (!scope || !ownerPrincipal) {
    return undefined
  }

  return { key: scope.accountKey, generation: scope.generation, root: input.rootFor(scope.accountKey), accountId: ownerPrincipal }
}

export interface MatrixWorkLifecyclePorts {
  /** The current account's Work identity, or undefined while signed out or not yet enrolled. Read on every call. */
  account(): WorkAccount | undefined
  deviceServiceId(): string | undefined
  /** A verified first-run owner whose private runtime can start before the Mac enrolls. */
  prepareFirstRun?(current: WorkAccount | undefined): WorkAccount | undefined
  startFirstRun?(): void
  retireFirstRun?(account: WorkAccount): Promise<void>
  /** Report whether recovery started a native session, even if it never acquired a view. */
  prepare(current: () => boolean): Promise<boolean | void>
  retire(account: WorkAccount, deviceServiceId?: string): Promise<void>
  quit(): Promise<void>
  /** `WorkSurface.attach`. Called with the account's parts, or undefined to detach. */
  attach(parts: WorkSurfaceParts | undefined): void
  /** Everything one account's Work needs, built once per bound account. */
  parts(account: WorkAccount): WorkSurfaceParts
  log?(line: string): void
}

const sameAccount = (a: WorkAccount, b: WorkAccount) =>
  a.key === b.key && a.generation === b.generation && a.root === b.root && a.accountId === b.accountId

interface WorkBinding {
  account: WorkAccount
  deviceServiceId?: string
  preparing: boolean
  retiring?: boolean
}

export class MatrixWorkLifecycle {
  private readonly serial = new Serial()
  private held?: WorkBinding
  private warmExpiry?: ReturnType<typeof setTimeout>
  private revision = 0
  private quitting?: Promise<void>

  constructor(private readonly ports: MatrixWorkLifecyclePorts) {}

  blocked(): boolean {
    return Boolean(this.quitting || this.held?.retiring)
  }

  boundAccount(): WorkAccount | undefined {
    const held = this.held

    return held && !held.retiring && !held.preparing ? held.account : undefined
  }

  attached(scope: MatrixWorkScope | null): boolean {
    const bound = this.boundAccount()

    return Boolean(bound && scope && bound.key === scope.accountKey && bound.generation === scope.generation &&
      this.held?.deviceServiceId === this.ports.deviceServiceId())
  }

  preparingAccount(): WorkAccount | undefined {
    const held = this.held

    return held?.preparing && !held.retiring ? held.account : undefined
  }

  /** Invalidate even a startup still waiting for Main's owner or floor lookup. */
  generation(): number {
    return this.revision
  }

  activate(revision = this.revision): Promise<void> {
    return this.serial.run(async () => {
      if (!this.quitting && this.revision === revision) {await this.rebind(revision)}
    }).catch(error => this.ports.log?.(`[atum-work] bind_failed ${(error as Error)?.message?.slice(0, 80) ?? 'unknown'}`))
  }

  private async rebind(revision: number): Promise<void> {
    const held = this.held
    const next = this.ports.account()
    const deviceServiceId = this.ports.deviceServiceId()

    if (held) {
      const candidate = next ?? (held.preparing && this.ports.prepareFirstRun?.(held.account))

      const reusable = !held.retiring && candidate && sameAccount(held.account, candidate) &&
        (held.preparing || held.deviceServiceId === deviceServiceId)

      if (!reusable) {await this.release()}
      else if (!held.preparing || !next) {return}
    }

    if (revision !== this.revision) {return}
    if (!next) {
      if ((!held || held.preparing) && !this.ports.account()) {
        const candidate = this.ports.prepareFirstRun?.(undefined)
        if (candidate) {this.startPreparing(candidate)}
      }
      return
    }

    const current = () => {
      const now = this.ports.account()

      return revision === this.revision && !!now && sameAccount(now, next) && deviceServiceId === this.ports.deviceServiceId()
    }

    if (!current()) {return}

    const recovered = await this.ports.prepare(current)

    if (!current()) {
      // A recovered native server belongs to the original account even if its view never opened.
      if (recovered && !this.held) {
        this.held = { account: next, deviceServiceId, preparing: false, retiring: true }
        // A queued sign-out owns this cleanup. Quit alone only stops the host.

        if (revision === this.revision) {await this.release()}
      }

      return
    }

    clearTimeout(this.warmExpiry)
    this.held = { account: next, deviceServiceId, preparing: false }

    try {
      this.ports.attach(this.ports.parts(next))
    } catch (error) {
      this.detach()
      throw error
    }
  }

  private startPreparing(account: WorkAccount): void {
    const held = { account, preparing: true }
    this.held = held
    this.warmExpiry = setTimeout(() => {
      void this.serial.run(async () => {
        if (!this.quitting && this.held === held && !this.ports.account()) {await this.release()}
      }).catch(() => this.ports.log?.('[atum-work] first_run_prepare_cleanup_failed'))
    }, WORK_STARTUP_PLAN_READY_WAIT_MS).unref()
    this.ports.startFirstRun?.()
  }

  /** Synchronous, including the interval before SSH has finished disconnecting. */
  fence(deviceServiceId?: string): void {
    this.revision++
    this.detach(deviceServiceId)
  }

  private detach(deviceServiceId?: string): void {
    const held = this.held

    if (!held || held.retiring) {return}
    clearTimeout(this.warmExpiry)
    held.retiring = true
    held.deviceServiceId ??= deviceServiceId

    if (!held.preparing) {this.ports.attach(undefined)}
  }

  /** Keep the old identity private until its cleanup succeeds. A later activation retries that cleanup first. */
  private async release(): Promise<boolean> {
    const held = this.held

    if (!held) {return false}
    this.detach()

    if (held.preparing && this.ports.retireFirstRun) {await this.ports.retireFirstRun(held.account)}
    else {await this.ports.retire(held.account, held.deviceServiceId)}

    this.held = undefined

    return true
  }

  retire(deviceServiceId?: string): Promise<boolean> {
    this.fence(deviceServiceId)

    return this.serial.run(() => this.release())
  }

  /** Quit drains work already in flight. It does not revoke a signed-in owner's session. */
  quit(): Promise<void> {
    if (!this.quitting) {
      this.fence()
      this.quitting = this.serial.run(() => this.ports.quit())
    }

    return this.quitting
  }
}
