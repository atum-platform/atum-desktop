import { execFile, spawn } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { access } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import { load } from 'js-yaml'

import { JsonRpcGatewayClient } from '../../../shared/src/json-rpc-gateway'
import { buildHermesWebSocketUrl } from '../../../shared/src/websocket-url'
import { serveBackendArgs } from '../backend-command'
import { buildDesktopBackendPath } from '../backend-env'
import { waitForDashboardPort } from '../backend-ready'
import { ownedBackgroundChildren } from '../owned-background-children'

import { restoredAuxPython } from './aux-python'
import { createHermesPagesTransport } from './hermes-pages-transport'
import { MATRIX_HERMES_ENDPOINT } from './hermes-setup'
import { matrixHermesStarts } from './hermes-start-limiter'
import { ensureMatrixWorkspace, matrixWorkspaceChoice } from './workspace-layout'

/** Native/operator configuration, never accepted from a renderer or room. */
export interface MatrixHermesRuntimeConfig {
  python: string
  source: string
  profiles: string
  workspaceHome?: string
  knownDriveRoots?: () => readonly string[]
  beforeOpen?: () => Promise<void>
  bundled?: { browserBin: string; nodeBin: string; chromium: string; toolBins?: string[]; sharedAuthDir?: string }
  macName?: () => string
  onExit?: (exit: { code: number | null; signal: NodeJS.Signals | null; intentional: boolean }) => void
  subscriptionEnv?: () => NodeJS.ProcessEnv
}

export const MATRIX_MAC_NAME_FALLBACK = 'this Mac'
export const MATRIX_ATUM_FOLDER = 'Atum'

