import { randomUUID } from 'node:crypto'

import { z } from 'zod'

import {
  connectionCatalogEntry,
  type ConnectionSurface,
  type PlanAcknowledgment,
  planStartDecision
} from '../../shared/connection-catalog'
import { type MatrixModelCapabilities, parseMatrixModelCapabilities } from '../../shared/matrix-model-choice'
import { type MatrixEffort, parseMatrixEffort } from '../../shared/matrix-models'
import type { MatrixPagesRequest } from '../../shared/matrix-pages'
import type {
  MatrixProviderConfirmation,
  MatrixProviderOAuthResult,
  MatrixProviderOAuthSession,
  MatrixProviderRow,
  MatrixProviderSnapshot,
  MatrixProviderWriteResult
} from '../../shared/matrix-provider-settings'
import { matrixPlanOnlyHidden, matrixPlanSignInOffered } from '../../shared/matrix-provider-terms'

import type { MatrixPagesForwardRequest } from './pages-bridge'
import {
  type MatrixSubscriptionAuthLifecycle,
  type MatrixSubscriptionCatalogPhase,
  matrixSubscriptionHttpStatus,
  matrixSubscriptionProviderStartOutcome,
  matrixSubscriptionRequestStatus
} from './subscription-auth-lifecycle'

const PREFIX = '/api/provider-settings/'
const PROFILE = '?profile=default'
const OPTIONS = '/api/model/options?profile=default&explicit_only=1&read_only=1&include_unconfigured=1'

/**
 * Known browser handoff shapes. Inventory is projected from the shared catalog;
 * every actual start separately checks the native surface and stored account consent.
 */
const KNOWN_FLOWS: Record<string, { flow: 'device_code'; origin: string; pathname: string }> = {
  'openai-codex': { flow: 'device_code', origin: 'https://auth.openai.com', pathname: '/codex/device' },
  'minimax-oauth': { flow: 'device_code', origin: 'https://api.minimax.io', pathname: '/oauth/verify' },
  'xai-oauth': { flow: 'device_code', origin: 'https://accounts.x.ai', pathname: '/oauth2/device' }
}

const FLOWS: Record<string, (typeof KNOWN_FLOWS)[string]> = Object.assign(
  Object.create(null),
  Object.fromEntries(Object.entries(KNOWN_FLOWS).filter(([provider]) => matrixPlanSignInOffered(provider)))
)

/**
 * The primary key a curated provider takes so subscription tokens (`ANTHROPIC_TOKEN`,
 * `CLAUDE_CODE_OAUTH_TOKEN`) are never misclassified as API keys in snapshot projection.
 */
const PRIMARY_KEYS: Record<string, string> = Object.assign(Object.create(null), {
  'openai-api': 'OPENAI_API_KEY',
  anthropic: 'ANTHROPIC_API_KEY',
  gemini: 'GOOGLE_API_KEY',
  openrouter: 'OPENROUTER_API_KEY',
  'opencode-go': 'OPENCODE_GO_API_KEY'
})

const PASS_THROUGH_ERRORS = new Set([
  'matrix_pages_request_forbidden',
  'matrix_pages_agent_unavailable',
  'pages_agent_busy',
  'matrix_provider_not_ready',
  'matrix_provider_response_invalid',
  'provider_terms_blocked'
])

function fail(code = 'matrix_provider_response_invalid'): never {
  throw new Error(code)
}

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

const zText = (max = 512) =>
  z.string().min(1).max(max).refine(v => v === v.trim() && !/[\p{Cc}]/u.test(v))

const zId = z.string().regex(/^[a-z0-9][a-z0-9_-]{0,199}$/)
const text = (value: unknown, max = 512): value is string => zText(max).safeParse(value).success
const id = (value: unknown): value is string => zId.safeParse(value).success

