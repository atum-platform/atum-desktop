import { type ChangeEvent, type FormEvent, useEffect, useId, useState } from 'react'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'

import type { MatrixCompanyAvatarPhoto } from '../../../shared/matrix-company'
import { matrixCompanyBotCopy } from '../../../shared/matrix-company-bot-copy'
import {
  COMPANY_BOT_DISPLAY_NAME_MAX,
  type CompanyWorkspaceCreateBotInput,
  normalizeCompanyBotHandleInput
} from '../../../shared/matrix-company-bot-profile'
import { matrixProfileMxc } from '../../../shared/matrix-profile'
import { readBundledCompanyBotPresetPhoto } from '../../assets/company-bot-presets'
import { photoCrop, photoPreviewUrl, prepareBitmapPhoto, type PreparedPhoto } from '../assistant-card/photo'
import { focusDialogField, MatrixDialogHeader } from '../dialog-header'

import {
  type CompanyBotPortraitChoice,
  CompanyBotPortraitPicker,
  companyBotPortraitPreview,
  KEEP_PORTRAIT,
  uploadCompanyBotPortrait
} from './company-bot-portrait-picker'
import { useTeamSpaceCopy } from './copy'
import { useTeamSpaceLayoutCopy } from './layout-copy'
import { outcomeText, type TeamSpaceMutate } from './outcome'

export interface CompanyCreationSetup {
  companyId: string
  defaultChannelId?: string
  description?: string
  inviteHandles: string[]
  /** Prepared through the existing square avatar pipeline; persistence needs the platform route noted by the caller. */
  logo?: PreparedPhoto
}

export interface CompanyCreateDialogProps {
  open: boolean
  onClose(): void
  onCreated(setup: CompanyCreationSetup): void
  /** Another change is running or waiting to be retried: nothing else may start. */
  blocked: boolean
  mutate: TeamSpaceMutate
  /** Joining someone else's company belongs under Add company, not beside Invite teammates. */
  onJoinInviteLink?(): void
  /** This session's Matrix media upload (`mxc://` only); without it the bot's portrait is left for settings. */
  uploadAvatar?(photo: MatrixCompanyAvatarPhoto): Promise<string>
}

const STEPS = 5
const BOT_STEP = 1
const handles = (value: string) => [...new Set(value.split(/[,\n]/u).map(item => item.trim()).filter(Boolean))]

/** The optional handle as typed: nothing, a valid `@…_bot`, or the rule it breaks. */
function botHandleInput(value: string): { handle?: string; problem?: 'suffix' | 'invalid' } {
  const typed = value.trim()

  if (!typed) {return {}}

  if (!/_bot$/iu.test(typed)) {return { problem: 'suffix' }}
  const handle = normalizeCompanyBotHandleInput(typed)

  return handle ? { handle } : { problem: 'invalid' }
}

/**
 * One short dialog: name, the company bot (name, `@…_bot` handle, portrait), optional logo, optional description,
 * optional invitations. The bot travels on the one create request (`Atum-Company-Wire: 1.12`) only when the owner
 * named any of it; a handle someone else holds never fails creation: the company is made and the dialog says so.
 */
