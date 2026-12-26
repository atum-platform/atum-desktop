import { useVirtualizer } from '@tanstack/react-virtual'
import { type ReactNode, type RefObject, useEffect, useId, useMemo, useRef, useState } from 'react'

import { AtumAssistantAvatar } from '@/app/atum/assistant-avatar'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { EmptyState } from '@/components/ui/empty-state'
import { ErrorState, NoticeBand } from '@/components/ui/error-state'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { useI18n } from '@/i18n'
import { ChevronLeft, MessageCircle, Pencil, Sparkles, Spinner, Trash2, UserPlus } from '@/lib/icons'
import { cn } from '@/lib/utils'

import type { MatrixSnapshot } from '../../../shared/matrix'
import {
  type PersonalContact,
  type PersonalContactTextFieldKind,
  sanitizeContactAlias
} from '../../../shared/matrix-contacts'
import { reachAgentPrincipal, useAssistantReach, useAssistantReachBlockEntry } from '../assistant-reach-store'
import { useMatrixAvatarFace } from '../avatar-face'
import { formatReachCopy, useContactsDiscoveryReachCopy } from '../contacts-discovery-reach-copy'
import { useCreationAction } from '../creation-action'
import { directRoomWith, knownPeople, matchesName } from '../people'
import { useMatrixHandleContacts } from '../person-handle-contacts'
import { personHandleText } from '../person-handle-line'
import { useMatrixHandles } from '../person-handles'
import { matrixPersonInfoCopy } from '../person-info-copy'
import { type FoundPerson, PersonAction, type PersonOffer, PersonRow, PersonSearch } from '../person-search'
import { primaryAgent } from '../room-agent'
import { useRosterCreateCopy } from '../roster-create-copy'
import { runMatrixCommand } from '../text-document-actions'

import { canMessageContactAssistant, type UseContactAssistantChat, useContactAssistantChat } from './contact-assistant'
import {
  formatContactsCount,
  PERSONAL_CONTACT_RELATIONSHIP_PRESETS,
  type PersonalContactsCopy,
  usePersonalContactsCopy
} from './copy'
import {
  checkContactField,
  type ContactFailureOutcome,
  contactFieldError,
  contactMatchesQuery,
  contactOutcomeMessage,
  type ContactPresentation
} from './model'
import type { PersonalContactsState, PersonalContactsStore } from './store'

/** Where the dialog opens: the book, one person's card, or the editor for someone new or saved. */
export type PersonalContactsDialogStart =
  | { view: 'list' }
  | { view: 'card'; matrixUser: string }
  | { view: 'save'; matrixUser: string; name?: string }
  | { view: 'edit'; matrixUser: string }

type View =
  | { kind: 'list' }
  | { kind: 'find' }
  | { kind: 'card'; matrixUser: string }
  | { kind: 'editor'; mode: 'save' | 'edit'; matrixUser: string; name?: string }

interface Notice {
  text: string
  tone: 'failure' | 'notice'
}

export interface PersonalContactsDialogProps {
  open: boolean
  onOpenChange(open: boolean): void
  start: PersonalContactsDialogStart
  snapshot: MatrixSnapshot
  store: PersonalContactsStore
  state: PersonalContactsState
  /** An existing conversation with the person: the caller selects it. */
  onOpenRoom(roomId: string): void
  /** A new direct conversation was made (Matrix selects it). */
  onConversationCreated?(): void
}

/**
 * Personal Contacts: the owner's own saved people, with the name they use for them, who they are
 * to them, and a private note. Owner-private and Personal-only: no Team Space roles, guest access or
 * audience controls live here, and removing a contact never blocks anyone or deletes a chat.
 */
export function PersonalContactsDialog(props: PersonalContactsDialogProps) {
  const { onOpenChange, open } = props

  return (
    <Dialog onOpenChange={onOpenChange} open={open}>
      <DialogContent className="max-w-md" data-personal-contacts-dialog>
        {open && <ContactsBody {...props} />}
      </DialogContent>
    </Dialog>
  )
}

function viewFor(start: PersonalContactsDialogStart): View {
  switch (start.view) {
    case 'list':
      return { kind: 'list' }

    case 'card':
      return { kind: 'card', matrixUser: start.matrixUser }

    case 'save':
      return { kind: 'editor', mode: 'save', matrixUser: start.matrixUser, ...(start.name ? { name: start.name } : {}) }

    case 'edit':
      return { kind: 'editor', mode: 'edit', matrixUser: start.matrixUser }
  }
}

/** A name worth prefilling as the alias: a real display name, never an @handle or an address. */
export function prefillContactAlias(name: string | undefined, matrixUser: string): string {
  const trimmed = name?.trim()

  if (!trimmed || trimmed.startsWith('@') || trimmed === matrixUser) {
    return ''
  }

  return sanitizeContactAlias(trimmed) ?? ''
}

