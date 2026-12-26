/**
 * The owner's list of scheduled tasks for one agent (`atum.agent-routines/1`, and the /1.1
 * additive `interval` schedule). Phase 1 of the routines UI: once/daily/weekly/monthly are
 * editable; `interval` and any kind this build does not know are kept in the list and marked
 * read-only, never rejected, so one newer row cannot hide every other row.
 *
 * The window names an assistant by its agent principal; native translates that to the
 * assistant id the owner route takes. The renderer never sees the owner token or an assistant
 * id. Every schedule hour/minute is a wall clock in the routine's own `timezone`.
 */
import { z } from 'zod'

import { strictWireObject } from './strict-wire-object'

export const AGENT_ROUTINES_PROFILE = 'atum.agent-routines/1' as const
export const AGENT_ROUTINE_RUNS_PROFILE = 'atum.agent-routine-runs/1' as const

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu
const INSTANT = /^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(?:\.[0-9]{1,6})?(?:Z|[+-][0-9]{2}(?::[0-9]{2})?)$/u
const SKIP_REASON = /^[a-z][a-z0-9_]*$/u
const PUBLISHED_EVENT = /^\$[!-~]+$/u
const ROUTINE_ID = /^[A-Za-z0-9_-]{1,128}$/u
const SEED_KEY = /^[a-z0-9][a-z0-9-]{0,63}$/u
const MAX_ROUTINES = 64
const MAX_RUNS = 20

export type MatrixAgentRoutineLegacyState = 'unknown' | 'clear' | 'present'

export type MatrixAgentRoutineSchedule =
  | { kind: 'once'; runAt: string }
  | { kind: 'daily'; hour: number; minute: number }
  | { kind: 'weekly'; hour: number; minute: number; weekdays: number[] }
  | { kind: 'monthly'; day: number; hour: number; minute: number }
  | { kind: 'interval'; everyHours: number }
  | { kind: 'unsupported'; kindName: string }

/** The kinds this build can write. `interval` waits for the phone decoder (M1). */
export type MatrixAgentRoutineWriteSchedule =
  | { kind: 'once'; runAt: string }
  | { kind: 'daily'; hour: number; minute: number }
  | { kind: 'weekly'; hour: number; minute: number; weekdays: number[] }
  | { kind: 'monthly'; day: number; hour: number; minute: number }

export type MatrixAgentRoutineRunState = 'claimed' | 'dispatched' | 'skipped' | 'completed'
export type MatrixAgentRoutineRunOutcome = 'answered' | 'stopped' | 'failed' | 'uncertain'
export type MatrixAgentRoutineRunDeliveryDisposition = 'delivered' | 'silent'

export interface MatrixAgentRoutineRun {
  occurrenceId: string
  scheduledAt: number
  state: MatrixAgentRoutineRunState
  outcome?: MatrixAgentRoutineRunOutcome
  skipReason?: string
  publishedEvent?: string
  deliveryDisposition?: MatrixAgentRoutineRunDeliveryDisposition
}

export interface MatrixAgentRoutine {
  native?: boolean
  /** A native job Atum seeded itself carries its seed key (`followup-sweep`, `sweep-triage`, …).
   * The owner's own routines never have one. */
  seedKey?: string
  id: string
  title: string
  instruction: string
  schedule: MatrixAgentRoutineSchedule
  timezone: string
  enabled: boolean
  notifications: boolean
  revision: number
  nextRunAt: number | null
  lastRun: MatrixAgentRoutineRun | null
}

export interface MatrixAgentRoutinesSnapshot {
  nativeTimezone?: string
  assistantId: string
  assistantPrincipal: string
  serverTime: number
  legacyState: MatrixAgentRoutineLegacyState
  routines: MatrixAgentRoutine[]
}

export interface MatrixAgentRoutineRunsSnapshot {
  routineId: string
  runs: MatrixAgentRoutineRun[]
}

