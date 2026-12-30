import { useStore } from '@nanostores/react'
import { Fragment, lazy, type ReactNode, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { ATUM_RIGHT_CARD, ATUM_RIGHT_HOST } from '@/app/atum/panel-layout'
import { useIsDark } from '@/components/assistant-ui/embeds/use-is-dark'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { Input } from '@/components/ui/input'
import { Loader } from '@/components/ui/loader'
import { Tip } from '@/components/ui/tooltip'
import { useMediaQuery } from '@/hooks/use-media-query'
import { useI18n } from '@/i18n'
import {
  ArrowLeft,
  Bookmark,
  CheckCircle2,
  ChevronUpDown,
  Hash,
  MessageCircle,
  Messages,
  PencilLine,
  Plus,
  SearchIcon,
  UserPlus
} from '@/lib/icons'
import { AppViewOverlayHold } from '@/store/use-app-view-overlay'

import type { MatrixCompanyThread, MatrixIdentity, MatrixRoom } from '../../shared/matrix'
import type {
  MatrixCompanyBridge,
  MatrixCompanyChannelItem,
  MatrixCompanyDirectory,
  MatrixCompanyDirectory11,
  MatrixCompanyErrorCode,
  MatrixCompanyInvitation11,
  MatrixCompanyLeave11,
  MatrixCompanyMutation,
  MatrixCompanyProjectReaderStatus,
  MatrixCompanyProjectSources,
  MatrixCompanyRemoval11,
  MatrixCompanySnapshot,
  MatrixCompanySnapshot11,
  MatrixCompanyValue
} from '../../shared/matrix-company'
import type { MatrixCompanyActivityItem, MatrixCompanyMentionsPage } from '../../shared/matrix-company-activity'
import { matrixCompanyBoardCopy } from '../../shared/matrix-company-board-copy'
import { matrixCompanyCopy } from '../../shared/matrix-company-copy'
import {
  type CompanyOnboardingErrorCode,
  type CompanyOnboardingStatusView,
  isCompanyOnboardingFallbackError,
  isCompanyOnboardingFallbackView
} from '../../shared/matrix-company-onboarding'
import {
  isCompanyPrivateCosClaim,
  MATRIX_COMPANY_PRIVATE_COS_ROOM_TYPE,
  matrixCompanyPrivateCosSupportsV13
} from '../../shared/matrix-company-private-cos'
import type { MatrixCompanyMessageSearchResult } from '../../shared/matrix-company-search'
import {
  companyInvitationPolicy,
  companyPolicy3,
  type CompanyRole13,
  isDefinitiveCompanyRefusal,
  isTeamSpaceAction,
  type MatrixCompanyRefusalReason
} from '../../shared/matrix-company-team-space'
import { matrixDraftKey, type MatrixDraftRecord, type MatrixDraftsSnapshot } from '../../shared/matrix-drafts'
import { matrixCompanyNotesSelf, type MatrixNotesSelfSnapshot } from '../../shared/matrix-notes-self'
import { matrixProfileMxc } from '../../shared/matrix-profile'
import type { MatrixSavedMessagesSnapshot, MatrixSavedMessageView } from '../../shared/matrix-saved-messages'
import { matrixTeamSpaceCopy } from '../../shared/matrix-team-space-copy'
import type { TeamSpaceSidebarSnapshot } from '../../shared/matrix-team-space-sidebar'

import { CompanyAIStatus } from './company-ai-status'
import { companyAIActivityStatusHidden } from './company-ai-thread-status'
import { requestCompanyBoardNewTask } from './company-board'
import { $companyChannelCompanyId, $companyChannelOrder, $companyOverviewRequest, companyRoomBadge } from './company-chrome'
import { companyDesktopAdapter, companyPrivateCosDesktopAdapter } from './company-desktop-adapter'
import { MatrixCompanyFundingPanel } from './company-funding'
import { CompanyMarketplace } from './company-marketplace'
import { $companyMarketplaces, companySpaceTabIds, effectiveCompanySpaceTab, refreshCompanyMarketplace } from './company-marketplace-store'
import { adoptCompanyPeopleRolesBridge, EnsureCompanyPeopleRolesProvider } from './company-people-roles/context'
import { useTeamSpacePeopleRoles } from './company-people-roles/team-space-entry'
import { CompanyProjectBrief } from './company-project-brief'
import { MatrixCompanyProjectSourcesPanel } from './company-project-sources'
import {
  $companyAIStatuses,
  $companySpacePreferences,
  $companyWalletScope,
  companySpacePreferences,
  companySpaceScope,
  patchCompanySpacePreferences
} from './company-space-store'
import { CompanySpaceTabs } from './company-space-tabs'
import { CompanyWalletDrawer } from './company-wallet'
import { createCompanyWorkDesignationTargetResolver, createCompanyWorkTeammateSource } from './company-work/bridge-source'
import { CompanyWorkPane } from './company-work/company-work-pane'
import { companyWorkTabVisible } from './company-work/model'
import { companyWorkBridge, refreshCompanyWorkHost, useCompanyWorkHost } from './company-work/store'
import { MatrixPanelSearch, MatrixScreenPreferencesButton } from './panel-search'
import { MatrixPlusMenu, type MatrixPlusMenuItem, usePlusMenuCopy } from './plus-menu'
import { $matrixRightPanel, setMatrixRightPanel } from './right-panel'
import { RosterBadge } from './roster-badge'
import { $teamSpaceSettingsOpen, $teamSpaceSettingsSummary, requestMatrixSettings, type TeamSpaceSettingsTab } from './settings-requests'
import { TeamSpaceSidebar, TeamSpaceSidebarRow, TeamSpaceSidebarSection } from './team-space-sidebar'
import { companyAbilities, memberAbilities, teamSpaceProfile } from './team-space/abilities'
import { authorizedCompanyActivity, type CompanyActivityRoomLabel, CompanyActivityView } from './team-space/activity'
import { ActivityButton } from './team-space/activity-button'
import { activityCopy } from './team-space/activity-copy'
import { $companyAdmin, clearCompanyAdmin, loadCompanyAdmin } from './team-space/admin-store'
import { type SendingStanding, sendVerdict } from './team-space/authorize'
import { $companyBoardLinkRequest, clearCompanyBoardLink } from './team-space/board-links'
import { TeamSpaceBoard } from './team-space/board-wave-a/board'
import { type ChannelDialog, ChannelDialogs } from './team-space/channel-dialogs'
import { type TeamSpaceChannelFacts, TeamSpaceChannelOverview } from './team-space/channel-overview'
import { ChannelSections, ChannelSidebarRow } from './team-space/channel-sections'
import {
  $companyChannels,
  channelAuthority,
  clearCompanyChannels,
  failCompanyChannels,
  loadCompanyChannels,
  markCompanyChannelsLoading,
  markCompanyChannelsUnverified
} from './team-space/channels-store'
import { runChannelCommand } from './team-space/commands'
import { useCompanyAvatarUrls } from './team-space/company-avatar'
import { CompanyAvatarSettings } from './team-space/company-avatar-settings'
import { companyBadge, companyUnread } from './team-space/company-badge'
import { CompanyBaseMacSection } from './team-space/company-base-mac-section'
import { openCompanyBotProfile } from './team-space/company-bot-profile-sheet'
import { useCompanyBotName } from './team-space/company-bot-store'
import { CompanyCreateCosPane, type CompanyCreateCosPhase } from './team-space/company-create-cos-pane'
import { CompanyCreateDialog, type CompanyCreationSetup } from './team-space/company-create-dialog'
import { CompanyMenu } from './team-space/company-menu'
import { CompanySearch } from './team-space/company-search'
import {
  companyActivity,
  companyAtSlot,
  companyInitials,
  initialCompany,
  orderCompanies,
  readLastChannelId,
  readLastCompanyId,
  steppedCompany,
  writeLastChannelId,
  writeLastCompanyId
} from './team-space/company-switcher'
import { authorizedCompanyThreads, companyThreadKey, companyThreadsAttention, CompanyThreadsView } from './team-space/company-threads'
import { companyThreadsCopy } from './team-space/company-threads-copy'
import { ConversationDialog, type ConversationDialogMode } from './team-space/conversation-dialog'
import { ConversationSections, ConversationSidebarRow } from './team-space/conversation-sections'
import {
  $companyConversations,
  clearCompanyConversations,
  clearCompanySelfRefs,
  conversationAddPeople,
  conversationAuthority,
  loadCompanyConversations,
  markCompanyConversationsUnverified,
  publishCompanySelfRef
} from './team-space/conversations-store'
import { $teamSpaceDetailPane, TEAM_SPACE_DETAIL_PANE_CLASS, useTeamSpaceDetailPane } from './team-space/detail-pane'
import { companyDirectoryCache, companyDirectoryCheckedAt } from './team-space/directory-store'
import {
  $teamSpaceDiscovery,
  $teamSpaceInviteReadiness,
  loadTeamSpaceDiscovery,
  loadTeamSpaceInviteReadiness
} from './team-space/discovery-store'
import { authorizedCompanyDrafts, CompanyDraftsView } from './team-space/drafts'
import { draftsCopy } from './team-space/drafts-copy'
import { $teamSpaceIntent, type CompanyTarget, type TeamSpaceIntent, type TeamSpaceIntentRequest } from './team-space/intents'
import {
  $companyInviteInbox,
  dismissCompanyInvitation,
  invalidateCompanyInviteInbox,
  issueCompanyInviteInboxTicket,
  publishCompanyInviteInbox,
  setCompanyInviteInboxAccount
} from './team-space/invite-inbox'
import { $matrixInviteJoinRequest, openMatrixInviteJoinPaste } from './team-space/invite-join'
import { InviteJoinDialog } from './team-space/invite-join-dialog'
import { replayedInviteLinkId } from './team-space/invite-links'
import { InviteSheet } from './team-space/invite-sheet'
import { teamSpaceKey } from './team-space/keys'
import { teamSpaceLayoutCopy } from './team-space/layout-copy'
import { type InvitationAction, type MemberAction, MembersPanel } from './team-space/members-panel'
import { companyErrorText, type MutationOutcome, outcomeText } from './team-space/outcome'
import { DirectAddPolicyControl, PolicyControl } from './team-space/policy-control'
import {
  channelDirectoryCurrent,
  companyListCurrent,
  conversationDirectoryCurrent,
  crossCompanySavedRowAdmitted,
  useAdmissionClock
} from './team-space/presentation-admission'
import {
  $companyPrivateCos,
  $companyPrivateCosDiscovery,
  clearCompanyPrivateCos,
  companyPrivateCosBoundRoomId,
  companyPrivateCosJoinedRoomMatches,
  companyPrivateCosRoom,
  companyPrivateCosRowStatus,
  ensureCompanyPrivateCos,
  loadCompanyPrivateCos,
  recheckCompanyPrivateCos
} from './team-space/private-cos-store'
import { teamSpaceRevampCopy } from './team-space/revamp-copy'
import { SavedMessagesView } from './team-space/saved-messages'
import { savedMessagesCopy } from './team-space/saved-messages-copy'
import { useScheduledPostsBridge } from './team-space/scheduled-availability'
import {
  teamSpaceCategoryEntries,
  TeamSpaceCategorySection,
  teamSpaceCategoryTitle,
  useTeamSpaceCategories
} from './team-space/sidebar-categories'
import { teamSpaceSidebarEntryVisibility } from './team-space/sidebar-entry-visibility'
import { clearCompanyStanding, publishCompanyStanding } from './team-space/standing-store'
import { companyTranscriptAdmitted } from './team-space/transcript-admission'
import {
  type CompanyChannelView,
  type CompanyConversationView,
  conversationTitle,
  type InvitationRow,
  isDefaultChannel,
  pendingInvitations,
  type RosterMember,
  rosterMembers,
  rosterName
} from './team-space/views'
import { useWorkspaceTheme, workspaceThemeStyle } from './team-space/workspace-theme'
import { startVisibleInterval } from './visible-interval'

const LazyCompanyBotSettings = lazy(() =>
  import('./team-space/company-bot-settings').then(module => ({ default: module.CompanyBotSettings }))
)
import { runMatrixCommand } from './text-document-actions'

export interface MatrixCompanyWorkspaceProps {
  bridge: MatrixCompanyBridge
  accountKey: string
  identity?: MatrixIdentity
  fundingEnabled?: boolean
  projectSourcesEnabled?: boolean
  projectReaderEnabled?: boolean
  projectsEnabled?: boolean
  searchEnabled?: boolean
  ensureDefaultChannels?: boolean
  overviewFallback?: boolean
  rooms?: readonly MatrixRoom[]
  activity?: readonly MatrixCompanyActivityItem[]
  redactedEventIds?: readonly string[]
  threads?: readonly MatrixCompanyThread[]
  savedMessages?: MatrixSavedMessagesSnapshot
  drafts?: MatrixDraftsSnapshot
  teamSpaceSidebar?: TeamSpaceSidebarSnapshot
  notesSelf?: MatrixNotesSelfSnapshot
  notesSelfAvatar?: ReactNode
  onOpenNotesSelf?(companyId: string): Promise<void>
  citationSenderName?(eventId: string): string | undefined
  convergenceDelayMs?: number
  convergenceAttempts?: number
  channelContent?: ReactNode
  channelFacts?: TeamSpaceChannelFacts
  onOpenPinned?(roomId: string, eventId: string, threadRootId?: string): void
  notices?: ReactNode
  onChannelVisibilityChange?(visible: boolean): void
  activeRoomId?: string | null
  preferredCompanyId?: string
  onOpenChannel(roomId: string, isCurrent?: () => boolean): Promise<void>
  rememberedRoomId?(companyId: string): string | undefined
  onAcceptPrivateCosInvite?(roomId: string, isCurrent?: () => boolean): Promise<void>
  onRejectPrivateCosRoom?(roomId: string): Promise<void>
  onOpenActivityItem?(item: MatrixCompanyActivityItem, isCurrent?: () => boolean): Promise<void>
  onOpenCompanyThread?(thread: MatrixCompanyThread, isCurrent?: () => boolean): Promise<void>
  onFollowCompanyThread?(thread: MatrixCompanyThread, followed: boolean, isCurrent?: () => boolean): Promise<void>
  onReadCompanyThread?(thread: MatrixCompanyThread, isCurrent?: () => boolean): Promise<void>
  onLoadOlderCompanyThreads?(companyId: string, roomIds: readonly string[]): Promise<boolean>
  onLoadOlderCompanyMentions?(companyId: string, roomIds: readonly string[], from?: string): Promise<MatrixCompanyMentionsPage>
  onOpenSearchResult?(result: MatrixCompanyMessageSearchResult): Promise<void>
  onOpenSavedMessage?(message: MatrixSavedMessageView & { available: true }): Promise<void>
  onOpenCompanyDraft?(draft: MatrixDraftRecord, isCurrent?: () => boolean): Promise<void>
  onPurgeCompanyDraft?(draft: MatrixDraftRecord): Promise<'saved' | 'pending' | void>
  onSendCompanyDraft?(draft: MatrixDraftRecord): Promise<void>
  onOpenThread?(roomId: string, threadRootEventId: string): void
}

type InboxPane = 'activity' | 'threads' | 'saved' | 'drafts'
type DirectoryValue = MatrixCompanyDirectory | MatrixCompanyDirectory11
type SnapshotValue = MatrixCompanySnapshot | MatrixCompanySnapshot11
type DirectoryCache = { accountKey: string; value: DirectoryValue }
type SnapshotCache = { accountKey: string; companyId: string; value: SnapshotValue }
type ProjectSourcesCache = { accountKey: string; companyId: string; projectId: string; value: MatrixCompanyProjectSources }
type ProjectReaderCache = { accountKey: string; companyId: string; projectId: string; value: MatrixCompanyProjectReaderStatus }
type Mutation = MatrixCompanyMutation

interface CreateCosConvergenceState {
  readonly accountKey: string
  readonly companyId: string
  readonly defaultChannelId: string | null
  readonly phase: CompanyCreateCosPhase
  readonly agentDisplayName?: string
  readonly retrying: boolean
  readonly errorCode?: CompanyOnboardingErrorCode | 'room_not_ready'
  readonly retryRequestId?: string
}

const CHANNEL_OPEN_ATTEMPTS = 4
const requestId = () => globalThis.crypto.randomUUID()
const wait = (ms: number, signal?: AbortSignal) => new Promise<void>(resolve => {
  if (signal?.aborted) { resolve(); return }
  const finish = () => {
    clearTimeout(timer)
    signal?.removeEventListener('abort', finish)
    resolve()
  }
  const timer = setTimeout(finish, ms)
  signal?.addEventListener('abort', finish, { once: true })
})

const isProjectSourceMutation = (m: Mutation): m is Extract<Mutation, { action: 'include-project-channel-source' | 'include-project-file-source' | 'withdraw-project-source' }> =>
  ['include-project-channel-source', 'include-project-file-source', 'withdraw-project-source'].includes(m.action)

const isInviteMutation = (m: Mutation): m is Extract<Mutation, { action: 'invitation-create' | 'invitation-create-directory' | 'email-invitation-create' | 'invite' | 'member-add' }> =>
  ['invite', 'invitation-create', 'invitation-create-directory', 'email-invitation-create', 'member-add'].includes(m.action)

const isDirectory = (v: MatrixCompanyValue): v is DirectoryValue => 'companies' in v
const isSnapshot = (v: MatrixCompanyValue): v is SnapshotValue => 'company' in v && 'members' in v
const isSnapshot11 = (v: SnapshotValue): v is MatrixCompanySnapshot11 => v.schemaVersion === 2
const isChannelSnapshot = (v: MatrixCompanyValue): v is MatrixCompanyChannelItem => 'channel' in v
const isRemoval = (v: MatrixCompanyValue): v is MatrixCompanyRemoval11 => v.schemaVersion === 2 && 'memberRef' in v && 'state' in v
const isLeave = (v: MatrixCompanyValue): v is MatrixCompanyLeave11 => v.schemaVersion === 2 && 'retired' in v && 'state' in v
const isProjectSources = (v: MatrixCompanyValue): v is MatrixCompanyProjectSources => v.schemaVersion === 1 && 'eligibleChannels' in v && 'sources' in v && 'projectId' in v
const isProjectReader = (v: MatrixCompanyValue): v is MatrixCompanyProjectReaderStatus => v.schemaVersion === 2 && 'coverage' in v && 'sources' in v && 'projectId' in v

async function retryBounded(attempts: number, delayMs: number, active: () => boolean, step: (attempt: number) => Promise<boolean>, signal?: AbortSignal): Promise<boolean> {
  for (let i = 0; i < attempts; i += 1) {
    if (!active()) { return false }
    if (await step(i)) { return true }
    if (i + 1 < attempts && active()) { await wait(delayMs, signal) }
  }
  return false
}

function ModalScrim({ children }: { children: ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4" role="presentation">
      <AppViewOverlayHold />
      {children}
    </div>
  )
}

function CompanyOverviewFrame({ children, overlay }: { children: ReactNode; overlay: boolean }) {
  return (
    <div className={overlay ? 'fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-black/40 p-4' : 'grid w-full max-w-3xl gap-6 px-8 py-6'}>
      {overlay && <AppViewOverlayHold />}
      {children}
    </div>
  )
}

function SideDetailPane({ ariaLabel, children, closeLabel, dataAttr, onClose, title }: {
  ariaLabel: string; children: ReactNode; closeLabel: string; dataAttr: Record<string, string | true>; onClose(): void; title: string
}) {
  return (
    <aside aria-label={ariaLabel} className={TEAM_SPACE_DETAIL_PANE_CLASS} {...dataAttr} {...ATUM_RIGHT_CARD}>
      <header className="flex h-(--atum-l-header) shrink-0 items-center gap-3 border-b border-(--atum-panel-line) px-5">
        <h2 className="min-w-0 flex-1 truncate text-sm font-semibold text-(--atum-ink)">{title}</h2>
        <Button onClick={onClose} size="sm" variant="text">{closeLabel}</Button>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5">{children}</div>
    </aside>
  )
}

function CompanyRetryAlert({
  className = 'gap-2', dataAttr, disabled, message, onRetry, retryLabel
}: {
  className?: string; dataAttr?: Record<string, true>; disabled?: boolean; message: string; onRetry?: () => void; retryLabel: string
}) {
  return (
    <div className={`grid justify-items-start ${className}`} role="alert" {...dataAttr}>
      <p className="text-sm text-destructive">{message}</p>
      {onRetry && <Button disabled={disabled} onClick={onRetry} size="sm" variant="text">{retryLabel}</Button>}
    </div>
  )
}

interface PendingMessage { memberRef: string; body: string }

export function MatrixCompanyWorkspace(props: MatrixCompanyWorkspaceProps) {
  const [peopleRolesBridge] = useState(() => adoptCompanyPeopleRolesBridge(window.atumMatrix?.companyPeopleRoles))
  const userId = props.identity?.userId
  const deviceId = props.identity?.deviceId
  const peopleRolesOwner = useMemo(
    () => (userId && deviceId ? { userId, deviceId } : null),
    [deviceId, userId]
  )

  return (
    <EnsureCompanyPeopleRolesProvider bridge={peopleRolesBridge} owner={peopleRolesOwner}>
      <MatrixCompanyWorkspaceInner {...props} />
    </EnsureCompanyPeopleRolesProvider>
  )
}

function MatrixCompanyWorkspaceInner({
  accountKey, activeRoomId, activity: syncedActivity = [], redactedEventIds, bridge, identity,
  fundingEnabled = false, projectSourcesEnabled = false, projectReaderEnabled = false,
  projectsEnabled = false, rooms = [], searchEnabled = false, overviewFallback = false,
  channelContent, channelFacts, notices, drafts = { records: [], writable: false },
  teamSpaceSidebar, notesSelf, notesSelfAvatar, onOpenNotesSelf,
  savedMessages = { records: [], writable: false }, citationSenderName,
  convergenceDelayMs = 1_500, convergenceAttempts = 8,
  onAcceptPrivateCosInvite, onChannelVisibilityChange, onFollowCompanyThread, onOpenActivityItem,
  onOpenChannel, onOpenCompanyDraft, onOpenCompanyThread, onOpenPinned, onOpenSavedMessage,
  onOpenSearchResult, onOpenThread, onPurgeCompanyDraft, onSendCompanyDraft, onReadCompanyThread,
  onLoadOlderCompanyThreads, onLoadOlderCompanyMentions, onRejectPrivateCosRoom,
  preferredCompanyId, rememberedRoomId, threads = []
}: MatrixCompanyWorkspaceProps) {
  const { locale } = useI18n()
  const copy = matrixCompanyCopy(locale)
  const boardCopy = matrixCompanyBoardCopy(locale)
  const teamCopy = matrixTeamSpaceCopy(locale)
  const plusCopy = usePlusMenuCopy()
  const layoutCopy = teamSpaceLayoutCopy(locale)
  const revampCopy = teamSpaceRevampCopy(locale)
  const companyDesktopAvailable = Boolean(companyDesktopAdapter())
  const compact = useMediaQuery('(max-width: 650px)')
  const [compactPane, setCompactPane] = useState<'sidebar' | 'content'>('sidebar')
  const [inboxPane, setInboxPane] = useState<InboxPane>()
  const [overviewCompanyId, setOverviewCompanyId] = useState<string>()

  const [directory, setDirectory] = useState<DirectoryCache | undefined>(() => {
    const v = companyDirectoryCache.get(accountKey)
    return v ? { accountKey, value: v } : undefined
  })
  const [directoryLoading, setDirectoryLoading] = useState(true)
  const [directoryError, setDirectoryError] = useState<MatrixCompanyErrorCode>()
  const [selectedCompanyId, setSelectedCompanyId] = useState<string>()
  const [snapshot, setSnapshot] = useState<SnapshotCache>()
  const [snapshotLoading, setSnapshotLoading] = useState(false)
  const [snapshotError, setSnapshotError] = useState<MatrixCompanyErrorCode>()
  const [projectName, setProjectName] = useState('')
  const [selectedProjectId, setSelectedProjectId] = useState<string>()
  const [briefProjectId, setBriefProjectId] = useState<string>()
  const [projectChannelName, setProjectChannelName] = useState('')
  const [channelName, setChannelName] = useState('')
  const [sidebarQuery, setSidebarQuery] = useState('')
  const [channelComposerOpen, setChannelComposerOpen] = useState(false)
  const [companyMembersPanel, setCompanyMembersPanel] = useState(false)
  const [projectSources, setProjectSources] = useState<ProjectSourcesCache>()
  const [projectSourcesLoading, setProjectSourcesLoading] = useState(false)
  const [projectSourcesError, setProjectSourcesError] = useState<MatrixCompanyErrorCode>()
  const [projectReader, setProjectReader] = useState<ProjectReaderCache>()
  const [projectReaderLoading, setProjectReaderLoading] = useState(false)
  const [projectReaderError, setProjectReaderError] = useState<MatrixCompanyErrorCode>()
  const [activeMutation, setActiveMutation] = useState<Mutation>()
  const mutationPending = Boolean(activeMutation)
  const [pendingLoading, setPendingLoading] = useState(true)
  const [pendingError, setPendingError] = useState<MatrixCompanyErrorCode>()
  const [mutationError, setMutationError] = useState<MatrixCompanyErrorCode>()
  const [mutationReason, setMutationReason] = useState<MatrixCompanyRefusalReason>()
  const [leaveWalletRefusal, setLeaveWalletRefusal] = useState(false)
  const [retryMutation, setRetryMutation] = useState<Mutation>()
  const [fundingRefresh, setFundingRefresh] = useState(0)
  const [openingRoomId, setOpeningRoomId] = useState<string>()
  const [channelOpenFailure, setChannelOpenFailure] = useState<{ companyId: string; roomId: string }>()
  const [openedChannel, setOpenedChannel] = useState<{ companyId: string; roomId: string }>()
  const [inviteOpen, setInviteOpen] = useState(false)
  const [confirmMember, setConfirmMember] = useState<{ kind: 'remove' | 'leave'; memberRef: string; name: string }>()
  const [leavePending, setLeavePending] = useState(false)
  const [convergeNotice, setConvergeNotice] = useState(false)
  const [createCosConvergence, setCreateCosConvergence] = useState<CreateCosConvergenceState>()
  const [createCompanyOpen, setCreateCompanyOpen] = useState(false)
  const [botCollision, setBotCollision] = useState<{ accountKey: string; companyId: string; handle: string }>()
  const [walletOpen, setWalletOpen] = useState(false)
  const [inviteInstance, setInviteInstance] = useState(0)
  const [replayedLinkIds, setReplayedLinkIds] = useState<ReadonlySet<string>>(new Set())
  const [overviewSection, setOverviewSection] = useState<'members' | 'settings'>()
  const [settingsSection, setSettingsSection] = useState<TeamSpaceSettingsTab>('people')
  const [pendingCompanySetup, setPendingCompanySetup] = useState<CompanyCreationSetup>()
  const [setupAvatarUploadError, setSetupAvatarUploadError] = useState(false)
  const [avatarUploadBusy, setAvatarUploadBusy] = useState(false)
  const [avatarSettlement, setAvatarSettlement] = useState<{ companyId: string; requestId: string; ok: boolean }>()
  const [notAllowed, setNotAllowed] = useState<false | 'changed' | 'conversations' | 'unknown'>(false)
  const [transferTarget, setTransferTarget] = useState<{ memberRef: string; name: string }>()
  const [dialog, setDialog] = useState<ChannelDialog>()
  const [searchPane, setSearchPane] = useState<{ query: string; serial: number }>()
  const [conversationDialog, setConversationDialog] = useState<ConversationDialogMode>()
  const [conversationNotice, setConversationNotice] = useState(false)
  const [leftVersion, setLeftVersion] = useState(0)

  const workspaceTheme = useWorkspaceTheme(bridge, accountKey, selectedCompanyId)
  const themeStyle = workspaceThemeStyle(workspaceTheme.theme, useIsDark())
  const refreshWorkspaceTheme = workspaceTheme.refresh
  useEffect(() => { if (avatarSettlement?.ok) { void refreshWorkspaceTheme() } }, [avatarSettlement, refreshWorkspaceTheme])
  useEffect(() => { setChannelOpenFailure(undefined) }, [activeRoomId, selectedCompanyId])

  const overviewRequest = useStore($companyOverviewRequest)
  const inviteJoinRequest = useStore($matrixInviteJoinRequest)
  const overviewRequestSeenRef = useRef(overviewRequest)
  const mounted = useRef(true)
  const accountKeyRef = useRef(accountKey)
  const scopeRef = useRef(0)
  const directoryAttemptRef = useRef(0)
  const companyAttemptRef = useRef(0)
  const selectedCompanyIdRef = useRef<string | undefined>(undefined)
  const selectionEpochRef = useRef(0)
  const selectedProjectIdRef = useRef<string | undefined>(undefined)
  const retryOriginRef = useRef<{ companyId: string | undefined; attempt: number } | undefined>(undefined)
  const projectSourcesAttemptRef = useRef(0)
  const projectReaderAttemptRef = useRef(0)
  const openSequenceRef = useRef(0)
  const openChannelRef = useRef(onOpenChannel)
  const leaveRetryRef = useRef(0)
  const convergenceRef = useRef<{ companyId: string; controller: AbortController } | undefined>(undefined)
  const autoSelectedCompanyRef = useRef<string | undefined>(undefined)
  const followedPreferredCompanyRef = useRef<string | undefined>(undefined)
  const setupBusyRef = useRef(false)
  const compactRoomRef = useRef<string | null>(null)
  const overviewButtonRef = useRef<HTMLButtonElement>(null)
  const backToChannelsRef = useRef<HTMLButtonElement>(null)
  const quietRef = useRef(false)
  const quietRoundRef = useRef(0)
  const reconnectPendingRef = useRef(false)
  const refreshHeldRef = useRef(false)
  const leftCompanyIdsRef = useRef<Set<string>>(new Set())
  const standingRef = useRef<SendingStanding | undefined>(undefined)
  const roomsRef = useRef(rooms)
  const searchSerialRef = useRef(0)
  const pendingMessageRef = useRef<PendingMessage | undefined>(undefined)
  const privateCosAutoJoinRef = useRef<{ attempted?: string; verified?: string }>({})

  const companyInboxAuthorizationRef = useRef<{
    companyId?: string; roomIds: ReadonlySet<string>; threadKeys: ReadonlySet<string>; draftKeys: ReadonlySet<string>
  }>({ roomIds: new Set(), threadKeys: new Set(), draftKeys: new Set() })

  openChannelRef.current = onOpenChannel
  const rememberedRoomIdRef = useRef(rememberedRoomId)
  rememberedRoomIdRef.current = rememberedRoomId
  roomsRef.current = rooms
  accountKeyRef.current = accountKey
  selectedProjectIdRef.current = selectedProjectId

  const cancelConvergence = useCallback(() => {
    convergenceRef.current?.controller.abort()
    convergenceRef.current = undefined
    if (mounted.current) { setCreateCosConvergence(undefined) }
  }, [])

  const markCompanyLeft = useCallback((companyId: string) => {
    if (selectedCompanyIdRef.current === companyId) { cancelConvergence() }
    leftCompanyIdsRef.current.add(companyId)
    clearCompanyPrivateCos(accountKey, companyId)
    setLeftVersion(v => v + 1)
  }, [accountKey, cancelConvergence])

  const companyFence = () => {
    const cid = selectedCompanyIdRef.current
    const ep = selectionEpochRef.current
    return () => mounted.current && cid !== undefined && selectedCompanyIdRef.current === cid && selectionEpochRef.current === ep
  }

  const companyInboxFence = (item: Pick<MatrixCompanyActivityItem, 'companyId' | 'roomId'>, threadKey?: string) => {
    const same = companyFence()
    return () => {
      const auth = companyInboxAuthorizationRef.current
      return same() && auth.companyId === item.companyId && auth.roomIds.has(item.roomId) && (threadKey === undefined || auth.threadKeys.has(threadKey))
    }
  }

  const companyDraftFence = (draft: MatrixDraftRecord) => {
    const cid = selectedCompanyIdRef.current
    const same = companyFence()
    const key = matrixDraftKey({ roomId: draft.room_id, threadRootId: draft.thread_root_id })
    return () => {
      const auth = companyInboxAuthorizationRef.current
      return cid !== undefined && same() && auth.companyId === cid && auth.roomIds.has(draft.room_id) && auth.draftKeys.has(key)
    }
  }

  const companyAvatarUrls = useCompanyAvatarUrls(bridge, rooms)
  const discovery = useStore($teamSpaceDiscovery)
  const inviteReadiness = useStore($teamSpaceInviteReadiness)
  const inviteInbox = useStore($companyInviteInbox)
  const profile = teamSpaceProfile(discovery?.accountKey === accountKey ? discovery.discovery : { state: 'unknown' })
  const profileRef = useRef(profile)
  profileRef.current = profile
  const adminKey = selectedCompanyId ? teamSpaceKey(accountKey, selectedCompanyId) : ''
  const adminRecord = useStore($companyAdmin, { keys: [adminKey] })
  const adminSnapshot = profile.admin ? adminRecord[adminKey]?.snapshot : undefined
  const channelsState = useStore($companyChannels, { keys: [adminKey] })[adminKey]
  const conversationsRecord = useStore($companyConversations, { keys: [adminKey] })
  const privateCosState = useStore($companyPrivateCos, { keys: [adminKey] })[adminKey]
  const privateCosDiscovery = useStore($companyPrivateCosDiscovery, { keys: [adminKey] })[adminKey]
  const companyAIStatuses = useStore($companyAIStatuses)
  const sharedChief = selectedCompanyId ? companyAIStatuses[companySpaceScope(accountKey, selectedCompanyId)] : undefined

  const privateCosStatus = privateCosState || (sharedChief?.enabled && privateCosDiscovery)
    ? companyPrivateCosRowStatus(privateCosState, privateCosDiscovery)
    : undefined

  const activityPrivateCosRoom = companyPrivateCosRoom(privateCosState, rooms)
  const activityPrivateCos = activityPrivateCosRoom && privateCosState?.view.state === 'ready'
    ? { roomId: activityPrivateCosRoom.id, agentUserId: privateCosState.view.binding.agentUserId }
    : undefined
  const activityChannels = new Map(rooms.map(r => [r.id, r.companyChannel]))
  const activity = syncedActivity.filter(item => {
    const ch = activityChannels.get(item.roomId)
    const channelAgentUserId = ch?.companyId === item.companyId
      ? companyAIStatuses[companySpaceScope(accountKey, item.companyId)]?.agent.userId
      : undefined
    return !companyAIActivityStatusHidden(item, { channelAgentUserId, privateCos: activityPrivateCos })
  })

  const conversationsState = profile.conversations ? conversationsRecord[adminKey] : undefined
  const channelsLoading = channelsState?.loading ?? false
  const channelsError = channelsState?.error
  const channelsStale = channelsState?.stale === true
  const channelsUsable = channelAuthority(channelsState)
  const expectedWire = profile.channels ? '1.4' : '1.1'
  const admissionNow = useAdmissionClock()

  const companyAdmissionCurrent = Boolean(selectedCompanyId) && companyListCurrent({
    now: admissionNow,
    companies: {
      checkedAt: companyDirectoryCheckedAt(accountKey),
      failed: Boolean(directoryError),
      listsCompany: Boolean(directory?.accountKey === accountKey && directory.value.companies.some(c => c.id === selectedCompanyId))
    }
  })
  const channelViews: readonly CompanyChannelView[] | undefined =
    companyAdmissionCurrent && channelDirectoryCurrent(channelsState, expectedWire, admissionNow) ? channelsState!.channels : undefined

  useTeamSpaceDetailPane('info', companyMembersPanel || dialog?.kind === 'members-panel', () => {
    setCompanyMembersPanel(false)
    setDialog(curr => curr?.kind === 'members-panel' ? undefined : curr)
  })
  useTeamSpaceDetailPane('search', Boolean(searchPane), () => setSearchPane(undefined))
  useTeamSpaceDetailPane('wallet', Boolean(walletOpen && selectedCompanyId), () => setWalletOpen(false))
  useTeamSpaceDetailPane('brief', Boolean(briefProjectId && selectedCompanyId), () => setBriefProjectId(undefined))

  const channelViewsRef = useRef(channelViews)
  channelViewsRef.current = channelViews
  const closeChannelInfoUnlessFor = useCallback((roomId: string | null | undefined) => {
    setDialog(curr => curr?.kind === 'members-panel' && channelViewsRef.current?.find(v => v.id === curr.channelId)?.room.roomId !== roomId ? undefined : curr)
  }, [])
  const lastActiveRoomRef = useRef(activeRoomId)
  useEffect(() => {
    if (lastActiveRoomRef.current === activeRoomId) { return }
    lastActiveRoomRef.current = activeRoomId
    closeChannelInfoUnlessFor(activeRoomId)
    // Message links and keyboard navigation can select a channel outside this workspace.
    const room = roomsRef.current.find(candidate => candidate.id === activeRoomId)
    if (createCosConvergence && (room?.companyChannel || room?.companyConversation)) {
      cancelConvergence()
    }
  }, [activeRoomId, cancelConvergence, closeChannelInfoUnlessFor, createCosConvergence])

  const inScope = useCallback((scope: number) => mounted.current && scopeRef.current === scope && accountKeyRef.current === accountKey, [accountKey])
  const clearProjectSources = useCallback(() => { projectSourcesAttemptRef.current += 1; setProjectSources(undefined); setProjectSourcesLoading(false); setProjectSourcesError(undefined) }, [])
  const clearProjectReader = useCallback(() => { projectReaderAttemptRef.current += 1; setProjectReader(undefined); setProjectReaderLoading(false); setProjectReaderError(undefined) }, [])
  const clearProjectSelection = useCallback(() => {
    selectedProjectIdRef.current = undefined
    setSelectedProjectId(undefined)
    setProjectChannelName('')
    clearProjectSources()
    clearProjectReader()
  }, [clearProjectReader, clearProjectSources])

  const readCompany = useCallback(async (companyId: string, scope: number) => {
    const attempt = ++companyAttemptRef.current
    setSnapshot(undefined); setSnapshotLoading(true); setSnapshotError(undefined)
    const current = () => inScope(scope) && companyAttemptRef.current === attempt && selectedCompanyIdRef.current === companyId
    try {
      const result = await bridge.request({ action: 'read', companyId })
      if (!current()) { return }
      if (!result.ok || !isSnapshot(result.value) || result.value.company.id !== companyId) {
        const err = result.ok ? 'invalid' : result.error
        setSnapshot(undefined); setSnapshotError(err)
        if (err === 'denied' || err === 'missing' || err === 'invalid') { clearProjectSelection() }
        return
      }
      setSnapshot({ accountKey, companyId, value: result.value })
    } catch {
      if (current()) { setSnapshot(undefined); setSnapshotError('unavailable') }
    } finally {
      if (current()) { setSnapshotLoading(false) }
    }
  }, [accountKey, bridge, clearProjectSelection, inScope])

  const loadChannels = useCallback(async (companyId: string, scope: number) => {
    markCompanyChannelsLoading(accountKey, companyId)
    const discovered = await loadTeamSpaceDiscovery(bridge, accountKey)
    if (!inScope(scope) || selectedCompanyIdRef.current !== companyId) { return }
    await loadCompanyChannels(bridge, accountKey, companyId, teamSpaceProfile(discovered))
  }, [accountKey, bridge, inScope])

  const loadProjectSources = useCallback(async (companyId: string, projectId: string, scope: number) => {
    if (!projectSourcesEnabled) { clearProjectSources(); return }
    const attempt = ++projectSourcesAttemptRef.current
    setProjectSources(undefined); setProjectSourcesLoading(true); setProjectSourcesError(undefined)
    const current = () => inScope(scope) && projectSourcesAttemptRef.current === attempt && selectedCompanyIdRef.current === companyId && selectedProjectIdRef.current === projectId
    try {
      const result = await bridge.request({ action: 'project-sources', companyId, projectId })
      if (!current()) { return }
      if (!result.ok || !isProjectSources(result.value) || result.value.companyId !== companyId || result.value.projectId !== projectId) {
        setProjectSources(undefined); setProjectSourcesError(result.ok ? 'invalid' : result.error)
        return
      }
      setProjectSources({ accountKey, companyId, projectId, value: result.value })
    } catch {
      if (current()) { setProjectSources(undefined); setProjectSourcesError('unavailable') }
    } finally {
      if (current()) { setProjectSourcesLoading(false) }
    }
  }, [accountKey, bridge, clearProjectSources, inScope, projectSourcesEnabled])

  const loadProjectReader = useCallback(async (companyId: string, projectId: string, scope: number) => {
    if (!projectReaderEnabled) { clearProjectReader(); return }
    const attempt = ++projectReaderAttemptRef.current
    setProjectReader(undefined); setProjectReaderLoading(true); setProjectReaderError(undefined)
    const current = () => inScope(scope) && projectReaderAttemptRef.current === attempt && selectedCompanyIdRef.current === companyId && selectedProjectIdRef.current === projectId
    try {
      const result = await bridge.request({ action: 'project-reader', companyId, projectId })
      if (!current()) { return }
      if (!result.ok || !isProjectReader(result.value) || result.value.companyId !== companyId || result.value.projectId !== projectId) {
        setProjectReader(undefined); setProjectReaderError(result.ok ? 'invalid' : result.error)
        if (!result.ok && (result.error === 'denied' || result.error === 'missing')) { clearProjectSelection(); void readCompany(companyId, scope) }
        return
      }
      setProjectReader({ accountKey, companyId, projectId, value: result.value })
    } catch {
      if (current()) { setProjectReader(undefined); setProjectReaderError('unavailable') }
    } finally {
      if (current()) { setProjectReaderLoading(false) }
    }
  }, [accountKey, bridge, clearProjectReader, clearProjectSelection, inScope, projectReaderEnabled, readCompany])

  const applyDirectoryResult = useCallback(
    (result: Awaited<ReturnType<MatrixCompanyBridge['request']>>, inboxTicket: ReturnType<typeof issueCompanyInviteInboxTicket>): DirectoryValue | null => {
      if (!result.ok || !isDirectory(result.value)) {
        const err = result.ok ? 'invalid' : result.error
        if (['authentication', 'denied', 'missing', 'invalid'].includes(err)) { companyDirectoryCache.delete(accountKey); setDirectory(undefined) }
        setDirectoryError(err)
        return null
      }
      companyDirectoryCache.set(accountKey, result.value)
      publishCompanyInviteInbox(accountKey, result.value, inboxTicket)
      setDirectory({ accountKey, value: result.value })
      setDirectoryError(undefined)
      return result.value
    },
    [accountKey]
  )

  const loadDirectory = useCallback(async (scope: number) => {
    const attempt = ++directoryAttemptRef.current
    setDirectoryLoading(true); setDirectoryError(undefined)
    try {
      const inboxTicket = issueCompanyInviteInboxTicket()
      const result = await bridge.request({ action: 'list' })
      if (!inScope(scope) || directoryAttemptRef.current !== attempt) { return }
      const value = applyDirectoryResult(result, inboxTicket)
      if (!value) { return }
      const selected = selectedCompanyIdRef.current
      if (selected && convergenceRef.current?.companyId !== selected && !value.companies.some(c => c.id === selected)) {
        cancelConvergence()
        selectedCompanyIdRef.current = undefined
        selectionEpochRef.current += 1
        setSelectedCompanyId(undefined); setSnapshot(undefined); setSnapshotError('missing'); setSnapshotLoading(false)
        clearProjectSelection()
        failCompanyChannels(accountKey, selected, 'missing')
        clearCompanyConversations(accountKey, selected)
        clearCompanyPrivateCos(accountKey, selected)
        companyAttemptRef.current += 1
      }
    } catch {
      if (inScope(scope) && directoryAttemptRef.current === attempt) { setDirectoryError('unavailable') }
    } finally {
      if (inScope(scope) && directoryAttemptRef.current === attempt) { setDirectoryLoading(false) }
    }
  }, [accountKey, applyDirectoryResult, bridge, cancelConvergence, clearProjectSelection, inScope])

  const convergeToDefaultChannel = useCallback(async (
    companyId: string,
    preferredChannelId: string | null,
    scope: number,
    options: { waitForPreferred?: boolean } = {}
  ) => {
    if (!inScope(scope) || selectedCompanyIdRef.current !== companyId) { return }
    cancelConvergence()
    const controller = new AbortController()
    convergenceRef.current = { companyId, controller }
    setConvergeNotice(false)
    const active = () => !controller.signal.aborted && inScope(scope) && selectedCompanyIdRef.current === companyId
    const ok = await retryBounded(convergenceAttempts, convergenceDelayMs, active, async () => {
      let roomId: string | undefined
      try {
        const discovered = await loadTeamSpaceDiscovery(bridge, accountKey)
        const state = await loadCompanyChannels(bridge, accountKey, companyId, teamSpaceProfile(discovered), { quiet: true })
        if (!active()) { return false }
        if (!state.error) {
          const preferred = preferredChannelId ? state.channels.find(i => i.id === preferredChannelId) : undefined
          const target = options.waitForPreferred && preferredChannelId ? preferred : preferred ?? state.channels.find(isDefaultChannel)
          if (target?.room.state === 'ready') { roomId = target.room.roomId }
        }
      } catch { /* retry */ }
      if (!roomId) { return false }
      try {
        await openChannelRef.current(roomId, active)
        return true
      } catch { return false }
    }, controller.signal)
    if (convergenceRef.current?.controller === controller) { convergenceRef.current = undefined }
    if (!ok && active()) { setConvergeNotice(true) }
  }, [accountKey, bridge, cancelConvergence, convergenceAttempts, convergenceDelayMs, inScope])

  // S4: post-create owner CoS DM convergence. Replaces ONLY `create` convergence;
  // invite `accept`, normal channel access, handle-conflict feedback, and held/pre-S4 fallbacks stay intact.
  const convergeAfterCreate = useCallback(async (
    companyId: string,
    defaultChannelId: string | null,
    scope: number,
    options: { isRetry?: boolean; retryRequestId?: string } = {}
  ) => {
    if (!inScope(scope) || selectedCompanyIdRef.current !== companyId) { return }
    const onboardingBridge = typeof window !== 'undefined' ? window.atumMatrix?.companyOnboarding : undefined
    if (!onboardingBridge) {
      if (defaultChannelId) { void convergeToDefaultChannel(companyId, defaultChannelId, scope) }
      return
    }

    convergenceRef.current?.controller.abort()
    const controller = new AbortController()
    convergenceRef.current = { companyId, controller }
    setConvergeNotice(false)
    setOverviewCompanyId(undefined)
    setInboxPane(undefined)
    patchCompanySpacePreferences(companySpaceScope(accountKey, companyId), { tab: 'chat' })
    if (compact) { setCompactPane('content') }

    setCreateCosConvergence(prev => ({
      accountKey,
      companyId,
      defaultChannelId,
      phase: 'preparing',
      ...(prev?.companyId === companyId && prev.agentDisplayName ? { agentDisplayName: prev.agentDisplayName } : {}),
      retrying: Boolean(options.isRetry),
      ...(options.retryRequestId ? { retryRequestId: options.retryRequestId } : {})
    }))

    const still = () =>
      inScope(scope) &&
      selectedCompanyIdRef.current === companyId &&
      !controller.signal.aborted

    const fallbackToDefault = () => {
      if (!still()) { return }
      void convergeToDefaultChannel(companyId, defaultChannelId, scope)
    }

    const failConvergence = (errorCode: CompanyOnboardingErrorCode | 'room_not_ready', agentDisplayName?: string) => {
      if (!still()) { return }
      convergenceRef.current = undefined
      setCreateCosConvergence(prev => {
        if (prev && prev.companyId !== companyId) { return prev }
        return {
          accountKey,
          companyId,
          defaultChannelId,
          phase: 'failed',
          ...(agentDisplayName ? { agentDisplayName } : prev?.agentDisplayName ? { agentDisplayName: prev.agentDisplayName } : {}),
          retrying: false,
          errorCode,
          retryRequestId: prev?.retryRequestId ?? options.retryRequestId ?? requestId()
        }
      })
    }

    let initialView: CompanyOnboardingStatusView | undefined
    if (options.isRetry) {
      const retryReqId = options.retryRequestId ?? requestId()
      const retryRes = await onboardingBridge
        .retry(companyId, { requestId: retryReqId }, identity)
        .catch(() => ({ ok: false as const, error: 'unavailable' as const }))
      if (!still()) { return }
      if (!retryRes.ok) {
        if (isCompanyOnboardingFallbackError(retryRes.error)) {
          fallbackToDefault()
          return
        }
        failConvergence(retryRes.error)
        return
      }
      if (isCompanyOnboardingFallbackView(retryRes.view)) {
        fallbackToDefault()
        return
      }
      if (retryRes.view.convergenceState === 'retry_required') {
        failConvergence('unavailable', retryRes.view.agentDisplayName)
        return
      }
      initialView = retryRes.view
    }

    let lastErrorCode: CompanyOnboardingErrorCode | 'room_not_ready' | undefined
    let lastAgentName: string | undefined
    let stopReason: 'fallback' | 'retry_required' | 'terminal_error' | undefined

    const ok = await retryBounded(convergenceAttempts, convergenceDelayMs, () => still() && !stopReason, async attempt => {
      let view: CompanyOnboardingStatusView
      if (attempt === 0 && initialView) {
        view = initialView
      } else {
        const res = await onboardingBridge
          .get(companyId, identity)
          .catch(() => ({ ok: false as const, error: 'unavailable' as const }))
        if (!still()) { return false }
        if (!res.ok) {
          if (isCompanyOnboardingFallbackError(res.error)) {
            stopReason = 'fallback'
            fallbackToDefault()
            return true
          }
          lastErrorCode = res.error
          if (res.error === 'unauthenticated' || res.error === 'denied' || res.error === 'invalid') {
            stopReason = 'terminal_error'
            return false
          }
          return false
        }
        view = res.view
      }

      if (!still()) { return false }
      lastAgentName = view.agentDisplayName || lastAgentName
      if (isCompanyOnboardingFallbackView(view)) {
        stopReason = 'fallback'
        fallbackToDefault()
        return true
      }
      if (view.convergenceState === 'retry_required') {
        lastErrorCode = 'unavailable'
        stopReason = 'retry_required'
        return false
      }

      const nextPhase: CompanyCreateCosPhase =
        view.convergenceState === 'ready'
          ? 'verifying_room'
          : view.convergenceState === 'room_ready_greeting_pending'
            ? 'greeting_pending'
            : 'preparing'

      setCreateCosConvergence(prev => {
        if (prev && prev.companyId !== companyId) { return prev }
        return {
          accountKey,
          companyId,
          defaultChannelId,
          phase: nextPhase,
          ...(view.agentDisplayName ? { agentDisplayName: view.agentDisplayName } : {}),
          retrying: false,
          ...(prev?.retryRequestId ? { retryRequestId: prev.retryRequestId } : {})
        }
      })

      const pcosAdapter = companyPrivateCosDesktopAdapter()
      if (pcosAdapter) {
        await recheckCompanyPrivateCos(pcosAdapter, accountKey, companyId, locale, { force: true }).catch(() => undefined)
        if (!still()) { return false }
      }

      // A local binding can be ready before S4 has confirmed the owner's destination.
      // Keep one opener in the polling loop and recheck both authorities across selection.
      lastErrorCode = 'room_not_ready'
      const roomId = view.roomId
      if (!roomId || nextPhase === 'preparing') { return false }
      const verified = () => still() && companyPrivateCosRoom(
        $companyPrivateCos.get()[teamSpaceKey(accountKey, companyId)], roomsRef.current
      )?.id === roomId
      if (!verified()) { return false }
      try {
        await openChannelRef.current(roomId, verified)
      } catch { return false }
      if (!verified()) { return false }
      convergenceRef.current = undefined
      setCreateCosConvergence(undefined)
      setOpenedChannel({ companyId, roomId })
      if (compact) { setCompactPane('content') }
      return true
    }, controller.signal)

    if (!ok && still() && stopReason !== 'fallback') {
      failConvergence(lastErrorCode ?? 'room_not_ready', lastAgentName)
    }
  }, [
    accountKey,
    compact,
    convergenceAttempts,
    convergenceDelayMs,
    convergeToDefaultChannel,
    identity,
    inScope,
    locale
  ])

  const replayLeave = useCallback(async (mutation: Extract<MatrixCompanyMutation, { action: 'leave' }>, scope: number, startAttempt = 0) => {
    const attemptId = ++leaveRetryRef.current
    markCompanyLeft(mutation.companyId)
    const active = () => inScope(scope) && leaveRetryRef.current === attemptId
    const done = await retryBounded(Math.max(1, convergenceAttempts - startAttempt), convergenceDelayMs, active, async () => {
      const result = await bridge.request(mutation).catch(() => ({ ok: false as const, error: 'unavailable' as const }))
      if (!active()) { return false }
      if (result.ok && isLeave(result.value) && (result.value.state === 'removed' || result.value.retired)) {
        setLeavePending(false); setRetryMutation(undefined); setMutationError(undefined); retryOriginRef.current = undefined
        void loadDirectory(scope)
        return true
      }
      if (!result.ok && ['invalid', 'denied', 'missing', 'conflict'].includes(result.error)) {
        setLeavePending(false); setRetryMutation(undefined); void loadDirectory(scope)
        return true
      }
      return false
    })
    if (!done && active()) {
      setLeavePending(false); setRetryMutation(mutation); setMutationError('unavailable')
      retryOriginRef.current = { companyId: mutation.companyId, attempt: companyAttemptRef.current }
    }
  }, [bridge, convergenceAttempts, convergenceDelayMs, inScope, loadDirectory, markCompanyLeft])

  const loadPending = useCallback(async (scope: number) => {
    const origin = retryOriginRef.current ?? { companyId: selectedCompanyIdRef.current, attempt: companyAttemptRef.current }
    setPendingLoading(true); setPendingError(undefined)
    try {
      const result = await bridge.pending()
      if (!inScope(scope)) { return }
      if (!result.ok) { setPendingError(result.error); return }
      if (result.request?.action === 'leave') {
        setRetryMutation(undefined); setMutationError(undefined); retryOriginRef.current = undefined; setLeavePending(true)
        void replayLeave(result.request, scope)
      } else if (result.request) {
        setRetryMutation(result.request); setMutationError('unavailable'); retryOriginRef.current = origin
      } else {
        setRetryMutation(undefined); setMutationError(undefined); retryOriginRef.current = undefined
      }
    } catch {
      if (inScope(scope)) { setPendingError('unavailable') }
    } finally {
      if (inScope(scope)) { setPendingLoading(false) }
    }
  }, [bridge, inScope, replayLeave])

  useEffect(() => {
    mounted.current = true
    const scope = ++scopeRef.current
    selectedCompanyIdRef.current = undefined
    selectionEpochRef.current += 1
    const cachedDir = companyDirectoryCache.get(accountKey)
    setDirectory(cachedDir ? { accountKey, value: cachedDir } : undefined)
    setDirectoryLoading(true); setDirectoryError(undefined)
    setSelectedCompanyId(undefined); setSnapshot(undefined); setSnapshotLoading(false); setSnapshotError(undefined)
    setMutationError(undefined); setRetryMutation(undefined); retryOriginRef.current = undefined
    setActiveMutation(undefined); setPendingLoading(true); setPendingError(undefined)
    setProjectName(''); setBriefProjectId(undefined); clearProjectSelection()
    setChannelName(''); setChannelComposerOpen(false); setCompanyMembersPanel(false); setSearchPane(undefined)
    autoSelectedCompanyRef.current = undefined; followedPreferredCompanyRef.current = undefined
    clearCompanyChannels(accountKey); clearCompanyConversations(accountKey); clearCompanyPrivateCos(accountKey)
    setConversationDialog(undefined); setConversationNotice(false); setFundingRefresh(0)
    setOpeningRoomId(undefined); setChannelOpenFailure(undefined); setOpenedChannel(undefined)
    setInviteOpen(false); setConfirmMember(undefined); setLeavePending(false); setConvergeNotice(false)
    cancelConvergence()
    leaveRetryRef.current += 1
    setTransferTarget(undefined); setDialog(undefined); setMutationReason(undefined)
    setCreateCompanyOpen(false); setBotCollision(undefined); setWalletOpen(false)
    setReplayedLinkIds(new Set()); setOverviewSection(undefined); setInboxPane(undefined)
    setPendingCompanySetup(undefined); setNotAllowed(false)
    leftCompanyIdsRef.current = new Set(); setupBusyRef.current = false
    setCompanyInviteInboxAccount(accountKey)
    void loadTeamSpaceDiscovery(bridge, accountKey).then(() => loadTeamSpaceInviteReadiness(bridge, accountKey))
    void loadDirectory(scope)
    void loadPending(scope)
    return () => {
      mounted.current = false
      cancelConvergence()
      clearCompanyAdmin(accountKey); clearCompanyChannels(accountKey); clearCompanyConversations(accountKey)
      clearCompanyPrivateCos(accountKey); clearCompanySelfRefs(accountKey); clearCompanyStanding(accountKey)
    }
  }, [accountKey, bridge, cancelConvergence, clearProjectSelection, loadDirectory, loadPending])

  const heldWire = channelsState?.wire
  useEffect(() => {
    if (selectedCompanyId && heldWire && heldWire !== expectedWire) { void loadChannels(selectedCompanyId, scopeRef.current) }
  }, [expectedWire, heldWire, loadChannels, selectedCompanyId])

  useEffect(() => {
    if (selectedCompanyId) { void loadCompanyConversations(bridge, accountKey, selectedCompanyId, { conversations: profile.conversations }) }
  }, [accountKey, bridge, profile.conversations, selectedCompanyId])

  // S5: single initial admission on company select (no focus/online/periodic polling flicker!).
  useEffect(() => {
    if (selectedCompanyId) {
      void recheckCompanyPrivateCos(companyPrivateCosDesktopAdapter(), accountKey, selectedCompanyId, locale, { force: true })
    }
  }, [accountKey, locale, selectedCompanyId])

  useEffect(() => {
    if (profile.admin && selectedCompanyId) { void loadCompanyAdmin(bridge, accountKey, selectedCompanyId) }
  }, [accountKey, bridge, profile.admin, selectedCompanyId])

  useEffect(() => { if (!projectSourcesEnabled) { clearProjectSources() } }, [clearProjectSources, projectSourcesEnabled])
  useEffect(() => { if (!projectReaderEnabled) { clearProjectReader() } }, [clearProjectReader, projectReaderEnabled])

  const closeCompanyDialogs = useCallback(() => {
    setInviteOpen(false); setConfirmMember(undefined); setTransferTarget(undefined); setDialog(undefined)
    setCompanyMembersPanel(false); setSearchPane(undefined); setConversationDialog(undefined)
    setCreateCompanyOpen(false); setWalletOpen(false)
  }, [])

  const dialogCompanyRef = useRef(selectedCompanyId)
  useEffect(() => {
    if (dialogCompanyRef.current !== selectedCompanyId) {
      dialogCompanyRef.current = selectedCompanyId
      setBotCollision(curr => curr?.companyId === selectedCompanyId ? curr : undefined)
      closeCompanyDialogs()
    }
  }, [closeCompanyDialogs, selectedCompanyId])

  useEffect(() => { if (selectedCompanyId) { writeLastCompanyId(accountKey, selectedCompanyId) } }, [accountKey, selectedCompanyId])

  const selectCompany = useCallback((companyId: string, openLastChannel = true) => {
    const scope = scopeRef.current
    cancelConvergence()
    closeCompanyDialogs(); setNotAllowed(false)
    selectedCompanyIdRef.current = companyId
    selectionEpochRef.current += 1
    clearCompanyPrivateCos(accountKey)
    setSelectedCompanyId(companyId); setOverviewCompanyId(undefined)
    setSnapshot(undefined); setSnapshotError(undefined); setSnapshotLoading(true)
    clearProjectSelection(); setBriefProjectId(undefined); setChannelName(''); setChannelComposerOpen(false)
    companyAttemptRef.current += 1
    void readCompany(companyId, scope)
    void loadChannels(companyId, scope)
    if (openLastChannel) {
      const remembered = rememberedRoomIdRef.current?.(companyId)
      const still = () => inScope(scope) && selectedCompanyIdRef.current === companyId
      if (remembered) {
        void openChannelRef.current(remembered, still).catch(() => {
          if (still()) { void convergeToDefaultChannel(companyId, readLastChannelId(accountKey, companyId) ?? null, scope) }
        })
      } else {
        void convergeToDefaultChannel(companyId, readLastChannelId(accountKey, companyId) ?? null, scope)
      }
    }
  }, [accountKey, cancelConvergence, clearProjectSelection, closeCompanyDialogs, convergeToDefaultChannel, inScope, loadChannels, readCompany])

  const openJoinedCompany = async (companyId: string) => {
    selectCompany(companyId, false)
    await convergeToDefaultChannel(companyId, null, scopeRef.current)
  }

  const selectProject = (projectId: string) => {
    const companyId = selectedCompanyIdRef.current
    if (!companyId) { return }
    if (selectedProjectIdRef.current !== projectId) { setProjectChannelName('') }
    selectedProjectIdRef.current = projectId; setSelectedProjectId(projectId)
    clearProjectSources(); clearProjectReader()
    if (projectSourcesEnabled) { void loadProjectSources(companyId, projectId, scopeRef.current) }
    if (projectReaderEnabled) { void loadProjectReader(companyId, projectId, scopeRef.current) }
  }

  const refresh = () => {
    if (mutationPending) { return }
    setFundingRefresh(v => v + 1)
    void loadPending(scopeRef.current)
    void loadDirectory(scopeRef.current)
    const cid = selectedCompanyIdRef.current
    const pid = selectedProjectIdRef.current
    if (cid) {
      if (profileRef.current.admin) { void loadCompanyAdmin(bridge, accountKey, cid) }
      void readCompany(cid, scopeRef.current)
      void loadChannels(cid, scopeRef.current)
      void loadCompanyConversations(bridge, accountKey, cid, profileRef.current)
      if (pid && projectSourcesEnabled) { void loadProjectSources(cid, pid, scopeRef.current) }
      if (pid && projectReaderEnabled) { void loadProjectReader(cid, pid, scopeRef.current) }
    }
  }

  const quietRefresh = useCallback(async (scope: number, options: { restart?: boolean } = {}) => {
    if (quietRef.current && !options.restart) { return }
    const round = ++quietRoundRef.current
    const current = () => inScope(scope) && quietRoundRef.current === round
    quietRef.current = true
    try {
      const attempt = directoryAttemptRef.current
      const inboxTicket = issueCompanyInviteInboxTicket()
      const listed = await bridge.request({ action: 'list' })
      if (!current() || directoryAttemptRef.current !== attempt) { return }
      if (!applyDirectoryResult(listed, inboxTicket)) { return }
      void loadTeamSpaceDiscovery(bridge, accountKey, { force: true })
      const cid = selectedCompanyIdRef.current
      if (!cid) { return }
      if (profileRef.current.admin) { void loadCompanyAdmin(bridge, accountKey, cid, { quiet: true }) }
      const pcosKey = teamSpaceKey(accountKey, cid)
      if ($companyPrivateCosDiscovery.get()[pcosKey] === 'not_available' || $companyPrivateCos.get()[pcosKey]?.availability === 'preparing') {
        void recheckCompanyPrivateCos(companyPrivateCosDesktopAdapter(), accountKey, cid, locale, { force: true })
      }
      const [read] = await Promise.all([
        bridge.request({ action: 'read', companyId: cid }),
        loadCompanyChannels(bridge, accountKey, cid, profileRef.current, { quiet: true }),
        loadCompanyConversations(bridge, accountKey, cid, profileRef.current, { quiet: true })
      ])
      if (!current() || selectedCompanyIdRef.current !== cid) { return }
      if (read.ok && isSnapshot(read.value) && read.value.company.id === cid) {
        setSnapshot({ accountKey, companyId: cid, value: read.value }); setSnapshotError(undefined)
      } else if (!read.ok && (read.error === 'denied' || read.error === 'missing')) {
        setSnapshot(undefined); setSnapshotError(read.error); clearProjectSelection()
      }
    } catch {
      if (current()) { setDirectoryError('unavailable') }
    } finally {
      if (quietRoundRef.current === round) { quietRef.current = false }
    }
  }, [accountKey, applyDirectoryResult, bridge, clearProjectSelection, inScope, locale])

  const refreshAfterTeamSpace = useCallback((mutation: Mutation, scope: number) => {
    if (!('companyId' in mutation) || selectedCompanyIdRef.current !== mutation.companyId) { return }
    if (mutation.action === 'conversation-convert') {
      void loadCompanyConversations(bridge, accountKey, mutation.companyId, profileRef.current, { quiet: true })
      void loadCompanyChannels(bridge, accountKey, mutation.companyId, profileRef.current, { quiet: true })
      return
    }
    if (mutation.action.startsWith('conversation-')) { void loadCompanyConversations(bridge, accountKey, mutation.companyId, profileRef.current, { quiet: true }); return }
    if (mutation.action === 'channel-command' || mutation.action === 'channel-set-visibility') { void loadCompanyChannels(bridge, accountKey, mutation.companyId, profileRef.current, { quiet: true }); return }
    if (!profileRef.current.admin) { return }
    void loadCompanyAdmin(bridge, accountKey, mutation.companyId, { quiet: true })
    if (!mutation.action.startsWith('invite-link')) { void quietRefresh(scope) }
  }, [accountKey, bridge, quietRefresh])

  const clearPendingCompanyLogo = (companyId: string) =>
    setPendingCompanySetup(curr => curr?.companyId === companyId ? { ...curr, logo: undefined } : curr)

  const runMutation = async (mutation: Mutation, options: { inline?: boolean } = {}): Promise<MutationOutcome | undefined> => {
    if (!inScope(scopeRef.current) || mutationPending || pendingLoading || pendingError) { return undefined }
    const conversationRequest = mutation.action.startsWith('conversation-')
    const verdict = (conversationRequest || mutation !== retryMutation) && standingRef.current ? sendVerdict(mutation, standingRef.current) : 'allowed'
    if (verdict === 'changed') {
      setNotAllowed(options.inline ? false : conversationRequest ? 'conversations' : 'changed')
      return { ok: false, error: 'denied', uncertain: false, notAllowed: conversationRequest ? 'conversations' as const : true as const }
    }
    if (verdict === 'unknown') {
      setNotAllowed(options.inline ? false : 'unknown')
      return { ok: false, error: 'conflict', uncertain: false }
    }

    const scope = scopeRef.current
    const retryOrigin = mutation === retryMutation ? retryOriginRef.current : undefined
    const selectedAtStart = retryOrigin ? retryOrigin.companyId : selectedCompanyIdRef.current
    const selectionAttempt = retryOrigin ? retryOrigin.attempt : companyAttemptRef.current
    const projectSourceMutation = isProjectSourceMutation(mutation)
    const teamSpaceMutation = isTeamSpaceAction(mutation.action)
    setActiveMutation(mutation); setMutationError(undefined); setMutationReason(undefined); setNotAllowed(false)
    if (mutation.action === 'leave') {
      if (selectedAtStart === mutation.companyId) { cancelConvergence() }
      setLeaveWalletRefusal(false)
    }

    try {
      const result = await bridge.request(mutation)
      if (!inScope(scope)) { return undefined }
      if (result.ok) { invalidateCompanyInviteInbox(accountKey) }
      const selectionStillCurrent = selectedCompanyIdRef.current === selectedAtStart && companyAttemptRef.current === selectionAttempt

      if (!result.ok) {
        const definitive = isDefinitiveCompanyRefusal(mutation.action, result.error, result.reason)
        if (mutation.action === 'set-avatar' && definitive) {
          clearPendingCompanyLogo(mutation.companyId)
          setAvatarSettlement({ companyId: mutation.companyId, requestId: mutation.requestId, ok: false })
        }
        if (isInviteMutation(mutation)) { /* inline row shows refusal */ }
        else if (mutation.action === 'leave' && result.error === 'conflict') {
          if (result.reason === 'company_wallet_not_empty') { setLeaveWalletRefusal(true) }
          else { setMutationError('conflict'); setMutationReason(result.reason) }
          setLeavePending(false)
        } else if (!(options.inline && definitive)) {
          setMutationError(result.error); setMutationReason(result.reason)
        }
        setRetryMutation(definitive ? undefined : mutation)
        retryOriginRef.current = definitive ? undefined : { companyId: selectedAtStart, attempt: selectionAttempt }

        if (teamSpaceMutation) { if (definitive) { void quietRefresh(scope) } }
        else if ((result.error === 'denied' || result.error === 'missing') && projectSourceMutation && selectedCompanyIdRef.current === mutation.companyId) {
          clearProjectSelection(); void readCompany(mutation.companyId, scope)
        } else if ((result.error === 'denied' || result.error === 'missing') && !isInviteMutation(mutation) && 'companyId' in mutation && selectedCompanyIdRef.current === mutation.companyId) {
          setSnapshot(undefined); setSnapshotError(result.error); clearProjectSelection()
          failCompanyChannels(accountKey, mutation.companyId, result.error); clearCompanyConversations(accountKey, mutation.companyId)
          companyAttemptRef.current += 1
        }
        if (result.error === 'conflict') {
          void loadPending(scope)
          if (projectSourceMutation && selectedCompanyIdRef.current === mutation.companyId && selectedProjectIdRef.current === mutation.projectId) {
            void loadProjectSources(mutation.companyId, mutation.projectId, scope)
            if (projectReaderEnabled) { void loadProjectReader(mutation.companyId, mutation.projectId, scope) }
          }
        }
        return { ok: false, error: result.error, ...(result.reason ? { reason: result.reason } : {}), uncertain: !definitive }
      }

      setRetryMutation(undefined); retryOriginRef.current = undefined
      if (mutation.action === 'set-avatar') { clearPendingCompanyLogo(mutation.companyId); setAvatarSettlement({ companyId: mutation.companyId, requestId: mutation.requestId, ok: true }) }
      if (mutation.action === 'funding') { setFundingRefresh(v => v + 1) }
      if (mutation.action === 'invite-link-create') {
        const replayed = replayedInviteLinkId(result.value)
        if (replayed) { setReplayedLinkIds(prev => new Set(prev).add(replayed)) }
      }
      if (mutation.action === 'remove-member' && isRemoval(result.value)) {
        const removal = result.value
        setConfirmMember(undefined)
        setSnapshot(prev => prev && isSnapshot11(prev.value)
          ? { ...prev, value: { ...prev.value, members: prev.value.members.map(m => m.memberRef === removal.memberRef ? { ...m, state: removal.state } : m) } }
          : prev)
        void readCompany(mutation.companyId, scope)
      }
      if (mutation.action === 'leave' && isLeave(result.value)) {
        setConfirmMember(undefined); markCompanyLeft(mutation.companyId)
        if (result.value.state === 'removed' || result.value.retired) {
          setLeavePending(false); selectedCompanyIdRef.current = undefined; selectionEpochRef.current += 1
          setSelectedCompanyId(undefined); setSnapshot(undefined)
          clearCompanyChannels(accountKey, mutation.companyId); clearCompanyConversations(accountKey, mutation.companyId)
          companyAttemptRef.current += 1
        } else {
          setLeavePending(true); void loadDirectory(scope); void replayLeave(mutation, scope, 1)
        }
      }
      if (isChannelSnapshot(result.value) && selectionStillCurrent) {
        if (mutation.action === 'create-channel' && mutation.projectId) {
          if (selectedProjectIdRef.current === mutation.projectId) { setProjectChannelName('') }
        } else {
          setChannelName(''); setChannelComposerOpen(false)
        }
        void loadChannels(result.value.channel.companyId, scope)
      }
      if (isProjectSources(result.value) && selectionStillCurrent && projectSourceMutation &&
          selectedProjectIdRef.current === mutation.projectId && result.value.companyId === mutation.companyId && result.value.projectId === mutation.projectId) {
        setProjectSources({ accountKey, companyId: mutation.companyId, projectId: mutation.projectId, value: result.value })
        setProjectSourcesError(undefined); clearProjectReader()
        if (projectReaderEnabled) { void loadProjectReader(mutation.companyId, mutation.projectId, scope) }
      }
      if (isSnapshot(result.value) && selectionStillCurrent) {
        const companyId = result.value.company.id
        if (mutation.action === 'create' && mutation.bot?.handle && 'bot' in result.value && result.value.bot.handle === null && result.value.bot.handleStatus === 'unavailable') {
          setBotCollision({ accountKey, companyId, handle: mutation.bot.handle.replace(/^@/u, '') })
        }
        if (mutation.action !== 'create-project' || selectedCompanyIdRef.current === mutation.companyId) {
          selectedCompanyIdRef.current = companyId; selectionEpochRef.current += 1
          if (leftCompanyIdsRef.current.delete(companyId)) { setLeftVersion(v => v + 1) }
          setSelectedCompanyId(companyId); setSnapshot({ accountKey, companyId, value: result.value }); setSnapshotError(undefined)
          if (mutation.action === 'create') {
            const defaultChannelId = isSnapshot11(result.value) ? result.value.defaultChannelId ?? null : null
            void loadChannels(companyId, scope)
            void convergeAfterCreate(companyId, defaultChannelId, scope)
          } else if (mutation.action === 'accept' && isSnapshot11(result.value) && result.value.defaultChannelId) {
            void convergeToDefaultChannel(companyId, result.value.defaultChannelId, scope)
          }
        }
      } else if (isDirectory(result.value)) {
        companyDirectoryCache.set(accountKey, result.value)
        publishCompanyInviteInbox(accountKey, result.value, issueCompanyInviteInboxTicket())
        setDirectory({ accountKey, value: result.value })
      }
      if (selectionStillCurrent) {
        setProjectName('')
        if (mutation.action !== 'create-channel' && !projectSourceMutation) { setChannelName('') }
      }
      if (teamSpaceMutation || ['invite', 'remove-member', 'leave', 'accept'].includes(mutation.action)) {
        refreshAfterTeamSpace(mutation, scope)
      }
      void loadDirectory(scope)
      return { ok: true, value: result.value }
    } catch {
      if (inScope(scope)) {
        setMutationError('unavailable'); setRetryMutation(mutation)
        retryOriginRef.current = { companyId: selectedAtStart, attempt: selectionAttempt }
      }
      return { ok: false, error: 'unavailable', uncertain: true }
    } finally {
      if (inScope(scope)) { setActiveMutation(undefined) }
    }
  }

  const openRoom = async (roomId: string, fence: () => boolean = companyFence()): Promise<boolean> => {
    cancelConvergence()
    const scope = scopeRef.current
    const seq = (openSequenceRef.current += 1)
    const still = () => fence() && openSequenceRef.current === seq
    const cid = selectedCompanyIdRef.current
    patchCompanySpacePreferences(activeCompanyScope, { tab: 'chat' })
    setChannelOpenFailure(undefined); setOpenedChannel(undefined); closeChannelInfoUnlessFor(roomId); setOpeningRoomId(roomId)
    try {
      const opened = await retryBounded(Math.min(convergenceAttempts, CHANNEL_OPEN_ATTEMPTS), convergenceDelayMs, () => inScope(scope) && still(), async () => {
        try { await openChannelRef.current(roomId, still); return true } catch { return false }
      })
      if (!opened) { throw new Error('open_failed') }
      if (inScope(scope) && still()) {
        if (cid) { setOpenedChannel({ companyId: cid, roomId }) }
        if (compact) { setCompactPane('content') }
        return true
      }
      return false
    } catch {
      if (inScope(scope) && still()) {
        if (cid) { setChannelOpenFailure({ companyId: cid, roomId }) }
        if (compact) { setCompactPane('content') }
      }
      return false
    } finally {
      if (inScope(scope) && openSequenceRef.current === seq) { setOpeningRoomId(undefined) }
    }
  }

  const openChannel = async (item: CompanyChannelView) => {
    if (item.room.state !== 'ready') { return }
    setInboxPane(undefined)
    await openRoom(item.room.roomId)
  }

  const visibleDirectory = directory?.accountKey === accountKey ? directory.value : undefined
  const visibleSnapshot = snapshot?.accountKey === accountKey && snapshot.companyId === selectedCompanyId ? snapshot.value : undefined
  const listedCompanies = visibleDirectory?.companies.filter(c => !leftCompanyIdsRef.current.has(c.id))
  const selectedCompany = visibleDirectory?.companies.find(c => c.id === selectedCompanyId)
  const boardLinkRequest = useStore($companyBoardLinkRequest)
  const boardLinkSeenRef = useRef<number | undefined>(undefined)
  const companySpaceStates = useStore($companySpacePreferences)
  const activeCompanyScope = companySpaceScope(accountKey, selectedCompanyId ?? 'none')
  const companyMarketplaces = useStore($companyMarketplaces)

  const workBridge = companyWorkBridge()
  const companyWorkHost = useCompanyWorkHost(activeCompanyScope, selectedCompanyId)
  const companyWorkTab = Boolean(selectedCompanyId) && companyWorkTabVisible({
    snapshot: companyWorkHost, companyId: selectedCompanyId ?? '', manages: selectedCompany?.role === 'admin',
    teammateAvailable: Boolean(workBridge?.teammate), designationAvailable: Boolean(workBridge?.designationTarget)
  })
  const activeCompanyTab = effectiveCompanySpaceTab(
    (companySpaceStates[activeCompanyScope] ?? companySpacePreferences(activeCompanyScope)).tab,
    companyMarketplaces[activeCompanyScope],
    companyWorkTab
  )
  useEffect(() => { if (selectedCompanyId) { void refreshCompanyMarketplace(activeCompanyScope, selectedCompanyId) } }, [activeCompanyScope, selectedCompanyId])

  const roomsById = new Map(rooms.map(r => [r.id, r]))
  const selectedProject = visibleSnapshot?.projects.find(p => p.id === selectedProjectId)
  const visibleProjectSources = projectSources?.accountKey === accountKey && projectSources.companyId === selectedCompanyId && projectSources.projectId === selectedProjectId ? projectSources.value : undefined
  const visibleProjectReader = projectReader?.accountKey === accountKey && projectReader.companyId === selectedCompanyId && projectReader.projectId === selectedProjectId ? projectReader.value : undefined
  const projectChannels = selectedProject && channelViews ? channelViews.filter(i => i.projectId === selectedProject.id) : []
  const isAdmin = visibleSnapshot?.company.role === 'admin' && selectedCompany?.role === 'admin'
  const canCreateProject = isAdmin
  const canCreateChannel = isAdmin
  const canCreateCompany = visibleDirectory?.schemaVersion === 2 ? visibleDirectory.canCreate : true
  const snapshot11 = visibleSnapshot && isSnapshot11(visibleSnapshot) ? visibleSnapshot : undefined

  useEffect(() => {
    if (!boardLinkRequest || boardLinkSeenRef.current === boardLinkRequest.serial) { return }
    const company = visibleDirectory?.companies.find(i => i.id === boardLinkRequest.target.companyId)
    if (!company) { return }
    boardLinkSeenRef.current = boardLinkRequest.serial
    if (selectedCompanyIdRef.current !== company.id) { selectCompany(company.id, false) }
    patchCompanySpacePreferences(companySpaceScope(accountKey, company.id), { tab: 'board', selectedCardId: boardLinkRequest.target.cardId ?? null })
    clearCompanyBoardLink(boardLinkRequest)
  }, [accountKey, boardLinkRequest, selectCompany, visibleDirectory])

  const viewerRole: CompanyRole13 | undefined = adminSnapshot?.company.role ?? (visibleSnapshot && selectedCompany ? (isAdmin ? 'admin' : 'member') : undefined)
  const abilities = companyAbilities(
    profile,
    viewerRole ? { role: viewerRole, policy: adminSnapshot?.company.policy.channelCreation ?? 'members', invitations: companyInvitationPolicy(adminSnapshot) } : undefined,
    inviteReadiness?.accountKey === accountKey && inviteReadiness.readiness.state === 'ready' ? inviteReadiness.readiness.value : undefined
  )
  const channelsMode = channelsState?.wire === '1.4' && (profile.channels || (channelsState.stale === true && (!discovery || discovery.discovery.state === 'unknown')))
  const policy = adminSnapshot?.company.policy.channelCreation ?? 'members'
  useEffect(() => { if (selectedCompanyId) { publishCompanyStanding(accountKey, selectedCompanyId, viewerRole ? { role: viewerRole, policy } : undefined) } }, [accountKey, policy, selectedCompanyId, viewerRole])

  const nowSeconds = Math.floor(Date.now() / 1000)
  const roster = snapshot11 ? rosterMembers(snapshot11, adminSnapshot, locale) : []
  const peopleRolesCompany = selectedCompany && !leftCompanyIdsRef.current.has(selectedCompany.id) ? selectedCompany : undefined
  const peopleRoles = useTeamSpacePeopleRoles({
    companyId: peopleRolesCompany?.id, authorityGeneration: peopleRolesCompany?.authorityGeneration,
    roster, channels: channelViews, fallbackName: copy.someone
  })
  const invitationRows = pendingInvitations(adminSnapshot, nowSeconds)
  const blocked = avatarUploadBusy || mutationPending || pendingLoading || Boolean(pendingError) || Boolean(retryMutation)
  const mutate = (m: Mutation) => runMutation(m, { inline: true })
  const runMutationRef = useRef(runMutation)
  runMutationRef.current = runMutation

  useEffect(() => {
    const setup = pendingCompanySetup
    if (!setup || setup.companyId !== selectedCompanyId || !visibleSnapshot || blocked || setupBusyRef.current) { return }
    if (setup.inviteHandles.length > 0 && abilities.invite) {
      const [memberHandle, ...rest] = setup.inviteHandles
      setupBusyRef.current = true
      const inv: Mutation = profile.admin
        ? { action: 'invitation-create', companyId: setup.companyId, requestId: requestId(), memberHandle: memberHandle!, role: 'member' }
        : { action: 'invite', companyId: setup.companyId, requestId: requestId(), memberHandle: memberHandle!, role: 'member' }
      void runMutationRef.current(inv, { inline: true }).then(o => {
        setupBusyRef.current = false
        if (o && (o.ok || !o.uncertain)) { setPendingCompanySetup(c => c?.companyId === setup.companyId ? { ...c, inviteHandles: rest } : c) }
      }, () => { setupBusyRef.current = false })
      return
    }
    if (setup.description) {
      const general = channelViews?.find(isDefaultChannel)
      if (!profile.channels) { setPendingCompanySetup(c => c?.companyId === setup.companyId ? { ...c, description: undefined } : c); return }
      if (!general || general.wire !== '1.4' || !general.actions?.includes('update_metadata')) { return }
      setupBusyRef.current = true
      void runChannelCommand(bridge, m => runMutationRef.current(m, { inline: true }), { companyId: setup.companyId, channelId: general.id },
        g => ({ requestId: requestId(), operation: 'update_metadata', expectedChannelGeneration: g.channel, topic: setup.description })).then(o => {
        setupBusyRef.current = false
        if (o && (o.ok || !o.uncertain)) { setPendingCompanySetup(c => c?.companyId === setup.companyId ? { ...c, description: undefined } : c) }
      }, () => { setupBusyRef.current = false })
      return
    }
    if (setup.logo) {
      if (setupAvatarUploadError || !bridge.uploadAvatar) { return }
      setupBusyRef.current = true; setAvatarUploadBusy(true)
      void bridge.uploadAvatar(setup.logo).then(u => {
        const avatarUri = matrixProfileMxc(u)
        if (!avatarUri) { throw new Error('matrix_company_avatar_unavailable') }
        setSetupAvatarUploadError(false)
        return runMutationRef.current({ action: 'set-avatar', companyId: setup.companyId, requestId: requestId(), avatarUri }, { inline: true })
      }).then(() => { setupBusyRef.current = false; setAvatarUploadBusy(false) }, () => { setupBusyRef.current = false; setAvatarUploadBusy(false); setSetupAvatarUploadError(true) })
      return
    }
    setPendingCompanySetup(undefined)
  }, [abilities.invite, blocked, bridge, channelViews, pendingCompanySetup, profile.admin, profile.channels, selectedCompanyId, setupAvatarUploadError, visibleSnapshot])

  standingRef.current = {
    companyId: selectedCompanyId, profile, viewerRole, abilities, roster, invitations: invitationRows,
    channels: channelsUsable ? channelViews : undefined,
    discovered: discovery?.accountKey === accountKey && discovery.discovery.state !== 'unknown',
    conversationsUsable: conversationsState === undefined ? undefined : conversationAuthority(conversationsState)
  }

  const activeMembers = roster.filter(r => r.state === 'active').length
  const selfRow = roster.find(r => r.self)
  const selfMemberRef = selfRow?.memberRef
  useEffect(() => { if (selectedCompanyId) { publishCompanySelfRef(accountKey, selectedCompanyId, selfMemberRef) } }, [accountKey, selectedCompanyId, selfMemberRef])

  const canLeaveCompany = selfRow ? memberAbilities(profile, viewerRole, selfRow, activeMembers).leave : false
  const transferBlocked = Boolean(transferTarget && viewerRole) && !abilities.transferOwnership
  const confirmBlocked = (() => {
    const target = confirmMember ? roster.find(r => r.memberRef === confirmMember.memberRef) : undefined
    if (!confirmMember || !target || !viewerRole) { return false }
    const can = memberAbilities(profile, viewerRole, target, activeMembers)
    return confirmMember.kind === 'leave' ? !can.leave : !can.remove
  })()
  const inviteBlocked = Boolean(viewerRole) && !abilities.invite
  const confirmSubjectGone = Boolean(confirmMember) && roster.length > 0 && !roster.some(r => r.memberRef === confirmMember!.memberRef)
  const transferSubjectGone = Boolean(transferTarget) && roster.length > 0 && !roster.some(r => r.memberRef === transferTarget!.memberRef && r.state === 'active')
  useEffect(() => {
    if (confirmSubjectGone) { setConfirmMember(undefined); setLeaveWalletRefusal(false) }
    if (transferSubjectGone) { setTransferTarget(undefined) }
  }, [confirmSubjectGone, transferSubjectGone])

  const openInvite = () => {
    setInviteInstance(c => c + 1); setInviteOpen(true)
    void loadTeamSpaceInviteReadiness(bridge, accountKey, { force: true })
  }
  const openOverview = useCallback((section?: 'members' | 'settings', tab?: TeamSpaceSettingsTab) => {
    cancelConvergence()
    setInboxPane(undefined); setOverviewCompanyId(selectedCompanyId); setOverviewSection(section)
    setSettingsSection(tab ?? (section === 'settings' ? 'workspace' : 'people'))
    patchCompanySpacePreferences(activeCompanyScope, { tab: 'chat' })
    if (compact) { setCompactPane('content') }
  }, [activeCompanyScope, cancelConvergence, compact, selectedCompanyId])
  const openInbox = (pane: InboxPane) => {
    cancelConvergence()
    setOverviewCompanyId(undefined); setInboxPane(pane)
    patchCompanySpacePreferences(activeCompanyScope, { tab: 'chat' })
    if (compact) { setCompactPane('content') }
  }

  const onMemberAction = (action: MemberAction, member: RosterMember) => {
    if (!visibleSnapshot || blocked) { return }
    const cid = visibleSnapshot.company.id
    const name = rosterName(member, copy.someone)
    if (action === 'leave' || action === 'remove') { setConfirmMember({ kind: action, memberRef: member.memberRef, name }) }
    else if (action === 'cancel-invited') { void runMutation({ action: 'remove-member', companyId: cid, requestId: requestId(), memberRef: member.memberRef }) }
    else if (action === 'make-owner') { setTransferTarget({ memberRef: member.memberRef, name }) }
    else if ((action === 'make-admin' || action === 'make-member') && adminSnapshot) {
      void runMutation({ action: 'role-change', companyId: cid, requestId: requestId(), memberRef: member.memberRef, role: action === 'make-admin' ? 'admin' : 'member', expectedAuthorityGeneration: adminSnapshot.company.authorityGeneration })
    }
  }
  const onInvitationAction = (action: InvitationAction, invitation: InvitationRow) => {
    if (!visibleSnapshot || blocked) { return }
    void runMutation({ action: action === 'resend' ? 'invitation-resend' : 'invitation-cancel', companyId: visibleSnapshot.company.id, invitationId: invitation.id, requestId: requestId() })
  }
  const transferOwnership = async () => {
    if (!visibleSnapshot || !adminSnapshot || !transferTarget) { return }
    const outcome = await mutate({ action: 'ownership-transfer', companyId: visibleSnapshot.company.id, requestId: requestId(), targetMemberRef: transferTarget.memberRef, expectedAuthorityGeneration: adminSnapshot.company.authorityGeneration })
    if (outcome && !outcome.ok && !outcome.uncertain) { throw new Error(outcomeText(outcome, teamCopy, copy)) }
  }

  const openChannelById = (channelId: string) => {
    const view = channelViews?.find(i => i.id === channelId)
    if (view) { setOverviewCompanyId(undefined); void openChannel(view) }
  }
  const afterChannelChange = () => {
    if (mounted.current && accountKeyRef.current === accountKey && selectedCompanyIdRef.current) {
      void loadCompanyChannels(bridge, accountKey, selectedCompanyIdRef.current, profileRef.current, { quiet: true })
    }
  }
  const channelCreated = (channelId: string) => {
    if (visibleSnapshot) { void convergeToDefaultChannel(visibleSnapshot.company.id, channelId, scopeRef.current, { waitForPreferred: true }) }
  }
  const channelLeft = (channelId: string) => {
    const view = channelViews?.find(i => i.id === channelId)
    if (view?.room.state === 'ready' && view.room.roomId === activeRoomId && visibleSnapshot) {
      void convergeToDefaultChannel(visibleSnapshot.company.id, null, scopeRef.current)
    }
  }

  const conversationViews: readonly CompanyConversationView[] | undefined =
    companyAdmissionCurrent && conversationDirectoryCurrent(conversationsState, admissionNow) ? conversationsState!.conversations : undefined
  const companyWorkEntitled = Boolean(companyWorkHost?.capability.entitled)
  const teammateBridge = workBridge?.teammate
  const companyWorkTeammateSource = useMemo(
    () => companyWorkEntitled && selectedCompanyId && teammateBridge
      ? createCompanyWorkTeammateSource(teammateBridge, selectedCompanyId, { viewerRef: selfMemberRef ?? null }) : undefined,
    [companyWorkEntitled, selectedCompanyId, selfMemberRef, teammateBridge]
  )
  const companyWorkDesignationTarget = useMemo(
    () => companyWorkEntitled && selectedCompanyId ? createCompanyWorkDesignationTargetResolver(workBridge, selectedCompanyId) : undefined,
    [companyWorkEntitled, selectedCompanyId, workBridge]
  )

  const sidebarNeedle = sidebarQuery.trim().toLocaleLowerCase(locale)
  const sidebarFilter = useMemo(() => sidebarNeedle ? (entry: { title: string }) => entry.title.toLocaleLowerCase(locale).includes(sidebarNeedle) : undefined, [locale, sidebarNeedle])
  const categories = useTeamSpaceCategories({
    activeRoomId, companyId: selectedCompanyId ?? '',
    entries: teamSpaceCategoryEntries({
      channels: channelViews ?? [], conversations: profile.conversations ? conversationViews ?? [] : [],
      defaultChannelName: copy.defaultChannelName, rooms, selfMemberRef, someone: copy.someone
    }),
    filter: sidebarFilter, locale,
    names: { favorites: teamCopy.favorites, channels: copy.channels, directMessages: teamCopy.directMessages },
    rooms, snapshot: teamSpaceSidebar
  })

  const conversationPeople = roster.filter(r => r.state === 'active' && !r.self).map(r => ({ memberRef: r.memberRef, name: rosterName(r, copy.someone), handle: r.handle }))
  const showConversationAgain = (companyId: string, conversationId: string) =>
    runMutation({ action: 'conversation-hidden', companyId, conversationId, requestId: requestId(), hidden: false })
  const conversationsUsable = conversationAuthority(conversationsState)

  const openConversation = async (view: CompanyConversationView): Promise<boolean> => {
    if (view.room.state !== 'ready') { return false }
    cancelConvergence()
    const still = companyFence()
    setInboxPane(undefined); setOverviewCompanyId(undefined)
    if (view.hidden && !blocked && conversationsUsable) { await showConversationAgain(view.companyId, view.id) }
    return still() ? openRoom(view.room.roomId, still) : false
  }

  const openPrivateCos = async () => {
    if (activeCreateCosConvergence) { return }
    cancelConvergence()
    const cid = selectedCompanyIdRef.current
    const adapter = companyPrivateCosDesktopAdapter()
    if (!cid || !adapter || !privateCosState) { throw new Error('matrix_company_private_cos_unavailable') }
    const still = companyFence()
    const next = await ensureCompanyPrivateCos(adapter, accountKey, cid, 'dm_open', matrixCompanyPrivateCosSupportsV13(privateCosState.capability) ? locale : undefined)
    if (!still() || next.view.state !== 'ready') { return }
    const target = companyPrivateCosRoom(next, roomsRef.current)
    if (!target) { throw new Error('matrix_company_private_cos_room_unavailable') }
    setInboxPane(undefined); setOverviewCompanyId(undefined)
    patchCompanySpacePreferences(activeCompanyScope, { tab: 'chat' })
    await onOpenChannel(target.id, still)
    if (still() && compact) { setCompactPane('content') }
  }

  const retryPrivateCos = async () => {
    const cid = selectedCompanyIdRef.current
    if (!cid) { return }
    await recheckCompanyPrivateCos(companyPrivateCosDesktopAdapter(), accountKey, cid, locale, { force: true })
  }

  // Folded PrivateCosAutoJoin: accepts bound invite and verifies full post-join room invariants (S5).
  const activePrivateMember = Boolean(selectedCompanyId && visibleSnapshot && selectedCompany && selfRow?.state === 'active')
  useEffect(() => {
    const boundId = companyPrivateCosBoundRoomId(privateCosState)
    if (!boundId || !selectedCompanyId) { return }
    const joined = rooms.find(r => r.id === boundId && r.membership === 'join')
    if (joined) {
      const fullState = joined.roomVersion !== undefined && joined.joinRule !== undefined &&
        joined.historyVisibility !== undefined && joined.powerLevels !== undefined && joined.participants !== undefined
      const key = [accountKey, selectedCompanyId, privateCosState?.view.pair.membershipIncarnation, joined.id, 'verified'].join('\0')
      // Pending crypto is projected as encrypted. Wait for a verdict before leaving and forgetting a room.
      if (!fullState || joined.encryptionPending || privateCosAutoJoinRef.current.verified === key) { return }
      privateCosAutoJoinRef.current.verified = key
      if (companyPrivateCosJoinedRoomMatches(privateCosState, joined)) {
        const cid = selectedCompanyId
        const adapter = companyPrivateCosDesktopAdapter()
        if (!adapter) { return }
        const still = companyFence()
        void (async () => {
          const cap = privateCosState?.capability ?? (await adapter.readPrivateCosCapability(cid))
          await retryBounded(convergenceAttempts, convergenceDelayMs, still, async () =>
            (await loadCompanyPrivateCos(adapter, accountKey, cid, cap))?.view.state === 'ready')
        })().catch(() => {})
      } else {
        void onRejectPrivateCosRoom?.(joined.id)
      }
      return
    }
    if (!activePrivateMember || !privateCosState || privateCosState.availability === 'unavailable' ||
        privateCosState.view.pair.companyPrincipal !== selectedCompanyId || !onAcceptPrivateCosInvite) {
      return
    }
    const invite = rooms.find(r => r.id === boundId && r.membership === 'invite' && r.roomType === MATRIX_COMPANY_PRIVATE_COS_ROOM_TYPE)
    if (!invite) { return }
    const key = [accountKey, selectedCompanyId, privateCosState.view.pair.membershipIncarnation, invite.id].join('\0')
    if (privateCosAutoJoinRef.current.attempted === key) { return }
    privateCosAutoJoinRef.current.attempted = key
    const still = companyFence()
    void onAcceptPrivateCosInvite(invite.id, still).catch(() => {
      if (privateCosAutoJoinRef.current.attempted === key) { privateCosAutoJoinRef.current.attempted = undefined }
    })
  }, [accountKey, activePrivateMember, convergenceAttempts, convergenceDelayMs, onAcceptPrivateCosInvite, onRejectPrivateCosRoom, privateCosState, rooms, selectedCompanyId])

  const convergeToConversation = async (created: CompanyConversationView, scope: number, still: () => boolean) => {
    cancelConvergence()
    setConversationNotice(false)
    const ok = await retryBounded(convergenceAttempts, convergenceDelayMs, () => inScope(scope) && still(), async () => {
      try {
        const st = await loadCompanyConversations(bridge, accountKey, created.companyId, profileRef.current, { quiet: true })
        const cur = st?.conversations.find(i => i.id === created.id)
        if (!inScope(scope) || !still() || cur?.room.state !== 'ready') { return false }
        setOverviewCompanyId(undefined)
        patchCompanySpacePreferences(activeCompanyScope, { tab: 'chat' })
        await onOpenChannel(cur.room.roomId, still)
        if (inScope(scope) && compact && still()) { setCompactPane('content') }
        return true
      } catch { return false }
    })
    if (!ok && inScope(scope) && still()) { setConversationNotice(true) }
  }

  const undelivered = (pending: PendingMessage | undefined) => { if (pending) { setConversationNotice(true) } }
  const sendPendingMessage = async (opened: CompanyConversationView, pending = pendingMessageRef.current) => {
    if (!pending) { return }
    if (pendingMessageRef.current === pending) { pendingMessageRef.current = undefined }
    const view = $companyConversations.get()[teamSpaceKey(accountKey, opened.companyId)]?.conversations.find(i => i.id === opened.id) ?? opened
    if (view.kind !== 'dm' || view.room.state !== 'ready' || !view.participants.some(p => p.memberRef === pending.memberRef)) {
      return undelivered(pending)
    }
    try { await runMatrixCommand({ kind: 'send', roomId: view.room.roomId, body: pending.body }) } catch { undelivered(pending) }
  }
  const conversationOpened = (created: CompanyConversationView, still: () => boolean) => {
    const scope = scopeRef.current
    const pending = pendingMessageRef.current
    pendingMessageRef.current = undefined
    void (async () => {
      if (!still()) { return undelivered(pending) }
      if (created.hidden) { await showConversationAgain(created.companyId, created.id) }
      if (!still()) { return undelivered(pending) }
      await convergeToConversation(created, scope, still)
      if (still()) { await sendPendingMessage(created, pending) } else { undelivered(pending) }
    })().catch(() => undelivered(pending))
  }

  const hideConversation = async (conversationId: string) => {
    const view = conversationViews?.find(i => i.id === conversationId)
    if (!view || blocked || !conversationsUsable) { return }
    const still = companyFence()
    const outcome = await runMutation({ action: 'conversation-hidden', companyId: view.companyId, conversationId, requestId: requestId(), hidden: true })
    if (outcome?.ok && still() && selectedCompanyIdRef.current === view.companyId && view.room.state === 'ready' && view.room.roomId === activeRoomId) {
      void convergeToDefaultChannel(view.companyId, null, scopeRef.current)
    }
  }
  const acceptChannelInvitation = async (view: CompanyChannelView) => {
    if (!visibleSnapshot || !view.admission || blocked) { return }
    await runMutation({
      action: 'channel-command', companyId: visibleSnapshot.company.id, channelId: view.id,
      command: { requestId: requestId(), operation: 'accept', expectedChannelGeneration: view.channelGeneration, expectedAdmissionGeneration: view.admission.generation }
    })
  }
  const restoreChannel = async (channelId: string) => {
    if (!visibleSnapshot || blocked) { return }
    await runChannelCommand(bridge, m => runMutation(m), { companyId: visibleSnapshot.company.id, channelId },
      g => ({ requestId: requestId(), operation: 'restore', expectedChannelGeneration: g.channel }))
  }

  const orderedCompanies = listedCompanies ? orderCompanies(listedCompanies, locale) : []
  const switchCompany = (target: CompanyTarget) => {
    if (mutationPending) { return }
    const next = 'slot' in target ? companyAtSlot(orderedCompanies, target.slot) : steppedCompany(orderedCompanies, selectedCompanyIdRef.current, target.step)
    if (next && next.id !== selectedCompanyIdRef.current) { selectCompany(next.id) }
  }

  const channelLabel = (item: CompanyChannelView) => isDefaultChannel(item) ? copy.defaultChannelName : item.displayName
  const openSearchPane = (query: string) => { cancelConvergence(); searchSerialRef.current += 1; setSearchPane({ query, serial: searchSerialRef.current }) }

  const runIntent = (intent: TeamSpaceIntent, settle?: TeamSpaceIntentRequest['settle']) => {
    if (intent.kind === 'switch-company') { switchCompany(intent.to); return }
    if (intent.kind === 'conversation-add-people') {
      const view = conversationViews?.find(i => i.id === intent.conversationId)
      const add = view && conversationAddPeople(view, conversationsState)
      if (view && add && !blocked && conversationsUsable) { setConversationDialog({ kind: add === 'convert' ? 'convert' : 'add', conversation: view }) }
      return
    }
    if (intent.kind === 'conversation-hide') { void hideConversation(intent.conversationId); return }
    if (intent.kind === 'search') { if (messageSearchReady && intent.query.trim()) { openSearchPane(intent.query.trim()) } return }
    if (intent.kind === 'new-message') {
      const handle = intent.handle?.toLocaleLowerCase()
      const person = handle ? roster.find(r => r.state === 'active' && !r.self && r.handle?.toLocaleLowerCase() === handle) : undefined
      const existing = person ? conversationViews?.find(v => v.kind === 'dm' && v.room.state === 'ready' && v.participants.some(p => p.memberRef === person.memberRef)) : undefined
      const words = intent.message && settle ? intent.message : undefined
      if (!profile.conversations || blocked || (words && !person)) { settle?.('not_taken'); return }
      if (words && pendingMessageRef.current) { settle!('busy'); return }
      if (words && !settle!('taken')) { return }
      if (!words) { undelivered(pendingMessageRef.current) }
      pendingMessageRef.current = person && words ? { memberRef: person.memberRef, body: words } : undefined
      if (existing) {
        const pending = pendingMessageRef.current
        const unopened = () => { if (pendingMessageRef.current === pending) { pendingMessageRef.current = undefined } undelivered(pending) }
        void openConversation(existing).then(ok => ok ? sendPendingMessage(existing, pending) : unopened(), unopened)
      } else {
        setConversationDialog({ kind: 'new', ...(person ? { preselect: person.memberRef } : {}) })
      }
      return
    }
    if (intent.kind === 'open-wallet') {
      const cur = selectedCompanyIdRef.current
      if (cur && intent.companyId === cur && $companyWalletScope.get() === companySpaceScope(accountKey, cur)) { setWalletOpen(true) }
      return
    }
    if (intent.kind === 'invite-members') { if (abilities.invite) { openInvite() } return }
    if (intent.kind === 'channel-members') {
      const ch = channelsMode ? channelViews?.find(v => v.id === intent.channelId) : undefined
      setCompanyMembersPanel(!ch)
      setDialog(ch ? { kind: 'members-panel', channelId: ch.id } : undefined)
      return
    }
    if (!channelsMode) { return }
    if (intent.kind === 'browse-channels') {
      const wanted = intent.query?.toLocaleLowerCase(locale)
      const named = wanted ? channelViews?.find(v => v.room.state === 'ready' && v.admission?.state !== 'invited' && channelLabel(v).toLocaleLowerCase(locale) === wanted && roomsById.get(v.room.roomId)?.membership === 'join') : undefined
      if (named) { openChannelById(named.id) } else { setDialog({ kind: 'browse', ...(intent.query ? { query: intent.query } : {}) }) }
    } else if (intent.kind === 'create-channel') { setDialog({ kind: 'create' }) }
    else if (intent.kind === 'channel-details') { setDialog({ kind: 'details', channelId: intent.channelId, ...(intent.field ? { field: intent.field } : {}), ...(intent.value !== undefined ? { value: intent.value } : {}) }) }
    else if (intent.kind === 'add-people') { setDialog({ kind: 'members', channelId: intent.channelId }) }
    else if (intent.kind === 'leave-channel') { setDialog({ kind: 'leave', channelId: intent.channelId }) }
    else if (intent.kind === 'channel-visibility') { setDialog({ kind: 'visibility', channelId: intent.channelId }) }
    else if (intent.kind === 'archive-channel') { setDialog({ kind: 'archive', channelId: intent.channelId }) }
    else if (intent.kind === 'restore-channel') { void restoreChannel(intent.channelId) }
  }

  useEffect(() => {
    document.documentElement.dataset.teamSpaceFaces = ''
    return () => { delete document.documentElement.dataset.teamSpaceFaces }
  }, [])
  const intentRequest = useStore($teamSpaceIntent)
  const intentSeenRef = useRef(intentRequest?.id)
  const runIntentRef = useRef(runIntent)
  runIntentRef.current = runIntent
  useEffect(() => {
    if (!intentRequest || intentSeenRef.current === intentRequest.id) { return }
    intentSeenRef.current = intentRequest.id
    runIntentRef.current(intentRequest.intent, intentRequest.settle)
  }, [intentRequest])

  const visibleInvitations = (visibleDirectory?.invitations ?? []).filter(i => !(inviteInbox?.accountKey === accountKey && inviteInbox.dismissed.has(i.id)))
  const companyUnavailable = snapshotError === 'denied' || snapshotError === 'missing'
  const showingOverview = Boolean(selectedCompanyId && overviewCompanyId === selectedCompanyId)
  const showingActivity = inboxPane === 'activity' && !showingOverview
  const showingThreads = inboxPane === 'threads' && !showingOverview
  const showingSaved = inboxPane === 'saved' && !showingOverview
  const showingDrafts = inboxPane === 'drafts' && !showingOverview
  const activePrivateCosRoom = companyPrivateCosRoom(privateCosState, rooms)
  const activeChannelRoom = activeRoomId ? roomsById.get(activeRoomId) : undefined
  const activeCreateCosConvergence =
    createCosConvergence &&
    createCosConvergence.accountKey === accountKey &&
    createCosConvergence.companyId === selectedCompanyId
      ? createCosConvergence
      : undefined

  useEffect(() => {
    if (activeCompanyTab !== 'chat' && activeCreateCosConvergence) {
      cancelConvergence()
    }
  }, [activeCompanyTab, activeCreateCosConvergence, cancelConvergence])

  const activityRooms: CompanyActivityRoomLabel[] = [
    ...(channelViews ?? []).flatMap(i => i.room.state === 'ready' && roomsById.get(i.room.roomId)?.membership === 'join'
      ? [{ roomId: i.room.roomId, kind: 'channel' as const, name: isDefaultChannel(i) ? copy.defaultChannelName : i.displayName }] : []),
    ...(conversationViews ?? []).flatMap(v => v.room.state === 'ready' && roomsById.get(v.room.roomId)?.membership === 'join'
      ? [{ roomId: v.room.roomId, kind: 'conversation' as const, name: conversationTitle(v, selfMemberRef, copy.someone) }] : [])
  ]
  const directoryAdmitted = Boolean(channelViews && (!profile.conversations || conversationViews))
  const directoryRoomIds = directoryAdmitted ? [
    ...(channelViews ?? []).flatMap(v => v.room.state === 'ready' && v.admission?.state !== 'invited' ? [v.room.roomId] : []),
    ...(conversationViews ?? []).flatMap(v => v.room.state === 'ready' ? [v.room.roomId] : [])
  ] : null
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const searchAdmittedRoomIds = useMemo(() => directoryRoomIds, [directoryRoomIds === null ? null : directoryRoomIds.join('\n')])

  const activeRoomAdmitted = companyTranscriptAdmitted({
    room: activeChannelRoom, companyId: selectedCompanyId,
    admittedRoomIds: activityRooms.map(r => r.roomId),
    directoryReady: Boolean(channelViews && (!profile.conversations || conversationViews))
  })
  const activeBinding = activeChannelRoom?.companyChannel ?? activeChannelRoom?.companyConversation
  const activeRoomWithdrawn = Boolean(activeRoomId && activeBinding && activeBinding.companyId === selectedCompanyId &&
    !isCompanyPrivateCosClaim(activeChannelRoom) && directoryRoomIds && !directoryRoomIds.includes(activeRoomId))
  const withdrawnRoomRef = useRef<string | undefined>(undefined)
  useEffect(() => {
    if (!activeRoomWithdrawn || !activeRoomId || !selectedCompanyId) { withdrawnRoomRef.current = undefined; return }
    if (withdrawnRoomRef.current === activeRoomId) { return }
    withdrawnRoomRef.current = activeRoomId
    closeChannelInfoUnlessFor(null)
    if (['thread', 'pins'].includes($teamSpaceDetailPane.get() ?? '')) { $teamSpaceDetailPane.set(null) }
    void convergeToDefaultChannel(selectedCompanyId, null, scopeRef.current)
  }, [activeRoomId, activeRoomWithdrawn, closeChannelInfoUnlessFor, convergeToDefaultChannel, selectedCompanyId])

  const channelContentVerified = (!isCompanyPrivateCosClaim(activeChannelRoom) || activePrivateCosRoom?.id === activeRoomId) && activeRoomAdmitted
  const boundChannelSelected = Boolean(channelContent) && channelContentVerified && !showingOverview && !activeCreateCosConvergence && (!preferredCompanyId || preferredCompanyId === selectedCompanyId)
  const boundChannelVisible = boundChannelSelected && !inboxPane && activeCompanyTab === 'chat'
  const channelOpenError = channelOpenFailure?.companyId === selectedCompanyId ? channelOpenFailure : undefined
  const visibleChannelContent = boundChannelSelected && !channelOpenError ? channelContent : undefined

  const authorizedThreads = authorizedCompanyThreads(threads, selectedCompanyId ?? '', activityRooms)
  const authorizedDrafts = authorizedCompanyDrafts(drafts.records, activityRooms)
  companyInboxAuthorizationRef.current = {
    companyId: selectedCompanyId,
    roomIds: new Set(activityRooms.map(r => r.roomId)),
    threadKeys: new Set(authorizedThreads.map(companyThreadKey)),
    draftKeys: new Set(authorizedDrafts.map(d => matrixDraftKey({ roomId: d.room_id, threadRootId: d.thread_root_id })))
  }

  const savedContent = showingSaved ? (
    <SavedMessagesView
      accountKey={accountKey}
      admissionKey={`${selectedCompanyId ?? ''}\n${searchAdmittedRoomIds?.join('\n') ?? 'pending'}`}
      admitted={(message, readAt) => message.companyId === selectedCompanyId
        ? Boolean(searchAdmittedRoomIds?.includes(message.room_id))
        : crossCompanySavedRowAdmitted({ companyId: message.companyId, room: roomsById.get(message.room_id), readAt, now: admissionNow })}
      companies={orderedCompanies}
      key={accountKey}
      onOpen={async m => { if (!onOpenSavedMessage) { throw new Error('matrix_saved_message_unavailable') } await onOpenSavedMessage(m); setInboxPane(undefined) }}
      saved={savedMessages}
    />
  ) : undefined

  const activityContent = showingActivity && selectedCompanyId ? (
    <CompanyActivityView
      companyId={selectedCompanyId}
      items={activity}
      key={`${accountKey}:${selectedCompanyId}`}
      onLoadOlderMentions={onLoadOlderCompanyMentions && activityRooms.length ? from => onLoadOlderCompanyMentions(selectedCompanyId, activityRooms.map(r => r.roomId), from) : undefined}
      onOpen={async item => {
        if (!onOpenActivityItem) { throw new Error('matrix_company_activity_unavailable') }
        const still = companyInboxFence(item)
        if (!still()) { throw new Error('matrix_company_activity_unavailable') }
        await onOpenActivityItem(item, still)
        if (still()) { setInboxPane(undefined) }
      }}
      redactedEventIds={redactedEventIds}
      rooms={activityRooms}
    />
  ) : undefined

  const threadsContent = showingThreads && selectedCompanyId ? (
    <CompanyThreadsView
      companyId={selectedCompanyId}
      key={`${accountKey}:${selectedCompanyId}`}
      onFollow={async (thread, followed) => {
        if (!onFollowCompanyThread) { throw new Error('matrix_company_thread_unavailable') }
        const still = companyInboxFence(thread, companyThreadKey(thread))
        if (still()) { await onFollowCompanyThread(thread, followed, still) }
      }}
      onLoadOlder={onLoadOlderCompanyThreads && activityRooms.length ? () => onLoadOlderCompanyThreads(selectedCompanyId, activityRooms.map(r => r.roomId)) : undefined}
      onOpen={async thread => {
        if (!onOpenCompanyThread) { throw new Error('matrix_company_thread_unavailable') }
        const still = companyInboxFence(thread, companyThreadKey(thread))
        if (!still()) { return }
        await onOpenCompanyThread(thread, still)
        if (still()) { setInboxPane(undefined) }
      }}
      onRead={async thread => {
        if (!onReadCompanyThread) { throw new Error('matrix_company_thread_unavailable') }
        const still = companyInboxFence(thread, companyThreadKey(thread))
        if (still()) { await onReadCompanyThread(thread, still) }
      }}
      rooms={activityRooms}
      threads={threads}
    />
  ) : undefined

  const scheduledPosts = useScheduledPostsBridge(bridge, true, accountKey)
  const draftsContent = showingDrafts && selectedCompanyId ? (
    <CompanyDraftsView
      drafts={{ ...drafts, records: authorizedDrafts }}
      key={`${accountKey}:${selectedCompanyId}`}
      onDelete={onPurgeCompanyDraft ? async d => { if (!companyDraftFence(d)()) { throw new Error('matrix_company_draft_unavailable') } return await onPurgeCompanyDraft(d) } : undefined}
      onOpen={async d => {
        if (!onOpenCompanyDraft) { throw new Error('matrix_company_draft_unavailable') }
        const still = companyDraftFence(d)
        if (!still()) { throw new Error('matrix_company_draft_unavailable') }
        await onOpenCompanyDraft(d, still)
        if (still()) { setInboxPane(undefined) }
      }}
      onSendNow={onSendCompanyDraft ? async d => { if (!companyDraftFence(d)()) { throw new Error('matrix_company_draft_unavailable') } await onSendCompanyDraft(d) } : undefined}
      rooms={activityRooms}
      scheduled={scheduledPosts ? { bridge: scheduledPosts, companyId: selectedCompanyId, accountKey } : undefined}
    />
  ) : undefined

  const visibleMainContent = visibleChannelContent || activityContent || threadsContent || savedContent || draftsContent ? (
    <>
      {visibleChannelContent && <div className={inboxPane ? 'hidden' : 'contents'}>{visibleChannelContent}</div>}
      {activityContent}
      {threadsContent}
      {savedContent}
      {draftsContent}
    </>
  ) : undefined

  const openedChannelWaiting = Boolean(openedChannel && openedChannel.companyId === selectedCompanyId && !boundChannelSelected)
  const channelPaneStatus = showingOverview ? null : openingRoomId ? (
    <div className="m-auto grid justify-items-center gap-3 py-16" data-matrix-company-channel-pane="opening">
      <Loader className="size-6" label={copy.loadingChannels} />
    </div>
  ) : channelOpenError ? (
    <div className="m-auto grid justify-items-center gap-3 py-16 text-center" data-matrix-company-channel-pane="failed" role="alert">
      <p className="text-sm text-(--atum-ink)">{revampCopy.channelFailed}</p>
      <Button onClick={() => void openRoom(channelOpenError.roomId)} size="sm" variant="secondary">{revampCopy.tryAgain}</Button>
    </div>
  ) : convergeNotice || openedChannelWaiting ? (
    <div className="m-auto grid justify-items-center gap-3 py-16 text-center" data-matrix-company-channel-pane="preparing" role="status">
      <Loader aria-hidden className="size-5" label={revampCopy.preparingChannel} role="presentation" size="sm" />
      <p className="text-sm text-(--atum-ink-muted)">{revampCopy.preparingChannel}</p>
    </div>
  ) : null

  const overviewBackground = showingOverview && (!preferredCompanyId || preferredCompanyId === selectedCompanyId) && channelContentVerified ? channelContent : undefined
  const compactRoomId = inboxPane ?? (activeCreateCosConvergence ? `create-cos:${activeCreateCosConvergence.companyId}` : visibleMainContent ? activeRoomId ?? null : null)

  useEffect(() => { setOverviewCompanyId(undefined) }, [activeRoomId])
  useEffect(() => {
    if (!selectedCompanyId || !activeRoomId || !channelViews) { return }
    const active = channelViews.find(i => i.room.state === 'ready' && i.room.roomId === activeRoomId)
    if (active) { writeLastChannelId(accountKey, selectedCompanyId, active.id) }
  }, [accountKey, activeRoomId, channelViews, selectedCompanyId])
  useEffect(() => {
    if (overviewRequestSeenRef.current === overviewRequest) { return }
    overviewRequestSeenRef.current = overviewRequest
    if (selectedCompanyId) {
      cancelConvergence()
      setOverviewCompanyId(selectedCompanyId)
      if (compact) { setCompactPane('content') }
    }
  }, [cancelConvergence, compact, overviewRequest, selectedCompanyId])

  const companyRoomKey = rooms
    .filter(r => (r.companyChannel?.companyId === selectedCompanyId || r.companyConversation?.companyId === selectedCompanyId || r.companyPrivateCos?.companyId === selectedCompanyId) && r.membership !== 'leave')
    .map(r => r.id).sort().join('\n')
  const companyRoomKeyRef = useRef(companyRoomKey)
  useEffect(() => {
    if (companyRoomKeyRef.current === companyRoomKey) { return }
    companyRoomKeyRef.current = companyRoomKey
    if (selectedCompanyId && !pendingLoading && !activeMutation) { void quietRefresh(scopeRef.current) }
  }, [activeMutation, companyRoomKey, pendingLoading, quietRefresh, selectedCompanyId])

  useEffect(() => {
    if (!overviewSection || !showingOverview || !visibleSnapshot) { return }
    document.querySelector<HTMLElement>(overviewSection === 'members' ? '[data-matrix-company-members]' : '[data-matrix-company-avatar-settings], [data-matrix-company-policy]')?.scrollIntoView?.({ block: 'start' })
    setOverviewSection(undefined)
  }, [overviewSection, showingOverview, visibleSnapshot])

  const channelOrderKey = (channelViews ?? []).filter(i => i.room.state === 'ready' && i.state !== 'archived').map(i => i.room.state === 'ready' ? i.room.roomId : '').join('\n')
  useEffect(() => {
    $companyChannelOrder.set(channelOrderKey ? channelOrderKey.split('\n') : [])
    $companyChannelCompanyId.set(channelOrderKey ? selectedCompanyId : undefined)
  }, [channelOrderKey, selectedCompanyId])
  useEffect(() => () => { $companyChannelOrder.set([]); $companyChannelCompanyId.set(undefined) }, [])
  useEffect(() => { onChannelVisibilityChange?.(boundChannelVisible && (!compact || compactPane === 'content')) }, [boundChannelVisible, compact, compactPane, onChannelVisibilityChange])
  useEffect(() => () => onChannelVisibilityChange?.(false), [onChannelVisibilityChange])

  useEffect(() => {
    if (!compact) { return }
    if (showingOverview) { compactRoomRef.current = null; setCompactPane('content') }
    else if (!compactRoomId) { compactRoomRef.current = null; setCompactPane('sidebar') }
    else if (compactRoomRef.current !== compactRoomId) { compactRoomRef.current = compactRoomId; setCompactPane('content') }
  }, [compact, compactRoomId, showingOverview])

  useEffect(() => {
    if (!compact) { return }
    const frame = requestAnimationFrame(() => {
      if (compactPane === 'content') { backToChannelsRef.current?.focus({ preventScroll: true }) }
      else { (document.querySelector<HTMLElement>('[data-matrix-company-sidebar] [aria-current="page"]') ?? overviewButtonRef.current)?.focus({ preventScroll: true }) }
    })
    return () => cancelAnimationFrame(frame)
  }, [compact, compactPane])

  useEffect(() => {
    if (!visibleDirectory) { return }
    const prefLeft = Boolean(preferredCompanyId && leftCompanyIdsRef.current.has(preferredCompanyId))
    const listed = visibleDirectory.companies.filter(c => !leftCompanyIdsRef.current.has(c.id))
    const preferred = preferredCompanyId && !prefLeft ? listed.find(c => c.id === preferredCompanyId) : undefined
    if (preferred) {
      const prefChanged = followedPreferredCompanyRef.current !== preferredCompanyId
      followedPreferredCompanyRef.current = preferredCompanyId
      if (prefChanged && preferred.id !== selectedCompanyId) {
        autoSelectedCompanyRef.current = preferred.id; selectCompany(preferred.id, false); return
      }
    } else if (!preferredCompanyId || prefLeft) {
      followedPreferredCompanyRef.current = preferredCompanyId
    }
    if (selectedCompanyId !== undefined) { return }
    const next = preferred ?? initialCompany(orderCompanies(listed, locale), {
      activity: companyActivity(roomsRef.current), excluded: leftCompanyIdsRef.current, lastUsedId: readLastCompanyId(accountKey)
    })
    if (!next || autoSelectedCompanyRef.current === next.id) { return }
    autoSelectedCompanyRef.current = next.id
    const active = roomsRef.current.find(r => r.id === activeRoomId)
    const activeCompanyId = active?.companyChannel?.companyId ?? active?.companyConversation?.companyId ?? active?.companyPrivateCos?.companyId
    selectCompany(next.id, !preferred && activeCompanyId !== next.id)
  }, [accountKey, activeRoomId, leftVersion, locale, preferredCompanyId, selectCompany, selectedCompanyId, visibleDirectory])

  const quietRefreshRef = useRef(quietRefresh)
  quietRefreshRef.current = quietRefresh
  refreshHeldRef.current = Boolean(pendingLoading || activeMutation)

  useEffect(() => {
    const reconnected = () => {
      markCompanyChannelsUnverified(accountKey); markCompanyConversationsUnverified(accountKey)
      if (refreshHeldRef.current) { reconnectPendingRef.current = true; return }
      void quietRefreshRef.current(scopeRef.current, { restart: true })
    }
    window.addEventListener('online', reconnected)
    return () => window.removeEventListener('online', reconnected)
  }, [accountKey])

  useEffect(() => {
    if (pendingLoading || activeMutation) { return }
    const scope = scopeRef.current
    if (reconnectPendingRef.current) { reconnectPendingRef.current = false; void quietRefreshRef.current(scope, { restart: true }) }
    const quiet = () => {
      if (!document.hidden && document.visibilityState !== 'hidden') { void quietRefreshRef.current(scopeRef.current) }
    }
    const stopTimer = startVisibleInterval(quiet, directoryError || channelsState?.stale ? 15_000 : 60_000)
    window.addEventListener('focus', quiet)
    return () => { stopTimer(); window.removeEventListener('focus', quiet) }
  }, [activeMutation, pendingLoading, directoryError, channelsState?.stale])

  const fundingRecoveryDisabled = !fundingEnabled && retryMutation?.action === 'funding'
  const conversationsRecoveryDisabled = !profile.conversations && Boolean(retryMutation?.action.startsWith('conversation-'))
  const projectSourcesRecoveryDisabled = !projectSourcesEnabled && retryMutation !== undefined && isProjectSourceMutation(retryMutation)
  useEffect(() => { if (visibleSnapshot && selectedProjectId && !selectedProject) { clearProjectSelection() } }, [clearProjectSelection, selectedProject, selectedProjectId, visibleSnapshot])

  const channelStatus = (
    <>
      {channelsLoading && !channelViews && <Loader className="m-2 size-5" label={copy.loadingChannels} size="sm" />}
      {channelsError && <p className="px-2 text-xs text-destructive" role="alert">{companyErrorText(channelsError, copy)}</p>}
      {channelsStale && !channelsError && (
        <p className="px-2 text-xs text-(--atum-ink-muted)" data-matrix-company-channels-stale role="status">
          {channelsLoading ? copy.loadingChannels : copy.unavailable}
        </p>
      )}
    </>
  )

  const unreadOf = (cid: string) => companyBadge(companyUnread(rooms, cid), cid === selectedCompanyId)
  const menuCompanies = orderedCompanies.map(item => ({
    id: item.id, displayName: item.displayName, role: item.role,
    avatarUrl: companyAvatarUrls[item.id], badge: unreadOf(item.id)
  }))
  const canCreateMore = visibleDirectory?.schemaVersion === 2 && visibleDirectory.canCreate
  const menuAllowed = {
    create: canCreateMore,
    invite: Boolean(visibleSnapshot && abilities.invite),
    leave: Boolean(visibleSnapshot && selfRow && canLeaveCompany),
    members: Boolean(visibleSnapshot),
    overview: Boolean(selectedCompanyId),
    settings: Boolean(visibleSnapshot && (abilities.editPolicy || projectsEnabled)),
    wallet: Boolean(companyDesktopAvailable && selectedCompanyId && isAdmin)
  }
  const walletScope = menuAllowed.wallet && selectedCompanyId ? companySpaceScope(accountKey, selectedCompanyId) : null
  useEffect(() => {
    $companyWalletScope.set(walletScope)
    return () => { if ($companyWalletScope.get() === walletScope) { $companyWalletScope.set(null) } }
  }, [walletScope])
  const companyTitle = !companyUnavailable && selectedCompany ? selectedCompany.displayName : copy.title
  const companyAvatarUrl = selectedCompanyId ? companyAvatarUrls[selectedCompanyId] : undefined
  const companyBotName = useCompanyBotName(accountKey, selectedCompanyId ?? undefined)
  const createCosPane = activeCreateCosConvergence && !showingOverview && !inboxPane ? (
    <CompanyCreateCosPane
      botName={activeCreateCosConvergence.agentDisplayName?.trim() || companyBotName}
      companyName={visibleSnapshot?.company.displayName ?? companyTitle}
      defaultChannelLabel={activeCreateCosConvergence.defaultChannelId ? copy.defaultChannelName : undefined}
      errorCode={activeCreateCosConvergence.errorCode}
      onOpenDefaultChannel={activeCreateCosConvergence.defaultChannelId ? () => {
        void convergeToDefaultChannel(
          activeCreateCosConvergence.companyId,
          activeCreateCosConvergence.defaultChannelId,
          scopeRef.current
        )
      } : undefined}
      onRetry={() => {
        void convergeAfterCreate(
          activeCreateCosConvergence.companyId,
          activeCreateCosConvergence.defaultChannelId,
          scopeRef.current,
          { isRetry: true, retryRequestId: activeCreateCosConvergence.retryRequestId }
        )
      }}
      phase={activeCreateCosConvergence.phase}
      retrying={activeCreateCosConvergence.retrying}
    />
  ) : null
  const billingAvailable = menuAllowed.wallet || Boolean(projectsEnabled && canCreateProject && fundingEnabled)
  const workspaceSettingsAvailable = Boolean(abilities.editPolicy || projectsEnabled)
  const settingsSections = useMemo(() => ([
    ['people', revampCopy.people, Boolean(snapshot11)],
    ['workspace', revampCopy.workspace, workspaceSettingsAvailable],
    ['ai', revampCopy.ai, Boolean(visibleSnapshot)],
    ['billing', revampCopy.billing, billingAvailable]
  ] as const).filter(([, , shown]) => shown).map(([id, label]) => [id, label] as const), [billingAvailable, revampCopy, snapshot11, visibleSnapshot, workspaceSettingsAvailable])
  const currentSettingsSection = settingsSections.some(([id]) => id === settingsSection) ? settingsSection : (settingsSections[0]?.[0] ?? 'people')

  // Publish the same tabs the workspace actually renders. A previous workspace must never clear a newer one's summary.
  const settingsSummary = useMemo(() => {
    if (!visibleSnapshot || !selectedCompany || companyUnavailable) { return null }
    return {
      accountKey, scope: activeCompanyScope, companyName: visibleSnapshot.company.displayName, role: viewerRole,
      tabs: settingsSections.map(([id]) => id)
    }
  }, [accountKey, activeCompanyScope, companyUnavailable, selectedCompany, settingsSections, viewerRole, visibleSnapshot])
  useEffect(() => {
    if (!settingsSummary) { return }
    $teamSpaceSettingsSummary.set(settingsSummary)
    return () => { if ($teamSpaceSettingsSummary.get() === settingsSummary) { $teamSpaceSettingsSummary.set(null) } }
  }, [settingsSummary])

  const settingsOpenRequest = useStore($teamSpaceSettingsOpen)
  useEffect(() => {
    if (!settingsOpenRequest || $teamSpaceSettingsOpen.get() !== settingsOpenRequest) { return }
    $teamSpaceSettingsOpen.set(null)
    if (settingsSummary?.scope === settingsOpenRequest.scope && settingsSummary.tabs.includes(settingsOpenRequest.tab)) {
      openOverview('settings', settingsOpenRequest.tab)
    }
  }, [openOverview, settingsOpenRequest, settingsSummary])

  const settingsShows = (section: TeamSpaceSettingsTab) => !showingOverview || currentSettingsSection === section
  const hiringAvailable = companySpaceTabIds(companyMarketplaces[activeCompanyScope]).includes('marketplace')
  const messageSearchReady = Boolean(searchEnabled && bridge.search && bridge.open && onOpenSearchResult && visibleSnapshot)
  const visibleActivity = authorizedCompanyActivity(activity, selectedCompanyId ?? '', activityRooms)
  const unreadActivity = visibleActivity.filter(i => i.unread)
  const activityBadge = companyBadge({ mentions: unreadActivity.filter(i => i.kind === 'mention').length, unread: unreadActivity.some(i => i.kind === 'thread_reply') })
  const sidebarEntries = teamSpaceSidebarEntryVisibility({ threads: authorizedThreads.length, saved: savedMessages.records.length, drafts: authorizedDrafts.length })
  const threadsBadge = companyBadge(companyThreadsAttention(authorizedThreads))
  const neutralPanelWanted = useStore($matrixRightPanel).workplace
  const detailHolder = useStore($teamSpaceDetailPane)
  const neutralChannel = !compact && neutralPanelWanted && !detailHolder && activeCompanyTab === 'chat' && !showingOverview && !inboxPane
    ? channelViews?.find(i => i.room.state === 'ready' && i.room.roomId === activeRoomId)
    : undefined

  const teamSpacePlusItems: MatrixPlusMenuItem[] = [
    ...((channelsMode ? abilities.createChannel : canCreateChannel) && visibleSnapshot ? [{
      id: 'channel', label: plusCopy.newChannel, icon: <Hash aria-hidden />,
      onSelect: () => { if (channelsMode) { setDialog({ kind: 'create' }) } else { setChannelComposerOpen(true); setChannelName('') } }
    }] : []),
    ...(profile.conversations && visibleSnapshot ? [{
      id: 'message', label: plusCopy.newMessage, icon: <MessageCircle aria-hidden />, shortcut: '⌘N',
      onSelect: () => setConversationDialog({ kind: 'new' })
    }] : []),
    ...(selectedCompanyId && visibleSnapshot ? [{
      id: 'task', label: plusCopy.newTask, icon: <CheckCircle2 aria-hidden />,
      onSelect: () => { requestCompanyBoardNewTask(); patchCompanySpacePreferences(activeCompanyScope, { tab: 'board' }); if (compact) { setCompactPane('content') } }
    }] : []),
    ...(menuAllowed.invite ? [{ id: 'people', label: plusCopy.addPeople, icon: <UserPlus aria-hidden />, separated: true, onSelect: openInvite }] : [])
  ]

  type SidebarCategorized = Parameters<typeof ChannelSections>[0]['categorized']
  const nonChannelActive = showingOverview || Boolean(inboxPane)
  const channelSectionsFor = (categorized?: SidebarCategorized) => (
    <ChannelSections
      abilities={abilities} activeRoomId={activeRoomId} bottom={channelStatus} categorized={categorized}
      onAcceptInvitation={v => void acceptChannelInvitation(v)} onBrowse={() => setDialog({ kind: 'browse' })}
      onCreate={() => setDialog({ kind: 'create' })} onOpen={v => { setOverviewCompanyId(undefined); void openChannel(v) }}
      openingRoomId={openingRoomId} query={sidebarQuery} rooms={rooms} showingOverview={nonChannelActive} views={channelViews ?? []}
    />
  )
  const conversationSectionsFor = (categorized?: SidebarCategorized) => (
    <>
      <ConversationSections
        activeRoomId={activeRoomId} busy={blocked || (profile.conversations && !conversationsUsable)} categorized={categorized}
        conversations={profile.conversations ? conversationViews ?? [] : []}
        failed={profile.conversations && Boolean(conversationsState?.error || conversationsState?.stale)}
        loading={profile.conversations && (conversationsState?.loading ?? !conversationsState)}
        notesAccountKey={`${accountKey}:${selectedCompanyId}`} notesSelf={matrixCompanyNotesSelf(notesSelf, selectedCompanyId)} notesSelfAvatar={notesSelfAvatar}
        onNew={profile.conversations ? () => setConversationDialog({ kind: 'new' }) : undefined}
        onOpen={v => void openConversation(v)}
        onOpenNotesSelf={onOpenNotesSelf ? async () => {
          if (!selectedCompanyId) { return }
          cancelConvergence()
          patchCompanySpacePreferences(activeCompanyScope, { tab: 'chat' })
          await onOpenNotesSelf(selectedCompanyId)
          setOverviewCompanyId(undefined); setInboxPane(undefined); setCompactPane('content')
        } : undefined}
        onOpenPrivateCos={privateCosState && !activeCreateCosConvergence ? openPrivateCos : undefined}
        onRetryPrivateCos={retryPrivateCos}
        openingRoomId={openingRoomId}
        privateCos={privateCosState}
        privateCosAccountKey={`${accountKey}:${selectedCompanyId}`}
        {...(selectedCompanyId ? { companyBot: { accountKey, companyId: selectedCompanyId } } : {})}
        privateCosStatus={privateCosStatus}
        query={sidebarQuery} rooms={rooms} selfMemberRef={selfMemberRef} showingOverview={nonChannelActive}
      />
      {conversationNotice && <p className="px-2 text-xs text-(--atum-ink-muted)" data-matrix-company-conversation-notice role="status">{teamCopy.conversationNotReady}</p>}
    </>
  )

  const categoriesOn = Boolean(channelsMode && visibleSnapshot)
  const legacyChannels = listedCompanies?.length === 0 ? null : (
    <div data-matrix-company-channels>
      <TeamSpaceSidebarSection
        action={canCreateChannel ? (
          <Button aria-expanded={channelComposerOpen} aria-label={copy.createChannel} onClick={() => { setChannelComposerOpen(o => !o); setChannelName('') }} size="icon-xs" variant="ghost">
            <Plus aria-hidden />
          </Button>
        ) : undefined}
        title={copy.channels}
      >
        {channelStatus}
        {channelViews && (channelViews.length === 0 ? (
          <p className="px-2 py-1 text-sm text-(--atum-ink-muted)">{copy.noChannels}</p>
        ) : channelViews.map(item => {
          const label = channelLabel(item)
          const selected = item.room.state === 'ready' && item.room.roomId === activeRoomId
          const st = item.state === 'archived' ? 'archived' : item.room.state
          const badge = item.room.state === 'ready' ? companyRoomBadge(roomsById.get(item.room.roomId)) : null
          return (
            <div data-matrix-company-channel-row key={item.id}>
              <TeamSpaceSidebarRow
                ariaLabel={item.room.state === 'ready' ? copy.openChannel(label) : undefined}
                disabled={item.room.state !== 'ready'} icon={<Hash />} label={label}
                muted={Boolean(item.room.state === 'ready' && roomsById.get(item.room.roomId)?.muted)}
                onSelect={() => { setOverviewCompanyId(undefined); void openChannel(item) }}
                selected={selected && !nonChannelActive}
                trailing={st === 'ready' ? (badge ? <RosterBadge badge={badge} /> : undefined) : copy.channelState(st)}
                unread={badge !== null}
              />
            </div>
          )
        }))}
        {canCreateChannel && channelComposerOpen && visibleSnapshot && (
          <form aria-label={copy.createChannel} className="grid gap-2 px-2 pt-2" onSubmit={e => {
            e.preventDefault()
            const displayName = channelName.trim()
            if (displayName && !retryMutation) { void runMutation({ action: 'create-channel', companyId: visibleSnapshot.company.id, requestId: requestId(), displayName }) }
          }}>
            <Input aria-label={copy.channelName} autoFocus disabled={mutationPending} maxLength={160} onChange={e => setChannelName(e.target.value)} value={channelName} />
            <div className="flex gap-1">
              <Button disabled={mutationPending || Boolean(retryMutation) || !channelName.trim()} size="sm" type="submit">{copy.createChannel}</Button>
              <Button onClick={() => setChannelComposerOpen(false)} size="sm" type="button" variant="text">{copy.cancel}</Button>
            </div>
          </form>
        )}
      </TeamSpaceSidebarSection>
    </div>
  )

  const sidebarSections = categories.layout.map(section => {
    const chrome = categories.sectionChrome(section)
    const categorized = categoriesOn ? { section: chrome, row: categories.rowFor } : undefined
    if (section.category.kind === 'channels') { return <Fragment key={section.category.id}>{channelsMode ? channelSectionsFor(categorized) : legacyChannels}</Fragment> }
    if (section.category.kind === 'direct_messages') { return visibleSnapshot ? <Fragment key={section.category.id}>{conversationSectionsFor(categorized)}</Fragment> : null }
    if (!categoriesOn || (section.category.kind === 'favorites' && section.entries.length === 0)) { return null }
    return (
      <TeamSpaceCategorySection chrome={chrome} key={section.category.id} renderRow={entry => entry.view.type === 'channel' ? (
        <ChannelSidebarRow chrome={categories.rowFor(entry.roomId)} key={entry.roomId} label={entry.title}
          onOpen={v => { setOverviewCompanyId(undefined); void openChannel(v) }} room={roomsById.get(entry.roomId)}
          selected={entry.roomId === activeRoomId && !nonChannelActive} view={entry.view.view} />
      ) : (
        <ConversationSidebarRow busy={blocked || (profile.conversations && !conversationsUsable)} chrome={categories.rowFor(entry.roomId)}
          key={entry.roomId} onOpen={v => void openConversation(v)} room={roomsById.get(entry.roomId)}
          selected={entry.roomId === activeRoomId && !nonChannelActive} selfMemberRef={selfMemberRef} title={entry.title} view={entry.view.view} />
      )} section={section}
      title={teamSpaceCategoryTitle(section.category, { favorites: teamCopy.favorites, channels: copy.channels, directMessages: teamCopy.directMessages })} />
    )
  })

  return (
    <section aria-label={copy.title} className="relative flex min-h-0 flex-1 overflow-hidden" data-matrix-company-workspace
      data-workspace-theme={workspaceTheme.theme?.state} style={themeStyle} {...ATUM_RIGHT_HOST}>
      <TeamSpaceSidebar compactFull={compact && compactPane === 'sidebar'}
        footer={
          <div className="atum-panel-foot" data-matrix-company-title data-team-space-foot>
            {orderedCompanies.length > 0 ? (
              <CompanyMenu
                allowed={menuAllowed} companies={menuCompanies} currentId={selectedCompanyId} disabled={mutationPending}
                onCreate={() => setCreateCompanyOpen(true)} onInvite={openInvite}
                onLeave={() => { if (selfRow) { setConfirmMember({ kind: 'leave', memberRef: selfRow.memberRef, name: rosterName(selfRow, copy.someone) }) } }}
                onOverview={() => openOverview()} onSettings={() => openOverview('settings')}
                onSwitch={cid => selectCompany(cid)} onWallet={() => setWalletOpen(true)}
                peopleRoles={peopleRoles.menuEntry} side="top"
              >
                <button className="atum-panel-foot-action !text-(--atum-ink)" data-matrix-company-menu-trigger ref={overviewButtonRef} type="button">
                  {companyAvatarUrl
                    ? <img alt="" className="atum-avatar size-6 shrink-0 object-cover" data-face="app" src={companyAvatarUrl} />
                    : <span aria-hidden className="atum-avatar grid size-6 shrink-0 place-items-center bg-(--ak-ink) text-[0.6875rem] font-semibold text-(--ak-on-ink)" data-face="app">{companyInitials(companyTitle, locale)}</span>}
                  <h1 className="min-w-0 truncate text-(length:--atum-t-ui) font-medium">{companyTitle}</h1>
                  <ChevronUpDown aria-hidden className="size-4 shrink-0 text-(--ak-ink-3)" />
                </button>
              </CompanyMenu>
            ) : (
              <button aria-label={copy.companyOverview} className="atum-panel-foot-action !text-(--atum-ink)" disabled ref={overviewButtonRef} type="button">
                <h1 className="min-w-0 truncate text-(length:--atum-t-ui) font-medium">{companyTitle}</h1>
              </button>
            )}
            {selectedCompanyId && <ActivityButton badge={activityBadge} label={activityCopy(locale).title} onOpen={() => openInbox('activity')} selected={showingActivity} />}
            {menuAllowed.invite && (
              <Tip label={plusCopy.addPeople}>
                <button aria-label={plusCopy.addPeople} className="ak-iconbtn ak-iconbtn--sm" data-team-space-invite-teammates disabled={mutationPending} onClick={openInvite} type="button">
                  <UserPlus aria-hidden className="ak-icon" />
                </button>
              </Tip>
            )}
            {selectedCompanyId && <MatrixScreenPreferencesButton data-team-space-settings label={plusCopy.settings} onOpen={() => requestMatrixSettings('teamSpace')} />}
          </div>
        }
        hidden={compact && compactPane === 'content'} label={copy.channels} resizeLabel={copy.resizeSidebar} scope={accountKey}>
        <div className="grid gap-(--ak-s1)" data-matrix-company-sidebar-search>
          <div className="flex min-w-0 items-center gap-1.5">
            <MatrixPanelSearch
              label={teamCopy.sidebarSearch(companyTitle)}
              onKeyDown={e => { if (e.key === 'Enter' && messageSearchReady && [...sidebarQuery.trim()].length >= 2) { e.preventDefault(); openSearchPane(sidebarQuery.trim()) } }}
              onValueChange={setSidebarQuery} value={sidebarQuery}
            />
            <MatrixPlusMenu disabled={mutationPending} items={teamSpacePlusItems} label={plusCopy.newMenu} primary="message" screen="team-space" />
          </div>
          {messageSearchReady && [...sidebarQuery.trim()].length >= 2 && (
            <TeamSpaceSidebarRow ariaLabel={revampCopy.searchMessagesFor(sidebarQuery.trim())} icon={<SearchIcon />}
              label={revampCopy.searchFor(sidebarQuery.trim())} onSelect={() => openSearchPane(sidebarQuery.trim())} selected={Boolean(searchPane)} />
          )}
        </div>
        {sidebarEntries.threads && (
          <div data-matrix-company-threads-entry>
            <TeamSpaceSidebarRow ariaLabel={companyThreadsCopy(locale).title} icon={<Messages />} label={companyThreadsCopy(locale).title}
              onSelect={() => openInbox('threads')} selected={showingThreads}
              trailing={threadsBadge ? <RosterBadge badge={threadsBadge} /> : undefined} unread={Boolean(threadsBadge)} />
          </div>
        )}
        {sidebarEntries.saved && (
          <div data-matrix-saved-entry>
            <TeamSpaceSidebarRow icon={<Bookmark />} label={savedMessagesCopy(locale).title} onSelect={() => openInbox('saved')} selected={showingSaved} />
          </div>
        )}
        {sidebarEntries.drafts && (
          <div data-matrix-drafts-entry>
            <TeamSpaceSidebarRow ariaLabel={draftsCopy(locale).title} icon={<PencilLine />} label={draftsCopy(locale).title}
              onSelect={() => openInbox('drafts')} selected={showingDrafts} trailing={authorizedDrafts.length ? String(authorizedDrafts.length) : undefined} />
          </div>
        )}
        {sidebarSections}
        {categoriesOn && categories.dialogs}
      </TeamSpaceSidebar>

      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden" data-matrix-company-content hidden={compact && compactPane === 'sidebar'}>
        {compact && compactPane === 'content' && (
          <div className="flex h-10 shrink-0 items-center border-b border-(--atum-line) px-3">
            <Button onClick={() => { cancelConvergence(); setCompactPane('sidebar') }} ref={backToChannelsRef} size="inline" variant="text">
              <ArrowLeft aria-hidden />{copy.backToChannels}
            </Button>
          </div>
        )}
        {notices}
        {selectedCompanyId && <CompanySpaceTabs scope={activeCompanyScope} work={companyWorkTab} />}
        <div className="relative flex min-h-0 flex-1 overflow-hidden">
          <div className={visibleMainContent ? 'flex min-h-0 flex-1 flex-col overflow-hidden' : 'min-h-0 flex-1 overflow-y-auto'}
            hidden={activeCompanyTab !== 'chat'} id="company-page-chat" role="tabpanel">
            {overviewBackground}
            {visibleMainContent ?? <CompanyOverviewFrame overlay={showingOverview}>
              <h1 className="sr-only">{copy.title}</h1>
              {createCosPane ?? channelPaneStatus}
              {leavePending && <p className="text-sm text-(--atum-ink-muted)" role="status">{copy.leavePendingCopy}</p>}
              {visibleInvitations.map(invitation => (
                <div className="grid gap-2 rounded-(--atum-r-card) bg-(--atum-card) p-4 shadow-(--atum-glass-edge)" data-matrix-company-invitation-banner key={invitation.id} role="status">
                  <p className="text-sm text-(--atum-ink)">
                    {copy.joinInvitation(
                      'inviter' in invitation
                        ? (invitation as MatrixCompanyInvitation11).inviter.displayName ??
                          ((invitation as MatrixCompanyInvitation11).inviter.handle ? `@${(invitation as MatrixCompanyInvitation11).inviter.handle}` : copy.someone)
                        : copy.someone,
                      invitation.displayName
                    )}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <Button disabled={blocked} onClick={() => void runMutation({ action: 'accept', companyId: invitation.companyId, invitationId: invitation.id, requestId: requestId() })} size="sm">{copy.joinAction}</Button>
                    <Button onClick={() => dismissCompanyInvitation(accountKey, invitation.id)} size="sm" variant="text">{copy.laterAction}</Button>
                    {profile.admin && <Button disabled={blocked} onClick={() => void runMutation({ action: 'invitation-decline', companyId: invitation.companyId, invitationId: invitation.id, requestId: requestId() })} size="sm" variant="text">{teamCopy.declineInvitation}</Button>}
                  </div>
                </div>
              ))}
              {directoryLoading && !visibleDirectory && <Loader className="size-6" label={copy.loading} />}
              {visibleDirectory && (directoryLoading || directoryError) && <p className="text-xs text-(--atum-ink-muted)" data-matrix-company-directory-refreshing role="status">{copy.loading}</p>}
              {directoryError && !visibleDirectory && (
                <CompanyRetryAlert message={companyErrorText(directoryError, copy)} onRetry={refresh} retryLabel={copy.retry} />
              )}
              {visibleDirectory && !directoryError && listedCompanies?.length === 0 && visibleInvitations.length === 0 && (
                <div className="grid gap-3 rounded-(--atum-r-card) bg-(--atum-card) p-6 shadow-(--atum-glass-edge)" data-matrix-company-empty>
                  <div>
                    <h2 className="text-(length:--atum-t-section) font-semibold tracking-tight text-(--atum-ink)">{copy.emptyTitle}</h2>
                    <p className="mt-1 text-sm text-(--atum-ink-muted)">{copy.emptyBody}</p>
                  </div>
                  {canCreateCompany ? <Button disabled={blocked} onClick={() => setCreateCompanyOpen(true)} variant="secondary"><Plus aria-hidden />{copy.createCompany}</Button> : <p className="text-sm text-(--atum-ink-muted)">{copy.creationClosed}</p>}
                </div>
              )}
              {pendingError && (
                <CompanyRetryAlert disabled={pendingLoading || mutationPending} message={companyErrorText(pendingError, copy)} onRetry={refresh} retryLabel={copy.retry} />
              )}
              {mutationError && (
                <CompanyRetryAlert
                  disabled={mutationPending || pendingLoading || Boolean(pendingError) || fundingRecoveryDisabled || projectSourcesRecoveryDisabled || conversationsRecoveryDisabled}
                  message={projectSourcesRecoveryDisabled ? copy.projectSourcesDisabled : fundingRecoveryDisabled ? copy.fundingDisabled :
                    conversationsRecoveryDisabled ? teamCopy.conversationsDisabled : mutationReason ? teamCopy.refusal[mutationReason] : companyErrorText(mutationError, copy)}
                  onRetry={retryMutation ? () => void runMutation(retryMutation) : undefined}
                  retryLabel={copy.retry}
                />
              )}
              {setupAvatarUploadError && pendingCompanySetup?.logo && (
                <CompanyRetryAlert
                  dataAttr={{ 'data-matrix-company-avatar-upload-error': true }}
                  disabled={blocked}
                  message={layoutCopy.logoUploadFailed}
                  onRetry={() => setSetupAvatarUploadError(false)}
                  retryLabel={copy.retry}
                />
              )}
              {notAllowed === 'changed' && <p className="text-sm text-destructive" data-matrix-company-not-allowed role="alert">{teamCopy.noLongerAllowed}</p>}
              {notAllowed === 'conversations' && <p className="text-sm text-destructive" data-matrix-company-not-allowed role="alert">{teamCopy.conversationsDisabled}</p>}
              {notAllowed === 'unknown' && <p className="text-sm text-destructive" data-matrix-company-changed role="alert">{copy.conflict}</p>}
              {selectedCompanyId && !selectedCompany && !directoryLoading && !directoryError && <p className="text-sm text-(--atum-ink-muted)" role="status">{copy.companyUnavailable}</p>}
              {snapshotLoading && selectedCompanyId && <Loader className="size-6" label={copy.loading} />}
              {snapshotError && selectedCompanyId && <p className="text-sm text-destructive" role="alert">{companyErrorText(snapshotError, copy)}</p>}

              {(showingOverview || (overviewFallback && !activeCreateCosConvergence)) && visibleSnapshot && selectedCompany && (
                <div aria-label={showingOverview ? copy.companyOverview : undefined} aria-modal={showingOverview || undefined}
                  className={showingOverview
                    ? 'atum-sheet grid max-h-[min(44rem,calc(100dvh-2rem))] w-full max-w-3xl content-start gap-5 overflow-y-auto p-6 [&>[data-matrix-company-settings-nav]+*]:border-t-0 [&>[data-matrix-company-settings-nav]+*]:pt-0'
                    : 'grid gap-5 rounded-(--atum-r-card) bg-(--atum-card) p-5 shadow-(--atum-glass-edge)'}
                  data-matrix-company-detail role={showingOverview ? 'dialog' : undefined}>
                  {showingOverview && (
                    <div className="flex items-center justify-between gap-4">
                      <h2 className="text-(length:--atum-t-section) font-semibold text-(--atum-ink)">{copy.companyOverview}</h2>
                      <Button onClick={() => setOverviewCompanyId(undefined)} size="sm" variant="text">{copy.close}</Button>
                    </div>
                  )}
                  {showingOverview && settingsSections.length > 1 && (
                    <div aria-label={revampCopy.settingsSections} className="ak-seg ak-seg--sm justify-self-start" data-matrix-company-settings-nav role="tablist">
                      {settingsSections.map(([id, label]) => (
                        <button aria-selected={currentSettingsSection === id} className={currentSettingsSection === id ? 'is-selected' : undefined}
                          data-matrix-company-settings-section={id} key={id} onClick={() => setSettingsSection(id)} role="tab" type="button">{label}</button>
                      ))}
                    </div>
                  )}
                  {convergeNotice && showingOverview && <p className="text-sm text-(--atum-ink-muted)" role="status">{copy.convergeFailed}</p>}
                  {snapshot11 && settingsShows('people') && (
                    <MembersPanel blocked={blocked} canInvite={abilities.invite} invitations={invitationRows} nowSeconds={nowSeconds}
                      onInvitationAction={onInvitationAction} onInvite={openInvite} onMemberAction={onMemberAction} profile={profile} rows={roster} viewer={viewerRole} />
                  )}
                  {abilities.editPolicy && bridge.uploadAvatar && settingsShows('workspace') && (
                    <div className="border-t border-(--atum-line) pt-5">
                      <CompanyAvatarSettings avatarUrl={companyAvatarUrl} blocked={blocked} bridge={bridge} companyId={visibleSnapshot.company.id}
                        mutate={mutate} onUploadBusyChange={setAvatarUploadBusy}
                        settlement={avatarSettlement?.companyId === visibleSnapshot.company.id ? avatarSettlement : undefined} theme={workspaceTheme} />
                    </div>
                  )}
                  {abilities.editPolicy && adminSnapshot && settingsShows('workspace') && (
                    <PolicyControl authorityGeneration={adminSnapshot.company.authorityGeneration} blocked={blocked} companyId={visibleSnapshot.company.id}
                      mutate={mutate} value={adminSnapshot.company.policy.channelCreation} />
                  )}
                  {abilities.editPolicy && adminSnapshot && companyPolicy3(adminSnapshot) && settingsShows('workspace') && (
                    <DirectAddPolicyControl authorityGeneration={adminSnapshot.company.authorityGeneration} blocked={blocked}
                      companyId={visibleSnapshot.company.id} mutate={mutate} policy={companyPolicy3(adminSnapshot)!} />
                  )}
                  {settingsShows('ai') && (
                    <div className="grid gap-3 border-t border-(--atum-line) pt-5" data-company-ai-setting>
                      {window.atumMatrix?.companyBotProfile && (
                        <Suspense fallback={null}>
                          <LazyCompanyBotSettings accountKey={accountKey} companyId={visibleSnapshot.company.id} />
                        </Suspense>
                      )}
                      <CompanyAIStatus accountKey={accountKey} companyId={visibleSnapshot.company.id} manage />
                      {showingOverview && !hiringAvailable && <p className="text-sm text-(--atum-ink-muted)" data-matrix-company-hiring-preparing>{revampCopy.hiringPreparing}</p>}
                    </div>
                  )}
                  {settingsShows('ai') && window.atumMatrix?.companyBaseMac && (
                    <CompanyBaseMacSection accountKey={accountKey} companyId={visibleSnapshot.company.id} companyName={visibleSnapshot.company.displayName} />
                  )}
                  {projectsEnabled && settingsShows('workspace') && (
                    <div className="grid gap-2 border-t border-(--atum-line) pt-5">
                      <h3 className="text-(length:--atum-t-title) font-semibold text-(--atum-ink)">{copy.projects}</h3>
                      {visibleSnapshot.projects.length === 0 ? <p className="text-sm text-(--atum-ink-muted)">{copy.noProjects}</p> : (
                        <div className="grid gap-4 md:grid-cols-[minmax(0,12rem)_minmax(0,1fr)]">
                          <ul aria-label={copy.projects} className="grid content-start gap-1">
                            {visibleSnapshot.projects.map(p => (
                              <li key={p.id}>
                                <Button aria-pressed={p.id === selectedProjectId} className="w-full justify-start" disabled={mutationPending}
                                  onClick={() => selectProject(p.id)} size="sm" variant={p.id === selectedProjectId ? 'secondary' : 'ghost'}>{p.displayName}</Button>
                              </li>
                            ))}
                          </ul>
                          {selectedProject && (
                            <section aria-label={selectedProject.displayName} className="grid content-start gap-3" data-matrix-company-project>
                              <div className="flex items-start justify-between gap-3">
                                <span>
                                  <h4 className="text-(length:--atum-t-title) font-semibold text-(--atum-ink)">{selectedProject.displayName}</h4>
                                  <p className="mt-1 text-(length:--atum-t-body) text-(--atum-ink-muted)">{copy.channels}</p>
                                </span>
                                {companyDesktopAvailable && <Button onClick={() => setBriefProjectId(selectedProject.id)} size="sm" variant="text">{boardCopy.openBrief}</Button>}
                              </div>
                              {channelsLoading && !channelViews && <Loader className="size-5" label={copy.loadingChannels} size="sm" />}
                              {channelViews && (projectChannels.length === 0 ? <p className="text-sm text-(--atum-ink-muted)">{copy.noChannels}</p> : (
                                <ul aria-label={`${selectedProject.displayName} · ${copy.channels}`} className="grid gap-1">
                                  {projectChannels.map(item => (
                                    <li className="flex items-center justify-between gap-3 text-sm text-(--atum-ink)" key={item.id}>
                                      {item.room.state === 'ready' ? <Button aria-label={copy.openChannel(item.displayName)} onClick={() => void openChannel(item)} size="sm" variant="text"># {item.displayName}</Button> : <span># {item.displayName}</span>}
                                      <span className="text-(--atum-ink-muted)">{copy.channelState(item.state === 'archived' ? 'archived' : item.room.state)}</span>
                                    </li>
                                  ))}
                                </ul>
                              ))}
                              {canCreateChannel && (
                                <form aria-label={`${copy.createChannel} · ${selectedProject.displayName}`} className="flex flex-wrap items-end gap-2" onSubmit={e => {
                                  e.preventDefault()
                                  const displayName = projectChannelName.trim()
                                  if (displayName && !retryMutation) { void runMutation({ action: 'create-channel', companyId: visibleSnapshot.company.id, projectId: selectedProject.id, requestId: requestId(), displayName }) }
                                }}>
                                  <label className="grid min-w-56 gap-1 text-sm">
                                    <span className="text-(--atum-ink-muted)">{copy.channelName}</span>
                                    <Input aria-label={`${copy.channelName} · ${selectedProject.displayName}`} disabled={mutationPending} maxLength={160} onChange={e => setProjectChannelName(e.target.value)} value={projectChannelName} />
                                  </label>
                                  <Button disabled={blocked || !projectChannelName.trim()} type="submit" variant="secondary">{copy.createChannel}</Button>
                                </form>
                              )}
                              {projectSourcesEnabled && (
                                <div className="grid gap-2 border-t border-(--atum-line) pt-3">
                                  {projectSourcesLoading && !visibleProjectSources && <Loader className="size-5" label={copy.loadingSources} size="sm" />}
                                  {projectSourcesError && (
                                    <CompanyRetryAlert
                                      className="gap-1"
                                      disabled={projectSourcesLoading || mutationPending}
                                      message={companyErrorText(projectSourcesError, copy)}
                                      onRetry={() => void loadProjectSources(visibleSnapshot.company.id, selectedProject.id, scopeRef.current)}
                                      retryLabel={copy.retry}
                                    />
                                  )}
                                  {visibleProjectSources && !projectSourcesError && (
                                    <MatrixCompanyProjectSourcesPanel
                                      admin={canCreateProject} blocked={blocked}
                                      channelNames={Object.fromEntries(projectChannels.map(i => [i.id, i.displayName]))}
                                      onMutation={m => void runMutation(m)}
                                      onRetryReader={projectReaderEnabled ? () => void loadProjectReader(visibleSnapshot.company.id, selectedProject.id, scopeRef.current) : undefined}
                                      readerStatus={visibleProjectReader} readerStatusError={projectReaderError} readerStatusLoading={projectReaderLoading}
                                      value={visibleProjectSources}
                                    />
                                  )}
                                </div>
                              )}
                            </section>
                          )}
                        </div>
                      )}
                      {canCreateProject && (
                        <form className="mt-1 flex flex-wrap items-end gap-2" onSubmit={e => {
                          e.preventDefault()
                          const displayName = projectName.trim()
                          if (displayName && !retryMutation) { void runMutation({ action: 'create-project', companyId: visibleSnapshot.company.id, requestId: requestId(), displayName }) }
                        }}>
                          <label className="grid min-w-56 gap-1 text-sm">
                            <span className="text-(--atum-ink-muted)">{copy.projectName}</span>
                            <Input disabled={mutationPending} onChange={e => setProjectName(e.target.value)} value={projectName} />
                          </label>
                          <Button disabled={blocked || !projectName.trim()} type="submit" variant="secondary">{copy.createProjectAction}</Button>
                        </form>
                      )}
                    </div>
                  )}
                  {showingOverview && settingsShows('billing') && menuAllowed.wallet && (
                    <div className="flex items-center justify-between gap-3 border-t border-(--atum-line) pt-5" data-matrix-company-billing-wallet>
                      <h3 className="text-(length:--atum-t-title) font-semibold text-(--atum-ink)">{revampCopy.companyWallet}</h3>
                      <Button onClick={() => setWalletOpen(true)} size="sm" variant="secondary">{revampCopy.openWallet}</Button>
                    </div>
                  )}
                  {projectsEnabled && canCreateProject && fundingEnabled && settingsShows('billing') && (
                    <div className="border-t border-(--atum-line) pt-5">
                      <MatrixCompanyFundingPanel
                        accountKey={accountKey} blocked={blocked} bridge={bridge} companyId={visibleSnapshot.company.id}
                        key={`${accountKey}:${visibleSnapshot.company.id}`}
                        onConfigure={(enabled, taskLimit) => { if (!retryMutation) { void runMutation({ action: 'funding', companyId: visibleSnapshot.company.id, requestId: requestId(), enabled, taskLimit }) } }}
                        pendingChange={(activeMutation?.action === 'funding' && activeMutation.companyId === visibleSnapshot.company.id) || (retryMutation?.action === 'funding' && retryMutation.companyId === visibleSnapshot.company.id)}
                        refreshKey={fundingRefresh}
                      />
                    </div>
                  )}
                </div>
              )}
            </CompanyOverviewFrame>}
          </div>

          {neutralChannel && (
            <TeamSpaceChannelOverview
              channel={neutralChannel}
              chief={sharedChief?.enabled ? { name: companyBotName } : undefined}
              facts={channelFacts?.roomId === neutralChannel.room.roomId ? channelFacts : undefined}
              onAddPeople={neutralChannel.wire === '1.4' ? () => setDialog({ kind: 'members', channelId: neutralChannel.id }) : (menuAllowed.invite ? openInvite : undefined)}
              onAskChief={privateCosState && !activeCreateCosConvergence ? () => void openPrivateCos() : undefined}
              onClose={() => setMatrixRightPanel('workplace', false)}
              onOpenBoard={() => patchCompanySpacePreferences(activeCompanyScope, { tab: 'board' })}
              onOpenChief={sharedChief?.enabled && selectedCompanyId ? () => openCompanyBotProfile({ accountKey, companyId: selectedCompanyId, roomId: neutralChannel.room.roomId ?? undefined }) : undefined}
              onOpenPinned={onOpenPinned && channelFacts ? (eventId, threadRootId) => onOpenPinned(channelFacts.roomId, eventId, threadRootId) : undefined}
            />
          )}

          {activeCompanyTab === 'board' && selectedCompanyId && visibleSnapshot && (
            <div className="flex min-h-0 min-w-0 flex-1" id="company-page-board" role="tabpanel">
              <TeamSpaceBoard
                agents={sharedChief?.enabled ? [{ agentId: sharedChief.agent.principal, name: companyBotName }] : []}
                citationChannels={Object.fromEntries((channelViews ?? []).map(i => [i.id, i.displayName]))}
                citationContext={{ senderName: c => c.kind === 'channel' ? citationSenderName?.(c.eventId) : undefined }}
                companyId={selectedCompanyId}
                members={(snapshot11?.members ?? []).filter(m => m.state === 'active').map(m => ({ memberRef: m.memberRef, displayName: m.displayName ?? (m.handle ? `@${m.handle}` : copy.someone), avatarUri: m.avatarUri }))}
                onOpenDiscussion={(channelId, threadRootEventId) => {
                  const ch = channelViews?.find(i => i.id === channelId)
                  if (ch?.room.state === 'ready') { const rid = ch.room.roomId; void openRoom(rid).then(() => onOpenThread?.(rid, threadRootEventId)) }
                }}
                projects={visibleSnapshot.projects.map(p => ({ id: p.id, displayName: p.displayName }))}
                scope={activeCompanyScope} viewerManages={viewerRole ? viewerRole !== 'member' : undefined} viewerMemberRef={selfMemberRef}
              />
            </div>
          )}

          {activeCompanyTab === 'work' && selectedCompanyId && companyWorkHost && (
            <div className="flex min-h-0 min-w-0 flex-1" id="company-page-work" role="tabpanel">
              <CompanyWorkPane
                companyId={selectedCompanyId} companyName={companyTitle} designationTarget={companyWorkDesignationTarget} key={activeCompanyScope}
                manages={viewerRole !== undefined && viewerRole !== 'member'}
                onRefresh={() => void refreshCompanyWorkHost(activeCompanyScope, selectedCompanyId, { cleanup: true })}
                projects={(visibleSnapshot?.projects ?? []).map(p => ({ id: p.id, displayName: p.displayName }))}
                snapshot={companyWorkHost} teammate={companyWorkTeammateSource}
              />
            </div>
          )}

          {activeCompanyTab === 'marketplace' && selectedCompanyId && (
            <div className="flex min-h-0 min-w-0 flex-1" id="company-page-marketplace" role="tabpanel">
              <CompanyMarketplace
                chief={sharedChief?.enabled ? { principal: sharedChief.agent.principal, name: companyBotName, ready: sharedChief.state === 'ready' } : undefined}
                companyId={selectedCompanyId} scope={activeCompanyScope}
              />
            </div>
          )}
        </div>
      </div>

      {peopleRoles.dialog}
      {walletOpen && selectedCompanyId && <CompanyWalletDrawer companyId={selectedCompanyId} onClose={() => setWalletOpen(false)} />}
      {briefProjectId && selectedCompanyId && (
        <CompanyProjectBrief
          citationChannels={Object.fromEntries((channelViews ?? []).map(i => [i.id, i.displayName]))}
          citationContext={{ senderName: c => c.kind === 'channel' ? citationSenderName?.(c.eventId) : undefined }}
          companyId={selectedCompanyId} onClose={() => setBriefProjectId(undefined)}
          onOpenTask={cardId => { patchCompanySpacePreferences(activeCompanyScope, { tab: 'board', projectId: briefProjectId, selectedCardId: cardId }); setBriefProjectId(undefined) }}
          projectId={briefProjectId}
        />
      )}

      {searchPane && messageSearchReady && visibleSnapshot && (
        <SideDetailPane ariaLabel={copy.searchMessages} closeLabel={copy.close} dataAttr={{ 'data-matrix-company-search-pane': true, ...ATUM_RIGHT_CARD }}
          onClose={() => setSearchPane(undefined)} title={revampCopy.search}>
          <CompanySearch
            accountKey={accountKey} admittedRoomIds={searchAdmittedRoomIds}
            admittedTargetIds={searchAdmittedRoomIds ? [...(channelViews ?? []).filter(v => v.admission?.state !== 'invited').map(v => v.id), ...(conversationViews ?? []).map(v => v.id)] : []}
            bridge={{ search: bridge.search!, open: bridge.open! }}
            channels={(channelViews ?? []).filter(v => v.admission?.state !== 'invited').map(channelLabel)}
            companyId={visibleSnapshot.company.id} copy={copy} initialQuery={searchPane.query}
            key={`${visibleSnapshot.company.id}:${searchPane.serial}`} locale={locale}
            onOpen={async r => { await onOpenSearchResult!(r); if (compact) { setSearchPane(undefined) } }}
            pane people={roster.flatMap(r => r.handle && r.state === 'active' ? [{ handle: r.handle, name: rosterName(r, copy.someone) }] : [])}
          />
        </SideDetailPane>
      )}

      {companyMembersPanel && visibleSnapshot && (
        <SideDetailPane ariaLabel={teamCopy.channelMembersTitle} closeLabel={copy.close} dataAttr={{ 'data-matrix-company-members-panel': true, ...ATUM_RIGHT_CARD }}
          onClose={() => setCompanyMembersPanel(false)} title={teamCopy.channelMembersTitle}>
          <MembersPanel blocked={blocked} canInvite={abilities.invite} invitations={invitationRows} nowSeconds={nowSeconds}
            onInvitationAction={onInvitationAction} onInvite={openInvite} onMemberAction={onMemberAction} panel profile={profile} rows={roster} viewer={viewerRole} />
        </SideDetailPane>
      )}

      {inviteOpen && visibleSnapshot && snapshot11 && (
        <ModalScrim>
          <InviteSheet
            abilities={abilities} blocked={blocked} bridge={bridge} companyId={visibleSnapshot.company.id}
            companyName={visibleSnapshot.company.displayName} dialogInstance={inviteInstance} invitations={invitationRows}
            key={`${visibleSnapshot.company.id}:${inviteInstance}`} mutate={mutate} notAllowed={inviteBlocked} nowSeconds={nowSeconds}
            onClose={() => setInviteOpen(false)} onInvitationAction={onInvitationAction}
            onRetry={async () => retryMutation && isInviteMutation(retryMutation) ? runMutation(retryMutation) : undefined}
            profile={profile} replayedLinkIds={replayedLinkIds}
            retry={retryMutation && isInviteMutation(retryMutation) ? retryMutation : undefined} roster={roster} viewer={viewerRole}
          />
        </ModalScrim>
      )}

      {transferTarget && visibleSnapshot && (
        <ConfirmDialog
          blockedReason={transferBlocked ? teamCopy.noLongerAllowed : undefined}
          cancelLabel={copy.cancel} confirmLabel={teamCopy.transferConfirm}
          description={teamCopy.transferBody(transferTarget.name, visibleSnapshot.company.displayName)}
          onClose={() => setTransferTarget(undefined)} onConfirm={transferOwnership} open title={teamCopy.transferTitle(transferTarget.name)}
        />
      )}

      {inviteJoinRequest && (
        <ModalScrim>
          <InviteJoinDialog accountKey={accountKey} bridge={bridge} cancelLabel={copy.cancel} key={inviteJoinRequest.serial} onJoined={openJoinedCompany} request={inviteJoinRequest} />
        </ModalScrim>
      )}

      {confirmMember && visibleSnapshot && (
        <ModalScrim>
          <div aria-label={confirmMember.kind === 'leave' ? teamCopy.leaveCompanyTitle(visibleSnapshot.company.displayName) : copy.removeTitle}
            aria-modal="true" className="atum-sheet grid w-full max-w-sm gap-4 p-5" data-matrix-company-confirm role="dialog">
            <div>
              <h2 className="text-(length:--atum-t-section) font-semibold tracking-tight text-(--atum-ink)">
                {confirmMember.kind === 'leave' ? teamCopy.leaveCompanyTitle(visibleSnapshot.company.displayName) : copy.removeTitle}
              </h2>
              <p className="mt-1 text-sm text-(--atum-ink-muted)">
                {confirmMember.kind === 'leave' ? (activeMembers === 1 ? teamCopy.leaveCompanyLastMemberBody : teamCopy.leaveCompanyBody) : copy.removeBody}
              </p>
              {confirmMember.kind === 'leave' && leaveWalletRefusal && (
                <p className="mt-2 text-sm text-destructive" data-matrix-company-wallet-not-empty role="alert">
                  <Tip label={teamCopy.leaveCompanyWalletNotEmptyTooltip}><span className="cursor-help" tabIndex={0}>{teamCopy.refusal.company_wallet_not_empty}</span></Tip>
                </p>
              )}
              {confirmMember.kind === 'leave' && mutationError === 'conflict' && <p className="mt-2 text-sm text-destructive" role="alert">{copy.lastAdmin}</p>}
              {confirmBlocked && <p className="mt-2 text-sm text-destructive" data-matrix-company-not-allowed role="alert">{teamCopy.noLongerAllowed}</p>}
            </div>
            <div className="flex flex-wrap justify-end gap-2">
              <Button onClick={() => { setConfirmMember(undefined); setLeaveWalletRefusal(false) }} variant="text">{copy.cancel}</Button>
              <Button disabled={blocked || confirmBlocked}
                onClick={() => void runMutation(confirmMember.kind === 'leave'
                  ? { action: 'leave', companyId: visibleSnapshot.company.id, requestId: requestId() }
                  : { action: 'remove-member', companyId: visibleSnapshot.company.id, requestId: requestId(), memberRef: confirmMember.memberRef })}
                variant="secondary">
                {confirmMember.kind === 'leave' ? teamCopy.leaveCompanyConfirm : copy.removeConfirm}
              </Button>
            </div>
          </div>
        </ModalScrim>
      )}

      <CompanyCreateDialog
        accountKey={accountKey} blocked={blocked} key={accountKey} mutate={mutate}
        onClose={() => { setCreateCompanyOpen(false); if (botCollision) { setBotCollision(undefined) } }}
        onCreated={setup => { setSetupAvatarUploadError(false); setPendingCompanySetup(setup) }}
        onJoinInviteLink={openMatrixInviteJoinPaste} open={createCompanyOpen}
        unavailableHandle={botCollision?.accountKey === accountKey && botCollision.companyId === selectedCompanyId ? botCollision.handle : undefined}
        {...(bridge.uploadAvatar ? { uploadAvatar: bridge.uploadAvatar.bind(bridge) } : {})}
      />

      {profile.conversations && visibleSnapshot && conversationDialog && (
        <ConversationDialog
          begin={companyFence} companyId={visibleSnapshot.company.id} mode={conversationDialog} mutate={mutate}
          onClose={() => { setConversationDialog(undefined); pendingMessageRef.current = undefined }}
          onConverted={(cid, still) => { if (still()) { void convergeToDefaultChannel(visibleSnapshot.company.id, cid, scopeRef.current, { waitForPreferred: true }) } }}
          onOpened={conversationOpened} open people={conversationPeople} selfMemberRef={selfMemberRef}
        />
      )}

      {channelsMode && visibleSnapshot && (
        <ChannelDialogs
          abilities={abilities} accountKey={accountKey} bridge={bridge} companyId={visibleSnapshot.company.id}
          dialog={dialog} mutate={mutate} onChanged={afterChannelChange} onCreated={channelCreated} onDialog={setDialog}
          onLeft={channelLeft} onOpenChannel={openChannelById} onOpenPrivateCos={privateCosState && !activeCreateCosConvergence ? openPrivateCos : undefined}
          onRetryPrivateCos={retryPrivateCos} profile={profile} roster={roster} viewerRole={viewerRole} views={channelViews ?? []}
        />
      )}
    </section>
  )
}
