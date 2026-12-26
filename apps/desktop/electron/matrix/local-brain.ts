import { type ChildProcess, execFile, spawn as spawnChild } from 'node:child_process'
/**
 * Account-scoped supervisor for the packaged local-brain provider over stdio JSON-RPC.
 * Neither account credentials nor arbitrary executable paths cross this boundary.
 */
import { createHash } from 'node:crypto'
import { constants, createReadStream } from 'node:fs'
import { lstat, mkdir, open, readFile, stat } from 'node:fs/promises'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { promisify } from 'node:util'

import { z } from 'zod'

export interface MatrixLocalBrainOwner {
  accountKey: string
  /** A live Matrix-session fence. It deliberately does not name a directory. */
  generation: number
}

export const MATRIX_LOCAL_BRAIN_METHODS = [
  'brain.info',
  'brain.ingest',
  'brain.fence',
  'brain.withdraw',
  'brain.correct',
  'brain.retrieve',
  'brain.reportCoverage',
  'brain.coverage'
] as const

export interface MatrixLocalBrainOptions {
  userData: string
  resources: string
  nodePath?: string
  runAsNode?: boolean
  startupTimeoutMs?: number
  requestTimeoutMs?: number
  stopTimeoutMs?: number
  spawn?: typeof spawnChild
  log?: (code: string) => void
}

interface ResourceContract {
  binary: string
  binarySha256: string
  cli: string
  root: string
}

interface PendingRequest {
  reject(error: Error): void
  resolve(value: unknown): void
  timer: ReturnType<typeof setTimeout>
}

interface Session {
  child: ChildProcess
  id: number
  owner: MatrixLocalBrainOwner
  pending: Map<string, PendingRequest>
  processGroup?: number
  ready: boolean
  rejectStartup(error: Error): void
  resolveStartup(): void
  startup: Promise<void>
  stopped: boolean
  stopping?: Promise<void>
  stdout: string
}

const ACCOUNT_KEY = /^[a-f0-9]{64}$/i
const SHA256_HEX = /^[a-f0-9]{64}$/i
const LOCAL_BRAIN_FORMAT_PREFIX = 'atum.local-brain.'
const MAX_FRAME_BYTES = 64 * 1024 * 1024
const execFileAsync = promisify(execFile)
const MAX_PENDING_REQUESTS = 128
const MAX_TIMEOUT_MS = 120_000
const DEFAULT_STARTUP_TIMEOUT_MS = 120_000
const DEFAULT_REQUEST_TIMEOUT_MS = 15_000
const DEFAULT_STOP_TIMEOUT_MS = 2_000
const PROCESS_GROUP_PROBE_TIMEOUT_MS = 5_000
const READONLY_BLOCKED_METHODS = new Set(['brain.ingest', 'brain.correct', 'brain.reportCoverage'])

const codedError = (code: string) => new Error(code)
const sameOwner = (left: MatrixLocalBrainOwner, right: MatrixLocalBrainOwner) =>
  left.accountKey.toLowerCase() === right.accountKey.toLowerCase() && left.generation === right.generation

const digestSchema = z.object({
  bytes: z.number().int().positive(),
  sha256: z.string().regex(SHA256_HEX)
})

const manifestSchema = z.object({
  format: z.literal(`${LOCAL_BRAIN_FORMAT_PREFIX}package/1`),
  platform: z.string(),
  entry: z.literal('src/cli.mjs'),
  gbrain: digestSchema
})

const pinAssetSchema = z.object({
  size: z.number().int().positive(),
  sha256: z.string().regex(SHA256_HEX)
})

const receiptSchema = z.object({
  format: z.literal('atum.local-brain.signed-binary/1'),
  platform: z.string(),
  sourceLock: z.object({
    schema: z.literal('atum.local-brain.source/1'),
    repository: z.string().min(1),
    commit: z.string().regex(/^[a-f0-9]{40}$/i),
    path: z.string().min(1),
    pin: digestSchema,
    archive: digestSchema.extend({ name: z.string().min(1) })
  }),
  original: digestSchema,
  signed: digestSchema
})

