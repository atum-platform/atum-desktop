/**
 * Partner-app dispatch and invocation contracts retained for `enrollment.ts`, `account.ts`, and
 * the private-overlay group-floor canonical proof (`electron/matrix/groups/canonical-proof.mjs`).
 * Production assistant answering runs in `packages/cloud-controller` under `AGENT_HOMES_CLOUD_ONLY = true`.
 */
import { createHash } from 'node:crypto'

import {
  type MatrixAppBinding,
  type MatrixAppEnrollmentIdentity,
  type MatrixEnrollmentIdentity,
  type MatrixIdentity,
  type MatrixInvocationMessage,
  type MatrixInvocationResult,
  type MatrixInvocationWatch,
  matrixOwnerWireType,
  matrixRoomTextTooLong,
  type MatrixSdkCommand
} from '../../shared/matrix'
import { matrixAnswerParts, matrixAnswerPartTransaction } from '../../shared/matrix-answer-parts'
import type { MatrixGroupMode } from '../../shared/matrix-group-room'
import { classifyGroupTrigger, DAILY_TURNS_DEFAULT } from '../../shared/room-participation'
import type { GroupRecentRead } from '../../shared/room-participation/recent'
import type { GroupParticipation } from '../../shared/room-participation/runtime'
import type { EncryptedStore } from '../encrypted-store'

import { withoutMatrixExpiry } from './enrollment'
import { matrixGroupRecentPrompt } from './groups/recent'
import type { LocalInvocationRecords } from './local-authority'
import { type MatrixTurnResume, matrixTurnResume } from './turn-effects'

export interface MatrixAppTurn {
  text: string
  mentionedUserIds: string[]
  invocationId: string
  signal: AbortSignal
  deadlineAt: number
}

export interface MatrixGrant {
  invocationId: string
  state: 'claimed' | 'dispatched' | 'completed'
  expiresAt: number
  transactionId?: string
  publishedEvent?: string
  resume?: MatrixTurnResume
}

export function matrixInvocationRequestHash(message: MatrixInvocationMessage): string {
  const file = message.content.attachment

  if (message.content.chain) {
    return createHash('sha256')
      .update(
        JSON.stringify([
          'group-chain-v1',
          message.content.body,
          message.content.chain,
          message.content.mentionedUserIds ?? [],
          message.content.replyTo
        ])
      )
      .digest('hex')
  }

  return createHash('sha256')
    .update(file ? JSON.stringify([message.content.msgtype, message.content.body, file.name, file.fingerprint]) : message.content.body)
    .digest('hex')
}

export function matrixConversationKey(
  agent: Pick<MatrixEnrollmentIdentity, 'issuer' | 'principal' | 'agentPrincipal' | 'executorId' | 'deviceId'>,
  human: MatrixIdentity,
  roomId: string,
  storeTaskId?: string,
  group?: MatrixGroupMode | { mode: MatrixGroupMode; audience?: readonly string[]; chain?: unknown },
  petSurface = false,
  profile?: 'first_learning'
): string {
  const turn = typeof group === 'string' ? { mode: group } : group
  const audience = turn?.mode === 'shared' && turn.audience ? [...new Set(turn.audience)].sort() : undefined

  return `matrix-conversation-${createHash('sha256')
    .update(
      JSON.stringify([
        agent.issuer,
        agent.principal,
        agent.agentPrincipal,
        agent.executorId,
        agent.deviceId,
        human.userId,
        human.deviceId,
        roomId,
        ...(storeTaskId ? [storeTaskId] : []),
        ...(petSurface && !turn && !storeTaskId ? [{ petSurface: true }] : []),
        ...(profile ? [{ profile }] : []),
        ...(turn
          ? [
              audience ? { group: turn.mode, audience } : { group: turn.mode },
              ...('chain' in turn && turn.chain ? [{ replyOnly: true }] : [])
            ]
          : [])
      ])
    )
    .digest('hex')}`
}

