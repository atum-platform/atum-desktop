import { useEffect, useRef, useState } from 'react'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { Switch } from '@/components/ui/switch'
import type { Locale } from '@/i18n'

import { type AtumUpdateChannel, type AtumUpdateStatus, formatUpdateRequiredGb } from '../../../shared/atum-update-flow'
import type { MatrixRestartOpenWork } from '../../../shared/matrix-desktop-services'
import { installFailureText, restartOpenWorkText, restartWarningsCopy } from '../../../shared/restart-warnings-copy'
import { SettingsRow } from '../settings-row'

import { restartRefusalKind, restartRefusalText, updateCopy, updateStateLabel } from './copy'

type UpdateAction = () => boolean | Promise<boolean>
type SetUpdateChannel = (channel: AtumUpdateChannel) => boolean | Promise<boolean>

export interface SoftwareUpdateProps {
  /** An account write in flight: holds Check and the channel. Never Restart; a refused Restart says its cause. */
  busy: boolean
  /** Later while Restart waits on a security write: it stops waiting and does not restart. */
  cancelRestart?: UpdateAction
  checkNow: UpdateAction
  currentVersion: string | null
  locale: Locale
  openDownload: UpdateAction
  /** The coded cause of the last refused restart (status `restartRefusal`), said in words after Restart fails. */
  refusal?: string | null
  /** Something running that the restart interrupts (status `interruptible`): Restart asks first, as T3 Code does. */
  interrupts?: boolean
  /** Open work the last Restart found (status `restartOpenWork`): named in a warning with Restart anyway. */
  openWork?: readonly MatrixRestartOpenWork[] | null
  /** Why the last update didn't install (status `installFailureCause`): said on this launch, with Retry. */
  installFailureCause?: string | null
  /** `anyway`: Restart anyway, after a warning. */
  restart: (anyway?: boolean) => boolean | Promise<boolean>
  /** A security write in flight (status `securityBusy`): a pending Restart says "Finishing security setup…". */
  securityBusy?: boolean
  setChannel: SetUpdateChannel
  status: AtumUpdateStatus
}

function updateFailureMessage(status: AtumUpdateStatus, text: ReturnType<typeof updateCopy>, installCause: string | null): string {
  if (status.error?.code === 'disk_space' && Number.isFinite(status.error.requiredBytes) && status.error.requiredBytes! > 0) {
    return text.diskSpaceNeeded(formatUpdateRequiredGb(status.error.requiredBytes!))
  }

  // A second failure points at the full download, and keeps the known cause beside it (Sol R1 P2).
  if (status.error?.recovery === 'manual_download') {
    return installCause ? `${installCause} ${text.stagingStalled}` : text.stagingStalled
  }

  if (status.error?.stage === 'install' && status.error.code === 'failed') {return installCause ?? text.installFailed}
  if (status.error?.code === 'failed' && status.error.stage === 'check') {return text.checkFailed}

  return {
    disk_space: text.diskSpace,
    failed: text.error,
    hash_mismatch: text.hashMismatch,
    transport: text.transport
  }[status.error?.code ?? 'failed']
}

function usable(action: UpdateAction): Promise<boolean> {
  return Promise.resolve()
    .then(action)
    .catch(() => false)
}

