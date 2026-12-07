import { useStore } from '@nanostores/react'
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'

import { useOpenStorefront } from '@/app/atum/use-open-storefront'
import { useGatewayRequest } from '@/app/gateway/hooks/use-gateway-request'
import { $work } from '@/app/work/store'
import { PetThumb } from '@/components/pet/pet-thumb'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { Skeleton } from '@/components/ui/skeleton'
import { Tip } from '@/components/ui/tooltip'
import { useI18n } from '@/i18n'
import { triggerHaptic } from '@/lib/haptics'
import { Download, Loader2, PawPrint, Pencil, Trash2 } from '@/lib/icons'
import { selectableCardClass } from '@/lib/selectable-card'
import { cn } from '@/lib/utils'
import { $petInfo, $petRoam, setPetRoam } from '@/store/pet'
import {
  $petBusy,
  $petGallery,
  $petGalleryError,
  $petGalleryStatus,
  adoptPet,
  clampPetScale,
  exportPet as exportPetAction,
  type GalleryPet,
  loadPetGallery,
  loadPetThumb,
  PET_SCALE_DEFAULT,
  PET_SCALE_MAX,
  PET_SCALE_MIN,
  rankedGalleryPets,
  removePet as removePetAction,
  renamePet as renamePetAction,
  setPetEnabled,
  setPetScale
} from '@/store/pet-gallery'
import { $gatewayState } from '@/store/session'

import type { AtumPetBinding } from '../../../shared/atum-account-preferences'
import { MATRIX_PET_DEFAULT_SCALE, type MatrixPetReference } from '../../../shared/matrix-pet'
import type { WorkPetCatalog, WorkPetView } from '../../../shared/matrix-work'
import { SETTINGS_ROUTE } from '../routes'

import { ListRow, SectionHeading } from './primitives'

/**
 * Stable anchor for "Pet settings" deep links. Menus hand this id over as the
 * route hash (`/settings?tab=…#atum-pet-settings`) and the section scrolls
 * itself into view on arrival — react-router does not scroll to fragments.
 */
export const PET_SETTINGS_SECTION_ID = 'atum-pet-settings'

/**
 * Where a "Pet settings" menu item lands. Under the Atum shell pets are a
 * consumer feature and their settings live in the consumer General view
 * (`atum:general`); the legacy shell keeps them in Appearance
 * (`config:appearance`).
 */
export function petSettingsHref(atumShell: boolean): string {
  return `${SETTINGS_ROUTE}?tab=${atumShell ? 'atum:general' : 'config:appearance'}#${PET_SETTINGS_SECTION_ID}`
}

interface WorkPetChoice {
  key: string
  ref: MatrixPetReference
  name: string
  subtitle: string
  personal: boolean
}

function workPetChoices(catalog: WorkPetCatalog | undefined): WorkPetChoice[] {
  if (!catalog) {
    return []
  }

  const house: WorkPetChoice[] = catalog.items
    .filter(item => item.access === 'owned' || item.access === 'visiting')
    .map(item => ({
      key: `bundled:${item.slug}`,
      ref: item.ref,
      name: item.name,
      subtitle: item.slug,
      personal: false
    }))

  const personal: WorkPetChoice[] = catalog.personal
    .filter(pet => !pet.deleted_at)
    .map(pet => ({
      key: `personal:${pet.pet_id}`,
      ref: { kind: 'personal', pet_id: pet.pet_id },
      name: pet.display_name,
      subtitle: pet.pet_id.slice(0, 8),
      personal: true
    }))

  return [...personal, ...house]
}

function sameRef(left: AtumPetBinding['ref'] | undefined, right: MatrixPetReference): boolean {
  if (!left) {
    return false
  }

  return left.kind === 'bundled' && right.kind === 'bundled'
    ? left.slug === right.slug
    : left.kind === 'personal' && right.kind === 'personal'
      ? left.pet_id === right.pet_id
      : false
}

