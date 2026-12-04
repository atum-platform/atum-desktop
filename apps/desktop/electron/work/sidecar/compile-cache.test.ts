import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, expect, it, vi } from 'vitest'

import { createWorkCompileCache } from './compile-cache'

const roots: string[] = []

async function fixture(wait = false) {
  const root = await mkdtemp(join(tmpdir(), 'atum-compile-cache-test-'))
  roots.push(root)
  const runtime = join(root, 'work-runtime')
  await mkdir(runtime)
  const pin = join(runtime, 'pin.json')
  await writeFile(pin, 'original')
  const launch = join(root, 'launch.log')
  await writeFile(join(runtime, 't3'), `#!/bin/sh
printf '%s\\n' "$1" >> '${launch}'
${wait ? 'exec /bin/sleep 3' : 'exit 0'}
`, { mode: 0o700 })
  const cache = createWorkCompileCache(root, root)
  const directory = cache.directoryFor(root)!

  return { cache, directory, pin, launch, root }
}

afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => rm(root, { force: true, recursive: true })))
})

it('prepares a cache once for the installed pin and skips duplicate launches', async () => {
  const { cache, pin, launch, root } = await fixture()
  expect(cache.directoryFor(join(root, 'staged'))).toBeUndefined()
  await Promise.all([cache.warm(), cache.warm()])
  await cache.warm()
  expect(await readFile(launch, 'utf8')).toBe('--version\n')

  await writeFile(pin, 'new pin')
  await cache.warm()
  expect(await readFile(launch, 'utf8')).toBe('--version\n--version\n')
})

it('stops warming without recording an incomplete cache when Work opens or Desktop quits', async () => {
  const { cache, directory, launch } = await fixture(true)
  const warming = cache.warm()

  await vi.waitFor(async () => expect(await readFile(launch, 'utf8')).toBe('--version\n'))
  await cache.stop()
  await warming
  await expect(readFile(join(directory, 'runtime.json'))).rejects.toMatchObject({ code: 'ENOENT' })
})
