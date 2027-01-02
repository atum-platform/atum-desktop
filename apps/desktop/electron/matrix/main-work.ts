import { randomBytes, randomUUID } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { access, readdir, rm } from 'node:fs/promises'
import { join } from 'node:path'

import type { BrowserWindow, IpcMain, IpcMainInvokeEvent, Session } from 'electron'

import { FLEET_PRESENCE_ONLINE_WINDOW_MS } from '../../../../packages/device-protocol/fleet-status'
import type { AtumPetBinding } from '../../shared/atum-account-preferences'
import {
  type CompanyWorkHostSnapshot,
  MATRIX_COMPANY_WORK_IPC,
  type MatrixCompanyWorkHostRequest
} from '../../shared/company-work/ipc'
import type { ProviderUpdatesSnapshot } from '../../shared/matrix-provider-updates'
import type {
  WorkAttentionSnapshot,
  WorkBootstrapUpdatedEvent,
  WorkPetCatalog,
  WorkPetHostState,
  WorkPetPublishInput,
  WorkPetView,
  WorkPetWritePatch,
  WorkSidebarSnapshot,
  WorkSurfaceModeSnapshot
} from "../../shared/matrix-work"
import { MATRIX_WORK_IPC, type MatrixWorkProjection, type WorkHostSettingsTarget, type WorkSettingsTripEnded } from '../../shared/matrix-work'
import type { WorkOwnerMacsResult } from '../../shared/matrix-work-priority'
import type { WorkRelayPlan } from '../../shared/matrix-work-relay'
import { startupFailureCause, waitForWorkResumeOwner } from '../atum-staged-swap/first-launch'
import type { StagedWorkUpdate } from '../atum-staged-swap/state'
import type { SafeStorageLike } from '../encrypted-store'
import {
  acquireCompanyManagedLink,
  type CompanyWorkActiveRunRef,
  companyWorkCapabilitiesUrlFromDeviceServices,
  CompanyWorkHostRuntime,
  type CompanyWorkLocalEnvironmentIdentity,
  type CompanyWorkLocalProject,
  type CompanyWorkRosterLookup,
  CompanyWorkTeammateClient,
  createCompanyWorkIpcDispatcher,
  createProductionPersonalFloorHooks,
  fetchCompanyWorkCapabilities,
  hasCompanyCustodyLock,
  readCompanyWorkRunCeilingMicroProtons,
  readCompanyWorkSystemPolicy,
  resolveCompanyWorkDesignationTarget,
  type SystemPolicySnapshot
} from '../work/company'
import { readPersonalWorkFloor } from '../work/company/personal-floor'
import { admitConnector } from '../work/connector/admission'
import { ConnectorHttp } from '../work/connector/http'
import { matrixConnector, type OwnerSdkHost } from '../work/connector/matrix'
import { ConnectorService } from '../work/connector/service'
import type { ShellMcpOptions } from '../work/connector/shell-mcp'
import { PeerAdmission } from '../work/peer/admission'
import type { PeerCheckResult, PeerRevokedReason, PeerSessionBinding } from '../work/peer/binding'
import { PeerHost } from '../work/peer/host'
import { checkPeerBinding, readPeers } from '../work/peer/platform'
import { withPeerPriority } from '../work/peer/priority'
import { createPeerProver } from '../work/peer/proof'
import { PeerReplayLedger } from '../work/peer/replay'
import { PeerRevocations, peerRevocationSender } from '../work/peer/revocations'
import { WorkPeerRuntime } from '../work/peer/runtime'
import { ProviderUpdateCoordinator } from '../work/provider-updates/coordinator'
import { createProviderUpdateWire } from '../work/provider-updates/wire'
import { clearWorkPartition, partitionFor, type PinRef, WorkSession, workSessionPaths, WorkViewStateRecovery } from '../work/session'
import { workAccountRoot } from '../work/session/paths'
import { createT3AuthCli } from '../work/session/t3-auth'
import { verifyPinDigest, workPinSwapRefusal, type WorkUpdateSelection } from '../work/session/update'
import { createWorkCompileCache } from '../work/sidecar/compile-cache'
import type { WorkDesktopUpdateHandler } from '../work/sidecar/desktop-control'
import { ForwardGrantsStore } from '../work/sidecar/forward-grants'
import { type WorkAccess, workDisabledMarker, WorkHost } from '../work/sidecar/host'
import { WorkManagedLinkOwner } from '../work/sidecar/managed-link'
import { startCompanyWorkRuntime, workHasAttachedTerminal, type WorkIncarnation } from '../work/sidecar/process'
import { createKeychainSecretStore } from '../work/sidecar/secret-store'
import { T3McpWithdrawalError, WorkT3McpPublication } from '../work/sidecar/t3-mcp'
import {
  createWorkGuestHost,
  registerMatrixWorkIpc,
  WorkSurface,
  type WorkSurfaceParts
} from '../work/surface'
import { readAccountConnections } from '../work/surface/account-connections'
import { projectLocalPlanStates, setupWorkLocalPlan } from '../work/surface/local-plans'
import { watchWorkModelDefault } from '../work/surface/model-default'
import { readOwnerMacs } from '../work/surface/owner-macs'
import { pickPublishedWorkSubscription, projectPlanCapabilities, projectPlanLabels } from '../work/surface/plan-capabilities'
import type { WorkLivenessState } from '../work/surface/plan-contract'
import { type PlanCapabilities, WorkPlanFacts } from '../work/surface/plan-facts'
import { projectPlanUsage } from '../work/surface/plan-usage'
import { createWorkConsentClient, type DeviceServiceBearerRequest, deviceServiceCall, type DeviceServicePlatformOptions } from '../work/surface/platform'
import {
  createWorkLoopbackFetch,
  type OwnerFetch,
  probeWorkLoopbackBootstrap,
  readCurrentWorkProviders,
  readWorkProviders
} from '../work/surface/provider-config'
import { createOwnerRelay, type WorkRelaySharedBootstrapResult } from '../work/surface/relay'
import { RelayPriority } from '../work/surface/relay-priority'

import { type CompanyBaseMacLocalEnvironment, linkedWorkEnvironment } from './company-base-mac'
import type { DeviceSigner } from './device/device-key'
import { raceWithTimeoutNative } from './native-timers'
import { matrixWindowVibrancy } from './window'
import type { WorkDeliverables } from './work-deliverable'
import { WorkDeliverableHost } from './work-deliverable-host'
import { MatrixWorkLifecycle, type WorkAccount, workAccountFor, workOwnerFor } from './work-lifecycle'

// The Matrix composition's Work (self-work slice A, lane W). Everything Work needs from the Matrix window is a port
// here, so this file holds no account logic of its own: it builds the app-wide objects once (host, session,
// surface, IPC) and gives `MatrixWorkLifecycle` the account to bind them to.
//
// The model path is the Matrix managed-model loopback (`managed-model.ts`): Work’s
// Hermes gateway presents a key this module mints, the proxy adds the person's domain bearer and the gateway holds
// and settles Protons as it does for every assistant. No broker environment is passed: the broker belongs to the
// retired composition, and Hermes runs without the filesystem-capability guard exactly as the assistants' do.

/** The role the proxy knows Work's key by. Not a host role: no agent runtime answers to it. */
export const MATRIX_WORK_MODEL_ROLE = 'work'

/** Periodic `work_heartbeat` cadence while awake and tunnel is healthy (matches `0606` 90 s online window). */
export const WORK_HEARTBEAT_INTERVAL_MS = 30_000
export const WORK_MCP_REFRESH_INTERVAL_MS = 60_000
export const WORK_MCP_STAGGER_OFFSET_MS = 15_000
export const WORK_TIMER_JITTER_RATIO = 0.15
const FLOOR_TIMEOUT_RETRY_DELAYS_MS = [5_000, 15_000, 45_000] as const

export function jitterWorkIntervalMs(baseMs: number, random: () => number = Math.random): number {
  const sample = Math.min(1, Math.max(0, random()))
  const factor = 1 + (sample * 2 - 1) * WORK_TIMER_JITTER_RATIO

  return Math.max(1, Math.round(baseMs * factor))
}

/** How long the first settled publication waits for its heartbeat before the window re-reads the plans anyway. */
const PUBLICATION_HEARTBEAT_WAIT_MS = 10_000
/** How often the publication beat (every 60 s) re-reads this Mac's native plans from Work. */
const NATIVE_REFRESH_MS = 5 * 60_000
/**
 * A lapsed sign-in (a plan seen signed in during this Work run now reads signed out) is re-read on every beat instead, for
 * this long after it lapsed. Work re-checks a plan's sign-in only on its own probes, never when the owner signs in again
 * (REQ-RELAY-CHIP-AFTER-REAUTH, docs/relay-chip-after-reauth-1211.md).
 */
const LAPSED_NATIVE_REFRESH_MS = 45_000
const LAPSED_SIGN_IN_WATCH_MS = 30 * 60_000

export interface MatrixWorkModelPort {
  /** The proxy's loopback base URL (`http://127.0.0.1:<port>/v1`), or undefined while it is not running. */
  baseUrl(): string | undefined
  /** `MatrixManagedModel.probe`: a free read through the proxy, the gateway and the platform identity. */
  probe(role: string, signal?: AbortSignal): Promise<{ ok: true } | { ok: false; code: string }>
  /** `MatrixManagedModel.abortAgent`: cancel this role's forwards that are on their way to the gateway. */
  abortRole?(role: string): void
}

/** The owner's wallet, a real read of the platform ledger (the one the Matrix wallet shows): `account.wallet`. */
export interface MatrixWorkWalletPort {
  (signal: AbortSignal): Promise<{ balances: { available: number } }>
}

export interface MatrixWorkDeps {
  deliverables?: WorkDeliverables
  userData: string
  home: string
  /** `process.resourcesPath` of the app (the staged `work-runtime` and the Hermes runtime live under it). */
  resources: string
  /** The isolated preload for the owner view (`dist-matrix/matrix-work-preload.js`). */
  workPreload: string
  safeStorage: SafeStorageLike
  ui(): BrowserWindow | undefined
  ipcMain: Pick<IpcMain, 'handle'>
  /** Main's own check that a request comes from the Matrix UI frame. */
  requireUi(event: IpcMainInvokeEvent): void
  sessionFromPartition(partition: string): Session
  model: MatrixWorkModelPort
  /** The owner's balance. `GET /v1/models` through the proxy proves catalog access, not that Protons exist. */
  wallet: MatrixWorkWalletPort
  /** `account.appScope()`. */
  scope(): { accountKey: string; generation: number } | null
  /* Verified account identity (/me), independent of any agent executor. */
  ownerPrincipal(): string | undefined | Promise<string | undefined>
  deviceServiceId(): string | undefined
  deviceEnrollmentEpoch(): number | undefined
  /** The local enrollment ID remains readable after its state is set to revoked. */
  localDeviceServiceId(): string | undefined
  /** The owner's active enrolled Macs by device service id, from the account's own device registry. */
  ownerMacs?(): Promise<Readonly<Record<string, { displayName: string; thisMac: boolean }>>>
  /** Mac identity signer (`DeviceSigner`) for RD-7 HostStatement & ProjectAttestation signing. */
  deviceSigner?(): DeviceSigner | null
  /** Feature flag override for Company Work host (defaults to `ATUM_COMPANY_WORK_ENABLED`, strictly OFF by default). */
  companyWorkEnabled?(): boolean
  /** Optional `Atum-Company-Work: 1` capability payload supplier (fail-closed OFF when absent). */
  companyWorkCapabilities?(): unknown
  /** Optional async `Atum-Company-Work: 1` capability fetcher (production supplier from signed-in server). */
  companyWorkFetchCapabilities?(): Promise<unknown>
  /** Optional fetch override for Company Work Platform/JWKS/gateway calls (testing). */
  companyWorkFetch?: typeof fetch
  /** Gateway origin for the dedicated company model proxy (never uses personal bearer). */
  companyWorkGatewayOrigin?(): string | undefined
  companyWorkRunCeilingMicroProtons?(): number | undefined
  companyWorkMemberErased?(memberRef: string): Promise<void> | void
  /** Verified Company Work child launcher (defaults to production `startCompanyWorkRuntime`). */
  companyWorkLaunchRuntime?: typeof startCompanyWorkRuntime
  /** Optional local company environment identity reader (testing / child startup seam). */
  companyWorkReadLocalEnvironment?(input: {
    homeId: string
    homePath: string
    expectedProfileDigest: string
  }): Promise<CompanyWorkLocalEnvironmentIdentity>
  /** Optional company managed-link acquisition hook. */
  companyWorkAcquireLink?(input: { homeId: string; homePath: string }): Promise<{ endpoint: string; newLink: boolean }>
  /** Optional company environment Ed25519 countersign hook. */
  companyWorkCountersign?(digestSha256Hex: string): Promise<string>
  /** Optional system policy snapshot for Company Work Connect/driver checks. */
  companyWorkSystemPolicy?(): SystemPolicySnapshot | null
  /** Optional company proxy session-to-run resolver (testing). */
  companyWorkResolveRun?(sessionId: string): CompanyWorkActiveRunRef | undefined
  /** Optional polling interval for Work run-projection terminal reconciliation (testing). */
  companyWorkRunWatchIntervalMs?: number
  /** Optional company member display-name roster lookup for Company Work teammate attribution. */
  companyWorkReadRoster?(companyId: string): Promise<CompanyWorkRosterLookup | null>
  /** Optional local Work project reader override for Company Work designation target resolution (testing). */
  companyWorkListProjects?(databasePath: string): CompanyWorkLocalProject[]
  /** Optional observer notified when the last shared managed-link holder releases. */
  onWorkManagedLinkReleased?(accountKey: string): Promise<void> | void
  /** The platform's `device-services` endpoint: `${resource}/device-services`. */
  deviceServicesEndpoint(): string | undefined
  /** The signed-in owner's current domain bearer (pass `{ forceRefresh: true, refused }` after HTTP 401). */
  bearer(request?: DeviceServiceBearerRequest): Promise<string>
  shellMcp: Omit<ShellMcpOptions, 'current' | 'signal'>
  connectAssertion?(): Promise<string>
  /** Retire the legacy cloud login before opening native Codex setup. */
  prepareChatGptConnect(): Promise<void>
  /** The owner's own SDK host (`hosts.get('human')`), for the verifier. */
  ownerHost(): OwnerSdkHost | undefined
  /** The Matrix user of the active agent with this principal (`account.agents()`), or null. */
  agentMatrixUser(principal: string): Promise<string | null>
  primaryWorkAssistant?(): string | undefined
  /** The signed-in account has a first welcome that uses the cloud assistant's Work plan. */
  firstRunNeedsWork?(): boolean
  /** The signed-in owner’s active assistants, from the account roster. */
  eligiblePlanAgents(): Promise<string[]>
  /** The owner's top-up page (what `openTopUp` opens). */
  openProtons(): Promise<void>
  /** Owner-level Work pet bridge & host navigation (REQ-PETS-TO-WORK-01 D2). */
  workPet?: {
    getHostState(): Promise<WorkPetHostState>
    writeEnabled(patch: WorkPetWritePatch, expectedAccount?: { key: string; generation: number }): Promise<WorkPetHostState>
    read(): Promise<WorkPetView>
    write(revision: number, pet: AtumPetBinding): Promise<WorkPetView>
    catalog(): Promise<WorkPetCatalog>
    publishGeneratedPet(input: WorkPetPublishInput): Promise<WorkPetView>
    beginVisit(): Promise<void>
    openStore(): Promise<void>
    openOverlay(): Promise<void>
  }
  /** Notified whenever the live Work view reports or clears its attention snapshot. */
  onAttentionChanged?(snapshot: WorkAttentionSnapshot | null): void
  /** Notified whenever Work is turned on or off (or retired) on this Mac. */
  onWorkEnabledChanged?(enabled: boolean): void
  publish(
    channel: string,
    payload: MatrixWorkProjection | WorkSurfaceModeSnapshot | WorkSidebarSnapshot | WorkAttentionSnapshot | WorkBootstrapUpdatedEvent |
      WorkSettingsTripEnded | WorkHostSettingsTarget | ProviderUpdatesSnapshot | CompanyWorkHostSnapshot | null
  ): void
  /** `net.isOnline()`: background AI plan updates wait while the Mac is offline. */
  online?(): boolean
  /** Recent foreground use distinguishes an awake session from background macOS DarkWake. */
  userActive?(): boolean
  desktopUpdate?(): WorkDesktopUpdateHandler | undefined
  plannedUpdate?: { work: StagedWorkUpdate | null; selection?: WorkUpdateSelection }
  /** Override `ATUM_WORK_BOOTSTRAP_V2` check for headless Work startup (`surface.ts`). */
  bootstrapV2?(): boolean
  /** Shared account-scoped bootstrap reader from Main (deduplicates Main + Work into 1 GET). */
  sharedBootstrap?(principal?: string): Promise<WorkRelaySharedBootstrapResult> | undefined
  /** Invalidates Main's shared bootstrap cache on Work relay writes/changes. */
  invalidateBootstrap?(): void
  /** Proactively refreshes Main's shared bootstrap snapshot after liveness recovery. */
  refreshBootstrap?(): Promise<void> | void
  /** Main's `closing`: nothing starts while the app quits. */
  closing(): boolean
  log(line: string): void
}

