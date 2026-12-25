/**
 * Native Swift helper (`atum-apple-bridge`) process runner & binary resolver.
 * Spawns the compiled Mach-O helper directly (zero shell), feeds ONE bounded JSON
 * command on stdin (<= 40 KiB), reads ONE bounded JSON response on stdout, and never
 * logs Apple content.
 */
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'

import {
  APPLE_MAC_OPERATIONS,
  APPLE_MAC_PARAMS,
  type AppleMacOp,
  type AppleMacSource,
  type AppleMacSourceState
} from './contract'
import {
  type AppleMacBackend,
  type AppleMacBackendExecResult,
  type AppleMacBackendPrepareResult,
  type AppleMacNativeStatus
} from './gate'

export const ATUM_APPLE_BRIDGE_BINARY = 'atum-apple-bridge' as const

export interface ResolveAppleBridgeOptions {
  readonly resourcesPath?: string
  readonly appRoot?: string
  readonly explicitPath?: string
}

/** Resolves the unpacked signed `atum-apple-bridge` binary in packaged or dev builds. */
export function resolveAppleBridgeBinary(options: ResolveAppleBridgeOptions = {}): string | null {
  const candidates: string[] = []

  if (options.explicitPath) {
    candidates.push(options.explicitPath)
  }

  if (options.resourcesPath) {
    candidates.push(path.join(options.resourcesPath, 'app.asar.unpacked', ATUM_APPLE_BRIDGE_BINARY))
    candidates.push(path.join(options.resourcesPath, ATUM_APPLE_BRIDGE_BINARY))
  }

  if (options.appRoot) {
    candidates.push(path.join(options.appRoot, ATUM_APPLE_BRIDGE_BINARY))
    candidates.push(path.join(options.appRoot, 'dist-matrix', ATUM_APPLE_BRIDGE_BINARY))
    candidates.push(path.join(options.appRoot, 'dist', ATUM_APPLE_BRIDGE_BINARY))
  }

  for (const candidate of candidates) {
    if (candidate && existsSync(candidate)) {
      return candidate
    }
  }

  return null
}

export interface RunAppleBridgeOptions {
  readonly binaryPath: string
  readonly payload: Record<string, unknown>
  readonly timeoutMs?: number
  readonly signal?: AbortSignal
}

const MAX_HELPER_STDOUT_BYTES = 131_072

/** Invokes `atum-apple-bridge` directly with ONE JSON command on stdin and parses ONE JSON object from stdout. */
export function runAtumAppleBridge(options: RunAppleBridgeOptions): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    if (options.signal?.aborted) {
      reject(new Error('cancelled'))

      return
    }

    const encoded = Buffer.from(JSON.stringify(options.payload), 'utf8')

    // Display-only JSON contains a second level of escaping for the exact preview.
    const cap = options.payload.op === 'confirm' ? 3 * APPLE_MAC_PARAMS.request_max_bytes : APPLE_MAC_PARAMS.request_max_bytes

    if (encoded.byteLength > cap) {
      reject(new Error('invalid_request'))

      return
    }

    const child = spawn(options.binaryPath, [], {
      stdio: ['pipe', 'pipe', 'ignore'],
      windowsHide: true
    })

    const chunks: Buffer[] = []
    let totalBytes = 0
    let settled = false
    let safetyTimer: ReturnType<typeof setTimeout> | undefined

    const cleanup = () => {
      if (timer) {
        clearTimeout(timer)
      }

      if (safetyTimer) {
        clearTimeout(safetyTimer)
        safetyTimer = undefined
      }

      options.signal?.removeEventListener('abort', onAbort)
    }

    const finishReject = (err: Error) => {
      if (settled) {
        return
      }

      settled = true
      cleanup()

      try {
        child.kill('SIGKILL')
      } catch {
        // Already exited.
      }

      reject(err)
    }

    const finishResolve = (value: Record<string, unknown>) => {
      if (settled) {
        return
      }

      settled = true
      cleanup()
      resolve(value)
    }

    const onAbort = () => {
      if (settled) {
        return
      }

      // For JXA reads and target inspection the Swift process owns the ten-second
      // watchdog. Keep it alive to reap osascript even after the caller stops,
      // but settle immediately, drain stdout, and arm a safety-net reaper if Swift hangs.
      const target = options.payload.target_op ?? options.payload.op

      if (typeof target === 'string' && /^(notes|mail)\./.test(target)) {
        settled = true
        cleanup()
        chunks.length = 0
        child.stdout.removeAllListeners('data')
        child.stdout.resume()

        safetyTimer = setTimeout(() => {
          safetyTimer = undefined

          try {
            child.kill('SIGKILL')
          } catch {
            // Already exited.
          }
        }, APPLE_MAC_PARAMS.jxa_exec_timeout_ms + 5_000)
        safetyTimer.unref?.()
        child.once('close', () => {
          if (safetyTimer) {
            clearTimeout(safetyTimer)
            safetyTimer = undefined
          }
        })

        reject(new Error('cancelled'))

        return
      }

      finishReject(new Error('cancelled'))
    }
    options.signal?.addEventListener('abort', onAbort, { once: true })

    const timeoutMs = options.timeoutMs ?? APPLE_MAC_PARAMS.silent_window_ms
    const timer = setTimeout(() => {
      finishReject(new Error('timeout'))
    }, timeoutMs)

    timer.unref?.()

    child.stdout.on('data', (chunk: Buffer) => {
      totalBytes += chunk.byteLength

      if (totalBytes > MAX_HELPER_STDOUT_BYTES) {
        finishReject(new Error('response_too_large'))

        return
      }

      chunks.push(chunk)
    })

    child.once('error', () => {
      finishReject(new Error('helper_spawn_failed'))
    })

    child.once('close', code => {
      if (settled) {
        return
      }

      const raw = Buffer.concat(chunks).toString('utf8').trim()

      if (!raw) {
        finishReject(new Error(code === 0 ? 'empty_response' : 'internal_error'))

        return
      }

      try {
        const parsed: unknown = JSON.parse(raw)

        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          finishReject(new Error('invalid_helper_response'))

          return
        }

        finishResolve(parsed as Record<string, unknown>)
      } catch {
        finishReject(new Error('invalid_helper_response'))
      }
    })

    child.stdin.on('error', () => {
      // Handled via close/error event.
    })
    child.stdin.end(encoded)
  })
}

