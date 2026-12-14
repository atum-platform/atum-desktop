import { useEffect, useId, useRef, useState } from 'react'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Loader } from '@/components/ui/loader'
import { Textarea } from '@/components/ui/textarea'
import { managedModelAccessLabel, parseManagedModelAccessAlias } from '@/lib/atum-managed-model-access'

import type { MatrixCompanyBotCopy } from '../../../shared/matrix-company-bot-copy'
import {
  COMPANY_BOT_DISPLAY_NAME_MAX,
  type CompanyBotProfileErrorOutcome,
  type CompanyBotProfileView,
  type CompanyBotProfileViewOwner,
  type MatrixCompanyBotProfileBridge,
  type MatrixCompanyBotProfileUpdatePayload,
  normalizeCompanyBotHandleInput
} from '../../../shared/matrix-company-bot-profile'
import { type MatrixModelId, matrixModelName } from '../../../shared/matrix-models'

import { CompanyBotAvatar } from './company-bot-avatar'
import {
  type CompanyBotPortraitChoice,
  CompanyBotPortraitNotMxcError,
  CompanyBotPortraitPicker,
  companyBotPortraitPreview,
  KEEP_PORTRAIT,
  uploadCompanyBotPortrait
} from './company-bot-portrait-picker'
import {
  $companyBots,
  companyBotBridge,
  companyBotErrorText,
  companyBotIdentity,
  loadCompanyBotProfile,
  putCompanyBotProfile,
  useCompanyBot
} from './company-bot-store'
import { useTeamSpaceCopy } from './copy'
import { teamSpaceKey } from './keys'

export interface CompanyBotSettingsProps {
  accountKey: string
  companyId: string
  /** Tests inject the preload bridge; the window's own is used otherwise. */
  bridge?: MatrixCompanyBotProfileBridge
}

/** The company bot's profile in Team Space settings: every member reads it; only the owner edits it. */
export function CompanyBotSettings(props: CompanyBotSettingsProps) {
  // A different account or company is a different editor: no draft, check or notice crosses it.
  return <CompanyBotSettingsPane key={teamSpaceKey(props.accountKey, props.companyId)} {...props} />
}

export function companyBotStateLine(copy: MatrixCompanyBotCopy, profile: CompanyBotProfileView, name: string): string | undefined {
  if (!profile.enabled || profile.agentState === 'paused') {return copy.statePaused(name)}

  switch (profile.agentState) {
    case 'preparing':
      return copy.stateSettingUp(name)

    case 'attention':
      return copy.stateAttention(name)

    case 'not_provisioned':
      return copy.stateNotProvisioned(name)

    default:
      return undefined
  }
}

/** The model as people read it: its plain name, never an internal alias. */
export function companyBotModelText(copy: MatrixCompanyBotCopy, modelAlias: string): string {
  const managed = parseManagedModelAccessAlias(modelAlias)

  return managed
    ? managedModelAccessLabel(managed)
    : matrixModelName(modelAlias as MatrixModelId) ?? copy.modelManagedByAtum
}

function CompanyBotSettingsPane({ accountKey, bridge: injected, companyId }: CompanyBotSettingsProps) {
  const bot = useCompanyBot(accountKey, companyId)
  const { company } = useTeamSpaceCopy()
  const { copy, row } = bot
  const profile = row?.profile
  const bridge = injected ?? companyBotBridge()
  // A cached owner may have handed over the workspace since the sidebar read it.
  const [checkingOwner, setCheckingOwner] = useState(Boolean(bridge && profile?.canEdit))

  useEffect(() => {
    if (!bridge) {return}
    const force = $companyBots.get()[teamSpaceKey(accountKey, companyId)]?.status !== 'loading'
    void loadCompanyBotProfile(accountKey, companyId, { bridge, force, revalidate: true }).then(() => setCheckingOwner(false))
  }, [accountKey, companyId, bridge])

  if (!profile || checkingOwner) {
    return (
      <section className="grid gap-3" data-company-bot-settings data-company-bot-settings-state={row?.status ?? 'loading'}>
        {row?.status === 'error' ? (
          <div className="grid justify-items-start gap-2">
            <p className="text-sm text-destructive" role="alert">{companyBotErrorText(copy, row.outcome)}</p>
            <Button data-company-bot-retry onClick={() => void loadCompanyBotProfile(accountKey, companyId, { force: true, ...(injected ? { bridge: injected } : {}) })}
              size="sm" variant="secondary">
              {company.retry}
            </Button>
          </div>
        ) : (
          <Loader className="size-5" label={company.loading} />
        )}
      </section>
    )
  }

  return profile.canEdit && bridge
    ? <OwnerEditor accountKey={accountKey} bot={bot} bridge={bridge} profile={profile} />
    : <ReadOnlyProfile bot={bot} profile={profile} />
}