export function matrixGrant(
  value: unknown,
  expected: {
    agent: Pick<MatrixEnrollmentIdentity, 'principal' | 'agentPrincipal' | 'deviceId'>
    binding: Record<string, unknown>
    capability: 'app-turn' | 'local-hermes-turn'
    appBinding?: MatrixAppBinding
    invocationId?: string
  }
): MatrixGrant {
  const grant = value as MatrixGrant & Record<string, unknown>

  if (
    grant?.owner !== expected.agent.principal ||
    grant.payer !== expected.agent.principal ||
    grant.capability !== expected.capability ||
    (expected.appBinding && Object.entries(expected.appBinding).some(([key, want]) => grant[key] !== want)) ||
    grant.agentPrincipal !== expected.agent.agentPrincipal ||
    grant.agentDevice !== expected.agent.deviceId ||
    Object.entries(expected.binding).some(([key, want]) => grant[key] !== want) ||
    typeof grant.invocationId !== 'string' ||
    !/^[\da-f-]{36}$/i.test(grant.invocationId) ||
    (expected.invocationId !== undefined && grant.invocationId !== expected.invocationId) ||
    !['claimed', 'dispatched', 'completed'].includes(grant.state) ||
    !Number.isFinite(grant.expiresAt) ||
    (grant.transactionId != null && !/^[\da-f-]{36}$/i.test(grant.transactionId)) ||
    (grant.publishedEvent != null &&
      (typeof grant.publishedEvent !== 'string' || !grant.publishedEvent.startsWith('$')))
  ) {
    throw new Error('matrix_invocation_invalid')
  }

  grant.resume = matrixTurnResume(grant.resume)

  return grant
}

export interface MatrixHermesInvocationDeps {
  context(): { human: MatrixIdentity; agent: MatrixEnrollmentIdentity }
  store: EncryptedStore
  watch?: MatrixInvocationWatch
  local?: { records: LocalInvocationRecords; lease: { notBefore: number; turnLimitMs?: number } | null }
  group?: ({ mode: MatrixGroupMode; audience?: readonly string[]; recent?: GroupRecentRead } & Partial<GroupParticipation>)
  groupLease?: { leaseToken: string }
  groupRevalidate?: () => Promise<void>
  groupClaimed?: (invocationId: string) => Promise<void>
  read(command: MatrixSdkCommand, timeoutMs?: number): Promise<unknown>
  authorize(input: Record<string, unknown>): Promise<unknown>
  confirm(body: string, attachmentName?: string): Promise<boolean>
  prepare(input: { owner: string; executorId: string; signal: AbortSignal }): Promise<boolean>
  execute(input: {
    owner: string
    executorId: string
    invocationId: string
    conversationKey: string
    text: string
    signal: AbortSignal
    deadlineAt: number
  }): Promise<{ text: string; storedSession: string }>
}

/**
 * Canonical invocation harness preserved for `electron/matrix/groups/canonical-proof.mjs`.
 */
