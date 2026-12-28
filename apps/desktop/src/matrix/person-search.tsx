import { type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'

import { AtumAssistantAvatar } from '@/app/atum/assistant-avatar'
import { Button } from '@/components/ui/button'
import { NoticeBand } from '@/components/ui/error-state'
import { Input } from '@/components/ui/input'
import { useI18n } from '@/i18n'
import { Spinner } from '@/lib/icons'
import { cn } from '@/lib/utils'

import type { MatrixAgentView, MatrixSnapshot } from '../../shared/matrix'
import type { MatrixAliasBridge } from '../../shared/matrix-aliases'
import type { MatrixPeopleSearchPerson } from '../../shared/matrix-people-search'

import { useMatrixAvatarFace } from './avatar-face'
import {
  directRoomWith,
  knownPeople,
  lookupPerson,
  lookupPersonByEmail,
  type MatrixPeopleDirectoryFailure,
  type MatrixPersonHolder,
  type MatrixPersonLookup,
  notPeople,
  parsePersonQuery,
  searchPeopleDirectoryResult
} from './people'
import { useMatrixHandleContacts } from './person-handle-contacts'
import { personHandleText } from './person-handle-line'
import { useMatrixHandles } from './person-handles'
import { useRosterCreateCopy } from './roster-create-copy'
import { matrixRosterAgentName } from './roster-model'
import { startVisibleInterval } from './visible-interval'

/** Someone the search found: a person, or one of the owner's own assistants. */
export interface FoundPerson {
  userId: string
  /** Their conversation's name when the owner already talks to them, else their @name. */
  name: string
  handle?: string
  holder: MatrixPersonHolder
  /** One of the owner's own assistants: opened as an assistant, never invited as a person. */
  ownAgent?: MatrixAgentView
  /** The direct conversation with them, when one exists. */
  roomId?: string
}

/** How strongly a row's action reads: the dialog's main act, an option, or one already taken. */
export type PersonActionTone = 'primary' | 'quiet' | 'done'

/** What a found person's row offers: one action, or a plain reason there is none. */
export type PersonOffer =
  | { label: string; onSelect(): void; disabled?: boolean; tone?: PersonActionTone }
  | { note: string }

/** What inviting an address to Atum came to: sent, wait (the address or the inviter's budget), or failed. */
export type PersonInviteOutcome = 'invited' | 'limited' | 'failed'

/** An answer belongs to the query it was asked for; it is never shown against other text. */
type SearchState =
  | { state: 'idle' }
  /** An email with no one on Atum behind it: the row offers an invitation. */
  | { state: 'invite'; query: string; email: string }
  | { state: 'searching'; query: string }
  | { state: 'nameOnly'; query: string }
  | { state: 'done'; query: string; result: MatrixPersonLookup; retryAt?: number }

/** The directory's name search, apart from Find: its own query, answer and failure. */
type PeopleDirectoryState =
  | { state: 'idle' }
  | { state: 'searching'; query: string }
  | { state: 'ready'; query: string; results: readonly MatrixPeopleSearchPerson[]; limited: boolean }
  | { state: 'failed'; query: string; reason: MatrixPeopleDirectoryFailure; retryAt?: number }

const NO_ONE: readonly FoundPerson[] = []

export const PERSON_AVATAR = 'size-(--atum-avatar-md) shrink-0 rounded-(--atum-r-avatar) text-[0.8125rem] leading-none'

/** One person on one line: their initial, their name, a quiet caption, and what can be done. */
export function PersonRow({
  action,
  caption,
  id,
  name
}: {
  action?: ReactNode
  caption?: ReactNode
  id: string
  name: string
}) {
  const { face } = useMatrixAvatarFace(id)

  return (
    <div className="flex min-h-11 items-center gap-2.5 rounded-(--atum-r-row) px-2 py-1" data-matrix-person-row={id}>
      <AtumAssistantAvatar className={PERSON_AVATAR} face={face} id={id} name={name.replace(/^@/, '')} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-(length:--atum-t-control) text-(--atum-ink)">{name}</span>
        {caption && (
          <span className="block text-(length:--atum-t-caption) leading-(--atum-lh-caption) text-(--atum-ink-muted)">
            {caption}
          </span>
        )}
      </span>
      {action}
    </div>
  )
}

/** A row's one action: a compact pill, so a list of people stays light. */
export function PersonAction({
  children,
  className,
  tone = 'quiet',
  ...props
}: React.ComponentProps<'button'> & { tone?: PersonActionTone }) {
  return (
    <button
      className={cn(
        'inline-flex h-7 shrink-0 items-center gap-1 rounded-(--control-radius) px-3 text-(length:--atum-t-caption) font-medium transition-colors disabled:pointer-events-none disabled:opacity-45',
        tone === 'primary' && 'bg-(--atum-ink) text-(--atum-on-accent) hover:bg-(--atum-ink-soft)',
        tone === 'quiet' && 'bg-(--atum-sunk) text-(--atum-ink) hover:bg-(--atum-hover)',
        tone === 'done' && 'text-(--atum-ink-muted) hover:text-(--atum-ink)',
        className
      )}
      type="button"
      {...props}
    >
      {children}
    </button>
  )
}

/** A quiet line under a field: a hint or a plain state, never an error banner. */
export function QuietLine({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <p
      className={cn('text-(length:--atum-t-caption) leading-(--atum-lh-caption) text-(--atum-ink-muted)', className)}
      role="status"
    >
      {children}
    </p>
  )
}

/** When a rate limit asking to wait `retryAfterSeconds` (from now) ends, as a clock deadline
 * to spread into a failed state; nothing when the server gave no delay. */
export function retryDeadline(retryAfterSeconds: number | undefined): { retryAt?: number } {
  return retryAfterSeconds && retryAfterSeconds > 0 ? { retryAt: Date.now() + retryAfterSeconds * 1000 } : {}
}

/** A finished Find (by @name or email), carrying its rate limit's deadline so the refusal
 * counts down: every lookup path settles through here. */
export function finishedLookup(query: string, result: MatrixPersonLookup) {
  return {
    state: 'done' as const,
    query,
    result,
    ...(result.state === 'failed' && result.reason === 'limit' ? retryDeadline(result.retryAfterSeconds) : {})
  }
}

/**
 * Whole seconds left until `retryAt`, ticking once a second and stopping at 0; `undefined` with
 * no deadline. A new deadline (a new rate-limit answer) restarts it; unmount clears the tick.
 */
export function useRetrySeconds(retryAt: number | undefined): number | undefined {
  const [clock, setClock] = useState(() => ({ retryAt, now: Date.now() }))
  // A new deadline reads the clock now, not at the previous deadline's last tick.
  const current = clock.retryAt === retryAt ? clock : { retryAt, now: Date.now() }
  if (current !== clock) {
    setClock(current)
  }

  useEffect(() => {
    if (retryAt === undefined || retryAt <= Date.now()) {
      return
    }

    let stop: (() => void) | undefined

    stop = startVisibleInterval(() => {
      const now = Date.now()
      setClock({ retryAt, now })
      if (now >= retryAt) {
        stop?.()
      }
    }, 1000)

    return () => stop?.()
  }, [retryAt])

  return retryAt === undefined ? undefined : Math.max(0, Math.ceil((retryAt - current.now) / 1000))
}

/** A search refusal in plain words; a rate limit counts down to its deadline, then says so. */
export function SearchRefusalText({ reason, retryAt }: { reason: MatrixPeopleDirectoryFailure; retryAt?: number }) {
  const copy = useRosterCreateCopy()
  const seconds = useRetrySeconds(reason === 'limit' ? retryAt : undefined)

  return reason === 'limit'
    ? seconds === undefined
      ? copy.rateLimitedSoon
      : seconds > 0
        ? copy.rateLimited(seconds)
        : copy.rateLimitOver
    : reason === 'signedOut'
      ? copy.signedOut
      : copy.searchFailed
}

/**
 * The people directory couldn't answer: said plainly (too fast, signed out, or unreachable)
 * with a way to ask again, so a failed search never passes for "no one matched".
 */
export function PeopleDirectoryNotice({
  className,
  onRetry,
  reason,
  retryAt
}: {
  className?: string
  onRetry(): void
  reason: MatrixPeopleDirectoryFailure
  retryAt?: number
}) {
  const copy = useRosterCreateCopy()

  return (
    <div className={cn('grid gap-1.5', className)} data-matrix-people-directory-failed={reason}>
      <NoticeBand role="status" tone={reason === 'limit' ? 'notice' : 'failure'}>
        <SearchRefusalText reason={reason} retryAt={retryAt} />
      </NoticeBand>
      <Button className="justify-self-start" onClick={onRetry} size="sm" type="button" variant="secondary">
        {copy.retrySearch}
      </Button>
    </div>
  )
}

/**
 * Find someone new by their exact public @name (the directory never lists people), or by a
 * complete Matrix address for those who know theirs. The query is the caller's, so it can
 * also filter the people already known; only Find spends a lookup. Every answer has its own
 * plain state, and an answer that comes back after the query changed is dropped.
 */
export function PersonSearch({
  autoFocus,
  bridge = window.atumMatrix?.aliases,
  children,
  disabled,
  invite,
  label,
  offer,
  onQueryChange,
  placeholder,
  query,
  seed,
  snapshot
}: {
  autoFocus?: boolean
  /** The alias bridge (defaults to the window's); without one, only addresses work. */
  bridge?: MatrixAliasBridge
  /** Rows for people already known, filtered by the same query, shown under the answer. */
  children?: ReactNode
  disabled?: boolean
  /** Invite an email with no account to Atum; without it an unknown address is just not found. */
  invite?(email: string): Promise<PersonInviteOutcome>
  label: string
  offer(person: FoundPerson): PersonOffer
  onQueryChange(value: string): void
  placeholder: string
  query: string
  /** Changing it runs a search for the query as it is (the start menu's "Find @name"). */
  seed?: number
  snapshot: MatrixSnapshot
}) {
  const copy = useRosterCreateCopy()
  const handles = useMatrixHandles(snapshot.identity?.userId)
  const [search, setSearch] = useState<SearchState>({ state: 'idle' })
  // The name search's own state, apart from Find's: a snapshot update never re-asks the
  // directory, and neither one's answer (or failure) can overwrite the other's.
  const [directoryState, setDirectoryState] = useState<PeopleDirectoryState>({ state: 'idle' })
  const [directoryRetry, setDirectoryRetry] = useState(0)
  const directoryRetried = useRef(false)
  const generation = useRef(0)
  const directoryGeneration = useRef(0)
  const findRef = useRef<() => void>(() => {})
  const mounted = useRef(false)
  const seeded = useRef<number | undefined>(undefined)
  const parsed = parsePersonQuery(query)
  const current: SearchState = search.state !== 'idle' && search.query === query ? search : { state: 'idle' }
  const directoryNow = useMemo<PeopleDirectoryState>(
    () => (directoryState.state !== 'idle' && directoryState.query === query ? directoryState : { state: 'idle' }),
    [directoryState, query]
  )
  // Who the directory found, minus anyone the roster already lists: filtered here, at render,
  // so a snapshot that changes who is known re-filters without a second request.
  const directory = useMemo<readonly FoundPerson[]>(() => {
    if (directoryNow.state !== 'ready') {
      return NO_ONE
    }
    const excluded = notPeople(snapshot)
    const known = new Set(knownPeople(snapshot).map(person => person.userId))
    return directoryNow.results
      .filter(person => !excluded.has(person.userId) && !known.has(person.userId))
      .map(person => ({
        userId: person.userId,
        name: person.name,
        ...(person.handle ? { handle: person.handle } : {}),
        holder: 'person' as const
      }))
  }, [directoryNow, snapshot])
  useMatrixHandleContacts(snapshot.identity?.userId,directory.map(person=>person.userId),Boolean(snapshot.domainEnabled))

  useEffect(() => {
    mounted.current = true

    return () => {
      mounted.current = false
    }
  }, [])

  // Any change of text ends the Find in flight (even back to the same text): a newer generation,
  // so its late answer is dropped, and no "Searching…" left behind. In the commit itself, so no
  // answer can land between the render and the reset.
  useLayoutEffect(() => {
    generation.current += 1
    setSearch(current => (current.state === 'idle' ? current : { state: 'idle' }))
  }, [query])

  useEffect(() => {
    const text = query.trim()
    const bridge = typeof window === 'undefined' ? undefined : window.atumMatrix?.people
    const mine = ++directoryGeneration.current
    // Retry asks again at once; typing waits for the pause.
    const delay = directoryRetried.current ? 0 : 250
    directoryRetried.current = false
    if (disabled || !bridge || [...text].length < 2 || parsePersonQuery(query).kind === 'email') {
      setDirectoryState({ state: 'idle' })
      return
    }
    const timer = setTimeout(() => {
      setDirectoryState({ state: 'searching', query })
      void searchPeopleDirectoryResult(bridge, text).then(result => {
        if (!mounted.current || directoryGeneration.current !== mine) {
          return
        }
        setDirectoryState(
          result.state === 'ready'
            ? { state: 'ready', query, results: result.results, limited: result.limited }
            : {
                state: 'failed',
                query,
                reason: result.reason,
                ...(result.reason === 'limit' ? retryDeadline(result.retryAfterSeconds) : {})
              }
        )
      })
    }, delay)
    return () => clearTimeout(timer)
  }, [directoryRetry, disabled, query])

  const retryDirectory = () => {
    directoryRetried.current = true
    setDirectoryRetry(value => value + 1)
  }

  // An email is looked up by itself once typing settles: someone on Atum, or an invitation.
  useEffect(() => {
    if (disabled || parsePersonQuery(query).kind !== 'email') {
      return
    }
    const timer = setTimeout(() => findRef.current(), 400)
    return () => clearTimeout(timer)
  }, [disabled, query])

  // Whether Find number `mine` may still answer: only the newest, asked since the text last changed.
  const settles = (mine: number) => mounted.current && generation.current === mine

  const find = () => {
    // Only the newest search may answer; an older one still in flight is dropped.
    const mine = ++generation.current

    if (parsed.kind === 'empty') {
      setSearch({ state: 'idle' })
    } else if (parsed.kind === 'text') {
      setSearch({ state: 'nameOnly', query })
    } else if (parsed.kind === 'email') {
      setSearch({ state: 'searching', query })
      void lookupPersonByEmail(bridge, parsed.email, window.atumMatrix?.people).then(result => {
        if (settles(mine)) {
          setSearch(result.state === 'missing' && invite
            ? { state: 'invite', query, email: parsed.email }
            : finishedLookup(query, result))
        }
      })
    } else if (parsed.kind === 'matrixId') {
      // Someone who typed a whole address knows who they mean: no directory round trip.
      setSearch({
        state: 'done',
        query,
        result: { state: 'found', handle: '', holder: 'person', userId: parsed.userId }
      })
    } else {
      setSearch({ state: 'searching', query })
      void lookupPerson(bridge, parsed.handle).then(result => {
        if (settles(mine)) {
          setSearch(finishedLookup(query, result))
        }
      })
    }
  }

  findRef.current = find

  useEffect(() => {
    if (seed !== undefined && seeded.current !== seed) {
      seeded.current = seed
      find()
    }
    // A seed runs once, for the query it arrived with.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seed])

  return (
    <div className="flex flex-col gap-2" data-matrix-person-search>
      <form
        className="flex items-center gap-2"
        onSubmit={event => {
          event.preventDefault()

          if (!disabled) {
            find()
          }
        }}
      >
        <Input
          aria-label={label}
          autoFocus={autoFocus}
          className="atum-input h-9 min-w-0 flex-1"
          disabled={disabled}
          maxLength={1024}
          onChange={event => onQueryChange(event.target.value)}
          placeholder={placeholder}
          value={query}
        />
        <Button
          disabled={disabled || current.state === 'searching' || parsed.kind === 'empty'}
          type="submit"
          variant="secondary"
        >
          {copy.find}
        </Button>
      </form>
      {current.state === 'invite' && invite ? (
        <PersonInviteRow email={current.email} invite={invite} key={current.email} />
      ) : (
        <PersonSearchAnswer offer={offer} search={current} snapshot={snapshot} />
      )}
      {directoryNow.state === 'searching' && current.state === 'idle' && (
        <div
          aria-live="polite"
          className="flex items-center gap-2 py-1 text-(length:--atum-t-caption) text-(--atum-ink-muted)"
          data-matrix-person-directory-searching
          role="status"
        >
          <Spinner className="size-4 animate-spin" />
          {copy.searching}
        </div>
      )}
      {/* Independent of Find: when both fail, the name search still says when to try again and
          keeps its own Retry (Find's failure stays under the Find form, above). */}
      {directoryNow.state === 'failed' && (
        <PeopleDirectoryNotice
          onRetry={retryDirectory}
          reason={directoryNow.reason}
          retryAt={directoryNow.retryAt}
        />
      )}
      {directory.length > 0 && (
        <div aria-live="polite" className="grid gap-1" data-matrix-person-directory role="status">
          {directory.map(person => {
            const offered = offer(person)
            const atName = personHandleText(person.handle ?? handles[person.userId])
            return (
              <PersonRow
                action={'label' in offered ? (
                  <PersonAction disabled={offered.disabled} onClick={offered.onSelect} tone={offered.tone}>
                    {offered.label}
                  </PersonAction>
                ) : undefined}
                // Their @handle first, then one status: why nothing can be done, else that they're on Atum.
                caption={[atName !== person.name ? atName : undefined, 'note' in offered ? offered.note : copy.onAtum]
                  .filter(Boolean)
                  .join(' · ')}
                id={person.userId}
                key={person.userId}
                name={person.name}
              />
            )
          })}
        </div>
      )}
      {children}
    </div>
  )
}

function PersonSearchAnswer({
  offer,
  search,
  snapshot
}: {
  offer(person: FoundPerson): PersonOffer
  search: SearchState
  snapshot: MatrixSnapshot
}) {
  const copy = useRosterCreateCopy()
  const { t } = useI18n()

  if (search.state === 'idle' || search.state === 'invite') {
    return null
  }

  if (search.state === 'searching') {
    return (
      <div
        aria-live="polite"
        className="flex items-center gap-2 py-1 text-(length:--atum-t-caption) text-(--atum-ink-muted)"
        role="status"
      >
        <Spinner className="size-4 animate-spin" />
        {copy.searching}
      </div>
    )
  }

  if (search.state === 'nameOnly') {
    return <QuietLine>{copy.nameOnly}</QuietLine>
  }

  const { result } = search

  if (result.state === 'missing') {
    return <QuietLine>{copy.notFound(result.handle)}</QuietLine>
  }

  if (result.state === 'failed') {
    return (
      <div data-matrix-person-find-failed={result.reason}>
        <NoticeBand role="status" tone={result.reason === 'limit' ? 'notice' : 'failure'}>
          <SearchRefusalText reason={result.reason} retryAt={search.retryAt} />
        </NoticeBand>
      </div>
    )
  }

  const handle = result.handle || undefined
  const atName = personHandleText(handle)
  const ownAgent = result.userId ? snapshot.agents?.find(agent => agent.userId === result.userId) : undefined
  const known = result.userId ? directRoomWith(snapshot, result.userId) : undefined

  // The name the roster shows for them, when there is one; otherwise their @name.
  const name =
    (ownAgent && matrixRosterAgentName(ownAgent, t.matrixShell.assistantName)) ||
    known?.name.trim() ||
    atName ||
    result.userId ||
    ''

  // Why there is nothing to do with this @name, when there isn't.
  const reason =
    result.userId && result.userId === snapshot.identity?.userId
      ? copy.you
      : result.holder === 'app'
        ? copy.appHandle
        : result.holder === 'organization'
          ? copy.organizationHandle
          : !result.userId
            ? copy.noAddress
            : result.holder === 'assistant' && !ownAgent
              ? copy.othersAssistant
              : undefined

  const offered: PersonOffer =
    reason !== undefined || !result.userId
      ? { note: reason ?? '' }
      : offer({
          userId: result.userId,
          name,
          handle,
          holder: result.holder,
          ...(ownAgent ? { ownAgent } : {}),
          ...(known ? { roomId: known.id } : {})
        })

  // Their @name when the row shows another name, then one status: why nothing can be done,
  // else who they are to you.
  const caption = [
    name !== atName ? atName : undefined,
    'note' in offered
      ? offered.note
      : ownAgent
        ? copy.yourAssistant
        : result.holder === 'person' && handle
          ? copy.onAtum
          : undefined
  ]
    .filter(Boolean)
    .join(' · ')

  return (
    <div aria-live="polite" data-matrix-person-found role="status">
      <PersonRow
        action={
          'label' in offered ? (
            <PersonAction disabled={offered.disabled} onClick={offered.onSelect} tone={offered.tone}>
              {offered.label}
            </PersonAction>
          ) : undefined
        }
        caption={caption || undefined}
        id={result.userId ?? name}
        name={name}
      />
    </div>
  )
}

/** An address with no one on Atum behind it: one row, one action; then what became of it. */
export function PersonInviteRow({ email, invite }: { email: string; invite(email: string): Promise<PersonInviteOutcome> }) {
  const copy = useRosterCreateCopy()
  const [state, setState] = useState<'ready' | 'inviting' | PersonInviteOutcome>('ready')
  const mounted = useRef(true)

  useEffect(() => {
    mounted.current = true

    return () => {
      mounted.current = false
    }
  }, [])

  const send = () => {
    setState('inviting')
    void invite(email).then(
      outcome => mounted.current && setState(outcome),
      () => mounted.current && setState('failed')
    )
  }

  const caption =
    state === 'invited' ? copy.invitedHint : state === 'limited' ? copy.inviteLimited : copy.notOnAtum

  return (
    <div aria-live="polite" className="grid gap-2" data-matrix-person-invite role="status">
      <PersonRow
        action={
          state === 'invited' ? (
            <PersonAction disabled tone="done">
              {copy.invited}
            </PersonAction>
          ) : state === 'limited' ? undefined : (
            <PersonAction disabled={state === 'inviting'} onClick={send} tone="primary">
              {state === 'inviting' ? copy.inviting : copy.inviteToAtum}
            </PersonAction>
          )
        }
        caption={caption}
        id={email}
        name={email}
      />
      {state === 'failed' && (
        <NoticeBand role="alert" tone="failure">
          {copy.inviteFailed}
        </NoticeBand>
      )}
    </div>
  )
}