type Bot = ReturnType<typeof useCompanyBot>

function ProfileHeader({ bot, previewUrl, profile }: { bot: Bot; previewUrl?: string; profile: CompanyBotProfileView }) {
  const { copy } = bot
  const state = companyBotStateLine(copy, profile, bot.name)

  return (
    <div className="flex min-w-0 items-center gap-3" data-company-bot-profile-header>
      <CompanyBotAvatar agentUserId={profile.agentUserId} avatarMxc={profile.avatarMxc} className="size-14 shrink-0" companyId={profile.companyId}
        localPortrait={bot.localPortrait} name={bot.name} {...(previewUrl ? { previewUrl } : {})} />
      <div className="grid min-w-0 gap-0.5">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <h3 className="min-w-0 truncate text-(length:--atum-t-title) font-semibold text-(--atum-ink)" data-company-bot-name>{bot.name}</h3>
          {!profile.canEdit && (
            <span className="rounded-full bg-(--atum-ink)/6 px-2 py-0.5 text-(length:--atum-t-caption) text-(--atum-ink-muted)" data-company-bot-owner-badge>
              {copy.ownerOnlyReadOnlyBadge}
            </span>
          )}
        </div>
        {bot.handle && (
          <span className="truncate text-sm text-(--atum-ink-muted)" data-company-bot-handle data-company-bot-handle-state={profile.handleState}>
            @{bot.handle}
          </span>
        )}
        {state && <span className="text-sm text-(--atum-ink-muted)" data-company-bot-state={profile.agentState}>{state}</span>}
      </div>
    </div>
  )
}

function ModelLine({ copy, profile }: { copy: MatrixCompanyBotCopy; profile: CompanyBotProfileView }) {
  return (
    <dl className="flex gap-2 text-sm" data-company-bot-model>
      <dt className="text-(--atum-ink-muted)">{copy.modelLabel}</dt>
      <dd className="text-(--atum-ink)">{companyBotModelText(copy, profile.modelAlias)}</dd>
    </dl>
  )
}

function ReadOnlyProfile({ bot, profile }: { bot: Bot; profile: CompanyBotProfileView }) {
  const { copy } = bot

  return (
    <section className="grid gap-3" data-company-bot-settings data-company-bot-settings-state="read-only">
      <ProfileHeader bot={bot} profile={profile} />
      {profile.handleState === 'pending' && profile.handle && (
        <p className="text-sm text-(--atum-ink-muted)" data-company-bot-handle-pending>{copy.handlePendingNotice(profile.handle)}</p>
      )}
      <ModelLine copy={copy} profile={profile} />
      <p className="text-sm text-(--atum-ink-muted)" data-company-bot-owner-only>{copy.ownerOnlyEditNotice}</p>
    </section>
  )
}

interface Draft {
  name?: string
  soul?: string
  portrait: CompanyBotPortraitChoice
}

type SaveState =
  | { kind: 'idle' }
  | { kind: 'saving' }
  | { kind: 'saved' }
  | { kind: 'conflict' }
  | { kind: 'error'; text: string }

