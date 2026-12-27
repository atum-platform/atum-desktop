import { createHash } from 'node:crypto'

import { z } from 'zod'

export interface MatrixConfig {
  issuer: string
  server: string
  nativeClientId: string
  /** First-party combined OAuth client (`mac_combined`, RFC 8252 portless loopback) carrying
   * Matrix + `urn:atum:account` in a single grant. Does not change `matrixConfigurationKey` so
   * installed Macs keep their profile and legacy grants across upgrade. */
  combinedClientId?: string
  callbackPort: number
  domain?: { nativeClientId: string; resource: string; callbackPort?: number }
  /** Default-off candidate gate; never enabled by a catalog response. */
  appWorkspace?: boolean
  /** Disabled rollout gate for the Company Workspace foundation. */
  companyWorkspace?: boolean
  /** Disabled independently until company-owned Drive transport and client acceptance pass. */
  companyDriveFiles?: boolean
  /** T3b1 source enrollment only; no reader or generated brief. */
  companyProjectSources?: boolean
  /** T3b2 receipt-derived hosted reader coverage; no evidence or brief surface. */
  companyProjectReader?: boolean
  /** Company funding controls are a separate, disabled rollout gate. */
  companyFunding?: boolean
  /** Atum's model through the gateway, reached by Hermes via a fixed loopback proxy. */
  managedModel?: { gateway: string; port: number }
  /** Which path the assistant composer takes: `local` talks to this Mac's Hermes directly
   * (plan 2026-09-26-reliable-local-first-chat); `server` keeps the per-message room path.
   * Read by main only; absent means `local`, the candidate default. */
  assistantPath?: 'local' | 'server'
  /** A named agent's typed messages on a Mac that holds a guest copy go to the Mac that
   * answers it (its home device). Absent means on; `false` keeps every turn on this Mac. */
  agentHandoff?: boolean
  /** Phase A: at most two synthetic homes; empty/absent keeps the fresh-home demo route. */
  cloudMigrationTestAgents?: string[]
  /** Google full power for the default assistant on this Mac (public-launch decision 2026-10-25):
   * on unless this is exactly `false`, so a config that never names it runs with full power. On,
   * main-google.ts grants the local Google broker without latching or fencing the assistant; its
   * own model, web, browser, MCP and memory sync remain available, and an existing sticky latch
   * stays in the encrypted store but restricts nothing. Only an explicit `false` brings the
   * protected design back. The parser carries only `false`; read it with `matrixGoogleFullPower`. */
  googleFullPower?: boolean
}

/** Whether the default assistant runs with Google full power (see `MatrixConfig.googleFullPower`). */
export function matrixGoogleFullPower(config: Pick<MatrixConfig, 'googleFullPower'>): boolean {
  return config.googleFullPower !== false
}

const clientIdSchema = z.string().regex(/^[\w.-]{1,200}$/)
const portSchema = (fallback: number) => z.number().int().min(1024).max(65535).nullish().transform(port => port ?? fallback)
const uuidSchema = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/)

const endpointSchema = z.string().transform((raw, ctx) => {
  try {
    const url = new URL(raw)
    const local = url.hostname === '127.0.0.1' || url.hostname === 'localhost'

    if (
      (url.protocol !== 'https:' && !(local && url.protocol === 'http:')) ||
      url.username ||
      url.password ||
      url.search ||
      url.hash
    ) {
      ctx.addIssue({ code: 'custom', message: 'invalid_endpoint' })

      return z.NEVER
    }

    return url.href
  } catch {
    ctx.addIssue({ code: 'custom', message: 'invalid_endpoint' })

    return z.NEVER
  }
})