const RequestSchema = z.union([
  z.strictObject({ path: z.literal(`${PREFIX}snapshot`), method: z.literal('GET').optional() }),
  z.strictObject({
    path: z.literal(`${PREFIX}select`),
    method: z.literal('POST'),
    body: z.strictObject({ provider: zId, model: zText(1024) })
  }),
  z.strictObject({
    path: z.enum([`${PREFIX}oauth/start`, `${PREFIX}oauth/acknowledge`, `${PREFIX}oauth/disconnect`]),
    method: z.literal('POST'),
    body: z.strictObject({ provider: zId })
  }),
  z.strictObject({
    path: z.enum([`${PREFIX}oauth/poll`, `${PREFIX}oauth/cancel`]),
    method: z.literal('POST'),
    body: z.strictObject({ session: zText(100) })
  })
])

const OAuthStartResponseSchema = z.object({
  session_id: zText(128).pipe(z.string().regex(/^[A-Za-z0-9_-]+$/))
})

const OAuthStatusSchema = z.object({
  status: z.enum(['pending', 'approved', 'denied', 'expired', 'error', 'cancelled'])
})

const ExpensiveConfirmSchema = z.object({
  ok: z.literal(false),
  confirm_required: z.literal(true),
  scope: z.literal('main'),
  provider: z.string(),
  model: z.string(),
  confirm_message: zText(2048)
})

const SelectOkSchema = z.object({
  ok: z.literal(true),
  scope: z.literal('main'),
  provider: z.string(),
  model: zText(1024),
  stale_aux: z.array(z.unknown()).optional()
})

/**
 * The explicit levels each of one provider's listed models advertises. Only the level list
 * crosses the boundary, never the capability object's other fields (a fixture may carry
 * private metadata there). A model without an advertisement contributes no levels.
 */
function modelEfforts(entry: Record<string, unknown>, models: readonly string[]) {
  if (!record(entry.capabilities)) {
    return undefined
  }

  const efforts: Record<string, MatrixEffort[]> = {}

  for (const model of models) {
    const capability = entry.capabilities[model]

    if (!record(capability)) {
      continue
    }

    const parsed = parseMatrixModelCapabilities({
      id: model,
      displayName: model,
      efforts: capability.efforts
    })

    if (!parsed) {
      continue
    }

    efforts[model] = parsed.efforts.filter((level): level is MatrixEffort => Boolean(parseMatrixEffort(level)))
  }

  return Object.keys(efforts).length > 0 ? efforts : undefined
}

/** Reserve the whole synthetic namespace, including malformed near-matches. */
export function isMatrixProvidersRequest(path: unknown): boolean {
  return typeof path === 'string' && path.startsWith(PREFIX)
}

export interface MatrixPagesProvidersScopeDeps {
  /** Bound by native page resolution; no renderer acceptance/surface fields. */
  surface: ConnectionSurface
  readPlanAcknowledgment(provider: string): PlanAcknowledgment | undefined
  savePlanAcknowledgment(acknowledgment: PlanAcknowledgment): void
  today?(): string
  forward(request: MatrixPagesForwardRequest): Promise<unknown>
  isCurrent(): boolean
  confirm(confirmation: MatrixProviderConfirmation): boolean | Promise<boolean>
  openExternal(url: string): void | Promise<void>
  /** Cleanup-only capability pinned to the old runtime; never starts one. */
  cancelOAuth?(upstreamSessionId: string): Promise<void>
  /** Reconcile existing execution routing only after authoritative readback. */
  selected?(
    provider: string,
    model: string,
    reasoning?: boolean,
    capability?: MatrixModelCapabilities
  ): void | Promise<void>
  /** After a confirmed disconnect: forget what this adapter cannot reach (the account's
   * shared ChatGPT sign-in, hermes-runtime.ts `matrixAccountCodexScope`). */
  disconnected?(provider: string): void | Promise<void>
  /** A plan sign-in is waiting on this backend (`true`) or no longer is (`false`). */
  signingIn?(active: boolean): void
  /** A plan sign-in was approved and Hermes reads it back as connected. */
  signedIn?(provider: string): void
  /** Present only for the account-scoped ChatGPT start flow. */
  authLifecycle?(): MatrixSubscriptionAuthLifecycle | undefined
}

