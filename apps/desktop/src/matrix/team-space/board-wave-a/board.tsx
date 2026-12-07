import { useStore } from '@nanostores/react'
import { type KeyboardEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { ATUM_RIGHT_HOST } from '@/app/atum/panel-layout'
import { Button } from '@/components/ui/button'
import { NoticeBand } from '@/components/ui/error-state'
import { Input } from '@/components/ui/input'
import { Loader } from '@/components/ui/loader'
import { useI18n } from '@/i18n'
import { ChevronDown, ChevronRight, Plus, Robot } from '@/lib/icons'

import type {
  WaveACard,
  WaveADisplayProperty,
  WaveAError,
  WaveAGroup,
  WaveAListPage,
  WaveASavedView,
  WaveAViewScope
} from '../../../../shared/matrix-team-space-board-wave-a'
import { $companyBoardNewTask, CompanyBoard, type CompanyBoardProps } from '../../company-board'
import { companyDesktopAdapter } from '../../company-desktop-adapter'
import { $companySpacePreferences, patchCompanySpacePreferences } from '../../company-space-store'

import { boardWaveABridge, waveAClient, type WaveAClient } from './client'
import { type WaveABoardCopy, waveABoardCopy } from './copy'
import { normalizeShortKey, WaveAInspector } from './inspector'
import {
  agentName,
  BallChip,
  DueChip,
  KeyChip,
  LabelChips,
  OwnerFaces,
  PriorityMark,
  type WaveAAgent,
  type WaveAMember
} from './parts'
import {
  definitionPrefs,
  prefsDefinition,
  useWaveABoard,
  useWaveABoardPrefs,
  type WaveABoardPrefs,
  type WaveABoardState
} from './state'
import { LensTabs, SaveViewForm, WaveAToolbar } from './toolbar'

export interface TeamSpaceBoardProps extends CompanyBoardProps {
  /** Company bots and hired agents by agent id, for plain names (GPT-6 Luna, Gemini 4 Neon). */
  agents?: WaveAAgent[]
  /** Wave A creates through the native board command; tests can stub it. */
  client?: WaveAClient
}

/**
 * The company board. When the Shell serves Teamspace Wave A the board opens in its grouped, lens-based form;
 * when the route answers 404 (flag off), or an older preload has no bridge, it is the existing board exactly
 * as before. A missing bridge is known synchronously, so that board shows from the first frame; otherwise the
 * first grouped read decides, remembered for the session per account and company.
 */
export function TeamSpaceBoard({ agents = [], client: injected, ...props }: TeamSpaceBoardProps) {
  const { locale } = useI18n()
  const copy = waveABoardCopy(locale)
  const client = useMemo(() => injected ?? waveAClient(props.companyId), [injected, props.companyId])
  const bridged = useMemo(() => injected !== undefined || boardWaveABridge() !== undefined, [injected])
  const [prefs, patch] = useWaveABoardPrefs(`wave-a:${props.scope}`)

  const board = useWaveABoard(
    { client, scope: props.scope, bridged, viewerMemberRef: props.viewerMemberRef },
    prefs
  )

  const denied = board.status === 'denied'

  // Refused the board: an open task closes with everything else it showed.
  useEffect(() => {
    if (denied) {
      patchCompanySpacePreferences(props.scope, { selectedCardId: null })
    }
  }, [denied, props.scope])

  if (board.status === 'off') {
    return <CompanyBoard {...props} />
  }

  if (board.status === 'probing' || denied || (board.status === 'failed' && !board.page)) {
    return (
      <section className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden" data-wave-a-board-state={board.status}>
        {board.status === 'probing'
          ? <Loader className="m-auto size-8" label={copy.loading} />
          : (
            <div className="m-auto grid justify-items-center gap-2" role={denied ? 'alert' : undefined}>
              <p className="text-sm text-(--atum-ink-muted)">{denied ? copy.boardDenied : copy.unavailable}</p>
              <Button onClick={board.refresh} size="sm" variant="secondary">{copy.retry}</Button>
            </div>
          )}
      </section>
    )
  }

  return (
    <WaveABoardView
      {...props}
      agents={agents}
      board={board}
      client={client}
      copy={copy}
      locale={locale}
      patch={patch}
      prefs={prefs}
    />
  )
}

interface ViewProps extends CompanyBoardProps {
  agents: WaveAAgent[]
  board: WaveABoardState
  client: WaveAClient
  copy: WaveABoardCopy
  locale: string
  prefs: WaveABoardPrefs
  patch(next: Partial<WaveABoardPrefs>): void
}

function groupLabel(copy: WaveABoardCopy, prefs: WaveABoardPrefs, group: string): string {
  return prefs.groupBy === 'priority'
    ? copy.priorities[group as keyof WaveABoardCopy['priorities']] ?? group
    : copy.groups[group as keyof WaveABoardCopy['groups']] ?? group
}

/** Lanes a board always draws for the whole board, even empty, so the shape of work stays readable. */
const STEADY_LANES = new Set(['backlog', 'started', 'blocked', 'completed'])

function visibleGroups(page: WaveAListPage, prefs: WaveABoardPrefs): WaveAGroup[] {
  return page.groups.filter(group => group.count > 0 ||
    (prefs.layout === 'board' && prefs.lens === 'board' && prefs.groupBy === 'state_group' && STEADY_LANES.has(group.group)))
}

function WaveABoardView({
  agents,
  board,
  citationChannels,
  client,
  companyId,
  copy,
  locale,
  members,
  patch,
  prefs,
  projects,
  scope,
  viewerManages,
  viewerMemberRef
}: ViewProps) {
  const page = board.page!
  // The open task is the workspace's own selection, so task links and the existing board open the same card.
  const selected = useStore($companySpacePreferences)[scope]?.selectedCardId ?? null
  const [views, setViews] = useState<WaveASavedView[]>()
  const [viewsBusy, setViewsBusy] = useState(false)
  const [notice, setNotice] = useState<string>()
  const [jumped, setJumped] = useState<Readonly<Record<string, WaveACard>>>({})
  const [creating, setCreating] = useState(false)
  const [savingView, setSavingView] = useState(false)
  const [title, setTitle] = useState('')
  const [createBusy, setCreateBusy] = useState(false)
  const content = useRef<HTMLDivElement>(null)
  const newTaskRequested = useStore($companyBoardNewTask)

  // The workspace's New task shortcut reaches whichever board is showing.
  useEffect(() => {
    if (newTaskRequested) {
      $companyBoardNewTask.set(false)
      setCreating(true)
    }
  }, [newTaskRequested])
  const lastFocused = useRef<string | null>(null)
  const memberList: WaveAMember[] = members

  const channels = useMemo(
    () => Object.entries(citationChannels ?? {})
      .map(([id, displayName]) => ({ id, displayName }))
      .sort((left, right) => left.displayName.localeCompare(right.displayName, locale)),
    [citationChannels, locale]
  )

  const cards = useMemo(() => page.groups.flatMap(group => group.cards), [page.groups])

  const lookup = useCallback(
    (id: string) => cards.find(card => card.cardId === id) ?? jumped[id],
    [cards, jumped]
  )

  const labels = useMemo(() => {
    const all = new Set(cards.flatMap(card => card.labels))

    if (prefs.filters.label) {
      all.add(prefs.filters.label)
    }

    return [...all].sort((left, right) => left.localeCompare(right, locale))
  }, [cards, locale, prefs.filters.label])

  const total = page.groups.reduce((sum, group) => sum + group.count, 0)
  const groups = visibleGroups(page, prefs)
  const filtersOn = Object.values(prefs.filters).some(Boolean)

  const viewError = (error: WaveAError) => {
    setNotice(error === 'conflict' ? copy.viewChanged : error === 'limit' ? copy.viewLimit
      : error === 'denied' ? copy.denied : error === 'invalid' ? copy.invalid : copy.unavailable)
  }

  const loadViews = async () => {
    setViewsBusy(true)
    const result = await client.call({ operation: 'views' })
    setViewsBusy(false)

    if (result.ok) {
      setViews(result.value)
    } else {
      setViews([])
      viewError(result.error)
    }
  }

  const select = (cardId: string | null) => {
    if (cardId) {
      lastFocused.current = cardId
    }

    patchCompanySpacePreferences(scope, { selectedCardId: cardId })

    if (!cardId && lastFocused.current) {
      const id = lastFocused.current
      window.requestAnimationFrame(() => {
        content.current?.querySelector<HTMLElement>(`[data-wave-a-card="${id}"]`)?.focus()
      })
    }
  }

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement
    const row = target.closest<HTMLElement>('[data-wave-a-card]')

    if (!row || target.closest('input, select, textarea')) {
      return
    }

    const step = event.key === 'ArrowDown' || event.key === 'j' ? 1 : event.key === 'ArrowUp' || event.key === 'k' ? -1 : 0

    if (!step) {
      return
    }

    event.preventDefault()
    const rows = [...(content.current?.querySelectorAll<HTMLElement>('[data-wave-a-card]') ?? [])]
    const index = rows.indexOf(row)
    rows[Math.min(rows.length - 1, Math.max(0, index + step))]?.focus()
  }

  const saveView = async (name: string, scope: WaveAViewScope, channelId?: string) => {
    setViewsBusy(true)

    const result = await client.call({
      operation: 'create_view',
      scope,
      ...(channelId ? { channelId } : {}),
      name,
      definition: prefsDefinition(prefs)
    })

    setViewsBusy(false)

    if (!result.ok) {
      viewError(result.error)

      return
    }

    setViews(current => [...(current ?? []), result.value].sort((left, right) => left.name.localeCompare(right.name, locale)))
    patch({ viewId: result.value.id })
    setSavingView(false)
  }

  const create = async () => {
    const adapter = companyDesktopAdapter()
    const value = title.trim()

    if (!adapter || !value) {
      return
    }

    setCreateBusy(true)

    try {
      const cardId = globalThis.crypto.randomUUID()
      await adapter.commandBoard(companyId, {
        schemaVersion: 1,
        operation: 'create',
        requestId: globalThis.crypto.randomUUID(),
        cardId,
        title: value,
        ...(prefs.filters.projectId ? { projectId: prefs.filters.projectId } : {})
      }, '1.1')
      setTitle('')
      setCreating(false)
      board.refresh()
      select(cardId)
    } catch {
      setNotice(copy.unavailable)
    } finally {
      setCreateBusy(false)
    }
  }

  return (
    <section
      className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
      data-wave-a-board
      data-wave-a-layout-mode={prefs.layout}
      {...ATUM_RIGHT_HOST}
    >
      <header className="grid min-w-0 gap-2 border-b border-(--atum-panel-line) px-4 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <LensTabs copy={copy} lens={prefs.lens} onLens={lens => patch({ lens })} />
          <Button className="ms-auto shrink-0" onClick={() => setCreating(value => !value)} size="sm" variant="secondary">
            <Plus aria-hidden />
            <span className="max-[30rem]:sr-only">{copy.addTask}</span>
          </Button>
        </div>
        <WaveAToolbar
          channels={channels}
          copy={copy}
          labels={labels}
          onApplyView={view => patch({ ...definitionPrefs(view.definition), viewId: view.id })}
          onDeleteView={view => void (async () => {
            setViewsBusy(true)
            const result = await client.call({ operation: 'delete_view', id: view.id, expectedRevision: view.revision })
            setViewsBusy(false)

            if (result.ok) {
              setViews(current => current?.filter(item => item.id !== view.id))
              patch({ viewId: null })
            } else {
              viewError(result.error)
              void loadViews()
            }
          })()}
          onJump={async value => {
            const key = normalizeShortKey(value, page.keyPrefix)

            if (!key) {
              return false
            }

            const result = await client.call({ operation: 'key', shortKey: key })

            if (!result.ok) {
              return false
            }

            setJumped(current => ({ ...current, [result.value.cardId]: result.value }))
            select(result.value.cardId)

            return true
          }}
          onOpenViews={() => {
            if (!views && !viewsBusy) {
              void loadViews()
            }
          }}
          onRefresh={board.refresh}
          onStartSave={() => setSavingView(true)}
          onUpdateView={view => void (async () => {
            setViewsBusy(true)

            const result = await client.call({
              operation: 'update_view',
              id: view.id,
              expectedRevision: view.revision,
              name: view.name,
              definition: prefsDefinition(prefs)
            })

            setViewsBusy(false)

            if (result.ok) {
              setViews(current => current?.map(item => (item.id === view.id ? result.value : item)))
            } else {
              viewError(result.error)
              void loadViews()
            }
          })()}
          patch={patch}
          prefs={prefs}
          projects={projects}
          refreshing={board.refreshing}
          total={total}
          views={views}
          viewsBusy={viewsBusy}
        />
      </header>
      {savingView && (
        <SaveViewForm
          busy={viewsBusy}
          canCompanyView={viewerManages === true}
          channels={channels}
          copy={copy}
          onCancel={() => setSavingView(false)}
          onSave={(name, scope, channelId) => void saveView(name, scope, channelId)}
          prefs={prefs}
        />
      )}
      {creating && (
        <form
          className="flex items-center gap-2 border-b border-(--atum-panel-line) px-4 py-2"
          onSubmit={event => {
            event.preventDefault()
            void create()
          }}
        >
          <Input aria-label={copy.taskTitle} autoFocus maxLength={160} onChange={event => setTitle(event.target.value)}
            placeholder={copy.taskTitle} value={title} />
          <Button disabled={!title.trim() || createBusy} size="sm" type="submit">{copy.createTask}</Button>
        </form>
      )}
      {notice && (
        <NoticeBand className="mx-4 mt-2" data-wave-a-board-notice role="alert" tone="notice">
          <span className="flex flex-wrap items-center gap-2">
            {notice}
            <Button onClick={() => setNotice(undefined)} size="micro" variant="text">{copy.close}</Button>
          </span>
        </NoticeBand>
      )}
      {board.status === 'failed' && (
        <NoticeBand className="mx-4 mt-2" role="alert" tone="failure">
          <span className="flex flex-wrap items-center gap-2">
            {copy.unavailable}
            <Button onClick={board.refresh} size="micro" variant="textStrong">{copy.retry}</Button>
          </span>
        </NoticeBand>
      )}
      {board.loadMoreError && (
        <NoticeBand className="mx-4 mt-2" role="alert" tone="failure">{copy.unavailable}</NoticeBand>
      )}
      <div
        className="flex min-h-0 min-w-0 flex-1 flex-col"
        data-wave-a-content
        onKeyDown={onKeyDown}
        ref={content}
      >
        {total === 0 ? (
          <div className="m-auto grid justify-items-center gap-2 px-4 text-center" data-wave-a-empty={prefs.lens}>
            <p className="text-sm text-(--atum-ink-muted)">{filtersOn ? copy.noMatches : copy.emptyLens[prefs.lens]}</p>
            {filtersOn && (
              <Button onClick={() => patch({ filters: {}, viewId: null })} size="sm" variant="secondary">{copy.clearFilters}</Button>
            )}
          </div>
        ) : prefs.layout === 'list' ? (
          <div className="@container min-h-0 flex-1 overflow-y-auto pb-6" data-wave-a-list>
            {groups.map(group => {
              const collapsed = prefs.collapsed.includes(group.group)
              const label = groupLabel(copy, prefs, group.group)

              return (
                <section aria-label={label} data-wave-a-group={group.group} key={group.group}>
                  <h3 className="sticky top-0 z-[1] border-b border-(--atum-panel-line) bg-(--ak-surface)">
                    <button
                      aria-expanded={!collapsed}
                      aria-label={collapsed ? copy.expandGroup(label) : copy.collapseGroup(label)}
                      className="flex h-9 w-full items-center gap-2 px-4 text-start hover:bg-(--atum-row-hover) focus-visible:bg-(--atum-row-hover)"
                      onClick={() => patch({
                        collapsed: collapsed ? prefs.collapsed.filter(item => item !== group.group) : [...prefs.collapsed, group.group]
                      })}
                      type="button"
                    >
                      {collapsed ? <ChevronRight aria-hidden className="size-3.5 text-(--ak-ink-3)" />
                        : <ChevronDown aria-hidden className="size-3.5 text-(--ak-ink-3)" />}
                      <span className="text-[0.8125rem] font-semibold text-(--ak-ink)">{label}</span>
                      <span className="text-[0.75rem] text-(--ak-ink-3) tabular-nums" data-wave-a-group-count>{group.count}</span>
                    </button>
                  </h3>
                  {!collapsed && (
                    <ul className="grid grid-cols-1">
                      {group.cards.map(card => (
                        <li key={card.cardId}>
                          <CardRow
                            agents={agents}
                            card={card}
                            copy={copy}
                            display={prefs.display}
                            locale={locale}
                            members={memberList}
                            onOpen={() => select(card.cardId)}
                            selected={selected === card.cardId}
                            viewerMemberRef={viewerMemberRef}
                          />
                        </li>
                      ))}
                      {group.nextCursor && (
                        <li className="px-4 py-1.5">
                          <LoadMore board={board} copy={copy} group={group} />
                        </li>
                      )}
                    </ul>
                  )}
                </section>
              )
            })}
          </div>
        ) : (
          <div className="company-board-canvas flex min-h-0 flex-1 flex-col" data-company-board-canvas data-wave-a-columns>
            <div className="flex min-h-0 flex-1 items-start gap-3 overflow-x-auto overflow-y-hidden p-4">
              {groups.map(group => {
                const label = groupLabel(copy, prefs, group.group)

                return (
                  <section
                    aria-label={label}
                    className="company-board-lane flex max-h-full w-[17rem] shrink-0 flex-col rounded-(--ak-r-lg)"
                    data-wave-a-group={group.group}
                    key={group.group}
                  >
                    <header className="flex h-10 shrink-0 items-center gap-2 ps-3.5 pe-2">
                      <h3 className="min-w-0 truncate text-[0.8125rem] leading-[1.125rem] font-semibold text-(--ak-ink)">{label}</h3>
                      <span
                        className="grid h-[1.125rem] min-w-[1.125rem] place-items-center rounded-full bg-(--ak-fill-quiet) px-1.5 text-[0.6875rem] leading-none font-semibold text-(--ak-ink-3) tabular-nums"
                        data-wave-a-group-count
                      >
                        {group.count}
                      </span>
                    </header>
                    <div className="grid min-h-0 flex-1 content-start gap-2 overflow-y-auto px-2 pt-0.5 pb-2">
                      {group.cards.map(card => (
                        <CardTile
                          agents={agents}
                          card={card}
                          copy={copy}
                          display={prefs.display}
                          key={card.cardId}
                          locale={locale}
                          members={memberList}
                          onOpen={() => select(card.cardId)}
                          selected={selected === card.cardId}
                          viewerMemberRef={viewerMemberRef}
                        />
                      ))}
                      {group.cards.length === 0 && (
                        <p className="company-board-lane-slot grid h-16 place-items-center rounded-(--ak-r-md) text-[0.75rem] text-(--ak-ink-4)">
                          {copy.emptyGroup}
                        </p>
                      )}
                      {group.nextCursor && <LoadMore board={board} copy={copy} group={group} />}
                    </div>
                  </section>
                )
              })}
            </div>
          </div>
        )}
        <p className="sr-only">{copy.keyboardHint}</p>
      </div>
      {selected && (
        <WaveAInspector
          agents={agents}
          cardId={selected}
          client={client}
          companyId={companyId}
          copy={copy}
          key={selected}
          keyPrefix={page.keyPrefix}
          locale={locale}
          lookup={lookup}
          members={memberList}
          onCard={card => {
            board.replaceCard(card)
            setJumped(current => (current[card.cardId] ? { ...current, [card.cardId]: card } : current))
          }}
          onClose={() => select(null)}
          onGone={cardId => {
            board.removeCard(cardId)
            setJumped(current => Object.fromEntries(Object.entries(current).filter(([id]) => id !== cardId)))
          }}
          onOpenCard={cardId => select(cardId)}
          refreshTick={board.refreshTick}
          seed={lookup(selected)}
          viewerManages={viewerManages}
          viewerMemberRef={viewerMemberRef}
        />
      )}
    </section>
  )
}

