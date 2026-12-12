import { type ReactNode, type RefObject, useCallback, useEffect, useRef, useState } from 'react'

import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { NoticeBand } from '@/components/ui/error-state'
import { appSurfaceIcon } from '@/lib/atum-app-surface-icons'
import { ChevronRight } from '@/lib/icons'

import { type AppBotStatus, parseAppBotStatus } from '../../../shared/app-bot-status'
import type { AppDescriptor } from '../../../shared/app-catalog'
import type { MatrixSnapshot } from '../../../shared/matrix'
import type { MatrixAppConnection, MatrixAppDisconnectResult } from '../../../shared/matrix-apps'

import {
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
  withdrawOutcome,
  type WithdrawRecord
} from './account-state'
import type { ManageWords } from './panel-copy'

/** The two Atum-owned screens a home row opens inside the panel. */
export type ManageScreen = 'account' | 'permissions'

type AppsBridge = NonNullable<NonNullable<Window['atumMatrix']>['apps']>

interface Confirming {
  kind: 'disconnect' | 'withdraw'
  binding: string
}

export interface AppManageState {
  account: AccountView
  permission: PermissionView
  /** The confirmation open now, and the binding it captured when it opened. */
  confirming: Confirming | null
  askDisconnect(): void
  askWithdraw(): void
  closeConfirm(): void
  confirm(): void
  /** Retry clean-up a disconnect left unconfirmed: the same disconnect, which the platform treats as idempotent. */
  retryCleanup(): void
  checkAgain(): void
}

/**
 * Live reads and the two Withdrawal actions behind the panel's Account and Settings sections.
 *
 * Reads are side-effect free: the bot status (`GET …/bot`) and, after an action, the catalog. The
 * connection read is never started passively: the workspace's connection read settles local
 * authority (it can close page views), so the panel only shows the connection read its own
 * Disconnect produced and re-reads it only after one.
 */