/** Names and @handles for saved people, from what this window already knows; nothing is fetched by name. */
function useContactPresentations(snapshot: MatrixSnapshot, contacts: readonly PersonalContact[]) {
  const owner = snapshot.identity?.userId
  const handles = useMatrixHandles(owner)
  useMatrixHandleContacts(
    owner,
    contacts.map(contact => contact.subject.matrixUser),
    Boolean(snapshot.domainEnabled)
  )

  return useMemo(() => {
    const known = new Map(knownPeople(snapshot).map(person => [person.userId, person.name]))
    const members = new Map((snapshot.members ?? []).map(member => [member.userId, member.name?.trim()]))

    const present = (contact: PersonalContact): ContactPresentation => {
      const id = contact.subject.matrixUser
      const handle = personHandleText(handles[id])

      return {
        contact,
        name: contact.alias ?? known.get(id) ?? (members.get(id) || undefined) ?? handle ?? id,
        ...(handle ? { handle } : {})
      }
    }

    return { present, rows: contacts.map(present), known }
  }, [contacts, handles, snapshot])
}

/** The opening view; someone already saved opens on their card instead of a second save. */
function initialView(start: PersonalContactsDialogStart, state: PersonalContactsState, copy: PersonalContactsCopy) {
  const view = viewFor(start)

  if (view.kind === 'editor' && view.mode === 'save' && Object.hasOwn(state.byMatrixUser, view.matrixUser)) {
    return {
      view: { kind: 'card', matrixUser: view.matrixUser } as View,
      notice: { text: copy.alreadySavedNotice, tone: 'notice' } as Notice
    }
  }

  return { view, notice: null }
}

/**
 * Runs one whole operation (the store call and where the dialog goes after it). While one runs, a
 * contact leaving the book is this dialog's own doing, not a removal seen from elsewhere.
 */
export type TrackStoreCall = <T>(call: () => Promise<T>) => Promise<T>

