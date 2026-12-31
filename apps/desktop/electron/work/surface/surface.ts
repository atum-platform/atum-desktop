import { constants as osConstants } from 'node:os'
import { setTimeout as delay } from 'node:timers/promises'

import type { AccountConnectionsView } from '../../../shared/account-connections'
import type { AtumPetBinding } from '../../../shared/atum-account-preferences'
import type { FirstRunLabels } from '../../../shared/first-run-labels'
import type {
  MatrixWorkGuest,
  MatrixWorkPlanConsent,
  MatrixWorkPlanConsentInput,
  MatrixWorkProjection,
  MatrixWorkViewState,
  WorkAccountConsentRecord,
  WorkAccountConsentSetInput,
  WorkAgentPlans,
  WorkAttentionSnapshot,
  WorkBandCommand,
  WorkBootstrapUpdatedEvent,
  WorkPetCatalog,
  WorkPetPublishInput,
  WorkPetView,
  WorkSettingsCloseAnswer,
  WorkSettingsInstance,
  WorkSettingsOpenOptions,
  WorkSettingsPage,
  WorkSettingsTripEnded,
  WorkSidebarSnapshot,
  WorkSurfaceModeSnapshot
} from '../../../shared/matrix-work'
import {
  isWorkSettingsTripSerial,
  parseWorkAccountConsentRecord,
  WORK_SETTINGS_INSTANCES,
  WORK_SETTINGS_PAGES,
  WORK_STARTUP_PLAN_WAIT_MS
} from '../../../shared/matrix-work'
import type { WorkRelayApprovalTarget, WorkRelayEffort, WorkRelayPendingSelection, WorkRelayPlan, WorkRelaySelection } from '../../../shared/matrix-work-relay'
import {
  classifyWorkLocalPlanFailure,
  isWorkLocalPlanActionCode,
  type WorkLocalPlan,
  type WorkLocalPlanAction,
  type WorkLocalPlanActionCode,
  type WorkLocalPlanAuthAction,
  type WorkLocalPlanStates
} from '../../../shared/work-local-plans'
import type { OwnerViewPort } from '../session/pairing'
import { safeReasonCode } from '../session/redact'
import type { OpenOwnerView } from '../session/session'
import type { WorkAccess, WorkSettingsRouteOptions, WorkSettingsRouting } from '../sidecar/host'
import type { WorkIncarnation } from '../sidecar/process'

import { isWorkBootstrapV2Enabled, type WorkConsentClient } from './platform'
import { projectWorkConsent, workPlanInstance } from './projection'

/** The parts of one signed-in account's Work. Main builds them (lanes S, R, G) and hands them over. */
export interface WorkSurfaceParts {
  relay?: {
    readPlans(principal: string, revision?: number): Promise<WorkAgentPlans | null>
    select(principal: string, model: string, plan?: WorkRelayPlan, effort?: WorkRelayEffort, expectedRevision?: number): Promise<WorkRelaySelection>
    invalidate?(): void
  }
  session: { openOwnerView(createView: (incarnation: WorkIncarnation) => Promise<OwnerViewPort>, signal: AbortSignal): Promise<OpenOwnerView> }
  /** Start the headless Work daemon immediately without creating a hidden Electron WebContentsView. */
  startHeadless?(): Promise<void>
  /** S's per-account Work off marker (§8.5). Off: nothing starts, the page says so. */
  enabled(): boolean
  /** Work's providers answered for the running server (its native plans are known). */
  plansReady?(): boolean
  /** This Work's first eligible relay publication attempt has not settled yet (`MatrixWorkProjection.publicationPending`). */
  publicationPending?(): boolean
  /** S's balance read for the Atum provider (`readModelAccess`). */
  readAccess?(): Promise<WorkAccess>
  readPlanUsage?(): Promise<MatrixWorkProjection['planLimits']>
  /** The account's legacy cloud login must be retired before opening native Codex setup. */
  prepareChatGptConnect?(): Promise<void>
  /** `atum.account-connections/1`, or this Mac's own plan facts when the registry cannot be read. */
  readConnections?(): Promise<AccountConnectionsView | null>
  /** This Mac's four first-run connections and T3's plan names (local only). */
  readPlanLabels?(): Promise<FirstRunLabels>
  readLocalPlans?(): Promise<WorkLocalPlanStates>
  setupLocalPlan?(plan: WorkLocalPlan, action: WorkLocalPlanAuthAction): Promise<WorkLocalPlanActionCode | void>
  /** The owner's consent client (gate 4b-2 & account-level consent), and this Mac's device-service id so the page can name "This Mac". */
  consent?: Pick<WorkConsentClient, 'read' | 'revoke' | 'set'> &
    Partial<Pick<WorkConsentClient, 'readAccountConsent' | 'setAccountConsent' | 'revokeAccountConsent'>>
  deviceServiceId?(): string | undefined
  eligiblePlanAgents?(): Promise<string[]>
}

