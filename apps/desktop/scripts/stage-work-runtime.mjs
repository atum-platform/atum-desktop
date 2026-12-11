import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { access, copyFile, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { work } = require('../runtime-tools.json')
const sidecar = fileURLToPath(new URL('../electron/work/sidecar', import.meta.url))

/** Validate the bundled palette with the pinned Work CLI before enabling the fresh-home seed. */
export async function stageWorkTheme(directory) {
  const runtime = resolve(directory)
  const proofHome = await mkdtemp(join(runtime, '.theme-proof-'))
  const theme = join(runtime, 'atum.json')

  try {
    execFileSync(join(runtime, 't3'), ['theme', 'set', theme], {
      cwd: proofHome,
      env: { HOME: proofHome, T3CODE_HOME: proofHome, PATH: '/usr/bin:/bin', T3CODE_TELEMETRY_ENABLED: 'false' },
      stdio: 'ignore',
      timeout: 15_000
    })
    const [shipped, published, settings] = await Promise.all([
      readFile(theme), readFile(join(proofHome, 'userdata', 'themes', 'atum.json')),
      readFile(join(proofHome, 'userdata', 'settings.json'), 'utf8')
    ])

    if (!published.equals(shipped) || JSON.parse(settings).defaultTheme !== 'atum') {
      throw new Error('Work did not publish the bundled Atum theme as its default')
    }

    await writeFile(join(runtime, 'atum-theme.sha256'), createHash('sha256').update(shipped).digest('hex'))
  } finally {
    await rm(proofHome, { force: true, recursive: true })
  }
}

/** `work-runtime/pin.json`: the Work release identity (version + source archive digest) and the server binary digest. */
export function workPinManifest(serverSha256, pinned = work) {
  return { version: pinned.version, sha256: serverSha256, archiveSha256: pinned.sha256 }
}

export async function stageWorkRuntime({ resources, platform, arch, archive }) {
  if (!archive || platform !== 'darwin' || arch !== 'arm64') {
    return
  }

  const hash = createHash('sha256')
  for await (const chunk of createReadStream(archive)) {
    hash.update(chunk)
  }
  if (hash.digest('hex') !== work.sha256) {
    throw new Error('Work archive does not match the pinned SHA-256')
  }

  const target = join(resources, 'work-runtime')
  const scratch = await mkdtemp(join(resources, '.work-runtime-'))

  try {
    execFileSync('/usr/bin/tar', [
      '-xzf', archive, '--no-mac-metadata', '--exclude', '._*', '--strip-components', '1', '-C', scratch
    ], { stdio: 'inherit' })
    await Promise.all(['t3', 'LICENSE', 'licenses', 'client/index.html', 'node_modules', 'resource-monitor']
      .map(path => access(join(scratch, path))))
    execFileSync('/usr/bin/lipo', ['-verify_arch', 'arm64', join(scratch, 't3')])
    await Promise.all(['supervisor.py', 'atum.json'].map(file => copyFile(join(sidecar, file), join(scratch, file))))
    if (process.platform === platform && process.arch === arch) {
      await stageWorkTheme(scratch)
    }
    // The pin this build ships, for main's update driver (`readShippedPin`). Two separate facts:
    // - `archiveSha256` is the identity of the Work release: the verified source archive above. It stays the same
    //   when the same release is packaged again.
    // - `sha256` is the integrity of the server binary as shipped. Release signing re-signs `t3` with a timestamp and
    //   rewrites only this field (Platform matrix-after-sign.mjs), so two builds of one release differ here.
    const server = createHash('sha256')
    for await (const chunk of createReadStream(join(scratch, 't3'))) {
      server.update(chunk)
    }
    await writeFile(join(scratch, 'pin.json'), JSON.stringify(workPinManifest(server.digest('hex'))))
    await rename(scratch, target)
  } finally {
    await rm(scratch, { force: true, recursive: true })
  }
}
