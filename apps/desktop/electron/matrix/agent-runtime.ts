/**
 * One agent's metadata and lightweight native state on this Mac under `AGENT_HOMES_CLOUD_ONLY = true`.
 * All assistant answering runs in the cloud; this class holds identity, roster metadata, home/placement
 * state, and model/readiness tracking for active desktop surfaces (profiles, voice, pages, cloud-exit).
 */
import type { AtumAssistantMark } from '../../shared/atum-agent-portability'
import type { MatrixIdentity, MatrixSnapshot } from '../../shared/matrix'
import type { MatrixConnectedModel, MatrixEffort, MatrixModelId } from '../../shared/matrix-models'
import type { EncryptedStore } from '../encrypted-store'

import type { MatrixAgentHire } from './agent-definition'
import type { MatrixAssistantSetupRetryCode } from './assistant-setup'
import type { MatrixReadinessMonitor } from './readiness'
import type { MatrixHostRole } from './sdk-host'
import { MatrixHermesTurnLock } from './turn-lock'

export interface MatrixTurnSlot {
  abort: AbortController
  pending: Promise<unknown>
  roomId?: string
  app?: { slug: string; id: string }
  activity?: MatrixSnapshot['hermesActivity']
  model?: MatrixModelId
  effort?: MatrixEffort
  setup?: true
}

/** Where an agent other than the default keeps its vault entries: every one of them, so
 * retiring it removes exactly its own. */
export const matrixAgentScope = (principal: string) => `${MATRIX_AGENT_SCOPES}${principal}:`

/** What every agent scope starts with: the default agent's removal keeps them all. */
export const MATRIX_AGENT_SCOPES = 'agent:'

export class MatrixAgentRuntime {
  store!: EncryptedStore
  invocation?: MatrixTurnSlot
  operation = false
  closed = false
  launchExclusionLogged?: string
  readonly lock = new MatrixHermesTurnLock()
  hermesHome?: { executorId: string; profiles: string; home: string }
  hosted?: { executorId: string; hosted: boolean }
  ownModel = false
  connectedModel?: MatrixConnectedModel
  identity?: MatrixIdentity
  agentPrincipal?: string
  readiness?: MatrixReadinessMonitor
  setup?: Promise<void>
  setupState?: MatrixSnapshot['assistantSetup']
  setupRetryAt?: number
  setupRetryCode?: MatrixAssistantSetupRetryCode
  reenrolling?: Promise<unknown>
  planSignIn = false
  signIns = 0
  reconnectRequired?: 'capped' | 'failed'
  carryHome?: string
  assistantId?: string
  name?: string
  title?: string
  mark?: AtumAssistantMark
  hire?: MatrixAgentHire
  avatarUrl: string | null = null
  matrixUser?: string

  constructor(
    readonly role: MatrixHostRole,
    readonly principal?: string
  ) {
    this.agentPrincipal = principal
  }

  get userId(): string | undefined {
    return this.identity?.userId ?? this.matrixUser
  }
}

export function matrixAgentQuiet(
  agent: MatrixAgentRuntime,
  app: { busy: boolean; closing: boolean; conversationPending: boolean }
): boolean {
  return !app.busy && !app.closing && !app.conversationPending && !agent.closed && !agent.invocation && !agent.operation
}

export function matrixAgentAtRest(
  agent: MatrixAgentRuntime,
  app: { busy: boolean; closing: boolean; conversationPending: boolean }
): boolean {
  return matrixAgentQuiet(agent, app) && !agent.lock.holder && !agent.lock.waiting
}