function LoadMore({ board, copy, group }: { board: WaveABoardState; copy: WaveABoardCopy; group: WaveAGroup }) {
  const remaining = Math.max(0, group.count - group.cards.length)

  return (
    <Button
      data-wave-a-load-more={group.group}
      disabled={board.loadingMore.has(group.group)}
      onClick={() => void board.loadMore(group.group)}
      size="sm"
      variant="text"
    >
      {copy.loadMore(remaining)}
    </Button>
  )
}

interface CardViewProps {
  agents: WaveAAgent[]
  card: WaveACard
  copy: WaveABoardCopy
  display: WaveADisplayProperty[]
  locale: string
  members: WaveAMember[]
  onOpen(): void
  selected: boolean
  viewerMemberRef?: string
}

function openOnKey(onOpen: () => void) {
  return (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      onOpen()
    }
  }
}

/** A dense list row: key, priority, title, then the chosen properties, trimmed by the row's own width. */
function CardRow({ agents, card, copy, display, locale, members, onOpen, selected, viewerMemberRef }: CardViewProps) {
  const show = (property: WaveADisplayProperty) => display.includes(property)

  return (
    <div
      aria-current={selected || undefined}
      aria-label={`${card.shortKey} ${card.title}`}
      className="flex h-10 min-w-0 cursor-default items-center gap-2.5 border-b border-(--atum-panel-line) px-4 outline-none hover:bg-(--atum-row-hover) focus-visible:bg-(--atum-row-hover) focus-visible:shadow-[inset_2px_0_0_var(--atum-accent)] aria-[current]:bg-(--ak-fill-selected)"
      data-wave-a-card={card.cardId}
      data-wave-a-card-status={card.status}
      onClick={onOpen}
      onKeyDown={openOnKey(onOpen)}
      role="button"
      tabIndex={0}
    >
      {show('priority') && <PriorityMark copy={copy} priority={card.priority} />}
      {show('short_key') && <span className="w-16 shrink-0"><KeyChip shortKey={card.shortKey} /></span>}
      <span
        className={`min-w-0 flex-1 truncate text-[0.8125rem] ${card.status === 'cancelled' ? 'text-(--ak-ink-3) line-through' : 'text-(--ak-ink)'}`}
      >
        {card.title}
      </span>
      {show('labels') && <span className="hidden min-w-0 @[40rem]:flex"><LabelChips labels={card.labels} max={2} /></span>}
      {show('status') && (
        <span className="hidden shrink-0 text-[0.6875rem] text-(--ak-ink-3) @[34rem]:inline">{copy.statuses[card.status]}</span>
      )}
      {show('ball') && (
        <span className="hidden shrink-0 @[30rem]:inline-flex">
          <BallChip agents={agents} ball={card.ball} copy={copy} members={members} viewerMemberRef={viewerMemberRef} />
        </span>
      )}
      {show('executor') && card.executorBot && (
        <span className="hidden max-w-32 shrink-0 items-center gap-1 truncate text-[0.6875rem] text-(--ak-ink-3) @[44rem]:inline-flex">
          <Robot aria-hidden className="size-3" />
          {agentName(agents, card.executorBot, copy)}
        </span>
      )}
      {show('due') && <span className="hidden shrink-0 @[26rem]:inline-flex"><DueChip card={card} locale={locale} /></span>}
      {show('owners') && <OwnerFaces card={card} copy={copy} members={members} />}
    </div>
  )
}

