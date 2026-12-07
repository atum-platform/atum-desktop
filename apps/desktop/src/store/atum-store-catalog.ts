// RETIRED legacy commerce (pre-Matrix app): its Proton sale is removed and the platform switched its wallet spending and rewards off on 2026-10-05; see atum-platform docs/archive/legacy-desktop-checkout.
import { atom } from 'nanostores'

import type {
  AtumStoreCatalogWire,
  AtumStoreEntitlementWire,
  AtumStoreItemSource,
  AtumStoreItemWire,
  AtumStorePurchaseStatusWire,
  AtumStorePurchaseWire,
  AtumTrainingTask
} from '@/lib/atum-store-items'

import type { AtumAgentHire, AtumExecutionTask, AtumHireResult } from '../../shared/atum-hiring'
import type { MatrixSnapshot } from '../../shared/matrix'
import type { MatrixStoreBridge, MatrixStoreEntitlement, MatrixStoreItem } from '../../shared/matrix-store'

import { $atumAccountScopeId } from './atum-messaging'

/**
 * The renderer's view of the Atum Store catalog (plan 2026-09-10-atum-store.md,
 * "Renderer"). The shelves read THIS — the catalog the owner publishes — never
 * a constant compiled into the app.
 *
 * Same state machine `$atumAppCatalog` uses, with the same account fence:
 *
 *  - `idle`    — no account scope; the store is signed-out.
 *  - `loading` — first read in flight, nothing to show yet.
 *  - `ready`   — a fresh read is published. A HEALTHY refresh keeps this: the
 *                catalog on screen is not stale until a refresh actually fails.
 *  - `stale`   — a refresh failed; the last good catalog stays on screen
 *                rather than blanking the shelf.
 *  - `error`   — a cold read failed and there is nothing retained.
 *
 * The fence: `$atumAccountScopeId` changing (A → B) bumps the generation and
 * drops A's catalog synchronously, and a refresh that resolves after the
 * switch is refused — a late reply from account A can never publish into
 * account B's shelves. Main holds a second, durable fence; this one keeps the
 * renderer honest on its own.
 */
export type AtumStoreCatalogView =
  | { accountId: null; catalog: null; state: 'idle' }
  | { accountId: string; catalog: AtumStoreCatalogWire | null; state: 'idle' | 'loading' | 'ready' | 'stale' | 'error' }

export const $atumStoreCatalog = atom<AtumStoreCatalogView>({ accountId: null, catalog: null, state: 'idle' })

let catalogGeneration = 0

$atumAccountScopeId.listen(accountId => {
  catalogGeneration += 1
  $atumStoreCatalog.set(accountId ? { accountId, catalog: null, state: 'idle' } : { accountId: null, catalog: null, state: 'idle' })

  // The catalog follows the account, not a visit to Discover. Every surface
  // that prices a bundled item — the storefront shelves, the Pet Store, and
  // the assistant's pet picker — fails closed until the catalog answers, and
  // only the storefront used to ask. A signed-in person opening "Choose a pet"
  // on the chat rail therefore saw every bundled pet greyed out as
  // "Unavailable" until they happened to visit Discover (re-review
  // 2026-09-12). Unforced, so main's durable cache answers offline; failures
  // are the store view's own `error`/`stale`, not an unhandled rejection.
  if (accountId) {
    void refreshAtumStoreCatalog().catch(() => null)
  }
})

/** The renderer's side of the `hermesDesktop.store` bridge. Main owns the
 *  bearer, the signed envelope and every account path; these are the wire
 *  projections it returns, typed in `@/lib/atum-store-items`. */
export interface AtumStoreBridge {
  catalog(): Promise<AtumStoreCatalogWire>
  refresh(): Promise<AtumStoreCatalogWire>
  purchase(
    offerId: string,
    offerVersion: number,
    idempotencyKey: string,
    accountId?: string,
    assistantId?: string | null
  ): Promise<AtumStorePurchaseWire>
  agentHires?(accountId: string): Promise<AtumAgentHire[]>
  hireAgent?(assistantId: string, offerId: string, version: number, key: string, consent: true, accountId: string): Promise<AtumHireResult>
  cancelAgentHire?(hireId: string, accountId: string): Promise<AtumAgentHire>
  startAgentTask?(assistantId: string, conversationId: string, skillId: string | null, accountId: string): Promise<AtumExecutionTask | null>
  startTrainingTask(assistantId: string, conversationId: string, skillId: string, accountId: string): Promise<AtumTrainingTask>
  purchaseStatus(purchaseId: string): Promise<AtumStorePurchaseStatusWire>
}

interface MatrixStoreHost {
  read?(): Promise<MatrixSnapshot>
  store?: MatrixStoreBridge
}

const MICRO_PROTONS = 1_000_000

function microProtonsToProtons(micro: number): number {
  if (!Number.isFinite(micro) || micro <= 0) {
    return 0
  }

  return Math.max(1, Math.round(micro / MICRO_PROTONS))
}

function stripKindPrefix(kind: string, itemId: string): string {
  const prefix = `${kind}/`

  return itemId.startsWith(prefix) ? itemId.slice(prefix.length) : itemId
}

