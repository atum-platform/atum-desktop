/**
 * The standard Account and Settings sections of an integrated app's panel (account-settings plan,
 * slice 1): pure mapping from declared data and live reads to what the panel shows.
 *
 * Nothing here names an app. Every branch reads a declared property (`link.mode`,
 * `bot.transport_mode`, `bot.guest_enabled`) or a live read, never an app slug, name or URL.
 *
 * Three things stay apart (plan §2): the Atum connection (the link between accounts), the chat
 * permission (consent to the disclosure) and the app's own sign-in (which Atum cannot read).
 *
 * Mutation outcomes are only `confirmed` or `unknown` (plan §4.2, R3-B): there is no "failed,
 * nothing changed", because a lost answer can follow a committed change. A failed read is a read
 * state, never an outcome.
 */

import { appBotGuestReady, type AppBotStatus } from '../../../shared/app-bot-status'
import type { AppDescriptor } from '../../../shared/app-catalog'
import type { MatrixAppConnection, MatrixAppDisconnectResult } from '../../../shared/matrix-apps'

import { appBotDisclosureVersion } from './catalog-helpers'
import type { AppBotSetupReach } from './setup-reach'

/**
 * Plan §4.3: for a Bot API app, withdrawing the chat permission is honest once the platform
 * refuses signed v2 pages after withdrawal (migration 0630, live in production as of 2026-12-13).
 * This predicate reads the declared transport, never an app's identity.
 */
export const BOT_API_WITHDRAW_ENFORCED = true

/**
 * R3-A3: the sentence that new pages stop opening after a withdrawal (`manage.permission.withdrawn.v2`)
 * is true only for a consent-gated v2 launch once 0630 is live. It needs a validated manifest that
 * declares `atum.app-launch/2` and the same switch as the Bot API Withdraw action; an unknown or v1
 * profile keeps the neutral wording.
 */
export function withdrawnV2Shown({
  transport,
  launchV2,
  enforced = BOT_API_WITHDRAW_ENFORCED
}: {
  transport: 'legacy_turn' | 'bot_api'
  launchV2: boolean | undefined
  enforced?: boolean
}): boolean {
  return enforced && transport === 'bot_api' && launchV2 === true
}

/**
 * One live read the panel made: in flight, answered, or failed (keeping the last answer it had).
 * `round` names the reconciliation an answer came from: two answers are compared only when they
 * came from the same one (review R1 P1-1).
 */
export type LiveRead<T> =
  | { status: 'loading'; cached?: T }
  | { status: 'ok'; value: T; round?: number }
  | { status: 'failed'; cached?: T }

/** The last Disconnect this panel ran for the app, kept as its separate facts (R3-B1). */
export interface DisconnectRecord {
  unlink: MatrixAppDisconnectResult['unlink']
  proxyCleanup: MatrixAppDisconnectResult['proxyCleanup']
  localCleanup: MatrixAppDisconnectResult['localCleanup']
  /** The post-mutation connection read (receipt), or null when it failed. */
  connection: MatrixAppConnection | null
  /** A read of the link succeeded after the action, so the observed state may be shown. */
  observedAfter: boolean
  /**
   * The panel that ran the action says how it ended. A record restored after a remount keeps its
   * clean-up facts but announces nothing: the outcome line belongs to the moment of the action.
   */
  announce: boolean
}

/** The last Withdraw this panel ran for the app. */
export interface WithdrawRecord {
  outcome: 'confirmed' | 'unknown'
  /** A status read succeeded after the action. */
  observedAfter: boolean
  /**
   * This Mac's clean-up of the app's browser partition, a separate fact from the consent (review
   * R2). Absent when main did not report it (the outcome itself is unknown).
   */
  localCleanup?: 'complete' | 'unconfirmed'
  /**
   * False once the person agreed again (or reconnected) in the chat from this panel: the action's
   * line belongs to its moment and a later state is read fresh, never explained by it. Absent: true.
   */
  announce?: boolean
}

export type AccountStateKey =
  | 'connected'
  | 'finishing'
  | 'needsAttention'
  | 'notConnected'
  | 'notConnectedBotApi'
  | 'guest'
  | 'disconnected'

