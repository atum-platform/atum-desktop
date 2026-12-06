import { z } from 'zod'

import { WORK_RELAY_EFFORTS, WORK_RELAY_PLANS, type WorkPlanModel } from '../../../shared/matrix-work-relay'
import { ACCOUNT_PLAN_PROVIDERS, type AccountPlanProvider } from '../plan-providers'

const uuid = z.uuid()
const safe = z.number().int().nonnegative()
const positive = safe.positive()
const routeEpoch = z.number().int().min(1).max(999_999_999)
const rttMs = z.number().int().min(0).max(600_000)
const modelId = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._/-]{0,199}$/u)

export const WORK_LIVENESS_STATES = ['online', 'degraded', 'sleeping', 'offline'] as const
export type WorkLivenessState = (typeof WORK_LIVENESS_STATES)[number]
export const WorkLivenessStateSchema = z.enum(WORK_LIVENESS_STATES)

export const WORK_LIVENESS_SOURCES = ['heartbeat', 'legacy_fact'] as const
export type WorkLivenessSource = (typeof WORK_LIVENESS_SOURCES)[number]
export const WorkLivenessSourceSchema = z.enum(WORK_LIVENESS_SOURCES)

export const WORK_ACCOUNT_SNAPSHOT_PROFILE = 'atum.work-account-snapshot/1' as const
export const AGENT_MODEL_BOOTSTRAP_PROFILE = 'atum.agent-model-bootstrap/1' as const

export const WorkHeartbeatRequestSchema = z
  .object({
    deviceServiceId: uuid,
    accountId: uuid,
    routeEpoch,
    tunnelState: WorkLivenessStateSchema,
    avgRttMs: rttMs.optional()
  })
  .strict()
export type WorkHeartbeatRequest = z.infer<typeof WorkHeartbeatRequestSchema>

export const WorkHeartbeatReplySchema = z
  .object({
    deviceServiceId: uuid,
    routeEpoch,
    tunnelState: WorkLivenessStateSchema,
    liveness: WorkLivenessStateSchema,
    livenessSource: z.literal('heartbeat'),
    lastHeartbeatAt: safe,
    recordedAt: safe,
    avgRttMs: rttMs.optional()
  })
  .strict()
export type WorkHeartbeatReply = z.infer<typeof WorkHeartbeatReplySchema>

export const WorkRelaySelectionSchema = z.object({
  provider: z.literal('atum-work'), plan: z.enum(WORK_RELAY_PLANS),
  model: z.string().min(1).max(200),
  // Read when the platform keeps a thinking level with the plan selection; absent is the model's default.
  effort: z.enum(WORK_RELAY_EFFORTS).optional(),
  deviceServiceId: uuid.optional(),
  revision: positive
}).strict()

export const WorkSubscriptionReportReplySchema = z
  .object({
    deviceServiceId: uuid,
    provider: z.enum(ACCOUNT_PLAN_PROVIDERS),
    state: z.enum(['connected', 'disconnected']),
    observedAt: safe,
    recordedAt: safe
  })
  .strict()

/** 4b-2, `work.consent.record`: the account's one consent for a plan, as `work_consent_set` / `_revoke` answer it. Default off. */
export const WorkConsentRecordSchema = z
  .object({
    provider: z.enum(WORK_RELAY_PLANS),
    state: z.enum(['on', 'off']),
    agents: z.union([z.literal('all'), z.array(uuid).max(256)]).nonoptional(),
    devices: z.array(uuid).max(32),
    alsoWhenScheduled: z.boolean(),
    revision: safe,
    grantedAt: safe.optional(),
    revokedAt: safe.optional()
  })
  .strict()
export type WorkConsentRecord = z.infer<typeof WorkConsentRecordSchema>