const MATRIX_MAC_NAME_MAX = 48
const MAC_NAME_KEPT = /[\p{L}\p{M}\p{N}'\u2019\-_.,()&+]/u
const MAC_NAME_SPACE = /[\p{Z}\t\r\n]/u
const MAC_NAME_WORD = /[\p{L}\p{N}]/u

export function matrixHermesMacName(raw: unknown): string {
  if (typeof raw !== 'string') { return MATRIX_MAC_NAME_FALLBACK }

  const kept = Array.from(raw.normalize('NFC'))
    .map(char => (MAC_NAME_KEPT.test(char) ? char : MAC_NAME_SPACE.test(char) ? ' ' : ''))
    .join('')

  const label = Array.from(kept.split(/\s+/u).filter(Boolean).join(' ')).slice(0, MATRIX_MAC_NAME_MAX).join('').trim()

  return MAC_NAME_WORD.test(label) && label.toLowerCase() !== MATRIX_MAC_NAME_FALLBACK.toLowerCase()
    ? label
    : MATRIX_MAC_NAME_FALLBACK
}

function readMacName(config: MatrixHermesRuntimeConfig): string {
  try { return matrixHermesMacName(config.macName?.()) } catch { return MATRIX_MAC_NAME_FALLBACK }
}

export function readMatrixHermesRuntime(file: string): MatrixHermesRuntimeConfig {
  const value = JSON.parse(readFileSync(file, 'utf8')) as MatrixHermesRuntimeConfig

  if (
    !value ||
    [value.python, value.source, value.profiles].some(item => typeof item !== 'string' || !path.isAbsolute(item))
  ) {
    throw new Error('matrix_runtime_configuration_invalid')
  }

  return { python: value.python, source: value.source, profiles: value.profiles }
}

const sha256Json = (parts: unknown) => createHash('sha256').update(JSON.stringify(parts)).digest('hex')

export function matrixHermesHome(
  config: Pick<MatrixHermesRuntimeConfig, 'profiles'>,
  owner: string,
  executorId: string
): string {
  return path.join(config.profiles, sha256Json([owner, executorId]))
}

export interface MatrixHermesCodexScope {
  authDir: string
  codexHome: string
}

export function matrixAccountCodexScope(
  config: Pick<MatrixHermesRuntimeConfig, 'profiles'>,
  owner: string
): MatrixHermesCodexScope {
  const root = path.join(config.profiles, 'accounts', sha256Json(['codex', owner]))

  return { authDir: path.join(root, 'codex-auth'), codexHome: path.join(root, 'codex-home') }
}

function homeCodexScope(home: string): MatrixHermesCodexScope {
  return {
    authDir: path.join(home, 'desktop-runtime', 'codex-auth'),
    codexHome: path.join(home, 'desktop-runtime', 'codex-home')
  }
}

export function matrixCodexSignInFile(
  config: Pick<MatrixHermesRuntimeConfig, 'profiles' | 'bundled'>,
  owner: string,
  sharedCodex: boolean,
  env: NodeJS.ProcessEnv = process.env,
  homeDir: string = os.homedir()
): string {
  if (!sharedCodex) {
    return path.join(matrixAccountCodexScope(config, owner).authDir, 'codex_auth.json')
  }

  const shared =
    config.bundled?.sharedAuthDir?.trim() ||
    env.HERMES_CODEX_SHARED_AUTH_DIR?.trim() ||
    env.HERMES_SHARED_AUTH_DIR?.trim() ||
    path.join(homeDir, '.hermes', 'shared')

  return path.join(shared, 'codex_auth.json')
}

export function forgetMatrixAccountCodex(config: Pick<MatrixHermesRuntimeConfig, 'profiles'>, owner: string): void {
  rmSync(path.dirname(matrixAccountCodexScope(config, owner).authDir), { recursive: true, force: true })
}

export function forgetMatrixAccountCodexSignIn(
  config: Pick<MatrixHermesRuntimeConfig, 'profiles'>,
  owner: string
): void {
  rmSync(path.join(matrixAccountCodexScope(config, owner).authDir, 'codex_auth.json'), { force: true })
}

/** Private app variables and launch-pinned safeguards held back from inherited environment. */
const WITHHELD_ENV =
  /^(ATUM_FILESYSTEM_|ATUM_MANAGED_MODEL_|ATUM_GOOGLE_|ATUM_SOURCE_POLICY_FILE$|ATUM_WORKSPACE_ROOT_MARKER$|ATUM_PORTABILITY_TICKETS_ROOT_MARKER$|HERMES_HOME$|HERMES_DASHBOARD_SESSION_TOKEN$|HERMES_DESKTOP_READY_FILE$|HERMES_TUI_TOOLSETS$|HERMES_TUI_TOOL_PROGRESS$|PYTHONHOME$|MATRIX_HOME_ROOM$|HERMES_DESKTOP_CRON$|HERMES_DESKTOP_CRON_HOLD$|HERMES_CODEX_SHARED_AUTH_DIR$|HERMES_SHARED_AUTH_DIR$|HERMES_DISABLE_LAZY_INSTALLS$)/

export function matrixGoogleHermesEnvironment(input: {
  fence?: string
  latched?: boolean
  tools?: { url: string; key: string }
  unfencedTools?: { url: string; key: string }
}): NodeJS.ProcessEnv {
  const tools = input.fence ? input.tools : input.unfencedTools

  return {
    ...(input.fence ? { ATUM_GOOGLE_FENCE_ROUTE: input.fence } : {}),
    ...(input.fence && input.latched ? { ATUM_GOOGLE_LATCHED: '1' } : {}),
    ...(tools ? { ATUM_GOOGLE_TOOLS_URL: tools.url, ATUM_GOOGLE_TOOLS_TOKEN: tools.key } : {})
  }
}

function awaitAbortable<T>(pending: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const finish = () => signal.removeEventListener('abort', abort)
    const abort = () => {
      finish()
      reject(signal.reason ?? new Error('matrix_hermes_runtime_stopped'))
    }

    signal.addEventListener('abort', abort, { once: true })
    void pending.then(
      value => { finish(); resolve(value) },
      error => { finish(); reject(error) }
    )

    if (signal.aborted) { abort() }
  })
}

/** Shared isolated Hermes Python helper (`-s -P -B -c`) for offline config/auth lifecycle calls. */
function runHermesPython(
  config: MatrixHermesRuntimeConfig,
  code: string,
  args: string[],
  options: { env: NodeJS.ProcessEnv; timeout: number; signal?: AbortSignal; errorCode: string }
): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = execFile(
      config.python,
      ['-s', '-P', '-B', '-c', code, ...args],
      { cwd: config.source, env: options.env, timeout: options.timeout, maxBuffer: 1_048_576, signal: options.signal },
      (error, stdout) => (error ? reject(new Error(options.errorCode)) : resolve(typeof stdout === 'string' ? stdout : ''))
    )
    child?.stdout?.resume()
    child?.stderr?.resume()
  })
}

