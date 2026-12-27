import { lazy, Suspense, useEffect, useState } from 'react'

import { Tip } from '@/components/ui/tooltip'
import { NotebookTabs, Pencil, UserPlus } from '@/lib/icons'

import type { MatrixSnapshot } from '../../../shared/matrix'
import { useContactsDiscoveryReachCopy } from '../contacts-discovery-reach-copy'
import { notPeople } from '../people'

import { PersonAssistantAccessSection } from './assistant-access-section'
import type { PersonalContactsDialogStart } from './contacts-dialog'
import { usePersonalContactsCopy } from './copy'
import { usePersonalContacts } from './use-personal-contacts'

const LazyPersonalContactsDialog = lazy(() =>
  import('./contacts-dialog').then(module => ({ default: module.PersonalContactsDialog }))
)

/**
 * The Contacts entry points. Both are Personal-only and fail-closed: they render nothing outside a
 * `PersonalContactsProvider`, before this account's book has answered, or while the platform flag
 * is OFF (`404` → `disabled`). An open dialog closes the moment Contacts stops being available
 * (sign-out, an account switch, the flag turned off).
 */

interface DialogHostProps {
  /** Personal Chats surface is currently active (false on Work, Team Space, Drive, Store, or a Store app). */
  active?: boolean
  snapshot: MatrixSnapshot
  onOpenRoom(roomId: string): void
  onConversationCreated?(): void
}

function useContactsDialog(active = true) {
  const contacts = usePersonalContacts()
  const available = active && Boolean(contacts?.available)
  const [start, setStart] = useState<PersonalContactsDialogStart | null>(null)

  useEffect(() => {
    if (!available) {
      setStart(null)
    }
  }, [available])

  return { contacts: available ? contacts : null, start, setStart }
}

/** The Chats roster's Contacts button, beside Search and New (owner parity decision §6). */
export function PersonalContactsButton({ active = true, disabled, ...host }: DialogHostProps & { disabled?: boolean }) {
  const copy = usePersonalContactsCopy()
  const { contacts, setStart, start } = useContactsDialog(active)

  if (!contacts) {
    return null
  }

  return (
    <>
      <Tip label={copy.title}>
        <button
          aria-label={copy.title}
          className="ak-iconbtn shrink-0 disabled:opacity-45"
          data-atum-personal-contacts=""
          data-icon-only
          disabled={disabled}
          onClick={() => setStart({ view: 'list' })}
          type="button"
        >
          <NotebookTabs aria-hidden className="ak-icon" />
        </button>
      </Tip>
      {start !== null && (
        <Suspense fallback={null}>
          <LazyPersonalContactsDialog
            {...host}
            onOpenChange={open => !open && setStart(null)}
            open
            start={start}
            state={contacts.state}
            store={contacts.store}
          />
        </Suspense>
      )}
    </>
  )
}

/**
 * The person's contact, in a one-to-one personal chat's info panel: Save to Contacts, or what you
 * saved and a way to edit or view it. Never for one's own assistants or apps, never for oneself;
 * the panel itself is never shown for assistant, app, group-of-bots or Team Space rooms.
 */
export function PersonalContactChatInfoSection({
  active = true,
  name,
  userId,
  ...host
}: DialogHostProps & {
  /** The name the chat shows for them, offered as the contact's name when saving. */
  name?: string
  userId: string | undefined
}) {
  const copy = usePersonalContactsCopy()
  const reach = useContactsDiscoveryReachCopy()
  const { contacts, setStart, start } = useContactsDialog(active)

  if (!contacts || !userId || notPeople(host.snapshot).has(userId)) {
    return null
  }

  const contact = Object.hasOwn(contacts.state.byMatrixUser, userId) ? contacts.state.byMatrixUser[userId] : undefined
  const ready = host.snapshot.state === 'ready'

  return (
    <>
      <h3 className="ak-section">{copy.chatInfoSectionTitle}</h3>
      <div className="ak-group ak-group--plain" data-personal-contact-chat-info={contact ? 'saved' : 'unsaved'}>
        {contact ? (
          <>
            <button
              className="ak-row w-full text-left"
              data-personal-contact-chat-info-view
              onClick={() => setStart({ view: 'card', matrixUser: userId })}
              type="button"
            >
              <NotebookTabs aria-hidden className="ak-icon size-4" />
              <span className="ak-row-main min-w-0">
                <span className="block truncate">{contact.alias ?? name ?? copy.savedBadge}</span>
                {contact.relationship && (
                  <span className="block truncate [font:var(--ak-t-callout)] text-(--ak-ink-3)">
                    {contact.relationship}
                  </span>
                )}
                {contact.origin === 'invite' && (
                  <span
                    className="block truncate [font:var(--ak-t-callout)] text-(--ak-ink-3)"
                    data-personal-contact-provenance="invite"
                    title={reach.inviteAcceptProvenanceHint}
                  >
                    {reach.inviteAcceptProvenanceBadge}
                  </span>
                )}
              </span>
              <span className="shrink-0 [font:var(--ak-t-callout)] text-(--ak-ink-3)">{copy.openCardAction}</span>
            </button>
            <button
              className="ak-row w-full text-left"
              data-personal-contact-chat-info-edit
              onClick={() => setStart({ view: 'edit', matrixUser: userId })}
              type="button"
            >
              <Pencil aria-hidden className="ak-icon size-4" />
              <span className="ak-row-main">{copy.chatInfoEditPrompt}</span>
            </button>
          </>
        ) : (
          <button
            className="ak-row w-full text-left"
            data-personal-contact-chat-info-save
            disabled={!ready}
            onClick={() => setStart({ view: 'save', matrixUser: userId, ...(name ? { name } : {}) })}
            type="button"
          >
            <UserPlus aria-hidden className="ak-icon size-4" />
            <span className="ak-row-main">{copy.chatInfoSavePrompt}</span>
          </button>
        )}
      </div>
      {window.atumMatrix?.assistantReach && (
        <PersonAssistantAccessSection contact={contact} name={contact?.alias ?? name ?? userId} snapshot={host.snapshot} userId={userId} />
      )}
      {start !== null && (
        <Suspense fallback={null}>
          <LazyPersonalContactsDialog
            {...host}
            onOpenChange={open => !open && setStart(null)}
            open
            start={start}
            state={contacts.state}
            store={contacts.store}
          />
        </Suspense>
      )}
    </>
  )
}
