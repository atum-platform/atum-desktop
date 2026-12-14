import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

import { z } from 'zod'

import { ACCOUNT_PLAN_PROVIDERS, type AccountPlanProvider } from '../plan-providers'
import { readJson, writeFileDurably } from '../session/files'

import type { WorkLivenessState, WorkSubscriptionReport } from './plan-contract'
import { deviceServiceCall, type DeviceServicePlatformOptions, reportSubscription, reportWorkHeartbeat } from './platform'

type Capability = Pick<WorkSubscriptionReport, 'state' | 'models'>
export type PlanCapabilities = Partial<Record<AccountPlanProvider, Capability>>

const REFRESH_MS = 60 * 60_000
const disconnected = { state: 'disconnected' } as const
const routeEpoch = z.number().int().min(1).max(999_999_999)
const deviceList = z.object({
  deviceServices: z.array(z.object({
    deviceServiceId: z.string(),
    enrollmentEpoch: z.number().int().positive().optional(),
    work: z.object({ gateId: z.object({ accountId: z.string(), deviceServiceId: z.string(), routeEpoch }) }).optional()
  }))
})

export interface PlanFactTarget {
  account: { key: string; root: string; accountId: string }
  deviceServiceId: string
  enrollmentEpoch?: number
  platform: DeviceServicePlatformOptions
  home: string
}

// Read only upgrade metadata. The historical ledger, receipts and thread database remain on disk.
function legacyState(root: string) {
  const path = join(root, 'work', 'gate', 'ledger.sqlite')

  if (!existsSync(path)) {return { enabled: true, epoch: 1 }}

  const db = new DatabaseSync(path, { readOnly: true })

  try {
    const get = db.prepare('SELECT v FROM meta WHERE k = ?')

    return {
      enabled: get.get('plan_fact_reporting')?.v !== 'off',
      epoch: routeEpoch.safeParse(Number(get.get('route_epoch')?.v)).data ?? 1
    }
  } finally {
    db.close()
  }
}

export class WorkPlanFacts {
  private readonly reported = new Map<AccountPlanProvider, Capability & { at: number }>()
  private readonly pending = new Map<AccountPlanProvider, Promise<void>>()
  private enrollment?: { epoch: number | undefined; ready: Promise<void> }
  private repair?: Promise<void>
  private route?: { epoch: number }
  private observedAt = 0
  private heartbeatUnsupported = false
  private readonly path: string
  private readonly state: { enabled: boolean; epoch: number }

  constructor(root: string, private readonly log?: (line: string) => void) {
    this.path = join(root, 'work', 'plan-fact-reporting.json')
    this.state = legacyState(root)
    const journalEpoch = readJson(join(root, 'work', 'personal-route-journal.json'))

    if (journalEpoch && typeof journalEpoch === 'object' && 'routeEpoch' in journalEpoch) {
      const parsedEpoch = routeEpoch.safeParse((journalEpoch as { routeEpoch?: unknown }).routeEpoch)

      if (parsedEpoch.success && parsedEpoch.data > this.state.epoch) {
        this.state.epoch = parsedEpoch.data
      }
    }

    const saved = readJson(this.path)

    if (typeof saved === 'boolean') {this.state.enabled = saved}
  }

  enabled(): boolean {return this.state.enabled}

  routeEpoch(): number {return this.route?.epoch ?? this.state.epoch}

  /** Advance local route epoch after a verified Personal acceptance floor drain (§4.4). */
  setRouteEpoch(nextEpoch: number): void {
    const parsed = routeEpoch.safeParse(nextEpoch)

    if (!parsed.success) {return}

    const merged = Math.max(this.route?.epoch ?? this.state.epoch, parsed.data)
    this.state.epoch = merged
    this.route = { epoch: merged }
  }

