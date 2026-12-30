import { type ReactNode, useCallback, useEffect, useId, useRef, useState } from 'react'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { Spinner } from '@/components/ui/spinner'
import { cn } from '@/lib/utils'

import type { MatrixIdentity } from '../../../shared/matrix'
import type {
  CompanyBaseMacErrorCode,
  CompanyBaseMacStatusView,
  CompanyBaseMacFailure as Failure,
  MatrixCompanyBaseMacBridge
} from '../../../shared/matrix-company-base-mac'
import { matrixDeviceLastSeen } from '../device-last-seen'
import { settingsIndexCopy } from '../settings-index-copy'
import { requestMatrixSettings } from '../settings-requests'

import { type CompanyBaseMacCopy, companyBaseMacCopy } from './company-base-mac-copy'
import { companyBotIdentity } from './company-bot-store'
import { useTeamSpaceCopy } from './copy'
import { teamSpaceKey } from './keys'

/** A company without this feature answers fast; only a slow first read earns a visible wait. */
export const COMPANY_BASE_MAC_LOADING_DELAY_MS = 400

export interface CompanyBaseMacSectionProps {
  accountKey: string
  companyId: string
  companyName: string
  /** Tests inject the preload bridge; the window's own is used otherwise. */
  bridge?: MatrixCompanyBaseMacBridge
}

type BusyAction = 'clear' | 'refresh' | 'set'
type Tone = 'attention' | 'off' | 'ready'
/** What the dialog described is what gets sent: the epoch and Mac are pinned when it opens. */
type Confirming = { kind: 'clear' | 'set'; epoch: number; replacing?: string }

/** The server has not opened this to the company: draw nothing at all. */
function notOffered({ error, status }: Failure): boolean {
  return status === 404 || status === 426 || error === 'capability_off' || error === 'rollout_held' || error === 'contract_unsupported'
}
/** A read that failed on the way says nothing new, so the last answer stays beside the error. */
const TRANSIENT: ReadonlySet<CompanyBaseMacErrorCode> = new Set(['rate_limited', 'unavailable'])

/** The setting (or this person's standing) moved, or a lost answer left the outcome unknown: read it again. */
const REREAD: ReadonlySet<CompanyBaseMacErrorCode> = new Set([
  'authority_denied',
  'base_mac_expired',
  'base_mac_inactive',
  'custodian_invalid',
  'epoch_conflict',
  'epoch_revoked',
  'unavailable'
])

/** Which Mac answers this company's chats: every member reads it; owners and admins set, switch or turn it off. */
export function CompanyBaseMacSection({ accountKey, bridge = window.atumMatrix?.companyBaseMac, companyId, companyName }: CompanyBaseMacSectionProps) {
  const identity = companyBotIdentity(accountKey)

  if (!bridge || !identity) {return null}

  // A different account or company is a different pane: no answer, dialog or error crosses it.
  return (
    <CompanyBaseMacPane bridge={bridge} companyId={companyId} companyName={companyName} identity={identity}
      key={teamSpaceKey(accountKey, companyId)} />
  )
}

function statusLine(copy: CompanyBaseMacCopy, view: CompanyBaseMacStatusView, deviceLabel: string): { text: string; tone: Tone } {
  const { expired, heartbeatFresh, ready, state } = view.status

  if (state !== 'active') {return { text: state === 'cleared' ? copy.statusCleared : copy.statusUnset, tone: 'off' }}

  if (expired) {
    return { text: view.isThisMac ? copy.statusActiveThisMacExpired : copy.statusActiveOtherMacExpired(deviceLabel), tone: 'attention' }
  }

  if (!ready || !heartbeatFresh) {
    return { text: view.isThisMac ? copy.statusActiveThisMacOffline : copy.statusActiveOtherMacOffline(deviceLabel), tone: 'attention' }
  }

  return { text: view.isThisMac ? copy.statusActiveThisMacReady : copy.statusActiveOtherMacReady(deviceLabel), tone: 'ready' }
}

/** How long it stays set matters while it works; when it was last seen matters once it does not. */
function statusDetail(copy: CompanyBaseMacCopy, { status }: CompanyBaseMacStatusView, tone: Tone, locale: string): string | undefined {
  if (tone === 'ready' && status.expiresAt) {
    return copy.expiresOn(new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(new Date(status.expiresAt)))
  }

  return tone === 'attention' && status.lastHeartbeatAt
    ? copy.lastSeen(matrixDeviceLastSeen(Date.parse(status.lastHeartbeatAt), locale))
    : undefined
}