function projectMatrixItemSource(item: MatrixStoreItem, bareId: string): AtumStoreItemSource | null {
  if (item.kind === 'pet') {
    if (bareId === 'hatch' || bareId === 'hatch-first') {
      return null
    }

    return { type: 'bundled', slug: bareId }
  }

  if (item.kind === 'skill') {
    return item.install?.source === 'hermes_hub'
      ? { type: 'hermes_optional', identifier: item.install.id }
      : { type: 'cloud_skill' }
  }

  return { type: 'cloud_agent' }
}

function projectMatrixEntitlement(entry: MatrixStoreEntitlement): AtumStoreEntitlementWire {
  return {
    assistant_id: entry.assistantId,
    assistant_identity_id: null,
    granted_at: entry.grantedAt,
    id: stripKindPrefix(entry.kind, entry.itemId),
    kind: entry.kind,
    state: entry.state
  }
}

function projectMatrixStoreCatalog(snapshot: MatrixSnapshot | null | undefined): AtumStoreCatalogWire {
  const store = snapshot?.store

  if (!store || store.state === 'unavailable') {
    throw new Error('matrix_store_unavailable')
  }

  const items: AtumStoreItemWire[] = store.items.map(item => {
    const id = stripKindPrefix(item.kind, item.itemId)

    return {
      accent: item.accent,
      detail: {
        description: { ...item.description },
        needs: [...item.needs],
        try_prompt: { ...item.tryPrompt }
      },
      featured: item.featured,
      glyph: item.glyph,
      hashes: [],
      id,
      kind: item.kind,
      offer: item.offer
        ? {
            billing_interval: item.offer.billingInterval,
            id: item.offer.id,
            price_protons: microProtonsToProtons(item.offer.priceMicroProtons),
            version: item.offer.version
          }
        : null,
      sort_order: item.sortOrder,
      source: projectMatrixItemSource(item, id),
      summary: { ...item.summary },
      title: { ...item.title }
    }
  })

  const entitlements: AtumStoreEntitlementWire[] = store.entitlements.map(projectMatrixEntitlement)
  const activeKeys = new Set(
    entitlements.filter(entry => entry.state === 'active').map(entry => `${entry.kind}/${entry.id}`)
  )

  for (const item of store.items) {
    if (item.ownership?.state === 'owned') {
      const id = stripKindPrefix(item.kind, item.itemId)
      const key = `${item.kind}/${id}`

      if (!activeKeys.has(key)) {
        activeKeys.add(key)
        entitlements.push({
          assistant_id: null,
          assistant_identity_id: null,
          granted_at: '',
          id,
          kind: item.kind,
          state: 'active'
        })
      }
    }
  }

  const availableMicro = snapshot.wallet?.state === 'ready' ? snapshot.wallet.wallet.balances.available : 0

  return {
    available_protons: Number.isFinite(availableMicro) && availableMicro > 0 ? Math.floor(availableMicro / MICRO_PROTONS) : 0,
    entitlements,
    items
  }
}

function createMatrixStoreBridge(matrix: MatrixStoreHost): AtumStoreBridge {
  const store = matrix.store!

  const readSnapshot = async (force: boolean): Promise<AtumStoreCatalogWire> => {
    if (force) {
      await store.refresh()
    }

    let snapshot = await matrix.read?.()

    if (!force && (!snapshot?.store || snapshot.store.state === 'loading')) {
      await store.refresh()
      snapshot = await matrix.read?.()
    }

    return projectMatrixStoreCatalog(snapshot)
  }

  return {
    catalog: () => readSnapshot(false),
    refresh: () => readSnapshot(true),
    async purchase(offerId, offerVersion, _idempotencyKey, _accountId, assistantId) {
      const result = await store.purchase({
        offerId,
        offerVersion,
        ...(assistantId ? { assistantId } : {})
      })

      if (result.outcome === 'purchased') {
        const snapshot = await matrix.read?.().catch(() => undefined)
        const entitlement = result.entitlement
          ? projectMatrixEntitlement(result.entitlement)
          : {
              assistant_id: result.purchase.assistantId,
              assistant_identity_id: null,
              granted_at: result.purchase.createdAt,
              id: stripKindPrefix('pet', result.purchase.itemId),
              kind: 'pet' as const,
              state: 'active' as const
            }

        return {
          entitlement,
          outcome: 'completed',
          purchase: {
            amount_protons: microProtonsToProtons(result.purchase.amountMicroProtons),
            assistant_id: result.purchase.assistantId,
            created_at: result.purchase.createdAt,
            id: result.purchase.id,
            item_id: stripKindPrefix(entitlement.kind, result.purchase.itemId),
            kind: entitlement.kind,
            offer_id: result.purchase.offerId,
            offer_version: result.purchase.offerVersion,
            refunded_at: null,
            status: result.purchase.state === 'reversed' ? 'refunded' : 'completed'
          },
          wallet:
            snapshot?.wallet?.state === 'ready'
              ? { available_protons: Math.floor(snapshot.wallet.wallet.balances.available / MICRO_PROTONS) }
              : null
        }
      }

      if (result.outcome === 'already_owned') {
        return {
          entitlement: projectMatrixEntitlement(result.entitlement),
          outcome: 'already_owned',
          purchase: null
        }
      }

      if (result.outcome === 'offer_changed') {
        return {
          offer: {
            billing_interval: result.offer.billingInterval,
            id: result.offer.id,
            price_protons: microProtonsToProtons(result.offer.priceMicroProtons),
            version: result.offer.version
          },
          outcome: 'offer_changed'
        }
      }

      if (result.outcome === 'refused') {
        throw new Error(result.code)
      }

      throw new Error('store_purchase_uncertain')
    },
    async purchaseStatus(purchaseId) {
      const snapshot = await matrix.read?.()
      const purchase = snapshot?.store?.purchases.find(entry => entry.id === purchaseId)

      if (!purchase) {
        throw new Error('store_purchase_not_found')
      }

      const matchedEntitlement = snapshot?.store?.entitlements.find(
        entry => entry.itemId === purchase.itemId && entry.assistantId === purchase.assistantId
      )
      const entitlement = matchedEntitlement ? projectMatrixEntitlement(matchedEntitlement) : null
      const kind = entitlement?.kind ?? 'pet'

      return {
        entitlement,
        purchase: {
          amount_protons: microProtonsToProtons(purchase.amountMicroProtons),
          assistant_id: purchase.assistantId,
          created_at: purchase.createdAt,
          id: purchase.id,
          item_id: stripKindPrefix(kind, purchase.itemId),
          kind,
          offer_id: purchase.offerId,
          offer_version: purchase.offerVersion,
          refunded_at: null,
          status: purchase.state === 'reversed' ? 'refunded' : 'completed'
        }
      }
    },
    startTrainingTask: () => Promise.reject(new Error('matrix_store_training_unsupported'))
  }
}