/** The Settings row is the only place download progress and retry detail appear. */
export function SoftwareUpdate({
  busy,
  cancelRestart,
  checkNow,
  currentVersion,
  installFailureCause,
  interrupts,
  locale,
  openDownload,
  openWork,
  refusal,
  restart,
  securityBusy,
  setChannel,
  status
}: SoftwareUpdateProps) {
  const text = updateCopy(locale)
  const warnings = restartWarningsCopy(locale)
  const [checking, setChecking] = useState(false)
  const [checkFailed, setCheckFailed] = useState(false)
  const [changingChannel, setChangingChannel] = useState(false)
  const [channelFailed, setChannelFailed] = useState(false)
  const [restarting, setRestarting] = useState(false)
  const [restartFailed, setRestartFailed] = useState(false)
  const [confirming, setConfirming] = useState(false)
  // Retry after an update that didn't install: once the retried version is ready again, restart to it.
  const [retryVersion, setRetryVersion] = useState<string | null>(null)
  const actionRef = useRef(false)
  // Later while Restart waited on a write: its `false` is the person's choice, not a refusal to explain.
  const cancelledRef = useRef(false)
  const statusStateRef = useRef(status.state)
  const previousStateRef = useRef(status.state)

  statusStateRef.current = status.state

  const selfHealing = restarting && (status.state === 'downloading' || status.state === 'preparing')
  const pendingCheck = checking || ['checking', 'downloading', 'preparing'].includes(status.state)
  const pendingRestart = restarting || status.state === 'restarting'
  const actionPending = pendingCheck || changingChannel || pendingRestart

  // Restart waits for a sign-in or security write, then goes ahead by itself (restart-refusal.ts `waitForRestartWrites`).
  const waitingOnSecurity = pendingRestart && !selfHealing && Boolean(securityBusy) && status.state !== 'restarting'

  const restartingText = selfHealing
    ? status.state === 'preparing' ? text.preparing : text.downloading(status.progress)
    : waitingOnSecurity
      ? warnings.finishingSecurity
      : busy && status.state !== 'restarting' ? warnings.finishingSignIn : text.restarting
  const installCause = status.state === 'error' ? installFailureText(locale, installFailureCause) : null

  const stateLabel = pendingRestart
    ? restartingText
    : checking
      ? text.checking
      : checkFailed
        ? text.checkFailed
        : status.state === 'error'
          ? updateFailureMessage(status, text, installCause)
          : updateStateLabel(status.state, text, status.progress, status.checkedAt)

  const runCheck = async () => {
    if (busy || pendingCheck || actionRef.current || status.state === 'unavailable') {
      return
    }

    // Retry after an update that didn't install restarts to it once it is ready again.
    if (status.state === 'error' && status.error?.stage === 'install' && status.version) {setRetryVersion(status.version)}

    actionRef.current = true
    setChecking(true)
    setCheckFailed(false)
    setCheckFailed(!(await usable(checkNow)))
    setChecking(false)
    actionRef.current = false
  }

  const runRestart = async (anyway = false) => {
    setConfirming(false)

    if (pendingRestart || actionRef.current || status.state !== 'downloaded') {
      return false
    }

    actionRef.current = true
    cancelledRef.current = false
    setRestarting(true)
    setRestartFailed(false)
    const restarted = await usable(() => restart(anyway))
    if (!restarted) {
      setRestarting(false)
      if (
        !cancelledRef.current &&
        statusStateRef.current !== 'downloading' &&
        statusStateRef.current !== 'preparing' &&
        statusStateRef.current !== 'error'
      ) {
        setRestartFailed(true)
      }
    }
    actionRef.current = false

    return restarted
  }

  const changeChannel = async (channel: AtumUpdateChannel) => {
    if (
      busy ||
      actionPending ||
      actionRef.current ||
      channel === status.channel ||
      (status.state !== 'idle' && status.state !== 'error')
    ) {
      return
    }

    actionRef.current = true
    setChangingChannel(true)
    setChannelFailed(false)
    const changed = await usable(() => setChannel(channel))
    setChannelFailed(!changed)
    setChangingChannel(false)
    actionRef.current = false
  }

  const canRestart = status.state === 'downloaded'

  useEffect(() => {
    const previous = previousStateRef.current

    previousStateRef.current = status.state

    if (
      status.state === 'error' ||
      status.state === 'downloading' ||
      status.state === 'preparing' ||
      status.state === 'restarting' ||
      (status.state === 'downloaded' && previous !== 'downloaded')
    ) {
      setRestartFailed(false)
    }

    if (status.state !== 'idle') {
      setCheckFailed(false)
    }
  }, [status.state])

  useEffect(() => {
    if (!retryVersion || status.state !== 'downloaded' || status.version !== retryVersion) {return}

    setRetryVersion(null)

    if (interrupts) {setConfirming(true)} else {void runRestart()}
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once per retried version reaching `downloaded`
  }, [retryVersion, status.state, status.version])

  // Open work is a warning with Restart anyway (owner ruling 2026-12-12). A sign-in or security write is never
  // overridden: once it failed or outlasted its wait, the way through is Try again.
  const openWorkText = restartFailed && openWork && openWork.length > 0 ? restartOpenWorkText(locale, openWork) : null
  const anyway = openWorkText !== null
  const refusalKind = restartFailed && !openWorkText ? restartRefusalKind(refusal) : null
  const retryWrite = refusalKind === 'account' || refusalKind === 'securityFailed' || refusalKind === 'securityTimeout' ||
    refusalKind === 'expired'
  const manualRecovery = status.state === 'error' && status.error?.recovery === 'manual_download'
  const showProgress = status.state === 'downloading' || status.state === 'preparing'

  return (
    <div data-software-update>
      <SettingsRow
        control={
          canRestart ? (
            <Button
              disabled={pendingRestart}
              onClick={() => (interrupts ? setConfirming(true) : void runRestart())}
              size="sm"
            >
              {pendingRestart ? restartingText : text.restartToUpdate}
            </Button>
          ) : (
            <span className="flex flex-wrap justify-end gap-2">
              {manualRecovery && installCause && (
                <Button data-update-retry disabled={busy || pendingCheck || pendingRestart} onClick={() => void runCheck()} size="sm" variant="ghost">
                  {text.retry}
                </Button>
              )}
              <Button
                disabled={busy || pendingCheck || pendingRestart || status.state === 'unavailable'}
                onClick={() => void (manualRecovery ? usable(openDownload) : runCheck())}
                size="sm"
                variant="secondary"
              >
                {manualRecovery ? text.downloadAtum : status.state === 'error' || checkFailed ? text.retry : text.check}
              </Button>
            </span>
          )
        }
        help={
          <span data-update-status role="status">
            {pendingRestart
              ? restartingText
              : status.state === 'downloaded' && status.version
                ? text.versionReady(status.version)
                : currentVersion
                  ? `${text.currentVersion(currentVersion)} · ${stateLabel}`
                  : stateLabel}
          </span>
        }
        title={text.softwareUpdate}
      />
      {showProgress && (
        <div className="atum-settings-item-note" data-update-progress>
          {status.state === 'preparing' ? (
            <>
              <progress aria-label={text.preparing} />
              <span>{text.preparing}</span>
            </>
          ) : (
            <>
              <progress aria-label={text.download} max={100} value={status.progress ?? 0} />
              <span>{text.downloading(status.progress)}</span>
            </>
          )}
          {selfHealing && cancelRestart && (
            <Button
              onClick={() => {
                cancelledRef.current = true
                void usable(() => cancelRestart())
              }}
              size="sm"
              variant="ghost"
            >
              {text.later}
            </Button>
          )}
        </div>
      )}
      {waitingOnSecurity && (
        <div className="atum-settings-item-note" data-update-security-wait>
          <p>{warnings.restartWhenDone}</p>
          <Button
            onClick={() => {
              cancelledRef.current = true
              void usable(() => cancelRestart?.() ?? false)
            }}
            size="sm"
            variant="ghost"
          >
            {text.later}
          </Button>
        </div>
      )}
      {restartFailed && canRestart ? (
        <div className="atum-settings-item-note" data-update-refusal={openWorkText ? 'open_work' : undefined}>
          <p role="status">{openWorkText ?? restartRefusalText(text, refusal)}</p>
          {anyway && canRestart && !pendingRestart && (
            <Button onClick={() => void runRestart(true)} size="sm" variant="secondary">{warnings.restartAnyway}</Button>
          )}
          {retryWrite && canRestart && !pendingRestart && (
            <Button data-update-retry onClick={() => void runRestart()} size="sm" variant="secondary">{text.retry}</Button>
          )}
        </div>
      ) : null}
      <Dialog onOpenChange={open => {if (!open) {setConfirming(false)}}} open={confirming && canRestart && !pendingRestart}>
        <DialogContent className="max-w-sm" data-update-restart-confirm>
          <DialogTitle>{text.restartToUpdate}</DialogTitle>
          <DialogDescription>{text.restartInterrupts}</DialogDescription>
          <div className="flex flex-wrap justify-end gap-2">
            <Button onClick={() => setConfirming(false)} variant="ghost">{text.later}</Button>
            <Button autoFocus onClick={() => void runRestart()}>{text.restart}</Button>
          </div>
        </DialogContent>
      </Dialog>
      <SettingsRow
        as="label"
        control={
          <Switch
            aria-label={text.beta}
            checked={status.channel === 'beta'}
            disabled={busy || actionPending || (status.state !== 'idle' && status.state !== 'error')}
            onCheckedChange={checked => void changeChannel(checked ? 'beta' : 'latest')}
          />
        }
        help={text.betaHelp}
        title={text.beta}
      />
      {channelFailed && (
        <p className="atum-settings-item-note" role="status">
          {text.channelFailed}
        </p>
      )}
    </div>
  )
}

/** The rail stays quiet until a downloaded update needs a deliberate restart. */
