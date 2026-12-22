import { type ReactNode, type RefObject, useCallback, useEffect, useId, useRef, useState } from 'react'

import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { NoticeBand } from '@/components/ui/error-state'
import { appSurfaceIcon } from '@/lib/atum-app-surface-icons'
import { ChevronRight, ExternalLink } from '@/lib/icons'

import { type AppBotStatus, parseAppBotStatus } from '../../../shared/app-bot-status'
import { APP_ABOUT_LINK_FIELDS, type AppAboutLinkField, type AppDescriptor, appLocalizedCopy } from '../../../shared/app-catalog'
import { APP_INTAKE_DIRECT_PROFILE, type AppBotIntakeSetup } from '../../../shared/app-intake'
import { appPublicUrlHost, isAppPublicUrl } from '../../../shared/app-public-url'
import type { MatrixAppMenu, MatrixSnapshot } from '../../../shared/matrix'
import {
  isMatrixAppNotSent,
  isMatrixAppWithdrawResult,
  type MatrixAppConnection,
  type MatrixAppManageTarget
} from '../../../shared/matrix-apps'

import {
  accountSectionShown,
  type AccountStateKey,
  type AccountView,
  accountView,
  disconnectMemoryKey,
  type DisconnectRecord,
  disconnectRecord,
  type LiveRead,
  manageBinding,
  mergeDisconnect,
  type PermissionStateKey,
  type PermissionView,
  permissionView,
  rememberDisconnect,
  rememberedDisconnect,
  unknownDisconnect,
  withdrawnV2Shown,
  withdrawOutcome,
  type WithdrawRecord
} from './account-state'
import type { ManageWords } from './panel-copy'
import {
  appBotIntakeTarget,
  appBotPanelConnects,
  type AppBotSetupReach,
  appBotSetupReach,
  NO_SETUP_REACH,
  parseAppBotIntakeSetup
} from './setup-reach'
import { appBotSetupScope, requestAppBotSetupRefresh } from './setup-refresh'

/** The Atum-owned screens a home row opens inside the panel. */
export type ManageScreen = 'account' | 'permissions' | 'about'

type MenuRoute = MatrixAppMenu['routes'][number]

/**
 * One of the app's own management pages (`atum.app-manage/1`), as a row under Account or Settings.
 * `gated`: the page needs the Atum connection first (the same rule a page row follows), so the
 * row is shown closed with the reason under it. It never takes a ⌘ shortcut.
 */
export interface ManageRouteRow {
  route: MenuRoute
  gated: boolean
  onOpen(): void
}

type AppsBridge = NonNullable<NonNullable<Window['atumMatrix']>['apps']>

interface Confirming {
  kind: 'disconnect' | 'withdraw'
  binding: string
  /** What the dialog showed, sent with the command so main can refuse a stale one (R1 P1-5). */
  expect: MatrixAppManageTarget | null
}

/** Where a Connect run from this panel stands: main's own phases, and how the last one here failed. */
export type AppConnectFlow = 'starting' | 'opening' | 'waiting' | 'confirm' | 'confirming' | 'failed' | 'timedOut'

export interface AppManageState {
  account: AccountView
  /** The Connect flow this screen draws (`connect.here`); null while none is running or failed. */
  flow: AppConnectFlow | null
  /** Start the native Connect flow (the browser sign-in). It links nothing until `confirmConnect`. */
  connect(): void
  /** The person's own confirmation of the account that came back from the browser. */
  confirmConnect(): void
  cancelConnect(): void
  permission: PermissionView
  /** The confirmation open now, and the binding it captured when it opened. */
  confirming: Confirming | null
  askDisconnect(): void
  askWithdraw(): void
  closeConfirm(): void
  confirm(): void
  /** Read both projections again. Read-only: it never re-sends a Disconnect or a Withdraw. */
  checkAgain(): void
  /**
   * The person goes on in the chat's setup card (Connect, Reconnect, Agree again; slice 5): the
   * last action's line is retired, so the state read on return is shown on its own.
   */
  handOff(): void
}

type ConnectionSlot = NonNullable<MatrixSnapshot['apps']>['connections'][string]

/**
 * Live reads and the two Withdrawal actions behind the panel's Account and Settings sections.
 *
 * Both projections are read side-effect free: the bot status (`GET …/bot`) and the connection
 * (`GET …/connection` through `connectionStatus`, which settles nothing and closes no page). They
 * are read again together, as one reconciliation, whenever the panel comes on screen, a screen
 * opens, a relevant catalog or link-flow fact changes, after either action, and on Check again
 * (review R1 P1-1). Until that read completes, a value kept from before is shown as stale.
 */