export interface WorkSurfaceOptions {
  /** Whether the current startup allows a speculative open at all. */
  canPrewarm?(): boolean
  /** Override `ATUM_WORK_BOOTSTRAP_V2` check (tests or explicit config). */
  bootstrapV2?(): boolean
  /** Backoff delay (ms) for retrying failed headless Work startup (`attempt` is 0-indexed). */
  headlessRetryDelayMs?(attempt: number): number
  getSurfaceMode?(): Promise<WorkSurfaceModeSnapshot | null>
  getSidebar?(): WorkSidebarSnapshot | null
  getAttention?(): WorkAttentionSnapshot | null
  runCommand?(command: WorkBandCommand): Promise<boolean>
  openRelayApproval?(target: WorkRelayApprovalTarget): Promise<boolean>
  setSurfaceMode?(projectId: string, mode: 'work' | 'code'): Promise<void>
  /** Settings › Work in place: the entry the view was on, and whether T3's router took the page (no reload). */
  routeSettings?(page: WorkSettingsPage, options: WorkSettingsRouteOptions): Promise<WorkSettingsRouting | null>
  /** The legacy trip's Back (Work 0.1.31): the view returns to that entry inside T3's history. */
  returnToEntry?(entry: string): Promise<boolean>
  /** S2 Back: the guest's own Settings dialog closes by its own rules, or declines. Null when the runtime has no such request. */
  requestSettingsClose?(): Promise<WorkSettingsCloseAnswer | null>
  /** A trip into Work's own pages ended (S2). The window restores itself only on `closed`. */
  publishSettingsTripEnded?(event: WorkSettingsTripEnded): void
  createView(incarnation: WorkIncarnation, signal: AbortSignal, publishGuest: (guest: MatrixWorkGuest) => void): Promise<OwnerViewPort>
  publish(projection: MatrixWorkProjection | null): void
  /** Push invalidation to renderer when bootstrap, selection, plan status, or consent changes. */
  publishBootstrapUpdated?(event: WorkBootstrapUpdatedEvent): void
  /** Stable codes only: never a URL, a token or a path. */
  log?(line: string): void
  /** The owner's Work switch (§8.5): off runs the cutoff and stops the server, on lets it start again. */
  setWork?(on: boolean): Promise<void>
  /** Owner-level Work pet (REQ-PETS-TO-WORK-01 D2). */
  readPet?(): Promise<WorkPetView>
  writePet?(revision: number, pet: AtumPetBinding): Promise<WorkPetView>
  readPetCatalog?(): Promise<WorkPetCatalog>
  publishGeneratedPet?(input: WorkPetPublishInput): Promise<WorkPetView>
  beginPetVisit?(): Promise<void>
  openPetOverlay?(): Promise<void>
  notifyPetChanged?(): Promise<boolean>
}

/** A run must last this long before a crash resets the reconnect backoff (matches the sidecar). */
const HEALTHY_RUN_MS = 60_000
const PREWARM_CHECK_MS = 2_000
const HEADLESS_RETRY_BASE_MS = 15_000
const HEADLESS_RETRY_MAX_MS = 300_000
const COLD_START_RETRY_MS = 250
const COLD_START_RETRY_ERRORS = new Set([
  'work_start_failed', 'work_desktop_control_unavailable', 'work_listener_unavailable'
])

const PROTONS: Record<WorkAccess, MatrixWorkProjection['protons']> = {
  allowed: 'ok',
  empty: 'empty',
  unavailable: 'unknown'
}

type ViewPhase = 'idle' | 'starting' | 'ready' | 'unavailable'

/** The one pending Desktop-originated Work page (Settings › Work rows, plan connect, local plan Manage), opened once the view is painted. */
interface PendingSettings {
  page: WorkSettingsPage
  instance?: WorkSettingsInstance
  trip?: number
}

/**
 * A trip from the window into Work's own pages (S2, "Main owns the trip"). `pending` until the view first shows a Settings
 * route after the page was dispatched; `open` while it does; `left` once the route went off with no close report yet.
 * It ends `closed` (the guest's own finished close, in either order with the route change), `left` (the next route-on, a newer
 * navigation, the view closing) or `cancelled` (account switch, Work off, a newer navigation while pending or open, or the
 * window's rail leaving Work: `cancelSettingsTrip(serial)`). `entry` keeps the legacy Back (Work 0.1.31) working.
 */
interface SettingsTrip {
  serial: number
  /** The navigation request that carries this trip's page: cancelling the trip while it is pending invalidates it. */
  request: number
  state: 'pending' | 'open' | 'left'
  dispatched: boolean
  view?: OwnerViewPort
  entry: string | null
  closeReported: boolean
}
/**
 * One owner guest at a time, and its projection for the Matrix window.
 */
export class WorkSurface {
  private parts: WorkSurfaceParts | undefined
  private view?: OwnerViewPort
  /** The paired run remains owned here if its guest closes before the process exit is reported. */
  private pairedView?: OwnerViewPort
  private guest?: MatrixWorkGuest
  private openingGuest?: AbortController
  private prewarmTimer?: ReturnType<typeof setTimeout>
  private headlessRetryTimer?: ReturnType<typeof setTimeout>
  private headlessFailures = 0
  private recoveryTimer?: ReturnType<typeof setTimeout>
  private recovering = false
  private recoveryFailures = 0
  private phase: ViewPhase = 'idle'
  private opening: Promise<void> | undefined
  private headlessStarted = false
  private protons: MatrixWorkProjection['protons'] = 'unknown'
  private planLimits: MatrixWorkProjection['planLimits']
  private generation = 0
  private planStatusRevision = 0
  private planReadRevision = 0
  private planAccessWrites = 0
  private consentChange: Promise<unknown> | undefined
  private navigationRequest = 0
  /** One of T3's own Settings pages (provider setup included), opened once the view is painted. One record, one supersede rule. */
  private pendingSettings: PendingSettings | undefined
  /** The trip into Work's own pages the window started, if any (`SettingsTrip`). */
  private settingsTrip: SettingsTrip | undefined
  /** The view shows one of Work's own Settings routes (its navigations say so). */
  private settingsRoute = false
  /** How the live view leaves its Settings pages, once it has shown one (S2). */
  private settingsExit: 'request' | 'legacy' | undefined

  constructor(private readonly options: WorkSurfaceOptions) {}

  /** Main calls this when an account's Work is built (parts) or torn down (undefined): sign-out, switch. */
  attach(parts: WorkSurfaceParts | undefined): void {
    clearTimeout(this.prewarmTimer)
    this.cancelHeadlessRetry()
    this.planLimits = undefined
    this.cancelRecovery()
    this.generation++
    this.planReadRevision++
    this.consentChange = undefined
    this.closeView()
    this.parts = parts
    this.headlessStarted = false
    this.beginNavigation()
    this.phase = 'idle'
    this.protons = 'unknown'
    this.publish()

    if (parts) {this.schedulePrewarm(0)}
  }

  /**
   * Immediately retries a previously failed headless startup that is currently waiting in backoff
   * (e.g., on system wake or network reconnect). No-op if headless already started, never failed,
   * or a view is open or opening.
   */
  retryHeadlessIfNeeded(): void {
    const parts = this.parts

    if (!parts?.enabled() || this.headlessStarted || this.view || this.opening || this.headlessRetryTimer === undefined) {
      return
    }

    if (!this.shouldUseHeadless(parts)) {
      this.cancelHeadlessRetry()

      return
    }

    if (this.options.canPrewarm?.() === false) {
      return
    }

    this.cancelHeadlessRetry()
    this.startHeadless(parts, this.generation)
  }

