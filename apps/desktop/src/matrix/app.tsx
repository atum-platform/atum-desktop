import './look/look.css'
import './team-space/slack-layout.css'

import { AssistantRuntimeProvider, ComposerPrimitive, type ComposerRuntime, type ThreadMessage, useAssistantRuntime, useAuiState, useExternalStoreRuntime } from '@assistant-ui/react'
import { useStore } from '@nanostores/react'
import { computed } from 'nanostores'
import { type ChangeEvent, type ComponentProps, createContext, lazy, memo, type MutableRefObject, type ReactNode, Suspense, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'

import { AppCatalogAvatar } from '@/app/atum/app-catalog-presentation'
import { AtumAssistantAvatar } from '@/app/atum/assistant-avatar'
import { ATUM_RIGHT_CARD, ATUM_RIGHT_CARD_RESERVE, ATUM_RIGHT_CARD_RESERVE_END } from '@/app/atum/panel-layout'
import { AtumShellFrame } from '@/app/atum/shell-frame'
import { AtumMainHeaderSurface, AtumNavSwitchSurface, type AtumShellDestination, AtumWindowControlsSurface } from '@/app/atum/shell-surface'
import { ComposerSurface } from '@/app/chat/composer/composer-surface'
import { $firstRunAsk, $firstRunListOpen, firstRunAskOpen, firstRunHoldsNotices } from '@/app/connections/first-run-controller'
import { $accountConnect } from '@/app/connections/store'
import { useFirstRunAutoPick } from '@/app/connections/use-first-run-auto-pick'
import { workCopy } from '@/app/work/copy'
import { $work, $workActive, connectWorkBridge, setWorkActive, workOnRail } from '@/app/work/store'
import { MarkdownContent } from '@/components/assistant-ui/markdown-surface'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { EmptyState } from '@/components/ui/empty-state'
import { NoticeBand } from '@/components/ui/error-state'
import { Loader } from '@/components/ui/loader'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { Tip, TipNative } from '@/components/ui/tooltip'
import { useMediaQuery } from '@/hooks/use-media-query'
import { useI18n } from '@/i18n'
import { ATUM_COMPACT_BREAKPOINT_PX, ATUM_DESTINATION_RAIL_WIDTH, ATUM_ROSTER_WIDTH, ATUM_SIDE_PANEL_DEFAULT_WIDTH, atumSidePanelPercent, fitAtumSidePanelWidth } from '@/lib/atum-shell-geometry'
import { AlertTriangle, ArrowBackUp, ArrowLeft, ArrowUp, BookmarkFilled, Check, Clock, DeviceMobile, Files, Forward, Hash, LayoutSidebarRight, Messages, MoreHorizontal, Pencil, UserPlus, X } from '@/lib/icons'
import { cn } from '@/lib/utils'

import { attentionConversationRoom, rosterConversationRoom } from '../../shared/agent-conversation'
import { agentConversationCopy } from '../../shared/agent-conversation/copy'
import { AGENT_ONE_CONVERSATION } from '../../shared/agent-conversation/enabled'
import { AGENT_HOMES_CLOUD_ONLY } from '../../shared/agent-home-cloud-only'
import { type AppDescriptor, appLocalizedCopy } from '../../shared/app-catalog'
import type { MatrixAppHistoryEntry } from '../../shared/app-history'
import { isPanelContextStart } from '../../shared/app-panel-context'
import { BOT_API_MAX_PHOTOS, BOT_API_PHOTO_MIME_TYPES } from '../../shared/bot-api-protocol'
import { isDirectAppBotRoom } from '../../shared/bot-api-room'
import type { LookRoomAccountData } from '../../shared/look-pack'
import { MATRIX_MAX_TURN_INPUTS, type MatrixAgentView, type MatrixCacheRosterResult, type MatrixInvocationResult, type MatrixMember, type MatrixMembershipLine, type MatrixMessage, matrixMessageTooLong, type MatrixRoom, type MatrixSnapshot, type MatrixThread, type MatrixUiBridge } from '../../shared/matrix'
import { matrixActionCopy } from '../../shared/matrix-action-copy'
import { matrixAgentNeedsLocalSetup } from '../../shared/matrix-agent-actions'
import { computerRoom } from '../../shared/matrix-agent-computer'
import { computerCopy } from '../../shared/matrix-agent-computer-copy'
import { matrixAgentStatusText } from '../../shared/matrix-agent-status-copy'
import { appChatCopy } from '../../shared/matrix-app-chat-copy'
import { assistantOpeningBlocksRoom, isAssistantRoom, matrixAssistantChatUserId, usableAgentRoom, withoutPersonalAgent } from '../../shared/matrix-assistant-room'
import { isCompanyConversationRoom, isTeamSpaceRoom, MATRIX_COMPANY_CHANNEL_TYPE, teamSpaceMentionTint, teamSpacePresentation } from '../../shared/matrix-company-channel-room'
import { matrixAdmitCompanyPresentation, type MatrixCompanyPresentationBinding } from '../../shared/matrix-company-presentation'
import { isCompanyPrivateCosClaim } from '../../shared/matrix-company-private-cos'
import { matrixMessageBackupAvailable, matrixMessageDecryptionReason } from '../../shared/matrix-decryption-reason'
import { matrixDisplayMode } from '../../shared/matrix-display-preferences'
import { type MatrixDraftTarget, matrixDraftText } from '../../shared/matrix-drafts'
import { matrixFirstRunPlace, matrixManagedFirstRunRoom } from '../../shared/matrix-first-run-place'
import { matrixMessageLink, validMatrixMessageLinkTarget } from '../../shared/matrix-message-link'
import { MATRIX_NOTES_SELF_ROOM_TYPE, matrixNotesSelfKnownRoom, matrixNotesSelfRoom } from '../../shared/matrix-notes-self'
import type { MatrixPageId } from '../../shared/matrix-pages'
import type { MatrixProfileTarget } from '../../shared/matrix-profile'
import { matrixHumanVoiceRoom } from '../../shared/matrix-rich-content'
import type { MatrixRosterSearchScope } from '../../shared/matrix-roster-search'
import { isMatrixVerificationPending } from '../../shared/matrix-security'
import { matrixFoldSubscriptionFallbacks, matrixLatestAnswerFallback } from '../../shared/matrix-subscription-fallback'
import { isMatrixTransientLine, matrixHideEndedTransientLines, matrixLiveWorkingLine } from '../../shared/matrix-transient-lines'
import type { MatrixWindowFacts } from '../../shared/matrix-window'
import type { MatrixWindowFailureSource } from '../../shared/matrix-window-failure'
import { isOwnerPrivateAssistantRoom } from '../../shared/matrix-work-consent-ask'
import { workRelayNoticePlan } from '../../shared/matrix-work-relay'
import { DAILY_TURNS_DEFAULT, effectiveMode, roomBudget } from '../../shared/room-participation'
import { useCallExperience } from '../calls/context'

import { MATRIX_SNAPSHOT_UNAVAILABLE, matrixAccountUnavailable } from './account-unavailable-state'
import { matrixAgentAttention, type MatrixAttentionItem, matrixAttentionItems, useMatrixAttentionNow } from './agent-attention'
import { matrixAgentDeskAgent, matrixAgentDeskSteers } from './agent-desk-model'
import { agentDeskComposerSteer } from './agent-desk-prompt-copy'
import { useMatrixAgentHandleBackfill } from './agent-handle-backfill'
import { bindAgentPlansAccount } from './agent-plans-store'
import { agentScreenPromptCopy } from './agent-screen-prompt-copy'
import { agentScreenNativeRunning } from './agent-screen/native-running'
import { agentScreenTransport } from './agent-screen/transport'
import { agentScreenWorkingLine, useAgentScreenStatus } from './agent-screen/use-status'
import { agentTitleHomeControlShown, MatrixAgentTitlePlace } from './agent-title-place'
import { authorizedBotApi, authorizedBotApiRich, botApiAppForMessage, isBotApiRoom, safeBotApiButtonUrl } from './app-bots/bot-api'
import type { BotApiRichContext } from './app-bots/bot-api-rich'
import { MatrixBotApiKeyboard, MatrixBotApiText, openBotApiButtonLink } from './app-bots/bot-api-text'
import { chatChipsComposerIdle, chatChipsRoomEligible, retainChatChipsAccount, starterChipsShown, useAppBotChatChips } from './app-bots/chat-chips'
import type { ChatChipTap } from './app-bots/chat-chips-strip'
import { directAppBot } from './app-bots/direct-app'
import { addressedAppBotRecipients, appBotGroupMessageError, clearStoredAppBotRecipient, isEligibleAppBotQuote } from './app-bots/group-message'
import { LazyAppSurfaceIcon } from './app-bots/lazy-surface-icon'
import { openAppBotChat } from './app-bots/open'
import { type AppBotOutcome, appBotOutcomeText, appBotOutcomeUnreadableLine, parseAppBotOutcome, pollAppBotOutcome } from './app-bots/outcomes'
import { MatrixPanelContextPill } from './app-bots/panel-context-pill'
import { appPanelCramped } from './app-bots/panel-width'
import type { AppBotRouteRequest } from './app-bots/route-request'
import { appBotSetupMounted } from './app-bots/setup-reach'
import { useAppBotComposerActions } from './app-bots/use-composer-actions'
import { useAppBotHistory } from './app-bots/use-history'
import { useOpenApp } from './app-bots/use-open-app'
import { useAppCopy } from './app-copy'
import { MatrixAppearance } from './appearance'
import { $assistantCard, $assistantNameOverrides, AssistantCardHost, closeAssistantCard, openAssistantCard, settleAssistantNames, withAssistantNames } from './assistant-card'
import { useAssistantCardLabelCopy } from './assistant-card/label-copy'
import { matrixAssistantPanelRoom } from './assistant-info-model'
import { matrixComposerHint, useAttentionCopy } from './attention-copy'
import { MatrixAttentionAnnouncer, MatrixAttentionSection, useMatrixApprovalSheet, useMatrixAttentionSummary } from './attention-indicator'
import { $matrixAppFaceUsers, bindMatrixAppFacesFromSnapshot, matrixAvatarFace, matrixRoomAvatarFace } from './avatar-face'
import { checkpointBrowserForUpdate } from './browser-update-checkpoint'
import { useChatCopy } from './chat-copy'
import { aboutAppBot, isMatrixFounderRefusal, MATRIX_ASSISTANT_NOT_READY, MATRIX_CHANNEL_ARCHIVED, MATRIX_TOO_MANY_MENTIONS, type MatrixChatFailure, matrixChatFailure, matrixChatFailureCopy, matrixFailureRetry, matrixFailureSubject, MatrixSendFailure, matrixSendFailure, matrixSendFailureRetryable, matrixSendHasPendingEvent, matrixSendTimedOut } from './chat-error'
import { chatMemoryBridgeAvailable, type ChatMemorySendIntent, useChatMemoryAccount, useChatMemorySendGuard } from './chat-memory-lazy'
import { useChatSearchCopy } from './chat-search-copy'
import { matrixChatTitle } from './chat-title'
import { cloudRoomAgent, LinkedDocumentNotice, MatrixCloudAccessBand } from './cloud-status'
import type { MatrixPaletteAction } from './command-palette'
import { companyAIAnswerProjection } from './company-ai-answer-projection'
import { companyAIMentionMatch, companyAIMentionUserIds, insertCompanyAIMention } from './company-ai-mention'
import { companyAIAvailability, useCompanyAIRecheck, useLazyCompanyAIStatus as useCompanyAIStatus } from './company-ai-status-lazy'
import { companyAIPrivateCosStatus, companyAIThreadStatus, companyAIThreadStatusShown } from './company-ai-thread-status-logic'
import { type CompanyBoardCapture, useLazyCompanyBoardCapture as useCompanyBoardCapture } from './company-board-capture-lazy'
import { $companyChannelCompanyId, $companyChannelOrder, companyPaletteChannels, companyRoomsBadge, isCompanyRoom, neighbouringCompanyChannel } from './company-chrome'
import { companyChannelPresentationBinding, privateCosPresentationBinding } from './company-presentation-binding'
import { COMPANY_CHANNEL_BINDING_MAX_AGE_MS, useCompanyLineClock, useCompanyStrangerSignal } from './company-presentation-hooks'
import { $companyAIStatuses, companySpaceScope } from './company-space-store'
import { companyTurnMemory } from './company-turn-memory'
import { botApiSendablePhotos, isBotApiPhotoFile, MAX_STAGED_FILES, pastedAttachments, planStagedFiles, stagedMediaKind, stagedTransactionId } from './composer-attachments'
import { ComposerDock } from './composer-dock'
import { clearLocalMatrixDraftsForIdentity, localMatrixDraft, reconcileLocalMatrixDraft, setLocalMatrixDraft, useMatrixDraftWriter } from './composer-draft'
import { ComposerDropOverlay, useComposerFileDrop } from './composer-drop-zone'
import { focusMatrixComposer } from './composer-focus'
import { type ComposerPlusAppAction, type ComposerPlusAvailability, type ComposerPlusKind, ComposerPlusMenu } from './composer-plus'
import { type MatrixComposerSend, useMatrixComposerTurnHold } from './composer-turn-hold'
import { ContactInviteAcceptedNotice } from './contact-invite-accepted-notice'
import { useContactInviteAccept } from './contact-invites'
import { PersonalContactsButton } from './contacts/entry-points'
import { PersonalContactsProvider } from './contacts/use-personal-contacts'
import { ConversationMembership, MatrixMembersButton } from './conversation-controls'
import { useConversationCopy } from './conversation-copy'
import { conversationMainInstead, resolveProjectedConversation } from './conversation-marker'
import { MatrixChatMenu } from './conversation-menu'
import { ConversationRetryLine } from './conversation-recovery'
import { useMatrixCopy } from './copy'
import { $matrixComposerAsk, $matrixDestinationRequests } from './destination-requests'
import { matrixDeviceHealthCopy, MatrixDeviceHealthNotice } from './device-health-notice'
import { DocumentLink } from './document-link'
import type { MatrixDriveDestination } from './drive'
import { matrixDriveComposerCopy } from './drive-composer-copy'
import { $matrixDriveLocation, currentDrivePlace, requestMatrixDriveIntent } from './drive-finder'
import { $matrixDriveTaskSelection, clearMatrixDriveTaskSelections, clearMatrixDriveTaskSelectionsIfCurrent, matrixDriveTaskInputSelections, type MatrixDriveTaskScope, removeMatrixDriveTaskSelection, selectMatrixDriveFile, setMatrixDriveTaskScope } from './drive-selection'
import { firstSignInLanguage } from './first-language'
import { $firstRunGreetingFailed, $firstRunGreetingSent, firstRunGreetingSeed, firstRunGreetingSent, isFirstRunDialogueMessage, sendFirstRunGreeting, withoutFirstRunGreetingSeed } from './first-run-greeting'
import { FirstRunGreetingSender } from './first-run-greeting-sender'
import { type MatrixForwardTarget, matrixForwardTargets } from './forward-targets'
import { useFounderCopy } from './founder/founder-copy'
import { $founderDraftOpen, closeFounderDraft, useFounderChatRequests } from './founder/founder-store'
import { FounderHeaderIdentity } from './founder/header-identity'
import { isFounderRoom } from './founder/roster-founder'
import { accountUsesAtumFree } from './google-account-free'
import { AssistantGreeting } from './greeting'
import { groupAssistantMode, groupAssistantRecipients, groupReplyMentions, groupTypedMentions } from './group-assistants'
import { MatrixGroupHeaderTopic } from './group-details'
import { groupRoomCopy } from './group-room-copy'
import { groupRecipientChoice, useGroupRoomPolicy } from './group-room-policy'
import { GroupThreadPreview } from './group-thread-preview'
import { $matrixHistoryReveal, clearExactMatrixHistoryReveal, clearMatrixHistoryReveal, companyHistoryRevealProjected, revealMatrixHistoryMessage } from './history-search'
import { registerInAppBrowser } from './in-app-links'
import { invocationCopy, invocationNoticeVisible } from './invocation-notice'
import { MatrixLanguageProvider } from './language'
import { matrixChatRoomToOpen, matrixRememberedChat, rememberMatrixLastChat } from './last-chat'
import { runMatrixReadinessAction } from './launch-actions'
import { useLaunchCopy } from './launch-copy'
import { MatrixLaunchNotice, matrixLaunchNoticeKind } from './launch-notice'
import { MatrixLinkPreviewCard } from './link-preview-card'
import { matrixMessagePreviewLink } from './link-previews'
import { resolveConversationLook } from './look/resolve-look'
import { MainAgentBadge } from './main-agent-badge'
import { MATRIX_MARKDOWN_HOST } from './markdown-host'
import { filterMatrixHumanMentions, insertMatrixMention, matrixBroadcastAudience, matrixBroadcastConfirmationKind, matrixBroadcastMentions, matrixBroadcastNeedsConfirmation, matrixHereMentionUserIds, matrixHumanMentions, matrixHumanMentionUserIds, matrixMentionMatch, matrixSendMentionsFit } from './matrix-mentions'
import type { PreparedMediaAttachment } from './media-prepare'
import { MatrixPersonAvatar } from './member-avatar'
import { MatrixDeletedMessage, MatrixFailedSend, MatrixFileCard, MatrixFileSave, MatrixMessageContextMenu, MatrixMessageMenu, MatrixMessageMore, type MatrixMessageReactAction, type MatrixMessageSavedAction, MatrixReactionChips, MatrixSenderLine } from './message-actions'
import { matrixMessageRenderKey, matrixRoomShowsSenders, matrixRunBreak } from './message-runs'
import { matrixDateTime, matrixNewDay, matrixTranscriptFormats } from './message-time'
import { matrixChatMicroCopy, useMobileCopy } from './mobile-setup-copy'
import { bindModelNamesAccount, learnSnapshotModelNames } from './model-names'
import { matrixNativeApproval } from './native-approval-predicate'
import { MatrixNavArrows } from './nav-arrows'
import { type MatrixNavEntry, type MatrixNavScreen, recordMatrixNav, resetMatrixNav, setMatrixNavHandler } from './navigation-history'
import { NewAssistantButton } from './new-assistant-button'
import { MatrixNoReplyBanner, matrixUnansweredOwnerMessage } from './no-reply-banner'
import { $panelContext, $panelContextDismissed, dismissPanelContext, forgetPanelContextDismissal, type MatrixPanelContext, panelContextDraft, panelContextIntent, setPanelContext, shownPanelContext } from './panel-context'
import { MatrixPanelSearch, MatrixPanelSearchRow, MatrixScreenPreferencesButton } from './panel-search'
import { directRoomWith } from './people'
import { useMatrixHandleContacts } from './person-handle-contacts'
import { PersonHandleLine } from './person-handle-line'
import { bindMatrixHandleOwnerFromSnapshot, useMatrixChatPeople, useMatrixHandles, useMatrixPeople } from './person-handles'
import { matrixPersonInfoCopy } from './person-info-copy'
import { forgetMatrixRoomShared, matrixConversationInfo, reconcileMatrixRoomShared } from './person-info-model'
import { matrixPersonLine, matrixTypingPersonName } from './person-name'
import { $matrixScreenNew } from './plus-menu'
import { bindMatrixPresenceSnapshot, clearMatrixPresence, matrixPresenceOnline } from './presence-store'
import { privateCosGreetingMarkdown } from './private-cos-greeting'
import { MatrixProfileAvatar } from './profile-avatar'
import { MatrixRailAccount, OwnAvatar, useOwnName } from './rail-account'
import { useRailBadgeCopy } from './rail-badge-copy'
import { matrixChatRailBadge, matrixDriveRailBadge, matrixStoreRailBadge, matrixWorkRailBadge, useMatrixDriveRailView, useMatrixStoreSeen, useMatrixWorkAttention } from './rail-badges'
import { railSurfaceState } from './rail-surfaces'
import { useMatrixReadAttention } from './read-attention'
import { matrixFirstUnreadMessageId } from './read-marker'
import { matrixReadinessCopy, matrixSetupCooldown } from './readiness-copy'
import { richContentCopy } from './rich-content-copy'
import { MatrixRichRow } from './rich-row'
import { MatrixPersonRichText } from './rich-text/person-rich-text'
import { $matrixRightPanel, MATRIX_RIGHT_PANEL_MIN_WINDOW, type MatrixRightPanelScreen, rightPanelToggleCopy, setMatrixRightPanel } from './right-panel'
import { anyAgentPrompts, assistantTarget, primaryAgent, roomAgentHermes, roomAgentUserId, roomRosterAgent, snapshotForRoom } from './room-agent'
import { RoomUpgradeBand } from './room-upgrade-band'
import { MatrixRosterConversations } from './roster-conversations'
import { useRosterCopy } from './roster-copy'
import { useRosterCreateButtonCopy } from './roster-create-button-copy'
import { matrixCanCreateAssistant, type MatrixRosterCreation } from './roster-create-model'
import { $matrixRosterFilterByAccount, availableMatrixRosterFilters, effectiveMatrixRosterFilter, matrixRememberedRosterFilter, rememberMatrixRosterFilter } from './roster-filter'
import { MatrixRosterFilterButton } from './roster-filter-button'
import { DiscoverRosterButton } from './roster-foot-button'
import { type MatrixRosterHit, MatrixRosterMessageResults, useRosterSearchCopy } from './roster-message-results'
import { matrixPrimaryAgentName, matrixRosterAgentName, type MatrixRosterProjection, projectMatrixRoster } from './roster-model'
import { matrixAgentConversationRoom } from './roster-preview'
import { roomTypingUsers } from './roster-working'
import { matrixTeamSpaceRoomCompanyId, matrixTeamSpaceRoomToOpen, matrixTeamSpaceSelection, rememberMatrixTeamSpaceRoom } from './screen-selection'
import { $matrixDeviceToShow } from './security-panel-atoms'
import { MatrixSendState } from './send-state'
import { $matrixSettingsRequest } from './settings-requests'
import type { MatrixSettingsPane } from './settings-sheet'
import { createMatrixSnapshotStore, type MatrixSnapshotStore, MatrixSnapshotStoreProvider, useMatrixSnapshotStore } from './snapshot-atoms'
import { subscribeMatrixSnapshots } from './snapshot-subscription'
import { MatrixStartChatButton } from './start-chat-button'
import { matrixStartupBlocking } from './startup-blocking'
import { $matrixStoreDraft, useMatrixStoreNavigation } from './store/store-nav-atoms'
import { $matrixStoreHubRequest, $matrixStoreShelfRequest, matrixInAppTopUp, openMatrixTopUp } from './store/top-up'
import { useMatrixSurfaces } from './surface-sources'
import { $teamSpaceSidebarHidden, toggleTeamSpaceSidebar } from './team-space-sidebar'
import { ArchivedChannelBanner, ChannelGlyphFor, ChannelHeaderMetaFor, ChannelTitleFor, useChannelTitle } from './team-space/channel-chrome'
import { $companyChannels } from './team-space/channels-store'
import { useLazyCompanyBotLabel as useCompanyBotLabel, useLazyCompanyBotName as useCompanyBotName } from './team-space/company-bot-lazy'
import { ConversationFaceFor, ConversationMenu, ConversationTitleFor, ReadOnlyConversationBanner, useConversationTitle } from './team-space/conversation-chrome'
import { $companyConversations, $companySelfRefs } from './team-space/conversations-store'
import { useTeamSpaceDetailPane } from './team-space/detail-pane'
import { activateTeamSpaceCacheAccount } from './team-space/directory-store'
import type { FormattedText } from './team-space/formatting'
import { companyShortcutHandlers, requestTeamSpaceIntent } from './team-space/intents'
import { $companyInviteInbox, pendingCompanyInvitations, setCompanyInviteInboxAccount, startCompanyInviteInboxPolling } from './team-space/invite-inbox'
import { $matrixInviteJoinRequest, clearMatrixInviteJoinRequest, useMatrixInviteLinkBridge } from './team-space/invite-join'
import { teamSpaceAccountKey, teamSpaceKey } from './team-space/keys'
import { MembershipLineView } from './team-space/membership-line'
import { TeamSpaceMentionContent } from './team-space/mention-content'
import type { TeamSpaceMentionOption } from './team-space/mention-menu'
import { $matrixMessageLinkRequest, useMatrixMessageLinkBridge } from './team-space/message-links'
import { TeamSpaceDayDivider, teamSpaceFirstUnreadMessageId, teamSpaceNewDay, TeamSpaceNewMessagesDivider, TeamSpaceRepliesDivider, TeamSpaceThreadSummary, THREAD_SUMMARY_FACES_MAX } from './team-space/message-parts'
import { teamSpacePersonalChatCopy } from './team-space/personal-chat-copy'
import { PinnedMessageMarker, PinnedMessagesButton } from './team-space/pinned-chrome'
import { $companyPrivateCos, companyPrivateCosBoundRoomId, companyPrivateCosRoom } from './team-space/private-cos-store'
import { teamSpaceReplyActions } from './team-space/reply-target'
import { useSavedMessagesCopy } from './team-space/saved-messages-copy'
import { scheduleAttempts } from './team-space/scheduled-attempt'
import { useScheduledPostsBridge } from './team-space/scheduled-availability'
import { useCompanyChannelFacts } from './team-space/use-channel-facts'
import { prepareMatrixDocumentClose, releaseMatrixDocumentClose, runMatrixCommand } from './text-document-actions'
import { matrixThreadCopy } from './thread-copy'
import { loadTimelineHistoryPage, MATRIX_TIMELINE_SEARCH_PAGES, waitForTimelineProjection } from './timeline-history'
import { followTranscriptEnd } from './transcript-follow'
import { formatMatrixTypingLabel, MatrixTypingIndicator, type MatrixTypingParticipant } from './typing-indicator'
import { MatrixUndecryptableMessage } from './undecryptable-message'
import { MatrixUpdateFooter } from './update-footer'
import { useMatrixCloudStop } from './use-cloud-stop'
import { useRosterSearch } from './use-roster-search'
import { useShellShortcuts } from './use-shell-shortcuts'
import { MatrixDirectAssistantAttribution } from './verified-assistant'
import { useVideoConsentAsk } from './video-consent-ask'
import { ensureVirtualMessageMounted, MatrixVirtualTimeline } from './virtualized-transcript'
import { useMatrixReadAloud } from './voice'
import { MatrixVoiceLedge, MatrixVoiceStart, useMatrixVoiceNote } from './voice-note/composer'
import { useMatrixWalletHistory } from './wallet-ui'
import { reportMatrixWindowFailure } from './window-failure'
import { useMatrixWindowMode } from './window-mode'
import { useWorkConsentAsk } from './work-consent-ask'
import type { MatrixDrivePreviewRequest } from './workbench'
import { useMatrixWorkbenchCopy } from './workbench-copy'
import { matrixWorkbenchCrowdsRoster, matrixWorkbenchScope } from './workbench-scope'

const LazyWorkScreen = lazy(() => import('@/app/work/work-screen').then(m => ({ default: m.WorkScreen })))
const LazyAccountConnectSheet = lazy(() => import('@/app/connections/connect-sheet').then(m => ({ default: m.AccountConnectSheet })))
const LazyCallExperienceHost = lazy(() => import('../calls/host').then(m => ({ default: m.CallExperienceHost })))
const LazyCallHeaderControls = lazy(() => import('../calls/header-controls').then(m => ({ default: m.CallHeaderControls })))
const LazyCallJoinBanner = lazy(() => import('../calls/join-banner').then(m => ({ default: m.CallJoinBanner })))
const LazyAppBotSetupCard = lazy(() => import('./app-bots/setup-card').then(m => ({ default: m.AppBotSetupCard })))
const LazyMatrixApps = lazy(() => import('./apps').then(m => ({ default: m.MatrixApps })))
const LazyChatMemoryComposerHoldNotice = lazy(() => import('./chat-memory-ui').then(m => ({ default: m.ChatMemoryComposerHoldNotice })))
const LazyChatMemoryHeaderControl = lazy(() => import('./chat-memory-ui').then(m => ({ default: m.ChatMemoryHeaderControl })))
const LazyChatMemorySendGuardBanner = lazy(() => import('./chat-memory-ui').then(m => ({ default: m.ChatMemorySendGuardBanner })))
const LazyChatMemoryThreadStatus = lazy(() => import('./chat-memory-ui').then(m => ({ default: m.ChatMemoryThreadStatus })))
const LazyMatrixChatSearch = lazy(() => import('./chat-search').then(m => ({ default: m.MatrixChatSearch })))
const LazyMatrixCheckInCard = lazy(() => import('./check-in-card').then(m => ({ default: m.MatrixCheckInCard })))
const LazyMatrixCheckInsNotice = lazy(() => import('./check-in-card').then(m => ({ default: m.MatrixCheckInsNotice })))
const LazyMatrixCommandPalette = lazy(() => import('./command-palette').then(m => ({ default: m.MatrixCommandPalette })))
const LazyMatrixApprovalSheet = lazy(() => import('./device-approval').then(m => ({ default: m.MatrixApprovalSheet })))
const LazyMatrixDrive = lazy(() => import('./drive').then(m => ({ default: m.MatrixDrive })))
const LazyMatrixDriveSidebar = lazy(() => import('./drive').then(m => ({ default: m.MatrixDriveSidebar })))
const LazyMatrixDriveTitle = lazy(() => import('./drive').then(m => ({ default: m.MatrixDriveTitle })))
const LazyMatrixExecutionPolicyControl = lazy(() => import('./execution-policy-control').then(m => ({ default: m.MatrixExecutionPolicyControl })))
const LazyMatrixFirstLearningTiles = lazy(() => import('./first-learning-tiles').then(m => ({ default: m.MatrixFirstLearningTiles })))
// The welcome and its Google action must appear together on the card's first frame.
const LazyMatrixFirstRun = lazy(() => import('./first-run-card').then(m => ({ default: m.MatrixFirstRun })))
const LazyMatrixForwardDialog = lazy(() => import('./forward-dialog').then(m => ({ default: m.MatrixForwardDialog })))
const LazyFounderDraftChat = lazy(() => import('./founder/founder-draft-chat').then(m => ({ default: m.FounderDraftChat })))
const LazyFounderIntroCard = lazy(() => import('./founder/intro-card').then(m => ({ default: m.FounderIntroCard })))
const LazyMatrixGoogleWriteProposals = lazy(() => import('./google-write-card').then(m => ({ default: m.MatrixGoogleWriteProposals })))
const LazyGroupRoomSettings = lazy(() => import('./group-room-settings').then(m => ({ default: m.GroupRoomSettings })))
const LazyChatLookPicker = lazy(() => import('./look/look-picker').then(m => ({ default: m.ChatLookPicker })))
const LazyMatrixMacSourcesNotice = lazy(() => import('./mac-sources-notice').then(m => ({ default: m.MatrixMacSourcesNotice })))
const LazyMatrixMobileSetup = lazy(() => import('./mobile-setup').then(m => ({ default: m.MatrixMobileSetup })))
const LazyMatrixModelPicker = lazy(() => import('./model-picker').then(m => ({ default: m.MatrixModelPicker })))
const LazyMatrixPeerIdentityPanel = lazy(() => import('./peer-identity-panel').then(m => ({ default: m.MatrixPeerIdentityPanel })))
const LazyMatrixPersonInfoPanel = lazy(() => import('./person-info-panel').then(m => ({ default: m.MatrixPersonInfoPanel })))
const LazyMatrixProfileEditor = lazy(() => import('./profile-editor').then(m => ({ default: m.MatrixProfileEditor })))
const LazyMatrixRichContentDialog = lazy(() => import('./rich-content-dialog').then(m => ({ default: m.MatrixRichContentDialog })))
const LazyMatrixRosterCreate = lazy(() => import('./roster-create').then(m => ({ default: m.MatrixRosterCreate })))
const LazyVerificationPrompt = lazy(() => import('./security-panel').then(m => ({ default: m.VerificationPrompt })))
const LazyMatrixSettingsSheet = lazy(() => import('./settings-sheet').then(m => ({ default: m.MatrixSettingsSheet })))
const LazyMatrixStoreSidebar = lazy(() => import('./store/store-sidebar').then(m => ({ default: m.MatrixStoreSidebar })))
const LazyMatrixStoreDraftSeed = lazy(() => import('./store/store-try').then(m => ({ default: m.MatrixStoreDraftSeed })))
const LazyPinnedMessagesPanel = lazy(() => import('./team-space/pinned-panel').then(m => ({ default: m.PinnedMessagesPanel })))
const LazyScheduleSendMenu = lazy(() => import('./team-space/scheduled-posts').then(m => ({ default: m.ScheduleSendMenu })))
const LazyMatrixTerminalOffers = lazy(() => import('./terminal').then(m => ({ default: m.MatrixTerminalOffers })))
const LazyVideoConsentCard = lazy(() => import('./video-consent-card').then(m => ({ default: m.VideoConsentCard })))
const LazyMatrixWebPreviewOfferCard = lazy(() => import('./web-preview-offer').then(m => ({ default: m.MatrixWebPreviewOfferCard })))
const LazyWorkConsentCard = lazy(() => import('./work-consent-card').then(m => ({ default: m.WorkConsentCard })))
const LazyMatrixWorkbench = lazy(() => import('./workbench').then(m => ({ default: m.MatrixWorkbench })))
const LazyMatrixWorkspace = lazy(() => import('./workspace').then(m => ({ default: m.MatrixWorkspace })))
const LazyMatrixAccountUnavailable = lazy(() => import('./account-unavailable').then(m => ({ default: m.MatrixAccountUnavailable })))
const LazyMatrixSignIn = lazy(() => import('./sign-in').then(m => ({ default: m.MatrixSignIn })))
const LazyMatrixStartupScreen = lazy(() => import('./startup-screen').then(m => ({ default: m.MatrixStartupScreen })))
const LazyWorkRelayMessageLine = lazy(() => import('@/app/work/relay-chrome').then(m => ({ default: m.WorkRelayMessageLine })))
const LazyGoogleSwitchLine = lazy(() => import('./subscription-fallback-line').then(m => ({ default: m.GoogleSwitchLine })))
const LazyServedOnMacLine = lazy(() => import('./subscription-fallback-line').then(m => ({ default: m.ServedOnMacLine })))
const LazySubscriptionFallbackLine = lazy(() => import('./subscription-fallback-line').then(m => ({ default: m.SubscriptionFallbackLine })))
const LazyMatrixNativeApprovalCard = lazy(() => import('./native-command-approval').then(m => ({ default: m.MatrixNativeApprovalCard })))
const LazyMatrixBotApiRich = lazy(() => import('./app-bots/bot-api-rich').then(m => ({ default: m.MatrixBotApiRich })))
const LazyMatrixBotApiPhotoView = lazy(() => import('./app-bots/bot-photo').then(m => ({ default: m.MatrixBotApiPhotoView })))
const LazyMatrixAppBotChatChips = lazy(() => import('./app-bots/chat-chips-strip').then(m => ({ default: m.MatrixAppBotChatChips })))
const LazyMatrixVoiceTranscriptInline = lazy(() => import('./voice-note/transcript').then(m => ({ default: m.MatrixVoiceTranscriptInline })))
const LazyMatrixNotificationLevelMenu = lazy(() => import('./notification-level-menu').then(m => ({ default: m.MatrixNotificationLevelMenu })))
const LazyMatrixMembers = lazy(() => import('./conversation-controls').then(m => ({ default: m.MatrixMembers })))
const LazyCompanyAIAnswer = lazy(() => import('./company-ai-answer').then(m => ({ default: m.CompanyAIAnswer })))
const LazyCompanyAIAvatar = lazy(() => import('./company-ai-status').then(m => ({ default: m.CompanyAIAvatar })))
const LazyCompanyAIThreadStatusLine = lazy(() => import('./company-ai-thread-status').then(m => ({ default: m.CompanyAIThreadStatusLine })))
const LazyMatrixCompanyChannelMenu = lazy(() => import('./company-channel-menu').then(m => ({ default: m.MatrixCompanyChannelMenu })))
const LazyMatrixCompanyMembersButton = lazy(() => import('./company-channel-menu').then(m => ({ default: m.MatrixCompanyMembersButton })))
const LazyChannelIntroFor = lazy(() => import('./team-space/channel-intro').then(m => ({ default: m.ChannelIntroFor })))
const LazyCompanyChannelEmptyState = lazy(() => import('./team-space/channel-empty-state').then(m => ({ default: m.CompanyChannelEmptyState })))
const LazyCompanyBotDmIntro = lazy(() => import('./team-space/company-bot-dm-intro').then(m => ({ default: m.CompanyBotDmIntro })))
const LazyCompanyBotProfileButton = lazy(() => import('./team-space/company-bot-profile-sheet').then(m => ({ default: m.CompanyBotProfileButton })))
const LazyCompanyBotProfileHost = lazy(() => import('./team-space/company-bot-profile-sheet').then(m => ({ default: m.CompanyBotProfileHost })))
const LazyTeamSpaceFormattingBar = lazy(() => import('./team-space/formatting-bar').then(m => ({ default: m.TeamSpaceFormattingBar })))
const LazyTeamSpaceFormattingToggle = lazy(() => import('./team-space/formatting-bar').then(m => ({ default: m.TeamSpaceFormattingToggle })))
const LazyTeamSpaceMentionMenu = lazy(() => import('./team-space/mention-menu').then(m => ({ default: m.TeamSpaceMentionMenu })))
const LazyTeamSpaceSlashMenu = lazy(() => import('./team-space/slash-menu').then(m => ({ default: m.TeamSpaceSlashMenu })))
const LazyCompanyBotNameFor = lazy(() => import('./team-space/private-cos-chrome').then(m => ({ default: m.CompanyBotNameFor })))
const LazyPrivateCosFaceFor = lazy(() => import('./team-space/private-cos-chrome').then(m => ({ default: m.PrivateCosFaceFor })))
const LazyPrivateCosMenu = lazy(() => import('./team-space/private-cos-chrome').then(m => ({ default: m.PrivateCosMenu })))

const EMPTY_PALETTE_ACTIONS: MatrixPaletteAction[] = []

declare global {
  interface Window {
    atumMatrix: MatrixUiBridge
  }
}

const initial: MatrixSnapshot = { state: 'signed_out', identity: null, rooms: [], roomId: null, messages: [], error: null }
const initialWindowFacts: MatrixWindowFacts = { platform: '', isFullscreen: false, windowButtonPosition: null, overlayWidth: 0 }
const EMPTY_COMPOSER_MESSAGES: readonly ThreadMessage[] = []

const sidePanelPercentFor = (splitWidth: number): number =>
  atumSidePanelPercent(fitAtumSidePanelWidth(ATUM_SIDE_PANEL_DEFAULT_WIDTH, splitWidth), splitWidth)

function useTranscriptFormats(locale: string) {
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone

  return useMemo(() => matrixTranscriptFormats(locale, timeZone), [locale, timeZone])
}

type ConversationActionsValue = {
  formats: ReturnType<typeof matrixTranscriptFormats>
  room: MatrixRoom
  teamSpaceLayout?: boolean
  accountKey?: string
  cloud?: boolean
  assistantUserId?: string
  assistantName?: string
  ownerUserId?: string
  ownerDeviceId?: string
  members?: MatrixMember[]
  agents?: readonly MatrixAgentView[]
  appBots?: readonly AppDescriptor[]
  savedWritable?: boolean
  canPinMessages?: boolean
  openThread?: (rootId: string) => void
  threadRootId?: string
  offline?: boolean
  fail: (cause?: unknown) => void
  openAppBot(appId: string): Promise<void>
  hermes?: MatrixSnapshot['hermes']
  listening: boolean
  recover: boolean
  assistantEligible: boolean
  topUp?: () => Promise<void>
  agentUserIds?: readonly string[]
  citationSenderName?(eventId: string): string | undefined
  composer?: MatrixComposerActions | null
  openAppRoute?: (appId: string, routeId: string, startParam?: string) => void
  firstRunGreetingReplyId?: string
  firstRunConnections?: {
    assistantName: string
    googleAssistant?: MatrixSnapshot['googleAssistant']
    learningOffered: boolean
    roomId?: string
    trackOpen?: boolean
    usesAtumFree: boolean
  }
  forward?: (message: MatrixMessage, sourceName: string) => void
  captureCard?: CompanyBoardCapture
  restoreMessages?: () => void
  backupAvailable?: boolean
  reviewDevices?: (thisMac: boolean) => void
}

const ConversationActions = createContext<ConversationActionsValue | null>(null)

type MatrixThreadFilter = 'recent' | 'following' | 'unread'
interface MatrixThreadView { roomId: string; filter: MatrixThreadFilter; rootId?: string; fromList?: boolean }

function jumpToMessage(eventId: string, root: ParentNode = window.document, retryIfVirtual = false): boolean {
  const findTarget = () =>
    [...root.querySelectorAll<HTMLElement>('[data-matrix-message-id]')].find(el => el.dataset.matrixMessageId === eventId)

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
  const time = useMemo(() => new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(entry.occurredAt), [entry.occurredAt, locale])
  const own = entry.role === 'owner'

  return (
    <div className={`relative flex flex-col gap-1 py-2 ${own ? 'items-end' : 'items-start'}`} data-app-history-id={entry.id} data-app-history-role={own ? 'owner' : 'app'} data-slot={own ? 'aui_user-message-root' : 'aui_assistant-message-root'}>
      <span className="text-xs text-(--atum-ink-faint)" data-app-history-source>{appLocalizedCopy(entry.source.label, locale, entry.source.id)} · {time}</span>
      <div className={own ? 'composer-human-message max-w-full whitespace-pre-wrap break-words' : 'app-history-message matrix-chat-bubble max-w-full'}>
        {own ? entry.text : <MarkdownContent host={MATRIX_MARKDOWN_HOST} isRunning={false} text={entry.text} />}
      </div>
    </div>
  )
})

function connectLimitedAppBot(appId: string, fail?: () => void) {
  void window.atumMatrix.apps?.connection(appId, 'begin', { autoConfirm: true }).catch(() => fail?.())
}

function AppBotOutcomeAction({
  action, appId, fail, fallbackAppName, locale, onOpenBot, onSelectApp
}: {
  action?: AppBotOutcome['action'] | NonNullable<MatrixMessage['appBot']>['action'] | null
  appId: string
  fail?: () => void
  fallbackAppName?: string
  locale: ReturnType<typeof useI18n>['locale']
  onOpenBot: (appId: string) => void
  onSelectApp: (appId: string) => void
}) {
  if (!action) { return null }
  const copy = appChatCopy(locale)
  const appName = fallbackAppName ?? ('app' in action ? action.app : '')

  if (action.kind === 'open_setup') {
    return <Button className="ms-2" onClick={() => onOpenBot(appId)} size="sm" type="button" variant="text">{copy.startBot}</Button>
  }

  if (action.kind === 'connect_account') {
    return <Button className="ms-2" onClick={() => connectLimitedAppBot(appId, fail)} size="sm" type="button" variant="text">{copy.connectAccount('app' in action ? action.app : '')}</Button>
  }

  if (action.kind === 'open_bot_dm') {
    return <Button className="ms-2" onClick={() => onOpenBot(appId)} size="sm" type="button" variant="text">{copy.openBot(appName)}</Button>
  }

  if (action.kind === 'open_app_route') {
    return <Button className="ms-2" onClick={() => onSelectApp(appId)} size="sm" type="button" variant="text">{copy.openBot(appName)}</Button>
  }

  return null
}

function MatrixSenderFace({
  botApp, companyAgent, companyAIPrincipal, companyBotProfile, locale, name, senderAgent, senderId, senderMember, size, tabIndex
}: {
  botApp?: AppDescriptor
  companyAgent: boolean
  companyAIPrincipal?: string
  companyBotProfile?: { accountKey: string; companyId: string; roomId: string }
  locale: ReturnType<typeof useI18n>['locale']
  name: string
  senderAgent?: MatrixAgentView
  senderId: string
  senderMember?: MatrixMember
  size: 'lg' | 'sm'
  tabIndex?: number
}) {
  const cls = size === 'lg' ? 'size-9 shrink-0 text-sm leading-none' : 'size-7 shrink-0 text-[0.6875rem] leading-none'

  const face = companyAgent ? (
    <Suspense fallback={null}>
      <LazyCompanyAIAvatar className={cls} name={name} principal={companyAIPrincipal ?? senderId} />
    </Suspense>
  ) : botApp && size === 'sm' ? (
    <AppCatalogAvatar app={botApp} className="size-7 text-[0.6875rem] leading-none" locale={locale} tile />
  ) : (
    <MatrixPersonAvatar agent={senderAgent} avatarMxc={senderMember?.avatarMxc} className={cls} id={senderId} name={name} presence={false} />
  )

  return companyBotProfile ? (
    <Suspense fallback={face}>
      <LazyCompanyBotProfileButton className="block rounded-full focus-visible:outline-2 focus-visible:outline-(--atum-accent) hover:opacity-90" data-matrix-company-bot-face tabIndex={tabIndex} target={companyBotProfile}>
        {face}
      </LazyCompanyBotProfileButton>
    </Suspense>
  ) : face
}

const MatrixMembershipRow = memo(function MatrixMembershipRow({ line }: { line: MatrixMembershipLine }) {
  const action = useContext(ConversationActions)
  const people = useMatrixChatPeople(action?.members, action?.ownerUserId)
  const you = line.userId === action?.ownerUserId

  const named = line.name && !people.members?.some(member => member.userId === line.userId)
    ? { ...people, members: [...(people.members ?? []), { userId: line.userId, name: line.name }] }
    : people

  return (
    <div data-slot="aui_system-message-root">
      <MembershipLineView kind={line.kind} name={you ? '' : matrixPersonLine(line.userId, named)} timestamp={line.timestamp} you={you} />
    </div>
  )
})

type MatrixEventMetadata = {
  matrix: MatrixMessage
  consecutiveReply: boolean
  runStart: boolean
  runEnd: boolean
  dayStart: boolean
  isLatestIncoming?: boolean
  isLatestOwn?: boolean
  isFirstUnread?: boolean
  isSaved?: boolean
  isPinned?: boolean
  threadSummary?: MatrixThread
  reply?: MatrixMessage
  question?: MatrixMessage
  answered?: boolean
  threadReplies?: number
  appBotOutcome?: AppBotMessageOutcome
  renderKey?: string
}

const matrixEventMetadataEqual = (left: MatrixEventMetadata, right: MatrixEventMetadata): boolean =>
  left === right || (
    left.matrix === right.matrix && left.consecutiveReply === right.consecutiveReply &&
    left.runStart === right.runStart && left.runEnd === right.runEnd && left.dayStart === right.dayStart &&
    left.isLatestIncoming === right.isLatestIncoming && left.isLatestOwn === right.isLatestOwn &&
    left.isFirstUnread === right.isFirstUnread && left.isSaved === right.isSaved && left.isPinned === right.isPinned &&
    left.threadSummary === right.threadSummary &&
    left.reply === right.reply && left.question === right.question && left.answered === right.answered &&
    left.threadReplies === right.threadReplies && left.appBotOutcome === right.appBotOutcome && left.renderKey === right.renderKey
  )

interface MatrixEventTranscriptRow { id: string; renderKey?: string; timestamp: number; row: MatrixEventMetadata }
type MatrixTranscriptRow =
  | MatrixEventTranscriptRow
  | { id: string; renderKey?: string; timestamp: number; row: { membership: MatrixMembershipLine } }
  | { id: string; renderKey?: string; timestamp: number; row: { appHistory: MatrixAppHistoryEntry } }

function renderMatrixTranscriptRow(item: MatrixTranscriptRow, index: number) {
  const { row } = item

  if ('membership' in row) { return <MatrixMembershipRow line={row.membership} /> }

  if ('appHistory' in row) { return <AppHistoryMessageBubble entry={row.appHistory} /> }

  if (row.matrix.googleSwitch && !row.matrix.redacted) {
    return (
      <div data-slot="aui_system-message-root">
        <Suspense fallback={null}>
          <LazyGoogleSwitchLine switched={row.matrix.googleSwitch} timestamp={row.matrix.timestamp} />
        </Suspense>
      </div>
    )
  }

  return <MatrixEventMessageBubble position={index + 1} row={row} />
}

const MatrixTimestamp = memo(function MatrixTimestamp({ className, full, timestamp, value }: { className?: string; full: string; timestamp: number; value: string }) {
  return <Tip label={full}><time className={className} dateTime={matrixDateTime(timestamp)} tabIndex={0}>{value}</time></Tip>
})

const MatrixEventMessageBubble = memo(
  function MatrixEventMessageBubble({ position, row }: { position: number; row: MatrixEventMetadata }) {
    const snapshotStore = useMatrixSnapshotStore()
  const copy = useMatrixCopy()
    const chat = useChatCopy()
    const savedCopy = useSavedMessagesCopy()
    const action = useContext(ConversationActions)
    const { locale, t } = useI18n()

    const companyAIScope = action?.room.companyChannel && action.accountKey ? companySpaceScope(action.accountKey, action.room.companyChannel.companyId) : ''
    const companyAI = useStore($companyAIStatuses, { keys: companyAIScope ? [companyAIScope] : [] })[companyAIScope]
    const privateCosCompanyId = action?.room.companyPrivateCos?.companyId
    const privateCosKey = action?.accountKey && privateCosCompanyId ? teamSpaceKey(action.accountKey, privateCosCompanyId) : ''
    const privateCosState = useStore($companyPrivateCos, { keys: privateCosKey ? [privateCosKey] : [] })[privateCosKey]
    const people = useMatrixChatPeople(action?.members, action?.ownerUserId)

    const { matrix: message, reply, consecutiveReply, runStart, runEnd, question, dayStart, threadReplies, appBotOutcome } = row
    const botApp = action?.appBots ? botApiAppForMessage(action.appBots, message) : undefined
    const botApi = action && botApp ? authorizedBotApi(botApp, message, action.room.encrypted) : undefined
    const botApiRich = action && botApp ? authorizedBotApiRich(botApp, message, action.room.encrypted) : undefined

    const botApiRichContext: BotApiRichContext | undefined = botApiRich && botApp && action
      ? { app: botApp, messageId: message.id, room: action.room, ownUserId: action.ownerUserId, thread: Boolean(action.threadRootId || message.threadRootId || message.inThread), latestIncomingId: row.isLatestIncoming ? message.id : undefined, composer: action.composer, openAppRoute: action.openAppRoute }
      : undefined

    const privateCosGreeting = privateCosGreetingMarkdown(message)

    const [reported, setReported] = useState(false)
    const [pinning, setPinning] = useState(false)
    const [savedOverride, setSavedOverride] = useState<boolean | null>(null)
    const [savedPending, setSavedPending] = useState(false)
    const [toCardFailed, setToCardFailed] = useState(false)
    const [toCardAdded, setToCardAdded] = useState<string>()
    const [readAloudFailure, setReadAloudFailure] = useState<string>()

    const formats = action!.formats
    const settled = !message.decryptionFailed && !message.pending && !message.failed
    const companyAnswer = companyAIAnswerProjection(message)
    const privateCosRoom = action?.room && companyPrivateCosRoom(privateCosState, [action.room])
    const privateCosBinding = privateCosState?.view.state === 'ready' ? privateCosState.view.binding : undefined

    const companyStatus = action?.room.companyChannel
      ? companyAIThreadStatus(message, companyAI)
      : privateCosRoom ? companyAIPrivateCosStatus(message, privateCosBinding?.agentUserId) : undefined

    const companyAgent = Boolean(
      (!message.own && companyAnswer && action?.room.companyChannel?.companyId === companyAnswer.companyId &&
        action.room.companyChannel.channelId === companyAnswer.channelId && (!companyAI || companyAI.agent.userId === message.sender)) ||
      companyStatus
    )

    const companyBotId = message.own || botApp || action?.agentUserIds?.includes(message.sender)
      ? undefined
      : companyAI && message.sender === companyAI.agent.userId
        ? companyAI.companyId
        : privateCosRoom && message.sender === privateCosBinding?.agentUserId ? privateCosCompanyId : undefined

    const companyBotName = useCompanyBotLabel(
      action?.accountKey ?? '', companyBotId,
      companyAI?.agent.displayName ?? (companyBotId ? action?.members?.find(m => m.userId === message.sender)?.name : undefined)
    )

    const companyBotProfile = companyBotId && action?.accountKey ? { accountKey: action.accountKey, companyId: companyBotId, roomId: action.room.id } : undefined

    const agent = Boolean(!message.own && (action?.agentUserIds?.includes(message.sender) || companyAgent))
    const authenticatedBotNotice = message.appBot?.authenticated === true && message.appBot.kind === 'notice'
    const status = (agent && Boolean(message.notice)) || authenticatedBotNotice || Boolean(companyStatus)
    const ownAssistant = Boolean(!message.own && action?.assistantEligible && message.sender === action.assistantUserId)

    const previewLink = action && !status && !privateCosGreeting && !(message.checkIn && ownAssistant)
      ? matrixMessagePreviewLink(message, action.room.encrypted, botApiRich)
      : null

    const person = !message.own && !agent && message.sender !== action?.assistantUserId
    const group = Boolean(action?.room && matrixRoomShowsSenders(action.room))
    const senderMember = action?.members?.find(m => m.userId === message.sender)
    const senderAgent = action?.agents?.find(v => v.userId === message.sender)
    const flat = Boolean(action?.teamSpaceLayout)
    const savedScope = Boolean(action?.room.companyChannel || action?.room.companyConversation)
    const flatRunStart = runStart !== false || Boolean(dayStart)
    const incomingRich = !message.own && !companyAgent && !botApp && !status && !privateCosGreeting && !(flat && message.mentions) ? message.formattedBody : undefined
    const mentioned = Boolean(!message.own && action?.ownerUserId && (message.mentions?.room || message.mentions?.userIds.includes(action.ownerUserId)) && (!flat || teamSpaceMentionTint(action.room)))

    const projectedSaved = Boolean(savedScope && row.isSaved)
    const saved = savedOverride ?? projectedSaved
    useEffect(() => { if (savedOverride === projectedSaved) { setSavedOverride(null) } }, [projectedSaved, savedOverride])

    const menuLabel = [t.matrixShell.messageActions, t.matrixShell.messagePosition(position), Number.isFinite(message.timestamp) ? formats.menu.format(message.timestamp) : ''].filter(Boolean).join(' · ')
    const name = message.sender === action?.assistantUserId ? action.assistantName : companyBotProfile ? companyBotName : matrixPersonLine(message.sender, people)
    const ready = Boolean(action?.composer?.ready)
    const assistantChat = Boolean(action?.room.assistant && action.assistantEligible)
    const transcript = message.voiceTranscript?.status !== 'empty' ? message.voiceTranscript : undefined
    const text = botApi?.photo || message.attachment || transcript || message.redacted ? '' : message.body
    const actionable = Boolean(action && settled && !message.redacted && message.id.startsWith('$') && action.room.membership === 'join' && (message.encrypted || !action.room.encrypted))
    const nativeApproval = agent && actionable && !flat ? matrixNativeApproval(message) : null

    const stableMessageLinkTarget = actionable && action?.room.companyChannel
      ? { companyId: action.room.companyChannel.companyId, roomId: action.room.id, eventId: message.id, ...(action.threadRootId && action.threadRootId !== message.id ? { threadRootId: action.threadRootId } : {}) }
      : undefined

    const stableMessageLink = validMatrixMessageLinkTarget(stableMessageLinkTarget) ? matrixMessageLink(stableMessageLinkTarget) : undefined
    const pinned = Boolean(row.isPinned)

    const onPin = actionable && action?.canPinMessages
      ? () => { setPinning(true); void window.atumMatrix.command({ kind: 'pinMessage', roomId: action.room.id, eventId: message.id, pinned: !pinned }).catch(action.fail).finally(() => setPinning(false)) }
      : undefined

    const onMarkUnread = actionable && action && !message.thread && !action.threadRootId && savedScope && message.id.startsWith('$')
      ? () => void window.atumMatrix.command({ kind: 'markUnreadFrom', roomId: action.room.id, eventId: message.id }).catch(action.fail)
      : undefined

    const captureCard = action?.captureCard

    const toCard = captureCard && stableMessageLink && text && !message.attachment && !message.companyFile && !botApi?.photo && !status
      ? { busy: captureCard.busy, label: teamSpacePersonalChatCopy(locale).turnIntoTask, onSelect: () => { setToCardFailed(false); void captureCard.capture(text, stableMessageLink).then(cardId => cardId && setToCardAdded(cardId)).catch(() => setToCardFailed(true)) } }
      : undefined

    const nameOf = (userId: string) =>
      userId === action?.ownerUserId ? t.dm.you : userId === action?.assistantUserId ? (action.assistantName ?? matrixPersonLine(userId, people)) : matrixPersonLine(userId, people)

    const downloadFile = () => action && void window.atumMatrix.command({ kind: 'download', roomId: action.room.id, eventId: message.id, ...(message.companyFile ? { companyFile: true as const } : {}) }).catch(action.fail)

    const retryFailed = async () => {
      if (!action) { throw new Error('matrix_unsent_message_changed') }
      await runMatrixCommand({ kind: 'resend', roomId: action.room.id, eventId: message.id })
    }

    const react = (key: string, reacted: boolean) => action && void window.atumMatrix.command({ kind: 'react', roomId: action.room.id, eventId: message.id, key, reacted }).catch(action.fail)
    const reactAction: MatrixMessageReactAction | undefined = actionable ? { reactions: message.reactions ?? [], onReact: react } : undefined
    const threadSummary = row.threadSummary

    const { onReply, onThread } = teamSpaceReplyActions({
      teamSpace: savedScope,
      quote: actionable && action?.composer?.replies ? () => action.composer?.reply(message) : undefined,
      openThread: actionable && action?.openThread && !message.thread && !action.threadRootId ? () => action.openThread?.(message.id) : undefined
    })

    const savedAction: MatrixMessageSavedAction | undefined = savedScope && actionable && action?.savedWritable
      ? {
          active: saved, busy: savedPending, label: saved ? savedCopy.remove : savedCopy.save,
          onSelect: () => {
            const next = !saved
            setSavedPending(true)
            void window.atumMatrix.command({ kind: 'savedMessage', roomId: action.room.id, eventId: message.id, saved: next })
              .then(() => setSavedOverride(next)).catch(action.fail).finally(() => setSavedPending(false))
          }
        }
      : undefined

    const retryOwn = message.own && assistantChat && text ? () => action?.composer?.resend(message.body) : undefined
    const deleteFailed = message.failed && action ? () => window.atumMatrix.command({ kind: 'discard', roomId: action.room.id, eventId: message.id }).then(() => undefined) : undefined
    const underText = message.own || flat || !group ? '' : 'ps-9'
    const threadQuote = Boolean(action?.threadRootId && message.replyTo !== action.threadRootId)
    const quote = Boolean(message.replyTo && (threadQuote || (!action?.threadRootId && (!consecutiveReply || message.thread || (!agent && !message.resultFor)))) && !message.decryptionFailed && !message.redacted)
    const forwardableKind = message.own || person || (agent && !status && !message.interim && !(message.checkIn && ownAssistant))

    const onForward = action?.forward && actionable && forwardableKind && !message.notice && !message.progress && !message.companyFile &&
      (Boolean(text) || message.attachment) && !(botApi?.photo && !message.attachment) && message.rich?.kind !== 'video'
      ? () => action.forward?.(message, message.own ? t.dm.you : (name ?? message.sender))
      : undefined

    const sharedMenu = { label: menuLabel, link: stableMessageLink, onForward, onMarkUnread, onPin, onReply, onThread, pinned, pinning, react: reactAction, saved: savedAction, text, toCard }

    const ownMenu = message.own && action && (settled || message.failed) && !message.redacted && (text || retryOwn || actionable || deleteFailed) ? (
      <MatrixMessageMenu
        {...sharedMenu}
        deleteNote={assistantChat ? chat.deleteMessageAssistantNote(action.assistantName ?? t.matrixShell.assistantName) : undefined}
        findDisabled={action.hermes === 'running'}
        kind="own"
        onDelete={actionable ? () => window.atumMatrix.command({ kind: 'redact', roomId: action.room.id, eventId: message.id }).then(() => undefined) : deleteFailed}
        onEdit={actionable && text && ready ? () => action.composer?.editMessage(message) : undefined}
        onFindAnswer={undefined}
        onRetry={retryOwn}
        retryDisabled={!ready}
      />
    ) : undefined

    const otherSender = message.sender !== action?.ownerUserId

    const reportMenu = person && action && actionable && (otherSender || text) ? (
      <MatrixMessageMenu
        {...sharedMenu}
        kind="report"
        onReport={otherSender ? reason => window.atumMatrix.command({ kind: 'reportEvent', roomId: action.room.id, eventId: message.id, userId: message.sender, ...(reason ? { reason } : {}) }).then(() => setReported(true)) : undefined}
        reported={otherSender ? reported : undefined}
      />
    ) : undefined

    const answer = Boolean(agent && !status && !message.interim && action && settled && (text || message.attachment) && !(message.checkIn && ownAssistant))
    const showAvatar = group && !message.own && !status && (person || agent) && runEnd !== false
    const flatName = message.own ? (senderMember?.name ?? t.dm.you) : (name ?? message.sender)
    const time = Number.isFinite(message.timestamp) ? formats.clock.format(message.timestamp) : ''
    const fullTime = time ? `${time} · ${formats.fullDate.format(message.timestamp)}` : ''
    const timestamp = time ? <MatrixTimestamp className="shrink-0 text-xs text-(--atum-ink-faint)" full={fullTime} timestamp={message.timestamp} value={time} /> : undefined
    const timeEligible = settled && !status && !message.progress && !(message.checkIn && ownAssistant)
    const personEdited = Boolean(message.edited && !agent && !botApp)

    const editTime = personEdited && message.editedAt !== undefined
      ? chat.editedAt(matrixNewDay(message.timestamp, message.editedAt) ? `${formats.clock.format(message.editedAt)} · ${formats.fullDate.format(message.editedAt)}` : formats.clock.format(message.editedAt))
      : undefined

    const sending = Boolean(message.own && message.pending)
    const seenSlot = Boolean(message.own && !flat && !message.redacted && !message.failed && !message.decryptionFailed && row.isLatestOwn)
    const editedLabel = matrixChatMicroCopy[locale].edited

    const bubbleMeta = !flat && time && (timeEligible || (sending && !status)) ? (
      <span className="matrix-bubble-meta" data-matrix-bubble-meta>
        {personEdited && <Tip label={editTime}><span data-matrix-edited tabIndex={editTime ? 0 : undefined}>{editedLabel}</span></Tip>}
        <MatrixTimestamp full={fullTime} timestamp={message.timestamp} value={time} />
        {sending ? <span aria-label={copy.pending} className="inline-flex items-center" data-matrix-sending role="status"><Clock aria-hidden className="size-3" /></span> : null}
      </span>
    ) : undefined

    const bubbleMetaRoom = `calc(${time.length + (personEdited ? editedLabel.length + 1 : 0)}ch + ${sending ? '1.125rem' : '0rem'} + 0.75rem)`
    const bubbleMetaFlow: 'plain' | 'markdown' | 'row' = message.own && !flat ? 'plain' : botApi || (companyAgent && companyAnswer) || incomingRich ? 'row' : 'markdown'

    const threadSummaryFaces = [...new Set((threadSummary?.replies ?? []).map(r => r.sender))].slice(0, THREAD_SUMMARY_FACES_MAX).map(userId => {
      const member = action?.members?.find(v => v.userId === userId)
      const cos = companyAI?.agent.userId === userId ? companyAI.agent : undefined

      return { id: userId, name: cos?.displayName ?? member?.name ?? nameOf(userId), avatarMxc: member?.avatarMxc, agent: action?.agents?.find(v => v.userId === userId), ...(cos ? { companyAIPrincipal: cos.principal } : {}) }
    })

    if (companyStatus && !companyAIThreadStatusShown(companyStatus)) { return null }

    const onOpenBot = (id: string) => { if (action) { void action.openAppBot(id) } }

    const onSelectApp = (id: string) => { void window.atumMatrix.command({ kind: 'selectApp', appId: id }).catch(action?.fail) }

    const dividers = (
      <>
        {row.isFirstUnread && !dayStart && <TeamSpaceNewMessagesDivider flat={flat} onJump={() => jumpToMessage(message.id, window.document, true)} />}
        {dayStart && <TeamSpaceDayDivider flat={flat} onJumpToNew={row.isFirstUnread ? () => jumpToMessage(message.id, window.document, true) : undefined} timestamp={message.timestamp} />}
      </>
    )

    return (
      <>
        {flat && dividers}
        <MatrixMessageContextMenu disabled={!(ownMenu || reportMenu || answer)}>
          <div
            className={flat
              ? `group/message relative flex flex-col items-stretch gap-1 ps-[3.75rem] pe-5 hover:bg-(--atum-row-hover) ${mentioned ? 'bg-(--atum-row-hover)' : ''} ${flatRunStart ? 'pt-2 pb-1' : 'py-0.5'}`
              : `group/message relative flex flex-col gap-1 ${message.own ? 'items-end' : 'items-start'} ${mentioned ? 'rounded-(--atum-r-card) bg-(--atum-row-hover)' : ''} ${!message.own && runStart === false ? '-mt-4 pt-0 pb-2' : 'py-2'}`}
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
                  <MatrixSenderFace companyAgent={companyAgent} companyAIPrincipal={companyAI?.agent.principal} companyBotProfile={companyBotProfile} locale={locale} name={flatName} senderAgent={senderAgent} senderId={message.sender} senderMember={senderMember} size="lg" tabIndex={-1} />
                </span>
                {companyBotProfile ? (
                  <Suspense fallback={<span className="truncate text-[0.9375rem] font-bold text-(--atum-ink)">{flatName}</span>}>
                    <LazyCompanyBotProfileButton className="min-w-0 truncate rounded-sm text-[0.9375rem] font-bold text-(--atum-ink) hover:underline focus-visible:outline-2 focus-visible:outline-(--atum-accent)" data-matrix-company-bot-sender target={companyBotProfile}>{flatName}</LazyCompanyBotProfileButton>
                  </Suspense>
                ) : (
                  <span className="truncate text-[0.9375rem] font-bold text-(--atum-ink)">{flatName}</span>
                )}
                {timestamp}
              </div>
            )}
            {group && runStart && (person || agent) && !flat && <MatrixSenderLine name={name ?? message.sender} />}
            <div className={flat ? 'relative flex w-full min-w-0' : `flex w-full min-w-0 gap-1 ${message.own ? 'flex-row-reverse items-start' : 'items-start gap-2'}`}>
              {flat && !flatRunStart && time && (
                <MatrixTimestamp className="absolute -start-11 top-0.5 w-10 text-end text-[0.6875rem] text-(--atum-ink-faint) opacity-0 group-hover/message:opacity-100" full={fullTime} timestamp={message.timestamp} value={time} />
              )}
              {!message.own && !flat && group && (
                <span className="flex w-7 shrink-0 justify-center self-end" data-matrix-avatar={showAvatar ? message.sender : undefined} data-matrix-face-gutter>
                  {showAvatar && <MatrixSenderFace botApp={botApp} companyAgent={companyAgent} companyAIPrincipal={companyAI?.agent.principal} companyBotProfile={companyBotProfile} locale={locale} name={name ?? message.sender} senderAgent={senderAgent} senderId={message.sender} senderMember={senderMember} size="sm" />}
                </span>
              )}
              <div className={flat ? 'min-w-0 flex-1' : `min-w-0 ${message.own ? 'max-w-full' : 'max-w-[78%]'}`} data-matrix-bubble-column={flat ? undefined : true} data-slot={message.own ? 'aui_user-bubble-actions' : 'aui_assistant-message-content'}>
                {message.forwarded && <p className="mb-1 flex items-center gap-1 text-xs text-(--atum-ink-muted)" data-matrix-forwarded><Forward aria-hidden className="size-3.5" />{chat.forwarded}</p>}
                {message.askedFromWork && <p className="mb-1 flex items-center gap-1 text-xs text-(--atum-ink-muted)" data-matrix-asked-from-work>{chat.askedFromWork}</p>}
                {message.redacted ? (
                  <>
                    <MatrixDeletedMessage />
                    {bubbleMeta && <div className="flex justify-end" data-matrix-meta-after>{bubbleMeta}</div>}
                  </>
                ) : nativeApproval && action ? (
                  <Suspense fallback={null}>
                    <LazyMatrixNativeApprovalCard approval={nativeApproval} eventId={message.id} roomId={action.room.id} />
                  </Suspense>
                ) : botApi?.photo && botApp ? (
                  <>
                    <Suspense fallback={null}>
                      <LazyMatrixBotApiPhotoView appId={botApp.app_id} body={message.body} caption={botApi.photo.caption} eventId={message.id} fallbackText={botApi.fallbackText} formattedBody={botApiRich ? (botApiRich.text.kind === 'html' ? botApiRich.text.html : undefined) : botApi.formattedBody} locale={locale} photo={botApi.photo} roomId={action!.room.id} />
                    </Suspense>
                    {botApiRich && botApiRichContext ? (
                      <Suspense fallback={<MatrixBotApiKeyboard keyboard={botApi.keyboard} />}>
                        <LazyMatrixBotApiRich body={message.body} context={botApiRichContext} rich={botApiRich} withText={false} />
                      </Suspense>
                    ) : <MatrixBotApiKeyboard keyboard={botApi.keyboard} />}
                    {bubbleMeta && <div className="flex justify-end" data-matrix-meta-after>{bubbleMeta}</div>}
                  </>
                ) : message.rich && settled && action ? (
                  <>
                    <MatrixRichRow key={`${action.room.id}:${message.id}`} message={message} room={action.room} save={message.attachment ? downloadFile : undefined} />
                    {bubbleMeta && <div className="flex justify-end" data-matrix-meta-after>{bubbleMeta}</div>}
                  </>
                ) : (message.attachment || transcript) && !message.decryptionFailed ? (
                  <MatrixFileCard
                    action={settled && message.attachment ? <MatrixFileSave name={message.body} onSave={downloadFile} /> : undefined}
                    footer={transcript ? <Suspense fallback={null}><LazyMatrixVoiceTranscriptInline key={transcript.eventId} transcript={transcript} /></Suspense> : undefined}
                    meta={bubbleMeta} name={message.body} size={message.attachmentSize}
                  />
                ) : (
                  <>
                    <div
                      className={(flat && !status ? 'matrix-flat-message whitespace-pre-wrap break-words' : message.own ? `composer-human-message whitespace-pre-wrap break-words${previewLink ? ' ms-auto w-fit max-w-full' : ''}` : status || (message.checkIn && ownAssistant) ? 'py-1' : `matrix-chat-bubble whitespace-pre-wrap break-words${previewLink ? ' w-fit max-w-full' : ''}`) + (bubbleMeta ? ' matrix-bubble-timed' : '')}
                      data-matrix-meta-flow={bubbleMeta ? bubbleMetaFlow : undefined}
                      style={bubbleMeta ? ({ '--matrix-meta-room': bubbleMetaRoom } as React.CSSProperties) : undefined}
                    >
                      {quote && (
                        <MatrixReplyQuote
                          label={reply?.own ? t.dm.you : reply?.sender === action?.assistantUserId ? action?.assistantName : reply ? matrixPersonLine(reply.sender, people) : t.dm.reply}
                          reply={reply} silentWhenRedacted={Boolean(reply && reply.sender === action?.assistantUserId)} thread={Boolean(message.thread)}
                        />
                      )}
                      {message.decryptionFailed ? (
                        <MatrixUndecryptableMessage
                          backupAvailable={action?.backupAvailable === true} locale={locale}
                          onDevices={action?.reviewDevices ? () => action.reviewDevices?.(false) : undefined}
                          onRestore={action?.restoreMessages}
                          onReview={action?.reviewDevices ? () => action.reviewDevices?.(false) : undefined}
                          onVerify={action?.reviewDevices ? () => action.reviewDevices?.(true) : undefined}
                          reason={matrixMessageDecryptionReason(message)}
                          senderName={name && name !== message.sender && !name.startsWith('@') ? name : undefined}
                        />
                      ) : message.own && !flat ? (
                        <p className="whitespace-pre-line">{message.body}</p>
                      ) : status ? (
                        companyStatus ? (
                          <Suspense fallback={null}>
                            <LazyCompanyAIThreadStatusLine accountKey={action?.accountKey ?? ''} asNotice companyId={action?.room.companyChannel?.companyId ?? privateCosCompanyId ?? ''} status={companyStatus} />
                          </Suspense>
                        ) : (
                          <p className="text-sm text-(--atum-ink-muted)" data-matrix-notice>
                            {authenticatedBotNotice ? (
                              appBotOutcomeText(locale, message.appBot?.code ?? null, message.appBot?.action && 'app' in message.appBot.action ? message.appBot.action.app : undefined, botApp)
                            ) : message.cloudStatus?.code === 'failed' ? matrixAgentStatusText('failed', locale) : message.body}
                            {authenticatedBotNotice && message.appBot && (
                              <AppBotOutcomeAction action={message.appBot.action} appId={message.appBot.appId} fail={action?.fail} locale={locale} onOpenBot={onOpenBot} onSelectApp={onSelectApp} />
                            )}
                          </p>
                        )
                      ) : message.checkIn && ownAssistant ? (
                        <Suspense fallback={null}>
                          <LazyMatrixCheckInCard nudge={message.checkIn} onAct={ready ? value => action?.composer?.resend(value) : undefined} postedAt={Number.isFinite(message.timestamp) ? message.timestamp : undefined} />
                        </Suspense>
                      ) : botApiRich && botApiRichContext ? (
                        <Suspense fallback={<MatrixBotApiText body={message.body} formattedBody={botApi?.formattedBody} />}>
                          <LazyMatrixBotApiRich body={message.body} context={botApiRichContext} rich={botApiRich} />
                        </Suspense>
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
                        <MatrixPersonRichText fallback={<MarkdownContent host={MATRIX_MARKDOWN_HOST} isRunning={false} text={message.body} />} formattedBody={incomingRich} sourceBody={message.body} />
                      ) : (
                        <MarkdownContent host={MATRIX_MARKDOWN_HOST} isRunning={false} text={message.body} />
                      )}
                      {companyAgent && companyAnswer && (
                        <Suspense fallback={null}>
                          <LazyCompanyAIAnswer
                            answer={companyAnswer}
                            channelName={action?.room.companyChannel?.channelId === companyAnswer.channelId ? action?.room.name : undefined}
                            citationContext={{ senderName: citation => (citation.kind === 'channel' ? action?.citationSenderName?.(citation.eventId) : undefined) }}
                          />
                        </Suspense>
                      )}
                      {bubbleMeta}
                    </div>
                    {previewLink && action && <MatrixLinkPreviewCard botRich={botApiRich} message={message} own={message.own && !flat} roomEncrypted={action.room.encrypted} roomId={action.room.id} />}
                  </>
                )}
              </div>
              {answer && action ? (
                <MatrixMessageMore align="start">
                  <MatrixAnswerMenu
                    {...sharedMenu} fail={action.fail} key={`${action.ownerUserId}:${action.ownerDeviceId}:${action.room.id}:${message.id}`}
                    messageId={message.id} onReadAloudFailure={setReadAloudFailure}
                    onRetry={ownAssistant && question?.body ? () => action.composer?.resend(question.body) : undefined}
                    readAloud={ownAssistant && Boolean(text)} retryDisabled={!ready} roomId={action.room.id} spoken={message.body}
                  />
                </MatrixMessageMore>
              ) : !agent && <MatrixMessageMore align={flat ? 'start' : 'center'}>{message.own ? ownMenu : reportMenu}</MatrixMessageMore>}
            </div>
            {personEdited && !message.redacted && (flat || !bubbleMeta) && (
              <Tip label={editTime}><span className={`text-xs text-(--atum-ink-faint) ${underText}`} data-matrix-edited tabIndex={editTime ? 0 : undefined}>{flat ? chat.edited : matrixChatMicroCopy[locale].edited}</span></Tip>
            )}
            {message.servedOn && !message.answeredByFallback && !message.redacted && reply?.own && reply.id === message.resultFor &&
              message.sender === action?.assistantUserId && isOwnerPrivateAssistantRoom(action?.room, action?.ownerUserId, action?.assistantUserId) && (
                <Suspense fallback={null}>
                  <LazyServedOnMacLine account={`${action.ownerUserId}:${action.ownerDeviceId}`} className={underText} deviceServiceId={message.servedOn} />
                </Suspense>
              )}
            {message.answeredByFallback && message.relayTurn?.kind !== 'fallback' && !message.redacted && (
              <Suspense fallback={null}>
                <LazySubscriptionFallbackLine allowConsent={message.sender === action?.assistantUserId && isOwnerPrivateAssistantRoom(action?.room, action?.ownerUserId, action?.assistantUserId)} className={underText} fallback={message.answeredByFallback} />
              </Suspense>
            )}
            {message.relayTurn && message.relayTurn.kind !== 'none' && !message.redacted && (
              <Suspense fallback={null}>
                <LazyWorkRelayMessageLine chrome={message.relayTurn} className={underText} plan={workRelayNoticePlan(message.answeredByFallback?.plan)} />
              </Suspense>
            )}
            {action?.firstRunGreetingReplyId === message.id && !message.own && (
              <Suspense fallback={null}>
                <LazyMatrixFirstRun connections={{ className: 'mt-(--ak-s2) max-w-[32.5rem]', presentation: 'ask', ...action.firstRunConnections }} />
              </Suspense>
            )}
            {savedScope && saved && (
              <Tip label={savedCopy.marker}><span className={underText} data-matrix-saved-message><BookmarkFilled aria-hidden className="size-3.5 text-(--atum-accent)" /><span className="sr-only">{savedCopy.marker}</span></span></Tip>
            )}
            {pinned && !message.redacted && <span className={underText}><PinnedMessageMarker /></span>}
            {!message.redacted && (message.reactions?.length ?? 0) > 0 && (flat || !nativeApproval) && (
              <div className={flat ? 'flex w-fit max-w-full items-center gap-(--ak-s1)' : underText} data-team-space-message-meta={flat ? true : undefined}>
                <MatrixReactionChips disabled={!actionable} nameOf={nameOf} onToggle={react} reactions={message.reactions!} />
              </div>
            )}
            {!message.redacted && threadSummary && !message.thread && action?.openThread && (
              flat ? (
                <TeamSpaceThreadSummary faces={threadSummaryFaces} lastReplyAt={threadSummary.lastActivityAt} messageId={message.id} onOpen={() => action.openThread?.(message.id)} replyCount={threadSummary.replyCount} unread={threadSummary.unread} />
              ) : (
                <div className={`w-fit max-w-full ${underText}`}>
                  <TeamSpaceThreadSummary faces={threadSummaryFaces} lastReplyAt={threadSummary.lastActivityAt} messageId={message.id} onOpen={() => action.openThread?.(message.id)} replyCount={threadSummary.replyCount} unread={threadSummary.unread} />
                </div>
              )
            )}
            {reported && <span className={`text-xs text-(--atum-ink-muted) ${underText}`} role="status">{chat.reportSent}</span>}
            {message.own && appBotOutcome?.outcome.state === 'notice' && (
              <NoticeBand className="max-w-[42rem]" data-app-bot-outcome={appBotOutcome.outcome.code ?? 'notice'} role="status" tone="notice">
                <span>
                  {appChatCopy(locale).privateOutcome} ·{' '}
                  {appBotOutcomeText(locale, appBotOutcome.outcome.code, appBotOutcome.outcome.action && 'app' in appBotOutcome.outcome.action ? appBotOutcome.outcome.action.app : undefined, action?.appBots?.find(a => a.app_id === appBotOutcome.appId))}
                </span>
                <AppBotOutcomeAction action={appBotOutcome.outcome.action} appId={appBotOutcome.appId} fail={action?.fail ? () => action.fail() : undefined} locale={locale} onOpenBot={onOpenBot} onSelectApp={onSelectApp} />
              </NoticeBand>
            )}
            {message.pending && !bubbleMeta && (
              <span aria-label={copy.pending} className="inline-flex text-(--atum-ink-faint)" data-matrix-sending role="status"><Clock aria-hidden className="size-3" /></span>
            )}
            {(message.failed || message.pending) && <GuardedFailedSend failed={message.failed} key={message.id} offline={action?.offline} onRetry={retryFailed} roomId={action?.room.id ?? ''} />}
            {message.own && !message.redacted && (settled || seenSlot) && (
              <MatrixSendState agents={action?.agents} assistantChat={Boolean(action?.room.assistant)} members={action?.members} message={message} people={people} reserve={seenSlot} />
            )}
            {toCardFailed && <p className="text-xs text-(--atum-ink-muted)" data-company-board-capture-failed role="status">{teamSpacePersonalChatCopy(locale).taskCaptureFailed}</p>}
            {toCardAdded && !toCardFailed && (
              <p className="text-xs text-(--atum-ink-muted)" data-company-board-capture-added role="status">
                {teamSpacePersonalChatCopy(locale).taskAdded}
                {captureCard && <> · <Button className="underline decoration-current" onClick={() => captureCard.open(toCardAdded)} size="inline" variant="link">{teamSpacePersonalChatCopy(locale).openTask}</Button></>}
              </p>
            )}
            {answer && readAloudFailure && <NoticeBand role="status" tone="failure">{readAloudFailure}</NoticeBand>}
            {flat && threadReplies !== undefined && threadReplies > 0 && <TeamSpaceRepliesDivider count={threadReplies} />}
          </div>
        </MatrixMessageContextMenu>
      </>
    )
  },
  (previous, next) => previous.position === next.position && matrixEventMetadataEqual(previous.row, next.row)
)

function MatrixAnswerMenu({
  fail, label, link, messageId, onForward, onPin, onReadAloudFailure, onReply, onRetry, onThread, pinned, pinning, react, readAloud, retryDisabled, roomId, saved, spoken, text
}: Omit<ComponentProps<typeof MatrixMessageMenu>, 'kind' | 'readAloud' | 'onRetry'> & {
  fail(): void; messageId: string; onReadAloudFailure(label: string | undefined): void; onRetry?: () => void; readAloud: boolean; retryDisabled: boolean; roomId: string; spoken: string
}) {
  const reading = useMatrixReadAloud({ fail, messageId, roomId, text: spoken })
  const canRead = readAloud && reading.available
  const failure = canRead && reading.failed ? reading.failedLabel : undefined
  useEffect(() => { onReadAloudFailure(failure);

 return () => onReadAloudFailure(undefined) }, [failure, onReadAloudFailure])

  return (
    <MatrixMessageMenu
      kind="answer" label={label} link={link} onForward={onForward} onPin={onPin} onReply={onReply} onRetry={onRetry} onThread={onThread}
      pinned={pinned} pinning={pinning} react={react}
      readAloud={canRead ? { Icon: reading.Icon, busy: reading.busy, label: reading.label, onSelect: reading.read, preparing: reading.preparing } : undefined}
      retryDisabled={retryDisabled} saved={saved} text={text}
    />
  )
}

function MatrixReplyQuote({ label, reply, silentWhenRedacted = false, thread }: { label?: string; reply?: MatrixMessage; silentWhenRedacted?: boolean; thread: boolean }) {
  const chat = useChatCopy()

  const body = (
    <>
      <span className="flex min-w-0 items-center gap-1.5 font-medium">
        {thread && <span className="shrink-0 text-(--atum-ink-muted)" data-matrix-thread>{chat.inThread} ·</span>}
        <span className="truncate">{label}</span>
      </span>
      {reply && (
        <span className="line-clamp-3 whitespace-pre-wrap wrap-break-word">
          {reply.redacted ? (silentWhenRedacted ? '' : chat.messageDeleted) : reply.decryptionFailed ? chat.undecryptable : reply.body}
        </span>
      )}
    </>
  )

  const className = 'mb-2 block max-w-full border-l-2 border-(--atum-line) px-3 py-1 text-left text-sm text-(--atum-ink-soft)'

  return reply ? (
    <button aria-label={`${chat.quoteJump}: ${label ?? ''}`} className={`${className} rounded-e-(--atum-r-control) hover:bg-(--atum-hover)`} data-matrix-reply-quote onClick={() => jumpToMessage(reply.id, window.document, true)} type="button">{body}</button>
  ) : (
    <blockquote className={className} data-matrix-reply-quote>{body}</blockquote>
  )
}

function GuardedFailedSend({ failed, offline, onRetry, roomId }: { failed: boolean; offline?: boolean; onRetry(): Promise<void>; roomId: string }) {
  const guard = useChatMemorySendGuard(roomId)

  const retry = async (intent?: ChatMemorySendIntent) => {
    if (failed && ((!intent && !guard.requiresCheck()) || await guard.check(intent) === 'release')) {
      await onRetry()
    }
  }

  return (
    <>
      <MatrixFailedSend failed={failed} offline={offline} onRetry={retry} />
      {failed && guard.held && (
        <Suspense fallback={null}>
          <LazyChatMemorySendGuardBanner guard={guard} inComposer={false} onResubmit={intent => void retry(intent).catch(() => {})} />
        </Suspense>
      )}
    </>
  )
}

function MatrixStoreDraftSeedHost({ roomId }: { roomId: string }) {
  const draft = useStore($matrixStoreDraft)

  return draft ? (
    <Suspense fallback={null}>
      <LazyMatrixStoreDraftSeed roomId={roomId} />
    </Suspense>
  ) : null
}

function MatrixComposerRuntimeRef({ target }: { target: MutableRefObject<ComposerRuntime | null> }) {
  const runtime = useAssistantRuntime()
  useLayoutEffect(() => {
    target.current = runtime.thread.composer

    return () => { target.current = null }
  }, [runtime, target])

  return null
}

interface MatrixComposerActions {
  ready: boolean
  replies: boolean
  resend(body: string, botApiReply?: { appId: string; sourceEventId: string }): void
  edit(body: string): void
  reply(message: MatrixMessage): void
  editMessage(message: MatrixMessage): void
  draft(): string
  canAttach: boolean
  attachDropped(files: readonly File[], directories: number): void
}

interface AppBotMessageOutcome { appId: string; outcome: AppBotOutcome }
type MatrixComposerMode = { kind: 'reply'; message: MatrixMessage } | { kind: 'edit'; message: MatrixMessage; reask: boolean }

const MATRIX_TYPING_RENEW_MS = 20_000
const MATRIX_TYPING_PAUSE_MS = 6_000

function MatrixTypingSignal({ enabled, roomId }: { enabled: boolean; roomId: string }) {
  const text = useAuiState(state => state.composer.text)
  const typing = useRef<number | null>(null)
  const signal = useCallback((value: boolean) => void window.atumMatrix.typing?.(roomId, value)?.catch(() => {}), [roomId])
  useEffect(() => {
    const stop = () => { if (typing.current !== null) { typing.current = null; signal(false) } }

    if (!enabled || !text.trim()) { stop();

 return }

    if (typing.current === null || Date.now() - typing.current > MATRIX_TYPING_RENEW_MS) {
      typing.current = Date.now()
      signal(true)
    }

    const pause = setTimeout(stop, MATRIX_TYPING_PAUSE_MS)

    return () => clearTimeout(pause)
  }, [enabled, signal, text])
  useEffect(() => () => { if (typing.current !== null) { signal(false) } }, [signal])

  return null
}

function MatrixComposerContext({ assistantChat, assistantName, mode, name, onCancel }: {
  assistantChat: boolean; assistantName: string; mode: MatrixComposerMode; name: string; onCancel(): void
}) {
  const chat = useChatCopy()
  const replying = mode.kind === 'reply'
  const title = replying ? chat.replyingTo(name) : mode.reask ? chat.editingReask(assistantName) : assistantChat ? chat.editingDisplayOnly : chat.editing

  return (
    <div className="flex items-center gap-2 px-1 pt-1" data-matrix-composer-context={mode.kind}>
      <span aria-hidden className="grid size-7 shrink-0 place-items-center text-(--atum-ink-muted)">
        {replying ? <ArrowBackUp className="size-4" /> : <Pencil className="size-4" />}
      </span>
      <div className="min-w-0 flex-1 border-s-2 border-(--atum-line) ps-2">
        <p className="truncate text-(length:--atum-t-control) font-medium text-(--atum-ink)">{title}</p>
        {replying && <p className="truncate text-(length:--atum-t-caption) text-(--atum-ink-muted)">{mode.message.body}</p>}
      </div>
      <Tip label={replying ? chat.cancelReply : chat.cancelEdit}>
        <Button aria-label={replying ? chat.cancelReply : chat.cancelEdit} onClick={onCancel} size="icon-sm" type="button" variant="ghost"><X aria-hidden /></Button>
      </Tip>
    </div>
  )
}

function MatrixSendButton({ disabled, editing = false, file, label, onSendFile }: {
  disabled: boolean; editing?: boolean; file: boolean; label: string; onSendFile(): void
}) {
  const hasText = useAuiState(state => state.composer.text.trim().length > 0)
  const Icon = editing ? Check : ArrowUp

  return !hasText && file ? (
    <button aria-label={label} className="atum-composer-send" disabled={disabled} onClick={onSendFile} type="button"><Icon aria-hidden className="size-4" /></button>
  ) : (
    <ComposerPrimitive.Send asChild>
      <button aria-label={label} className="atum-composer-send" disabled={disabled || !hasText} type="submit"><Icon aria-hidden className="size-4" /></button>
    </ComposerPrimitive.Send>
  )
}

const NO_STAGED: readonly StagedAttachment[] = []
interface StagedAttachment { id: string; file: File; transactionId: string; media?: 'image' | 'video'; prepared?: PreparedMediaAttachment; controller?: AbortController }
interface AttachNotice { tooLarge?: boolean; overflow?: boolean; folders?: boolean; photoLimit?: boolean; photoType?: boolean }

const MatrixComposer = memo(function MatrixComposer({
  assistantName, bind, blocked, cloudOnly, contextMessages, draftTarget, fail, onBotOutcome, onAppAction,
  onModelSettings, onSent, onStopDismissed, onSubscriptions, notice, room, snapshot, threadRootId
}: {
  notice?: ReactNode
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
  onSubscriptions?: () => void
  onSent?: () => void
  onStopDismissed?: (eventIds: readonly string[]) => void
  room: MatrixRoom
  snapshot: MatrixSnapshot
  threadRootId?: string
}) {
  const snapshotStore = useMatrixSnapshotStore()
  const copy = useMatrixCopy()
  const chat = useChatCopy()
  const { locale, t } = useI18n()
  const deviceHealth = matrixDeviceHealthCopy(locale)
  const people = useMatrixPeople(snapshot.members, snapshot.identity?.userId)
  const chatPeople = useMatrixChatPeople(snapshot.members, snapshot.identity?.userId)
  const accountKey = teamSpaceAccountKey(snapshot.identity)
  const companyChannel = room.roomType === MATRIX_COMPANY_CHANNEL_TYPE
  const notesSelfRoom = matrixNotesSelfRoom(snapshot.notesSelf, room.id)
  const notesCopy = teamSpacePersonalChatCopy(locale)
  const { reload: reloadCompanyAI, view: companyAI } = useCompanyAIStatus(accountKey, room.companyChannel?.companyId)
  const companyAIReady = companyAI ? companyAIAvailability(companyAI) === 'ready' : false
  const companyConversation = isCompanyConversationRoom(room)
  const teamSpaceBox = companyChannel || companyConversation
  const scheduledPosts = useScheduledPostsBridge(window.atumMatrix?.companies, Boolean(teamSpaceBox), accountKey)
  const scheduleAttemptsRef = useRef<ReturnType<typeof scheduleAttempts> | undefined>(undefined)
  const scheduleAttemptsFor = useRef<unknown>(undefined)

  if (scheduledPosts && scheduleAttemptsFor.current !== scheduledPosts.schedule) {
    scheduleAttemptsFor.current = scheduledPosts.schedule
    scheduleAttemptsRef.current = scheduleAttempts(scheduledPosts.schedule, undefined, accountKey)
  }

  const scheduleCompanyId = room.companyChannel?.companyId ?? room.companyConversation?.companyId
  const privateCos = isCompanyPrivateCosClaim(room)
  const companyFiles = teamSpaceBox && snapshot.companyDriveFilesEnabled === true
  const channelTitle = useChannelTitle(accountKey, room, (room.name ?? '').trim().replace(/^#/, ''))
  const conversationTitle = useConversationTitle(accountKey, room, room.name?.trim() || copy.placeholder)
  const privateCosBotName = useCompanyBotName(accountKey, room.companyPrivateCos?.companyId)
  const composerTarget = notesSelfRoom ? notesCopy.you : privateCos ? privateCosBotName : room.assistant ? assistantName : companyChannel ? `#${channelTitle.replace(/^#/, '')}` : companyConversation ? conversationTitle : room.name?.trim()
  const composerPrompt = threadRootId ? matrixThreadCopy(locale).reply : privateCos ? notesCopy.composerPlaceholder(privateCosBotName) : composerTarget ? copy.messageTo(composerTarget) : copy.placeholder
  const composerChannel = useCompanyChannelFacts(accountKey, room)
  const attachClosed = privateCos || (teamSpaceBox && (!companyFiles || !composerChannel.attachments))
  const channelArchived = composerChannel.archived
  const channelUnknown = teamSpaceBox && composerChannel.state === 'unknown'
  const cloudAssistant = Boolean(cloudRoomAgent(snapshot, room))
  const roomAgent = snapshot.agents?.find(agent => agent.principal === room.agentPrincipal)
  const cloudAnswering = roomAgent?.answering === 'cloud'
  const pickerAgent = roomAgent && !roomAgent.isDefault ? roomAgent : undefined
  const pickerAtumModel = pickerAgent ? pickerAgent.atumModel : Boolean(snapshot.atumModel)
  const pickerConnectedModel = pickerAgent ? (pickerAgent.connectedModel ?? pickerAgent.localModel) : (snapshot.connectedModel ?? snapshot.localModel)
  const pickerLocal = roomAgent ? matrixAgentNeedsLocalSetup(roomAgent, cloudOnly) : true
  const pickerHere = pickerLocal ? 'this_mac' : 'cloud'
  const pickerManaged = pickerAtumModel || cloudAnswering
  const pickerHasModel = pickerManaged || Boolean(pickerConnectedModel)
  const pickerConnectionsOnly = Boolean(roomAgent?.isDefault && onModelSettings)
  const roomAgentIsDefault = !snapshot.agents?.some(agent => agent.principal === room.agentPrincipal && !agent.isDefault)
  const switchToAtum = window.atumMatrix.useAtumModel

  const backToAtum = !snapshot.atumModel && snapshot.ownModel && roomAgentIsDefault && switchToAtum
    ? () => void switchToAtum().then(res => { if (res.state !== 'ready') { fail() } }).catch(fail)
    : undefined

  const [sending, setSending] = useState(false)
  const [acceptedTurn, setAcceptedTurn] = useState<MatrixComposerSend | null>(null)
  const [staged, setStagedState] = useState<readonly StagedAttachment[]>([])
  const stagedRef = useRef(staged)
  const stagedIds = useRef(0)

  const updateStaged = useCallback((next: (current: readonly StagedAttachment[]) => readonly StagedAttachment[]) => {
    stagedRef.current = next(stagedRef.current)
    setStagedState(stagedRef.current)
  }, [])

  const [attachNotice, setAttachNotice] = useState<AttachNotice | null>(null)
  const fileTooLarge = Boolean(attachNotice?.tooLarge)
  const [mediaUnreadable, setMediaUnreadable] = useState(false)
  const preparingId = useRef<string | null>(null)
  const preparingMedia = staged.some(item => item.media && !item.prepared)
  const hasStaged = staged.length > 0
  const driveInputs = useRef(0)
  const [mode, setMode] = useState<MatrixComposerMode | null>(null)

  const localTarget = useMemo<MatrixDraftTarget>(() => draftTarget ?? { roomId: room.id, ...(threadRootId ? { threadRootId } : {}) }, [draftTarget, room.id, threadRootId])
  const initialDraft = useRef(localMatrixDraft(snapshot.identity, localTarget) ?? (draftTarget ? matrixDraftText(snapshot.drafts, draftTarget) : '')).current
  const [draftText, setDraftText] = useState(initialDraft)
  const draftWriter = useMatrixDraftWriter(snapshot.identity, draftTarget, initialDraft)
  const syncedDraft = draftTarget ? matrixDraftText(snapshot.drafts, draftTarget) : ''
  const [mentionCursor, setMentionCursor] = useState(initialDraft.length)
  const [slashNotice, setSlashNotice] = useState<string | null>(null)
  const messageInFlight = useRef(false)
  const [mentionIndex, setMentionIndex] = useState(0)
  const [selectedHumanMentions, setSelectedHumanMentions] = useState<ReadonlySet<string>>(() => new Set())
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
    body: string; broadcast: 'channel' | 'here'; audience: number; attachments: readonly StagedAttachment[]; reply?: MatrixMessage; resolve(sent: boolean): void; task: boolean
  } | null>(null)

  const [roomMentionConfirmation, setRoomMentionConfirmation] = useState(roomMentionConfirmationRef.current)

  useEffect(() => {
    reconcileLocalMatrixDraft(snapshot.identity, draftTarget, syncedDraft)
    draftWriter?.reconcile(syncedDraft)
  }, [draftTarget, draftWriter, snapshot.identity, syncedDraft])

  const botApiRoom = useMemo(
    () => isBotApiRoom(snapshot.messages, snapshot.apps?.apps, room.encrypted, { room, ownUserId: snapshot.identity?.userId }),
    [room, snapshot.apps?.apps, snapshot.identity?.userId, snapshot.messages]
  )

  const { app: composerApp, actions: appActions, starterChips } = useAppBotComposerActions(snapshot, room, botApiRoom)
  const chipsEligible = chatChipsRoomEligible({ app: composerApp, room, thread: Boolean(threadRootId), accountReady: snapshot.state === 'ready' })
  const chipsBotUserId = composerApp?.bot?.user_id
  const latestBotMessageId = chipsEligible && chipsBotUserId ? snapshot.messages.findLast(m => !m.own && !m.redacted && m.sender === chipsBotUserId)?.id : undefined

  const appChips = useAppBotChatChips({
    bridge: window.atumMatrix.apps,
    accountKey: snapshot.identity ? `${snapshot.identity.userId}\u0000${snapshot.identity.deviceId}` : '',
    app: composerApp, roomId: room.id, eligible: chipsEligible, latestBotMessageId,
    signalRevision: chipsEligible && room.appBot?.botUserId === chipsBotUserId ? room.chatChipsRevision : undefined
  })

  const driveSelection = useStore($matrixDriveTaskSelection)
  const driveCopy = matrixDriveComposerCopy[locale]
  const composerAgentPrincipal = room.agentPrincipal ?? (room.assistant ? primaryAgent(snapshot)?.principal : undefined)
  const [richDialog, setRichDialog] = useState<'poll' | 'location'>()
  const richAvailable = !attachClosed && !teamSpaceBox && !recipient && !botApiRoom && !threadRootId && !privateCos && !room.appBot && !room.assistant && !notesSelfRoom

  const photoBotApiChat = useMemo(() => {
    const app = recipient ? snapshot.apps?.apps.find(e => e.app_id === recipient) : undefined

    return app?.bot?.transport_mode === 'bot_api' && isDirectAppBotRoom(app, { room, ownUserId: snapshot.identity?.userId })
  }, [recipient, room, snapshot.apps?.apps, snapshot.identity?.userId])

  const attachOpen = !attachClosed && !(threadRootId && !companyFiles)
  const filesEligible = attachOpen && !recipient
  const photosOnly = attachOpen && photoBotApiChat
  const attachEligible = filesEligible || photosOnly
  const editingMessage = mode?.kind === 'edit'
  const modeRef = useRef(mode)
  modeRef.current = mode

  const plusAvailability: ComposerPlusAvailability = {
    poll: richAvailable, location: richAvailable, photos: attachEligible && !editingMessage,
    files: filesEligible && !editingMessage, routines: Boolean(composerAgentPrincipal && window.atumMatrix.routines),
    skills: Boolean(composerAgentPrincipal && snapshot.apps)
  }

  const runComposerPlus = (kind: ComposerPlusKind) => {
    if (kind === 'photos') { photoInput.current?.click() }
    else if (kind === 'files') { fileInput.current?.click() }
    else if (kind === 'poll' || kind === 'location') { setRichDialog(kind) }
    else if (kind === 'routines') { if (composerAgentPrincipal) { openAssistantCard({ kind: 'agent', principal: composerAgentPrincipal, focus: 'routines' }) } }
    else { $matrixStoreShelfRequest.set('skills'); void runMatrixCommand({ kind: 'discoverApps' }).catch(fail) }
  }

  const prepareNext = useRef(() => {})

  prepareNext.current = () => {
    if (preparingId.current) { return }
    const item = stagedRef.current.find(e => e.media && !e.prepared && e.controller && !e.controller.signal.aborted)

    if (!item?.controller || !item.media) { return }
    const { id, file } = item
    const { signal } = item.controller
    preparingId.current = id

    const settle = () => { if (preparingId.current === id) { preparingId.current = null; prepareNext.current() } }
    void import('./media-prepare')
      .then(media => {
        if (signal.aborted) { return Promise.reject(Object.assign(new Error('Aborted'), { name: 'AbortError' })) }

        return item.media === 'image' ? media.prepareImageAttachment(file, { signal }) : media.prepareVideoAttachment(file, { signal })
      })
      .then(
      prepared => {
        if (!signal.aborted) {
          updateStaged(cur => cur.map(e => e.id !== id ? e : prepared.fallbackFile || !prepared.media ? { id, file, transactionId: e.transactionId } : { id, file, transactionId: e.transactionId, media: e.media, prepared }))
        }

        settle()
      },
      (error: unknown) => {
        updateStaged(cur => cur.filter(e => e.id !== id))

        if (!signal.aborted && !(error instanceof Error && error.name === 'AbortError')) {
          if (error instanceof Error && error.message === 'matrix_file_invalid') { setAttachNotice(cur => ({ ...cur, tooLarge: true })) }
          else { setMediaUnreadable(true) }
        }

        settle()
      }
    )
  }

  const stageFiles = useCallback((files: readonly File[], { media, directories = 0, focus = true }: { media: boolean; directories?: number; focus?: boolean }) => {
    const photos = photosOnly ? files.filter(isBotApiPhotoFile) : files
    const unsupported = files.length - photos.length

    const plan = planStagedFiles(photos, {
      staged: photosOnly ? botApiSendablePhotos(stagedRef.current).length : stagedRef.current.length,
      driveInputs: driveInputs.current, ...(photosOnly ? { max: BOT_API_MAX_PHOTOS } : {})
    })

    setMediaUnreadable(false)
    setAttachNotice(plan.tooLarge.length || plan.overflow.length || directories || unsupported ? {
      ...(plan.tooLarge.length ? { tooLarge: true } : {}),
      ...(plan.overflow.length ? (photosOnly ? { photoLimit: true } : { overflow: true }) : {}),
      ...(directories ? { folders: true } : {}),
      ...(unsupported ? { photoType: true } : {})
    } : null)

    if (plan.accepted.length === 0) { return }

    const added = plan.accepted.map((file): StagedAttachment => {
      const kind = (media || photosOnly) && !teamSpaceBox ? stagedMediaKind(file) : undefined
      stagedIds.current += 1

      return { id: `staged-${stagedIds.current}`, file, transactionId: stagedTransactionId(), ...(kind ? { media: kind, controller: new AbortController() } : {}) }
    })

    updateStaged(cur => [...cur, ...added])

    if (focus) { input.current?.focus({ preventScroll: true }) }
    prepareNext.current()
  }, [photosOnly, teamSpaceBox, updateStaged])

  const unstage = useCallback((id: string) => {
    stagedRef.current.find(e => e.id === id)?.controller?.abort()
    updateStaged(cur => cur.filter(e => e.id !== id))

    if (preparingId.current === id) { preparingId.current = null; prepareNext.current() }
  }, [updateStaged])

  const stageFromInput = useCallback((media: boolean) => (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? [])
    event.target.value = ''

    if (modeRef.current?.kind === 'edit' || (media && photosOnly && !canAttachRef.current)) { return }
    stageFiles(files, { media })
  }, [photosOnly, stageFiles])

  const stageAttachment = useMemo(() => stageFromInput(false), [stageFromInput])
  const stagePhotoOrVideo = useMemo(() => stageFromInput(true), [stageFromInput])

  useEffect(() => {
    if (!photosOnly || sending) { return }
    const keep = botApiSendablePhotos(stagedRef.current)
    const rest = stagedRef.current.filter(e => !keep.includes(e))

    if (rest.length === 0) { return }
    rest.forEach(e => unstage(e.id))
    stageFiles(rest.map(e => e.file), { media: true, focus: false })
  }, [photosOnly, sending, stageFiles, unstage])

  useEffect(() => () => {
    stagedRef.current.forEach(e => e.controller?.abort())
    preparingId.current = null
    updateStaged(() => [])
  }, [room.id, updateStaged])

  const updateDraftText = useCallback((text: string, persist = true, sync = persist) => {
    setDraftText(text)

    if (persist) { setLocalMatrixDraft(snapshot.identity, localTarget, text) }

    if (sync) { draftWriter?.schedule(text) }
  }, [draftWriter, localTarget, snapshot.identity])

  const clearDraftText = useCallback(() => {
    setDraftText('')
    setLocalMatrixDraft(snapshot.identity, localTarget, '')
    void draftWriter?.clear().catch(() => {})
  }, [draftWriter, localTarget, snapshot.identity])

  const clearScheduledDraftText = useCallback((scheduled: string) => {
    const identity = snapshot.identity
    setDraftText('')
    setLocalMatrixDraft(identity, localTarget, '')
    const settled = () => reconcileLocalMatrixDraft(identity, localTarget, '')
    void (draftWriter ? draftWriter.clearIf(scheduled) : Promise.resolve()).then(settled, settled)
  }, [draftWriter, localTarget, snapshot.identity])

  const mentionMatch = teamSpaceBox ? matrixMentionMatch(draftText, mentionCursor) : null

  const excludedMentionUsers = useMemo(() => new Set([
    snapshot.assistant?.userId, ...(snapshot.agents ?? []).map(a => a.userId),
    ...(snapshot.appParticipants ?? []).map(a => a.userId), ...(snapshot.apps?.apps ?? []).flatMap(a => (a.bot ? [a.bot.user_id] : [])),
    companyAI?.agent.userId, room.companyChannel?.managerUserId, room.companyConversation?.managerUserId
  ].filter((id): id is string => Boolean(id))), [companyAI?.agent.userId, room.companyChannel?.managerUserId, room.companyConversation?.managerUserId, snapshot.agents, snapshot.appParticipants, snapshot.apps?.apps, snapshot.assistant?.userId])

  const humanMentionCandidates = useMemo(
    () => (teamSpaceBox ? matrixHumanMentions({ excluded: excludedMentionUsers, locale, members: snapshot.members, people }) : []),
    [excludedMentionUsers, locale, people, snapshot.members, teamSpaceBox]
  )

  useMatrixHandleContacts(snapshot.identity?.userId, mentionMatch ? humanMentionCandidates.map(c => c.userId) : [], Boolean(snapshot.domainEnabled))

  const companyAIMentionAligned = useMemo(() => {
    const companyMatch = mentionMatch && companyAI ? companyAIMentionMatch(draftText, mentionCursor) : null

    return Boolean(companyMatch && mentionMatch && companyMatch.start === mentionMatch.start && companyMatch.end === mentionMatch.end)
  }, [companyAI, draftText, mentionCursor, mentionMatch])

  const mentionOptions = useMemo<TeamSpaceMentionOption[]>(() => {
    if (!mentionMatch) { return [] }
    const options: TeamSpaceMentionOption[] = filterMatrixHumanMentions(humanMentionCandidates, mentionMatch.query).map(mention => ({ kind: 'person', mention }))

    if (companyChannel && composerChannel.mentionRoom) {
      for (const token of ['@all', '@channel', '@here'] as const) {
        if (token.slice(1).startsWith(mentionMatch.query)) { options.push({ kind: 'channel', token }) }
      }
    }

    if (companyAIReady && companyAIMentionAligned && companyAI) { options.push({ kind: 'company_ai', view: companyAI }) }

    return options
  }, [companyAI, companyAIMentionAligned, companyAIReady, companyChannel, composerChannel.mentionRoom, humanMentionCandidates, mentionMatch])

  const companyAINotice = companyAI && companyAIMentionAligned && !companyAIReady
    ? { view: companyAI }
    : undefined

  useCompanyAIRecheck(Boolean(companyAINotice), reloadCompanyAI)
  useEffect(() => setMentionIndex(0), [mentionMatch?.query, mentionMatch?.start])

  const chooseMention = (option: TeamSpaceMentionOption) => {
    if (!mentionMatch) { return }
    const token = option.kind === 'person' ? option.mention.token : option.kind === 'channel' ? option.token ?? '@channel' : '@Chief of Staff'
    const next = option.kind === 'company_ai' ? insertCompanyAIMention(draftText, mentionMatch) : insertMatrixMention(draftText, mentionMatch, token)

    if (option.kind === 'person') { setSelectedHumanMentions(cur => new Set([...cur, option.mention.userId])) }
    const caret = mentionMatch.start + token.length + 1
    composer.current?.setText(next)
    updateDraftText(next, mode?.kind !== 'edit')
    setMentionCursor(caret)
    requestAnimationFrame(() => { input.current?.focus({ preventScroll: true }); input.current?.setSelectionRange(caret, caret) })
  }

  const [formattingOpen, setFormattingOpen] = useState(false)

  const formatText = (next: FormattedText) => {
    composer.current?.setText(next.text)
    updateDraftText(next.text, mode?.kind !== 'edit')
    setMentionCursor(next.selectionEnd)
    requestAnimationFrame(() => { input.current?.focus({ preventScroll: true }); input.current?.setSelectionRange(next.selectionStart, next.selectionEnd) })
  }

  const taskScope: MatrixDriveTaskScope | null = snapshot.identity && room.assistant && isAssistantRoom(room, snapshot.identity.userId, snapshot.assistant?.userId)
    ? { userId: snapshot.identity.userId, deviceId: snapshot.identity.deviceId, roomId: room.id }
    : null

  const taskSelections = taskScope && driveSelection.scope && driveSelection.revision !== null &&
    driveSelection.scope.userId === taskScope.userId && driveSelection.scope.deviceId === taskScope.deviceId && driveSelection.scope.roomId === taskScope.roomId
    ? driveSelection.selections
    : []

  const hasTaskFiles = taskSelections.length > 0
  driveInputs.current = taskSelections.filter(s => s.mode === 'read').length
  const taskSelectionKey = taskSelections.map(v => `${v.id}:${v.mode}:${v.name}`).join('|')

  const [appResult, setAppResult] = useState<{ roomId: string; eventId: string; appId: string; result: MatrixInvocationResult } | null>(null)
  const [botOutcome, setBotOutcome] = useState<AppBotOutcome | null>(null)
  const [includeBotQuote, setIncludeBotQuote] = useState(false)
  const appCopy = appChatCopy(locale)

  const legacyAppRecipients = (snapshot.appParticipants ?? []).filter(app =>
    !room.assistant && room.encrypted && room.membership === 'join' &&
    ((!room.roomType && room.participants?.length === 2) || (room.appGroup?.owner === snapshot.identity?.userId && room.appGroup?.app === app.userId)) &&
    room.participants?.some(m => m.userId === app.userId && m.membership === 'join')
  )

  const botRecipients = (snapshot.apps?.apps ?? []).flatMap(app => {
    const membership = app.bot && room.participants?.find(m => m.userId === app.bot!.user_id)?.membership

    return app.bot && room.membership === 'join' && (membership === 'join' || membership === 'invite') ? [{
      appId: app.app_id, userId: app.bot.user_id, displayName: app.bot.display_name, handle: app.bot.handle,
      joined: membership === 'join',
      ready: membership === 'join' && (Boolean(room.direct) || app.bot.groups) && app.bot.state === 'active' &&
        (botApiRoom || (app.bot.consent === 'accepted' && app.link.state === 'linked'))
    }] : []
  })

  const appRecipients = [...legacyAppRecipients, ...botRecipients]
  const directBotId = room.direct ? (botRecipients[0]?.appId ?? null) : null
  const catalogBotRecipientKey = (snapshot.apps?.apps ?? []).flatMap(a => (a.bot ? [a.app_id] : [])).join('\u0000')
  const catalogBotRecipientIds = useMemo(() => (catalogBotRecipientKey ? catalogBotRecipientKey.split('\u0000') : []), [catalogBotRecipientKey])
  const selectableAppRecipients = legacyAppRecipients
  const recipientApp = snapshot.apps?.apps.find(a => a.app_id === recipient)
  const recipientBot = recipientApp?.bot ?? null
  const directIntakeApp = !threadRootId && room.direct ? snapshot.apps?.apps.find(a => a.app_id === directBotId && a.intake_profile !== undefined) : undefined
  const setupScope = JSON.stringify([snapshot.identity?.userId, snapshot.identity?.deviceId, room.id, recipientApp?.app_version_id, recipientApp?.intake_profile])
  const setupReady = botSetupReady?.appId === recipient && botSetupReady.scope === setupScope && botSetupReady.ready
  const recipientBotParticipant = botRecipients.find(a => a.appId === recipient)

  const appReady = snapshot.apps?.state === 'ready' && (recipientBot
    ? Boolean(recipientBotParticipant?.joined && (botApiRoom ? !directIntakeApp || setupReady : room.direct ? setupReady : recipientBotParticipant.ready))
    : appRecipients.some(a => a.appId === recipient && a.ready))

  const onBotSetupReady = useCallback((ready: boolean) => setBotSetupReady({ appId: recipient, scope: setupScope, ready }), [recipient, setupScope])

  const recipientRoom = useRef('')
  const recipientViewer = snapshot.identity?.userId ?? ''
  const recipientRoomId = room.id
  const recipientMeeting = groupAssistantMode(room, snapshot) === 'meeting'
  const recipientScope = JSON.stringify([recipientViewer, recipientRoomId])

  const chooseRecipient = (value: string) => { setRecipient(value);

 if (recipientViewer && recipientMeeting) { groupRecipientChoice(recipientViewer, recipientRoomId).write(value) } }

  useEffect(() => {
    const changedRoom = recipientRoom.current !== recipientScope
    recipientRoom.current = recipientScope
    setRecipient(current => {
      if (directBotId) { return directBotId }
      const next = changedRoom ? (recipientViewer && recipientMeeting ? groupRecipientChoice(recipientViewer, recipientRoomId).read() : '') : current

      return next.startsWith('agent:') ? '' : clearStoredAppBotRecipient(next, catalogBotRecipientIds)
    })
  }, [catalogBotRecipientIds, directBotId, recipientRoomId, recipientViewer, recipientScope, recipientMeeting])

  useEffect(() => {
    const currentResult = appResult
    const app = currentResult && snapshot.apps?.apps.find(v => v.app_id === currentResult.appId)
    const bridge = window.atumMatrix.apps

    if (!currentResult || !app?.bot || !bridge || botApiRoom || currentResult.result.state !== 'published') { return }
    let live = true
    setBotOutcome(null)
    const wait = (ms: number) => new Promise<void>(resolve => window.setTimeout(resolve, ms))
    void pollAppBotOutcome(
      async () => parseAppBotOutcome(await bridge.botOutcome(app.app_id, currentResult.roomId, currentResult.eventId), { app: app.app, guest: app.bot?.guest_enabled === true }),
      wait,
      outcome => { if (live) { if (!room.direct) { onBotOutcome?.(currentResult.eventId, currentResult.appId, outcome) } else { setBotOutcome(outcome) } } },
      undefined,
      error => { if (live) { console.warn(appBotOutcomeUnreadableLine(error)) } }
    ).catch(() => {})

    return () => { live = false }
  }, [appResult, botApiRoom, onBotOutcome, room.direct, snapshot.apps?.apps])

  const agentRecipients = groupAssistantRecipients(room, snapshot)
  const groupPolicy = useGroupRoomPolicy(room, snapshot)
  const roomGroupCopy = groupRoomCopy(locale)

  const everyone = groupAssistantMode(room, snapshot) === 'meeting' && Boolean(groupPolicy.value) &&
    agentRecipients.some(agent => effectiveMode({ roomMode: 'meeting', stored: groupPolicy.value!.policy.agents[agent.userId]?.mode }) === 'joins')

  const groupBudget = groupPolicy.value && roomBudget({ now: Date.now(), dailyTurns: groupPolicy.value.policy.dailyTurns ?? DAILY_TURNS_DEFAULT, usage: groupPolicy.value.usage })
  const agentName = (agent: (typeof agentRecipients)[number]) => matrixRosterAgentName(agent, t.matrixShell.assistantName)

  const groupMentionRecipients = [
    ...(snapshot.members ?? []).filter(m => ['join', 'invite'].includes(m.membership)).map(m => ({ userId: m.userId, name: m.rawName ?? m.name })),
    ...agentRecipients.map(a => ({ userId: a.userId, name: agentName(a) }))
  ]

  const composerReply = mode?.kind === 'reply' ? mode.message : undefined
  const composerBotTargets = room.direct || recipient ? [] : addressedAppBotRecipients(draftText, composerReply?.sender, botRecipients, groupMentionRecipients)

  const composerBotTarget = composerBotTargets.length === 1 && composerBotTargets[0]!.ready && Boolean(window.atumMatrix.apps) && !hasStaged &&
    !appBotGroupMessageError({ body: draftText, attachment: false, edited: false, decryptable: true }) ? composerBotTargets[0]! : null

  const replyComesFromComposerBot = Boolean(composerReply && composerBotTarget && composerReply.sender === composerBotTarget.userId)
  useEffect(() => { setIncludeBotQuote(false) }, [composerBotTarget?.appId, composerReply?.id])

  const listening = room.assistant && snapshot.hermesListening?.state === 'listening' && snapshot.hermesListening.roomId === room.id

  const paused = Boolean(cloudRoomAgent(snapshot, room) && snapshot.linkedDocument) ||
    Boolean(room.assistant && !cloudAssistant && !hasTaskFiles && snapshot.readiness && snapshot.readiness.phase !== 'ready')

  const attentionWords = useAttentionCopy()
  const pausedHint = paused ? matrixComposerHint(snapshot, assistantName, attentionWords) : undefined
  const replies = (!recipient || Boolean(recipientBot)) && !hasTaskFiles && (!room.assistant || !snapshot.linkedDocument)

  useEffect(() => {
    if (!hasTaskFiles) { setTaskStatus('idle');

 return }

    let live = true
    setTaskStatus('checking')
    void window.atumMatrix.drive?.taskStatus(room.id).then(v => live && setTaskStatus(v.state), () => live && setTaskStatus('unavailable'))

    return () => { live = false }
  }, [hasTaskFiles, room.id, taskSelectionKey])

  const taskBlocked = hasTaskFiles && taskStatus !== 'ready'

  const closedForRoomWhen = (inFlight: boolean) => {
    const base = blocked || inFlight || snapshot.state !== 'ready' || room.membership !== 'join' || snapshot.canSend === false || taskBlocked || Boolean(snapshot.appTurn)

    if (hasTaskFiles) { return base || !isAssistantRoom(room, snapshot.identity?.userId, snapshot.assistant?.userId) }

    return base || (Boolean(recipient || directBotId) && !appReady) ||
      Boolean(room.assistant && (!isAssistantRoom(room, snapshot.identity?.userId, snapshot.assistant?.userId) || (!cloudAssistant && !listening && snapshot.hermes !== 'ready' && snapshot.readiness?.phase !== 'ready')))
  }

  const chatMemory = useChatMemorySendGuard(room.id)
  const heldDraft = useRef<{ body: string; mode: MatrixComposerMode | null; staged: readonly StagedAttachment[]; source: 'box' | 'retry' | 'voice'; drive: typeof driveSelection } | null>(null)
  const checkingDraft = useRef(false)

  const chatMemoryRelease = async (body: string, intent?: ChatMemorySendIntent, source: 'box' | 'retry' | 'voice' = 'box'): Promise<boolean> => {
    if (!chatMemory.isCurrent()) { return false }

    if (!intent && !chatMemory.requiresCheck()) { return true }
    const startMode = modeRef.current

    const restoreHeld = () => { if (body.trim() && !composer.current?.getState().text.trim() && modeRef.current === startMode) { composer.current?.setText(body) } }

    if (checkingDraft.current || chatMemory.heldNow() || (chatMemory.held && !intent)) { restoreHeld();

 return false }

    checkingDraft.current = true
    const files = stagedRef.current

    try {
      const outcome = await chatMemory.check(intent)

      if (outcome === 'stale' || !chatMemory.isCurrent()) { return false }

      if (modeRef.current !== startMode || files !== stagedRef.current || (hasTaskFiles && driveSelection !== $matrixDriveTaskSelection.get())) {
        restoreHeld(); chatMemory.dismiss();

 return false
      }

      if (outcome === 'hold') {
        restoreHeld()
        heldDraft.current = { body, mode: startMode, staged: files, source, drive: driveSelection }

        return false
      }

      return true
    } finally {
      checkingDraft.current = false
    }
  }

  const acceptTurn = (eventId: unknown) => {
    if (cloudAssistant && roomAgent && !threadRootId && typeof eventId === 'string' && chatMemory.isCurrent()) {
      setAcceptedTurn({ eventId, agent: roomAgent.userId, at: Date.now() })
    }
  }

  const voiceNote = useMatrixVoiceNote(room.id, eventId => { acceptTurn(eventId); onSent?.() }, () => chatMemoryRelease('', undefined, 'voice'))
  const { dismiss: dismissHeld } = chatMemory
  useLayoutEffect(() => {
    const draft = heldDraft.current

    if (draft && (draft.mode !== mode || draft.staged !== staged || draft.drive !== driveSelection || (draft.source === 'voice') !== (voiceNote.state.kind === 'review'))) {
      heldDraft.current = null
      dismissHeld()
    }
  }, [dismissHeld, chatMemory.held, driveSelection, mode, staged, voiceNote.state.kind])

  const humanVoiceRoom = matrixHumanVoiceRoom(room, [snapshot.assistant?.userId, ...(snapshot.agents ?? []).map(a => a.userId)])
  const voiceRoom = humanVoiceRoom || cloudAssistant
  const disabledWhen = (inFlight: boolean) => channelArchived || channelUnknown || closedForRoomWhen(inFlight) || (room.roomType === MATRIX_NOTES_SELF_ROOM_TYPE && !notesSelfRoom)
  const disabled = disabledWhen(sending)
  const recipientName = recipientBot?.display_name || appLocalizedCopy(recipientApp?.name ?? null, locale, '')

  const attachUnavailableReason = filesEligible ? undefined
    : photosOnly ? (recipientName ? copy.attachPhotosOnly(recipientName) : copy.attachPhotosOnlyApps)
    : attachClosed ? (companyConversation || privateCos ? notesCopy.conversationAttachments : composerChannel.channel?.visibility === 'private' ? notesCopy.privateAttachments : notesCopy.channelAttachments)
    : recipient ? (recipientName ? copy.attachTextOnly(recipientName) : copy.attachTextOnlyApps)
    : copy.attachThreadClosed

  const plusAppActions: ComposerPlusAppAction[] = composerApp && !cloudAssistant
    ? appActions.map(route => ({
        id: route.id,
        label: appLocalizedCopy(route.label, locale, route.id),
        icon: <LazyAppSurfaceIcon icon={route.icon} />,
        disabled: !onAppAction,
        onSelect: () => onAppAction?.(composerApp.app_id, route.id)
      }))
    : []

  const sendableStaged = editingMessage ? NO_STAGED : filesEligible ? staged : photosOnly ? botApiSendablePhotos(staged) : NO_STAGED
  const hasSendableStaged = sendableStaged.length > 0
  const canAttach = !disabled && attachEligible && mode?.kind !== 'edit'
  const panelDraft = panelContextDraft(snapshot.identity?.userId, room.id)

  const panelPage = shownPanelContext({
    context: useStore($panelContext), dismissed: useStore($panelContextDismissed),
    draft: panelDraft, scope: matrixWorkbenchScope(snapshot), appId: composerApp?.app_id,
    ordinary: botApiRoom && Boolean(room.direct) && !threadRootId && !mode && !hasSendableStaged && !hasTaskFiles && !paused &&
      !isPanelContextStart(draftText) && !disabledWhen(false) && !(directIntakeApp && !appReady) && !chatMemory.composerHold && !chatMemory.held
  })

  const canAttachRef = useRef(canAttach)
  canAttachRef.current = canAttach
  const snapshotRef = useRef(snapshot)
  snapshotRef.current = snapshot
  const mountedRef = useRef(true)
  useEffect(() => {
    mountedRef.current = true

    return () => { mountedRef.current = false }
  }, [])
  const timedOutSendTxnRef = useRef<{ accountUserId: string; roomId: string; threadRootId?: string; body: string; replyTo?: string; transactionId: string } | null>(null)

  const snapshotHasOwnTransaction = (current: MatrixSnapshot, targetRoomId: string, targetThreadRootId: string | undefined, txnId: string): boolean => {
    if (current.roomId !== targetRoomId) { return false }

    if (targetThreadRootId && current.threads?.find(e => e.root.id === targetThreadRootId)?.replies.some(m => m.own && m.transactionId === txnId)) { return true }

    return current.messages.some(m => m.own && m.transactionId === txnId)
  }

  const failSend = (error: unknown) => {
    const failure = matrixSendFailure(error, {
      online: snapshot.state !== 'offline',
      assistant: room.assistant ? { readiness: snapshot.readiness, cloud: cloudAssistant || cloudAnswering } : undefined
    })

    const subject = matrixFailureSubject(error) ?? (room.assistant ? assistantName : undefined)
    fail(new MatrixSendFailure(error, failure, subject, matrixSendFailureRetryable(failure) ? () => retryBoxRef.current() : matrixFailureRetry(error)), 'chat.send')
  }

  // Unified send pipeline covering attachments, Drive tasks, legacy app-bot routes, assistant turns, and standard Matrix sends.
  const sendMatrixMessage = async (
    body: string,
    staging: readonly StagedAttachment[],
    { task = true, reply, botApiReply, intent, page }: {
      task?: boolean; reply?: MatrixMessage; botApiReply?: { appId: string; sourceEventId: string }; intent?: ChatMemorySendIntent; page?: MatrixPanelContext
    } = {}
  ): Promise<boolean> => {
    const attachments = filesEligible ? staging : photosOnly ? botApiSendablePhotos(staging) : NO_STAGED

    const rejectSend = (err?: unknown, asSendFailure = false) => {
      if (body.trim() && !composer.current?.getState().text.trim()) { composer.current?.setText(body) }

      if (err !== undefined) { if (asSendFailure) { failSend(err) } else { fail(err) } }

      return false
    }

    if ((!body.trim() && attachments.length === 0) || (directIntakeApp && !appReady)) { return false }

    if (attachments.some(a => a.media && !a.prepared) || channelUnknown) { return rejectSend() }

    if (channelArchived) { return rejectSend(new Error(MATRIX_CHANNEL_ARCHIVED)) }
    const turnInputs = attachments.length + (task && hasTaskFiles ? taskSelections.filter(s => s.mode === 'read').length : 0)

    if (turnInputs > MATRIX_MAX_TURN_INPUTS) { return rejectSend(new Error('matrix_attachment_limit')) }

    if (paused) { return rejectSend(new Error(MATRIX_ASSISTANT_NOT_READY), true) }

    if (body.trim() && matrixMessageTooLong(body)) { return rejectSend(new Error('matrix_message_too_long')) }

    const broadcastAllowed = companyChannel && composerChannel.mentionRoom
    const broadcast = matrixBroadcastMentions(body, broadcastAllowed)
    const roomMention = broadcast.channel || broadcast.all
    const broadcastAudience = teamSpaceBox ? matrixBroadcastAudience(snapshot.members, snapshot.identity?.userId, excludedMentionUsers) : []

    const humanMentionIds = teamSpaceBox
      ? [...new Set([
          ...matrixHumanMentionUserIds(body, humanMentionCandidates, selectedHumanMentions),
          ...matrixHereMentionUserIds(body, broadcastAllowed, broadcastAudience.map(userId => ({ userId })), userId => matrixPresenceOnline(userId))
        ])]
      : []

    if (!matrixSendMentionsFit(humanMentionIds)) { return rejectSend(new Error(MATRIX_TOO_MANY_MENTIONS)) }

    if (matrixBroadcastNeedsConfirmation(broadcast, broadcastAudience.length) && !roomMentionConfirmed.current) {
      if (roomMentionConfirmationRef.current) { return false }

      return new Promise<boolean>(resolve => {
        const confirmation = { body, broadcast: matrixBroadcastConfirmationKind(broadcast), audience: broadcastAudience.length, attachments, reply, resolve, task }
        roomMentionConfirmationRef.current = confirmation
        setRoomMentionConfirmation(confirmation)
      })
    }

    const driveTask = task && hasTaskFiles && !botApiReply
    const deferredCheck = attachments.length > 0 || driveTask

    if (deferredCheck ? chatMemory.heldNow() || !chatMemory.isCurrent() || (chatMemory.held && !intent) : !(await chatMemoryRelease(body, intent, task ? 'box' : 'retry'))) {
      return deferredCheck ? rejectSend() : false
    }

    setSending(true); setResult(null); setAppResult(null); setTaskNotice(null)
    let taskSendStarted = false
    const appBridge = window.atumMatrix.apps
    const addressedBotTargets = room.direct || recipient ? [] : addressedAppBotRecipients(body, reply?.sender, botRecipients, groupMentionRecipients)
    const addressedBotTarget = addressedBotTargets.length === 1 ? addressedBotTargets[0] : undefined
    const addressedBotProblem = addressedBotTarget ? appBotGroupMessageError({ body, attachment: attachments.length > 0, edited: false, decryptable: true }) : null
    const routedBotTarget = !threadRootId && !botApiRoom && addressedBotTarget?.ready && appBridge && !addressedBotProblem ? addressedBotTarget : undefined

    const legacyBotRoute = routedBotTarget && appBridge
      ? { appId: routedBotTarget.appId, botUserId: routedBotTarget.userId, displayName: snapshot.apps?.apps.find(a => a.app_id === routedBotTarget.appId)?.bot?.display_name, allowQuote: true }
      : recipient && !botApiRoom
        ? { appId: recipient, botUserId: recipientBot?.user_id, displayName: recipientBot?.display_name, allowQuote: Boolean(recipientBot && !room.direct) }
        : undefined

    const matrixTxnSend = Boolean(botApiReply) || botApiRoom || (!legacyBotRoute && !(room.assistant && !listening && !cloudAssistant))
    const accountUserId = snapshot.identity?.userId ?? ''

    const isActiveComposer = () =>
      mountedRef.current && (snapshotRef.current.identity?.userId ?? '') === accountUserId

    const priorTimedOut = timedOutSendTxnRef.current

    const reuseTimedOutTxn = matrixTxnSend && priorTimedOut !== null && priorTimedOut.accountUserId === accountUserId &&
      priorTimedOut.roomId === room.id && priorTimedOut.threadRootId === threadRootId && priorTimedOut.body === body && priorTimedOut.replyTo === reply?.id

    const transactionId = reuseTimedOutTxn ? priorTimedOut.transactionId : `atum-m-${crypto.randomUUID()}`
    timedOutSendTxnRef.current = null

    const restore = () => {
      if (!isActiveComposer()) { return }
      const typed = composer.current?.getState().text ?? ''
      const words = [body, typed].filter(p => p.trim()).join('\n')
      composer.current?.setText(words)
      updateDraftText(words)
    }

    let wordsStarted = false

    try {
      for (const attachment of attachments) {
        const { file, prepared: readyMedia, transactionId: fileTxn } = stagedRef.current.find(e => e.id === attachment.id) ?? attachment
        const prepared = teamSpaceBox ? undefined : readyMedia

        try {
          const bytes = prepared?.bytes ?? new Uint8Array(await file.arrayBuffer())

          if (!isActiveComposer() || !stagedRef.current.some(e => e.id === attachment.id) || !(await chatMemoryRelease(body, intent))) { return false }

          const attached = await runMatrixCommand({
            kind: 'attach', roomId: room.id, name: prepared?.name ?? file.name,
            contentType: prepared?.contentType ?? (file.type || 'application/octet-stream'), bytes,
            ...(prepared?.media ? { media: prepared.media } : {}),
            matrixTransactionId: fileTxn,
            ...(companyFiles && threadRootId ? { threadRootId, replyTo: reply?.id ?? threadRootId } : {})
          })

          if (!isActiveComposer()) { return false }
          acceptTurn(attached)
        } catch (error) {
          if (isActiveComposer() && matrixSendHasPendingEvent(error)) { unstage(attachment.id) }
          throw error
        }

        unstage(attachment.id)

        if (intent?.kind === 'unprotected' && chatMemory.held?.intendedGeneration) {
          intent = { kind: 'protected', intendedGeneration: chatMemory.held.intendedGeneration }
        }
      }

      if (attachments.length > 0 && !body.trim()) { if (isActiveComposer()) { onSent?.() }

 return true }

      if (attachments.length > 0 && !driveTask && !(await chatMemoryRelease(body, intent))) { return false }

      if (!isActiveComposer()) { return false }

      wordsStarted = true

      if (driveTask) {
        const bridge = window.atumMatrix.drive

        if (!bridge || taskStatus !== 'ready' || driveSelection.revision === null || (await bridge.taskStatus(room.id)).state !== 'ready') {
          if (isActiveComposer()) { setTaskStatus('unavailable'); composer.current?.setText(body); fail() }

          return false
        }

        if (!isActiveComposer() || !(await chatMemoryRelease(body, intent))) { return false }
        taskSendStarted = true
        const sent = await bridge.sendTask({ roomId: room.id, body, revision: driveSelection.revision, selections: matrixDriveTaskInputSelections(driveSelection) })

        if (!isActiveComposer()) { return false }

        if (sent.state === 'not_sent') { setTaskStatus('unavailable'); composer.current?.setText(body); fail();

 return false }

        if (sent.state === 'sent') { acceptTurn(sent.eventId) }
        clearMatrixDriveTaskSelectionsIfCurrent(driveSelection)
        setTaskNotice(sent.state === 'grant_failed_after_ack' ? 'files_unavailable' : sent.state === 'send_unknown' ? 'delivery_unknown' : null)
      } else if (legacyBotRoute && !botApiReply) {
        if (!appBridge || (recipient && !routedBotTarget && !appReady)) { throw new Error('matrix_app_unavailable') }

        const quote = legacyBotRoute.allowQuote && reply && reply.sender !== legacyBotRoute.botUserId && includeBotQuote &&
          isEligibleAppBotQuote({ body: reply.body, attachment: reply.attachment, edited: Boolean(reply.edited), decryptable: !reply.decryptionFailed, redacted: Boolean(reply.redacted) })
          ? reply.id : undefined

        const sent = await (legacyBotRoute.allowQuote && (reply?.id || quote)
          ? appBridge.send(legacyBotRoute.appId, room.id, body, locale, reply?.id, quote)
          : appBridge.send(legacyBotRoute.appId, room.id, body, locale)
        ).catch((error: unknown) => { throw legacyBotRoute.displayName ? aboutAppBot(error, legacyBotRoute.displayName) : error })

        if (!isActiveComposer()) { return false }
        setAppResult({ ...sent, roomId: room.id, appId: legacyBotRoute.appId })
      } else if (!botApiReply && room.assistant && !listening) {
        const sent = reply
          ? await window.atumMatrix.sendAssistant(room.id, body, locale, transactionId, reply.id)
          : matrixTxnSend
            ? await window.atumMatrix.sendAssistant(room.id, body, locale, transactionId)
            : await window.atumMatrix.sendAssistant(room.id, body, locale)

        if (!isActiveComposer()) { return false }

        if (sent.result.state === 'published') { acceptTurn(sent.eventId) }
        setResult(sent.result)
      } else {
        const mentions = botApiReply ? [] : [...new Set([
          ...(groupReplyMentions(reply, agentRecipients) ?? []),
          ...groupTypedMentions(body, agentRecipients.map(a => ({ userId: a.userId, name: agentName(a) }))),
          ...companyAIMentionUserIds(body, companyAI), ...humanMentionIds, ...addressedBotTargets.map(t => t.userId)
        ])]

        if (!matrixSendMentionsFit(mentions)) { throw new Error(MATRIX_TOO_MANY_MENTIONS) }

        const sent = await runMatrixCommand({
          kind: 'send', roomId: room.id, body, transactionId,
          ...(botApiReply ? { botApiReply } : {
            ...(reply ? { replyTo: reply.id } : {}),
            ...(threadRootId ? { threadRootId } : {}),
            ...(mentions.length ? { mentions } : {}),
            ...(roomMention ? { roomMention: true } : {}),
            ...(page && !reply && !threadRootId && !roomMention && !driveTask && !reuseTimedOutTxn && attachments.length === 0 ? { panelContext: panelContextIntent(page) } : {})
          })
        })

        if (!isActiveComposer()) { return false }

        if (!botApiReply) { acceptTurn(sent) }
      }

      if (!isActiveComposer()) { return false }
      timedOutSendTxnRef.current = null
      onSent?.()

      return true
    } catch (error) {
      if (!isActiveComposer()) { return false }

      const sdkOwnsSend = matrixSendHasPendingEvent(error) ||
        (matrixTxnSend && wordsStarted && matrixSendTimedOut(error) && snapshotHasOwnTransaction(snapshotStore.$snapshot.get(), room.id, threadRootId, transactionId))

      if (sdkOwnsSend) {
        if (!wordsStarted && body.trim() && !composer.current?.getState().text.trim()) { restore() }
        reportMatrixWindowFailure('chat.send', error, snapshot.state !== 'offline', true)

        return false
      }

      if (!botApiReply && matrixTxnSend && wordsStarted && matrixSendTimedOut(error)) {
        timedOutSendTxnRef.current = { accountUserId, roomId: room.id, threadRootId, body, replyTo: reply?.id, transactionId }
      }

      if (task && hasTaskFiles) {
        if (taskSendStarted) { clearMatrixDriveTaskSelectionsIfCurrent(driveSelection); setTaskNotice('delivery_unknown') }
        else { setTaskStatus('unavailable'); restore(); fail() }

        return false
      }

      if (!botApiReply && (task || !composer.current?.getState().text.trim())) { restore() }

      if (isMatrixFounderRefusal(matrixChatFailure(error)) || (snapshot.deviceIsolation?.value === 'signed' && !taskSendStarted)) {
        fail(error, 'chat.send')

        return false
      }

      failSend(error)

      return false
    } finally {
      if (isActiveComposer()) { setSending(false) }
    }
  }

  const focusInput = useCallback(() => {
    requestAnimationFrame(() => {
      const length = input.current?.value.length ?? 0
      input.current?.focus({ preventScroll: true })
      input.current?.setSelectionRange(length, length)
    })
  }, [])

  const leaveEdit = useCallback(() => {
    modeRef.current = null
    setMode(cur => (cur?.kind === 'edit' ? null : cur))
    composer.current?.setText(draftBeforeEdit.current)
    draftBeforeEdit.current = ''
  }, [])

  const cancelMode = useCallback(() => {
    if (mode?.kind === 'edit') { leaveEdit() } else { setMode(null) }
    focusInput()
  }, [focusInput, leaveEdit, mode?.kind])

  const availableMessages = contextMessages ?? snapshotStore.$snapshot.get().messages
  const ownMessages = availableMessages.filter(v => v.own && v.id.startsWith('$') && !v.redacted)
  const newestOwn = ownMessages.at(-1)
  const lastEditable = ownMessages.findLast(v => !v.attachment && !v.pending && !v.failed && !v.decryptionFailed && v.body.trim())
  const assistantChat = Boolean(room.assistant && isAssistantRoom(room, snapshot.identity?.userId, snapshot.assistant?.userId))

  const beginEdit = (message: MatrixMessage) => {
    if (mode?.kind !== 'edit') { draftBeforeEdit.current = composer.current?.getState().text ?? '' }
    const edit = { kind: 'edit' as const, message, reask: assistantChat && message.id === newestOwn?.id }
    modeRef.current = edit; canAttachRef.current = false
    setMode(edit)
    composer.current?.setText(message.body)
    focusInput()
  }

  const saveEdit = async (body: string, editing: Extract<MatrixComposerMode, { kind: 'edit' }>, intent?: ChatMemorySendIntent) => {
    if (body.trim() === editing.message.body.trim()) { leaveEdit();

 return }

    if (channelUnknown) { composer.current?.setText(body);

 return }

    if (channelArchived) { composer.current?.setText(body); fail(new Error(MATRIX_CHANNEL_ARCHIVED));

 return }

    if (editing.reask && paused) { composer.current?.setText(body); fail(new Error(MATRIX_ASSISTANT_NOT_READY));

 return }

    if (!(await chatMemoryRelease(body, intent)) || modeRef.current !== editing) { return }
    setSending(true)

    try {
      await runMatrixCommand({ kind: 'edit', roomId: room.id, eventId: editing.message.id, body })

      if (modeRef.current !== editing || !chatMemory.isCurrent()) { return }
      leaveEdit(); onSent?.()

      if (editing.reask) {
        const originalRoom = chatMemory.view.room
        const generation = chatMemory.held?.intendedGeneration ?? (originalRoom?.state === 'excluded' ? originalRoom.generation : null)
        await sendRef.current(body, [], { task: false, intent: generation ? { kind: 'protected', intendedGeneration: generation } : undefined }).catch(() => false)
      }
    } catch (error) {
      if (modeRef.current === editing) { composer.current?.setText(body) }
      fail(error)
    } finally {
      setSending(false)
    }
  }

  const runtime = useExternalStoreRuntime({
    messages: EMPTY_COMPOSER_MESSAGES, isDisabled: disabled, isRunning: sending,
    onNew: async message => {
      const body = message.content.filter(p => p.type === 'text').map(p => p.text).join('\n')

      if (mode?.kind === 'edit') { return saveEdit(body, mode) }
      await submitBox(body)
    }
  })

  // The draft is in the box from its first render. Set in an effect, a chat with a draft shows an empty box first.
  useState(() => { if (initialDraft) { runtime.thread.composer.setText(initialDraft) } })

  const submitBox = async (typed: string, intent?: ChatMemorySendIntent, retry = false) => {
    const replying = mode?.kind === 'reply' ? mode.message : undefined
    const trimmedTyped = typed.trim()
    const maybeSlash = teamSpaceBox && mode?.kind !== 'edit' && !hasSendableStaged && trimmedTyped.startsWith('/')
    setSlashNotice(null)

    let body = typed

    if (maybeSlash) {
      const [{ parseTeamSpaceSlash, runTeamSpaceSlash, teamSpaceSlashActions }, { slashCommandsCopy }] = await Promise.all([
        import('./team-space/slash-commands'),
        import('./team-space/slash-commands-copy')
      ])
      const slash = parseTeamSpaceSlash(trimmedTyped)

      if (slash?.kind === 'unknown') {
        composer.current?.setText(typed); updateDraftText(typed); setSlashNotice(slashCommandsCopy(locale).unknown(slash.name));

        return
      }

      if (slash?.kind === 'command') {
        composer.current?.setText(typed); updateDraftText(typed)
        const isMsg = slash.name === 'msg'
        const lines = slashCommandsCopy(locale)

        if (isMsg && messageInFlight.current) { setSlashNotice(lines.busy);

          return }

        if (isMsg) { messageInFlight.current = true }

        const outcome = await runTeamSpaceSlash(slash, {
          roomId: room.id, muted: Boolean(room.muted),
          ...(room.companyChannel ? { channelId: room.companyChannel.channelId } : {}),
          ...(room.companyConversation ? { conversationId: room.companyConversation.conversationId } : {})
        }, teamSpaceSlashActions(snapshot, runMatrixCommand, requestTeamSpaceIntent)).finally(() => { if (isMsg) { messageInFlight.current = false } })

        if (outcome === 'done') {
          if (composer.current?.getState().text === typed) { composer.current.setText(''); clearDraftText() }
        } else {
          setSlashNotice({ automatic: lines.automatic, not_taken: lines.notTaken, busy: lines.busy, not_here: lines.notHere(slash.name) }[outcome])
        }

        return
      }

      if (slash?.kind === 'text') {
        body = slash.body
      }
    }

    const page = retry || intent || replying ? undefined : (panelPage ?? undefined)

    if (await sendMatrixMessage(body, staged, { reply: replying, intent, page })) {
      forgetPanelContextDismissal(panelDraft)
      clearDraftText(); setMentionCursor(0); setSelectedHumanMentions(new Set())
      setMode(cur => (cur?.kind === 'reply' && cur.message.id === replying?.id ? null : cur))
    }
  }

  const retryBoxRef = useRef(() => {})
  const retryingRef = useRef(false)

  retryBoxRef.current = () => {
    const text = composer.current?.getState().text ?? ''

    if (retryingRef.current || mode?.kind === 'edit' || sending || (!text.trim() && !hasSendableStaged)) { return }
    retryingRef.current = true
    composer.current?.setText('')
    void submitBox(text, undefined, true).catch(() => {}).finally(() => { retryingRef.current = false })
  }

  const resubmitHeld = (intent: ChatMemorySendIntent) => {
    const draft = heldDraft.current
    heldDraft.current = null

    if (!draft || disabled || paused || sending || draft.mode !== modeRef.current || draft.staged !== stagedRef.current) { return }

    if (draft.source === 'voice') {
      if (voiceNote.state.kind === 'review' && voiceRoom) { void voiceNote.send(voiceNote.state.provider, () => chatMemoryRelease('', intent, 'voice')) }

      return
    }

    const text = composer.current?.getState().text ?? ''

    if (draft.source === 'retry') {
      if (text === draft.body && !mode) { composer.current?.setText('') }
      void sendMatrixMessage(draft.body, [], { task: false, intent }).catch(() => {})

      return
    }

    if (text !== draft.body || (!text.trim() && !hasSendableStaged)) { return }
    composer.current?.setText('')
    void (mode?.kind === 'edit' ? saveEdit(text, mode, intent) : submitBox(text, intent)).catch(() => {})
  }

  const sendRef = useRef(sendMatrixMessage)
  sendRef.current = sendMatrixMessage

  const closeRoomMentionConfirmation = () => {
    const pending = roomMentionConfirmationRef.current

    if (!pending) { return }

    if (pending.body.trim() && !composer.current?.getState().text.trim()) { composer.current?.setText(pending.body); updateDraftText(pending.body) }
    roomMentionConfirmationRef.current = null; setRoomMentionConfirmation(null); pending.resolve(false)
  }

  const confirmRoomMention = async () => {
    const pending = roomMentionConfirmationRef.current

    if (!pending) { return }
    roomMentionConfirmed.current = true

    try { pending.resolve(await sendRef.current(pending.body, pending.attachments, { task: pending.task, reply: pending.reply })) }
    finally { roomMentionConfirmed.current = false; roomMentionConfirmationRef.current = null; setRoomMentionConfirmation(null) }
  }

  const beginEditRef = useRef(beginEdit)
  beginEditRef.current = beginEdit
  const ready = !disabled && !paused && !sending

  const chipsIdle = chipsEligible && chatChipsComposerIdle({
    composerReady: !disabledWhen(false) && !paused && room.membership === 'join',
    mode: Boolean(mode), voice: voiceNote.state.kind !== 'idle', draft: draftText, staged: hasStaged
  })

  const chipsStarters = appChips.chips.length === 0 &&
    starterChipsShown(appChips.state, starterChips, Boolean(snapshot.confirmedZeroOwnMessages && !snapshot.historyFocused && !snapshot.messages.some(m => m.own)))
    ? starterChips : null

  const tapChatChip = (tap: ChatChipTap) => {
    if (!composerApp || sending) { return }

    if (tap.kind === 'reply') { composer.current?.setText(tap.text); updateDraftText(tap.text); focusInput();

 return }

    if (tap.kind === 'url') { const safe = safeBotApiButtonUrl(tap.url);

 if (safe) { openBotApiButtonLink(safe) }

 return }

    void import('./app-bots/chat-chips-strip').then(module =>
      module.launchChatChipRoute(tap, { app: composerApp, menu: appId => window.atumMatrix.apps?.menu(appId) ?? Promise.reject(new Error('matrix_app_unavailable')), openAppRoute: onAppAction, openUrl: openBotApiButtonLink })
    )
  }

  useEffect(() => {
    bind?.({
      ready, replies,
      resend: (body, botApiReply) => void sendRef.current(body, [], { task: false, botApiReply }).catch(() => {}),
      edit: body => { composer.current?.setText(body); focusInput() },
      reply: message => {
        if (modeRef.current?.kind === 'edit') { composer.current?.setText(draftBeforeEdit.current); draftBeforeEdit.current = '' }
        const reply = { kind: 'reply' as const, message }
        modeRef.current = reply; setMode(reply); focusInput()
      },
      editMessage: message => beginEditRef.current(message),
      draft: () => (modeRef.current?.kind === 'edit' ? draftBeforeEdit.current : composer.current?.getState().text) ?? '',
      canAttach,
      attachDropped: (files, directories) => { if (canAttachRef.current) { stageFiles(files, { media: true, directories }) } }
    })
  }, [bind, canAttach, focusInput, ready, replies, stageFiles])
  useEffect(() => () => bind?.(null), [bind])
  useEffect(() => () => { roomMentionConfirmationRef.current?.resolve(false); roomMentionConfirmationRef.current = null }, [])

  const modeMessage = mode ? availableMessages.find(v => v.id === mode.message.id) : undefined
  useEffect(() => {
    const check = (list: readonly MatrixMessage[]) => {
      if (!mode) { return }
      const target = list.find(v => v.id === mode.message.id)

      if (!target || target.redacted || (mode.kind === 'reply' && !replies)) {
        if (mode.kind === 'edit') { leaveEdit() } else { setMode(null) }
      }
    }

    check(contextMessages ?? snapshotStore.$snapshot.get().messages)

    if (!mode || contextMessages) { return }

    return snapshotStore.$openRoom.listen(openSnap => check(openSnap.messages))
  }, [contextMessages, leaveEdit, mode, modeMessage, replies, snapshotStore])
  useEffect(() => { if (threadRootId) { focusInput() } else { focusMatrixComposer({ ifIdle: true }) } }, [focusInput, threadRootId])

  const running = (snapshot.hermesActivity?.roomId === room.id && snapshot.hermesActivity.state === 'running') || (room.assistant && snapshot.hermes === 'running')
  const agentTyping = isAssistantRunningOrTyping(room, snapshot, snapshot.hermesActivity, snapshot.typing)
  const cloudStop = useMatrixCloudStop({ messages: contextMessages ?? snapshot.messages, room, snapshot, working: agentTyping })
  useEffect(() => { onStopDismissed?.(cloudStop.dismissedEvents) }, [cloudStop.dismissedEvents, onStopDismissed])

  const turnHeld = useMatrixComposerTurnHold({
    agent: cloudAssistant && !threadRootId ? roomAgent?.userId : undefined,
    sent: acceptedTurn, messages: snapshot.messages, dismissedEvents: cloudStop.dismissedEvents,
    live: cloudStop.shown || Boolean(running), awaiting: cloudStop.awaiting
  })

  if (channelArchived && composerChannel.channel) { return <ArchivedChannelBanner abilities={composerChannel.abilities} channel={composerChannel.channel} /> }

  if (channelArchived && composerChannel.conversation) { return <ReadOnlyConversationBanner /> }

  if (channelUnknown) {
    return <NoticeBand data-matrix-channel-loading role="status" tone="notice">{companyConversation ? notesCopy.conversationsLoading : notesCopy.loadingChannels}</NoticeBand>
  }

  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <MatrixComposerRuntimeRef target={composer} />
      <MatrixStoreDraftSeedHost roomId={threadRootId ? `${room.id}#${threadRootId}` : room.id} />
      {recipientApp?.bot && appBotSetupMounted({ hasBot: true, botApiRoom, directIntake: directIntakeApp?.app_id === recipient }) && (
        <Suspense fallback={null}>
          <LazyAppBotSetupCard app={recipientApp} onReadyChange={onBotSetupReady} snapshot={snapshot} />
        </Suspense>
      )}
      {!botApiRoom && botOutcome?.state === 'notice' && (
        <NoticeBand className="mx-auto mb-3 w-[min(42rem,calc(100%-2rem))]" data-app-bot-outcome={botOutcome.code ?? 'notice'} role="status" tone="notice">
          <span>{appBotOutcomeText(locale, botOutcome.code, botOutcome.action && 'app' in botOutcome.action ? botOutcome.action.app : undefined, snapshot.apps?.apps.find(a => a.app_id === appResult?.appId))}</span>
          {appResult && (
            <AppBotOutcomeAction
              action={botOutcome.action} appId={appResult.appId} fail={fail} fallbackAppName={recipientBot?.display_name} locale={locale}
              onOpenBot={id => void openAppBotChat(snapshot, id, locale, fail)}
              onSelectApp={id => void runMatrixCommand({ kind: 'selectApp', appId: id }).catch(fail)}
            />
          )}
        </NoticeBand>
      )}
      {composerReply && composerBotTarget && !room.direct && (
        <div className="mx-auto mb-2 flex w-[min(42rem,calc(100%-2rem))] items-center gap-2 rounded-(--atum-r-control) border border-(--atum-line) px-3 py-2 text-sm" data-app-bot-quote-preview>
          {replyComesFromComposerBot || includeBotQuote ? (
            <>
              <span className="min-w-0 flex-1 truncate">{appCopy.quotePreview(composerBotTarget.displayName)} {composerReply.body}</span>
              {!replyComesFromComposerBot && <Button aria-label={appCopy.removeQuote} onClick={() => setIncludeBotQuote(false)} size="sm" type="button" variant="text">{appCopy.removeQuote}</Button>}
            </>
          ) : (
            <>
              <span className="min-w-0 flex-1 truncate">{appCopy.plainReplyHint(composerBotTarget.displayName)}</span>
              {isEligibleAppBotQuote({ body: composerReply.body, attachment: composerReply.attachment, edited: Boolean(composerReply.edited), decryptable: !composerReply.decryptionFailed, redacted: Boolean(composerReply.redacted) }) && (
                <Button onClick={() => setIncludeBotQuote(true)} size="sm" type="button" variant="text">{appCopy.askAbout(composerBotTarget.displayName)}</Button>
              )}
            </>
          )}
        </div>
      )}
      <MatrixTypingSignal enabled={!room.assistant && room.membership === 'join' && snapshot.state === 'ready'} roomId={room.id} />
      {!threadRootId && <ContactInviteAcceptedNotice onOpenRoom={roomId => void runMatrixCommand({ kind: 'select', roomId }).catch(() => {})} room={room} snapshot={snapshot} />}
      {(cloudStop.refused || cloudStop.stopped) && (
        <NoticeBand className="mx-auto mb-2 w-[min(42rem,calc(100%-2rem))]" data-matrix-cloud-stop-refused={cloudStop.refused || undefined} role="status" tone="notice">
          {cloudStop.stopped ? matrixAgentStatusText('stopped', locale) : t.cloud.stopRefused}
        </NoticeBand>
      )}
      {richDialog && richAvailable && !disabled && (
        <Suspense fallback={null}>
          <LazyMatrixRichContentDialog close={() => setRichDialog(undefined)} kind={richDialog} roomId={room.id} sent={onSent} />
        </Suspense>
      )}
      <ComposerPrimitive.Root className="group/composer relative z-30 mx-auto w-[min(var(--composer-width),calc(100%-2rem))] max-w-full shrink-0 rounded-[1rem] pt-2 pb-[var(--composer-shell-pad-block-end)]" data-composer-recipe="t3" data-matrix-kit-composer data-slot="composer-root">
        {threadRootId && chatMemoryBridgeAvailable() && (
          <Suspense fallback={null}>
            <LazyChatMemoryThreadStatus roomId={room.id} />
          </Suspense>
        )}
        {chatMemory.composerHold && (
          <Suspense fallback={null}>
            <LazyChatMemoryComposerHoldNotice hold={chatMemory.composerHold} />
          </Suspense>
        )}
        {chatMemory.held && (
          <Suspense fallback={null}>
            <LazyChatMemorySendGuardBanner guard={chatMemory} onResubmit={resubmitHeld} />
          </Suspense>
        )}
        {snapshot.error === 'matrix_disk_full' && !threadRootId && (
          <div className="ak-notice ak-notice--warn mb-(--ak-s2) rounded-(--ak-r-xl)" data-matrix-composer-notice="disk-full" role="status">
            <AlertTriangle aria-hidden className="ak-icon" />
            <span className="ak-notice-main">
              <span className="flex items-center gap-(--ak-s2)">
                <span className="ak-notice-title min-w-0 flex-1">{deviceHealth.diskFullTitle}</span>
                {window.atumMatrix.openStorageSettings && (
                  <span className="ak-notice-actions">
                    <button className="ak-btn ak-btn--sm" onClick={() => void window.atumMatrix.openStorageSettings?.().catch(() => {})} type="button">{deviceHealth.openStorage}</button>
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
                ...selectableAppRecipients.map(a => ({ id: a.appId, label: appLocalizedCopy(snapshot.apps?.apps.find(v => v.app_id === a.appId)?.name ?? null, locale, a.userId) }))
              ]}
              value={recipient}
            />
            {!recipient && everyone && <p className="mt-1 text-xs text-(--atum-ink-muted)" data-matrix-everyone-note>{roomGroupCopy.everyoneNote}</p>}
            {groupBudget && (
              <p className="mt-1 text-xs text-(--atum-ink-muted)" data-matrix-group-usage role="status">
                {roomGroupCopy.today(groupBudget.turns, groupBudget.cap)}{!groupBudget.allowed ? ` · ${roomGroupCopy.paused}` : ` · ${everyone ? roomGroupCopy.following : roomGroupCopy.called}`}
              </p>
            )}
            {recipient && <p className="mt-1 text-xs text-(--atum-ink-muted)" data-matrix-recipient-note role="status">{appReady ? appCopy.contextOff : appCopy.unavailable}</p>}
          </div>
        )}
        {chipsIdle && (appChips.chips.length > 0 || chipsStarters) && (
          <Suspense fallback={null}>
            <LazyMatrixAppBotChatChips chips={appChips.chips} locale={locale} onDismiss={appChips.dismiss} onTap={tapChatChip} starters={chipsStarters} />
          </Suspense>
        )}
        {panelPage && <MatrixPanelContextPill context={panelPage} locale={locale} onDismiss={() => { dismissPanelContext(panelDraft); focusInput() }} />}
        {voiceNote.state.kind !== 'idle' && (
          <ComposerSurface input={<MatrixVoiceLedge disabled={Boolean(disabled || paused || !voiceRoom || chatMemory.composerHold || chatMemory.held)} voice={voiceNote} />} recipe="t3" />
        )}
        <ComposerSurface
          actions={
            cloudStop.shown ? (
              <button
                aria-busy={cloudStop.stopping || undefined}
                aria-label={cloudStop.stopping ? t.cloud.stopping : matrixActionCopy[locale].cancelHermes}
                className={cloudStop.stopping ? 'ak-btn ak-btn--sm ak-btn--primary disabled:opacity-30' : 'atum-composer-send'}
                data-matrix-cloud-stopping={cloudStop.stopping || undefined}
                disabled={!cloudStop.ready}
                onClick={cloudStop.stop}
                title={cloudStop.stopping ? t.cloud.stopping : cloudStop.route.kind === 'unavailable' ? (locale === 'vi' ? 'Chưa xác định được lượt cần dừng' : 'Stop target unavailable') : undefined}
                type="button"
              >
                {cloudStop.stopping ? <span role="status">{t.cloud.stopping}</span> : <span aria-hidden className="block size-2.5 rounded-[0.1875rem] bg-current" />}
              </button>
            ) : running ? (
              <button aria-label={matrixActionCopy[locale].cancelHermes} className="atum-composer-send" onClick={() => void window.atumMatrix.cancelHermes(room.id).catch(fail)} type="button">
                <span aria-hidden className="block size-2.5 rounded-[0.1875rem] bg-current" />
              </button>
            ) : (
              <>
                {!disabled && !paused && !sending && !turnHeld && !attachClosed && !teamSpaceBox && !threadRootId && !recipient && !directBotId && !mode && !hasStaged && voiceRoom && window.atumMatrix.voice && (
                  <MatrixVoiceStart start={() => void voiceNote.start()} />
                )}
                <MatrixSendButton
                  disabled={disabled || paused || sending || chatMemory.composerHold !== null || chatMemory.held !== null || (preparingMedia && attachEligible && !editingMessage)}
                  editing={editingMessage} file={hasSendableStaged && !editingMessage}
                  label={editingMessage ? chat.saveEdit : copy.send}
                  onSendFile={() => void sendMatrixMessage('', staged).catch(() => {})}
                />
                {teamSpaceBox && scheduledPosts && scheduleCompanyId && !mode && !hasStaged && (
                  <Suspense fallback={null}>
                    <LazyScheduleSendMenu disabled={disabled || paused || sending || !draftText.trim()} onSchedule={async at => {
                      const body = draftText.trim()
                      const res = await scheduleAttemptsRef.current!.run({ companyId: scheduleCompanyId, roomId: room.id, ...(threadRootId ? { threadRootId } : {}), body, scheduledAt: at })

                      if (!res.ok) { throw new Error(res.error) }
                      const shown = composer.current?.getState().text ?? ''

                      if (shown.trim() === body) { composer.current?.setText(''); clearScheduledDraftText(shown) }
                    }} />
                  </Suspense>
                )}
              </>
            )
          }
          className={voiceNote.state.kind !== 'idle' ? 'hidden' : undefined}
          controls={room.assistant && (pickerHasModel || pickerConnectionsOnly) ? (
            <Suspense fallback={null}>
              <LazyMatrixModelPicker
                agentPrincipal={roomAgent?.principal} assistantName={assistantName} capability={pickerConnectedModel?.capability}
                cloud={cloudAnswering} cloudChoice={cloudAnswering ? roomAgent?.cloudModel : undefined}
                cloudChoiceFailed={cloudAnswering && !pickerLocal && roomAgent?.cloudModelPending !== true && !roomAgent?.cloudModel && roomAgent?.modelDestinations?.hereSaved !== true}
                cloudChoicePending={cloudAnswering && roomAgent?.cloudModelPending === true}
                cloudOnly={cloudOnly} connected={pickerConnectedModel}
                destinationDefault={roomAgent?.modelDestinations?.here} destinationDefaultConfirmed={roomAgent?.modelDestinations?.hereSaved === true}
                disabled={room.membership !== 'join' || snapshot.state !== 'ready'} fail={fail} here={pickerHere} home={roomAgent?.home}
                lastFallback={matrixLatestAnswerFallback(contextMessages ?? snapshot.messages, roomAgent?.userId ?? snapshot.assistant?.userId)}
                local={pickerLocal} managed={pickerManaged} onAdvanced={onModelSettings} onBackToAtum={backToAtum} onSubscriptions={onSubscriptions}
                preferenceScope={`account:${snapshot.identity?.userId ?? 'signed-out'}`} room={room}
              />
            </Suspense>
          ) : undefined}
          input={
            <ComposerPrimitive.Input
              addAttachmentOnPaste={false}
              aria-describedby={fileTooLarge ? `matrix-file-too-large-${room.id}` : undefined}
              aria-label={composerPrompt}
              className="min-h-[1.625rem] w-full resize-none bg-transparent px-1 py-1 text-(--atum-ink) outline-none"
              data-slot="composer-rich-input"
              id={threadRootId ? 'matrix-thread-composer' : 'matrix-composer'}
              onBlur={() => { if (!composing.current) { void draftWriter?.flush().catch(() => {}) } }}
              onChange={event => {
                if (chatMemory.held) { heldDraft.current = null; chatMemory.dismiss() }
                const normalDraft = mode?.kind !== 'edit'
                updateDraftText(event.currentTarget.value, normalDraft, normalDraft && !composing.current && !(event.nativeEvent as InputEvent).isComposing)
                setMentionCursor(event.currentTarget.selectionStart ?? event.currentTarget.value.length)
              }}
              onCompositionEnd={event => { composing.current = false; updateDraftText(event.currentTarget.value, mode?.kind !== 'edit') }}
              onCompositionStart={() => { composing.current = true }}
              onKeyDown={event => {
                if (mentionOptions.length > 0 && !event.nativeEvent.isComposing && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
                  event.preventDefault(); setMentionIndex(cur => (cur + (event.key === 'ArrowDown' ? 1 : -1) + mentionOptions.length) % mentionOptions.length);

 return
                }

                if (mentionOptions.length > 0 && (event.key === 'Enter' || event.key === 'Tab') && !event.shiftKey && !event.nativeEvent.isComposing) {
                  event.preventDefault(); chooseMention(mentionOptions[Math.min(mentionIndex, mentionOptions.length - 1)]!);

 return
                }

                if (event.key === 'Escape' && mode && !event.nativeEvent.isComposing) {
                  event.preventDefault(); event.stopPropagation(); cancelMode();

 return
                }

                if (event.key === 'ArrowUp' && !event.shiftKey && !event.altKey && !event.metaKey && !event.ctrlKey && !event.nativeEvent.isComposing && !event.currentTarget.value && mode?.kind !== 'edit' && lastEditable && ready) {
                  event.preventDefault(); beginEdit(lastEditable);

 return
                }

                if (mode?.kind !== 'edit' && event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing && hasSendableStaged && !event.currentTarget.value.trim() && !paused && !disabled && !sending && !preparingMedia) {
                  event.preventDefault(); void sendMatrixMessage('', staged).catch(() => {})
                }
              }}
              onPaste={event => {
                const files = pastedAttachments(event.clipboardData, canAttach)

                if (files.length === 0) { return }
                event.preventDefault(); stageFiles(files, { media: true })
              }}
              onSelect={event => setMentionCursor(event.currentTarget.selectionStart ?? event.currentTarget.value.length)}
              placeholder={pausedHint || ((running || (agentTyping && roomAgent?.runtime === 'hermes')) && room.assistant && !threadRootId && matrixAgentDeskSteers({ runtime: roomAgent?.runtime, running: Boolean(running) }) ? agentDeskComposerSteer(locale, assistantName) : composerPrompt)}
              readOnly={chatMemory.composerHold === 'checking'}
              ref={input}
              submitMode={paused || chatMemory.composerHold || chatMemory.held ? 'none' : 'enter'}
            />
          }
          leading={
            <>
              <ComposerPlusMenu appActions={plusAppActions} attachUnavailable={attachUnavailableReason} availability={plusAvailability} disabled={disabled} onAction={runComposerPlus} />
              <input accept={photosOnly ? BOT_API_PHOTO_MIME_TYPES.join(',') : 'image/*,video/*'} aria-label={copy.attachPhotos} className="sr-only" disabled={disabled || !attachEligible || editingMessage} multiple onChange={stagePhotoOrVideo} ref={photoInput} tabIndex={-1} type="file" />
              <input aria-label={copy.attach} className="sr-only" disabled={disabled || !filesEligible || editingMessage} multiple onChange={stageAttachment} ref={fileInput} tabIndex={-1} type="file" />
              {teamSpaceBox && (
                <Suspense fallback={null}>
                  <LazyTeamSpaceFormattingToggle disabled={disabled} onToggle={() => setFormattingOpen(open => !open)} open={formattingOpen} />
                </Suspense>
              )}
            </>
          }
          recipe="t3"
          stacked
          surfaceRef={node => void node?.setAttribute('data-pet-perch', 'composer')}
          top={notice || slashNotice || (teamSpaceBox && (formattingOpen || (!mode && draftText.startsWith('/')))) || mode || hasSendableStaged || mentionOptions.length > 0 || companyAINotice ? (
            <>
              {notice}
              {slashNotice && <p className="px-3 pt-2 text-xs text-(--atum-ink-muted)" data-team-space-slash-notice role="status">{slashNotice}</p>}
              {teamSpaceBox && !mode && draftText.startsWith('/') && (
                <Suspense fallback={null}>
                  <LazyTeamSpaceSlashMenu
                    draftText={draftText}
                    locale={locale}
                    onPick={next => {
                      composer.current?.setText(next)
                      updateDraftText(next)
                    }}
                  />
                </Suspense>
              )}
              {(mentionOptions.length > 0 || companyAINotice) && (
                <Suspense fallback={null}>
                  <LazyTeamSpaceMentionMenu companyAINotice={companyAINotice} onPick={chooseMention} options={mentionOptions} selected={Math.min(mentionIndex, mentionOptions.length - 1)} />
                </Suspense>
              )}
              {teamSpaceBox && formattingOpen && (
                <Suspense fallback={null}>
                  <LazyTeamSpaceFormattingBar disabled={disabled} input={input} onFormat={formatText} />
                </Suspense>
              )}
              {mode && (
                <MatrixComposerContext
                  assistantChat={assistantChat} assistantName={assistantName} mode={mode}
                  name={mode.message.own ? t.dm.you : mode.message.sender === snapshot.assistant?.userId ? assistantName : matrixPersonLine(mode.message.sender, chatPeople)}
                  onCancel={cancelMode}
                />
              )}
              {hasSendableStaged && (
                <div className="flex max-h-56 flex-wrap gap-2 overflow-y-auto px-1 pt-1" data-matrix-staged-files>
                  {sendableStaged.map(item => (
                    <div className="flex flex-col gap-1" data-matrix-staged-file key={item.id}>
                      <div className="flex items-center gap-2">
                        {item.media && (item.prepared?.previewUrl
                          ? <img alt="" className="size-12 shrink-0 rounded-(--ak-r-md) border border-(--atum-border) object-cover" data-matrix-staged-preview src={item.prepared.previewUrl} />
                          : item.prepared ? null : <span aria-hidden className="block size-12 shrink-0 animate-pulse rounded-(--ak-r-md) bg-(--atum-sunk)" data-matrix-staged-preview="preparing" />)}
                        <MatrixFileCard
                          action={<Tip label={chat.removeFile(item.file.name)}><Button aria-label={chat.removeFile(item.file.name)} disabled={sending} onClick={() => { unstage(item.id); input.current?.focus({ preventScroll: true }) }} size="icon-sm" type="button" variant="ghost"><X aria-hidden /></Button></Tip>}
                          name={item.file.name} size={item.prepared?.bytes.byteLength ?? item.file.size}
                        />
                      </div>
                      {item.media && !item.prepared && <span className="px-1 text-xs text-(--atum-ink-muted)" data-matrix-preparing-media role="status">{richContentCopy(locale).preparingMedia}</span>}
                    </div>
                  ))}
                </div>
              )}
            </>
          ) : undefined}
        />
      </ComposerPrimitive.Root>
      {draftWriter && draftWriter.status !== 'saved' && draftText.trim() && (
        <p className="mx-auto w-[min(var(--composer-width),calc(100%-2rem))] px-3 pb-2 text-xs text-(--atum-ink-faint)" data-matrix-draft-save-state={draftWriter.status} role="status">
          {draftWriter.status === 'pending' ? chat.draftPending : chat.draftSaveFailed}
        </p>
      )}
      {paused && draftText.trim() && pausedHint && <p className="mx-auto w-[min(var(--composer-width),calc(100%-2rem))] px-3 pb-2 text-xs text-(--atum-ink-faint)" data-matrix-paused-hint role="status">{pausedHint}</p>}
      {fileTooLarge && <p className="mx-auto w-[min(var(--composer-width),calc(100%-2rem))] px-3 pb-2 text-xs text-(--atum-danger)" id={`matrix-file-too-large-${room.id}`} role="alert">{copy.fileTooLarge}</p>}
      {(attachNotice?.overflow || attachNotice?.folders || attachNotice?.photoLimit || attachNotice?.photoType) && (
        <p className="mx-auto w-[min(var(--composer-width),calc(100%-2rem))] px-3 pb-2 text-xs text-(--atum-ink-muted)" data-matrix-attach-notice={attachNotice.overflow ? 'overflow' : attachNotice.photoLimit ? 'photo-limit' : attachNotice.photoType ? 'photo-type' : 'folders'} role="status">
          {[attachNotice.overflow ? copy.tooManyFiles(MAX_STAGED_FILES) : '', attachNotice.photoLimit ? copy.attachPhotoLimit(BOT_API_MAX_PHOTOS) : '', attachNotice.photoType ? copy.attachPhotoType : '', attachNotice.folders ? copy.folderNotSupported : ''].filter(Boolean).join(' ')}
        </p>
      )}
      {mediaUnreadable && <p className="mx-auto w-[min(var(--composer-width),calc(100%-2rem))] px-3 pb-2 text-xs text-(--atum-danger)" data-matrix-media-unreadable role="status">{richContentCopy(locale).mediaUnreadable}</p>}
      {result && <p className={invocationNoticeVisible(result.state) ? 'px-4 text-xs text-(--atum-ink-muted)' : 'sr-only'} data-matrix-invocation-notice={result.state} role="status">{invocationCopy(result, locale)}</p>}
      {hasTaskFiles && (
        <div aria-label={driveCopy.selectedFiles} className="flex flex-wrap items-center gap-2 px-4 text-xs" data-matrix-task-files role="group">
          {taskSelections.map(selection => (
            <span className="rounded-full bg-(--atum-hover) px-2 py-1" key={selection.id}>
              {selection.name} · {selection.mode === 'read' ? driveCopy.useRead : selection.mode === 'replace' ? driveCopy.replace : driveCopy.createOutput}
              <Button aria-label={`${driveCopy.removeSelection} ${selection.name}`} onClick={() => removeMatrixDriveTaskSelection(selection.id)} size="icon" type="button" variant="text">×</Button>
            </span>
          ))}
          <Button onClick={clearMatrixDriveTaskSelections} size="sm" variant="text">{driveCopy.clearSelection}</Button>
          {taskStatus !== 'ready' && <span role="status">{taskStatus === 'checking' ? '…' : driveCopy.taskUnavailable}</span>}
        </div>
      )}
      {taskNotice && <p className="px-4 text-xs text-(--atum-ink-muted)" role="status">{taskNotice === 'files_unavailable' ? driveCopy.filesUnavailable : driveCopy.deliveryUnknown}</p>}
      {appResult && (
        <div className={invocationNoticeVisible(appResult.result.state) ? 'px-4 text-xs text-(--atum-ink-muted)' : 'sr-only'} data-matrix-app-notice={appResult.result.state} role="status">
          {appResult.result.state === 'published' ? appCopy.published : appResult.result.state === 'publication_pending' ? appCopy.pending : appResult.result.state === 'unknown' ? appCopy.unknown : appCopy.declined}
          {appResult.result.state === 'publication_pending' && (
            <Button disabled={sending || Boolean(snapshot.appTurn)} onClick={() => { setSending(true); void window.atumMatrix.apps!.invoke(appResult.appId, appResult.roomId, appResult.eventId).then(res => setAppResult({ ...appResult, result: res })).catch(fail).finally(() => setSending(false)) }} size="sm" variant="text">{appCopy.retry}</Button>
          )}
        </div>
      )}
      <ConfirmDialog
        confirmLabel={notesCopy.mentionChannelConfirm}
        description={roomMentionConfirmation?.broadcast === 'here' ? notesCopy.mentionHereConfirmBody(roomMentionConfirmation.audience) : notesCopy.mentionChannelConfirmBody}
        dismissOnConfirm onClose={closeRoomMentionConfirmation} onConfirm={confirmRoomMention}
        open={Boolean(roomMentionConfirmation)}
        title={notesCopy.mentionChannelConfirmTitle(roomMentionConfirmation?.audience ?? 0)}
      />
    </AssistantRuntimeProvider>
  )
})

function useStableCompanyBinding(binding: MatrixCompanyPresentationBinding | undefined): MatrixCompanyPresentationBinding | undefined {
  const key = binding ? JSON.stringify(binding) : ''

  return useMemo(() => (key ? (JSON.parse(key) as MatrixCompanyPresentationBinding) : undefined), [key])
}

function useProjectedSlice(atom: MatrixSnapshotStore['$roster'] | MatrixSnapshotStore['$openRoom'] | MatrixSnapshotStore['$composer'], forRoom = false): MatrixSnapshot {
  const raw = useStore(atom)
  const boundPrivateCosRooms = useStore($companyPrivateCosBoundRoomsKey)

  return useMemo(() => {
    const projected = projectPrivateCosSnapshot(raw, boundPrivateCosRooms)

    return forRoom ? snapshotForRoom(projected) : projected
  }, [boundPrivateCosRooms, forRoom, raw])
}

function projectEventRows(
  messages: readonly MatrixMessage[],
  sources: ReadonlyMap<string, MatrixMessage>,
  options: {
    agents?: ReadonlySet<string>
    answeredEvents?: ReadonlySet<string>
    answeredTurns?: ReadonlySet<string>
    appBotOutcomes?: Readonly<Record<string, AppBotMessageOutcome>>
    firstUnreadId?: string
    latestIncomingId?: string
    pinnedIds?: ReadonlySet<string>
    prevMap?: ReadonlyMap<string, MatrixEventTranscriptRow>
    savedIds?: ReadonlySet<string>
    threadReplyCount?: number
    threadsByRootId?: ReadonlyMap<string, MatrixThread>
  } = {}
): { rows: MatrixEventTranscriptRow[]; nextMap: Map<string, MatrixEventTranscriptRow>; latestAnswerId?: string; latestOwnId?: string; latestOwnKey?: string } {
  const {
    agents, answeredEvents, answeredTurns, appBotOutcomes, firstUnreadId, latestIncomingId, pinnedIds, prevMap,
    savedIds, threadReplyCount, threadsByRootId
  } = options

  const nextMap = new Map<string, MatrixEventTranscriptRow>()
  let lastQuestion: MatrixMessage | undefined
  let latestAnswerId: string | undefined
  let latestOwnId: string | undefined
  let latestOwnKey: string | undefined

  // Pre-scan latest own non-redacted key so `isLatestOwn` is baked into each row's metadata
  // instead of invalidating ConversationActions context for all 40-60 mounted bubbles.
  for (let i = messages.length - 1; i >= 0; i--) {
    const candidate = messages[i]!

    if (candidate.own && !candidate.redacted) {
      latestOwnId = candidate.id
      latestOwnKey = matrixMessageRenderKey(candidate) ?? candidate.id

      break
    }
  }

  const rows: MatrixEventTranscriptRow[] = messages.map((message, index) => {
    const previous = messages[index - 1]
    const next = messages[index + 1]
    const answer = Boolean(agents && !message.own && agents.has(message.sender) && !message.notice && !message.interim)
    const replied = message.replyTo ? sources.get(message.replyTo) : undefined
    const question = answer ? (replied?.own ? replied : lastQuestion) : undefined
    const renderKey = matrixMessageRenderKey(message)

    if (message.own) {
      lastQuestion = message
    }

    if (answer && !message.decryptionFailed && !message.attachment) {
      latestAnswerId = message.id
    }

    const rowOwnKey = renderKey ?? message.id
    const isLatestIncoming = Boolean(latestIncomingId && message.id === latestIncomingId)
    const isLatestOwn = Boolean(latestOwnKey && rowOwnKey === latestOwnKey)
    const isFirstUnread = Boolean(firstUnreadId && message.id === firstUnreadId)
    const isSaved = Boolean(savedIds?.has(message.id))
    const isPinned = Boolean(pinnedIds?.has(message.id))
    const threadSummary = threadsByRootId?.get(message.id)

    const custom: MatrixEventMetadata = {
      matrix: message,
      ...(renderKey ? { renderKey } : {}),
      consecutiveReply: Boolean(previous && message.replyTo === previous.id),
      runStart: matrixRunBreak(previous, message, firstUnreadId),
      runEnd: !next || matrixRunBreak(message, next, firstUnreadId),
      dayStart: teamSpaceNewDay(previous?.timestamp, message.timestamp),
      ...(isLatestIncoming ? { isLatestIncoming: true } : {}),
      ...(isLatestOwn ? { isLatestOwn: true } : {}),
      ...(isFirstUnread ? { isFirstUnread: true } : {}),
      ...(isSaved ? { isSaved: true } : {}),
      ...(isPinned ? { isPinned: true } : {}),
      ...(threadSummary ? { threadSummary } : {}),
      ...(threadReplyCount !== undefined && index === 0 ? { threadReplies: threadReplyCount } : {}),
      ...(answeredEvents ? { answered: message.own && (answeredEvents.has(message.id) || Boolean(message.turn && answeredTurns?.has(message.turn))) } : {}),
      ...(question ? { question } : {}),
      ...(appBotOutcomes?.[message.id] ? { appBotOutcome: appBotOutcomes[message.id] } : {}),
      ...(replied ? { reply: replied } : {})
    }

    const prior = prevMap?.get(message.id)

    if (prior && matrixEventMetadataEqual(prior.row, custom)) {
      nextMap.set(message.id, prior)

      return prior
    }

    const entry: MatrixEventTranscriptRow = { id: message.id, ...(renderKey ? { renderKey } : {}), timestamp: message.timestamp, row: custom }
    nextMap.set(message.id, entry)

    return entry
  })

  return { rows, nextMap, latestAnswerId, latestOwnId, latestOwnKey }
}

function resolveMatrixTypingParticipants({
  assistantName, boundCompanyAgentName, companyAI, companyPresentation, conversationAgent, defaultAssistantTitle, people, room, snapshot, typingUserIds
}: {
  assistantName: string; boundCompanyAgentName: string; companyAI?: ReturnType<typeof useCompanyAIStatus>['view']
  companyPresentation?: MatrixCompanyPresentationBinding; conversationAgent?: MatrixAgentView; defaultAssistantTitle: string
  people: ReturnType<typeof useMatrixChatPeople>; room: MatrixRoom; snapshot: MatrixSnapshot; typingUserIds: readonly string[]
}): MatrixTypingParticipant[] {
  const appBotsByUserId = new Map((snapshot.apps?.apps ?? []).flatMap(app => (app.bot ? [[app.bot.user_id, app] as const] : [])))
  const agentsByUserId = new Map((snapshot.agents ?? []).map(agent => [agent.userId, agent] as const))
  const membersByUserId = new Map((snapshot.members ?? []).map(member => [member.userId, member] as const))

  return typingUserIds.map(userId => {
    const avatarMxc = membersByUserId.get(userId)?.avatarMxc

    if (companyPresentation && userId === companyPresentation.agentUserId) {
      return { id: userId, name: boundCompanyAgentName, companyAI: { name: boundCompanyAgentName, principal: companyPresentation.agentPrincipal } }
    }

    if (companyAI && userId === companyAI.agent.userId) {
      return { id: userId, name: companyAI.agent.displayName, companyAI: { name: companyAI.agent.displayName, principal: companyAI.agent.principal } }
    }

    const botApp = appBotsByUserId.get(userId)

    if (botApp?.bot) {
      return { id: userId, name: botApp.bot.display_name, app: botApp, avatarMxc }
    }

    if (room.assistant && (userId === (conversationAgent?.userId ?? snapshot.assistant?.userId) || userId === room.id)) {
      return { id: userId, name: assistantName, agent: conversationAgent, avatarMxc }
    }

    const agent = agentsByUserId.get(userId)

    if (agent) {
      return { id: userId, name: matrixRosterAgentName(agent, defaultAssistantTitle), agent, avatarMxc }
    }

    return { id: userId, name: matrixTypingPersonName(userId, people), avatarMxc }
  })
}

function isAssistantRunningOrTyping(
  room: MatrixRoom,
  snapshot: MatrixSnapshot,
  activity: MatrixSnapshot['hermesActivity'],
  typing: readonly string[] | undefined
): boolean {
  if (!room.assistant) { return false }
  const agentId = roomAgentUserId(snapshot, room)

  return Boolean((activity?.roomId === room.id && activity.state === 'running') || (agentId && typing?.includes(agentId)))
}

type ConversationActionsInput = Omit<
  ConversationActionsValue,
  'agentUserIds' | 'agents' | 'appBots' | 'citationSenderName' | 'members' | 'offline' | 'openAppBot' | 'ownerDeviceId' | 'ownerUserId' | 'room' | 'topUp'
> & {
  locale: ReturnType<typeof useI18n>['locale']
  room: MatrixRoom | undefined
  snapshot: MatrixSnapshot
}

function useConversationActionsValue(params: ConversationActionsInput): ConversationActionsValue | null {
  const {
    accountKey, assistantEligible, assistantName, assistantUserId, backupAvailable, canPinMessages, captureCard, cloud,
    composer, fail, firstRunConnections, firstRunGreetingReplyId, formats, forward, hermes, listening, locale,
    openAppRoute, openThread, recover, restoreMessages, reviewDevices, room, savedWritable, snapshot, teamSpaceLayout,
    threadRootId
  } = params

  const snapshotRef = useRef(snapshot); snapshotRef.current = snapshot
  const localeRef = useRef(locale); localeRef.current = locale
  const failRef = useRef(fail); failRef.current = fail
  const forwardRef = useRef(forward); forwardRef.current = forward

  const openAppBot = useCallback((appId: string) => openAppBotChat(snapshotRef.current, appId, localeRef.current, failRef.current), [])
  const topUp = useCallback(() => openMatrixTopUp(snapshotRef.current), [])

  const citationSenderName = useCallback((eventId: string) => {
    const current = snapshotRef.current
    const cited = current.messages.find(item => item.id === eventId)

    return cited && !cited.own ? current.members?.find(m => m.userId === cited.sender)?.name : undefined
  }, [])

  const forwardStable = useCallback((m: MatrixMessage, sourceName: string) => forwardRef.current?.(m, sourceName), [])
  const agentKey = [snapshot.assistant?.userId, ...(snapshot.agents ?? []).map(a => a.userId)].join('\n')
  const agentUserIds = useMemo(() => agentKey.split('\n').filter(Boolean), [agentKey])

  return useMemo<ConversationActionsValue | null>(() => room ? {
    formats, room, teamSpaceLayout, offline: snapshot.state === 'offline', accountKey, captureCard, cloud,
    assistantUserId, ownerUserId: snapshot.identity?.userId, ownerDeviceId: snapshot.identity?.deviceId,
    members: snapshot.members, agents: snapshot.agents, appBots: snapshot.apps?.apps, savedWritable, canPinMessages,
    openThread, assistantName, fail, openAppBot, hermes, listening, recover, assistantEligible,
    topUp, agentUserIds, citationSenderName, composer, openAppRoute,
    firstRunGreetingReplyId, firstRunConnections, forward: forwardStable,
    restoreMessages, backupAvailable, reviewDevices, threadRootId
  } : null, [
    accountKey, agentUserIds, assistantEligible, assistantName, assistantUserId, backupAvailable, canPinMessages,
    captureCard, citationSenderName, cloud, composer, fail, firstRunConnections, firstRunGreetingReplyId, formats,
    forwardStable, hermes, listening, openAppBot, openAppRoute, openThread, recover, restoreMessages, reviewDevices,
    room, savedWritable, snapshot.agents, snapshot.apps?.apps, snapshot.identity?.deviceId, snapshot.identity?.userId,
    snapshot.members, snapshot.state, teamSpaceLayout, threadRootId, topUp
  ])
}

function useTranscriptTyping({
  assistantName, boundCompanyAgentName, companyAI, companyPresentation, conversationAgent, includeAssistantTyping, people, room, snapshot, workingLine
}: {
  assistantName: string; boundCompanyAgentName: string; companyAI?: ReturnType<typeof useCompanyAIStatus>['view']
  companyPresentation?: MatrixCompanyPresentationBinding; conversationAgent?: MatrixAgentView; includeAssistantTyping: boolean
  people: ReturnType<typeof useMatrixChatPeople>; room: MatrixRoom; snapshot: MatrixSnapshot; workingLine?: MatrixMessage
}) {
  const ephemeral = useStore(useMatrixSnapshotStore().$ephemeral)
  const chat = useChatCopy()
  const { locale, t } = useI18n()
  const liveTyping = includeAssistantTyping ? (ephemeral.roomId === room.id ? (ephemeral.typing as string[]) : snapshot.typing) : (ephemeral.typing as string[])
  const liveRoomTyping = ephemeral.roomTyping[room.id] as string[] | undefined
  const agentTyping = includeAssistantTyping && isAssistantRunningOrTyping(room, snapshot, ephemeral.hermesActivity, liveTyping)
  const typingUserIds: string[] = []

  const add = (userId: string | undefined) => { if (userId && !typingUserIds.includes(userId)) { typingUserIds.push(userId) } }
  const roomWithLive = liveRoomTyping !== room.typing ? { ...room, typing: liveRoomTyping } : room
  const snapWithLive = liveTyping !== snapshot.typing ? { ...snapshot, typing: liveTyping } : snapshot

  for (const userId of roomTypingUsers(roomWithLive, snapWithLive)) { add(userId) }
  const typingAgent = roomRosterAgent(snapshot, room) ?? conversationAgent
  const typingAgentId = typingAgent?.userId ?? snapshot.assistant?.userId

  if (agentTyping) { add(typingAgentId ?? room.id) }

  if (workingLine) { add(companyPresentation?.agentUserId ?? workingLine.sender ?? typingAgentId ?? room.id) }

  const participants = resolveMatrixTypingParticipants({
    assistantName: typingAgent && typingAgent !== conversationAgent ? matrixRosterAgentName(typingAgent, t.matrixShell.assistantName) : assistantName,
    boundCompanyAgentName, companyAI, companyPresentation, conversationAgent: typingAgent,
    defaultAssistantTitle: t.matrixShell.assistantName, people, room: roomWithLive, snapshot: snapWithLive, typingUserIds
  })

  return { agentTyping, label: formatMatrixTypingLabel(participants.map(p => p.name), chat, locale), participants }
}

function MatrixThreadDetail({
  assistantName, blocked, cloudOnly, fail, onBack, onSubscriptions, room, rootId, snapshot
}: {
  assistantName: string; blocked: boolean; cloudOnly: boolean; fail(cause?: unknown): void; onBack?: () => void
  onSubscriptions?: () => void; room: MatrixRoom; rootId: string; snapshot: MatrixSnapshot
}) {
  const { locale, t } = useI18n()
  const formats = useTranscriptFormats(locale)
  const people = useMatrixChatPeople(snapshot.members, snapshot.identity?.userId)
  const forwarding = useMatrixForwarding(snapshot)
  const copy = matrixThreadCopy(locale)
  const summary = snapshot.threads?.find(thread => thread.root.id === rootId)
  const root = summary?.root ?? snapshot.messages.find(m => m.id === rootId)
  const replies = useMemo(() => summary?.replies ?? [], [summary?.replies])
  const historyReveal = useStore($matrixHistoryReveal)
  const accountKey = snapshot.identity ? `${snapshot.identity.userId}:${snapshot.identity.deviceId}` : 'signed-out'
  const companyAIAccount = teamSpaceAccountKey(snapshot.identity)
  const captureCard = useCompanyBoardCapture(accountKey, room)
  const [composer, setComposer] = useState<MatrixComposerActions | null>(null)
  const threadComposer = useMemo(() => (composer ? { ...composer, replies: false } : null), [composer])
  const threadDrop = useComposerFileDrop(composer)
  const [followPending, setFollowPending] = useState(false)
  const [followed, setFollowed] = useState(Boolean(summary?.followed))
  const readAttempt = useRef<string | null>(null)
  const placeTitle = useChannelTitle(companyAIAccount, room, (room.name ?? '').trim().replace(/^#/, ''))
  const conversationTitle = useConversationTitle(companyAIAccount, room, room.name?.trim() ?? '')
  const place = room.roomType === MATRIX_COMPANY_CHANNEL_TYPE ? `#${placeTitle.replace(/^#/, '')}` : conversationTitle

  const channelMembers = (room.participants ?? []).filter(m => m.membership === 'join').map(m => m.userId).sort().join('\n')
  const companyAIScope = room.companyChannel ? companySpaceScope(companyAIAccount, room.companyChannel.companyId) : ''
  const cachedCompanyAI = useStore($companyAIStatuses, { keys: companyAIScope ? [companyAIScope] : [] })[companyAIScope]
  const strangerSignal = useCompanyStrangerSignal(replies, cachedCompanyAI?.agent.userId)

  const { fresh: companyAIFresh, view: companyAI } = useCompanyAIStatus(companyAIAccount, room.companyChannel?.companyId, {
    refreshKey: `${channelMembers}\u0000${strangerSignal}`,
    maxAgeMs: replies.some(m => m.company) ? COMPANY_CHANNEL_BINDING_MAX_AGE_MS : undefined
  })

  const companyPresentation = useStableCompanyBinding(companyChannelPresentationBinding(room, companyAI, companyAIFresh))
  const companyName = useCompanyBotLabel(companyAIAccount, room.companyChannel?.companyId, companyAI?.agent.displayName)
  const companyTurns = companyTurnMemory(companyAIAccount)
  const admitted = useMemo(() => matrixAdmitCompanyPresentation(replies, companyPresentation, rootId), [companyPresentation, replies, rootId])
  const companyNow = useCompanyLineClock(admitted, companyTurns)

  const threadPinnedIds = useMemo(() => {
    const entries = isTeamSpaceRoom(room) ? undefined : snapshot.pinnedMessages?.entries

    return entries && entries.length > 0 ? new Set(entries.map(e => e.eventId)) : undefined
  }, [room, snapshot.pinnedMessages?.entries])

  const threadSavedIds = useMemo(() => {
    const records = snapshot.savedMessages?.records

    if (!records || records.length === 0) { return undefined }
    const set = new Set<string>()

    for (const s of records) { if (s.room_id === room.id) { set.add(s.event_id) } }

    return set.size > 0 ? set : undefined
  }, [room.id, snapshot.savedMessages?.records])

  const prevThreadProjectedRef = useRef<Map<string, MatrixEventTranscriptRow>>(new Map())

  const { messages, workingLine } = useMemo(() => {
    if (!root) { return { messages: [] as MatrixEventTranscriptRow[], workingLine: undefined } }
    const lineAgents = new Set(companyPresentation ? [companyPresentation.agentUserId] : [])
    const visible = matrixHideEndedTransientLines(admitted, lineAgents, { memory: companyTurns, now: companyNow })
    const threadReplies = visible.filter(m => !isMatrixTransientLine(m, lineAgents))
    const all = [root, ...threadReplies]

    const projected = projectEventRows(all, new Map(all.map(m => [m.id, m])), {
      pinnedIds: threadPinnedIds,
      prevMap: prevThreadProjectedRef.current,
      savedIds: threadSavedIds,
      threadReplyCount: threadReplies.length
    })

    prevThreadProjectedRef.current = projected.nextMap

    return {
      messages: projected.rows,
      workingLine: companyPresentation ? matrixLiveWorkingLine(visible, lineAgents, companyPresentation.agentUserId) : undefined
    }
  }, [admitted, companyNow, companyPresentation, companyTurns, root, threadPinnedIds, threadSavedIds])

  const threadConversationAgent = roomRosterAgent(snapshot, room) ?? snapshot.agents?.find(a => a.userId === snapshot.assistant?.userId)

  const threadTyping = useTranscriptTyping({
    assistantName: threadConversationAgent ? matrixRosterAgentName(threadConversationAgent, t.matrixShell.assistantName) : assistantName,
    boundCompanyAgentName: companyName, companyAI, companyPresentation, conversationAgent: threadConversationAgent,
    includeAssistantTyping: false, people, room, snapshot, workingLine
  })

  useEffect(() => setFollowed(Boolean(summary?.followed)), [rootId, summary?.followed])
  useEffect(() => {
    const attempt = summary?.unread ? `${rootId}:${summary.replyCount}:${summary.lastActivityAt}` : null

    if (!attempt || readAttempt.current === attempt) { return }

    const acknowledge = () => {
      if (document.visibilityState !== 'visible' || !document.hasFocus() || readAttempt.current === attempt) { return }
      readAttempt.current = attempt
      void window.atumMatrix.command({ kind: 'threadRead', roomId: room.id, rootId }).catch(() => { if (readAttempt.current === attempt) { readAttempt.current = null } })
    }

    acknowledge()
    window.addEventListener('focus', acknowledge)
    document.addEventListener('visibilitychange', acknowledge)

    return () => { window.removeEventListener('focus', acknowledge); document.removeEventListener('visibilitychange', acknowledge) }
  }, [room.id, rootId, summary?.lastActivityAt, summary?.replyCount, summary?.unread])

  const threadActionsValue = useConversationActionsValue({
    accountKey, assistantEligible: false, assistantName, assistantUserId: snapshot.assistant?.userId,
    canPinMessages: isTeamSpaceRoom(room) ? false : Boolean(snapshot.pinnedMessages?.canChange),
    captureCard, cloud: Boolean(cloudRoomAgent(snapshot, room)), composer: threadComposer, fail, formats,
    forward: forwarding.open, hermes: roomAgentHermes(snapshot, room, snapshot.assistant?.userId),
    listening: false, locale, recover: false, room, savedWritable: Boolean(snapshot.savedMessages?.writable), snapshot,
    teamSpaceLayout: teamSpacePresentation(room, snapshot), threadRootId: rootId
  })

  const threadLoadingIndicator = useMemo(
    () =>
      threadTyping.participants.length > 0 ? (
        <MatrixTypingIndicator
          agentWorking={Boolean(workingLine)} flat={isTeamSpaceRoom(room)} label={threadTyping.label} line={workingLine}
          participants={threadTyping.participants}
          showSenders={Boolean(room.companyChannel || isCompanyConversationRoom(room) || (matrixRoomShowsSenders(room) && !room.companyPrivateCos))}
          typing={false}
        />
      ) : undefined,
    [room, threadTyping.label, threadTyping.participants, workingLine]
  )

  if (!root) {
    return (
      <div className="grid min-h-0 flex-1 place-items-center px-6 text-center text-sm text-(--atum-ink-muted)">
        <div>
          <p>{copy.threadUnavailable}</p>
          {onBack && <Button className="mt-3" onClick={onBack} size="sm" variant="secondary">{copy.backToThreads}</Button>}
        </div>
      </div>
    )
  }

  const toggleFollow = () => {
    const next = !followed
    setFollowPending(true)
    void window.atumMatrix.command({ kind: 'threadFollow', roomId: room.id, rootId, followed: next }).then(() => setFollowed(next)).catch(fail).finally(() => setFollowPending(false))
  }

  return (
    <div className="relative flex min-h-0 flex-1 flex-col" data-matrix-drop-zone="thread" {...threadDrop.handlers}>
      {forwarding.dialog}
      <ComposerDropOverlay active={threadDrop.active} />
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="flex shrink-0 items-center gap-2 border-b border-(--atum-line) py-2 ps-3 pe-12">
          {onBack && (
            <Tip label={copy.backToThreads}>
              <Button aria-label={copy.backToThreads} onClick={onBack} size="icon-sm" type="button" variant="ghost"><ArrowLeft aria-hidden /></Button>
            </Tip>
          )}
          <p className="min-w-0 flex-1 truncate [font:var(--ak-t-headline)] text-(--ak-ink)">{copy.thread}</p>
          <span className="truncate [font:var(--ak-t-callout)] text-(--ak-ink-3)" data-matrix-thread-place>{place}</span>
          <Tip label={followed ? copy.unfollow : copy.follow}>
            <button className={`ak-btn ak-btn--sm shrink-0 ${followed ? '' : 'ak-btn--plain'}`} data-matrix-thread-follow={followed ? 'following' : 'follow'} disabled={followPending} onClick={toggleFollow} type="button">
              {followed ? copy.following : copy.follow}
            </button>
          </Tip>
          <DropdownMenu>
            <Tip label={copy.threadOptions}>
              <DropdownMenuTrigger asChild><button aria-label={copy.threadOptions} className="ak-iconbtn" type="button"><MoreHorizontal aria-hidden className="ak-icon" /></button></DropdownMenuTrigger>
            </Tip>
            <DropdownMenuContent align="end">
              <Suspense fallback={null}>
                <LazyMatrixNotificationLevelMenu fail={fail} roomId={room.id} rootId={rootId} snapshot={snapshot} value={snapshot.notificationPolicy?.threadOverrides[room.id]?.[rootId] ?? 'inherit'} />
              </Suspense>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        <ConversationActions.Provider value={threadActionsValue}>
          <div className="relative min-h-0 flex-1" data-matrix-thread-transcript>
            <MatrixVirtualTimeline
              clampToComposer={false} dockClearance items={messages}
              loadingIndicator={threadLoadingIndicator}
              renderItem={renderMatrixTranscriptRow}
              revealMessageId={historyReveal?.owner && historyReveal.roomId === room.id && historyReveal.threadRootId === rootId && historyReveal.accountKey === accountKey ? historyReveal.eventId : undefined}
              sessionKey={`${room.id}:${rootId}`}
            />
          </div>
        </ConversationActions.Provider>
      </div>
      {room.membership === 'join' && (
        <ComposerDock data-matrix-thread-composer-wrap>
          <MatrixComposerSliceHost
            assistantName={assistantName} bind={setComposer} blocked={blocked} cloudOnly={cloudOnly}
            contextMessages={[root, ...replies]} draftTarget={{ roomId: room.id, threadRootId: rootId }}
            fail={fail} fallbackRoom={room} key={`${snapshot.identity?.userId ?? ''}:${snapshot.identity?.deviceId ?? ''}:${room.id}:${rootId}`}
            onSubscriptions={onSubscriptions} threadRootId={rootId}
          />
        </ComposerDock>
      )}
    </div>
  )
}

function MatrixThreadPanel({
  assistantName, blocked, cloudOnly, compact, fail, onChange, onClose, onSubscriptions, room, snapshot, view
}: {
  assistantName: string; blocked: boolean; cloudOnly: boolean; compact: boolean; fail(cause?: unknown): void
  onChange(view: MatrixThreadView): void; onClose(): void; onSubscriptions?: () => void; room: MatrixRoom; snapshot: MatrixSnapshot; view: MatrixThreadView
}) {
  const { locale } = useI18n()
  const copy = matrixThreadCopy(locale)
  const date = useMemo(() => new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }), [locale])
  const threads = snapshot.threads ?? []
  const opener = useRef<HTMLElement | null>(document.activeElement instanceof HTMLButtonElement ? document.activeElement : null)
  const filtered = threads.filter(t => (view.filter === 'following' ? t.followed : view.filter === 'unread' ? t.unread : true))

  const back = useCallback(() => {
    const rootId = view.rootId
    onChange({ ...view, rootId: undefined, fromList: undefined })
    requestAnimationFrame(() => {
      [...document.querySelectorAll<HTMLElement>('[data-matrix-thread-row]')].find(el => el.dataset.matrixThreadRow === rootId)?.focus({ preventScroll: true })
    })
  }, [onChange, view])

  const close = useCallback(() => {
    onClose()
    requestAnimationFrame(() => {
      const target = opener.current?.isConnected
        ? opener.current
        : document.querySelector<HTMLElement>('[data-matrix-threads-button], [data-matrix-chat-menu="company"], [data-matrix-side-panel-opens="info"]')

      target?.focus({ preventScroll: true })
    })
  }, [onClose])

  useEffect(() => {
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) { return }

      if (view.rootId && view.fromList) { back() } else { close() }
    }

    window.addEventListener('keydown', escape)

    return () => window.removeEventListener('keydown', escape)
  }, [back, close, view.fromList, view.rootId])

  return (
    <aside
      aria-label={copy.threads}
      className={`absolute inset-y-0 right-0 z-30 flex flex-col ${compact ? 'w-full border-l border-(--atum-line) bg-(--atum-main-bg,var(--atum-card)) shadow-xl' : ''}`}
      data-matrix-thread-panel
      {...(compact ? {} : ATUM_RIGHT_CARD)}
    >
      <div className="flex min-h-0 flex-1 flex-col">
        {view.rootId ? (
          <MatrixThreadDetail assistantName={assistantName} blocked={blocked} cloudOnly={cloudOnly} fail={fail} onBack={view.fromList ? back : undefined} onSubscriptions={onSubscriptions} room={room} rootId={view.rootId} snapshot={snapshot} />
        ) : (
          <>
            <div className="flex shrink-0 items-center gap-3 border-b border-(--atum-line) py-3 ps-4 pe-12">
              <Messages aria-hidden className="size-4" />
              <h2 className="min-w-0 flex-1 truncate text-sm font-semibold text-(--atum-ink)">{copy.threads}</h2>
            </div>
            <div className="shrink-0 px-4 py-3">
              <SegmentedControl className="w-full" onChange={filter => onChange({ ...view, filter })} options={[{ id: 'recent', label: copy.recent }, { id: 'following', label: copy.following }, { id: 'unread', label: copy.unread }]} value={view.filter} />
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3" data-matrix-thread-list={view.filter}>
              {filtered.length ? (
                <ul className="space-y-1">
                  {filtered.map(thread => (
                    <li key={thread.root.id}>
                      <button className="w-full rounded-(--atum-r-button) px-3 py-2.5 text-left hover:bg-(--atum-hover) focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-(--atum-accent)" data-matrix-thread-row={thread.root.id} onClick={() => onChange({ ...view, rootId: thread.root.id, fromList: true })} type="button">
                        <span className="line-clamp-2 text-sm text-(--atum-ink)">{thread.root.body || '…'}</span>
                        <span className="mt-1 flex items-center gap-2 text-xs text-(--atum-ink-muted)">
                          <span>{copy.replies(thread.replyCount)}</span>
                          <span aria-hidden>·</span>
                          <span>{date.format(thread.lastActivityAt)}</span>
                          {thread.highlights > 0 && <span className="rounded-full bg-(--atum-accent) px-1.5 text-(--atum-on-accent)">@{thread.highlights}</span>}
                          {thread.unread && <span aria-label={copy.unread} className="ms-auto size-2 rounded-full bg-(--atum-accent)" />}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="grid min-h-40 place-items-center px-4 text-center text-sm text-(--atum-ink-muted)">{threads.length ? copy.noFilteredThreads : copy.noThreads}</p>
              )}
            </div>
          </>
        )}
      </div>
      <Tip label={copy.closeThreads}>
        <Button aria-label={copy.closeThreads} className="absolute top-2 right-2" onClick={close} size="icon-sm" type="button" variant="ghost"><X aria-hidden /></Button>
      </Tip>
    </aside>
  )
}

function useMatrixForwarding(snapshot: MatrixSnapshot) {
  const { t } = useI18n()
  const channelRecords = useStore($companyChannels)
  const conversationRecords = useStore($companyConversations)
  const selfRefRecords = useStore($companySelfRefs)
  const [source, setSource] = useState<{ message: MatrixMessage; name: string; roomId: string }>()
  const [companyNames, setCompanyNames] = useState<ReadonlyMap<string, string>>(new Map())

  useEffect(() => { if (source && source.roomId !== snapshot.roomId) { setSource(undefined) } }, [snapshot.roomId, source])
  useEffect(() => {
    if (!source || !window.atumMatrix.companies) { return }
    let live = true
    void window.atumMatrix.companies.request({ action: 'list' }).then(res => {
      if (live && res.ok && 'companies' in res.value) { setCompanyNames(new Map(res.value.companies.map(c => [c.id, c.displayName]))) }
    }).catch(() => {})

    return () => { live = false }
  }, [source])

  const selfRefs = useMemo(() => new Map(Object.entries(selfRefRecords).map(([k, v]) => [k.slice(k.lastIndexOf('\n') + 1), v])), [selfRefRecords])
  const forwardHandles = useMatrixHandles(snapshot.identity?.userId)

  const targets = useMemo(() => source ? matrixForwardTargets({
    rooms: snapshot.rooms, ownerUserId: snapshot.identity?.userId, agents: snapshot.agents, apps: snapshot.apps?.apps,
    sourceRoomId: source.roomId, encryptedFile: Boolean(source.message.attachment && source.message.encrypted),
    defaultAssistantName: t.matrixShell.assistantName, companyNames, channelStates: Object.values(channelRecords),
    conversationStates: Object.values(conversationRecords), companySelfRefs: selfRefs, handles: forwardHandles
  }) : [], [channelRecords, companyNames, conversationRecords, forwardHandles, selfRefs, snapshot.agents, snapshot.apps?.apps, snapshot.identity?.userId, snapshot.rooms, source, t.matrixShell.assistantName])

  const send = async (target: MatrixForwardTarget, dialogNonce: string) => {
    if (!source) { throw new Error('matrix_forward_invalid') }
    const eventId = await window.atumMatrix.command({ kind: 'forward', roomId: source.roomId, eventId: source.message.id, toRoomId: target.room.id, dialogNonce })

    if (typeof eventId !== 'string' || !eventId.startsWith('$')) { throw new Error('matrix_forward_failed') }
  }

  const sourceRoom = snapshot.rooms.find(r => r.id === source?.roomId)
  const companyId = sourceRoom?.companyChannel?.companyId ?? sourceRoom?.companyConversation?.companyId

  return {
    open: (message: MatrixMessage, name: string) => { if (snapshot.roomId) { setSource({ message, name, roomId: snapshot.roomId }) } },
    dialog: source ? (
      <Suspense fallback={null}>
        <LazyMatrixForwardDialog key={source.message.id} onOpenChange={open => { if (!open) { setSource(undefined) } }} onSend={send} open source={source.message} sourceName={source.name} targets={targets} teamName={companyId ? companyNames.get(companyId) ?? sourceRoom?.name : undefined} />
      </Suspense>
    ) : null
  }
}

const $companyPrivateCosBoundRoomsKey = computed($companyPrivateCos, records => {
  const entries: string[] = []

  for (const [key, state] of Object.entries(records)) {
    const roomId = companyPrivateCosBoundRoomId(state)

    if (roomId) {
      const nl = key.indexOf('\n')
      entries.push(`${nl >= 0 ? key.slice(0, nl) : key}\t${roomId}`)
    }
  }

  return entries.length ? entries.sort().join('\n') : ''
})

function projectPrivateCosSnapshot(projectedSnapshot: MatrixSnapshot, boundRoomsKey: string): MatrixSnapshot {
  let boundRoomIds: Set<string> | undefined

  if (boundRoomsKey) {
    const prefix = `${teamSpaceAccountKey(projectedSnapshot.identity)}\t`

    for (const entry of boundRoomsKey.split('\n')) {
      if (entry.startsWith(prefix)) { (boundRoomIds ??= new Set()).add(entry.slice(prefix.length)) }
    }
  }

  let changed = false

  const rooms = projectedSnapshot.rooms.map(room => {
    const bound = boundRoomIds?.has(room.id) && !room.companyPrivateCosBound ? { ...room, companyPrivateCosBound: true as const } : room
    const next = withoutPersonalAgent(bound)

    if (next !== room) { changed = true }

    return next
  })

  return withoutFirstRunGreetingSeed(changed ? { ...projectedSnapshot, rooms } : projectedSnapshot)
}

function useEphemeralBoolean(snapshotStore: MatrixSnapshotStore, enabled: boolean, compute: () => boolean): boolean {
  const [value, setValue] = useState(compute)
  useEffect(() => {
    setValue(compute())

    if (!enabled) { return }

    return snapshotStore.$ephemeral.listen(() => { const next = compute(); setValue(cur => (cur === next ? cur : next)) })
  }, [compute, enabled, snapshotStore])

  return enabled && value
}

interface AgentScreenMessageSignals {
  hasWorkingLine: boolean
  workingPhase: string | undefined
  exchangeId: string | undefined
}

const EMPTY_AGENT_SCREEN_SIGNALS: AgentScreenMessageSignals = {
  hasWorkingLine: false,
  workingPhase: undefined,
  exchangeId: undefined
}

function useAgentScreenMessageSignals(
  snapshotStore: MatrixSnapshotStore,
  roomId: string | undefined,
  agentUserId: string | undefined,
  enabled: boolean,
  baseBusy: boolean
): AgentScreenMessageSignals {
  const cacheRef = useRef<AgentScreenMessageSignals>(EMPTY_AGENT_SCREEN_SIGNALS)

  const getSnapshot = useCallback((): AgentScreenMessageSignals => {
    if (!enabled || !agentUserId) {
      return EMPTY_AGENT_SCREEN_SIGNALS
    }

    const openRoom = snapshotStore.$openRoom.get()

    if (roomId && openRoom.roomId !== roomId) {
      return EMPTY_AGENT_SCREEN_SIGNALS
    }

    const { messages } = withoutFirstRunGreetingSeed(openRoom)
    const workingLine = agentScreenWorkingLine(messages, agentUserId)
    const hasWorkingLine = Boolean(workingLine)
    const workingPhase = workingLine?.progress?.phase

    const exchangeId =
      baseBusy || hasWorkingLine
        ? messages.findLast(m => m.own && !m.redacted && !m.pending && !m.failed)?.id
        : undefined

    const prev = cacheRef.current

    if (
      prev.hasWorkingLine === hasWorkingLine &&
      prev.workingPhase === workingPhase &&
      prev.exchangeId === exchangeId
    ) {
      return prev
    }

    const next: AgentScreenMessageSignals = { hasWorkingLine, workingPhase, exchangeId }
    cacheRef.current = next

    return next
  }, [agentUserId, baseBusy, enabled, roomId, snapshotStore])

  const subscribe = useCallback(
    (onStoreChange: () => void) => (enabled && agentUserId ? snapshotStore.$openRoom.listen(onStoreChange) : () => {}),
    [agentUserId, enabled, snapshotStore]
  )

  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
}

function useEphemeralAgentTyping(snapshotStore: MatrixSnapshotStore, roomId: string | undefined, agentUserId: string | undefined, enabled: boolean): boolean {
  const compute = useCallback(() => {
    if (!enabled || !roomId || !agentUserId) { return false }
    const eph = snapshotStore.$ephemeral.get()

    return eph.roomId === roomId && eph.typing.includes(agentUserId)
  }, [agentUserId, enabled, roomId, snapshotStore])

  return useEphemeralBoolean(snapshotStore, Boolean(enabled && roomId && agentUserId), compute)
}

function useEphemeralScreenActivity(snapshotStore: MatrixSnapshotStore, roomId: string | undefined, enabled: boolean): MatrixSnapshot['hermesActivity'] {
  const subscribe = useCallback(
    (onChange: () => void) => (enabled && roomId ? snapshotStore.$ephemeral.listen(onChange) : () => {}),
    [enabled, roomId, snapshotStore]
  )

  const getSnapshot = useCallback(() => {
    if (!enabled || !roomId) { return undefined }
    const eph = snapshotStore.$ephemeral.get()

    return eph.roomId === roomId ? eph.hermesActivity : undefined
  }, [enabled, roomId, snapshotStore])

  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
}

function useEmptyRoomEphemeralActive(snapshotStore: MatrixSnapshotStore, room: MatrixRoom | undefined, snapshot: MatrixSnapshot, enabled: boolean): boolean {
  const compute = useCallback(() => {
    if (!enabled || !room) { return false }
    const eph = snapshotStore.$ephemeral.get()
    const typing = eph.roomId === room.id ? eph.typing : undefined
    const roomTyping = eph.roomTyping[room.id]

    if ((typing && typing.length > 0) || (roomTyping && roomTyping.length > 0)) { return true }

    return isAssistantRunningOrTyping(room, snapshot, eph.hermesActivity, typing)
  }, [enabled, room, snapshot, snapshotStore])

  return useEphemeralBoolean(snapshotStore, Boolean(enabled && room), compute)
}

const ConversationNoReplyBanner = memo(function ConversationNoReplyBanner({
  agentPrincipal, assistantName, locale, message, onResend, readStatus, room, snapshot
}: {
  agentPrincipal: string; assistantName: string; locale: ReturnType<typeof useI18n>['locale']; message: MatrixMessage | null
  onResend?: (body: string) => void; readStatus?: ComponentProps<typeof MatrixNoReplyBanner>['readStatus']; room: MatrixRoom; snapshot: MatrixSnapshot
}) {
  const ephemeral = useStore(useMatrixSnapshotStore().$ephemeral)
  const typing = ephemeral.roomId === room.id ? (ephemeral.typing as string[]) : snapshot.typing
  const agentTyping = isAssistantRunningOrTyping(room, snapshot, ephemeral.hermesActivity, typing)

  return <MatrixNoReplyBanner agentPrincipal={agentPrincipal} assistantName={assistantName} locale={locale} message={message} onResend={onResend} readStatus={readStatus} typing={agentTyping} />
})

const ConversationLoadingIndicator = memo(function ConversationLoadingIndicator({
  assistantName, companyAI, companyPresentation, conversationAgent, firstLearningProgress, firstRunHere,
  onWatchDesk, people, privateCosName, room, showTypingSenders, snapshot, videoConsentBridge, videoConsentOpen,
  onCloseVideoConsent, welcomePending, workingLine
}: {
  assistantName: string; companyAI: ReturnType<typeof $companyAIStatuses.get>[string] | undefined
  companyPresentation: MatrixCompanyPresentationBinding | undefined; conversationAgent: MatrixAgentView | undefined
  firstLearningProgress: MatrixSnapshot['firstRunProgress'] | undefined; firstRunHere: boolean; onCloseVideoConsent: () => void
  onWatchDesk?: () => void; people: ReturnType<typeof useMatrixChatPeople>; privateCosName: string; room: MatrixRoom
  showTypingSenders: boolean; snapshot: MatrixSnapshot; videoConsentBridge: NonNullable<MatrixUiBridge['subscriptions']> | undefined
  videoConsentOpen: boolean; welcomePending: boolean; workingLine: MatrixMessage | undefined
}) {
  const { locale } = useI18n()

  const { agentTyping, label, participants } = useTranscriptTyping({
    assistantName, boundCompanyAgentName: privateCosName, companyAI, companyPresentation, conversationAgent,
    includeAssistantTyping: true, people, room, snapshot, workingLine
  })

  const working = firstLearningProgress ? (
    <Suspense fallback={null}>
      <LazyMatrixFirstLearningTiles progress={firstLearningProgress} />
    </Suspense>
  ) : participants.length > 0 && !firstRunHere && !welcomePending ? (
    <MatrixTypingIndicator
      agentWorking={Boolean(agentTyping || workingLine)} flat={isTeamSpaceRoom(room)} label={label} line={workingLine}
      onWatch={agentTyping || workingLine ? (companyPresentation ? undefined : onWatchDesk) : undefined}
      participants={participants} showSenders={showTypingSenders} typing={agentTyping}
      watchAccessibleLabel={computerCopy[locale].watchLabel} watchLabel={computerCopy[locale].watch}
    />
  ) : null

  return (
    <>
      {working}
      {videoConsentOpen && videoConsentBridge && (
        <Suspense fallback={null}>
          <LazyVideoConsentCard bridge={videoConsentBridge} onDismiss={onCloseVideoConsent} onSettled={onCloseVideoConsent} />
        </Suspense>
      )}
    </>
  )
})

const MatrixComposerSliceHost = memo(function MatrixComposerSliceHost({
  fallbackRoom, ...props
}: Omit<ComponentProps<typeof MatrixComposer>, 'room' | 'snapshot'> & { fallbackRoom: MatrixRoom }) {
  const composerView = useProjectedSlice(useMatrixSnapshotStore().$composer, true)
  const composerRoom = useMemo(() => composerView.rooms.find(v => v.id === fallbackRoom.id) ?? fallbackRoom, [composerView.rooms, fallbackRoom])

  return <MatrixComposer {...props} room={composerRoom} snapshot={composerView} />
})

const Conversation = memo(function Conversation({
  blocked, cloudOnly, compact, fail, onClosePins, onCloseThreads, pinsOpen, snapshot, settled,
  threadView, onThreadViewChange, onModelSettings, onBackToAtum, onPlanSignIn, onOwnModel, onSubscriptions,
  onPreview, onWatchDesk, screenPrompt, onRestoreMessages, onReviewDevices, onCheckInSettings, onAppAction, onSent
}: {
  blocked: boolean; cloudOnly: boolean; compact: boolean; fail: (cause?: unknown) => void
  onClosePins(): void; onCloseThreads(): void; pinsOpen: boolean; snapshot: MatrixSnapshot; settled: boolean
  threadView: MatrixThreadView | null; onThreadViewChange(view: MatrixThreadView): void
  onModelSettings?: () => void; onBackToAtum?: () => Promise<unknown> | void; onPlanSignIn?: () => void
  onSubscriptions?: () => void; onOwnModel?: () => void; onPreview: () => void; onWatchDesk?: () => void
  screenPrompt?: { onTakeControl: () => void }; onRestoreMessages?: () => void; onReviewDevices?: (thisMac: boolean) => void
  onCheckInSettings?: () => void; onAppAction?: (appId: string, routeId: string, startParam?: string) => void; onSent?: () => void
}) {
  const copy = useMatrixCopy()
  const chat = useChatCopy()
  const appCopy = useAppCopy()
  const conversationCopy = useConversationCopy()
  const { locale, t } = useI18n()
  const formats = useTranscriptFormats(locale)
  const room = snapshot.rooms.find(v => v.id === snapshot.roomId)
  const appHistory = useAppBotHistory(snapshot, room)
  const selectedRoomId = room?.id
  const greetingGuard = useChatMemorySendGuard(selectedRoomId ?? '')
  const latestGreetingGuard = useRef(greetingGuard)
  latestGreetingGuard.current = greetingGuard
  const historyReveal = useStore($matrixHistoryReveal)
  const forwarding = useMatrixForwarding(snapshot)
  const rosterSearchCopy = useRosterSearchCopy()
  const accountKey = snapshot.identity ? `${snapshot.identity.userId}:${snapshot.identity.deviceId}` : 'signed-out'
  const teamAccountKey = teamSpaceAccountKey(snapshot.identity)
  const historyMessagesRef = useRef(snapshot.messages)
  const historyThreadsRef = useRef(snapshot.threads ?? [])
  const historyProjectionCount = snapshot.messages.length + (snapshot.threads ?? []).reduce((n, th) => n + 1 + th.replies.length, 0)
  const historyMessageCountRef = useRef(historyProjectionCount)
  const failRef = useRef(fail)
  historyMessagesRef.current = snapshot.messages
  historyThreadsRef.current = snapshot.threads ?? []
  historyMessageCountRef.current = historyProjectionCount
  failRef.current = fail

  const loadEarlier = useCallback(async () => {
    if (!selectedRoomId) { return false }
    const before = historyMessageCountRef.current
    const [page, appHasMore] = await Promise.all([loadTimelineHistoryPage(selectedRoomId), appHistory.loadEarlier()])
    await waitForTimelineProjection(() => historyMessageCountRef.current, before)

    return page.hasMore || appHasMore
  }, [appHistory, selectedRoomId])

  useEffect(() => {
    if (!historyReveal?.owner) { return }

    if (historyReveal.accountKey !== accountKey) { clearExactMatrixHistoryReveal(historyReveal);

 return }

    if (historyReveal.roomId !== selectedRoomId) { if (historyReveal.owner === 'pinned') { clearExactMatrixHistoryReveal(historyReveal) };

 return }

    let cancelled = false
    let jumpFrame = 0
    const projected = () => companyHistoryRevealProjected(historyReveal, historyMessagesRef.current, historyThreadsRef.current)

    const retire = (failed = false) => {
      if (cancelled) { return }
      clearExactMatrixHistoryReveal(historyReveal)

      if (failed && historyReveal.owner !== 'unread') {
        failRef.current(new Error(historyReveal.owner === 'pinned' ? 'matrix_pinned_message_unavailable' : 'matrix_company_search_result_unavailable'))
      }
    }

    const reveal = () => {
      let attempts = 0

      const tryJump = () => {
        if (cancelled) { return }
        const transcript = window.document.querySelector<HTMLElement>(historyReveal.threadRootId ? '[data-matrix-thread-transcript]' : '[data-matrix-channel-transcript]')

        if (transcript && jumpToMessage(historyReveal.eventId, transcript)) { retire();

 return }

        if (++attempts >= 60) { retire(true);

 return }

        jumpFrame = requestAnimationFrame(tryJump)
      }

      jumpFrame = requestAnimationFrame(tryJump)
    }

    if (projected() || historyReveal.owner === 'roster') {
      reveal()

      return () => { cancelled = true; cancelAnimationFrame(jumpFrame) }
    }

    void (async () => {
      for (let page = 0; page < MATRIX_TIMELINE_SEARCH_PAGES && !cancelled; page++) {
        const before = historyMessageCountRef.current
        const res = await loadTimelineHistoryPage(historyReveal.roomId)
        await waitForTimelineProjection(() => historyMessageCountRef.current, before)

        if (cancelled) { return }

        if (projected()) { reveal();

 return }

        if (!res.hasMore) { retire(true);

 return }
      }

      retire(true)
    })().catch(() => retire(true))

    return () => { cancelled = true; cancelAnimationFrame(jumpFrame) }
  }, [accountKey, historyReveal, selectedRoomId])

  const snapshotStore = useMatrixSnapshotStore()
  const prevProjectedRef = useRef<Map<string, MatrixEventTranscriptRow>>(new Map())
  const [composer, setComposerState] = useState<MatrixComposerActions | null>(null)
  const composerRef = useRef<MatrixComposerActions | null>(null)
  const setComposer = useCallback((next: MatrixComposerActions | null) => { composerRef.current = next; setComposerState(next) }, [])
  const chatDrop = useComposerFileDrop(composer)
  const composerAsk = useStore($matrixComposerAsk)
  useEffect(() => {
    if (composerAsk && composer?.ready && composerAsk.roomId === selectedRoomId) {
      $matrixComposerAsk.set(null)
      const typed = composer.draft().trim()
      composer.edit(typed ? `${typed} ${composerAsk.text}` : composerAsk.text)
    }
  }, [composer, composerAsk, selectedRoomId])

  const mainInstead = conversationMainInstead(snapshot.rooms, snapshot.identity?.userId, snapshot.assistant?.userId, selectedRoomId)
  const movingToMain = useRef(false)
  useEffect(() => {
    if (!mainInstead || movingToMain.current) { return }
    movingToMain.current = true
    const draft = composerRef.current?.draft().trim()

    if (draft) { $matrixStoreDraft.set({ roomId: mainInstead, text: draft }) }
    void runMatrixCommand({ kind: 'select', roomId: mainInstead }).catch(error => {
      if ($matrixStoreDraft.get()?.roomId === mainInstead) { $matrixStoreDraft.set(null) }
      reportMatrixWindowFailure('command.select-main', error, snapshot.state !== 'offline')
    })
  }, [mainInstead, snapshot.state])

  const [appBotOutcomes, setAppBotOutcomes] = useState<Readonly<Record<string, AppBotMessageOutcome>>>({})

  const recordAppBotOutcome = useCallback((eventId: string, appId: string, outcome: AppBotOutcome) => {
    setAppBotOutcomes(cur => ({ ...cur, [eventId]: { appId, outcome } }))
  }, [])

  const agentKey = [snapshot.assistant?.userId, ...(snapshot.agents ?? []).map(a => a.userId)].join('\n')
  const privateCosRecordKey = room?.companyPrivateCos ? teamSpaceKey(teamAccountKey, room.companyPrivateCos.companyId) : ''
  const privateCosRecords = useStore($companyPrivateCos, { keys: privateCosRecordKey ? [privateCosRecordKey] : [] })
  const companyPresentation = useStableCompanyBinding(privateCosPresentationBinding(privateCosRecords[privateCosRecordKey], room))
  const privateCosName = useCompanyBotName(teamAccountKey, room?.companyPrivateCos?.companyId)
  const companyRoomView = Boolean(room?.companyChannel) || isCompanyPrivateCosClaim(room)
  const companyTurns = companyTurnMemory(teamAccountKey)
  const admittedMessages = useMemo(() => (companyRoomView ? matrixAdmitCompanyPresentation(snapshot.messages, companyPresentation) : snapshot.messages), [companyPresentation, companyRoomView, snapshot.messages])
  const companyNow = useCompanyLineClock(admittedMessages, companyTurns)

  const teamSpaceTranscript = Boolean(room && (room.roomType === MATRIX_COMPANY_CHANNEL_TYPE || isCompanyConversationRoom(room)))
  const unreadFromEventId = teamSpaceTranscript ? snapshot.unreadFromEventId : undefined
  const unreadFromRevealed = useRef<string | null>(null)
  const unreadFromRoomId = room?.id
  useEffect(() => { unreadFromRevealed.current = null }, [unreadFromRoomId])
  useEffect(() => {
    if (!unreadFromEventId || !room) { unreadFromRevealed.current = null;

 return }

    const key = `${room.id}\0${unreadFromEventId}`

    if (unreadFromRevealed.current === key || snapshot.messages.some(m => m.id === unreadFromEventId)) { return }
    unreadFromRevealed.current = key
    revealMatrixHistoryMessage(room.id, unreadFromEventId, 'unread', undefined, accountKey)
  }, [accountKey, room, snapshot.messages, unreadFromEventId])

  const firstUnreadId = matrixFirstUnreadMessageId(
    snapshot.messages, snapshot.readMarkerEventId,
    teamSpaceTranscript && room?.unread ? teamSpaceFirstUnreadMessageId(snapshot.messages, room.unreadNotifications ?? 1) : undefined,
    unreadFromEventId
  )

  const [dismissedStopEvents, setDismissedStopEvents] = useState<readonly string[]>([])
  useEffect(() => { setDismissedStopEvents([]) }, [accountKey, room?.id])
  const dismissedNoReplyIds = useMemo(() => (dismissedStopEvents.length ? new Set(dismissedStopEvents) : undefined), [dismissedStopEvents])

  const latestIncomingId = useMemo(
    () => (snapshot.historyFocused ? snapshot.latestIncomingMessageId : snapshot.latestIncomingMessageId ?? snapshot.messages.findLast(m => !m.own && !m.redacted)?.id),
    [snapshot.historyFocused, snapshot.latestIncomingMessageId, snapshot.messages]
  )

  const showThreads = Boolean(room && room.membership === 'join' && (room.roomType === MATRIX_COMPANY_CHANNEL_TYPE || isCompanyConversationRoom(room) || snapshot.threads !== undefined))

  const savedIds = useMemo(() => {
    const records = snapshot.savedMessages?.records

    if (!room || !records || records.length === 0) { return undefined }
    const set = new Set<string>()

    for (const s of records) { if (s.room_id === room.id) { set.add(s.event_id) } }

    return set.size > 0 ? set : undefined
  }, [room, snapshot.savedMessages?.records])

  const pinnedIds = useMemo(() => {
    const entries = snapshot.pinnedMessages?.entries

    return entries && entries.length > 0 ? new Set(entries.map(e => e.eventId)) : undefined
  }, [snapshot.pinnedMessages?.entries])

  const threadsByRootId = useMemo(() => {
    if (!showThreads || !snapshot.threads || snapshot.threads.length === 0) { return undefined }

    return new Map(snapshot.threads.map(thread => [thread.root.id, thread] as const))
  }, [showThreads, snapshot.threads])

  const { messages, latestAnswerId, unansweredMessage, workingLine, unfoldedMessages } = useMemo(() => {
    const sources = new Map(snapshot.messages.map(m => [m.id, m]))
    const agents = new Set(agentKey.split('\n').filter(Boolean))
    const lineAgents = companyPresentation ? new Set([...agents, companyPresentation.agentUserId]) : agents
    const lineAgent = companyPresentation?.agentUserId ?? (room?.assistant ? snapshot.assistant?.userId : undefined)
    const visible = matrixHideEndedTransientLines(admittedMessages, lineAgents, { memory: companyTurns, now: companyNow })
    const line = lineAgent ? matrixLiveWorkingLine(visible, lineAgents, lineAgent) : undefined
    const transcriptList = matrixFoldSubscriptionFallbacks(visible.filter(m => !isMatrixTransientLine(m, lineAgents)), lineAgents)
    const answeredEvents = new Set(transcriptList.flatMap(m => (!m.own && !m.notice && m.replyTo ? [m.replyTo] : [])))
    const answeredTurns = new Set(transcriptList.flatMap(m => (!m.own && m.turn ? [m.turn] : [])))

    const projected = projectEventRows(transcriptList, sources, {
      agents, answeredEvents, answeredTurns, appBotOutcomes, firstUnreadId, latestIncomingId, pinnedIds,
      prevMap: prevProjectedRef.current, savedIds, threadsByRootId
    })

    prevProjectedRef.current = projected.nextMap

    const projectedHistory: MatrixTranscriptRow[] = appHistory.entries.map(entry => ({ id: `app-history:${entry.id}`, timestamp: entry.occurredAt, row: { appHistory: entry } }))
    const projectedMembership: MatrixTranscriptRow[] = (room?.companyChannel ? (snapshot.membershipLines ?? []) : []).map(l => ({ id: `membership:${l.id}`, timestamp: l.timestamp, row: { membership: l } }))

    const combined: MatrixTranscriptRow[] = projectedHistory.length === 0 && projectedMembership.length === 0
      ? projected.rows
      : [...projectedHistory, ...projectedMembership, ...projected.rows].sort((a, b) => a.timestamp - b.timestamp || a.id.localeCompare(b.id))

    return {
      messages: combined, latestAnswerId: projected.latestAnswerId,
      workingLine: line, unfoldedMessages: visible, unansweredMessage: matrixUnansweredOwnerMessage(transcriptList, agents, dismissedNoReplyIds)
    }
  }, [snapshot.messages, snapshot.membershipLines, room?.assistant, room?.companyChannel, snapshot.assistant?.userId, agentKey, appBotOutcomes, appHistory.entries, firstUnreadId, latestIncomingId, pinnedIds, savedIds, threadsByRootId, admittedMessages, companyNow, companyPresentation, companyTurns, dismissedNoReplyIds])

  const videoConsentAsk = useVideoConsentAsk(room?.id, workingLine)
  const videoConsentBridge = window.atumMatrix.subscriptions?.videoConsent ? window.atumMatrix.subscriptions : undefined
  const workConsentAsk = useWorkConsentAsk({ room: room && snapshot.roomId === room.id ? room : null, ownerUserId: snapshot.identity?.userId, assistantUserId: matrixAssistantChatUserId(snapshot), messages: unfoldedMessages })
  const greetingReplyId = snapshot.firstRunGreetingReplyId
  const dialogueMessages = useMemo(() => messages.filter(({ row }) => !('matrix' in row) || !row.matrix || isFirstRunDialogueMessage(row.matrix)), [messages])
  const greetingInCard = Boolean(room && greetingReplyId && dialogueMessages.length === 1 && dialogueMessages[0]?.id === greetingReplyId && matrixFirstRunPlace(snapshot, room.id))
  const transcriptMessages = useMemo(() => (greetingInCard ? messages.filter(m => m.id !== greetingReplyId) : messages), [greetingInCard, greetingReplyId, messages])
  const emptyRoomEphemeralActive = useEmptyRoomEphemeralActive(snapshotStore, room, snapshot, transcriptMessages.length === 0)
  const cloudAgent = room ? cloudRoomAgent(snapshot, room) : undefined
  const cloudAgentPrincipal = cloudAgent?.principal
  const [googleWriteWaiting, setGoogleWriteWaiting] = useState(false)

  const readServiceStatus = useCallback(() => {
    if (!cloudAgentPrincipal || !window.atumMatrix.cloudAgent) { return Promise.reject(new Error('matrix_service_status_unavailable')) }

    return window.atumMatrix.cloudAgent({ action: 'serviceStatus', principal: cloudAgentPrincipal })
  }, [cloudAgentPrincipal])

  const channelFacts = useCompanyChannelFacts(teamAccountKey, room)
  const captureCard = useCompanyBoardCapture(teamAccountKey, room)
  const conversationCompanyAIScope = room?.companyChannel ? companySpaceScope(teamAccountKey, room.companyChannel.companyId) : ''
  const companyAI = useStore($companyAIStatuses, { keys: conversationCompanyAIScope ? [conversationCompanyAIScope] : [] })[conversationCompanyAIScope]
  const firstRunAsk = useStore($firstRunAsk)
  const firstRunListOpen = useStore($firstRunListOpen)
  const greetingSent = useStore($firstRunGreetingSent)
  const greetingFailed = useStore($firstRunGreetingFailed)
  const people = useMatrixChatPeople(snapshot.members, snapshot.identity?.userId)
  const channelBotName = useCompanyBotLabel(teamAccountKey, room?.companyChannel?.companyId, companyAI?.agent.displayName)

  const onThreadViewChangeRef = useRef(onThreadViewChange); onThreadViewChangeRef.current = onThreadViewChange
  const threadFilterRef = useRef(threadView?.filter ?? 'recent'); threadFilterRef.current = threadView?.filter ?? 'recent'

  const roomIdForMemo = room?.id
  const openThreadStable = useMemo(() => (showThreads && roomIdForMemo ? (rootId: string) => onThreadViewChangeRef.current({ roomId: roomIdForMemo, filter: threadFilterRef.current, rootId }) : undefined), [roomIdForMemo, showThreads])
  const composerDraftTarget = useMemo<MatrixDraftTarget | undefined>(() => (room && (room.roomType === MATRIX_COMPANY_CHANNEL_TYPE || isCompanyConversationRoom(room) || matrixNotesSelfRoom(snapshot.notesSelf, room.id)) ? { roomId: room.id } : undefined), [room, snapshot.notesSelf])
  const resendFromBanner = useCallback((body: string) => composerRef.current?.resend(body), [])

  const assistantUserId = matrixAssistantChatUserId(snapshot)
  const assistantEligible = Boolean(room && isAssistantRoom(room, snapshot.identity?.userId, assistantUserId))
  const conversationAgent = snapshot.agents?.find(a => a.userId === assistantUserId)
  const defaultAssistantChat = Boolean(settled && assistantEligible && conversationAgent?.isDefault)
  const assistantName = conversationAgent ? matrixRosterAgentName(conversationAgent, t.matrixShell.assistantName) : t.matrixShell.assistantName
  const teamSpaceLayout = room ? teamSpacePresentation(room, snapshot) : false
  const hermesForMemo = room ? roomAgentHermes(snapshot, room, assistantUserId) : undefined
  const listeningForMemo = Boolean(room?.assistant && snapshot.hermesListening?.state === 'listening' && snapshot.hermesListening.roomId === room.id)
  const backupAvailableForMemo = matrixMessageBackupAvailable(snapshot.security)

  const greetingStartedHere = Boolean(room && (greetingSent.has(room.id) || greetingFailed.has(room.id)))
  const greetingStarted = Boolean(room && (greetingSent.has(room.id) || firstRunGreetingSent(room.id) || greetingFailed.has(room.id)))

  const firstRunHere = Boolean(
    room?.assistant && assistantEligible &&
    (room.dialogue !== 'started' || greetingStarted || greetingInCard || snapshot.messages.some(m => !isFirstRunDialogueMessage(m))) &&
    (dialogueMessages.length === 0 || greetingInCard) && matrixFirstRunPlace(snapshot, room.id)
  )

  const firstRunTrackingHere = Boolean(firstRunHere || (defaultAssistantChat && snapshot.firstRunGreetingReplyId && (snapshot.firstRunOpen === true || firstRunAsk.phase !== 'ask')))
  const usesAtumFree = accountUsesAtumFree(snapshot.agents)

  const firstRunConnectionsFacts = useMemo(() => room ? {
    assistantName, googleAssistant: snapshot.googleAssistant, learningOffered: snapshot.firstRunOpen === true,
    roomId: room.id, trackOpen: firstRunTrackingHere, usesAtumFree
  } : undefined, [assistantName, firstRunTrackingHere, room, snapshot.firstRunOpen, snapshot.googleAssistant, usesAtumFree])

  const conversationActionsValue = useConversationActionsValue({
    accountKey: teamAccountKey, assistantEligible, assistantName, assistantUserId, backupAvailable: backupAvailableForMemo,
    canPinMessages: Boolean(snapshot.pinnedMessages?.canChange),
    captureCard, cloud: Boolean(cloudAgent), composer, fail,
    firstRunConnections: defaultAssistantChat ? firstRunConnectionsFacts : undefined,
    firstRunGreetingReplyId: defaultAssistantChat ? snapshot.firstRunGreetingReplyId : undefined,
    formats, forward: forwarding.open, hermes: hermesForMemo,
    listening: listeningForMemo, locale, openAppRoute: onAppAction,
    openThread: openThreadStable,
    recover: Boolean(snapshot.domainEnabled && snapshot.state === 'ready'), restoreMessages: onRestoreMessages,
    reviewDevices: onReviewDevices, room, savedWritable: Boolean(snapshot.savedMessages?.writable), snapshot, teamSpaceLayout
  })

  const founderRoomHere = Boolean(room && isFounderRoom(snapshot, room.id))
  const companyChannel = Boolean(room && room.roomType === MATRIX_COMPANY_CHANNEL_TYPE)
  const notesSelfKnownRoom = Boolean(room && matrixNotesSelfKnownRoom(snapshot.notesSelf, room.id))
  const notesCopy = teamSpacePersonalChatCopy(locale)
  const greetingReply = greetingInCard ? snapshot.messages.find(m => m.id === greetingReplyId) : undefined

  const firstRunSkippedHere = Boolean(
    room?.assistant && assistantEligible && conversationAgent?.isDefault &&
    (room.dialogue !== 'started' || greetingStartedHere || snapshot.messages.some(m => !isFirstRunDialogueMessage(m))) &&
    dialogueMessages.length === 0 && snapshot.firstRunWelcome === 'dismissed'
  )

  const welcomePending = Boolean(((firstRunHere && greetingStarted) || (firstRunSkippedHere && greetingStartedHere)) && !greetingReply)
  const welcomeSeed = firstRunHere || welcomePending ? firstRunGreetingSeed(snapshot.ownerLanguage ?? locale, snapshot.ownProfile?.displayName) : undefined
  const firstLearningProgress = defaultAssistantChat && !latestAnswerId && snapshot.firstRunProgress && Object.keys(snapshot.firstRunProgress).length ? snapshot.firstRunProgress : undefined
  const showTypingSenders = Boolean(room && (teamSpaceLayout || (matrixRoomShowsSenders(room) && !room.companyPrivateCos)))
  const showLoadingIndicator = transcriptMessages.length > 0 || Boolean(firstLearningProgress) || Boolean(videoConsentAsk.asking && videoConsentBridge) || Boolean(workingLine) || (emptyRoomEphemeralActive && !firstRunHere && !welcomePending)

  const timelineEmptyPlaceholder = useMemo(() => {
    if (!room || firstRunHere || firstRunSkippedHere) { return undefined }

    if (founderRoomHere) { return <Suspense fallback={null}><LazyFounderIntroCard /></Suspense> }

    if (notesSelfKnownRoom) { return <p className="self-center justify-self-center text-(--atum-ink-muted)">{notesCopy.personalNotes}</p> }

    if (companyChannel) {
      return (
        <Suspense fallback={null}>
          <LazyCompanyChannelEmptyState
            accountKey={teamAccountKey} assistant={channelBotName}
            assistantEnabled={companyAI ? companyAIAvailability(companyAI) === 'ready' : false}
            onAsk={prompt => composer?.edit(prompt)} room={room}
          />
        </Suspense>
      )
    }

    if (room.assistant) {
      return (
        <AssistantGreeting
          brand={Boolean(conversationAgent?.isDefault ?? !snapshot.agents?.length)} id={room.agentPrincipal ?? room.id}
          name={conversationAgent ? assistantName : room.name}
          starters={assistantEligible && composer?.ready ? chat.starters.map(s => ({ ...s, onPick: () => composer.edit(s.text) })) : undefined}
        />
      )
    }

    return <p className="self-center justify-self-center text-(--atum-ink-muted)">{copy.empty}</p>
  }, [
    assistantEligible, assistantName, channelBotName, chat.starters, companyAI, companyChannel, composer,
    conversationAgent, copy.empty, firstRunHere, firstRunSkippedHere, founderRoomHere, notesCopy.personalNotes,
    notesSelfKnownRoom, room, snapshot.agents?.length, teamAccountKey
  ])

  const timelineLoadingIndicator = useMemo(
    () =>
      room && showLoadingIndicator ? (
        <ConversationLoadingIndicator
          assistantName={assistantName} companyAI={companyAI} companyPresentation={companyPresentation} conversationAgent={conversationAgent}
          firstLearningProgress={firstLearningProgress} firstRunHere={firstRunHere} onCloseVideoConsent={videoConsentAsk.close}
          onWatchDesk={onWatchDesk} people={people} privateCosName={privateCosName} room={room} showTypingSenders={showTypingSenders}
          snapshot={snapshot} videoConsentBridge={videoConsentBridge} videoConsentOpen={videoConsentAsk.asking}
          welcomePending={welcomePending} workingLine={workingLine}
        />
      ) : undefined,
    [
      assistantName, companyAI, companyPresentation, conversationAgent, firstLearningProgress, firstRunHere,
      onWatchDesk, people, privateCosName, room, showLoadingIndicator, showTypingSenders, snapshot,
      videoConsentAsk.asking, videoConsentAsk.close, videoConsentBridge, welcomePending, workingLine
    ]
  )

  const sendGreeting = useCallback((body: string) => {
    const guard = latestGreetingGuard.current
    const targetRoomId = room?.id

    if (!targetRoomId || guard.view.roomId !== targetRoomId) { return Promise.reject(new Error('matrix_not_ready')) }
    const send = () => runMatrixCommand({ kind: 'send', roomId: targetRoomId, body })

    if (!guard.requiresCheck()) { return send() }

    return guard.check().then(async outcome => { if (outcome !== 'release') { guard.dismiss(); throw new Error('matrix_not_ready') }

 return send() })
  }, [room?.id])

  const timelineLeading = useMemo(() => {
    if (!room) { return undefined }

    if (firstRunHere || firstRunSkippedHere) {
      return (
        <Suspense fallback={null}>
          <LazyMatrixFirstRun
            card={{
              assistantName, greeting: greetingReply?.body, greetingPending: welcomePending,
              resendGreeting: welcomeSeed ? () => sendFirstRunGreeting(room.id, welcomeSeed, sendGreeting, true) : undefined,
              roomId: room.id, skipped: firstRunSkippedHere, snapshot
            }}
            key={`${snapshot.identity?.userId ?? ''}:${snapshot.identity?.deviceId ?? ''}:${room.id}`}
          />
        </Suspense>
      )
    }

    if (companyChannel && snapshot.historyStart && snapshot.roomId === room.id) {
      return <Suspense fallback={null}><LazyChannelIntroFor accountKey={teamAccountKey} room={room} /></Suspense>
    }

    if (room.companyPrivateCos && isCompanyPrivateCosClaim(room) && snapshot.historyStart && snapshot.roomId === room.id) {
      return <Suspense fallback={null}><LazyCompanyBotDmIntro accountKey={teamAccountKey} companyId={room.companyPrivateCos.companyId} /></Suspense>
    }

    if (defaultAssistantChat && snapshot.historyStart && snapshot.roomId === room.id && !snapshot.firstRunGreetingReplyId && firstRunConnectionsFacts) {
      return <Suspense fallback={null}><LazyMatrixFirstRun connections={firstRunConnectionsFacts} /></Suspense>
    }

    return undefined
  }, [
    assistantName, companyChannel, defaultAssistantChat, firstRunConnectionsFacts, firstRunHere, firstRunSkippedHere,
    greetingReply?.body, room, sendGreeting, snapshot, teamAccountKey, welcomePending, welcomeSeed
  ])

  if (!room) { return <EmptyState className="m-auto p-8" description={copy.noRoomHelp} title={copy.noRoom} /> }

  const channelArchived = channelFacts.archived
  const startGreeting = !greetingStarted && dialogueMessages.length === 0
  const greetingWaitingFor = window.atumMatrix.work ? 'cloud-plan' : 'nothing'
  const firstRunAskOpenHere = Boolean((firstRunHere || (defaultAssistantChat && snapshot.firstRunGreetingReplyId)) && (snapshot.firstRunOpen === true || firstRunAsk.phase !== 'ask') && firstRunAskOpen(firstRunAsk))
  const firstRunNoticesHeld = firstRunHoldsNotices({ firstRunHere, listOpen: firstRunListOpen, askOpen: firstRunAskOpenHere })
  const localAssistant = Boolean(room.assistant && !cloudAgent && snapshot.assistantPath !== 'server' && snapshot.readiness)
  const companyConversation = isCompanyConversationRoom(room)
  const sidePanelOpen = Boolean(threadView || pinsOpen)

  return (
    <div className={`relative flex min-h-0 flex-1 flex-col ${sidePanelOpen && !compact ? ATUM_RIGHT_CARD_RESERVE : ''}`} data-pet-stage data-team-space-layout={teamSpaceLayout || undefined}>
      {forwarding.dialog}
      <ComposerDropOverlay active={chatDrop.active} className={sidePanelOpen && !compact ? ATUM_RIGHT_CARD_RESERVE_END : undefined} />
      <div className="contents" data-matrix-drop-zone="chat" inert={(compact && sidePanelOpen) || undefined} {...chatDrop.handlers}>
        {cloudAgent && <MatrixCloudAccessBand agent={cloudAgent} />}
        <LinkedDocumentNotice room={room} snapshot={snapshot} />
        {cloudAgent && (
          <ConversationNoReplyBanner
            agentPrincipal={cloudAgent.principal} assistantName={assistantName} locale={locale}
            message={googleWriteWaiting ? null : unansweredMessage} onResend={composer?.ready ? resendFromBanner : undefined}
            readStatus={window.atumMatrix.cloudAgent ? readServiceStatus : undefined} room={room} snapshot={snapshot}
          />
        )}
        {room.membership !== 'join' && <ConversationMembership onPartialFailure={fail} room={room} snapshot={snapshot} />}
        {room.membership === 'join' && !notesSelfKnownRoom && (room.successor || room.predecessor) && <RoomUpgradeBand key={room.id} room={room} snapshot={snapshot} />}
        {snapshot.agentRoster?.state === 'ready' && room.assistant && room.membership === 'join' && !assistantEligible && <NoticeBand tone="notice">{t.matrixShell.assistantHistoryOnly}</NoticeBand>}
        {room.assistant && snapshot.domainEnabled && snapshot.linkedDocument && usableAgentRoom(room) && <DocumentLink key={room.id} onPreview={onPreview} snapshot={snapshot} statusOnly />}
        {snapshot.agentRoster?.state === 'ready' && localAssistant && (
          <MatrixLaunchNotice cloudOnly={cloudOnly} fail={fail} name={assistantName} onBackToAtum={onBackToAtum} onOwnModel={onOwnModel} onPlanSignIn={onPlanSignIn} snapshot={snapshot} />
        )}
        {room.assistant && !localAssistant && (
          <>
            {snapshot.hermes === 'unconfigured' && <NoticeBand tone="notice">{matrixActionCopy[locale].hermesUnconfigured}</NoticeBand>}
            {snapshot.hermes === 'invalid' && <NoticeBand tone="failure">{matrixActionCopy[locale].hermesInvalid}</NoticeBand>}
            {snapshot.hermes === 'unavailable' && <NoticeBand tone="notice">{matrixActionCopy[locale].hermesUnavailable}</NoticeBand>}
          </>
        )}
        <ConversationActions.Provider value={conversationActionsValue}>
          <div className="relative min-h-0 flex-1" data-matrix-channel-transcript ref={followTranscriptEnd}>
            {snapshot.historyFocused && (
              <Button className="absolute top-2 right-4 z-10" onClick={() => void runMatrixCommand({ kind: 'select', roomId: room.id }).catch(fail)} size="sm" variant="outline">{rosterSearchCopy.latest}</Button>
            )}
            {welcomeSeed && startGreeting && <FirstRunGreetingSender enrollmentPending={snapshot.firstRunWorkPending === true} roomId={room.id} seed={welcomeSeed} send={sendGreeting} waitingFor={greetingWaitingFor} />}
            {appHistory.loading && appHistory.entries.length === 0 && <p className="px-4 py-2 text-xs text-(--atum-ink-muted)" role="status">{appCopy.loading}</p>}
            {appHistory.ready && appHistory.error !== null && (
              <NoticeBand className="mx-4 mt-2" role="status" tone="notice">{appCopy.historyUnavailable}<Button onClick={() => void appHistory.retry()} size="sm" variant="text">{appCopy.retry}</Button></NoticeBand>
            )}
            <MatrixVirtualTimeline
              clampToComposer={false} dockClearance
              emptyPlaceholder={timelineEmptyPlaceholder}
              hasEarlierAppHistory={Boolean(appHistory.hasMore && appHistory.nextCursor)}
              items={transcriptMessages}
              leading={timelineLeading}
              loadEarlier={loadEarlier}
              loadingIndicator={timelineLoadingIndicator}
              mountMessageId={!room.assistant && !room.appBot ? firstUnreadId : undefined}
              renderItem={renderMatrixTranscriptRow}
              revealMessageId={historyReveal?.roomId === room.id && !historyReveal.threadRootId && (!historyReveal.owner || historyReveal.accountKey === accountKey) ? historyReveal.eventId : undefined}
              sessionKey={room.id}
            />
          </div>
        </ConversationActions.Provider>
        <ComposerDock className={sidePanelOpen && !compact ? ATUM_RIGHT_CARD_RESERVE_END : undefined}>
          {!companyChannel && !companyConversation && !notesSelfKnownRoom && screenPrompt && (
            <div className="mx-auto flex w-full max-w-(--composer-width) items-center gap-(--ak-s2) rounded-(--ak-r-lg) border border-(--ak-line) bg-(--ak-fill-quiet) px-(--ak-s3) py-(--ak-s2)" data-matrix-agent-screen-prompt="waiting" role="status">
              <span aria-hidden className="ak-dot atum-screen-dot" data-waiting />
              <span className="min-w-0 flex-1 truncate [font:var(--ak-t-callout)] font-medium text-(--ak-ink)">{agentScreenPromptCopy(locale).agentWaiting(assistantName)}</span>
              <button className="ak-btn ak-btn--sm ak-btn--primary shrink-0" data-matrix-agent-screen-prompt-action onClick={screenPrompt.onTakeControl} type="button">{agentScreenPromptCopy(locale).takeOver}</button>
            </div>
          )}
          {defaultAssistantChat && room.membership === 'join' && Boolean(snapshot.checkIns) && (
            <Suspense fallback={null}>
              <LazyMatrixCheckInsNotice
                introReady={!blocked && !firstRunNoticesHeld && !firstRunSkippedHere && snapshot.roomId === room.id && snapshot.messages.some(m => !m.own && m.sender === snapshot.assistant?.userId)}
                onOpenSettings={onCheckInSettings} snapshot={snapshot}
              />
            </Suspense>
          )}
          {room.membership === 'join' && (
            <>
              {!channelArchived && snapshot.canSend === false && <NoticeBand tone="notice">{conversationCopy.cannotSend}</NoticeBand>}
              {(defaultAssistantChat || firstRunHere) && snapshot.firstRun === 'blocked' && (
                <Suspense fallback={null}><LazyMatrixFirstRun recovery={{ snapshot }} /></Suspense>
              )}
              {(room.assistant || cloudAgent) && (
                <Suspense fallback={null}>
                  <LazyMatrixGoogleWriteProposals activity={snapshot.messages.at(-1)?.id} key={room.id} onWaiting={setGoogleWriteWaiting} roomId={room.id} />
                </Suspense>
              )}
              {room.assistant && !firstRunNoticesHeld && snapshot.identity && window.atumMatrix?.agentSources && (
                <Suspense fallback={null}>
                  <LazyMatrixMacSourcesNotice scope={`${snapshot.identity.userId}:${snapshot.identity.deviceId}`} />
                </Suspense>
              )}
              {workConsentAsk.asking && workConsentAsk.ask && (
                <Suspense fallback={null}>
                  <LazyWorkConsentCard ask={workConsentAsk.ask} error={workConsentAsk.error} onAllow={() => void workConsentAsk.allow()} onDismiss={workConsentAsk.dismiss} phase={workConsentAsk.phase} />
                </Suspense>
              )}
              <MatrixComposerSliceHost
                assistantName={assistantName} bind={setComposer} blocked={blocked} cloudOnly={cloudOnly} draftTarget={composerDraftTarget}
                fail={fail} fallbackRoom={room} key={`${snapshot.identity?.userId ?? ''}:${snapshot.identity?.deviceId ?? ''}:${room.id}`}
                onAppAction={onAppAction} onBotOutcome={recordAppBotOutcome} onModelSettings={onModelSettings} onSent={onSent}
                onStopDismissed={setDismissedStopEvents} onSubscriptions={onSubscriptions}
              />
            </>
          )}
        </ComposerDock>
      </div>
      {showThreads && threadView && (
        <MatrixThreadPanel assistantName={assistantName} blocked={blocked} cloudOnly={cloudOnly} compact={compact} fail={fail} onChange={onThreadViewChange} onClose={onCloseThreads} onSubscriptions={onSubscriptions} room={room} snapshot={snapshot} view={threadView} />
      )}
      {snapshot.pinnedMessages && pinsOpen && (
        <Suspense fallback={null}>
          <LazyPinnedMessagesPanel
            compact={compact}
            nameOf={userId => (userId === snapshot.identity?.userId ? t.dm.you : snapshot.members?.find(m => m.userId === userId)?.name ?? userId)}
            onClose={onClosePins}
            onJump={(eventId, threadRootId) => {
              if (threadRootId) { onThreadViewChange({ roomId: room.id, filter: threadView?.filter ?? 'recent', rootId: threadRootId }) }
              else if (threadView) { onCloseThreads() }

              onClosePins()
              revealMatrixHistoryMessage(room.id, eventId, 'pinned', threadRootId, accountKey)
            }}
            pinned={snapshot.pinnedMessages}
          />
        </Suspense>
      )}
    </div>
  )
})

function ConversationHeaderActions({
  appearance, currentLook, fail, lookPickerRequest, onLookPreview, onPins, search, onThreads, pinsOpen, threadsOpen, snapshot
}: {
  appearance: 'light' | 'dark'; currentLook: LookRoomAccountData; fail(cause?: unknown): void
  lookPickerRequest?: number; onLookPreview(look: LookRoomAccountData): void; onPins?: () => void
  search?: ReactNode; onThreads?: () => void; pinsOpen?: boolean; threadsOpen?: boolean; snapshot: MatrixSnapshot
}) {
  const { locale, t } = useI18n()
  const chat = useChatCopy()
  const threadCopy = matrixThreadCopy(locale)
  const room = snapshot.rooms.find(v => v.id === snapshot.roomId)
  const callExperience = useCallExperience()
  const [members, setMembers] = useState(false)
  const [membersMounted, setMembersMounted] = useState(false)
  const openMembers = () => { setMembersMounted(true); setMembers(true) }
  const [lookPicker, setLookPicker] = useState(false)
  const [lookPickerMounted, setLookPickerMounted] = useState(false)
  const handledLookRequest = useRef(lookPickerRequest)
  useEffect(() => {
    if (lookPicker) {
      setLookPickerMounted(true)
    }
  }, [lookPicker])
  useEffect(() => {
    if (lookPickerRequest !== undefined && lookPickerRequest !== handledLookRequest.current) {
      handledLookRequest.current = lookPickerRequest
      setLookPicker(true)
    }
  }, [lookPickerRequest])

  const accountKey = teamSpaceAccountKey(snapshot.identity)
  useEffect(() => {
    setMembers(false)
    setMembersMounted(false)
  }, [accountKey, room?.id])
  const roomChannel = useCompanyChannelFacts(accountKey, room).channel

  if (!room || room.membership !== 'join') { return null }

  if (matrixNotesSelfRoom(snapshot.notesSelf, room.id)) { return <>{search}</> }

  const eligible = Boolean(room.assistant && isAssistantRoom(room, snapshot.identity?.userId, snapshot.assistant?.userId))
  const convertedChannel = Boolean(roomChannel) && isCompanyConversationRoom(room)
  const companyChannel = isCompanyRoom(room) || convertedChannel
  const companyConversation = isCompanyConversationRoom(room) && !convertedChannel
  const privateCos = isCompanyPrivateCosClaim(room)
  const group = !room.assistant && !room.direct && !companyChannel && !companyConversation && !privateCos
  const title = matrixChatTitle(room, { locale, untitled: t.atum.roster.untitledChat, chatOn: chat.chatOn })
  const hasUnreadThreads = (snapshot.threads ?? []).some(th => th.unread)

  return (
    <>
      {!companyChannel && search}
      {callExperience && !room.assistant && !companyChannel && !companyConversation && !privateCos && (
        <Suspense fallback={null}>
          <LazyCallHeaderControls roomId={room.id} />
        </Suspense>
      )}
      {eligible && chatMemoryBridgeAvailable() && (
        <Suspense fallback={null}>
          <LazyChatMemoryHeaderControl roomId={room.id} />
        </Suspense>
      )}
      {onPins && ((snapshot.pinnedMessages?.entries.length ?? 0) > 0 || pinsOpen) && (
        <PinnedMessagesButton count={snapshot.pinnedMessages?.entries.length ?? 0} onClick={onPins} open={Boolean(pinsOpen)} />
      )}
      {onThreads && (threadsOpen || hasUnreadThreads) && (
        <Tip label={threadsOpen ? threadCopy.closeThreads : threadCopy.openThreads}>
          <button aria-expanded={threadsOpen} aria-label={threadsOpen ? threadCopy.closeThreads : threadCopy.openThreads} className="atum-icon-btn relative size-7" data-matrix-threads-button onClick={onThreads} type="button">
            <Messages aria-hidden className="size-4" />
            {hasUnreadThreads && <span aria-label={threadCopy.unread} className="absolute top-0 right-0 size-2 rounded-full bg-(--atum-accent)" />}
          </button>
        </Tip>
      )}
      {!companyChannel && !privateCos && groupAssistantRecipients(room, snapshot).length > 0 && (
        <Suspense fallback={null}>
          <LazyGroupRoomSettings room={room} snapshot={snapshot} />
        </Suspense>
      )}
      {companyChannel && (
        <Suspense fallback={null}>
          <LazyMatrixCompanyMembersButton snapshot={snapshot} />
        </Suspense>
      )}
      {companyChannel && search}
      {group && <MatrixMembersButton onOpen={openMembers} snapshot={snapshot} />}
      {group && (membersMounted || members) && (
        <Suspense fallback={null}>
          <LazyMatrixMembers onOpenChange={setMembers} open={members} room={room} snapshot={snapshot} />
        </Suspense>
      )}
      {companyChannel ? (
        <Suspense fallback={null}>
          <LazyMatrixCompanyChannelMenu fail={fail} onBackground={() => setLookPicker(true)} onThreads={onThreads} room={room} snapshot={snapshot} title={title} />
        </Suspense>
      ) : companyConversation ? (
        <ConversationMenu accountKey={accountKey} fail={fail} onBackground={() => setLookPicker(true)} room={room} />
      ) : privateCos ? (
        <Suspense fallback={null}>
          <LazyPrivateCosMenu fail={fail} onBackground={() => setLookPicker(true)} room={room} />
        </Suspense>
      ) : (
        <MatrixChatMenu
          fail={fail} onBackground={() => setLookPicker(true)} onMembers={group ? openMembers : undefined}
          room={room} snapshot={snapshot} title={title}
        />
      )}
      {lookPickerMounted && (
        <Suspense fallback={null}>
          <LazyChatLookPicker appearance={appearance} current={currentLook} onOpenChange={setLookPicker} onPreview={onLookPreview} open={lookPicker} room={room} snapshot={snapshot} />
        </Suspense>
      )}
    </>
  )
}

function useWindowFacts() {
  const [facts, setFacts] = useState(initialWindowFacts)
  useEffect(() => {
    let live = true
    const unsubscribe = window.atumMatrix.subscribeWindow(v => { if (live) { setFacts(v) } })
    void window.atumMatrix.windowFacts().then(v => { if (live) { setFacts(v) } }).catch(() => {})

    return () => { live = false; unsubscribe() }
  }, [])

  return facts
}

function useResizeFlag(compute: () => boolean): boolean {
  const [value, setValue] = useState(compute)
  useEffect(() => {
    const update = () => setValue(compute())
    update()
    window.addEventListener('resize', update)

    return () => window.removeEventListener('resize', update)
  }, [compute])

  return value
}

function useAppPanelCramped(active: boolean, sidebarShowing: boolean) {
  const compute = useCallback(
    () => active && appPanelCramped(window.innerWidth - ATUM_DESTINATION_RAIL_WIDTH - (sidebarShowing ? ATUM_ROSTER_WIDTH : 0)),
    [active, sidebarShowing]
  )

  const cramped = useResizeFlag(compute)

  return active && cramped
}

const isCompactViewport = () => window.innerWidth < ATUM_COMPACT_BREAKPOINT_PX
const useCompact = () => useResizeFlag(isCompactViewport)

function MatrixAuthGate({ error, fail, clearError, snapshot }: { error: boolean; fail: () => void; clearError: () => void; snapshot: MatrixSnapshot }) {
  const { locale } = useI18n()
  const [attempted, setAttempted] = useState(false)

  if (matrixAccountUnavailable(snapshot)) {
    return (
      <Suspense fallback={<div className="atum-shell-boot-surface" />}>
        <LazyMatrixAccountUnavailable onRetry={() => { clearError();

 return window.atumMatrix.retry().catch(fail) }} onSignOut={() => window.atumMatrix.signOut().catch(fail)} snapshot={snapshot} />
      </Suspense>
    )
  }

  return (
    <Suspense fallback={<div className="atum-shell-boot-surface" />}>
      <LazyMatrixSignIn
        attempted={attempted} browser={snapshot.signInBrowser} cleanupRequired={snapshot.agentCleanupRequired}
        email={snapshot.signInMethods?.email} error={snapshot.error} failed={error}
        onCancel={() => { setAttempted(false); void window.atumMatrix.cancelSignIn().catch(fail) }}
        onSignIn={method => {
          clearError(); setAttempted(true)
          const language = firstSignInLanguage(locale)
          void (language ? window.atumMatrix.signIn(method, language) : window.atumMatrix.signIn(method)).catch(fail)
        }}
        returned={snapshot.signInReturned} state={snapshot.state}
      />
    </Suspense>
  )
}

interface CreatedAssistantRoom { ownerId: string; agentId: string; roomId: string }

const MatrixRoster = memo(function MatrixRoster({
  assistantOpening, cloudOnly, compact, createdAssistantRoomId, facts, fail, onAssistantOpeningChange, onCloseDrawer,
  onCreatedAssistantRoomIdChange, onConversationCreated, onAppInfo, onEditAgent, onNavigate, onOpenDiscover,
  onOpenSettings, onSearchThread, onToggle, newMessageRef, openRef, personalContactsActive = true, snapshot, titleBarAction
}: {
  assistantOpening: string | null; cloudOnly: boolean; compact: boolean; createdAssistantRoomId: CreatedAssistantRoom | null
  facts: MatrixWindowFacts; fail: (cause?: unknown, source?: MatrixWindowFailureSource) => void
  onAssistantOpeningChange(value: string | null): void; onCloseDrawer(): void; onCreatedAssistantRoomIdChange(value: CreatedAssistantRoom | null): void
  onConversationCreated(): void; onAppInfo?(app: AppDescriptor): void; onEditAgent?(agent: MatrixAgentView, focus?: 'name'): void
  onNavigate(): void; onOpenDiscover?(): void; onOpenSettings?(): void; onSearchThread(roomId: string, threadRootId: string): void
  onToggle: () => void; openRef?: MutableRefObject<((fresh?: boolean, agentId?: string, roomId?: string) => Promise<void>) | null>
  newMessageRef?: MutableRefObject<(() => void) | null>; personalContactsActive?: boolean; snapshot: MatrixSnapshot; titleBarAction?: ReactNode
}) {
  const snapshotStore = useMatrixSnapshotStore()
  const copy = useMatrixCopy()
  const { locale, t } = useI18n()
  const [query, setQuery] = useState('')
  const [searchScope, setSearchScope] = useState<MatrixRosterSearchScope>('plain')
  const searchCopy = useRosterSearchCopy()
  const rosterFilters = useMemo(() => availableMatrixRosterFilters(projectMatrixRoster(snapshot), snapshot.identity?.userId), [snapshot])
  const savedRosterFilters = useStore($matrixRosterFilterByAccount)
  const appFaceUsers = useStore($matrixAppFaceUsers)
  const rosterFilter = effectiveMatrixRosterFilter(matrixRememberedRosterFilter(snapshot.identity?.userId, savedRosterFilters), rosterFilters)
  const knownHandles = useMatrixHandles(snapshot.identity?.userId)
  const [creating, setCreating] = useState<MatrixRosterCreation | null>(null)
  const createCopy = useRosterCreateButtonCopy()
  const { openApp, openingApp } = useOpenApp(snapshot, locale, fail)
  const primary = snapshot.agents?.find(a => a.isDefault)
  const localSetupRequired = snapshot.agentRoster?.state === 'ready' && (!primary || matrixAgentNeedsLocalSetup(primary, cloudOnly))
  const { activeSearch, companyNames, coverage, files, globalPeople, globalSearching, hits, matchingChats, resetSearch, searchableRooms, visibleHit } = useRosterSearch(snapshot, query, searchScope)

  const changeSearchScope = (scope: MatrixRosterSearchScope) => { if (scope !== searchScope) { resetSearch(scope); setSearchScope(scope); setQuery('') } }

  const clearQuery = () => { resetSearch(searchScope); setQuery('') }
  const eligibleRooms = snapshot.rooms.filter(r => isAssistantRoom(r, snapshot.identity?.userId, snapshot.assistant?.userId))
  const assistantRoom = rosterConversationRoom(eligibleRooms, snapshot.roomId, resolveProjectedConversation(eligibleRooms, snapshot.identity?.userId, snapshot.assistant?.userId).main)

  const openAssistantRef = useRef<() => Promise<void>>(async () => {})
  const landed = useRef(false)
  const sawStartup = useRef(false)
  const gating = matrixStartupBlocking(snapshot)
  const assistantStarting = snapshot.readiness?.phase === 'starting' || snapshot.readiness?.phase === 'blocked'

  if (snapshot.startup || gating || assistantStarting) { sawStartup.current = true }

  const closeDrawer = () => { if (compact) { onCloseDrawer() } }

  const leaveRoster = () => { onNavigate(); closeDrawer() }

  const openGlobalPerson = async (userId: string) => {
    const existing = directRoomWith(snapshot, userId)
    const roomId = existing?.id ?? await runMatrixCommand({ kind: 'create', name: '', invite: [userId], direct: true })

    if (typeof roomId !== 'string' || !roomId) { throw new Error('matrix_direct_room_missing') }
    await runMatrixCommand({ kind: 'select', roomId })
    leaveRoster()
  }

  const openGlobalEvent = async (result: MatrixRosterHit) => {
    const room = searchableRooms.get(result.roomId)

    if (!room || !visibleHit(result) || !snapshot.identity) { throw new Error('matrix_roster_search_result_unavailable') }

    if ('companyId' in result) {
      const opened = await window.atumMatrix.companies?.open?.({
        companyId: result.companyId, channelId: result.channelId, roomId: result.roomId, eventId: result.eventId,
        ...(result.threadRootId ? { threadRootId: result.threadRootId } : {})
      })

      if (!opened?.ok) { throw new Error('matrix_company_search_unavailable') }
    }

    const isFile = 'file' in result && result.file

    const threadRootId = isFile
      ? (isTeamSpaceRoom(room) ? result.threadRootId : undefined)
      : await runMatrixCommand({ kind: 'selectSearchEvent', scope: searchScope, roomId: result.roomId, eventId: result.eventId, threadRootId: result.threadRootId })

    const targetThread = typeof threadRootId === 'string' ? threadRootId : undefined

    if (targetThread) { onSearchThread(result.roomId, targetThread) }
    revealMatrixHistoryMessage(result.roomId, result.eventId, isFile ? 'company' : 'roster', targetThread, teamSpaceAccountKey(snapshot.identity))
    clearQuery(); leaveRoster()
  }

  const openAssistant = async (fresh = false, agentId?: string, preferredRoomId?: string) => {
    agentId = assistantTarget(snapshot, agentId, preferredRoomId)

    if (!agentId || !snapshot.identity || assistantOpening) { return }
    leaveRoster()
    onAssistantOpeningChange(agentId)
    let failureSource: MatrixWindowFailureSource = 'command.select'

    try {
      const agent = snapshot.agents?.find(v => v.userId === agentId)
      const connectsHere = agent?.answering !== 'cloud' || agent.macRole === 'answering'
      const agentRooms = snapshot.rooms.filter(r => isAssistantRoom(r, snapshot.identity?.userId, agentId))
      const agentResolution = resolveProjectedConversation(agentRooms, snapshot.identity.userId, agentId)
      const agentRoom = rosterConversationRoom(agentRooms, snapshot.roomId, agentResolution.main)
      const pendingRoomId = createdAssistantRoomId?.ownerId === snapshot.identity.userId && createdAssistantRoomId.agentId === agentId ? createdAssistantRoomId.roomId : null
      const preferred = agentRooms.find(r => r.id === preferredRoomId)?.id
      const signupRoom = !fresh && agent?.isDefault && !connectsHere ? matrixManagedFirstRunRoom(snapshot) : undefined
      const existingRoomId = fresh && agentResolution.source === 'legacy' ? undefined : (preferred ?? signupRoom ?? pendingRoomId ?? agentRoom?.id)

      if (existingRoomId) {
        await runMatrixCommand({ kind: 'select', roomId: existingRoomId })

        if (connectsHere) { void window.atumMatrix.connectHermes(existingRoomId).catch(error => reportMatrixWindowFailure('connectHermes', error, snapshot.state !== 'offline')) }
      } else {
        failureSource = 'command.create'
        const roomId = await runMatrixCommand({ kind: 'create', name: '', invite: [agentId], direct: true })

        if (typeof roomId !== 'string' || !roomId) { throw new Error('matrix_assistant_room_missing') }
        onCreatedAssistantRoomIdChange({ ownerId: snapshot.identity.userId, agentId, roomId })

        if (connectsHere) { failureSource = 'connectHermes'; await window.atumMatrix.connectHermes(roomId) }
      }

      onCreatedAssistantRoomIdChange(null)
    } catch (error) {
      fail(error, failureSource)
    } finally {
      onAssistantOpeningChange(null)
    }
  }

  openAssistantRef.current = () => openAssistant()

  if (openRef) { openRef.current = openAssistant }

  if (newMessageRef) { newMessageRef.current = () => setCreating({ kind: 'start' }) }

  const assistantRoomId = assistantRoom?.id
  const placed = Boolean(snapshot.roomId || snapshot.destination)
  useEffect(() => {
    if (landed.current || !sawStartup.current || snapshot.state !== 'ready' || gating || (!snapshot.assistant && primary?.answering !== 'cloud')) { return }

    if (placed) { landed.current = true;

 return }

    if (compact || matrixManagedFirstRunRoom(snapshot) !== undefined || matrixChatRoomToOpen(snapshot) === null) { return }
    const lastChat = matrixRememberedChat(snapshot)

    if (lastChat) { landed.current = true; void runMatrixCommand({ kind: 'select', roomId: lastChat }).catch(() => {});

 return }

    if (primary?.answering === 'cloud' && primary.macRole !== 'answering' && primary.managedSignupRoomId !== undefined &&
      snapshot.firstRunMarker === 'unseen' && (snapshot.firstRunWelcome === 'unseen' || snapshot.firstRunWelcome === 'open') &&
      !snapshot.rooms.some(r => r.id === primary.managedSignupRoomId && isAssistantRoom(r, snapshot.identity?.userId, primary.userId))) { return }

    if (snapshot.startup || assistantStarting) {
      if (assistantRoomId) { landed.current = true; void runMatrixCommand({ kind: 'select', roomId: assistantRoomId }).catch(() => {}) }

      return
    }

    landed.current = true
    void openAssistantRef.current()
  }, [assistantRoomId, assistantStarting, compact, gating, placed, primary, snapshot, snapshot.assistant, snapshot.startup, snapshot.state])

  const canAddContacts = Boolean(snapshot.domainEnabled && window.atumMatrix?.aliases)

  return (
    <aside className="atum-sidebar relative flex h-full w-(--atum-l-roster) shrink-0 flex-col overflow-hidden [-webkit-app-region:no-drag]" data-atum-drawer={compact ? 'true' : undefined} data-atum-roster>
      <div className="flex h-(--atum-l-header) shrink-0 items-center px-3 [-webkit-app-region:drag]" data-atum-roster-header>
        <AtumWindowControlsSurface onToggleSidebar={onToggle} reserveLights={!facts.isFullscreen && Boolean(facts.windowButtonPosition)} sidebarLabel={t.atum.chat.closeSidebar} />
        <span className="flex-1" />
        {titleBarAction}
      </div>
      <MatrixPanelSearchRow data-atum-search-actions>
        <MatrixPanelSearch
          label={t.atum.roster.search} onValueChange={setQuery}
          placeholder={searchScope === 'device' ? searchCopy.privatePlaceholder : t.atum.roster.searchPlaceholder}
          searchFilter={
            <MatrixRosterFilterButton
              available={rosterFilters} onSearchScopeChange={changeSearchScope}
              onValueChange={filter => { if (snapshot.identity?.userId) { rememberMatrixRosterFilter(snapshot.identity.userId, filter) } }}
              searchScope={searchScope} value={rosterFilter}
            />
          }
          value={query}
        />
        <MatrixStartChatButton canFindPeople={canAddContacts} disabled={snapshot.state !== 'ready'} onCreate={kind => setCreating({ kind })} />
      </MatrixPanelSearchRow>
      {creating !== null && (
        <Suspense fallback={null}>
          <LazyMatrixRosterCreate
            creating={creating} onConversationCreated={onConversationCreated} onCreatingChange={setCreating}
            openAgentChat={agent => void openAssistant(false, agent.userId)}
            openApp={app => { leaveRoster(); openApp(app) }}
            openAssistant={() => void openAssistant(false)}
            selectRoom={roomId => { leaveRoster(); void runMatrixCommand({ kind: 'select', roomId }).catch(fail) }}
            snapshot={snapshot}
          />
        </Suspense>
      )}
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
        {(activeSearch || searchScope === 'device') && (
          <div className="grid gap-1 pb-2" data-matrix-global-search-results>
            {globalSearching && <p className="px-2 py-1 text-xs text-(--atum-ink-muted)" role="status">{t.atum.roster.searching}</p>}
            <MatrixRosterMessageResults companyNames={companyNames} hits={hits} onOpen={hit => void openGlobalEvent(hit).catch(fail)} query={query.trim()} rooms={searchableRooms} scope={searchScope} />
            {globalPeople.length > 0 && (
              <section aria-label={t.atum.roster.people}>
                <h3 className="ak-section px-2 pt-2">{t.atum.roster.people}</h3>
                {globalPeople.map(person => (
                  <button aria-label={person.name} className="atum-row flex min-h-11 w-full items-center gap-2.5 px-2 py-1 text-left" key={person.userId} onClick={() => void openGlobalPerson(person.userId).catch(fail)} type="button">
                    <AtumAssistantAvatar className="size-(--atum-avatar-md) rounded-full text-xs" face={matrixAvatarFace(person.userId, appFaceUsers)} id={person.userId} name={person.name} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-(length:--atum-t-control) text-(--atum-ink)">{person.name}</span>
                      <PersonHandleLine handle={person.handle ?? knownHandles[person.userId]} name={person.name} />
                    </span>
                  </button>
                ))}
              </section>
            )}
            {matchingChats.length > 0 && (
              <section aria-label={t.atum.roster.channels}>
                <h3 className="ak-section px-2 pt-2">{t.atum.roster.channels}</h3>
                {matchingChats.map(channel => (
                  <button className="atum-row flex min-h-10 w-full items-center gap-2.5 px-2 text-left" key={channel.id} onClick={() => { void runMatrixCommand({ kind: 'select', roomId: channel.id }).then(leaveRoster, fail) }} type="button">
                    <AtumAssistantAvatar className="size-5 rounded-full text-[9px]" id={channel.id} name={channel.name} />
                    <span className="truncate text-(--atum-ink)">{channel.title || channel.name}</span>
                  </button>
                ))}
              </section>
            )}
            {files.length > 0 && (
              <section aria-label={t.atum.roster.files}>
                <h3 className="ak-section px-2 pt-2">{t.atum.roster.files}</h3>
                {files.map(res => (
                  <button className="atum-row flex min-h-11 w-full items-start gap-2.5 px-2 py-1.5 text-left" key={res.eventId} onClick={() => void openGlobalEvent(res).catch(fail)} type="button">
                    <Files className="mt-0.5 size-4 text-(--atum-ink-muted)" />
                    <span className="min-w-0">
                      <span className="block truncate text-xs text-(--atum-ink-muted)">{res.channelName}</span>
                      <span className="line-clamp-2 block text-sm text-(--atum-ink)">{res.file?.name ?? res.snippet}</span>
                    </span>
                  </button>
                ))}
              </section>
            )}
            {searchScope === 'device' && activeSearch && snapshot.state === 'ready' && !globalSearching && !hits.length && (
              <EmptyState className="min-h-32 px-3 text-(--atum-ink)" description={t.atum.roster.emptySearchHint} title={t.atum.roster.emptySearch} />
            )}
          </div>
        )}
        {!activeSearch && localSetupRequired && (!snapshot.assistant || snapshot.assistantSetup === 'failed' || snapshot.assistantSetup === 'action_required') &&
          snapshot.domainEnabled && snapshot.state === 'ready' && <AssistantSetupCard state={snapshot.assistantSetup} />}
        {(searchScope === 'plain' || !activeSearch) && (
          <MatrixRosterConversations
            agentActions={matrixCanCreateAssistant(snapshot) ? <NewAssistantButton disabled={snapshot.state !== 'ready'} onClick={() => setCreating({ kind: 'assistant' })} /> : undefined}
            assistantOpening={Boolean(assistantOpening)} cloudOnly={cloudOnly}
            externalResultCount={hits.length + files.length + globalPeople.length + matchingChats.length}
            externalSearching={globalSearching} fail={fail} filter={rosterFilter} onAppInfo={onAppInfo}
            onCacheRoster={window.atumMatrix?.cacheRoster ? rows => window.atumMatrix.cacheRoster!(rows).then((res): MatrixCacheRosterResult => ({ saved: Boolean(res && typeof res === 'object' && res.saved === true) })) : undefined}
            onEditAgent={onEditAgent} onOpen={leaveRoster} onOpenApp={app => { leaveRoster(); openApp(app) }}
            openAgentChat={agent => openAssistant(false, agent.userId)} openAssistant={(fresh, roomId) => openAssistant(fresh, undefined, roomId)}
            openingApp={openingApp} query={searchScope === 'plain' ? query : ''} snapshot={snapshot}
          >
            {onOpenDiscover && <DiscoverRosterButton onClick={() => { closeDrawer(); onOpenDiscover() }} />}
          </MatrixRosterConversations>
        )}
        {activeSearch && !globalSearching && <p aria-live="polite" className="px-2 py-1 text-xs text-(--atum-ink-muted)">{coverage.filter(Boolean).join(' · ')}</p>}
      </div>
      {(onOpenSettings || personalContactsActive || canAddContacts) && (
        <div className="atum-panel-foot" data-atum-roster-foot>
          <PersonalContactsButton active={personalContactsActive} disabled={snapshot.state !== 'ready'} onConversationCreated={onConversationCreated} onOpenRoom={roomId => { leaveRoster(); void runMatrixCommand({ kind: 'select', roomId }).catch(fail) }} snapshot={snapshot} />
          {canAddContacts && (
            <Tip label={createCopy.addFriendTitle}>
              <button aria-label={createCopy.addFriendTitle} className="ak-iconbtn shrink-0 disabled:opacity-45" data-atum-roster-add-contacts="" data-icon-only disabled={snapshot.state !== 'ready'} onClick={() => setCreating({ kind: 'friend' })} type="button">
                <UserPlus aria-hidden className="ak-icon" />
              </button>
            </Tip>
          )}
          {onOpenSettings && <MatrixScreenPreferencesButton data-atum-roster-settings label={t.atum.nav.settings} onOpen={onOpenSettings} />}
        </div>
      )}
      {compact && <span className="sr-only">{copy.title}</span>}
    </aside>
  )
})

const MatrixRosterSliceHost = memo(function MatrixRosterSliceHost(props: Omit<ComponentProps<typeof MatrixRoster>, 'snapshot'>) {
  return <MatrixRoster {...props} snapshot={useProjectedSlice(useMatrixSnapshotStore().$roster)} />
})

const ConversationSliceHost = memo(function ConversationSliceHost(props: Omit<ComponentProps<typeof Conversation>, 'snapshot'>) {
  return <Conversation {...props} snapshot={useProjectedSlice(useMatrixSnapshotStore().$openRoom, true)} />
})

const MatrixChatSearchHost = memo(function MatrixChatSearchHost({ openRef, roomId }: { openRef: MutableRefObject<(() => void) | null>; roomId: string }) {
  const openRoom = useStore(useMatrixSnapshotStore().$openRoom)

  return <Suspense fallback={null}><LazyMatrixChatSearch messages={withoutFirstRunGreetingSeed(openRoom).messages} openRef={openRef} roomId={roomId} /></Suspense>
})

const MatrixStartupScreenHost = memo(function MatrixStartupScreenHost({ onDone }: { onDone: () => void }) {
  return (
    <Suspense fallback={<div className="atum-shell-boot-surface" />}>
      <LazyMatrixStartupScreen onDone={onDone} snapshot={useStore(useMatrixSnapshotStore().$snapshot)} />
    </Suspense>
  )
})

function usePendingCompanyInvites(snapshot: MatrixSnapshot) {
  const ready = snapshot.state === 'ready'
  const accountKey = snapshot.identity ? teamSpaceAccountKey(snapshot.identity) : undefined
  const inbox = useStore($companyInviteInbox)
  useEffect(() => { setCompanyInviteInboxAccount(accountKey) }, [accountKey])
  useEffect(() => {
    const bridge = window.atumMatrix.companies

    if (!ready || !accountKey || !bridge) { return }
    const polling = startCompanyInviteInboxPolling(bridge, accountKey)
    const onFocus = () => polling.nudge()
    window.addEventListener('focus', onFocus)

    return () => { polling.stop(); window.removeEventListener('focus', onFocus) }
  }, [accountKey, ready])

  return accountKey ? pendingCompanyInvitations(inbox, accountKey) : []
}

export function MatrixApp({ children, cloudOnly = AGENT_HOMES_CLOUD_ONLY }: { children?: ReactNode; cloudOnly?: boolean } = {}) {
  useMatrixMessageLinkBridge()
  useMatrixInviteLinkBridge()
  const [snapshotStore] = useState(() => createMatrixSnapshotStore(initial))
  const rawReceivedRef = useRef(initial)
  const nameOverrides = useStore($assistantNameOverrides)
  const snapshot = useStore(snapshotStore.$shell)

  useEffect(() => { snapshotStore.publish(withAssistantNames(rawReceivedRef.current, nameOverrides)) }, [nameOverrides, snapshotStore])
  useChatMemoryAccount(snapshot.identity)
  const previousDraftIdentity = useRef(snapshot.identity)
  useEffect(() => {
    const prev = previousDraftIdentity.current
    const cur = snapshot.identity

    if (prev && (prev.userId !== cur?.userId || prev.deviceId !== cur?.deviceId)) { clearLocalMatrixDraftsForIdentity(prev) }
    previousDraftIdentity.current = cur
  }, [snapshot.identity])
  useEffect(() => () => clearMatrixPresence(), [])

  const [receivedSnapshot, setReceivedSnapshot] = useState(false)
  const facts = useWindowFacts()
  const desktopServicesReady = useRef(false)
  useEffect(() => {
    let live = true
    let received = false

    const applyIncoming = (next: MatrixSnapshot) => {
      reconcileMatrixRoomShared(rawReceivedRef.current, next)

      if (next.identity || next.state === 'signed_out') {
        const key = next.identity ? teamSpaceAccountKey(next.identity) : null
        activateTeamSpaceCacheAccount(key)
      }

      if (next.identity) {
        bindAgentPlansAccount(next.identity.userId)
        bindModelNamesAccount(next.identity.userId)
      } else if (next.state === 'signed_out' || next.state === 'signing_in') {
        bindAgentPlansAccount(null)
        bindModelNamesAccount(null)
      }

      bindMatrixHandleOwnerFromSnapshot(next)
      bindMatrixAppFacesFromSnapshot(next)
      learnSnapshotModelNames(next)
      settleAssistantNames(next)
      rawReceivedRef.current = next
      const projected = withAssistantNames(next, $assistantNameOverrides.get())
      bindMatrixPresenceSnapshot(projected)
      snapshotStore.publish(projected)
      setReceivedSnapshot(true)
    }

    const unsubscribe = subscribeMatrixSnapshots(window.atumMatrix, next => { received = true;

 if (live) { applyIncoming(next) } })

    void window.atumMatrix.snapshot().then(next => { if (live && !received) { applyIncoming(next) } }).catch(() => {
      if (live && !received) {
        const failed: MatrixSnapshot = { ...initial, state: 'error', error: MATRIX_SNAPSHOT_UNAVAILABLE }
        rawReceivedRef.current = failed
        snapshotStore.publish(failed)
        setReceivedSnapshot(true)
      }
    })

    return () => { live = false; unsubscribe(); forgetMatrixRoomShared() }
  }, [snapshotStore])

  useEffect(() => {
    if (receivedSnapshot && !desktopServicesReady.current) { desktopServicesReady.current = true; window.atumDesktopServices?.ready() }
  }, [receivedSnapshot])

  const identityId = snapshot.identity?.userId ?? null
  const [startupDoneFor, setStartupDoneFor] = useState<string | null>(null)
  useEffect(() => { if (!identityId) { setStartupDoneFor(null) } }, [identityId])
  const finishStartup = useCallback(() => setStartupDoneFor(identityId), [identityId])
  const startupActive = Boolean(receivedSnapshot && identityId && startupDoneFor !== identityId)
  useMatrixWindowMode({ identity: identityId, settled: receivedSnapshot })
  useMatrixAgentHandleBackfill(snapshot)

  return (
    <MatrixSnapshotStoreProvider value={snapshotStore}>
      <MatrixLanguageProvider snapshot={snapshot}>
        {children}
        <MatrixAppearance preference={snapshot.identity ? snapshot.displayPreferences?.appearance.value : 'system'} />
        <PersonalContactsProvider identity={snapshot.identity}>
          <MatrixAccountView cloudOnly={cloudOnly} facts={facts} key={JSON.stringify(snapshot.identity)} settled={receivedSnapshot} startupActive={startupActive} />
        </PersonalContactsProvider>
        {startupActive && <MatrixStartupScreenHost onDone={finishStartup} />}
      </MatrixLanguageProvider>
    </MatrixSnapshotStoreProvider>
  )
}

function MatrixRailNavigation({
  accountMenuOpen,
  changeDestination,
  fail,
  onAccountMenuOpenChange,
  onOpenAttention,
  onOpenProtons,
  onOpenSettings,
  onTopUp,
  phone,
  railDestination,
  snapshot,
  storeOpen,
  surfaces,
  work,
  workOnScreen,
  workplaceBadge,
  workplaceOnRail
}: {
  accountMenuOpen: boolean
  changeDestination(destination: AtumShellDestination): void
  fail(): void
  onAccountMenuOpenChange(open: boolean): void
  onOpenAttention(item: MatrixAttentionItem): void
  onOpenProtons(): void
  onOpenSettings(pane: MatrixSettingsPane): void
  onTopUp?: () => void
  phone?: ComponentProps<typeof MatrixRailAccount>['phone']
  railDestination: AtumShellDestination
  snapshot: MatrixSnapshot
  storeOpen: boolean
  surfaces: ReturnType<typeof useMatrixSurfaces>
  work: ReturnType<typeof $work.get>
  workOnScreen: boolean
  workplaceBadge: ComponentProps<typeof AtumNavSwitchSurface>['workplaceBadge']
  workplaceOnRail: boolean
}) {
  const { locale, t } = useI18n()
  const shell = t.matrixShell
  const snapshotStore = useMatrixSnapshotStore()
  const liveListening = useStore(snapshotStore.$listening)

  const attentionSnapshot = useMemo(
    () => (liveListening === snapshot.hermesListening ? snapshot : { ...snapshot, hermesListening: liveListening }),
    [liveListening, snapshot]
  )

  const attentionNow = useMatrixAttentionNow(attentionSnapshot)
  const attentionItems = matrixAttentionItems(attentionSnapshot, attentionNow)
  const railCopy = useRailBadgeCopy()
  const driveRailView = useMatrixDriveRailView(window.atumMatrix?.drive)
  const workAttention = useMatrixWorkAttention(window.atumMatrix?.work)
  const storeSeenAt = useMatrixStoreSeen(snapshot.identity?.userId ?? '', storeOpen)

  const railBadges = {
    home: matrixChatRailBadge(snapshot.rooms, attentionItems.filter(i => i.kind === 'agent' || i.kind === 'plan_sign_in').length, railCopy),
    drive: matrixDriveRailBadge(driveRailView, railCopy.driveProblem),
    discover: matrixStoreRailBadge(snapshot.store, storeSeenAt, railCopy.storeArrived)
  }

  const workRailBadge = matrixWorkRailBadge(workAttention, railCopy)
  const attentionShown = attentionItems.length > 0

  const attentionAgentName = (principal: string) => {
    const agent = snapshot.agents?.find(each => each.principal === principal)

    return agent ? matrixRosterAgentName(agent, shell.assistantName) : shell.assistantName
  }

  const attentionSummary = useMatrixAttentionSummary(attentionSnapshot, attentionAgentName)

  const attentionSection = attentionShown ? (
    <MatrixAttentionSection agentName={attentionAgentName} onDone={() => onAccountMenuOpenChange(false)} onOpen={onOpenAttention} snapshot={attentionSnapshot} />
  ) : undefined

  return (
    <TipNative native={workOnScreen && work?.view === 'ready'}>
      <AtumNavSwitchSurface
        ariaLabel={shell.navigation} badges={railBadges} destination={railDestination}
        disabledDiscoverLabel={railSurfaceState('discover', surfaces) === 'coming_soon' ? shell.discoverUnavailable : undefined}
        discoverLabel={shell.discover} driveLabel={shell.drive} homeLabel={shell.home}
        onDestinationChange={changeDestination} surfaceCopy={t.surfaces} surfaces={surfaces} tray
        workBadge={workRailBadge} workLabel={workOnRail(work) ? workCopy(locale).rail : undefined}
        workplaceAvailable={workplaceOnRail} workplaceBadge={workplaceBadge} workplaceLabel={shell.workplace}
      />
      <div className="atum-rail-foot" data-matrix-rail-foot>
        <MatrixAttentionAnnouncer agentName={attentionAgentName} snapshot={attentionSnapshot} />
        <MatrixUpdateFooter />
        <MatrixRailAccount
          attention={attentionSection} attentionLabel={attentionSummary.label} attentionMarker={attentionSummary.marker}
          balance={snapshot.wallet} fail={fail} onOpenChange={onAccountMenuOpenChange} onOpenProtons={onOpenProtons}
          onOpenRecovery={() => onOpenSettings('recovery')} onOpenSettings={() => onOpenSettings('general')}
          onTopUp={onTopUp} open={accountMenuOpen} phone={phone} snapshot={snapshot}
        />
      </div>
    </TipNative>
  )
}

interface MatrixPageTrip { agentPrincipal: string; serial: number; from?: 'chat' | 'store'; hub?: string }

function MatrixAccountView({ cloudOnly, facts, settled, startupActive = false }: {
  cloudOnly: boolean; facts: MatrixWindowFacts; settled: boolean; startupActive?: boolean
}) {
  const snapshotStore = useMatrixSnapshotStore()
  const projectedSnapshot = useStore(snapshotStore.$account)
  const work = useStore($work)
  const workActive = useStore($workActive)
  const appFaceUsers = useStore($matrixAppFaceUsers)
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
  const assistantCardCopy = useAssistantCardLabelCopy()
  const callExperience = useCallExperience()
  const boundPrivateCosRooms = useStore($companyPrivateCosBoundRoomsKey)
  const snapshot = useMemo(() => projectPrivateCosSnapshot(projectedSnapshot, boundPrivateCosRooms), [boundPrivateCosRooms, projectedSnapshot])

  const compact = useCompact()
  const systemDark = useMediaQuery('(prefers-color-scheme: dark)')
  const lookAppearance = matrixDisplayMode(snapshot.displayPreferences?.appearance.value, systemDark)
  const [lookPreview, setLookPreview] = useState<{ roomId: string; look: LookRoomAccountData } | null>(null)
  const [error, setError] = useState<MatrixChatFailure | null>(null)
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

  const { onQueryChange: setStoreQuery, onShelfChange: setStoreShelf, query: storeQuery, shelf: storeShelf } = storeNavigation
  const sidebarToggleLabel = (compact ? drawerOpen : sidebarShowing) ? t.atum.chat.closeSidebar : t.atum.chat.openSidebar
  const [mobileOpen, setMobileOpen] = useState(false)
  useEffect(() => { if (!compact) { setDrawerOpen(false) } }, [compact])

  const [workspaceScope, setWorkspaceScope] = useState<string | null>(null)
  const restoreBrowserWorkspace = useCallback((scope: string) => setWorkspaceScope(scope), [])
  const [workspaceKind, setWorkspaceKind] = useState<'workbench' | 'info'>('workbench')
  const [threadView, setThreadView] = useState<MatrixThreadView | null>(null)
  const [pinnedRoomId, setPinnedRoomId] = useState<string | null>(null)
  const workspaceOpener = useRef<HTMLButtonElement>(null)
  const restoreWorkspaceFocus = useRef(false)
  const [workspaceTabs, setWorkspaceTabs] = useState({ scope: '', count: 0 })
  const [documentRequest, setDocumentRequest] = useState(0)
  const [deskRequest, setDeskRequest] = useState<{ serial: number; scope: string; principal: string; focus?: 'name' | 'routines' }>()
  const [screenRequest, setScreenRequest] = useState<{ scope: string; serial: number; take?: boolean; browser?: boolean }>()
  const screenRequestSerial = useRef(0)
  const [screenTabActive, setScreenTabActive] = useState(false)
  const [browserRequest, setBrowserRequest] = useState<{ id: string; url: string; scope: string }>()
  useFirstRunAutoPick(snapshot)

  const shellChipsAccountKey = snapshot.identity ? `${snapshot.identity.userId}\u0000${snapshot.identity.deviceId}` : ''
  useEffect(() => { retainChatChipsAccount(shellChipsAccountKey || null) }, [shellChipsAccountKey])

  const [terminalRequest, setTerminalRequest] = useState<{ id: string; scope: string; serial: number }>()
  const [appRouteRequest, setAppRouteRequest] = useState<AppBotRouteRequest>()
  const appRouteRequestSerialRef = useRef(0)
  const [workspaceExpanded, setWorkspaceExpanded] = useState(false)
  const [sidePanelWidth, setSidePanelWidth] = useState(ATUM_SIDE_PANEL_DEFAULT_WIDTH)
  const [workspacePercent, setWorkspacePercent] = useState(() => sidePanelPercentFor(window.innerWidth - ATUM_DESTINATION_RAIL_WIDTH - ATUM_ROSTER_WIDTH))
  const [workplaceActive, setWorkplaceActive] = useState(false)
  const [teamSpaceTranscriptVisible, setTeamSpaceTranscriptVisible] = useState(false)
  const homeEscapeRoomId = useRef<string | null>(null)
  const teamSpaceRestoreSeq = useRef(0)
  const pendingTeamSpaceRestore = useRef<{ id: number; roomId: string } | null>(null)
  const supersededTeamSpaceRestore = useRef<{ id: number; roomId: string } | null>(null)
  const [driveActive, setDriveActive] = useState(false)
  const [panelLookRequest, setPanelLookRequest] = useState<{ roomId: string; serial: number }>()
  const [driveDestination, setDriveDestination] = useState<MatrixDriveDestination>('recents')
  const [drivePreviewRequest, setDrivePreviewRequest] = useState<MatrixDrivePreviewRequest>()
  const [workplacePage, setWorkplacePage] = useState<MatrixPageId>()
  const [settingsTrip, setSettingsTrip] = useState<MatrixPageTrip>()
  const [assistantOpening, setAssistantOpening] = useState<string | null>(null)
  const [createdAssistantRoomId, setCreatedAssistantRoomId] = useState<CreatedAssistantRoom | null>(null)
  const [accountMenuOpen, setAccountMenuOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [settingsPane, setSettingsPane] = useState<MatrixSettingsPane>('general')
  const [paletteOpen, setPaletteOpen] = useState(false)
  const paletteReturnFocus = useRef<HTMLElement | null>(null)
  const paletteFocusTarget = useRef<(() => void) | null>(null)
  const paletteFocusFrame = useRef<number | null>(null)
  const paletteOwnerLive = useRef(true)
  useLayoutEffect(() => {
    paletteOwnerLive.current = true

    return () => { paletteOwnerLive.current = false;

 if (paletteFocusFrame.current !== null) { cancelAnimationFrame(paletteFocusFrame.current) } }
  }, [])

  const [profileEditor, setProfileEditor] = useState<{ target: MatrixProfileTarget; name: string } | null>(null)
  const profileTarget = profileEditor?.target
  const walletHistory = useMatrixWalletHistory(snapshot, settingsOpen && (settingsPane === 'protons' || settingsPane === 'billing'), window.atumMatrix.wallet)
  const profileEditorOpen = Boolean(profileTarget && snapshot.state === 'ready' && snapshot.identity && profileTarget.kind === 'human')
  const assistantCardTarget = useStore($assistantCard)
  const cardPanelRoom = assistantCardTarget?.kind === 'agent' ? matrixAssistantPanelRoom(snapshot, assistantCardTarget.principal) : undefined
  const assistantCardOpen = Boolean(assistantCardTarget) && !cardPanelRoom
  const mobileCopy = useMobileCopy()
  const { name: ownName } = useOwnName(snapshot)

  const phone = snapshot.identity
    ? { icon: <DeviceMobile aria-hidden />, label: mobileCopy.title, onOpen: () => { setAccountMenuOpen(false); setMobileOpen(true) } }
    : undefined

  const launchChatOpened = useRef<string | null>(null)
  const rosterOpen = useRef<((fresh?: boolean, agentId?: string, roomId?: string) => Promise<void>) | null>(null)
  const newMessageOpen = useRef<(() => void) | null>(null)
  const chatSearchOpen = useRef<(() => void) | null>(null)
  const chatSearch = useChatSearchCopy()

  const fail = useCallback((cause?: unknown, source: MatrixWindowFailureSource = 'unknown') => {
    const retry = matrixFailureRetry(cause)
    setError(reportMatrixWindowFailure(source, cause, snapshot.state !== 'offline', Boolean(retry)))
    setFailureSubject(matrixFailureSubject(cause))
    setFailureRetry(retry ? { run: retry } : null)
  }, [snapshot.state])

  const openSettings = (pane: MatrixSettingsPane) => { setAccountMenuOpen(false); setSettingsPane(pane); setSettingsOpen(true) }

  const leaveSideViews = () => { setWorkplaceActive(false); setDriveActive(false) }

  const clearTeamSpacePages = () => { setSettingsTrip(undefined); setWorkplacePage(undefined); setDriveActive(false); setWorkplaceActive(false) }

  const [paletteEverOpened, setPaletteEverOpened] = useState(false)
  const accountConnect = useStore($accountConnect)
  useEffect(() => {
    if (paletteOpen) { setPaletteEverOpened(true) }
  }, [paletteOpen])
  const messageLinkRequest = useStore($matrixMessageLinkRequest)
  const inviteJoinRequest = useStore($matrixInviteJoinRequest)
  const pendingCompanyInvites = usePendingCompanyInvites(snapshot)
  const teamAccountKey = teamSpaceAccountKey(snapshot.identity)
  const readyAccountKey = snapshot.state === 'ready' && snapshot.identity ? teamAccountKey : undefined

  const contactInvite = useContactInviteAccept({
    bridge: window.atumMatrix?.aliases,
    onAccepted: (inviter, roomId) => {
      if (!inviteJoinRequest || $matrixInviteJoinRequest.get()?.serial !== inviteJoinRequest.serial) { return }
      clearMatrixInviteJoinRequest(inviteJoinRequest)
      setSettingsOpen(false); leaveSideViews()
      void runMatrixCommand(roomId ? { kind: 'select', roomId } : { kind: 'create', name: '', invite: [inviter], direct: true }).catch(fail)
    },
    ready: Boolean(readyAccountKey), request: inviteJoinRequest, snapshot
  })

  const teamInviteJoinRequest = contactInvite === 'settled' ? inviteJoinRequest : null
  useEffect(() => {
    if (!messageLinkRequest && !teamInviteJoinRequest) { return }
    setSettingsOpen(false); setAccountMenuOpen(false); setMobileOpen(false); setDriveActive(false); setSettingsTrip(undefined); setWorkplacePage(undefined); setWorkplaceActive(true)
  }, [teamInviteJoinRequest, messageLinkRequest])

  const inviteJoinSerial = teamInviteJoinRequest?.serial
  useEffect(() => {
    if (!readyAccountKey || inviteJoinSerial === undefined) { return }
    setSettingsOpen(false); setDriveActive(false); setSettingsTrip(undefined); setWorkplacePage(undefined); setWorkplaceActive(true)
  }, [inviteJoinSerial, readyAccountKey])

  useEffect(() => setError(cur => (cur === 'invitation_blocked_not_declined' ? cur : null)), [snapshot.roomId])
  useEffect(() => setError(cur => (cur === 'invitation_blocked_not_declined' ? null : cur)), [snapshot.identity?.userId])
  const approvalSheet = useMatrixApprovalSheet(snapshot.security?.approval)
  const [approvalSheetMounted, setApprovalSheetMounted] = useState(false)
  useEffect(() => {
    if (approvalSheet.open) {
      setApprovalSheetMounted(true)
    }
  }, [approvalSheet.open])

  const openAgentConnections = (agentPrincipal: string) => {
    if (!window.atumMatrix.pages) { void window.atumMatrix.retryReadiness().catch(fail);

 return }

    setSettingsOpen(false); setDriveActive(false)
    setSettingsTrip(trip => ({ agentPrincipal, serial: (trip?.serial ?? 0) + 1, from: 'chat' }))
    setWorkplacePage('connections'); setWorkplaceActive(true)
  }

  const openPlanSignIn = () => openSettings('aiPlans')

  const storeHubRequest = useStore($matrixStoreHubRequest)
  useEffect(() => {
    if (!storeHubRequest) { return }
    $matrixStoreHubRequest.set(null)

    if (!window.atumMatrix.pages) { void window.atumMatrix.retryReadiness().catch(fail);

 return }

    setSettingsOpen(false); setDriveActive(false)
    setSettingsTrip(trip => ({ agentPrincipal: storeHubRequest.agentPrincipal, serial: (trip?.serial ?? 0) + 1, from: 'store', hub: storeHubRequest.hub }))
    setWorkplacePage(storeHubRequest.page); setWorkplaceActive(true)
  }, [fail, storeHubRequest])

  const openAttention = (item: MatrixAttentionItem) => {
    if (item.kind === 'plan_sign_in') { openPlanSignIn();

 return }

    if (item.kind === 'approval') { approvalSheet.show();

 return }

    if (item.kind === 'recovery') { openSettings('recovery');

 return }

    if (item.kind === 'device_unverified') { $matrixDeviceToShow.set(item.device?.deviceId ?? null); openSettings('signedInDevices');

 return }

    if (item.kind === 'agent') {
      const agent = snapshot.agents?.find(each => each.principal === item.principal)

      if (!agent) { return }

      const listeningRoom = matrixAgentAttention(agent, Date.now()).listening
        ? snapshot.rooms.find(each => each.id === agent.listening?.roomId && each.membership === 'join')
        : undefined

      const main = resolveProjectedConversation(snapshot.rooms, snapshot.identity?.userId, agent.userId).main
      const latest = attentionConversationRoom(snapshot.rooms, { markedMain: main, listeningRoom, agentPrincipal: agent.principal })
      leaveSideViews()

      if (latest) { void runMatrixCommand({ kind: 'select', roomId: latest.id }).catch(fail) }
      else { void rosterOpen.current?.(!agent.isDefault, agent.isDefault ? undefined : agent.userId) }

      return
    }

    const action = ({ sign_in: 'sign_in', protons: 'top_up', runtime: 'download', connect: 'connect' } as const)[item.kind as 'sign_in' | 'protons' | 'runtime' | 'connect']
    const asking = snapshot.agents?.find(each => matrixAgentAttention(each, Date.now()).waitsOn === item.kind && each.readiness)?.readiness

    if (action) { void runMatrixReadinessAction(action, asking ? { ...snapshot, readiness: asking } : snapshot).catch(fail) }
  }

  const launching = useRef(startupActive)
  useEffect(() => {
    if (launching.current && !startupActive) { requestAnimationFrame(() => focusMatrixComposer({ ifIdle: true })) }
    launching.current = startupActive
  }, [startupActive])

  const refreshWallet = () => { void window.atumMatrix.wallet?.refresh().catch(fail) }
  const openOwnModel = () => openSettings(cloudOnly ? 'aiPlans' : 'assistant')

  const switchDefaultToAtum = window.atumMatrix.useAtumModel
    ? async () => { const res = await window.atumMatrix.useAtumModel!();

 if (res.state !== 'ready') { throw new Error('matrix_setup_failed') } }
    : undefined

  const openProtons = () => { openSettings('protons'); refreshWallet() }
  useFounderChatRequests(() => { leaveSideViews(); setDrawerOpen(false) })

  const openTopUp = () => {
    if (matrixInAppTopUp(snapshot)) { setAccountMenuOpen(false); setSettingsOpen(false); clearTeamSpacePages() }
    void openMatrixTopUp(snapshot).catch(fail)
  }

  const paletteBlocked = startupActive || accountMenuOpen || settingsOpen || mobileOpen || profileEditorOpen || assistantCardOpen || anyAgentPrompts(snapshot) || isMatrixVerificationPending(snapshot.security?.verification)
  const paletteVisible = paletteOpen && !paletteBlocked
  const overlaid = startupActive || accountMenuOpen || settingsOpen || mobileOpen || profileEditorOpen || assistantCardOpen || paletteVisible
  const signedIn = Boolean(snapshot.identity)

  useEffect(() => window.atumMatrix.onDocumentClose?.(async updating => { await prepareMatrixDocumentClose();

 if (updating) { checkpointBrowserForUpdate() } }), [])
  useEffect(() => window.atumMatrix.onDocumentCloseReleased?.(releaseMatrixDocumentClose), [])
  useEffect(() => { if (paletteBlocked) { setPaletteOpen(false) } }, [paletteBlocked])
  useEffect(() => {
    if (!snapshot.identity) { return }

    const active = (event: Event) => { if (event.isTrusted) { window.atumDesktopServices?.active() } }
    window.addEventListener('pointerdown', active, { capture: true, passive: true })
    window.addEventListener('keydown', active, { capture: true })

    return () => { window.removeEventListener('pointerdown', active, true); window.removeEventListener('keydown', active, true) }
  }, [snapshot.identity])

  useEffect(() => {
    const scope = snapshot.identity?.userId ?? null
    const retainedDestination = snapshot.destination?.kind === 'room' || (Boolean(snapshot.apps) && Boolean(snapshot.destination))

    if (snapshot.state !== 'ready' || !scope || snapshot.roomId || retainedDestination || launchChatOpened.current === scope) { return }
    const roomId = matrixChatRoomToOpen(snapshot)

    if (!roomId) { return }
    launchChatOpened.current = scope
    void runMatrixCommand({ kind: 'select', roomId }).catch(err => reportMatrixWindowFailure('command.select', err, snapshot.state !== 'offline'))
  }, [snapshot])

  const listedCreatedRoom = useRef<string | null>(null)
  useEffect(() => {
    const created = createdAssistantRoomId ? snapshot.rooms.find(v => v.id === createdAssistantRoomId.roomId) : undefined

    if (created) { listedCreatedRoom.current = created.id }

    if (createdAssistantRoomId && ((created && ['leave', 'ban'].includes(created.membership)) || (!created && listedCreatedRoom.current === createdAssistantRoomId.roomId))) {
      listedCreatedRoom.current = null
      setCreatedAssistantRoomId(null)
    }
  }, [createdAssistantRoomId, snapshot.rooms])

  const room = snapshot.rooms.find(v => v.id === snapshot.roomId)
  const chatAccount = snapshot.identity?.userId
  const teamSpaceSelected = matrixTeamSpaceSelection(room, snapshot)
  const teamSpaceCompanyId = teamSpaceSelected ? matrixTeamSpaceRoomCompanyId(room, snapshot) : undefined
  useEffect(() => {
    if (chatAccount && room && room.membership === 'join' && (!snapshot.destination || snapshot.destination.kind === 'room')) {
      if (teamSpaceSelected) { rememberMatrixTeamSpaceRoom(chatAccount, teamSpaceCompanyId, room.id) }
      else { rememberMatrixLastChat(chatAccount, room.id) }
    }
  }, [chatAccount, room, snapshot.destination, teamSpaceCompanyId, teamSpaceSelected])

  const privateCosKey = room?.companyPrivateCos ? teamSpaceKey(teamAccountKey, room.companyPrivateCos.companyId) : undefined
  const privateCosAccess = useMemo(() => computed($companyPrivateCos, records => Boolean(room && privateCosKey && companyPrivateCosRoom(records[privateCosKey], [room]))), [privateCosKey, room])
  const verifiedPrivateCosRoom = useStore(privateCosAccess)

  useEffect(() => {
    if (lookPreview && (lookPreview.roomId !== room?.id || JSON.stringify(room.look) === JSON.stringify(lookPreview.look))) { setLookPreview(null) }
  }, [lookPreview, room?.id, room?.look])

  const founderCopy = useFounderCopy()
  const founderDraftRequested = useStore($founderDraftOpen)
  const founderDraftShown = founderDraftRequested && Boolean(snapshot.founder?.offer)
  useEffect(() => { if (!snapshot.founder?.offer || snapshot.founder.roomId) { closeFounderDraft() } }, [snapshot.founder?.offer, snapshot.founder?.roomId])
  useLayoutEffect(() => { if (snapshot.roomId) { closeFounderDraft() } }, [snapshot.roomId])

  const threadRoom = room?.membership === 'join' && (room.roomType === MATRIX_COMPANY_CHANNEL_TYPE || isCompanyConversationRoom(room) || snapshot.threads !== undefined)
  const currentThreadView = threadRoom && threadView?.roomId === room.id ? threadView : null
  const pinsOpen = Boolean(room && snapshot.pinnedMessages && pinnedRoomId === room.id)
  const companyChannelBound = isTeamSpaceRoom(room)
  useTeamSpaceDetailPane('thread', Boolean(companyChannelBound && currentThreadView), () => setThreadView(null))
  useTeamSpaceDetailPane('pins', Boolean(companyChannelBound && pinsOpen), () => setPinnedRoomId(null))

  const companyChannelContentAuthorized = companyChannelBound && (!isCompanyPrivateCosClaim(room) || verifiedPrivateCosRoom)
  const notesSelfBound = Boolean(room && matrixNotesSelfRoom(snapshot.notesSelf, room.id))
  const companyNotesSelfBound = notesSelfBound && teamSpaceSelected
  const surfaces = useMatrixSurfaces(snapshot)
  const teamSpaceSoon = railSurfaceState('teamSpace', surfaces) === 'coming_soon'
  const teamSpaceChannelOpen = Boolean(workplaceActive && !settingsTrip && !teamSpaceSoon && (companyChannelBound || companyNotesSelfBound))
  const conversationShellVisible = (!workplaceActive && !companyChannelBound && !teamSpaceSelected) || teamSpaceChannelOpen
  const roomBot = directAppBot(snapshot)
  const roomView = snapshotForRoom(snapshot)
  const profileAgent = room?.assistant ? snapshot.agents?.find(a => a.userId === roomView.assistant?.userId) : undefined
  const appDestination = Boolean(snapshot.apps && snapshot.destination && snapshot.destination.kind !== 'room')
  // Keep opened native guests attached to their host when a room hides them.
  const [appsMounted, setAppsMounted] = useState(false)
  useEffect(() => {
    if (appDestination) { setAppsMounted(true) }
  }, [appDestination])
  const activeAgentPrincipal = room?.agentPrincipal

  const driveTaskScope = useMemo<MatrixDriveTaskScope | undefined>(() =>
    room?.assistant && roomView.identity && isAssistantRoom(room, roomView.identity.userId, roomView.assistant?.userId)
      ? { userId: roomView.identity.userId, deviceId: roomView.identity.deviceId, roomId: room.id }
      : undefined
  , [room, roomView.assistant?.userId, roomView.identity])

  useEffect(() => {
    const cur = $matrixDriveTaskSelection.get().scope

    if (cur && (!driveTaskScope || cur.userId !== driveTaskScope.userId || cur.deviceId !== driveTaskScope.deviceId || cur.roomId !== driveTaskScope.roomId)) {
      setMatrixDriveTaskScope(null, null)
    }
  }, [driveTaskScope])
  useEffect(() => window.atumMatrix.drive?.subscribe(view => {
    const cur = $matrixDriveTaskSelection.get()

    if (cur.scope && (view.state !== 'ready' || cur.revision !== view.revision)) { setMatrixDriveTaskScope(null, null) }
  }), [])

  const selectedApp = snapshot.destination?.kind === 'app'
    ? snapshot.apps?.apps.find(app => snapshot.destination?.kind === 'app' && app.app_id === snapshot.destination.appId)
    : undefined

  const currentWorkspaceScope = founderDraftShown ? 'founder-draft' : companyChannelBound && !teamSpaceChannelOpen ? 'home' : (snapshot.roomId ?? 'home')
  const currentWorkbenchScope = matrixWorkbenchScope(snapshot)
  const workspaceOpen = workspaceScope === currentWorkspaceScope
  const workOnScreen = workActive && workOnRail(work)
  const workspaceTabCount = workspaceTabs.scope === currentWorkspaceScope ? workspaceTabs.count : 0
  const appPanelDrawer = useAppPanelCramped(Boolean(roomBot) && !compact, sidebarShowing)
  const workbenchCompact = compact || appPanelDrawer
  const workspaceOverFrame = workspaceOpen && (workbenchCompact || workspaceExpanded)

  useEffect(() => {
    setAppRouteRequest(cur => (cur?.scope === currentWorkbenchScope ? cur : undefined))
    setDrivePreviewRequest(cur => (cur?.scope === currentWorkbenchScope ? cur : undefined))
  }, [currentWorkbenchScope])

  useMatrixReadAttention({
    roomId: founderDraftShown ? null : (room?.id ?? null),
    onScreen: !founderDraftShown && !workOnScreen && (companyChannelBound || companyNotesSelfBound ? teamSpaceChannelOpen && teamSpaceTranscriptVisible : !workplaceActive) &&
      !driveActive && !appDestination && !workspaceOverFrame && !(compact && currentThreadView) && !drawerOpen && !settingsOpen && !startupActive && !profileEditorOpen && !mobileOpen,
    connected: snapshot.state === 'ready'
  })

  const destinationRequests = useStore($matrixDestinationRequests)
  const seenDestinationRequests = useRef(destinationRequests)
  const settingsRequest = useStore($matrixSettingsRequest)
  const seenSettingsRequest = useRef(settingsRequest?.serial)
  useEffect(() => {
    if (settingsRequest && settingsRequest.serial !== seenSettingsRequest.current) {
      seenSettingsRequest.current = settingsRequest.serial
      openSettings(settingsRequest.pane)
    }
  }, [settingsRequest])
  useEffect(() => {
    if (destinationRequests !== seenDestinationRequests.current) { seenDestinationRequests.current = destinationRequests; leaveSideViews() }
  }, [destinationRequests])
  useEffect(() => { if (!workspaceOpen && restoreWorkspaceFocus.current) { restoreWorkspaceFocus.current = false; workspaceOpener.current?.focus({ preventScroll: true }) } }, [workspaceOpen])

  const closeWorkspace = () => { restoreWorkspaceFocus.current = true; setWorkspaceScope(null) }
  const rosterFoldedForPanel = useRef(false)
  useEffect(() => { if (!workspaceOpen && rosterFoldedForPanel.current) { rosterFoldedForPanel.current = false; setSidebarShowing(true) } }, [workspaceOpen])

  const reportWorkspaceTabs = useCallback((count: number) => {
    setWorkspaceTabs(prev => (prev.scope === currentWorkspaceScope && prev.count === count ? prev : { scope: currentWorkspaceScope, count }))
  }, [currentWorkspaceScope])

  const openWorkspace = (kind: 'workbench' | 'info' = 'workbench') => {
    setThreadView(null); setPinnedRoomId(null); setWorkspaceKind(kind); setWorkspaceScope(currentWorkspaceScope); setWorkspaceExpanded(false)

    if (!compact && sidebarShowing && matrixWorkbenchCrowdsRoster(window.innerWidth, workspacePercent)) { rosterFoldedForPanel.current = true; setSidebarShowing(false) }
  }

  const inAppBrowserOpen = useRef(openWorkspace); inAppBrowserOpen.current = openWorkspace
  const inAppBrowserScope = useRef(currentWorkbenchScope); inAppBrowserScope.current = currentWorkbenchScope
  useEffect(() => registerInAppBrowser(url => {
    setBrowserRequest({ id: `link-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, url, scope: inAppBrowserScope.current })
    inAppBrowserOpen.current()
  }), [])

  const conversationInfo = !founderDraftShown && !driveActive && !appDestination ? matrixConversationInfo(room, snapshot) : null
  const assistantInfo = !conversationInfo && !founderDraftShown && !driveActive && !appDestination ? matrixAgentDeskAgent(snapshot, room) : undefined
  const panelOpensInfo = Boolean(conversationInfo || assistantInfo)

  const requestDesk = (principal: string, focus?: 'name' | 'routines') =>
    setDeskRequest(prev => ({ serial: (prev?.serial ?? 0) + 1, scope: currentWorkbenchScope, principal, ...(focus ? { focus } : {}) }))

  const openSidePanel = () => {
    if (panelOpensInfo) { setMatrixRightPanel('chat', true) }

    if (assistantInfo) { requestDesk(assistantInfo.principal) }
    openWorkspace(panelOpensInfo ? 'info' : 'workbench')
  }

  const infoShown = Boolean(workspaceOpen && workspaceKind === 'info' && (conversationInfo || assistantInfo) && room)
  const personInfoShown = infoShown && Boolean(conversationInfo)
  const agentRequest = infoShown && deskRequest?.scope === currentWorkbenchScope && deskRequest.principal === assistantInfo?.principal ? deskRequest : undefined
  useEffect(() => { if (deskRequest?.focus && (!agentRequest || workOnScreen)) { setDeskRequest(cur => (cur === deskRequest ? { ...deskRequest, focus: undefined } : cur)) } }, [agentRequest, deskRequest, workOnScreen])

  const closeSidePanel = () => { if (infoShown || assistantInfo) { setMatrixRightPanel('chat', false) }; closeWorkspace() }
  const infoOrphaned = workspaceOpen && workspaceKind === 'info' && !conversationInfo && !assistantInfo
  useEffect(() => { if (infoOrphaned) { setWorkspaceScope(null) } }, [infoOrphaned])

  const chatPanelWanted = useStore($matrixRightPanel).chat
  const [seenPanelScope, setSeenPanelScope] = useState<string | null>(null)
  const chatPanelScope = (conversationInfo || assistantInfo) && room && !workplaceActive && !driveActive && !workActive ? currentWorkspaceScope : null

  // Adjusted while rendering, not in an effect: an effect paints the new chat without its panel first, then slides it back in.
  if (chatPanelScope !== seenPanelScope) {
    setSeenPanelScope(chatPanelScope)

    if (chatPanelScope && chatPanelWanted && !compact && !workspaceOpen && window.innerWidth >= MATRIX_RIGHT_PANEL_MIN_WINDOW) {
      if (assistantInfo) { requestDesk(assistantInfo.principal) }
      setWorkspaceKind('info'); setWorkspaceScope(chatPanelScope); setWorkspaceExpanded(false)
    }
  }

  const panelAttempt = useRef(0)
  const [panelRequest, setPanelRequest] = useState<{ attempt: number; principal: string; roomId: string; fromRoomId?: string; focus?: 'name' | 'routines' }>()
  useEffect(() => {
    if (assistantCardTarget?.kind !== 'agent' || !cardPanelRoom) { return }
    const { focus, principal } = assistantCardTarget
    const attempt = ++panelAttempt.current
    closeAssistantCard()
    setPanelRequest({ attempt, principal, roomId: cardPanelRoom.id, ...(snapshot.roomId ? { fromRoomId: snapshot.roomId } : {}), ...(focus ? { focus } : {}) })

    if (cardPanelRoom.id !== snapshot.roomId || (snapshot.destination && snapshot.destination.kind !== 'room')) {
      void runMatrixCommand({ kind: 'select', roomId: cardPanelRoom.id }).catch(err => { setPanelRequest(cur => (cur?.attempt === attempt ? undefined : cur)); fail(err) })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a card request is the only trigger.
  }, [assistantCardTarget, cardPanelRoom?.id])

  useEffect(() => {
    if (!panelRequest) { return }

    if (room?.id && room.id !== panelRequest.roomId && room.id !== panelRequest.fromRoomId) { setPanelRequest(undefined);

 return }

    if (room?.id !== panelRequest.roomId || (room && matrixAgentDeskAgent(snapshot, room))?.principal !== panelRequest.principal) { return }
    setPanelRequest(undefined); leaveSideViews(); setWorkActive(false); setDrawerOpen(false)
    setMatrixRightPanel('chat', true); requestDesk(panelRequest.principal, panelRequest.focus); openWorkspace('info')
    // eslint-disable-next-line react-hooks/exhaustive-deps -- opens once the requested chat is on screen.
  }, [panelRequest, room?.id, snapshot.agents])

  const askAgent = primaryAgent(snapshot)

  const askAtumRoom = askAgent
    ? snapshot.rooms.filter(each => each.agentPrincipal === askAgent.principal && each.membership === 'join' && !each.appBot).sort((a, b) => (b.lastActiveAt ?? 0) - (a.lastActiveAt ?? 0))[0]
    : undefined

  const askAtumAbout = (text: string) => {
    if (!askAtumRoom) { return }
    $matrixComposerAsk.set({ roomId: askAtumRoom.id, text }); leaveSideViews()

    if (askAtumRoom.id !== snapshot.roomId) { void runMatrixCommand({ kind: 'select', roomId: askAtumRoom.id }).catch(fail) }
  }

  const revealDocument = () => { openWorkspace(); setDocumentRequest(v => v + 1) }

  const screenAgent = !conversationInfo ? matrixAgentDeskAgent(snapshot, room) : undefined
  const deskEligible = Boolean(screenAgent && computerRoom(room, snapshot.identity?.userId, screenAgent))
  const screenTransport = agentScreenTransport()
  const screenActivity = useEphemeralScreenActivity(snapshotStore, room?.id, deskEligible)
  const screenScope = room && screenAgent && snapshot.identity && deskEligible ? JSON.stringify([snapshot.identity.userId, snapshot.identity.deviceId, room.id, screenAgent.principal]) : undefined
  const screenAgentTyping = useEphemeralAgentTyping(snapshotStore, room?.id, screenAgent?.userId, deskEligible)
  const screenBaseBusy = Boolean(room && screenAgent && (screenActivity?.state === 'running' || screenAgentTyping))
  const screenSignals = useAgentScreenMessageSignals(snapshotStore, room?.id, screenAgent?.userId, deskEligible, screenBaseBusy)
  const screenBusy = screenBaseBusy || screenSignals.hasWorkingLine
  const screenRun = screenBusy ? screenActivity?.invocationId ?? screenSignals.exchangeId ?? 'busy' : undefined
  const screenStatus = useAgentScreenStatus(screenTransport, screenScope, room?.id, screenAgent?.principal, screenRun, screenTabActive && !screenBusy)
  const screenShown = screenStatus.available
  const nativeRunning = agentScreenNativeRunning(screenActivity)
  const screenRunning = screenStatus.running || nativeRunning
  const screenWaiting = screenSignals.workingPhase === 'waiting'
  const screenActive = screenWaiting || screenStatus.humanHolder || nativeRunning || (screenStatus.running && screenBusy)

  const watchDesk = () => { if (!screenScope) { return }; openWorkspace('workbench'); setScreenRequest({ scope: screenScope, serial: ++screenRequestSerial.current, browser: screenRunning }) }

  const takeOverScreen = () => { if (!screenScope) { return }; openWorkspace('workbench'); setScreenRequest({ scope: screenScope, serial: ++screenRequestSerial.current, take: true, browser: true }) }

  const openThreads = (rootId?: string) => {
    if (!room || !threadRoom) { return }

    if (workspaceOpen) { closeWorkspace() }
    setPinnedRoomId(null)
    setThreadView({ roomId: room.id, filter: currentThreadView?.filter ?? 'recent', ...(rootId ? { rootId } : {}) })
  }

  const togglePinnedMessages = () => {
    if (!room || !snapshot.pinnedMessages) { return }

    if (pinsOpen) { setPinnedRoomId(null);

 return }

    if (workspaceOpen) { closeWorkspace() }
    setThreadView(null); setPinnedRoomId(room.id)
  }

  const selectDefaultConversation = () => {
    if (room && !teamSpaceSelected && !appDestination) { return }
    const roomId = matrixChatRoomToOpen(snapshot, { anyConversation: true })

    if (roomId) { void runMatrixCommand({ kind: 'select', roomId }).catch(fail) }
  }

  const selectTeamSpaceRoom = () => {
    if (teamSpaceSelected || appDestination) { return }
    const roomId = matrixTeamSpaceRoomToOpen(snapshot, activeCompanyId)

    if (!roomId) { return }
    const requestId = ++teamSpaceRestoreSeq.current
    pendingTeamSpaceRestore.current = { id: requestId, roomId }
    void runMatrixCommand({ kind: 'select', roomId }).catch(err => {
      if (pendingTeamSpaceRestore.current?.id === requestId) { pendingTeamSpaceRestore.current = null }

      if (supersededTeamSpaceRestore.current?.id === requestId) { supersededTeamSpaceRestore.current = null }
      fail(err)
    })
  }

  const toggle = () => {
    rosterFoldedForPanel.current = false

    if (compact) { setDrawerOpen(o => !o) } else { setSidebarShowing(s => !s) }
  }

  const escapeTeamSpaceIfNeeded = () => { if (room && teamSpaceSelected) { homeEscapeRoomId.current = room.id }; leaveSideViews() }

  const focusRosterSearch = () => {
    escapeTeamSpaceIfNeeded()

    if (compact) { setDrawerOpen(true) } else { setSidebarShowing(true) }

    if (paletteFocusFrame.current !== null) { cancelAnimationFrame(paletteFocusFrame.current) }
    paletteFocusFrame.current = requestAnimationFrame(() => document.querySelector<HTMLInputElement>('[data-atum-roster] input')?.focus())
  }

  const togglePalette = () => {
    if (!paletteVisible) {
      paletteReturnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
      paletteFocusTarget.current = null
    }

    setPaletteOpen(!paletteVisible)
  }

  const roomAgent = room?.assistant && isAssistantRoom(room, roomView.identity?.userId, roomView.assistant?.userId)
    ? snapshot.agents?.find(a => a.userId === roomView.assistant?.userId)
    : undefined

  const newMessage = () => {
    escapeTeamSpaceIfNeeded()

    if (AGENT_ONE_CONVERSATION) { newMessageOpen.current?.() }
    else { void rosterOpen.current?.(true, roomAgent && !roomAgent.isDefault ? roomAgent.userId : undefined) }
  }

  const workplaceOnRail = railSurfaceState('teamSpace', surfaces) === 'on'
  const workplaceOnScreen = workplaceActive && workplaceOnRail && !settingsTrip && !workOnScreen
  const chatWorkspaceShown = workspaceOpen && !workOnScreen
  const chatWorkspaceOverFrame = workspaceOverFrame && !workOnScreen
  const chatInfoShown = infoShown && !workOnScreen

  const railDestination: MatrixNavScreen = workOnScreen ? 'work' : driveActive ? 'drive' : workplaceOnScreen ? 'workplace'
    : snapshot.destination?.kind === 'discover' || (snapshot.apps && snapshot.destination?.kind === 'app') ? 'discover' : 'chat'

  const visibleChatRoomId = railDestination === 'chat' && conversationShellVisible && !appDestination ? room?.id : undefined

  // The three effects below move the screen to where the newly selected room lives (chat, Team Space, off
  // Work). Layout effects, so the frame in between (the room on the wrong screen) never paints.
  const workRoomId = useRef(room?.id)
  useLayoutEffect(() => {
    const prev = workRoomId.current; workRoomId.current = room?.id

    if (prev && room?.id && prev !== room.id && room.id !== supersededTeamSpaceRestore.current?.roomId) { setWorkActive(false) }
  }, [room?.id])
  useEffect(() => { if (work === null) { setWorkActive(false) } }, [work])
  useEffect(() => window.atumMatrix?.petDisplay?.onAction(request => {
    if (request.action === 'store' || request.action === 'change') {
      $matrixStoreShelfRequest.set('pets'); setWorkActive(false); clearTeamSpacePages()
      void runMatrixCommand({ kind: 'discoverApps' }).catch(() => $matrixStoreShelfRequest.set(null))

      return true
    }

    if (request.action === 'settings' || request.action === 'size') { openSettings('work');

 return true }

    if (request.action === 'work') { clearTeamSpacePages(); setWorkActive(true); void window.atumMatrix?.work?.open().catch(() => {});

 return true }

    return false
  }), [])

  const teamSpaceChannelHeaded = workplaceOnScreen ? teamSpaceChannelOpen && teamSpaceTranscriptVisible : conversationShellVisible
  const conversationHeaderShown = conversationShellVisible && teamSpaceChannelHeaded && !founderDraftShown && !driveActive && !appDestination
  const titlePlaceShown = Boolean(profileAgent && room && conversationShellVisible && !workplaceOnScreen && !driveActive && !appDestination && !notesSelfBound && !roomBot)
  const titlePlaceDescribes = titlePlaceShown && Boolean(profileAgent) && !agentTitleHomeControlShown(profileAgent!, window.atumMatrix.agentHome, cloudOnly)
  const activeCompanyId = useStore($companyChannelCompanyId)
  const companyOrder = useStore($companyChannelOrder)
  const chatShown = Boolean(room && !founderDraftShown && conversationShellVisible && !driveActive && !appDestination)

  const conversationLook = useMemo(() => room && chatShown
    ? resolveConversationLook({ snapshot, room, appearance: lookAppearance, accountData: lookPreview?.roomId === room.id ? lookPreview.look : room.look })
    : null, [chatShown, lookAppearance, lookPreview, room, snapshot])

  useLayoutEffect(() => {
    if (!room || !teamSpaceSelected) { homeEscapeRoomId.current = null;

 return }

    if (homeEscapeRoomId.current !== room.id && !settingsTrip && !driveActive && !appDestination && !workOnScreen) { setWorkplaceActive(true) }
  }, [appDestination, driveActive, room, settingsTrip, teamSpaceSelected, workOnScreen])

  const workplaceSelectedRoomId = useRef(room?.id)
  useLayoutEffect(() => {
    const prev = workplaceSelectedRoomId.current; workplaceSelectedRoomId.current = room?.id

    if (workplaceActive && room && room.id !== prev && room.membership === 'join' && !teamSpaceSelected && !settingsTrip && !driveActive && !appDestination) { setWorkplaceActive(false) }
  }, [appDestination, driveActive, room, settingsTrip, teamSpaceSelected, workplaceActive])

  const changeDestination = (destination: AtumShellDestination) => {
    const pendingRestore = pendingTeamSpaceRestore.current
    pendingTeamSpaceRestore.current = null

    if (destination !== 'workplace' && pendingRestore && room?.id !== pendingRestore.roomId) {
      homeEscapeRoomId.current = pendingRestore.roomId
      supersededTeamSpaceRestore.current = pendingRestore
    } else if (destination === 'workplace') {
      supersededTeamSpaceRestore.current = null
    }

    setWorkActive(destination === 'work'); setSettingsTrip(undefined); setWorkplacePage(undefined); setDriveActive(destination === 'drive')

    if (destination === 'chat' && room && teamSpaceSelected) { homeEscapeRoomId.current = room.id }
    setWorkplaceActive(destination === 'workplace')

    if (destination === 'discover' && snapshot.apps) { void runMatrixCommand({ kind: 'discoverApps' }).catch(fail) }
    else if (destination === 'chat') { selectDefaultConversation() }
    else if (destination === 'workplace') { selectTeamSpaceRoom() }
  }

  useEffect(() => {
    if (!room) { return }

    if (room.id === pendingTeamSpaceRestore.current?.roomId) { pendingTeamSpaceRestore.current = null }

    if (room.id === supersededTeamSpaceRestore.current?.roomId) {
      supersededTeamSpaceRestore.current = null

      if (railDestination === 'chat') { selectDefaultConversation() }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the selected room's arrival is the only trigger.
  }, [room?.id])

  const rightPanels = useStore($matrixRightPanel)
  const neutralPanelScreen: MatrixRightPanelScreen | null = railDestination === 'workplace' || railDestination === 'drive' || railDestination === 'discover' ? railDestination : null
  const neutralPanelOpen = Boolean(neutralPanelScreen && rightPanels[neutralPanelScreen])
  const driveLocation = useStore($matrixDriveLocation)
  const lastDrivePlace = useRef<ReturnType<typeof currentDrivePlace>>(null)
  const drivePlace = currentDrivePlace(driveDestination, driveLocation) ?? lastDrivePlace.current
  lastDrivePlace.current = drivePlace

  const navEntry: MatrixNavEntry | null = !snapshot.identity ? null
    : railDestination === 'chat' ? { screen: 'chat', ...(room && !teamSpaceSelected ? { roomId: room.id } : {}) }
    : railDestination === 'workplace' ? { screen: 'workplace', ...(room && teamSpaceSelected ? { roomId: room.id } : {}) }
    : railDestination === 'discover' ? { screen: 'discover', shelf: storeShelf }
    : railDestination === 'drive' ? { screen: 'drive', ...(drivePlace ? { place: drivePlace.kind === 'folder' ? `folder:${drivePlace.name}` : drivePlace.kind } : {}) }
    : { screen: 'work' }

  const navKey = navEntry ? JSON.stringify(navEntry) : ''
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `navKey` is the entry's identity.
  useEffect(() => { if (navEntry) { recordMatrixNav(navEntry) } }, [navKey])
  useEffect(() => resetMatrixNav(), [snapshot.identity?.userId])

  const goToNav = (entry: MatrixNavEntry) => {
    if (entry.screen !== railDestination) { changeDestination(entry.screen === 'chat' && entry.roomId ? 'chat' : entry.screen) }

    if ((entry.screen === 'chat' || entry.screen === 'workplace') && entry.roomId && entry.roomId !== snapshot.roomId) {
      const target = snapshot.rooms.find(each => each.id === entry.roomId && each.membership === 'join')

      if (target) { void runMatrixCommand({ kind: 'select', roomId: target.id }).catch(fail) }
    }

    if (entry.screen === 'discover' && entry.shelf) { setStoreShelf(entry.shelf as typeof storeShelf) }

    if (entry.screen === 'drive' && entry.place) {
      if (entry.place === 'recents') { setDriveDestination('recents'); requestMatrixDriveIntent({ kind: 'root' }) }
      else { setDriveDestination('all'); requestMatrixDriveIntent(entry.place.startsWith('folder:') ? { kind: 'folder', name: entry.place.slice(7) } : { kind: 'root' }) }
    }
  }

  const goToNavRef = useRef(goToNav); goToNavRef.current = goToNav
  useEffect(() => { setMatrixNavHandler(entry => goToNavRef.current(entry));

 return () => setMatrixNavHandler(null) }, [])

  const roomsBadge = companyRoomsBadge(snapshot.rooms)
  const inviteCount = pendingCompanyInvites.length
  const roomMentions = roomsBadge?.kind === 'mention' ? roomsBadge.count : 0

  const workplaceBadge = inviteCount > 0
    ? { mentions: inviteCount + roomMentions, label: roomMentions > 0 ? `${teamSpacePersonalChatCopy(locale).railInvitations} · ${rosterCopy.mentions}` : teamSpacePersonalChatCopy(locale).railInvitations }
    : roomsBadge ? { mentions: roomMentions, label: roomsBadge.kind === 'mention' ? rosterCopy.mentions : rosterCopy.newMessages } : undefined

  const openCompanyChannelRoom = (roomId: string) => { clearMatrixHistoryReveal(undefined, 'company'); void runMatrixCommand({ kind: 'select', roomId }).catch(fail) }

  const stepCompanyChannel = (direction: 1 | -1, unreadOnly: boolean) => {
    const target = neighbouringCompanyChannel(companyOrder, companyPaletteChannels(snapshot.rooms, activeCompanyId, companyOrder), room?.companyChannel ? room.id : undefined, direction, unreadOnly)

    if (target) { openCompanyChannelRoom(target) }
  }

  const shellHandlers = {
    'nav.commandPalette': togglePalette,
    'nav.settings': () => { setSettingsPane('general'); setSettingsOpen(true) },
    'view.toggleSidebar': toggle,
    'view.toggleRightSidebar': () => pinsOpen ? setPinnedRoomId(null) : currentThreadView ? setThreadView(null) : workspaceOpen ? closeSidePanel() : openSidePanel(),
    'session.focusSearch': focusRosterSearch,
    ...(workplaceOnScreen && snapshot.state === 'ready' ? {
      'nav.channelPrev': () => stepCompanyChannel(-1, false), 'nav.channelNext': () => stepCompanyChannel(1, false),
      'nav.channelUnreadPrev': () => stepCompanyChannel(-1, true), 'nav.channelUnreadNext': () => stepCompanyChannel(1, true),
      ...companyShortcutHandlers()
    } : {}),
    ...(snapshot.assistant && snapshot.state === 'ready' ? {
      'session.new': () => { const own = (workplaceOnScreen || driveActive) && $matrixScreenNew.get();

 if (own) { own() } else { newMessage() } }
    } : {}),
    ...(chatShown ? { 'chat.find': () => chatSearchOpen.current?.() } : {})
  }

  useShellShortcuts({ enabled: signedIn && !paletteBlocked, paletteOpen: paletteVisible, handlers: shellHandlers })

  const chatTitle = (value: MatrixRoom) => matrixChatTitle(value, { locale, untitled: t.atum.roster.untitledChat, chatOn: chat.chatOn })

  const openFromPalette = (roomId: string) => { escapeTeamSpaceIfNeeded(); setDrawerOpen(false); void runMatrixCommand({ kind: 'select', roomId }).catch(fail) }

  const paletteActions: MatrixPaletteAction[] = !paletteVisible ? EMPTY_PALETTE_ACTIONS : (() => {
    const paletteRoster: MatrixRosterProjection = projectMatrixRoster(snapshot)

    const paletteChannels: MatrixPaletteAction[] = workplaceOnScreen
      ? companyPaletteChannels(snapshot.rooms, activeCompanyId, companyOrder).map(value => ({
          id: `channel:${value.id}`, group: 'channels' as const, label: chatTitle(value), keywords: [value.name],
          icon: <span aria-hidden className="grid size-5 shrink-0 place-items-center rounded-md bg-(--atum-sunk) text-(--atum-ink-muted)"><Hash className="size-3" /></span>,
          run: () => openCompanyChannelRoom(value.id)
        }))
      : []

    return [
      ...(shellHandlers['session.new'] ? [{
        id: 'session.new',
        label: AGENT_ONE_CONVERSATION ? agentConversationCopy(locale).newMessage : roomAgent && !roomAgent.isDefault ? chat.newChatWith(matrixRosterAgentName(roomAgent, shell.assistantName)) : t.atum.agents.newChat,
        run: newMessage
      }] : []),
      { id: 'nav.settings', label: shell.settings, run: () => { paletteFocusTarget.current = () => document.querySelector<HTMLElement>('[data-matrix-settings]:not([hidden]) [aria-current="page"]')?.focus(); shellHandlers['nav.settings']() } },
      { id: 'session.focusSearch', label: t.atum.roster.search, run: () => { paletteFocusTarget.current = focusRosterSearch; focusRosterSearch() } },
      ...(chatShown ? [{ id: 'chat.find', label: chatSearch.search, run: () => { paletteFocusTarget.current = () => chatSearchOpen.current?.() } }] : []),
      { id: 'view.toggleSidebar', label: sidebarToggleLabel, run: toggle },
      { id: 'view.toggleRightSidebar', label: workspaceOpen || currentThreadView || pinsOpen ? chat.hideSidePanel : chat.showSidePanel, run: shellHandlers['view.toggleRightSidebar'] },
      ...paletteRoster.groups.map(({ agent, rooms }) => {
        const name = matrixRosterAgentName(agent, shell.assistantName)
        const next = matrixAgentConversationRoom(rooms, resolveProjectedConversation(rooms, snapshot.identity?.userId, agent.userId).main)

        return {
          id: `assistant:${agent.principal}`, group: 'assistants' as const, label: name, adornment: agent.isDefault ? <MainAgentBadge /> : undefined,
          icon: <AtumAssistantAvatar brand={agent.isDefault} className="size-5 shrink-0 rounded-md text-[0.625rem] leading-none" id={agent.principal} name={name} />,
          run: () => { if (next) { openFromPalette(next.id) } else { escapeTeamSpaceIfNeeded(); void rosterOpen.current?.(true, agent.isDefault ? undefined : agent.userId) } }
        }
      }),
      ...paletteChannels,
      ...[...paletteRoster.rest, ...(paletteRoster.apps ?? []).flatMap(({ room: appRoom }) => (appRoom && !appRoom.appBot?.hidden ? [appRoom] : []))]
        .filter(v => v.membership === 'join' || v.membership === 'invite')
        .map(value => {
          const title = chatTitle(value)

          return {
            id: `room:${value.id}`, group: value.direct && !value.assistant ? ('people' as const) : ('chats' as const),
            label: title, keywords: [value.name, value.firstLine ?? ''].filter(Boolean),
            icon: <AtumAssistantAvatar className="size-5 shrink-0 rounded-md text-[0.625rem] leading-none" face={matrixRoomAvatarFace(value, appFaceUsers)} id={value.id} name={title} />,
            run: () => openFromPalette(value.id)
          }
        })
    ]
  })()

  const notice = snapshot.error === 'matrix_sign_out_pending' ? copy.signOutPending
    : snapshot.error === 'matrix_signed_out' ? copy.sessionExpired
    : snapshot.error === 'matrix_direct_mapping_pending' ? conversation.directMapping
    : snapshot.error === 'matrix_disk_full' ? launch.diskFullHelp
    : matrixChatFailureCopy(error ?? 'generic', chat, locale, failureSubject)

  const setupCooldown = matrixSetupCooldown(snapshot.readiness) === undefined ? undefined : matrixReadinessCopy(snapshot.readiness!, snapshot.startup, shell, shell.startupSignedIn, locale)

  const latestRef = useRef({ changeDestination, closeWorkspace, currentWorkbenchScope, openAgentConnections, openOwnModel, openPlanSignIn, openWorkspace, revealDocument, snapshot, switchDefaultToAtum, takeOverScreen, toggle, watchDesk, workspaceOpen })
  latestRef.current = { changeDestination, closeWorkspace, currentWorkbenchScope, openAgentConnections, openOwnModel, openPlanSignIn, openWorkspace, revealDocument, snapshot, switchDefaultToAtum, takeOverScreen, toggle, watchDesk, workspaceOpen }

  const handleRosterAppInfo = useCallback((app: AppDescriptor) => { setDrawerOpen(false); openAssistantCard({ kind: 'app', appId: app.app_id }) }, [])
  const handleRosterCloseDrawer = useCallback(() => setDrawerOpen(false), [])
  const handleRosterConversationCreated = useCallback(() => { setWorkplaceActive(false); setDriveActive(false); setDrawerOpen(false) }, [])
  const handleRosterEditAgent = useCallback((agent: MatrixAgentView, focus?: 'name') => { setDrawerOpen(false); openAssistantCard({ kind: 'agent', principal: agent.principal, ...(focus ? { focus } : {}) }) }, [])
  const handleRosterNavigate = useCallback(() => { setWorkplaceActive(false); setDriveActive(false) }, [])
  const handleRosterOpenDiscover = useCallback(() => latestRef.current.changeDestination('discover'), [])
  const handleRosterOpenSettings = useCallback(() => { setSettingsPane('chat'); setSettingsOpen(true) }, [])
  const handleRosterSearchThread = useCallback((roomId: string, rootId: string) => setThreadView({ roomId, rootId, filter: 'recent' }), [])
  const handleRosterToggle = useCallback(() => latestRef.current.toggle(), [])
  const rosterTitleBarArrows = useMemo(() => <MatrixNavArrows />, [])

  const handleConversationAppAction = useCallback((appId: string, routeId: string, startParam?: string) => {
    setAppRouteRequest({ appId, routeId, ...(startParam ? { startParam } : {}), scope: latestRef.current.currentWorkbenchScope, serial: ++appRouteRequestSerialRef.current })
    latestRef.current.openWorkspace()
  }, [])

  const handleConversationBackToAtum = useCallback(() => latestRef.current.switchDefaultToAtum?.(), [])

  const handleConversationCheckInSettings = useCallback(() => {
    const agent = primaryAgent(latestRef.current.snapshot)

    if (agent) { openAssistantCard({ kind: 'agent', principal: agent.principal });

 return }

    setSettingsPane('assistants'); setSettingsOpen(true)
  }, [])

  const handleConversationClosePins = useCallback(() => setPinnedRoomId(null), [])
  const handleConversationCloseThreads = useCallback(() => setThreadView(null), [])
  const roomAgentPrincipalForSettings = room?.agentPrincipal
  const handleConversationModelSettings = useCallback(() => { if (roomAgentPrincipalForSettings) { latestRef.current.openAgentConnections(roomAgentPrincipalForSettings) } }, [roomAgentPrincipalForSettings])
  const handleConversationOwnModel = useCallback(() => latestRef.current.openOwnModel(), [])
  const handleConversationPlanSignIn = useCallback(() => latestRef.current.openPlanSignIn(), [])
  const handleConversationPreview = useCallback(() => latestRef.current.revealDocument(), [])
  const handleConversationRestoreMessages = useCallback(() => { setSettingsPane('recovery'); setSettingsOpen(true) }, [])

  const handleConversationReviewDevices = useCallback((thisMac: boolean) => {
    $matrixDeviceToShow.set(thisMac ? (latestRef.current.snapshot.identity?.deviceId ?? null) : null)
    setSettingsPane('signedInDevices'); setSettingsOpen(true)
  }, [])

  const handleConversationSent = useCallback(() => setError(null), [])
  const handleConversationSubscriptions = useCallback(() => { setSettingsPane('aiPlans'); setSettingsOpen(true) }, [])

  const handleConversationThreadViewChange = useCallback((next: MatrixThreadView) => {
    if (latestRef.current.workspaceOpen) { latestRef.current.closeWorkspace() }
    setPinnedRoomId(null); setThreadView(next)
  }, [])

  const handleConversationWatchDesk = useCallback(() => latestRef.current.watchDesk(), [])
  const handleConversationTakeOverScreen = useCallback(() => latestRef.current.takeOverScreen(), [])
  const screenPromptActive = Boolean(deskEligible && screenShown && screenStatus.running && !screenTabActive && screenWaiting)
  const conversationScreenPrompt = useMemo(() => (screenPromptActive ? { onTakeControl: handleConversationTakeOverScreen } : undefined), [handleConversationTakeOverScreen, screenPromptActive])

  if (!snapshot.identity) {
    return settled
      ? <MatrixAuthGate clearError={() => setError(null)} error={error !== null} fail={fail} snapshot={snapshot} />
      : <div aria-hidden className="atum-shell h-dvh atum-window-ground" data-matrix-unsettled />
  }

  const reserveLights = !facts.isFullscreen && Boolean(facts.windowButtonPosition)
  const titleBarLeads = compact || !sidebarShowing || workplaceOnScreen || workOnScreen
  const workBand = workCopy(locale).band
  const discoverOpenable = Boolean(snapshot.apps) && ['on', 'needs_setup'].includes(railSurfaceState('discover', surfaces))
  const personalContactsActive = !workplaceActive && !driveActive && !storeOpen && !workOnScreen && !appDestination

  const compactWindowControls = compact || !sidebarShowing
    ? <AtumWindowControlsSurface onToggleSidebar={toggle} reserveLights={reserveLights} sidebarLabel={sidebarToggleLabel} />
    : null

  const roster = storeOpen ? (
    <Suspense fallback={null}>
      <LazyMatrixStoreSidebar
        compact={compact} onOpenSettings={() => { setSettingsPane('store'); setSettingsOpen(true) }} onQueryChange={setStoreQuery}
        onShelfChange={next => { setStoreShelf(next);

 if (compact) { setDrawerOpen(false) } }}
        onTopUp={snapshot.checkout ? openTopUp : undefined} query={storeQuery} shelf={storeShelf}
        titleBarAction={titleBarLeads ? null : <MatrixNavArrows />}
        windowControls={<AtumWindowControlsSurface onToggleSidebar={toggle} reserveLights={reserveLights} sidebarLabel={t.atum.chat.closeSidebar} />}
      />
    </Suspense>
  ) : (
    <MatrixRosterSliceHost
      assistantOpening={assistantOpening} cloudOnly={cloudOnly} compact={compact} createdAssistantRoomId={createdAssistantRoomId}
      facts={facts} fail={fail} newMessageRef={newMessageOpen} onAppInfo={handleRosterAppInfo} onAssistantOpeningChange={setAssistantOpening}
      onCloseDrawer={handleRosterCloseDrawer} onConversationCreated={handleRosterConversationCreated} onCreatedAssistantRoomIdChange={setCreatedAssistantRoomId}
      onEditAgent={handleRosterEditAgent} onNavigate={handleRosterNavigate} onOpenDiscover={discoverOpenable ? handleRosterOpenDiscover : undefined}
      onOpenSettings={handleRosterOpenSettings} onSearchThread={handleRosterSearchThread} onToggle={handleRosterToggle}
      openRef={rosterOpen} personalContactsActive={personalContactsActive} titleBarAction={titleBarLeads ? null : rosterTitleBarArrows}
    />
  )

  const driveRoster = (
    <Suspense fallback={null}>
      <LazyMatrixDriveSidebar
        compact={compact} current={driveDestination} onOpenSettings={() => { setSettingsPane('drive'); setSettingsOpen(true) }} onSelect={setDriveDestination}
        titleBarAction={titleBarLeads ? null : <MatrixNavArrows />}
        windowControls={<AtumWindowControlsSurface onToggleSidebar={toggle} reserveLights={reserveLights} sidebarLabel={sidebarToggleLabel} />}
      />
    </Suspense>
  )

  const conversationContent = !appDestination && (founderDraftShown ? (
    <Suspense fallback={null}>
      <LazyFounderDraftChat snapshot={snapshot} />
    </Suspense>
  ) : room ? (
    <ConversationSliceHost
      blocked={assistantOpeningBlocksRoom(assistantOpening, room, snapshot.identity?.userId)} cloudOnly={cloudOnly} compact={compact} fail={fail} key={room.id}
      onAppAction={handleConversationAppAction} onBackToAtum={roomAgent?.isDefault && switchDefaultToAtum ? handleConversationBackToAtum : undefined}
      onCheckInSettings={handleConversationCheckInSettings} onClosePins={handleConversationClosePins} onCloseThreads={handleConversationCloseThreads}
      onModelSettings={window.atumMatrix.pages && room.agentPrincipal && (() => { const a = snapshot.agents?.find(e => e.principal === room.agentPrincipal);

 return !a || matrixAgentNeedsLocalSetup(a, cloudOnly) })() ? handleConversationModelSettings : undefined}
      onOwnModel={handleConversationOwnModel} onPlanSignIn={handleConversationPlanSignIn} onPreview={handleConversationPreview}
      onRestoreMessages={handleConversationRestoreMessages} onReviewDevices={handleConversationReviewDevices} onSent={handleConversationSent}
      onSubscriptions={handleConversationSubscriptions} onThreadViewChange={handleConversationThreadViewChange}
      onWatchDesk={deskEligible && (window.atumMatrix.agentComputer || (screenShown && screenRunning)) ? handleConversationWatchDesk : undefined}
      pinsOpen={pinsOpen} screenPrompt={conversationScreenPrompt} settled={settled} threadView={currentThreadView}
    />
  ) : matrixFirstRunPlace(snapshot) ? (
    <Suspense fallback={null}>
      <LazyMatrixFirstRun key={`${snapshot.identity?.userId ?? ''}:${snapshot.identity?.deviceId ?? ''}:panel`} panel={{ fail, name: matrixPrimaryAgentName(snapshot, shell.assistantName), snapshot }} />
    </Suspense>
  ) : snapshot.agentRoster?.state === 'ready' && (matrixLaunchNoticeKind(snapshot.readiness) === 'starting' || matrixLaunchNoticeKind(snapshot.readiness) === 'blocked') ? (
    <MatrixLaunchNotice cloudOnly={cloudOnly} fail={fail} name={matrixPrimaryAgentName(snapshot, shell.assistantName)} onBackToAtum={switchDefaultToAtum} onOwnModel={openOwnModel} onPlanSignIn={openPlanSignIn} snapshot={snapshot} variant="panel" />
  ) : (
    <EmptyState className="m-auto p-8" description={copy.noRoomHelp} title={copy.noRoom} />
  ))

  const statusStack = (
    <div className="mx-auto w-full max-w-[700px] shrink-0 px-10 empty:hidden" data-matrix-status-stack>
      {callExperience && (
        <Suspense fallback={null}>
          <LazyCallJoinBanner roomId={room && !room.assistant && !isCompanyRoom(room) && !isCompanyConversationRoom(room) ? room.id : undefined} />
        </Suspense>
      )}
      <ConversationRetryLine
        onRetry={() => {
          if (!snapshot.identity || !profileAgent) { return }
          void window.atumMatrix.command({ kind: 'agentConversation', identity: snapshot.identity, agentId: profileAgent.userId, action: 'retry', ...(profileAgent.conversation?.proposed ? { roomId: profileAgent.conversation.proposed } : {}) }).catch(fail)
        }}
        view={!founderDraftShown && !workplaceActive && !driveActive && !appDestination ? profileAgent?.conversation : undefined}
      />
      {snapshot.security?.verification && (
        <Suspense fallback={null}>
          <LazyVerificationPrompt snapshot={snapshot} />
        </Suspense>
      )}
      {snapshot.deviceIsolation?.value === 'signed' && error === 'identity_review' && !settingsOpen && (
        <Suspense fallback={null}>
          <LazyMatrixPeerIdentityPanel onResolved={() => setError(cur => (cur === 'identity_review' ? null : cur))} snapshot={snapshot} />
        </Suspense>
      )}
      {!workplaceActive && !driveActive && !appDestination && (
        <>
          {snapshot.roomId && Boolean(snapshot.terminals?.length) && Boolean(window.atumMatrix.terminals) && (
            <Suspense fallback={null}>
              <LazyMatrixTerminalOffers onOpened={(id, scope) => { setTerminalRequest({ id, scope, serial: Date.now() }); openWorkspace() }} scope={currentWorkbenchScope} snapshot={snapshot} />
            </Suspense>
          )}
          {snapshot.webPreview && (
            <Suspense fallback={null}>
              <LazyMatrixWebPreviewOfferCard full={workspaceTabCount >= 32} offer={snapshot.webPreview} onOpened={value => { setBrowserRequest(value); openWorkspace() }} roomId={snapshot.roomId} scope={currentWorkbenchScope} />
            </Suspense>
          )}
        </>
      )}
      {(error || (snapshot.error && snapshot.error !== 'matrix_disk_full')) && (
        <NoticeBand role={error === 'invitation_blocked_not_declined' ? 'alert' : 'status'} tone={error === 'invitation_blocked_not_declined' ? 'failure' : 'notice'}>
          <span className="flex items-start gap-2" data-matrix-failure={error ?? undefined}>
            <span className="min-w-0 flex-1">{notice}</span>
            {error && !snapshot.error && failureRetry && <Button className="-my-0.5 shrink-0" data-matrix-failure-retry onClick={() => { setError(null); failureRetry.run() }} size="sm" type="button" variant="text">{chat.retry}</Button>}
            {error && !snapshot.error && (
              <Tip label={chat.dismiss}><button aria-label={chat.dismiss} className="atum-icon-btn -my-0.5 size-6 shrink-0" onClick={() => setError(null)} type="button"><X aria-hidden className="size-3.5" /></button></Tip>
            )}
          </span>
        </NoticeBand>
      )}
      {snapshot.agentCleanupRequired && <NoticeBand tone="notice">{copy.enrollmentOrphaned}</NoticeBand>}
      <MatrixDeviceHealthNotice snapshot={{ deviceAccessRepair: snapshot.deviceAccessRepair, deviceDamaged: snapshot.deviceDamaged, ownerDeviceRepair: snapshot.ownerDeviceRepair }} />
      {approvalSheetMounted && (
        <Suspense fallback={null}>
          <LazyMatrixApprovalSheet open={approvalSheet.open} snapshot={snapshot} />
        </Suspense>
      )}
      {setupCooldown && <NoticeBand role="status" tone="notice">{setupCooldown.title} {setupCooldown.help}</NoticeBand>}
    </div>
  )

  const renderRoomTitle = (activeRoom: MatrixRoom) =>
    notesSelfBound ? teamSpacePersonalChatCopy(locale).you
      : isCompanyPrivateCosClaim(activeRoom) ? <span data-matrix-private-cos-title><Suspense fallback={null}><LazyCompanyBotNameFor accountKey={teamAccountKey} companyId={activeRoom.companyPrivateCos?.companyId} /></Suspense></span>
      : workplaceOnScreen && isCompanyConversationRoom(activeRoom) ? <ConversationTitleFor accountKey={teamAccountKey} fallback={chatTitle(activeRoom)} room={activeRoom} />
      : workplaceOnScreen && activeRoom.companyChannel ? <ChannelTitleFor accountKey={teamAccountKey} fallback={chatTitle(activeRoom)} room={activeRoom} />
      : !workplaceOnScreen && roomBot ? roomBot.bot!.display_name
      : !workplaceOnScreen && activeRoom.assistant ? (profileAgent ? matrixRosterAgentName(profileAgent, shell.assistantName) : activeRoom.name)
      : chatTitle(activeRoom)

  const agentHeaded = Boolean(!roomBot && profileAgent && conversationShellVisible && !driveActive && !appDestination)
  const agentTitleNode = profileAgent?.title ? <span className="truncate text-[0.8125rem] text-(--atum-ink-faint)" data-matrix-agent-title>{profileAgent.title}</span> : null

  const headerIdentityCore = (
    <>
      {teamSpaceChannelHeaded && !driveActive && !appDestination && room && (
        notesSelfBound ? (
          <Tip label={teamSpacePersonalChatCopy(locale).personalNotes}><span className="grid size-[22px] shrink-0 place-items-center"><OwnAvatar className="size-[22px] rounded-(--atum-r-avatar) text-xs" snapshot={snapshot} /></span></Tip>
        ) : room.companyChannel ? (
          <span aria-hidden className="-me-1.5 grid size-[22px] shrink-0 place-items-center text-(--atum-ink)" data-matrix-channel-glyph><ChannelGlyphFor accountKey={teamAccountKey} className="size-3.5" room={room} /></span>
        ) : isCompanyPrivateCosClaim(room) ? (
          <span aria-hidden className="grid size-[22px] shrink-0 place-items-center" data-matrix-private-cos-face><Suspense fallback={null}><LazyPrivateCosFaceFor accountKey={teamAccountKey} className="size-[22px] text-[0.625rem] leading-none" room={room} /></Suspense></span>
        ) : isCompanyConversationRoom(room) ? (
          <span aria-hidden className="grid size-[22px] shrink-0 place-items-center text-(--atum-ink-muted)" data-matrix-conversation-glyph><ConversationFaceFor accountKey={teamAccountKey} className="size-[22px] text-[0.625rem] leading-none" room={room} /></span>
        ) : roomBot ? (
          <AppCatalogAvatar app={roomBot} className="size-[22px] shrink-0 rounded-lg text-xs" locale={locale} />
        ) : profileAgent ? (
          <MatrixProfileAvatar avatarUrl={profileAgent.avatarUrl} brand={profileAgent.isDefault} className="size-[22px] shrink-0 rounded-lg text-xs" id={profileAgent.principal} mark={profileAgent.mark} name={matrixRosterAgentName(profileAgent, shell.assistantName)} profile={profileAgent.profile} scopeKey={`${snapshot.identity?.userId}/${snapshot.identity?.deviceId}`} target={{ kind: 'agent', principal: profileAgent.principal }} />
        ) : (
          <AtumAssistantAvatar className="size-[22px] shrink-0 rounded-lg text-xs" id={room.agentPrincipal ?? room.id} name={room.name} />
        )
      )}
      {driveActive && <Suspense fallback={null}><LazyMatrixDriveTitle /></Suspense>}
      <span className={cn('truncate [font:var(--ak-t-headline)]', teamSpaceChannelHeaded ? 'max-w-40 shrink-0' : 'max-w-full shrink-0')} hidden={driveActive}>
        {driveActive ? null
          : workplaceOnScreen ? (teamSpaceChannelHeaded && room ? renderRoomTitle(room) : null)
          : appDestination ? (selectedApp ? appLocalizedCopy(selectedApp.name, locale, selectedApp.app) : snapshot.destination?.kind === 'discover' ? shell.discover : null)
          : conversationShellVisible && room ? renderRoomTitle(room)
          : founderDraftShown ? founderCopy.name
          : copy.title}
      </span>
      {!agentHeaded && agentTitleNode}
      {room?.companyChannel && !driveActive && !appDestination && teamSpaceChannelHeaded && <ChannelHeaderMetaFor accountKey={teamAccountKey} room={room} />}
      {conversationShellVisible && room && !driveActive && !appDestination && (
        <>
          <MatrixGroupHeaderTopic room={room} snapshot={snapshot} />
          <MatrixDirectAssistantAttribution room={room} snapshot={snapshot} />
        </>
      )}
    </>
  )

  const privateCosProfile = room?.companyPrivateCos && isCompanyPrivateCosClaim(room) && conversationHeaderShown
    ? { accountKey: teamAccountKey, companyId: room.companyPrivateCos.companyId, roomId: room.id }
    : undefined

  return (
    <>
      <div className="contents" data-matrix-shell-layer inert={settingsOpen || startupActive || profileEditorOpen || assistantCardOpen || paletteVisible || undefined}>
        {callExperience && (
          <Suspense fallback={null}><LazyCallExperienceHost currentRoomId={visibleChatRoomId} onOpenRoom={roomId => goToNav({ screen: 'chat', roomId })} /></Suspense>
        )}
        {room && !founderDraftShown && conversationShellVisible && !driveActive && !appDestination && !workOnScreen && (
          <a className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-1/2 focus:z-[300] focus:-translate-x-1/2 focus:rounded-(--atum-r-button) focus:bg-(--atum-ink) focus:px-3 focus:py-1.5 focus:text-(length:--atum-t-control) focus:text-(--atum-on-accent)" data-matrix-skip-link href="#matrix-composer" onClick={e => { e.preventDefault(); focusMatrixComposer() }}>
            {chat.skipToComposer}
          </a>
        )}
        {accountConnect && (
          <Suspense fallback={null}>
            <LazyAccountConnectSheet onLeave={() => { setSettingsOpen(false); setAccountMenuOpen(false); setMobileOpen(false); closeAssistantCard() }} />
          </Suspense>
        )}
        <AtumShellFrame
          compact={compact}
          main={() => [
            workOnScreen ? null : (
              <section
                className={cn('flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden', conversationLook?.ground && (conversationLook.tone === 'dark' ? 'ak-dark' : 'ak-light'))}
                data-atum-chat data-atum-look={conversationLook?.ground ? 'pack' : undefined}
                data-atum-look-colors={conversationLook?.hasIdentityColors ? true : undefined}
                data-atum-look-tokens={conversationLook?.tokens ? true : undefined}
                data-atum-look-tone={conversationLook?.tone}
                inert={workspaceOverFrame || undefined} key="conversation" style={conversationLook?.style}
              >
                <AtumMainHeaderSurface
                  actions={
                    <>
                      {!workplaceActive && !driveActive && !appDestination && !profileAgent?.home && profileAgent?.executionPolicy && window.atumMatrix.executionPolicy && !cloudOnly && profileAgent.executionPolicy.policy.order.filter(id => id !== 'cloud').length > 1 && (
                        <Suspense fallback={null}>
                          <LazyMatrixExecutionPolicyControl agentPrincipal={profileAgent.principal} bridge={window.atumMatrix.executionPolicy} cloudOnly={cloudOnly} memoryNote={profileAgent.memoryNote} view={profileAgent.executionPolicy} />
                        </Suspense>
                      )}
                      {conversationHeaderShown && room && (
                        <ConversationHeaderActions
                          appearance={lookAppearance}
                          currentLook={conversationLook?.selection ?? { v: 1, background: { kind: 'default' } }}
                          fail={fail} key={`conversation:${room.id}`}
                          lookPickerRequest={panelLookRequest?.roomId === room.id ? panelLookRequest.serial : undefined}
                          onLookPreview={look => setLookPreview({ roomId: room.id, look })}
                          onPins={snapshot.pinnedMessages ? togglePinnedMessages : undefined}
                          onThreads={companyChannelBound && threadRoom ? () => (currentThreadView ? setThreadView(null) : openThreads()) : undefined}
                          pinsOpen={pinsOpen}
                          search={chatShown ? <MatrixChatSearchHost key={`search:${room.id}`} openRef={chatSearchOpen} roomId={room.id} /> : undefined}
                          snapshot={roomView} threadsOpen={Boolean(currentThreadView)}
                        />
                      )}
                      <div className="flex items-center empty:hidden" data-atum-page-mode />
                      {neutralPanelScreen && !workspaceOpen ? (
                        <Tip label={neutralPanelOpen ? rightPanelToggleCopy(locale).hide : rightPanelToggleCopy(locale).show}>
                          <button aria-label={neutralPanelOpen ? rightPanelToggleCopy(locale).hide : rightPanelToggleCopy(locale).show} aria-pressed={neutralPanelOpen} className="atum-icon-btn relative size-7" data-matrix-side-panel-opens="neutral" onClick={() => setMatrixRightPanel(neutralPanelScreen, !neutralPanelOpen)} ref={workspaceOpener} type="button">
                            <LayoutSidebarRight aria-hidden className="size-[1.0625rem]" strokeWidth={1.6} />
                          </button>
                        </Tip>
                      ) : !workspaceOpen ? (
                        <Tip label={conversationInfo ? personInfoCopy.showInfo : panelOpensInfo ? rightPanelToggleCopy(locale).show : workbenchCopy.showPanel}>
                          <button aria-expanded={false} aria-label={conversationInfo ? personInfoCopy.showInfo : panelOpensInfo ? rightPanelToggleCopy(locale).show : workbenchCopy.showPanel} className="atum-icon-btn relative size-7" data-matrix-side-panel-opens={panelOpensInfo ? 'info' : 'workbench'} data-workspace-tab-count={workspaceTabCount} onClick={openSidePanel} ref={workspaceOpener} type="button">
                            <LayoutSidebarRight aria-hidden className="size-[1.0625rem]" strokeWidth={1.6} />
                            {workspaceTabCount > 0 && <span aria-hidden className="absolute -top-0.5 -right-0.5 grid h-3.5 min-w-3.5 place-items-center rounded-full bg-(--atum-ink) px-1 text-[0.5625rem] leading-none font-semibold text-(--atum-on-accent)">{workspaceTabCount}</span>}
                          </button>
                        </Tip>
                      ) : null}
                    </>
                  }
                  className={conversationLook?.ground ? (lookAppearance === 'dark' ? 'ak-dark' : 'ak-light') : undefined}
                  leadsRow={titleBarLeads} reserveOverlay={facts.overlayWidth > 0}
                  windowControls={
                    <div className="flex flex-1 items-center gap-2" data-atum-leading-cluster>
                      <AtumWindowControlsSurface onToggleSidebar={workplaceOnScreen ? toggleTeamSpaceSidebar : toggle} reserveLights={reserveLights} showSidebarToggle={!workplaceOnScreen || !compact} sidebarLabel={workplaceOnScreen ? (teamSpaceSidebarHidden ? t.atum.chat.openSidebar : t.atum.chat.closeSidebar) : sidebarToggleLabel} />
                      <span className="flex-1" data-atum-leading-spacer />
                      <MatrixNavArrows />
                    </div>
                  }
                >
                  <div className="flex min-w-0 flex-1 items-center gap-2.5" data-matrix-header-identity>
                    {conversationShellVisible && !driveActive && !appDestination && ((room && isFounderRoom(snapshot, room.id)) || founderDraftShown) ? (
                      <FounderHeaderIdentity />
                    ) : privateCosProfile ? (
                      <Suspense fallback={headerIdentityCore}>
                        <LazyCompanyBotProfileButton className="atum-header-identity -ms-1.5 flex min-w-0 items-center gap-2.5 rounded-lg px-1.5 py-0.5" data-matrix-private-cos-profile target={privateCosProfile}>{headerIdentityCore}</LazyCompanyBotProfileButton>
                      </Suspense>
                    ) : roomBot && conversationShellVisible && !driveActive && !appDestination ? (
                      <button aria-label={appCopy.menu + ' ' + roomBot.bot!.display_name} className="atum-header-identity -ms-1.5 flex min-w-0 items-center gap-2.5 rounded-lg px-1.5 py-0.5" data-matrix-app-functions onClick={() => openWorkspace()} type="button">{headerIdentityCore}</button>
                    ) : agentHeaded && profileAgent ? (
                      <>
                        <button aria-describedby={titlePlaceDescribes ? 'matrix-header-agent-place' : undefined} aria-label={assistantCardCopy.sheetLabel(matrixRosterAgentName(profileAgent, shell.assistantName))} className="atum-header-identity -ms-1.5 flex min-w-0 items-center gap-2.5 rounded-lg px-1.5 py-0.5" data-matrix-header-card onClick={() => openAssistantCard({ kind: 'agent', principal: profileAgent.principal })} type="button">{headerIdentityCore}</button>
                        {titlePlaceShown && (
                          <span className="-ms-2.5 flex shrink-0 items-center empty:hidden [-webkit-app-region:no-drag]" data-matrix-title-place>
                            <MatrixAgentTitlePlace accountUserId={snapshot.identity?.userId} agent={profileAgent} cloudOnly={cloudOnly} labelId="matrix-header-agent-place" />
                          </span>
                        )}
                        {agentTitleNode}
                      </>
                    ) : headerIdentityCore}
                    {conversationShellVisible && !founderDraftShown && !driveActive && !appDestination && notesSelfBound && (
                      <Tip label={teamSpacePersonalChatCopy(locale).personalNotes}><span className="min-w-0 flex-1 truncate text-[0.8125rem] text-(--atum-ink-muted)" data-matrix-notes-self-subtitle>{teamSpacePersonalChatCopy(locale).personalNotes}</span></Tip>
                    )}
                    {conversationShellVisible && !founderDraftShown && !driveActive && !appDestination && room?.assistant && !profileAgent?.executionPolicy && (
                      <span className="min-w-0 flex-1 truncate text-[0.8125rem] text-(--atum-ink-muted)" data-matrix-chat-subtitle>{chatTitle(room)}</span>
                    )}
                  </div>
                </AtumMainHeaderSurface>
                {!workplaceActive && statusStack}
                {!workplaceActive && !driveActive && snapshot.apps && (appDestination || appsMounted) && (
                  <Suspense fallback={null}>
                    <LazyMatrixApps fail={fail} obstructed={drawerOpen || overlaid || anyAgentPrompts(snapshot) || isMatrixVerificationPending(snapshot.security?.verification)} shelfChips={compact || !sidebarShowing} snapshot={snapshot} storeNavigation={storeNavigation} />
                  </Suspense>
                )}
                {driveActive ? (
                  <Suspense fallback={null}>
                    <LazyMatrixDrive
                      bridge={window.atumMatrix.drive} destination={driveDestination} onAskAbout={askAtumRoom ? askAtumAbout : undefined}
                      onDestinationChange={setDriveDestination}
                      onPreview={row => { setDrivePreviewRequest(cur => ({ ...row, scope: currentWorkbenchScope, serial: (cur?.serial ?? 0) + 1 })); openWorkspace() }}
                      onUseInConversation={driveTaskScope ? leaveSideViews : undefined} taskScope={driveTaskScope}
                    />
                  </Suspense>
                ) : workplaceActive ? (
                  <Suspense fallback={null}>
                    <LazyMatrixWorkspace
                      channelContent={companyChannelContentAuthorized || companyNotesSelfBound ? conversationContent : undefined}
                      cloudOnly={cloudOnly} comingSoon={teamSpaceSoon && !settingsTrip}
                      exitTo={settingsTrip?.from === 'store' ? 'store' : settingsTrip && settingsTrip.from !== 'chat' ? 'settings' : 'chat'}
                      initialHub={settingsTrip?.hub} initialPage={workplacePage}
                      key={settingsTrip ? `settings:${settingsTrip.serial}` : 'workplace'}
                      notices={statusStack}
                      obstructed={drawerOpen || overlaid || anyAgentPrompts(snapshot) || isMatrixVerificationPending(snapshot.security?.verification) || workspaceOverFrame}
                      onChannelVisibilityChange={setTeamSpaceTranscriptVisible}
                      onExit={settingsTrip ? () => {
                        setWorkplacePage(undefined); setWorkplaceActive(false); setSettingsTrip(undefined)

                        if (settingsTrip.from === 'store') { $matrixStoreShelfRequest.set('skills') }
                        else if (settingsTrip.from !== 'chat') { setSettingsPane('advanced'); setSettingsOpen(true) }
                      } : workplaceOnRail ? undefined : () => { setWorkplacePage(undefined); setWorkplaceActive(false) }}
                      onMessageLinkFailure={kind => fail(new Error(kind === 'membership' ? 'matrix_message_link_membership' : 'matrix_message_link_unavailable'))}
                      onOpenConversation={target => setThreadView(target.threadRootId ? { roomId: target.roomId, filter: 'recent', rootId: target.threadRootId } : null)}
                      onOpenDrive={() => { setWorkplacePage(undefined); setWorkplaceActive(false); setDriveActive(true) }}
                      onOpenRoutines={window.atumMatrix.routines ? agentPrincipal => { setWorkplacePage(undefined); setWorkplaceActive(false); openAssistantCard({ kind: 'agent', principal: agentPrincipal }) } : undefined}
                      onOpenStore={snapshot.apps ? () => { setWorkplacePage(undefined); setWorkplaceActive(false); void runMatrixCommand({ kind: 'discoverApps' }).catch(fail) } : undefined}
                      preferredAgentPrincipal={settingsTrip?.agentPrincipal ?? activeAgentPrincipal} snapshot={snapshot}
                    />
                  </Suspense>
                ) : companyChannelBound || teamSpaceSelected ? (
                  <EmptyState className="m-auto p-8" description={copy.noRoomHelp} title={copy.noRoom} />
                ) : conversationContent}
              </section>
            ),
            (workOnScreen || work?.guest) && work && window.atumMatrix.work ? (
              <Suspense fallback={null} key="work">
                <LazyWorkScreen
                  active={workOnScreen} bridge={window.atumMatrix.work} leadsRow={titleBarLeads} onAddProtons={openTopUp}
                  owner={snapshot.identity?.userId} projection={work} reserveOverlay={facts.overlayWidth > 0}
                  windowControls={
                    <div className="flex flex-1 items-center gap-2" data-atum-leading-cluster>
                      <AtumWindowControlsSurface onToggleSidebar={() => void window.atumMatrix.work?.runCommand?.('sidebar.toggle').catch(() => false)} reserveLights={reserveLights} showSidebarToggle={work.view === 'ready' && Boolean(window.atumMatrix.work.runCommand)} sidebarLabel={workBand.toggleSidebar} />
                      <span className="flex-1" data-atum-leading-spacer />
                      <MatrixNavArrows />
                    </div>
                  }
                />
              </Suspense>
            ) : null
          ]}
          navigation={
            <MatrixRailNavigation
              accountMenuOpen={accountMenuOpen} changeDestination={changeDestination} fail={fail}
              onAccountMenuOpenChange={setAccountMenuOpen} onOpenAttention={openAttention}
              onOpenProtons={openProtons} onOpenSettings={openSettings} onTopUp={openTopUp}
              phone={phone} railDestination={railDestination} snapshot={snapshot}
              storeOpen={storeOpen} surfaces={surfaces} work={work} workOnScreen={workOnScreen}
              workplaceBadge={workplaceBadge} workplaceOnRail={workplaceOnRail}
            />
          }
          onCloseRosterDrawer={() => setDrawerOpen(false)}
          roster={driveActive ? driveRoster : roster}
          rosterDrawerCloseLabel={copy.cancel}
          rosterDrawerLabel={storeOpen ? shell.discover : t.atum.roster.title}
          rosterDrawerOpen={drawerOpen && !workplaceOnScreen && !workOnScreen}
          screen={railDestination}
          sidebarShowing={sidebarShowing && !workplaceOnScreen && !workOnScreen}
          workspace={motion => (
            <>
              {chatInfoShown && conversationInfo && room && (
                <Suspense fallback={null}>
                  <LazyMatrixPersonInfoPanel
                    compact={compact} expanded={workspaceExpanded} fail={fail} hidden={false} info={conversationInfo} motion={motion}
                    onClose={() => { setMatrixRightPanel('chat', false); closeWorkspace() }} onExpand={setWorkspaceExpanded}
                    onPercentChange={setWorkspacePercent} onWidthChange={setSidePanelWidth} percent={workspacePercent}
                    personalContactsActive={personalContactsActive} preferredWidth={sidePanelWidth} room={room} snapshot={snapshot}
                    threadPreview={conversationInfo.kind === 'group' && snapshot.threads ? <GroupThreadPreview onOpen={openThreads} threads={snapshot.threads} /> : undefined}
                    windowControls={compactWindowControls}
                  />
                </Suspense>
              )}
              <Suspense fallback={null}>
                <LazyMatrixWorkbench
                  {...(agentRequest ? { deskRequest: agentRequest.serial, agentFocus: agentRequest.focus } : {})}
                  appRouteRequest={appRouteRequest} browserRequest={browserRequest} compact={workbenchCompact}
                  documentRequest={documentRequest} driveRequest={drivePreviewRequest} expanded={workspaceExpanded}
                  hidden={!chatWorkspaceShown || personInfoShown} motion={motion}
                  obstructed={drawerOpen || overlaid || anyAgentPrompts(snapshot)}
                  onAppRouteRequestConsumed={serial => setAppRouteRequest(cur => (cur?.serial === serial ? undefined : cur))}
                  onAskDrivePreview={driveTaskScope ? request => {
                    selectMatrixDriveFile(request.id, request.name, 'read'); leaveSideViews(); setDrivePreviewRequest(undefined); closeWorkspace()
                    requestAnimationFrame(() => focusMatrixComposer({ ifIdle: true }))
                  } : undefined}
                  onBrowserUpdateRestored={restoreBrowserWorkspace} onClose={closeSidePanel}
                  onConversationBackground={conversationHeaderShown && room ? () => setPanelLookRequest(prev => ({ roomId: room.id, serial: (prev?.serial ?? 0) + 1 })) : undefined}
                  onConversationFail={fail} onDriveRequestClose={() => setDrivePreviewRequest(undefined)} onExpand={setWorkspaceExpanded}
                  onOpenDrive={() => { setSettingsTrip(undefined); setWorkplacePage(undefined); setWorkplaceActive(false); setDriveActive(true) }}
                  onPanelContext={setPanelContext} onPercentChange={setWorkspacePercent} onScreenActiveChange={setScreenTabActive}
                  onScreenRequestConsumed={serial => setScreenRequest(cur => (cur?.serial === serial ? undefined : cur))}
                  onTabCountChange={reportWorkspaceTabs} onWidthChange={setSidePanelWidth} percent={workspacePercent}
                  preferredWidth={sidePanelWidth}
                  screenPreferBrowser={Boolean(screenRequest && screenRequest.scope === screenScope && screenRequest.browser)}
                  screenRequest={screenRequest && screenRequest.scope === screenScope ? screenRequest.serial : undefined}
                  screenRunning={screenActive}
                  screenTakeRequest={screenRequest && screenRequest.scope === screenScope && screenRequest.take ? screenRequest.serial : undefined}
                  screenTransport={deskEligible && screenShown ? screenTransport : null}
                  snapshot={snapshot} terminalRequest={terminalRequest} windowControls={compactWindowControls}
                />
              </Suspense>
            </>
          )}
          workspaceInSplit={chatWorkspaceShown && !chatWorkspaceOverFrame}
          workspaceOpen={chatWorkspaceShown}
          workspaceOverFrame={chatWorkspaceOverFrame}
          workspacePercent={workspacePercent}
          workspaceSubject={currentWorkspaceScope}
        />
      </div>
      {(paletteVisible || paletteEverOpened) && (
        <Suspense fallback={null}>
          <LazyMatrixCommandPalette
            actions={paletteVisible ? paletteActions : []}
            onCloseAutoFocus={event => {
              event.preventDefault()

              if (!paletteOwnerLive.current) { return }
              const next = paletteFocusTarget.current; paletteFocusTarget.current = null

              if (paletteFocusFrame.current !== null) { cancelAnimationFrame(paletteFocusFrame.current) }
              paletteFocusFrame.current = requestAnimationFrame(() => {
                if (next) { next() }
                else if (!paletteBlocked) {
                  const back = paletteReturnFocus.current

                  const visible = back?.isConnected && back !== document.body && !back.closest('[hidden], [inert]')

                  ;(visible ? back : document.querySelector<HTMLElement>('[data-matrix-rail-account]'))?.focus()
                }
              })
            }}
            onOpenChange={open => { if (open) { setPaletteEverOpened(true) } setPaletteOpen(open) }}
            onOpenSettings={openSettings}
            open={paletteVisible}
          />
        </Suspense>
      )}
      <Suspense fallback={null}>
        <LazyMatrixSettingsSheet
          cloudOnly={cloudOnly} fail={fail} onClose={() => setSettingsOpen(false)}
          onEditProfile={window.atumMatrix.profiles ? () => { setSettingsOpen(false); setProfileEditor({ target: { kind: 'human' }, name: ownName }) } : undefined}
          onOpenAdvancedPage={(page, agentPrincipal) => { setSettingsOpen(false); setDriveActive(false); setSettingsTrip(trip => ({ agentPrincipal, serial: (trip?.serial ?? 0) + 1 })); setWorkplacePage(page); setWorkplaceActive(true) }}
          onOpenTeamSpace={workplaceOnRail ? () => changeDestination('workplace') : undefined}
          onPaneChange={pane => { setSettingsPane(pane);

 if (pane === 'protons' || pane === 'billing') { refreshWallet() } }}
          open={settingsOpen} pane={settingsPane}
          protons={snapshot.wallet ? { data: snapshot.wallet, history: walletHistory, onAbout: matrixInAppTopUp(snapshot) ? () => void window.atumMatrix.openTopUp().catch(fail) : undefined, onLoadMore: walletHistory.loadMore, onTopUp: openTopUp } : undefined}
          snapshot={snapshot}
        />
      </Suspense>
      {profileEditor && snapshot.identity && (
        <Suspense fallback={null}>
          <LazyMatrixProfileEditor
            name={profileEditor.name}
            onCloseAutoFocus={event => { event.preventDefault(); requestAnimationFrame(() => document.querySelector<HTMLButtonElement>('[data-matrix-rail-account]')?.focus()) }}
            onOpenChange={open => { if (!open) { setProfileEditor(null) } }}
            open={profileEditorOpen}
            scopeKey={`${snapshot.identity.userId}:${snapshot.identity.deviceId}:${snapshot.petScope ?? ''}`}
            target={profileEditor.target}
          />
        </Suspense>
      )}
      <AssistantCardHost compact={compact} inPanel={principal => Boolean(matrixAssistantPanelRoom(snapshot, principal))} openChat={rosterOpen.current} snapshot={snapshot} />
      {(workplaceOnScreen || Boolean(room?.companyChannel || room?.companyConversation || room?.companyPrivateCos)) && (
        <Suspense fallback={null}>
          <LazyCompanyBotProfileHost accountKey={teamAccountKey} compact={compact} roomId={snapshot.roomId ?? undefined} />
        </Suspense>
      )}
      {mobileOpen && (
        <Suspense fallback={null}>
          <LazyMatrixMobileSetup onOpenChange={setMobileOpen} open={mobileOpen} snapshot={snapshot} />
        </Suspense>
      )}
    </>
  )
}

function AssistantSetupCard({ state }: { state: MatrixSnapshot['assistantSetup'] }) {
  const shell = useI18n().t.matrixShell
  const chat = useChatCopy()
  const [pending, setPending] = useState(false)

  if (state === 'working' || pending) {
    return <div className="mb-2 flex items-center gap-2 px-2 py-1.5 text-sm" role="status"><Loader size="sm" /><span>{shell.assistantSetupWorking}</span></div>
  }

  return (
    <div className="atum-glass-card mb-2 grid gap-2.5 p-3" data-matrix-setup-card>
      <p className={`text-(length:--atum-t-control) ${state === 'failed' ? 'text-(--atum-danger)' : 'text-(--atum-ink-soft)'}`}>{state === 'failed' ? shell.assistantSetupFailed : chat.setupLead}</p>
      <Button className="w-full" onClick={() => { setPending(true); void window.atumMatrix.setupAssistant().catch(() => {}).finally(() => setPending(false)) }}>
        {state === 'failed' ? chat.setupRetry : chat.setupNow}
      </Button>
    </div>
  )
}
