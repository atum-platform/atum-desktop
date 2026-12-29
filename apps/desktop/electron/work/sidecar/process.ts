import { type ChildProcessByStdio, execFile, spawn } from 'node:child_process'
import { createHmac, randomBytes, randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, readFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import type { Duplex, Readable, Writable } from 'node:stream'
import { setTimeout as delay } from 'node:timers/promises'
import { promisify } from 'node:util'

import { MATRIX_DEFAULT_MODEL } from '../../../shared/matrix-models'
import { withHighRttNodeOptions } from '../../network-family-timeout'
import { LOCAL_PLAN_PROVIDER_DEFAULTS, PLAN_PROVIDER_DEFAULTS } from '../plan-providers'
import { workSessionPaths } from '../session/paths'
import { portFromLoopbackOrigin, readWorkPort, recordWorkPort } from '../session/port-store'
import type { TrialContext, TrialHandle } from '../session/update'

import { workCompileCacheEnvironment } from './compile-cache'
import type { WorkDeliverableReply } from './deliverable-contract'
import { bindWorkDesktopControl, type WorkDesktopUpdateHandler } from './desktop-control'
import { trackWorkHome } from './main-heartbeat'
import { loginShellPath } from './shell-environment'

export const ATUM_WORK_PROVIDER = 'atum-managed'
export const ATUM_WORK_DEFAULT_ALIAS = MATRIX_DEFAULT_MODEL
export const ATUM_WORK_MODEL = `${ATUM_WORK_PROVIDER}:${ATUM_WORK_DEFAULT_ALIAS}`

interface WorkAccount {
  key: string
  generation: number
  root: string
}

interface WorkProcessOptions {
  log?(phase: string, ms: number): void
  ready?(): void
  desktopUpdate?: WorkDesktopUpdateHandler
  prepare?(signal: AbortSignal): Promise<void>
  account: WorkAccount
  resources: string
  compileCache?: string
  gatewayEnvironment: () => Record<string, string>
  revokeCredentials: () => void
  current: () => boolean
  deliverableMessage?(message: unknown, current: () => boolean, signal: AbortSignal): Promise<WorkDeliverableReply | undefined>
}

export interface WorkIncarnation {
  id: string
  accountKey: string
  generation: number
  origin: string
  home: string
  pid: number
  exited: Promise<void>
  unexpectedExit?: Promise<boolean>
  /** Once an owner view is opening, recovery must reopen it and pair the replacement. */
  delegateRecoveryToSurface?(): void
  trial?: TrialHandle
  takePairingUrl(): string | undefined
  /** Main-only rotating HMAC token for direct loopback RPC/HTTP auth on Work 0.1.31+. */
  desktopBootstrapToken?(): string | undefined
}

export interface WorkStartOptions {
  continuation: boolean
  resources?: string
  trial?: TrialContext
}

const WORK_REQUIRED_SERVER_SETTINGS = { linkedEnvironmentsEnabled: true } as const

const WORK_THREAD_MCP_ORIGINS = ['https://modeb-ta.atumplatform.com'] as const

export function workPairingOrigin(url: string): string | undefined {
  const match = /^http:\/\/127\.0\.0\.1:([1-9][0-9]{0,4})\/pair#token=[A-Za-z0-9_-]{1,512}$/u.exec(url)

  if (match && Number(match[1]) <= 65535) {
    return `http://127.0.0.1:${match[1]}`
  }
}

export function workProvider(python: string, home: string) {
  return {
    driver: 'acpRegistry',
    displayName: 'Atum',
    enabled: true,
    showInPicker: true,
    config: {
      source: 'local',
      commandPath: python,
      commandArgs: ['-P', '-B', '-X', 'utf8', '-m', 'acp_adapter.managed', '--wait-for-gateway']
    },
    environment: [
      { name: 'HERMES_HOME', value: home, sensitive: false },
      { name: 'HERMES_DISABLE_LAZY_INSTALLS', value: '1', sensitive: false }
    ]
  }
}

export function workRuntimeEnvironment(root: string, resources: string, shellPath = ''): Record<string, string> {
  const macPath = process.platform === 'darwin' ? [join(homedir(), '.local', 'bin'), '/opt/homebrew/bin', '/usr/local/bin'] : []

  return {
    HOME: homedir(),
    TMPDIR: tmpdir(),
    ...(process.env.USER ? { USER: process.env.USER } : {}),
    ...(process.env.LOGNAME ? { LOGNAME: process.env.LOGNAME } : {}),
    ...(process.env.SHELL ? { SHELL: process.env.SHELL } : {}),
    ...Object.fromEntries(['XDG_CONFIG_HOME', 'XDG_CACHE_HOME', 'XDG_DATA_HOME', 'CODEX_HOME', 'CLAUDE_CONFIG_DIR'].flatMap(name => process.env[name] ? [[name, process.env[name]!]] : [])),
    PATH: [...new Set([join(resources, 'work-runtime'), ...shellPath.split(':'), ...macPath, join(homedir(), '.local', 'bin'), join(root, 'server', 'tools', 'kiro-free'), '/usr/bin', '/bin', '/usr/sbin', '/sbin'].filter(Boolean))].join(':'),
    PYTHONPATH: join(resources, 'runtime', 'hermes-agent'),
    LANG: 'en_US.UTF-8',
    NO_PROXY: 'localhost,127.0.0.1,::1',
    NODE_OPTIONS: withHighRttNodeOptions(),
    T3CODE_HOME: join(root, 'server'),
    ATUM_WORK_KIRO_SETUP: '1',
    HERMES_DISABLE_LAZY_INSTALLS: '1',
    T3CODE_TELEMETRY_ENABLED: 'false',
    OTEL_SDK_DISABLED: 'true'
  }
}

/**
 * Isolated environment for a Company Work sidecar (§4.3 P0-6):
 * - NEVER inherits `CODEX_HOME`, `CLAUDE_CONFIG_DIR`, or `XDG_*`.
 * - NEVER contains personal proxy keys, account bearer tokens, or phone door flags.
 */
export function companyWorkRuntimeEnvironment(companyHomeRoot: string, resources: string, shellPath = ''): Record<string, string> {
  const macPath = process.platform === 'darwin' ? [join(homedir(), '.local', 'bin'), '/opt/homebrew/bin', '/usr/local/bin'] : []

  return {
    HOME: homedir(),
    TMPDIR: tmpdir(),
    ...(process.env.USER ? { USER: process.env.USER } : {}),
    ...(process.env.LOGNAME ? { LOGNAME: process.env.LOGNAME } : {}),
    ...(process.env.SHELL ? { SHELL: process.env.SHELL } : {}),
    PATH: [...new Set([join(resources, 'work-runtime'), ...shellPath.split(':'), ...macPath, '/usr/bin', '/bin', '/usr/sbin', '/sbin'].filter(Boolean))].join(':'),
    PYTHONPATH: join(resources, 'runtime', 'hermes-agent'),
    LANG: 'en_US.UTF-8',
    NO_PROXY: 'localhost,127.0.0.1,::1',
    NODE_OPTIONS: withHighRttNodeOptions(),
    T3CODE_HOME: join(companyHomeRoot, 'server'),
    HERMES_DISABLE_LAZY_INSTALLS: '1',
    T3CODE_TELEMETRY_ENABLED: 'false',
    OTEL_SDK_DISABLED: 'true'
  }
}

export interface CompanyWorkLaunchConfigInput {
  companyHomeRoot: string
  resources: string
  companyId: string
  companyProjectId: string
  workProjectId: string
  designationId: string
  designationEpoch: number
  homeId: string
  companyProfile: Record<string, unknown>
  companyProfileDigest: string
  companyProxyBaseUrl: string
  companyProxyKey: string
  companyConnectorUrl: string
  companyConnectorToken: string
  mountDoor: boolean
  shellPath?: string
}

export interface CompanyWorkRuntimeLaunchOptions extends CompanyWorkLaunchConfigInput {
  signal?: AbortSignal
  /** Optional explicit python executable override (defaults to bundled python3.14). */
  pythonPath?: string
  /** Optional explicit supervisor script override (defaults to `<resources>/work-runtime/supervisor.py`). */
  supervisorScript?: string
  /** Optional startup timeout in ms (defaults to 80_000). */
  startupTimeoutMs?: number
  /** Optional fetch override for loopback listener verification. */
  fetch?: typeof fetch
}

export interface CompanyWorkRuntimeHandle {
  id: string
  homeId: string
  homePath: string
  serverHome: string
  origin: string
  pid: number
  mountDoor: boolean
  localToken: string
  pairingUrl: string
  exited: Promise<void>
  unexpectedExit: Promise<boolean>
  stop(): Promise<void>
}

/**
 * Build the verified child start payload for Company Work (§4.3 P0-6):
 * - Single `atum-managed` ACP provider instance pointing ONLY at the dedicated company proxy.
 * - `planProviderDefaults` is strictly empty (`{}`).
 * - Carries the mandatory company profile and designation metadata.
 * - Never includes account bearer, personal proxy token, or `ATUM_WORK_PHONE_DOOR`.
 */
export function buildCompanyWorkStartConfig(input: CompanyWorkLaunchConfigInput): Record<string, unknown> {
  const home = join(input.companyHomeRoot, 'server')
  const cwd = join(input.companyHomeRoot, 'workspace')
  const profile = join(input.companyHomeRoot, 'company-agent')
  const python = join(input.resources, 'runtime', 'python', 'bin', 'python3.14')
  const environment = companyWorkRuntimeEnvironment(input.companyHomeRoot, input.resources, input.shellPath ?? '')
  const managedModel = { instanceId: ATUM_WORK_PROVIDER, model: ATUM_WORK_MODEL }
  const provider = workProvider(python, profile)
  const gateway = {
    ...environment,
    ATUM_MANAGED_MODEL_BASE_URL: input.companyProxyBaseUrl,
    ATUM_MANAGED_MODEL_PROXY_TOKEN: input.companyProxyKey,
    ATUM_MANAGED_MODEL_DEFAULT: ATUM_WORK_DEFAULT_ALIAS,
    HERMES_HOME: profile,
    HERMES_DISABLE_LAZY_INSTALLS: '1'
  }

  return {
    lock: join(input.companyHomeRoot, 'sidecar.lock'),
    profileSource: join(input.resources, 'runtime', 'hermes-agent', 'acp_adapter', 'profiles'),
    settingsPath: join(home, 'userdata', 'settings.json'),
    settings: {
      ...WORK_REQUIRED_SERVER_SETTINGS,
      defaultModelSelection: managedModel,
      textGenerationModelSelection: managedModel,
      providerInstances: { [ATUM_WORK_PROVIDER]: provider }
    },
    planProviderDefaults: {},
    companyMode: {
      enabled: true,
      company: input.companyId,
      companyProject: input.companyProjectId,
      designationId: input.designationId,
      designationEpoch: input.designationEpoch,
      homeId: input.homeId,
      mountDoor: input.mountDoor,
      profile: input.companyProfile,
      profileDigest: input.companyProfileDigest
    },
    managedModelAlias: ATUM_WORK_DEFAULT_ALIAS,
    managedProvider: ATUM_WORK_PROVIDER,
    gateway,
    ...(input.companyConnectorToken ? { connectorToken: input.companyConnectorToken } : {}),
    executable: join(input.resources, 'work-runtime', 't3'),
    environment: {
      ...environment,
      ATUM_COMPANY_MODE: '1',
      ATUM_COMPANY_ID: input.companyId,
      ATUM_COMPANY_DESIGNATION_ID: input.designationId,
      ATUM_COMPANY_DESIGNATION_EPOCH: String(input.designationEpoch),
      ATUM_COMPANY_HOME_ID: input.homeId,
      ATUM_COMPANY_WORK_PROJECT_ID: input.workProjectId,
      ATUM_COMPANY_WORKSPACE_ROOT: cwd,
      ATUM_COMPANY_PROFILE_JSON: JSON.stringify(input.companyProfile),
      ATUM_COMPANY_PROFILE_DIGEST: input.companyProfileDigest,
      ATUM_COMPANY_LAUNCH_COMMAND_PATH: provider.config.commandPath,
      ATUM_COMPANY_LAUNCH_COMMAND_ARGS_JSON: JSON.stringify(provider.config.commandArgs),
      ATUM_COMPANY_LAUNCH_ENV_JSON: JSON.stringify(gateway),
      ATUM_COMPANY_WORK_DOOR: input.mountDoor ? '1' : '0',
      ...(input.companyConnectorToken ? { ATUM_COMPANY_CONNECTOR_TOKEN: input.companyConnectorToken } : {}),
      ...(input.mountDoor && input.companyConnectorUrl ? { ATUM_COMPANY_CONNECTOR_URL: input.companyConnectorUrl } : {})
    },
    cwd
  }
}

/**
 * Launch and verify an isolated Company Work sidecar child process via `supervisor.py` (§4.3 P0-6).
 *
 * - Never inherits `CODEX_HOME`, `CLAUDE_CONFIG_DIR`, `XDG_*`, or personal proxy/account credentials.
 * - Verifies spawned PID + loopback origin via `<companyHomeRoot>/server/userdata/server-runtime.json`.
 * - Tracks unexpected exit (`unexpectedExit`) separately from intentional `stop()`.
 */
export async function startCompanyWorkRuntime(
  input: CompanyWorkRuntimeLaunchOptions
): Promise<CompanyWorkRuntimeHandle> {
  const controller = new AbortController()
  const signal = input.signal ? AbortSignal.any([input.signal, controller.signal]) : controller.signal
  const home = join(input.companyHomeRoot, 'server')
  const cwd = join(input.companyHomeRoot, 'workspace')
  const profile = join(input.companyHomeRoot, 'company-agent')

  await Promise.all([join(home, 'userdata'), cwd, profile].map(directory =>
    mkdir(directory, { recursive: true, mode: 0o700 })
  ))

  const shellPath = input.shellPath ?? await loginShellPath(process.env, signal).catch(() => '')
  signal.throwIfAborted()

  const spec = buildCompanyWorkStartConfig({ ...input, shellPath })
  const environment = companyWorkRuntimeEnvironment(input.companyHomeRoot, input.resources, shellPath)
  const python = input.pythonPath ?? join(input.resources, 'runtime', 'python', 'bin', 'python3.14')
  const supervisorScript = input.supervisorScript ?? join(input.resources, 'work-runtime', 'supervisor.py')

  const child = spawn(python, ['-P', '-B', '-X', 'utf8', supervisorScript], {
    env: environment,
    cwd,
    detached: true,
    stdio: ['pipe', 'pipe', 'ignore']
  }) as Supervisor

  let stopping = false
  const exited = new Promise<void>(resolve => {
    child.once('error', () => resolve())
    child.once('close', () => resolve())
  })
  trackWorkHome(home, exited)
  const unexpectedExit = exited.then(() => !stopping && !controller.signal.aborted && !input.signal?.aborted)

  const stop = (): Promise<void> => {
    stopping = true
    controller.abort()
    try {
      child.stdin.end()
    } catch {
      // Ignore already-closed stdin.
    }

    return exited
  }

  child.stdin.on('error', () => undefined)
  signal.addEventListener('abort', stop, { once: true })
  child.stdin.write(`${JSON.stringify(spec)}\n`)
  void exited.then(() => signal.removeEventListener('abort', stop))

  const startup = readStartup(child, exited, signal, undefined, input.startupTimeoutMs)

  try {
    const initialPid = await startup.pid
    const paired = await startup.pairing
    startup.close()
    const currentPid = startup.currentPid() || initialPid
    const verifiedOrigin = await verifyListener(home, currentPid, paired.origin, signal, input.fetch)

    if (signal.aborted || stopping) {
      await stop()
      throw new Error('company_work_start_aborted')
    }

    return {
      id: randomUUID(),
      homeId: input.homeId,
      homePath: input.companyHomeRoot,
      serverHome: home,
      origin: verifiedOrigin,
      pid: currentPid,
      mountDoor: input.mountDoor,
      localToken: input.companyConnectorToken,
      pairingUrl: paired.url,
      exited,
      unexpectedExit,
      stop
    }
  } catch (error) {
    startup.close()
    await stop()
    throw error
  }
}

export function workAuthoringEnvironment(resources: string): Record<string, string> {
  const python = join(resources, 'runtime', 'python', 'bin', 'python3.14')
  const authoring = join(resources, 'runtime', 'work-authoring')
  const validatePptx = join(authoring, 'validate-pptx.py')
  const validateXlsx = join(authoring, 'validate-xlsx.py')

  return {
    ...(existsSync(python) ? { ATUM_WORK_PYTHON: python } : {}),
    ...(existsSync(validatePptx) ? { ATUM_WORK_VALIDATE_PPTX: validatePptx } : {}),
    ...(existsSync(validateXlsx) ? { ATUM_WORK_VALIDATE_XLSX: validateXlsx } : {})
  }
}

export function workThreadMcpEnvironment(origins: readonly string[]): Record<string, string> {
  const allowed = origins.filter(origin => {
    const url = URL.parse(origin)

    return url?.protocol === 'https:' && url.origin === origin && !url.port &&
      /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+atumplatform\.com$/u.test(url.hostname)
  })

  return allowed.length ? { T3CODE_THREAD_MCP_ORIGIN: allowed.join(',') } : {}
}

type Supervisor = ChildProcessByStdio<Writable, Readable, null>

async function startProcess(options: WorkProcessOptions, { continuation, trial }: WorkStartOptions, shellPath: string, signal: AbortSignal) {
  const { account, resources } = options
  const root = join(account.root, 'work')
  const home = join(root, 'server')
  const cwd = join(root, 'workspace')
  const source = join(resources, 'runtime', 'hermes-agent')
  const python = join(resources, 'runtime', 'python', 'bin', 'python3.14')
  const profileSource = join(source, 'acp_adapter', 'profiles')

  const profile = join(root, 'owner')
  await Promise.all([join(home, 'userdata'), cwd, profile].map(directory =>
    mkdir(directory, { recursive: true, mode: 0o700 })
  ))
  const preferredPort = readWorkPort(workSessionPaths(account).port)?.preferred

  const environment = workRuntimeEnvironment(root, resources, shellPath)
  const managedModel = { instanceId: ATUM_WORK_PROVIDER, model: ATUM_WORK_MODEL }

  if (signal.aborted || !options.current()) {
    throw new Error('work_account_changed')
  }

  const credentials = options.gatewayEnvironment()
  const secret = options.desktopUpdate ? randomBytes(32).toString('base64url') : undefined
  const desktop = secret ? {
    mode: 'desktop', noBrowser: true, host: '127.0.0.1', t3Home: home, shellEnvironmentPrepared: true,
    tailscaleServeEnabled: false, tailscaleServePort: 443,
    desktopBootstrapSecret: secret, desktopBootstrapToken: desktopToken(secret),
    desktopTelemetryFd: 4, desktopTelemetryControlFd: 5, desktopAppUpdate: false
  } : undefined
  // Keep Node IPC in slot 3 so the desktop control pipes remain on fds 4 and 5.
  const nodeIpc = trial || options.deliverableMessage ? 'ipc' : 'ignore'
  const authoring = workAuthoringEnvironment(resources)
  const designSkill = join(resources, 'runtime', 'work-authoring', 'work-design', 'SKILL.md')

  const child = spawn(python, ['-P', '-B', '-X', 'utf8', join(resources, 'work-runtime', 'supervisor.py')], {
    env: environment,
    cwd,
    detached: true,
    stdio: desktop ? ['pipe', 'pipe', 'ignore', nodeIpc, 'pipe', 'pipe']
      : nodeIpc === 'ipc' ? ['pipe', 'pipe', 'ignore', 'ipc'] : ['pipe', 'pipe', 'ignore']
  }) as Supervisor

  const exited = new Promise<void>(resolve => {
    child.once('error', () => resolve())
    child.once('close', () => resolve())
  })

  trackWorkHome(home, exited)
  const stop = () => {
    child.stdin.end()

    return exited
  }

  child.stdin.on('error', () => undefined)
  signal.addEventListener('abort', stop, { once: true })
  child.stdin.write(JSON.stringify({
    lock: join(root, 'sidecar.lock'),
    settingsPath: join(home, 'userdata', 'settings.json'),
    settings: {
      ...WORK_REQUIRED_SERVER_SETTINGS,
      defaultModelSelection: managedModel,
      // ACP has no text-generation runner. Keep the selection on Atum so
      // titles keep their local fallback instead of invoking a subscription.
      textGenerationModelSelection: managedModel,
      providerInstances: { [ATUM_WORK_PROVIDER]: workProvider(python, profile) }
    },
    planProviderDefaults: { ...PLAN_PROVIDER_DEFAULTS, ...LOCAL_PLAN_PROVIDER_DEFAULTS, opencode: { driver: 'opencode', enabled: true } },
    trial,
    continuation,
    desktop,
    ...(preferredPort ? { preferredPort } : {}),
    profileSource,
    managedModelAlias: ATUM_WORK_DEFAULT_ALIAS,
    managedProvider: ATUM_WORK_PROVIDER,
    gateway: {
      ...environment,
      ...authoring,
      ...Object.fromEntries(Object.entries(credentials).filter(([key]) => !key.startsWith('ATUM_WORK_'))),
      ATUM_MANAGED_MODEL_DEFAULT: ATUM_WORK_DEFAULT_ALIAS,
      HERMES_HOME: profile,
      HERMES_DISABLE_LAZY_INSTALLS: '1'
    },
    connectorToken: credentials.ATUM_WORK_CONNECTOR_TOKEN,
    executable: join(resources, 'work-runtime', 't3'),
    environment: {
      ...environment,
      ...authoring,
      ...workCompileCacheEnvironment(options.compileCache),
      ...workThreadMcpEnvironment(WORK_THREAD_MCP_ORIGINS),
      ...(options.deliverableMessage ? {
        ATUM_WORK_MEMO_PYTHON: python,
        ATUM_WORK_MEMO_SCRIPT: join(resources, 'runtime', 'work-authoring', 'memo.py'),
        ...(existsSync(designSkill) ? { ATUM_WORK_DESIGN_SKILL: designSkill } : {})
      } : {}),
      ...(credentials.ATUM_WORK_CONNECTOR_URL
        ? { ATUM_WORK_CONNECTOR_URL: credentials.ATUM_WORK_CONNECTOR_URL }
        : {}),
      ...(credentials.ATUM_WORK_FORWARD_GRANTS_FILE
        ? { ATUM_WORK_FORWARD_GRANTS_FILE: credentials.ATUM_WORK_FORWARD_GRANTS_FILE }
        : {}),
      ...(credentials.ATUM_WORK_MAC_ID
        ? { ATUM_WORK_MAC_ID: credentials.ATUM_WORK_MAC_ID }
        : {}),
      ...(credentials.ATUM_WORK_POLICY_OWNER
        ? { ATUM_WORK_POLICY_OWNER: credentials.ATUM_WORK_POLICY_OWNER }
        : {}),
      ...(credentials.ATUM_WORK_CONNECTOR_URL && credentials.ATUM_WORK_CONNECTOR_TOKEN
        ? { ATUM_WORK_DESKTOP_PEER_ENABLED: '1' }
        : {}),
      ...(credentials.ATUM_WORK_PHONE_DOOR === '1'
        ? { ATUM_WORK_PHONE_DOOR: '1' }
        : {})

    },
    cwd
  }) + '\n')
  void exited.then(() => signal.removeEventListener('abort', stop))

  return { child, stop, exited, home, secret }
}

export function desktopBootstrapTokenFor(secret: string, nowMs: number = Date.now()): string {
  const window = Math.floor(nowMs / (12 * 60 * 60 * 1000))

  return createHmac('sha256', secret).update(`t3-desktop-bootstrap:${window}`).digest('hex')
}

function desktopToken(secret: string): string {
  return desktopBootstrapTokenFor(secret)
}

function startupEvent<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: Error) => void

  const promise = new Promise<T>((accept, fail) => {
    resolve = accept
    reject = fail
  })

  void promise.catch(() => undefined)

  return { promise, resolve, reject }
}

