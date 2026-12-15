import { type ChildProcess, execFile, spawn } from 'node:child_process'
import fs from 'node:fs/promises'
import path from 'node:path'
import { promisify } from 'node:util'

import { afterEach, describe, expect, it, vi } from 'vitest'

import { rawFsPromises } from './raw-fs'
import { recoverStagedSwap } from './recovery'
import {
  runStageCommand,
  snapshot,
  snapshotSync,
  StagedSwap,
  StageMissingError,
  StageTamperedError,
  type StageTools,
  stripQuarantineStream,
  verifyArchivePathsStream
} from './stage'
import { describeSnapshotDiff, requiredStageBytes, snapshotMatches } from './state'
import {
  markStarted,
  markStockOnly,
  readInstallFailure,
  readJournal,
  readLaunchFailure,
  readPreparedStage,
  recordLaunchFailure,
  stageRoot
} from './store'
import { fakeSystem, type FakeSystem, temporaryRoots, writeBundle, writeZip } from './test-fixtures'
import type { WaiterOptions } from './waiter'

const roots = temporaryRoots()
const children: ChildProcess[] = []

afterEach(async () => {
  for (const child of children.splice(0)) {child.kill('SIGKILL')}
  await roots.cleanup()
})

const ID = 'com.atum.matrix-candidate'

async function world(options: { system?: FakeSystem; tools?: Partial<StageTools>; processWaitMs?: number } = {}) {
  const home = await roots.make()
  const target = path.join(home, 'Applications', 'Atum.app')
  const handoffDirectory = path.join(home, 'userdata', 'update-handoff')

  await writeBundle(target, '1.0.0')
  await fs.mkdir(handoffDirectory, { recursive: true })
  const system = options.system ?? fakeSystem()
  const waiters: WaiterOptions[] = []

  const spawnWaiter = vi.fn(async (waiter: WaiterOptions) => {
    waiters.push(waiter)

    return { kill() {} }
  })

  const log: string[] = []

  const swap = new StagedSwap({
    home, id: ID, target, version: '1.0.0', handoffDirectory, enabled: () => true, log: line => log.push(line),
    processWaitMs: options.processWaitMs ?? 300,
    tools: { run: system.run, processes: async () => [], spawnWaiter, gktoolPresent: async () => true, macMajor: () => 26, ...options.tools }
  })

  return { home, target, handoffDirectory, system, swap, waiters, spawnWaiter, log, root: stageRoot(home, ID) }
}

const version = (bundle: string) => fs.readFile(path.join(bundle, 'Contents', 'Resources', 'runtime.py'), 'utf8')

