import { useStore } from '@nanostores/react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'

import {
  acquireWorkPetOffer,
  needsFreePetAcquisition,
  needsPetAcquisition,
  WorkPetAcquireDialog
} from '@/app/atum/adopt-pet-dialog'
import { PriceTag } from '@/app/atum/price-tag'
import { useGatewayRequest } from '@/app/gateway/hooks/use-gateway-request'
import { Skeleton } from '@/components/ui/skeleton'
import { useI18n } from '@/i18n'
import { isAcquirable } from '@/lib/atum-price'
import { Egg, Loader2 } from '@/lib/icons'
import { $atumAccountScopeId } from '@/store/atum-messaging'
import { $atumShellEnabled } from '@/store/atum-shell'
import { refreshAtumStoreCatalog } from '@/store/atum-store-catalog'
import { $storePetRows } from '@/store/atum-store-pets'
import { $petInfo, type PetInfo } from '@/store/pet'
import {
  $petBusy,
  $petGallery,
  $petGalleryStatus,
  adoptWorkPet,
  loadPetGallery,
  rankedGalleryPets,
  type StorePetRow
} from '@/store/pet-gallery'
import { openPetGenerate } from '@/store/pet-generate'
import { $gatewayState } from '@/store/session'

import { petSettingsHref } from '../settings/pet-settings'

import { AdoptCelebration } from './adopt-celebration'
import { LivePetCard } from './live-card'
import { MeetStage } from './meet-stage'
import { $petSheets } from './store'

/**
 * The Pet Store: a shelf of living pets for Work.
 *
 * Pets are owner-level and live in Work, so adopting sets the owner's Work pet directly
 * without asking "for which assistant?".
 */

const SHELF_CAP = 24

