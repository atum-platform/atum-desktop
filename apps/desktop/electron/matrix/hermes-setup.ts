import { z } from 'zod'

import type { MatrixHermesModel, MatrixHermesSetupResult } from '../../shared/matrix'
import { type MatrixConnectedModel, parseMatrixConnectedModel } from '../../shared/matrix-models'
import { matrixPlanSignInOffered } from '../../shared/matrix-provider-terms'
import { MATRIX_NARRATION_DISPLAY } from '../../shared/matrix-turn-style'
import { REQUIRED_SETUP_METHODS } from '../../shared/setup-methods'
import { ATUM_APPROVALS_DEFAULT_MODE } from '../atum-approval-default'

import type { MatrixHermesConnection } from './hermes-runtime'

export const MATRIX_HERMES_ENDPOINT = { id: 'matrix-local', name: 'Local executor model' } as const
export const MATRIX_MANAGED_ENDPOINT = { id: 'atum-gateway', name: 'Atum' } as const
export const MATRIX_MANAGED_CONTEXT_LENGTH = 1_000_000

const MATRIX_TITLES_OFF = { title_generation: { enabled: false } }
const MATRIX_COMPRESSION = { protect_first_n: 0 } as const
const MATRIX_ENDPOINT_OPTIONS = { replace_api_key: true, make_default: true, discover_models: false } as const
const LOOPBACK_HOSTS = new Set(['127.0.0.1', '[::1]', 'localhost'])

const modelSchema = z.object({
  baseUrl: z.string().max(2048),
  model: z.string().max(256).refine(v => v.trim().length > 0),
  apiKey: z.string().max(8192)
})

/** Native input boundary, not a provider catalog or a room-controlled endpoint. */
export function parseMatrixHermesModel(value: unknown): MatrixHermesModel {
  const parsed = modelSchema.safeParse(value)

  if (!parsed.success || /[\r\n\0]/.test(parsed.data.baseUrl + parsed.data.model + parsed.data.apiKey)) {
    throw new Error('matrix_setup_invalid')
  }

  let url: URL

  try {
    url = new URL(parsed.data.baseUrl)
  } catch {
    throw new Error('matrix_setup_invalid')
  }

  if (
    (url.protocol !== 'https:' && !(url.protocol === 'http:' && LOOPBACK_HOSTS.has(url.hostname))) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  ) {
    throw new Error('matrix_setup_invalid')
  }

  return { baseUrl: url.href.replace(/\/$/, ''), model: parsed.data.model.trim(), apiKey: parsed.data.apiKey.trim() }
}

export async function matrixHermesReadiness(
  connection: MatrixHermesConnection,
  signal: AbortSignal
): Promise<MatrixHermesSetupResult> {
  signal.throwIfAborted()
  const model = await connection.gateway.request<{ ok: boolean }>(REQUIRED_SETUP_METHODS.runtimeCheck, {}, 60_000, signal)
  signal.throwIfAborted()

  return { state: model?.ok === true ? 'ready' : 'model_required' }
}

export function configureMatrixHermes(
  connection: MatrixHermesConnection,
  value: MatrixHermesModel,
  signal: AbortSignal
): Promise<MatrixHermesSetupResult> {
  return configureEndpoint(connection, MATRIX_HERMES_ENDPOINT, parseMatrixHermesModel(value), signal)
}

export function configureMatrixManagedModel(
  connection: MatrixHermesConnection,
  proxy: { baseUrl: string; apiKey: string; model: string },
  signal: AbortSignal
): Promise<MatrixHermesSetupResult> {
  return configureEndpoint(connection, MATRIX_MANAGED_ENDPOINT, parseMatrixHermesModel(proxy), signal, {
    model: { context_length: MATRIX_MANAGED_CONTEXT_LENGTH }
  })
}

export const MATRIX_FULL_HERMES_CONFIG = {
  approvals: { mode: ATUM_APPROVALS_DEFAULT_MODE },
  compression: MATRIX_COMPRESSION,
  memory: { memory_enabled: true, user_profile_enabled: true },
  terminal: { home_mode: 'auto', auto_source_bashrc: true },
  display: MATRIX_NARRATION_DISPLAY,
  web: { backend: 'ddgs' }
} as const

export const MATRIX_MATRIX_TOOL_PROGRESS = {
  platforms: { matrix: { tool_progress: MATRIX_NARRATION_DISPLAY.platforms.matrix.tool_progress } }
} as const

export const MATRIX_MODEL_CHECK_WRITES = {
  endpoint: MATRIX_MANAGED_ENDPOINT,
  endpointOptions: MATRIX_ENDPOINT_OPTIONS,
  contextLength: MATRIX_MANAGED_CONTEXT_LENGTH,
  auxiliary: MATRIX_TITLES_OFF,
  compression: MATRIX_COMPRESSION,
  matrixToolProgress: MATRIX_MATRIX_TOOL_PROGRESS,
  full: MATRIX_FULL_HERMES_CONFIG
} as const

