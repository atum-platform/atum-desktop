import { useLayoutEffect, useRef, useState } from 'react'

import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { NoticeBand } from '@/components/ui/error-state'
import { ShieldLock } from '@/lib/icons'

import type { MatrixSnapshot } from '../../../shared/matrix'
import { formatAssistantReachMicroUsd } from '../../../shared/matrix-assistant-reach'
import type { PersonalContact } from '../../../shared/matrix-contacts'
import {
  assistantReachAccountKey,
  blockFromAssistant,
  reachAgentPrincipal,
  useAssistantReach,
  useAssistantReachBlocked
} from '../assistant-reach-store'
import {
  type ContactsDiscoveryReachCopy,
  formatReachCopy,
  useContactsDiscoveryReachCopy
} from '../contacts-discovery-reach-copy'
import { notPeople } from '../people'
import { primaryAgent } from '../room-agent'

import { usePersonalContactsCopy } from './copy'

/**
 * D2 person card control (plan §6.5, §6.8): whether this person can message the owner's assistant, and
 * "Block from assistant". The status is derived from the assistant's policy and this contact's record:
 * blocked here > reach off > invitation contact not kept (OD-7) > saved contact (with its monthly cap).
 *
 * Dark-ship: drawn only once Shell has answered with the reach fields (#1220 on). #1220 has no block read and
 * no unblock route for this receipt, so "Blocked" reflects a block confirmed in this window, and no Unblock is
 * offered. The person is never told (the locked copy says so); nothing here reaches the visitor.
 */
export type AssistantAccessStatus = 'blocked' | 'disabled' | 'needs_keep' | 'allowed' | 'unknown'

export function assistantAccessStatus(input: {
  blocked: boolean
  contactsReach: boolean
  contact: PersonalContact | undefined
}): AssistantAccessStatus {
  if (input.blocked) {
    return 'blocked'
  }

  if (!input.contactsReach || !input.contact) {
    return 'disabled'
  }

  // A v1 book omits provenance. An unkept invitation must never look eligible.
  if (!input.contact.origin) {
    return 'unknown'
  }

  return input.contact.origin === 'invite' ? 'needs_keep' : 'allowed'
}

function badgeText(copy: ContactsDiscoveryReachCopy, status: Exclude<AssistantAccessStatus, 'unknown'>): string {
  switch (status) {
    case 'blocked':
      return copy.personCardReachBlockedBadge

    case 'needs_keep':
      return copy.personCardReachNeedsKeepBadge

    case 'allowed':
      return copy.personCardReachAllowedBadge

    default:
      return copy.personCardReachDisabledBadge
  }
}

export function PersonAssistantAccessSection({
  contact,
  name,
  snapshot,
  userId
}: {
  contact: PersonalContact | undefined
  name: string
  snapshot: MatrixSnapshot
  userId: string
}) {
  const copy = useContactsDiscoveryReachCopy()
  const assistantId = reachAgentPrincipal(primaryAgent(snapshot))
  const reach = useAssistantReach(snapshot, assistantId)
  const blocked = useAssistantReachBlocked(snapshot, assistantId, userId)

  if (!assistantId || notPeople(snapshot).has(userId) || userId === snapshot.identity?.userId) {
    return null
  }

  if (reach.view.status === 'error') {
    return (
      <NoticeBand role="alert" tone="failure">
        <span>{copy.reachReadErrorBanner}</span>
      </NoticeBand>
    )
  }

  if (reach.view.status !== 'ready') {
    return null
  }

  const policy = reach.view.policy
  const status = assistantAccessStatus({ blocked, contactsReach: policy.contactsReach, contact })

  return (
    <>
      <h3 className="ak-section">{copy.personCardReachSectionTitle}</h3>
      <div className="ak-group ak-group--plain" data-person-assistant-access={status}>
        {status !== 'unknown' && (
          <div className="ak-row">
            <ShieldLock aria-hidden className="ak-icon size-4" />
            <span className="ak-row-main min-w-0">
              <span className="block truncate" data-person-assistant-access-badge>
                {badgeText(copy, status)}
              </span>
              {status === 'allowed' && (
                <span className="block truncate [font:var(--ak-t-callout)] text-(--ak-ink-3)" data-person-assistant-access-cap>
                  {formatReachCopy(copy.personCardReachCapDetail, formatAssistantReachMicroUsd(policy.contactMonthlyMicroUsd))}
                </span>
              )}
            </span>
          </div>
        )}
        <PersonBlockControl
          assistantId={assistantId}
          blocked={blocked}
          copy={copy}
          key={JSON.stringify([assistantReachAccountKey(snapshot), assistantId, userId])}
          name={name}
          snapshot={snapshot}
          userId={userId}
        />
      </div>
    </>
  )
}