function activeWorkRef(view: WorkPetView | undefined): AtumPetBinding['ref'] | undefined {
  if (!view) {
    return undefined
  }

  if (view.selection.pet?.ref) {
    return view.selection.pet.ref
  }

  if (view.standIn && view.sprite?.slug === 'gigi') {
    return { kind: 'bundled', slug: 'gigi' }
  }

  return null
}

/**
 * Owner-level Work pet settings bound to `/api/matrix/v1/work/pet`.
 * Keeps Show/Hide, pet choice, size, and roaming synced across Work, Settings, and Pop-out.
 */
function WorkPetSettings() {
  const { t } = useI18n()
  const copy = t.settings.appearance.pet
  const openStorefront = useOpenStorefront()
  const roam = useStore($petRoam)
  const { hash } = useLocation()
  const rootRef = useRef<HTMLDivElement | null>(null)
  const scaleTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  const [view, setView] = useState<WorkPetView | undefined>(undefined)
  const [catalog, setCatalog] = useState<WorkPetCatalog | undefined>(undefined)
  const [loading, setLoading] = useState(true)
  const [busyKey, setBusyKey] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [scaleDraft, setScaleDraft] = useState<number>(MATRIX_PET_DEFAULT_SCALE)
  const readSeq = useRef(0)

  const workProjection = useStore($work)
  const workBridge = window.atumMatrix?.work
  const workEnabled = workProjection?.view !== 'off'

  const load = useCallback(async () => {
    if (!workBridge?.readPet) {
      return
    }

    const seq = ++readSeq.current
    setLoading(true)
    setError(null)

    try {
      const next = await workBridge.readPet()

      if (seq !== readSeq.current) {
        return
      }

      setView(next)
      setScaleDraft(next.selection.pet?.scale ?? next.sprite?.scale ?? MATRIX_PET_DEFAULT_SCALE)

      if (typeof next.roaming === 'boolean') {
        setPetRoam(next.roaming)
      }

      if (next.catalog) {
        setCatalog(next.catalog)
      } else if (!next.catalogUnavailable && workBridge.readPetCatalog) {
        void workBridge
          .readPetCatalog()
          .then(nextCatalog => {
            if (seq === readSeq.current) {
              setCatalog(nextCatalog)
            }
          })
          .catch(() => {})
      }
    } catch {
      if (seq === readSeq.current) {
        setView(undefined)
        setError(copy.unreachable)
      }
    } finally {
      if (seq === readSeq.current) {
        setLoading(false)
      }
    }
  }, [copy.unreachable, workBridge])

  useEffect(() => {
    if (hash === `#${PET_SETTINGS_SECTION_ID}`) {
      rootRef.current?.scrollIntoView?.({ block: 'start' })
    }
  }, [hash])

  useEffect(() => {
    void load()

    return () => {
      clearTimeout(scaleTimerRef.current)
    }
  }, [load])

  const choices = workPetChoices(catalog)
  const currentRef = activeWorkRef(view)
  const enabled = Boolean(view && (view.selection.pet ? view.selection.pet.enabled && Boolean(view.selection.pet.ref) : view.standIn))
  const canEdit = Boolean(workBridge?.writePet && view && view.freshness === 'current' && !busyKey)

  const commit = async (key: string, nextPet: AtumPetBinding, fallbackMessage: string) => {
    if (!workBridge?.writePet || !view || view.freshness !== 'current') {
      return
    }

    setBusyKey(key)
    setError(null)

    try {
      const updated = await workBridge.writePet(view.selection.revision, nextPet)
      setView(updated)
      setScaleDraft(updated.selection.pet?.scale ?? nextPet.scale)
      triggerHaptic('crisp')
    } catch (failure) {
      const isConflict = String(failure).includes('conflict')
      setError(isConflict ? copy.restartHint : fallbackMessage)

      if (isConflict) {
        void load()
      }
    } finally {
      setBusyKey(null)
    }
  }

  const selectChoice = (choice: WorkPetChoice) => {
    const scale = view?.selection.pet?.scale ?? MATRIX_PET_DEFAULT_SCALE
    void commit(choice.key, { ref: choice.ref, enabled: true, scale }, copy.adoptFailed(choice.name))
  }

  const toggle = (on: boolean) => {
    if (!view || view.freshness !== 'current') {
      return
    }

    const scale = view.selection.pet?.scale ?? view.sprite?.scale ?? MATRIX_PET_DEFAULT_SCALE
    const ref = currentRef ?? choices[0]?.ref ?? null

    if (on && !ref) {
      setError(copy.noneAvailable)

      return
    }

    void commit('toggle', { ref, enabled: on, scale }, on ? copy.turnOnFailed : copy.turnOffFailed)
  }

  const changeScale = (raw: number) => {
    const next = clampPetScale(raw)
    setScaleDraft(next)
    triggerHaptic('selection')
    clearTimeout(scaleTimerRef.current)

    if (!view || view.freshness !== 'current' || !currentRef) {
      return
    }

    const revision = view.selection.revision
    const binding: AtumPetBinding = { ref: currentRef, enabled, scale: next }

    scaleTimerRef.current = setTimeout(() => {
      if (!workBridge?.writePet) {
        return
      }

      void workBridge
        .writePet(revision, binding)
        .then(updated => {
          setView(updated)
          setScaleDraft(updated.selection.pet?.scale ?? next)
        })
        .catch(() => {
          void load()
        })
    }, 200)
  }

  const browseDiscover = () => openStorefront('pets')

  return (
    <div data-atum-pet-settings-section data-work-pet-settings id={PET_SETTINGS_SECTION_ID} ref={rootRef}>
      <SectionHeading icon={PawPrint} title={copy.title} />
      <p className="max-w-2xl text-[length:var(--conversation-caption-font-size)] leading-(--conversation-caption-line-height) text-(--ui-text-tertiary)">
        {copy.intro}
      </p>

      <div className="mt-2">
        <ListRow
          below={
            <>
              <div className="mt-3 max-h-72 overflow-y-auto pr-1">
                {loading && !view ? (
                  <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
                    {Array.from({ length: 4 }, (_, i) => (
                      <div className="flex items-center gap-2.5 px-2.5 py-2" key={i}>
                        <Skeleton className="size-10 shrink-0 rounded-md" />
                        <div className="min-w-0 flex-1 space-y-1.5">
                          <Skeleton className="h-3.5 w-24 max-w-full" />
                          <Skeleton className="h-3 w-16 max-w-full" />
                        </div>
                      </div>
                    ))}
                  </div>
                ) : !view ? (
                  <div className="flex items-center gap-3">
                    <p className="text-[length:var(--conversation-caption-font-size)] text-(--ui-text-tertiary)">
                      {error ?? copy.unreachable}
                    </p>
                    <Button onClick={() => void load()} size="sm" variant="secondary">
                      {t.common.refresh}
                    </Button>
                  </div>
                ) : choices.length === 0 ? (
                  <p className="text-[length:var(--conversation-caption-font-size)] text-(--ui-text-tertiary)">
                    {view.catalogUnavailable ? copy.unreachable : t.atum.agents.petNone}
                  </p>
                ) : (
                  <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
                    {choices.map(choice => {
                      const isActive = enabled && sameRef(currentRef, choice.ref)
                      const isBusy = busyKey === choice.key

                      return (
                        <button
                          className={cn(
                            'flex w-full items-center gap-2.5 px-2.5 py-2 text-left disabled:opacity-50',
                            selectableCardClass({ active: isActive, prominent: true })
                          )}
                          data-work-pet-choice={choice.key}
                          disabled={!canEdit || isBusy}
                          key={choice.key}
                          onClick={() => selectChoice(choice)}
                          type="button"
                        >
                          <span className="min-w-0 flex-1">
                            <span className="flex items-center gap-1.5">
                              <span className="truncate text-[length:var(--conversation-text-font-size)] font-medium">
                                {choice.name}
                              </span>
                              {choice.personal && (
                                <span className="shrink-0 rounded-full bg-primary/15 px-1.5 py-px text-[0.625rem] font-medium text-primary">
                                  {copy.generatedTag}
                                </span>
                              )}
                            </span>
                            <span className="block truncate text-[length:var(--conversation-caption-font-size)] text-(--ui-text-tertiary)">
                              {choice.subtitle}
                            </span>
                          </span>
                          {isBusy && <Loader2 className="size-4 shrink-0 animate-spin text-(--ui-text-tertiary)" />}
                        </button>
                      )
                    })}
                  </div>
                )}
              </div>
              <div className="mt-2 flex items-center justify-between gap-3">
                <p className="min-h-4 text-[length:var(--conversation-caption-font-size)] text-(--ui-text-tertiary)">
                  {error ? <span className="text-(--ui-red)">{error}</span> : copy.count(choices.length)}
                </p>
                <div className="flex items-center gap-2">
                  {enabled && workEnabled && workBridge?.openPetOverlay && (
                    <Button
                      data-work-pet-pop-out
                      onClick={() => void workBridge.openPetOverlay?.().catch(() => {})}
                      size="sm"
                      variant="secondary"
                    >
                      {t.atum.pet.popOut}
                    </Button>
                  )}
                  <Button data-atum-browse-pets onClick={browseDiscover} size="sm" variant="secondary">
                    {copy.browseDiscover}
                  </Button>
                </div>
              </div>
            </>
          }
          description={copy.yourPetsDesc}
          title={
            <div className="flex items-center justify-between gap-3">
              <span>{copy.yourPetsTitle}</span>
              <SegmentedControl
                disabled={!canEdit}
                onChange={id => toggle(id === 'on')}
                options={[
                  { id: 'off', label: copy.off },
                  { id: 'on', label: copy.on }
                ]}
                value={enabled ? 'on' : 'off'}
              />
            </div>
          }
          wide
        />

        {enabled && (
          <ListRow
            action={
              <div className="flex items-center gap-3">
                <input
                  aria-label={copy.scaleTitle}
                  className="h-1 w-40 cursor-pointer appearance-none rounded-full bg-(--ui-stroke-tertiary)"
                  disabled={!canEdit}
                  max={PET_SCALE_MAX}
                  min={PET_SCALE_MIN}
                  onChange={event => changeScale(Number(event.target.value))}
                  step={0.05}
                  style={{ accentColor: 'var(--dt-primary)' }}
                  type="range"
                  value={scaleDraft}
                />
                <span className="w-9 text-right text-[length:var(--conversation-caption-font-size)] tabular-nums text-(--ui-text-tertiary)">
                  {`${Math.round(scaleDraft * 100)}%`}
                </span>
              </div>
            }
            description={copy.scaleDesc}
            title={copy.scaleTitle}
          />
        )}

        {enabled && (
          <ListRow
            action={
              <SegmentedControl
                onChange={id => {
                  setPetRoam(id === 'on')
                  triggerHaptic('crisp')
                }}
                options={[
                  { id: 'off', label: copy.off },
                  { id: 'on', label: copy.on }
                ]}
                value={roam ? 'on' : 'off'}
              />
            }
            description={copy.roamDesc}
            title={copy.roamTitle}
          />
        )}
      </div>
    </div>
  )
}