// Keep the synchronous start path for prepared homes. Hermes reads the timeout only
// from config, and a profile .env can override the launch-time lazy-install opt-out.
function launchSettings(config: MatrixHermesRuntimeConfig, home: string) {
  try {
    const raw = readFileSync(path.join(home, 'config.yaml'), 'utf8')
    const value = load(raw) as { plugins?: { load_timeout_seconds?: unknown }; security?: { allow_lazy_installs?: unknown } } | undefined

    return {
      ready: value?.plugins?.load_timeout_seconds === 120 && value.security?.allow_lazy_installs === false,
      auxPython: restoredAuxPython(raw, config.python, existsSync)
    }
  } catch { return { ready: false, auxPython: null } }
}

const auxDependencyWarnings = new Set<string>()

const PATCH_CONFIG_SCRIPT = [
  'import sys',
  'from hermes_cli.config_backend_selection import selected_backend_name',
  'from hermes_cli.config_store import ConfigStore',
  'from hermes_cli.managed_scope import managed_config_keys',
  'if selected_backend_name() != "file": sys.exit(0)',
  'updates = {"plugins.load_timeout_seconds": 120, "security.allow_lazy_installs": False}',
  'if sys.argv[2] == "1": updates["agent.atum_instructions"] = True',
  'if len(sys.argv) > 3: updates["mcp_servers.atum-aux.command"] = sys.argv[3]',
  'locked = managed_config_keys()',
  'ConfigStore.for_path(sys.argv[1]).patch_keys(set_keys={k: v for k, v in updates.items() if k not in locked})',
  'if len(sys.argv) > 3:',
  '    try: import mcp',
  '    except Exception: print("atum_aux_dependencies_unavailable")'
].join('\n')

export async function ensureMatrixAtumInstructions(
  config: MatrixHermesRuntimeConfig,
  home: string,
  signal: AbortSignal,
  atumInstructions = true,
  auxPython = launchSettings(config, home).auxPython,
  env = matrixHermesEnvironment(config, home, matrixHermesWorkspace())
): Promise<void> {
  const stdout = await runHermesPython(
    config,
    PATCH_CONFIG_SCRIPT,
    [path.join(home, 'config.yaml'), atumInstructions ? '1' : '0', ...(auxPython ? [auxPython] : [])],
    { env, timeout: 30_000, signal, errorCode: 'matrix_atum_instructions_unavailable' }
  )

  if (auxPython && stdout.includes('atum_aux_dependencies_unavailable') && !auxDependencyWarnings.has(config.python)) {
    auxDependencyWarnings.add(config.python)
    console.warn('[Matrix] optional atum-aux dependencies unavailable in the current Python runtime')
  }
}

export function matrixHermesJobsEnvironment(input: {
  homeRoom?: string
  runJobs?: boolean
  cronHold?: string
}): NodeJS.ProcessEnv {
  return {
    HERMES_DESKTOP_CRON: input.runJobs === true ? '1' : '0',
    ...(input.cronHold && path.isAbsolute(input.cronHold) ? { HERMES_DESKTOP_CRON_HOLD: input.cronHold } : {}),
    ...(input.homeRoom && /^!.+/.test(input.homeRoom) ? { MATRIX_HOME_ROOM: input.homeRoom } : {})
  }
}