/** What the window may write. `title` is the person's name for the routine; the form leaves it
 * empty to fall back to the instruction's first words (`matrixRoutineTitle`). */
export interface MatrixAgentRoutineCreate {
  principal: string
  title: string
  instruction: string
  schedule: MatrixAgentRoutineWriteSchedule
  timezone: string
  enabled: boolean
  notifications: boolean
}

export interface MatrixAgentRoutineUpdate extends Omit<MatrixAgentRoutineCreate, 'schedule'> {
  schedule: MatrixAgentRoutineWriteSchedule | null
  routineId: string
  expectedRevision: number
}

export interface MatrixAgentRoutineAction {
  principal: string
  routineId: string
  expectedRevision: number
}

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never

/** The closed mutation body the owner route takes, with main's stable request id. */
export type MatrixAgentRoutineMutation =
  | ({ operation: 'create'; requestId: string } & Omit<MatrixAgentRoutineCreate, 'principal'>)
  | ({ operation: 'update'; requestId: string } & Omit<MatrixAgentRoutineUpdate, 'principal'>)
  | { operation: 'run' | 'delete'; requestId: string; routineId: string; expectedRevision: number }

/** One mutation before main assigns its request id (the ledger keys this exact body). */
export type MatrixAgentRoutineMutationDraft = DistributiveOmit<MatrixAgentRoutineMutation, 'requestId'>

export type MatrixRoutineError =
  | 'conflict'
  | 'quota'
  | 'legacy'
  | 'missing'
  | 'invalid'
  | 'denied'
  | 'offline'
  | 'unavailable'

export type MatrixRoutineReadResult =
  | { ok: true; snapshot: MatrixAgentRoutinesSnapshot }
  | { ok: false; error: MatrixRoutineError }

export type MatrixRoutineRunsResult =
  | { ok: true; snapshot: MatrixAgentRoutineRunsSnapshot }
  | { ok: false; error: MatrixRoutineError }

export type MatrixRoutineMutationResult =
  | { ok: true; routine: MatrixAgentRoutine }
  | { ok: true; deleted: { id: string; revision: number } }
  | { ok: false; error: MatrixRoutineError }

/** The assistant card's bridge: a principal in, owner-scoped routines out. */
export interface MatrixRoutinesBridge {
  read(principal: string): Promise<MatrixRoutineReadResult>
  create(input: MatrixAgentRoutineCreate): Promise<MatrixRoutineMutationResult>
  update(input: MatrixAgentRoutineUpdate): Promise<MatrixRoutineMutationResult>
  run(input: MatrixAgentRoutineAction): Promise<MatrixRoutineMutationResult>
  delete(input: MatrixAgentRoutineAction): Promise<MatrixRoutineMutationResult>
  runs(principal: string, routineId: string): Promise<MatrixRoutineRunsResult>
  /** A38: the owner zone the platform last acknowledged for this sign-in, or undefined when
   * none was ever recorded (a new routine then defaults to this device's zone). */
  ownerZone?(): Promise<string | undefined>
}

const utf8Encoder = new TextEncoder()
const zUuid = z.string().regex(UUID)
const zRoutineId = z.string().regex(ROUTINE_ID)
const zSafeNonNegInt = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER)
const zSafePositiveInt = z.number().int().min(1).max(Number.MAX_SAFE_INTEGER)
const zHour = z.number().int().min(0).max(23)
const zMinute = z.number().int().min(0).max(59)

export function matrixRoutineId(value: unknown): value is string {
  return zRoutineId.safeParse(value).success
}

function control(value: string, forbidden: (code: number) => boolean): boolean {
  return Array.from(value).some(char => forbidden(char.codePointAt(0)!))
}

const zTitle = z.string().refine(
  v => v.length > 0 && Array.from(v).length <= 120 && v === v.trim() && !control(v, c => c <= 0x1f || c === 0x7f)
)

