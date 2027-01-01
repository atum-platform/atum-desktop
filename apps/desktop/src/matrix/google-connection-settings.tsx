import { type ReactNode, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'

import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { Switch } from '@/components/ui/switch'
import { Tip } from '@/components/ui/tooltip'
import { type Locale, useI18n } from '@/i18n'
import { RefreshCw } from '@/lib/icons'
import { cn } from '@/lib/utils'

import type { MatrixIdentity } from '../../shared/matrix'
import {
  MATRIX_CONSUMER_PLAN_NAMES,
  type MatrixConsumerPlan,
  type MatrixGoogleBoundaryPlainKey,
  matrixGoogleBoundaryText
} from '../../shared/matrix-google-boundary-copy'
import {
  MATRIX_GOOGLE_SERVICE_KIND,
  MATRIX_GOOGLE_SERVICES,
  type MatrixGoogleConnectionBridge,
  type MatrixGoogleConnectionError,
  type MatrixGoogleConnectionResult,
  type MatrixGoogleConnectionSource,
  type MatrixGoogleConnectionStatus,
  type MatrixGoogleConnectionViewModel,
  type MatrixGoogleService,
  projectMatrixGoogleConnectionView
} from '../../shared/matrix-google-connections'
import {
  type MatrixGoogleAssistantAccess,
  matrixGoogleConnectOffered,
  matrixGoogleToolsUsable
} from '../../shared/matrix-google-tools'

import { googleAnswered, recheckHostedGoogleStatus } from './first-run-sources'
import { SettingsRow, SettingsSection } from './settings-row'

type GooglePlainKey = {
  [K in MatrixGoogleBoundaryPlainKey]: K extends `googleBoundary.${infer Key}` ? Key : never
}[MatrixGoogleBoundaryPlainKey]

/** One locked `googleBoundary.*` line (shared/matrix-google-boundary-copy.ts, Owner Decision #7). */
function googleText(locale: Locale, key: GooglePlainKey): string {
  return matrixGoogleBoundaryText(locale, `googleBoundary.${key}`)
}

/**
 * The lines the locked copy doesn't cover, in every locale: a numbered name for an account without
 * an address, the Atum Free warning before connecting, and why an assistant on Atum's not-yet-ready
 * route or on a model the person brought can't use Google today.
 */
const OWN_COPY: Record<
  Locale,
  {
    account: (index: number) => string
    freeWarning: string
    assistant: Record<'route' | 'ownModel' | 'pausedRoute' | 'pausedOwnModel', string>
  }
> = {
  en: {
    account: index => `Google account ${index}`,
    freeWarning: 'Connecting Google pauses any assistant using Atum Free.',
    assistant: {
      route: 'Google works when Atum’s Google AI is ready.',
      ownModel: 'Google needs Atum’s AI, not your current model.',
      pausedRoute: 'Waiting for Atum’s Google AI.',
      pausedOwnModel: 'Switch to Atum’s AI to use Google.'
    }
  },
  vi: {
    account: index => `Tài khoản Google ${index}`,
    freeWarning: 'Kết nối Google sẽ tạm dừng các trợ lý đang dùng Atum Free.',
    assistant: {
      route: 'Google hoạt động khi AI Google của Atum sẵn sàng.',
      ownModel: 'Google cần AI của Atum, không dùng mô hình hiện tại.',
      pausedRoute: 'Đang chờ AI Google của Atum.',
      pausedOwnModel: 'Chuyển sang AI của Atum để dùng Google.'
    }
  },
  zh: {
    account: index => `Google 账号 ${index}`,
    freeWarning: '连接 Google 会暂停正在使用 Atum Free 的助手。',
    assistant: {
      route: 'Atum 的 Google AI 就绪后即可使用。',
      ownModel: 'Google 需要 Atum AI，不支持当前模型。',
      pausedRoute: '正在等待 Atum 的 Google AI。',
      pausedOwnModel: '切换到 Atum AI 以使用 Google。'
    }
  },
  'zh-hant': {
    account: index => `Google 帳號 ${index}`,
    freeWarning: '連接 Google 會暫停正在使用 Atum Free 的助理。',
    assistant: {
      route: 'Atum 的 Google AI 就緒後即可使用。',
      ownModel: 'Google 需要 Atum AI，不支援目前模型。',
      pausedRoute: '正在等待 Atum 的 Google AI。',
      pausedOwnModel: '切換到 Atum AI 以使用 Google。'
    }
  },
  ja: {
    account: index => `Google アカウント ${index}`,
    freeWarning: 'Google に接続すると、Atum Free を使っているアシスタントが一時停止します。',
    assistant: {
      route: 'Atum の Google AI の準備を待っています。',
      ownModel: 'Google には Atum AI が必要です。',
      pausedRoute: 'Atum の Google AI を待っています。',
      pausedOwnModel: 'Google を使うには Atum AI に切り替えます。'
    }
  }
}

export { accountUsesAtumFree } from './google-account-free'

export function matrixGoogleFreeWarning(locale: Locale): string {
  return OWN_COPY[locale].freeWarning
}

function serviceNames(locale: Locale, services: readonly MatrixGoogleService[]): string {
  return services
    .map(service => googleText(locale, `services.${MATRIX_GOOGLE_SERVICE_KIND[service]}`))
    .join(', ')
}

/** Google moved on since this window read it: only a fresh read can offer the next step. */
function matrixGoogleStale(error: MatrixGoogleConnectionError | undefined): boolean {
  return error === 'conflict' || error === 'disconnect_required'
}

/**
 * What a Google connection says in one line, the same in the first chat and in Settings: the services
 * confirmed as shared, or why there are none. Nothing when there is simply no connection yet.
 */
export function matrixGoogleConnectionLine(
  locale: Locale,
  { accessMode, error, grantedServices, missingServices, protocol, state }: MatrixGoogleConnectionViewModel
): string | undefined {
  if (matrixGoogleStale(error)) {
    return googleText(locale, error === 'conflict' ? 'readOnly.changed' : 'readOnly.fullActiveNote')
  }

  switch (state) {
    case 'connected_all':

    case 'connected_partial':
      return [
        matrixGoogleBoundaryText(
          locale,
          protocol === 'read_only_v3' && accessMode === 'read_only' ? 'googleBoundary.readOnly.verified' : 'googleBoundary.shared',
          { services: serviceNames(locale, grantedServices) }
        ),
        ...(missingServices.length
          ? [matrixGoogleBoundaryText(locale, 'googleBoundary.notShared', { services: serviceNames(locale, missingServices) })]
          : [])
      ].join(' · ')

    case 'connected_unknown_scopes':
      return googleText(locale, 'scopesUnknown')

    case 'no_services_granted':
      return googleText(locale, 'noneShared')

    case 'reconnect_needed':
      return googleText(locale, 'needsReconnect')

    case 'revocation_unknown':
      return googleText(locale, 'revocationUnknown')

    case 'denied':
      return googleText(locale, 'denied')

    case 'cancelled':
      return googleText(locale, 'cancelled')

    case 'unavailable':
      return googleText(locale, 'unavailable')

    case 'error':
      return googleText(locale, 'actionFailed')

    case 'disconnected':
      return undefined
  }
}

/** How a Connect that didn't finish reads. A connection that is still there says so, never "Nothing was connected". */
export function matrixGoogleFailureLine(locale: Locale, error: MatrixGoogleConnectionError, connected: boolean): string | undefined {
  return connected && !matrixGoogleStale(error)
    ? googleText(locale, 'actionFailed')
    : matrixGoogleConnectionLine(locale, projectMatrixGoogleConnectionView({ status: null, error }))
}

/** The preparation for Google's own screen. Only this Mac's own sign-in (`choosable`) accepts some services and not others. */
export function matrixGoogleConsentLines(locale: Locale, choosable: boolean): string[] {
  return [googleText(locale, 'disclosureWarning'), ...(choosable ? [googleText(locale, 'chooseServicesHint')] : [])]
}

export function matrixGoogleAccountMismatch(locale: Locale): string {
  return googleText(locale, 'accountMismatch')
}

/** `refreshing`: read again behind what is already on screen, so services ticked but not sent stay ticked. */
type ViewState = 'error' | 'idle' | 'loading' | 'ready' | 'refreshing' | 'unavailable'
type PendingAction = 'connect:google' | `disconnect:${string}` | `source:${string}` | null

interface MatrixGoogleConnectionSettingsProps {
  identity: MatrixIdentity
  active: boolean
  bridge?: MatrixGoogleConnectionBridge
  /** Whether the default assistant can use Google (MatrixSnapshot.googleAssistant). */
  assistant?: MatrixGoogleAssistantAccess
  usesAtumFree?: boolean
  /**
   * The default assistant's plan when it is on a model the person brought: Atum Free (Google
   * pauses), or a linked consumer plan that asks for the one-time training-off confirmation
   * (Owner Decision #7). Absent, the line keeps today's own-model wording.
   */
  assistantPlan?: 'atum_free' | MatrixConsumerPlan
}

/** The account's address: its Gmail or Drive source, else its primary calendar. */
function accountLabel(sources: MatrixGoogleConnectionSource[]): string | undefined {
  return (
    sources.find(source => source.kind !== 'calendar')?.label ||
    sources.find(source => source.kind === 'calendar' && source.primary)?.label ||
    undefined
  )
}

/** The assistant line for the snapshot's state; none when the snapshot says nothing. */
function assistantLine(
  locale: Locale,
  assistant: MatrixGoogleAssistantAccess | undefined,
  plan?: MatrixGoogleConnectionSettingsProps['assistantPlan']
): string | null {
  const own = OWN_COPY[locale].assistant

  // On a model the person brought, the plan says what Google needs: nothing on Atum Free, or the
  // one-time confirmation on a linked consumer plan.
  const ownModel = assistant?.reason === 'own_model' && plan
    ? plan === 'atum_free'
      ? googleText(locale, 'assistant.pausedFree')
      : matrixGoogleBoundaryText(locale, 'googleBoundary.assistant.needsAttestation', { plan: MATRIX_CONSUMER_PLAN_NAMES[plan] })
    : undefined

  switch (assistant?.state) {
    case 'ready':
      return googleText(locale, 'assistant.ready')

    case 'connect':
      return googleText(locale, 'assistant.connect')

    case 'paused':
      return assistant.reason === 'own_model' ? (ownModel ?? own.pausedOwnModel) : own.pausedRoute

    case 'unavailable':
      return assistant.reason === 'own_model'
        ? (ownModel ?? own.ownModel)
        : assistant.reason === 'route'
          ? own.route
          : null

    default:
      return null
  }
}

/**
 * The one Google step, the same in the first chat and in Settings, and the only preparation people need for Google's
 * unverified-app screen. There is no consent card before Google's own consent screen.
 *
 * On an account that offers read-only access (`view.canConnectReadOnly`) the person ticks the services first. Nothing is
 * ticked for them, not even what is shared now, and a connected account shows only "Change Google services" until they
 * ask. On such an account no other way to connect is drawn: full access, and connecting that is off, are notes.
 *
 * An account that grants broad access (`view.canConnectLegacyFull`) says what it grants above the button that opens Google.
 */
export function MatrixGoogleDisclosure({
  autoFocus = false,
  busy = false,
  busyLabel,
  children,
  choosable = false,
  className,
  error,
  label,
  onContinue,
  onRefresh,
  usesAtumFree = false,
  view
}: {
  /** The person just asked for this step: start at the first service, or at what connecting grants (never on the button). */
  autoFocus?: boolean
  busy?: boolean
  busyLabel?: string
  /** What sits beside Continue (the first chat's Not now). */
  children?: ReactNode
  /** Google's screen on this connection accepts some services and not others (this Mac's own sign-in). */
  choosable?: boolean
  className?: string
  /** How the last Connect ended, when it didn't finish. */
  error?: MatrixGoogleConnectionError
  label?: string
  /** `services`: what the person ticked, on a read-only account only. */
  onContinue: (services?: MatrixGoogleService[]) => void
  onRefresh?: () => void
  usesAtumFree?: boolean
  view?: MatrixGoogleConnectionViewModel
}) {
  const { locale } = useI18n()
  const hintId = useId()
  const noteId = useId()
  const note = useRef<HTMLParagraphElement>(null)
  const [changing, setChanging] = useState<boolean>()
  const [ticked, setTicked] = useState<readonly MatrixGoogleService[]>([])
  const picking = view?.canConnectReadOnly === true
  const changeable = picking && view.canChangeReadOnlyServices && view.state !== 'reconnect_needed'
  const legacy = view?.canConnectLegacyFull === true

  useEffect(() => {
    if (autoFocus) {note.current?.focus()}
  }, [autoFocus])

  if (view?.protocol === 'read_only_v3' && !picking) {
    // A disconnect that isn't confirmed has its own line; "full access is active" would contradict it.
    const line = view.requiresDisconnectBeforeReadOnly && view.state !== 'revocation_unknown'
      ? 'readOnly.fullActiveNote'
      : !view.readOnlyConnectEnabled && (view.state === 'disconnected' || view.state === 'reconnect_needed')
        ? 'readOnly.connectDisabled'
        : undefined

    return line ? (
      <p className={cn('atum-settings-row-help', className)} data-matrix-google-note role="status">
        {googleText(locale, line)}
      </p>
    ) : null
  }

  if (changeable && !changing) {
    return (
      <div className={className} data-matrix-google-disclosure>
        <Button autoFocus={changing === false} className="-ms-2.5" disabled={busy} onClick={() => setChanging(true)} size="sm" variant="text">
          {googleText(locale, 'readOnly.changeServices')}
        </Button>
      </div>
    )
  }

  const stale = picking && onRefresh && matrixGoogleStale(error)

  return (
    <div className={cn('flex min-w-0 flex-col items-start gap-1.5', className)} data-matrix-google-disclosure>
      {usesAtumFree && !changeable && (
        <span className="atum-settings-row-help" data-matrix-google-free-warning>{matrixGoogleFreeWarning(locale)}</span>
      )}
      {picking && (
        <fieldset className="flex w-full min-w-0 flex-col gap-2 pb-1" disabled={busy || stale}>
          <legend className="atum-settings-row-help pb-2">
            {googleText(locale, view.canChangeReadOnlyServices ? 'readOnly.changeServicesHelp' : 'readOnly.lead')}
          </legend>
          {MATRIX_GOOGLE_SERVICES.map((service, index) => (
            <label className="flex w-full items-start gap-2" key={service}>
              <Checkbox
                autoFocus={index === 0 && (autoFocus || changing)}
                checked={ticked.includes(service)}
                className="mt-0.5 border-(--atum-line-strong)"
                // Kept in the order the consent names them, whatever order they were ticked in.
                onCheckedChange={on => setTicked(MATRIX_GOOGLE_SERVICES.filter(item => item === service ? on === true : ticked.includes(item)))}
              />
              <span className="min-w-0">
                <span className="atum-settings-row-title">{googleText(locale, `services.${MATRIX_GOOGLE_SERVICE_KIND[service]}`)}</span>
                <span className="atum-settings-row-help">{googleText(locale, `readOnly.service.${MATRIX_GOOGLE_SERVICE_KIND[service]}`)}</span>
              </span>
            </label>
          ))}
        </fieldset>
      )}
      {legacy && (
        <p className="atum-settings-row-help outline-none" data-matrix-google-legacy-note id={noteId} ref={note} tabIndex={-1}>
          {googleText(locale, 'legacyFull.note')}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {stale ? (
          <Button disabled={busy} onClick={onRefresh} size="sm">
            {matrixGoogleBoundaryText(locale, 'syncPill.action.refresh')}
          </Button>
        ) : (
          <Button
            aria-busy={busy || undefined}
            aria-describedby={legacy ? noteId : picking && !ticked.length ? hintId : undefined}
            disabled={busy || (picking && !ticked.length)}
            onClick={() => picking ? onContinue([...ticked]) : onContinue()}
            size="sm"
          >
            {busy ? (busyLabel ?? googleText(locale, 'connecting')) : picking ? googleText(locale, 'readOnly.continue') : (label ?? googleText(locale, view?.state === 'reconnect_needed' ? 'reconnect' : 'connect'))}
          </Button>
        )}
        {changeable && (
          <Button onClick={() => { setChanging(false); setTicked([]) }} size="sm" variant="text">
            {googleText(locale, 'disconnectCancel')}
          </Button>
        )}
        {children}
      </div>
      {picking && !ticked.length && !busy && !stale && (
        <p className="atum-settings-row-help" id={hintId}>{googleText(locale, 'readOnly.selectOne')}</p>
      )}
      {!stale && matrixGoogleConsentLines(locale, choosable).map(line => (
        <p className="atum-settings-row-help" data-matrix-google-warning key={line}>
          {line}
        </p>
      ))}
    </div>
  )
}

function defaultBridge(): MatrixGoogleConnectionBridge | undefined {
  return (
    window.atumMatrix as (typeof window.atumMatrix & { googleConnections?: MatrixGoogleConnectionBridge }) | undefined
  )?.googleConnections
}

function groupsFor(
  status: MatrixGoogleConnectionStatus
): Array<{ groupId: string; sources: MatrixGoogleConnectionSource[] }> {
  const groups = new Map<string, MatrixGoogleConnectionSource[]>()

  for (const source of status.sources) {
    const entries = groups.get(source.groupId) ?? []
    entries.push(source)
    groups.set(source.groupId, entries)
  }

  return [...groups.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([groupId, sources]) => ({
      groupId,
      // Gmail, then Calendar, then Drive, the order the consent names them.
      sources: [...sources].sort(
        (left, right) => KIND_ORDER[left.kind] - KIND_ORDER[right.kind] || left.id.localeCompare(right.id)
      )
    }))
}

const KIND_ORDER: Record<MatrixGoogleConnectionSource['kind'], number> = { email: 0, calendar: 1, drive: 2 }

/** The person has a Google connection to manage here, whatever its state. */
function hasConnection(status: MatrixGoogleConnectionStatus | null): boolean {
  return Boolean(status && (status.accountState ? status.accountState !== 'disconnected' : status.sources.length))
}

/**
 * Per-Matrix-identity Google connection controls. The component never receives
 * credentials or account paths; it only renders the bridge's safe source list.
 */
export function MatrixGoogleConnectionSettings({
  identity,
  active,
  bridge = defaultBridge(),
  assistant,
  usesAtumFree = false,
  assistantPlan
}: MatrixGoogleConnectionSettingsProps) {
  const { locale } = useI18n()
  const text = (key: GooglePlainKey) => googleText(locale, key)
  const identityKey = `${identity.userId}\u0000${identity.deviceId}`
  const [status, setStatus] = useState<MatrixGoogleConnectionStatus | null>(null)
  const [state, setState] = useState<ViewState>('idle')
  const [pending, setPending] = useState<PendingAction>(null)
  // A read that failed for a moment (the saved connection stays) reads differently from an action
  // that failed (M-T2).
  const [failure, setFailure] = useState<{ error: MatrixGoogleConnectionError; read: boolean } | null>(null)
  // What Disconnect acts on: the account-wide (hosted) connection, or one legacy per-Mac source group.
  const [disconnectTarget, setDisconnectTarget] = useState<
    { kind: 'account'; email?: string; revision?: number } | { kind: 'group'; groupId: string; email?: string } | null
  >(null)
  // Google disconnected: one quiet confirmation until the next action.
  const [disconnected, setDisconnected] = useState(false)
  const lifetime = useRef(0)
  const request = useRef(0)
  const mounted = useRef(false)
  // A Connect opened Google in the browser. A read-only one is confirmed only by a newer revision: until
  // then the account still answers with the connection it had before.
  const awaiting = useRef<{ afterRevision?: number } | null>(null)
  // A failed action is not new connection truth. Keep the last successful
  // projection for this identity so a transient bridge failure cannot erase
  // controls the user needs to recover or revoke access.
  const lastGoodStatus = useRef<MatrixGoogleConnectionStatus | null>(null)

  const accepts = useCallback(
    (started: number, currentLifetime: number) =>
      mounted.current && active && request.current === started && lifetime.current === currentLifetime,
    [active]
  )

  // A focus refresh may supersede the returned projection while this action still owns the controls.
  const finishPending = useCallback((action: PendingAction, currentLifetime: number) => {
    if (mounted.current && lifetime.current === currentLifetime) {
      setPending(current => current === action ? null : current)
    }
  }, [])

  const retainLastGoodStatus = useCallback((error: MatrixGoogleConnectionError, read = false) => {
    const retained = lastGoodStatus.current
    setFailure({ error, read })
    setStatus(retained)

    // A failed read keeps a saved connection on screen. "Not connected" it cannot confirm: that asks to be read again.
    setState(
      retained && (!read || hasConnection(retained))
        ? retained.available ? 'ready' : 'unavailable'
        : error === 'unavailable' ? 'unavailable' : 'error'
    )

    return false
  }, [])

  const apply = useCallback(
    (result: MatrixGoogleConnectionResult, started: number, currentLifetime: number, fromRead = false) => {
      if (!accepts(started, currentLifetime)) {
        return false
      }

      if (!result.status) {
        return retainLastGoodStatus(result.error, fromRead)
      }

      lastGoodStatus.current = result.status
      const { afterRevision } = awaiting.current ?? {}

      if (googleAnswered(result.status, afterRevision)) {
        awaiting.current = null
      }

      if (hasConnection(result.status)) {setDisconnected(false)}
      if (fromRead) {
        const revision = result.status.accountRevision
        setDisconnectTarget(target => target?.kind === 'account' && target.revision !== revision ? null : target)
      }

      setStatus(result.status)
      setState(result.status.available ? 'ready' : 'unavailable')
      setFailure(null)

      return true
    },
    [accepts, retainLastGoodStatus]
  )

  const refresh = useCallback(async (onFocus = false) => {
    if (!active || !bridge) {
      return
    }

    const started = ++request.current
    const currentLifetime = lifetime.current
    setState(current => current === 'ready' || current === 'refreshing' ? 'refreshing' : 'loading')
    setFailure(null)

    try {
      const result = await bridge.status()

      if (apply(result, started, currentLifetime, true) && onFocus && awaiting.current) {
        const current = () => accepts(started, currentLifetime)
        const confirmed = await recheckHostedGoogleStatus(bridge, current, awaiting.current.afterRevision)

        if (confirmed) {apply(confirmed, started, currentLifetime, true)}
      }
    } catch {
      if (accepts(started, currentLifetime)) {
        retainLastGoodStatus('network', true)
      }
    }
  }, [accepts, active, apply, bridge, retainLastGoodStatus])

  useEffect(() => {
    lifetime.current++
    request.current++
    mounted.current = active
    awaiting.current = null
    setStatus(null)
    lastGoodStatus.current = null
    setPending(null)
    setFailure(null)
    setDisconnectTarget(null)
    setDisconnected(false)

    if (!active) {
      setState('idle')

      return
    }

    if (!bridge) {
      setState('unavailable')

      return
    }

    void refresh()
    const effectRequest = request.current

    return () => {
      mounted.current = false
      request.current = Math.max(request.current, effectRequest + 1)
    }
  }, [active, bridge, identityKey, refresh])

  // Platform OAuth finishes in the browser; returning to Atum reconciles the account projection.
  // A layout effect attaches the listener in the same commit that shows the account, so a focus
  // that arrives before passive effects flush still refreshes instead of leaving a stale Connect.
  useLayoutEffect(() => {
    if (!active || !status?.accountState || pending === 'disconnect:account') {
      return
    }

    const focus = () => void refresh(true)
    window.addEventListener('focus', focus)

    return () => window.removeEventListener('focus', focus)
  }, [active, pending, refresh, status?.accountState])

  // One consent for Gmail, Calendar and Drive. On this Mac's own sign-in the person may untick any of
  // them, and the pane offers the rest quietly; the account's (hosted) sign-in takes all of them.
  // A read-only account names the services ticked in Atum and the revision they were ticked against.
  const connect = useCallback(async (services?: MatrixGoogleService[]) => {
    if (!active || !bridge || pending !== null) {
      return
    }

    const action: PendingAction = 'connect:google'
    const started = ++request.current
    const currentLifetime = lifetime.current
    const expectedRevision = status?.accountRevision
    awaiting.current = { afterRevision: expectedRevision }
    setPending(action)
    setFailure(null)
    setDisconnected(false)

    try {
      apply(
        !services
          ? await bridge.connect('google')
          : (await bridge.connectReadOnly?.({ services, expectedRevision })) ?? { status: null, error: 'unavailable' },
        started,
        currentLifetime
      )
    } catch {
      if (accepts(started, currentLifetime)) {
        retainLastGoodStatus('network')
      }
    } finally {
      finishPending(action, currentLifetime)
    }
  }, [accepts, active, apply, bridge, finishPending, pending, retainLastGoodStatus, status?.accountRevision])

  const setSourceEnabled = useCallback(
    async (source: MatrixGoogleConnectionSource) => {
      if (!active || !bridge || pending !== null) {
        return
      }

      const started = ++request.current
      const currentLifetime = lifetime.current
      const action: PendingAction = `source:${source.id}`
      const nextEnabled = !source.enabled
      setPending(action)
      setFailure(null)
      setDisconnected(false)
      setStatus(current =>
        current
          ? {
              ...current,
              sources: current.sources.map(item => (item.id === source.id ? { ...item, enabled: nextEnabled } : item))
            }
          : current
      )

      try {
        apply(await bridge.setSourcePreferences([{ id: source.id, enabled: nextEnabled }]), started, currentLifetime)
      } catch {
        if (accepts(started, currentLifetime)) {
          retainLastGoodStatus('network')
        }
      } finally {
        finishPending(action, currentLifetime)
      }
    },
    [accepts, active, apply, bridge, finishPending, pending, retainLastGoodStatus]
  )

  const disconnectFailed = text('disconnectFailed')

  const disconnect = useCallback(async () => {
    if (!active || !bridge || !disconnectTarget || pending !== null) {
      return
    }

    const target = disconnectTarget
    const started = ++request.current
    const currentLifetime = lifetime.current
    const action: PendingAction = target.kind === 'account' ? 'disconnect:account' : `disconnect:${target.groupId}`
    let completed = false
    let applied = false
    awaiting.current = null
    setPending(action)
    setFailure(null)
    setDisconnected(false)

    try {
      if (target.kind === 'account' && !bridge.disconnectAccount) {
        throw new Error(disconnectFailed)
      }

      const result = target.kind === 'account'
        ? await bridge.disconnectAccount!(target.revision)
        : await bridge.disconnect(target.groupId)

      const succeeded = apply(result, started, currentLifetime)
      applied = true

      if (target.kind === 'account' && accepts(started, currentLifetime)) {
        if (result.error === 'conflict' || result.error === 'busy') {
          setDisconnectTarget(null)
          void refresh()
          return
        }
        if (result.status?.accountState === 'attention' && result.status.accountReason === 'revocation_unknown') {
          setDisconnectTarget({ kind: 'account', email: result.status.accountEmail, revision: result.status.accountRevision })
        }
      }

      // The account is disconnected only when the platform says so: a revocation it couldn't confirm
      // leaves the dialog open with the failure line, and Disconnect can be pressed again.
      if (!succeeded || (target.kind === 'account' && result.status?.accountState !== 'disconnected')) {
        throw new Error(disconnectFailed)
      }

      completed = succeeded
    } catch {
      if (!applied && accepts(started, currentLifetime)) {
        retainLastGoodStatus('network')
      }

      // ConfirmDialog renders thrown messages. IPC implementation details are
      // neither actionable nor localized, so expose only the panel's copy.
      throw new Error(disconnectFailed)
    } finally {
      finishPending(action, currentLifetime)

      if (completed && accepts(started, currentLifetime)) {
        setDisconnectTarget(null)
        setDisconnected(true)
      }
    }
  }, [accepts, active, apply, bridge, disconnectTarget, finishPending, pending, refresh, retainLastGoodStatus, disconnectFailed])

  const groups = useMemo(() => (status ? groupsFor(status) : []), [status])
  const degraded = Boolean(status?.degraded || status?.sources.some(source => source.state === 'reconnect'))
  const loading = state === 'loading' || state === 'refreshing'
  const shown = state === 'ready' || state === 'refreshing'
  const line = assistantLine(locale, assistant, assistantPlan)
  const connected = hasConnection(status)
  const view = projectMatrixGoogleConnectionView(status && { status })
  const viewLine = matrixGoogleConnectionLine(locale, view)
  const refreshLabel = matrixGoogleBoundaryText(locale, loading ? 'syncPill.action.refreshing' : 'syncPill.action.refresh')

  // Disconnect is what finishes an unconfirmed disconnect; offering Reconnect beside it would say the opposite.
  const finishDisconnect = view.state === 'revocation_unknown'

  const failureLine = !failure
    ? undefined
    : failure.read && (failure.error === 'network' || failure.error === 'busy')
      ? text('temporarilyUnavailable')
      : matrixGoogleFailureLine(locale, failure.error, connected)

  const accountTitle = status?.accountState === 'ready'
    ? status.accountEmail
      ? matrixGoogleBoundaryText(locale, 'googleBoundary.connectedAs', { email: status.accountEmail })
      : view.state === 'connected_unknown_scopes' ? viewLine : text('connected')
    : viewLine

  // Connecting is offered only when the assistant could use it (or the snapshot is silent):
  // connecting for an assistant that can't use Google would be a dead end.
  const offerConnect = !assistant || matrixGoogleConnectOffered(assistant) || matrixGoogleToolsUsable(assistant)

  const connectStep = (
    <MatrixGoogleDisclosure
      busy={pending !== null}
      choosable={status?.accountState === undefined}
      className={cn('px-3.5 pb-3', !connected && 'pt-3')}
      error={failure?.error}
      // Ticks belong to the connection they were made against: a newer one starts with none.
      key={view.accountRevision}
      label={groups.length ? text('addAccount') : undefined}
      onContinue={services => void connect(services)}
      onRefresh={() => void refresh()}
      usesAtumFree={usesAtumFree}
      view={view}
    />
  )

  // Google is always discoverable in Account. An unavailable build or an assistant that
  // cannot use it says why in place instead of silently removing the integration.
  if (!active) {
    return null
  }

  return (
    <>
      <SettingsSection
        action={
          // A read that failed offers Refresh in its own row; with nothing connected,
          // Connect Google is the one action.
          bridge &&
          state !== 'error' &&
          (connected || loading) && (
            <Tip label={refreshLabel}>
              <button
                aria-label={refreshLabel}
                className="atum-icon-btn size-6"
                data-icon-only
                disabled={loading || pending !== null}
                onClick={() => void refresh()}
                type="button"
              >
                <RefreshCw aria-hidden className={cn('size-3.5', loading && 'animate-spin')} />
              </button>
            </Tip>
          )
        }
        data-matrix-google-connections
        foot={
          failureLine && shown ? (
            <span role="status">{failureLine}</span>
          ) : status?.accountNotice === 'google_account_mismatch' ? (
            <span role="status">{text('accountMismatch')}</span>
          ) : disconnected ? (
            <span data-matrix-google-disconnected role="status">
              {text('disconnectedBanner')}
            </span>
          ) : shown ? (
            <span data-matrix-google-privacy>{text('privacyLine')}</span>
          ) : undefined
        }
        help={offerConnect && groups.length > 0 && line ? line : text('subtitle')}
        tip={text('sectionTip')}
        title={text('title')}
      >
        {shown && status ? (
          status.accountState === 'ready' || status.accountState === 'attention' ? (
            <>
              <SettingsRow
                className="atum-settings-row-quiet"
                control={
                  bridge?.disconnectAccount && (
                    <Button
                      data-matrix-google-disconnect-account
                      disabled={pending !== null}
                      onClick={() => setDisconnectTarget({ kind: 'account', email: status.accountEmail, revision: status.accountRevision })}
                      size="sm"
                      variant={finishDisconnect ? 'secondary' : 'text'}
                    >
                      {text('disconnect')}
                    </Button>
                  )
                }
                help={status.accountState === 'ready' && accountTitle !== viewLine ? viewLine : undefined}
                role="status"
                title={accountTitle}
              />
              {/* Reconnect is about the account, like Connect: offered whatever the assistant can do now. */}
              {(view.protocol === 'read_only_v3' || view.canConnectLegacyFull) && connectStep}
            </>
          ) : (status.accountState === 'disconnected' || offerConnect) ? (
            connectStep
          ) : (
            // The assistant can't use Google now: say why, offer nothing.
            <SettingsRow className="atum-settings-row-quiet" role="status" title={line ?? text('subtitle')} />
          )
        ) : (
          <SettingsRow
            className="atum-settings-row-quiet"
            control={
              state === 'error' &&
              bridge && (
                <Button onClick={() => void refresh()} size="sm" variant="secondary">
                  {refreshLabel}
                </Button>
              )
            }
            role="status"
            title={state === 'error' ? text('loadFailed') : state === 'unavailable' ? text('unavailable') : refreshLabel}
          />
        )}
      </SettingsSection>
      {shown &&
        status &&
        groups.map(({ groupId, sources }, index) => {
          const name = accountLabel(sources) ?? OWN_COPY[locale].account(index + 1)
          const reconnect = sources.some(source => source.state === 'reconnect')

          const missing = MATRIX_GOOGLE_SERVICES.filter(
            service => !sources.some(source => source.kind === MATRIX_GOOGLE_SERVICE_KIND[service])
          )

          // One card per Google account: the account and Disconnect, then what it shares.
          return (
            <div
              className="atum-settings-group"
              data-matrix-google-group={groupId}
              data-testid="matrix-google-group"
              key={groupId}
            >
              <SettingsRow
                control={
                  <Button
                    disabled={pending !== null}
                    // The dialog names the account only by an address, never by a calendar's name.
                    onClick={() =>
                      setDisconnectTarget({ kind: 'group', groupId, email: name.includes('@') ? name : undefined })
                    }
                    size="sm"
                    variant="text"
                  >
                    {text('disconnectShort')}
                  </Button>
                }
                help={reconnect ? <span data-tone="warn">{text('needsReconnect')}</span> : undefined}
                title={<span className="truncate font-medium">{name}</span>}
              />
              {sources.map(source => {
                const kind = text(`services.${source.kind}`)

                // Gmail, Drive and the main calendar are the account itself (named above);
                // any other calendar shows its own name under the word Calendar.
                const ownName =
                  source.kind === 'calendar' && source.label && source.label !== name ? source.label : undefined

                return (
                  <SettingsRow
                    as="label"
                    control={
                      <Switch
                        aria-label={`${kind}: ${source.label || kind}`}
                        checked={source.enabled}
                        disabled={pending !== null}
                        onCheckedChange={() => void setSourceEnabled(source)}
                      />
                    }
                    help={ownName}
                    key={source.id}
                    title={kind}
                  />
                )
              })}
              {missing.length > 0 && offerConnect && (
                <SettingsRow
                  className="atum-settings-row-quiet"
                  control={
                    <Button disabled={pending !== null} onClick={() => void connect()} size="sm" variant="text">
                      {text('allow')}
                    </Button>
                  }
                  data-matrix-google-missing
                  title={matrixGoogleBoundaryText(locale, 'googleBoundary.notShared', { services: serviceNames(locale, missing) })}
                />
              )}
            </div>
          )
        })}
      {degraded && shown && !groups.length && (
        <p className="atum-settings-section-foot" role="status">
          {text('needsReconnect')}
        </p>
      )}
      <ConfirmDialog
        busyLabel={text('disconnecting')}
        cancelLabel={text('disconnectCancel')}
        confirmLabel={text('disconnectConfirm')}
        description={text('disconnectDescription')}
        destructive
        onClose={() => setDisconnectTarget(null)}
        onConfirm={disconnect}
        open={disconnectTarget !== null}
        title={disconnectTarget?.email ? matrixGoogleBoundaryText(locale, 'googleBoundary.disconnectTitleAccount', { email: disconnectTarget.email }) : text('disconnectTitle')}
      />
    </>
  )
}