function legacyStoreBridge(): AtumStoreBridge | null {
  const host = globalThis as typeof globalThis & {
    hermesDesktop?: { store?: AtumStoreBridge }
    window?: { hermesDesktop?: { store?: AtumStoreBridge } }
  }

  return host.hermesDesktop?.store ?? host.window?.hermesDesktop?.store ?? null
}

function matrixStoreHost(): MatrixStoreHost | null {
  const host = globalThis as typeof globalThis & {
    atumMatrix?: MatrixStoreHost
    window?: { atumMatrix?: MatrixStoreHost }
  }

  return host.atumMatrix ?? host.window?.atumMatrix ?? null
}

export function storeBridge(): AtumStoreBridge | null {
  const legacy = legacyStoreBridge()

  if (legacy) {
    return legacy
  }

  const matrix = matrixStoreHost()

  return matrix?.store ? createMatrixStoreBridge(matrix) : null
}

/** Test/reset seam: forget everything, as an account hand-off does. */
export function clearAtumStoreCatalog(): void {
  catalogGeneration += 1
  $atumStoreCatalog.set({ accountId: null, catalog: null, state: 'idle' })
}

/**
 * Read the catalog through main. `force` goes to the network (main's
 * `refresh`); otherwise main's durable cache may answer. A failed refresh over
 * a warm cache keeps the retained rows as `stale`; only a cold failure is
 * `error`. A refresh in flight over a warm cache changes nothing the shelf
 * shows — `stale` means a refresh FAILED, so a healthy one never flashes the
 * "reconnecting" notice. Resolves null when the account changed under the read.
 */
export async function refreshAtumStoreCatalog(force = false): Promise<AtumStoreCatalogWire | null> {
  const scopeAccountId = $atumAccountScopeId.get()
  const matrix = matrixStoreHost()
  const usingMatrixStore = !legacyStoreBridge() && Boolean(matrix?.store)
  const accountId = scopeAccountId ?? (usingMatrixStore ? 'matrix' : null)

  if (!accountId) {
    $atumStoreCatalog.set({ accountId: null, catalog: null, state: 'idle' })

    return null
  }

  const generation = catalogGeneration
  const prior = $atumStoreCatalog.get()
  const retained = prior.accountId === accountId ? prior.catalog : null

  // A retained catalog keeps its current face while the refresh is out: ready
  // stays ready (a healthy refresh is not a disconnection), stale stays stale.
  $atumStoreCatalog.set({ accountId, catalog: retained, state: retained ? prior.state : 'loading' })

  const bridge = storeBridge()

  try {
    if (!bridge) {
      throw new Error('store_bridge_unavailable')
    }

    const catalog = await (force ? bridge.refresh() : bridge.catalog())

    if (generation !== catalogGeneration || $atumAccountScopeId.get() !== scopeAccountId) {
      return null
    }

    $atumStoreCatalog.set({ accountId, catalog, state: 'ready' })

    return catalog
  } catch (error) {
    if (generation === catalogGeneration && $atumAccountScopeId.get() === scopeAccountId) {
      $atumStoreCatalog.set({ accountId, catalog: retained, state: retained ? 'stale' : 'error' })
    }

    throw error
  }
}