  /**
   * Emit a lightweight `work_heartbeat` (`0606_work_liveness_and_bootstrap.sql`) bound to this Mac's
   * active enrollment and route epoch. Repairs route epoch once on 404/409, and gracefully backs off
   * on pre-Slice-1 Shells that reject unknown `work_heartbeat` with HTTP 400.
   */
  async heartbeat(target: PlanFactTarget, tunnelState: WorkLivenessState, avgRttMs?: number): Promise<boolean> {
    if (this.heartbeatUnsupported) {return false}
    if (!this.enabled() && tunnelState === 'online') {return false}

    const { account: { accountId }, deviceServiceId, platform } = target
    const call = deviceServiceCall(platform)
    const route = this.route
    const send = () => reportWorkHeartbeat(call, {
      deviceServiceId,
      accountId,
      routeEpoch: this.route?.epoch ?? this.state.epoch,
      tunnelState,
      ...(avgRttMs !== undefined && Number.isFinite(avgRttMs)
        ? { avgRttMs: Math.max(0, Math.min(600_000, Math.round(avgRttMs))) }
        : {})
    })

    try {
      await send().catch(async error => {
        const status = (error as { status?: number; code?: unknown } | null)?.status
        const code = (error as { code?: unknown } | null)?.code

        if (status === 400) {
          this.heartbeatUnsupported = true

          return
        }

        // A metadata-only repair can never substitute for the Personal acceptance floor drain-then-accept sequence (§4.4).
        if (code === 'fresh_acceptance_required') {throw error}
        if (status !== 404 && status !== 409) {throw error}

        if (this.route === route) {
          this.repair ??= this.enroll(target, call).finally(() => {this.repair = undefined})
          await this.repair
        }

        await send()
      })

      return !this.heartbeatUnsupported
    } catch (error) {
      const status = (error as { status?: number } | null)?.status
      const reason = typeof status === 'number' ? `registry_${status}` : 'registry_request_failed'
      this.log?.(`[atum-work] heartbeat state=${tunnelState} report=${reason}`)

      return false
    }
  }

  /**
   * Report this Mac's plans. Resolves true when the platform acknowledged a fact that differs from the last one it acknowledged
   * here (a sign-in change, a new model list, or a first report). A skipped or periodic repeat resolves false.
   */
  refresh(target: PlanFactTarget, read: () => Promise<PlanCapabilities>, provider?: AccountPlanProvider): Promise<boolean> {
    let capabilities: Promise<PlanCapabilities> | undefined

    return this.report(target, provider ? [provider] : ACCOUNT_PLAN_PROVIDERS, async plan =>
      this.enabled() ? (await (capabilities ??= read()))[plan] : disconnected)
  }

  setEnabled(enabled: boolean): void {
    // Persist the opt-out before waiting on in-flight reports. A crash cannot resume publication.
    writeFileDurably(this.path, JSON.stringify(enabled))
    this.state.enabled = enabled
  }

  async withdraw(target: PlanFactTarget): Promise<void> {
    await this.report(target, ACCOUNT_PLAN_PROVIDERS, () => disconnected, true)
  }

  private async report(target: PlanFactTarget, providers: readonly AccountPlanProvider[],
    read: (provider: AccountPlanProvider) => Capability | Promise<Capability | undefined>, force = false): Promise<boolean> {
    if (this.enrollment?.epoch !== target.enrollmentEpoch || !this.enrollment) {
      // Drain the prior enrollment before clearing its acknowledgements or starting a new one.
      const ready = Promise.all(this.pending.values()).then(() => {this.reported.clear()})
      this.enrollment = { epoch: target.enrollmentEpoch, ready }
    }

    // An explicit withdrawal stays behind all reports, and new reports stay behind it.
    const ready = force ? Promise.all([this.enrollment.ready, ...this.pending.values()]) : this.enrollment.ready
    const batch = Promise.allSettled(providers.map(provider => {
      const next = Promise.all([ready, this.pending.get(provider)]).then(async () => {
        const capability = await read(provider)

        return capability ? this.send(target, provider, capability, force) : false
      })
      const settled = next.catch(() => undefined).finally(() => {
        if (this.pending.get(provider) === settled) {this.pending.delete(provider)}
      })
      this.pending.set(provider, settled)

      return next
    }))

    if (force) {this.enrollment.ready = batch.then(() => undefined)}
    const results = await batch

    const changed = results.some(result => result.status === 'fulfilled' && result.value)

    // A sibling provider's refusal must not swallow another plan's landed change: the window still has to re-read
    // (REQ-RELAY-CHIP-AFTER-REAUTH). The refused plan is not recorded, so the next beat sends it again; send() logged it.
    if (results.some(result => result.status === 'rejected') && (force || !changed)) {
      throw new Error('work_plan_fact_report_failed')
    }

    return changed
  }

