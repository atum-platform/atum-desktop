import { RETIRED_AGENT_ROOMS_RETRY_MS } from './retired-agent-rooms'

export interface PublishEffectInputs {
  closing: boolean
  identityKey: string | null
  appScopeKey: string | null
  readyKey: string | null
  selectedPrincipal: string | null
  welcomeKey: string | null
  driveAutoConnectKey: string | null
  retiredSweepKey: string | null
  now?: number
}

export interface PublishEffectPlan {
  activateScope: boolean
  activateReady: boolean
  refreshAccount: boolean
  refreshSelectedAgent: boolean
  initMacSources: boolean
  driveAutoConnect: boolean
  sweepRetiredRooms: boolean
  authOrSyncTransition: boolean
}

/**
 * Tracks domain-slice keys across main-process `publish()` calls so account-level activations,
 * model bootstrap refreshes, pet hatch recovery, source-gate initialization, and retired-room
 * sweeps only run when their actual inputs transition instead of on every chat message.
 */
export class PublishEffectTracker {
  private initialized = false
  private lastClosing = false
  private lastIdentityKey: string | null = null
  private lastAppScopeKey: string | null = null
  private lastReadyKey: string | null = null
  private lastWorkKey: string | null = null
  private lastSelectedPrincipal: string | null = null
  private lastWelcomeKey: string | null = null
  private lastDriveAutoConnectKey: string | null = null
  private lastRetiredSweepKey: string | null = null
  private lastRetiredSweepAt = 0

  workChanged(
    readyKey: string | null,
    enrollment: { state: string; deviceServiceId: string; enrollmentEpoch?: number } | null | undefined,
    firstRun: boolean
  ): boolean {
    const key = readyKey && JSON.stringify([readyKey, enrollment?.state, enrollment?.deviceServiceId,
      enrollment?.enrollmentEpoch, firstRun])
    const changed = key !== this.lastWorkKey
    this.lastWorkKey = key

    return Boolean(key && changed)
  }

  evaluate(input: PublishEffectInputs): PublishEffectPlan {
    const now = input.now ?? Date.now()
    const first = !this.initialized
    const closingChanged = first || input.closing !== this.lastClosing
    const identityChanged = first || input.identityKey !== this.lastIdentityKey
    const appScopeChanged = first || input.appScopeKey !== this.lastAppScopeKey
    const readyChanged = first || input.readyKey !== this.lastReadyKey
    const principalChanged = first || input.selectedPrincipal !== this.lastSelectedPrincipal
    const welcomeChanged = first || input.welcomeKey !== this.lastWelcomeKey
    const driveAutoConnectChanged = first || input.driveAutoConnectKey !== this.lastDriveAutoConnectKey

    const signedInActive = !input.closing && input.identityKey !== null
    const activateScope = closingChanged || identityChanged || appScopeChanged
    const activateReady = signedInActive && input.readyKey !== null && readyChanged
    const refreshAccount = signedInActive && (identityChanged || appScopeChanged || readyChanged)
    const refreshSelectedAgent =
      signedInActive &&
      input.selectedPrincipal !== null &&
      (identityChanged || appScopeChanged || principalChanged || readyChanged)
    const initMacSources = !input.closing && input.welcomeKey !== null && welcomeChanged
    const driveAutoConnect = signedInActive && input.driveAutoConnectKey !== null && driveAutoConnectChanged

    const sweepRetiredRooms =
      signedInActive &&
      input.retiredSweepKey !== null &&
      (input.retiredSweepKey !== this.lastRetiredSweepKey ||
        now - this.lastRetiredSweepAt >= RETIRED_AGENT_ROOMS_RETRY_MS)

    this.initialized = true
    this.lastClosing = input.closing
    this.lastIdentityKey = input.identityKey
    this.lastAppScopeKey = input.appScopeKey
    this.lastReadyKey = signedInActive ? input.readyKey : null
    this.lastSelectedPrincipal = signedInActive ? input.selectedPrincipal : null
    this.lastWelcomeKey = signedInActive ? input.welcomeKey : null
    this.lastDriveAutoConnectKey = signedInActive ? input.driveAutoConnectKey : null

    if (sweepRetiredRooms) {
      this.lastRetiredSweepKey = input.retiredSweepKey
      this.lastRetiredSweepAt = now
    } else if (!signedInActive || input.retiredSweepKey === null) {
      this.lastRetiredSweepKey = null
      this.lastRetiredSweepAt = 0
    }

    return {
      activateScope,
      activateReady,
      refreshAccount,
      refreshSelectedAgent,
      initMacSources,
      driveAutoConnect,
      sweepRetiredRooms,
      authOrSyncTransition: identityChanged || readyChanged
    }
  }
}

