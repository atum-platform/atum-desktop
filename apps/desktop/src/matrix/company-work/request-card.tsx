import { useState } from 'react'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'

import type { CompanyWorkAuthority } from '../../../shared/company-work/protocol'
import type { CompanyWorkCopy } from '../company-work-copy'

import { requestPresentation } from './model'
import { WorkNotice } from './parts'
import {
  type CompanyWorkDenyResult,
  type CompanyWorkRequestItem,
  type CompanyWorkRoster,
  teammateErrorCode
} from './teammate'

export interface CompanyWorkRequestCardProps {
  authority: CompanyWorkAuthority | null
  copy: CompanyWorkCopy
  onDeny: (requestId: string) => Promise<CompanyWorkDenyResult>
  request: CompanyWorkRequestItem
  roster: CompanyWorkRoster
  viewerRef: string | null
}

/**
 * A pending approval or question (G-ACP HOLD): the immutable evidence exactly as the host sent it,
 * Deny when this person may act (with or without evidence), and the Review on host disclosure.
 * v1 draws no remote Allow once and no answer form; approvals and answers happen on the company Mac.
 */
export function CompanyWorkRequestCard({ authority, copy, onDeny, request, roster, viewerRef }: CompanyWorkRequestCardProps) {
  const [confirming, setConfirming] = useState(false)
  const [localDelivery, setLocalDelivery] = useState<CompanyWorkDenyResult['delivery'] | null>(null)
  const [resolvedElsewhere, setResolvedElsewhere] = useState(false)
  const view = requestPresentation(copy, request, { authority, roster, viewerRef, localDelivery })
  const evidence = request.evidence

  return (
    <div
      className="grid gap-2 rounded-(--atum-r-card) border border-(--atum-line) p-3"
      data-company-work-request={request.kind}
      data-request-status={request.status}
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-medium text-(--atum-ink)">{view.title}</span>
        {view.badge && <Badge data-company-work-request-badge variant="muted">{view.badge}</Badge>}
        {request.kind === 'approval' && request.status === 'pending' && view.badge !== copy.requestReviewOnHostBadge && (
          <Badge variant="muted">{copy.requestReviewOnHostBadge}</Badge>
        )}
      </div>

      {evidence && (evidence.command || evidence.cwd || evidence.details) && (
        <div className="grid gap-1 text-xs" data-company-work-request-evidence>
          {evidence.command && <pre className="overflow-x-auto whitespace-pre-wrap break-all font-mono">{evidence.command}</pre>}
          {evidence.cwd && <pre className="overflow-x-auto whitespace-pre-wrap break-all font-mono text-(--atum-ink-muted)">{evidence.cwd}</pre>}
          {evidence.details && <pre className="overflow-x-auto whitespace-pre-wrap break-all font-mono">{evidence.details}</pre>}
        </div>
      )}

      {view.note && <p className="text-xs text-(--atum-ink-muted)" data-company-work-review-on-host>{view.note}</p>}
      {resolvedElsewhere && <WorkNotice>{copy.requestAlreadyResolvedNotice}</WorkNotice>}
      {view.status && !resolvedElsewhere && <WorkNotice>{view.status}</WorkNotice>}

      {view.denyAvailable && !resolvedElsewhere && (
        <div>
          <Button data-company-work-deny onClick={() => setConfirming(true)} size="sm" variant="outline">
            {copy.requestDenyAction}
          </Button>
        </div>
      )}

      <ConfirmDialog
        busyLabel={copy.requestDenyingAction}
        cancelLabel={copy.cancelAction}
        confirmLabel={copy.requestDenyConfirmAction}
        description={copy.requestDenyConfirmBody}
        destructive
        doneLabel={copy.doneAction}
        onClose={() => setConfirming(false)}
        onConfirm={async () => {
          try {
            const result = await onDeny(request.id)
            setLocalDelivery(result.delivery)
          } catch (error) {
            if (teammateErrorCode(error) === 'already_resolved') {
              setResolvedElsewhere(true)

              return
            }

            throw new Error(teammateErrorCode(error) === 'rate_limited' ? copy.errorRateLimited : copy.requestStatusDeliveryFailed)
          }
        }}
        open={confirming}
        title={copy.requestDenyConfirmTitle}
      />
    </div>
  )
}
