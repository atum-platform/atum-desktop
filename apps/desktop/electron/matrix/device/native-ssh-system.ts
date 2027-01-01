import { execFile } from 'node:child_process'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { constants as fsConstants, type Stats } from 'node:fs'
import { access, chmod, type FileHandle, lstat, mkdir, open, readdir, readFile, rename, rm } from 'node:fs/promises'
import { homedir, userInfo } from 'node:os'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { promisify } from 'node:util'

import { syncDirectoryAsync, writeFileDurablyAsync } from '../../work/session/files'

import { managedKeys, type NativeSshSystem } from './native-ssh'
import { nativeSshSession } from './native-ssh-session'

const exec = promisify(execFile)
const LABEL = 'com.atum.desktop.native-ssh'
const HASH_CHUNK_BYTES = 256 * 1024
const READ_FLAGS = fsConstants.O_RDONLY | (fsConstants.O_NONBLOCK ?? 0)
const READ_NOFOLLOW_FLAGS = READ_FLAGS | (fsConstants.O_NOFOLLOW ?? 0)
const xml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

async function absent(error: unknown): Promise<string> {
  if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
    return ''
  }

  throw new Error('native_ssh_file_failed')
}

async function noSymlink(file: string): Promise<void> {
  const stat = await lstat(file).catch(error => {
    if (error.code !== 'ENOENT') {
      throw error
    }

    return null
  })

  if (stat?.isSymbolicLink()) {
    throw new Error('native_ssh_symlink')
  }
}

async function atomic(file: string, content: string, mode: number): Promise<void> {
  await noSymlink(file)
  await writeFileDurablyAsync(file, content, { mode, ensureParentDir: false })
}

function isOwnedBy(info: Stats, expectedUid?: number): boolean {
  const uid = expectedUid ?? (typeof process.getuid === 'function' ? process.getuid() : undefined)

  return uid === undefined || info.uid === uid
}

function isSafeOwnedFile(info: Stats, mode: number, expectedUid?: number): boolean {
  return info.isFile() && (info.mode & 0o7777) === mode && info.nlink === 1 && isOwnedBy(info, expectedUid)
}

interface ExistingTextFile {
  bytes: Buffer
  text: string
  safe: boolean
}

async function readRegularTextNoFollow(
  file: string,
  mode: number,
  options: { expectedUid?: number; expectedSize?: number; repairUnreadable?: boolean } = {}
): Promise<ExistingTextFile | null> {
  await noSymlink(file)

  let handle: FileHandle

  try {
    handle = await open(file, READ_NOFOLLOW_FLAGS)
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code

    if (code === 'ENOENT') {
      return null
    }

    if (code === 'ELOOP') {
      throw new Error('native_ssh_symlink')
    }

    if (options.repairUnreadable && code === 'EACCES') {
      return null
    }

    throw new Error('native_ssh_file_failed')
  }

  try {
    const info = await handle.stat()

    if (!info.isFile()) {
      if (options.repairUnreadable) {
        return null
      }

      throw new Error('native_ssh_file_failed')
    }

    if (options.expectedSize !== undefined && info.size !== options.expectedSize) {
      return null
    }

    const bytes = await handle.readFile()

    return {
      bytes,
      text: bytes.toString('utf8'),
      safe: isSafeOwnedFile(info, mode, options.expectedUid)
    }
  } finally {
    await handle.close()
  }
}

async function writeTextIfChanged(
  file: string,
  content: string,
  mode: number,
  expectedUid?: number
): Promise<void> {
  const expected = Buffer.from(content, 'utf8')

  const existing = await readRegularTextNoFollow(file, mode, {
    expectedUid,
    expectedSize: expected.byteLength,
    repairUnreadable: true
  })

  if (existing?.safe && existing.bytes.equals(expected)) {
    return
  }

  await atomic(file, content, mode)
}

async function hashOpenFile(
  handle: FileHandle,
  buffer: Buffer,
  onChunk?: (slice: Buffer) => Promise<void>
): Promise<{ digest: string; size: number }> {
  const hash = createHash('sha256')
  let size = 0

  while (true) {
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, null)

    if (bytesRead <= 0) {
      break
    }

    const slice = buffer.subarray(0, bytesRead)
    hash.update(slice)

    if (onChunk) {
      await onChunk(slice)
    }

    size += bytesRead
  }

  return { digest: hash.digest('hex'), size }
}

async function hashRegularFile(filePath: string, buffer: Buffer): Promise<{ digest: string; size: number }> {
  const handle = await open(filePath, READ_FLAGS)

  try {
    const info = await handle.stat()

    if (!info.isFile()) {
      throw new Error('native_ssh_file_failed')
    }

    return await hashOpenFile(handle, buffer)
  } finally {
    await handle.close()
  }
}

