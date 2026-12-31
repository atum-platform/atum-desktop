import {
  ACCOUNT_PLANS,
  type AccountConnection,
  type AccountConnectionsView,
  type AccountPlan,
  type AccountPlanConnection
} from '../../../shared/account-connections'
import type { FirstRunLabel, FirstRunLabels } from '../../../shared/first-run-labels'
import type { MatrixWorkProjection } from '../../../shared/matrix-work'
import { WORK_RELAY_PLANS } from '../../../shared/matrix-work-relay'
import type {
  WorkLocalPlanActionCode,
  WorkLocalPlanAuthAction,
  WorkLocalPlanReadError
} from '../../../shared/work-local-plans'

import type { ConnectionsWords } from './copy'

/**
 * Account connections as the window draws them. Pure: from the one registry read to rows, lines and the picker's rule. No copy
 * here beyond the names a caller passes in.
 */

export type AccountPlanState = 'connected' | 'stale' | 'not_connected' | 'needs_attention'

export interface AccountPlanMac {
  id: string
  name: string
  thisMac: boolean
  stale: boolean
}

export interface AccountPlanRow {
  plan: AccountPlan
  state: AccountPlanState
  macs: AccountPlanMac[]
  models: { id: string; displayName: string }[]
  /** Connected (fresh) on this Mac: Work can run it natively right here. */
  here: boolean
}

function planRow(connection: AccountPlanConnection | undefined, plan: AccountPlan, view?: AccountConnectionsView | null): AccountPlanRow {
  if (!connection) {
    return { plan, state: 'not_connected', macs: [], models: [], here: false }
  }

  const macs = connection.devices.map(device => ({
    id: device.deviceServiceId,
    name: device.displayName,
    thisMac: device.deviceServiceId === view?.thisDevice,
    stale: device.status === 'stale'
  }))

  const enrollingHere = view?.localPlans?.includes(plan) === true

  // This Mac first, then fresh Macs, then stale ones.
  macs.sort((left, right) => Number(right.thisMac) - Number(left.thisMac) || Number(left.stale) - Number(right.stale))

  const state: AccountPlanState =
    enrollingHere
      ? 'connected'
      : connection.status === 'needs_attention'
      ? 'needs_attention'
      : connection.status === 'not_connected' || macs.length === 0
        ? 'not_connected'
        : macs.every(mac => mac.stale)
          ? 'stale'
          : 'connected'

  return {
    plan,
    state,
    macs,
    models: state === 'not_connected' ? [] : connection.models.map(({ id, displayName }) => ({ id, displayName })),
    here: enrollingHere || macs.some(mac => mac.thisMac && !mac.stale)
  }
}

/** Every plan, always (connected or not), in the order the picker and Settings share: connected, then last seen, then the rest. */
export function accountPlanRows(view: AccountConnectionsView | null | undefined): AccountPlanRow[] {
  const byPlan = new Map(
    (view?.connections ?? [])
      .filter((connection): connection is AccountPlanConnection => connection.kind === 'plan')
      .map(connection => [connection.id, connection])
  )

  const rank: Record<AccountPlanState, number> = { connected: 0, needs_attention: 1, stale: 2, not_connected: 3 }

  return ACCOUNT_PLANS.map(plan => planRow(byPlan.get(plan), plan, view)).sort(
    (left, right) => rank[left.state] - rank[right.state]
  )
}

export function accountPlanRow(view: AccountConnectionsView | null | undefined, plan: AccountPlan): AccountPlanRow {
  const connection = view?.connections.findLast((row): row is AccountPlanConnection => row.kind === 'plan' && row.id === plan)
  return planRow(connection, plan, view)
}

/**
 * One account projection (settings plan, slice 2): what the first chat's row and Settings › Connections › AI plans both say
 * about a plan. The account registry (`$accountConnections`, which the picker reads too) is the source: connected or last seen
 * anywhere is Ready. This Mac's own native status (`label`) also counts, so a plan signed in here never reads "Connect" while
 * the registry read is still on its way; a plan that needs attention keeps its fix. A sign-in in flight reads `signing_in`
 * everywhere. Pure.
 */
