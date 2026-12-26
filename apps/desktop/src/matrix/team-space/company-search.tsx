import { useVirtualizer } from '@tanstack/react-virtual'
import { useEffect, useMemo, useRef, useState } from 'react'

import { Button } from '@/components/ui/button'
import { Loader } from '@/components/ui/loader'
import { Clock, Files, Hash, SearchIcon, UserCircle, X } from '@/lib/icons'

import type { MatrixCompanyErrorCode } from '../../../shared/matrix-company'
import type { MatrixCompanyCopy } from '../../../shared/matrix-company-copy'
import type {
  MatrixCompanyMessageSearchBridge,
  MatrixCompanyMessageSearchResult,
  MatrixCompanyMessageSearchValue
} from '../../../shared/matrix-company-search'
import {
  type MatrixCompanySearchFileType,
  type MatrixCompanySearchTab,
  parseMatrixCompanySearchQuery
} from '../../../shared/matrix-company-search-query'
import { MatrixFileGlyph } from '../file-glyph'
import { includeRows, virtualRowLayout } from '../virtual-row-layout'

import { companyErrorText } from './outcome'
import { forgetRecentSearch, readRecentSearches, rememberRecentSearch } from './recent-searches'
import { useSearchExtrasCopy } from './search-extras-copy'

interface CompanySearchProps {
  bridge: Required<Pick<MatrixCompanyMessageSearchBridge, 'search' | 'open'>>
  companyId: string
  copy: MatrixCompanyCopy
  locale: string
  onOpen(result: MatrixCompanyMessageSearchResult): Promise<void>
  /** Asked from the workspace header: searched once on mount. */
  initialQuery?: string
  /** Shown in the right pane, whose header already names it. */
  pane?: boolean
  /** Recent searches are kept per account and company on this device. */
  accountKey?: string
  /** from: autocomplete (Mattermost suggests people as you type). */
  people?: readonly { handle: string; name: string }[]
  /** in: autocomplete: the channels this person can search. */
  channels?: readonly string[]
  /**
   * The rooms the selected company's current Shell directories admit, or `null` while admission is pending
   * (validating, stale, unavailable). Results are shown only for these rooms, re-checked on every render, so a
   * withdrawn room's names, snippets and filenames leave the pane at once. Omitted: no gate (tests of the box alone).
   */
  admittedRoomIds?: readonly string[] | null
  /** The admitted channels' and conversations' IDs: a recent search may name a room by ID as well as by name. */
  admittedTargetIds?: readonly string[]
}

interface Suggestion {
  key: string
  /** What replaces the word being typed. */
  insert: string
  label: string
  description?: string
  icon?: 'person' | 'channel' | 'recent'
  /** A recent search runs at once. */
  run?: boolean
}

const FILE_TYPES: MatrixCompanySearchFileType[] = ['all', 'images', 'pdfs', 'documents', 'other']

function foldName(value: string): string {
  return value.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase()
}

function today(): string {
  const value = new Date()

  return `${value.getFullYear().toString().padStart(4, '0')}-${(value.getMonth() + 1).toString().padStart(2, '0')}-${value.getDate().toString().padStart(2, '0')}`
}

