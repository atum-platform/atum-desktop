import { useRef, useState } from 'react'

import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Bookmark, Funnel, LayoutColumns, List, Refresh, Search, SlidersHorizontal } from '@/lib/icons'

import {
  WAVE_A_DISPLAY_PROPERTIES,
  WAVE_A_LENSES,
  WAVE_A_PRIORITIES,
  WAVE_A_SORTS,
  type WaveAFilters,
  type WaveALens,
  type WaveASavedView,
  type WaveAViewScope
} from '../../../../shared/matrix-team-space-board-wave-a'

import type { WaveABoardCopy } from './copy'
import type { WaveABoardPrefs } from './state'

export interface WaveAChannelChoice {
  id: string
  displayName: string
}

export interface WaveAProjectChoice {
  id: string
  displayName: string
}

/** Lenses as tabs: arrow keys move between them, the selected one is the only tab stop. */
export function LensTabs({ copy, lens, onLens }: { copy: WaveABoardCopy; lens: WaveALens; onLens(lens: WaveALens): void }) {
  const refs = useRef<Array<HTMLButtonElement | null>>([])

  return (
    <div
      aria-label={copy.lensesLabel}
      className="ak-seg ak-seg--sm min-w-0 max-w-full overflow-x-auto [scrollbar-width:none]"
      data-wave-a-lenses
      role="tablist"
    >
      {WAVE_A_LENSES.map((item, index) => (
        <button
          aria-selected={lens === item}
          className={lens === item ? 'is-selected shrink-0' : 'shrink-0'}
          data-wave-a-lens={item}
          key={item}
          onClick={() => onLens(item)}
          onKeyDown={event => {
            const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0

            if (!step) {
              return
            }

            event.preventDefault()
            const next = WAVE_A_LENSES[(index + step + WAVE_A_LENSES.length) % WAVE_A_LENSES.length]!
            onLens(next)
            refs.current[WAVE_A_LENSES.indexOf(next)]?.focus()
          }}
          ref={node => {
            refs.current[index] = node
          }}
          role="tab"
          tabIndex={lens === item ? 0 : -1}
          type="button"
        >
          {copy.lenses[item]}
        </button>
      ))}
    </div>
  )
}

function filterCount(filters: WaveAFilters): number {
  return Object.values(filters).filter(Boolean).length
}

export interface WaveAToolbarProps {
  copy: WaveABoardCopy
  prefs: WaveABoardPrefs
  patch(next: Partial<WaveABoardPrefs>): void
  labels: string[]
  projects: WaveAProjectChoice[]
  channels: WaveAChannelChoice[]
  views: WaveASavedView[] | undefined
  viewsBusy: boolean
  onOpenViews(): void
  onApplyView(view: WaveASavedView): void
  onStartSave(): void
  onUpdateView(view: WaveASavedView): void
  onDeleteView(view: WaveASavedView): void
  onJump(key: string): Promise<boolean>
  onRefresh(): void
  refreshing: boolean
  total: number | undefined
}

/**
 * The board's one header row (wrapping to two when narrow): view controls on the start side, the task count,
 * jump-to-key and refresh on the end side. Every control is a native button, select or menu, so the whole
 * strip works from the keyboard.
 */