export function useAppManage({
  app,
  bridge,
  hidden,
  locale = 'en',
  screen = null,
  setupMounted = false,
  snapshot
}: {
  app: AppDescriptor
  bridge: AppsBridge | undefined
  hidden: boolean
  /** The locale the chat's setup card reads its direct-intake setup in. */
  locale?: string
  /** The management screen open now: a dialog never outlives the screen it opened on. */
  screen?: ManageScreen | null
  /** The chat mounts its setup card for this app (`appBotSetupMounted`, §4.4). */
  setupMounted?: boolean
  snapshot: MatrixSnapshot
}): AppManageState {
  const binding = manageBinding({
    petScope: snapshot.petScope,
    userId: snapshot.identity?.userId,
    deviceId: snapshot.identity?.deviceId,
    roomId: snapshot.roomId,
    appId: app.app_id,
    appVersionId: app.app_version_id
  })

  const expect: MatrixAppManageTarget | null =
    snapshot.petScope && snapshot.identity
      ? {
          scope: snapshot.petScope,
          userId: snapshot.identity.userId,
          deviceId: snapshot.identity.deviceId,
          roomId: snapshot.roomId ?? null,
          appVersionId: app.app_version_id
        }
      : null

  const memoryKey = disconnectMemoryKey({
    petScope: snapshot.petScope,
    userId: snapshot.identity?.userId,
    deviceId: snapshot.identity?.deviceId,
    appId: app.app_id
  })

  const bindingRef = useRef(binding)
  bindingRef.current = binding
  const live = useRef(true)

  useEffect(() => {
    live.current = true

    return () => {
      live.current = false
    }
  }, [])

  const readsConnection = accountSectionShown(app) && Boolean(bridge?.connectionStatus)
  const [status, setStatus] = useState<LiveRead<AppBotStatus> | null>(() => (app.bot ? { status: 'loading' } : null))

  const [connection, setConnection] = useState<LiveRead<MatrixAppConnection> | null>(() =>
    readsConnection ? { status: 'loading' } : null
  )

  // A record restored after a remount keeps its clean-up facts but announces no outcome.
  const [disconnect, setDisconnect] = useState<DisconnectRecord | undefined>(() => {
    const remembered = rememberedDisconnect(memoryKey)

    return remembered ? { ...remembered, announce: false, observedAfter: false } : undefined
  })

  // The direct-intake card reads its setup together with the status and offers nothing until both
  // land (R1, P1-2): the panel observes the same scoped read, under the same reconciliation.
  const directIntake = app.intake_profile === APP_INTAKE_DIRECT_PROFILE
  const readsSetup = setupMounted && directIntake && Boolean(app.bot) && Boolean(bridge?.botIntakeSetup)
  const [setup, setSetup] = useState<LiveRead<AppBotIntakeSetup> | null>(() => (readsSetup ? { status: 'loading' } : null))
  const intakeTarget = useRef(appBotIntakeTarget(app, locale, snapshot))
  intakeTarget.current = appBotIntakeTarget(app, locale, snapshot)

  const [withdraw, setWithdraw] = useState<WithdrawRecord | undefined>()
  const [busy, setBusy] = useState<'disconnect' | 'withdraw' | null>(null)
  const busyRef = useRef(false)
  const [confirming, setConfirming] = useState<Confirming | null>(null)
  // The Connect this panel started, by the binding it was started under: only its own failure is said.
  const [connecting, setConnecting] = useState<{ binding: string; id: string; state: 'starting' | 'begun' | 'failed' } | null>(null)
  const stepInFlight = useRef<{ binding: string; action: string } | null>(null)
  // Every reconciliation and action takes a ticket; only the latest one may land. An action takes
  // one too, so a read that began before a mutation can never answer after it (R3-B3).
  const ticket = useRef(0)
  // Actions take their own ticket for the busy state, so a read started meanwhile never strands it.
  const action = useRef(0)

  const current = useCallback((captured: string, mine: number) => live.current && bindingRef.current === captured && ticket.current === mine, [])

  // Only the bot's presence decides which reads run (review R2, P1-1): main rebuilds the bot
  // object on every workspace snapshot, so depending on its identity re-read on each timeline update.
  const hasBot = Boolean(app.bot)

  /** One reconciliation: both reads together, under one ticket, compared only with each other. */
  const reconcile = useCallback(
    async (captured: string) => {
      const mine = ++ticket.current
      const reads: Array<Promise<void>> = []

      if (hasBot) {
        setStatus(previous => ({ status: 'loading', ...cachedOf(previous) }))

        reads.push(
          (async () => {
            let parsed: AppBotStatus | null = null

            try {
              parsed = bridge?.botStatus ? parseAppBotStatus(await bridge.botStatus(app.app_id)) : null
            } catch {
              parsed = null
            }

            if (!current(captured, mine)) {
              return
            }

            if (!parsed) {
              setStatus(previous => ({ status: 'failed', ...cachedOf(previous) }))

              return
            }

            setStatus({ status: 'ok', value: parsed, round: mine })
            setWithdraw(previous => (previous ? { ...previous, observedAfter: true } : previous))

            // Without a connection read the status is the observed link.
            if (!readsConnection) {
              setDisconnect(previous => (previous ? { ...previous, observedAfter: true } : previous))
            }
          })()
        )
      }

      if (readsConnection && bridge?.connectionStatus) {
        const read = bridge.connectionStatus
        setConnection(previous => ({ status: 'loading', ...cachedOf(previous) }))

        reads.push(
          (async () => {
            let value: MatrixAppConnection | null = null

            try {
              value = await read(app.app_id)
            } catch {
              value = null
            }

            if (!current(captured, mine)) {
              return
            }

            if (!value) {
              setConnection(previous => ({ status: 'failed', ...cachedOf(previous) }))

              return
            }

            setConnection({ status: 'ok', value, round: mine })
            setDisconnect(previous => (previous ? { ...previous, observedAfter: true } : previous))
          })()
        )
      } else if (!hasBot && current(captured, mine)) {
        // Neither read exists: the catalog the workspace keeps current is the observed link.
        setDisconnect(previous => (previous ? { ...previous, observedAfter: true } : previous))
      }

      if (readsSetup && bridge?.botIntakeSetup) {
        const read = bridge.botIntakeSetup
        const target = intakeTarget.current
        setSetup(previous => ({ status: 'loading', ...cachedOf(previous) }))

        reads.push(
          (async () => {
            let value: AppBotIntakeSetup | null = null

            try {
              value = parseAppBotIntakeSetup(await read(app.app_id, target))
            } catch {
              value = null
            }

            if (!current(captured, mine)) {
              return
            }

            if (!value) {
              setSetup(previous => ({ status: 'failed', ...cachedOf(previous) }))

              return
            }

            setSetup({ status: 'ok', value, round: mine })
          })()
        )
      }

      await Promise.all(reads)
    },
    [app.app_id, hasBot, bridge, current, readsConnection, readsSetup]
  )

  // What changes the answer: the binding, the catalog's facts for this app, and the link flow
  // (a Connect finishing here or in the setup card). Reopening the panel or a screen reads again.
  const slot: ConnectionSlot | undefined = snapshot.apps?.connections[app.app]

  const facts = [
    binding,
    app.availability,
    app.link.mode,
    app.link.state,
    app.bot?.consent ?? '',
    String(app.bot?.disclosure_version ?? ''),
    slot?.phase ?? '',
    slot?.connection?.state ?? '',
    slot?.connection?.readiness ?? '',
    String(slot?.connection?.available ?? ''),
    slot?.connection?.cleanup ?? ''
  ].join('\u0000')

  useEffect(() => {
    // While an action runs, its own reconciliation follows it; nothing reads in between.
    if (hidden || busyRef.current) {
      return
    }

    void reconcile(bindingRef.current)
  }, [facts, hidden, reconcile, screen])

  // A confirmation belongs to the screen it opened on: leaving or switching the screen drops it.
  useEffect(() => {
    setConfirming(null)
  }, [screen])

  const begin = useCallback((kind: 'disconnect' | 'withdraw') => {
    const mine = ++action.current
    ++ticket.current
    busyRef.current = true
    setBusy(kind)

    return mine
  }, [])

  const end = useCallback((mine: number) => {
    if (action.current === mine) {
      busyRef.current = false
      setBusy(null)
    }
  }, [])

  const runDisconnect = useCallback(
    async (open: Confirming) => {
      if (!bridge?.connection || !open.expect || bindingRef.current !== open.binding) {
        return
      }

      const mine = begin('disconnect')
      // A read before the mutation is no longer a state to fall back on after it.
      setStatus(previous => (previous ? { status: 'loading' } : previous))
      setConnection(previous => (previous ? { status: 'loading' } : previous))
      let result: Awaited<ReturnType<AppsBridge['connection']>> | undefined

      try {
        result = await bridge.connection(app.app_id, 'disconnect', { expect: open.expect })
      } catch {
        result = undefined
      }

      // The account, room, app or version changed while this ran: drop the answer, report nothing.
      if (!live.current || bindingRef.current !== open.binding) {
        end(mine)

        return
      }

      // Main refused before sending: nothing changed, so there is no outcome to report.
      if (!isMatrixAppNotSent(result)) {
        const record = result ? disconnectRecord(result) : unknownDisconnect()
        const observed = result ? result.connection : null

        if (observed) {
          // The disconnect's own read after it stands until this reconciliation's read lands.
          setConnection(previous => (previous ? { status: 'ok', value: observed } : previous))
        }

        setDisconnect(previous => {
          const next = mergeDisconnect(previous, record)
          rememberDisconnect(memoryKey, next)

          return next
        })
      }

      end(mine)
      await reconcile(open.binding)
    },
    [app.app_id, begin, bridge, end, memoryKey, reconcile]
  )

  const runWithdraw = useCallback(
    async (open: Confirming) => {
      if (!bridge?.botRevoke || !open.expect || bindingRef.current !== open.binding) {
        return
      }

      const mine = begin('withdraw')
      setStatus(previous => (previous ? { status: 'loading' } : previous))
      let raw: unknown

      try {
        raw = await bridge.botRevoke(app.app_id, open.expect)
      } catch {
        raw = undefined
      }

      if (!live.current || bindingRef.current !== open.binding) {
        end(mine)

        return
      }

      if (!isMatrixAppNotSent(raw)) {
        // The consent and this Mac's clean-up arrive as separate facts (review R2).
        const bound = isMatrixAppWithdrawResult(raw) ? raw : null
        const answer = parseAppBotStatus(bound ? bound.status : raw)
        // Main already read the catalog again after the revoke; its status answer is a fresh read.
        setWithdraw({
          outcome: withdrawOutcome(answer),
          observedAfter: answer !== null,
          ...(bound ? { localCleanup: bound.localCleanup } : {})
        })

        if (answer) {
          setStatus({ status: 'ok', value: answer })
        }
      }

      end(mine)
      await reconcile(open.binding)
    },
    [app.app_id, begin, bridge, end, reconcile]
  )

  // What the chat's setup card can do (§4.4): known unreachable when the card is not mounted or the
  // status cannot be read; unknown (nothing drawn yet) while the status read is under way.
  // A direct-intake card also waits on its setup read: unknown while it is under way, known
  // unreachable when it fails or cannot be made, and Connect only where the card draws it (P1-2).
  const setupReach = (value: AppBotStatus): AppBotSetupReach | null => {
    if (!directIntake) {
      return appBotSetupReach({ app, status: value, mounted: true })
    }

    if (setup?.status === 'ok') {
      return appBotSetupReach({ app, status: value, mounted: true, directSetup: setup.value })
    }

    return setup?.status === 'loading' ? null : NO_SETUP_REACH
  }

  const reach: AppBotSetupReach | null = !setupMounted || !bridge
    ? NO_SETUP_REACH
    : status?.status === 'ok'
      ? setupReach(status.value)
      : status?.status === 'failed' || !status
        ? NO_SETUP_REACH
        : null

  // The native flow's own prerequisites: the command, and the read that says how it ended.
  const connectsHere =
    appBotPanelConnects(app, setupMounted) && Boolean(bridge?.connection) && readsConnection && expect !== null

  const account = accountView({
    app,
    status,
    connection,
    record: disconnect,
    busy: busy === 'disconnect',
    reach,
    connectsHere
  })

  const mine = connecting?.binding === binding ? connecting.state : null
  const linkedNow = connection?.status === 'ok' ? connection.value.state === 'linked' : slot?.connection?.state === 'linked'

  const flow = ((): AppConnectFlow | null => {
    // A Disconnect running here uses the same slot; a link that is made has no flow left to draw.
    if (!connectsHere || busy === 'disconnect' || linkedNow || !mine) {
      return null
    }

    // A shared app slot can also belong to the Apps screen, a different room or a newer attempt.
    if (!slot || slot.panelFlowId !== connecting?.id) {
      return mine === 'starting' ? 'starting' : mine === 'failed' ? 'failed' : null
    }

    switch (slot?.phase) {
      case 'opening':

      case 'waiting':

      case 'confirm':

      case 'confirming':
        return slot.phase

      case 'failed':
        return mine === 'starting' ? 'starting' : mine ? (slot.error === 'timed_out' ? 'timedOut' : 'failed') : null
      default:
        return mine === 'starting' ? 'starting' : mine === 'failed' ? 'failed' : null
    }
  })()

  // Connected: whatever the slot says later is not this Connect's to explain.
  useEffect(() => {
    if (linkedNow || connecting?.binding !== binding) {
      setConnecting(null)
    }
  }, [binding, connecting?.binding, linkedNow])

  /** One step of the native flow, for the exact account, room, app and version on screen. */
  const step = async (action: 'begin' | 'confirm' | 'cancel') => {
    const captured = binding

    if (!connectsHere || !expect || !bridge?.connection || busyRef.current || bindingRef.current !== captured || hidden) {
      return
    }

    const pending = stepInFlight.current
    if (pending?.binding === captured && (pending.action !== 'begin' || action === 'begin')) {
      return
    }

    const id = action === 'begin' ? crypto.randomUUID() : connecting?.id
    if (!id || (action !== 'begin' && slot?.panelFlowId !== id)) {
      return
    }

    const stepTicket = { binding: captured, action }
    stepInFlight.current = stepTicket
    if (action === 'begin') {
      setConnecting({ binding: captured, id, state: 'starting' })
    }

    let failed = false

    try {
      // Never `autoConfirm`: that is the setup card's, which asks for the chat permission first. Here
      // the person confirms the account that came back, and nothing is recorded as a permission.
      failed = isMatrixAppNotSent(await bridge.connection(app.app_id, action, { expect, panelFlowId: id }))
    } catch {
      failed = true
    }

    if (stepInFlight.current !== stepTicket) {
      return
    }

    stepInFlight.current = null
    if (!live.current || bindingRef.current !== captured) {
      return
    }

    if (action === 'cancel' && !failed) {
      setConnecting(null)
    } else {
      setConnecting({ binding: captured, id, state: failed ? 'failed' : 'begun' })
    }

    if (action === 'confirm' || failed) {
      // The link and the bot status are read together again, whatever the confirm answered.
      await reconcile(captured)
    }
  }

  /** The last action's line belongs to its moment: a new Connect retires it. */
  const retireOutcomes = () => {
    setDisconnect(previous => {
      if (!previous) {
        return previous
      }

      const next = { ...previous, announce: false }
      rememberDisconnect(memoryKey, next)

      return next
    })
    setWithdraw(previous => (previous ? { ...previous, announce: false } : previous))
  }

  const permission = permissionView({ app, status, record: withdraw, busy: busy === 'withdraw', reach })

  const closeConfirm = useCallback(() => setConfirming(null), [])

  return {
    account,
    flow,
    connect: () => {
      // Only from the state on screen that offers it, and never twice.
      if (account.kind !== 'state' || !account.connect?.here || (flow && flow !== 'failed' && flow !== 'timedOut')) {
        return
      }

      retireOutcomes()
      void step('begin')
    },
    confirmConnect: () => {
      if (flow === 'confirm') {
        void step('confirm')
      }
    },
    cancelConnect: () => {
      if (flow === 'opening' || flow === 'waiting' || flow === 'confirm') {
        void step('cancel')
      }
    },
    permission,
    confirming,
    askDisconnect: () => setConfirming({ kind: 'disconnect', binding: bindingRef.current, expect }),
    askWithdraw: () => setConfirming({ kind: 'withdraw', binding: bindingRef.current, expect }),
    closeConfirm,
    confirm: () => {
      const open = confirming
      setConfirming(null)

      if (!open) {
        return
      }

      // The binding the dialog captured must still hold at confirm; otherwise nothing is sent and
      // the screen reads again from the start. Main checks the same binding again (R1 P1-5).
      if (open.binding !== bindingRef.current || !open.expect) {
        void reconcile(bindingRef.current)

        return
      }

      void (open.kind === 'disconnect' ? runDisconnect(open) : runWithdraw(open))
    },
    checkAgain: () => void reconcile(bindingRef.current),
    handOff: () => {
      // The chat's card for this exact owner, room and app version reads again from the start (P1-1).
      requestAppBotSetupRefresh(appBotSetupScope(app, snapshot))
      retireOutcomes()
    }
  }
}

