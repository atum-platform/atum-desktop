import { useEffect, useRef, useState } from 'react'

import { type ProviderUpdatesBridge, useProviderUpdates } from '@/app/connections/provider-updates-store'
import { BrandMark } from '@/components/brand-mark'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { Tip } from '@/components/ui/tooltip'
import type { Locale } from '@/i18n'
import { AlertCircle, Download, Refresh, Spinner } from '@/lib/icons'
import { cn } from '@/lib/utils'

import {
  formatUpdateRequiredGb,
  isUpdateTransportErrorMessage,
  isUpdateVerificationErrorMessage,
  parseDiskSpaceUpdateError
} from '../../../shared/atum-update-flow'
import type { MatrixDesktopServicesBridge, MatrixRestartOpenWork } from '../../../shared/matrix-desktop-services'
import {
  type ProviderUpdatesPillState,
  providerUpdatesPillState,
  type ProviderUpdatesSnapshot
} from '../../../shared/matrix-provider-updates'
import { matrixProviderUpdatesText } from '../../../shared/matrix-provider-updates-copy'
import { installFailureText, restartOpenWorkText, restartWarningsCopy } from '../../../shared/restart-warnings-copy'
import { resolveDesktopUpdateButtonAction } from '../../../vendor/t3-updates/apps/web/src/components/desktopUpdate.logic'
import type { DesktopUpdateState } from '../../../vendor/t3-updates/packages/contracts/src/desktopUpdates'
import { ATUM_LINKS } from '../atum-links'

import { restartRefusalKind, restartRefusalText, updateCopy } from './copy'

/** The one glyph the rail shows for the update, by state. */
export type RailUpdateGlyph = 'idle' | 'checking' | 'available' | 'downloading' | 'ready' | 'restarting' | 'retry' | 'error'

