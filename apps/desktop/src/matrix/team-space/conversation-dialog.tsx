import { type FormEvent, useEffect, useId, useMemo, useState } from 'react'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'

import { COMPANY_GROUP_DM_NEW_MAX } from '../../../shared/matrix-company-team-space'
import { focusDialogField, MatrixDialogHeader } from '../dialog-header'
import { MatrixTeammateAvatar } from '../member-avatar'
import { PersonHandleLine, personHandleText } from '../person-handle-line'

import { useTeamSpaceCopy } from './copy'
import { outcomeText, type TeamSpaceMutate } from './outcome'
import { type CompanyConversationView, conversationViewFrom15 } from './views'

/** The most other people a new group takes: eight in all, this person included (team-space-authority/v1). */
export const CONVERSATION_MAX_OTHERS = COMPANY_GROUP_DM_NEW_MAX - 1

/** A converted group's channel name: trimmed, 1 to 80 characters. */
export const CONVERTED_CHANNEL_NAME_MAX = 80

export interface ConversationCandidate {
  memberRef: string
  name: string
  /** Their public @handle: shown under the name, and it finds them. */
  handle?: string | null
}

export type ConversationDialogMode =
  /** `preselect`: a member ref chosen at once (`/msg @someone`). */
  | { kind: 'new'; preselect?: string }
  /** Adding people to a DM opens another conversation with the larger set; the source is untouched. */
  | { kind: 'add'; conversation: CompanyConversationView }
  /**
   * Adding one person to a group DM where the Shell advertises conversion: the same room becomes a private channel,
   * everyone in it stays, and the new person can read its earlier messages and files.
   */
  | { kind: 'convert'; conversation: CompanyConversationView }

export interface ConversationDialogProps {
  open: boolean
  mode: ConversationDialogMode
  companyId: string
  /** The viewer's own member ref; without it no set can be built, so nothing is offered. */
  selfMemberRef: string | undefined
  /** Every active person in the company except the viewer. */
  people: readonly ConversationCandidate[]
  mutate: TeamSpaceMutate
  onClose(): void
  /**
   * The company on screen as of this call, as a fence: true only while it is still that company. Taken when Start is
   * pressed, before the request goes out, so an answer that comes back after the window moved on is told so.
   */
  begin(): () => boolean
  /** The platform opened (or found) the conversation; the workspace opens its room once it is ready, if `still`. */
  onOpened(conversation: CompanyConversationView, still: () => boolean): void
  /** The group is now the private channel `channelId` (the same room); the workspace refreshes and opens it. */
  onConverted?(channelId: string, still: () => boolean): void
}

const fold = (value: string) =>
  value.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/gu, 'd').toLowerCase()

/**
 * "New message" (Mattermost's direct-message picker): choose one person for a direct message or several
 * for a group, then start. The set is atomic on the platform (the same people always open the same
 * conversation, however many times and in whatever order), so Start is safe to press twice. "Add
 * people" on an open conversation is the same picker with the current people kept and a plain
 * statement of what it does: a new conversation, with none of this one's history.
 */