export interface NativePermissionRequestResponse {
  readonly ok: boolean
  readonly source: AppleMacSource
  readonly granted: boolean
  readonly state: AppleMacSourceState
}

/** Creates an `AppleMacBackend` backed by the compiled Swift `atum-apple-bridge` binary. */
export function createSwiftAppleMacBackend(options: {
  readonly resolveBinary: () => string | null
  readonly run?: typeof runAtumAppleBridge
}): AppleMacBackend & {
  requestPermission(source: AppleMacSource, signal?: AbortSignal): Promise<NativePermissionRequestResponse>
} {
  const run = options.run ?? runAtumAppleBridge

  const binaryOrThrow = (): string => {
    const bin = options.resolveBinary()

    if (!bin) {
      throw new Error('helper_unavailable')
    }

    return bin
  }

  return {
    async status(signal?: AbortSignal): Promise<AppleMacNativeStatus> {
      const bin = options.resolveBinary()

      if (!bin) {
        return {
          calendar: 'needs_permission',
          reminders: 'needs_permission',
          contacts: 'needs_permission',
          notes: 'needs_permission',
          mail: 'needs_permission',
          mac_awake: true,
          screen_locked: false
        }
      }

      const raw = await run({
        binaryPath: bin,
        payload: { op: 'status', args: {} },
        timeoutMs: APPLE_MAC_PARAMS.jxa_exec_timeout_ms,
        signal
      })

      if (raw.ok !== true || !raw.result || typeof raw.result !== 'object') {
        throw new Error(typeof raw.error === 'string' ? raw.error : 'internal_error')
      }

      return raw.result as AppleMacNativeStatus
    },

    async prepareWrite(
      op: AppleMacOp,
      args: Record<string, unknown>,
      signal: AbortSignal
    ): Promise<AppleMacBackendPrepareResult> {
      const bin = binaryOrThrow()
      const opSpec = APPLE_MAC_OPERATIONS[op]
      const timeoutMs =
        opSpec.engine === 'pinned_jxa'
          ? APPLE_MAC_PARAMS.jxa_exec_timeout_ms + 2_000
          : APPLE_MAC_PARAMS.silent_window_ms

      const raw = await run({
        binaryPath: bin,
        payload: { op: 'prepare', target_op: op, args },
        timeoutMs,
        signal
      })

      if (raw.ok === true && (!raw.target_revision || typeof raw.target_revision !== 'string')) {
        return { ok: false, error: 'stale_revision', not_saved: true }
      }

      return raw as unknown as AppleMacBackendPrepareResult
    },

    async execute(
      op: AppleMacOp,
      args: Record<string, unknown>,
      execOptions: { readonly confirmed: boolean; readonly expectedRevision?: string; readonly signal: AbortSignal }
    ): Promise<AppleMacBackendExecResult> {
      const bin = binaryOrThrow()
      const opSpec = APPLE_MAC_OPERATIONS[op]
      const timeoutMs =
        opSpec.engine === 'pinned_jxa'
          ? APPLE_MAC_PARAMS.jxa_exec_timeout_ms + 2_000
          : APPLE_MAC_PARAMS.silent_window_ms

      try {
        const raw = await run({
          binaryPath: bin,
          payload: {
            op,
            args,
            confirmed: execOptions.confirmed,
            ...(execOptions.expectedRevision ? { expected_revision: execOptions.expectedRevision } : {})
          },
          timeoutMs,
          signal: execOptions.signal
        })

        return raw as unknown as AppleMacBackendExecResult
      } catch (error) {
        if (error instanceof Error && error.message === 'timeout') {
          if (opSpec.engine === 'pinned_jxa' && opSpec.kind !== 'read') {
            return { ok: false, error: 'timeout', jxa_timeout_after_write: true }
          }

          return { ok: false, error: 'timeout', not_saved: opSpec.kind === 'read' }
        }

        throw error
      }
    },

    async requestPermission(source: AppleMacSource, signal?: AbortSignal): Promise<NativePermissionRequestResponse> {
      const bin = options.resolveBinary()

      if (!bin) {
        return { ok: false, source, granted: false, state: 'needs_permission' }
      }

      const raw = await run({
        binaryPath: bin,
        payload: { op: 'request-permission', args: { source } },
        timeoutMs: 60_000,
        signal
      })

      return {
        ok: raw.ok === true,
        source,
        granted: raw.granted === true,
        state:
          raw.state === 'ready' ||
          raw.state === 'off' ||
          raw.state === 'needs_permission' ||
          raw.state === 'restricted' ||
          raw.state === 'app_not_running'
            ? raw.state
            : 'needs_permission'
      }
    }
  }
}
