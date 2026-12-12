import { useStore } from '@nanostores/react'
import { atom } from 'nanostores'
import { useEffect, useMemo, useRef, useState } from 'react'

import { useProviderUpdates } from '@/app/connections/provider-updates-store'
import { Button } from '@/components/ui/button'
import { writeClipboardText } from '@/components/ui/copy-button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { NoticeBand } from '@/components/ui/error-state'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { Tip } from '@/components/ui/tooltip'
import { useI18n } from '@/i18n'
import { Info } from '@/lib/icons'

import { providerUpdatesPillState } from '../../shared/matrix-provider-updates'

import { ATUM_LINKS } from './atum-links'
import { $matrixDesktopServices, useMatrixDesktopServicesCopy } from './desktop-services'
import { useMatrixSettingsCopy } from './settings-copy'
import { useSettingsIndexCopy } from './settings-index-copy'
import { requestMatrixSettings } from './settings-requests'
import { SettingsLinkRow, SettingsRow, SettingsSection } from './settings-row'
import { SoftwareUpdate } from './updates/presentation'
import { SidebarUpdatePill, UPDATE_RELEASE_HISTORY } from './updates/sidebar-pill'

/** The feedback sheet: opened from the account menu or Settings, mounted once by the rail. */
export const $matrixFeedbackOpen = atom(false)

/** The one install-wide choice: whether usage counts and error details are shared. */
function useUsageSharing() {
  const status = useStore($matrixDesktopServices)
  const [writing, setWriting] = useState(false)
  const [failed, setFailed] = useState(false)

  const set = async (enabled: boolean) => {
    if (writing) {
      return
    }

    setWriting(true)
    setFailed(false)

    try {
      $matrixDesktopServices.set(await window.atumDesktopServices!.setEnabled(enabled))
    } catch {
      setFailed(true)
    } finally {
      setWriting(false)
    }
  }

  return { failed, set, status, writing }
}

/** Preserve user-visible identity, state and recovery behavior across connection changes. */
export function MatrixUsageSharing() {
  const copy = useMatrixDesktopServicesCopy()
  const { failed, set, status, writing } = useUsageSharing()

  if (!status || !window.atumDesktopServices) {
    return null
  }

  return (
    <div className="min-w-0" data-matrix-usage-sharing>
      <div className="flex min-w-0 items-center gap-0.5 text-(length:--atum-t-caption) text-(--atum-ink-muted)">
        <label className="flex min-w-0 cursor-pointer items-center gap-2 transition-colors hover:text-(--atum-ink-soft)">
          <Switch
            aria-label={copy.share}
            checked={status.reporting.enabled}
            disabled={writing}
            onCheckedChange={enabled => void set(enabled)}
            size="xs"
          />
          <span className="truncate">{copy.share}</span>
        </label>
        <Tip label={copy.shareHelp}>
          <button
            aria-label={copy.shareHelp}
            className="grid size-6 shrink-0 place-items-center rounded-full transition-colors hover:bg-(--atum-hover) hover:text-(--atum-ink-soft)"
            type="button"
          >
            <Info aria-hidden className="size-3.5" />
          </button>
        </Tip>
      </div>
      {failed && (
        <p className="mt-1 text-(length:--atum-t-caption) text-(--atum-danger)" role="status">
          {copy.preferenceFailed}
        </p>
      )}
    </div>
  )
}

/**
 * Settings › General › Updates: the version and its software update (owner 2026-11-28: "versions and
 * updates should probably be in General"). The same updater the rail's update button runs.
 */
