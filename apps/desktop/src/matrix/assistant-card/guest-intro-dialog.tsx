import { type ReactNode, useCallback, useEffect, useState } from 'react'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { NoticeBand } from '@/components/ui/error-state'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { ChevronRight, UserPlus } from '@/lib/icons'

import type { MatrixAgentView, MatrixSnapshot } from '../../../shared/matrix'
import {
  formatGuestIntroServerPrefix,
  GUEST_INTRO_MESSAGE_MAX,
  GUEST_MONTHLY_MICRO_USD_DEFAULT,
  GUEST_MONTHLY_MICRO_USD_MAX,
  isValidGuestHumanMxid,
  isValidGuestIntroMessage,
  isValidGuestMonthlyMicroUsd,
  type MatrixGuestContact
} from '../../../shared/matrix-guest-intro'
import { agentRuntimePrincipal } from '../agent-runtime-principal'
import { type BotCommsCopy, formatMicroUsd, useBotCommsCopy } from '../bot-comms-copy'
import { useMatrixGuestIntro, type UseMatrixGuestIntroResult } from '../guest-intro-store'
import { matrixPersonName } from '../person-name'

import { friendName, FriendPicker } from './friend-picker'
import { RowGlyph } from './row-glyph'

/** The budget chips, in dollars; "Other" takes $0.01–$10. */
const BUDGET_PRESETS = [1_000_000, 2_000_000, 5_000_000, 10_000_000] as const
/** The smallest custom amount the form offers: one cent (the server's floor is lower). */
const CUSTOM_MIN_MICRO_USD = 10_000

function customMicroUsd(text: string): number | undefined {
  const normalized = text.trim().replace(',', '.').replace(/^\$/, '')

  if (!/^\d{1,2}(?:\.\d{1,2})?$/.test(normalized)) {
    return undefined
  }

  const micro = Math.round(Number(normalized) * 1_000_000)

  return micro >= CUSTOM_MIN_MICRO_USD && micro <= GUEST_MONTHLY_MICRO_USD_MAX && isValidGuestMonthlyMicroUsd(micro)
    ? micro
    : undefined
}

function introErrorText(copy: BotCommsCopy, code: keyof BotCommsCopy['introErrors'], retryAfterSeconds?: number): string {
  const base = copy.introErrors[code]

  return code === 'rate_limited' && retryAfterSeconds ? `${base} ${copy.tryAgainIn(retryAfterSeconds)}` : base
}

/**
 * MSG-SLICE-4 "Guests & introductions": the friends this assistant was introduced to, each with
 * the monthly amount the owner covers and a switch to pause them, and "Introduce to a friend…".
 * Every state is said as itself: loading, none yet, not available for this account (never an
 * empty list pretending), or a failure with Retry.
 */
export function GuestIntroRow({
  agent,
  name,
  snapshot
}: {
  agent: MatrixAgentView
  name: string
  snapshot: MatrixSnapshot
}) {
  const copy = useBotCommsCopy()
  const agentPrincipal = agentRuntimePrincipal(agent)
  const guests = useMatrixGuestIntro(snapshot, agentPrincipal)
  const [open, setOpen] = useState(false)
  const [dialogOpen, setDialogOpen] = useState(false)
  const status = guests.list.status
  const enabledCount = guests.contacts.filter(contact => contact.enabled).length

  const value =
    status === 'disabled'
      ? copy.guestsOff
      : status === 'error' && guests.contacts.length === 0
        ? copy.retry
        : status === 'ready' || guests.contacts.length > 0
          ? enabledCount > 0
            ? copy.guestsCount(enabledCount)
            : copy.guestsNone
          : '…'

  return (
    <>
      <button
        aria-expanded={open}
        className="atum-settings-row atum-settings-link"
        data-assistant-card-guests
        onClick={() => setOpen(current => !current)}
        type="button"
      >
        <RowGlyph icon={UserPlus} />
        <span className="atum-settings-row-title min-w-0 flex-1">{copy.guestsRow}</span>
        <span className="atum-card-row-value" data-guests-value={status}>
          {value}
        </span>
        <ChevronRight aria-hidden className="atum-settings-chevron" data-open={open || undefined} />
      </button>
      {open && (
        <div className="px-3.5 pb-3" data-guests-panel data-guests-state={status}>
          <GuestList copy={copy} guests={guests} snapshot={snapshot} />
          {status !== 'disabled' && (
            <Button
              className="mt-2"
              data-guests-introduce
              disabled={snapshot.state !== 'ready'}
              onClick={() => setDialogOpen(true)}
              size="sm"
              type="button"
              variant="secondary"
            >
              {copy.introduce}
            </Button>
          )}
        </div>
      )}
      {dialogOpen && (
        <GuestIntroDialog
          assistantName={name}
          guests={guests}
          onClose={() => setDialogOpen(false)}
          snapshot={snapshot}
        />
      )}
    </>
  )
}

