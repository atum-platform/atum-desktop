// RETIRED legacy commerce (pre-Matrix app): its Proton sale is removed and the platform switched its wallet spending and rewards off on 2026-10-05; see atum-platform docs/archive/legacy-desktop-checkout.
import { useStore } from '@nanostores/react'
import { useEffect, useMemo, useState } from 'react'

import { useGatewayRequest } from '@/app/gateway/hooks/use-gateway-request'
import { PetThumb } from '@/components/pet/pet-thumb'
import { Skeleton } from '@/components/ui/skeleton'
import { useI18n } from '@/i18n'
import { isAcquirable } from '@/lib/atum-price'
import { Loader2 } from '@/lib/icons'
import { $atumAccountScopeId } from '@/store/atum-messaging'
import { refreshAtumStoreCatalog } from '@/store/atum-store-catalog'
import { $storePetRows } from '@/store/atum-store-pets'
import { $petInfo } from '@/store/pet'
import {
  $petBusy,
  $petGallery,
  $petGalleryStatus,
  adoptWorkPet,
  loadPetGallery,
  loadPetThumb,
  rankedGalleryPets,
  type StorePetRow
} from '@/store/pet-gallery'
import { $gatewayState } from '@/store/session'

import {
  acquireWorkPetOffer,
  needsFreePetAcquisition,
  needsPetAcquisition,
  WorkPetAcquireDialog
} from './adopt-pet-dialog'
import { PriceTag } from './price-tag'
import { useOpenStorefront } from './use-open-storefront'

/**
 * Pets in Discover — featured strip for the owner-level Work pet.
 * Adopting sets the Work pet directly without asking "for which assistant?".
 */

const FEATURED = 3

export interface DiscoverPetsSectionProps {
  onOpenStore?: () => void
}

export function DiscoverPetsSection({ onOpenStore }: DiscoverPetsSectionProps) {
  const { locale, t } = useI18n()
  const copy = t.atum.discover
  const { requestGateway } = useGatewayRequest()
  const openStorefront = useOpenStorefront()
  const gatewayState = useStore($gatewayState)
  const gallery = useStore($petGallery)
  const rows = useStore($storePetRows)
  const status = useStore($petGalleryStatus)
  const busySlug = useStore($petBusy)
  const petInfo = useStore($petInfo)
  const accountId = useStore($atumAccountScopeId)
  const [activeWorkSlug, setActiveWorkSlug] = useState<string | null>(null)
  const [acquiring, setAcquiring] = useState<{ pet: StorePetRow; offer?: StorePetRow['storeOffer'] } | null>(null)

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

  const featured = useMemo(() => {
    const all = rankedGalleryPets(gallery ? { ...gallery, pets: rows } : null, '')

    return [...all.filter(pet => pet.bundled), ...all.filter(pet => !pet.bundled && pet.curated)].slice(0, FEATURED)
  }, [gallery, rows])

  const isActive = (slug: string) =>
    activeWorkSlug === slug || (activeWorkSlug === null && Boolean(petInfo.enabled) && petInfo.slug === slug)

  const thumb = (pet: StorePetRow, size: number) => (
    <PetThumb alt={pet.displayName} load={(slug, url) => loadPetThumb(requestGateway, slug, url)} size={size} slug={pet.slug} url={pet.spritesheetUrl} />
  )

  const formatAmount = (amount: number) => new Intl.NumberFormat(locale).format(amount)

  const adoptPill = (pet: StorePetRow) => {
    const adopted = isActive(pet.slug)
    const offerable = adopted || pet.owned || isAcquirable(pet.price)
    const busy = busySlug === pet.slug

    return (
      <button
        aria-busy={busy || undefined}
        className={`shrink-0 rounded-(--control-radius) px-3.5 py-[7px] text-(length:--atum-t-control) font-medium ${adopted ? 'bg-(--atum-hover) text-(--atum-ink) hover:bg-(--atum-pressed)' : 'bg-(--atum-ink) text-(--atum-on-accent)'} ${offerable ? '' : 'opacity-50'}`}
        data-atum-adopt={pet.slug}
        disabled={!offerable || busy}
        onClick={event => {
          event.stopPropagation()

          if (needsPetAcquisition(pet)) {
            setAcquiring({ pet })

            return
          }

          void (async () => {
            if (needsFreePetAcquisition(pet) && pet.storeOffer) {
              const outcome = await acquireWorkPetOffer(pet, pet.storeOffer, accountId)

              if (outcome.kind === 'offer_changed') {
                setAcquiring({ pet, offer: outcome.offer })

                return
              }

              if (outcome.kind !== 'completed' && outcome.kind !== 'already_owned') {
                return
              }
            }

            const ok = await adoptWorkPet(requestGateway, pet.slug, copy.adoptFailed)

            if (ok) {
              setActiveWorkSlug(pet.slug)
            }
          })()
        }}
        type="button"
      >
        {busy ? (
          <Loader2 aria-hidden className="size-4 animate-spin" />
        ) : adopted || pet.owned ? (
          copy.adopt
        ) : (
          <PriceTag copy={copy} formatAmount={formatAmount} price={pet.price} />
        )}
      </button>
    )
  }

  return (
    <div data-testid="discover-pets">
      <div className="mb-1 text-(length:--atum-t-label) font-semibold uppercase tracking-[0.06em] text-(--atum-ink-faint)">{copy.petsSection}</div>
      <p className="mb-3.5 text-(length:--atum-t-control) leading-[1.45] text-(--atum-ink-muted)">{copy.petsIntro}</p>

      {loading ? (
        <div className="mb-3.5 grid grid-cols-3 gap-3.5">
          {Array.from({ length: 3 }, (_, i) => <Skeleton className="h-40 rounded-[var(--atum-r-group)]" key={i} />)}
        </div>
      ) : pets.length === 0 ? (
        <p className="mb-3.5 text-(length:--atum-t-control) text-(--atum-ink-muted)">{t.atum.agents.petUnreachable}</p>
      ) : null}

      {featured.length > 0 && (
        <div className="mb-3.5 grid grid-cols-3 gap-3.5" data-testid="discover-pets-featured">
          {featured.map(pet => (
            <article className="atum-glass-card flex flex-col items-center gap-3 rounded-[var(--atum-r-group)] p-[1.125rem]" data-featured-pet={pet.slug} key={pet.slug}>
              {thumb(pet, 96)}
              <span className="block w-full truncate text-center text-[0.9375rem] font-semibold text-(--atum-ink)">{pet.displayName}</span>
              {pet.owned && <span className="-mt-2 text-(length:--atum-t-caption) text-(--atum-ink-faint)" data-atum-owned-badge>{copy.owned}</span>}
              {adoptPill(pet)}
            </article>
          ))}
        </div>
      )}

      <button
        className="rounded-(--control-radius) bg-(--atum-ink) px-4 py-2 text-(length:--atum-t-control) font-medium text-(--atum-on-accent)"
        data-atum-open-pet-store
        onClick={() => {
          openStorefront('pets')
          onOpenStore?.()
        }}
        type="button"
      >
        {t.atum.pets.openStore}
      </button>

      <WorkPetAcquireDialog
        initialOffer={acquiring?.offer ?? null}
        onAdopted={pet => setActiveWorkSlug(pet.slug)}
        onOpenChange={open => { if (!open) {setAcquiring(null)} }}
        pet={acquiring?.pet ?? null}
      />
    </div>
  )
}
