import { execFile } from 'node:child_process'
import { readFileSync, statSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import {
  BUNDLED_PYTHON_VERSION,
  bundledRuntimeLayout,
  cleanupVerifiedBundledRuntime,
  invalidateVerifiedProbeCache,
  readVerifiedProbeCache,
  resolveBundledHermesRuntime,
  type VerifiedProbeStamp,
  writeVerifiedProbeCache
} from '../bundled-runtime'
import { resolveSharedAuthDirEnv } from '../hermes-home'

import { type MatrixHermesRuntimeConfig, readMatrixHermesRuntime } from './hermes-runtime'

/** Reuse the verified bundle's existing Node payload; no second runtime or Electron Node mode. */
export function selectMatrixLocalBrainProcess(packaged: boolean, runtime?: MatrixHermesRuntimeConfig):
  { nodePath: string; runAsNode: boolean } | undefined {
  if (!packaged) {return { nodePath: process.execPath, runAsNode: true }}

  return runtime?.bundled ? { nodePath: path.join(runtime.bundled.nodeBin, 'node'), runAsNode: false } : undefined
}

/** Diagnostics are closed codes, never raw filesystem/JSON/provider errors. */
export function matrixRuntimeFailureCode(error: unknown) {
  if (error && typeof error === 'object' && 'code' in error && error.code === 'bundled_runtime_identity_invalid') {
    return 'bundled_runtime_identity_invalid'
  }

  return error instanceof Error && error.message === 'matrix_packaged_runtime_override_denied'
    ? 'matrix_packaged_runtime_override_denied'
    : 'matrix_runtime_configuration_invalid'
}

function probeBundledPythonAsync(python: string, sourceRoot: string): Promise<boolean> {
  return new Promise<boolean>(resolve => {
    execFile(
      python,
      [
        '-I',
        '-B',
        '-c',
        // The expected version comes from the bundle's own constant: a hard-coded 3.11 here refused
        // every packaged 0.20.38 runtime after the Python 3.14 upgrade (no local agent could start).
        "import sys; assert '%d.%d' % sys.version_info[:2] == sys.argv[2]; sys.path.insert(0, sys.argv[1]); import hermes_cli.config, yaml",
        sourceRoot,
        BUNDLED_PYTHON_VERSION
      ],
      {
        env: { PYTHON_DOTENV_DISABLED: '1' },
        timeout: 5_000
      },
      error => {
        resolve(!error)
      }
    )
  })
}

/** Packaging, not PATH or a renderer, owns the executable in a distributed app. */
export async function selectMatrixHermesRuntime(options: {
  packaged: boolean
  resources: string
  assets: string
  userData: string
  developmentFile?: string
}): Promise<MatrixHermesRuntimeConfig | undefined> {
  if (!options.packaged) {
    return options.developmentFile ? readMatrixHermesRuntime(options.developmentFile) : undefined
  }

  if (options.developmentFile) {
    throw new Error('matrix_packaged_runtime_override_denied')
  }

  const stamp = JSON.parse(readFileSync(path.join(options.assets, 'matrix-build-stamp.json'), 'utf8'))
  const profiles = path.join(options.userData, 'hermes')
  const sourceRoot = path.join(options.resources, 'runtime', 'hermes-agent')
  const cacheEligible =
    stamp?.dirty === false && typeof stamp?.commit === 'string' && /^[0-9a-f]{40}$/iu.test(stamp.commit)
  const layout = bundledRuntimeLayout(options.resources)

  const pythonProbeStamp = (python: string): VerifiedProbeStamp | null => {
    if (!cacheEligible) {
      return null
    }

    try {
      const stat = statSync(python)

      if (!stat || !stat.isFile()) {
        return null
      }

      return {
        commit: stamp.commit,
        python,
        source: sourceRoot,
        pythonVersion: BUNDLED_PYTHON_VERSION,
        mtimeMs: stat.mtimeMs,
        size: stat.size
      }
    } catch {
      return null
    }
  }

  // Pre-verify the bundled Python asynchronously so `resolveBundledHermesRuntime` never blocks the main thread.
  const layoutProbeStamp = pythonProbeStamp(layout.python)
  let verifiedFromCache = Boolean(layoutProbeStamp && readVerifiedProbeCache(profiles, layoutProbeStamp))
  let asyncProbeResult: boolean | undefined

  if (!verifiedFromCache) {
    asyncProbeResult = await probeBundledPythonAsync(layout.python, sourceRoot)

    if (layoutProbeStamp) {
      if (asyncProbeResult) {
        writeVerifiedProbeCache(profiles, layoutProbeStamp)
      } else {
        invalidateVerifiedProbeCache(profiles)
      }
    }
  }

  const resolved = resolveBundledHermesRuntime({
    isPackaged: true,
    resourcesPath: options.resources,
    hermesHome: profiles,
    currentEnv: {},
    expectedProductCommit: stamp.commit,
    expectedProductDirty: stamp.dirty,
    cleanupRuntime: (python, source, home) => {
      if (verifiedFromCache) {
        return
      }

      cleanupVerifiedBundledRuntime(python, source, home)
    },
    // Isolated import probe: only this bundle is added, with no user-site,
    // working-directory, dotenv or provider configuration fallback.
    // Repeat launches of the exact same verified signed bundle hit the stat-validated
    // probe cache and skip Python 3.14 process spawning.
    probeRuntime: python => {
      if (python === layout.python) {
        return verifiedFromCache || asyncProbeResult === true
      }

      const probeStamp = pythonProbeStamp(python)

      if (probeStamp && readVerifiedProbeCache(profiles, probeStamp)) {
        verifiedFromCache = true

        return true
      }

      return false
    }
  })

  if (!resolved) {
    throw new Error('matrix_packaged_runtime_unavailable')
  }

  // The pin applies however Atum was launched: an assistant's Hermes never inherits the
  // shell's shared-folder settings (hermes-runtime.ts WITHHELD_ENV), so the resolver must not
  // step aside for them as it does for the old app, where they pass through.
  const launchEnv = Object.fromEntries(
    Object.entries(process.env).filter(
      ([key]) => !['HERMES_SHARED_AUTH_DIR', 'HERMES_CODEX_SHARED_AUTH_DIR'].includes(key)
    )
  )

  const shared = resolveSharedAuthDirEnv({
    isPackaged: true,
    platform: process.platform,
    env: launchEnv,
    homeDir: os.homedir(),
    directoryExists: (candidate: string) => {
      try {
        return statSync(candidate).isDirectory()
      } catch {
        return false
      }
    }
  }) as { HERMES_SHARED_AUTH_DIR?: string }

  return {
    python: resolved.command,
    source: resolved.root,
    profiles,
    bundled: {
      browserBin: layout.browserBin,
      nodeBin: layout.nodeBin,
      chromium: layout.chromium,
      toolBins: layout.toolBins,
      ...(shared.HERMES_SHARED_AUTH_DIR ? { sharedAuthDir: shared.HERMES_SHARED_AUTH_DIR } : {})
    }
  }
}
