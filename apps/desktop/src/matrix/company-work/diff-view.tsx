import { useEffect, useState } from 'react'

import { Button } from '@/components/ui/button'
import { DiffCount } from '@/components/ui/diff-count'
import { cn } from '@/lib/utils'

import { type CompanyWorkCopy, companyWorkFormat } from '../company-work-copy'

import { COMPANY_WORK_DIFF_MAX_BYTES, utf8ByteLength } from './model'
import { WorkNotice } from './parts'
import { type CompanyWorkDiff, teammateErrorCode } from './teammate'

type DiffState =
  | { kind: 'loading' }
  | { kind: 'ready'; diff: CompanyWorkDiff }
  | { kind: 'too_large' }
  | { kind: 'error' }

/**
 * One turn's changes (Desktop only, OD-6), bounded at 1 MiB: anything larger, by the Door's
 * `byteLength` or by the text actually received, points the reader at the company Mac instead.
 */
export function CompanyWorkDiffView({
  copy,
  load,
  ordinal
}: {
  copy: CompanyWorkCopy
  load: (ordinal: number) => Promise<CompanyWorkDiff>
  ordinal: number
}) {
  const [open, setOpen] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [state, setState] = useState<DiffState>({ kind: 'loading' })

  useEffect(() => {
    if (!open) {
      return
    }

    let current = true
    setState({ kind: 'loading' })
    load(ordinal).then(
      diff => {
        if (!current) {
          return
        }

        const tooLarge = diff.byteLength > COMPANY_WORK_DIFF_MAX_BYTES || utf8ByteLength(diff.diffText) > COMPANY_WORK_DIFF_MAX_BYTES
        setState(tooLarge ? { kind: 'too_large' } : { kind: 'ready', diff })
      },
      error => {
        if (current) {
          setState({ kind: teammateErrorCode(error) === 'body_too_large' ? 'too_large' : 'error' })
        }
      }
    )

    return () => {
      current = false
    }
  }, [attempt, load, open, ordinal])

  return (
    <div className="grid gap-2" data-company-work-diff={ordinal}>
      <div className="flex items-center gap-2">
        <span className="text-xs font-medium text-(--atum-ink-muted)">{copy.diffSectionTitle}</span>
        <Button onClick={() => setOpen(value => !value)} size="xs" variant="ghost">
          {open ? copy.diffHideAction : copy.diffViewAction}
        </Button>
      </div>
      {open && state.kind === 'loading' && <WorkNotice>{copy.diffLoading}</WorkNotice>}
      {open && state.kind === 'too_large' && <WorkNotice>{copy.diffTooLargeNotice}</WorkNotice>}
      {open && state.kind === 'error' && (
        <div className="flex items-center gap-2">
          <WorkNotice tone="alert">{copy.diffLoadError}</WorkNotice>
          <Button onClick={() => setAttempt(value => value + 1)} size="xs" variant="ghost">{copy.retryAction}</Button>
        </div>
      )}
      {open && state.kind === 'ready' && (state.diff.files.length === 0
        ? <WorkNotice>{copy.diffEmpty}</WorkNotice>
        : (
          <div className="grid gap-1">
            <p className="text-xs text-(--atum-ink-muted)">{companyWorkFormat.diffSummaryFiles(copy, state.diff.files.length)}</p>
            <ul className="grid gap-0.5 text-xs">
              {state.diff.files.map(file => (
                <li className="flex gap-2 font-mono" key={file.path}>
                  <span className="min-w-0 truncate">{file.path}</span>
                  <DiffCount added={file.additions} removed={file.deletions} />
                </li>
              ))}
            </ul>
            <pre className="max-h-96 overflow-auto rounded-md bg-(--ui-bg-quaternary) p-2 font-mono text-xs leading-5" data-company-work-diff-text>
              {state.diff.diffText.split('\n').map((line, index) => (
                <div
                  className={cn(
                    line.startsWith('+') && !line.startsWith('+++') && 'text-emerald-700 dark:text-emerald-300',
                    line.startsWith('-') && !line.startsWith('---') && 'text-destructive'
                  )}
                  // Lines are positional and never reorder within one immutable turn diff.
                  key={index}
                >
                  {line || ' '}
                </div>
              ))}
            </pre>
          </div>
        ))}
    </div>
  )
}