function GuestList({
  copy,
  guests,
  snapshot
}: {
  copy: BotCommsCopy
  guests: UseMatrixGuestIntroResult
  snapshot: MatrixSnapshot
}) {
  const { list } = guests

  if (list.status === 'disabled') {
    return <Caption data-guests-disabled>{copy.guestsDisabled}</Caption>
  }

  const failure =
    list.status === 'error' ? (
      <div className="flex items-center gap-2 py-1.5" data-error-code={list.code} data-guests-error role="alert">
        <span className="min-w-0 flex-1 text-(length:--atum-t-caption) text-(--atum-ink-muted)">
          {copy.guestsLoadFailed}
          {list.code === 'rate_limited' && list.retryAfterSeconds ? ` ${copy.tryAgainIn(list.retryAfterSeconds)}` : ''}
        </span>
        <Button onClick={() => void guests.reload()} size="inline" variant="textStrong">
          {copy.retry}
        </Button>
      </div>
    ) : null

  if (guests.contacts.length === 0) {
    if (failure) {
      return failure
    }

    return list.status === 'ready' ? (
      <Caption data-guests-empty>{copy.guestsEmpty}</Caption>
    ) : (
      <Caption data-guests-loading>{copy.guestsLoading}</Caption>
    )
  }

  return (
    <>
      {failure}
      <ul className="divide-y divide-(--atum-line)" data-guests-list>
        {guests.contacts.map(contact => (
          <GuestItem contact={contact} copy={copy} guests={guests} key={contact.id} snapshot={snapshot} />
        ))}
      </ul>
    </>
  )
}

function GuestItem({
  contact,
  copy,
  guests,
  snapshot
}: {
  contact: MatrixGuestContact
  copy: BotCommsCopy
  guests: UseMatrixGuestIntroResult
  snapshot: MatrixSnapshot
}) {
  const update = guests.updatingByKey[contact.mxid]
  const pending = update?.status === 'submitting'
  const name = friendName(snapshot, contact.mxid)

  return (
    <li className="py-2" data-guest-row={contact.mxid}>
      <div className="flex items-center gap-3">
        <span className="min-w-0 flex-1">
          <span className="block truncate text-(length:--atum-t-control) text-(--atum-ink)">{name}</span>
          <span className="block text-(length:--atum-t-caption) text-(--atum-ink-muted)">
            {copy.guestCap(formatMicroUsd(contact.monthlyMicroUsd))}
            {contact.enabled ? '' : ` · ${copy.guestPaused}`}
          </span>
        </span>
        <Switch
          aria-busy={pending || undefined}
          aria-label={copy.guestToggle(name)}
          checked={contact.enabled}
          data-guest-toggle
          disabled={pending || snapshot.state !== 'ready'}
          onCheckedChange={enabled =>
            void guests.updateGuest({
              mxid: contact.mxid,
              room: contact.room,
              enabled,
              monthlyMicroUsd: contact.monthlyMicroUsd
            })
          }
        />
      </div>
      {update?.status === 'error' && (
        <p className="pt-1 text-(length:--atum-t-caption) text-(--atum-danger)" data-error-code={update.code} role="alert">
          {copy.guestUpdateFailed}
        </p>
      )}
    </li>
  )
}