  private async send(target: PlanFactTarget, provider: AccountPlanProvider, capability: Capability, force: boolean): Promise<boolean> {
    const last = this.reported.get(provider)
    if (!force && last?.state === capability.state && Date.now() - last.at < REFRESH_MS &&
        (capability.models === undefined || JSON.stringify(last.models) === JSON.stringify(capability.models))) {return false}

    const changed = !last || last.state !== capability.state ||
      (capability.models !== undefined && JSON.stringify(last.models) !== JSON.stringify(capability.models))

    const { account: { accountId }, deviceServiceId, platform } = target
    const call = deviceServiceCall(platform)
    const at = this.observedAt = Math.max(Date.now(), this.observedAt + 1)
    const route = this.route
    const send = () => reportSubscription(call, {
      deviceServiceId, accountId, routeEpoch: this.route?.epoch ?? this.state.epoch, provider, observedAt: at, ...capability
    })

    try {
      await send().catch(async error => {
        const status = (error as { status?: number; code?: unknown }).status
        const code = (error as { code?: unknown }).code

        // A metadata-only repair can never substitute for the Personal acceptance floor drain-then-accept sequence (§4.4).
        if (code === 'fresh_acceptance_required') {throw error}
        if (status !== 404 && status !== 409) {throw error}

        // Reuse a concurrent repair, even if it resolved the same route epoch.
        if (this.route === route) {
          this.repair ??= this.enroll(target, call).finally(() => {this.repair = undefined})
          await this.repair
        }
        await send()
      })
      this.reported.set(provider, {
        ...capability, at,
        models: capability.state === 'connected' ? capability.models ?? last?.models : undefined
      })

      return changed
    } catch (error) {
      const status = (error as { status?: number } | null)?.status
      const reason = typeof status === 'number' ? `registry_${status}` : 'registry_request_failed'
      this.log?.(`[atum-work] plan=${provider} state=${capability.state} report=${reason}`)
      throw error
    }
  }

  private async enroll(target: PlanFactTarget, call: ReturnType<typeof deviceServiceCall>) {
    const { account, deviceServiceId, home, platform } = target
    const doFetch = platform.fetch ?? fetch
    const readDevices = (bearer: string) => doFetch(platform.endpoint, {
      redirect: 'error', headers: { authorization: `Bearer ${bearer}` }, signal: AbortSignal.timeout(20_000)
    })
    const initialBearer = await platform.bearer()
    let reply = await readDevices(initialBearer)

    if (reply.status === 401) {
      await reply.body?.cancel().catch(() => undefined)
      reply = await readDevices(await platform.bearer({ forceRefresh: true, refused: initialBearer }))
    }

    if (!reply.ok) {throw new Error('work_plan_fact_device_read_failed')}

    const device = deviceList.parse(await reply.json()).deviceServices.find(row => row.deviceServiceId === deviceServiceId)
    const id = device?.work?.gateId

    if (!device || (target.enrollmentEpoch !== undefined && device.enrollmentEpoch !== target.enrollmentEpoch) ||
        (id && (id.deviceServiceId !== deviceServiceId || id.accountId !== account.accountId))) {
      throw new Error('work_device_changed')
    }
    const epoch = Math.max(this.route?.epoch ?? this.state.epoch, id?.routeEpoch ?? 1)
    // The current platform enrollment schema requires the old address shape. No socket or grant is created here.
    const socketPath = join(home, '.atum', 'w', createHash('sha256').update(account.key).digest('hex').slice(0, 12), 'g')
    const receipt = z.object({ deviceServiceId: z.string(), work: z.unknown() }).parse(await call('work_enroll', {
      deviceServiceId, socketPath, gateId: { deviceServiceId, accountId: account.accountId, routeEpoch: epoch }
    }))

    if (receipt.deviceServiceId !== deviceServiceId) {throw new Error('work_device_changed')}
    this.route = { epoch }
  }
}