export type AccountView =
  | { kind: 'hidden' }
  | { kind: 'loading' }
  | { kind: 'cantCheck' }
  /** The action's outcome could not be confirmed and nothing has been read since. */
  | { kind: 'unknown'; cleanup: CleanupLine | null }
  | {
      kind: 'state'
      state: AccountStateKey
      /** Shown from a cached answer after a failed read: no destructive action. */
      stale: boolean
      disconnectOffered: boolean
      /** The provider's receipt of an unlink, from the connection read (never cleared by another read). */
      receipt: 'pending' | 'unconfirmed' | null
      /** The last action's own result line. */
      outcome: 'done' | 'notDone' | null
      cleanup: CleanupLine | null
      /**
       * A read-only Check again is offered: clean-up is still unconfirmed while the link reads as
       * ended, or the provider's receipt is pending or unconfirmed. Nothing is ever re-sent from
       * here (review R1 P1-2): a new Disconnect goes only through the linked-state confirmation.
       */
      recheck: boolean
      /**
       * Slice 5 (§4.4): Connect (never linked) or Reconnect (ended), only in a confirmed, fresh,
       * not-linked state. `reachable` false draws the "can't connect from here" line, never a
       * disabled button. Null while it is not offered, or while the flow's reach is still being read.
       * `here`: this screen runs the flow itself (`appBotPanelConnects`), with no chat card to go to.
       */
      connect: { action: 'connect' | 'reconnect'; reachable: boolean; here?: true } | null
    }

/** Only the work actually confirmed is described (R3-B2). */
export type CleanupLine = 'confirmed' | 'pending'

export type PermissionStateKey = 'allowed' | 'notGiven' | 'withdrawn'

export type PermissionView =
  | { kind: 'hidden' }
  | { kind: 'loading' }
  | { kind: 'cantCheck'; cleanup: 'pending' | null }
  | { kind: 'unknown'; cleanup: 'pending' | null }
  | {
      kind: 'state'
      state: PermissionStateKey
      stale: boolean
      withdrawOffered: boolean
      transport: 'legacy_turn' | 'bot_api'
      guest: boolean
      disclosureVersion: number
      outcome: 'done' | 'notDone' | null
      /** This Mac's clean-up after a Withdraw, when it was not confirmed. Never cleared by a read. */
      cleanup: 'pending' | null
      /**
       * Slice 5 (§4.4): Agree again, only in a confirmed, fresh not-given or withdrawn state.
       * `reachable` false draws the "can't allow from here" line, never a disabled button.
       */
      agreeAgain: { reachable: boolean } | null
    }

/** The Account section is the Atum connection: only for apps that declare one. */
export function accountSectionShown(app: Pick<AppDescriptor, 'link'>): boolean {
  return app.link.mode === 'external_account'
}

/** The Settings section's Permissions screen is the chat permission: only for apps with a bot. */
export function settingsSectionShown(app: Pick<AppDescriptor, 'bot'>): boolean {
  return Boolean(app.bot)
}

function transportOf(app: Pick<AppDescriptor, 'bot'>): 'legacy_turn' | 'bot_api' {
  return app.bot?.transport_mode === 'bot_api' ? 'bot_api' : 'legacy_turn'
}

/** The disconnect POST answered with a committed state. Anything else is unknown. */
export function disconnectOutcome(result: Pick<MatrixAppDisconnectResult, 'unlink'>): 'confirmed' | 'unknown' {
  return result.unlink === 'unlinked' || result.unlink === 'never_linked' ? 'confirmed' : 'unknown'
}

/** A revoke answered with a status whose consent is no longer accepted. Anything else is unknown. */
export function withdrawOutcome(status: AppBotStatus | null): 'confirmed' | 'unknown' {
  return status && status.consent.state !== 'accepted' ? 'confirmed' : 'unknown'
}

/** A record for a Disconnect whose answer never arrived (a throw): every fact is unknown. */
export function unknownDisconnect(): DisconnectRecord {
  return {
    unlink: 'unknown',
    proxyCleanup: 'unknown',
    localCleanup: 'unconfirmed',
    connection: null,
    observedAfter: false,
    announce: true
  }
}