async function putConfig(connection: MatrixHermesConnection, config: Record<string, unknown>, signal: AbortSignal) {
  signal.throwIfAborted()
  await connection.api('/api/config', { config })
}

export function applyMatrixFullHermes(connection: MatrixHermesConnection, signal: AbortSignal) {
  return putConfig(connection, MATRIX_FULL_HERMES_CONFIG, signal)
}

const managedBaseConfig = (extra: Record<string, unknown> = {}) => ({
  auxiliary: MATRIX_TITLES_OFF,
  compression: MATRIX_COMPRESSION,
  display: MATRIX_MATRIX_TOOL_PROGRESS,
  ...extra
})

export function applyMatrixManagedDefaults(connection: MatrixHermesConnection, signal: AbortSignal, managed = true) {
  return putConfig(
    connection,
    managedBaseConfig(managed ? { model: { context_length: MATRIX_MANAGED_CONTEXT_LENGTH } } : {}),
    signal
  )
}

export async function prepareMatrixHermesModel(
  connection: MatrixHermesConnection,
  proxy: MatrixHermesModel,
  signal: AbortSignal
): Promise<{
  ownModel: boolean
  readiness: MatrixHermesSetupResult
  connected?: MatrixConnectedModel
  planSignIn?: string
}> {
  const value = await connection.gateway.request<{ config?: { model?: unknown } }>(
    REQUIRED_SETUP_METHODS.configGet,
    { key: 'full' },
    60_000,
    signal
  )
  signal.throwIfAborted()

  if (!value?.config || typeof value.config !== 'object') {
    throw new Error('matrix_setup_failed')
  }

  const model = value.config.model
  const provider = typeof model === 'object' && model !== null ? (model as { provider?: unknown }).provider : undefined

  if (provider !== undefined && typeof provider !== 'string') {
    throw new Error('matrix_setup_failed')
  }

  const selected = typeof provider === 'string' ? provider.trim().toLowerCase() : ''

  const explicitOwn =
    typeof model === 'string'
      ? Boolean(model.trim())
      : Boolean(selected && selected !== 'auto' && selected !== MATRIX_MANAGED_ENDPOINT.id)

  const readiness = await matrixHermesReadiness(connection, signal)

  if (readiness.state === 'model_required') {
    if (explicitOwn && !matrixPlanSignInOffered(selected)) {
      return { ownModel: true, readiness }
    }

    return { ownModel: false, readiness: await configureMatrixManagedModel(connection, proxy, signal) }
  }

  const ownModel = explicitOwn || selected !== MATRIX_MANAGED_ENDPOINT.id
  await applyMatrixManagedDefaults(connection, signal, !ownModel)

  const name = typeof model === 'object' && model !== null ? (model as { default?: unknown }).default : model
  const connected = ownModel ? parseMatrixConnectedModel({ provider: selected, model: name }) : undefined

  return {
    ownModel,
    readiness: await matrixHermesReadiness(connection, signal),
    ...(connected ? { connected } : {})
  }
}

async function configureEndpoint(
  connection: MatrixHermesConnection,
  endpoint: { id: string; name: string },
  model: MatrixHermesModel,
  signal: AbortSignal,
  extra: Record<string, unknown> = {}
): Promise<MatrixHermesSetupResult> {
  signal.throwIfAborted()
  await connection.api('/api/providers/custom-endpoints', {
    ...endpoint,
    base_url: model.baseUrl,
    model: model.model,
    api_key: model.apiKey,
    ...MATRIX_ENDPOINT_OPTIONS
  })
  await putConfig(connection, managedBaseConfig(extra), signal)

  return matrixHermesReadiness(connection, signal)
}

export function matrixSetupBlock(input: {
  setup: 'working' | 'failed' | 'action_required' | undefined
  planSignIn: boolean
  enrolled: boolean
}): 'plan_sign_in' | 'setup_failed' | undefined {
  if (input.setup === 'failed' && input.planSignIn && input.enrolled) { return 'plan_sign_in' }

  return input.setup === 'failed' || !input.enrolled ? 'setup_failed' : undefined
}

export function matrixAtumModelSwitchBlocked(input: {
  operation: boolean
  agentOperation: boolean
  domainOperation: boolean
  invocation: boolean
  signIn: boolean
  accountReady: boolean
  runtime: boolean
  managedModel: boolean
}): boolean {
  return (
    input.operation ||
    input.agentOperation ||
    input.domainOperation ||
    input.invocation ||
    input.signIn ||
    !input.accountReady ||
    !input.runtime ||
    !input.managedModel
  )
}

export function finishMatrixAtumModelSwitch(
  host: { planSignIn: boolean; readiness?: { recheck(): void } },
  ready: boolean
): void {
  if (!ready) { return }

  host.planSignIn = false
  host.readiness?.recheck()
}