function CompanyBaseMacPane({ bridge, companyId, companyName, identity }: {
  bridge: MatrixCompanyBaseMacBridge
  companyId: string
  companyName: string
  identity: MatrixIdentity
}) {
  const { locale } = useTeamSpaceCopy()
  const copy = companyBaseMacCopy(locale)
  const titleId = useId()
  const labelId = useId()
  const notReadyId = useId()
  const root = useRef<HTMLElement>(null)
  const [view, setView] = useState<CompanyBaseMacStatusView>()
  const [error, setError] = useState<CompanyBaseMacErrorCode>()
  const [hidden, setHidden] = useState(false)
  const [slow, setSlow] = useState(false)
  const [busyAction, setBusyAction] = useState<BusyAction | null>('refresh')
  const [confirming, setConfirming] = useState<Confirming>()
  /** The one request in flight. Leaving the pane drops it, so a late answer lands nowhere. */
  const running = useRef<symbol | null>(null)
  const confirmed = useRef(false)
  const { deviceId, userId } = identity

  const read = useCallback(async () => {
    const result = await bridge.get(companyId, { userId, deviceId }).catch((): Failure => ({ ok: false, error: 'unavailable' }))

    return result.ok && result.view.status.companyId !== companyId ? { ok: false, error: 'unavailable' } as Failure : result
  }, [bridge, companyId, deviceId, userId])

  /** `cause` is the refusal that led to this read; it stays on screen beside the newer state. */
  const settleRead = useCallback((result: Awaited<ReturnType<typeof read>>, cause?: CompanyBaseMacErrorCode) => {
    if (result.ok) {
      setView(result.view)
      setError(cause)

      return
    }

    if (!TRANSIENT.has(result.error)) {setView(undefined)}

    if (notOffered(result)) {setHidden(true)}

    setError(cause ?? result.error)
  }, [])

  const refresh = useCallback(async () => {
    if (running.current) {return}

    const ticket = Symbol('refresh')
    running.current = ticket
    setBusyAction('refresh')
    const result = await read()

    if (running.current !== ticket) {return}
    running.current = null
    setBusyAction(null)
    settleRead(result)
  }, [read, settleRead])

  useEffect(() => {
    void refresh()

    return () => { running.current = null }
  }, [refresh])

  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), COMPANY_BASE_MAC_LOADING_DELAY_MS)

    return () => clearTimeout(timer)
  }, [])

  const change = async (kind: 'clear' | 'set', expectedEpoch: number) => {
    if (running.current) {return}

    const ticket = Symbol(kind)
    running.current = ticket
    setBusyAction(kind)
    setError(undefined)

    const answer = await bridge[kind](companyId, { expectedEpoch }, { userId, deviceId })
      .catch((): Failure => ({ ok: false, error: 'unavailable' }))

    if (running.current !== ticket) {return}

    const result = answer.ok && answer.view.status.companyId !== companyId ? { ok: false, error: 'unavailable' } as Failure : answer

    if (result.ok) {
      setView(result.view)
    } else if (notOffered(result)) {
      setView(undefined)
      setHidden(true)
    } else if (REREAD.has(result.error)) {
      const latest = await read()

      if (running.current !== ticket) {return}
      settleRead(latest, result.error)
    } else {
      setError(result.error)
    }

    running.current = null
    setBusyAction(null)
  }

  if (hidden || (!view && !error && !slow)) {return null}

  const busy = busyAction !== null
  const deviceLabel = view?.activeDeviceDisplayName?.trim() || copy.otherMacFallbackLabel
  const active = view?.status.state === 'active'
  const line = view && statusLine(copy, view, deviceLabel)
  const detail = view && line && statusDetail(copy, view, line.tone, locale)

  const progress = busyAction === 'set'
    ? copy.statusSwitching
    : busyAction === 'clear'
      ? copy.statusClearing
      : view ? undefined : busy ? copy.statusLoading : undefined

  // This Mac can take over whenever it is not already the working (or merely sleeping) base.
  const offersThisMac = Boolean(view?.canManage && (!active || !view.isThisMac || view.status.expired))
  const replaces = active && !view?.isThisMac

  const start = (kind: 'clear' | 'set') => {
    if (!view || running.current) {return}

    confirmed.current = false
    setConfirming({ kind, epoch: view.status.epoch, ...(replaces ? { replacing: deviceLabel } : {}) })
  }

  return (
    <section aria-busy={busy} aria-labelledby={titleId} className="grid gap-3 border-t border-(--atum-line) pt-5 outline-none"
      data-company-base-mac data-company-base-mac-state={view ? view.status.state : error ? 'error' : 'loading'} ref={root} tabIndex={-1}>
      <div className="grid gap-1">
        <h3 className="text-(length:--atum-t-title) font-semibold text-(--atum-ink)" id={titleId}>{copy.sectionTitleGeneric}</h3>
        {view?.canManage && <p className="text-sm text-(--atum-ink-muted)">{copy.sectionDescription(companyName)}</p>}
      </div>

      <div className="grid gap-3 rounded-(--atum-r-card) bg-(--atum-ink)/4 p-3">
        {(view?.canManage || view?.isThisMac) && (
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            {view.canManage && <p className="min-w-0 text-sm font-medium break-words text-(--atum-ink)" id={labelId}>{copy.sectionTitle(companyName)}</p>}
            {view.isThisMac && (
              <Badge data-company-base-mac-this-mac>{copy.thisMacBadge}</Badge>
            )}
          </div>
        )}

        {/* Always mounted while the section is, so each change of state is announced once. */}
        <div className="grid gap-1 empty:sr-only" role="status">
          {progress ? (
            <StatusRow marker={<Spinner className="size-3.5 animate-spin text-(--atum-ink-muted)" />}>{progress}</StatusRow>
          ) : line && (
            <StatusRow marker={<StatusDot tone={line.tone} />} tone={line.tone}>{line.text}</StatusRow>
          )}
          {!progress && detail && <p className="pl-5.5 text-xs text-(--atum-ink-muted)" data-company-base-mac-detail>{detail}</p>}
        </div>

        {error && <p className="text-sm text-destructive" data-company-base-mac-error={error} role="alert">{copy.errorMessage(error)}</p>}

        {offersThisMac && !view?.localMacReady && (
          <div className="space-y-1">
            <p className="text-sm text-(--atum-ink-muted)" data-company-base-mac-not-ready id={notReadyId}>{copy.errorMessage('local_device_not_ready')}</p>
            <div className="flex flex-wrap gap-2">
              <Button disabled={busy} onClick={() => requestMatrixSettings('devices')} size="sm" variant="text">
                {settingsIndexCopy(locale).sections.devices}
              </Button>
              <Button disabled={busy} onClick={() => requestMatrixSettings('aiPlans')} size="sm" variant="text">
                {settingsIndexCopy(locale).sections.connections}
              </Button>
            </div>
          </div>
        )}

        {view && !view.canManage && <p className="text-sm text-(--atum-ink-muted)" data-company-base-mac-read-only>{copy.readOnlyNotice}</p>}

        {(view || error) && (
          <div className="flex flex-wrap items-center gap-2">
            {offersThisMac && (
              <Button aria-describedby={view?.localMacReady ? labelId : `${labelId} ${notReadyId}`} data-company-base-mac-set
                disabled={busy || !view?.localMacReady} onClick={() => start('set')} size="sm" variant={replaces ? 'secondary' : 'default'}>
                {replaces ? copy.actionSwitchToThisMac : copy.actionEnable}
              </Button>
            )}
            {view?.canManage && active && (
              <Button data-company-base-mac-clear disabled={busy} onClick={() => start('clear')} size="sm"
                variant={offersThisMac ? 'ghost' : 'secondary'}>
                {copy.actionTurnOff}
              </Button>
            )}
            <Button data-company-base-mac-refresh disabled={busy} onClick={() => {
              root.current?.focus()
              void refresh()
            }} size="sm" variant={view?.canManage ? 'ghost' : 'secondary'}>
              {busyAction === 'refresh' && view && <Spinner className="animate-spin" />}
              {view ? copy.actionRefresh : copy.actionRetry}
            </Button>
          </div>
        )}
      </div>

      {confirming && (
        <ConfirmDialog
          cancelLabel={copy.actionCancel}
          confirmLabel={confirming.kind === 'clear' ? copy.confirmClearConfirm
            : confirming.replacing ? copy.confirmReplaceConfirm : copy.actionEnable}
          description={confirming.kind === 'clear' ? copy.confirmClearBody : (
            <>
              {confirming.replacing && <span className="mb-2 block">{copy.confirmReplaceBody(confirming.replacing, companyName)}</span>}
              <span>{copy.planConsent}</span>
            </>
          )}
          destructive={confirming.kind === 'clear'}
          dismissOnConfirm
          onClose={() => setConfirming(undefined)}
          onCloseAutoFocus={event => {
            // Cancel returns to the button that asked; a confirmed change has just turned that button off.
            if (confirmed.current) {
              event.preventDefault()
              root.current?.focus()
            }
          }}
          // Progress and refusals belong to the section, beside the state they are about, so the dialog never waits.
          onConfirm={() => {
            confirmed.current = true
            void change(confirming.kind, confirming.epoch)
          }}
          open
          title={confirming.kind === 'clear' ? copy.confirmClearTitle
            : confirming.replacing ? copy.confirmReplaceTitle : copy.sectionTitle(companyName)}
        />
      )}
    </section>
  )
}

function StatusRow({ children, marker, tone }: { children: ReactNode; marker: ReactNode; tone?: Tone }) {
  return (
    <p className="flex items-start gap-2 text-sm text-(--atum-ink)" data-company-base-mac-status={tone ?? 'busy'}>
      <span aria-hidden className="grid h-5 w-3.5 shrink-0 place-items-center">{marker}</span>
      <span className="min-w-0 break-words">{children}</span>
    </p>
  )
}

/** The same dot people's presence uses; the sentence beside it carries the meaning. */
function StatusDot({ tone }: { tone: Tone }) {
  return (
    <span className={cn('size-2 rounded-full', tone === 'ready'
      ? 'bg-(--ak-ok)'
      : tone === 'attention' ? 'bg-(--ak-warn)' : 'border border-(--ak-ink-3)')} />
  )
}