export interface MatrixWork {
  linkedRelay(signal: AbortSignal): Promise<CompanyBaseMacLocalEnvironment | null>
  allowGuestAttach: ReturnType<typeof createWorkGuestHost>['allowAttach']
  hasRuntime(): boolean
  attached(): boolean
  /** Whether Work is currently enabled on this Mac for the signed-in account. */
  enabled(): boolean
  /** The live Work view's last reported attention counts, or null while Work is not running. */
  attention(): WorkAttentionSnapshot | null
  /** Notify an already-mounted Work guest to reread the owner-level Work pet. */
  notifyPetChanged(): Promise<boolean>
  warmCompileCache(): void
  /** `allowTerminal`: Restart anyway goes ahead over an attached terminal (restart-refusal.ts `prepareUpdateRestart`). */
  prepareUpdate(resources: string, allowTerminal?: boolean): Promise<StagedWorkUpdate | null>
  cancelPreparedUpdate(): void
  resumeUpdate(): Promise<void>
  /** The window may have become ready, or the account may have changed. Idempotent. */
  activate(): Promise<void>
  /** Synchronous pre-sign-out fence: stops peer hosting and starts host-clear before async sign-out settles. */
  beginSignOut(deviceServiceId?: string): void
  /** Sign-out, a session the server ended, an account switch: tear everything of this account down. */
  retire(deviceServiceId?: string): Promise<void>
  revokeT3Mcp(deviceServiceId: string): Promise<void>
  /** Withdraw or resume publication of this Mac's token-free plan facts. */
  setMacPlanFactsEnabled(deviceServiceId: string, enabled: boolean): Promise<void>
  /** `powerMonitor` suspend: mark Mac sleeping and emit best-effort `work_heartbeat(state='sleeping')`. */
  suspend(): void
  /** `powerMonitor` resume/unlock-screen: clear sleep state, reset tunnel backoff, re-probe & heartbeat immediately. */
  wake(): void
  /** Foreground activity can be the first evidence of a missed resume. */
  activity(): void
  /** Network transitioned online: reset tunnel backoff, re-probe & emit online heartbeat if awake. */
  networkOnline(): void
  /** Native SSH tunnel transitioned to ready/recovered: reset backoff, re-probe & refresh liveness immediately. */
  tunnelReady(deviceServiceId?: string): void
  /** True when this Mac's active Work heartbeat was last acknowledged `'online'` while awake and not stopping. */
  isHeartbeatOnline(deviceServiceId?: string): boolean
  /** App quit: not a revocation. */
  quit(): Promise<void>
  /** The local keys Work's gateways present to the model proxy, in `MatrixManagedModel`'s `keys()` shape. */
  modelKeys(): [key: string, role: string][]
  modelRoute(): 'open' | 'refused'
}

/**
 * Provisional floor for starting Work: one Proton (1,000,000 micro-Protons) available. The gateway's own completion
 * hold stays the final spending check on every model call; this only keeps a launch from being claimed (and the owner's
 * message used up) for an owner who plainly cannot pay.
 */
export const WORK_MIN_AVAILABLE_MICRO_PROTONS = 1_000_000

/**
 * Whether Work may start for the owner. The balance is the wallet's own read of the platform ledger; the free probe
 * through the proxy then confirms the model path (key, sign-in, gateway, catalog). Either can say "empty"; only both
 * saying yes is "allowed", and anything unreadable is "unavailable", never "allowed".
 */
export async function readWorkAccess(model: MatrixWorkModelPort, wallet: MatrixWorkWalletPort): Promise<WorkAccess> {
  try {
    const view = await wallet(AbortSignal.timeout(10_000))

    if (!Number.isSafeInteger(view?.balances?.available)) {
      return 'unavailable'
    }

    if (view.balances.available < WORK_MIN_AVAILABLE_MICRO_PROTONS) {
      return 'empty'
    }

    const answer = await model.probe(MATRIX_WORK_MODEL_ROLE)

    if (answer.ok === true) {
      return 'allowed'
    }

    return answer.code === 'out_of_protons' ? 'empty' : 'unavailable'
  } catch {
    return 'unavailable'
  }
}

export interface WorkModelKeysPorts {
  scope(): { accountKey: string; generation: number } | null
  closing(): boolean
  abort(role: string): void
}

/**
 * The one key Work's gateways present to the model proxy, bound to the account generation it was minted for. It is an
 * answer only while that account and generation are the signed-in ones; `forget` (called synchronously at the start of
 * every retirement) drops it and cancels the forwards already on their way, so no call finishes under another account.
 */
export class WorkModelKeys {
  private bound: { key: string; accountKey: string; generation: number } | undefined

  constructor(private readonly ports: WorkModelKeysPorts) {}

  mint(): string {
    const scope = this.ports.scope()

    if (!scope || this.ports.closing()) {
      throw new Error('work_model_unavailable')
    }

    if (this.bound && (this.bound.accountKey !== scope.accountKey || this.bound.generation !== scope.generation)) {
      this.forget()
    }

    this.bound ??= {
      key: randomBytes(32).toString('base64url'),
      accountKey: scope.accountKey,
      generation: scope.generation
    }

    return this.bound.key
  }

  keys(): [key: string, role: string][] {
    if (!this.bound) {
      return []
    }

    const scope = this.ports.scope()

    if (
      !scope ||
      this.ports.closing() ||
      scope.accountKey !== this.bound.accountKey ||
      scope.generation !== this.bound.generation
    ) {
      this.forget()

      return []
    }

    return [[this.bound.key, MATRIX_WORK_MODEL_ROLE]]
  }

  forget(): void {
    const had = this.bound !== undefined

    this.bound = undefined

    if (had) {
      this.ports.abort(MATRIX_WORK_MODEL_ROLE)
    }
  }
}

/** The pin this build ships: `work-runtime/pin.json`, written when the runtime is staged (version, `t3` digest as
 * shipped, and the Work release archive digest when the build recorded it). */
export function readShippedPin(resources: string): PinRef {
  try {
    const raw = JSON.parse(readFileSync(join(resources, 'work-runtime', 'pin.json'), 'utf8')) as {
      version?: unknown
      sha256?: unknown
      archiveSha256?: unknown
    }

    if (typeof raw.version === 'string' && /^\d+\.\d+\.\d+$/u.test(raw.version)) {
      return {
        version: raw.version, resources,
        ...(typeof raw.sha256 === 'string' ? { sha256: raw.sha256 } : {}),
        // Only a well-formed digest counts as an identity; anything else reads as a legacy pin.
        ...(typeof raw.archiveSha256 === 'string' && /^[a-f0-9]{64}$/u.test(raw.archiveSha256)
          ? { archiveSha256: raw.archiveSha256 } : {})
      }
    }
  } catch {
    // an older stage without a manifest
  }

  return { version: '0.0.0', resources }
}

/** A peer's action waits on this answer, so it fails closed well before the ordinary 20 s request limit. */
const PEER_CHECK_TIMEOUT_MS = 5_000

