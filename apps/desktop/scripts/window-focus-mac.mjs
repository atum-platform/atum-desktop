// Run with Node on a Mac with the desktop workspace dependencies installed.
// The default run launches a temporary Electron bundle only in the background.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

assert.equal(process.platform, 'darwin')
const foreground = process.argv.includes('--foreground')
const require = createRequire(import.meta.url)
const { transformSync } = require('esbuild')
const root = mkdtempSync(path.join(tmpdir(), 'atum-focus-'))
const bundle = path.join(root, 'Atum Focus Probe.app')
const appDir = path.join(bundle, 'Contents', 'Resources', 'app')
const events = path.join(root, 'events')
const stderr = path.join(root, 'stderr')
const env = { ...process.env }
delete env.ELECTRON_RUN_AS_NODE
const run = (file, args) => execFileSync(file, args, { env, encoding: 'utf8' })
const front = () => run('/usr/bin/lsappinfo', ['front']).trim()
const visibleWindowOwners = () => JSON.parse(run('/usr/bin/osascript', ['-l', 'JavaScript', '-e', `
  ObjC.import('CoreGraphics')
  const list = $.CGWindowListCopyWindowInfo(
    $.kCGWindowListOptionOnScreenOnly | $.kCGWindowListExcludeDesktopElements, $.kCGNullWindowID
  )
  const windows = ObjC.deepUnwrap(ObjC.castRefToObject(list))
  JSON.stringify(windows.filter(window => window.kCGWindowLayer === 0).map(window => window.kCGWindowOwnerPID))
`]))
let probePid

async function waitFor(event, action) {
  for (let attempt = 0; attempt < 80; attempt++) {
    const lines = readFileSync(events, 'utf8').trim().split('\n').filter(Boolean).map(line => JSON.parse(line))
    const ready = lines.find(line => line.event === 'ready')
    if (ready) probePid = ready.pid
    const match = lines.find(line => line.event === event && (action === undefined || action === line.action))
    if (match) return match
    await delay(100)
  }
  throw new Error(`Probe timed out waiting for ${event}. Events: ${readFileSync(events, 'utf8')}\n${readFileSync(stderr, 'utf8')}`)
}

async function stop() {
  if (!probePid) return
  try {
    process.kill(probePid, 'SIGTERM')
  } catch (error) {
    if (error.code !== 'ESRCH') throw error
  }
  probePid = undefined
  await delay(250)
}

function launch(background, mode) {
  writeFileSync(events, '')
  writeFileSync(stderr, '')
  run('/usr/bin/open', [
    ...(background ? ['-g'] : []), '-n', '-a', bundle, '--env', 'ELECTRON_RUN_AS_NODE=',
    '--stderr', stderr, '--args', `--probe-${mode}`
  ])
}

function assertPresentation(result, foreground, previous) {
  assert.equal(result.visible, foreground)
  assert.equal(result.focused, foreground)
  assert.equal(front() === previous, !foreground)
  const owners = visibleWindowOwners()
  assert(owners.length, 'The GUI session must have an on-screen window to verify stacking.')
  assert.equal(owners.includes(probePid), foreground, 'Probe window presence in the WindowServer stack')
}

try {
  const electron = require('electron')
  run('/bin/cp', ['-cR', path.resolve(electron, '../../..'), bundle])
  const id = `com.atum.window-focus-probe.${path.basename(root).slice(-6).toLowerCase()}`
  run('/usr/libexec/PlistBuddy', [
    '-c', `Set CFBundleIdentifier ${id}`, path.join(bundle, 'Contents', 'Info.plist')
  ])
  mkdirSync(appDir, { recursive: true })
  mkdirSync(path.join(root, 'profile'))
  writeFileSync(path.join(appDir, 'package.json'), '{"name":"atum-window-focus-probe","main":"main.cjs"}')
  const policy = readFileSync(new URL('../electron/matrix/window-focus.ts', import.meta.url), 'utf8')
  writeFileSync(path.join(appDir, 'policy.cjs'), transformSync(policy, { loader: 'ts', format: 'cjs' }).code)
  writeFileSync(path.join(appDir, 'main.cjs'), `
    const { appendFileSync } = require('node:fs')
    const { app, BrowserWindow } = require('electron')
    const { MatrixFrontPolicy } = require('./policy.cjs')
    const policy = new MatrixFrontPolicy()
    app.setPath('userData', ${JSON.stringify(path.join(root, 'profile'))})
    const record = (event, values) => appendFileSync(
      ${JSON.stringify(events)}, JSON.stringify({ event, ...values }) + '\\n'
    )
    let window
    let startupPending = false
    const present = reason => {
      if (!window) return
      const action = policy.decide(reason)
      if (action === 'show') { startupPending = false; window.show(); window.focus() }
      record(reason, { action, visible: window.isVisible(), focused: window.isFocused() })
    }
    app.on('did-become-active', () => {
      policy.setMacAppActive(true)
      if (startupPending) present('startup')
    })
    app.on('did-resign-active', () => policy.setMacAppActive(false))
    app.on('activate', () => present('mac_reopen'))
    app.whenReady().then(() => {
      window = new BrowserWindow({ show: false })
      record('ready', { pid: process.pid })
      if (process.argv.includes('--probe-startup')) {
        setTimeout(() => {
          startupPending = true
          present('startup')
        }, 300)
      }
    })
    setTimeout(() => app.exit(0), 20_000)
  `)
  const previous = front()
  assert(previous, 'Run the probe in a macOS GUI session with another app frontmost.')
  launch(true, 'hidden')
  await waitFor('ready')
  run('/usr/bin/open', [...(foreground ? [] : ['-g']), '-a', bundle])
  const reopen = await waitFor('mac_reopen')
  assert.equal(reopen.action, foreground ? 'show' : 'none')
  assertPresentation(reopen, foreground, previous)
  console.log(`${foreground ? 'Foreground' : 'Background'} reopen:`, reopen)
  await stop()

  const beforeStartup = front()
  launch(true, 'startup')
  const startup = await waitFor('startup', 'none')
  assertPresentation(startup, false, beforeStartup)
  console.log('Background startup:', startup)

  if (foreground) {
    run('/usr/bin/open', ['-a', bundle])
    const resumed = await waitFor('startup', 'show')
    assertPresentation(resumed, true, beforeStartup)
    console.log('Deferred startup after activation:', resumed)
    await stop()

    const beforeColdLaunch = front()
    launch(false, 'startup')
    const cold = await waitFor('startup', 'show')
    assertPresentation(cold, true, beforeColdLaunch)
    console.log('Cold foreground startup:', cold)
  }
} finally {
  try {
    await stop()
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}