export function disconnectRecord(result: MatrixAppDisconnectResult): DisconnectRecord {
  return {
    unlink: result.unlink,
    proxyCleanup: result.proxyCleanup,
    localCleanup: result.localCleanup,
    connection: result.connection,
    observedAfter: result.connection !== null,
    announce: true
  }
}

/**
 * A new Disconnect replaces the facts of the one before it, except that clean-up an earlier
 * attempt left unconfirmed stays pending until a later attempt confirms that same work.
 */
export function mergeDisconnect(previous: DisconnectRecord | undefined, next: DisconnectRecord): DisconnectRecord {
  if (!previous) {
    return next
  }

  // A drain the new answer does not report cannot confirm one an earlier answer left open.
  const earlierOpen = previous.proxyCleanup !== 'complete' && previous.proxyCleanup !== 'not_reported'

  return next.proxyCleanup === 'not_reported' && earlierOpen ? { ...next, proxyCleanup: previous.proxyCleanup } : next
}

/** What the disconnect confirmed about clean-up, and only that (R3-B2). */
export function cleanupLine(record: DisconnectRecord | undefined): CleanupLine | null {
  if (!record) {
    return null
  }

  const proxyPending =
    record.proxyCleanup === 'pending' || record.proxyCleanup === 'unconfirmed' || record.proxyCleanup === 'unknown'

  if (proxyPending || record.localCleanup === 'unconfirmed') {
    return 'pending'
  }

  // Nothing reported by the platform is nothing to claim: only a reported, complete drain is said.
  return record.proxyCleanup === 'complete' ? 'confirmed' : null
}

/** The link as the latest read of it says, from the connection read or the bot status. */
interface ObservedLink {
  state: MatrixAppConnection['state']
  readiness: MatrixAppConnection['readiness']
  available: boolean
  cleanup?: MatrixAppConnection['cleanup']
}

function fromConnection(connection: MatrixAppConnection): ObservedLink {
  return {
    state: connection.state,
    readiness: connection.readiness,
    available: connection.available,
    ...(connection.cleanup ? { cleanup: connection.cleanup } : {})
  }
}

function fromStatus(status: AppBotStatus): ObservedLink {
  const linked = status.link.state === 'linked'

  return {
    state: status.link.state,
    readiness: !linked ? 'not_linked' : !status.link.available ? 'unavailable' : status.link.ready ? 'ready' : 'pending',
    available: status.link.available
  }
}

function fromDescriptor(app: Pick<AppDescriptor, 'link'>): ObservedLink {
  const linked = app.link.state === 'linked'

  return { state: app.link.state, readiness: linked ? 'ready' : 'not_linked', available: true }
}

function accountState(
  link: ObservedLink,
  app: Pick<AppDescriptor, 'app' | 'bot' | 'has_history'>,
  status: AppBotStatus | null
): AccountStateKey {
  const guestReady = status ? appBotGuestReady(status, appBotDisclosureVersion(app)) : false

  if (link.state === 'linked') {
    if (link.readiness === 'unavailable' || !link.available) {
      return 'needsAttention'
    }

    return link.readiness === 'pending' ? 'finishing' : 'connected'
  }

  if (guestReady) {
    return 'guest'
  }

  if (link.state === 'unlinked') {
    return 'disconnected'
  }

  return transportOf(app) === 'bot_api' ? 'notConnectedBotApi' : 'notConnected'
}

export interface AccountInputs {
  app: Pick<AppDescriptor, 'app' | 'bot' | 'has_history' | 'link'>
  /** The bot status read (the side-effect-free source of link state for apps with a bot). */
  status: LiveRead<AppBotStatus> | null
  /**
   * The side-effect-free connection read (`GET …/connection`, which carries readiness and the
   * provider's receipt). Null when the panel cannot read it; then the bot status, else the catalog.
   */
  connection: LiveRead<MatrixAppConnection> | null
  record: DisconnectRecord | undefined
  /** A Disconnect is running now. */
  busy: boolean
  /** What the chat's setup card can do now (§4.4); null or absent while it cannot be told. */
  reach?: AppBotSetupReach | null
  /** The panel can run Connect itself (`appBotPanelConnects`). */
  connectsHere?: boolean
}