interface OAuthBinding {
  upstream: string
  provider: string
  flow: 'device_code'
}

/** One native hold per browser sign-in. Closing the page releases every hold, not only the last. */
export class MatrixPagesSignInHolds {
  private active = 0

  constructor(private readonly changed?: (active: boolean) => void) {}

  begin(): void {
    this.active += 1
    this.changed?.(true)
  }

  end(): void {
    if (this.active === 0) {
      return
    }

    this.active -= 1
    this.changed?.(false)
  }

  stop(): void {
    while (this.active > 0) {
      this.end()
    }
  }
}

/** Not a provider manager: this only projects and protects existing Hermes
 * routes in the selected runtime home. No renderer-selected profile or URL. */
export class MatrixPagesProvidersScope {
  private stopped = false
  private sessions = new Map<string, OAuthBinding>()
  /** Sign-ins that ended here before their backend confirmed it. They hold nothing;
   * `stop` still cancels them on the original runtime. */
  private orphans = new Set<OAuthBinding>()
  private writing = false
  private startingPlan: string | undefined
  private confirmedPlanStart: string | undefined
  private readonly signIns: MatrixPagesSignInHolds

  constructor(private readonly deps: MatrixPagesProvidersScopeDeps) {
    this.signIns = new MatrixPagesSignInHolds(deps.signingIn)
  }

  private current() {
    if (this.stopped || !this.deps.isCurrent()) {
      fail('matrix_pages_agent_unavailable')
    }
  }

  private async forward(request: MatrixPagesForwardRequest) {
    this.current()

    if (this.startingPlan) {
      this.assertPlanStart(this.startingPlan)
    }

    const response = await this.deps.forward(request)
    this.current()

    if (this.startingPlan) {
      this.assertPlanStart(this.startingPlan)
    }

    return response
  }

  private async confirmed(confirmation: MatrixProviderConfirmation) {
    this.current()
    const accepted = await this.deps.confirm(confirmation)
    this.current()

    return accepted
  }

  private today() {
    return this.deps.today?.() ?? new Date().toISOString().slice(0, 10)
  }

  private assertPlanStart(provider: string) {
    this.current()
    const acknowledgment = this.deps.readPlanAcknowledgment(provider)

    if (
      planStartDecision({
        provider,
        surface: this.deps.surface,
        trustedAcknowledgment: acknowledgment,
        today: this.today()
      }) !== 'allowed'
    ) {
      fail('provider_terms_blocked')
    }

    return acknowledgment
  }

  /** Consent is a separate native step: direct/forged starts without stored
   * consent fail before even reading the upstream catalog. No credential work. */
  private async acknowledgePlan(provider: string): Promise<MatrixProviderWriteResult> {
    this.confirmedPlanStart = undefined
    const entry = connectionCatalogEntry(provider, 'plan')
    const existing = this.deps.readPlanAcknowledgment(provider)

    const candidate: PlanAcknowledgment = {
      provider,
      policyVersion: entry?.policyVersion ?? '',
      acknowledgedAt: this.today()
    }

    const decision = (ack: PlanAcknowledgment | undefined) =>
      planStartDecision({ provider, surface: this.deps.surface, trustedAcknowledgment: ack, today: this.today() })

    // This candidate is only a preflight for showing consent, never OAuth admission.
    if (decision(candidate) !== 'allowed') {
      fail('provider_terms_blocked')
    }

    const acknowledgment = decision(existing) === 'allowed' && existing ? existing : candidate

    if (
      !(await this.confirmed({
        kind: 'provider-oauth',
        provider,
        ...(entry?.planSignIn === 'pending_approval' ? { planRisk: acknowledgment } : {})
      }))
    ) {
      this.deps.authLifecycle?.()?.nativeConsentResult('cancelled')

      return { status: 'cancelled' }
    }

    this.deps.authLifecycle?.()?.nativeConsentResult('accepted')

    if (decision(acknowledgment) !== 'allowed') {
      fail('provider_terms_blocked')
    }

    this.current()
    this.deps.savePlanAcknowledgment(acknowledgment)
    this.deps.authLifecycle?.()?.acknowledgmentPersisted()
    this.current()
    const stored = this.assertPlanStart(provider)
    // Reuse this exact native confirmation once, within this same page lifetime.
    this.confirmedPlanStart = JSON.stringify(stored)

    return { status: 'applied' }
  }

