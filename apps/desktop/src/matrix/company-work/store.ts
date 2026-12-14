import { useStore } from '@nanostores/react'
import { atom } from 'nanostores'
import { useEffect } from 'react'

import type { CompanyWorkHostSnapshot, MatrixCompanyWorkBridge } from '../../../shared/company-work/ipc'
import { isCompanyWorkUuid } from '../../../shared/company-work/protocol'

/**
 * This Mac's Company Work host state per Team Space scope (`companySpaceScope`: account and company),
 * read through the D1-host bridge (`window.atumMatrix.companyWork`). No bridge, a non-company id or a
 * failed read leaves the scope absent, so Team Space draws nothing for Work.
 */

export interface CompanyWorkHostEntry {
  companyId: string
  snapshot: CompanyWorkHostSnapshot
}

export const $companyWorkHosts = atom<Record<string, CompanyWorkHostEntry>>({})

export function companyWorkBridge(): MatrixCompanyWorkBridge | undefined {
  if (typeof window === 'undefined') {
    return undefined
  }

  return (window as unknown as { atumMatrix?: { companyWork?: MatrixCompanyWorkBridge } }).atumMatrix?.companyWork
}

const readSerials = new Map<string, number>()

export function publishCompanyWorkHost(scope: string, companyId: string, snapshot: CompanyWorkHostSnapshot | null): void {
  const current = $companyWorkHosts.get()

  if (!snapshot) {
    if (scope in current) {
      const next = { ...current }
      delete next[scope]
      $companyWorkHosts.set(next)
    }

    return
  }

  $companyWorkHosts.set({ ...current, [scope]: { companyId, snapshot } })
}

/**
 * Re-reads host status for one company. With `cleanup`, also asks the rollout-exempt cleanup status
 * when this Mac holds that company's workspace, so an authorized erase surfaces as cleanup pending.
 */
export async function refreshCompanyWorkHost(
  scope: string,
  companyId: string,
  options: { cleanup?: boolean } = {}
): Promise<CompanyWorkHostSnapshot | undefined> {
  const bridge = companyWorkBridge()

  if (!bridge || !isCompanyWorkUuid(companyId)) {
    return undefined
  }

  const serial = (readSerials.get(scope) ?? 0) + 1
  readSerials.set(scope, serial)

  try {
    let snapshot = await bridge.hostStatus(companyId)

    if (options.cleanup && snapshot.custody.present && snapshot.custody.company === companyId && snapshot.custody.homeId) {
      // A failed cleanup read keeps the host status already read; the next refresh asks again.
      const cleanup = await bridge.cleanupStatus(snapshot.custody.homeId).catch(() => null)

      if (cleanup) {
        snapshot = await bridge.hostStatus(companyId)
      }
    }

    if (readSerials.get(scope) === serial) {
      publishCompanyWorkHost(scope, companyId, snapshot)
    }

    return snapshot
  } catch {
    if (readSerials.get(scope) === serial) {
      publishCompanyWorkHost(scope, companyId, null)
    }

    return undefined
  }
}

/** Reads and follows this Mac's host state for the company on screen. */
export function useCompanyWorkHost(scope: string, companyId: string | undefined): CompanyWorkHostSnapshot | undefined {
  const entry = useStore($companyWorkHosts)[scope]

  useEffect(() => {
    const bridge = companyWorkBridge()

    if (!companyId || !bridge) {
      return
    }

    void refreshCompanyWorkHost(scope, companyId, { cleanup: true })
    // A pushed snapshot is computed for the host's own company; re-read for the company on screen.
    const unsubscribe = bridge.onHostChanged(() => {
      void refreshCompanyWorkHost(scope, companyId)
    })

    return () => {
      unsubscribe()
      readSerials.set(scope, (readSerials.get(scope) ?? 0) + 1)
      publishCompanyWorkHost(scope, companyId, null)
    }
  }, [scope, companyId])

  return entry && entry.companyId === companyId ? entry.snapshot : undefined
}