export function matrixHermesEnvironment(
  config: MatrixHermesRuntimeConfig,
  home: string,
  workspace: string,
  inherited: NodeJS.ProcessEnv = process.env,
  codex: MatrixHermesCodexScope | null = homeCodexScope(home)
): NodeJS.ProcessEnv {
  const bundled = config.bundled
  const own = Object.fromEntries(
    Object.entries(inherited).filter(
      ([key]) => !WITHHELD_ENV.test(key) && !(bundled && key.startsWith('AGENT_BROWSER_'))
    )
  )

  const desktopPath = buildDesktopBackendPath({
    hermesHome: home,
    venvRoot: path.dirname(path.dirname(config.python)),
    currentPath: inherited.PATH ?? '',
    platform: process.platform
  })

  const npmGlobal = bundled ? path.join(home, 'desktop-runtime', 'npm-global') : undefined

  return {
    ...own,
    PATH: [
      bundled?.browserBin,
      bundled?.nodeBin,
      ...(bundled?.toolBins ?? []),
      npmGlobal && path.join(npmGlobal, 'bin'),
      desktopPath
    ].filter(Boolean).join(path.delimiter),
    HERMES_HOME: home,
    HERMES_DESKTOP: '1',
    HERMES_DISABLE_LAZY_INSTALLS: '1',
    ATUM_PET_INTENTS: 'off',
    ATUM_WORD_COMPANION: '0',
    ATUM_MAC_NAME: readMacName(config),
    HERMES_TUI_CHECKPOINTS: '1',
    HERMES_TUI_TOOL_PROGRESS: 'all',
    TERMINAL_CWD: workspace,
    PYTHONPATH: config.source,
    PYTHONUNBUFFERED: '1',
    PYTHONDONTWRITEBYTECODE: '1',
    PYTHONNOUSERSITE: '1',
    PYTHONSAFEPATH: '1',
    HERMES_LAZY_INSTALL_TARGET: path.join(home, 'desktop-runtime', 'lazy-packages'),
    ...(bundled?.sharedAuthDir ? { HERMES_SHARED_AUTH_DIR: bundled.sharedAuthDir } : {}),
    ...(codex ? { HERMES_CODEX_SHARED_AUTH_DIR: codex.authDir, CODEX_HOME: codex.codexHome } : {}),
    ...(npmGlobal ? { NPM_CONFIG_PREFIX: npmGlobal } : {}),
    ...(bundled
      ? {
          AGENT_BROWSER_EXECUTABLE_PATH: bundled.chromium,
          AGENT_BROWSER_HOME: path.join(home, 'desktop-runtime', 'agent-browser'),
          PLAYWRIGHT_BROWSERS_PATH: path.join(home, 'desktop-runtime', 'browser-cache')
        }
      : {})
  }
}

export function matrixHermesWorkspace(
  env: NodeJS.ProcessEnv = process.env,
  home = os.homedir(),
  knownDriveRoots: readonly string[] = []
): string {
  return matrixWorkspaceChoice(env, home, knownDriveRoots).workspace
}

const workspaceWarnings = new Set<string>()

function workspaceWarning(reason: string): void {
  if (!workspaceWarnings.has(reason)) {
    workspaceWarnings.add(reason)
    console.warn(`[Matrix] ${reason}`)
  }
}

function ensureMatrixHermesWorkspace(knownDriveRoots: readonly string[], home: string): string {
  const choice = matrixWorkspaceChoice(process.env, home, knownDriveRoots)

  if (choice.reason) { workspaceWarning(choice.reason) }

  const workspace = ensureMatrixWorkspace(choice, knownDriveRoots)

  if (workspace !== choice.workspace) { workspaceWarning('workspace_layout_blocked') }

  return workspace
}

export async function clearMatrixHermesCredentials(config: MatrixHermesRuntimeConfig, home: string): Promise<void> {
  if (!path.isAbsolute(home)) { throw new Error('matrix_local_cleanup_pending') }

  await runHermesPython(
    config,
    'import sys; from hermes_cli.credential_lifecycle import remove_custom_endpoint_credentials; remove_custom_endpoint_credentials(*sys.argv[1:]); from hermes_cli.auth import clear_provider_auth; clear_provider_auth("openai-codex")',
    [MATRIX_HERMES_ENDPOINT.id, MATRIX_HERMES_ENDPOINT.name],
    { env: matrixHermesEnvironment(config, home, matrixHermesWorkspace()), timeout: 60_000, errorCode: 'matrix_local_cleanup_pending' }
  )
}

export async function clearMatrixAccountChatGpt(config: MatrixHermesRuntimeConfig, accountHome: string): Promise<void> {
  if (!path.isAbsolute(accountHome)) { throw new Error('matrix_subscriptions_unavailable') }

  try {
    await access(path.join(accountHome, 'auth.json'))
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') { return }
    throw new Error('matrix_subscriptions_unavailable')
  }

  await runHermesPython(
    config,
    'from hermes_cli.auth import clear_provider_auth; clear_provider_auth("openai-codex")',
    [],
    { env: matrixHermesEnvironment(config, accountHome, matrixHermesWorkspace()), timeout: 60_000, errorCode: 'matrix_subscriptions_unavailable' }
  )
}

