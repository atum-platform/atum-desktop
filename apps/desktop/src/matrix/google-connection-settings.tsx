import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { Switch } from '@/components/ui/switch'
import { Tip } from '@/components/ui/tooltip'
import { type Locale, useI18n } from '@/i18n'
import { RefreshCw } from '@/lib/icons'
import { cn } from '@/lib/utils'

import type { MatrixIdentity, MatrixSnapshot } from '../../shared/matrix'
import {
  MATRIX_CONSUMER_PLAN_NAMES,
  type MatrixConsumerPlan,
  type MatrixGoogleBoundaryPlainKey,
  matrixGoogleBoundaryText
} from '../../shared/matrix-google-boundary-copy'
import type {
  MatrixGoogleConnectionBridge,
  MatrixGoogleConnectionError,
  MatrixGoogleConnectionResult,
  MatrixGoogleConnectionSource,
  MatrixGoogleConnectionStatus
} from '../../shared/matrix-google-connections'
import {
  type MatrixGoogleAssistantAccess,
  matrixGoogleConnectOffered,
  matrixGoogleToolsUsable
} from '../../shared/matrix-google-tools'

import { recheckHostedGoogleStatus } from './first-run-sources'
import { SettingsRow, SettingsSection } from './settings-row'

/**
 * The card's words. Everything the Google boundary says (connect, reconnect, a short outage,
 * the services, Disconnect and what it does, the assistant line) is the locked
 * `googleBoundary.*` copy (shared/matrix-google-boundary-copy.ts, Owner Decision #7). Only lines
 * that copy doesn't cover stay here: a numbered name for an account without an address, the
 * Atum Free warning before connecting, and why an assistant on Atum's not-yet-ready route or on
 * a model the person brought can't use Google today.
 */
interface GoogleConnectionsCopy {
  title: string
  subtitle: string
  tip: string
  privacyLine: string
  refresh: string
  refreshing: string
  unavailable: string
  accountConnected: string
  /** The Google account Atum is connected to (one short line; the email is the pinned account). */
  accountConnectedAs: (email: string) => string
  /** Another Google account tried to connect and was refused (one short line, no extra screen). */
  accountMismatch: string
  loadFailed: string
  actionFailed: string
  /** A read failed for a moment while the saved connection stays (M-T2). */
  temporarilyUnavailable: string
  /** Google asks to be connected again (`google_reconnect_required`). */
  reconnect: string
  reconnectAction: string
  connect: string
  addAccount: string
  connecting: string
  account: (index: number) => string
  disconnect: string
  /** The account-wide Disconnect Google button. */
  accountDisconnect: string
  disconnectTitle: string
  disconnectTitleAccount: (email: string) => string
  disconnectDescription: string
  disconnectConfirm: string
  disconnectCancel: string
  disconnecting: string
  disconnected: string
  disconnectFailed: string
  notShared: (services: string) => string
  allow: string
  /** Until Google finishes reviewing Atum, people see its unverified-app screen. */
  disclosureWarning: string
  freeWarning: string
  /** The assistant line (MatrixSnapshot.googleAssistant). */
  assistant: {
    ready: string
    connect: string
    needsAttestation: (plan: string) => string
    pausedFree: string
    route: string
    ownModel: string
    pausedRoute: string
    pausedOwnModel: string
  }
  sources: Record<MatrixGoogleConnectionSource['kind'], string>
}

