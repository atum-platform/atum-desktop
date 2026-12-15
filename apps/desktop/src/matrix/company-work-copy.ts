import { type Locale, useI18n } from '@/i18n'

/**
 * Company Work (`REQ-SPACE-WORK-SPLIT-01` Phase 2, `atum.company-work/1`) words for Team Space › Work, the
 * host card and the custody dialogs, in all five desktop locales. Every string is the locked Neon copy
 * (`copy-space-work-split-phase2-v1-20261214`, 2026-12-14) verbatim and NFC-normalized: 279 keys in seven
 * sections, shared 1:1 with Mobile `M1`. The mobile design export reads it as
 * `src.matrix.company-work-copy.copies.*`.
 *
 * Parameterized strings keep the locked iOS positional tokens (`%1$@`, `%2$@` for text, `%1$lld` for
 * numbers); `formatCompanyWorkCopy` and the typed helpers below fill them. Nothing here is improvised.
 *
 * v1 honesty (G-ACP HOLD): there is no remote Allow once or Answer string; pending requests offer Deny and
 * Review on host only.
 */
export interface CompanyWorkCopy {
  // Section 1 · Team Space Work entry, project access, empty and error states
  navTitle: string
  paneTitle: string
  paneSubtitle: string
  refreshAction: string
  refreshingLabel: string
  retryAction: string
  cancelAction: string
  closeAction: string
  confirmAction: string
  doneAction: string
  entryLoading: string
  entryWorkOffTitle: string
  entryWorkOffBody: string
  entryWorkOffAdminBody: string
  entryTurnOnWorkAction: string
  entryNoHostTitle: string
  entryNoHostBody: string
  entryNoHostAdminBody: string
  entryHostListedSubtitle: string
  entryDeniedTitle: string
  entryDeniedBody: string
  entryErrorTitle: string
  entryErrorBody: string
  entrySetupMacTitle: string
  entrySetupMacBody: string
  entrySetupMacAction: string
  entryUpdateRequiredTitle: string
  entryUpdateRequiredBody: string
  projectHeaderLabel: string
  projectBadge: string
  projectOnProjectHint: string
  projectNotMemberBadge: string
  projectNotMemberTitle: string
  projectNotMemberBody: string
  projectNotMemberAdminNote: string
  projectErrorTitle: string
  projectErrorBody: string
  // Section 2 · Host card, host mode on the host Mac, custody dialogs
  hostCardSectionTitle: string
  hostCardProjectLabel: string
  hostCardCustodianLabel: string
  hostCardLastSeenLabel: string
  hostCardYourAccessLabel: string
  hostCardAccessRead: string
  hostCardAccessReply: string
  hostCardAccessOwnerAdmin: string
  hostCardTeammateDisclosure: string
  hostStatusReady: string
  hostCardReadyBody: string
  hostStatusSuspendedWorkOff: string
  hostCardSuspendedWorkOffBody: string
  hostStatusSuspendedNeedsAdmin: string
  hostCardSuspendedNeedsAdminBody: string
  hostStatusReleased: string
  hostCardReleasedBody: string
  hostStatusEraseAuthorized: string
  hostCardEraseAuthorizedBody: string
  hostStatusLost: string
  hostCardLostBody: string
  hostStatusOffline: string
  hostCardOfflineLastSeen: string
  hostCardOfflineBody: string
  hostStatusNeedsUpdate: string
  hostCardNeedsUpdateBody: string
  hostStatusUnavailable: string
  hostCardUnavailableBody: string
  hostModeNotDesignatedTitle: string
  hostModeNotDesignatedBody: string
  hostModeDesignatingTitle: string
  hostModeDesignatingBody: string
  hostModeActiveTitle: string
  hostModeActiveBody: string
  hostModeSuspendedTitle: string
  hostModeSuspendedBody: string
  hostModeSealedTitle: string
  hostModeSealedBody: string
  hostModeCleanupPendingTitle: string
  hostModeCleanupPendingBody: string
  hostModeCleanupCompleteAction: string
  hostModeCleanupErasingStatus: string
  hostModeErasedTitle: string
  hostModeErasedBody: string
  hostModeRefusedOtherProjectTitle: string
  hostModeRefusedOtherProjectBody: string
  hostModeRefusedPolicyLinkTitle: string
  hostModeRefusedPolicyLinkBody: string
  hostModeErrorTitle: string
  hostModeErrorBody: string
  personalWorkLockedOnCompanyHostTitle: string
  personalWorkLockedOnCompanyHostBody: string
  personalWorkReacceptAfterEraseTitle: string
  personalWorkReacceptAfterEraseBody: string
  personalWorkReacceptAction: string
  designateAction: string
  designateDialogTitle: string
  designateDialogBody: string
  designateBulletDedicatedAccount: string
  designateBulletPersonalSeparated: string
  designateBulletOneProjectOnly: string
  designateBulletCompanyPays: string
  designateCustodyAttestationCheckbox: string
  designateConfirmAction: string
  designateConfirmingAction: string
  designateSuccessToast: string
  resumeAction: string
  resumeDialogTitle: string
  resumeDialogBody: string
  resumeConfirmAction: string
  resumeConfirmingAction: string
  resumeSuccessToast: string
  releaseAction: string
  releaseDialogTitle: string
  releaseDialogBody: string
  releaseConfirmAction: string
  releaseConfirmingAction: string
  releaseSuccessToast: string
  eraseAction: string
  eraseDialogTitle: string
  eraseDialogWarning: string
  eraseDialogBody: string
  eraseRequiresReleaseHint: string
  eraseConfirmAction: string
  eraseConfirmingAction: string
  eraseAuthorizedToast: string
  declareLostAction: string
  declareLostDialogTitle: string
  declareLostDialogWarning: string
  declareLostDialogBody: string
  declareLostConfirmAction: string
  declareLostConfirmingAction: string
  declareLostSuccessToast: string
  cleanupDialogTitle: string
  cleanupDialogBody: string
  cleanupConfirmAction: string
  cleanupConfirmingAction: string
  cleanupSuccessToast: string
  cleanupSupersededNotice: string
  // Section 3 · Thread list, thread detail, diff view, actor labels
  threadListTitle: string
  threadListLoading: string
  threadListEmptyTitle: string
  threadListEmptyBody: string
  threadListLiveBadge: string
  threadListRefreshing: string
  threadListCountOne: string
  threadListCountMany: string
  threadListUnavailableTitle: string
  threadListUnavailableBody: string
  threadListOfflineTitle: string
  threadListOfflineBody: string
  threadListDeniedTitle: string
  threadListDeniedBody: string
  threadDetailLoading: string
  threadDetailLiveBadge: string
  threadDetailRefreshing: string
  threadDetailReplacedTitle: string
  threadDetailReplacedBody: string
  threadDetailPartialBanner: string
  threadDetailWithdrawnTitle: string
  threadDetailWithdrawnBody: string
  threadDetailOfflineTitle: string
  threadDetailOfflineBody: string
  threadDetailUnavailableTitle: string
  threadDetailUnavailableBody: string
  threadHeaderHostOriginHint: string
  threadStatusRunning: string
  threadStatusWaiting: string
  threadStatusCompleted: string
  threadStatusStopped: string
  threadStatusFailed: string
  threadWorkedFor: string
  threadMobileViewExpiredBanner: string
  diffSectionTitle: string
  diffViewAction: string
  diffHideAction: string
  diffLoading: string
  diffEmpty: string
  diffSummaryFilesOne: string
  diffSummaryFilesCount: string
  diffTooLargeNotice: string
  diffDesktopOnlyNotice: string
  diffLoadError: string
  actorYou: string
  actorSentBy: string
  actorRoleOwner: string
  actorRoleAdmin: string
  actorRoleMember: string
  actorFormerMember: string
  actorUnknownMember: string
  actorRosterUnavailableHint: string
  // Section 4 · Requests and host-only approval disclosure (v1: Deny + Review on host)
  requestCardTitle: string
  requestQuestionCardTitle: string
  requestDenyAction: string
  requestDenyingAction: string
  requestDenyConfirmTitle: string
  requestDenyConfirmBody: string
  requestDenyConfirmAction: string
  requestReviewOnHostBadge: string
  requestReviewOnHostNote: string
  requestQuestionHostOnlyNote: string
  requestReadOnlyBadge: string
  requestReadOnlyNote: string
  requestStatusRecordedPending: string
  requestStatusDelivered: string
  requestStatusDeliveryFailed: string
  requestStatusDeniedByYou: string
  requestStatusDeniedByTeammate: string
  requestStatusResolvedByTeammate: string
  requestStatusResolvedAtHost: string
  requestStatusResolverUnknown: string
  requestStatusExpired: string
  requestStatusCancelled: string
  requestAlreadyResolvedNotice: string
  requestOutcomeUnknownNotice: string
  // Section 5 · Reply composer, queue, Stop run
  composerPlaceholder: string
  composerReadOnlyPlaceholder: string
  composerSendAction: string
  composerSending: string
  composerQueueHint: string
  replyStatusStarted: string
  replyStatusQueuedPosition: string
  replyQueuedBadge: string
  replyQueuedItemSubtitle: string
  replyStatusWithdrawnTitle: string
  replyStatusWithdrawnBody: string
  replyErrorQueueFull: string
  replyErrorFundingUnavailable: string
  replyErrorDailyLimit: string
  replyErrorPayerStopped: string
  replyErrorAuthorityDenied: string
  replyErrorFailedTextKept: string
  runEndedFundingNotice: string
  stopRunAction: string
  stopRunStoppingAction: string
  stopRunConfirmTitle: string
  stopRunConfirmBody: string
  stopRunConfirmAction: string
  stopRunSuccessToast: string
  stopRunStoppedByTeammate: string
  stopRunChangedNotice: string
  stopRunError: string
  // Section 6 · Owner and admin spend, Work switch, member authority
  settingsSectionTitle: string
  workSwitchLabel: string
  workSwitchDescription: string
  workSwitchTurnOffConfirmTitle: string
  workSwitchTurnOffConfirmBody: string
  workSwitchTurnOffConfirmAction: string
  workSwitchTurnedOnToast: string
  workSwitchTurnedOffToast: string
  spendSectionTitle: string
  spendStatusOn: string
  spendStatusOnDetail: string
  spendStatusOff: string
  spendStatusOffDetail: string
  spendStatusLowBalance: string
  spendStatusLowBalanceDetail: string
  spendStatusDailyLimit: string
  spendStatusDailyLimitDetail: string
  spendStatusPayerStopped: string
  spendStatusPayerStoppedDetail: string
  spendDailyPoolNote: string
  spendManageBillingAction: string
  memberAuthoritySectionTitle: string
  memberAuthoritySectionSubtitle: string
  memberAuthorityReadLabel: string
  memberAuthorityReadDescription: string
  memberAuthorityReplyLabel: string
  memberAuthorityDefaultBadge: string
  memberAuthorityReplyDescription: string
  memberAuthorityApproveLabel: string
  memberAuthorityApproveV1Note: string
  memberAuthoritySavedToast: string
  memberAuthoritySaveError: string
  // Section 7 · Shared session, network and action errors
  errorSessionExpiredTitle: string
  errorSessionExpiredBody: string
  errorSignInAgainAction: string
  errorRateLimited: string
  errorNetworkOffline: string
  errorUnavailableGeneric: string
  errorConflictReload: string
  errorActionUnavailable: string
}

