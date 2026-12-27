import { z } from 'zod'

import { MATRIX_DEFAULT_MODEL, MATRIX_MODEL_NAME_PENDING, matrixModelName } from '../../shared/matrix-models'

export const MANAGED_MODEL_AUTHORITY_STATES = [
  'ready',
  'insufficient_funds',
  'service_paused',
  'denied',
  'model_unavailable'
] as const

export type ManagedModelAuthorityState = (typeof MANAGED_MODEL_AUTHORITY_STATES)[number]

export const MANAGED_MODEL_ACCESS_ALIASES = ['binh-minh', 'nguyet-thuc', 'nhat-thuc'] as const

export type ManagedModelAccessAlias = (typeof MANAGED_MODEL_ACCESS_ALIASES)[number]

const AliasSchema = z.enum(MANAGED_MODEL_ACCESS_ALIASES)

export function parseManagedModelAccessAlias(value: unknown): ManagedModelAccessAlias | null {
  const parsed = AliasSchema.safeParse(value)

  return parsed.success ? parsed.data : null
}

/**
 * Atum Shell v2 names the three models by what they trade off — fast /
 * balanced / deep — instead of by name (SPEC §2 composer, §6). The mapping
 * follows the models' order of capability and is the owner's to confirm.
 */
export type ManagedModelTier = 'fast' | 'balanced' | 'deep'

export const ATUM_MODEL_TIERS: Record<ManagedModelAccessAlias, ManagedModelTier> = {
  'binh-minh': 'fast',
  'nguyet-thuc': 'balanced',
  'nhat-thuc': 'deep'
}

export function managedModelTier(model: string): ManagedModelTier | null {
  const id = model.trim().toLowerCase()
  const slash = id.lastIndexOf('/')
  const base = slash >= 0 ? id.slice(slash + 1) : id
  const alias = MANAGED_MODEL_ACCESS_ALIASES.find(candidate => base === candidate || base.startsWith(`${candidate}-`))

  return alias ? ATUM_MODEL_TIERS[alias] : null
}

/** The tier word for the composer chip, or `null` for a model outside the three. */
export function managedModelTierLabel(
  model: string,
  copy: { modelBalanced: string; modelDeep: string; modelFast: string }
): string | null {
  const tier = managedModelTier(model)

  return tier === 'fast'
    ? copy.modelFast
    : tier === 'balanced'
      ? copy.modelBalanced
      : tier === 'deep'
        ? copy.modelDeep
        : null
}

/**
 * The banner's name for a managed alias: the plain name of the model the server serves for it
 * once an offer named it, else the neutral "Atum". The retired model monikers are never shown.
 * `binh-minh` reads "Gemini" only in the explicitly Google-protected workspace; anywhere else it
 * runs as the everyday model and is named as that model (r3 P3).
 */
export function managedModelAccessLabel(accessAlias: ManagedModelAccessAlias, workspaceProtected = false): string {
  if (accessAlias === 'binh-minh' && workspaceProtected) {
    return 'Gemini'
  }

  const model = accessAlias === 'binh-minh' ? MATRIX_DEFAULT_MODEL : accessAlias

  return matrixModelName(model) ?? MATRIX_MODEL_NAME_PENDING
}

/** A funding/eligibility display, never permission to spend. Dispatch checks the wallet again. */
export interface ManagedModelAccessAuthority {
  state: ManagedModelAuthorityState
  access_alias: ManagedModelAccessAlias
  billing_currency: 'protons'
  reason?: 'funding_required' | 'model_reserved'
  alias_version?: string
  display_name?: string
  display_version?: string
  available_protons?: number
  held_protons?: number
  next_quote_protons?: number
}

export const MANAGED_MODEL_TURN_STATES = [
  'reserved',
  'dispatched',
  'settled',
  'reconciliation_pending',
  'expired',
  'corrected',
  'revoked'
] as const

export type ManagedModelTurnState = (typeof MANAGED_MODEL_TURN_STATES)[number]

/** One account-owned managed turn as projected by `GET /api/managed-model/usage`. */
export interface ManagedModelUsageTurn {
  access_alias: ManagedModelAccessAlias
  actual_microcredits: number | null
  cache_hit_tokens: number
  completion_tokens: number
  display_name?: string
  prompt_tokens: number
  provider_calls: number
  quoted_microcredits: number
  reservation_id: string
  settled_at: string | null
  started_at: string
  status: ManagedModelTurnState
}

export type ManagedModelUsageSnapshot =
  | { state: 'authentication_expired' | 'unavailable' }
  | { state: 'resolved'; turns: ManagedModelUsageTurn[] }

export type ManagedModelAccessSnapshot =
  | ManagedModelAccessAuthority
  | { state: 'authentication_expired' | 'unavailable' }

const TEMPORARILY_UNAVAILABLE_MANAGED_MODELS = new Set(['nhat-thuc'])

const NonNegSafeIntSchema = z.int().min(0)
const BoundedProtonAmountSchema = z.number().finite().min(0).max(Number.MAX_SAFE_INTEGER)

const ManagedModelAccessAuthoritySchema = z.object({
  state: z.enum(MANAGED_MODEL_AUTHORITY_STATES),
  access_alias: AliasSchema,
  billing_currency: z.literal('protons'),
  reason: z.enum(['funding_required', 'model_reserved']).optional(),
  alias_version: z.string().min(1).max(128).optional(),
  display_name: z.string().min(1).max(128).optional(),
  display_version: z.string().min(1).max(128).optional(),
  available_protons: BoundedProtonAmountSchema.optional(),
  held_protons: BoundedProtonAmountSchema.optional(),
  next_quote_protons: BoundedProtonAmountSchema.optional()
})

