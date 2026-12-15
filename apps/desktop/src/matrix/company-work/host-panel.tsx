import { useState } from 'react'

import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'

import type {
  CompanyWorkDesignationTarget,
  CompanyWorkHostMode,
  CompanyWorkHostSnapshot,
  MatrixCompanyWorkBridge
} from '../../../shared/company-work/ipc'
import { COMPANY_WORK_CUSTODY_ATTESTATION } from '../../../shared/company-work/protocol'
import { type CompanyWorkCopy, companyWorkFormat } from '../company-work-copy'

import { companyWorkCustodyHere, hostModeText, personalFloorNeedsAcceptance } from './model'
import { WorkCard, WorkNotice } from './parts'

export type { CompanyWorkDesignationTarget }

export type CompanyWorkDesignationTargetResolver = (companyProjectId: string) => Promise<CompanyWorkDesignationTarget | null>

export interface CompanyWorkProjectOption {
  id: string
  displayName: string
}

export interface CompanyWorkHostPanelProps {
  bridge: MatrixCompanyWorkBridge
  companyId: string
  companyName: string
  copy: CompanyWorkCopy
  /** Owner or admin of this company. */
  manages: boolean
  onRefresh: () => void
  projects: readonly CompanyWorkProjectOption[]
  snapshot: CompanyWorkHostSnapshot
  /** Absent until a host bridge supplies the Work project and digests: Designate and Resume stay hidden. */
  designationTarget?: CompanyWorkDesignationTargetResolver
}

/** IPC refusals arrive as `Error invoking remote method …: Error: <code>`; map the ones with their own words. */
function hostErrorText(copy: CompanyWorkCopy, error: unknown): string {
  const message = error instanceof Error ? error.message : ''

  if (/cleanup_required|custody_conflict/u.test(message)) {
    return copy.hostModeRefusedOtherProjectBody
  }

  if (/policy|managed_connect/u.test(message)) {
    return copy.hostModeRefusedPolicyLinkBody
  }

  if (/device_not_registered/u.test(message)) {
    return copy.entrySetupMacBody
  }

  if (/rate_limited/u.test(message)) {
    return copy.errorRateLimited
  }

  if (/capability_off/u.test(message)) {
    return copy.entryWorkOffBody
  }

  return copy.errorActionUnavailable
}

/** Host mode as drawn for this company: another company's custody reads as the one-project refusal. */
export function effectiveHostMode(snapshot: CompanyWorkHostSnapshot, companyId: string): CompanyWorkHostMode {
  if (snapshot.custody.present && (snapshot.custody.corrupt || snapshot.custody.company !== companyId)) {
    return 'refused_custody_conflict'
  }

  return snapshot.hostMode
}

/**
 * This Mac as a company host (§14 level 10) and its custody controls: designate, resume, release,
 * finish an authorized erase, and the Personal Work floor (locked while designated; drain then
 * fresh acceptance after an erase). Every button calls the D1-host bridge; none is drawn without it.
 */