function readStartup(
  child: Supervisor,
  exited: Promise<void>,
  signal: AbortSignal,
  onRespawn?: (pid: number) => void,
  timeoutMs = 80_000
) {
  const lines = createInterface({ input: child.stdout })
  const pid = startupEvent<number>()
  const pairing = startupEvent<{ origin: string; url: string }>()
  let spawned = false
  let latestPid = 0

  const cleanup = () => {
    clearTimeout(timer)
    signal.removeEventListener('abort', fail)
    lines.close()
    child.stdout.resume()
  }

  const fail = () => {
    const error = new Error('work_start_failed')
    pid.reject(error)
    pairing.reject(error)
    cleanup()
  }

  const timer = setTimeout(fail, timeoutMs)
  signal.addEventListener('abort', fail, { once: true })
  void exited.then(fail)

  lines.on('line', line => {
    try {
      const event = JSON.parse(line)

      if (event.kind === 'spawned' && Number.isSafeInteger(event.pid) && event.pid > 0) {
        const respawning = spawned && event.retry === true
        spawned = true
        latestPid = event.pid
        pid.resolve(event.pid)

        if (respawning) {
          onRespawn?.(event.pid)
        }
      } else if (event.kind === 'pairing') {
        const origin = typeof event.url === 'string' ? workPairingOrigin(event.url) : undefined

        if (!origin || !spawned) {
          fail()
        } else {
          pairing.resolve({ origin, url: event.url })
          cleanup()
        }
      }
    } catch {
      fail()
    }
  })

  return { pid: pid.promise, pairing: pairing.promise, currentPid: () => latestPid, close: cleanup }
}

