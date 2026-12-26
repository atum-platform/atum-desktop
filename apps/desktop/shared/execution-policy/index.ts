import { z } from 'zod'

export const EXECUTION_POLICY_PROFILE = 'atum.execution-policy/1' as const
export const EXECUTION_STATUS_PROFILE = 'atum.execution-status/1' as const

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u
const DESTINATION = /^(?:cloud|mac:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/u
const CASE_ID = /^[a-z][a-z0-9_-]*$/u
const MAX_DESTINATIONS = 65

type JsonObject = Record<string, unknown>

export type ExecutionDestinationId = 'cloud' | `mac:${string}`
export type ExecutionStatusState = 'idle' | 'working' | 'yielding' | 'paused' | 'unavailable'
export type ExecutionDestinationState = 'ready' | 'working' | 'busy' | 'yielding' | 'offline' | 'disabled' | 'degraded'
export type ExecutionDestinationReason =
  | 'busy'
  | 'higher_priority'
  | 'not_present'
  | 'locked'
  | 'stale'
  | 'owner_disabled'
  | 'server_down'
  | 'upgrade_required'
  | 'model_incompatible'
  | 'data_incompatible'
  | 'entitlement_required'
  | 'consent_required'
  | 'execution_failed'

export type ExecutionDestinationStatus =
  | { state: 'ready'; observedAt: number }
  | { state: 'working'; observedAt: number }
  | { state: 'busy'; reason: 'busy'; observedAt: number }
  | { state: 'yielding'; reason: 'higher_priority'; observedAt: number }
  | { state: 'offline'; reason: 'not_present' | 'locked' | 'stale'; observedAt: number }
  | { state: 'disabled'; reason: 'owner_disabled'; observedAt: number }
  | {
      state: 'degraded'
      reason:
        | 'server_down'
        | 'upgrade_required'
        | 'model_incompatible'
        | 'data_incompatible'
        | 'entitlement_required'
        | 'consent_required'
        | 'execution_failed'
      observedAt: number
    }

export interface ExecutionPolicySnapshot {
  profile: typeof EXECUTION_POLICY_PROFILE
  agentPrincipal: string
  revision: number
  source: 'default' | 'saved'
  order: ExecutionDestinationId[]
  disabled: ExecutionDestinationId[]
}

export interface ExecutionPolicyUpdate {
  requestId: string
  expectedRevision: number
  order: ExecutionDestinationId[]
  disabled: ExecutionDestinationId[]
}

/**
 * The per-agent off switch (0238 `atum.matrix_execution_policy_off`; reliability plan R5): deletes
 * the saved policy and returns the agent to the legacy local path. Idempotent by `requestId`,
 * fenced by the revision the owner last saw. Its Shell route (`DELETE .../execution-policy`) is not
 * built yet, so a client offers it only after the capability check (`MatrixExecutionPolicyView.off`).
 */
export interface ExecutionPolicyOff {
  requestId: string
  expectedRevision: number
}

export interface ExecutionStatusSnapshot {
  profile: typeof EXECUTION_STATUS_PROFILE
  agentPrincipal: string
  policyRevision: number
  asOf: number
  state: ExecutionStatusState
  current: ExecutionDestinationId | null
  desired: ExecutionDestinationId | null
  order: ExecutionDestinationId[]
  disabled: ExecutionDestinationId[]
  destinations: Record<ExecutionDestinationId, ExecutionDestinationStatus>
}

export type ExecutionPolicyError =
  | { error: 'matrix_400'; details: { reason: 'invalid' } }
  | { error: 'matrix_409'; details: { reason: 'request_conflict' } }
  | { error: 'matrix_409'; details: { reason: 'revision_conflict' | 'inventory_changed' }; revision: number }
  /** The off switch only: a cloud reply is in flight and has to commit first. */
  | { error: 'matrix_409'; details: { reason: 'queue_busy' } }
  | { error: 'matrix_503'; details: { reason: 'unavailable' } }

/** Desktop bridge-only classification for a provider response that returned HTTP success but
 * failed the strict execution-policy parser/invariants. This is not part of the provider contract. */
export type MatrixExecutionPolicyClientError = {
  error: 'matrix_client'
  details: { reason: 'invalid_response' }
}

export type MatrixExecutionPolicySaveError = ExecutionPolicyError | MatrixExecutionPolicyClientError

export interface ExecutionPolicyDraft {
  order: ExecutionDestinationId[]
  disabled: ExecutionDestinationId[]
}

export interface ExecutionPolicyDestinationView {
  id: ExecutionDestinationId
  kind: 'cloud' | 'mac'
  macOrdinal: number | null
  enabled: boolean
}

export interface ExecutionDestinationView extends ExecutionPolicyDestinationView {
  state: ExecutionDestinationState
  reason?: ExecutionDestinationReason
  current: boolean
  desired: boolean
}

/**
 * One Mac's name for the failover rows and the closed trigger (§9.4 "Real names"), keyed by
 * device service id in `MatrixExecutionPolicyView.deviceNames`. Main projects it from the
 * platform's own device registry: the owner's `displayName` for that Mac (its macOS Computer
 * Name), this Mac's own model as the fallback, and whether it is this Mac. Never the rest of
 * the device record.
 */
export interface ExecutionDeviceName {
  displayName: string
  /** The Mac's model, when main knows it (this Mac reads it locally); the fallback name. */
  model?: string
  thisMac: boolean
}

/** Main-owned cache projection. `stale` retains the last valid facts but never authorizes new work. */
export interface MatrixExecutionPolicyView {
  policy: ExecutionPolicySnapshot
  status?: ExecutionStatusSnapshot
  stale: boolean
  /** The platform answers the per-agent off switch (capability check, `OPTIONS` allows `DELETE`). */
  off?: boolean
  /**
   * The owner's names for its Macs (§9.4), by device service id; cosmetic and optional, never
   * part of the contract. Absent on a build older than it, or when the registry did not answer:
   * a missing entry keeps the stable ordinal name (`Mac 2` / `Máy Mac 2`).
   */
  deviceNames?: Record<string, ExecutionDeviceName>
}

export type MatrixExecutionPolicySaveResult =
  | { ok: true; value: ExecutionPolicySnapshot }
  | { ok: false; error: MatrixExecutionPolicySaveError }

export interface MatrixExecutionPolicyBridge {
  read(agentPrincipal: string): Promise<MatrixExecutionPolicyView>
}

const zNonNegSafeInt = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER)
const zUuid = z.string().regex(UUID)
const zDestination = z.custom<ExecutionDestinationId>(
  val => typeof val === 'string' && DESTINATION.test(val)
)
const zCaseId = z.string().max(80).regex(CASE_ID)
// Check the wire keys before z.record omits __proto__ from its decoded object.
const zDestinationMap = z.custom<JsonObject>(
  value => value !== null && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).every(id => DESTINATION.test(id))
)