export function CompanyWorkHostPanel({
  bridge,
  companyId,
  companyName,
  copy,
  designationTarget,
  manages,
  onRefresh,
  projects,
  snapshot
}: CompanyWorkHostPanelProps) {
  const [dialog, setDialog] = useState<'designate' | 'resume' | 'release' | 'cleanup' | null>(null)
  const [notice, setNotice] = useState<{ text: string; tone: 'alert' | 'status' } | null>(null)
  const [floorBusy, setFloorBusy] = useState(false)
  const mode = effectiveHostMode(snapshot, companyId)
  const text = hostModeText(copy, mode)
  const here = companyWorkCustodyHere(snapshot, companyId)
  const projectId = snapshot.designation?.companyProject ?? (here ? snapshot.custody.companyProject : undefined)
  const projectName = projects.find(project => project.id === projectId)?.displayName ?? null
  const capable = snapshot.capability.capable
  const floor = snapshot.personalFloor
  const cleanup = snapshot.cleanup
  const custodyDesignation = snapshot.designation?.id ?? snapshot.custody.designation
  const custodyHome = snapshot.designation?.homeId ?? snapshot.custody.homeId

  const canDesignate = manages && capable && Boolean(designationTarget) && mode === 'not_designated' && !snapshot.custody.present && projects.length > 0
  const canResume = manages && capable && Boolean(designationTarget) && here && Boolean(custodyDesignation && projectId) &&
    (mode === 'suspended' || mode === 'sealed') && cleanup.status !== 'erase_required'
  const canRelease = manages && here && (mode === 'active' || mode === 'suspended')
  const canCleanup = manages && here && mode === 'cleanup_pending' && Boolean(custodyHome && custodyDesignation) &&
    cleanup.pendingTransition !== null && cleanup.pendingKind !== null
  const floorNeedsAcceptance = personalFloorNeedsAcceptance(snapshot)

  const body = mode === 'active'
    ? projectName ? companyWorkFormat.hostModeActiveBody(copy, projectName, companyName) : ''
    : text.body

  const reaccept = async () => {
    setFloorBusy(true)
    setNotice(null)

    try {
      // Drain at the old floor first; acceptance only ever follows a completed drain (§4.4, R4-2).
      const drained = await bridge.drainPersonalFloor()

      if (!drained || drained.drainRequired !== false || drained.companyHost !== false ||
          drained.cutoffPending !== false || drained.routeEpoch === null ||
          drained.minimumAcceptanceEpoch === null || drained.routeEpoch < drained.minimumAcceptanceEpoch) {
        throw new Error('drain_incomplete')
      }

      if (drained.freshAcceptanceRequired) {await bridge.acceptPersonalFloor()}
      onRefresh()
    } catch (error) {
      setNotice({ text: hostErrorText(copy, error), tone: 'alert' })
    } finally {
      setFloorBusy(false)
    }
  }

  return (
    <WorkCard data-company-work-host-panel data-host-mode={mode}>
      <div className="flex items-start justify-between gap-3">
        <div className="grid gap-1">
          <h3 className="text-sm font-semibold text-(--atum-ink)">{text.title}</h3>
          {body && <p className="text-sm text-(--atum-ink-muted)">{body}</p>}
          {mode === 'cleanup_pending' && cleanup.pendingKind === 'erase' && (
            <p className="text-xs text-(--atum-ink-muted)">{copy.eraseDialogWarning}</p>
          )}
        </div>
        {mode === 'designating' && <span className="text-xs text-(--atum-ink-muted)" role="status">{copy.designateConfirmingAction}</span>}
      </div>

      {floor?.companyHost && (
        <div className="grid gap-1 border-t border-(--atum-line) pt-2" data-company-work-personal-locked>
          <p className="text-sm font-medium text-(--atum-ink)">{copy.personalWorkLockedOnCompanyHostTitle}</p>
          <p className="text-sm text-(--atum-ink-muted)">{companyWorkFormat.personalWorkLockedOnCompanyHostBody(copy, companyName)}</p>
        </div>
      )}

      {floorNeedsAcceptance && (
        <div className="grid gap-1 border-t border-(--atum-line) pt-2" data-company-work-personal-reaccept>
          <p className="text-sm font-medium text-(--atum-ink)">{copy.personalWorkReacceptAfterEraseTitle}</p>
          <p className="text-sm text-(--atum-ink-muted)">{copy.personalWorkReacceptAfterEraseBody}</p>
          <div>
            <Button disabled={floorBusy} onClick={() => void reaccept()} size="sm" variant="secondary">
              {copy.personalWorkReacceptAction}
            </Button>
          </div>
        </div>
      )}

      {notice && <WorkNotice tone={notice.tone}>{notice.text}</WorkNotice>}

      <div className="flex flex-wrap gap-2">
        {canDesignate && (
          <Button onClick={() => setDialog('designate')} size="sm">{copy.designateAction}</Button>
        )}
        {canResume && (
          <Button onClick={() => setDialog('resume')} size="sm">{copy.resumeAction}</Button>
        )}
        {canCleanup && (
          <Button onClick={() => setDialog('cleanup')} size="sm" variant="destructive">{copy.hostModeCleanupCompleteAction}</Button>
        )}
        {canRelease && (
          <Button onClick={() => setDialog('release')} size="sm" variant="outline">{copy.releaseAction}</Button>
        )}
        {(mode === 'error' || here) && (
          <Button onClick={onRefresh} size="sm" variant="ghost">{mode === 'error' ? copy.retryAction : copy.refreshAction}</Button>
        )}
      </div>

      {designationTarget && ((dialog === 'designate' && canDesignate) || (dialog === 'resume' && canResume)) && (
        <CustodyDialog
          companyName={companyName}
          copy={copy}
          kind={dialog}
          onClose={() => setDialog(null)}
          onConfirm={async selectedProjectId => {
            const target = await designationTarget(selectedProjectId)

            if (!target) {
              throw new Error(copy.errorActionUnavailable)
            }

            try {
              if (dialog === 'designate') {
                await bridge.designateHost({
                  company: companyId,
                  companyProject: selectedProjectId,
                  ...target,
                  custodyAttestation: COMPANY_WORK_CUSTODY_ATTESTATION
                })
              } else {
                await bridge.resumeHost({
                  company: companyId,
                  companyProject: selectedProjectId,
                  designation: custodyDesignation!,
                  ...target,
                  custodyAttestation: COMPANY_WORK_CUSTODY_ATTESTATION
                })
              }
            } catch (error) {
              throw new Error(hostErrorText(copy, error))
            }

            const name = projects.find(project => project.id === selectedProjectId)?.displayName ?? ''
            setNotice({
              text: dialog === 'designate'
                ? companyWorkFormat.designateSuccessToast(copy, name)
                : companyWorkFormat.resumeSuccessToast(copy, name),
              tone: 'status'
            })
            onRefresh()
          }}
          projects={dialog === 'resume' ? projects.filter(project => project.id === projectId) : projects}
        />
      )}

      <ConfirmDialog
        busyLabel={copy.releaseConfirmingAction}
        cancelLabel={copy.cancelAction}
        confirmLabel={copy.releaseConfirmAction}
        description={copy.releaseDialogBody}
        destructive
        doneLabel={copy.doneAction}
        onClose={() => setDialog(null)}
        onConfirm={async () => {
          try {
            await bridge.sealHost('release')
          } catch (error) {
            throw new Error(hostErrorText(copy, error))
          }

          setNotice({ text: copy.releaseSuccessToast, tone: 'status' })
          onRefresh()
        }}
        open={dialog === 'release'}
        title={copy.releaseDialogTitle}
      />

      <ConfirmDialog
        busyLabel={copy.cleanupConfirmingAction}
        cancelLabel={copy.cancelAction}
        confirmLabel={copy.cleanupConfirmAction}
        description={copy.cleanupDialogBody}
        destructive
        doneLabel={copy.doneAction}
        onClose={() => setDialog(null)}
        onConfirm={async () => {
          if (!custodyHome || !custodyDesignation || cleanup.pendingTransition === null || cleanup.pendingKind === null) {
            throw new Error(copy.errorActionUnavailable)
          }

          let after: CompanyWorkHostSnapshot

          try {
            after = await bridge.executeCleanup({
              homeId: custodyHome,
              designation: custodyDesignation,
              transition: cleanup.pendingTransition,
              cleanupKind: cleanup.pendingKind
            })
          } catch (error) {
            throw new Error(hostErrorText(copy, error))
          }

          setNotice(after.hostMode === 'erased'
            ? { text: copy.cleanupSuccessToast, tone: 'status' }
            : after.cleanup.status === 'resumable'
              ? { text: copy.cleanupSupersededNotice, tone: 'status' }
              : null)
          onRefresh()
        }}
        open={dialog === 'cleanup'}
        title={copy.cleanupDialogTitle}
      />
    </WorkCard>
  )
}