export interface MatrixHermesConnection {
  gateway: JsonRpcGatewayClient
  workspace: string
  legacyWorkspace?: string
  signal: AbortSignal
  api(route: '/api/providers/custom-endpoints' | '/api/config', body: unknown): Promise<void>
  pages?(input: { path: string; method: string; body?: unknown }): Promise<unknown>
  close(): Promise<void>
}

interface ManagementHome {
  owner: string
  executorId: string
  signal: AbortSignal
  home?: string
  sharedCodex?: boolean
  atumInstructions?: boolean
}

export async function withMatrixHermes<T>(
  config: MatrixHermesRuntimeConfig,
  input: ManagementHome,
  run: (connection: MatrixHermesConnection) => Promise<T>
): Promise<T> {
  const connection = await openMatrixHermes(config, { ...input, runJobs: false, cronHold: undefined })

  try { return await run(connection) } finally { await connection.close() }
}

export function matrixHermesRuntimeHome(
  config: Pick<MatrixHermesRuntimeConfig, 'profiles'>,
  input: { owner: string; executorId: string; home?: string }
): string {
  if (input.home === undefined) { return matrixHermesHome(config, input.owner, input.executorId) }

  if (
    !path.isAbsolute(input.home) ||
    !/^[a-f0-9]{64}$/.test(path.basename(input.home)) ||
    path.resolve(path.dirname(input.home)) !== path.resolve(config.profiles)
  ) {
    throw new Error('matrix_runtime_configuration_invalid')
  }

  return input.home
}

function subscriptionEnvironment(config: MatrixHermesRuntimeConfig): NodeJS.ProcessEnv {
  try { return config.subscriptionEnv?.() ?? {} } catch { return {} }
}

export interface MatrixHermesOccurrence {
  executionId: string
  modelBaseUrl: string
  modelKey: string
}

export function matrixHermesOccurrenceHome(
  config: Pick<MatrixHermesRuntimeConfig, 'profiles'>,
  input: { owner: string; executorId: string; home?: string; occurrence?: MatrixHermesOccurrence }
): string {
  const parent = matrixHermesRuntimeHome(config, input)

  if (!input.occurrence) { return parent }
  const { executionId, modelBaseUrl, modelKey } = input.occurrence
  let url: URL

  try { url = new URL(modelBaseUrl) } catch { throw new Error('matrix_occurrence_invalid') }

  if (
    !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/u.test(executionId) ||
    !/^[A-Za-z0-9_-]{43}$/u.test(modelKey) ||
    url.protocol !== 'http:' ||
    url.hostname !== '127.0.0.1' ||
    !url.port ||
    url.pathname !== '/v1' ||
    url.username || url.password || url.search || url.hash
  ) {
    throw new Error('matrix_occurrence_invalid')
  }

  return path.join(parent, 'occurrences', executionId)
}

function safeCall(fn?: () => void): void {
  try { fn?.() } catch { /* diagnostics never own execution */ }
}

interface HermesLaunch extends ManagementHome {
  occurrence?: MatrixHermesOccurrence
  homeRoom?: string
  runJobs?: boolean
  cronHold?: string
  google?: NodeJS.ProcessEnv
  sourcePolicy?: string
  diagnostics?: {
    exit(exit: { code: number | null; signal: NodeJS.Signals | null; intentional: boolean }): void
    portReady(elapsedMs: number): void
    spawned(): void
  }
}

interface HermesChild {
  child: ReturnType<typeof spawn>
  home: string
  workspace: string
  workspaceHome: string
  spawnedAt: number
  releaseStart(): void
}

export function openMatrixHermes(config: MatrixHermesRuntimeConfig, input: HermesLaunch): Promise<MatrixHermesConnection> {
  const token = randomBytes(32).toString('hex')

  return launchHermes(config, input, token, started => connectHermes(config, input, token, started))
}

export function readMatrixHermesCatalog(config: MatrixHermesRuntimeConfig, input: ManagementHome) {
  return launchHermes(config, { ...input, runJobs: false, cronHold: undefined }, undefined, async ({ child, releaseStart }) => {
    try { return await catalogOutput(child, input.signal) } finally { releaseStart() }
  })
}