const copies: Record<Locale, CompanyWorkCopy> = {
  en: {
    navTitle: 'Work',
    paneTitle: 'Company Work',
    paneSubtitle: 'Shared coding sessions running on your company Mac.',
    refreshAction: 'Refresh',
    refreshingLabel: 'Refreshing…',
    retryAction: 'Try again',
    cancelAction: 'Cancel',
    closeAction: 'Close',
    confirmAction: 'Confirm',
    doneAction: 'Done',
    entryLoading: 'Loading Company Work…',
    entryWorkOffTitle: 'Company Work is off',
    entryWorkOffBody: 'Shared coding sessions are currently turned off for this company. Ask an owner or admin to turn Company Work on.',
    entryWorkOffAdminBody: 'Turn on Company Work to designate a company Mac and let project members view and collaborate on coding sessions.',
    entryTurnOnWorkAction: 'Turn on Company Work',
    entryNoHostTitle: 'No company Mac set up yet',
    entryNoHostBody: 'This company doesn’t have a designated company Mac for Work yet. An owner or admin can set one up on a dedicated company Mac.',
    entryNoHostAdminBody: 'Designate a dedicated macOS login account on a company-controlled Mac for one project so teammates can view and reply to sessions.',
    entryHostListedSubtitle: '%1$@ on %2$@',
    entryDeniedTitle: 'Access denied',
    entryDeniedBody: 'You don’t have access to Company Work in this Team Space. If you think this is a mistake, check your company membership with an owner or admin.',
    entryErrorTitle: 'Couldn’t load Company Work',
    entryErrorBody: 'Something went wrong while checking Company Work status. Check your connection and try again.',
    entrySetupMacTitle: 'Set up this Mac to open Company Work',
    entrySetupMacBody: 'Register this Mac in your Atum account before viewing or replying to company coding sessions.',
    entrySetupMacAction: 'Set up this Mac',
    entryUpdateRequiredTitle: 'Update Atum to use Company Work',
    entryUpdateRequiredBody: 'Install the latest version of Atum to view and respond to shared company coding sessions.',
    projectHeaderLabel: 'Project',
    projectBadge: 'Project: %1$@',
    projectOnProjectHint: 'Showing shared threads for %1$@.',
    projectNotMemberBadge: 'Not on this project',
    projectNotMemberTitle: 'No Work project for you yet',
    projectNotMemberBody: 'You aren’t a member of the project running on this company Mac. Ask a company owner or admin to add you to the project to view its threads.',
    projectNotMemberAdminNote: 'Owners and admins also need to be added to the project before viewing its threads.',
    projectErrorTitle: 'Couldn’t load project access',
    projectErrorBody: 'We couldn’t verify which project you belong to right now. Check your connection and try again.',
    hostCardSectionTitle: 'Company Mac',
    hostCardProjectLabel: 'Project',
    hostCardCustodianLabel: 'Custodian',
    hostCardLastSeenLabel: 'Last seen %1$@',
    hostCardYourAccessLabel: 'Your access',
    hostCardAccessRead: 'Read only',
    hostCardAccessReply: 'Read & reply',
    hostCardAccessOwnerAdmin: 'Owner or admin',
    hostCardTeammateDisclosure: 'The custodian and anyone with administrator access to this Mac can read this project’s files.',
    hostStatusReady: 'Ready',
    hostCardReadyBody: 'Connected and ready for project members.',
    hostStatusSuspendedWorkOff: 'Paused · Work off',
    hostCardSuspendedWorkOffBody: 'Company Work is turned off, so this host is paused and sealed. Turning Company Work back on resumes the same workspace.',
    hostStatusSuspendedNeedsAdmin: 'Paused · Needs owner or admin',
    hostCardSuspendedNeedsAdminBody: 'The previous custodian is no longer active on this host, so it is paused and sealed. An owner or admin on the project can sign in on that Mac account to resume it or authorize an erase.',
    hostStatusReleased: 'Released · Sealed',
    hostCardReleasedBody: 'This company Mac has been released and sealed. Teammates can’t access it until an owner or admin resumes this project on that Mac, or authorizes a permanent erase.',
    hostStatusEraseAuthorized: 'Erase authorized',
    hostCardEraseAuthorizedBody: 'Permanent erase has been authorized for this company Mac, so it can’t be resumed. Waiting for an owner or admin on that Mac account to finish erasing the workspace.',
    hostStatusLost: 'Declared lost · Unconfirmed',
    hostCardLostBody: 'This company Mac was permanently retired as lost and can’t be resumed. If it ever comes back online, it stays locked until erased. You can now designate a replacement company Mac.',
    hostStatusOffline: 'Offline',
    hostCardOfflineLastSeen: 'Offline · last seen %1$@',
    hostCardOfflineBody: 'The company Mac isn’t connected right now. Threads stay on the company Mac and aren’t stored on this device while it’s offline.',
    hostStatusNeedsUpdate: 'Needs Work update',
    hostCardNeedsUpdateBody: 'Atum on the company Mac needs an update before teammates can open shared threads.',
    hostStatusUnavailable: 'Unavailable',
    hostCardUnavailableBody: 'Couldn’t connect to the company Mac right now. Try refreshing in a moment.',
    hostModeNotDesignatedTitle: 'Not designated as a company host',
    hostModeNotDesignatedBody: 'This Mac account isn’t hosting a company Work project.',
    hostModeDesignatingTitle: 'Setting up company host…',
    hostModeDesignatingBody: 'Preparing the dedicated company workspace and locking Personal Work on this Mac account.',
    hostModeActiveTitle: 'Active company host',
    hostModeActiveBody: 'Hosting %1$@ for %2$@. Personal Work is separated and locked on this Mac account while designated.',
    hostModeSuspendedTitle: 'Company host paused',
    hostModeSuspendedBody: 'Shared access is paused and this company workspace is sealed until an owner or admin resumes it or turns Company Work back on.',
    hostModeSealedTitle: 'Company workspace sealed',
    hostModeSealedBody: 'This Mac account still holds a sealed company workspace. Personal Work stays locked until the workspace is resumed for the same project or permanently erased.',
    hostModeCleanupPendingTitle: 'Erase waiting on this Mac',
    hostModeCleanupPendingBody: 'An owner or admin authorized erasing this company workspace. Finish erasing to remove local company data and unlock this Mac account.',
    hostModeCleanupCompleteAction: 'Finish erase',
    hostModeCleanupErasingStatus: 'Erasing company workspace and confirming…',
    hostModeErasedTitle: 'Company workspace erased',
    hostModeErasedBody: 'Local company Work data has been erased and confirmed. This Mac account is no longer designated as a company host.',
    hostModeRefusedOtherProjectTitle: 'This Mac account already holds another project',
    hostModeRefusedOtherProjectBody: 'One macOS account can only host one company project. Erase and confirm the existing workspace first, or use a clean macOS login account.',
    hostModeRefusedPolicyLinkTitle: 'Organization policy blocks remote host connection',
    hostModeRefusedPolicyLinkBody: 'This Mac’s system policy doesn’t allow managed connections, so it can’t be designated as a Company Work host.',
    hostModeErrorTitle: 'Company host ran into a problem',
    hostModeErrorBody: 'Couldn’t verify or start the company host right now. Check your connection and try again.',
    personalWorkLockedOnCompanyHostTitle: 'Personal Work is locked on this Mac account',
    personalWorkLockedOnCompanyHostBody: 'This macOS account is designated as a company host for %1$@. Personal Work is completely separated and unavailable here until the company host is permanently erased and confirmed.',
    personalWorkReacceptAfterEraseTitle: 'Confirm Personal Work again',
    personalWorkReacceptAfterEraseBody: 'This Mac account was previously a company host and has now been erased. Review and accept Personal Work again before starting personal sessions here.',
    personalWorkReacceptAction: 'Review & accept',
    designateAction: 'Designate this Mac',
    designateDialogTitle: 'Designate this Mac for Company Work?',
    designateDialogBody: 'Set up this macOS account as the dedicated company host for %1$@ in %2$@.',
    designateBulletDedicatedAccount: 'Use a dedicated macOS login account on a company-controlled Mac that holds only this project.',
    designateBulletPersonalSeparated: 'Personal Work is separated and locked on this Mac account while designated. Nothing from your Personal Work or personal projects is shared.',
    designateBulletOneProjectOnly: 'This Mac hosts only %1$@ for %2$@. Moving to another project or company later requires a confirmed erase.',
    designateBulletCompanyPays: 'Coding sessions here are billed only to %1$@’s company wallet—never your personal wallet.',
    designateCustodyAttestationCheckbox: 'I confirm this is a dedicated macOS login account on a company-controlled Mac used only for %1$@.',
    designateConfirmAction: 'Confirm & designate',
    designateConfirmingAction: 'Designating…',
    designateSuccessToast: 'Designated this Mac for %1$@.',
    resumeAction: 'Resume host',
    resumeDialogTitle: 'Resume Company Work on this Mac?',
    resumeDialogBody: 'You’ll become the active custodian for %1$@ in %2$@ on this Mac account. Existing thread history stays intact, and Personal Work remains separated and locked.',
    resumeConfirmAction: 'Resume host',
    resumeConfirmingAction: 'Resuming…',
    resumeSuccessToast: 'Resumed company host for %1$@.',
    releaseAction: 'Release host',
    releaseDialogTitle: 'Release this company Mac?',
    releaseDialogBody: 'Teammates lose access right away and the company workspace on that Mac will be sealed. History stays intact until an owner or admin resumes this project there or authorizes a permanent erase.',
    releaseConfirmAction: 'Release & seal',
    releaseConfirmingAction: 'Releasing…',
    releaseSuccessToast: 'Released and sealed the company Mac.',
    eraseAction: 'Authorize erase',
    eraseDialogTitle: 'Authorize permanent erase?',
    eraseDialogWarning: 'This is one-way and can’t be undone.',
    eraseDialogBody: 'Once erase is authorized, this company Mac can never be resumed—even if authorized by mistake. The local company workspace will be deleted when an owner or admin completes cleanup on that Mac, unlocking the Mac account afterward.',
    eraseRequiresReleaseHint: 'Release this company Mac before authorizing an erase.',
    eraseConfirmAction: 'Authorize permanent erase',
    eraseConfirmingAction: 'Authorizing…',
    eraseAuthorizedToast: 'Permanent erase authorized. Finish cleanup on that company Mac.',
    declareLostAction: 'Declare host lost',
    declareLostDialogTitle: 'Declare this company Mac lost?',
    declareLostDialogWarning: 'This permanently retires the old host and can’t be undone.',
    declareLostDialogBody: 'Use this if the Mac is permanently unreachable or retired. The old host can never be resumed, and an erase stays queued if it ever returns online. Afterward, you can designate a new company Mac for %1$@.',
    declareLostConfirmAction: 'Declare lost',
    declareLostConfirmingAction: 'Marking lost…',
    declareLostSuccessToast: 'Marked the old company Mac as lost. You can now designate a replacement.',
    cleanupDialogTitle: 'Erase local company workspace?',
    cleanupDialogBody: 'Confirm to delete local company Work data on this Mac account and report completion. Personal Work can be set up again afterward.',
    cleanupConfirmAction: 'Erase workspace now',
    cleanupConfirmingAction: 'Erasing…',
    cleanupSuccessToast: 'Company workspace erased and confirmed.',
    cleanupSupersededNotice: 'This host was already resumed before cleanup ran, so nothing was deleted.',
    threadListTitle: 'Threads',
    threadListLoading: 'Loading threads…',
    threadListEmptyTitle: 'No threads yet',
    threadListEmptyBody: 'Coding threads started on the company Mac for this project will appear here. New threads are started on the host Mac.',
    threadListLiveBadge: 'Live',
    threadListRefreshing: 'Updating threads…',
    threadListCountOne: '1 thread',
    threadListCountMany: '%1$lld threads',
    threadListUnavailableTitle: 'Threads are unavailable',
    threadListUnavailableBody: 'Couldn’t load threads from the company Mac right now. Try refreshing in a moment.',
    threadListOfflineTitle: 'Company Mac is offline',
    threadListOfflineBody: 'Threads aren’t shown while the company Mac is offline. They’ll appear again once it reconnects.',
    threadListDeniedTitle: 'You can’t view these threads',
    threadListDeniedBody: 'Your access to this project’s threads ended or changed. Check with a company owner or admin if you still need access.',
    threadDetailLoading: 'Loading thread…',
    threadDetailLiveBadge: 'Live',
    threadDetailRefreshing: 'Refreshing thread…',
    threadDetailReplacedTitle: 'Thread view refreshed',
    threadDetailReplacedBody: 'The connection or your access updated, so this thread was reloaded from the company Mac.',
    threadDetailPartialBanner: 'Showing recent activity. Some earlier items aren’t shown here.',
    threadDetailWithdrawnTitle: 'Thread is no longer available',
    threadDetailWithdrawnBody: 'This thread was hidden, closed, or your access changed, so its contents were cleared from this screen.',
    threadDetailOfflineTitle: 'Company Mac went offline',
    threadDetailOfflineBody: 'Live updates paused because the company Mac disconnected. Content stays on the host Mac until it’s back online.',
    threadDetailUnavailableTitle: 'Couldn’t load this thread',
    threadDetailUnavailableBody: 'The company Mac couldn’t be reached for this thread right now. Try refreshing in a moment.',
    threadHeaderHostOriginHint: 'New threads start on the company Mac.',
    threadStatusRunning: 'Running',
    threadStatusWaiting: 'Waiting',
    threadStatusCompleted: 'Completed',
    threadStatusStopped: 'Stopped',
    threadStatusFailed: 'Failed',
    threadWorkedFor: 'Worked for %1$@',
    threadMobileViewExpiredBanner: 'View cleared for freshness. Refresh to reload live status from the company Mac.',
    diffSectionTitle: 'Changes',
    diffViewAction: 'View diff',
    diffHideAction: 'Hide diff',
    diffLoading: 'Loading changes…',
    diffEmpty: 'No file changes in this turn.',
    diffSummaryFilesOne: '1 file changed',
    diffSummaryFilesCount: '%1$lld files changed',
    diffTooLargeNotice: 'This diff is too large to display here. Review the full changes on the company Mac.',
    diffDesktopOnlyNotice: 'Full code diffs are available on Desktop and on the company Mac.',
    diffLoadError: 'Couldn’t load changes for this turn. Try again.',
    actorYou: 'You',
    actorSentBy: 'Sent by %1$@',
    actorRoleOwner: 'Owner',
    actorRoleAdmin: 'Admin',
    actorRoleMember: 'Member',
    actorFormerMember: 'Former member',
    actorUnknownMember: 'Unknown member',
    actorRosterUnavailableHint: 'Member names couldn’t be loaded right now.',
    requestCardTitle: 'Action waiting for review',
    requestQuestionCardTitle: 'Question waiting on company Mac',
    requestDenyAction: 'Deny',
    requestDenyingAction: 'Denying…',
    requestDenyConfirmTitle: 'Deny this request?',
    requestDenyConfirmBody: 'Denying tells the session not to run this action. To approve it instead, review it directly on the company Mac.',
    requestDenyConfirmAction: 'Deny request',
    requestReviewOnHostBadge: 'Review on host',
    requestReviewOnHostNote: 'Approvals and forms are completed on the company Mac. You can deny this request here, or approve it on the host Mac.',
    requestQuestionHostOnlyNote: 'Questions and forms are answered directly on the company Mac.',
    requestReadOnlyBadge: 'Read only',
    requestReadOnlyNote: 'Your current access is read-only. A teammate with reply access can deny this request, or an operator can review it on the company Mac.',
    requestStatusRecordedPending: 'Deny recorded · waiting for company Mac',
    requestStatusDelivered: 'Delivered to company Mac',
    requestStatusDeliveryFailed: 'Couldn’t deliver your decision to the company Mac. Check host status and try again.',
    requestStatusDeniedByYou: 'Denied by you',
    requestStatusDeniedByTeammate: 'Denied by %1$@',
    requestStatusResolvedByTeammate: 'Resolved by %1$@',
    requestStatusResolvedAtHost: 'Resolved on the company Mac',
    requestStatusResolverUnknown: 'Resolved (person unknown)',
    requestStatusExpired: 'Expired',
    requestStatusCancelled: 'Cancelled',
    requestAlreadyResolvedNotice: 'This request was already resolved.',
    requestOutcomeUnknownNotice: 'Your decision was recorded, but the final result couldn’t be confirmed. Refresh to check the latest status.',
    composerPlaceholder: 'Reply to this thread…',
    composerReadOnlyPlaceholder: 'You have read-only access to this project',
    composerSendAction: 'Send',
    composerSending: 'Sending…',
    composerQueueHint: 'If a run is active, your reply queues for the next turn without interrupting it.',
    replyStatusStarted: 'Reply sent · run started',
    replyStatusQueuedPosition: 'Queued · position %1$lld',
    replyQueuedBadge: 'Queued',
    replyQueuedItemSubtitle: 'Waiting for the current run to finish · position %1$lld',
    replyStatusWithdrawnTitle: 'Withdrawn before start',
    replyStatusWithdrawnBody: 'This queued reply was cancelled before it started because access, funding, or host status changed.',
    replyErrorQueueFull: 'The reply queue is full (up to 8 queued replies per thread or 3 per person). Wait for a turn to finish and try again.',
    replyErrorFundingUnavailable: 'Couldn’t send your reply because company Work spending isn’t available right now. Ask an owner or admin to check company funding.',
    replyErrorDailyLimit: 'Couldn’t send your reply because today’s company Work spending limit has been reached.',
    replyErrorPayerStopped: 'Couldn’t send your reply because company spending is currently paused.',
    replyErrorAuthorityDenied: 'You don’t have permission to reply in this project right now.',
    replyErrorFailedTextKept: 'Couldn’t send your reply. Your text is still in the composer so you can try again.',
    runEndedFundingNotice: 'This run stopped because company Work funding became unavailable.',
    stopRunAction: 'Stop run',
    stopRunStoppingAction: 'Stopping…',
    stopRunConfirmTitle: 'Stop the active run?',
    stopRunConfirmBody: 'This interrupts the coding run currently active on the company Mac. Any edits already written remain on the host.',
    stopRunConfirmAction: 'Stop run',
    stopRunSuccessToast: 'Stopped the active run.',
    stopRunStoppedByTeammate: 'Stopped by %1$@',
    stopRunChangedNotice: 'A different run is now active on this thread. Refresh before stopping.',
    stopRunError: 'Couldn’t stop the run right now. Try again.',
    settingsSectionTitle: 'Company Work settings',
    workSwitchLabel: 'Company Work',
    workSwitchDescription: 'Let project members view and collaborate on coding sessions running on your designated company Mac.',
    workSwitchTurnOffConfirmTitle: 'Turn off Company Work?',
    workSwitchTurnOffConfirmBody: 'Your company Mac will pause and seal right away, active runs will stop making new AI requests, and teammates won’t be able to view or reply until you turn Company Work back on.',
    workSwitchTurnOffConfirmAction: 'Turn off',
    workSwitchTurnedOnToast: 'Company Work turned on.',
    workSwitchTurnedOffToast: 'Company Work turned off. Host sealed.',
    spendSectionTitle: 'Company Work spending',
    spendStatusOn: 'Spending on',
    spendStatusOnDetail: 'Company Work sessions are billed to the company wallet.',
    spendStatusOff: 'Spending off',
    spendStatusOffDetail: 'Company funding is turned off, so teammates can’t start new runs or send replies. Viewing threads, denying requests, and stopping runs still work.',
    spendStatusLowBalance: 'Low balance',
    spendStatusLowBalanceDetail: 'The company wallet balance is below the per-run requirement, so new replies are paused. Top up the company wallet to resume. Runs already open can finish within their reservation.',
    spendStatusDailyLimit: 'Daily limit reached',
    spendStatusDailyLimitDetail: 'Today’s Company Work daily spending limit has been reached. New replies resume tomorrow, or raise the daily limit in billing. Runs already open can finish within their reservation.',
    spendStatusPayerStopped: 'Spending paused',
    spendStatusPayerStoppedDetail: 'Company spending is currently paused, so active and new Work runs can’t continue. Check company billing settings to resolve this.',
    spendDailyPoolNote: 'Company Work uses its own daily spending pool, separate from chat and Board daily limits.',
    spendManageBillingAction: 'Manage billing',
    memberAuthoritySectionTitle: 'Project member permissions',
    memberAuthoritySectionSubtitle: 'Choose what members on this project can do in Company Work. Owners and admins on the project always have full available access.',
    memberAuthorityReadLabel: 'Read only',
    memberAuthorityReadDescription: 'Members can view threads, status, and changes, but can’t send replies, deny requests, or stop runs.',
    memberAuthorityReplyLabel: 'Read & reply',
    memberAuthorityDefaultBadge: 'Default',
    memberAuthorityReplyDescription: 'Members can view threads, send follow-up replies, deny pending requests, and stop active runs.',
    memberAuthorityApproveLabel: 'Read, reply & approve',
    memberAuthorityApproveV1Note: 'Works the same as Read & reply for now—remote approvals aren’t enabled yet and are completed on the company Mac.',
    memberAuthoritySavedToast: 'Updated project member permissions.',
    memberAuthoritySaveError: 'Couldn’t update member permissions right now. Try again.',
    errorSessionExpiredTitle: 'Sign in again to continue',
    errorSessionExpiredBody: 'Your session expired. Sign in again to access Company Work.',
    errorSignInAgainAction: 'Sign in again',
    errorRateLimited: 'Too many attempts right now. Wait a moment and try again.',
    errorNetworkOffline: 'You’re offline. Check your internet connection and try again.',
    errorUnavailableGeneric: 'Company Work is temporarily unavailable. Try again in a moment.',
    errorConflictReload: 'Company Work settings changed elsewhere. Loaded the latest status.',
    errorActionUnavailable: 'Couldn’t complete that action right now. Refresh and try again.'
  },
  vi: {
    navTitle: 'Work',
    paneTitle: 'Work công ty',
    paneSubtitle: 'Các phiên lập trình dùng chung chạy trên máy Mac công ty.',
    refreshAction: 'Làm mới',
    refreshingLabel: 'Đang làm mới…',
    retryAction: 'Thử lại',
    cancelAction: 'Hủy',
    closeAction: 'Đóng',
    confirmAction: 'Xác nhận',
    doneAction: 'Xong',
    entryLoading: 'Đang tải Work công ty…',
    entryWorkOffTitle: 'Work công ty đang tắt',
    entryWorkOffBody: 'Các phiên lập trình dùng chung hiện đang tắt cho công ty này. Hãy nhờ chủ sở hữu hoặc quản trị viên bật Work công ty.',
    entryWorkOffAdminBody: 'Bật Work công ty để chỉ định một máy Mac công ty và cho phép thành viên dự án xem, phối hợp trong các phiên lập trình.',
    entryTurnOnWorkAction: 'Bật Work công ty',
    entryNoHostTitle: 'Chưa thiết lập máy Mac công ty',
    entryNoHostBody: 'Công ty này chưa có máy Mac công ty nào được chỉ định cho Work. Chủ sở hữu hoặc quản trị viên có thể thiết lập trên một máy Mac công ty dùng riêng.',
    entryNoHostAdminBody: 'Chỉ định một tài khoản đăng nhập macOS dùng riêng trên máy Mac do công ty quản lý cho một dự án để đồng đội xem và trả lời các phiên làm việc.',
    entryHostListedSubtitle: '%1$@ trên %2$@',
    entryDeniedTitle: 'Không có quyền truy cập',
    entryDeniedBody: 'Bạn không có quyền truy cập Work công ty trong Không gian nhóm này. Nếu cho rằng có nhầm lẫn, hãy kiểm tra tư cách thành viên công ty với chủ sở hữu hoặc quản trị viên.',
    entryErrorTitle: 'Không tải được Work công ty',
    entryErrorBody: 'Đã xảy ra sự cố khi kiểm tra trạng thái Work công ty. Kiểm tra kết nối rồi thử lại.',
    entrySetupMacTitle: 'Thiết lập máy Mac này để mở Work công ty',
    entrySetupMacBody: 'Đăng ký máy Mac này trong tài khoản Atum của bạn trước khi xem hoặc trả lời các phiên lập trình của công ty.',
    entrySetupMacAction: 'Thiết lập máy Mac này',
    entryUpdateRequiredTitle: 'Cập nhật Atum để dùng Work công ty',
    entryUpdateRequiredBody: 'Cài đặt phiên bản Atum mới nhất để xem và phản hồi các phiên lập trình dùng chung của công ty.',
    projectHeaderLabel: 'Dự án',
    projectBadge: 'Dự án: %1$@',
    projectOnProjectHint: 'Đang hiển thị các luồng dùng chung cho %1$@.',
    projectNotMemberBadge: 'Không thuộc dự án này',
    projectNotMemberTitle: 'Chưa có dự án Work nào cho bạn',
    projectNotMemberBody: 'Bạn không phải thành viên của dự án đang chạy trên máy Mac công ty này. Hãy nhờ chủ sở hữu hoặc quản trị viên thêm bạn vào dự án để xem các luồng của dự án.',
    projectNotMemberAdminNote: 'Chủ sở hữu và quản trị viên cũng cần được thêm vào dự án trước khi xem các luồng của dự án.',
    projectErrorTitle: 'Không tải được quyền truy cập dự án',
    projectErrorBody: 'Hiện chưa xác minh được bạn thuộc dự án nào. Kiểm tra kết nối rồi thử lại.',
    hostCardSectionTitle: 'Máy Mac công ty',
    hostCardProjectLabel: 'Dự án',
    hostCardCustodianLabel: 'Người quản lý máy',
    hostCardLastSeenLabel: 'Hoạt động lần cuối %1$@',
    hostCardYourAccessLabel: 'Quyền của bạn',
    hostCardAccessRead: 'Chỉ xem',
    hostCardAccessReply: 'Xem & trả lời',
    hostCardAccessOwnerAdmin: 'Chủ sở hữu hoặc quản trị viên',
    hostCardTeammateDisclosure: 'Người quản lý máy và bất kỳ ai có quyền quản trị trên máy Mac này đều có thể đọc tệp của dự án này.',
    hostStatusReady: 'Sẵn sàng',
    hostCardReadyBody: 'Đã kết nối và sẵn sàng cho thành viên dự án.',
    hostStatusSuspendedWorkOff: 'Tạm dừng · Work tắt',
    hostCardSuspendedWorkOffBody: 'Work công ty đang tắt nên máy chủ này tạm dừng và được niêm phong. Bật lại Work công ty sẽ tiếp tục đúng không gian làm việc này.',
    hostStatusSuspendedNeedsAdmin: 'Tạm dừng · Cần chủ sở hữu hoặc quản trị viên',
    hostCardSuspendedNeedsAdminBody: 'Người quản lý máy trước không còn hoạt động trên máy chủ này nên máy đã tạm dừng và được niêm phong. Chủ sở hữu hoặc quản trị viên trong dự án có thể đăng nhập vào tài khoản Mac đó để tiếp tục hoặc cho phép xóa dữ liệu.',
    hostStatusReleased: 'Đã ngắt chỉ định · Đã niêm phong',
    hostCardReleasedBody: 'Máy Mac công ty này đã được ngắt chỉ định và niêm phong. Đồng đội sẽ không thể truy cập cho đến khi chủ sở hữu hoặc quản trị viên tiếp tục dự án này trên máy Mac đó, hoặc cho phép xóa vĩnh viễn.',
    hostStatusEraseAuthorized: 'Đã cho phép xóa',
    hostCardEraseAuthorizedBody: 'Đã cho phép xóa vĩnh viễn cho máy Mac công ty này nên không thể tiếp tục lại. Đang chờ chủ sở hữu hoặc quản trị viên trên tài khoản Mac đó hoàn tất việc xóa không gian làm việc.',
    hostStatusLost: 'Đã báo mất · Chưa xác nhận xóa',
    hostCardLostBody: 'Máy Mac công ty này đã ngừng dùng vĩnh viễn do báo mất và không thể tiếp tục lại. Nếu máy trực tuyến trở lại, máy vẫn bị khóa cho đến khi được xóa dữ liệu. Giờ bạn có thể chỉ định máy Mac công ty thay thế.',
    hostStatusOffline: 'Ngoại tuyến',
    hostCardOfflineLastSeen: 'Ngoại tuyến · lần cuối %1$@',
    hostCardOfflineBody: 'Máy Mac công ty hiện chưa kết nối. Các luồng nằm trên máy Mac công ty và không được lưu trên thiết bị này khi máy ngoại tuyến.',
    hostStatusNeedsUpdate: 'Cần cập nhật Work',
    hostCardNeedsUpdateBody: 'Atum trên máy Mac công ty cần được cập nhật trước khi đồng đội có thể mở các luồng dùng chung.',
    hostStatusUnavailable: 'Không khả dụng',
    hostCardUnavailableBody: 'Hiện chưa kết nối được với máy Mac công ty. Hãy thử làm mới sau giây lát.',
    hostModeNotDesignatedTitle: 'Chưa chỉ định làm máy chủ công ty',
    hostModeNotDesignatedBody: 'Tài khoản Mac này hiện không chạy dự án Work nào của công ty.',
    hostModeDesignatingTitle: 'Đang thiết lập máy chủ công ty…',
    hostModeDesignatingBody: 'Đang chuẩn bị không gian làm việc công ty dùng riêng và khóa Work cá nhân trên tài khoản Mac này.',
    hostModeActiveTitle: 'Máy chủ công ty đang hoạt động',
    hostModeActiveBody: 'Đang chạy dự án %1$@ cho %2$@. Work cá nhân được tách biệt và khóa trên tài khoản Mac này trong thời gian chỉ định.',
    hostModeSuspendedTitle: 'Máy chủ công ty đang tạm dừng',
    hostModeSuspendedBody: 'Quyền truy cập dùng chung đang tạm dừng và không gian làm việc công ty này được niêm phong cho đến khi chủ sở hữu hoặc quản trị viên tiếp tục lại hoặc bật lại Work công ty.',
    hostModeSealedTitle: 'Không gian làm việc công ty đã niêm phong',
    hostModeSealedBody: 'Tài khoản Mac này vẫn giữ một không gian làm việc công ty đã niêm phong. Work cá nhân vẫn bị khóa cho đến khi không gian này được tiếp tục cho cùng dự án hoặc xóa vĩnh viễn.',
    hostModeCleanupPendingTitle: 'Đang chờ xóa dữ liệu trên máy Mac này',
    hostModeCleanupPendingBody: 'Chủ sở hữu hoặc quản trị viên đã cho phép xóa không gian làm việc công ty này. Hãy hoàn tất việc xóa để gỡ dữ liệu công ty cục bộ và mở khóa tài khoản Mac này.',
    hostModeCleanupCompleteAction: 'Hoàn tất xóa',
    hostModeCleanupErasingStatus: 'Đang xóa không gian làm việc công ty và xác nhận…',
    hostModeErasedTitle: 'Đã xóa không gian làm việc công ty',
    hostModeErasedBody: 'Dữ liệu Work công ty trên máy đã được xóa và xác nhận. Tài khoản Mac này không còn được chỉ định làm máy chủ công ty.',
    hostModeRefusedOtherProjectTitle: 'Tài khoản Mac này đang giữ một dự án khác',
    hostModeRefusedOtherProjectBody: 'Mỗi tài khoản macOS chỉ có thể chạy một dự án công ty. Hãy xóa và xác nhận không gian làm việc hiện có trước, hoặc dùng một tài khoản đăng nhập macOS sạch khác.',
    hostModeRefusedPolicyLinkTitle: 'Chính sách tổ chức chặn kết nối từ xa của máy chủ',
    hostModeRefusedPolicyLinkBody: 'Chính sách hệ thống của máy Mac này không cho phép kết nối được quản lý nên không thể chỉ định làm máy chủ Work công ty.',
    hostModeErrorTitle: 'Máy chủ công ty gặp sự cố',
    hostModeErrorBody: 'Hiện chưa xác minh hoặc khởi động được máy chủ công ty. Kiểm tra kết nối rồi thử lại.',
    personalWorkLockedOnCompanyHostTitle: 'Work cá nhân đang bị khóa trên tài khoản Mac này',
    personalWorkLockedOnCompanyHostBody: 'Tài khoản macOS này được chỉ định làm máy chủ công ty cho %1$@. Work cá nhân hoàn toàn tách biệt và không khả dụng tại đây cho đến khi máy chủ công ty được xóa vĩnh viễn và xác nhận.',
    personalWorkReacceptAfterEraseTitle: 'Xác nhận lại Work cá nhân',
    personalWorkReacceptAfterEraseBody: 'Tài khoản Mac này trước đây từng là máy chủ công ty và hiện đã được xóa sạch. Hãy xem lại và chấp nhận lại Work cá nhân trước khi bắt đầu phiên cá nhân tại đây.',
    personalWorkReacceptAction: 'Xem lại & chấp nhận',
    designateAction: 'Chỉ định máy Mac này',
    designateDialogTitle: 'Chỉ định máy Mac này cho Work công ty?',
    designateDialogBody: 'Thiết lập tài khoản macOS này làm máy chủ công ty dùng riêng cho %1$@ trong %2$@.',
    designateBulletDedicatedAccount: 'Dùng một tài khoản đăng nhập macOS riêng trên máy Mac do công ty quản lý và chỉ chứa dự án này.',
    designateBulletPersonalSeparated: 'Work cá nhân sẽ được tách biệt và khóa trên tài khoản Mac này trong thời gian chỉ định. Không có nội dung nào từ Work cá nhân hay dự án cá nhân của bạn bị chia sẻ.',
    designateBulletOneProjectOnly: 'Máy Mac này chỉ chạy duy nhất %1$@ cho %2$@. Muốn chuyển sang dự án hoặc công ty khác sau này cần xóa dữ liệu và xác nhận trước.',
    designateBulletCompanyPays: 'Các phiên lập trình tại đây chỉ tính vào ví công ty của %1$@—không bao giờ tính vào ví cá nhân của bạn.',
    designateCustodyAttestationCheckbox: 'Tôi xác nhận đây là tài khoản đăng nhập macOS dùng riêng trên máy Mac do công ty quản lý và chỉ dùng cho %1$@.',
    designateConfirmAction: 'Xác nhận & chỉ định',
    designateConfirmingAction: 'Đang chỉ định…',
    designateSuccessToast: 'Đã chỉ định máy Mac này cho %1$@.',
    resumeAction: 'Tiếp tục máy chủ',
    resumeDialogTitle: 'Tiếp tục Work công ty trên máy Mac này?',
    resumeDialogBody: 'Bạn sẽ trở thành người quản lý máy đang hoạt động cho %1$@ trong %2$@ trên tài khoản Mac này. Lịch sử luồng hiện có được giữ nguyên và Work cá nhân vẫn tách biệt, bị khóa.',
    resumeConfirmAction: 'Tiếp tục máy chủ',
    resumeConfirmingAction: 'Đang tiếp tục…',
    resumeSuccessToast: 'Đã tiếp tục máy chủ công ty cho %1$@.',
    releaseAction: 'Ngắt chỉ định máy chủ',
    releaseDialogTitle: 'Ngắt chỉ định máy Mac công ty này?',
    releaseDialogBody: 'Đồng đội sẽ mất quyền truy cập ngay lập tức và không gian làm việc công ty trên máy Mac đó sẽ được niêm phong. Lịch sử vẫn được giữ nguyên cho đến khi chủ sở hữu hoặc quản trị viên tiếp tục dự án tại đó hoặc cho phép xóa vĩnh viễn.',
    releaseConfirmAction: 'Ngắt chỉ định & niêm phong',
    releaseConfirmingAction: 'Đang ngắt chỉ định…',
    releaseSuccessToast: 'Đã ngắt chỉ định và niêm phong máy Mac công ty.',
    eraseAction: 'Cho phép xóa dữ liệu',
    eraseDialogTitle: 'Cho phép xóa vĩnh viễn?',
    eraseDialogWarning: 'Thao tác này một chiều và không thể hoàn tác.',
    eraseDialogBody: 'Sau khi cho phép xóa, máy Mac công ty này sẽ không bao giờ có thể tiếp tục lại—kể cả khi bấm nhầm. Không gian làm việc công ty cục bộ sẽ bị xóa khi chủ sở hữu hoặc quản trị viên hoàn tất dọn dẹp trên máy Mac đó, rồi mở khóa tài khoản Mac.',
    eraseRequiresReleaseHint: 'Hãy ngắt chỉ định máy Mac công ty này trước khi cho phép xóa dữ liệu.',
    eraseConfirmAction: 'Cho phép xóa vĩnh viễn',
    eraseConfirmingAction: 'Đang xác nhận…',
    eraseAuthorizedToast: 'Đã cho phép xóa vĩnh viễn. Hãy hoàn tất dọn dẹp trên máy Mac công ty đó.',
    declareLostAction: 'Báo mất máy chủ',
    declareLostDialogTitle: 'Báo mất máy Mac công ty này?',
    declareLostDialogWarning: 'Thao tác này ngừng sử dụng vĩnh viễn máy chủ cũ và không thể hoàn tác.',
    declareLostDialogBody: 'Dùng tùy chọn này nếu máy Mac không thể kết nối vĩnh viễn hoặc đã ngừng sử dụng. Máy chủ cũ sẽ không bao giờ tiếp tục lại được và lệnh xóa vẫn chờ sẵn nếu máy trực tuyến trở lại. Sau đó, bạn có thể chỉ định máy Mac công ty mới cho %1$@.',
    declareLostConfirmAction: 'Xác nhận báo mất',
    declareLostConfirmingAction: 'Đang báo mất…',
    declareLostSuccessToast: 'Đã đánh dấu máy Mac công ty cũ là bị mất. Giờ bạn có thể chỉ định máy thay thế.',
    cleanupDialogTitle: 'Xóa không gian làm việc công ty cục bộ?',
    cleanupDialogBody: 'Xác nhận để xóa dữ liệu Work công ty cục bộ trên tài khoản Mac này và gửi xác nhận hoàn tất. Bạn có thể thiết lập lại Work cá nhân sau đó.',
    cleanupConfirmAction: 'Xóa không gian làm việc ngay',
    cleanupConfirmingAction: 'Đang xóa…',
    cleanupSuccessToast: 'Đã xóa và xác nhận không gian làm việc công ty.',
    cleanupSupersededNotice: 'Máy chủ này đã được tiếp tục trước khi quá trình dọn dẹp chạy nên không có gì bị xóa.',
    threadListTitle: 'Các luồng',
    threadListLoading: 'Đang tải các luồng…',
    threadListEmptyTitle: 'Chưa có luồng nào',
    threadListEmptyBody: 'Các luồng lập trình bắt đầu trên máy Mac công ty cho dự án này sẽ xuất hiện ở đây. Luồng mới được tạo trực tiếp trên máy Mac chủ.',
    threadListLiveBadge: 'Trực tiếp',
    threadListRefreshing: 'Đang cập nhật các luồng…',
    threadListCountOne: '1 luồng',
    threadListCountMany: '%1$lld luồng',
    threadListUnavailableTitle: 'Các luồng hiện không khả dụng',
    threadListUnavailableBody: 'Hiện chưa tải được các luồng từ máy Mac công ty. Hãy thử làm mới sau giây lát.',
    threadListOfflineTitle: 'Máy Mac công ty đang ngoại tuyến',
    threadListOfflineBody: 'Các luồng không hiển thị khi máy Mac công ty đang ngoại tuyến và sẽ hiện lại ngay khi máy kết nối lại.',
    threadListDeniedTitle: 'Bạn không thể xem các luồng này',
    threadListDeniedBody: 'Quyền truy cập các luồng của dự án này đã kết thúc hoặc thay đổi. Hãy kiểm tra với chủ sở hữu hoặc quản trị viên nếu bạn vẫn cần truy cập.',
    threadDetailLoading: 'Đang tải luồng…',
    threadDetailLiveBadge: 'Trực tiếp',
    threadDetailRefreshing: 'Đang làm mới luồng…',
    threadDetailReplacedTitle: 'Đã làm mới chế độ xem luồng',
    threadDetailReplacedBody: 'Kết nối hoặc quyền truy cập của bạn vừa cập nhật nên luồng này đã được tải lại từ máy Mac công ty.',
    threadDetailPartialBanner: 'Đang hiển thị hoạt động gần đây. Một số mục trước đó không hiển thị tại đây.',
    threadDetailWithdrawnTitle: 'Luồng không còn khả dụng',
    threadDetailWithdrawnBody: 'Luồng này đã bị ẩn, đóng lại hoặc quyền truy cập của bạn đã thay đổi nên nội dung đã được xóa khỏi màn hình này.',
    threadDetailOfflineTitle: 'Máy Mac công ty đã ngoại tuyến',
    threadDetailOfflineBody: 'Cập nhật trực tiếp tạm dừng do máy Mac công ty bị ngắt kết nối. Nội dung vẫn ở trên máy Mac chủ cho đến khi máy trực tuyến trở lại.',
    threadDetailUnavailableTitle: 'Không tải được luồng này',
    threadDetailUnavailableBody: 'Hiện chưa kết nối được tới máy Mac công ty cho luồng này. Hãy thử làm mới sau giây lát.',
    threadHeaderHostOriginHint: 'Luồng mới được bắt đầu trên máy Mac công ty.',
    threadStatusRunning: 'Đang chạy',
    threadStatusWaiting: 'Đang chờ',
    threadStatusCompleted: 'Đã xong',
    threadStatusStopped: 'Đã dừng',
    threadStatusFailed: 'Thất bại',
    threadWorkedFor: 'Đã làm trong %1$@',
    threadMobileViewExpiredBanner: 'Chế độ xem đã được làm trống để đảm bảo mới nhất. Làm mới để tải lại trạng thái trực tiếp từ máy Mac công ty.',
    diffSectionTitle: 'Thay đổi',
    diffViewAction: 'Xem thay đổi',
    diffHideAction: 'Ẩn thay đổi',
    diffLoading: 'Đang tải thay đổi…',
    diffEmpty: 'Không có thay đổi tệp nào trong lượt này.',
    diffSummaryFilesOne: '1 tệp đã thay đổi',
    diffSummaryFilesCount: '%1$lld tệp đã thay đổi',
    diffTooLargeNotice: 'Phần thay đổi này quá lớn để hiển thị tại đây. Hãy xem toàn bộ thay đổi trên máy Mac công ty.',
    diffDesktopOnlyNotice: 'Bản xem thay đổi mã đầy đủ khả dụng trên Desktop và trên máy Mac công ty.',
    diffLoadError: 'Không tải được thay đổi cho lượt này. Hãy thử lại.',
    actorYou: 'Bạn',
    actorSentBy: 'Gửi bởi %1$@',
    actorRoleOwner: 'Chủ sở hữu',
    actorRoleAdmin: 'Quản trị viên',
    actorRoleMember: 'Thành viên',
    actorFormerMember: 'Cựu thành viên',
    actorUnknownMember: 'Thành viên chưa rõ',
    actorRosterUnavailableHint: 'Hiện chưa tải được tên các thành viên.',
    requestCardTitle: 'Thao tác đang chờ xem xét',
    requestQuestionCardTitle: 'Câu hỏi đang chờ trên máy Mac công ty',
    requestDenyAction: 'Từ chối',
    requestDenyingAction: 'Đang từ chối…',
    requestDenyConfirmTitle: 'Từ chối yêu cầu này?',
    requestDenyConfirmBody: 'Việc từ chối sẽ báo phiên làm việc không thực hiện thao tác này. Nếu muốn phê duyệt, hãy xem trực tiếp trên máy Mac công ty.',
    requestDenyConfirmAction: 'Từ chối yêu cầu',
    requestReviewOnHostBadge: 'Xem trên máy chủ',
    requestReviewOnHostNote: 'Phê duyệt và biểu mẫu được thực hiện trên máy Mac công ty. Bạn có thể từ chối yêu cầu này tại đây hoặc phê duyệt trên máy Mac chủ.',
    requestQuestionHostOnlyNote: 'Các câu hỏi và biểu mẫu được trả lời trực tiếp trên máy Mac công ty.',
    requestReadOnlyBadge: 'Chỉ xem',
    requestReadOnlyNote: 'Quyền hiện tại của bạn là chỉ xem. Đồng đội có quyền trả lời có thể từ chối yêu cầu này, hoặc người thao tác có thể xem trên máy Mac công ty.',
    requestStatusRecordedPending: 'Đã ghi nhận từ chối · đang chờ máy Mac công ty',
    requestStatusDelivered: 'Đã gửi tới máy Mac công ty',
    requestStatusDeliveryFailed: 'Không gửi được quyết định của bạn tới máy Mac công ty. Kiểm tra trạng thái máy chủ rồi thử lại.',
    requestStatusDeniedByYou: 'Bạn đã từ chối',
    requestStatusDeniedByTeammate: '%1$@ đã từ chối',
    requestStatusResolvedByTeammate: '%1$@ đã xử lý',
    requestStatusResolvedAtHost: 'Đã xử lý trên máy Mac công ty',
    requestStatusResolverUnknown: 'Đã xử lý (không rõ người thực hiện)',
    requestStatusExpired: 'Đã hết hạn',
    requestStatusCancelled: 'Đã hủy',
    requestAlreadyResolvedNotice: 'Yêu cầu này đã được xử lý trước đó.',
    requestOutcomeUnknownNotice: 'Quyết định của bạn đã được ghi nhận nhưng chưa xác nhận được kết quả cuối cùng. Hãy làm mới để kiểm tra trạng thái mới nhất.',
    composerPlaceholder: 'Trả lời luồng này…',
    composerReadOnlyPlaceholder: 'Bạn chỉ có quyền xem dự án này',
    composerSendAction: 'Gửi',
    composerSending: 'Đang gửi…',
    composerQueueHint: 'Nếu đang có lượt chạy, câu trả lời của bạn sẽ xếp hàng cho lượt tiếp theo mà không làm gián đoạn.',
    replyStatusStarted: 'Đã gửi trả lời · đã bắt đầu chạy',
    replyStatusQueuedPosition: 'Đang xếp hàng · vị trí %1$lld',
    replyQueuedBadge: 'Đang xếp hàng',
    replyQueuedItemSubtitle: 'Đang chờ lượt chạy hiện tại hoàn tất · vị trí %1$lld',
    replyStatusWithdrawnTitle: 'Đã rút lại trước khi chạy',
    replyStatusWithdrawnBody: 'Câu trả lời xếp hàng này đã bị hủy trước khi chạy do quyền truy cập, nguồn chi hoặc trạng thái máy chủ thay đổi.',
    replyErrorQueueFull: 'Hàng đợi trả lời đã đầy (tối đa 8 câu trả lời mỗi luồng hoặc 3 mỗi người). Hãy đợi một lượt chạy xong rồi thử lại.',
    replyErrorFundingUnavailable: 'Không gửi được câu trả lời vì nguồn chi Work công ty hiện không khả dụng. Hãy nhờ chủ sở hữu hoặc quản trị viên kiểm tra quỹ công ty.',
    replyErrorDailyLimit: 'Không gửi được câu trả lời vì hạn mức chi tiêu hằng ngày cho Work công ty hôm nay đã hết.',
    replyErrorPayerStopped: 'Không gửi được câu trả lời vì chi tiêu công ty hiện đang tạm dừng.',
    replyErrorAuthorityDenied: 'Bạn hiện không có quyền trả lời trong dự án này.',
    replyErrorFailedTextKept: 'Không gửi được câu trả lời. Nội dung của bạn vẫn còn trong ô soạn thảo để bạn thử gửi lại.',
    runEndedFundingNotice: 'Lượt chạy này đã dừng vì nguồn chi Work công ty không còn khả dụng.',
    stopRunAction: 'Dừng lượt chạy',
    stopRunStoppingAction: 'Đang dừng…',
    stopRunConfirmTitle: 'Dừng lượt chạy đang diễn ra?',
    stopRunConfirmBody: 'Thao tác này sẽ dừng lượt lập trình đang chạy trên máy Mac công ty. Mọi chỉnh sửa đã ghi vẫn giữ nguyên trên máy chủ.',
    stopRunConfirmAction: 'Dừng lượt chạy',
    stopRunSuccessToast: 'Đã dừng lượt chạy đang diễn ra.',
    stopRunStoppedByTeammate: 'Đã dừng bởi %1$@',
    stopRunChangedNotice: 'Một lượt chạy khác đang diễn ra trên luồng này. Hãy làm mới trước khi dừng.',
    stopRunError: 'Hiện chưa dừng được lượt chạy này. Hãy thử lại.',
    settingsSectionTitle: 'Cài đặt Work công ty',
    workSwitchLabel: 'Work công ty',
    workSwitchDescription: 'Cho phép thành viên dự án xem và phối hợp trong các phiên lập trình chạy trên máy Mac công ty đã chỉ định.',
    workSwitchTurnOffConfirmTitle: 'Tắt Work công ty?',
    workSwitchTurnOffConfirmBody: 'Máy Mac công ty sẽ tạm dừng và niêm phong ngay lập tức, các lượt đang chạy sẽ ngừng gửi yêu cầu AI mới, và đồng đội sẽ không thể xem hay trả lời cho đến khi bạn bật lại Work công ty.',
    workSwitchTurnOffConfirmAction: 'Tắt',
    workSwitchTurnedOnToast: 'Đã bật Work công ty.',
    workSwitchTurnedOffToast: 'Đã tắt Work công ty. Đã niêm phong máy chủ.',
    spendSectionTitle: 'Chi tiêu Work công ty',
    spendStatusOn: 'Đang bật chi tiêu',
    spendStatusOnDetail: 'Các phiên Work công ty được thanh toán từ ví công ty.',
    spendStatusOff: 'Đang tắt chi tiêu',
    spendStatusOffDetail: 'Quỹ chi tiêu công ty đang tắt nên đồng đội không thể bắt đầu lượt chạy mới hay gửi trả lời. Xem luồng, từ chối yêu cầu và dừng lượt chạy vẫn hoạt động.',
    spendStatusLowBalance: 'Số dư thấp',
    spendStatusLowBalanceDetail: 'Số dư ví công ty thấp hơn mức tối thiểu cho mỗi lượt chạy nên câu trả lời mới bị tạm dừng. Nạp thêm vào ví công ty để tiếp tục. Các lượt đang chạy vẫn có thể hoàn tất trong phần đã giữ chỗ.',
    spendStatusDailyLimit: 'Đã chạm hạn mức hằng ngày',
    spendStatusDailyLimitDetail: 'Đã chạm hạn mức chi tiêu hằng ngày cho Work công ty hôm nay. Câu trả lời mới sẽ tiếp tục vào ngày mai, hoặc bạn có thể tăng hạn mức trong phần thanh toán. Các lượt đang chạy vẫn có thể hoàn tất trong phần đã giữ chỗ.',
    spendStatusPayerStopped: 'Chi tiêu đang tạm dừng',
    spendStatusPayerStoppedDetail: 'Chi tiêu công ty hiện đang tạm dừng nên các lượt chạy Work đang mở và mới đều không thể tiếp tục. Hãy kiểm tra cài đặt thanh toán công ty để xử lý.',
    spendDailyPoolNote: 'Work công ty dùng hạn mức chi tiêu hằng ngày riêng, tách biệt với hạn mức hằng ngày của trò chuyện và Bảng.',
    spendManageBillingAction: 'Quản lý thanh toán',
    memberAuthoritySectionTitle: 'Quyền của thành viên dự án',
    memberAuthoritySectionSubtitle: 'Chọn những gì thành viên của dự án này có thể làm trong Work công ty. Chủ sở hữu và quản trị viên trong dự án luôn có đầy đủ quyền khả dụng.',
    memberAuthorityReadLabel: 'Chỉ xem',
    memberAuthorityReadDescription: 'Thành viên có thể xem luồng, trạng thái và thay đổi, nhưng không thể gửi trả lời, từ chối yêu cầu hoặc dừng lượt chạy.',
    memberAuthorityReplyLabel: 'Xem & trả lời',
    memberAuthorityDefaultBadge: 'Mặc định',
    memberAuthorityReplyDescription: 'Thành viên có thể xem luồng, gửi câu trả lời tiếp theo, từ chối yêu cầu đang chờ và dừng lượt chạy đang diễn ra.',
    memberAuthorityApproveLabel: 'Xem, trả lời & phê duyệt',
    memberAuthorityApproveV1Note: 'Hiện hoạt động giống như Xem & trả lời—phê duyệt từ xa chưa được bật và vẫn thực hiện trên máy Mac công ty.',
    memberAuthoritySavedToast: 'Đã cập nhật quyền của thành viên dự án.',
    memberAuthoritySaveError: 'Hiện chưa cập nhật được quyền thành viên. Hãy thử lại.',
    errorSessionExpiredTitle: 'Đăng nhập lại để tiếp tục',
    errorSessionExpiredBody: 'Phiên đăng nhập của bạn đã hết hạn. Đăng nhập lại để truy cập Work công ty.',
    errorSignInAgainAction: 'Đăng nhập lại',
    errorRateLimited: 'Có quá nhiều thao tác cùng lúc. Hãy đợi một lát rồi thử lại.',
    errorNetworkOffline: 'Bạn đang ngoại tuyến. Kiểm tra kết nối mạng rồi thử lại.',
    errorUnavailableGeneric: 'Work công ty tạm thời không khả dụng. Hãy thử lại sau giây lát.',
    errorConflictReload: 'Cài đặt Work công ty vừa thay đổi ở nơi khác. Đã tải trạng thái mới nhất.',
    errorActionUnavailable: 'Hiện chưa hoàn tất được thao tác này. Hãy làm mới rồi thử lại.'
  },
  ja: {
    navTitle: 'Work',
    paneTitle: '会社用 Work',
    paneSubtitle: '会社用 Mac で実行される共有コーディングセッションです。',
    refreshAction: '更新',
    refreshingLabel: '更新中…',
    retryAction: 'もう一度試す',
    cancelAction: 'キャンセル',
    closeAction: '閉じる',
    confirmAction: '確認',
    doneAction: '完了',
    entryLoading: '会社用 Work を読み込み中…',
    entryWorkOffTitle: '会社用 Work はオフです',
    entryWorkOffBody: 'この会社では現在、共有コーディングセッションがオフになっています。オーナーまたは管理者に会社用 Work をオンにするよう依頼してください。',
    entryWorkOffAdminBody: '会社用 Work をオンにすると、会社用 Mac を指定してプロジェクトメンバーとコーディングセッションを共有できます。',
    entryTurnOnWorkAction: '会社用 Work をオンにする',
    entryNoHostTitle: '会社用 Mac がまだ設定されていません',
    entryNoHostBody: 'この会社にはまだ Work 用の会社用 Mac が指定されていません。オーナーまたは管理者が専用の会社用 Mac で設定できます。',
    entryNoHostAdminBody: '会社管理の Mac にある専用 macOS ログインアカウントを 1 つのプロジェクト用に指定すると、メンバーがセッションを閲覧・返信できるようになります。',
    entryHostListedSubtitle: '%2$@ の %1$@',
    entryDeniedTitle: 'アクセスできません',
    entryDeniedBody: 'このチームスペースの会社用 Work へのアクセス権がありません。誤りと思われる場合は、オーナーまたは管理者に会社のメンバー設定をご確認ください。',
    entryErrorTitle: '会社用 Work を読み込めませんでした',
    entryErrorBody: '会社用 Work の状態確認中に問題が発生しました。接続を確認してもう一度お試しください。',
    entrySetupMacTitle: '会社用 Work を開くにはこの Mac を設定してください',
    entrySetupMacBody: '会社のコーディングセッションを閲覧・返信する前に、この Mac を Atum アカウントに登録してください。',
    entrySetupMacAction: 'この Mac を設定',
    entryUpdateRequiredTitle: '会社用 Work を使うには Atum をアップデートしてください',
    entryUpdateRequiredBody: '共有の会社用コーディングセッションを閲覧・応答するには、最新版の Atum をインストールしてください。',
    projectHeaderLabel: 'プロジェクト',
    projectBadge: 'プロジェクト：%1$@',
    projectOnProjectHint: '%1$@ の共有スレッドを表示しています。',
    projectNotMemberBadge: 'このプロジェクトに未参加',
    projectNotMemberTitle: '参加中の Work プロジェクトはありません',
    projectNotMemberBody: 'この会社用 Mac で実行中のプロジェクトに参加していません。スレッドを閲覧するには、会社のオーナーまたは管理者にプロジェクトへの追加を依頼してください。',
    projectNotMemberAdminNote: 'オーナーや管理者であっても、スレッドを閲覧するにはプロジェクトのメンバーになる必要があります。',
    projectErrorTitle: 'プロジェクトへのアクセスを確認できませんでした',
    projectErrorBody: '現在、参加中のプロジェクトを確認できませんでした。接続を確認してもう一度お試しください。',
    hostCardSectionTitle: '会社用 Mac',
    hostCardProjectLabel: 'プロジェクト',
    hostCardCustodianLabel: 'ホスト担当者',
    hostCardLastSeenLabel: '最終確認：%1$@',
    hostCardYourAccessLabel: 'あなたの権限',
    hostCardAccessRead: '閲覧のみ',
    hostCardAccessReply: '閲覧と返信',
    hostCardAccessOwnerAdmin: 'オーナーまたは管理者',
    hostCardTeammateDisclosure: 'ホスト担当者およびこの Mac の管理者権限を持つ人は、このプロジェクトのファイルを閲覧できます。',
    hostStatusReady: '準備完了',
    hostCardReadyBody: '接続されており、プロジェクトメンバーが利用できます。',
    hostStatusSuspendedWorkOff: '一時停止 · Work オフ',
    hostCardSuspendedWorkOffBody: '会社用 Work がオフのため、このホストは一時停止して保護ロックされています。会社用 Work をオンに戻すと、同じワークスペースで再開されます。',
    hostStatusSuspendedNeedsAdmin: '一時停止 · オーナーまたは管理者が必要',
    hostCardSuspendedNeedsAdminBody: '以前のホスト担当者が利用できなくなったため、一時停止して保護ロックされています。プロジェクトに参加しているオーナーまたは管理者がその Mac アカウントにサインインすると、再開またはデータ消去の許可を行えます。',
    hostStatusReleased: '解除済み · 保護ロック中',
    hostCardReleasedBody: 'この会社用 Mac は解除され、保護ロックされています。オーナーまたは管理者がその Mac でこのプロジェクトを再開するか、完全消去を許可するまでメンバーはアクセスできません。',
    hostStatusEraseAuthorized: '消去を許可済み',
    hostCardEraseAuthorizedBody: 'この会社用 Mac の完全消去が許可されているため、再開はできません。その Mac アカウントでオーナーまたは管理者がワークスペースの消去を完了するのを待っています。',
    hostStatusLost: '紛失として報告済み · 未確認',
    hostCardLostBody: 'この会社用 Mac は紛失として永久に無効化され、再開できません。再びオンラインになっても消去が完了するまでロックされたままです。代わりに新しい会社用 Mac を指定できます。',
    hostStatusOffline: 'オフライン',
    hostCardOfflineLastSeen: 'オフライン · 最終確認 %1$@',
    hostCardOfflineBody: '会社用 Mac が現在接続されていません。スレッドは会社用 Mac にのみ保存され、オフライン中は端末に残りません。',
    hostStatusNeedsUpdate: 'Work のアップデートが必要',
    hostCardNeedsUpdateBody: 'メンバーが共有スレッドを開くには、会社用 Mac の Atum をアップデートする必要があります。',
    hostStatusUnavailable: '利用不可',
    hostCardUnavailableBody: '現在、会社用 Mac に接続できませんでした。しばらくしてから更新してください。',
    hostModeNotDesignatedTitle: '会社ホストとして未指定',
    hostModeNotDesignatedBody: 'この Mac アカウントでは会社用 Work プロジェクトをホストしていません。',
    hostModeDesignatingTitle: '会社ホストを設定しています…',
    hostModeDesignatingBody: '専用の会社ワークスペースを準備し、この Mac アカウントの個人 Work をロックしています。',
    hostModeActiveTitle: '会社ホスト稼働中',
    hostModeActiveBody: '%2$@ の「%1$@」をホストしています。指定中、この Mac アカウントの個人 Work は分離・ロックされます。',
    hostModeSuspendedTitle: '会社ホスト一時停止中',
    hostModeSuspendedBody: '共有アクセスは一時停止され、オーナーまたは管理者が再開するか会社用 Work をオンに戻すまで、この会社ワークスペースは保護ロックされます。',
    hostModeSealedTitle: '会社ワークスペースは保護ロック中',
    hostModeSealedBody: 'この Mac アカウントには保護ロックされた会社ワークスペースが残っています。同じプロジェクトで再開するか完全消去するまで、個人 Work はロックされたままです。',
    hostModeCleanupPendingTitle: 'この Mac でデータ消去を待機中',
    hostModeCleanupPendingBody: 'オーナーまたは管理者がこの会社ワークスペースの消去を許可しました。消去を完了するとローカルの会社データが削除され、この Mac アカウントのロックが解除されます。',
    hostModeCleanupCompleteAction: '消去を完了',
    hostModeCleanupErasingStatus: '会社ワークスペースを消去して確認しています…',
    hostModeErasedTitle: '会社ワークスペースを消去済み',
    hostModeErasedBody: 'ローカルの会社用 Work データは消去・確認されました。この Mac アカウントは会社ホストの指定が解除されています。',
    hostModeRefusedOtherProjectTitle: 'この Mac アカウントには別のプロジェクトがあります',
    hostModeRefusedOtherProjectBody: '1 つの macOS アカウントでホストできる会社プロジェクトは 1 つだけです。既存のワークスペースを消去・確認するか、別の新しい macOS ログインアカウントを使用してください。',
    hostModeRefusedPolicyLinkTitle: '組織のポリシーによりリモート接続が制限されています',
    hostModeRefusedPolicyLinkBody: 'この Mac のシステムポリシーで管理された接続が許可されていないため、会社用 Work ホストとして指定できません。',
    hostModeErrorTitle: '会社ホストで問題が発生しました',
    hostModeErrorBody: '現在、会社ホストを確認または起動できませんでした。接続を確認してもう一度お試しください。',
    personalWorkLockedOnCompanyHostTitle: 'この Mac アカウントでは個人 Work がロックされています',
    personalWorkLockedOnCompanyHostBody: 'この macOS アカウントは %1$@ の会社ホストとして指定されています。会社ホストが完全に消去・確認されるまで、個人 Work は完全に分離され利用できません。',
    personalWorkReacceptAfterEraseTitle: '個人 Work をもう一度確認してください',
    personalWorkReacceptAfterEraseBody: 'この Mac アカウントは以前会社ホストとして使用され、現在は消去されています。個人セッションを始める前に、個人 Work をもう一度確認・同意してください。',
    personalWorkReacceptAction: '確認して同意',
    designateAction: 'この Mac を指定',
    designateDialogTitle: 'この Mac を会社用 Work に指定しますか？',
    designateDialogBody: 'この macOS アカウントを %2$@ の「%1$@」専用会社ホストとして設定します。',
    designateBulletDedicatedAccount: 'このプロジェクトのみを置く、会社管理の Mac 上の専用 macOS ログインアカウントを使用してください。',
    designateBulletPersonalSeparated: '指定中、この Mac アカウントの個人 Work は分離・ロックされます。個人 Work や個人プロジェクトの内容は一切共有されません。',
    designateBulletOneProjectOnly: 'この Mac は %2$@ の「%1$@」のみをホストします。後から別のプロジェクトや会社へ切り替えるには消去の確認が必要です。',
    designateBulletCompanyPays: 'ここでのコーディングセッションは %1$@ の会社ウォレットにのみ請求され、個人ウォレットには請求されません。',
    designateCustodyAttestationCheckbox: 'これが %1$@ 専用に使用される、会社管理の Mac 上の専用 macOS ログインアカウントであることを確認します。',
    designateConfirmAction: '確認して指定',
    designateConfirmingAction: '指定中…',
    designateSuccessToast: 'この Mac を %1$@ 用に指定しました。',
    resumeAction: 'ホストを再開',
    resumeDialogTitle: 'この Mac で会社用 Work を再開しますか？',
    resumeDialogBody: 'この Mac アカウントで %2$@ の「%1$@」のホスト担当者になります。既存のスレッド履歴はそのまま引き継がれ、個人 Work は引き続き分離・ロックされます。',
    resumeConfirmAction: 'ホストを再開',
    resumeConfirmingAction: '再開中…',
    resumeSuccessToast: '%1$@ の会社ホストを再開しました。',
    releaseAction: 'ホストを解除',
    releaseDialogTitle: 'この会社用 Mac の指定を解除しますか？',
    releaseDialogBody: 'メンバーはすぐにアクセスできなくなり、その Mac の会社ワークスペースは保護ロックされます。オーナーまたは管理者が同じプロジェクトを再開するか完全消去を許可するまで、履歴は保持されます。',
    releaseConfirmAction: '解除して保護ロック',
    releaseConfirmingAction: '解除中…',
    releaseSuccessToast: '会社用 Mac を解除し、保護ロックしました。',
    eraseAction: '消去を許可',
    eraseDialogTitle: '完全消去を許可しますか？',
    eraseDialogWarning: 'この操作は一方向で、取り消せません。',
    eraseDialogBody: '消去を許可すると、誤操作であってもこの会社用 Mac は二度と再開できません。オーナーまたは管理者がその Mac で消去を完了するとローカルの会社ワークスペースが削除され、その後に Mac アカウントのロックが解除されます。',
    eraseRequiresReleaseHint: '消去を許可する前に、この会社用 Mac の指定を解除してください。',
    eraseConfirmAction: '完全消去を許可',
    eraseConfirmingAction: '許可しています…',
    eraseAuthorizedToast: '完全消去を許可しました。その会社用 Mac で消去を完了してください。',
    declareLostAction: 'ホストを紛失として報告',
    declareLostDialogTitle: 'この会社用 Mac を紛失として報告しますか？',
    declareLostDialogWarning: 'この操作により旧ホストは永久に無効化され、取り消せません。',
    declareLostDialogBody: 'Mac に二度と接続できない場合や廃棄済みの場合に使用します。旧ホストは再開できなくなり、再びオンラインになっても消去待ちのままになります。その後、%1$@ 用に新しい会社用 Mac を指定できます。',
    declareLostConfirmAction: '紛失として報告',
    declareLostConfirmingAction: '報告しています…',
    declareLostSuccessToast: '旧会社用 Mac を紛失として記録しました。新しい Mac を指定できます。',
    cleanupDialogTitle: 'ローカルの会社ワークスペースを消去しますか？',
    cleanupDialogBody: 'この Mac アカウント上のローカル会社用 Work データを削除して完了を報告します。完了後、個人 Work を再設定できるようになります。',
    cleanupConfirmAction: '今すぐワークスペースを消去',
    cleanupConfirmingAction: '消去中…',
    cleanupSuccessToast: '会社ワークスペースを消去し、確認しました。',
    cleanupSupersededNotice: '消去の実行前にこのホストがすでに再開されていたため、何も削除されませんでした。',
    threadListTitle: 'スレッド',
    threadListLoading: 'スレッドを読み込み中…',
    threadListEmptyTitle: 'スレッドはまだありません',
    threadListEmptyBody: 'このプロジェクト用に会社用 Mac で開始されたコーディングスレッドがここに表示されます。新しいスレッドはホスト Mac で開始します。',
    threadListLiveBadge: 'ライブ',
    threadListRefreshing: 'スレッドを更新中…',
    threadListCountOne: '1 件のスレッド',
    threadListCountMany: '%1$lld 件のスレッド',
    threadListUnavailableTitle: 'スレッドを利用できません',
    threadListUnavailableBody: '現在、会社用 Mac からスレッドを読み込めませんでした。しばらくしてから更新してください。',
    threadListOfflineTitle: '会社用 Mac がオフラインです',
    threadListOfflineBody: '会社用 Mac がオフラインの間はスレッドを表示できません。再接続すると再び表示されます。',
    threadListDeniedTitle: 'これらのスレッドは閲覧できません',
    threadListDeniedBody: 'このプロジェクトのスレッドへのアクセス権が終了または変更されました。引き続き必要な場合はオーナーまたは管理者にご確認ください。',
    threadDetailLoading: 'スレッドを読み込み中…',
    threadDetailLiveBadge: 'ライブ',
    threadDetailRefreshing: 'スレッドを更新中…',
    threadDetailReplacedTitle: 'スレッド表示を更新しました',
    threadDetailReplacedBody: '接続または権限が更新されたため、このスレッドを会社用 Mac から再読み込みしました。',
    threadDetailPartialBanner: '最近のアクティビティを表示しています。これ以前の項目の一部はここに表示されません。',
    threadDetailWithdrawnTitle: 'このスレッドは利用できなくなりました',
    threadDetailWithdrawnBody: 'このスレッドは非表示または終了になったか、アクセス権が変更されたため、画面から内容を消去しました。',
    threadDetailOfflineTitle: '会社用 Mac がオフラインになりました',
    threadDetailOfflineBody: '会社用 Mac の接続が切れたため、ライブ更新が一時停止されました。再接続するまで内容はホスト Mac に留まります。',
    threadDetailUnavailableTitle: 'このスレッドを読み込めませんでした',
    threadDetailUnavailableBody: '現在、このスレッドについて会社用 Mac に接続できませんでした。しばらくしてから更新してください。',
    threadHeaderHostOriginHint: '新しいスレッドは会社用 Mac で開始されます。',
    threadStatusRunning: '実行中',
    threadStatusWaiting: '待機中',
    threadStatusCompleted: '完了',
    threadStatusStopped: '停止',
    threadStatusFailed: '失敗',
    threadWorkedFor: '%1$@ 作業しました',
    threadMobileViewExpiredBanner: '最新状態を保つため表示をクリアしました。会社用 Mac からライブ状態を再読み込みするには更新してください。',
    diffSectionTitle: '変更内容',
    diffViewAction: '差分を表示',
    diffHideAction: '差分を隠す',
    diffLoading: '変更内容を読み込み中…',
    diffEmpty: 'このターンで変更されたファイルはありません。',
    diffSummaryFilesOne: '1 件のファイルを変更',
    diffSummaryFilesCount: '%1$lld 件のファイルを変更',
    diffTooLargeNotice: '差分が大きすぎるためここに表示できません。完全な変更内容は会社用 Mac でご確認ください。',
    diffDesktopOnlyNotice: '完全なコード差分は Desktop および会社用 Mac で確認できます。',
    diffLoadError: 'このターンの変更内容を読み込めませんでした。もう一度お試しください。',
    actorYou: 'あなた',
    actorSentBy: '送信者：%1$@',
    actorRoleOwner: 'オーナー',
    actorRoleAdmin: '管理者',
    actorRoleMember: 'メンバー',
    actorFormerMember: '元メンバー',
    actorUnknownMember: '不明なメンバー',
    actorRosterUnavailableHint: '現在、メンバー名を読み込めませんでした。',
    requestCardTitle: '確認待ちの操作',
    requestQuestionCardTitle: '会社用 Mac で回答待ちの質問',
    requestDenyAction: '拒否',
    requestDenyingAction: '拒否しています…',
    requestDenyConfirmTitle: 'このリクエストを拒否しますか？',
    requestDenyConfirmBody: '拒否すると、この操作を実行しないようセッションに伝えられます。承認する場合は、会社用 Mac で直接確認してください。',
    requestDenyConfirmAction: 'リクエストを拒否',
    requestReviewOnHostBadge: 'ホストで確認',
    requestReviewOnHostNote: '承認やフォーム入力は会社用 Mac で行います。ここではこのリクエストを拒否でき、承認はホスト Mac 上で行えます。',
    requestQuestionHostOnlyNote: '質問やフォームへの回答は会社用 Mac で直接行います。',
    requestReadOnlyBadge: '閲覧のみ',
    requestReadOnlyNote: '現在の権限は閲覧のみです。返信権限のあるメンバーがこのリクエストを拒否するか、会社用 Mac で確認できます。',
    requestStatusRecordedPending: '拒否を記録しました · 会社用 Mac の応答待ち',
    requestStatusDelivered: '会社用 Mac に送信済み',
    requestStatusDeliveryFailed: '会社用 Mac に判断を送信できませんでした。ホストの状態を確認してもう一度お試しください。',
    requestStatusDeniedByYou: 'あなたが拒否しました',
    requestStatusDeniedByTeammate: '%1$@ が拒否しました',
    requestStatusResolvedByTeammate: '%1$@ が対応しました',
    requestStatusResolvedAtHost: '会社用 Mac で対応済み',
    requestStatusResolverUnknown: '対応済み（対応者不明）',
    requestStatusExpired: '期限切れ',
    requestStatusCancelled: 'キャンセル済み',
    requestAlreadyResolvedNotice: 'このリクエストはすでに処理されています。',
    requestOutcomeUnknownNotice: '判断は記録されましたが、最終結果を確認できませんでした。最新状態を確認するには更新してください。',
    composerPlaceholder: 'このスレッドに返信…',
    composerReadOnlyPlaceholder: 'このプロジェクトは閲覧のみです',
    composerSendAction: '送信',
    composerSending: '送信中…',
    composerQueueHint: '実行中の処理がある場合、返信は中断せず次のターン用にキューへ入ります。',
    replyStatusStarted: '返信を送信しました · 実行を開始',
    replyStatusQueuedPosition: 'キュー待ち · %1$lld 番目',
    replyQueuedBadge: 'キュー待ち',
    replyQueuedItemSubtitle: '現在の実行が完了するのを待っています · %1$lld 番目',
    replyStatusWithdrawnTitle: '開始前に取り消されました',
    replyStatusWithdrawnBody: '権限、残高・上限、またはホストの状態が変わったため、このキュー待ちの返信は開始前に取り消されました。',
    replyErrorQueueFull: '返信キューが上限に達しています（スレッドあたり最大 8 件、1 人あたり最大 3 件）。現在のターンが終わってからもう一度お試しください。',
    replyErrorFundingUnavailable: '現在、会社用 Work の利用枠が使えないため返信を送信できませんでした。オーナーまたは管理者に会社ウォレットをご確認ください。',
    replyErrorDailyLimit: '本日の会社用 Work の利用上限に達したため、返信を送信できませんでした。',
    replyErrorPayerStopped: '会社の支払いが一時停止されているため、返信を送信できませんでした。',
    replyErrorAuthorityDenied: '現在このプロジェクトに返信する権限がありません。',
    replyErrorFailedTextKept: '返信を送信できませんでした。入力した内容はそのまま残っているため、もう一度お試しください。',
    runEndedFundingNotice: '会社用 Work の支払いが利用できなくなったため、この実行は停止しました。',
    stopRunAction: '実行を停止',
    stopRunStoppingAction: '停止しています…',
    stopRunConfirmTitle: '実行中の処理を停止しますか？',
    stopRunConfirmBody: '会社用 Mac で現在進行中のコーディング処理を停止します。すでに書き込まれた変更はホスト上に残ります。',
    stopRunConfirmAction: '実行を停止',
    stopRunSuccessToast: '実行中の処理を停止しました。',
    stopRunStoppedByTeammate: '%1$@ が停止しました',
    stopRunChangedNotice: 'このスレッドでは別の処理が実行中になっています。停止する前に更新してください。',
    stopRunError: '現在この実行を停止できませんでした。もう一度お試しください。',
    settingsSectionTitle: '会社用 Work 設定',
    workSwitchLabel: '会社用 Work',
    workSwitchDescription: '指定した会社用 Mac で実行されるコーディングセッションをプロジェクトメンバーが閲覧・協力できるようにします。',
    workSwitchTurnOffConfirmTitle: '会社用 Work をオフにしますか？',
    workSwitchTurnOffConfirmBody: '会社用 Mac は直ちに一時停止して保護ロックされ、進行中の処理は新しい AI リクエストを行えなくなります。会社用 Work をオンに戻すまで、メンバーは閲覧や返信ができません。',
    workSwitchTurnOffConfirmAction: 'オフにする',
    workSwitchTurnedOnToast: '会社用 Work をオンにしました。',
    workSwitchTurnedOffToast: '会社用 Work をオフにしました。ホストは保護ロックされました。',
    spendSectionTitle: '会社用 Work の利用枠',
    spendStatusOn: '支払い有効',
    spendStatusOnDetail: '会社用 Work のセッションは会社ウォレットに請求されます。',
    spendStatusOff: '支払いオフ',
    spendStatusOffDetail: '会社資金がオフのため、メンバーは新しい実行や返信を開始できません。スレッド閲覧、リクエスト拒否、実行停止は引き続き行えます。',
    spendStatusLowBalance: '残高不足',
    spendStatusLowBalanceDetail: '会社ウォレットの残高が 1 回の実行に必要な額を下回っているため、新しい返信が一時停止されています。再開するには会社ウォレットにチャージしてください。すでに開始された実行は確保済みの範囲内で完了できます。',
    spendStatusDailyLimit: '本日の上限に到達',
    spendStatusDailyLimitDetail: '本日の会社用 Work の日次上限に達しました。新しい返信は明日から再開されるか、請求設定で上限を引き上げられます。すでに開始された実行は確保済みの範囲内で完了できます。',
    spendStatusPayerStopped: '支払いが一時停止中',
    spendStatusPayerStoppedDetail: '会社の支払いが一時停止中のため、進行中および新規の Work 実行を続行できません。解決するには会社の請求設定をご確認ください。',
    spendDailyPoolNote: '会社用 Work はチャットやボードの日次上限とは別の専用日次枠を使用します。',
    spendManageBillingAction: '請求を管理',
    memberAuthoritySectionTitle: 'プロジェクトメンバーの権限',
    memberAuthoritySectionSubtitle: 'このプロジェクトのメンバーが会社用 Work で行える操作を選びます。プロジェクトに参加しているオーナーと管理者は常に利用可能なすべての操作を行えます。',
    memberAuthorityReadLabel: '閲覧のみ',
    memberAuthorityReadDescription: 'メンバーはスレッド・状態・変更内容を閲覧できますが、返信、リクエスト拒否、実行停止はできません。',
    memberAuthorityReplyLabel: '閲覧と返信',
    memberAuthorityDefaultBadge: '初期設定',
    memberAuthorityReplyDescription: 'メンバーはスレッドの閲覧、追加返信の送信、保留中リクエストの拒否、実行中処理の停止ができます。',
    memberAuthorityApproveLabel: '閲覧・返信・承認',
    memberAuthorityApproveV1Note: '現在は「閲覧と返信」と同じ動作になります。リモート承認はまだ有効ではなく、会社用 Mac 上で行います。',
    memberAuthoritySavedToast: 'プロジェクトメンバーの権限を更新しました。',
    memberAuthoritySaveError: '現在メンバー権限を更新できませんでした。もう一度お試しください。',
    errorSessionExpiredTitle: '続けるには再度サインインしてください',
    errorSessionExpiredBody: 'セッションの有効期限が切れました。会社用 Work にアクセスするには再度サインインしてください。',
    errorSignInAgainAction: 'もう一度サインイン',
    errorRateLimited: '操作が多すぎます。少し待ってからもう一度お試しください。',
    errorNetworkOffline: 'オフラインです。インターネット接続を確認してもう一度お試しください。',
    errorUnavailableGeneric: '会社用 Work は一時的に利用できません。しばらくしてからもう一度お試しください。',
    errorConflictReload: '会社用 Work の設定が別の場所で変更されました。最新の状態を読み込みました。',
    errorActionUnavailable: '現在この操作を完了できませんでした。更新してからもう一度お試しください。'
  },
  zh: {
    navTitle: 'Work',
    paneTitle: '公司 Work',
    paneSubtitle: '运行在公司 Mac 上的共享编程会话。',
    refreshAction: '刷新',
    refreshingLabel: '正在刷新…',
    retryAction: '重试',
    cancelAction: '取消',
    closeAction: '关闭',
    confirmAction: '确认',
    doneAction: '完成',
    entryLoading: '正在加载公司 Work…',
    entryWorkOffTitle: '公司 Work 已关闭',
    entryWorkOffBody: '此公司当前已关闭共享编程会话。请联系所有者或管理员开启公司 Work。',
    entryWorkOffAdminBody: '开启公司 Work 后，即可指定一台公司 Mac，让项目成员查看并协作处理编程会话。',
    entryTurnOnWorkAction: '开启公司 Work',
    entryNoHostTitle: '尚未设置公司 Mac',
    entryNoHostBody: '此公司尚未指定用于 Work 的公司 Mac。所有者或管理员可在专用公司 Mac 上完成设置。',
    entryNoHostAdminBody: '在公司管理的 Mac 上为一个项目指定专用 macOS 登录账号，团队成员即可查看并回复会话。',
    entryHostListedSubtitle: '%2$@ 上的 %1$@',
    entryDeniedTitle: '无权访问',
    entryDeniedBody: '你无权访问此团队空间中的公司 Work。如有疑问，请联系所有者或管理员确认你的公司成员资格。',
    entryErrorTitle: '无法加载公司 Work',
    entryErrorBody: '检查公司 Work 状态时出现问题。请检查网络连接后重试。',
    entrySetupMacTitle: '设置此 Mac 以打开公司 Work',
    entrySetupMacBody: '查看或回复公司编程会话前，请先在你的 Atum 账号中注册这台 Mac。',
    entrySetupMacAction: '设置此 Mac',
    entryUpdateRequiredTitle: '更新 Atum 以使用公司 Work',
    entryUpdateRequiredBody: '安装最新版 Atum，即可查看并回应公司共享编程会话。',
    projectHeaderLabel: '项目',
    projectBadge: '项目：%1$@',
    projectOnProjectHint: '正在显示 %1$@ 的共享会话。',
    projectNotMemberBadge: '不在此项目中',
    projectNotMemberTitle: '暂无分配给你的 Work 项目',
    projectNotMemberBody: '你尚未加入此公司 Mac 上运行的项目。请联系公司所有者或管理员将你添加到项目中，即可查看其会话。',
    projectNotMemberAdminNote: '所有者和管理员同样需要先加入该项目，才能查看其中的会话。',
    projectErrorTitle: '无法加载项目访问权限',
    projectErrorBody: '暂时无法确认你所属的项目。请检查网络连接后重试。',
    hostCardSectionTitle: '公司 Mac',
    hostCardProjectLabel: '项目',
    hostCardCustodianLabel: '主机负责人',
    hostCardLastSeenLabel: '上次在线：%1$@',
    hostCardYourAccessLabel: '你的权限',
    hostCardAccessRead: '仅查看',
    hostCardAccessReply: '查看和回复',
    hostCardAccessOwnerAdmin: '所有者或管理员',
    hostCardTeammateDisclosure: '主机负责人以及拥有此 Mac 管理员权限的人都可以读取此项目的文件。',
    hostStatusReady: '就绪',
    hostCardReadyBody: '已连接，可供项目成员使用。',
    hostStatusSuspendedWorkOff: '已暂停 · Work 已关闭',
    hostCardSuspendedWorkOffBody: '公司 Work 已关闭，此主机已暂停并封存。重新开启公司 Work 后将恢复同一工作区。',
    hostStatusSuspendedNeedsAdmin: '已暂停 · 需要所有者或管理员',
    hostCardSuspendedNeedsAdminBody: '原主机负责人已不再活跃，因此主机已暂停并封存。项目内的所有者或管理员可登录该 Mac 账号以恢复主机或授权清除。',
    hostStatusReleased: '已解除 · 已封存',
    hostCardReleasedBody: '这台公司 Mac 已解除并封存。在所有者或管理员于该 Mac 上恢复此项目或授权永久清除之前，成员无法访问。',
    hostStatusEraseAuthorized: '已授权清除',
    hostCardEraseAuthorizedBody: '已为此公司 Mac 授权永久清除，无法再恢复。正在等待所有者或管理员在该 Mac 账号上完成工作区清除。',
    hostStatusLost: '已声明丢失 · 未确认',
    hostCardLostBody: '这台公司 Mac 已因丢失被永久停用，无法恢复。即使它日后重新上线，也会保持锁定直到完成清除。你现在可以为项目指定一台新的公司 Mac。',
    hostStatusOffline: '离线',
    hostCardOfflineLastSeen: '离线 · 上次在线 %1$@',
    hostCardOfflineBody: '公司 Mac 当前未连接。会话保存在公司 Mac 上，离线期间不会留存在此设备上。',
    hostStatusNeedsUpdate: '需要更新 Work',
    hostCardNeedsUpdateBody: '公司 Mac 上的 Atum 需要更新后，团队成员才能打开共享会话。',
    hostStatusUnavailable: '不可用',
    hostCardUnavailableBody: '暂时无法连接到公司 Mac。请稍后刷新重试。',
    hostModeNotDesignatedTitle: '尚未指定为公司主机',
    hostModeNotDesignatedBody: '此 Mac 账号尚未托管任何公司 Work 项目。',
    hostModeDesignatingTitle: '正在设置公司主机…',
    hostModeDesignatingBody: '正在准备专用公司工作区，并锁定此 Mac 账号上的个人 Work。',
    hostModeActiveTitle: '公司主机运行中',
    hostModeActiveBody: '正在为 %2$@ 托管 %1$@。指定期间，此 Mac 账号上的个人 Work 已隔离并锁定。',
    hostModeSuspendedTitle: '公司主机已暂停',
    hostModeSuspendedBody: '共享访问已暂停，此公司工作区已封存，直到所有者或管理员恢复主机或重新开启公司 Work。',
    hostModeSealedTitle: '公司工作区已封存',
    hostModeSealedBody: '此 Mac 账号中仍保留着已封存的公司工作区。在恢复同一项目或完成永久清除之前，个人 Work 将保持锁定。',
    hostModeCleanupPendingTitle: '等待在此 Mac 上清除数据',
    hostModeCleanupPendingBody: '所有者或管理员已授权清除此公司工作区。完成清除后将删除本地公司数据，并解锁此 Mac 账号。',
    hostModeCleanupCompleteAction: '完成清除',
    hostModeCleanupErasingStatus: '正在清除公司工作区并确认…',
    hostModeErasedTitle: '公司工作区已清除',
    hostModeErasedBody: '本地公司 Work 数据已清除并确认。此 Mac 账号不再被指定为公司主机。',
    hostModeRefusedOtherProjectTitle: '此 Mac 账号已关联其他项目',
    hostModeRefusedOtherProjectBody: '一个 macOS 账号只能托管一个公司项目。请先清除并确认现有工作区，或改用全新的 macOS 登录账号。',
    hostModeRefusedPolicyLinkTitle: '组织政策禁止远程主机连接',
    hostModeRefusedPolicyLinkBody: '这台 Mac 的系统政策不允许受管连接，因此无法指定为公司 Work 主机。',
    hostModeErrorTitle: '公司主机遇到问题',
    hostModeErrorBody: '暂时无法验证或启动公司主机。请检查网络连接后重试。',
    personalWorkLockedOnCompanyHostTitle: '此 Mac 账号上的个人 Work 已锁定',
    personalWorkLockedOnCompanyHostBody: '此 macOS 账号已被指定为 %1$@ 的公司主机。在公司主机永久清除并确认之前，个人 Work 与此完全隔离且不可用。',
    personalWorkReacceptAfterEraseTitle: '请重新确认个人 Work',
    personalWorkReacceptAfterEraseBody: '此 Mac 账号此前曾用作公司主机，现已完成清除。在此开始个人会话前，请重新查看并同意个人 Work 设置。',
    personalWorkReacceptAction: '查看并同意',
    designateAction: '指定此 Mac',
    designateDialogTitle: '将此 Mac 指定为公司 Work 主机？',
    designateDialogBody: '将此 macOS 账号设为 %2$@ 中 %1$@ 的专用公司主机。',
    designateBulletDedicatedAccount: '请使用公司管理的 Mac 上仅存放此项目的专用 macOS 登录账号。',
    designateBulletPersonalSeparated: '指定期间，此 Mac 账号上的个人 Work 将被隔离并锁定，绝不会共享你的个人 Work 或个人项目中的任何内容。',
    designateBulletOneProjectOnly: '这台 Mac 仅托管 %2$@ 的 %1$@。日后如需切换其他项目或公司，必须先完成清除确认。',
    designateBulletCompanyPays: '此处的编程会话仅从 %1$@ 的公司钱包扣费，绝不会从你的个人钱包扣费。',
    designateCustodyAttestationCheckbox: '我确认这是公司管理的 Mac 上仅用于 %1$@ 的专用 macOS 登录账号。',
    designateConfirmAction: '确认并指定',
    designateConfirmingAction: '正在指定…',
    designateSuccessToast: '已将此 Mac 指定用于 %1$@。',
    resumeAction: '恢复主机',
    resumeDialogTitle: '在此 Mac 上恢复公司 Work？',
    resumeDialogBody: '你将成为此 Mac 账号上 %2$@ 中 %1$@ 的当前主机负责人。现有会话历史保持不变，个人 Work 仍将保持隔离和锁定。',
    resumeConfirmAction: '恢复主机',
    resumeConfirmingAction: '正在恢复…',
    resumeSuccessToast: '已恢复 %1$@ 的公司主机。',
    releaseAction: '解除主机',
    releaseDialogTitle: '解除这台公司 Mac？',
    releaseDialogBody: '团队成员将立即失去访问权限，该 Mac 上的公司工作区将被封存。在所有者或管理员于该机恢复此项目或授权永久清除之前，历史记录会完整保留。',
    releaseConfirmAction: '解除并封存',
    releaseConfirmingAction: '正在解除…',
    releaseSuccessToast: '已解除并封存公司 Mac。',
    eraseAction: '授权清除',
    eraseDialogTitle: '授权永久清除？',
    eraseDialogWarning: '此操作不可逆，无法撤销。',
    eraseDialogBody: '一旦授权清除，这台公司 Mac 将永久无法恢复（即使误操作也是如此）。待所有者或管理员在该 Mac 上完成清理后，本地公司工作区将被删除，随后该 Mac 账号将解锁。',
    eraseRequiresReleaseHint: '请先解除这台公司 Mac，再授权清除。',
    eraseConfirmAction: '授权永久清除',
    eraseConfirmingAction: '正在授权…',
    eraseAuthorizedToast: '已授权永久清除。请在该公司 Mac 上完成清理。',
    declareLostAction: '声明主机丢失',
    declareLostDialogTitle: '声明这台公司 Mac 已丢失？',
    declareLostDialogWarning: '此操作将永久停用旧主机，无法撤销。',
    declareLostDialogBody: '如果该 Mac 永久无法访问或已报废，请使用此选项。旧主机将永久无法恢复，即使重新上线也需先完成清除。之后你可以为 %1$@ 指定一台新的公司 Mac。',
    declareLostConfirmAction: '声明丢失',
    declareLostConfirmingAction: '正在标记丢失…',
    declareLostSuccessToast: '已将旧公司 Mac 标记为丢失。你现在可以指定替代主机。',
    cleanupDialogTitle: '清除本地公司工作区？',
    cleanupDialogBody: '确认后将删除此 Mac 账号上的本地公司 Work 数据并上报完成。完成后可重新设置个人 Work。',
    cleanupConfirmAction: '立即清除工作区',
    cleanupConfirmingAction: '正在清除…',
    cleanupSuccessToast: '公司工作区已清除并确认。',
    cleanupSupersededNotice: '此主机在清理执行前已被恢复，因此未删除任何数据。',
    threadListTitle: '会话',
    threadListLoading: '正在加载会话…',
    threadListEmptyTitle: '暂无会话',
    threadListEmptyBody: '在公司 Mac 上为此项目启动的编程会话会显示在这里。新会话需在主机 Mac 上发起。',
    threadListLiveBadge: '实时',
    threadListRefreshing: '正在更新会话…',
    threadListCountOne: '1 个会话',
    threadListCountMany: '%1$lld 个会话',
    threadListUnavailableTitle: '会话暂时不可用',
    threadListUnavailableBody: '暂时无法从公司 Mac 加载会话。请稍后刷新重试。',
    threadListOfflineTitle: '公司 Mac 已离线',
    threadListOfflineBody: '公司 Mac 离线时不显示会话。重新连接后将再次显示。',
    threadListDeniedTitle: '无法查看这些会话',
    threadListDeniedBody: '你对此项目会话的访问权限已结束或变更。如仍需访问，请联系公司所有者或管理员。',
    threadDetailLoading: '正在加载会话…',
    threadDetailLiveBadge: '实时',
    threadDetailRefreshing: '正在刷新会话…',
    threadDetailReplacedTitle: '会话视图已更新',
    threadDetailReplacedBody: '连接或你的权限已更新，因此已从公司 Mac 重新加载此会话。',
    threadDetailPartialBanner: '正在显示近期动态，部分更早的记录未在此展示。',
    threadDetailWithdrawnTitle: '会话已不可用',
    threadDetailWithdrawnBody: '此会话已被隐藏、关闭，或你的访问权限已变更，因此已清除当前屏幕中的内容。',
    threadDetailOfflineTitle: '公司 Mac 已离线',
    threadDetailOfflineBody: '由于公司 Mac 已断开连接，实时更新已暂停。内容保留在主机 Mac 上，待其重新上线后可继续查看。',
    threadDetailUnavailableTitle: '无法加载此会话',
    threadDetailUnavailableBody: '暂时无法从公司 Mac 获取此会话。请稍后刷新重试。',
    threadHeaderHostOriginHint: '新会话在公司 Mac 上发起。',
    threadStatusRunning: '运行中',
    threadStatusWaiting: '等待中',
    threadStatusCompleted: '已完成',
    threadStatusStopped: '已停止',
    threadStatusFailed: '失败',
    threadWorkedFor: '已处理 %1$@',
    threadMobileViewExpiredBanner: '为保持内容最新，已清除此视图。请刷新以从公司 Mac 重新加载实时状态。',
    diffSectionTitle: '变更内容',
    diffViewAction: '查看差异',
    diffHideAction: '隐藏差异',
    diffLoading: '正在加载变更…',
    diffEmpty: '此轮没有文件变更。',
    diffSummaryFilesOne: '更改了 1 个文件',
    diffSummaryFilesCount: '更改了 %1$lld 个文件',
    diffTooLargeNotice: '此差异内容过大，无法在此显示。请在公司 Mac 上查看完整变更。',
    diffDesktopOnlyNotice: '完整代码差异仅在桌面端和公司 Mac 上提供。',
    diffLoadError: '无法加载此轮变更，请重试。',
    actorYou: '你',
    actorSentBy: '由 %1$@ 发送',
    actorRoleOwner: '所有者',
    actorRoleAdmin: '管理员',
    actorRoleMember: '成员',
    actorFormerMember: '前成员',
    actorUnknownMember: '未知成员',
    actorRosterUnavailableHint: '暂时无法加载成员姓名。',
    requestCardTitle: '等待审核的操作',
    requestQuestionCardTitle: '等待在公司 Mac 上回答的问题',
    requestDenyAction: '拒绝',
    requestDenyingAction: '正在拒绝…',
    requestDenyConfirmTitle: '拒绝此请求？',
    requestDenyConfirmBody: '拒绝后，会话将不会执行此操作。如需批准，请直接在公司 Mac 上审核。',
    requestDenyConfirmAction: '拒绝请求',
    requestReviewOnHostBadge: '请在主机上审核',
    requestReviewOnHostNote: '批准和表单填写均在公司 Mac 上完成。你可以在此处拒绝此请求，或在主机 Mac 上批准。',
    requestQuestionHostOnlyNote: '问题和表单需直接在公司 Mac 上回答。',
    requestReadOnlyBadge: '仅查看',
    requestReadOnlyNote: '你当前为仅查看权限。拥有回复权限的成员可以拒绝此请求，或由人员在公司 Mac 上处理。',
    requestStatusRecordedPending: '已记录拒绝 · 等待公司 Mac 接收',
    requestStatusDelivered: '已送达公司 Mac',
    requestStatusDeliveryFailed: '无法将你的决定送达公司 Mac。请检查主机状态后重试。',
    requestStatusDeniedByYou: '已由你拒绝',
    requestStatusDeniedByTeammate: '已由 %1$@ 拒绝',
    requestStatusResolvedByTeammate: '已由 %1$@ 处理',
    requestStatusResolvedAtHost: '已在公司 Mac 上处理',
    requestStatusResolverUnknown: '已处理（操作人未知）',
    requestStatusExpired: '已过期',
    requestStatusCancelled: '已取消',
    requestAlreadyResolvedNotice: '此请求已被处理。',
    requestOutcomeUnknownNotice: '你的决定已记录，但无法确认最终结果。请刷新以查看最新状态。',
    composerPlaceholder: '回复此会话…',
    composerReadOnlyPlaceholder: '你对此项目只有查看权限',
    composerSendAction: '发送',
    composerSending: '正在发送…',
    composerQueueHint: '如果当前有运行中的任务，你的回复会排队等待下一轮处理，不会打断当前任务。',
    replyStatusStarted: '回复已发送 · 已开始运行',
    replyStatusQueuedPosition: '已排队 · 第 %1$lld 位',
    replyQueuedBadge: '排队中',
    replyQueuedItemSubtitle: '等待当前运行完成 · 第 %1$lld 位',
    replyStatusWithdrawnTitle: '启动前已撤回',
    replyStatusWithdrawnBody: '由于权限、资金或主机状态发生变化，这条排队中的回复在启动前已被取消。',
    replyErrorQueueFull: '回复队列已满（每个会话最多排队 8 条，每人最多 3 条）。请等待一轮完成后重试。',
    replyErrorFundingUnavailable: '由于公司 Work 资金当前不可用，无法发送回复。请联系所有者或管理员检查公司资金设置。',
    replyErrorDailyLimit: '已达到今日公司 Work 的消费上限，无法发送回复。',
    replyErrorPayerStopped: '公司消费当前已暂停，无法发送回复。',
    replyErrorAuthorityDenied: '你当前没有权限在此项目中回复。',
    replyErrorFailedTextKept: '无法发送你的回复。输入的内容仍保留在输入框中，你可以重试。',
    runEndedFundingNotice: '由于公司 Work 资金变为不可用，此次运行已停止。',
    stopRunAction: '停止运行',
    stopRunStoppingAction: '正在停止…',
    stopRunConfirmTitle: '停止当前运行？',
    stopRunConfirmBody: '这将中止公司 Mac 上当前正在进行的编程运行。已写入的更改会保留在主机上。',
    stopRunConfirmAction: '停止运行',
    stopRunSuccessToast: '已停止当前运行。',
    stopRunStoppedByTeammate: '已由 %1$@ 停止',
    stopRunChangedNotice: '此会话当前已切换为另一项运行。请刷新后再停止。',
    stopRunError: '暂时无法停止运行，请重试。',
    settingsSectionTitle: '公司 Work 设置',
    workSwitchLabel: '公司 Work',
    workSwitchDescription: '允许项目成员查看并协作处理指定公司 Mac 上运行的编程会话。',
    workSwitchTurnOffConfirmTitle: '关闭公司 Work？',
    workSwitchTurnOffConfirmBody: '你的公司 Mac 将立即暂停并封存，正在进行的运行将停止发起新的 AI 请求，在重新开启公司 Work 前，成员无法查看或回复。',
    workSwitchTurnOffConfirmAction: '关闭',
    workSwitchTurnedOnToast: '已开启公司 Work。',
    workSwitchTurnedOffToast: '已关闭公司 Work，主机已封存。',
    spendSectionTitle: '公司 Work 消费',
    spendStatusOn: '消费已开启',
    spendStatusOnDetail: '公司 Work 会话由公司钱包支付。',
    spendStatusOff: '消费已关闭',
    spendStatusOffDetail: '公司资金已关闭，因此成员无法发起新运行或发送回复。查看会话、拒绝请求和停止运行仍可使用。',
    spendStatusLowBalance: '余额不足',
    spendStatusLowBalanceDetail: '公司钱包余额低于单次运行要求，新回复已暂停。请为公司钱包充值以恢复。已开始的运行仍可在其预留额度内完成。',
    spendStatusDailyLimit: '已达每日上限',
    spendStatusDailyLimitDetail: '已达到今日公司 Work 的每日消费上限。新回复将于明日恢复，也可在账单设置中提高上限。已开始的运行仍可在其预留额度内完成。',
    spendStatusPayerStopped: '消费已暂停',
    spendStatusPayerStoppedDetail: '公司消费当前已暂停，进行中和新建的 Work 运行均无法继续。请检查公司账单设置以解决此问题。',
    spendDailyPoolNote: '公司 Work 使用独立的每日消费额度，与对话和看板的每日上限分开计算。',
    spendManageBillingAction: '管理账单',
    memberAuthoritySectionTitle: '项目成员权限',
    memberAuthoritySectionSubtitle: '选择此项目中的成员在公司 Work 中可执行的操作。项目内的所有者和管理员始终拥有全部可用权限。',
    memberAuthorityReadLabel: '仅查看',
    memberAuthorityReadDescription: '成员可以查看会话、状态和变更，但无法发送回复、拒绝请求或停止运行。',
    memberAuthorityReplyLabel: '查看和回复',
    memberAuthorityDefaultBadge: '默认',
    memberAuthorityReplyDescription: '成员可以查看会话、发送后续回复、拒绝待处理请求以及停止当前运行。',
    memberAuthorityApproveLabel: '查看、回复和批准',
    memberAuthorityApproveV1Note: '当前与“查看和回复”权限相同——远程批准尚未开启，仍需在公司 Mac 上完成。',
    memberAuthoritySavedToast: '已更新项目成员权限。',
    memberAuthoritySaveError: '暂时无法更新成员权限，请重试。',
    errorSessionExpiredTitle: '请重新登录以继续',
    errorSessionExpiredBody: '登录已过期。请重新登录以访问公司 Work。',
    errorSignInAgainAction: '重新登录',
    errorRateLimited: '操作过于频繁，请稍后再试。',
    errorNetworkOffline: '当前处于离线状态。请检查网络连接后重试。',
    errorUnavailableGeneric: '公司 Work 暂时不可用，请稍后再试。',
    errorConflictReload: '公司 Work 设置已在其他位置更改，已加载最新状态。',
    errorActionUnavailable: '暂时无法完成此操作，请刷新后重试。'
  },
  'zh-hant': {
    navTitle: 'Work',
    paneTitle: '公司 Work',
    paneSubtitle: '在公司 Mac 上執行的共享程式開發工作階段。',
    refreshAction: '重新整理',
    refreshingLabel: '正在重新整理…',
    retryAction: '再試一次',
    cancelAction: '取消',
    closeAction: '關閉',
    confirmAction: '確認',
    doneAction: '完成',
    entryLoading: '正在載入公司 Work…',
    entryWorkOffTitle: '公司 Work 已關閉',
    entryWorkOffBody: '此公司目前已關閉共享程式開發工作階段。請聯絡擁有者或管理員開啟公司 Work。',
    entryWorkOffAdminBody: '開啟公司 Work 後，即可指定一台公司 Mac，讓專案成員檢視並協作處理程式開發工作階段。',
    entryTurnOnWorkAction: '開啟公司 Work',
    entryNoHostTitle: '尚未設定公司 Mac',
    entryNoHostBody: '此公司尚未指定用於 Work 的公司 Mac。擁有者或管理員可在專用公司 Mac 上完成設定。',
    entryNoHostAdminBody: '在公司管理的 Mac 上為一個專案指定專用 macOS 登入帳號，團隊成員即可檢視並回覆工作階段。',
    entryHostListedSubtitle: '%2$@ 上的 %1$@',
    entryDeniedTitle: '無法存取',
    entryDeniedBody: '你沒有存取此團隊空間中公司 Work 的權限。如有疑問，請聯絡擁有者或管理員確認你的公司成員資格。',
    entryErrorTitle: '無法載入公司 Work',
    entryErrorBody: '檢查公司 Work 狀態時發生問題。請檢查網路連線後再試一次。',
    entrySetupMacTitle: '設定此 Mac 以開啟公司 Work',
    entrySetupMacBody: '檢視或回覆公司程式開發工作階段前，請先在你的 Atum 帳號中註冊這台 Mac。',
    entrySetupMacAction: '設定此 Mac',
    entryUpdateRequiredTitle: '更新 Atum 以使用公司 Work',
    entryUpdateRequiredBody: '安裝最新版 Atum，即可檢視並回應公司共享程式開發工作階段。',
    projectHeaderLabel: '專案',
    projectBadge: '專案：%1$@',
    projectOnProjectHint: '正在顯示 %1$@ 的共享工作串。',
    projectNotMemberBadge: '不在此專案中',
    projectNotMemberTitle: '目前沒有指派給你的 Work 專案',
    projectNotMemberBody: '你尚未加入此公司 Mac 上執行的專案。請聯絡公司擁有者或管理員將你加入專案，即可檢視其工作串。',
    projectNotMemberAdminNote: '擁有者與管理員同樣需要先加入該專案，才能檢視其中的工作串。',
    projectErrorTitle: '無法載入專案存取權限',
    projectErrorBody: '暫時無法確認你所屬的專案。請檢查網路連線後再試一次。',
    hostCardSectionTitle: '公司 Mac',
    hostCardProjectLabel: '專案',
    hostCardCustodianLabel: '主機負責人',
    hostCardLastSeenLabel: '上次上線：%1$@',
    hostCardYourAccessLabel: '你的權限',
    hostCardAccessRead: '僅檢視',
    hostCardAccessReply: '檢視與回覆',
    hostCardAccessOwnerAdmin: '擁有者或管理員',
    hostCardTeammateDisclosure: '主機負責人以及擁有此 Mac 管理員權限的人都可以讀取此專案的檔案。',
    hostStatusReady: '就緒',
    hostCardReadyBody: '已連線，可供專案成員使用。',
    hostStatusSuspendedWorkOff: '已暫停 · Work 已關閉',
    hostCardSuspendedWorkOffBody: '公司 Work 已關閉，此主機已暫停並封存。重新開啟公司 Work 後將恢復同一個工作區。',
    hostStatusSuspendedNeedsAdmin: '已暫停 · 需要擁有者或管理員',
    hostCardSuspendedNeedsAdminBody: '原主機負責人已不再活躍，因此主機已暫停並封存。專案內的擁有者或管理員可登入該 Mac 帳號以恢復主機或授權清除。',
    hostStatusReleased: '已解除 · 已封存',
    hostCardReleasedBody: '這台公司 Mac 已解除並封存。在擁有者或管理員於該 Mac 上恢復此專案或授權永久清除之前，成員無法存取。',
    hostStatusEraseAuthorized: '已授權清除',
    hostCardEraseAuthorizedBody: '已為此公司 Mac 授權永久清除，無法再恢復。正在等待擁有者或管理員在該 Mac 帳號上完成工作區清除。',
    hostStatusLost: '已宣告遺失 · 未確認',
    hostCardLostBody: '這台公司 Mac 已因遺失被永久停用，無法恢復。即使它日後重新上線，也會保持鎖定直到完成清除。你現在可以為專案指定一台新的公司 Mac。',
    hostStatusOffline: '離線',
    hostCardOfflineLastSeen: '離線 · 上次上線 %1$@',
    hostCardOfflineBody: '公司 Mac 目前未連線。工作串儲存在公司 Mac 上，離線期間不會留存在此裝置上。',
    hostStatusNeedsUpdate: '需要更新 Work',
    hostCardNeedsUpdateBody: '公司 Mac 上的 Atum 需要更新後，團隊成員才能開啟共享工作串。',
    hostStatusUnavailable: '無法使用',
    hostCardUnavailableBody: '暫時無法連線到公司 Mac。請稍後重新整理再試。',
    hostModeNotDesignatedTitle: '尚未指定為公司主機',
    hostModeNotDesignatedBody: '此 Mac 帳號尚未託管任何公司 Work 專案。',
    hostModeDesignatingTitle: '正在設定公司主機…',
    hostModeDesignatingBody: '正在準備專用公司工作區，並鎖定此 Mac 帳號上的個人 Work。',
    hostModeActiveTitle: '公司主機執行中',
    hostModeActiveBody: '正在為 %2$@ 託管 %1$@。指定期間，此 Mac 帳號上的個人 Work 已隔離並鎖定。',
    hostModeSuspendedTitle: '公司主機已暫停',
    hostModeSuspendedBody: '共享存取已暫停，此公司工作區已封存，直到擁有者或管理員恢復主機或重新開啟公司 Work。',
    hostModeSealedTitle: '公司工作區已封存',
    hostModeSealedBody: '此 Mac 帳號中仍保留著已封存的公司工作區。在恢復同一個專案或完成永久清除之前，個人 Work 將保持鎖定。',
    hostModeCleanupPendingTitle: '等待在此 Mac 上清除資料',
    hostModeCleanupPendingBody: '擁有者或管理員已授權清除此公司工作區。完成清除後將刪除本機公司資料，並解鎖此 Mac 帳號。',
    hostModeCleanupCompleteAction: '完成清除',
    hostModeCleanupErasingStatus: '正在清除公司工作區並確認…',
    hostModeErasedTitle: '公司工作區已清除',
    hostModeErasedBody: '本機公司 Work 資料已清除並確認。此 Mac 帳號不再被指定為公司主機。',
    hostModeRefusedOtherProjectTitle: '此 Mac 帳號已關聯其他專案',
    hostModeRefusedOtherProjectBody: '一個 macOS 帳號只能託管一個公司專案。請先清除並確認現有工作區，或改用全新的 macOS 登入帳號。',
    hostModeRefusedPolicyLinkTitle: '組織政策禁止遠端主機連線',
    hostModeRefusedPolicyLinkBody: '這台 Mac 的系統政策不允許受管連線，因此無法指定為公司 Work 主機。',
    hostModeErrorTitle: '公司主機發生問題',
    hostModeErrorBody: '暫時無法驗證或啟動公司主機。請檢查網路連線後再試一次。',
    personalWorkLockedOnCompanyHostTitle: '此 Mac 帳號上的個人 Work 已鎖定',
    personalWorkLockedOnCompanyHostBody: '此 macOS 帳號已被指定為 %1$@ 的公司主機。在公司主機永久清除並確認之前，個人 Work 與此完全隔離且無法使用。',
    personalWorkReacceptAfterEraseTitle: '請重新確認個人 Work',
    personalWorkReacceptAfterEraseBody: '此 Mac 帳號先前曾用作公司主機，現已完成清除。在此開始個人工作階段前，請重新檢視並同意個人 Work 設定。',
    personalWorkReacceptAction: '檢視並同意',
    designateAction: '指定此 Mac',
    designateDialogTitle: '將此 Mac 指定為公司 Work 主機？',
    designateDialogBody: '將此 macOS 帳號設為 %2$@ 中 %1$@ 的專用公司主機。',
    designateBulletDedicatedAccount: '請使用公司管理的 Mac 上僅存放此專案的專用 macOS 登入帳號。',
    designateBulletPersonalSeparated: '指定期間，此 Mac 帳號上的個人 Work 將被隔離並鎖定，絕不會分享你的個人 Work 或個人專案中的任何內容。',
    designateBulletOneProjectOnly: '這台 Mac 僅託管 %2$@ 的 %1$@。日後如需切換其他專案或公司，必須先完成清除確認。',
    designateBulletCompanyPays: '此處的程式開發工作階段僅從 %1$@ 的公司錢包扣費，絕不會從你的個人錢包扣費。',
    designateCustodyAttestationCheckbox: '我確認這是公司管理的 Mac 上僅用於 %1$@ 的專用 macOS 登入帳號。',
    designateConfirmAction: '確認並指定',
    designateConfirmingAction: '正在指定…',
    designateSuccessToast: '已將此 Mac 指定用於 %1$@。',
    resumeAction: '恢復主機',
    resumeDialogTitle: '在此 Mac 上恢復公司 Work？',
    resumeDialogBody: '你將成為此 Mac 帳號上 %2$@ 中 %1$@ 的目前主機負責人。現有工作串紀錄保持不變，個人 Work 仍將保持隔離與鎖定。',
    resumeConfirmAction: '恢復主機',
    resumeConfirmingAction: '正在恢復…',
    resumeSuccessToast: '已恢復 %1$@ 的公司主機。',
    releaseAction: '解除主機',
    releaseDialogTitle: '解除這台公司 Mac？',
    releaseDialogBody: '團隊成員將立即失去存取權限，該 Mac 上的公司工作區將被封存。在擁有者或管理員於該機恢復此專案或授權永久清除之前，歷史紀錄會完整保留。',
    releaseConfirmAction: '解除並封存',
    releaseConfirmingAction: '正在解除…',
    releaseSuccessToast: '已解除並封存公司 Mac。',
    eraseAction: '授權清除',
    eraseDialogTitle: '授權永久清除？',
    eraseDialogWarning: '此操作為單向且無法復原。',
    eraseDialogBody: '一旦授權清除，這台公司 Mac 將永久無法恢復（即使誤操作亦然）。待擁有者或管理員在該 Mac 上完成清理後，本機公司工作區將被刪除，隨後該 Mac 帳號將解鎖。',
    eraseRequiresReleaseHint: '請先解除這台公司 Mac，再授權清除。',
    eraseConfirmAction: '授權永久清除',
    eraseConfirmingAction: '正在授權…',
    eraseAuthorizedToast: '已授權永久清除。請在該公司 Mac 上完成清理。',
    declareLostAction: '宣告主機遺失',
    declareLostDialogTitle: '宣告這台公司 Mac 已遺失？',
    declareLostDialogWarning: '此操作將永久停用舊主機，無法復原。',
    declareLostDialogBody: '如果該 Mac 永久無法連線或已報廢，請使用此選項。舊主機將永久無法恢復，即使重新上線也需先完成清除。之後你可以為 %1$@ 指定一台新的公司 Mac。',
    declareLostConfirmAction: '宣告遺失',
    declareLostConfirmingAction: '正在標記遺失…',
    declareLostSuccessToast: '已將舊公司 Mac 標記為遺失。你現在可以指定替代主機。',
    cleanupDialogTitle: '清除本機公司工作區？',
    cleanupDialogBody: '確認後將刪除此 Mac 帳號上的本機公司 Work 資料並回報完成。完成後可重新設定個人 Work。',
    cleanupConfirmAction: '立即清除工作區',
    cleanupConfirmingAction: '正在清除…',
    cleanupSuccessToast: '公司工作區已清除並確認。',
    cleanupSupersededNotice: '此主機在清理執行前已被恢復，因此未刪除任何資料。',
    threadListTitle: '工作串',
    threadListLoading: '正在載入工作串…',
    threadListEmptyTitle: '目前沒有工作串',
    threadListEmptyBody: '在公司 Mac 上為此專案啟動的程式開發工作串會顯示在這裡。新工作串需在主機 Mac 上發起。',
    threadListLiveBadge: '即時',
    threadListRefreshing: '正在更新工作串…',
    threadListCountOne: '1 個工作串',
    threadListCountMany: '%1$lld 個工作串',
    threadListUnavailableTitle: '工作串暫時無法使用',
    threadListUnavailableBody: '暫時無法從公司 Mac 載入工作串。請稍後重新整理再試。',
    threadListOfflineTitle: '公司 Mac 已離線',
    threadListOfflineBody: '公司 Mac 離線時不顯示工作串。重新連線後將再次顯示。',
    threadListDeniedTitle: '無法檢視這些工作串',
    threadListDeniedBody: '你對此專案工作串的存取權限已結束或變更。如仍需存取，請聯絡公司擁有者或管理員。',
    threadDetailLoading: '正在載入工作串…',
    threadDetailLiveBadge: '即時',
    threadDetailRefreshing: '正在重新整理工作串…',
    threadDetailReplacedTitle: '工作串檢視已更新',
    threadDetailReplacedBody: '連線或你的權限已更新，因此已從公司 Mac 重新載入此工作串。',
    threadDetailPartialBanner: '正在顯示近期動態，部分更早的紀錄未在此顯示。',
    threadDetailWithdrawnTitle: '工作串已無法使用',
    threadDetailWithdrawnBody: '此工作串已被隱藏、關閉，或你的存取權限已變更，因此已清除目前畫面中的內容。',
    threadDetailOfflineTitle: '公司 Mac 已離線',
    threadDetailOfflineBody: '由於公司 Mac 已中斷連線，即時更新已暫停。內容保留在主機 Mac 上，待其重新上線後可繼續檢視。',
    threadDetailUnavailableTitle: '無法載入此工作串',
    threadDetailUnavailableBody: '暫時無法從公司 Mac 取得此工作串。請稍後重新整理再試。',
    threadHeaderHostOriginHint: '新工作串在公司 Mac 上發起。',
    threadStatusRunning: '執行中',
    threadStatusWaiting: '等待中',
    threadStatusCompleted: '已完成',
    threadStatusStopped: '已停止',
    threadStatusFailed: '失敗',
    threadWorkedFor: '已處理 %1$@',
    threadMobileViewExpiredBanner: '為保持內容最新，已清除此檢視。請重新整理以從公司 Mac 重新載入即時狀態。',
    diffSectionTitle: '變更內容',
    diffViewAction: '檢視差異',
    diffHideAction: '隱藏差異',
    diffLoading: '正在載入變更…',
    diffEmpty: '此輪沒有檔案變更。',
    diffSummaryFilesOne: '變更了 1 個檔案',
    diffSummaryFilesCount: '變更了 %1$lld 個檔案',
    diffTooLargeNotice: '此差異內容過大，無法在此顯示。請在公司 Mac 上檢視完整變更。',
    diffDesktopOnlyNotice: '完整程式碼差異僅在桌面版與公司 Mac 上提供。',
    diffLoadError: '無法載入此輪變更，請再試一次。',
    actorYou: '你',
    actorSentBy: '由 %1$@ 傳送',
    actorRoleOwner: '擁有者',
    actorRoleAdmin: '管理員',
    actorRoleMember: '成員',
    actorFormerMember: '前成員',
    actorUnknownMember: '未知成員',
    actorRosterUnavailableHint: '暫時無法載入成員姓名。',
    requestCardTitle: '等待檢視的操作',
    requestQuestionCardTitle: '等待在公司 Mac 上回答的問題',
    requestDenyAction: '拒絕',
    requestDenyingAction: '正在拒絕…',
    requestDenyConfirmTitle: '拒絕此請求？',
    requestDenyConfirmBody: '拒絕後，工作階段將不會執行此操作。如需核准，請直接在公司 Mac 上檢視。',
    requestDenyConfirmAction: '拒絕請求',
    requestReviewOnHostBadge: '請在主機上檢視',
    requestReviewOnHostNote: '核准與表單填寫均在公司 Mac 上完成。你可以在此處拒絕此請求，或在主機 Mac 上核准。',
    requestQuestionHostOnlyNote: '問題與表單需直接在公司 Mac 上回答。',
    requestReadOnlyBadge: '僅檢視',
    requestReadOnlyNote: '你目前為僅檢視權限。擁有回覆權限的成員可以拒絕此請求，或由人員在公司 Mac 上處理。',
    requestStatusRecordedPending: '已記錄拒絕 · 等待公司 Mac 接收',
    requestStatusDelivered: '已送達公司 Mac',
    requestStatusDeliveryFailed: '無法將你的決定送達公司 Mac。請檢查主機狀態後再試一次。',
    requestStatusDeniedByYou: '已由你拒絕',
    requestStatusDeniedByTeammate: '已由 %1$@ 拒絕',
    requestStatusResolvedByTeammate: '已由 %1$@ 處理',
    requestStatusResolvedAtHost: '已在公司 Mac 上處理',
    requestStatusResolverUnknown: '已處理（操作人未知）',
    requestStatusExpired: '已過期',
    requestStatusCancelled: '已取消',
    requestAlreadyResolvedNotice: '此請求已被處理。',
    requestOutcomeUnknownNotice: '你的決定已記錄，但無法確認最終結果。請重新整理以檢視最新狀態。',
    composerPlaceholder: '回覆此工作串…',
    composerReadOnlyPlaceholder: '你對此專案僅有檢視權限',
    composerSendAction: '傳送',
    composerSending: '正在傳送…',
    composerQueueHint: '如果目前有執行中的任務，你的回覆會排隊等待下一輪處理，不會中斷目前任務。',
    replyStatusStarted: '回覆已傳送 · 已開始執行',
    replyStatusQueuedPosition: '已排隊 · 第 %1$lld 位',
    replyQueuedBadge: '排隊中',
    replyQueuedItemSubtitle: '等待目前執行完成 · 第 %1$lld 位',
    replyStatusWithdrawnTitle: '啟動前已撤回',
    replyStatusWithdrawnBody: '由於權限、資金或主機狀態發生變化，這則排隊中的回覆在啟動前已被取消。',
    replyErrorQueueFull: '回覆佇列已滿（每個工作串最多排隊 8 則，每人最多 3 則）。請等待一輪完成後再試。',
    replyErrorFundingUnavailable: '由於公司 Work 資金目前無法使用，無法傳送回覆。請聯絡擁有者或管理員檢查公司資金設定。',
    replyErrorDailyLimit: '已達到今日公司 Work 的消費上限，無法傳送回覆。',
    replyErrorPayerStopped: '公司消費目前已暫停，無法傳送回覆。',
    replyErrorAuthorityDenied: '你目前沒有權限在此專案中回覆。',
    replyErrorFailedTextKept: '無法傳送你的回覆。輸入的內容仍保留在輸入框中，你可以重試。',
    runEndedFundingNotice: '由於公司 Work 資金變為無法使用，此次執行已停止。',
    stopRunAction: '停止執行',
    stopRunStoppingAction: '正在停止…',
    stopRunConfirmTitle: '停止目前執行？',
    stopRunConfirmBody: '這將中止公司 Mac 上目前正在進行的程式開發執行。已寫入的變更會保留在主機上。',
    stopRunConfirmAction: '停止執行',
    stopRunSuccessToast: '已停止目前執行。',
    stopRunStoppedByTeammate: '已由 %1$@ 停止',
    stopRunChangedNotice: '此工作串目前已切換為另一項執行。請重新整理後再停止。',
    stopRunError: '暫時無法停止執行，請再試一次。',
    settingsSectionTitle: '公司 Work 設定',
    workSwitchLabel: '公司 Work',
    workSwitchDescription: '允許專案成員檢視並協作處理指定公司 Mac 上執行的程式開發工作階段。',
    workSwitchTurnOffConfirmTitle: '關閉公司 Work？',
    workSwitchTurnOffConfirmBody: '你的公司 Mac 將立即暫停並封存，進行中的執行將停止發起新的 AI 請求，在重新開啟公司 Work 前，成員無法檢視或回覆。',
    workSwitchTurnOffConfirmAction: '關閉',
    workSwitchTurnedOnToast: '已開啟公司 Work。',
    workSwitchTurnedOffToast: '已關閉公司 Work，主機已封存。',
    spendSectionTitle: '公司 Work 消費',
    spendStatusOn: '消費已開啟',
    spendStatusOnDetail: '公司 Work 工作階段由公司錢包支付。',
    spendStatusOff: '消費已關閉',
    spendStatusOffDetail: '公司資金已關閉，因此成員無法發起新執行或傳送回覆。檢視工作串、拒絕請求與停止執行仍可使用。',
    spendStatusLowBalance: '餘額不足',
    spendStatusLowBalanceDetail: '公司錢包餘額低於單次執行要求，新回覆已暫停。請為公司錢包加值以恢復。已開始的執行仍可在其預留額度內完成。',
    spendStatusDailyLimit: '已達每日上限',
    spendStatusDailyLimitDetail: '已達到今日公司 Work 的每日消費上限。新回覆將於明日恢復，也可在帳單設定中提高上限。已開始的執行仍可在其預留額度內完成。',
    spendStatusPayerStopped: '消費已暫停',
    spendStatusPayerStoppedDetail: '公司消費目前已暫停，進行中與新建的 Work 執行均無法繼續。請檢查公司帳單設定以解決此問題。',
    spendDailyPoolNote: '公司 Work 使用獨立的每日消費額度，與對話和看板的每日上限分開計算。',
    spendManageBillingAction: '管理帳單',
    memberAuthoritySectionTitle: '專案成員權限',
    memberAuthoritySectionSubtitle: '選擇此專案中的成員在公司 Work 中可執行的操作。專案內的擁有者與管理員始終擁有全部可用權限。',
    memberAuthorityReadLabel: '僅檢視',
    memberAuthorityReadDescription: '成員可以檢視工作串、狀態與變更，但無法傳送回覆、拒絕請求或停止執行。',
    memberAuthorityReplyLabel: '檢視與回覆',
    memberAuthorityDefaultBadge: '預設',
    memberAuthorityReplyDescription: '成員可以檢視工作串、傳送後續回覆、拒絕待處理請求以及停止目前執行。',
    memberAuthorityApproveLabel: '檢視、回覆與核准',
    memberAuthorityApproveV1Note: '目前與「檢視與回覆」權限相同——遠端核准尚未開啟，仍需在公司 Mac 上完成。',
    memberAuthoritySavedToast: '已更新專案成員權限。',
    memberAuthoritySaveError: '暫時無法更新成員權限，請再試一次。',
    errorSessionExpiredTitle: '請重新登入以繼續',
    errorSessionExpiredBody: '登入已過期。請重新登入以存取公司 Work。',
    errorSignInAgainAction: '重新登入',
    errorRateLimited: '操作過於頻繁，請稍後再試。',
    errorNetworkOffline: '目前處於離線狀態。請檢查網路連線後再試一次。',
    errorUnavailableGeneric: '公司 Work 暫時無法使用，請稍後再試。',
    errorConflictReload: '公司 Work 設定已在其他位置變更，已載入最新狀態。',
    errorActionUnavailable: '暫時無法完成此操作，請重新整理後再試。'
  }
}

