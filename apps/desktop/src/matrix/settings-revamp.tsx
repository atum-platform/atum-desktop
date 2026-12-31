import { useStore } from '@nanostores/react'
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react'

import { AccountSubscriptionsSection, AccountToolsSection } from '@/app/connections/connections-section'
import { $accountConnections } from '@/app/connections/store'
import { accountPlanMacCount } from '@/app/connections/view'
import { deviceSettingsCopy } from '@/app/settings/device-settings-copy'
import { macPriorityCopy } from '@/app/settings/mac-priority-copy'
import { MacPrioritySection } from '@/app/settings/mac-priority-section'
import { macPriorityBridge } from '@/app/settings/mac-priority-store'
import { openWorkPreferences, workSettingsBlocked } from '@/app/work/settings-navigation'
import { $work } from '@/app/work/store'
import { MatrixWorkSettings } from '@/app/work/work-settings'
import { StatusDot } from '@/components/status-dot'
import { Button } from '@/components/ui/button'
import { NoticeBand } from '@/components/ui/error-state'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { type Locale, useI18n } from '@/i18n'
import {
  Bell,
  Briefcase,
  ChevronLeft,
  ChevronRight,
  Compass,
  CreditCard,
  Folder,
  HelpCircle,
  Laptop,
  MessageCircle,
  Plug,
  ShieldLock,
  SlidersHorizontal,
  Sun,
  UserCircle,
  Users,
  Wrench
} from '@/lib/icons'
import { cn } from '@/lib/utils'

import { AGENT_HOMES_CLOUD_ONLY } from '../../shared/agent-home-cloud-only'
import type { MatrixSnapshot } from '../../shared/matrix'
import type { MatrixOwnerLocationView } from '../../shared/matrix-owner-location'
import type { MatrixPageId } from '../../shared/matrix-pages'

import { isNativeMatrixAgentRuntime } from './agent-desk-model'
import { agentStatus } from './agent-roster'
import { AppBotSettings } from './app-bots/settings'
import { MatrixAppleMacSettings } from './apple-mac-settings'
import { openAssistantCard } from './assistant-card/store'
import { AssistantMcpSettings } from './assistant-mcp-settings'
import { MatrixBrowserImportSettings } from './browser-import-settings'
import { MatrixCloudDeviceSettings } from './cloud-device-settings'
import { useMatrixCopy } from './copy'
import { $matrixFeedbackOpen, MatrixDesktopSettings, MatrixReportingSettings, MatrixUpdateSettings } from './desktop-settings'
import { MatrixDisplaySettings, MatrixNotificationSettings, useMatrixDisplaySetting } from './display-settings'
import { AssistantRepair, DomainIdentity } from './domain'
import { MatrixDriveSyncSettings } from './drive-sync-pill'
import { FounderContactUs } from './founder/contact-us'
import { accountUsesAtumFree, MatrixGoogleConnectionSettings } from './google-connection-settings'
import { IgnoredPeople } from './ignored-people'
import { InvitePrivacySetting } from './invite-privacy-settings'
import { MatrixKeepAwakeSettings } from './keep-awake-settings'
import { MatrixKnowledgeSourcesSettings } from './knowledge-sources-settings'
import { MatrixLanguageSettings } from './language'
import { MatrixDeleteAccount, MatrixLegalSettings } from './legal-settings'
import { MatrixLoginStartupSettings } from './login-startup-settings'
import { MatrixYourMacsSettings } from './mac-reach-rows'
import { MatrixNotificationPolicySettings } from './notification-policy-settings'
import { MatrixPermissionsSettings } from './permissions-settings'
import { MatrixProfileAvatar } from './profile-avatar'
import { accountTone, OwnAvatar, ownHandleLine, useOwnName } from './rail-account'
import { primaryAgent } from './room-agent'
import { matrixRosterAgentName } from './roster-model'
import { DevicesPanel, RecoveryKeyPanel } from './security-panel'
import { useMatrixSettingsCopy } from './settings-copy'
import {
  type MatrixSettingsPane,
  resolveSettingsSection,
  SETTINGS_INDEX,
  settingsGroupOf,
  type SettingsSectionId
} from './settings-index'
import { useSettingsIndexCopy } from './settings-index-copy'
import { $settingsAssistantMcp, $settingsAssistantSubject, requestMatrixSettings } from './settings-requests'
import { SettingsLinkRow, SettingsRow, SettingsSection, SettingsStatus } from './settings-row'
import {
  ChatSettingsSection,
  DriveSettingsSection,
  LinkRowWithHelp,
  SettingsControl,
  StoreSettingsSection,
  TeamSpaceSettingsSection,
  WorkSettingsSection
} from './settings-screens'
import { $matrixSignOutOpen } from './sign-out'
import { MatrixProtonsPane } from './store/protons-pane'
import { useSubscriptionsBridge } from './subscriptions'
import { teamSpaceAccountKey } from './team-space/keys'
import { VideoConsentSettings } from './video-consent-settings'
import { workplacePageText } from './workplace'
import { workplaceDeveloperPages } from './workplace-nav'

export type { MatrixSettingsPane, SettingsSectionId } from './settings-index'

/** The section a pane id opens: new ids as they are, older ids by their alias (settings-index.ts). */
export function normalizeMatrixSettingsPane(pane: MatrixSettingsPane): SettingsSectionId {
  return resolveSettingsSection(pane)
}

export function settingsLocalRuntimeControlsShown(
  cloudOnly: boolean = AGENT_HOMES_CLOUD_ONLY
): boolean {
  return !cloudOnly
}

/** One glyph per section, as the approved mockups draw the index (2026-11-27). */
const ICONS: Record<SettingsSectionId, ReactNode> = {
  general: <SlidersHorizontal />,
  account: <UserCircle />,
  appearance: <Sun />,
  notifications: <Bell />,
  connections: <Plug />,
  devices: <Laptop />,
  privacy: <ShieldLock />,
  billing: <CreditCard />,
  help: <HelpCircle />,
  advanced: <Wrench />,
  chat: <MessageCircle />,
  work: <Briefcase />,
  teamSpace: <Users />,
  drive: <Folder />,
  store: <Compass />
}

