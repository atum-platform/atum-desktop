import { useCallback, useEffect, useRef, useState } from 'react'

import { StatusDot, type StatusTone } from '@/components/status-dot'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { type Locale, useI18n } from '@/i18n'
import { cn } from '@/lib/utils'

import type { MatrixDriveBridge, MatrixDriveView } from '../../shared/matrix-drive'
import {
  type MatrixGoogleBoundaryPlainKey,
  matrixGoogleBoundaryText,
  matrixSyncRelativeTime
} from '../../shared/matrix-google-boundary-copy'

import {
  type MatrixSyncPillAction,
  type MatrixSyncPillInput,
  matrixSyncPillInputFromDrive,
  matrixSyncPillState,
  type MatrixSyncPillTone,
  type MatrixSyncSourceRow
} from './drive-sync-pill-state'
import { SettingsRow, SettingsSection } from './settings-row'

const TONE_DOT: Record<MatrixSyncPillTone, StatusTone> = {
  checking: 'idle',
  synced: 'idle',
  syncing: 'live',
  offline: 'muted',
  pausedLowDisk: 'warn',
  needsAttention: 'warn',
  paused: 'muted',
  notConnected: 'muted'
}

const ACTION_KEY: Record<MatrixSyncPillAction, MatrixGoogleBoundaryPlainKey> = {
  refresh: 'syncPill.action.refresh',
  retry: 'syncPill.action.retry',
  retryCleanup: 'syncPill.action.retry',
  reconnectGoogle: 'syncPill.action.reconnectGoogle',
  openDriveFolder: 'syncPill.action.openDriveFolder',
  manageStorage: 'syncPill.action.manageStorage'
}

const SOURCE_KEY: Record<MatrixSyncSourceRow['source'], MatrixGoogleBoundaryPlainKey> = {
  atumDrive: 'syncPill.popover.source.atumDrive',
  googleDrive: 'syncPill.popover.source.googleDrive',
  chatMemory: 'syncPill.popover.source.chatMemory'
}

/** The pill's own words for its state: "Synced · 5m ago", "Syncing", "Needs attention"… */
export function matrixSyncPillLabel(locale: Locale, input: MatrixSyncPillInput, now = Date.now()): string {
  const { tone } = matrixSyncPillState(input)

  switch (tone) {
    case 'offline':
      return matrixGoogleBoundaryText(locale, 'syncPill.label.offline')

    case 'pausedLowDisk':
      return matrixGoogleBoundaryText(locale, 'syncPill.label.pausedLowDisk')

    case 'needsAttention':
      return matrixGoogleBoundaryText(locale, 'syncPill.label.needsAttention')

    case 'syncing':
      return matrixGoogleBoundaryText(locale, 'syncPill.label.syncing')

    // Drive's own paused and off states, in the pill's closed source words.
    case 'paused':
      return matrixGoogleBoundaryText(locale, 'syncPill.popover.sourceState.paused')

    case 'notConnected':
      return matrixGoogleBoundaryText(locale, 'syncPill.popover.sourceState.notConnected')

    case 'synced':
      return input.lastSyncAt
        ? matrixGoogleBoundaryText(locale, 'syncPill.label.syncedAgo', {
            relative: matrixSyncRelativeTime(locale, input.lastSyncAt, now)
          })
        : matrixGoogleBoundaryText(locale, 'syncPill.label.synced')

    default:
      return matrixGoogleBoundaryText(locale, 'syncPill.label.checking')
  }
}

function sourceStateText(locale: Locale, row: MatrixSyncSourceRow): string {
  switch (row.state) {
    case 'ready':
      return row.count === undefined
        ? matrixGoogleBoundaryText(locale, 'syncPill.popover.sourceState.ready')
        : row.count === 0
          ? matrixGoogleBoundaryText(locale, 'syncPill.popover.sourceState.empty')
          : row.count === 1
            ? matrixGoogleBoundaryText(locale, 'syncPill.popover.sourceState.readyOne')
            : matrixGoogleBoundaryText(locale, 'syncPill.popover.sourceState.readyCount', { count: row.count })

    case 'partial':
      return matrixGoogleBoundaryText(locale, 'syncPill.popover.sourceState.partial', {
        indexed: row.indexed ?? 0,
        skipped: row.skipped ?? 0
      })

    default:
      return matrixGoogleBoundaryText(locale, `syncPill.popover.sourceState.${row.state}`)
  }
}