function OwnerEditor({ accountKey, bot, bridge, profile }: {
  accountKey: string
  bot: Bot
  bridge: MatrixCompanyBotProfileBridge
  profile: CompanyBotProfileViewOwner
}) {
  const { copy } = bot
  const nameId = useId()
  const soulId = useId()
  const soulHintId = useId()
  const [draft, setDraft] = useState<Draft>({ portrait: KEEP_PORTRAIT })
  const [save, setSave] = useState<SaveState>({ kind: 'idle' })
  const uploaded = useRef<{ choice: CompanyBotPortraitChoice; mxc: string | null | undefined } | undefined>(undefined)
  const pendingRequest = useRef<{ id: string; revision: number } | undefined>(undefined)
  const alive = useRef(true)
  const key = teamSpaceKey(accountKey, profile.companyId)
  const identity = companyBotIdentity(accountKey)

  useEffect(() => {
    alive.current = true

    return () => { alive.current = false }
  }, [])

  // A changed draft is a different write: it never replays an earlier request's ID.
  useEffect(() => { pendingRequest.current = undefined }, [draft])

  // Keep only fields the owner changed. A newer read supplies every untouched field.
  const trimmedName = draft.name?.trim()
  const nameChanged = trimmedName !== undefined && trimmedName !== (profile.customDisplayName ?? '')
  const soulChanged = draft.soul !== undefined && draft.soul !== profile.definition.soul
  const dirty = nameChanged || soulChanged || draft.portrait.kind !== 'keep'
  const nameValid = !nameChanged || (trimmedName.length >= 1 && trimmedName.length <= COMPANY_BOT_DISPLAY_NAME_MAX)

  const submit = async (current: CompanyBotProfileViewOwner) => {
    const name = draft.name?.trim()
    const changedName = name !== undefined && name !== (current.customDisplayName ?? '')
    const soul = draft.soul
    const changedSoul = soul !== undefined && soul !== current.definition.soul

    setSave({ kind: 'saving' })
    let avatarMxc: string | null | undefined

    try {
      avatarMxc = uploaded.current?.choice === draft.portrait
        ? uploaded.current.mxc
        : await uploadCompanyBotPortrait(accountKey, draft.portrait, {
            preset: async id => {
              const result = await bridge.uploadCompanyBotPresetAvatar(current.companyId, id, identity)

              return result.outcome === 'ok' ? result.avatarMxc : null
            },
            photo: async photo => {
              const result = await bridge.uploadCompanyBotAvatarFile(current.companyId, photo, identity)

              return result.outcome === 'ok' ? result.avatarMxc : null
            }
          })
      uploaded.current = { choice: draft.portrait, mxc: avatarMxc }
    } catch (error) {
      if (alive.current) {
        setSave({ kind: 'error', text: error instanceof CompanyBotPortraitNotMxcError ? copy.portraitHttpsRejected : copy.portraitUploadFailed })
      }

      return
    }

    if (!alive.current) {return}

    if (!changedName && !changedSoul && avatarMxc === undefined) {
      setDraft({ portrait: KEEP_PORTRAIT })
      setSave({ kind: 'idle' })

      return
    }

    // An answer that never came back is replayed with the same request; a changed draft is a new request.
    if (pendingRequest.current?.revision !== current.profileRevision) {
      pendingRequest.current = { id: globalThis.crypto.randomUUID(), revision: current.profileRevision }
    }

    const payload: MatrixCompanyBotProfileUpdatePayload = {
      requestId: pendingRequest.current.id,
      expectedProfileRevision: current.profileRevision,
      ...(changedName && name ? { displayName: name } : {}),
      ...(avatarMxc !== undefined ? { avatarMxc } : {}),
      ...(changedSoul
        ? { expectedDefinitionRevision: current.definitionRevision, definition: { ...current.definition, soul } }
        : {})
    }

    const result = await bridge.updateCompanyBotProfile(current.companyId, payload, identity)
      .catch(() => ({ outcome: 'unavailable' as const }))

    if (!alive.current) {return}

    if (result.outcome === 'ok') {
      pendingRequest.current = undefined
      uploaded.current = undefined
      putCompanyBotProfile(accountKey, result.profile)
      setDraft({ portrait: KEEP_PORTRAIT })
      setSave({ kind: 'saved' })

      return
    }

    const outcome: CompanyBotProfileErrorOutcome = result.outcome

    if (outcome !== 'unavailable') {pendingRequest.current = undefined}

    if (outcome === 'denied' || outcome === 'unauthenticated' || outcome === 'not_found') {
      $companyBots.setKey(key, { status: 'error', outcome })

      return
    }

    setSave(outcome === 'revision_conflict' || outcome === 'conflict'
      ? { kind: 'conflict' }
      : { kind: 'error', text: companyBotErrorText(copy, outcome) })
  }

  const reloadAndRetry = async () => {
    setSave({ kind: 'saving' })
    pendingRequest.current = undefined
    await loadCompanyBotProfile(accountKey, profile.companyId, { force: true, bridge })

    if (!alive.current) {return}
    const refreshed = $companyBots.get()[key]

    if (refreshed?.status !== 'ready' || !refreshed.profile.canEdit) {
      setSave({ kind: 'conflict' })

      return
    }

    // The reload only moved the base: the owner's edits are what gets saved again.
    await submit(refreshed.profile)
  }

  const busy = save.kind === 'saving'
  const previewUrl = companyBotPortraitPreview(draft.portrait)

  return (
    <section className="grid gap-4" data-company-bot-settings data-company-bot-settings-state="owner">
      <ProfileHeader bot={bot} profile={profile} {...(previewUrl ? { previewUrl } : {})} />
      <form className="grid gap-4" onSubmit={event => {
        event.preventDefault()

        if (dirty && nameValid && !busy && save.kind !== 'conflict') {void submit(profile)}
      }}>
        <label className="grid gap-1 text-sm" htmlFor={nameId}>
          <span className="text-(--atum-ink-muted)">{copy.createNameLabel}</span>
          <Input data-company-bot-name-input disabled={busy} id={nameId} maxLength={COMPANY_BOT_DISPLAY_NAME_MAX}
            onChange={event => setDraft(value => ({ ...value, name: event.target.value === (profile.customDisplayName ?? '') ? undefined : event.target.value }))}
            placeholder={profile.displayName || copy.createNamePlaceholder} value={draft.name ?? profile.customDisplayName ?? ''} />
        </label>
        <CompanyBotPortraitPicker copy={copy} disabled={busy} onChange={portrait => setDraft(value => ({ ...value, portrait }))}
          removable={Boolean(profile.avatarMxc)} value={draft.portrait} />
        <div className="grid gap-1 text-sm">
          <label className="text-(--atum-ink-muted)" htmlFor={soulId}>{copy.instructionsLabel}</label>
          <Textarea aria-describedby={soulHintId} className="min-h-28" data-company-bot-instructions disabled={busy} id={soulId}
            onChange={event => setDraft(value => ({ ...value, soul: event.target.value === profile.definition.soul ? undefined : event.target.value }))}
            placeholder={copy.instructionsPlaceholder} spellCheck value={draft.soul ?? profile.definition.soul} />
          <span className="text-(length:--atum-t-caption) text-(--atum-ink-muted)" id={soulHintId}>{copy.instructionsOwnerOnlyHint}</span>
        </div>
        <ModelLine copy={copy} profile={profile} />
        {save.kind === 'conflict' && (
          <div className="grid justify-items-start gap-2 rounded-(--atum-r-card) bg-(--atum-ink)/4 p-3" data-company-bot-conflict role="alert">
            <p className="text-sm font-semibold text-(--atum-ink)">{copy.revisionConflictTitle}</p>
            <p className="text-sm text-(--atum-ink-muted)">{copy.revisionConflictBody}</p>
            <Button data-company-bot-conflict-retry disabled={!nameValid} onClick={() => void reloadAndRetry()} size="sm" type="button" variant="secondary">
              {copy.revisionConflictRetry}
            </Button>
          </div>
        )}
        {save.kind === 'error' && <p className="text-sm text-destructive" data-company-bot-save-error role="alert">{save.text}</p>}
        {save.kind === 'saved' && !dirty && <p className="text-sm text-(--atum-ink-muted)" data-company-bot-saved role="status">{copy.savedNotice}</p>}
        <div>
          <Button data-company-bot-save disabled={!dirty || !nameValid || busy || save.kind === 'conflict'} type="submit">
            {busy ? copy.savingAction : copy.saveAction}
          </Button>
        </div>
      </form>
      <HandleEditor accountKey={accountKey} bot={bot} bridge={bridge} profile={profile} />
    </section>
  )
}