  private shouldUseHeadless(parts: WorkSurfaceParts): boolean {
    return (this.options.bootstrapV2 ? this.options.bootstrapV2() : isWorkBootstrapV2Enabled()) &&
      Boolean(parts.startHeadless)
  }

  private cancelHeadlessRetry(): void {
    clearTimeout(this.headlessRetryTimer)
    this.headlessRetryTimer = undefined
    this.headlessFailures = 0
  }

  private headlessRetryDelayMs(attempt: number): number {
    return this.options.headlessRetryDelayMs?.(attempt) ??
      Math.min(HEADLESS_RETRY_MAX_MS, HEADLESS_RETRY_BASE_MS * 2 ** Math.min(attempt, 5))
  }

  private scheduleHeadlessRetry(generation: number, delayMs: number): void {
    clearTimeout(this.headlessRetryTimer)
    this.headlessRetryTimer = setTimeout(() => {
      this.headlessRetryTimer = undefined
      const parts = this.parts

      if (generation !== this.generation || !parts?.enabled() || this.headlessStarted || this.view || this.opening) {
        return
      }

      if (this.options.canPrewarm?.() === false) {
        this.scheduleHeadlessRetry(generation, PREWARM_CHECK_MS)

        return
      }

      if (!this.shouldUseHeadless(parts)) {
        return
      }

      this.startHeadless(parts, generation)
    }, delayMs)
    this.headlessRetryTimer.unref?.()
  }

  private startHeadless(parts: WorkSurfaceParts, generation: number): void {
    if (!parts.startHeadless || this.headlessStarted || this.view || this.opening || this.headlessRetryTimer !== undefined) {return}

    this.headlessStarted = true

    void parts.startHeadless().then(
      () => {
        if (generation === this.generation) {
          this.cancelHeadlessRetry()
        }
      },
      (error: unknown) => {
        if (generation !== this.generation || this.phase !== 'idle') {return}

        this.headlessStarted = false
        this.options.log?.(`[work-surface] headless_start_failed ${headlessFailureCode(error)}`)

        if (this.parts === parts && parts.enabled() && !this.headlessStarted && !this.view && !this.opening) {
          this.scheduleHeadlessRetry(generation, this.headlessRetryDelayMs(this.headlessFailures++))
        }
      }
    )
  }

  /**
   * Start the headless Work daemon immediately (0 ms, never gated on `loadavg`) while keeping
   * the heavy Electron `WebContentsView` lazy until `open()` is called. Under `ATUM_WORK_BOOTSTRAP_V2=0`
   * (or when `startHeadless` is absent), falls back to legacy hidden owner-view prewarm.
   */
  private schedulePrewarm(delayMs: number): void {
    clearTimeout(this.prewarmTimer)
    this.prewarmTimer = setTimeout(() => {
      const parts = this.parts

      if (!parts?.enabled()) {return}

      if (this.options.canPrewarm?.() === false) {
        this.schedulePrewarm(PREWARM_CHECK_MS)

        return
      }

      if (this.shouldUseHeadless(parts)) {
        this.startHeadless(parts, this.generation)

        return
      }

      void this.open()
    }, delayMs)
    this.prewarmTimer.unref?.()
  }

  /** A verified first welcome needs the catalog before the startup wait expires. */
  startForFirstRun(): void {
    const parts = this.parts

    if (this.phase === 'idle' && parts?.enabled() && this.options.canPrewarm?.() !== false) {
      clearTimeout(this.prewarmTimer)

      if (this.shouldUseHeadless(parts)) {
        this.startHeadless(parts, this.generation)

        return
      }

      void this.open()
    }
  }

  projection(): MatrixWorkProjection | null {
    const parts = this.parts

    if (!parts) {
      return null
    }

    return {
      ...(this.guest ? { guest: this.guest } : {}),
      ...(this.planLimits?.length ? { planLimits: this.planLimits } : {}),
      ...(this.planStatusRevision ? { planStatusRevision: this.planStatusRevision } : {}),
      ...(parts.plansReady ? { plansReady: parts.plansReady() } : {}),
      ...(parts.publicationPending?.() ? { publicationPending: true as const } : {}),
      ...(parts.deviceServiceId?.() ? { deviceServiceId: parts.deviceServiceId() } : {}),
      ...(this.settingsRoute && this.view ? { settingsRoute: true as const } : {}),
      ...(this.settingsExit && this.view ? { settingsExit: this.settingsExit } : {}),
      view: this.viewState(parts),
      protons: this.protons
    }
  }

  planStatusChanged(reason: WorkBootstrapUpdatedEvent['reason'] = 'plan_status', principals?: readonly string[]): void {
    this.planStatusRevision++
    this.planReadRevision++
    this.parts?.relay?.invalidate?.()
    this.publish()
    this.options.publishBootstrapUpdated?.({
      revision: this.planStatusRevision,
      ...(principals ? { principals } : {}),
      reason
    })
  }

  /** The renderer's read also refreshes the balance, so the Add Protons action follows a top-up. */
  async read(): Promise<MatrixWorkProjection | null> {
    const generation = this.generation
    const readUsage = this.parts?.readPlanUsage
    const [, limits] = await Promise.all([this.refreshProtons(), readUsage?.().catch(() => undefined)])

    if (generation === this.generation && readUsage) {
      this.planLimits = limits
      this.publish()
    }

    return this.projection()
  }

  async readAgentPlans(principal: string): Promise<WorkAgentPlans | null> {
    const generation = this.generation
    // Reads during an access change each take their own snapshot.
    const revision = this.planAccessWrites ? ++this.planReadRevision : this.planReadRevision
    const plans = await this.parts?.relay?.readPlans(principal, revision)

    return generation === this.generation ? plans ?? null : null
  }

