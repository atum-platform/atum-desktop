import { useStore } from '@nanostores/react'
import { atom } from 'nanostores'
import { lazy, Suspense, useEffect, useState } from 'react'

import { Button } from '@/components/ui/button'
import { NoticeBand } from '@/components/ui/error-state'

import type { MatrixRoom, MatrixSnapshot } from '../../shared/matrix'
import type { PersonalContact } from '../../shared/matrix-contacts'

import { formatInviteNoticeCopy, useContactsInviteNoticeCopy } from './contacts-invite-notice-copy'
import { usePersonalContacts } from './contacts/use-personal-contacts'
import { directPartner } from './people'

const LazyPersonalContactsDialog = lazy(() =>
  import('./contacts/contacts-dialog').then(m => ({ default: m.PersonalContactsDialog }))
)

/**
 * D0 (plan §4.6, Track 1A): what accepting a personal invitation did, said in the chat it opened.
 *
 * Desktop accepts a ready invitation by itself (`contact-invites.ts`), so this is its accept surface. It
 * says only what the account's own Personal Contacts book shows after the accept, which keeps it honest
 * whether or not the server's auto-connect switch is on:
 *
 * - `added`   the inviter is now a contact the invitation added: the post-accept line, the disclosure that
 *             both people were added to each other's Personal Contacts (never a company or Team Space) and
 *             can remove or block anytime, and that invitation contacts can't reach the assistant until Keep;
 * - `already` the inviter was saved before;
 * - `full`    the book is at its 500-contact limit;
 * - `skipped` the inviter was not added (switch off, a refused direction, a replay).
 *
 * Without the v2 `origin` field the book cannot say who added a row, so a contact created at or after the
 * accept started (with a little clock slack) counts as added by it.
 */
export interface ContactInviteAccepted {
  serial: number
  userId: string
  deviceId: string
  inviter: string
  /** When the accept request left this window (ms since epoch). */
  startedAt: number
  /** A fresh list must have landed before the notice can report an outcome. */
  outcome?: ContactInviteAcceptedOutcome
}

export const $matrixContactInviteAccepted = atom<readonly ContactInviteAccepted[]>([])

let acceptSerial = 0

export function recordContactInviteAccepted(value: Omit<ContactInviteAccepted, 'serial'>): void {
  const others = $matrixContactInviteAccepted.get().filter(item =>
    item.userId === value.userId && item.deviceId === value.deviceId && item.inviter !== value.inviter
  )

  $matrixContactInviteAccepted.set([...others, { ...value, serial: ++acceptSerial }])
}

/** Clock slack between this Mac and the server when a v1 book cannot say who created a contact. */
const CREATED_SLACK_MS = 120_000

export type ContactInviteAcceptedOutcome = 'added' | 'already' | 'full' | 'skipped'

/** Parity-tested against `PERSONAL_CONTACTS_MAX_COUNT` in `micro-copy-parity.test.ts` so eager boot skips `shared/matrix-contacts` Zod schemas. */
export const PERSONAL_CONTACTS_MAX_LIMIT = 500

export function contactInviteAcceptedOutcome(
  contact: PersonalContact | undefined,
  count: number,
  startedAt: number
): ContactInviteAcceptedOutcome {
  if (contact) {
    if (contact.origin === 'invite') {
      return 'added'
    }

    if (contact.origin === 'manual') {
      return 'already'
    }

    const created = Date.parse(contact.createdAt)

    return Number.isFinite(created) && created >= startedAt - CREATED_SLACK_MS ? 'added' : 'already'
  }

  return count >= PERSONAL_CONTACTS_MAX_LIMIT ? 'full' : 'skipped'
}