function cachedOf<T>(read: LiveRead<T> | null): { cached?: T } {
  if (!read) {
    return {}
  }

  const value = read.status === 'ok' ? read.value : read.cached

  return value === undefined ? {} : { cached: value }
}

const accountStateWord = (words: ManageWords, state: AccountStateKey) => words.account.state[state]

const permissionStateWord = (words: ManageWords, state: PermissionStateKey) => words.settings.consent.state[state]

/** The value a home row shows beside its label, or null while it is still being read. */
function accountValue(words: ManageWords, view: AccountView): string | null {
  switch (view.kind) {
    case 'loading':

    case 'hidden':
      return null

    case 'cantCheck':
      return words.account.state.cantCheck

    case 'unknown':
      return words.unconfirmedValue

    case 'state':
      return accountStateWord(words, view.state)
  }
}

function permissionValue(words: ManageWords, view: PermissionView): string | null {
  switch (view.kind) {
    case 'loading':

    case 'hidden':
      return null

    case 'cantCheck':
      return words.settings.consent.state.cantCheck

    case 'unknown':
      return words.unconfirmedValue

    case 'state':
      return permissionStateWord(words, view.state)
  }
}

const UserGlyph = appSurfaceIcon('user-circle')
const PermissionGlyph = appSurfaceIcon('shield-check')