  async selectRelay(principal: string, model: string, plan?: WorkRelayPlan, effort?: WorkRelayEffort, expectedRevision?: number): Promise<WorkRelaySelection> {
    const parts = this.parts

    if (!parts?.relay) {throw new Error('work_relay_unavailable')}

    const targetPlan: WorkRelayPlan = plan ?? 'codex'
    const pendingSelectionResult = (consentProblem: 'revoked' | 'plan_paused' | 'unavailable'): WorkRelaySelection => {
      const pendingSelection: WorkRelayPendingSelection = {
        principal,
        plan: targetPlan,
        model,
        ...(effort ? { effort } : {})
      }

      return {
        provider: 'atum-work',
        plan: targetPlan,
        model,
        ...(effort ? { effort } : {}),
        revision: 0,
        needsConsent: true,
        consentProblem,
        pendingSelection
      }
    }

    // Interactive model/effort picks check consent BEFORE calling `work_selection_set` (required
    // by `0605` for `opencode-go` and any unconsented/paused account) and NEVER silently auto-grant
    // consent behind the user's back. First run supplies an expected revision and handles its own path.
    if (expectedRevision === undefined && parts.consent) {
      const consentOutcome = await this.serializeConsent(() => this.checkRelayConsentBeforeSelect(parts, targetPlan))
        .catch((error: unknown): { needsConsent: true; consentProblem: 'unavailable' } => {
          if (error instanceof Error && error.message === 'work_account_changed') {throw error}

          this.options.log?.('[atum-work] plan_selection_consent_failed')

          return { needsConsent: true, consentProblem: 'unavailable' }
        })

      if (this.parts !== parts) {throw new Error('work_account_changed')}

      if (consentOutcome?.needsConsent) {
        return pendingSelectionResult(consentOutcome.consentProblem)
      }
    }

    try {
      const saved = await parts.relay.select(principal, model, plan, effort, expectedRevision)

      if (this.parts === parts) {
        this.planReadRevision++
        this.options.publishBootstrapUpdated?.({
          revision: this.planReadRevision,
          principals: [principal],
          reason: 'selection'
        })
      }

      return saved
    } catch (error) {
      if (this.parts !== parts) {throw new Error('work_account_changed')}

      if (expectedRevision !== undefined) {throw error}

      const explicitConsentError = isExplicitWorkConsentRequiredError(error)
      const http403 = isHttp403Error(error)

      if (!explicitConsentError && !http403) {throw error}

      if (parts.consent) {
        const rechecked = await this.serializeConsent(() => this.checkRelayConsentBeforeSelect(parts, targetPlan))
          .catch((recheckError: unknown): { needsConsent: true; consentProblem: 'revoked' | 'unavailable' } => {
            if (recheckError instanceof Error && recheckError.message === 'work_account_changed') {throw recheckError}

            return { needsConsent: true, consentProblem: explicitConsentError ? 'revoked' : 'unavailable' }
          })

        if (this.parts !== parts) {throw new Error('work_account_changed')}

        if (rechecked?.needsConsent) {
          return pendingSelectionResult(rechecked.consentProblem)
        }
      }

      if (explicitConsentError) {
        return pendingSelectionResult('revoked')
      }

      throw error
    }
  }

  async retry(): Promise<void> {
    if (this.phase === 'starting') {
      return
    }

    clearTimeout(this.recoveryTimer)
    this.closeView()
    this.phase = 'idle'
    await this.open()
  }

  getSurfaceMode() { return this.options.getSurfaceMode?.() ?? Promise.resolve(null) }

  async getSidebar() { return this.options.getSidebar?.() ?? null }
  async getAttention() { return this.options.getAttention?.() ?? null }

  async readPet(): Promise<WorkPetView> {
    if (!this.options.readPet) {throw new Error('matrix_pet_unavailable')}

    return this.options.readPet()
  }

  async writePet(revision: number, pet: AtumPetBinding): Promise<WorkPetView> {
    if (!this.options.writePet) {throw new Error('matrix_pet_unavailable')}

    return this.options.writePet(revision, pet)
  }

  async readPetCatalog(): Promise<WorkPetCatalog> {
    if (!this.options.readPetCatalog) {throw new Error('matrix_pet_unavailable')}

    return this.options.readPetCatalog()
  }

  async publishGeneratedPet(input: WorkPetPublishInput): Promise<WorkPetView> {
    if (!this.options.publishGeneratedPet) {throw new Error('matrix_pet_unavailable')}

    return this.options.publishGeneratedPet(input)
  }

  async beginPetVisit(): Promise<void> {
    if (!this.options.beginPetVisit) {throw new Error('matrix_pet_unavailable')}

    return this.options.beginPetVisit()
  }

  async openPetOverlay(): Promise<void> {
    if (!this.options.openPetOverlay) {throw new Error('matrix_pet_overlay_unavailable')}

    return this.options.openPetOverlay()
  }

  async notifyPetChanged(): Promise<boolean> {
    return (await this.options.notifyPetChanged?.()) ?? false
  }

  async runCommand(command: WorkBandCommand): Promise<boolean> {
    return (await this.options.runCommand?.(command)) ?? false
  }

  async openRelayApproval(target: WorkRelayApprovalTarget): Promise<boolean> {
    const generation = this.generation
    await this.open()

    if (generation !== this.generation || this.phase !== 'ready') {return false}

    return (await this.options.openRelayApproval?.(target)) ?? false
  }

  setSurfaceMode(projectId: string, mode: 'work' | 'code') {
    if (!this.options.setSurfaceMode) {return Promise.reject(new Error('work_unavailable'))}

    return this.options.setSurfaceMode(projectId, mode)
  }

  /**
   * A newer provider or Settings action supersedes a still-preparing navigation, and ends the trip that was under way: a
   * trip still pending or open is `cancelled`, one already off its pages is `left`.
   */
  private beginNavigation(): number {
    this.pendingSettings = undefined
    this.endSettingsTrip(this.settingsTrip?.state === 'left' ? 'left' : 'cancelled')

    return ++this.navigationRequest
  }

  /** Plan connect: T3's provider screen for the plan's built-in instance, through the one pending settings record. */
  async openPlanConnect(plan: WorkRelayPlan = 'codex', trip?: number): Promise<void> {
    const parts = this.parts

    // Only ChatGPT ever had a cloud copy (S2 carry); Claude and Antigravity open their screen at once.
    await this.navigateSettings('providers', { instance: workPlanInstance(plan), ...(trip === undefined ? {} : { trip }) },
      plan === 'codex' && parts?.prepareChatGptConnect ? () => parts.prepareChatGptConnect!() : undefined)
  }

