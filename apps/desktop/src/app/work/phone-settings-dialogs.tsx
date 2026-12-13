import { useEffect, useId, useRef, useState } from 'react'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  preventCloseButtonAutoFocus
} from '@/components/ui/dialog'
import { NoticeBand } from '@/components/ui/error-state'
import { cn } from '@/lib/utils'

import type { WorkPhoneDirectoryPhone, WorkPhoneProjectSummary } from '../../../shared/matrix-work-phone'

import { formatWorkPhoneCopy, type WorkPhoneSettingsCopy } from './phone-settings-copy'
import { phoneName, spacedDigits } from './phone-settings-model'

/**
 * The phone access dialogs (RD-7 lock §3, §6): pairing with a code comparison, editing a paired phone's access, and
 * the owner's personal-project confirmation. Every one is Desktop's `Dialog`, which holds the app-view overlay token,
 * so a native view never paints over them. Each owns its busy and error beat; the pane owns the bridge calls and
 * passes them in as `on*` functions that reject with a plain, locked sentence.
 */

/**
 * The busy → error beat shared by every dialog. `run` refuses a second call while one is in flight (a double click
 * sends one request), and a result that lands after the dialog closed, reopened, or unmounted is dropped.
 */
function useDialogAction(open: boolean) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const inFlight = useRef(false)
  const session = useRef(0)

  useEffect(() => {
    session.current += 1
    inFlight.current = false
    setBusy(false)
    setError(null)
  }, [open])

  useEffect(
    () => () => {
      session.current += 1
    },
    []
  )

  const run = async (action: () => Promise<void>) => {
    if (inFlight.current) {
      return
    }

    const mine = session.current
    inFlight.current = true
    setBusy(true)
    setError(null)

    try {
      await action()
    } catch (failure) {
      if (session.current === mine) {
        setError(failure instanceof Error ? failure.message : String(failure))
      }
    } finally {
      if (session.current === mine) {
        inFlight.current = false
        setBusy(false)
      }
    }
  }

  return { busy, error, run }
}

interface PermissionChoice {
  decide: boolean
  reply: boolean
}

/** Read (required, locked on), Reply and Approve: three separate choices, each with its locked description. */
function PermissionChoices({
  copy,
  disabled,
  onChange,
  phone,
  value
}: {
  copy: WorkPhoneSettingsCopy
  disabled: boolean
  onChange(next: PermissionChoice): void
  phone: string
  value: PermissionChoice
}) {
  const id = useId()

  const rows: Array<{ checked: boolean; description: string; key: 'decide' | 'read' | 'reply'; label: string }> = [
    { key: 'read', label: copy.permissionReadLabel, description: copy.permissionReadDescription, checked: true },
    { key: 'reply', label: copy.permissionReplyLabel, description: copy.permissionReplyDescription, checked: value.reply },
    { key: 'decide', label: copy.permissionApproveLabel, description: copy.permissionApproveDescription, checked: value.decide }
  ]

  return (
    <ul className="grid gap-2.5" data-work-phone-permissions="">
      {rows.map(row => {
        const required = row.key === 'read'
        const inputId = `${id}-${row.key}`

        return (
          <li className="flex items-start gap-2.5" key={row.key}>
            <Checkbox
              aria-describedby={`${inputId}-description`}
              aria-label={formatWorkPhoneCopy(copy.permissionToggleAccessibilityLabel, { permission: row.label, phone })}
              checked={row.checked}
              className="mt-0.5"
              data-work-phone-permission={row.key}
              disabled={required || disabled}
              id={inputId}
              onCheckedChange={checked => {
                if (row.key !== 'read') {
                  onChange({ ...value, [row.key]: checked === true })
                }
              }}
            />
            <span className="grid gap-0.5">
              <label className="flex items-center gap-1.5 text-xs font-medium text-foreground" htmlFor={inputId}>
                {row.label}
                {required && (
                  <Badge size="xs" variant="muted">
                    {copy.permissionReadRequiredBadge}
                  </Badge>
                )}
              </label>
              <span className="text-xs text-(--ui-text-tertiary)" id={`${inputId}-description`}>
                {row.description}
              </span>
            </span>
          </li>
        )
      })}
    </ul>
  )
}

/** The six digits, large and tabular in two groups of three, read aloud digit by digit. */
function PairingCode({ code, copy }: { code: string; copy: WorkPhoneSettingsCopy }) {
  return (
    <p
      aria-label={formatWorkPhoneCopy(copy.pairModalCodeAccessibilityLabel, { code: spacedDigits(code) })}
      className="flex justify-center gap-4 py-2 font-mono text-[1.75rem] font-semibold tabular-nums tracking-[0.3em] text-foreground"
      data-work-phone-pairing-code={code}
      role="img"
    >
      <span aria-hidden>{code.slice(0, 3)}</span>
      <span aria-hidden>{code.slice(3)}</span>
    </p>
  )
}

