import { createHash } from 'node:crypto'

import { FLEET_PRESENCE_ONLINE_WINDOW_MS } from '../../../../../packages/device-protocol/fleet-status'
import type { MatrixNativeSshView as NativeSshView, MatrixNativeSshSetupStep as SetupStep } from '../../../shared/matrix-native-mac'

/** Native Hermes SSH route. No device frames or tool schemas are involved. */
import { type DeviceEnrollmentRecord, DeviceRegistryError } from './enrollment'

export const REMOTE_LOGIN_SETTINGS =
  'x-apple.systempreferences:com.apple.Sharing-Settings.extension?Services_RemoteLogin'
/** Periodic `ssh_heartbeat` cadence while awake and tunnel is healthy (well inside Platform 90 s online window). */
export const NATIVE_SSH_HEARTBEAT_INTERVAL_MS = 30_000
/** Quiet backoff window when an older Shell returns HTTP 400 for `ssh_heartbeat` (pre-0647). */
export const NATIVE_SSH_HEARTBEAT_UNSUPPORTED_BACKOFF_MS = 5 * 60_000
export type {
  MatrixNativeSshStatus as NativeSshStatus,
  MatrixNativeSshView as NativeSshView
} from '../../../shared/matrix-native-mac'
export type NativeSshRequest =
  | { operation: 'ssh_prepare'; deviceServiceId: string }
  | {
      operation: 'ssh_enroll'
      deviceServiceId: string
      enrollmentEpoch: number
      host: string
      user: string
      hostKey: string
    }
  | { operation: 'ssh_revoke'; deviceServiceId: string }
  | { operation: 'ssh_authorized_keys'; deviceServiceId: string; enrollmentEpoch: number }
  | { operation: 'ssh_authorized_keys' }
  | {
      operation: 'ssh_heartbeat'
      deviceServiceId: string
      enrollmentEpoch: number
      tunnelState: 'online' | 'sleeping' | 'offline'
    }
export interface NativeSshSystem {
  ready(): Promise<{ remoteLogin: boolean; user: string; hostKey: string }>
  enableRemoteLogin(): Promise<void>
  token(id: string): Promise<string | null>
  saveToken(id: string, token: string): Promise<void>
  removeToken(id: string): Promise<void>
  start(id: string): Promise<void>
  stop(): Promise<void>
  keys(keys: string[]): Promise<void>
  /** Verifies that the launchd cloudflared tunnel job is loaded and running. */
  tunnelRunning(): Promise<boolean>
}

export function sshPublicKey(value: unknown): value is string {
  if (typeof value !== 'string' || !/^ssh-ed25519 [A-Za-z0-9+/]{68}$/.test(value)) {
    return false
  }

  const bytes = Buffer.from(value.slice(12), 'base64')

  return (
    bytes.length === 51 &&
    bytes.readUInt32BE(0) === 11 &&
    bytes.subarray(4, 15).toString() === 'ssh-ed25519' &&
    bytes.readUInt32BE(15) === 32
  )
}

// Platform default: prefix + opaque registry label + suffix; never derive from UUID.
export function nativeSshHost(value: unknown): value is string {
  return typeof value === 'string' && /^mac-[a-f0-9]{32}\.atumplatform\.com$(?![\s\S])/.test(value)
}

const tokenDigest = (token: string) => createHash('sha256').update(token).digest('hex')

const OS_CODES = new Set(['EACCES', 'EEXIST', 'EIO', 'ENOENT', 'ENOSPC', 'ENOTDIR', 'EPERM', 'EROFS', 'ETIMEDOUT'])

const SETUP_CODES = new Set([
  'invalid_device',
  'invalid_host',
  'invalid_keys',
  'invalid_prepare',
  'invalid_ssh_block',
  'invalid_ssh_key',
  'matrix_s1_authentication',
  'native_ssh_cleanup_pending',
  'native_ssh_file_failed',
  'native_ssh_route_recovery_required',
  'native_ssh_symlink',
  'tunnel_bootstrap_failed',
  'tunnel_stop_failed'
])