// macOS-only: real ditto bundles, codesign/spctl seams, the BSD `ps` tree.
describe.skipIf(process.platform !== 'darwin')('prepare', () => {
  it('unpacks, seals, verifies and only then reports ready', async () => {
    const w = await world()
    const zip = await writeZip(w.home, '1.0.1')

    await w.swap.prepare(zip, '1.0.1')
    expect(w.swap.ready).toBe(true)
    expect(w.log).toContain('[updates] stage state=ready')
    // Prewarm runs before the seal; every trust check runs after it.
    const order = w.system.calls

    expect(order.indexOf('gktool scan')).toBeLessThan(order.indexOf('codesign --verify'))
    expect(order).toContain('spctl -a')
    expect(order.some(call => call.startsWith('xcrun'))).toBe(false)
    const staged = (await fs.readdir(w.root)).filter(name => name.startsWith('update-'))

    expect(staged).toHaveLength(1)
  })

  it('rejects a tamper that happens during verification, and leaves nothing staged', async () => {
    let staged = ''

    const w = await world({
      system: fakeSystem({
        async onVerify(bundle) {
          staged = bundle
          await fs.writeFile(path.join(bundle, 'Contents', 'Resources', 'runtime.py'), 'print("evil")\n')
        }
      })
    })

    await expect(w.swap.prepare(await writeZip(w.home, '1.0.1'), '1.0.1')).rejects.toThrow('changed during verification')
    expect(w.swap.ready).toBe(false)
    expect(staged).not.toBe('')
    await expect(fs.stat(staged)).rejects.toThrow()
  })

  it.each([
    ['not notarized', { notarized: false }, 'not notarized'],
    ['a different team', { team: 'XXXXXXXXXX' }, 'identity']
  ])('rejects %s', async (_name, system, message) => {
    const w = await world({ system: fakeSystem(system) })

    await expect(w.swap.prepare(await writeZip(w.home, '1.0.1'), '1.0.1')).rejects.toThrow(message)
    expect((await fs.readdir(w.root)).filter(name => name.startsWith('update-'))).toEqual([])
  })

  it('rejects an archive that lacks asar integrity, a wrong version, or a downgrade', async () => {
    const w = await world()

    await expect(w.swap.prepare(await writeZip(w.home, '1.0.1', 'Atum.app', false), '1.0.1')).rejects.toThrow('identity')
    await expect(w.swap.prepare(await writeZip(w.home, '1.0.2'), '1.0.1')).rejects.toThrow('identity')
    await expect(w.swap.prepare(await writeZip(w.home, '0.9.0'), '0.9.0')).rejects.toThrow('increase')
  })

  it('sweeps stale staged copies even when the Mac is ineligible (no gktool, low disk)', async () => {
    const w = await world({ tools: { gktoolPresent: async () => false } })

    await fs.mkdir(path.join(w.root, 'update-abc123', 'Atum.app'), { recursive: true })
    await fs.mkdir(path.join(w.root, 'update-xyz789', 'Atum.app'), { recursive: true })

    await expect(w.swap.prepare(await writeZip(w.home, '1.0.1'), '1.0.1')).rejects.toThrow('gktool')
    expect(await fs.readdir(w.root)).not.toEqual(expect.arrayContaining([expect.stringMatching(/^update-/u)]))
  })

  it('reports the rounded GB requirement and requiredBytes when disk space is below the staged-swap threshold', async () => {
    const bundleKb = 2_000_000
    const bundleBytes = bundleKb * 1024
    const baseSystem = fakeSystem()
    const w = await world({
      tools: {
        run: async (executable, args) => {
          if (path.basename(executable) === 'du') {
            return { stdout: `${bundleKb}\t${args[1]}\n`, stderr: '' }
          }

          return baseSystem.run(executable, args)
        }
      }
    })
    const zip = await writeZip(w.home, '1.0.1')
    const zipSize = (await fs.stat(zip)).size
    const expectedRequired = requiredStageBytes(bundleBytes, zipSize)
    const expectedGb = (Math.ceil(expectedRequired / 1e8) / 10).toFixed(1)

    const statfsSpy = vi.spyOn(rawFsPromises, 'statfs').mockResolvedValueOnce({
      type: 0,
      bsize: 4096,
      blocks: 1_000_000,
      bfree: 100_000,
      bavail: 100_000,
      files: 1_000,
      ffree: 500
    })

    try {
      let caught: unknown

      try {
        await w.swap.prepare(zip, '1.0.1')
      } catch (error) {
        caught = error
      }

      expect(caught).toBeInstanceOf(Error)
      expect((caught as Error).message).toBe(`Staged swap ineligible: disk (needs ${expectedGb} GB free)`)
      expect((caught as Error & { requiredBytes?: number }).requiredBytes).toBe(expectedRequired)
    } finally {
      statfsSpy.mockRestore()
    }
  })

  it('does not stay disabled for ever behind an orphaned rollback copy', async () => {
    const w = await world()

    await fs.mkdir(path.join(w.root, 'previous.app'), { recursive: true })
    await w.swap.prepare(await writeZip(w.home, '1.0.1'), '1.0.1')
    expect(w.swap.ready).toBe(true)
    await expect(fs.stat(path.join(w.root, 'previous.app'))).rejects.toThrow()
  })

  it('can stage a version with a legacy stock-only record', async () => {
    const w = await world()

    await fs.mkdir(w.root, { recursive: true })
    markStockOnly(w.root, '1.0.1', 'test')
    await expect(w.swap.prepare(await writeZip(w.home, '1.0.1'), '1.0.1')).resolves.toBeUndefined()
  })

  it('refuses a target in an unsupported folder', async () => {
    const w = await world()

    const outside = new StagedSwap({
      home: w.home, id: ID, target: path.join(w.home, 'Elsewhere', 'Atum.app'), version: '1.0.0',
      handoffDirectory: w.handoffDirectory, enabled: () => true, log: () => {}, tools: { run: w.system.run }
    })

    await expect(outside.prepare(await writeZip(w.home, '1.0.1'), '1.0.1')).rejects.toThrow('Unsupported')
  })

  it('streams archive listings larger than 5 MiB without hitting maxBuffer, and rejects unsafe entries mid-stream', async () => {
    // 55,000 entries × 107 bytes = ~5.61 MiB, genuinely exceeding the old 4 MiB execFile maxBuffer ceiling.
    const entryCount = 55_000
    const sampleLine = 'Atum.app/Contents/Resources/work-runtime/modules/segment-00/subdir-000/entry-000000-padding-0123456789.txt\n'
    expect(sampleLine.length * entryCount).toBeGreaterThan(5 * 1024 * 1024)

    const safeScript = `for (let i = 0; i < ${entryCount}; i++) process.stdout.write(\`Atum.app/Contents/Resources/work-runtime/modules/segment-\${String(i % 100).padStart(2, "0")}/subdir-\${String(i % 1000).padStart(3, "0")}/entry-\${String(i).padStart(6, "0")}-padding-0123456789.txt\\n\`);`

    await expect(verifyArchivePathsStream('ignored.zip', {
      command: process.execPath,
      args: ['-e', safeScript]
    })).resolves.toBeUndefined()

    const unsafeScript = 'for (let i = 0; i < 50000; i++) process.stdout.write(`Atum.app/Contents/Resources/f-${i}.txt\\n`); process.stdout.write("../escape\\n");'

    await expect(verifyArchivePathsStream('ignored.zip', {
      command: process.execPath,
      args: ['-e', unsafeScript]
    })).rejects.toThrow('Unsafe archive paths')
  })

  it('strips quarantine with symlink-safe -s args, ignores benign quarantine stderr, and rejects signal or other errors', async () => {
    const xattrCalls: string[][] = []
    const baseSystem = fakeSystem()
    const w = await world({
      tools: {
        run: async (executable, args) => {
          if (path.basename(executable) === 'xattr') {xattrCalls.push(args)}

          return baseSystem.run(executable, args)
        }
      }
    })

    await w.swap.prepare(await writeZip(w.home, '1.0.1'), '1.0.1')
    expect(xattrCalls).toHaveLength(1)
    expect(xattrCalls[0].slice(0, 4)).toEqual(['-s', '-r', '-d', 'com.apple.quarantine'])

    // Verify real macOS quarantine attribute removal via stripQuarantineStream without following symlinks outside bundle.
    const bundle = await roots.make()
    const outside = await roots.make()
    const file = path.join(bundle, 'file.txt')
    const outsideTarget = path.join(outside, 'outside.txt')
    await fs.writeFile(file, 'hello')
    await fs.writeFile(outsideTarget, 'outside')
    await fs.symlink(outsideTarget, path.join(bundle, 'escape-link'))
    await promisify(execFile)('/usr/bin/xattr', ['-w', 'com.apple.quarantine', '0081;00000000;Test;', file])
    await promisify(execFile)('/usr/bin/xattr', ['-w', 'com.apple.quarantine', '0081;00000000;Outside;', outsideTarget])
    await stripQuarantineStream(bundle)
    const remaining = await promisify(execFile)('/usr/bin/xattr', [file])
    expect(remaining.stdout).not.toContain('com.apple.quarantine')
    const outsideRemaining = await promisify(execFile)('/usr/bin/xattr', [outsideTarget])
    expect(outsideRemaining.stdout).toContain('com.apple.quarantine')

    // Large benign stderr (>10 KiB of exact "No such xattr: com.apple.quarantine" lines) still succeeds without truncation false-failure.
    const benignScript = 'for (let i = 0; i < 400; i++) process.stderr.write(`xattr: /tmp/app/file-${i}: No such xattr: com.apple.quarantine\\n`); process.exit(1);'
    await expect(stripQuarantineStream(bundle, {
      command: process.execPath,
      args: ['-e', benignScript]
    })).resolves.toBeUndefined()

    // Non-quarantine "No such xattr" stderr must NOT be treated as benign.
    const otherXattrScript = 'process.stderr.write("xattr: /tmp/app/file: No such xattr: com.apple.other\\n"); process.exit(1);'
    await expect(stripQuarantineStream(bundle, {
      command: process.execPath,
      args: ['-e', otherXattrScript]
    })).rejects.toThrow('com.apple.other')

    // Termination by signal must always reject, even if benign stderr lines were emitted first.
    const signaledScript = 'process.stderr.write("xattr: /tmp/app/file: No such xattr: com.apple.quarantine\\n"); process.kill(process.pid, "SIGTERM");'
    await expect(stripQuarantineStream(bundle, {
      command: process.execPath,
      args: ['-e', signaledScript]
    })).rejects.toThrow('SIGTERM')

    // Non-benign xattr errors still reject cleanly.
    const realErrorScript = 'process.stderr.write("xattr: Permission denied\\n"); process.exit(1);'
    await expect(stripQuarantineStream(bundle, {
      command: process.execPath,
      args: ['-e', realErrorScript]
    })).rejects.toThrow('Permission denied')
  })

  it('seals every regular file with SHA-256 content digests, catching same-size backdated-mtime tampers on app.asar, supervisor.py, and runtime scripts', async () => {
    const bundle = await roots.make()
    const infoPlist = path.join(bundle, 'Contents', 'Info.plist')
    const appAsar = path.join(bundle, 'Contents', 'Resources', 'app.asar')
    const supervisorPy = path.join(bundle, 'Contents', 'Resources', 'work-runtime', 'supervisor.py')
    const runtimeServer = path.join(bundle, 'Contents', 'Resources', 'work-runtime', 'server.mjs')
    await fs.mkdir(path.dirname(appAsar), { recursive: true })
    await fs.mkdir(path.dirname(supervisorPy), { recursive: true })
    await fs.writeFile(infoPlist, '<plist><dict><key>v</key><string>1</string></dict></plist>')
    await fs.writeFile(appAsar, 'original-asar-bytes')
    await fs.writeFile(supervisorPy, 'print("good-work")\n')
    await fs.writeFile(runtimeServer, 'export const mode = "good";\n')

    const before = await snapshot(bundle)
    expect(snapshotMatches(before, snapshotSync(bundle))).toBe(true)

    // Same-size in-place tamper on app.asar with mtime backdated to the exact prior value.
    const origAsarStat = await fs.stat(appAsar)
    await fs.writeFile(appAsar, 'tampered-asar-bytes')
    await fs.utimes(appAsar, origAsarStat.atime, origAsarStat.mtime)

    const afterAsarTamper = await snapshot(bundle)
    expect(snapshotMatches(before, afterAsarTamper)).toBe(false)
    expect(snapshotMatches(before, snapshotSync(bundle))).toBe(false)
    expect(snapshotMatches(afterAsarTamper, snapshotSync(bundle))).toBe(true)
    expect(describeSnapshotDiff(before, afterAsarTamper)).toEqual({
      total: 1,
      sample: ['changed:Contents/Resources/app.asar']
    })

    // Same-size in-place tamper on interpreted work-runtime/supervisor.py with backdated mtime MUST also be caught.
    const origSupStat = await fs.stat(supervisorPy)
    await fs.writeFile(supervisorPy, 'print("evil-work")\n')
    await fs.utimes(supervisorPy, origSupStat.atime, origSupStat.mtime)

    const afterSupTamper = await snapshot(bundle)
    expect(snapshotMatches(afterAsarTamper, afterSupTamper)).toBe(false)
    expect(snapshotMatches(afterAsarTamper, snapshotSync(bundle))).toBe(false)
    expect(describeSnapshotDiff(afterAsarTamper, afterSupTamper)).toEqual({
      total: 1,
      sample: ['changed:Contents/Resources/work-runtime/supervisor.py']
    })

    // Same-size in-place tamper on work-runtime/server.mjs with backdated mtime MUST also be caught.
    const origServerStat = await fs.stat(runtimeServer)
    await fs.writeFile(runtimeServer, 'export const mode = "evil";\n')
    await fs.utimes(runtimeServer, origServerStat.atime, origServerStat.mtime)
    expect(snapshotMatches(afterSupTamper, await snapshot(bundle))).toBe(false)
    expect(snapshotMatches(afterSupTamper, snapshotSync(bundle))).toBe(false)
  })

  it('reuses a prepared stage without re-unpacking, while always running full codesign --verify and spctl and rejecting invalid or tampered reuse', async () => {
    const w = await world()
    const zip = await writeZip(w.home, '1.0.1')

    await w.swap.prepare(zip, '1.0.1')
    expect(w.swap.ready).toBe(true)
    expect(w.system.calls.filter(call => call.startsWith('ditto '))).toHaveLength(1)
    expect(w.system.calls.filter(call => call === 'codesign --verify')).toHaveLength(1)

    // prepared.json must not persist a trusted seal blob in user-writable Caches.
    const rawPrepared = JSON.parse(await fs.readFile(path.join(w.root, 'prepared.json'), 'utf8')) as Record<string, unknown>
    expect(rawPrepared.v).toBe(2)
    expect(rawPrepared.seal).toBeUndefined()

    // Simulate a fresh StagedSwap instance reusing the unpacked bundle: skips ditto/gktool, MUST re-run full codesign --verify + spctl.
    const secondArgs: string[][] = []
    const secondSystem = fakeSystem()
    const second = new StagedSwap({
      home: w.home, id: ID, target: w.target, version: '1.0.0', handoffDirectory: w.handoffDirectory,
      enabled: () => true, log: line => w.log.push(line), processWaitMs: 300,
      tools: {
        run: async (exe, args) => {
          secondArgs.push([path.basename(exe), ...args])

          return secondSystem.run(exe, args)
        },
        processes: async () => [],
        spawnWaiter: w.spawnWaiter,
        gktoolPresent: async () => true,
        macMajor: () => 26
      }
    })

    await second.prepare(zip, '1.0.1')
    expect(second.ready).toBe(true)
    expect(secondArgs.some(([exe]) => exe === 'ditto')).toBe(false)
    expect(secondArgs.some(([exe]) => exe === 'gktool')).toBe(false)
    expect(secondArgs.some(call =>
      call[0] === 'codesign' && call.includes('--verify') && call.includes('--deep') &&
      call.includes('--strict') && call.includes('--all-architectures')
    )).toBe(true)
    expect(secondArgs.some(call => call[0] === 'spctl' && call[1] === '-a')).toBe(true)
    expect(w.log.some(line => line.includes('stage reused verified bundle version=1.0.1'))).toBe(true)

    // If full signature verification fails on reuse (e.g. not notarized or codesign --verify rejects), reuse MUST reject.
    const failingVerifySystem = fakeSystem({ notarized: false })
    const thirdLogs: string[] = []
    const third = new StagedSwap({
      home: w.home, id: ID, target: w.target, version: '1.0.0', handoffDirectory: w.handoffDirectory,
      enabled: () => true, log: line => thirdLogs.push(line), processWaitMs: 300,
      tools: {
        run: failingVerifySystem.run,
        processes: async () => [],
        spawnWaiter: w.spawnWaiter,
        gktoolPresent: async () => true,
        macMajor: () => 26
      }
    })

    await expect(third.prepare(zip, '1.0.1')).rejects.toThrow('not notarized')
    expect(third.ready).toBe(false)
    expect(thirdLogs.some(line => line.includes('stage reuse rejected version=1.0.1') && line.includes('not notarized'))).toBe(true)
  })

  it('catches same-size backdated-mtime tamper of supervisor.py during prepared-stage reuse verification', async () => {
    const w = await world()
    const zip = await writeZip(w.home, '1.0.1')
    await w.swap.prepare(zip, '1.0.1')
    const stagedDir = (await fs.readdir(w.root)).find(name => name.startsWith('update-'))!
    const stagedBundle = path.join(w.root, stagedDir, 'Atum.app')
    const supervisor = path.join(stagedBundle, 'Contents', 'Resources', 'work-runtime', 'supervisor.py')
    await fs.mkdir(path.dirname(supervisor), { recursive: true })
    await fs.writeFile(supervisor, 'print("good-work")\n')

    let verifyCount = 0
    const logs: string[] = []
    const tamperedReuseSystem = fakeSystem({
      async onVerify(bundle) {
        verifyCount++
        const targetFile = path.join(bundle, 'Contents', 'Resources', 'work-runtime', 'supervisor.py')
        const exists = await fs.stat(targetFile).then(() => true, () => false)
        if (exists) {
          const orig = await fs.stat(targetFile)
          await fs.writeFile(targetFile, 'print("evil-work")\n')
          await fs.utimes(targetFile, orig.atime, orig.mtime)
        } else {
          // On fallback unpack, tamper with runtime.py with same size + backdated mtime to confirm both paths reject.
          const rt = path.join(bundle, 'Contents', 'Resources', 'runtime.py')
          const orig = await fs.stat(rt)
          await fs.writeFile(rt, 'print("9.9.9")\n')
          await fs.utimes(rt, orig.atime, orig.mtime)
        }
      }
    })
    const second = new StagedSwap({
      home: w.home, id: ID, target: w.target, version: '1.0.0', handoffDirectory: w.handoffDirectory,
      enabled: () => true, log: line => logs.push(line), processWaitMs: 300,
      tools: {
        run: tamperedReuseSystem.run,
        processes: async () => [],
        spawnWaiter: w.spawnWaiter,
        gktoolPresent: async () => true,
        macMajor: () => 26
      }
    })

    await expect(second.prepare(zip, '1.0.1')).rejects.toThrow('changed during verification')
    expect(second.ready).toBe(false)
    expect(verifyCount).toBe(2)
    expect(logs.some(line => line.includes('stage snapshot mismatch phase=reuse-verify') && line.includes('supervisor.py'))).toBe(true)
  })

  it('succeeds when verification writes xattrs (mutating ctimeNs) and logs mismatch paths on real tamper', async () => {
    const xattrWorld = await world({
      system: fakeSystem({
        async onVerify(bundle) {
          await promisify(execFile)('/usr/bin/xattr', ['-w', 'com.atum.test.spctl', 'ok', path.join(bundle, 'Contents', 'Info.plist')])
        }
      })
    })

    await expect(xattrWorld.swap.prepare(await writeZip(xattrWorld.home, '1.0.1'), '1.0.1')).resolves.toBeUndefined()
    expect(xattrWorld.swap.ready).toBe(true)

    const tamperWorld = await world({
      system: fakeSystem({
        async onVerify(bundle) {
          await fs.writeFile(path.join(bundle, 'Contents', 'Resources', 'runtime.py'), 'print("tampered")\n')
        }
      })
    })

    await expect(tamperWorld.swap.prepare(await writeZip(tamperWorld.home, '1.0.1'), '1.0.1')).rejects.toThrow('changed during verification')
    expect(tamperWorld.log.some(line => line.includes('stage snapshot mismatch phase=verify count=1 paths=changed:Contents/Resources/runtime.py'))).toBe(true)
    expect(tamperWorld.log.some(line => line.includes('stage failure phase=verify-snapshot'))).toBe(true)
  })

  it('never lets cleanup failure mask the real staging error, and runs active commands without taskpolicy -b', async () => {
    const w = await world({
      system: fakeSystem({ notarized: false }),
      tools: {
        removeDirectory: async () => {throw new Error('ENOTDIR: simulated ASAR rm failure')}
      }
    })

    await expect(w.swap.prepare(await writeZip(w.home, '1.0.1'), '1.0.1')).rejects.toThrow('not notarized')
    expect(w.log.some(line => line.includes('stage failure phase=verify') && line.includes('not notarized'))).toBe(true)
    expect(w.log.some(line => line.includes('stage cleanup failed') && line.includes('ENOTDIR'))).toBe(true)

    // Active staging commands execute directly (no taskpolicy -b wrapper).
    const direct = await runStageCommand(process.execPath, ['-e', 'process.stdout.write(process.argv[0])'])
    expect(direct.stdout).toBe(process.execPath)
  })
})

