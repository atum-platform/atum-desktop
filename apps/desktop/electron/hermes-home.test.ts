/**
 * Tests for electron/hermes-home.ts — the shared-credential pin.
 *
 * Run with: npm run test:desktop:platforms (vitest project "electron").
 */

import assert from 'node:assert/strict'

import { test } from 'vitest'

import {
  nativeHermesProductHome,
  resolveSharedAuthDirEnv,
  sharedAuthDirCandidates
} from './hermes-home'

const POSIX = 'darwin'
const WIN = 'win32'

const baseDeps = {
  platform: POSIX,
  env: {} as Record<string, string>,
  userDataPath: '/home/example/Library/Application Support/Atum',
  homeDir: '/home/example',
  directoryExists: () => false
}

// --- native CLI home mirror ---

test('nativeHermesProductHome mirrors hermes_constants._get_platform_default_hermes_home', () => {
  assert.equal(nativeHermesProductHome({ platform: POSIX, env: {}, homeDir: '/home/example' }), '/home/example/.hermes')
  assert.equal(
    nativeHermesProductHome({
      platform: WIN,
      env: { LOCALAPPDATA: 'C:\\Users\\u\\AppData\\Local' },
      homeDir: 'C:\\Users\\u'
    }),
    'C:\\Users\\u\\AppData\\Local\\hermes'
  )
  // LOCALAPPDATA missing → ~\AppData\Local fallback, same as Python.
  assert.equal(
    nativeHermesProductHome({ platform: WIN, env: {}, homeDir: 'C:\\Users\\u' }),
    'C:\\Users\\u\\AppData\\Local\\hermes'
  )
})

// --- shared credential plane ---

test('packaged pins HERMES_SHARED_AUTH_DIR to the CLI native shared dir', () => {
  const pin = resolveSharedAuthDirEnv({ ...baseDeps, isPackaged: true })

  assert.deepEqual(pin, { HERMES_SHARED_AUTH_DIR: '/home/example/.hermes/shared' })
})

test('packaged Windows falls back to the legacy ~/.hermes/shared when it exists', () => {
  const deps = {
    isPackaged: true,
    platform: WIN,
    env: { LOCALAPPDATA: 'C:\\Users\\u\\AppData\\Local' },
    homeDir: 'C:\\Users\\u'
  }

  // Neither exists → native default wins.
  assert.deepEqual(resolveSharedAuthDirEnv({ ...deps, directoryExists: () => false }), {
    HERMES_SHARED_AUTH_DIR: 'C:\\Users\\u\\AppData\\Local\\hermes\\shared'
  })
  // Legacy store present → share the credential the CLI actually has.
  assert.deepEqual(resolveSharedAuthDirEnv({ ...deps, directoryExists: p => p === 'C:\\Users\\u\\.hermes\\shared' }), {
    HERMES_SHARED_AUTH_DIR: 'C:\\Users\\u\\.hermes\\shared'
  })
})

test('shared pin is a no-op in dev, in sandboxes, and under explicit user overrides', () => {
  assert.deepEqual(resolveSharedAuthDirEnv({ ...baseDeps, isPackaged: false }), {})
  assert.deepEqual(
    resolveSharedAuthDirEnv({ ...baseDeps, isPackaged: true, env: { HERMES_DESKTOP_USER_DATA_DIR: '/tmp/sb' } }),
    {}
  )
  assert.deepEqual(
    resolveSharedAuthDirEnv({ ...baseDeps, isPackaged: true, env: { HERMES_SHARED_AUTH_DIR: '/x/shared' } }),
    {}
  )
  assert.deepEqual(
    resolveSharedAuthDirEnv({ ...baseDeps, isPackaged: true, env: { HERMES_CODEX_SHARED_AUTH_DIR: '/x/codex' } }),
    {}
  )
})

test('shared candidates only ever point at CLI credential dirs, never at the Atum home', () => {
  const atumHome = `${baseDeps.userDataPath}/hermes-home`

  for (const candidate of sharedAuthDirCandidates(baseDeps)) {
    assert.ok(!candidate.startsWith(atumHome), `${candidate} must not live under the Atum home`)
  }
})