/** The full index: App, then Screens, each with a visible label (mockup st-01). */
export function SettingsRevampNavigation({
  current,
  onSelect
}: {
  current: SettingsSectionId
  onSelect(section: SettingsSectionId): void
}) {
  const copy = useSettingsIndexCopy()

  return (
    <nav aria-label={copy.title} className="atum-settings-nav">
      <p aria-hidden className="atum-settings-nav-title">
        {copy.title}
      </p>
      {SETTINGS_INDEX.map(group => (
        <div aria-labelledby={`atum-settings-group-${group.id}`} className="atum-settings-nav-group" key={group.id} role="group">
          <p className="atum-settings-nav-label" id={`atum-settings-group-${group.id}`}>
            {copy.groups[group.id]}
          </p>
          {group.sections.map(section => (
            <button
              aria-current={current === section ? 'page' : undefined}
              className="atum-settings-nav-row"
              data-matrix-settings-pane={section}
              key={section}
              onClick={() => onSelect(section)}
              type="button"
            >
              <span aria-hidden className="atum-settings-nav-icon">
                {ICONS[section]}
              </span>
              <span className="truncate">{copy.sections[section]}</span>
            </button>
          ))}
        </div>
      ))}
    </nav>
  )
}

function ThisDeviceStatus({ fail, snapshot }: { fail(): void; snapshot: MatrixSnapshot }) {
  const copy = useMatrixCopy()
  const { locale, t } = useI18n()
  const tone = accountTone(snapshot.state)

  const status =
    snapshot.state === 'ready'
      ? copy.ready
      : snapshot.state === 'offline'
        ? copy.offline
        : snapshot.state === 'error'
          ? t.matrixShell.accountDisconnected
          : copy.connecting

  return (
    <SettingsSection title={deviceSettingsCopy(locale).chatConnection}>
      <SettingsRow
        control={
          <>
            <SettingsStatus role="status">
              {tone && <StatusDot tone={tone} />}
              {status}
            </SettingsStatus>
            {(snapshot.state === 'offline' || snapshot.state === 'error') && (
              <Button onClick={() => void window.atumMatrix.retry().catch(fail)} size="sm" variant="secondary">
                {copy.retry}
              </Button>
            )}
          </>
        }
        title={copy.thisMac}
      />
      {snapshot.identity && (
        <details data-matrix-technical-details>
          <summary className="text-(--atum-ink-muted)">{copy.technicalDetails}</summary>
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 text-(length:--atum-t-caption)">
            <dt className="text-(--atum-ink-muted)">{copy.userId}</dt>
            <dd className="truncate select-text">{snapshot.identity.userId}</dd>
            <dt className="text-(--atum-ink-muted)">{copy.deviceId}</dt>
            <dd className="truncate select-text">{snapshot.identity.deviceId}</dd>
          </dl>
        </details>
      )}
    </SettingsSection>
  )
}

function AssistantRows({ onClose, snapshot }: { onClose(): void; snapshot: MatrixSnapshot }) {
  const copy = useMatrixSettingsCopy()
  const { t } = useI18n()
  const agents = snapshot.agents ?? []

  if (!agents.length) {
    return <SettingsRow className="atum-settings-row-quiet" role="status" title={copy.assistantsEmpty} />
  }

  return agents.map(agent => {
    const name = matrixRosterAgentName(agent, t.matrixShell.assistantName)

    const role = agent.isDefault ? copy.mainAssistant : agent.title

    const state = agent.ready
      ? undefined
      : agentStatus(agent) === 'agentUnavailable'
        ? copy.assistantNeedsYou
        : copy.assistantPreparing

    return (
      <button
        aria-label={`${copy.openAssistant}: ${name}`}
        className="atum-settings-row atum-settings-link atum-settings-assistant-row"
        data-matrix-settings-assistant={agent.principal}
        key={agent.principal}
        onClick={() => {
          onClose()
          // Let Settings restore its opener before the next sheet takes focus.
          requestAnimationFrame(() => openAssistantCard({ kind: 'agent', principal: agent.principal }))
        }}
        type="button"
      >
        <MatrixProfileAvatar
          avatarUrl={agent.avatarUrl}
          brand={agent.isDefault}
          className="atum-settings-assistant-avatar size-9 shrink-0 text-sm"
          id={agent.userId}
          mark={agent.mark}
          name={name}
          profile={agent.profile}
          scopeKey={`${snapshot.petScope ?? ''}/${agent.principal}`}
          target={{ kind: 'agent', principal: agent.principal }}
        />
        <span className="atum-settings-row-text">
          <span className="atum-settings-row-title">{name}</span>
          <span className="atum-settings-row-help">{[role, state].filter(Boolean).join(' · ')}</span>
        </span>
        <span aria-hidden className="atum-settings-chevron">
          ›
        </span>
      </button>
    )
  })
}

/** Who you are: your profile and public handle. The wallet moved to Billing & Protons. */
function AccountPane({ onEditProfile, snapshot }: { onEditProfile?(): void; snapshot: MatrixSnapshot }) {
  const copy = useMatrixSettingsCopy()
  const own = useOwnName(snapshot)
  const handleLine = ownHandleLine(own)

  return (
    <div data-matrix-settings-destination="account">
      <SettingsControl id="profile">
        <SettingsSection>
          <div className="ak-row atum-settings-row atum-settings-profile" data-matrix-settings-identity>
            <OwnAvatar className="ak-avatar ak-avatar--lg" snapshot={snapshot} />
            <span className="atum-settings-row-text">
              <span className="ak-notice-title block truncate">{own.name}</span>
              {handleLine && <span className="atum-settings-row-help truncate">{handleLine}</span>}
            </span>
            {onEditProfile && snapshot.state === 'ready' && (
              <Button onClick={onEditProfile} size="sm" variant="secondary">
                {copy.editProfile}
              </Button>
            )}
          </div>
        </SettingsSection>
      </SettingsControl>
    </div>
  )
}

/** Signing out and leaving: always the last thing on the Account page (Atum Kit board), below
 * every section folded into it. */
