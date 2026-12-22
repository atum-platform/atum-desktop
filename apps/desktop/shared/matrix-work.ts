import { type AccountConnectionsView } from './account-connections'
import { type AtumPetBinding, parsePetBinding } from './atum-account-preferences'
import type { FirstRunLabels } from './first-run-labels'
import {
  isProviderUpdateAction,
  isProviderUpdatePlan,
  type ProviderUpdateAction,
  type ProviderUpdatePlan,
  type ProviderUpdatesSnapshot
} from './matrix-provider-updates'
import type {
  WorkPetCatalog,
  WorkPetHostState,
  WorkPetSnapshot,
  WorkPetView,
  WorkPetWritePatch
} from './matrix-work-pet'
import {
  isWorkRelayPriorityRevision,
  parseWorkRelayDeviceOrder,
  type WorkOwnerMacsResult,
  type WorkRelayPriorityResult
} from './matrix-work-priority'
import { WORK_RELAY_PLANS, type WorkRelayPlan } from './matrix-work-relay'
import { WORK_RELAY_EFFORTS } from './matrix-work-relay'
import type { WorkPlanModel, WorkRelayApprovalTarget, WorkRelayEffort, WorkRelayLimit, WorkRelayMachine, WorkRelaySelection } from './matrix-work-relay'

export type { WorkPetCatalog, WorkPetHostState, WorkPetSnapshot, WorkPetView, WorkPetWritePatch }

/**
 * The Work surface (self-work slice A, lane DW): what the Matrix window may know about Work on this Mac.
 *
 * Main projects the native Work owner view and plan usage into this read-only shape.
 */

export const MATRIX_WORK_IPC = {
  request: 'matrix:work:request',
  changed: 'matrix:work:changed',
  bootstrapUpdated: 'matrix:work:bootstrap-updated',
  surfaceModeChanged: 'matrix:work:surface-mode-changed',
  sidebarChanged: 'matrix:work:sidebar-changed',
  attentionChanged: 'matrix:work:attention-changed',
  /** Main → window: a Settings trip into Work's own pages ended (`WorkSettingsTripEnded`). */
  settingsTripEnded: 'matrix:work:settings-trip-ended',
  /** Main → window: Work's own gear (or another guest control) asked for a section of Atum's Settings (`WorkHostSettingsTarget`). */
  hostSettingsRequested: 'matrix:work:host-settings-requested',
  /** Main → window: background AI plan updates changed (`ProviderUpdatesSnapshot | null`, REQ-PROVIDER-AUTO-UPDATE-01). */
  providerUpdatesChanged: 'matrix:work:provider-updates-changed'
} as const

/** Push invalidation from main whenever model bootstrap, plan status, or consent revisions change. */
export interface WorkBootstrapUpdatedEvent {
  revision: number
  principals?: readonly string[]
  reason: 'bootstrap' | 'selection' | 'consent' | 'plan_status' | 'heartbeat' | 'wake'
}

/** The launch and welcome share the same upper bound for a starting Work catalog. */
export const WORK_STARTUP_PLAN_WAIT_MS = 15_000

/** A paired Work view can wait this long from welcome start for its provider probe and publication. */
export const WORK_STARTUP_PLAN_READY_WAIT_MS = 30_000

/** The owner's own Work view, which fills the page. */
export type MatrixWorkViewState =
  /** The server is starting or the view is signing in. */
  | 'starting'
  /** The Work guest is signed in and ready to render. */
  | 'ready'
  /** It could not start or sign in: one line and "Try again". */
  | 'unavailable'
  /** Work is turned off on this Mac (§8.5): nothing runs until it is turned back on. */
  | 'off'

/** One Mac the consent can name: this one, or another of the owner's Macs with Work that reported a plan. */
export interface MatrixWorkConsentMac {
  id: string
  thisMac: boolean
  named: boolean
  /** The owner's own label for the Mac (the device registry's display name), when the read carried one. Never a hostname or an id. */
  name?: string
}

/**
 * Gate 4b-2, the account's consent for background use of the plan, as the owner's page reads it. Default off. No token, login,
 * e-mail or plan name is part of it.
 */
export interface MatrixWorkPlanConsent {
  state: 'on' | 'off'
  allOwnerAgents?: boolean
  /** Principals of the assistants named. */
  agents: string[]
  /** Principals the owner may name: the owner’s active assistants and any the record names. */
  eligible: string[]
  macs: MatrixWorkConsentMac[]
  alsoWhenScheduled: boolean
  /** The platform's time of the grant (ms). Kept after a revoke. */
  grantedAt?: number
  /** The platform's time of an explicit revoke (ms), when present on the record. */
  revokedAt?: number
}

export interface MatrixWorkPlanConsentInput {
  agents: string[]
  macs: string[]
  alsoWhenScheduled: boolean
}

