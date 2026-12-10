import { useEffect, useState } from 'react'

import { BrandMark } from '@/components/brand-mark'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { Tip } from '@/components/ui/tooltip'
import type { Locale } from '@/i18n'
import { AlertCircle, Download, Refresh, Spinner } from '@/lib/icons'
import { cn } from '@/lib/utils'

import type { MatrixDesktopServicesBridge } from '../../../shared/matrix-desktop-services'
import type { ProviderUpdatesPillState } from '../../../shared/matrix-provider-updates'
import { matrixProviderUpdatesText } from '../../../shared/matrix-provider-updates-copy'
import { resolveDesktopUpdateButtonAction } from '../../../vendor/t3-updates/apps/web/src/components/desktopUpdate.logic'
import { UPDATE_RESTART_DELAY_MS } from '../../../vendor/t3-updates/apps/web/src/components/sidebar/useUpdateEverything'
import type { DesktopUpdateState } from '../../../vendor/t3-updates/packages/contracts/src/desktopUpdates'
import { ATUM_LINKS } from '../atum-links'

import { updateCopy } from './copy'

const everythingLabel: Record<Locale, string> = {
  en: 'Update everything',
  vi: 'Cập nhật tất cả',
  ja: 'すべて更新',
  zh: '全部更新',
  'zh-hant': '全部更新'
}

const restartCountdown: Record<Locale, (seconds: number) => string> = {
  en: seconds => `Restarting in ${seconds}s`,
  vi: seconds => `Khởi động lại sau ${seconds} giây`,
  ja: seconds => `${seconds} 秒後に再起動`,
  zh: seconds => `${seconds} 秒后重新启动`,
  'zh-hant': seconds => `${seconds} 秒後重新啟動`
}

/** The one glyph the rail shows for the update, by state. */
export type RailUpdateGlyph = 'idle' | 'checking' | 'available' | 'downloading' | 'ready' | 'restarting' | 'retry' | 'error'

interface Props {
  state: DesktopUpdateState
  locale: Locale
  busy: boolean
  bridge: Required<Pick<MatrixDesktopServicesBridge, 'checkUpdates' | 'downloadUpdate' | 'restart'>>
  openReleaseHistory: () => void
  /**
   * Background AI plan updates folded into this one pill (REQ-PROVIDER-AUTO-UPDATE-01). Shown only while no Atum
   * update is pending; Atum's own update always wins. There is never a second update control in the rail.
   */
  plans?: ProviderUpdatesPillState | null
  /** Plan updates are queued behind an Atum restart: the restart dialog says so. */
  plansQueued?: boolean
  /** Settings › Connections › AI plans. */
  openAiPlans?: () => void
}

const PLAN_PILL_LABEL = {
  failed: 'providerUpdates.pill.plansNeedsAttention',
  available: 'providerUpdates.pill.plansUpdateAvailable',
  updating: 'providerUpdates.pill.updatingPlans'
} as const

/**
 * The update control at the rail's foot: the destinations' 36px, r8 frame (shown on hover only)
 * around one 24px circle with a 14px kit glyph, or a 20px ring while it downloads. A downloaded
 * update fills the circle with ink, and only a failure takes the danger colour. The
 * restart choices, the countdown and what's new live in the dialog it opens, never in the rail.
 */
