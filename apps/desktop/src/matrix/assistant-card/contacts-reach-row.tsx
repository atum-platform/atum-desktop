import { useEffect, useRef, useState } from 'react'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { NoticeBand } from '@/components/ui/error-state'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { ChevronRight, Users } from '@/lib/icons'

import type { MatrixAgentView, MatrixSnapshot } from '../../../shared/matrix'
import {
  ASSISTANT_REACH_CONTACT_MONTHLY_MICRO_USD_MAX,
  ASSISTANT_REACH_MONTHLY_BUDGET_MICRO_USD_MAX,
  type AssistantReachFailure,
  type AssistantReachPolicy,
  formatAssistantReachMicroUsd,
  parseAssistantReachDollars
} from '../../../shared/matrix-assistant-reach'
import {
  assistantReachAccountKey,
  reachAgentPrincipal,
  useAssistantReach,
  type UseAssistantReach,
  useAssistantReachBlocks
} from '../assistant-reach-store'
import {
  type ContactsDiscoveryReachCopy,
  formatReachCopy,
  useContactsDiscoveryReachCopy
} from '../contacts-discovery-reach-copy'
import { UnblockFromAssistantDialog } from '../contacts/assistant-access-section'
import { usePersonalContactsCopy } from '../contacts/copy'
import { knownPeople } from '../people'

import { RowGlyph } from './row-glyph'

/**
 * D2 "Let saved contacts message my assistant" (`REQ-BOT-COMMS-SETTINGS-AND-CONTACTS-DEFAULT-01`,
 * plan §6.1–§6.9, OD-2/OD-6/OD-7), on the assistant card.
 *
 * Contacts-only ON by default (capped at US$0.50/contact and US$10/month), while always honoring whatever
 * `contactsReach` / `audienceMode` the server returns during rollout. Turning it on always goes through a
 * confirmation that shows the per-contact limit, the monthly total, prepaid-Protons-only billing, the Keep
 * requirement for invitation contacts, friends-style answers, and that saved people can tell they are saved;
 * turning it off goes through its own confirmation. Nothing is written without confirmation.
 * A failed read shows the locked read-error banner, never a guessed state; a Shell without reach shows nothing.
 */
export function ContactsReachRow({ agent, snapshot }: { agent: MatrixAgentView; snapshot: MatrixSnapshot }) {
  const assistantId = reachAgentPrincipal(agent)
  const reach = useAssistantReach(snapshot, assistantId)
  const copy = useContactsDiscoveryReachCopy()
  const [open, setOpen] = useState(false)
  const view = reach.view

  if (view.status === 'idle' || view.status === 'hidden' || view.status === 'loading') {
    return null
  }

  if (view.status === 'error') {
    return (
      <NoticeBand data-contacts-reach-read-error role="alert" tone="failure">
        <span>{copy.reachReadErrorBanner}</span>
      </NoticeBand>
    )
  }

  const value = view.policy.contactsReach
    ? formatReachCopy(
        copy.reachToggleSubtitleOn,
        formatAssistantReachMicroUsd(view.policy.contactMonthlyMicroUsd),
        formatAssistantReachMicroUsd(view.policy.contactsMonthlyBudgetMicroUsd)
      )
    : copy.reachToggleSubtitleOff

  return (
    <>
      <button
        aria-expanded={open}
        className="atum-settings-row atum-settings-link"
        data-assistant-card-contacts-reach={view.status}
        onClick={() => setOpen(current => !current)}
        type="button"
      >
        <RowGlyph icon={Users} />
        <span className="atum-settings-row-title min-w-0 flex-1">{copy.reachSectionTitle}</span>
        <span className="atum-card-row-value truncate" data-contacts-reach-value={String(view.policy.contactsReach)}>
          {value}
        </span>
        <ChevronRight aria-hidden className="atum-settings-chevron" data-open={open || undefined} />
      </button>
      {open && (
        <div className="space-y-2 px-3.5 pb-3" data-contacts-reach-panel={view.status}>
          <ReachPanel
            assistantId={assistantId}
            copy={copy}
            key={JSON.stringify([assistantReachAccountKey(snapshot), assistantId ?? ''])}
            policy={view.policy}
            reach={reach}
            snapshot={snapshot}
          />
        </div>
      )}
    </>
  )
}