/** Account-level once-and-done Work consent (`work_account_consent_read` / `_set` / `_revoke`). */
export const WorkAccountConsentRecordSchema = z
  .object({
    state: z.enum(['on', 'off']),
    alsoWhenScheduled: z.boolean(),
    revision: safe,
    grantedAt: safe.optional(),
    revokedAt: safe.optional(),
    pausedPlans: z
      .array(z.enum(WORK_RELAY_PLANS))
      .max(WORK_RELAY_PLANS.length)
      .refine(plans => new Set(plans).size === plans.length)
  })
  .strict()
  .refine(data =>
    data.state === 'off'
      ? !data.alsoWhenScheduled && data.pausedPlans.length === 0
      : data.grantedAt !== undefined && data.revision >= 1 && data.revokedAt === undefined
  )
export type WorkAccountConsentContractRecord = z.infer<typeof WorkAccountConsentRecordSchema>

/** `work.subscription.state` (`work_subscription_read`): the consent record and each Mac's plan fact. */
const WorkSubscriptionPlanModelSchema = z.object({
  id: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._/-]{0,199}$/u),
  displayName: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9 ._()/+:-]{0,119}$/u),
  efforts: z.array(z.enum(WORK_RELAY_EFFORTS)).min(1).max(WORK_RELAY_EFFORTS.length)
    .refine(levels => new Set(levels).size === levels.length).optional(),
  defaultEffort: z.enum(WORK_RELAY_EFFORTS).optional()
}).strict().refine(model => !model.defaultEffort || model.efforts?.includes(model.defaultEffort))

const WorkSubscriptionFactSchema = z
  .object({
    deviceServiceId: uuid,
    provider: z.enum(WORK_RELAY_PLANS),
    status: z.enum(['connected', 'disconnected', 'stale']),
    observedAt: safe.optional(),
    // The owner's own label for the Mac (the device registry's display name): shown beside its checkbox, nothing else.
    displayName: z.string().min(1).max(64).optional(),
    liveness: WorkLivenessStateSchema.optional(),
    livenessSource: WorkLivenessSourceSchema.optional(),
    lastHeartbeatAt: safe.optional(),
    avgRttMs: rttMs.optional(),
    models: z.array(WorkSubscriptionPlanModelSchema).max(16).optional()
  })
  .strict()

export const WorkSubscriptionStateSchema = z
  .object({
    issuedAt: safe,
    consent: WorkConsentRecordSchema,
    facts: z.array(WorkSubscriptionFactSchema).max(64)
  })
  .strict()
export type WorkSubscriptionState = z.infer<typeof WorkSubscriptionStateSchema>

const forbiddenBootstrapKey = /secret|token|api_key|authorization|password|credential/iu
const forbiddenBootstrapExact = new Set(['baseUrl', 'endpoint', 'url'])

function withoutSecrets<T extends z.ZodType>(schema: T) {
  return z.unknown().superRefine((input, ctx) => {
    const walk = (value: unknown, path: (string | number)[]): void => {
      if (Array.isArray(value)) {
        value.forEach((child, index) => walk(child, [...path, index]))
      } else if (value !== null && typeof value === 'object') {
        for (const [key, child] of Object.entries(value)) {
          if (forbiddenBootstrapKey.test(key) || forbiddenBootstrapExact.has(key)) {
            ctx.addIssue({ code: 'custom', message: 'forbidden_field', path: [...path, key] })
          }
          walk(child, [...path, key])
        }
      }
    }
    walk(input, [])
  }).pipe(schema)
}

const WorkRankedMachineSchema = z
  .object({
    id: uuid,
    name: z.string().max(128).optional(),
    displayName: z.string().max(128).optional(),
    kind: z.enum(['laptop', 'mac-mini', 'mac']).optional(),
    online: z.boolean().optional(),
    liveness: WorkLivenessStateSchema.optional(),
    livenessSource: WorkLivenessSourceSchema.optional(),
    lastHeartbeatAt: safe.optional(),
    avgRttMs: rttMs.optional(),
    models: z.array(modelId).max(16).optional(),
    thisMac: z.literal(true).optional()
  })
  .passthrough()