function AccountActions({ onClose, snapshot }: { onClose(): void; snapshot: MatrixSnapshot }) {
  const matrix = useMatrixCopy()

  return (
    <div className="flex items-center gap-(--ak-s2) pt-(--ak-s5)" data-matrix-settings-account-actions>
      <SettingsControl id="sign-out">
      <Button
        data-matrix-settings-sign-out
        onClick={() => {
          onClose()
          $matrixSignOutOpen.set(true)
        }}
        size="sm"
        variant="secondary"
      >
        {matrix.signOut}
      </Button>
      </SettingsControl>
      <SettingsControl id="delete-account">
        <MatrixDeleteAccount snapshot={snapshot} />
      </SettingsControl>
    </div>
  )
}

/**
 * Devices & Macs › Permissions (mockup st-05): one row that opens this Mac's macOS permission list in place. A link that
 * names it (`macPermissions`, a permission repair elsewhere) opens it already unfolded. Each permission keeps its own one
 * action, which only opens System Settings.
 */
function MacPermissionsDisclosure({ initiallyOpen }: { initiallyOpen: boolean }) {
  const index = useSettingsIndexCopy()
  const [open, setOpen] = useState(initiallyOpen)

  useEffect(() => {
    if (initiallyOpen) {
      setOpen(true)
    }
  }, [initiallyOpen])

  return (
    <>
      <SettingsSection title={index.permissions}>
        <button
          aria-expanded={open}
          className="ak-row atum-settings-row atum-settings-link"
          data-matrix-mac-permissions-toggle
          onClick={() => setOpen(value => !value)}
          type="button"
        >
          <span className="atum-settings-row-text">
            <span className="atum-settings-row-title">{index.macPermissions}</span>
          </span>
          <ChevronRight aria-hidden className={cn('atum-settings-chevron transition-transform', open && 'rotate-90')} />
        </button>
      </SettingsSection>
      {open && <MatrixPermissionsSettings active />}
    </>
  )
}

/**
 * This Mac: whether it is connected, whether it stays available to your assistants, your other
 * Macs (moved here from Connections in slice 2: machine availability serves every assistant),
 * what assistants may do on it, and what macOS allows. Signed-in Matrix sessions are a matter of
 * trust, so they live in Privacy & security beside the recovery key.
 */
function DevicesPane({ fail, row, snapshot }: { fail(): void; row?: string; snapshot: MatrixSnapshot }) {
  const copy = useMatrixSettingsCopy()

  return (
    <div data-matrix-settings-destination="devices">
      <SettingsControl id="this-mac">
        <ThisDeviceStatus fail={fail} snapshot={snapshot} />
      </SettingsControl>
      {/* Work on this Mac lives here so its switch stays reachable after Work leaves the rail (mockup st-05). */}
      <SettingsControl id="work-on-this-mac">
        <MatrixWorkSettings />
      </SettingsControl>
      <SettingsControl id="your-macs">
        <MatrixYourMacsSettings key={`your-macs:${snapshot.petScope ?? snapshot.identity?.userId ?? 'none'}`} />
      </SettingsControl>
      <SettingsControl id="mac-priority">
        <MacPrioritySection key={`mac-priority:${snapshot.identity?.userId ?? 'none'}:${snapshot.identity?.deviceId ?? 'none'}`} />
      </SettingsControl>
      <SettingsControl id="keep-awake">
        <SettingsSection title={copy.availability}>
          <MatrixKeepAwakeSettings />
        </SettingsSection>
      </SettingsControl>
      <SettingsControl id="mac-permissions">
        <MacPermissionsDisclosure initiallyOpen={row === 'mac-permissions'} />
      </SettingsControl>
      <SettingsControl id="cloud-device">
        <MatrixCloudDeviceSettings
          key={`cloud-device:${snapshot.identity?.userId ?? 'none'}:${snapshot.identity?.deviceId ?? 'none'}`}
        />
      </SettingsControl>
    </div>
  )
}

/**
 * Account Connections (owner 11-23, plan C4; slice 2 order, mockup st-03): AI plans (every plan, the OpenCode Go key and the
 * automatic pick), then Apps & data (the data and tools every assistant has, Google, video consent, the browser import,
 * apps), then Knowledge sources. Your Macs moved to Devices & Macs. Connected means every assistant and every feature can use
 * it; there is no per-assistant list anywhere.
 */