/**
 * Account-level once-and-done Work subscription consent (`work_account_consent_read` / `_set` / `_revoke`).
 * Covers all connected plans, active enrolled Macs, and eligible personal assistants for the owner unless
 * revoked (`state === 'off'`) or individually paused (`pausedPlans`).
 */
export interface WorkAccountConsentRecord {
  state: 'on' | 'off'
  alsoWhenScheduled: boolean
  revision: number
  grantedAt?: number
  revokedAt?: number
  pausedPlans: WorkRelayPlan[]
}

export interface WorkAccountConsentSetInput {
  alsoWhenScheduled: boolean
  resumePlan?: WorkRelayPlan
  /**
   * The first run's one-click opt-in (platform 0616): the platform grants only when the account has no account-level or legacy
   * per-plan consent history, checked under the owner lock, and refuses otherwise with `WORK_ACCOUNT_CONSENT_ALREADY_CONFIGURED`.
   * Settings omits it, so a deliberate re-allow after a revoke still works there. Never combined with `resumePlan`.
   */
  onlyIfUntouched?: true
}

/** The platform's refusal of an `onlyIfUntouched` grant: the account already decided once (on any Mac, for any plan). */
export const WORK_ACCOUNT_CONSENT_ALREADY_CONFIGURED = 'work_account_consent_already_configured'

/** Token-free status and built-in models from this Mac's direct T3 publication. */
export interface WorkAgentPlans {
  published: boolean
  plans: Partial<Record<WorkRelayPlan, {
    state: 'connected' | 'disconnected'
    models?: readonly WorkPlanModel[]
  }>>
  /** Revision of the selection read, including an empty selection. Older bridges omit it. */
  selectionRevision?: number
  selection: WorkRelaySelection | null
  /**
   * The owner's Macs that report each plan, so a plan row can show which Mac serves it (dimmed
   * while that Mac is off). Absent when the account read failed: the rows then show no Macs.
   */
  machines?: Partial<Record<WorkRelayPlan, readonly WorkRelayMachine[]>>
  /**
   * The thinking levels the platform keeps with a plan selection. Absent until the platform's
   * selection carries a level: the picker then offers no thinking column for plan models.
   */
  efforts?: readonly WorkRelayEffort[]
  /**
   * The platform's per-assistant plan eligibility (`atum.agent-model-bootstrap` `planEligibility`): whether the plan is
   * selectable for this assistant and through which Macs. Absent when the bootstrap was not read.
   */
  eligibility?: Partial<Record<WorkRelayPlan, { status: 'selectable' | 'connect' | 'unavailable'; machines: readonly string[] }>>
  /**
   * Explicit freshness/error status (`ok` = live verified, `stale_cached` = preserved last verified
   * snapshot after refresh failure, `error` = failed with no cached snapshot).
   */
  status?: 'ok' | 'stale_cached' | 'error'
  /** Stable non-secret error code when `status` is `stale_cached` or `error`. */
  errorCode?: string
  /** Epoch ms when the cached snapshot became stale due to a failed refresh. */
  staleAt?: number
}

export interface MatrixWorkProjection {
  guest?: MatrixWorkGuest
  /** Changes when native plan facts or cloud publication become available. */
  planStatusRevision?: number
  /**
   * Work's providers have answered on this Mac, so its plan facts (and a plan read) are current.
   * False while Work is still starting: the window names no plan model and shows no plan warning
   * until then (owner 2026-11-29, the launch blip). Absent from an older main.
   */
  plansReady?: boolean
  /**
   * True until this Work's first eligible relay publication attempt has settled (published or not). Until then a plan
   * that reads unpublished is pending, never unavailable (REQ-COLD-BOOT-RELAY-MODEL-ERROR-P0). Absent once it settled,
   * when Work cannot publish (off, plan reporting off), and from an older main.
   */
  publicationPending?: true
  /** This Mac's device service id, when enrolled: a plan selection pinned to it waits on this Mac's Work. */
  deviceServiceId?: string
  planLimits?: readonly WorkRelayLimit[]
  view: MatrixWorkViewState
  /** The Atum provider's balance read (lane S). No figure ever crosses. */
  protons: 'ok' | 'empty' | 'unknown'
  /**
   * True while the view is on one of Work's own Settings routes (`/settings/...`), as its navigations report; absent
   * otherwise. A host that offers `leaveSettings` reports it, so a Settings trip's "Work settings" Back stays only while
   * it holds. An older host reports nothing: the trip then keeps its Back until the person uses it or leaves Work.
   */
  settingsRoute?: true
  /**
   * How this runtime leaves Work's own pages (REQ-SETTINGS-STREAMLINE-01 S2). `request`: the guest answers
   * `requestSettingsClose` and reports its own finished close, so the window's Back asks it to close (`closeSettings`) and
   * reopens Settings only on `settingsTripEnded: closed`. `legacy` (Work 0.1.31): the trip's Back steps T3's history from
   * the host (`leaveSettings`). Absent until the view has shown a Settings route; read absent as `legacy`.
   */
  settingsExit?: 'request' | 'legacy'
}