// A catalog process has no server, cron, or gateway. Wait for close even after an
// abort so a queued turn cannot start while this child still owns the profile.
function catalogOutput(child: ReturnType<typeof spawn>, signal: AbortSignal): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let size = 0
    let failed = false

    const stop = () => {
      failed = true

      if (child.exitCode == null && child.signalCode == null) {child.kill('SIGKILL')}
    }

    const timer = setTimeout(stop, 60_000)
    child.once('error', () => { failed = true })
    child.stdout!.on('error', stop)
    child.stdout!.on('data', (chunk: Buffer) => {
      size += chunk.byteLength

      if (size > 8 * 1024 * 1024) {stop()}
      else {chunks.push(chunk)}
    })
    child.once('close', code => {
      clearTimeout(timer)
      signal.removeEventListener('abort', stop)

      if (!failed && code === 0 && !signal.aborted) {
        try { return resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))) } catch { /* private output */ }
      }

      reject(new Error('matrix_catalog_unavailable'))
    })
    child.stdin!.end()
    signal.addEventListener('abort', stop, { once: true })

    if (signal.aborted) {stop()}
  })
}

async function launchHermes<T>(
  config: MatrixHermesRuntimeConfig,
  input: HermesLaunch,
  token: string | undefined,
  started: (child: HermesChild) => Promise<T>
): Promise<T> {
  input.signal.throwIfAborted()
  if (config.beforeOpen) { await awaitAbortable(config.beforeOpen(), input.signal) }
  input.signal.throwIfAborted()

  const home = matrixHermesOccurrenceHome(config, input)
  const workspaceHome = config.workspaceHome ?? os.homedir()

  if (!path.isAbsolute(workspaceHome) || (input.sourcePolicy !== undefined && !path.isAbsolute(input.sourcePolicy))) {
    throw new Error('matrix_runtime_configuration_invalid')
  }

  const workspace = ensureMatrixHermesWorkspace(config.knownDriveRoots?.() ?? [], workspaceHome)
  mkdirSync(home, { recursive: true, mode: 0o700 })

  const occurrenceEnv = input.occurrence
    ? {
        ...matrixHermesEnvironment(config, home, workspace, { PATH: process.env.PATH, HOME: home, LANG: process.env.LANG }),
        HERMES_SHARED_AUTH_DIR: path.join(home, 'auth')
      }
    : undefined
  const startPermit = matrixHermesStarts.acquire(input.signal)
  const releaseStart = typeof startPermit === 'function' ? startPermit : await startPermit

  try {
    const settings = launchSettings(config, home)

    if (!settings.ready || input.atumInstructions || settings.auxPython) {
      await ensureMatrixAtumInstructions(config, home, input.signal, Boolean(input.atumInstructions), settings.auxPython, occurrenceEnv)
    }
    input.signal.throwIfAborted()
  } catch (error) {
    releaseStart()
    throw error
  }

  const spawnedAt = Date.now()
  let child: ReturnType<typeof spawn>

  try {
    const command = token === undefined ? ['hermes_cli.atum_connection_catalog'] : ['hermes_cli.main', ...serveBackendArgs()]
    child = ownedBackgroundChildren.track(
      spawn(config.python, ['-s', '-P', '-B', '-m', ...command], {
        cwd: workspace,
        detached: process.platform !== 'win32',
        env: {
          ...(occurrenceEnv ?? matrixHermesEnvironment(
            config, home, workspace, process.env, input.sharedCodex ? null : matrixAccountCodexScope(config, input.owner)
          )),
          ...matrixHermesJobsEnvironment(input),
          ...(input.occurrence ? {} : input.google),
          ...(input.sourcePolicy ? { ATUM_SOURCE_POLICY_FILE: input.sourcePolicy } : {}),
          ...(input.occurrence
            ? {
                HERMES_DESKTOP_CRON: '0',
                HERMES_DESKTOP_CRON_HOLD: '',
                ATUM_DESKTOP_JOB_EXECUTION: input.occurrence.executionId,
                ATUM_MANAGED_MODEL_BASE_URL: input.occurrence.modelBaseUrl,
                ATUM_MODEL_KEY: input.occurrence.modelKey
              }
            : subscriptionEnvironment(config)),
          HERMES_DISABLE_LAZY_INSTALLS: '1',
          HERMES_DASHBOARD_SESSION_TOKEN: token
        },
        stdio: ['pipe', 'pipe', 'pipe']
      }),
      process.platform !== 'win32'
    )

    // On EMFILE, Node can return a child with no pipes and emit the spawn error next tick.
    if (!child.stderr) {
      child.once('error', () => undefined)
      throw new Error('matrix_hermes_start_failed')
    }
  } catch (error) {
    releaseStart()
    throw error
  }

  safeCall(() => input.diagnostics?.spawned())
  child.stdin?.on('error', () => undefined)
  child.stderr.resume()

  return started({ child, home, workspace, workspaceHome, spawnedAt, releaseStart })
}

