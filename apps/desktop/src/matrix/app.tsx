import './look/look.css'
import './team-space/slack-layout.css'

import {
  AssistantRuntimeProvider,
  ComposerPrimitive,
  type ComposerRuntime,
  MessagePrimitive,
  type ThreadMessage,
  type ThreadMessageLike,
  useAssistantRuntime,
  useAuiState,
  useExternalStoreRuntime
} from '@assistant-ui/react'
import { useStore } from '@nanostores/react'
import {
  type ChangeEvent,
  type ComponentProps,
  createContext,
  memo,
  type MutableRefObject,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState
} from 'react'

import { AppCatalogAvatar } from '@/app/atum/app-catalog-presentation'
import { AtumAssistantAvatar } from '@/app/atum/assistant-avatar'
import { ATUM_RIGHT_CARD, ATUM_RIGHT_CARD_RESERVE, ATUM_RIGHT_CARD_RESERVE_END } from '@/app/atum/panel-layout'
import { AtumShellFrame } from '@/app/atum/shell-frame'
import {
  AtumMainHeaderSurface,
  AtumNavSwitchSurface,
  type AtumShellDestination,
  AtumWindowControlsSurface
} from '@/app/atum/shell-surface'
import { ComposerSurface } from '@/app/chat/composer/composer-surface'
import { AccountConnectSheet } from '@/app/connections/connect-sheet'
import { FirstRunConnections } from '@/app/connections/first-run-connections'
import { $firstRunAsk, $firstRunListOpen, firstRunAskOpen, firstRunHoldsNotices } from '@/app/connections/first-run-controller'
import { useFirstRunAutoPick } from '@/app/connections/use-first-run-auto-pick'
import { workCopy } from '@/app/work/copy'
import { WorkRelayMessageLine } from '@/app/work/relay-chrome'
import { $work, $workActive, connectWorkBridge, setWorkActive, workOnRail } from '@/app/work/store'
import { WorkScreen } from '@/app/work/work-screen'
import { MarkdownContent } from '@/components/assistant-ui/markdown-surface'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { Dialog, DialogContent } from '@/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { EmptyState } from '@/components/ui/empty-state'
import { NoticeBand } from '@/components/ui/error-state'
import { Loader } from '@/components/ui/loader'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { Switch } from '@/components/ui/switch'
import { Tip, TipNative } from '@/components/ui/tooltip'
import { useMediaQuery } from '@/hooks/use-media-query'
import { useI18n } from '@/i18n'
import { appSurfaceIcon } from '@/lib/atum-app-surface-icons'
import {
  ATUM_COMPACT_BREAKPOINT_PX,
  ATUM_DESTINATION_RAIL_WIDTH,
  ATUM_ROSTER_WIDTH,
  ATUM_SIDE_PANEL_DEFAULT_WIDTH,
  atumSidePanelPercent,
  fitAtumSidePanelWidth
} from '@/lib/atum-shell-geometry'
import {
  AlertTriangle,
  ArrowBackUp,
  ArrowLeft,
  ArrowUp,
  BookmarkFilled,
  Check,
  ChevronRight,
  Clock,
  DeviceMobile,
  Files,
  Forward,
  Hash,
  LayoutSidebarRight,
  Messages,
  MoreHorizontal,
  Pencil,
  UserPlus,
  X
} from '@/lib/icons'
import { cn } from '@/lib/utils'

import { attentionConversationRoom, rosterConversationRoom } from '../../shared/agent-conversation'
import { agentConversationCopy } from '../../shared/agent-conversation/copy'
import { AGENT_ONE_CONVERSATION } from '../../shared/agent-conversation/enabled'
import { AGENT_HOMES_CLOUD_ONLY } from '../../shared/agent-home-cloud-only'
import { type AppDescriptor, appLocalizedCopy } from '../../shared/app-catalog'
import type { MatrixAppHistoryEntry } from '../../shared/app-history'
import { BOT_API_MAX_PHOTOS, BOT_API_PHOTO_MIME_TYPES } from '../../shared/bot-api-protocol'
import { isDirectAppBotRoom } from '../../shared/bot-api-room'
import type { LookRoomAccountData } from '../../shared/look-pack'
import {
  MATRIX_MAX_TURN_INPUTS,
  type MatrixAgentView,
  type MatrixCacheRosterResult,
  type MatrixInvocationResult,
  type MatrixMember,
  type MatrixMembershipLine,
  type MatrixMessage,
  matrixMessageTooLong,
  type MatrixRoom,
  type MatrixSnapshot,
  type MatrixThread,
  type MatrixUiBridge
} from '../../shared/matrix'
import { matrixActionCopy } from '../../shared/matrix-action-copy'
import { matrixAgentNeedsLocalSetup, matrixAssistantReplySettingsShown } from '../../shared/matrix-agent-actions'
import { computerRoom } from '../../shared/matrix-agent-computer'
import { computerCopy } from '../../shared/matrix-agent-computer-copy'
import { matrixAgentDeskText } from '../../shared/matrix-agent-desk-copy'
import { matrixAgentScreenText } from '../../shared/matrix-agent-screen-copy'
import { matrixAgentStatusText } from '../../shared/matrix-agent-status-copy'
import { appChatCopy } from '../../shared/matrix-app-chat-copy'
import {
  assistantOpeningBlocksRoom,
  isAssistantRoom,
  matrixAssistantChatUserId,
  usableAgentRoom,
  withoutPersonalAgent
} from '../../shared/matrix-assistant-room'
import { matrixCompanyBoardCopy } from '../../shared/matrix-company-board-copy'
import { matrixCompanyBotCopy } from '../../shared/matrix-company-bot-copy'
import {
  isCompanyConversationRoom,
  isTeamSpaceRoom,
  MATRIX_COMPANY_CHANNEL_TYPE,
  teamSpaceMentionTint,
  teamSpacePresentation
} from '../../shared/matrix-company-channel-room'
import { matrixCompanyCopy } from '../../shared/matrix-company-copy'
import {
  matrixAdmitCompanyPresentation,
  type MatrixCompanyPresentationBinding
} from '../../shared/matrix-company-presentation'
import { isCompanyPrivateCosClaim } from '../../shared/matrix-company-private-cos'
import { matrixMessageBackupAvailable, matrixMessageDecryptionReason } from '../../shared/matrix-decryption-reason'
import { matrixDisplayMode } from '../../shared/matrix-display-preferences'
import { type MatrixDraftTarget, matrixDraftText } from '../../shared/matrix-drafts'
import { matrixManagedFirstRunRoom } from '../../shared/matrix-first-run-place'
import { matrixMessageLink, validMatrixMessageLinkTarget } from '../../shared/matrix-message-link'
import {
  MATRIX_NOTES_SELF_ROOM_TYPE,
  matrixNotesSelfKnownRoom,
  matrixNotesSelfRoom
} from '../../shared/matrix-notes-self'
import type { MatrixPageId } from '../../shared/matrix-pages'
import type { MatrixProfileTarget } from '../../shared/matrix-profile'
import { matrixHumanVoiceRoom } from '../../shared/matrix-rich-content'
import type { MatrixRosterSearchScope } from '../../shared/matrix-roster-search'
import type { MatrixSavedMessagesSnapshot } from '../../shared/matrix-saved-messages'
import { isMatrixVerificationPending } from '../../shared/matrix-security'
import { matrixFoldSubscriptionFallbacks, matrixLatestAnswerFallback } from '../../shared/matrix-subscription-fallback'
import { matrixTeamSpaceCopy } from '../../shared/matrix-team-space-copy'
import {
  isMatrixTransientLine,
  matrixHideEndedTransientLines,
  matrixLiveWorkingLine
} from '../../shared/matrix-transient-lines'
import { matrixTurnQuote } from '../../shared/matrix-turn-intake'
import type { MatrixWindowFacts } from '../../shared/matrix-window'
import type { MatrixWindowFailureSource } from '../../shared/matrix-window-failure'
import { isOwnerPrivateAssistantRoom } from '../../shared/matrix-work-consent-ask'
import { workRelayNoticePlan } from '../../shared/matrix-work-relay'
import { DAILY_TURNS_DEFAULT, effectiveMode, roomBudget } from '../../shared/room-participation'
import { CallExperienceHost, CallHeaderControls, CallJoinBanner } from '../calls'

import { MATRIX_SNAPSHOT_UNAVAILABLE, MatrixAccountUnavailable, matrixAccountUnavailable } from './account-unavailable'
import {
  matrixAgentAttention,
  type MatrixAttentionItem,
  matrixAttentionItems,
  useMatrixAttentionNow
} from './agent-attention'
import { matrixAgentDeskAgent, matrixAgentDeskSteers } from './agent-desk-model'
import { useMatrixAgentHandleBackfill } from './agent-handle-backfill'
import { agentTitleHomeControlShown, MatrixAgentTitlePlace } from './agent-home-control'
import { bindAgentPlansAccount } from './agent-plans-store'
import { NewAssistantButton } from './agent-roster'
import { agentScreenNativeRunning } from './agent-screen/native-running'
import { agentScreenTransport } from './agent-screen/transport'
import { agentScreenWorkingLine, useAgentScreenStatus } from './agent-screen/use-status'
import { authorizedBotApi, authorizedBotApiRich, botApiAppForMessage, isBotApiRoom, safeBotApiButtonUrl } from './app-bots/bot-api'
import { type BotApiRichContext, MatrixBotApiRich } from './app-bots/bot-api-rich'
import { MatrixBotApiKeyboard, MatrixBotApiText, openBotApiButtonLink } from './app-bots/bot-api-text'
import { MatrixBotApiPhotoView } from './app-bots/bot-photo'
import {
  chatChipsComposerIdle,
  chatChipsRoomEligible,
  retainChatChipsAccount,
  starterChipsShown,
  useAppBotChatChips
} from './app-bots/chat-chips'
import { type ChatChipTap, launchChatChipRoute, MatrixAppBotChatChips } from './app-bots/chat-chips-strip'
import { directAppBot } from './app-bots/direct-app'
import {
  addressedAppBotRecipients,
  appBotGroupMessageError,
  clearStoredAppBotRecipient,
  isEligibleAppBotQuote
} from './app-bots/group-message'
import { openAppBotChat } from './app-bots/open'
import {
  type AppBotOutcome,
  appBotOutcomeText,
  appBotOutcomeUnreadableLine,
  parseAppBotOutcome,
  pollAppBotOutcome
} from './app-bots/outcomes'
import { appPanelCramped } from './app-bots/panel-width'
import type { AppBotRouteRequest } from './app-bots/route-request'
import { AppBotSetupCard } from './app-bots/setup-card'
import { appBotSetupMounted } from './app-bots/setup-reach'
import { useAppBotComposerActions } from './app-bots/use-composer-actions'
import { useAppBotHistory } from './app-bots/use-history'
import { useOpenApp } from './app-bots/use-open-app'
import { useAppCopy } from './app-copy'
import { MatrixAppearance } from './appearance'
import { MatrixApps } from './apps'
import {
  $assistantCard,
  $assistantNameOverrides,
  AssistantCardHost,
  closeAssistantCard,
  openAssistantCard,
  settleAssistantNames,
  withAssistantNames
} from './assistant-card'
import { useAssistantCardCopy } from './assistant-card/copy'
import { matrixAssistantPanelRoom } from './assistant-info-panel'
import { matrixComposerHint, useAttentionCopy } from './attention-copy'
import {
  MatrixAttentionAnnouncer,
  MatrixAttentionSection,
  useMatrixApprovalSheet,
  useMatrixAttentionSummary
} from './attention-indicator'
import {
  $matrixAppFaceUsers,
  bindMatrixAppFacesFromSnapshot,
  matrixAvatarFace,
  matrixRoomAvatarFace
} from './avatar-face'
import { checkpointBrowserForUpdate } from './browser-update-checkpoint'
import { useChatCopy } from './chat-copy'
import {
  aboutAppBot,
  isMatrixFounderRefusal,
  MATRIX_ASSISTANT_NOT_READY,
  MATRIX_CHANNEL_ARCHIVED,
  MATRIX_TOO_MANY_MENTIONS,
  type MatrixChatFailure,
  matrixChatFailure,
  matrixChatFailureCopy,
  matrixFailureRetry,
  matrixFailureSubject,
  MatrixSendFailure,
  matrixSendFailure,
  matrixSendFailureRetryable,
  matrixSendHasPendingEvent,
  matrixSendTimedOut
} from './chat-error'
import {
  ChatMemoryComposerHoldNotice,
  ChatMemoryHeaderControl,
  ChatMemorySendGuardBanner,
  type ChatMemorySendIntent,
  ChatMemoryThreadStatus,
  useChatMemoryAccount,
  useChatMemorySendGuard
} from './chat-memory-ui'
import { MatrixChatSearch } from './chat-search'
import { useChatSearchCopy } from './chat-search-copy'
import { matrixChatTitle } from './chat-title'
import { MatrixCheckInCard, MatrixCheckInsNotice } from './check-in-card'
import { cloudRoomAgent, LinkedDocumentNotice, MatrixCloudAccessBand } from './cloud-status'
import { MatrixCommandPalette, type MatrixPaletteAction } from './command-palette'
import { CompanyAIAnswer, companyAIAnswerProjection } from './company-ai-answer'
import {
  companyAIMentionMatch,
  companyAIMentionUserIds,
  insertCompanyAIMention
} from './company-ai-mention'
import {
  companyAIAvailability,
  companyAIAvailabilityLine,
  CompanyAIAvatar,
  useCompanyAIRecheck,
  useCompanyAIStatus
} from './company-ai-status'
import {
  companyAIPrivateCosStatus,
  companyAIThreadStatus,
  CompanyAIThreadStatusLine,
  companyAIThreadStatusShown
} from './company-ai-thread-status'
import { type CompanyBoardCapture, useCompanyBoardCapture } from './company-board-capture'
import { MatrixCompanyChannelMenu, MatrixCompanyMembersButton } from './company-channel-menu'
import {
  $companyChannelCompanyId,
  $companyChannelOrder,
  companyPaletteChannels,
  companyRoomsBadge,
  isCompanyRoom,
  neighbouringCompanyChannel
} from './company-chrome'
import { adoptCompanyPeopleRolesBridge, CompanyPeopleRolesProvider } from './company-people-roles/context'
import { companyChannelPresentationBinding, privateCosPresentationBinding } from './company-presentation-binding'
import {
  COMPANY_CHANNEL_BINDING_MAX_AGE_MS,
  useCompanyLineClock,
  useCompanyStrangerSignal
} from './company-presentation-hooks'
import { $companyAIStatuses, companySpaceScope } from './company-space-store'
import { companyTurnMemory } from './company-turn-memory'
import {
  botApiSendablePhotos,
  isBotApiPhotoFile,
  MAX_STAGED_FILES,
  pastedAttachments,
  planStagedFiles,
  stagedMediaKind,
  stagedTransactionId
} from './composer-attachments'
import { ComposerDock } from './composer-dock'
import {
  clearLocalMatrixDraftsForIdentity,
  localMatrixDraft,
  reconcileLocalMatrixDraft,
  setLocalMatrixDraft,
  useMatrixDraftWriter
} from './composer-draft'
import { ComposerDropOverlay, useComposerFileDrop } from './composer-drop-zone'
import { focusMatrixComposer } from './composer-focus'
import {
  type ComposerPlusAppAction,
  type ComposerPlusAvailability,
  type ComposerPlusKind,
  ComposerPlusMenu
} from './composer-plus'
import { type MatrixComposerSend, useMatrixComposerTurnHold } from './composer-turn-hold'
import { ContactInviteAcceptedNotice } from './contact-invite-accepted-notice'
import { useContactInviteAccept } from './contact-invites'
import { PersonalContactsButton } from './contacts/entry-points'
import { PersonalContactsProvider } from './contacts/use-personal-contacts'
import { ConversationMembership, MatrixMembers, MatrixMembersButton } from './conversation-controls'
import { useConversationCopy } from './conversation-copy'
import { conversationMainInstead, resolveProjectedConversation } from './conversation-marker'
import { MatrixChatMenu } from './conversation-menu'
import { ConversationRetryLine } from './conversation-recovery'
import { useMatrixCopy } from './copy'
import { MatrixUpdateFooter } from './desktop-settings'
import { $matrixComposerAsk, $matrixDestinationRequests } from './destination-requests'
import { MatrixApprovalSheet } from './device-approval'
import { matrixDeviceHealthCopy, MatrixDeviceHealthNotice } from './device-health-notice'
import { focusDialogField, MatrixDialogHeader } from './dialog-header'
import { DocumentLink } from './document-link'
import { MatrixDrive, type MatrixDriveDestination, MatrixDriveSidebar, MatrixDriveTitle } from './drive'
import { matrixDriveCopy } from './drive-copy'
import { $matrixDriveLocation, currentDrivePlace, requestMatrixDriveIntent } from './drive-finder'
import {
  $matrixDriveTaskSelection,
  clearMatrixDriveTaskSelections,
  clearMatrixDriveTaskSelectionsIfCurrent,
  matrixDriveTaskInputSelections,
  removeMatrixDriveTaskSelection,
  selectMatrixDriveFile,
  setMatrixDriveTaskScope
} from './drive-selection'
import type { MatrixDriveTaskScope } from './drive-selection'
import { MatrixExecutionPolicyControl } from './execution-policy-control'
import { executionPolicyOffersChoice } from './execution-policy-trigger'
import { firstSignInLanguage } from './first-language'
import { MatrixFirstLearningTiles } from './first-learning-tiles'
import {
  MatrixFirstRunCard,
  MatrixFirstRunPanel,
  matrixFirstRunPlace,
  MatrixFolderAccessRecovery
} from './first-run-card'
import {
  $firstRunGreetingFailed,
  $firstRunGreetingSent,
  firstRunGreetingSeed,
  firstRunGreetingSent,
  isFirstRunDialogueMessage,
  sendFirstRunGreeting,
  withoutFirstRunGreetingSeed
} from './first-run-greeting'
import { FirstRunGreetingSender } from './first-run-greeting-sender'
import { MatrixForwardDialog } from './forward-dialog'
import {
  matrixForwardNeedsLocalInvocation,
  type MatrixForwardTarget,
  matrixForwardTargets
} from './forward-targets'
import { useFounderCopy } from './founder/founder-copy'
import { FounderDraftChat } from './founder/founder-draft-chat'
import { $founderDraftOpen, closeFounderDraft, useFounderChatRequests } from './founder/founder-store'
import { FounderHeaderIdentity } from './founder/header-identity'
import { FounderIntroCard } from './founder/intro-card'
import { isFounderRoom } from './founder/roster-founder'
import { accountUsesAtumFree } from './google-connection-settings'
import { MatrixGoogleWriteProposals } from './google-write-card'
import { AssistantGreeting } from './greeting'
import {
  groupAssistantMode,
  groupAssistantRecipients,
  groupReplyMentions,
  groupTypedMentions
} from './group-assistants'
import { MatrixGroupHeaderTopic } from './group-details'
import { groupRecipientChoice, useGroupRoomPolicy } from './group-room-policy'
import { groupRoomCopy, GroupRoomSettings } from './group-room-settings'
import { GroupThreadPreview } from './group-thread-preview'
import { HermesPrompts } from './hermes-prompts'
import {
  $matrixHistoryReveal,
  clearExactMatrixHistoryReveal,
  clearMatrixHistoryReveal,
  companyHistoryRevealProjected,
  revealMatrixHistoryMessage
} from './history-search'
import { registerInAppBrowser } from './in-app-links'
import { invocationCopy, invocationNoticeVisible } from './invocation-notice'
import { MatrixLanguageProvider } from './language'
import { matrixChatRoomToOpen, matrixRememberedChat, rememberMatrixLastChat } from './last-chat'
import { runMatrixReadinessAction } from './launch-actions'
import { useLaunchCopy } from './launch-copy'
import { MatrixLaunchNotice, matrixLaunchNoticeKind } from './launch-notice'
import { MatrixLinkPreviewCard } from './link-preview-card'
import { matrixMessagePreviewLink } from './link-previews'
import { matrixAgentTyping, type MatrixTranscriptEntry, matrixTurnStatus, mergeLocalTurns } from './local-turns'
import { ChatLookPicker } from './look/look-picker'
import { resolveConversationLook } from './look/resolve-look'
import { MatrixMacSourcesNotice } from './mac-sources-notice'
import { MainAgentBadge } from './main-agent-badge'
import { MATRIX_MARKDOWN_HOST } from './markdown-host'
import {
  filterMatrixHumanMentions,
  insertMatrixMention,
  matrixBroadcastAudience,
  matrixBroadcastConfirmationKind,
  matrixBroadcastMentions,
  matrixBroadcastNeedsConfirmation,
  matrixHereMentionUserIds,
  matrixHumanMentions,
  matrixHumanMentionUserIds,
  matrixMentionMatch,
  matrixSendMentionsFit
} from './matrix-mentions'
import { type PreparedMediaAttachment, prepareImageAttachment, prepareVideoAttachment } from './media-prepare'
import { MatrixPersonAvatar } from './member-avatar'
import {
  MatrixDeletedMessage,
  MatrixFailedSend,
  MatrixFileCard,
  MatrixFileSave,
  MatrixMessageContextMenu,
  MatrixMessageMenu,
  MatrixMessageMore,
  type MatrixMessageReactAction,
  type MatrixMessageSavedAction,
  MatrixReactionChips,
  MatrixSenderLine
} from './message-actions'
import { matrixRoomShowsSenders, matrixRunBreak } from './message-runs'
import { matrixDateTime, matrixNewDay, matrixTranscriptFormats } from './message-time'
import { mobileChatCopy, useMobileCopy } from './mobile-copy'
import { MatrixMobileSetup } from './mobile-setup'
import { bindModelNamesAccount, learnSnapshotModelNames } from './model-names'
import { MatrixModelPicker } from './model-picker'
import { matrixNativeApproval, MatrixNativeApprovalCard } from './native-command-approval'
import { MatrixNavArrows } from './nav-arrows'
import {
  type MatrixNavEntry,
  type MatrixNavScreen,
  recordMatrixNav,
  resetMatrixNav,
  setMatrixNavHandler
} from './navigation-history'
import { MatrixNoReplyBanner, matrixUnansweredOwnerMessage } from './no-reply-banner'
import { MatrixNotificationLevelMenu } from './notification-level-menu'
import {
  $outgoingEchoes,
  addOutgoingEcho,
  dropOutgoingEchoes,
  matrixMessageRenderKey,
  type MatrixOutgoingEcho,
  pendingOutgoingEchoes,
  settleOutgoingEcho
} from './outgoing-echo'
import { MatrixPanelSearch, MatrixPanelSearchRow, MatrixScreenPreferencesButton } from './panel-search'
import { MatrixPeerIdentityPanel } from './peer-identity-panel'
import { directRoomWith } from './people'
import { useMatrixHandleContacts } from './person-handle-contacts'
import { PersonHandleLine } from './person-handle-line'
import {
  bindMatrixHandleOwnerFromSnapshot,
  useMatrixChatPeople,
  useMatrixHandles,
  useMatrixPeople
} from './person-handles'
import { matrixPersonInfoCopy } from './person-info-copy'
import { matrixConversationInfo } from './person-info-model'
import { MatrixPersonInfoPanel } from './person-info-panel'
import { matrixPersonLine, matrixTypingPersonName } from './person-name'
import { $matrixScreenNew } from './plus-menu'
import { bindMatrixPresenceSnapshot, clearMatrixPresence, matrixPresenceOnline } from './presence-store'
import { privateCosGreetingMarkdown } from './private-cos-greeting'
import { MatrixProfileAvatar } from './profile-avatar'
import { MatrixProfileEditor } from './profile-editor'
import { MatrixRailAccount, OwnAvatar, useOwnName } from './rail-account'
import { useRailBadgeCopy } from './rail-badge-copy'
import {
  matrixChatRailBadge,
  matrixDriveRailBadge,
  matrixStoreRailBadge,
  matrixWorkRailBadge,
  useMatrixDriveRailView,
  useMatrixStoreSeen,
  useMatrixWorkAttention
} from './rail-badges'
import { railSurfaceState } from './rail-surfaces'
import { useMatrixReadAttention } from './read-attention'
import { matrixFirstUnreadMessageId } from './read-marker'
import { matrixReadinessCopy, matrixSetupCooldown } from './readiness-copy'
import { ResultRecoveryOutcome, useResultRecovery } from './result-recovery'
import { richContentCopy } from './rich-content-copy'
import { MatrixRichContentDialog } from './rich-content-dialog'
import { MatrixRichRow } from './rich-row'
import { MatrixPersonRichText } from './rich-text/person-rich-text'
import {
  $matrixRightPanel,
  MATRIX_RIGHT_PANEL_MIN_WINDOW,
  type MatrixRightPanelScreen,
  rightPanelToggleCopy,
  setMatrixRightPanel
} from './right-panel'
import {
  anyAgentPrompts,
  assistantTarget,
  primaryAgent,
  roomAgentActivity,
  roomAgentHermes,
  roomAgentUserId,
  roomRosterAgent,
  snapshotForRoom
} from './room-agent'
import { RoomUpgradeBand } from './room-upgrade-band'
import { MatrixRosterConversations } from './roster-conversations'
import { useRosterCopy } from './roster-copy'
import { matrixCanCreateAssistant, MatrixRosterCreate, type MatrixRosterCreation } from './roster-create'
import { useRosterCreateCopy } from './roster-create-copy'
import {
  $matrixRosterFilterByAccount,
  availableMatrixRosterFilters,
  effectiveMatrixRosterFilter,
  matrixRememberedRosterFilter,
  rememberMatrixRosterFilter
} from './roster-filter'
import { MatrixRosterFilterButton } from './roster-filter-button'
import { DiscoverRosterButton } from './roster-foot-button'
import { type MatrixRosterHit, MatrixRosterMessageResults, useRosterSearchCopy } from './roster-message-results'
import { matrixPrimaryAgentName, matrixRosterAgentName, type MatrixRosterProjection, projectMatrixRoster } from './roster-model'
import { matrixAgentConversationRoom } from './roster-preview'
import { roomTypingUsers } from './roster-working'
import {
  matrixTeamSpaceRoomCompanyId,
  matrixTeamSpaceRoomToOpen,
  matrixTeamSpaceSelection,
  rememberMatrixTeamSpaceRoom
} from './screen-selection'
import { $matrixDeviceToShow, VerificationPrompt } from './security-panel'
import { MatrixSendState } from './send-state'
import { SETTINGS_SEARCH_ALIASES, type SettingsSectionId } from './settings-index'
import { settingsIndexCopy } from './settings-index-copy'
import { $matrixSettingsRequest } from './settings-requests'
import { type MatrixSettingsPane, MatrixSettingsSheet } from './settings-sheet'
import { MatrixSignIn } from './sign-in'
import {
  createMatrixSnapshotStore,
  type MatrixSnapshotStore,
  MatrixSnapshotStoreContext,
  useMatrixSnapshotStore
} from './snapshot-atoms'
import { subscribeMatrixSnapshots } from './snapshot-subscription'
import { MatrixStartChatButton } from './start-chat'
import { matrixStartupBlocking, MatrixStartupScreen } from './startup-screen'
import { MatrixStoreSidebar, useMatrixStoreNavigation } from './store/store-sidebar'
import { $matrixStoreDraft, MatrixStoreDraftSeed } from './store/store-try'
import { $matrixStoreHubRequest, $matrixStoreShelfRequest, matrixInAppTopUp, openMatrixTopUp } from './store/top-up'
import { GoogleSwitchLine, SubscriptionFallbackLine } from './subscription-fallback-line'
import { useMatrixSurfaces } from './surface-sources'
import { $teamSpaceSidebarHidden, toggleTeamSpaceSidebar } from './team-space-sidebar'
import {
  ArchivedChannelBanner,
  ChannelGlyphFor,
  ChannelHeaderMetaFor,
  ChannelTitleFor,
  useChannelTitle
} from './team-space/channel-chrome'
import { ChannelIntroFor } from './team-space/channel-intro'
import { $companyChannels } from './team-space/channels-store'
import { CompanyBotDmIntro } from './team-space/company-bot-dm-intro'
import { CompanyBotProfileButton, CompanyBotProfileHost } from './team-space/company-bot-profile-sheet'
import { bindCompanyBotAccount, useCompanyBotLabel, useCompanyBotName } from './team-space/company-bot-store'
import {
  ConversationFaceFor,
  ConversationMenu,
  ConversationTitleFor,
  ReadOnlyConversationBanner,
  useConversationTitle
} from './team-space/conversation-chrome'
import { $companyConversations, $companySelfRefs } from './team-space/conversations-store'
import { useTeamSpaceDetailPane } from './team-space/detail-pane'
import { activateTeamSpaceCacheAccount } from './team-space/directory-store'
import { type FormattedText } from './team-space/formatting'
import { TeamSpaceFormattingBar, TeamSpaceFormattingToggle } from './team-space/formatting-bar'
import { companyShortcutHandlers, requestTeamSpaceIntent } from './team-space/intents'
import {
  $companyInviteInbox,
  pendingCompanyInvitations,
  setCompanyInviteInboxAccount,
  startCompanyInviteInboxPolling
} from './team-space/invite-inbox'
import {
  $matrixInviteJoinRequest,
  clearMatrixInviteJoinRequest,
  useMatrixInviteLinkBridge
} from './team-space/invite-join'
import { teamSpaceAccountKey, teamSpaceKey } from './team-space/keys'
import { MembershipLineView } from './team-space/membership-line'
import { TeamSpaceMentionContent } from './team-space/mention-content'
import { TeamSpaceMentionMenu, type TeamSpaceMentionOption } from './team-space/mention-menu'
import {
  $matrixMessageLinkRequest,
  useMatrixMessageLinkBridge
} from './team-space/message-links'
import {
  TeamSpaceDayDivider,
  teamSpaceFirstUnreadMessageId,
  teamSpaceNewDay,
  TeamSpaceNewMessagesDivider,
  TeamSpaceRepliesDivider,
  TeamSpaceThreadSummary,
  THREAD_SUMMARY_FACES_MAX
} from './team-space/message-parts'
import { PinnedMessageMarker, PinnedMessagesButton, PinnedMessagesPanel } from './team-space/pinned-panel'
import { CompanyBotNameFor, PrivateCosFaceFor, PrivateCosMenu, usePrivateCosName } from './team-space/private-cos-chrome'
import {
  $companyPrivateCos,
  companyPrivateCosBoundRoomId,
  companyPrivateCosRoom
} from './team-space/private-cos-store'
import { teamSpaceReplyActions } from './team-space/reply-target'
import { useSavedMessagesCopy } from './team-space/saved-messages-copy'
import { scheduleAttempts } from './team-space/scheduled-attempt'
import { useScheduledPostsBridge } from './team-space/scheduled-availability'
import { ScheduleSendMenu } from './team-space/scheduled-posts'
import { parseTeamSpaceSlash, runTeamSpaceSlash, teamSpaceSlashActions, teamSpaceSlashSuggestions } from './team-space/slash-commands'
import { slashCommandsCopy } from './team-space/slash-commands-copy'
import { useCompanyChannelFacts } from './team-space/use-channel-facts'
import { MatrixTerminalOffers } from './terminal'
import { prepareMatrixDocumentClose, releaseMatrixDocumentClose, runMatrixCommand } from './text-document-actions'
import { matrixThreadCopy } from './thread-copy'
import { loadTimelineHistoryPage, MATRIX_TIMELINE_SEARCH_PAGES, waitForTimelineProjection } from './timeline-history'
import { followTranscriptEnd } from './transcript-follow'
import { MatrixTurnHandoffActions } from './turn-handoff'
import {
  formatMatrixTypingLabel,
  MatrixTypingIndicator,
  type MatrixTypingParticipant
} from './typing-indicator'
import { MatrixUndecryptableMessage } from './undecryptable-message'
import { useMatrixCloudStop } from './use-cloud-stop'
import { useRosterSearch } from './use-roster-search'
import { useShellShortcuts } from './use-shell-shortcuts'
import { MatrixDirectAssistantAttribution } from './verified-assistant'
import { useVideoConsentAsk } from './video-consent-ask'
import { VideoConsentCard } from './video-consent-card'
import { ensureVirtualMessageMounted, MatrixVirtualizedTranscript } from './virtualized-transcript'
import { useMatrixReadAloud } from './voice'
import { MatrixVoiceLedge, MatrixVoiceStart, useMatrixVoiceNote } from './voice-note/composer'
import { MatrixVoiceTranscriptInline } from './voice-note/transcript'
import { matrixWalletCopy } from './wallet-copy'
import { useMatrixWalletHistory } from './wallet-ui'
import { MatrixWebPreviewOfferCard } from './web-preview-offer'
import { reportMatrixWindowFailure } from './window-failure'
import { useMatrixWindowMode } from './window-mode'
import { useWorkConsentAsk } from './work-consent-ask'
import { WorkConsentCard } from './work-consent-card'
import {
  type MatrixDrivePreviewRequest,
  MatrixWorkbench,
  matrixWorkbenchCrowdsRoster,
  matrixWorkbenchScope
} from './workbench'
import { useMatrixWorkbenchCopy } from './workbench-copy'
import { MatrixWorkspace } from './workspace'

declare global {
  interface Window {
    atumMatrix: MatrixUiBridge
  }
}

const initial: MatrixSnapshot = {
  state: 'signed_out',
  identity: null,
  rooms: [],
  roomId: null,
  messages: [],
  error: null
}

const initialWindowFacts: MatrixWindowFacts = {
  platform: '',
  isFullscreen: false,
  windowButtonPosition: null,
  overlayWidth: 0
}

// The composer owns the draft. The adjacent transcript owns the displayed history.
const EMPTY_COMPOSER_MESSAGES: readonly ThreadMessage[] = []

// assistant-ui keys its conversion cache by this function and each source message.
/** The side panel's default (Work's 540 px, narrowed so the chat keeps its floor) as a percent of `splitWidth`. */
function sidePanelPercentFor(splitWidth: number): number {
  return atumSidePanelPercent(fitAtumSidePanelWidth(ATUM_SIDE_PANEL_DEFAULT_WIDTH, splitWidth), splitWidth)
}

function asThreadMessage(message: ThreadMessageLike): ThreadMessageLike {
  return message
}

function useTranscriptFormats(locale: string) {
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone

  return useMemo(() => matrixTranscriptFormats(locale, timeZone), [locale, timeZone])
}

const ConversationActions = createContext<{
  formats: ReturnType<typeof matrixTranscriptFormats>
  room: MatrixRoom
  /** Team Space's Slack rows (`teamSpacePresentation`): layout only, never a verified binding. */
  teamSpaceLayout?: boolean
  accountKey?: string
  cloud?: boolean
  /** The assistant's Matrix user: its answers render as markdown, as in the old app. */
  assistantUserId?: string
  assistantName?: string
  ownerUserId?: string
  ownerDeviceId?: string
  /** The open room's members, for the names people go by and their photos (display only). */
  members?: MatrixMember[]
  /** The owner's agents, for their roster photos beside their runs (display only). */
  agents?: readonly MatrixAgentView[]
  /** The signed app catalog, for matching a bot-api message to its official app. */
  appBots?: readonly AppDescriptor[]
  /** Standard Matrix threads in this channel; they inherit the room audience. */
  threads?: MatrixThread[]
  /** The owner's private account-data Saved list. */
  savedMessages?: MatrixSavedMessagesSnapshot
  /** Standard shared room pins and the live state-event permission. Team Space only. */
  pinnedMessages?: MatrixSnapshot['pinnedMessages']
  /** Opens one root in the room's single thread panel. */
  openThread?: (rootId: string) => void
  /** Present inside the panel so a thread reply never creates a nested thread. */
  threadRootId?: string
  offline?: boolean
  fail: (cause?: unknown) => void
  /** Opens an official bot's chat; a refusal names the bot (app-bots/open.ts). */
  openAppBot(appId: string): Promise<void>
  hermes?: MatrixSnapshot['hermes']
  listening: boolean
  recover: boolean
  assistantEligible: boolean
  /** The top-up, where running out stopped a turn: the Store's checkout, or Atum's payments page. */
  topUp?: () => Promise<void>
  /** The owner's own agents: their answers get the action row, never Report. */
  agentUserIds?: readonly string[]
  /** Display-only: the name of the person who sent a cited message in this room. */
  citationSenderName?(eventId: string): string | undefined
  /** The message box, for an answer's Retry and a message's Reply and Edit. */
  composer?: MatrixComposerActions | null
  /** The newest answer keeps its action row in sight. */
  latestAnswerId?: string
  /** The room's newest message from anyone else: a bot's reply buttons live only there. */
  latestIncomingId?: string
  /** Opens this chat's own app panel on a declared route, as the composer's "+" does. */
  openAppRoute?: (appId: string, routeId: string, startParam?: string) => void
  /** The assistant's first-run greeting: the Connections block stays right under it in the chat's history. */
  firstRunGreetingReplyId?: string
  /** What that Connections list needs from the window. */
  firstRunConnections?: {
    assistantName: string
    googleAssistant?: MatrixSnapshot['googleAssistant']
    learningOffered: boolean
    roomId?: string
    trackOpen?: boolean
    usesAtumFree: boolean
  }
  /** Your newest message: nothing under it says "Sent" any more, but the composer keeps its
   * starter prompts only until you have written once. */
  latestOwnId?: string
  /** The same message by its render identity (`renderKey`, else its ID): matched against a row's own
   * key, so the reserved Seen slot stays put while the transcript store catches up with an ID change. */
  latestOwnKey?: string
  /** First loaded unread message in a Team Space room. */
  firstUnreadId?: string
  /** Opens the one multi-target forward dialog owned by this transcript. */
  forward?: (message: MatrixMessage, sourceName: string) => void
  /** "Turn into task": present only in an active public company channel. */
  captureCard?: CompanyBoardCapture
  /** Settings › Privacy, where the recovery key brings older messages back. */
  restoreMessages?: () => void
  backupAvailable?: boolean
  reviewDevices?: (thisMac: boolean) => void
} | null>(null)

type MatrixThreadFilter = 'recent' | 'following' | 'unread'

interface MatrixThreadView {
  roomId: string
  filter: MatrixThreadFilter
  rootId?: string
  fromList?: boolean
}

/** Scrolls the transcript to one of its messages and marks it for a moment (a reply's quote). */
function jumpToMessage(eventId: string, root: ParentNode = window.document, retryIfVirtual = false): boolean {
  const findTarget = () =>
    // Event ids carry characters a selector would need escaped: compare them as values instead.
    [...root.querySelectorAll<HTMLElement>('[data-matrix-message-id]')].find(
      element => element.dataset.matrixMessageId === eventId
    )

  const highlight = (target: HTMLElement) => {
    const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    target.scrollIntoView({ block: 'center', behavior: still ? 'auto' : 'smooth' })
    target.setAttribute('data-matrix-highlight', '')
    window.setTimeout(() => target.removeAttribute('data-matrix-highlight'), 1600)
  }

  const target = findTarget()

  if (target) {
    highlight(target)

    return true
  }

  if (ensureVirtualMessageMounted(eventId, root) && retryIfVirtual) {
    let attempts = 0

    const retry = () => {
      const mounted = findTarget()

      if (mounted) {
        highlight(mounted)

        return
      }

      if (++attempts < 10) {
        requestAnimationFrame(retry)
      }
    }

    requestAnimationFrame(retry)
  }

  return false
}

const AppHistoryMessageBubble = memo(function AppHistoryMessageBubble({ entry }: { entry: MatrixAppHistoryEntry }) {
  const { locale } = useI18n()

  const time = useMemo(
    () => new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(entry.occurredAt),
    [entry.occurredAt, locale]
  )

  const own = entry.role === 'owner'

  return (
    <MessagePrimitive.Root
      className={`relative flex flex-col gap-1 py-2 ${own ? 'items-end' : 'items-start'}`}
      data-app-history-id={entry.id}
      data-app-history-role={own ? 'owner' : 'app'}
      data-slot={own ? 'aui_user-message-root' : 'aui_assistant-message-root'}
    >
      <span className="text-xs text-(--atum-ink-faint)" data-app-history-source>
        {appLocalizedCopy(entry.source.label, locale, entry.source.id)} · {time}
      </span>
      <div
        className={
          own
            ? 'composer-human-message max-w-full whitespace-pre-wrap break-words'
            : 'app-history-message matrix-chat-bubble max-w-full'
        }
      >
        {own ? entry.text : <MarkdownContent host={MATRIX_MARKDOWN_HOST} isRunning={false} text={entry.text} />}
      </div>
    </MessagePrimitive.Root>
  )
})

function connectLimitedAppBot(appId: string, fail?: () => void) {
  const apps = window.atumMatrix.apps

  if (!apps) {
    return
  }

  // The limit outcome is a Connect action, never an automatic resend: the person
  // starts the existing sign-in and explicit confirmation flow themselves.
  void apps.connection(appId, 'begin', { autoConfirm: true }).catch(() => fail?.())
}

/** A join or departure in a Team Space channel, named as the chat names its people. */
const MatrixMembershipRow = memo(function MatrixMembershipRow({ line }: { line: MatrixMembershipLine }) {
  const action = useContext(ConversationActions)
  const people = useMatrixChatPeople(action?.members, action?.ownerUserId)
  const you = line.userId === action?.ownerUserId

  // The room's list drops someone who left; the event still has the name it gave them.
  const named =
    line.name && !people.members?.some(member => member.userId === line.userId)
      ? { ...people, members: [...(people.members ?? []), { userId: line.userId, name: line.name }] }
      : people

  return (
    <MessagePrimitive.Root data-slot="aui_system-message-root">
      <MembershipLineView
        kind={line.kind}
        name={you ? '' : matrixPersonLine(line.userId, named)}
        timestamp={line.timestamp}
        you={you}
      />
    </MessagePrimitive.Root>
  )
})

type MatrixEventMetadata = {
  matrix: MatrixMessage
  consecutiveReply: boolean
  runStart: boolean
  runEnd: boolean
  dayStart: boolean
  local?: MatrixTranscriptEntry['local']
  reply?: MatrixMessage
  question?: MatrixMessage
  answered?: boolean
  threadReplies?: number
  appBotOutcome?: AppBotMessageOutcome
  /** Render identity only (`matrixMessageRenderKey`): keeps your message's row mounted while its
   * ID moves from echo to pending to synced event. Never an event ID for commands. */
  renderKey?: string
}

function matrixEventMetadataEqual(left: MatrixEventMetadata, right: MatrixEventMetadata): boolean {
  if (left === right) {
    return true
  }

  const { local: leftTurn } = left
  const { local: rightTurn } = right

  return (
    left.matrix === right.matrix &&
    left.consecutiveReply === right.consecutiveReply &&
    left.runStart === right.runStart &&
    left.runEnd === right.runEnd &&
    left.dayStart === right.dayStart &&
    leftTurn === rightTurn &&
    left.reply === right.reply &&
    left.question === right.question &&
    left.answered === right.answered &&
    left.threadReplies === right.threadReplies &&
    left.appBotOutcome === right.appBotOutcome &&
    left.renderKey === right.renderKey
  )
}

type MatrixRowMetadata =
  | MatrixEventMetadata
  | { membership: MatrixMembershipLine }
  | { appHistory: MatrixAppHistoryEntry }

function MatrixMessageBubble() {
  const row = useAuiState(state => state.message.metadata.custom) as MatrixRowMetadata
  const position = useAuiState(state => state.message.index + 1)

  if ('membership' in row) {
    return <MatrixMembershipRow line={row.membership} />
  }

  if ('appHistory' in row) {
    return <AppHistoryMessageBubble entry={row.appHistory} />
  }

  if (row.matrix.googleSwitch && !row.matrix.redacted) {
    return (
      <MessagePrimitive.Root data-slot="aui_system-message-root">
        <GoogleSwitchLine switched={row.matrix.googleSwitch} timestamp={row.matrix.timestamp} />
      </MessagePrimitive.Root>
    )
  }

  return <MatrixEventMessageBubble position={position} row={row} />
}

const TRANSCRIPT_MESSAGE_COMPONENTS = {
  UserMessage: MatrixMessageBubble,
  AssistantMessage: MatrixMessageBubble
}

const MatrixTimestamp = memo(function MatrixTimestamp({
  className,
  full,
  timestamp,
  value
}: {
  className?: string
  full: string
  timestamp: number
  value: string
}) {
  return (
    <Tip label={full}>
      <time className={className} dateTime={matrixDateTime(timestamp)} tabIndex={0}>
        {value}
      </time>
    </Tip>
  )
})

/** Stable message component: activity and command state remain scoped to its Matrix event.
 * Every message has a floating toolbar on hover or focus (React, Reply, and a "…" with Copy,
 * Edit and Delete for yours, Copy and Report for people's, Copy, Read aloud and Retry for an
 * answer); right-clicking a message opens the same "…". Reactions sit under a message,
 * replies quote what they answer, an edited message says so and a deleted one keeps its place
 * as one line. Everyone but you writes markdown. Everyone's words are bubbles: in a group a
 * sender's name opens each run, and their photo sits beside its last bubble. */
const MatrixEventMessageBubble = memo(
  function MatrixEventMessageBubble({ position, row }: { position: number; row: MatrixEventMetadata }) {
  const copy = useMatrixCopy()
  const chat = useChatCopy()
  const savedCopy = useSavedMessagesCopy()
  const action = useContext(ConversationActions)
  const companyAIStatuses = useStore($companyAIStatuses)
  const privateCosCompanyId = action?.room.companyPrivateCos?.companyId

  const privateCosKey = action?.accountKey && privateCosCompanyId
    ? teamSpaceKey(action.accountKey, privateCosCompanyId)
    : ''

  const privateCosRecords = useStore($companyPrivateCos, { keys: [privateCosKey] })
  const privateCosState = privateCosRecords[privateCosKey]
  // Senders, replies, receipts and mentions in a message: names only, never a public @handle.
  const people = useMatrixChatPeople(action?.members, action?.ownerUserId)

  const {
    matrix: message, local, reply, consecutiveReply, runStart, runEnd, question, answered,
    dayStart, threadReplies, appBotOutcome
  } = row

  // A bot-api message is drawn only when the sender is that app's official bot (and, in an
  // encrypted room, native pinned-device evidence says so). Everything else keeps today's UI.
  const botApp = action?.appBots ? botApiAppForMessage(action.appBots, message) : undefined
  const botApi = action && botApp ? authorizedBotApi(botApp, message, action.room.encrypted) : undefined
  // Its 1.2 rich block (plain rooms only) replaces the v1 formatted body and keyboard outright.
  const botApiRich = action && botApp ? authorizedBotApiRich(botApp, message, action.room.encrypted) : undefined

  const botApiRichContext: BotApiRichContext | undefined =
    botApiRich && botApp && action
      ? {
          app: botApp,
          messageId: message.id,
          room: action.room,
          ownUserId: action.ownerUserId,
          thread: Boolean(action.threadRootId || message.threadRootId || message.inThread),
          latestIncomingId: action.latestIncomingId,
          composer: action.composer,
          openAppRoute: action.openAppRoute
        }
      : undefined

  const privateCosGreeting = privateCosGreetingMarkdown(message)

  const { locale, t } = useI18n()
  const [pending, setPending] = useState(false)
  const [result, setResult] = useState<MatrixInvocationResult | null>(null)
  const [reported, setReported] = useState(false)
  const [pinning, setPinning] = useState(false)
  const [savedOverride, setSavedOverride] = useState<boolean | null>(null)
  const [savedPending, setSavedPending] = useState(false)
  const [toCardFailed, setToCardFailed] = useState(false)
  // "Turn into task" keeps the person here: the card it made is offered, never opened for them.
  const [toCardAdded, setToCardAdded] = useState<string>()
  // An answer that could not be read aloud says so under it; its "…" (beside the bubble) owns the audio.
  const [readAloudFailure, setReadAloudFailure] = useState<string>()
  const recovery = useResultRecovery(action?.room.id, message.id)

  const formats = action!.formats

  const settled = !message.decryptionFailed && !message.pending && !message.failed
  const companyAnswer = companyAIAnswerProjection(message)

  const companyAI =
    action?.room.companyChannel && action.accountKey
      ? companyAIStatuses[companySpaceScope(action.accountKey, action.room.companyChannel.companyId)]
      : undefined

  const privateCosRoom = action?.room && companyPrivateCosRoom(privateCosState, [action.room])
  const privateCosBinding = privateCosState?.view.state === 'ready' ? privateCosState.view.binding : undefined

  // The Chief of Staff's no-answer line ("needs Protons", "Stopped."): said in the reader's language.
  // A channel requires its shared-agent thread reply; a private room requires the exact current
  // platform binding and its private agent. A room marker or matching English text alone is never enough.
  const companyStatus = action?.room.companyChannel
    ? companyAIThreadStatus(message, companyAI)
    : privateCosRoom
      ? companyAIPrivateCosStatus(message, privateCosBinding?.agentUserId)
      : undefined

  const companyAgent = Boolean(
    (!message.own &&
      companyAnswer &&
      action?.room.companyChannel?.companyId === companyAnswer.companyId &&
      action.room.companyChannel.channelId === companyAnswer.channelId &&
      (!companyAI || companyAI.agent.userId === message.sender)) ||
    companyStatus
  )

  // Plain Matrix replies have no answer projection, and a projection alone cannot identify a sender.
  // Match the scoped channel agent or the exact private-room binding for both the name and the profile.
  const companyBotId = message.own || botApp || action?.agentUserIds?.includes(message.sender)
    ? undefined
    : companyAI && message.sender === companyAI.agent.userId
      ? companyAI.companyId
      : privateCosRoom && message.sender === privateCosBinding?.agentUserId
        ? privateCosCompanyId
        : undefined

  const companyBotName = useCompanyBotLabel(
    action?.accountKey ?? '',
    companyBotId,
    companyAI?.agent.displayName ??
      (companyBotId ? action?.members?.find(member => member.userId === message.sender)?.name : undefined)
  )

  const companyBotProfile = companyBotId && action?.accountKey
    ? { accountKey: action.accountKey, companyId: companyBotId, roomId: action.room.id }
    : undefined

  const agent = Boolean(!message.own && (action?.agentUserIds?.includes(message.sender) || companyAgent))
  const authenticatedBotNotice = message.appBot?.authenticated === true && message.appBot.kind === 'notice'
  // An assistant's notice (it held a reply it couldn't quote) is a quiet status line, not an
  // answer: no answer row, so nothing offers to ask its message again without the quote.
  const status = (agent && Boolean(message.notice)) || authenticatedBotNotice || Boolean(companyStatus)
  // In its own private chat the assistant's answers are bare text, with no name above them.
  const ownAssistant = Boolean(!message.own && action?.assistantEligible && message.sender === action.assistantUserId)

  // A web link's preview card under the text (link-preview-card.tsx): plain chats only, never
  // under a status line, a check-in card or the private-CoS greeting. An app bot's message has a
  // card only for the one URL its authorized rich block names (off by default).
  const previewLink =
    action && !status && !privateCosGreeting && !(message.checkIn && ownAssistant)
      ? matrixMessagePreviewLink(message, action.room.encrypted, botApiRich)
      : null

  const person = !message.own && !agent && message.sender !== action?.assistantUserId
  // A group shows who is talking: a name over a run's first bubble, a face beside its last. A
  // Preserve user-visible identity, state and recovery behavior across connection changes.
  const group = Boolean(action?.room && matrixRoomShowsSenders(action.room))
  const senderMember = action?.members?.find(member => member.userId === message.sender)
  const senderAgent = action?.agents?.find(value => value.userId === message.sender)
  // Team Space reads like Slack: every message on the left, edge to edge, and each run opens on
  // the sender's face, name and time. A new day starts a new run under its day line.
  const flat = Boolean(action?.teamSpaceLayout)
  const savedScope = Boolean(action?.room.companyChannel || action?.room.companyConversation)
  const flatRunStart = runStart !== false || Boolean(dayStart)
  // Ordinary incoming messages use their declared Matrix HTML. Specialized message
  // types keep their own projections and Team Space retains its mention pills.
  const incomingRich = !message.own && !companyAgent && !botApp && !status && !privateCosGreeting && !(flat && message.mentions)
    ? message.formattedBody
    : undefined

  // Slack tints a mention of you in a channel or group DM; a Team Space DM is all to you and draws none.
  const mentioned = Boolean(
    !message.own &&
      action?.ownerUserId &&
      (message.mentions?.room || message.mentions?.userIds.includes(action.ownerUserId)) &&
      (!flat || teamSpaceMentionTint(action.room))
  )

  const projectedSaved = Boolean(
    savedScope && action?.savedMessages?.records.some(saved =>
      saved.room_id === action.room.id && saved.event_id === message.id)
  )

  const saved = savedOverride ?? projectedSaved

  useEffect(() => {
    if (savedOverride === projectedSaved) {
      setSavedOverride(null)
    }
  }, [projectedSaved, savedOverride])

  const menuLabel = [
    t.matrixShell.messageActions,
    t.matrixShell.messagePosition(position),
    Number.isFinite(message.timestamp) ? formats.menu.format(message.timestamp) : ''
  ]
    .filter(Boolean)
    .join(' · ')

  const name =
    message.sender === action?.assistantUserId
      ? action.assistantName
      : companyBotProfile
        ? companyBotName
        : matrixPersonLine(message.sender, people)

  const ready = Boolean(action?.composer?.ready)
  const assistantChat = Boolean(action?.room.assistant && action.assistantEligible)
  // Plain m.audio lacks the voice marker and is deliberately not a downloadable attachment.
  const transcript = message.voiceTranscript?.status !== 'empty' ? message.voiceTranscript : undefined
  const text = botApi?.photo || message.attachment || transcript || message.redacted ? '' : message.body

  // Matrix's own features act on a message the server has (never a local echo, a local turn
  // still on its way, an unreadable or a deleted message), in a chat you are in, encrypted or
  // plain (0.20), as long as it came the way its room sends (never plaintext in an encrypted one).
  const actionable = Boolean(
    action &&
    settled &&
    !message.redacted &&
    message.id.startsWith('$') &&
    action.room.membership === 'join' &&
    (message.encrypted || !action.room.encrypted)
  )

  // Native Hermes asking before it runs a command on your Mac: its own prompt, drawn as one card.
  const nativeApproval = agent && actionable && !flat ? matrixNativeApproval(message) : null

  const stableMessageLinkTarget = actionable && action?.room.companyChannel
    ? {
        companyId: action.room.companyChannel.companyId,
        roomId: action.room.id,
        eventId: message.id,
        ...(action.threadRootId && action.threadRootId !== message.id ? { threadRootId: action.threadRootId } : {})
      }
    : undefined

  const stableMessageLink = validMatrixMessageLinkTarget(stableMessageLinkTarget)
    ? matrixMessageLink(stableMessageLinkTarget)
    : undefined

  const pinned = Boolean(action?.pinnedMessages?.entries.some(entry => entry.eventId === message.id))

  const onPin = actionable && action?.pinnedMessages?.canChange
    ? () => {
        setPinning(true)
        void window.atumMatrix
          .command({ kind: 'pinMessage', roomId: action.room.id, eventId: message.id, pinned: !pinned })
          .catch(action.fail)
          .finally(() => setPinning(false))
      }
    : undefined

  // Mattermost's "Mark as Unread" on a Team Space message in the channel itself (a thread keeps its own
  // read state): a private return point there, never a rewound receipt.
  const onMarkUnread = actionable && action && !local && !message.thread && !action.threadRootId &&
    (action.room.companyChannel || action.room.companyConversation) && message.id.startsWith('$')
    ? () => void window.atumMatrix
        .command({ kind: 'markUnreadFrom', roomId: action.room.id, eventId: message.id })
        .catch(action.fail)
    : undefined

  // A person's words in a public company channel can become a task that links back here.
  const captureCard = action?.captureCard

  const toCard =
    captureCard && stableMessageLink && text && !message.attachment && !message.companyFile && !botApi?.photo && !status
      ? {
          busy: captureCard.busy,
          label: matrixCompanyBoardCopy(locale).turnIntoTask,
          onSelect: () => {
            setToCardFailed(false)
            void captureCard
              .capture(text, stableMessageLink)
              .then(cardId => cardId && setToCardAdded(cardId))
              .catch(() => setToCardFailed(true))
          }
        }
      : undefined

  const nameOf = (userId: string) =>
    userId === action?.ownerUserId
      ? t.dm.you
      : userId === action?.assistantUserId
        ? (action.assistantName ?? matrixPersonLine(userId, people))
        : matrixPersonLine(userId, people)

  const eventCommand = (kind: 'download') =>
    action &&
    void window.atumMatrix
      .command({
        kind,
        roomId: action.room.id,
        eventId: message.id,
        ...(message.companyFile ? { companyFile: true as const } : {})
      })
      .catch(action.fail)

  // A failed message is always the SDK's own pending event (NOT_SENT): Try now resends that event.
  const retryFailed = async () => {
    if (!action) {
      throw new Error('matrix_unsent_message_changed')
    }

    await runMatrixCommand({ kind: 'resend', roomId: action.room.id, eventId: message.id })
  }

  const react = (key: string, reacted: boolean) =>
    action &&
    void window.atumMatrix
      .command({ kind: 'react', roomId: action.room.id, eventId: message.id, key, reacted })
      .catch(action.fail)

  // Reactions live in the message's options (the "…" menu and the right-click menu alike):
  // the native Matrix reaction command, only while the message can take one. Absent otherwise,
  // never a second write path.
  const reactAction: MatrixMessageReactAction | undefined = actionable
    ? { reactions: message.reactions ?? [], onReact: react }
    : undefined

  const threadSummary = action?.threads?.find(thread => thread.root.id === message.id)

  // Team Space follows Mattermost's Collapsed Reply Threads: Reply on a channel message opens its thread.
  const { onReply, onThread } = teamSpaceReplyActions({
    teamSpace: Boolean(action?.room.companyChannel || action?.room.companyConversation),
    quote: actionable && action?.composer?.replies ? () => action.composer?.reply(message) : undefined,
    openThread: actionable && action?.openThread && !message.thread && !action.threadRootId
      ? () => action.openThread?.(message.id)
      : undefined
  })

  const savedAction = savedScope && actionable && action?.savedMessages?.writable
    ? {
        active: saved,
        busy: savedPending,
        label: saved ? savedCopy.remove : savedCopy.save,
        onSelect: () => {
          const next = !saved
          setSavedPending(true)
          void window.atumMatrix.command({
            kind: 'savedMessage',
            roomId: action.room.id,
            eventId: message.id,
            saved: next
          }).then(() => setSavedOverride(next)).catch(action.fail).finally(() => setSavedPending(false))
        }
      }
    : undefined

  // An unanswered message on the room path runs in place, without posting a second copy;
  // anything else is asked again with the same words, through the message box. A cloud
  // assistant has no in-place run on this Mac (main refuses it): its Retry goes through the
  // message box, which hands the words to the cloud inbox (`sendAssistant`).
  const runInPlace = Boolean(
    action?.room.assistant && !action.cloud && action.hermes && !message.turn && !answered && !local
  )

  // A file you sent can be run in place too (the assistant reads it); asking again needs words.
  const retryOwn =
    !message.own || !assistantChat
      ? undefined
      : runInPlace
        ? () => {
            setPending(true)
            void window.atumMatrix
              .invokeHermes(action!.room.id, message.id, locale)
              .then(setResult)
              .catch(action!.fail)
              .finally(() => setPending(false))
          }
        : text
          ? () => action?.composer?.resend(message.body)
          : undefined

  const retryOwnDisabled = runInPlace ? pending || action?.hermes !== 'ready' || action.listening : !ready

  const deleteFailed = message.failed && action && !local
    ? () => window.atumMatrix.command({ kind: 'discard', roomId: action.room.id, eventId: message.id }).then(() => undefined)
    : undefined

  // Lines under someone else's message start where the bubble starts, past its avatar.
  const underText = message.own || flat || !group ? '' : 'ps-9'

  // An answer right under its question needs no quote. Inside the flat thread, the root is
  // already visible; only an interoperable client that quoted a different reply needs one.
  const threadQuote = Boolean(action?.threadRootId && message.replyTo !== action.threadRootId)

  const quote = Boolean(
    message.replyTo &&
    (threadQuote ||
      (!action?.threadRootId && (!consecutiveReply || message.thread || (!agent && !message.resultFor)))) &&
    !message.decryptionFailed &&
    !message.redacted
  )

  const forwardableKind = message.own || person || (agent && !status && !message.interim && !(message.checkIn && ownAssistant))

  const onForward = action?.forward && actionable && forwardableKind && !message.notice && !message.progress &&
    !message.companyFile && (Boolean(text) || message.attachment) && !(botApi?.photo && !message.attachment) &&
    // Forwarding re-sends only text, files and photos (forward-content.ts refuses `m.video`).
    message.rich?.kind !== 'video'
    ? () => action.forward?.(message, message.own ? t.dm.you : (name ?? message.sender))
    : undefined

  const ownMenu =
    message.own && action && (settled || message.failed) && !message.redacted && (text || retryOwn || actionable || deleteFailed) ? (
      <MatrixMessageMenu
        deleteNote={
          assistantChat
            ? chat.deleteMessageAssistantNote(action.assistantName ?? t.matrixShell.assistantName)
            : undefined
        }
        findDisabled={pending || action.hermes === 'running' || recovery.pending}
        kind="own"
        label={menuLabel}
        link={stableMessageLink}
        onDelete={
          actionable
            ? () =>
                window.atumMatrix
                  .command({ kind: 'redact', roomId: action.room.id, eventId: message.id })
                  .then(() => undefined)
            : deleteFailed
        }
        onEdit={actionable && text && ready ? () => action.composer?.editMessage(message) : undefined}
        onFindAnswer={action.recover && action.room.assistant && !local && !answered ? recovery.recover : undefined}
        onForward={onForward}
        onMarkUnread={onMarkUnread}
        onPin={onPin}
        onReply={onReply}
        onRetry={retryOwn}
        onThread={onThread}
        pinned={pinned}
        pinning={pinning}
        react={reactAction}
        retryDisabled={retryOwnDisabled}
        saved={savedAction}
        text={text}
        toCard={toCard}
      />
    ) : undefined

  const otherSender = message.sender !== action?.ownerUserId

  const reportMenu =
    person && action && actionable && (otherSender || text) ? (
      <MatrixMessageMenu
        kind="report"
        label={menuLabel}
        link={stableMessageLink}
        onForward={onForward}
        onMarkUnread={onMarkUnread}
        onPin={onPin}
        onReply={onReply}
        onReport={
          otherSender
            ? reason =>
                window.atumMatrix
                  .command({
                    kind: 'reportEvent',
                    roomId: action.room.id,
                    eventId: message.id,
                    userId: message.sender,
                    ...(reason ? { reason } : {})
                  })
                  .then(() => setReported(true))
            : undefined
        }
        onThread={onThread}
        pinned={pinned}
        pinning={pinning}
        react={reactAction}
        reported={otherSender ? reported : undefined}
        saved={savedAction}
        text={text}
        toCard={toCard}
      />
    ) : undefined

  // Your assistant's and other agents' answers get the same "…" as any message.
  // Notices, working lines and a check-in card are not answers.
  const answer = Boolean(
    agent && !status && !message.interim && action && settled && (text || message.attachment) && !(message.checkIn && ownAssistant)
  )

  // In a group the sender's face sits beside the last bubble of their run, level with its bottom
  // Preserve user-visible identity, state and recovery behavior across connection changes.
  const showAvatar = group && !message.own && !status && (person || agent) && runEnd !== false
  // Slack's run header: your own name too, since every message sits on the same side.
  const flatName = message.own ? (senderMember?.name ?? t.dm.you) : (name ?? message.sender)
  const time = Number.isFinite(message.timestamp) ? formats.clock.format(message.timestamp) : ''
  const fullTime = time ? `${time} · ${formats.fullDate.format(message.timestamp)}` : ''

  const timestamp = time ? (
    <MatrixTimestamp
      className="shrink-0 text-xs text-(--atum-ink-faint)"
      full={fullTime}
      timestamp={message.timestamp}
      value={time}
    />
  ) : undefined

  const timeEligible = settled && !status && !message.progress && !(message.checkIn && ownAssistant)
  const personEdited = Boolean(message.edited && !agent && !botApp)

  const editTime = personEdited && message.editedAt !== undefined
    ? chat.editedAt(
        matrixNewDay(message.timestamp, message.editedAt)
          ? `${formats.clock.format(message.editedAt)} · ${formats.fullDate.format(message.editedAt)}`
          : formats.clock.format(message.editedAt)
      )
    : undefined

  // Every bubble carries its own time in its bottom-right corner, as in Telegram: "edited" before
  // it and, on yours, the sending clock while it is still going. Nothing follows the time once the
  // server has it: the readers' faces under the message are the only delivery/read signal (owner
  // 2026-11-19), so a message nobody has read yet reads as any messaging app's does. Team Space
  // keeps Slack's header and gutter times.
  const sending = Boolean(message.own && message.pending && !local)

  // Your newest message keeps one Seen line's height from Send until a receipt fills it, so a
  // reader arriving never moves the transcript. Bubble layout only; Team Space stays as it was.
  const seenSlot = Boolean(
    message.own &&
      !local &&
      !flat &&
      !message.redacted &&
      !message.failed &&
      !message.decryptionFailed &&
      (row.renderKey ?? message.id) === action?.latestOwnKey
  )

  const editedLabel = mobileChatCopy[locale].edited

  const bubbleMeta = !flat && time && (timeEligible || (sending && !status)) ? (
    <span className="matrix-bubble-meta" data-matrix-bubble-meta>
      {personEdited && (
        <Tip label={editTime}>
          <span data-matrix-edited tabIndex={editTime ? 0 : undefined}>{editedLabel}</span>
        </Tip>
      )}
      <MatrixTimestamp full={fullTime} timestamp={message.timestamp} value={time} />
      {sending ? (
        // The words are for screen readers; the clock says it to everyone else.
        <span aria-label={copy.pending} className="inline-flex items-center" data-matrix-sending role="status">
          <Clock aria-hidden className="size-3" />
        </span>
      ) : null}
    </span>
  ) : undefined

  // The room the corner keeps free on the bubble's last line, in the corner's own type size
  // (`ch` there): its characters, an icon, and a little air. It never needs to be exact, only
  // never narrower than the corner, so the last word never runs under it.
  const bubbleMetaRoom = `calc(${time.length + (personEdited ? editedLabel.length + 1 : 0)}ch + ${
    sending ? '1.125rem' : '0rem'
  } + 0.75rem)`

  // How the bubble's text makes room for the corner (styles.css): your plain text's paragraph and
  // markdown's last paragraph or list item end in an invisible spacer; anything else gives the
  // corner its own row.
  const bubbleMetaFlow: 'plain' | 'markdown' | 'row' = message.own && !flat
    ? 'plain'
    : botApi || (companyAgent && companyAnswer) || incomingRich
      ? 'row'
      : 'markdown'

  // Slack's line shows who replied (in the order they first did), not the root's author unless they
  // answered in the thread too. The Chief of Staff wears its channel face; your agents their roster one.
  const threadSummaryFaces = [...new Set((threadSummary?.replies ?? []).map(reply => reply.sender))]
    .slice(0, THREAD_SUMMARY_FACES_MAX)
    .map(userId => {
      const member = action?.members?.find(value => value.userId === userId)
      const cos = companyAI?.agent.userId === userId ? companyAI.agent : undefined

      // A face shows the person's own initial, yours included (never the "You" label's).
      return {
        id: userId,
        name: cos?.displayName ?? member?.name ?? nameOf(userId),
        avatarMxc: member?.avatarMxc,
        agent: action?.agents?.find(value => value.userId === userId),
        ...(cos ? { companyAIPrincipal: cos.principal } : {})
      }
    })

  // A Chief of Staff status-only line with nothing to tell the reader (couldnt_confirm) is not drawn at
  // all. A reply carrying an answer projection never resolves to a status, so it always draws.
  if (companyStatus && !companyAIThreadStatusShown(companyStatus)) {
    return null
  }

  // The day and unread lines. In Team Space each is its own full-bleed row before the message, never inside its
  // hover or mention tint; bubble chats keep them inside the row as before.
  const dividers = (
    <>
      {message.id === action?.firstUnreadId && !dayStart && (
        <TeamSpaceNewMessagesDivider flat={flat} onJump={() => jumpToMessage(message.id, window.document, true)} />
      )}
      {dayStart && (
        <TeamSpaceDayDivider
          flat={flat}
          onJumpToNew={
            message.id === action?.firstUnreadId ? () => jumpToMessage(message.id, window.document, true) : undefined
          }
          timestamp={message.timestamp}
        />
      )}
    </>
  )

  // Right-click opens the message's options at the pointer, as in every chat app.
  return (
    <>
    {flat && dividers}
    <MatrixMessageContextMenu disabled={!(ownMenu || reportMenu || answer)}>
    <MessagePrimitive.Root
      className={flat
        ? `group/message relative flex flex-col items-stretch gap-1 ps-[3.75rem] pe-5 hover:bg-(--atum-row-hover) ${mentioned ? 'bg-(--atum-row-hover)' : ''} ${
            flatRunStart ? 'pt-2 pb-1' : 'py-0.5'
          }`
        : `group/message relative flex flex-col gap-1 ${message.own ? 'items-end' : 'items-start'} ${mentioned ? 'rounded-(--atum-r-card) bg-(--atum-row-hover)' : ''} ${
            // A run from one person reads as one block: its later messages sit close.
            !message.own && runStart === false ? '-mt-4 pt-0 pb-2' : 'py-2'
          }`}
      data-matrix-mentioned={mentioned || undefined}
      data-matrix-message-id={message.id}
      data-matrix-run-end={!message.own && runEnd !== false ? true : undefined}
      data-slot={message.own ? 'aui_user-message-root' : 'aui_assistant-message-root'}
      data-team-space-run-start={flat && flatRunStart ? true : undefined}
    >
      {!flat && dividers}
      {flat && flatRunStart && (
        <div className="relative flex min-w-0 items-baseline gap-2" data-team-space-sender>
          <span className="absolute -start-10 top-0.5" data-matrix-avatar={message.sender}>
            {(() => {
              const face = companyAgent ? (
                <CompanyAIAvatar
                  className="size-9 shrink-0 text-sm leading-none"
                  name={flatName}
                  principal={companyAI?.agent.principal ?? message.sender}
                />
              ) : (
                <MatrixPersonAvatar
                  agent={senderAgent}
                  avatarMxc={senderMember?.avatarMxc}
                  className="size-9 shrink-0 text-sm leading-none"
                  id={message.sender}
                  name={flatName}
                  presence={false}
                />
              )

              // The name beside it is the keyboard's way in; the face is the pointer's.
              return companyBotProfile ? (
                <CompanyBotProfileButton
                  className="block rounded-full focus-visible:outline-2 focus-visible:outline-(--atum-accent) hover:opacity-90"
                  data-matrix-company-bot-face
                  tabIndex={-1}
                  target={companyBotProfile}
                >
                  {face}
                </CompanyBotProfileButton>
              ) : face
            })()}
          </span>
          {companyBotProfile ? (
            <CompanyBotProfileButton
              className="min-w-0 truncate rounded-sm text-[0.9375rem] font-bold text-(--atum-ink) hover:underline focus-visible:outline-2 focus-visible:outline-(--atum-accent)"
              data-matrix-company-bot-sender
              target={companyBotProfile}
            >
              {flatName}
            </CompanyBotProfileButton>
          ) : (
            <span className="truncate text-[0.9375rem] font-bold text-(--atum-ink)">{flatName}</span>
          )}
          {timestamp}
        </div>
      )}
      {group && runStart && (person || agent) && !flat && <MatrixSenderLine name={name ?? message.sender} />}
      <div
        className={
          flat
            ? 'relative flex w-full min-w-0'
            : `flex w-full min-w-0 gap-1 ${message.own ? 'flex-row-reverse items-start' : 'items-start gap-2'}`
        }
      >
        {/* Slack shows a run's later times in the gutter on hover. */}
        {flat && !flatRunStart && time && (
          <MatrixTimestamp
            className="absolute -start-11 top-0.5 w-10 text-end text-[0.6875rem] text-(--atum-ink-faint) opacity-0 group-hover/message:opacity-100"
            full={fullTime}
            timestamp={message.timestamp}
            value={time}
          />
        )}
        {!message.own && !flat && group && (
          <span
            className="flex w-7 shrink-0 justify-center self-end"
            data-matrix-avatar={showAvatar ? message.sender : undefined}
            data-matrix-face-gutter
          >
            {showAvatar && (() => {
              const face = companyAgent ? (
                <CompanyAIAvatar
                  className="size-7 shrink-0 text-[0.6875rem] leading-none"
                  name={name ?? message.sender}
                  principal={companyAI?.agent.principal ?? message.sender}
                />
              ) : botApp ? (
                // An app keeps its squircle face (STYLE.md §5), drawn from its catalog entry.
                <AppCatalogAvatar app={botApp} className="size-7 text-[0.6875rem] leading-none" locale={locale} tile />
              ) : (
                <MatrixPersonAvatar
                  agent={senderAgent}
                  avatarMxc={senderMember?.avatarMxc}
                  className="size-7 shrink-0 text-[0.6875rem] leading-none"
                  id={message.sender}
                  name={name ?? message.sender}
                  presence={false}
                />
              )

              return companyBotProfile ? (
                <CompanyBotProfileButton
                  className="block rounded-full focus-visible:outline-2 focus-visible:outline-(--atum-accent) hover:opacity-90"
                  data-matrix-company-bot-face
                  target={companyBotProfile}
                >
                  {face}
                </CompanyBotProfileButton>
              ) : face
            })()}
          </span>
        )}
        <div
          className={flat ? 'min-w-0 flex-1' : `min-w-0 ${message.own ? 'max-w-full' : 'max-w-[78%]'}`}
          data-matrix-bubble-column={flat ? undefined : true}
          data-slot={message.own ? 'aui_user-bubble-actions' : 'aui_assistant-message-content'}
        >
          {message.forwarded && (
            <p className="mb-1 flex items-center gap-1 text-xs text-(--atum-ink-muted)" data-matrix-forwarded>
              <Forward aria-hidden className="size-3.5" />
              {chat.forwarded}
            </p>
          )}
          {message.askedFromWork && (
            <p className="mb-1 flex items-center gap-1 text-xs text-(--atum-ink-muted)" data-matrix-asked-from-work>
              {chat.askedFromWork}
            </p>
          )}
          {message.redacted ? (
            <>
              <MatrixDeletedMessage />
              {bubbleMeta && <div className="flex justify-end" data-matrix-meta-after>{bubbleMeta}</div>}
            </>
          ) : nativeApproval && action ? (
            <MatrixNativeApprovalCard approval={nativeApproval} eventId={message.id} roomId={action.room.id} />
          ) : botApi?.photo && botApp ? (
            <>
              <MatrixBotApiPhotoView
                appId={botApp.app_id}
                body={message.body}
                caption={botApi.photo.caption}
                eventId={message.id}
                fallbackText={botApi.fallbackText}
                formattedBody={
                  botApiRich ? (botApiRich.text.kind === 'html' ? botApiRich.text.html : undefined) : botApi.formattedBody
                }
                locale={locale}
                photo={botApi.photo}
                roomId={action!.room.id}
              />
              {botApiRich && botApiRichContext ? (
                <MatrixBotApiRich body={message.body} context={botApiRichContext} rich={botApiRich} withText={false} />
              ) : (
                <MatrixBotApiKeyboard keyboard={botApi.keyboard} />
              )}
              {bubbleMeta && <div className="flex justify-end" data-matrix-meta-after>{bubbleMeta}</div>}
            </>
          ) : message.rich && settled && action ? (
            <>
              <MatrixRichRow
                key={`${action.room.id}:${message.id}`}
                message={message}
                room={action.room}
                save={message.attachment ? () => eventCommand('download') : undefined}
              />
              {bubbleMeta && <div className="flex justify-end" data-matrix-meta-after>{bubbleMeta}</div>}
            </>
          ) : (message.attachment || transcript) && !message.decryptionFailed ? (
            <MatrixFileCard
              action={
                settled && message.attachment ? <MatrixFileSave name={message.body} onSave={() => eventCommand('download')} /> : undefined
              }
              footer={
                transcript ? <MatrixVoiceTranscriptInline key={transcript.eventId} transcript={transcript} /> : undefined
              }
              meta={bubbleMeta}
              name={message.body}
              size={message.attachmentSize}
            />
          ) : (
            <>
            <div
              className={
                (flat && !status
                  ? 'matrix-flat-message whitespace-pre-wrap break-words'
                  : message.own
                    ? `composer-human-message whitespace-pre-wrap break-words${previewLink ? ' ms-auto w-fit max-w-full' : ''}`
                    : status || (message.checkIn && ownAssistant)
                      ? 'py-1'
                      : `matrix-chat-bubble whitespace-pre-wrap break-words${previewLink ? ' w-fit max-w-full' : ''}`) +
                (bubbleMeta ? ' matrix-bubble-timed' : '')
              }
              data-matrix-meta-flow={bubbleMeta ? bubbleMetaFlow : undefined}
              style={bubbleMeta ? ({ '--matrix-meta-room': bubbleMetaRoom } as React.CSSProperties) : undefined}
            >
              {quote && (
                <MatrixReplyQuote
                  label={
                    reply?.own
                      ? t.dm.you
                      : reply?.sender === action?.assistantUserId
                        ? action?.assistantName
                        : reply
                          ? matrixPersonLine(reply.sender, people)
                          : t.dm.reply
                  }
                  reply={reply}
                  // The agent removes only its own working lines and a repeated interim remark: no tombstone.
                  silentWhenRedacted={Boolean(reply && reply.sender === action?.assistantUserId)}
                  thread={Boolean(message.thread)}
                />
              )}
              {message.decryptionFailed ? (
                <MatrixUndecryptableMessage
                  backupAvailable={action?.backupAvailable === true}
                  locale={locale}
                  onDevices={action?.reviewDevices ? () => action.reviewDevices?.(false) : undefined}
                  onRestore={action?.restoreMessages}
                  onReview={action?.reviewDevices ? () => action.reviewDevices?.(false) : undefined}
                  onVerify={action?.reviewDevices ? () => action.reviewDevices?.(true) : undefined}
                  reason={matrixMessageDecryptionReason(message)}
                  senderName={name && name !== message.sender && !name.startsWith('@') ? name : undefined}
                />
              ) : message.own && !flat ? (
                // This projection is one plain string. A nested Parts subscriber can still query
                // the retired echo ID during sync. Keep the paragraph used by the time spacer.
                <p className="whitespace-pre-line">{message.body}</p>
              ) : status ? (
                <p className="text-sm text-(--atum-ink-muted)" data-company-ai-status={companyStatus} data-matrix-notice>
                  {companyStatus ? (
                    <CompanyAIThreadStatusLine
                      accountKey={action?.accountKey ?? ''}
                      companyId={action?.room.companyChannel?.companyId ?? privateCosCompanyId ?? ''}
                      status={companyStatus}
                    />
                  ) : authenticatedBotNotice
                    ? appBotOutcomeText(
                        locale,
                        message.appBot?.code ?? null,
                        message.appBot?.action && 'app' in message.appBot.action
                          ? message.appBot.action.app
                          : undefined,
                        botApp
                      )
                    : message.cloudStatus?.code === 'failed'
                      ? // A failed turn is platform state: show Atum's neutral words, not the
                        // body's fallback. Other codes keep their body, which carries details
                        // (device names, attachment kind) the bare code does not.
                        matrixAgentStatusText('failed', locale)
                      : message.body}
                  {authenticatedBotNotice && message.appBot?.action?.kind === 'open_setup' && (
                    <Button
                      className="ms-2"
                      onClick={() => action && void action.openAppBot(message.appBot!.appId)}
                      size="sm"
                      type="button"
                      variant="text"
                    >
                      {appChatCopy(locale).startBot}
                    </Button>
                  )}
                  {authenticatedBotNotice && message.appBot?.action?.kind === 'connect_account' && (
                    <Button
                      className="ms-2"
                      onClick={() => connectLimitedAppBot(message.appBot!.appId, action?.fail)}
                      size="sm"
                      type="button"
                      variant="text"
                    >
                      {appChatCopy(locale).connectAccount(
                        'app' in message.appBot.action ? message.appBot.action.app : ''
                      )}
                    </Button>
                  )}
                  {authenticatedBotNotice && message.appBot?.action?.kind === 'open_bot_dm' && (
                    <Button
                      className="ms-2"
                      onClick={() => action && void action.openAppBot(message.appBot!.appId)}
                      size="sm"
                      type="button"
                      variant="text"
                    >
                      {appChatCopy(locale).openBot(message.appBot.action.app)}
                    </Button>
                  )}
                  {authenticatedBotNotice && message.appBot?.action?.kind === 'open_app_route' && (
                    <Button
                      className="ms-2"
                      onClick={() =>
                        void window.atumMatrix
                          .command({ kind: 'selectApp', appId: message.appBot!.appId })
                          .catch(action?.fail)
                      }
                      size="sm"
                      type="button"
                      variant="text"
                    >
                      {appChatCopy(locale).openBot(message.appBot.action.app)}
                    </Button>
                  )}
                </p>
              ) : message.checkIn && ownAssistant ? (
                // A check-in the assistant posted on its own: its line, one offer, two answers.
                <MatrixCheckInCard
                  nudge={message.checkIn}
                  onAct={ready ? text => action?.composer?.resend(text) : undefined}
                  postedAt={Number.isFinite(message.timestamp) ? message.timestamp : undefined}
                />
              ) : botApiRich && botApiRichContext ? (
                <MatrixBotApiRich body={message.body} context={botApiRichContext} rich={botApiRich} />
              ) : botApi ? (
                <>
                  <MatrixBotApiText body={message.body} formattedBody={botApi.formattedBody} />
                  <MatrixBotApiKeyboard keyboard={botApi.keyboard} />
                </>
              ) : privateCosGreeting ? (
                <MarkdownContent host={MATRIX_MARKDOWN_HOST} isRunning={false} text={privateCosGreeting} />
              ) : flat && message.mentions && action ? (
                <TeamSpaceMentionContent message={message} people={people} roomId={action.room.id} />
              ) : incomingRich ? (
                // Formatted in Element, a bridge or a phone: its Matrix HTML through the typed
                // reader, or its body as Markdown, as before, when that HTML cannot show.
                <MatrixPersonRichText
                  fallback={<MarkdownContent host={MATRIX_MARKDOWN_HOST} isRunning={false} text={message.body} />}
                  formattedBody={incomingRich}
                  sourceBody={message.body}
                />
              ) : (
                // People, apps and older history write markdown too; the host opens web links
                // in the browser and renders nothing unsafe.
                <MarkdownContent host={MATRIX_MARKDOWN_HOST} isRunning={false} text={message.body} />
              )}
              {companyAgent && companyAnswer && (
                <CompanyAIAnswer
                  answer={companyAnswer}
                  channelName={
                    action?.room.companyChannel?.channelId === companyAnswer.channelId ? action?.room.name : undefined
                  }
                  citationContext={{
                    senderName: citation =>
                      citation.kind === 'channel' ? action?.citationSenderName?.(citation.eventId) : undefined
                  }}
                />
              )}
              {bubbleMeta}
            </div>
            {previewLink && action && (
              <MatrixLinkPreviewCard
                botRich={botApiRich}
                message={message}
                own={message.own && !flat}
                roomEncrypted={action.room.encrypted}
                roomId={action.room.id}
              />
            )}
            </>
          )}
        </div>
        {/* The "…" beside the bubble (left of yours, right of theirs), level with its middle; at the
            first line of an answer or a Team Space row. Always there, never a floating bar. */}
        {answer && action ? (
          <MatrixMessageMore align="start">
            <MatrixAnswerMenu
              fail={action.fail}
              key={`${action.ownerUserId}:${action.ownerDeviceId}:${action.room.id}:${message.id}`}
              link={stableMessageLink}
              menuLabel={menuLabel}
              messageId={message.id}
              onForward={onForward}
              onPin={onPin}
              onReadAloudFailure={setReadAloudFailure}
              onReply={onReply}
              onRetry={ownAssistant && question?.body ? () => action.composer?.resend(question.body) : undefined}
              onThread={onThread}
              pinned={pinned}
              pinning={pinning}
              reactAction={reactAction}
              readAloud={ownAssistant && Boolean(text)}
              retryDisabled={!ready}
              roomId={action.room.id}
              saved={savedAction}
              spoken={message.body}
              text={text}
            />
          </MatrixMessageMore>
        ) : (
          !agent && (
            <MatrixMessageMore align={flat ? 'start' : 'center'}>
              {message.own ? ownMenu : reportMenu}
            </MatrixMessageMore>
          )
        )}
      </div>
      {personEdited && !message.redacted && (flat || !bubbleMeta) && (
        <Tip label={editTime}>
          <span className={`text-xs text-(--atum-ink-faint) ${underText}`} data-matrix-edited tabIndex={editTime ? 0 : undefined}>
            {flat ? chat.edited : mobileChatCopy[locale].edited}
          </span>
        </Tip>
      )}
      {message.answeredByFallback && message.relayTurn?.kind !== 'fallback' && !message.redacted && (
        <SubscriptionFallbackLine
          allowConsent={
            message.sender === action?.assistantUserId &&
            isOwnerPrivateAssistantRoom(action?.room, action?.ownerUserId, action?.assistantUserId)
          }
          className={underText}
          fallback={message.answeredByFallback}
        />
      )}
      {message.relayTurn && message.relayTurn.kind !== 'none' && !message.redacted && (
        <WorkRelayMessageLine chrome={message.relayTurn} className={underText} plan={workRelayNoticePlan(message.answeredByFallback?.plan)} />
      )}
      {action?.firstRunGreetingReplyId === message.id && !message.own && (
        <FirstRunConnections className="mt-(--ak-s2) max-w-[32.5rem]" presentation="ask" {...action.firstRunConnections} />
      )}
      {savedScope && saved && (
        <Tip label={savedCopy.marker}>
          <span className={underText} data-matrix-saved-message>
            <BookmarkFilled aria-hidden className="size-3.5 text-(--atum-accent)" />
            <span className="sr-only">{savedCopy.marker}</span>
          </span>
        </Tip>
      )}
      {pinned && !message.redacted && (
        <span className={underText}>
          <PinnedMessageMarker />
        </span>
      )}
      {/* An approval's answers are its card's buttons (Approve asks for Touch ID), never bare chips. */}
      {message.reactions && message.reactions.length > 0 && !message.redacted && !flat && !nativeApproval && (
        <div className={underText}>
          <MatrixReactionChips disabled={!actionable} nameOf={nameOf} onToggle={react} reactions={message.reactions} />
        </div>
      )}
      {/* Slack's order under a message: the reactions row, then the thread line on its own row. */}
      {flat && !message.redacted && (message.reactions?.length ?? 0) > 0 && (
        <div className="flex w-fit max-w-full items-center gap-(--ak-s1)" data-team-space-message-meta>
          <MatrixReactionChips disabled={!actionable} nameOf={nameOf} onToggle={react} reactions={message.reactions!} />
        </div>
      )}
      {flat && !message.redacted && threadSummary && !message.thread && action?.openThread && (
        <TeamSpaceThreadSummary
          faces={threadSummaryFaces}
          lastReplyAt={threadSummary.lastActivityAt}
          messageId={message.id}
          onOpen={() => action.openThread?.(message.id)}
          replyCount={threadSummary.replyCount}
          unread={threadSummary.unread}
        />
      )}
      {!flat && !message.redacted && threadSummary && !message.thread && action?.openThread && (
        <div className={`w-fit max-w-full ${underText}`}>
          <TeamSpaceThreadSummary
            faces={threadSummaryFaces}
            lastReplyAt={threadSummary.lastActivityAt}
            messageId={message.id}
            onOpen={() => action.openThread?.(message.id)}
            replyCount={threadSummary.replyCount}
            unread={threadSummary.unread}
          />
        </div>
      )}
      {reported && (
        <span className={`text-xs text-(--atum-ink-muted) ${underText}`} role="status">
          {chat.reportSent}
        </span>
      )}
      {message.own && appBotOutcome?.outcome.state === 'notice' && (
        <NoticeBand
          className="max-w-[42rem]"
          data-app-bot-outcome={appBotOutcome.outcome.code ?? 'notice'}
          role="status"
          tone="notice"
        >
          <span>
            {appChatCopy(locale).privateOutcome} ·{' '}
            {appBotOutcomeText(
              locale,
              appBotOutcome.outcome.code,
              appBotOutcome.outcome.action && 'app' in appBotOutcome.outcome.action
                ? appBotOutcome.outcome.action.app
                : undefined,
              action?.appBots?.find(app => app.app_id === appBotOutcome.appId)
            )}
          </span>
          {appBotOutcome.outcome.action?.kind === 'open_setup' && (
            <Button
              className="ms-2"
              onClick={() => action && void action.openAppBot(appBotOutcome.appId)}
              size="sm"
              type="button"
              variant="text"
            >
              {appChatCopy(locale).startBot}
            </Button>
          )}
          {appBotOutcome.outcome.action?.kind === 'connect_account' && (
            <Button
              className="ms-2"
              onClick={() => connectLimitedAppBot(appBotOutcome.appId, action?.fail ? () => action.fail() : undefined)}
              size="sm"
              type="button"
              variant="text"
            >
              {appChatCopy(locale).connectAccount(
                'app' in appBotOutcome.outcome.action ? appBotOutcome.outcome.action.app : ''
              )}
            </Button>
          )}
          {appBotOutcome.outcome.action?.kind === 'open_bot_dm' && (
            <Button
              className="ms-2"
              onClick={() => action && void action.openAppBot(appBotOutcome.appId)}
              size="sm"
              type="button"
              variant="text"
            >
              {appChatCopy(locale).openBot(appBotOutcome.outcome.action.app)}
            </Button>
          )}
          {appBotOutcome.outcome.action?.kind === 'open_app_route' && (
            <Button
              className="ms-2"
              onClick={() =>
                void window.atumMatrix.command({ kind: 'selectApp', appId: appBotOutcome.appId }).catch(action?.fail)
              }
              size="sm"
              type="button"
              variant="text"
            >
              {appChatCopy(locale).openBot(appBotOutcome.outcome.action.app)}
            </Button>
          )}
        </NoticeBand>
      )}
      {/* Sending: a small clock under your message, as in any messaging app (the words are
          for screen readers). */}
      {message.pending && !local && !bubbleMeta && (
        <span
          aria-label={copy.pending}
          className="inline-flex text-(--atum-ink-faint)"
          data-matrix-sending
          role="status"
        >
          <Clock aria-hidden className="size-3" />
        </span>
      )}
      {(message.failed || message.pending) && !local && (
        <GuardedFailedSend failed={message.failed} key={message.id} offline={action?.offline} onRetry={retryFailed} roomId={action?.room.id ?? ''} />
      )}
      {local && <LocalTurnStatus local={local} />}
      {message.own && !local && !message.redacted && (settled || seenSlot) && (
        <MatrixSendState
          agents={action?.agents}
          assistantChat={Boolean(action?.room.assistant)}
          members={action?.members}
          message={message}
          people={people}
          reserve={seenSlot}
        />
      )}
      {result && (
        <p
          className={invocationNoticeVisible(result.state) ? 'text-xs text-(--atum-ink-muted)' : 'sr-only'}
          data-matrix-invocation-notice={result.state}
          role="status"
        >
          {invocationCopy(result, locale)}
        </p>
      )}
      {toCardFailed && (
        <p className="text-xs text-(--atum-ink-muted)" data-company-board-capture-failed role="status">
          {matrixCompanyBoardCopy(locale).taskCaptureFailed}
        </p>
      )}
      {toCardAdded && !toCardFailed && (
        <p className="text-xs text-(--atum-ink-muted)" data-company-board-capture-added role="status">
          {matrixCompanyBoardCopy(locale).taskAdded}
          {captureCard && (
            <>
              {' · '}
              <Button
                className="underline decoration-current"
                onClick={() => captureCard.open(toCardAdded)}
                size="inline"
                variant="link"
              >
                {matrixCompanyBoardCopy(locale).openTask}
              </Button>
            </>
          )}
        </p>
      )}
      <ResultRecoveryOutcome recovery={recovery} />
      {answer && readAloudFailure && (
        <NoticeBand role="status" tone="failure">
          {readAloudFailure}
        </NoticeBand>
      )}
      {flat && threadReplies !== undefined && threadReplies > 0 && <TeamSpaceRepliesDivider count={threadReplies} />}
    </MessagePrimitive.Root>
    </MatrixMessageContextMenu>
    </>
  )
  },
  (previous, next) => previous.position === next.position && matrixEventMetadataEqual(previous.row, next.row)
)

/** An answer's "…", the same as any message's: no row under the bubble, as in a normal chat.
 * Read-aloud state lives here because closing its menu must not stop the audio; a failure is said
 * under the answer by the message (`onReadAloudFailure`). */
function MatrixAnswerMenu({
  fail,
  link,
  menuLabel,
  messageId,
  onForward,
  onPin,
  onReadAloudFailure,
  onReply,
  onRetry,
  onThread,
  pinned,
  pinning,
  reactAction,
  readAloud,
  retryDisabled,
  roomId,
  saved,
  spoken,
  text
}: {
  fail(): void
  link?: string
  menuLabel: string
  messageId: string
  onForward?: () => void
  onPin?: () => void
  onReadAloudFailure(label: string | undefined): void
  onReply?: () => void
  onRetry?: () => void
  onThread?: () => void
  pinned: boolean
  pinning: boolean
  /** The quick reactions inside the answer's "…" menu; absent while the answer cannot take one. */
  reactAction?: MatrixMessageReactAction
  /** Your own assistant's answers can be read aloud; another agent's cannot. */
  readAloud: boolean
  retryDisabled: boolean
  roomId: string
  saved?: MatrixMessageSavedAction
  spoken: string
  text: string
}) {
  const reading = useMatrixReadAloud({ fail, messageId, roomId, text: spoken })
  const canRead = readAloud && reading.available
  const failure = canRead && reading.failed ? reading.failedLabel : undefined

  useEffect(() => {
    onReadAloudFailure(failure)

    return () => onReadAloudFailure(undefined)
  }, [failure, onReadAloudFailure])

  return (
    <MatrixMessageMenu
      kind="answer"
      label={menuLabel}
      link={link}
      onForward={onForward}
      onPin={onPin}
      onReply={onReply}
      onRetry={onRetry}
      onThread={onThread}
      pinned={pinned}
      pinning={pinning}
      react={reactAction}
      readAloud={
        canRead
          ? {
              Icon: reading.Icon,
              busy: reading.busy,
              label: reading.label,
              onSelect: reading.read,
              preparing: reading.preparing
            }
          : undefined
      }
      retryDisabled={retryDisabled}
      saved={saved}
      text={text}
    />
  )
}

/** What a reply answers: the sender and a few lines of the message (a click shows it in the
 * transcript when it is loaded), or that it was deleted. A message from another app's thread
 * says so. */
function MatrixReplyQuote({
  label,
  reply,
  silentWhenRedacted = false,
  thread
}: {
  label?: string
  reply?: MatrixMessage
  silentWhenRedacted?: boolean
  thread: boolean
}) {
  const chat = useChatCopy()

  const body = (
    <>
      <span className="flex min-w-0 items-center gap-1.5 font-medium">
        {thread && (
          <span className="shrink-0 text-(--atum-ink-muted)" data-matrix-thread>
            {chat.inThread} ·
          </span>
        )}
        <span className="truncate">{label}</span>
      </span>
      {reply && (
        <span className="line-clamp-3 whitespace-pre-wrap wrap-break-word">
          {reply.redacted
            ? silentWhenRedacted
              ? ''
              : chat.messageDeleted
            : reply.decryptionFailed
              ? chat.undecryptable
              : reply.body}
        </span>
      )}
    </>
  )

  const className =
    'mb-2 block max-w-full border-l-2 border-(--atum-line) px-3 py-1 text-left text-sm text-(--atum-ink-soft)'

  return reply ? (
    <button
      aria-label={`${chat.quoteJump}: ${label ?? ''}`}
      className={`${className} rounded-e-(--atum-r-control) hover:bg-(--atum-hover)`}
      data-matrix-reply-quote
      onClick={() => jumpToMessage(reply.id, window.document, true)}
      type="button"
    >
      {body}
    </button>
  ) : (
    <blockquote className={className} data-matrix-reply-quote>
      {body}
    </blockquote>
  )
}

/** A pending SDK event has its own identity and retry control, independent of the draft in the box. */
function GuardedFailedSend({ failed, offline, onRetry, roomId }: {
  failed: boolean
  offline?: boolean
  onRetry(): Promise<void>
  roomId: string
}) {
  const guard = useChatMemorySendGuard(roomId)

  const retry = async (intent?: ChatMemorySendIntent) => {
    if (failed && ((!intent && !guard.requiresCheck()) || await guard.check(intent) === 'release')) {
      await onRetry()
    }
  }

  return (
    <>
      <MatrixFailedSend failed={failed} offline={offline} onRetry={retry} />
      {failed && <ChatMemorySendGuardBanner guard={guard} inComposer={false} onResubmit={intent => void retry(intent).catch(() => {})} />}
    </>
  )
}

/** A local turn that failed, in plain words, and the one thing to do about it (only failures
 * speak here: while the agent works the chat shows it typing). */
function LocalTurnStatus({ local }: { local: NonNullable<MatrixTranscriptEntry['local']> }) {
  const { locale, t } = useI18n()
  const actions = useContext(ConversationActions)
  const [pending, setPending] = useState(false)
  const status = matrixTurnStatus(local.view, local.role, t.matrixShell)
  const guard = useChatMemorySendGuard(local.view.roomId)

  if (!status) {
    return null
  }

  const act = (intent?: ChatMemorySendIntent) => {
    setPending(true)

    const retry = () => window.atumMatrix.retryTurn(local.view.turnId)

    const request =
      status.action !== 'top_up'
        ? !intent && !guard.requiresCheck() ? retry() : guard.check(intent).then(outcome => outcome === 'release' ? retry() : undefined)
        : actions?.topUp
          ? actions.topUp()
          : window.atumMatrix.openTopUp()

    void request.catch(() => {}).finally(() => setPending(false))
  }

  return (
    <div
      className="flex items-center gap-2 text-xs text-(--atum-ink)"
      data-matrix-turn-state={local.view.state}
      role="status"
    >
      <span>{status.text}</span>
      <ChatMemorySendGuardBanner guard={guard} inComposer={false} onResubmit={act} />
      {status.action === 'answer_here' && <MatrixTurnHandoffActions turnId={local.view.turnId} />}
      {status.action && status.action !== 'answer_here' && (
        <Button disabled={pending} onClick={() => act()} size="sm" variant="text">
          {status.action === 'top_up' ? matrixWalletCopy(locale).topUpMore : t.matrixShell.turnRetry}
        </Button>
      )}
    </div>
  )
}

function MatrixComposerRuntimeRef({
  initialText,
  target
}: {
  initialText?: string
  target: MutableRefObject<ComposerRuntime | null>
}) {
  const runtime = useAssistantRuntime()

  useEffect(() => {
    target.current = runtime.thread.composer

    if (initialText && !runtime.thread.composer.getState().text) {
      runtime.thread.composer.setText(initialText)
    }

    return () => {
      target.current = null
    }
  }, [initialText, runtime, target])

  return null
}

/** What the transcript may ask of the message box (launch night): ask again with the same
 * words, fill it without sending, answer one message (Reply) or change one of yours (Edit).
 * One send path for all. */
interface MatrixComposerActions {
  ready: boolean
  /** Replies go out on this chat's send path: a chat with people, or your assistant's chat on
   * this Mac (its reply reaches the assistant with the quoted message as context). */
  replies: boolean
  resend(body: string, botApiReply?: { appId: string; sourceEventId: string }): void
  edit(body: string): void
  reply(message: MatrixMessage): void
  editMessage(message: MatrixMessage): void
  /** What the person has typed (not an edit's words), for a chat that gives way to another. */
  draft(): string
  /** The box takes files now (drag-and-drop over the chat pane offers itself only then). */
  canAttach: boolean
  /** Files dropped on the chat pane stage here; `directories` folders were dropped too (never staged). */
  attachDropped(files: readonly File[], directories: number): void
}

interface AppBotMessageOutcome {
  appId: string
  outcome: AppBotOutcome
}

/** The box is answering one message, or changing one of yours. `reask`: your newest message
 * in your assistant's chat, which it answers again once changed (append-only). */
type MatrixComposerMode =
  | { kind: 'reply'; message: MatrixMessage }
  | { kind: 'edit'; message: MatrixMessage; reask: boolean }

/** Tells the chat while you type (a standard typing notification): once as you start, again
 * while you keep going, and "stopped" when the box empties, after a pause or as you leave. */
function MatrixTypingSignal({ enabled, roomId }: { enabled: boolean; roomId: string }) {
  const text = useAuiState(state => state.composer.text)
  const typing = useRef<number | null>(null)

  const signal = useCallback(
    (value: boolean) => void window.atumMatrix.typing?.(roomId, value)?.catch(() => {}),
    [roomId]
  )

  useEffect(() => {
    const stop = () => {
      if (typing.current !== null) {
        typing.current = null
        signal(false)
      }
    }

    if (!enabled || !text.trim()) {
      stop()

      return
    }

    if (typing.current === null || Date.now() - typing.current > MATRIX_TYPING_RENEW_MS) {
      typing.current = Date.now()
      signal(true)
    }

    const pause = setTimeout(stop, MATRIX_TYPING_PAUSE_MS)

    return () => clearTimeout(pause)
  }, [enabled, signal, text])

  useEffect(
    () => () => {
      if (typing.current !== null) {
        signal(false)
      }
    },
    [signal]
  )

  return null
}

/** Typing is said again this often while you keep typing, and stops after this long a pause. */
const MATRIX_TYPING_RENEW_MS = 20_000
const MATRIX_TYPING_PAUSE_MS = 6_000

/** What the box is doing when it is not a new message: the bar above the input that names
 * the message being answered or changed, with × to stop (Esc does the same). */
function MatrixComposerContext({
  assistantChat,
  assistantName,
  mode,
  name,
  onCancel
}: {
  assistantChat: boolean
  assistantName: string
  mode: MatrixComposerMode
  name: string
  onCancel(): void
}) {
  const chat = useChatCopy()
  const replying = mode.kind === 'reply'

  const title = replying
    ? chat.replyingTo(name)
    : mode.reask
      ? chat.editingReask(assistantName)
      : assistantChat
        ? chat.editingDisplayOnly
        : chat.editing

  return (
    <div className="flex items-center gap-2 px-1 pt-1" data-matrix-composer-context={mode.kind}>
      <span aria-hidden className="grid size-7 shrink-0 place-items-center text-(--atum-ink-muted)">
        {replying ? <ArrowBackUp className="size-4" /> : <Pencil className="size-4" />}
      </span>
      <div className="min-w-0 flex-1 border-s-2 border-(--atum-line) ps-2">
        <p className="truncate text-(length:--atum-t-control) font-medium text-(--atum-ink)">{title}</p>
        {replying && (
          <p className="truncate text-(length:--atum-t-caption) text-(--atum-ink-muted)">{mode.message.body}</p>
        )}
      </div>
      <Tip label={replying ? chat.cancelReply : chat.cancelEdit}>
        <Button
          aria-label={replying ? chat.cancelReply : chat.cancelEdit}
          onClick={onCancel}
          size="icon-sm"
          type="button"
          variant="ghost"
        >
          <X aria-hidden />
        </Button>
      </Tip>
    </div>
  )
}

/** The send button follows the box: muted until there are words or a staged file. A file
 * alone is sent by this button directly (the box itself has nothing to send). */
function MatrixSendButton({
  disabled,
  editing = false,
  file,
  label,
  onSendFile
}: {
  disabled: boolean
  /** Saving an edit: a check, as in other Matrix apps. */
  editing?: boolean
  file: boolean
  label: string
  onSendFile(): void
}) {
  const hasText = useAuiState(state => state.composer.text.trim().length > 0)
  const Icon = editing ? Check : ArrowUp

  // T3's send (ComposerPrimaryActions): a 32px round ink button, a 12% tint until there is something to send.
  return !hasText && file ? (
    <button
      aria-label={label}
      className="atum-composer-send"
      disabled={disabled}
      onClick={onSendFile}
      type="button"
    >
      <Icon aria-hidden className="size-4" />
    </button>
  ) : (
    <ComposerPrimitive.Send asChild>
      <button
        aria-label={label}
        className="atum-composer-send"
        disabled={disabled || !hasText}
        type="submit"
      >
        <Icon aria-hidden className="size-4" />
      </button>
    </ComposerPrimitive.Send>
  )
}

/** One file waiting in the box until Send. A photo or video from the Photos picker, a drop or a paste
 * (outside Team Space) is prepared first (`media` until `prepared`): an inline photo (any picture the
 * window can decode, re-encoded without its metadata) or video (the formats other Matrix apps play).
 * Anything else goes as a file. Each preparation has its own abort. */
const NO_STAGED: readonly StagedAttachment[] = []

interface StagedAttachment {
  id: string
  file: File
  /** Its Matrix transaction from staging until it went: every attempt sends the same message. */
  transactionId: string
  media?: 'image' | 'video'
  prepared?: PreparedMediaAttachment
  controller?: AbortController
}

/** Why some chosen, dropped or pasted files stayed out of the box. */
interface AttachNotice {
  tooLarge?: boolean
  overflow?: boolean
  folders?: boolean
  /** A Bot API app's chat: past `BOT_API_MAX_PHOTOS`, or not a JPEG, PNG or WebP photo. */
  photoLimit?: boolean
  photoType?: boolean
}

const MatrixComposer = memo(function MatrixComposer({
  assistantName,
  bind,
  blocked,
  cloudOnly,
  contextMessages,
  draftTarget,
  fail,
  onBotOutcome,
  onAppAction,
  onModelSettings,
  onSent,
  onStopDismissed,
  onSubscriptions,
  notice,
  room,
  snapshot,
  threadRootId
}: {
  /** A composer notice (STYLE.md §10): one welcome or balance line inside the box's glass, above
   * the text, so nothing stands between the box and its edge. */
  notice?: ReactNode
  /** The assistant this chat belongs to, by its name (an edit's bar says it answers again). */
  assistantName: string
  bind?: (actions: MatrixComposerActions | null) => void
  blocked: boolean
  cloudOnly: boolean
  contextMessages?: readonly MatrixMessage[]
  draftTarget?: MatrixDraftTarget
  fail: (cause?: unknown, source?: MatrixWindowFailureSource) => void
  onBotOutcome?: (eventId: string, appId: string, outcome: AppBotOutcome) => void
  onAppAction?: (appId: string, routeId: string, startParam?: string) => void
  onModelSettings?: () => void
  /** Opens Settings › Advanced › Subscriptions for the account-wide connections. */
  onSubscriptions?: () => void
  /** A send went through: an earlier failure notice has said its piece. */
  onSent?: () => void
  /** Cloud question events released by Stop, so the chat suppresses stale no-reply banners for them. */
  onStopDismissed?: (eventIds: readonly string[]) => void
  room: MatrixRoom
  snapshot: MatrixSnapshot
  threadRootId?: string
}) {
  const copy = useMatrixCopy()
  const chat = useChatCopy()
  const { locale, t } = useI18n()
  const deviceHealth = matrixDeviceHealthCopy(locale)
  // The @ picker names people as lists do (with @handles); the reply/edit line above the box is
  // part of the chat and names them as the chat does.
  const people = useMatrixPeople(snapshot.members, snapshot.identity?.userId)
  const chatPeople = useMatrixChatPeople(snapshot.members, snapshot.identity?.userId)
  const companyChannel = room.roomType === MATRIX_COMPANY_CHANNEL_TYPE
  const notesSelfRoom = matrixNotesSelfRoom(snapshot.notesSelf, room.id)
  const notesSelfKnownRoom = matrixNotesSelfKnownRoom(snapshot.notesSelf, room.id)
  const notesCopy = matrixTeamSpaceCopy(locale)

  // The box reads the company's Chief of Staff itself: `@Chief of Staff` is offered from the platform's
  // computed state, never from a view some other screen happened to load.
  const { reload: reloadCompanyAI, view: companyAI } = useCompanyAIStatus(
    teamSpaceAccountKey(snapshot.identity),
    room.companyChannel?.companyId
  )

  const companyAIReady = companyAI ? companyAIAvailability(companyAI) === 'ready' : false

  // A company DM or group DM: its audience is its participants, and the platform's directory is what says it exists.
  const companyConversation = isCompanyConversationRoom(room)
  // A company channel or conversation: Slack's formatting and mention affordances sit over the box.
  const teamSpaceBox = companyChannel || companyConversation
  // Scheduled posts: only while the Shell advertises them (Atum-Company-Wire 1.13 `scheduledPosts`).
  const scheduleAccountKey = teamSpaceAccountKey(snapshot.identity)
  const scheduledPosts = useScheduledPostsBridge(window.atumMatrix?.companies, Boolean(teamSpaceBox), scheduleAccountKey)
  const scheduleAttemptsRef = useRef<ReturnType<typeof scheduleAttempts> | undefined>(undefined)
  const scheduleAttemptsFor = useRef<unknown>(undefined)

  // Unresolved attempts are kept per account on this device, not per composer: see `scheduleAttempts`.
  if (scheduledPosts && scheduleAttemptsFor.current !== scheduledPosts.schedule) {
    scheduleAttemptsFor.current = scheduledPosts.schedule
    scheduleAttemptsRef.current = scheduleAttempts(scheduledPosts.schedule, undefined, scheduleAccountKey)
  }

  const scheduleCompanyId = room.companyChannel?.companyId ?? room.companyConversation?.companyId
  // The company's private Chief of Staff chat: an ordinary company-room send that names the Chief of Staff
  // (the SDK adds its mention), never the person's own assistant's path.
  const privateCos = isCompanyPrivateCosClaim(room)
  const companyFiles = teamSpaceBox && snapshot.companyDriveFilesEnabled === true

  // The box names who you are writing to (Atum Kit mockup: "Message Atum"), a channel by the name
  // its header shows ("#chung", never the room's raw "#general"); a thread keeps the plain prompt.
  const channelTitle = useChannelTitle(teamSpaceAccountKey(snapshot.identity), room, (room.name ?? '').trim().replace(/^#/, ''))

  const conversationTitle = useConversationTitle(
    teamSpaceAccountKey(snapshot.identity),
    room,
    room.name?.trim() || copy.placeholder
  )

  // The company bot's private chat names the bot as its owner named it (C-03 "Message {bot}").
  const privateCosBotName = useCompanyBotName(teamSpaceAccountKey(snapshot.identity), room.companyPrivateCos?.companyId)

  const composerTarget = notesSelfRoom
    ? notesCopy.you
    : privateCos
    ? privateCosBotName
    : room.assistant
    ? assistantName
    : companyChannel
      ? `#${channelTitle.replace(/^#/, '')}`
      : companyConversation
        ? conversationTitle
        : room.name?.trim()

  const composerPrompt = threadRootId
    ? matrixThreadCopy(locale).reply
    : privateCos
      ? matrixCompanyBotCopy(locale).composerPlaceholder(privateCosBotName)
    : composerTarget
      ? copy.messageTo(composerTarget)
      : copy.placeholder

  // Team Space files use the protected Company Drive path only. The platform directory must identify the exact
  // channel/conversation audience, and a missing capability closes the picker instead of falling back to Matrix media.
  const composerChannel = useCompanyChannelFacts(teamSpaceAccountKey(snapshot.identity), room)
  // The private Chief of Staff chat has no Company Drive audience of its own yet: no file goes there by Matrix media.
  const attachClosed = privateCos || (teamSpaceBox && (!companyFiles || !composerChannel.attachments))
  // The platform has archived this channel: nothing is posted to it, whatever Matrix says about this person's
  // power in the room. Matrix power levels are the second line of defence, not the first.
  const channelArchived = composerChannel.archived
  // A company channel's state is unknown until the platform's directory is read: "not archived yet" is not
  // "not archived", so the box stays closed (quietly) rather than letting an archived channel take a post.
  const channelUnknown = (companyChannel || companyConversation) && composerChannel.state === 'unknown'
  // The cloud controller consumes one bounded m.file per turn (20 MB, the same limit the
  // composer enforces), so a cloud assistant's chat offers the attach entry like any other.
  const cloudAssistant = Boolean(cloudRoomAgent(snapshot, room))
  // This room's agent answers in the cloud: its model is the server's choice, read from the
  // platform's model-choice offer (`cloudModel`). No offer leaves the everyday model, as before.
  const roomAgent = snapshot.agents?.find(agent => agent.principal === room.agentPrincipal)
  const cloudAnswering = roomAgent?.answering === 'cloud'
  // The selected room's own assistant, not the default one: an agent's model catalog is its own.
  const pickerAgent = roomAgent && !roomAgent.isDefault ? roomAgent : undefined
  const pickerAtumModel = pickerAgent ? pickerAgent.atumModel : Boolean(snapshot.atumModel)

  const pickerConnectedModel = pickerAgent
    ? (pickerAgent.connectedModel ?? pickerAgent.localModel)
    : (snapshot.connectedModel ?? snapshot.localModel)

  // One definition decides whether this Mac answers: a standby role is inert under cloud-only,
  // while a Mac that still holds the answering term remains a local straggler until moved.
  const pickerLocal = roomAgent ? matrixAgentNeedsLocalSetup(roomAgent, cloudOnly) : true
  const pickerHere = pickerLocal ? 'this_mac' : 'cloud'
  const pickerManaged = pickerAtumModel || cloudAnswering
  const pickerHasModel = pickerManaged || Boolean(pickerConnectedModel)
  // The default assistant keeps its Connections entry even when this build knows no model name.
  const pickerConnectionsOnly = Boolean(roomAgent?.isDefault && onModelSettings)

  // Back to Atum's AI from the picker: the default assistant's one switch (Settings ›
  // Assistant has the same); another agent's own model is changed on its Connections page.
  const roomAgentIsDefault = !snapshot.agents?.some(
    agent => agent.principal === room.agentPrincipal && !agent.isDefault
  )

  const switchToAtum = window.atumMatrix.useAtumModel

  const backToAtum =
    !snapshot.atumModel && snapshot.ownModel && roomAgentIsDefault && switchToAtum
      ? () =>
          void switchToAtum()
            .then(result => {
              if (result.state !== 'ready') {
                fail()
              }
            })
            .catch(fail)
      : undefined

  const [sending, setSending] = useState(false)
  const [acceptedTurn, setAcceptedTurn] = useState<MatrixComposerSend | null>(null)
  // Chosen, dropped or pasted files wait in the box as chips until Send; each goes first, as its own message.
  // `stagedRef` is the list as of now (several adds can land before a render); the state mirrors it.
  const [staged, setStagedState] = useState<readonly StagedAttachment[]>([])
  const stagedRef = useRef(staged)
  const stagedIds = useRef(0)

  const updateStaged = useCallback((next: (current: readonly StagedAttachment[]) => readonly StagedAttachment[]) => {
    stagedRef.current = next(stagedRef.current)
    setStagedState(stagedRef.current)
  }, [])

  const [attachNotice, setAttachNotice] = useState<AttachNotice | null>(null)
  const fileTooLarge = Boolean(attachNotice?.tooLarge)
  // A photo or video is prepared before it can go (metadata stripped, resized, a thumbnail made): Send waits
  // while that runs, and one that can't be read is said, never sent raw.
  const [mediaUnreadable, setMediaUnreadable] = useState(false)
  // The one preparation in flight: the others wait their turn, so a quick run of large pictures never decodes two
  // at once. Removing a file, switching rooms or closing the box aborts its preparation.
  const preparingId = useRef<string | null>(null)
  const preparingMedia = staged.some(item => item.media && !item.prepared)
  const hasStaged = staged.length > 0
  // Drive files the next turn reads count against the same ten-input bound as staged files.
  const driveInputs = useRef(0)
  // Answering one message or changing one of yours (launch night): a bar above the input.
  const [mode, setMode] = useState<MatrixComposerMode | null>(null)

  // The window keeps every box's draft in memory while the box is closed (another screen in front, a Work settings
  // page opened from Settings), so coming back finds it as it was left. Only a `draftTarget` box also syncs it to
  // account data; other chats' drafts never leave this window.
  const localTarget = useMemo<MatrixDraftTarget>(
    () => draftTarget ?? { roomId: room.id, ...(threadRootId ? { threadRootId } : {}) },
    [draftTarget, room.id, threadRootId]
  )

  // Account data seeds this mount once. Later remote writes never replace local composition,
  // caret or selection in an open box; reopening the room/root restores the newest sync value.
  const initialDraft = useRef(
    localMatrixDraft(snapshot.identity, localTarget) ?? (draftTarget ? matrixDraftText(snapshot.drafts, draftTarget) : '')
  ).current

  const [draftText, setDraftText] = useState(initialDraft)
  const draftWriter = useMatrixDraftWriter(snapshot.identity, draftTarget, initialDraft)
  const syncedDraft = draftTarget ? matrixDraftText(snapshot.drafts, draftTarget) : ''
  const [mentionCursor, setMentionCursor] = useState(initialDraft.length)
  // Mattermost's built-in slash commands in Team Space: what a command could not do is said here.
  const [slashNotice, setSlashNotice] = useState<string | null>(null)
  const messageInFlight = useRef(false)
  const [mentionIndex, setMentionIndex] = useState(0)
  const [selectedHumanMentions, setSelectedHumanMentions] = useState<ReadonlySet<string>>(() => new Set())
  // What was in the box before an edit took it over; it comes back when the edit ends.
  const draftBeforeEdit = useRef('')
  const input = useRef<HTMLTextAreaElement>(null)
  const composing = useRef(false)
  const [result, setResult] = useState<MatrixInvocationResult | null>(null)
  const [recipient, setRecipient] = useState('')
  const [botSetupReady, setBotSetupReady] = useState<{ appId: string; scope: string; ready: boolean } | null>(null)
  const [taskStatus, setTaskStatus] = useState<'checking' | 'idle' | 'ready' | 'unavailable'>('idle')
  const [taskNotice, setTaskNotice] = useState<'files_unavailable' | 'delivery_unknown' | null>(null)
  const composer = useRef<ComposerRuntime | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const photoInput = useRef<HTMLInputElement>(null)
  const roomMentionConfirmed = useRef(false)

  const roomMentionConfirmationRef = useRef<{
    body: string
    /** Which Mattermost confirmation: the whole channel, or `@here`'s online audience. */
    broadcast: 'channel' | 'here'
    /** The joined people (other than the sender) the question names: Mattermost's member count. */
    audience: number
    attachments: readonly StagedAttachment[]
    reply?: MatrixMessage
    resolve(sent: boolean): void
    task: boolean
  } | null>(null)

  const [roomMentionConfirmation, setRoomMentionConfirmation] = useState(roomMentionConfirmationRef.current)

  useEffect(() => {
    reconcileLocalMatrixDraft(snapshot.identity, draftTarget, syncedDraft)
    draftWriter?.reconcile(syncedDraft)
  }, [draftTarget, draftWriter, snapshot.identity, syncedDraft])


  // Authenticated metadata selects Bot API in any room. Before the first reply, the signed
  // catalog may select it only for this owner's exact direct bot room. Legacy rooms keep every
  // old setup, outcome and send path; a Bot API room uses the ordinary Matrix path.
  const botApiRoom = useMemo(
    () =>
      isBotApiRoom(snapshot.messages, snapshot.apps?.apps, room.encrypted, {
        room,
        ownUserId: snapshot.identity?.userId
      }),
    [room, snapshot.apps?.apps, snapshot.identity?.userId, snapshot.messages]
  )

  const { app: composerApp, actions: appActions, starterChips } = useAppBotComposerActions(snapshot, room, botApiRoom)

  // `atum.chat-chips/1` nudge chips: read only in this owner's plain, verified one-to-one bot DM.
  const chipsEligible = chatChipsRoomEligible({
    app: composerApp,
    room,
    thread: Boolean(threadRootId),
    accountReady: snapshot.state === 'ready'
  })

  const chipsBotUserId = composerApp?.bot?.user_id

  const latestBotMessageId = chipsEligible && chipsBotUserId
    ? snapshot.messages.findLast(message => !message.own && !message.redacted && message.sender === chipsBotUserId)?.id
    : undefined

  const appChips = useAppBotChatChips({
    bridge: window.atumMatrix.apps,
    accountKey: snapshot.identity ? `${snapshot.identity.userId}\u0000${snapshot.identity.deviceId}` : '',
    app: composerApp,
    roomId: room.id,
    eligible: chipsEligible,
    latestBotMessageId,
    signalRevision: chipsEligible && room.appBot?.botUserId === chipsBotUserId ? room.chatChipsRevision : undefined
  })
  const driveSelection = useStore($matrixDriveTaskSelection)
  const driveCopy = matrixDriveCopy[locale]

  // Routines and skills are the assistant's own: the "+" offers them only in its chats, and a
  // room without one (a company channel, a chat with people) keeps just the two attach entries.
  const composerAgentPrincipal = room.agentPrincipal ?? (room.assistant ? primaryAgent(snapshot)?.principal : undefined)

  const [richDialog, setRichDialog] = useState<'poll' | 'location'>()

  const richAvailable = !attachClosed && !teamSpaceBox && !recipient && !botApiRoom && !threadRootId &&
    !privateCos && !room.appBot && !room.assistant && !notesSelfRoom

  // The box takes files exactly where its `+` offers them: not to an app recipient, not where Team Space closes
  // attachments, not in a thread outside Company Files, and never into an edit. Drop and paste follow the same gate.
  // Staged files go only where the box takes files: choosing an app recipient (or Team Space closing attachments)
  // keeps them staged but out of sight and never sent, until the conversation takes files again.
  // A Bot API app's chat (REQ-MOON-PHOTOS-DESKTOP-01) takes photos, never files: its host forwards an `m.image` to
  // the app as a photo (JPEG, PNG or WebP, at most four a message). Only the selected bot's own one-to-one chat with
  // this owner, and only when its catalog entry declares the Bot API transport: a legacy app (even one with Bot API
  // history in the room), or another bot's message in a room that still carries a direct marker, stays text only.
  // Never into an edit: the edit saves words only.
  const photoBotApiChat = useMemo(() => {
    const app = recipient ? snapshot.apps?.apps.find(entry => entry.app_id === recipient) : undefined

    return app?.bot?.transport_mode === 'bot_api' && isDirectAppBotRoom(app, { room, ownUserId: snapshot.identity?.userId })
  }, [recipient, room, snapshot.apps?.apps, snapshot.identity?.userId])

  const attachOpen = !attachClosed && !(threadRootId && !companyFiles)
  const filesEligible = attachOpen && !recipient
  const photosOnly = attachOpen && photoBotApiChat
  const attachEligible = filesEligible || photosOnly
  // An edit saves words only, in every chat (BUG-EDIT-MODE-PHOTO-PICKER-NORMAL-CHATS): neither picker is offered
  // while one runs, so nothing chosen then can wait in the box and ride along with the next message.
  const editingMessage = mode?.kind === 'edit'
  const modeRef = useRef(mode)
  modeRef.current = mode

  const plusAvailability: ComposerPlusAvailability = {
    poll: richAvailable,
    location: richAvailable,
    photos: attachEligible && !editingMessage,
    files: filesEligible && !editingMessage,
    routines: Boolean(composerAgentPrincipal && window.atumMatrix.routines),
    skills: Boolean(composerAgentPrincipal && snapshot.apps)
  }

  const runComposerPlus = (kind: ComposerPlusKind) => {
    switch (kind) {
      case 'photos':
        photoInput.current?.click()

        return

      case 'files':
        fileInput.current?.click()

        return

      case 'poll':

      case 'location':
        setRichDialog(kind)

        return

      case 'routines':
        if (composerAgentPrincipal) {
          openAssistantCard({ kind: 'agent', principal: composerAgentPrincipal, focus: 'routines' })
        }

        return

      case 'skills':
        $matrixStoreShelfRequest.set('skills')
        void runMatrixCommand({ kind: 'discoverApps' }).catch(fail)
    }
  }

  // The next photo or video waiting to be prepared starts once none is in flight. A readable video whose codec this
  // window can't play goes as an ordinary file, never as an inline video nobody here could watch.
  const prepareNext = useRef(() => {})

  prepareNext.current = () => {
    if (preparingId.current) {
      return
    }

    const item = stagedRef.current.find(entry => entry.media && !entry.prepared && entry.controller && !entry.controller.signal.aborted)

    if (!item?.controller || !item.media) {
      return
    }

    const { id, file } = item
    const { signal } = item.controller
    preparingId.current = id

    const settle = () => {
      if (preparingId.current === id) {
        preparingId.current = null
        prepareNext.current()
      }
    }

    void (item.media === 'image' ? prepareImageAttachment(file, { signal }) : prepareVideoAttachment(file, { signal })).then(
      prepared => {
        if (!signal.aborted) {
          updateStaged(current => current.map(entry => entry.id !== id
            ? entry
            : prepared.fallbackFile || !prepared.media
              ? { id, file, transactionId: entry.transactionId }
              : { id, file, transactionId: entry.transactionId, media: entry.media, prepared }))
        }

        settle()
      },
      (error: unknown) => {
        // Whatever failed or was aborted (removed, another room, the box closed) leaves the box; only a failure is said.
        updateStaged(current => current.filter(entry => entry.id !== id))

        if (!signal.aborted && !(error instanceof Error && error.name === 'AbortError')) {
          if (error instanceof Error && error.message === 'matrix_file_invalid') {
            setAttachNotice(current => ({ ...current, tooLarge: true }))
          } else {
            setMediaUnreadable(true)
          }
        }

        settle()
      }
    )
  }

  // Every way into the box ends here: the `+` pickers, a drop on the chat and a paste. `media`: a photo or video goes
  // as inline media (outside Team Space, whose files take the protected Company Drive path). Files over 20 MB, past the
  // box's ten-input bound (counting Drive files the turn reads) or folders stay out, and the box says why; the rest stage.
  // A Bot API app's chat takes only its readable photos, at most four a message, all as inline images.
  const stageFiles = useCallback((
    files: readonly File[],
    { media, directories = 0, focus = true }: { media: boolean; directories?: number; focus?: boolean }
  ) => {
    const photos = photosOnly ? files.filter(isBotApiPhotoFile) : files
    const unsupported = files.length - photos.length

    const plan = planStagedFiles(photos, {
      staged: photosOnly ? botApiSendablePhotos(stagedRef.current).length : stagedRef.current.length,
      driveInputs: driveInputs.current,
      ...(photosOnly ? { max: BOT_API_MAX_PHOTOS } : {})
    })

    setMediaUnreadable(false)

    setAttachNotice(plan.tooLarge.length || plan.overflow.length || directories || unsupported
      ? {
          ...(plan.tooLarge.length ? { tooLarge: true } : {}),
          ...(plan.overflow.length ? (photosOnly ? { photoLimit: true } : { overflow: true }) : {}),
          ...(directories ? { folders: true } : {}),
          ...(unsupported ? { photoType: true } : {})
        }
      : null)

    if (plan.accepted.length === 0) {
      return
    }

    const added = plan.accepted.map((file): StagedAttachment => {
      const kind = (media || photosOnly) && !teamSpaceBox ? stagedMediaKind(file) : undefined
      stagedIds.current += 1

      return {
        id: `staged-${stagedIds.current}`,
        file,
        transactionId: stagedTransactionId(),
        ...(kind ? { media: kind, controller: new AbortController() } : {})
      }
    })

    updateStaged(current => [...current, ...added])

    if (focus) {
      input.current?.focus({ preventScroll: true })
    }

    prepareNext.current()
  }, [photosOnly, teamSpaceBox, updateStaged])

  // One staged file leaves the box: removed with its ×, or sent. Its preparation, if any, is aborted.
  const unstage = useCallback((id: string) => {
    stagedRef.current.find(entry => entry.id === id)?.controller?.abort()
    updateStaged(current => current.filter(entry => entry.id !== id))

    if (preparingId.current === id) {
      preparingId.current = null
      prepareNext.current()
    }
  }, [updateStaged])

  // The Files picker stages files as files; the Photos picker prepares photos and videos as inline media.
  // The native picker stays open while the box changes: a box that went into an edit meanwhile takes nothing from
  // it, in any chat, as drop and paste don't (nor a Bot API app's chat that closed). A box only briefly busy (a send
  // or a Drive check in flight) still keeps what was chosen.
  const stageAttachment = useCallback((event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? [])
    event.target.value = ''

    if (modeRef.current?.kind === 'edit') {
      return
    }

    stageFiles(files, { media: false })
  }, [stageFiles])

  const stagePhotoOrVideo = useCallback((event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? [])
    event.target.value = ''

    if (modeRef.current?.kind === 'edit' || (photosOnly && !canAttachRef.current)) {
      return
    }

    stageFiles(files, { media: true })
  }, [photosOnly, stageFiles])

  // A chat that becomes a Bot API app's (its catalog arrived, or its recipient changed) rebuilds the box through the
  // same gate: readable photos stay, up to four; anything else leaves the box and the notice says why. Nothing it
  // holds is ever hidden yet counted, and what it shows is what Send sends. Never while a send runs: its files leave
  // the box by their own staged ids as they go, so the rebuild waits and then takes only what is left.
  useEffect(() => {
    if (!photosOnly || sending) {
      return
    }

    const keep = botApiSendablePhotos(stagedRef.current)
    const rest = stagedRef.current.filter(entry => !keep.includes(entry))

    if (rest.length === 0) {
      return
    }

    for (const entry of rest) {
      unstage(entry.id)
    }

    stageFiles(rest.map(entry => entry.file), { media: true, focus: false })
  }, [photosOnly, sending, stageFiles, unstage])

  // No preparation outlives its room or its box, and another room's files never wait in this one.
  useEffect(() => () => {
    for (const entry of stagedRef.current) {
      entry.controller?.abort()
    }

    preparingId.current = null
    updateStaged(() => [])
  }, [room.id, updateStaged])

  const updateDraftText = useCallback(
    (text: string, persist = true, sync = persist) => {
      setDraftText(text)

      if (persist) {
        setLocalMatrixDraft(snapshot.identity, localTarget, text)
      }

      if (sync) {
        draftWriter?.schedule(text)
      }
    },
    [draftWriter, localTarget, snapshot.identity]
  )

  const clearDraftText = useCallback(() => {
    setDraftText('')
    setLocalMatrixDraft(snapshot.identity, localTarget, '')
    void draftWriter?.clear().catch(() => {})
  }, [draftWriter, localTarget, snapshot.identity])

  // After scheduling (review round 4): the box empties, but the synced draft is cleared only if it still holds exactly
  // the words that were scheduled. Another device's newer words, and words this device has queued, are kept. Once the
  // clear has settled the window bridge is dropped, so the next mount shows whatever account data holds.
  const clearScheduledDraftText = useCallback((scheduled: string) => {
    const identity = snapshot.identity
    setDraftText('')
    setLocalMatrixDraft(identity, localTarget, '')
    const settled = () => reconcileLocalMatrixDraft(identity, localTarget, '')
    void (draftWriter ? draftWriter.clearIf(scheduled) : Promise.resolve()).then(settled, settled)
  }, [draftWriter, localTarget, snapshot.identity])

  const mentionMatch = teamSpaceBox ? matrixMentionMatch(draftText, mentionCursor) : null

  const excludedMentionUsers = useMemo(
    () =>
      new Set(
        [
          snapshot.assistant?.userId,
          ...(snapshot.agents ?? []).map(agent => agent.userId),
          ...(snapshot.appParticipants ?? []).map(app => app.userId),
          ...(snapshot.apps?.apps ?? []).flatMap(app => (app.bot ? [app.bot.user_id] : [])),
          companyAI?.agent.userId,
          room.companyChannel?.managerUserId,
          room.companyConversation?.managerUserId
        ].filter((userId): userId is string => Boolean(userId))
      ),
    [companyAI?.agent.userId, room.companyChannel?.managerUserId, room.companyConversation?.managerUserId,
      snapshot.agents, snapshot.appParticipants, snapshot.apps?.apps, snapshot.assistant?.userId]
  )

  const humanMentionCandidates = useMemo(
    () =>
      teamSpaceBox
        ? matrixHumanMentions({ excluded: excludedMentionUsers, locale, members: snapshot.members, people })
        : [],
    [excludedMentionUsers, locale, people, snapshot.members, teamSpaceBox]
  )

  // While the @ menu is open it picks people, so it shows their handles; the chat itself does not.
  useMatrixHandleContacts(
    snapshot.identity?.userId,
    mentionMatch ? humanMentionCandidates.map(candidate => candidate.userId) : [],
    Boolean(snapshot.domainEnabled)
  )

  const companyAIMentionAligned = useMemo(() => {
    const companyMatch = mentionMatch && companyAI ? companyAIMentionMatch(draftText, mentionCursor) : null

    return Boolean(companyMatch && mentionMatch && companyMatch.start === mentionMatch.start &&
      companyMatch.end === mentionMatch.end)
  }, [companyAI, draftText, mentionCursor, mentionMatch])

  const mentionOptions = useMemo<TeamSpaceMentionOption[]>(() => {
    if (!mentionMatch) {
      return []
    }

    const options: TeamSpaceMentionOption[] = filterMatrixHumanMentions(
      humanMentionCandidates,
      mentionMatch.query
    ).map(mention => ({ kind: 'person', mention }))

    // People first, then the role-gated special mentions in Mattermost's order. Company AI remains available after both.
    if (companyChannel && composerChannel.mentionRoom) {
      for (const token of ['@all', '@channel', '@here'] as const) {
        if (token.slice(1).startsWith(mentionMatch.query)) {
          options.push({ kind: 'channel', token })
        }
      }
    }

    if (companyAIReady && companyAIMentionAligned && companyAI) {
      options.push({ kind: 'company_ai', view: companyAI })
    }

    return options
  }, [companyAI, companyAIMentionAligned, companyAIReady, companyChannel, composerChannel.mentionRoom,
    humanMentionCandidates, mentionMatch])

  // A Chief of Staff that can't answer yet is not a target: the menu says so in one line instead.
  const companyAINotice = companyAI && companyAIMentionAligned && !companyAIReady
    ? {
        view: companyAI,
        line: companyAIAvailabilityLine(companyAIAvailability(companyAI), matrixCompanyBoardCopy(locale)) ?? ''
      }
    : undefined

  useCompanyAIRecheck(Boolean(companyAINotice), reloadCompanyAI)

  useEffect(() => setMentionIndex(0), [mentionMatch?.query, mentionMatch?.start])

  const chooseMention = (option: TeamSpaceMentionOption) => {
    if (!mentionMatch) {
      return
    }

    const token =
      option.kind === 'person' ? option.mention.token : option.kind === 'channel' ? option.token ?? '@channel' : '@Chief of Staff'

    const next =
      option.kind === 'company_ai'
        ? insertCompanyAIMention(draftText, mentionMatch)
        : insertMatrixMention(draftText, mentionMatch, token)

    if (option.kind === 'person') {
      setSelectedHumanMentions(current => new Set([...current, option.mention.userId]))
    }

    const caret = mentionMatch.start + token.length + 1
    composer.current?.setText(next)
    updateDraftText(next, mode?.kind !== 'edit')
    setMentionCursor(caret)
    requestAnimationFrame(() => {
      input.current?.focus({ preventScroll: true })
      input.current?.setSelectionRange(caret, caret)
    })
  }

  // A company channel or conversation: the box's "Aa" opens a formatting row over it.
  const [formattingOpen, setFormattingOpen] = useState(false)

  const withFormattingToggle = (actions: ReactNode) =>
    teamSpaceBox ? (
      <>
        {actions}
        <TeamSpaceFormattingToggle
          disabled={disabled}
          onToggle={() => setFormattingOpen(open => !open)}
          open={formattingOpen}
        />
      </>
    ) : (
      actions
    )

  const formatText = (next: FormattedText) => {
    composer.current?.setText(next.text)
    updateDraftText(next.text, mode?.kind !== 'edit')
    setMentionCursor(next.selectionEnd)
    requestAnimationFrame(() => {
      input.current?.focus({ preventScroll: true })
      input.current?.setSelectionRange(next.selectionStart, next.selectionEnd)
    })
  }

  const taskScope: MatrixDriveTaskScope | null =
    snapshot.identity && room.assistant && isAssistantRoom(room, snapshot.identity.userId, snapshot.assistant?.userId)
      ? { userId: snapshot.identity.userId, deviceId: snapshot.identity.deviceId, roomId: room.id }
      : null

  const taskSelections =
    taskScope &&
    driveSelection.scope &&
    driveSelection.revision !== null &&
    driveSelection.scope.userId === taskScope.userId &&
    driveSelection.scope.deviceId === taskScope.deviceId &&
    driveSelection.scope.roomId === taskScope.roomId
      ? driveSelection.selections
      : []

  const hasTaskFiles = taskSelections.length > 0
  driveInputs.current = taskSelections.filter(selection => selection.mode === 'read').length
  const taskSelectionKey = taskSelections.map(value => `${value.id}:${value.mode}:${value.name}`).join('|')

  const [appResult, setAppResult] = useState<{
    roomId: string
    eventId: string
    appId: string
    result: MatrixInvocationResult
  } | null>(null)

  const [botOutcome, setBotOutcome] = useState<AppBotOutcome | null>(null)
  const [includeBotQuote, setIncludeBotQuote] = useState(false)
  const appCopy = appChatCopy(locale)

  const legacyAppRecipients = (snapshot.appParticipants ?? []).filter(
    app =>
      !room.assistant &&
      room.encrypted &&
      room.membership === 'join' &&
      ((!room.roomType && room.participants?.length === 2) ||
        (room.appGroup?.owner === snapshot.identity?.userId && room.appGroup?.app === app.userId)) &&
      room.participants?.some(member => member.userId === app.userId && member.membership === 'join')
  )

  // The native app host projection intentionally excludes official bots: they
  // are normal room members, selected only from the signed catalog identity.
  const botRecipients = (snapshot.apps?.apps ?? []).flatMap(app => {
    const membership = app.bot && room.participants?.find(member => member.userId === app.bot!.user_id)?.membership

    // Encrypted or plain (0.20): a bot chat or a group with the bot in it.
    return app.bot && room.membership === 'join' && (membership === 'join' || membership === 'invite')
      ? [
          {
            appId: app.app_id,
            userId: app.bot.user_id,
            displayName: app.bot.display_name,
            handle: app.bot.handle,
            joined: membership === 'join',
            ready:
              membership === 'join' &&
              (Boolean(room.direct) || app.bot.groups) &&
              app.bot.state === 'active' &&
              (botApiRoom || (app.bot.consent === 'accepted' && app.link.state === 'linked'))
          }
        ]
      : []
  })

  const appRecipients = [...legacyAppRecipients, ...botRecipients]
  const directBotId = room.direct ? (botRecipients[0]?.appId ?? null) : null

  const catalogBotRecipientKey = (snapshot.apps?.apps ?? [])
    .flatMap(app => (app.bot ? [app.app_id] : []))
    .join('\u0000')

  const catalogBotRecipientIds = useMemo(
    () => (catalogBotRecipientKey ? catalogBotRecipientKey.split('\u0000') : []),
    [catalogBotRecipientKey]
  )

  // Official bots are people-shaped Matrix identities, not optional app
  // recipients layered onto a room.  Their direct chat is implicit, and a
  // group addresses them with a normal mention/reply.  Keep the selector only
  // for legacy hosted apps and the owner's local assistants.
  const selectableAppRecipients = legacyAppRecipients

  const recipientApp = snapshot.apps?.apps.find(app => app.app_id === recipient)
  const recipientBot = recipientApp?.bot ?? null

  const directIntakeApp = !threadRootId && room.direct
    ? snapshot.apps?.apps.find(app => app.app_id === directBotId && app.intake_profile !== undefined)
    : undefined

  const setupScope = JSON.stringify([snapshot.identity?.userId, snapshot.identity?.deviceId, room.id,
    recipientApp?.app_version_id, recipientApp?.intake_profile])

  const setupReady = botSetupReady?.appId === recipient && botSetupReady.scope === setupScope && botSetupReady.ready
  const recipientBotParticipant = botRecipients.find(app => app.appId === recipient)

  const appReady =
    snapshot.apps?.state === 'ready' &&
    (recipientBot
      ? Boolean(
          recipientBotParticipant?.joined &&
          (botApiRoom
            ? !directIntakeApp || setupReady
            : room.direct
              ? setupReady
              : recipientBotParticipant.ready)
        )
      : appRecipients.some(app => app.appId === recipient && app.ready))

  const onBotSetupReady = useCallback(
    (ready: boolean) => setBotSetupReady({ appId: recipient, scope: setupScope, ready }), [recipient, setupScope]
  )

  const recipientRoom = useRef('')
  const recipientViewer = snapshot.identity?.userId ?? ''
  const recipientRoomId = room.id
  const recipientMeeting = groupAssistantMode(room, snapshot) === 'meeting'
  const recipientScope = JSON.stringify([recipientViewer, recipientRoomId])

  const chooseRecipient = (value: string) => {
    setRecipient(value)

    if (recipientViewer && recipientMeeting) {
      groupRecipientChoice(recipientViewer, recipientRoomId).write(value)
    }
  }

  useEffect(() => {
    const changedRoom = recipientRoom.current !== recipientScope
    recipientRoom.current = recipientScope
    // A selected app that disappears must leave the composer blocked, never
    // silently turn the person's next message into an ambient room send. A
    // different room starts with no app recipient unless it is an official DM.
    setRecipient(current => {
      if (directBotId) {
        return directBotId
      }

      const next = changedRoom
        ? recipientViewer && recipientMeeting
          ? groupRecipientChoice(recipientViewer, recipientRoomId).read()
          : ''
        : current

      return next.startsWith('agent:') ? '' : clearStoredAppBotRecipient(next, catalogBotRecipientIds)
    })
  }, [catalogBotRecipientIds, directBotId, recipientRoomId, recipientViewer, recipientScope, recipientMeeting])

  useEffect(() => {
    const currentResult = appResult
    const app = currentResult && snapshot.apps?.apps.find(value => value.app_id === currentResult.appId)
    const bridge = window.atumMatrix.apps

    if (!currentResult || !app?.bot || !bridge || botApiRoom || currentResult.result.state !== 'published') {
      return
    }

    let live = true
    setBotOutcome(null)
    const wait = (milliseconds: number) => new Promise<void>(resolve => window.setTimeout(resolve, milliseconds))
    void pollAppBotOutcome(
      async () =>
        parseAppBotOutcome(await bridge.botOutcome(app.app_id, currentResult.roomId, currentResult.eventId), {
          app: app.app,
          guest: app.bot?.guest_enabled === true
        }),
      wait,
      outcome => {
        if (live) {
          if (!room.direct) {
            onBotOutcome?.(currentResult.eventId, currentResult.appId, outcome)
          } else {
            setBotOutcome(outcome)
          }
        }
      },
      undefined,
      // An answer this Atum cannot read is a line in the console and the next poll, not the end of the poll.
      error => {
        if (live) {
          console.warn(appBotOutcomeUnreadableLine(error))
        }
      }
    ).catch(() => {})

    return () => {
      live = false
    }
  }, [appResult, botApiRoom, onBotOutcome, room.direct, snapshot.apps?.apps])

  // Your own assistants in this group remain ordinary participants. A typed @mention or a
  // reply addresses one; the composer no longer exposes a separate routing mode.
  const agentRecipients = groupAssistantRecipients(room, snapshot)
  const groupPolicy = useGroupRoomPolicy(room, snapshot)
  const roomGroupCopy = groupRoomCopy(locale)

  const everyone =
    groupAssistantMode(room, snapshot) === 'meeting' &&
    Boolean(groupPolicy.value) &&
    agentRecipients.some(
      agent =>
        effectiveMode({ roomMode: 'meeting', stored: groupPolicy.value!.policy.agents[agent.userId]?.mode }) === 'joins'
    )

  const groupBudget =
    groupPolicy.value &&
    roomBudget({
      now: Date.now(),
      dailyTurns: groupPolicy.value.policy.dailyTurns ?? DAILY_TURNS_DEFAULT,
      usage: groupPolicy.value.usage
    })

  const agentName = (agent: (typeof agentRecipients)[number]) =>
    matrixRosterAgentName(agent, t.matrixShell.assistantName)

  const groupMentionRecipients = [
    ...(snapshot.members ?? [])
      .filter(member => ['join', 'invite'].includes(member.membership))
      .map(member => ({ userId: member.userId, name: member.rawName ?? member.name })),
    ...agentRecipients.map(agent => ({ userId: agent.userId, name: agentName(agent) }))
  ]

  const composerReply = mode?.kind === 'reply' ? mode.message : undefined

  const composerBotTargets =
    room.direct || recipient
      ? []
      : addressedAppBotRecipients(draftText, composerReply?.sender, botRecipients, groupMentionRecipients)

  const composerBotTarget =
    composerBotTargets.length === 1 &&
    composerBotTargets[0]!.ready &&
    Boolean(window.atumMatrix.apps) &&
    !hasStaged &&
    !appBotGroupMessageError({ body: draftText, attachment: false, edited: false, decryptable: true })
      ? composerBotTargets[0]!
      : null

  const replyComesFromComposerBot = Boolean(
    composerReply && composerBotTarget && composerReply.sender === composerBotTarget.userId
  )

  useEffect(() => {
    setIncludeBotQuote(false)
  }, [composerBotTarget?.appId, composerReply?.id])

  const listening =
    room.assistant && snapshot.hermesListening?.state === 'listening' && snapshot.hermesListening.roomId === room.id

  // The local path (plan 2026-09-26-reliable-local-first-chat): this Mac's assistant
  // directly, no chat-server round trip and no per-message dialog. A linked document keeps
  // the server path, with its confirmation.
  const localPath =
    room.assistant &&
    !cloudAssistant &&
    snapshot.assistantPath !== 'server' &&
    Boolean(snapshot.readiness) &&
    !snapshot.linkedDocument

  // Degraded: the box is paused (drafts can still be typed) until the watch recovers.
  // A staged Drive task uses its separately verified cloud path. Its availability
  // comes from taskStatus below, rather than this Mac's local readiness watch.
  const paused =
    Boolean(cloudRoomAgent(snapshot, room) && snapshot.linkedDocument) ||
    (localPath && !hasTaskFiles && snapshot.readiness?.phase !== 'ready')

  const attentionWords = useAttentionCopy()
  const pausedHint = paused ? matrixComposerHint(snapshot, assistantName, attentionWords) : undefined

  // A reply goes out on the chat's own path: people's chats, or your assistant's chat on this
  // Mac. An app recipient, staged Drive files or the confirmation path carry none. Asking your
  // assistant in a group can answer a message: that message is what it is asked about.
  const replies = (!recipient || Boolean(recipientBot)) && !hasTaskFiles && (room.assistant ? Boolean(localPath) : true)

  useEffect(() => {
    if (!hasTaskFiles) {
      setTaskStatus('idle')

      return
    }

    const bridge = window.atumMatrix.drive
    let live = true
    setTaskStatus('checking')
    void bridge?.taskStatus(room.id).then(
      value => live && setTaskStatus(value.state),
      () => live && setTaskStatus('unavailable')
    )

    return () => {
      live = false
    }
  }, [hasTaskFiles, room.id, taskSelectionKey])

  const taskBlocked = hasTaskFiles && taskStatus !== 'ready'

  // Encrypted or plain (0.20): agent rooms pass isAssistantRoom (encrypted or plainAgent), people
  // chats and groups send either way. `inFlight`: a send of this box is still going (the box closes
  // for it; the chips strip above it does not, see `chipsIdle`).
  const closedForRoomWhen = (inFlight: boolean) => hasTaskFiles
    ? blocked ||
      inFlight ||
      snapshot.state !== 'ready' ||
      room.membership !== 'join' ||
      snapshot.canSend === false ||
      taskBlocked ||
      Boolean(snapshot.appTurn) ||
      !isAssistantRoom(room, snapshot.identity?.userId, snapshot.assistant?.userId)
    : localPath
      ? blocked ||
        inFlight ||
        room.membership !== 'join' ||
        snapshot.canSend === false ||
        taskBlocked ||
        !isAssistantRoom(room, snapshot.identity?.userId, snapshot.assistant?.userId)
      : blocked ||
        inFlight ||
        snapshot.state !== 'ready' ||
        room.membership !== 'join' ||
        snapshot.canSend === false ||
        taskBlocked ||
        (Boolean(recipient || directBotId) && !appReady) ||
        Boolean(snapshot.appTurn) ||
        (room.assistant &&
          (!isAssistantRoom(room, snapshot.identity?.userId, snapshot.assistant?.userId) ||
            // Cloud placement does not depend on this Mac's local executor readiness.
            (!cloudAssistant && !listening && snapshot.hermes !== 'ready')))

  // Notes-to-self integration seam: a former winner or changed audience remains readable but
  // cannot receive another Atum send. The SDK repeats this check at the authority boundary.
  // Per-chat memory pause (§9.2): a protected room's message is released only by a fresh server check.
  const chatMemory = useChatMemorySendGuard(room.id)

  const heldDraft = useRef<{
    body: string
    mode: MatrixComposerMode | null
    staged: readonly StagedAttachment[]
    source: 'box' | 'retry' | 'voice'
    drive: typeof driveSelection
  } | null>(null)
  const checkingDraft = useRef(false)

  // The runtime empties the box on submit. Keep held words with their original draft,
  // including an edit target, the remaining attachments or the reviewed voice note.
  const chatMemoryRelease = async (
    body: string,
    intent?: ChatMemorySendIntent,
    source: 'box' | 'retry' | 'voice' = 'box'
  ): Promise<boolean> => {
    if (!chatMemory.isCurrent()) {
      return false
    }

    if (!intent && !chatMemory.requiresCheck()) {
      return true
    }

    const startMode = modeRef.current
    const restore = () => {
      if (body.trim() && !composer.current?.getState().text.trim() && modeRef.current === startMode) {
        composer.current?.setText(body)
      }
    }

    if (checkingDraft.current || chatMemory.heldNow() || (chatMemory.held && !intent)) {
      restore()

      return false
    }

    checkingDraft.current = true
    const files = stagedRef.current

    try {
      const outcome = await chatMemory.check(intent)

      if (outcome === 'stale' || !chatMemory.isCurrent()) {
        return false
      }

      if (modeRef.current !== startMode || files !== stagedRef.current || (hasTaskFiles && driveSelection !== $matrixDriveTaskSelection.get())) {
        restore()
        chatMemory.dismiss()

        return false
      }

      if (outcome === 'hold') {
        restore()
        heldDraft.current = { body, mode: startMode, staged: files, source, drive: driveSelection }

        return false
      }

      return true
    } finally {
      checkingDraft.current = false
    }
  }

  // The event ID distinguishes a fast answer from a send that has not reached the timeline yet.
  const acceptTurn = (eventId: unknown) => {
    if (cloudAssistant && roomAgent && !threadRootId && typeof eventId === 'string' && chatMemory.isCurrent()) {
      setAcceptedTurn({ eventId, agent: roomAgent.userId, at: Date.now() })
    }
  }

  const voiceNote = useMatrixVoiceNote(room.id, eventId => {
    acceptTurn(eventId)
    onSent?.()
  }, () => chatMemoryRelease('', undefined, 'voice'))

  const { dismiss: dismissHeld } = chatMemory

  useLayoutEffect(() => {
    const draft = heldDraft.current

    if (draft && (draft.mode !== mode || draft.staged !== staged || draft.drive !== driveSelection ||
      (draft.source === 'voice') !== (voiceNote.state.kind === 'review'))) {
      heldDraft.current = null
      dismissHeld()
    }
  }, [dismissHeld, chatMemory.held, driveSelection, mode, staged, voiceNote.state.kind])

  const humanVoiceRoom = matrixHumanVoiceRoom(room, [
    snapshot.assistant?.userId, ...(snapshot.agents ?? []).map(agent => agent.userId)
  ])

  const voiceRoom = humanVoiceRoom || cloudAssistant

  const disabledWhen = (inFlight: boolean) =>
    channelArchived || channelUnknown || closedForRoomWhen(inFlight) ||
    (room.roomType === MATRIX_NOTES_SELF_ROOM_TYPE && !notesSelfRoom)

  const disabled = disabledWhen(sending)

  // Where the box takes no files, the `+` keeps its Files entry greyed and says why (never a silent upload an app
  // cannot read: a legacy app's chat is text only, `appBotGroupMessageError` refuses any attachment; a Bot API app's
  // chat keeps Photos and greys only Files).
  const recipientName = recipientBot?.display_name || appLocalizedCopy(recipientApp?.name ?? null, locale, '')

  const attachUnavailableReason = filesEligible
    ? undefined
    : photosOnly
      ? recipientName ? copy.attachPhotosOnly(recipientName) : copy.attachPhotosOnlyApps
      : attachClosed
        ? companyConversation || privateCos
          ? matrixTeamSpaceCopy(locale).conversationAttachments
          : composerChannel.channel?.visibility === 'private'
            ? matrixTeamSpaceCopy(locale).privateAttachments
            : matrixTeamSpaceCopy(locale).channelAttachments
        : recipient
          ? recipientName ? copy.attachTextOnly(recipientName) : copy.attachTextOnlyApps
          : copy.attachThreadClosed

  // The app's own declared screens lead its chat's `+`. Main stays authoritative: the renderer has labels, icons
  // and route ids only, and launches by `{app, route_id}`.
  const plusAppActions: ComposerPlusAppAction[] = composerApp && !cloudAssistant
    ? appActions.map(route => {
        const Icon = appSurfaceIcon(route.icon)

        return {
          id: route.id,
          label: appLocalizedCopy(route.label, locale, route.id),
          icon: <Icon aria-hidden />,
          disabled: !onAppAction,
          onSelect: () => onAppAction?.(composerApp.app_id, route.id)
        }
      })
    : []

  // Files staged before an edit wait out of sight while it runs (as the draft's words do) and come back when it ends:
  // Save changes words only, so the box never shows them beside the edit as if they went with it.
  const sendableStaged = editingMessage
    ? NO_STAGED
    : filesEligible ? staged : photosOnly ? botApiSendablePhotos(staged) : NO_STAGED

  const hasSendableStaged = sendableStaged.length > 0
  const canAttach = !disabled && attachEligible && mode?.kind !== 'edit'
  const canAttachRef = useRef(canAttach)
  canAttachRef.current = canAttach
  const snapshotRef = useRef(snapshot)
  snapshotRef.current = snapshot
  const timedOutSendTxnRef = useRef<{
    accountUserId: string
    roomId: string
    threadRootId?: string
    body: string
    replyTo?: string
    transactionId: string
  } | null>(null)

  const snapshotHasOwnTransaction = (
    current: MatrixSnapshot,
    targetRoomId: string,
    targetThreadRootId: string | undefined,
    txnId: string
  ): boolean => {
    if (current.roomId !== targetRoomId) {
      return false
    }

    if (targetThreadRootId) {
      const thread = current.threads?.find(entry => entry.root.id === targetThreadRootId)

      if (thread?.replies.some(message => message.own && message.transactionId === txnId)) {
        return true
      }
    }

    return current.messages.some(message => message.own && message.transactionId === txnId)
  }

  // A send that did not go out says what happened, in this chat's terms (chat-error.ts
  // `matrixSendFailure`): an assistant that can't start on this Mac or can't be reached is named,
  // never "finishing another step". Where pressing Send again can help, the band offers Try
  // again, which sends what the box holds then.
  const failSend = (error: unknown) => {
    const failure = matrixSendFailure(error, {
      online: snapshot.state !== 'offline',
      assistant: room.assistant
        ? { readiness: snapshot.readiness, cloud: cloudAssistant || cloudAnswering }
        : undefined
    })

    // An official bot's refusal already names the bot (`aboutAppBot`): keep that name.
    const subject = matrixFailureSubject(error) ?? (room.assistant ? assistantName : undefined)

    fail(
      new MatrixSendFailure(
        error,
        failure,
        subject,
        matrixSendFailureRetryable(failure) ? () => retryBoxRef.current() : matrixFailureRetry(error)
      ),
      'chat.send'
    )
  }

  // One path for the composer, a retried question and staged files: the files go first, one
  // by one, each as its own message, then the words through the room's own path. A file that
  // fails stops the rest: the ones that went leave the box, the others and the words stay. A
  // retry never carries the staged Drive files (`task: false`). `reply`: the words answer that
  // message. Resolves true once the words (or the files alone) went out.
  const sendMessage = async (
    body: string,
    staging: readonly StagedAttachment[],
    {
      task = true,
      reply,
      botApiReply,
      intent
    }: { task?: boolean; reply?: MatrixMessage; botApiReply?: { appId: string; sourceEventId: string }; intent?: ChatMemorySendIntent } = {}
  ): Promise<boolean> => {
    // Files go only where the box takes them now: never to an app recipient, nor the whole room on its way
    // to one. They stay staged for when the conversation takes files again.
    const attachments = filesEligible ? staging : photosOnly ? botApiSendablePhotos(staging) : NO_STAGED

    if ((!body.trim() && attachments.length === 0) || (directIntakeApp && !appReady)) {
      return false
    }

    // A staged photo or video still being prepared: nothing goes yet (Send is off meanwhile); the words stay.
    if (attachments.some(attachment => attachment.media && !attachment.prepared)) {
      if (body.trim() && !composer.current?.getState().text.trim()) {
        composer.current?.setText(body)
      }

      return false
    }

    // The channel's state is not known yet: nothing is posted. The words stay in the box; no error is raised.
    if (channelUnknown) {
      if (body.trim() && !composer.current?.getState().text.trim()) {
        composer.current?.setText(body)
      }

      return false
    }

    // The platform archived this channel: nothing is posted, whatever Matrix says about this person's power.
    // Like any refused send, the words go back in the box and the chat says why.
    if (channelArchived) {
      if (body.trim() && !composer.current?.getState().text.trim()) {
        composer.current?.setText(body)
      }

      fail(new Error(MATRIX_CHANNEL_ARCHIVED))

      return false
    }

    // The cloud controller reads at most ten inputs in one turn: the staged files plus each Drive
    // file it reads. Refuse here, before anything leaves the box; the files and selections stay.
    const turnInputs =
      attachments.length + (task && hasTaskFiles ? taskSelections.filter(selection => selection.mode === 'read').length : 0)

    if (turnInputs > MATRIX_MAX_TURN_INPUTS) {
      if (body.trim() && !composer.current?.getState().text.trim()) {
        composer.current?.setText(body)
      }

      fail(new Error('matrix_attachment_limit'))

      return false
    }

    // The assistant isn't ready (starting, stopped or paused): Send is off, but a send that
    // still gets here is never dropped in silence. Its words go back in the box (the runtime
    // emptied it; a retry never overwrites another draft), a staged file stays, and the chat
    // says why.
    if (paused) {
      if (body.trim() && !composer.current?.getState().text.trim()) {
        composer.current?.setText(body)
      }

      failSend(new Error(MATRIX_ASSISTANT_NOT_READY))

      return false
    }

    // Too long for one message (FR20): the words stay in the box, with the reason. A retry
    // of an older, longer message never overwrites another draft (it is still in the chat).
    if (body.trim() && matrixMessageTooLong(body)) {
      if (!composer.current?.getState().text.trim()) {
        composer.current?.setText(body)
      }

      fail(new Error('matrix_message_too_long'))

      return false
    }

    // Mattermost's special mentions: `@channel`/`@all` notify the room, `@here` the people online now.
    const broadcastAllowed = companyChannel && composerChannel.mentionRoom
    const broadcast = matrixBroadcastMentions(body, broadcastAllowed)
    const roomMention = broadcast.channel || broadcast.all

    // The channel's joined people right now, not the @ menu's labelled list: `@here` reads their
    // presence at this moment, and Mattermost's large-channel question counts them.
    const broadcastAudience = teamSpaceBox
      ? matrixBroadcastAudience(snapshot.members, snapshot.identity?.userId, excludedMentionUsers)
      : []

    const humanMentionIds = teamSpaceBox
      ? [...new Set([
          ...matrixHumanMentionUserIds(body, humanMentionCandidates, selectedHumanMentions),
          ...matrixHereMentionUserIds(body, broadcastAllowed, broadcastAudience.map(userId => ({ userId })),
            userId => matrixPresenceOnline(userId))
        ])]
      : []

    // One message names at most MATRIX_SEND_MENTIONS_MAX people. Refuse before asking, never drop anyone.
    if (!matrixSendMentionsFit(humanMentionIds)) {
      if (!composer.current?.getState().text.trim()) {
        composer.current?.setText(body)
      }

      fail(new Error(MATRIX_TOO_MANY_MENTIONS))

      return false
    }

    if (
      matrixBroadcastNeedsConfirmation(broadcast, broadcastAudience.length) &&
      !roomMentionConfirmed.current
    ) {
      if (roomMentionConfirmationRef.current) {
        return false
      }

      return new Promise<boolean>(resolve => {
        const confirmation = {
          body, broadcast: matrixBroadcastConfirmationKind(broadcast), audience: broadcastAudience.length, attachments, reply, resolve, task
        }

        roomMentionConfirmationRef.current = confirmation
        setRoomMentionConfirmation(confirmation)
      })
    }

    // A file read and a Drive readiness probe can both outlive the displayed state.
    // Gate each message at dispatch, retaining the original generation across the batch.
    const driveTask = task && hasTaskFiles && !botApiReply
    const deferredCheck = attachments.length > 0 || driveTask

    if (deferredCheck ? chatMemory.heldNow() || !chatMemory.isCurrent() || (chatMemory.held && !intent)
      : !(await chatMemoryRelease(body, intent, task ? 'box' : 'retry'))) {
      if (deferredCheck && body.trim() && !composer.current?.getState().text.trim()) {
        composer.current?.setText(body)
      }

      return false
    }

    setSending(true)
    setResult(null)
    setAppResult(null)
    setTaskNotice(null)
    let taskSendStarted = false
    const appBridge = window.atumMatrix.apps

    const addressedBotTargets =
      room.direct || recipient
        ? []
        : addressedAppBotRecipients(body, reply?.sender, botRecipients, groupMentionRecipients)

    const addressedBotTarget = addressedBotTargets.length === 1 ? addressedBotTargets[0] : undefined

    const addressedBotProblem = addressedBotTarget
      ? appBotGroupMessageError({
          body,
          attachment: attachments.length > 0,
          edited: false,
          decryptable: true
        })
      : null

    // A bot-api room's addressed message is an ordinary Matrix message the app's host reads;
    // the old turn API would dispatch it twice. Legacy rooms keep the existing route.
    const routedBotTarget =
      !threadRootId && !botApiRoom && addressedBotTarget?.ready && appBridge && !addressedBotProblem
        ? addressedBotTarget
        : undefined

    // Your words show at once, as in any messaging app, on the two paths that post them as
    // your own message: your assistant's chat (here or in the cloud), and a plain room message.
    const plainSend =
      Boolean(botApiReply) ||
      botApiRoom ||
      (!(routedBotTarget && appBridge) && !recipient && !(room.assistant && !listening && !cloudAssistant))

    // A reply's quote shows on the echo too (the local path carries it only with a quote).
    const echoReplyTo = reply && (!localPath || matrixTurnQuote(reply.body)) ? reply.id : undefined

    const echoMentions = [
      ...new Set([...humanMentionIds, ...companyAIMentionUserIds(body, companyAI)])
    ]

    // The room's own `send` (a message, a thread reply, or a cloud-assistant message): one
    // transaction names it from this echo through the SDK's pending event to the synced row,
    // and the SDK's Try now reuses it. A Retry after an unresolved host timeout keeps the
    // original transaction ID so the SDK deduplicates.
    const ordinarySend = plainSend && !localPath && !(room.assistant && !listening)
    const matrixTxnSend = plainSend && !localPath
    const accountUserId = snapshot.identity?.userId ?? ''
    const priorTimedOut = timedOutSendTxnRef.current
    const reuseTimedOutTxn =
      matrixTxnSend &&
      priorTimedOut !== null &&
      priorTimedOut.accountUserId === accountUserId &&
      priorTimedOut.roomId === room.id &&
      priorTimedOut.threadRootId === threadRootId &&
      priorTimedOut.body === body &&
      priorTimedOut.replyTo === reply?.id
    const transactionId = reuseTimedOutTxn ? priorTimedOut.transactionId : `atum-m-${crypto.randomUUID()}`
    timedOutSendTxnRef.current = null

    const echo =
      attachments.length === 0 && body.trim() && !(task && hasTaskFiles) &&
      (ordinarySend || (!threadRootId && (localPath || plainSend)))
        ? addOutgoingEcho({
            accountUserId: snapshot.identity?.userId ?? '',
            roomId: room.id,
            ...(threadRootId ? { threadRootId } : {}),
            ...(matrixTxnSend ? { transactionId } : {}),
            body,
            ...(echoReplyTo ? { replyTo: echoReplyTo } : {}),
            ...(echoMentions.length || roomMention ? { mentions: { userIds: echoMentions, room: roomMention } } : {})
          })
        : null

    // The words went back in the box (before any typed since, never over them): the echo goes, so they never show twice.
    const restore = () => {
      const typed = composer.current?.getState().text ?? ''
      const words = [body, typed].filter(part => part.trim()).join('\n')
      composer.current?.setText(words)
      updateDraftText(words)

      if (echo) {
        dropOutgoingEchoes([echo])
      }
    }

    // Set once every file went and the words are on their way.
    let wordsStarted = false

    try {
      if (attachments.length > 0) {
        for (const attachment of attachments) {
          // The box's own entry, with the preparation that finished since Send was pressed.
          const { file, prepared: ready, transactionId } = stagedRef.current.find(entry => entry.id === attachment.id) ?? attachment
          // A prepared photo or video goes as inline media (never in Team Space, whose files take the Company Drive path).
          const prepared = teamSpaceBox ? undefined : ready

          try {
            // The file's own transaction on every attempt: a Send after a failure retries the same
            // message (the SDK resends its kept event, Synapse deduplicates), never a second one.
            const bytes = prepared?.bytes ?? new Uint8Array(await file.arrayBuffer())

            if (!stagedRef.current.some(entry => entry.id === attachment.id) || !(await chatMemoryRelease(body, intent))) {
              return false
            }

            const attached = await runMatrixCommand({
              kind: 'attach',
              roomId: room.id,
              name: prepared?.name ?? file.name,
              contentType: prepared?.contentType ?? (file.type || 'application/octet-stream'),
              bytes,
              ...(prepared?.media ? { media: prepared.media } : {}),
              matrixTransactionId: transactionId,
              ...(companyFiles && threadRootId ? { threadRootId, replyTo: reply?.id ?? threadRootId } : {})
            })
            acceptTurn(attached)
          } catch (error) {
            // The SDK kept this file's message, failed, with its own Try now: it leaves the box, so it
            // has one way to be retried. The files after it and the words stay.
            if (matrixSendHasPendingEvent(error)) {
              unstage(attachment.id)
            }

            throw error
          }

          // Gone, so never sent twice: a later file's failure keeps only the ones still waiting.
          unstage(attachment.id)

          // One override releases one event. Each remaining file and the caption
          // still need their own authority at the intended generation.
          if (intent?.kind === 'unprotected' && chatMemory.held?.intendedGeneration) {
            intent = { kind: 'protected', intendedGeneration: chatMemory.held.intendedGeneration }
          }
        }

        if (!body.trim()) {
          onSent?.()

          return true
        }
      }

      if (attachments.length > 0 && !driveTask && !(await chatMemoryRelease(body, intent))) {
        return false
      }

      wordsStarted = true

      if (botApiReply) {
        await runMatrixCommand({
          kind: 'send',
          roomId: room.id,
          body,
          transactionId,
          botApiReply
        })
      } else if (task && hasTaskFiles) {
        const bridge = window.atumMatrix.drive

        if (!bridge || taskStatus !== 'ready' || driveSelection.revision === null) {
          setTaskStatus('unavailable')
          composer.current?.setText(body)
          fail()

          return false
        }

        const status = await bridge.taskStatus(room.id)

        if (status.state !== 'ready') {
          setTaskStatus('unavailable')
          composer.current?.setText(body)
          fail()

          return false
        }

        if (!(await chatMemoryRelease(body, intent))) {
          return false
        }

        taskSendStarted = true

        const sent = await bridge.sendTask({
          roomId: room.id,
          body,
          revision: driveSelection.revision,
          selections: matrixDriveTaskInputSelections(driveSelection)
        })

        if (sent.state === 'not_sent') {
          setTaskStatus('unavailable')
          composer.current?.setText(body)
          fail()

          return false
        }

        if (sent.state === 'sent') {
          acceptTurn(sent.eventId)
        }

        clearMatrixDriveTaskSelectionsIfCurrent(driveSelection)
        setTaskNotice(
          sent.state === 'grant_failed_after_ack'
            ? 'files_unavailable'
            : sent.state === 'send_unknown'
              ? 'delivery_unknown'
              : null
        )
      } else if (localPath) {
        // Main accepts the text and returns at once; the turn renders from the snapshot. A
        // reply carries the message it answers, which reaches the assistant as context.
        const quote = reply ? matrixTurnQuote(reply.body) : ''

        const accepted =
          reply && quote
            ? await window.atumMatrix.sendTurn(room.id, body, { eventId: reply.id, quote })
            : await window.atumMatrix.sendTurn(room.id, body)

        if (echo) {
          settleOutgoingEcho(echo, { turnId: accepted?.turnId })
        }
      } else if (routedBotTarget && appBridge) {
        const target = routedBotTarget

        // A reply to the bot is bot-authored context and the host derives it
        // from the standard Matrix relation.  A reply to a person remains
        // private unless the sender explicitly chose the adjacent quote action.
        const quote =
          reply &&
          reply.sender !== target.userId &&
          includeBotQuote &&
          isEligibleAppBotQuote({
            body: reply.body,
            attachment: reply.attachment,
            edited: Boolean(reply.edited),
            decryptable: !reply.decryptionFailed,
            redacted: Boolean(reply.redacted)
          })
            ? reply.id
            : undefined

        // A refusal names the bot it was addressed to, as in a direct chat with it.
        const targetName = snapshot.apps?.apps.find(app => app.app_id === target.appId)?.bot?.display_name

        const sent = await (
          reply?.id || quote
            ? appBridge.send(target.appId, room.id, body, locale, reply?.id, quote)
            : appBridge.send(target.appId, room.id, body, locale)
        ).catch((error: unknown) => {
          throw targetName ? aboutAppBot(error, targetName) : error
        })

        setAppResult({ ...sent, roomId: room.id, appId: target.appId })
      } else if (recipient && !botApiRoom) {
        if (!appReady || !appBridge) {
          throw new Error('matrix_app_unavailable')
        }

        const quote =
          recipientBot &&
          !room.direct &&
          reply &&
          reply.sender !== recipientBot.user_id &&
          includeBotQuote &&
          isEligibleAppBotQuote({
            body: reply.body,
            attachment: reply.attachment,
            edited: Boolean(reply.edited),
            decryptable: !reply.decryptionFailed,
            redacted: Boolean(reply.redacted)
          })
            ? reply.id
            : undefined

        // Keep the established four-argument bridge call for ordinary app
        // hosts. The optional reply/quote fields belong only to official bots,
        // and passing explicit `undefined` changes the native/mock call shape.
        // A refusal for an official bot names it, so the window can say why.
        const sent = await (
          recipientBot && !room.direct && (reply?.id || quote)
            ? appBridge.send(recipient, room.id, body, locale, reply?.id, quote)
            : appBridge.send(recipient, room.id, body, locale)
        ).catch((error: unknown) => {
          throw recipientBot ? aboutAppBot(error, recipientBot.display_name) : error
        })

        setAppResult({
          ...sent,
          roomId: room.id,
          appId: recipient
        })
      } else if (room.assistant && !listening) {
        const sent = matrixTxnSend
          ? await window.atumMatrix.sendAssistant(room.id, body, locale, transactionId)
          : await window.atumMatrix.sendAssistant(room.id, body, locale)
        if (sent.result.state === 'published') {
          acceptTurn(sent.eventId)
        }
        setResult(sent.result)

        if (echo) {
          settleOutgoingEcho(echo, { eventId: sent.eventId })
        }
      } else {
        // Answering your own assistant's message in a group names it: it answers you then.
        const mentions = [
          ...new Set([
            ...(groupReplyMentions(reply, agentRecipients) ?? []),
            ...groupTypedMentions(
              body,
              agentRecipients.map(agent => ({ userId: agent.userId, name: agentName(agent) }))
            ),
            ...companyAIMentionUserIds(body, companyAI),
            ...humanMentionIds,
            ...addressedBotTargets.map(target => target.userId)
          ])
        ]

        if (!matrixSendMentionsFit(mentions)) {
          throw new Error(MATRIX_TOO_MANY_MENTIONS)
        }

        const sent = await runMatrixCommand({
          kind: 'send',
          roomId: room.id,
          body,
          ...(reply ? { replyTo: reply.id } : {}),
          ...(threadRootId ? { threadRootId } : {}),
          ...(mentions.length ? { mentions } : {}),
          ...(roomMention ? { roomMention: true } : {}),
          transactionId
        })
        acceptTurn(sent)
      }

      timedOutSendTxnRef.current = null
      onSent?.()

      return true
    } catch (error) {
      // The SDK holds the message: failed, with its own Try now, or still sending after the host stopped
      // waiting (its echo already gave way to the SDK's pending event, or the snapshot already carries its txn).
      const sdkOwnsSend =
        matrixSendHasPendingEvent(error) ||
        (matrixTxnSend &&
          wordsStarted &&
          matrixSendTimedOut(error) &&
          ((echo !== null && !$outgoingEchoes.get().some(({ id }) => id === echo)) ||
            snapshotHasOwnTransaction(snapshotRef.current, room.id, threadRootId, transactionId)))

      if (sdkOwnsSend) {
        if (echo) {
          dropOutgoingEchoes([echo])
        }

        // A file's message was kept: the words never left, so they go back in the box (never over another draft).
        if (!wordsStarted && body.trim() && !composer.current?.getState().text.trim()) {
          restore()
        }

        reportMatrixWindowFailure('chat.send', error, snapshot.state !== 'offline', true)

        return false
      }

      if (!botApiReply && matrixTxnSend && wordsStarted && matrixSendTimedOut(error)) {
        // Delivery is still unresolved: remember this transaction ID so Retry reuses it instead of sending twice.
        timedOutSendTxnRef.current = {
          accountUserId,
          roomId: room.id,
          threadRootId,
          body,
          replyTo: reply?.id,
          transactionId
        }
      }

      if (task && hasTaskFiles && taskSendStarted) {
        clearMatrixDriveTaskSelectionsIfCurrent(driveSelection)
        setTaskNotice('delivery_unknown')

        return false
      }

      if (task && hasTaskFiles && !taskSendStarted) {
        setTaskStatus('unavailable')
        restore()
        fail()

        return false
      }

      // Nothing went out (no SDK pending event holds it): its echo goes and the words go back in the
      // box; a staged file stays staged (it is cleared only once it went). A retry from the chat,
      // whose words are still there, never touches another draft. A refused Bot API reply button
      // drops its text without putting it into the composer so the user cannot accidentally post it
      // into a room whose audience changed.
      if (botApiReply) {
        if (echo) {
          dropOutgoingEchoes([echo])
        }
      } else if (task || !composer.current?.getState().text.trim()) {
        restore()
      } else if (echo) {
        dropOutgoingEchoes([echo])
      }

      // A Founder chat refusal (founder/sdk-founder-chat.ts) and strict device policy refusing
      // encryption come before any message is made, and pressing Send again cannot help: the
      // reason, with no Try again.
      if (
        isMatrixFounderRefusal(matrixChatFailure(error)) ||
        (snapshot.deviceIsolation?.value === 'signed' && !taskSendStarted)
      ) {
        fail(error, 'chat.send')

        return false
      }

      failSend(error)

      return false
    } finally {
      setSending(false)
    }
  }

  // The box, ready to type into again, with the caret at the end of what it holds.
  const focusInput = useCallback(() => {
    requestAnimationFrame(() => {
      const length = input.current?.value.length ?? 0
      input.current?.focus({ preventScroll: true })
      input.current?.setSelectionRange(length, length)
    })
  }, [])

  // An edit ends (saved or cancelled): the box gives back what was in it before.
  const leaveEdit = useCallback(() => {
    modeRef.current = null
    setMode(current => (current?.kind === 'edit' ? null : current))
    composer.current?.setText(draftBeforeEdit.current)
    draftBeforeEdit.current = ''
  }, [])

  const cancelMode = useCallback(() => {
    if (mode?.kind === 'edit') {
      leaveEdit()
    } else {
      setMode(null)
    }

    focusInput()
  }, [focusInput, leaveEdit, mode?.kind])

  // Your newest message here, and the newest one Edit can change (a text the server has).
  const availableMessages = contextMessages ?? snapshot.messages
  const ownMessages = availableMessages.filter(value => value.own && value.id.startsWith('$') && !value.redacted)
  const newestOwn = ownMessages.at(-1)

  const lastEditable = ownMessages.findLast(
    value => !value.attachment && !value.pending && !value.failed && !value.decryptionFailed && value.body.trim()
  )

  const assistantChat = Boolean(
    room.assistant && isAssistantRoom(room, snapshot.identity?.userId, snapshot.assistant?.userId)
  )

  // Changing your newest message in your assistant's chat asks again with the new words (a
  // question still on its way here is newer, whatever the room shows yet).
  const reasks = (message: MatrixMessage) =>
    assistantChat &&
    message.id === newestOwn?.id &&
    !(snapshot.localTurns ?? []).some(
      turn => turn.roomId === room.id && !turn.synced.question && turn.createdAt > message.timestamp
    )

  const beginEdit = (message: MatrixMessage) => {
    if (mode?.kind !== 'edit') {
      draftBeforeEdit.current = composer.current?.getState().text ?? ''
    }

    // A picker that returns before the edit's render still finds the box closed to files.
    const edit = { kind: 'edit' as const, message, reask: reasks(message) }
    modeRef.current = edit
    canAttachRef.current = false

    setMode(edit)
    composer.current?.setText(message.body)
    focusInput()
  }

  // Saving an edit changes the message for everyone (`m.replace`); unchanged words change
  // nothing. In your assistant's chat your newest message is then asked again, as the next
  // turn: what the assistant already read and answered stays as it was (append-only).
  const saveEdit = async (body: string, editing: Extract<MatrixComposerMode, { kind: 'edit' }>, intent?: ChatMemorySendIntent) => {
    if (body.trim() === editing.message.body.trim()) {
      leaveEdit()

      return
    }

    // An edit is a post too: until the channel's state is known, the words stay and nothing is said.
    if (channelUnknown) {
      composer.current?.setText(body)

      return
    }

    // An archived channel changes nothing, so the words stay and the chat says why.
    if (channelArchived) {
      composer.current?.setText(body)
      fail(new Error(MATRIX_CHANNEL_ARCHIVED))

      return
    }

    // An edit that asks again needs the assistant: while it isn't ready, nothing is saved,
    // the bar and the words stay, and the chat says why.
    if (editing.reask && paused) {
      composer.current?.setText(body)
      fail(new Error(MATRIX_ASSISTANT_NOT_READY))

      return
    }

    // An edit carries words into the room too: a protected room's edit waits for the same memory check.
    if (!(await chatMemoryRelease(body, intent)) || modeRef.current !== editing) {
      return
    }

    setSending(true)

    try {
      await runMatrixCommand({ kind: 'edit', roomId: room.id, eventId: editing.message.id, body })

      // Keep sending true across the re-ask's asynchronous memory check. Clearing it when the
      // edit alone lands would briefly bring the mic back as soon as the edit bar closes.
      if (modeRef.current !== editing || !chatMemory.isCurrent()) {return}

      leaveEdit()
      onSent?.()

      if (editing.reask) {
        const originalRoom = chatMemory.view.room
        const generation = chatMemory.held?.intendedGeneration ?? (originalRoom?.state === 'excluded' ? originalRoom.generation : null)

        const reaskIntent = generation
          ? { kind: 'protected' as const, intendedGeneration: generation }
          : undefined

        await sendRef.current(body, [], { task: false, intent: reaskIntent }).catch(() => false)
      }
    } catch (error) {
      if (modeRef.current === editing) {composer.current?.setText(body)}
      fail(error)
    } finally {
      setSending(false)
    }
  }

  const runtime = useExternalStoreRuntime({
    messages: EMPTY_COMPOSER_MESSAGES,
    isDisabled: disabled,
    isRunning: sending,
    onNew: async message => {
      const body = message.content
        .filter(part => part.type === 'text')
        .map(part => part.text)
        .join('\n')

      if (mode?.kind === 'edit') {
        return saveEdit(body, mode)
      }

      await submitBox(body)
    }
  })

  // The box's words (the runtime has already emptied it) and its staged files go out. The reply
  // bar goes once its message went out; a failure keeps it, and the words go back in the box.
  const submitBox = async (typed: string, intent?: ChatMemorySendIntent) => {
    const replying = mode?.kind === 'reply' ? mode.message : undefined
    const slash = teamSpaceBox && mode?.kind !== 'edit' && !hasSendableStaged ? parseTeamSpaceSlash(typed.trim()) : null
    setSlashNotice(null)

    if (slash?.kind === 'unknown') {
      composer.current?.setText(typed)
      updateDraftText(typed)
      setSlashNotice(slashCommandsCopy(locale).unknown(slash.name))

      return
    }

    if (slash?.kind === 'command') {
      // The command's words stay in the box until it is done (review round 6): the runtime has emptied the box, so they
      // go straight back. Done: the box empties only if it still holds exactly them. Otherwise (refused, not taken in
      // time) the box is left alone, so words typed meanwhile are never overwritten.
      composer.current?.setText(typed)
      updateDraftText(typed)

      // One `/msg` at a time from this box (review round 7): a second one while the first is still being handed over is
      // refused here, and the workspace refuses one while an earlier one waits for its conversation to open.
      const message = slash.name === 'msg'
      const lines = slashCommandsCopy(locale)

      if (message && messageInFlight.current) {
        setSlashNotice(lines.busy)

        return
      }

      if (message) {messageInFlight.current = true}

      const outcome = await runTeamSpaceSlash(slash, {
        roomId: room.id,
        muted: Boolean(room.muted),
        ...(room.companyChannel ? { channelId: room.companyChannel.channelId } : {}),
        ...(room.companyConversation ? { conversationId: room.companyConversation.conversationId } : {})
      }, teamSpaceSlashActions(snapshot, runMatrixCommand, requestTeamSpaceIntent)).finally(() => {
        if (message) {messageInFlight.current = false}
      })

      if (outcome === 'done') {
        if (composer.current?.getState().text === typed) {
          composer.current.setText('')
          clearDraftText()
        }
      } else {
        setSlashNotice({ automatic: lines.automatic, not_taken: lines.notTaken, busy: lines.busy, not_here: lines.notHere(slash.name) }[outcome])
      }

      return
    }

    // `//text` sends `/text` (Mattermost's escape).
    const body = slash?.kind === 'text' ? slash.body : typed

    if (await sendMessage(body, staged, { reply: replying, intent })) {
      clearDraftText()
      setMentionCursor(0)
      setSelectedHumanMentions(new Set())
      setMode(current => (current?.kind === 'reply' && current.message.id === replying?.id ? null : current))
    }
  }

  // The failure band's Try again: whatever the box holds now goes, as Send would send it (an
  // edit in progress is not a send). The box empties first, as the runtime empties it on Send.
  const retryBoxRef = useRef(() => {})
  // Set until a Try again's send settles, so a second press before the re-render can't send twice.
  const retryingRef = useRef(false)

  retryBoxRef.current = () => {
    const text = composer.current?.getState().text ?? ''

    if (retryingRef.current || mode?.kind === 'edit' || sending || (!text.trim() && !hasSendableStaged)) {
      return
    }

    retryingRef.current = true
    composer.current?.setText('')
    void submitBox(text)
      .catch(() => {})
      .finally(() => {
        retryingRef.current = false
      })
  }

  const resubmitHeld = (intent: ChatMemorySendIntent) => {
    const draft = heldDraft.current
    heldDraft.current = null

    if (!draft || disabled || paused || sending || draft.mode !== modeRef.current || draft.staged !== stagedRef.current) {
      return
    }

    if (draft.source === 'voice') {
      if (voiceNote.state.kind === 'review' && voiceRoom) {
        void voiceNote.send(voiceNote.state.provider, () => chatMemoryRelease('', intent, 'voice'))
      }

      return
    }

    const text = composer.current?.getState().text ?? ''

    // A transcript retry never includes the composer's staged files, Drive task or edit target.
    if (draft.source === 'retry') {
      if (text === draft.body && !mode) {
        composer.current?.setText('')
      }

      void sendMessage(draft.body, [], { task: false, intent }).catch(() => {})

      return
    }

    if (text !== draft.body || (!text.trim() && !hasSendableStaged)) {
      return
    }

    composer.current?.setText('')
    void (mode?.kind === 'edit' ? saveEdit(text, mode, intent) : submitBox(text, intent)).catch(() => {})
  }

  // The transcript's Retry, Reply and Edit use this same box and path.
  const sendRef = useRef(sendMessage)
  sendRef.current = sendMessage

  const closeRoomMentionConfirmation = () => {
    const pending = roomMentionConfirmationRef.current

    if (!pending) {
      return
    }

    if (pending.body.trim() && !composer.current?.getState().text.trim()) {
      composer.current?.setText(pending.body)
      updateDraftText(pending.body)
    }

    roomMentionConfirmationRef.current = null
    setRoomMentionConfirmation(null)
    pending.resolve(false)
  }

  const confirmRoomMention = async () => {
    const pending = roomMentionConfirmationRef.current

    if (!pending) {
      return
    }

    roomMentionConfirmed.current = true

    try {
      const sent = await sendRef.current(pending.body, pending.attachments, {
        task: pending.task,
        reply: pending.reply
      })

      pending.resolve(sent)
    } finally {
      roomMentionConfirmed.current = false
      roomMentionConfirmationRef.current = null
      setRoomMentionConfirmation(null)
    }
  }

  const beginEditRef = useRef(beginEdit)
  beginEditRef.current = beginEdit
  const ready = !disabled && !paused && !sending

  // The strip steps aside while the person does anything else in the box. A send in flight is not
  // one of those: the strip stays put through Enter (no dock-height blip), and a tap waits it out.
  const chipsIdle = chipsEligible && chatChipsComposerIdle({
    composerReady: !disabledWhen(false) && !paused && room.membership === 'join',
    mode: Boolean(mode),
    voice: voiceNote.state.kind !== 'idle',
    draft: draftText,
    staged: hasStaged
  })

  const chipsStarters = appChips.chips.length === 0 &&
    starterChipsShown(
      appChips.state,
      starterChips,
      Boolean(snapshot.confirmedZeroOwnMessages && !snapshot.historyFocused && !snapshot.messages.some(message => message.own))
    )
    ? starterChips
    : null

  // A tap fills the box (a reply is never sent for the person), opens a declared route in the
  // chat's app panel, or opens a safe HTTPS link in the browser.
  const tapChatChip = (tap: ChatChipTap) => {
    // Never during a send in flight: the box is mid-send, so a tap could race it.
    if (!composerApp || sending) {
      return
    }

    if (tap.kind === 'reply') {
      composer.current?.setText(tap.text)
      updateDraftText(tap.text)
      focusInput()

      return
    }

    if (tap.kind === 'url') {
      const safe = safeBotApiButtonUrl(tap.url)

      if (safe) {
        openBotApiButtonLink(safe)
      }

      return
    }

    void launchChatChipRoute(tap, {
      app: composerApp,
      menu: appId => window.atumMatrix.apps?.menu(appId) ?? Promise.reject(new Error('matrix_app_unavailable')),
      openAppRoute: onAppAction,
      openUrl: openBotApiButtonLink
    })
  }

  useEffect(() => {
    bind?.({
      ready,
      replies,
      resend: (body, botApiReply) => void sendRef.current(body, [], { task: false, botApiReply }).catch(() => {}),
      edit: body => {
        composer.current?.setText(body)
        focusInput()
      },
      reply: message => {
        // Replying instead of editing: the edit's words make way for what was in the box.
        if (modeRef.current?.kind === 'edit') {
          composer.current?.setText(draftBeforeEdit.current)
          draftBeforeEdit.current = ''
        }

        const reply = { kind: 'reply' as const, message }
        modeRef.current = reply
        setMode(reply)
        focusInput()
      },
      editMessage: message => beginEditRef.current(message),
      draft: () =>
        (modeRef.current?.kind === 'edit' ? draftBeforeEdit.current : composer.current?.getState().text) ?? '',
      canAttach,
      attachDropped: (files, directories) => {
        if (canAttachRef.current) {
          stageFiles(files, { media: true, directories })
        }
      }
    })
  }, [bind, canAttach, focusInput, ready, replies, stageFiles])

  useEffect(() => () => bind?.(null), [bind])

  useEffect(
    () => () => {
      roomMentionConfirmationRef.current?.resolve(false)
      roomMentionConfirmationRef.current = null
    },
    []
  )

  // A reply that this path can no longer carry (an app picked as recipient, Drive files
  // staged) or a message that is gone (deleted, or out of the timeline) ends the bar.
  const modeMessage = mode ? availableMessages.find(value => value.id === mode.message.id) : undefined

  useEffect(() => {
    if (!mode) {
      return
    }

    if (!modeMessage || modeMessage.redacted || (mode.kind === 'reply' && !replies)) {
      if (mode.kind === 'edit') {
        leaveEdit()
      } else {
        setMode(null)
      }
    }
  }, [leaveEdit, mode, modeMessage, replies])

  // Opening a chat puts the caret in its box, unless the person is typing elsewhere or a
  // dialog is open. The box is keyed by room: this runs once per chat opened.
  useEffect(() => {
    if (threadRootId) {
      focusInput()
    } else {
      focusMatrixComposer({ ifIdle: true })
    }
  }, [focusInput, threadRootId])

  const running =
    (snapshot.hermesActivity?.roomId === room.id && snapshot.hermesActivity.state === 'running') ||
    (room.assistant && snapshot.hermes === 'running')

  const agentTyping =
    room.assistant &&
    matrixAgentTyping({
      roomId: room.id,
      agentId: roomAgentUserId(snapshot, room),
      typing: snapshot.typing,
      turns: snapshot.localTurns,
      running: snapshot.hermesActivity?.roomId === room.id && snapshot.hermesActivity.state === 'running'
    })

  const cloudStop = useMatrixCloudStop({
    messages: contextMessages ?? snapshot.messages,
    room,
    snapshot,
    working: Boolean(agentTyping)
  })

  useEffect(() => {
    onStopDismissed?.(cloudStop.dismissedEvents)
  }, [cloudStop.dismissedEvents, onStopDismissed])

  const cloudStopTarget = cloudStop.target

  // One agent turn, one mic step-aside: held from the accepted send until Stop takes Send's slot, and across
  // a Stop that lapses while the question is still open, so the mic never flashes in the gaps (owner 2026-12-14).
  const turnHeld = useMatrixComposerTurnHold({
    agent: cloudAssistant && !threadRootId ? roomAgent?.userId : undefined,
    sent: acceptedTurn,
    messages: snapshot.messages,
    dismissedEvents: cloudStop.dismissedEvents,
    live: cloudStop.shown || Boolean(running),
    awaiting: cloudStop.awaiting
  })

  // An archived channel has no box: the banner stands in its place, says why, and offers the way back to those
  // who may restore it. (The thread panel's box is this same component, so it closes with the channel.)
  if (channelArchived && composerChannel.channel) {
    return <ArchivedChannelBanner abilities={composerChannel.abilities} channel={composerChannel.channel} />
  }

  // A read-only conversation (someone in it left the company) has no box either, whatever Matrix says about power.
  if (channelArchived && composerChannel.conversation) {
    return <ReadOnlyConversationBanner />
  }

  // Until the platform has said whether the channel is archived there is no box either, only a quiet line.
  if (channelUnknown) {
    return (
      <NoticeBand data-matrix-channel-loading role="status" tone="notice">
        {companyConversation
          ? matrixTeamSpaceCopy(locale).conversationsLoading
          : matrixCompanyCopy(locale).loadingChannels}
      </NoticeBand>
    )
  }

  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <MatrixComposerRuntimeRef initialText={initialDraft || undefined} target={composer} />
      <MatrixStoreDraftSeed roomId={threadRootId ? `${room.id}#${threadRootId}` : room.id} />
      {recipientApp?.bot && appBotSetupMounted({ hasBot: true, botApiRoom, directIntake: directIntakeApp?.app_id === recipient }) && (
        <AppBotSetupCard
          app={recipientApp}
          onReadyChange={onBotSetupReady}
          snapshot={snapshot}
        />
      )}
      {!botApiRoom && botOutcome?.state === 'notice' && (
        <NoticeBand
          className="mx-auto mb-3 w-[min(42rem,calc(100%-2rem))]"
          data-app-bot-outcome={botOutcome.code ?? 'notice'}
          role="status"
          tone="notice"
        >
          <span>
            {appBotOutcomeText(
              locale,
              botOutcome.code,
              botOutcome.action && 'app' in botOutcome.action ? botOutcome.action.app : undefined,
              snapshot.apps?.apps.find(app => app.app_id === appResult?.appId)
            )}
          </span>
          {botOutcome.action?.kind === 'open_setup' && (
            <Button
              className="ms-2"
              onClick={() => appResult && void openAppBotChat(snapshot, appResult.appId, locale, fail)}
              size="sm"
              type="button"
              variant="text"
            >
              {appCopy.startBot}
            </Button>
          )}
          {botOutcome.action?.kind === 'connect_account' && appResult && (
            <Button
              className="ms-2"
              onClick={() => connectLimitedAppBot(appResult.appId, fail)}
              size="sm"
              type="button"
              variant="text"
            >
              {appCopy.connectAccount('app' in botOutcome.action ? botOutcome.action.app : '')}
            </Button>
          )}
          {botOutcome.action?.kind === 'open_bot_dm' && appResult && (
            <Button
              className="ms-2"
              onClick={() => void openAppBotChat(snapshot, appResult.appId, locale, fail)}
              size="sm"
              type="button"
              variant="text"
            >
              {appCopy.openBot(recipientBot?.display_name ?? botOutcome.action.app)}
            </Button>
          )}
          {botOutcome.action?.kind === 'open_app_route' && appResult && (
            <Button
              className="ms-2"
              onClick={() => void runMatrixCommand({ kind: 'selectApp', appId: appResult.appId }).catch(fail)}
              size="sm"
              type="button"
              variant="text"
            >
              {appCopy.openBot(recipientBot?.display_name ?? botOutcome.action.app)}
            </Button>
          )}
        </NoticeBand>
      )}
      {composerReply && composerBotTarget && !room.direct && (
        <div
          className="mx-auto mb-2 flex w-[min(42rem,calc(100%-2rem))] items-center gap-2 rounded-(--atum-r-control) border border-(--atum-line) px-3 py-2 text-sm"
          data-app-bot-quote-preview
        >
          {replyComesFromComposerBot ? (
            <span className="min-w-0 flex-1 truncate">
              {appCopy.quotePreview(composerBotTarget.displayName)} {composerReply.body}
            </span>
          ) : includeBotQuote ? (
            <>
              <span className="min-w-0 flex-1 truncate">
                {appCopy.quotePreview(composerBotTarget.displayName)} {composerReply.body}
              </span>
              <Button
                aria-label={appCopy.removeQuote}
                onClick={() => setIncludeBotQuote(false)}
                size="sm"
                type="button"
                variant="text"
              >
                {appCopy.removeQuote}
              </Button>
            </>
          ) : (
            <>
              <span className="min-w-0 flex-1 truncate">{appCopy.plainReplyHint(composerBotTarget.displayName)}</span>
              {isEligibleAppBotQuote({
                body: composerReply.body,
                attachment: composerReply.attachment,
                edited: Boolean(composerReply.edited),
                decryptable: !composerReply.decryptionFailed,
                redacted: Boolean(composerReply.redacted)
              }) && (
                <Button onClick={() => setIncludeBotQuote(true)} size="sm" type="button" variant="text">
                  {appCopy.askAbout(composerBotTarget.displayName)}
                </Button>
              )}
            </>
          )}
        </div>
      )}
      {/* People see you typing; your assistant's chat has nobody to tell (it still shows its own). */}
      <MatrixTypingSignal
        enabled={!room.assistant && room.membership === 'join' && snapshot.state === 'ready'}
        roomId={room.id}
      />
      {!threadRootId && (
        <ContactInviteAcceptedNotice
          onOpenRoom={roomId => void runMatrixCommand({ kind: 'select', roomId }).catch(() => {})}
          room={room}
          snapshot={snapshot}
        />
      )}
      {(cloudStop.refused || cloudStop.stopped) && (
        <NoticeBand
          className="mx-auto mb-2 w-[min(42rem,calc(100%-2rem))]"
          data-matrix-cloud-stop-refused={cloudStop.refused || undefined}
          role="status"
          tone="notice"
        >
          {cloudStop.stopped ? matrixAgentStatusText('stopped', locale) : t.cloud.stopRefused}
        </NoticeBand>
      )}
      {richDialog && richAvailable && !disabled && (
        <MatrixRichContentDialog close={() => setRichDialog(undefined)} kind={richDialog} roomId={room.id} sent={onSent} />
      )}
      <ComposerPrimitive.Root
        className="group/composer relative z-30 mx-auto w-[min(var(--composer-width),calc(100%-2rem))] max-w-full shrink-0 rounded-[1rem] pt-2 pb-[var(--composer-shell-pad-block-end)]"
        data-composer-recipe="t3"
        data-matrix-kit-composer
        data-slot="composer-root"
      >
        {threadRootId && <ChatMemoryThreadStatus roomId={room.id} />}
        <ChatMemoryComposerHoldNotice hold={chatMemory.composerHold} />
        <ChatMemorySendGuardBanner guard={chatMemory} onResubmit={resubmitHeld} />
        {snapshot.error === 'matrix_disk_full' && !threadRootId && (
          <div
            className="ak-notice ak-notice--warn mb-(--ak-s2) rounded-(--ak-r-xl)"
            data-matrix-composer-notice="disk-full"
            role="status"
          >
            <AlertTriangle aria-hidden className="ak-icon" />
            <span className="ak-notice-main">
              <span className="flex items-center gap-(--ak-s2)">
                <span className="ak-notice-title min-w-0 flex-1">{deviceHealth.diskFullTitle}</span>
                {window.atumMatrix.openStorageSettings && (
                  <span className="ak-notice-actions">
                    <button
                      className="ak-btn ak-btn--sm"
                      onClick={() => void window.atumMatrix.openStorageSettings?.().catch(() => {})}
                      type="button"
                    >
                      {deviceHealth.openStorage}
                    </button>
                  </span>
                )}
              </span>
              <span className="ak-notice-body">{deviceHealth.diskFullBody}</span>
            </span>
          </div>
        )}
        {!directBotId && (selectableAppRecipients.length > 0 || (recipient && !recipientBot)) && (
          <div aria-label={appCopy.recipient} className="mb-2 px-2" data-matrix-recipients role="group">
            <SegmentedControl
              disabled={sending || Boolean(snapshot.appTurn)}
              onChange={chooseRecipient}
              options={[
                { id: '', label: everyone ? roomGroupCopy.everyone : appCopy.conversation },
                ...selectableAppRecipients.map(app => ({
                  id: app.appId,
                  label: appLocalizedCopy(
                    snapshot.apps?.apps.find(value => value.app_id === app.appId)?.name ?? null,
                    locale,
                    app.userId
                  )
                }))
              ]}
              value={recipient}
            />
            {!recipient && everyone && (
              <p className="mt-1 text-xs text-(--atum-ink-muted)" data-matrix-everyone-note>
                {roomGroupCopy.everyoneNote}
              </p>
            )}
            {groupBudget && (
              <p className="mt-1 text-xs text-(--atum-ink-muted)" data-matrix-group-usage role="status">
                {roomGroupCopy.today(groupBudget.turns, groupBudget.cap)}
                {!groupBudget.allowed
                  ? ` · ${roomGroupCopy.paused}`
                  : ` · ${everyone ? roomGroupCopy.following : roomGroupCopy.called}`}
              </p>
            )}
            {recipient && (
              <p className="mt-1 text-xs text-(--atum-ink-muted)" data-matrix-recipient-note role="status">
                {appReady ? appCopy.contextOff : appCopy.unavailable}
              </p>
            )}
          </div>
        )}
        {chipsIdle && (appChips.chips.length > 0 || chipsStarters) && (
          <MatrixAppBotChatChips
            chips={appChips.chips}
            locale={locale}
            onDismiss={appChips.dismiss}
            onTap={tapChatChip}
            starters={chipsStarters}
          />
        )}
        {voiceNote.state.kind !== 'idle' && (
          <ComposerSurface input={<MatrixVoiceLedge disabled={Boolean(disabled || paused || !voiceRoom || chatMemory.composerHold || chatMemory.held)} voice={voiceNote} />} recipe="t3" />
        )}
        <ComposerSurface
          actions={
            <>
              {cloudStop.shown ? (
                <button
                  aria-busy={cloudStop.stopping || undefined}
                  aria-label={cloudStop.stopping ? t.cloud.stopping : matrixActionCopy[locale].cancelHermes}
                  className={cloudStop.stopping
                    ? 'ak-btn ak-btn--sm ak-btn--primary disabled:opacity-30'
                    : 'atum-composer-send'}
                  data-matrix-cloud-stopping={cloudStop.stopping || undefined}
                  disabled={!cloudStop.ready}
                  onClick={cloudStop.stop}
                  title={cloudStop.stopping ? t.cloud.stopping : cloudStop.route.kind === 'unavailable'
                    ? (locale === 'vi' ? 'Chưa xác định được lượt cần dừng' : 'Stop target unavailable')
                    : undefined}
                  type="button"
                >
                  {cloudStop.stopping ? <span role="status">{t.cloud.stopping}</span>
                    : <span aria-hidden className="block size-2.5 rounded-[0.1875rem] bg-current" />}
                </button>
              ) : running ? (
                <button
                  aria-label={matrixActionCopy[locale].cancelHermes}
                  className="atum-composer-send"
                  onClick={() => void window.atumMatrix.cancelHermes(room.id).catch(fail)}
                  type="button"
                >
                  <span aria-hidden className="block size-2.5 rounded-[0.1875rem] bg-current" />
                </button>
              ) : (
                <>
                  {/* The composer's one mic: a voice note, recorded, reviewed and sent from the ledge above. It sits
                      beside Send, never in its place (owner 2026-11-29), and stays there while words are typed, which
                      wait in the hidden box until the note is sent or discarded. Speech to text is the OS keyboard's
                      own dictation in the box; the separate dictation mic is retired (owner 2026-12-12). Only rooms
                      that take voice notes show it, so a local Mac assistant (whose voice notes are refused) has no
                      dead mic. It also stays aside for the whole agent turn its message started, never flashing
                      back between the send and the agent's first word (owner 2026-12-14). */}
                  {!disabled && !paused && !sending && !turnHeld && !attachClosed && !teamSpaceBox &&
                    !threadRootId && !recipient && !directBotId && !mode && !hasStaged &&
                    voiceRoom && window.atumMatrix.voice && (
                    <MatrixVoiceStart start={() => void voiceNote.start()} />
                  )}
                  <MatrixSendButton
                    disabled={disabled || paused || sending || chatMemory.composerHold !== null || chatMemory.held !== null ||
                      (preparingMedia && attachEligible && !editingMessage)}
                    editing={mode?.kind === 'edit'}
                    file={hasSendableStaged && mode?.kind !== 'edit'}
                    label={mode?.kind === 'edit' ? chat.saveEdit : copy.send}
                    onSendFile={() => void sendMessage('', staged).catch(() => {})}
                  />
                  {/* Mattermost's split Send: schedule this message, where the platform serves scheduled posts. */}
                  {teamSpaceBox && scheduledPosts && scheduleCompanyId && !mode && !hasStaged && (
                    <ScheduleSendMenu disabled={disabled || paused || sending || !draftText.trim()} onSchedule={async at => {
                      const body = draftText.trim()

                      // One attempt per message, kept across view changes: a retry after a lost answer resends the
                      // original request with its request ID, so the Shell replays it rather than posting twice.
                      const result = await scheduleAttemptsRef.current!.run({
                        companyId: scheduleCompanyId,
                        roomId: room.id,
                        ...(threadRootId ? { threadRootId } : {}),
                        body,
                        scheduledAt: at
                      })

                      if (!result.ok) {throw new Error(result.error)}

                      // Only the words that were scheduled leave the box: anything typed since stays. The synced draft is
                      // cleared only if it still holds those exact words (never another device's newer revision).
                      const shown = composer.current?.getState().text ?? ''

                      if (shown.trim() === body) {
                        composer.current?.setText('')
                        clearScheduledDraftText(shown)
                      }
                    }} />
                  )}
                </>
              )}
            </>
          }
          className={voiceNote.state.kind !== 'idle' ? 'hidden' : undefined}
          controls={
            // The model choice is part of every assistant composer; there is no display preference that can
            // hide it. It is the shared footer's one shrinking control (packages/atum-kit/src/composer).
            room.assistant && (pickerHasModel || pickerConnectionsOnly) ? (
              <MatrixModelPicker
                agentPrincipal={roomAgent?.principal}
                assistantName={assistantName}
                capability={pickerConnectedModel?.capability}
                cloud={cloudAnswering}
                cloudChoice={cloudAnswering ? roomAgent?.cloudModel : undefined}
                cloudChoiceFailed={
                  // Settled without an offer, and no destination snapshot holds a SAVED choice either:
                  // a synthesized default (`here` without `hereSaved`) confirms nothing (r3 P2).
                  cloudAnswering &&
                  !pickerLocal &&
                  roomAgent?.cloudModelPending !== true &&
                  !roomAgent?.cloudModel &&
                  roomAgent?.modelDestinations?.hereSaved !== true
                }
                cloudChoicePending={cloudAnswering && roomAgent?.cloudModelPending === true}
                cloudOnly={cloudOnly}
                connected={pickerConnectedModel}
                destinationDefault={roomAgent?.modelDestinations?.here}
                destinationDefaultConfirmed={roomAgent?.modelDestinations?.hereSaved === true}
                disabled={room.membership !== 'join' || snapshot.state !== 'ready'}
                fail={fail}
                here={pickerHere}
                home={roomAgent?.home}
                lastFallback={matrixLatestAnswerFallback(
                  contextMessages ?? snapshot.messages,
                  roomAgent?.userId ?? snapshot.assistant?.userId
                )}
                local={pickerLocal}
                managed={pickerManaged}
                onAdvanced={onModelSettings}
                onBackToAtum={backToAtum}
                onSubscriptions={onSubscriptions}
                preferenceScope={`account:${snapshot.identity?.userId ?? 'signed-out'}`}
                room={room}
              />
            ) : undefined
          }
          input={
            <ComposerPrimitive.Input
              addAttachmentOnPaste={false}
              aria-describedby={fileTooLarge ? `matrix-file-too-large-${room.id}` : undefined}
              aria-label={composerPrompt}
              className="min-h-[1.625rem] w-full resize-none bg-transparent px-1 py-1 text-(--atum-ink) outline-none"
              data-slot="composer-rich-input"
              id={threadRootId ? 'matrix-thread-composer' : 'matrix-composer'}
              onBlur={() => {
                if (!composing.current) {
                  void draftWriter?.flush().catch(() => {})
                }
              }}
              onChange={event => {
                if (chatMemory.held) {
                  heldDraft.current = null
                  chatMemory.dismiss()
                }

                // Editing has its own server event. The normal draft and the IME/caret stay local
                // until that edit ends, then the original composer draft returns unchanged.
                const normalDraft = mode?.kind !== 'edit'
                updateDraftText(
                  event.currentTarget.value,
                  normalDraft,
                  normalDraft && !composing.current && !(event.nativeEvent as InputEvent).isComposing
                )
                setMentionCursor(event.currentTarget.selectionStart ?? event.currentTarget.value.length)
              }}
              onCompositionEnd={event => {
                composing.current = false
                updateDraftText(event.currentTarget.value, mode?.kind !== 'edit')
              }}
              onCompositionStart={() => {
                composing.current = true
              }}
              onKeyDown={event => {
                if (
                  mentionOptions.length > 0 &&
                  !event.nativeEvent.isComposing &&
                  (event.key === 'ArrowDown' || event.key === 'ArrowUp')
                ) {
                  event.preventDefault()
                  setMentionIndex(current =>
                    (current + (event.key === 'ArrowDown' ? 1 : -1) + mentionOptions.length) % mentionOptions.length
                  )

                  return
                }

                if (
                  mentionOptions.length > 0 &&
                  (event.key === 'Enter' || event.key === 'Tab') &&
                  !event.shiftKey &&
                  !event.nativeEvent.isComposing
                ) {
                  event.preventDefault()
                  chooseMention(mentionOptions[Math.min(mentionIndex, mentionOptions.length - 1)]!)

                  return
                }

                // Esc stops replying or editing (and only that: the key goes no further).
                if (event.key === 'Escape' && mode && !event.nativeEvent.isComposing) {
                  event.preventDefault()
                  event.stopPropagation()
                  cancelMode()

                  return
                }

                // Up in an empty box edits your last message, as in other Matrix apps.
                if (
                  event.key === 'ArrowUp' &&
                  !event.shiftKey &&
                  !event.altKey &&
                  !event.metaKey &&
                  !event.ctrlKey &&
                  !event.nativeEvent.isComposing &&
                  !event.currentTarget.value &&
                  mode?.kind !== 'edit' &&
                  lastEditable &&
                  ready
                ) {
                  event.preventDefault()
                  beginEdit(lastEditable)

                  return
                }

                // Staged files with no words: Enter sends the files, as the button does.
                if (
                  mode?.kind !== 'edit' &&
                  event.key === 'Enter' &&
                  !event.shiftKey &&
                  !event.nativeEvent.isComposing &&
                  hasSendableStaged &&
                  !event.currentTarget.value.trim() &&
                  !paused &&
                  !disabled &&
                  !sending &&
                  !preparingMedia
                ) {
                  event.preventDefault()
                  void sendMessage('', staged).catch(() => {})
                }
              }}
              onPaste={event => {
                // A pasted screenshot, copied image or Finder file stages like a dropped one (and a Finder file's name,
                // also on the clipboard as text, never lands in the box). Words paste as words.
                const files = pastedAttachments(event.clipboardData, canAttach)

                if (files.length === 0) {
                  return
                }

                event.preventDefault()
                stageFiles(files, { media: true })
              }}
              onSelect={event => setMentionCursor(event.currentTarget.selectionStart ?? event.currentTarget.value.length)}
              placeholder={
                pausedHint ||
                // A message sent while this agent works changes what it does: its own run on this Mac, or
                // a native Hermes turn in the cloud (busy input interrupts it). The old cloud path queues
                // the next message instead, so its box keeps the plain prompt and the desk says it waits.
                ((running || (agentTyping && roomAgent?.runtime === 'hermes')) &&
                room.assistant &&
                !threadRootId &&
                matrixAgentDeskSteers({ runtime: roomAgent?.runtime, running: Boolean(running) })
                  ? matrixAgentDeskText(locale).composerSteer(assistantName)
                  : composerPrompt)
              }
              readOnly={chatMemory.composerHold === 'checking'}
              ref={input}
              submitMode={paused || chatMemory.composerHold || chatMemory.held ? 'none' : 'enter'}
            />
          }
          leading={withFormattingToggle(
            <>
              {/* One "+" in every chat (REQ-COMPOSER-UNIFIED-PLUS-01): the app's screens, attach, the assistant's
                  routines and skills, as this chat declares them. An official bot's chat always has an app recipient
                  (the bot itself), so `recipient` greys only the Files entry, never the "+" that opens its screens. */}
              <ComposerPlusMenu
                appActions={plusAppActions}
                attachUnavailable={attachUnavailableReason}
                availability={plusAvailability}
                disabled={disabled}
                onAction={runComposerPlus}
              />
              <input
                accept={photosOnly ? BOT_API_PHOTO_MIME_TYPES.join(',') : 'image/*,video/*'}
                aria-label={copy.attachPhotos}
                className="sr-only"
                disabled={disabled || !attachEligible || editingMessage}
                multiple
                onChange={stagePhotoOrVideo}
                ref={photoInput}
                tabIndex={-1}
                type="file"
              />
              <input
                aria-label={copy.attach}
                className="sr-only"
                disabled={disabled || !filesEligible || editingMessage}
                multiple
                onChange={stageAttachment}
                ref={fileInput}
                tabIndex={-1}
                type="file"
              />
            </>
          )}
          recipe="t3"
          stacked
          surfaceRef={node => void node?.setAttribute('data-pet-perch', 'composer')}
          top={
            notice || slashNotice || (teamSpaceBox && formattingOpen) || mode || hasSendableStaged || mentionOptions.length > 0 ||
            companyAINotice ? (
              <>
                {notice}
                {slashNotice && (
                  <p className="px-3 pt-2 text-xs text-(--atum-ink-muted)" data-team-space-slash-notice role="status">{slashNotice}</p>
                )}
                {teamSpaceBox && !mode && teamSpaceSlashSuggestions(draftText).length > 0 && (
                  <div aria-label={slashCommandsCopy(locale).label} className="px-1 pt-1" data-team-space-slash-menu role="listbox">
                    {teamSpaceSlashSuggestions(draftText).map(name => (
                      <button aria-selected={false} className="flex w-full items-baseline gap-2 rounded-(--atum-r-control) px-2 py-1.5 text-start hover:bg-(--atum-hover)"
                        key={name} onMouseDown={event => {
                          event.preventDefault()
                          composer.current?.setText(`/${name} `)
                          updateDraftText(`/${name} `)
                        }} role="option" type="button">
                        <span className="text-sm font-medium text-(--atum-ink)">/{name}</span>
                        {slashCommandsCopy(locale).args[name] && (
                          <span className="text-xs text-(--atum-ink-muted)">{slashCommandsCopy(locale).args[name]}</span>
                        )}
                        <span className="min-w-0 truncate text-xs text-(--atum-ink-muted)">{slashCommandsCopy(locale).hint[name]}</span>
                      </button>
                    ))}
                  </div>
                )}
                {(mentionOptions.length > 0 || companyAINotice) && (
                  <TeamSpaceMentionMenu
                    companyAINotice={companyAINotice}
                    copy={matrixTeamSpaceCopy(locale)}
                    onPick={chooseMention}
                    options={mentionOptions}
                    selected={Math.min(mentionIndex, mentionOptions.length - 1)}
                  />
                )}
                {/* Team Space's formatting row, opened from the box's "Aa" (markdown underneath). */}
                {teamSpaceBox && formattingOpen && (
                  <TeamSpaceFormattingBar disabled={disabled} input={input} onFormat={formatText} />
                )}
                {mode && (
                  <MatrixComposerContext
                    assistantChat={assistantChat}
                    assistantName={assistantName}
                    mode={mode}
                    name={
                      mode.message.own
                        ? t.dm.you
                        : mode.message.sender === snapshot.assistant?.userId
                          ? assistantName
                          : matrixPersonLine(mode.message.sender, chatPeople)
                    }
                    onCancel={cancelMode}
                  />
                )}
                {hasSendableStaged && (
                  <div className="flex max-h-56 flex-wrap gap-2 overflow-y-auto px-1 pt-1" data-matrix-staged-files>
                    {sendableStaged.map(item => (
                      <div className="flex flex-col gap-1" data-matrix-staged-file key={item.id}>
                        <div className="flex items-center gap-2">
                          {/* A staged photo's or video's thumbnail: a `data:` URL, as the window's CSP paints no `blob:` image. */}
                          {item.media && (
                            item.prepared?.previewUrl ? (
                              <img
                                alt=""
                                className="size-12 shrink-0 rounded-(--ak-r-md) border border-(--atum-border) object-cover"
                                data-matrix-staged-preview
                                src={item.prepared.previewUrl}
                              />
                            ) : item.prepared ? null : (
                              <span
                                aria-hidden
                                className="block size-12 shrink-0 animate-pulse rounded-(--ak-r-md) bg-(--atum-sunk)"
                                data-matrix-staged-preview="preparing"
                              />
                            )
                          )}
                          <MatrixFileCard
                            action={
                              <Tip label={chat.removeFile(item.file.name)}>
                                <Button
                                  aria-label={chat.removeFile(item.file.name)}
                                  disabled={sending}
                                  onClick={() => {
                                    unstage(item.id)
                                    input.current?.focus({ preventScroll: true })
                                  }}
                                  size="icon-sm"
                                  type="button"
                                  variant="ghost"
                                >
                                  <X aria-hidden />
                                </Button>
                              </Tip>
                            }
                            name={item.file.name}
                            size={item.prepared?.bytes.byteLength ?? item.file.size}
                          />
                        </div>
                        {item.media && !item.prepared && (
                          <span className="px-1 text-xs text-(--atum-ink-muted)" data-matrix-preparing-media role="status">
                            {richContentCopy(locale).preparingMedia}
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </>
            ) : undefined
          }
        />
      </ComposerPrimitive.Root>
      {draftWriter && draftWriter.status !== 'saved' && draftText.trim() && (
        <p
          className="mx-auto w-[min(var(--composer-width),calc(100%-2rem))] px-3 pb-2 text-xs text-(--atum-ink-faint)"
          data-matrix-draft-save-state={draftWriter.status}
          role="status"
        >
          {draftWriter.status === 'pending' ? chat.draftPending : chat.draftSaveFailed}
        </p>
      )}
      {/* Paused (the assistant starting, or waiting on something): the box's hint says why
          Send is off, but a placeholder goes with the first letter typed. Once there are words
          the same hint stays, faint, under the box, so Enter doing nothing is never unexplained. */}
      {paused && draftText.trim() && pausedHint && (
        <p
          className="mx-auto w-[min(var(--composer-width),calc(100%-2rem))] px-3 pb-2 text-xs text-(--atum-ink-faint)"
          data-matrix-paused-hint
          role="status"
        >
          {pausedHint}
        </p>
      )}
      {fileTooLarge && (
        <p
          className="mx-auto w-[min(var(--composer-width),calc(100%-2rem))] px-3 pb-2 text-xs text-(--atum-danger)"
          id={`matrix-file-too-large-${room.id}`}
          role="alert"
        >
          {copy.fileTooLarge}
        </p>
      )}
      {(attachNotice?.overflow || attachNotice?.folders || attachNotice?.photoLimit || attachNotice?.photoType) && (
        <p
          className="mx-auto w-[min(var(--composer-width),calc(100%-2rem))] px-3 pb-2 text-xs text-(--atum-ink-muted)"
          data-matrix-attach-notice={
            attachNotice.overflow ? 'overflow' : attachNotice.photoLimit ? 'photo-limit' : attachNotice.photoType ? 'photo-type' : 'folders'
          }
          role="status"
        >
          {[
            attachNotice.overflow ? copy.tooManyFiles(MAX_STAGED_FILES) : '',
            attachNotice.photoLimit ? copy.attachPhotoLimit(BOT_API_MAX_PHOTOS) : '',
            attachNotice.photoType ? copy.attachPhotoType : '',
            attachNotice.folders ? copy.folderNotSupported : ''
          ]
            .filter(Boolean)
            .join(' ')}
        </p>
      )}
      {mediaUnreadable && (
        <p
          className="mx-auto w-[min(var(--composer-width),calc(100%-2rem))] px-3 pb-2 text-xs text-(--atum-danger)"
          data-matrix-media-unreadable
          role="status"
        >
          {richContentCopy(locale).mediaUnreadable}
        </p>
      )}
      {result && (
        <p
          className={invocationNoticeVisible(result.state) ? 'px-4 text-xs text-(--atum-ink-muted)' : 'sr-only'}
          data-matrix-invocation-notice={result.state}
          role="status"
        >
          {invocationCopy(result, locale)}
        </p>
      )}
      {hasTaskFiles && (
        <div
          aria-label={driveCopy.selectedFiles}
          className="flex flex-wrap items-center gap-2 px-4 text-xs"
          data-matrix-task-files
          role="group"
        >
          {taskSelections.map(selection => (
            <span className="rounded-full bg-(--atum-hover) px-2 py-1" key={selection.id}>
              {selection.name} ·{' '}
              {selection.mode === 'read'
                ? driveCopy.useRead
                : selection.mode === 'replace'
                  ? driveCopy.replace
                  : driveCopy.createOutput}
              <Button
                aria-label={`${driveCopy.removeSelection} ${selection.name}`}
                onClick={() => removeMatrixDriveTaskSelection(selection.id)}
                size="icon"
                type="button"
                variant="text"
              >
                ×
              </Button>
            </span>
          ))}
          <Button onClick={clearMatrixDriveTaskSelections} size="sm" variant="text">
            {driveCopy.clearSelection}
          </Button>
          {taskStatus !== 'ready' && (
            <span role="status">{taskStatus === 'checking' ? '…' : driveCopy.taskUnavailable}</span>
          )}
        </div>
      )}
      {taskNotice && (
        <p className="px-4 text-xs text-(--atum-ink-muted)" role="status">
          {taskNotice === 'files_unavailable' ? driveCopy.filesUnavailable : driveCopy.deliveryUnknown}
        </p>
      )}
      {appResult && (
        <div
          className={invocationNoticeVisible(appResult.result.state) ? 'px-4 text-xs text-(--atum-ink-muted)' : 'sr-only'}
          data-matrix-app-notice={appResult.result.state}
          role="status"
        >
          {appResult.result.state === 'published'
            ? appCopy.published
            : appResult.result.state === 'publication_pending'
              ? appCopy.pending
              : appResult.result.state === 'unknown'
                ? appCopy.unknown
                : appCopy.declined}
          {appResult.result.state === 'publication_pending' && (
            <Button
              disabled={sending || Boolean(snapshot.appTurn)}
              onClick={() => {
                setSending(true)
                void window.atumMatrix
                  .apps!.invoke(appResult.appId, appResult.roomId, appResult.eventId)
                  .then(result => setAppResult({ ...appResult, result }))
                  .catch(fail)
                  .finally(() => setSending(false))
              }}
              size="sm"
              variant="text"
            >
              {appCopy.retry}
            </Button>
          )}
        </div>
      )}
      <ConfirmDialog
        confirmLabel={matrixTeamSpaceCopy(locale).mentionChannelConfirm}
        description={roomMentionConfirmation?.broadcast === 'here'
          ? matrixTeamSpaceCopy(locale).mentionHereConfirmBody(roomMentionConfirmation.audience)
          : matrixTeamSpaceCopy(locale).mentionChannelConfirmBody}
        dismissOnConfirm
        onClose={closeRoomMentionConfirmation}
        onConfirm={confirmRoomMention}
        open={Boolean(roomMentionConfirmation)}
        title={matrixTeamSpaceCopy(locale).mentionChannelConfirmTitle(roomMentionConfirmation?.audience ?? 0)}
      />
    </AssistantRuntimeProvider>
  )
})

/** The same binding object while its facts stay the same, so transcripts recompute only on a real change. */
function useStableCompanyBinding(
  binding: MatrixCompanyPresentationBinding | undefined
): MatrixCompanyPresentationBinding | undefined {
  const key = binding ? JSON.stringify(binding) : ''

  return useMemo(() => (key ? (JSON.parse(key) as MatrixCompanyPresentationBinding) : undefined), [key])
}

/** A thread's newest own message, by ID and by render identity (`MatrixConversationActions.latestOwnKey`). */
function threadLatestOwn(messages: ReturnType<typeof threadTranscriptMessages>) {
  const custom = messages.findLast(message => message.metadata.custom.matrix.own)?.metadata.custom

  return custom ? { latestOwnId: custom.matrix.id, latestOwnKey: custom.renderKey ?? custom.matrix.id } : {}
}

function threadTranscriptMessages(
  root: MatrixMessage,
  replies: readonly MatrixMessage[],
  echoes: readonly MatrixOutgoingEcho[] = []
) {
  const source = new Map([root, ...replies].map(message => [message.id, message]))

  return [root, ...replies].map((message, index, messages) => {
    const previous = messages[index - 1]
    const next = messages[index + 1]
    const replied = message.replyTo ? source.get(message.replyTo) : undefined
    const renderKey = matrixMessageRenderKey(message, echoes)

    return {
      id: message.id,
      role: message.own ? ('user' as const) : ('assistant' as const),
      content: [{ type: 'text' as const, text: message.body }],
      createdAt: new Date(message.timestamp),
      metadata: {
        custom: {
          matrix: message,
          ...(renderKey ? { renderKey } : {}),
          consecutiveReply: Boolean(previous && message.replyTo === previous.id),
          runStart: matrixRunBreak(previous, message),
          runEnd: !next || matrixRunBreak(message, next),
          dayStart: teamSpaceNewDay(previous?.timestamp, message.timestamp),
          // The first message says how many replies follow it (Slack's line under a thread's root).
          ...(index === 0 ? { threadReplies: replies.length } : {}),
          ...(replied ? { reply: replied } : {})
        } satisfies MatrixEventMetadata
      }
    }
  })
}

function resolveMatrixTypingParticipants({
  assistantName,
  boundCompanyAgentName,
  companyAI,
  companyPresentation,
  conversationAgent,
  defaultAssistantTitle,
  people,
  room,
  snapshot,
  typingUserIds
}: {
  assistantName: string
  boundCompanyAgentName: string
  companyAI?: ReturnType<typeof useCompanyAIStatus>['view']
  companyPresentation?: MatrixCompanyPresentationBinding
  conversationAgent?: MatrixAgentView
  defaultAssistantTitle: string
  people: ReturnType<typeof useMatrixChatPeople>
  room: MatrixRoom
  snapshot: MatrixSnapshot
  typingUserIds: readonly string[]
}): MatrixTypingParticipant[] {
  const appBotsByUserId = new Map(
    (snapshot.apps?.apps ?? []).flatMap(app => (app.bot ? [[app.bot.user_id, app] as const] : []))
  )

  const agentsByUserId = new Map((snapshot.agents ?? []).map(agent => [agent.userId, agent] as const))
  const membersByUserId = new Map((snapshot.members ?? []).map(member => [member.userId, member] as const))

  return typingUserIds.map(userId => {
    const avatarMxc = membersByUserId.get(userId)?.avatarMxc

    if (companyPresentation && userId === companyPresentation.agentUserId) {
      return {
        id: userId,
        name: boundCompanyAgentName,
        companyAI: { name: boundCompanyAgentName, principal: companyPresentation.agentPrincipal }
      }
    }

    if (companyAI && userId === companyAI.agent.userId) {
      return {
        id: userId,
        name: companyAI.agent.displayName,
        companyAI: { name: companyAI.agent.displayName, principal: companyAI.agent.principal }
      }
    }

    const botApp = appBotsByUserId.get(userId)

    if (botApp?.bot) {
      return {
        id: userId,
        name: botApp.bot.display_name,
        app: botApp,
        avatarMxc
      }
    }

    // The room's own agent is the chat's assistant; the singular assistant stands in only when no roster row is known.
    if (room.assistant && (userId === (conversationAgent?.userId ?? snapshot.assistant?.userId) || userId === room.id)) {
      return {
        id: userId,
        name: assistantName,
        agent: conversationAgent,
        avatarMxc
      }
    }

    const agent = agentsByUserId.get(userId)

    if (agent) {
      return {
        id: userId,
        name: matrixRosterAgentName(agent, defaultAssistantTitle),
        agent,
        avatarMxc
      }
    }

    return {
      id: userId,
      name: matrixTypingPersonName(userId, people),
      avatarMxc
    }
  })
}

function MatrixThreadDetail({
  assistantName,
  blocked,
  cloudOnly,
  fail,
  onBack,
  onSubscriptions,
  room,
  rootId,
  snapshot
}: {
  assistantName: string
  blocked: boolean
  cloudOnly: boolean
  fail(cause?: unknown): void
  onBack?: () => void
  onSubscriptions?: () => void
  room: MatrixRoom
  rootId: string
  snapshot: MatrixSnapshot
}) {
  const { locale, t } = useI18n()
  const formats = useTranscriptFormats(locale)
  const chat = useChatCopy()
  const people = useMatrixChatPeople(snapshot.members, snapshot.identity?.userId)
  const forwarding = useMatrixForwarding(snapshot)
  const copy = matrixThreadCopy(locale)
  const summary = snapshot.threads?.find(thread => thread.root.id === rootId)
  const root = summary?.root ?? snapshot.messages.find(message => message.id === rootId)
  const replies = useMemo(() => summary?.replies ?? [], [summary?.replies])
  const historyReveal = useStore($matrixHistoryReveal)
  const accountKey = snapshot.identity ? `${snapshot.identity.userId}:${snapshot.identity.deviceId}` : 'signed-out'
  const captureCard = useCompanyBoardCapture(accountKey, room)
  const [composer, setComposer] = useState<MatrixComposerActions | null>(null)
  const threadComposer = useMemo(() => (composer ? { ...composer, replies: false } : null), [composer])
  // Files dragged from Finder onto the thread stage in its own box (where its box takes files).
  const threadDrop = useComposerFileDrop(composer)
  const [followPending, setFollowPending] = useState(false)
  const [followed, setFollowed] = useState(Boolean(summary?.followed))
  const readAttempt = useRef<string | null>(null)
  // The header names the place as the channel's own header does ("#chung"), never the raw room name.
  const placeTitle = useChannelTitle(teamSpaceAccountKey(snapshot.identity), room, (room.name ?? '').trim().replace(/^#/, ''))
  const conversationTitle = useConversationTitle(teamSpaceAccountKey(snapshot.identity), room, room.name?.trim() ?? '')
  const place = room.roomType === MATRIX_COMPANY_CHANNEL_TYPE ? `#${placeTitle.replace(/^#/, '')}` : conversationTitle

  // The channel's own Chief of Staff: its agent-turns/1.6 working line and interim remarks in this
  // thread are drawn as a personal agent's are in its chat (one live line under the transcript). The
  // view is read again whenever the channel's joined members change (a reassigned agent joins, the old
  // one leaves) or a company marker arrives from an agent no fresh view has bound, and at least every
  // half minute while the thread shows company markers (an answer older than a minute no longer
  // binds). Until a read answers, no company line or remark is drawn as one.
  const channelMembers = (room.participants ?? [])
    .filter(member => member.membership === 'join')
    .map(member => member.userId)
    .sort()
    .join('\n')

  const companyAIAccount = teamSpaceAccountKey(snapshot.identity)
  const companyAIScope = room.companyChannel ? companySpaceScope(companyAIAccount, room.companyChannel.companyId) : ''
  const cachedCompanyAI = useStore($companyAIStatuses)[companyAIScope]
  const strangerSignal = useCompanyStrangerSignal(replies, cachedCompanyAI?.agent.userId)

  const { fresh: companyAIFresh, view: companyAI } = useCompanyAIStatus(companyAIAccount, room.companyChannel?.companyId, {
    refreshKey: `${channelMembers}\u0000${strangerSignal}`,
    maxAgeMs: replies.some(message => message.company) ? COMPANY_CHANNEL_BINDING_MAX_AGE_MS : undefined
  })

  const companyPresentation = useStableCompanyBinding(
    companyChannelPresentationBinding(room, companyAI, companyAIFresh)
  )

  const companyName = useCompanyBotLabel(companyAIAccount, room.companyChannel?.companyId, companyAI?.agent.displayName)
  const companyTurns = companyTurnMemory(companyAIAccount)

  const admitted = useMemo(
    () => matrixAdmitCompanyPresentation(replies, companyPresentation, rootId),
    [companyPresentation, replies, rootId]
  )

  const companyNow = useCompanyLineClock(admitted, companyTurns)
  const outgoing = useStore($outgoingEchoes)
  const accountUserId = snapshot.identity?.userId ?? ''

  const { messages, workingLine, goneEchoes } = useMemo(() => {
    if (!root) {
      return { messages: [], workingLine: undefined, goneEchoes: [] }
    }

    const lineAgents = new Set(companyPresentation ? [companyPresentation.agentUserId] : [])

    const visible = matrixHideEndedTransientLines(admitted, lineAgents, { memory: companyTurns, now: companyNow })
    // Your reply shows the moment you press Send, until the row with its own transaction takes over.
    const echoes = pendingOutgoingEchoes(replies, outgoing, { accountUserId, roomId: room.id, threadRootId: rootId })

    return {
      messages: threadTranscriptMessages(root, [
        ...visible.filter(message => !isMatrixTransientLine(message, lineAgents)),
        ...echoes.pending
      ], outgoing),
      workingLine: companyPresentation
        ? matrixLiveWorkingLine(visible, lineAgents, companyPresentation.agentUserId)
        : undefined,
      goneEchoes: echoes.gone
    }
  }, [accountUserId, admitted, companyNow, companyPresentation, companyTurns, outgoing, replies, room.id, root, rootId])

  useEffect(() => dropOutgoingEchoes(goneEchoes), [goneEchoes])

  const threadTypingUserIds: string[] = []

  const addThreadTypingUser = (userId: string | undefined) => {
    if (userId && !threadTypingUserIds.includes(userId)) {
      threadTypingUserIds.push(userId)
    }
  }

  for (const userId of roomTypingUsers(room, snapshot)) {
    addThreadTypingUser(userId)
  }

  if (workingLine) {
    addThreadTypingUser(companyPresentation?.agentUserId ?? workingLine.sender)
  }

  const threadConversationAgent =
    roomRosterAgent(snapshot, room) ?? snapshot.agents?.find(agent => agent.userId === snapshot.assistant?.userId)

  const threadTypingParticipants = resolveMatrixTypingParticipants({
    assistantName: threadConversationAgent
      ? matrixRosterAgentName(threadConversationAgent, t.matrixShell.assistantName)
      : assistantName,
    boundCompanyAgentName: companyName,
    companyAI,
    companyPresentation,
    conversationAgent: threadConversationAgent,
    defaultAssistantTitle: t.matrixShell.assistantName,
    people,
    room,
    snapshot,
    typingUserIds: threadTypingUserIds
  })

  const threadTypingLabel = formatMatrixTypingLabel(
    threadTypingParticipants.map(participant => participant.name),
    chat,
    locale
  )

  const transcript = useExternalStoreRuntime({
    messages,
    convertMessage: asThreadMessage,
    isRunning: false,
    isDisabled: true,
    onNew: async () => {}
  })

  useEffect(() => setFollowed(Boolean(summary?.followed)), [rootId, summary?.followed])

  useEffect(() => {
    const attempt = summary?.unread ? `${rootId}:${summary.replyCount}:${summary.lastActivityAt}` : null

    if (!attempt || readAttempt.current === attempt) {
      return
    }

    const acknowledge = () => {
      if (document.visibilityState !== 'visible' || !document.hasFocus() || readAttempt.current === attempt) {
        return
      }

      readAttempt.current = attempt
      void window.atumMatrix.command({ kind: 'threadRead', roomId: room.id, rootId }).catch(() => {
        if (readAttempt.current === attempt) {
          readAttempt.current = null
        }
      })
    }

    acknowledge()
    window.addEventListener('focus', acknowledge)
    document.addEventListener('visibilitychange', acknowledge)

    return () => {
      window.removeEventListener('focus', acknowledge)
      document.removeEventListener('visibilitychange', acknowledge)
    }
  }, [room.id, rootId, summary?.lastActivityAt, summary?.replyCount, summary?.unread])

  if (!root) {
    return (
      <div className="grid min-h-0 flex-1 place-items-center px-6 text-center text-sm text-(--atum-ink-muted)">
        <div>
          <p>{copy.threadUnavailable}</p>
          {onBack && (
            <Button className="mt-3" onClick={onBack} size="sm" variant="secondary">
              {copy.backToThreads}
            </Button>
          )}
        </div>
      </div>
    )
  }

  const toggleFollow = () => {
    const next = !followed
    setFollowPending(true)
    void window.atumMatrix
      .command({ kind: 'threadFollow', roomId: room.id, rootId, followed: next })
      .then(() => setFollowed(next))
      .catch(fail)
      .finally(() => setFollowPending(false))
  }

  const followLabel = followed ? copy.unfollow : copy.follow

  return (
    <div className="relative flex min-h-0 flex-1 flex-col" data-matrix-drop-zone="thread" {...threadDrop.handlers}>
      {forwarding.dialog}
      <ComposerDropOverlay active={threadDrop.active} />
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="flex shrink-0 items-center gap-2 border-b border-(--atum-line) py-2 ps-3 pe-12">
          {onBack && (
            <Tip label={copy.backToThreads}>
              <Button aria-label={copy.backToThreads} onClick={onBack} size="icon-sm" type="button" variant="ghost">
                <ArrowLeft aria-hidden />
              </Button>
            </Tip>
          )}
          <p className="min-w-0 flex-1 truncate [font:var(--ak-t-headline)] text-(--ak-ink)">{copy.thread}</p>
          <span className="truncate [font:var(--ak-t-callout)] text-(--ak-ink-3)" data-matrix-thread-place>
            {place}
          </span>
          {/* Mattermost's thread header: the follow state is a visible capsule that says what it is
              ("Following") and toggles; the notification level stays in the overflow. */}
          <Tip label={followLabel}>
            <button
              className={`ak-btn ak-btn--sm shrink-0 ${followed ? '' : 'ak-btn--plain'}`}
              data-matrix-thread-follow={followed ? 'following' : 'follow'}
              disabled={followPending}
              onClick={toggleFollow}
              type="button"
            >
              {followed ? copy.following : copy.follow}
            </button>
          </Tip>
          <DropdownMenu>
            <Tip label={copy.threadOptions}>
              <DropdownMenuTrigger asChild>
                <button aria-label={copy.threadOptions} className="ak-iconbtn" type="button">
                  <MoreHorizontal aria-hidden className="ak-icon" />
                </button>
              </DropdownMenuTrigger>
            </Tip>
            <DropdownMenuContent align="end">
              <MatrixNotificationLevelMenu
                fail={fail}
                roomId={room.id}
                rootId={rootId}
                snapshot={snapshot}
                value={snapshot.notificationPolicy?.threadOverrides[room.id]?.[rootId] ?? 'inherit'}
              />
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        <AssistantRuntimeProvider runtime={transcript}>
          <ConversationActions.Provider
            value={{
              formats,
              room,
              teamSpaceLayout: teamSpacePresentation(room, snapshot),
              offline: snapshot.state === 'offline',
              accountKey,
              captureCard,
              cloud: Boolean(cloudRoomAgent(snapshot, room)),
              assistantUserId: snapshot.assistant?.userId,
              ownerUserId: snapshot.identity?.userId,
              ownerDeviceId: snapshot.identity?.deviceId,
              members: snapshot.members,
              agents: snapshot.agents,
              appBots: snapshot.apps?.apps,
              assistantName,
              fail,
              openAppBot: appId => openAppBotChat(snapshot, appId, locale, fail),
              hermes: roomAgentHermes(snapshot, room, snapshot.assistant?.userId),
              listening: false,
              recover: false,
              assistantEligible: false,
              topUp: () => openMatrixTopUp(snapshot),
              agentUserIds: [snapshot.assistant?.userId, ...(snapshot.agents ?? []).map(agent => agent.userId)].filter(
                (value): value is string => Boolean(value)
              ),
              citationSenderName: eventId => {
                const cited = snapshot.messages.find(item => item.id === eventId)

                return cited && !cited.own
                  ? snapshot.members?.find(member => member.userId === cited.sender)?.name
                  : undefined
              },
              composer: threadComposer,
              ...threadLatestOwn(messages),
              forward: forwarding.open,
              pinnedMessages: isTeamSpaceRoom(room) ? undefined : snapshot.pinnedMessages,
              threadRootId: rootId
            }}
          >
            <div className="relative min-h-0 flex-1" data-matrix-thread-transcript>
              <MatrixVirtualizedTranscript
                clampToComposer={false}
                components={TRANSCRIPT_MESSAGE_COMPONENTS}
                dockClearance
                loadingIndicator={
                  threadTypingParticipants.length > 0 ? (
                    <MatrixTypingIndicator
                      agentWorking={Boolean(workingLine)}
                      flat={isTeamSpaceRoom(room)}
                      label={threadTypingLabel}
                      line={workingLine}
                      participants={threadTypingParticipants}
                      showSenders={Boolean(
                        room.companyChannel ||
                        isCompanyConversationRoom(room) ||
                        (matrixRoomShowsSenders(room) && !room.companyPrivateCos)
                      )}
                      typing={false}
                    />
                  ) : undefined
                }
                revealMessageId={
                  historyReveal?.owner &&
                  historyReveal.roomId === room.id &&
                  historyReveal.threadRootId === rootId &&
                  historyReveal.accountKey === accountKey
                    ? historyReveal.eventId
                    : undefined
                }
                sessionKey={`${room.id}:${rootId}`}
              />
            </div>
          </ConversationActions.Provider>
        </AssistantRuntimeProvider>
      </div>
      {room.membership === 'join' && (
        <ComposerDock data-matrix-thread-composer-wrap>
          <MatrixComposer
            assistantName={assistantName}
            bind={setComposer}
            blocked={blocked}
            cloudOnly={cloudOnly}
            contextMessages={[root, ...replies]}
            draftTarget={{ roomId: room.id, threadRootId: rootId }}
            fail={fail}
            key={`${snapshot.identity?.userId ?? ''}:${snapshot.identity?.deviceId ?? ''}:${room.id}:${rootId}`}
            onSubscriptions={onSubscriptions}
            room={room}
            snapshot={snapshot}
            threadRootId={rootId}
          />
        </ComposerDock>
      )}
    </div>
  )
}

function MatrixThreadPanel({
  assistantName,
  blocked,
  cloudOnly,
  compact,
  fail,
  onChange,
  onClose,
  onSubscriptions,
  room,
  snapshot,
  view
}: {
  assistantName: string
  blocked: boolean
  cloudOnly: boolean
  compact: boolean
  fail(cause?: unknown): void
  onChange(view: MatrixThreadView): void
  onClose(): void
  onSubscriptions?: () => void
  room: MatrixRoom
  snapshot: MatrixSnapshot
  view: MatrixThreadView
}) {
  const { locale } = useI18n()
  const copy = matrixThreadCopy(locale)
  const date = useMemo(() => new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }), [locale])
  const threads = snapshot.threads ?? []

  // A keyboard-opened panel returns to the exact control that opened it. Mouse clicks do not
  // reliably focus buttons on every WebView (and fireEvent.click deliberately does not), so an
  // unrelated focused composer must never become the panel's return target; in that case the
  // stable header Threads button below is the accessible fallback.
  const opener = useRef<HTMLElement | null>(
    document.activeElement instanceof HTMLButtonElement ? document.activeElement : null
  )

  const filtered = threads.filter(thread =>
    view.filter === 'following' ? thread.followed : view.filter === 'unread' ? thread.unread : true
  )

  const back = useCallback(() => {
    const rootId = view.rootId
    onChange({ ...view, rootId: undefined, fromList: undefined })
    requestAnimationFrame(() => {
      const row = [...document.querySelectorAll<HTMLElement>('[data-matrix-thread-row]')].find(
        element => element.dataset.matrixThreadRow === rootId
      )

      row?.focus({ preventScroll: true })
    })
  }, [onChange, view])

  const close = useCallback(() => {
    onClose()
    requestAnimationFrame(() => {
      const target = opener.current?.isConnected
        ? opener.current
        : document.querySelector<HTMLElement>(
            '[data-matrix-threads-button], [data-matrix-chat-menu="company"], [data-matrix-side-panel-opens="info"]'
          )

      target?.focus({ preventScroll: true })
    })
  }, [onClose])

  useEffect(() => {
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) {
        return
      }

      if (view.rootId && view.fromList) {
        back()
      } else {
        close()
      }
    }

    window.addEventListener('keydown', escape)

    return () => window.removeEventListener('keydown', escape)
  }, [back, close, view.fromList, view.rootId])

  return (
    <aside
      aria-label={copy.threads}
      className={`absolute inset-y-0 right-0 z-30 flex flex-col ${compact ? 'w-full border-l border-(--atum-line) bg-(--atum-main-bg,var(--atum-card)) shadow-xl' : ''}`}
      data-matrix-thread-panel
      // Beside the chat it is the standard right card (styles.css, "Standard panel layout"); at phone width it is the view.
      {...(compact ? {} : ATUM_RIGHT_CARD)}
    >
      <div className="flex min-h-0 flex-1 flex-col">
        {view.rootId ? (
          <MatrixThreadDetail
            assistantName={assistantName}
            blocked={blocked}
            cloudOnly={cloudOnly}
            fail={fail}
            onBack={view.fromList ? back : undefined}
            onSubscriptions={onSubscriptions}
            room={room}
            rootId={view.rootId}
            snapshot={snapshot}
          />
        ) : (
          <>
            <div className="flex shrink-0 items-center gap-3 border-b border-(--atum-line) py-3 ps-4 pe-12">
              <Messages aria-hidden className="size-4" />
              <h2 className="min-w-0 flex-1 truncate text-sm font-semibold text-(--atum-ink)">{copy.threads}</h2>
            </div>
            <div className="shrink-0 px-4 py-3">
              <SegmentedControl
                className="w-full"
                onChange={filter => onChange({ ...view, filter })}
                options={[
                  { id: 'recent', label: copy.recent },
                  { id: 'following', label: copy.following },
                  { id: 'unread', label: copy.unread }
                ]}
                value={view.filter}
              />
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3" data-matrix-thread-list={view.filter}>
              {filtered.length ? (
                <ul className="space-y-1">
                  {filtered.map(thread => (
                    <li key={thread.root.id}>
                      <button
                        className="w-full rounded-(--atum-r-button) px-3 py-2.5 text-left hover:bg-(--atum-hover) focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-(--atum-accent)"
                        data-matrix-thread-row={thread.root.id}
                        onClick={() => onChange({ ...view, rootId: thread.root.id, fromList: true })}
                        type="button"
                      >
                        <span className="line-clamp-2 text-sm text-(--atum-ink)">{thread.root.body || '…'}</span>
                        <span className="mt-1 flex items-center gap-2 text-xs text-(--atum-ink-muted)">
                          <span>{copy.replies(thread.replyCount)}</span>
                          <span aria-hidden>·</span>
                          <span>{date.format(thread.lastActivityAt)}</span>
                          {thread.highlights > 0 && (
                            <span className="rounded-full bg-(--atum-accent) px-1.5 text-(--atum-on-accent)">
                              @{thread.highlights}
                            </span>
                          )}
                          {thread.unread && (
                            <span aria-label={copy.unread} className="ms-auto size-2 rounded-full bg-(--atum-accent)" />
                          )}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="grid min-h-40 place-items-center px-4 text-center text-sm text-(--atum-ink-muted)">
                  {threads.length ? copy.noFilteredThreads : copy.noThreads}
                </p>
              )}
            </div>
          </>
        )}
      </div>
      <Tip label={copy.closeThreads}>
        <Button
          aria-label={copy.closeThreads}
          className="absolute top-2 right-2"
          onClick={close}
          size="icon-sm"
          type="button"
          variant="ghost"
        >
          <X aria-hidden />
        </Button>
      </Tip>
    </aside>
  )
}

/**
 * An empty channel opens on its intro, where the first message will land (Slack's empty channel): the
 * name, what it is for, who made it and when, and the next step. With nobody to invite or add, the
 * company's assistant can post the first message instead.
 */
function CompanyChannelEmptyState({
  accountKey,
  assistant,
  assistantEnabled,
  onAsk,
  room
}: {
  accountKey: string
  assistant: string
  assistantEnabled: boolean
  onAsk(prompt: string): void
  room: MatrixRoom
}) {
  const { locale } = useI18n()
  const copy = matrixTeamSpaceCopy(locale)

  return (
    <div className="row-start-2 min-w-0" data-matrix-company-channel-empty>
      <ChannelIntroFor
        accountKey={accountKey}
        emphasis
        extra={
          assistantEnabled ? (
            <button className="ak-btn ak-btn--sm" onClick={() => onAsk(copy.welcomePrompt(assistant))} type="button">
              {copy.askAssistant}
            </button>
          ) : undefined
        }
        placeholderName={room.name.replace(/^#/, '')}
        room={room}
      />
    </div>
  )
}

function useMatrixForwarding(snapshot: MatrixSnapshot) {
  const { locale, t } = useI18n()
  const channelRecords = useStore($companyChannels)
  const conversationRecords = useStore($companyConversations)
  const selfRefRecords = useStore($companySelfRefs)
  const [source, setSource] = useState<{ message: MatrixMessage; name: string; roomId: string }>()
  const [companyNames, setCompanyNames] = useState<ReadonlyMap<string, string>>(new Map())

  useEffect(() => {
    if (source && source.roomId !== snapshot.roomId) {
      setSource(undefined)
    }
  }, [snapshot.roomId, source])

  useEffect(() => {
    if (!source || !window.atumMatrix.companies) {
      return
    }

    let live = true
    void window.atumMatrix.companies.request({ action: 'list' }).then(result => {
      if (!live || !result.ok || !('companies' in result.value)) {
        return
      }

      setCompanyNames(new Map(result.value.companies.map(company => [company.id, company.displayName])))
    }).catch(() => {})

    return () => { live = false }
  }, [source])

  const selfRefs = useMemo(() => new Map(
    Object.entries(selfRefRecords).map(([key, value]) => [key.slice(key.lastIndexOf('\n') + 1), value])
  ), [selfRefRecords])

  const forwardHandles = useMatrixHandles(snapshot.identity?.userId)

  const targets = useMemo(() => source ? matrixForwardTargets({
    rooms: snapshot.rooms,
    ownerUserId: snapshot.identity?.userId,
    agents: snapshot.agents,
    apps: snapshot.apps?.apps,
    sourceRoomId: source.roomId,
    encryptedFile: Boolean(source.message.attachment && source.message.encrypted),
    defaultAssistantName: t.matrixShell.assistantName,
    companyNames,
    channelStates: Object.values(channelRecords),
    conversationStates: Object.values(conversationRecords),
    companySelfRefs: selfRefs,
    handles: forwardHandles
  }) : [], [channelRecords, companyNames, conversationRecords, forwardHandles, selfRefs, snapshot.agents, snapshot.apps?.apps,
    snapshot.identity?.userId, snapshot.rooms, source, t.matrixShell.assistantName])

  const send = async (target: MatrixForwardTarget, dialogNonce: string) => {
    if (!source) {
      throw new Error('matrix_forward_invalid')
    }

    const eventId = await window.atumMatrix.command({
      kind: 'forward',
      roomId: source.roomId,
      eventId: source.message.id,
      toRoomId: target.room.id,
      dialogNonce
    })

    if (typeof eventId !== 'string' || !eventId.startsWith('$')) {
      throw new Error('matrix_forward_failed')
    }

    if (matrixForwardNeedsLocalInvocation(target)) {
      await window.atumMatrix.invokeHermes(target.room.id, eventId, locale)
    }
  }

  const sourceRoom = snapshot.rooms.find(room => room.id === source?.roomId)
  const companyId = sourceRoom?.companyChannel?.companyId ?? sourceRoom?.companyConversation?.companyId

  return {
    open: (message: MatrixMessage, name: string) => {
      if (snapshot.roomId) {
        setSource({ message, name, roomId: snapshot.roomId })
      }
    },
    dialog: source ? (
      <MatrixForwardDialog
        key={source.message.id}
        onOpenChange={open => { if (!open) {setSource(undefined)} }}
        onSend={send}
        open
        source={source.message}
        sourceName={source.name}
        targets={targets}
        teamName={companyId ? companyNames.get(companyId) ?? sourceRoom?.name : undefined}
      />
    ) : null
  }
}

/** Normalizes private-CoS rooms and strips the hidden first-run greeting seed consistently across snapshot slices. */
function projectPrivateCosSnapshot(
  projectedSnapshot: MatrixSnapshot,
  privateCosRecords: ReturnType<typeof $companyPrivateCos.get>
): MatrixSnapshot {
  const accountKey = teamSpaceAccountKey(projectedSnapshot.identity)
  const prefix = `${accountKey}\n`

  const boundRoomIds = new Set(
    Object.entries(privateCosRecords)
      .filter(([key]) => key.startsWith(prefix))
      .flatMap(([, state]) => {
        const roomId = companyPrivateCosBoundRoomId(state)

        return roomId ? [roomId] : []
      })
  )

  let changed = false

  // A company's private Chief of Staff room is the company's, never one of the person's own
  // assistants: whatever a projection said, it carries no personal assistant flag or agent.
  const rooms = projectedSnapshot.rooms.map(room => {
    const bound =
      boundRoomIds.has(room.id) && !room.companyPrivateCosBound
        ? { ...room, companyPrivateCosBound: true as const }
        : room

    const next = withoutPersonalAgent(bound)

    if (next !== room) {
      changed = true
    }

    return next
  })

  // The hidden first-run greeting intent never shows (first-run-greeting.ts).
  return withoutFirstRunGreetingSeed(changed ? { ...projectedSnapshot, rooms } : projectedSnapshot)
}

/**
 * Only subscribes to `$ephemeral` when an empty room needs to decide whether typing/activity
 * should hide its empty placeholder. Non-empty chats never subscribe here.
 */
function useEmptyRoomEphemeralActive(
  snapshotStore: MatrixSnapshotStore,
  room: MatrixRoom | undefined,
  snapshot: MatrixSnapshot,
  enabled: boolean
): boolean {
  const compute = useCallback(() => {
    if (!enabled || !room) {
      return false
    }

    const ephemeral = snapshotStore.$ephemeral.get()
    const typing = ephemeral.roomId === room.id ? ephemeral.typing : undefined
    const roomTyping = ephemeral.roomTyping[room.id]

    if ((typing && typing.length > 0) || (roomTyping && roomTyping.length > 0)) {
      return true
    }

    if (!room.assistant) {
      return false
    }

    const activity = ephemeral.hermesActivity

    return matrixAgentTyping({
      roomId: room.id,
      agentId: roomAgentUserId(snapshot, room),
      typing: typing as string[] | undefined,
      turns: snapshot.localTurns,
      running: activity?.roomId === room.id && activity.state === 'running'
    })
  }, [enabled, room, snapshot, snapshotStore])

  const [active, setActive] = useState(compute)

  useEffect(() => {
    setActive(compute())

    if (!enabled || !room) {
      return
    }

    return snapshotStore.$ephemeral.listen(() => {
      const next = compute()
      setActive(current => (current === next ? current : next))
    })
  }, [compute, enabled, room, snapshotStore])

  return active
}

/** Isolated leaf subscriber for cloud no-reply banner typing state so typing ticks never re-render `Conversation`. */
const ConversationNoReplyBanner = memo(function ConversationNoReplyBanner({
  agentPrincipal,
  assistantName,
  locale,
  message,
  onResend,
  readStatus,
  room,
  snapshot
}: {
  agentPrincipal: string
  assistantName: string
  locale: ReturnType<typeof useI18n>['locale']
  message: MatrixMessage | null
  onResend?: (body: string) => void
  readStatus?: ComponentProps<typeof MatrixNoReplyBanner>['readStatus']
  room: MatrixRoom
  snapshot: MatrixSnapshot
}) {
  const snapshotStore = useMatrixSnapshotStore()
  const ephemeral = useStore(snapshotStore.$ephemeral)

  const typing = ephemeral.roomId === room.id ? (ephemeral.typing as string[]) : snapshot.typing
  const activity = ephemeral.hermesActivity

  const agentTyping =
    room.assistant &&
    matrixAgentTyping({
      roomId: room.id,
      agentId: roomAgentUserId(snapshot, room),
      typing,
      turns: snapshot.localTurns,
      running: activity?.roomId === room.id && activity.state === 'running'
    })

  return (
    <MatrixNoReplyBanner
      agentPrincipal={agentPrincipal}
      assistantName={assistantName}
      locale={locale}
      message={message}
      onResend={onResend}
      readStatus={readStatus}
      typing={Boolean(agentTyping)}
    />
  )
})

/** Isolated leaf subscriber for transcript typing/working indicator + video consent card. */
const ConversationLoadingIndicator = memo(function ConversationLoadingIndicator({
  assistantName,
  companyAI,
  companyPresentation,
  conversationAgent,
  firstLearningProgress,
  firstRunHere,
  onWatchDesk,
  people,
  privateCosName,
  room,
  showTypingSenders,
  snapshot,
  videoConsentBridge,
  videoConsentOpen,
  onCloseVideoConsent,
  welcomePending,
  workingLine
}: {
  assistantName: string
  companyAI: ReturnType<typeof $companyAIStatuses.get>[string] | undefined
  companyPresentation: MatrixCompanyPresentationBinding | undefined
  conversationAgent: MatrixAgentView | undefined
  firstLearningProgress: MatrixSnapshot['firstRunProgress'] | undefined
  firstRunHere: boolean
  onCloseVideoConsent: () => void
  onWatchDesk?: () => void
  people: ReturnType<typeof useMatrixChatPeople>
  privateCosName: string
  room: MatrixRoom
  showTypingSenders: boolean
  snapshot: MatrixSnapshot
  videoConsentBridge: NonNullable<MatrixUiBridge['subscriptions']> | undefined
  videoConsentOpen: boolean
  welcomePending: boolean
  workingLine: MatrixMessage | undefined
}) {
  const snapshotStore = useMatrixSnapshotStore()
  const ephemeral = useStore(snapshotStore.$ephemeral)
  const chat = useChatCopy()
  const { locale, t } = useI18n()

  const liveTyping = ephemeral.roomId === room.id ? (ephemeral.typing as string[]) : snapshot.typing
  const liveRoomTyping = ephemeral.roomTyping[room.id] as string[] | undefined
  const activity = ephemeral.hermesActivity

  const agentTyping =
    room.assistant &&
    matrixAgentTyping({
      roomId: room.id,
      agentId: roomAgentUserId(snapshot, room),
      typing: liveTyping,
      turns: snapshot.localTurns,
      running: activity?.roomId === room.id && activity.state === 'running'
    })

  const typingUserIds: string[] = []

  const addTypingUser = (userId: string | undefined) => {
    if (userId && !typingUserIds.includes(userId)) {
      typingUserIds.push(userId)
    }
  }

  const roomWithLiveTyping =
    liveRoomTyping !== room.typing ? { ...room, typing: liveRoomTyping } : room

  const snapshotWithLiveTyping =
    liveTyping !== snapshot.typing ? { ...snapshot, typing: liveTyping } : snapshot

  for (const userId of roomTypingUsers(roomWithLiveTyping, snapshotWithLiveTyping)) {
    addTypingUser(userId)
  }

  const typingAgent = roomRosterAgent(snapshot, room) ?? conversationAgent
  const typingAgentId = typingAgent?.userId ?? snapshot.assistant?.userId

  if (agentTyping) {
    addTypingUser(typingAgentId ?? room.id)
  }

  if (workingLine) {
    addTypingUser(companyPresentation?.agentUserId ?? workingLine.sender ?? typingAgentId ?? room.id)
  }

  const typingParticipants = resolveMatrixTypingParticipants({
    assistantName:
      typingAgent && typingAgent !== conversationAgent
        ? matrixRosterAgentName(typingAgent, t.matrixShell.assistantName)
        : assistantName,
    boundCompanyAgentName: privateCosName,
    companyAI,
    companyPresentation,
    conversationAgent: typingAgent,
    defaultAssistantTitle: t.matrixShell.assistantName,
    people,
    room: roomWithLiveTyping,
    snapshot: snapshotWithLiveTyping,
    typingUserIds
  })

  const typingLabel = formatMatrixTypingLabel(
    typingParticipants.map(participant => participant.name),
    chat,
    locale
  )

  const working = firstLearningProgress ? (
    <MatrixFirstLearningTiles progress={firstLearningProgress} />
  ) : typingParticipants.length > 0 && !firstRunHere && !welcomePending ? (
    <MatrixTypingIndicator
      agentWorking={Boolean(agentTyping || workingLine)}
      flat={isTeamSpaceRoom(room)}
      label={typingLabel}
      line={workingLine}
      onWatch={agentTyping || workingLine ? (companyPresentation ? undefined : onWatchDesk) : undefined}
      participants={typingParticipants}
      showSenders={showTypingSenders}
      typing={Boolean(agentTyping)}
      watchAccessibleLabel={computerCopy[locale].watchLabel}
      watchLabel={computerCopy[locale].watch}
    />
  ) : null

  return (
    <>
      {working}
      {videoConsentOpen && videoConsentBridge && (
        <VideoConsentCard
          bridge={videoConsentBridge}
          onDismiss={onCloseVideoConsent}
          onSettled={onCloseVideoConsent}
        />
      )}
    </>
  )
})

/** Subscribes directly to `$composer` so `MatrixComposer` skips re-renders on unrelated snapshot churn. */
const MatrixComposerSliceHost = memo(function MatrixComposerSliceHost({
  assistantName,
  bind,
  blocked,
  cloudOnly,
  draftTarget,
  fail,
  fallbackRoom,
  onAppAction,
  onBotOutcome,
  onModelSettings,
  onSent,
  onStopDismissed,
  onSubscriptions
}: {
  assistantName: string
  bind?: (actions: MatrixComposerActions | null) => void
  blocked: boolean
  cloudOnly: boolean
  draftTarget?: MatrixDraftTarget
  fail: (cause?: unknown, source?: MatrixWindowFailureSource) => void
  fallbackRoom: MatrixRoom
  onAppAction?: (appId: string, routeId: string, startParam?: string) => void
  onBotOutcome?: (eventId: string, appId: string, outcome: AppBotOutcome) => void
  onModelSettings?: () => void
  onSent?: () => void
  onStopDismissed?: (eventIds: readonly string[]) => void
  onSubscriptions?: () => void
}) {
  const snapshotStore = useMatrixSnapshotStore()
  const rawComposerSnapshot = useStore(snapshotStore.$composer)
  const privateCosRecords = useStore($companyPrivateCos)

  const composerView = useMemo(
    () => snapshotForRoom(projectPrivateCosSnapshot(rawComposerSnapshot, privateCosRecords)),
    [privateCosRecords, rawComposerSnapshot]
  )

  const composerRoom = useMemo(
    () => composerView.rooms.find(value => value.id === fallbackRoom.id) ?? fallbackRoom,
    [composerView.rooms, fallbackRoom]
  )

  return (
    <MatrixComposer
      assistantName={assistantName}
      bind={bind}
      blocked={blocked}
      cloudOnly={cloudOnly}
      draftTarget={draftTarget}
      fail={fail}
      onAppAction={onAppAction}
      onBotOutcome={onBotOutcome}
      onModelSettings={onModelSettings}
      onSent={onSent}
      onStopDismissed={onStopDismissed}
      onSubscriptions={onSubscriptions}
      room={composerRoom}
      snapshot={composerView}
    />
  )
})

const Conversation = memo(function Conversation({
  blocked,
  cloudOnly,
  compact,
  fail,
  onClosePins,
  onCloseThreads,
  pinsOpen,
  snapshot,
  settled,
  threadView,
  onThreadViewChange,
  onModelSettings,
  onBackToAtum,
  onPlanSignIn,
  onOwnModel,
  onSubscriptions,
  onPreview,
  onWatchDesk,
  screenPrompt,
  onRestoreMessages,
  onReviewDevices,
  onCheckInSettings,
  onAppAction,
  onSent
}: {
  blocked: boolean
  cloudOnly: boolean
  compact: boolean
  fail: (cause?: unknown) => void
  onClosePins(): void
  onCloseThreads(): void
  pinsOpen: boolean
  snapshot: MatrixSnapshot
  settled: boolean
  threadView: MatrixThreadView | null
  onThreadViewChange(view: MatrixThreadView): void
  onModelSettings?: () => void
  /** Switches the default assistant back to Atum's model through native main. */
  onBackToAtum?: () => Promise<unknown> | void
  /** Opens the account-level ChatGPT recovery, independent of this assistant's backend. */
  onPlanSignIn?: () => void
  /** Opens Settings › Advanced › Subscriptions for the account-wide connections. */
  onSubscriptions?: () => void
  /** Settings › Advanced, where a model of the person's own is set up (out of Protons). */
  onOwnModel?: () => void
  onPreview: () => void
  /** The working line's Watch: opens the side panel on the agent's own tab (absent: no Watch). */
  onWatchDesk?: () => void
  /** 1-click Take control in chat, only while the agent explicitly waits on its computer for the owner. */
  screenPrompt?: {
    onTakeControl: () => void
  }
  onRestoreMessages?: () => void
  onReviewDevices?: (thisMac: boolean) => void
  /** The default assistant's card, where check-ins (and its pet) are changed. */
  onCheckInSettings?: () => void
  onAppAction?: (appId: string, routeId: string, startParam?: string) => void
  onSent?: () => void
}) {
  const copy = useMatrixCopy()
  const chat = useChatCopy()
  const appCopy = useAppCopy()
  const conversationCopy = useConversationCopy()
  const { locale, t } = useI18n()
  const formats = useTranscriptFormats(locale)
  const room = snapshot.rooms.find(value => value.id === snapshot.roomId)
  const appHistory = useAppBotHistory(snapshot, room)
  const selectedRoomId = room?.id
  const greetingGuard = useChatMemorySendGuard(selectedRoomId ?? '')
  const latestGreetingGuard = useRef(greetingGuard)
  latestGreetingGuard.current = greetingGuard
  const historyReveal = useStore($matrixHistoryReveal)
  const forwarding = useMatrixForwarding(snapshot)
  const rosterSearchCopy = useRosterSearchCopy()
  const accountKey = snapshot.identity ? `${snapshot.identity.userId}:${snapshot.identity.deviceId}` : 'signed-out'
  const historyMessagesRef = useRef(snapshot.messages)
  const historyThreadsRef = useRef(snapshot.threads ?? [])

  const historyProjectionCount =
    snapshot.messages.length + (snapshot.threads ?? []).reduce((count, thread) => count + 1 + thread.replies.length, 0)

  const historyMessageCountRef = useRef(historyProjectionCount)
  const failRef = useRef(fail)
  historyMessagesRef.current = snapshot.messages
  historyThreadsRef.current = snapshot.threads ?? []
  historyMessageCountRef.current = historyProjectionCount
  failRef.current = fail

  const loadEarlier = useCallback(async () => {
    if (!selectedRoomId) {
      return false
    }

    const before = historyMessageCountRef.current
    const [page, appHasMore] = await Promise.all([loadTimelineHistoryPage(selectedRoomId), appHistory.loadEarlier()])
    await waitForTimelineProjection(() => historyMessageCountRef.current, before)

    return page.hasMore || appHasMore
  }, [appHistory, selectedRoomId])

  // Company search and the pinned panel may name an event older than the selected room's initial
  // renderer window. Room scrollback feeds both the channel and thread projections, so one
  // bounded path can reveal either without a second transcript.
  useEffect(() => {
    if (!historyReveal?.owner) {
      return
    }

    if (historyReveal.accountKey !== accountKey) {
      clearExactMatrixHistoryReveal(historyReveal)

      return
    }

    if (historyReveal.roomId !== selectedRoomId) {
      if (historyReveal.owner === 'pinned') {clearExactMatrixHistoryReveal(historyReveal)}

      return
    }

    let cancelled = false
    let jumpFrame = 0

    const projected = () =>
      companyHistoryRevealProjected(historyReveal, historyMessagesRef.current, historyThreadsRef.current)

    const retire = (failed = false) => {
      if (cancelled) {
        return
      }

      clearExactMatrixHistoryReveal(historyReveal)

      if (failed && historyReveal.owner !== 'unread') {failRef.current(new Error(historyReveal.owner === 'pinned'
        ? 'matrix_pinned_message_unavailable' : 'matrix_company_search_result_unavailable'))}
    }

    const reveal = () => {
      let attempts = 0

      const tryJump = () => {
        if (cancelled) {
          return
        }

        const selector = historyReveal.threadRootId
          ? '[data-matrix-thread-transcript]'
          : '[data-matrix-channel-transcript]'

        const transcript = window.document.querySelector<HTMLElement>(selector)

        if (transcript && jumpToMessage(historyReveal.eventId, transcript)) {
          retire()

          return
        }

        if (++attempts >= 60) {
          retire(true)

          return
        }

        jumpFrame = requestAnimationFrame(tryJump)
      }

      jumpFrame = requestAnimationFrame(tryJump)
    }

    if (projected()) {
      reveal()

      return () => {
        cancelled = true
        cancelAnimationFrame(jumpFrame)
      }
    }

    if (historyReveal.owner === 'roster') {
      // Selection has already populated the SDK context. Give the renderer its normal
      // projection/jump window without starting a second, text-independent history walk.
      reveal()

      return () => {
        cancelled = true
        cancelAnimationFrame(jumpFrame)
      }
    }

    void (async () => {
      for (let page = 0; page < MATRIX_TIMELINE_SEARCH_PAGES && !cancelled; page++) {
        const before = historyMessageCountRef.current
        const result = await loadTimelineHistoryPage(historyReveal.roomId)
        await waitForTimelineProjection(() => historyMessageCountRef.current, before)

        if (cancelled) {
          return
        }

        if (projected()) {
          reveal()

          return
        }

        if (!result.hasMore) {
          retire(true)

          return
        }
      }

      retire(true)
    })().catch(() => retire(true))

    return () => {
      cancelled = true
      cancelAnimationFrame(jumpFrame)
    }
  }, [accountKey, historyReveal, selectedRoomId])
  const snapshotStore = useMatrixSnapshotStore()
  const prevProjectedRef = useRef<
    Map<
      string,
      {
        id: string
        role: 'user' | 'assistant'
        content: { type: 'text'; text: string }[]
        createdAt: Date
        metadata: { custom: MatrixEventMetadata }
      }
    >
  >(new Map())

  // Every "out of / low on Protons" here opens the same top-up as the Store and Settings.
  const snapshotRef = useRef(snapshot)
  snapshotRef.current = snapshot
  const topUp = useCallback(() => openMatrixTopUp(snapshotRef.current), [])
  const [composer, setComposerState] = useState<MatrixComposerActions | null>(null)
  const composerRef = useRef<MatrixComposerActions | null>(null)

  const setComposer = useCallback((next: MatrixComposerActions | null) => {
    composerRef.current = next
    setComposerState(next)
  }, [])

  // Files dragged from Finder anywhere over the chat (its transcript or its box) stage in the box.
  const chatDrop = useComposerFileDrop(composer)

  // Words another screen asked for in this chat's box (Drive's "Ask Atum about it"): taken once, here.
  const composerAsk = useStore($matrixComposerAsk)

  useEffect(() => {
    if (composerAsk && composer?.ready && composerAsk.roomId === selectedRoomId) {
      $matrixComposerAsk.set(null)
      const typed = composer.draft().trim()
      composer.edit(typed ? `${typed} ${composerAsk.text}` : composerAsk.text)
    }
  }, [composer, composerAsk, selectedRoomId])

  // One conversation per agent: a chat of the agent's that is no longer its main (0.20's move to
  // a plain room, or a change made on another device) gives way to the main, with what was typed
  // carried over. Left open, its sends would never go out: the agent answers only in its main.
  const mainInstead = conversationMainInstead(
    snapshot.rooms,
    snapshot.identity?.userId,
    snapshot.assistant?.userId,
    selectedRoomId
  )

  const movingToMain = useRef(false)

  useEffect(() => {
    if (!mainInstead || movingToMain.current) {
      return
    }

    movingToMain.current = true
    const draft = composerRef.current?.draft().trim()

    if (draft) {
      $matrixStoreDraft.set({ roomId: mainInstead, text: draft })
    }

    void runMatrixCommand({ kind: 'select', roomId: mainInstead }).catch(error => {
      // Still in this chat, whose box keeps the words: the main does not get a copy later.
      if ($matrixStoreDraft.get()?.roomId === mainInstead) {
        $matrixStoreDraft.set(null)
      }

      // Re-homing a superseded conversation is automatic reconciliation. The existing chat
      // remains usable, so record the cause without raising a window-wide failure band.
      reportMatrixWindowFailure('command.select-main', error, snapshot.state !== 'offline')
    })
  }, [mainInstead, snapshot.state])

  const [appBotOutcomes, setAppBotOutcomes] = useState<Readonly<Record<string, AppBotMessageOutcome>>>({})

  const recordAppBotOutcome = useCallback((eventId: string, appId: string, outcome: AppBotOutcome) => {
    setAppBotOutcomes(current => ({ ...current, [eventId]: { appId, outcome } }))
  }, [])

  const agentKey = [snapshot.assistant?.userId, ...(snapshot.agents ?? []).map(agent => agent.userId)].join('\n')

  // A private Chief of Staff room's bound agent: its agent-turns/1.6 working line and interim remarks
  // are drawn exactly as a personal agent's (company channels draw theirs in the thread panel).
  const privateCosRecordKey = room?.companyPrivateCos
    ? teamSpaceKey(teamSpaceAccountKey(snapshot.identity), room.companyPrivateCos.companyId)
    : ''

  const privateCosRecords = useStore($companyPrivateCos, { keys: [privateCosRecordKey] })

  const companyPresentation = useStableCompanyBinding(
    privateCosPresentationBinding(privateCosRecords[privateCosRecordKey], room)
  )

  const privateCosName = usePrivateCosName(teamSpaceAccountKey(snapshot.identity), room?.companyPrivateCos?.companyId)
  const companyRoomView = Boolean(room?.companyChannel) || isCompanyPrivateCosClaim(room)
  const companyTurns = companyTurnMemory(teamSpaceAccountKey(snapshot.identity))

  const admittedMessages = useMemo(
    () => (companyRoomView ? matrixAdmitCompanyPresentation(snapshot.messages, companyPresentation) : snapshot.messages),
    [companyPresentation, companyRoomView, snapshot.messages]
  )

  const companyNow = useCompanyLineClock(admittedMessages, companyTurns)

  const outgoing = useStore($outgoingEchoes)

  // Where the "New messages" line goes: the read marker, or in Team Space the room's unread count.
  const teamSpaceTranscript = Boolean(
    room && (room.roomType === MATRIX_COMPANY_CHANNEL_TYPE || isCompanyConversationRoom(room))
  )

  // Mattermost returns to a Mark as Unread point on every device. One older than the loaded window is
  // brought in by the same bounded scrollback that search and pins use, once per room visit.
  const unreadFromEventId = teamSpaceTranscript ? snapshot.unreadFromEventId : undefined
  const unreadFromRevealed = useRef<string | null>(null)
  const unreadFromRoomId = room?.id

  // A new visit (another room in between) or a cleared point tries again: a scrollback that failed or
  // was superseded last time must not be skipped on the next visit.
  useEffect(() => {
    unreadFromRevealed.current = null
  }, [unreadFromRoomId])

  useEffect(() => {
    if (!unreadFromEventId || !room) {
      unreadFromRevealed.current = null

      return
    }

    const key = `${room.id}\0${unreadFromEventId}`

    if (unreadFromRevealed.current === key || snapshot.messages.some(message => message.id === unreadFromEventId)) {
      return
    }

    unreadFromRevealed.current = key
    revealMatrixHistoryMessage(room.id, unreadFromEventId, 'unread', undefined, accountKey)
  }, [accountKey, room, snapshot.messages, unreadFromEventId])

  const firstUnreadId = matrixFirstUnreadMessageId(
    snapshot.messages,
    snapshot.readMarkerEventId,
    teamSpaceTranscript && room?.unread
      ? teamSpaceFirstUnreadMessageId(snapshot.messages, room.unreadNotifications ?? 1)
      : undefined,
    teamSpaceTranscript ? snapshot.unreadFromEventId : undefined
  )

  const [dismissedStopEvents, setDismissedStopEvents] = useState<readonly string[]>([])

  useEffect(() => {
    setDismissedStopEvents([])
  }, [accountKey, room?.id])

  const dismissedNoReplyIds = useMemo(() => {
    if (!dismissedStopEvents.length) {
      return undefined
    }

    const ids = new Set(dismissedStopEvents)

    for (const turn of snapshot.localTurns ?? []) {
      if (turn.questionEventId && ids.has(turn.questionEventId)) {
        ids.add(`local-q-${turn.turnId}`)
      }
    }

    for (const message of snapshot.messages) {
      if (message.turn && ids.has(message.id)) {
        ids.add(`local-q-${message.turn}`)
      }
    }

    return ids
  }, [dismissedStopEvents, snapshot.localTurns, snapshot.messages])

  const { messages, latestAnswerId, latestOwnId, latestOwnKey, matchedEchoes, unansweredMessage, workingLine, unfoldedMessages } = useMemo(() => {
    const sources = new Map(snapshot.messages.map(message => [message.id, message]))
    const agents = new Set(agentKey.split('\n').filter(Boolean))
    // The company agent's lines are read like a personal agent's; it never becomes an answerer here.
    const lineAgents = companyPresentation ? new Set([...agents, companyPresentation.agentUserId]) : agents
    const lineAgent = companyPresentation?.agentUserId ?? (room?.assistant ? snapshot.assistant?.userId : undefined)

    // A working line whose turn has ended shows nothing (agent-turns/1.4). The one still live
    // is drawn under the typing bubble, not as a transcript row of its own.
    // In a company room (a channel, a private Chief of Staff room) only the bound agent's 1.6 lines
    // and remarks carry agent-turns meaning; personal chats keep their own rules.
    // A company turn seen ended stays ended (`companyTurns`), and a company line expires by `companyNow`.
    const visible = matrixHideEndedTransientLines(admittedMessages, lineAgents, {
      memory: companyTurns,
      now: companyNow
    })

    const line = lineAgent ? matrixLiveWorkingLine(visible, lineAgents, lineAgent) : undefined

    // Only one line shows at a time: the live one goes under the typing bubble, and an older
    // live line a legacy build left behind does not become a second status row.
    // A fallback notice (agent-turns/1.7) is never a row: it marks the answer it replies to.
    // The Google switch line (S2) shows once, as one quiet line, and only from an agent.
    const transcriptMessages = matrixFoldSubscriptionFallbacks(
      visible.filter(message => !isMatrixTransientLine(message, lineAgents)),
      lineAgents
    )

    // Your message shows the moment you press Send, until its own transaction, local turn or event takes over.
    const merged = mergeLocalTurns(transcriptMessages, snapshot.localTurns, {
      human: snapshot.identity?.userId,
      assistant: snapshot.assistant?.userId
    })

    const echoes = pendingOutgoingEchoes(merged.map(({ message }) => message), outgoing, {
      accountUserId: snapshot.identity?.userId ?? '',
      roomId: snapshot.roomId ?? ''
    })

    const entries: MatrixTranscriptEntry[] = [...merged, ...echoes.pending.map(message => ({ message }))]

    // A question has its answer in view when a reply names it or carries its turn. A notice
    // (the assistant saying it held a reply) answers nothing: that message can still run.
    const answeredEvents = new Set(
      entries.flatMap(({ message }) => (!message.own && !message.notice && message.replyTo ? [message.replyTo] : []))
    )

    const answeredTurns = new Set(
      entries.flatMap(({ message }) => (!message.own && message.turn ? [message.turn] : []))
    )

    let lastQuestion: MatrixMessage | undefined
    let latest: string | undefined
    let latestOwn: string | undefined
    let latestOwnRender: string | undefined

    const nextProjectedMap = new Map<
      string,
      {
        id: string
        role: 'user' | 'assistant'
        content: { type: 'text'; text: string }[]
        createdAt: Date
        metadata: { custom: MatrixEventMetadata }
      }
    >()

    const projected = entries.map(({ message, local }, index) => {
      const previous = entries[index - 1]?.message
      const next = entries[index + 1]?.message
      // An interim remark (agent-turns/1.4) is a real message but never the answer to anything.
      const answer = !message.own && agents.has(message.sender) && !message.notice && !message.interim
      const replied = message.replyTo ? sources.get(message.replyTo) : undefined
      const question = answer ? (replied?.own ? replied : lastQuestion) : undefined

      const renderKey = matrixMessageRenderKey(message, outgoing)

      if (message.own) {
        lastQuestion = message

        if (!message.redacted) {
          latestOwn = message.id
          latestOwnRender = renderKey ?? message.id
        }
      }

      if (answer && !message.decryptionFailed && !message.attachment) {
        latest = message.id
      }

      const custom: MatrixEventMetadata = {
        matrix: message,
        ...(renderKey ? { renderKey } : {}),
        consecutiveReply: index > 0 && message.replyTo === entries[index - 1].message.id,
        // The read marker's line starts a new run, as a day line does.
        runStart: matrixRunBreak(previous, message, firstUnreadId),
        runEnd: !next || matrixRunBreak(message, next, firstUnreadId),
        // Team Space draws a day line where the calendar day changes (Slack's).
        dayStart: teamSpaceNewDay(previous?.timestamp, message.timestamp),
        answered:
          message.own &&
          (answeredEvents.has(message.id) || Boolean(message.turn && answeredTurns.has(message.turn))),
        ...(question ? { question } : {}),
        ...(local ? { local } : {}),
        ...(appBotOutcomes[message.id] ? { appBotOutcome: appBotOutcomes[message.id] } : {}),
        ...(replied ? { reply: replied } : {})
      }

      const priorEntry = prevProjectedRef.current.get(message.id)

      if (priorEntry && matrixEventMetadataEqual(priorEntry.metadata.custom, custom)) {
        nextProjectedMap.set(message.id, priorEntry)

        return priorEntry
      }

      const entry = {
        id: message.id,
        role: message.own ? ('user' as const) : ('assistant' as const),
        content: [{ type: 'text' as const, text: message.body }],
        createdAt: new Date(message.timestamp),
        metadata: {
          custom
        }
      }

      nextProjectedMap.set(message.id, entry)

      return entry
    })

    prevProjectedRef.current = nextProjectedMap

    const projectedHistory = appHistory.entries.map(entry => ({
      id: `app-history:${entry.id}`,
      role: entry.role === 'owner' ? ('user' as const) : ('assistant' as const),
      content: [{ type: 'text' as const, text: entry.text }],
      createdAt: new Date(entry.occurredAt),
      metadata: { custom: { appHistory: entry } }
    }))

    // A Team Space channel's joins and departures sit between its messages by time: rows of the
    // transcript, not messages (nothing answers them, previews them or counts them unread). Only a
    // channel the platform confirmed has them: main publishes a room's own unconfirmed claim as an
    // ordinary room, and an ordinary room never shows them.
    const projectedMembership = (room?.companyChannel ? (snapshot.membershipLines ?? []) : []).map(line => ({
      id: `membership:${line.id}`,
      role: 'assistant' as const,
      content: [{ type: 'text' as const, text: '' }],
      createdAt: new Date(line.timestamp),
      metadata: { custom: { membership: line } }
    }))

    const combined = [...projectedHistory, ...projectedMembership, ...projected].sort(
      (left, right) => left.createdAt.getTime() - right.createdAt.getTime() || left.id.localeCompare(right.id)
    )

    return {
      messages: combined,
      latestAnswerId: latest,
      latestOwnId: latestOwn,
      latestOwnKey: latestOwnRender,
      matchedEchoes: echoes.gone,
      workingLine: line,
      // Before the fold: the Work consent card reads the agent's `work_consent_required` notices.
      unfoldedMessages: visible,
      unansweredMessage: matrixUnansweredOwnerMessage(
        entries.filter(entry => entry.local?.view.state !== 'not_sent').map(entry => entry.message),
        agents,
        dismissedNoReplyIds
      )
    }
  }, [
    snapshot.messages,
    snapshot.membershipLines,
    snapshot.localTurns,
    snapshot.roomId,
    room?.assistant,
    room?.companyChannel,
    outgoing,
    snapshot.identity?.userId,
    snapshot.assistant?.userId,
    agentKey,
    appBotOutcomes,
    appHistory.entries,
    firstUnreadId,
    admittedMessages,
    companyNow,
    companyPresentation,
    companyTurns,
    dismissedNoReplyIds
  ])

  // A bot's reply buttons answer only its newest message on the live timeline: anything newer from
  // anyone else retires them, and historical search windows never reactivate an older button.
  const latestIncomingId = useMemo(
    () =>
      snapshot.historyFocused
        ? snapshot.latestIncomingMessageId
        : snapshot.latestIncomingMessageId ??
          snapshot.messages.findLast(message => !message.own && !message.redacted)?.id,
    [snapshot.historyFocused, snapshot.latestIncomingMessageId, snapshot.messages]
  )

  useEffect(() => dropOutgoingEchoes(matchedEchoes), [matchedEchoes])

  // The agent's video step needs the owner's one-time consent: the card sits under the working
  // line and outlives it, until allowed or put away (video-consent-ask.ts).
  const videoConsentAsk = useVideoConsentAsk(room?.id, workingLine)
  const videoConsentBridge = window.atumMatrix.subscriptions?.videoConsent ? window.atumMatrix.subscriptions : undefined

  // A Work plan could not be used for want of the account's one consent: one native card above the
  // box, in the owner's own assistant chat only, 1 click to allow (work-consent-ask.ts).
  const workConsentAsk = useWorkConsentAsk({
    room: room && snapshot.roomId === room.id ? room : null,
    ownerUserId: snapshot.identity?.userId,
    assistantUserId: matrixAssistantChatUserId(snapshot),
    messages: unfoldedMessages
  })

  // The first run: the assistant's generated greeting sits inside the welcome card (with Connections under it), not in the
  // transcript, until the person writes.
  const greetingReplyId = snapshot.firstRunGreetingReplyId

  const dialogueMessages = useMemo(
    () =>
      messages.filter(({ metadata }) => {
        const custom = metadata?.custom as MatrixRowMetadata | undefined

        return !custom || !('matrix' in custom) || !custom.matrix || isFirstRunDialogueMessage(custom.matrix)
      }),
    [messages]
  )

  const greetingInCard = Boolean(
    room && greetingReplyId && dialogueMessages.length === 1 && dialogueMessages[0]?.id === greetingReplyId && matrixFirstRunPlace(snapshot, room.id)
  )

  const transcriptMessages = useMemo(
    () => (greetingInCard ? messages.filter(message => message.id !== greetingReplyId) : messages),
    [greetingInCard, greetingReplyId, messages]
  )

  const emptyRoomEphemeralActive = useEmptyRoomEphemeralActive(
    snapshotStore,
    room,
    snapshot,
    transcriptMessages.length === 0
  )

  const transcript = useExternalStoreRuntime({
    messages: transcriptMessages,
    convertMessage: asThreadMessage,
    isRunning: false,
    isDisabled: true,
    onNew: async () => {}
  })

  const cloudAgent = room ? cloudRoomAgent(snapshot, room) : undefined
  const cloudAgentPrincipal = cloudAgent?.principal
  // A Google write card waiting on the owner is the agent's turn handed over: no "no reply" band.
  const [googleWriteWaiting, setGoogleWriteWaiting] = useState(false)

  const readServiceStatus = useCallback(() => {
    if (!cloudAgentPrincipal || !window.atumMatrix.cloudAgent) {
      return Promise.reject(new Error('matrix_service_status_unavailable'))
    }

    return window.atumMatrix.cloudAgent({ action: 'serviceStatus', principal: cloudAgentPrincipal })
  }, [cloudAgentPrincipal])

  // A company channel's record in the platform directory (its state, and what this person may do in it).
  const channelFacts = useCompanyChannelFacts(teamSpaceAccountKey(snapshot.identity), room)
  const captureCard = useCompanyBoardCapture(teamSpaceAccountKey(snapshot.identity), room)
  const companyStatuses = useStore($companyAIStatuses)
  const firstRunAsk = useStore($firstRunAsk)
  const firstRunListOpen = useStore($firstRunListOpen)
  const greetingSent = useStore($firstRunGreetingSent)
  // A first welcome request that failed to send counts as out, so its retry and quiet line follow (first-run-greeting-sender.tsx).
  const greetingFailed = useStore($firstRunGreetingFailed)
  const people = useMatrixChatPeople(snapshot.members, snapshot.identity?.userId)

  const companyAI = room?.companyChannel
    ? companyStatuses[companySpaceScope(teamSpaceAccountKey(snapshot.identity), room.companyChannel.companyId)]
    : undefined

  // A company channel's empty state offers to ask the bot by its canonical name.
  const channelBotName = useCompanyBotLabel(
    teamSpaceAccountKey(snapshot.identity),
    room?.companyChannel?.companyId,
    companyAI?.agent.displayName
  )

  // Stable callbacks & memoized context value for `ConversationActions` so `MatrixEventMessageBubble` skips re-renders.
  const agentUserIds = useMemo(() => agentKey.split('\n').filter(Boolean), [agentKey])
  const localeRef = useRef(locale)
  localeRef.current = locale
  const onThreadViewChangeRef = useRef(onThreadViewChange)
  onThreadViewChangeRef.current = onThreadViewChange
  const threadFilterRef = useRef(threadView?.filter ?? 'recent')
  threadFilterRef.current = threadView?.filter ?? 'recent'
  const forwardingOpenRef = useRef(forwarding.open)
  forwardingOpenRef.current = forwarding.open

  const openAppBotStable = useCallback(
    (appId: string) => openAppBotChat(snapshotRef.current, appId, localeRef.current, failRef.current),
    []
  )

  const citationSenderNameStable = useCallback((eventId: string) => {
    const current = snapshotRef.current
    const cited = current.messages.find(item => item.id === eventId)

    return cited && !cited.own
      ? current.members?.find(member => member.userId === cited.sender)?.name
      : undefined
  }, [])

  const forwardStable = useCallback(
    (message: MatrixMessage, sourceName: string) => forwardingOpenRef.current(message, sourceName),
    []
  )

  const roomIdForMemo = room?.id
  const showThreadsForMemo = Boolean(
    room &&
      room.membership === 'join' &&
      (room.roomType === MATRIX_COMPANY_CHANNEL_TYPE || isCompanyConversationRoom(room) || snapshot.threads !== undefined)
  )

  const openThreadStable = useMemo(
    () =>
      showThreadsForMemo && roomIdForMemo
        ? (rootId: string) =>
            onThreadViewChangeRef.current({ roomId: roomIdForMemo, filter: threadFilterRef.current, rootId })
        : undefined,
    [roomIdForMemo, showThreadsForMemo]
  )

  const composerDraftTarget = useMemo<MatrixDraftTarget | undefined>(
    () =>
      room &&
      (room.roomType === MATRIX_COMPANY_CHANNEL_TYPE ||
        isCompanyConversationRoom(room) ||
        matrixNotesSelfRoom(snapshot.notesSelf, room.id))
        ? { roomId: room.id }
        : undefined,
    [room, snapshot.notesSelf]
  )

  const resendFromBanner = useCallback((body: string) => composerRef.current?.resend(body), [])

  const assistantUserIdForMemo = matrixAssistantChatUserId(snapshot)
  const assistantEligibleForMemo = Boolean(room && isAssistantRoom(room, snapshot.identity?.userId, assistantUserIdForMemo))
  const conversationAgentForMemo = snapshot.agents?.find(agent => agent.userId === assistantUserIdForMemo)
  const defaultAssistantChatForMemo = Boolean(settled && assistantEligibleForMemo && conversationAgentForMemo?.isDefault)

  const assistantNameForMemo = conversationAgentForMemo
    ? matrixRosterAgentName(conversationAgentForMemo, t.matrixShell.assistantName)
    : t.matrixShell.assistantName

  const teamSpaceLayoutForMemo = room ? teamSpacePresentation(room, snapshot) : false
  const hermesForMemo = room ? roomAgentHermes(snapshot, room, assistantUserIdForMemo) : undefined
  const listeningForMemo = Boolean(
    room?.assistant &&
      snapshot.hermesListening?.state === 'listening' &&
      snapshot.hermesListening.roomId === room.id
  )
  const backupAvailableForMemo = matrixMessageBackupAvailable(snapshot.security)
  const accountKeyForMemo = teamSpaceAccountKey(snapshot.identity)

  const firstRunHereForMemo = Boolean(
    room?.assistant &&
      assistantEligibleForMemo &&
      (room.dialogue !== 'started' ||
        greetingSent.has(room.id) ||
        firstRunGreetingSent(room.id) ||
        greetingFailed.has(room.id) ||
        greetingInCard ||
        snapshot.messages.some(message => !isFirstRunDialogueMessage(message))) &&
      (dialogueMessages.length === 0 || greetingInCard) &&
      matrixFirstRunPlace(snapshot, room.id)
  )

  const firstRunTrackingHereForMemo = Boolean(
    firstRunHereForMemo ||
      (defaultAssistantChatForMemo &&
        snapshot.firstRunGreetingReplyId &&
        (snapshot.firstRunOpen === true || firstRunAsk.phase !== 'ask'))
  )

  const usesAtumFreeForMemo = accountUsesAtumFree(snapshot.agents)

  const firstRunConnectionsFacts = useMemo(
    () =>
      room
        ? {
            assistantName: assistantNameForMemo,
            googleAssistant: snapshot.googleAssistant,
            // While the account's welcome is still open, the first Connect admits first learning.
            learningOffered: snapshot.firstRunOpen === true,
            roomId: room.id,
            trackOpen: firstRunTrackingHereForMemo,
            usesAtumFree: usesAtumFreeForMemo
          }
        : undefined,
    [
      assistantNameForMemo,
      firstRunTrackingHereForMemo,
      room,
      snapshot.firstRunOpen,
      snapshot.googleAssistant,
      usesAtumFreeForMemo
    ]
  )

  const conversationActionsValue = useMemo(
    () =>
      room
        ? {
            formats,
            room,
            teamSpaceLayout: teamSpaceLayoutForMemo,
            offline: snapshot.state === 'offline',
            accountKey: accountKeyForMemo,
            captureCard,
            cloud: Boolean(cloudAgent),
            assistantUserId: assistantUserIdForMemo,
            ownerUserId: snapshot.identity?.userId,
            ownerDeviceId: snapshot.identity?.deviceId,
            members: snapshot.members,
            agents: snapshot.agents,
            appBots: snapshot.apps?.apps,
            threads: showThreadsForMemo ? snapshot.threads : undefined,
            savedMessages: snapshot.savedMessages,
            pinnedMessages: snapshot.pinnedMessages,
            openThread: openThreadStable,
            assistantName: assistantNameForMemo,
            fail,
            openAppBot: openAppBotStable,
            hermes: hermesForMemo,
            listening: listeningForMemo,
            recover: Boolean(snapshot.domainEnabled && snapshot.state === 'ready'),
            assistantEligible: assistantEligibleForMemo,
            topUp,
            agentUserIds,
            citationSenderName: citationSenderNameStable,
            composer,
            latestAnswerId,
            latestIncomingId,
            openAppRoute: onAppAction,
            firstRunGreetingReplyId: defaultAssistantChatForMemo ? snapshot.firstRunGreetingReplyId : undefined,
            firstRunConnections: defaultAssistantChatForMemo ? firstRunConnectionsFacts : undefined,
            latestOwnId,
            latestOwnKey,
            firstUnreadId,
            forward: forwardStable,
            restoreMessages: onRestoreMessages,
            backupAvailable: backupAvailableForMemo,
            reviewDevices: onReviewDevices
          }
        : null,
    [
      accountKeyForMemo,
      agentUserIds,
      assistantEligibleForMemo,
      assistantNameForMemo,
      assistantUserIdForMemo,
      backupAvailableForMemo,
      captureCard,
      citationSenderNameStable,
      cloudAgent,
      composer,
      defaultAssistantChatForMemo,
      fail,
      firstRunConnectionsFacts,
      firstUnreadId,
      formats,
      forwardStable,
      hermesForMemo,
      latestAnswerId,
      latestIncomingId,
      latestOwnId,
      latestOwnKey,
      listeningForMemo,
      onAppAction,
      onRestoreMessages,
      onReviewDevices,
      openAppBotStable,
      openThreadStable,
      room,
      showThreadsForMemo,
      snapshot.agents,
      snapshot.apps?.apps,
      snapshot.domainEnabled,
      snapshot.firstRunGreetingReplyId,
      snapshot.identity?.deviceId,
      snapshot.identity?.userId,
      snapshot.members,
      snapshot.pinnedMessages,
      snapshot.savedMessages,
      snapshot.state,
      snapshot.threads,
      teamSpaceLayoutForMemo,
      topUp
    ]
  )

  if (!room) {
    return <EmptyState className="m-auto p-8" description={copy.noRoomHelp} title={copy.noRoom} />
  }

  const channelArchived = channelFacts.archived
  const assistantUserId = assistantUserIdForMemo
  const assistantEligible = assistantEligibleForMemo
  const conversationAgent = conversationAgentForMemo
  const defaultAssistantChat = defaultAssistantChatForMemo

  // The new account's first chat: the assistant's welcome opens it, wherever the assistant answers.
  // The hidden greeting intent and the assistant's answer to it start the room's dialogue, but not the person's: the
  // welcome (now with the generated greeting) stays until they write (first-run-greeting.ts).
  const greetingStartedHere = greetingSent.has(room.id) || greetingFailed.has(room.id)
  const greetingSeedSent = greetingSent.has(room.id) || firstRunGreetingSent(room.id)
  const greetingStarted = greetingSeedSent || greetingFailed.has(room.id)

  const firstRunHere = Boolean(
    room.assistant &&
    assistantEligible &&
    (room.dialogue !== 'started' || greetingStarted || greetingInCard ||
      snapshot.messages.some(message => !isFirstRunDialogueMessage(message))) &&
    (dialogueMessages.length === 0 || greetingInCard) &&
    matrixFirstRunPlace(snapshot, room.id)
  )

  const greetingReply = greetingInCard ? snapshot.messages.find(message => message.id === greetingReplyId) : undefined

  // The hidden opening intent goes once, through the route the composer uses for this room: the local turn on this Mac,
  // else the ordinary Matrix send to the cloud-placed assistant (<FirstRunGreetingSender>, below).
  const startGreeting = !greetingStarted && dialogueMessages.length === 0

  const greetingLocal = Boolean(
    room.assistant && snapshot.assistantPath !== 'server' && snapshot.readiness && !snapshot.linkedDocument && !cloudRoomAgent(snapshot, room)
  )

  const greetingWaitingFor = greetingLocal
    ? snapshot.readiness?.phase === 'ready' ? 'nothing' : 'local-runtime'
    : window.atumMatrix.work ? 'cloud-plan' : 'nothing'

  // The route the composer uses for this room: the local turn on this Mac, else the ordinary Matrix send.
  const sendGreeting = (body: string) => {
    // FirstRunGreetingSender can wait for a model to become ready before invoking this callback.
    const guard = latestGreetingGuard.current

    const send = () => greetingLocal ? window.atumMatrix.sendTurn(room.id, body) : runMatrixCommand({ kind: 'send', roomId: room.id, body })

    if (guard.view.roomId !== room.id) {
      return Promise.reject(new Error('matrix_not_ready'))
    }

    if (!guard.requiresCheck()) {
      return send()
    }

    return guard.check().then(async outcome => {
      if (outcome !== 'release') {
        guard.dismiss()
        throw new Error('matrix_not_ready')
      }

      return send()
    })
  }

  const firstRunSkippedHere = Boolean(
    room.assistant &&
    assistantEligible &&
    conversationAgent?.isDefault &&
    (room.dialogue !== 'started' || greetingStartedHere || snapshot.messages.some(message => !isFirstRunDialogueMessage(message))) &&
    dialogueMessages.length === 0 &&
    snapshot.firstRunWelcome === 'dismissed'
  )

  const welcomePending = Boolean(
    ((firstRunHere && greetingStarted) || (firstRunSkippedHere && greetingStartedHere)) && !greetingReply
  )

  const welcomeSeed =
    firstRunHere || welcomePending
      ? firstRunGreetingSeed(snapshot.ownerLanguage ?? locale, snapshot.ownProfile?.displayName)
      : undefined

  const firstLearningProgress =
    defaultAssistantChat && !latestAnswerId && snapshot.firstRunProgress && Object.keys(snapshot.firstRunProgress).length
      ? snapshot.firstRunProgress
      : undefined

  const assistantName = conversationAgent
    ? matrixRosterAgentName(conversationAgent, t.matrixShell.assistantName)
    : t.matrixShell.assistantName

  const firstRunCard = (firstRunHere || firstRunSkippedHere) && (
    <MatrixFirstRunCard
      assistantName={assistantName}
      greeting={greetingReply?.body}
      greetingPending={welcomePending}
      key={`${snapshot.identity?.userId ?? ''}:${snapshot.identity?.deviceId ?? ''}:${room.id}`}
      resendGreeting={welcomeSeed ? () => sendFirstRunGreeting(room.id, welcomeSeed, sendGreeting, true) : undefined}
      roomId={room.id}
      skipped={firstRunSkippedHere}
      snapshot={snapshot}
    />
  )

  const firstRunAskOpenHere = Boolean(
    (firstRunHere || (defaultAssistantChat && snapshot.firstRunGreetingReplyId)) &&
    (snapshot.firstRunOpen === true || firstRunAsk.phase !== 'ask') &&
    firstRunAskOpen(firstRunAsk)
  )

  const firstRunNoticesHeld = firstRunHoldsNotices({
    firstRunHere,
    listOpen: firstRunListOpen,
    askOpen: firstRunAskOpenHere
  })

  const localAssistant = Boolean(
    room.assistant && !cloudAgent && snapshot.assistantPath !== 'server' && snapshot.readiness
  )

  const companyChannel = room.roomType === MATRIX_COMPANY_CHANNEL_TYPE
  const companyConversation = isCompanyConversationRoom(room)
  const teamSpaceRoom = companyChannel || companyConversation
  // Slack's layout also covers the bot DM and the company "You" notes; threads and lookups keep `teamSpaceRoom`.
  const teamSpaceLayout = teamSpaceLayoutForMemo
  const notesSelfKnownRoom = matrixNotesSelfKnownRoom(snapshot.notesSelf, room.id)
  const notesCopy = matrixTeamSpaceCopy(locale)
  const sidePanelOpen = Boolean(threadView || pinsOpen)
  const showTypingSenders = Boolean(teamSpaceLayout || (matrixRoomShowsSenders(room) && !room.companyPrivateCos))
  const showThreads = showThreadsForMemo

  const showLoadingIndicator =
    transcriptMessages.length > 0 ||
    Boolean(firstLearningProgress) ||
    Boolean(videoConsentAsk.asking && videoConsentBridge) ||
    Boolean(workingLine) ||
    (emptyRoomEphemeralActive && !firstRunHere && !welcomePending)

  return (
    <div
      className={`relative flex min-h-0 flex-1 flex-col ${sidePanelOpen && !compact ? ATUM_RIGHT_CARD_RESERVE : ''}`}
      data-pet-stage
      // Team Space's Slack layout (team-space/slack-layout.css): flat runs, edge to edge.
      data-team-space-layout={teamSpaceLayout || undefined}
    >
      {forwarding.dialog}
      {/* The chat column's drop frame: beside an open side panel it covers the chat only. */}
      <ComposerDropOverlay active={chatDrop.active} className={sidePanelOpen && !compact ? ATUM_RIGHT_CARD_RESERVE_END : undefined} />
      {/* At phone width the thread is the content view. Keep the covered channel out of
          keyboard and screen-reader navigation without changing the desktop split view. The drop zone sits here
          (events bubble through `display: contents`), so a drop on the thread panel stays the thread's. */}
      <div className="contents" data-matrix-drop-zone="chat" inert={(compact && sidePanelOpen) || undefined} {...chatDrop.handlers}>
        <AssistantRuntimeProvider runtime={transcript}>
          {cloudAgent && <MatrixCloudAccessBand agent={cloudAgent} />}
          <LinkedDocumentNotice room={room} snapshot={snapshot} />
          {cloudAgent && (
            <ConversationNoReplyBanner
              agentPrincipal={cloudAgent.principal}
              assistantName={assistantName}
              locale={locale}
              message={googleWriteWaiting ? null : unansweredMessage}
              onResend={composer?.ready ? resendFromBanner : undefined}
              readStatus={window.atumMatrix.cloudAgent ? readServiceStatus : undefined}
              room={room}
              snapshot={snapshot}
            />
          )}
          {room.membership !== 'join' && (
            <ConversationMembership onPartialFailure={fail} room={room} snapshot={snapshot} />
          )}
          {room.membership === 'join' && !notesSelfKnownRoom && (room.successor || room.predecessor) && (
            <RoomUpgradeBand key={room.id} room={room} snapshot={snapshot} />
          )}
          {snapshot.agentRoster?.state === 'ready' && room.assistant && room.membership === 'join' && !assistantEligible && (
            <NoticeBand tone="notice">{t.matrixShell.assistantHistoryOnly}</NoticeBand>
          )}
          {room.assistant && snapshot.domainEnabled && snapshot.linkedDocument && usableAgentRoom(room) && (
            <DocumentLink key={room.id} onPreview={onPreview} snapshot={snapshot} statusOnly />
          )}
          {/* The assistant still starting (the window opens with the person's chats), stopped
            or paused: said here, in its own chat, with the one action that helps. */}
          {snapshot.agentRoster?.state === 'ready' && localAssistant && (
            <MatrixLaunchNotice
              cloudOnly={cloudOnly}
              fail={fail}
              name={assistantName}
              onBackToAtum={onBackToAtum}
              onOwnModel={onOwnModel}
              onPlanSignIn={onPlanSignIn}
              snapshot={snapshot}
            />
          )}
          {room.assistant && (
            <>
              {/* On the local path the readiness banner speaks for these, in plain words. */}
              {!localAssistant && snapshot.hermes === 'unconfigured' && (
                <NoticeBand tone="notice">{matrixActionCopy[locale].hermesUnconfigured}</NoticeBand>
              )}
              {!localAssistant && snapshot.hermes === 'invalid' && (
                <NoticeBand tone="failure">{matrixActionCopy[locale].hermesInvalid}</NoticeBand>
              )}
              {!localAssistant && snapshot.hermes === 'unavailable' && (
                <NoticeBand tone="notice">{matrixActionCopy[locale].hermesUnavailable}</NoticeBand>
              )}
            </>
          )}
          <ConversationActions.Provider value={conversationActionsValue}>
            <div className="relative min-h-0 flex-1" data-matrix-channel-transcript ref={followTranscriptEnd}>
              {snapshot.historyFocused && (
                <Button className="absolute top-2 right-4 z-10" onClick={() => void runMatrixCommand({ kind: 'select', roomId: room.id }).catch(fail)}
                  size="sm" variant="outline">
                  {rosterSearchCopy.latest}
                </Button>
              )}
              {welcomeSeed && startGreeting && (
                <FirstRunGreetingSender
                  enrollmentPending={snapshot.firstRunWorkPending === true}
                  roomId={room.id}
                  seed={welcomeSeed}
                  send={sendGreeting}
                  waitingFor={greetingWaitingFor}
                />
              )}
              {appHistory.loading && appHistory.entries.length === 0 && (
                <p className="px-4 py-2 text-xs text-(--atum-ink-muted)" role="status">
                  {appCopy.loading}
                </p>
              )}
              {appHistory.ready && appHistory.error !== null && (
                <NoticeBand className="mx-4 mt-2" role="status" tone="notice">
                  {appCopy.historyUnavailable}
                  <Button onClick={() => void appHistory.retry()} size="sm" variant="text">
                    {appCopy.retry}
                  </Button>
                </NoticeBand>
              )}
              <MatrixVirtualizedTranscript
                clampToComposer={false}
                components={TRANSCRIPT_MESSAGE_COMPONENTS}
                dockClearance
                emptyPlaceholder={
                  // The Founder chat opens on the founder's own words, drawn by the app. A new
                  // person's first chat with their assistant opens on its first message (golden
                  // path §3), not the greeting and starters.
                  firstRunHere || firstRunSkippedHere ? undefined : isFounderRoom(snapshot, room.id) ? (
                    <FounderIntroCard />
                  ) : notesSelfKnownRoom ? (
                    <p className="self-center justify-self-center text-(--atum-ink-muted)">{notesCopy.personalNotes}</p>
                  ) : companyChannel ? (
                    <CompanyChannelEmptyState
                      accountKey={teamSpaceAccountKey(snapshot.identity)}
                      assistant={channelBotName}
                      assistantEnabled={companyAI ? companyAIAvailability(companyAI) === 'ready' : false}
                      onAsk={prompt => composer?.edit(prompt)}
                      room={room}
                    />
                  ) : room.assistant ? (
                    <AssistantGreeting
                      brand={Boolean(conversationAgent?.isDefault ?? !snapshot.agents?.length)}
                      id={room.agentPrincipal ?? room.id}
                      name={conversationAgent ? assistantName : room.name}
                      // An empty chat offers a first step: each fills the box, nothing is sent.
                      starters={
                        assistantEligible && composer?.ready
                          ? chat.starters.map(starter => ({
                              ...starter,
                              onPick: () => composer.edit(starter.text)
                            }))
                          : undefined
                      }
                    />
                  ) : (
                    <p className="self-center justify-self-center text-(--atum-ink-muted)">{copy.empty}</p>
                  )
                }
                hasEarlierAppHistory={Boolean(appHistory.hasMore && appHistory.nextCursor)}
                // A channel's history opens on its intro once nothing older is left to load.
                leading={
                  firstRunHere || firstRunSkippedHere ? firstRunCard : companyChannel && snapshot.historyStart && snapshot.roomId === room.id ? (
                    <ChannelIntroFor accountKey={teamSpaceAccountKey(snapshot.identity)} room={room} />
                  ) : room.companyPrivateCos && isCompanyPrivateCosClaim(room) && snapshot.historyStart && snapshot.roomId === room.id ? (
                    // The company bot's private chat opens on its client-drawn intro (C-05 – C-07), never a posted welcome.
                    <CompanyBotDmIntro accountKey={teamSpaceAccountKey(snapshot.identity)} companyId={room.companyPrivateCos.companyId} />
                  ) : defaultAssistantChat && snapshot.historyStart && snapshot.roomId === room.id && !snapshot.firstRunGreetingReplyId && firstRunConnectionsFacts ? (
                    // The primary assistant's Connections stay at the start of its chat once it has messages (owner 11-27).
                    <FirstRunConnections {...firstRunConnectionsFacts} />
                  ) : undefined
                }
                loadEarlier={loadEarlier}
                loadingIndicator={
                  showLoadingIndicator ? (
                    <ConversationLoadingIndicator
                      assistantName={assistantName}
                      companyAI={companyAI}
                      companyPresentation={companyPresentation}
                      conversationAgent={conversationAgent}
                      firstLearningProgress={firstLearningProgress}
                      firstRunHere={firstRunHere}
                      onCloseVideoConsent={videoConsentAsk.close}
                      onWatchDesk={onWatchDesk}
                      people={people}
                      privateCosName={privateCosName}
                      room={room}
                      showTypingSenders={showTypingSenders}
                      snapshot={snapshot}
                      videoConsentBridge={videoConsentBridge}
                      videoConsentOpen={videoConsentAsk.asking}
                      welcomePending={welcomePending}
                      workingLine={workingLine}
                    />
                  ) : undefined
                }
                revealMessageId={
                  historyReveal?.roomId === room.id
                    ? historyReveal.eventId
                    : !room.assistant && !room.appBot
                      ? firstUnreadId
                      : undefined
                }
                sessionKey={room.id}
              />
            </div>
          </ConversationActions.Provider>
        </AssistantRuntimeProvider>
        {/* Everything under the transcript floats over the column's foot: the transcript scrolls behind the
          composer's glass, and the dock reports its height so the last message clears it. */}
        <ComposerDock className={sidePanelOpen && !compact ? ATUM_RIGHT_CARD_RESERVE_END : undefined}>
          {/* The assistant's questions and approvals wait here, above the box the person is
            looking at, in the transcript's column (launch night). */}
          {!companyChannel && !companyConversation && !notesSelfKnownRoom && (
            <HermesPrompts fail={fail} placement="inline" snapshot={snapshot} />
          )}
          {!companyChannel &&
            !companyConversation &&
            !notesSelfKnownRoom &&
            screenPrompt && (() => {
              const screenCopy = matrixAgentScreenText(locale)

              return (
                <div
                  className="mx-auto flex w-full max-w-(--composer-width) items-center gap-(--ak-s2) rounded-(--ak-r-lg) border border-(--ak-line) bg-(--ak-fill-quiet) px-(--ak-s3) py-(--ak-s2)"
                  data-matrix-agent-screen-prompt="waiting"
                  role="status"
                >
                  <span
                    aria-hidden
                    className="ak-dot atum-screen-dot"
                    data-waiting
                  />
                  <span className="min-w-0 flex-1 truncate [font:var(--ak-t-callout)] font-medium text-(--ak-ink)">
                    {screenCopy.agentWaiting(assistantName)}
                  </span>
                  <button
                    className="ak-btn ak-btn--sm ak-btn--primary shrink-0"
                    data-matrix-agent-screen-prompt-action
                    onClick={screenPrompt.onTakeControl}
                    type="button"
                  >
                    {screenCopy.takeOver}
                  </button>
                </div>
              )
            })()}
          {defaultAssistantChat && room.membership === 'join' && (
            <MatrixCheckInsNotice
              // The first mention waits until the assistant is up, has spoken in this chat, and first-run onboarding has settled.
              introReady={
                !blocked &&
                !firstRunNoticesHeld &&
                !firstRunSkippedHere &&
                snapshot.roomId === room.id &&
                snapshot.messages.some(message => !message.own && message.sender === snapshot.assistant?.userId)
              }
              onOpenSettings={onCheckInSettings}
              snapshot={snapshot}
            />
          )}
          {room.membership === 'join' && (
            <>
              {/* An archived channel's banner is the composer's own, in place of its box. */}
              {!channelArchived && snapshot.canSend === false && (
                <NoticeBand tone="notice">{conversationCopy.cannotSend}</NoticeBand>
              )}
              {(defaultAssistantChat || firstRunHere) && <MatrixFolderAccessRecovery snapshot={snapshot} />}
              {/* The owner's pending Google writes for this agent chat, read from Shell's list (never
                from the room) and refreshed on this chat's activity. */}
              {(room.assistant || cloudAgent) && (
                <MatrixGoogleWriteProposals
                  activity={snapshot.messages.at(-1)?.id}
                  key={room.id}
                  onWaiting={setGoogleWriteWaiting}
                  roomId={room.id}
                />
              )}
              {/* Cloud assistants read this Mac's sources: said once, above the box, never in the way.
                The first-run Connections list says it for a new account, so this waits until that list is answered. */}
              {room.assistant && !firstRunNoticesHeld && snapshot.identity && (
                <MatrixMacSourcesNotice scope={`${snapshot.identity.userId}:${snapshot.identity.deviceId}`} />
              )}
              {workConsentAsk.asking && workConsentAsk.ask && (
                <WorkConsentCard
                  ask={workConsentAsk.ask}
                  error={workConsentAsk.error}
                  onAllow={() => void workConsentAsk.allow()}
                  onDismiss={workConsentAsk.dismiss}
                  phase={workConsentAsk.phase}
                />
              )}
              <MatrixComposerSliceHost
                assistantName={assistantName}
                bind={setComposer}
                blocked={blocked}
                cloudOnly={cloudOnly}
                draftTarget={composerDraftTarget}
                fail={fail}
                fallbackRoom={room}
                key={`${snapshot.identity?.userId ?? ''}:${snapshot.identity?.deviceId ?? ''}:${room.id}`}
                onAppAction={onAppAction}
                onBotOutcome={recordAppBotOutcome}
                onModelSettings={onModelSettings}
                onSent={onSent}
                onStopDismissed={setDismissedStopEvents}
                onSubscriptions={onSubscriptions}
              />
            </>
          )}
        </ComposerDock>
      </div>
      {showThreads && threadView && (
        <MatrixThreadPanel
          assistantName={assistantName}
          blocked={blocked}
          cloudOnly={cloudOnly}
          compact={compact}
          fail={fail}
          onChange={onThreadViewChange}
          onClose={onCloseThreads}
          onSubscriptions={onSubscriptions}
          room={room}
          snapshot={snapshot}
          view={threadView}
        />
      )}
      {snapshot.pinnedMessages && pinsOpen && (
        <PinnedMessagesPanel
          compact={compact}
          nameOf={userId => userId === snapshot.identity?.userId
            ? t.dm.you
            : snapshot.members?.find(member => member.userId === userId)?.name ?? userId}
          onClose={onClosePins}
          onJump={(eventId, threadRootId) => {
            if (threadRootId) {
              onThreadViewChange({ roomId: room.id, filter: threadView?.filter ?? 'recent', rootId: threadRootId })
            } else if (threadView) {

              onCloseThreads()
            }

            onClosePins()

            revealMatrixHistoryMessage(room.id, eventId, 'pinned', threadRootId, accountKey)
          }}
          pinned={snapshot.pinnedMessages}
        />
      )}
    </div>
  )
})

/**
 * Your assistant's reply settings for one chat (launch night): one switch — reply here to
 * what is sent from your other devices while Atum is open — with the document link, and the
 * rare paths (fifteen minutes only, reconnecting) folded under Advanced. Listening recovers
 * by itself (0.20): nothing about it ever shows in the chat, and here only a quiet line when
 * this Mac keeps handing the assistant over (lease-handover.ts) or could not save a Stop.
 */
function AssistantReplySettings({
  fail,
  onOpenChange,
  onPreview,
  open,
  snapshot
}: {
  fail(cause?: unknown): void
  onOpenChange(open: boolean): void
  onPreview(): void
  open: boolean
  snapshot: MatrixSnapshot
}) {
  const { t, locale } = useI18n()
  const copy = matrixActionCopy[locale]
  const chat = useChatCopy()
  const room = snapshot.rooms.find(value => value.id === snapshot.roomId)
  const [controlsPending, setControlsPending] = useState(false)
  const [switching, setSwitching] = useState(false)
  const [advanced, setAdvanced] = useState(false)

  if (!room) {
    return null
  }

  const eligible = isAssistantRoom(room, snapshot.identity?.userId, snapshot.assistant?.userId)
  const watch = snapshot.hermesListening?.roomId === room.id ? snapshot.hermesListening : undefined
  const listening = watch?.state === 'listening' || (watch?.mode === 'continuous' && watch.state === 'paused')
  const agent = snapshot.agents?.find(value => value.userId === snapshot.assistant?.userId)
  const name = agent ? matrixRosterAgentName(agent, t.matrixShell.assistantName) : t.matrixShell.assistantName

  const canListen =
    eligible && snapshot.state === 'ready' && snapshot.hermes === 'ready' && !snapshot.linkedDocument && !listening

  const toggle = (on: boolean) => {
    setSwitching(true)

    const request = on
      ? window.atumMatrix.setContinuousListening(room.id, true, locale)
      : watch?.mode === 'continuous'
        ? window.atumMatrix.setContinuousListening(room.id, false, locale)
        : window.atumMatrix.stopListeningHermes(room.id)

    void request.catch(fail).finally(() => setSwitching(false))
  }

  return (
    <Dialog
      onOpenChange={value => {
        if (!controlsPending) {
          onOpenChange(value)
        }
      }}
      open={open}
    >
      <DialogContent
        aria-describedby={undefined}
        className="atum-sheet max-h-[80vh] max-w-md overflow-y-auto"
        data-matrix-assistant-options
        onOpenAutoFocus={focusDialogField}
        showCloseButton={false}
      >
        <MatrixDialogHeader title={chat.replySettingsTitle} />
        <section className="flex flex-col gap-4 text-sm">
          <label className="flex items-start gap-3">
            <span className="min-w-0 flex-1">
              <span className="block font-medium text-(--atum-ink)">{chat.replyHere}</span>
              <span className="mt-0.5 block text-xs text-(--atum-ink-muted)">{chat.replyHereHelp(name)}</span>
            </span>
            <Switch
              aria-label={chat.replyHere}
              checked={listening}
              className="mt-0.5"
              disabled={switching || (!listening && !canListen) || snapshot.hermes === 'running'}
              onCheckedChange={toggle}
            />
          </label>
          {/* This chat's watch is the switch. A Stop the disk could not keep is pressed again here. */}
          {watch?.state === 'paused' && watch.reason === 'storage' && (
            <p className="text-xs text-(--atum-ink-muted)" data-matrix-reply-note="storage">
              {copy.listeningPausedStorage}
            </p>
          )}
          {agent?.answeringTrouble === 'handover' && (
            <p className="text-xs text-(--atum-ink-muted)" data-matrix-reply-note="handover">
              {chat.replyHandover(name)}
            </p>
          )}
          {snapshot.domainEnabled && usableAgentRoom(room) && (
            <DocumentLink
              className="-ms-2 px-0 py-0"
              disabled={controlsPending}
              onPendingChange={setControlsPending}
              onPreview={onPreview}
              snapshot={snapshot}
            />
          )}
          <div>
            <button
              aria-expanded={advanced}
              className="flex items-center gap-1 text-(length:--atum-t-caption) font-medium text-(--atum-ink-muted) hover:text-(--atum-ink)"
              onClick={() => setAdvanced(value => !value)}
              type="button"
            >
              <ChevronRight
                aria-hidden
                className={`size-3.5 transition-transform motion-reduce:transition-none ${advanced ? 'rotate-90' : ''}`}
              />
              {chat.advanced}
            </button>
            {advanced && (
              <div className="mt-2 flex flex-wrap gap-2 ps-[1.125rem]">
                <Button
                  disabled={!canListen}
                  onClick={() => void window.atumMatrix.listenHermes(room.id, locale).catch(fail)}
                  size="sm"
                  variant="secondary"
                >
                  {chat.listenBriefly}
                </Button>
                <Button
                  disabled={!eligible || snapshot.state !== 'ready' || snapshot.hermes === 'running'}
                  onClick={() => void window.atumMatrix.connectHermes(room.id).catch(fail)}
                  size="sm"
                  variant="secondary"
                >
                  {chat.reconnect}
                </Button>
              </div>
            )}
          </div>
          <span className="sr-only">{copy.keepListeningHelp}</span>
        </section>
      </DialogContent>
    </Dialog>
  )
}

/**
 * The open chat's header actions (launch night): a group's people, then one conversation
 * menu for every kind of chat. No text buttons; nothing when there is nothing to offer.
 */
function ConversationHeaderActions({
  appearance,
  cloudOnly,
  currentLook,
  fail,
  lookPickerRequest,
  onLookPreview,
  onPins,
  onPreview,
  search,
  onThreads,
  pinsOpen,
  threadsOpen,
  snapshot
}: {
  appearance: 'light' | 'dark'
  cloudOnly: boolean
  currentLook: LookRoomAccountData
  fail(cause?: unknown): void
  /** Bumped by the app panel's Background row for this chat: opens this header's own picker. */
  lookPickerRequest?: number
  onLookPreview(look: LookRoomAccountData): void
  onPins?: () => void
  onPreview(): void
  search?: ReactNode
  onThreads?: () => void
  pinsOpen?: boolean
  threadsOpen?: boolean
  snapshot: MatrixSnapshot
}) {
  const { locale, t } = useI18n()
  const chat = useChatCopy()
  const threadCopy = matrixThreadCopy(locale)
  const room = snapshot.rooms.find(value => value.id === snapshot.roomId)
  const [members, setMembers] = useState(false)
  const [replySettings, setReplySettings] = useState(false)
  const [lookPicker, setLookPicker] = useState(false)
  // A request made before this header mounted (another chat) is never replayed here.
  const handledLookRequest = useRef(lookPickerRequest)

  useEffect(() => {
    if (lookPickerRequest !== undefined && lookPickerRequest !== handledLookRequest.current) {
      handledLookRequest.current = lookPickerRequest
      setLookPicker(true)
    }
  }, [lookPickerRequest])

  const roomChannel = useCompanyChannelFacts(teamSpaceAccountKey(snapshot.identity), room).channel

  if (!room || room.membership !== 'join') {
    return null
  }

  if (matrixNotesSelfRoom(snapshot.notesSelf, room.id)) {
    return <>{search}</>
  }

  const eligible = Boolean(
    room.assistant && isAssistantRoom(room, snapshot.identity?.userId, snapshot.assistant?.userId)
  )

  // A converted group DM is the private channel its directory names (the same room, Team Space Wave 1).
  const convertedChannel = Boolean(roomChannel) && isCompanyConversationRoom(room)
  // A company channel is the company's room: its own menu and roster, never the personal chat's.
  const companyChannel = isCompanyRoom(room) || convertedChannel
  // A company DM or group DM is the company's room too: its own menu (add people, hide), never the personal chat's.
  const companyConversation = isCompanyConversationRoom(room) && !convertedChannel
  // The company's private Chief of Staff chat: the company's menu (notifications, background), never the personal chat's.
  const privateCos = isCompanyPrivateCosClaim(room)
  // People, not an assistant's private chat; a group, not a chat with one person.
  const group = !room.assistant && !room.direct && !companyChannel && !companyConversation && !privateCos

  return (
    <>
      {!companyChannel && search}
      {/* Human calls (MatrixRTC D3): nothing unless calls are on and D1 judged this room eligible. */}
      {!room.assistant && !companyChannel && !companyConversation && !privateCos && <CallHeaderControls roomId={room.id} />}
      {/* Per-chat memory pause (REQ-AGENT-INCOGNITO-01): v1 covers the owner's personal assistant rooms only. */}
      {eligible && <ChatMemoryHeaderControl roomId={room.id} />}
      {/* The header's right is the page's (Atum Kit): pins show while something is pinned (an
          open panel keeps its button), and threads while one has unread replies (they are always
          in "…" too). */}
      {onPins &&
        ((snapshot.pinnedMessages?.entries.length ?? 0) > 0 || pinsOpen) && (
        <PinnedMessagesButton
          count={snapshot.pinnedMessages?.entries.length ?? 0}
          onClick={onPins}
          open={Boolean(pinsOpen)}
        />
      )}
      {onThreads && (threadsOpen || (snapshot.threads ?? []).some(thread => thread.unread)) && (
        <Tip label={threadsOpen ? threadCopy.closeThreads : threadCopy.openThreads}>
          <button
            aria-expanded={threadsOpen}
            aria-label={threadsOpen ? threadCopy.closeThreads : threadCopy.openThreads}
            className="atum-icon-btn relative size-7"
            data-matrix-threads-button
            onClick={onThreads}
            type="button"
          >
            <Messages aria-hidden className="size-4" />
            {(snapshot.threads ?? []).some(thread => thread.unread) && (
              <span
                aria-label={threadCopy.unread}
                className="absolute top-0 right-0 size-2 rounded-full bg-(--atum-accent)"
              />
            )}
          </button>
        </Tip>
      )}
      {!companyChannel && !privateCos && groupAssistantRecipients(room, snapshot).length > 0 && (
        <GroupRoomSettings room={room} snapshot={snapshot} />
      )}
      {companyChannel && <MatrixCompanyMembersButton snapshot={snapshot} />}
      {companyChannel && search}
      {group && <MatrixMembersButton onOpen={() => setMembers(true)} snapshot={snapshot} />}
      {group && <MatrixMembers onOpenChange={setMembers} open={members} room={room} snapshot={snapshot} />}
      {companyChannel ? (
        <MatrixCompanyChannelMenu
          fail={fail}
          onBackground={() => setLookPicker(true)}
          onThreads={onThreads}
          room={room}
          snapshot={snapshot}
          title={matrixChatTitle(room, { locale, untitled: t.atum.roster.untitledChat, chatOn: chat.chatOn })}
        />
      ) : companyConversation ? (
        <ConversationMenu
          accountKey={teamSpaceAccountKey(snapshot.identity)}
          fail={fail}
          onBackground={() => setLookPicker(true)}
          room={room}
        />
      ) : privateCos ? (
        <PrivateCosMenu fail={fail} onBackground={() => setLookPicker(true)} room={room} />
      ) : (
        <MatrixChatMenu
          fail={fail}
          onBackground={() => setLookPicker(true)}
          onMembers={group ? () => setMembers(true) : undefined}
          onReplySettings={
            eligible && matrixAssistantReplySettingsShown(cloudOnly) ? () => setReplySettings(true) : undefined
          }
          room={room}
          snapshot={snapshot}
          title={matrixChatTitle(room, { locale, untitled: t.atum.roster.untitledChat, chatOn: chat.chatOn })}
        />
      )}
      {eligible && matrixAssistantReplySettingsShown(cloudOnly) && (
        <AssistantReplySettings
          fail={fail}
          onOpenChange={setReplySettings}
          onPreview={onPreview}
          open={replySettings}
          snapshot={snapshot}
        />
      )}
      <ChatLookPicker
        appearance={appearance}
        current={currentLook}
        onOpenChange={setLookPicker}
        onPreview={onLookPreview}
        open={lookPicker}
        room={room}
        snapshot={snapshot}
      />
    </>
  )
}

function useWindowFacts() {
  const [facts, setFacts] = useState(initialWindowFacts)
  useEffect(() => {
    let live = true

    const unsubscribe = window.atumMatrix.subscribeWindow(value => {
      if (live) {
        setFacts(value)
      }
    })

    void window.atumMatrix
      .windowFacts()
      .then(value => {
        if (live) {
          setFacts(value)
        }
      })
      .catch(() => {})

    return () => {
      live = false
      unsubscribe()
    }
  }, [])

  return facts
}

/**
 * An app room's side panel needs 360 px beside a readable chat. Where the split cannot hold both
 * (a wide-enough window with the roster showing), the panel opens as the compact drawer instead.
 */
function useAppPanelCramped(active: boolean, sidebarShowing: boolean) {
  const [cramped, setCramped] = useState(false)

  useEffect(() => {
    const update = () =>
      setCramped(
        active &&
          appPanelCramped(window.innerWidth - ATUM_DESTINATION_RAIL_WIDTH - (sidebarShowing ? ATUM_ROSTER_WIDTH : 0))
      )

    update()
    window.addEventListener('resize', update)

    return () => window.removeEventListener('resize', update)
  }, [active, sidebarShowing])

  return active && cramped
}

function useCompact() {
  const [compact, setCompact] = useState(() => window.innerWidth < ATUM_COMPACT_BREAKPOINT_PX)
  useEffect(() => {
    const resize = () => setCompact(window.innerWidth < ATUM_COMPACT_BREAKPOINT_PX)
    window.addEventListener('resize', resize)

    return () => window.removeEventListener('resize', resize)
  }, [])

  return compact
}

function MatrixAuthGate({
  error,
  fail,
  clearError,
  snapshot
}: {
  error: boolean
  fail: () => void
  clearError: () => void
  snapshot: MatrixSnapshot
}) {
  const { locale } = useI18n()
  // Whether a way in was chosen in this window: an error after it is that sign-in failing,
  // said by the way that was tried (sign-in.tsx).
  const [attempted, setAttempted] = useState(false)

  // An account saved here that can't be opened is never offered the ways in.
  if (matrixAccountUnavailable(snapshot)) {
    return (
      <MatrixAccountUnavailable
        onRetry={() => {
          clearError()

          return window.atumMatrix.retry().catch(fail)
        }}
        onSignOut={() => window.atumMatrix.signOut().catch(fail)}
        snapshot={snapshot}
      />
    )
  }

  // A new install opens straight here, in the Mac's language (the footer switches it).
  return (
        <MatrixSignIn
          attempted={attempted}
          browser={snapshot.signInBrowser}
          cleanupRequired={snapshot.agentCleanupRequired}
          email={snapshot.signInMethods?.email}
          error={snapshot.error}
          failed={error}
          onCancel={() => {
            setAttempted(false)
            void window.atumMatrix.cancelSignIn().catch(fail)
          }}
          onSignIn={method => {
            clearError()
            setAttempted(true)
            // An install's first sign-in carries the window's language, as the owner's language.
            const language = firstSignInLanguage(locale)
            void (language ? window.atumMatrix.signIn(method, language) : window.atumMatrix.signIn(method)).catch(fail)
          }}
          returned={snapshot.signInReturned}
          state={snapshot.state}
        />
  )
}

interface CreatedAssistantRoom {
  ownerId: string
  agentId: string
  roomId: string
}

const MatrixRoster = memo(function MatrixRoster({
  assistantOpening,
  cloudOnly,
  compact,
  createdAssistantRoomId,
  facts,
  fail,
  onAssistantOpeningChange,
  onCloseDrawer,
  onCreatedAssistantRoomIdChange,
  onConversationCreated,
  onAppInfo,
  onEditAgent,
  onNavigate,
  onOpenDiscover,
  onOpenSettings,
  onSearchThread,
  onToggle,
  newMessageRef,
  openRef,
  personalContactsActive = true,
  snapshot,
  titleBarAction
}: {
  assistantOpening: string | null
  cloudOnly: boolean
  compact: boolean
  createdAssistantRoomId: CreatedAssistantRoom | null
  facts: MatrixWindowFacts
  fail: (cause?: unknown, source?: MatrixWindowFailureSource) => void
  onAssistantOpeningChange(value: string | null): void
  /** Shuts the compact drawer. Going to a chat only ever shuts it: ⌘N, the palette and a
   * nudge reach the same paths while it is already shut, where a toggle would open it. */
  onCloseDrawer(): void
  onCreatedAssistantRoomIdChange(value: CreatedAssistantRoom | null): void
  onConversationCreated(): void
  /** An official app's read-only card (its row's "Info"). */
  onAppInfo?(app: AppDescriptor): void
  onEditAgent?(agent: MatrixAgentView, focus?: 'name'): void
  onNavigate(): void
  /** The chats' last row, Discover (REQ-CHATS-DISCOVER-FOOTER-01): the rail's own Discover. Absent while that place
   * is not open to the person (coming soon, update required or hidden), so the row never leads somewhere closed. */
  onOpenDiscover?(): void
  /** The foot's gear (layout r2 E: Chat = Add friends + ⚙). */
  onOpenSettings?(): void
  onSearchThread(roomId: string, threadRootId: string): void
  onToggle: () => void
  /** The roster's own way to open (or start) an assistant's chat, for ⌘N and the palette. */
  openRef?: MutableRefObject<((fresh?: boolean, agentId?: string, roomId?: string) => Promise<void>) | null>
  /** ⌘N and the palette's New message open the same start sheet as the roster's "+". */
  newMessageRef?: MutableRefObject<(() => void) | null>
  /** Personal Chats surface is active; false on Work, Team Space, Drive, Store, or a Store app. */
  personalContactsActive?: boolean
  snapshot: MatrixSnapshot
  /** The title bar's bell, while this column leads the window's row. */
  titleBarAction?: ReactNode
}) {
  const copy = useMatrixCopy()
  const { locale, t } = useI18n()
  // MatrixAccountView is keyed by identity: presentation state never survives
  // sign-out or an account switch, and typing never writes Matrix navigation.
  const [query, setQuery] = useState('')
  const [searchScope, setSearchScope] = useState<MatrixRosterSearchScope>('plain')
  const searchCopy = useRosterSearchCopy()

  // The filter beside the search, kept per account (roster-filter.ts). One with nothing left to
  // show reads as All, so the roster never goes blank under it.
  const rosterFilters = useMemo(
    () => availableMatrixRosterFilters(projectMatrixRoster(snapshot), snapshot.identity?.userId),
    [snapshot]
  )

  const savedRosterFilters = useStore($matrixRosterFilterByAccount)
  const appFaceUsers = useStore($matrixAppFaceUsers)

  const rosterFilter = effectiveMatrixRosterFilter(
    matrixRememberedRosterFilter(snapshot.identity?.userId, savedRosterFilters),
    rosterFilters
  )

  const knownHandles = useMatrixHandles(snapshot.identity?.userId)
  const [creating, setCreating] = useState<MatrixRosterCreation | null>(null)
  const createCopy = useRosterCreateCopy()
  // The roster lists the apps kept here (Discover lives in the rail, G1-17f): one row per
  // official bot, carrying its chat (roster-model.ts). Opening one waits for the one before.
  // The start menu opens an app the same way its row does (app-bots/use-open-app.ts).
  const { openApp, openingApp } = useOpenApp(snapshot, locale, fail)
  // A cloud-only default (the first sign-up assistant) never runs local setup: no local
  // identity or setup state is expected, so it is never asked to set up on this Mac.
  const primaryAgent = snapshot.agents?.find(agent => agent.isDefault)

  const localSetupRequired = snapshot.agentRoster?.state === 'ready' &&
    (!primaryAgent || matrixAgentNeedsLocalSetup(primaryAgent, cloudOnly))

  const { activeSearch, companyNames, coverage, files, globalPeople, globalSearching, hits, matchingChats,
    resetSearch, searchableRooms, visibleHit } = useRosterSearch(snapshot, query, searchScope)

  const changeSearchScope = (scope: MatrixRosterSearchScope) => {
    if (scope === searchScope) {return}

    resetSearch(scope)
    setSearchScope(scope)
    setQuery('')
  }

  const clearQuery = () => {
    resetSearch(searchScope)
    setQuery('')
  }

  const eligibleRooms = snapshot.rooms.filter(room =>
    isAssistantRoom(room, snapshot.identity?.userId, snapshot.assistant?.userId)
  )

  const assistantRoom = rosterConversationRoom(
    eligibleRooms,
    snapshot.roomId,
    resolveProjectedConversation(eligibleRooms, snapshot.identity?.userId, snapshot.assistant?.userId).main
  )

  const openAssistantRef = useRef<() => Promise<void>>(async () => {})
  const landed = useRef(false)
  const sawStartup = useRef(false)
  // The launch covers the window only until the person's chats are ready (startup-screen.tsx);
  // the assistant may still be getting ready in its own chat after that.
  const gating = matrixStartupBlocking(snapshot)
  const assistantStarting = snapshot.readiness?.phase === 'starting' || snapshot.readiness?.phase === 'blocked'

  if (snapshot.startup || gating || assistantStarting) {
    sawStartup.current = true
  }

  const closeDrawer = () => {
    if (compact) {
      onCloseDrawer()
    }
  }

  const openGlobalPerson = async (userId: string) => {
    const existing = directRoomWith(snapshot, userId)
    const roomId = existing?.id ?? await runMatrixCommand({ kind: 'create', name: '', invite: [userId], direct: true })

    if (typeof roomId !== 'string' || !roomId) {
      throw new Error('matrix_direct_room_missing')
    }

    await runMatrixCommand({ kind: 'select', roomId })
    onNavigate()
    closeDrawer()
  }

  const openGlobalEvent = async (result: MatrixRosterHit) => {
    const room = searchableRooms.get(result.roomId)

    if (!room || !visibleHit(result) || !snapshot.identity) {
      throw new Error('matrix_roster_search_result_unavailable')
    }

    if ('companyId' in result) {
      const opened = await window.atumMatrix.companies?.open?.({
        companyId: result.companyId, channelId: result.channelId, roomId: result.roomId, eventId: result.eventId,
        ...(result.threadRootId ? { threadRootId: result.threadRootId } : {})
      })

      if (!opened?.ok) {throw new Error('matrix_company_search_unavailable')}
    }

    const isFile = 'file' in result && result.file

    const threadRootId = isFile
      ? (isTeamSpaceRoom(room) ? result.threadRootId : undefined)
      : await runMatrixCommand({ kind: 'selectSearchEvent', scope: searchScope,
        roomId: result.roomId, eventId: result.eventId, threadRootId: result.threadRootId })

    const targetThread = typeof threadRootId === 'string' ? threadRootId : undefined

    if (targetThread) {onSearchThread(result.roomId, targetThread)}

    revealMatrixHistoryMessage(result.roomId, result.eventId, isFile ? 'company' : 'roster',
      targetThread, teamSpaceAccountKey(snapshot.identity))
    clearQuery()
    onNavigate()
    closeDrawer()
  }

  const openAssistant = async (fresh = false, agentId?: string, preferredRoomId?: string) => {
    agentId = assistantTarget(snapshot, agentId, preferredRoomId)

    if (!agentId || !snapshot.identity || assistantOpening) {
      return
    }

    onNavigate()
    onAssistantOpeningChange(agentId)
    closeDrawer()
    let failureSource: MatrixWindowFailureSource = 'command.select'

    try {
      const agent = snapshot.agents?.find(value => value.userId === agentId)
      // `connectHermes` joins and verifies a local agent host. A cloud-only agent has no such
      // host on this Mac; main deliberately refuses that call before Matrix I/O.
      const connectsHere = agent?.answering !== 'cloud' || agent.macRole === 'answering'
      const agentRooms = snapshot.rooms.filter(room => isAssistantRoom(room, snapshot.identity?.userId, agentId))
      const agentResolution = resolveProjectedConversation(agentRooms, snapshot.identity.userId, agentId)
      const agentRoom = rosterConversationRoom(agentRooms, snapshot.roomId, agentResolution.main)

      const pendingRoomId =
        createdAssistantRoomId?.ownerId === snapshot.identity.userId && createdAssistantRoomId.agentId === agentId
          ? createdAssistantRoomId.roomId
          : null

      // A chat holding unread messages comes first: that is where the nudge points. Before
      // the one-conversation feature is enabled, preserve the existing fresh-chat behaviour.
      const preferred = agentRooms.find(room => room.id === preferredRoomId)?.id

      const signupRoom = !fresh && agent?.isDefault && !connectsHere
        ? matrixManagedFirstRunRoom(snapshot)
        : undefined

      const existingRoomId =
        fresh && agentResolution.source === 'legacy' ? undefined : (preferred ?? signupRoom ?? pendingRoomId ?? agentRoom?.id)

      if (existingRoomId) {
        await runMatrixCommand({ kind: 'select', roomId: existingRoomId })

        if (connectsHere) {
          // This is maintenance after the chat is already open. Its failure belongs in main.log
          // and the chat's own readiness state, never in the window failure band.
          void window.atumMatrix.connectHermes(existingRoomId).catch(error => {
            reportMatrixWindowFailure('connectHermes', error, snapshot.state !== 'offline')
          })
        }
      } else {
        failureSource = 'command.create'

        const roomId = await runMatrixCommand({
          kind: 'create',
          name: '',
          invite: [agentId],
          direct: true
        })

        if (typeof roomId !== 'string' || !roomId) {
          throw new Error('matrix_assistant_room_missing')
        }

        onCreatedAssistantRoomIdChange({
          ownerId: snapshot.identity.userId,
          agentId,
          roomId
        })

        if (connectsHere) {
          // A newly created local room is not usable until its agent joins; this remains the
          // person's foreground operation and therefore keeps the typed failure path.
          failureSource = 'connectHermes'
          await window.atumMatrix.connectHermes(roomId)
        }
      }

      onCreatedAssistantRoomIdChange(null)
    } catch (error) {
      fail(error, failureSource)
    } finally {
      onAssistantOpeningChange(null)
    }
  }

  openAssistantRef.current = () => openAssistant()

  if (openRef) {
    openRef.current = openAssistant
  }

  // One sheet answers "who do you want to talk to?": the "+", ⌘N and the palette's New
  // message all open it. Picking an assistant there opens its one conversation (Plan 7); a
  // group is made from its New group (Plan 1), so making one is never hidden.
  if (newMessageRef) {
    newMessageRef.current = () => setCreating({ kind: 'start' })
  }

  const assistantRoomId = assistantRoom?.id
  // Main restored a place at launch (the last chat, the Store or an app), or the person picked one.
  const placed = Boolean(snapshot.roomId || snapshot.destination)
  // Land on the primary after launch once per window, while the compact drawer stays closed.
  useEffect(() => {
    if (landed.current || !sawStartup.current || snapshot.state !== 'ready' || gating || (!snapshot.assistant && primaryAgent?.answering !== 'cloud')) {
      return
    }

    // A launch that ended somewhere has landed there. Left armed, the landing fired the first
    // time the person went where no chat is selected (the Store) and pulled them back to Trợ lý.
    if (placed) {
      landed.current = true

      return
    }

    if (compact) {
      return
    }

    // The window owns managed signup selection, including waiting for Matrix to join the room.
    if (matrixManagedFirstRunRoom(snapshot) !== undefined || matrixChatRoomToOpen(snapshot) === null) {
      return
    }

    const lastChat = matrixRememberedChat(snapshot)

    if (lastChat) {
      landed.current = true
      void runMatrixCommand({ kind: 'select', roomId: lastChat }).catch(() => {})

      return
    }

    // Let a first managed signup use its own joined room before opening a fallback.
    // The shell and its Connections remain available while the room catches up.
    if (
      primaryAgent?.answering === 'cloud' && primaryAgent.macRole !== 'answering' &&
      primaryAgent.managedSignupRoomId !== undefined && snapshot.firstRunMarker === 'unseen' &&
      (snapshot.firstRunWelcome === 'unseen' || snapshot.firstRunWelcome === 'open') &&
      !snapshot.rooms.some(room => room.id === primaryAgent.managedSignupRoomId &&
        isAssistantRoom(room, snapshot.identity?.userId, primaryAgent.userId))
    ) {
      return
    }

    if (snapshot.startup || assistantStarting) {
      if (assistantRoomId) {
        landed.current = true
        void runMatrixCommand({ kind: 'select', roomId: assistantRoomId }).catch(() => {})
      }

      return
    }

    landed.current = true
    void openAssistantRef.current()
  }, [
    assistantRoomId,
    assistantStarting,
    compact,
    gating,
    placed,
    primaryAgent,
    snapshot,
    snapshot.assistant,
    snapshot.startup,
    snapshot.state
  ])

  // People can be found by @name here (the alias directory is reachable): New's Add contacts and the foot's.
  const canAddContacts = Boolean(snapshot.domainEnabled && window.atumMatrix?.aliases)

  return (
    <aside
      className="atum-sidebar relative flex h-full w-(--atum-l-roster) shrink-0 flex-col overflow-hidden [-webkit-app-region:no-drag]"
      data-atum-drawer={compact ? 'true' : undefined}
      data-atum-roster
    >
      <div
        className="flex h-(--atum-l-header) shrink-0 items-center px-3 [-webkit-app-region:drag]"
        data-atum-roster-header
      >
        <AtumWindowControlsSurface
          onToggleSidebar={onToggle}
          reserveLights={!facts.isFullscreen && Boolean(facts.windowButtonPosition)}
          sidebarLabel={t.atum.chat.closeSidebar}
        />
        {/* The bell sits where New was; New is the plus beside the search (owner, 2026-11-13). */}
        <span className="flex-1" />
        {titleBarAction}
      </div>
      <MatrixPanelSearchRow data-atum-search-actions>
        <MatrixPanelSearch
          label={t.atum.roster.search}
          onValueChange={setQuery}
          placeholder={searchScope === 'device' ? searchCopy.privatePlaceholder : t.atum.roster.searchPlaceholder}
          searchFilter={
            <MatrixRosterFilterButton
              available={rosterFilters}
              onSearchScopeChange={changeSearchScope}
              onValueChange={filter => {
                if (snapshot.identity?.userId) {
                  rememberMatrixRosterFilter(snapshot.identity.userId, filter)
                }
              }}
              searchScope={searchScope}
              value={rosterFilter}
            />
          }
          value={query}
        />
        {/* Search (its filter inside) and New, nothing else: the other controls sit in the foot (owner 2026-12-14). */}
        <MatrixStartChatButton
          canFindPeople={canAddContacts}
          disabled={snapshot.state !== 'ready'}
          onCreate={kind => setCreating({ kind })}
        />
      </MatrixPanelSearchRow>
      <MatrixRosterCreate
        creating={creating}
        onConversationCreated={onConversationCreated}
        onCreatingChange={setCreating}
        openAgentChat={agent => void openAssistant(false, agent.userId)}
        openApp={app => {
          onNavigate()
          closeDrawer()
          openApp(app)
        }}
        openAssistant={() => void openAssistant(false)}
        selectRoom={roomId => {
          onNavigate()
          closeDrawer()
          void runMatrixCommand({ kind: 'select', roomId }).catch(fail)
        }}
        snapshot={snapshot}
      />
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
        {(activeSearch || searchScope === 'device') && (
          <div className="grid gap-1 pb-2" data-matrix-global-search-results>
            {globalSearching && <p className="px-2 py-1 text-xs text-(--atum-ink-muted)" role="status">{t.atum.roster.searching}</p>}
            <MatrixRosterMessageResults companyNames={companyNames} hits={hits}
              onOpen={hit => void openGlobalEvent(hit).catch(fail)} query={query.trim()} rooms={searchableRooms} scope={searchScope} />
            {globalPeople.length > 0 && <section aria-label={t.atum.roster.people}>
              <h3 className="ak-section px-2 pt-2">{t.atum.roster.people}</h3>
              {globalPeople.map(person => <button aria-label={person.name}
                className="atum-row flex min-h-11 w-full items-center gap-2.5 px-2 py-1 text-left"
                key={person.userId} onClick={() => void openGlobalPerson(person.userId).catch(fail)} type="button">
                <AtumAssistantAvatar className="size-(--atum-avatar-md) rounded-full text-xs" face={matrixAvatarFace(person.userId, appFaceUsers)} id={person.userId} name={person.name} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-(length:--atum-t-control) text-(--atum-ink)">{person.name}</span>
                  <PersonHandleLine handle={person.handle ?? knownHandles[person.userId]} name={person.name} />
                </span>
              </button>)}
            </section>}
            {matchingChats.length > 0 && <section aria-label={t.atum.roster.channels}>
              <h3 className="ak-section px-2 pt-2">{t.atum.roster.channels}</h3>
              {matchingChats.map(channel => <button className="atum-row flex min-h-10 w-full items-center gap-2.5 px-2 text-left"
                key={channel.id} onClick={() => { void runMatrixCommand({ kind: 'select', roomId: channel.id }).then(() => {onNavigate(); closeDrawer()}, fail) }} type="button">
                <AtumAssistantAvatar className="size-5 rounded-full text-[9px]" id={channel.id} name={channel.name} />
                <span className="truncate text-(--atum-ink)">{channel.title || channel.name}</span>
              </button>)}
            </section>}
            {files.length > 0 && <section aria-label={t.atum.roster.files}>
              <h3 className="ak-section px-2 pt-2">{t.atum.roster.files}</h3>
              {files.map(result => <button className="atum-row flex min-h-11 w-full items-start gap-2.5 px-2 py-1.5 text-left"
                key={result.eventId} onClick={() => void openGlobalEvent(result).catch(fail)} type="button">
                <Files className="mt-0.5 size-4 text-(--atum-ink-muted)" />
                <span className="min-w-0"><span className="block truncate text-xs text-(--atum-ink-muted)">{result.channelName}</span>
                  <span className="line-clamp-2 block text-sm text-(--atum-ink)">{result.file?.name ?? result.snippet}</span></span>
              </button>)}
            </section>}
            {searchScope === 'device' && activeSearch && snapshot.state === 'ready' && !globalSearching && !hits.length && (
              <EmptyState className="min-h-32 px-3 text-(--atum-ink)" description={t.atum.roster.emptySearchHint}
                title={t.atum.roster.emptySearch} />
            )}
          </div>
        )}
        {!activeSearch && localSetupRequired &&
          (!snapshot.assistant ||
            snapshot.assistantSetup === 'failed' ||
            snapshot.assistantSetup === 'action_required') &&
          snapshot.domainEnabled &&
          snapshot.state === 'ready' && <AssistantSetupCard state={snapshot.assistantSetup} />}
        {(searchScope === 'plain' || !activeSearch) && <MatrixRosterConversations
          // New assistant is the last row of the Assistants (owner, 2026-11-27).
          agentActions={matrixCanCreateAssistant(snapshot) ? (
            <NewAssistantButton disabled={snapshot.state !== 'ready'} onClick={() => setCreating({ kind: 'assistant' })} />
          ) : undefined}
          assistantOpening={Boolean(assistantOpening)}
          cloudOnly={cloudOnly}
          externalResultCount={hits.length + files.length + globalPeople.length + matchingChats.length}
          externalSearching={globalSearching}
          fail={fail}
          filter={rosterFilter}
          onAppInfo={onAppInfo}
          onCacheRoster={
            window.atumMatrix?.cacheRoster
              ? rows =>
                  window.atumMatrix.cacheRoster!(rows).then(
                    (result): MatrixCacheRosterResult => ({
                      saved: Boolean(result && typeof result === 'object' && result.saved === true)
                    })
                  )
              : undefined
          }
          onEditAgent={onEditAgent}
          onOpen={() => {
            onNavigate()
            closeDrawer()
          }}
          onOpenApp={app => {
            onNavigate()
            closeDrawer()
            openApp(app)
          }}
          openAgentChat={agent => openAssistant(false, agent.userId)}
          openAssistant={(fresh, roomId) => openAssistant(fresh, undefined, roomId)}
          openingApp={openingApp}
          query={searchScope === 'plain' ? query : ''}
          snapshot={snapshot}
        >
          {/* Discover is the last row of the chats, as New assistant is of the Assistants (owner, 2026-12-14); like
              it, the row stands down while searching or filtering. */}
          {onOpenDiscover && <DiscoverRosterButton onClick={() => {
            closeDrawer()
            onOpenDiscover()
          }} />}
        </MatrixRosterConversations>}
        {activeSearch && !globalSearching && <p aria-live="polite" className="px-2 py-1 text-xs text-(--atum-ink-muted)">
          {coverage.filter(Boolean).join(' · ')}
        </p>}
      </div>
      {/* The left panel's foot (layout r2 E; owner 2026-12-14): Contacts and Add contacts as icons on the left, Chat
          preferences (Settings › Screens › Chat) anchored bottom-right. Contacts renders nothing while the feature is
          off or outside Personal Chats. */}
      {(onOpenSettings || personalContactsActive || canAddContacts) && (
        <div className="atum-panel-foot" data-atum-roster-foot>
          <PersonalContactsButton
            active={personalContactsActive}
            disabled={snapshot.state !== 'ready'}
            onConversationCreated={onConversationCreated}
            onOpenRoom={roomId => {
              onNavigate()
              closeDrawer()
              void runMatrixCommand({ kind: 'select', roomId }).catch(fail)
            }}
            snapshot={snapshot}
          />
          {canAddContacts && (
            <Tip label={createCopy.addFriendTitle}>
              <button
                aria-label={createCopy.addFriendTitle}
                className="ak-iconbtn shrink-0 disabled:opacity-45"
                data-atum-roster-add-contacts=""
                data-icon-only
                disabled={snapshot.state !== 'ready'}
                onClick={() => setCreating({ kind: 'friend' })}
                type="button"
              >
                <UserPlus aria-hidden className="ak-icon" />
              </button>
            </Tip>
          )}
          {onOpenSettings && (
            <MatrixScreenPreferencesButton data-atum-roster-settings label={t.atum.nav.settings} onOpen={onOpenSettings} />
          )}
        </div>
      )}
      {compact && <span className="sr-only">{copy.title}</span>}
    </aside>
  )
})

/** Subscribes directly to `$roster` so `MatrixRoster` skips re-renders on unrelated snapshot updates. */
const MatrixRosterSliceHost = memo(function MatrixRosterSliceHost(
  props: Omit<ComponentProps<typeof MatrixRoster>, 'snapshot'>
) {
  const snapshotStore = useMatrixSnapshotStore()
  const rawRosterSnapshot = useStore(snapshotStore.$roster)
  const privateCosRecords = useStore($companyPrivateCos)

  const rosterSnapshot = useMemo(
    () => projectPrivateCosSnapshot(rawRosterSnapshot, privateCosRecords),
    [privateCosRecords, rawRosterSnapshot]
  )

  return <MatrixRoster {...props} snapshot={rosterSnapshot} />
})

/** Subscribes directly to `$openRoom` so `Conversation` skips re-renders on unrelated rooms, presence, or typing. */
const ConversationSliceHost = memo(function ConversationSliceHost(
  props: Omit<ComponentProps<typeof Conversation>, 'snapshot'>
) {
  const snapshotStore = useMatrixSnapshotStore()
  const rawOpenRoomSnapshot = useStore(snapshotStore.$openRoom)
  const privateCosRecords = useStore($companyPrivateCos)

  const openRoomView = useMemo(
    () => snapshotForRoom(projectPrivateCosSnapshot(rawOpenRoomSnapshot, privateCosRecords)),
    [privateCosRecords, rawOpenRoomSnapshot]
  )

  return <Conversation {...props} snapshot={openRoomView} />
})

/** Subscribes to `$openRoom` for header chat search without forcing `MatrixAccountView` to subscribe to typing. */
const MatrixChatSearchHost = memo(function MatrixChatSearchHost({
  openRef,
  roomId
}: {
  openRef: MutableRefObject<(() => void) | null>
  roomId: string
}) {
  const snapshotStore = useMatrixSnapshotStore()
  const openRoom = useStore(snapshotStore.$openRoom)

  return <MatrixChatSearch messages={openRoom.messages} openRef={openRef} roomId={roomId} />
})

/** Subscribes to `$snapshot` only while the cold-start screen is mounted. */
const MatrixStartupScreenHost = memo(function MatrixStartupScreenHost({ onDone }: { onDone: () => void }) {
  const snapshotStore = useMatrixSnapshotStore()
  const snapshot = useStore(snapshotStore.$snapshot)

  return <MatrixStartupScreen onDone={onDone} snapshot={snapshot} />
})

/**
 * Watches only whether the specified desk-eligible agent is typing in the active room so
 * `MatrixAccountView` does not re-render on presence or unrelated typing ticks.
 */
function useAgentScreenTyping(
  snapshotStore: MatrixSnapshotStore,
  roomId: string | undefined,
  agentUserId: string | undefined
): boolean {
  const compute = useCallback(() => {
    if (!roomId || !agentUserId) {
      return false
    }

    const ephemeral = snapshotStore.$ephemeral.get()

    if (ephemeral.roomId !== roomId) {
      return false
    }

    return ephemeral.typing.includes(agentUserId)
  }, [agentUserId, roomId, snapshotStore])

  const [typing, setTyping] = useState(compute)

  useEffect(() => {
    setTyping(compute())

    if (!roomId || !agentUserId) {
      return
    }

    return snapshotStore.$ephemeral.listen(() => {
      const next = compute()
      setTyping(current => (current === next ? current : next))
    })
  }, [agentUserId, compute, roomId, snapshotStore])

  return typing
}

/**
 * The company invitations waiting for the signed-in person, read from their own directory on sign-in, when the
 * window comes to the front and every few minutes, so one shows on the rail without Team space being open. An
 * account switch or sign-out drops what was read for the account before (`invite-inbox.ts`).
 */
function usePendingCompanyInvites(snapshot: MatrixSnapshot) {
  const ready = snapshot.state === 'ready'
  const accountKey = snapshot.identity ? teamSpaceAccountKey(snapshot.identity) : undefined
  const inbox = useStore($companyInviteInbox)

  useEffect(() => {
    setCompanyInviteInboxAccount(accountKey)
  }, [accountKey])

  useEffect(() => {
    const bridge = window.atumMatrix.companies

    if (!ready || !accountKey || !bridge) {
      return
    }

    // One read at a time, five minutes apart while healthy, backing off after failures (`invite-inbox.ts`).
    const polling = startCompanyInviteInboxPolling(bridge, accountKey)
    const onFocus = () => polling.nudge()
    window.addEventListener('focus', onFocus)

    return () => {
      polling.stop()
      window.removeEventListener('focus', onFocus)
    }
  }, [accountKey, ready])

  return accountKey ? pendingCompanyInvitations(inbox, accountKey) : []
}

export function MatrixApp({
  children,
  cloudOnly = AGENT_HOMES_CLOUD_ONLY
}: {
  children?: ReactNode
  cloudOnly?: boolean
} = {}) {
  useMatrixMessageLinkBridge()
  useMatrixInviteLinkBridge()
  const [snapshotStore] = useState(() => createMatrixSnapshotStore(initial))
  const rawReceivedRef = useRef(initial)
  // A name just given on the assistant card shows everywhere before the snapshot confirms it.
  const nameOverrides = useStore($assistantNameOverrides)
  const snapshot = useStore(snapshotStore.$shell)

  useEffect(() => {
    snapshotStore.publish(withAssistantNames(rawReceivedRef.current, nameOverrides))
  }, [nameOverrides, snapshotStore])

  // Per-chat memory pause (`atum.chat-memory/1`): its cache is this account's alone; signing out drops it.
  useChatMemoryAccount(snapshot.identity)
  const previousDraftIdentity = useRef(snapshot.identity)
  useEffect(() => {
    const previous = previousDraftIdentity.current
    const current = snapshot.identity

    if (previous && (previous.userId !== current?.userId || previous.deviceId !== current?.deviceId)) {
      clearLocalMatrixDraftsForIdentity(previous)
    }

    previousDraftIdentity.current = current
  }, [snapshot.identity])
  useEffect(() => () => clearMatrixPresence(), [])
  const [receivedSnapshot, setReceivedSnapshot] = useState(false)
  const facts = useWindowFacts()
  const desktopServicesReady = useRef(false)
  useEffect(() => {
    let live = true
    let received = false

    const applyIncoming = (next: MatrixSnapshot) => {
      if (next.identity || next.state === 'signed_out') {
        activateTeamSpaceCacheAccount(next.identity ? teamSpaceAccountKey(next.identity) : null)
        bindCompanyBotAccount(next.identity ? teamSpaceAccountKey(next.identity) : null)
      }

      // Mac-plan views belong to one signed-in session: a new account, signing out, or signing in
      // again (even as the same person) empties them and retires every read and write still in
      // flight (agent-plans-store.ts).
      if (next.identity) {
        bindAgentPlansAccount(next.identity.userId)
        bindModelNamesAccount(next.identity.userId)
      } else if (next.state === 'signed_out' || next.state === 'signing_in') {
        bindAgentPlansAccount(null)
        bindModelNamesAccount(null)
      }

      // Handles (and the contacts reads filling them) belong to this account; signing out
      // tears them down before anything renders for the next one.
      bindMatrixHandleOwnerFromSnapshot(next)
      bindMatrixAppFacesFromSnapshot(next)
      // Atum's models are named by what the offer says they serve, never by a built-in name.
      learnSnapshotModelNames(next)
      settleAssistantNames(next)

      rawReceivedRef.current = next
      const projected = withAssistantNames(next, $assistantNameOverrides.get())
      bindMatrixPresenceSnapshot(projected)
      snapshotStore.publish(projected)
      setReceivedSnapshot(true)
    }

    const unsubscribe = subscribeMatrixSnapshots(window.atumMatrix, next => {
      received = true

      if (live) {
        applyIncoming(next)
      }
    })

    void window.atumMatrix
      .snapshot()
      .then(next => {
        if (live && !received) {
          applyIncoming(next)
        }
      })
      .catch(() => {
        if (live && !received) {
          // Nothing is known about this Mac's account, not even whether there is one
          // (account-unavailable.tsx): Try again, never the ways in or Sign out.
          const failed: MatrixSnapshot = { ...initial, state: 'error', error: MATRIX_SNAPSHOT_UNAVAILABLE }
          rawReceivedRef.current = failed
          snapshotStore.publish(failed)
          setReceivedSnapshot(true)
        }
      })

    return () => {
      live = false
      unsubscribe()
    }
  }, [snapshotStore])
  useEffect(() => {
    if (receivedSnapshot && !desktopServicesReady.current) {
      desktopServicesReady.current = true
      window.atumDesktopServices?.ready()
    }
  }, [receivedSnapshot])
  // Cold start owns the window once per signed-in account, until the blocking
  // steps finish or the person chooses to continue.
  const identityId = snapshot.identity?.userId ?? null
  const [startupDoneFor, setStartupDoneFor] = useState<string | null>(null)
  useEffect(() => {
    if (!identityId) {
      setStartupDoneFor(null)
    }
  }, [identityId])
  const finishStartup = useCallback(() => setStartupDoneFor(identityId), [identityId])
  const startupActive = Boolean(receivedSnapshot && identityId && startupDoneFor !== identityId)

  // The compact window is the auth step only; a signed-in account has the product window.
  useMatrixWindowMode({ identity: identityId, settled: receivedSnapshot })
  // Preserve user-visible identity, state and recovery behavior across connection changes.
  useMatrixAgentHandleBackfill(snapshot)

  // Team Space People & roles: one store per window, bound to this account; Team Space binds the company.
  const [peopleRolesBridge] = useState(() => adoptCompanyPeopleRolesBridge(window.atumMatrix?.companyPeopleRoles))
  const peopleRolesUserId = snapshot.identity?.userId
  const peopleRolesDeviceId = snapshot.identity?.deviceId

  const peopleRolesOwner = useMemo(
    () => (peopleRolesUserId && peopleRolesDeviceId ? { userId: peopleRolesUserId, deviceId: peopleRolesDeviceId } : null),
    [peopleRolesDeviceId, peopleRolesUserId]
  )

  return (
    <MatrixSnapshotStoreContext.Provider value={snapshotStore}>
      <MatrixLanguageProvider snapshot={snapshot}>
        <CompanyPeopleRolesProvider bridge={peopleRolesBridge} owner={peopleRolesOwner}>
          {children}
          <MatrixAppearance preference={snapshot.identity ? snapshot.displayPreferences?.appearance.value : 'system'} />
          {/* One Personal Contacts store for the window, rebound on every account switch or sign-out. */}
          <PersonalContactsProvider identity={snapshot.identity}>
            <MatrixAccountView
              cloudOnly={cloudOnly}
              facts={facts}
              key={JSON.stringify(snapshot.identity)}
              settled={receivedSnapshot}
              startupActive={startupActive}
            />
          </PersonalContactsProvider>
          {startupActive && <MatrixStartupScreenHost onDone={finishStartup} />}
        </CompanyPeopleRolesProvider>
      </MatrixLanguageProvider>
    </MatrixSnapshotStoreContext.Provider>
  )
}

/** A Workplace page opened from elsewhere, and where its back control returns. */
interface MatrixPageTrip {
  agentPrincipal: string
  serial: number
  /** Absent: Settings. `chat`: an assistant's sign-in. `store`: a Store listing's Skills Hub. */
  from?: 'chat' | 'store'
  /** With `store`: the official Hub skill the Skills page opens on. */
  hub?: string
}

function MatrixAccountView({
  cloudOnly,
  facts,
  settled,
  startupActive = false
}: {
  cloudOnly: boolean
  facts: MatrixWindowFacts
  settled: boolean
  /** The launch screen is over the window: nothing behind it is reachable or shown natively. */
  startupActive?: boolean
}) {
  const snapshotStore = useMatrixSnapshotStore()
  const projectedSnapshot = useStore(snapshotStore.$account)
  const work = useStore($work)
  const workActive = useStore($workActive)
  const appFaceUsers = useStore($matrixAppFaceUsers)

  // Work's projection from main: the rail shows Work only while there is one for this account.
  useEffect(() => connectWorkBridge(window.atumMatrix.work), [])

  const copy = useMatrixCopy()
  const launch = useLaunchCopy()
  const conversation = useConversationCopy()
  const chat = useChatCopy()
  const rosterCopy = useRosterCopy()
  const { t, locale } = useI18n()
  const appCopy = useAppCopy()
  const workbenchCopy = useMatrixWorkbenchCopy()
  const personInfoCopy = matrixPersonInfoCopy(locale)
  const shell = t.matrixShell
  const assistantCardCopy = useAssistantCardCopy()
  const privateCosRecords = useStore($companyPrivateCos)

  const snapshot = useMemo(
    () => projectPrivateCosSnapshot(projectedSnapshot, privateCosRecords),
    [privateCosRecords, projectedSnapshot]
  )

  const compact = useCompact()
  const systemDark = useMediaQuery('(prefers-color-scheme: dark)')
  const lookAppearance = matrixDisplayMode(snapshot.displayPreferences?.appearance.value, systemDark)
  const [lookPreview, setLookPreview] = useState<{ roomId: string; look: LookRoomAccountData } | null>(null)
  // What a failed action says (launch night): by cause, cleared when the chat changes or a
  // send goes through, and dismissable. Never a code.
  const [error, setError] = useState<MatrixChatFailure | null>(null)
  // The official bot a failure was about (`aboutAppBot`), so its sentence can name it, and the
  // Retry that does the failed action again. Every failure comes through `fail`, which sets both.
  const [failureSubject, setFailureSubject] = useState<string>()
  const [failureRetry, setFailureRetry] = useState<{ run: () => void } | null>(null)
  const [sidebarShowing, setSidebarShowing] = useState(true)
  const teamSpaceSidebarHidden = useStore($teamSpaceSidebarHidden)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const storeOpen = snapshot.destination?.kind === 'discover'

  const storeNavigation = useMatrixStoreNavigation({
    active: storeOpen,
    appsAvailable: snapshot.apps?.state === 'ready' && snapshot.apps.apps.length > 0,
    checkoutAvailable: Boolean(snapshot.checkout),
    storeUnavailable: !snapshot.store || snapshot.store.state === 'unavailable'
  })

  const {
    onQueryChange: setStoreQuery,
    onShelfChange: setStoreShelf,
    query: storeQuery,
    shelf: storeShelf
  } = storeNavigation

  // The sidebar toggle says what it does. Not "chats": each agent row has its own chats toggle.
  const sidebarToggleLabel = (compact ? drawerOpen : sidebarShowing)
    ? t.atum.chat.closeSidebar
    : t.atum.chat.openSidebar

  const [mobileOpen, setMobileOpen] = useState(false)
  useEffect(() => {
    if (!compact) {
      setDrawerOpen(false)
    }
  }, [compact])
  const [workspaceScope, setWorkspaceScope] = useState<string | null>(null)
  const restoreBrowserWorkspace = useCallback((scope: string) => setWorkspaceScope(scope), [])
  // What the side panel holds: the workbench, or a chat with people's conversation info.
  const [workspaceKind, setWorkspaceKind] = useState<'workbench' | 'info'>('workbench')
  const [threadView, setThreadView] = useState<MatrixThreadView | null>(null)
  const [pinnedRoomId, setPinnedRoomId] = useState<string | null>(null)
  const workspaceOpener = useRef<HTMLButtonElement>(null)
  const restoreWorkspaceFocus = useRef(false)
  const [workspaceTabs, setWorkspaceTabs] = useState({ scope: '', count: 0 })
  const [documentRequest, setDocumentRequest] = useState(0)
  const [deskRequest, setDeskRequest] = useState<{
    serial: number
    scope: string
    principal: string
    focus?: 'name' | 'routines'
  }>()
  const [screenRequest, setScreenRequest] = useState<{ scope: string; serial: number; take?: boolean; browser?: boolean }>()
  const screenRequestSerial = useRef(0)
  const [screenTabActive, setScreenTabActive] = useState(false)
  const [browserRequest, setBrowserRequest] = useState<{ id: string; url: string; scope: string }>()
  // First run: pick the best plan this Mac already has while the launch screen shows (owner 2026-11-27).
  useFirstRunAutoPick(snapshot)
  // Pending offline chat-chip dismissals and cached chip sets belong to one signed-in account: clear them at the shell
  // lifecycle so sign-out or account switch purges them even when no composer is mounted.
  const shellChipsAccountKey = snapshot.identity
    ? `${snapshot.identity.userId}\u0000${snapshot.identity.deviceId}`
    : ''
  useEffect(() => {
    retainChatChipsAccount(shellChipsAccountKey || null)
  }, [shellChipsAccountKey])
  const [terminalRequest, setTerminalRequest] = useState<{ id: string; scope: string; serial: number }>()
  const [appRouteRequest, setAppRouteRequest] = useState<AppBotRouteRequest>()
  const appRouteRequestSerialRef = useRef(0)
  const [workspaceExpanded, setWorkspaceExpanded] = useState(false)
  // The side panel opens at Work's right-panel width, not half the window (REQ-DESKTOP-SHELL-POLISH-ISOLATION-01);
  // a drag keeps its px width for the session. The percent follows it on the split (workspace-surface.tsx).
  const [sidePanelWidth, setSidePanelWidth] = useState(ATUM_SIDE_PANEL_DEFAULT_WIDTH)
  const [workspacePercent, setWorkspacePercent] = useState(() =>
    sidePanelPercentFor(window.innerWidth - ATUM_DESTINATION_RAIL_WIDTH - ATUM_ROSTER_WIDTH)
  )
  const [workplaceActive, setWorkplaceActive] = useState(false)
  const [teamSpaceTranscriptVisible, setTeamSpaceTranscriptVisible] = useState(false)
  const homeEscapeRoomId = useRef<string | null>(null)
  // Team Space's restore of its own room is a select that lands later (selectTeamSpaceRoom). A newer screen choice
  // supersedes it: its late arrival neither takes the window back to Team Space nor stays on Chat (Sol R1 P1 #1).
  // Each request carries a monotonic id so an older restore's rejection cannot clear a newer restore's suppression.
  const teamSpaceRestoreSeq = useRef(0)
  const pendingTeamSpaceRestore = useRef<{ id: number; roomId: string } | null>(null)
  const supersededTeamSpaceRestore = useRef<{ id: number; roomId: string } | null>(null)
  const [driveActive, setDriveActive] = useState(false)
  // The app panel's Background row asks the open chat's header to show its own picker (slice 4).
  const [panelLookRequest, setPanelLookRequest] = useState<{ roomId: string; serial: number }>()
  const [driveDestination, setDriveDestination] = useState<MatrixDriveDestination>('recents')
  const [drivePreviewRequest, setDrivePreviewRequest] = useState<MatrixDrivePreviewRequest>()
  // Workplace opens on its list, or straight on a page (the model picker's Advanced options).
  const [workplacePage, setWorkplacePage] = useState<MatrixPageId>()
  // A page Settings › Advanced opened: whose it is, and that its back control returns to Settings
  // (`from: 'chat'`: one an assistant's sign-in opened, whose back control returns to the chat).
  const [settingsTrip, setSettingsTrip] = useState<MatrixPageTrip>()
  const [assistantOpening, setAssistantOpening] = useState<string | null>(null)
  const [createdAssistantRoomId, setCreatedAssistantRoomId] = useState<CreatedAssistantRoom | null>(null)
  const [accountMenuOpen, setAccountMenuOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  // The avatar opens General with the full index (plan 2026-11-27); each gear sends its own section.
  const [settingsPane, setSettingsPane] = useState<MatrixSettingsPane>('general')
  const [paletteOpen, setPaletteOpen] = useState(false)
  const paletteReturnFocus = useRef<HTMLElement | null>(null)
  const paletteFocusTarget = useRef<(() => void) | null>(null)
  const paletteFocusFrame = useRef<number | null>(null)
  const paletteOwnerLive = useRef(true)
  useLayoutEffect(() => {
    paletteOwnerLive.current = true

    return () => {
      paletteOwnerLive.current = false

      if (paletteFocusFrame.current !== null) {
        cancelAnimationFrame(paletteFocusFrame.current)
      }
    }
  }, [])
  const [profileEditor, setProfileEditor] = useState<{ target: MatrixProfileTarget; name: string } | null>(null)
  const profileTarget = profileEditor?.target

  const walletHistory = useMatrixWalletHistory(
    snapshot,
    settingsOpen && (settingsPane === 'protons' || settingsPane === 'billing'),
    window.atumMatrix.wallet
  )

  const profileEditorOpen = Boolean(
    profileTarget && snapshot.state === 'ready' && snapshot.identity && profileTarget.kind === 'human'
  )

  // The assistant card (assistant-card/): an assistant's own page, opened from anywhere. One with a
  // chat of its own opens as the panel beside that chat (below); only one with none is a sheet.
  const assistantCardTarget = useStore($assistantCard)

  const cardPanelRoom =
    assistantCardTarget?.kind === 'agent' ? matrixAssistantPanelRoom(snapshot, assistantCardTarget.principal) : undefined

  const assistantCardOpen = Boolean(assistantCardTarget) && !cardPanelRoom

  const mobileCopy = useMobileCopy()
  // The profile editor names the person as the window does: never their raw Matrix ID.
  const { name: ownName } = useOwnName(snapshot)

  const phone = snapshot.identity
    ? {
        icon: <DeviceMobile aria-hidden />,
        label: mobileCopy.title,
        onOpen: () => {
          setAccountMenuOpen(false)
          setMobileOpen(true)
        }
      }
    : undefined

  const launchChatOpened = useRef<string | null>(null)
  const rosterOpen = useRef<((fresh?: boolean, agentId?: string, roomId?: string) => Promise<void>) | null>(null)
  const newMessageOpen = useRef<(() => void) | null>(null)
  // The header's search in the open chat (⌘F and the palette open it).
  const chatSearchOpen = useRef<(() => void) | null>(null)
  const chatSearch = useChatSearchCopy()

  const fail = useCallback(
    (cause?: unknown, source: MatrixWindowFailureSource = 'unknown') => {
      const retry = matrixFailureRetry(cause)

      setError(reportMatrixWindowFailure(source, cause, snapshot.state !== 'offline', Boolean(retry)))
      setFailureSubject(matrixFailureSubject(cause))
      setFailureRetry(retry ? { run: retry } : null)
    },
    [snapshot.state]
  )

  const messageLinkRequest = useStore($matrixMessageLinkRequest)
  const inviteJoinRequest = useStore($matrixInviteJoinRequest)
  const pendingCompanyInvites = usePendingCompanyInvites(snapshot)
  const readyAccountKey = snapshot.state === 'ready' && snapshot.identity ? teamSpaceAccountKey(snapshot.identity) : undefined

  // An opened join link may be a person's "join Atum" invitation (contact-invites.ts): it is
  // offered there first, and opens the chat with whoever invited this person. Team Space waits.
  const contactInvite = useContactInviteAccept({
    bridge: window.atumMatrix?.aliases,
    onAccepted: (inviter, roomId) => {
      if (!inviteJoinRequest || $matrixInviteJoinRequest.get()?.serial !== inviteJoinRequest.serial) {return}
      clearMatrixInviteJoinRequest(inviteJoinRequest)
      setSettingsOpen(false)
      setDriveActive(false)
      setWorkplaceActive(false)
      void runMatrixCommand(roomId ? { kind: 'select', roomId } : { kind: 'create', name: '', invite: [inviter], direct: true })
        .catch(fail)
    },
    ready: Boolean(readyAccountKey),
    request: inviteJoinRequest,
    snapshot
  })

  const teamInviteJoinRequest = contactInvite === 'settled' ? inviteJoinRequest : null
  useEffect(() => {
    if (!messageLinkRequest && !teamInviteJoinRequest) {return}

    setSettingsOpen(false)
    setAccountMenuOpen(false)
    setMobileOpen(false)
    setDriveActive(false)
    setSettingsTrip(undefined)
    setWorkplacePage(undefined)
    setWorkplaceActive(true)
  }, [teamInviteJoinRequest, messageLinkRequest])

  // A link opened while signed out waits in memory (`invite-join.ts`), never in storage. Once an account is ready the
  // join preview needs Team space on screen: bring it forward then, for that account. A request already previewed
  // by another account still opens, and its dialog refuses to join it under this one (`wrong_account`).
  const inviteJoinSerial = teamInviteJoinRequest?.serial

  useEffect(() => {
    if (!readyAccountKey || inviteJoinSerial === undefined) {return}

    setSettingsOpen(false)
    setDriveActive(false)
    setSettingsTrip(undefined)
    setWorkplacePage(undefined)
    setWorkplaceActive(true)
  }, [inviteJoinSerial, readyAccountKey])

  // A failure belongs to the chat it happened in, except a partial decline-and-block failure:
  // the ignore step clears or replaces the selected invitation before leave() settles, so that
  // guidance stays visible until dismissed or the account changes.
  useEffect(
    () => setError(current => (current === 'invitation_blocked_not_declined' ? current : null)),
    [snapshot.roomId]
  )
  useEffect(
    () => setError(current => (current === 'invitation_blocked_not_declined' ? null : current)),
    [snapshot.identity?.userId]
  )
  // Another device asking this one to approve it: from the indicator, or by itself while this
  // window is in front (attention-indicator.tsx, owner decision D1).
  const approvalSheet = useMatrixApprovalSheet(snapshot.security?.approval)

  /** The indicator's item, at the place its action lives (agent-attention.ts). */
  // One assistant's advanced provider settings. Provider reconnect uses the account dialog below.
  const openAgentConnections = (agentPrincipal: string) => {
    if (!window.atumMatrix.pages) {
      void window.atumMatrix.retryReadiness().catch(fail)

      return
    }

    setSettingsOpen(false)
    setDriveActive(false)
    setSettingsTrip(trip => ({ agentPrincipal, serial: (trip?.serial ?? 0) + 1, from: 'chat' }))
    setWorkplacePage('connections')
    setWorkplaceActive(true)
  }

  // Provider recovery is account-scoped. It must not depend on the assistant management
  // backend whose selected provider is the thing that failed readiness.
  const openPlanSignIn = () => {
    setAccountMenuOpen(false)
    setSettingsPane('aiPlans')
    setSettingsOpen(true)
  }

  // A free Store listing's "Install from Skills Hub" (store/hub-skill.ts): that assistant's
  // Skills page, on the Hub, opened on the skill. The page asks before anything installs.
  const storeHubRequest = useStore($matrixStoreHubRequest)

  useEffect(() => {
    if (!storeHubRequest) {
      return
    }

    $matrixStoreHubRequest.set(null)

    if (!window.atumMatrix.pages) {
      void window.atumMatrix.retryReadiness().catch(fail)

      return
    }

    setSettingsOpen(false)
    setDriveActive(false)
    setSettingsTrip(trip => ({
      agentPrincipal: storeHubRequest.agentPrincipal,
      serial: (trip?.serial ?? 0) + 1,
      from: 'store',
      hub: storeHubRequest.hub
    }))
    setWorkplacePage(storeHubRequest.page)
    setWorkplaceActive(true)
  }, [fail, storeHubRequest])

  const openAttention = (item: MatrixAttentionItem) => {
    if (item.kind === 'plan_sign_in') {
      openPlanSignIn()

      return
    }

    if (item.kind === 'approval') {
      approvalSheet.show()

      return
    }

    if (item.kind === 'recovery') {
      setSettingsPane('recovery')
      setSettingsOpen(true)

      return
    }

    // One of the person's own devices to verify: the devices list, at that device's Verify.
    if (item.kind === 'device_unverified') {
      $matrixDeviceToShow.set(item.device?.deviceId ?? null)
      setSettingsPane('signedInDevices')
      setSettingsOpen(true)

      return
    }

    if (item.kind === 'agent') {
      const agent = snapshot.agents?.find(each => each.principal === item.principal)

      if (agent) {
        // A Stop this Mac could not save is pressed again in the reply settings of the room it
        // listens in, so that room; otherwise its latest chat, where its line says what to do; a
        // new one only if it has none.
        const listeningRoom = matrixAgentAttention(agent, Date.now()).listening
          ? snapshot.rooms.find(each => each.id === agent.listening?.roomId && each.membership === 'join')
          : undefined

        const main = resolveProjectedConversation(snapshot.rooms, snapshot.identity?.userId, agent.userId).main

        const latest = attentionConversationRoom(snapshot.rooms, {
          markedMain: main,
          listeningRoom,
          agentPrincipal: agent.principal
        })

        setWorkplaceActive(false)
        setDriveActive(false)

        if (latest) {
          void runMatrixCommand({ kind: 'select', roomId: latest.id }).catch(fail)
        } else {
          void rosterOpen.current?.(!agent.isDefault, agent.isDefault ? undefined : agent.userId)
        }
      }

      return
    }

    const action = ({ sign_in: 'sign_in', protons: 'top_up', runtime: 'download', connect: 'connect' } as const)[
      item.kind as 'sign_in' | 'protons' | 'runtime' | 'connect'
    ]

    // The readiness that asked, so a sign-in is the right one (launch-actions.ts).
    const asking = snapshot.agents?.find(
      each => matrixAgentAttention(each, Date.now()).waitsOn === item.kind && each.readiness
    )?.readiness

    if (action) {
      void runMatrixReadinessAction(action, asking ? { ...snapshot, readiness: asking } : snapshot).catch(fail)
    }
  }

  // The window's first chat: once the launch steps aside, typing goes into its box.
  const launching = useRef(startupActive)
  useEffect(() => {
    if (launching.current && !startupActive) {
      requestAnimationFrame(() => focusMatrixComposer({ ifIdle: true }))
    }

    launching.current = startupActive
  }, [startupActive])

  const refreshWallet = () => {
    const wallet = window.atumMatrix.wallet

    if (wallet) {
      void wallet.refresh().catch(fail)
    }
  }

  // Under cloud-only, recovery is the account-wide ChatGPT/OpenCode Connections page. The
  // dormant local path still opens its assistant-scoped model setup.
  const openOwnModel = () => {
    setSettingsPane(cloudOnly ? 'aiPlans' : 'assistant')
    setSettingsOpen(true)
  }

  const switchDefaultToAtum = window.atumMatrix.useAtumModel
    ? async () => {
        const result = await window.atumMatrix.useAtumModel!()

        if (result.state !== 'ready') {
          throw new Error('matrix_setup_failed')
        }
      }
    : undefined

  const openProtons = () => {
    setAccountMenuOpen(false)
    setSettingsPane('protons')
    setSettingsOpen(true)
    refreshWallet()
  }

  // Contact us opened the Founder chat (founder/contact-us.tsx), already selected: the person
  // asked for it, so it comes to the front from anywhere. Workplace and Drive step aside, the
  // compact drawer closes, and the select itself ends an app or the Store.
  useFounderChatRequests(() => {
    setWorkplaceActive(false)
    setDriveActive(false)
    setDrawerOpen(false)
  })

  // One top-up for the account menu and Settings: the Store's own checkout, which takes the
  // window from wherever it is; a build without it keeps Atum's payments page and the overlay.
  const openTopUp = () => {
    if (matrixInAppTopUp(snapshot)) {
      setAccountMenuOpen(false)
      setSettingsOpen(false)
      setWorkplacePage(undefined)
      setWorkplaceActive(false)
      setDriveActive(false)
    }

    void openMatrixTopUp(snapshot).catch(fail)
  }

  // The launch, the account menu and Settings draw over the window: native pages step aside.
  const paletteBlocked =
    startupActive ||
    accountMenuOpen ||
    settingsOpen ||
    mobileOpen ||
    profileEditorOpen ||
    assistantCardOpen ||
    anyAgentPrompts(snapshot) ||
    isMatrixVerificationPending(snapshot.security?.verification)

  const paletteVisible = paletteOpen && !paletteBlocked

  const overlaid =
    startupActive ||
    accountMenuOpen ||
    settingsOpen ||
    mobileOpen ||
    profileEditorOpen ||
    assistantCardOpen ||
    paletteVisible

  const signedIn = Boolean(snapshot.identity)
  useEffect(() => window.atumMatrix.onDocumentClose?.(async updating => {
    await prepareMatrixDocumentClose()

    if (updating) {checkpointBrowserForUpdate()}
  }), [])
  useEffect(() => window.atumMatrix.onDocumentCloseReleased?.(releaseMatrixDocumentClose), [])
  useEffect(() => {
    if (paletteBlocked) {
      setPaletteOpen(false)
    }
  }, [paletteBlocked])
  useEffect(() => {
    if (!snapshot.identity) {
      return
    }

    const active = (event: Event) => {
      if (event.isTrusted) {
        window.atumDesktopServices?.active()
      }
    }

    window.addEventListener('pointerdown', active, { capture: true, passive: true })
    window.addEventListener('keydown', active, { capture: true })

    return () => {
      window.removeEventListener('pointerdown', active, true)
      window.removeEventListener('keydown', active, true)
    }
  }, [snapshot.identity])
  useEffect(() => {
    // Restore the managed welcome room or the account's last Chat once per launch.
    const scope = snapshot.identity?.userId ?? null

    const retainedDestination =
      snapshot.destination?.kind === 'room' || (Boolean(snapshot.apps) && Boolean(snapshot.destination))

    if (snapshot.state !== 'ready' || !scope || snapshot.roomId || retainedDestination || launchChatOpened.current === scope) {
      return
    }

    const roomId = matrixChatRoomToOpen(snapshot)

    if (!roomId) {
      return
    }

    launchChatOpened.current = scope
    void runMatrixCommand({ kind: 'select', roomId }).catch(error => {
      // Restoring the default chat is background navigation. A refusal leaves the current
      // destination untouched and is diagnostic only; no person action failed.
      reportMatrixWindowFailure('command.select', error, snapshot.state !== 'offline')
    })
  }, [snapshot])
  // The created room once sync has listed it: a room that was listed and is gone was deleted
  // (left and forgotten), which ends it as surely as leaving does.
  const listedCreatedRoom = useRef<string | null>(null)
  useEffect(() => {
    // Retain an unfinished connect across partial sync. A successful connect
    // retires it above; a terminal membership must not trap the retry shortcut.
    const created = createdAssistantRoomId
      ? snapshot.rooms.find(value => value.id === createdAssistantRoomId.roomId)
      : undefined

    if (created) {
      listedCreatedRoom.current = created.id
    }

    if (
      createdAssistantRoomId &&
      ((created && ['leave', 'ban'].includes(created.membership)) ||
        (!created && listedCreatedRoom.current === createdAssistantRoomId.roomId))
    ) {
      listedCreatedRoom.current = null
      setCreatedAssistantRoomId(null)
    }
  }, [createdAssistantRoomId, snapshot.rooms])
  const room = snapshot.rooms.find(value => value.id === snapshot.roomId)
  const chatAccount = snapshot.identity?.userId
  // Team Space's room, a company's "You" notes included: never Chat's (REQ-DESKTOP-SHELL-POLISH-ISOLATION-01).
  const teamSpaceSelected = matrixTeamSpaceSelection(room, snapshot)
  const teamSpaceCompanyId = teamSpaceSelected ? matrixTeamSpaceRoomCompanyId(room, snapshot) : undefined
  useEffect(() => {
    // Store/app snapshots may retain the previous room or clear it. Neither is a new Chat choice. Each screen keeps its
    // own last room: Chat its personal chat, Team Space its room per company (screen-selection.ts).
    if (chatAccount && room && room.membership === 'join' &&
      (!snapshot.destination || snapshot.destination.kind === 'room')) {
      if (teamSpaceSelected) {
        rememberMatrixTeamSpaceRoom(chatAccount, teamSpaceCompanyId, room.id)
      } else {
        rememberMatrixLastChat(chatAccount, room.id)
      }
    }
  }, [chatAccount, room, snapshot.destination, teamSpaceCompanyId, teamSpaceSelected])
  const privateCosAccountPrefix = `${teamSpaceAccountKey(snapshot.identity)}\n`

  const verifiedPrivateCosRoom = room && Object.entries(privateCosRecords).some(([key, state]) =>
    key.startsWith(privateCosAccountPrefix) && companyPrivateCosRoom(state, [room])?.id === room.id)

  useEffect(() => {
    if (!lookPreview) {
      return
    }

    if (lookPreview.roomId !== room?.id || JSON.stringify(room.look) === JSON.stringify(lookPreview.look)) {
      setLookPreview(null)
    }
  }, [lookPreview, room?.id, room?.look])
  const founderCopy = useFounderCopy()
  const founderDraftRequested = useStore($founderDraftOpen)
  // The Founder's local draft: offered while no chat exists; opening it puts the empty chat in
  // front of whatever was selected. It is never a room of its own.
  const founderDraftShown = founderDraftRequested && Boolean(snapshot.founder?.offer)
  // A chat that now exists (made here or on another device) takes the draft's place, and so
  // does any room the person opens.
  useEffect(() => {
    if (!snapshot.founder?.offer || snapshot.founder.roomId) {
      closeFounderDraft()
    }
  }, [snapshot.founder?.offer, snapshot.founder?.roomId])
  useEffect(() => {
    if (snapshot.roomId) {
      closeFounderDraft()
    }
  }, [snapshot.roomId])

  const threadRoom = room?.membership === 'join' &&
    (room.roomType === MATRIX_COMPANY_CHANNEL_TYPE || isCompanyConversationRoom(room) || snapshot.threads !== undefined)

  const currentThreadView = threadRoom && threadView?.roomId === room.id ? threadView : null

  const pinsOpen = Boolean(room && snapshot.pinnedMessages && pinnedRoomId === room.id)

  // A channel or a company conversation: Team Space's room, shown in the company workspace and in no Personal list.
  const companyChannelBound = isTeamSpaceRoom(room)

  // The thread and the pinned list share Team Space's one right pane with info, search and a task's details.
  useTeamSpaceDetailPane('thread', Boolean(companyChannelBound && currentThreadView), () => setThreadView(null))
  useTeamSpaceDetailPane('pins', Boolean(companyChannelBound && pinsOpen), () => setPinnedRoomId(null))

  // A raw marker, renderer-only binding, or restored room selection is quarantine, not authority.
  // Only the current strict platform view plus the exact joined-room policy may mount its transcript.
  const companyChannelContentAuthorized = companyChannelBound &&
    (!isCompanyPrivateCosClaim(room) || verifiedPrivateCosRoom)

  // Notes-to-self integration seam: Team Space keeps its sidebar while this company's notes room
  // occupies the same transcript pane. Its company identity comes from immutable create content.
  const notesSelfBound = Boolean(room && matrixNotesSelfRoom(snapshot.notesSelf, room.id))
  // Only a company's notes are Team Space's (REQ-DESKTOP-SHELL-POLISH-ISOLATION-01): the personal "You" notes are Chat's
  // and never open in Team Space's pane, however they were selected.
  const companyNotesSelfBound = notesSelfBound && teamSpaceSelected

  // Local facts and the profile cache are projected once; the rail only selects states.
  const surfaces = useMatrixSurfaces(snapshot)
  // Team Space for an account without beta features (owner, 2026-11-25): its place reads "Coming soon"
  // and no company room opens a transcript, even from a link or a notification.
  const teamSpaceSoon = railSurfaceState('teamSpace', surfaces) === 'coming_soon'

  const teamSpaceChannelOpen = Boolean(
    workplaceActive && !settingsTrip && !teamSpaceSoon && (companyChannelBound || companyNotesSelfBound)
  )

  const conversationShellVisible = (!workplaceActive && !companyChannelBound && !teamSpaceSelected) || teamSpaceChannelOpen

  const roomBot = directAppBot(snapshot)

  // In another agent's room, that agent's state stands in for the default agent's.
  const roomView = snapshotForRoom(snapshot)

  const profileAgent = room?.assistant
    ? snapshot.agents?.find(agent => agent.userId === roomView.assistant?.userId)
    : undefined

  const appDestination = Boolean(snapshot.apps && snapshot.destination && snapshot.destination.kind !== 'room')
  const activeAgentPrincipal = room?.agentPrincipal

  const driveTaskScope = useMemo<MatrixDriveTaskScope | undefined>(
    () =>
      room?.assistant &&
      roomView.identity &&
      isAssistantRoom(room, roomView.identity.userId, roomView.assistant?.userId)
        ? { userId: roomView.identity.userId, deviceId: roomView.identity.deviceId, roomId: room.id }
        : undefined,
    [room, roomView.assistant?.userId, roomView.identity]
  )

  useEffect(() => {
    const current = $matrixDriveTaskSelection.get().scope

    if (
      current &&
      (!driveTaskScope ||
        current.userId !== driveTaskScope.userId ||
        current.deviceId !== driveTaskScope.deviceId ||
        current.roomId !== driveTaskScope.roomId)
    ) {
      setMatrixDriveTaskScope(null, null)
    }
  }, [driveTaskScope])

  // The Drive pane is optional UI. Keep its opaque handles bound even while the
  // person is in chat, where a native refresh or withdrawal can replace them.
  useEffect(() => {
    const bridge = window.atumMatrix.drive

    return bridge?.subscribe(view => {
      const current = $matrixDriveTaskSelection.get()

      if (current.scope && (view.state !== 'ready' || current.revision !== view.revision)) {
        setMatrixDriveTaskScope(null, null)
      }
    })
  }, [])

  const selectedApp =
    snapshot.destination?.kind === 'app'
      ? snapshot.apps?.apps.find(
          app => snapshot.destination?.kind === 'app' && app.app_id === snapshot.destination.appId
        )
      : undefined

  // Panel visibility belongs to the room, not to a document revision. A new
  // snapshot must not close the panel or discard a native preview grant.
  const currentWorkspaceScope = founderDraftShown
    ? 'founder-draft'
    : companyChannelBound && !teamSpaceChannelOpen
      ? 'home'
      : (snapshot.roomId ?? 'home')

  const currentWorkbenchScope = matrixWorkbenchScope(snapshot)
  const workspaceOpen = workspaceScope === currentWorkspaceScope
  // Self-work slice A: Work, right below Chats, while main reports it for this account on this Mac. Personal Work is its
  // own screen (REQ-SPACE-WORK-SPLIT-01): while it is on screen no chat or Team Space room is, whatever stays selected.
  const workOnScreen = workActive && workOnRail(work)
  const workspaceTabCount = workspaceTabs.scope === currentWorkspaceScope ? workspaceTabs.count : 0
  const appPanelDrawer = useAppPanelCramped(Boolean(roomBot) && !compact, sidebarShowing)
  // The workbench's drawer: a compact window, or an app panel that cannot fit 360 px beside the chat.
  const workbenchCompact = compact || appPanelDrawer
  const workspaceOverFrame = workspaceOpen && (workbenchCompact || workspaceExpanded)

  useEffect(() => {
    setAppRouteRequest(current => (current?.scope === currentWorkbenchScope ? current : undefined))
    setDrivePreviewRequest(current => (current?.scope === currentWorkbenchScope ? current : undefined))
  }, [currentWorkbenchScope])
  // Reading is the transcript on screen in a focused window; its newest message is then acknowledged.
  useMatrixReadAttention({
    roomId: founderDraftShown ? null : (room?.id ?? null),
    onScreen:
      !founderDraftShown &&
      // Work covers the transcript: nothing behind it is read, a company channel's or a personal chat's.
      !workOnScreen &&
      (companyChannelBound || companyNotesSelfBound
        ? teamSpaceChannelOpen && teamSpaceTranscriptVisible
        : !workplaceActive) &&
      !driveActive &&
      !appDestination &&
      !workspaceOverFrame &&
      !(compact && currentThreadView) &&
      !drawerOpen &&
      !settingsOpen &&
      !startupActive &&
      !profileEditorOpen &&
      !mobileOpen,
    connected: snapshot.state === 'ready'
  })

  // A Matrix destination (including an app) is an explicit foreground choice.
  // Native pages must close before that destination can draw above the renderer.
  // The choice is the request (destination-requests.ts), not the snapshot: every snapshot
  // repeats the destination as a new object, which closed Drive or Workplace (or a Store
  // side trip) on the next sync after either was opened over the Store or an app.
  const destinationRequests = useStore($matrixDestinationRequests)
  const seenDestinationRequests = useRef(destinationRequests)
  // A gear drawn outside this tree (Team Space's), the Mac sources band, a "Can use" row with something to fix, the first
  // chat's "Manage in Settings": each asks for its section (or row) here, once per request.
  const settingsRequest = useStore($matrixSettingsRequest)
  const seenSettingsRequest = useRef(settingsRequest?.serial)
  useEffect(() => {
    if (settingsRequest && settingsRequest.serial !== seenSettingsRequest.current) {
      seenSettingsRequest.current = settingsRequest.serial
      setAccountMenuOpen(false)
      setSettingsPane(settingsRequest.pane)
      setSettingsOpen(true)
    }
  }, [settingsRequest])
  useEffect(() => {
    if (destinationRequests !== seenDestinationRequests.current) {
      seenDestinationRequests.current = destinationRequests
      setWorkplaceActive(false)
      setDriveActive(false)
    }
  }, [destinationRequests])

  useEffect(() => {
    if (!workspaceOpen && restoreWorkspaceFocus.current) {
      restoreWorkspaceFocus.current = false
      workspaceOpener.current?.focus({ preventScroll: true })
    }
  }, [workspaceOpen])

  const closeWorkspace = () => {
    restoreWorkspaceFocus.current = true
    setWorkspaceScope(null)
  }

  // A roster folded away to make room for the side panel comes back when the panel goes.
  const rosterFoldedForPanel = useRef(false)
  useEffect(() => {
    if (!workspaceOpen && rosterFoldedForPanel.current) {
      rosterFoldedForPanel.current = false
      setSidebarShowing(true)
    }
  }, [workspaceOpen])

  const reportWorkspaceTabs = useCallback(
    (count: number) => {
      setWorkspaceTabs(previous =>
        previous.scope === currentWorkspaceScope && previous.count === count
          ? previous
          : { scope: currentWorkspaceScope, count }
      )
    },
    [currentWorkspaceScope]
  )

  const openWorkspace = (kind: 'workbench' | 'info' = 'workbench') => {
    setThreadView(null)
    setPinnedRoomId(null)
    setWorkspaceKind(kind)
    setWorkspaceScope(currentWorkspaceScope)
    setWorkspaceExpanded(false)

    // A narrow window cannot hold rail, roster, chat and panel side by side: fold the
    // roster rather than squeeze the chat to a few words. The sidebar toggle brings it back.
    if (!compact && sidebarShowing && matrixWorkbenchCrowdsRoster(window.innerWidth, workspacePercent)) {
      rosterFoldedForPanel.current = true
      setSidebarShowing(false)
    }
  }

  // Links clicked inside Atum open in the workbench's browser tab (in-app-links.ts). Refs keep the host stable.
  const inAppBrowserOpen = useRef(openWorkspace)
  const inAppBrowserScope = useRef(currentWorkbenchScope)
  inAppBrowserOpen.current = openWorkspace
  inAppBrowserScope.current = currentWorkbenchScope
  useEffect(
    () =>
      registerInAppBrowser(url => {
        setBrowserRequest({ id: `link-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, url, scope: inAppBrowserScope.current })
        inAppBrowserOpen.current()
      }),
    []
  )

  // Preserve user-visible identity, state and recovery behavior across connection changes.
  // or a document still opens the workbench, which stays mounted behind the info panel.
  const conversationInfo =
    !founderDraftShown && !driveActive && !appDestination ? matrixConversationInfo(room, snapshot) : null

  // An assistant's own chat always opens on the pinned card, keeping its other tabs beside it.
  const assistantInfo =
    !conversationInfo && !founderDraftShown && !driveActive && !appDestination
      ? matrixAgentDeskAgent(snapshot, room)
      : undefined

  const panelOpensInfo = Boolean(conversationInfo || assistantInfo)

  // An assistant's chat panel is its workbench, on the agent's own pinned tab (owner 2026-12-14: one
  // agent panel, never a second card view), so the tab strip and its + new tab are always there.
  const requestDesk = (principal: string, focus?: 'name' | 'routines') =>
    setDeskRequest(previous => ({ serial: (previous?.serial ?? 0) + 1, scope: currentWorkbenchScope, principal, ...(focus ? { focus } : {}) }))

  const openSidePanel = () => {
    if (panelOpensInfo) {
      setMatrixRightPanel('chat', true)
    }

    if (assistantInfo) {requestDesk(assistantInfo.principal)}

    openWorkspace(panelOpensInfo ? 'info' : 'workbench')
  }

  const infoShown = Boolean(
    workspaceOpen && workspaceKind === 'info' && (conversationInfo || assistantInfo) && room
  )

  // Only a person's or group's info is a panel of its own; an assistant's is the workbench's agent tab.
  const personInfoShown = infoShown && Boolean(conversationInfo)
  const agentRequest = infoShown && deskRequest?.scope === currentWorkbenchScope && deskRequest.principal === assistantInfo?.principal
    ? deskRequest : undefined

  // A later mount (including a return from Work) must not re-enter Rename or reopen Routines.
  useEffect(() => {
    if (deskRequest?.focus && (!agentRequest || workOnScreen)) {
      setDeskRequest(current => current === deskRequest ? { ...deskRequest, focus: undefined } : current)
    }
  }, [agentRequest, deskRequest, workOnScreen])

  const closeSidePanel = () => {
    if (infoShown || assistantInfo) {setMatrixRightPanel('chat', false)}
    closeWorkspace()
  }

  // A card panel belongs to its chat: on Drive, Store or Team Space (no card to show) it goes rather
  // than leave the chat's workbench standing beside that screen. Coming back opens it again (below).
  const infoOrphaned = workspaceOpen && workspaceKind === 'info' && !conversationInfo && !assistantInfo

  useEffect(() => {
    if (infoOrphaned) {
      setWorkspaceScope(null)
    }
  }, [infoOrphaned])

  // Chat's right panel is open by default and remembered (layout r2 §2): each conversation opens with
  // the person's or assistant's card beside it, unless the person closed it or the window is narrow.
  const chatPanelWanted = useStore($matrixRightPanel).chat
  const chatPanelScope = useRef<string | null>(null)

  useEffect(() => {
    const scope =
      (conversationInfo || assistantInfo) && room && !workplaceActive && !driveActive && !workActive
        ? currentWorkspaceScope
        : null

    if (scope === chatPanelScope.current) {
      return
    }

    chatPanelScope.current = scope

    if (scope && chatPanelWanted && !compact && !workspaceOpen && window.innerWidth >= MATRIX_RIGHT_PANEL_MIN_WINDOW) {
      if (assistantInfo) {requestDesk(assistantInfo.principal)}

      setWorkspaceKind('info')
      setWorkspaceScope(scope)
      setWorkspaceExpanded(false)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a new conversation is the only trigger.
  }, [currentWorkspaceScope, Boolean(conversationInfo || assistantInfo), workplaceActive, driveActive, workActive])

  // One card place (owner 2026-11-26): the agent's name or face, its roster Info, Settings › its row and
  // "Add routines" open its panel beside its own chat, not a sheet with the same rows. The chat is
  // selected first when another is open; the panel opens once that chat is on screen.
  //
  // The request belongs to one navigation attempt (review P2-3): a refused selection (the document-save
  // preflight, a failed select) or a move to some other chat retires it, and nothing (the chat panel
  // preference, the view, the rename focus) changes until the requested chat is the one on screen.
  const panelAttempt = useRef(0)

  const [panelRequest, setPanelRequest] = useState<{
    attempt: number
    principal: string
    roomId: string
    fromRoomId?: string
    focus?: 'name' | 'routines'
  }>()

  useEffect(() => {
    if (assistantCardTarget?.kind !== 'agent' || !cardPanelRoom) {
      return
    }

    const { focus, principal } = assistantCardTarget
    const attempt = ++panelAttempt.current
    closeAssistantCard()
    setPanelRequest({
      attempt,
      principal,
      roomId: cardPanelRoom.id,
      ...(snapshot.roomId ? { fromRoomId: snapshot.roomId } : {}),
      ...(focus ? { focus } : {})
    })

    // Selecting also leaves a Store, Team Space or app destination for the chat (Drive, Workplace and
    // Work are this window's own views; the request leaves them once the chat is the selected room).
    if (cardPanelRoom.id !== snapshot.roomId || (snapshot.destination && snapshot.destination.kind !== 'room')) {
      void runMatrixCommand({ kind: 'select', roomId: cardPanelRoom.id }).catch(error => {
        setPanelRequest(current => (current?.attempt === attempt ? undefined : current))
        fail(error)
      })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a card request is the only trigger.
  }, [assistantCardTarget, cardPanelRoom?.id])

  useEffect(() => {
    if (!panelRequest) {
      return
    }

    // Superseded: the window went to a chat that is neither the one asked for nor the one it left.
    if (room?.id && room.id !== panelRequest.roomId && room.id !== panelRequest.fromRoomId) {
      setPanelRequest(undefined)

      return
    }

    // The selected room's own agent, read directly: `assistantInfo` is withheld while Drive (or another
    // view) is in front, and waiting on it would leave the request queued there (review 2026-11-26).
    if (room?.id !== panelRequest.roomId || (room && matrixAgentDeskAgent(snapshot, room))?.principal !== panelRequest.principal) {
      return
    }

    setPanelRequest(undefined)
    setDriveActive(false)
    setWorkplaceActive(false)
    setWorkActive(false)
    setDrawerOpen(false)
    setMatrixRightPanel('chat', true)
    requestDesk(panelRequest.principal, panelRequest.focus)
    openWorkspace('info')
    // eslint-disable-next-line react-hooks/exhaustive-deps -- opens once the requested chat is on screen.
  }, [panelRequest, room?.id, snapshot.agents])

  // Drive's folder panel "Ask Atum about it": the primary assistant's own chat, with the folder's place
  // in its box for the person to finish. Nothing is sent and no path leaves the window.
  const askAgent = primaryAgent(snapshot)

  const askAtumRoom = askAgent
    ? snapshot.rooms
        .filter(each => each.agentPrincipal === askAgent.principal && each.membership === 'join' && !each.appBot)
        .sort((a, b) => (b.lastActiveAt ?? 0) - (a.lastActiveAt ?? 0))[0]
    : undefined

  const askAtumAbout = (text: string) => {
    if (!askAtumRoom) {
      return
    }

    $matrixComposerAsk.set({ roomId: askAtumRoom.id, text })
    setDriveActive(false)
    setWorkplaceActive(false)

    if (askAtumRoom.id !== snapshot.roomId) {
      void runMatrixCommand({ kind: 'select', roomId: askAtumRoom.id }).catch(fail)
    }
  }

  const revealDocument = () => {
    openWorkspace()
    setDocumentRequest(value => value + 1)
  }

  // Watch on the working line of an agent's own chat (cloud or relay mode alike).
  const screenAgent = !conversationInfo ? matrixAgentDeskAgent(snapshot, room) : undefined
  const deskEligible = Boolean(screenAgent && computerRoom(room, snapshot.identity?.userId, screenAgent))

  const screenTransport = agentScreenTransport()
  const screenActivity = room && deskEligible ? roomAgentActivity(snapshot, room.id) : undefined
  const screenOwner = snapshot.identity

  const screenScope = room && screenAgent && screenOwner && deskEligible
    ? JSON.stringify([screenOwner.userId, screenOwner.deviceId, room.id, screenAgent.principal])
    : undefined

  const screenWorkingLine = screenAgent && deskEligible ? agentScreenWorkingLine(snapshot.messages, screenAgent.userId) : undefined

  const screenAgentTyping = useAgentScreenTyping(
    snapshotStore,
    deskEligible ? room?.id : undefined,
    deskEligible ? screenAgent?.userId : undefined
  )

  const screenWorking = room && screenAgent && matrixAgentTyping({
    roomId: room.id,
    agentId: screenAgent.userId,
    typing: screenAgentTyping ? [screenAgent.userId] : undefined,
    turns: snapshot.localTurns,
    running: screenActivity?.state === 'running'
  })

  const screenBusy = Boolean(screenWorking || screenWorkingLine)

  const screenExchange = screenBusy
    ? snapshot.messages.findLast(message => message.own && !message.redacted && !message.pending && !message.failed)?.id
    : undefined

  const screenRun = screenBusy ? screenActivity?.invocationId ?? screenExchange ?? 'busy' : undefined
  const screenStatus = useAgentScreenStatus(screenTransport, screenScope, room?.id, screenAgent?.principal, screenRun, screenTabActive && !screenBusy)
  const screenShown = screenStatus.available
  const nativeRunning = agentScreenNativeRunning(screenActivity)
  const screenRunning = screenStatus.running || nativeRunning
  const screenWaiting = screenWorkingLine?.progress?.phase === 'waiting'
  // A warm display daemon stays up while the agent idles; the Computer is active only while the
  // agent is using it, waits on the owner, or a person holds control (REQ-DESKTOP-SCREEN-WAITING-FALSE-POSITIVE-01).

  const screenActive =
    screenWaiting || screenStatus.humanHolder || nativeRunning || (screenStatus.running && screenBusy)

  // Only a click opens Computer. A delayed request must never open a different room.
  const watchDesk = () => {
    if (!screenScope) {return}
    openWorkspace('workbench')
    setScreenRequest({ scope: screenScope, serial: ++screenRequestSerial.current, browser: screenRunning })
  }

  const takeOverScreen = () => {
    if (!screenScope) {return}
    openWorkspace('workbench')
    setScreenRequest({ scope: screenScope, serial: ++screenRequestSerial.current, take: true, browser: true })
  }

  const openThreads = (rootId?: string) => {
    if (!room || !threadRoom) {
      return
    }

    if (workspaceOpen) {
      closeWorkspace()
    }

    setPinnedRoomId(null)
    setThreadView({ roomId: room.id, filter: currentThreadView?.filter ?? 'recent', ...(rootId ? { rootId } : {}) })
  }

  const togglePinnedMessages = () => {
    if (!room || !snapshot.pinnedMessages) {return}

    if (pinsOpen) {
      setPinnedRoomId(null)

      return
    }

    if (workspaceOpen) {closeWorkspace()}
    setThreadView(null)
    setPinnedRoomId(room.id)
  }

  const selectDefaultConversation = () => {
    if (room && !teamSpaceSelected && !appDestination) {
      return
    }

    // The last Chat, else the primary agent's conversation (last-chat.ts): Chat never opens empty.
    const roomId = matrixChatRoomToOpen(snapshot, { anyConversation: true })

    if (roomId) {
      void runMatrixCommand({ kind: 'select', roomId }).catch(fail)
    }
  }

  // Team Space opens on its own last room for the company on screen (screen-selection.ts), never on Chat's: with none
  // remembered it stays on its own home.
  const selectTeamSpaceRoom = () => {
    if (teamSpaceSelected || appDestination) {
      return
    }

    const roomId = matrixTeamSpaceRoomToOpen(snapshot, activeCompanyId)

    if (roomId) {
      const requestId = ++teamSpaceRestoreSeq.current
      pendingTeamSpaceRestore.current = { id: requestId, roomId }
      void runMatrixCommand({ kind: 'select', roomId }).catch(error => {
        if (pendingTeamSpaceRestore.current?.id === requestId) {
          pendingTeamSpaceRestore.current = null
        }

        if (supersededTeamSpaceRestore.current?.id === requestId) {
          supersededTeamSpaceRestore.current = null
        }

        fail(error)
      })
    }
  }

  const toggle = () => {
    // The person decides about the roster from here on; closing the panel will not undo it.
    rosterFoldedForPanel.current = false

    if (compact) {
      setDrawerOpen(open => !open)
    } else {
      setSidebarShowing(showing => !showing)
    }
  }

  const focusRosterSearch = () => {
    if (room && teamSpaceSelected) {
      homeEscapeRoomId.current = room.id
    }

    setWorkplaceActive(false)
    setDriveActive(false)

    if (compact) {
      setDrawerOpen(true)
    } else {
      setSidebarShowing(true)
    }

    if (paletteFocusFrame.current !== null) {
      cancelAnimationFrame(paletteFocusFrame.current)
    }

    paletteFocusFrame.current = requestAnimationFrame(() =>
      document.querySelector<HTMLInputElement>('[data-atum-roster] input')?.focus()
    )
  }

  const togglePalette = () => {
    if (!paletteVisible) {
      paletteReturnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
      paletteFocusTarget.current = null
    }

    setPaletteOpen(!paletteVisible)
  }

  const roomAgent =
    room?.assistant && isAssistantRoom(room, roomView.identity?.userId, roomView.assistant?.userId)
      ? snapshot.agents?.find(agent => agent.userId === roomView.assistant?.userId)
      : undefined

  // ⌘N opens New message, the roster's start sheet (the same as its "+"), when the feature is
  // on. The kill switch preserves the old fresh-room path so a rollback changes no legacy
  // interaction.
  const newMessage = () => {
    if (room && teamSpaceSelected) {
      homeEscapeRoomId.current = room.id
    }

    setWorkplaceActive(false)
    setDriveActive(false)

    if (AGENT_ONE_CONVERSATION) {
      newMessageOpen.current?.()
    } else {
      void rosterOpen.current?.(true, roomAgent && !roomAgent.isDefault ? roomAgent.userId : undefined)
    }
  }

  const workplaceOnRail = railSurfaceState('teamSpace', surfaces) === 'on'
  // Workplace as the rail's place (not a page opened from Settings, which is a side trip). Never under Work: Team Space's
  // shortcuts, palette channels and ⌘N stand down on the Personal Work screen (REQ-SPACE-WORK-SPLIT-01).
  const workplaceOnScreen = workplaceActive && workplaceOnRail && !settingsTrip && !workOnScreen
  // The chat's side panel belongs to the chat (REQ-DESKTOP-SHELL-POLISH-ISOLATION-01): on Work it stays mounted, so
  // its tabs survive, but is never shown — docked, compact drawer or expanded — never covers the Work view, and its
  // keyboard (Escape) and native views stand down. Coming back to the chat shows it again.
  const chatWorkspaceShown = workspaceOpen && !workOnScreen
  const chatWorkspaceOverFrame = workspaceOverFrame && !workOnScreen
  const chatInfoShown = infoShown && !workOnScreen

  const railDestination: MatrixNavScreen = workOnScreen
    ? 'work'
    : driveActive
      ? 'drive'
      : workplaceOnScreen
        ? 'workplace'
        : // An open app is one of the store's: the rail keeps that place, not Home.
          snapshot.destination?.kind === 'discover' || (snapshot.apps && snapshot.destination?.kind === 'app')
          ? 'discover'
          : 'chat'

  // The chat actually on screen, for the call layer (MatrixRTC D3): none while Work, Drive, Discover or Team Space
  // is, though `snapshot.roomId` keeps the chat behind them. Only then does a call show full over its chat.
  const visibleChatRoomId =
    railDestination === 'chat' && conversationShellVisible && !appDestination ? room?.id : undefined

  const workRoomId = useRef(room?.id)

  // Opening another conversation from anywhere (the palette, a notification) leaves Work for it; Work going
  // away (sign-out, another account) closes the page.
  useEffect(() => {
    const previous = workRoomId.current
    workRoomId.current = room?.id

    // The first conversation picked at start is not a choice to leave Work, and neither is a Team Space restore that
    // was already superseded before it landed (REQ-SPACE-WORK-SPLIT-01).
    if (previous && room?.id && previous !== room.id && room.id !== supersededTeamSpaceRestore.current?.roomId) {
      setWorkActive(false)
    }
  }, [room?.id])
  useEffect(() => {
    // Null, not "not read yet": main said this account has no Work here.
    if (work === null) {
      setWorkActive(false)
    }
  }, [work])

  // Native Work pet navigation requests (`window.atumWork.openPetStore` and the pop-out overlay menu).
  useEffect(() => {
    const display = window.atumMatrix?.petDisplay

    if (!display) {
      return
    }

    return display.onAction(request => {
      if (request.action === 'store' || request.action === 'change') {
        $matrixStoreShelfRequest.set('pets')
        setWorkActive(false)
        setSettingsTrip(undefined)
        setWorkplacePage(undefined)
        setDriveActive(false)
        setWorkplaceActive(false)
        void runMatrixCommand({ kind: 'discoverApps' }).catch(() => $matrixStoreShelfRequest.set(null))

        return true
      }

      if (request.action === 'settings' || request.action === 'size') {
        setSettingsPane('work')
        setSettingsOpen(true)

        return true
      }

      if (request.action === 'work') {
        setSettingsTrip(undefined)
        setWorkplacePage(undefined)
        setDriveActive(false)
        setWorkplaceActive(false)
        setWorkActive(true)
        void window.atumMatrix?.work?.open().catch(() => {})

        return true
      }

      return false
    })
  }, [])

  // The window header follows the transcript: over Workplace it names the company channel only while the
  // workspace says that channel is what is on screen, and names Workplace for an overview or another company.
  const teamSpaceChannelHeaded = workplaceOnScreen
    ? teamSpaceChannelOpen && teamSpaceTranscriptVisible
    : conversationShellVisible

  // The open chat's header (and so its background picker) is on screen: the same rule that mounts it.
  const conversationHeaderShown =
    conversationShellVisible && teamSpaceChannelHeaded && !founderDraftShown && !driveActive && !appDestination

  // The title bar names an assistant's own chat: the cloud or Mac icon follows its name, one icon
  // (agent-home-control.tsx MatrixAgentTitlePlace). It is the D1 popover's trigger while a Mac home or
  // a move needs it, and otherwise a plain icon the name's button is described by.
  const titlePlaceShown = Boolean(
    profileAgent &&
      room &&
      conversationShellVisible &&
      !workplaceOnScreen &&
      !driveActive &&
      !appDestination &&
      !notesSelfBound &&
      !roomBot
  )

  const titlePlaceDescribes =
    titlePlaceShown &&
    Boolean(profileAgent) &&
    !agentTitleHomeControlShown(profileAgent!, window.atumMatrix.agentHome, cloudOnly)

  // The workspace's selected company and its authoritative channel directory scope ⌘K and the shortcuts.
  const activeCompanyId = useStore($companyChannelCompanyId)
  const companyOrder = useStore($companyChannelOrder)

  // A chat is on screen (not Workplace, Drive, the Store or an app): its header can search it.
  const chatShown = Boolean(room && !founderDraftShown && conversationShellVisible && !driveActive && !appDestination)

  const conversationLook = useMemo(
    () =>
      room && chatShown
        ? resolveConversationLook({
            snapshot,
            room,
            appearance: lookAppearance,
            accountData: lookPreview?.roomId === room.id ? lookPreview.look : room.look
          })
        : null,
    [chatShown, lookAppearance, lookPreview, room, snapshot]
  )

  useEffect(() => {
    if (!room || !teamSpaceSelected) {
      homeEscapeRoomId.current = null

      return
    }

    // A notification or deep link into a validated company room enters Team
    // Space. Clicking Home marks this exact room as an intentional escape until
    // the personal-room selection arrives, so it cannot bounce back or leak. Work keeps its screen: a Team Space room
    // left selected never re-arms Team Space under it (REQ-SPACE-WORK-SPLIT-01); leaving Work re-runs this.
    if (homeEscapeRoomId.current !== room.id && !settingsTrip && !driveActive && !appDestination && !workOnScreen) {
      setWorkplaceActive(true)
    }
  }, [appDestination, driveActive, room, settingsTrip, teamSpaceSelected, workOnScreen])

  // The other way (REQ-DESKTOP-SHELL-POLISH-ISOLATION-01): a personal chat selected while Team Space is on screen (a
  // notification, a link, the palette) is Chat's, so the window goes to Chat rather than leave Team Space on its home
  // with the chat nowhere. Only a new selection counts: entering Team Space with no room of its own to restore keeps
  // the personal selection under Team Space's home. The personal "You" notes are Chat's too; a company's notes stay.
  const workplaceSelectedRoomId = useRef(room?.id)
  useEffect(() => {
    const previous = workplaceSelectedRoomId.current
    workplaceSelectedRoomId.current = room?.id

    if (
      workplaceActive && room && room.id !== previous && room.membership === 'join' && !teamSpaceSelected &&
      !settingsTrip && !driveActive && !appDestination
    ) {
      setWorkplaceActive(false)
    }
  }, [appDestination, driveActive, room, settingsTrip, teamSpaceSelected, workplaceActive])

  // The rail's badges (layout r2 G, owner 2026-11-24): they replace the bell. An assistant that asks for
  // the person counts on Chat beside the chats that wait; Drive shows a red dot for a problem only they can fix.
  const attentionNow = useMatrixAttentionNow(snapshot)
  const attentionItems = matrixAttentionItems(snapshot, attentionNow)
  const railCopy = useRailBadgeCopy()
  const driveRailView = useMatrixDriveRailView(window.atumMatrix?.drive)
  const workAttention = useMatrixWorkAttention(window.atumMatrix?.work)
  const storeSeenAt = useMatrixStoreSeen(snapshot.identity?.userId ?? '', storeOpen)

  const railBadges = {
    home: matrixChatRailBadge(
      snapshot.rooms,
      attentionItems.filter(item => item.kind === 'agent' || item.kind === 'plan_sign_in').length,
      railCopy
    ),
    drive: matrixDriveRailBadge(driveRailView, railCopy.driveProblem),
    discover: matrixStoreRailBadge(snapshot.store, storeSeenAt, railCopy.storeArrived)
  }

  const workRailBadge = matrixWorkRailBadge(workAttention, railCopy)

  // The bell is gone (owner, 2026-11-24): what only it could act on (another device asking for approval,
  // a sign-in elsewhere, a damaged device, the room an assistant's listening stopped in) sits at the top of
  // the rail's account face, which wears a red dot while an item waits.
  const attentionShown = attentionItems.length > 0

  const attentionSummary = useMatrixAttentionSummary(snapshot, principal => {
    const agent = snapshot.agents?.find(each => each.principal === principal)

    return agent ? matrixRosterAgentName(agent, shell.assistantName) : shell.assistantName
  })

  // The rail's destination change, shared by the rail and the title bar's ← →.
  const changeDestination = (destination: AtumShellDestination) => {
    const pendingRestore = pendingTeamSpaceRestore.current
    pendingTeamSpaceRestore.current = null

    if (destination !== 'workplace' && pendingRestore && room?.id !== pendingRestore.roomId) {
      homeEscapeRoomId.current = pendingRestore.roomId
      supersededTeamSpaceRestore.current = pendingRestore
    } else if (destination === 'workplace') {
      supersededTeamSpaceRestore.current = null
    }

    setWorkActive(destination === 'work')
    setSettingsTrip(undefined)
    setWorkplacePage(undefined)
    setDriveActive(destination === 'drive')

    if (destination === 'chat' && room && teamSpaceSelected) {
      homeEscapeRoomId.current = room.id
    }

    setWorkplaceActive(destination === 'workplace')

    if (destination === 'discover' && snapshot.apps) {
      void runMatrixCommand({ kind: 'discoverApps' }).catch(fail)
    } else if (destination === 'chat') {
      selectDefaultConversation()
    } else if (destination === 'workplace') {
      selectTeamSpaceRoom()
    }
  }

  // A Team Space restore landing: done while Team Space is still on screen; superseded by a newer screen choice, it
  // hands Chat back its own room (the escape above already kept the window off Team Space).
  useEffect(() => {
    if (!room) {
      return
    }

    if (room.id === pendingTeamSpaceRestore.current?.roomId) {
      pendingTeamSpaceRestore.current = null
    }

    if (room.id === supersededTeamSpaceRestore.current?.roomId) {
      supersededTeamSpaceRestore.current = null

      if (railDestination === 'chat') {
        selectDefaultConversation()
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the selected room's arrival is the only trigger.
  }, [room?.id])

  // The neutral right panel's screen and whether it is open (layout r2 §2), remembered per screen.
  const rightPanels = useStore($matrixRightPanel)

  const neutralPanelScreen: MatrixRightPanelScreen | null =
    railDestination === 'workplace' || railDestination === 'drive' || railDestination === 'discover'
      ? railDestination
      : null

  const neutralPanelOpen = Boolean(neutralPanelScreen && rightPanels[neutralPanelScreen])

  const driveLocation = useStore($matrixDriveLocation)
  // A folder inside a place is Drive's own history (its ← → step it first); the window keeps the place.
  const lastDrivePlace = useRef<ReturnType<typeof currentDrivePlace>>(null)
  const drivePlace = currentDrivePlace(driveDestination, driveLocation) ?? lastDrivePlace.current
  lastDrivePlace.current = drivePlace

  const navEntry: MatrixNavEntry | null = !snapshot.identity
    ? null
    : railDestination === 'chat'
      ? { screen: 'chat', ...(room && !teamSpaceSelected ? { roomId: room.id } : {}) }
      : railDestination === 'workplace'
        ? { screen: 'workplace', ...(room && teamSpaceSelected ? { roomId: room.id } : {}) }
        : railDestination === 'discover'
          ? { screen: 'discover', shelf: storeShelf }
          : railDestination === 'drive'
            ? {
                screen: 'drive',
                ...(drivePlace
                  ? { place: drivePlace.kind === 'folder' ? `folder:${drivePlace.name}` : drivePlace.kind }
                  : {})
              }
            : { screen: 'work' }

  const navKey = navEntry ? JSON.stringify(navEntry) : ''

  useEffect(() => {
    if (navEntry) {
      recordMatrixNav(navEntry)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `navKey` is the entry's identity.
  }, [navKey])

  // A new account starts a new history: the old one names rooms this account can't open.
  useEffect(() => resetMatrixNav(), [snapshot.identity?.userId])

  const goToNav = (entry: MatrixNavEntry) => {
    if (entry.screen !== railDestination) {
      changeDestination(entry.screen === 'chat' && entry.roomId ? 'chat' : entry.screen)
    }

    if ((entry.screen === 'chat' || entry.screen === 'workplace') && entry.roomId && entry.roomId !== snapshot.roomId) {
      const target = snapshot.rooms.find(each => each.id === entry.roomId && each.membership === 'join')

      if (target) {
        void runMatrixCommand({ kind: 'select', roomId: target.id }).catch(fail)
      }
    }

    if (entry.screen === 'discover' && entry.shelf) {
      setStoreShelf(entry.shelf as typeof storeShelf)
    }

    if (entry.screen === 'drive' && entry.place) {
      if (entry.place === 'recents') {
        setDriveDestination('recents')
        requestMatrixDriveIntent({ kind: 'root' })
      } else {
        setDriveDestination('all')
        requestMatrixDriveIntent(
          entry.place.startsWith('folder:') ? { kind: 'folder', name: entry.place.slice(7) } : { kind: 'root' }
        )
      }
    }
  }

  const goToNavRef = useRef(goToNav)
  goToNavRef.current = goToNav

  useEffect(() => {
    setMatrixNavHandler(entry => goToNavRef.current(entry))

    return () => setMatrixNavHandler(null)
  }, [])

  // Unread and mentions across the company's channels, for the rail's Workplace icon.
  const roomsBadge = companyRoomsBadge(snapshot.rooms)
  // Company invitations addressed to this person count there too: an invitation is not a room, so without this it
  // would wait unseen until Team space is opened. The invitee's own directory is read on sign-in and on focus.
  const inviteCount = pendingCompanyInvites.length

  const roomMentions = roomsBadge?.kind === 'mention' ? roomsBadge.count : 0

  // One count on the icon, as Slack sums its badge; the label names both kinds when both are there.
  const workplaceBadge = inviteCount > 0
    ? { mentions: inviteCount + roomMentions,
        label: roomMentions > 0
          ? `${matrixTeamSpaceCopy(locale).inviteSheet.railInvitations} · ${rosterCopy.mentions}`
          : matrixTeamSpaceCopy(locale).inviteSheet.railInvitations }
    : roomsBadge
      ? { mentions: roomsBadge.kind === 'mention' ? roomsBadge.count : 0,
          label: roomsBadge.kind === 'mention' ? rosterCopy.mentions : rosterCopy.newMessages }
      : undefined

  // Workplace channels, in the sidebar's own order; Home is never part of this walk.
  const openCompanyChannelRoom = (roomId: string) => {
    clearMatrixHistoryReveal(undefined, 'company')
    void runMatrixCommand({ kind: 'select', roomId }).catch(fail)
  }

  const stepCompanyChannel = (direction: 1 | -1, unreadOnly: boolean) => {
    const target = neighbouringCompanyChannel(
      companyOrder,
      companyPaletteChannels(snapshot.rooms, activeCompanyId, companyOrder),
      room?.companyChannel ? room.id : undefined,
      direction,
      unreadOnly
    )

    if (target) {
      openCompanyChannelRoom(target)
    }
  }

  const shellHandlers = {
    'nav.commandPalette': togglePalette,
    // The app's Settings command opens like the avatar: General, with the full index.
    'nav.settings': () => {
      setSettingsPane('general')
      setSettingsOpen(true)
    },
    'view.toggleSidebar': toggle,
    'view.toggleRightSidebar': () =>
      pinsOpen ? setPinnedRoomId(null) : currentThreadView ? setThreadView(null) : workspaceOpen ? closeSidePanel() : openSidePanel(),
    'session.focusSearch': focusRosterSearch,
    ...(workplaceOnScreen && snapshot.state === 'ready'
      ? {
          'nav.channelPrev': () => stepCompanyChannel(-1, false),
          'nav.channelNext': () => stepCompanyChannel(1, false),
          'nav.channelUnreadPrev': () => stepCompanyChannel(-1, true),
          'nav.channelUnreadNext': () => stepCompanyChannel(1, true),
          // ⌘⌥1…⌘⌥9 and ⌘⌥↑/↓ between companies: the workspace knows the companies, so it is asked.
          ...companyShortcutHandlers()
        }
      : {}),
    ...(snapshot.assistant && snapshot.state === 'ready'
      ? {
          // ⌘N runs the open screen's first New item (layout r2 §4); Chat's New message otherwise.
          'session.new': () => {
            const own = (workplaceOnScreen || driveActive) && $matrixScreenNew.get()

            if (own) {
              own()
            } else {
              newMessage()
            }
          }
        }
      : {}),
    ...(chatShown ? { 'chat.find': () => chatSearchOpen.current?.() } : {})
  }

  useShellShortcuts({ enabled: signedIn && !paletteBlocked, paletteOpen: paletteVisible, handlers: shellHandlers })

  // The palette finds what you can do and who and what you can open (launch night).
  const paletteTitle = (value: MatrixRoom) =>
    matrixChatTitle(value, { locale, untitled: t.atum.roster.untitledChat, chatOn: chat.chatOn })

  const openFromPalette = (roomId: string) => {
    if (room && teamSpaceSelected) {
      homeEscapeRoomId.current = room.id
    }

    setWorkplaceActive(false)
    setDriveActive(false)
    setDrawerOpen(false)
    void runMatrixCommand({ kind: 'select', roomId }).catch(fail)
  }

  const paletteRoster: MatrixRosterProjection = paletteVisible
    ? projectMatrixRoster(snapshot)
    : { groups: [], rest: [], requests: [] }

  // The company's channels are offered only while Workplace is on screen: Home stays Home.
  const paletteChannels: MatrixPaletteAction[] =
    paletteVisible && workplaceOnScreen
      ? companyPaletteChannels(snapshot.rooms, activeCompanyId, companyOrder).map(value => ({
          id: `channel:${value.id}`,
          group: 'channels' as const,
          label: paletteTitle(value),
          keywords: [value.name],
          icon: (
            <span
              aria-hidden
              className="grid size-5 shrink-0 place-items-center rounded-md bg-(--atum-sunk) text-(--atum-ink-muted)"
            >
              <Hash className="size-3" />
            </span>
          ),
          run: () => openCompanyChannelRoom(value.id)
        }))
      : []

  const paletteActions: MatrixPaletteAction[] = [
    ...(shellHandlers['session.new']
      ? [
          {
            id: 'session.new',
            label: AGENT_ONE_CONVERSATION
              ? agentConversationCopy(locale).newMessage
              : roomAgent && !roomAgent.isDefault
                ? chat.newChatWith(matrixRosterAgentName(roomAgent, shell.assistantName))
                : t.atum.agents.newChat,
            run: newMessage
          }
        ]
      : []),
    {
      id: 'nav.settings',
      label: shell.settings,
      run: () => {
        paletteFocusTarget.current = () =>
          document.querySelector<HTMLElement>('[data-matrix-settings]:not([hidden]) [aria-current="page"]')?.focus()
        shellHandlers['nav.settings']()
      }
    },
    // Settings sections by name and by their old labels ("Subscriptions", "Your Macs", "Protons", "About"…): shown only
    // once something is typed, each opens its section directly (plan slice 2, "Discovery").
    ...(Object.entries(SETTINGS_SEARCH_ALIASES) as [SettingsSectionId, { pane: MatrixSettingsPane; keywords: readonly string[] }][]).map(
      ([section, alias]) => {
        const index = settingsIndexCopy(locale)

        return {
          id: `settings.${section}`,
          keywords: [index.sections[section], ...alias.keywords],
          label: `${index.title} › ${index.sections[section]}`,
          run: () => {
            setAccountMenuOpen(false)
            setSettingsPane(alias.pane)
            setSettingsOpen(true)
          },
          searchOnly: true
        }
      }
    ),
    {
      id: 'session.focusSearch',
      label: t.atum.roster.search,
      run: () => {
        paletteFocusTarget.current = focusRosterSearch
        focusRosterSearch()
      }
    },
    ...(chatShown
      ? [
          {
            id: 'chat.find',
            label: chatSearch.search,
            run: () => {
              paletteFocusTarget.current = () => chatSearchOpen.current?.()
            }
          }
        ]
      : []),
    { id: 'view.toggleSidebar', label: sidebarToggleLabel, run: toggle },
    {
      id: 'view.toggleRightSidebar',
      label: workspaceOpen || currentThreadView || pinsOpen ? chat.hideSidePanel : chat.showSidePanel,
      run: shellHandlers['view.toggleRightSidebar']
    },
    // An assistant is found once, as its one conversation (its marked main): never its rooms.
    ...paletteRoster.groups.map(({ agent, rooms }) => {
      const name = matrixRosterAgentName(agent, shell.assistantName)

      const next = matrixAgentConversationRoom(
        rooms,
        resolveProjectedConversation(rooms, snapshot.identity?.userId, agent.userId).main
      )

      return {
        id: `assistant:${agent.principal}`,
        group: 'assistants' as const,
        label: name,
        adornment: agent.isDefault ? <MainAgentBadge /> : undefined,
        icon: (
          <AtumAssistantAvatar
            brand={agent.isDefault}
            className="size-5 shrink-0 rounded-md text-[0.625rem] leading-none"
            id={agent.principal}
            name={name}
          />
        ),
        run: () => {
          if (next) {
            openFromPalette(next.id)
          } else {
            if (room && teamSpaceSelected) {
              homeEscapeRoomId.current = room.id
            }

            setWorkplaceActive(false)
            setDriveActive(false)
            void rosterOpen.current?.(true, agent.isDefault ? undefined : agent.userId)
          }
        }
      }
    }),
    ...paletteChannels,
    ...[
      ...paletteRoster.rest,
      // An official bot's chat is drawn in its roster row, not among the chats; still found
      // here, unless the person deleted it.
      ...(paletteRoster.apps ?? []).flatMap(({ room }) => (room && !room.appBot?.hidden ? [room] : []))
    ]
      .filter(value => value.membership === 'join' || value.membership === 'invite')
      .map(value => {
        const title = paletteTitle(value)

        return {
          id: `room:${value.id}`,
          group: value.direct && !value.assistant ? ('people' as const) : ('chats' as const),
          label: title,
          keywords: [value.name, value.firstLine ?? ''].filter(Boolean),
          icon: (
            <AtumAssistantAvatar
              className="size-5 shrink-0 rounded-md text-[0.625rem] leading-none"
              face={matrixRoomAvatarFace(value, appFaceUsers)}
              id={value.id}
              name={title}
            />
          ),
          run: () => openFromPalette(value.id)
        }
      })
  ]

  const notice =
    snapshot.error === 'matrix_sign_out_pending'
      ? copy.signOutPending
      : snapshot.error === 'matrix_signed_out'
        ? copy.sessionExpired
        : snapshot.error === 'matrix_direct_mapping_pending'
          ? conversation.directMapping
          : snapshot.error === 'matrix_disk_full'
            ? launch.diskFullHelp
            : matrixChatFailureCopy(error ?? 'generic', chat, locale, failureSubject)

  const setupCooldown =
    matrixSetupCooldown(snapshot.readiness) === undefined
      ? undefined
      : matrixReadinessCopy(snapshot.readiness!, snapshot.startup, shell, shell.startupSignedIn, locale)

  // Stable callbacks for memoized `MatrixRoster` and `Conversation` so unrelated shell updates never break memoization.
  const accountLatestRef = useRef({
    changeDestination,
    closeWorkspace,
    currentWorkbenchScope,
    openAgentConnections,
    openOwnModel,
    openPlanSignIn,
    openWorkspace,
    revealDocument,
    snapshot,
    switchDefaultToAtum,
    takeOverScreen,
    toggle,
    watchDesk,
    workspaceOpen
  })
  accountLatestRef.current = {
    changeDestination,
    closeWorkspace,
    currentWorkbenchScope,
    openAgentConnections,
    openOwnModel,
    openPlanSignIn,
    openWorkspace,
    revealDocument,
    snapshot,
    switchDefaultToAtum,
    takeOverScreen,
    toggle,
    watchDesk,
    workspaceOpen
  }

  const handleRosterAppInfo = useCallback((app: AppDescriptor) => {
    setDrawerOpen(false)
    openAssistantCard({ kind: 'app', appId: app.app_id })
  }, [])

  const handleRosterCloseDrawer = useCallback(() => setDrawerOpen(false), [])

  const handleRosterConversationCreated = useCallback(() => {
    setWorkplaceActive(false)
    setDriveActive(false)
    setDrawerOpen(false)
  }, [])

  const handleRosterEditAgent = useCallback((agent: MatrixAgentView, focus?: 'name') => {
    setDrawerOpen(false)
    openAssistantCard({ kind: 'agent', principal: agent.principal, ...(focus ? { focus } : {}) })
  }, [])

  const handleRosterNavigate = useCallback(() => {
    setWorkplaceActive(false)
    setDriveActive(false)
  }, [])

  const handleRosterOpenDiscover = useCallback(() => {
    accountLatestRef.current.changeDestination('discover')
  }, [])

  const handleRosterOpenSettings = useCallback(() => {
    // The Chat gear opens Settings › Screens › Chat, never the last remembered section.
    setSettingsPane('chat')
    setSettingsOpen(true)
  }, [])

  const handleRosterSearchThread = useCallback((roomId: string, rootId: string) => {
    setThreadView({ roomId, rootId, filter: 'recent' })
  }, [])

  const handleRosterToggle = useCallback(() => {
    accountLatestRef.current.toggle()
  }, [])

  const rosterTitleBarArrows = useMemo(() => <MatrixNavArrows />, [])

  const handleConversationAppAction = useCallback((appId: string, routeId: string, startParam?: string) => {
    const serial = ++appRouteRequestSerialRef.current
    setAppRouteRequest({
      appId,
      routeId,
      ...(startParam ? { startParam } : {}),
      scope: accountLatestRef.current.currentWorkbenchScope,
      serial
    })
    accountLatestRef.current.openWorkspace()
  }, [])

  const handleConversationBackToAtum = useCallback(
    () => accountLatestRef.current.switchDefaultToAtum?.(),
    []
  )

  const handleConversationCheckInSettings = useCallback(() => {
    // Check-ins and the pet are the assistant's own: its card is where they change.
    const agent = primaryAgent(accountLatestRef.current.snapshot)

    if (agent) {
      openAssistantCard({ kind: 'agent', principal: agent.principal })

      return
    }

    setSettingsPane('assistants')
    setSettingsOpen(true)
  }, [])

  const handleConversationClosePins = useCallback(() => setPinnedRoomId(null), [])
  const handleConversationCloseThreads = useCallback(() => setThreadView(null), [])

  const roomAgentPrincipalForSettings = room?.agentPrincipal

  const handleConversationModelSettings = useCallback(() => {
    if (roomAgentPrincipalForSettings) {
      accountLatestRef.current.openAgentConnections(roomAgentPrincipalForSettings)
    }
  }, [roomAgentPrincipalForSettings])

  const handleConversationOwnModel = useCallback(() => accountLatestRef.current.openOwnModel(), [])
  const handleConversationPlanSignIn = useCallback(() => accountLatestRef.current.openPlanSignIn(), [])
  const handleConversationPreview = useCallback(() => accountLatestRef.current.revealDocument(), [])

  const handleConversationRestoreMessages = useCallback(() => {
    setSettingsPane('recovery')
    setSettingsOpen(true)
  }, [])

  const handleConversationReviewDevices = useCallback((thisMac: boolean) => {
    $matrixDeviceToShow.set(thisMac ? (accountLatestRef.current.snapshot.identity?.deviceId ?? null) : null)
    setSettingsPane('signedInDevices')
    setSettingsOpen(true)
  }, [])

  const handleConversationSent = useCallback(() => setError(null), [])

  const handleConversationSubscriptions = useCallback(() => {
    // Every connect affordance lands on the one account-scoped Connections page, at its AI plans.
    setSettingsPane('aiPlans')
    setSettingsOpen(true)
  }, [])

  const handleConversationThreadViewChange = useCallback((next: MatrixThreadView) => {
    if (accountLatestRef.current.workspaceOpen) {
      accountLatestRef.current.closeWorkspace()
    }

    setPinnedRoomId(null)
    setThreadView(next)
  }, [])

  const handleConversationWatchDesk = useCallback(() => accountLatestRef.current.watchDesk(), [])
  const handleConversationTakeOverScreen = useCallback(() => accountLatestRef.current.takeOverScreen(), [])

  const screenPromptActive = Boolean(deskEligible && screenShown && screenStatus.running && !screenTabActive && screenWaiting)

  const conversationScreenPrompt = useMemo(
    () => (screenPromptActive ? { onTakeControl: handleConversationTakeOverScreen } : undefined),
    [handleConversationTakeOverScreen, screenPromptActive]
  )

  if (!snapshot.identity) {
    // Nothing is known before main's first snapshot, so nothing here may claim signed out
    // (main shows the window only once it has that answer: window-launch.ts).
    if (!settled) {
      return <div aria-hidden className="atum-shell h-dvh atum-window-ground" data-matrix-unsettled />
    }

    return (
      <MatrixAuthGate
        clearError={() => setError(null)}
        error={error !== null}
        fail={fail}
        snapshot={snapshot}
      />
    )
  }

  // Whether the title bar's leading cluster sits in the main header (no left panel beside it) or
  // on the left panel's own top row (owner, 2026-11-13).
  const titleBarLeads = compact || !sidebarShowing || workplaceOnScreen || workOnScreen
  const workBand = workCopy(locale).band

  // The bell is gone (owner, 2026-11-24). What waits for the person sits at the top of the rail's
  // account face, which wears a red dot meanwhile (attention-indicator.tsx).
  const attentionAgentName = (principal: string) => {
    const agent = snapshot.agents?.find(each => each.principal === principal)

    return agent ? matrixRosterAgentName(agent, shell.assistantName) : shell.assistantName
  }

  const attentionSection = attentionShown ? (
    <MatrixAttentionSection
      agentName={attentionAgentName}
      onDone={() => setAccountMenuOpen(false)}
      onOpen={openAttention}
      snapshot={snapshot}
    />
  ) : undefined


  // The rail can retain a cached state. changeDestination also needs a live app workspace.
  const discoverOpenable = Boolean(snapshot.apps) && ['on', 'needs_setup'].includes(railSurfaceState('discover', surfaces))

  const personalContactsActive =
    !workplaceActive && !driveActive && !storeOpen && !workOnScreen && !appDestination

  const conversationRoster = (
    <MatrixRosterSliceHost
      assistantOpening={assistantOpening}
      cloudOnly={cloudOnly}
      compact={compact}
      createdAssistantRoomId={createdAssistantRoomId}
      facts={facts}
      fail={fail}
      newMessageRef={newMessageOpen}
      onAppInfo={handleRosterAppInfo}
      onAssistantOpeningChange={setAssistantOpening}
      onCloseDrawer={handleRosterCloseDrawer}
      onConversationCreated={handleRosterConversationCreated}
      onCreatedAssistantRoomIdChange={setCreatedAssistantRoomId}
      onEditAgent={handleRosterEditAgent}
      onNavigate={handleRosterNavigate}
      onOpenDiscover={discoverOpenable ? handleRosterOpenDiscover : undefined}
      onOpenSettings={handleRosterOpenSettings}
      onSearchThread={handleRosterSearchThread}
      onToggle={handleRosterToggle}
      openRef={rosterOpen}
      personalContactsActive={personalContactsActive}
      titleBarAction={titleBarLeads ? null : rosterTitleBarArrows}
    />
  )

  const roster = storeOpen ? (
    <MatrixStoreSidebar
      compact={compact}
      onOpenSettings={() => {
        setSettingsPane('store')
        setSettingsOpen(true)
      }}
      onQueryChange={setStoreQuery}
      onShelfChange={next => {
        setStoreShelf(next)

        if (compact) {
          setDrawerOpen(false)
        }
      }}
      onTopUp={snapshot.checkout ? openTopUp : undefined}
      query={storeQuery}
      shelf={storeShelf}
      titleBarAction={titleBarLeads ? null : <MatrixNavArrows />}
      windowControls={
        <AtumWindowControlsSurface
          onToggleSidebar={toggle}
          reserveLights={!facts.isFullscreen && Boolean(facts.windowButtonPosition)}
          sidebarLabel={t.atum.chat.closeSidebar}
        />
      }
    />
  ) : (
    conversationRoster
  )

  const driveRoster = (
    <MatrixDriveSidebar
      compact={compact}
      current={driveDestination}
      onOpenSettings={() => {
        setSettingsPane('drive')
        setSettingsOpen(true)
      }}
      onSelect={setDriveDestination}
      titleBarAction={titleBarLeads ? null : <MatrixNavArrows />}
      windowControls={
        <AtumWindowControlsSurface
          onToggleSidebar={toggle}
          reserveLights={!facts.isFullscreen && Boolean(facts.windowButtonPosition)}
          sidebarLabel={sidebarToggleLabel}
        />
      }
    />
  )

  const conversationContent =
    !appDestination &&
    (founderDraftShown ? (
      <FounderDraftChat snapshot={snapshot} />
    ) : room ? (
      <ConversationSliceHost
        blocked={assistantOpeningBlocksRoom(assistantOpening, room, snapshot.identity?.userId)}
        cloudOnly={cloudOnly}
        compact={compact}
        fail={fail}
        key={room.id}
        onAppAction={handleConversationAppAction}
        onBackToAtum={roomAgent?.isDefault && switchDefaultToAtum ? handleConversationBackToAtum : undefined}
        onCheckInSettings={handleConversationCheckInSettings}
        onClosePins={handleConversationClosePins}
        onCloseThreads={handleConversationCloseThreads}
        onModelSettings={
          window.atumMatrix.pages &&
          room.agentPrincipal &&
          (() => {
            const agent = snapshot.agents?.find(each => each.principal === room.agentPrincipal)

            return !agent || matrixAgentNeedsLocalSetup(agent, cloudOnly)
          })()
            ? handleConversationModelSettings
            : undefined
        }
        onOwnModel={handleConversationOwnModel}
        onPlanSignIn={handleConversationPlanSignIn}
        onPreview={handleConversationPreview}
        onRestoreMessages={handleConversationRestoreMessages}
        onReviewDevices={handleConversationReviewDevices}
        onSent={handleConversationSent}
        onSubscriptions={handleConversationSubscriptions}
        onThreadViewChange={handleConversationThreadViewChange}
        onWatchDesk={
          deskEligible && (window.atumMatrix.agentComputer || (screenShown && screenRunning))
            ? handleConversationWatchDesk
            : undefined
        }
        pinsOpen={pinsOpen}
        screenPrompt={conversationScreenPrompt}
        settled={settled}
        threadView={currentThreadView}
      />
    ) : matrixFirstRunPlace(snapshot) ? (
      <MatrixFirstRunPanel
        fail={fail}
        key={`${snapshot.identity?.userId ?? ''}:${snapshot.identity?.deviceId ?? ''}:panel`}
        name={matrixPrimaryAgentName(snapshot, shell.assistantName)}
        snapshot={snapshot}
      />
    ) : snapshot.agentRoster?.state === 'ready' && (matrixLaunchNoticeKind(snapshot.readiness) === 'starting' ||
      matrixLaunchNoticeKind(snapshot.readiness) === 'blocked') ? (
      <MatrixLaunchNotice
        cloudOnly={cloudOnly}
        fail={fail}
        name={matrixPrimaryAgentName(snapshot, shell.assistantName)}
        onBackToAtum={switchDefaultToAtum}
        onOwnModel={openOwnModel}
        onPlanSignIn={openPlanSignIn}
        snapshot={snapshot}
        variant="panel"
      />
    ) : (
      <EmptyState className="m-auto p-8" description={copy.noRoomHelp} title={copy.noRoom} />
    ))

  // The window's notice bands. They sit at the top of the main column, never above a sidebar.
  const statusStack = (
    <div className="mx-auto w-full max-w-[700px] shrink-0 px-10 empty:hidden" data-matrix-status-stack>
      <CallJoinBanner
        roomId={room && !room.assistant && !isCompanyRoom(room) && !isCompanyConversationRoom(room) ? room.id : undefined}
      />
      {/* A new sign-in elsewhere is the title bar's attention item (agent-attention.ts),
          never a band here: a band pushes the page under it down. */}
      <ConversationRetryLine
        onRetry={() => {
          if (!snapshot.identity || !profileAgent) {
            return
          }

          void window.atumMatrix
            .command({
              kind: 'agentConversation',
              identity: snapshot.identity,
              agentId: profileAgent.userId,
              action: 'retry',
              ...(profileAgent.conversation?.proposed ? { roomId: profileAgent.conversation.proposed } : {})
            })
            .catch(fail)
        }}
        view={
          !founderDraftShown && !workplaceActive && !driveActive && !appDestination
            ? profileAgent?.conversation
            : undefined
        }
      />
      <HermesPrompts
        conversationVisible={
          !founderDraftShown && conversationShellVisible && !driveActive && !appDestination && Boolean(room)
        }
        fail={fail}
        snapshot={snapshot}
      />
      {/* A person's verification only: main's own checks of agents never reach the
          window (background-verification.ts). */}
      <VerificationPrompt snapshot={snapshot} />
      {snapshot.deviceIsolation?.value === 'signed' && error === 'identity_review' && !settingsOpen && (
        <MatrixPeerIdentityPanel
          onResolved={() => setError(current => (current === 'identity_review' ? null : current))}
          snapshot={snapshot}
        />
      )}
      {/* The chat's offers belong to the chat, never to Drive (Atum Kit review E23). */}
      {!workplaceActive && !driveActive && !appDestination && (
        <MatrixTerminalOffers
          onOpened={(id, scope) => {
            setTerminalRequest({ id, scope, serial: Date.now() })
            openWorkspace()
          }}
          scope={matrixWorkbenchScope(snapshot)}
          snapshot={snapshot}
        />
      )}
      {!workplaceActive && !driveActive && !appDestination && (
        <MatrixWebPreviewOfferCard
          full={workspaceTabCount >= 32}
          offer={snapshot.webPreview}
          onOpened={value => {
            setBrowserRequest(value)
            openWorkspace()
          }}
          roomId={snapshot.roomId}
          scope={matrixWorkbenchScope(snapshot)}
        />
      )}
      {(error || (snapshot.error && snapshot.error !== 'matrix_disk_full')) && (
        <NoticeBand
          role={error === 'invitation_blocked_not_declined' ? 'alert' : 'status'}
          tone={error === 'invitation_blocked_not_declined' ? 'failure' : 'notice'}
        >
          <span className="flex items-start gap-2" data-matrix-failure={error ?? undefined}>
            <span className="min-w-0 flex-1">{notice}</span>
            {error && !snapshot.error && failureRetry && (
              <Button
                className="-my-0.5 shrink-0"
                data-matrix-failure-retry
                onClick={() => {
                  setError(null)
                  failureRetry.run()
                }}
                size="sm"
                type="button"
                variant="text"
              >
                {chat.retry}
              </Button>
            )}
            {error && !snapshot.error && (
              <Tip label={chat.dismiss}>
                <button
                  aria-label={chat.dismiss}
                  className="atum-icon-btn -my-0.5 size-6 shrink-0"
                  onClick={() => setError(null)}
                  type="button"
                >
                  <X aria-hidden className="size-3.5" />
                </button>
              </Tip>
            )}
          </span>
        </NoticeBand>
      )}
      {snapshot.agentCleanupRequired && <NoticeBand tone="notice">{copy.enrollmentOrphaned}</NoticeBand>}
      {/* The window's one device-health band: this Mac's own device repair/control
          offers. Disk-full blocks the composer, so its notice lives with that box. */}
      <MatrixDeviceHealthNotice
        snapshot={{
          deviceAccessRepair: snapshot.deviceAccessRepair,
          deviceDamaged: snapshot.deviceDamaged,
          ownerDeviceRepair: snapshot.ownerDeviceRepair
        }}
      />
      <MatrixApprovalSheet open={approvalSheet.open} snapshot={snapshot} />
      {setupCooldown && (
        <NoticeBand role="status" tone="notice">
          {setupCooldown.title} {setupCooldown.help}
        </NoticeBand>
      )}
    </div>
  )

  return (
    <>
      {/* Settings and the launch are modal: the window behind them is inert, which also keeps
          focus out of it. */}
      <div
        className="contents"
        data-matrix-shell-layer
        inert={
          settingsOpen ||
          startupActive ||
          profileEditorOpen ||
          assistantCardOpen ||
          paletteVisible ||
          undefined
        }
      >
        <CallExperienceHost
          currentRoomId={visibleChatRoomId}
          // Return to call: back to Chats from any screen, on the call's own chat.
          onOpenRoom={roomId => goToNav({ screen: 'chat', roomId })}
        />
        {/* The first stop for the keyboard: straight to the message box (launch night). */}
        {room && !founderDraftShown && conversationShellVisible && !driveActive && !appDestination && !workOnScreen && (
          <a
            className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-1/2 focus:z-[300] focus:-translate-x-1/2 focus:rounded-(--atum-r-button) focus:bg-(--atum-ink) focus:px-3 focus:py-1.5 focus:text-(length:--atum-t-control) focus:text-(--atum-on-accent)"
            data-matrix-skip-link
            href="#matrix-composer"
            onClick={event => {
              event.preventDefault()
              focusMatrixComposer()
            }}
          >
            {chat.skipToComposer}
          </a>
        )}
        {/* The one connect sheet for every plan; Continue closes what covers Work and shows its sign-in screen. */}
        <AccountConnectSheet
          onLeave={() => {
            setSettingsOpen(false)
            setAccountMenuOpen(false)
            setMobileOpen(false)
            closeAssistantCard()
          }}
        />
        <AtumShellFrame
          compact={compact}
          main={() => [
            workOnScreen ? null : <section
              // On an app's ground the content card takes the kit theme of the ground's tone
              // (FlowAppLook: a dark ground gets the kit's dark glass and controls); the title band
              // keeps the window's own theme below.
              className={cn(
                'flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden',
                conversationLook?.ground && (conversationLook.tone === 'dark' ? 'ak-dark' : 'ak-light')
              )}
              data-atum-chat
              data-atum-look={conversationLook?.ground ? 'pack' : undefined}
              data-atum-look-colors={conversationLook?.hasIdentityColors ? true : undefined}
              data-atum-look-tokens={conversationLook?.tokens ? true : undefined}
              data-atum-look-tone={conversationLook?.tone}
              inert={workspaceOverFrame || undefined}
              key="conversation"
              style={conversationLook?.style}
            >
              <AtumMainHeaderSurface
                actions={
                  <>
                    {!workplaceActive &&
                      !driveActive &&
                      !appDestination &&
                      !profileAgent?.home &&
                      profileAgent?.executionPolicy &&
                      window.atumMatrix.executionPolicy &&
                      // Only with a real choice (more than one Mac); the assistant's card has it for everyone.
                      executionPolicyOffersChoice(profileAgent.executionPolicy, cloudOnly) && (
                        <MatrixExecutionPolicyControl
                          agentPrincipal={profileAgent.principal}
                          bridge={window.atumMatrix.executionPolicy}
                          cloudOnly={cloudOnly}
                          memoryNote={profileAgent.memoryNote}
                          view={profileAgent.executionPolicy}
                        />
                      )}
                    {/* Over Workplace the room's actions follow its transcript: a room Shell has not admitted (or no longer
                        admits) shows neither, so a revoked private channel leaves no menu or search behind. */}
                    {conversationShellVisible && teamSpaceChannelHeaded && !founderDraftShown && !driveActive && !appDestination && room && (
                      <ConversationHeaderActions
                        appearance={lookAppearance}
                        cloudOnly={cloudOnly}
                        currentLook={conversationLook?.selection ?? { v: 1, background: { kind: 'default' } }}
                        fail={fail}
                        key={`conversation:${room.id}`}
                        lookPickerRequest={panelLookRequest?.roomId === room.id ? panelLookRequest.serial : undefined}
                        onLookPreview={look => setLookPreview({ roomId: room.id, look })}
                        onPins={snapshot.pinnedMessages ? togglePinnedMessages : undefined}
                        onPreview={revealDocument}
                        onThreads={
                          companyChannelBound && threadRoom
                            ? () => (currentThreadView ? setThreadView(null) : openThreads())
                            : undefined
                        }
                        pinsOpen={pinsOpen}
                        search={
                          chatShown ? (
                            <MatrixChatSearchHost
                              key={`search:${room.id}`}
                              openRef={chatSearchOpen}
                              roomId={room.id}
                            />
                          ) : undefined
                        }
                        snapshot={roomView}
                        threadsOpen={Boolean(currentThreadView)}
                      />
                    )}
                    {/* C's mode switch, just left of the panel toggle (layout r1 C; Team Space's Chat ·
                        Board portals here: company-space-tabs.tsx). */}
                    <div className="flex items-center empty:hidden" data-atum-page-mode />
                    {neutralPanelScreen && !workspaceOpen ? (
                      // Team Space, Store and Drive: the C toggle shows or hides the screen's neutral panel,
                      // remembered per screen (layout r2 §2).
                      <Tip label={neutralPanelOpen ? rightPanelToggleCopy(locale).hide : rightPanelToggleCopy(locale).show}>
                        <button
                          aria-label={neutralPanelOpen ? rightPanelToggleCopy(locale).hide : rightPanelToggleCopy(locale).show}
                          aria-pressed={neutralPanelOpen}
                          className="atum-icon-btn relative size-7"
                          data-matrix-side-panel-opens="neutral"
                          onClick={() => setMatrixRightPanel(neutralPanelScreen, !neutralPanelOpen)}
                          ref={workspaceOpener}
                          type="button"
                        >
                          <LayoutSidebarRight aria-hidden className="size-[1.0625rem]" strokeWidth={1.6} />
                        </button>
                      </Tip>
                    ) : !workspaceOpen ? (
                      // The glyph that closes the panel opens it; a boxed plus read as "new chat".
                      <Tip label={conversationInfo ? personInfoCopy.showInfo : panelOpensInfo ? rightPanelToggleCopy(locale).show : workbenchCopy.showPanel}>
                        <button
                          aria-expanded={false}
                          aria-label={conversationInfo ? personInfoCopy.showInfo : panelOpensInfo ? rightPanelToggleCopy(locale).show : workbenchCopy.showPanel}
                          className="atum-icon-btn relative size-7"
                          data-matrix-side-panel-opens={panelOpensInfo ? 'info' : 'workbench'}
                          data-workspace-tab-count={workspaceTabCount}
                          onClick={openSidePanel}
                          ref={workspaceOpener}
                          type="button"
                        >
                          <LayoutSidebarRight aria-hidden className="size-[1.0625rem]" strokeWidth={1.6} />
                          {workspaceTabCount > 0 && (
                            <span
                              aria-hidden
                              className="absolute -top-0.5 -right-0.5 grid h-3.5 min-w-3.5 place-items-center rounded-full bg-(--atum-ink) px-1 text-[0.5625rem] leading-none font-semibold text-(--atum-on-accent)"
                            >
                              {workspaceTabCount}
                            </span>
                          )}
                        </button>
                      </Tip>
                    ) : null}
                  </>
                }
                className={conversationLook?.ground ? (lookAppearance === 'dark' ? 'ak-dark' : 'ak-light') : undefined}
                leadsRow={titleBarLeads}
                reserveOverlay={facts.overlayWidth > 0}
                windowControls={
                  // As the chat roster's own top row: the lights and the hide-left-panel button,
                  // then ← → at the left panel's far edge (Team Space's sidebar width, from
                  // styles.css); with no panel beside them they follow the button (layout r2 §1).
                  <div className="flex flex-1 items-center gap-2" data-atum-leading-cluster>
                    <AtumWindowControlsSurface
                      onToggleSidebar={workplaceOnScreen ? toggleTeamSpaceSidebar : toggle}
                      reserveLights={!facts.isFullscreen && Boolean(facts.windowButtonPosition)}
                      showSidebarToggle={!workplaceOnScreen || !compact}
                      sidebarLabel={
                        workplaceOnScreen
                          ? teamSpaceSidebarHidden
                            ? t.atum.chat.openSidebar
                            : t.atum.chat.closeSidebar
                          : sidebarToggleLabel
                      }
                    />
                    <span className="flex-1" data-atum-leading-spacer />
                    <MatrixNavArrows />
                  </div>
                }
              >
                {/* Gives way to an open search: the subtitle first, then the name; too narrow
                    for the face, the identity steps aside (chat-search.css). */}
                <div className="flex min-w-0 flex-1 items-center gap-2.5" data-matrix-header-identity>
                  {conversationShellVisible &&
                  !driveActive &&
                  !appDestination &&
                  ((room && isFounderRoom(snapshot, room.id)) || founderDraftShown) ? (
                    // The Founder chat: the raven, "Founder" with its mark, who they are.
                    <FounderHeaderIdentity />
                  ) : (
                    (() => {
                      // An assistant's chat: the name's button opens its card; the place icon and
                      // its title follow outside it, so the move-era icon can be its own button.
                      const agentHeaded = Boolean(
                        !roomBot && profileAgent && conversationShellVisible && !driveActive && !appDestination
                      )

                      const agentTitle = profileAgent?.title ? (
                        <span className="truncate text-[0.8125rem] text-(--atum-ink-faint)" data-matrix-agent-title>
                          {profileAgent.title}
                        </span>
                      ) : null

                      const identity = (
                        <>
                          {teamSpaceChannelHeaded && !driveActive && !appDestination && room && (
                            notesSelfBound ? (
                              <Tip label={matrixTeamSpaceCopy(locale).personalNotes}>
                                <span className="grid size-[22px] shrink-0 place-items-center">
                                  <OwnAvatar
                                    className="size-[22px] rounded-(--atum-r-avatar) text-xs"
                                    snapshot={snapshot}
                                  />
                                </span>
                              </Tip>
                            ) : room.companyChannel ? (
                              // Slack's "# name": the mark in the name's ink, no tile.
                              <span
                                aria-hidden
                                className="-me-1.5 grid size-[22px] shrink-0 place-items-center text-(--atum-ink)"
                                data-matrix-channel-glyph
                              >
                                <ChannelGlyphFor
                                  accountKey={teamSpaceAccountKey(snapshot.identity)}
                                  className="size-3.5"
                                  room={room}
                                />
                              </span>
                            ) : isCompanyPrivateCosClaim(room) ? (
                              // The company's Chief of Staff: its workspace row's face (an assistant: a circle).
                              <span
                                aria-hidden
                                className="grid size-[22px] shrink-0 place-items-center"
                                data-matrix-private-cos-face
                              >
                                <PrivateCosFaceFor
                                  accountKey={teamSpaceAccountKey(snapshot.identity)}
                                  className="size-[22px] text-[0.625rem] leading-none"
                                  room={room}
                                />
                              </span>
                            ) : isCompanyConversationRoom(room) ? (
                              <span
                                aria-hidden
                                className="grid size-[22px] shrink-0 place-items-center text-(--atum-ink-muted)"
                                data-matrix-conversation-glyph
                              >
                                <ConversationFaceFor
                                  accountKey={teamSpaceAccountKey(snapshot.identity)}
                                  className="size-[22px] text-[0.625rem] leading-none"
                                  room={room}
                                />
                              </span>
                            ) : roomBot ? (
                              <AppCatalogAvatar
                                app={roomBot}
                                className="size-[22px] shrink-0 rounded-lg text-xs"
                                locale={locale}
                              />
                            ) : profileAgent ? (
                              <MatrixProfileAvatar
                                avatarUrl={profileAgent.avatarUrl}
                                brand={profileAgent.isDefault}
                                className="size-[22px] shrink-0 rounded-lg text-xs"
                                id={profileAgent.principal}
                                mark={profileAgent.mark}
                                name={matrixRosterAgentName(profileAgent, shell.assistantName)}
                                profile={profileAgent.profile}
                                scopeKey={`${snapshot.identity?.userId}/${snapshot.identity?.deviceId}`}
                                target={{ kind: 'agent', principal: profileAgent.principal }}
                              />
                            ) : (
                              <AtumAssistantAvatar
                                className="size-[22px] shrink-0 rounded-lg text-xs"
                                id={room.agentPrincipal ?? room.id}
                                name={room.name}
                              />
                            )
                          )}
                          {/* Drive's lead is Finder's: ‹ › and the open folder's name (drive.tsx). */}
                          {driveActive && <MatrixDriveTitle />}
                          <span className={cn(
                            'truncate [font:var(--ak-t-headline)]',
                            teamSpaceChannelHeaded ? 'max-w-40 shrink-0' : 'max-w-full shrink-0'
                          )} hidden={driveActive}>
                            {driveActive ? null : workplaceOnScreen ? (
                              teamSpaceChannelHeaded && room ? (
                                notesSelfBound ? (
                                  matrixTeamSpaceCopy(locale).you
                                ) : isCompanyPrivateCosClaim(room) ? (
                                  <span data-matrix-private-cos-title>
                                    <CompanyBotNameFor
                                      accountKey={teamSpaceAccountKey(snapshot.identity)}
                                      companyId={room.companyPrivateCos?.companyId}
                                    />
                                  </span>
                                ) : isCompanyConversationRoom(room) ? (
                                  <ConversationTitleFor
                                    accountKey={teamSpaceAccountKey(snapshot.identity)}
                                    fallback={matrixChatTitle(room, {
                                      locale,
                                      untitled: t.atum.roster.untitledChat,
                                      chatOn: chat.chatOn
                                    })}
                                    room={room}
                                  />
                                ) : room.companyChannel ? (
                                  <ChannelTitleFor
                                    accountKey={teamSpaceAccountKey(snapshot.identity)}
                                    fallback={matrixChatTitle(room, {
                                      locale,
                                      untitled: t.atum.roster.untitledChat,
                                      chatOn: chat.chatOn
                                    })}
                                    room={room}
                                  />
                                ) : (
                                  matrixChatTitle(room, {
                                    locale,
                                    untitled: t.atum.roster.untitledChat,
                                    chatOn: chat.chatOn
                                  })
                                )
                              ) : null
                            ) : appDestination ? (
                              selectedApp ? (
                                appLocalizedCopy(selectedApp.name, locale, selectedApp.app)
                              ) : snapshot.destination?.kind === 'discover' ? (
                                shell.discover
                              ) : null
                            ) : conversationShellVisible && room ? (
                              notesSelfBound ? (
                                matrixTeamSpaceCopy(locale).you
                              ) : isCompanyPrivateCosClaim(room) ? (
                                <span data-matrix-private-cos-title>
                                  <CompanyBotNameFor
                                    accountKey={teamSpaceAccountKey(snapshot.identity)}
                                    companyId={room.companyPrivateCos?.companyId}
                                  />
                                </span>
                              ) : roomBot ? (
                                roomBot.bot!.display_name
                              ) : room.assistant ? (
                                profileAgent ? (
                                  matrixRosterAgentName(profileAgent, shell.assistantName)
                                ) : (
                                  room.name
                                )
                              ) : (
                                matrixChatTitle(room, {
                                  locale,
                                  untitled: t.atum.roster.untitledChat,
                                  chatOn: chat.chatOn
                                })
                              )
                            ) : founderDraftShown ? (
                              founderCopy.name
                            ) : (
                              copy.title
                            )}
                          </span>
                          {!agentHeaded && agentTitle}
                          {room?.companyChannel && !driveActive && !appDestination && teamSpaceChannelHeaded && (
                            <ChannelHeaderMetaFor accountKey={teamSpaceAccountKey(snapshot.identity)} room={room} />
                          )}
                          {conversationShellVisible && room && !driveActive && !appDestination && (
                            <MatrixGroupHeaderTopic room={room} snapshot={snapshot} />
                          )}
                          {conversationShellVisible && room && !driveActive && !appDestination && (
                            <MatrixDirectAssistantAttribution room={room} snapshot={snapshot} />
                          )}
                        </>
                      )

                      // The company bot's private chat: its face and name open its profile, as a person's do in Slack.
                      const privateCosProfile = room?.companyPrivateCos && isCompanyPrivateCosClaim(room) &&
                        conversationShellVisible && teamSpaceChannelHeaded && !driveActive && !appDestination
                        ? { accountKey: teamSpaceAccountKey(snapshot.identity), companyId: room.companyPrivateCos.companyId, roomId: room.id }
                        : undefined

                      return privateCosProfile ? (
                        <CompanyBotProfileButton
                          className="atum-header-identity -ms-1.5 flex min-w-0 items-center gap-2.5 rounded-lg px-1.5 py-0.5"
                          data-matrix-private-cos-profile
                          target={privateCosProfile}
                        >
                          {identity}
                        </CompanyBotProfileButton>
                      ) : roomBot && conversationShellVisible && !driveActive && !appDestination ? (
                        <button
                          aria-label={appCopy.menu + ' ' + roomBot.bot!.display_name}
                          className="atum-header-identity -ms-1.5 flex min-w-0 items-center gap-2.5 rounded-lg px-1.5 py-0.5"
                          data-matrix-app-functions
                          onClick={() => openWorkspace()}
                          type="button"
                        >
                          {identity}
                        </button>
                      ) : agentHeaded && profileAgent ? (
                        <>
                          <button
                            aria-describedby={titlePlaceDescribes ? 'matrix-header-agent-place' : undefined}
                            aria-label={assistantCardCopy.sheetLabel(
                              matrixRosterAgentName(profileAgent, shell.assistantName)
                            )}
                            className="atum-header-identity -ms-1.5 flex min-w-0 items-center gap-2.5 rounded-lg px-1.5 py-0.5"
                            data-matrix-header-card
                            onClick={() => openAssistantCard({ kind: 'agent', principal: profileAgent.principal })}
                            type="button"
                          >
                            {identity}
                          </button>
                          {titlePlaceShown && (
                            // Where it is working, the cloud or a Mac, as its roster row shows it (agent-place.ts).
                            <span
                              className="-ms-2.5 flex shrink-0 items-center empty:hidden [-webkit-app-region:no-drag]"
                              data-matrix-title-place
                            >
                              <MatrixAgentTitlePlace
                                accountUserId={snapshot.identity?.userId}
                                agent={profileAgent}
                                cloudOnly={cloudOnly}
                                labelId="matrix-header-agent-place"
                              />
                            </span>
                          )}
                          {agentTitle}
                        </>
                      ) : (
                        identity
                      )
                    })()
                  )}
                  {/* Execution destinations replace the redundant assistant-chat subtitle once
                      the authoritative policy is available; other assistant surfaces keep it. */}
                  {conversationShellVisible &&
                    !founderDraftShown &&
                    !driveActive &&
                    !appDestination &&
                    notesSelfBound && (
                      <Tip label={matrixTeamSpaceCopy(locale).personalNotes}>
                        <span
                          className="min-w-0 flex-1 truncate text-[0.8125rem] text-(--atum-ink-muted)"
                          data-matrix-notes-self-subtitle
                        >
                          {matrixTeamSpaceCopy(locale).personalNotes}
                        </span>
                      </Tip>
                    )}
                  {conversationShellVisible &&
                    !founderDraftShown &&
                    !driveActive &&
                    !appDestination &&
                    room?.assistant &&
                    !profileAgent?.executionPolicy && (
                      <span
                        className="min-w-0 flex-1 truncate text-[0.8125rem] text-(--atum-ink-muted)"
                        data-matrix-chat-subtitle
                      >
                        {matrixChatTitle(room, { locale, untitled: t.atum.roster.untitledChat, chatOn: chat.chatOn })}
                      </span>
                    )}
                </div>
              </AtumMainHeaderSurface>
              {/* Team Space draws its own sidebar inside the workspace, so there the notices go into its
                  main column (MatrixCompanyWorkspace notices); above it they would push the sidebar down. */}
              {!workplaceActive && statusStack}
              {!workplaceActive && !driveActive && snapshot.apps && (
                <MatrixApps
                  fail={fail}
                  obstructed={
                    drawerOpen ||
                    overlaid ||
                    anyAgentPrompts(snapshot) ||
                    isMatrixVerificationPending(snapshot.security?.verification)
                  }
                  shelfChips={compact || !sidebarShowing}
                  snapshot={snapshot}
                  storeNavigation={storeNavigation}
                />
              )}
              {driveActive ? (
                <MatrixDrive
                  bridge={window.atumMatrix.drive}
                  destination={driveDestination}
                  onAskAbout={askAtumRoom ? askAtumAbout : undefined}
                  onDestinationChange={setDriveDestination}
                  onPreview={row => {
                    setDrivePreviewRequest(current => ({
                      ...row,
                      scope: currentWorkbenchScope,
                      serial: (current?.serial ?? 0) + 1
                    }))
                    openWorkspace()
                  }}
                  onUseInConversation={
                    driveTaskScope
                      ? () => {
                          setDriveActive(false)
                          setWorkplaceActive(false)
                        }
                      : undefined
                  }
                  taskScope={driveTaskScope}
                />
              ) : workplaceActive ? (
                <MatrixWorkspace
                  channelContent={companyChannelContentAuthorized || companyNotesSelfBound ? conversationContent : undefined}
                  cloudOnly={cloudOnly}
                  comingSoon={teamSpaceSoon && !settingsTrip}
                  exitTo={
                    settingsTrip?.from === 'store'
                      ? 'store'
                      : settingsTrip && settingsTrip.from !== 'chat'
                        ? 'settings'
                        : 'chat'
                  }
                  initialHub={settingsTrip?.hub}
                  initialPage={workplacePage}
                  // Each page Settings opens is a fresh trip, even over one already open.
                  key={settingsTrip ? `settings:${settingsTrip.serial}` : 'workplace'}
                  notices={statusStack}
                  obstructed={
                    drawerOpen ||
                    overlaid ||
                    anyAgentPrompts(snapshot) ||
                    isMatrixVerificationPending(snapshot.security?.verification) ||
                    workspaceOverFrame
                  }
                  onChannelVisibilityChange={setTeamSpaceTranscriptVisible}
                  onExit={
                    settingsTrip
                      ? () => {
                          setWorkplacePage(undefined)
                          setWorkplaceActive(false)
                          setSettingsTrip(undefined)

                          if (settingsTrip.from === 'store') {
                            // Back on the shelf the listing was on.
                            $matrixStoreShelfRequest.set('skills')
                          } else if (settingsTrip.from !== 'chat') {
                            setSettingsPane('advanced')
                            setSettingsOpen(true)
                          }
                        }
                      : workplaceOnRail
                        ? undefined
                        : () => {
                            setWorkplacePage(undefined)
                            setWorkplaceActive(false)
                          }
                  }
                  onMessageLinkFailure={kind => fail(new Error(kind === 'membership'
                    ? 'matrix_message_link_membership'
                    : 'matrix_message_link_unavailable'))}
                  onOpenConversation={target => {
                    setThreadView(
                      target.threadRootId
                        ? { roomId: target.roomId, filter: 'recent', rootId: target.threadRootId }
                        : null
                    )
                  }}
                  onOpenDrive={() => {
                    setWorkplacePage(undefined)
                    setWorkplaceActive(false)
                    setDriveActive(true)
                  }}
                  // Routines live on the assistant's own card, which has no page of its own to land on.
                  onOpenRoutines={
                    window.atumMatrix.routines
                      ? agentPrincipal => {
                          setWorkplacePage(undefined)
                          setWorkplaceActive(false)
                          openAssistantCard({ kind: 'agent', principal: agentPrincipal })
                        }
                      : undefined
                  }
                  onOpenStore={
                    snapshot.apps
                      ? () => {
                          setWorkplacePage(undefined)
                          setWorkplaceActive(false)
                          void runMatrixCommand({ kind: 'discoverApps' }).catch(fail)
                        }
                      : undefined
                  }
                  preferredAgentPrincipal={settingsTrip?.agentPrincipal ?? activeAgentPrincipal}
                  snapshot={snapshot}
                />
              ) : companyChannelBound || teamSpaceSelected ? (
                // Chat never paints Team Space's room (a company's notes included), even before its own selection lands.
                <EmptyState className="m-auto p-8" description={copy.noRoomHelp} title={copy.noRoom} />
              ) : (
                conversationContent
              )}
            </section>,
            // The retained Work guest comes after the chat: hidden, it is out of flow, and the split's first
            // child must be the visible pane, whose card and column the split's rules give it (styles.css).
            // Before the chat it took the first column and wrapped the side panel under it (owner 2026-11-29).
            (workOnScreen || work?.guest) && work && window.atumMatrix.work ? (
              <WorkScreen
                active={workOnScreen}
                bridge={window.atumMatrix.work}
                key="work"
                leadsRow={titleBarLeads}
                onAddProtons={openTopUp}
                owner={snapshot.identity?.userId}
                projection={work}
                reserveOverlay={facts.overlayWidth > 0}
                windowControls={
                  // Every page's title bar leads the same way: the lights, the hide-left-panel
                  // button, then ← → at the left panel's far edge. Here the panel is the
                  // view's own thread list, whose edge the view reports (styles.css).
                  <div className="flex flex-1 items-center gap-2" data-atum-leading-cluster>
                    <AtumWindowControlsSurface
                      onToggleSidebar={() => void window.atumMatrix.work?.runCommand?.('sidebar.toggle').catch(() => false)}
                      reserveLights={!facts.isFullscreen && Boolean(facts.windowButtonPosition)}
                      showSidebarToggle={work.view === 'ready' && Boolean(window.atumMatrix.work.runCommand)}
                      sidebarLabel={workBand.toggleSidebar}
                    />
                    <span className="flex-1" data-atum-leading-spacer />
                    <MatrixNavArrows />
                  </div>
                }
              />
            ) : null
          ]}
          navigation={
            // Beside the Work view the rail's tips are the system tooltip: the view paints over any DOM tip.
            <TipNative native={workOnScreen && work?.view === 'ready'}>
              <AtumNavSwitchSurface
                ariaLabel={shell.navigation}
                badges={railBadges}
                destination={railDestination}
                disabledDiscoverLabel={
                  railSurfaceState('discover', surfaces) === 'coming_soon' ? shell.discoverUnavailable : undefined
                }
                discoverLabel={shell.discover}
                driveLabel={shell.drive}
                homeLabel={shell.home}
                onDestinationChange={changeDestination}
                surfaceCopy={t.surfaces}
                surfaces={surfaces}
                tray
                workBadge={workRailBadge}
                workLabel={workOnRail(work) ? workCopy(locale).rail : undefined}
                workplaceAvailable={workplaceOnRail}
                workplaceBadge={workplaceBadge}
                workplaceLabel={shell.workplace}
              />
              <div className="atum-rail-foot" data-matrix-rail-foot>
                <MatrixAttentionAnnouncer agentName={attentionAgentName} snapshot={snapshot} />
                <MatrixUpdateFooter />
                <MatrixRailAccount
                  attention={attentionSection}
                  attentionLabel={attentionSummary.label}
                  attentionMarker={attentionSummary.marker}
                  balance={snapshot.wallet}
                  fail={fail}
                  onOpenChange={setAccountMenuOpen}
                  onOpenProtons={openProtons}
                  onOpenRecovery={() => {
                    setAccountMenuOpen(false)
                    setSettingsPane('recovery')
                    setSettingsOpen(true)
                  }}
                  onOpenSettings={() => {
                    setAccountMenuOpen(false)
                    setSettingsPane('general')
                    setSettingsOpen(true)
                  }}
                  onTopUp={openTopUp}
                  open={accountMenuOpen}
                  phone={phone}
                  snapshot={snapshot}
                />
              </div>
            </TipNative>
          }
          onCloseRosterDrawer={() => setDrawerOpen(false)}
          roster={driveActive ? driveRoster : roster}
          rosterDrawerCloseLabel={copy.cancel}
          rosterDrawerLabel={storeOpen ? shell.discover : t.atum.roster.title}
          rosterDrawerOpen={drawerOpen && !workplaceOnScreen && !workOnScreen}
          // Switching screens moves no panel; only the sidebar toggle animates (shell-frame.tsx).
          screen={railDestination}
          sidebarShowing={sidebarShowing && !workplaceOnScreen && !workOnScreen}
          workspace={motion => (
            <>
              {chatInfoShown && conversationInfo && room && (
                <MatrixPersonInfoPanel
                  compact={compact}
                  expanded={workspaceExpanded}
                  fail={fail}
                  hidden={false}
                  info={conversationInfo}
                  motion={motion}
                  onClose={() => {
                    setMatrixRightPanel('chat', false)
                    closeWorkspace()
                  }}
                  onExpand={setWorkspaceExpanded}
                  onPercentChange={setWorkspacePercent}
                  onWidthChange={setSidePanelWidth}
                  percent={workspacePercent}
                  personalContactsActive={personalContactsActive}
                  preferredWidth={sidePanelWidth}
                  room={room}
                  snapshot={snapshot}
                  threadPreview={conversationInfo.kind === 'group' && snapshot.threads
                    ? <GroupThreadPreview onOpen={openThreads} threads={snapshot.threads} />
                    : undefined}
                  windowControls={
                    compact || !sidebarShowing ? (
                      <AtumWindowControlsSurface
                        onToggleSidebar={toggle}
                        reserveLights={!facts.isFullscreen && Boolean(facts.windowButtonPosition)}
                        sidebarLabel={sidebarToggleLabel}
                      />
                    ) : null
                  }
                />
              )}
            <MatrixWorkbench
              {...(agentRequest ? { deskRequest: agentRequest.serial, agentFocus: agentRequest.focus } : {})}
              appRouteRequest={appRouteRequest}
              browserRequest={browserRequest}
              compact={workbenchCompact}
              documentRequest={documentRequest}
              driveRequest={drivePreviewRequest}
              expanded={workspaceExpanded}
              hidden={!chatWorkspaceShown || personInfoShown}
              motion={motion}
              obstructed={drawerOpen || overlaid || anyAgentPrompts(snapshot)}
              onAppRouteRequestConsumed={serial =>
                setAppRouteRequest(current => (current?.serial === serial ? undefined : current))
              }
              onAskDrivePreview={
                driveTaskScope
                  ? request => {
                      selectMatrixDriveFile(request.id, request.name, 'read')

                      setDriveActive(false)
                      setWorkplaceActive(false)
                      setDrivePreviewRequest(undefined)
                      closeWorkspace()
                      requestAnimationFrame(() => focusMatrixComposer({ ifIdle: true }))
                    }
                  : undefined
              }
              onBrowserUpdateRestored={restoreBrowserWorkspace}
              onClose={closeSidePanel}
              onConversationBackground={
                // Only where the chat header (and so its picker) is on screen for this chat.
                conversationHeaderShown && room
                  ? () => setPanelLookRequest(previous => ({ roomId: room.id, serial: (previous?.serial ?? 0) + 1 }))
                  : undefined
              }
              onConversationFail={fail}
              onDriveRequestClose={() => setDrivePreviewRequest(undefined)}
              onExpand={setWorkspaceExpanded}
              onOpenDrive={() => {
                setSettingsTrip(undefined)
                setWorkplacePage(undefined)
                setWorkplaceActive(false)
                setDriveActive(true)
              }}
              onPercentChange={setWorkspacePercent}
              onScreenActiveChange={setScreenTabActive}
              onScreenRequestConsumed={serial => setScreenRequest(current => (current?.serial === serial ? undefined : current))}
              onTabCountChange={reportWorkspaceTabs}
              onWidthChange={setSidePanelWidth}
              percent={workspacePercent}
              preferredWidth={sidePanelWidth}
              screenPreferBrowser={
                Boolean(screenRequest && screenRequest.scope === screenScope && screenRequest.browser)
              }
              screenRequest={screenRequest && screenRequest.scope === screenScope ? screenRequest.serial : undefined}
              screenRunning={screenActive}
              screenTakeRequest={
                screenRequest && screenRequest.scope === screenScope && screenRequest.take ? screenRequest.serial : undefined
              }
              screenTransport={deskEligible && screenShown ? screenTransport : null}
              snapshot={snapshot}
              terminalRequest={terminalRequest}
              windowControls={
                // Only the leftmost row carries the controls: while the roster is in the
                // row its own top row has them, and a second set would sit mid-band.
                compact || !sidebarShowing ? (
                  <AtumWindowControlsSurface
                    onToggleSidebar={toggle}
                    reserveLights={!facts.isFullscreen && Boolean(facts.windowButtonPosition)}
                    sidebarLabel={sidebarToggleLabel}
                  />
                ) : null
              }
            />
            </>
          )}
          workspaceInSplit={chatWorkspaceShown && !chatWorkspaceOverFrame}
          workspaceOpen={chatWorkspaceShown}
          workspaceOverFrame={chatWorkspaceOverFrame}
          workspacePercent={workspacePercent}
        />
      </div>
      <MatrixCommandPalette
        actions={paletteVisible ? paletteActions : []}
        onCloseAutoFocus={event => {
          event.preventDefault()

          if (!paletteOwnerLive.current) {
            return
          }

          const next = paletteFocusTarget.current
          paletteFocusTarget.current = null

          if (paletteFocusFrame.current !== null) {
            cancelAnimationFrame(paletteFocusFrame.current)
          }

          paletteFocusFrame.current = requestAnimationFrame(() => {
            if (next) {
              next()
            } else if (!paletteBlocked) {
              const back = paletteReturnFocus.current
              const visible = back?.isConnected && back !== document.body && !back.closest('[hidden], [inert]')
              const target = visible ? back : document.querySelector<HTMLElement>('[data-matrix-rail-account]')
              target?.focus()
            }
          })
        }}
        onOpenChange={setPaletteOpen}
        open={paletteVisible}
      />
      <MatrixSettingsSheet
        cloudOnly={cloudOnly}
        fail={fail}
        onClose={() => setSettingsOpen(false)}
        onEditProfile={
          window.atumMatrix.profiles
            ? () => {
                setSettingsOpen(false)
                setProfileEditor({ target: { kind: 'human' }, name: ownName })
              }
            : undefined
        }
        onOpenAdvancedPage={(page, agentPrincipal) => {
          setSettingsOpen(false)
          setDriveActive(false)
          setSettingsTrip(trip => ({ agentPrincipal, serial: (trip?.serial ?? 0) + 1 }))
          setWorkplacePage(page)
          setWorkplaceActive(true)
        }}
        onOpenTeamSpace={workplaceOnRail ? () => changeDestination('workplace') : undefined}
        onPaneChange={pane => {
          setSettingsPane(pane)

          if (pane === 'protons' || pane === 'billing') {
            refreshWallet()
          }
        }}
        open={settingsOpen}
        pane={settingsPane}
        protons={
          snapshot.wallet
            ? {
                data: snapshot.wallet,
                history: walletHistory,
                // Atum's page about Protons sits beside the top-up only when the top-up is in the app.
                onAbout: matrixInAppTopUp(snapshot) ? () => void window.atumMatrix.openTopUp().catch(fail) : undefined,
                onLoadMore: walletHistory.loadMore,
                onTopUp: openTopUp
              }
            : undefined
        }
        snapshot={snapshot}
      />
      {profileEditor && snapshot.identity && (
        <MatrixProfileEditor
          name={profileEditor.name}
          onCloseAutoFocus={event => {
            event.preventDefault()
            // Account Settings is already hidden; return to a visible rail control.
            requestAnimationFrame(() => {
              document.querySelector<HTMLButtonElement>('[data-matrix-rail-account]')?.focus()
            })
          }}
          onOpenChange={open => {
            if (!open) {
              setProfileEditor(null)
            }
          }}
          open={profileEditorOpen}
          scopeKey={`${snapshot.identity.userId}:${snapshot.identity.deviceId}:${snapshot.petScope ?? ''}`}
          target={profileEditor.target}
        />
      )}
      <AssistantCardHost
        compact={compact}
        inPanel={principal => Boolean(matrixAssistantPanelRoom(snapshot, principal))}
        openChat={rosterOpen.current}
        snapshot={snapshot}
      />
      <CompanyBotProfileHost accountKey={teamSpaceAccountKey(snapshot.identity)} compact={compact} roomId={snapshot.roomId ?? undefined} />
      <MatrixMobileSetup onOpenChange={setMobileOpen} open={mobileOpen} snapshot={snapshot} />
    </>
  )
}

/** First launch: the assistant is set up automatically; this is the one click when it cannot
 * be. Launch night: one line of context first, then the action (Try again after a failure). */
function AssistantSetupCard({ state }: { state: MatrixSnapshot['assistantSetup'] }) {
  const shell = useI18n().t.matrixShell
  const chat = useChatCopy()
  const [pending, setPending] = useState(false)

  if (state === 'working' || pending) {
    return (
      <div className="mb-2 flex items-center gap-2 px-2 py-1.5 text-sm" role="status">
        <Loader size="sm" />
        <span>{shell.assistantSetupWorking}</span>
      </div>
    )
  }

  return (
    <div className="atum-glass-card mb-2 grid gap-2.5 p-3" data-matrix-setup-card>
      <p
        className={`text-(length:--atum-t-control) ${state === 'failed' ? 'text-(--atum-danger)' : 'text-(--atum-ink-soft)'}`}
      >
        {state === 'failed' ? shell.assistantSetupFailed : chat.setupLead}
      </p>
      <Button
        className="w-full"
        onClick={() => {
          setPending(true)
          void window.atumMatrix
            .setupAssistant()
            .catch(() => {})
            .finally(() => setPending(false))
        }}
      >
        {state === 'failed' ? chat.setupRetry : chat.setupNow}
      </Button>
    </div>
  )
}