/** A one-use mount descriptor for an inert guest. WorkSession navigates it from main. */
export interface MatrixWorkGuest {
  partition: string
  src: string
}

export interface WorkSurfaceModeSnapshot { projectId: string; mode: 'work' | 'code' }

/**
 * The view's thread list: open, and its right edge in the view's CSS pixels (the band lines ← → up with it); and
 * whether T3's own history can step back / forward, so the window's ← → go through it first; and the open
 * thread's right panel ('open' / 'closed'; absent while the view has none to offer), so its toggle sits on the
 * title bar's right as every screen's does.
 */
export interface WorkSidebarSnapshot {
  open: boolean
  edge: number
  back?: boolean
  forward?: boolean
  rightPanel?: 'open' | 'closed'
  /** The open thread, so the title bar names it; null when none is open, absent from older views. */
  thread?: WorkOpenThread | null
}

/** The open thread as the view reports it: its title, its project's name and its branch. */
export interface WorkOpenThread { title: string; repo?: string; branch?: string }

const THREAD_TEXT_MAX = 500

/** A thread entry from the view: a title, then repo and branch when it has them. Anything else names no thread. */
export function parseWorkOpenThread(value: unknown): WorkOpenThread | null {
  if (!value || typeof value !== 'object') {
    return null
  }

  const row = value as Record<string, unknown>
  const text = (entry: unknown) => (typeof entry === 'string' && entry.length <= THREAD_TEXT_MAX ? entry.trim() : '')
  const title = text(row.title)

  if (!title) {
    return null
  }

  const repo = text(row.repo)
  const branch = text(row.branch)

  return { title, ...(repo ? { repo } : {}), ...(branch ? { branch } : {}) }
}

/** A report from the view, or null when it is not one (the view is another origin's page). */
export function parseWorkSidebar(value: unknown): WorkSidebarSnapshot | null {
  if (!value || typeof value !== 'object') {
    return null
  }

  const row = value as Record<string, unknown>

  const history = (entry: unknown) => entry === undefined || typeof entry === 'boolean'

  const panel = row.rightPanel === undefined || row.rightPanel === 'open' || row.rightPanel === 'closed'

  return typeof row.open === 'boolean' && typeof row.edge === 'number' && Number.isFinite(row.edge) && row.edge >= 0 && row.edge <= 10_000 &&
    history(row.back) && history(row.forward) && panel
    ? {
        open: row.open,
        edge: Math.round(row.edge),
        ...(row.back ? { back: true } : {}),
        ...(row.forward ? { forward: true } : {}),
        ...(row.rightPanel ? { rightPanel: row.rightPanel as 'open' | 'closed' } : {}),
        ...(row.thread !== undefined ? { thread: parseWorkOpenThread(row.thread) } : {})
      }
    : null
}

/**
 * What waits in the view's thread list, for Work's rail badge (layout r2 G) and the pop-out pet:
 * threads asking the person (an approval or an answer), threads actively working, and threads that
 * finished since the person last looked. Counts only.
 */
export interface WorkAttentionSnapshot { waiting: number; finished: number; working?: number }

export function parseWorkAttention(value: unknown): WorkAttentionSnapshot | null {
  if (!value || typeof value !== 'object') {
    return null
  }

  const row = value as Record<string, unknown>
  const count = (entry: unknown) => typeof entry === 'number' && Number.isInteger(entry) && entry >= 0 && entry <= 10_000

  if (!count(row.waiting) || !count(row.finished)) {
    return null
  }

  if (row.working !== undefined && !count(row.working)) {
    return null
  }

  return {
    waiting: row.waiting as number,
    finished: row.finished as number,
    working: row.working === undefined ? 0 : (row.working as number)
  }
}

/** T3 commands the Work title band offers as buttons over the roster column (spec §1.4). */
export const WORK_BAND_COMMANDS = ['sidebar.toggle', 'chat.new', 'chat.newWorktree', 'project.add', 'history.back', 'history.forward', 'rightPanel.toggle'] as const
export type WorkBandCommand = (typeof WORK_BAND_COMMANDS)[number]

/**
 * Work's own Settings pages Atum's Settings may open (T3 routes `/settings/<page>`). Only these names cross; never a URL.
 * Settings › Work links to each of them (`SETTINGS_WORK_LINKS` is this list), so there is one list, not two.
 */
export const WORK_SETTINGS_PAGES = ['chat', 'appearance', 'keybindings', 'providers', 'general'] as const
export type WorkSettingsPage = (typeof WORK_SETTINGS_PAGES)[number]

/**
 * The provider instances a Desktop-originated Providers page may name: T3's built-in plan instances
 * (`PLAN_PROVIDER_BY_INSTANCE`) and the local plans (`WORK_LOCAL_PLANS`). A test keeps the three lists in step.
 */
