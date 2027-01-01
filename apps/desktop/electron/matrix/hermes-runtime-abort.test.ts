/**
 * The failure logged at every launch, "model check failed once, retrying: Error: Hermes
 * backend: exited before port announcement (SIGTERM)", is exactly what the app's own abort
 * of a starting Hermes looks like: the abort sends SIGTERM to the backend's process group
 * before it announces its port (G1-13). Only the process is faked here; the port watcher
 * is the real one.
 */
import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'

import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ spawn: vi.fn(), connect: vi.fn() }))

vi.mock('node:child_process', () => ({ spawn: mocks.spawn, execFile: vi.fn() }))
vi.mock('node:fs', () => ({
  existsSync: vi.fn(() => false),
  readFileSync: vi.fn(() => 'plugins: {load_timeout_seconds: 120}\nsecurity: {allow_lazy_installs: false}'),
  mkdirSync: vi.fn(),
  statSync: vi.fn(() => ({ isDirectory: () => true }))
}))
vi.mock('../../../shared/src/json-rpc-gateway', () => ({
  JsonRpcGatewayClient: class {
    connect = mocks.connect
    onState = () => () => {}
    close = vi.fn()
  }
}))

import { openMatrixHermes, readMatrixHermesCatalog } from './hermes-runtime'

const config = { python: '/fixture/python', source: '/fixture/source', profiles: '/fixture/profiles' }

function starting() {
  const child = Object.assign(new EventEmitter(), {
    stdin: new PassThrough(),
    stdout: new PassThrough(),
    stderr: new PassThrough(),
    kill: vi.fn((signal: string) => {
      queueMicrotask(() => child.emit('exit', null, signal))

      return true
    })
  })

  mocks.spawn.mockReturnValue(child)

  return child
}

beforeEach(() => {
  vi.resetAllMocks()
  mocks.connect.mockResolvedValue(undefined)
})

describe("a starting Hermes that the app's own abort ends (G1-13)", () => {
  it('fails as "exited before port announcement (SIGTERM)", the line every launch logged', async () => {
    const child = starting()
    const abort = new AbortController()
    const opening = openMatrixHermes(config, { owner: 'owner', executorId: 'executor', signal: abort.signal })

    // The agent's host, still connecting, ended the model check's slot.
    abort.abort()

    await expect(opening).rejects.toThrow('Atum backend: exited before port announcement (SIGTERM)')
    expect(child.kill).toHaveBeenCalledWith('SIGTERM')
  })

  it('starts normally when nothing ends it', async () => {
    const child = starting()
    const opening = openMatrixHermes(config, { owner: 'owner', executorId: 'executor', signal: new AbortController().signal })

    child.stdout.write('HERMES_BACKEND_READY port=43123\n')
    const connection = await opening

    expect(child.kill).not.toHaveBeenCalled()
    await connection.close()
    expect(child.kill).toHaveBeenCalledWith('SIGTERM')
  })
})

