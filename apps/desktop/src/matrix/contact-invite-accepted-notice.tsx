import { useStore } from '@nanostores/react'
import { lazy, Suspense, useEffect, useState } from 'react'

import { Button } from '@/components/ui/button'
import { NoticeBand } from '@/components/ui/error-state'

import type { MatrixRoom, MatrixSnapshot } from '../../shared/matrix'

import {
  $matrixContactInviteAccepted,
  type ContactInviteAccepted,
  contactInviteAcceptedOutcome,
  type ContactInviteAcceptedOutcome,
  PERSONAL_CONTACTS_MAX_LIMIT,
  recordContactInviteAccepted
} from './contact-invite-accepted-state'
import { formatInviteNoticeCopy, useContactsInviteNoticeCopy } from './contacts-invite-notice-copy'
import { usePersonalContacts } from './contacts/use-personal-contacts'
import { directPartner } from './people'

export {
  $matrixContactInviteAccepted,
  type ContactInviteAccepted,
  contactInviteAcceptedOutcome,
  type ContactInviteAcceptedOutcome,
  PERSONAL_CONTACTS_MAX_LIMIT,
  recordContactInviteAccepted
}

const LazyPersonalContactsDialog = lazy(() =>
  import('./contacts/contacts-dialog').then(m => ({ default: m.PersonalContactsDialog }))
)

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