const WorkSnapshotPlanEntrySchema = z
  .object({
    consent: WorkConsentRecordSchema,
    facts: z.array(WorkSubscriptionFactSchema).max(64),
    rankedMachines: z.array(WorkRankedMachineSchema).max(64)
  })
  .strict()

const WorkPlanEligibilityRowSchema = z
  .object({
    plan: z.enum(WORK_RELAY_PLANS),
    status: z.enum(['selectable', 'connect', 'unavailable']),
    models: z.array(WorkSubscriptionPlanModelSchema).max(16),
    machines: z.array(WorkRankedMachineSchema).max(64)
  })
  .strict()

const WorkPlanEligibilitySummarySchema = z
  .object({
    plans: z.array(WorkPlanEligibilityRowSchema).max(WORK_RELAY_PLANS.length)
  })
  .strict()

const WorkAccountConnectionsSummarySchema = z
  .object({
    profile: z.string().min(1).max(64).optional(),
    issuedAt: safe.optional(),
    accountId: uuid.optional(),
    providers: z.array(z.record(z.string(), z.unknown())).max(16).optional()
  })
  .passthrough()

const WorkSubscriptionsSummarySchema = z
  .object({
    chatGptRelay: z.record(z.string(), z.unknown()).optional(),
    openCodeGo: z.record(z.string(), z.unknown()).optional()
  })
  .passthrough()

export const WorkAccountSnapshotSchema = withoutSecrets(
  z
    .object({
      profile: z.literal(WORK_ACCOUNT_SNAPSHOT_PROFILE),
      issuedAt: safe,
      snapshotRevision: safe,
      accountConsent: WorkAccountConsentRecordSchema,
      plans: z
        .object({
          codex: WorkSnapshotPlanEntrySchema,
          claude: WorkSnapshotPlanEntrySchema,
          antigravity: WorkSnapshotPlanEntrySchema,
          'opencode-go': WorkSnapshotPlanEntrySchema
        })
        .strict(),
      accountConnections: WorkAccountConnectionsSummarySchema,
      subscriptions: WorkSubscriptionsSummarySchema
    })
    .strict()
)
export type WorkAccountSnapshot = z.infer<typeof WorkAccountSnapshotSchema>

export const AgentModelBootstrapEntrySchema = z
  .object({
    agentPrincipal: uuid,
    cloudOffer: z.record(z.string(), z.unknown()),
    destinations: z.record(z.string(), z.unknown()),
    workSelection: z
      .object({
        revision: safe,
        selection: WorkRelaySelectionSchema.omit({ revision: true }).nullable(),
        efforts: z.array(z.enum(WORK_RELAY_EFFORTS)).min(1).max(WORK_RELAY_EFFORTS.length)
      })
      .strict(),
    planEligibility: WorkPlanEligibilitySummarySchema,
    homePlacementSummary: z
      .object({
        locationKind: z.enum(['cloud', 'mac']),
        deviceServiceId: uuid.nullable(),
        homeEpoch: positive,
        placementRevision: positive,
        moveInProgress: z.boolean()
      })
      .strict()
      .nullable()
  })
  .strict()
export type AgentModelBootstrapEntry = z.infer<typeof AgentModelBootstrapEntrySchema>

export const AgentModelBootstrapSchema = withoutSecrets(
  z
    .object({
      profile: z.literal(AGENT_MODEL_BOOTSTRAP_PROFILE),
      issuedAt: safe,
      snapshotRevision: safe,
      agents: z.array(AgentModelBootstrapEntrySchema).max(64),
      accountSnapshot: WorkAccountSnapshotSchema.optional()
    })
    .strict()
)
export type AgentModelBootstrap = z.infer<typeof AgentModelBootstrapSchema>

/** G9, `work_subscription_report`: native plan availability and its safe model catalog. */
export interface WorkSubscriptionReport {
  deviceServiceId: string
  accountId: string
  routeEpoch: number
  provider: AccountPlanProvider
  state: 'connected' | 'disconnected'
  observedAt: number
  models?: WorkPlanModel[]
}