const zOrderList = z
  .array(zDestination)
  .min(1)
  .max(MAX_DESTINATIONS)
  .refine(ids => new Set(ids).size === ids.length && ids.filter(id => id === 'cloud').length === 1)

const zDisabledList = z
  .array(zDestination)
  .max(MAX_DESTINATIONS)
  .refine(ids => new Set(ids).size === ids.length)

function checkDisabledSubset(
  row: { order: ExecutionDestinationId[]; disabled: ExecutionDestinationId[] },
  ctx: z.RefinementCtx
): void {
  if (row.disabled.some(id => !row.order.includes(id))) {
    ctx.addIssue({ code: 'custom', message: 'disabled_not_subset_of_order' })
  }
}

const ExecutionPolicySnapshotSchema = z
  .strictObject({
    profile: z.literal(EXECUTION_POLICY_PROFILE),
    agentPrincipal: zUuid,
    revision: zNonNegSafeInt,
    source: z.enum(['default', 'saved']),
    order: zOrderList,
    disabled: zDisabledList
  })
  .superRefine((row, ctx) => {
    checkDisabledSubset(row, ctx)

    if (row.source === 'default' ? row.revision !== 0 : row.revision === 0) {
      ctx.addIssue({ code: 'custom', message: 'revision_source_mismatch' })
    }
  })