  private async snapshot(): Promise<MatrixProviderSnapshot> {
    const options = await this.catalogForward('model_options', { path: OPTIONS, method: 'GET' })
    const oauth = await this.catalogForward('oauth_catalog', { path: `/api/providers/oauth${PROFILE}`, method: 'GET' })
    const env = await this.catalogForward('environment', { path: `/api/env${PROFILE}`, method: 'GET' })
    const endpoints = await this.catalogForward('custom_endpoints', {
      path: `/api/providers/custom-endpoints${PROFILE}`,
      method: 'GET'
    })
    const info = await this.catalogForward('model_info', { path: `/api/model/info${PROFILE}`, method: 'GET' })

    return MatrixPagesProvidersScope.fromCatalog({ options, oauth, env, endpoints, info }, this.deps)
  }

  /** The dashboard and background refresh share all provider and effort rules. */
  static fromCatalog(
    catalog: unknown,
    deps: Pick<MatrixPagesProvidersScopeDeps, 'surface' | 'readPlanAcknowledgment'> = {
      surface: 'connections',
      readPlanAcknowledgment: () => undefined
    }
  ): MatrixProviderSnapshot {
    if (!record(catalog)) {fail()}
    const { options, oauth, env, endpoints, info } = catalog

    if (
      !record(options) ||
      !Array.isArray(options.providers) ||
      !record(oauth) ||
      !Array.isArray(oauth.providers) ||
      !record(env) ||
      !record(endpoints) ||
      !Array.isArray(endpoints.endpoints)
    ) {
      fail()
    }

    const rows = new Map<string, MatrixProviderRow>()
    const keyedProviders = new Set<string>()
    const endpointIds = new Set<string>()

    for (const entry of options.providers) {
      if (
        !record(entry) ||
        !id(entry.slug) ||
        !text(entry.name ?? entry.label ?? entry.slug) ||
        !Array.isArray(entry.models)
      ) {
        continue
      }

      const models = entry.models.filter((model): model is string => text(model, 1024)).slice(0, 2000)
      const efforts = modelEfforts(entry, models)

      rows.set(entry.slug, {
        id: entry.slug,
        name: String(entry.name ?? entry.label ?? entry.slug),
        ready: entry.authenticated === true && entry.slug !== 'nous',
        current: entry.is_current === true,
        models,
        keyAvailable: false,
        keySet: false,
        oauth: null,
        ...(efforts ? { efforts } : {})
      })
    }

    for (const entry of endpoints.endpoints) {
      if (!record(entry) || !id(entry.id) || !text(entry.name) || !Array.isArray(entry.models)) {
        continue
      }

      endpointIds.add(entry.id)
      const row = rows.get(entry.id)

      if (row) {
        row.ready = true
        row.name = entry.name
      } else {
        rows.set(entry.id, {
          id: entry.id,
          name: entry.name,
          ready: true,
          current: entry.is_current === true,
          models: entry.models.filter((model): model is string => text(model, 1024)).slice(0, 2000),
          keyAvailable: false,
          keySet: false,
          oauth: null
        })
      }
    }

    for (const [key, entry] of Object.entries(env)) {
      if (
        !/^[A-Z][A-Z0-9_]{0,199}$/.test(key) ||
        !record(entry) ||
        entry.category !== 'provider' ||
        entry.is_password !== true ||
        !id(entry.provider) ||
        entry.provider === 'nous'
      ) {
        continue
      }

      const row = rows.get(entry.provider)
      const preferred = PRIMARY_KEYS[entry.provider]

      if (!row || (preferred ? key !== preferred : entry.advanced === true) || keyedProviders.has(entry.provider)) {
        continue
      }

      keyedProviders.add(entry.provider)
      row.keyAvailable = true
      row.keySet = entry.is_set === true
    }

    for (const entry of oauth.providers) {
      if (
        !record(entry) ||
        !id(entry.id) ||
        !text(entry.name) ||
        !['pkce', 'device_code', 'external'].includes(String(entry.flow)) ||
        !record(entry.status)
      ) {
        continue
      }

      const row = rows.get(entry.id) ?? {
        id: entry.id,
        name: entry.name,
        ready: false,
        current: false,
        models: [],
        keyAvailable: false,
        keySet: false,
        oauth: null
      }

      row.oauth = {
        flow: entry.flow as 'pkce' | 'device_code' | 'external',
        connected: entry.status.logged_in === true,
        supported: Boolean(
          FLOWS[entry.id] &&
          FLOWS[entry.id].flow === entry.flow &&
          connectionCatalogEntry(entry.id, 'plan')?.surface === deps.surface
        ),
        disconnectable: entry.disconnectable === true && entry.id !== 'nous' && entry.flow !== 'external'
      }

      try {
        const acknowledgment = deps.readPlanAcknowledgment(entry.id)

        if (acknowledgment) {
          row.oauth.acknowledgment = {
            policyVersion: acknowledgment.policyVersion,
            acknowledgedAt: acknowledgment.acknowledgedAt
          }
        }
      } catch {
        // A broken consent record cannot break catalog reads; start/acknowledge still refuse it.
      }

      rows.set(entry.id, row)
    }

    // One safe connection kind per row: a local endpoint, a plan, or a key.
    for (const row of rows.values()) {
      if (endpointIds.has(row.id)) {
        row.kind = 'endpoint'
      } else if (row.oauth?.connected) {
        row.kind = 'plan'
      } else if (row.keySet) {
        row.kind = 'key'
      } else if (row.oauth) {
        row.kind = 'plan'
      }
    }

    const providerEntry = record(info)
      ? options.providers.find(entry => record(entry) && entry.slug === info.provider)
      : undefined

    const modelCapabilities =
      record(providerEntry) && record(providerEntry.capabilities) && record(info)
        ? providerEntry.capabilities[String(info.model)]
        : undefined

    const capability = record(info)
      ? parseMatrixModelCapabilities({
          id: info.model,
          displayName: info.model,
          efforts: record(modelCapabilities) ? modelCapabilities.efforts : undefined
        })
      : undefined

    const current =
      record(info) && text(info.provider) && text(info.model, 1024)
        ? {
            provider: info.provider,
            model: info.model,
            ...(record(info.capabilities) && typeof info.capabilities.supports_reasoning === 'boolean'
              ? { reasoning: info.capabilities.supports_reasoning }
              : {}),
            ...(capability
              ? { capability: { ...capability, efforts: capability.efforts.filter(level => level !== 'max') } }
              : {})
          }
        : null

    const providers = [...rows.values()].filter(
      row => !matrixPlanOnlyHidden(row.id) || row.current || row.oauth?.connected || current?.provider === row.id
    )

    return { providers, current }
  }