export const WORK_SETTINGS_INSTANCES = ['codex', 'claudeAgent', 'antigravity', 'opencode', 'copilot', 'kiro', 'openrouter-free'] as const
export type WorkSettingsInstance = (typeof WORK_SETTINGS_INSTANCES)[number]

/** What a Desktop-originated Work page opens with. `trip` is the window's trip serial, when the opener has a way back. */
export interface WorkSettingsOpenOptions {
  instance?: WorkSettingsInstance
  trip?: number
}

/** The guest's answer to a close request: its dialog started closing, a layer above it declined, or no dialog is mounted. */
export type WorkSettingsCloseAnswer = 'closing' | 'declined' | 'absent'

/** How a trip into Work's own pages ended. Only `closed` (the guest's own finished close) restores the window. */
export interface WorkSettingsTripEnded {
  serial: number
  outcome: 'closed' | 'left' | 'cancelled'
}

/** The sections of Atum's Settings a Work guest may ask for (S1). Each is an existing `MatrixSettingsPane` id. */
export const WORK_HOST_SETTINGS_TARGETS = ['work', 'aiPlans', 'appearance', 'notifications', 'billing'] as const
export type WorkHostSettingsTarget = (typeof WORK_HOST_SETTINGS_TARGETS)[number]

export function parseWorkHostSettingsTarget(value: unknown): WorkHostSettingsTarget | null {
  return WORK_HOST_SETTINGS_TARGETS.find(each => each === value) ?? null
}

export function isWorkSettingsTripSerial(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0
}

import { isWorkLocalPlan, isWorkLocalPlanAction, type WorkLocalPlan, type WorkLocalPlanAction, type WorkLocalPlanStates } from './work-local-plans'

export interface WorkPetPublishInput {
  operationId: string
  displayName: string
  description: string
  bundle: unknown
}

export type MatrixWorkRequest =
  | { kind: 'getSurfaceMode' }
  | { kind: 'getSidebar' }
  | { kind: 'getAttention' }
  | { kind: 'runCommand'; command: WorkBandCommand }
  | ({ kind: 'openRelayApproval' } & WorkRelayApprovalTarget)
  | { kind: 'setSurfaceMode'; projectId: string; mode: 'work' | 'code' }
  | { kind: 'readAgentPlans'; principal: string }
  | { kind: 'selectRelay'; principal: string; model: string; plan?: WorkRelayPlan; effort?: WorkRelayEffort; expectedRevision?: number }
  /** The owner's Mac order for AI plan turns: the platform's read, and its compare-and-set write. */
  | { kind: 'readRelayPriority' }
  | { kind: 'setRelayPriority'; expectedRevision: number; deviceOrder: string[] }
  /** The owner's own enrolled Macs, with what is known about each. */
  | { kind: 'readOwnerMacs' }
  | { kind: 'read' }
  | { kind: 'open' }
  | { kind: 'retry' }
  /** Gate 4a: open T3's own Codex connect screen inside Work. Atum never sees the login. `trip`: the opener's trip serial. */
  | { kind: 'openPlanConnect'; plan?: WorkRelayPlan; trip?: number }
  /** Settings › Work: open one of T3's own Settings pages inside Work (the caller shows the Work page). */
  | ({ kind: 'openSettings'; page: WorkSettingsPage } & WorkSettingsOpenOptions)
  /** Legacy trip's Back (Work 0.1.31): return the view to the entry it was on before Settings opened a page. True when it stepped. */
  | { kind: 'leaveSettings' }
  /** S2 Back: ask the guest's own Settings dialog to close by its own rules. */
  | { kind: 'closeSettings' }
  /** Work left through the window's rail mid-trip: end the trip with this serial (a stale serial changes nothing). */
  | { kind: 'cancelSettingsTrip'; serial: number }
  | { kind: 'readPlanConsent'; plan?: WorkRelayPlan }
  | { kind: 'setPlanConsent'; consent: MatrixWorkPlanConsentInput; plan?: WorkRelayPlan }
  | { kind: 'revokePlanConsent'; plan?: WorkRelayPlan }
  | { kind: 'readAccountConsent' }
  | { kind: 'setAccountConsent'; input: WorkAccountConsentSetInput }
  | { kind: 'revokeAccountConsent' }
  | { kind: 'readConnections' }
  /** First run: this Mac's four connections and their plan names, as T3 reports them (local only). */
  | { kind: 'readPlanLabels' }
  | { kind: 'readLocalPlans' }
  | { kind: 'localPlanAction'; plan: WorkLocalPlan; action: WorkLocalPlanAction; trip?: number }
  /** Background AI plan updates (REQ-PROVIDER-AUTO-UPDATE-01): the read, and the manual fallback in Settings › Connections › AI plans. */
  | { kind: 'readProviderUpdates' }
  | { kind: 'providerUpdateAction'; action: ProviderUpdateAction; plan?: ProviderUpdatePlan }
  /** Settings: Work itself on or off for this account on this Mac (§8.5). */
  | { kind: 'setWork'; on: boolean }
  /** Owner-level Work pet (REQ-PETS-TO-WORK-01 D2). */
  | { kind: 'readPet' }
  | { kind: 'writePet'; revision: number; pet: AtumPetBinding }
  | { kind: 'readPetCatalog' }
  | { kind: 'publishGeneratedPet'; input: WorkPetPublishInput }
  | { kind: 'beginPetVisit' }
  | { kind: 'openPetOverlay' }
  | { kind: 'notifyPetChanged' }