const ExecutionPolicyUpdateSchema = z
  .strictObject({
    requestId: zUuid,
    expectedRevision: zNonNegSafeInt,
    order: zOrderList,
    disabled: zDisabledList
  })
  .superRefine(checkDisabledSubset)

const ExecutionPolicyOffSchema = z.strictObject({
  requestId: zUuid,
  expectedRevision: zNonNegSafeInt
})

const ExecutionDestinationStatusSchema = z.discriminatedUnion('state', [
  z.strictObject({ state: z.literal('ready'), observedAt: zNonNegSafeInt }),
  z.strictObject({ state: z.literal('working'), observedAt: zNonNegSafeInt }),
  z.strictObject({ state: z.literal('busy'), reason: z.literal('busy'), observedAt: zNonNegSafeInt }),
  z.strictObject({ state: z.literal('yielding'), reason: z.literal('higher_priority'), observedAt: zNonNegSafeInt }),
  z.strictObject({
    state: z.literal('offline'),
    reason: z.enum(['not_present', 'locked', 'stale']),
    observedAt: zNonNegSafeInt
  }),
  z.strictObject({ state: z.literal('disabled'), reason: z.literal('owner_disabled'), observedAt: zNonNegSafeInt }),
  z.strictObject({
    state: z.literal('degraded'),
    reason: z.enum([
      'server_down',
      'upgrade_required',
      'model_incompatible',
      'data_incompatible',
      'entitlement_required',
      'consent_required',
      'execution_failed'
    ]),
    observedAt: zNonNegSafeInt
  })
])

const ExecutionStatusSnapshotSchema = z
  .strictObject({
    profile: z.literal(EXECUTION_STATUS_PROFILE),
    agentPrincipal: zUuid,
    policyRevision: zNonNegSafeInt,
    asOf: zNonNegSafeInt,
    state: z.enum(['idle', 'working', 'yielding', 'paused', 'unavailable']),
    current: zDestination.nullable(),
    desired: zDestination.nullable(),
    order: zOrderList,
    disabled: zDisabledList,
    destinations: zDestinationMap.pipe(z.record(z.string(), ExecutionDestinationStatusSchema))
  })
  .superRefine((row, ctx) => {
    checkDisabledSubset(row, ctx)

    const ids = Object.keys(row.destinations)

    if (
      ids.length !== row.order.length ||
      row.order.some(id => !Object.hasOwn(row.destinations, id)) ||
      (row.current !== null && !row.order.includes(row.current)) ||
      (row.desired !== null && !row.order.includes(row.desired))
    ) {
      ctx.addIssue({ code: 'custom', message: 'destination_inventory_mismatch' })

      return
    }

    for (const id of row.order) {
      const entry = row.destinations[id]

      if (entry.observedAt > row.asOf) {
        ctx.addIssue({ code: 'custom', message: 'future_observation' })

        return
      }

      const disabled = row.disabled.includes(id)
      const drainingDisabledHolder =
        disabled &&
        id === row.current &&
        ((row.state === 'working' && row.current === row.desired && entry.state === 'working') ||
          (row.state === 'yielding' && entry.state === 'yielding'))

      if (!drainingDisabledHolder && disabled !== (entry.state === 'disabled')) {
        ctx.addIssue({ code: 'custom', message: 'disabled_state_mismatch' })

        return
      }
    }

    const currentStatus = row.current === null ? undefined : row.destinations[row.current]
    const desiredStatus = row.desired === null ? undefined : row.destinations[row.desired]
    const holders = Object.entries(row.destinations).filter(([, entry]) => entry.state === 'working' || entry.state === 'yielding')

    if (holders.length > 1 || holders.some(([id]) => id !== row.current)) {
      ctx.addIssue({ code: 'custom', message: 'holder_coherence_violation' })

      return
    }

    if (
      (row.state === 'paused' &&
        (row.current !== null ||
          row.desired !== null ||
          Object.values(row.destinations).some(entry => entry.state !== 'disabled'))) ||
      (row.state === 'unavailable' &&
        (row.current !== null ||
          row.desired !== null ||
          Object.values(row.destinations).some(entry => ['ready', 'working', 'yielding'].includes(entry.state)))) ||
      (row.state === 'idle' && (row.current !== null || !desiredStatus || desiredStatus.state !== 'ready')) ||
      (row.state === 'working' && (row.current === null || row.current !== row.desired || currentStatus?.state !== 'working')) ||
      (row.state === 'yielding' &&
        (row.current === null ||
          row.desired === null ||
          row.current === row.desired ||
          currentStatus?.state !== 'yielding' ||
          currentStatus.reason !== 'higher_priority' ||
          desiredStatus?.state !== 'ready'))
    ) {
      ctx.addIssue({ code: 'custom', message: 'status_coherence_violation' })
    }
  })