  private async catalogForward(phase: MatrixSubscriptionCatalogPhase, request: MatrixPagesForwardRequest) {
    const lifecycle = this.deps.authLifecycle?.()

    if (!lifecycle) {
      return this.forward(request)
    }

    const started = Date.now()
    lifecycle.catalogPhase(phase, 'begin', 0, 'pending')

    try {
      const result = await this.forward(request)
      lifecycle.catalogPhase(phase, 'ok', Date.now() - started, 'ok')

      return result
    } catch (error) {
      lifecycle.catalogPhase(phase, 'failed', Date.now() - started, matrixSubscriptionRequestStatus(error))
      throw error
    }
  }

  private async eligible(provider: string, model?: string) {
    const snapshot = await this.snapshot()
    const row = snapshot.providers.find(entry => entry.id === provider)

    if (!row || provider === 'nous' || (model !== undefined && (!row.ready || !row.models.includes(model)))) {
      fail('matrix_provider_not_ready')
    }

    return row
  }

  private binding(handle: string): OAuthBinding {
    const binding = this.sessions.get(handle)

    if (!binding) {
      fail('matrix_pages_request_forbidden')
    }

    return binding
  }

  private async cancelBinding(handle: string, binding: OAuthBinding) {
    try {
      const result = await this.forward({
        path: `/api/providers/oauth/sessions/${encodeURIComponent(binding.upstream)}${PROFILE}`,
        method: 'DELETE'
      })

      if (!record(result) || typeof result.ok !== 'boolean') {
        fail()
      }
    } catch (error) {
      this.orphans.add(binding)
      throw error
    } finally {
      this.release(handle)
    }

    return { status: 'cancelled' } as const
  }

