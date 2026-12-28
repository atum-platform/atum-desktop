import { Button } from '@/components/ui/button'
import type { Locale } from '@/i18n'

import type { MatrixInvocationResult } from '../../shared/matrix'

import { matrixDriveComposerCopy } from './drive-composer-copy'
import { clearMatrixDriveTaskSelections, removeMatrixDriveTaskSelection } from './drive-selection'
import { invocationCopy, invocationNoticeVisible } from './invocation-notice'

export interface ComposerTaskAndInvocationProps {
  hasTaskFiles: boolean
  locale: Locale
  result: MatrixInvocationResult | null
  taskNotice: 'files_unavailable' | 'delivery_unknown' | null
  taskSelections: ReadonlyArray<{ id: string; mode: string; name: string }>
  taskStatus: 'checking' | 'idle' | 'ready' | 'unavailable'
}

export function ComposerTaskAndInvocation({
  hasTaskFiles,
  locale,
  result,
  taskNotice,
  taskSelections,
  taskStatus
}: ComposerTaskAndInvocationProps) {
  const driveCopy = matrixDriveComposerCopy[locale]

  return (
    <>
      {result && (
        <p
          className={invocationNoticeVisible(result.state) ? 'px-4 text-xs text-(--atum-ink-muted)' : 'sr-only'}
          data-matrix-invocation-notice={result.state}
          role="status"
        >
          {invocationCopy(result, locale)}
        </p>
      )}
      {hasTaskFiles && (
        <div aria-label={driveCopy.selectedFiles} className="flex flex-wrap items-center gap-2 px-4 text-xs" data-matrix-task-files role="group">
          {taskSelections.map(selection => (
            <span className="rounded-full bg-(--atum-hover) px-2 py-1" key={selection.id}>
              {selection.name} · {selection.mode === 'read' ? driveCopy.useRead : selection.mode === 'replace' ? driveCopy.replace : driveCopy.createOutput}
              <Button aria-label={`${driveCopy.removeSelection} ${selection.name}`} onClick={() => removeMatrixDriveTaskSelection(selection.id)} size="icon" type="button" variant="text">×</Button>
            </span>
          ))}
          <Button onClick={clearMatrixDriveTaskSelections} size="sm" variant="text">{driveCopy.clearSelection}</Button>
          {taskStatus !== 'ready' && <span role="status">{taskStatus === 'checking' ? '…' : driveCopy.taskUnavailable}</span>}
        </div>
      )}
      {taskNotice && (
        <p className="px-4 text-xs text-(--atum-ink-muted)" role="status">
          {taskNotice === 'files_unavailable' ? driveCopy.filesUnavailable : driveCopy.deliveryUnknown}
        </p>
      )}
    </>
  )
}