describe('a scheduled connection refresh', () => {
  const input = (signal: AbortSignal) => ({ owner: 'owner', executorId: 'executor', signal })

  it('returns both start slots when the OS refuses to create the pipes', async () => {
    const request = input(new AbortController().signal)

    for (const launch of [readMatrixHermesCatalog, openMatrixHermes]) {
      const failed = new EventEmitter()
      mocks.spawn.mockReturnValueOnce(failed)
      await expect(launch(config, request)).rejects.toThrow('matrix_hermes_start_failed')
      expect(() => failed.emit('error', new Error('EMFILE'))).not.toThrow()
      failed.emit('close', -24)
    }

    const first = starting()
    const a = readMatrixHermesCatalog(config, request)
    const second = starting()
    const b = readMatrixHermesCatalog(config, request)
    expect(mocks.spawn).toHaveBeenCalledTimes(4)

    for (const child of [first, second]) {
      child.stdout.write('{}')
      child.emit('close', 0)
    }

    await expect(Promise.all([a, b])).resolves.toEqual([{}, {}])
  })

  it('uses the isolated profile and subscription without starting the HTTP or job services', async () => {
    const child = starting()
    const result = readMatrixHermesCatalog(config, input(new AbortController().signal))
    const [python, args, options] = mocks.spawn.mock.calls[0]!
    expect(python).toBe(config.python)
    expect(args).toEqual(['-s', '-P', '-B', '-m', 'hermes_cli.atum_connection_catalog'])
    expect(options.env.HERMES_HOME).toMatch(/^\/fixture\/profiles\/[a-f0-9]{64}$/u)
    expect(options.env.HERMES_DESKTOP_CRON).toBe('0')
    expect(options.env.HERMES_DISABLE_LAZY_INSTALLS).toBe('1')
    expect(options.env.HERMES_DASHBOARD_SESSION_TOKEN).toBeUndefined()
    child.stdout.write('{"available":')
    child.stdout.write('true}')
    child.emit('close', 0)
    await expect(result).resolves.toEqual({ available: true })
    expect(mocks.connect).not.toHaveBeenCalled()
  })

  it.each(['abort', 'timeout', 'overflow', 'invalid', 'exit'])('waits for close on %s and discards private output', async reason => {
    vi.useFakeTimers()

    try {
      const child = starting()
      const abort = new AbortController()
      const result = readMatrixHermesCatalog(config, input(abort.signal))
      const settled = vi.fn()
      void result.then(settled, settled)
      child.stderr.write('discard this diagnostic')
      child.stdout.write(reason === 'invalid' ? 'private diagnostic' : '{}')

      if (reason === 'abort') {abort.abort()}

      if (reason === 'timeout') {vi.advanceTimersByTime(60_000)}

      if (reason === 'overflow') {child.stdout.write(Buffer.alloc(8 * 1024 * 1024))}

      if (!['invalid', 'exit'].includes(reason)) {
        expect(child.kill).toHaveBeenCalledWith('SIGKILL')
      }

      await Promise.resolve()
      expect(settled).not.toHaveBeenCalled()
      child.emit('close', reason === 'exit' ? 1 : 0)
      await expect(result).rejects.toThrow(/^matrix_catalog_unavailable$/)
      expect(vi.getTimerCount()).toBe(0)
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('private occurrence uses the existing process owner', () => {
  it('isolates home and credentials and disables the ticker even when requested', async () => {
    const child = starting()
    const executionId = '00000000-0000-4000-8000-4dbb758e437f'
    const abort = new AbortController()

    const opening = openMatrixHermes({ ...config, subscriptionEnv: () => ({ SECRET: 'subscription' }) }, {
      owner: 'owner', executorId: 'executor', signal: abort.signal, runJobs: true,
      occurrence: { executionId, modelBaseUrl: 'http://127.0.0.1:12345/v1', modelKey: 'g'.repeat(43) }
    })

    child.stdout.write('HERMES_BACKEND_READY port=43123\n')
    const connection = await opening
    const env = mocks.spawn.mock.calls[0]![2].env
    expect(env.HERMES_HOME).toMatch(new RegExp(`/occurrences/${executionId}$`))
    expect(env.HERMES_DESKTOP_CRON).toBe('0')
    expect(env.SECRET).toBeUndefined()
    expect(env.HERMES_SHARED_AUTH_DIR).toBe(`${env.HERMES_HOME}/auth`)
    expect(env.ATUM_DESKTOP_JOB_EXECUTION).toBe(executionId)
    abort.abort()
    await connection.close()
    expect(connection.signal.aborted).toBe(true)
    expect(child.kill).toHaveBeenCalledWith('SIGTERM')
  })

  it('refuses invalid occurrence capability before spawning', async () => {
    starting()
    await expect(openMatrixHermes(config, {
      owner: 'owner', executorId: 'executor', signal: new AbortController().signal,
      occurrence: { executionId: '../escape', modelBaseUrl: 'https://remote/v1', modelKey: 'g'.repeat(43) }
    })).rejects.toThrow('matrix_occurrence_invalid')
    expect(mocks.spawn).not.toHaveBeenCalled()
  })
})
