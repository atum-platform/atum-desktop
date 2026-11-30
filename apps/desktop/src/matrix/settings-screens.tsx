import { useStore } from '@nanostores/react'
import type { ComponentProps, ReactNode } from 'react'

import { $work, $workActive, setWorkActive } from '@/app/work/store'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useI18n } from '@/i18n'
import { BellOff, ChevronRight } from '@/lib/icons'

import type { MatrixSnapshot } from '../../shared/matrix'
import type { WorkSettingsPage } from '../../shared/matrix-work'

import { useChatCopy } from './chat-copy'
import { matrixChatTitle } from './chat-title'
import { matrixDriveCopy } from './drive-copy'
import {
  $matrixDriveGroupBy,
  $matrixDriveLayout,
  type MatrixDriveLayout,
  parseDriveGroupBy,
  parseDriveLayout,
  setMatrixDriveGroupBy,
  setMatrixDriveLayout
} from './drive-finder'
import type { MatrixSettingsPane, SettingsSectionId } from './settings-index'
import { useSettingsIndexCopy } from './settings-index-copy'
import {
  $teamSpaceSettingsSummary,
  requestAssistantMcpSettings,
  requestTeamSpaceSettings,
  startWorkSettingsTrip,
  type TeamSpaceSettingsTab
} from './settings-requests'
import { SettingsLinkRow, SettingsRow, SettingsSection } from './settings-row'
import { $matrixStoreShelfRequest } from './store/top-up'
import { writeLastCompanyId } from './team-space/company-switcher'
import { $companyDirectories, companyDirectoryCache } from './team-space/directory-store'
import { runMatrixCommand } from './text-document-actions'

/**
 * Settings › Screens (plan 2026-11-27, screen contract): each screen's gear opens its own section here. A section
 * holds only what is about that screen as a whole; anything about one chat, one assistant, one company or one
 * thread stays where that thing is, and these rows link there.
 */

/** A marker for the "no setting lost" inventory (settings-index.ts); draws nothing of its own. */
export function SettingsControl({ children, id }: { children: ReactNode; id: string }) {
  return (
    <div className="contents" data-settings-control={id}>
      {children}
    </div>
  )
}

/** A link row with its one muted line of help (SettingsLinkRow draws a title only). */
function LinkRowWithHelp({
  help,
  title,
  ...props
}: Omit<ComponentProps<'button'>, 'title'> & { help: ReactNode; title: ReactNode }) {
  return (
    <button className="ak-row atum-settings-row atum-settings-link" type="button" {...props}>
      <span className="atum-settings-row-text">
        <span className="atum-settings-row-title">{title}</span>
        <span className="atum-settings-row-help">{help}</span>
      </span>
      <ChevronRight aria-hidden className="atum-settings-chevron" />
    </button>
  )
}

const QUIET_SELECT =
  '-me-2 h-7 w-auto min-w-0 gap-1 border-transparent! bg-transparent! px-2 text-(--atum-ink) shadow-none! hover:bg-(--atum-hover)! data-[state=open]:bg-(--atum-hover)!'

/**
 * Chat: the chats you muted (each opens its chat; mute itself stays in that chat), the account's notification
 * preferences, then the assistants index, where each opens its own card.
 */