export function MatrixUpdateSettings() {
  const settings = useMatrixSettingsCopy()
  const status = useStore($matrixDesktopServices)
  const { locale } = useI18n()

  if (!status || !window.atumDesktopServices) {
    return null
  }

  return (
    <SettingsSection data-matrix-desktop-services title={settings.updates}>
      <SoftwareUpdate
        busy={status.busy}
        cancelRestart={() => window.atumDesktopServices!.cancelRestart?.() ?? false}
        checkNow={() => window.atumDesktopServices!.checkUpdates()}
        currentVersion={status.version}
        installFailureCause={status.installFailureCause}
        interrupts={status.interruptible}
        locale={locale}
        openDownload={() => window.atumMatrix.openLink(ATUM_LINKS.download).then(() => true)}
        openWork={status.restartOpenWork}
        refusal={status.restartRefusal}
        restart={anyway =>
          window.atumDesktopServices!.restart(status.update.version ?? undefined, anyway ? { anyway: true } : undefined)}
        securityBusy={status.securityBusy}
        setChannel={channel => window.atumDesktopServices!.setUpdateChannel(channel)}
        status={status.update}
      />
    </SettingsSection>
  )
}

/**
 * Settings › Privacy & security › Reporting (plan slice 2): whether usage counts and error details are shared. A diagnostic
 * consent, so it sits with the other privacy choices, apart from the installed build and its update (General).
 */
export function MatrixReportingSettings() {
  const copy = useMatrixDesktopServicesCopy()
  const index = useSettingsIndexCopy()
  const { failed, set, status, writing } = useUsageSharing()

  if (!status || !window.atumDesktopServices) {
    return null
  }

  return (
    <SettingsSection data-matrix-reporting title={index.reporting}>
      <div className="atum-settings-item">
        <SettingsRow
          as="label"
          control={
            <Switch
              aria-label={copy.share}
              checked={status.reporting.enabled}
              disabled={writing}
              onCheckedChange={enabled => void set(enabled)}
            />
          }
          help={copy.shareHelp}
          title={copy.share}
        />
        {failed && (
          <NoticeBand role="status" tone="notice">
            {copy.preferenceFailed}
          </NoticeBand>
        )}
      </div>
    </SettingsSection>
  )
}

/**
 * Settings › Help: "Help improve Atum", the way to send feedback. Feedback opens its own sheet, so Settings steps aside.
 * Sharing usage moved to Privacy & security › Reporting; the version and its update live in General.
 */
export function MatrixDesktopSettings({ onOpenFeedback }: { onOpenFeedback(): void }) {
  const copy = useMatrixDesktopServicesCopy()
  const settings = useMatrixSettingsCopy()
  const status = useStore($matrixDesktopServices)

  if (!status || !window.atumDesktopServices || !status.reporting.configured) {
    return null
  }

  return (
    <SettingsSection title={settings.improve}>
      <SettingsLinkRow data-matrix-open-feedback onClick={onOpenFeedback}>
        {copy.feedbackOpen}
      </SettingsLinkRow>
    </SettingsSection>
  )
}

/**
 * The feedback note itself: a short message, sent as it is. Nothing else is attached; the
 * diagnostic ID support may ask for is one quiet "copy" away, never printed. A reply that
 * arrives after the form is gone belongs to no one. Used by the sheet below, and in place
 * where a sheet would sit under the surface that asks (the launch).
 */