function ConnectionsPane({ fail, onClose, onSelect, snapshot }: {
  fail(): void
  onClose(): void
  onSelect(pane: MatrixSettingsPane): void
  snapshot: MatrixSnapshot
}) {
  const copy = useMatrixSettingsCopy()
  const index = useSettingsIndexCopy()
  const { locale } = useI18n()
  const projection = useStore($work)
  const work = window.atumMatrix?.work
  const open = work?.openSettings
  // The order only means something once a second Mac holds a plan; until then it stays in Devices & Macs.
  const severalMacs = accountPlanMacCount(useStore($accountConnections)) > 1
  const priority = severalMacs && macPriorityBridge(work)
  const subscriptionsBridge = useSubscriptionsBridge()
  const scopeKey = snapshot.identity ? `${snapshot.identity.userId}:${snapshot.identity.deviceId}` : 'signed-out'

  return (
    <div data-matrix-settings-destination="connections">
      <SettingsControl id="plans">
        {((projection && open) || priority) && (
          <SettingsSection>
            {projection && open && (
              <LinkRowWithHelp
                data-matrix-settings-work-page="providers"
                help={index.connectionsProvidersHelp[projection.view === 'off' || projection.view === 'unavailable' ? projection.view : 'ready']}
                onClick={() => {
                  if (workSettingsBlocked(projection)) {
                    onSelect('workOnThisMac')

                    return
                  }

                  void openWorkPreferences('aiPlans', trip => open('providers', { trip }), onClose, fail)
                }}
                title={index.connectionsProviders}
              />
            )}
            {priority && (
              <SettingsLinkRow data-matrix-settings-link="mac-priority" onClick={() => onSelect('macPriority')}>
                {macPriorityCopy(locale).section_title}
              </SettingsLinkRow>
            )}
          </SettingsSection>
        )}
        <AccountSubscriptionsSection onLeave={onClose} scopeKey={scopeKey} />
      </SettingsControl>
      <SettingsControl id="tools">
        <AccountToolsSection />
      </SettingsControl>
      <SettingsControl id="google">
        {snapshot.identity ? (
          <MatrixGoogleConnectionSettings
            active={snapshot.state === 'ready'}
            assistant={snapshot.googleAssistant}
            identity={snapshot.identity}
            key={`google:${snapshot.identity.userId}:${snapshot.identity.deviceId}`}
            usesAtumFree={accountUsesAtumFree(snapshot.agents)}
          />
        ) : (
          <SettingsSection title={copy.google}>
            <SettingsRow className="atum-settings-row-quiet" role="status" title={copy.notAvailableYet} />
          </SettingsSection>
        )}
      </SettingsControl>
      <SettingsControl id="apple-mac">
        {/* Calendar, Reminders, Contacts, Notes and Mail on this Mac, beside Google's (Slice 2B). Absent off a Mac. */}
        {snapshot.identity && (
          <MatrixAppleMacSettings key={`apple-mac:${snapshot.identity.userId}:${snapshot.identity.deviceId}`} />
        )}
      </SettingsControl>
      <SettingsControl id="drive-sync">
        {/* Owner Decision #7: the calm Atum Drive & memory summary, from the Drive view the app already has. */}
        {snapshot.identity && <MatrixDriveSyncSettings key={`drive-sync:${scopeKey}`} />}
      </SettingsControl>
      <SettingsControl id="video-consent">
        <VideoConsentSettings bridge={subscriptionsBridge} scopeKey={scopeKey} />
      </SettingsControl>
      <SettingsControl id="browser-import">
        {snapshot.identity && (
          <MatrixBrowserImportSettings
            key={`browser-import:${snapshot.identity.userId}:${snapshot.identity.deviceId}`}
            snapshot={snapshot}
          />
        )}
      </SettingsControl>
      <SettingsControl id="apps">
        <SettingsSection title={copy.apps}>
          <AppBotSettings snapshot={snapshot} />
        </SettingsSection>
      </SettingsControl>
      <SettingsControl id="knowledge-sources">
        <MatrixKnowledgeSourcesSettings
          // Account-wide: the open chat or assistant never remounts (or re-fences) these switches.
          key={`knowledge-sources:${snapshot.petScope ?? snapshot.identity?.userId ?? 'none'}`}
          withMacs={false}
        />
      </SettingsControl>
    </div>
  )
}

function ActivitySetting({ snapshot }: { snapshot: MatrixSnapshot }) {
  const copy = useMatrixSettingsCopy()
  const setting = useMatrixDisplaySetting(snapshot, 'shareActivity')
  const value = snapshot.displayPreferences?.shareActivity?.value

  return (
    <SettingsSection title={copy.activity}>
      {snapshot.identity && snapshot.displayPreferences?.shareActivity ? (
        <div className="atum-settings-item">
          <SettingsRow
            control={
              <Switch
                aria-label={copy.shareActivity}
                checked={value ?? true}
                disabled={setting.disabled}
                onCheckedChange={next => void setting.change(next)}
              />
            }
            help={copy.shareActivityHelp}
            title={copy.shareActivity}
          />
          {(setting.notice || setting.readonly) && (
            <NoticeBand role="status" tone="notice">
              {setting.notice ? setting.copy[setting.notice] : setting.copy.readonly}
            </NoticeBand>
          )}
        </div>
      ) : (
        <SettingsRow className="atum-settings-row-quiet" role="status" title={copy.notAvailableYet} />
      )}
    </SettingsSection>
  )
}

/**
 * 0333: one row and one switch for the owner's coarse location. The platform stores the city,
 * region and country from the owner's own authenticated connection; this Mac only reads it back
 * and turns reporting off. Off clears the value at the platform, and assistants fall back to the
 * time zone. No modal and no consent wall: the row starts on, and one tap is the whole off switch.
 * An older host without the bridge shows no row at all.
 */
const ownerLocationCopy: Record<Locale, {
  title: string
  on: (place: string) => string
  onNoPlace: string
  off: string
  failed: string
}> = {
  en: {
    title: 'Approximate location',
    on: place => `Around ${place}. Used to make answers fit your day.`,
    onNoPlace: 'On. Your next visit sets it from your connection.',
    off: 'Off. Assistants use your time zone only.',
    failed: 'Couldn’t read your location setting.'
  },
  vi: {
    title: 'Vị trí gần đúng',
    on: place => `Ở ${place}. Dùng để câu trả lời hợp với ngày của bạn.`,
    onNoPlace: 'Đang bật. Lần truy cập tiếp theo sẽ đặt vị trí từ kết nối của bạn.',
    off: 'Đang tắt. Trợ lý chỉ dùng múi giờ của bạn.',
    failed: 'Không đọc được cài đặt vị trí.'
  },
  zh: {
    title: '大致位置',
    on: place => `在${place}附近。用于让回答更贴合你的一天。`,
    onNoPlace: '已开启。下次连接时会根据你的网络设置位置。',
    off: '已关闭。助手只使用你的时区。',
    failed: '无法读取位置设置。'
  },
  'zh-hant': {
    title: '大致位置',
    on: place => `在${place}附近。用於讓回答更貼近你的一天。`,
    onNoPlace: '已開啟。下次連線時會根據你的網路設定位置。',
    off: '已關閉。助理只使用你的時區。',
    failed: '無法讀取位置設定。'
  },
  ja: {
    title: 'おおよその位置',
    on: place => `${place} 周辺。一日に合った回答のために使います。`,
    onNoPlace: 'オンです。次回の接続時に位置が設定されます。',
    off: 'オフです。アシスタントはタイムゾーンだけを使います。',
    failed: '位置設定を読み取れませんでした。'
  }
}

function ownerLocationPlace(view: MatrixOwnerLocationView, locale: Locale): string {
  const country = view.country
  let countryName = country

  if (country) {
    // The owner's UI language names the country: Vietnamese reads "Việt Nam", not "Vietnam".
    try { countryName = new Intl.DisplayNames([locale], { type: 'region' }).of(country) ?? country } catch { countryName = country }
  }

  return [view.city ?? view.region, countryName].filter(Boolean).join(', ')
}

