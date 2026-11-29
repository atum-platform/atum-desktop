import { type MouseEvent as ReactMouseEvent } from 'react'

import { BrandMark } from '@/components/brand-mark'
import { Button } from '@/components/ui/button'
import { RowButton } from '@/components/ui/row-button'
import { Tip } from '@/components/ui/tooltip'
import { useI18n } from '@/i18n'
import { Check, Star } from '@/lib/icons'
import { cn } from '@/lib/utils'

import { matrixModelDisplayName } from '../../shared/matrix-model-display-name'
import type { MatrixModelRoute } from '../../shared/matrix-models'
import { type MatrixShelfModelView, matrixShelfProtonsLabel } from '../../shared/matrix-shelf-models'
import type { WorkRelayMachine } from '../../shared/matrix-work-relay'

import { MachineIcons } from './machine-icon'
import { useModelPickerCopy } from './model-picker-copy'
import { ProviderMark } from './model-picker-provider-mark'
import type { PickerRoute, PickerSection } from './model-picker-sections'
import { PICKER_ROW, PICKER_TRACK } from './model-picker-style'

export interface ModelPickerListProps {
  sections: readonly PickerSection[]
  favorites: readonly string[]
  isCurrent: (route: MatrixModelRoute) => boolean
  /** One concise explanation of what selecting this row changes. */
  tooltip: (route: MatrixModelRoute) => string
  /** A pick or thinking-level change is in flight. */
  busy: boolean
  onChoose: (picked: PickerRoute) => void
  onToggleFavorite: (routeId: string) => void
}

interface PickerRowProps {
  picked: PickerRoute
  current: boolean
  favorite: boolean
  shortcut?: number
  busy: boolean
  roving: boolean
  tooltip: string
  onChoose: () => void
  onStar: (event: ReactMouseEvent<HTMLButtonElement>) => void
}