export function WaveAToolbar({
  channels,
  copy,
  labels,
  onApplyView,
  onDeleteView,
  onJump,
  onOpenViews,
  onRefresh,
  onStartSave,
  onUpdateView,
  patch,
  prefs,
  projects,
  refreshing,
  total,
  views,
  viewsBusy
}: WaveAToolbarProps) {
  const [jump, setJump] = useState('')
  const [jumpMissing, setJumpMissing] = useState(false)
  const activeView = views?.find(view => view.id === prefs.viewId)
  const filtersOn = filterCount(prefs.filters)

  const setFilter = (key: keyof WaveAFilters, value: string | undefined) => {
    const next: WaveAFilters = { ...prefs.filters }

    if (value) {
      ;(next as Record<string, string>)[key] = value
    } else {
      delete next[key]
    }

    patch({ filters: next, viewId: null })
  }

  return (
    <div className="flex min-w-0 flex-wrap items-center gap-1.5" data-wave-a-toolbar>
      <div aria-label={copy.layoutLabel} className="ak-seg ak-seg--sm shrink-0" role="group">
        {(['list', 'board'] as const).map(layout => (
          <button
            aria-label={layout === 'list' ? copy.list : copy.board}
            aria-pressed={prefs.layout === layout}
            className={prefs.layout === layout ? 'is-selected' : undefined}
            data-wave-a-layout={layout}
            key={layout}
            onClick={() => patch({ layout, viewId: prefs.viewId })}
            type="button"
          >
            {layout === 'list' ? <List aria-hidden className="size-4" /> : <LayoutColumns aria-hidden className="size-4" />}
          </button>
        ))}
      </div>

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button data-wave-a-display-menu size="sm" variant="ghost">
            <SlidersHorizontal aria-hidden />
            <span className="max-[34rem]:sr-only">{copy.display}</span>
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="min-w-52">
          <DropdownMenuLabel>{copy.groupBy}</DropdownMenuLabel>
          <DropdownMenuRadioGroup onValueChange={value => patch({ groupBy: value as WaveABoardPrefs['groupBy'] })} value={prefs.groupBy}>
            <DropdownMenuRadioItem value="state_group">{copy.groupByStatus}</DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="priority">{copy.groupByPriority}</DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
          <DropdownMenuSeparator />
          <DropdownMenuLabel>{copy.sort}</DropdownMenuLabel>
          <DropdownMenuRadioGroup onValueChange={value => patch({ sort: value as WaveABoardPrefs['sort'] })} value={prefs.sort}>
            {WAVE_A_SORTS.map(sort => <DropdownMenuRadioItem key={sort} value={sort}>{copy.sorts[sort]}</DropdownMenuRadioItem>)}
          </DropdownMenuRadioGroup>
          <DropdownMenuSeparator />
          <DropdownMenuLabel>{copy.display}</DropdownMenuLabel>
          {WAVE_A_DISPLAY_PROPERTIES.map(property => (
            <DropdownMenuCheckboxItem
              checked={prefs.display.includes(property)}
              key={property}
              onCheckedChange={checked => patch({
                display: checked
                  ? WAVE_A_DISPLAY_PROPERTIES.filter(item => item === property || prefs.display.includes(item))
                  : prefs.display.filter(item => item !== property)
              })}
              onSelect={event => event.preventDefault()}
            >
              {copy.displayProperties[property]}
            </DropdownMenuCheckboxItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button aria-label={filtersOn ? `${copy.filters} (${filtersOn})` : copy.filters} data-wave-a-filter-menu size="sm" variant={filtersOn ? 'secondary' : 'ghost'}>
            <Funnel aria-hidden />
            <span className="max-[34rem]:sr-only">{copy.filters}</span>
            {filtersOn > 0 && <span className="tabular-nums" data-wave-a-filter-count>{filtersOn}</span>}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="max-h-[min(28rem,70vh)] min-w-56 overflow-y-auto">
          <DropdownMenuLabel>{copy.priority}</DropdownMenuLabel>
          <DropdownMenuRadioGroup onValueChange={value => setFilter('priority', value || undefined)} value={prefs.filters.priority ?? ''}>
            <DropdownMenuRadioItem value="">{copy.anyPriority}</DropdownMenuRadioItem>
            {WAVE_A_PRIORITIES.map(priority => (
              <DropdownMenuRadioItem key={priority} value={priority}>{copy.priorities[priority]}</DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
          {labels.length > 0 && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuLabel>{copy.label}</DropdownMenuLabel>
              <DropdownMenuRadioGroup onValueChange={value => setFilter('label', value || undefined)} value={prefs.filters.label ?? ''}>
                <DropdownMenuRadioItem value="">{copy.clear}</DropdownMenuRadioItem>
                {labels.map(label => <DropdownMenuRadioItem key={label} value={label}>{label}</DropdownMenuRadioItem>)}
              </DropdownMenuRadioGroup>
            </>
          )}
          {projects.length > 0 && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuLabel>{copy.project}</DropdownMenuLabel>
              <DropdownMenuRadioGroup onValueChange={value => setFilter('projectId', value || undefined)} value={prefs.filters.projectId ?? ''}>
                <DropdownMenuRadioItem value="">{copy.anyProject}</DropdownMenuRadioItem>
                {projects.map(project => <DropdownMenuRadioItem key={project.id} value={project.id}>{project.displayName}</DropdownMenuRadioItem>)}
              </DropdownMenuRadioGroup>
            </>
          )}
          {channels.length > 0 && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuLabel>{copy.channel}</DropdownMenuLabel>
              <DropdownMenuRadioGroup onValueChange={value => setFilter('channelId', value || undefined)} value={prefs.filters.channelId ?? ''}>
                <DropdownMenuRadioItem value="">{copy.anyChannel}</DropdownMenuRadioItem>
                {channels.map(channel => <DropdownMenuRadioItem key={channel.id} value={channel.id}>{channel.displayName}</DropdownMenuRadioItem>)}
              </DropdownMenuRadioGroup>
            </>
          )}
          {filtersOn > 0 && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => patch({ filters: {}, viewId: null })}>{copy.clearFilters}</DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>

      <DropdownMenu onOpenChange={open => open && onOpenViews()}>
        <DropdownMenuTrigger asChild>
          <Button data-wave-a-views-menu size="sm" variant={activeView ? 'secondary' : 'ghost'}>
            <Bookmark aria-hidden />
            <span className="max-w-32 truncate max-[34rem]:sr-only">{activeView?.name ?? copy.views}</span>
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="max-h-[min(28rem,70vh)] min-w-60 overflow-y-auto">
          <DropdownMenuLabel>{copy.savedViews}</DropdownMenuLabel>
          {views === undefined && viewsBusy && <DropdownMenuItem disabled>{copy.loading}</DropdownMenuItem>}
          {views?.length === 0 && <DropdownMenuItem disabled>{copy.noSavedViews}</DropdownMenuItem>}
          {views && views.length > 0 && (
            <DropdownMenuRadioGroup
              onValueChange={value => {
                const view = views.find(item => item.id === value)

                if (view) {
                  onApplyView(view)
                }
              }}
              value={prefs.viewId ?? ''}
            >
              {views.map(view => (
                <DropdownMenuRadioItem data-wave-a-view={view.id} key={view.id} value={view.id}>
                  <span className="min-w-0 flex-1 truncate">{view.name}</span>
                  <span className="ms-3 shrink-0 text-[0.6875rem] text-(--ak-ink-3)">{copy.viewScopes[view.scope]}</span>
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={onStartSave}>{copy.saveViewAs}</DropdownMenuItem>
          {activeView && (
            <>
              <DropdownMenuItem disabled={viewsBusy} onSelect={() => onUpdateView(activeView)}>{copy.updateView}</DropdownMenuItem>
              <DropdownMenuItem disabled={viewsBusy} onSelect={() => onDeleteView(activeView)} variant="destructive">
                {copy.deleteView}
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>

      <span className="ms-auto flex min-w-0 items-center gap-1.5">
        {total !== undefined && (
          <span className="shrink-0 text-[0.75rem] text-(--ak-ink-3) tabular-nums max-[30rem]:hidden" data-wave-a-total role="status">
            {copy.total(total)}
          </span>
        )}
        <form
          className="flex min-w-0 items-center"
          onSubmit={event => {
            event.preventDefault()

            void onJump(jump).then(found => {
              setJumpMissing(!found)

              if (found) {
                setJump('')
              }
            })
          }}
          role="search"
        >
          <span className="relative flex min-w-0 items-center">
            <Search aria-hidden className="pointer-events-none absolute start-2 size-3.5 text-(--ak-ink-3)" />
            <Input
              aria-describedby={jumpMissing ? 'wave-a-jump-missing' : undefined}
              aria-invalid={jumpMissing || undefined}
              aria-label={copy.jumpToKey}
              className="h-7 w-28 ps-7 font-mono text-xs"
              data-wave-a-jump
              maxLength={26}
              onChange={event => {
                setJump(event.target.value)
                setJumpMissing(false)
              }}
              placeholder={copy.jumpPlaceholder}
              value={jump}
            />
          </span>
          {jumpMissing && <span className="sr-only" id="wave-a-jump-missing" role="alert">{copy.keyNotFound}</span>}
        </form>
        <Button aria-label={copy.refresh} disabled={refreshing} onClick={onRefresh} size="icon-sm" variant="ghost">
          <Refresh aria-hidden className={refreshing ? 'animate-spin' : undefined} />
        </Button>
      </span>
    </div>
  )
}

/** Save the current lens-independent view (layout, grouping, sort, filters, properties) under a name and scope. */
export function SaveViewForm({ busy, canCompanyView, channels, copy, onCancel, onSave, prefs }: {
  busy: boolean
  canCompanyView: boolean
  channels: WaveAChannelChoice[]
  copy: WaveABoardCopy
  onCancel(): void
  onSave(name: string, scope: WaveAViewScope, channelId?: string): void
  prefs: WaveABoardPrefs
}) {
  const [name, setName] = useState('')
  const [scope, setScope] = useState<WaveAViewScope>('personal')
  const [channelId, setChannelId] = useState('')
  // Shared views carry no private ids (the Shell refuses channel, project and bot filters on them).
  const sharedSafe = !prefs.filters.channelId && !prefs.filters.projectId && !prefs.filters.executorBot

  return (
    <form
      aria-label={copy.saveView}
      className="flex min-w-0 flex-wrap items-center gap-2 border-b border-(--atum-panel-line) px-4 py-2"
      data-wave-a-save-view
      onKeyDown={event => {
        if (event.key === 'Escape') {
          event.preventDefault()
          onCancel()
        }
      }}
      onSubmit={event => {
        event.preventDefault()
        onSave(name.trim(), scope, scope === 'channel' ? channelId : undefined)
      }}
    >
      <Input
        aria-label={copy.viewName}
        autoFocus
        className="h-8 min-w-40 flex-1"
        maxLength={100}
        onChange={event => setName(event.target.value)}
        placeholder={copy.viewName}
        value={name}
      />
      <select
        aria-label={copy.viewScope}
        className="desktop-input-chrome h-8 rounded-md px-2 text-sm"
        onChange={event => setScope(event.target.value as WaveAViewScope)}
        value={scope}
      >
        <option value="personal">{copy.viewScopes.personal}</option>
        {channels.length > 0 && sharedSafe && <option value="channel">{copy.viewScopes.channel}</option>}
        {canCompanyView && sharedSafe && <option value="company">{copy.viewScopes.company}</option>}
      </select>
      {scope === 'channel' && (
        <select
          aria-label={copy.channel}
          className="desktop-input-chrome h-8 rounded-md px-2 text-sm"
          onChange={event => setChannelId(event.target.value)}
          value={channelId}
        >
          <option value="">{copy.channel}</option>
          {channels.map(channel => <option key={channel.id} value={channel.id}>{channel.displayName}</option>)}
        </select>
      )}
      <Button onClick={onCancel} size="sm" type="button" variant="text">{copy.cancel}</Button>
      <Button disabled={busy || !name.trim() || (scope === 'channel' && !channelId)} size="sm" type="submit">
        {copy.save}
      </Button>
    </form>
  )
}
