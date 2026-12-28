import * as z from 'zod'

/**
 * Durable hand-off between two owned Atum agents.
 *
 * Matrix is only the transport and recovery log.  The target still claims the
 * ordinary invocation ledger and runs with its own executor, model grant and
 * Hermes home.  Nothing in this envelope grants Main or owner authority.
 */
export const MATRIX_AGENT_TASK_ROOM_TYPE = 'io.atum.agent_task.v1'
export const MATRIX_AGENT_TASK_KEY = 'io.atum.agent_task'
export const MATRIX_AGENT_TASK_START_TYPE = 'io.atum.agent_task.start.v1'
export const MATRIX_AGENT_TASK_COORDINATOR_TYPE = 'io.atum.agent_task.coordinator.v1'
export const MATRIX_AGENT_TASK_WATCH_ID = 'agent-task'

export const AGENT_TASK_TERMINAL_STATES = ['completed', 'failed', 'stopped', 'expired'] as const
export type AgentTaskTerminalState = (typeof AGENT_TASK_TERMINAL_STATES)[number]
export type AgentTaskState = 'pending' | 'accepted' | 'running' | AgentTaskTerminalState
export type AgentTaskMessageKind =
  | 'start'
  | 'accepted'
  | 'running'
  | 'completed'
  | 'failed'
  | 'stopped'
  | 'stop'
  | 'steer'

export interface AgentTaskBinding {
  v: 1
  taskId: string
  owner: string
  originPrincipal: string
  originUser: string
  targetPrincipal: string
  targetUser: string
  /** Main when the room was created. An owner-signed coordinator state event may supersede it. */
  mainPrincipal: string
  mainUser: string
  createdAt: number
  expiresAt: number
}

export interface AgentTaskCoordinator {
  v: 1
  taskId: string
  principal: string
  user: string
}

export interface AgentTaskMessage {
  v: 1
  taskId: string
  kind: AgentTaskMessageKind
  at: number
}

export interface AgentTaskEvent extends AgentTaskMessage {
  eventId: string
  sender: string
  body: string
  /** Homeserver ordering time. The sender-authored marker time is display metadata only. */
  serverAt?: number
}

export interface AgentTaskRoom {
  roomId: string
  binding: AgentTaskBinding
  startEventId?: string
  state: AgentTaskState
  updatedAt: number
  result?: string
}

/** A compact snapshot of the owner's active agent roster, used only for task-room invitation admission. */
export interface AgentTaskOwnedAgent {
  principal: string
  userId: string
}

export interface AgentTaskWatch {
  id: string
  ownerId: string
  agentPrincipal: string
  agentUserId: string
  /** An invitation is never joined unless its creating agent is in this authoritative roster snapshot. */
  ownedAgents?: readonly AgentTaskOwnedAgent[]
  since: number
}

export type AgentTaskRequest =
  | { operation: 'start'; target: string; prompt: string; timeoutMinutes?: number }
  | { operation: 'list' }
  | { operation: 'read'; taskId: string }
  | { operation: 'stop'; taskId: string }
  | { operation: 'steer'; taskId: string; text: string }

export type AgentTaskError = 'denied' | 'invalid' | 'missing' | 'unavailable'

export interface AgentTaskSummary {
  taskId: string
  originPrincipal: string
  originName: string
  targetPrincipal: string
  targetName: string
  state: AgentTaskState
  createdAt: number
  expiresAt: number
  updatedAt: number
  result?: string
  /** Delivery acknowledgement only; the target's status remains authoritative. */
  control?: 'stop_requested' | 'steer_sent'
}

export type AgentTaskResult =
  | { originPrincipal: string; originIsMain: boolean; task: AgentTaskSummary }
  | { originPrincipal: string; originIsMain: boolean; tasks: AgentTaskSummary[] }
  | { error: AgentTaskError }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu
const MATRIX_USER = /^@[^:\s]+:[^\s]+$/u
const MATRIX_EVENT = /^\$[!-~]+$/u
const MATRIX_ROOM = /^![!-~]+$/u
/** Keep one Matrix event comfortably below homeserver JSON/event overhead limits. */
export const AGENT_TASK_TEXT_MAX_BYTES = 40_000
export const AGENT_TASK_RESULT_MAX_BYTES = 32_768
const MAX_NAME_CHARS = 4_096

const utf8Encoder = new TextEncoder()

