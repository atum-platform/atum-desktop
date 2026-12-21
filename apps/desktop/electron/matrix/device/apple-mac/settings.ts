/**
 * Per-owner persisted per-source toggle store for native macOS Apple PIM (`atum.apple-mac/1`).
 *
 * All 5 sources (`calendar`, `reminders`, `contacts`, `notes`, `mail`) default strictly to OFF (`false`).
 * Persisted atomically with 0600 permissions.
 */
import { createHash } from 'node:crypto'
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { APPLE_MAC_SOURCES, type AppleMacSource } from './contract'

export type AppleMacEnabledSources = Readonly<Record<AppleMacSource, boolean>>

export const DEFAULT_APPLE_MAC_ENABLED: AppleMacEnabledSources = {
  calendar: false,
  reminders: false,
  contacts: false,
  notes: false,
  mail: false
} as const

interface PersistedSettingsFile {
  readonly v: 1
  readonly owner_id: string
  readonly enabled: Record<AppleMacSource, boolean>
}

export interface AppleMacSettingsStoreOptions {
  readonly directory: string
  readonly ownerId: string
}

function ownerFileSlug(ownerId: string): string {
  return createHash('sha256').update(ownerId, 'utf8').digest('hex').slice(0, 24)
}

export class AppleMacSettingsStore {
  private readonly filePath: string
  private state: Record<AppleMacSource, boolean> = { ...DEFAULT_APPLE_MAC_ENABLED }
  private loaded = false
  private readonly listeners = new Set<(enabled: AppleMacEnabledSources) => void>()

  constructor(private readonly options: AppleMacSettingsStoreOptions) {
    this.filePath = path.join(options.directory, `apple-mac-settings-${ownerFileSlug(options.ownerId)}.json`)
  }

  path(): string {
    return this.filePath
  }

  private ensureLoaded(): void {
    if (this.loaded) {
      return
    }

    this.loaded = true

    if (!existsSync(this.filePath)) {
      return
    }

    try {
      const parsed = JSON.parse(readFileSync(this.filePath, 'utf8')) as Partial<PersistedSettingsFile>

      if (parsed?.v !== 1 || parsed.owner_id !== this.options.ownerId || !parsed.enabled || typeof parsed.enabled !== 'object') {
        return
      }

      const next: Record<AppleMacSource, boolean> = { ...DEFAULT_APPLE_MAC_ENABLED }

      for (const source of APPLE_MAC_SOURCES) {
        next[source] = parsed.enabled[source] === true
      }

      this.state = next
    } catch {
      this.state = { ...DEFAULT_APPLE_MAC_ENABLED }
    }
  }

  private persist(): void {
    mkdirSync(this.options.directory, { recursive: true, mode: 0o700 })

    try {
      chmodSync(this.options.directory, 0o700)
    } catch {
      // Best effort.
    }

    const payload: PersistedSettingsFile = {
      v: 1,
      owner_id: this.options.ownerId,
      enabled: { ...this.state }
    }

    const tmpPath = `${this.filePath}.tmp-${process.pid}-${Math.random().toString(16).slice(2)}`
    writeFileSync(tmpPath, JSON.stringify(payload), { encoding: 'utf8', mode: 0o600, flag: 'wx', flush: true })

    try {
      chmodSync(tmpPath, 0o600)
    } catch {
      // Best effort.
    }

    renameSync(tmpPath, this.filePath)

    try {
      chmodSync(this.filePath, 0o600)
    } catch {
      // Best effort.
    }
  }

  snapshot(): AppleMacEnabledSources {
    this.ensureLoaded()

    return { ...this.state }
  }

  isEnabled(source: AppleMacSource): boolean {
    this.ensureLoaded()

    return this.state[source] === true
  }

  setEnabled(source: AppleMacSource, enabled: boolean): AppleMacEnabledSources {
    this.ensureLoaded()
    const normalized = enabled === true

    if (this.state[source] !== normalized) {
      this.state = { ...this.state, [source]: normalized }
      try {
        this.persist()
      } catch (error) {
        this.state = { ...this.state, [source]: false }
        throw error
      }
      const snap = this.snapshot()

      for (const listener of [...this.listeners]) {
        try {
          listener(snap)
        } catch {
          // Listener errors never corrupt store state.
        }
      }

      return snap
    }

    return this.snapshot()
  }

  subscribe(listener: (enabled: AppleMacEnabledSources) => void): () => void {
    this.listeners.add(listener)

    return () => {
      this.listeners.delete(listener)
    }
  }
}