/** Plan §4.5, Atum connection rows. Disconnect is offered only in the three `linked` rows. */
export function accountView({ app, status, connection, record, busy, reach = null, connectsHere = false }: AccountInputs): AccountView {
  if (!accountSectionShown(app)) {
    return { kind: 'hidden' }
  }

  if (busy) {
    return { kind: 'loading' }
  }

  const cleanup = cleanupLine(record)

  if (record && record.unlink === 'unknown' && !record.observedAfter) {
    return { kind: 'unknown', cleanup }
  }

  // The latest read of the link: the connection read (it carries readiness and the provider's
  // receipt, which the bot status flattens), else the bot status, else, for an app without a bot,
  // the catalog the workspace keeps current. A value kept from an earlier read is stale until the
  // current read completes, and a stale value never offers a destructive action.
  const statusValue = status?.status === 'ok' ? status.value : (status?.cached ?? null)
  const connectionValue = connection?.status === 'ok' ? connection.value : (connection?.cached ?? null)
  const fresh = (read: LiveRead<unknown> | null) => read?.status === 'ok'

  let link: ObservedLink | null = null
  let stale = false

  if (connection && connectionValue) {
    link = fromConnection(connectionValue)
    stale = !fresh(connection)
  } else if (connection?.status === 'loading') {
    // The connection read is under way: no other source stands in for what it will say.
    return { kind: 'loading' }
  } else if (status && statusValue) {
    link = fromStatus(statusValue)
    // Without the connection read the status is a partial view: shown, never acted on.
    stale = !fresh(status) || connection?.status === 'failed'
  } else if (!app.bot && connection?.status !== 'failed') {
    link = fromDescriptor(app)
  } else if (record && record.unlink !== 'unknown') {
    // Nothing newer is readable, but the disconnect's own answer committed this state.
    link = { state: record.unlink, readiness: 'not_linked', available: true }
  }

  if (!link) {
    const reading = status?.status === 'loading' || connection?.status === 'loading'

    return reading ? { kind: 'loading' } : { kind: 'cantCheck' }
  }

  // Two fresh reads of the same reconciliation that disagree about the link: never pick one
  // (plan §4.2 step 7). Reads from different moments are not compared.
  if (
    connection?.status === 'ok' &&
    status?.status === 'ok' &&
    connection.round !== undefined &&
    connection.round === status.round &&
    connection.value.state !== status.value.link.state
  ) {
    return { kind: 'unknown', cleanup }
  }

  const action = link.state === 'unlinked' ? 'reconnect' : 'connect'
  const state = accountState(link, app, statusValue)
  const linked = link.state === 'linked'
  const receipt = link.state === 'unlinked' && (link.cleanup === 'pending' || link.cleanup === 'unconfirmed') ? link.cleanup : null

  // "Done" only while the link reads as ended; "couldn't confirm, still connected" only while it reads as linked.
  const outcome = !record?.announce
    ? null
    : record.unlink === 'unknown'
      ? linked
        ? 'notDone'
        : null
      : linked
        ? null
        : 'done'

  return {
    kind: 'state',
    state,
    stale,
    disconnectOffered: linked && !stale,
    receipt,
    outcome,
    cleanup,
    recheck: !stale && ((cleanup === 'pending' && !linked) || receipt !== null),
    // Never in a linked, stale or unknown state (those return above or are excluded here).
    connect:
      linked || stale
        ? null
        : // The panel's own flow starts only from the connection read itself: the status is a partial view.
          connectsHere && connection?.status === 'ok'
          ? { action, reachable: true, here: true }
          : reach
            ? { action, reachable: reach.connect }
            : null
  }
}

export interface PermissionInputs {
  app: Pick<AppDescriptor, 'app' | 'bot' | 'has_history'>
  status: LiveRead<AppBotStatus> | null
  record: WithdrawRecord | undefined
  busy: boolean
  /** What the chat's setup card can do now (§4.4); null or absent while it cannot be told. */
  reach?: AppBotSetupReach | null
}