function text(value: unknown, maximum = AGENT_TASK_TEXT_MAX_BYTES): value is string {
  return typeof value === 'string' && value.trim().length > 0 && utf8Encoder.encode(value).byteLength <= maximum
}

function timestamp(value: unknown): value is number {
  return Number.isSafeInteger(value) && Number(value) >= 0
}

const zUuid = z.string().regex(UUID)
const zMatrixUser = z.string().regex(MATRIX_USER)
const zTimestamp = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER)
const zTaskText = z.custom<string>(val => text(val))
const zTaskMessageKind = z.enum(['start', 'accepted', 'running', 'completed', 'failed', 'stopped', 'stop', 'steer'])
const zTaskState = z.enum(['pending', 'accepted', 'running', 'completed', 'failed', 'stopped', 'expired'])
const zTaskError = z.enum(['denied', 'invalid', 'missing', 'unavailable'])
const zTaskEventId = z.string().max(1_024).regex(MATRIX_EVENT)

const AgentTaskRequestSchema = z.discriminatedUnion('operation', [
  z.strictObject({
    operation: z.literal('list'),
    request_id: z.unknown().optional(),
    turn_id: z.unknown().optional()
  }),
  z.strictObject({
    operation: z.literal('start'),
    target: zUuid,
    prompt: zTaskText,
    timeoutMinutes: z.number().int().min(1).max(30).optional(),
    request_id: z.unknown().optional(),
    turn_id: z.unknown().optional()
  }),
  z.strictObject({
    operation: z.literal('read'),
    taskId: zUuid,
    text: z.undefined().optional(),
    request_id: z.unknown().optional(),
    turn_id: z.unknown().optional()
  }),
  z.strictObject({
    operation: z.literal('stop'),
    taskId: zUuid,
    text: z.undefined().optional(),
    request_id: z.unknown().optional(),
    turn_id: z.unknown().optional()
  }),
  z.strictObject({
    operation: z.literal('steer'),
    taskId: zUuid,
    text: zTaskText,
    request_id: z.unknown().optional(),
    turn_id: z.unknown().optional()
  })
])

/** Model-facing request validation at the native/controller boundary. */
export function agentTaskRequest(value: unknown): AgentTaskRequest | undefined {
  const parsed = AgentTaskRequestSchema.safeParse(value)

  if (!parsed.success) {
    return undefined
  }

  const row = parsed.data

  switch (row.operation) {
    case 'list':
      return { operation: 'list' }
    case 'start':
      return {
        operation: 'start',
        target: row.target,
        prompt: row.prompt,
        ...(row.timeoutMinutes === undefined ? {} : { timeoutMinutes: row.timeoutMinutes })
      }
    case 'steer':
      return { operation: 'steer', taskId: row.taskId, text: row.text }
    case 'read':
    case 'stop':
      return { operation: row.operation, taskId: row.taskId }
  }
}

const AgentTaskBindingWireSchema = z
  .strictObject({
    v: z.literal(1),
    task_id: zUuid,
    owner: zMatrixUser,
    origin_principal: zUuid,
    origin_user: zMatrixUser,
    target_principal: zUuid,
    target_user: zMatrixUser,
    main_principal: zUuid,
    main_user: zMatrixUser,
    created_at: zTimestamp,
    expires_at: zTimestamp
  })
  .refine(
    row =>
      row.expires_at > row.created_at &&
      row.expires_at - row.created_at <= 30 * 60_000 &&
      row.origin_principal !== row.target_principal &&
      row.origin_user !== row.target_user
  )

/** Strict immutable room binding from m.room.create. */
export function agentTaskBinding(value: unknown): AgentTaskBinding | undefined {
  const parsed = AgentTaskBindingWireSchema.safeParse(value)

  if (!parsed.success) {
    return undefined
  }

  const row = parsed.data

  return {
    v: 1,
    taskId: row.task_id,
    owner: row.owner,
    originPrincipal: row.origin_principal,
    originUser: row.origin_user,
    targetPrincipal: row.target_principal,
    targetUser: row.target_user,
    mainPrincipal: row.main_principal,
    mainUser: row.main_user,
    createdAt: row.created_at,
    expiresAt: row.expires_at
  }
}