  /**
   * Settings › Work: one of T3's own Settings pages, by name, in the one live view. The page and instance come from closed lists,
   * so the renderer never names a URL. T3's router takes it in place, so the open thread stays loaded behind the page and no
   * second view, sign-in or listener appears; a view that is not Atum's Work shell (an older runtime) loads the route instead,
   * as before. With `trip`, the window has a way back: main tracks it (`SettingsTrip`) and reports how it ended.
   */
  async openSettingsPage(page: WorkSettingsPage, options: WorkSettingsOpenOptions = {}): Promise<void> {
    await this.navigateSettings(page, options)
  }

  private async navigateSettings(page: WorkSettingsPage, options: WorkSettingsOpenOptions, prepare?: () => Promise<void>): Promise<void> {
    const parts = this.parts
    const { instance, trip } = options

    if (!parts?.enabled() || !(WORK_SETTINGS_PAGES as readonly string[]).includes(page) ||
      (instance !== undefined && (page !== 'providers' || !(WORK_SETTINGS_INSTANCES as readonly string[]).includes(instance))) ||
      (trip !== undefined && !isWorkSettingsTripSerial(trip))) {
      return
    }

    // A second page while a trip is under way in this view keeps that trip's first entry, so the legacy Back still returns
    // to the thread the person left.
    const previous = this.settingsTrip
    const carried = previous && previous.state !== 'left' && previous.dispatched && previous.view === this.view ? previous.entry : null
    const request = this.beginNavigation()

    if (trip !== undefined) {
      this.settingsTrip = { serial: trip, request, state: 'pending', dispatched: false, entry: carried, closeReported: false }
    }

    if (prepare) {
      try {
        await prepare()
      } catch (error) {
        if (this.navigationRequest === request) {this.endSettingsTrip('cancelled')}

        throw error
      }
    }

    if (this.parts !== parts || !parts.enabled() || this.navigationRequest !== request) {
      return
    }

    this.pendingSettings = { page, ...(instance ? { instance } : {}), ...(trip === undefined ? {} : { trip }) }

    if (this.phase === 'ready') {
      await this.followPendingSettings()
    }
  }

  /**
   * The legacy trip's Back (Work 0.1.31). The view steps back to the entry it showed before the trip's first page (the thread,
   * with its draft and scroll when T3 routed in place). False when no trip is under way, the view changed, or T3's history no
   * longer holds that entry; the trip ends either way, with no event (the window has already restored itself).
   */
  async leaveSettings(): Promise<boolean> {
    const trip = this.settingsTrip
    this.settingsTrip = undefined

    if (!trip?.entry || trip.state === 'left' || !trip.dispatched || trip.view !== this.view || this.phase !== 'ready' || !this.options.returnToEntry) {
      return false
    }

    try {
      return await this.options.returnToEntry(trip.entry)
    } catch {
      this.options.log?.('[work-surface] settings_return_failed')

      return false
    }
  }

  /**
   * S2 Back: a request to the guest's own Settings dialog, never a navigation. It saves a typed field and closes, or declines
   * while a layer above it is open. `absent` when no dialog is mounted, no view is owned or the runtime has no such request.
   */
  async closeSettings(): Promise<WorkSettingsCloseAnswer> {
    if (this.phase !== 'ready' || !this.view || !this.options.requestSettingsClose) {
      return 'absent'
    }

    try {
      return (await this.options.requestSettingsClose()) ?? 'absent'
    } catch {
      this.options.log?.('[work-surface] settings_close_failed')

      return 'absent'
    }
  }

  /**
   * The window's rail left Work mid-trip (the guest stays mounted behind it): the trip with this serial ends `cancelled`, so a
   * later return to Work and Back does not reopen the old Settings section. A stale serial changes nothing. A trip still
   * pending also takes its navigation with it: the queued page is dropped and the request is invalidated, so a ChatGPT
   * preparation (or a route) still in flight finishes as a no-op instead of opening Providers after all.
   */
  cancelSettingsTrip(serial: number): boolean {
    const trip = this.settingsTrip

    if (!trip || trip.serial !== serial) {
      return false
    }

    if (trip.state === 'pending') {
      if (this.pendingSettings?.trip === serial) {this.pendingSettings = undefined}

      if (this.navigationRequest === trip.request) {++this.navigationRequest}
    }

    this.endSettingsTrip('cancelled')

    return true
  }

  /** The view's own navigations: on one of its Settings routes, off them, or gone (null). */
  settingsRouteChanged(onSettings: boolean | null): void {
    const next = onSettings === true
    const trip = this.settingsTrip

    if (trip && onSettings !== null) {
      if (next) {
        if (trip.state === 'pending' && trip.dispatched) {
          trip.state = 'open'
        } else if (trip.state === 'left') {
          // A later visit to Work's pages cannot restore an old trip.
          this.endSettingsTrip('left')
        }
      } else if (trip.state === 'open') {
        if (trip.closeReported) {
          this.endSettingsTrip('closed')
        } else {
          trip.state = 'left'
        }
      }
    }

    if (next !== this.settingsRoute) {
      this.settingsRoute = next
      this.publish()
    }
  }

  /** The guest reported a finished, intentional close of its Settings dialog (the host checked the sender). Either order with the route change. */
  settingsClosed(): void {
    const trip = this.settingsTrip

    if (!trip || trip.view !== this.view) {
      return
    }

    if (trip.state === 'left') {
      this.endSettingsTrip('closed')
    } else if (trip.state === 'open') {
      trip.closeReported = true
    }
  }

  /** How the live view leaves its Settings pages (the host reads it once per view). */
  settingsExitChanged(exit: 'request' | 'legacy'): void {
    if (this.view && exit !== this.settingsExit) {
      this.settingsExit = exit
      this.publish()
    }
  }

  private endSettingsTrip(outcome: WorkSettingsTripEnded['outcome']): void {
    const trip = this.settingsTrip

    if (!trip) {
      return
    }

    this.settingsTrip = undefined
    this.options.publishSettingsTripEnded?.({ serial: trip.serial, outcome })
  }

