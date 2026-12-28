import type { MatrixSnapshot } from '../../shared/matrix'
import type { MatrixPageId } from '../../shared/matrix-pages'

import { type MatrixSettingsPane, MatrixSettingsSheet } from './settings-sheet'
import { matrixInAppTopUp } from './store/top-up'
import { useMatrixWalletHistory } from './wallet-ui'

export function MatrixSettingsSheetHost({
  cloudOnly,
  fail,
  onClose,
  onEditProfile,
  onOpenAdvancedPage,
  onOpenTeamSpace,
  onPaneChange,
  onTopUp,
  open,
  pane,
  snapshot
}: {
  cloudOnly?: boolean
  fail: (cause?: unknown) => void
  onClose(): void
  onEditProfile?(): void
  onOpenAdvancedPage?(page: MatrixPageId, agentPrincipal: string): void
  onOpenTeamSpace?(): void
  onPaneChange(pane: MatrixSettingsPane): void
  onTopUp(): void
  open: boolean
  pane: MatrixSettingsPane
  snapshot: MatrixSnapshot
}) {
  const walletHistory = useMatrixWalletHistory(
    snapshot,
    open && (pane === 'protons' || pane === 'billing'),
    window.atumMatrix.wallet
  )

  return (
    <MatrixSettingsSheet
      cloudOnly={cloudOnly}
      fail={() => fail()}
      onClose={onClose}
      onEditProfile={onEditProfile}
      onOpenAdvancedPage={onOpenAdvancedPage}
      onOpenTeamSpace={onOpenTeamSpace}
      onPaneChange={onPaneChange}
      open={open}
      pane={pane}
      protons={
        snapshot.wallet
          ? {
              data: snapshot.wallet,
              history: walletHistory,
              onAbout: matrixInAppTopUp(snapshot)
                ? () => void window.atumMatrix.openTopUp().catch(fail)
                : undefined,
              onLoadMore: walletHistory.loadMore,
              onTopUp
            }
          : undefined
      }
      snapshot={snapshot}
    />
  )
}