export function CompanyCreateDialog({ blocked, mutate, onClose, onCreated, onJoinInviteLink, open, uploadAvatar }: CompanyCreateDialogProps) {
  const { company, locale, team } = useTeamSpaceCopy()
  const layout = useTeamSpaceLayoutCopy()
  const bot = matrixCompanyBotCopy(locale)
  const logoInputId = useId()
  const botNameId = useId()
  const botHandleId = useId()
  const botHandleHelpId = useId()
  const [step, setStep] = useState(0)
  const [name, setName] = useState('')
  const [botName, setBotName] = useState('')
  const [botHandle, setBotHandle] = useState('')
  const [botPortrait, setBotPortrait] = useState<CompanyBotPortraitChoice>(KEEP_PORTRAIT)
  const [handleNotice, setHandleNotice] = useState<string>()
  const [logo, setLogo] = useState<PreparedPhoto>()
  const [logoPreview, setLogoPreview] = useState<string>()
  const [logoBusy, setLogoBusy] = useState(false)
  const [logoFailed, setLogoFailed] = useState(false)
  const [description, setDescription] = useState('')
  const [inviteHandles, setInviteHandles] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()

  useEffect(() => {
    if (open) {
      setStep(0)
      setName('')
      setBotName('')
      setBotHandle('')
      setBotPortrait(KEEP_PORTRAIT)
      setHandleNotice(undefined)
      setLogo(undefined)
      setLogoBusy(false)
      setLogoFailed(false)
      setDescription('')
      setInviteHandles('')
      setBusy(false)
      setError(undefined)
    }
  }, [open])

  const displayName = name.trim()
  const handleInput = botHandleInput(botHandle)
  const handleProblem = handleInput.problem === 'suffix' ? bot.handleSuffixRequired : handleInput.problem === 'invalid' ? bot.handleInvalid : undefined

  const chooseLogo = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''

    if (!file) {return}

    setLogoBusy(true)
    setLogoFailed(false)

    try {
      const bitmap = await createImageBitmap(file)
      const prepared = await prepareBitmapPhoto(bitmap, photoCrop(bitmap.width, bitmap.height, { x: 0.5, y: 0.5, zoom: 1 }))
      bitmap.close()
      setLogo(prepared)
      setLogoPreview(photoPreviewUrl(prepared))
    } catch {
      setLogo(undefined)
      setLogoPreview(undefined)
      setLogoFailed(true)
    } finally {
      setLogoBusy(false)
    }
  }

  /** The bot part of the create request: only what the owner set, with the portrait already in Matrix media. */
  const botInput = async (): Promise<CompanyWorkspaceCreateBotInput | undefined> => {
    const chosenName = botName.trim()
    let avatarMxc: string | undefined

    if (botPortrait.kind === 'preset' || botPortrait.kind === 'photo') {
      const upload = uploadAvatar

      if (upload) {
        // A failed portrait upload never blocks creation: the bot starts on its default portrait and settings retries.
        avatarMxc = await uploadCompanyBotPortrait(botPortrait, {
          preset: async id => matrixProfileMxc(await upload(await readBundledCompanyBotPresetPhoto(id))),
          photo: async photo => matrixProfileMxc(await upload(photo))
        }).then(value => value ?? undefined, () => undefined)
      }
    }

    const input: CompanyWorkspaceCreateBotInput = {
      ...(chosenName ? { displayName: chosenName } : {}),
      ...(handleInput.handle ? { handle: handleInput.handle } : {}),
      ...(avatarMxc ? { avatarMxc } : {})
    }

    return Object.keys(input).length > 0 ? input : undefined
  }

  const finish = async (invites = inviteHandles) => {
    if (!displayName || busy || blocked || logoBusy || handleProblem) {return}

    setBusy(true)
    setError(undefined)

    const botRequest = await botInput()

    const outcome = await mutate({
      action: 'create',
      requestId: globalThis.crypto.randomUUID(),
      displayName,
      ...(botRequest ? { bot: botRequest } : {})
    })

    setBusy(false)

    if (!outcome) {return}

    if (outcome.ok) {
      if ('company' in outcome.value && 'members' in outcome.value) {
        onCreated({
          companyId: outcome.value.company.id,
          ...('defaultChannelId' in outcome.value && outcome.value.defaultChannelId
            ? { defaultChannelId: outcome.value.defaultChannelId }
            : {}),
          ...(description.trim() ? { description: description.trim() } : {}),
          inviteHandles: handles(invites),
          ...(logo ? { logo } : {})
        })

        const created = 'bot' in outcome.value ? outcome.value.bot : undefined

        // Made, but the handle was taken: say so, and the owner picks another in the bot's settings later.
        if (botRequest?.handle && created && created.handle === null && created.handleStatus === 'unavailable') {
          setHandleNotice(bot.createHandleUnavailableNotice(botRequest.handle))

          return
        }

        onClose()
      }

      return
    }

    // Made, but the answer was lost: the workspace keeps the exact create request and offers Retry.
    if (outcome.uncertain) {
      onClose()

      return
    }

    setError(outcomeText(outcome, team, company))
  }

  const next = () => {
    if (step === 0 && !displayName) {return}

    if (step === BOT_STEP && handleProblem) {return}
    setError(undefined)
    setStep(value => Math.min(STEPS - 1, value + 1))
  }

  const skip = () => {
    if (step === BOT_STEP) {
      setBotName('')
      setBotHandle('')
      setBotPortrait(KEEP_PORTRAIT)
    } else if (step === 2) {
      setLogo(undefined)
      setLogoPreview(undefined)
    } else if (step === 3) {
      setDescription('')
    } else if (step === 4) {
      setInviteHandles('')
      void finish('')

      return
    }

    // Skipping always leaves the step valid, so move on directly (the handle just cleared).
    setError(undefined)
    setStep(value => Math.min(STEPS - 1, value + 1))
  }

  const heading = [company.newCompany, bot.createStepTitle, layout.logoTitle, layout.descriptionTitle, layout.inviteTitle][step]!
  const body = [company.emptyBody, bot.createStepHelper(displayName), layout.logoBody, layout.descriptionBody, layout.inviteBody][step]!
  const portraitPreview = companyBotPortraitPreview(botPortrait)

  if (handleNotice) {
    return (
      <Dialog onOpenChange={nextOpen => !nextOpen && onClose()} open={open}>
        <DialogContent aria-describedby={undefined} className="atum-sheet max-w-md" data-company-create-bot-notice
          data-matrix-company-create showCloseButton={false}>
          <MatrixDialogHeader title={company.newCompany} />
          <p className="text-sm text-(--atum-ink)" role="status">{handleNotice}</p>
          <DialogFooter>
            <Button onClick={onClose} type="button">{company.close}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    )
  }

  return (
    <Dialog onOpenChange={nextOpen => !nextOpen && !busy && !logoBusy && onClose()} open={open}>
      <DialogContent
        aria-describedby={undefined}
        className="atum-sheet max-w-md"
        data-company-create-step={step + 1}
        data-matrix-company-create
        onOpenAutoFocus={focusDialogField}
        showCloseButton={false}
      >
        <div className="text-(length:--atum-t-caption) text-(--atum-ink-muted)">{layout.creationStep(`${step + 1}/${STEPS}`)}</div>
        <MatrixDialogHeader description={body} title={heading} />
        <form className="grid gap-4" onSubmit={(event: FormEvent) => {
          event.preventDefault()

          if (step === STEPS - 1) {void finish()} else {next()}
        }}>
          {step === 0 && (
            <label className="grid gap-1 text-sm">
              <span className="text-(--atum-ink-muted)">{company.companyName}</span>
              <Input autoFocus disabled={busy} onChange={event => setName(event.target.value)} value={name} />
            </label>
          )}
          {step === BOT_STEP && (
            <div className="grid gap-4" data-company-create-bot>
              <div className="flex items-center gap-3">
                {portraitPreview && <img alt="" className="atum-avatar size-14 shrink-0 rounded-full object-cover" data-company-create-bot-preview src={portraitPreview} />}
                <label className="grid min-w-0 flex-1 gap-1 text-sm" htmlFor={botNameId}>
                  <span className="text-(--atum-ink-muted)">{bot.createNameLabel}</span>
                  <Input autoFocus data-company-create-bot-name disabled={busy} id={botNameId} maxLength={COMPANY_BOT_DISPLAY_NAME_MAX}
                    onChange={event => setBotName(event.target.value)} placeholder={bot.createNamePlaceholder} value={botName} />
                </label>
              </div>
              <div className="grid gap-1 text-sm">
                <label className="text-(--atum-ink-muted)" htmlFor={botHandleId}>{bot.createHandleLabel}</label>
                <Input aria-describedby={botHandleHelpId} aria-invalid={Boolean(handleProblem) || undefined} autoCapitalize="off"
                  data-company-create-bot-handle disabled={busy} id={botHandleId} maxLength={33}
                  onChange={event => setBotHandle(event.target.value)} placeholder={bot.createHandlePlaceholder} spellCheck={false} value={botHandle} />
                <span className={handleProblem ? 'text-(length:--atum-t-caption) text-destructive' : 'text-(length:--atum-t-caption) text-(--atum-ink-muted)'}
                  data-company-create-bot-handle-help id={botHandleHelpId}>
                  {handleProblem ?? bot.createHandleHelper}
                </span>
              </div>
              <CompanyBotPortraitPicker copy={bot} disabled={busy} onChange={setBotPortrait} value={botPortrait} />
            </div>
          )}
          {step === 2 && (
            <div className="grid justify-items-start gap-3">
              {logoPreview && <img alt="" className="atum-avatar size-24 object-cover" src={logoPreview} />}
              <input accept="image/jpeg,image/png,image/webp" className="sr-only" disabled={logoBusy || busy}
                id={logoInputId} onChange={event => void chooseLogo(event)} type="file" />
              <Button asChild disabled={logoBusy || busy} variant="secondary">
                <label htmlFor={logoInputId}>{logoBusy ? team.working : logoPreview ? layout.replaceLogo : layout.chooseLogo}</label>
              </Button>
              {logoFailed && <p className="text-sm text-destructive" role="alert">{layout.logoFailed}</p>}
            </div>
          )}
          {step === 3 && (
            <Input autoFocus disabled={busy} maxLength={250} onChange={event => setDescription(event.target.value)}
              placeholder={layout.descriptionPlaceholder} value={description} />
          )}
          {step === 4 && (
            <Input autoFocus disabled={busy} onChange={event => setInviteHandles(event.target.value)}
              placeholder={layout.invitePlaceholder} value={inviteHandles} />
          )}
          {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
          <DialogFooter>
            <Button disabled={busy || logoBusy} onClick={step === 0 ? onClose : () => setStep(value => value - 1)}
              type="button" variant="ghost">
              {step === 0 ? company.cancel : layout.back}
            </Button>
            {step === 0 && onJoinInviteLink && (
              <Button
                disabled={busy || logoBusy}
                onClick={() => {
                  onClose()
                  onJoinInviteLink()
                }}
                type="button"
                variant="text"
              >
                {layout.joinWithInviteLink}
              </Button>
            )}
            {step > 0 && <Button disabled={busy || logoBusy} onClick={skip} type="button" variant="text">{layout.skip}</Button>}
            <Button disabled={busy || logoBusy || blocked || (step === 0 && !displayName) || (step === BOT_STEP && Boolean(handleProblem))} type="submit">
              {busy ? team.working : step === STEPS - 1 ? layout.finish : layout.next}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