export function SidebarUpdatePill({ state, locale, busy, bridge, openReleaseHistory, plans, plansQueued, openAiPlans }: Props) {
  const copy = updateCopy(locale)
  const action = resolveDesktopUpdateButtonAction(state)
  const [confirming, setConfirming] = useState(false)
  const [confirmedVersion, setConfirmedVersion] = useState<string | null>(null)
  const [deadline, setDeadline] = useState<number | null>(null)
  const [now, setNow] = useState(0)
  const [pending, setPending] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)

  const restart = async (expectedVersion: string) => {
    setFailure(null)
    setPending(true)

    try {
      if (!await bridge.restart(expectedVersion)) {
        setFailure(copy.restartBusy)
        setPending(false)
      }
    } catch {
      setFailure(copy.restartFailed)
      setPending(false)
    }
  }

  useEffect(() => {
    if (deadline === null || confirmedVersion === null || confirmedVersion !== state.downloadedVersion ) {return}
    const interval = setInterval(() => setNow(Date.now()), 100)

    const timeout = setTimeout(() => {
      setDeadline(null)
      setFailure(null)
      setPending(true)
      void bridge.restart(confirmedVersion)
        .then(accepted => {
          if (!accepted) {
            setFailure(copy.restartBusy)
            setPending(false)
          }
        })
        .catch(() => {
          setFailure(copy.restartFailed)
          setPending(false)
        })
    }, Math.max(0, deadline - Date.now()))

    return () => {
      clearInterval(interval)
      clearTimeout(timeout)
    }
  }, [bridge, confirmedVersion, copy.restartBusy, copy.restartFailed, deadline, state.downloadedVersion])

  const activeCountdown = deadline !== null && confirmedVersion === state.downloadedVersion
  const restarting = pending && action === 'install'

  // Atum's own update first: plans fold in only while it has nothing to say beyond "up to date" or "check".
  const appQuiet = action === 'none' && !pending && !activeCountdown && failure === null && state.errorContext === null &&
    state.status !== 'checking' && state.status !== 'downloading'

  const planFold = appQuiet && openAiPlans ? plans ?? null : null

  const disabled = planFold ? false : !state.enabled || state.status === 'checking' || state.status === 'downloading' ||
    pending || activeCountdown || (busy && action === 'install')

  const seconds = activeCountdown ? Math.max(0, Math.ceil((deadline - now) / 1000)) : 0
  const failed = failure !== null || state.errorContext !== null

  // The previous Restart came back on this version (the update was rolled back): nothing is downloaded and the
  // install breaker holds the version (t3-updates/service.ts effectiveState). Say what happened, calmly, and make the
  // one click a retry (checkUpdates: the breaker's manual retry, which re-verifies the kept bytes). Not an error.
  const rolledBack = failure === null && state.status === 'error' && state.errorContext === 'install' &&
    !state.downloadedVersion && Boolean(state.notAppliedVersion)

  const preparing = state.status === 'downloading' && state.downloadPercent !== null && state.downloadPercent >= 100

  const label = planFold
    ? matrixProviderUpdatesText(locale, PLAN_PILL_LABEL[planFold])
    : restarting
    ? copy.restarting
    : activeCountdown
      ? restartCountdown[locale](seconds)
      : !state.enabled ? copy.unavailable
        : state.status === 'checking' || (pending && action === 'none') ? copy.checking
          : preparing ? copy.preparing
            : state.status === 'downloading' ? copy.downloading(state.downloadPercent)
              : pending && action === 'download' ? copy.download
                : failure ?? (action === 'install' ? (state.errorContext === 'install' ? copy.installFailed : copy.readyLabel)
                  : rolledBack ? copy.rolledBack
                  : state.errorContext ? copy.retry
                    : action === 'download' ? copy.available : state.status === 'up-to-date' ? copy.upToDate : copy.check)

  // A plan update running in the background changes the tip only; the glyph stays calm.
  const glyph: RailUpdateGlyph = planFold
    ? planFold === 'failed' ? 'error' : planFold === 'available' ? 'available' : 'idle'
    : activeCountdown || restarting
    ? 'restarting'
    : state.status === 'checking' || (pending && action === 'none') ? 'checking'
      : state.status === 'downloading' || (pending && action === 'download') ? 'downloading'
        : rolledBack ? 'retry'
        : failed ? 'error'
          : action === 'install' ? 'ready' : action === 'download' ? 'available' : 'idle'

  const handleAction = async () => {
    if (planFold) {
      openAiPlans?.()

      return
    }

    if (disabled) {return}
    setFailure(null)

    if (action === 'install') {
      setConfirmedVersion(state.downloadedVersion)
      setConfirming(true)

      return
    }

    setPending(true)

    try {
      if (action === 'download') {
        if (!await bridge.downloadUpdate()) {setFailure(copy.error)}
      } else if (!await bridge.checkUpdates()) {setFailure(copy.checkFailed)}
    } catch {
      setFailure(action === 'download' ? copy.error : copy.checkFailed)
    } finally {
      setPending(false)
    }
  }

  const ready = Boolean(confirmedVersion) && confirmedVersion === state.downloadedVersion && !busy && !restarting

  const restartNow = () => {
    if (ready) {void restart(confirmedVersion!)}
  }

  const restartAfterCountdown = () => {
    if (!ready) {return}
    const start = Date.now()
    setNow(start)
    setDeadline(start + UPDATE_RESTART_DELAY_MS)
  }

  // Closing the dialog during the countdown is "Later": nothing restarts behind a closed dialog.
  // Once a restart is already in flight, dismissing the dialog still leaves the rail pill spinning.
  const close = () => {
    setDeadline(null)
    setConfirming(false)
  }

  const status = failure ?? (rolledBack ? copy.rolledBack : state.message) ?? (busy ? copy.restartBusy : copy.installFailed)

  const showStatus = failure !== null || Boolean(state.notAppliedVersion) || state.errorContext === 'install' ||
    (busy && action === 'install')

  return (
    <div className="relative" data-atum-update-pill={state.status} data-atum-update-plans={planFold ?? undefined}>
      <Tip label={label} side="right" sideOffset={8}>
        <button
          aria-disabled={disabled || undefined}
          aria-label={label}
          className={cn('atum-nav-item relative', disabled && 'cursor-default')}
          data-atum-update-glyph={glyph}
          data-icon-only
          onClick={() => void handleAction()}
          type="button"
        >
          <RailUpdateGlyphMark glyph={glyph} percent={state.downloadPercent} />
        </button>
      </Tip>
      {showStatus && <span className="sr-only" role="status">{status}</span>}
      <Dialog onOpenChange={open => {if (!open) {close()}}} open={confirming}>
        <DialogContent className="max-w-sm">
          <BrandMark className="size-9" />
          <DialogTitle>{copy.restartToUpdate}</DialogTitle>
          <DialogDescription>{copy.ready(confirmedVersion)}</DialogDescription>
          {plansQueued && (
            <div className="flex items-center justify-between gap-2 text-xs text-(--atum-ink-muted)" data-atum-update-plans-note>
              <span>{matrixProviderUpdatesText(locale, 'providerUpdates.pill.dialogIncludedNote')}</span>
              {openAiPlans && (
                <Button onClick={() => {close(); openAiPlans()}} size="sm" variant="ghost">
                  {matrixProviderUpdatesText(locale, 'providerUpdates.pill.openAiPlans')}
                </Button>
              )}
            </div>
          )}
          {state.releaseNotes.length > 0 && (
            <div className="max-h-48 overflow-auto text-xs text-(--atum-ink-muted)" data-update-notes>
              {state.releaseNotes.map(note => (
                <section className="mb-2" key={note.version}>
                  <h3 className="font-medium text-(--atum-ink)">{copy.currentVersion(note.version)}</h3>
                  <ul className="list-inside list-disc">{note.items.map((item, index) => <li key={index}>{item}</li>)}</ul>
                </section>
              ))}
              <Button onClick={openReleaseHistory} size="sm" variant="ghost">{copy.downloadAtum}</Button>
            </div>
          )}
          {restarting ? (
            <div className="flex items-center justify-end gap-2 text-sm text-(--atum-ink-muted)" role="status">
              <Spinner aria-hidden className="animate-spin motion-reduce:animate-none" size={16} />
              <span>{copy.restarting}</span>
            </div>
          ) : activeCountdown ? (
            <div className="flex items-center justify-end gap-3">
              <span className="text-sm text-(--atum-ink-muted)" role="status">{label}</span>
              <Button autoFocus onClick={() => setDeadline(null)} variant="ghost">{copy.later}</Button>
            </div>
          ) : (
            <div className="space-y-2">
              {failure && <p className="text-xs text-(--atum-danger)" role="status">{failure}</p>}
              <div className="flex flex-wrap justify-end gap-2">
                <Button onClick={close} variant="ghost">{copy.later}</Button>
                <Button disabled={!ready} onClick={restartAfterCountdown} variant="secondary">{everythingLabel[locale]}</Button>
                <Button autoFocus disabled={!ready} onClick={restartNow}>{copy.restart}</Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}

/**
 * What the rail's 36px frame holds for the update: a 20px ring while it waits or downloads, else a
 * 24px circle with a 14px glyph, filled with ink once the update is downloaded (owner 2026-11-30).
 */
function RailUpdateGlyphMark({ glyph, percent }: { glyph: RailUpdateGlyph; percent: number | null }) {
  switch (glyph) {
    case 'checking':

    case 'restarting':
      return <Spinner aria-hidden className="atum-rail-foot-ring animate-spin motion-reduce:animate-none" size={20} />

    case 'downloading':
      // At 100% the archive is downloaded and staging/verification is running; show an indeterminate spinner.
      return percent !== null && percent >= 100
        ? <Spinner aria-hidden className="atum-rail-foot-ring animate-spin motion-reduce:animate-none" size={20} />
        : <Spinner aria-hidden className="atum-rail-foot-ring" size={20} value={percent} />

    default:
      return (
        <span
          aria-hidden
          className="atum-rail-foot-circle"
          data-atum-update-circle
          data-tone={glyph === 'ready' || glyph === 'error' ? glyph : undefined}
        >
          <RailUpdateCircleGlyph glyph={glyph} />
        </span>
      )
  }
}

function RailUpdateCircleGlyph({ glyph }: { glyph: RailUpdateGlyph }) {
  switch (glyph) {
    // Available and ready share the arrow; the ink fill is what says it is ready.
    case 'available':

    case 'ready':
      return <Download aria-hidden size={14} />

    case 'error':
      return <AlertCircle aria-hidden size={14} />

    default:
      return <Refresh aria-hidden size={14} />
  }
}

export const UPDATE_RELEASE_HISTORY = ATUM_LINKS.download
