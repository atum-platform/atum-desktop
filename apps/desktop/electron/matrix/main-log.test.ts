import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { afterEach, describe, expect, it, vi } from 'vitest'

import { MAIN_LOG_LIMIT, mirrorTaggedConsole } from './main-log'

const dirs: string[] = []

function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'matrix-main-log-'))
  dirs.push(dir)
  const seen: unknown[][] = []
  const target = { warn: (...args: unknown[]) => void seen.push(args), error: (...args: unknown[]) => void seen.push(args) }
  const logger = mirrorTaggedConsole(dir, target, () => new Date('2026-09-26T08:00:00.000Z'))

  return { dir, logger, seen, target, read: () => fs.readFileSync(path.join(dir, 'main.log'), 'utf8') }
}

afterEach(() => {
  for (const dir of dirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

describe('mirrorTaggedConsole', () => {
  it('drains ordinary bursts in order without a synchronous file append', async () => {
    const { logger, target, read } = setup()
    const sync = vi.spyOn(fs, 'appendFileSync')

    try {
      target.warn('[Matrix] first')
      await new Promise(resolve => setImmediate(resolve))
      target.warn('[Matrix] second')
      await logger.flush()
      expect(sync).not.toHaveBeenCalled()
      expect(read()).toMatch(/first\n.*second\n$/u)
    } finally {
      sync.mockRestore()
    }
  })

  it('keeps the console output and appends tagged warnings and errors with a timestamp', async () => {
    const { logger, seen, target, read } = setup()
    target.warn('[Matrix] assistant setup did not finish:', 'model', 'matrix_setup_failed')
    target.error('[Matrix] Hermes runtime unavailable:', new Error('matrix_runtime_missing'))
    await logger.flush()

    expect(seen).toHaveLength(2)
    expect(read()).toBe(
      '2026-09-26T08:00:00.000Z warn [Matrix] assistant setup did not finish: model matrix_setup_failed\n' +
        '2026-09-26T08:00:00.000Z error [Matrix] Hermes runtime unavailable: Error: matrix_runtime_missing\n'
    )
  })

  it('flushes the first line synchronously and never replays a drained batch', async () => {
    const { logger, target, read } = setup()
    target.warn('[Matrix] first')
    target.error('[Matrix] second')
    logger.flushSync()
    const written = read()
    expect(written).toMatch(/first\n.*second\n$/u)
    await new Promise(resolve => setImmediate(resolve))
    await logger.flush()
    expect(read()).toBe(written)
  })

  it('writes nothing for untagged library output', async () => {
    const { dir, logger, target } = setup()
    target.warn('room !abc:example sent an undecryptable event')
    target.error({ detail: 'x' })
    await logger.flush()

    expect(fs.existsSync(path.join(dir, 'main.log'))).toBe(false)
  })

  it('rotates once past the size limit, keeping the previous file', async () => {
    const { dir, logger, target, read } = setup()
    fs.writeFileSync(path.join(dir, 'main.log'), 'x'.repeat(MAIN_LOG_LIMIT + 1))
    target.warn('[Matrix] after rotation')
    await logger.flush()

    expect(fs.statSync(path.join(dir, 'main.old.log')).size).toBe(MAIN_LOG_LIMIT + 1)
    expect(read()).toBe('2026-09-26T08:00:00.000Z warn [Matrix] after rotation\n')
  })

  it('never throws when the log cannot be written', async () => {
    const { dir, logger, target } = setup()
    fs.rmSync(dir, { recursive: true, force: true })
    fs.writeFileSync(dir, 'a file where the directory should be')
    dirs.push(dir)

    expect(() => target.warn('[Matrix] unwritable')).not.toThrow()
    await expect(logger.flush()).resolves.toBeUndefined()
  })
})