export interface MatrixDriveSyncPillProps {
  input: MatrixSyncPillInput
  /** Handlers for the quick actions this surface can do; an action without one is not offered. */
  onAction?: Partial<Record<MatrixSyncPillAction, () => void>>
  onOpenSettings?: () => void
  busy?: boolean
  refreshing?: boolean
  /** For tests: the clock relative times are read against. */
  now?: number
  className?: string
}

/**
 * The calm Atum Drive & memory sync pill: one closed state, one quick action, and a popover that
 * explains it with counts and a relative time only. It reads what the window already has; opening
 * it never starts a background check.
 */
export function MatrixDriveSyncPill({
  input,
  onAction,
  onOpenSettings,
  busy = false,
  refreshing = false,
  now,
  className
}: MatrixDriveSyncPillProps) {
  const { locale } = useI18n()
  const clock = now ?? Date.now()
  const state = matrixSyncPillState(input)
  const label = matrixSyncPillLabel(locale, input, clock)
  const action = state.action
  const run = action ? onAction?.[action] : undefined
  const sources = input.sources ?? []

  const actionLabel =
    action === 'refresh' && refreshing
      ? matrixGoogleBoundaryText(locale, 'syncPill.action.refreshing')
      : action
        ? matrixGoogleBoundaryText(locale, ACTION_KEY[action])
        : undefined

  return (
    <Popover>
      <PopoverTrigger asChild>
        {/* The same quiet caption as the skipped-files note beside it, in a `minmax(0, max-content)`
            track so it truncates before a recovery action loses its width (REQ-DRIVE-HEADER-OVERFLOW-01). */}
        <button
          aria-label={matrixGoogleBoundaryText(locale, 'syncPill.a11y.status', { status: label })}
          className={cn(
            'grid min-w-0 shrink-[2] grid-cols-[minmax(0,max-content)] whitespace-nowrap rounded-(--ak-r-xs) [font:var(--ak-t-caption)] text-(--ak-ink-3) hover:text-(--ak-ink-2) focus-visible:outline-2 focus-visible:outline-(--ak-focus)',
            className
          )}
          data-matrix-drive-sync-pill={state.tone}
          title={label}
          type="button"
        >
          <span className="flex min-w-0 items-center gap-(--ak-s1) overflow-hidden">
            <StatusDot className={cn(state.tone === 'syncing' && 'animate-pulse')} tone={TONE_DOT[state.tone]} />
            <span className="truncate">{label}</span>
          </span>
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72 p-3" data-matrix-drive-sync-popover>
        <p className="text-(length:--atum-t-caption) font-medium text-(--atum-ink)">
          {matrixGoogleBoundaryText(locale, 'syncPill.popover.title')}
        </p>
        {state.detail && (
          <p
            className="mt-1 text-(length:--atum-t-caption) leading-[1.5] text-(--atum-ink-muted)"
            data-matrix-drive-sync-detail={state.detail.key}
          >
            {state.detail.count === undefined
              ? matrixGoogleBoundaryText(locale, state.detail.key)
              : matrixGoogleBoundaryText(locale, state.detail.key, { count: state.detail.count })}
          </p>
        )}
        {state.tone !== 'checking' && (
          <p className="mt-1 text-(length:--atum-t-caption) text-(--atum-ink-faint)" data-matrix-drive-sync-last>
            {input.lastSyncAt
              ? matrixGoogleBoundaryText(locale, 'syncPill.popover.lastSynced', {
                  relative: matrixSyncRelativeTime(locale, input.lastSyncAt, clock)
                })
              : matrixGoogleBoundaryText(locale, 'syncPill.popover.neverSynced')}
          </p>
        )}
        {sources.length > 0 && (
          <ul className="mt-2 space-y-1 text-(length:--atum-t-caption)" data-matrix-drive-sync-sources>
            {sources.map(row => (
              <li
                className="flex items-center justify-between gap-2"
                data-matrix-drive-sync-source={row.source}
                key={row.source}
              >
                <span className="truncate text-(--atum-ink-soft)">
                  {matrixGoogleBoundaryText(locale, SOURCE_KEY[row.source])}
                </span>
                <span className="shrink-0 text-(--atum-ink-muted)">{sourceStateText(locale, row)}</span>
              </li>
            ))}
          </ul>
        )}
        {(run || onOpenSettings) && (
          <div className="mt-2 -ms-2 flex flex-wrap items-center gap-1">
            {run && actionLabel && (
              <Button
                data-matrix-drive-sync-action={action}
                disabled={busy || refreshing}
                onClick={run}
                size="sm"
                variant="text"
              >
                {actionLabel}
              </Button>
            )}
            {onOpenSettings && (
              <Button data-matrix-drive-sync-settings onClick={onOpenSettings} size="sm" variant="text">
                {matrixGoogleBoundaryText(locale, 'syncPill.action.openSettings')}
              </Button>
            )}
          </div>
        )}
      </PopoverContent>
    </Popover>
  )
}