type Check =
  | { kind: 'idle' }
  | { kind: 'checking' }
  | { kind: 'available'; handle: string }
  | { kind: 'unavailable'; handle: string }
  | { kind: 'reserved'; handle: string }
  | { kind: 'invalid' }
  | { kind: 'suffix' }

type HandleSave =
  | { kind: 'idle' }
  | { kind: 'saving' }
  | { kind: 'assigned'; handle: string }
  | { kind: 'pending'; handle: string }
  | { kind: 'cooldown'; days: number; until: Date }
  | { kind: 'error'; text: string }

export const COMPANY_BOT_HANDLE_CHECK_DEBOUNCE_MS = 400
const DAY_SECONDS = 86_400

function localHandleCheck(value: string): Check | string {
  const typed = value.trim()

  if (!typed) {return { kind: 'idle' }}

  if (!/_bot$/iu.test(typed)) {return { kind: 'suffix' }}

  return normalizeCompanyBotHandleInput(typed) ?? { kind: 'invalid' }
}

function checkText(copy: MatrixCompanyBotCopy, check: Check): string | undefined {
  switch (check.kind) {
    case 'checking':
      return copy.handleChecking

    case 'available':
      return copy.handleAvailable(check.handle)

    case 'unavailable':
      return copy.handleUnavailable(check.handle)

    case 'reserved':
      return copy.handleReserved(check.handle)

    case 'invalid':
      return copy.handleInvalid

    case 'suffix':
      return copy.handleSuffixRequired

    default:
      return undefined
  }
}

