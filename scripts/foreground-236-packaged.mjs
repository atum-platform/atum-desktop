import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { homedir } from 'node:os'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

assert.equal(process.env.RUNNER_ENVIRONMENT, 'github-hosted')
assert.equal(process.platform, 'darwin')
const temp = process.env.RUNNER_TEMP
const require = createRequire(path.join(process.cwd(), 'package.json'))
const appDir = path.resolve('apps/desktop/dist-matrix')
const title = 'Atum 236 Foreground QA'
const app = path.join(temp, `${title}.app`)
const bundleID = 'com.atum.foreground-236-qa'
const resources = path.join(app, 'Contents', 'Resources')
const plist = path.join(app, 'Contents', 'Info.plist')
const gui = path.join(temp, 'foreground-236-gui')
const logs = path.join(homedir(), 'Library', 'Logs', 'Atum Matrix Candidate', 'main.log')
const run = (file, args) => execFileSync(file, args, { encoding: 'utf8', timeout: 10_000 }).trim()
const probe = (...args) => run(gui, [...args, bundleID])
const state = () => JSON.parse(probe('state'))
const logText = () => existsSync(logs) ? readFileSync(logs, 'utf8') : ''
const finder = () => run('/usr/bin/open', ['-a', 'Finder', temp])
const result = (test, status, evidence) => console.log(JSON.stringify({ test, status, evidence }))

const stamp = JSON.parse(readFileSync(path.join(appDir, 'matrix-build-stamp.json')))
assert.equal(stamp.commit, process.env.PRODUCT_REVISION)
assert.equal(stamp.dirty, false)
run('/bin/cp', ['-cR', path.resolve(require('electron'), '../../..'), app])
for (const command of [
  `Set :CFBundleIdentifier ${bundleID}`,
  `Set :CFBundleName ${title}`,
  'Delete :CFBundleURLTypes',
  'Add :CFBundleURLTypes array',
  'Add :CFBundleURLTypes:0 dict',
  'Add :CFBundleURLTypes:0:CFBundleURLName string AtumForegroundProbe',
  'Add :CFBundleURLTypes:0:CFBundleURLSchemes array',
  'Add :CFBundleURLTypes:0:CFBundleURLSchemes:0 string atum',
]) {
  try {
    run('/usr/libexec/PlistBuddy', ['-c', command, plist])
  } catch (error) {
    if (!command.startsWith('Delete') && !command.startsWith('Set :CFBundleName')) throw error
  }
}
run('/usr/bin/plutil', ['-replace', 'CFBundleDisplayName', '-string', title, plist])
const { createPackage } = require('@electron/asar')
await createPackage(appDir, path.join(resources, 'app.asar'))
writeFileSync(path.join(resources, 'matrix-public-config.json'), JSON.stringify({
  issuer: 'https://auth.example.invalid/',
  server: 'https://matrix.example.invalid',
  nativeClientId: 'foreground-ci',
}))
// This is a throwaway offline package of the shipped app code. No release runtime
// resources, Developer ID, update feed, or live service credentials are supplied.
result('package', 'BUILT', { commit: stamp.commit, type: 'offline app.asar test bundle' })
const marker = (position, pattern) => logText().slice(position).includes(pattern)
async function waitFor(description, predicate) {
  const deadline = Date.now() + 18_000
  do {
    const current = state()
    if (predicate(current)) return current
    await delay(200)
  } while (Date.now() < deadline)
  const safeLines = logText().split('\n').filter(line =>
    /\[Matrix\] (launch (window|hidden|deferred) ms=|window raise reason=|message link (accepted|invalid)$)/u.test(line)).slice(-12)
  throw new Error(`${description}: state=${JSON.stringify(state())}, focus logs=${JSON.stringify(safeLines)}`)
}

let failures = 0
async function check(name, fn) {
  try {
    result(name, 'PASS', await fn())
  } catch (error) {
    failures++
    result(name, 'FAIL', error.message)
  }
}
const visible = appState => appState.active && appState.onScreen
const hidden = appState => appState.running && appState.hidden && !appState.active && !appState.onScreen
async function hide() {
  probe('hide')
  finder()
  return waitFor('hidden with Finder in front', hidden)
}
const start = logText().length
run('/usr/bin/open', ['-a', app])
await check('packaged cold foreground launch', () => waitFor('foreground window after renderer startup', s =>
  visible(s) && marker(start, 'reason=startup action=show')))
if (state().running) {
  await check('packaged background reopen', async () => {
    await hide()
    const position = logText().length
    run('/usr/bin/open', ['-g', '-a', app])
    return waitFor('background reopen refused without stacking', s =>
      hidden(s) && marker(position, 'reason=mac_reopen action=none'))
  })
  const permission = state()
  if (!permission.canPost || !permission.accessibility) {
    for (const test of ['packaged hidden Dock click', 'packaged minimized Dock click']) {
      result(test, 'NOT RUN', { canPost: permission.canPost, accessibility: permission.accessibility })
    }
  } else {
    await check('packaged hidden Dock click', async () => {
      await hide()
      const position = logText().length
      console.log(run(gui, ['dock-click', bundleID, title]))
      return waitFor('Dock revealed hidden candidate', s => visible(s) && marker(position, 'reason=mac_reopen action=show'))
    })
    await check('packaged minimized Dock click', async () => {
      if (!visible(state())) {
        run('/usr/bin/open', ['-a', app])
        await waitFor('visible setup for minimize', visible)
      }
      probe('minimize')
      finder()
      await waitFor('candidate minimized', s => s.minimized && !s.onScreen)
      const position = logText().length
      console.log(run(gui, ['dock-click', bundleID, title]))
      return waitFor('Dock restored minimized candidate', s => visible(s) && !s.minimized &&
        marker(position, 'reason=mac_reopen action=show'))
    })
  }
  await check('packaged validated deep-link foreground', async () => {
    await hide()
    const position = logText().length
    const payload = Buffer.from(JSON.stringify({
      companyId: 'a0000000-0000-4000-8000-a00000000001',
      roomId: '!foreground-ci:matrix.example.invalid',
      eventId: '$foreground-ci',
    })).toString('base64url')
    run('/usr/bin/open', ['-g', '-a', app, `atum://message/v1/${payload}`])
    return waitFor('validated URL revealed candidate', s => visible(s) &&
      marker(position, 'message link accepted') && marker(position, 'reason=deep_link action=show'))
  })
} else {
  result('packaged background, Dock, and links', 'NOT RUN', 'candidate process did not survive foreground startup')
}
result('packaged notification click', 'NOT RUN', 'Signed-out offline bundle has no live device or message notification source')
process.exitCode = failures === 0 ? 0 : 1