const zInstruction = z.string().refine(
  v =>
    v.length > 0 &&
    Array.from(v).length <= 20_000 &&
    v === v.trim() &&
    utf8Encoder.encode(v).byteLength <= 65_536 &&
    !control(v, c => c === 0 || c === 0x0b || c === 0x0c || c === 0x7f)
)

export function matrixRoutineTimeZone(value: unknown): value is string {
  if (typeof value !== 'string' || value.length === 0 || value.length > 64) {
    return false
  }

  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value }).format(0)

    return true
  } catch {
    return false
  }
}

const zTimeZone = z.string().refine(matrixRoutineTimeZone)

const WriteScheduleSchema = z.union([
  strictWireObject({
    kind: z.literal('once'),
    runAt: z
      .string()
      .max(40)
      .regex(INSTANT)
      .refine(s => Number.isFinite(Date.parse(s)))
  }),
  strictWireObject({ kind: z.literal('daily'), hour: zHour, minute: zMinute }),
  strictWireObject({
    kind: z.literal('weekly'),
    hour: zHour,
    minute: zMinute,
    weekdays: z
      .array(z.number().int().min(1).max(7))
      .min(1)
      .max(7)
      .refine(days => new Set(days).size === days.length)
  }).transform(row => ({ ...row, weekdays: [...row.weekdays].sort((a, b) => a - b) })),
  strictWireObject({ kind: z.literal('monthly'), day: z.number().int().min(1).max(28), hour: zHour, minute: zMinute })
])

const IntervalScheduleSchema = strictWireObject({
  kind: z.literal('interval'),
  everyHours: z.number().int().min(1).max(8_760)
})

const KNOWN_SCHEDULE_KINDS = new Set(['once', 'daily', 'weekly', 'monthly', 'interval'])

const ScheduleKindEnvelopeSchema = z.object({ kind: z.string().min(1).max(64) }).loose()

const ScheduleSchema = z.unknown().transform((value, ctx): MatrixAgentRoutineSchedule => {
  const head = ScheduleKindEnvelopeSchema.safeParse(value)

  if (!head.success) {
    ctx.addIssue({ code: 'custom', message: 'invalid_schedule' })

    return z.NEVER
  }

  if (!KNOWN_SCHEDULE_KINDS.has(head.data.kind)) {
    // v1.1 requires an older consumer to keep and show an unknown kind read-only.
    return { kind: 'unsupported', kindName: head.data.kind }
  }

  const parsed =
    head.data.kind === 'interval' ? IntervalScheduleSchema.safeParse(value) : WriteScheduleSchema.safeParse(value)

  if (!parsed.success) {
    ctx.addIssue({ code: 'custom', message: 'invalid_schedule' })

    return z.NEVER
  }

  return parsed.data
})

/** A schedule from the platform. Unknown kinds are kept (`unsupported`) for a read-only row. */
export function parseMatrixAgentRoutineSchedule(value: unknown): MatrixAgentRoutineSchedule | null {
  const parsed = ScheduleSchema.safeParse(value)

  return parsed.success ? parsed.data : null
}

/** A schedule the window wants to write: the four kinds this build owns. */
export function parseMatrixAgentRoutineWriteSchedule(value: unknown): MatrixAgentRoutineWriteSchedule | null {
  const parsed = WriteScheduleSchema.safeParse(value)

  return parsed.success ? parsed.data : null
}