function failureText(copy: ContactsDiscoveryReachCopy, failure: AssistantReachFailure): string {
  switch (failure.code) {
    case 'funding_required':
      return copy.reachErrorFundingRequired

    case 'payment_selection_required':
      return copy.reachErrorPaymentSelectionRequired

    case 'assistant_not_ready':
      return copy.reachErrorAssistantNotReady

    case 'budget_below_allocated':
      return failure.allocatedMicroUsd === undefined
        ? copy.reachErrorUnavailable
        : formatReachCopy(copy.reachErrorBudgetBelowAllocated, formatAssistantReachMicroUsd(failure.allocatedMicroUsd))

    default:
      return copy.reachErrorUnavailable
  }
}

type Pending = 'on' | 'off' | 'limits' | null

function displayNameFor(snapshot: MatrixSnapshot, visitorMxid: string): string {
  const known = knownPeople(snapshot).find(person => person.userId === visitorMxid)?.name?.trim()

  if (known) {
    return known
  }

  const member = (snapshot.members ?? []).find(entry => entry.userId === visitorMxid)?.name?.trim()

  return member || visitorMxid
}

function ReachPanel({
  assistantId,
  copy,
  policy,
  reach,
  snapshot
}: {
  assistantId: string | undefined
  copy: ContactsDiscoveryReachCopy
  policy: AssistantReachPolicy
  reach: UseAssistantReach
  snapshot: MatrixSnapshot
}) {
  const contacts = usePersonalContactsCopy()
  const blocks = useAssistantReachBlocks(snapshot, assistantId)
  const [confirm, setConfirm] = useState<'on' | 'off' | null>(null)
  const [pending, setPending] = useState<Pending>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const [capText, setCapText] = useState(() => dollars(policy.contactMonthlyMicroUsd))
  const [budgetText, setBudgetText] = useState(() => dollars(policy.contactsMonthlyBudgetMicroUsd))
  const [limitsError, setLimitsError] = useState<string | null>(null)
  const [unblockTarget, setUnblockTarget] = useState<{ visitorMxid: string; name: string } | null>(null)
  const [unblockDone, setUnblockDone] = useState<{ visitorMxid: string; name: string } | null>(null)
  const mounted = useRef(true)
  const ready = snapshot.state === 'ready'

  useEffect(() => {
    mounted.current = true

    return () => {
      mounted.current = false
    }
  }, [])

  // A new stored policy (another device, a refresh) replaces the fields the owner has not saved.
  useEffect(() => {
    setCapText(dollars(policy.contactMonthlyMicroUsd))
    setBudgetText(dollars(policy.contactsMonthlyBudgetMicroUsd))
  }, [policy.revision, policy.contactMonthlyMicroUsd, policy.contactsMonthlyBudgetMicroUsd])

  const capValid = parseAssistantReachDollars(capText, ASSISTANT_REACH_CONTACT_MONTHLY_MICRO_USD_MAX) !== undefined
  const budgetValid = parseAssistantReachDollars(budgetText, ASSISTANT_REACH_MONTHLY_BUDGET_MICRO_USD_MAX) !== undefined
  const cap = formatAssistantReachMicroUsd(policy.contactMonthlyMicroUsd)
  const budget = formatAssistantReachMicroUsd(policy.contactsMonthlyBudgetMicroUsd)

  const write = async (kind: Exclude<Pending, null>, contactsReach: boolean, limits?: { cap: number; budget: number }) => {
    if (!ready || pending) {
      return
    }

    setPending(kind)
    setFailure(null)

    const result = await reach.update({
      expectedRevision: policy.revision,
      // `only_me` with reach on is refused (plan §6.1): "saved contacts" is the `friends` audience.
      audienceMode: contactsReach && policy.audienceMode === 'only_me' ? 'friends' : policy.audienceMode,
      contactsReach,
      contactMonthlyMicroUsd: limits?.cap ?? policy.contactMonthlyMicroUsd,
      contactsMonthlyBudgetMicroUsd: limits?.budget ?? policy.contactsMonthlyBudgetMicroUsd
    })

    if (!mounted.current) {
      return
    }

    setPending(null)

    if (result.ok) {
      setConfirm(null)
    } else {
      setFailure(failureText(copy, result))
    }
  }

  const saveLimits = () => {
    const nextCap = parseAssistantReachDollars(capText, ASSISTANT_REACH_CONTACT_MONTHLY_MICRO_USD_MAX)
    const nextBudget = parseAssistantReachDollars(budgetText, ASSISTANT_REACH_MONTHLY_BUDGET_MICRO_USD_MAX)

    if (nextCap === undefined || nextBudget === undefined) {
      return
    }

    if (nextCap > nextBudget) {
      setLimitsError(copy.reachErrorCapAboveBudget)

      return
    }

    setLimitsError(null)
    void write('limits', true, { cap: nextCap, budget: nextBudget })
  }

  const activeUnblockEntry =
    unblockTarget && blocks.view.status === 'ready'
      ? blocks.view.blocks.find(entry => entry.visitorMxid === unblockTarget.visitorMxid)
      : undefined

  useEffect(() => {
    if (blocks.view.status !== 'ready') {
      setUnblockTarget(null)
      setUnblockDone(null)
    } else if (unblockDone && blocks.view.blocks.some(entry => entry.visitorMxid === unblockDone.visitorMxid)) {
      setUnblockDone(null)
    }
  }, [blocks.view, unblockDone])

  return (
    <div className="space-y-2" data-contacts-reach-state={policy.contactsReach ? 'on' : 'off'}>
      <label className="flex items-start gap-3">
        <span className="min-w-0 flex-1">
          <span className="block text-(length:--atum-t-control) text-(--atum-ink)">{copy.reachToggleTitle}</span>
          <span className="block text-(length:--atum-t-caption) text-(--atum-ink-muted)" data-contacts-reach-subtitle>
            {policy.contactsReach ? formatReachCopy(copy.reachToggleSubtitleOn, cap, budget) : copy.reachToggleSubtitleOff}
          </span>
        </span>
        <Switch
          aria-busy={pending !== null || undefined}
          aria-label={copy.reachToggleTitle}
          checked={policy.contactsReach}
          data-contacts-reach-toggle
          disabled={!ready || pending !== null}
          onCheckedChange={next => {
            setFailure(null)
            setConfirm(next ? 'on' : 'off')
          }}
        />
      </label>
      <p className="text-(length:--atum-t-caption) text-(--atum-ink-muted)" data-contacts-reach-defaults>
        {copy.reachDefaultsNote}
      </p>
      <p className="text-(length:--atum-t-caption) text-(--atum-ink-muted)" data-contacts-reach-blocklist-summary>
        {copy.reachBlocklistSummary}
      </p>
      <p className="text-(length:--atum-t-caption) text-(--atum-ink-muted)" data-contacts-reach-keep-note>
        {copy.reachConfirmInviteKeepLine}
      </p>
      {failure && confirm === null && (
        <NoticeBand data-contacts-reach-error role="alert" tone="failure">
          <span>{failure}</span>
        </NoticeBand>
      )}
      {policy.contactsReach && (
        <form
          className="space-y-2"
          data-contacts-reach-limits
          noValidate
          onSubmit={event => {
            event.preventDefault()
            saveLimits()
          }}
        >
          <label className="block space-y-1">
            <span className="block text-(length:--atum-t-caption) text-(--atum-ink-muted)">{copy.reachPerContactCapLabel}</span>
            <Input
              aria-invalid={capValid ? undefined : true}
              aria-label={copy.reachPerContactCapLabel}
              data-contacts-reach-cap
              disabled={pending !== null}
              inputMode="decimal"
              onChange={event => setCapText(event.target.value)}
              value={capText}
            />
          </label>
          <label className="block space-y-1">
            <span className="block text-(length:--atum-t-caption) text-(--atum-ink-muted)">{copy.reachMonthlyBudgetLabel}</span>
            <Input
              aria-invalid={budgetValid ? undefined : true}
              aria-label={copy.reachMonthlyBudgetLabel}
              data-contacts-reach-budget
              disabled={pending !== null}
              inputMode="decimal"
              onChange={event => setBudgetText(event.target.value)}
              value={budgetText}
            />
          </label>
          {limitsError && (
            <p className="text-(length:--atum-t-caption) text-(--atum-danger)" data-contacts-reach-limits-error role="alert">
              {limitsError}
            </p>
          )}
          <p className="text-(length:--atum-t-caption) text-(--atum-ink-muted)" data-contacts-reach-usage>
            {formatReachCopy(copy.reachMonthlyUsageSummary, formatAssistantReachMicroUsd(policy.contactsAllocatedMicroUsd), budget)}
          </p>
          <p className="text-(length:--atum-t-caption) text-(--atum-ink-muted)" data-contacts-reach-spend>
            {formatReachCopy(copy.reachMonthlySpendDetail, formatAssistantReachMicroUsd(policy.contactsSpendMicroUsd), budget)}
          </p>
          <p className="text-(length:--atum-t-caption) text-(--atum-ink-muted)" data-contacts-reach-non-recycling>
            {copy.reachNonRecyclingNote}
          </p>
          <Button
            data-contacts-reach-save
            disabled={!ready || pending !== null || !capValid || !budgetValid}
            size="sm"
            type="submit"
            variant="secondary"
          >
            {pending === 'limits' ? copy.reachSavingAction : copy.reachSaveChangesAction}
          </Button>
        </form>
      )}
      {blocks.view.status === 'error' && (
        <NoticeBand data-contacts-reach-blocks-error role="alert" tone="failure">
          <span>{copy.reachReadErrorBanner}</span>
        </NoticeBand>
      )}
      {blocks.view.status === 'ready' && blocks.view.blocks.length > 0 && (
        <div className="space-y-1.5 pt-1" data-contacts-reach-blocks>
          <p className="text-(length:--atum-t-caption) font-medium text-(--atum-ink-muted)">
            {copy.personCardReachBlockedBadge}
          </p>
          <ul className="space-y-1">
            {blocks.view.blocks.map(entry => {
              const label = displayNameFor(snapshot, entry.visitorMxid)

              return (
                <li
                  className="flex items-center gap-2 rounded-(--atum-r-row) px-2 py-1"
                  data-contacts-reach-block-row={entry.visitorMxid}
                  data-contacts-reach-block-scope={entry.blockAllAssistants ? 'all' : 'assistant'}
                  key={entry.visitorMxid}
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-(length:--atum-t-control) text-(--atum-ink)">{label}</span>
                    {entry.blockAllAssistants && (
                      <span
                        className="block truncate text-(length:--atum-t-caption) text-(--atum-ink-muted)"
                        data-contacts-reach-block-all
                      >
                        {formatReachCopy(copy.blockAllSuccessToast, label)}
                      </span>
                    )}
                  </span>
                  <Button
                    data-contacts-reach-unblock={entry.visitorMxid}
                    disabled={!ready}
                    onClick={() => {
                      setUnblockDone(null)
                      setUnblockTarget({ visitorMxid: entry.visitorMxid, name: label })
                    }}
                    size="sm"
                    type="button"
                    variant="secondary"
                  >
                    {copy.personCardUnblockAction}
                  </Button>
                </li>
              )
            })}
          </ul>
        </div>
      )}
      {unblockDone && (
        <p className="text-(length:--atum-t-caption) text-(--atum-ink-muted)" data-contacts-reach-unblock-done role="status">
          {formatReachCopy(copy.unblockSuccessToast, unblockDone.name)}
        </p>
      )}
      {unblockTarget && assistantId && blocks.view.status === 'ready' && (
        <UnblockFromAssistantDialog
          assistantId={assistantId}
          blockAllAssistants={activeUnblockEntry?.blockAllAssistants}
          copy={copy}
          name={unblockTarget.name}
          onClose={() => setUnblockTarget(null)}
          onUnblocked={() => setUnblockDone(unblockTarget)}
          snapshot={snapshot}
          userId={unblockTarget.visitorMxid}
        />
      )}
      {confirm === 'on' && (
        <Dialog onOpenChange={next => !next && pending === null && setConfirm(null)} open>
          <DialogContent className="z-[150] max-w-lg" data-contacts-reach-confirm="on" overlayClassName="z-[140]">
            <DialogHeader>
              <DialogTitle>{copy.reachConfirmTitle}</DialogTitle>
              <DialogDescription data-contacts-reach-confirm-budget>
                {formatReachCopy(copy.reachConfirmBudgetLine, cap, budget)}
              </DialogDescription>
            </DialogHeader>
            <ul className="list-disc space-y-1.5 ps-5 text-(length:--atum-t-control) text-(--atum-ink)">
              <li data-contacts-reach-confirm-billing>{copy.reachConfirmBillingLine}</li>
              <li data-contacts-reach-confirm-friends>{copy.reachConfirmFriendsLine}</li>
              <li data-contacts-reach-confirm-keep>{copy.reachConfirmInviteKeepLine}</li>
              <li data-contacts-reach-confirm-visibility>{copy.reachConfirmVisibilityLine}</li>
            </ul>
            {failure && (
              <NoticeBand data-contacts-reach-error role="alert" tone="failure">
                <span>{failure}</span>
              </NoticeBand>
            )}
            <DialogFooter>
              <Button disabled={pending !== null} onClick={() => setConfirm(null)} type="button" variant="ghost">
                {contacts.cancelAction}
              </Button>
              <Button data-contacts-reach-confirm-action disabled={!ready || pending !== null} onClick={() => void write('on', true)} type="button">
                {pending === 'on' ? copy.reachTurningOnAction : copy.reachConfirmAction}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
      {confirm === 'off' && (
        <Dialog onOpenChange={next => !next && pending === null && setConfirm(null)} open>
          <DialogContent className="z-[150] max-w-md" data-contacts-reach-confirm="off" overlayClassName="z-[140]">
            <DialogHeader>
              <DialogTitle>{copy.reachTurnOffConfirmTitle}</DialogTitle>
              <DialogDescription>{copy.reachTurnOffConfirmBody}</DialogDescription>
            </DialogHeader>
            {failure && (
              <NoticeBand data-contacts-reach-error role="alert" tone="failure">
                <span>{failure}</span>
              </NoticeBand>
            )}
            <DialogFooter>
              <Button disabled={pending !== null} onClick={() => setConfirm(null)} type="button" variant="ghost">
                {contacts.cancelAction}
              </Button>
              <Button
                data-contacts-reach-confirm-action
                disabled={!ready || pending !== null}
                onClick={() => void write('off', false)}
                type="button"
                variant="destructive"
              >
                {copy.reachTurnOffConfirmAction}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  )
}

/** `0.50`, `10`: the amount the field starts with, without the currency mark. */
function dollars(micro: number): string {
  return formatAssistantReachMicroUsd(micro).replace(/^US\$/u, '')
}
