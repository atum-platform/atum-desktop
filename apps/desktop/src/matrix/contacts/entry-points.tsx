import { lazy, Suspense, useEffect, useState } from 'react'

import { Tip } from '@/components/ui/tooltip'
import { NotebookTabs } from '@/lib/icons-core'

import type { MatrixSnapshot } from '../../../shared/matrix'

import { usePersonalContactsButtonTitle } from './button-copy'
import type { PersonalContactsDialogStart } from './contacts-dialog'
import { usePersonalContacts } from './use-personal-contacts'

const LazyPersonalContactsDialog = lazy(() =>
  import('./contacts-dialog').then(module => ({ default: module.PersonalContactsDialog }))
)

/**
 * The Chats roster's Contacts button (Personal-only, fail-closed).
 * `PersonalContactChatInfoSection` lives in `./chat-info-section` so eager chat startup
 * does not pull `PersonAssistantAccessSection` or `contacts-discovery-reach-copy.ts`.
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
  const title = usePersonalContactsButtonTitle()
  const { contacts, setStart, start } = useContactsDialog(active)

  if (!contacts) {
    return null
  }

  return (
    <>
      <Tip label={title}>
        <button
          aria-label={title}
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