export type AccountPlanUse = 'ready' | 'signing_in' | 'connect'

export function accountPlanUse(
  row: Pick<AccountPlanRow, 'plan' | 'state'>,
  label?: Pick<FirstRunLabel, 'state'>,
  progress?: { plan: string; phase: string } | null
): AccountPlanUse {
  // A plan that needs attention keeps its real state and its recovery action, whatever this Mac reports.
  if (row.state === 'connected' || row.state === 'stale' || (row.state === 'not_connected' && label?.state === 'ready')) {
    return 'ready'
  }

  return progress?.plan === row.plan && progress.phase === 'signing_in' ? 'signing_in' : 'connect'
}

/** The Mac names a plan row reads, "this Mac" for this one, joined with commas. */
export function accountPlanMacNames(row: AccountPlanRow, thisMac: string): string {
  const names = row.macs.map(mac => (mac.thisMac ? thisMac : mac.name))

  if (row.here && !row.macs.some(mac => mac.thisMac)) {names.unshift(thisMac)}

  return names.join(', ')
}

/**
 * Whether this window knows the account's plans yet. While Work is still starting or the read is out it is `checking`; when
 * nothing could answer it is `unread`. Neither may ever be shown as "not connected".
 */
export type AccountPlansRead = 'checking' | 'unread' | 'known'

export function accountPlansRead(
  view: AccountConnectionsView | null | undefined,
  labels: FirstRunLabels | undefined,
  work?: Pick<MatrixWorkProjection, 'plansReady' | 'view'> | null
): AccountPlansRead {
  if (view === undefined || (work?.plansReady === false && (work.view === 'starting' || work.view === 'ready'))) {
    return 'checking'
  }

  return view === null && Object.keys(labels ?? {}).length === 0 ? 'unread' : 'known'
}

/** A plan's one line: where it runs, when it was last seen, or what is missing here. Nothing while its state could not be read. */
export function accountPlanLine(
  row: AccountPlanRow,
  copy: ConnectionsWords,
  label?: Pick<FirstRunLabel, 'state'>,
  read: AccountPlansRead = 'known'
): string | undefined {
  switch (row.state) {
    case 'connected': {
      const fresh = row.macs.filter(mac => !mac.stale)

      return row.here && fresh.every(mac => mac.thisMac) ? copy.readyHere : copy.onMacs(accountPlanMacNames({ ...row, macs: fresh }, copy.thisMac))
    }

    case 'stale':
      return copy.lastSeen(accountPlanMacNames(row, copy.thisMac))

    case 'needs_attention':
      return copy.needsAttention
  }

  switch (label?.state) {
    case 'ready':
      return copy.readyHere

    case 'signed_out':
      return copy.installedSignedOut

    case 'not_installed':
      return copy.notInstalled
  }

  return read === 'checking' ? copy.localPlans.checkingAvailability : read === 'unread' ? undefined : copy.notConnected
}

/** What a plan that is not ready needs here: its expired sign-in renewed, or a first sign-in in a client already on this Mac. */
export type AccountPlanSetup = 'sign_in_again' | 'sign_in'

export function accountPlanSetup(row: Pick<AccountPlanRow, 'state'>, label?: Pick<FirstRunLabel, 'state'>): AccountPlanSetup | undefined {
  return row.state === 'needs_attention' ? 'sign_in_again' : label?.state === 'signed_out' ? 'sign_in' : undefined
}

export function accountPlanAction(setup: AccountPlanSetup | undefined, copy: ConnectionsWords): string {
  return setup === 'sign_in_again' ? copy.signInAgain : setup === 'sign_in' ? copy.localPlans.signIn : copy.connect
}

/** How many of the owner's Macs hold a plan. The order they are tried in only matters from two. */
export function accountPlanMacCount(view: AccountConnectionsView | null | undefined): number {
  return new Set((view?.connections ?? []).flatMap(row => (row.kind === 'plan' ? row.devices.map(device => device.deviceServiceId) : []))).size
}