const RoutineRunSchema = strictWireObject({
  occurrenceId: zUuid,
  scheduledAt: zSafeNonNegInt,
  state: z.enum(['claimed', 'dispatched', 'skipped', 'completed']),
  outcome: z.enum(['answered', 'stopped', 'failed', 'uncertain']).optional(),
  skipReason: z
    .string()
    .regex(SKIP_REASON)
    .refine(s => Array.from(s).length <= 64)
    .optional(),
  publishedEvent: z
    .string()
    .regex(PUBLISHED_EVENT)
    .refine(s => Array.from(s).length <= 1_024)
    .optional(),
  deliveryDisposition: z.enum(['delivered', 'silent']).optional()
})
  .refine(
    row =>
      (row.state === 'completed') === (row.outcome !== undefined) &&
      (row.state === 'skipped') === (row.skipReason !== undefined) &&
      (row.publishedEvent === undefined || row.state === 'completed') &&
      (row.deliveryDisposition === undefined || row.state === 'completed')
  )
  .transform((row): MatrixAgentRoutineRun => ({
    occurrenceId: row.occurrenceId,
    scheduledAt: row.scheduledAt,
    state: row.state,
    ...(row.outcome !== undefined ? { outcome: row.outcome } : {}),
    ...(row.skipReason !== undefined ? { skipReason: row.skipReason } : {}),
    ...(row.publishedEvent !== undefined ? { publishedEvent: row.publishedEvent } : {}),
    ...(row.deliveryDisposition !== undefined ? { deliveryDisposition: row.deliveryDisposition } : {})
  }))

export function parseMatrixAgentRoutineRun(value: unknown): MatrixAgentRoutineRun | null {
  const parsed = RoutineRunSchema.safeParse(value)

  return parsed.success ? parsed.data : null
}

/**
 * The seeded jobs that make up the built-in follow-up sweep: the sweep itself, its cheap triage
 * gate, and the first-48h warm-up slots. The card shows them as its one "Follows up on open
 * threads" row, never as routines of their own. Matched on the seed key, never on a job name.
 */
export function matrixRoutineIsBuiltInFollowup(routine: Pick<MatrixAgentRoutine, 'seedKey'>): boolean {
  const key = routine.seedKey

  return (
    key !== undefined &&
    (key === 'followup-sweep' ||
      key === 'sweep-triage' ||
      key.startsWith('sweep-triage-') ||
      key.startsWith('warmup-hour-'))
  )
}

const RoutineBaseFields = {
  title: zTitle,
  instruction: zInstruction,
  schedule: ScheduleSchema,
  timezone: zTimeZone,
  enabled: z.boolean(),
  notifications: z.boolean(),
  revision: zSafePositiveInt,
  nextRunAt: zSafeNonNegInt.nullable(),
  lastRun: RoutineRunSchema.nullable()
} as const

const CloudRoutineSchema = strictWireObject({ id: zUuid, ...RoutineBaseFields })

const NativeRoutineSchema = strictWireObject({
  id: zRoutineId,
  seedKey: z.string().regex(SEED_KEY).exactOptional(),
  ...RoutineBaseFields
}).transform(({ seedKey, ...rest }): MatrixAgentRoutine => ({
  native: true,
  ...(seedKey !== undefined ? { seedKey } : {}),
  ...(rest as MatrixAgentRoutine)
}))

export function parseMatrixAgentRoutine(value: unknown, native = false): MatrixAgentRoutine | null {
  const parsed = (native ? NativeRoutineSchema : CloudRoutineSchema).safeParse(value)

  return parsed.success ? (parsed.data as MatrixAgentRoutine) : null
}

const RoutinesSnapshotSchema = strictWireObject({
  profile: z.literal(AGENT_ROUTINES_PROFILE),
  assistantId: zUuid,
  assistantPrincipal: zUuid,
  serverTime: zSafeNonNegInt,
  legacyState: z.enum(['unknown', 'clear', 'present']),
  routines: z
    .array(CloudRoutineSchema)
    .max(MAX_ROUTINES)
    .refine(list => new Set(list.map(r => r.id)).size === list.length)
}).transform(({ profile: _profile, ...rest }): MatrixAgentRoutinesSnapshot => rest as MatrixAgentRoutinesSnapshot)

/** The one routines read. `assistantId`/`assistantPrincipal` are checked by native against
 * the agent the principal names, so a mismatched envelope is never shown under another agent. */