export function agentTaskBindingWire(value: AgentTaskBinding): Record<string, unknown> {
  const valid = agentTaskBinding({
    v: 1,
    task_id: value.taskId,
    owner: value.owner,
    origin_principal: value.originPrincipal,
    origin_user: value.originUser,
    target_principal: value.targetPrincipal,
    target_user: value.targetUser,
    main_principal: value.mainPrincipal,
    main_user: value.mainUser,
    created_at: value.createdAt,
    expires_at: value.expiresAt
  })

  if (!valid) {throw new Error('matrix_agent_task_invalid')}

  return {
    v: 1,
    task_id: valid.taskId,
    owner: valid.owner,
    origin_principal: valid.originPrincipal,
    origin_user: valid.originUser,
    target_principal: valid.targetPrincipal,
    target_user: valid.targetUser,
    main_principal: valid.mainPrincipal,
    main_user: valid.mainUser,
    created_at: valid.createdAt,
    expires_at: valid.expiresAt
  }
}

const AgentTaskMessageWireSchema = z.strictObject({
  v: z.literal(1),
  task_id: zUuid,
  kind: zTaskMessageKind,
  at: zTimestamp
})

/** Strict io.atum.agent_task message envelope; its words stay in the normal Matrix body. */
export function agentTaskMessage(value: unknown): AgentTaskMessage | undefined {
  const parsed = AgentTaskMessageWireSchema.safeParse(value)

  return parsed.success
    ? { v: 1, taskId: parsed.data.task_id, kind: parsed.data.kind, at: parsed.data.at }
    : undefined
}

export function agentTaskMessageWire(taskId: string, kind: AgentTaskMessageKind, at: number): Record<string, unknown> {
  const value = agentTaskMessage({ v: 1, task_id: taskId, kind, at })

  if (!value) {throw new Error('matrix_agent_task_invalid')}

  return { v: 1, task_id: value.taskId, kind: value.kind, at: value.at }
}

/** Sender role for a task message. Current Main authority is rechecked outside Matrix. */
export function agentTaskMessageSender(binding: AgentTaskBinding, event: Pick<AgentTaskEvent, 'kind' | 'sender'>): boolean {
  if (event.kind === 'start') {return event.sender === binding.originUser}
  if (event.kind === 'stop' || event.kind === 'steer') {
    return event.sender === binding.originUser || event.sender === binding.mainUser
  }
  return event.sender === binding.targetUser
}

/** A task result is one Matrix message so list/read always returns the whole published result. */
export function agentTaskResultText(value: string): string {
  const encoder = new TextEncoder()
  if (encoder.encode(value).byteLength <= AGENT_TASK_RESULT_MAX_BYTES) {return value}

  const suffix = '…'
  let bytes = encoder.encode(suffix).byteLength
  const kept: string[] = []
  for (const character of value) {
    const size = encoder.encode(character).byteLength
    if (bytes + size > AGENT_TASK_RESULT_MAX_BYTES) {break}
    kept.push(character)
    bytes += size
  }
  return kept.join('') + suffix
}

export function agentTaskState(events: readonly AgentTaskEvent[], expiresAt: number, now = Date.now()): Pick<AgentTaskRoom, 'startEventId' | 'state' | 'updatedAt' | 'result'> {
  const ordered = events
    .filter(event => MATRIX_EVENT.test(event.eventId) && text(event.body) && timestamp(event.at))
    .sort((a, b) => (a.serverAt ?? a.at) - (b.serverAt ?? b.at) || a.eventId.localeCompare(b.eventId))
  const startIndex = ordered.findIndex(event => event.kind === 'start')
  const start = startIndex < 0 ? undefined : ordered[startIndex]
  // Status and control events cannot create a task.  Ignore anything ordered before the
  // authenticated start marker; a homeserver or stale room history must not be able to make an
  // unstarted task look accepted, running, or terminal.
  const lifecycle = startIndex < 0 ? [] : ordered.slice(startIndex)
  let state: AgentTaskState = 'pending'
  let result: string | undefined
  let updatedAt = start ? (start.serverAt ?? start.at) : 0

  for (const event of lifecycle) {
    if (AGENT_TASK_TERMINAL_STATES.includes(state as AgentTaskTerminalState)) {break}
    if (event.kind === 'accepted' && state === 'pending') {state = 'accepted'}
    else if (event.kind === 'running' && (state === 'pending' || state === 'accepted')) {state = 'running'}
    else if (event.kind === 'completed' || event.kind === 'failed' || event.kind === 'stopped') {
      state = event.kind
      result = event.body
    }
    updatedAt = Math.max(updatedAt, event.serverAt ?? event.at)
  }

  if (!AGENT_TASK_TERMINAL_STATES.includes(state as AgentTaskTerminalState) && now >= expiresAt) {
    state = 'expired'
    updatedAt = Math.max(updatedAt, expiresAt)
  }

  return {
    ...(start ? { startEventId: start.eventId } : {}),
    state,
    updatedAt,
    ...(result === undefined ? {} : { result })
  }
}