function nativeTrial(
  child: Supervisor,
  updateId: string,
  exited: Promise<void>,
  stillOwned: () => boolean,
  activate: () => Promise<void>
): TrialHandle {
  const prepared = startupEvent<void>()

  const receive = (message: unknown) => {
    if (message && typeof message === 'object' && 'type' in message && message.type === 'prepared' &&
      'updateId' in message && message.updateId === updateId) {
      prepared.resolve()
      child.off('message', receive)
    }
  }

  child.on('message', receive)
  void exited.then(() => {
    child.off('message', receive)
    prepared.reject(new Error('work_trial_exited'))
  })

  let committing: Promise<void> | undefined

  return {
    prepared: prepared.promise,
    commit: () => committing ??= prepared.promise.then(async () => {
      if (!stillOwned()) {
        throw new Error('work_identity_changed')
      }

      await new Promise<void>((resolve, reject) => {
        child.send({ type: 'committed', updateId }, error => {
          if (error) {
            reject(new Error('work_trial_commit_failed'))
          } else {
            resolve()
          }
        })
      })
      // Native startup only creates the grant and publishes runtime state
      // after accepting the commit. Both are needed before exposing the view.
      await activate()
    })
  }
}

async function verifyListener(
  home: string,
  pid: number,
  expected: string | undefined,
  signal: AbortSignal,
  request: typeof fetch = fetch
): Promise<string> {
  for (let attempt = 0; attempt < 30; attempt++) {
    signal.throwIfAborted()

    const runtime = await readFile(join(home, 'userdata', 'server-runtime.json'), 'utf8')
      .then(value => JSON.parse(value), () => undefined)

    const origin = typeof runtime?.origin === 'string' && workPairingOrigin(`${runtime.origin}/pair#token=probe`)
    if (origin && runtime.pid === pid && (!expected || expected === origin)) {
      const listener = await request(origin, { redirect: 'error', signal: AbortSignal.any([signal, AbortSignal.timeout(600)]) })
        .catch(() => undefined)

      if (listener?.ok) {
        await listener.body?.cancel()

        return origin
      }
    }

    await delay(100, undefined, { signal })
  }

  throw new Error('work_listener_unavailable')
}