export function parseMatrixAgentRoutinesSnapshot(value: unknown): MatrixAgentRoutinesSnapshot | null {
  const parsed = RoutinesSnapshotSchema.safeParse(value)

  return parsed.success ? parsed.data : null
}

const RoutineRunsSnapshotSchema = strictWireObject({
  profile: z.literal(AGENT_ROUTINE_RUNS_PROFILE),
  routineId: z.string(),
  runs: z
    .array(RoutineRunSchema)
    .max(MAX_RUNS)
    .refine(list => new Set(list.map(r => r.occurrenceId)).size === list.length)
})

export function parseMatrixAgentRoutineRunsSnapshot(
  value: unknown,
  routineId: string
): MatrixAgentRoutineRunsSnapshot | null {
  const parsed = RoutineRunsSnapshotSchema.safeParse(value)

  return parsed.success && parsed.data.routineId === routineId ? { routineId, runs: parsed.data.runs } : null
}

const RoutineMutationResponseSchema = z.union([
  strictWireObject({ profile: z.literal(AGENT_ROUTINES_PROFILE), routine: CloudRoutineSchema }).transform(
    r => r.routine
  ),
  strictWireObject({
    profile: z.literal(AGENT_ROUTINES_PROFILE),
    outcome: z.literal('deleted'),
    routineId: zUuid,
    revision: zSafePositiveInt
  }).transform(r => ({ id: r.routineId, revision: r.revision }))
])

/** create/update answer the routine; delete answers its id and the revision it had. */
export function parseMatrixAgentRoutineMutation(value: unknown): MatrixAgentRoutine | { id: string; revision: number } | null {
  const parsed = RoutineMutationResponseSchema.safeParse(value)

  return parsed.success ? parsed.data : null
}

const RoutineCreateInputSchema = strictWireObject({
  principal: zUuid,
  title: zTitle,
  instruction: zInstruction,
  schedule: WriteScheduleSchema,
  timezone: zTimeZone,
  enabled: z.boolean(),
  notifications: z.boolean()
})

/** A create from the trusted renderer boundary (main adds `requestId`). */
export function matrixRoutineCreateInput(value: unknown): MatrixAgentRoutineCreate | null {
  const parsed = RoutineCreateInputSchema.safeParse(value)

  return parsed.success ? (parsed.data as MatrixAgentRoutineCreate) : null
}

const RoutineUpdateInputSchema = strictWireObject({
  principal: zUuid,
  routineId: zRoutineId,
  expectedRevision: zSafePositiveInt,
  title: zTitle,
  instruction: zInstruction,
  schedule: WriteScheduleSchema.nullable(),
  timezone: zTimeZone,
  enabled: z.boolean(),
  notifications: z.boolean()
})

export function matrixRoutineUpdateInput(value: unknown): MatrixAgentRoutineUpdate | null {
  const parsed = RoutineUpdateInputSchema.safeParse(value)

  return parsed.success ? (parsed.data as MatrixAgentRoutineUpdate) : null
}

const RoutineActionInputSchema = strictWireObject({
  principal: zUuid,
  routineId: zRoutineId,
  expectedRevision: zSafePositiveInt
})

export function matrixRoutineActionInput(value: unknown): MatrixAgentRoutineAction | null {
  const parsed = RoutineActionInputSchema.safeParse(value)

  return parsed.success ? parsed.data : null
}

/** The title the platform stores when the person does not name a routine: its first words. */
export function matrixRoutineTitle(instruction: string): string {
  const collapsed = instruction.replace(/\s+/gu, ' ').trim()
  const sentence = collapsed.split(/(?<=[.!?…])\s/u)[0] ?? collapsed
  const words = sentence.split(' ')
  const title = Array.from(words.slice(0, 8).join(' ')).slice(0, 120).join('').trim()

  return title || Array.from(collapsed).slice(0, 120).join('').trim()
}