function ContactsBody({
  onConversationCreated,
  onOpenChange,
  onOpenRoom,
  snapshot,
  start,
  state,
  store
}: PersonalContactsDialogProps) {
  const copy = usePersonalContactsCopy()
  const rosterCopy = useRosterCreateCopy()
  const [initial] = useState(() => initialView(start, state, copy))
  const [view, setView] = useState<View>(initial.view)
  const [notice, setNotice] = useState<Notice | null>(initial.notice)
  const [operating, setOperating] = useState(0)
  const { present, rows, known } = useContactPresentations(snapshot, state.contacts)
  const messaging = useCreationAction()
  const reachCopy = useContactsDiscoveryReachCopy()
  const assistantChat = useContactAssistantChat(snapshot, reachCopy, roomId => {
    onOpenChange(false)
    onOpenRoom(roomId)
  })
  const live = useRef(true)

  useEffect(() => {
    live.current = true

    return () => {
      live.current = false
    }
  }, [])

  const go = (next: View, nextNotice: Notice | null = null) => {
    messaging.clearFailure()
    assistantChat.reset()
    setView(next)
    setNotice(nextNotice)
  }

  const track: TrackStoreCall = async call => {
    setOperating(count => count + 1)

    try {
      return await call()
    } finally {
      setOperating(count => count - 1)
    }
  }

  const message = (matrixUser: string) => {
    const room = directRoomWith(snapshot, matrixUser)

    if (room) {
      onOpenChange(false)
      onOpenRoom(room.id)

      return
    }

    messaging.run(
      () => runMatrixCommand({ kind: 'create', name: '', invite: [matrixUser], direct: true }).then(() => true),
      () => {
        if (live.current) {
          onOpenChange(false)
          onConversationCreated?.()
        }
      }
    )
  }

  const viewedUser = view.kind === 'card' || view.kind === 'editor' ? view.matrixUser : undefined

  const contact =
    viewedUser && Object.hasOwn(state.byMatrixUser, viewedUser) ? state.byMatrixUser[viewedUser] : undefined

  const needsContact = view.kind === 'card' || (view.kind === 'editor' && view.mode === 'edit')
  const vanished = needsContact && !contact && operating === 0

  // A contact removed elsewhere (seen on a refresh) leaves its card: back to the book, saying so.
  useEffect(() => {
    if (vanished) {
      messaging.clearFailure()
      assistantChat.reset()
      setView({ kind: 'list' })
      setNotice({ text: copy.errorConflictRemoved, tone: 'notice' })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vanished])

  const list = (
    <ContactsList
      copy={copy}
      notice={notice}
      onAdd={() => go({ kind: 'find' })}
      onOpen={matrixUser => go({ kind: 'card', matrixUser })}
      onRetry={() => void store.load()}
      rows={rows}
      state={state}
    />
  )

  if (view.kind === 'list') {
    return list
  }

  if (view.kind === 'find') {
    return (
      <FindPerson
        byMatrixUser={state.byMatrixUser}
        copy={copy}
        onBack={() => go({ kind: 'list' })}
        onOpenCard={matrixUser => go({ kind: 'card', matrixUser })}
        onPick={(matrixUser, name) =>
          Object.hasOwn(state.byMatrixUser, matrixUser)
            ? go({ kind: 'card', matrixUser }, { text: copy.alreadySavedNotice, tone: 'notice' })
            : go({ kind: 'editor', mode: 'save', matrixUser, ...(name ? { name } : {}) })
        }
        snapshot={snapshot}
      />
    )
  }

  if (view.kind === 'editor' && view.mode === 'save') {
    const name = view.name ?? known.get(view.matrixUser)

    return (
      <ContactEditor
        copy={copy}
        initial={{ alias: prefillContactAlias(name, view.matrixUser), relationship: '', note: '' }}
        key={`save:${view.matrixUser}`}
        matrixUser={view.matrixUser}
        notice={notice}
        // Opened straight on the editor (the chat's "Save to Contacts"): Cancel puts it away.
        onCancel={() => (start.view === 'save' ? onOpenChange(false) : go({ kind: 'find' }))}
        onGone={next => go({ kind: 'list' }, next)}
        onNotice={setNotice}
        onSaved={(matrixUser, next) => go({ kind: 'card', matrixUser }, next)}
        snapshot={snapshot}
        store={store}
        title={copy.saveAction}
        track={track}
      />
    )
  }

  if (!contact) {
    return list
  }

  if (view.kind === 'editor') {
    return (
      <ContactEditor
        contact={contact}
        copy={copy}
        initial={{ alias: contact.alias ?? '', relationship: contact.relationship ?? '', note: contact.note ?? '' }}
        key={`edit:${contact.contactId}`}
        matrixUser={view.matrixUser}
        notice={notice}
        onCancel={() => go({ kind: 'card', matrixUser: view.matrixUser })}
        onGone={next => go({ kind: 'list' }, next)}
        onNotice={setNotice}
        onSaved={(matrixUser, next) => go({ kind: 'card', matrixUser }, next)}
        snapshot={snapshot}
        store={store}
        title={copy.chatInfoEditPrompt}
        track={track}
      />
    )
  }

  return (
    <ContactCard
      assistantChat={canMessageContactAssistant(snapshot, view.matrixUser) ? assistantChat : undefined}
      assistantLabel={reachCopy.visitorMessageAssistantAction}
      assistantPendingLabel={reachCopy.visitorStartingChat}
      copy={copy}
      messageFailed={messaging.failed ? rosterCopy.startFailed : null}
      messagePending={messaging.pending}
      notice={notice}
      onBack={() => go({ kind: 'list' })}
      onEdit={() => go({ kind: 'editor', mode: 'edit', matrixUser: view.matrixUser })}
      onGone={next => go({ kind: 'list' }, next)}
      onMessage={() => message(view.matrixUser)}
      onNotice={setNotice}
      row={present(contact)}
      store={store}
      track={track}
    />
  )
}

function ViewHeader({
  back,
  description,
  onBack,
  title
}: {
  back?: string
  description: string
  onBack?(): void
  title: string
}) {
  return (
    <DialogHeader>
      <div className="flex min-w-0 items-center gap-1.5">
        {onBack && (
          <button
            aria-label={back}
            className="ak-iconbtn -ml-1 shrink-0"
            data-icon-only
            data-personal-contacts-back
            onClick={onBack}
            type="button"
          >
            <ChevronLeft aria-hidden className="ak-icon" />
          </button>
        )}
        <DialogTitle className="min-w-0 truncate">{title}</DialogTitle>
      </div>
      <DialogDescription>{description}</DialogDescription>
    </DialogHeader>
  )
}

function useBackLabel() {
  const { locale } = useI18n()

  return matrixPersonInfoCopy(locale).back
}

function ContactAvatar({ className, id, name }: { className: string; id: string; name: string }) {
  const { face } = useMatrixAvatarFace(id)

  return <AtumAssistantAvatar className={className} face={face} id={id} name={name.replace(/^@/u, '')} />
}

function UnavailableBadge({ copy }: { copy: PersonalContactsCopy }) {
  return (
    <span
      className="shrink-0 rounded-full bg-(--atum-sunk) px-2 py-0.5 text-(length:--atum-t-caption) text-(--atum-ink-muted)"
      data-personal-contact-unavailable
    >
      {copy.subjectUnavailableBadge}
    </span>
  )
}

const VIRTUALIZE_CONTACTS_THRESHOLD = 40
const CONTACT_ROW_ESTIMATE_PX = 52

function VirtualizedContactsRows({
  copy,
  onOpen,
  rows,
  scrollRef
}: {
  copy: PersonalContactsCopy
  onOpen(matrixUser: string): void
  rows: readonly ContactPresentation[]
  scrollRef: RefObject<HTMLDivElement | null>
}) {
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => CONTACT_ROW_ESTIMATE_PX,
    overscan: 8,
    initialRect: { width: 400, height: 400 }
  })

  return (
    <ul
      className="relative"
      data-personal-contacts-list
      style={{ height: virtualizer.getTotalSize() }}
    >
      {virtualizer.getVirtualItems().map(virtualRow => {
        const row = rows[virtualRow.index]!

        return (
          <li
            data-index={virtualRow.index}
            key={row.contact.contactId}
            ref={virtualizer.measureElement}
            style={{
              position: 'absolute',
              top: 0,
              left: 0,
              width: '100%',
              transform: `translateY(${virtualRow.start}px)`
            }}
          >
            <ContactListRow copy={copy} onOpen={onOpen} row={row} />
          </li>
        )
      })}
    </ul>
  )
}

