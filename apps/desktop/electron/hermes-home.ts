/**
 * hermes-home.ts
 *
 * Pure, DI-testable resolution of the shared subscription-credential directory.
 *
 * The ONE intentional cross-product share is the subscription credential
 * plane (Codex / Nous OAuth): hermes_cli/auth.py stores single-use refresh
 * tokens in <CLI home>/shared and serializes refresh with a cross-process
 * file lock. Packaged Atum re-homes HERMES_HOME, which would silently fork
 * that store (get_default_hermes_root() follows HERMES_HOME), so the main
 * process pins HERMES_SHARED_AUTH_DIR to the platform-native CLI shared dir
 * for every backend child — both products then refresh the SAME credential
 * instead of duplicating a single-use token. resolveSharedAuthDirEnv()
 * computes that pin; it is a no-op in dev, in managed sandboxes, and when
 * the user already set an explicit shared-dir override.
 */

import path from 'node:path'

function pathModuleForPlatform(platform = process.platform) {
  return platform === 'win32' ? path.win32 : path.posix
}

/**
 * The platform-native CLI product home. Mirrors
 * hermes_constants._get_platform_default_hermes_home() exactly:
 *   win32 → %LOCALAPPDATA%\hermes (fallback ~\AppData\Local\hermes)
 *   posix → ~/.hermes
 * This Node process cannot import the Python module, so the rule is mirrored
 * here — keep the two in sync.
 */
function nativeHermesProductHome({ platform = process.platform, env = process.env, homeDir }: any = {}) {
  const pm = pathModuleForPlatform(platform)

  if (platform === 'win32') {
    const localAppData = String(env?.LOCALAPPDATA || '').trim()
    const base = localAppData || pm.join(homeDir, 'AppData', 'Local')

    return pm.join(base, 'hermes')
  }

  return pm.join(homeDir, '.hermes')
}

/**
 * Candidate directories for the shared subscription-credential store, most
 * authoritative first. The CLI's default is <native home>/shared; a Windows
 * CLI install that predates the LOCALAPPDATA migration keeps its store under
 * ~/.hermes/shared, so that legacy location is the second rung (existence-
 * checked by the caller).
 */
function sharedAuthDirCandidates({ platform = process.platform, env = process.env, homeDir }: any = {}) {
  const pm = pathModuleForPlatform(platform)
  const roots = [nativeHermesProductHome({ platform, env, homeDir })]

  if (platform === 'win32') {
    roots.push(pm.join(homeDir, '.hermes'))
  }

  return roots.map(root => pm.join(root, 'shared'))
}

/**
 * The env pin that keeps packaged Atum on the CLI's shared credential plane.
 * Returns {} (no pin) when:
 *   - not packaged (dev keeps the historical HERMES_HOME-follows behavior),
 *   - the user explicitly set HERMES_SHARED_AUTH_DIR / HERMES_CODEX_SHARED_AUTH_DIR
 *     (their choice wins; it is already in process.env), or
 *   - a managed test sandbox is active (sandboxes stay hermetic — a packaged
 *     test run must not touch the real shared credential store).
 */
function resolveSharedAuthDirEnv({
  isPackaged,
  platform = process.platform,
  env = process.env,
  homeDir,
  directoryExists = () => false
}: any = {}) {
  if (!isPackaged) {
    return {}
  }

  if (String(env?.HERMES_SHARED_AUTH_DIR || '').trim() || String(env?.HERMES_CODEX_SHARED_AUTH_DIR || '').trim()) {
    return {}
  }

  if (String(env?.HERMES_DESKTOP_USER_DATA_DIR || '').trim()) {
    return {}
  }

  const candidates = sharedAuthDirCandidates({ platform, env, homeDir })

  return { HERMES_SHARED_AUTH_DIR: candidates.find(candidate => directoryExists(candidate)) || candidates[0] }
}

export {
  nativeHermesProductHome,
  resolveSharedAuthDirEnv,
  sharedAuthDirCandidates
}