export function ChatSettingsSection({
  assistants,
  onClose,
  onSelect,
  snapshot
}: {
  assistants: ReactNode
  onClose(): void
  onSelect(section: SettingsSectionId): void
  snapshot: MatrixSnapshot
}) {
  const copy = useSettingsIndexCopy()
  const chat = useChatCopy()
  const { locale, t } = useI18n()
  const muted = (snapshot.rooms ?? []).filter(room => room.muted && room.membership !== 'invite')

  return (
    <div data-matrix-settings-destination="chat">
      <SettingsControl id="muted-chats">
        <SettingsSection title={copy.mutedChats}>
          {muted.length ? (
            muted.map(room => (
              <SettingsLinkRow
                data-matrix-settings-muted-chat={room.id}
                key={room.id}
                onClick={() => {
                  onClose()
                  void runMatrixCommand({ kind: 'select', roomId: room.id }).catch(() => undefined)
                }}
              >
                {matrixChatTitle(room, { locale, untitled: t.atum.roster.untitledChat, chatOn: chat.chatOn })}
              </SettingsLinkRow>
            ))
          ) : (
            <SettingsRow
              className="atum-settings-row-quiet"
              lead={<BellOff className="size-4" />}
              role="status"
              title={copy.noMutedChats}
            />
          )}
        </SettingsSection>
      </SettingsControl>
      <SettingsSection title={copy.sections.notifications}>
        <SettingsLinkRow data-matrix-settings-link="notifications" onClick={() => onSelect('notifications')}>
          {copy.notificationPreferences}
        </SettingsLinkRow>
      </SettingsSection>
      <SettingsControl id="assistants">
        <SettingsSection title={copy.assistants}>{assistants}</SettingsSection>
      </SettingsControl>
    </div>
  )
}

/**
 * Work: everyday Work preferences, each opening T3's own page inside the one live Work view (Atum never re-implements
 * them), then the full native index. Colors and text size are App › Appearance's, shared with Chat, so that row links
 * back there instead of offering a second choice. Opening a Work page starts a Settings trip: the Work page's Back
 * returns to this section, and Close from there returns to the screen Settings was opened over. Work off on this Mac:
 * one row pointing at Devices & Macs, where its switch lives. No Work here: one quiet row, no dead links.
 */
export function WorkSettingsSection({
  bridge = window.atumMatrix?.work,
  mcpAssistant,
  onClose,
  onSelect
}: {
  bridge?: { openSettings?(page: WorkSettingsPage): Promise<void> }
  /** The assistant Work works with, when its MCP servers can be managed from Settings › Advanced. */
  mcpAssistant?: { principal: string; name: string }
  onClose(): void
  onSelect(section: SettingsSectionId): void
}) {
  const copy = useSettingsIndexCopy()
  const projection = useStore($work)
  const open = bridge?.openSettings

  const go = (page: WorkSettingsPage) => {
    if (!open) {
      return
    }

    const workBefore = $workActive.get()

    onClose()
    setWorkActive(true)
    startWorkSettingsTrip(workBefore)
    void open(page).catch(() => undefined)
  }

  if (!projection || !open) {
    return (
      <div data-matrix-settings-destination="work">
        <SettingsControl id="work-native">
          <SettingsSection>
            <SettingsRow className="atum-settings-row-quiet" role="status" title={copy.workAbsent} />
          </SettingsSection>
        </SettingsControl>
      </div>
    )
  }

  if (projection.view === 'off') {
    return (
      <div data-matrix-settings-destination="work">
        <SettingsControl id="work-native">
          <SettingsSection>
            <LinkRowWithHelp
              data-matrix-settings-link="devices"
              help={copy.workOffHelp}
              onClick={() => onSelect('devices')}
              title={copy.workOff}
            />
          </SettingsSection>
        </SettingsControl>
      </div>
    )
  }

  return (
    <div data-matrix-settings-destination="work">
      <SettingsControl id="work-native">
        <SettingsSection title={copy.workPreferences}>
          <LinkRowWithHelp
            data-matrix-settings-link="appearance"
            help={copy.workAppearanceHelp}
            onClick={() => onSelect('appearance')}
            title={copy.workAppearance}
          />
          {(['chat', 'appearance', 'keybindings'] as const).map(page => (
            <SettingsLinkRow data-matrix-settings-work-page={page} key={page} onClick={() => go(page)}>
              {copy.workPages[page]}
            </SettingsLinkRow>
          ))}
        </SettingsSection>
        {mcpAssistant && (
          <SettingsSection>
            <LinkRowWithHelp
              data-matrix-settings-link="assistant-mcp"
              help={copy.workMcpHelp(mcpAssistant.name)}
              onClick={() => requestAssistantMcpSettings(mcpAssistant.principal)}
              title={copy.workMcp}
            />
          </SettingsSection>
        )}
        <SettingsSection>
          <LinkRowWithHelp
            data-matrix-settings-work-page="general"
            help={copy.moreWorkHelp}
            onClick={() => go('general')}
            title={copy.moreWork}
          />
        </SettingsSection>
      </SettingsControl>
    </div>
  )
}