const ExecutionPolicyErrorSchema = z.union([
  z.strictObject({ error: z.literal('matrix_400'), details: z.strictObject({ reason: z.literal('invalid') }) }),
  z.strictObject({ error: z.literal('matrix_409'), details: z.strictObject({ reason: z.literal('request_conflict') }) }),
  z.strictObject({ error: z.literal('matrix_409'), details: z.strictObject({ reason: z.literal('queue_busy') }) }),
  z.strictObject({ error: z.literal('matrix_503'), details: z.strictObject({ reason: z.literal('unavailable') }) }),
  z.strictObject({
    error: z.literal('matrix_409'),
    details: z.strictObject({ reason: z.enum(['revision_conflict', 'inventory_changed']) }),
    revision: zNonNegSafeInt
  })
])

const MatrixExecutionPolicyClientErrorSchema = z.strictObject({
  error: z.literal('matrix_client'),
  details: z.strictObject({ reason: z.literal('invalid_response') })
})

const MatrixExecutionPolicySaveErrorSchema = z.union([
  ExecutionPolicyErrorSchema,
  MatrixExecutionPolicyClientErrorSchema
])

export function parseExecutionPolicySnapshot(value: unknown): ExecutionPolicySnapshot | null {
  const parsed = ExecutionPolicySnapshotSchema.safeParse(value)

  return parsed.success ? { ...parsed.data, order: [...parsed.data.order], disabled: [...parsed.data.disabled] } : null
}

export function parseExecutionPolicyUpdate(value: unknown): ExecutionPolicyUpdate | null {
  const parsed = ExecutionPolicyUpdateSchema.safeParse(value)

  return parsed.success ? { ...parsed.data, order: [...parsed.data.order], disabled: [...parsed.data.disabled] } : null
}

export function parseExecutionPolicyOff(value: unknown): ExecutionPolicyOff | null {
  const parsed = ExecutionPolicyOffSchema.safeParse(value)

  return parsed.success ? parsed.data : null
}

export function parseExecutionStatusSnapshot(value: unknown): ExecutionStatusSnapshot | null {
  const parsed = ExecutionStatusSnapshotSchema.safeParse(value)

  if (!parsed.success) {
    return null
  }

  return {
    ...parsed.data,
    current: parsed.data.current ?? null,
    desired: parsed.data.desired ?? null,
    order: [...parsed.data.order],
    disabled: [...parsed.data.disabled],
    destinations: parsed.data.destinations as Record<ExecutionDestinationId, ExecutionDestinationStatus>
  } as ExecutionStatusSnapshot
}

export function parseExecutionPolicyError(value: unknown): ExecutionPolicyError | null {
  const parsed = ExecutionPolicyErrorSchema.safeParse(value)

  return parsed.success ? parsed.data : null
}