function ManageRow({
  glyph: Glyph,
  label,
  loadingLabel,
  onOpen,
  row,
  value,
  words
}: {
  glyph: ReturnType<typeof appSurfaceIcon>
  label: string
  loadingLabel: string
  onOpen(): void
  row: ManageScreen
  value: string | null
  words: ManageWords
}) {
  return (
    <li>
      <button
        aria-busy={value === null || undefined}
        aria-label={words.rowValue(label, value ?? loadingLabel)}
        className="app-panel-page app-panel-manage-row"
        data-app-panel-manage-row={row}
        onClick={onOpen}
        type="button"
      >
        <Glyph aria-hidden className="ak-icon app-panel-page-glyph" />
        <span className="app-panel-manage-text">
          <span className="app-panel-manage-label">{label}</span>
          {value === null ? (
            <span aria-hidden className="ak-skeleton app-panel-manage-skeleton" />
          ) : (
            <span className="app-panel-manage-value">{value}</span>
          )}
        </span>
        <ChevronRight aria-hidden className="ak-icon app-panel-manage-chevron" />
      </button>
    </li>
  )
}

const AboutGlyph = appSurfaceIcon('info')

/** A row that opens something (a screen or a page) with no state of its own: glyph, label, chevron. */
function OpenRow({
  data,
  describedBy,
  disabled,
  glyph: Glyph,
  label,
  onOpen
}: {
  data: Record<string, string>
  describedBy?: string
  disabled?: boolean
  glyph: ReturnType<typeof appSurfaceIcon>
  label: string
  onOpen(): void
}) {
  return (
    <button
      aria-describedby={describedBy}
      className="app-panel-page app-panel-manage-row"
      disabled={disabled}
      onClick={onOpen}
      type="button"
      {...data}
    >
      <Glyph aria-hidden className="ak-icon app-panel-page-glyph" />
      {/* These labels carry the app's name: they wrap rather than hide it at 280 px. */}
      <span className="app-panel-page-label app-panel-page-label--wrap">{label}</span>
      <ChevronRight aria-hidden className="ak-icon app-panel-manage-chevron" />
    </button>
  )
}