function ContactsList({
  copy,
  notice,
  onAdd,
  onOpen,
  onRetry,
  rows,
  state
}: {
  copy: PersonalContactsCopy
  notice: Notice | null
  onAdd(): void
  onOpen(matrixUser: string): void
  onRetry(): void
  rows: readonly ContactPresentation[]
  state: PersonalContactsState
}) {
  const [query, setQuery] = useState('')
  const scrollRef = useRef<HTMLDivElement>(null)
  const shown = useMemo(() => rows.filter(row => contactMatchesQuery(row, query)), [query, rows])
  const confirmed = state.hasAuthoritativeList || state.contacts.length > 0

  let body: ReactNode

  if (!confirmed && state.status === 'error') {
    // Never an empty book: a list that could not be read says so, with a way to ask again.
    body = (
      <ErrorState className="py-6" description={copy.loadFailedBody} title={copy.loadFailedTitle}>
        <Button
          className="justify-self-center"
          data-personal-contacts-retry
          onClick={onRetry}
          size="sm"
          type="button"
          variant="secondary"
        >
          {copy.retryAction}
        </Button>
      </ErrorState>
    )
  } else if (!confirmed) {
    body = (
      <div
        aria-live="polite"
        className="flex items-center gap-2 py-6 text-(length:--atum-t-caption) text-(--atum-ink-muted)"
        data-personal-contacts-loading
        role="status"
      >
        <Spinner className="size-4 animate-spin" />
        {copy.loading}
      </div>
    )
  } else if (rows.length === 0) {
    body = <EmptyState className="min-h-36" description={copy.emptyBody} title={copy.emptyTitle} />
  } else if (shown.length === 0) {
    body = <EmptyState className="min-h-36" description={copy.searchEmptyBody} title={copy.searchEmptyTitle} />
  } else if (shown.length > VIRTUALIZE_CONTACTS_THRESHOLD) {
    body = <VirtualizedContactsRows copy={copy} onOpen={onOpen} rows={shown} scrollRef={scrollRef} />
  } else {
    body = (
      <ul className="grid gap-0.5" data-personal-contacts-list>
        {shown.map(row => (
          <li key={row.contact.contactId}>
            <ContactListRow copy={copy} onOpen={onOpen} row={row} />
          </li>
        ))}
      </ul>
    )
  }

  return (
    <>
      <ViewHeader description={copy.privateHint} title={copy.title} />
      <div className="flex items-center gap-2">
        <span className="flex-1 text-(length:--atum-t-caption) text-(--atum-ink-muted)" data-personal-contacts-count>
          {confirmed ? formatContactsCount(copy, rows.length) : null}
        </span>
        <Button data-personal-contacts-add onClick={onAdd} size="sm" type="button" variant="secondary">
          <UserPlus aria-hidden />
          {copy.addAction}
        </Button>
      </div>
      {confirmed && state.stale && (
        <div className="grid gap-1.5" data-personal-contacts-stale>
          <NoticeBand role="status" tone="notice">
            {copy.staleBanner}
          </NoticeBand>
          <Button
            className="justify-self-start"
            disabled={state.refreshing}
            onClick={onRetry}
            size="sm"
            type="button"
            variant="secondary"
          >
            {copy.refreshAction}
          </Button>
        </div>
      )}
      {notice && (
        <NoticeBand data-personal-contacts-notice role="status" tone={notice.tone}>
          {notice.text}
        </NoticeBand>
      )}
      {confirmed && rows.length > 0 && (
        <Input
          aria-label={copy.searchPlaceholder}
          className="atum-input h-9"
          data-personal-contacts-search
          onChange={event => setQuery(event.target.value)}
          placeholder={copy.searchPlaceholder}
          type="search"
          value={query}
        />
      )}
      <div className="max-h-[50vh] min-h-0 overflow-y-auto" ref={scrollRef}>{body}</div>
    </>
  )
}

function ContactListRow({
  copy,
  onOpen,
  row
}: {
  copy: PersonalContactsCopy
  onOpen(matrixUser: string): void
  row: ContactPresentation
}) {
  const id = row.contact.subject.matrixUser
  const caption = [row.contact.relationship, row.handle !== row.name ? row.handle : undefined].filter(Boolean).join(' · ')

  return (
    <button
      className="atum-row flex min-h-11 w-full items-center gap-2.5 rounded-(--atum-r-row) px-2 py-1 text-left"
      data-personal-contact-row={id}
      onClick={() => onOpen(id)}
      type="button"
    >
      <ContactAvatar className="size-(--atum-avatar-md) shrink-0 rounded-(--atum-r-avatar) text-[0.8125rem]" id={id} name={row.name} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-(length:--atum-t-control) text-(--atum-ink)">{row.name}</span>
        {caption && (
          <span className="block truncate text-(length:--atum-t-caption) leading-(--atum-lh-caption) text-(--atum-ink-muted)">
            {caption}
          </span>
        )}
      </span>
      {row.contact.subject.state === 'unavailable' && <UnavailableBadge copy={copy} />}
    </button>
  )
}

