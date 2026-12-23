import { Button } from '@/components/ui/button'
import { Loader } from '@/components/ui/loader'
import { useI18n } from '@/i18n'

import type { CompanyOnboardingErrorCode } from '../../../shared/matrix-company-onboarding'

import { companyOnboardingCopy } from './company-onboarding-copy'

export type CompanyCreateCosPhase = 'preparing' | 'greeting_pending' | 'verifying_room' | 'failed'

export interface CompanyCreateCosPaneProps {
  readonly botName: string
  readonly companyName: string
  readonly defaultChannelLabel?: string
  readonly phase: CompanyCreateCosPhase
  readonly retrying: boolean
  readonly errorCode?: CompanyOnboardingErrorCode | 'room_not_ready'
  readonly onRetry: () => void
  readonly onOpenDefaultChannel?: () => void
}

/**
 * Truthful post-create CoS DM convergence status surface (REQ-TEAMSPACE-SIMPLE-BASE-01 Slice S4).
 * Keeps the CoS DM destination active while joining/verifying room readiness, gates sending
 * until verified ready, and retries onboarding ONLY on failure (never re-submitting create).
 */
export function CompanyCreateCosPane({
  botName,
  companyName,
  defaultChannelLabel,
  phase,
  retrying,
  errorCode,
  onRetry,
  onOpenDefaultChannel
}: CompanyCreateCosPaneProps) {
  const { locale } = useI18n()
  const copy = companyOnboardingCopy(locale)

  if (phase === 'failed') {
    return (
      <div
        className="m-auto grid max-w-md justify-items-center gap-3 rounded-(--atum-r-card) bg-(--atum-card) p-6 text-center shadow-(--atum-glass-edge)"
        data-matrix-company-create-cos-pane="failed"
        data-send-gated="true"
        role="alert"
      >
        <h2 className="text-(length:--atum-t-title) font-semibold text-(--atum-ink)">
          {copy.failedTitle(botName)}
        </h2>
        <p className="text-sm text-(--atum-ink-muted)">
          {copy.failedBody(companyName)}
        </p>
        {errorCode && (
          <p className="text-xs text-destructive" data-matrix-company-create-cos-error>
            {copy.errorMessage(errorCode)}
          </p>
        )}
        <div className="mt-1 flex flex-wrap justify-center gap-2">
          <Button
            data-matrix-company-create-cos-retry
            disabled={retrying}
            onClick={onRetry}
            size="sm"
            variant="secondary"
          >
            {retrying ? copy.retryingLabel : copy.retryAction}
          </Button>
          {onOpenDefaultChannel && defaultChannelLabel && (
            <Button
              data-matrix-company-create-cos-fallback
              disabled={retrying}
              onClick={onOpenDefaultChannel}
              size="sm"
              variant="text"
            >
              {copy.openDefaultChannelAction(defaultChannelLabel)}
            </Button>
          )}
        </div>
      </div>
    )
  }

  const title =
    phase === 'verifying_room'
      ? copy.verifyingRoomTitle(botName)
      : phase === 'greeting_pending'
        ? copy.greetingPendingTitle(botName)
        : copy.preparingTitle(botName)

  const body =
    phase === 'verifying_room'
      ? copy.verifyingRoomBody
      : phase === 'greeting_pending'
        ? copy.greetingPendingBody
        : copy.preparingBody(companyName)

  return (
    <div
      className="m-auto grid max-w-md justify-items-center gap-3 rounded-(--atum-r-card) bg-(--atum-card) p-6 text-center shadow-(--atum-glass-edge)"
      data-matrix-company-create-cos-pane={phase}
      data-send-gated="true"
      role="status"
    >
      <Loader aria-hidden className="size-5" label={title} role="presentation" size="sm" />
      <h2 className="text-(length:--atum-t-title) font-semibold text-(--atum-ink)">
        {title}
      </h2>
      <p className="text-sm text-(--atum-ink-muted)">
        {body}
      </p>
      <p className="text-xs text-(--atum-ink-muted)" data-matrix-company-create-cos-send-gated>
        {copy.sendGatedHint}
      </p>
    </div>
  )
}