/** The lines the locked boundary copy doesn't cover, in every locale. */
const local: Record<
  Locale,
  Pick<GoogleConnectionsCopy, 'account' | 'freeWarning'> & {
    assistant: Pick<GoogleConnectionsCopy['assistant'], 'route' | 'ownModel' | 'pausedRoute' | 'pausedOwnModel'>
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

function googleCopy(locale: Locale): GoogleConnectionsCopy {
  const text = (key: MatrixGoogleBoundaryPlainKey) => matrixGoogleBoundaryText(locale, key)
  const own = local[locale] ?? local.vi

  return {
    title: text('googleBoundary.title'),
    subtitle: text('googleBoundary.subtitle'),
    tip: text('googleBoundary.sectionTip'),
    privacyLine: text('googleBoundary.privacyLine'),
    refresh: text('syncPill.action.refresh'),
    refreshing: text('syncPill.action.refreshing'),
    unavailable: text('googleBoundary.unavailable'),
    accountConnected: text('googleBoundary.connected'),
    accountConnectedAs: email => matrixGoogleBoundaryText(locale, 'googleBoundary.connectedAs', { email }),
    accountMismatch: text('googleBoundary.accountMismatch'),
    loadFailed: text('googleBoundary.loadFailed'),
    actionFailed: text('googleBoundary.actionFailed'),
    temporarilyUnavailable: text('googleBoundary.temporarilyUnavailable'),
    reconnect: text('googleBoundary.needsReconnect'),
    reconnectAction: text('googleBoundary.reconnect'),
    connect: text('googleBoundary.connect'),
    addAccount: text('googleBoundary.addAccount'),
    connecting: text('googleBoundary.connecting'),
    account: own.account,
    disconnect: text('googleBoundary.disconnectShort'),
    accountDisconnect: text('googleBoundary.disconnect'),
    disconnectTitle: text('googleBoundary.disconnectTitle'),
    disconnectTitleAccount: email => matrixGoogleBoundaryText(locale, 'googleBoundary.disconnectTitleAccount', { email }),
    disconnectDescription: text('googleBoundary.disconnectDescription'),
    disconnectConfirm: text('googleBoundary.disconnectConfirm'),
    disconnectCancel: text('googleBoundary.disconnectCancel'),
    disconnecting: text('googleBoundary.disconnecting'),
    disconnected: text('googleBoundary.disconnectedBanner'),
    disconnectFailed: text('googleBoundary.disconnectFailed'),
    notShared: services => matrixGoogleBoundaryText(locale, 'googleBoundary.notShared', { services }),
    allow: text('googleBoundary.allow'),
    disclosureWarning: text('googleBoundary.disclosureWarning'),
    freeWarning: own.freeWarning,
    assistant: {
      ready: text('googleBoundary.assistant.ready'),
      connect: text('googleBoundary.assistant.connect'),
      needsAttestation: plan => matrixGoogleBoundaryText(locale, 'googleBoundary.assistant.needsAttestation', { plan }),
      pausedFree: text('googleBoundary.assistant.pausedFree'),
      ...own.assistant
    },
    sources: {
      email: text('googleBoundary.services.email'),
      calendar: text('googleBoundary.services.calendar'),
      drive: text('googleBoundary.services.drive')
    }
  }
}

const copy = Object.fromEntries(
  (['en', 'vi', 'ja', 'zh', 'zh-hant'] as const).map(locale => [locale, googleCopy(locale)])
) as Record<Locale, GoogleConnectionsCopy>

export function matrixGoogleDisclosureWarning(locale: Locale): string {
  return copy[locale].disclosureWarning
}

export function accountUsesAtumFree(agents: MatrixSnapshot['agents']): boolean {
  return agents?.some(agent => agent.modelDestinations?.choices.some(
    choice => choice.kind === 'cloud' && choice.external?.source === 'openrouter_free'
  )) ?? false
}

export function matrixGoogleFreeWarning(locale: Locale): string {
  return copy[locale].freeWarning
}

export function matrixGoogleAccountMismatch(locale: Locale): string {
  return copy[locale].accountMismatch
}

export function matrixGoogleReconnect(locale: Locale): string {
  return copy[locale].reconnect
}

export function MatrixGoogleFreeWarning({ className }: { className: string }) {
  const { locale } = useI18n()

  return <span className={className}>{copy[locale].freeWarning}</span>
}

type ViewState = 'error' | 'idle' | 'loading' | 'ready' | 'unavailable'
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

type Service = 'gmail' | 'calendar' | 'drive'

const SERVICE_KIND: Record<Service, MatrixGoogleConnectionSource['kind']> = {
  gmail: 'email',
  calendar: 'calendar',
  drive: 'drive'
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
  text: GoogleConnectionsCopy,
  assistant: MatrixGoogleAssistantAccess | undefined,
  plan?: MatrixGoogleConnectionSettingsProps['assistantPlan']
): string | null {
  // On a model the person brought, the plan says what Google needs: nothing on Atum Free, or the
  // one-time confirmation on a linked consumer plan.
  const ownModel = assistant?.reason === 'own_model' && plan
    ? plan === 'atum_free'
      ? text.assistant.pausedFree
      : text.assistant.needsAttestation(MATRIX_CONSUMER_PLAN_NAMES[plan])
    : undefined

  switch (assistant?.state) {
    case 'ready':
      return text.assistant.ready

    case 'connect':
      return text.assistant.connect

    case 'paused':
      return assistant.reason === 'own_model' ? (ownModel ?? text.assistant.pausedOwnModel) : text.assistant.pausedRoute

    case 'unavailable':
      return assistant.reason === 'own_model'
        ? (ownModel ?? text.assistant.ownModel)
        : assistant.reason === 'route'
          ? text.assistant.route
          : null

    default:
      return null
  }
}

/**
 * The direct Google action and the only preparation people need for Google's unverified-app
 * screen. There is no consent card before Google's own consent screen.
 */
export function MatrixGoogleDisclosure({
  busy = false,
  className,
  label,
  onContinue,
  usesAtumFree = false
}: {
  busy?: boolean
  className?: string
  label?: string
  onContinue: () => void
  usesAtumFree?: boolean
}) {
  const { locale } = useI18n()
  const text = copy[locale]

  return (
    <div className={cn('flex flex-col items-start gap-1.5', className)} data-matrix-google-disclosure>
      {usesAtumFree && <MatrixGoogleFreeWarning className="atum-settings-row-help" />}
      <Button aria-busy={busy || undefined} disabled={busy} onClick={onContinue} size="sm">
        {busy ? text.connecting : (label ?? text.connect)}
      </Button>
      <p className="atum-settings-row-help" data-matrix-google-warning>
        {text.disclosureWarning}
      </p>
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

function resultError(result: MatrixGoogleConnectionResult): MatrixGoogleConnectionError | null {
  return result.error ?? null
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
  const text = copy[locale]
  const identityKey = `${identity.userId}\u0000${identity.deviceId}`
  const [status, setStatus] = useState<MatrixGoogleConnectionStatus | null>(null)
  const [state, setState] = useState<ViewState>('idle')
  const [pending, setPending] = useState<PendingAction>(null)
  const [error, setError] = useState<MatrixGoogleConnectionError | null>(null)
  // A read that failed for a moment (the saved connection stays) reads differently from an action
  // that failed (M-T2).
  const [errorFromRead, setErrorFromRead] = useState(false)
  // What Disconnect acts on: the account-wide (hosted) connection, or one legacy per-Mac source group.
  const [disconnectTarget, setDisconnectTarget] = useState<
    { kind: 'account'; email?: string } | { kind: 'group'; groupId: string; email?: string } | null
  >(null)
  // Google disconnected: one quiet confirmation until the next action.
  const [disconnected, setDisconnected] = useState(false)
  const lifetime = useRef(0)
  const request = useRef(0)
  const mounted = useRef(false)
  const connectRequested = useRef(false)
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

  const retainLastGoodStatus = useCallback((nextError: MatrixGoogleConnectionError, fromRead = false) => {
    const retained = lastGoodStatus.current
    setError(nextError)
    setErrorFromRead(fromRead)

    if (retained) {
      setStatus(retained)
      setState(retained.available ? 'ready' : 'unavailable')

      return false
    }

    setStatus(null)
    setState(nextError === 'unavailable' ? 'unavailable' : 'error')

    return false
  }, [])

  const apply = useCallback(
    (result: MatrixGoogleConnectionResult, started: number, currentLifetime: number, fromRead = false) => {
      if (!accepts(started, currentLifetime)) {
        return false
      }

      const nextError = resultError(result)

      if (!result.status) {
        return retainLastGoodStatus(nextError ?? 'network', fromRead)
      }

      lastGoodStatus.current = result.status
      if (result.status.accountState !== 'disconnected') {connectRequested.current = false}
      setStatus(result.status)
      setState(result.status.available ? 'ready' : 'unavailable')
      setError(null)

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
    setState('loading')
    setError(null)

    try {
      const result = await bridge.status()
      if (apply(result, started, currentLifetime, true) && onFocus && connectRequested.current &&
          result.status?.accountState === 'disconnected') {
        const current = () => accepts(started, currentLifetime)
        const confirmed = await recheckHostedGoogleStatus(bridge, current)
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
    connectRequested.current = false
    setStatus(null)
    lastGoodStatus.current = null
    setPending(null)
    setError(null)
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
  useEffect(() => {
    if (!active || !status?.accountState) {
      return
    }

    const focus = () => void refresh(true)
    window.addEventListener('focus', focus)

    return () => window.removeEventListener('focus', focus)
  }, [active, refresh, status?.accountState])

  // One consent for Gmail, Calendar and Drive; the person may untick any of them, and
  // whatever they allow is used as it is: the pane only offers the rest quietly.
  const connect = useCallback(async () => {
    if (!active || !bridge || pending !== null) {
      return
    }

    const action: PendingAction = 'connect:google'
    const started = ++request.current
    const currentLifetime = lifetime.current
    connectRequested.current = true
    setPending(action)
    setError(null)
    setDisconnected(false)

    try {
      apply(await bridge.connect('google'), started, currentLifetime)
    } catch {
      if (accepts(started, currentLifetime)) {
        retainLastGoodStatus('network')
      }
    } finally {
      finishPending(action, currentLifetime)
    }
  }, [accepts, active, apply, bridge, finishPending, pending, retainLastGoodStatus])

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
      setError(null)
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
    setPending(action)
    setError(null)
    setDisconnected(false)

    try {
      if (target.kind === 'account' && !bridge.disconnectAccount) {
        throw new Error(text.disconnectFailed)
      }

      const result = target.kind === 'account'
        ? await bridge.disconnectAccount!()
        : await bridge.disconnect(target.groupId)

      const succeeded = apply(result, started, currentLifetime)
      applied = true

      // The account is disconnected only when the platform says so: a revocation it couldn't confirm
      // leaves the dialog open with the failure line, and Disconnect can be pressed again.
      if (!succeeded || (target.kind === 'account' && result.status?.accountState !== 'disconnected')) {
        throw new Error(text.disconnectFailed)
      }

      completed = succeeded
    } catch {
      if (!applied && accepts(started, currentLifetime)) {
        retainLastGoodStatus('network')
      }

      // ConfirmDialog renders thrown messages. IPC implementation details are
      // neither actionable nor localized, so expose only the panel's copy.
      throw new Error(text.disconnectFailed)
    } finally {
      finishPending(action, currentLifetime)

      if (completed && accepts(started, currentLifetime)) {
        setDisconnectTarget(null)
        setDisconnected(true)
      }
    }
  }, [accepts, active, apply, bridge, disconnectTarget, finishPending, pending, retainLastGoodStatus, text.disconnectFailed])

  const groups = useMemo(() => (status ? groupsFor(status) : []), [status])
  const degraded = Boolean(status?.degraded || status?.sources.some(source => source.state === 'reconnect'))
  const loading = state === 'loading'
  const line = assistantLine(text, assistant, assistantPlan)
  // Connecting is offered only when the assistant could use it (or the snapshot is silent):
  // connecting for an assistant that can't use Google would be a dead end.
  const offerConnect = !assistant || matrixGoogleConnectOffered(assistant) || matrixGoogleToolsUsable(assistant)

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
          (groups.length > 0 || (status?.accountState && (status.accountState !== 'disconnected' || error)) || loading) && (
            <Tip label={loading ? text.refreshing : text.refresh}>
              <button
                aria-label={loading ? text.refreshing : text.refresh}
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
          error && state !== 'error' ? (
            <span role="status">
              {errorFromRead && (error === 'network' || error === 'busy') ? text.temporarilyUnavailable : text.actionFailed}
            </span>
          ) : status?.accountNotice === 'google_account_mismatch' ? (
            <span role="status">{text.accountMismatch}</span>
          ) : disconnected ? (
            <span data-matrix-google-disconnected role="status">
              {text.disconnected}
            </span>
          ) : state === 'ready' ? (
            <span data-matrix-google-privacy>{text.privacyLine}</span>
          ) : undefined
        }
        help={offerConnect && groups.length > 0 && line ? line : text.subtitle}
        tip={text.tip}
        title={text.title}
      >
        {state === 'ready' && status ? (
          status.accountState === 'ready' || status.accountState === 'attention' ? (
            <SettingsRow
              className="atum-settings-row-quiet"
              control={
                // Reconnect is about the account, like Connect: offered whatever the assistant can do now.
                (status.accountState === 'attention' || bridge?.disconnectAccount) && (
                  <span className="flex flex-wrap items-center justify-end gap-1">
                    {status.accountState === 'attention' && (
                      <Button disabled={pending !== null} onClick={() => void connect()} size="sm" variant="secondary">
                        {pending === 'connect:google' ? text.connecting : text.reconnectAction}
                      </Button>
                    )}
                    {bridge?.disconnectAccount && (
                      <Button
                        data-matrix-google-disconnect-account
                        disabled={pending !== null}
                        onClick={() => setDisconnectTarget({ kind: 'account', email: status.accountEmail })}
                        size="sm"
                        variant="text"
                      >
                        {text.accountDisconnect}
                      </Button>
                    )}
                  </span>
                )
              }
              role="status"
              title={
                status.accountState === 'ready'
                  ? status.accountEmail
                    ? text.accountConnectedAs(status.accountEmail)
                    : text.accountConnected
                  : text.reconnect
              }
            />
          ) : error && status.accountState ? (
            <SettingsRow className="atum-settings-row-quiet" role="status" title={text.loadFailed} />
          ) : (status.accountState === 'disconnected' || offerConnect) ? (
            <MatrixGoogleDisclosure
              busy={pending !== null}
              className="px-3.5 py-3"
              label={groups.length ? text.addAccount : text.connect}
              onContinue={() => void connect()}
              usesAtumFree={usesAtumFree}
            />
          ) : (
            // The assistant can't use Google now: say why, offer nothing.
            <SettingsRow className="atum-settings-row-quiet" role="status" title={line ?? text.subtitle} />
          )
        ) : (
          <SettingsRow
            className="atum-settings-row-quiet"
            control={
              state === 'error' &&
              bridge && (
                <Button onClick={() => void refresh()} size="sm" variant="secondary">
                  {text.refresh}
                </Button>
              )
            }
            role="status"
            title={state === 'error' ? text.loadFailed : state === 'unavailable' ? text.unavailable : text.refreshing}
          />
        )}
      </SettingsSection>
      {state === 'ready' &&
        status &&
        groups.map(({ groupId, sources }, index) => {
          const name = accountLabel(sources) ?? text.account(index + 1)
          const reconnect = sources.some(source => source.state === 'reconnect')

          const missing = (Object.keys(SERVICE_KIND) as Service[]).filter(
            service => !sources.some(source => source.kind === SERVICE_KIND[service])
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
                    {text.disconnect}
                  </Button>
                }
                help={reconnect ? <span data-tone="warn">{text.reconnect}</span> : undefined}
                title={<span className="truncate font-medium">{name}</span>}
              />
              {sources.map(source => {
                const kind = text.sources[source.kind]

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
                      {text.allow}
                    </Button>
                  }
                  data-matrix-google-missing
                  title={text.notShared(missing.map(service => text.sources[SERVICE_KIND[service]]).join(', '))}
                />
              )}
            </div>
          )
        })}
      {degraded && state === 'ready' && !groups.length && (
        <p className="atum-settings-section-foot" role="status">
          {text.reconnect}
        </p>
      )}
      <ConfirmDialog
        busyLabel={text.disconnecting}
        cancelLabel={text.disconnectCancel}
        confirmLabel={text.disconnectConfirm}
        description={text.disconnectDescription}
        destructive
        onClose={() => setDisconnectTarget(null)}
        onConfirm={disconnect}
        open={disconnectTarget !== null}
        title={disconnectTarget?.email ? text.disconnectTitleAccount(disconnectTarget.email) : text.disconnectTitle}
      />
    </>
  )
}
