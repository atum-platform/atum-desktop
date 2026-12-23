import { type KeyboardEvent, type ReactNode, type RefObject, useRef, useState } from 'react'

import { Button } from '@/components/ui/button'
import { useI18n } from '@/i18n'
import { Plug } from '@/lib/icons'

import type { MatrixModelRoute } from '../../shared/matrix-models'
import { parseMatrixEffort } from '../../shared/matrix-models'
import { WORK_RELAY_EFFORTS, type WorkRelayEffort } from '../../shared/matrix-work-relay'
import {
  Combobox,
  ComboboxList,
  ComboboxSearchInput,
  ComposerEffortColumnView,
  type EffortLevel,
  ModelListRow,
  modelPickerModelKey,
  ModelPickerSidebar,
  PickerKitI18nProvider,
  pickerProviderEntries
} from '../../vendor/t3-picker-kit/picker-kit.js'

import { MachineIcons } from './machine-icon'
import { useModelPickerCopy } from './model-picker-copy'
import type { PickerEffortChoice } from './model-picker-effort-column'
import type { PickerFilterSource } from './model-picker-filter'
import { pickerMachinesLine, shelfPrice } from './model-picker-list'
import { foldLegacyRows, type PickerFilter, type PickerRoute, type PickerSection } from './model-picker-sections'
import { shortChipLabel } from './model-short-name'

const DRIVER: Readonly<Record<string, string>> = {
  atum: 'acpRegistry',
  'atum-free': 'acpRegistry',
  'openai-codex': 'codex',
  'claude-plan': 'claudeAgent',
  antigravity: 'antigravity',
  'opencode-go': 'opencode',
  openrouter: 'openrouter',
  anthropic: 'claudeAgent',
  openai: 'codex',
  google: 'gemini'
}

/** The T3 driver kind whose mark (and model families) a picker provider id stands for. */
export function driverFor(source: string) {
  return DRIVER[source] ?? 'acpRegistry'
}

export function pickerDisplayLabel(label: string, provider?: string): string {
  // Atum's mark identifies a multi-family catalog. Keep its published family names.
  return !provider || provider === 'atum' || provider === 'atum-free' ? label : shortChipLabel(label, driverFor(provider))
}

/** T3's `focusEffort`: the selected level, else the first level, else the column's first row. */
function focusEffortColumn(panel: HTMLElement | null): boolean {
  const column = panel?.querySelector('[data-matrix-model-effort-column]')

  const row =
    column?.querySelector<HTMLElement>('[data-effort-level][aria-checked="true"]:not(:disabled)') ??
    column?.querySelector<HTMLElement>('[data-effort-level]:not(:disabled)') ??
    column?.querySelector<HTMLElement>('[data-effort-row]:not(:disabled)')

  row?.focus({ preventScroll: true })
  row?.scrollIntoView?.({ block: 'nearest' })

  return row != null
}

interface SharedAgentModelPickerProps {
  filter: PickerFilter
  sources: readonly PickerFilterSource[]
  onFilterChange: (filter: PickerFilter) => void
  onConnect?: () => void
  query: string
  onQueryChange: (query: string) => void
  searchRef: RefObject<HTMLInputElement | null>
  sections: readonly PickerSection[]
  favorites: readonly string[]
  isCurrent: (route: MatrixModelRoute) => boolean
  tooltip: (route: MatrixModelRoute) => string
  busy: boolean
  onChoose: (row: PickerRoute) => void
  onToggleFavorite: (id: string) => void
  /** The viewed tab has no model to list: what to show instead of the list. */
  providerState?: ReactNode
  /** Shown when there are neither rows nor a provider state. */
  children?: ReactNode
  footer?: ReactNode
  aside?: ReactNode
  takeover?: ReactNode
}

