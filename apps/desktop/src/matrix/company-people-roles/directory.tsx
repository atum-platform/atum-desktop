import { useVirtualizer } from '@tanstack/react-virtual'
import { type KeyboardEvent, type MutableRefObject, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent } from '@/components/ui/dialog'
import { EmptyState } from '@/components/ui/empty-state'
import { NoticeBand } from '@/components/ui/error-state'
import { Input } from '@/components/ui/input'
import { useI18n } from '@/i18n'
import { cn } from '@/lib/utils'

import type { CompanyPersonRole } from '../../../shared/matrix-company-people-roles'
import { focusDialogField, MatrixDialogHeader } from '../dialog-header'
import { MatrixTeammateAvatar } from '../member-avatar'
import type { CompanyPeopleRolesStore, CompanyPeopleRolesStoreState } from '../team-space/people-roles-store'
import { includeRows, virtualRowLayout } from '../virtual-row-layout'

import { type CompanyPeopleRolesCopy, useCompanyPeopleRolesCopy } from './copy'
import {
  buildPeopleRolesRows,
  canEditPeopleRoles,
  checkPeopleRolesDraft,
  checkPeopleRolesTitle,
  filterPeopleRolesRows,
  leadSummary,
  loadFailedBody,
  peopleCountLine,
  type PeopleRolesEditorBase,
  type PeopleRolesEditorDraft,
  type PeopleRolesEditorError,
  type PeopleRolesFilter,
  type PeopleRolesPatch,
  type PeopleRolesProfile,
  type PeopleRolesRow,
  rebasePeopleRolesDraft,
  reportsLine,
  resolvePeopleRolesSave,
  roleLabel
} from './model'

export interface CompanyPeopleRolesDialogProps {
  open: boolean
  onClose(): void
  state: CompanyPeopleRolesStoreState
  store: Pick<CompanyPeopleRolesStore, 'load' | 'updateDescription'>
  /** Team Space profiles by member reference, from the roster the workspace already read. */
  profiles: ReadonlyMap<string, PeopleRolesProfile>
  /** Team Space channel names by channel id, for the "Leads #channel" line. */
  channelNames: ReadonlyMap<string, string>
  /** The generic name for a member without profile facts. */
  fallbackName: string
}

/**
 * Team Space People & roles: everyone's server-authorized role and channel leads, and the descriptive job title and
 * reporting line beside them. Owners and admins edit the descriptive fields in place; nobody edits a role here.
 */
export function CompanyPeopleRolesDialog({ channelNames, fallbackName, onClose, open, profiles, state, store }: CompanyPeopleRolesDialogProps) {
  const copy = useCompanyPeopleRolesCopy()
  const { locale } = useI18n()
  const [editing, setEditing] = useState<string | null>(null)
  const closePickerRef = useRef<(() => void) | null>(null)

  const rows = useMemo(
    () => buildPeopleRolesRows({ people: state.people, viewer: state.viewer, profiles, channelNames, fallbackName, locale }),
    [channelNames, fallbackName, locale, profiles, state.people, state.viewer]
  )

  // Losing edit rights (a fresh roster says so) puts the editor away.
  const canEdit = canEditPeopleRoles(state.viewer)

  useEffect(() => {
    if (!open || !canEdit) {
      setEditing(null)
    }
  }, [canEdit, open])

  // A 403 or 404 evicts the roster: the directory and any editor close at once, whatever is on screen.
  const evicted = state.status === 'denied' || state.status === 'disabled'

  useEffect(() => {
    if (open && evicted) {
      onClose()
    }
  }, [evicted, onClose, open])

  const editingKnown = editing !== null && canEdit

  return (
    <Dialog onOpenChange={next => !next && onClose()} open={open && !evicted}>
      <DialogContent
        aria-describedby={undefined}
        className="atum-sheet max-w-lg"
        data-company-people-roles
        onEscapeKeyDown={event => {
          if (closePickerRef.current) {
            event.preventDefault()
            closePickerRef.current()
          }
        }}
        onOpenAutoFocus={focusDialogField}
        showCloseButton={false}
      >
        {editingKnown ? (
          <PeopleRolesEditor
            closePickerRef={closePickerRef}
            copy={copy}
            key={editing}
            memberRef={editing}
            onDone={() => setEditing(null)}
            onEvicted={onClose}
            rows={rows}
            state={state}
            store={store}
          />
        ) : (
          <PeopleRolesDirectory copy={copy} locale={locale} onEdit={setEditing} rows={rows} state={state} store={store} />
        )}
      </DialogContent>
    </Dialog>
  )
}

