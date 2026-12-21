import { existsSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'

import { clipboard, ipcMain, type IpcMainInvokeEvent, shell, type WebContents } from 'electron'

import {
  MATRIX_WORK_IPC,
  parseWorkAttention,
  parseWorkHostSettingsTarget,
  parseWorkSidebar,
  WORK_BAND_COMMANDS,
  WORK_SETTINGS_INSTANCES,
  WORK_SETTINGS_PAGES,
  type WorkAttentionSnapshot,
  type WorkBandCommand,
  type WorkHostSettingsTarget,
  type WorkPetHostState,
  type WorkPetWritePatch,
  type WorkSettingsCloseAnswer,
  type WorkSettingsInstance,
  type WorkSettingsPage,
  type WorkSidebarSnapshot,
  type WorkSurfaceModeSnapshot
} from '../../../shared/matrix-work'
import { parseWorkPetWritePatch, workPetErrorHostState } from '../../../shared/matrix-work-pet'
import type { WorkRelayApprovalTarget } from '../../../shared/matrix-work-relay'
import { WORK_LEARNING_CHANNEL } from '../../../shared/work-question'
import {
  COMPANY_WORK_CUSTODY_LOCKED_ERROR,
  hasCompanyCustodyLock
} from '../company/custody'
import { writeFileDurably } from '../session/files'
import type { WorkSessionPaths } from '../session/paths'
import type { PinHost } from '../session/update'

import { recordWorkBillingUnit, type WorkBillingUnit } from './billing'
import { workCompileCacheEnvironment } from './compile-cache'
import {
  WORK_DELIVERABLE_OPEN_CHANNEL,
  WORK_DELIVERABLE_STATUS_CHANNEL,
  type WorkDeliverableReply,
  type WorkDeliverableStatus
} from './deliverable-contract'
import type { WorkDesktopUpdateHandler } from './desktop-control'
import { WORK_PEER_ENVIRONMENTS_GET_CHANNEL, WORK_PEER_ENVIRONMENTS_REFRESH_CHANNEL, type WorkPeerEnvironmentsSnapshot } from './peer-contract'
import {
  WORK_PET_GET_CHANNEL,
  WORK_PET_OPEN_OVERLAY_CHANNEL,
  WORK_PET_OPEN_STORE_CHANNEL,
  WORK_PET_WRITE_CHANNEL
} from './pet-contract'
import { type WorkIncarnation, workRuntimeEnvironment, WorkSidecar, type WorkStartOptions } from './process'
import { WORK_ANTIGRAVITY_SIGN_IN_COPY_CHANNEL, WORK_PROVIDER_SIGN_IN_CHANNEL, workProviderSignInUrl } from './provider-sign-in'
import { WORK_OPEN_HOST_SETTINGS_CHANNEL, WORK_SETTINGS_CLOSED_CHANNEL } from './settings-contract'
import {
  parseConfirmedViewStateOrigins,
  parseViewStateMirrorUpdate,
  WORK_VIEW_STATE_CONFIRM_CHANNEL,
  WORK_VIEW_STATE_GET_CHANNEL,
  WORK_VIEW_STATE_MIRROR_CHANNEL,
  type WorkViewStateImportPayload,
  type WorkViewStateMirrorUpdate
} from './view-state-contract'

export const WORK_ACCESS_CHANNEL = 'atum:work:read-model-access'
export const WORK_ASSERTION_CHANNEL = 'atum:work:connect-assertion'
export const WORK_OPEN_PROTONS_CHANNEL = 'atum:work:open-protons'
export { WORK_OPEN_HOST_SETTINGS_CHANNEL, WORK_SETTINGS_CLOSED_CHANNEL }
export { WORK_VIEW_STATE_CONFIRM_CHANNEL, WORK_VIEW_STATE_GET_CHANNEL, WORK_VIEW_STATE_MIRROR_CHANNEL }
export {
  WORK_PET_GET_CHANNEL,
  WORK_PET_OPEN_OVERLAY_CHANNEL,
  WORK_PET_OPEN_STORE_CHANNEL,
  WORK_PET_WRITE_CHANNEL
}
export type WorkAccess = 'allowed' | 'empty' | 'unavailable'

interface Account {
  key: string
  generation: number
  root: string
}

interface WorkHostOptions {
  log?(phase: string, ms: number): void
  resources: string
  compileCache?(resources: string): string | undefined
  surfaceModeChanged?(snapshot: WorkSurfaceModeSnapshot | null): void
  sidebarChanged?(snapshot: WorkSidebarSnapshot | null): void
  attentionChanged?(snapshot: WorkAttentionSnapshot | null): void
  /** The live view moved onto (true) or off (false) one of Work's own Settings routes; null when the view went away. */
  settingsRouteChanged?(onSettings: boolean | null): void
  /** How the live view leaves its Settings pages, read once per view on its first Settings route (S2). */
  settingsExitChanged?(exit: 'request' | 'legacy'): void
  /** The owned view's guest reported a finished, intentional close of its Settings dialog (S2). */
  settingsClosed?(): void
  /** Work's gear asked for a section of Atum's Settings (S1). */
  openHostSettings?(target: WorkHostSettingsTarget): void
  ready?(): void
  desktopUpdate?: () => WorkDesktopUpdateHandler | undefined
  canStart?(): boolean
  /** Override for Company Work custody lock check; defaults to reading `~/.atum/cw/custody.json`. */
  isCompanyCustodyLocked?(): boolean
  prepare?(signal: AbortSignal): Promise<void>
  account(): Account | undefined
  gatewayEnvironment(): Record<string, string>
  revokeCredentials(): void
  readAccess(): Promise<WorkAccess>
  peerEnvironments?(refresh: boolean): Promise<WorkPeerEnvironmentsSnapshot>
  connectAssertion?(): Promise<string>
  openProtons(): Promise<void>
  getPet?(): Promise<WorkPetHostState | null>
  writePet?(patch: WorkPetWritePatch, account?: { key: string; generation: number }): Promise<WorkPetHostState | null>
  openPetStore?(): Promise<void>
  openPetOverlay?(): Promise<void>
  submitLearning?(account: Account, input: unknown, current: () => boolean): Promise<unknown>
  deliverableMessage(account: Account, message: unknown, current: () => boolean, signal: AbortSignal): Promise<WorkDeliverableReply | undefined>
  deliverableStatus(account: Account, identity: unknown): Promise<WorkDeliverableStatus | null>
  openDeliverable(account: Account, identity: unknown, current: () => boolean): Promise<boolean>
  getViewStateImport?(account: Account, origin: string): Promise<WorkViewStateImportPayload> | WorkViewStateImportPayload
  confirmViewStateImport?(account: Account, origin: string, origins: string[]): Promise<boolean> | boolean
  saveViewStateMirror?(account: Account, origin: string, state: WorkViewStateMirrorUpdate): Promise<boolean> | boolean
}

interface WorkBinding {
  account: Account
  process: WorkSidecar
  resources: string
}

/**
 * Isolated Company Work binding stored beside the personal binding in `WorkHost` (§4.3, §12).
 * Never shares account credentials, bearer tokens, or personal proxy tokens with `WorkBinding`.
 */
export interface CompanyWorkHostBinding {
  company: string
  companyProject: string
  designationId: string
  designationEpoch: number
  homeId: string
  homePath: string
  profileDigest: string
  origin?: string
  pid?: number
  stop(): Promise<void>
}

function sameAccount(a: Account, b?: Account): boolean {
  return a.key === b?.key && a.generation === b.generation && a.root === b.root
}

/** A Work Settings route (`/settings` or `/settings/...`) on the view's own origin. */
export function isWorkSettingsUrl(url: string, origin: string): boolean {
  try {
    const parsed = new URL(url)

    return parsed.origin === origin && /^\/settings(\/|$)/u.test(parsed.pathname)
  } catch {
    return false
  }
}

/** What main sends with every Desktop-originated Work page: always this Mac (S3), and the provider instance when named. */
export interface WorkSettingsRouteOptions {
  instance?: WorkSettingsInstance
  machine: 'local'
}

/**
 * Settings › Work, in place: the entry the view is on (its Navigation API key), then T3's own Settings page.
 *
 * - A runtime that carries the S2 command (`atumWorkCommands.openSettings`) navigates with its own router, naming the machine
 *   explicitly (`machine: 'local'`), so the page never inherits a remote machine picked earlier.
 * - Work 0.1.31 (no command): the History API, as before. T3's router (TanStack's browser history) wraps `history.pushState`
 *   and routes on it, so the open thread, its composer and the signed-in page stay as they are. A provider page that names an
 *   instance is not pushed: the caller loads it, as before.
 *
 * `routed` is false when the page is not Atum's Work shell (no `atumWorkCommands`) or the command declined: the caller then
 * loads the route instead. Page and instance come from closed lists, so no caller text reaches the page.
 */
export function workSettingsRouteScript(page: WorkSettingsPage, options: WorkSettingsRouteOptions = { machine: 'local' }): string {
  const path = `/settings/${page}`
  const command = { machine: options.machine, ...(options.instance ? { instance: options.instance } : {}) }

  return `(async () => {
  const entry = window.navigation?.currentEntry?.key ?? null
  const commands = window.atumWorkCommands
  if (!commands) return { entry, routed: false }
  if (typeof commands.openSettings === 'function') {
    const routed = await commands.openSettings(${JSON.stringify(page)}, ${JSON.stringify(command)})
    return { entry, routed: routed !== false }
  }
  if (${options.instance ? 'true' : 'false'}) return { entry, routed: false }
  const state = window.history.state
  const index = state && typeof state.__TSR_index === 'number' ? state.__TSR_index + 1 : 1
  const key = Math.random().toString(36).slice(2, 10)
  window.history.pushState({ __TSR_index: index, key, __TSR_key: key }, '', ${JSON.stringify(path)})
  return { entry, routed: true }
})()`
}

/** S2: ask the guest's own Settings dialog to close by its own rules. Null when the runtime has no such request (Work 0.1.31). */
export const WORK_SETTINGS_CLOSE_SCRIPT = `(async () => {
  const request = window.atumWorkCommands?.requestSettingsClose
  if (typeof request !== 'function') return null
  return await request()
})()`

/** S2: whether the runtime answers close requests (read once per view, on its first Settings route). */
export const WORK_SETTINGS_EXIT_SCRIPT = "typeof window.atumWorkCommands?.requestSettingsClose === 'function'"

/** Back to the entry the view was on, if T3's history still holds it. True when the view is there (or on its way). */
export function workEntryReturnScript(entry: string): string {
  return `(() => {
  const navigation = window.navigation
  const key = ${JSON.stringify(entry)}
  if (!navigation || !navigation.entries().some(each => each.key === key)) return false
  if (navigation.currentEntry?.key !== key) navigation.traverseTo(key)
  return true
})()`
}

export interface WorkSettingsRouting { entry: string | null; routed: boolean }

function parseRouting(value: unknown): WorkSettingsRouting | null {
  if (!value || typeof value !== 'object') {return null}

  const row = value as Record<string, unknown>

  return typeof row.routed === 'boolean' && (row.entry === null || (typeof row.entry === 'string' && row.entry.length > 0 && row.entry.length <= 200))
    ? { entry: row.entry as string | null, routed: row.routed }
    : null
}

/**
 * The live owner view. `settingsExit` is what the host last read about how it leaves its Settings pages: only `request` is
 * kept for the view's life. `legacy` stays provisional, because Work installs its commands in an effect after its own async
 * startup, so a probe on an early Settings route can run before they exist (Sol R1 P1-2).
 */
interface WorkOwnerView {
  contents: WebContents
  incarnation: WorkIncarnation
  settingsExit?: 'request' | 'legacy'
  onSettings?: boolean
  probing?: boolean
  reprobe?: ReturnType<typeof setTimeout>
}

/** Re-reads while a Settings route still reads as `legacy` (about 16 s in all); any later navigation reads again too. */
export const WORK_SETTINGS_EXIT_REPROBE_MS = [250, 500, 1000, 2000, 4000, 8000] as const

export class WorkHost {
  private binding?: WorkBinding
  private companyBinding?: CompanyWorkHostBinding
  private backendToken?: string
  private view?: WorkOwnerView
  private viewStartedAt = 0
  private readonly startupPhases = new Set<string>()
  private closing?: Promise<void>
  /** The live view's last thread-list report, for a band that mounts after it (the view reports changes only). */
  private lastSidebar?: { view: NonNullable<WorkHost['view']>; snapshot: WorkSidebarSnapshot }
  private lastAttention?: { view: NonNullable<WorkHost['view']>; snapshot: WorkAttentionSnapshot }

  constructor(private readonly options: WorkHostOptions) {}

  current(): WorkIncarnation | undefined {
    return this.binding?.process.current()
  }

  currentCompanyBinding(): CompanyWorkHostBinding | undefined {
    return this.companyBinding
  }

  companyCustodyLocked(): boolean {
    return this.options.isCompanyCustodyLocked ? this.options.isCompanyCustodyLocked() : hasCompanyCustodyLock()
  }

  /**
   * Attach an isolated company-mode Work binding beside the personal slot.
   * Refuses if a personal binding is still active (strict mutual exclusion, no silent merge).
   */
  attachCompanyBinding(binding: CompanyWorkHostBinding): void {
    if (this.binding) {
      throw new Error('work_personal_teardown_required')
    }

    if (this.companyBinding && this.companyBinding.homeId !== binding.homeId) {
      throw new Error('work_company_teardown_required')
    }

    this.companyBinding = binding
  }

  async stopCompanyBinding(): Promise<void> {
    const active = this.companyBinding
    this.companyBinding = undefined

    if (active) {
      await active.stop()
    }
  }

  pendingStart(): boolean {
    return this.binding?.process.pendingStart() ?? false
  }

  async start(input: WorkStartOptions): Promise<WorkIncarnation> {
    // §4.3 / §4.4 Personal exclusion: strictly refuse Personal Work while company custody lock exists
    // or a company binding is attached, regardless of which Atum account is signed in.
    if (this.companyCustodyLocked() || this.companyBinding) {
      throw new Error(COMPANY_WORK_CUSTODY_LOCKED_ERROR)
    }

    const account = this.options.account()

    if (!account || existsSync(disabledMarker(account)) || this.closing || this.options.canStart?.() === false || !supported()) {
      throw new Error('work_unavailable')
    }

    if (this.binding && !sameAccount(this.binding.account, account)) {
      throw new Error('work_account_teardown_required')
    }

    const resources = input.resources ?? this.options.resources

    if (this.binding && this.binding.resources !== resources) {
      throw new Error('work_pin_teardown_required')
    }

    this.binding ??= {
      account,
      resources,
      process: new WorkSidecar({
        account,
        resources,
        compileCache: this.options.compileCache?.(resources),
        log: this.options.log,
        prepare: this.options.prepare,
        ready: this.options.ready,
        deliverableMessage: (message, current, signal) =>
          this.options.deliverableMessage(account, message, () => current() && this.enabled(), signal),
        desktopUpdate: this.options.desktopUpdate?.(),
        gatewayEnvironment: () => {
          const environment = this.options.gatewayEnvironment()
          this.backendToken = environment.ATUM_FILESYSTEM_BROKER_TOKEN

          return environment
        },
        revokeCredentials: () => {
          this.backendToken = undefined
          this.options.revokeCredentials()
        },
        current: () => sameAccount(account, this.options.account()) && !this.companyCustodyLocked() && !this.companyBinding
      })
    }
    const incarnation = await this.binding.process.start(input)
    void incarnation.exited.then(() => {
      if (this.view?.incarnation === incarnation) {
        this.view = undefined
      }
    })

    return incarnation
  }

  /** Bind a pin for WorkSession restarts while sharing the same owner IPC handlers. */
  forResources(resources: string): PinHost {
    return {
      current: () => this.binding?.resources === resources ? this.current() : undefined,
      start: input => this.start({ ...input, resources }),
      stop: () => this.binding?.resources === resources ? this.stop() : Promise.resolve(),
      bindOwnerView: (incarnation, contents) => this.bindOwnerView(incarnation, contents)
    }
  }

  authTools(paths: WorkSessionPaths, resources = this.binding?.resources ?? this.options.resources) {
    return {
      executable: join(resources, 'work-runtime', 't3'),
      environment: {
        ...workRuntimeEnvironment(paths.work, resources),
        ...workCompileCacheEnvironment(this.options.compileCache?.(resources))
      }
    }
  }

  stop(): Promise<void> {
    this.view = undefined
    this.options.surfaceModeChanged?.(null)
    this.options.sidebarChanged?.(null)
    this.options.attentionChanged?.(null)

    if (this.closing) {
      return this.closing
    }

    const stopping = this.binding?.process.stop()

    if (!stopping) {
      return Promise.resolve()
    }

    this.closing = stopping.finally(() => {
      this.binding = undefined
      this.closing = undefined
    })

    return this.closing
  }

  /** Whether Personal Work may run for the signed-in account: false with no account, company custody lock, or Work-off marker (§4.3, §8.5). */
  enabled(): boolean {
    if (this.companyCustodyLocked() || this.companyBinding) {
      return false
    }

    const account = this.options.account()

    return account !== undefined && !existsSync(disabledMarker(account))
  }

  async setEnabled(enabled: boolean): Promise<void> {
    const account = this.options.account()

    if (!account) {
      throw new Error('work_unavailable')
    }

    if (enabled) {
      if (this.companyCustodyLocked() || this.companyBinding) {
        throw new Error(COMPANY_WORK_CUSTODY_LOCKED_ERROR)
      }
      try {
        unlinkSync(disabledMarker(account))
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
          throw error
        }
      }
    } else {
      writeFileDurably(disabledMarker(account), '')
      await this.stop()
    }
  }

  bindOwnerView(incarnation: WorkIncarnation, contents: WebContents): () => void {
    if (this.current() !== incarnation || contents.isDestroyed() || this.view) {
      throw new Error('work_view_unavailable')
    }

    const view: WorkOwnerView = { contents, incarnation }
    this.view = view
    this.viewStartedAt = Date.now()
    this.startupPhases.clear()

    // Whether the view shows one of Work's own Settings pages, from its own navigations (in place or a load).
    const routed = (_event: unknown, url: string) => {
      if (this.view === view) {
        const onSettings = isWorkSettingsUrl(url, incarnation.origin)
        view.onSettings = onSettings
        this.options.settingsRouteChanged?.(onSettings)

        if (onSettings && view.settingsExit !== 'request') {void this.probeSettingsExit(view, 0)}
      }
    }

    contents.on('did-navigate', routed)
    contents.on('did-navigate-in-page', routed)

    const detach = () => {
      contents.removeListener('did-navigate', routed)
      contents.removeListener('did-navigate-in-page', routed)
      clearTimeout(view.reprobe)

      if (this.view === view) {
        this.view = undefined
        this.options.surfaceModeChanged?.(null)
        this.options.sidebarChanged?.(null)
        this.options.attentionChanged?.(null)
        this.options.settingsRouteChanged?.(null)
      }
    }

    contents.once('destroyed', detach)

    return detach
  }

  async recordBillingUnit(token: unknown, unit: WorkBillingUnit, signal: AbortSignal): Promise<void> {
    if (!this.backendToken || this.backendToken !== token) {
      return
    }

    const incarnation = this.current()

    if (!incarnation) {
      throw new Error('work_billing_unavailable')
    }

    await recordWorkBillingUnit(incarnation.home, unit, signal, () => this.current() === incarnation)
  }

  async readModelAccess(incarnation: WorkIncarnation): Promise<WorkAccess> {
    if (this.current() !== incarnation) {
      return 'unavailable'
    }

    try {
      const access = await this.options.readAccess()

      return this.current() === incarnation ? access : 'unavailable'
    } catch {
      return 'unavailable'
    }
  }

  attention(): WorkAttentionSnapshot | null {
    const last = this.lastAttention

    return last && last.view === this.view && this.current() === last.view.incarnation ? last.snapshot : null
  }

  sidebar(): WorkSidebarSnapshot | null {
    const last = this.lastSidebar

    return last && last.view === this.view && this.current() === last.view.incarnation ? last.snapshot : null
  }

  async getSurfaceMode(): Promise<WorkSurfaceModeSnapshot | null> {
    const view = this.view

    if (!view || this.current() !== view.incarnation || view.contents.isDestroyed() ||
      !this.binding || !sameAccount(this.binding.account, this.options.account())) {
      return null
    }

    const value: unknown = await view.contents.executeJavaScript('window.atumSurfaceMode?.getSurfaceMode() ?? null')

    if (this.view !== view || !this.binding || !sameAccount(this.binding.account, this.options.account())) {
      return null
    }

    return parseSurfaceMode(value)
  }

  /** The band's buttons run T3's own commands in the live owner view (its `window.atumWorkCommands`). */
  async runCommand(command: WorkBandCommand): Promise<boolean> {
    const view = this.view

    if (!WORK_BAND_COMMANDS.includes(command) || !view || this.current() !== view.incarnation || view.contents.isDestroyed() ||
      !this.binding || !sameAccount(this.binding.account, this.options.account())) {
      return false
    }

    // The press landed in the band, outside the view: without keyboard focus the view cannot take
    // the caret New thread puts in its composer, so on an empty draft the button looked dead.
    if (command === 'chat.new') {
      view.contents.focus()
    }

    const ran: unknown = await view.contents.executeJavaScript(`window.atumWorkCommands?.run(${JSON.stringify(command)}) ?? false`)

    return this.view === view && ran === true
  }

  /** The live owner view of the signed-in account, or undefined. */
  private ownedView(): WorkOwnerView | undefined {
    const view = this.view

    return view && this.current() === view.incarnation && !view.contents.isDestroyed() &&
      this.binding && sameAccount(this.binding.account, this.options.account())
      ? view
      : undefined
  }

  /**
   * Notify an already-mounted Work guest that the owner's Work pet changed externally (Settings,
   * Store Adopt/Try, Pop-out, or Hatch) or that Work became visible again. Dispatches a main-world
   * `visibilitychange` event when `!document.hidden` so `W1` `WorkPet.tsx` triggers its existing
   * reread cleanly under `contextIsolation: true` (no-op on older `Work 0.1.31` guests).
   */
  async notifyPetChanged(): Promise<boolean> {
    const view = this.ownedView()
    const binding = this.binding

    if (!view || !binding) {
      return false
    }

    const mainFrameUrl = (view.contents as { mainFrame?: { url?: string } }).mainFrame?.url

    if (typeof mainFrameUrl === 'string' && mainFrameUrl.length > 0 && !mainFrameUrl.startsWith(view.incarnation.origin)) {
      return false
    }

    try {
      const dispatched: unknown = await view.contents.executeJavaScript(
        "(() => { if (typeof document !== 'undefined' && !document.hidden) { document.dispatchEvent(new Event('visibilitychange')); return true } return false })()"
      )

      return dispatched === true && this.view === view && sameAccount(binding.account, this.options.account())
    } catch {
      return false
    }
  }

  /** Settings › Work: route the live view to one of T3's own Settings pages in place (see `workSettingsRouteScript`). */
  async routeSettings(page: WorkSettingsPage, options: WorkSettingsRouteOptions = { machine: 'local' }): Promise<WorkSettingsRouting | null> {
    const view = this.ownedView()

    if (!view || !(WORK_SETTINGS_PAGES as readonly string[]).includes(page) || options.machine !== 'local' ||
      (options.instance !== undefined && (page !== 'providers' || !(WORK_SETTINGS_INSTANCES as readonly string[]).includes(options.instance)))) {
      return null
    }

    const value: unknown = await view.contents.executeJavaScript(workSettingsRouteScript(page, options))

    return this.view === view ? parseRouting(value) : null
  }

  /**
   * S2 Back: the owned view's Settings dialog runs its own dismissal (it saves a typed field first) or declines while a layer
   * above it is open. Null when there is no owned view or the runtime has no close request (Work 0.1.31).
   */
  async requestSettingsClose(): Promise<WorkSettingsCloseAnswer | null> {
    const view = this.ownedView()

    if (!view) {
      return null
    }

    const answer: unknown = await view.contents.executeJavaScript(WORK_SETTINGS_CLOSE_SCRIPT)

    if (this.view !== view || (answer !== 'closing' && answer !== 'declined' && answer !== 'absent')) {
      return null
    }

    // The guest answered, so it carries the request whatever an earlier probe read.
    this.settleSettingsExit(view, 'request')

    return answer
  }

  /**
   * Whether the view answers close requests. `request` is final for the view; `legacy` is reported but read again on a short
   * backoff while the view stays on a Settings route, and on every later Settings navigation, so a runtime whose commands
   * install after the first probe still moves to the hosted frame.
   */
  private async probeSettingsExit(view: WorkOwnerView, attempt: number): Promise<void> {
    if (view.probing || view.settingsExit === 'request') {return}

    clearTimeout(view.reprobe)
    view.probing = true

    let supported: unknown = false

    try {
      supported = await view.contents.executeJavaScript(WORK_SETTINGS_EXIT_SCRIPT)
    } catch {
      // A view that cannot answer reads as the older runtime for now.
    }

    view.probing = false

    // Read afresh: a close request the guest answered may have settled `request` while this probe was out.
    if (this.view !== view || this.exitSettled(view)) {return}

    if (supported === true) {
      this.settleSettingsExit(view, 'request')

      return
    }

    this.settleSettingsExit(view, 'legacy')

    const delay = WORK_SETTINGS_EXIT_REPROBE_MS[attempt]

    if (view.onSettings && delay !== undefined) {
      view.reprobe = setTimeout(() => {
        if (this.view === view && view.onSettings) {void this.probeSettingsExit(view, attempt + 1)}
      }, delay)
      view.reprobe.unref?.()
    }
  }

  private exitSettled(view: WorkOwnerView): boolean {
    return view.settingsExit === 'request'
  }

  private settleSettingsExit(view: WorkOwnerView, exit: 'request' | 'legacy'): void {
    if (exit === 'request') {clearTimeout(view.reprobe)}

    if (view.settingsExit === exit) {return}

    view.settingsExit = exit
    this.options.settingsExitChanged?.(exit)
  }

  /** The Settings trip's Back: the view returns to the entry it was on (see `workEntryReturnScript`). */
  async returnToEntry(entry: string): Promise<boolean> {
    const view = this.ownedView()

    if (!view || !entry || entry.length > 200) {
      return false
    }

    const stepped: unknown = await view.contents.executeJavaScript(workEntryReturnScript(entry))

    return this.view === view && stepped === true
  }

  async openRelayApproval({ threadId, runId }: WorkRelayApprovalTarget): Promise<boolean> {
    const view = this.ownedView()
    const binding = this.binding

    if (!view || !binding) {
      return false
    }

    const opened: unknown = await view.contents.executeJavaScript(
      `window.atumWorkCommands?.openRelayApproval?.(${JSON.stringify(threadId)}, ${JSON.stringify(runId)}) ?? false`
    )

    return opened === true && this.view === view && sameAccount(binding.account, this.options.account())
  }

  async setSurfaceMode(projectId: string, mode: 'work' | 'code'): Promise<void> {
    const view = this.view

    if (!view || this.current() !== view.incarnation || view.contents.isDestroyed() || !this.binding || !sameAccount(this.binding.account, this.options.account())) {
      throw new Error('work_unavailable')
    }

    if (!projectId || projectId.length > 255 || (mode !== 'work' && mode !== 'code')) {
      throw new Error('work_mode_invalid')
    }

    await view.contents.executeJavaScript(`window.atumSurfaceMode ? window.atumSurfaceMode.setSurfaceMode(${JSON.stringify(projectId)}, ${JSON.stringify(mode)}) : Promise.reject(new Error('work_unavailable'))`)

    if (this.view !== view) {
      throw new Error('work_unavailable')
    }
  }

  registerOwnerPreload(): void {
    // Keep the channel registered so stale preloads/renderers fall back cleanly without unhandled IPC errors.
    ipcMain.handle(WORK_LEARNING_CHANNEL, async () => ({ status: 'standalone' as const }))

    for (const channel of [WORK_PEER_ENVIRONMENTS_GET_CHANNEL, WORK_PEER_ENVIRONMENTS_REFRESH_CHANNEL]) {
      ipcMain.handle(channel, async (event): Promise<WorkPeerEnvironmentsSnapshot> => {
        const view = this.ownerCaller(event)
        const empty = { revision: 0, peers: [] }

        if (!view || !this.options.peerEnvironments) {return empty}

        try {
          const snapshot = await this.options.peerEnvironments(channel === WORK_PEER_ENVIRONMENTS_REFRESH_CHANNEL)

          return this.ownerCaller(event) === view ? snapshot : empty
        } catch {
          return empty
        }
      })
    }
    ipcMain.handle(WORK_ASSERTION_CHANNEL, async event => {
      const view = this.ownerCaller(event)
      const account = this.options.account()

      if (!view || !account || !this.binding || !sameAccount(this.binding.account, account)) {
        throw new Error('work_unavailable')
      }

      const assertion = await this.options.connectAssertion?.()

      if (!assertion || this.ownerCaller(event) !== view || !sameAccount(account, this.options.account())) {
        throw new Error('work_unavailable')
      }

      return assertion
    })
    ipcMain.handle('atum:work:startup-phase', (event, phase: unknown) => {
      if (!this.ownerCaller(event) || typeof phase !== 'string' ||
        !['ws-connected', 'providers-ready', 'threads-painted'].includes(phase) || this.startupPhases.has(phase)) {return}

      if (phase === 'threads-painted') {event.sender.setBackgroundThrottling(true)}
      this.startupPhases.add(phase)
      this.options.log?.(phase, Date.now() - this.viewStartedAt)
    })
    ipcMain.handle(MATRIX_WORK_IPC.surfaceModeChanged, (event, value: unknown) => {
      if (!this.ownerCaller(event)) {
        return
      }

      this.options.surfaceModeChanged?.(parseSurfaceMode(value))
    })
    ipcMain.handle(MATRIX_WORK_IPC.sidebarChanged, (event, value: unknown) => {
      const view = this.ownerCaller(event)
      const snapshot = parseWorkSidebar(value)

      if (!view || !snapshot) {
        return
      }

      this.lastSidebar = { view, snapshot }
      this.options.sidebarChanged?.(snapshot)
    })
    ipcMain.handle(MATRIX_WORK_IPC.attentionChanged, (event, value: unknown) => {
      const view = this.ownerCaller(event)
      const snapshot = parseWorkAttention(value)

      if (!view || !snapshot) {
        return
      }

      this.lastAttention = { view, snapshot }
      this.options.attentionChanged?.(snapshot)
    })
    ipcMain.handle(WORK_ACCESS_CHANNEL, async event => {
      const view = this.ownerCaller(event)

      if (!view) {
        return 'unavailable'
      }

      const access = await this.readModelAccess(view.incarnation)

      return this.ownerCaller(event) === view ? access : 'unavailable'
    })
    ipcMain.handle(WORK_OPEN_PROTONS_CHANNEL, async event => {
      if (!this.ownerCaller(event)) {
        return false
      }

      try {
        await this.options.openProtons()

        return true
      } catch {
        return false
      }
    })
    ipcMain.handle(WORK_PET_GET_CHANNEL, async (event): Promise<WorkPetHostState> => {
      const view = this.ownerCaller(event)
      const account = this.options.account()

      if (!view || !account || !this.binding || !sameAccount(this.binding.account, account) || !this.options.getPet) {
        return { enabled: false, status: 'unavailable' }
      }

      try {
        const result = await this.options.getPet()

        if (this.ownerCaller(event) !== view || !sameAccount(account, this.options.account())) {
          return { enabled: false, status: 'unavailable' }
        }

        return result ?? { enabled: false, status: 'unavailable' }
      } catch (error) {
        return workPetErrorHostState(error)
      }
    })
    ipcMain.handle(WORK_PET_WRITE_CHANNEL, async (event, value: unknown): Promise<WorkPetHostState> => {
      const view = this.ownerCaller(event)
      const account = this.options.account()
      const patch = parseWorkPetWritePatch(value)

      if (!view || !account || !this.binding || !sameAccount(this.binding.account, account) || !patch || !this.options.writePet) {
        return { enabled: false, status: 'unavailable' }
      }

      try {
        const result = await this.options.writePet(patch, { key: account.key, generation: account.generation })

        if (this.ownerCaller(event) !== view || !sameAccount(account, this.options.account())) {
          return { enabled: false, status: 'unavailable' }
        }

        return result ?? { enabled: false, status: 'unavailable' }
      } catch (error) {
        return workPetErrorHostState(error)
      }
    })
    ipcMain.handle(WORK_PET_OPEN_STORE_CHANNEL, async event => {
      const view = this.ownerCaller(event)
      const account = this.options.account()

      if (!view || !account || !this.binding || !sameAccount(this.binding.account, account) || !this.options.openPetStore) {
        return
      }

      try {
        await this.options.openPetStore()
      } catch {
        // Navigation is best-effort; never leak host errors across the guest preload boundary.
      }
    })
    ipcMain.handle(WORK_PET_OPEN_OVERLAY_CHANNEL, async event => {
      const view = this.ownerCaller(event)
      const account = this.options.account()

      if (!view || !account || !this.binding || !sameAccount(this.binding.account, account) || !this.options.openPetOverlay) {
        return
      }

      try {
        await this.options.openPetOverlay()
      } catch {
        // Overlay open is best-effort; never leak host errors across the guest preload boundary.
      }
    })
    ipcMain.handle(WORK_OPEN_HOST_SETTINGS_CHANNEL, (event, value: unknown) => {
      const target = this.ownerCaller(event) ? parseWorkHostSettingsTarget(value) : null

      if (!target || !this.options.openHostSettings) {
        return false
      }

      this.options.openHostSettings(target)

      return true
    })
    ipcMain.handle(WORK_SETTINGS_CLOSED_CHANNEL, event => {
      if (!this.ownerCaller(event) || !this.options.settingsClosed) {
        return false
      }

      this.options.settingsClosed()

      return true
    })
    ipcMain.handle(WORK_PROVIDER_SIGN_IN_CHANNEL, async (event, value: unknown) => {
      const url = this.ownerCaller(event) && workProviderSignInUrl(value)

      if (!url) {
        return false
      }

      try {
        await shell.openExternal(url)

        return true
      } catch {
        return false
      }
    })
    ipcMain.handle(WORK_ANTIGRAVITY_SIGN_IN_COPY_CHANNEL, (event, value: unknown) => {
      const url = this.ownerCaller(event) && workProviderSignInUrl({ provider: 'antigravity', url: value })

      if (!url) {
        return false
      }

      try {
        clipboard.writeText(url)

        return true
      } catch {
        return false
      }
    })
    ipcMain.handle(WORK_DELIVERABLE_STATUS_CHANNEL, async (event, value: unknown) => {
      const view = this.ownerCaller(event)
      const account = this.binding?.account

      if (!view || !account) {return null}
      const status = await this.options.deliverableStatus(account, value)

      return this.ownerCaller(event) === view ? status : null
    })
    ipcMain.handle(WORK_DELIVERABLE_OPEN_CHANNEL, async (event, value: unknown) => {
      const view = this.ownerCaller(event)
      const account = this.binding?.account

      if (!view || !account) {return false}

      return this.options.openDeliverable(account, value, () => this.ownerCaller(event) === view)
    })
    ipcMain.handle(WORK_VIEW_STATE_GET_CHANNEL, async (event): Promise<WorkViewStateImportPayload> => {
      const view = this.ownerCaller(event)
      const account = this.options.account()

      if (!view || !account || !this.binding || !sameAccount(this.binding.account, account) || !this.options.getViewStateImport) {
        return { version: 1, candidates: [] }
      }

      try {
        const payload = await this.options.getViewStateImport(account, view.incarnation.origin)

        if (this.ownerCaller(event) !== view || !sameAccount(account, this.options.account())) {
          return { version: 1, candidates: [] }
        }

        return payload
      } catch {
        return { version: 1, candidates: [] }
      }
    })
    ipcMain.handle(WORK_VIEW_STATE_CONFIRM_CHANNEL, async (event, value: unknown): Promise<boolean> => {
      const view = this.ownerCaller(event)
      const account = this.options.account()
      const origins = parseConfirmedViewStateOrigins(value)

      if (!view || !account || !this.binding || !sameAccount(this.binding.account, account) || !origins || !this.options.confirmViewStateImport) {
        return false
      }

      try {
        const confirmed = await this.options.confirmViewStateImport(account, view.incarnation.origin, origins)

        return confirmed && this.ownerCaller(event) === view && sameAccount(account, this.options.account())
      } catch {
        return false
      }
    })
    ipcMain.handle(WORK_VIEW_STATE_MIRROR_CHANNEL, async (event, value: unknown): Promise<boolean> => {
      const view = this.ownerCaller(event)
      const account = this.options.account()
      if (!view || !account || !this.binding || !sameAccount(this.binding.account, account) || !this.options.saveViewStateMirror) {
        return false
      }
      const update = parseViewStateMirrorUpdate(value)
      if (!update) {return false}

      try {
        const saved = await this.options.saveViewStateMirror(account, view.incarnation.origin, update)

        return saved && this.ownerCaller(event) === view && sameAccount(account, this.options.account())
      } catch {
        return false
      }
    })
  }

  private ownerCaller(event: IpcMainInvokeEvent) {
    const view = this.view
    const frame = event.senderFrame

    if (!view || !this.binding || !sameAccount(this.binding.account, this.options.account()) ||
      view.contents !== event.sender || this.current() !== view.incarnation ||
      !frame || frame.detached || frame.parent !== null) {
      return undefined
    }

    try {
      return new URL(frame.url).origin === view.incarnation.origin ? view : undefined
    } catch {
      return undefined
    }
  }
}

/** Work's off switch for one account home (§8.5). Readable without an owner: it is a file in the home. */
export function workDisabledMarker(root: string) {
  return join(root, 'work-disabled')
}

function disabledMarker(account: Account) {
  return workDisabledMarker(account.root)
}

function supported() {
  return process.platform === 'darwin' && process.arch === 'arm64'
}

function parseSurfaceMode(value: unknown): WorkSurfaceModeSnapshot | null {
  if (!value || typeof value !== 'object') {
      return null
    }

  const row = value as Record<string, unknown>

  return typeof row.projectId === 'string' && row.projectId.length > 0 && row.projectId.length <= 255 && (row.mode === 'work' || row.mode === 'code')
    ? { projectId: row.projectId, mode: row.mode } : null
}
