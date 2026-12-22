import { useCallback, useRef, useState } from 'react'

import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Tip } from '@/components/ui/tooltip'
import { useI18n } from '@/i18n'
import { ChevronRight, CircleIcon, Pause } from '@/lib/icons'
import { cn } from '@/lib/utils'

import type { MatrixExecutionPolicyBridge, MatrixExecutionPolicyView } from '../../shared/execution-policy'

import { MatrixExecutionDestinationMark } from './execution-machines'
import { executionPolicyEditorCopy } from './execution-policy-editor-copy'
import { executionPolicyRowSummary, executionPolicyTrigger } from './execution-policy-trigger'

export type MatrixExecutionMemoryNote = 'local_saved' | 'without_recent'

export interface MatrixExecutionPolicyControlProps {
  agentPrincipal: string
  bridge: MatrixExecutionPolicyBridge
  cloudOnly?: boolean
  view: MatrixExecutionPolicyView
  memoryNote?: MatrixExecutionMemoryNote
  display?: 'icon' | 'row'
}

/** Read-only execution status indicator under `AGENT_HOMES_CLOUD_ONLY = true`. */
export function MatrixExecutionPolicyControl({
  agentPrincipal,
  bridge,
  display = 'icon',
  memoryNote,
  view
}: MatrixExecutionPolicyControlProps) {
  const { locale } = useI18n()
  const copy = executionPolicyEditorCopy(locale)
  const trigger = executionPolicyTrigger(locale, view)
  const content = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const [refreshing, setRefreshing] = useState(false)

  const refresh = useCallback(async () => {
    if (refreshing) {
      return
    }

    setRefreshing(true)

    try {
      await bridge.read(agentPrincipal)
    } catch {
      // Main retains the last valid value as stale.
    } finally {
      setRefreshing(false)
    }
  }, [agentPrincipal, bridge, refreshing])

  const changeOpen = (next: boolean) => {
    setOpen(next)

    if (next) {
      void refresh()
    }
  }

  const tooltip = memoryNote
    ? `${trigger.tooltip} · ${memoryNote === 'local_saved' ? copy.memoryLocalSaved : copy.memoryNote}`
    : trigger.tooltip
  const summary = display === 'row' ? executionPolicyRowSummary(locale, view) : undefined

  return (
    <Popover onOpenChange={changeOpen} open={open}>
      {summary ? (
        <PopoverTrigger asChild>
          <button
            className="atum-settings-row atum-settings-link"
            data-assistant-card-answer-where
            data-execution-policy-row={summary.kind}
            type="button"
          >
            <span className="atum-settings-row-title shrink-0">{copy.rowTitle}</span>
            <span className="atum-card-row-value ms-auto" title={summary.text}>
              {summary.text}
            </span>
            <ChevronRight aria-hidden className="atum-settings-chevron" />
          </button>
        </PopoverTrigger>
      ) : (
        <Tip label={tooltip}>
          <PopoverTrigger asChild>
            <Button
              aria-label={tooltip}
              className="h-7 px-1.5"
              data-matrix-execution-memory-note={memoryNote}
              data-matrix-execution-policy
              size="xs"
              type="button"
              variant="ghost"
            >
              {trigger.kind === 'destination' ? (
                <MatrixExecutionDestinationMark aria-hidden view={trigger.destination} />
              ) : (
                <span
                  aria-hidden
                  className="grid size-6 place-items-center text-muted-foreground"
                  data-execution-policy-mark={trigger.kind === 'paused' ? 'pause' : 'neutral'}
                  data-execution-policy-trigger={trigger.kind}
                >
                  {trigger.kind === 'paused' ? (
                    <Pause className="size-4" strokeWidth={1.7} />
                  ) : (
                    <CircleIcon className="size-4" strokeWidth={1.7} />
                  )}
                </span>
              )}
            </Button>
          </PopoverTrigger>
        </Tip>
      )}
      <PopoverContent
        align="end"
        aria-label={copy.title}
        className={cn(
          'max-h-[min(34rem,var(--radix-popover-content-available-height))] w-[22rem] overflow-y-auto p-3',
          display === 'row' && 'z-[140]'
        )}
        onOpenAutoFocus={event => {
          event.preventDefault()
          content.current?.focus()
        }}
        ref={content}
        side="bottom"
        tabIndex={-1}
      >
        <div className="grid justify-items-start gap-2" data-execution-policy-stale={view.stale ? '' : undefined}>
          <p className="text-xs text-(--atum-ink-muted)" role="status">
            {view.stale ? copy.cacheUnavailable : tooltip}
          </p>
          <Button disabled={refreshing} onClick={() => void refresh()} size="sm" type="button" variant="secondary">
            {refreshing ? copy.refreshing : copy.refresh}
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  )
}