  private async start(provider: string): Promise<MatrixProviderOAuthSession | MatrixProviderWriteResult> {
    const acknowledgment = this.assertPlanStart(provider)
    const alreadyConfirmed =
      this.confirmedPlanStart !== undefined && this.confirmedPlanStart === JSON.stringify(acknowledgment)

    this.confirmedPlanStart = undefined
    this.startingPlan = provider
    const row = await this.eligible(provider)

    if (!row.oauth?.supported || !FLOWS[provider] || this.sessions.size > 0) {
      fail('matrix_pages_request_forbidden')
    }

    if (
      !alreadyConfirmed &&
      !(await this.confirmed({
        kind: 'provider-oauth',
        provider,
        ...(connectionCatalogEntry(provider, 'plan')?.planSignIn === 'pending_approval' && acknowledgment
          ? { planRisk: acknowledgment }
          : {})
      }))
    ) {
      return { status: 'cancelled' }
    }

    this.assertPlanStart(provider)

    if (!(await this.eligible(provider)).oauth?.supported) {
      fail()
    }

    this.assertPlanStart(provider)
    const lifecycle = this.deps.authLifecycle?.()
    const dispatchStarted = Date.now()
    lifecycle?.providerStartDispatchBegin()
    let result: unknown

    try {
      result = await this.deps.forward({
        path: `/api/providers/oauth/${provider}/start${PROFILE}`,
        method: 'POST'
      })

      if (!OAuthStartResponseSchema.safeParse(result).success) {
        fail()
      }
    } catch (error) {
      lifecycle?.providerStartDispatchEnd(
        matrixSubscriptionProviderStartOutcome(error),
        Date.now() - dispatchStarted,
        matrixSubscriptionHttpStatus(error) ?? (record(result) ? 200 : undefined)
      )
      throw error
    }

    const rowResult = result as Record<string, unknown>
    const binding: OAuthBinding = {
      upstream: String(rowResult.session_id),
      provider,
      flow: FLOWS[provider].flow
    }

    const handle = randomUUID()
    this.sessions.set(handle, binding)
    this.signIns.begin()
    let dispatchEnded = false

    try {
      this.current()
      this.assertPlanStart(provider)

      const rawUrl = rowResult.verification_url

      if (!text(rawUrl, 8192)) {
        fail()
      }

      const url = new URL(rawUrl)
      const expected = FLOWS[provider]

      if (
        rowResult.flow !== binding.flow ||
        url.origin !== expected.origin ||
        url.pathname !== expected.pathname ||
        url.username ||
        url.password ||
        url.hash ||
        !text(rowResult.user_code, 128)
      ) {
        fail()
      }

      lifecycle?.providerStartDispatchEnd('code_ready', Date.now() - dispatchStarted, 200)
      dispatchEnded = true

      const expiresIn =
        typeof rowResult.expires_in === 'number' && Number.isFinite(rowResult.expires_in)
          ? Math.min(Math.max(rowResult.expires_in, 1), 900)
          : 900

      const pollInterval =
        typeof rowResult.poll_interval === 'number' && Number.isFinite(rowResult.poll_interval)
          ? Math.min(Math.max(rowResult.poll_interval, 2), 30)
          : 3

      this.current()
      const openStarted = Date.now()

      try {
        await this.deps.openExternal(url.href)
        lifecycle?.openExternalEnd('ok', Date.now() - openStarted)
      } catch (error) {
        lifecycle?.openExternalEnd('failed', Date.now() - openStarted)
        throw error
      }

      this.assertPlanStart(provider)

      return {
        status: 'pending',
        session: handle,
        provider,
        flow: binding.flow,
        expiresIn,
        pollInterval,
        userCode: String(rowResult.user_code)
      }
    } catch (error) {
      if (!dispatchEnded) {
        lifecycle?.providerStartDispatchEnd(
          matrixSubscriptionProviderStartOutcome(error),
          Date.now() - dispatchStarted,
          200
        )
      }

      this.release(handle)
      await this.cleanup(binding).catch(() => undefined)
      throw error
    }
  }