export function MatrixFeedbackForm({ onClose }: { onClose(): void }) {
  const status = useStore($matrixDesktopServices)
  const copy = useMatrixDesktopServicesCopy()
  const { t } = useI18n()
  const [message, setMessage] = useState('')

  const [state, setState] = useState<'failed' | 'idle' | 'sending' | 'sent'>('idle')

  const [copied, setCopied] = useState(false)
  const live = useRef(true)

  useEffect(() => {
    live.current = true

    return () => {
      live.current = false
    }
  }, [])

  useEffect(() => {
    if (!copied) {
      return
    }

    const timer = setTimeout(() => setCopied(false), 1800)

    return () => clearTimeout(timer)
  }, [copied])

  const send = async () => {
    if (state === 'sending' || !message.trim()) {
      return
    }

    let result: 'failed' | 'sent'

    setState('sending')

    try {
      result = (await window.atumDesktopServices!.feedback(message.trim())).sent ? 'sent' : 'failed'
    } catch {
      result = 'failed'
    }

    if (live.current) {
      setState(result)
    }
  }

  const diagnosticId = status?.reporting.diagnosticId

  if (state === 'sent') {
    return (
      <div data-matrix-feedback-sent>
        <p className="mt-2 text-(length:--atum-t-body) text-(--atum-ink-muted)" role="status">
          {copy.feedbackSent}
        </p>
        <div className="mt-6 flex justify-end">
          <Button onClick={onClose}>{t.common.done}</Button>
        </div>
      </div>
    )
  }

  return (
    <div data-matrix-feedback-form>
      <Textarea
        aria-label={copy.feedback}
        autoFocus
        className="atum-input atum-feedback-text mt-4"
        disabled={state === 'sending'}
        maxLength={4000}
        onChange={event => setMessage(event.target.value)}
        onKeyDown={event => {
          if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
            event.preventDefault()
            void send()
          }
        }}
        placeholder={copy.feedbackPlaceholder}
        value={message}
      />
      {state === 'failed' && (
        <NoticeBand className="mt-3" role="status" tone="notice">
          {copy.feedbackFailed}
        </NoticeBand>
      )}
      <div className="mt-5 flex items-center gap-2">
        <span className="min-w-0 flex-1">
          {diagnosticId && (
            <Button
              data-matrix-copy-diagnostic
              onClick={() => {
                void writeClipboardText(diagnosticId)
                  .then(() => live.current && setCopied(true))
                  .catch(() => {})
              }}
              size="inline"
              variant="text"
            >
              {copied ? copy.diagnosticCopied : copy.copyDiagnostic}
            </Button>
          )}
        </span>
        <Button onClick={onClose} variant="text">
          {t.common.cancel}
        </Button>
        <Button disabled={state === 'sending' || !message.trim()} onClick={() => void send()}>
          {copy.feedbackSend}
        </Button>
      </div>
    </div>
  )
}

/** Send feedback as a sheet of its own. Closing it discards the draft. */
export function MatrixFeedbackDialog() {
  const open = useStore($matrixFeedbackOpen)
  const status = useStore($matrixDesktopServices)
  const copy = useMatrixDesktopServicesCopy()

  if (!status?.reporting.configured || !window.atumDesktopServices) {
    return null
  }

  const close = () => $matrixFeedbackOpen.set(false)

  return (
    <Dialog onOpenChange={value => $matrixFeedbackOpen.set(value)} open={open}>
      <DialogContent className="atum-feedback-sheet" data-matrix-feedback>
        <DialogTitle>{copy.feedback}</DialogTitle>
        <DialogDescription className="sr-only">{copy.feedbackPlaceholder}</DialogDescription>
        <MatrixFeedbackForm onClose={close} />
      </DialogContent>
    </Dialog>
  )
}

/** One native-authoritative update control at the rail foot. */
export function MatrixUpdateFooter() {
  const status = useStore($matrixDesktopServices)
  const { locale } = useI18n()
  const bridge = window.atumDesktopServices

  const actions = useMemo(() => bridge?.downloadUpdate ? {
    checkUpdates: bridge.checkUpdates, downloadUpdate: bridge.downloadUpdate, restart: bridge.restart,
    cancelRestart: bridge.cancelRestart
  } : null, [bridge])
  // Background AI plan updates fold into this same pill; there is no second update control (REQ-PROVIDER-AUTO-UPDATE-01).
  const providerUpdates = useProviderUpdates(window.atumMatrix?.work)
  const plans = providerUpdatesPillState(providerUpdates)
  const plansQueued = Boolean(providerUpdates?.plans.some(each =>
    each.state === 'available' || each.state === 'failed' || each.state === 'updating' || each.state === 'waiting_for_turn'))

  if (!status?.desktopUpdate || !actions) {return null}

  return (
    <SidebarUpdatePill
      bridge={actions}
      busy={status.busy}
      installFailureCause={status.installFailureCause}
      interrupts={status.interruptible}
      locale={locale}
      openAiPlans={() => requestMatrixSettings('aiPlans')}
      openReleaseHistory={() => void window.atumMatrix.openLink(UPDATE_RELEASE_HISTORY)}
      openWork={status.restartOpenWork}
      plans={plans}
      plansQueued={plansQueued}
      refusal={status.restartRefusal}
      securityBusy={status.securityBusy}
      state={status.desktopUpdate}
    />
  )
}