async function verifyStagedBinary(
  stagedBinary: string,
  expectedSize: number,
  expectedDigest: string,
  buffer: Buffer,
  expectedUid?: number
): Promise<boolean> {
  let handle: FileHandle

  try {
    handle = await open(stagedBinary, READ_NOFOLLOW_FLAGS)
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code

    if (code === 'ENOENT' || code === 'EACCES') {
      return false
    }

    if (code === 'ELOOP') {
      throw new Error('native_ssh_symlink')
    }

    throw error
  }

  try {
    const info = await handle.stat()

    if (!info.isFile() || info.nlink !== 1 || !isOwnedBy(info, expectedUid) || info.size !== expectedSize) {
      return false
    }

    const { digest, size } = await hashOpenFile(handle, buffer)

    if (size !== expectedSize || digest !== expectedDigest) {
      return false
    }

    if ((info.mode & 0o7777) !== 0o755) {
      await handle.chmod(0o755)
    }

    return true
  } finally {
    await handle.close()
  }
}

async function writeAll(handle: FileHandle, slice: Buffer): Promise<void> {
  let offset = 0

  while (offset < slice.byteLength) {
    const { bytesWritten } = await handle.write(slice, offset, slice.byteLength - offset)

    if (bytesWritten <= 0) {
      throw new Error('native_ssh_file_failed')
    }

    offset += bytesWritten
  }
}

async function stageHelperDurably(
  sourceBinary: string,
  stagedBinary: string,
  expectedSize: number,
  expectedDigest: string,
  buffer: Buffer
): Promise<void> {
  const directory = path.dirname(stagedBinary)
  const temporary = path.join(directory, `.atum-save-${randomBytes(16).toString('hex')}.tmp`)
  const writeFlags = fsConstants.O_WRONLY | fsConstants.O_CREAT | fsConstants.O_EXCL | (fsConstants.O_NOFOLLOW ?? 0)
  let sourceHandle: FileHandle | null = null
  let tempHandle: FileHandle | null = null
  let ownsTemporary = false

  try {
    sourceHandle = await open(sourceBinary, READ_FLAGS)
    const sourceInfo = await sourceHandle.stat()

    if (!sourceInfo.isFile()) {
      throw new Error('native_ssh_file_failed')
    }

    tempHandle = await open(temporary, writeFlags, 0o755)
    ownsTemporary = true

    if (process.platform !== 'win32') {
      await tempHandle.chmod(0o755)
    }

    const { digest: copiedDigest, size: copiedSize } = await hashOpenFile(sourceHandle, buffer, slice =>
      writeAll(tempHandle!, slice)
    )

    await sourceHandle.close()
    sourceHandle = null

    if (copiedSize !== expectedSize || copiedDigest !== expectedDigest) {
      throw new Error('native_ssh_helper_changed')
    }

    await tempHandle.sync()
    await tempHandle.close()
    tempHandle = null
    await noSymlink(stagedBinary)
    await rename(temporary, stagedBinary)
    ownsTemporary = false
  } catch (error) {
    await sourceHandle?.close().catch(() => {})
    await tempHandle?.close().catch(() => {})

    if (ownsTemporary) {
      await rm(temporary, { force: true }).catch(() => {})
    }

    throw error
  }

  await syncDirectoryAsync(directory)
}

export interface NativeSshSystemOptions {
  home?: string
  run?: typeof exec
  port22?: () => Promise<boolean>
  /** Packaged helper path override (used directly without staging), overridden only in tests. */
  helper?: () => Promise<string>
  /** Source bundled cloudflared path to stage outside the `.app` bundle, overridden only in tests. */
  bundledHelper?: string
  /** Bounded retry delays (ms) when `launchctl bootstrap` races async `bootout` teardown. */
  bootstrapRetryDelaysMs?: readonly number[]
  /** Expected file owner UID override, overridden only in tests. */
  ownerUid?: number
  /** Test seam invoked before cold/repair helper copy. */
  beforeStageCopy?: () => Promise<void> | void
}

