import { useStore } from '@nanostores/react'
import { type ComponentProps, type ReactNode, useCallback, useEffect, useRef, useState } from 'react'

import { workCopy } from '@/app/work/copy'
import { openWorkPreferences, workSettingsBlocked } from '@/app/work/settings-navigation'
import { $work } from '@/app/work/store'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { useI18n } from '@/i18n'
import { BellOff, ChevronRight } from '@/lib/icons'

import type { AtumPetBinding } from '../../shared/atum-account-preferences'
import type { MatrixSnapshot } from '../../shared/matrix'
import { clampPetScale, MATRIX_PET_DEFAULT_SCALE, PET_SCALE_MAX, PET_SCALE_MIN } from '../../shared/matrix-pet'
import type { MatrixWorkBridge, WorkPetView, WorkSettingsPage } from '../../shared/matrix-work'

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
export function LinkRowWithHelp({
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
 * Work: the whole index for Work (REQ-SETTINGS-STREAMLINE-01 S4). Work's state on this Mac (its one switch stays in Devices &
 * Macs), then everyday Work preferences, each opening T3's own page inside the one live Work view (Atum never re-implements
 * them), Providers & models on this Mac, the assistant's MCP servers (Back returns here), the pet, and All Work preferences
 * (T3's full, searchable page list). Colors and text size are App › Appearance's, shared with Chat, so that row links back
 * there instead of offering a second choice. Opening a Work page starts a Settings trip that returns to this section. Work off
 * on this Mac: one row pointing at Devices & Macs. No Work here: one quiet row, no dead links.
 */
export function WorkSettingsSection({
  bridge = window.atumMatrix?.work,
  fail,
  mcpAssistant,
  onClose,
  onSelect
}: {
  bridge?: Pick<MatrixWorkBridge, 'openSettings' | 'readPet' | 'writePet' | 'openPetOverlay'>
  fail?(): void
  /** The assistant Work works with, when its MCP servers can be managed from Settings › Advanced. */
  mcpAssistant?: { principal: string; name: string }
  onClose(): void
  onSelect(section: MatrixSettingsPane): void
}) {
  const copy = useSettingsIndexCopy()
  const { locale } = useI18n()
  const projection = useStore($work)
  const open = bridge?.openSettings

  const go = (page: WorkSettingsPage) => {
    if (open) {void openWorkPreferences('work', trip => open(page, { trip }), onClose, fail)}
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

  if (workSettingsBlocked(projection)) {
    const off = projection.view === 'off'
    const words = workCopy(locale)

    return (
      <div data-matrix-settings-destination="work">
        <SettingsControl id="work-native">
          <SettingsSection>
            <LinkRowWithHelp
              data-matrix-settings-link="devices"
              help={off ? copy.workOffHelp : copy.sections.devices}
              onClick={() => onSelect('workOnThisMac')}
              title={off ? copy.workOff : words.view.unavailable}
            />
          </SettingsSection>
        </SettingsControl>
      </div>
    )
  }

  return (
    <div data-matrix-settings-destination="work">
      <SettingsControl id="work-native">
        <SettingsSection>
          <LinkRowWithHelp
            data-matrix-settings-link="devices"
            data-matrix-settings-work-state="on"
            help={copy.workOnHelp}
            onClick={() => onSelect('workOnThisMac')}
            title={`${copy.workOnThisMac}: ${copy.workOn}`}
          />
        </SettingsSection>
        <SettingsSection title={copy.workPreferences}>
          <LinkRowWithHelp
            data-matrix-settings-link="appearance"
            help={copy.workAppearanceHelp}
            onClick={() => onSelect('appearance')}
            title={copy.workAppearance}
          />
          {(['chat', 'appearance', 'keybindings', 'providers'] as const).map(page => (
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
              onClick={() => requestAssistantMcpSettings(mcpAssistant.principal, 'work')}
              title={copy.workMcp}
            />
          </SettingsSection>
        )}
        {bridge?.readPet && bridge?.writePet && (
          <WorkPetSettingsRows bridge={bridge} onClose={onClose} />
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

function WorkPetSettingsRows({
  bridge,
  onClose
}: {
  bridge: Pick<MatrixWorkBridge, 'readPet' | 'writePet' | 'openPetOverlay'>
  onClose(): void
}) {
  const { t } = useI18n()
  const copy = t.settings.appearance.pet
  const [view, setView] = useState<WorkPetView | undefined>(undefined)
  const [scaleDraft, setScaleDraft] = useState(MATRIX_PET_DEFAULT_SCALE)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const scaleTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const seqRef = useRef(0)

  const read = useCallback(async () => {
    if (!bridge.readPet) {
      return
    }

    const seq = ++seqRef.current
    setFailed(false)

    try {
      const next = await bridge.readPet()

      if (seq !== seqRef.current) {
        return
      }

      setView(next)
      setScaleDraft(next.selection.pet?.scale ?? next.sprite?.scale ?? MATRIX_PET_DEFAULT_SCALE)
    } catch {
      if (seq === seqRef.current) {
        setView(undefined)
        setFailed(true)
      }
    }
  }, [bridge])

  useEffect(() => {
    void read()

    return () => clearTimeout(scaleTimer.current)
  }, [read])

  const currentRef =
    view?.selection.pet?.ref ??
    (view?.standIn && view.sprite?.slug === 'gigi' ? ({ kind: 'bundled' as const, slug: 'gigi' }) : null)

  const enabled = Boolean(
    view && (view.selection.pet ? view.selection.pet.enabled && Boolean(view.selection.pet.ref) : view.standIn)
  )

  const canEdit = Boolean(view && view.freshness === 'current' && !busy && bridge.writePet)

  const commit = async (pet: AtumPetBinding) => {
    if (!view || view.freshness !== 'current' || !bridge.writePet) {
      return
    }

    setBusy(true)
    setFailed(false)

    try {
      const updated = await bridge.writePet(view.selection.revision, pet)
      setView(updated)
      setScaleDraft(updated.selection.pet?.scale ?? pet.scale)
    } catch {
      setFailed(true)
      void read()
    } finally {
      setBusy(false)
    }
  }

  const toggle = (nextEnabled: boolean) => {
    const scale = view?.selection.pet?.scale ?? view?.sprite?.scale ?? MATRIX_PET_DEFAULT_SCALE

    if (!currentRef && nextEnabled) {
      $matrixStoreShelfRequest.set('pets')
      onClose()
      void runMatrixCommand({ kind: 'discoverApps' }).catch(() => $matrixStoreShelfRequest.set(null))

      return
    }

    void commit({ ref: currentRef, enabled: nextEnabled, scale })
  }

  const changeScale = (raw: number) => {
    const next = clampPetScale(raw)
    setScaleDraft(next)
    clearTimeout(scaleTimer.current)

    if (!view || view.freshness !== 'current' || !currentRef) {
      return
    }

    const revision = view.selection.revision

    scaleTimer.current = setTimeout(() => {
      void bridge
        .writePet?.(revision, { ref: currentRef, enabled, scale: next })
        .then(updated => {
          setView(updated)
          setScaleDraft(updated.selection.pet?.scale ?? next)
        })
        .catch(() => void read())
    }, 200)
  }

  return (
    <SettingsSection title={copy.title}>
      <SettingsRow
        control={
          <Switch
            aria-label={copy.yourPetsTitle}
            checked={enabled}
            data-matrix-work-pet-toggle
            disabled={!canEdit}
            onCheckedChange={toggle}
          />
        }
        help={failed ? copy.unreachable : copy.yourPetsDesc}
        title={copy.yourPetsTitle}
      />
      {enabled && (
        <SettingsRow
          control={
            <div className="flex items-center gap-2">
              <input
                aria-label={copy.scaleTitle}
                className="h-1 w-28 cursor-pointer appearance-none rounded-full bg-(--ui-stroke-tertiary)"
                data-matrix-work-pet-scale
                disabled={!canEdit}
                max={PET_SCALE_MAX}
                min={PET_SCALE_MIN}
                onChange={event => changeScale(Number(event.target.value))}
                step={0.05}
                type="range"
                value={scaleDraft}
              />
              <span className="w-9 text-right text-xs tabular-nums text-(--atum-ink-muted)">
                {`${Math.round(scaleDraft * 100)}%`}
              </span>
            </div>
          }
          help={copy.scaleDesc}
          title={copy.scaleTitle}
        />
      )}
      {enabled && bridge.openPetOverlay && (
        <SettingsLinkRow
          data-matrix-work-pet-pop-out
          onClick={() => {
            void bridge.openPetOverlay?.().catch(() => {})
          }}
        >
          {t.atum.pet.popOut}
        </SettingsLinkRow>
      )}
      <SettingsLinkRow
        data-matrix-work-pet-store
        onClick={() => {
          $matrixStoreShelfRequest.set('pets')
          onClose()
          void runMatrixCommand({ kind: 'discoverApps' }).catch(() => $matrixStoreShelfRequest.set(null))
        }}
      >
        {copy.browseDiscover}
      </SettingsLinkRow>
    </SettingsSection>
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

  const open = (tab: TeamSpaceSettingsTab) => {
    onClose()
    onOpenTeamSpace?.()
    requestTeamSpaceSettings(tab, summary.scope)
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