export function agentTaskRoomId(value: unknown): value is string {
  return typeof value === 'string' && MATRIX_ROOM.test(value) && value.length <= 1_024
}

export function agentTaskEventId(value: unknown): value is string {
  return typeof value === 'string' && MATRIX_EVENT.test(value) && value.length <= 1_024
}

const AgentTaskStartPointerSchema = z.strictObject({
  v: z.literal(1),
  task_id: zUuid,
  event_id: zTaskEventId
})

/** Immutable recovery pointer stored as room state after the start message is accepted. */
export function agentTaskStartPointer(value: unknown): { taskId: string; eventId: string } | undefined {
  const parsed = AgentTaskStartPointerSchema.safeParse(value)

  return parsed.success ? { taskId: parsed.data.task_id, eventId: parsed.data.event_id } : undefined
}

const AgentTaskCoordinatorWireSchema = z.strictObject({
  v: z.literal(1),
  task_id: zUuid,
  principal: zUuid,
  user: zMatrixUser
})

/** Current Main for an existing task, written only by the owner account in room state. */
export function agentTaskCoordinator(value: unknown): AgentTaskCoordinator | undefined {
  const parsed = AgentTaskCoordinatorWireSchema.safeParse(value)

  return parsed.success
    ? { v: 1, taskId: parsed.data.task_id, principal: parsed.data.principal, user: parsed.data.user }
    : undefined
}

export function agentTaskCoordinatorWire(value: AgentTaskCoordinator): Record<string, unknown> {
  const coordinator = agentTaskCoordinator({
    v: 1,
    task_id: value.taskId,
    principal: value.principal,
    user: value.user
  })

  if (!coordinator) {throw new Error('matrix_agent_task_invalid')}

  return {
    v: 1,
    task_id: coordinator.taskId,
    principal: coordinator.principal,
    user: coordinator.user
  }
}

/** Apply the owner's current-Main pointer without mutating the immutable creation record. */
export function agentTaskCoordinatedBinding(
  binding: AgentTaskBinding,
  coordinator: AgentTaskCoordinator | undefined
): AgentTaskBinding | undefined {
  if (!coordinator) {return binding}
  if (coordinator.taskId !== binding.taskId) {return undefined}

  return { ...binding, mainPrincipal: coordinator.principal, mainUser: coordinator.user }
}

const AgentTaskSummarySchema = z
  .strictObject({
    taskId: zUuid,
    originPrincipal: zUuid,
    originName: z.string().max(MAX_NAME_CHARS),
    targetPrincipal: zUuid,
    targetName: z.string().max(MAX_NAME_CHARS),
    state: zTaskState,
    createdAt: zTimestamp,
    expiresAt: zTimestamp,
    updatedAt: zTimestamp,
    result: z
      .string()
      .refine(val => utf8Encoder.encode(val).byteLength <= AGENT_TASK_RESULT_MAX_BYTES)
      .optional(),
    control: z.enum(['stop_requested', 'steer_sent']).optional()
  })
  .refine(row => row.expiresAt > row.createdAt && row.expiresAt - row.createdAt <= 30 * 60_000)

const AgentTaskResultSchema = z.union([
  z.strictObject({ error: zTaskError }),
  z.strictObject({
    originPrincipal: zUuid,
    originIsMain: z.boolean(),
    task: AgentTaskSummarySchema,
    tasks: z.undefined().optional()
  }),
  z.strictObject({
    originPrincipal: zUuid,
    originIsMain: z.boolean(),
    tasks: z.array(AgentTaskSummarySchema).max(100),
    task: z.undefined().optional()
  })
])

/** Validate model-facing task results before they return to Hermes. */
export function agentTaskResult(value: unknown): AgentTaskResult | undefined {
  const parsed = AgentTaskResultSchema.safeParse(value)

  if (!parsed.success) {
    return undefined
  }

  const data = parsed.data

  if ('error' in data) {
    return { error: data.error }
  }

  if ('task' in data && data.task !== undefined) {
    return { originPrincipal: data.originPrincipal, originIsMain: data.originIsMain, task: data.task }
  }

  return { originPrincipal: data.originPrincipal, originIsMain: data.originIsMain, tasks: data.tasks! }
}