  /** Forget one sign-in and release exactly the native hold it acquired. */
  private release(handle: string) {
    if (this.sessions.delete(handle)) {
      this.signIns.end()
    }
  }

  /** A sign-in request this page could not deliver because its backend is gone or replaced. */
  private abandon(value: unknown) {
    const action = record(value) && typeof value.path === 'string' ? value.path.slice(PREFIX.length) : ''
    const handle = record(value) && record(value.body) ? value.body.session : undefined
    const binding = typeof handle === 'string' ? this.sessions.get(handle) : undefined

    if (binding && (action === 'oauth/poll' || action === 'oauth/cancel')) {
      this.orphans.add(binding)
      this.release(handle as string)
    }
  }

  private async pollOAuth(handle: string): Promise<MatrixProviderOAuthResult> {
    const binding = this.binding(handle)
    const result = await this.forward({
      path: `/api/providers/oauth/${binding.provider}/poll/${encodeURIComponent(binding.upstream)}${PROFILE}`,
      method: 'GET'
    })

    const parsed = OAuthStatusSchema.safeParse(result)

    if (!parsed.success) {
      fail()
    }

    if (parsed.data.status === 'pending') {
      return { status: 'pending' }
    }

    // The sign-in is over: forgotten at once, while its backend stays held until Hermes readback.
    const released = this.sessions.delete(handle)

    try {
      if (parsed.data.status !== 'approved') {
        return { status: parsed.data.status }
      }

      const row = (await this.snapshot()).providers.find(each => each.id === binding.provider)

      if (!row?.oauth?.connected) {
        console.warn(`[Matrix] plan sign-in not saved: matrix_plan_sign_in_unsaved provider=${binding.provider}`)

        return { status: 'error' }
      }

      this.deps.signedIn?.(binding.provider)

      return { status: 'approved' }
    } finally {
      if (released) {
        this.signIns.end()
      }
    }
  }

  async request(value: MatrixPagesRequest | unknown): Promise<unknown> {
    try {
      return await this.dispatch(value)
    } catch (error) {
      const code = error instanceof Error ? error.message : ''

      if (code === 'matrix_pages_agent_unavailable') {
        this.abandon(value)
      }

      if (PASS_THROUGH_ERRORS.has(code)) {
        throw error
      }

      return fail('matrix_provider_request_failed')
    }
  }

