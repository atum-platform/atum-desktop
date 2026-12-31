import { useStore } from '@nanostores/react'
import { useCallback, useEffect, useState } from 'react'

import { openWorkPreferences, workSettingsBlocked } from '@/app/work/settings-navigation'
import { $work } from '@/app/work/store'
import { Switch } from '@/components/ui/switch'
import { useI18n } from '@/i18n'
import { Home, Messages } from '@/lib/icons'
import { ProviderMark } from '@/matrix/model-picker-provider-mark'
import { useMatrixSettingsCopy } from '@/matrix/settings-copy'
import { SettingsRow, SettingsSection, SettingsStatus } from '@/matrix/settings-row'
import {
  SubscriptionConnectDialog,
  SubscriptionManageDialog,
  subscriptionProviderStatus,
  useMatrixSubscriptions
} from '@/matrix/subscriptions'

import type { MatrixWorkBridge } from '../../../shared/matrix-work'
import type { WorkRelayPlan } from '../../../shared/matrix-work-relay'

import { AccountPlanMark } from './connect-sheet'
import { ACCOUNT_PLAN_NAMES, connectionsCopy } from './copy'
import { firstRunConnectionsCopy } from './first-run-copy'
import {
  $firstRunAutoEnabled,
  $firstRunLabels,
  $firstRunOpenCodeGo,
  loadFirstRunLabels,
  requestFirstRunRepick,
  setFirstRunAutoEnabled
} from './first-run-store'
import { LocalPlanRows } from './local-plan-rows'
import { ProviderUpdatesRow } from './provider-updates-row'
import type { ProviderUpdatesBridge } from './provider-updates-store'
import {
  $accountConnections,
  $accountConnectProgress,
  accountConnectOrigin,
  type ConnectionsBridge,
  loadAccountConnections,
  openAccountConnect,
  pauseWorkPlanConsent,
  type WorkAccountConsentBridge
} from './store'
import { useAccountConnections } from './use-account-connections'
import {
  accountPlanAction,
  accountPlanLine,
  type AccountPlanRow,
  accountPlanRows,
  accountPlanSetup,
  accountPlansRead,
  type AccountPlanUse,
  accountPlanUse,
  accountToolRows,
  homeHubName
} from './view'
import { WorkAccountConsentMaster } from './work-consent-master'

/** Which plans the owner's assistants may use now (the account consent), re-read on focus and after Stop using. */
function usePlansInUse(bridge: Partial<Pick<ConnectionsBridge, 'readPlanConsent'>> | undefined) {
  const [inUse, setInUse] = useState<ReadonlySet<WorkRelayPlan>>(new Set())

  const refresh = useCallback(() => {
    if (!bridge?.readPlanConsent) {
      return
    }

    const read = bridge.readPlanConsent
    const plans: WorkRelayPlan[] = ['codex', 'claude', 'antigravity']

    void Promise.all(plans.map(plan => Promise.resolve().then(() => read(plan)).then(consent => (consent?.state === 'on' ? plan : null), () => null))).then(on =>
      setInUse(new Set(on.filter((plan): plan is WorkRelayPlan => plan !== null)))
    )
  }, [bridge])

  useEffect(() => {
    refresh()
    window.addEventListener('focus', refresh)

    return () => window.removeEventListener('focus', refresh)
  }, [refresh])

  return { inUse, refresh }
}

/**
 * Settings › Connections, Subscriptions: first the one switch for the account's AI plans (every plan, Mac and routine), then every
 * plan the account can use, one row each (its mark, where it runs, one action; Stop using is a quiet secondary action), and
 * the OpenCode Go key. Connect opens the one connect sheet; Manage opens the plan's own screen in Work on the Mac that holds it.
 * No meters, no terms, no per-assistant lists: connected means every assistant and every feature can use it.
 */