export function retiredRoomsFingerprint(
  owner: string | undefined,
  retiredUsers: readonly string[],
  rooms: readonly { id: string; membership?: string; roomType?: string; participants?: readonly { userId: string }[] }[]
): string | null {
  if (!owner || retiredUsers.length === 0) {
    return null
  }

  const retiredSorted = [...retiredUsers].sort().join(',')
  const roomParts: string[] = []

  for (const room of rooms) {
    if (room.membership !== 'join') {
      continue
    }

    const participants = (room.participants ?? []).map(member => member.userId).sort().join(',')
    roomParts.push(`${room.id}\x1f${room.roomType ?? ''}\x1f${participants}`)
  }

  return `${owner}\x1e${retiredSorted}\x1e${roomParts.join('\x1d')}`
}

export interface HostProfileLike {
  userId?: string
  displayName?: string | null
  avatarUrl?: string | null
}

export function hostProfilesEqual(a: HostProfileLike | undefined, b: HostProfileLike | undefined): boolean {
  if (a === b) {
    return true
  }

  if (!a || !b) {
    return false
  }

  return a.userId === b.userId && a.displayName === b.displayName && a.avatarUrl === b.avatarUrl
}

export function shouldPublishNonHumanHostUpdate(input: {
  readyChanged: boolean
  degradedChanged: boolean
  profileChanged: boolean
  endedTurns: boolean
  errorState: boolean
}): boolean {
  return input.readyChanged || input.degradedChanged || input.profileChanged || input.endedTurns || input.errorState
}

/**
 * Interval that only arms while `shouldRun()` is true and disarms automatically when idle.
 */
export class DemandInterval {
  private timer: ReturnType<typeof setInterval> | undefined

  constructor(
    private readonly intervalMs: number,
    private readonly onTick: () => void,
    private readonly shouldRun: () => boolean
  ) {}

  sync(): void {
    if (this.shouldRun()) {
      if (!this.timer) {
        this.timer = setInterval(() => {
          if (!this.shouldRun()) {
            this.stop()

            return
          }

          this.onTick()
        }, this.intervalMs)
        this.timer.unref?.()
      }
    } else {
      this.stop()
    }
  }

  get active(): boolean {
    return this.timer !== undefined
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer)
      this.timer = undefined
    }
  }
}

export const HEALTH_INTERVAL_IDLE_MS = 60_000
export const HEALTH_INTERVAL_RECOVERY_MS = 15_000

/**
 * Single adaptive safety-net scheduler replacing redundant 5s/15s unconditional main-process polls.
 * Runs a calm 60s steady-state cadence while online & healthy, tightens to 15s while offline or
 * reconnecting, and responds immediately to wake/online/auth transitions.
 */
export class AdaptiveHealthScheduler {
  private timer: ReturnType<typeof setTimeout> | undefined
  private stopped = false
  private scheduledMs: number | undefined

  constructor(
    private readonly options: {
      isSteadyState: () => boolean
      onBeat: () => void
      idleMs?: number
      recoveryMs?: number
    }
  ) {}

  start(): void {
    if (this.stopped) {
      return
    }

    this.arm()
  }

  notifyTransition(runNow = false): void {
    if (this.stopped) {
      return
    }

    if (runNow) {
      this.options.onBeat()
    }

    const desired = this.desiredIntervalMs()

    if (!this.timer || this.scheduledMs !== desired) {
      this.arm()
    }
  }

  get intervalMs(): number | undefined {
    return this.scheduledMs
  }

  stop(): void {
    this.stopped = true

    if (this.timer) {
      clearTimeout(this.timer)
      this.timer = undefined
    }

    this.scheduledMs = undefined
  }

  private desiredIntervalMs(): number {
    return this.options.isSteadyState()
      ? (this.options.idleMs ?? HEALTH_INTERVAL_IDLE_MS)
      : (this.options.recoveryMs ?? HEALTH_INTERVAL_RECOVERY_MS)
  }

  private arm(): void {
    if (this.stopped) {return}
    if (this.timer) {
      clearTimeout(this.timer)
    }

    const ms = this.desiredIntervalMs()
    this.scheduledMs = ms
    this.timer = setTimeout(() => {
      this.timer = undefined

      if (this.stopped) {
        return
      }

      this.options.onBeat()
      this.arm()
    }, ms)
    this.timer.unref?.()
  }
}
