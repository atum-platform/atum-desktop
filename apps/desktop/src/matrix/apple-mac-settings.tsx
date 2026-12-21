import { Fragment, type ReactNode, useCallback, useEffect, useId, useRef, useState } from 'react'

import { Button } from '@/components/ui/button'
import { NoticeBand } from '@/components/ui/error-state'
import { Switch } from '@/components/ui/switch'
import { Tip } from '@/components/ui/tooltip'
import { type Translations, useI18n } from '@/i18n'
import { Calendar, Checklist, Mail, NotebookTabs, RefreshCw, User } from '@/lib/icons'
import { cn } from '@/lib/utils'

import {
  APPLE_MAC_SOURCES,
  type AppleMacSource,
  type AppleMacSourceState,
  type AppleMacStatusSnapshot,
  type MatrixAppleMacBridge
} from '../../shared/matrix-apple-mac'

import { SettingsRow, SettingsSection, SettingsStatus } from './settings-row'

/**
 * Settings › Connections › Apple apps on this Mac (`atum.apple-mac/1`, Slice 2B). Five per-source
 * switches, all OFF until the owner turns one on. Every word is the locked `appleMac.*` copy.
 *
 * Main owns every decision: the status read never prompts macOS, turning a source on asks macOS
 * once (`requestPermission`), and System Settings opens only the allowlisted Privacy pane. This
 * pane only reflects main's snapshot, keeps each row's own request in flight without blocking the
 * others, and reads again when the window regains focus (the person granting access in System
 * Settings and coming back sees Ready without reloading).
 */

type AppleMacCopy = Translations['appleMac']

/** What a row shows: main's state, or `checking` while its own request is in flight. */
export type AppleMacRowState = AppleMacSourceState | 'checking'

type Failure =
  | { kind: 'toggle'; source: AppleMacSource; enabled: boolean }
  | { kind: 'permission'; source: AppleMacSource }
  | { kind: 'openSettings' }

const GLYPHS: Record<AppleMacSource, (className: string) => ReactNode> = {
  calendar: className => <Calendar className={className} />,
  reminders: className => <Checklist className={className} />,
  contacts: className => <User className={className} />,
  notes: className => <NotebookTabs className={className} />,
  mail: className => <Mail className={className} />
}

const STATUS_KEY: Record<AppleMacRowState, keyof AppleMacCopy['status']> = {
  off: 'off',
  ready: 'ready',
  needs_permission: 'needsPermission',
  restricted: 'restricted',
  app_not_running: 'appNotRunning',
  checking: 'checking'
}

const APP_ACTION: Partial<Record<AppleMacSource, 'openNotes' | 'openMail'>> = {
  notes: 'openNotes',
  mail: 'openMail'
}

/** The Electron window runs on a Mac only when its platform says so; elsewhere the section is absent. */
function isMacPlatform(platform: string): boolean {
  return /mac/i.test(platform)
}

function usableBridge(bridge: MatrixAppleMacBridge | undefined): MatrixAppleMacBridge | null {
  return bridge &&
    typeof bridge.appleMacStatus === 'function' &&
    typeof bridge.appleMacSetSourceEnabled === 'function' &&
    typeof bridge.appleMacRequestPermission === 'function' &&
    typeof bridge.appleMacOpenSettings === 'function'
    ? bridge
    : null
}

/** One row's state, from the snapshot and that row's own request. */
export function appleMacRowState(
  snapshot: AppleMacStatusSnapshot | null,
  source: AppleMacSource,
  enabled: boolean,
  busy: boolean
): AppleMacRowState {
  if (busy || !snapshot) {
    return 'checking'
  }

  return enabled ? snapshot.sources[source] : 'off'
}

/** An enabled source main reports as `off` means the native side could not be read just now. */
function nativeUnreachable(snapshot: AppleMacStatusSnapshot | null): boolean {
  return Boolean(snapshot && APPLE_MAC_SOURCES.some(source => snapshot.enabled[source] && snapshot.sources[source] === 'off'))
}