export function CompanySearch({ accountKey, admittedRoomIds, admittedTargetIds = [], bridge, channels = [], companyId, copy,
  initialQuery = '', locale, onOpen, pane = false, people = [] }: CompanySearchProps) {
  const extras = useSearchExtrasCopy()
  const [storedRecent, setRecent] = useState(() => accountKey ? readRecentSearches(accountKey, companyId) : [])
  const admitted = useMemo(() => admittedRoomIds === undefined ? undefined : new Set(admittedRoomIds ?? []), [admittedRoomIds])
  const admissionPending = admittedRoomIds === null
  // A recent search that names a room (every in: and -in:, by name, target ID or room ID) is offered only while each of
  // those rooms is still admitted; once admission is current and one is gone, the query is forgotten on this device too.
  const channelNames = useMemo(() => new Set(channels.map(name => foldName(name))), [channels])
  const recentAdmitted = (item: string) => {
    if (admittedRoomIds === undefined) {return true}

    if (admissionPending) {return false}

    const parsedItem = parseMatrixCompanySearchQuery(item)
    const selectors = [...parsedItem.inAll, ...(parsedItem.in ? [parsedItem.in] : []), ...parsedItem.excludedIn]

    return selectors.every(selector => channelNames.has(foldName(selector.replace(/^#/u, ''))) ||
      admittedTargetIds.includes(selector) || Boolean(admitted?.has(selector)))
  }
  const recent = storedRecent.filter(recentAdmitted)
  const withdrawnRecent = admittedRoomIds && accountKey ? storedRecent.filter(item => !recentAdmitted(item)) : []
  const withdrawnRecentKey = withdrawnRecent.join('\n')

  useEffect(() => {
    if (!accountKey || !withdrawnRecentKey) {return}

    let next = storedRecent

    for (const item of withdrawnRecentKey.split('\n')) {next = forgetRecentSearch(accountKey, companyId, item)}

    setRecent(next)
  // Only a change in what was withdrawn rewrites the stored list.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accountKey, companyId, withdrawnRecentKey])
  const [active, setActive] = useState(-1)
  const [query, setQuery] = useState(initialQuery)
  const [tab, setTab] = useState<MatrixCompanySearchTab>('messages')
  const [selectedFileType, setSelectedFileType] = useState<MatrixCompanySearchFileType>('all')
  const [value, setValue] = useState<MatrixCompanyMessageSearchValue>()
  const [loading, setLoading] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState<MatrixCompanyErrorCode>()
  const [opening, setOpening] = useState<string>()
  const [focused, setFocused] = useState(false)
  const attemptRef = useRef(0)
  const openAttemptRef = useRef(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const parsed = useMemo(() => parseMatrixCompanySearchQuery(query.trim()), [query])
  // The last first-page search asked, so a change in admission can ask it again.
  const searchedRef = useRef<{ tab: MatrixCompanySearchTab; fileType: MatrixCompanySearchFileType; query: string } | undefined>(undefined)

  useEffect(() => () => {
    attemptRef.current += 1
    openAttemptRef.current += 1
  }, [])

  // A query asked from the header box is searched straight away; the pane is the results, not another form.
  const searchRef = useRef<() => Promise<void>>(async () => {})

  useEffect(() => {
    if (initialQuery.trim()) {void searchRef.current()}
  }, [initialQuery])

  const search = async (
    nextTab: MatrixCompanySearchTab = tab,
    nextFileType: MatrixCompanySearchFileType = selectedFileType,
    nextBatch?: string,
    asked: string = query
  ) => {
    const trimmed = asked.trim()
    const parsedQuery = parseMatrixCompanySearchQuery(trimmed)

    if (parsedQuery.errors.length > 0 || [...trimmed].length < 2) {return}
    const attempt = ++attemptRef.current
    nextBatch ? setLoadingMore(true) : setLoading(true)
    setError(undefined)

    if (!nextBatch) {
      setValue(undefined)
      searchedRef.current = { tab: nextTab, fileType: nextFileType, query: trimmed }
    }

    // Admission is pending: nothing is asked until it is current again; the change below asks then.
    if (admissionPending) {return}

    try {
      const result = await bridge.search({ companyId, query: trimmed, limit: 25, tab: nextTab, fileType: nextFileType,
        ...(nextBatch ? { nextBatch } : {}) })

      if (attemptRef.current !== attempt) {return}

      // A later page whose search changed under it (capabilities flipped, admission changed): start again from the
      // first page rather than leaving the earlier pages behind an error.
      if (!result.ok && nextBatch && result.error === 'cancelled') {
        setLoadingMore(false)
        void search(nextTab, nextFileType, undefined, trimmed)

        return
      }

      if (!result.ok) {setError(result.error);

 return}

      if (!nextBatch && accountKey) {setRecent(rememberRecentSearch(accountKey, companyId, trimmed))}

      setValue(current => {
        if (!nextBatch || !current) {
          return result.value
        }

        const existingIds = new Set(current.results.map(existing => existing.eventId))

        return {
          ...result.value,
          results: [...current.results, ...result.value.results.filter(item => !existingIds.has(item.eventId))]
        }
      })
    } catch {
      if (attemptRef.current === attempt) {setError('unavailable')}
    } finally {
      if (attemptRef.current === attempt) {setLoading(false); setLoadingMore(false)}
    }
  }

  searchRef.current = () => search()

  // Results and requests belong to one admission round. When the admitted rooms change (a withdrawal, a reconnect,
  // pending validation), a request still in flight is discarded and the results on screen are dropped, then the
  // same search is asked again under the current admission. Nothing read before the change can come back after it.
  const admissionRound = admittedRoomIds === undefined ? 'open' : admittedRoomIds === null ? 'pending' : admittedRoomIds.join('\n')
  const admissionRoundRef = useRef(admissionRound)

  useEffect(() => {
    if (admissionRoundRef.current === admissionRound) {return}

    admissionRoundRef.current = admissionRound
    attemptRef.current += 1
    setValue(undefined)
    setError(undefined)
    setLoadingMore(false)
    const last = searchedRef.current

    if (last && admissionRound !== 'pending') {
      void search(last.tab, last.fileType, undefined, last.query)
    } else {
      setLoading(Boolean(last))
    }
  // The search closure of this render is the current one; only the round decides when to run.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [admissionRound])

  // Changing what is searched answers again for the query already typed: results never just vanish.
  const switchTab = (next: MatrixCompanySearchTab) => {
    attemptRef.current += 1
    setTab(next)
    setValue(undefined)
    setError(undefined)
    setLoading(false)
    void search(next, selectedFileType)
  }

  const switchFileType = (next: MatrixCompanySearchFileType) => {
    attemptRef.current += 1
    setSelectedFileType(next)
    setValue(undefined)
    setError(undefined)
    setLoading(false)
    void search(tab, next)
  }

  const open = async (result: MatrixCompanyMessageSearchResult) => {
    if (opening) {return}
    const attempt = ++openAttemptRef.current
    setOpening(result.eventId)
    setError(undefined)

    try {
      const opened = await bridge.open({ companyId, channelId: result.channelId, roomId: result.roomId,
        eventId: result.eventId, ...(result.threadRootId ? { threadRootId: result.threadRootId } : {}) })

      if (openAttemptRef.current !== attempt) {return}

      if (!opened.ok) {setError(opened.error);

 return}

      await onOpen(result)
    } catch {
      if (openAttemptRef.current === attempt) {setError('unavailable')}
    } finally {
      if (openAttemptRef.current === attempt) {setOpening(undefined)}
    }
  }

  // What may be on screen: only results in rooms still admitted (and nothing while admission is pending). A page
  // that failed after earlier pages keeps the earlier ones on screen, with the failure said beside them.
  const shownValue: MatrixCompanyMessageSearchValue | undefined = value && (!error || value.results.length > 0) && !admissionPending
    ? { ...value, results: admitted ? value.results.filter(result => admitted.has(result.roomId)) : value.results }
    : undefined

  const operators: Suggestion[] = [
    { key: 'from', insert: 'from:@', label: 'from:@', description: copy.searchSuggestions.from },
    { key: 'in', insert: 'in:#', label: 'in:#', description: copy.searchSuggestions.in },
    { key: 'on', insert: `on:${today()}`, label: `on:${today()}`, description: extras.on },
    { key: 'before', insert: `before:${today()}`, label: `before:${today()}`, description: copy.searchSuggestions.before },
    { key: 'after', insert: `after:${today()}`, label: `after:${today()}`, description: copy.searchSuggestions.after },
    { key: 'phrase', insert: `"${copy.searchSuggestions.phrase}"`, label: `"${copy.searchSuggestions.phrase}"`, description: copy.searchSuggestions.phrase },
    { key: 'exclude', insert: '-', label: '-', description: extras.exclude }
  ]

  // The word being typed: Mattermost suggests people after from:, channels after in:, else the modifiers.
  const word = /\s$/u.test(query) ? '' : query.split(/\s/u).at(-1) ?? ''
  const fold = (value: string) => value.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase()
  const personWord = /^(-?)from:@?(.*)$/iu.exec(word)
  const channelWord = /^(-?)in:#?(.*)$/iu.exec(word)

  // An empty box offers recent searches first, then the modifiers (Mattermost's search options).
  const suggestions: Suggestion[] = !focused ? [] : !query.trim()
    ? [...recent.map(item => ({ key: `recent:${item}`, insert: item, label: item, icon: 'recent' as const, run: true })), ...operators]
    : personWord && people.length
      ? people.filter(person => !personWord[2] || [person.handle, person.name].some(value => fold(value).includes(fold(personWord[2]!))))
        .slice(0, 8).map(person => ({ key: `person:${person.handle}`, insert: `${personWord[1]}from:@${person.handle} `,
          label: `@${person.handle}`, description: person.name, icon: 'person' as const }))
      : channelWord && channels.length
        ? channels.filter(name => !channelWord[2] || fold(name).includes(fold(channelWord[2]!)))
          // A name with spaces is quoted, as the Shell's grammar reads it (`in:"Release Planning"`).
          .slice(0, 8).map(name => ({ key: `channel:${name}`, insert: `${channelWord[1]}in:${/\s/u.test(name) ? `"${name.replace(/(["\\])/gu, '\\$1')}"` : `#${name}`} `,
            label: `#${name}`, icon: 'channel' as const }))
        : word.startsWith('"') ? []
          : word.startsWith('-')
            // After a hyphen: the modifiers Mattermost can leave out, a person or a channel.
            ? operators.filter(item => (item.key === 'from' || item.key === 'in') && item.key.startsWith(fold(word.slice(1))))
              .map(item => ({ ...item, key: `-${item.key}`, insert: `-${item.insert}`, label: `-${item.label}`, description: extras.exclude }))
            : operators.filter(item => !word || item.key.startsWith(fold(word).split(':', 1)[0]!))

  const pick = (item: Suggestion) => {
    setActive(-1)

    if (item.run) {
      attemptRef.current += 1
      setQuery(item.insert)
      setValue(undefined)
      setError(undefined)
      void search(tab, selectedFileType, undefined, item.insert)
      inputRef.current?.blur()

      return
    }

    const base = word ? query.slice(0, query.length - word.length) : query.replace(/\s*$/u, query.trim() ? ' ' : '')
    setQuery(`${base}${item.insert}`)
    inputRef.current?.focus()
  }

  return (
    <section className="grid gap-(--ak-s2)" data-matrix-company-search>
      <div className="flex flex-wrap items-center justify-between gap-(--ak-s2)">
        <h3 className={pane ? 'sr-only' : 'text-(length:--atum-t-title) font-semibold text-(--atum-ink)'}>{copy.searchMessages}</h3>
        <div aria-label={copy.searchMessages} className="ak-seg ak-seg--sm" role="radiogroup">
          {(['messages', 'files'] as const).map(item => (
            <button aria-checked={tab === item} className={tab === item ? 'is-selected' : undefined}
              key={item} onClick={() => switchTab(item)} role="radio" type="button">
              {item === 'messages' ? copy.searchMessagesTab : copy.searchFilesTab}
            </button>
          ))}
        </div>
      </div>
      <form className="grid gap-(--ak-s2)" onSubmit={event => {event.preventDefault(); void search()}}>
        <div className="relative">
          <label className="ak-field ak-field--search">
            <SearchIcon aria-hidden className="ak-icon ak-icon--sm" />
            <input aria-activedescendant={active >= 0 && suggestions[active] ? `${companyId}-search-suggestion-${active}` : undefined}
              aria-autocomplete="list" aria-controls={suggestions.length ? `${companyId}-search-suggestions` : undefined}
              aria-expanded={suggestions.length > 0} aria-label={copy.searchMessages} maxLength={200} onBlur={() => {
                setFocused(false)
                setActive(-1)
              }}
              onChange={event => {
                attemptRef.current += 1
                setQuery(event.currentTarget.value)
                setValue(undefined)
                setError(undefined)
                setLoading(false)
                setActive(-1)
              }}
              onFocus={() => setFocused(true)}
              onKeyDown={event => {
                if (!suggestions.length) {return}

                if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                  event.preventDefault()
                  const step = event.key === 'ArrowDown' ? 1 : -1
                  // -1 is the box itself: the arrows wrap through the suggestions and back to it.
                  setActive(current => {
                    const next = current + step

                    return next < -1 ? suggestions.length - 1 : next >= suggestions.length ? -1 : next
                  })
                } else if ((event.key === 'Enter' || event.key === 'Tab') && active >= 0 && suggestions[active]) {
                  event.preventDefault()
                  pick(suggestions[active]!)
                } else if (event.key === 'Escape') {
                  setActive(-1)
                  setFocused(false)
                }
              }} placeholder={copy.searchPlaceholder} ref={inputRef} role="combobox" value={query} />
          </label>
          {suggestions.length > 0 && (
            <div aria-label={!query.trim() && recent.length ? extras.recentSearches : personWord ? extras.people : channelWord ? extras.channels : copy.searchOperators}
              className="ak-menu absolute inset-x-0 top-full z-10 mt-(--ak-s1)" data-matrix-company-search-suggestions id={`${companyId}-search-suggestions`}
              role="listbox">
              {!query.trim() && recent.length > 0 && <p className="px-(--ak-s3) pt-(--ak-s2) [font:var(--ak-t-caption)] text-(--ak-ink-3)">{extras.recentSearches}</p>}
              {suggestions.map((item, index) => (
                <div className="flex items-center" key={item.key}>
                  <button aria-selected={index === active} className="flex min-w-0 flex-1 items-center gap-(--ak-s2)"
                    id={`${companyId}-search-suggestion-${index}`}
                    onMouseDown={event => {
                      event.preventDefault()
                      pick(item)
                    }} role="option" type="button">
                    {item.icon === 'recent' && <Clock aria-hidden className="ak-icon ak-icon--sm shrink-0 text-(--ak-ink-3)" />}
                    {item.icon === 'person' && <UserCircle aria-hidden className="ak-icon ak-icon--sm shrink-0 text-(--ak-ink-3)" />}
                    {item.icon === 'channel' && <Hash aria-hidden className="ak-icon ak-icon--sm shrink-0 text-(--ak-ink-3)" />}
                    <span className="truncate">{item.label}</span>
                    {item.description && <span className="truncate text-(--ak-ink-3)">{item.description}</span>}
                  </button>
                  {item.icon === 'recent' && accountKey && (
                    <button aria-label={extras.removeRecent(item.label)} className="ak-iconbtn ak-iconbtn--sm" onMouseDown={event => {
                      event.preventDefault()
                      setRecent(forgetRecentSearch(accountKey, companyId, item.label))
                    }} type="button"><X aria-hidden className="ak-icon ak-icon--sm" /></button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
        {parsed.chips.length > 0 && (
          <div aria-label={copy.searchOperators} className="flex flex-wrap gap-(--ak-s1)">
            {parsed.chips.map((chip, index) => <span className="ak-badge ak-badge--quiet" key={`${chip.operator}:${chip.value}:${index}`}>{chip.label}</span>)}
          </div>
        )}
        {parsed.errors.length > 0 && <p className="ak-field-help ak-field-help--error" role="alert">{copy.searchInvalidQuery}</p>}
        {tab === 'files' && (
          <div aria-label={copy.searchFileType} className="ak-seg ak-seg--sm flex-wrap" role="radiogroup">
            {FILE_TYPES.map(type => (
              <button aria-checked={selectedFileType === type} className={selectedFileType === type ? 'is-selected' : undefined}
                key={type} onClick={() => switchFileType(type)} role="radio" type="button">
                {copy.searchFileTypes[type]}
              </button>
            ))}
          </div>
        )}
        <Button className={pane ? 'sr-only' : undefined} disabled={loading || parsed.errors.length > 0 || [...query.trim()].length < 2}
          type="submit" variant="secondary">
          <SearchIcon aria-hidden />{copy.searchAction}
        </Button>
      </form>
      {loading && <Loader className="size-5" label={copy.searchMessages} size="sm" />}
      {error && <p className="text-sm text-destructive" role="alert">{companyErrorText(error, copy)}</p>}
      {admissionPending && (value || loading) && (
        <p className="text-xs text-(--atum-ink-muted)" data-matrix-company-search-pending role="status">{copy.loadingChannels}</p>
      )}
      {shownValue && (
        <div className="grid gap-(--ak-s2)">
          <p className="text-xs text-(--atum-ink-muted)" role="status">
            {shownValue.coverage.source === 'loaded_history'
              ? copy.searchLoadedHistory
              : copy.searchCoverage(shownValue.coverage.searchedRooms, shownValue.coverage.eligibleRooms)}
          </p>
          {Boolean(shownValue.coverage.encryptedRooms) && <p className="text-xs text-(--atum-ink-muted)" role="status">
            {copy.searchEncryptedUnavailable(shownValue.coverage.encryptedRooms ?? 0)}
          </p>}
          {shownValue.results.length === 0 ? (
            <p className="text-sm text-(--atum-ink-muted)">{tab === 'files' ? copy.searchNoFiles : copy.searchNoResults}</p>
          ) : (
            <CompanySearchResultList
              copy={copy}
              locale={locale}
              onOpen={result => void open(result)}
              opening={Boolean(opening)}
              pane={Boolean(pane)}
              results={shownValue.results}
              tab={tab}
            />
          )}
          {shownValue.nextBatch ? <Button disabled={loadingMore} onClick={() => void search(tab, selectedFileType, shownValue.nextBatch)}
            type="button" variant="secondary">{copy.searchLoadMore}</Button>
            : shownValue.coverage.truncated && <p className="text-xs text-(--atum-ink-muted)">{copy.searchTruncated}</p>}
        </div>
      )}
      {tab === 'files' && !value && !loading && <div className="flex items-center gap-(--ak-s1) text-(--ak-ink-3)">
        <Files aria-hidden className="ak-icon ak-icon--sm" /><span className="text-xs">{copy.searchPlaceholder}</span>
      </div>}
    </section>
  )
}

const VIRTUALIZE_RESULTS_THRESHOLD = 40

function CompanySearchResultList({
  copy,
  locale,
  onOpen,
  opening,
  pane,
  results,
  tab
}: {
  copy: MatrixCompanyCopy
  locale: string
  onOpen: (result: MatrixCompanyMessageSearchResult) => void
  opening: boolean
  pane: boolean
  results: readonly MatrixCompanyMessageSearchResult[]
  tab: MatrixCompanySearchTab
}) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const virtualized = results.length > VIRTUALIZE_RESULTS_THRESHOLD
  const [focused, setFocused] = useState(-1)
  const dateFormat = useMemo(
    () => new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }),
    [locale]
  )
  const virtualizer = useVirtualizer({
    count: virtualized ? results.length : 0,
    rangeExtractor: includeRows(0, results.length - 1, focused - 1, focused, focused + 1),
    getItemKey: index => results[index]!.eventId,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => (pane ? 72 : 84),
    overscan: 6,
    initialRect: { width: 640, height: 600 },
    ...virtualRowLayout
  })

  const renderResult = (result: MatrixCompanyMessageSearchResult) => (
    <Button aria-label={result.file ? copy.openFileResult(result.file.name, result.channelName) : undefined}
      className="h-auto w-full justify-start p-0 text-left" disabled={opening} onClick={() => onOpen(result)} variant="text">
      {result.file && <MatrixFileGlyph className="ak-icon ak-icon--lg shrink-0" name={result.file.name} />}
      <span className="grid min-w-0 gap-(--ak-s1)">
        {!result.file && <span className="sr-only">{copy.openSearchResult(result.channelName)}: </span>}
        <span className="text-xs text-(--atum-ink-muted)">
          # {result.channelName} · {result.sender} · {dateFormat.format(new Date(result.at))}
        </span>
        <span className="line-clamp-3 whitespace-pre-wrap break-words text-sm text-(--atum-ink)">{result.snippet}</span>
      </span>
    </Button>
  )

  if (!virtualized) {
    return (
      <ul aria-label={tab === 'files' ? copy.searchFilesTab : copy.searchMessagesTab}
        className={pane ? 'grid divide-y divide-(--atum-panel-line)' : 'grid gap-(--ak-s2)'}>
        {results.map(result => (
          <li className={pane ? 'py-(--ak-s3)' : 'rounded-(--atum-r-control) border border-(--atum-line) p-(--ak-s3)'} key={result.eventId}>
            {renderResult(result)}
          </li>
        ))}
      </ul>
    )
  }

  return (
    <div className="max-h-[60vh] overflow-y-auto" ref={scrollRef}>
      <ul
        aria-label={tab === 'files' ? copy.searchFilesTab : copy.searchMessagesTab}
        className="relative w-full"
        style={{ height: virtualizer.getTotalSize() }}
      >
        {virtualizer.getVirtualItems().map(virtualRow => {
          const result = results[virtualRow.index]!

          return (
            <li
              className={pane ? 'border-b border-(--atum-panel-line) py-(--ak-s3)' : 'pb-(--ak-s2)'}
              data-index={virtualRow.index}
              key={result.eventId}
              onFocus={() => setFocused(virtualRow.index)}
              ref={virtualizer.measureElement}
              style={{
                position: 'absolute',
                top: 0,
                left: 0,
                width: '100%',
                transform: `translateY(${virtualRow.start}px)`
              }}
            >
              <div className={pane ? undefined : 'rounded-(--atum-r-control) border border-(--atum-line) p-(--ak-s3)'}>
                {renderResult(result)}
              </div>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