export function createMatrixWork(deps: MatrixWorkDeps): MatrixWork {
  const deliverables = new WorkDeliverableHost(deps.deliverables, deps.eligiblePlanAgents)

  const modelKeys = new WorkModelKeys({
    scope: () => deps.scope(),
    closing: () => deps.closing(),
    abort: role => deps.model.abortRole?.(role)
  })

  const accountsDir = join(deps.userData, 'work-accounts')
  const rootFor = (accountKey: string) => workAccountRoot(deps.userData, accountKey)

  const withDefaultFetchTimeout = (init?: RequestInit, timeoutMs = 30_000): RequestInit => {
    const timeout = AbortSignal.timeout(timeoutMs)

    return {
      ...init,
      signal: init?.signal ? AbortSignal.any([init.signal, timeout]) : timeout
    }
  }

  const removeLegacyMcpManifestAsync = async (root: string) => {
    try {
      const file = join(workSessionPaths({ root }).userdata, 'managed-mcp-servers.json')
      await Promise.all([rm(file, { force: true }), rm(`${file}.next`, { force: true })])
    } catch {
      deps.log('[atum-work] legacy_mcp_manifest_cleanup_failed')
    }
  }

  const cleanupLegacyMcpManifestsAsync = async () => {
    try {
      const entries = await readdir(accountsDir, { withFileTypes: true })

      await Promise.all(
        entries
          .filter(entry => entry.isDirectory() && /^[0-9a-f]{32}$/u.test(entry.name))
          .map(entry => removeLegacyMcpManifestAsync(join(accountsDir, entry.name)))
      )
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        deps.log('[atum-work] legacy_mcp_manifest_cleanup_failed')
      }
    }
  }

  void cleanupLegacyMcpManifestsAsync()

  // Resolve once per signed-in generation. A late /me answer cannot bind another account's Work.
  let owner: { accountKey: string; generation: number; principal: string } | undefined
  let resolving: { accountKey: string; generation: number; done: Promise<void> } | undefined
  let resumed = false
  let updatePrepared = false

  const sameScope = (scope: { accountKey: string; generation: number } | null) =>
    Boolean(scope && owner?.accountKey === scope.accountKey && owner.generation === scope.generation)

  const resolveOwner = async () => {
    const scope = deps.scope()

    if (!scope || deps.closing() || sameScope(scope)) {return}

    const principal = await deps.ownerPrincipal()
    const current = deps.scope()

    if (principal && !deps.closing() && current?.accountKey === scope.accountKey && current.generation === scope.generation) {
      owner = { ...scope, principal }
    }
  }

  /** Share owner reads only within a sign-in. An earlier lookup must not consume the next account's activation. */
  const resolveOwnerShared = (): Promise<void> => {
    const scope = deps.scope()

    if (!scope || sameScope(scope)) {return Promise.resolve()}

    if (resolving?.accountKey === scope.accountKey && resolving.generation === scope.generation) {return resolving.done}

    const done = resolveOwner().catch(() => {
      deps.log('[atum-work] account_identity_unavailable')
    }).finally(() => {
      if (resolving?.done === done) {resolving = undefined}
    })

    resolving = { ...scope, done }

    return done
  }

  let startingUpdate = Boolean(deps.plannedUpdate)
  const ownerInput = () => {
    const scope = deps.scope()
    return {
      scope: deps.closing() || (startingUpdate && scope?.accountKey !== deps.plannedUpdate?.work?.accountKey) ? null : scope,
      ownerPrincipal: sameScope(scope) ? owner?.principal : undefined,
      rootFor
    }
  }

  const revokedDevices = new Map<string, Promise<void>>()
  let retiringSignOut = false

  let signOutFence:
    | {
        accountKey?: string
        generation?: number
        done: Promise<void>
      }
    | undefined

  let lifecycle: MatrixWorkLifecycle

  const account = () => {
    const deviceServiceId = deps.deviceServiceId()

    return deviceServiceId && !revokedDevices.has(deviceServiceId)
      ? workAccountFor({ ...ownerInput(), deviceServiceId })
      : undefined
  }

  const blocked = () => signOutFence || retiringSignOut || lifecycle?.blocked()
  const runtimeAccount = (): WorkAccount | undefined => {
    if (blocked()) {return undefined}
    const enrolled = account()
    if (enrolled) {return enrolled}
    const preparing = lifecycle?.preparingAccount()
    const verified = workOwnerFor(ownerInput())
    return preparing && verified?.key === preparing.key && verified.generation === preparing.generation ? preparing : undefined
  }

  let connector: ConnectorHttp | undefined
  let connectorLifetime: AbortController | undefined
  let activeConnectorToken: string | undefined
  let connectorEnvironment: Record<string, string> = {}
  const forwardGrantsStores = new Map<string, ForwardGrantsStore>()

  const forwardGrantsFor = (bound: { key: string; root: string }): ForwardGrantsStore => {
    const cacheKey = `${bound.key}\0${bound.root}`
    let store = forwardGrantsStores.get(cacheKey)

    if (!store) {
      store = new ForwardGrantsStore({ root: bound.root, accountKey: bound.key, custody: mcpStore(bound) })
      forwardGrantsStores.set(cacheKey, store)
    }

    return store
  }

  const peerRevocationJournals = new Map<string, PeerRevocations>()

  const peerRevocationsFor = (bound: { root: string }): PeerRevocations | undefined => {
    const { work } = workSessionPaths(bound)

    if (!existsSync(work)) {return undefined}
    let journal = peerRevocationJournals.get(work)

    if (!journal) {
      journal = new PeerRevocations(join(work, 'peer-revocations.json'), Date.now, deps.log)
      peerRevocationJournals.set(work, journal)
    }

    return journal
  }

  /** Tells the running Work child about peer access that ended. What it cannot confirm stays owed for the next one. */
  const flushPeerRevocations = async (
    bound: { key: string; root: string }, running = host.current() ?? null
  ): Promise<void> => {
    const journal = peerRevocationsFor(bound)
    const secret = activeConnectorToken

    if (!journal?.owed().length || !running || !secret || running.accountKey !== bound.key) {return}
    await journal.flush(peerRevocationSender(running.origin, secret))
  }

  /**
   * This Mac stopped being a target its peers may use. Ends peer sessions only: the same Mac's MCP credentials keep
   * their own custody (`ForwardGrantsStore`) and their own rotation grace. Sleep, quit and outages never come here.
   */
  const endPeerAccess = async (
    bound: { key: string; root: string } | null | undefined, reason: PeerRevokedReason,
    running = host.current() ?? null
  ): Promise<void> => {
    if (!bound) {return}
    peerRevocationsFor(bound)?.revokeAll(reason)
    await flushPeerRevocations(bound, running)
  }

  const closeConnector = () => {
    void stopPeers()
    connectorLifetime?.abort()
    connectorLifetime = undefined
    activeConnectorToken = undefined
    const old = connector
    connector = undefined
    connectorEnvironment = {}
    void old?.close()
  }

  const prepareConnector = async (signal: AbortSignal) => {
    const bound = runtimeAccount()

    if (bound) {
      closeConnector()
      const lifetime = new AbortController()
      connectorLifetime = lifetime
      const connectorSignal = AbortSignal.any([signal, lifetime.signal])

      const matches = (active: WorkAccount | undefined) =>
        !connectorSignal.aborted && active?.key === bound.key && active.generation === bound.generation
      const current = () => matches(account())

      // Revocation during disk I/O must cancel this candidate before it syncs grants.
      await removeLegacyMcpManifestAsync(bound.root)
      if (!matches(runtimeAccount())) { throw new Error('work_account_changed') }

      let grants: ForwardGrantsStore | undefined
      let grantsEnv: Record<string, string> = {}
      const secret = randomBytes(32).toString('base64url')

      try {
        grants = forwardGrantsFor(bound)
        grants.sync()
        grants.bindPolicy(secret, connectorSignal, () => {
          const device = deps.deviceServiceId()

          return matches(runtimeAccount()) && !signOutFence && !retiringSignOut && !(device && revokedDevices.has(device))
        })
        grantsEnv = {
          ATUM_WORK_FORWARD_GRANTS_FILE: grants.filePath,
          ATUM_WORK_MAC_ID: grants.localMacId,
          ATUM_WORK_POLICY_OWNER: bound.key
        }
      } catch {
        deps.log('[atum-work] forward_grants_unavailable')
        lifetime.abort()
        throw new Error('forward_grants_unavailable')
      }

      const service = new ConnectorService(
        join(bound.root, 'work', 'connector-receipts.json'),
        matrixConnector({
          owner: () => deps.ownerHost(),
          agent: principal => deps.agentMatrixUser(principal),
          current,
          admit: caller =>
            admitConnector(caller, {
              origin: () => host.current()?.origin,
              current,
              signal,
              secret
            })
        })
      )

      const candidate = new ConnectorHttp(
        service,
        secret,
        { ...deps.shellMcp, current, signal: connectorSignal },
        grants ? () => (matches(runtimeAccount()) ? grants.grants() : []) : undefined,
        async (assertion, environmentId) => {
          if (!current()) {return}
          const caller = await verifier?.admission.verify(assertion, environmentId)

          return current() ? caller : undefined
        },
        async binding => {
          const session = peerSession

          if (!current() || !session?.current()) {return 'unavailable'}
          const result = await session.check(binding)

          // An answer for an account or child that has since gone says nothing about this one.
          return current() && session.current() ? result : 'unavailable'
        },
        {
          onSlowNativeConsent: sample => {
            deps.log(
              `[atum-work] native_consent_slow duration_ms=${sample.durationMs} status=${sample.status}${sample.error ? ' error=true' : ''}`
            )
          }
        }
      )
      let endpoint: string

      try {
        endpoint = await candidate.start()
      } catch {
        const stillCurrent = matches(runtimeAccount())

        await candidate.close()

        if (!stillCurrent || !matches(runtimeAccount())) {
          lifetime.abort()
          throw new Error('work_account_changed')
        }

        // The startup pipe still carries the verifier key even without an HTTP listener.
        connectorEnvironment = { ...grantsEnv, ATUM_WORK_CONNECTOR_TOKEN: secret }
        deps.log('[atum-work] connector_unavailable')

        return
      }

      if (!matches(runtimeAccount())) {
        lifetime.abort()
        await candidate.close()
        throw new Error('work_account_changed')
      }

      connector = candidate
      activeConnectorToken = secret
      connectorEnvironment = {
        ATUM_WORK_CONNECTOR_URL: endpoint,
        ATUM_WORK_CONNECTOR_TOKEN: secret,
        ...grantsEnv
      }
    }
  }

  const managedLink = new WorkManagedLinkOwner(
    (input, init) => globalThis.fetch(input, withDefaultFetchTimeout(init)),
    Date.now,
    async accountKey => {
      // Company Work managed links are scoped to `company:<homeId>` and torn down with the company child.
      if (accountKey.startsWith('company:')) {
        return
      }

      const running = host.current()
      const activeAccountKey = account()?.key ?? lifecycle.boundAccount()?.key
      let nativeDisconnected: boolean | undefined

      if (running?.accountKey === accountKey && activeAccountKey === accountKey) {
        const ownerLoopback = ownerFetchFor(accountKey, running)
        const loopbackFetch = createWorkLoopbackFetch(
          running.origin,
          ownerLoopback.fetch,
          ownerLoopback.bootstrapToken,
          undefined,
          async () => {
            // Headless Work 0.1.31+ homes skip mounting the hidden owner view on boot. Pair the owner
            // session once when a cookie-authenticated `POST /api/connect/unlink` requires it.
            if (host.current() === running && nativeOwner !== running && !deps.closing() && !workStopping) {
              await surface.open({ retryUnavailable: true })
            }
          }
        )

        nativeDisconnected = await managedLink
          .disconnectNativeTunnel({
            origin: running.origin,
            ownerFetch: loopbackFetch
          })
          .catch(() => false)
      }

      managedLink.resetBackoff(accountKey)

      if (account()?.key === accountKey) {
        clearAcknowledgedHeartbeat()
      }

      if (nativeDisconnected !== undefined) {
        deps.log(nativeDisconnected ? '[atum-work] managed_link_released' : '[atum-work] managed_link_unlink_failed')
      }

      return deps.onWorkManagedLinkReleased?.(accountKey)
    },
    accountKey => {
      if (peerSession?.accountKey === accountKey) {void stopPeers()}
    },
    accountKey => {
      const active = account()
      const device = deps.deviceServiceId()

      return Boolean(active && active.key === accountKey && device && !revokedDevices.has(device) &&
        host.enabled() && deps.deviceServicesEndpoint() && planFactTarget(active, device).reporter.enabled())
    }
  )
  const t3Mcp = new WorkT3McpPublication(
    (input, init) => globalThis.fetch(input, withDefaultFetchTimeout(init)),
    Date.now,
    managedLink
  )
  let mcpTimer: ReturnType<typeof setTimeout> | undefined
  let heartbeatTimer: ReturnType<typeof setTimeout> | undefined
  let floorLifetime = new AbortController()
  let floorRetryTimer: ReturnType<typeof setTimeout> | undefined
  let floorTimeoutRetry: { key: string; attempt: number } | undefined
  let sleeping = false
  let workStopping = false
  let facts: { key: string; reporter: WorkPlanFacts } | undefined
  let activeRelay: ReturnType<typeof createOwnerRelay> | undefined
  let firstRunPrepared: { key: string; generation: number; start: Promise<NonNullable<ReturnType<WorkHost['current']>>> } | undefined
  let modelDefaultWatch: { incarnation: string; ready: Promise<void>; refresh: Promise<unknown[] | undefined>; authMode: 'bootstrap' | 'cookie' } | undefined
  let nativePlans: {
    incarnation: NonNullable<ReturnType<WorkHost['current']>>
    capabilities: PlanCapabilities
    labels: ReturnType<typeof projectPlanLabels>
    ready: boolean
    /** Plans seen signed in during this incarnation. */
    signedIn: ReadonlySet<keyof PlanCapabilities>
    /** When one of `signedIn` read signed out, while it still does. */
    lapsedAt?: number
  } | undefined
  let nativeRefresh: { incarnation: NonNullable<ReturnType<WorkHost['current']>>; at: number } | undefined
  let nativeOwner: NonNullable<ReturnType<WorkHost['current']>> | undefined
  let onWorkSettings = false
  // The Work incarnation whose first eligible relay publication attempt has settled (published or not). Until then the
  // window holds a relay plan's availability as pending rather than unavailable (REQ-COLD-BOOT-RELAY-MODEL-ERROR-P0).
  let publicationSettled: NonNullable<ReturnType<WorkHost['current']>> | undefined

  const clearAcknowledgedHeartbeat = () => {
    heartbeatSeq += 1
    lastAcknowledgedHeartbeat = undefined
  }

  const clearFloorRetryTimer = () => {
    clearTimeout(floorRetryTimer)
    floorRetryTimer = undefined
    floorTimeoutRetry = undefined
  }

  const cancelFloorReads = () => {
    clearFloorRetryTimer()
    floorRead = undefined
    floorLifetime.abort()
    floorLifetime = new AbortController()
  }

  const stopT3Mcp = () => {
    void stopPeers()
    clearTimeout(mcpTimer)
    mcpTimer = undefined
    clearTimeout(heartbeatTimer)
    heartbeatTimer = undefined
    cancelFloorReads()
    clearAcknowledgedHeartbeat()
    modelDefaultWatch = undefined
    publicationSettled = undefined
    nativePlans = undefined
    nativeRefresh = undefined
    nativeOwner = undefined
    t3Mcp.stop()
  }

  const bootstrapAuthState = new WeakMap<WorkIncarnation, 'supported' | 'unsupported'>()
  const bootstrapProbes = new WeakMap<WorkIncarnation, Promise<'supported' | 'unsupported' | 'unavailable'>>()
  let heartbeatSeq = 0
  let heartbeatChain: Promise<void> = Promise.resolve()
  let lastAcknowledgedHeartbeat: { key: string; state: WorkLivenessState; at: number } | undefined

  const exitedSignal = (running: WorkIncarnation): AbortSignal => {
    const scope = new AbortController()
    void running.exited.then(() => scope.abort())

    return scope.signal
  }

  const ensureBootstrapProbe = (running: WorkIncarnation): Promise<'supported' | 'unsupported' | 'unavailable'> => {
    const token = running.desktopBootstrapToken?.()

    if (!token) {
      bootstrapAuthState.set(running, 'unsupported')

      return Promise.resolve('unsupported')
    }

    const cached = bootstrapAuthState.get(running)

    if (cached) {
      return Promise.resolve(cached)
    }

    const existing = bootstrapProbes.get(running)

    if (existing) {
      return existing
    }

    const probe = probeWorkLoopbackBootstrap(running.origin, token, exitedSignal(running))
      .then(result => {
        if (result.status === 'supported' || result.status === 'unsupported') {
          bootstrapAuthState.set(running, result.status)
        }

        return result.status
      })
      .finally(() => {
        if (bootstrapProbes.get(running) === probe) {
          bootstrapProbes.delete(running)
        }
      })

    bootstrapProbes.set(running, probe)

    return probe
  }

  const hasVerifiedBootstrapAuth = (running: WorkIncarnation): boolean =>
    Boolean(running.desktopBootstrapToken?.()) && bootstrapAuthState.get(running) === 'supported'

  const canAuthIncarnation = (running: NonNullable<ReturnType<WorkHost['current']>>): boolean =>
    hasVerifiedBootstrapAuth(running) || nativeOwner === running

  const ownerFetchFor = (
    accountKey: string,
    running: NonNullable<ReturnType<WorkHost['current']>>
  ): OwnerFetch => {
    const ownerPartition = deps.sessionFromPartition(partitionFor(accountKey))
    const boundFetch: typeof fetch = typeof ownerPartition?.fetch === 'function'
      ? ownerPartition.fetch.bind(ownerPartition)
      : fetch

    return {
      fetch: boundFetch,
      ...(hasVerifiedBootstrapAuth(running) ? { bootstrapToken: () => running.desktopBootstrapToken?.() } : {})
    }
  }

  const sendWorkHeartbeat = (
    stateOverride?: WorkLivenessState,
    explicitBound?: WorkAccount,
    explicitDeviceId?: string,
    explicitBearer?: Promise<string | undefined>
  ): Promise<void> => {
    const seq = ++heartbeatSeq

    const run = async (): Promise<void> => {
      // A newer heartbeat transition (e.g. `sleeping` or `offline`) supersedes any earlier queued write.
      if (seq !== heartbeatSeq) {return}

      const active = explicitBound ?? account()
      const deviceServiceId = explicitDeviceId ?? deps.deviceServiceId()
      const endpoint = deps.deviceServicesEndpoint()

      if (!active || !deviceServiceId || !endpoint || revokedDevices.has(deviceServiceId)) {return}

      let tunnelState: WorkLivenessState
      let avgRttMs: number | undefined

      if (stateOverride === 'sleeping' || stateOverride === 'offline') {
        tunnelState = stateOverride
      } else {
        const running = host.current()
        const store = mcpStore(active)

        if (sleeping || workStopping || deps.closing() || !host.enabled() || !running) {return}
        if (!t3Mcp.isPublished(store, deviceServiceId)) {return}

        // Never advertise `online` without a fresh passing tunnel probe for the active publication.
        const probe = t3Mcp.lastTunnelProbe(deviceServiceId)

        if (!probe) {return}
        if (stateOverride === 'online' && !probe.ok) {return}

        tunnelState = stateOverride ?? (probe.ok ? 'online' : 'degraded')
        avgRttMs = tunnelState === 'online' ? probe.rttMs : undefined
      }

      const probeEpoch = t3Mcp.currentProbeEpoch()
      const heartbeatKey = JSON.stringify([active.key, active.generation, deviceServiceId, deps.deviceEnrollmentEpoch()])
      const wasOnline = lastAcknowledgedHeartbeat?.key === heartbeatKey && lastAcknowledgedHeartbeat.state === 'online'
      const isSuperseded = () => seq !== heartbeatSeq || t3Mcp.currentProbeEpoch() !== probeEpoch

      try {
        const { reporter, target } = planFactTarget(
          active,
          deviceServiceId,
          () => !revokedDevices.has(deviceServiceId),
          explicitBearer
        )

        if (isSuperseded()) {return}

        const acknowledged = await reporter.heartbeat(target, tunnelState, avgRttMs)

        if (isSuperseded()) {return}

        if (!acknowledged) {
          if (lastAcknowledgedHeartbeat?.key === heartbeatKey) {
            lastAcknowledgedHeartbeat = undefined
          }

          return
        }

        lastAcknowledgedHeartbeat = { key: heartbeatKey, state: tunnelState, at: Date.now() }

        if (tunnelState === 'online' && !wasOnline) {
          const currentActive = account()
          const currentDeviceId = deps.deviceServiceId()

          if (
            !sleeping &&
            !workStopping &&
            !deps.closing() &&
            currentActive?.key === active.key &&
            currentActive.generation === active.generation &&
            currentDeviceId === deviceServiceId &&
            !revokedDevices.has(deviceServiceId)
          ) {
            surface.planStatusChanged('heartbeat')

            if (!activeRelay) {
              deps.invalidateBootstrap?.()
            }

            void Promise.resolve(deps.refreshBootstrap?.()).catch(() => undefined)
          }
        }
      } catch {
        if (!isSuperseded() && lastAcknowledgedHeartbeat?.key === heartbeatKey) {
          lastAcknowledgedHeartbeat = undefined
        }
        // Best-effort heartbeat; errors are logged inside WorkPlanFacts.heartbeat.
      }
    }

    heartbeatChain = heartbeatChain.catch(() => undefined).then(run)

    return heartbeatChain
  }

  const deviceOptions = (
    endpoint: string,
    scope: NonNullable<ReturnType<MatrixWorkDeps['scope']>>,
    current?: () => boolean,
    explicitBearer?: Promise<string | undefined>
  ): DeviceServicePlatformOptions => ({
    endpoint,
    negotiateWorkFloor: true,
    onWorkFloorRefusal: minimumAcceptanceEpoch => {
      const active = deps.scope()
      if (active?.accountKey !== scope.accountKey || active.generation !== scope.generation) {return}
      const bound = account()
      const device = deps.deviceServiceId()
      if (!bound || !device) {return}
      companyWorkRuntime.observePersonalFloorRefusal(minimumAcceptanceEpoch, currentRouteEpochFor(bound, device))
      void endPeerAccess(bound, 'company_restricted')
      stopT3Mcp()
      modelKeys.forget()
      closeConnector()
      void host.stop().catch(() => deps.log('[atum-work] floor_stop_failed'))
      void readPersonalFloor(true)
    },
    bearer: async request => {
      if (explicitBearer && !request?.forceRefresh) {
        if (current?.() === false) {
          throw new Error('work_account_changed')
        }

        const token = await explicitBearer

        if (!token || current?.() === false) {
          throw new Error('work_account_changed')
        }

        return token
      }

      const before = deps.scope()

      if (before?.accountKey !== scope.accountKey || before.generation !== scope.generation || current?.() === false) {
        throw new Error('work_account_changed')
      }

      const bearer = await deps.bearer(request)
      const active = deps.scope()

      if (active?.accountKey !== scope.accountKey || active.generation !== scope.generation || current?.() === false) {
        throw new Error('work_account_changed')
      }

      return bearer
    }
  })

  const deviceCall = (...args: Parameters<typeof deviceOptions>) => deviceServiceCall(deviceOptions(...args))

  /** Account settings, not this Mac's custody: they work with Work off and never report on this Mac's floor. */
  const ownerCall = () => {
    const scope = deps.scope()
    const endpoint = deps.deviceServicesEndpoint()

    return scope && endpoint && !deps.closing()
      ? deviceServiceCall({ ...deviceOptions(endpoint, scope), negotiateWorkFloor: false })
      : undefined
  }

  const relayPriority = new RelayPriority({
    scope: () => {
      const scope = deps.scope()

      return scope && !signOutFence && !retiringSignOut ? JSON.stringify([scope.accountKey, scope.generation]) : undefined
    },
    call: ownerCall,
    // The rows' ranks changed: the window re-reads the plans, and Work's next peer read carries the new order.
    onSaved: () => surface.planStatusChanged()
  })

  const ownerMacs = async (): Promise<WorkOwnerMacsResult> => {
    const scope = deps.scope()
    const call = ownerCall()

    if (!scope || !call || !deps.ownerMacs) {return { ok: false }}
    const { ownerMacs: directory } = deps

    const result = await readOwnerMacs({
      directory,
      liveness: async () => {
        const deviceServiceId = deps.deviceServiceId()

        if (!deviceServiceId) {return new Map()}
        const { peers } = await readPeers(call, deviceServiceId)

        // Work reports a Mac that is awake but slow as `degraded`. It is still on.
        return new Map(peers.map(peer => [
          peer.deviceServiceId, peer.livenessState === 'degraded' ? 'online' as const : peer.livenessState
        ]))
      },
      onlineHere: () => isHeartbeatOnline(),
      companyHost: async deviceServiceId => (await readPersonalWorkFloor(call, deviceServiceId)).companyHost
    })

    const active = deps.scope()

    return active?.accountKey === scope.accountKey && active.generation === scope.generation ? result : { ok: false }
  }

  const planFactTarget = (
    bound: WorkAccount,
    deviceServiceId: string,
    current?: () => boolean,
    explicitBearer?: Promise<string | undefined>
  ) => {
    const endpoint = deps.deviceServicesEndpoint()

    if (!endpoint) {throw new Error('work_plan_fact_unavailable')}
    const key = JSON.stringify([bound.key, bound.generation, deviceServiceId])

    if (facts?.key !== key) {facts = { key, reporter: new WorkPlanFacts(bound.root, deps.log) }}

    const enrollmentEpoch = deps.deviceServiceId() === deviceServiceId ? deps.deviceEnrollmentEpoch() : undefined
    const eligible = () => current?.() !== false &&
      (enrollmentEpoch === undefined || (deps.deviceServiceId() === deviceServiceId && deps.deviceEnrollmentEpoch() === enrollmentEpoch))

    return {
      reporter: facts.reporter,
      target: {
        account: bound, deviceServiceId, enrollmentEpoch, home: deps.home,
        platform: deviceOptions(endpoint, { accountKey: bound.key, generation: bound.generation }, eligible, explicitBearer)
      }
    }
  }

  const mcpStore = (bound: { root: string }) => createKeychainSecretStore({
    account: bound, safeStorage: deps.safeStorage,
    onFailure: () => {throw new Error('t3_mcp_store_unavailable')}
  })

  const logMcpFailure = (error: unknown, fallback: string) => {
    const failures = error instanceof T3McpWithdrawalError ? error.failures : [fallback]

    for (const code of failures) {deps.log(`[atum-work] ${code}`)}
  }

  const mcpCustody = (bound: { key: string; root: string }, allowMissingGrants = false) => {
    const paths = workSessionPaths(bound)
    let forwardGrants: ForwardGrantsStore | undefined

    try {
      forwardGrants = forwardGrantsFor(bound)
    } catch (error) {
      if (!allowMissingGrants) {throw error}
      deps.log('[atum-work] forward_grants_unavailable')
    }

    return {
      accountKey: bound.key,
      store: mcpStore(bound),
      auth: createT3AuthCli({ ...host.authTools(paths), home: paths.home }),
      forwardGrants
    }
  }

  const clearT3Mcp = async (
    bound: { key: string; root: string; generation: number },
    deviceServiceId?: string,
    revokedDeviceServiceId?: string,
    strict = false
  ) => {
    const scope = deps.scope()
    const endpoint = deps.deviceServicesEndpoint()
    const call = scope?.accountKey === bound.key && scope.generation === bound.generation && endpoint
      ? deviceCall(endpoint, scope, () => !deviceServiceId || !revokedDevices.has(deviceServiceId))
      : undefined

    await t3Mcp.clear(mcpCustody(bound, true), {
      revokedDeviceServiceId,
      shell: deviceServiceId && call ? { deviceServiceId, call } : undefined
    }).catch(error => {
      logMcpFailure(error, 't3_mcp_clear_failed')
      if (strict) {throw error}
    })
  }

  const personalLoopback = (active: WorkAccount, running: WorkIncarnation) => {
    const ownerPartition = deps.sessionFromPartition(partitionFor(active.key))

    const ownerFetch: typeof fetch = typeof ownerPartition?.fetch === 'function'
      ? ownerPartition.fetch.bind(ownerPartition)
      : fetch

    return createWorkLoopbackFetch(
      running.origin,
      ownerFetch,
      hasVerifiedBootstrapAuth(running) ? running.desktopBootstrapToken : undefined,
      undefined,
      async () => {
        // Headless Work 0.1.31+ homes skip mounting the hidden owner view on boot. Pair the owner
        // session once when initial cloud linking (`linked: false`) or a cookie-authenticated
        // loopback mutation (e.g. `POST /api/auth/pairing-token` during MCP rotation) requires it.
        if (host.current() === running && nativeOwner !== running && !deps.closing() && !workStopping) {
          await surface.open({ retryUnavailable: true })
        }
      }
    )
  }

  const refreshT3Mcp = () => {
    const running = host.current()
    const active = account()
    const scope = deps.scope()
    const deviceServiceId = deps.deviceServiceId()
    const endpoint = deps.deviceServicesEndpoint()

    // Direct loopback desktopBootstrapToken (Work 0.1.31+) or paired owner cookie (Work 0.1.30).
    if (sleeping || deps.online?.() === false || !running || !canAuthIncarnation(running) || !active || !scope || !deviceServiceId || !endpoint ||
        workStopping || signOutFence || !host.enabled() || revokedDevices.has(deviceServiceId) ||
        running.accountKey !== scope.accountKey || running.generation !== scope.generation) {return}

    const current = () => {
      const present = deps.scope()

      return Boolean(mcpTimer) && !sleeping && !workStopping && !deps.closing() && host.current() === running &&
        present?.accountKey === scope.accountKey && present.generation === scope.generation &&
        deps.deviceServiceId() === deviceServiceId && !revokedDevices.has(deviceServiceId)
    }

    // A disconnected Mac publishes nothing, peers included.
    if (!planFactTarget(active, deviceServiceId).reporter.enabled()) {return}

    const loopbackFetch = personalLoopback(active, running)

    const custody = mcpCustody(active)
    // Refresh enrolled canonical agent UUIDs in parallel so a slow/offline roster read never delays
    // Connect MCP publication; Work's consentFingerprint ignores allowedAgents so live updates never
    // invalidate an active session.
    if (custody.forwardGrants) {
      const forwardGrants = custody.forwardGrants
      void deps.eligiblePlanAgents()
        .then(agents => {
          if (!current()) {return}
          forwardGrants.setAllowedAgents(agents)
        })
        .catch(() => {
          // Keep the last persisted agent allowlist on transient roster-read errors.
        })
    }

    const store = mcpStore(active)
    const wasKey = t3Mcp.publicationKey(store, deviceServiceId)
    const wasPublished = wasKey !== undefined
    const probeEpoch = t3Mcp.currentProbeEpoch()
    void t3Mcp.refresh({
      ...custody,
      deviceServiceId, workOrigin: running.origin, current,
      call: deviceCall(endpoint, scope, current),
      ownerFetch: loopbackFetch,
      // A replacement connector can reuse its hostname even if the directory row expired.
      tunnelUnavailable: () => {forcePeerPublication = true},
      useLoopbackSessions: hasVerifiedBootstrapAuth(running),
      assertion: () => deps.connectAssertion?.() ?? Promise.reject(new Error('work_connect_unavailable'))
    }).finally(() => {
      if (t3Mcp.currentProbeEpoch() !== probeEpoch) {return}

      // Let MCP finish initial Connect setup before a second holder reads the same link.
      if (current()) {refreshPeerHost()}
      const nowKey = t3Mcp.publicationKey(store, deviceServiceId)
      const nowPublished = nowKey !== undefined
      const firstSettle = current() && publicationSettled !== running

      if (current() && !nowPublished) {clearAcknowledgedHeartbeat()}
      const heartbeat = current() && nowPublished && !sleeping ? sendWorkHeartbeat() : undefined

      // Invalidate whenever the publication changed, including a record dropped and re-made within this one refresh
      // (`true → true`), and once when this incarnation's first attempt settles, so the window's plan read follows it.
      const invalidate = () => {
        if (!current()) {return}

        if (firstSettle) {publicationSettled = running}

        if (firstSettle || nowKey !== wasKey ||
            (!wasPublished && firstRunHasWorkPlan(currentNativePlans(active)))) {
          surface.planStatusChanged()
        }
      }

      // The first settle waits (bounded) for its heartbeat, so the read it starts sees this Mac's liveness online.
      if (firstSettle && heartbeat) {
        void raceWithTimeoutNative(heartbeat.catch(() => undefined), PUBLICATION_HEARTBEAT_WAIT_MS, undefined).then(invalidate)
      } else {
        invalidate()
      }
    }).catch(error => logMcpFailure(error, 't3_mcp_refresh_failed'))
  }

  const ensureModelWatch = (
    boundKey: string,
    running: NonNullable<ReturnType<WorkHost['current']>>,
    requireCookie = false
  ) => {
    const authMode: 'bootstrap' | 'cookie' = !requireCookie && hasVerifiedBootstrapAuth(running) ? 'bootstrap' : 'cookie'

    if (authMode === 'cookie' && nativeOwner !== running) {return undefined}

    if (modelDefaultWatch?.incarnation === running.id && (modelDefaultWatch.authMode === authMode || !requireCookie)) {
      return modelDefaultWatch
    }

    const owner = authMode === 'bootstrap'
      ? ownerFetchFor(boundKey, running)
      : deps.sessionFromPartition(partitionFor(boundKey))
    const monitor = watchWorkModelDefault(
      running.origin,
      owner,
      exitedSignal(running),
      () => !deps.closing() && host.current() === running && host.enabled(),
      providers => observeNativePlans(running, providers)
    )
    modelDefaultWatch = { incarnation: running.id, ready: monitor.ready, refresh: monitor.refresh, authMode }

    return modelDefaultWatch
  }

  const scheduleMcpTimer = (staggerMs = 0) => {
    if (workStopping || deps.closing()) {
      mcpTimer = undefined

      return
    }

    const delayMs = jitterWorkIntervalMs(WORK_MCP_REFRESH_INTERVAL_MS) + staggerMs
    mcpTimer = setTimeout(() => {
      if (workStopping || deps.closing()) {
        mcpTimer = undefined

        return
      }
      scheduleMcpTimer(0)
      refreshWorkPublication()
    }, delayMs).unref()
  }

  const scheduleHeartbeatTimer = () => {
    if (workStopping || deps.closing()) {
      heartbeatTimer = undefined

      return
    }

    const delayMs = jitterWorkIntervalMs(WORK_HEARTBEAT_INTERVAL_MS)
    heartbeatTimer = setTimeout(() => {
      if (workStopping || deps.closing()) {
        heartbeatTimer = undefined

        return
      }
      scheduleHeartbeatTimer()
      if (!sleeping) {
        void sendWorkHeartbeat()
        void peerSession?.runtime.refresh()
      }
    }, delayMs).unref()
  }

  const ensureWorkTimers = () => {
    if (workStopping || deps.closing()) {return}
    if (!mcpTimer) {scheduleMcpTimer(WORK_MCP_STAGGER_OFFSET_MS)}
    if (!heartbeatTimer) {scheduleHeartbeatTimer()}
  }

  const compileCache = createWorkCompileCache(deps.resources, deps.userData)
  const viewStateRecovery = new WorkViewStateRecovery()
  let preparingCompanyHost = false
  const host = new WorkHost({
    canStart: () => !updatePrepared,
    isCompanyCustodyLocked: () => preparingCompanyHost || hasCompanyCustodyLock(deps.home) ||
      companyWorkRuntime.personalFloorBlocked(),
    desktopUpdate: deps.desktopUpdate,
    ready: () => {
      if (workStopping || deps.closing()) {return}
      ensureWorkTimers()
      const running = host.current()

      if (!running) {return}

      if (hasVerifiedBootstrapAuth(running)) {
        const watch = ensureModelWatch(running.accountKey, running, false)
        refreshWorkPublication(watch?.refresh)

        return
      }

      if (running.desktopBootstrapToken?.() && !bootstrapAuthState.has(running)) {
        void ensureBootstrapProbe(running).then(status => {
          if (workStopping || deps.closing() || host.current() !== running || !host.enabled()) {return}

          if (status === 'supported') {
            const watch = ensureModelWatch(running.accountKey, running, false)
            refreshWorkPublication(watch?.refresh)
          } else if (nativeOwner !== running) {
            void surface.open()
          }
        })

        return
      }

      refreshWorkPublication()
    },
    peerEnvironments: async refresh => {
      const session = ensurePeers()

      if (!session) {return { revision: 0, peers: [] }}

      const [snapshot, priority] = await Promise.all([
        refresh ? session.runtime.refresh(true) : session.runtime.get(),
        relayPriority.current()
      ])

      return session.current() ? withPeerPriority(snapshot, session.deviceServiceId, priority) : { revision: 0, peers: [] }
    },
    connectAssertion: () => deps.connectAssertion ? deps.connectAssertion() : Promise.reject(new Error('work_unavailable')),
    log: (phase, ms) => deps.log(`[atum-work] startup phase=${phase} ms=${ms} at=${Date.now()}`),
    surfaceModeChanged: snapshot => deps.publish(MATRIX_WORK_IPC.surfaceModeChanged, snapshot),
    sidebarChanged: snapshot => deps.publish(MATRIX_WORK_IPC.sidebarChanged, snapshot),
    attentionChanged: snapshot => {
      deps.publish(MATRIX_WORK_IPC.attentionChanged, snapshot)
      deps.onAttentionChanged?.(snapshot)
    },
    settingsRouteChanged: onSettings => {
      const left = onWorkSettings && onSettings !== true
      onWorkSettings = onSettings === true
      surface.settingsRouteChanged(onSettings)

      // Leaving Work's Settings (where a plan is connected again) re-reads the plans at once: Work does not re-check by itself.
      if (left && onSettings === false && !deps.closing()) {refreshNativePlans(undefined, true)}
    },
    settingsExitChanged: exit => surface.settingsExitChanged(exit),
    settingsClosed: () => surface.settingsClosed(),
    openHostSettings: target => deps.publish(MATRIX_WORK_IPC.hostSettingsRequested, target),
    prepare: signal => {
      void compileCache.stop()
      return prepareConnector(signal)
    },
    resources: deps.resources,
    compileCache: compileCache.directoryFor,
    account: runtimeAccount,
    gatewayEnvironment: () => {
      const baseUrl = deps.model.baseUrl()
      const active = runtimeAccount()

      if (!baseUrl || !active) {
        throw new Error('work_model_unavailable')
      }

      return {
        ...connectorEnvironment,
        ATUM_MANAGED_MODEL_BASE_URL: baseUrl,
        ATUM_MANAGED_MODEL_PROXY_TOKEN: modelKeys.mint()
      }
    },
    // A stopped or replaced server leaves no key the proxy would still answer to.
    revokeCredentials: () => {
      modelKeys.forget()
      closeConnector()
    },
    // The owner view reads Work’s balance through the model proxy.
    readAccess: () => readWorkAccess(deps.model, deps.wallet),
    openProtons: deps.openProtons,
    getPet: deps.workPet ? () => deps.workPet!.getHostState() : undefined,
    writePet: deps.workPet ? (patch, expectedAccount) => deps.workPet!.writeEnabled(patch, expectedAccount) : undefined,
    openPetStore: deps.workPet ? () => deps.workPet!.openStore() : undefined,
    openPetOverlay: deps.workPet ? () => deps.workPet!.openOverlay() : undefined,
    deliverableMessage: (owner, message, current, signal) =>
      account() ? deliverables.message(owner, message, current, signal) : Promise.resolve(undefined),
    deliverableStatus: (owner, identity) => deliverables.status(owner, identity),
    openDeliverable: (owner, identity, current) => deliverables.open(owner, identity, current),
    getViewStateImport: (owner, origin) => viewStateRecovery.readPending(owner, workSessionPaths(owner), origin),
    confirmViewStateImport: (owner, origin, origins) =>
      viewStateRecovery.confirmImported(owner, workSessionPaths(owner), origin, origins),
    saveViewStateMirror: (owner, origin, state) =>
      viewStateRecovery.recordState(owner, workSessionPaths(owner), origin, state)
  })

  const currentNativePlans = (bound: WorkAccount) => {
    const running = host.current()
    const active = account()

    if (!running || nativePlans?.incarnation !== running || workStopping || !host.enabled() ||
        running.accountKey !== bound.key || running.generation !== bound.generation ||
        active?.key !== bound.key || active.generation !== bound.generation) {return undefined}

    return nativePlans
  }

  const firstRunHasWorkPlan = (plans: typeof nativePlans) =>
    Boolean(deps.firstRunNeedsWork?.() && plans?.ready &&
      pickPublishedWorkSubscription(plans.capabilities, plans.labels))

  const planDiagnostics = new Map<string, string>()
  const observeNativePlans = (running: NonNullable<ReturnType<WorkHost['current']>>, providers: unknown, probeFinished = false) => {
    const active = account()

    if (!active || host.current() !== running || !host.enabled() || workStopping ||
        active.key !== running.accountKey || active.generation !== running.generation) {return}

    const capabilities = projectPlanCapabilities(providers, (plan, state, reason) => {
      const diagnostic = `state=${state} reason=${reason}`
      if (planDiagnostics.get(plan) === diagnostic) {return}
      planDiagnostics.set(plan, diagnostic)
      deps.log(`[atum-work] plan=${plan} ${diagnostic}`)
    })

    if (!Array.isArray(providers)) {return}
    const labels = projectPlanLabels(providers)
    // Already checked the incarnation, account and Work-off marker above in this same turn.
    const previous = nativePlans?.incarnation === running ? nativePlans : undefined
    // Work 0.1.31+ hydrates disk-cached provider snapshots tagged `freshness: 'cached'` or `'live'`
    // immediately on boot; accept them right away while `server.refreshProviders` reconciles in background.
    const hasFreshnessTag = providers.some(
      entry => Boolean(entry) && typeof entry === 'object' && 'freshness' in entry &&
        ((entry as { freshness?: unknown }).freshness === 'cached' || (entry as { freshness?: unknown }).freshness === 'live')
    )
    const ready = Boolean(previous?.ready || probeFinished || hasFreshnessTag || pickPublishedWorkSubscription(capabilities, labels))

    if (previous?.ready === ready && JSON.stringify([previous.capabilities, previous.labels]) === JSON.stringify([capabilities, labels])) {return}
    const signedIn = new Set(previous?.signedIn)

    for (const plan of Object.keys(capabilities) as (keyof PlanCapabilities)[]) {
      if (capabilities[plan]?.state === 'connected') {signedIn.add(plan)}
    }

    const lapsed = [...signedIn].some(plan => capabilities[plan]?.state === 'disconnected')
    nativePlans = {
      incarnation: running, capabilities, labels, ready, signedIn,
      ...(lapsed ? { lapsedAt: previous?.lapsedAt ?? Date.now() } : {})
    }
    // This Mac's own catalog changed: read now. The platform's copy follows when the report below lands.
    surface.planStatusChanged()
    void refreshPlanFacts().catch(() => deps.log('[atum-work] plan_fact_refresh_failed'))
  }

  /**
   * REQ-PROVIDER-AUTO-UPDATE-01: background AI plan updates through T3 Work's own provider RPCs, bound to one Work
   * incarnation of the signed-in account. Reconciled on every publication beat (Work ready, the 60 s timer, wake,
   * network back); stopped on quit, sign-out / account switch (`retire`), Work off and incarnation exit.
   */
  let providerUpdatesFor: WorkIncarnation | undefined
  const providerUpdatesEligible = (running: WorkIncarnation | null | undefined): running is WorkIncarnation => {
    const scope = deps.scope()

    return Boolean(running && host.enabled() && !workStopping && !deps.closing() && canAuthIncarnation(running) &&
      scope && running.accountKey === scope.accountKey && running.generation === scope.generation)
  }
  const providerUpdates = new ProviderUpdateCoordinator({
    wire: () => {
      const running = host.current()

      if (!providerUpdatesEligible(running) || running !== providerUpdatesFor) {return undefined}
      const ownerPartition = deps.sessionFromPartition(partitionFor(running.accountKey))
      const partitionFetch: typeof fetch = typeof ownerPartition?.fetch === 'function' ? ownerPartition.fetch.bind(ownerPartition) : fetch
      // `orchestration.subscribeShell` and `server.updateProvider` need the owner session (the bootstrap token is
      // refused for both). Cold headless startup has no owner cookie yet: pair once on the loopback 401, exactly as the
      // Connect MCP refresh does, and never after this coordinator let go of this incarnation.
      const ownerSessionFetch = createWorkLoopbackFetch(running.origin, partitionFetch, undefined, undefined, async () => {
        if (providerUpdatesFor === running && host.current() === running && nativeOwner !== running &&
            !deps.closing() && !workStopping) {
          await surface.open({ retryUnavailable: true })
        }
      })

      return createProviderUpdateWire(running.origin, ownerFetchFor(running.accountKey, running), { fetch: ownerSessionFetch })
    },
    online: () => deps.online?.() ?? true,
    publish: snapshot => deps.publish(MATRIX_WORK_IPC.providerUpdatesChanged, snapshot),
    log: line => deps.log(line)
  })
  const stopProviderUpdates = () => {
    providerUpdatesFor = undefined
    providerUpdates.stop()
  }
  const syncProviderUpdates = () => {
    const running = host.current()

    if (!providerUpdatesEligible(running)) {
      if (providerUpdatesFor) {stopProviderUpdates()}

      return
    }

    if (providerUpdatesFor === running) {return}
    stopProviderUpdates()
    providerUpdatesFor = running
    providerUpdates.start()
    void running.exited.then(() => {
      if (providerUpdatesFor === running) {stopProviderUpdates()}
    })
  }

  /**
   * Report this Mac's plans to the platform. When the platform's copy changed, the window reads the plans again: a read begun
   * before the report landed found this Mac's previous fact, so without this the chip kept a lapsed sign-in's error long after
   * the owner signed in again (REQ-RELAY-CHIP-AFTER-REAUTH).
   */
  const refreshPlanFacts = async (plan?: WorkRelayPlan): Promise<void> => {
    const running = host.current()
    const active = account()
    const deviceServiceId = deps.deviceServiceId()

    if (!running || !active || !deviceServiceId || !host.enabled() || workStopping || revokedDevices.has(deviceServiceId)) {return}

    const current = () => !workStopping && host.enabled() && host.current() === running &&
      deps.deviceServiceId() === deviceServiceId && !revokedDevices.has(deviceServiceId)
    const { reporter, target } = planFactTarget(active, deviceServiceId, current)

    if (await reporter.refresh(target, async () => currentNativePlans(active)?.capabilities ?? {}, plan) && current()) {
      surface.planStatusChanged()
    }
  }

  /** Re-read this Mac's native plans from Work when due (`force`: now). Work reports the answer on its config stream too. */
  const refreshNativePlans = (initialRefresh?: Promise<unknown[] | undefined>, force = false) => {
    const running = host.current()
    const lapsedAt = nativePlans?.incarnation === running ? nativePlans?.lapsedAt : undefined
    const every = lapsedAt !== undefined && Date.now() - lapsedAt < LAPSED_SIGN_IN_WATCH_MS ? LAPSED_NATIVE_REFRESH_MS : NATIVE_REFRESH_MS

    if (running && canAuthIncarnation(running) && host.enabled() && !workStopping &&
        (force || nativeRefresh?.incarnation !== running || Date.now() - nativeRefresh.at >= every)) {
      const refresh = { incarnation: running, at: Date.now() }
      nativeRefresh = refresh
      const current = () => nativeRefresh === refresh && canAuthIncarnation(running) &&
        host.current() === running && host.enabled() && !workStopping && !deps.closing()
      const read = initialRefresh ?? readWorkProviders(
        running.origin, ownerFetchFor(running.accountKey, running), true)
      void read
        .then(providers => {
          if (!current()) {return}
          if (!Array.isArray(providers)) {nativeRefresh = undefined}
          observeNativePlans(running, providers, Array.isArray(providers))
        })
    }
  }

  const currentRouteEpochFor = (bound: WorkAccount, deviceServiceId: string): number => {
    const key = JSON.stringify([bound.key, bound.generation, deviceServiceId])

    if (facts?.key === key) {
      return facts.reporter.routeEpoch()
    }

    try {
      return planFactTarget(bound, deviceServiceId).reporter.routeEpoch()
    } catch {
      return 1
    }
  }

  // The personal host owns the local connector. Company Work has a separate child and
  // connector, and host.enabled() also checks custody and the personal acceptance floor.
  let peerSession: {
    accountKey: string
    deviceServiceId: string
    current(): boolean
    /** False while the owner has disconnected this Mac. It may still open its peers. */
    hosting(): boolean
    runtime: WorkPeerRuntime
    publication: PeerHost
    /** The platform's answer on one kept binding, asked by this target and never through the caller. */
    check(binding: PeerSessionBinding): Promise<PeerCheckResult>
    suspend(): Promise<void>
    stop(bearer?: Promise<string | undefined>): Promise<void>
  } | undefined

  // Keep replay protection across child replacements and re-link within a JWT lifetime.
  let verifier: { origin: string; accountKey: string; admission: PeerAdmission } | undefined
  let peerClear = Promise.resolve()
  let forcePeerPublication = false

  const stopPeers = (bearer?: Promise<string | undefined>) => {
    const previous = peerSession
    peerSession = undefined

    if (previous) {
      previous.runtime.dispose()
      peerClear = Promise.all([peerClear, previous.stop(bearer)]).then(() => undefined).catch(() => undefined)
    }

    return peerClear
  }

  const ensurePeers = () => {
    if (peerSession?.current()) {return peerSession}
    const cleared = stopPeers()
    const active = account()
    const scope = deps.scope()
    const endpoint = deps.deviceServicesEndpoint()
    const deviceServiceId = deps.deviceServiceId()
    const enrollmentEpoch = deps.deviceEnrollmentEpoch()
    const running = host.current()

    if (!active || !scope || !endpoint || !deviceServiceId || enrollmentEpoch === undefined || !running ||
        !activeConnectorToken || !canAuthIncarnation(running) || running.accountKey !== active.key ||
        running.generation !== active.generation) {return undefined}

    const routeEpoch = currentRouteEpochFor(active, deviceServiceId)

    const valid = () => {
      const bound = account()

      return !retiringSignOut && !signOutFence && !workStopping && !deps.closing() && host.enabled() &&
        host.current() === running && !!activeConnectorToken && bound?.key === active.key &&
        bound.generation === active.generation && bound.accountId === active.accountId &&
        deps.deviceServicesEndpoint() === endpoint && deps.deviceServiceId() === deviceServiceId &&
        deps.deviceEnrollmentEpoch() === enrollmentEpoch && !revokedDevices.has(deviceServiceId) &&
        currentRouteEpochFor(active, deviceServiceId) === routeEpoch
    }

    if (!valid()) {return undefined}
    const current = (): boolean => peerSession?.current === current && valid()
    const origin = new URL(endpoint).origin

    if (verifier?.origin !== origin || verifier.accountKey !== active.key) {
      verifier = {
        origin,
        accountKey: active.key,
        admission: new PeerAdmission(
          origin, () => peerSession?.publication.binding(), undefined, undefined,
          new PeerReplayLedger(join(workSessionPaths(active).work, 'peer-assertions.json'))
        )
      }
    }

    const call = deviceCall(endpoint, scope, current)
    const identity = { owner: active.accountId, deviceServiceId, enrollmentEpoch, routeEpoch }
    // Taken now: the clear still owed at sign-out or quit is signed by the Mac that published.
    const prove = createPeerProver(identity, deps.deviceSigner?.() ?? null)
    const revocations = peerRevocationsFor(active)
    revocations?.observeSelf(identity)
    void flushPeerRevocations(active)

    const publication = new PeerHost({
      identity, prove,
      link: managedLink, accountKey: active.key, store: mcpStore(active), workOrigin: running.origin,
      ownerFetch: personalLoopback(active, running), current,
      assertion: () => deps.connectAssertion?.() ?? Promise.reject(new Error('work_connect_unavailable')),
      call: async (operation, body, signal) => {
        await cleared
        signal.throwIfAborted()

        return deviceServiceCall({
          ...deviceOptions(endpoint, scope, () => current() && !signal.aborted),
          fetch: (input, init) => {
            // Fence delayed bearer resolution and 401 retries. A dispatched set
            // keeps its own timeout so the trailing clear waits for settlement.
            signal.throwIfAborted()

            return globalThis.fetch(input, withDefaultFetchTimeout(init))
          }
        })(operation, body)
      }
    })

    peerSession = {
      accountKey: active.key, deviceServiceId, current, publication,
      hosting: () => {
        try {
          return planFactTarget(active, deviceServiceId).reporter.enabled()
        } catch {
          return false
        }
      },
      check: async binding => {
        const local = publication.sessionBinding()

        const ended = revocations?.endedReason(binding)

        if (ended) {return { revoked: ended }}

        if (!local) {return 'unavailable'}

        if (binding.owner !== local.owner || binding.targetDeviceId !== local.deviceServiceId) {return { revoked: 'session_revoked' }}

        if (binding.targetEnrollmentEpoch !== local.enrollmentEpoch) {return { revoked: 'epoch_changed' }}

        if (binding.targetRouteEpoch !== local.routeEpoch || binding.targetEnvironmentId !== local.environmentId) {
          return { revoked: 'route_changed' }
        }

        return checkPeerBinding(deviceServiceCall({
          ...deviceOptions(endpoint, scope, current),
          fetch: (input, init) => globalThis.fetch(input, {
            ...init, signal: AbortSignal.any([...(init?.signal ? [init.signal] : []), AbortSignal.timeout(PEER_CHECK_TIMEOUT_MS)])
          })
        }), prove, binding)
      },
      runtime: new WorkPeerRuntime(deviceServiceId, current, call, prove, undefined, undefined, (peers, complete) => {
        revocations?.observeDirectory(identity, peers, complete)
        void flushPeerRevocations(active)
      }),
      suspend: () => publication.suspend((operation, body, signal) => deviceServiceCall({
        ...deviceOptions(endpoint, scope, () => current() && !signal.aborted),
        negotiateWorkFloor: false,
        fetch: (input, init) => {
          signal.throwIfAborted()

          return globalThis.fetch(input, { ...init, signal })
        }
      })(operation, body)),
      stop: bearer => publication.stop(deviceServiceCall({
        ...deviceOptions(endpoint, scope, undefined, bearer), negotiateWorkFloor: false
      }))
    }

    return peerSession
  }

  const refreshPeerHost = () => {
    const session = peerSession

    if (!session?.current() || sleeping || deps.online?.() === false || !session.hosting()) {return}
    void session.publication.refresh(forcePeerPublication)
    forcePeerPublication = false
  }

  const refreshWorkPublication = (initialRefresh?: Promise<unknown[] | undefined>) => {
    syncProviderUpdates()
    refreshNativePlans(initialRefresh)

    void refreshPlanFacts().catch(() => deps.log('[atum-work] plan_fact_refresh_failed'))

    try {
      if (!sleeping) {void ensurePeers()?.runtime.get()}
    } catch {
      deps.log('[atum-work] peer_discovery_unavailable')
    }
    try {
      refreshT3Mcp()
    } catch {
      deps.log('[atum-work] t3_mcp_refresh_failed')
    }
  }

  const withdrawPlanFacts = async (bound: WorkAccount, deviceServiceId?: string) => {
    if (!deviceServiceId || revokedDevices.has(deviceServiceId) || !existsSync(workSessionPaths(bound).home)) {return}

    try {
      const { reporter, target } = planFactTarget(bound, deviceServiceId)
      await reporter.withdraw(target)
    } catch {
      deps.log('[atum-work] plan_fact_withdraw_failed')
    }
  }

  host.registerOwnerPreload()

  const session = new WorkSession({
    account: runtimeAccount,
    plannedUpdate: active => !resumed && active.key === deps.plannedUpdate?.work?.accountKey ? deps.plannedUpdate.selection : undefined,
    host: host.forResources(deps.resources),
    authTools: paths => host.authTools(paths),
    clearPartition: async (partition, scope) => {
      await clearWorkPartition(deps.sessionFromPartition(partition), scope)
    },
    prepareViewStateRecovery: bound => {
      viewStateRecovery.capture(bound)
    },
    clearViewStateRecovery: (bound, paths) => {
      viewStateRecovery.clear(bound, paths)
    },
    // The update driver is part of the installed composition: `WorkSession.start` runs its crash recovery (a restore
    // that was interrupted, a reset still owed) before any server opens the home, and `update` is the one door for
    // moving the pin. Without it a crash during a restore would leave the home half restored and start it anyway.
    update: {
      currentPin: () => readShippedPin(deps.resources),
      hostFor: pin => host.forResources(pin.resources),
      log: event => deps.log(`[atum-work] update ${event}`)
    }
  })

  const disconnectPersonalLink = async (bound: WorkAccount, deviceServiceId: string) => {
    clearAcknowledgedHeartbeat()
    t3Mcp.stop()
    const ended = endPeerAccess(bound, 'host_withdrawn')
    const peers = stopPeers()

    const clear = existsSync(workSessionPaths(bound).home)
      ? clearT3Mcp(bound, deviceServiceId, undefined, true).catch(async error => {
          // Failed remote withdrawal must not keep a local tunnel alive.
          await managedLink.release('mcp', { accountKey: bound.key })
          throw error
        })
      : undefined

    await Promise.all([peers, ended, clear])
  }

  const guestHost = createWorkGuestHost({
    contents: () => deps.ui()?.webContents,
    preload: deps.workPreload,
    // The Matrix window's material (window.ts): Work's shell sheet tints over the same vibrancy.
    shellMaterial: matrixWindowVibrancy() ?? 'opaque',
    sessionFromPartition: deps.sessionFromPartition,
    isAllowedPeerRequest: (running, url) => {
      // current() is the personal child only. Never create or refresh a session from webRequest.
      const session = peerSession

      return !!session && host.current() === running && running.accountKey === session.accountKey &&
        session.runtime.isAllowedPeerUrl(url)
    },
    onConnectUnlink: running => {
      const bound = account()
      const device = deps.deviceServiceId()

      if (!bound || !device || host.current() !== running || running.accountKey !== bound.key ||
          running.generation !== bound.generation) {throw new Error('work_account_changed')}

      managedLink.blockConnectLink(bound.key, mcpStore(bound))
      void disconnectPersonalLink(bound, device).catch(() => deps.log('[atum-work] managed_link_unlink_failed'))
    },
    onConnectLink: running => {
      const bound = account()

      // Work can turn Connect back on by itself. Without this its unlink or a
      // revocation would keep this Mac unpublished until Work off/on.
      if (bound && host.current() === running && running.accountKey === bound.key && running.generation === bound.generation) {
        t3Mcp.allowConnectLink(bound.key, mcpStore(bound))
      }
    },
    log: (phase, ms) => deps.log(`[atum-work] startup phase=${phase} ms=${ms} at=${Date.now()}`),
    onBlocked: (kind, origin) => deps.log(`[atum-work] view_blocked ${kind} ${origin}`)
  })

  const surface = new WorkSurface({
    canPrewarm: () => !updatePrepared && (!deps.plannedUpdate || Boolean(deps.plannedUpdate.work)),
    bootstrapV2: deps.bootstrapV2,
    getSurfaceMode: () => host.getSurfaceMode(),
    getSidebar: () => host.sidebar(),
    getAttention: () => host.attention(),
    readPet: deps.workPet ? () => deps.workPet!.read() : undefined,
    writePet: deps.workPet ? (revision, pet) => deps.workPet!.write(revision, pet) : undefined,
    readPetCatalog: deps.workPet ? () => deps.workPet!.catalog() : undefined,
    publishGeneratedPet: deps.workPet ? input => deps.workPet!.publishGeneratedPet(input) : undefined,
    beginPetVisit: deps.workPet ? () => deps.workPet!.beginVisit() : undefined,
    openPetOverlay: deps.workPet ? () => deps.workPet!.openOverlay() : undefined,
    notifyPetChanged: () => host.notifyPetChanged(),
    runCommand: command => host.runCommand(command),
    openRelayApproval: target => host.openRelayApproval(target),
    setSurfaceMode: (projectId, mode) => host.setSurfaceMode(projectId, mode),
    routeSettings: (page, options) => host.routeSettings(page, options),
    returnToEntry: entry => host.returnToEntry(entry),
    requestSettingsClose: () => host.requestSettingsClose(),
    publishSettingsTripEnded: event => {
      const window = deps.ui()

      if (window && !window.isDestroyed()) {
        deps.publish(MATRIX_WORK_IPC.settingsTripEnded, event)
      }
    },
    createView: guestHost.createView,
    publish: projection => {
      const window = deps.ui()

      if (window && !window.isDestroyed()) {
        deps.publish(MATRIX_WORK_IPC.changed, projection)
      }
    },
    publishBootstrapUpdated: event => {
      const window = deps.ui()

      if (window && !window.isDestroyed()) {
        deps.publish(MATRIX_WORK_IPC.bootstrapUpdated, event)
      }
    },
    log: line => deps.log(line),
    setWork: async on => {
      if (on) {
        const bound = account()

        if (bound && !host.enabled()) {t3Mcp.allowConnectLink(bound.key, mcpStore(bound))}
        await host.setEnabled(true)
        deps.onWorkEnabledChanged?.(true)
      } else {
        deps.onWorkEnabledChanged?.(false)
        const bound = account()
        const deviceServiceId = deps.deviceServiceId()
        const hadLiveTunnel = Boolean(
          bound && deviceServiceId && (host.current() || t3Mcp.isPublished(mcpStore(bound), deviceServiceId))
        )
        workStopping = true
        stopProviderUpdates()
        stopT3Mcp()
        if (hadLiveTunnel) {void sendWorkHeartbeat('offline', bound, deviceServiceId)}

        const stopping = host.setEnabled(false)

        try {
          await Promise.all([
            stopping,
            peerClear,
            bound && clearT3Mcp(bound, deviceServiceId),
            bound && withdrawPlanFacts(bound, deviceServiceId)
          ])
        } finally {
          workStopping = false
        }
      }
    }
  })

  registerMatrixWorkIpc(deps.ipcMain, surface, deps.requireUi, {
    snapshot: () => providerUpdates.snapshot(),
    act: (action, plan) => providerUpdates.act(action, plan)
  }, () => {
    if (deps.ui()?.isFocused() && deps.userActive?.() !== false) {activity()}
  }, {
    read: () => relayPriority.read(),
    set: (expectedRevision, deviceOrder) => relayPriority.set(expectedRevision, deviceOrder),
    macs: () => ownerMacs()
  })

  const launchCompanyWorkChild = deps.companyWorkLaunchRuntime ?? startCompanyWorkRuntime
  let companyQuitPlatform: DeviceServicePlatformOptions | undefined
  const companyWorkDeviceSigner = () => deps.deviceSigner?.() ?? null
  const companyWorkAccountRoot = () => {
    const scope = deps.scope()

    return scope ? rootFor(scope.accountKey) : undefined
  }
  const companyWorkDeviceIdentity = () => {
    const deviceServiceId = deps.deviceServiceId()
    const enrollmentEpoch = deps.deviceEnrollmentEpoch()

    if (!deviceServiceId || !enrollmentEpoch || revokedDevices.has(deviceServiceId)) {
      return undefined
    }

    return { deviceServiceId, enrollmentEpoch }
  }

  const companyWorkRuntime = new CompanyWorkHostRuntime({
    isEnabled: deps.companyWorkEnabled,
    homeDir: deps.home,
    accountRoot: companyWorkAccountRoot,
    platformOrigin: () => {
      const endpoint = deps.deviceServicesEndpoint()

      if (!endpoint) {
        return undefined
      }

      try {
        return new URL(endpoint).origin
      } catch {
        return undefined
      }
    },
    gatewayOrigin: deps.companyWorkGatewayOrigin,
    runCeilingMicroProtons: deps.companyWorkRunCeilingMicroProtons ?? (() => readCompanyWorkRunCeilingMicroProtons()),
    onMemberErased: deps.companyWorkMemberErased,
    deviceIdentity: companyWorkDeviceIdentity,
    deviceSigner: companyWorkDeviceSigner,
    systemPolicy: deps.companyWorkSystemPolicy ?? (() => readCompanyWorkSystemPolicy()),
    managedLink: t3Mcp.linkOwner(),
    capabilities: deps.companyWorkCapabilities,
    refreshCapabilities: deps.companyWorkCapabilities
      ? undefined
      : async () => {
          if (deps.companyWorkFetchCapabilities) {
            return deps.companyWorkFetchCapabilities()
          }

          const endpoint = deps.deviceServicesEndpoint()
          const scope = deps.scope()
          const url = endpoint && scope && !deps.closing()
            ? companyWorkCapabilitiesUrlFromDeviceServices(endpoint)
            : null

          return url
            ? fetchCompanyWorkCapabilities({
                url,
                bearer: deviceOptions(endpoint!, scope!).bearer,
                fetch: deps.companyWorkFetch
              })
            : null
        },
    callPlatform: async (operation, body) => {
      // Electron tears down the account concurrently with Work. Use the captured
      // owner scope only for the terminal reports already owed at quit.
      if (companyQuitPlatform && (operation === 'company_work_run_close' || operation === 'company_work_ticket_settle')) {
        return deviceServiceCall(companyQuitPlatform)(operation, body)
      }
      const endpoint = deps.deviceServicesEndpoint()

      if (!endpoint) {
        throw new Error('work_device_services_unavailable')
      }

      const scope = deps.scope()

      if (!scope) {
        throw new Error('work_account_changed')
      }

      const floor = operation === 'work_floor_read'
      const enrollment = floor ? deps.deviceEnrollmentEpoch() : undefined

      const floorSignal = floor ? floorLifetime.signal : undefined
      const options = deviceOptions(endpoint, scope, floor ? () =>
        !floorSignal?.aborted && !deps.closing() && !workStopping && !signOutFence &&
        enrollment === deps.deviceEnrollmentEpoch() && body.deviceServiceId === deps.deviceServiceId() &&
        !revokedDevices.has(String(body.deviceServiceId)) : undefined)

      const reply = await deviceServiceCall({
        ...options,
        floorSignal,
        negotiateWorkFloor: floor,
        ...(deps.companyWorkFetch ? { fetch: deps.companyWorkFetch } : {})
      })(operation, body)

      if (floor) {
        floorSignal?.throwIfAborted()
        const active = deps.scope()
        const device = deps.deviceServiceId()

        if (active?.accountKey !== scope.accountKey || active.generation !== scope.generation ||
            enrollment !== deps.deviceEnrollmentEpoch() || !device || body.deviceServiceId !== device || revokedDevices.has(device)) {
          throw new Error('work_account_changed')
        }
      }

      return reply
    },
    launchCompanyChild: input =>
      launchCompanyWorkChild({
        companyHomeRoot: input.homePath,
        resources: deps.resources,
        companyId: input.companyId,
        companyProjectId: input.companyProjectId,
        workProjectId: input.workProjectId,
        designationId: input.designationId,
        designationEpoch: input.designationEpoch,
        homeId: input.homeId,
        companyProfile: input.companyProfile,
        companyProfileDigest: input.companyProfileDigest,
        companyProxyBaseUrl: input.companyProxyBaseUrl,
        companyProxyKey: input.companyProxyKey,
        companyConnectorUrl: input.companyConnectorUrl,
        companyConnectorToken: input.companyConnectorToken,
        mountDoor: input.mountDoor,
        fetch: deps.companyWorkFetch
      }),
    attachCompanyBinding: binding => host.attachCompanyBinding(binding),
    acquireCompanyLinkForChild: child =>
      acquireCompanyManagedLink({
        homeId: child.homeId,
        homePath: child.homePath,
        origin: child.origin,
        pairingUrl: child.pairingUrl,
        localToken: child.localToken,
        managedLink: t3Mcp.linkOwner(),
        safeStorage: deps.safeStorage,
        connectAssertion: () => deps.connectAssertion?.() ?? Promise.reject(new Error('work_connect_unavailable')),
        current: () => !deps.closing() && Boolean(deps.scope()),
        fetch: deps.companyWorkFetch
      }),
    readLocalEnvironment: deps.companyWorkReadLocalEnvironment,
    acquireCompanyLink: deps.companyWorkAcquireLink,
    countersignEnvironment: deps.companyWorkCountersign,
    stopCompanySidecar: () => host.stopCompanyBinding(),
    resolveCompanyRun: deps.companyWorkResolveRun,
    personalFloorHooks: () => {
      const bound = account()
      const scope = deps.scope()
      const deviceServiceId = deps.deviceServiceId()
      const endpoint = deps.deviceServicesEndpoint()

      if (!bound || !scope || !deviceServiceId || !endpoint || revokedDevices.has(deviceServiceId)) {
        return undefined
      }

      const options = deviceOptions(endpoint, scope)

      return createProductionPersonalFloorHooks({
        accountKey: bound.key,
        accountId: bound.accountId,
        accountRoot: bound.root,
        deviceServiceId,
        homeDir: deps.home,
        callRoute: (operation, body) =>
          deviceServiceCall({
            ...options,
            negotiateWorkFloor: operation === 'work_enroll',
            ...(deps.companyWorkFetch ? { fetch: deps.companyWorkFetch } : {})
          })(operation, body),
        setPlanFactsRouteEpoch: nextEpoch => {
          try {
            planFactTarget(bound, deviceServiceId).reporter.setRouteEpoch(nextEpoch)
          } catch {
            // Plan-facts target may be absent while endpoint is torn down; journal already persisted the epoch.
          }
        }
      })
    },
    runWatchIntervalMs: deps.companyWorkRunWatchIntervalMs,
    onHostChanged: snapshot => deps.publish(MATRIX_COMPANY_WORK_IPC.changed, snapshot),
    fetch: deps.companyWorkFetch,
    log: line => deps.log(line)
  })

  const companyWorkCapabilityFor = async (companyId: string) => {
    await companyWorkRuntime.ensureCapabilitiesLoaded()

    return companyWorkRuntime.capabilityFor(companyId)
  }

  const companyWorkTeammateClient = new CompanyWorkTeammateClient({
    accountScope: () => {
      const scope = deps.scope()
      if (!scope || deps.closing() || signOutFence || retiringSignOut) {return undefined}
      return JSON.stringify([scope.accountKey, scope.generation, deps.deviceServiceId(), deps.deviceEnrollmentEpoch()])
    },
    isEnabled: deps.companyWorkEnabled,
    capabilityFor: companyWorkCapabilityFor,
    platformResourceUrl: () => deps.deviceServicesEndpoint()?.replace(/\/device-services\/?$/u, ''),
    bearer: request => deps.bearer(request),
    deviceIdentity: companyWorkDeviceIdentity,
    deviceSigner: companyWorkDeviceSigner,
    readCompanyRoster: deps.companyWorkReadRoster,
    fetch: deps.companyWorkFetch
  })

  const retireCompanyWork = () => {
    companyWorkTeammateClient.reset()

    return companyWorkRuntime.retireAccount()
  }

  const dispatchCompanyWorkIpc = createCompanyWorkIpcDispatcher({
    teammateClient: companyWorkTeammateClient,
    resolveDesignationTarget: (companyId, companyProjectId) =>
      resolveCompanyWorkDesignationTarget(
        {
          isEnabled: deps.companyWorkEnabled,
          capabilityFor: companyWorkCapabilityFor,
          homeDir: deps.home,
          accountRoot: companyWorkAccountRoot,
          deviceIdentity: companyWorkDeviceIdentity,
          deviceSigner: companyWorkDeviceSigner,
          safeStorage: deps.safeStorage,
          listProjects: deps.companyWorkListProjects
        },
        companyId,
        companyProjectId
      ),
    handleHostRequest: async (request: MatrixCompanyWorkHostRequest) => {
      if (request.kind === 'designateHost' || request.kind === 'resumeHost') {
        await companyWorkRuntime.ensureCapabilitiesLoaded()
        if (!companyWorkRuntime.isHostCapable(request.company)) {
          throw new Error('capability_off')
        }
        if (preparingCompanyHost) {
          throw new Error('host_unavailable')
        }
        preparingCompanyHost = true
        try {
          stopT3Mcp()
          modelKeys.forget()
          closeConnector()
          await host.stop()
          return await companyWorkRuntime.handleIpcRequest(request)
        } finally {
          preparingCompanyHost = false
        }
      }
      if (request.kind === 'drainPersonalFloor' && companyWorkRuntime.personalFloorBlocked()) {
        // A refusal can race the asynchronous Personal teardown. Never acknowledge
        // a durable cutoff until the old host has actually stopped.
        await host.stop()
      }
      return companyWorkRuntime.handleIpcRequest(request)
    }
  })

  deps.ipcMain.handle(MATRIX_COMPANY_WORK_IPC.request, async (event, value: unknown) => {
    deps.requireUi(event)

    return dispatchCompanyWorkIpc(value)
  })

  // Account projections overlap. Share their read so two healthy replies cannot race
  // the controller's state fence. A refusal advances that state and needs a fresh read.
  let floorRead: { key: string; done: Promise<void> } | undefined
  let failedFloorKey: string | undefined

  const readPersonalFloor = async (afterRefusal = false) => {
    const bound = account()
    const device = deps.deviceServiceId()
    const epoch = deps.deviceEnrollmentEpoch()

    if (!bound || !device || !epoch || revokedDevices.has(device) || !deps.deviceServicesEndpoint()) {return}
    const key = JSON.stringify([bound.key, bound.generation, device, epoch])

    if (workStopping || deps.closing() || signOutFence) {return}
    if ((floorRead && floorRead.key !== key) || (floorTimeoutRetry && floorTimeoutRetry.key !== key)) {
      cancelFloorReads()
    }
    if (!afterRefusal && floorRead?.key === key) {return floorRead.done}
    if (!afterRefusal && floorRetryTimer) {return}

    const current = () => {
      const active = account()

      return floorRead?.done === done && active?.key === bound.key && active.generation === bound.generation &&
        deps.deviceServiceId() === device && deps.deviceEnrollmentEpoch() === epoch && !revokedDevices.has(device)
    }

    const done: Promise<void> = companyWorkRuntime.readPersonalFloor().then(() => {
      if (current()) {
        failedFloorKey = undefined
        clearFloorRetryTimer()
      }
    }).catch(error => {
      // Older servers may not expose this route. A concurrent designation or
      // acceptance also deliberately supersedes the read without losing its fence.
      if (!current() || error?.message === 'work_floor_changed' ||
          error?.status === 404 || error?.status === 400) {return}

      if (error?.name === 'TimeoutError') {
        const attempt = floorTimeoutRetry?.key === key ? floorTimeoutRetry.attempt : 0

        if (attempt === 0) {
          deps.log('[atum-work] floor_read_failed timeout')
        }

        const retryDelayMs = FLOOR_TIMEOUT_RETRY_DELAYS_MS[attempt]

        if (retryDelayMs !== undefined) {
          floorTimeoutRetry = { key, attempt: attempt + 1 }
          clearTimeout(floorRetryTimer)
          floorRetryTimer = setTimeout(() => {
            floorRetryTimer = undefined
            const active = account()
            if (active?.key === bound.key && active.generation === bound.generation &&
                device === deps.deviceServiceId() && epoch === deps.deviceEnrollmentEpoch()) {
              void readPersonalFloor()
            }
          }, retryDelayMs).unref()
        } else {
          // Bounded backoff exhausted; do not latch failedFloorKey so future activations/wakes can retry.
          floorTimeoutRetry = undefined
        }

        return
      }

      clearFloorRetryTimer()
      if (failedFloorKey === key && error?.status !== 401 && error?.status !== 403 && error?.status !== 409) {return}

      failedFloorKey = key

      const safeReasons = ['invalid_device_service_id', 'work_floor_read_invalid_reply',
        'work_floor_read_device_mismatch', 'work_floor_missing', 'device_not_registered', 'work_account_changed']

      const reason = Number.isInteger(error?.status) && error.status >= 400 && error.status <= 599
        ? `http_${error.status}`
        : safeReasons.find(code => error?.message === code) ??
          ['EACCES', 'EPERM', 'EROFS', 'ENOSPC', 'EIO'].find(code => error?.code === code) ??
          (error instanceof SyntaxError ? 'invalid_json' : 'unavailable')

      deps.log(`[atum-work] floor_read_failed ${reason}`)
    }).finally(() => {
      if (floorRead?.done === done) {floorRead = undefined}
    })

    floorRead = { key, done }

    return done
  }

  const parts = (bound: WorkAccount): WorkSurfaceParts => {
    const options = () => {
      const endpoint = deps.deviceServicesEndpoint()

      if (!endpoint) {throw new Error('work_device_services_unavailable')}

      return deviceOptions(endpoint, { accountKey: bound.key, generation: bound.generation })
    }
    const consentFor = () => createWorkConsentClient(options())

    const readProviders = () => readCurrentWorkProviders(
      bound,
      () => !workStopping && host.enabled() ? host.current() : null,
      deps.sessionFromPartition(partitionFor(bound.key))
    )

    const relay = createOwnerRelay(async () => {
      const deviceServiceId = deps.deviceServiceId()

      if (!deviceServiceId || revokedDevices.has(deviceServiceId)) {return null}

      const active = account()

      if (active?.key !== bound.key || active.generation !== bound.generation ||
          deps.deviceServiceId() !== deviceServiceId || revokedDevices.has(deviceServiceId)) {return null}

      const store = mcpStore(bound)

      return {
        published: host.enabled() && !workStopping && planFactTarget(bound, deviceServiceId).reporter.enabled() &&
          t3Mcp.isPublished(store, deviceServiceId),
        plans: currentNativePlans(bound)?.capabilities ?? {}
      }
    }, options, undefined, async plan => {
      await refreshPlanFacts(plan).catch(() => deps.log('[atum-work] plan_fact_refresh_failed'))
    }, () => deps.deviceServiceId(), {
      accountEpoch: () => {
        const s = deps.scope()

        return s ? `${s.accountKey}:${s.generation}` : undefined
      },
      ...(deps.sharedBootstrap
        ? {
            sharedBootstrap: (principal?: string) =>
              deps.sharedBootstrap?.(principal) ?? Promise.resolve({ status: 'inactive' as const })
          }
        : {}),
      onInvalidate: deps.invalidateBootstrap,
      priority: () => relayPriority.current()
    })
    activeRelay = relay

    return {
      startHeadless: async () => {
        if (!host.enabled() || workStopping || deps.closing()) {return}
        const prepared = firstRunPrepared?.key === bound.key && firstRunPrepared.generation === bound.generation
          ? firstRunPrepared.start
          : undefined
        const running = host.current() ?? await (prepared ?? session.start())

        if (running.accountKey !== bound.key || running.generation !== bound.generation) {return}

        if (running.desktopBootstrapToken?.()) {
          const probe = await ensureBootstrapProbe(running)

          if (workStopping || deps.closing() || host.current() !== running || !host.enabled()) {return}
          if (running.accountKey !== bound.key || running.generation !== bound.generation) {return}

          if (probe === 'supported') {
            ensureWorkTimers()
            const watch = ensureModelWatch(bound.key, running, false)
            refreshWorkPublication(watch?.refresh)

            return
          }
        }

        // Backward compatibility: older Work 0.1.30 rejects or lacks loopback desktopBootstrapToken auth
        // and requires the paired owner view.
        await surface.open()
      },
      session: {
        async openOwnerView(createView, signal) {
          const outcome = await session.openOwnerView(createView, signal)

          if (outcome.state !== 'failed') {
            const running = outcome.incarnation
            // Pairing makes the cookie-authenticated owner path ready (including Work 0.1.30 and default settings writes).
            nativeOwner = running

            const watch = ensureModelWatch(bound.key, running, true)
            if (watch) {
              refreshWorkPublication(watch.refresh)
              await watch.ready
            } else {
              refreshWorkPublication()
            }
          }

          return outcome
        }
      },
      enabled: () => !workStopping && host.enabled(),
      readAccess: () => readWorkAccess(deps.model, deps.wallet),
      readPlanUsage: async () => projectPlanUsage(await readProviders(), Date.now()),
      prepareChatGptConnect: () => deps.prepareChatGptConnect(),
      readConnections: () => readAccountConnections({
        endpoint: () => deps.deviceServicesEndpoint(),
        bearer: request => options().bearer(request),
        thisDevice: () => deps.deviceServiceId(),
        localCapabilities: async () => currentNativePlans(bound)?.capabilities ?? {}
      }),
      // First run: the four connections and T3's plan names. Local to this Mac; never reported to the account.
      readPlanLabels: async () => currentNativePlans(bound)?.labels ?? {},
      readLocalPlans: async () => {
        const running = host.current()

        if (!running || !host.enabled() || running.accountKey !== bound.key || running.generation !== bound.generation) {
          return { readError: 'unavailable' }
        }

        const providers = await readProviders()

        if (host.current() !== running) {
          return { readError: 'unavailable' }
        }

        return projectLocalPlanStates(providers)
      },
      async setupLocalPlan(plan, action) {
        const running = host.current()

        if (!running || !host.enabled() || running.accountKey !== bound.key || running.generation !== bound.generation) {
          return 'unavailable'
        }

        const result = await setupWorkLocalPlan(running.origin, deps.sessionFromPartition(partitionFor(bound.key)), plan, action, exitedSignal(running))

        return host.current() === running ? result : 'unavailable'
      },
      deviceServiceId: () => deps.deviceServiceId(),
      publicationPending: () => {
        if (workStopping || deps.closing() || !host.enabled()) {return false}

        const deviceServiceId = deps.deviceServiceId()

        try {
          if (!deviceServiceId || revokedDevices.has(deviceServiceId) ||
              !planFactTarget(bound, deviceServiceId).reporter.enabled()) {return false}
        } catch {
          return false
        }

        const running = host.current()

        return !running || publicationSettled !== running
      },
      plansReady: () => {
        const plans = currentNativePlans(bound)
        if (!plans?.ready) {return false}

        const deviceServiceId = deps.deviceServiceId()
        return !(deviceServiceId && t3Mcp.isRefreshing(bound.key, deviceServiceId) && firstRunHasWorkPlan(plans) &&
          !t3Mcp.isPublished(mcpStore(bound), deviceServiceId))
      },
      relay,
      async eligiblePlanAgents() {
        const agents = await deps.eligiblePlanAgents()
        const active = account()

        return active?.key === bound.key && active.generation === bound.generation ? agents : []
      },
      consent: {
        read: plan => consentFor().read(plan),
        async set(input) {
          await refreshPlanFacts(input.provider ?? 'codex').catch(() => deps.log('[atum-work] plan_fact_refresh_failed'))

          return consentFor().set(input)
        },
        revoke: plan => consentFor().revoke(plan),
        readAccountConsent: () => consentFor().readAccountConsent(),
        async setAccountConsent(input) {
          if (input.resumePlan) {
            await refreshPlanFacts(input.resumePlan).catch(() => deps.log('[atum-work] plan_fact_refresh_failed'))
          }

          return consentFor().setAccountConsent(input)
        },
        revokeAccountConsent: () => consentFor().revokeAccountConsent()
      }
    }
  }

  // Account homes, disable markers and revocations can change outside this process.
  // Cache only the immutable application payload.
  let cachedRuntimeStaged: boolean | undefined
  const runtimeStaged = () => {
    cachedRuntimeStaged ??= existsSync(join(deps.resources, 'work-runtime', 't3')) && existsSync(deps.workPreload)

    return cachedRuntimeStaged
  }
  const runtimeStagedAsync = async () => {
    if (cachedRuntimeStaged !== undefined) {
      return cachedRuntimeStaged
    }

    try {
      await Promise.all([access(join(deps.resources, 'work-runtime', 't3')), access(deps.workPreload)])
      cachedRuntimeStaged = true
    } catch {
      cachedRuntimeStaged = false
    }

    return cachedRuntimeStaged
  }
  const retireHome = (bound: WorkAccount) => existsSync(workSessionPaths(bound).home)
    ? session.retire(bound, 'sign-out').then(() => undefined)
    : host.stop()
  lifecycle = new MatrixWorkLifecycle({
    account,
    deviceServiceId: () => deps.deviceServiceId(),
    prepareFirstRun: current => {
      if (!deps.firstRunNeedsWork?.() || deps.localDeviceServiceId() || startingUpdate || updatePrepared ||
          !runtimeStaged() || !deps.model.baseUrl()) {return undefined}

      const candidate = workOwnerFor(ownerInput())
      if (!candidate) {return undefined}
      if (current?.key === candidate.key && current.generation === candidate.generation) {return current}
      // A fresh Work home has no saved threads or routines that could resume before admission.
      return existsSync(workSessionPaths(candidate).work) ? undefined : candidate
    },
    startFirstRun: () => {
      const preparing = lifecycle.preparingAccount()
      if (host.enabled() && preparing) {
        const started = session.start()
        firstRunPrepared = { key: preparing.key, generation: preparing.generation, start: started }
        void started.catch(() => {
          if (firstRunPrepared?.start === started) {firstRunPrepared = undefined}
          deps.log('[atum-work] first_run_prepare_failed')
        })
      }
    },
    retireFirstRun: bound => {
      firstRunPrepared = undefined
      stopT3Mcp()
      modelKeys.forget()
      closeConnector()
      return retireHome(bound)
    },
    // A build without the staged runtime or the owner-view preload cannot run Work: draw nothing rather than an entry
    // that fails on click. Proxy availability belongs to runtime startup, not discovery.
    prepare: async current => {
      if (!(await runtimeStagedAsync())) {
        throw new Error('work_not_in_this_build')
      }

      if (current() && host.enabled() && session.held()) {
        await session.start().catch(() => deps.log('[atum-work] recovery_pending'))

        return true
      }

      return false
    },
    // Retirement and quit drop the model key (and cancel its forwards) synchronously, before any await.
    async retire(bound, deviceServiceId) {
      firstRunPrepared = undefined
      const revoked = deviceServiceId && revokedDevices.has(deviceServiceId)
      const hadLiveTunnel = Boolean(
        deviceServiceId && !revoked && (host.current() || t3Mcp.isPublished(mcpStore(bound), deviceServiceId))
      )
      stopT3Mcp()
      if (hadLiveTunnel) {
        void sendWorkHeartbeat('offline', bound, deviceServiceId)
      }
      activeRelay = undefined
      modelKeys.forget()

      await Promise.all([
        peerClear,
        revoked ? clearT3Mcp(bound, undefined, deviceServiceId) : clearT3Mcp(bound, deviceServiceId),
        withdrawPlanFacts(bound, deviceServiceId)
      ])
      await retireHome(bound)
    },
    quit: () => host.stop(),
    attach: value => {
      if (!value) {
        activeRelay = undefined
        modelKeys.forget()
      }

      surface.attach(value)
    },
    parts,
    log: line => deps.log(line)
  })

  const fencePeersForSignOut = (): Promise<void> => {
    const scope = deps.scope() ?? owner

    if (
      signOutFence &&
      signOutFence.accountKey === scope?.accountKey &&
      signOutFence.generation === scope?.generation
    ) {
      return signOutFence.done
    }

    // current() closes with the gate. Use this child only for synchronous withdrawal, never for a new pairing.
    const running = host.current()

    const bound = lifecycle.boundAccount() ?? (scope && {
      key: scope.accountKey, generation: scope.generation, root: rootFor(scope.accountKey)
    })

    const child = scope && bound?.key === scope.accountKey && bound.generation === scope.generation &&
      running?.accountKey === scope.accountKey && running.generation === scope.generation ? running : null
    const retireBearer = peerSession && scope ? deps.bearer().catch(() => undefined) : undefined
    const fence = {
      accountKey: scope?.accountKey,
      generation: scope?.generation,
      done: Promise.resolve()
    }
    signOutFence = fence
    // The caller may await SSH teardown before retire(). Fence publication and
    // invalidate native admission now, while the retiring identity is still known.
    t3Mcp.stop()
    cancelFloorReads()
    if (bound && existsSync(workSessionPaths(bound).work)) {
      try {
        forwardGrantsFor(bound).revokeAll()
      } catch {
        closeConnector()
        deps.log('[atum-work] forward_grants_revoke_failed')
      }
    }

    const ended = endPeerAccess(bound, 'signed_out', child)

    const unlink = child && (managedLink.isHeld(child.accountKey) || managedLink.isPending(child.accountKey))
      ? managedLink.releaseAll(child.accountKey, async () => {
        // Never open a new owner view or arrange a fresh pairing while retiring.
        const ok = await managedLink.disconnectNativeTunnel({
          origin: child.origin, ownerFetch: ownerFetchFor(child.accountKey, child).fetch
        })

        deps.log(ok ? '[atum-work] managed_link_released' : '[atum-work] managed_link_unlink_failed')
      }).catch(() => deps.log('[atum-work] managed_link_unlink_failed'))
      : undefined

    fence.done = Promise.all([stopPeers(retireBearer), ended, unlink]).then(() => undefined)
    // Direct retire also has to wait for withdrawal before stopping this child.
    peerClear = fence.done.catch(() => undefined)

    return fence.done
  }

  const isHeartbeatOnline = (deviceServiceId = deps.deviceServiceId()): boolean => {
    if (sleeping || workStopping || deps.closing()) {return false}
    const active = account()

    if (!active || !deviceServiceId || deviceServiceId !== deps.deviceServiceId() || revokedDevices.has(deviceServiceId)) {return false}
    const heartbeatKey = JSON.stringify([active.key, active.generation, deviceServiceId, deps.deviceEnrollmentEpoch()])

    const probe = t3Mcp.lastTunnelProbe(deviceServiceId)
    const now = Date.now()

    return lastAcknowledgedHeartbeat?.key === heartbeatKey && lastAcknowledgedHeartbeat.state === 'online' &&
      now - lastAcknowledgedHeartbeat.at < FLEET_PRESENCE_ONLINE_WINDOW_MS &&
      probe?.ok === true && now - probe.at < FLEET_PRESENCE_ONLINE_WINDOW_MS &&
      host.enabled() && Boolean(host.current()) && t3Mcp.isPublished(mcpStore(active), deviceServiceId)
  }

  let lastActivityProbe = -Infinity

  const recoverLiveness = (wake: boolean) => {
    if (deps.closing()) {return}
    sleeping = false

    if (workStopping) {return}
    lastActivityProbe = Date.now()
    clearAcknowledgedHeartbeat()
    t3Mcp.resetBackoff(account()?.key)
    activeRelay?.invalidate()
    peerSession?.publication.resume()
    forcePeerPublication = true
    if (!host.current() && host.enabled()) {
      surface.retryHeadlessIfNeeded()
    }
    // Only a verified publication can send online, even if the wake beat Wi-Fi.
    refreshWorkPublication()
    refreshPeerHost()

    if (wake) {surface.planStatusChanged('wake')}
  }

  const activity = () => {
    if (sleeping) {
      if (deps.userActive?.() === true) {recoverLiveness(true)}

      return
    }

    // Focus, activation and picker reads often arrive together. Don't reset a failed
    // link's retry budget or cancel a probe already underway on each UI read.
    if (workStopping || deps.closing() || !mcpTimer || deps.online?.() === false ||
        Date.now() - lastActivityProbe < WORK_HEARTBEAT_INTERVAL_MS || isHeartbeatOnline()) {return}

    const active = account()
    const device = deps.deviceServiceId()

    if (!active || !device || t3Mcp.isRefreshing(active.key, device)) {return}
    lastActivityProbe = Date.now()
    refreshWorkPublication()
  }

  return {
    linkedRelay: async signal => {
      const active = account()
      const running = host.current()
      const device = deps.deviceServiceId()

      if (!active || !running || running.accountKey !== active.key || !device || !hasVerifiedBootstrapAuth(running)) {
        return null
      }
      const current = () => {
        const owner = account()

        return owner?.key === active.key && owner.generation === active.generation &&
          host.current() === running && isHeartbeatOnline(device)
      }

      return linkedWorkEnvironment(running.origin, () => running.desktopBootstrapToken?.(), current, signal)
    },
    allowGuestAttach: guestHost.allowAttach,
    hasRuntime: () => process.platform === 'darwin' && process.arch === 'arm64' && runtimeStaged(),
    enabled: () => host.enabled(),
    attention: () => host.attention(),
    notifyPetChanged: () => host.notifyPetChanged(),
    attached: () => lifecycle.attached(deps.scope()),
    warmCompileCache: () => {
      if (!deps.closing() && !host.pendingStart() && !host.current()) {void compileCache.warm()}
    },
    activate: async () => {
      // keys() drops a key whose account or generation is no longer the signed-in one, and cancels its forwards
      modelKeys.keys()

      const currentScope = deps.scope()

      if (
        signOutFence &&
        currentScope &&
        (signOutFence.accountKey !== currentScope.accountKey || signOutFence.generation !== currentScope.generation)
      ) {
        signOutFence = undefined
      }

      const changed = lifecycle.boundAccount() && !lifecycle.attached(currentScope)

      if (changed) {lifecycle.fence()}
      const revision = lifecycle.generation()

      if (changed) {
        closeConnector()
        cancelFloorReads()
        void stopPeers()
        await retireCompanyWork()
      }

      if (signOutFence || retiringSignOut || revision !== lifecycle.generation()) {return}
      await resolveOwnerShared()

      if (revision !== lifecycle.generation()) {return}
      if (account() && sameScope(currentScope)) {
        await companyWorkRuntime.recoverOnStartup()
        await readPersonalFloor()
      }

      await lifecycle.activate(revision)

      if (revision === lifecycle.generation() && deps.firstRunNeedsWork?.()) {surface.startForFirstRun()}
    },
    beginSignOut: deviceServiceId => {
      void retireCompanyWork().catch(() => deps.log('[atum-company-work] seal_failed'))
      void fencePeersForSignOut().catch(() => undefined)
      lifecycle.fence(deviceServiceId)
    },
    retire: async (deviceServiceId = deps.deviceServiceId()) => {
      const retireCompany = retireCompanyWork()
      deps.onWorkEnabledChanged?.(false)
      const scope = deps.scope() ?? owner
      const peerStop = fencePeersForSignOut()
      retiringSignOut = true
      stopProviderUpdates()
      stopT3Mcp()
      modelKeys.forget()
      closeConnector()

      try {
        if (!(await lifecycle.retire(deviceServiceId)) && scope) {
          await clearT3Mcp(
            { key: scope.accountKey, generation: scope.generation, root: rootFor(scope.accountKey) },
            deviceServiceId && !revokedDevices.has(deviceServiceId) ? deviceServiceId : undefined
          )
        }

        await Promise.all([peerStop, retireCompany])
      } finally {
        // The same scope may remain readable until Matrix finishes signing out.
        // Only a new generation or a different account can lift its fence.
        retiringSignOut = false
      }
    },
    revokeT3Mcp(deviceServiceId) {
      if (deviceServiceId !== deps.localDeviceServiceId()) {return Promise.resolve()}

      const pending = revokedDevices.get(deviceServiceId)

      if (pending) {return pending}
      const scope = deps.scope() ?? owner
      const bound = lifecycle.boundAccount() ?? (scope && {
        key: scope.accountKey, generation: scope.generation, root: rootFor(scope.accountKey)
      })
      cancelFloorReads()
      connectorLifetime?.abort()
      const ended = endPeerAccess(bound, 'device_removed')

      const revoke = Promise.all([
        ended,
        stopPeers(),
        retireCompanyWork(),
        lifecycle.retire(deviceServiceId).then(retired =>
          !retired && bound ? clearT3Mcp(bound, undefined, deviceServiceId) : undefined
        ).catch(() => deps.log('[atum-work] revoked_device_cleanup_pending'))
      ]).then(() => undefined)
      revokedDevices.set(deviceServiceId, revoke)

      return revoke
    },
    quit: async () => {
      firstRunPrepared = undefined
      const bound = account() ?? lifecycle.boundAccount()
      const scope = deps.scope()
      const deviceServiceId = deps.deviceServiceId()
      const sameAccount = Boolean(bound && scope?.accountKey === bound.key && scope.generation === bound.generation)
      const hadLiveTunnel = Boolean(
        bound &&
        deviceServiceId &&
        sameAccount &&
        (host.current() || t3Mcp.isPublished(mcpStore(bound), deviceServiceId))
      )
      // Snapshot the bearer synchronously before Electron's quit teardown closes the account and advances generation.
      const companyEndpoint = companyWorkRuntime.mountedChild && deps.deviceServicesEndpoint()

      const quitBearer = hadLiveTunnel || peerSession || companyEndpoint
        ? deps.bearer().catch(() => undefined)
        : undefined
      if (companyEndpoint && scope && quitBearer) {
        companyQuitPlatform = {
          ...deviceOptions(companyEndpoint, scope, undefined, quitBearer),
          negotiateWorkFloor: false,
          ...(deps.companyWorkFetch ? { fetch: deps.companyWorkFetch } : {})
        }
      }
      signOutFence = undefined
      const peerDispose = stopPeers(quitBearer)
      companyWorkTeammateClient.reset()
      const companyWorkDispose = companyWorkRuntime.dispose()
      stopProviderUpdates()
      stopT3Mcp()
      if (hadLiveTunnel) {
        void sendWorkHeartbeat('offline', bound, deviceServiceId, quitBearer)
      }
      activeRelay = undefined
      closeConnector()
      modelKeys.forget()

      await Promise.all([compileCache.stop(), lifecycle.quit(), peerDispose, companyWorkDispose])
      companyQuitPlatform = undefined
    },
    suspend: () => {
      sleeping = true
      const active = account()
      t3Mcp.resetBackoff(active?.key)
      void peerSession?.suspend().catch(() => undefined)
      void sendWorkHeartbeat('sleeping')
    },
    wake: () => recoverLiveness(true),
    activity,
    networkOnline: () => {
      if (deps.closing() || (sleeping && deps.userActive?.() !== true)) {return}
      providerUpdates.networkOnline()
      recoverLiveness(sleeping)
    },
    tunnelReady: deviceServiceId => {
      if (sleeping || workStopping || deps.closing()) {return}
      const activeDeviceId = deps.deviceServiceId()

      if (!account() || !activeDeviceId || (deviceServiceId && deviceServiceId !== activeDeviceId) || revokedDevices.has(activeDeviceId)) {
        return
      }

      recoverLiveness(false)
    },
    isHeartbeatOnline,
    async setMacPlanFactsEnabled(deviceServiceId, enabled) {
      const bound = account()

      if (!bound || deviceServiceId !== deps.deviceServiceId()) {return}

      const { reporter, target } = planFactTarget(bound, deviceServiceId, () => deps.deviceServiceId() === deviceServiceId)
      const reconnecting = enabled && !reporter.enabled()
      reporter.setEnabled(enabled)

      if (enabled) {
        if (reconnecting) {t3Mcp.allowConnectLink(bound.key, mcpStore(bound))}
        refreshWorkPublication()

        return
      }

      await Promise.all([
        disconnectPersonalLink(bound, deviceServiceId),
        existsSync(workSessionPaths(bound).home) && reporter.withdraw(target)
      ])
    },
    async prepareUpdate(resources, allowTerminal = false) {
      const live = host.current()
      if (host.pendingStart() || session.held()) {throw new Error('work_update_owner_busy')}
      if (!live) {
        updatePrepared = true
        return null
      }
      const current = readShippedPin(deps.resources)
      const target = readShippedPin(resources)
      // Release identity (version + archive) decides compatibility; the target binary's own integrity is checked next.
      const refusal = workPinSwapRefusal(current, target)

      if (refusal) {throw new Error(refusal)}

      // Restart anyway skips the terminal probe (`/bin/ps`) entirely, so a probe that fails can't hold it (Sol R1 P2).
      const [, terminal] = await Promise.all([verifyPinDigest(target), allowTerminal ? false : workHasAttachedTerminal(live.pid)])
      if (terminal) {throw new Error('work_update_terminal_active')}
      if (host.current() !== live || session.held()) {throw new Error('work_update_owner_changed')}

      updatePrepared = true

      return { id: randomUUID(), accountKey: live.accountKey, pin: target.version }
    },
    cancelPreparedUpdate() {updatePrepared = false},
    async resumeUpdate() {
      const expected = deps.plannedUpdate?.work
      if (!expected || resumed) {
        startingUpdate = false
        return
      }
      // The first launch after a swap reaches here seconds after the window is up: the owner principal is a network
      // read and this Mac's device enrollment arrives asynchronously, so one early look is not an answer. Wait for
      // them within an absolute bound; local blocks are read before any network read and fail at once
      // (first-launch.ts). A miss quits so the launcher restores the previous pair (main.ts finishStartup).
      await waitForWorkResumeOwner({
        localBlock: () => {
          if (deps.closing()) {return 'quitting'}
          const scope = deps.scope()
          if (!scope) {return 'signed_out'}
          if (scope.accountKey !== expected.accountKey) {return 'account_changed'}
          if (existsSync(workDisabledMarker(rootFor(expected.accountKey)))) {return 'work_off'}
          return readShippedPin(deps.resources).version === expected.pin ? undefined : 'pin_mismatch'
        },
        resolve: resolveOwnerShared,
        ready: () => {
          const scope = deps.scope()
          if (!scope || !sameScope(scope)) {return 'owner_unresolved'}
          if (!deps.deviceServiceId()) {return 'device_unenrolled'}
          if (account()?.key !== expected.accountKey) {return 'owner_unresolved'}
          return host.enabled() ? undefined : 'work_off'
        },
        log: line => deps.log(line)
      })
      let live: WorkIncarnation
      try {
        live = host.current() ?? await session.start()
      } catch (error) {
        deps.log(`[atum-work] update resume_failed code=${startupFailureCause(error)}`)
        throw error
      }
      if (live.accountKey !== expected.accountKey) {
        deps.log('[atum-work] update resume_failed code=work_update_owner_changed')
        throw new Error('work_update_owner_changed')
      }
      resumed = true
      startingUpdate = false
    },
    modelKeys: () => {
      const keys = modelKeys.keys()

      return !blocked() && account() ? keys : []
    },
    modelRoute: () => !blocked() && account() ? 'open' : 'refused'
  }
}
