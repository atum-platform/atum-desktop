import { existsSync, readdirSync, readFileSync, realpathSync, rmSync } from 'node:fs'
import { access, readdir, readFile, realpath, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import { writeFileDurably, writeFileDurablyAsync } from '../work/session/files'

import { matrixCodexStoreMode, matrixCodexStoreModeAsync } from './codex-accounts'
import type { MatrixHermesRuntimeConfig } from './hermes-runtime'

/** Written to userData once the 0.18.3 Codex migration has finished; it then never runs again. */
export const MATRIX_CODEX_MIGRATION_MARKER = 'matrix-codex-accounts-0.18.3.json'

const CODEX_PROVIDER = 'openai-codex'
const CODEX_STORE = 'codex_auth.json'
const AGENT_HOME = /^[a-f0-9]{64}$/

/** Where one agent home's Hermes kept its shared Codex sign-in before 0.18.3. */
export function matrixLegacyCodexStore(
  config: Pick<MatrixHermesRuntimeConfig, 'bundled'>,
  home: string,
  env: NodeJS.ProcessEnv,
  homeDir: string,
  platform: NodeJS.Platform = process.platform
): string | undefined {
  const named = env.HERMES_CODEX_SHARED_AUTH_DIR?.trim() || config.bundled?.sharedAuthDir || env.HERMES_SHARED_AUTH_DIR?.trim()

  if (named) {
    const folder =
      named === '~' || named.startsWith(`~${path.sep}`) || named.startsWith('~/')
        ? path.join(homeDir, named.slice(1))
        : named

    return path.isAbsolute(folder) ? path.join(folder, CODEX_STORE) : undefined
  }

  const native =
    platform === 'win32'
      ? path.join(env.LOCALAPPDATA?.trim() || path.join(homeDir, 'AppData', 'Local'), 'hermes')
      : path.join(homeDir, '.hermes')

  const inside = path.relative(resolvedPath(native), resolvedPath(home))

  const root =
    !inside.startsWith('..') && !path.isAbsolute(inside)
      ? native
      : path.basename(path.dirname(home)) === 'profiles'
        ? path.dirname(path.dirname(home))
        : home

  return path.join(root, 'shared', CODEX_STORE)
}

function resolvedPath(value: string): string {
  const absolute = path.resolve(value)
  const parent = path.dirname(absolute)

  try {
    return realpathSync(absolute)
  } catch {
    return parent === absolute ? absolute : path.join(resolvedPath(parent), path.basename(absolute))
  }
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined
}

function withoutCodex(text: string): Record<string, unknown> | undefined {
  let record: Record<string, unknown> | undefined

  try {
    record = asRecord(JSON.parse(text))
  } catch {
    return undefined
  }

  if (!record) {
    return undefined
  }

  const providers = asRecord(record.providers)
  const pool = asRecord(record.credential_pool)
  let cleared = false

  for (const holder of [providers, pool]) {
    if (holder && CODEX_PROVIDER in holder) {
      delete holder[CODEX_PROVIDER]
      cleared = true
    }
  }

  if ((providers || pool) && record.active_provider === CODEX_PROVIDER) {
    record.active_provider = null
    cleared = true
  }

  return cleared ? record : undefined
}

/**
 * Multi-account Codex migration (0.18.3+): on a Mac that has held two or more Atum accounts,
 * delete legacy Atum-owned shared `codex_auth.json` stores (never `~/.codex` or `~/.hermes/shared`)
 * and clear `openai-codex` from each agent profile's `auth.json`. Never throws.
 */
export function migrateMatrixCodexAccounts(
  config: Pick<MatrixHermesRuntimeConfig, 'profiles' | 'bundled'>,
  input: {
    userData: string
    accountKey?: string
    env?: NodeJS.ProcessEnv
    homeDir?: string
    platform?: NodeJS.Platform
  }
): 'migrated' | 'already' | 'pending' | 'single' {
  const marker = path.join(input.userData, MATRIX_CODEX_MIGRATION_MARKER)

  try {
    if (existsSync(marker)) {
      return 'already'
    }

    if (matrixCodexStoreMode(input.userData, input.accountKey) === 'shared') {
      return 'single'
    }

    const env = input.env ?? process.env
    const homeDir = input.homeDir ?? os.homedir()
    const codexCli = resolvedPath(path.join(homeDir, '.codex'))
    const atumHermes = resolvedPath(path.dirname(config.profiles))
    let failed = false

    const homes = existsSync(config.profiles)
      ? readdirSync(config.profiles, { withFileTypes: true })
          .filter(entry => entry.isDirectory() && AGENT_HOME.test(entry.name))
          .map(entry => path.join(config.profiles, entry.name))
      : []

    const stores = new Set(homes.flatMap(home => matrixLegacyCodexStore(config, home, env, homeDir, input.platform) ?? []))

    for (const store of stores) {
      const resolved = resolvedPath(store)

      if (!path.relative(codexCli, resolved).startsWith('..') || path.relative(atumHermes, resolved).startsWith('..')) {
        continue
      }

      try {
        rmSync(store, { force: true })
      } catch {
        failed = true
      }
    }

    for (const home of homes) {
      const file = path.join(home, 'auth.json')

      try {
        if (!existsSync(file)) {
          continue
        }

        const cleared = withoutCodex(readFileSync(file, 'utf8'))

        if (cleared) {
          writeFileDurably(file, `${JSON.stringify(cleared, null, 2)}\n`, { mode: 0o600 })
        }
      } catch {
        failed = true
      }
    }

    if (failed) {
      console.warn('[Matrix] matrix_codex_migration_pending')

      return 'pending'
    }

    writeFileDurably(marker, `${JSON.stringify({ completedAt: new Date().toISOString() })}\n`, { mode: 0o600 })

    return 'migrated'
  } catch {
    console.warn('[Matrix] matrix_codex_migration_pending')

    return 'pending'
  }
}

async function pathExistsAsync(value: string): Promise<boolean> {
  try {
    await access(value)

    return true
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') { throw error }

    return false
  }
}

async function resolvedPathAsync(value: string): Promise<string> {
  const absolute = path.resolve(value)
  const parent = path.dirname(absolute)

  try {
    return await realpath(absolute)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') { throw error }

    return parent === absolute ? absolute : path.join(await resolvedPathAsync(parent), path.basename(absolute))
  }
}

async function matrixLegacyCodexStoreAsync(
  config: Pick<MatrixHermesRuntimeConfig, 'bundled'>,
  home: string,
  env: NodeJS.ProcessEnv,
  homeDir: string,
  platform: NodeJS.Platform = process.platform
): Promise<string | undefined> {
  const named = env.HERMES_CODEX_SHARED_AUTH_DIR?.trim() || config.bundled?.sharedAuthDir || env.HERMES_SHARED_AUTH_DIR?.trim()

  if (named) {
    const folder =
      named === '~' || named.startsWith(`~${path.sep}`) || named.startsWith('~/')
        ? path.join(homeDir, named.slice(1))
        : named

    return path.isAbsolute(folder) ? path.join(folder, CODEX_STORE) : undefined
  }

  const native =
    platform === 'win32'
      ? path.join(env.LOCALAPPDATA?.trim() || path.join(homeDir, 'AppData', 'Local'), 'hermes')
      : path.join(homeDir, '.hermes')

  const [resolvedNative, resolvedHome] = await Promise.all([resolvedPathAsync(native), resolvedPathAsync(home)])
  const inside = path.relative(resolvedNative, resolvedHome)

  const root =
    !inside.startsWith('..') && !path.isAbsolute(inside)
      ? native
      : path.basename(path.dirname(home)) === 'profiles'
        ? path.dirname(path.dirname(home))
        : home

  return path.join(root, 'shared', CODEX_STORE)
}

/**
 * Non-blocking async multi-account Codex migration (0.18.3+): started on cold boot and awaited
 * at the Hermes launch gate so cold UI paint never stalls on synchronous FS scans. Never throws.
 */
export async function migrateMatrixCodexAccountsAsync(
  config: Pick<MatrixHermesRuntimeConfig, 'profiles' | 'bundled'>,
  input: {
    userData: string
    accountKey?: string
    env?: NodeJS.ProcessEnv
    homeDir?: string
    platform?: NodeJS.Platform
  }
): Promise<'migrated' | 'already' | 'pending' | 'single'> {
  const marker = path.join(input.userData, MATRIX_CODEX_MIGRATION_MARKER)

  try {
    if (await pathExistsAsync(marker)) {
      return 'already'
    }

    if ((await matrixCodexStoreModeAsync(input.userData, input.accountKey)) === 'shared') {
      return 'single'
    }

    const env = input.env ?? process.env
    const homeDir = input.homeDir ?? os.homedir()
    const [codexCli, accountStores, atumHermes] = await Promise.all([
      resolvedPathAsync(path.join(homeDir, '.codex')),
      resolvedPathAsync(path.join(config.profiles, 'accounts')),
      resolvedPathAsync(path.dirname(config.profiles))
    ])
    let failed = false

    let homes: string[] = []

    try {
      const entries = await readdir(config.profiles, { withFileTypes: true })
      homes = entries
        .filter(entry => entry.isDirectory() && AGENT_HOME.test(entry.name))
        .map(entry => path.join(config.profiles, entry.name))
    } catch (error) {
      if ((error as NodeJS.ErrnoException)?.code !== 'ENOENT') {
        throw error
      }
    }

    const legacyStores = await Promise.all(
      homes.map(home => matrixLegacyCodexStoreAsync(config, home, env, homeDir, input.platform))
    )
    const stores = new Set(legacyStores.filter((store): store is string => Boolean(store)))

    for (const store of stores) {
      const resolved = await resolvedPathAsync(store)

      // A named legacy path can also alias the current per-account store.
      const within = (root: string) => {
        const relative = path.relative(root, resolved)

        return !path.isAbsolute(relative) && relative !== '..' && !relative.startsWith(`..${path.sep}`)
      }

      if (!within(atumHermes) || within(codexCli) || within(accountStores)) {
        continue
      }

      try {
        await rm(store, { force: true })
      } catch {
        failed = true
      }
    }

    for (const home of homes) {
      const file = path.join(home, 'auth.json')

      try {
        if (!(await pathExistsAsync(file))) {
          continue
        }

        const cleared = withoutCodex(await readFile(file, 'utf8'))

        if (cleared) {
          await writeFileDurablyAsync(file, `${JSON.stringify(cleared, null, 2)}\n`, { mode: 0o600 })
        }
      } catch {
        failed = true
      }
    }

    if (failed) {
      console.warn('[Matrix] matrix_codex_migration_pending')

      return 'pending'
    }

    await writeFileDurablyAsync(marker, `${JSON.stringify({ completedAt: new Date().toISOString() })}\n`, { mode: 0o600 })

    return 'migrated'
  } catch {
    console.warn('[Matrix] matrix_codex_migration_pending')

    return 'pending'
  }
}

/** Start ahead of paint. Both launch paths use Hermes's abortable beforeOpen hook.
 * Sign-out may still clear credentials after a failed pass, but never race its writes. */
export function startMatrixCodexMigration(
  runtime: MatrixHermesRuntimeConfig,
  input: Parameters<typeof migrateMatrixCodexAccountsAsync>[1]
) {
  const workspaceReady = runtime.beforeOpen
  const run = () => migrateMatrixCodexAccountsAsync(runtime, input)
  let attempt: ReturnType<typeof run> | undefined = run()
  let cleanup = Promise.resolve()

  runtime.beforeOpen = async () => {
    await workspaceReady?.()
    const current = (attempt ??= cleanup.then(run))

    if ((await current) === 'pending') {
      if (attempt === current) { attempt = undefined }
      throw new Error('matrix_codex_migration_pending')
    }
  }

  return (clear: () => Promise<void>) => {
    const result = Promise.resolve(attempt).then(clear)
    // Different homes can clear concurrently; a retry must wait for all of them.
    cleanup = Promise.all([cleanup, result.catch(() => {})]).then(() => {})

    return result
  }
}