  /** The account's connections. Null while no account's Work is attached here (nothing to read with). */
  async readConnections(): Promise<AccountConnectionsView | null> {
    const parts = this.parts
    const view = await parts?.readConnections?.()

    return this.parts === parts ? view ?? null : null
  }

  /** First run: this Mac's four connections. Empty while no account's Work is attached or T3 has not answered. */
  async readPlanLabels(): Promise<FirstRunLabels> {
    const generation = this.generation
    const labels = await this.parts?.readPlanLabels?.()

    return generation === this.generation ? labels ?? {} : {}
  }

  async readLocalPlans(): Promise<WorkLocalPlanStates> {
    const parts = this.parts

    if (!parts || !parts.enabled() || !parts.readLocalPlans) {
      return { readError: 'unavailable' }
    }

    try {
      const states = await parts.readLocalPlans()

      return this.parts === parts ? states ?? { readError: 'read_failed' } : { readError: 'unavailable' }
    } catch {
      return { readError: 'read_failed' }
    }
  }

  async localPlanAction(plan: WorkLocalPlan, action: WorkLocalPlanAction, trip?: number): Promise<WorkLocalPlanActionCode | void> {
    const parts = this.parts

    if (action === 'manage') {
      await this.navigateSettings('providers', { instance: plan, ...(trip === undefined ? {} : { trip }) })

      return
    }

    if (this.phase !== 'ready') {
      clearTimeout(this.prewarmTimer)
      await this.open()
    }

    if (this.parts !== parts || !parts?.enabled() || !parts.setupLocalPlan) {
      return 'unavailable'
    }

    try {
      const result = await parts.setupLocalPlan(plan, action)

      if (this.parts !== parts) {
        return 'unavailable'
      }

      return result === undefined ? undefined : isWorkLocalPlanActionCode(result) ? result : classifyWorkLocalPlanFailure(result)
    } catch (error) {
      return this.parts !== parts ? 'unavailable' : classifyWorkLocalPlanFailure(error)
    }
  }

  /** Project the owner’s account consent and the eligible assistants. */
  async readPlanConsent(plan?: WorkRelayPlan): Promise<MatrixWorkPlanConsent> {
    const parts = this.parts
    const consent = this.consentDoor()
    const [record, entitled] = await Promise.all([
      consent.read(plan), parts?.eligiblePlanAgents?.() ?? []
    ])

    if (this.parts !== parts) {throw new Error('work_account_changed')}

    return projectWorkConsent(record, parts?.deviceServiceId?.(), entitled)
  }

  /** Express opt-in: the owner named these assistants and Macs. Main sends nothing the page did not name. */
  async setPlanConsent(input: MatrixWorkPlanConsentInput, plan?: WorkRelayPlan): Promise<Pick<MatrixWorkPlanConsent, 'state'>> {
    const parts = this.parts
    const consent = this.consentDoor()

    const receipt = await this.changePlanAccess(() => this.serializeConsent(() => {
      if (this.parts !== parts) {throw new Error('work_account_changed')}

      return consent.set({
        ...(plan ? { provider: plan } : {}), agents: input.agents, devices: input.macs, alsoWhenScheduled: input.alsoWhenScheduled
      })
    }))

    if (this.parts !== parts) {throw new Error('work_account_changed')}
    if (receipt.state !== 'on') {throw new Error('work_consent_not_confirmed')}

    return { state: receipt.state }
  }

  async revokePlanConsent(plan?: WorkRelayPlan): Promise<Pick<MatrixWorkPlanConsent, 'state'>> {
    const parts = this.parts
    const consent = this.consentDoor()

    const receipt = await this.changePlanAccess(() => this.serializeConsent(() => {
      if (this.parts !== parts) {throw new Error('work_account_changed')}

      return plan ? consent.revoke(plan) : consent.revoke()
    }))

    if (this.parts !== parts) {throw new Error('work_account_changed')}
    if (receipt.state !== 'off') {throw new Error('work_consent_not_confirmed')}

    return { state: receipt.state }
  }

  /** Account-level once-and-done Work consent read, fenced to the attached account. */
  async readAccountConsent(): Promise<WorkAccountConsentRecord> {
    const parts = this.parts
    const consent = this.accountConsentDoor()
    const raw = await consent.readAccountConsent()

    if (this.parts !== parts) {throw new Error('work_account_changed')}

    const parsed = parseWorkAccountConsentRecord(raw)

    if (!parsed) {throw new Error('work_consent_bad_reply')}

    return parsed
  }

  /** Grant or update account-level once-and-done Work consent (optionally resuming a paused plan). */
  async setAccountConsent(input: WorkAccountConsentSetInput): Promise<WorkAccountConsentRecord> {
    const parts = this.parts
    const consent = this.accountConsentDoor()

    const raw = await this.changePlanAccess(() => this.serializeConsent(() => {
      if (this.parts !== parts) {throw new Error('work_account_changed')}

      return consent.setAccountConsent(input)
    }))

    if (this.parts !== parts) {throw new Error('work_account_changed')}

    const parsed = parseWorkAccountConsentRecord(raw)

    if (!parsed || parsed.state !== 'on') {throw new Error('work_consent_not_confirmed')}

    return parsed
  }

  /** Revoke account-level Work consent across all Macs and plans. */
  async revokeAccountConsent(): Promise<WorkAccountConsentRecord> {
    const parts = this.parts
    const consent = this.accountConsentDoor()

    const raw = await this.changePlanAccess(() => this.serializeConsent(() => {
      if (this.parts !== parts) {throw new Error('work_account_changed')}

      return consent.revokeAccountConsent()
    }))

    if (this.parts !== parts) {throw new Error('work_account_changed')}

    const parsed = parseWorkAccountConsentRecord(raw)

    if (!parsed || parsed.state !== 'off') {throw new Error('work_consent_not_confirmed')}

    return parsed
  }