interface Props {
  state: DesktopUpdateState
  locale: Locale
  /** The coded cause of the last refused restart (status `restartRefusal`): the dialog says it in words. */
  refusal?: string | null
  /** Something running that the restart interrupts (status `interruptible`): the dialog says so, as T3 Code does. */
  interrupts?: boolean
  /** Open work the last Restart found (status `restartOpenWork`): named in a warning with Restart anyway. */
  openWork?: readonly MatrixRestartOpenWork[] | null
  /** An account write in flight (status `busy`): a pending Restart says "Finishing sign-in…" while it waits. */
  busy?: boolean
  /**
   * A security write in flight (status `securityBusy`): a pending Restart says "Finishing security setup…", restarts by
   * itself when it is done, and offers Later; a failure or the one-minute ceiling is named with Try again.
   */
  securityBusy?: boolean
  /** Why the last update didn't install (status `installFailureCause`): said on this launch, with Retry. */
  installFailureCause?: string | null
  bridge: Required<Pick<MatrixDesktopServicesBridge, 'checkUpdates' | 'downloadUpdate' | 'restart'>> &
    Pick<MatrixDesktopServicesBridge, 'cancelRestart'>
  openReleaseHistory: () => void
  /**
   * Background AI plan updates folded into this one pill (REQ-PROVIDER-AUTO-UPDATE-01). Shown only while no Atum
   * update is pending; Atum's own update always wins. There is never a second update control in the rail.
   */
  /** Raw provider-updates status; computed inside this lazy chunk when `plans` / `plansQueued` are omitted. */
  providerUpdates?: ProviderUpdatesSnapshot | null
  /** Work bridge used to subscribe to provider updates when neither `providerUpdates` nor `plans` is passed directly. */
  workBridge?: Partial<ProviderUpdatesBridge>
  plans?: ProviderUpdatesPillState | null
  /** Plan updates are queued behind an Atum restart: they apply with it, and the dialog says so in one line. */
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
 * update fills the circle with ink, and only a failure takes the danger colour. The one Restart
 * and what's new live in the dialog it opens, never in the rail. Nothing local disables Restart:
 * runs resume across it, as in T3 Code; a refusal says its cause (docs/restart-refusal-honest-1212.md).
 */
export function SidebarUpdatePill({
  state, locale, refusal, interrupts, openWork, busy, securityBusy, installFailureCause, bridge, openReleaseHistory,
  providerUpdates: providerUpdatesProp, workBridge, plans: plansProp, plansQueued: plansQueuedProp, openAiPlans
}: Props) {
  // Background AI plan updates fold into this same pill; there is no second update control (REQ-PROVIDER-AUTO-UPDATE-01).
  const liveProviderUpdates = useProviderUpdates(
    providerUpdatesProp === undefined && plansProp === undefined ? workBridge : undefined
  )
  const providerUpdates = providerUpdatesProp !== undefined ? providerUpdatesProp : liveProviderUpdates
  const plans = plansProp !== undefined ? plansProp : providerUpdatesPillState(providerUpdates ?? null)
  const plansQueued = plansQueuedProp !== undefined
    ? plansQueuedProp
    : Boolean(providerUpdates?.plans.some(each =>
        each.state === 'available' || each.state === 'failed' || each.state === 'updating' || each.state === 'waiting_for_turn'))
  const copy = updateCopy(locale)
  const warnings = restartWarningsCopy(locale)
  const action = resolveDesktopUpdateButtonAction(state)
  const [confirming, setConfirming] = useState(false)
  const [confirmedVersion, setConfirmedVersion] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  // Main refused the restart: its coded cause arrives with the status (`refusal`), read when shown.
  const [refused, setRefused] = useState(false)
  // Retry after an update that didn't install: once the retried version is ready again, restart to it.
  const [retryVersion, setRetryVersion] = useState<string | null>(null)
  // Later while Restart waited on a write: its `false` is the person's choice, not a refusal to explain.
  const cancelledRef = useRef(false)
  const stateStatusRef = useRef(state.status)
  const stateErrorContextRef = useRef(state.errorContext)
  const previousStatusRef = useRef(state.status)

  stateStatusRef.current = state.status
  stateErrorContextRef.current = state.errorContext

  const restart = async (expectedVersion: string, anyway = false) => {
    setFailure(null)
    setRefused(false)
    setPending(true)
    cancelledRef.current = false

    try {
      if (!await (anyway ? bridge.restart(expectedVersion, { anyway: true }) : bridge.restart(expectedVersion))) {
        // Self-healing download/verification failures already surface via state.errorContext='download'; never flash generic restartFailed.
        const handledByDownloadState = stateStatusRef.current === 'downloading' ||
          (stateStatusRef.current !== 'downloaded' && stateErrorContextRef.current === 'download')

        if (!cancelledRef.current && !handledByDownloadState && stateStatusRef.current === 'downloaded') {
          setRefused(true)
        }
        setPending(false)
      }
    } catch {
      if (!cancelledRef.current && stateStatusRef.current === 'downloaded') {setFailure(copy.restartFailed)}
      setPending(false)
    }
  }

  // Open work is a warning: the person may Restart anyway (owner ruling 2026-12-12, "T3 never blocks Restart"). A sign-in
  // or security write is never overridden: once it failed or outlasted its wait, the one button is Try again.
  const openWorkText = refused && openWork && openWork.length > 0 ? restartOpenWorkText(locale, openWork) : null
  const refusalKind = refused && !openWorkText ? restartRefusalKind(refusal) : null
  const failureText = state.errorContext === 'download' ? null : openWorkText ?? (refused ? restartRefusalText(copy, refusal) : failure)
  const anyway = openWorkText !== null
  const retryWrite = refusalKind === 'account' || refusalKind === 'securityFailed' || refusalKind === 'securityTimeout' ||
    refusalKind === 'expired'
  const restarting = pending && action === 'install'
  // Restart waits for a sign-in or security write, then goes ahead by itself (restart-refusal.ts `waitForRestartWrites`).
  const waitingOnSecurity = restarting && Boolean(securityBusy)
  const restartingText = waitingOnSecurity ? warnings.finishingSecurity : busy ? warnings.finishingSignIn : copy.restarting
  // Later on that wait is not an install failure: the update is still ready.
  const errorContext = state.message === 'update_restart_cancelled' ? null : state.errorContext

  const diskSpaceError = errorContext === 'download' || state.status === 'error'
    ? parseDiskSpaceUpdateError(state.message)
    : null

  const diskSpaceText = diskSpaceError
    ? diskSpaceError.requiredBytes !== undefined
      ? copy.diskSpaceNeeded(formatUpdateRequiredGb(diskSpaceError.requiredBytes))
      : copy.diskSpace
    : null

  const downloadErrorText = errorContext === 'download'
    ? diskSpaceText ?? (
      isUpdateVerificationErrorMessage(state.message)
        ? copy.hashMismatch
        : isUpdateTransportErrorMessage(state.message)
          ? copy.transport
          : copy.error
    )
    : null

  // Clear stale refusal/failure state whenever the updater moves into active progress or returns to ready.
  useEffect(() => {
    const previous = previousStatusRef.current

    previousStatusRef.current = state.status

    if (
      state.status === 'downloading' ||
      state.status === 'checking' ||
      (state.status === 'downloaded' && previous !== 'downloaded')
    ) {
      setFailure(null)
      setRefused(false)
    }

    if (confirming && state.status === 'downloaded' && state.downloadedVersion && confirmedVersion !== state.downloadedVersion) {
      setConfirmedVersion(state.downloadedVersion)
    }
  }, [state.status, state.downloadedVersion, confirming, confirmedVersion])

  // Atum's own update first: plans fold in only while it has nothing to say beyond "up to date" or "check".
  const appQuiet = action === 'none' && !pending && failureText === null && errorContext === null && diskSpaceText === null &&
    state.status !== 'checking' && state.status !== 'downloading'

  const planFold = appQuiet && openAiPlans ? plans ?? null : null

  const disabled = planFold ? false : !state.enabled || state.status === 'checking' || state.status === 'downloading' || pending

  const failed = failureText !== null || errorContext !== null || diskSpaceText !== null

  // The previous Restart came back on this version (the update was rolled back): nothing is downloaded and the
  // install breaker holds the version (t3-updates/service.ts effectiveState). Say what happened, calmly, and make the
  // one click a retry (checkUpdates: the breaker's manual retry, which re-verifies the kept bytes). Not an error.
  const rolledBack = failure === null && state.status === 'error' && errorContext === 'install' &&
    !state.downloadedVersion && Boolean(state.notAppliedVersion)

  // Why it didn't install, when the quit before it was not clean: said on this launch (t3-updates/service.ts).
  const rolledBackText = (rolledBack ? installFailureText(locale, installFailureCause) : null) ?? copy.rolledBack

  // Retry restarts to update: once the retried version is downloaded and verified again, Restart runs from the dialog,
  // after T3's warning when something running would be interrupted.
  useEffect(() => {
    if (!retryVersion || pending) {return}
    if (state.errorContext === 'download') {
      setRetryVersion(null)

      return
    }
    if (state.status !== 'downloaded' || state.downloadedVersion !== retryVersion || cancelledRef.current) {return}

    setRetryVersion(null)
    setConfirmedVersion(retryVersion)
    setConfirming(true)

    if (!interrupts) {void restart(retryVersion)}
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once per retried version reaching `downloaded`
  }, [retryVersion, state.status, state.downloadedVersion, state.errorContext, pending])

  const preparing = state.status === 'downloading' && state.downloadPercent !== null && state.downloadPercent >= 100
  const selfHealing = state.status === 'downloading' || (pending && state.status === 'available')
  const dialogBusy = restarting || (confirming && selfHealing)
  const dialogBusyText = selfHealing
    ? preparing || state.status === 'available' ? copy.preparing : copy.downloading(state.downloadPercent)
    : restartingText

  const label = planFold
    ? matrixProviderUpdatesText(locale, PLAN_PILL_LABEL[planFold])
    : restarting
    ? restartingText
    : !state.enabled ? copy.unavailable
        : state.status === 'checking' || (pending && action === 'none') ? copy.checking
          : preparing || (pending && state.status === 'available') ? copy.preparing
            : state.status === 'downloading' ? copy.downloading(state.downloadPercent)
              : pending && action === 'download' ? copy.download
                : failureText ?? (action === 'install' ? (errorContext === 'install' ? copy.installFailed : copy.readyLabel)
                  : rolledBack ? rolledBackText
                  : diskSpaceText ?? (errorContext ? copy.retry
                    : action === 'download' ? copy.available : state.status === 'up-to-date' ? copy.upToDate : copy.check))

  // A plan update running in the background changes the tip only; the glyph stays calm.
  const glyph: RailUpdateGlyph = planFold
    ? planFold === 'failed' ? 'error' : planFold === 'available' ? 'available' : 'idle'
    : restarting
    ? 'restarting'
    : state.status === 'checking' || (pending && action === 'none') ? 'checking'
      : state.status === 'downloading' || (pending && (action === 'download' || state.status === 'available')) ? 'downloading'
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
    setRefused(false)

    if (rolledBack) {
      cancelledRef.current = false
      setRetryVersion(state.notAppliedVersion ?? null)
    }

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

  const ready = Boolean(confirmedVersion) && confirmedVersion === state.downloadedVersion && !restarting
  const canRetryDownload = !ready && !state.downloadedVersion && state.enabled
  const dialogFailureText = failureText ?? (!ready ? downloadErrorText : null)

  const restartNow = () => {
    if (ready) {void restart(confirmedVersion!, anyway)}
  }

  const retryDownloadFromDialog = async () => {
    setFailure(null)
    setRefused(false)
    cancelledRef.current = false
    const targetVersion = state.availableVersion ?? confirmedVersion

    if (targetVersion) {setRetryVersion(targetVersion)}
    setPending(true)
    try {
      if (action === 'download') {
        if (!await bridge.downloadUpdate()) {setFailure(copy.error)}
      } else if (!await bridge.checkUpdates()) {
        setFailure(copy.checkFailed)
      }
    } catch {
      setFailure(action === 'download' ? copy.error : copy.checkFailed)
    } finally {
      setPending(false)
    }
  }

  // Once a restart is already in flight, dismissing the dialog still leaves the rail pill spinning.
  const close = () => {
    setRetryVersion(null)
    setConfirming(false)
  }

  // Later while Restart waits on a security write: it stops waiting and does not restart.
  const stopWaiting = () => {
    cancelledRef.current = true
    close()
    void bridge.cancelRestart?.()
  }

  // `state.message` after a refused admission is main's code: never read out raw.
  const status = failureText ?? (rolledBack ? rolledBackText : diskSpaceText ?? (refusal ? restartRefusalText(copy, refusal) : state.message)) ??
    copy.installFailed

  const showStatus = failureText !== null || Boolean(state.notAppliedVersion) || errorContext === 'install' || diskSpaceText !== null

  // The way through a refusal that waiting won't clear: a fixed build, or the full download.
  const wayThrough = refusalKind === 'workPair' || refusalKind === 'owner'
    ? { label: copy.check, run: () => {close(); void bridge.checkUpdates()} }
    : refusalKind === 'unavailable'
      ? { label: copy.downloadAtum, run: () => {close(); openReleaseHistory()} }
      : null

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
          {interrupts && !restarting && (
            <p className="text-xs text-(--atum-ink-muted)" data-atum-update-interrupts>{copy.restartInterrupts}</p>
          )}
          {plansQueued && (
            <p className="text-xs text-(--atum-ink-muted)" data-atum-update-plans-note>
              {matrixProviderUpdatesText(locale, 'providerUpdates.pill.dialogIncludedNote')}
            </p>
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
          {dialogBusy ? (
            <div className="space-y-2">
              <div className="flex items-center justify-end gap-2 text-sm text-(--atum-ink-muted)" role="status">
                <Spinner aria-hidden className="animate-spin motion-reduce:animate-none" size={16} />
                <span>{dialogBusyText}</span>
              </div>
              {selfHealing ? (
                <div className="flex flex-wrap items-center justify-end gap-2" data-atum-update-healing>
                  <Button onClick={stopWaiting} variant="ghost">{copy.later}</Button>
                </div>
              ) : waitingOnSecurity ? (
                <div className="flex flex-wrap items-center justify-end gap-2" data-atum-update-security-wait>
                  <p className="text-xs text-(--atum-ink-muted)">{warnings.restartWhenDone}</p>
                  <Button onClick={stopWaiting} variant="ghost">{copy.later}</Button>
                </div>
              ) : null}
            </div>
          ) : (
            <div className="space-y-2">
              {dialogFailureText && (
                <p
                  className={cn('text-xs', anyway || refusalKind === 'account' ? 'text-(--atum-ink-muted)' : 'text-(--atum-danger)')}
                  data-atum-update-refusal={openWorkText ? 'open_work' : refusalKind ?? undefined}
                  role="status"
                >
                  {dialogFailureText}
                </p>
              )}
              <div className="flex flex-wrap justify-end gap-2">
                <Button onClick={close} variant="ghost">{copy.later}</Button>
                {wayThrough && <Button onClick={wayThrough.run} variant="secondary">{wayThrough.label}</Button>}
                {canRetryDownload ? (
                  <Button autoFocus data-atum-update-retry onClick={() => void retryDownloadFromDialog()}>
                    {copy.retry}
                  </Button>
                ) : (
                  <Button
                    autoFocus
                    data-atum-update-anyway={anyway || undefined}
                    data-atum-update-retry={retryWrite || undefined}
                    disabled={!ready}
                    onClick={restartNow}
                  >
                    {anyway ? warnings.restartAnyway : retryWrite ? copy.retry : copy.restart}
                  </Button>
                )}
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