function OwnerLocationSetting() {
  const { locale } = useI18n()
  const bridge = window.atumMatrix?.ownerLocation
  const copy = ownerLocationCopy[locale] ?? ownerLocationCopy.en
  const [view, setView] = useState<MatrixOwnerLocationView | null>(null)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    if (!bridge) {
      return
    }

    let live = true

    void bridge.read().then(
      next => {
        if (live) {
          setView(next)
        }
      },
      () => {
        if (live) {
          setFailed(true)
        }
      }
    )

    return () => { live = false }
  }, [bridge])

  if (!bridge) {
    return null
  }

  const place = view ? ownerLocationPlace(view, locale) : ''

  const help = failed
    ? copy.failed
    : !view ? undefined : view.enabled ? (place ? copy.on(place) : copy.onNoPlace) : copy.off

  const change = (next: boolean) => {
    if (!view || busy) {
      return
    }

    setBusy(true)
    setFailed(false)
    void bridge.setEnabled(next).then(
      value => { setView(value); setBusy(false) },
      () => { setBusy(false); setFailed(true) }
    )
  }

  return (
    <SettingsSection title={copy.title}>
      <SettingsRow
        control={
          <Switch
            aria-busy={view ? undefined : true}
            aria-label={copy.title}
            // Until the platform read lands the switch is disabled and must not claim "on".
            checked={view ? view.enabled : false}
            disabled={!view || busy}
            onCheckedChange={next => void change(next)}
          />
        }
        help={help}
        title={copy.title}
      />
    </SettingsSection>
  )
}

const peopleDiscoveryCopy: Record<Locale, { title: string; help: string; failed: string }> = {
  en: { title: 'Let people find me by name and email', help: 'People can find you to start a chat.', failed: 'Couldn’t update this setting.' },
  vi: { title: 'Cho phép tìm tôi bằng tên và email', help: 'Mọi người có thể tìm bạn để bắt đầu trò chuyện.', failed: 'Không cập nhật được cài đặt này.' },
  ja: { title: '名前とメールで自分を見つけられるようにする', help: 'ほかの人があなたを見つけてチャットを始められます。', failed: 'この設定を更新できませんでした。' },
  zh: { title: '允许他人通过姓名和邮箱找到我', help: '其他人可以找到你并发起聊天。', failed: '无法更新此设置。' },
  'zh-hant': { title: '允許他人透過姓名和電子郵件找到我', help: '其他人可以找到你並開始聊天。', failed: '無法更新此設定。' }
}

function PeopleDiscoverySetting() {
  const { locale } = useI18n()
  const copy = peopleDiscoveryCopy[locale] ?? peopleDiscoveryCopy.en
  const bridge = window.atumMatrix?.people
  const [enabled, setEnabled] = useState<boolean | null>(null)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    if (!bridge) {
      return
    }

    let live = true
    void bridge.privacy().then(result => {
      if (!live) {
        return
      }

      if (result.ok) {
        setEnabled(result.enabled)
      } else {
        setFailed(true)
      }
    }, () => {
      if (live) {
        setFailed(true)
      }
    })

    return () => { live = false }
  }, [bridge])

  if (!bridge) {
    return null
  }

  const change = (next: boolean) => {
    if (enabled === null || busy) {
      return
    }

    const previous = enabled
    setEnabled(next)
    setBusy(true)
    setFailed(false)
    void bridge.setPrivacy(next).then(result => {
      if (result.ok) {
        setEnabled(result.enabled)
      } else {
        setEnabled(previous)
        setFailed(true)
      }

      setBusy(false)
    }, () => {
      setEnabled(previous)
      setBusy(false)
      setFailed(true)
    })
  }

  return (
    <SettingsSection>
      <SettingsRow
        control={<Switch aria-label={copy.title} checked={enabled ?? false} disabled={enabled === null || busy}
          onCheckedChange={change} />}
        help={failed ? copy.failed : copy.help}
        title={copy.title}
      />
    </SettingsSection>
  )
}

/**
 * Privacy & security, folded into Account. Your devices first (Atum Kit board: Account ›
 * Devices), then what is true for everyone: where chats are kept and that end-to-end
 * encryption is opt-in per chat (0.20: chats are plain by default), what Atum remembers, what
 * others see, the owner's coarse location, and the people you ignore. The recovery key comes
 * last, for the chats a person chooses to encrypt: the owner's decision is that nobody is asked
 * to keep a key for messages that are not encrypted. It and the devices lead only while this
 * Mac cannot open the assistant until the key is entered (`recovery_required`), the one time
 * the recovery and device-review links need them in view. The groups are keyed, so moving one
 * never remounts a panel in the middle of a step.
 */
function PrivacyPane({ snapshot }: { snapshot: MatrixSnapshot }) {
  const copy = useMatrixSettingsCopy()
  const unlock = snapshot.readiness?.code === 'recovery_required'

  const recovery = snapshot.identity ? (
    <SettingsControl id="recovery-key" key="recovery">
      <SettingsSection help={copy.recoveryHelp} title={copy.encryptedMessages}>
        <RecoveryKeyPanel key={`recovery:${snapshot.identity.userId}:${snapshot.identity.deviceId}`} snapshot={snapshot} />
      </SettingsSection>
    </SettingsControl>
  ) : null

  // Your devices come first, right under how Atum answers (Atum Kit board: Account › Devices).
  const devices = (
    <SettingsControl id="signed-in-devices" key="devices">
      {snapshot.identity ? (
        <DevicesPanel key={`devices:${snapshot.identity.userId}:${snapshot.identity.deviceId}`} snapshot={snapshot} />
      ) : (
        <SettingsSection title={copy.otherDevices}>
          <SettingsRow className="atum-settings-row-quiet" role="status" title={copy.notAvailableYet} />
        </SettingsSection>
      )}
    </SettingsControl>
  )

  const everyone = [
    <SettingsControl id="people-discovery" key="people-discovery">
      <PeopleDiscoverySetting />
    </SettingsControl>,
    <SettingsControl id="invite-privacy" key="invite-privacy">
      <InvitePrivacySetting
        key={`invite-privacy:${snapshot.identity?.userId ?? 'signed-out'}:${snapshot.identity?.deviceId ?? ''}`}
        snapshot={snapshot}
      />
    </SettingsControl>,
    <SettingsControl id="chats-stored" key="chats">
      <SettingsSection foot={copy.encryptionDetail} title={copy.chats}>
        <SettingsRow help={copy.chatsStoredHelp} title={copy.chatsStored} />
      </SettingsSection>
    </SettingsControl>,
    <OwnerLocationSetting key="location" />,
    // Memory is not a setting yet: one honest row and the disclosure, never a switch or a
    // "Forget" button that does nothing.
    <SettingsControl id="memory" key="memory">
      <SettingsSection foot={copy.memoryDisclosure} title={copy.memory}>
        <SettingsRow
          className="atum-settings-row-quiet"
          control={<SettingsStatus>{copy.notAvailableYet}</SettingsStatus>}
          help={copy.remembersHelp}
          role="status"
          title={copy.remembers}
        />
      </SettingsSection>
    </SettingsControl>,
    <SettingsControl id="activity" key="activity">
      <ActivitySetting snapshot={snapshot} />
    </SettingsControl>,
    // Diagnostic consent (slice 2): an opted-out install shows off here and stays off until changed here.
    <SettingsControl id="reporting" key="reporting">
      <MatrixReportingSettings />
    </SettingsControl>,
    snapshot.identity ? (
      <SettingsControl id="ignored-people" key="ignored">
        <IgnoredPeople snapshot={snapshot} />
      </SettingsControl>
    ) : null
  ]

  return (
    <div data-matrix-settings-destination="privacy">
      {unlock ? [recovery, devices, ...everyone] : [devices, ...everyone, recovery]}
    </div>
  )
}