/** The app's own account or settings page: opened in the panel, signed only, never a Page. */
function RouteRow({ label, role, row, words, appName }: { label: string; role: 'account' | 'settings'; row: ManageRouteRow; words: ManageWords; appName: string }) {
  const gateId = `app-panel-manage-gate-${role}`

  return (
    <li>
      <OpenRow
        data={{ 'data-app-panel-manage-route': role }}
        describedBy={row.gated ? gateId : undefined}
        disabled={row.gated}
        glyph={appSurfaceIcon(row.route.icon)}
        label={label}
        onOpen={row.onOpen}
      />
      {row.gated && (
        <p className="app-panel-manage-gate" data-app-panel-manage-gate={role} id={gateId}>
          {words.routeNeedsConnection(appName)}
        </p>
      )}
    </li>
  )
}

/**
 * Home: Atum's standard sections below the pages, in one order on every app (plan §6): Account,
 * Settings, Conversation, About. A section with nothing to show is absent, never drawn empty.
 */
export function AppManageHome({
  about = false,
  appName = '',
  conversation,
  manage,
  onOpen,
  roles,
  words
}: {
  /** The catalog declares a description or an About field. */
  about?: boolean
  appName?: string
  /** The Conversation section, drawn between Settings and About (desktop, slice 4). */
  conversation?: ReactNode
  manage: AppManageState
  onOpen(screen: ManageScreen): void
  /** The roles the manifest carried (slice 3); absent from an older Shell. */
  roles?: { account?: ManageRouteRow; settings?: ManageRouteRow }
  words: ManageWords
}) {
  const { account, permission } = manage

  return (
    <>
      {(account.kind !== 'hidden' || roles?.account) && (
        <section aria-labelledby="app-panel-section-account" className="app-panel-manage" data-app-panel-account>
          <h3 className="app-panel-section-title" id="app-panel-section-account">
            {words.sectionAccount}
          </h3>
          <ul className="app-panel-list" role="list">
            {account.kind !== 'hidden' && (
              <ManageRow
                glyph={UserGlyph}
                label={words.account.row}
                loadingLabel={words.account.state.loading}
                onOpen={() => onOpen('account')}
                row="account"
                value={accountValue(words, account)}
                words={words}
              />
            )}
            {roles?.account && (
              <RouteRow appName={appName} label={words.account.manageInApp(appName)} role="account" row={roles.account} words={words} />
            )}
          </ul>
        </section>
      )}
      {(permission.kind !== 'hidden' || roles?.settings) && (
        <section aria-labelledby="app-panel-section-settings" className="app-panel-manage" data-app-panel-settings>
          <h3 className="app-panel-section-title" id="app-panel-section-settings">
            {words.sectionSettings}
          </h3>
          <ul className="app-panel-list" role="list">
            {permission.kind !== 'hidden' && (
              <ManageRow
                glyph={PermissionGlyph}
                label={words.settings.permissions}
                loadingLabel={words.account.state.loading}
                onOpen={() => onOpen('permissions')}
                row="permissions"
                value={permissionValue(words, permission)}
                words={words}
              />
            )}
            {roles?.settings && (
              <RouteRow appName={appName} label={words.settings.appSettings} role="settings" row={roles.settings} words={words} />
            )}
          </ul>
        </section>
      )}
      {conversation}
      {about && (
        <section aria-labelledby="app-panel-section-about" className="app-panel-manage" data-app-panel-about>
          <h3 className="app-panel-section-title" id="app-panel-section-about">
            {words.sectionAbout}
          </h3>
          <ul className="app-panel-list" role="list">
            <li>
              <OpenRow
                data={{ 'data-app-panel-manage-row': 'about' }}
                glyph={AboutGlyph}
                label={words.about.row(appName)}
                onOpen={() => onOpen('about')}
              />
            </li>
          </ul>
        </section>
      )}
    </>
  )
}

const ABOUT_LINK_LABEL: Record<AppAboutLinkField, keyof Pick<ManageWords['about'], 'website' | 'privacy' | 'terms' | 'support'>> = {
  website_url: 'website',
  privacy_url: 'privacy',
  terms_url: 'terms',
  support_url: 'support'
}

