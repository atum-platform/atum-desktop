import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, truncateSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { afterEach, expect, it } from 'vitest'

import { matrixDriveBundleHash, selectMatrixDriveEngine } from './drive-engine'

const fixtures: string[] = []
afterEach(() => {
  for (const file of fixtures.splice(0)) {
    rmSync(file, { recursive: true, force: true })
  }
})

async function fixture() {
  const home = realpathSync(mkdtempSync(path.join(tmpdir(), 'atum-drive-artifact-')))
  fixtures.push(home)
  const bundle = path.join(home, 'Engine.app')
  mkdirSync(path.join(bundle, 'Contents', 'MacOS'), { recursive: true })
  mkdirSync(path.join(bundle, 'Contents', 'Frameworks'))
  const binary = path.join(bundle, 'Contents', 'MacOS', 'engine')
  const library = path.join(bundle, 'Contents', 'Frameworks', 'sync.dylib')
  writeFileSync(binary, 'launcher')
  writeFileSync(library, 'sync library')
  const manifest = path.join(home, 'manifest.json')
  const value = {
    protocol: 1,
    binary: 'Engine.app/Contents/MacOS/engine',
    issuer: 'https://auth.test/',
    origin: 'https://drive.test',
    sha256: createHash('sha256').update('launcher').digest('hex'),
    bundleSha256: await matrixDriveBundleHash(bundle)
  }
  writeFileSync(manifest, JSON.stringify(value))

  return { home, bundle, binary, library, manifest, value }
}

it('checks dependency bytes as well as the launcher before selecting an engine', async () => {
  const f = await fixture()
  expect((await selectMatrixDriveEngine(f.manifest, f.value.issuer)).binary).toBe(f.binary)
  writeFileSync(f.library, 'replaced library')
  await expect(selectMatrixDriveEngine(f.manifest, f.value.issuer)).rejects.toThrow('matrix_drive_engine_invalid')
})

it('rejects an escaping library symlink and a foreign issuer', async () => {
  const f = await fixture()
  await expect(selectMatrixDriveEngine(f.manifest, 'https://foreign.test/')).rejects.toThrow()
  const outside = path.join(f.home, 'outside')
  writeFileSync(outside, 'external library')
  symlinkSync(outside, path.join(f.bundle, 'Contents', 'Frameworks', 'escaped.dylib'))
  await expect(matrixDriveBundleHash(f.bundle)).rejects.toThrow('matrix_drive_engine_invalid')
})

it('reports malformed manifests and dangling libraries with the bounded engine failure code', async () => {
  const f = await fixture()
  writeFileSync(f.manifest, JSON.stringify({ ...f.value, origin: 'not a url' }))
  await expect(selectMatrixDriveEngine(f.manifest, f.value.issuer)).rejects.toThrow('matrix_drive_engine_invalid')
  writeFileSync(f.manifest, 'broken json')
  await expect(selectMatrixDriveEngine(f.manifest, f.value.issuer)).rejects.toThrow('matrix_drive_engine_invalid')
  symlinkSync(path.join(f.home, 'missing'), path.join(f.bundle, 'Contents', 'Frameworks', 'dangling.dylib'))
  await expect(matrixDriveBundleHash(f.bundle)).rejects.toThrow('matrix_drive_engine_invalid')
})

it('refuses a linked bundle root and an oversized sparse file before reading its bytes', async () => {
  const f = await fixture()
  const linked = path.join(f.home, 'linked.app')
  symlinkSync(f.bundle, linked, 'dir')
  await expect(matrixDriveBundleHash(linked)).rejects.toThrow('matrix_drive_engine_invalid')
  truncateSync(f.library, 1_073_741_825)
  await expect(matrixDriveBundleHash(f.bundle)).rejects.toThrow('matrix_drive_engine_invalid')
})

it('hashes multi-chunk files and contained symlinks deterministically with exact format', async () => {
  const f = await fixture()
  const largePayload = Buffer.alloc(256 * 1024, 0x61)
  writeFileSync(f.library, largePayload)
  symlinkSync('sync.dylib', path.join(f.bundle, 'Contents', 'Frameworks', 'sync.current.dylib'))

  const expected = createHash('sha256')
    .update(JSON.stringify(['Contents/Frameworks/sync.current.dylib', 'link', 'sync.dylib']) + '\n')
    .update(
      JSON.stringify(['Contents/Frameworks/sync.dylib', 'file', createHash('sha256').update(largePayload).digest('hex')]) + '\n'
    )
    .update(
      JSON.stringify(['Contents/MacOS/engine', 'file', createHash('sha256').update('launcher').digest('hex')]) + '\n'
    )
    .digest('hex')

  expect(await matrixDriveBundleHash(f.bundle)).toBe(expected)
})