function PickerRowView({
  picked,
  current,
  favorite,
  shortcut,
  busy,
  roving,
  tooltip,
  onChoose,
  onStar
}: PickerRowProps) {
  const { locale, t } = useI18n()
  const words = useModelPickerCopy()
  const route = picked.route
  const atum = route.provider === 'atum'
  const name = matrixModelDisplayName(route.model, route.name !== route.model ? route.name : undefined)

  const tagline = picked.tagline ? words.taglines[picked.tagline] : undefined

  const facts = atum
    ? [
        picked.badges?.includes('default') || picked.note === 'default' ? t.matrixShell.modelRecommended : undefined,
        tagline,
        picked.note === 'soon' ? t.surfaces.comingSoon : undefined
      ].filter(Boolean)
    : []

  const unavailable = Boolean(picked.disabled || !route.ready)
  const starrable = !unavailable
  const shelf = picked.shelf
  const price = shelf ? shelfPrice(shelf, locale, words.shelfPrice) : undefined

  const label = [
    name,
    atum ? undefined : shelf ? `${route.providerLabel} · ${shelf.maker.label}` : route.providerLabel,
    price,
    shelf?.costly ? words.shelfCostly : undefined,
    ...facts,
    picked.reason,
    picked.machines?.length ? pickerMachinesLine(picked.machines, words) : undefined,
    current ? words.current : undefined
  ]
    .filter(Boolean)
    .join(', ')

  // One line, as in T3 Code's picker (ModelListRow): the provider's mark before the name names the
  // provider, so no second line repeats it. What remains to say fits after the name, muted: why the
  // row waits, Atum's own description, or an OpenRouter model's price.
  const trailing = picked.reason ?? (atum ? facts.join(' · ') : undefined)
  // A row that cannot be chosen shows no shortcut for it.
  const hint = unavailable ? undefined : shortcut

  return (
    <Tip label={tooltip} side="left">
      <li
        className={cn(
          'group/model-row relative flex min-h-(--mp-row-h) items-center rounded-(--mp-row-r)',
          current && 'bg-(--atum-hover)'
        )}
      >
        <RowButton
          aria-current={current ? 'true' : undefined}
          aria-disabled={unavailable || undefined}
          aria-keyshortcuts={hint ? `Meta+${hint}` : undefined}
          aria-label={label}
          // Room on the right for the star and the shortcut, which sit over the row.
          className={cn(PICKER_ROW, 'flex-1', hint ? 'pr-16' : 'pr-9')}
          data-matrix-model-route={route.id}
          disabled={busy || unavailable}
          onClick={onChoose}
          tabIndex={roving && !unavailable ? 0 : -1}
        >
          <PickerRouteMark route={route} shelf={shelf} />
          <span className="flex min-w-0 flex-1 items-baseline gap-2">
            <span className="min-w-0 shrink truncate leading-tight text-(--atum-ink)" data-matrix-model-name>
              {name}
            </span>
            {/* The saved choice carries a check beside its name, as T3 Code's row does (STYLE.md §12); the
                shade alone reads as hover or focus. */}
            {current && (
              <Check
                aria-hidden
                className="size-3.5 shrink-0 self-center text-(--atum-ink)"
                data-matrix-model-check
                strokeWidth={2.4}
              />
            )}
            {shelf ? (
              // The list is already OpenRouter's and the mark names the maker: the price follows the
              // name, and a model that costs more than Atum's own models says so (a label, never a confirmation).
              <>
                <span
                  className="shrink-0 text-(length:--atum-t-caption) text-(--atum-ink-muted)"
                  data-matrix-model-shelf-price
                >
                  {price}
                </span>
                {shelf.costly && (
                  <span
                    className="shrink-0 self-center rounded-[0.25rem] bg-(--atum-warn)/12 px-1 text-(length:--atum-t-caption) font-medium text-(--atum-warn)"
                    data-matrix-model-shelf-costly
                  >
                    {words.shelfCostly}
                  </span>
                )}
              </>
            ) : (
              trailing && (
                <span
                  className="min-w-0 flex-1 truncate text-(length:--atum-t-caption) text-(--atum-ink-muted)"
                  data-matrix-model-atum-meta={atum && !picked.reason ? true : undefined}
                  data-matrix-model-reason={picked.reason ? true : undefined}
                >
                  {trailing}
                </span>
              )
            )}
            {/* The Macs a plan model answers through, after its name, as T3 marks a thread's machine. */}
            {picked.machines?.length ? <MachineIcons className="ms-auto self-center" machines={picked.machines} /> : null}
          </span>
        </RowButton>

        <span className="pointer-events-none absolute top-1/2 right-1 flex -translate-y-1/2 items-center gap-1">
          {starrable && (
            <Tip label={favorite ? words.unfavorite : words.favorite}>
              <Button
                aria-label={`${favorite ? words.unfavorite : words.favorite}: ${route.name}`}
                aria-pressed={favorite}
                className={cn(
                  'pointer-events-auto shrink-0 text-(--atum-ink-faint) hover:text-(--atum-ink)',
                  // An unstarred row's star waits for the pointer or focus, as in T3 Code.
                  !favorite &&
                    'opacity-0 group-hover/model-row:opacity-100 group-focus-within/model-row:opacity-100 focus-visible:opacity-100',
                  favorite && 'text-(--atum-mark-amber) hover:text-(--atum-mark-amber)'
                )}
                data-matrix-model-favorite={favorite ? 'true' : 'false'}
                disabled={busy}
                onClick={onStar}
                size="icon-sm"
                type="button"
                variant="ghost"
              >
                <Star aria-hidden className={cn('size-3.5', favorite && 'fill-current')} />
              </Button>
            </Tip>
          )}
          {hint && (
            // The Kit's menu key (plain text, no keycap), as Work's picker shows it (spec `row.shortcut`).
            <span aria-hidden className="ak-menu-key pe-1" data-matrix-model-shortcut>
              {`⌘${hint}`}
            </span>
          )}
        </span>
      </li>
    </Tip>
  )
}

/** "MacBook Air is on · Mac mini is off": a plan row's Macs in words, for its label and tooltip. */
export function pickerMachinesLine(
  machines: readonly WorkRelayMachine[],
  words: Pick<ReturnType<typeof useModelPickerCopy>, 'machineOn' | 'machineOff' | 'aMac'>
): string {
  return machines
    .map(machine => (machine.online ? words.machineOn : words.machineOff)(machine.name || words.aMac))
    .join(' · ')
}