function HandleEditor({ accountKey, bot, bridge, profile }: {
  accountKey: string
  bot: Bot
  bridge: MatrixCompanyBotProfileBridge
  profile: CompanyBotProfileViewOwner
}) {
  const { copy } = bot
  const { locale } = useTeamSpaceCopy()
  const inputId = useId()
  const helpId = useId()
  const [value, setValue] = useState(profile.handle ? `@${profile.handle}` : '')
  const [check, setCheck] = useState<Check>({ kind: 'idle' })
  const [save, setSave] = useState<HandleSave>({ kind: 'idle' })
  const sequence = useRef(0)
  const requestId = useRef<string | undefined>(undefined)
  const identity = companyBotIdentity(accountKey)
  const local = localHandleCheck(value)
  const candidate = typeof local === 'string' && local !== profile.handle ? local : undefined

  // Advisory only: the live check never reserves anything; the explicit save decides.
  useEffect(() => {
    const ticket = ++sequence.current

    if (typeof local !== 'string') {
      setCheck(local)

      return
    }

    if (!candidate) {
      setCheck({ kind: 'idle' })

      return
    }

    setCheck({ kind: 'checking' })

    const timer = setTimeout(() => {
      void bridge.checkCompanyBotHandle(profile.companyId, candidate, identity)
        .catch(() => ({ outcome: 'unavailable' as const }))
        .then(result => {
          if (ticket !== sequence.current) {return}

          if (result.outcome !== 'ok') {
            setCheck({ kind: 'idle' })

            return
          }

          const { available, code } = result.check
          setCheck(available
            ? { kind: 'available', handle: candidate }
            : code === 'alias_reserved'
              ? { kind: 'reserved', handle: candidate }
              : code === 'alias_bot_suffix_required'
                ? { kind: 'suffix' }
                : code === 'alias_invalid'
                  ? { kind: 'invalid' }
                  : { kind: 'unavailable', handle: candidate })
        })
    }, COMPANY_BOT_HANDLE_CHECK_DEBOUNCE_MS)

    return () => { sequence.current += 1; clearTimeout(timer) }
    // `local` is derived from `value`; identity from the account key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, profile.handle, profile.companyId, bridge])

  const submit = async () => {
    if (!candidate || blocked || check.kind === 'checking' || save.kind === 'saving' || save.kind === 'cooldown') {return}

    setSave({ kind: 'saving' })
    requestId.current ??= globalThis.crypto.randomUUID()

    const result = await bridge.setCompanyBotHandle(profile.companyId, candidate, requestId.current, identity)
      .catch(() => ({ outcome: 'unavailable' as const }))

    if (result.outcome === 'ok') {
      requestId.current = undefined
      const handle = result.handle.handle
      const cached = $companyBots.get()[teamSpaceKey(accountKey, profile.companyId)]?.profile

      if (!cached?.canEdit) {return}

      if (result.handle.profileRevision === cached.profileRevision + 1) {
        putCompanyBotProfile(accountKey, {
          ...cached, handle, handleState: result.handle.state === 'assigned' ? 'assigned' : 'pending',
          profileRevision: result.handle.profileRevision
        })
      }
      setSave(result.handle.state === 'assigned' ? { kind: 'assigned', handle } : { kind: 'pending', handle })
      setValue(`@${handle}`)
      void loadCompanyBotProfile(accountKey, profile.companyId, { force: true, bridge })

      return
    }

    if (result.outcome !== 'unavailable') {requestId.current = undefined}

    if (result.outcome === 'denied' || result.outcome === 'unauthenticated' || result.outcome === 'not_found') {
      $companyBots.setKey(teamSpaceKey(accountKey, profile.companyId), { status: 'error', outcome: result.outcome })

      return
    }

    if (result.outcome === 'rename_too_soon') {
      const seconds = Math.max(1, 'retryAfterSeconds' in result && result.retryAfterSeconds ? result.retryAfterSeconds : DAY_SECONDS)
      setSave({ kind: 'cooldown', days: Math.ceil(seconds / DAY_SECONDS), until: new Date(Date.now() + seconds * 1000) })

      return
    }

    setSave({
      kind: 'error',
      text: result.outcome === 'handle_unavailable'
        ? copy.handleUnavailable(candidate)
        : result.outcome === 'handle_reserved'
          ? copy.handleReserved(candidate)
          : result.outcome === 'invalid'
            ? copy.handleInvalid
            : companyBotErrorText(copy, result.outcome)
    })
  }

  const note = checkText(copy, check)
  const blocked = check.kind === 'invalid' || check.kind === 'suffix' || check.kind === 'reserved' || check.kind === 'unavailable'

  return (
    <form className="grid gap-2 border-t border-(--atum-line) pt-4" data-company-bot-handle-editor onSubmit={event => {
      event.preventDefault()
      void submit()
    }}>
      <label className="grid gap-1 text-sm" htmlFor={inputId}>
        <span className="text-(--atum-ink-muted)">{copy.createHandleLabel}</span>
        <Input aria-describedby={helpId} autoCapitalize="off" data-company-bot-handle-input disabled={save.kind === 'saving'}
          id={inputId} maxLength={33} onChange={event => {
            requestId.current = undefined
            setValue(event.target.value)
            setSave(current => current.kind === 'cooldown' ? current : { kind: 'idle' })
          }} placeholder={copy.createHandlePlaceholder} spellCheck={false} value={value} />
      </label>
      <p className="text-(length:--atum-t-caption) text-(--atum-ink-muted)" id={helpId}>{copy.createHandleHelper}</p>
      {profile.handleState === 'pending' && profile.handle && save.kind === 'idle' && (
        <p className="text-sm text-(--atum-ink-muted)" data-company-bot-handle-pending>{copy.handlePendingNotice(profile.handle)}</p>
      )}
      {note && (
        <p aria-live="polite" className={blocked ? 'text-sm text-destructive' : 'text-sm text-(--atum-ink-muted)'}
          data-company-bot-handle-check={check.kind}>
          {note}
        </p>
      )}
      {save.kind === 'assigned' && <p className="text-sm text-(--atum-ink-muted)" data-company-bot-handle-saved role="status">{copy.handleAssignedNotice(save.handle)}</p>}
      {save.kind === 'pending' && <p className="text-sm text-(--atum-ink-muted)" data-company-bot-handle-pending role="status">{copy.handlePendingNotice(save.handle)}</p>}
      {save.kind === 'cooldown' && (
        <p className="grid text-sm text-(--atum-ink-muted)" data-company-bot-handle-cooldown role="status">
          <span>{copy.handleRenameCooldown(bot.name, save.days)}</span>
          <time dateTime={save.until.toISOString()}>{new Intl.DateTimeFormat(locale, { dateStyle: 'long' }).format(save.until)}</time>
        </p>
      )}
      {save.kind === 'error' && <p className="text-sm text-destructive" data-company-bot-handle-error role="alert">{save.text}</p>}
      <div>
        <Button data-company-bot-handle-save disabled={!candidate || blocked || check.kind === 'checking' || save.kind === 'saving' || save.kind === 'cooldown'}
          size="sm" type="submit" variant="secondary">
          {save.kind === 'saving' ? copy.savingAction : copy.saveAction}
        </Button>
      </div>
    </form>
  )
}
