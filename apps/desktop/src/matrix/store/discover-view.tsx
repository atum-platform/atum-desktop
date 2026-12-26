import { useStore } from '@nanostores/react'
import { type ReactNode, useEffect, useMemo, useState } from 'react'

import { ProtonAmount } from '@/components/brand/proton-mark'
import { Button } from '@/components/ui/button'
import { NoticeBand } from '@/components/ui/error-state'
import { Loader } from '@/components/ui/loader'
import { useI18n } from '@/i18n'
import { $betaFeatures } from '@/store/beta-features'

import type { AppDescriptor } from '../../../shared/app-catalog'
import { appLocalizedCopy } from '../../../shared/app-catalog'
import type { MatrixAgentView } from '../../../shared/matrix'
import type {
  MatrixStoreEntitlement,
  MatrixStoreItem,
  MatrixStoreResult,
  MatrixStoreSnapshot
} from '../../../shared/matrix-store'
import type { MatrixWalletState } from '../../../shared/matrix-wallet'
import { useAppCopy } from '../app-copy'
import { matrixRosterAgentName } from '../roster-model'
import { wholeProtons } from '../wallet-ui'

import { type DiscoverCheckout, MatrixCheckoutPane, StoreQuietState } from './checkout'
import { DiscoverAppSheet } from './discover-app-sheet'
import { discoverCopy } from './discover-copy'
import {
  DiscoverAction,
  DiscoverAppRow,
  DiscoverHead,
  DiscoverItemRow,
  DiscoverSection,
  DiscoverShelfChips,
  DiscoverStatus
} from './discover-row'
import {
  discoverAppSections,
  type DiscoverAppState,
  discoverAppState,
  discoverHomeApps,
  discoverHomeRows,
  discoverItemSections,
  type DiscoverItemState,
  discoverItemState
} from './discover-sections'
import { type MatrixStoreListing, storeListingFor, storeListingForOffer, storeListings } from './hatch-listing'
import { isHubSkill } from './hub-skill'
import { localizedStoreText, StoreArt, storeItemComingSoon } from './store-card'
import { type MatrixStoreCopy, matrixStoreCopy } from './store-copy'
import {
  type StoreAcquireOutcome,
  StoreDetail,
  type StoreHatchPet,
  storeOutcomeCopy,
  type StoreReadSkills,
  type StoreTryItem
} from './store-detail'
import { itemOwnedForAssistant, itemStoreOwnership } from './store-ownership'
import { $matrixStoreListingRequest, type DiscoverShelf } from './top-up'

export type { DiscoverShelf } from './top-up'

export interface DiscoverStore {
  snapshot: MatrixStoreSnapshot
  onAcquire(item: MatrixStoreItem, assistantId?: string, consentRenewal?: true): Promise<StoreAcquireOutcome>
  onCancel(entitlementId: string): Promise<void>
  onResume(idempotencyKey: string): Promise<MatrixStoreResult | { outcome: 'uncertain' }>
  onRetry(): void
}

export interface DiscoverApps {
  state: 'loading' | 'ready' | 'unavailable'
  items: AppDescriptor[]
  onRetry?: () => void
  /** Whether the person already has this app in their chats (its chat, a linked account or its
   *  sidebar row). Without it, only a linked account counts. */
  inChats?: (app: AppDescriptor) => boolean
}

/** What the window can do with an app: the row's and the sheet's one action, and the choices that
 *  used to sit behind the row's "…" (shown in the app's sheet). */
export interface DiscoverAppControls {
  /** Opens the app's chat or screen, adding it first when it is not in the person's chats. */
  open(app: AppDescriptor): Promise<void>
  /** The sheet's rows the person controls: Show in sidebar, a new chat or group, removal. */
  options?(app: AppDescriptor): ReactNode
}

function normalized(value: string) {
  return value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/đ/gu, 'd').trim().replace(/\s+/gu, ' ')
}

function hasQuery(item: MatrixStoreItem, query: string, locale: string) {
  if (!query) {
    return true
  }

  return normalized(
    [item.kind, localizedStoreText(item.title, locale), localizedStoreText(item.summary, locale)].join(' ')
  ).includes(query)
}