/** The row's one line, then its Macs: a sentence is followed by a space, a short phrase by a dot. */
function withMachines(
  line: string,
  machines: readonly WorkRelayMachine[] | undefined,
  words: Pick<ReturnType<typeof useModelPickerCopy>, 'machineOn' | 'machineOff' | 'aMac'>
): string {
  if (!machines?.length) {
    return line
  }

  const macs = pickerMachinesLine(machines, words)

  return line ? `${line}${/[.!?。！？]$/u.test(line) ? ' ' : ' · '}${macs}` : macs
}

/** A row's mark, and the composer chip's for the current row: Atum's own, a model maker's on the
 * OpenRouter shelf, else the connection's. */
export function PickerRouteMark({
  route,
  shelf,
  className = 'size-(--mp-mark)'
}: {
  route: Pick<MatrixModelRoute, 'provider' | 'providerLabel'>
  shelf?: MatrixShelfModelView
  className?: string
}) {
  return route.provider === 'atum' ? (
    <BrandMark className={cn(className, 'rounded-[0.25rem]')} data-matrix-model-mark="atum" inset />
  ) : (
    <ProviderMark
      className={className}
      provider={shelf ? shelfMakerMark(shelf) : { id: route.provider, label: route.providerLabel }}
      size="sm"
    />
  )
}

/** "81,000 / 405,000 Protons", grouped the reader's way. */
export function shelfPrice(
  shelf: MatrixShelfModelView,
  locale: string,
  phrase: (input: string, output: string) => string
): string {
  return phrase(
    matrixShelfProtonsLabel(shelf.inputProtonsPerMtok, locale),
    matrixShelfProtonsLabel(shelf.outputProtonsPerMtok, locale)
  )
}

/** The maker's own mark (Claude, Gemini, Grok…); a maker without one gets its initial. */
function shelfMakerMark(shelf: MatrixShelfModelView) {
  const id = shelf.maker.id === 'google' ? 'gemini' : shelf.maker.id === 'x-ai' ? 'xai' : shelf.maker.id

  return { id, label: shelf.maker.label }
}

/** One flat list. The left rail owns grouping; there are no collapsible headers in this column. */
export function ModelPickerList({
  sections,
  favorites,
  isCurrent,
  tooltip,
  busy,
  onChoose,
  onToggleFavorite
}: ModelPickerListProps) {
  const words = useModelPickerCopy()
  const rendered = sections.flatMap(section => [...section.rows])
  const rovingId = (rendered.find(each => isCurrent(each.route)) ?? rendered.find(each => !each.disabled))?.route.id
  const starIds = new Set(favorites)

  const star = (picked: PickerRoute, event: ReactMouseEvent<HTMLButtonElement>) => {
    event.stopPropagation()
    onToggleFavorite(picked.route.id)
  }

  let index = 0

  return (
    <ul className={cn('grid gap-0.5', PICKER_TRACK)} role="list">
      {sections.map(section => (
        <li className="contents" key={section.id}>
          <ul className="contents" role="presentation">
            {section.heading && (
              <li
                className="px-2 pt-2 pb-1 text-[0.6875rem] font-medium tracking-wide text-(--atum-ink-faint) uppercase"
                data-matrix-model-group={section.id}
                role="presentation"
              >
                {section.heading}
              </li>
            )}
            {section.rows.map(picked => {
              const shortcut = index < 9 ? ++index : undefined

              return (
                <PickerRowView
                  busy={busy}
                  current={isCurrent(picked.route)}
                  favorite={starIds.has(picked.route.id)}
                  key={picked.route.id}
                  onChoose={() => onChoose(picked)}
                  onStar={event => star(picked, event)}
                  picked={picked}
                  roving={picked.route.id === rovingId}
                  shortcut={shortcut}
                  tooltip={withMachines(picked.hint ?? picked.reason ?? tooltip(picked.route), picked.machines, words)}
                />
              )
            })}
            {section.note && (
              <li
                className="flex items-center gap-2 px-2 py-1 text-(length:--atum-t-caption) text-(--atum-ink-muted)"
                data-matrix-model-note
                role="presentation"
              >
                <span className="min-w-0 flex-1">{section.note}</span>
                {section.noteAction && (
                  <button
                    className="shrink-0 font-medium text-(--atum-ink) underline-offset-2 hover:underline"
                    data-matrix-model-note-action
                    onClick={() => section.noteAction?.run()}
                    type="button"
                  >
                    {section.noteAction.label}
                  </button>
                )}
              </li>
            )}
          </ul>
        </li>
      ))}
    </ul>
  )
}
