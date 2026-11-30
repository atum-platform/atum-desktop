import type { KeyboardEvent, ReactNode } from 'react'

import { AppCatalogAvatar } from '@/app/atum/app-catalog-presentation'
import { ProtonAmount } from '@/components/brand/proton-mark'
import { VerifiedMark } from '@/components/verified-mark'
import { cn } from '@/lib/utils'

import { type AppDescriptor, appLocalizedCopy } from '../../../shared/app-catalog'
import { appVerificationTier } from '../../../shared/verification'
import { SettingsSection } from '../settings-row'
import { microProtons } from '../wallet-ui'

import type { DiscoverCopy } from './discover-copy'
import type { DiscoverItemState } from './discover-sections'
import { isHatchListing, type MatrixStoreListing } from './hatch-listing'
import { localizedStoreText, StoreArt } from './store-card'
import type { MatrixStoreCopy } from './store-copy'

/**
 * Discover's parts (owner 2026-11-29, "A for Discover"), built from the Settings revamp's: a
 * display title with one line under it, small section labels and Kit groups of rows. A row is a
 * face shaped by kind, a name, one line and at most one action on the right edge.
 */

/** A page's head: on a shelf, "Discover" above its name; one line under it; the shelf chips when
 *  the store sidebar is folded away. */
export function DiscoverHead({
  chips,
  crumb,
  lead,
  onCrumb,
  title
}: {
  chips?: ReactNode
  crumb?: string
  lead?: string
  onCrumb?(): void
  title: string
}) {
  return (
    <header className="atum-discover-head" data-discover-head>
      {crumb && (
        <button className="atum-discover-crumb" data-discover-crumb onClick={onCrumb} type="button">
          {crumb}
        </button>
      )}
      <h2 className="[font:var(--ak-t-display)] text-(--ak-ink)">{title}</h2>
      {lead && <p className="atum-discover-lead">{lead}</p>}
      {chips}
    </header>
  )
}

/** The shelves as one row of chips, for a folded sidebar (mockup a-04). */
export function DiscoverShelfChips<T extends string>({
  current,
  label,
  onSelect,
  shelves
}: {
  current: T
  label: string
  onSelect(shelf: T): void
  shelves: ReadonlyArray<{ id: T; label: string }>
}) {
  return (
    <nav aria-label={label} className="atum-discover-chips" data-discover-chips>
      {shelves.map(shelf => (
        <button
          aria-current={current === shelf.id ? 'page' : undefined}
          className="atum-discover-chip"
          data-discover-chip={shelf.id}
          key={shelf.id}
          onClick={() => onSelect(shelf.id)}
          type="button"
        >
          {shelf.label}
        </button>
      ))}
    </nav>
  )
}

/** A section: its label (the entry's state or kind), "See all" on the home, one group of rows. */
export function DiscoverSection({
  children,
  label,
  onSeeAll,
  seeAll,
  seeAllLabel,
  ...props
}: {
  children: ReactNode
  label: string
  onSeeAll?(): void
  seeAll?: string
  seeAllLabel?: string
} & { [key: `data-${string}`]: string | boolean | undefined }) {
  return (
    <SettingsSection
      action={
        onSeeAll && seeAll ? (
          <button
            aria-label={seeAllLabel}
            className="atum-discover-see-all"
            data-discover-see-all
            onClick={onSeeAll}
            type="button"
          >
            {seeAll}
          </button>
        ) : undefined
      }
      className="atum-discover-section"
      title={label}
      {...props}
    >
      {children}
    </SettingsSection>
  )
}

/**
 * One row. A click anywhere opens the entry's sheet (Enter or Space with the row focused does the
 * same); the action is the row's last cell and does its own thing.
 */
export function DiscoverRow({
  action,
  face,
  line,
  lineProps,
  onOpen,
  title,
  ...props
}: {
  action?: ReactNode
  face: ReactNode
  line?: ReactNode
  lineProps?: { [key: `data-${string}`]: string | boolean | undefined }
  onOpen(): void
  title: ReactNode
} & { [key: `data-${string}`]: string | boolean | undefined }) {
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) {
      event.preventDefault()
      onOpen()
    }
  }

  return (
    <article
      aria-haspopup="dialog"
      className="ak-row atum-settings-row atum-discover-row"
      onClick={onOpen}
      onKeyDown={onKeyDown}
      tabIndex={0}
      {...props}
    >
      <span className="atum-discover-face">{face}</span>
      <span className="atum-settings-row-text">
        <span className="atum-settings-row-title atum-discover-name">{title}</span>
        {line && (
          <span className="atum-settings-row-help atum-discover-line" {...lineProps}>
            {line}
          </span>
        )}
      </span>
      {action}
    </article>
  )
}