/** The locales this table carries, for tests and the export. */
export const COMPANY_WORK_COPY_LOCALES = Object.keys(copies) as Locale[]

export function companyWorkCopy(locale: string): CompanyWorkCopy {
  return copies[locale as Locale] ?? copies.en
}

export function useCompanyWorkCopy(): CompanyWorkCopy {
  const { locale } = useI18n()

  return companyWorkCopy(locale)
}

/**
 * Fills the locked positional tokens: `%1$@` / `%1$lld` take the first argument, `%2$@` / `%2$lld` the
 * second. A token without an argument is left as written, so a missing value is visible in review.
 */
export function formatCompanyWorkCopy(template: string, ...args: ReadonlyArray<string | number>): string {
  return template.replace(/%(\d)\$(?:@|lld)/gu, (token, index: string) => {
    const value = args[Number(index) - 1]

    return value === undefined ? token : String(value)
  })
}

/** Typed fillers for the 24 parameterized keys (Section 8 manifest order and argument types). */
export const companyWorkFormat = {
  entryHostListedSubtitle: (copy: CompanyWorkCopy, projectName: string, hostName: string) =>
    formatCompanyWorkCopy(copy.entryHostListedSubtitle, projectName, hostName),
  projectBadge: (copy: CompanyWorkCopy, projectName: string) => formatCompanyWorkCopy(copy.projectBadge, projectName),
  projectOnProjectHint: (copy: CompanyWorkCopy, projectName: string) =>
    formatCompanyWorkCopy(copy.projectOnProjectHint, projectName),
  hostCardLastSeenLabel: (copy: CompanyWorkCopy, lastSeen: string) =>
    formatCompanyWorkCopy(copy.hostCardLastSeenLabel, lastSeen),
  hostCardOfflineLastSeen: (copy: CompanyWorkCopy, lastSeen: string) =>
    formatCompanyWorkCopy(copy.hostCardOfflineLastSeen, lastSeen),
  hostModeActiveBody: (copy: CompanyWorkCopy, projectName: string, companyName: string) =>
    formatCompanyWorkCopy(copy.hostModeActiveBody, projectName, companyName),
  personalWorkLockedOnCompanyHostBody: (copy: CompanyWorkCopy, companyName: string) =>
    formatCompanyWorkCopy(copy.personalWorkLockedOnCompanyHostBody, companyName),
  designateDialogBody: (copy: CompanyWorkCopy, projectName: string, companyName: string) =>
    formatCompanyWorkCopy(copy.designateDialogBody, projectName, companyName),
  designateBulletOneProjectOnly: (copy: CompanyWorkCopy, projectName: string, companyName: string) =>
    formatCompanyWorkCopy(copy.designateBulletOneProjectOnly, projectName, companyName),
  designateBulletCompanyPays: (copy: CompanyWorkCopy, companyName: string) =>
    formatCompanyWorkCopy(copy.designateBulletCompanyPays, companyName),
  designateCustodyAttestationCheckbox: (copy: CompanyWorkCopy, projectName: string) =>
    formatCompanyWorkCopy(copy.designateCustodyAttestationCheckbox, projectName),
  designateSuccessToast: (copy: CompanyWorkCopy, projectName: string) =>
    formatCompanyWorkCopy(copy.designateSuccessToast, projectName),
  resumeDialogBody: (copy: CompanyWorkCopy, projectName: string, companyName: string) =>
    formatCompanyWorkCopy(copy.resumeDialogBody, projectName, companyName),
  resumeSuccessToast: (copy: CompanyWorkCopy, projectName: string) =>
    formatCompanyWorkCopy(copy.resumeSuccessToast, projectName),
  declareLostDialogBody: (copy: CompanyWorkCopy, projectName: string) =>
    formatCompanyWorkCopy(copy.declareLostDialogBody, projectName),
  /** `threadListCountOne` for one thread, `threadListCountMany` otherwise. */
  threadListCount: (copy: CompanyWorkCopy, count: number) =>
    count === 1 ? copy.threadListCountOne : formatCompanyWorkCopy(copy.threadListCountMany, count),
  threadWorkedFor: (copy: CompanyWorkCopy, duration: string) => formatCompanyWorkCopy(copy.threadWorkedFor, duration),
  /** `diffSummaryFilesOne` for one file, `diffSummaryFilesCount` otherwise. */
  diffSummaryFiles: (copy: CompanyWorkCopy, count: number) =>
    count === 1 ? copy.diffSummaryFilesOne : formatCompanyWorkCopy(copy.diffSummaryFilesCount, count),
  actorSentBy: (copy: CompanyWorkCopy, actorName: string) => formatCompanyWorkCopy(copy.actorSentBy, actorName),
  requestStatusDeniedByTeammate: (copy: CompanyWorkCopy, actorName: string) =>
    formatCompanyWorkCopy(copy.requestStatusDeniedByTeammate, actorName),
  requestStatusResolvedByTeammate: (copy: CompanyWorkCopy, actorName: string) =>
    formatCompanyWorkCopy(copy.requestStatusResolvedByTeammate, actorName),
  replyStatusQueuedPosition: (copy: CompanyWorkCopy, position: number) =>
    formatCompanyWorkCopy(copy.replyStatusQueuedPosition, position),
  replyQueuedItemSubtitle: (copy: CompanyWorkCopy, position: number) =>
    formatCompanyWorkCopy(copy.replyQueuedItemSubtitle, position),
  stopRunStoppedByTeammate: (copy: CompanyWorkCopy, actorName: string) =>
    formatCompanyWorkCopy(copy.stopRunStoppedByTeammate, actorName)
} as const