export interface MatrixWorkBridge {
  getSurfaceMode(): Promise<WorkSurfaceModeSnapshot | null>
  /** Runs one of T3's own commands in the owner view; false when the view did not take it. */
  runCommand?(command: WorkBandCommand): Promise<boolean>
  openRelayApproval?(target: WorkRelayApprovalTarget): Promise<boolean>
  setSurfaceMode(projectId: string, mode: 'work' | 'code'): Promise<void>
  onSurfaceModeChanged(listener: (snapshot: WorkSurfaceModeSnapshot | null) => void): () => void
  /** The view's thread list as it last reported it; null before a report. */
  getSidebar?(): Promise<WorkSidebarSnapshot | null>
  onSidebarChanged?(listener: (snapshot: WorkSidebarSnapshot | null) => void): () => void
  /** The view's threads that wait for the person or finished unseen; null before a report. */
  getAttention?(): Promise<WorkAttentionSnapshot | null>
  onAttentionChanged?(listener: (snapshot: WorkAttentionSnapshot | null) => void): () => void
  readAgentPlans?(principal: string): Promise<WorkAgentPlans | null>
  selectRelay?(principal: string, model: string, plan?: WorkRelayPlan, effort?: WorkRelayEffort, expectedRevision?: number): Promise<WorkRelaySelection>
  /** The owner's Mac order. A refusal is the platform's own status and code, never an empty order. Absent on older hosts. */
  readRelayPriority?(): Promise<WorkRelayPriorityResult>
  /** Saves the order only while the platform still holds `expectedRevision`. A conflict changes nothing. */
  setRelayPriority?(expectedRevision: number, deviceOrder: readonly string[]): Promise<WorkRelayPriorityResult>
  readOwnerMacs?(): Promise<WorkOwnerMacsResult>
  /** Null: Work is not available for this account on this build, so the rail has no Work entry. */
  read(): Promise<MatrixWorkProjection | null>
  /** Start Work immediately, without waiting for background prewarm. */
  open(): Promise<void>
  /** After `unavailable`: restart the server and sign the view in again. */
  retry(): Promise<void>
  /** Open T3's own Codex connect screen in Work's view (the caller shows the Work page). `trip`: the opener's trip serial. */
  openPlanConnect(plan?: WorkRelayPlan, trip?: number): Promise<void>
  /** Open one of T3's own Settings pages in Work's view (the caller shows the Work page). Absent on older hosts. */
  openSettings?(page: WorkSettingsPage, options?: WorkSettingsOpenOptions): Promise<void>
  /**
   * The legacy trip's Back (`settingsExit: 'legacy'`): the view returns to the thread it showed before `openSettings`, inside
   * T3's own history (no reload when the view routed in place). False when there is nothing to return to. Absent on older hosts.
   */
  leaveSettings?(): Promise<boolean>
  /** S2 Back (`settingsExit: 'request'`): the guest's dialog closes by its own rules, or declines. Absent on older hosts. */
  closeSettings?(): Promise<WorkSettingsCloseAnswer>
  /** Work left through the rail mid-trip: main ends the matching trip as `cancelled`. False for a stale serial. */
  cancelSettingsTrip?(serial: number): Promise<boolean>
  onSettingsTripEnded?(listener: (event: WorkSettingsTripEnded) => void): () => void
  /** Work's own gear asked for a section of Atum's Settings (S1). */
  onHostSettingsRequested?(listener: (target: WorkHostSettingsTarget) => void): () => void
  readPlanConsent(plan?: WorkRelayPlan): Promise<MatrixWorkPlanConsent>
  /** The platform confirms the write. A separate read loads the detailed view. */
  setPlanConsent(consent: MatrixWorkPlanConsentInput, plan?: WorkRelayPlan): Promise<Pick<MatrixWorkPlanConsent, 'state'>>
  readConnections?(): Promise<AccountConnectionsView | null>
  /** First run: this Mac's four connections (ChatGPT, Claude, Antigravity, OpenCode) and T3's plan names. */
  readPlanLabels?(): Promise<FirstRunLabels>
  readLocalPlans?(): Promise<WorkLocalPlanStates>
  /** Background AI plan updates; null while Work is not running. Absent on older hosts. */
  readProviderUpdates?(): Promise<ProviderUpdatesSnapshot | null>
  /** Manual fallback from Settings › Connections › AI plans: check now, update now, try again. */
  providerUpdateAction?(action: ProviderUpdateAction, plan?: ProviderUpdatePlan): Promise<ProviderUpdatesSnapshot | null>
  onProviderUpdatesChanged?(listener: (snapshot: ProviderUpdatesSnapshot | null) => void): () => void
  localPlanAction?(plan: WorkLocalPlan, action: WorkLocalPlanAction, trip?: number): Promise<string | void>
  /** One tap, every Mac: revoke the platform's account-wide consent record. */
  revokePlanConsent(plan?: WorkRelayPlan): Promise<Pick<MatrixWorkPlanConsent, 'state'>>
  /** Account-level once-and-done Work subscription consent. Absent on older hosts. */
  readAccountConsent?(): Promise<WorkAccountConsentRecord>
  setAccountConsent?(input: WorkAccountConsentSetInput): Promise<WorkAccountConsentRecord>
  revokeAccountConsent?(): Promise<WorkAccountConsentRecord>
  /** Turn Work on or off on this Mac. Off stops what runs and refuses to start it; on lets it start again. */
  setWork(on: boolean): Promise<void>
  /** Owner-level Work pet read/write/catalog/visit and pop-out overlay (REQ-PETS-TO-WORK-01 D2). */
  readPet?(): Promise<WorkPetView>
  writePet?(revision: number, pet: AtumPetBinding): Promise<WorkPetView>
  readPetCatalog?(): Promise<WorkPetCatalog>
  publishGeneratedPet?(input: WorkPetPublishInput): Promise<WorkPetView>
  beginPetVisit?(): Promise<void>
  openPetOverlay?(): Promise<void>
  notifyPetChanged?(): Promise<boolean>
  subscribe(listener: (projection: MatrixWorkProjection | null) => void): () => void
  /** Push notification when main updates model bootstrap, plan status, or consent revisions. */
  onBootstrapUpdated?(listener: (event: WorkBootstrapUpdatedEvent) => void): () => void
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u
const WORK_ENTITY_ID = /^[A-Za-z0-9:_-]{1,255}$/u

function uuidList(value: unknown, max: number): string[] | null {
  if (!Array.isArray(value) || value.length < 1 || value.length > max) {
    return null
  }

  if (!value.every(item => typeof item === 'string' && UUID.test(item)) || new Set(value).size !== value.length) {
    return null
  }

  return [...(value as string[])]
}

function parseConsentInput(value: unknown): MatrixWorkPlanConsentInput | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return null
  }

  const row = value as Record<string, unknown>

  if (Object.keys(row).length !== 3 || typeof row.alsoWhenScheduled !== 'boolean') {
    return null
  }

  const agents = uuidList(row.agents, 256)
  const macs = uuidList(row.macs, 32)

  return agents && macs ? { agents, macs, alsoWhenScheduled: row.alsoWhenScheduled } : null
}

