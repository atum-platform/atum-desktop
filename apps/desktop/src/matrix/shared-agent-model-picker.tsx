import { type KeyboardEvent, type ReactNode, type RefObject } from 'react'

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
import type { PickerFilter, PickerRoute, PickerSection } from './model-picker-sections'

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

function driverFor(source: string) {
  return DRIVER[source] ?? 'acpRegistry'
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
  children?: ReactNode
  footer?: ReactNode
  aside?: ReactNode
  takeover?: ReactNode
}

/** Atum supplies routes, consent, pricing and writes. Work's kit supplies the rail, search and options. */
export function SharedAgentModelPicker({
  filter, sources, onFilterChange, onConnect, query, onQueryChange, searchRef, sections,
  favorites, isCurrent, tooltip, busy, onChoose, onToggleFavorite, children, footer, aside, takeover
}: SharedAgentModelPickerProps) {
  const { locale, t } = useI18n()
  const words = useModelPickerCopy()
  const rows = sections.flatMap(section => section.rows)
  // Route ids include the destination/connection when the same slug appears twice.
  const keyFor = ({ route }: PickerRoute) => modelPickerModelKey(route.provider, route.id)
  const byKey = new Map(rows.map(row => [keyFor(row), row]))
  const entries = pickerProviderEntries(sources.map(source => ({
    instanceId: source.id,
    driver: driverFor(source.id),
    displayName: source.label,
    status: source.ready ? 'ready' : 'warning',
    signedIn: source.ready,
    models: rows.filter(({ route }) => route.provider === source.id).map(({ route }) => ({
      slug: route.id, name: route.name
    }))
  })))
  const unavailable = new Set(sources.filter(source => !source.ready).map(source => source.id))
  const selected = rows.find(row => isCurrent(row.route))

  function choose(key: string | null) {
    const picked = key ? byKey.get(key) : undefined
    if (picked && !busy && !picked.disabled && picked.route.ready) {onChoose(picked)}
  }

  function shortcuts(event: KeyboardEvent<HTMLDivElement>) {
    const target = event.target
    if (target instanceof HTMLElement && event.key === 'ArrowRight' && target.closest('[role="option"]')) {
      const effort = event.currentTarget.querySelector<HTMLButtonElement>('[data-effort-row][tabindex="0"]:not(:disabled)')
      if (effort) {
        event.preventDefault()
        effort.focus()
      }
    }
    if (target instanceof HTMLElement && event.key === 'ArrowLeft' && target.closest('[data-matrix-model-effort-column]')) {
      event.preventDefault()
      searchRef.current?.focus()
    }

  }

  let index = 0

  return (
    <PickerKitI18nProvider locale={locale}>
      <div className="flex h-full min-h-0 min-w-0" data-matrix-model-panel onKeyDown={shortcuts}>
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
            <Combobox filter={null} inline items={[...byKey.keys()]} onValueChange={choose} open value={selected ? keyFor(selected) : null}>
              <div className="flex min-h-0 min-w-0 flex-1 flex-col">
                <div data-matrix-model-search>
                  <ComboboxSearchInput aria-label={words.searchPlaceholder} onChange={event => onQueryChange(event.target.value)}
                    placeholder={words.searchPlaceholder} ref={searchRef} value={query} />
                </div>
                <div className="min-h-0 flex-1 overflow-y-auto" data-matrix-model-list>
                  <ComboboxList className="px-2 py-1.5">
                    {sections.map(section => (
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
                                name={route.name}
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
                  </ComboboxList>
                  {children}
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

export function SharedAgentModelEffort({
  model, choice, disabled, onChange
}: {
  model: string
  choice: PickerEffortChoice
  disabled?: boolean
  onChange: (effort: WorkRelayEffort) => void
}) {
  const words = useModelPickerCopy()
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
    <div className="flex w-(--mp-effort-w) shrink-0 flex-col border-l border-(--atum-line)" data-matrix-model-effort-column>
      <ComposerEffortColumnView
        heading={words.effort}
        levels={levels}
        levelsLabel={`${words.effort}: ${model}`}
        locked={disabled}
        modelLabel={<span data-matrix-model-effort-model>{model}</span>}
        onSelect={id => {
          const level = WORK_RELAY_EFFORTS.find(value => value === id)
          if (level) {onChange(level)}
        }}
        selectedId={choice.selected}
      />
    </div>
  )
}