/** A board tile: the same facts as a row, stacked for a lane. */
function CardTile({ agents, card, copy, display, locale, members, onOpen, selected, viewerMemberRef }: CardViewProps) {
  const show = (property: WaveADisplayProperty) => display.includes(property)
  const hasFoot = (show('due') && card.due) || show('owners') || (show('labels') && card.labels.length > 0)

  return (
    <article
      aria-current={selected || undefined}
      aria-label={`${card.shortKey} ${card.title}`}
      className="company-board-card grid gap-1.5 rounded-(--ak-r-md) px-3 py-2.5 outline-none focus-visible:shadow-[0_0_0_2px_var(--atum-accent)] aria-[current]:shadow-[0_0_0_1.5px_var(--atum-accent)]"
      data-board-status={card.status === 'suggested' ? 'suggested' : undefined}
      data-wave-a-card={card.cardId}
      data-wave-a-card-status={card.status}
      onClick={onOpen}
      onKeyDown={openOnKey(onOpen)}
      tabIndex={0}
    >
      {(show('short_key') || show('priority') || show('ball')) && (
        <div className="flex min-w-0 items-center gap-1.5">
          {show('priority') && <PriorityMark copy={copy} priority={card.priority} />}
          {show('short_key') && <KeyChip shortKey={card.shortKey} />}
          {show('ball') && (
            <span className="ms-auto min-w-0">
              <BallChip agents={agents} ball={card.ball} copy={copy} members={members} viewerMemberRef={viewerMemberRef} />
            </span>
          )}
        </div>
      )}
      <p className={`line-clamp-3 text-[0.8125rem] leading-[1.125rem] font-medium ${card.status === 'cancelled' ? 'text-(--ak-ink-3) line-through' : 'text-(--ak-ink)'}`}>
        {card.title}
      </p>
      {show('executor') && card.executorBot && (
        <span className="flex min-w-0 items-center gap-1 text-[0.6875rem] text-(--ak-ink-3)">
          <Robot aria-hidden className="size-3" />
          <span className="truncate">{agentName(agents, card.executorBot, copy)}</span>
        </span>
      )}
      {hasFoot && (
        <div className="flex min-h-5 min-w-0 items-center justify-between gap-2">
          <div className="flex min-w-0 flex-wrap items-center gap-1">
            {show('due') && <DueChip card={card} locale={locale} />}
            {show('labels') && <LabelChips labels={card.labels} max={2} />}
          </div>
          {show('owners') && <OwnerFaces card={card} copy={copy} members={members} />}
        </div>
      )}
    </article>
  )
}