  private async dispatch(value: MatrixPagesRequest | unknown): Promise<unknown> {
    this.current()

    const parsed = RequestSchema.safeParse(value)

    if (!parsed.success) {
      fail('matrix_pages_request_forbidden')
    }

    const req = parsed.data

    if (req.path === `${PREFIX}snapshot`) {
      return this.snapshot()
    }

    if (req.path === `${PREFIX}oauth/poll`) {
      return this.pollOAuth(req.body.session)
    }

    if (req.path === `${PREFIX}oauth/cancel`) {
      return this.cancelBinding(req.body.session, this.binding(req.body.session))
    }

    if (this.writing) {
      fail('pages_agent_busy')
    }

    this.writing = true

    try {
      if (req.path === `${PREFIX}oauth/start`) {
        return await this.start(req.body.provider)
      }

      if (req.path === `${PREFIX}oauth/acknowledge`) {
        return await this.acknowledgePlan(req.body.provider)
      }

      if (req.path === `${PREFIX}oauth/disconnect`) {
        const { provider } = req.body

        if (!(await this.eligible(provider)).oauth?.disconnectable) {
          fail('matrix_pages_request_forbidden')
        }

        if (!(await this.confirmed({ kind: 'provider-disconnect', provider }))) {
          return { status: 'cancelled' }
        }

        if (!(await this.eligible(provider)).oauth?.disconnectable) {
          fail('matrix_pages_request_forbidden')
        }

        const response = await this.forward({ path: `/api/providers/oauth/${provider}${PROFILE}`, method: 'DELETE' })

        if (!record(response) || response.ok !== true || response.provider !== provider) {
          fail()
        }

        this.current()
        await this.deps.disconnected?.(provider)

        return { status: 'applied' }
      }

      if (req.path !== `${PREFIX}select`) {
        fail('matrix_pages_request_forbidden')
      }

      const { provider, model } = req.body
      await this.eligible(provider, model)

      if (!(await this.confirmed({ kind: 'provider-select', provider, model }))) {
        return { status: 'cancelled' }
      }

      await this.eligible(provider, model)

      const forwardReq: MatrixPagesForwardRequest = {
        path: `/api/model/set${PROFILE}`,
        method: 'POST',
        body: { scope: 'main', provider, model }
      }

      let response = await this.forward(forwardReq)
      const expensive = ExpensiveConfirmSchema.safeParse(response)

      if (expensive.success && expensive.data.provider === provider && expensive.data.model === model) {
        if (!(await this.confirmed({ kind: 'expensive-model', provider, model, message: expensive.data.confirm_message }))) {
          return { status: 'cancelled' }
        }

        await this.eligible(provider, model)
        response = await this.forward({
          ...forwardReq,
          body: { scope: 'main', provider, model, confirm_expensive_model: true }
        })
      }

      const ok = SelectOkSchema.safeParse(response)

      if (!ok.success || ok.data.provider !== provider) {
        fail()
      }

      const readback = (await this.snapshot()).current

      if (readback?.provider !== ok.data.provider || readback.model !== ok.data.model) {
        fail()
      }

      this.current()
      await this.deps.selected?.(readback.provider, readback.model, readback.reasoning, readback.capability)
      this.current()

      return { status: 'applied', staleAux: Boolean(ok.data.stale_aux && ok.data.stale_aux.length > 0) }
    } finally {
      this.writing = false
      this.startingPlan = undefined
    }
  }

  /** Best-effort cancellation against the same backend; late results are never
   * published, even if runtime shutdown prevents cleanup from reaching it. */
  async stop(): Promise<void> {
    this.stopped = true
    this.confirmedPlanStart = undefined
    const sessions = [...this.sessions.values()]
    const orphans = [...this.orphans]
    this.sessions.clear()
    this.orphans.clear()
    this.signIns.stop()

    await Promise.all([...sessions, ...orphans].map(binding => this.cleanup(binding).catch(() => undefined)))
  }

  private cleanup(binding: OAuthBinding): Promise<unknown> {
    return this.deps.cancelOAuth
      ? this.deps.cancelOAuth(binding.upstream)
      : this.deps.forward({
          path: `/api/providers/oauth/sessions/${encodeURIComponent(binding.upstream)}${PROFILE}`,
          method: 'DELETE'
        })
  }
}