export function PetStoreView() {
  const { locale, t } = useI18n()
  const copy = t.atum.pets
  const navigate = useNavigate()
  const { requestGateway } = useGatewayRequest()
  const gatewayState = useStore($gatewayState)
  const gallery = useStore($petGallery)
  const rows = useStore($storePetRows)
  const status = useStore($petGalleryStatus)
  const busySlug = useStore($petBusy)
  const petInfo = useStore($petInfo)
  const accountId = useStore($atumAccountScopeId)
  const [query, setQuery] = useState('')
  const [ownedOnly, setOwnedOnly] = useState(false)
  const [meeting, setMeeting] = useState<StorePetRow | null>(null)
  const [acquiring, setAcquiring] = useState<{ pet: StorePetRow; offer?: StorePetRow['storeOffer'] } | null>(null)
  const [activeWorkSlug, setActiveWorkSlug] = useState<string | null>(null)
  const [celebrating, setCelebrating] = useState<null | { pet: StorePetRow; sheet: null | PetInfo }>(null)

  useEffect(() => {
    if (gatewayState === 'open') {
      void loadPetGallery(requestGateway)
    }
  }, [gatewayState, requestGateway])

  useEffect(() => {
    const readPet = window.atumMatrix?.work?.readPet

    if (!readPet) {
      return
    }

    let alive = true
    void readPet()
      .then(view => {
        if (!alive) {
          return
        }

        const slug =
          view.selection.pet?.enabled && view.selection.pet.ref?.kind === 'bundled'
            ? view.selection.pet.ref.slug
            : view.standIn && view.sprite?.slug
              ? view.sprite.slug
              : null

        setActiveWorkSlug(slug)
      })
      .catch(() => {})

    return () => {
      alive = false
    }
  }, [accountId])

  useEffect(() => {
    if (accountId || window.atumMatrix?.store) {
      void refreshAtumStoreCatalog().catch(() => null)
    }
  }, [accountId])

  const pets = gallery?.pets ?? []
  const loading = status === 'loading' && pets.length === 0
  const merged = useMemo(() => (gallery ? { ...gallery, pets: rows } : null), [gallery, rows])
  const rankedAll = useMemo(() => rankedGalleryPets(merged, query), [merged, query])
  const ranked = useMemo(() => (ownedOnly ? rankedAll.filter(pet => pet.owned) : rankedAll), [ownedOnly, rankedAll])
  const fromAtum = useMemo(() => ranked.filter(pet => pet.bundled), [ranked])
  const popular = useMemo(() => ranked.filter(pet => !pet.bundled && pet.curated).slice(0, SHELF_CAP), [ranked])
  const searching = query.trim().length > 0

  const isActivePet = (slug: string) =>
    activeWorkSlug === slug || (activeWorkSlug === null && Boolean(petInfo.enabled) && petInfo.slug === slug)

  const owners = (slug: string) => (isActivePet(slug) ? ['Work'] : [])

  const formatAmount = (amount: number) => new Intl.NumberFormat(locale).format(amount)

  const adoptDirectly = useCallback(
    async (pet: StorePetRow) => {
      if (needsPetAcquisition(pet)) {
        setMeeting(null)
        setAcquiring({ pet })

        return
      }

      if (needsFreePetAcquisition(pet) && pet.storeOffer) {
        const outcome = await acquireWorkPetOffer(pet, pet.storeOffer, accountId)

        if (outcome.kind === 'offer_changed') {
          setMeeting(null)
          setAcquiring({ pet, offer: outcome.offer })

          return
        }

        if (outcome.kind !== 'completed' && outcome.kind !== 'already_owned') {
          return
        }
      }

      const ok = await adoptWorkPet(requestGateway, pet.slug, t.atum.discover.adoptFailed)

      if (ok) {
        setActiveWorkSlug(pet.slug)
        setMeeting(null)
        setCelebrating({ pet, sheet: $petSheets.get()[pet.slug] ?? null })
      }
    },
    [accountId, requestGateway, t.atum.discover.adoptFailed]
  )

  const pill = (pet: StorePetRow) => {
    const adopted = isActivePet(pet.slug)
    const offerable = adopted || pet.owned || isAcquirable(pet.price)
    const busy = busySlug === pet.slug

    return (
      <button
        aria-busy={busy || undefined}
        className={`shrink-0 rounded-full px-3.5 py-[7px] text-(length:--atum-t-control) font-medium ${adopted ? 'bg-(--atum-hover) text-(--atum-ink) hover:bg-(--atum-pressed)' : 'bg-(--atum-ink) text-(--atum-on-accent)'} ${offerable ? '' : 'opacity-50'}`}
        data-atum-adopt={pet.slug}
        disabled={!offerable || busy}
        onClick={event => {
          event.stopPropagation()
          void adoptDirectly(pet)
        }}
        type="button"
      >
        {busy ? (
          <Loader2 aria-hidden className="size-4 animate-spin" />
        ) : adopted || pet.owned ? (
          t.atum.discover.adopt
        ) : (
          <PriceTag copy={t.atum.discover} formatAmount={formatAmount} price={pet.price} />
        )}
      </button>
    )
  }

  const shelf = (title: string, items: StorePetRow[], testId: string) =>
    items.length === 0 ? null : (
      <section data-testid={testId}>
        <div className="mb-3.5 text-(length:--atum-t-label) font-semibold uppercase tracking-[0.06em] text-(--atum-ink-faint)">{title}</div>
        <div className="grid grid-cols-[repeat(auto-fill,minmax(9rem,1fr))] gap-3.5">
          {items.map(pet => (
            <LivePetCard key={pet.slug} onOpen={() => setMeeting(pet)} owners={owners(pet.slug)} pet={pet}>
              {pet.owned && (
                <span className="-mt-2 text-(length:--atum-t-caption) text-(--atum-ink-faint)" data-atum-owned-badge>{t.atum.discover.owned}</span>
              )}
              {pill(pet)}
            </LivePetCard>
          ))}
        </div>
      </section>
    )

  return (
    <section aria-label={copy.title} className="relative flex h-full min-w-0 flex-1 flex-col overflow-hidden" data-atum-pet-store>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex w-full max-w-[56rem] flex-col gap-10 px-10 pb-10 pt-9">
          <header className="flex flex-col gap-2">
            <h1 className="text-[1.375rem] font-semibold text-(--atum-ink)">{copy.title}</h1>
            <p className="max-w-[40rem] text-(length:--atum-t-control) leading-[1.45] text-(--atum-ink-muted)">{copy.subtitle}</p>
            <input
              aria-label={t.atum.agents.petSearch}
              className="atum-input mt-2 w-full max-w-[24rem]"
              onChange={event => setQuery(event.target.value)}
              placeholder={t.atum.agents.petSearch}
              spellCheck={false}
              value={query}
            />
            <div className="mt-2 flex items-center gap-2">
              <button
                aria-pressed={ownedOnly}
                className={`rounded-full px-3.5 py-[7px] text-(length:--atum-t-control) font-medium transition-colors ${ownedOnly ? 'bg-(--atum-ink) text-(--atum-on-accent)' : 'bg-(--atum-hover) text-(--atum-ink) hover:bg-(--atum-pressed)'}`}
                data-atum-owned-filter
                onClick={() => setOwnedOnly(current => !current)}
                type="button"
              >
                {t.atum.discover.owned}
              </button>
            </div>
            <button
              className="mt-1 self-start text-(length:--atum-t-control) text-(--atum-ink-muted) underline underline-offset-2 hover:text-(--atum-ink)"
              data-atum-manage-pets
              onClick={() => navigate(petSettingsHref($atumShellEnabled.get()))}
              type="button"
            >
              {t.atum.discover.manageInstalled}
            </button>
          </header>

          {loading ? (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(9rem,1fr))] gap-3.5">
              {Array.from({ length: 8 }, (_, i) => <Skeleton className="h-44 rounded-[var(--atum-r-group)]" key={i} />)}
            </div>
          ) : pets.length === 0 ? (
            <p className="text-(length:--atum-t-control) text-(--atum-ink-muted)">{t.atum.agents.petUnreachable}</p>
          ) : searching ? (
            ranked.length === 0 ? (
              <p className="wrap-anywhere text-(length:--atum-t-control) text-(--atum-ink-muted)">{t.atum.agents.petNoMatch(query)}</p>
            ) : (
              shelf(copy.results, ranked.slice(0, SHELF_CAP * 2), 'pet-store-results')
            )
          ) : (
            <>
              {ownedOnly && ranked.length === 0 && (
                <p className="text-(length:--atum-t-control) text-(--atum-ink-muted)">{t.atum.discover.ownedEmpty}</p>
              )}
              {shelf(copy.fromAtum, fromAtum, 'pet-store-atum')}
              {shelf(copy.popular, popular, 'pet-store-popular')}
              <section data-testid="pet-store-hatch">
                <div className="mb-3.5 text-(length:--atum-t-label) font-semibold uppercase tracking-[0.06em] text-(--atum-ink-faint)">{copy.hatchTitle}</div>
                <article className="atum-glass-card flex items-center gap-4 rounded-[var(--atum-r-group)] p-[1.125rem]">
                  <span aria-hidden className="atum-avatar grid size-12 shrink-0 place-items-center bg-(--atum-sunk) text-(--atum-ink)">
                    <Egg className="size-5" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[0.9375rem] font-semibold text-(--atum-ink)">{copy.hatchLead}</span>
                    <span className="mt-[3px] block text-(length:--atum-t-control) leading-[1.45] text-(--atum-ink-muted)">{copy.hatchBody}</span>
                  </span>
                  <button
                    className="shrink-0 rounded-full bg-(--atum-ink) px-3.5 py-[7px] text-(length:--atum-t-control) font-medium text-(--atum-on-accent)"
                    data-atum-hatch
                    onClick={() => openPetGenerate()}
                    type="button"
                  >
                    {copy.hatchAction}
                  </button>
                </article>
              </section>
            </>
          )}
        </div>
      </div>

      <MeetStage
        onAdopt={() => meeting && void adoptDirectly(meeting)}
        onOpenChange={open => { if (!open) {setMeeting(null)} }}
        owners={meeting ? owners(meeting.slug) : []}
        pet={meeting}
      />
      <WorkPetAcquireDialog
        initialOffer={acquiring?.offer ?? null}
        onAdopted={pet => {
          setActiveWorkSlug(pet.slug)
          setCelebrating({ pet, sheet: $petSheets.get()[pet.slug] ?? null })
        }}
        onOpenChange={open => { if (!open) {setAcquiring(null)} }}
        pet={acquiring?.pet ?? null}
      />
      {celebrating && (
        <AdoptCelebration
          assistantName="Work"
          onDone={() => setCelebrating(null)}
          petName={celebrating.pet.displayName}
          sheet={celebrating.sheet}
        />
      )}
    </section>
  )
}