/** This member's role beside a company's name ("Owner", mockup st-12). */
function RoleChip({ role }: { role?: 'owner' | 'admin' | 'member' }) {
  const copy = useSettingsIndexCopy()

  return role ? (
    <span className="atum-settings-chip" data-matrix-settings-company-role={role}>
      {copy.companyRoles[role]}
    </span>
  ) : null
}

/**
 * Team Space: the selected company, this member's role and the settings tabs that role may open; each opens that company's
 * own settings in Team Space, which re-reads authority on entry. The gear and the avatar show the same summary (it outlives
 * the Team Space screen, slice 3). Nothing selected yet: the memberships this account already has (the navigation-only
 * directory cache), each opening Team Space on that company. No membership: one state, and a way into Team Space.
 */
export function TeamSpaceSettingsSection({
  accountKey,
  onClose,
  onOpenTeamSpace
}: {
  accountKey: string
  onClose(): void
  onOpenTeamSpace?(): void
}) {
  const copy = useSettingsIndexCopy()
  const published = useStore($teamSpaceSettingsSummary)
  const directories = useStore($companyDirectories)
  // Another account's company never shows after a hand-off.
  const summary = published?.accountKey === accountKey ? published : null
  const memberships = summary ? [] : ((directories[accountKey] ?? companyDirectoryCache.get(accountKey))?.companies ?? [])

  const open = (tab: TeamSpaceSettingsTab) => {
    onClose()
    onOpenTeamSpace?.()
    requestTeamSpaceSettings(tab)
  }

  if (!summary && memberships.length && onOpenTeamSpace) {
    return (
      <div data-matrix-settings-destination="teamSpace">
        <SettingsControl id="company-settings">
          <SettingsSection title={copy.yourTeamSpaces}>
            {memberships.map(company => (
              <SettingsLinkRow
                data-matrix-settings-membership={company.id}
                key={company.id}
                onClick={() => {
                  // Team Space opens on the company it last showed on this Mac: make that this one.
                  writeLastCompanyId(accountKey, company.id)
                  onClose()
                  onOpenTeamSpace()
                }}
                trailing={
                  <>
                    <RoleChip role={company.role} />
                    <ChevronRight aria-hidden className="atum-settings-chevron" />
                  </>
                }
              >
                {company.displayName}
              </SettingsLinkRow>
            ))}
          </SettingsSection>
        </SettingsControl>
      </div>
    )
  }

  if (!summary || !summary.tabs.length) {
    return (
      <div data-matrix-settings-destination="teamSpace">
        <SettingsControl id="company-settings">
          <SettingsSection>
            {summary ? (
              <SettingsRow control={<RoleChip role={summary.role} />} role="status" title={summary.companyName} />
            ) : (
              <SettingsRow className="atum-settings-row-quiet" role="status" title={copy.noTeamSpace} />
            )}
            {onOpenTeamSpace && (
              <SettingsLinkRow
                data-matrix-settings-link="team-space"
                onClick={() => {
                  onClose()
                  onOpenTeamSpace()
                }}
              >
                {copy.openTeamSpace}
              </SettingsLinkRow>
            )}
          </SettingsSection>
        </SettingsControl>
      </div>
    )
  }

  return (
    <div data-matrix-settings-destination="teamSpace">
      <SettingsControl id="company-settings">
        <SettingsSection>
          <SettingsRow control={<RoleChip role={summary.role} />} data-matrix-settings-company title={summary.companyName} />
        </SettingsSection>
        <SettingsSection title={copy.companySettings}>
          {summary.tabs.map(tab => (
            <SettingsLinkRow data-matrix-settings-company-tab={tab} key={tab} onClick={() => open(tab)}>
              {copy.companySections[tab]}
            </SettingsLinkRow>
          ))}
        </SettingsSection>
      </SettingsControl>
    </div>
  )
}