const matrixConfigSchema = z
  .object({
    issuer: endpointSchema,
    server: endpointSchema,
    nativeClientId: clientIdSchema,
    combinedClientId: clientIdSchema.optional(),
    callbackPort: portSchema(21881),
    domain: z
      .object({
        nativeClientId: clientIdSchema,
        resource: endpointSchema,
        callbackPort: portSchema(21884)
      })
      .optional(),
    managedModel: z
      .object({
        gateway: endpointSchema,
        port: portSchema(21890)
      })
      .optional(),
    appWorkspace: z.boolean().optional(),
    companyWorkspace: z.boolean().optional(),
    companyDriveFiles: z.boolean().optional(),
    companyProjectSources: z.boolean().optional(),
    companyProjectReader: z.boolean().optional(),
    companyFunding: z.boolean().optional(),
    assistantPath: z.enum(['local', 'server']).optional(),
    agentHandoff: z.boolean().optional(),
    googleFullPower: z.boolean().optional(),
    cloudMigrationTestAgents: z
      .array(uuidSchema)
      .max(2)
      .refine(ids => new Set(ids).size === ids.length)
      .optional()
  })
  .superRefine((data, ctx) => {
    if (data.domain && data.domain.nativeClientId === data.nativeClientId) {
      ctx.addIssue({ code: 'custom', message: 'duplicate_domain_client_id' })
    }

    if (data.combinedClientId !== undefined) {
      if (
        !data.domain ||
        data.combinedClientId === data.nativeClientId ||
        data.combinedClientId === data.domain.nativeClientId
      ) {
        ctx.addIssue({ code: 'custom', message: 'invalid_combined_client_id' })
      }
    }

    if (data.managedModel !== undefined && !data.domain) {
      ctx.addIssue({ code: 'custom', message: 'managed_model_requires_domain' })
    }
  })

export function parseMatrixConfig(value: unknown): MatrixConfig {
  const parsed = matrixConfigSchema.safeParse(value)

  if (!parsed.success) {
    throw new Error('matrix_configuration_invalid')
  }

  const input = parsed.data
  const domain = input.domain
    ? {
        nativeClientId: input.domain.nativeClientId,
        resource: input.domain.resource.replace(/\/$/, ''),
        callbackPort: input.domain.callbackPort
      }
    : undefined

  const managedModel = input.managedModel
    ? { gateway: input.managedModel.gateway.replace(/\/$/, ''), port: input.managedModel.port }
    : undefined

  return {
    issuer: input.issuer,
    server: input.server.replace(/\/$/, ''),
    nativeClientId: input.nativeClientId,
    ...(input.combinedClientId ? { combinedClientId: input.combinedClientId } : {}),
    callbackPort: input.callbackPort,
    ...(input.cloudMigrationTestAgents?.length && domain
      ? { cloudMigrationTestAgents: [...input.cloudMigrationTestAgents] }
      : {}),
    // Full power is the default; only an explicit `false` is carried, so the parsed shape of every
    // existing configuration is unchanged.
    ...(input.googleFullPower === false ? { googleFullPower: false } : {}),
    ...(input.appWorkspace === true && domain ? { appWorkspace: true } : {}),
    ...(input.companyWorkspace === true && domain ? { companyWorkspace: true } : {}),
    ...(input.companyWorkspace === true && input.companyDriveFiles === true && domain ? { companyDriveFiles: true } : {}),
    ...(input.companyWorkspace === true && input.companyProjectSources === true && domain
      ? { companyProjectSources: true }
      : {}),
    ...(input.companyWorkspace === true &&
    input.companyProjectSources === true &&
    input.companyProjectReader === true &&
    domain
      ? { companyProjectReader: true }
      : {}),
    ...(input.companyWorkspace === true && input.companyFunding === true && domain ? { companyFunding: true } : {}),
    ...(domain ? { domain } : {}),
    ...(managedModel ? { managedModel } : {}),
    assistantPath: input.assistantPath ?? 'local',
    // Preserve user-visible identity, state and recovery behavior across connection changes.
    // sync, not to live on one home Mac; routing typed turns to another Mac stays off unless
    // a build turns it on explicitly.
    ...(input.agentHandoff === true ? { agentHandoff: true } : {})
  }
}

/** A profile/device store cannot be retargeted by changing public configuration. */
export function matrixConfigurationKey(config: MatrixConfig): string {
  return createHash('sha256')
    .update(
      JSON.stringify([
        config.issuer,
        config.server,
        config.nativeClientId,
        ...(config.domain ? [config.domain.nativeClientId, config.domain.resource] : [])
      ])
    )
    .digest('hex')
}