/** Atum supplies routes, consent, pricing and writes. Work's kit supplies the rail, search and options. */
export function SharedAgentModelPicker({
  filter, sources, onFilterChange, onConnect, query, onQueryChange, searchRef, sections,
  favorites, isCurrent, tooltip, busy, onChoose, onToggleFavorite, providerState, children, footer, aside, takeover
}: SharedAgentModelPickerProps) {
  const { locale, t } = useI18n()
  const words = useModelPickerCopy()
  const panelRef = useRef<HTMLDivElement>(null)
  // The row the keyboard or pointer is on. It is never written anywhere: only a pick (click, Enter, right arrow) is.
  const highlightedRef = useRef<string | null>(null)
  // Rail tabs whose older models are unfolded, as T3's `expandedLegacyInstances`.
  const [unfolded, setUnfolded] = useState<ReadonlySet<string>>(() => new Set())
  const railKey = filter.favoritesOnly ? 'favorites' : (filter.source ?? '')

  const fold = foldLegacyRows(sections, {
    searching: query.trim().length > 0,
    favoritesOnly: filter.favoritesOnly,
    favorites,
    isCurrent,
    expanded: unfolded.has(railKey)
  })

  const shownSections = fold.sections
  const rows = shownSections.flatMap(section => section.rows)
  // Route ids include the destination/connection when the same slug appears twice.
  const keyFor = ({ route }: PickerRoute) => modelPickerModelKey(route.provider, route.id)
  const byKey = new Map(rows.map(row => [keyFor(row), row]))
  // What a pick still settling reads on later frames: this render's rows and selection.
  const latest = useRef({ byKey, isCurrent })
  latest.current = { byKey, isCurrent }

  const entries = pickerProviderEntries(sources.map(source => ({
    instanceId: source.id,
    driver: driverFor(source.id),
    displayName: source.label,
    status: source.ready ? 'ready' : (source.status ?? 'warning'),
    ...(!source.ready && source.message ? { message: source.message } : {}),
    signedIn: source.ready,
    models: rows.filter(({ route }) => route.provider === source.id).map(({ route }) => ({
      slug: route.id, name: route.name
    }))
  })))

  const unavailable = new Set(sources.filter(source => !source.ready).map(source => source.id))
  const selected = rows.find(row => isCurrent(row.route))

  const choosable = (picked: PickerRoute) => !busy && !picked.disabled && picked.route.ready

  function choose(key: string | null) {
    const picked = key ? byKey.get(key) : undefined

    if (picked && choosable(picked)) {onChoose(picked)}
  }

  /**
   * T3's right arrow (ModelPickerContent's search `onKeyDown`, ProviderModelPicker's `focusEffort`): the column shows
   * the selected model's levels, so a highlighted model that is not the selected one is picked first, through the same
   * pick as a click (consent and eligibility included), and focus then moves to its levels once they render. A row
   * that cannot be picked changes nothing.
   */
  function toEffort(key: string | null) {
    const picked = key ? byKey.get(key) : undefined

    if (picked && !isCurrent(picked.route)) {
      if (!choosable(picked)) {return}
      onChoose(picked)
      // The column shows the picked model's levels at once, locked while the pick is written and synced. Focus moves
      // to them when they unlock (a few seconds at most: the picker holds a pick no longer than that), unless the
      // person has moved focus somewhere else in the card meanwhile.
      const origin = window.document.activeElement
      const until = Date.now() + 6000

      const settle = () => {
        const active = window.document.activeElement
        const movedOn = active !== origin && active !== null && panelRef.current?.contains(active) === true

        if (movedOn || !panelRef.current?.isConnected) {return}

        // The row as the latest render has it: a route's `current` flag is fresh only there.
        const fresh = latest.current.byKey.get(keyFor(picked)) ?? picked

        if (latest.current.isCurrent(fresh.route) && focusEffortColumn(panelRef.current)) {return}

        if (Date.now() < until) {window.requestAnimationFrame(settle)}
      }

      window.requestAnimationFrame(settle)

      return
    }

    focusEffortColumn(panelRef.current)
  }


  function searchKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (
      event.key === 'ArrowRight' && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey &&
      event.currentTarget.selectionStart === event.currentTarget.value.length
    ) {
      event.preventDefault()
      event.stopPropagation()
      toEffort(highlightedRef.current)
    }
  }

  function shortcuts(event: KeyboardEvent<HTMLDivElement>) {
    const target = event.target
    const option = target instanceof HTMLElement ? target.closest<HTMLElement>('[data-matrix-model-route]') : null

    if (option && event.key === 'ArrowRight') {
      const picked = rows.find(row => row.route.id === option.dataset.matrixModelRoute)
      event.preventDefault()
      toEffort(picked ? keyFor(picked) : null)
    }

    if (target instanceof HTMLElement && event.key === 'ArrowLeft' && target.closest('[data-matrix-model-effort-column]')) {
      event.preventDefault()
      searchRef.current?.focus()
    }

  }

  let index = 0

  return (
    <PickerKitI18nProvider locale={locale}>
      <div className="flex h-full min-h-0 min-w-0" data-matrix-model-panel onKeyDown={shortcuts} ref={panelRef}>
        <div className="flex min-h-0 shrink-0 flex-col border-r border-(--atum-line)" data-matrix-model-rail>
          <div className="min-h-0 flex-1 overflow-y-auto">
            <ModelPickerSidebar
              instanceEntries={entries}
              onFocusSearch={() => searchRef.current?.focus()}
              onSelectInstance={id => onFilterChange(id === 'favorites' ? { favoritesOnly: true } : { favoritesOnly: false, source: id })}
              selectableUnavailableInstanceIds={unavailable}
              selectedInstanceId={filter.favoritesOnly ? 'favorites' : (filter.source ?? '')}
            />
          </div>
          {onConnect && (
            <Button aria-label={words.connections} data-matrix-model-connect onClick={onConnect} type="button" variant="ghost">
              <Plug aria-hidden className="size-4" />
            </Button>
          )}
        </div>
        {takeover ? <div className="flex min-h-0 min-w-0 flex-1 flex-col">{takeover}</div> : (
          <>
            <Combobox autoHighlight filter={null} inline items={[...byKey.keys()]}
              onItemHighlighted={key => {highlightedRef.current = key ?? null}}
              onValueChange={choose} open value={selected ? keyFor(selected) : null}>
              <div className="flex min-h-0 min-w-0 flex-1 flex-col">
                <div data-matrix-model-search>
                  <ComboboxSearchInput aria-label={words.searchPlaceholder} onChange={event => onQueryChange(event.target.value)}
                    onKeyDown={searchKeyDown} placeholder={words.searchPlaceholder} ref={searchRef} value={query} />
                </div>
                <div className="flex min-h-0 flex-1 flex-col overflow-hidden" data-matrix-model-list>
                  {/* The kit's list fills its parent's height even when it is empty, so it mounts only with something to
                      list: anything after it would start below the card's visible edge. */}
                  {!providerState && (shownSections.length > 0 || fold.toggle) ? (
                    <ComboboxList className="px-2 py-1.5">
                      {shownSections.map(section => (
                        <div key={section.id}>
                          {section.heading && <div className="px-2 py-1 text-xs">{section.heading}</div>}
                          {section.rows.map(picked => {
                            const { route, shelf, machines } = picked
                            const order = index++
                            const reason = picked.hint ?? picked.reason ?? tooltip(route)
                            const price = shelf ? shelfPrice(shelf, locale, words.shelfPrice) : undefined

                            const meta = [
                              picked.badges?.includes('default') || picked.note === 'default' ? t.matrixShell.modelRecommended : undefined,
                              picked.tagline ? words.taglines[picked.tagline] : undefined,
                              picked.note === 'soon' ? t.surfaces.comingSoon : undefined
                            ].filter(Boolean).join(' · ')

                            return (
                              <div aria-current={isCurrent(route) || undefined} data-matrix-model-route={route.id} key={route.id}
                                title={machines?.length ? [reason, pickerMachinesLine(machines, words)].filter(Boolean).join(' · ') : reason}>
                                <ModelListRow
                                  disabledReason={picked.disabled || !route.ready ? reason : busy ? words.modelLoading : null}
                                  driverKind={driverFor(shelf?.maker.id ?? route.provider)}
                                  index={order}
                                  instanceId={route.provider}
                                  isFavorite={favorites.includes(route.id)}
                                  isSelected={isCurrent(route)}
                                  jumpLabel={order < 9 && route.ready && !picked.disabled ? `⌘${order + 1}` : null}
                                  name={pickerDisplayLabel(route.name, shelf?.maker.id ?? route.provider)}
                                  onToggleFavorite={() => onToggleFavorite(route.id)}
                                  providerDisplayName={shelf?.maker.label ?? route.providerLabel}
                                  showInstanceBadge={false}
                                  slug={route.id}
                                  subtitle={picked.reason || meta || price ? (
                                    <span data-matrix-model-reason={picked.reason ? true : undefined}>
                                      {picked.reason || meta || <span data-matrix-model-shelf-price>{price}</span>}
                                      {shelf?.costly && <span className="ms-2" data-matrix-model-shelf-costly>{words.shelfCostly}</span>}
                                    </span>
                                  ) : undefined}
                                  trailing={machines?.length ? (
                                    <>
                                      <MachineIcons machines={machines} />
                                      <span className="sr-only">{pickerMachinesLine(machines, words)}</span>
                                    </>
                                  ) : undefined}
                                />
                              </div>
                            )
                          })}
                          {section.note && (
                            <div className="flex items-center gap-2 px-2 py-1 text-xs text-(--atum-ink-muted)" data-matrix-model-note>
                              <span className="min-w-0 flex-1">{section.note}</span>
                              {section.noteAction && (
                                <button className="font-medium hover:underline" data-matrix-model-note-action
                                  onClick={() => section.noteAction?.run()} type="button">{section.noteAction.label}</button>
                              )}
                            </div>
                          )}
                        </div>
                      ))}
                      {fold.toggle && (
                        // T3's legacy row trails the list, so unfolding reveals the older models above it.
                        <button aria-expanded={fold.toggle.expanded}
                          className="flex min-h-7 w-full items-center rounded-sm px-2 py-1 text-left text-sm text-(--atum-ink-muted) outline-none hover:bg-foreground/[0.09] hover:text-(--atum-ink) focus-visible:bg-foreground/[0.09] focus-visible:text-(--atum-ink)"
                          data-matrix-model-legacy-toggle
                          onClick={() => setUnfolded(previous => {
                            const next = new Set(previous)

                            if (!next.delete(railKey)) {next.add(railKey)}

                            return next
                          })}
                          type="button">
                          {fold.toggle.expanded ? words.hideOlderModels : words.showOlderModels}
                        </button>
                      )}
                    </ComboboxList>
                  ) : (
                    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-3 py-4" data-matrix-model-state>
                      {providerState ?? children}
                    </div>
                  )}
                </div>
                {footer}
              </div>
            </Combobox>
            {aside}
          </>
        )}
      </div>
    </PickerKitI18nProvider>
  )
}