/** Cloud rows the pane lists itself (Google keeps its own sign-in section). Owner chats always, home hubs as the registry has them. */
export function accountToolRows(view: AccountConnectionsView | null | undefined): AccountConnection[] {
  const rows = (view?.connections ?? []).filter(
    connection => connection.id === 'owner_chats' || connection.id.startsWith('home_hub:')
  )

  return rows.some(row => row.id === 'owner_chats')
    ? rows
    : [
        { id: 'owner_chats', kind: 'tools', provider: 'owner_chats', custody: 'cloud', status: 'connected', reach: { chat: 'direct', work: 'none', agents: 'all' } },
        ...rows
      ]
}

/** `home_hub:strap-hub` → "Strap hub". */
export function homeHubName(id: string): string {
  const name = id.replace(/^home_hub:/u, '').replace(/-/gu, ' ')

  return name.charAt(0).toLocaleUpperCase() + name.slice(1)
}

/**
 * The picker's rule for one plan in a cloud assistant's list (relay plan §3.1, coordinator 11-23):
 * - not connected anywhere (`connect`): no rows, the rail mark is hollow, the list is one sign-in state;
 * - connected before, its sign-in expired (`reconnect`): the same, but it asks to sign in again;
 * - connected (fresh or last seen) and the relay carries this plan: ChatGPT's rows follow the relay's own view (`relay`);
 * - connected, but the relay does not carry this plan yet: its models are listed greyed with one line (`in_work`).
 * An asleep or offline Mac never greys a plan: that turn answers on Atum's everyday model before dispatch.
 */
export type AccountPickerPlan =
  | { plan: AccountPlan; kind: 'connect' | 'reconnect' }
  | { plan: AccountPlan; kind: 'relay'; models: AccountPlanRow['models'] }
  | { plan: AccountPlan; kind: 'in_work'; models: AccountPlanRow['models'] }

export function accountPickerPlans(view: AccountConnectionsView | null | undefined): AccountPickerPlan[] {
  return accountPlanRows(view).map(row => {
    if (row.state === 'not_connected') {
      return { plan: row.plan, kind: 'connect' }
    }

    if (row.state === 'needs_attention') {
      return { plan: row.plan, kind: 'reconnect' }
    }

    return WORK_RELAY_PLANS.includes(row.plan as never)
      ? { plan: row.plan, kind: 'relay', models: row.models }
      : { plan: row.plan, kind: 'in_work', models: row.models }
  })
}

/** The picker's provider id for a plan (`openai-codex` is the id every ChatGPT route already carries). */
export const ACCOUNT_PLAN_PICKER_PROVIDER: Record<AccountPlan, string> = {
  codex: 'openai-codex',
  claude: 'claude-plan',
  antigravity: 'antigravity'
}

export function accountPlanOfPickerProvider(provider: string | undefined): AccountPlan | undefined {
  return ACCOUNT_PLANS.find(plan => ACCOUNT_PLAN_PICKER_PROVIDER[plan] === provider)
}

/**
 * Pure mapping from a typed local-plan action code (`WorkLocalPlanActionCode`) to its localized
 * line. Never displays raw English text from Work; preserves cancellation, user-action, out-of-space,
 * unavailable, and partial-install states across all locales.
 */
export function localPlanActionMessage(
  code: WorkLocalPlanActionCode,
  action: WorkLocalPlanAuthAction,
  installedDuringAttempt: boolean,
  words: ConnectionsWords['localPlans']
): string {
  switch (code) {
    case 'cancelled':
      return words.cancelled

    case 'user_action_required':
      return words.userActionRequired

    case 'out_of_space':
      return words.outOfSpace

    case 'unavailable':
      return words.unavailable

    case 'failed':
      return action === 'logout'
        ? words.signOutFailed
        : installedDuringAttempt
          ? words.partial
          : words.setupFailed
  }
}

/** Localized line when `readLocalPlans()` could not confirm this Mac's local plan state. */
export function localPlanReadErrorMessage(
  error: WorkLocalPlanReadError,
  words: ConnectionsWords['localPlans']
): string {
  return error === 'unavailable' ? words.unavailable : words.readFailed
}
