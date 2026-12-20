import { type ChildProcessWithoutNullStreams, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { constants } from 'node:fs'
import { lstat, open, readdir, readFile, readlink, realpath } from 'node:fs/promises'
import path from 'node:path'

import { ownedBackgroundChildren } from '../owned-background-children'

export interface MatrixDriveEngine {
  binary: string
  origin: string
  issuer: string
}

const MAX_BUNDLE_FILES = 10_000
const MAX_BUNDLE_BYTES = 1_073_741_824

async function hashFileStream(file: string, maxBytes: number): Promise<{ digest: string; bytes: number }> {
  // An async lookup and open can straddle a replacement. Don't follow a swapped link or
  // block a worker on a FIFO, and enforce the byte budget on the actual stream.
  const handle = await open(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0))
  try {
    const stat = await handle.stat()
    if (!stat.isFile() || stat.size > maxBytes) {throw new Error('matrix_drive_engine_invalid')}
    const hash = createHash('sha256')
    let bytes = 0
    for await (const chunk of handle.createReadStream({ autoClose: false })) {
      bytes += chunk.byteLength
      if (bytes > maxBytes) {throw new Error('matrix_drive_engine_invalid')}
      hash.update(chunk)
    }

    return { digest: hash.digest('hex'), bytes }
  } finally {
    await handle.close()
  }
}

/** Includes every library/resource and contained symlink, not just the launcher. */
export async function matrixDriveBundleHash(bundle: string): Promise<string> {
  try {
    return await bundleHash(bundle)
  } catch {
    throw new Error('matrix_drive_engine_invalid')
  }
}

async function bundleHash(bundle: string): Promise<string> {
  const [root, bundleStat] = await Promise.all([realpath(bundle), lstat(bundle)])

  if (bundleStat.isSymbolicLink() || root !== bundle) {
    throw new Error('matrix_drive_engine_invalid')
  }

  const hash = createHash('sha256')
  let count = 0
  let bytes = 0

  const walk = async (folder: string): Promise<void> => {
    const names = (await readdir(folder)).sort()

    for (const name of names) {
      if (++count > MAX_BUNDLE_FILES) {
        throw new Error('matrix_drive_engine_invalid')
      }

      const file = path.join(folder, name)
      const stat = await lstat(file)
      const relative = path.relative(root, file)

      if (stat.isSymbolicLink()) {
        const [resolved, target] = await Promise.all([realpath(file), readlink(file)])

        if (!resolved.startsWith(root + path.sep)) {
          throw new Error('matrix_drive_engine_invalid')
        }

        hash.update(JSON.stringify([relative, 'link', target]) + '\n')
      } else if (stat.isDirectory()) {
        await walk(file)
      } else if (stat.isFile()) {
        const remaining = MAX_BUNDLE_BYTES - bytes

        if (stat.size > remaining) {
          throw new Error('matrix_drive_engine_invalid')
        }

        const streamed = await hashFileStream(file, remaining)
        bytes += streamed.bytes

        if (bytes > MAX_BUNDLE_BYTES) {
          throw new Error('matrix_drive_engine_invalid')
        }

        hash.update(JSON.stringify([relative, 'file', streamed.digest]) + '\n')
      } else {
        throw new Error('matrix_drive_engine_invalid')
      }
    }
  }

  await walk(root)

  return hash.digest('hex')
}

/** Fixed packaged artifact or an explicit development manifest; never PATH discovery. */
export async function selectMatrixDriveEngine(manifestFile: string, issuer: string): Promise<MatrixDriveEngine> {
  try {
    return await selectEngine(manifestFile, issuer)
  } catch {
    throw new Error('matrix_drive_engine_invalid')
  }
}

async function selectEngine(manifestFile: string, issuer: string): Promise<MatrixDriveEngine> {
  const manifest = JSON.parse(await readFile(manifestFile, 'utf8')) as {
    protocol?: unknown
    binary?: unknown
    sha256?: unknown
    bundleSha256?: unknown
    origin?: unknown
    issuer?: unknown
  }

  if (
    manifest.protocol !== 1 ||
    manifest.issuer !== issuer ||
    typeof manifest.binary !== 'string' ||
    path.isAbsolute(manifest.binary) ||
    manifest.binary.split(/[\\/]/).some(part => !part || part === '..' || part === '.') ||
    typeof manifest.sha256 !== 'string' ||
    !/^[a-f0-9]{64}$/.test(manifest.sha256) ||
    typeof manifest.bundleSha256 !== 'string' ||
    !/^[a-f0-9]{64}$/.test(manifest.bundleSha256) ||
    typeof manifest.origin !== 'string'
  ) {
    throw new Error('matrix_drive_engine_invalid')
  }

  const origin = new URL(manifest.origin)

  if (
    origin.protocol !== 'https:' ||
    origin.username ||
    origin.password ||
    origin.search ||
    origin.hash ||
    origin.pathname !== '/'
  ) {
    throw new Error('matrix_drive_engine_invalid')
  }

  const root = await realpath(path.dirname(manifestFile))
  const binary = path.join(root, manifest.binary)
  const [binaryStat, binaryReal] = await Promise.all([lstat(binary), realpath(binary)])

  if (
    binaryStat.isSymbolicLink() ||
    !binaryStat.isFile() ||
    !binaryReal.startsWith(root + path.sep) ||
    binaryStat.size > MAX_BUNDLE_BYTES ||
    (await hashFileStream(binary, MAX_BUNDLE_BYTES)).digest !== manifest.sha256
  ) {
    throw new Error('matrix_drive_engine_invalid')
  }

  const bundle = path.join(root, manifest.binary.split('/')[0])

  if (!bundle.endsWith('.app') || (await matrixDriveBundleHash(bundle)) !== manifest.bundleSha256) {
    throw new Error('matrix_drive_engine_invalid')
  }

  return { binary, origin: origin.origin, issuer }
}

export function spawnMatrixDriveEngine(engine: MatrixDriveEngine): ChildProcessWithoutNullStreams {
  return ownedBackgroundChildren.track(spawn(engine.binary, ['--atum-engine'], {
    stdio: ['pipe', 'pipe', 'pipe'],
    env: { HOME: process.env.HOME, TMPDIR: process.env.TMPDIR, LANG: process.env.LANG, USER: process.env.USER },
    windowsHide: true
  }))
}