/** General (mockup st-02 + owner amendment): the version and its update first (desktop #162), language, then this Mac's startup. */
function GeneralPane({ snapshot }: { snapshot: MatrixSnapshot }) {
  const index = useSettingsIndexCopy()

  return (
    <div data-matrix-settings-destination="general">
      <SettingsControl id="update">
        <MatrixUpdateSettings />
      </SettingsControl>
      <SettingsControl id="language">
        <SettingsSection title={index.language}>
          <SettingsRow control={<MatrixLanguageSettings quiet snapshot={snapshot} />} title={index.appLanguage} />
        </SettingsSection>
      </SettingsControl>
      <SettingsControl id="login-startup">
        <SettingsSection title={index.onThisMac}>
          <MatrixLoginStartupSettings />
        </SettingsSection>
      </SettingsControl>
    </div>
  )
}

/** Appearance: System, Light or Dark, and text size. */
function AppearancePane({ snapshot }: { snapshot: MatrixSnapshot }) {
  const settings = useMatrixSettingsCopy()

  return (
    <div data-matrix-settings-destination="appearance">
      <SettingsControl id="display">
        <SettingsSection title={settings.look}>
          <MatrixDisplaySettings snapshot={snapshot} />
        </SettingsSection>
      </SettingsControl>
    </div>
  )
}

/** Notifications: delivery and sound, then what reaches you and quiet hours. A chat's own mute stays in that chat. */
function NotificationsPane({ snapshot }: { snapshot: MatrixSnapshot }) {
  const settings = useMatrixSettingsCopy()

  return (
    <div data-matrix-settings-destination="notifications">
      <SettingsSection title={settings.notifications}>
        <SettingsControl id="notifications">
          <MatrixNotificationSettings snapshot={snapshot} />
        </SettingsControl>
        <SettingsControl id="notification-policy">
          <MatrixNotificationPolicySettings
            key={`${snapshot.identity?.userId ?? 'signed-out'}:${snapshot.identity?.deviceId ?? ''}`}
            snapshot={snapshot}
          />
        </SettingsControl>
      </SettingsSection>
    </div>
  )
}

/** Help: reaching a person, feedback, the fine print. The version lives in General; sharing usage in Privacy › Reporting. */
function HelpPane({ onClose, snapshot }: { onClose(): void; snapshot: MatrixSnapshot }) {
  return (
    <div data-matrix-settings-destination="help">
      <SettingsControl id="feedback">
        <MatrixDesktopSettings
          onOpenFeedback={() => {
            onClose()
            $matrixFeedbackOpen.set(true)
          }}
        />
      </SettingsControl>
      <SettingsControl id="contact">
        {snapshot.identity && <FounderContactUs onClose={onClose} snapshot={snapshot} />}
      </SettingsControl>
      <SettingsControl id="legal">
        <MatrixLegalSettings />
      </SettingsControl>
    </div>
  )
}

function ProtonsPane({ protons }: { protons?: React.ComponentProps<typeof MatrixProtonsPane> }) {
  const copy = useMatrixSettingsCopy()

  return protons ? (
    <div data-matrix-settings-destination="billing">
      <SettingsControl id="wallet">
        <MatrixProtonsPane {...protons} />
      </SettingsControl>
    </div>
  ) : (
    <div data-matrix-settings-destination="billing" data-settings-control="wallet">
      <SettingsSection>
        <SettingsRow
          className="atum-settings-row-quiet"
          help={copy.walletUnavailableHelp}
          role="status"
          title={copy.walletUnavailable}
        />
      </SettingsSection>
    </div>
  )
}

const ADVANCED_SELECT =
  '-me-2 h-7 w-auto min-w-0 gap-1 border-transparent! bg-transparent! px-2 text-(--atum-ink) shadow-none! hover:bg-(--atum-hover)! data-[state=open]:bg-(--atum-hover)!'

/**
 * The old Advanced pane also owned keep-awake. That control now has one home in
 * Devices, so the revamp composes the remaining existing strict-trust and native page
 * handlers here instead of mounting a second live switch.
 */
