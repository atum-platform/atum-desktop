import { useStore } from '@nanostores/react'
import { atom } from 'nanostores'
import { useEffect, useState } from 'react'

import { Button } from '@/components/ui/button'
import { NoticeBand } from '@/components/ui/error-state'

import type { MatrixRoom, MatrixSnapshot } from '../../shared/matrix'
import { PERSONAL_CONTACTS_MAX_COUNT, type PersonalContact } from '../../shared/matrix-contacts'

import { formatReachCopy, useContactsDiscoveryReachCopy } from './contacts-discovery-reach-copy'
import { PersonalContactsDialog } from './contacts/contacts-dialog'
import { usePersonalContacts } from './contacts/use-personal-contacts'
import { directPartner } from './people'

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
  /** The book was asked again after this acceptance; until then nothing is said. */
  loaded?: true
}

export const $matrixContactInviteAccepted = atom<ContactInviteAccepted | null>(null)

let acceptSerial = 0

export function recordContactInviteAccepted(value: Omit<ContactInviteAccepted, 'serial'>): void {
  $matrixContactInviteAccepted.set({ ...value, serial: ++acceptSerial })
}

/** Clock slack between this Mac and the server when a v1 book cannot say who created a contact. */
const CREATED_SLACK_MS = 120_000

export type ContactInviteAcceptedOutcome = 'added' | 'already' | 'full' | 'skipped'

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

  return count >= PERSONAL_CONTACTS_MAX_COUNT ? 'full' : 'skipped'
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
  const accepted = useStore($matrixContactInviteAccepted)
  const contacts = usePersonalContacts()
  const copy = useContactsDiscoveryReachCopy()
  const [viewing, setViewing] = useState(false)
  const identity = snapshot.identity
  const mine = Boolean(accepted && identity && accepted.userId === identity.userId && accepted.deviceId === identity.deviceId)
  const partner = identity?.userId ? directPartner(room, identity.userId) : undefined
  const here = mine && accepted !== null && partner === accepted.inviter
  const available = Boolean(contacts?.available)
  const store = contacts?.store
  const refreshing = Boolean(contacts?.state.refreshing)

  // The book is read again once per acceptance (`load` marks itself refreshing at once), so a server-side
  // add shows without waiting for a window focus. A read already in flight may predate the accept, so the
  // fresh one waits for it rather than sharing its answer.
  useEffect(() => {
    if (here && available && store && accepted && !accepted.loaded && !refreshing) {
      void store.load()

      if ($matrixContactInviteAccepted.get()?.serial === accepted.serial) {
        $matrixContactInviteAccepted.set({ ...accepted, loaded: true })
      }
    }
  }, [accepted, available, here, refreshing, store])

  if (!here || !accepted?.loaded || !contacts || !available || contacts.state.refreshing) {
    return null
  }

  const contact = Object.hasOwn(contacts.state.byMatrixUser, accepted.inviter)
    ? contacts.state.byMatrixUser[accepted.inviter]
    : undefined

  const outcome = contactInviteAcceptedOutcome(contact, contacts.state.contacts.length, accepted.startedAt)
  const member = snapshot.members?.find(value => value.userId === accepted.inviter)?.name?.trim()
  const name = contact?.alias ?? (member || room.name.trim() || accepted.inviter)

  const dismiss = () => {
    if ($matrixContactInviteAccepted.get()?.serial === accepted.serial) {
      $matrixContactInviteAccepted.set(null)
    }
  }

  const text =
    outcome === 'added'
      ? formatReachCopy(copy.inviteAcceptPostBanner, name)
      : outcome === 'already'
        ? copy.keepAlreadyKeptNotice
        : outcome === 'full'
          ? copy.inviteAcceptBookFullNotice
          : formatReachCopy(copy.inviteAcceptAutoConnectSkippedNotice, name)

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
                {formatReachCopy(copy.inviteAcceptDisclosureBody, name)}
              </span>
              <span className="mt-1 block text-(--atum-ink-muted)" data-contact-invite-accepted-reach-note>
                {copy.inviteAcceptDisclosureReachNote}
              </span>
            </>
          )}
        </span>
        {(outcome === 'added' || outcome === 'already') && (
          <Button
            className="ms-2"
            data-contact-invite-accepted-view
            onClick={() => setViewing(true)}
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
      {viewing && (
        <PersonalContactsDialog
          onOpenChange={open => !open && setViewing(false)}
          onOpenRoom={roomId => {
            setViewing(false)
            onOpenRoom(roomId)
          }}
          open
          snapshot={snapshot}
          start={{ view: 'card', matrixUser: accepted.inviter }}
          state={contacts.state}
          store={contacts.store}
        />
      )}
    </>
  )
}
