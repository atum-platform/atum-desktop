import { z } from 'zod'

import type { MatrixWalletHistory, MatrixWalletState, MatrixWalletView } from '../../shared/matrix-wallet'

import type { NativeGrant } from './authorization'
import { fetchDomainJson } from './domain-http'

const safeIntSchema = z.number().int().refine(Number.isSafeInteger)
const countSchema = safeIntSchema.refine(value => value >= 0)
const timestampSchema = z
  .string()
  .max(40)
  .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}(?::\d{2})?)$/)
  .refine(value => Number.isFinite(Date.parse(value)))
const uuidSchema = z.string().regex(/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i)
const labelSchema = z.string().regex(/^[a-z][a-z0-9_]{0,63}$/)
const cursorSchema = z.string().min(1).max(256).regex(/^[A-Za-z0-9_-]+$/)

const allowanceSchema = z.discriminatedUnion('state', [
  z.object({
    kind: z.enum(['founding', 'standard']),
    state: z.literal('granted'),
    amount: countSchema.refine(value => value > 0),
    grantedAt: timestampSchema
  }),
  z.object({
    kind: z.enum(['founding', 'standard']),
    state: z.literal('deferred'),
    amount: countSchema.refine(value => value > 0),
    grantedAt: z.null()
  })
])

const walletViewSchema = z.object({
  unit: z.literal('micro_proton'),
  balances: z
    .object({
      available: countSchema,
      paid: countSchema,
      earned: countSchema,
      promo: countSchema,
      held: countSchema
    })
    .refine(b => b.available === b.paid + b.earned + b.promo),
  allowance: allowanceSchema.nullable(),
  checkoutOpen: z.boolean()
})

const walletHistoryEntrySchema = z.object({
  id: uuidSchema,
  at: timestampSchema,
  kind: labelSchema,
  status: labelSchema,
  amount: safeIntSchema,
  reference: z.string().max(200).nullable(),
  closedAt: timestampSchema.nullable()
})

const walletHistorySchema = z
  .object({
    entries: z
      .array(walletHistoryEntrySchema)
      .max(50)
      .refine(entries => new Set(entries.map(entry => entry.id)).size === entries.length),
    next: cursorSchema.nullable()
  })
  .refine(value => value.entries.length > 0 || value.next === null)

function invalid(): never { throw new Error('matrix_wallet_invalid') }

export function matrixWalletView(value: unknown): MatrixWalletView {
  const parsed = walletViewSchema.safeParse(value)

  if (!parsed.success) { invalid() }

  const data = parsed.data

  return {
    unit: data.unit,
    balances: data.balances,
    allowance: data.allowance
      ? { ...data.allowance, grantedAt: data.allowance.grantedAt ?? null }
      : null,
    checkoutOpen: data.checkoutOpen
  }
}

export function matrixWalletCursor(value: unknown): value is string {
  return cursorSchema.safeParse(value).success
}

export function matrixWalletHistory(value: unknown): MatrixWalletHistory {
  const parsed = walletHistorySchema.safeParse(value)

  if (!parsed.success) { invalid() }

  return {
    entries: parsed.data.entries.map(entry => ({
      ...entry,
      reference: entry.reference ?? null,
      closedAt: entry.closedAt ?? null
    })),
    next: parsed.data.next ?? null
  }
}

/** Fixed ledger resources, never a client-named principal or an arbitrary URL. */
export async function readMatrixWallet(
  resource: string, grant: NativeGrant, kind: 'wallet' | 'history', signal: AbortSignal, before?: string
): Promise<MatrixWalletView | MatrixWalletHistory> {
  if (before !== undefined && (kind !== 'history' || !matrixWalletCursor(before))) { invalid() }
  const query = kind === 'history' ? `?${new URLSearchParams({ limit: '50', ...(before ? { before } : {}) })}` : ''

  const result = await fetchDomainJson({
    url: `${resource}/wallet${kind === 'history' ? '/history' : ''}${query}`,
    token: grant.accessToken,
    signal,
    maxBytes: kind === 'history' ? 128 * 1024 : 16_384
  })

  if (result.status === 401) {
    throw new Error('matrix_wallet_authentication')
  }

  if (!result.okJson) {
    throw new Error('matrix_wallet_unavailable')
  }

  return kind === 'wallet' ? matrixWalletView(result.value) : matrixWalletHistory(result.value)
}

export interface MatrixWalletScope { accountKey: string; generation: number }
export type MatrixWalletRefresh = 'initial' | 'manual' | 'focus' | 'turn' | 'out_of_protons'

/** Event-driven cache; idle time never starts a read. Old accounts cannot publish. */
export class MatrixWalletController {
  private owner: MatrixWalletScope | null = null
  private state: MatrixWalletState = { state: 'loading', wallet: null }
  private abort?: AbortController
  private pending?: Promise<void>
  private timer?: ReturnType<typeof setTimeout>
  private again = false
  private lastRead = -Infinity
  private lastFocus = -Infinity

  constructor(private readonly options: {
    read(signal: AbortSignal): Promise<MatrixWalletView>
    changed(): void
    now?(): number
  }) {}

  activate(owner: MatrixWalletScope | null): void {
    if (owner?.accountKey === this.owner?.accountKey && owner?.generation === this.owner?.generation) { return }
    this.abort?.abort()
    clearTimeout(this.timer)
    this.timer = undefined
    this.pending = undefined
    this.again = false
    this.owner = owner
    this.state = { state: 'loading', wallet: null }
    this.lastRead = this.lastFocus = -Infinity

    if (owner) { void this.refresh('initial') }
  }

  snapshot(): MatrixWalletState | undefined { return this.owner ? this.state : undefined }

  refresh(reason: MatrixWalletRefresh): Promise<void> {
    if (!this.owner) { return Promise.resolve() }
    const now = this.options.now?.() ?? Date.now()

    if (reason === 'focus') {
      if (now - this.lastFocus < 60_000) { return this.pending ?? Promise.resolve() }
      this.lastFocus = now
    }

    if (this.pending) {
      this.again = true

      return this.pending
    }

    if (reason === 'turn' && now - this.lastRead < 15_000) {
      this.timer ??= setTimeout(() => {
        this.timer = undefined
        void this.refresh('turn')
      }, 15_000 - (now - this.lastRead))

      return Promise.resolve()
    }

    clearTimeout(this.timer)
    this.timer = undefined
    const owner = this.owner
    const abort = new AbortController()
    this.abort = abort
    this.lastRead = now
    const live = () => this.owner === owner && !abort.signal.aborted

    const pending = Promise.resolve().then(() => this.options.read(AbortSignal.any([abort.signal, AbortSignal.timeout(15_000)])))
      .then(wallet => { if (live()) { this.state = { state: 'ready', wallet }; this.options.changed() } })
      .catch(() => { if (live()) { this.state = { state: 'unavailable', wallet: null }; this.options.changed() } })
      .finally(() => {
        if (this.pending !== pending) { return }
        this.pending = undefined

        if (this.again && live()) {
          this.again = false
          void this.refresh('turn')
        }
      })

    this.pending = pending

    return pending
  }
}