const REGISTRY_REASONS = new Set(['invalid', 'mac_route_unavailable', 'not_prepared'])

function savedRouteHost(settings: string | null, token: string | null): string | undefined {
  if (!settings || !token) {
    return undefined
  }

  try {
    const route = JSON.parse(settings)

    if (nativeSshHost(route?.host) && route.tokenDigest === tokenDigest(token)) {
      return route.host
    }
  } catch {
    // Invalid settings are equivalent to missing route metadata.
  }

  return undefined
}

/** Allow fixed codes only. Even a short error message or registry reason can contain a secret. */
function nativeSshFailureCode(error: unknown): string {
  if (!(error instanceof Error)) {
    return 'unknown'
  }

  if (error instanceof DeviceRegistryError && (error.status === 0 || (Number.isInteger(error.status) && error.status >= 100 && error.status <= 599))) {
    const reason = error.reason && REGISTRY_REASONS.has(error.reason) ? `_${error.reason}` : ''

    return `device_registry_${error.status}${reason}`
  }

  const code = (error as NodeJS.ErrnoException).code

  if (code && OS_CODES.has(code)) {
    return code
  }

  return SETUP_CODES.has(error.message) ? error.message : 'unknown'
}

const BEGIN = '# BEGIN ATUM MANAGED SSH KEYS'
const END = '# END ATUM MANAGED SSH KEYS'

/** Preserve all bytes outside the block; refuse ambiguous/corrupt markers. */
export function managedKeys(current: string, keys: string[], command?: (key: string) => string): string {
  if (!keys.every(sshPublicKey)) {
    throw new Error('invalid_ssh_key')
  }

  const begin = current.indexOf(BEGIN),
    end = current.indexOf(END)

  if (
    begin < 0 !== end < 0 ||
    (begin >= 0 &&
      (end < begin ||
        current.indexOf(BEGIN, begin + 1) >= 0 ||
        current.indexOf(END, end + 1) >= 0 ||
        (begin > 0 && current[begin - 1] !== '\n')))
  ) {
    throw new Error('invalid_ssh_block')
  }

  if (command && keys.some(key => /[\r\n\0]/.test(command(key)))) {
    throw new Error('invalid_ssh_key')
  }

  const block = keys.length
    ? `${BEGIN}\n${[...new Set(keys)].map(key => `no-agent-forwarding,no-port-forwarding,no-X11-forwarding${command ? `,no-user-rc,command="${command(key).replace(/"/g, '\\"')}"` : ''} ${key}`).join('\n')}\n${END}\n`
    : ''

  if (begin < 0) {
    return current + (block && current && !current.endsWith('\n') ? '\n' : '') + block
  }

  const tail = end + END.length

  if (current[tail] && current[tail] !== '\n') {
    throw new Error('invalid_ssh_block')
  }

  return current.slice(0, begin) + block + current.slice(tail + (current[tail] === '\n' ? 1 : 0))
}

