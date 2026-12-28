import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, readFile, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'

import { writeFileDurablyAsync } from '../session/files'

const exec = promisify(execFile)

export function workCompileCacheEnvironment(directory: string | undefined): Record<string, string> {
  return directory ? { NODE_COMPILE_CACHE: directory, NODE_COMPILE_CACHE_READONLY: '1' } : {}
}

/** Prepare Node's own compile cache while the sign-in browser is open. Work may start without it. */
export function createWorkCompileCache(resources: string, userData: string) {
  const runtime = join(resources, 'work-runtime')
  const directory = join(userData, 'work-code-cache')
  const receipt = join(directory, 'runtime.json')
  let warming: { controller: AbortController; done: Promise<void> } | undefined

  async function prepare(signal: AbortSignal) {
    const executable = await realpath(join(runtime, 't3'))
    const pin = await readFile(join(runtime, 'pin.json'), 'utf8')
    const stamp = JSON.stringify({ executable, pin })
    const previous = await readFile(receipt, 'utf8').catch(() => undefined)

    if (previous === stamp) {return}
    signal.throwIfAborted()
    if (previous) {await rm(directory, { recursive: true, force: true })}
    await mkdir(directory, { recursive: true, mode: 0o700 })
    const home = await mkdtemp(join(tmpdir(), 'atum-work-compile-'))

    try {
      await exec(executable, ['--version'], {
        cwd: home, signal, timeout: 5_000, maxBuffer: 16_384,
        env: { HOME: home, T3CODE_HOME: home, PATH: '/usr/bin:/bin', T3CODE_TELEMETRY_ENABLED: 'false', NODE_COMPILE_CACHE: directory }
      })
      signal.throwIfAborted()
      await writeFileDurablyAsync(receipt, stamp, { mode: 0o600 })
    } finally {
      await rm(home, { recursive: true, force: true })
    }
  }

  return {
    directoryFor: (target: string) => target === resources ? directory : undefined,
    warm(): Promise<void> {
      if (warming) {return warming.done}
      const controller = new AbortController()
      warming = {
        controller, done: prepare(controller.signal).catch(() => undefined).finally(() => {warming = undefined})
      }
      return warming.done
    },
    stop(): Promise<void> | undefined {
      warming?.controller.abort()
      return warming?.done
    }
  }
}