/** The column's fixed frame, one width whatever it shows. */
function EffortColumnFrame({ children }: { children: ReactNode }) {
  return (
    <div className="flex w-(--mp-effort-w) shrink-0 flex-col border-l border-(--atum-line)" data-matrix-model-effort-column>
      {children}
    </div>
  )
}

/** The same column with no levels to choose: the viewed provider's name under the heading, and one quiet line. */
export function SharedAgentModelEffortEmpty({ label, message }: { label: string; message: string }) {
  const words = useModelPickerCopy()

  return (
    <EffortColumnFrame>
      <ComposerEffortColumnView
        heading={words.effort}
        modelLabel={<span data-matrix-model-effort-model>{label}</span>}
      >
        <p className="px-2 py-1 text-xs leading-snug text-(--atum-ink-muted)" data-matrix-model-effort-empty>{message}</p>
      </ComposerEffortColumnView>
    </EffortColumnFrame>
  )
}

export function SharedAgentModelEffort({
  model, provider, choice, disabled, onChange
}: {
  model: string
  /** The model's picker provider id: its heading drops the family word that provider's mark says (T3's short title). */
  provider?: string
  choice: PickerEffortChoice
  disabled?: boolean
  onChange: (effort: WorkRelayEffort) => void
}) {
  const words = useModelPickerCopy()
  const shortModel = pickerDisplayLabel(model, provider)

  const levels: readonly EffortLevel[] = choice.levels.map(level => {
    const conversationEffort = parseMatrixEffort(level)

    return {
      id: level,
      label: words.efforts[level],
      description: conversationEffort ? words.effortHelp[conversationEffort] : undefined,
      isDefault: level === choice.defaultLevel
    }
  })

  return (
    <EffortColumnFrame>
      <ComposerEffortColumnView
        heading={words.effort}
        levels={levels}
        levelsLabel={`${words.effort}: ${model}`}
        locked={disabled}
        modelLabel={<span data-matrix-model-effort-model title={shortModel === model ? undefined : model}>{shortModel}</span>}
        onSelect={id => {
          const level = WORK_RELAY_EFFORTS.find(value => value === id)

          if (level) {onChange(level)}
        }}
        selectedId={choice.selected}
      />
    </EffortColumnFrame>
  )
}