export class NativeMacSsh {
  private view: NativeSshView = { status: 'tunnel_down', settingsUrl: REMOTE_LOGIN_SETTINGS }
  private chain: Promise<unknown> = Promise.resolve()
  private timer?: ReturnType<typeof setInterval>
  private heartbeatTimer?: ReturnType<typeof setInterval>
  private recoveryPending = false
  private heartbeatSeq = 0
  private heartbeatChain: Promise<void> = Promise.resolve()
  private lastOnlineHeartbeatAt = 0
  private verifiedAt?: number
  private quitting = false
  private sleeping = false
  private heartbeatUnsupportedUntil = 0
  private heartbeatUnsupportedLogged = false
  private id?: string
  private routeKey?: string
  private enrolled?: string
  private hintEnrollmentKey?: string
  private disconnected = false
  private accountScope?: string
  constructor(
    private readonly deps: {
      enrollment(): DeviceEnrollmentRecord | null
      ownerActive?(record: DeviceEnrollmentRecord): boolean
      call(body: NativeSshRequest): Promise<unknown>
      setPlanFactsEnabled?(deviceServiceId: string, enabled: boolean): Promise<void>
      /** Called when the native SSH tunnel transitions to ready/enrolled (e.g. cold boot or recovery from failure). */
      onTunnelReady?(deviceServiceId: string): void
      system: NativeSshSystem
      settings: {
        getItem(key: string): string | null
        setItem(key: string, value: string): void
      }
      /** The main log; overridden only in tests. */
      log?(line: string): void
    }
  ) {}
  private log(line: string): void {
    if (this.deps.log) {
      this.deps.log(line)
    } else {
      console.warn(`[Matrix] ${line}`)
    }
  }
  status(): NativeSshView {
    this.syncAccountScope(this.deps.enrollment())
    const acknowledged = this.hintEnrollmentKey && this.deps.settings.getItem(this.hintEnrollmentKey) === 'acknowledged'

    return {
      ...this.view,
      status: ['connected', 'set_up'].includes(this.view.status) && !acknowledged ? 'needs_full_disk_access_hint' : this.view.status
    }
  }
  /** A local disconnect takes precedence over the registry's trailing presence window. */
  isPaused(): boolean {
    this.syncAccountScope(this.deps.enrollment())

    return this.quitting || this.disconnected || this.sleeping
  }
  private matchesEnrollment(record: DeviceEnrollmentRecord): boolean {
    const current = this.deps.enrollment()

    return current?.state === 'active' && record.state === 'active' &&
      current.ownerUserId === record.ownerUserId && current.matrixDeviceId === record.matrixDeviceId &&
      current.deviceServiceId === record.deviceServiceId && current.enrollmentEpoch === record.enrollmentEpoch
  }
  private configured(record: DeviceEnrollmentRecord): boolean {
    return this.id === record.deviceServiceId && this.accountScope === `${record.ownerUserId}:${record.matrixDeviceId}` &&
      this.hintEnrollmentKey === this.enrollmentHintKey(record) && Boolean(this.enrolled) &&
      ['connected', 'set_up'].includes(this.view.status)
  }
  isHealthy(deviceServiceId?: string): boolean {
    const record = this.deps.enrollment()

    return !this.isPaused() && record?.state === 'active' && (!deviceServiceId || record.deviceServiceId === deviceServiceId) &&
      this.deps.ownerActive?.(record) !== false && this.configured(record) &&
      this.verifiedAt !== undefined && Date.now() - this.verifiedAt < FLEET_PRESENCE_ONLINE_WINDOW_MS
  }
  private stopTimers(): void {
    clearInterval(this.timer)
    this.timer = undefined
    clearInterval(this.heartbeatTimer)
    this.heartbeatTimer = undefined
  }
  private sendHeartbeat(
    tunnelState: 'online' | 'sleeping' | 'offline',
    options?: {
      record?: DeviceEnrollmentRecord | null
      periodic?: boolean
    }
  ): Promise<void> {
    if (tunnelState === 'online' && (this.quitting || this.sleeping || this.disconnected ||
      (options?.periodic && Date.now() - this.lastOnlineHeartbeatAt < NATIVE_SSH_HEARTBEAT_INTERVAL_MS / 2))) {
      return Promise.resolve()
    }

    const record = options?.record ?? this.deps.enrollment()
    const seq = ++this.heartbeatSeq
    const run = async (): Promise<void> => {
      if (seq !== this.heartbeatSeq || !record || record.state !== 'active' || this.deps.ownerActive?.(record) === false) {return}

      // Quit captures the enrollment before main synchronously drops the device.
      if (!(this.quitting && tunnelState === 'offline' && !this.deps.enrollment()) && !this.matchesEnrollment(record)) {
        return
      }

      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(record.deviceServiceId)) {
        return
      }

      if (tunnelState === 'online') {
        if (this.quitting || this.disconnected || this.sleeping || !this.configured(record)) {return}

        const [remoteLoginOk, tunnelOk] = await Promise.all([
          this.deps.system.ready().then(ready => ready.remoteLogin, () => false),
          this.deps.system.tunnelRunning().catch(() => false)
        ])

        if (seq !== this.heartbeatSeq || this.quitting || this.disconnected || this.sleeping ||
          !this.matchesEnrollment(record) || !this.configured(record) || this.deps.ownerActive?.(record) === false) {
          return
        }

        this.verifiedAt = remoteLoginOk && tunnelOk ? Date.now() : undefined
        if (this.verifiedAt === undefined) {return}
      }

      // An older server suppresses writes only. Local health must still be checked.
      if (Date.now() < this.heartbeatUnsupportedUntil) {return}

      try {
        await this.deps.call({
          operation: 'ssh_heartbeat',
          deviceServiceId: record.deviceServiceId,
          enrollmentEpoch: record.enrollmentEpoch,
          tunnelState
        })
        if (seq !== this.heartbeatSeq || !this.matchesEnrollment(record)) {return}
        this.heartbeatUnsupportedUntil = 0
        this.heartbeatUnsupportedLogged = false
        this.lastOnlineHeartbeatAt = tunnelState === 'online' ? Date.now() : 0
      } catch (error) {
        if (seq !== this.heartbeatSeq || !this.matchesEnrollment(record)) {return}
        if ((error instanceof DeviceRegistryError && [401, 403, 404, 409, 410].includes(error.status)) ||
          (error instanceof Error && error.message === 'matrix_s1_authentication')) {
          this.verifiedAt = undefined
        }
        if (error instanceof DeviceRegistryError && error.status === 400) {
          this.heartbeatUnsupportedUntil = Date.now() + NATIVE_SSH_HEARTBEAT_UNSUPPORTED_BACKOFF_MS

          if (!this.heartbeatUnsupportedLogged) {
            this.heartbeatUnsupportedLogged = true
            this.log('native-ssh heartbeat unsupported by server (HTTP 400); backing off quietly')
          }
        }
        // Best-effort heartbeat: never flip NativeMacSsh into an error state or throw.
      }
    }

