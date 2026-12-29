import { execFile } from 'node:child_process'
import { userInfo } from 'node:os'
import * as path from 'node:path'

const START_MARKER = '__T3CODE_ENV_PATH_START__'
const END_MARKER = '__T3CODE_ENV_PATH_END__'
const DEBUG_TRAP_SHELLS = new Set(['bash', 'zsh', 'sh', 'ksh', 'ksh93'])

function capturePathCommand(shell: string): string {
  const name = path.basename(shell).toLowerCase()

  if (name === 'fish') {
    return `printf '%s\\n' '${START_MARKER}'; string join : -- $PATH; printf '%s\\n' '${END_MARKER}'`
  }

  const body = `printf '%s\\n%s\\n%s\\n' '${START_MARKER}' "$PATH" '${END_MARKER}'`

  return DEBUG_TRAP_SHELLS.has(name) ? `(trap - DEBUG) 2>/dev/null && trap - DEBUG; ${body}` : body
}

let cachedPath: { path: Promise<string>; signal?: AbortSignal } | undefined

/** Share concurrent captures; retain only successful captures across starts. */
export function loginShellPath(env: NodeJS.ProcessEnv = process.env, signal?: AbortSignal): Promise<string> {
  if (signal?.aborted) { return Promise.reject(signal.reason) }
  if (env !== process.env) { return captureLoginShellPath(env, signal).then(result => result.path) }

  if (!cachedPath || cachedPath.signal?.aborted) {
    const pending = captureLoginShellPath(env, signal).then(
      result => {
        if (cachedPath?.path === pending) { cachedPath = result.captured ? { path: pending } : undefined }

        return result.path
      },
      error => {
        if (cachedPath?.path === pending) { cachedPath = undefined }
        throw error
      }
    )
    cachedPath = { path: pending, signal }
  }

  return cachedPath.path
}

async function captureLoginShellPath(
  env: NodeJS.ProcessEnv,
  signal?: AbortSignal
): Promise<{ path: string; captured: boolean }> {
  let userShell: string | undefined

  try { userShell = userInfo().shell ?? undefined } catch { /* account lookup unavailable */ }

  const shells = [
    ...new Set([env.SHELL, userShell, process.platform === 'darwin' ? '/bin/zsh' : '/bin/bash'].filter(Boolean))
  ] as string[]

  for (const shell of shells) {
    signal?.throwIfAborted()
    const output = await new Promise<string>(resolve => {
      execFile(
        shell,
        ['-ilc', capturePathCommand(shell)],
        { env, signal, timeout: 6000, killSignal: 'SIGKILL', maxBuffer: 1024 * 1024 },
        (error, stdout) => resolve(error ? '' : stdout)
      )
    })
    signal?.throwIfAborted()

    const prefix = `${START_MARKER}\n`
    const start = output.lastIndexOf(prefix)
    const end = output.indexOf(END_MARKER, start)
    const captured = start >= 0 && end > start ? output.slice(start + prefix.length, end).trim() : ''

    if (captured) {
      return { path: [captured, env.PATH].filter(Boolean).join(':'), captured: true }
    }
  }

  return { path: env.PATH ?? '', captured: false }
}