const ACCOUNT_CONSENT_KEYS = new Set(['state', 'alsoWhenScheduled', 'revision', 'grantedAt', 'revokedAt', 'pausedPlans'])

function safeNonNegativeInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

/** Strict fail-closed validator for `WorkAccountConsentRecord` replies and IPC payloads. */
export function parseWorkAccountConsentRecord(value: unknown): WorkAccountConsentRecord | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return null
  }

  const row = value as Record<string, unknown>
  const keys = Object.keys(row)

  if (keys.some(key => !ACCOUNT_CONSENT_KEYS.has(key))) {
    return null
  }

  const grantedAt = row.grantedAt === undefined ? undefined : safeNonNegativeInt(row.grantedAt) ? row.grantedAt : null
  const revokedAt = row.revokedAt === undefined ? undefined : safeNonNegativeInt(row.revokedAt) ? row.revokedAt : null

  if (
    (row.state !== 'on' && row.state !== 'off') ||
    typeof row.alsoWhenScheduled !== 'boolean' ||
    !safeNonNegativeInt(row.revision) ||
    grantedAt === null ||
    revokedAt === null ||
    !Array.isArray(row.pausedPlans) ||
    row.pausedPlans.length > WORK_RELAY_PLANS.length
  ) {
    return null
  }

  const pausedPlans: WorkRelayPlan[] = []
  const seen = new Set<WorkRelayPlan>()

  for (const item of row.pausedPlans) {
    const plan = WORK_RELAY_PLANS.find(candidate => candidate === item)

    if (!plan || seen.has(plan)) {
      return null
    }

    seen.add(plan)
    pausedPlans.push(plan)
  }

  // Enforce backend state invariants fail-closed.
  if (row.state === 'off') {
    if (row.alsoWhenScheduled !== false || pausedPlans.length !== 0) {
      return null
    }
  } else if (grantedAt === undefined || row.revision < 1 || revokedAt !== undefined) {
    return null
  }

  return {
    state: row.state,
    alsoWhenScheduled: row.alsoWhenScheduled,
    revision: row.revision,
    ...(grantedAt !== undefined ? { grantedAt } : {}),
    ...(revokedAt !== undefined ? { revokedAt } : {}),
    pausedPlans
  }
}