  /**
   * Pre-save consent gate for `selectRelay`: verifies account-level (or legacy per-plan) consent
   * covers `plan` BEFORE calling `work_selection_set`. Never auto-grants consent behind the user's
   * back; when consent is off, paused for `plan`, or unreadable, returns a structured `needsConsent`
   * result so the UI prompts 1-click approval and then completes the pending selection.
   */
  private async checkRelayConsentBeforeSelect(
    parts: WorkSurfaceParts,
    plan: WorkRelayPlan
  ): Promise<{ needsConsent: true; consentProblem: 'revoked' | 'plan_paused' | 'unavailable' } | undefined> {
    const consent = parts.consent

    if (this.parts !== parts) {throw new Error('work_account_changed')}
    if (!consent) {return undefined}

    if (consent.readAccountConsent) {
      const rawAccount = await consent.readAccountConsent()

      if (this.parts !== parts) {throw new Error('work_account_changed')}

      const account = parseWorkAccountConsentRecord(rawAccount)

      if (!account) {throw new Error('work_consent_bad_reply')}

      if (account.state === 'on') {
        return account.pausedPlans.includes(plan)
          ? { needsConsent: true, consentProblem: 'plan_paused' }
          : undefined
      }

      return { needsConsent: true, consentProblem: 'revoked' }
    }

    const { consent: record } = await consent.read(plan)

    if (this.parts !== parts) {throw new Error('work_account_changed')}

    return record.state === 'on' ? undefined : { needsConsent: true, consentProblem: 'revoked' }
  }

  /** Serialize consent read/modify/write operations so picker auto-grants and revokes stay strictly ordered. */
  private async serializeConsent<T>(change: () => Promise<T>): Promise<T> {
    const previous = this.consentChange
    const next = previous ? previous.then(change, change) : change()
    this.consentChange = next

    try {
      return await next
    } finally {
      if (this.consentChange === next) {this.consentChange = undefined}
    }
  }

  private async changePlanAccess<T>(write: () => Promise<T>): Promise<T> {
    this.planAccessWrites++
    this.planReadRevision++
    this.parts?.relay?.invalidate?.()

    try {
      return await write()
    } finally {
      this.planAccessWrites--
      this.planReadRevision++
      this.parts?.relay?.invalidate?.()
      this.options.publishBootstrapUpdated?.({
        revision: this.planReadRevision,
        reason: 'consent'
      })
    }
  }

  /**
   * Settings: Work off or on for this account on this Mac. Off closes the view, stops the server, and clears native
   * publication. On clears the marker so the next open can start the server.
   */
  async setWork(on: boolean): Promise<void> {
    if (!this.parts) {
      return
    }

    if (!on) {
      // Invalidate in-flight startup even if Work is re-enabled before it settles.
      this.generation++
      this.beginNavigation()
      clearTimeout(this.prewarmTimer)
      this.cancelHeadlessRetry()
      this.headlessStarted = false
      this.cancelRecovery()
      this.closeView()
      this.phase = 'idle'
      this.protons = 'unknown'
    }

    try {
      await this.changePlanAccess(async () => this.options.setWork?.(on))
    } finally {
      this.publish()
    }
  }

  private consentDoor(): NonNullable<WorkSurfaceParts['consent']> {
    const consent = this.parts?.consent

    if (!consent) {
      throw Object.assign(new Error('work_consent_unavailable'), { code: 'work_consent_unavailable' })
    }

    return consent
  }

  private accountConsentDoor(): Pick<WorkConsentClient, 'readAccountConsent' | 'setAccountConsent' | 'revokeAccountConsent'> {
    const consent = this.parts?.consent

    if (!consent?.readAccountConsent || !consent.setAccountConsent || !consent.revokeAccountConsent) {
      throw Object.assign(new Error('work_consent_unavailable'), { code: 'work_consent_unavailable' })
    }

    return {
      readAccountConsent: consent.readAccountConsent,
      setAccountConsent: consent.setAccountConsent,
      revokeAccountConsent: consent.revokeAccountConsent
    }
  }

  private async followPendingSettings(): Promise<void> {
    const request = this.navigationRequest
    const pending = this.pendingSettings
    const port = this.view

    if (!pending || !port) {
      return
    }

    this.pendingSettings = undefined

    const trip = pending.trip !== undefined && this.settingsTrip?.serial === pending.trip ? this.settingsTrip : undefined

    // Dispatched before the call: the view's own navigation can reach main before the script's answer does.
    if (trip) {
      trip.dispatched = true
      trip.view = port
    }

    let routing: WorkSettingsRouting | null = null

    try {
      routing = (await this.options.routeSettings?.(pending.page, { machine: 'local', ...(pending.instance ? { instance: pending.instance } : {}) })) ?? null
    } catch {
      this.options.log?.('[work-surface] settings_route_failed')
    }

    if (this.view !== port || this.navigationRequest !== request) {
      return
    }

    if (trip && this.settingsTrip === trip) {
      trip.entry ??= routing?.entry ?? null

      // Routed onto a page while the view already showed a Settings route (or onto the same page, with no new navigation).
      if (routing?.routed && trip.state === 'pending' && this.settingsRoute) {trip.state = 'open'}
    }

    if (routing?.routed) {
      return
    }

    // Work 0.1.31 with a provider instance, or a view that could not be routed: a fresh document, which has no earlier
    // machine to inherit, so the page resolves to this Mac.
    try {
      const search = pending.instance ? `?instanceId=${pending.instance}` : ''
      await port.load(`${new URL(port.currentUrl()).origin}/settings/${pending.page}${search}`)
    } catch {
      this.options.log?.(pending.page === 'providers' && pending.instance ? '[work-surface] plan_connect_open_failed' : '[work-surface] settings_open_failed')
    }
  }

  private viewState(parts: WorkSurfaceParts): MatrixWorkViewState {
    if (!parts.enabled()) {
      return 'off'
    }

    return this.phase === 'ready' ? 'ready' : this.phase === 'unavailable' ? 'unavailable' : 'starting'
  }

  open(options?: { retryUnavailable?: boolean }): Promise<void> {
    clearTimeout(this.prewarmTimer)
    this.cancelHeadlessRetry()
    const parts = this.parts

    if (this.phase === 'ready' || (this.phase === 'unavailable' && !this.recovering && !options?.retryUnavailable)) {
      return Promise.resolve()
    }

    if (!parts || !parts.enabled()) {
      this.publish()

      return Promise.resolve()
    }

    if (this.phase === 'unavailable' && options?.retryUnavailable && !this.opening) {
      clearTimeout(this.recoveryTimer)
      this.closeView()
      this.phase = 'idle'
    }

    if (!this.opening) {
      const controller = new AbortController()
      this.openingGuest = controller
      this.opening = this.openOnce(parts, this.generation, controller.signal).finally(() => {
        if (this.openingGuest === controller) {
          this.opening = undefined
          this.openingGuest = undefined
        }
      })
    }

    return this.opening
  }