const ManagedModelUsageTurnSchema = z.object({
  reservation_id: z.string().min(1).max(64),
  access_alias: AliasSchema,
  display_name: z.unknown().optional(),
  status: z.enum(MANAGED_MODEL_TURN_STATES),
  actual_microcredits: NonNegSafeIntSchema.nullable().optional(),
  quoted_microcredits: NonNegSafeIntSchema,
  provider_calls: NonNegSafeIntSchema,
  prompt_tokens: NonNegSafeIntSchema,
  cache_hit_tokens: NonNegSafeIntSchema,
  completion_tokens: NonNegSafeIntSchema,
  started_at: z.string().min(1).max(64),
  settled_at: z.string().min(1).max(64).nullable().optional()
})

const ManagedModelUsageHistorySchema = z.object({
  turns: z.array(ManagedModelUsageTurnSchema).max(50)
})

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function projectUsageTurn(row: z.infer<typeof ManagedModelUsageTurnSchema>): ManagedModelUsageTurn {
  const displayName =
    typeof row.display_name === 'string' && row.display_name.length > 0 && row.display_name.length <= 80
      ? row.display_name
      : undefined

  return {
    reservation_id: row.reservation_id,
    access_alias: row.access_alias,
    ...(displayName ? { display_name: displayName } : {}),
    status: row.status,
    actual_microcredits: row.actual_microcredits ?? null,
    quoted_microcredits: row.quoted_microcredits,
    provider_calls: row.provider_calls,
    prompt_tokens: row.prompt_tokens,
    cache_hit_tokens: row.cache_hit_tokens,
    completion_tokens: row.completion_tokens,
    started_at: row.started_at,
    settled_at: row.settled_at ?? null
  }
}

export function parseManagedModelAccessAuthority(value: unknown): ManagedModelAccessAuthority | null {
  const parsed = ManagedModelAccessAuthoritySchema.safeParse(value)

  if (!parsed.success) {
    return null
  }

  const data = parsed.data

  return {
    state: data.state,
    access_alias: data.access_alias,
    billing_currency: data.billing_currency,
    ...(data.reason !== undefined ? { reason: data.reason } : {}),
    ...(data.alias_version !== undefined ? { alias_version: data.alias_version } : {}),
    ...(data.display_name !== undefined ? { display_name: data.display_name } : {}),
    ...(data.display_version !== undefined ? { display_version: data.display_version } : {}),
    ...(data.available_protons !== undefined ? { available_protons: data.available_protons } : {}),
    ...(data.held_protons !== undefined ? { held_protons: data.held_protons } : {}),
    ...(data.next_quote_protons !== undefined ? { next_quote_protons: data.next_quote_protons } : {})
  }
}

export function parseManagedModelUsageTurn(value: unknown): ManagedModelUsageTurn | null {
  const parsed = ManagedModelUsageTurnSchema.safeParse(value)

  return parsed.success ? projectUsageTurn(parsed.data) : null
}

/** Parses the `{ turns: [...] }` body of `GET /api/managed-model/usage`; fails closed on any bad entry. */
export function parseManagedModelUsageHistory(value: unknown): ManagedModelUsageTurn[] | null {
  const parsed = ManagedModelUsageHistorySchema.safeParse(value)

  return parsed.success ? parsed.data.turns.map(projectUsageTurn) : null
}

export function managedModelAccessFailure(status: number, value: unknown): ManagedModelAccessSnapshot {
  const error = isRecord(value) && typeof value.error === 'string' ? value.error : ''

  return status === 401 || error === 'authentication_expired'
    ? { state: 'authentication_expired' }
    : { state: 'unavailable' }
}

export function isManagedModelSelection(provider: string, model: string): boolean {
  return provider.trim() === 'atum-managed' || ['binh-minh', 'nguyet-thuc', 'nhat-thuc'].includes(model.trim())
}

export function managedModelAccessAliasForSelection(provider: string, model: string, workspaceProtected = false): ManagedModelAccessAlias | null {
  if (workspaceProtected) { return 'binh-minh' }
  const normalizedProvider = provider.trim()
  const normalizedModel = model.trim()
  const modelAlias = parseManagedModelAccessAlias(normalizedModel)

  return (
    modelAlias ??
    (normalizedProvider === 'atum-managed' || (!normalizedProvider && !normalizedModel) ? 'binh-minh' : null)
  )
}

/**
 * Like `managedModelAccessAliasForSelection` but without the empty-selection
 * default: only an explicit `atum-managed` provider or a known alias counts.
 * Use it for side effects triggered by a turn, where a blank selection must
 * not be read as "the default managed model".
 */
export function managedModelAccessAliasForExplicitSelection(
  provider: string,
  model: string
): ManagedModelAccessAlias | null {
  const modelAlias = parseManagedModelAccessAlias(model.trim())

  return modelAlias ?? (provider.trim() === 'atum-managed' ? 'binh-minh' : null)
}

/**
 * Models that remain in Atum's fixed public catalog but cannot be selected
 * until their platform-held provider credential is production-ready.
 *
 * The hosted edge rejects unavailable aliases independently. Removing an
 * entry here later changes picker availability; it cannot bypass authority.
 */
export function isManagedModelTemporarilyUnavailable(provider: string, model: string): boolean {
  return provider.trim() === 'atum-managed' && TEMPORARILY_UNAVAILABLE_MANAGED_MODELS.has(model.trim())
}

/**
 * One microcredit is one micro-USD of wholesale model cost. Amounts under one
 * cent keep four decimals so a single cheap turn does not render as $0.00.
 */
export function formatManagedModelUsd(microcredits: number, locale?: string): string {
  const dollars = microcredits / 1_000_000
  const fine = dollars > 0 && dollars < 0.01

  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: fine ? 4 : 2
  }).format(dollars)
}