function Caption({ children, ...data }: { children: ReactNode; [key: `data-${string}`]: unknown }) {
  return (
    <p className="py-1.5 text-(length:--atum-t-caption) text-(--atum-ink-muted)" {...data}>
      {children}
    </p>
  )
}

/**
 * "Introduce to a friend…": who, how much the owner covers each month ($1–$10), and a note. The
 * first line Atum adds ("I'm <Name>'s assistant.") is shown read-only above the note and is never
 * part of what is sent: the server adds it. Every failure keeps the form as it was.
 */
export function GuestIntroDialog({
  assistantName,
  guests,
  onClose,
  snapshot
}: {
  assistantName: string
  guests: UseMatrixGuestIntroResult
  onClose(): void
  snapshot: MatrixSnapshot
}) {
  const copy = useBotCommsCopy()
  const ownerUserId = snapshot.identity?.userId ?? ''

  const ownerName =
    snapshot.ownProfile?.userId === ownerUserId && ownerUserId
      ? (matrixPersonName(snapshot.ownProfile.displayName, ownerUserId) ?? '')
      : ''

  const [friend, setFriend] = useState('')
  const [preset, setPreset] = useState<number | 'other'>(GUEST_MONTHLY_MICRO_USD_DEFAULT)
  const [customText, setCustomText] = useState('')
  const [note, setNote] = useState('')
  const [tried, setTried] = useState(false)
  const [sentTo, setSentTo] = useState<string>()
  const { intro, resetIntroState, sendIntro } = guests

  // A reopened dialog never shows the last attempt's outcome.
  useEffect(() => {
    resetIntroState()
  }, [resetIntroState])

  const validFriend = useCallback(
    (userId: string) => isValidGuestHumanMxid(userId, { ownerMxid: ownerUserId || undefined }),
    [ownerUserId]
  )

  const monthlyMicroUsd = preset === 'other' ? customMicroUsd(customText) : preset
  const noteValid = isValidGuestIntroMessage(note)
  const submitting = intro.status === 'submitting'
  const ready = snapshot.state === 'ready'
  const amount = formatMicroUsd(monthlyMicroUsd ?? GUEST_MONTHLY_MICRO_USD_DEFAULT)

  const submit = async () => {
    setTried(true)

    if (submitting || !friend || monthlyMicroUsd === undefined || !noteValid) {
      return
    }

    const result = await sendIntro({ mxid: friend, monthlyMicroUsd, introMessage: note })

    if (result.ok) {
      setSentTo(friendName(snapshot, friend))
    }
  }

  return (
    <Dialog onOpenChange={next => !next && !submitting && onClose()} open>
      <DialogContent className="z-[150] max-w-lg" data-guest-intro-dialog overlayClassName="z-[140]">
        <DialogHeader>
          <DialogTitle>{copy.introTitle(assistantName)}</DialogTitle>
          <DialogDescription>{copy.introSubtitle}</DialogDescription>
        </DialogHeader>
        {sentTo ? (
          <>
            <p className="text-(length:--atum-t-control) text-(--atum-ink)" data-guest-intro-sent role="status">
              {copy.sent(sentTo)}
            </p>
            <DialogFooter>
              <Button onClick={onClose} type="button">
                {copy.done}
              </Button>
            </DialogFooter>
          </>
        ) : (
          <form
            className="space-y-3"
            data-guest-intro-form
            noValidate
            onSubmit={event => {
              event.preventDefault()
              void submit()
            }}
          >
            {intro.status === 'error' && (
              <NoticeBand data-error-code={intro.code} data-guest-intro-error role="alert" tone="failure">
                {introErrorText(copy, intro.code, intro.retryAfterSeconds)}
              </NoticeBand>
            )}
            <FriendPicker
              disabled={submitting}
              invalid={tried && !friend ? copy.friendInvalid : undefined}
              label={copy.friendLabel}
              onChange={setFriend}
              placeholder={copy.friendPlaceholder}
              snapshot={snapshot}
              validate={validFriend}
              value={friend}
            />
            <fieldset className="space-y-1.5" data-guest-intro-budget>
              <legend className="mb-1 block text-(length:--atum-t-caption) text-(--atum-ink-muted)">{copy.budgetLabel}</legend>
              <div className="flex flex-wrap gap-1.5" role="radiogroup">
                {BUDGET_PRESETS.map(each => (
                  <button
                    aria-checked={preset === each}
                    className="atum-card-pill aria-checked:font-semibold aria-checked:ring-2 aria-checked:ring-(--atum-ink)"
                    data-budget-preset={each}
                    data-selected={preset === each || undefined}
                    disabled={submitting}
                    key={each}
                    onClick={() => setPreset(each)}
                    role="radio"
                    type="button"
                  >
                    {formatMicroUsd(each)}
                  </button>
                ))}
                <button
                  aria-checked={preset === 'other'}
                  className="atum-card-pill aria-checked:font-semibold aria-checked:ring-2 aria-checked:ring-(--atum-ink)"
                  data-budget-preset="other"
                  data-selected={preset === 'other' || undefined}
                  disabled={submitting}
                  onClick={() => setPreset('other')}
                  role="radio"
                  type="button"
                >
                  {copy.budgetOther}
                </button>
              </div>
              {preset === 'other' && (
                <>
                  <Input
                    aria-invalid={tried && monthlyMicroUsd === undefined ? true : undefined}
                    aria-label={copy.budgetOtherLabel}
                    data-budget-custom
                    disabled={submitting}
                    inputMode="decimal"
                    onChange={event => setCustomText(event.target.value)}
                    placeholder="5.00"
                    value={customText}
                  />
                  {tried && monthlyMicroUsd === undefined && (
                    <p className="text-(length:--atum-t-caption) text-(--atum-danger)" role="alert">
                      {copy.budgetInvalid}
                    </p>
                  )}
                </>
              )}
            </fieldset>
            <label className="block space-y-1">
              <span className="flex items-baseline justify-between text-(length:--atum-t-caption) text-(--atum-ink-muted)">
                <span>{copy.noteLabel}</span>
                <span data-guest-intro-count>{copy.noteCount(note.trim().length, GUEST_INTRO_MESSAGE_MAX)}</span>
              </span>
              <Textarea
                aria-invalid={tried && !noteValid ? true : undefined}
                data-guest-intro-note
                disabled={submitting}
                maxLength={GUEST_INTRO_MESSAGE_MAX + 200}
                onChange={event => setNote(event.target.value)}
                placeholder={copy.notePlaceholder}
                rows={3}
                value={note}
              />
            </label>
            <div className="rounded-md bg-(--atum-sunk) px-3 py-2" data-guest-intro-preview>
              <p className="text-(length:--atum-t-caption) text-(--atum-ink-muted)">{copy.previewLabel}</p>
              <p className="mt-1 text-(length:--atum-t-control) text-(--atum-ink)">
                <span data-guest-intro-prefix>{formatGuestIntroServerPrefix(ownerName)}</span>
                <span className="ms-1.5 text-(length:--atum-t-caption) text-(--atum-ink-faint)">· {copy.previewAuto}</span>
              </p>
              {note.trim() && (
                <p className="mt-1 whitespace-pre-wrap text-(length:--atum-t-control) text-(--atum-ink)" data-guest-intro-preview-note>
                  {note.trim()}
                </p>
              )}
            </div>
            <p className="text-(length:--atum-t-caption) text-(--atum-ink-muted)" data-guest-intro-billing>
              {copy.billing(amount)}
            </p>
            <DialogFooter>
              <Button disabled={submitting} onClick={onClose} type="button" variant="ghost">
                {copy.cancel}
              </Button>
              <Button data-guest-intro-send disabled={submitting || !ready} type="submit">
                {submitting ? copy.sending : copy.send}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  )
}
