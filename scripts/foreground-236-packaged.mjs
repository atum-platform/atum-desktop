import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { homedir } from 'node:os'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

assert.equal(process.env.RUNNER_ENVIRONMENT, 'github-hosted')
assert.equal(process.platform, 'darwin')
const revision = process.env.EXPECTED_REVISION
const variant = process.env.ACCEPTANCE_VARIANT
assert(['baseline', 'candidate'].includes(variant))
const temp = process.env.RUNNER_TEMP
const require = createRequire(path.join(process.cwd(), 'package.json'))
const desktop = path.resolve('apps/desktop')
const appDir = path.join(desktop, 'dist-matrix')
const title = `Atum Foreground ${variant}`
const bundleID = `com.atum.foreground-236-${variant}`
const gui = path.join(temp, 'foreground-236-gui')
const logs = path.join(homedir(), 'Library', 'Logs', 'Atum Matrix Candidate', 'main.log')
const run = (file, args) => execFileSync(file, args, { encoding: 'utf8', timeout: 15_000 }).trim()
const probe = command => run(gui, [command, bundleID])
const state = () => JSON.parse(probe('state'))
const read = file => existsSync(file) ? readFileSync(file, 'utf8') : ''
const result = (scenario, outcome, evidence) => console.log(JSON.stringify({ variant, scenario, outcome, evidence }))

const stamp = JSON.parse(readFileSync(path.join(appDir, 'matrix-build-stamp.json')))
assert.equal(stamp.commit, revision)
assert.equal(stamp.dirty, false)
const output = path.join(temp, `package-${variant}`)
mkdirSync(output)
const configPath = path.join(output, 'matrix-public-config.json')
const config = {
  issuer: 'http://127.0.0.1:9/',
  server: 'http://127.0.0.1:9',
  nativeClientId: 'foreground-ci',
}
writeFileSync(configPath, JSON.stringify(config))
const { build, Platform, Arch } = require('electron-builder')
const builderConfig = JSON.parse(readFileSync(path.join(desktop, 'matrix-builder.json')))
delete builderConfig.beforePack
delete builderConfig.afterPack
await build({
  projectDir: desktop,
  targets: Platform.MAC.createTarget(['dir'], Arch.arm64),
  publish: 'never',
  config: {
    ...builderConfig,
    appId: bundleID,
    productName: title,
    electronDist: path.resolve(require('electron'), '../../../..'),
    directories: { ...builderConfig.directories, output },
    mac: {
      ...builderConfig.mac,
      extendInfo: { ...builderConfig.mac.extendInfo, CFBundleDisplayName: title },
      extraResources: [{ from: configPath, to: 'matrix-public-config.json' }],
    },
  },
})
const appOutput = path.join(output, 'mac-arm64')
const bundles = readdirSync(appOutput).filter(name => name.endsWith('.app'))
assert.equal(bundles.length, 1, 'expected exactly one test app bundle')
const app = path.join(appOutput, bundles[0])
assert.equal(run('/usr/libexec/PlistBuddy', [
  '-c', 'Print :CFBundleIdentifier', path.join(app, 'Contents', 'Info.plist'),
]), bundleID)
assert(existsSync(path.join(app, 'Contents', 'Resources', 'app.asar')))
result('package', 'BUILT', {
  sha: stamp.commit,
  package: 'electron-builder arm64 directory with local offline configuration',
  omitted: 'release-only staging hooks and service resources',
})

function finder() {
  run('/usr/bin/open', ['-a', 'Finder', temp])
  run(gui, ['require-desktop'])
}

async function waitFor(condition, timeout = 10_000) {
  const deadline = Date.now() + timeout
  let observations = []
  let previous = ''
  do {
    const current = state()
    const key = JSON.stringify(current)
    if (previous !== key) {
      previous = key
      observations.push(current)
    }
    if (condition(current)) return { ok: true, observations }
    await delay(250)
  } while (Date.now() < deadline)
  return { ok: false, observations }
}

async function stop() {
  const current = state()
  if (!current.running) return
  process.kill(current.pid, 'SIGTERM')
  let stopped = await waitFor(s => !s.running, 3000)
  if (!stopped.ok && state().pid === current.pid) {
    process.kill(current.pid, 'SIGKILL')
    stopped = await waitFor(s => !s.running, 6000)
  }
  assert(stopped.ok, 'the isolated test app remained running after SIGTERM')
}