  private async openOnce(parts: WorkSurfaceParts, generation: number, signal: AbortSignal): Promise<void> {
    const startedAt = Date.now()
    this.options.log?.(`[atum-work] startup phase=view-start ms=0 at=${startedAt}`)
    this.phase = 'starting'
    this.publish()

    let outcome: OpenOwnerView

    const open = () => parts.session.openOwnerView(async incarnation => {
      if (signal.aborted || !parts.enabled()) {throw new Error('work_open_cancelled')}

      incarnation.delegateRecoveryToSurface?.()
      const view = await this.options.createView(incarnation, signal, guest => {
        this.guest = guest
        this.publish()
      })

      if (signal.aborted || !parts.enabled()) {
        view.close()
        throw new Error('work_open_cancelled')
      }

      this.view = view

      return view
    }, signal)

    try {
      outcome = await open().catch(async (error: unknown) => {
        if (this.view || this.recovering || signal.aborted ||
            Date.now() - startedAt + COLD_START_RETRY_MS >= WORK_STARTUP_PLAN_WAIT_MS ||
            !(error instanceof Error) || !COLD_START_RETRY_ERRORS.has(error.message)) {throw error}

        // Keep the first plan decision pending while giving the stopped process one fresh start.
        await delay(COLD_START_RETRY_MS, undefined, { signal })
        if (generation !== this.generation || !parts.enabled()) {throw error}

        this.options.log?.('[atum-work] retrying_cold_start')
        return open()
      })
    } catch (error) {
      outcome = { state: 'failed', reason: (error as { code?: string }).code ?? 'open_failed' }
    }

    if (signal.aborted || generation !== this.generation || !parts.enabled()) {
      // The account changed or Work was turned off while the view opened.
      if (outcome.state !== 'failed') {
        outcome.view.close()
      }

      return
    }

    if (outcome.state === 'failed') {
      this.options.log?.(`[work-surface] view_failed ${outcome.reason}`)
      this.closeView()
      this.phase = 'unavailable'
      this.publish()

      if (this.recovering) {this.scheduleRecovery(generation)}

      return
    }

    const view = this.view
    this.pairedView = outcome.view
    this.phase = 'ready'
    this.recovering = false
    const readyAt = Date.now()
    void outcome.incarnation.unexpectedExit?.then(unexpected => {
      if (unexpected && this.pairedView === outcome.view && generation === this.generation) {
        // Only a healthy run earns a fresh backoff; a view that pairs and dies at once keeps backing off.
        if (Date.now() - readyAt >= HEALTHY_RUN_MS) {this.recoveryFailures = 0}
        this.closeView()
        this.phase = 'unavailable'
        this.recovering = true
        this.publish()
        this.scheduleRecovery(generation)
      }
    })
    outcome.view.onClosed(() => {
      if (this.view === view && generation === this.generation) {
        // Crashed or closed underneath us: say so, with "Try again". A view that dies at once must not reopen in a loop.
        this.view = undefined
        this.guest = undefined
        this.phase = 'unavailable'
        this.publish()
      }
    })
    this.options.log?.(`[atum-work] startup phase=view-ready ms=${Date.now() - startedAt} at=${Date.now()}`)
    this.publish()
    void this.refreshProtons().then(() => {if (generation === this.generation) {this.publish()}})
    await this.followPendingSettings()
  }

  private cancelRecovery(): void {
    clearTimeout(this.recoveryTimer)
    this.recovering = false
    this.recoveryFailures = 0
  }

  private scheduleRecovery(generation: number): void {
    clearTimeout(this.recoveryTimer)
    this.recoveryTimer = setTimeout(() => {
      if (generation === this.generation && this.recovering && this.parts?.enabled()) {
        void this.retry()
      }
    }, Math.min(30_000, 1_000 * 2 ** Math.min(this.recoveryFailures++, 5)))
    this.recoveryTimer.unref?.()
  }

  private closeView(): void {
    const view = this.view
    this.view = undefined
    this.pairedView = undefined
    this.guest = undefined
    // A trip routed into this view ends with it; one still waiting for a view keeps waiting.
    const trip = this.settingsTrip

    if (trip && (trip.state !== 'pending' || trip.dispatched)) {this.endSettingsTrip(trip.state === 'left' ? 'left' : 'cancelled')}

    this.settingsRoute = false
    this.settingsExit = undefined
    this.openingGuest?.abort()
    this.openingGuest = undefined
    this.opening = undefined
    view?.close()
  }

  private async refreshProtons(): Promise<void> {
    const read = this.parts?.readAccess
    const generation = this.generation

    if (!read || this.phase !== 'ready') {
      return
    }

    try {
      const access = await read()

      if (generation === this.generation) {this.protons = PROTONS[access]}
    } catch {
      if (generation === this.generation) {this.protons = 'unknown'}
    }
  }

  private publish(): void {
    this.options.publish(this.projection())
  }
}

function headlessFailureCode(error: unknown): string {
  const code = (error as { code?: unknown } | null)?.code
  if (typeof code === 'string') {
    if (Object.hasOwn(osConstants.errno, code)) {return code}
    if (code.startsWith('work_') && safeReasonCode(code)) {return code}
  }

  if (error instanceof Error && error.message.startsWith('work_') && safeReasonCode(error.message)) {
    return error.message
  }

  return 'unknown'
}

function isExplicitWorkConsentRequiredError(error: unknown): boolean {
  if (!(error instanceof Error)) {return false}

  return ('code' in error && error.code === 'work_consent_required') || error.message === 'work_consent_required'
}

function isHttp403Error(error: unknown): boolean {
  if (!(error instanceof Error)) {return false}

  return ('status' in error && error.status === 403) || /\bdevice_services_403\b/.test(error.message)
}