/** An action cell: the one button at a row's right edge. Its click never also opens the sheet. */
export function DiscoverAction({
  busy,
  children,
  disabled,
  label,
  onClick
}: {
  busy?: boolean
  children: ReactNode
  disabled?: boolean
  label?: string
  onClick(): void
}) {
  return (
    <button
      aria-busy={busy || undefined}
      aria-label={label}
      className="ak-btn ak-btn--sm atum-discover-action"
      data-store-row-action
      disabled={disabled}
      onClick={event => {
        event.stopPropagation()
        onClick()
      }}
      onKeyDown={event => event.stopPropagation()}
      type="button"
    >
      {children}
    </button>
  )
}

/** A quiet word where a row has no action (a "Coming soon" row on the home): never a button. */
export function DiscoverStatus({ children }: { children: ReactNode }) {
  return (
    <span className="atum-settings-status" data-discover-row-status>
      {children}
    </span>
  )
}

/** What an item's button says: Open when it is yours, else its price (the mark and the number,
 *  "/ mo" for a monthly hire), else Get. Prices appear here and nowhere else on a row. */
export function discoverItemPrice(
  item: MatrixStoreListing,
  copy: MatrixStoreCopy,
  words: DiscoverCopy,
  locale: string
): { amount: string; monthly: boolean; spoken: string } | null {
  const offer = item.offer

  if (!offer || offer.priceMicroProtons <= 0) {
    return null
  }

  const amount = microProtons(offer.priceMicroProtons, locale)
  const monthly = offer.billingInterval === 'month'

  return { amount, monthly, spoken: `${amount} ${copy.protons}${monthly ? ` ${words.perMonth}` : ''}` }
}

/** A Store item's row: its tile (round for an assistant), name, one line and one action. */
export function DiscoverItemRow({
  copy,
  item,
  locale,
  onOpen,
  state,
  status,
  words
}: {
  copy: MatrixStoreCopy
  item: MatrixStoreListing
  locale: string
  onOpen(): void
  /** `coming_soon` has no button: its section label says why, or on the home this quiet word. */
  state: DiscoverItemState
  status?: string
  words: DiscoverCopy
}) {
  const title = localizedStoreText(item.title, locale)
  const summary = localizedStoreText(item.summary, locale)
  const price = state === 'available' ? discoverItemPrice(item, copy, words, locale) : null
  const hatch = isHatchListing(item)
  const label = state === 'ready' ? copy.open : (price?.spoken ?? copy.get)

  return (
    <DiscoverRow
      action={
        state === 'coming_soon' ? (
          status && <DiscoverStatus>{status}</DiscoverStatus>
        ) : (
          <DiscoverAction label={copy.itemAction(label, title)} onClick={onOpen}>
            {price ? (
              <>
                <ProtonAmount amount={price.amount} spoken={`${price.amount} ${copy.protons}`} />
                {price.monthly && <span aria-hidden>{words.perMonth}</span>}
              </>
            ) : (
              label
            )}
          </DiscoverAction>
        )
      }
      data-store-coming-soon={state === 'coming_soon' || undefined}
      data-store-item={item.itemId}
      data-store-item-state={state}
      face={<StoreArt item={item} size="tile" />}
      line={hatch ? copy.hatchFromPhoto : summary}
      lineProps={hatch ? { 'data-store-hatch-hint': true } : undefined}
      onOpen={onOpen}
      title={<span className="truncate">{title}</span>}
    />
  )
}

/** An app's name with its verification mark, as every app surface draws it. */
export function DiscoverAppName({ app, locale }: { app: AppDescriptor; locale: string }) {
  return (
    <>
      <span className="truncate">{appLocalizedCopy(app.name, locale, app.app)}</span>
      <VerifiedMark subject="app" tier={appVerificationTier(app)} />
    </>
  )
}

/** An app's row: its squircle, name, one line and Open, Add or nothing. */
export function DiscoverAppRow({
  action,
  app,
  locale,
  onOpen,
  state
}: {
  action?: ReactNode
  app: AppDescriptor
  locale: string
  onOpen(): void
  state: string
}) {
  return (
    <DiscoverRow
      action={action}
      data-store-app={app.app_id}
      data-store-app-state={state}
      face={<span className="ak-appicon-frame shrink-0"><AppCatalogAvatar app={app} className={cn('atum-discover-app-face')} locale={locale} tile /></span>}
      line={app.subtitle ? appLocalizedCopy(app.subtitle, locale, '') : undefined}
      onOpen={onOpen}
      title={<DiscoverAppName app={app} locale={locale} />}
    />
  )
}