/** Node PTY gives its live local shell a controlling terminal. A detached process
 * without a controlling terminal can reconnect through its own persistence. */
export async function workHasAttachedTerminal(serverPid: number): Promise<boolean> {
  const { stdout } = await promisify(execFile)('/bin/ps', ['-axo', 'pid=,ppid=,tty='], { timeout: 2_000 })
  const rows = stdout.trim().split('\n').map(row => row.trim().split(/\s+/u))
  const descendants = new Set([serverPid])
  for (let prior = 0; descendants.size !== prior;) {
    prior = descendants.size
    for (const [pid, parent] of rows) {
      if (descendants.has(Number(parent))) {descendants.add(Number(pid))}
    }
  }

  return rows.some(([pid, , terminal]) => Number(pid) !== serverPid && descendants.has(Number(pid)) &&
    typeof terminal === 'string' && !/^\?+$/u.test(terminal) && terminal !== '-')
}

export class WorkSidecar {
  private controller?: AbortController
  private starting?: Promise<WorkIncarnation>
  private live?: WorkIncarnation
  private desired?: WorkStartOptions
  private retryTimer?: ReturnType<typeof setTimeout>
  private failures = 0
  private readyAt = 0

  constructor(private readonly options: WorkProcessOptions) {}

  current(): WorkIncarnation | undefined {
    return this.options.current() ? this.live : undefined
  }