function PersonBlockControl({ assistantId, blocked, copy, name, snapshot, userId }: {
  assistantId: string
  blocked: boolean
  copy: ContactsDiscoveryReachCopy
  name: string
  snapshot: MatrixSnapshot
  userId: string
}) {
  const [dialog, setDialog] = useState(false)
  const [done, setDone] = useState<string | null>(null)

  return (
    <>
      {!blocked && (
        <button
          className="ak-row w-full text-left text-(--ak-danger)"
          data-person-assistant-block
          disabled={snapshot.state !== 'ready'}
          onClick={() => {
            setDone(null)
            setDialog(true)
          }}
          type="button"
        >
          <ShieldLock aria-hidden className="size-4 text-(--ak-danger)" />
          <span className="ak-row-main">{copy.personCardBlockAssistantAction}</span>
        </button>
      )}
      {done && (
        <p className="px-3 py-1 [font:var(--ak-t-callout)] text-(--ak-ink-3)" data-person-assistant-block-done role="status">
          {done}
        </p>
      )}
      {dialog && (
        <BlockFromAssistantDialog
          assistantId={assistantId}
          copy={copy}
          name={name}
          onBlocked={all => setDone(formatReachCopy(all ? copy.blockAllSuccessToast : copy.blockSuccessToast, name))}
          onClose={() => setDialog(false)}
          snapshot={snapshot}
          userId={userId}
        />
      )}
    </>
  )
}

function BlockFromAssistantDialog({
  assistantId,
  copy,
  name,
  onBlocked,
  onClose,
  snapshot,
  userId
}: {
  assistantId: string
  copy: ContactsDiscoveryReachCopy
  name: string
  onBlocked(all: boolean): void
  onClose(): void
  snapshot: MatrixSnapshot
  userId: string
}) {
  const contacts = usePersonalContactsCopy()
  const [all, setAll] = useState(false)
  const [pending, setPending] = useState(false)
  const [failed, setFailed] = useState(false)
  const mounted = useRef(true)
  const account = useRef(assistantReachAccountKey(snapshot))
  account.current = assistantReachAccountKey(snapshot)

  useLayoutEffect(() => {
    mounted.current = true

    return () => {
      mounted.current = false
    }
  }, [])

  const submit = async () => {
    if (pending) {
      return
    }

    setPending(true)
    setFailed(false)
    const startedFor = account.current

    const result = await blockFromAssistant(
      snapshot,
      { assistantId, visitorMxid: userId, blockAllAssistants: all },
      () => mounted.current ? account.current : ''
    )

    // The dialog closed, the chat changed, or the account switched while the block was out: say nothing here.
    if (!mounted.current || account.current !== startedFor) {
      return
    }

    setPending(false)

    if (result.ok) {
      onBlocked(result.receipt.blockAllAssistants)
      onClose()
    } else {
      setFailed(true)
    }
  }

  return (
    <Dialog onOpenChange={next => !next && !pending && onClose()} open>
      <DialogContent className="z-[150] max-w-md" data-person-assistant-block-dialog overlayClassName="z-[140]">
        <DialogHeader>
          <DialogTitle>{formatReachCopy(copy.blockAssistantConfirmTitle, name)}</DialogTitle>
          <DialogDescription>{formatReachCopy(copy.blockAssistantConfirmBody, name)}</DialogDescription>
        </DialogHeader>
        <label className="flex items-center gap-2 text-(length:--atum-t-control) text-(--atum-ink)">
          <Checkbox
            checked={all}
            data-person-assistant-block-all
            disabled={pending}
            onCheckedChange={value => setAll(value === true)}
          />
          <span>{copy.blockAllAssistantsOption}</span>
        </label>
        {failed && (
          <NoticeBand data-person-assistant-block-error role="alert" tone="failure">
            <span>{copy.blockActionError}</span>
          </NoticeBand>
        )}
        <DialogFooter>
          <Button disabled={pending} onClick={onClose} type="button" variant="ghost">
            {contacts.cancelAction}
          </Button>
          <Button
            data-person-assistant-block-confirm
            disabled={pending || snapshot.state !== 'ready'}
            onClick={() => void submit()}
            type="button"
            variant="destructive"
          >
            {pending ? copy.blockingAction : copy.blockConfirmAction}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