/**
 * The About screen: the description, the developer, then each declared link with its host. Only
 * declared rows are drawn. A link opens in the system browser, and only a URL inside the public
 * URL rule (https, canonical, no credentials, query or fragment) is ever offered or opened.
 */
export function AppAboutScreen({
  app,
  locale,
  openLink,
  words
}: {
  app: AppDescriptor
  locale: string
  /** The system browser (main re-checks the URL); absent where no opener exists. */
  openLink?: (url: string) => unknown
  words: ManageWords
}) {
  const description = appLocalizedCopy(app.description, locale)

  const links = APP_ABOUT_LINK_FIELDS.flatMap(field => {
    const url = app[field]
    const host = appPublicUrlHost(url)

    return url && host ? [{ field, url, host, label: words.about[ABOUT_LINK_LABEL[field]] }] : []
  })

  const open = (url: string) => {
    if (isAppPublicUrl(url)) {
      void Promise.resolve(openLink?.(url)).catch(() => undefined)
    }
  }

  return (
    <div className="app-panel-manage-screen" data-app-panel-manage-screen="about">
      {description && (
        <div className="app-panel-card">
          <p className="app-panel-about-description" data-app-panel-about-description>
            {description}
          </p>
        </div>
      )}
      {(app.developer_name || links.length > 0) && (
        <ul className="app-panel-list app-panel-about-list" role="list">
          {app.developer_name && (
            <li>
              <div className="app-panel-page app-panel-about-row" data-app-panel-about-row="developer">
                <span className="app-panel-manage-text">
                  <span className="app-panel-manage-label">{words.about.developer}</span>
                  <span className="app-panel-manage-value">{app.developer_name}</span>
                </span>
              </div>
            </li>
          )}
          {links.map(link => (
            <li key={link.field}>
              <button
                aria-description={words.about.opensInBrowser}
                aria-label={words.rowValue(link.label, link.host)}
                className="app-panel-page app-panel-about-row"
                data-app-panel-about-link={link.field}
                disabled={!openLink}
                onClick={() => open(link.url)}
                title={words.about.opensInBrowser}
                type="button"
              >
                <span className="app-panel-manage-text">
                  <span className="app-panel-manage-label">{link.label}</span>
                  <span className="app-panel-manage-value app-panel-about-host">{link.host}</span>
                </span>
                <ExternalLink aria-hidden className="ak-icon app-panel-manage-chevron" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/** The state line at the top of a screen: the thing's name, and its state (or a skeleton). */
function StateRow({ glyph: Glyph, label, value }: { glyph: ReturnType<typeof appSurfaceIcon>; label: string; value: string | null }) {
  return (
    <div className="app-panel-manage-state" data-app-panel-manage-state>
      <Glyph aria-hidden className="ak-icon app-panel-page-glyph" />
      <span className="app-panel-manage-text">
        <span className="app-panel-manage-label">{label}</span>
        {value === null ? (
          <span aria-hidden className="ak-skeleton app-panel-manage-skeleton" />
        ) : (
          <span className="app-panel-manage-value" data-app-panel-manage-value>
            {value}
          </span>
        )}
      </span>
    </div>
  )
}

function Line({ children, data }: { children: ReactNode; data?: string }) {
  return (
    <p className="app-panel-manage-line" data-app-panel-manage-line={data}>
      {children}
    </p>
  )
}

function CheckAgain({ label, onClick }: { label: string; onClick(): void }) {
  return (
    <button className="ak-btn ak-btn--sm ak-btn--plain app-panel-manage-action" data-app-panel-check-again onClick={onClick} type="button">
      {label}
    </button>
  )
}

/**
 * Connect, Reconnect or Agree again (slice 5, §4.4): one button that goes on in the chat's own
 * setup card, or, where that card cannot do it, the line saying so. Never a disabled button.
 */
function HandOff({
  action,
  data,
  note,
  onHandOff,
  unavailable,
  unavailableData
}: {
  action: string
  data: string
  /** Where the person goes on, read with the button. */
  note?: string
  onHandOff?(): void
  unavailable: string
  unavailableData: string
}) {
  const noteId = useId()

  if (!onHandOff) {
    return <Line data={unavailableData}>{unavailable}</Line>
  }

  return (
    <div className="app-panel-manage-actions app-panel-manage-actions--handoff">
      <button
        aria-describedby={note ? noteId : undefined}
        className="ak-btn ak-btn--primary app-panel-manage-action"
        data-app-panel-handoff={data}
        onClick={onHandOff}
        type="button"
      >
        {action}
      </button>
      {note && (
        <p className="app-panel-manage-line" data-app-panel-manage-line="connect-in-chat" id={noteId}>
          {note}
        </p>
      )}
    </div>
  )
}

/**
 * Connect run from this screen (a Bot API app): the button, then each step of the native flow as main
 * reports it. The browser sign-in links nothing by itself: the person confirms the account here.
 */
function ConnectHere({
  appName,
  connect,
  manage,
  words
}: {
  appName: string
  /** The action the confirmed, fresh state offers; null while the state is being read again. */
  connect: 'connect' | 'reconnect' | null
  manage: AppManageState
  words: ManageWords
}) {
  const text = words.account
  const { flow } = manage
  const failed = flow === 'failed' || flow === 'timedOut'
  const running = flow !== null && !failed

  const line =
    flow === 'opening' || flow === 'waiting'
      ? text.connecting.waiting(appName)
      : flow === 'confirm'
        ? text.connecting.confirm
        : flow === 'starting' || flow === 'confirming'
          ? text.connecting.confirming
          : flow === 'failed'
            ? text.connecting.failed
            : flow === 'timedOut'
              ? text.connecting.timedOut
              : null

  if (!line && !connect) {
    return null
  }

  return (
    <div className="app-panel-manage-actions app-panel-manage-actions--handoff" data-app-panel-connect={flow ?? 'idle'}>
      <p className="app-panel-manage-line" data-app-panel-manage-line="connect-flow" hidden={!line} role="status">
        {line}
      </p>
      {connect && !running && (
        <button className="ak-btn ak-btn--primary app-panel-manage-action" data-app-panel-connect-action={connect} onClick={manage.connect} type="button">
          {connect === 'reconnect' ? text.reconnect : text.connect}
        </button>
      )}
      {(flow === 'opening' || flow === 'waiting' || flow === 'confirm') && (
        <div className="app-panel-manage-actions">
          {flow === 'confirm' && (
            <button className="ak-btn ak-btn--primary app-panel-manage-action" data-app-panel-connect-confirm onClick={manage.confirmConnect} type="button">
              {text.connecting.confirmAction}
            </button>
          )}
          {/* Not while it is confirming: the confirm is on its way and cannot be called back. */}
          <button className="ak-btn ak-btn--plain app-panel-manage-action" data-app-panel-connect-cancel onClick={manage.cancelConnect} type="button">
            {text.connecting.cancel}
          </button>
        </div>
      )}
    </div>
  )
}

/** The Atum connection screen: its state, what it is, what it is not, and Disconnect while linked. */
export function AppAccountScreen({
  app,
  appName,
  manage,
  onHandOff,
  words
}: {
  app: AppDescriptor
  appName: string
  manage: AppManageState
  /** The existing hand-off to the chat, where its setup card runs Connect (slice 5, §4.4). */
  onHandOff?(): void
  words: ManageWords
}) {
  const view = manage.account
  const text = words.account
  const guestEnabled = app.bot?.guest_enabled === true
  const botApi = app.bot?.transport_mode === 'bot_api'

  return (
    <div className="app-panel-manage-screen" data-app-panel-manage-screen="account">
      <div className="app-panel-card">
        <StateRow
          glyph={UserGlyph}
          label={text.row}
          value={view.kind === 'loading' || view.kind === 'hidden' ? null : (accountValue(words, view) ?? null)}
        />
        <div className="app-panel-manage-detail">
          {view.kind === 'loading' && (
            <span className="sr-only" role="status">
              {text.state.loading}
            </span>
          )}
          {view.kind === 'cantCheck' && (
            <NoticeBand role="status" tone="notice">
              {text.state.cantCheck}
              <CheckAgain label={text.retry} onClick={manage.checkAgain} />
            </NoticeBand>
          )}
          {view.kind === 'unknown' && (
            <NoticeBand data-app-panel-outcome="unknown" role="status" tone="notice">
              {text.disconnect.unknown}
              <CheckAgain label={text.checkAgain} onClick={manage.checkAgain} />
            </NoticeBand>
          )}
          {view.kind === 'state' && view.outcome === 'done' && (
            <p className="app-panel-manage-outcome" data-app-panel-outcome="done" role="status">
              {text.disconnect.done(appName)}
            </p>
          )}
          {view.kind === 'state' && view.outcome === 'notDone' && (
            <NoticeBand data-app-panel-outcome="notDone" role="status" tone="notice">
              {text.disconnect.notDone(appName)}
            </NoticeBand>
          )}
          {/* A running Connect reads the state again at each step: its own line says what is happening. */}
          {view.kind === 'state' && view.stale && !manage.flow && (
            <NoticeBand data-app-panel-stale role="status" tone="notice">
              {text.staleNotice}
              <CheckAgain label={text.retry} onClick={manage.checkAgain} />
            </NoticeBand>
          )}
          {view.kind === 'state' && view.state === 'notConnectedBotApi' && (
            <Line data="bot-api-sign-in">{text.state.notConnectedBotApiNote(appName)}</Line>
          )}
          {view.kind === 'state' && view.receipt === 'pending' && <Line data="receipt-pending">{text.state.cleanupPending(appName)}</Line>}
          {view.kind === 'state' && view.receipt === 'unconfirmed' && (
            <Line data="receipt-unconfirmed">{text.state.cleanupUnconfirmed(appName)}</Line>
          )}
          {(view.kind === 'state' || view.kind === 'unknown') && view.cleanup === 'confirmed' && (
            <Line data="cleanup-confirmed">{text.disconnect.cleanupConfirmed(appName)}</Line>
          )}
          {(view.kind === 'state' || view.kind === 'unknown') && view.cleanup === 'pending' && (
            <Line data="cleanup-pending">{text.disconnect.cleanupPending(appName)}</Line>
          )}
          <Line>{text.explainAtumConnection(appName)}</Line>
          <Line>{text.explainAppOwnSignIn(appName)}</Line>
          {(manage.flow || (view.kind === 'state' && view.connect?.here)) && (
            <ConnectHere
              appName={appName}
              connect={view.kind === 'state' && view.connect?.here ? view.connect.action : null}
              manage={manage}
              words={words}
            />
          )}
          {view.kind === 'state' && view.connect && !view.connect.here && !manage.flow && (
            <HandOff
              action={view.connect.action === 'reconnect' ? text.reconnect : text.connect}
              data={view.connect.action}
              note={text.connectInChat(appName)}
              onHandOff={view.connect.reachable ? onHandOff : undefined}
              unavailable={text.connectUnavailable(appName)}
              unavailableData="connect-unavailable"
            />
          )}
          {view.kind === 'state' && (view.disconnectOffered || view.recheck) && (
            <div className="app-panel-manage-actions">
              {view.disconnectOffered && (
                <button
                  className="ak-btn ak-btn--danger app-panel-manage-action"
                  data-app-panel-disconnect
                  onClick={manage.askDisconnect}
                  type="button"
                >
                  {text.disconnect.action}
                </button>
              )}
              {/* Read-only: unconfirmed clean-up is checked again, never re-sent (review R1 P1-2). */}
              {view.recheck && <CheckAgain label={text.checkAgain} onClick={manage.checkAgain} />}
            </div>
          )}
        </div>
      </div>
      <ConfirmDialog
        confirmLabel={text.disconnect.confirmAction}
        description={
          <>
            <span className="block">{text.disconnect.confirmBody(appName)}</span>
            <span className="mt-2 block">{text.disconnect.keepsAppAccount(appName)}</span>
            {guestEnabled && <span className="mt-2 block">{text.disconnect.guestAlsoWithdraws(appName)}</span>}
            {botApi && <span className="mt-2 block">{text.disconnect.botApiStillKnown(appName)}</span>}
          </>
        }
        destructive
        dismissOnConfirm
        onClose={manage.closeConfirm}
        onConfirm={manage.confirm}
        open={manage.confirming?.kind === 'disconnect'}
        title={text.disconnect.confirmTitle(appName)}
      />
    </div>
  )
}

/** The Permissions screen: the chat permission, its effect for the app's transport, and Withdraw. */
export function AppPermissionsScreen({
  appName,
  launchV2,
  manage,
  onHandOff,
  words
}: {
  appName: string
  /** The validated manifest declares a signed v2 launch; unknown (no manifest read) is not v2. */
  launchV2?: boolean
  manage: AppManageState
  /** The existing hand-off to the chat, where its setup card asks for agreement (slice 5, §4.4). */
  onHandOff?(): void
  words: ManageWords
}) {
  const view = manage.permission
  const consent = words.settings.consent
  const account = words.account

  return (
    <div className="app-panel-manage-screen" data-app-panel-manage-screen="permissions">
      <div className="app-panel-card">
        <StateRow
          glyph={PermissionGlyph}
          label={consent.label}
          value={view.kind === 'loading' || view.kind === 'hidden' ? null : (permissionValue(words, view) ?? null)}
        />
        <div className="app-panel-manage-detail">
          {view.kind === 'loading' && (
            <span className="sr-only" role="status">
              {account.state.loading}
            </span>
          )}
          {view.kind === 'cantCheck' && (
            <NoticeBand role="status" tone="notice">
              {consent.state.cantCheck}
              <CheckAgain label={account.retry} onClick={manage.checkAgain} />
            </NoticeBand>
          )}
          {(view.kind === 'cantCheck' || view.kind === 'unknown') && view.cleanup === 'pending' && (
            <Line data="cleanup-pending">{consent.withdraw.cleanupPending(appName)}</Line>
          )}
          {view.kind === 'unknown' && (
            <NoticeBand data-app-panel-outcome="unknown" role="status" tone="notice">
              {consent.withdraw.unknown}
              <CheckAgain label={account.checkAgain} onClick={manage.checkAgain} />
            </NoticeBand>
          )}
          {view.kind === 'state' && (
            <>
              {view.outcome === 'done' && (
                <p className="app-panel-manage-outcome" data-app-panel-outcome="done" role="status">
                  {consent.withdraw.done(appName)}
                </p>
              )}
              {view.outcome === 'done' && withdrawnV2Shown({ transport: view.transport, launchV2 }) && (
                <Line data="withdrawn-v2">{consent.withdraw.doneV2(appName)}</Line>
              )}
              {view.outcome === 'notDone' && (
                <NoticeBand data-app-panel-outcome="notDone" role="status" tone="notice">
                  {consent.withdraw.notDone}
                </NoticeBand>
              )}
              {view.cleanup === 'pending' && <Line data="cleanup-pending">{consent.withdraw.cleanupPending(appName)}</Line>}
              {view.stale && (
                <NoticeBand data-app-panel-stale role="status" tone="notice">
                  {account.staleNotice}
                  <CheckAgain label={account.retry} onClick={manage.checkAgain} />
                </NoticeBand>
              )}
              {view.state === 'allowed' && (
                <>
                  {view.transport === 'bot_api' ? (
                    <>
                      <Line data="effect-pages">{consent.effect.pages(appName)}</Line>
                      <Line data="effect-messages">{consent.effect.pagesMessagesStillSent(appName)}</Line>
                    </>
                  ) : (
                    <Line data="effect-chat">{consent.effect.chat(appName)}</Line>
                  )}
                  {view.guest && <Line data="effect-guest">{consent.effect.guest(appName)}</Line>}
                </>
              )}
              <Line data="disclosure-version">{consent.disclosureVersion(view.disclosureVersion)}</Line>
              {view.agreeAgain && (
                <HandOff
                  action={consent.agreeAgain}
                  data="agree-again"
                  onHandOff={view.agreeAgain.reachable ? onHandOff : undefined}
                  unavailable={consent.agreeUnavailable(appName)}
                  unavailableData="agree-unavailable"
                />
              )}
              {view.withdrawOffered && (
                <div className="app-panel-manage-actions">
                  <button
                    className="ak-btn ak-btn--danger app-panel-manage-action"
                    data-app-panel-withdraw
                    onClick={manage.askWithdraw}
                    type="button"
                  >
                    {consent.withdraw.action}
                  </button>
                </div>
              )}
              <ConfirmDialog
                confirmLabel={consent.withdraw.confirmAction}
                description={view.transport === 'bot_api' ? consent.withdraw.confirmBodyPages(appName) : consent.withdraw.confirmBodyChat(appName)}
                destructive
                dismissOnConfirm
                onClose={manage.closeConfirm}
                onConfirm={manage.confirm}
                open={manage.confirming?.kind === 'withdraw'}
                title={consent.withdraw.confirmTitle(appName)}
              />
            </>
          )}
        </div>
      </div>
    </div>
  )
}

/** Moves focus to the screen's title when it opens, and back to the row that opened it on return. */
export function useManageFocus(screen: ManageScreen | null, title: RefObject<HTMLElement | null>, root: RefObject<HTMLElement | null>) {
  const previous = useRef<ManageScreen | null>(null)

  useEffect(() => {
    if (screen) {
      title.current?.focus()
    } else if (previous.current) {
      root.current?.querySelector<HTMLElement>(`[data-app-panel-manage-row="${previous.current}"]`)?.focus()
    }

    previous.current = screen
  }, [root, screen, title])
}