  pendingStart(): boolean {
    return Boolean(this.starting && !this.live)
  }

  start(input: WorkStartOptions): Promise<WorkIncarnation> {
    if (!this.options.current()) {
      return Promise.reject(new Error('work_unavailable'))
    }

    if (this.starting) {
      return this.starting
    }

    clearTimeout(this.retryTimer)
    this.retryTimer = undefined
    const controller = new AbortController()
    this.controller = controller
    this.starting = this.launch(input, controller)

    return this.starting
  }

  async stop(): Promise<void> {
    this.desired = undefined
    clearTimeout(this.retryTimer)
    this.retryTimer = undefined
    const starting = this.starting
    this.live = undefined
    this.controller?.abort()
    await starting?.catch(() => undefined)
    await this.teardown
  }

  private teardown?: Promise<void>

  private async launch(input: WorkStartOptions, controller: AbortController): Promise<WorkIncarnation> {
    const signal = controller.signal
    const startedAt = Date.now()
    let prepare: Promise<void> | undefined
    let shell: Promise<string> | undefined

    try {
      prepare = this.options.prepare?.(signal)
      const shellStarted = Date.now()
      shell = loginShellPath(process.env, signal).then(path => {
        this.options.log?.('shell', Date.now() - shellStarted)

        return path
      })
      const [shellPath] = await Promise.all([shell, prepare])
      signal.throwIfAborted()
      const { child, exited, home, stop, secret } = await startProcess(this.options, input, shellPath, signal)
      this.teardown = exited
      // A committed trial recovers as an ordinary run, never replays a trial.
      const recovery: WorkStartOptions = { continuation: false, resources: input.resources }
      let origin: string | undefined
      let grant: (() => string) | undefined
      const pipes: readonly (Readable | Writable | null | undefined)[] = child.stdio
      const control = secret && this.options.desktopUpdate ? bindWorkDesktopControl({
        reports: pipes[4] as Duplex,
        controls: pipes[5] as Duplex,
        signal,
        exited,
        handler: this.options.desktopUpdate,
        current: () => this.current() === incarnation
      }) : undefined
      const startup = readStartup(child, exited, signal, () => {
        control?.resendHello()
      })

      const activate = async () => {
        const paired = control ? await control.ready.then(() => undefined) : await startup.pairing
        startup.close()
        const verifiedOrigin = await verifyListener(home, incarnation.pid, paired?.origin, signal)

        if (signal.aborted || !this.options.current()) {
          await stop()
          throw new Error('work_identity_changed')
        }

        const verifiedPort = portFromLoopbackOrigin(verifiedOrigin)
        if (verifiedPort) {
          try {
            recordWorkPort(workSessionPaths(this.options.account).port, verifiedPort)
          } catch {
            // Port persistence is best-effort; never block a verified launch.
          }
        }

        origin = verifiedOrigin
        grant = secret ? () => `${verifiedOrigin}/pair#token=${desktopToken(secret)}` : () => paired!.url
        this.options.log?.('ready', Date.now() - startedAt)
        this.live = incarnation
        this.readyAt = Date.now()
        this.desired = recovery
        this.options.ready?.()
      }

      const trial = input.trial ? nativeTrial(child, input.trial.update.id, exited, () => !signal.aborted && this.options.current(), activate) : undefined
      const initialPid = await startup.pid

      const incarnation: WorkIncarnation = {
        id: randomUUID(),
        accountKey: this.options.account.key,
        generation: this.options.account.generation,
        get origin() {
          if (!origin) {
            throw new Error('work_trial_not_committed')
          }

          return origin
        },
        home,
        get pid() {
          return startup.currentPid() || initialPid
        },
        exited,
        unexpectedExit: exited.then(() => !signal.aborted && this.options.current()),
        delegateRecoveryToSurface: () => {
          if (this.desired !== recovery) {return}

          this.desired = undefined
          clearTimeout(this.retryTimer)
          this.retryTimer = undefined
        },
        trial,
        takePairingUrl: () => {
          const url = this.current() === incarnation ? grant?.() : undefined
          grant = undefined

          return url
        },
        ...(secret ? { desktopBootstrapToken: () => (this.current() === incarnation ? desktopToken(secret) : undefined) } : {})
      }

      const deliverableMessage = this.options.deliverableMessage

      if (deliverableMessage) {
        const lifetime = new AbortController()
        const current = () => !lifetime.signal.aborted && child.connected && this.live === incarnation && this.options.current()
        const receive = (message: unknown) => {
          if (!current()) {return}

          void deliverableMessage(message, current, lifetime.signal).then(reply => {
            if (reply && current()) {child.send(reply, () => {})}
          }).catch(() => undefined)
        }
        const close = () => {
          lifetime.abort()
          child.off('message', receive)
          signal.removeEventListener('abort', close)
        }

        signal.addEventListener('abort', close, { once: true })
        child.on('message', receive)
        void exited.then(close)
      }

      if (!trial) {
        await activate()
      }

      void exited.then(() => {
        grant = undefined
        const recover = !signal.aborted && this.options.current()

        if (Date.now() - this.readyAt >= 60_000) {this.failures = 0}
        this.clearRun()

        if (recover) {this.scheduleRecovery()}
      })

      return incarnation
    } catch (error) {
      controller.abort()
      await Promise.allSettled([prepare, shell, this.teardown])
      this.clearRun()
      this.scheduleRecovery()
      throw error
    }
  }

  private scheduleRecovery() {
    if (!this.desired || !this.options.current() || this.retryTimer) {return}
    const wait = Math.min(30_000, 1_000 * 2 ** Math.min(this.failures++, 5))
    this.retryTimer = setTimeout(() => {
      this.retryTimer = undefined

      if (this.desired && this.options.current()) {
        void this.start(this.desired).catch(() => undefined)
      }
    }, wait)
    this.retryTimer.unref()
  }

  private clearRun() {
    this.options.revokeCredentials()
    this.live = undefined
    this.starting = undefined
    this.controller = undefined
    this.teardown = undefined
  }
}