function withSource(
  snapshot: AppleMacStatusSnapshot,
  source: AppleMacSource,
  state: AppleMacSourceState,
  enabled = snapshot.enabled[source]
): AppleMacStatusSnapshot {
  return {
    ...snapshot,
    sources: { ...snapshot.sources, [source]: state },
    enabled: { ...snapshot.enabled, [source]: enabled }
  }
}

function withoutKey<T>(record: Partial<Record<AppleMacSource, T>>, source: AppleMacSource) {
  const next = { ...record }
  delete next[source]

  return next
}

function StatusPill({ state, text }: { state: AppleMacRowState; text: AppleMacCopy['status'] }) {
  const warn = state === 'needs_permission' || state === 'restricted'

  return (
    <SettingsStatus
      className={cn(warn && 'text-(--atum-warn)')}
      data-matrix-apple-mac-status={state}
      done={state === 'ready'}
      role="status"
    >
      {text[STATUS_KEY[state]]}
    </SettingsStatus>
  )
}

export function MatrixAppleMacSettings({
  bridge: bridgeProp = typeof window === 'undefined' ? undefined : window.atumMatrix?.appleMac,
  platform = typeof navigator === 'undefined' ? '' : navigator.platform
}: {
  bridge?: MatrixAppleMacBridge
  /** The window's platform (`navigator.platform`); the section exists on a Mac only. */
  platform?: string
}) {
  const text = useI18n().t.appleMac
  const bridge = usableBridge(bridgeProp)
  const onMac = isMacPlatform(platform)
  const hintId = useId()
  const [snapshot, setSnapshot] = useState<AppleMacStatusSnapshot | null>(null)
  // `loading` until the first read answers; a later read keeps the last good rows on screen.
  const [phase, setPhase] = useState<'loading' | 'ready' | 'error'>('loading')
  const [refreshing, setRefreshing] = useState(false)
  // The last read failed while earlier rows stay on screen.
  const [stale, setStale] = useState(false)
  const [busy, setBusy] = useState<Partial<Record<AppleMacSource, boolean>>>({})
  // What a row's switch shows while its own request is in flight.
  const [pendingEnabled, setPendingEnabled] = useState<Partial<Record<AppleMacSource, boolean>>>({})
  const [failure, setFailure] = useState<Failure | null>(null)
  const mounted = useRef(false)
  // Main saves the switch before awaiting macOS. A snapshot started during that prompt
  // can still report the pre-grant state after the row's own request has completed.
  const sequence = useRef(0)
  const applied = useRef(0)
  const settledThrough = useRef<Partial<Record<AppleMacSource, number>>>({})
  const busyRef = useRef<Partial<Record<AppleMacSource, boolean>>>({})
  // Only the latest status read clears the Refresh spinner (a toggle never holds it).
  const reads = useRef(0)

  const apply = useCallback((next: AppleMacStatusSnapshot, started: number, source?: AppleMacSource) => {
    if (!mounted.current) {
      return
    }

    if (source) {
      settledThrough.current[source] = sequence.current
    }

    if (started > applied.current) {
      applied.current = started
      const keep = APPLE_MAC_SOURCES.filter(row => row !== source && started <= (settledThrough.current[row] ?? 0))
      setSnapshot(current =>
        current ? keep.reduce((merged, row) => withSource(merged, row, current.sources[row], current.enabled[row]), next) : next
      )
    } else if (source) {
      setSnapshot(current => (current ? withSource(current, source, next.sources[source], next.enabled[source]) : next))
    }

    setPhase('ready')
    setStale(false)
  }, [])

  const refresh = useCallback(async () => {
    if (!bridge || !onMac) {
      return
    }

    const started = ++sequence.current
    const read = ++reads.current
    setRefreshing(true)

    try {
      apply(await bridge.appleMacStatus(), started)
    } catch {
      if (mounted.current && started > applied.current) {
        setPhase(current => (current === 'loading' || current === 'error' ? 'error' : current))
        setStale(true)
      }
    } finally {
      if (mounted.current && read === reads.current) {
        setRefreshing(false)
      }
    }
  }, [apply, bridge, onMac])

  useEffect(() => {
    mounted.current = true
    void refresh()

    return () => {
      mounted.current = false
    }
  }, [refresh])

  // Coming back from System Settings (or anywhere) reads again, quietly: no row flickers to Checking.
  useEffect(() => {
    if (!bridge || !onMac) {
      return
    }

    const focus = () => void refresh()
    window.addEventListener('focus', focus)

    return () => window.removeEventListener('focus', focus)
  }, [bridge, onMac, refresh])

  const markBusy = useCallback((source: AppleMacSource, value: boolean) => {
    busyRef.current = { ...busyRef.current, [source]: value }
    setBusy(busyRef.current)
  }, [])

  const toggle = useCallback(
    async (source: AppleMacSource, enabled: boolean) => {
      if (!bridge || busyRef.current[source]) {
        return
      }

      const started = ++sequence.current
      markBusy(source, true)
      setPendingEnabled(current => ({ ...current, [source]: enabled }))
      setFailure(null)

      try {
        const next = enabled
          ? await bridge.appleMacSetSourceEnabled(source, true, { requestPermission: true })
          : await bridge.appleMacSetSourceEnabled(source, false)

        apply(next, started, source)
      } catch {
        if (mounted.current) {
          setFailure({ kind: 'toggle', source, enabled })
        }
      } finally {
        if (mounted.current) {
          setPendingEnabled(current => withoutKey(current, source))
          markBusy(source, false)
        }
      }
    },
    [apply, bridge, markBusy]
  )

  const allow = useCallback(
    async (source: AppleMacSource) => {
      if (!bridge || busyRef.current[source]) {
        return
      }

      markBusy(source, true)
      setFailure(null)

      try {
        const result = await bridge.appleMacRequestPermission(source)

        if (mounted.current) {
          settledThrough.current[source] = sequence.current
          setSnapshot(current => (current ? withSource(current, source, result.state) : current))
        }
      } catch {
        if (mounted.current) {
          setFailure({ kind: 'permission', source })
        }
      } finally {
        if (mounted.current) {
          markBusy(source, false)
        }
      }

      if (mounted.current) {
        await refresh()
      }
    },
    [bridge, markBusy, refresh]
  )

  const openSettings = useCallback(
    async (source: AppleMacSource) => {
      if (!bridge) {
        return
      }

      setFailure(null)

      try {
        const result = await bridge.appleMacOpenSettings(source)

        if (!result.opened && mounted.current) {
          setFailure({ kind: 'openSettings' })
        }
      } catch {
        if (mounted.current) {
          setFailure({ kind: 'openSettings' })
        }
      }
    },
    [bridge]
  )

  const retry = useCallback(() => {
    if (failure?.kind === 'toggle') {
      void toggle(failure.source, failure.enabled)
    } else if (failure?.kind === 'permission') {
      void allow(failure.source)
    }
  }, [allow, failure, toggle])

  // Off a Mac, or with a preload that predates this bridge, the section is simply not there.
  if (!bridge || !onMac) {
    return null
  }

  const unavailable = stale || nativeUnreachable(snapshot)

  const banner =
    snapshot?.screenLocked ? (
      <NoticeBand className="mt-2" data-matrix-apple-mac-banner="locked" role="status" tone="notice">
        <strong className="font-medium">{text.banner.macLockedTitle}</strong> {text.banner.macLockedBody}
      </NoticeBand>
    ) : unavailable && phase === 'ready' ? (
      <NoticeBand className="mt-2" data-matrix-apple-mac-banner="unavailable" role="status" tone="notice">
        <strong className="font-medium">{text.banner.unavailableTitle}</strong> {text.banner.unavailableBody}
      </NoticeBand>
    ) : undefined

  const foot = failure ? (
    <span className="inline-flex flex-wrap items-center gap-x-2" data-matrix-apple-mac-failure={failure.kind} role="alert">
      {failure.kind === 'openSettings' ? text.actions.openSettingsFailed : text.settings.toggleFailed}
      {failure.kind !== 'openSettings' && (
        <Button onClick={retry} size="inline" variant="textStrong">
          {text.settings.tryAgain}
        </Button>
      )}
    </span>
  ) : (
    <span data-matrix-apple-mac-disclosure>{text.settings.disclosure}</span>
  )

  return (
    <SettingsSection
      action={
        phase !== 'error' && (
          <Tip label={refreshing ? text.settings.refreshing : text.settings.refresh}>
            <button
              aria-label={refreshing ? text.settings.refreshing : text.settings.refresh}
              className="atum-icon-btn size-6"
              data-icon-only
              data-matrix-apple-mac-refresh
              disabled={refreshing}
              onClick={() => void refresh()}
              type="button"
            >
              <RefreshCw aria-hidden className={cn('size-3.5', refreshing && 'animate-spin')} />
            </button>
          </Tip>
        )
      }
      before={banner}
      data-matrix-apple-mac-settings
      foot={foot}
      help={text.settings.subtitle}
      title={text.settings.title}
    >
      <span className="sr-only" id={hintId}>
        {text.settings.switchHint}
      </span>
      {phase === 'error' ? (
        <SettingsRow
          className="atum-settings-row-quiet"
          control={
            <Button disabled={refreshing} onClick={() => void refresh()} size="sm" variant="secondary">
              {text.settings.tryAgain}
            </Button>
          }
          data-matrix-apple-mac-load-failed
          role="status"
          title={text.settings.loadFailed}
        />
      ) : (
        APPLE_MAC_SOURCES.map(source => {
          const copy = text.sources[source]
          const rowBusy = Boolean(busy[source])
          const enabled = pendingEnabled[source] ?? snapshot?.enabled[source] ?? false
          const state = appleMacRowState(snapshot, source, enabled, rowBusy)
          const showState = !(enabled && !rowBusy && snapshot?.sources[source] === 'off')
          const hint = text.settingsHint[source]
          const appAction = APP_ACTION[source]

          return (
            <Fragment key={source}>
              <SettingsRow
                as="label"
                control={
                  <>
                    {showState && <StatusPill state={state} text={text.status} />}
                    <Switch
                      aria-describedby={hintId}
                      aria-label={copy.title}
                      checked={enabled}
                      data-matrix-apple-mac-switch={source}
                      disabled={rowBusy || !snapshot}
                      onCheckedChange={next => void toggle(source, next)}
                    />
                  </>
                }
                data-matrix-apple-mac-source={source}
                help={copy.description}
                lead={GLYPHS[source]('size-4')}
                title={copy.title}
              />
              {enabled && !rowBusy && state === 'needs_permission' && (
                <SettingsRow
                  className="atum-settings-row-sub"
                  control={
                    <span className="flex flex-wrap items-center justify-end gap-1">
                      <Button
                        data-matrix-apple-mac-allow={source}
                        onClick={() => void allow(source)}
                        size="sm"
                        variant="secondary"
                      >
                        {text.actions.allowAccess}
                      </Button>
                      <Button
                        data-matrix-apple-mac-open-settings={source}
                        onClick={() => void openSettings(source)}
                        size="sm"
                        variant="text"
                      >
                        {text.actions.openSystemSettings}
                      </Button>
                    </span>
                  }
                  data-matrix-apple-mac-hint={source}
                  title={<span className="atum-settings-row-help mt-0" data-tone="warn">{hint}</span>}
                />
              )}
              {enabled && !rowBusy && state === 'restricted' && (
                <SettingsRow
                  className="atum-settings-row-sub"
                  control={
                    <Button
                      data-matrix-apple-mac-open-settings={source}
                      onClick={() => void openSettings(source)}
                      size="sm"
                      variant="text"
                    >
                      {text.actions.openSystemSettings}
                    </Button>
                  }
                  data-matrix-apple-mac-hint={source}
                  title={<span className="atum-settings-row-help mt-0">{hint}</span>}
                />
              )}
              {enabled && !rowBusy && state === 'app_not_running' && appAction && (
                <SettingsRow
                  className="atum-settings-row-sub"
                  data-matrix-apple-mac-hint={source}
                  title={<span className="atum-settings-row-help mt-0">{text.actions[appAction]}</span>}
                />
              )}
            </Fragment>
          )
        })
      )}
    </SettingsSection>
  )
}