/** Parses both the frozen provider error contract and the desktop bridge's one closed local error. */
export function parseMatrixExecutionPolicySaveError(value: unknown): MatrixExecutionPolicySaveError | null {
  const parsed = MatrixExecutionPolicySaveErrorSchema.safeParse(value)

  return parsed.success ? parsed.data : null
}

const ExecutionInventoryEntrySchema = z.strictObject({
  authority: z.enum(['valid', 'lost']),
  eligible: z.boolean(),
  stable: z.boolean(),
  activity: z.enum(['idle', 'working', 'busy'])
})

const ExecutionSelectionInputSchema = z
  .strictObject({
    policy: ExecutionPolicySnapshotSchema,
    inventory: zDestinationMap.pipe(z.record(z.string(), ExecutionInventoryEntrySchema)),
    current: zDestination.nullable(),
    activeTurn: z.boolean()
  })
  .superRefine((row, ctx) => {
    const ids = Object.keys(row.inventory)

    if (
      ids.length !== row.policy.order.length ||
      row.policy.order.some(id => !Object.hasOwn(row.inventory, id)) ||
      (row.current !== null && !row.policy.order.includes(row.current)) ||
      (row.activeTurn && row.current === null)
    ) {
      ctx.addIssue({ code: 'custom', message: 'selection_inventory_mismatch' })
    }
  })

const ExecutionSelectionCaseSchema = z
  .strictObject({
    caseId: zCaseId,
    policy: z.unknown(),
    inventory: z.unknown(),
    current: z.unknown(),
    activeTurn: z.unknown(),
    expected: z.strictObject({
      action: z.enum(['acquire', 'retain', 'yield', 'pause', 'wait', 'stop']),
      desired: zDestination.nullable(),
      reason: z.enum([
        'policy_first',
        'current_preferred',
        'active_turn',
        'all_disabled',
        'no_eligible',
        'higher_priority',
        'authority_lost'
      ])
    })
  })
  .refine(
    row =>
      ExecutionSelectionInputSchema.safeParse({
        policy: row.policy,
        inventory: row.inventory,
        current: row.current,
        activeTurn: row.activeTurn
      }).success
  )

type ValidationSubject = 'policy.snapshot' | 'status.snapshot' | 'selection.input'

function validSubject(subject: ValidationSubject, value: unknown): boolean {
  if (subject === 'policy.snapshot') {
    return parseExecutionPolicySnapshot(value) !== null
  }

  if (subject === 'status.snapshot') {
    return parseExecutionStatusSnapshot(value) !== null
  }

  return ExecutionSelectionInputSchema.safeParse(value).success
}

const ValidationCaseSchema = z
  .strictObject({
    caseId: zCaseId,
    subject: z.enum(['policy.snapshot', 'status.snapshot', 'selection.input']),
    value: z.unknown(),
    accepted: z.boolean(),
    violation: z
      .enum([
        'cloud_required',
        'disabled_subset',
        'revision_source',
        'future_observation',
        'status_coherence',
        'inventory_mismatch'
      ])
      .exactOptional()
  })
  .refine(
    row =>
      row.accepted !== (row.violation !== undefined) &&
      validSubject(row.subject, row.value) === row.accepted
  )

function parseSelectionCase(value: unknown): boolean {
  return ExecutionSelectionCaseSchema.safeParse(value).success
}

function parseValidationCase(value: unknown): boolean {
  return ValidationCaseSchema.safeParse(value).success
}

export function executionContractAccepts(message: string, value: unknown): boolean {
  switch (message) {
    case 'policy.snapshot':
      return parseExecutionPolicySnapshot(value) !== null

    case 'policy.update.request':
      return parseExecutionPolicyUpdate(value) !== null

    case 'status.snapshot':
      return parseExecutionStatusSnapshot(value) !== null

    case 'error.response':
      return parseExecutionPolicyError(value) !== null

    case 'selection.case':
      return parseSelectionCase(value)

    case 'validation.case':
      return parseValidationCase(value)

    default:
      return false
  }
}