/** Plan §4.5, chat permission rows. Withdraw is offered only while accepted, subject to §4.3. */
export function permissionView({ app, status, record, busy, reach = null }: PermissionInputs): PermissionView {
  if (!settingsSectionShown(app)) {
    return { kind: 'hidden' }
  }

  if (busy) {
    return { kind: 'loading' }
  }

  // This Mac's clean-up fact stands whatever the consent read says (review R3), so it shows in
  // every state, including while the consent is unknown or cannot be checked.
  const cleanup = record?.localCleanup === 'unconfirmed' ? 'pending' : null

  if (record?.outcome === 'unknown' && !record.observedAfter) {
    return { kind: 'unknown', cleanup }
  }

  if (!status || status.status === 'loading') {
    return status?.cached ? permissionState(app, status.cached, true, record, null) : { kind: 'loading' }
  }

  if (status.status === 'failed') {
    return status.cached ? permissionState(app, status.cached, true, record, null) : { kind: 'cantCheck', cleanup }
  }

  return permissionState(app, status.value, false, record, reach)
}

function permissionState(
  app: Pick<AppDescriptor, 'app' | 'bot' | 'has_history'>,
  status: AppBotStatus,
  stale: boolean,
  record: WithdrawRecord | undefined,
  reach: AppBotSetupReach | null
): PermissionView {
  const current = appBotDisclosureVersion(app)
  const transport = transportOf(app)

  // Accepted at an older disclosure is not the permission this Atum asks for: not given yet.
  const state: PermissionStateKey =
    status.consent.state === 'accepted'
      ? status.consent.disclosure_version === current
        ? 'allowed'
        : 'notGiven'
      : status.consent.state === 'revoked'
        ? 'withdrawn'
        : 'notGiven'

  const allowed = state === 'allowed'

  return {
    kind: 'state',
    state,
    stale,
    withdrawOffered: allowed && !stale && (transport !== 'bot_api' || BOT_API_WITHDRAW_ENFORCED),
    transport,
    guest: app.bot?.guest_enabled === true,
    disclosureVersion: status.consent.disclosure_version,
    // A confirmed withdrawal is "done" only while the permission still reads as withdrawn: an
    // allowed read after it is a later agreement, never the withdrawal's result.
    outcome:
      !record || record.announce === false
        ? null
        : record.outcome === 'confirmed'
          ? allowed
            ? null
            : 'done'
          : allowed
            ? 'notDone'
            : null,
    cleanup: record?.localCleanup === 'unconfirmed' ? 'pending' : null,
    agreeAgain: allowed || stale || !reach ? null : { reachable: reach.consent }
  }
}

/**
 * The binding a confirmation captures when its dialog opens (plan §4.2 step 1): the account
 * generation, the account and device, the room, the app and its version. A confirm or an answer
 * arriving under a different binding is dropped, and nothing is reported.
 */
export function manageBinding(input: {
  petScope?: string
  userId?: string
  deviceId?: string
  roomId?: string | null
  appId: string
  appVersionId: string
}): string {
  return [input.petScope ?? '', input.userId ?? '', input.deviceId ?? '', input.roomId ?? '', input.appId, input.appVersionId].join(
    '\u0000'
  )
}

/**
 * The account's disconnect facts outlive one panel (a room change remounts it). Keyed by account
 * generation, account, device and app: unknown clean-up stays pending until a later disconnect
 * confirms it, never cleared by a read (R3-B2). Process-local, never persisted.
 */
const disconnects = new Map<string, DisconnectRecord>()

export function disconnectMemoryKey(input: { petScope?: string; userId?: string; deviceId?: string; appId: string }) {
  return [input.petScope ?? '', input.userId ?? '', input.deviceId ?? '', input.appId].join('\u0000')
}

export function rememberedDisconnect(key: string): DisconnectRecord | undefined {
  return disconnects.get(key)
}

export function rememberDisconnect(key: string, record: DisconnectRecord) {
  disconnects.set(key, record)
}

export function resetDisconnectMemoryForTests() {
  disconnects.clear()
}