function appHasQuery(app: AppDescriptor, query: string, locale: string) {
  if (!query) {
    return true
  }

  return normalized(
    [app.app, appLocalizedCopy(app.name, locale, app.app), app.subtitle ? appLocalizedCopy(app.subtitle, locale, '') : ''].join(
      ' '
    )
  ).includes(query)
}

/** Skills and hires belong to a named assistant; pets belong to the account. */
export function ownedForItem(item: MatrixStoreItem, entitlements: MatrixStoreEntitlement[], assistantId?: string) {
  return itemOwnedForAssistant(item, entitlements, assistantId)
}

/**
 * Whether the grid marks an item owned, across every assistant: a skill bought for Moon
 * is owned, and its badge says by whom ("Owned · Moon"). A pet belongs to the account.
 */
export function storeOwnership(
  item: MatrixStoreItem,
  entitlements: MatrixStoreEntitlement[],
  agents: MatrixAgentView[],
  copy: MatrixStoreCopy,
  defaultName: string
): { owned: boolean; label?: string } {
  const ownership = itemStoreOwnership(item, entitlements)

  if (ownership.state !== 'owned') {
    return { owned: false }
  }

  if (ownership.source === 'gift') {
    return { owned: true, label: copy.gift }
  }

  const owners = ownership.assistantIds

  // A hire is its own assistant: its name would only repeat the item's.
  if (item.kind !== 'skill') {
    return { owned: true }
  }

  const names = owners.flatMap(id => {
    const agent = agents.find(value => value.assistantId === id)

    return agent ? [matrixRosterAgentName(agent, defaultName)] : []
  })

  if (!names.length) {
    return { owned: true }
  }

  return {
    owned: true,
    label: copy.ownedBy(names.length > 2 ? `${names.slice(0, 2).join(', ')} +${names.length - 2}` : names.join(', '))
  }
}

function bySortOrder(left: MatrixStoreItem, right: MatrixStoreItem) {
  return left.sortOrder - right.sortOrder || left.itemId.localeCompare(right.itemId)
}

function formatWhole(value: number, locale: string) {
  return new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(wholeProtons(value))
}

/** A purchase checked again from Purchased, with the kind of item it was for when known. */
interface ResumedPurchase {
  result: StoreAcquireOutcome
  kind?: MatrixStoreItem['kind']
}

/** The shelves a folded sidebar shows as chips, in the sidebar's order. */
const CHIP_SHELVES = ['featured', 'apps', 'agents', 'skills', 'pets', 'purchased'] as const

/** The kind of Store item each item shelf holds. */
const SHELF_KIND = { agents: 'agent', skills: 'skill', pets: 'pet' } as const

/**
 * Discover (owner 2026-11-29, "A for Discover"): the Settings grammar. A display title and one
 * line; small section labels; Kit groups of rows; each row a face shaped by kind, a name, one line
 * and one action on the right edge. State decides an entry's section, never a dim. The home has
 * three short sections (Apps, Assistants, Skills) with "See all". Prices appear only on buttons,
 * and no browse surface shows a balance. Every row comes from catalog data.
 */