function FindPerson({
  byMatrixUser,
  copy,
  onBack,
  onOpenCard,
  onPick,
  snapshot
}: {
  byMatrixUser: Readonly<Record<string, PersonalContact>>
  copy: PersonalContactsCopy
  onBack(): void
  onOpenCard(matrixUser: string): void
  onPick(matrixUser: string, name?: string): void
  snapshot: MatrixSnapshot
}) {
  const rosterCopy = useRosterCreateCopy()
  const back = useBackLabel()
  const [query, setQuery] = useState('')
  const handles = useMatrixHandles(snapshot.identity?.userId)
  const isSaved = (userId: string) => Object.hasOwn(byMatrixUser, userId)

  // Found people are saved, or opened when already saved; one's own assistants are never contacts.
  const offer = (person: FoundPerson): PersonOffer =>
    person.ownAgent
      ? { note: rosterCopy.yourAssistant }
      : isSaved(person.userId)
        ? { label: copy.openCardAction, tone: 'done', onSelect: () => onOpenCard(person.userId) }
        : { label: copy.saveAction, tone: 'primary', onSelect: () => onPick(person.userId, person.name) }

  const known = knownPeople(snapshot).filter(person => matchesName(person.name, query, handles[person.userId]))

  return (
    <>
      <ViewHeader back={back} description={copy.findPersonHint} onBack={onBack} title={copy.findPersonTitle} />
      <PersonSearch
        autoFocus
        label={copy.findPersonPlaceholder}
        offer={offer}
        onQueryChange={setQuery}
        placeholder={copy.findPersonPlaceholder}
        query={query}
        snapshot={snapshot}
      >
        {known.length > 0 && (
          <div className="grid max-h-64 gap-1 overflow-y-auto" data-personal-contacts-known>
            {known.map(person => {
              const saved = isSaved(person.userId)

              return (
                <PersonRow
                  action={
                    saved ? (
                      <PersonAction onClick={() => onOpenCard(person.userId)} tone="done">
                        {copy.openCardAction}
                      </PersonAction>
                    ) : (
                      <PersonAction onClick={() => onPick(person.userId, person.name)} tone="primary">
                        {copy.saveAction}
                      </PersonAction>
                    )
                  }
                  caption={saved ? copy.alreadySavedNotice : personHandleText(handles[person.userId])}
                  id={person.userId}
                  key={person.userId}
                  name={person.name}
                />
              )
            })}
          </div>
        )}
      </PersonSearch>
    </>
  )
}