export function ConversationDialog({
  begin, companyId, mode, mutate, onClose, onConverted, onOpened, open, people, selfMemberRef
}: ConversationDialogProps) {
  const { company, team } = useTeamSpaceCopy()
  const [query, setQuery] = useState('')
  const [channelName, setChannelName] = useState('')
  const converting = mode.kind === 'convert'
  const ids = useId()
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set())
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()

  useEffect(() => {
    if (open) {
      setQuery('')
      setChannelName('')
      setChosen(new Set(mode.kind === 'new' && mode.preselect ? [mode.preselect] : []))
      setBusy(false)
      setError(undefined)
    }
  }, [open, mode])

  const kept = useMemo(
    () => (mode.kind === 'new' ? [] : mode.conversation.participants.map(participant => participant.memberRef)),
    [mode]
  )

  // Who may be picked: not the viewer, and (adding) not anyone already there.
  const candidates = people.filter(person => person.memberRef !== selfMemberRef && !kept.includes(person.memberRef))
  const needle = fold(query.trim().replace(/^@/u, ''))

  const visible = needle
    ? candidates.filter(person => fold(person.name).includes(needle) || fold(person.handle ?? '').includes(needle))
    : candidates

  // Others already in the set plus those picked now, this person on top: at most nine in all.
  const keptOthers = kept.filter(ref => ref !== selfMemberRef).length
  const total = keptOthers + chosen.size
  const full = converting ? chosen.size >= 1 : total >= CONVERSATION_MAX_OTHERS
  const name = channelName.trim()

  const ready = Boolean(selfMemberRef) && chosen.size >= 1 && (converting
    ? chosen.size === 1 && name.length >= 1 && name.length <= CONVERTED_CHANNEL_NAME_MAX
    : total <= CONVERSATION_MAX_OTHERS)

  const toggle = (memberRef: string) =>
    setChosen(previous => {
      const next = new Set(previous)

      if (next.has(memberRef)) {
        next.delete(memberRef)
      } else if (converting) {
        // Conversion adds exactly one person: picking another replaces the pick.
        next.clear()
        next.add(memberRef)
      } else if (keptOthers + next.size < CONVERSATION_MAX_OTHERS) {
        next.add(memberRef)
      }

      return next
    })

  const submit = async (event: FormEvent) => {
    event.preventDefault()

    if (!ready || busy || !selfMemberRef) {
      return
    }

    setBusy(true)
    setError(undefined)

    const still = begin()
    const requestId = globalThis.crypto.randomUUID()

    if (mode.kind === 'convert') {
      const [memberRef] = [...chosen]
      const sourceRoomId = mode.conversation.room.state === 'ready' ? mode.conversation.room.roomId : undefined

      if (!memberRef || !sourceRoomId) {
        setBusy(false)

        return
      }

      const converted = await mutate({
        action: 'conversation-convert',
        companyId,
        conversationId: mode.conversation.id,
        sourceRoomId,
        requestId,
        expectedConversationGeneration: mode.conversation.conversationGeneration,
        displayName: name,
        memberRef
      })

      setBusy(false)

      if (!converted) {
        return
      }

      if (converted.ok || converted.uncertain) {
        onClose()

        if (converted.ok && 'channelId' in converted.value) {
          onConverted?.(converted.value.channelId, still)
        }

        return
      }

      setError(outcomeText(converted, team, company))

      return
    }

    const participantMemberRefs = [...new Set([selfMemberRef, ...kept, ...chosen])]

    const outcome = await mutate(
      mode.kind === 'add'
        ? { action: 'conversation-expand', companyId, requestId, sourceConversationId: mode.conversation.id, participantMemberRefs }
        : { action: 'conversation-open', companyId, requestId, participantMemberRefs }
    )

    setBusy(false)

    if (!outcome) {
      return
    }

    if (outcome.ok) {
      // Opened first, then closed: whatever was waiting for this conversation (a `/msg`'s words) is taken by the opening,
      // so the close can tell a dialog that opened something from one that was dismissed.
      if ('conversation' in outcome.value) {
        onOpened(conversationViewFrom15(outcome.value.conversation), still)
      }

      onClose()

      return
    }

    if (outcome.uncertain) {
      // The answer was lost: the workspace keeps the request and offers Retry, which replays the same one.
      onClose()

      return
    }

    setError(outcomeText(outcome, team, company))
  }

  const title = mode.kind === 'new' ? team.newMessage : team.addPeople

  return (
    <Dialog onOpenChange={next => !next && !busy && onClose()} open={open}>
      <DialogContent
        aria-describedby={undefined}
        className="atum-sheet max-w-md"
        data-matrix-company-conversation-dialog={mode.kind}
        onOpenAutoFocus={focusDialogField}
        showCloseButton={false}
      >
        <MatrixDialogHeader
          description={mode.kind === 'new' ? team.newMessageHint : converting ? team.convertGroupHint : undefined}
          title={title}
        />
        <form className="grid gap-3" onSubmit={event => void submit(event)}>
          {converting && (
            <>
              <p className="text-sm text-(--atum-ink)" data-matrix-conversation-convert-history role="note">
                {team.convertGroupHistory}
              </p>
              <Input
                aria-label={team.convertGroupName}
                maxLength={CONVERTED_CHANNEL_NAME_MAX}
                onChange={event => setChannelName(event.target.value)}
                placeholder={team.convertGroupName}
                value={channelName}
              />
            </>
          )}
          <Input
            aria-label={team.addPeopleSearch}
            onChange={event => setQuery(event.target.value)}
            placeholder={team.addPeopleSearch}
            value={query}
          />
          {candidates.length === 0 ? (
            <p className="text-sm text-(--atum-ink-muted)">{team.newMessageNobody}</p>
          ) : visible.length === 0 ? (
            <p className="text-sm text-(--atum-ink-muted)">{team.peopleNoMatch}</p>
          ) : (
            <ul aria-label={team.addPeopleTitle} className="grid max-h-56 gap-0.5 overflow-y-auto">
              {visible.map(person => {
                const checked = chosen.has(person.memberRef)
                const handleId = personHandleText(person.handle) ? `${ids}-${person.memberRef}-handle` : undefined

                return (
                  <li key={person.memberRef}>
                    <label className="flex cursor-pointer items-center gap-2 rounded-(--atum-r-control) px-2 py-1.5 text-sm text-(--atum-ink) hover:bg-(--atum-hover)">
                      <input
                        aria-describedby={handleId}
                        aria-label={person.name}
                        checked={checked}
                        className="size-4 accent-(--atum-accent)"
                        disabled={busy || (!converting && full && !checked)}
                        name={converting ? `${ids}-convert` : undefined}
                        onChange={() => toggle(person.memberRef)}
                        type={converting ? 'radio' : 'checkbox'}
                      />
                      <MatrixTeammateAvatar className="size-6 text-[0.5625rem] leading-none"
                        name={person.name} person={{ memberRef: person.memberRef, displayName: person.name }} />
                      <span className="min-w-0">
                        <span className="block truncate">{person.name}</span>
                        <PersonHandleLine handle={person.handle} id={handleId} name={person.name} />
                      </span>
                    </label>
                  </li>
                )
              })}
            </ul>
          )}
          <p aria-live="polite" className="min-h-4 text-xs text-(--atum-ink-muted)" role="status">
            {converting
              ? chosen.size === 0 ? team.convertGroupPickOne : ''
              : full ? team.newMessageLimit : chosen.size > 0 ? team.peopleSelected(chosen.size) : ''}
          </p>
          {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
          <DialogFooter>
            <Button onClick={onClose} type="button" variant="text">{company.cancel}</Button>
            <Button disabled={!ready || busy} type="submit">
              {busy
                ? team.working
                : converting ? team.convertGroupConfirm : mode.kind === 'add' ? team.conversationAddConfirm : team.newMessageStart}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