/** Strict fail-closed validator for `WorkAccountConsentSetInput`. */
export function parseWorkAccountConsentSetInput(value: unknown): WorkAccountConsentSetInput | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return null
  }

  const row = value as Record<string, unknown>
  const hasResume = Object.hasOwn(row, 'resumePlan')
  const resumePlan = WORK_RELAY_PLANS.find(plan => plan === row.resumePlan)
  const onlyIfUntouched = row.onlyIfUntouched === true
  const keys = Object.keys(row).filter(key => key !== 'alsoWhenScheduled')

  if (
    typeof row.alsoWhenScheduled !== 'boolean' ||
    keys.some(key => key !== 'resumePlan' && key !== 'onlyIfUntouched') ||
    (Object.hasOwn(row, 'onlyIfUntouched') && !onlyIfUntouched) ||
    (hasResume && row.resumePlan !== undefined && !resumePlan) ||
    (onlyIfUntouched && resumePlan)
  ) {
    return null
  }

  return {
    alsoWhenScheduled: row.alsoWhenScheduled,
    ...(resumePlan ? { resumePlan } : {}),
    ...(onlyIfUntouched ? { onlyIfUntouched: true as const } : {})
  }
}

/** Main's check of what a renderer may ask. Anything else is refused, not trimmed. */
export function parseMatrixWorkRequest(value: unknown): MatrixWorkRequest | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return null
  }

  const row = value as Record<string, unknown>
  const keys = Object.keys(row)

  const relayPlan = WORK_RELAY_PLANS.find(plan => plan === row.plan)

  switch (row.kind) {
    case 'getSurfaceMode': return keys.length === 1 ? { kind: 'getSurfaceMode' } : null

    case 'getSidebar': return keys.length === 1 ? { kind: 'getSidebar' } : null

    case 'getAttention': return keys.length === 1 ? { kind: 'getAttention' } : null
    case 'runCommand': {
      const command = WORK_BAND_COMMANDS.find(each => each === row.command)

      return keys.length === 2 && command ? { kind: 'runCommand', command } : null
    }
    case 'openRelayApproval':
      return keys.length === 3 && typeof row.threadId === 'string' && WORK_ENTITY_ID.test(row.threadId) && typeof row.runId === 'string' && WORK_ENTITY_ID.test(row.runId)
        ? { kind: 'openRelayApproval', threadId: row.threadId, runId: row.runId } : null

    case 'setSurfaceMode':
      return keys.length === 3 && typeof row.projectId === 'string' && row.projectId.length > 0 && row.projectId.length <= 255 && (row.mode === 'work' || row.mode === 'code')
        ? { kind: 'setSurfaceMode', projectId: row.projectId, mode: row.mode } : null

    case 'readAgentPlans':
      return keys.length === 2 && typeof row.principal === 'string' && UUID.test(row.principal)
        ? { kind: 'readAgentPlans', principal: row.principal } : null
    case 'selectRelay': {
      if (row.plan !== undefined && !relayPlan) {return null}

      const effort = WORK_RELAY_EFFORTS.find(each => each === row.effort)

      if (row.effort !== undefined && !effort) {return null}

      const { expectedRevision } = row
      if ('expectedRevision' in row && (typeof expectedRevision !== 'number' || !Number.isSafeInteger(expectedRevision) || expectedRevision < 0)) {return null}

      return keys.length === 3 + ('plan' in row ? 1 : 0) + ('effort' in row ? 1 : 0) + ('expectedRevision' in row ? 1 : 0) && typeof row.principal === 'string' && UUID.test(row.principal) && typeof row.model === 'string' && row.model.length > 0 && row.model.length <= 200
        ? { kind: 'selectRelay', principal: row.principal, model: row.model, ...(relayPlan ? { plan: relayPlan } : {}), ...(effort ? { effort } : {}), ...(typeof expectedRevision === 'number' ? { expectedRevision } : {}) } : null
    }

    case 'setRelayPriority': {
      const deviceOrder = parseWorkRelayDeviceOrder(row.deviceOrder)

      return keys.length === 3 && isWorkRelayPriorityRevision(row.expectedRevision) && deviceOrder
        ? { kind: 'setRelayPriority', expectedRevision: row.expectedRevision, deviceOrder } : null
    }

    case 'readRelayPriority':

    case 'readOwnerMacs':

    case 'read':

    case 'open':

    case 'retry':

    case 'readConnections':

    case 'leaveSettings':

    case 'closeSettings':

    case 'readLocalPlans':
    case 'readProviderUpdates':
    case 'readPlanLabels':
    case 'readAccountConsent':
    case 'revokeAccountConsent':
      return keys.length === 1 ? { kind: row.kind } : null
    case 'setAccountConsent': {
      const input = keys.length === 2 ? parseWorkAccountConsentSetInput(row.input) : null

      return input ? { kind: 'setAccountConsent', input } : null
    }

    case 'openSettings': {
      const page = WORK_SETTINGS_PAGES.find(each => each === row.page)
      const instance = WORK_SETTINGS_INSTANCES.find(each => each === row.instance)

      if (!page || ('instance' in row && (!instance || page !== 'providers')) || ('trip' in row && !isWorkSettingsTripSerial(row.trip))) {return null}

      return keys.length === 2 + ('instance' in row ? 1 : 0) + ('trip' in row ? 1 : 0)
        ? { kind: 'openSettings', page, ...(instance ? { instance } : {}), ...(isWorkSettingsTripSerial(row.trip) ? { trip: row.trip } : {}) }
        : null
    }

    case 'cancelSettingsTrip':
      return keys.length === 2 && isWorkSettingsTripSerial(row.serial) ? { kind: 'cancelSettingsTrip', serial: row.serial } : null

    case 'openPlanConnect':
      if ('trip' in row && !isWorkSettingsTripSerial(row.trip)) {return null}

      return keys.length === 1 + ('plan' in row ? 1 : 0) + ('trip' in row ? 1 : 0) && (row.plan === undefined || relayPlan)
        ? { kind: 'openPlanConnect', ...(relayPlan ? { plan: relayPlan } : {}), ...(isWorkSettingsTripSerial(row.trip) ? { trip: row.trip } : {}) } : null

    case 'readPlanConsent':

    case 'revokePlanConsent':
      return keys.length === ('plan' in row ? 2 : 1) && (row.plan === undefined || relayPlan)
        ? { kind: row.kind, ...(relayPlan ? { plan: relayPlan } : {}) } : null
    case 'setPlanConsent': {
      const consent = keys.length === ('plan' in row ? 3 : 2) ? parseConsentInput(row.consent) : null

      return consent && (row.plan === undefined || relayPlan)
        ? { kind: 'setPlanConsent', consent, ...(relayPlan ? { plan: relayPlan } : {}) } : null
    }

    case 'localPlanAction':
      // Only Manage opens a page, so only Manage may carry a trip.
      if ('trip' in row && (row.action !== 'manage' || !isWorkSettingsTripSerial(row.trip))) {return null}

      return keys.length === 3 + ('trip' in row ? 1 : 0) && isWorkLocalPlan(row.plan) && isWorkLocalPlanAction(row.plan, row.action)
        ? { kind: 'localPlanAction', plan: row.plan, action: row.action, ...(isWorkSettingsTripSerial(row.trip) ? { trip: row.trip } : {}) } : null

    case 'providerUpdateAction':
      return keys.length === 2 + ('plan' in row ? 1 : 0) && isProviderUpdateAction(row.action) &&
        (!('plan' in row) || isProviderUpdatePlan(row.plan))
        ? { kind: 'providerUpdateAction', action: row.action, ...(isProviderUpdatePlan(row.plan) ? { plan: row.plan } : {}) } : null

    case 'setWork':
      return keys.length === 2 && typeof row.on === 'boolean' ? { kind: 'setWork', on: row.on } : null

    case 'readPet':
    case 'readPetCatalog':
    case 'beginPetVisit':
    case 'openPetOverlay':
    case 'notifyPetChanged':
      return keys.length === 1 ? { kind: row.kind } : null
    case 'writePet': {
      if (keys.length !== 3 || !safeNonNegativeInt(row.revision)) {
        return null
      }

      try {
        return { kind: 'writePet', revision: row.revision, pet: parsePetBinding(row.pet) }
      } catch {
        return null
      }
    }

    case 'publishGeneratedPet': {
      if (keys.length !== 2 || !row.input || typeof row.input !== 'object' || Array.isArray(row.input)) {
        return null
      }

      const input = row.input as Record<string, unknown>

      if (
        Object.keys(input).length !== 4 ||
        typeof input.operationId !== 'string' ||
        !UUID.test(input.operationId) ||
        typeof input.displayName !== 'string' ||
        input.displayName.trim().length < 1 ||
        input.displayName.trim().length > 100 ||
        typeof input.description !== 'string' ||
        input.description.length > 2_000 ||
        !input.bundle ||
        typeof input.bundle !== 'object' ||
        Array.isArray(input.bundle)
      ) {
        return null
      }

      return {
        kind: 'publishGeneratedPet',
        input: {
          operationId: input.operationId,
          displayName: input.displayName.trim(),
          description: input.description.trim(),
          bundle: input.bundle
        }
      }
    }

    default:
      return null
  }
}