export function createNativeSshSystem(options: NativeSshSystemOptions = {}): NativeSshSystem {
  const home = options.home ?? homedir(),
    run = options.run ?? exec

  const root = path.join(home, 'Library', 'Application Support', 'Atum', 'native-ssh')
  const markers = path.join(root, 'sessions')
  const sessionScript = path.join(root, 'session.pl')
  const quote = (value: string) => `'${value.replace(/'/g, "'\"'\"'")}'`

  const clearMarkers = async (keep = new Set<string>()) => {
    await noSymlink(root)
    await noSymlink(markers)

    for (const file of await readdir(markers).catch(error => {
      if (error.code === 'ENOENT') {
        return []
      }

      throw error
    })) {
      if (/^[a-f0-9]{64}$/.test(file) && !keep.has(file)) {
        await rm(path.join(markers, file), { force: true })
      }
    }
  }

  const plist = path.join(home, 'Library', 'LaunchAgents', `${LABEL}.plist`)
  const tokenFile = (id: string) => path.join(root, `${id}.token`)
  const domain = `gui/${process.getuid!()}`

  const command = async (file: string, args: string[]) =>
    (await run(file, args, { timeout: 15_000, maxBuffer: 65536 })).stdout.toString()

  const stopTunnel = async () => {
    try {
      await command('/bin/launchctl', ['bootout', `${domain}/${LABEL}`])
    } catch {
      // An absent job is already stopped; a present job that cannot stop is an error.
      let present = false

      try {
        await command('/bin/launchctl', ['print', `${domain}/${LABEL}`])
        present = true
      } catch {
        /* absent */
      }

      if (present) {
        throw new Error('tunnel_stop_failed')
      }
    }

    await rm(plist, { force: true })
    await rm(path.join(root, 'run.sh'), { force: true })
  }

  const bootstrapTunnel = async () => {
    const retryDelays = options.bootstrapRetryDelaysMs ?? [250, 750]
    let lastError: unknown

    for (let attempt = 0; attempt <= retryDelays.length; attempt += 1) {
      try {
        await command('/bin/launchctl', ['bootstrap', domain, plist])

        return
      } catch (error) {
        lastError = error

        // If the job is already loaded (race with prior launchd startup), treat as ready.
        try {
          await command('/bin/launchctl', ['print', `${domain}/${LABEL}`])

          return
        } catch {
          // Still unloading or failed; retry after a short pause if retries remain.
        }

        const waitMs = retryDelays[attempt]

        if (waitMs !== undefined) {
          await delay(waitMs)
        }
      }
    }

    const code = (lastError as NodeJS.ErrnoException | null)?.code

    if (typeof code === 'string') {
      throw lastError
    }

    throw new Error('tunnel_bootstrap_failed')
  }

  return {
    async ready() {
      const remoteLogin = options.port22
        ? await options.port22()
        : await command('/usr/bin/nc', ['-z', '-w', '2', '127.0.0.1', '22']).then(
            () => true,
            () => false
          )

      const hostKey = remoteLogin
        ? (await readFile('/etc/ssh/ssh_host_ed25519_key.pub', 'utf8')).trim().split(/\s+/).slice(0, 2).join(' ')
        : ''

      return { remoteLogin, user: userInfo().username, hostKey }
    },
    async enableRemoteLogin() {
      await command('/usr/bin/osascript', [
        '-e',
        'do shell script "/usr/sbin/systemsetup -setremotelogin on" with administrator privileges'
      ])
    },
    token: id => readFile(tokenFile(id), 'utf8').catch(error => absent(error).then(() => null)),
    async saveToken(id, value) {
      await noSymlink(root)
      await mkdir(root, { recursive: true, mode: 0o700 })
      await chmod(root, 0o700)
      await atomic(tokenFile(id), value, 0o600)
    },
    async removeToken(id) {
      await rm(tokenFile(id), { force: true })
      // Remove tokens left by the previous Keychain-based adapter, too.
      await command('/usr/bin/security', ['delete-generic-password', '-s', LABEL, '-a', id]).catch(error => {
        if (error.code !== 44) {
          throw new Error('keychain_cleanup_failed')
        }
      })
    },
    async keys(keys) {
      const hashes = keys.map(key => createHash('sha256').update(key).digest('hex'))
      await clearMarkers(new Set(hashes))
      const commands = new Map<string, string>()

      if (keys.length) {
        await access('/usr/bin/perl')
        await noSymlink(root)
        await mkdir(root, { recursive: true, mode: 0o700 })
        await chmod(root, 0o700)
        await mkdir(markers, { recursive: true, mode: 0o700 })
        await chmod(markers, 0o700)
        await writeTextIfChanged(sessionScript, nativeSshSession, 0o600, options.ownerUid)

        for (const [index, key] of keys.entries()) {
          const marker = path.join(markers, hashes[index])
          await noSymlink(marker)
          const saved = await readFile(marker, 'utf8').catch(absent)
          const epoch = /^[a-f0-9-]{36}$/.test(saved) ? saved : randomUUID()

          if (saved !== epoch) {
            await atomic(marker, epoch, 0o600)
          }

          commands.set(key, `/usr/bin/perl ${quote(sessionScript)} ${quote(marker)} ${quote(epoch)}`)
        }
      }

      const dir = path.join(home, '.ssh'),
        file = path.join(dir, 'authorized_keys')

      await noSymlink(dir)
      const existing = await readRegularTextNoFollow(file, 0o600, { expectedUid: options.ownerUid })
      const current = existing?.text ?? ''

      if (!keys.length && !current.includes('# BEGIN ATUM MANAGED SSH KEYS')) {
        return
      }

      await mkdir(dir, { recursive: true, mode: 0o700 })
      await chmod(dir, 0o700)
      const next = managedKeys(current, keys, key => commands.get(key)!)

      if (existing?.safe && existing.bytes.equals(Buffer.from(next, 'utf8'))) {
        return
      }

      await atomic(file, next, 0o600)
    },
    async start(id) {
      await noSymlink(root)
      await mkdir(root, { recursive: true, mode: 0o700 })
      await chmod(root, 0o700)

      let binary: string
      let pruneBinDir: { dir: string; keep: string } | null = null

      if (options.helper) {
        binary = await options.helper()
      } else {
        const sourceBinary = options.bundledHelper ?? path.join(process.resourcesPath, 'app.asar.unpacked', 'cloudflared')
        const hashBuffer = Buffer.allocUnsafe(HASH_CHUNK_BYTES)
        const source = await hashRegularFile(sourceBinary, hashBuffer)
        const digest = source.digest
        const binDir = path.join(root, 'bin')
        const stagedName = `cloudflared-${digest.slice(0, 12)}`
        const stagedBinary = path.join(binDir, stagedName)

        await noSymlink(binDir)
        await mkdir(binDir, { recursive: true, mode: 0o700 })
        await chmod(binDir, 0o700)
        await noSymlink(stagedBinary)

        const stagedMatches = await verifyStagedBinary(stagedBinary, source.size, digest, hashBuffer, options.ownerUid)

        if (!stagedMatches) {
          await options.beforeStageCopy?.()
          await stageHelperDurably(sourceBinary, stagedBinary, source.size, digest, hashBuffer)
        }

        binary = stagedBinary
        pruneBinDir = { dir: binDir, keep: stagedName }
      }

      const pruneOldBinaries = async () => {
        if (!pruneBinDir) {
          return
        }

        for (const entry of await readdir(pruneBinDir.dir).catch(() => [] as string[])) {
          if (entry.startsWith('cloudflared-') && entry !== pruneBinDir.keep) {
            await rm(path.join(pruneBinDir.dir, entry), { force: true }).catch(() => undefined)
          }
        }
      }

      await noSymlink(path.dirname(plist))
      await mkdir(path.dirname(plist), { recursive: true, mode: 0o700 })
      const content = `<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict><key>Label</key><string>${LABEL}</string><key>ProgramArguments</key><array>${[binary, 'tunnel', '--no-autoupdate', 'run', '--token-file', tokenFile(id), '--url', 'ssh://localhost:22'].map(arg => `<string>${xml(arg)}</string>`).join('')}</array><key>RunAtLoad</key><true/><key>KeepAlive</key><true/><key>ThrottleInterval</key><integer>15</integer><key>StandardOutPath</key><string>/dev/null</string><key>StandardErrorPath</key><string>/dev/null</string></dict></plist>`

      if ((await readFile(plist, 'utf8').catch(absent)) === content) {
        try {
          await command('/bin/launchctl', ['print', `${domain}/${LABEL}`])
          await pruneOldBinaries()

          return
        } catch {
          await bootstrapTunnel()
          await pruneOldBinaries()

          return
        }
      }

      // Replacing a tunnel job is transport recovery, not an authority withdrawal.
      await stopTunnel()
      await atomic(plist, content, 0o600)
      await bootstrapTunnel()
      await pruneOldBinaries()
    },
    async stop() {
      const results = await Promise.allSettled([clearMarkers(), stopTunnel()])

      if (results.some(result => result.status === 'rejected')) {
        throw new Error('native_ssh_cleanup_pending')
      }
    },
    async tunnelRunning() {
      try {
        const output = await command('/bin/launchctl', ['print', `${domain}/${LABEL}`])
        // launchctl also prints nested coalitions with their own state. Only the
        // job's first-level field is evidence, never a successful print alone.
        const indent = /^[ \t]+(?=\S)/m.exec(output)?.[0]
        const state = /^([ \t]+)state[ \t]*=[ \t]*([^\r\n]+)$/im.exec(output)

        return Boolean(state && state[1] === indent && state[2].trim().toLowerCase() === 'running')
      } catch {
        return false
      }
    }
  }
}