export function ContactInviteAcceptedNotice({
  onOpenRoom,
  room,
  snapshot
}: {
  onOpenRoom(roomId: string): void
  room: MatrixRoom
  snapshot: MatrixSnapshot
}) {
  const notices = useStore($matrixContactInviteAccepted)
  const contacts = usePersonalContacts()
  const copy = useContactsInviteNoticeCopy()
  const [viewing, setViewing] = useState<number | null>(null)
  const identity = snapshot.state === 'signed_out' ? undefined : snapshot.identity
  const partner = identity?.userId ? directPartner(room, identity.userId) : undefined

  const accepted = notices.find(item =>
    item.userId === identity?.userId && item.deviceId === identity.deviceId && item.inviter === partner
  )

  const available = Boolean(contacts?.available)
  const store = contacts?.store

  // The book is read again once per acceptance (`load` marks itself refreshing at once), so a server-side
  // add shows without waiting for a window focus. A read already in flight may predate the accept, so the
  // fresh one waits for it rather than sharing its answer.
  useEffect(() => {
    if (!available || !store || !accepted || accepted.outcome) {
      return
    }

    let live = true

    const refresh = async () => {
      const generation = store.getState().generation

      if (store.getState().refreshing) {
        await store.load()
      }

      const before = store.getState()

      if (!live || before.generation !== generation || before.owner !== accepted.userId || before.deviceId !== accepted.deviceId) {
        return
      }

      const result = await store.load()
      const after = store.getState()

      if (!live || result.outcome !== 'ok' || after.generation !== generation || after.stale ||
          after.contacts === before.contacts || after.bookRevision !== result.bookRevision) {
        return
      }

      const outcome = contactInviteAcceptedOutcome(store.findByMatrixUser(accepted.inviter), after.contacts.length, accepted.startedAt)
      const current = $matrixContactInviteAccepted.get()

      if (current.some(item => item.serial === accepted.serial)) {
        $matrixContactInviteAccepted.set(current.map(item => item.serial === accepted.serial ? { ...item, outcome } : item))
      }
    }

    void refresh()

    return () => {
      live = false
    }
  }, [accepted, available, store])

  if (!accepted?.outcome || !contacts || !available) {
    return null
  }

  const contact = Object.hasOwn(contacts.state.byMatrixUser, accepted.inviter)
    ? contacts.state.byMatrixUser[accepted.inviter]
    : undefined

  const outcome = accepted.outcome
  const member = snapshot.members?.find(value => value.userId === accepted.inviter)?.name?.trim()
  const name = contact?.alias ?? (member || room.name.trim() || accepted.inviter)

  const dismiss = () => {
    $matrixContactInviteAccepted.set($matrixContactInviteAccepted.get().filter(item => item.serial !== accepted.serial))
  }

  const text =
    outcome === 'added'
      ? formatInviteNoticeCopy(copy.inviteAcceptPostBanner, name)
      : outcome === 'already'
        ? copy.keepAlreadyKeptNotice
        : outcome === 'full'
          ? copy.inviteAcceptBookFullNotice
          : formatInviteNoticeCopy(copy.inviteAcceptAutoConnectSkippedNotice, name)

  return (
    <>
      <NoticeBand
        className="mx-auto mb-2 w-[min(42rem,calc(100%-2rem))]"
        data-contact-invite-accepted={outcome}
        role="status"
        tone="notice"
      >
        <span className="min-w-0 flex-1">
          <span className="block" data-contact-invite-accepted-text>
            {text}
          </span>
          {outcome === 'added' && (
            <>
              <span className="mt-1 block text-(--atum-ink-muted)" data-contact-invite-accepted-disclosure>
                {formatInviteNoticeCopy(copy.inviteAcceptDisclosureBody, name)}
              </span>
              <span className="mt-1 block text-(--atum-ink-muted)" data-contact-invite-accepted-reach-note>
                {copy.inviteAcceptDisclosureReachNote}
              </span>
            </>
          )}
        </span>
        {contact && (outcome === 'added' || outcome === 'already') && (
          <Button
            className="ms-2"
            data-contact-invite-accepted-view
            onClick={() => setViewing(accepted.serial)}
            size="sm"
            type="button"
            variant="secondary"
          >
            {copy.inviteAcceptPostOpenContactAction}
          </Button>
        )}
        <Button className="ms-2" data-contact-invite-accepted-dismiss onClick={dismiss} size="sm" type="button" variant="ghost">
          {copy.suggestionsDismissAction}
        </Button>
      </NoticeBand>
      {viewing === accepted.serial && (
        <Suspense fallback={null}>
          <LazyPersonalContactsDialog
            onOpenChange={open => !open && setViewing(null)}
            onOpenRoom={roomId => {
              setViewing(null)
              onOpenRoom(roomId)
            }}
            open
            snapshot={snapshot}
            start={{ view: 'card', matrixUser: accepted.inviter }}
            state={contacts.state}
            store={contacts.store}
          />
        </Suspense>
      )}
    </>
  )
}