function ContactCard({
  assistantChat,
  assistantLabel,
  assistantPendingLabel,
  copy,
  messageFailed,
  messagePending,
  notice,
  onBack,
  onEdit,
  onGone,
  onMessage,
  onNotice,
  row,
  store,
  track
}: {
  /** "Message their assistant", when this person can be offered it; absent hides the action. */
  assistantChat?: UseContactAssistantChat
  assistantLabel: string
  assistantPendingLabel: string
  copy: PersonalContactsCopy
  messageFailed: string | null
  messagePending: boolean
  notice: Notice | null
  onBack(): void
  onEdit(): void
  onGone(notice: Notice | null): void
  onMessage(): void
  onNotice(notice: Notice | null): void
  row: ContactPresentation
  store: PersonalContactsStore
  track: TrackStoreCall
}) {
  const back = useBackLabel()
  const [confirming, setConfirming] = useState(false)
  const removingRef = useRef(false)
  const { contact } = row
  const id = contact.subject.matrixUser
  const unavailable = contact.subject.state === 'unavailable'
  const assistant = unavailable ? undefined : assistantChat

  const messageButton = !unavailable && (
    <Button data-personal-contact-message disabled={messagePending} onClick={onMessage} size="sm" type="button">
      <MessageCircle aria-hidden />
      {copy.messageAction}
    </Button>
  )

  const remove = async () => {
    if (removingRef.current) {
      return
    }

    removingRef.current = true

    try {
      const result = await store.remove(contact.contactId, contact.revision)

      if (result.outcome === 'ok') {
        onGone(null)

        return
      }

      if (result.outcome === 'not_found' || (result.outcome === 'conflict' && result.current === null)) {
        onGone({ text: copy.errorConflictRemoved, tone: 'notice' })

        return
      }

      if (result.outcome === 'conflict') {
        onNotice({ text: copy.errorConflictUpdated, tone: 'notice' })

        return
      }

      // Kept open with the reason; the contact stays as it was.
      throw new Error(contactOutcomeMessage(copy, result))
    } finally {
      removingRef.current = false
    }
  }

  return (
    <>
      <ViewHeader back={back} description={copy.privateHint} onBack={onBack} title={row.name} />
      <div className="flex flex-col items-center gap-1 px-2 pb-1 text-center" data-personal-contact-card={id}>
        <ContactAvatar className="mb-1 size-16 rounded-full text-2xl" id={id} name={row.name} />
        {row.handle && row.handle !== row.name && (
          <p className="max-w-full truncate [font:var(--ak-t-callout)] text-(--ak-ink-3)" data-personal-contact-handle>
            {row.handle}
          </p>
        )}
        {unavailable && (
          <>
            <UnavailableBadge copy={copy} />
            <p className="[font:var(--ak-t-callout)] text-(--ak-ink-3)">{copy.subjectUnavailableDetail}</p>
          </>
        )}
      </div>
      {(contact.relationship || contact.note) && (
        <dl className="ak-group ak-group--plain" data-personal-contact-facts>
          {contact.relationship && (
            <div className="ak-row flex-col items-start gap-0.5">
              <dt className="text-(length:--atum-t-caption) text-(--atum-ink-muted)">{copy.relationshipLabel}</dt>
              <dd className="text-(--atum-ink)" data-personal-contact-relationship>
                {contact.relationship}
              </dd>
            </div>
          )}
          {contact.note && (
            <div className="ak-row flex-col items-start gap-0.5">
              <dt className="text-(length:--atum-t-caption) text-(--atum-ink-muted)">{copy.noteLabel}</dt>
              <dd className="break-words whitespace-pre-wrap text-(--atum-ink)" data-personal-contact-note>
                {contact.note}
              </dd>
            </div>
          )}
        </dl>
      )}
      {notice && (
        <NoticeBand data-personal-contacts-notice role="status" tone={notice.tone}>
          {notice.text}
        </NoticeBand>
      )}
      {messageFailed && (
        <NoticeBand role="alert" tone="failure">
          {messageFailed}
        </NoticeBand>
      )}
      {assistant?.notice && (
        <NoticeBand
          data-personal-contact-assistant-notice
          role={assistant.notice.tone === 'failure' ? 'alert' : 'status'}
          tone={assistant.notice.tone}
        >
          {assistant.notice.text}
        </NoticeBand>
      )}
      {/* Both ways to reach the person get their own row, so a long assistant label never squeezes Edit and Remove. */}
      {assistant && (
        <div className="flex flex-wrap items-center gap-2" data-personal-contact-conversation-actions>
          {messageButton}
          {/* aria-disabled, not disabled, while it runs: keyboard focus stays on the button, and the hook ignores a second press. */}
          <Button
            aria-busy={assistant.pending || undefined}
            aria-disabled={assistant.pending || undefined}
            className="aria-disabled:cursor-default aria-disabled:opacity-50"
            data-personal-contact-message-assistant
            onClick={() => assistant.start(id)}
            size="sm"
            type="button"
            variant="secondary"
          >
            {assistant.pending ? (
              <Spinner aria-hidden className="animate-spin motion-reduce:animate-none" />
            ) : (
              <Sparkles aria-hidden />
            )}
            {assistant.pending ? assistantPendingLabel : assistantLabel}
          </Button>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {!assistant && messageButton}
        <Button data-personal-contact-edit onClick={onEdit} size="sm" type="button" variant="secondary">
          <Pencil aria-hidden />
          {copy.editAction}
        </Button>
        <span className="flex-1" />
        <Button
          className="text-(--ak-danger)"
          data-personal-contact-remove
          onClick={() => {
            onNotice(null)
            setConfirming(true)
          }}
          size="sm"
          type="button"
          variant="ghost"
        >
          <Trash2 aria-hidden />
          {copy.removeAction}
        </Button>
      </div>
      <ConfirmDialog
        cancelLabel={copy.cancelAction}
        confirmLabel={copy.removeAction}
        description={copy.removeConfirmBody}
        destructive
        dismissOnConfirm
        onClose={() => setConfirming(false)}
        onConfirm={() => track(remove)}
        open={confirming}
        title={copy.removeConfirmTitle}
      />
    </>
  )
}

interface FieldValues {
  alias: string
  relationship: string
  note: string
}

type FieldErrors = Partial<Record<PersonalContactTextFieldKind, string>>

const FIELDS: readonly PersonalContactTextFieldKind[] = ['alias', 'relationship', 'note']

function ContactEditor({
  contact,
  copy,
  initial,
  matrixUser,
  notice,
  onCancel,
  onGone,
  onNotice,
  onSaved,
  snapshot,
  store,
  title,
  track
}: {
  /** The saved contact being edited; absent when saving someone new. */
  contact?: PersonalContact
  copy: PersonalContactsCopy
  initial: FieldValues
  matrixUser: string
  notice: Notice | null
  onCancel(): void
  onGone(notice: Notice | null): void
  onNotice(notice: Notice | null): void
  onSaved(matrixUser: string, notice: Notice | null): void
  snapshot: MatrixSnapshot
  store: PersonalContactsStore
  title: string
  track: TrackStoreCall
}) {
  const [values, setValues] = useState<FieldValues>(initial)
  const reachCopy = useContactsDiscoveryReachCopy()
  const assistantId = contact ? undefined : reachAgentPrincipal(primaryAgent(snapshot))
  const { view: reach } = useAssistantReach(snapshot, assistantId)
  const { view: blocks, entry: blockEntry } = useAssistantReachBlockEntry(snapshot, assistantId, matrixUser)
  const blocked = Boolean(blockEntry)
  const reachLoading =
    reach.status === 'loading' || (reach.status === 'ready' && reach.policy.contactsReach && blocks.status === 'loading')
  const reachBlocksError = reach.status === 'ready' && reach.policy.contactsReach && blocks.status === 'error'
  const showReachDisclosure =
    reach.status === 'ready' &&
    reach.policy.contactsReach &&
    blocks.status === 'ready' &&
    !blocked
  const [errors, setErrors] = useState<FieldErrors>({})
  const [busy, setBusy] = useState(false)
  const [bookConflict, setBookConflict] = useState(false)
  const [refreshingBook, setRefreshingBook] = useState(false)
  // The revision this form was filled from: a conflict refills it from the newer version.
  const [base, setBase] = useState<PersonalContact | undefined>(contact)
  const live = useRef(true)
  const ids = { alias: useId(), relationship: useId(), note: useId() }

  useEffect(() => {
    live.current = true

    return () => {
      live.current = false
    }
  }, [])

  const set = (kind: PersonalContactTextFieldKind, value: string) => {
    setValues(current => ({ ...current, [kind]: value }))
    setErrors(current => ({ ...current, [kind]: undefined }))
  }

  const fail = (result: ContactFailureOutcome) => onNotice({ text: contactOutcomeMessage(copy, result), tone: 'failure' })

  const refreshBook = async () => {
    if (busy || refreshingBook) {
      return
    }

    setRefreshingBook(true)
    const before = store.getState()
    const listResult = await store.load()
    const after = store.getState()

    if (live.current) {
      setRefreshingBook(false)
    }

    if (listResult.outcome === 'ok') {
      const appliedAuthoritativeList =
        after.generation === before.generation &&
        after.hasAuthoritativeList &&
        !after.stale &&
        after.lastError === null &&
        after.contacts !== before.contacts

      if (!appliedAuthoritativeList) {
        onNotice({ text: copy.staleBanner, tone: 'notice' })

        return
      }

      const existing = store.findByMatrixUser(matrixUser)

      if (existing) {
        if (live.current) {
          setBookConflict(false)
        }

        onSaved(existing.subject.matrixUser, { text: copy.errorConflictUpdated, tone: 'notice' })

        return
      }

      if (live.current) {
        setBookConflict(false)
      }

      onNotice(null)

      return
    }

    if (listResult.outcome !== 'not_found') {
      fail(listResult)
    }
  }

  const submit = async () => {
    if (busy || refreshingBook || bookConflict || reachLoading) {
      return
    }

    const checked: Partial<Record<PersonalContactTextFieldKind, string | null>> = {}
    const nextErrors: FieldErrors = {}

    for (const kind of FIELDS) {
      const result = checkContactField(values[kind], kind)

      if ('error' in result) {
        nextErrors[kind] = contactFieldError(copy, kind, result.error)
      } else {
        checked[kind] = result.value
      }
    }

    setErrors(nextErrors)

    if (Object.values(nextErrors).some(Boolean)) {
      onNotice(null)

      return
    }

    if (base) {
      const changes = Object.fromEntries(
        FIELDS.filter(kind => checked[kind] !== (base[kind] ?? null)).map(kind => [kind, checked[kind] ?? null])
      ) as Partial<Record<PersonalContactTextFieldKind, string | null>>

      if (Object.keys(changes).length === 0) {
        onNotice({ text: copy.errorNoChanges, tone: 'notice' })

        return
      }

      setBusy(true)
      onNotice(null)
      const result = await store.update(base.contactId, { expectedRevision: base.revision, ...changes })

      // Where to go next is the dialog's, so it is decided even if this form already left the screen.
      if (live.current) {
        setBusy(false)
      }

      if (result.outcome === 'ok') {
        onSaved(result.contact.subject.matrixUser, null)
      } else if (result.outcome === 'not_found' || (result.outcome === 'conflict' && result.current === null)) {
        onGone({ text: copy.errorConflictRemoved, tone: 'notice' })
      } else if (result.outcome === 'conflict' && result.current) {
        // Someone changed it elsewhere: show their version to edit from, and say so.
        const current = result.current

        if (live.current) {
          setBase(current)
          setValues({ alias: current.alias ?? '', relationship: current.relationship ?? '', note: current.note ?? '' })
        }

        onNotice({ text: copy.errorConflictUpdated, tone: 'notice' })
      } else {
        fail(result)
      }

      return
    }

    setBusy(true)
    onNotice(null)

    const result = await store.save({
      subject: { matrixUser },
      ...(checked.alias ? { alias: checked.alias } : {}),
      ...(checked.relationship ? { relationship: checked.relationship } : {}),
      ...(checked.note ? { note: checked.note } : {})
    })

    if (live.current) {
      setBusy(false)
    }

    if (result.outcome === 'ok') {
      onSaved(result.contact.subject.matrixUser, null)
    } else if (result.outcome === 'conflict' && result.current) {
      // Already saved (perhaps from another device): open what is there.
      onSaved(result.current.subject.matrixUser, { text: copy.errorConflictUpdated, tone: 'notice' })
    } else if (result.outcome === 'conflict' && result.scope === 'book') {
      // Book moved on another device: the server did not establish a removal. Keep the draft and
      // let the user refresh the book to review before starting a fresh save.
      if (live.current) {
        setBookConflict(true)
      }

      onNotice({ text: contactOutcomeMessage(copy, result), tone: 'notice' })
    } else {
      fail(result)
    }
  }

  const field = (kind: PersonalContactTextFieldKind, label: string, control: ReactNode, helper?: string) => (
    <div className="grid gap-1" data-personal-contact-field={kind}>
      <div className="flex items-center gap-2">
        <label className="flex-1 text-(length:--atum-t-caption) font-medium text-(--atum-ink)" htmlFor={ids[kind]}>
          {label}
        </label>
        {values[kind] && (
          <button
            className="text-(length:--atum-t-caption) text-(--atum-ink-muted) hover:text-(--atum-ink)"
            data-personal-contact-clear={kind}
            disabled={busy}
            onClick={() => set(kind, '')}
            type="button"
          >
            {copy.clearFieldAction}
          </button>
        )}
      </div>
      {control}
      {errors[kind] ? (
        <p
          className="text-(length:--atum-t-caption) text-(--ak-danger)"
          data-personal-contact-error={kind}
          id={`${ids[kind]}-error`}
          role="alert"
        >
          {errors[kind]}
        </p>
      ) : (
        helper && (
          <p className="text-(length:--atum-t-caption) text-(--atum-ink-muted)" id={`${ids[kind]}-helper`}>
            {helper}
          </p>
        )
      )}
    </div>
  )

  const described = (kind: PersonalContactTextFieldKind, helper?: boolean) =>
    errors[kind] ? `${ids[kind]}-error` : helper ? `${ids[kind]}-helper` : undefined

  return (
    <form
      className="contents"
      data-personal-contact-editor={contact ? 'edit' : 'save'}
      noValidate
      onSubmit={event => {
        event.preventDefault()
        void track(submit)
      }}
    >
      <ViewHeader description={copy.privateHint} title={title} />
      {showReachDisclosure && (
        <NoticeBand data-contact-save-reach role="status" tone="notice">
          <span>{formatReachCopy(reachCopy.saveScreenReachDisclosure, initial.alias || matrixUser)}</span>
        </NoticeBand>
      )}
      {(reach.status === 'error' || reachBlocksError) && (
        <NoticeBand role="alert" tone="failure">
          <span>{reachCopy.reachReadErrorBanner}</span>
        </NoticeBand>
      )}
      {field(
        'alias',
        copy.aliasLabel,
        <Input
          aria-describedby={described('alias')}
          aria-invalid={Boolean(errors.alias) || undefined}
          autoFocus
          className="atum-input h-9"
          disabled={busy}
          id={ids.alias}
          maxLength={480}
          onChange={event => set('alias', event.target.value)}
          placeholder={copy.aliasPlaceholder}
          value={values.alias}
        />
      )}
      {field(
        'relationship',
        copy.relationshipLabel,
        <>
          <Input
            aria-describedby={described('relationship', true)}
            aria-invalid={Boolean(errors.relationship) || undefined}
            className="atum-input h-9"
            disabled={busy}
            id={ids.relationship}
            maxLength={256}
            onChange={event => set('relationship', event.target.value)}
            placeholder={copy.relationshipPlaceholder}
            value={values.relationship}
          />
          <div className="flex flex-wrap gap-1.5" data-personal-contact-presets>
            {PERSONAL_CONTACT_RELATIONSHIP_PRESETS.map(preset => {
              const word = copy.relationshipPreset[preset]
              const chosen = values.relationship.trim() === word

              return (
                <button
                  aria-pressed={chosen}
                  className={cn(
                    'h-7 rounded-full px-3 text-(length:--atum-t-caption) transition-colors disabled:opacity-45',
                    chosen
                      ? 'bg-(--atum-ink) text-(--atum-on-accent)'
                      : 'bg-(--atum-sunk) text-(--atum-ink) hover:bg-(--atum-hover)'
                  )}
                  data-personal-contact-preset={preset}
                  disabled={busy}
                  key={preset}
                  onClick={() => set('relationship', word)}
                  type="button"
                >
                  {word}
                </button>
              )
            })}
          </div>
        </>,
        copy.relationshipHelper
      )}
      {field(
        'note',
        copy.noteLabel,
        <Textarea
          aria-describedby={described('note')}
          aria-invalid={Boolean(errors.note) || undefined}
          className="atum-input min-h-24 resize-y"
          disabled={busy}
          id={ids.note}
          maxLength={4000}
          onChange={event => set('note', event.target.value)}
          placeholder={copy.notePlaceholder}
          rows={4}
          spellCheck
          value={values.note}
        />
      )}
      {notice && (
        <div className="grid gap-1.5" data-personal-contact-book-conflict={bookConflict ? '' : undefined}>
          <NoticeBand data-personal-contacts-notice role={notice.tone === 'failure' ? 'alert' : 'status'} tone={notice.tone}>
            {notice.text}
          </NoticeBand>
          {bookConflict && (
            <Button
              className="justify-self-start"
              data-personal-contact-refresh-book
              disabled={busy || refreshingBook}
              onClick={() => void track(refreshBook)}
              size="sm"
              type="button"
              variant="secondary"
            >
              {refreshingBook && <Spinner className="size-3.5 animate-spin" />}
              {copy.refreshAction}
            </Button>
          )}
        </div>
      )}
      <div className="flex justify-end gap-2">
        <Button data-personal-contact-cancel disabled={busy || refreshingBook} onClick={onCancel} type="button" variant="ghost">
          {copy.cancelAction}
        </Button>
        <Button data-personal-contact-submit disabled={busy || refreshingBook || bookConflict || reachLoading} type="submit">
          {busy && <Spinner className="size-3.5 animate-spin" />}
          {copy.doneAction}
        </Button>
      </div>
    </form>
  )
}
