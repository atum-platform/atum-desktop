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
  unblockFromAssistant,
  useAssistantReach,
  useAssistantReachBlockEntry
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
 * D2 person card control (plan §6.5, §6.8; Platform #1220 & #1229): whether this person can message the
 * owner's assistant, persistent block status (per-assistant vs all assistants), and Block / Unblock actions.
 * The status is derived from the assistant's policy, persisted block state, and this contact's record:
 * blocked > reach off > invitation contact not kept (OD-7) > saved contact (with its monthly cap).
 *
 * Dark-ship / fail-closed: drawn only once Shell answers with the reach fields and block status. `503` or
 * unavailable hides controls cleanly without crashing, and unblocking never applies an optimistic fake
 * unblocked state. The person is never told (the locked copy says so); nothing here reaches the visitor.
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
  const blocks = useAssistantReachBlockEntry(snapshot, assistantId, userId)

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

  if (blocks.view.status === 'error') {
    return (
      <NoticeBand role="alert" tone="failure">
        <span>{copy.reachReadErrorBanner}</span>
      </NoticeBand>
    )
  }

  if (blocks.view.status !== 'ready') {
    return null
  }

  const policy = reach.view.policy
  const blockEntry = blocks.entry
  const blocked = Boolean(blockEntry)
  const blockedAllAssistants = Boolean(blockEntry?.blockAllAssistants)
  const status = assistantAccessStatus({ blocked, contactsReach: policy.contactsReach, contact })

  return (
    <>
      <h3 className="ak-section">{copy.personCardReachSectionTitle}</h3>
      <div
        className="ak-group ak-group--plain"
        data-person-assistant-access={status}
        data-person-assistant-block-scope={blocked ? (blockedAllAssistants ? 'all' : 'assistant') : undefined}
      >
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
              {status === 'blocked' && blockedAllAssistants && (
                <span
                  className="block truncate [font:var(--ak-t-callout)] text-(--ak-ink-3)"
                  data-person-assistant-access-block-all
                >
                  {formatReachCopy(copy.blockAllSuccessToast, name)}
                </span>
              )}
            </span>
          </div>
        )}
        <PersonBlockControl
          assistantId={assistantId}
          blocked={blocked}
          blockedAllAssistants={blockedAllAssistants}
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

function PersonBlockControl({
  assistantId,
  blocked,
  blockedAllAssistants,
  copy,
  name,
  snapshot,
  userId
}: {
  assistantId: string
  blocked: boolean
  blockedAllAssistants: boolean
  copy: ContactsDiscoveryReachCopy
  name: string
  snapshot: MatrixSnapshot
  userId: string
}) {
  const [dialog, setDialog] = useState<'block' | 'unblock' | null>(null)
  const [done, setDone] = useState<'blocked' | 'unblocked' | null>(null)

  useLayoutEffect(() => {
    if (done && (done === 'blocked') !== blocked) {
      setDone(null)
    }
  }, [blocked, done])

  return (
    <>
      {!blocked ? (
        <button
          className="ak-row w-full text-left text-(--ak-danger)"
          data-person-assistant-block
          disabled={snapshot.state !== 'ready'}
          onClick={() => {
            setDone(null)
            setDialog('block')
          }}
          type="button"
        >
          <ShieldLock aria-hidden className="size-4 text-(--ak-danger)" />
          <span className="ak-row-main">{copy.personCardBlockAssistantAction}</span>
        </button>
      ) : (
        <button
          className="ak-row w-full text-left text-(--ak-ink)"
          data-person-assistant-unblock
          disabled={snapshot.state !== 'ready'}
          onClick={() => {
            setDone(null)
            setDialog('unblock')
          }}
          type="button"
        >
          <ShieldLock aria-hidden className="ak-icon size-4" />
          <span className="ak-row-main">{copy.personCardUnblockAction}</span>
        </button>
      )}
      {done && (
        <p className="px-3 py-1 [font:var(--ak-t-callout)] text-(--ak-ink-3)" data-person-assistant-block-done role="status">
          {formatReachCopy(done === 'blocked' ? copy.blockSuccessToast : copy.unblockSuccessToast, name)}
        </p>
      )}
      {dialog === 'block' && (
        <BlockFromAssistantDialog
          assistantId={assistantId}
          blocked={blocked}
          copy={copy}
          name={name}
          onBlocked={all => setDone(all ? null : 'blocked')}
          onClose={() => setDialog(null)}
          snapshot={snapshot}
          userId={userId}
        />
      )}
      {dialog === 'unblock' && (
        <UnblockFromAssistantDialog
          assistantId={assistantId}
          blockAllAssistants={blocked ? blockedAllAssistants : undefined}
          copy={copy}
          name={name}
          onClose={() => setDialog(null)}
          onUnblocked={() => setDone('unblocked')}
          snapshot={snapshot}
          userId={userId}
        />
      )}
    </>
  )
}