function defaultDriveBridge(): MatrixDriveBridge | undefined {
  return window.atumMatrix?.drive
}

/**
 * Settings › Connections' summary row: the same pill, from the Drive view the app already pushes
 * plus one read when the row opens (and again only when the person presses Refresh). No timers.
 */
export function MatrixDriveSyncSettings({ bridge = defaultDriveBridge() }: { bridge?: MatrixDriveBridge }) {
  const { locale } = useI18n()
  const [view, setView] = useState<MatrixDriveView | null>(null)
  const [failed, setFailed] = useState(false)
  const [busy, setBusy] = useState<MatrixSyncPillAction | null>(null)
  const alive = useRef(true)

  const accept = useCallback((next: MatrixDriveView) => {
    if (alive.current) {
      setView(previous => (!previous || next.revision >= previous.revision ? next : previous))
    }
  }, [])

  const run = useCallback(
    async (kind: MatrixSyncPillAction, action: () => Promise<MatrixDriveView | { cancelled: true } | void>) => {
      setBusy(kind)

      try {
        const next = await action()

        if (alive.current) {
          setFailed(false)

          if (next && 'state' in next) {
            accept(next)
          }
        }
      } catch {
        if (alive.current) {
          setFailed(true)
        }
      } finally {
        if (alive.current) {
          setBusy(null)
        }
      }
    },
    [accept]
  )

  useEffect(() => {
    alive.current = true
    setView(null)
    setFailed(false)

    if (!bridge) {
      return
    }

    const unsubscribe = bridge.subscribe(accept)
    void run('refresh', () => bridge.read())

    return () => {
      alive.current = false
      unsubscribe()
    }
  }, [accept, bridge, run])

  if (!bridge) {
    return null
  }

  // Before the first answer: Checking…; a first read that failed says so and offers Refresh.
  const input: MatrixSyncPillInput = view
    ? matrixSyncPillInputFromDrive(view)
    : failed
      ? { loaded: true, unavailable: true }
      : { loaded: false }

  return (
    <SettingsSection data-matrix-drive-sync-settings>
      <SettingsRow
        control={
          <MatrixDriveSyncPill
            busy={busy !== null}
            input={input}
            onAction={{
              refresh: () => void run('refresh', () => bridge.read()),
              retry: () => void run('retry', () => bridge.connect()),
              // Turning Drive off didn't finish: Retry finishes turning it off (as Drive's own Try again does).
              retryCleanup: () => void run('retryCleanup', () => bridge.disconnect()),
              openDriveFolder: () => void run('openDriveFolder', () => bridge.reveal()),
              manageStorage: () => void run('manageStorage', () => bridge.reveal())
            }}
            refreshing={busy === 'refresh' && view !== null}
          />
        }
        help={matrixGoogleBoundaryText(locale, 'syncPill.settings.rowHelp')}
        title={matrixGoogleBoundaryText(locale, 'syncPill.settings.rowTitle')}
      />
    </SettingsSection>
  )
}