/**
 * Drive: the two Mac-local choices the Drive toolbar makes, the same atoms, so a change here is what Drive shows and what
 * reopening Settings shows. Sorting stays in Drive. Then one link to the Google Drive source in Connections › Google (the
 * link slice 2 deferred): access to Google files is a connection, separate from Atum Drive's own sync.
 */
export function DriveSettingsSection({ onSelect }: { onSelect?(pane: MatrixSettingsPane): void }) {
  const copy = useSettingsIndexCopy()
  const { locale } = useI18n()
  const drive = matrixDriveCopy[locale] ?? matrixDriveCopy.en
  const layout = useStore($matrixDriveLayout)
  const groupBy = useStore($matrixDriveGroupBy)

  const layouts: { id: MatrixDriveLayout; label: string }[] = [
    { id: 'icon', label: drive.gridView },
    { id: 'list', label: drive.listView },
    { id: 'column', label: drive.columnView },
    { id: 'gallery', label: drive.galleryView }
  ]

  const groupings = (['none', 'kind', 'modified', 'size'] as const).map(id => ({ id, label: drive.groups[id] }))

  return (
    <div data-matrix-settings-destination="drive">
      <SettingsSection title={copy.onThisMac}>
        <SettingsControl id="drive-view">
          <SettingsRow
            control={
              <Select onValueChange={value => setMatrixDriveLayout(parseDriveLayout(value))} value={layout}>
                <SelectTrigger aria-label={drive.viewMode} className={QUIET_SELECT} data-matrix-settings-drive-view size="sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent align="end">
                  {layouts.map(each => (
                    <SelectItem key={each.id} value={each.id}>
                      {each.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            }
            title={drive.viewMode}
          />
        </SettingsControl>
        <SettingsControl id="drive-group">
          <SettingsRow
            control={
              <Select onValueChange={value => setMatrixDriveGroupBy(parseDriveGroupBy(value))} value={groupBy}>
                <SelectTrigger aria-label={drive.groups.title} className={QUIET_SELECT} data-matrix-settings-drive-group size="sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent align="end">
                  {groupings.map(each => (
                    <SelectItem key={each.id} value={each.id}>
                      {each.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            }
            title={drive.groups.title}
          />
        </SettingsControl>
      </SettingsSection>
      {onSelect && (
        <SettingsControl id="drive-google">
          <SettingsSection>
            <LinkRowWithHelp
              data-matrix-settings-link="google"
              help={copy.googleDriveHelp}
              onClick={() => onSelect('google')}
              title={copy.googleDrive}
            />
          </SettingsSection>
        </SettingsControl>
      )}
    </div>
  )
}

/** Store: two links. Purchases open the Store's own shelf; money is the personal wallet in Billing & Protons. */
export function StoreSettingsSection({ onClose, onSelect }: { onClose(): void; onSelect(section: SettingsSectionId): void }) {
  const copy = useSettingsIndexCopy()

  return (
    <div data-matrix-settings-destination="store">
      <SettingsSection>
        <SettingsControl id="store-purchased">
          <SettingsLinkRow
            data-matrix-settings-link="purchased"
            onClick={() => {
              onClose()
              $matrixStoreShelfRequest.set('purchased')
              void runMatrixCommand({ kind: 'discoverApps' }).catch(() => $matrixStoreShelfRequest.set(null))
            }}
          >
            {copy.purchased}
          </SettingsLinkRow>
        </SettingsControl>
        <SettingsControl id="store-billing">
          <SettingsLinkRow data-matrix-settings-link="billing" onClick={() => onSelect('billing')}>
            {copy.sections.billing}
          </SettingsLinkRow>
        </SettingsControl>
      </SettingsSection>
    </div>
  )
}