/**
 * Legacy gateway-backed pet settings fallback when the Matrix Work pet bridge is absent.
 */
function LegacyPetSettings() {
  const { t } = useI18n()
  const copy = t.settings.appearance.pet
  const { requestGateway } = useGatewayRequest()
  const openStorefront = useOpenStorefront()
  const gatewayState = useStore($gatewayState)
  const gallery = useStore($petGallery)
  const status = useStore($petGalleryStatus)
  const error = useStore($petGalleryError)
  const busySlug = useStore($petBusy)
  const petInfo = useStore($petInfo)
  const roam = useStore($petRoam)
  const [confirmDelete, setConfirmDelete] = useState<GalleryPet | null>(null)
  const [renameTarget, setRenameTarget] = useState<GalleryPet | null>(null)
  const [renameValue, setRenameValue] = useState('')
  const scale = petInfo.scale ?? PET_SCALE_DEFAULT
  const { hash } = useLocation()
  const rootRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (hash === `#${PET_SETTINGS_SECTION_ID}`) {
      rootRef.current?.scrollIntoView?.({ block: 'start' })
    }
  }, [hash])

  useEffect(() => {
    if (gatewayState !== 'open') {
      return
    }

    void loadPetGallery(requestGateway)
  }, [gatewayState, requestGateway])

  const enabled = gallery?.enabled ?? false
  const active = gallery?.active ?? ''
  const pets = gallery?.pets ?? []
  const staleBackend = status === 'stale'

  const selectPet = (slug: string) => {
    void adoptPet(requestGateway, slug, copy.adoptFailed(slug)).then(ok => ok && triggerHaptic('crisp'))
  }

  const removePet = (slug: string) => {
    void removePetAction(requestGateway, slug, copy.uninstallFailed(slug)).then(ok => ok && triggerHaptic('crisp'))
  }

  const exportPet = (slug: string) => {
    void exportPetAction(requestGateway, slug, copy.exportFailed(slug)).then(ok => ok && triggerHaptic('crisp'))
  }

  const saveRename = () => {
    if (!renameTarget || !renameValue.trim()) {
      return
    }

    const { slug } = renameTarget
    setRenameTarget(null)
    triggerHaptic('crisp')
    void renamePetAction(requestGateway, slug, renameValue, copy.renameFailed(slug))
  }

  const toggle = (on: boolean) => {
    void setPetEnabled(requestGateway, on, {
      noneAvailable: copy.noneAvailable,
      fallback: on ? copy.turnOnFailed : copy.turnOffFailed
    }).then(ok => ok && triggerHaptic('crisp'))
  }

  const shown = rankedGalleryPets(gallery, '').filter(pet => pet.installed || pet.generated)
  const browseDiscover = () => openStorefront('pets')

  return (
    <div data-atum-pet-settings-section id={PET_SETTINGS_SECTION_ID} ref={rootRef}>
      <SectionHeading icon={PawPrint} title={copy.title} />
      <p className="max-w-2xl text-[length:var(--conversation-caption-font-size)] leading-(--conversation-caption-line-height) text-(--ui-text-tertiary)">
        {copy.intro}
      </p>

      {staleBackend && (
        <p className="mt-2 rounded-lg border border-(--ui-stroke-tertiary) bg-(--ui-bg-quinary) px-3 py-2 text-[length:var(--conversation-caption-font-size)] leading-(--conversation-caption-line-height) text-(--ui-text-tertiary)">
          {copy.restartHint}
        </p>
      )}

      <div className="mt-2">
        <ListRow
          below={
            <>
              <div className="mt-3 max-h-72 overflow-y-auto pr-1">
                {status === 'loading' && pets.length === 0 ? (
                  <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
                    {Array.from({ length: 6 }, (_, i) => (
                      <div className="flex items-center gap-2.5 px-2.5 py-2" key={i}>
                        <Skeleton className="size-10 shrink-0 rounded-md" />
                        <div className="min-w-0 flex-1 space-y-1.5">
                          <Skeleton className="h-3.5 w-24 max-w-full" />
                          <Skeleton className="h-3 w-16 max-w-full" />
                        </div>
                      </div>
                    ))}
                  </div>
                ) : pets.length === 0 ? (
                  <p className="text-[length:var(--conversation-caption-font-size)] text-(--ui-text-tertiary)">
                    {copy.unreachable}
                  </p>
                ) : shown.length === 0 ? (
                  <p className="text-[length:var(--conversation-caption-font-size)] text-(--ui-text-tertiary)">
                    {t.atum.agents.petNone}
                  </p>
                ) : (
                  <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
                    {shown.map(pet => {
                      const isActive = enabled && active === pet.slug
                      const isBusy = busySlug === pet.slug

                      return (
                        <div className="group relative" key={pet.slug}>
                          <button
                            className={cn(
                              'flex w-full items-center gap-2.5 px-2.5 py-2 text-left disabled:opacity-50',
                              selectableCardClass({ active: isActive, prominent: pet.installed })
                            )}
                            disabled={isBusy}
                            onClick={() => void selectPet(pet.slug)}
                            type="button"
                          >
                            <PetThumb
                              alt={pet.displayName}
                              load={(slug, url) => loadPetThumb(requestGateway, slug, url)}
                              slug={pet.slug}
                              url={pet.spritesheetUrl}
                            />
                            <span className="min-w-0 flex-1">
                              <span className="flex items-center gap-1.5">
                                <span className="truncate text-[length:var(--conversation-text-font-size)] font-medium">
                                  {pet.displayName}
                                </span>
                                {pet.generated && (
                                  <span className="shrink-0 rounded-full bg-primary/15 px-1.5 py-px text-[0.625rem] font-medium text-primary">
                                    {copy.generatedTag}
                                  </span>
                                )}
                              </span>
                              <span className="block truncate text-[length:var(--conversation-caption-font-size)] text-(--ui-text-tertiary)">
                                {pet.slug}
                                {pet.installed ? ` · ${copy.installedTag}` : ''}
                              </span>
                            </span>
                            {isBusy && <Loader2 className="size-4 shrink-0 animate-spin text-(--ui-text-tertiary)" />}
                          </button>
                          {!isBusy && (pet.installed || pet.generated) && (
                            <div className="absolute right-1.5 top-1.5 flex gap-1 opacity-0 transition focus-within:opacity-100 group-hover:opacity-100">
                              {pet.generated && (
                                <PetAction
                                  icon={<Pencil className="size-3.5" />}
                                  label={copy.rename(pet.displayName)}
                                  onClick={() => {
                                    setRenameValue(pet.displayName)
                                    setRenameTarget(pet)
                                  }}
                                />
                              )}
                              {pet.generated && (
                                <PetAction
                                  icon={<Download className="size-3.5" />}
                                  label={copy.exportPet(pet.displayName)}
                                  onClick={() => exportPet(pet.slug)}
                                />
                              )}
                              {pet.installed && (
                                <PetAction
                                  danger
                                  icon={<Trash2 className="size-3.5" />}
                                  label={pet.generated ? copy.delete(pet.displayName) : copy.uninstall(pet.displayName)}
                                  onClick={() => (pet.generated ? setConfirmDelete(pet) : removePet(pet.slug))}
                                />
                              )}
                            </div>
                          )}
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
              <div className="mt-2 flex items-center justify-between gap-3">
                <p className="min-h-4 text-[length:var(--conversation-caption-font-size)] text-(--ui-text-tertiary)">
                  {error ? <span className="text-(--ui-red)">{error}</span> : copy.count(shown.length)}
                </p>
                <Button data-atum-browse-pets onClick={browseDiscover} size="sm" variant="secondary">
                  {copy.browseDiscover}
                </Button>
              </div>
            </>
          }
          description={copy.yourPetsDesc}
          title={
            <div className="flex items-center justify-between gap-3">
              <span>{copy.yourPetsTitle}</span>
              <SegmentedControl
                onChange={id => void toggle(id === 'on')}
                options={[
                  { id: 'off', label: copy.off },
                  { id: 'on', label: copy.on }
                ]}
                value={enabled ? 'on' : 'off'}
              />
            </div>
          }
          wide
        />

        {enabled && (
          <ListRow
            action={
              <div className="flex items-center gap-3">
                <input
                  aria-label={copy.scaleTitle}
                  className="h-1 w-40 cursor-pointer appearance-none rounded-full bg-(--ui-stroke-tertiary)"
                  max={PET_SCALE_MAX}
                  min={PET_SCALE_MIN}
                  onChange={event => {
                    triggerHaptic('selection')
                    setPetScale(requestGateway, Number(event.target.value))
                  }}
                  step={0.05}
                  style={{ accentColor: 'var(--dt-primary)' }}
                  type="range"
                  value={scale}
                />
                <span className="w-9 text-right text-[length:var(--conversation-caption-font-size)] tabular-nums text-(--ui-text-tertiary)">
                  {`${Math.round(scale * 100)}%`}
                </span>
              </div>
            }
            description={copy.scaleDesc}
            title={copy.scaleTitle}
          />
        )}

        {enabled && (
          <ListRow
            action={
              <SegmentedControl
                onChange={id => {
                  setPetRoam(id === 'on')
                  triggerHaptic('crisp')
                }}
                options={[
                  { id: 'off', label: copy.off },
                  { id: 'on', label: copy.on }
                ]}
                value={roam ? 'on' : 'off'}
              />
            }
            description={copy.roamDesc}
            title={copy.roamTitle}
          />
        )}
      </div>

      <ConfirmDialog
        confirmLabel={copy.deleteConfirm}
        description={copy.deleteBody}
        destructive
        onClose={() => setConfirmDelete(null)}
        onConfirm={async () => {
          if (confirmDelete) {
            const ok = await removePetAction(
              requestGateway,
              confirmDelete.slug,
              copy.uninstallFailed(confirmDelete.slug)
            )

            if (!ok) {
              throw new Error(copy.uninstallFailed(confirmDelete.slug))
            }

            triggerHaptic('crisp')
          }
        }}
        open={confirmDelete !== null}
        title={confirmDelete ? copy.deleteTitle(confirmDelete.displayName) : ''}
      />

      <Dialog onOpenChange={open => !open && setRenameTarget(null)} open={renameTarget !== null}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>{copy.renameTitle}</DialogTitle>
          </DialogHeader>
          <Input
            autoFocus
            onChange={event => setRenameValue(event.target.value)}
            onKeyDown={event => {
              if (event.key === 'Enter') {
                event.preventDefault()
                saveRename()
              }
            }}
            placeholder={copy.renamePlaceholder}
            value={renameValue}
          />
          <DialogFooter>
            <Button onClick={() => setRenameTarget(null)} type="button" variant="ghost">
              {t.common.cancel}
            </Button>
            <Button disabled={!renameValue.trim()} onClick={saveRename}>
              {copy.renameSave}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

/**
 * Owner-level Work pet settings. Uses `/api/matrix/v1/work/pet` via the Work bridge
 * whenever available, falling back to the legacy gateway only when absent.
 */
export function PetSettings() {
  if (typeof window !== 'undefined' && window.atumMatrix?.work?.readPet && window.atumMatrix?.work?.writePet) {
    return <WorkPetSettings />
  }

  return <LegacyPetSettings />
}

/** A single hover-revealed icon action on a pet card (rename / export / delete). */
function PetAction({
  danger,
  icon,
  label,
  onClick
}: {
  danger?: boolean
  icon: ReactNode
  label: string
  onClick: () => void
}) {
  return (
    <Tip label={label}>
      <button
        aria-label={label}
        className={cn(
          'grid size-6 place-items-center rounded-md bg-(--ui-bg-elevated)/80 text-(--ui-text-tertiary) backdrop-blur-sm transition',
          danger ? 'hover:text-(--ui-red)' : 'hover:text-foreground'
        )}
        onClick={onClick}
        type="button"
      >
        {icon}
      </button>
    </Tip>
  )
}