function BlockFromAssistantDialog({
  assistantId,
  blocked,
  copy,
  name,
  onBlocked,
  onClose,
  snapshot,
  userId
}: {
  assistantId: string
  blocked: boolean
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

  useLayoutEffect(() => {
    if (blocked && !pending) {
      onClose()
    }
  }, [blocked, pending, onClose])

  const submit = async () => {
    if (pending || blocked) {
      return
    }

    setPending(true)
    setFailed(false)
    const startedFor = account.current

    const result = await blockFromAssistant(
      snapshot,
      { assistantId, visitorMxid: userId, blockAllAssistants: all },
      () => (mounted.current ? account.current : '')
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

export function UnblockFromAssistantDialog({
  assistantId,
  blockAllAssistants,
  copy,
  name,
  onClose,
  onUnblocked,
  snapshot,
  userId
}: {
  assistantId: string
  blockAllAssistants: boolean | undefined
  copy: ContactsDiscoveryReachCopy
  name: string
  onClose(): void
  onUnblocked(): void
  snapshot: MatrixSnapshot
  userId: string
}) {
  const contacts = usePersonalContactsCopy()
  const [pending, setPending] = useState(false)
  const [failed, setFailed] = useState(false)
  const [stillBlockedAll, setStillBlockedAll] = useState(false)
  const mounted = useRef(true)
  const account = useRef(assistantReachAccountKey(snapshot))
  account.current = assistantReachAccountKey(snapshot)

  useLayoutEffect(() => {
    mounted.current = true

    return () => {
      mounted.current = false
    }
  }, [])

  // A sibling card can remove the target. Allow our own pending receipt to finish first.
  useLayoutEffect(() => {
    if (blockAllAssistants === undefined && !pending) {
      onClose()
    }
  }, [blockAllAssistants, pending, onClose])

  const unblockAll = blockAllAssistants || stillBlockedAll

  const submit = async () => {
    if (pending || blockAllAssistants === undefined) {
      return
    }

    setPending(true)
    setFailed(false)
    const startedFor = account.current

    const result = await unblockFromAssistant(
      snapshot,
      { assistantId, visitorMxid: userId, unblockAllAssistants: unblockAll },
      () => (mounted.current ? account.current : '')
    )

    // The dialog closed, the target changed, or the account switched while the unblock was out: say nothing here.
    if (!mounted.current || account.current !== startedFor) {
      return
    }

    setPending(false)

    if (!result.ok) {
      setFailed(true)

      return
    }

    if (result.receipt.unblocked) {
      onUnblocked()
      onClose()

      return
    }

    // Honest server read-back: a global all-assistants block is still active; do not pretend unblocked.
    if (result.receipt.blockedAllAssistants) {
      setStillBlockedAll(true)
    } else {
      setFailed(true)
    }
  }

  return (
    <Dialog onOpenChange={next => !next && !pending && onClose()} open>
      <DialogContent className="z-[150] max-w-md" data-person-assistant-unblock-dialog overlayClassName="z-[140]">
        <DialogHeader>
          <DialogTitle>{formatReachCopy(copy.unblockConfirmTitle, name)}</DialogTitle>
          <DialogDescription>{formatReachCopy(copy.unblockConfirmBody, name)}</DialogDescription>
        </DialogHeader>
        {unblockAll && (
          <NoticeBand
            data-person-assistant-unblock-all-note
            data-person-assistant-unblock-still-blocked={stillBlockedAll ? 'true' : undefined}
            role="status"
            tone="notice"
          >
            <span>{formatReachCopy(copy.blockAllSuccessToast, name)}</span>
          </NoticeBand>
        )}
        {failed && (
          <NoticeBand data-person-assistant-unblock-error role="alert" tone="failure">
            <span>{copy.blockActionError}</span>
          </NoticeBand>
        )}
        <DialogFooter>
          <Button disabled={pending} onClick={onClose} type="button" variant="ghost">
            {contacts.cancelAction}
          </Button>
          <Button
            data-person-assistant-unblock-confirm
            disabled={pending || snapshot.state !== 'ready'}
            onClick={() => void submit()}
            type="button"
          >
            {copy.unblockConfirmAction}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
