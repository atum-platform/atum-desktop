import { constants, createWriteStream } from 'node:fs'
import { lstat, mkdtemp, open, readdir, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { pipeline } from 'node:stream/promises'

export interface CopiedSqliteDatabase {
  database: DatabaseSync
  close(): Promise<void>
}

export interface CopySqliteOptions {
  prefix: string
  filename: string
  tmpDir?: () => string
}

const SIDECAR_SUFFIXES = ['-wal', '-shm', '-journal'] as const

// Never follow a source link or wait on a pipe. Only a missing sidecar is optional.
async function copyRegularFile(source: string, destination: string, optional = false): Promise<void> {
  let file
  try {
    file = await open(source, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  } catch (error) {
    if (optional && (error as NodeJS.ErrnoException).code === 'ENOENT') { return }
    throw error
  }

  try {
    if (!(await file.stat()).isFile()) { throw new Error('invalid_sqlite_source') }
    await pipeline(file.createReadStream(), createWriteStream(destination, { flags: 'wx', mode: 0o600 }))
  } finally {
    await file.close()
  }
}

/** SQLite opens its own sidecars when reading a live database in place. */
export async function assertPlainSqliteFiles(databasePath: string): Promise<void> {
  for (const suffix of ['', ...SIDECAR_SUFFIXES]) {
    try {
      if (!(await lstat(databasePath + suffix)).isFile()) { throw new Error('invalid_sqlite_source') }
    } catch (error) {
      if (!suffix || (error as NodeJS.ErrnoException).code !== 'ENOENT') { throw error }
    }
  }
}

/**
 * Copies a live SQLite database and its WAL/SHM/journal sidecars into a private temporary
 * directory using non-blocking `fs/promises` I/O so large databases (50–300 MB) never stall
 * the Electron main process event loop.
 */
export async function openCopiedSqliteDatabase(
  databasePath: string,
  options: CopySqliteOptions
): Promise<CopiedSqliteDatabase> {
  const directory = await mkdtemp(path.join((options.tmpDir ?? os.tmpdir)(), options.prefix))
  const copy = path.join(directory, options.filename)
  const clean = () => rm(directory, { recursive: true, force: true, maxRetries: 3 })

  try {
    await copyRegularFile(databasePath, copy)

    for (const suffix of SIDECAR_SUFFIXES) {
      await copyRegularFile(databasePath + suffix, copy + suffix, true)
    }

    // Opened read-write on the private copy so SQLite can recover a hot journal without touching the source.
    const database = new DatabaseSync(copy)

    return {
      database,
      close: async () => {
        try {
          database.close()
        } finally {
          await clean()
        }
      }
    }
  } catch (error) {
    await clean()
    throw error
  }
}

/** Removes abandoned private SQLite temp directories older than `maxAgeMs` without blocking main. */
export async function sweepStaleSqliteCopies(
  directory: string,
  prefix: string,
  maxAgeMs: number,
  now: () => number = Date.now
): Promise<void> {
  let entries

  try {
    entries = await readdir(directory, { withFileTypes: true })
  } catch {
    return
  }

  for (const entry of entries) {
    if (!entry.isDirectory() || !entry.name.startsWith(prefix)) {
      continue
    }

    const candidate = path.join(directory, entry.name)

    try {
      const metadata = await lstat(candidate)

      if (!metadata.isSymbolicLink() && now() - metadata.mtimeMs > maxAgeMs) {
        await rm(candidate, { recursive: true, force: true })
      }
    } catch {
      // A raced or unreadable temp entry is not a reason to stop the service.
    }
  }
}