export async function invokeMatrixHermes(
  deps: MatrixHermesInvocationDeps,
  input: { roomId: string; eventId: string },
  signal: AbortSignal
): Promise<MatrixInvocationResult> {
  const target = { roomId: input.roomId, eventId: input.eventId }
  const context = structuredClone(deps.context())
  const stable = (value: { human: MatrixIdentity; agent: MatrixEnrollmentIdentity }) =>
    JSON.stringify({ ...value, agent: withoutMatrixExpiry(value.agent) })
  const started = stable(context)

  const live = () => {
    signal.throwIfAborted()
    const current = deps.context()

    if (stable(current) !== started || current.agent.expiresAt <= Date.now()) {
      throw new Error('matrix_invocation_cancelled')
    }

    if (
      deps.watch &&
      (Date.now() >= deps.watch.until ||
        target.roomId !== deps.watch.roomId ||
        context.human.userId !== deps.watch.sender.userId ||
        context.human.deviceId !== deps.watch.sender.deviceId)
    ) {
      throw new Error('matrix_invocation_cancelled')
    }
  }

  live()
  const message = (await deps.read({ kind: 'readInvocation', ...target })) as MatrixInvocationMessage
  live()

  if (
    message?.roomId !== target.roomId ||
    message.eventId !== target.eventId ||
    message.sender !== context.human.userId ||
    message.senderVerified !== true ||
    typeof message.content?.body !== 'string'
  ) {
    throw new Error('matrix_invocation_untrusted')
  }

  const binding = {
    ...target,
    executorId: context.agent.executorId,
    senderDevice: message.senderDevice,
    requestHash: matrixInvocationRequestHash(message)
  }

  const outcomeKey = `matrix-outcome-${createHash('sha256')
    .update(
      JSON.stringify([
        context.agent.issuer,
        context.agent.principal,
        context.agent.agentPrincipal,
        context.agent.executorId,
        context.agent.deviceId,
        target.roomId,
        target.eventId,
        binding.requestHash
      ])
    )
    .digest('hex')}`

  const savedRaw = deps.store.getItem(outcomeKey)
  let saved = savedRaw ? (JSON.parse(savedRaw) as { invocationId: string; text: string; publishedEvent?: string }) : undefined

  if (saved?.publishedEvent) {
    return { state: 'published', eventId: saved.publishedEvent }
  }

  const canonicalGroup = Boolean(deps.group && deps.groupLease)
  const records = deps.local?.records
  const route = records ? records.route(target.roomId, target.eventId) : null
  const lease = deps.local?.lease ?? null

  if (!saved && deps.group) {
    const kind = classifyGroupTrigger({
      ownerUserId: context.human.userId,
      agentUserId: context.agent.userId,
      senderUserId: message.sender,
      senderVerified: message.senderVerified,
      roomMode: deps.group.mode,
      mode:
        deps.group.mode === 'shared' && deps.group.participation === 'joins'
          ? 'addressed'
          : (deps.group.participation ?? 'addressed'),
      ownAgentIds: deps.group.ownAgentIds ?? [context.agent.userId],
      mentions: message.content.mentionedUserIds ?? [],
      eventKind: 'text'
    })

    if (kind === 'none' && !deps.group.chain) {
      return { state: 'ignored' }
    }

    await deps.groupRevalidate?.()
  }

  if (!saved && !(await deps.prepare({ owner: context.agent.principal, executorId: context.agent.executorId, signal }))) {
    live()

    return { state: 'setup_required' }
  }

  live()

  if (!saved && !deps.watch && !(await deps.confirm(message.content.body))) {
    return { state: 'cancelled' }
  }

  live()

  const useLocal =
    Boolean(records) &&
    !canonicalGroup &&
    (route === 'local' || (route === null && lease !== null && Number.isFinite(message.timestamp) && message.timestamp! >= lease.notBefore))

  const authorize = (body: Record<string, unknown>) => {
    if (useLocal && records) {
      return records.authorize(body, lease !== null)
    }

    if (records && route === null) {
      records.markPlatform(target.roomId, target.eventId)
    }

    return deps.authorize(body)
  }

  const request = async (operation: string, invocationId?: string, publishedEvent?: string): Promise<MatrixGrant> => {
    live()
    const raw = await authorize({
      ...binding,
      operation,
      ...(canonicalGroup && !useLocal
        ? {
            group: {
              mode: deps.group!.mode,
              dailyTurns: deps.group!.dailyTurns ?? DAILY_TURNS_DEFAULT,
              ...(deps.group!.chain ? { chain: deps.group!.chain } : {})
            },
            protocol: 2,
            admission: 'automatic',
            leaseToken: deps.groupLease!.leaseToken
          }
        : {}),
      ...(invocationId ? { invocationId } : {}),
      ...(publishedEvent ? { publishedEvent } : {})
    })
    live()

    return matrixGrant(raw, {
      agent: context.agent,
      binding,
      capability: 'local-hermes-turn',
      invocationId
    })
  }

  let grant = await request('claim')

  if (grant.publishedEvent) {
    return { state: 'published', eventId: grant.publishedEvent }
  }

  if (!saved) {
    if (grant.state !== 'claimed') {
      return { state: 'unknown' }
    }

    if (canonicalGroup) {
      await deps.groupClaimed?.(grant.invocationId).catch(() => undefined)
      live()
    }

    grant = await request('dispatch', grant.invocationId)

    if (grant.state !== 'dispatched' || grant.expiresAt <= Date.now()) {
      return { state: 'unknown' }
    }

    const prompt = deps.group
      ? matrixGroupRecentPrompt({
          text: message.content.body,
          mode: deps.group.mode,
          ...(deps.group.recent ? { recent: deps.group.recent } : {})
        })
      : message.content.body

    const conversationKey = matrixConversationKey(context.agent, context.human, target.roomId, undefined, deps.group)
    const executed = await deps.execute({
      owner: context.agent.principal,
      executorId: context.agent.executorId,
      invocationId: grant.invocationId,
      conversationKey,
      text: prompt,
      signal,
      deadlineAt: grant.expiresAt
    })

    saved = { invocationId: grant.invocationId, text: executed.text }
    deps.store.setItem(outcomeKey, JSON.stringify(saved))
  }

  const completed = await request('complete', saved.invocationId)

  if (completed.publishedEvent) {
    deps.store.setItem(outcomeKey, JSON.stringify({ ...saved, publishedEvent: completed.publishedEvent }))

    return { state: 'published', eventId: completed.publishedEvent }
  }

  const eventId = (await deps.read({
    kind: 'publishResult',
    ...target,
    body: saved.text,
    invocationId: saved.invocationId,
    transactionId: completed.transactionId ?? saved.invocationId
  })) as string

  if (typeof eventId !== 'string' || !eventId.startsWith('$')) {
    throw new Error('matrix_outcome_invalid')
  }

  deps.store.setItem(outcomeKey, JSON.stringify({ ...saved, publishedEvent: eventId }))
  await request('published', saved.invocationId, eventId).catch(() => undefined)

  return { state: 'published', eventId }
}