export function MatrixDiscoverView({
  apps,
  agents = [],
  appControls,
  checkout,
  hatchPet,
  onTopUpPage,
  preferredAssistantId,
  readSkills,
  query,
  shelf,
  shelfChips = false,
  onShelfChange,
  store,
  tryItem,
  wallet
}: {
  apps: DiscoverApps
  agents?: MatrixAgentView[]
  appControls?: DiscoverAppControls
  checkout?: DiscoverCheckout
  /** The Hatch card's way into the companion's hatch panel, which quotes and charges the hatch itself. */
  hatchPet?: StoreHatchPet
  /** Only without an in-app checkout: Atum's payments page. */
  onTopUpPage?: () => void
  /** The assistant the person was using before opening the Store. */
  preferredAssistantId?: string
  /** An assistant's skill list, so a free Hub skill it already has says "Installed". */
  readSkills?: StoreReadSkills
  /** Roster-owned Store search. */
  query: string
  /** Roster-owned Store category; top-ups are an in-place checkout reached from a real shortfall. */
  shelf: DiscoverShelf
  /** The store sidebar is folded away: the shelves show as chips under the title. */
  shelfChips?: boolean
  onShelfChange(shelf: DiscoverShelf): void
  store: DiscoverStore
  /** Opens an owned item in its assistant's chat ("Try it now", Purchased → Open). */
  tryItem?: StoreTryItem
  /** The person's Protons, for the top-up only. */
  wallet?: MatrixWalletState
}) {
  const { locale, t } = useI18n()
  const copy = matrixStoreCopy(locale)
  const words = discoverCopy(locale)
  const appCopy = useAppCopy()
  const listingRequest = useStore($matrixStoreListingRequest)
  // The active profile's answer (store/beta-features.ts): hires and skills wait without it.
  const betaFeatures = useStore($betaFeatures).granted
  const [listingMissing, setListingMissing] = useState(false)
  const [open, setOpen] = useState<MatrixStoreListing | null>(null)
  const [openAppId, setOpenAppId] = useState<string | null>(null)
  const [openingApp, setOpeningApp] = useState<string | null>(null)
  const [resuming, setResuming] = useState<string | null>(null)
  const [resumeOutcome, setResumeOutcome] = useState<ResumedPurchase | null>(null)
  const [canceling, setCanceling] = useState<string | null>(null)
  const [manageError, setManageError] = useState(false)
  // The two hatch rows are one Hatch card, at the first-hatch price while the catalog offers it.
  const items = useMemo(() => storeListings(store.snapshot.items).sort(bySortOrder), [store.snapshot.items])
  useEffect(() => {
    if (!listingRequest || store.snapshot.state === 'loading') {
      return
    }

    const item = items.find(each => each.itemId === listingRequest)
    setListingMissing(!item)
    setOpen(item ?? null)
    $matrixStoreListingRequest.set(null)
  }, [listingRequest, items, store.snapshot.state])
  const balance = wallet?.state === 'ready' ? wallet.wallet.balances.available : null
  // Without the in-app checkout, the payments page needs a signed-in wallet to land on.
  const topUpPage = !checkout && wallet ? onTopUpPage : undefined
  const topUpAvailable = Boolean(checkout || topUpPage)

  // The dialog follows the live catalog: a refreshed price replaces the one it opened with.
  const openItem = open ? (items.find(item => item.itemId === open.itemId) ?? open) : null

  // A catalog row without an offer is not an offer this provider can fulfil, except a free
  // Hub skill, which the Skills Hub installs. Keep the rest out of the shop; any
  // already-granted entitlement remains visible in Purchased.
  const visible = useMemo(
    () => items.filter(item => (Boolean(item.offer) || isHubSkill(item)) && hasQuery(item, normalized(query), locale)),
    [items, locale, query]
  )

  const inChats = (app: AppDescriptor) => apps.inChats?.(app) ?? app.link.state === 'linked'
  const appsReady = apps.state === 'ready'
  // A presentation-only coming-soon entry is not an app anyone can use, so Discover leaves it out
  // everywhere, including the Apps "Coming soon" section and search (owner, 30 Nov 2026).
  const appMatches = appsReady
    ? apps.items.filter(app => app.roster_state !== 'coming_soon' && appHasQuery(app, normalized(query), locale))
    : []
  const sheetApp = openAppId ? (apps.items.find(app => app.app_id === openAppId) ?? null) : null
  const sheetAppState = sheetApp ? discoverAppState(sheetApp, inChats(sheetApp)) : null

  const labels: Record<Exclude<DiscoverShelf, 'topups'>, string> = {
    featured: copy.discover,
    agents: copy.agents,
    skills: copy.skills,
    pets: copy.pets,
    apps: copy.apps,
    purchased: words.yours
  }

  const leads: Record<Exclude<DiscoverShelf, 'topups'>, string> = {
    featured: words.lead.home,
    agents: words.lead.agents,
    skills: words.lead.skills,
    pets: words.lead.pets,
    apps: words.lead.apps,
    purchased: words.lead.purchased
  }

  const openTopUp = () => {
    if (checkout) {
      onShelfChange('topups')
    } else {
      topUpPage?.()
    }
  }

  const itemState = (item: MatrixStoreListing): DiscoverItemState => {
    const owned = storeOwnership(item, store.snapshot.entitlements, agents, copy, t.matrixShell.assistantName).owned

    return discoverItemState(owned, storeItemComingSoon(item, betaFeatures))
  }

  const runApp = (app: AppDescriptor) => {
    if (!appControls || openingApp) {
      return
    }

    setOpeningApp(app.app_id)
    void appControls
      .open(app)
      .catch(() => {})
      .finally(() => setOpeningApp(null))
  }

  const unavailable = (
    <StoreQuietState action={copy.retry} onAction={store.onRetry}>
      {copy.storeUnavailable}
    </StoreQuietState>
  )

  const skeleton = (
    <div aria-busy className="atum-store-grid mt-6" role="status">
      <span className="sr-only">{copy.loading}</span>
      {[0, 1, 2, 3].map(index => (
        <span aria-hidden className="atum-store-skeleton" key={index} />
      ))}
    </div>
  )

  const itemRow = (item: MatrixStoreListing, status?: string) => (
    <DiscoverItemRow
      copy={copy}
      item={item}
      key={item.itemId}
      locale={locale}
      onOpen={() => setOpen(item)}
      state={itemState(item)}
      status={status}
      words={words}
    />
  )

  /** An app's one action: Open in your chats, Add otherwise, nothing while it cannot open. */
  const appAction = (app: AppDescriptor, state: DiscoverAppState, home: boolean) => {
    if (state === 'coming_soon' || state === 'unavailable') {
      // On the home there is no section label to say why, so a quiet word does.
      return home ? (
        <DiscoverStatus>{state === 'coming_soon' ? t.surfaces.comingSoon : copy.unavailable}</DiscoverStatus>
      ) : undefined
    }

    const label = state === 'in_chats' ? copy.open : words.add
    const name = appLocalizedCopy(app.name, locale, app.app)

    return (
      <DiscoverAction
        busy={openingApp === app.app_id}
        disabled={!appControls || openingApp === app.app_id}
        label={copy.itemAction(label, name)}
        onClick={() => runApp(app)}
      >
        {/* A bot's chat can take a few seconds to open (its room has to sync): the row says so, as
            the sidebar row does, rather than inviting a second ask. */}
        {openingApp === app.app_id ? appCopy.openingChat : label}
      </DiscoverAction>
    )
  }

  const appRow = (app: AppDescriptor, home = false) => {
    const state = discoverAppState(app, inChats(app))

    return (
      <DiscoverAppRow
        action={appAction(app, state, home)}
        app={app}
        key={app.app_id}
        locale={locale}
        onOpen={() => setOpenAppId(app.app_id)}
        state={state}
      />
    )
  }

  const appShelf = () => {
    if (apps.state === 'unavailable') {
      return (
        <StoreQuietState action={apps.onRetry ? copy.retry : undefined} onAction={apps.onRetry}>
          {copy.appsUnavailable}
        </StoreQuietState>
      )
    }

    if (apps.state === 'loading') {
      return <Loader className="mx-auto my-6 size-8" label={copy.loading} />
    }

    if (!appMatches.length) {
      return <p className="atum-store-status">{query ? copy.searchEmpty : copy.empty}</p>
    }

    return (
      <div data-discover-apps>
        {discoverAppSections(appMatches, inChats).map(section => (
          <DiscoverSection data-discover-app-section={section.state} key={section.state} label={words.appSection[section.state]}>
            {section.apps.map(app => appRow(app))}
          </DiscoverSection>
        ))}
      </div>
    )
  }

  const visibleByKind = useMemo(() => {
    const buckets: Record<MatrixStoreItem['kind'], MatrixStoreItem[]> = {
      agent: [],
      skill: [],
      pet: []
    }

    for (const item of visible) {
      buckets[item.kind].push(item)
    }

    return buckets
  }, [visible])

  const itemShelf = (kind: MatrixStoreItem['kind'], empty: ReactNode = <p className="atum-store-status">{copy.empty}</p>) => {
    const list = visibleByKind[kind]

    if (!list.length) {
      return query ? <p className="atum-store-status">{copy.searchEmpty}</p> : empty
    }

    return discoverItemSections(list, itemState).map(section => (
      <DiscoverSection data-discover-item-section={section.state} key={section.state} label={words.itemSection[section.state]}>
        {section.items.map(item => itemRow(item))}
      </DiscoverSection>
    ))
  }

  const home = () => {
    const homeApps = appsReady ? discoverHomeApps(appMatches, inChats) : []
    const storeReady = store.snapshot.state !== 'unavailable' && !(store.snapshot.state === 'loading' && !items.length)

    const kinds = (['agents', 'skills'] as const).map(id => ({
      id,
      rows: storeReady
        ? discoverHomeRows(
            visibleByKind[SHELF_KIND[id]],
            itemState,
            item => Boolean(item.featured)
          )
        : []
    }))

    const nothing = !homeApps.length && kinds.every(kind => !kind.rows.length)

    return (
      <div data-discover-home>
        {homeApps.length > 0 && (
          <DiscoverSection
            data-discover-home-section="apps"
            label={copy.apps}
            onSeeAll={() => onShelfChange('apps')}
            seeAll={words.seeAll}
            seeAllLabel={words.seeAllOf(copy.apps)}
          >
            {homeApps.map(app => appRow(app, true))}
          </DiscoverSection>
        )}
        {kinds.map(
          kind =>
            kind.rows.length > 0 && (
              <DiscoverSection
                data-discover-home-section={kind.id}
                key={kind.id}
                label={labels[kind.id]}
                onSeeAll={() => onShelfChange(kind.id)}
                seeAll={words.seeAll}
                seeAllLabel={words.seeAllOf(labels[kind.id])}
              >
                {kind.rows.map(item =>
                  itemRow(item, itemState(item) === 'coming_soon' ? t.surfaces.comingSoon : undefined)
                )}
              </DiscoverSection>
            )
        )}
        {store.snapshot.state === 'loading' && !items.length && skeleton}
        {store.snapshot.state === 'unavailable' && <div className="mt-6">{unavailable}</div>}
        {nothing && store.snapshot.state !== 'loading' && store.snapshot.state !== 'unavailable' && (
          <p className="atum-store-status">{query ? copy.searchEmpty : copy.empty}</p>
        )}
      </div>
    )
  }

  const pendingRows = () =>
    store.snapshot.pending.length > 0 && (
      <DiscoverSection data-store-pending label={copy.pendingPurchases}>
        {store.snapshot.pending.map(pending => {
          const item = storeListingForOffer(items, pending.offerId)

          const label = item
            ? localizedStoreText(item.title, locale)
            : pending.provision?.name || copy.purchaseInProgress

          return (
            <article className="ak-row atum-settings-row atum-discover-row" data-store-pending-purchase key={pending.idempotencyKey}>
              <span className="atum-discover-face">
                {item ? <StoreArt item={item} size="tile" /> : <span aria-hidden className="atum-store-art" />}
              </span>
              <span className="atum-settings-row-text">
                <span className="atum-settings-row-title atum-discover-name">
                  <span className="truncate">{label}</span>
                </span>
                <span className="atum-settings-row-help atum-discover-line">{copy.purchaseInProgress}</span>
              </span>
              <Button
                data-store-row-action
                disabled={resuming === pending.idempotencyKey}
                onClick={() => {
                  setResuming(pending.idempotencyKey)
                  setManageError(false)
                  setResumeOutcome(null)
                  void store
                    .onResume(pending.idempotencyKey)
                    .then(result => setResumeOutcome({ result, kind: item?.kind }))
                    .catch(() => setManageError(true))
                    .finally(() => setResuming(null))
                }}
                size="sm"
                variant="secondary"
              >
                {copy.checkPurchase}
              </Button>
            </article>
          )
        })}
      </DiscoverSection>
    )

  const purchased = () => {
    const entries = store.snapshot.entitlements
    const gifts = entries.filter(entry => entry.source === 'gift')

    const groups = gifts.length
      ? [
          { label: copy.purchased, entries: entries.filter(entry => entry.source !== 'gift'), gift: false },
          { label: copy.gifts, entries: gifts, gift: true }
        ].filter(group => group.entries.length)
      : [{ label: copy.purchased, entries, gift: false }]

    return (
      <div className="grid gap-2">
        {pendingRows()}
        {store.snapshot.state === 'unavailable'
          ? unavailable
          : !entries.length
            ? !store.snapshot.pending.length && <p className="atum-store-status">{copy.purchasedEmpty}</p>
            : groups.map(group => (
                <DiscoverSection data-store-gifts={group.gift || undefined} key={group.label} label={group.label}>
                  {group.entries.map(entitlement => {
                    const item = storeListingFor(items, entitlement.itemId)
                    const label = item ? localizedStoreText(item.title, locale) : copy.kind[entitlement.kind]
                    const active = entitlement.state === 'active'

                    const owner =
                      entitlement.kind === 'skill' && entitlement.assistantId
                        ? agents.find(agent => agent.assistantId === entitlement.assistantId)
                        : undefined

                    const date = entitlement.subscription
                      ? new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(
                          new Date(entitlement.subscription.renewAt)
                        )
                      : null

                    const status =
                      entitlement.subscription?.state === 'cancelled'
                        ? copy.cancelled
                        : entitlement.subscription?.state === 'lapsed'
                          ? copy.lapsed
                          : !active
                            ? copy.revoked
                            : date
                              ? copy.renews(date)
                              : entitlement.source === 'gift'
                                ? copy.gift
                                : owner
                                  ? copy.ownedBy(matrixRosterAgentName(owner, t.matrixShell.assistantName))
                                  : copy.owned

                    const openAction =
                      active &&
                      item &&
                      entitlement.kind !== 'pet' &&
                      itemOwnedForAssistant(item, entries, entitlement.assistantId ?? undefined)
                        ? (tryItem?.(item, entitlement.assistantId ?? undefined) ?? null)
                        : null

                    const canCancel =
                      active && entitlement.kind === 'agent' && entitlement.subscription?.state === 'active'

                    return (
                      <article
                        className="ak-row atum-settings-row atum-discover-row"
                        data-store-entitlement={entitlement.id}
                        key={entitlement.id}
                      >
                        <span className="atum-discover-face">
                          {item ? <StoreArt item={item} size="tile" /> : <span aria-hidden className="atum-store-art" />}
                        </span>
                        <span className="atum-settings-row-text">
                          <span className="atum-settings-row-title atum-discover-name">
                            <span className="truncate">{label}</span>
                          </span>
                          <span className="atum-settings-row-help atum-discover-line">{status}</span>
                        </span>
                        {(openAction || canCancel) && (
                          <div className="atum-store-owned-actions" data-store-row-action>
                            {canCancel && (
                              <Button
                                disabled={canceling === entitlement.id}
                                onClick={() => {
                                  setCanceling(entitlement.id)
                                  setManageError(false)
                                  void store
                                    .onCancel(entitlement.id)
                                    .catch(() => setManageError(true))
                                    .finally(() => setCanceling(null))
                                }}
                                size="sm"
                                variant="text"
                              >
                                {canceling === entitlement.id ? copy.cancelling : copy.cancelMonthly}
                              </Button>
                            )}
                            {openAction && (
                              <Button data-store-open onClick={openAction} size="sm" variant="secondary">
                                {copy.open}
                              </Button>
                            )}
                          </div>
                        )}
                      </article>
                    )
                  })}
                </DiscoverSection>
              ))}
        {manageError && (
          <NoticeBand role="status" tone="failure">
            {copy.purchaseFailed}
          </NoticeBand>
        )}
        {resumeOutcome && (
          <NoticeBand
            role="status"
            tone={
              resumeOutcome.result.outcome === 'purchased' || resumeOutcome.result.outcome === 'already_owned'
                ? 'notice'
                : 'failure'
            }
          >
            {storeOutcomeCopy(resumeOutcome.result, copy, resumeOutcome.kind)}
          </NoticeBand>
        )}
      </div>
    )
  }

  const body = () => {
    if (shelf === 'topups' && checkout) {
      return (
        <section aria-label={copy.topUp} data-store-topups>
          <MatrixCheckoutPane
            checkout={checkout}
            copy={copy}
            onDone={() => onShelfChange('featured')}
            wallet={wallet}
          />
        </section>
      )
    }

    if (shelf === 'featured') {
      return home()
    }

    if (shelf === 'apps') {
      return appShelf()
    }

    if (shelf === 'purchased') {
      return purchased()
    }

    // Loading, then the outage notice, then the shelf's own empty state, then its sections. The
    // Assistants shelf holds only hireable assistants from the Store catalog: Moon and Andy
    // are apps and live on Apps. While none is on sale it says so plainly.
    if (store.snapshot.state === 'loading' && !items.length) {
      return skeleton
    }

    if (store.snapshot.state === 'unavailable') {
      return unavailable
    }

    if (shelf === 'agents') {
      return itemShelf(
        'agent',
        <div className="atum-store-quiet" data-store-agents-soon role="status">
          <div className="grid gap-1">
            <p className="font-semibold text-(--atum-ink)">{copy.agentsSoon}</p>
            <p>{copy.agentsSoonNote}</p>
          </div>
        </div>
      )
    }

    // A top-up asked for without a checkout has nothing to show here.
    return shelf === 'topups' ? <p className="atum-store-status">{copy.empty}</p> : itemShelf(SHELF_KIND[shelf])
  }

  // The balance shows inside the top-up only (layout r2 E, owner 2026-11-24): never in the title bar,
  // the Store's foot or any browse surface.
  const walletButton =
    balance !== null && shelf === 'topups' ? (
      <div className="atum-store-wallet" data-store-wallet>
        <button
          aria-label={copy.balance(formatWhole(balance, locale))}
          aria-pressed={checkout ? shelf === 'topups' : undefined}
          className="ak-btn ak-btn--plain ak-btn--sm"
          data-store-balance
          data-store-open-topup
          disabled={!topUpAvailable}
          onClick={openTopUp}
          title={copy.balanceLabel}
          type="button"
        >
          {/* The mark stands for the word, as a currency sign does; the name keeps the sentence. */}
          <ProtonAmount amount={formatWhole(balance, locale)} spoken={`${formatWhole(balance, locale)} ${copy.protons}`} />
        </button>
      </div>
    ) : null

  const chips =
    shelfChips && shelf !== 'topups' ? (
      <DiscoverShelfChips
        current={shelf}
        label={words.shelvesLabel}
        onSelect={onShelfChange}
        shelves={CHIP_SHELVES.map(id => ({ id, label: labels[id] }))}
      />
    ) : undefined

  return (
    <section aria-label={copy.title} className="min-h-0 flex-1 overflow-y-auto" data-matrix-discover data-shelf={shelf}>
      <div className="mx-auto flex w-full max-w-[47.5rem] flex-col px-8 pt-8 pb-12">
        <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
          <div className="min-w-0 flex-1">
            {shelf === 'topups' ? (
              <DiscoverHead crumb={copy.discover} onCrumb={() => onShelfChange('featured')} title={copy.topUp} />
            ) : (
              <DiscoverHead
                chips={chips}
                crumb={shelf === 'featured' ? undefined : copy.discover}
                lead={leads[shelf]}
                onCrumb={() => onShelfChange('featured')}
                title={labels[shelf]}
              />
            )}
          </div>
          {walletButton}
        </div>
        <div className="atum-discover-body">
          {listingMissing && (
            <p className="atum-store-status mb-3" role="status">
              {copy.listingMissing}
            </p>
          )}
          {store.snapshot.state === 'stale' && shelf !== 'topups' && shelf !== 'apps' && (
            <p className="atum-store-status mb-3">{copy.stale}</p>
          )}
          {body()}
        </div>
      </div>
      <StoreDetail
        agents={agents}
        checkout={checkout}
        comingSoon={openItem && storeItemComingSoon(openItem, betaFeatures) ? t.surfaces.comingSoon : undefined}
        entitlements={store.snapshot.entitlements}
        hatchPet={hatchPet}
        item={openItem}
        onAcquire={store.onAcquire}
        onOpenChange={value => !value && setOpen(null)}
        onTopUp={topUpPage}
        preferredAssistantId={preferredAssistantId}
        readSkills={readSkills}
        tryItem={tryItem}
        wallet={wallet}
      />
      <DiscoverAppSheet
        app={sheetApp}
        onOpenChange={value => !value && setOpenAppId(null)}
        options={sheetApp ? appControls?.options?.(sheetApp) : undefined}
        primary={
          sheetApp && (sheetAppState === 'in_chats' || sheetAppState === 'add') ? (
            <button
              aria-busy={openingApp === sheetApp.app_id || undefined}
              className="ak-btn ak-btn--primary ak-btn--lg w-full"
              data-discover-app-open
              disabled={!appControls || openingApp === sheetApp.app_id}
              onClick={() => {
                setOpenAppId(null)
                runApp(sheetApp)
              }}
              type="button"
            >
              {sheetAppState === 'in_chats' ? words.openChat : words.addToAtum}
            </button>
          ) : undefined
        }
        state={sheetAppState}
      />
    </section>
  )
}