const visible = s => s.active && s.onScreen
const behind = s => s.running && !s.active && !s.onScreen
const payload = Buffer.from(JSON.stringify({
  companyId: 'a0000000-0000-4000-8000-a00000000001',
  roomId: '!foreground-ci:matrix.example.invalid',
  eventId: '$foreground-ci',
})).toString('base64url')
const link = `atum://message/v1/${payload}`
let failures = 0
const security = (...args) => {
  try {
    return execFileSync('/usr/bin/security', args, {
      encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
    }).trim()
  } catch {
    // The ephemeral keychain password appears in two command argument lists.
    throw new Error(`runner keychain setup failed: ${args[0]}`)
  }
}
const keychainList = () => [...security('list-keychains', '-d', 'user').matchAll(/"([^"]+)"/gu)].map(value => value[1])
const originalKeychains = keychainList()
const originalDefault = security('default-keychain', '-d', 'user').replace(/^"|"$/gu, '')

function freshKeychain(name) {
  const file = path.join(output, `${name}.keychain-db`)
  const password = randomBytes(18).toString('hex')
  security('create-keychain', '-p', password, file)
  security('unlock-keychain', '-p', password, file)
  security('list-keychains', '-d', 'user', '-s', file)
  security('default-keychain', '-d', 'user', '-s', file)
  return file
}

function restoreKeychain(file) {
  security('list-keychains', '-d', 'user', '-s', ...originalKeychains)
  security('default-keychain', '-d', 'user', '-s', originalDefault)
  security('delete-keychain', file)
}

function closedDiagnostics(logPosition, stderr, stdout) {
  return {
    mainLog: read(logs).slice(logPosition).split('\n').filter(line =>
      /\[Matrix\]|\[updates\]|\[matrix\]|Error|failed/iu.test(line)).slice(-30),
    stderr: read(stderr).trim().slice(-6000),
    stdout: read(stdout).trim().slice(-2800),
  }
}

async function scenario(name, perform) {
  const stderr = path.join(output, `${name}.stderr`)
  const stdout = path.join(output, `${name}.stdout`)
  const logPosition = read(logs).length
  const logContains = message => read(logs).slice(logPosition).includes(message) || read(stderr).includes(message)
  let keychain
  try {
    await stop()
    finder()
    keychain = freshKeychain(name)
    const launch = ({ background = false, url } = {}) => run('/usr/bin/open', [
      ...(background ? ['-g'] : []), '-n', '-a', app,
      '--stdout', stdout, '--stderr', stderr, '--env', 'ELECTRON_RUN_AS_NODE=',
      ...(url ? [url] : []), '--args', `--matrix-profile=${variant}-${name}`,
    ])
    const evidence = await perform({ launch, logContains })
    if (!evidence.ok) failures++
    result(name, evidence.ok ? 'PASS' : 'FAIL', { ...evidence, ...closedDiagnostics(logPosition, stderr, stdout) })
  } catch (error) {
    failures++
    result(name, 'FAIL', { error: error.message, state: state(), ...closedDiagnostics(logPosition, stderr, stdout) })
  } finally {
    try {
      await stop()
    } finally {
      if (keychain) restoreKeychain(keychain)
    }
  }
}

await scenario('cold-foreground', async ({ launch }) => {
  launch()
  return waitFor(visible, 25_000)
})
await scenario('cold-validated-link', async ({ launch, logContains }) => {
  launch({ background: true, url: link })
  return waitFor(s => visible(s) && logContains('message link accepted'), 25_000)
})
await scenario('background-then-reopen', async ({ launch, logContains }) => {
  launch({ background: true })
  const initial = await waitFor(s => s.running && (
    logContains('[Matrix] launch ') || (s.onScreen && s.active)
  ), 25_000)
  const before = state()
  finder()
  run('/usr/bin/open', ['-a', app])
  const reopened = await waitFor(visible)
  return {
    ok: reopened.ok,
    expectedInactiveLaunch: behind(before),
    initial: initial.observations,
    before,
    reopened: reopened.observations,
  }
})
result('notification', 'NOT RUN', 'Offline signed-out fixture has no authenticated notification source')
process.exitCode = failures ? 1 : 0