/**
 * Pair a phone (§7.2): pick one of the owner's registered phones (or arrive with one chosen), compare the six-digit
 * code shown on both devices, choose Reply and Approve, confirm. The facts sent are exactly the ones the code on
 * screen was computed from: the dialog reads the phone from the live `phones` list every render, so a refreshed
 * directory changes the code shown and the request together, and says so.
 */
export function PairPhoneDialog({
  copy,
  initialPhoneId,
  onClose,
  onConfirm,
  open,
  phones
}: {
  copy: WorkPhoneSettingsCopy
  initialPhoneId?: string
  onClose(): void
  onConfirm(phone: WorkPhoneDirectoryPhone, choice: PermissionChoice): Promise<void>
  open: boolean
  /** The phones that can be paired now: active and not yet paired with this Mac. */
  phones: WorkPhoneDirectoryPhone[]
}) {
  const [selectedId, setSelectedId] = useState<string | undefined>(initialPhoneId)
  const [choice, setChoice] = useState<PermissionChoice>({ reply: false, decide: false })
  const [codeChanged, setCodeChanged] = useState(false)
  const { busy, error, run } = useDialogAction(open)
  const shownCode = useRef<{ code: string | null; phoneId: string } | null>(null)
  const pickerName = useId()

  useEffect(() => {
    if (open) {
      setSelectedId(initialPhoneId)
      setChoice({ reply: false, decide: false })
      setCodeChanged(false)
      shownCode.current = null
    }
  }, [open, initialPhoneId])

  const phone = phones.find(item => item.phoneId === selectedId)
  const name = phone ? phoneName(phone, copy.pairModalPhonePickerLabel) : ''
  const code = phone?.pairingCode ?? null

  useEffect(() => {
    if (!phone) {
      shownCode.current = null

      return
    }

    const previous = shownCode.current

    if (previous && previous.phoneId === phone.phoneId && previous.code !== code) {
      setCodeChanged(true)
    }

    shownCode.current = { phoneId: phone.phoneId, code }
  }, [phone, code])

  const canConfirm = Boolean(phone && code) && !busy

  return (
    <Dialog onOpenChange={value => !value && !busy && onClose()} open={open}>
      <DialogContent className="max-w-md" data-work-phone-pair-dialog="" onOpenAutoFocus={preventCloseButtonAutoFocus}>
        <DialogHeader>
          <DialogTitle>{phone && initialPhoneId ? formatWorkPhoneCopy(copy.pairModalNamedTitle, { phone: name }) : copy.pairModalTitle}</DialogTitle>
          <DialogDescription>
            {phone ? formatWorkPhoneCopy(copy.pairModalCodeInstruction, { phone: name }) : copy.pairModalSelectPhoneHint}
          </DialogDescription>
        </DialogHeader>

        {!initialPhoneId && (
          <fieldset className="grid gap-1.5" disabled={busy}>
            <legend className="mb-1 text-xs font-medium text-foreground">{copy.pairModalPhonePickerLabel}</legend>
            {phones.map(item => (
              <label
                className={cn(
                  'flex cursor-pointer items-center gap-2 rounded-md border border-(--ui-stroke-secondary) px-3 py-2 text-xs',
                  'has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring',
                  item.phoneId === selectedId && 'border-primary bg-primary/5'
                )}
                key={item.phoneId}
              >
                <input
                  checked={item.phoneId === selectedId}
                  className="accent-(--primary)"
                  name={pickerName}
                  onChange={() => setSelectedId(item.phoneId)}
                  type="radio"
                  value={item.phoneId}
                />
                {phoneName(item, copy.pairModalPhonePickerLabel)}
              </label>
            ))}
            {!phone && <span className="text-xs text-(--ui-text-tertiary)">{copy.pairModalPhonePickerPlaceholder}</span>}
          </fieldset>
        )}

        {phone && (
          <section aria-label={copy.pairModalCodeHeading} className="grid gap-2 rounded-md bg-(--ui-bg-quaternary) px-4 py-3">
            <h4 className="text-xs font-medium text-foreground">{copy.pairModalCodeHeading}</h4>
            {code ? <PairingCode code={code} copy={copy} /> : <p className="text-xs text-(--ui-text-tertiary)">{copy.pairModalCodeUnavailable}</p>}
            {code && (
              <p className="text-xs font-medium text-(--ui-text-secondary)" data-work-phone-code-warning="">
                {copy.pairModalCodeWarning}
              </p>
            )}
          </section>
        )}

        {codeChanged && (
          <NoticeBand role="status" tone="notice">
            {copy.errorStateChangedNotice}
          </NoticeBand>
        )}

        {phone && (
          <section className="grid gap-2">
            <h4 className="text-xs font-medium text-foreground">{copy.pairModalPermissionsHeading}</h4>
            <p className="text-xs text-(--ui-text-tertiary)">{copy.pairModalPermissionsHint}</p>
            <PermissionChoices copy={copy} disabled={busy} onChange={setChoice} phone={name} value={choice} />
          </section>
        )}

        {error && <NoticeBand role="alert">{error}</NoticeBand>}

        <DialogFooter>
          <Button disabled={busy} onClick={onClose} type="button" variant="ghost">
            {copy.cancelAction}
          </Button>
          <Button
            data-work-phone-pair-confirm=""
            disabled={!canConfirm}
            onClick={() => {
              if (phone && code) {
                setCodeChanged(false)
                void run(() => onConfirm(phone, choice))
              }
            }}
            type="button"
          >
            {busy ? copy.pairModalConfirmingAction : copy.pairModalConfirmAction}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** Change Reply and Approve for a paired phone (§7.2). Read stays on: removing it is removing the phone. */
export function EditAccessDialog({
  copy,
  grants,
  name,
  onClose,
  onSave,
  open
}: {
  copy: WorkPhoneSettingsCopy
  grants: PermissionChoice
  name: string
  onClose(): void
  onSave(choice: PermissionChoice): Promise<void>
  open: boolean
}) {
  const [choice, setChoice] = useState<PermissionChoice>(grants)
  const { busy, error, run } = useDialogAction(open)
  const { decide, reply } = grants

  useEffect(() => {
    if (open) {
      setChoice({ reply, decide })
    }
  }, [open, reply, decide])

  return (
    <Dialog onOpenChange={value => !value && !busy && onClose()} open={open}>
      <DialogContent className="max-w-md" data-work-phone-edit-dialog="" onOpenAutoFocus={preventCloseButtonAutoFocus}>
        <DialogHeader>
          <DialogTitle>{formatWorkPhoneCopy(copy.editAccessModalTitle, { phone: name })}</DialogTitle>
          <DialogDescription>{formatWorkPhoneCopy(copy.editAccessModalSubtitle, { phone: name })}</DialogDescription>
        </DialogHeader>
        <PermissionChoices copy={copy} disabled={busy} onChange={setChoice} phone={name} value={choice} />
        {error && <NoticeBand role="alert">{error}</NoticeBand>}
        <DialogFooter>
          <Button disabled={busy} onClick={onClose} type="button" variant="ghost">
            {copy.cancelAction}
          </Button>
          <Button data-work-phone-edit-save="" disabled={busy} onClick={() => void run(() => onSave(choice))} type="button">
            {busy ? copy.editAccessSavingAction : copy.editAccessSaveAction}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/**
 * Act 1 (§4): the owner confirms this project, at its current folder, is personal work. Its own dialog and its own
 * words, separate from the phone access switch: confirming never shares the project, and says so before the owner
 * confirms. The confirm button stays off until the owner ticks the statement.
 */
export function AttestProjectDialog({
  copy,
  onClose,
  onConfirm,
  open,
  project
}: {
  copy: WorkPhoneSettingsCopy
  onClose(): void
  onConfirm(): Promise<void>
  open: boolean
  project: Pick<WorkPhoneProjectSummary, 'projectId' | 'title'> | null
}) {
  const [acknowledged, setAcknowledged] = useState(false)
  const { busy, error, run } = useDialogAction(open)
  const checkboxId = useId()

  useEffect(() => {
    if (open) {
      setAcknowledged(false)
    }
  }, [open, project?.projectId])

  const title = project?.title ?? ''

  return (
    <Dialog onOpenChange={value => !value && !busy && onClose()} open={open}>
      <DialogContent className="max-w-md" data-work-phone-attest-dialog="" onOpenAutoFocus={preventCloseButtonAutoFocus}>
        <DialogHeader>
          <DialogTitle>{project ? formatWorkPhoneCopy(copy.attestModalNamedTitle, { project: title }) : copy.attestModalTitle}</DialogTitle>
          <DialogDescription>{formatWorkPhoneCopy(copy.attestModalBody, { project: title })}</DialogDescription>
        </DialogHeader>
        <NoticeBand data-work-phone-attest-separate-step="" tone="notice">
          {copy.attestModalSeparateStepNote}
        </NoticeBand>
        <ul className="grid list-disc gap-1.5 pl-4 text-xs text-(--ui-text-secondary)">
          <li>{copy.attestModalFolderNote}</li>
          <li>{copy.attestModalOrgPriorityNote}</li>
        </ul>
        <div className="flex items-start gap-2.5">
          <Checkbox
            checked={acknowledged}
            className="mt-0.5"
            disabled={busy}
            id={checkboxId}
            onCheckedChange={checked => setAcknowledged(checked === true)}
          />
          <label className="text-xs font-medium text-foreground" htmlFor={checkboxId}>
            {formatWorkPhoneCopy(copy.attestModalCheckboxLabel, { project: title })}
          </label>
        </div>
        {error && <NoticeBand role="alert">{error}</NoticeBand>}
        <DialogFooter>
          <Button disabled={busy} onClick={onClose} type="button" variant="ghost">
            {copy.cancelAction}
          </Button>
          <Button
            data-work-phone-attest-confirm=""
            disabled={!acknowledged || busy || !project}
            onClick={() => void run(onConfirm)}
            type="button"
          >
            {busy ? copy.attestModalConfirmingAction : copy.attestModalConfirmAction}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