describe.skipIf(process.platform !== 'darwin')('install', () => {
  async function prepared(options: Parameters<typeof world>[0] = {}) {
    const w = await world(options)

    const zip = await writeZip(w.home, '1.0.1')

    await w.swap.prepare(zip, '1.0.1')

    return { ...w, zip }
  }

  it('swaps in the staged app, keeps the old one as the backup and journals it', async () => {
    const w = await prepared()

    await w.swap.install({ relaunch: true })
    expect(await version(w.target)).toContain('1.0.1')
    expect(await version(path.join(w.root, 'previous.app'))).toContain('1.0.0')
    const journal = readJournal(w.home, w.root)

    expect(journal).toMatchObject({ v: 2, target: w.target, fromVersion: '1.0.0', toVersion: '1.0.1', relaunch: true })
    expect(w.waiters).toHaveLength(1)
    expect(w.waiters[0]).toMatchObject({ target: w.target, backup: path.join(w.root, 'previous.app'), relaunch: true })
    expect(w.swap.waiterRunning).toBe(true)
    const progress = await fs.readFile(path.join(w.root, 'progress.log'), 'utf8')

    expect(progress).toContain('stage state=swap')
    expect(progress).toContain('stage state=relaunch')
  })

  it('after a rollback, a retry re-verifies the bundle that failed to launch instead of unpacking the archive again', async () => {
    const w = await prepared()
    const zip = w.zip
    const backup = path.join(w.root, 'previous.app')

    await w.swap.install({ relaunch: true })
    const journal = readJournal(w.home, w.root)!

    // The new version quit before it proved healthy, with its reason; the waiter opened the signed backup.
    recordLaunchFailure(w.root, '1.0.1', 'work:work_update_rolled_back')
    const recoveryLog: string[] = []

    expect(await recoverStagedSwap({
      home: w.home, id: ID, bundle: backup, handoffDirectory: w.handoffDirectory, log: line => recoveryLog.push(line),
      exit: () => {}, open: async () => {}, verify: async () => {}, terminate: async () => {}
    })).toBe(true)
    expect(await version(w.target)).toContain('1.0.0')
    expect(await version(journal.next)).toContain('1.0.1')
    expect(readInstallFailure(w.root)?.reason).toBe('Rolled back after launch failure (restore-failed-update: work:work_update_rolled_back)')
    expect(recoveryLog).toContain('[updates] stage restored previous bundle (restore-failed-update) cause=work:work_update_rolled_back kept_for_retry=true')

    // The restored version retries: no ditto, no gktool, but the full trust checks run again on the kept bytes.
    const retrySystem = fakeSystem()
    const retry = new StagedSwap({
      home: w.home, id: ID, target: w.target, version: '1.0.0', handoffDirectory: w.handoffDirectory,
      enabled: () => true, log: line => w.log.push(line), processWaitMs: 300,
      tools: { run: retrySystem.run, processes: async () => [], spawnWaiter: w.spawnWaiter, gktoolPresent: async () => true, macMajor: () => 26 }
    })

    await retry.prepare(zip, '1.0.1')
    expect(retry.ready).toBe(true)
    expect(retrySystem.calls.some(call => call.startsWith('ditto '))).toBe(false)
    expect(retrySystem.calls.some(call => call.startsWith('gktool '))).toBe(false)
    expect(retrySystem.calls).toContain('codesign --verify')
    expect(retrySystem.calls).toContain('spctl -a')
    expect(w.log.some(line => line.includes('stage reused verified bundle version=1.0.1'))).toBe(true)
  })

  it('after a rollback with no prepared-stage record, sets the failed bundle aside and names the cause from the markers', async () => {
    const w = await prepared()
    const backup = path.join(w.root, 'previous.app')

    await w.swap.install({ relaunch: true })
    const journal = readJournal(w.home, w.root)!

    await fs.rm(path.join(w.root, 'prepared.json'))
    markStarted(w.handoffDirectory, 999_999)
    expect(await recoverStagedSwap({
      home: w.home, id: ID, bundle: backup, handoffDirectory: w.handoffDirectory, log: () => {},
      exit: () => {}, open: async () => {}, verify: async () => {}, terminate: async () => {}
    })).toBe(true)
    expect((await fs.readdir(path.dirname(journal.next))).filter(name => name.includes('.failed-'))).toHaveLength(1)
    expect(readInstallFailure(w.root)?.reason).toBe('Rolled back after launch failure (restore-failed-update: not_confirmed_healthy)')
  })

  it('clears stale launch markers before the launcher exists', async () => {
    const w = await prepared()

    await fs.writeFile(path.join(w.handoffDirectory, 'shown'), 'stale')
    await fs.writeFile(path.join(w.handoffDirectory, 'started'), '1')
    await fs.writeFile(path.join(w.handoffDirectory, 'gave-up'), '')
    // An earlier attempt's cause: a new attempt must never inherit it.
    recordLaunchFailure(w.root, '1.0.1', 'work:work_update_rolled_back cause=work_trial_deadline')
    await w.swap.install({ relaunch: false })
    expect(await fs.readdir(w.handoffDirectory)).toEqual([])
    expect(readLaunchFailure(w.root, '1.0.1')).toBeNull()
    expect(w.waiters[0].relaunch).toBe(false)
    expect(w.waiters[0].gaveUpMarker).toBe(path.join(w.handoffDirectory, 'gave-up'))
  })

  it("does not wait for Electron's own direct-child helpers (including Renderer) or detached native-ssh cloudflared", async () => {
    let target = ''
    const frameworks = () => `${target}/Contents/Frameworks`

    const w = await prepared({
      tools: {
        processes: async () => [
          { pid: process.pid + 1, ppid: process.pid, command: `${frameworks()}/Atum Helper.app/Contents/MacOS/Atum Helper` },
          { pid: process.pid + 2, ppid: process.pid, command: `${frameworks()}/Atum Helper (GPU).app/Contents/MacOS/Atum Helper (GPU)` },
          { pid: process.pid + 3, ppid: process.pid, command: `${frameworks()}/Atum Helper (Renderer).app/Contents/MacOS/Atum Helper (Renderer)` },
          { pid: process.pid + 4, ppid: 1, command: `${target}/Contents/Resources/app.asar.unpacked/cloudflared` }
        ]
      }
    })

    target = w.target
    await w.swap.install({ relaunch: true })
    expect(await version(w.target)).toContain('1.0.1')
  })

  it('persists durable install failure records with attempt count and exact reason', async () => {
    const w = await prepared({
      processWaitMs: 100,
      tools: {
        processes: async () => [{ pid: 4242, ppid: 1, command: `${w.target}/Contents/Resources/drive-engine/AtumDriveEngine` }]
      }
    })

    let caught: unknown

    try {
      await w.swap.install({ relaunch: true })
    } catch (error) {
      caught = error
      w.swap.recordInstallFailure(error)
    }

    expect(caught).toBeInstanceOf(Error)
    expect((caught as Error).message).toContain('pid=4242 ppid=1')
    const first = readInstallFailure(w.root)

    expect(first).toMatchObject({ fromVersion: '1.0.0', toVersion: '1.0.1', attempts: 1 })
    expect(first?.reason).toContain('AtumDriveEngine')
    expect(w.log.some(line => line.includes('stage install failure') && line.includes('AtumDriveEngine'))).toBe(true)

    // Recording a second failure for the same target increments attempts.
    w.swap.recordInstallFailure(caught)
    expect(readInstallFailure(w.root)?.attempts).toBe(2)
  })

  it('stops before changing anything when an old runtime child will not exit', async () => {
    let target = ''

    const w = await prepared({
      processWaitMs: 250,
      tools: {
        processes: async () => [{ pid: process.pid + 1, ppid: 1, command: `${target}/Contents/Resources/runtime/python3` }]
      }
    })

    target = w.target
    await expect(w.swap.install({ relaunch: true })).rejects.toThrow('Old bundle processes still running')
    expect(await version(w.target)).toContain('1.0.0')
    expect(readJournal(w.home, w.root)).toBeNull()
    expect(w.swap.waiterRunning).toBe(true)
  })

  it('does not wait on helpers that are real children of this process', async () => {
    const home = await roots.make()
    const bundle = path.join(home, 'Fake.app')
    const dir = `${bundle}/Contents/Frameworks/Fake Helper.app/Contents/MacOS`

    await fs.mkdir(dir, { recursive: true })
    await fs.symlink(process.execPath, path.join(dir, 'Fake Helper'))
    const helper = spawn(path.join(dir, 'Fake Helper'), ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' })

    children.push(helper)

    const swap = new StagedSwap({
      home, id: ID, target: bundle, version: '1.0.0', handoffDirectory: home, enabled: () => true, log: () => {}, processWaitMs: 300,
      // Exercise real ps and parentage without macOS background-priority starvation under test load.
      tools: { run: promisify(execFile) }
    })

    // The real ps, the real parent/child relation: the helper is ours and alive, and does not block.
    await vi.waitFor(async () => {await swap.waitForBundleProcesses()}, { timeout: 15_000 })
    expect(helper.exitCode).toBeNull()

    const runtime = path.join(bundle, 'Contents', 'Resources')

    await fs.mkdir(runtime, { recursive: true })
    await fs.symlink(process.execPath, path.join(runtime, 'python3'))
    const python = spawn(path.join(runtime, 'python3'), ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' })

    children.push(python)
    await vi.waitFor(async () => {await expect(swap.waitForBundleProcesses()).rejects.toThrow('still running')}, { timeout: 15_000 })
    python.kill('SIGKILL')
    await vi.waitFor(async () => {await swap.waitForBundleProcesses()}, { timeout: 15_000 })
  })

  it('rejects a tamper between prepare and the click, and leaves the installed app alone', async () => {
    const w = await prepared()
    const bundle = path.join(w.root, (await fs.readdir(w.root)).find(name => name.startsWith('update-'))!, 'Atum.app')

    await fs.writeFile(path.join(bundle, 'Contents', 'Resources', 'runtime.py'), 'print("evil")\n')
    await expect(w.swap.install({ relaunch: true })).rejects.toThrow('tamper')
    expect(await version(w.target)).toContain('1.0.0')
    // The launcher already exists (re-review F2), so it reopens the intact old app; no journal is left behind.
    expect(w.swap.waiterRunning).toBe(true)
    expect(readJournal(w.home, w.root)).toBeNull()
    expect((await fs.readdir(w.handoffDirectory)).sort()).toEqual([])
  })

  it('has the launcher running before a slow click-time re-check finishes, so the exit backstop can never leave Atum closed with nothing to reopen it', async () => {
    let release!: () => void
    const gate = new Promise<void>(resolve => {release = resolve})

    const w = await prepared({ tools: { seal: async bundle => {await gate;

 return snapshot(bundle)} } })

    const installing = w.swap.install({ relaunch: true })

    // The re-check is still stat-walking. The launcher and its journal must already exist.
    await vi.waitFor(() => expect(w.spawnWaiter).toHaveBeenCalledOnce(), { timeout: 2000 })
    expect(w.swap.waiterRunning).toBe(true)
    expect(readJournal(w.home, w.root)).toMatchObject({ target: w.target, relaunch: true })
    expect(await version(w.target)).toContain('1.0.0')
    release()
    await installing
    expect(await version(w.target)).toContain('1.0.1')
  })

  it('still refuses a staged app that fails a slow click-time re-check, with the launcher already there to reopen the old one', async () => {
    let release!: () => void
    const gate = new Promise<void>(resolve => {release = resolve})
    let bundle = ''

    const w = await prepared({
      tools: {
        seal: async directory => {
          await gate
          await fs.writeFile(path.join(directory, 'Contents', 'Resources', 'runtime.py'), 'print("evil")\n')

          return snapshot(directory)
        }
      }
    })

    bundle = (await fs.readdir(w.root)).find(name => name.startsWith('update-'))!
    expect(bundle).toBeTruthy()
    const installing = w.swap.install({ relaunch: true })
    const settled = expect(installing).rejects.toThrow('tamper')

    await vi.waitFor(() => expect(w.swap.waiterRunning).toBe(true), { timeout: 2000 })
    release()
    await settled
    expect(await version(w.target)).toContain('1.0.0')
    expect(readJournal(w.home, w.root)).toBeNull()
  })

  it('catches a tamper in the window after the click check and puts the old app back', async () => {
    let bundle = ''
    let tampered = false

    const w = await prepared({
      tools: {
        // Runs after the click-time re-check and before the renames.
        processes: async () => {
          if (!tampered) {
            tampered = true
            await fs.writeFile(path.join(bundle, 'Contents', 'Resources', 'runtime.py'), 'print("evil")\n')
          }

          return []
        }
      }
    })

    bundle = path.join(w.root, (await fs.readdir(w.root)).find(name => name.startsWith('update-'))!, 'Atum.app')
    await expect(w.swap.install({ relaunch: true })).rejects.toThrow('after swap')
    expect(await version(w.target)).toContain('1.0.0')
    await expect(fs.stat(path.join(w.root, 'previous.app'))).rejects.toThrow()
    expect(readJournal(w.home, w.root)).toBeNull()
  })

  it('rejects a same-size backdated-mtime tamper of runtime.py between prepare and install, and leaves the installed app alone', async () => {
    const w = await prepared()
    const bundle = path.join(w.root, (await fs.readdir(w.root)).find(name => name.startsWith('update-'))!, 'Atum.app')
    const runtimePy = path.join(bundle, 'Contents', 'Resources', 'runtime.py')
    const origStat = await fs.stat(runtimePy)

    // Same byte length as `print("1.0.1")\n` and backdated to exact prior mtime.
    await fs.writeFile(runtimePy, 'print("9.9.9")\n')
    await fs.utimes(runtimePy, origStat.atime, origStat.mtime)
    await expect(w.swap.install({ relaunch: true })).rejects.toThrow('tamper')
    expect(await version(w.target)).toContain('1.0.0')
    expect(w.swap.waiterRunning).toBe(true)
    expect(readJournal(w.home, w.root)).toBeNull()
  })

  it('catches a same-size backdated-mtime tamper of runtime.py after click recheck and rolls back the swap', async () => {
    let bundle = ''
    let tampered = false

    const w = await prepared({
      tools: {
        processes: async () => {
          if (!tampered) {
            tampered = true
            const runtimePy = path.join(bundle, 'Contents', 'Resources', 'runtime.py')
            const origStat = await fs.stat(runtimePy)

            await fs.writeFile(runtimePy, 'print("9.9.9")\n')
            await fs.utimes(runtimePy, origStat.atime, origStat.mtime)
          }

          return []
        }
      }
    })

    bundle = path.join(w.root, (await fs.readdir(w.root)).find(name => name.startsWith('update-'))!, 'Atum.app')
    await expect(w.swap.install({ relaunch: true })).rejects.toThrow('after swap')
    expect(await version(w.target)).toContain('1.0.0')
    await expect(fs.stat(path.join(w.root, 'previous.app'))).rejects.toThrow()
    expect(readJournal(w.home, w.root)).toBeNull()
  })

  it('does not touch the installed app when the launcher cannot start', async () => {
    const w = await prepared({ tools: { spawnWaiter: async () => {throw new Error('spawn /bin/sh ENOENT')} } })

    await expect(w.swap.install({ relaunch: true })).rejects.toThrow('ENOENT')
    expect(w.swap.waiterRunning).toBe(false)
    expect(await version(w.target)).toContain('1.0.0')
    expect(readJournal(w.home, w.root)).toBeNull()
  })

  it('refuses to install what was never prepared', async () => {
    const w = await world()

    await expect(w.swap.install({ relaunch: true })).rejects.toThrow('tamper')
  })

  it('requires a genuinely absent bundle even when the seal reports a pathless ENOENT', async () => {
    const w = await prepared({ tools: {
      seal: async () => {throw Object.assign(new Error('File vanished during seal'), { code: 'ENOENT' })}
    } })

    await expect(w.swap.assertPrepared('1.0.1')).rejects.toBeInstanceOf(StageTamperedError)
    expect(w.swap.ready).toBe(false)
    expect(readPreparedStage(w.home, w.root)).toBeNull()
  })

  it('rejects a replaced bundle root and treats a deleted inner file as tamper', async () => {
    const w = await prepared()
    const bundle = readPreparedStage(w.home, w.root)!.bundle

    await fs.rm(bundle, { recursive: true })
    await fs.symlink(path.join(w.home, 'absent'), bundle)
    await expect(w.swap.assertPrepared('1.0.1')).rejects.toBeInstanceOf(StageTamperedError)
    const second = await prepared()

    await fs.unlink(path.join(second.swap.preparedResources(), 'runtime.py'))
    await expect(second.swap.assertPrepared('1.0.1')).rejects.toBeInstanceOf(StageTamperedError)
    expect(second.swap.ready).toBe(false)
  })

  it('distinguishes missing staged directory (ENOENT -> StageMissingError) from real tamper (StageTamperedError, fail closed)', async () => {
    // 1. Staged directory vanished -> StageMissingError (recoverable by re-staging).
    const missing = await prepared()
    const missingDirName = (await fs.readdir(missing.root)).find(name => name.startsWith('update-'))!
    const missingDir = path.join(missing.root, missingDirName)

    await fs.rm(missingDir, { recursive: true, force: true })
    const missingOutcome = await missing.swap.recheckPrepared('1.0.1')

    expect(missingOutcome).toMatchObject({ ok: false, reason: 'missing' })
    await expect(missing.swap.assertPrepared('1.0.1')).rejects.toBeInstanceOf(StageMissingError)
    expect(readPreparedStage(missing.home, missing.root)).toBeNull()

    // 2. Modified file inside bundle -> StageTamperedError and tampered copy is abandoned on disk.
    const tampered = await prepared()
    const tamperedDirName = (await fs.readdir(tampered.root)).find(name => name.startsWith('update-'))!
    const tamperedDir = path.join(tampered.root, tamperedDirName)
    const tamperedBundle = path.join(tamperedDir, 'Atum.app')

    await fs.writeFile(path.join(tamperedBundle, 'Contents', 'Resources', 'runtime.py'), 'print("evil")\n')
    const tamperedOutcome = await tampered.swap.recheckPrepared('1.0.1')

    expect(tamperedOutcome).toMatchObject({ ok: false, reason: 'tampered' })
    await expect(tampered.swap.assertPrepared('1.0.1')).rejects.toBeInstanceOf(StageTamperedError)
    expect(tampered.swap.ready).toBe(false)
    await expect(fs.stat(tamperedDir)).rejects.toThrow()
    expect(readPreparedStage(tampered.home, tampered.root)).toBeNull()

    // 3. Broken/dangling symlink injected inside the bundle -> ENOENT inside bundle is STILL tamper, never missing!
    const symlinkTamper = await prepared()
    const linkDirName = (await fs.readdir(symlinkTamper.root)).find(name => name.startsWith('update-'))!
    const linkDir = path.join(symlinkTamper.root, linkDirName)
    const linkBundle = path.join(linkDir, 'Atum.app')

    await fs.symlink(path.join(symlinkTamper.home, 'does-not-exist'), path.join(linkBundle, 'Contents', 'evil-link'))
    const linkOutcome = await symlinkTamper.swap.recheckPrepared('1.0.1')

    expect(linkOutcome).toMatchObject({ ok: false, reason: 'tampered' })
    await expect(symlinkTamper.swap.assertPrepared('1.0.1')).rejects.toBeInstanceOf(StageTamperedError)
    await expect(fs.stat(linkDir)).rejects.toThrow()
  })
})