export function useAppManage({
  app,
  bridge,
  hidden,
  snapshot
}: {
  app: AppDescriptor
  bridge: AppsBridge | undefined
  hidden: boolean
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

  const [status, setStatus] = useState<LiveRead<AppBotStatus> | null>(() => (app.bot ? { status: 'loading' } : null))

  // A record restored after a remount keeps its clean-up facts but announces no outcome.
  const [disconnect, setDisconnect] = useState<DisconnectRecord | undefined>(() => {
    const remembered = rememberedDisconnect(memoryKey)

    return remembered ? { ...remembered, announce: false, observedAfter: false } : undefined
  })

  const [withdraw, setWithdraw] = useState<WithdrawRecord | undefined>()
  const [busy, setBusy] = useState<'disconnect' | 'withdraw' | null>(null)
  const [confirming, setConfirming] = useState<Confirming | null>(null)
  // Every read and action takes a ticket; only the latest one may land. An action takes one too,
  // so a read that began before a mutation can never answer after it (R3-B3).
  const ticket = useRef(0)

  const current = useCallback((captured: string, mine: number) => live.current && bindingRef.current === captured && ticket.current === mine, [])

  const readStatus = useCallback(
    async (captured: string, mine = ++ticket.current) => {
      if (!app.bot) {
        return
      }

      setStatus(previous => ({ status: 'loading', ...cachedOf(previous) }))

      if (!bridge?.botStatus) {
        setStatus(previous => ({ status: 'failed', ...cachedOf(previous) }))

        return
      }

      let parsed: AppBotStatus | null = null

      try {
        parsed = parseAppBotStatus(await bridge.botStatus(app.app_id))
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

      setStatus({ status: 'ok', value: parsed })
      // A successful read after an action: the observed state may now be shown.
      setDisconnect(previous => (previous ? { ...previous, observedAfter: true } : previous))
      setWithdraw(previous => (previous ? { ...previous, observedAfter: true } : previous))
    },
    [app.app_id, app.bot, bridge, current]
  )

  // The first read, once the panel is on screen.
  const started = useRef(false)

  useEffect(() => {
    if (hidden || started.current) {
      return
    }

    started.current = true

    if (app.bot) {
      void readStatus(bindingRef.current)
    } else if (disconnect) {
      // Without a bot there is no status read: the catalog is the observed state.
      setDisconnect(previous => (previous ? { ...previous, observedAfter: true } : previous))
    }
  }, [app.bot, disconnect, hidden, readStatus])

  /**
   * Refresh both projections after an action, in every outcome (plan §4.2 step 4). A Disconnect
   * already read the connection and the catalog in main after waiting out older reads, so it asks
   * only for the status; Withdraw and Check again also read the catalog.
   */
  const rereadAll = useCallback(
    async (captured: string, reads: { connection: boolean; catalog: boolean }) => {
      const mine = ++ticket.current

      if (reads.connection && bridge?.connection) {
        await bridge.connection(app.app_id, 'read').catch(() => undefined)
      }

      const catalogRead = reads.catalog && bridge ? await bridge.refresh().then(() => true, () => false) : false

      if (!current(captured, mine)) {
        return
      }

      if (app.bot) {
        await readStatus(captured, mine)
      } else if (catalogRead) {
        // Without a bot the catalog the workspace keeps is the observed link.
        setDisconnect(previous => (previous ? { ...previous, observedAfter: true } : previous))
      }
    },
    [app.app_id, app.bot, bridge, current, readStatus]
  )

  const runDisconnect = useCallback(
    async (captured: string) => {
      if (!bridge?.connection || bindingRef.current !== captured) {
        return
      }

      const mine = ++ticket.current
      setBusy('disconnect')
      // A status read before the mutation is no longer a state to fall back on after it.
      setStatus(previous => (previous ? { status: 'loading' } : previous))
      let result: MatrixAppDisconnectResult | void

      try {
        result = await bridge.connection(app.app_id, 'disconnect')
      } catch {
        result = undefined
      }

      // The account, room, app or version changed while this ran: drop the answer, report nothing.
      if (!live.current || bindingRef.current !== captured) {
        return
      }

      const record = result ? disconnectRecord(result) : unknownDisconnect()

      setDisconnect(previous => {
        const next = mergeDisconnect(previous, record)
        rememberDisconnect(memoryKey, next)

        return next
      })

      if (ticket.current === mine) {
        setBusy(null)
      }

      await rereadAll(captured, { connection: false, catalog: false })
    },
    [app.app_id, bridge, memoryKey, rereadAll]
  )

  const runWithdraw = useCallback(
    async (captured: string) => {
      if (!bridge?.botRevoke || bindingRef.current !== captured) {
        return
      }

      const mine = ++ticket.current
      setBusy('withdraw')
      setStatus(previous => (previous ? { status: 'loading' } : previous))
      let answer: AppBotStatus | null = null

      try {
        answer = parseAppBotStatus(await bridge.botRevoke(app.app_id))
      } catch {
        answer = null
      }

      if (!live.current || bindingRef.current !== captured) {
        return
      }

      const outcome = withdrawOutcome(answer)

      // The revoke's own status answer is a fresh read of the permission.
      if (answer) {
        setStatus({ status: 'ok', value: answer })
      }

      setWithdraw({ outcome, observedAfter: answer !== null })

      if (ticket.current === mine) {
        setBusy(null)
      }

      await rereadAll(captured, { connection: false, catalog: true })
    },
    [app.app_id, bridge, rereadAll]
  )

  const connectionRead = connectionFromSlot(snapshot.apps?.connections[app.app], disconnect)

  const account = accountView({
    app,
    status,
    connection: connectionRead,
    record: disconnect,
    busy: busy === 'disconnect'
  })

  const permission = permissionView({ app, status, record: withdraw, busy: busy === 'withdraw' })

  return {
    account,
    permission,
    confirming,
    askDisconnect: () => setConfirming({ kind: 'disconnect', binding: bindingRef.current }),
    askWithdraw: () => setConfirming({ kind: 'withdraw', binding: bindingRef.current }),
    closeConfirm: () => setConfirming(null),
    confirm: () => {
      const open = confirming
      setConfirming(null)

      if (!open) {
        return
      }

      // The binding the dialog captured must still hold at confirm; otherwise nothing is sent and
      // the screen reads again from the start.
      if (open.binding !== bindingRef.current) {
        void rereadAll(bindingRef.current, { connection: false, catalog: true })

        return
      }

      void (open.kind === 'disconnect' ? runDisconnect(open.binding) : runWithdraw(open.binding))
    },
    retryCleanup: () => void runDisconnect(bindingRef.current),
    // After a Disconnect, Check again also re-reads the connection (its receipt); before one the
    // connection read is never started from here (it settles local authority).
    checkAgain: () => void rereadAll(bindingRef.current, { connection: Boolean(disconnect), catalog: true })
  }
}

function cachedOf<T>(read: LiveRead<T> | null): { cached?: T } {
  if (!read) {
    return {}
  }

  const value = read.status === 'ok' ? read.value : read.cached

  return value === undefined ? {} : { cached: value }
}

/**
 * The connection read, only after this panel's own Disconnect: the slot then holds that
 * operation's read and any Check again after it. Before one, an older slot is not shown.
 */
function connectionFromSlot(
  slot: NonNullable<MatrixSnapshot['apps']>['connections'][string] | undefined,
  record: DisconnectRecord | undefined
): LiveRead<MatrixAppConnection> | null {
  if (!record) {
    return null
  }

  // The snapshot has not carried the slot yet: the disconnect's own read after it stands in.
  if (!slot) {
    return record.connection ? { status: 'ok', value: record.connection } : null
  }

  if (slot.phase === 'idle' && slot.connection) {
    return { status: 'ok', value: slot.connection }
  }

  if (slot.phase === 'failed') {
    return { status: 'failed' }
  }

  return slot.connection ? { status: 'loading', cached: slot.connection } : null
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

/** Home: the Account and Settings sections below the pages. A section with nothing to show is absent. */
export function AppManageHome({
  manage,
  onOpen,
  words
}: {
  manage: AppManageState
  onOpen(screen: ManageScreen): void
  words: ManageWords
}) {
  const { account, permission } = manage

  return (
    <>
      {account.kind !== 'hidden' && (
        <section aria-labelledby="app-panel-section-account" className="app-panel-manage" data-app-panel-account>
          <h3 className="app-panel-section-title" id="app-panel-section-account">
            {words.sectionAccount}
          </h3>
          <ul className="app-panel-list" role="list">
            <ManageRow
              glyph={UserGlyph}
              label={words.account.row}
              loadingLabel={words.account.state.loading}
              onOpen={() => onOpen('account')}
              row="account"
              value={accountValue(words, account)}
              words={words}
            />
          </ul>
        </section>
      )}
      {permission.kind !== 'hidden' && (
        <section aria-labelledby="app-panel-section-settings" className="app-panel-manage" data-app-panel-settings>
          <h3 className="app-panel-section-title" id="app-panel-section-settings">
            {words.sectionSettings}
          </h3>
          <ul className="app-panel-list" role="list">
            <ManageRow
              glyph={PermissionGlyph}
              label={words.settings.permissions}
              loadingLabel={words.account.state.loading}
              onOpen={() => onOpen('permissions')}
              row="permissions"
              value={permissionValue(words, permission)}
              words={words}
            />
          </ul>
        </section>
      )}
    </>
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

/** The Atum connection screen: its state, what it is, what it is not, and Disconnect while linked. */
export function AppAccountScreen({
  app,
  appName,
  manage,
  words
}: {
  app: AppDescriptor
  appName: string
  manage: AppManageState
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
          {view.kind === 'state' && view.stale && (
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
          {view.kind === 'state' && (view.disconnectOffered || view.cleanupRetry || view.receipt === 'unconfirmed') && (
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
              {view.cleanupRetry && (
                <button
                  className="ak-btn ak-btn--sm ak-btn--plain app-panel-manage-action"
                  data-app-panel-cleanup-retry
                  onClick={manage.retryCleanup}
                  type="button"
                >
                  {text.disconnect.cleanupRetry}
                </button>
              )}
              {!view.cleanupRetry && view.receipt === 'unconfirmed' && <CheckAgain label={text.checkAgain} onClick={manage.checkAgain} />}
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
export function AppPermissionsScreen({ appName, manage, words }: { appName: string; manage: AppManageState; words: ManageWords }) {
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
              {view.outcome === 'notDone' && (
                <NoticeBand data-app-panel-outcome="notDone" role="status" tone="notice">
                  {consent.withdraw.notDone}
                </NoticeBand>
              )}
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
