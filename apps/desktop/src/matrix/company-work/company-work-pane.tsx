import type { CompanyWorkHostSnapshot, MatrixCompanyWorkBridge } from '../../../shared/company-work/ipc'
import { useCompanyWorkCopy } from '../company-work-copy'

import {
  type CompanyWorkDesignationTargetResolver,
  CompanyWorkHostPanel,
  type CompanyWorkProjectOption
} from './host-panel'
import { companyWorkHostPanelVisible } from './model'
import { companyWorkBridge } from './store'
import type { CompanyWorkTeammateSource } from './teammate'
import { CompanyWorkTeammatePane } from './teammate-pane'

export interface CompanyWorkPaneProps {
  companyId: string
  companyName: string
  /** Owner or admin of this company. */
  manages: boolean
  onRefresh: () => void
  projects: readonly CompanyWorkProjectOption[]
  snapshot: CompanyWorkHostSnapshot
  bridge?: MatrixCompanyWorkBridge
  designationTarget?: CompanyWorkDesignationTargetResolver
  teammate?: CompanyWorkTeammateSource
}

/**
 * Team Space › Work (`REQ-SPACE-WORK-SPLIT-01` Phase 2, D1-pane). Mounted only while
 * `companyWorkTabVisible` holds, so with Company Work off Team Space is exactly Phase 1.
 * It never reads Personal Work: the host panel speaks to the D1-host bridge, the teammate
 * pane to a `CompanyWorkTeammateSource`, and nothing else.
 */
export function CompanyWorkPane({
  bridge = companyWorkBridge(),
  companyId,
  companyName,
  designationTarget,
  manages,
  onRefresh,
  projects,
  snapshot,
  teammate
}: CompanyWorkPaneProps) {
  const copy = useCompanyWorkCopy()
  const hostPanel = Boolean(bridge) &&
    companyWorkHostPanelVisible({ snapshot, companyId, manages, designationAvailable: Boolean(designationTarget) })

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto" data-company-work-pane>
      <header className="grid gap-0.5 px-4 pt-4">
        <h2 className="text-base font-semibold text-(--atum-ink)">{copy.paneTitle}</h2>
        <p className="text-sm text-(--atum-ink-muted)">{copy.paneSubtitle}</p>
      </header>
      {hostPanel && bridge && (
        <div className="px-4 pt-3">
          <CompanyWorkHostPanel
            bridge={bridge}
            companyId={companyId}
            companyName={companyName}
            copy={copy}
            designationTarget={designationTarget}
            manages={manages}
            onRefresh={onRefresh}
            projects={projects}
            snapshot={snapshot}
          />
        </div>
      )}
      {teammate && <CompanyWorkTeammatePane copy={copy} manages={manages} source={teammate} />}
    </div>
  )
}