function boundedTimeout(value: number | undefined, fallback: number): number {
  const resolved = value ?? fallback

  if (!Number.isInteger(resolved) || resolved < 1 || resolved > MAX_TIMEOUT_MS) {
    throw codedError('matrix_local_brain_timeout_invalid')
  }

  return resolved
}

function assertAbsolute(value: string, code: string): string {
  if (!path.isAbsolute(value)) { throw codedError(code) }

  return path.resolve(value)
}

/** Reject symlinks so a signed bundle path cannot escape its resource root. */
async function assertPlainEntry(target: string, kind: 'file' | 'dir', code: string): Promise<void> {
  let info: Awaited<ReturnType<typeof lstat>>

  try { info = await lstat(target) } catch { throw codedError(code) }

  if (info.isSymbolicLink() || (kind === 'file' ? !info.isFile() : !info.isDirectory())) {
    throw codedError(code)
  }
}

function platformKey(): string {
  if (process.platform === 'darwin' && process.arch === 'arm64') { return 'darwin-arm64' }
  if (process.platform === 'linux' && process.arch === 'x64') { return 'linux-x64' }

  throw codedError('matrix_local_brain_platform_unsupported')
}

async function readJsonFile(file: string, code: string): Promise<unknown> {
  await assertPlainEntry(file, 'file', code)

  try { return JSON.parse(await readFile(file, 'utf8')) } catch { throw codedError(code) }
}

async function readManifest(manifest: string): Promise<{ bytes: number; sha256: string }> {
  const parsed = manifestSchema.safeParse(await readJsonFile(manifest, 'matrix_local_brain_manifest_invalid'))

  if (!parsed.success || parsed.data.platform !== platformKey()) {
    throw codedError('matrix_local_brain_manifest_invalid')
  }

  return { bytes: parsed.data.gbrain.bytes, sha256: parsed.data.gbrain.sha256.toLowerCase() }
}

async function pinnedBinary(pin: string): Promise<{ bytes: number; sha256: string }> {
  const raw = await readJsonFile(pin, 'matrix_local_brain_pin_invalid')
  const asset = raw && typeof raw === 'object'
    ? (raw as { gbrain?: { assets?: Record<string, unknown> } }).gbrain?.assets?.[platformKey()]
    : undefined

  if (!asset || typeof asset !== 'object') { throw codedError('matrix_local_brain_platform_unsupported') }

  const parsed = pinAssetSchema.safeParse(asset)

  if (!parsed.success) { throw codedError('matrix_local_brain_pin_invalid') }

  return { bytes: parsed.data.size, sha256: parsed.data.sha256.toLowerCase() }
}

async function signedBinary(
  receipt: string,
  pin: string,
  expected: { bytes: number; sha256: string },
  pinned: { bytes: number; sha256: string }
): Promise<{ bytes: number; sha256: string }> {
  const parsed = receiptSchema.safeParse(await readJsonFile(receipt, 'matrix_local_brain_receipt_invalid'))

  if (!parsed.success || parsed.data.platform !== platformKey()) {
    throw codedError('matrix_local_brain_receipt_invalid')
  }

  let pinBytes: number
  let pinDigest: string

  try {
    const bytes = await readFile(pin)
    pinBytes = bytes.length
    pinDigest = createHash('sha256').update(bytes).digest('hex')
  } catch {
    throw codedError('matrix_local_brain_receipt_invalid')
  }

  const { sourceLock: { pin: sourcePin }, original, signed } = parsed.data

  if (
    pinBytes !== sourcePin.bytes || pinDigest !== sourcePin.sha256.toLowerCase() ||
    original.bytes !== expected.bytes || original.sha256.toLowerCase() !== expected.sha256 ||
    original.bytes !== pinned.bytes || original.sha256.toLowerCase() !== pinned.sha256
  ) {
    throw codedError('matrix_local_brain_receipt_invalid')
  }

  return { bytes: signed.bytes, sha256: signed.sha256.toLowerCase() }
}

function safeEnvironment(runAsNode: boolean): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {}

  for (const key of ['HOME', 'LANG', 'LC_ALL', 'TMPDIR', 'TEMP', 'TMP', 'SYSTEMROOT', 'WINDIR'] as const) {
    if (process.env[key]) { env[key] = process.env[key] }
  }

  if (runAsNode) { env.ELECTRON_RUN_AS_NODE = '1' }

  return env
}