/**
 * Designate and Resume: the plain-language custody terms, then a custody attestation the person must
 * tick themselves. Personal Work exclusion and company-only billing are stated before anything happens.
 */
function CustodyDialog({
  companyName,
  copy,
  kind,
  onClose,
  onConfirm,
  projects
}: {
  companyName: string
  copy: CompanyWorkCopy
  kind: 'designate' | 'resume'
  onClose: () => void
  onConfirm: (companyProjectId: string) => Promise<void>
  projects: readonly CompanyWorkProjectOption[]
}) {
  const [projectId, setProjectId] = useState(projects[0]?.id ?? '')
  const [attested, setAttested] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const project = projects.find(item => item.id === projectId)
  const projectName = project?.displayName ?? ''

  const confirm = async () => {
    if (!project || !attested || busy) {
      return
    }

    setBusy(true)
    setError(null)

    try {
      await onConfirm(project.id)
      onClose()
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : copy.errorActionUnavailable)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog onOpenChange={open => !open && !busy && onClose()} open>
      <DialogContent className="max-w-lg" data-company-work-custody-dialog={kind}>
        <DialogHeader>
          <DialogTitle>{kind === 'designate' ? copy.designateDialogTitle : copy.resumeDialogTitle}</DialogTitle>
          <DialogDescription>
            {kind === 'designate'
              ? companyWorkFormat.designateDialogBody(copy, projectName, companyName)
              : companyWorkFormat.resumeDialogBody(copy, projectName, companyName)}
          </DialogDescription>
        </DialogHeader>

        {kind === 'designate' && projects.length > 1 && (
          <label className="grid gap-1 text-sm">
            <span className="text-(--atum-ink-muted)">{copy.projectHeaderLabel}</span>
            <select className="atum-input h-8 text-sm" disabled={busy} onChange={event => setProjectId(event.target.value)} value={projectId}>
              {projects.map(item => <option key={item.id} value={item.id}>{item.displayName}</option>)}
            </select>
          </label>
        )}

        {kind === 'designate' && (
          <ul className="grid list-disc gap-1.5 pl-5 text-sm text-(--atum-ink)" data-company-work-custody-terms>
            <li>{copy.designateBulletDedicatedAccount}</li>
            <li>{copy.designateBulletPersonalSeparated}</li>
            <li>{companyWorkFormat.designateBulletOneProjectOnly(copy, projectName, companyName)}</li>
            <li>{companyWorkFormat.designateBulletCompanyPays(copy, companyName)}</li>
          </ul>
        )}

        <label className="flex items-start gap-2 text-sm text-(--atum-ink)">
          <Checkbox
            checked={attested}
            data-company-work-attestation
            disabled={busy}
            onCheckedChange={value => setAttested(value === true)}
          />
          <span>{companyWorkFormat.designateCustodyAttestationCheckbox(copy, projectName)}</span>
        </label>

        {error && <WorkNotice tone="alert">{error}</WorkNotice>}

        <DialogFooter>
          <Button disabled={busy} onClick={onClose} type="button" variant="ghost">{copy.cancelAction}</Button>
          <Button disabled={!attested || !project || busy} onClick={() => void confirm()} type="button">
            {kind === 'designate'
              ? busy ? copy.designateConfirmingAction : copy.designateConfirmAction
              : busy ? copy.resumeConfirmingAction : copy.resumeConfirmAction}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