function AdvancedTools({
  children,
  cloudOnly,
  onOpenPage,
  snapshot
}: {
  children: ReactNode
  cloudOnly?: boolean
  onOpenPage?(page: MatrixPageId, agentPrincipal: string): void
  snapshot: MatrixSnapshot
}) {
  const copy = useMatrixSettingsCopy()
  const index = useSettingsIndexCopy()
  const { locale, t } = useI18n()
  const agents = snapshot.agents ?? []
  // A cloud assistant's own Hermes (S2 host runtime) has its MCP servers managed here, through main (agent-mcp.ts).
  const mcpBridge = window.atumMatrix?.agentMcp

  const mcpAgents = useMemo(
    () => (mcpBridge ? (snapshot.agents ?? []).filter(agent => isNativeMatrixAgentRuntime(agent.runtime)) : []),
    [mcpBridge, snapshot.agents]
  )

  const pageAgents = agents.filter(
    agent => workplaceDeveloperPages(agent, cloudOnly).length > 0 || mcpAgents.includes(agent)
  )

  const fallback = primaryAgent(snapshot)?.principal ?? agents[0]?.principal
  const [chosen, setChosen] = useState<string | undefined>(fallback)

  const principal = pageAgents.some(agent => agent.principal === chosen)
    ? chosen
    : (pageAgents.find(agent => agent.principal === fallback) ?? pageAgents[0])?.principal

  const developerPages = workplaceDeveloperPages(agents.find(agent => agent.principal === principal), cloudOnly)
  const chosenAgent = agents.find(agent => agent.principal === principal)
  const mcpShown = Boolean(chosenAgent && mcpAgents.includes(chosenAgent))
  const [mcpOpen, setMcpOpen] = useState(false)
  // Opened from Settings › Work (S4): its Back returns to Work, not to Advanced.
  const [mcpFromWork, setMcpFromWork] = useState(false)

  // Work's settings (and any other link) can open this assistant's MCP servers straight away. Taken once per request.
  const mcpRequest = useStore($settingsAssistantMcp)
  const seenMcpRequest = useRef(mcpRequest?.serial)

  useEffect(() => {
    if (!mcpRequest || mcpRequest.serial === seenMcpRequest.current) {
      return
    }

    seenMcpRequest.current = mcpRequest.serial
    const target = mcpRequest.principal ?? fallback

    if (mcpAgents.some(agent => agent.principal === target)) {
      setChosen(target)
      setMcpOpen(true)
      setMcpFromWork(mcpRequest.from === 'work')
    }
  }, [fallback, mcpAgents, mcpRequest])

  // An assistant card's "Advanced settings" (slice 3) names its assistant: the same pages the chooser reaches. Taken once
  // per request; a principal that is not one of this account's assistants with pages changes nothing.
  const subject = useStore($settingsAssistantSubject)
  const seenSubject = useRef(subject?.serial)

  useEffect(() => {
    if (!subject || subject.serial === seenSubject.current) {
      return
    }

    seenSubject.current = subject.serial

    if (pageAgents.some(agent => agent.principal === subject.principal)) {
      setChosen(subject.principal)
    }
  }, [pageAgents, subject])

  useEffect(() => {
    if (chosen !== principal) {
      setChosen(principal)
    }
  }, [chosen, principal])

  const anyPages = mcpAgents.length > 0 || (pageAgents.length > 0 && Boolean(onOpenPage && window.atumMatrix?.pages))
  const pages = Boolean(anyPages && principal && developerPages.length && onOpenPage && window.atumMatrix?.pages)
  const mcpWords = workplacePageText('mcp', locale)

  if (mcpOpen && mcpShown && principal && chosenAgent) {
    return (
      <div data-matrix-advanced-settings>
        <AssistantMcpSettings
          agentName={matrixRosterAgentName(chosenAgent, t.matrixShell.assistantName)}
          backLabel={mcpFromWork ? index.sections.work : copy.destinations.advanced}
          onBack={() => {
            setMcpOpen(false)

            if (mcpFromWork) {
              setMcpFromWork(false)
              requestMatrixSettings('work')
            }
          }}
          principal={principal}
        />
      </div>
    )
  }

  const pageRow = (page: MatrixPageId) => {
    const words = workplacePageText(page, locale)

    return (
      <button
        className="atum-settings-row atum-settings-link"
        data-matrix-advanced-page={page}
        key={page}
        onClick={() => {
          if (principal) {
            onOpenPage?.(page, principal)
          }
        }}
        type="button"
      >
        <span className="atum-settings-row-text">
          <span className="atum-settings-row-title">{words.title}</span>
          <span className="atum-settings-row-help">{words.help}</span>
        </span>
        <ChevronRight aria-hidden className="atum-settings-chevron" />
      </button>
    )
  }

  return (
    <div data-matrix-advanced-settings>
      {anyPages && agents.length > 1 && (
        <SettingsSection>
          <SettingsRow
            control={
              <Select onValueChange={setChosen} value={principal}>
                <SelectTrigger aria-label={copy.destinations.assistants} className={ADVANCED_SELECT} size="sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent align="end">
                  {pageAgents.map(agent => (
                    <SelectItem key={agent.principal} value={agent.principal}>
                      {matrixRosterAgentName(agent, t.matrixShell.assistantName)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            }
            title={copy.destinations.assistants}
          />
        </SettingsSection>
      )}
      {children}
      {mcpShown && chosenAgent && (
        <SettingsSection
          data-matrix-advanced-mcp
          help={index.toolsFor(matrixRosterAgentName(chosenAgent, t.matrixShell.assistantName))}
          title={copy.expertTools}
        >
          <button
            className="atum-settings-row atum-settings-link"
            data-matrix-advanced-page="mcp"
            onClick={() => { setMcpFromWork(false); setMcpOpen(true) }}
            type="button"
          >
            <span className="atum-settings-row-text">
              <span className="atum-settings-row-title">{mcpWords.title}</span>
              <span className="atum-settings-row-help">{mcpWords.help}</span>
            </span>
            <ChevronRight aria-hidden className="atum-settings-chevron" />
          </button>
        </SettingsSection>
      )}
      {pages && (
        <SettingsSection
          data-matrix-advanced-pages
          // These pages act on one assistant's runtime: say whose before anything opens (plan, scoped pages; mockup st-16).
          help={chosenAgent ? index.toolsFor(matrixRosterAgentName(chosenAgent, t.matrixShell.assistantName)) : undefined}
          title={copy.expertTools}
        >
          {developerPages.filter(page => !(mcpShown && page === 'mcp')).map(pageRow)}
        </SettingsSection>
      )}
    </div>
  )
}

/** The assistant Settings › Work links to for MCP servers: the primary, else the first whose own Hermes is in the cloud. */
export function workMcpAssistant(
  snapshot: MatrixSnapshot,
  fallbackName: string,
  bridge = window.atumMatrix?.agentMcp
): { principal: string; name: string } | undefined {
  if (!bridge) {
    return undefined
  }

  const hosted = (snapshot.agents ?? []).filter(agent => isNativeMatrixAgentRuntime(agent.runtime))
  const primary = primaryAgent(snapshot)
  const agent = hosted.find(each => each.principal === primary?.principal) ?? hosted[0]

  return agent ? { principal: agent.principal, name: matrixRosterAgentName(agent, fallbackName) } : undefined
}

/** The expert corner: which model answers, repair, technical checks, developer pages. */
function AdvancedPane({
  cloudOnly = AGENT_HOMES_CLOUD_ONLY,
  onOpenAdvancedPage,
  snapshot,
  visible
}: {
  cloudOnly?: boolean
  onOpenAdvancedPage?(page: MatrixPageId, agentPrincipal: string): void
  snapshot: MatrixSnapshot
  visible: boolean
}) {
  const copy = useMatrixSettingsCopy()
  const assistantAvailable = Boolean(snapshot.domainEnabled)
  const localRuntime = settingsLocalRuntimeControlsShown(cloudOnly)

  return (
    <div data-matrix-settings-destination="advanced" hidden={!visible}>
      <AdvancedTools cloudOnly={cloudOnly} onOpenPage={onOpenAdvancedPage} snapshot={snapshot}>
          {assistantAvailable ? (
            <SettingsSection data-settings-control="repair" title={copy.repair}>
              {localRuntime && <AssistantRepair snapshot={snapshot} />}
              <SettingsControl id="domain-identity">
                <DomainIdentity visible={visible} />
              </SettingsControl>
            </SettingsSection>
          ) : localRuntime ? (
            <SettingsSection title={copy.model}>
              <SettingsRow className="atum-settings-row-quiet" role="status" title={copy.notAvailableYet} />
            </SettingsSection>
          ) : null}
      </AdvancedTools>
    </div>
  )
}

export type MatrixSettingsProtons = React.ComponentProps<typeof MatrixProtonsPane>

export function SettingsRevampPane({
  cloudOnly = AGENT_HOMES_CLOUD_ONLY,
  current,
  fail,
  onClose,
  onEditProfile,
  onOpenAdvancedPage,
  onOpenTeamSpace,
  onSelect,
  open,
  protons,
  row,
  snapshot
}: {
  cloudOnly?: boolean
  current: SettingsSectionId
  fail(): void
  onClose(): void
  onEditProfile?(): void
  onOpenAdvancedPage?(page: MatrixPageId, agentPrincipal: string): void
  /** Settings › Team Space links: show Team Space (the company opens its own settings there). */
  onOpenTeamSpace?(): void
  onSelect(pane: MatrixSettingsPane): void
  open: boolean
  protons?: MatrixSettingsProtons
  /** The row a row-precise link named (settings-index.ts `SETTINGS_ROW_ROUTES`). */
  row?: string
  snapshot: MatrixSnapshot
}) {
  const accountKey = teamSpaceAccountKey(snapshot.identity)
  const { t } = useI18n()

  const body = () => {
    switch (current) {
      case 'general':
        return <GeneralPane snapshot={snapshot} />

      case 'account':
        return (
          <>
            <AccountPane onEditProfile={onEditProfile} snapshot={snapshot} />
            <AccountActions onClose={onClose} snapshot={snapshot} />
          </>
        )

      case 'appearance':
        return <AppearancePane snapshot={snapshot} />

      case 'notifications':
        return <NotificationsPane snapshot={snapshot} />

      case 'connections':
        return <ConnectionsPane fail={fail} onClose={onClose} onSelect={onSelect} snapshot={snapshot} />

      case 'devices':
        return <DevicesPane fail={fail} row={row} snapshot={snapshot} />

      case 'privacy':
        return <PrivacyPane snapshot={snapshot} />

      case 'billing':
        return <ProtonsPane protons={protons} />

      case 'help':
        return <HelpPane onClose={onClose} snapshot={snapshot} />

      case 'chat':
        return (
          <ChatSettingsSection
            assistants={<AssistantRows onClose={onClose} snapshot={snapshot} />}
            onClose={onClose}
            onSelect={onSelect}
            snapshot={snapshot}
          />
        )

      case 'work':
        return <WorkSettingsSection fail={fail} mcpAssistant={workMcpAssistant(snapshot, t.matrixShell.assistantName)} onClose={onClose} onSelect={onSelect} />

      case 'teamSpace':
        return <TeamSpaceSettingsSection accountKey={accountKey} onClose={onClose} onOpenTeamSpace={onOpenTeamSpace} />

      case 'drive':
        return <DriveSettingsSection onSelect={onSelect} />

      case 'store':
        return <StoreSettingsSection onClose={onClose} onSelect={onSelect} />

      default:
        return null
    }
  }

  return (
    <>
      {open && current !== 'advanced' && <section data-matrix-settings-section={current}>{body()}</section>}
      {/* Provider setup stays mounted while the sheet is closed, preserving the old pane's
          in-flight state. Its secret fields still clear because visible becomes false. */}
      <AdvancedPane
        cloudOnly={cloudOnly}
        onOpenAdvancedPage={onOpenAdvancedPage}
        snapshot={snapshot}
        visible={open && current === 'advanced'}
      />
    </>
  )
}

export function SettingsRevampBack({ onClick }: { onClick(): void }) {
  const copy = useSettingsIndexCopy()

  return (
    <button className="atum-settings-back" data-matrix-settings-back onClick={onClick} type="button">
      <ChevronLeft aria-hidden />
      {copy.title}
    </button>
  )
}

/** "Settings / App" or "Settings / Screens" above the section's own name (mockups st-01..st-14). */
export function SettingsRevampCrumb({ section }: { section: SettingsSectionId }) {
  const copy = useSettingsIndexCopy()

  return (
    <p className="atum-settings-crumb" data-matrix-settings-crumb>
      {copy.title}
      <span aria-hidden className="atum-settings-crumb-sep">
        /
      </span>
      {copy.groups[settingsGroupOf(section)]}
    </p>
  )
}

export function SettingsRevampTitle({ section }: { section: SettingsSectionId }) {
  const copy = useSettingsIndexCopy()

  return <>{copy.sections[section]}</>
}
