import { readFileSync, statSync } from 'node:fs'

import { z } from 'zod'

import { strictWireObject } from '../shared/strict-wire-object'

const MAX_DESKTOP_SERVICES_CONFIG_BYTES = 32 * 1024

export interface AtumObservabilityConfig {
  posthogKey: string
  posthogHost: string
  sentryDsn: string
  environment: 'production' | 'test'
}

export interface DesktopServicesConfig {
  observability: AtumObservabilityConfig | null
  updateFeedUrl: string | null
}

function invalid(errorCode: string): never {
  throw new Error(errorCode)
}

const ObservabilityConfigSchema = strictWireObject({
  posthogKey: z.string().regex(/^phc_[a-zA-Z0-9_-]{8,200}$/),
  posthogHost: z.string().transform((value, ctx) => {
    try {
      const host = new URL(value)

      if (
        host.protocol === 'https:' &&
        !host.username &&
        !host.password &&
        !host.search &&
        !host.hash &&
        (host.hostname === 'us.i.posthog.com' || host.hostname === 'eu.i.posthog.com')
      ) {
        return host.origin
      }
    } catch {
      // Handled below.
    }

    ctx.addIssue({ code: 'custom', message: 'invalid_host' })

    return z.NEVER
  }),
  sentryDsn: z.string().transform((value, ctx) => {
    try {
      const dsn = new URL(value)

      if (
        dsn.protocol === 'https:' &&
        dsn.hostname.endsWith('.sentry.io') &&
        dsn.username &&
        !dsn.password &&
        !dsn.search &&
        !dsn.hash &&
        /^\/\d+$/.test(dsn.pathname)
      ) {
        return dsn.href
      }
    } catch {
      // Handled below.
    }

    ctx.addIssue({ code: 'custom', message: 'invalid_dsn' })

    return z.NEVER
  }),
  environment: z.enum(['production', 'test'])
})

const HttpsUpdateFeedUrlSchema = z.string().trim().min(1).refine(value => {
  try {
    const feed = new URL(value)

    return feed.protocol === 'https:' && !feed.username && !feed.password
  } catch {
    return false
  }
})

/** Validates the public, HTTPS-only updater feed without changing its URL. */
export function parseHttpsUpdateFeedUrl(
  input: unknown,
  errorCode = 'atum_desktop_services_config_update_feed_invalid'
): string {
  const parsed = HttpsUpdateFeedUrlSchema.safeParse(input)

  return parsed.success ? parsed.data : invalid(errorCode)
}

/**
 * Only public ingestion configuration belongs in a distributed application.
 * In particular, PostHog capture keys and public Sentry DSNs are accepted;
 * project credentials, secret keys, and alternate ingestion hosts are not.
 */
export function parseObservabilityConfig(
  input: unknown,
  errorCode = 'atum_desktop_services_config_observability_invalid'
): AtumObservabilityConfig | null {
  if (input == null) {
    return null
  }

  const parsed = ObservabilityConfigSchema.safeParse(input)

  return parsed.success ? (parsed.data as AtumObservabilityConfig) : invalid(errorCode)
}

/**
 * Reads the reporting/update-only config bundled in Matrix Resources. A missing
 * file is the intentional disabled state for source and development builds.
 * A present file is authoritative and must pass the complete schema.
 */
export function readDesktopServicesConfig(packagedPath: string): DesktopServicesConfig {
  try {
    const stat = statSync(packagedPath)

    if (
      !stat.isFile() ||
      stat.size <= 0 ||
      stat.size > MAX_DESKTOP_SERVICES_CONFIG_BYTES ||
      (stat.mode & 0o022) !== 0
    ) {
      return invalid('atum_desktop_services_config_file_invalid')
    }

    const parsed = JSON.parse(readFileSync(packagedPath, 'utf8')) as unknown

    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return invalid('atum_desktop_services_config_invalid')
    }

    const record = parsed as Record<string, unknown>
    const allowed = new Set(['schemaVersion', 'observability', 'updateFeedUrl'])

    if (Object.keys(record).some(key => !allowed.has(key))) {
      return invalid('atum_desktop_services_config_contains_unknown_field')
    }

    if (record.schemaVersion !== 1) {
      return invalid('atum_desktop_services_config_schema_unsupported')
    }

    return {
      observability: parseObservabilityConfig(record.observability ?? null),
      updateFeedUrl: 'updateFeedUrl' in record ? parseHttpsUpdateFeedUrl(record.updateFeedUrl) : null
    }
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') {
      return { observability: null, updateFeedUrl: null }
    }

    throw error
  }
}

export { MAX_DESKTOP_SERVICES_CONFIG_BYTES }