export function AccountSubscriptionsSection({
  bridge = typeof window === 'undefined' ? undefined : window.atumMatrix?.work,
  onLeave,
  scopeKey
}: {
  bridge?: Pick<ConnectionsBridge, 'openPlanConnect'> &
    Partial<Pick<MatrixWorkBridge, 'readPlanConsent' | 'revokePlanConsent' | 'readPlanLabels' | 'readLocalPlans' | 'localPlanAction' | 'subscribe'>> &
    Partial<ProviderUpdatesBridge> &
    WorkAccountConsentBridge
  /** Closes Settings so the owner lands on Work. */
  onLeave?: () => void
  scopeKey?: string
}) {
  const { locale } = useI18n()
  const copy = connectionsCopy(locale)
  const settings = useMatrixSettingsCopy()
  const work = useStore($work)
  const planStatusRevision = work?.planStatusRevision
  const view = useAccountConnections(planStatusRevision)
  const labels = useStore($firstRunLabels)
  const progress = useStore($accountConnectProgress)
  const knownOpenCodeGo = useStore($firstRunOpenCodeGo)
  // The one account projection the first chat reads too (view.ts `accountPlanUse`): Ready rows first, as there.
  const useRank: Record<AccountPlanUse, number> = { ready: 0, signing_in: 1, connect: 2 }

  const rows = accountPlanRows(view)
    .map(row => ({ row, use: accountPlanUse(row, labels?.[row.plan], progress) }))
    .sort((left, right) => useRank[left.use] - useRank[right.use])

  // A device without Work has no plans of its own to read.
  const read = bridge ? accountPlansRead(view, labels, work) : 'known'
  const opencode = useMatrixSubscriptions(scopeKey)
  const opencodeRead = subscriptionProviderStatus(opencode.status, 'opencode-go')
  const opencodeConnected = opencodeRead ? opencodeRead.connected === true : knownOpenCodeGo

  // A key connected or removed here shows the same way in the first chat's rows.
  useEffect(() => {
    if (opencodeRead) {
      $firstRunOpenCodeGo.set(opencodeRead.connected === true)
    }
  }, [opencodeRead])
  const free = opencode.status?.atumFree
  const [freeBusy, setFreeBusy] = useState(false)
  const [freeError, setFreeError] = useState(false)
  const [keyDialog, setKeyDialog] = useState<'connect' | 'manage' | null>(null)
  const firstRun = firstRunConnectionsCopy(locale)
  const automatic = useStore($firstRunAutoEnabled)
  const { inUse, refresh: refreshInUse } = usePlansInUse(bridge)

  useEffect(() => {
    void loadFirstRunLabels(bridge)
  }, [bridge, planStatusRevision])

  const disconnectFree = async () => {
    setFreeBusy(true)
    setFreeError(false)

    try {
      if (await opencode.bridge?.disconnectAtumFree?.()) {
        await opencode.reload()
      } else {
        setFreeError(true)
      }
    } catch {
      setFreeError(true)
    } finally {
      setFreeBusy(false)
    }
  }

  // Stop using: the account consent for this plan is revoked on every Mac (it stays off; the automatic pick never re-grants a
  // revoked plan) and the assistants move to the next best plan, or Atum's model.
  const stopUsing = (plan: WorkRelayPlan) => {
    // Pausing one plan fences any account-consent read already in flight (it could otherwise clear the pause), then re-reads.
    void pauseWorkPlanConsent(plan, bridge)
      .catch(() => undefined)
      .then(() => {
        refreshInUse()
        requestFirstRunRepick()
      })
  }

  // The one switch changed: the plan rows' in-use lines follow, and the assistants re-pick.
  const consentChanged = () => {
    refreshInUse()
    requestFirstRunRepick()
  }

  // Manage opens T3's provider page for this Mac; Back returns to these rows (S3). The origin is read before the sheet closes.
  const manage = (row: AccountPlanRow) => {
    if (!bridge) {return}

    void openWorkPreferences('aiPlans', trip => bridge.openPlanConnect(row.plan, trip), onLeave)
  }

  return (
    <SettingsSection data-matrix-settings-section="subscriptions" title={copy.aiPlans}>
      {bridge?.readAccountConsent && <WorkAccountConsentMaster bridge={bridge} onChanged={consentChanged} />}
      {/* A read that failed says so once, above rows that then claim nothing. With Work off the shortcut above already says why. */}
      {read === 'unread' && work && !workSettingsBlocked(work) && (
        <SettingsRow
          className="atum-settings-row-quiet"
          control={
            <button
              className="ak-btn ak-btn--sm"
              onClick={() => {
                void loadAccountConnections()
                void loadFirstRunLabels(bridge)
              }}
              type="button"
            >
              {settings.tryAgain}
            </button>
          }
          data-atum-connections-unread
          role="status"
          title={settings.statusUnavailable}
        />
      )}
      {rows.map(({ row, use }) => (
        <SettingsRow
          control={
            use === 'ready' && inUse.has(row.plan) && bridge?.revokePlanConsent ? (
              <button
                className="ak-btn ak-btn--sm ak-btn--plain"
                data-atum-connection-action="stop-using"
                onClick={() => stopUsing(row.plan)}
                type="button"
              >
                {firstRun.stopUsing}
              </button>
            ) : use !== 'ready' ? (
              <button
                className="ak-btn ak-btn--sm"
                data-atum-connection-action="connect"
                disabled={use === 'signing_in'}
                onClick={() =>
                  openAccountConnect(row.plan, 'connect', {
                    origin: accountConnectOrigin('aiPlans'),
                    reconnect: row.state === 'needs_attention'
                  })
                }
                type="button"
              >
                {accountPlanAction(accountPlanSetup(row, labels?.[row.plan]), copy)}
              </button>
            ) : (row.here || labels?.[row.plan]?.state === 'ready') && bridge ? (
              <button className="ak-btn ak-btn--sm ak-btn--plain" data-atum-connection-action="manage" onClick={() => manage(row)} type="button">
                {copy.manage}
              </button>
            ) : undefined
          }
          data-atum-connection={row.plan}
          data-atum-connection-state={use === 'ready' && row.state === 'not_connected' ? 'connected' : row.state}
          data-atum-connection-use={use}
          help={
            use === 'ready' && inUse.has(row.plan)
              ? firstRun.inUse(labels?.[row.plan]?.label ?? ACCOUNT_PLAN_NAMES[row.plan])
              : use === 'signing_in'
                ? firstRun.finishInBrowser
                : accountPlanLine(row, copy, labels?.[row.plan], read)
          }
          key={row.plan}
          lead={<AccountPlanMark plan={row.plan} size="sm" />}
          title={ACCOUNT_PLAN_NAMES[row.plan]}
        />
      ))}
      <SettingsRow
        control={
          <button
            className={opencodeConnected ? 'ak-btn ak-btn--sm ak-btn--plain' : 'ak-btn ak-btn--sm'}
            data-atum-connection-action={opencodeConnected ? 'manage' : 'connect'}
            disabled={!opencode.bridge}
            onClick={() => setKeyDialog(opencodeConnected ? 'manage' : 'connect')}
            type="button"
          >
            {opencodeConnected ? copy.manage : copy.connect}
          </button>
        }
        data-atum-connection="opencode_go"
        data-atum-connection-state={opencodeConnected ? 'connected' : 'not_connected'}
        help={opencodeConnected ? copy.inCloud : opencodeRead && copy.notConnected}
        lead={<ProviderMark provider={{ id: 'opencode-go', label: 'OpenCode Go' }} size="sm" />}
        title="OpenCode Go"
      />
      {free && (
        <SettingsRow
          control={
            <div className="flex gap-2">
              {free.keyHash && (
                <button className="ak-btn ak-btn--sm ak-btn--plain"
                  onClick={() => void window.atumMatrix.openLink(`https://openrouter.ai/keys/${free.keyHash}`)}
                  type="button">
                  {copy.atumFree.manageKey}
                </button>
              )}
              {free.state === 'connected' && (
                <button className="ak-btn ak-btn--sm ak-btn--plain" disabled={freeBusy}
                  onClick={() => void disconnectFree()} type="button">
                  {copy.atumFree.disconnect}
                </button>
              )}
            </div>
          }
          data-atum-connection="openrouter_free"
          data-atum-connection-state={free.state}
          help={freeError ? copy.atumFree.disconnectFailed
            : free.state === 'connected' ? copy.atumFree.connectedHelp : copy.atumFree.disconnectedHelp}
          lead={<ProviderMark provider={{ id: 'openrouter', label: 'OpenRouter' }} size="sm" />}
          title="Atum Free"
        />
      )}
      <SettingsRow
        control={
          <Switch
            aria-label={firstRun.autoTitle}
            checked={automatic}
            data-atum-first-run-auto
            onCheckedChange={on => {
              setFirstRunAutoEnabled(on)

              if (on) {
                requestFirstRunRepick()
              }
            }}
          />
        }
        data-atum-connection-preference="automatic"
        help={firstRun.autoLine}
        title={firstRun.autoTitle}
      />
      <LocalPlanRows bridge={bridge} key={scopeKey} manageLabel={copy.manage} onLeave={onLeave} />
      <ProviderUpdatesRow bridge={bridge} />
      {keyDialog === 'connect' && (
        <SubscriptionConnectDialog
          onClose={() => setKeyDialog(null)}
          onConnected={() => void opencode.reload()}
          open
          provider="opencode-go"
        />
      )}
      {keyDialog === 'manage' && (
        <SubscriptionManageDialog
          onChanged={() => void opencode.reload()}
          onClose={() => setKeyDialog(null)}
          onReconnect={() => setKeyDialog('connect')}
          open
        />
      )}
    </SettingsSection>
  )
}

/**
 * Data and tools every assistant has by default: your chats (always on) and the home hubs the account has set up. One row each,
 * no switch: there is nothing to admit per assistant.
 */
export function AccountToolsSection() {
  const { locale } = useI18n()
  const copy = connectionsCopy(locale)
  const view = useStore($accountConnections)
  const rows = accountToolRows(view)

  return (
    <SettingsSection data-matrix-settings-section="data-and-tools" title={copy.dataAndTools}>
      {rows.map(row =>
        row.id === 'owner_chats' ? (
          <SettingsRow
            data-atum-connection="owner_chats"
            help={copy.ownerChats.line}
            key={row.id}
            lead={<Messages className="size-4" />}
            title={copy.ownerChats.title}
          />
        ) : (
          <SettingsRow
            control={row.status === 'connected' ? undefined : <SettingsStatus>{copy.notConnected}</SettingsStatus>}
            data-atum-connection={row.id}
            help={copy.homeTools.line}
            key={row.id}
            lead={<Home className="size-4" />}
            title={homeHubName(row.id)}
          />
        )
      )}
    </SettingsSection>
  )
}