export function executionPolicyDraft(policy: ExecutionPolicySnapshot): ExecutionPolicyDraft {
  return { order: [...policy.order], disabled: [...policy.disabled] }
}

export function setExecutionDestinationEnabled(
  draft: ExecutionPolicyDraft,
  id: ExecutionDestinationId,
  enabled: boolean
): ExecutionPolicyDraft {
  if (!draft.order.includes(id)) {
    throw new Error('execution_policy_destination_unknown')
  }

  const disabled = new Set(draft.disabled)

  if (enabled) {
    disabled.delete(id)
  } else {
    disabled.add(id)
  }

  return { order: [...draft.order], disabled: draft.order.filter(each => disabled.has(each)) }
}

export function moveExecutionDestination(
  draft: ExecutionPolicyDraft,
  id: ExecutionDestinationId,
  targetIndex: number
): ExecutionPolicyDraft {
  const from = draft.order.indexOf(id)

  if (from < 0) {
    throw new Error('execution_policy_destination_unknown')
  }

  if (!Number.isInteger(targetIndex) || targetIndex < 0 || targetIndex >= draft.order.length) {
    throw new Error('execution_policy_order_invalid')
  }

  const order = [...draft.order]
  order.splice(from, 1)
  order.splice(targetIndex, 0, id)

  return { order, disabled: order.filter(each => draft.disabled.includes(each)) }
}

export function buildExecutionPolicyUpdate(
  policy: ExecutionPolicySnapshot,
  draft: ExecutionPolicyDraft,
  requestId: string
): ExecutionPolicyUpdate {
  const update = parseExecutionPolicyUpdate({
    requestId,
    expectedRevision: policy.revision,
    order: draft.order,
    disabled: draft.disabled
  })

  if (!update || update.order.length !== policy.order.length || policy.order.some(id => !update.order.includes(id))) {
    throw new Error('execution_policy_update_invalid')
  }

  return update
}

function sameDestinationList(
  left: readonly ExecutionDestinationId[],
  right: readonly ExecutionDestinationId[]
): boolean {
  return left.length === right.length && left.every((id, index) => id === right[index])
}

function sameDestinationSet(
  left: readonly ExecutionDestinationId[],
  right: readonly ExecutionDestinationId[]
): boolean {
  return left.length === right.length && left.every(id => right.includes(id))
}

/** A status is displayable with a policy only when it describes that exact authoritative revision. */
export function executionStatusMatchesPolicy(
  policy: ExecutionPolicySnapshot,
  status: ExecutionStatusSnapshot
): boolean {
  return (
    policy.agentPrincipal === status.agentPrincipal &&
    policy.revision === status.policyRevision &&
    sameDestinationList(policy.order, status.order) &&
    sameDestinationSet(policy.disabled, status.disabled)
  )
}

export function executionPolicyDestinationViews(
  policy: Pick<ExecutionPolicySnapshot, 'order' | 'disabled'>
): ExecutionPolicyDestinationView[] {
  // The contract intentionally carries no device name. Keep the privacy-safe fallback label stable
  // when the owner changes priority: policy order moves icons, but it must not rename Mac 1 to Mac 2.
  const macOrdinals = new Map(
    policy.order
      .filter((id): id is `mac:${string}` => id !== 'cloud')
      .toSorted()
      .map((id, index) => [id, index + 1])
  )

  return policy.order.map(id => {
    const kind = id === 'cloud' ? 'cloud' : 'mac'

    return {
      id,
      kind,
      macOrdinal: kind === 'mac' ? (macOrdinals.get(id as `mac:${string}`) ?? null) : null,
      enabled: !policy.disabled.includes(id)
    }
  })
}

export function executionDestinationViews(status: ExecutionStatusSnapshot): ExecutionDestinationView[] {
  return executionPolicyDestinationViews(status).map(view => {
    const entry = status.destinations[view.id]

    return {
      ...view,
      state: entry.state,
      ...('reason' in entry ? { reason: entry.reason } : {}),
      current: status.current === view.id,
      desired: status.desired === view.id
    }
  })
}