function RolePill({ copy, role }: { copy: CompanyPeopleRolesCopy; role: CompanyPersonRole }) {
  return (
    <span
      className={cn(
        'rounded-full border px-2 py-0.5 text-xs',
        role === 'owner'
          ? 'border-(--atum-ink-faint) bg-(--atum-surface-2) font-medium text-(--atum-ink)'
          : 'border-(--atum-line) text-(--atum-ink-muted)'
      )}
      data-people-roles-role={role}
    >
      {roleLabel(role, copy)}
    </span>
  )
}

function Pill({ children, data }: { children: string; data: string }) {
  return (
    <span className="rounded-full border border-(--atum-line) px-2 py-0.5 text-xs text-(--atum-ink-muted)" {...{ [data]: '' }}>
      {children}
    </span>
  )
}

function PeopleRolesDirectory({
  copy,
  locale,
  onEdit,
  rows,
  state,
  store
}: {
  copy: CompanyPeopleRolesCopy
  locale: string
  onEdit(memberRef: string): void
  rows: readonly PeopleRolesRow[]
  state: CompanyPeopleRolesStoreState
  store: Pick<CompanyPeopleRolesStore, 'load'>
}) {
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<PeopleRolesFilter>('all')
  const scrollRef = useRef<HTMLDivElement>(null)
  const shown = useMemo(() => filterPeopleRolesRows(rows, filter, query, copy, locale), [copy, filter, locale, query, rows])
  const canEdit = canEditPeopleRoles(state.viewer)
  const hasRoster = state.snapshotDigest !== null
  const refresh = () => void store.load()

  const directoryVirtualizer = useVirtualizer({
    ...virtualRowLayout,
    enabled: shown.length > 40,
    count: shown.length,
    getScrollElement: () => scrollRef.current,
    getItemKey: useCallback((index: number) => shown[index]!.memberRef, [shown]),
    estimateSize: () => 76,
    gap: 12,
    overscan: 6,
    initialRect: { width: 480, height: 480 }
  })

  const filters: ReadonlyArray<{ id: PeopleRolesFilter; label: string }> = [
    { id: 'all', label: copy.filterAll },
    { id: 'admins', label: copy.filterAdmins },
    { id: 'leads', label: copy.filterChannelLeads }
  ]

  let body

  if (!hasRoster && state.status === 'error') {
    body = (
      <div className="grid justify-items-center gap-3 py-8 text-center" data-people-roles-load-failed role="alert">
        <div className="ak-state-title">{copy.loadFailedTitle}</div>
        <div className="ak-state-body">{loadFailedBody(state.lastError, copy)}</div>
        <Button disabled={state.loading} onClick={refresh} size="sm" variant="secondary">
          {copy.retryAction}
        </Button>
      </div>
    )
  } else if (!hasRoster) {
    body = (
      <p className="py-8 text-center text-sm text-(--atum-ink-muted)" data-people-roles-loading role="status">
        {copy.loading}
      </p>
    )
  } else if (rows.length === 0) {
    body = <EmptyState className="min-h-32" description={copy.emptyBody} title={copy.emptyTitle} />
  } else if (shown.length === 0) {
    body = query.trim()
      ? <EmptyState className="min-h-32" description={copy.searchEmptyBody} title={copy.searchEmptyTitle} />
      : <EmptyState className="min-h-32" description={copy.filterEmptyBody} title={copy.filterEmptyTitle} />
  } else if (shown.length > 40) {
    body = (
      <ul
        aria-label={copy.title}
        className="relative"
        data-people-roles-list
        style={{ height: directoryVirtualizer.getTotalSize() }}
      >
        {directoryVirtualizer.getVirtualItems().map(virtualRow => {
          const row = shown[virtualRow.index]!

          return (
            <div
              data-index={virtualRow.index}
              key={virtualRow.key}
              ref={directoryVirtualizer.measureElement}
              style={{
                position: 'absolute',
                top: 0,
                left: 0,
                width: '100%',
                transform: `translateY(${virtualRow.start}px)`
              }}
            >
              <PeopleRolesMemberRow canEdit={canEdit} copy={copy} onEdit={() => onEdit(row.memberRef)} row={row} />
            </div>
          )
        })}
      </ul>
    )
  } else {
    body = (
      <ul aria-label={copy.title} className="grid gap-3" data-people-roles-list>
        {shown.map(row => (
          <PeopleRolesMemberRow canEdit={canEdit} copy={copy} key={row.memberRef} onEdit={() => onEdit(row.memberRef)} row={row} />
        ))}
      </ul>
    )
  }

  return (
    <div className="grid gap-3" data-company-people-roles-directory>
      <MatrixDialogHeader description={copy.subtitle} title={copy.title} />
      {state.stale && hasRoster && (
        <NoticeBand data-people-roles-stale role="status" tone="notice">
          <span className="flex flex-wrap items-center gap-2">
            {copy.staleBanner}
            <Button disabled={state.loading} onClick={refresh} size="sm" variant="text">
              {copy.refreshAction}
            </Button>
          </span>
        </NoticeBand>
      )}
      {hasRoster && (
        <>
          <div className="flex items-center gap-2">
            <Input
              aria-label={copy.searchPlaceholder}
              className="min-w-0 flex-1"
              onChange={event => setQuery(event.target.value)}
              placeholder={copy.searchPlaceholder}
              type="search"
              value={query}
            />
            {!state.stale && (
              <Button data-people-roles-refresh disabled={state.loading} onClick={refresh} size="sm" variant="secondary">
                {copy.refreshAction}
              </Button>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-1.5" role="group">
            {filters.map(item => (
              <button
                aria-pressed={filter === item.id}
                className={cn(
                  'rounded-full border px-2.5 py-0.5 text-xs',
                  filter === item.id
                    ? 'border-(--atum-ink-faint) bg-(--atum-surface-2) font-medium text-(--atum-ink)'
                    : 'border-(--atum-line) text-(--atum-ink-muted)'
                )}
                data-people-roles-filter={item.id}
                key={item.id}
                onClick={() => setFilter(item.id)}
                type="button"
              >
                {item.label}
              </button>
            ))}
            <span className="ms-auto text-xs text-(--atum-ink-muted)" data-people-roles-count>
              {peopleCountLine(shown.length, rows.length, copy)}
            </span>
          </div>
          {!canEdit && (
            <p className="text-xs text-(--atum-ink-muted)" data-people-roles-read-only>
              {copy.readOnlyHint}
            </p>
          )}
        </>
      )}
      <div className="max-h-[60vh] overflow-y-auto" ref={scrollRef}>{body}</div>
    </div>
  )
}

function PeopleRolesMemberRow({ canEdit, copy, onEdit, row }: {
  canEdit: boolean
  copy: CompanyPeopleRolesCopy
  onEdit(): void
  row: PeopleRolesRow
}) {
  const leads = leadSummary(row, copy)

  return (
    <li className="flex items-start gap-3 text-sm text-(--atum-ink)" data-people-roles-member={row.memberRef}>
      <MatrixTeammateAvatar
        className="size-8 shrink-0 text-xs"
        name={row.name}
        person={{ memberRef: row.memberRef, displayName: row.displayName, handle: row.handle }}
      />
      <span className="grid min-w-0 flex-1 gap-0.5">
        <span className="flex flex-wrap items-center gap-1.5">
          <span className="truncate font-medium" data-people-roles-name>{row.name}</span>
          {row.self && <Pill data="data-people-roles-you">{copy.youBadge}</Pill>}
          <RolePill copy={copy} role={row.role} />
          {row.channelLeadOf.length > 0 && <Pill data="data-people-roles-lead">{copy.channelLeadBadge}</Pill>}
        </span>
        {leads && <span className="text-xs text-(--atum-ink-muted)" data-people-roles-leads>{leads}</span>}
        <span className={cn('text-xs', row.title ? 'text-(--atum-ink)' : 'text-(--atum-ink-muted)')} data-people-roles-title>
          {row.title ?? copy.noTitleSet}
        </span>
        <span className="text-xs text-(--atum-ink-muted)" data-people-roles-reports>{reportsLine(row, copy)}</span>
      </span>
      {canEdit && (
        <Button
          aria-label={`${copy.editRoleDetailsAction}: ${row.name}`}
          data-people-roles-edit
          onClick={onEdit}
          size="sm"
          variant="text"
        >
          {copy.editAction}
        </Button>
      )}
    </li>
  )
}

function baseOf(row: PeopleRolesRow): PeopleRolesEditorBase {
  return { title: row.title, reportsTo: row.reportsTo, descriptionRevision: row.descriptionRevision }
}

function draftOf(base: PeopleRolesEditorBase): PeopleRolesEditorDraft {
  return { title: base.title ?? '', reportsTo: base.reportsTo }
}

function PeopleRolesEditor({
  closePickerRef,
  copy,
  memberRef,
  onDone,
  onEvicted,
  rows,
  state,
  store
}: {
  closePickerRef: MutableRefObject<(() => void) | null>
  copy: CompanyPeopleRolesCopy
  memberRef: string
  onDone(): void
  onEvicted(): void
  rows: readonly PeopleRolesRow[]
  state: CompanyPeopleRolesStoreState
  store: Pick<CompanyPeopleRolesStore, 'updateDescription'>
}) {
  const { locale } = useI18n()
  const row = rows.find(item => item.memberRef === memberRef)
  const [base, setBase] = useState<PeopleRolesEditorBase | null>(() => (row ? baseOf(row) : null))
  const [draft, setDraft] = useState<PeopleRolesEditorDraft>(() => (row ? draftOf(baseOf(row)) : { title: '', reportsTo: null }))
  const [error, setError] = useState<PeopleRolesEditorError | null>(null)
  /** Someone saved first: their version, waiting for the user to keep their own changes or use latest. */
  const [conflict, setConflict] = useState<PeopleRolesEditorBase | null>(null)
  const [busy, setBusy] = useState(false)
  const [picking, setPicking] = useState(false)
  const [pickerQuery, setPickerQuery] = useState('')
  const [pickerActive, setPickerActive] = useState(0)
  const pickerListId = useId()
  const live = useRef(true)
  const generation = useRef(state.generation)

  useEffect(() => {
    live.current = true

    return () => {
      live.current = false
    }
  }, [])

  useEffect(() => {
    closePickerRef.current = picking
      ? () => {
          setPicking(false)
          setPickerActive(0)
        }
      : null

    return () => {
      closePickerRef.current = null
    }
  }, [closePickerRef, picking])

  const saving = busy || state.savingMemberRefs.includes(memberRef)
  const titleCheck = checkPeopleRolesTitle(draft.title)
  const titleError = titleCheck.ok ? null : titleCheck.error
  const gone = !row || !base

  const managerName = draft.reportsTo
    ? rows.find(item => item.memberRef === draft.reportsTo)?.name ?? null
    : null

  // Everyone else in this Team Space; a person never reports to themselves.
  const candidates = useMemo(() => {
    const needle = pickerQuery.trim().normalize('NFKC').toLocaleLowerCase(locale)

    return rows.filter(item => item.memberRef !== memberRef && (!needle ||
      [item.name, item.handle ? `@${item.handle}` : '', item.title ?? '']
        .some(value => value && value.normalize('NFKC').toLocaleLowerCase(locale).includes(needle))))
  }, [locale, memberRef, pickerQuery, rows])

  const pickerOptions = useMemo(
    () => [
      { id: 'none', memberRef: null as string | null, label: copy.reportsToNoneOption, title: null as string | null },
      ...candidates.map(item => ({
        id: item.memberRef,
        memberRef: item.memberRef as string | null,
        label: item.name,
        title: item.title
      }))
    ],
    [candidates, copy.reportsToNoneOption]
  )
  const highlightedPickerIndex = Math.min(pickerActive, Math.max(pickerOptions.length - 1, 0))
  const activePickerOption = pickerOptions[highlightedPickerIndex]
  const pickerListRef = useRef<HTMLUListElement>(null)
  const pickerVirtualizer = useVirtualizer({
    ...virtualRowLayout,
    rangeExtractor: includeRows(highlightedPickerIndex),
    enabled: picking && pickerOptions.length > 40,
    count: pickerOptions.length,
    getScrollElement: () => pickerListRef.current,
    getItemKey: useCallback((index: number) => pickerOptions[index]!.id, [pickerOptions]),
    estimateSize: () => 32,
    gap: 4,
    overscan: 8,
    initialRect: { width: 360, height: 192 }
  })

  useEffect(() => {
    if (picking && pickerOptions.length > 40) {
      pickerVirtualizer.scrollToIndex(highlightedPickerIndex)
    }
  }, [highlightedPickerIndex, pickerOptions.length, pickerVirtualizer, picking])

  const chooseManager = (nextManager: string | null) => {
    setDraft(current => ({ ...current, reportsTo: nextManager }))
    setPicking(false)
    setPickerQuery('')
    setPickerActive(0)
    setError(null)
  }

  const onPickerKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      const step = event.key === 'ArrowDown' ? 1 : -1

      setPickerActive((highlightedPickerIndex + step + pickerOptions.length) % Math.max(pickerOptions.length, 1))
    } else if (event.key === 'Home') {
      event.preventDefault()
      setPickerActive(0)
    } else if (event.key === 'End') {
      event.preventDefault()
      setPickerActive(Math.max(pickerOptions.length - 1, 0))
    } else if (event.key === 'Enter') {
      event.preventDefault()

      if (activePickerOption) {
        chooseManager(activePickerOption.memberRef)
      }
    } else if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      setPicking(false)
      setPickerActive(0)
    }
  }

  const save = async () => {
    if (saving || conflict || !row || !base) {
      return
    }

    const check = checkPeopleRolesDraft(memberRef, base, draft)

    if (!check.ok) {
      setError(check.error)

      return
    }

    setBusy(true)
    setError(null)
    const result = await store.updateDescription({ memberRef, expectedRevision: base.descriptionRevision, ...check.patch })

    if (!live.current) {
      return
    }

    setBusy(false)
    const resolution = resolvePeopleRolesSave(result, check.patch)

    if (resolution.kind === 'saved') {
      onDone()
    } else if (resolution.kind === 'conflict') {
      setConflict(resolution.base)
      setPicking(false)
      setError(null)
    } else if (resolution.kind === 'evicted') {
      onEvicted()
    } else {
      setError(resolution.error)
    }
  }

  if (generation.current !== state.generation) {
    return null
  }

  const shownError = gone ? 'errorMemberNotFound' : error

  return (
    <form
      className="grid gap-4"
      data-company-people-roles-editor
      noValidate
      onSubmit={event => {
        event.preventDefault()
        void save()
      }}
    >
      <MatrixDialogHeader description={row?.name} title={copy.editorTitle} />
      {row && (
        <div className="grid gap-1" data-people-roles-membership>
          <span className="text-xs font-medium text-(--atum-ink-muted)">{copy.membershipRoleLabel}</span>
          <span className="flex items-center gap-2">
            <RolePill copy={copy} role={row.role} />
          </span>
          <span className="text-xs text-(--atum-ink-muted)">{copy.membershipRoleReadOnlyNote}</span>
        </div>
      )}
      <p className="text-xs text-(--atum-ink-muted)" data-people-roles-descriptive-hint>{copy.descriptiveOnlyHint}</p>

      <div className="grid gap-1.5">
        <label className="text-xs font-medium text-(--atum-ink-muted)" htmlFor="people-roles-title">{copy.titleLabel}</label>
        <div className="flex items-center gap-2">
          <Input
            aria-invalid={titleError ? true : undefined}
            className="min-w-0 flex-1"
            disabled={saving || gone}
            id="people-roles-title"
            onChange={event => {
              setDraft(current => ({ ...current, title: event.target.value }))
              setError(null)
            }}
            placeholder={copy.titlePlaceholder}
            value={draft.title}
          />
          {draft.title !== '' && (
            <Button
              disabled={saving || gone}
              onClick={() => {
                setDraft(current => ({ ...current, title: '' }))
                setError(null)
              }}
              size="sm"
              type="button"
              variant="text"
            >
              {copy.clearFieldAction}
            </Button>
          )}
        </div>
        <span className="text-xs text-(--atum-ink-muted)">{copy.titleHelper}</span>
        {titleError && (
          <span className="text-xs text-(--atum-danger)" data-people-roles-title-error>{copy[titleError]}</span>
        )}
      </div>

      <div className="grid gap-1.5" data-people-roles-reports-to>
        <span className="text-xs font-medium text-(--atum-ink-muted)">{copy.reportsToLabel}</span>
        <div className="flex flex-wrap items-center gap-2">
          <span className="min-w-0 flex-1 truncate text-sm" data-people-roles-manager>
            {draft.reportsTo ? managerName ?? copy.noManagerSet : copy.reportsToNoneOption}
          </span>
          <Button
            disabled={saving || gone}
            onClick={() => {
              setPicking(value => !value)
              setPickerActive(0)
            }}
            size="sm"
            type="button"
            variant="secondary"
          >
            {draft.reportsTo ? copy.reportsToChangeAction : copy.reportsToSelectAction}
          </Button>
          {draft.reportsTo && (
            <Button
              disabled={saving || gone}
              onClick={() => {
                setDraft(current => ({ ...current, reportsTo: null }))
                setPicking(false)
                setError(null)
              }}
              size="sm"
              type="button"
              variant="text"
            >
              {copy.removeManagerAction}
            </Button>
          )}
        </div>
        <span className="text-xs text-(--atum-ink-muted)">{copy.reportsToHelper}</span>
        {picking && !gone && (
          <div className="grid gap-2 rounded-md border border-(--atum-line) p-2" data-people-roles-picker>
            <span className="text-xs font-medium">{copy.reportsToPickerTitle}</span>
            <Input
              aria-activedescendant={activePickerOption ? `${pickerListId}-${activePickerOption.id}` : undefined}
              aria-autocomplete="list"
              aria-controls={pickerListId}
              aria-expanded
              aria-label={copy.reportsToPickerSearchPlaceholder}
              autoFocus
              onChange={event => {
                setPickerQuery(event.target.value)
                setPickerActive(0)
              }}
              onKeyDown={onPickerKeyDown}
              placeholder={copy.reportsToPickerSearchPlaceholder}
              type="search"
              value={pickerQuery}
            />
            <ul
              aria-label={copy.reportsToPickerTitle}
              className="grid max-h-48 gap-1 overflow-y-auto"
              id={pickerListId}
              ref={pickerListRef}
              role="listbox"
            >
              {pickerOptions.length > 40 ? (
                <div className="relative" style={{ height: pickerVirtualizer.getTotalSize() }}>
                  {pickerVirtualizer.getVirtualItems().map(virtualOption => {
                    const index = virtualOption.index
                    const option = pickerOptions[index]!
                    const selected = draft.reportsTo === option.memberRef
                    const active = index === highlightedPickerIndex

                    return (
                      <li
                        className="list-none"
                        data-index={index}
                        key={virtualOption.key}
                        ref={pickerVirtualizer.measureElement}
                        role="presentation"
                        style={{
                          position: 'absolute',
                          top: 0,
                          left: 0,
                          width: '100%',
                          transform: `translateY(${virtualOption.start}px)`
                        }}
                      >
                        <button
                          aria-posinset={index + 1}
                          aria-selected={selected}
                          aria-setsize={pickerOptions.length}
                          className={cn(
                            'flex w-full cursor-pointer items-center gap-2 rounded px-2 py-1 text-left text-sm hover:bg-(--atum-surface-2) focus-visible:ring-2 focus-visible:ring-(--atum-accent) focus-visible:outline-none',
                            active && 'bg-(--atum-surface-2)'
                          )}
                          data-active={active ? 'true' : undefined}
                          data-people-roles-picker-none={option.memberRef === null ? '' : undefined}
                          data-people-roles-picker-option={option.memberRef ?? undefined}
                          id={`${pickerListId}-${option.id}`}
                          onClick={() => chooseManager(option.memberRef)}
                          onKeyDown={event => {
                            if (event.key === 'Escape') {
                              event.preventDefault()
                              event.stopPropagation()
                              setPicking(false)
                              setPickerActive(0)
                            }
                          }}
                          onMouseEnter={() => setPickerActive(index)}
                          role="option"
                          type="button"
                        >
                          <span className="truncate">{option.label}</span>
                          {option.title && <span className="truncate text-xs text-(--atum-ink-muted)">{option.title}</span>}
                        </button>
                      </li>
                    )
                  })}
                </div>
              ) : (
                pickerOptions.map((option, index) => {
                  const selected = draft.reportsTo === option.memberRef
                  const active = index === highlightedPickerIndex

                  return (
                    <li className="list-none" key={option.id} role="presentation">
                      <button
                        aria-selected={selected}
                        className={cn(
                          'flex w-full cursor-pointer items-center gap-2 rounded px-2 py-1 text-left text-sm hover:bg-(--atum-surface-2) focus-visible:ring-2 focus-visible:ring-(--atum-accent) focus-visible:outline-none',
                          active && 'bg-(--atum-surface-2)'
                        )}
                        data-active={active ? 'true' : undefined}
                        data-people-roles-picker-none={option.memberRef === null ? '' : undefined}
                        data-people-roles-picker-option={option.memberRef ?? undefined}
                        id={`${pickerListId}-${option.id}`}
                        onClick={() => chooseManager(option.memberRef)}
                        onKeyDown={event => {
                          if (event.key === 'Escape') {
                            event.preventDefault()
                            event.stopPropagation()
                            setPicking(false)
                            setPickerActive(0)
                          }
                        }}
                        onMouseEnter={() => setPickerActive(index)}
                        role="option"
                        type="button"
                      >
                        <span className="truncate">{option.label}</span>
                        {option.title && <span className="truncate text-xs text-(--atum-ink-muted)">{option.title}</span>}
                      </button>
                    </li>
                  )
                })
              )}
            </ul>
          </div>
        )}
      </div>

      {conflict && !gone && (
        <div className="grid gap-2" data-people-roles-conflict>
          <NoticeBand role="alert" tone="notice">{copy.errorConflictUpdated}</NoticeBand>
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              onClick={() => {
                // Rebase every field currently changed relative to the pre-conflict base (including
                // edits made while reviewing the conflict) onto the latest server version, preserving
                // concurrent edits by colleagues to fields the user did not touch.
                const currentTitleCheck = checkPeopleRolesTitle(draft.title)
                const titleChanged = !currentTitleCheck.ok || currentTitleCheck.value !== base.title
                const reportsToChanged = draft.reportsTo !== base.reportsTo
                const activePatch: PeopleRolesPatch = {
                  ...(titleChanged ? { title: currentTitleCheck.ok ? currentTitleCheck.value : null } : {}),
                  ...(reportsToChanged ? { reportsTo: draft.reportsTo } : {})
                }
                const rebased = rebasePeopleRolesDraft(draft, activePatch, conflict)
                const nextCheck = checkPeopleRolesDraft(memberRef, conflict, rebased)

                setBase(conflict)
                setDraft(rebased)
                setConflict(null)
                setError(nextCheck.ok ? null : nextCheck.error)
              }}
              size="sm"
              type="button"
              variant="secondary"
            >
              {copy.conflictKeepMyChangesAction}
            </Button>
            <Button
              onClick={() => {
                setBase(conflict)
                setDraft(draftOf(conflict))
                setConflict(null)
                setError(null)
              }}
              size="sm"
              type="button"
              variant="secondary"
            >
              {copy.conflictUseLatestAction}
            </Button>
          </div>
        </div>
      )}

      {shownError && !(titleError && shownError === titleError) && (
        <NoticeBand data-people-roles-editor-error role="alert">{copy[shownError]}</NoticeBand>
      )}

      <div className="flex justify-end gap-2">
        <Button disabled={busy} onClick={onDone} type="button" variant="secondary">
          {copy.cancelAction}
        </Button>
        <Button data-people-roles-save disabled={saving || gone || Boolean(conflict)} type="submit">
          {saving ? copy.savingAction : copy.saveAction}
        </Button>
      </div>
    </form>
  )
}