interface AppDependencies {
  context(): { human: MatrixIdentity; agent: MatrixAppEnrollmentIdentity }
  read(command: MatrixSdkCommand, timeoutMs?: number): Promise<unknown>
  authorize(input: Record<string, unknown>): Promise<unknown>
  prepare(input: { owner: string; executorId: string; signal: AbortSignal }): Promise<boolean>
  confirm(text: string): Promise<boolean>
  execute(input: MatrixAppTurn): Promise<{ text: string }>
  store: EncryptedStore
  publicationOnly?: boolean
  sentHere?: string
  log?(line: string): void
}

interface AppOutcome {
  invocationId: string
  text: string
  publishedEvent?: string
  publishedParts?: string[]
}

/** Addressed partner apps use the platform dispatch fence independently of local assistant turns.
 * Preserve the encrypted outcome key and multipart transactions across desktop upgrades. */
export async function invokeMatrixApp(
  deps: AppDependencies,
  input: { roomId: string; eventId: string },
  signal: AbortSignal
): Promise<MatrixInvocationResult> {
  const target = { roomId: input.roomId, eventId: input.eventId }
  const context = structuredClone(deps.context())
  const app = context.agent
  const appBinding: MatrixAppBinding = {
    appId: app.appId,
    installationId: app.installationId,
    appVersionId: app.appVersionId,
    linkEpoch: app.linkEpoch
  }

  if (
    [appBinding.appId, appBinding.installationId, appBinding.appVersionId].some(
      value => typeof value !== 'string' || !/^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(value)
    ) ||
    !Number.isSafeInteger(appBinding.linkEpoch) ||
    appBinding.linkEpoch < 1 ||
    context.agent.userId === context.human.userId ||
    context.agent.agentPrincipal === context.agent.principal
  ) {
    throw new Error('matrix_invocation_invalid')
  }

  // A renewal of the agent's credential moves only its expiry (credential-renewal.ts): the
  // same executor, device and session, so a turn it overlaps goes on.
  const stable = (value: ReturnType<AppDependencies['context']>) => JSON.stringify({ ...value, agent: withoutMatrixExpiry(value.agent) })
  const started = stable(context)

  const live = () => {
    signal.throwIfAborted()
    const current = deps.context()

    if (stable(current) !== started || current.agent.expiresAt <= Date.now()) {
      throw new Error('matrix_invocation_cancelled')
    }
  }

  live()
  const message = structuredClone(await deps.read({ kind: 'readInvocation', ...target })) as MatrixInvocationMessage
  live()
  const plain = message?.wireType === 'm.room.message'

  if (
    !matrixOwnerWireType(message?.wireType) ||
    plain !== (message.roomPlain === true) ||
    message.sender !== context.human.userId ||
    !message.senderDevice || typeof message.senderDevice !== 'string' || message.senderDevice.length > 255 ||
    (!plain && message.senderDevice !== context.human.deviceId) ||
    message.senderVerified !== true ||
    message.roomId !== target.roomId ||
    message.eventId !== target.eventId ||
    typeof message.content?.body !== 'string' ||
    !message.content.body.length ||
    matrixRoomTextTooLong(message.content.body)
  ) {
    throw new Error('matrix_invocation_untrusted')
  }

  const mentions = message.content.mentionedUserIds

  if (
    message.content.invalidMentions ||
    message.related !== false ||
    message.content.replyTo !== undefined ||
    message.content.msgtype !== 'm.text' ||
    message.content.attachment !== undefined ||
    'taskFiles' in message.content ||
    message.content.invalidTaskFiles ||
    !Array.isArray(mentions) ||
    !mentions.includes(app.userId)
  ) {
    return { state: 'ignored' }
  }

  const mentionedUserIds = [...new Set(mentions)].sort()

  const binding = {
    ...target,
    executorId: app.executorId,
    senderDevice: message.senderDevice,
    requestHash: createHash('sha256')
      .update(JSON.stringify(['app-text-v1', message.content.body, mentionedUserIds]))
      .digest('hex')
  }

  const key = `matrix-outcome-${createHash('sha256')
    .update(
      JSON.stringify([
        context.agent.issuer,
        context.agent.principal,
        context.agent.agentPrincipal,
        context.agent.deviceId,
        binding,
        appBinding
      ])
    )
    .digest('hex')}`

  const raw = deps.store.getItem(key)

  if (deps.store.failureCode()) {
    throw new Error('matrix_vault_unavailable')
  }

  let outcome = raw ? (JSON.parse(raw) as AppOutcome) : undefined

  // A renderer-supplied retry is delivery of a saved result, never permission
  // to execute an old message (including after re-enrollment changes its key).
  if (deps.publicationOnly && !outcome) {
    return { state: 'ignored' }
  }

  if (message.content.turn !== undefined && !outcome) {
    return { state: 'ignored' }
  }

  if (plain) {
    if (deps.sentHere !== target.eventId) {
      throw new Error('matrix_invocation_untrusted')
    }

    deps.log?.('[Matrix] invocation wire=plain origin=here')
  }

  if (!outcome) {
    if (!(await deps.prepare({ owner: app.principal, executorId: app.executorId, signal }))) {
      return { state: 'setup_required' }
    }

    live()

    if (!(await deps.confirm(message.content.body))) {
      return { state: 'cancelled' }
    }
  }

  const request = async (operation: string, invocationId?: string, publishedEvent?: string) => {
    live()
    const value = await deps.authorize({
      ...binding,
      operation,
      ...(invocationId ? { invocationId } : {}),
      ...(publishedEvent ? { publishedEvent } : {})
    })

    live()

    return matrixGrant(value, { agent: app, binding, capability: 'app-turn', appBinding, invocationId })
  }

  let grant = await request('claim')

  if (outcome && (outcome.invocationId !== grant.invocationId || typeof outcome.text !== 'string' || !outcome.text)) {
    throw new Error('matrix_outcome_invalid')
  }

  if (grant.publishedEvent) {
    return { state: 'published', eventId: grant.publishedEvent }
  }

  if (!outcome) {
    if (grant.state !== 'claimed') {
      return { state: 'unknown' }
    }

    if (grant.expiresAt - Date.now() < 15_000) {
      return { state: 'expired' }
    }

    deps.store.assertEncryptionAvailable()
    grant = await request('dispatch', grant.invocationId)

    if (grant.state !== 'dispatched' || grant.expiresAt <= Date.now()) {
      return { state: 'unknown' }
    }

    const now = Date.now()
    const deadlineAt = Math.min(now + 90_000, grant.expiresAt, deps.context().agent.expiresAt)

    try {
      live()
      const result = await deps.execute({
        invocationId: grant.invocationId,
        text: message.content.forwarded ? `Forwarded message:\n${message.content.body}` : message.content.body,
        mentionedUserIds,
        deadlineAt,
        signal: AbortSignal.any([signal, AbortSignal.timeout(Math.max(0, deadlineAt - now))])
      })

      if (typeof result?.text !== 'string' || !result.text) {
        return { state: 'unknown' }
      }

      outcome = { text: result.text, invocationId: grant.invocationId }
      deps.store.setItem(key, JSON.stringify(outcome))
    } catch {
      // Dispatch was consumed. A missing result must never authorize another provider call.
      return { state: 'unknown' }
    }
  }

  try {
    grant = await request('complete', grant.invocationId)

    if (grant.state !== 'completed' || !grant.transactionId) {
      throw new Error('matrix_outcome_invalid')
    }

    live()
    const parts = matrixAnswerParts(outcome.text)

    while (outcome.publishedEvent === undefined) {
      const index = outcome.publishedParts?.length ?? 0

      // Every part is already posted (a record written by a build that split it otherwise).
      if (index > 0 && index >= parts.length) {
        outcome.publishedEvent = outcome.publishedParts!.at(-1)
        deps.store.setItem(key, JSON.stringify(outcome))

        break
      }

      const last = index >= parts.length - 1
      live()
      const eventId = (await deps.read({
        kind: 'publishResult',
        ...target,
        body: parts[index]!,
        app: true,
        invocationId: grant.invocationId,
        transactionId: grant.transactionId,
        ledger: true as const,
        ...(parts.length > 1
          ? {
              part: { index, count: parts.length },
              ...(index > 0 ? { matrixTransactionId: matrixAnswerPartTransaction(grant.transactionId, index) } : {})
            }
          : {})
      })) as string

      if (typeof eventId !== 'string' || !eventId.startsWith('$')) {
        throw new Error('matrix_outcome_invalid')
      }

      if (parts.length > 1) {
        outcome.publishedParts = [...(outcome.publishedParts ?? []), eventId]
      }

      if (last) {
        outcome.publishedEvent = eventId
      }

      deps.store.setItem(key, JSON.stringify(outcome))
      live()
    }

    if (typeof outcome.publishedEvent !== 'string' || !outcome.publishedEvent.startsWith('$')) {
      throw new Error('matrix_outcome_invalid')
    }

    deps.store.setItem(key, JSON.stringify(outcome))
    await request('published', grant.invocationId, outcome.publishedEvent)

    return { state: 'published', eventId: outcome.publishedEvent }
  } catch {
    return { state: 'publication_pending' }
  }
}