async function connectHermes(
  config: MatrixHermesRuntimeConfig,
  input: HermesLaunch,
  token: string,
  { child, home, workspace, workspaceHome, spawnedAt, releaseStart }: HermesChild
): Promise<MatrixHermesConnection> {
  const gateway = new JsonRpcGatewayClient()
  const ended = new AbortController()
  const ready = waitForDashboardPort(child)
  void ready.catch(() => {})

  let killed: ReturnType<typeof setTimeout> | undefined
  let exited = false
  let stopping = false

  const stopped = new Promise<void>(resolve => {
    const finish = (code: number | null, signal: NodeJS.Signals | null) => {
      if (exited) { resolve(); return }
      exited = true
      const info = { code, signal, intentional: stopping }
      safeCall(() => input.diagnostics?.exit(info))
      safeCall(() => config.onExit?.(info))
      ended.abort()
      clearTimeout(killed)
      resolve()
    }

    child.once('exit', (code, signal) => finish(code, signal))
    child.once('error', () => finish(null, null))
  })

  const terminate = (signal: NodeJS.Signals) => {
    if (process.platform !== 'win32' && child.pid) {
      try { process.kill(-child.pid, signal) } catch { /* group already exited */ }
    } else if (!exited) {
      child.kill(signal)
    }
  }

  const stop = () => {
    ended.abort()
    gateway.close()
    terminate('SIGTERM')

    if (!exited) {
      child.stdin!.end()
      killed ??= setTimeout(() => terminate('SIGKILL'), 2_000)
    }
  }

  const stopOnAbort = () => { stopping = true; stop() }
  input.signal.addEventListener('abort', stopOnAbort, { once: true })

  let closing: Promise<void> | undefined
  const closeWith = (intentional: boolean) => {
    if (intentional && !exited) { stopping = true }

    return (closing ??= Promise.resolve().then(async () => {
      input.signal.removeEventListener('abort', stopOnAbort)
      stop()
      await stopped
      if (process.platform !== 'win32' && child.pid) { terminate('SIGKILL') }
    }))
  }

  const close = () => closeWith(true)

  try {
    input.signal.throwIfAborted()
    const port = await ready
    child.stdout?.resume()
    safeCall(() => input.diagnostics?.portReady(Date.now() - spawnedAt))
    releaseStart()

    if (typeof port !== 'number' || !Number.isInteger(port) || port < 1 || port > 65535) {
      throw new Error('matrix_hermes_port_invalid')
    }

    input.signal.throwIfAborted()
    await awaitAbortable(
      gateway.connect(buildHermesWebSocketUrl({ path: '/api/ws', host: `127.0.0.1:${port}`, protocol: 'http:', authParam: ['token', token] })),
      input.signal
    )
    input.signal.throwIfAborted()
    ended.signal.throwIfAborted()

    const offState = gateway.onState(state => { if (state !== 'open') { ended.abort() } })
    ended.signal.addEventListener('abort', () => { offState(); void closeWith(false) }, { once: true })

    if (ended.signal.aborted) {
      offState()
      await closeWith(false)
      throw new Error('matrix_hermes_runtime_stopped')
    }

    return {
      gateway,
      workspace,
      legacyWorkspace: path.join(workspaceHome, MATRIX_ATUM_FOLDER),
      signal: ended.signal,
      close,
      pages: createHermesPagesTransport(port, token, home, ended.signal),
      api: async (route, body) => {
        const response = await fetch(`http://127.0.0.1:${port}${route}`, {
          method: route === '/api/config' ? 'PUT' : 'POST',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
          redirect: 'error',
          signal: AbortSignal.any([input.signal, AbortSignal.timeout(60_000)])
        })
        await response.body?.cancel()

        if (!response.ok) { throw new Error('matrix_setup_failed') }
      }
    }
  } catch (error) {
    releaseStart()
    await close()
    throw error
  }
}
