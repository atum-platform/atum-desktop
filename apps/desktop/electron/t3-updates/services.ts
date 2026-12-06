import type path from 'node:path'

import * as Context from 'effect/Context'
import type * as Duration from 'effect/Duration'
import * as Effect from 'effect/Effect'
import type * as Option from 'effect/Option'

import type { DesktopRuntimeInfo, DesktopUpdateChannel, DesktopUpdateState } from '../../vendor/t3-updates/packages/contracts/src/desktopUpdates'

interface Settings {
  updateChannel: DesktopUpdateChannel
}

export namespace DesktopConfig {
  export class DesktopConfig extends Context.Service<DesktopConfig, {
    appImagePath: Option.Option<string>
    disableAutoUpdate: boolean
    mockUpdates: boolean
    mockUpdateServerPort: number
  }>()('Atum/UpdateConfig') {}
}

export namespace DesktopEnvironment {
  export class DesktopEnvironment extends Context.Service<DesktopEnvironment, {
    appVersion: string
    appUpdateYmlPath: string
    baseDir: string
    defaultDesktopSettings: Settings
    isDevelopment: boolean
    isPackaged: boolean
    path: Pick<typeof path, 'join'>
    platform: NodeJS.Platform
    resourcesPath: string
    runtimeInfo: DesktopRuntimeInfo
    releaseChannelOf(version: string): DesktopUpdateChannel
  }>()('Atum/UpdateEnvironment') {}
}

export namespace DesktopBackendPool {
  export interface DesktopBackendInstance {
    readonly id: string
    snapshot: Effect.Effect<{ desiredRunning: boolean }>
    start: Effect.Effect<void>
    stop(options: { timeout: Duration.Duration }): Effect.Effect<void>
  }

  export class DesktopBackendPool extends Context.Service<DesktopBackendPool, {
    list: Effect.Effect<ReadonlyArray<DesktopBackendInstance>>
    admit(expectedVersion: string): Effect.Effect<string | null>
  }>()('Atum/UpdateBackendPool') {}
}

export interface BackendStartupFailure { message: string }

export const DesktopBackendManager = { BACKEND_QUIT_STOP_TIMEOUT: '30 seconds' as const }

export namespace DesktopAppSettings {
  export class DesktopSettingsWriteError extends Error {}

  export class DesktopAppSettings extends Context.Service<DesktopAppSettings, {
    get: Effect.Effect<Settings>
    setUpdateChannel(channel: DesktopUpdateChannel): Effect.Effect<void, DesktopSettingsWriteError>
  }>()('Atum/UpdateSettings') {}
}

export namespace DesktopSshEnvironment {
  export class DesktopSshEnvironment extends Context.Service<DesktopSshEnvironment, {
    closeAllTunnels: Effect.Effect<void>
  }>()('Atum/UpdateTunnels') {}
}

export namespace ElectronWindow {
  export class ElectronWindow extends Context.Service<ElectronWindow, {
    sendAll(channel: string, state: DesktopUpdateState): Effect.Effect<void>
  }>()('Atum/UpdateWindow') {}
}

export const IpcChannels = { UPDATE_STATE_CHANNEL: 'atum:update:state' }

export type ObservabilityLogSink = (line: string) => void

const logSinks = new Set<ObservabilityLogSink>()

/** Wire DesktopObservability loggers (instantiated at vendor module load) to the active updater log sink. */
export function registerDesktopObservabilityLogSink(sink: ObservabilityLogSink): () => void {
  logSinks.add(sink)

  return () => {logSinks.delete(sink)}
}

const SENSITIVE_FIELD_KEY = /token|secret|password|passwd|auth|cookie|credential|api[_-]?key|private[_-]?key|session/iu

function sanitizeLogValue(value: unknown): string {
  let raw: string

  if (typeof value === 'string') {
    raw = value
  } else if (typeof value === 'number' || typeof value === 'boolean') {
    raw = String(value)
  } else if (value instanceof Error) {
    raw = value.message
  } else {
    try {
      raw = JSON.stringify(value, (nestedKey, nestedValue) =>
        nestedKey && SENSITIVE_FIELD_KEY.test(nestedKey) ? '[redacted]' : nestedValue
      ) ?? String(value)
    } catch {
      raw = String(value)
    }
  }

  return raw
    .replace(/[\r\n]+/gu, ' ')
    .replace(/\b(?:https?|file):\/\/[^\s"'<>]+/giu, '[redacted URL]')
    .replace(/\b(?:Bearer|Basic)\s+[^\s,;]+/giu, '[redacted credential]')
    .replace(
      /\b[\w-]*(?:token|password|passwd|secret|credential|api[_-]?key|private[_-]?key)[\w-]*["']?\s*[:=]\s*(?:"[^"]*"|'[^']*'|[^\s,;]+)/giu,
      '[redacted credential]'
    )
    .slice(0, 512)
}

export function formatObservabilityLine(
  component: string,
  level: 'info' | 'warn' | 'error',
  message: string,
  fields?: object
): string {
  const pairs = fields
    ? Object.entries(fields)
      .filter(([, value]) => value !== undefined && value !== null)
      .map(([key, value]) => `${key}=${SENSITIVE_FIELD_KEY.test(key) ? '[redacted]' : sanitizeLogValue(value)}`)
    : []
  const suffix = pairs.length ? ` ${pairs.join(' ')}` : ''
  const prefix = level === 'info' ? `[${component}]` : `[${component}] [${level}]`

  return `${prefix} ${sanitizeLogValue(message)}${suffix}`
}

export const DesktopObservability = {
  makeComponentLogger(component: string) {
    const emit = (level: 'info' | 'warn' | 'error') => (message: string, fields?: object) =>
      Effect.sync(() => {
        const line = formatObservabilityLine(component, level, message, fields)

        if (logSinks.size > 0) {
          for (const sink of logSinks) {
            try {sink(line)} catch { /* Logging must never interrupt updater effects. */ }
          }
        } else if (level === 'error') {
          console.error(line)
        } else if (level === 'warn') {
          console.warn(line)
        } else {
          console.info(line)
        }
      })

    return { logInfo: emit('info'), logWarning: emit('warn'), logError: emit('error') }
  }
}