async function assertUnlinkedDirectoryPath(base: string, segments: string[]): Promise<void> {
  let current = base

  for (const segment of ['', ...segments]) {
    if (segment) { current = path.join(current, segment) }

    try {
      const info = await lstat(current)

      if (info.isSymbolicLink() || !info.isDirectory()) { throw codedError('matrix_local_brain_root_invalid') }
    } catch (error) {
      if (error instanceof Error && error.message === 'matrix_local_brain_root_invalid') { throw error }

      return
    }
  }
}

const accountBrainSegments = (owner: MatrixLocalBrainOwner) => ['accounts', owner.accountKey.toLowerCase(), 'local-brain']

async function hasLocalIngest(userData: string, owner: MatrixLocalBrainOwner): Promise<boolean> {
  const segments = [...accountBrainSegments(owner), 'ledger']

  try {
    await assertUnlinkedDirectoryPath(userData, segments)
    const file = await open(path.join(userData, ...segments, 'ledger.jsonl'), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
    let raw: string

    try {
      if (!(await file.stat()).isFile()) { return false }
      raw = await file.readFile('utf8')
    } finally {
      await file.close()
    }

    const lines = raw.slice(0, raw.lastIndexOf('\n') + 1).split('\n').filter(Boolean)
    let previous = 'genesis'
    let accepted = false

    for (const [index, line] of lines.entries()) {
      const record = JSON.parse(line)

      if (
        record?.seq !== index + 1 ||
        record.prev !== previous ||
        (index === 0 && (record.type !== 'genesis' || record.format !== `${LOCAL_BRAIN_FORMAT_PREFIX}ledger/1`))
      ) {
        return false
      }

      accepted ||= record.type === 'accept' && typeof record.objectKey === 'string' && typeof record.evidenceId === 'string'
      previous = createHash('sha256').update(line).digest('hex')
    }

    return accepted
  } catch {
    return false
  }
}

/**
 * Supervise one local provider at a time. Calls and readiness are accepted only
 * while the exact account/session generation that started the process remains current.
 */
export class MatrixLocalBrain {
  private readonly log: (code: string) => void
  private readonly nodePath: string
  private readonly requestTimeoutMs: number
  private readonly resources: string
  private readonly runAsNode: boolean
  private readonly spawn: typeof spawnChild
  private readonly startupTimeoutMs: number
  private readonly stopTimeoutMs: number
  private readonly userData: string
  private current?: Session
  private syncAttempt?: { owner: MatrixLocalBrainOwner }
  private readonly live = new Set<Session>()
  private intent = 0
  private nextRequestId = 0
  private nextSessionId = 0
  private pendingActivation?: { owner: MatrixLocalBrainOwner; promise: Promise<void> }
  private transitions: Promise<void> = Promise.resolve()

  constructor(options: MatrixLocalBrainOptions) {
    this.userData = assertAbsolute(options.userData, 'matrix_local_brain_user_data_invalid')
    this.resources = assertAbsolute(options.resources, 'matrix_local_brain_resources_invalid')
    this.nodePath = assertAbsolute(options.nodePath ?? process.execPath, 'matrix_local_brain_node_invalid')
    assertPlainEntry(this.nodePath, 'file', 'matrix_local_brain_node_invalid')
    this.runAsNode = options.runAsNode ?? true
    this.startupTimeoutMs = boundedTimeout(options.startupTimeoutMs, DEFAULT_STARTUP_TIMEOUT_MS)
    this.requestTimeoutMs = boundedTimeout(options.requestTimeoutMs, DEFAULT_REQUEST_TIMEOUT_MS)
    this.stopTimeoutMs = boundedTimeout(options.stopTimeoutMs, DEFAULT_STOP_TIMEOUT_MS)
    this.spawn = options.spawn ?? spawnChild
    this.log = options.log ?? (() => {})
  }

  async syncAccount(owner: MatrixLocalBrainOwner | null, retry = false): Promise<boolean> {
    const previous = this.syncAttempt?.owner

    if (!owner) {
      if (previous) { await this.stop() }

      return false
    }

    const unchanged = previous && sameOwner(previous, owner)

    if (unchanged && !retry) { return false }

    this.validateOwner(owner)
    const stopping = previous && !unchanged ? this.stop() : undefined
    const attempt = { owner }
    this.syncAttempt = attempt

    try {
      await stopping
      if (this.syncAttempt !== attempt) { return false }

      const enabled = process.env.ATUM_LOCAL_BRAIN_ENABLED === '1' || await hasLocalIngest(this.userData, owner)
      if (!enabled || this.syncAttempt !== attempt) { return false }

      await this.activate(owner)

      return this.syncAttempt === attempt
    } catch (error) {
      if (this.syncAttempt === attempt) {
        this.syncAttempt = undefined
        throw error
      }

      return false
    }
  }

  activate(owner: MatrixLocalBrainOwner | null): Promise<void> {
    if (!owner) { return this.stop() }

    this.validateOwner(owner)
    owner = { ...owner, accountKey: owner.accountKey.toLowerCase() }

    if (this.current && sameOwner(this.current.owner, owner) && !this.current.stopped) {
      return this.current.startup
    }

    if (this.pendingActivation && sameOwner(this.pendingActivation.owner, owner)) {
      return this.pendingActivation.promise
    }

    const intent = ++this.intent
    const outgoingStop = this.current ? this.stopSession(this.current) : undefined
    void outgoingStop?.catch(() => this.log('matrix_local_brain_stop_failed'))

    const promise = this.queue(async () => {
      await outgoingStop
      if (intent !== this.intent) { throw codedError('matrix_local_brain_activation_superseded') }

      const contract = await this.resourcesFor(owner)
      if (intent !== this.intent) { throw codedError('matrix_local_brain_activation_superseded') }

      const session = this.start(owner, contract)
      this.current = session

      try {
        await session.startup
      } catch (error) {
        try {
          await this.stopSession(session)
        } catch {
          this.log('matrix_local_brain_cleanup_failed')
        } finally {
          if (this.current === session) { this.current = undefined }
        }

        throw error
      }

      if (intent !== this.intent || session.stopped || this.current !== session) {
        throw codedError('matrix_local_brain_activation_superseded')
      }
    })

    this.pendingActivation = { owner: { ...owner }, promise }
    void promise.finally(() => {
      if (this.pendingActivation?.promise === promise) { this.pendingActivation = undefined }
    }).catch(() => {})

    return promise
  }

  ready(owner: MatrixLocalBrainOwner): boolean {
    return Boolean(this.current && !this.current.stopped && this.current.ready && sameOwner(this.current.owner, owner))
  }

  call(owner: MatrixLocalBrainOwner, method: string, params?: unknown): Promise<unknown> {
    this.validateOwner(owner)

    return this.callValidated(owner, method, params)
  }

  private async callValidated(owner: MatrixLocalBrainOwner, method: string, params?: unknown): Promise<unknown> {
    if (!(MATRIX_LOCAL_BRAIN_METHODS as readonly string[]).includes(method)) {
      throw codedError('matrix_local_brain_method_denied')
    }

    if (READONLY_BLOCKED_METHODS.has(method)) {
      const transition = path.join(this.userData, ...accountBrainSegments(owner), 'cloud-readonly.json')

      try {
        await lstat(transition)

        throw codedError('matrix_local_brain_readonly')
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
          throw codedError('matrix_local_brain_readonly')
        }
      }
    }

    const session = this.current

    if (!session || session.stopped || !session.ready || !sameOwner(session.owner, owner)) {
      return Promise.reject(codedError('matrix_local_brain_unavailable'))
    }

    if (session.pending.size >= MAX_PENDING_REQUESTS) {
      return Promise.reject(codedError('matrix_local_brain_request_limit'))
    }

    const id = String(++this.nextRequestId)
    let frame: string

    try {
      frame = `${JSON.stringify({ jsonrpc: '2.0', id, method, ...(params === undefined ? {} : { params }) })}\n`
    } catch {
      return Promise.reject(codedError('matrix_local_brain_request_invalid'))
    }

    if (Buffer.byteLength(frame) > MAX_FRAME_BYTES) {
      return Promise.reject(codedError('matrix_local_brain_request_too_large'))
    }

    return new Promise<unknown>((resolve, reject) => {
      const timer = setTimeout(() => {
        if (session.pending.has(id)) {
          this.fail(session, codedError('matrix_local_brain_request_outcome_unknown'))
        }
      }, this.requestTimeoutMs)

      session.pending.set(id, { resolve, reject, timer })

      if (!session.child.stdin || session.child.stdin.destroyed || session.child.stdin.writableEnded) {
        this.fail(session, codedError('matrix_local_brain_write_failed'))

        return
      }

      try {
        session.child.stdin.write(frame, error => {
          if (error) { this.fail(session, codedError('matrix_local_brain_write_failed')) }
        })
      } catch {
        this.fail(session, codedError('matrix_local_brain_write_failed'))
      }
    })
  }

  async stop(): Promise<void> {
    this.syncAttempt = undefined
    ++this.intent
    this.pendingActivation = undefined
    const session = this.current

    if (!session) { return }

    try {
      await this.stopSession(session)
    } finally {
      if (this.current === session) { this.current = undefined }
    }
  }

  killNow(): number {
    let signalled = 0
    this.syncAttempt = undefined
    ++this.intent
    this.pendingActivation = undefined

    for (const session of this.live) {
      session.stopped = true

      try {
        this.signalRaw(session, 'SIGKILL')
        signalled += 1
      } catch { /* already gone or not ours */ }
    }

    this.live.clear()

    return signalled
  }

  private queue(work: () => Promise<void>): Promise<void> {
    const pending = this.transitions.then(work)
    this.transitions = pending.catch(() => {})

    return pending
  }

  private async resourcesFor(owner: MatrixLocalBrainOwner): Promise<ResourceContract> {
    const at = (...parts: string[]) => path.join(this.resources, ...parts)
    const cli = at('src', 'cli.mjs')
    const pin = at('pin.json')
    const binary = at('bin', 'gbrain')
    const manifest = at('MANIFEST.json')
    const receipt = at('SIGNED-BINARY.json')

    for (const dir of [this.resources, at('src'), at('contract'), at('contract', 'awareness-v1'), at('licenses'), at('bin')]) {
      await assertPlainEntry(dir, 'dir', 'matrix_local_brain_resources_invalid')
    }

    for (const file of [cli, pin, binary]) {
      await assertPlainEntry(file, 'file', 'matrix_local_brain_resources_invalid')
    }

    if (((await stat(binary)).mode & 0o111) === 0) { throw codedError('matrix_local_brain_binary_invalid') }

    const signed = await signedBinary(receipt, pin, await readManifest(manifest), await pinnedBinary(pin))
    let actual: string
    let bytes = 0

    try {
      const hasher = createHash('sha256')

      for await (const chunk of createReadStream(binary)) {
        bytes += chunk.length
        hasher.update(chunk)
      }

      actual = hasher.digest('hex')
    } catch {
      throw codedError('matrix_local_brain_binary_invalid')
    }

    if (bytes !== signed.bytes || actual !== signed.sha256) {
      throw codedError('matrix_local_brain_binary_invalid')
    }

    const segments = accountBrainSegments(owner)
    const root = path.join(this.userData, ...segments)
    await assertUnlinkedDirectoryPath(this.userData, segments)
    await mkdir(root, { recursive: true, mode: 0o700 })
    await assertUnlinkedDirectoryPath(this.userData, segments)

    return { cli, binary, binarySha256: signed.sha256, root }
  }

  private start(owner: MatrixLocalBrainOwner, contract: ResourceContract): Session {
    let child: ChildProcess

    try {
      child = this.spawn(
        this.nodePath,
        [contract.cli, 'serve', '--root', contract.root, '--binary', contract.binary, '--binary-sha256', contract.binarySha256],
        {
          cwd: contract.root,
          detached: process.platform !== 'win32',
          env: safeEnvironment(this.runAsNode),
          stdio: ['pipe', 'pipe', 'pipe'],
          windowsHide: true
        }
      )
    } catch {
      throw codedError('matrix_local_brain_spawn_failed')
    }

    let resolveStartup!: () => void
    let rejectStartup!: (error: Error) => void
    const startup = new Promise<void>((resolve, reject) => { resolveStartup = resolve; rejectStartup = reject })
    let startupSettled = false
    let startupTimer!: ReturnType<typeof setTimeout>

    const settleStartup = (error?: Error) => {
      if (startupSettled) { return }
      startupSettled = true
      clearTimeout(startupTimer)
      if (error) { rejectStartup(error) } else { resolveStartup() }
    }

    const session: Session = {
      child,
      id: ++this.nextSessionId,
      owner: { ...owner },
      pending: new Map(),
      processGroup: process.platform !== 'win32' ? child.pid : undefined,
      ready: false,
      rejectStartup: error => settleStartup(error),
      resolveStartup: () => settleStartup(),
      startup,
      stopped: false,
      stdout: ''
    }

    this.live.add(session)
    startupTimer = setTimeout(() => this.fail(session, codedError('matrix_local_brain_start_timeout')), this.startupTimeoutMs)

    const onExited = () => { if (!session.stopped) { this.fail(session, codedError('matrix_local_brain_exited')) } }
    child.stdout?.setEncoding('utf8')
    child.stdout?.on('data', (chunk: string) => this.onStdout(session, chunk))
    child.stderr?.resume()
    child.stdin?.on('error', () => this.fail(session, codedError('matrix_local_brain_write_failed')))
    child.stdout?.on('error', () => this.fail(session, codedError('matrix_local_brain_protocol_invalid')))
    child.stdout?.once('end', onExited)
    child.stdout?.once('close', onExited)
    child.once('error', () => this.fail(session, codedError('matrix_local_brain_spawn_failed')))
    child.once('exit', onExited)

    return session
  }

  private onStdout(session: Session, text: string): void {
    if (session.stopped) { return }
    session.stdout += text

    if (Buffer.byteLength(session.stdout) > MAX_FRAME_BYTES && !session.stdout.includes('\n')) {
      this.fail(session, codedError('matrix_local_brain_frame_too_large'))

      return
    }

    let newline: number

    while ((newline = session.stdout.indexOf('\n')) !== -1) {
      const frame = session.stdout.slice(0, newline)
      session.stdout = session.stdout.slice(newline + 1)

      if (!frame.length || Buffer.byteLength(frame) > MAX_FRAME_BYTES) {
        this.fail(session, codedError('matrix_local_brain_protocol_invalid'))

        return
      }

      let message: unknown

      try { message = JSON.parse(frame) } catch {
        this.fail(session, codedError('matrix_local_brain_protocol_invalid'))

        return
      }

      this.onMessage(session, message)
      if (session.stopped) { return }
    }

    if (Buffer.byteLength(session.stdout) > MAX_FRAME_BYTES) {
      this.fail(session, codedError('matrix_local_brain_frame_too_large'))
    }
  }

  private onMessage(session: Session, message: unknown): void {
    if (!message || typeof message !== 'object' || (message as Record<string, unknown>).jsonrpc !== '2.0') {
      this.fail(session, codedError('matrix_local_brain_protocol_invalid'))

      return
    }

    const record = message as Record<string, unknown>

    if (record.method === 'brain.ready') {
      if (session.ready || record.id !== undefined) {
        this.fail(session, codedError('matrix_local_brain_protocol_invalid'))
      } else {
        session.ready = true
        session.resolveStartup()
      }

      return
    }

    if (record.method === 'brain.failed') {
      this.fail(session, codedError('matrix_local_brain_failed'))

      return
    }

    if (typeof record.id !== 'string' || record.method !== undefined) {
      this.fail(session, codedError('matrix_local_brain_protocol_invalid'))

      return
    }

    const pending = session.pending.get(record.id)

    if (!pending) { return }
    clearTimeout(pending.timer)
    session.pending.delete(record.id)

    if (record.error !== undefined) {
      pending.reject(codedError('matrix_local_brain_rpc_failed'))
    } else if (Object.hasOwn(record, 'result')) {
      pending.resolve(record.result)
    } else {
      pending.reject(codedError('matrix_local_brain_protocol_invalid'))
    }
  }

  private fail(session: Session, error: Error): void {
    if (session.stopped) { return }

    if (session.ready && this.syncAttempt && sameOwner(this.syncAttempt.owner, session.owner)) {
      this.syncAttempt = undefined
    }

    session.rejectStartup(error)
    this.rejectAllPending(session, error)

    void this.stopSession(session)
      .catch(() => this.log('matrix_local_brain_cleanup_failed'))
      .finally(() => { if (this.current === session) { this.current = undefined } })
  }

  private rejectAllPending(session: Session, error: Error): void {
    for (const [id, pending] of session.pending) {
      clearTimeout(pending.timer)
      session.pending.delete(id)
      pending.reject(error)
    }
  }

  private async stopSession(session: Session): Promise<void> {
    if (session.stopping) { return session.stopping }

    session.stopped = true
    const stopped = codedError('matrix_local_brain_stopped')
    session.rejectStartup(stopped)
    this.rejectAllPending(session, stopped)

    session.stopping = (async () => {
      const steps: Array<() => void> = [
        () => { try { session.child.stdin?.end() } catch { /* handled by escalation */ } },
        () => this.signal(session, 'SIGTERM'),
        () => this.signal(session, 'SIGKILL')
      ]

      for (const step of steps) {
        step()

        if (await this.waitForGroupGone(session, this.stopTimeoutMs)) {
          this.live.delete(session)

          return
        }
      }

      throw codedError('matrix_local_brain_stop_timeout')
    })()

    return session.stopping
  }

  private async waitForGroupGone(session: Session, timeoutMs: number): Promise<boolean> {
    const deadline = performance.now() + timeoutMs

    while (await this.groupAlive(session)) {
      if (performance.now() >= deadline) { return false }
      await delay(20)
    }

    return true
  }

  private signalRaw(session: Session, signal: NodeJS.Signals): void {
    if (process.platform !== 'win32' && session.processGroup) {
      process.kill(-session.processGroup, signal)
    } else {
      session.child.kill(signal)
    }
  }

  private signal(session: Session, signal: NodeJS.Signals): void {
    try {
      this.signalRaw(session, signal)
    } catch (error) {
      if (!this.isMissingProcess(error)) { throw codedError('matrix_local_brain_stop_failed') }
    }
  }

  private async groupAlive(session: Session): Promise<boolean> {
    if (process.platform === 'win32' || !session.processGroup) {
      return session.child.pid !== undefined && session.child.exitCode === null
    }

    try {
      process.kill(-session.processGroup, 0)

      return true
    } catch (error) {
      if (this.isMissingProcess(error)) { return false }

      if ((error as NodeJS.ErrnoException).code === 'EPERM') {
        try {
          const { stdout } = await execFileAsync('/bin/ps', ['-axo', 'pgid=,stat='], {
            encoding: 'utf8', env: { LC_ALL: 'C' }, maxBuffer: 1024 * 1024, timeout: PROCESS_GROUP_PROBE_TIMEOUT_MS
          })

          const rows = stdout.trim().split('\n')

          if (!stdout.trim() || rows.some(row => !/^\s*\d+\s+\S+\s*$/.test(row))) {
            throw codedError('matrix_local_brain_stop_failed')
          }

          return rows.some(row => {
            const [group, state] = row.trim().split(/\s+/)

            return Number(group) === session.processGroup && !state.startsWith('Z')
          })
        } catch {
          throw codedError('matrix_local_brain_stop_failed')
        }
      }

      throw codedError('matrix_local_brain_stop_failed')
    }
  }

  private isMissingProcess(error: unknown): boolean {
    return Boolean(error && typeof error === 'object' && (error as NodeJS.ErrnoException).code === 'ESRCH')
  }

  private validateOwner(owner: MatrixLocalBrainOwner): void {
    if (!ACCOUNT_KEY.test(owner.accountKey) || !Number.isSafeInteger(owner.generation) || owner.generation < 0) {
      throw codedError('matrix_local_brain_owner_invalid')
    }
  }
}