    this.heartbeatChain = this.heartbeatChain.catch(() => undefined).then(run)

    return this.heartbeatChain
  }
  private serial<T>(fn: () => Promise<T>): Promise<T> {
    const result = this.chain.then(fn)
    this.chain = result.catch(() => undefined)

    return result
  }
  private syncAccountScope(record: DeviceEnrollmentRecord | null): void {
    if (!record) {
      return
    }

    const scope = `${record.ownerUserId}:${record.matrixDeviceId}`

    if (scope !== this.accountScope) {
      const saved = this.deps.settings.getItem(this.disconnectKey(scope))

      this.accountScope = scope
      this.verifiedAt = undefined
      this.enrolled = undefined
      this.hintEnrollmentKey = undefined
      this.disconnected = saved === 'off' || saved === 'cleanup_pending'
      this.heartbeatUnsupportedUntil = 0
      this.heartbeatUnsupportedLogged = false
      this.lastOnlineHeartbeatAt = 0
      this.heartbeatSeq += 1

      if (this.disconnected) {
        this.stopTimers()
        this.log(`native-ssh setup paused: ${saved === 'off' ? 'disconnected_in_settings' : 'native_ssh_cleanup_pending'}`)
      }

      if (saved === 'cleanup_pending') {
        this.view = this.cleanupPendingView()
      } else if (this.disconnected || this.view.status === 'not_connected' || this.view.reason === 'native_ssh_cleanup_pending') {
        this.view = { status: this.disconnected ? 'not_connected' : 'tunnel_down', settingsUrl: REMOTE_LOGIN_SETTINGS }
      }
    }
  }
  private disconnectKey(scope: string): string {
    return `native-ssh:connection:${scope}`
  }
  async start(explicit = false): Promise<void> {
    await this.serial(async () => {
      if (this.quitting) {return}
      const record = this.deps.enrollment()

      this.syncAccountScope(record)

      if (explicit && this.disconnected) {
        if (this.view.reason === 'native_ssh_cleanup_pending') {
          return
        }

        if (record && this.accountScope) {
          const key = this.disconnectKey(this.accountScope)

          if (this.deps.settings.getItem(key) === 'off') {
            try {
              await this.deps.setPlanFactsEnabled?.(record.deviceServiceId, true)
              this.deps.settings.setItem(key, 'on')
            } catch {
              throw new Error('native_ssh_reconnect_pending')
            }
          }
        }

        this.disconnected = false
        this.heartbeatUnsupportedUntil = 0
        this.heartbeatUnsupportedLogged = false
      }

      if (!this.disconnected && !this.quitting) {
        this.timer ??= setInterval(() => {
          void this.refresh()
        }, 60_000)
        this.timer.unref?.()
        this.heartbeatTimer ??= setInterval(() => {
          void this.sendHeartbeat('online', { periodic: true })
        }, NATIVE_SSH_HEARTBEAT_INTERVAL_MS)
        this.heartbeatTimer.unref?.()
      }
    })

    return this.refresh()
  }
  /** `powerMonitor` suspend: pause online heartbeats and emit best-effort `ssh_heartbeat(sleeping)`. */
  suspend(): void {
    if (this.quitting) {return}
    this.verifiedAt = undefined
    this.sleeping = true
    this.lastOnlineHeartbeatAt = 0
    const record = this.deps.enrollment()

    if (
      !this.disconnected &&
      record?.state === 'active' &&
      this.configured(record)
    ) {
      void this.sendHeartbeat('sleeping', { record })
    }
  }
  // Resume, unlock and network events can arrive together while setup is still offline.
  private recoverTunnel(): void {
    if (this.recoveryPending) { return }
    this.recoveryPending = true
    void this.refresh().finally(() => { this.recoveryPending = false })
  }

  /** `powerMonitor` resume/unlock-screen: clear sleep state and emit immediate verified `'online'` heartbeat or recover failed setup. */
  wake(): void {
    if (this.quitting) {return}
    const wasSleeping = this.sleeping
    this.sleeping = false

    if (this.disconnected) {
      return
    }

    if (['connected', 'set_up'].includes(this.view.status)) {
      void this.sendHeartbeat('online')
    } else if (this.view.status === 'error' || this.view.status === 'tunnel_down') {
      this.recoverTunnel()
    } else if (wasSleeping) {
      void this.sendHeartbeat('online')
    }
  }
  /** Network transitioned online: emit immediate verified `'online'` heartbeat when healthy, or recover failed tunnel immediately. */
  networkOnline(): void {
    if (this.quitting || this.sleeping || this.disconnected) {
      return
    }

    if (['connected', 'set_up'].includes(this.view.status)) {
      void this.sendHeartbeat('online')
    } else if (this.view.status === 'error' || this.view.status === 'tunnel_down') {
      this.recoverTunnel()
    }
  }
  /** App quit: stop timers and emit best-effort `ssh_heartbeat(offline)` without revoking SSH setup. */
  quit(): Promise<void> {
    if (this.quitting) {return this.heartbeatChain}
    this.quitting = true
    this.verifiedAt = undefined
    const record = this.deps.enrollment()
    const active = Boolean(
      !this.disconnected &&
      record?.state === 'active' &&
      this.configured(record)
    )

    this.stopTimers()
    this.lastOnlineHeartbeatAt = 0
    if (this.disconnected) {return this.heartbeatChain}
    this.heartbeatSeq += 1

    if (!active || !record) {
      return Promise.resolve()
    }

    return this.sendHeartbeat('offline', { record })
  }
  /** Only an explicit UI action may invoke the macOS administrator prompt. */
  enableRemoteLogin(): Promise<void> {
    return this.serial(async () => {
      try {
        await this.deps.system.enableRemoteLogin()
      } catch {
        throw new Error('native_ssh_remote_login_failed')
      }
    }).then(() => this.start(true))
  }
  fullDiskAccessHint(): NativeSshView {
    return this.status()
  }
  /** Acknowledge only the enrollment whose successful setup offered the reminder. */
  acknowledgeFullDiskAccessHint(): void {
    const record = this.deps.enrollment()

    if (
      ['connected', 'set_up'].includes(this.view.status) &&
      record?.state === 'active' &&
      this.hintEnrollmentKey === this.enrollmentHintKey(record)
    ) {
      try {
        this.deps.settings.setItem(this.hintEnrollmentKey, 'acknowledged')
      } catch {
        throw new Error('native_ssh_hint_save_failed')
      }
    }
  }
  private enrollmentHintKey(record: DeviceEnrollmentRecord): string {
    return `native-ssh:full-disk-access-hint:${record.deviceServiceId}:${record.enrollmentEpoch}`
  }
  refresh(): Promise<void> {
    let immediateHeartbeat: DeviceEnrollmentRecord | undefined

    return this.serial(async () => {
      if (this.quitting) {return}
      let step: SetupStep = 'prepare'

      try {
        const record = this.deps.enrollment()

        this.syncAccountScope(record)

        if (this.disconnected) {
          if (this.id && record && this.id !== record.deviceServiceId) {
            await this.cleanup()
          }

          return
        }

        if (!record || record.state !== 'active') {
          if (this.view.code !== 'native_ssh_enrollment_unavailable') {
            this.log('native-ssh setup waiting: native_ssh_enrollment_unavailable')
          }

          if (this.id) {
            await this.cleanup()
          } else {
            await this.deps.system.keys([])
            await this.deps.system.stop()
          }

          this.view = { status: 'error', code: 'native_ssh_enrollment_unavailable', settingsUrl: REMOTE_LOGIN_SETTINGS }

          return
        }

        if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(record.deviceServiceId)) {
          throw new Error('invalid_device')
        }

        if (this.id && this.id !== record.deviceServiceId) {
          await this.cleanup()
        }

        const stillCurrent = () => !this.quitting && !this.disconnected && this.matchesEnrollment(record)
        if (!stillCurrent()) {return}
        this.id = record.deviceServiceId

        const ready = await this.deps.system.ready()

        if (!ready.remoteLogin) {
          if (this.view.status !== 'needs_remote_login') {
            this.log('native-ssh setup waiting: remote_login_unavailable (localhost:22)')
          }

          await this.deps.system.keys([])
          await this.deps.system.stop()
          this.enrolled = undefined
          this.view = { status: 'needs_remote_login', settingsUrl: REMOTE_LOGIN_SETTINGS }

          return
        }

        // macOS login names can contain uppercase ASCII. Preserve OS spelling.
        if (!/^[A-Za-z_][A-Za-z0-9_-]{0,31}$(?![\s\S])/.test(ready.user) || !sshPublicKey(ready.hostKey)) {
          throw new Error('invalid_host')
        }

        // Bind persisted metadata to both the account/device scope and exact token.
        const routeKey = `native-ssh:route:${record.ownerUserId}:${record.matrixDeviceId}:${this.id}`
        this.routeKey = routeKey
        const token = await this.deps.system.token(this.id)
        let host = savedRouteHost(this.deps.settings.getItem(routeKey), token)

        if (!host) {
          if (token) {
            this.log('native-ssh setup refreshing stale route metadata')
            // A saved token cannot identify its owner or host. Stop its setup
            // before the authenticated, device-scoped prepare rotates the route.
            await this.deps.system.stop()
          }

          if (!stillCurrent()) {return}
          const prepared = await this.deps.call({ operation: 'ssh_prepare', deviceServiceId: this.id }) as Record<string, unknown>
          if (!stillCurrent()) {return}

          if (
            !prepared ||
            prepared.deviceServiceId !== this.id ||
            !nativeSshHost(prepared.host) ||
            typeof prepared.tunnelToken !== 'string' ||
            !/^[A-Za-z0-9+/_=.-]{1,16384}$(?![\s\S])/.test(prepared.tunnelToken)
          ) {
            throw new Error('invalid_prepare')
          }

          host = prepared.host
          this.deps.settings.setItem(routeKey, JSON.stringify({ host, tokenDigest: tokenDigest(prepared.tunnelToken) }))
          await this.deps.system.saveToken(this.id, prepared.tunnelToken)
        }

        if (!stillCurrent()) {return}
        step = 'authorized_keys'
        let rows: unknown

        try {
          rows = await this.deps.call({ operation: 'ssh_authorized_keys', deviceServiceId: this.id, enrollmentEpoch: record.enrollmentEpoch })
        } catch (error) {
          // Old Shells reject the targeted shape. Retry only that compatibility refusal.
          if (!(error instanceof DeviceRegistryError) || error.status !== 400) {throw error}
          if (!stillCurrent()) {return}
          rows = await this.deps.call({ operation: 'ssh_authorized_keys' })
        }

        // The plain platform projection is shell-only. Tolerate extra purpose rows from
        // older servers without installing their keys or destroying a working tunnel.
        if (!Array.isArray(rows)) { throw new Error('invalid_keys') }

        const shell = rows.filter(row => {
          if (row && typeof row === 'object' && row.purpose !== undefined && row.purpose !== 'shell') {
            this.log('native-ssh ignored non-shell authorized key row')

            return false
          }

          return true
        })

        if (!shell.every(row => row && sshPublicKey(row.publicKey))) { throw new Error('invalid_keys') }
        const keys = shell.map(row => row.publicKey)

        if (!stillCurrent()) {return}
        step = 'write_keys'
        await this.deps.system.keys(keys)
        if (!stillCurrent()) {return}
        step = 'start_tunnel'
        await this.deps.system.start(this.id)
        if (!stillCurrent()) {return}
        const epoch = `${this.id}:${record.enrollmentEpoch}:${host}:${ready.user}:${ready.hostKey}`
        const wasReady = this.view.status === 'set_up' || this.view.status === 'connected'
        const newlyEnrolled = this.enrolled !== epoch

        if (newlyEnrolled) {
          step = 'enroll'
          await this.deps.call({
            operation: 'ssh_enroll',
            deviceServiceId: this.id,
            enrollmentEpoch: record.enrollmentEpoch,
            host,
            user: ready.user,
            hostKey: ready.hostKey
          })
          if (!stillCurrent()) {return}
          this.enrolled = epoch
          this.verifiedAt = undefined
          this.heartbeatUnsupportedUntil = 0
          this.heartbeatUnsupportedLogged = false
          this.log('native-ssh setup registered and tunnel job started')
        }

        this.hintEnrollmentKey = this.enrollmentHintKey(record)
        this.view = {
          status: 'set_up',
          settingsUrl: REMOTE_LOGIN_SETTINGS
        }

        if (!wasReady || newlyEnrolled) {
          try {
            this.deps.onTunnelReady?.(this.id)
          } catch {
            // Best-effort liveness notification; never fail tunnel setup.
          }

          if (!this.sleeping && !this.disconnected) {
            immediateHeartbeat = record
          }
        }
      } catch (error) {
        // Never propagate HTTP/process errors: they may contain credentials.
        const code = nativeSshFailureCode(error)

        this.log(`native-ssh setup failed at ${step}: ${code}`)
        await this.deps.system.keys([]).catch(() => undefined)
        await this.deps.system.stop().catch(() => undefined)

        if (step === 'enroll' && code === 'device_registry_403_not_prepared' && this.routeKey) {
          // The registry no longer recognizes the cached host. A fresh prepare
          // on the next tick is the only way to recover the authoritative host.
          try {
            this.deps.settings.setItem(this.routeKey, 'null')
          } catch {
            this.log('native-ssh setup could not clear stale route metadata')
          }
        }

        this.enrolled = undefined
        this.view = {
          status: 'error',
          reason: 'native_ssh_setup_failed',
          step,
          code,
          settingsUrl: REMOTE_LOGIN_SETTINGS
        }
      }
    }).then(async () => {
      if (immediateHeartbeat) {
        await this.sendHeartbeat('online', { record: immediateHeartbeat })
      }
    })
  }
  private async cleanup(offline = Promise.resolve()): Promise<void> {
    const id = this.id

    const results = await Promise.allSettled([
      id ? offline.then(() => this.deps.call({ operation: 'ssh_revoke', deviceServiceId: id })) : Promise.resolve(),
      this.deps.system.stop(),
      this.deps.system.keys([]),
      Promise.resolve().then(() => {
        const record = this.deps.enrollment()
        const key = this.routeKey ?? (record && `native-ssh:route:${record.ownerUserId}:${record.matrixDeviceId}:${this.id}`)

        if (key) {
          this.deps.settings.setItem(key, 'null')
        }
      }),
      this.id ? this.deps.system.removeToken(this.id) : Promise.resolve()
    ])

    this.enrolled = undefined

    if (results.some(result => result.status === 'rejected')) {
      throw new Error('native_ssh_cleanup_pending')
    }

    this.routeKey = undefined
    this.id = undefined
  }
  private cleanupPendingView(): NativeSshView {
    return {
      status: 'error',
      reason: 'native_ssh_cleanup_pending',
      code: 'native_ssh_cleanup_pending',
      settingsUrl: REMOTE_LOGIN_SETTINGS
    }
  }
  disconnect({ accountConnection = false } = {}): Promise<void> {
    // Fence immediately, even if a slow refresh still owns the setup queue.
    const bound = this.deps.enrollment()
    this.syncAccountScope(bound)
    const active = !this.disconnected && !this.quitting && bound?.state === 'active' && this.configured(bound)
    this.disconnected = true
    this.stopTimers()
    this.verifiedAt = undefined
    this.lastOnlineHeartbeatAt = 0
    const offline = active ? this.sendHeartbeat('offline', { record: bound }) : this.heartbeatChain

    return this.serial(async () => {
      const record = this.deps.enrollment()

      if (record && (!bound || record.ownerUserId !== bound.ownerUserId || record.matrixDeviceId !== bound.matrixDeviceId ||
        record.deviceServiceId !== bound.deviceServiceId || record.enrollmentEpoch !== bound.enrollmentEpoch)) {return}

      this.disconnected = true
      this.stopTimers()
      this.id ??= record?.deviceServiceId

      try {
        const key = accountConnection && this.accountScope ? this.disconnectKey(this.accountScope) : undefined

        const results = await Promise.allSettled([
          Promise.resolve().then(() => {
            if (key) {
              this.deps.settings.setItem(key, 'cleanup_pending')
            }
          }),
          Promise.resolve().then(() => this.cleanup(offline)),
          Promise.resolve().then(() => {
            if (accountConnection && record) {
              return this.deps.setPlanFactsEnabled?.(record.deviceServiceId, false)
            }
          })
        ])

        if (results.some(result => result.status === 'rejected')) {
          throw new Error('native_ssh_cleanup_pending')
        }

        if (key) {
          this.deps.settings.setItem(key, 'off')
        }

        this.view = { status: 'not_connected', settingsUrl: REMOTE_LOGIN_SETTINGS }
      } catch {
        this.view = this.cleanupPendingView()
        throw new Error('native_ssh_cleanup_pending')
      }
    })
  }
}
