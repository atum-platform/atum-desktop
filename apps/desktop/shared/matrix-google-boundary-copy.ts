/**
 * Owner Decision #7 (`M-B4` / `M-B5`): the words for the one-time consumer-plan "training is off"
 * confirmation (`attestation.*`), the Google connect / disconnect boundary in Settings › Connections
 * (`googleBoundary.*`) and the calm Atum Drive & memory sync pill (`syncPill.*`).
 *
 * `en` and `vi` are the locked copy, character for character; `ja`, `zh` and `zh-hant` are the
 * shipped translations with the same keys and placeholders (matrix-google-boundary-copy.test.ts holds
 * every hygiene rule). Change a line only together with the copy spec it came from.
 *
 * Server compatibility: the hashed `chatgpt-google-v1` sentences in src/matrix/chatgpt-training-copy.ts
 * stay the recorded wording until the platform accepts wording v2; `attestation.dialog.checkbox*` is
 * that v2 wording and is not sent to the server yet.
 *
 * Privacy: placeholders take plan names, an account email, closed counts and relative times only,
 * never file names, folder paths, email subjects or error text.
 */
import type { DesktopLocale } from './desktop-locale'

const en = {
  'attestation.banner.title': 'Confirm training is off on {plan}',
  'attestation.banner.titleGeneric': 'Confirm training is off on your linked plan',
  'attestation.banner.body':
    'Before {plan} uses your Google data, confirm once that model training is turned off in your {plan} settings.',
  'attestation.banner.bodyGeneric':
    'Before your linked plan uses your Google data, confirm once that model training is turned off in your plan’s settings.',
  'attestation.banner.action': 'Review and confirm',
  'attestation.banner.dismiss': 'Not now',

  'attestation.dialog.title': 'Use {plan} with your Google data',
  'attestation.dialog.titleGeneric': 'Use your linked plan with Google data',
  'attestation.dialog.intro':
    'To protect your Gmail, Calendar and Google Drive, Atum only uses your linked {plan} plan with Google data when model training is off. You only need to confirm this once.',
  'attestation.dialog.checkbox':
    'Model training is off on my linked {plan} plan, and I’ll keep it off while Google is connected.',
  'attestation.dialog.checkboxGeneric':
    'Model training is off on my linked plan, and I’ll keep it off while Google is connected.',
  'attestation.dialog.transferNote':
    'When you ask about Google content, Atum sends only what’s needed to {plan} to answer your request.',
  'attestation.dialog.settingsHint.chatgpt':
    'In ChatGPT, open Settings › Data controls and turn off “Improve the model for everyone”.',
  'attestation.dialog.settingsHint.claude': 'In Claude, open Settings › Privacy and turn off “Help improve Claude”.',
  'attestation.dialog.settingsHint.antigravity':
    'In Antigravity, check your account privacy settings and make sure model training is turned off.',
  'attestation.dialog.settingsLink.chatgpt': 'Open ChatGPT data controls',
  'attestation.dialog.settingsLink.claude': 'Open Claude privacy settings',
  'attestation.dialog.settingsLink.antigravity': 'Open Antigravity privacy settings',
  'attestation.dialog.settingsLink.generic': 'Open {plan} privacy settings',
  'attestation.dialog.atumProtectedNote': 'Atum’s built-in AI and OpenCode always keep model training off.',
  'attestation.dialog.confirm': 'Confirm and continue',
  'attestation.dialog.confirmPlan': 'Confirm and use {plan}',
  'attestation.dialog.cancel': 'Cancel',
  'attestation.dialog.keepAtum': 'Keep Atum’s AI',
  'attestation.dialog.saving': 'Saving…',
  'attestation.dialog.saveFailed': 'Couldn’t save your confirmation. Nothing changed. Try again.',
  'attestation.dialog.connectionChanged': 'Your {plan} connection changed. Tick the box again to confirm.',

  'attestation.settings.rowTitle': 'Model training off',
  'attestation.settings.rowTitleWithPlan': '{plan} with Google data',
  'attestation.settings.confirmed': 'Model training off · confirmed {date}',
  'attestation.settings.notConfirmed': 'Not confirmed yet. You’ll be asked once before {plan} uses Google data.',
  'attestation.settings.tip':
    'If you turn model training back on in {plan}, revoke this confirmation here so Atum stops sending Google data to {plan}.',
  'attestation.settings.revoke': 'Revoke',
  'attestation.settings.revoking': 'Revoking…',
  'attestation.settings.revokeConfirmTitle': 'Revoke confirmation for {plan}?',
  'attestation.settings.revokeConfirmBody':
    'Your assistants will stop using {plan} with Google data until you confirm again.',
  'attestation.settings.revokePending': 'A reply is still finishing. Try again in a moment.',
  'attestation.settings.revokeFailed': 'Couldn’t revoke right now. Try again.',
  'attestation.settings.readFailed': 'Couldn’t check confirmation status.',

  'attestation.freePlanNote':
    'Atum Free doesn’t access Google. Switch to Atum’s AI or a confirmed plan to use Gmail, Calendar and Google Drive.',

  'googleBoundary.title': 'Google',

  'googleBoundary.subtitle': 'Gmail, Calendar and Google Drive for your assistants.',

  'googleBoundary.sectionTip':
    'Your assistants read only the Google services you turn on, and always ask before sending email or changing events. Disconnect anytime to stop Google access and clear Atum’s searchable Google Drive copy.',

  'googleBoundary.privacyLine': 'Your Atum Drive files and notes stay separate from Google.',

  'googleBoundary.connect': 'Connect Google',

  'googleBoundary.connecting': 'Waiting for Google…',

  'googleBoundary.addAccount': 'Add another Google account',

  'googleBoundary.connected': 'Connected',

  'googleBoundary.connectedAs': 'Connected as {email}',

  'googleBoundary.notConnected': 'Not connected',

  'googleBoundary.needsReconnect': 'Reconnect Google to keep using Gmail, Calendar and Google Drive.',

  'googleBoundary.temporarilyUnavailable':
    'Google is temporarily unavailable. Your connection is still saved — try again in a moment.',

  'googleBoundary.reconnect': 'Reconnect Google',

  'googleBoundary.disclosureWarning': 'If Google shows an unverified app notice, choose Advanced → Continue.',

  'googleBoundary.services.email': 'Gmail',
  'googleBoundary.services.calendar': 'Calendar',
  'googleBoundary.services.drive': 'Google Drive',

  'googleBoundary.notShared': 'Not shared: {services}',

  'googleBoundary.shared': 'Shared: {services}',

  'googleBoundary.scopesUnknown': 'Connected — couldn’t confirm which Google services are shared.',

  'googleBoundary.noneShared': 'No Google services are shared yet.',

  'googleBoundary.denied': 'Google access wasn’t allowed. Nothing was connected.',

  'googleBoundary.cancelled': 'Google connection was cancelled.',

  'googleBoundary.revocationUnknown': 'Couldn’t confirm that Google disconnected. Try Disconnect again.',

  /** Show only on flows that actually accept partial service selection (local OAuth today; hosted only after Platform accepts partial scopes). */
  'googleBoundary.chooseServicesHint': 'On Google’s screen, tick only Gmail, Calendar or Google Drive you want to share.',

  /**
   * Hosted `atum.google-connection/3` read-only selector copy.
   * Gate: render ONLY after GET /google/status echoes `profile === "atum.google-connection/3"`
   * (and `readOnlyConnectEnabled === true` for connecting). Never fall back to `/1`.
   */
  'googleBoundary.readOnly.lead':
    'Choose read-only Google access for your Atum account. No messages are sent and no files or events are changed.',
  'googleBoundary.readOnly.service.email': 'Read mail only — never sends or deletes',
  'googleBoundary.readOnly.service.calendar': 'Read events only — never changes your schedule',
  'googleBoundary.readOnly.service.drive': 'Read files only — never edits or deletes',
  'googleBoundary.readOnly.selectOne': 'Tick at least one service to continue.',
  'googleBoundary.readOnly.continue': 'Continue with Google',
  'googleBoundary.readOnly.verified': 'Verified read-only: {services}',
  'googleBoundary.readOnly.changeServices': 'Change Google services',
  'googleBoundary.readOnly.changeServicesHelp':
    'Reconnect to update which read-only services your Atum account shares.',
  'googleBoundary.readOnly.fullActiveNote':
    'Full Google access is active on your Atum account. Disconnect Google first to switch to read-only access.',
  'googleBoundary.readOnly.changed': 'Your Google connection changed. Refresh and try again.',
  'googleBoundary.readOnly.connectDisabled':
    'Connecting Google is turned off for your Atum account right now. Any existing connection stays visible and can still be disconnected.',

  /** Shown before legacy `/1` connecting (`canConnectLegacyFull`): discloses actual broad permissions in direct positive statements. */
  'googleBoundary.legacyFull.note':
    'Connecting grants your Atum account broader Google permissions. Atum can read, modify and send Gmail. It can also read and edit Calendar, Google Drive, Docs and Sheets, and read Contacts.',

  'googleBoundary.allow': 'Allow',

  'googleBoundary.accountMismatch': 'That Google account doesn’t match the one connected to Atum.',

  'googleBoundary.loadFailed': 'Couldn’t check your Google connection. Try Refresh.',

  'googleBoundary.actionFailed': 'Couldn’t update your Google connection. Try again.',

  'googleBoundary.unavailable': 'Google connections aren’t available in this build.',

  'googleBoundary.disconnect': 'Disconnect Google',

  'googleBoundary.disconnectShort': 'Disconnect',

  'googleBoundary.disconnectTitle': 'Disconnect Google?',

  'googleBoundary.disconnectTitleAccount': 'Disconnect {email}?',

  'googleBoundary.disconnectDescription':
    'Your assistants stop accessing Gmail, Calendar and Google Drive right away, and Atum removes its searchable copy of your Google Drive files. Your files in Google, your Atum Drive, your notes and your past chats stay untouched.',

  'googleBoundary.disconnectConfirm': 'Disconnect Google',

  'googleBoundary.disconnectCancel': 'Cancel',

  'googleBoundary.disconnecting': 'Disconnecting…',

  'googleBoundary.disconnectedBanner':
    'Google disconnected. Your assistants no longer have access to your Google account.',

  'googleBoundary.disconnectFailed': 'Couldn’t disconnect Google right now. Try again.',

  'googleBoundary.assistant.ready':
    'Your assistants can use shared Google data and ask before sending or changing anything.',
  'googleBoundary.assistant.connect': 'Connect Google for Gmail, Calendar and Google Drive.',
  'googleBoundary.assistant.needsAttestation': 'Confirm model training is off on {plan} to use Google with it.',
  'googleBoundary.assistant.pausedFree': 'Google is paused while this assistant uses Atum Free.',

  'syncPill.label.synced': 'Synced',
  'syncPill.label.syncedAgo': 'Synced · {relative}',
  'syncPill.label.syncing': 'Syncing',
  'syncPill.label.pausedLowDisk': 'Paused — low disk space',
  'syncPill.label.needsAttention': 'Needs attention',
  'syncPill.label.checking': 'Checking…',
  'syncPill.label.offline': 'Offline',

  'syncPill.a11y.status': 'Atum Drive and memory sync status: {status}',

  'syncPill.popover.title': 'Drive and memory sync',
  'syncPill.popover.lastSynced': 'Last synced {relative}',
  'syncPill.popover.neverSynced': 'Not synced yet',
  'syncPill.popover.source.atumDrive': 'Atum Drive',
  'syncPill.popover.source.googleDrive': 'Google Drive',
  'syncPill.popover.source.chatMemory': 'Chat memory',
  'syncPill.popover.sourceState.ready': 'Up to date',
  'syncPill.popover.sourceState.readyOne': '1 file ready',
  'syncPill.popover.sourceState.readyCount': '{count} files ready',
  'syncPill.popover.sourceState.empty': 'No files yet',
  'syncPill.popover.sourceState.syncing': 'Updating…',
  'syncPill.popover.sourceState.partial': '{indexed} ready · {skipped} skipped',
  'syncPill.popover.sourceState.notConnected': 'Not connected',
  'syncPill.popover.sourceState.paused': 'Paused',
  'syncPill.popover.sourceState.needsReconnect': 'Reconnect needed',
  'syncPill.popover.sourceState.attention': 'Needs attention',

  'syncPill.detail.synced': 'Your Atum Drive files and searchable memory are up to date.',
  'syncPill.detail.syncing': 'Updating your files and searchable memory. Recent changes will be ready in a moment.',
  'syncPill.detail.pausedLowDisk':
    'Sync paused because storage space is running low. Free up space in Atum Drive so syncing can resume.',
  'syncPill.detail.conflictsOne':
    '1 file has a sync conflict. Open your Atum Drive folder to review and keep the version you want.',
  'syncPill.detail.conflictsMany':
    '{count} files have sync conflicts. Open your Atum Drive folder to review and keep the versions you want.',
  'syncPill.detail.partialTooLargeOne':
    '1 file was skipped because it’s larger than the search limit. Everything else is ready.',
  'syncPill.detail.partialTooLargeMany':
    '{count} files were skipped because they’re larger than the search limit. Everything else is ready.',
  'syncPill.detail.googleReconnect':
    'Google Drive needs to be connected again before your assistants can search recent changes.',
  'syncPill.detail.googleRateLimited':
    'Google Drive paused updates for a bit because of Google’s temporary limit. Atum will try again shortly.',
  'syncPill.detail.googleOffline':
    'Couldn’t reach Google Drive right now. Your saved copies stay searchable until it’s back.',
  'syncPill.detail.safetyPause':
    'Sync paused to protect your files after a large change. Review your Atum Drive folder, then retry.',
  'syncPill.detail.needsAttention':
    'Some files couldn’t finish syncing. Try again, or check your connection if this keeps happening.',
  'syncPill.detail.offline':
    'You’re offline. Your files on this device are safe and will sync when you’re back online.',
  'syncPill.detail.statusUnavailable': 'Couldn’t check sync status right now. Try refreshing.',

  'syncPill.time.justNow': 'just now',
  'syncPill.time.minutesAgo': '{count}m ago',
  'syncPill.time.hoursAgo': '{count}h ago',
  'syncPill.time.daysAgo': '{count}d ago',

  'syncPill.action.retry': 'Retry',
  'syncPill.action.refresh': 'Refresh',
  'syncPill.action.refreshing': 'Refreshing…',
  'syncPill.action.reconnectGoogle': 'Reconnect Google',
  'syncPill.action.openDriveFolder': 'Open Atum Drive',
  'syncPill.action.manageStorage': 'Manage storage',
  'syncPill.action.openSettings': 'Open Settings',

  'syncPill.settings.rowTitle': 'Atum Drive & memory',
  'syncPill.settings.rowHelp': 'Keeps your files and searchable memory ready across devices.'
} as const

const vi: MatrixGoogleBoundaryTable = {
  'attestation.banner.title': 'Xác nhận đã tắt huấn luyện trên {plan}',
  'attestation.banner.titleGeneric': 'Xác nhận đã tắt huấn luyện trên gói đã kết nối',
  'attestation.banner.body':
    'Trước khi {plan} dùng dữ liệu Google của bạn, hãy xác nhận một lần rằng bạn đã tắt huấn luyện mô hình trong cài đặt {plan}.',
  'attestation.banner.bodyGeneric':
    'Trước khi gói đã kết nối dùng dữ liệu Google của bạn, hãy xác nhận một lần rằng bạn đã tắt huấn luyện mô hình trong cài đặt của gói đó.',
  'attestation.banner.action': 'Xem và xác nhận',
  'attestation.banner.dismiss': 'Để sau',

  'attestation.dialog.title': 'Dùng {plan} với dữ liệu Google của bạn',
  'attestation.dialog.titleGeneric': 'Dùng gói đã kết nối với dữ liệu Google',
  'attestation.dialog.intro':
    'Để bảo vệ Gmail, Lịch và Google Drive của bạn, Atum chỉ dùng gói {plan} đã kết nối với dữ liệu Google khi bạn đã tắt huấn luyện mô hình. Bạn chỉ cần xác nhận một lần.',
  'attestation.dialog.checkbox':
    'Tôi đã tắt huấn luyện mô hình trên gói {plan} đã kết nối và sẽ giữ ở trạng thái tắt khi Google còn kết nối.',
  'attestation.dialog.checkboxGeneric':
    'Tôi đã tắt huấn luyện mô hình trên gói đã kết nối và sẽ giữ ở trạng thái tắt khi Google còn kết nối.',
  'attestation.dialog.transferNote':
    'Khi bạn hỏi về nội dung Google, Atum chỉ gửi phần cần thiết tới {plan} để trả lời yêu cầu của bạn.',
  'attestation.dialog.settingsHint.chatgpt':
    'Trong ChatGPT, mở Cài đặt › Kiểm soát dữ liệu và tắt mục cải thiện mô hình cho mọi người.',
  'attestation.dialog.settingsHint.claude':
    'Trong Claude, mở Cài đặt › Quyền riêng tư và tắt mục giúp cải thiện Claude.',
  'attestation.dialog.settingsHint.antigravity':
    'Trong Antigravity, mở cài đặt quyền riêng tư của tài khoản và bảo đảm mục huấn luyện mô hình đã tắt.',
  'attestation.dialog.settingsLink.chatgpt': 'Mở cài đặt dữ liệu ChatGPT',
  'attestation.dialog.settingsLink.claude': 'Mở cài đặt quyền riêng tư Claude',
  'attestation.dialog.settingsLink.antigravity': 'Mở cài đặt quyền riêng tư Antigravity',
  'attestation.dialog.settingsLink.generic': 'Mở cài đặt quyền riêng tư {plan}',
  'attestation.dialog.atumProtectedNote': 'AI tích hợp của Atum và OpenCode luôn tắt huấn luyện mô hình.',
  'attestation.dialog.confirm': 'Xác nhận và tiếp tục',
  'attestation.dialog.confirmPlan': 'Xác nhận và dùng {plan}',
  'attestation.dialog.cancel': 'Hủy',
  'attestation.dialog.keepAtum': 'Giữ AI của Atum',
  'attestation.dialog.saving': 'Đang lưu…',
  'attestation.dialog.saveFailed': 'Chưa lưu được xác nhận của bạn. Chưa có gì thay đổi. Hãy thử lại.',
  'attestation.dialog.connectionChanged': 'Kết nối {plan} của bạn đã thay đổi. Hãy đánh dấu lại để xác nhận.',

  'attestation.settings.rowTitle': 'Tắt huấn luyện mô hình',
  'attestation.settings.rowTitleWithPlan': '{plan} với dữ liệu Google',
  'attestation.settings.confirmed': 'Đã tắt huấn luyện mô hình · xác nhận ngày {date}',
  'attestation.settings.notConfirmed': 'Chưa xác nhận. Atum sẽ hỏi một lần trước khi {plan} dùng dữ liệu Google.',
  'attestation.settings.tip':
    'Nếu bạn bật lại huấn luyện mô hình trong {plan}, hãy thu hồi xác nhận tại đây để Atum ngừng gửi dữ liệu Google tới {plan}.',
  'attestation.settings.revoke': 'Thu hồi',
  'attestation.settings.revoking': 'Đang thu hồi…',
  'attestation.settings.revokeConfirmTitle': 'Thu hồi xác nhận cho {plan}?',
  'attestation.settings.revokeConfirmBody':
    'Các trợ lý sẽ ngừng dùng {plan} với dữ liệu Google cho đến khi bạn xác nhận lại.',
  'attestation.settings.revokePending': 'Một câu trả lời đang chạy vẫn chưa xong. Hãy thử lại sau giây lát.',
  'attestation.settings.revokeFailed': 'Chưa thu hồi được lúc này. Hãy thử lại.',
  'attestation.settings.readFailed': 'Chưa kiểm tra được trạng thái xác nhận.',

  'attestation.freePlanNote':
    'Atum Free không truy cập Google. Chuyển sang AI của Atum hoặc gói đã xác nhận để dùng Gmail, Lịch và Google Drive.',

  'googleBoundary.title': 'Google',

  'googleBoundary.subtitle': 'Gmail, Lịch và Google Drive cho các trợ lý của bạn.',

  'googleBoundary.sectionTip':
    'Trợ lý chỉ đọc các dịch vụ Google bạn bật và luôn hỏi trước khi gửi email hay thay đổi sự kiện. Ngắt kết nối bất cứ lúc nào để dừng truy cập Google và xóa bản tìm kiếm Google Drive trong Atum.',

  'googleBoundary.privacyLine': 'Tệp Atum Drive và ghi chú của bạn luôn tách riêng khỏi Google.',

  'googleBoundary.connect': 'Kết nối Google',

  'googleBoundary.connecting': 'Đang chờ Google…',

  'googleBoundary.addAccount': 'Thêm tài khoản Google khác',

  'googleBoundary.connected': 'Đã kết nối',

  'googleBoundary.connectedAs': 'Đã kết nối với {email}',

  'googleBoundary.notConnected': 'Chưa kết nối',

  'googleBoundary.needsReconnect': 'Kết nối lại Google để tiếp tục dùng Gmail, Lịch và Google Drive.',

  'googleBoundary.temporarilyUnavailable':
    'Google tạm thời không phản hồi. Kết nối của bạn vẫn được giữ — hãy thử lại sau giây lát.',

  'googleBoundary.reconnect': 'Kết nối lại Google',

  'googleBoundary.disclosureWarning': 'Nếu Google hiện thông báo ứng dụng chưa xác minh, chọn Nâng cao → Tiếp tục.',

  'googleBoundary.services.email': 'Gmail',
  'googleBoundary.services.calendar': 'Lịch',
  'googleBoundary.services.drive': 'Google Drive',

  'googleBoundary.notShared': 'Chưa chia sẻ: {services}',

  'googleBoundary.shared': 'Đang chia sẻ: {services}',

  'googleBoundary.scopesUnknown': 'Đã kết nối — chưa xác nhận được dịch vụ Google nào đang chia sẻ.',

  'googleBoundary.noneShared': 'Chưa có dịch vụ Google nào được chia sẻ.',

  'googleBoundary.denied': 'Chưa cấp quyền Google. Chưa có gì được kết nối.',

  'googleBoundary.cancelled': 'Đã hủy kết nối Google.',

  'googleBoundary.revocationUnknown': 'Chưa xác nhận được Google đã ngắt kết nối. Hãy thử Ngắt kết nối lại.',

  'googleBoundary.chooseServicesHint': 'Trên màn hình của Google, chỉ đánh dấu Gmail, Lịch hoặc Google Drive bạn muốn chia sẻ.',

  'googleBoundary.readOnly.lead':
    'Chọn quyền chỉ đọc Google cho tài khoản Atum của bạn. Không gửi tin nhắn và không thay đổi tệp hay sự kiện.',
  'googleBoundary.readOnly.service.email': 'Chỉ đọc thư — không gửi hay xóa',
  'googleBoundary.readOnly.service.calendar': 'Chỉ đọc sự kiện — không thay đổi lịch của bạn',
  'googleBoundary.readOnly.service.drive': 'Chỉ đọc tệp — không sửa hay xóa',
  'googleBoundary.readOnly.selectOne': 'Chọn ít nhất một dịch vụ để tiếp tục.',
  'googleBoundary.readOnly.continue': 'Tiếp tục với Google',
  'googleBoundary.readOnly.verified': 'Đã xác minh chỉ đọc: {services}',
  'googleBoundary.readOnly.changeServices': 'Đổi dịch vụ Google',
  'googleBoundary.readOnly.changeServicesHelp':
    'Kết nối lại để cập nhật những dịch vụ chỉ đọc mà tài khoản Atum của bạn chia sẻ.',
  'googleBoundary.readOnly.fullActiveNote':
    'Quyền Google đầy đủ đang bật trên tài khoản Atum của bạn. Hãy ngắt kết nối Google trước để chuyển sang quyền chỉ đọc.',
  'googleBoundary.readOnly.changed': 'Kết nối Google của bạn đã thay đổi. Hãy làm mới rồi thử lại.',
  'googleBoundary.readOnly.connectDisabled':
    'Kết nối Google hiện đang tắt cho tài khoản Atum của bạn. Nếu đã có kết nối, bạn vẫn xem và ngắt kết nối được.',

  'googleBoundary.legacyFull.note':
    'Kết nối sẽ cấp cho tài khoản Atum của bạn quyền Google rộng hơn. Atum có thể đọc, sửa đổi và gửi Gmail. Atum cũng có thể đọc và chỉnh sửa Lịch, Google Drive, Tài liệu và Trang tính, đồng thời đọc Danh bạ.',

  'googleBoundary.allow': 'Cho phép',

  'googleBoundary.accountMismatch': 'Tài khoản Google đó không khớp với tài khoản đã kết nối với Atum.',

  'googleBoundary.loadFailed': 'Chưa kiểm tra được kết nối Google. Hãy thử Làm mới.',

  'googleBoundary.actionFailed': 'Chưa cập nhật được kết nối Google. Hãy thử lại.',

  'googleBoundary.unavailable': 'Bản Atum này chưa có kết nối Google.',

  'googleBoundary.disconnect': 'Ngắt kết nối Google',

  'googleBoundary.disconnectShort': 'Ngắt kết nối',

  'googleBoundary.disconnectTitle': 'Ngắt kết nối Google?',

  'googleBoundary.disconnectTitleAccount': 'Ngắt kết nối {email}?',

  'googleBoundary.disconnectDescription':
    'Các trợ lý sẽ ngừng truy cập Gmail, Lịch và Google Drive ngay lập tức, đồng thời Atum xóa bản tìm kiếm tệp Google Drive đã lưu. Tệp trong Google, Atum Drive, ghi chú và các cuộc trò chuyện trước đây của bạn vẫn giữ nguyên.',

  'googleBoundary.disconnectConfirm': 'Ngắt kết nối Google',

  'googleBoundary.disconnectCancel': 'Hủy',

  'googleBoundary.disconnecting': 'Đang ngắt kết nối…',

  'googleBoundary.disconnectedBanner':
    'Đã ngắt kết nối Google. Trợ lý không còn quyền truy cập vào tài khoản Google của bạn.',

  'googleBoundary.disconnectFailed': 'Chưa ngắt kết nối Google được lúc này. Hãy thử lại.',

  'googleBoundary.assistant.ready':
    'Trợ lý có thể dùng dữ liệu Google đã chia sẻ và luôn hỏi trước khi gửi hay thay đổi.',
  'googleBoundary.assistant.connect': 'Kết nối Google cho Gmail, Lịch và Google Drive.',
  'googleBoundary.assistant.needsAttestation':
    'Xác nhận đã tắt huấn luyện mô hình trên {plan} để dùng Google cùng gói này.',
  'googleBoundary.assistant.pausedFree': 'Google đang tạm dừng khi trợ lý này dùng Atum Free.',

  'syncPill.label.synced': 'Đã đồng bộ',
  'syncPill.label.syncedAgo': 'Đã đồng bộ · {relative}',
  'syncPill.label.syncing': 'Đang đồng bộ',
  'syncPill.label.pausedLowDisk': 'Tạm dừng — bộ nhớ sắp đầy',
  'syncPill.label.needsAttention': 'Cần kiểm tra',
  'syncPill.label.checking': 'Đang kiểm tra…',
  'syncPill.label.offline': 'Ngoại tuyến',

  'syncPill.a11y.status': 'Trạng thái đồng bộ Atum Drive và trí nhớ: {status}',

  'syncPill.popover.title': 'Đồng bộ Drive và trí nhớ',
  'syncPill.popover.lastSynced': 'Đồng bộ lần cuối {relative}',
  'syncPill.popover.neverSynced': 'Chưa đồng bộ',
  'syncPill.popover.source.atumDrive': 'Atum Drive',
  'syncPill.popover.source.googleDrive': 'Google Drive',
  'syncPill.popover.source.chatMemory': 'Trí nhớ trò chuyện',
  'syncPill.popover.sourceState.ready': 'Đã cập nhật',
  'syncPill.popover.sourceState.readyOne': '1 tệp sẵn sàng',
  'syncPill.popover.sourceState.readyCount': '{count} tệp sẵn sàng',
  'syncPill.popover.sourceState.empty': 'Chưa có tệp nào',
  'syncPill.popover.sourceState.syncing': 'Đang cập nhật…',
  'syncPill.popover.sourceState.partial': '{indexed} sẵn sàng · bỏ qua {skipped}',
  'syncPill.popover.sourceState.notConnected': 'Chưa kết nối',
  'syncPill.popover.sourceState.paused': 'Tạm dừng',
  'syncPill.popover.sourceState.needsReconnect': 'Cần kết nối lại',
  'syncPill.popover.sourceState.attention': 'Cần kiểm tra',

  'syncPill.detail.synced': 'Tệp Atum Drive và trí nhớ tìm kiếm của bạn đã được cập nhật.',
  'syncPill.detail.syncing': 'Đang cập nhật tệp và trí nhớ tìm kiếm. Các thay đổi mới sẽ sẵn sàng sau giây lát.',
  'syncPill.detail.pausedLowDisk':
    'Đồng bộ tạm dừng vì dung lượng lưu trữ sắp hết. Hãy giải phóng chỗ trống trong Atum Drive để tiếp tục đồng bộ.',
  'syncPill.detail.conflictsOne':
    'Có 1 tệp bị xung đột đồng bộ. Mở thư mục Atum Drive để xem và giữ lại phiên bản bạn muốn.',
  'syncPill.detail.conflictsMany':
    'Có {count} tệp bị xung đột đồng bộ. Mở thư mục Atum Drive để xem và giữ lại phiên bản bạn muốn.',
  'syncPill.detail.partialTooLargeOne':
    'Đã bỏ qua 1 tệp vì vượt quá giới hạn kích thước tìm kiếm. Các tệp khác đã sẵn sàng.',
  'syncPill.detail.partialTooLargeMany':
    'Đã bỏ qua {count} tệp vì vượt quá giới hạn kích thước tìm kiếm. Các tệp khác đã sẵn sàng.',
  'syncPill.detail.googleReconnect': 'Google Drive cần được kết nối lại để trợ lý có thể tìm các thay đổi mới.',
  'syncPill.detail.googleRateLimited':
    'Google Drive tạm dừng cập nhật một lúc do giới hạn tạm thời của Google. Atum sẽ tự thử lại sớm.',
  'syncPill.detail.googleOffline':
    'Hiện chưa kết nối được với Google Drive. Các bản đã lưu vẫn tìm được cho đến khi kết nối lại.',
  'syncPill.detail.safetyPause':
    'Đồng bộ tạm dừng để bảo vệ tệp của bạn sau một thay đổi lớn. Hãy kiểm tra thư mục Atum Drive rồi thử lại.',
  'syncPill.detail.needsAttention':
    'Một số tệp chưa đồng bộ xong. Hãy thử lại, hoặc kiểm tra kết nối nếu tình trạng vẫn tiếp diễn.',
  'syncPill.detail.offline':
    'Bạn đang ngoại tuyến. Tệp trên thiết bị này vẫn an toàn và sẽ đồng bộ khi có mạng trở lại.',
  'syncPill.detail.statusUnavailable': 'Chưa kiểm tra được trạng thái đồng bộ lúc này. Hãy thử làm mới.',

  'syncPill.time.justNow': 'vừa xong',
  'syncPill.time.minutesAgo': '{count} phút trước',
  'syncPill.time.hoursAgo': '{count} giờ trước',
  'syncPill.time.daysAgo': '{count} ngày trước',

  'syncPill.action.retry': 'Thử lại',
  'syncPill.action.refresh': 'Làm mới',
  'syncPill.action.refreshing': 'Đang làm mới…',
  'syncPill.action.reconnectGoogle': 'Kết nối lại Google',
  'syncPill.action.openDriveFolder': 'Mở Atum Drive',
  'syncPill.action.manageStorage': 'Quản lý dung lượng',
  'syncPill.action.openSettings': 'Mở Cài đặt',

  'syncPill.settings.rowTitle': 'Atum Drive & trí nhớ',
  'syncPill.settings.rowHelp': 'Giữ tệp và trí nhớ tìm kiếm luôn sẵn sàng trên các thiết bị.'
}

const ja: MatrixGoogleBoundaryTable = {
  'attestation.banner.title': '{plan} で学習がオフになっていることを確認',
  'attestation.banner.titleGeneric': '連携プランで学習がオフになっていることを確認',
  'attestation.banner.body':
    '{plan} で Google データを使う前に、{plan} の設定でモデル学習がオフになっていることを一度だけ確認してください。',
  'attestation.banner.bodyGeneric':
    '連携プランで Google データを使う前に、プランの設定でモデル学習がオフになっていることを一度だけ確認してください。',
  'attestation.banner.action': '確認する',
  'attestation.banner.dismiss': 'あとで',

  'attestation.dialog.title': '{plan} で Google データを使う',
  'attestation.dialog.titleGeneric': '連携プランで Google データを使う',
  'attestation.dialog.intro':
    'Gmail、カレンダー、Google Drive を守るため、Atum はモデル学習がオフのときだけ連携した {plan} プランで Google データを使います。この確認は一度だけです。',
  'attestation.dialog.checkbox':
    '連携した {plan} プランでモデル学習はオフになっており、Google を接続している間もオフのままにします。',
  'attestation.dialog.checkboxGeneric':
    '連携したプランでモデル学習はオフになっており、Google を接続している間もオフのままにします。',
  'attestation.dialog.transferNote': 'Google の内容について尋ねたとき、Atum は回答に必要な分だけを {plan} に送ります。',
  'attestation.dialog.settingsHint.chatgpt':
    'ChatGPT の 設定 › データコントロール で「すべての人のためにモデルを改善する」をオフにしてください。',
  'attestation.dialog.settingsHint.claude':
    'Claude の 設定 › プライバシー で「Claude の改善に協力する」をオフにしてください。',
  'attestation.dialog.settingsHint.antigravity':
    'Antigravity のアカウントのプライバシー設定を開き、モデル学習がオフになっていることを確認してください。',
  'attestation.dialog.settingsLink.chatgpt': 'ChatGPT のデータコントロールを開く',
  'attestation.dialog.settingsLink.claude': 'Claude のプライバシー設定を開く',
  'attestation.dialog.settingsLink.antigravity': 'Antigravity のプライバシー設定を開く',
  'attestation.dialog.settingsLink.generic': '{plan} のプライバシー設定を開く',
  'attestation.dialog.atumProtectedNote': 'Atum の内蔵 AI と OpenCode では、モデル学習は常にオフです。',
  'attestation.dialog.confirm': '確認して続ける',
  'attestation.dialog.confirmPlan': '確認して {plan} を使う',
  'attestation.dialog.cancel': 'キャンセル',
  'attestation.dialog.keepAtum': 'Atum の AI のままにする',
  'attestation.dialog.saving': '保存中…',
  'attestation.dialog.saveFailed': '確認を保存できませんでした。変更はありません。もう一度お試しください。',
  'attestation.dialog.connectionChanged': '{plan} の接続が変わりました。もう一度チェックを入れて確認してください。',

  'attestation.settings.rowTitle': 'モデル学習オフ',
  'attestation.settings.rowTitleWithPlan': 'Google データと {plan}',
  'attestation.settings.confirmed': 'モデル学習オフ · {date} に確認済み',
  'attestation.settings.notConfirmed': '未確認です。{plan} が Google データを使う前に一度だけ確認します。',
  'attestation.settings.tip':
    '{plan} でモデル学習を再びオンにした場合は、ここで確認を取り消すと Atum から {plan} への Google データ送信が止まります。',
  'attestation.settings.revoke': '取り消す',
  'attestation.settings.revoking': '取り消し中…',
  'attestation.settings.revokeConfirmTitle': '{plan} の確認を取り消しますか？',
  'attestation.settings.revokeConfirmBody':
    'もう一度確認するまで、アシスタントは Google データに {plan} を使わなくなります。',
  'attestation.settings.revokePending': '実行中の回答がまだ終わっていません。少ししてからもう一度お試しください。',
  'attestation.settings.revokeFailed': 'いまは取り消せませんでした。もう一度お試しください。',
  'attestation.settings.readFailed': '確認状態を確認できませんでした。',

  'attestation.freePlanNote':
    'Atum Free は Google にアクセスしません。Gmail、カレンダー、Google Drive を使うには Atum の AI または確認済みプランに切り替えてください。',

  'googleBoundary.title': 'Google',

  'googleBoundary.subtitle': 'アシスタント向けの Gmail、カレンダー、Google Drive。',

  'googleBoundary.sectionTip':
    'アシスタントはオンにした Google サービスだけを読み取り、メール送信や予定変更の前には必ず確認します。いつでも切断して Google アクセスを止め、Atum の Google Drive 検索用コピーを削除できます。',

  'googleBoundary.privacyLine': 'Atum Drive のファイルとメモは Google とは別に保たれます。',

  'googleBoundary.connect': 'Google に接続',

  'googleBoundary.connecting': 'Google を待っています…',

  'googleBoundary.addAccount': '別の Google アカウントを追加',

  'googleBoundary.connected': '接続済み',

  'googleBoundary.connectedAs': '{email} として接続済み',

  'googleBoundary.notConnected': '未接続',

  'googleBoundary.needsReconnect': 'Gmail、カレンダー、Google Drive を使い続けるには Google に再接続してください。',

  'googleBoundary.temporarilyUnavailable':
    'Google が一時的に利用できません。接続は保存されたままです — しばらくしてからもう一度お試しください。',

  'googleBoundary.reconnect': 'Google に再接続',

  'googleBoundary.disclosureWarning': '未確認アプリの通知が Google に表示されたら、「詳細」→「続行」を選んでください。',

  'googleBoundary.services.email': 'Gmail',
  'googleBoundary.services.calendar': 'カレンダー',
  'googleBoundary.services.drive': 'Google Drive',

  'googleBoundary.notShared': '共有していません：{services}',

  'googleBoundary.shared': '共有中：{services}',

  'googleBoundary.scopesUnknown': '接続済み — 共有されている Google サービスを確認できませんでした。',

  'googleBoundary.noneShared': '共有されている Google サービスはまだありません。',

  'googleBoundary.denied': 'Google へのアクセスは許可されませんでした。接続されていません。',

  'googleBoundary.cancelled': 'Google の接続をキャンセルしました。',

  'googleBoundary.revocationUnknown': 'Google の切断を確認できませんでした。もう一度切断をお試しください。',

  'googleBoundary.chooseServicesHint': 'Google の画面で、共有したい Gmail、カレンダー、Google Drive だけを選んでください。',

  'googleBoundary.readOnly.lead':
    'Atum アカウント向けの Google 読み取り専用アクセスを選びます。メール送信やファイル・予定の変更は行いません。',
  'googleBoundary.readOnly.service.email': 'メールの読み取りのみ — 送信や削除はしません',
  'googleBoundary.readOnly.service.calendar': '予定の読み取りのみ — スケジュールは変更しません',
  'googleBoundary.readOnly.service.drive': 'ファイルの読み取りのみ — 編集や削除はしません',
  'googleBoundary.readOnly.selectOne': '続けるには 1 つ以上のサービスを選んでください。',
  'googleBoundary.readOnly.continue': 'Google で続ける',
  'googleBoundary.readOnly.verified': '読み取り専用で確認済み：{services}',
  'googleBoundary.readOnly.changeServices': 'Google サービスを変更',
  'googleBoundary.readOnly.changeServicesHelp':
    '再接続して、Atum アカウントで共有する読み取り専用サービスを更新します。',
  'googleBoundary.readOnly.fullActiveNote':
    'Atum アカウントでフル Google アクセスが有効です。読み取り専用に切り替えるには、先に Google を切断してください。',
  'googleBoundary.readOnly.changed': 'Google 接続が変更されました。更新してからもう一度お試しください。',
  'googleBoundary.readOnly.connectDisabled':
    '現在、お使いの Atum アカウントでは Google への接続がオフになっています。既存の接続は引き続き確認・切断できます。',

  'googleBoundary.legacyFull.note':
    '接続すると、Atum アカウントに広い Google 権限が付与されます。Atum は Gmail の読み取り、変更、送信を行えます。また、カレンダー、Google Drive、ドキュメント、スプレッドシートの読み取りと編集、連絡先の読み取りも行えます。',

  'googleBoundary.allow': '許可',

  'googleBoundary.accountMismatch': 'その Google アカウントは Atum に接続されているものと一致しません。',

  'googleBoundary.loadFailed': 'Google 接続を確認できませんでした。更新を試してください。',

  'googleBoundary.actionFailed': 'Google 接続を更新できませんでした。もう一度お試しください。',

  'googleBoundary.unavailable': 'このビルドでは Google 接続を利用できません。',

  'googleBoundary.disconnect': 'Google を切断',

  'googleBoundary.disconnectShort': '切断',

  'googleBoundary.disconnectTitle': 'Google を切断しますか？',

  'googleBoundary.disconnectTitleAccount': '{email} を切断しますか？',

  'googleBoundary.disconnectDescription':
    'アシスタントは Gmail、カレンダー、Google Drive へのアクセスをすぐに停止し、Atum は Google Drive ファイルの検索用コピーを削除します。Google 内のファイル、Atum Drive、メモ、これまでのチャットはそのまま残ります。',

  'googleBoundary.disconnectConfirm': 'Google を切断',

  'googleBoundary.disconnectCancel': 'キャンセル',

  'googleBoundary.disconnecting': '切断しています…',

  'googleBoundary.disconnectedBanner':
    'Google の接続を解除しました。アシスタントは Google アカウントにアクセスできなくなりました。',

  'googleBoundary.disconnectFailed': 'いまは Google を切断できませんでした。もう一度お試しください。',

  'googleBoundary.assistant.ready': 'アシスタントは共有した Google データを使え、送信や変更の前には必ず確認します。',
  'googleBoundary.assistant.connect': 'Gmail、カレンダー、Google Drive 向けに Google を接続します。',
  'googleBoundary.assistant.needsAttestation':
    '{plan} で Google を使うには、モデル学習がオフであることを確認してください。',
  'googleBoundary.assistant.pausedFree': 'このアシスタントが Atum Free を使っている間、Google は一時停止しています。',

  'syncPill.label.synced': '同期済み',
  'syncPill.label.syncedAgo': '同期済み · {relative}',
  'syncPill.label.syncing': '同期中',
  'syncPill.label.pausedLowDisk': '一時停止 — 空き容量不足',
  'syncPill.label.needsAttention': '要確認',
  'syncPill.label.checking': '確認中…',
  'syncPill.label.offline': 'オフライン',

  'syncPill.a11y.status': 'Atum Drive とメモリの同期状態：{status}',

  'syncPill.popover.title': 'Drive とメモリの同期',
  'syncPill.popover.lastSynced': '最終同期：{relative}',
  'syncPill.popover.neverSynced': 'まだ同期されていません',
  'syncPill.popover.source.atumDrive': 'Atum Drive',
  'syncPill.popover.source.googleDrive': 'Google Drive',
  'syncPill.popover.source.chatMemory': 'チャットメモリ',
  'syncPill.popover.sourceState.ready': '最新',
  'syncPill.popover.sourceState.readyOne': '1 件のファイルが準備完了',
  'syncPill.popover.sourceState.readyCount': '{count} 件のファイルが準備完了',
  'syncPill.popover.sourceState.empty': 'ファイルはまだありません',
  'syncPill.popover.sourceState.syncing': '更新中…',
  'syncPill.popover.sourceState.partial': '{indexed} 件準備完了 · {skipped} 件スキップ',
  'syncPill.popover.sourceState.notConnected': '未接続',
  'syncPill.popover.sourceState.paused': '一時停止中',
  'syncPill.popover.sourceState.needsReconnect': '再接続が必要',
  'syncPill.popover.sourceState.attention': '要確認',

  'syncPill.detail.synced': 'Atum Drive のファイルと検索用メモリは最新の状態です。',
  'syncPill.detail.syncing': 'ファイルと検索用メモリを更新しています。最近の変更はまもなく使えるようになります。',
  'syncPill.detail.pausedLowDisk':
    '空き容量が少なくなったため同期を一時停止しました。同期を再開するには Atum Drive の空き容量を増やしてください。',
  'syncPill.detail.conflictsOne':
    '1 件のファイルで同期の競合があります。Atum Drive フォルダを開いて残すバージョンを確認してください。',
  'syncPill.detail.conflictsMany':
    '{count} 件のファイルで同期の競合があります。Atum Drive フォルダを開いて残すバージョンを確認してください。',
  'syncPill.detail.partialTooLargeOne':
    '検索サイズ上限を超えているため 1 件のファイルをスキップしました。その他は準備完了です。',
  'syncPill.detail.partialTooLargeMany':
    '検索サイズ上限を超えているため {count} 件のファイルをスキップしました。その他は準備完了です。',
  'syncPill.detail.googleReconnect':
    'アシスタントが最近の変更を検索できるようにするには、Google Drive への再接続が必要です。',
  'syncPill.detail.googleRateLimited':
    'Google の一時的な制限により Google Drive の更新を少し停止しています。Atum がまもなく再試行します。',
  'syncPill.detail.googleOffline':
    'いま Google Drive に接続できません。復旧するまで保存済みのコピーを引き続き検索できます。',
  'syncPill.detail.safetyPause':
    '大きな変更のあとファイルを保護するため同期を一時停止しました。Atum Drive フォルダを確認してから再試行してください。',
  'syncPill.detail.needsAttention':
    '一部のファイルの同期が完了しませんでした。もう一度試すか、続く場合は接続を確認してください。',
  'syncPill.detail.offline': 'オフラインです。このデバイスのファイルは安全に保たれ、オンラインに戻ると同期されます。',
  'syncPill.detail.statusUnavailable': 'いま同期状態を確認できませんでした。更新を試してください。',

  'syncPill.time.justNow': 'たった今',
  'syncPill.time.minutesAgo': '{count} 分前',
  'syncPill.time.hoursAgo': '{count} 時間前',
  'syncPill.time.daysAgo': '{count} 日前',

  'syncPill.action.retry': '再試行',
  'syncPill.action.refresh': '更新',
  'syncPill.action.refreshing': '更新中…',
  'syncPill.action.reconnectGoogle': 'Google に再接続',
  'syncPill.action.openDriveFolder': 'Atum Drive を開く',
  'syncPill.action.manageStorage': 'ストレージを管理',
  'syncPill.action.openSettings': '設定を開く',

  'syncPill.settings.rowTitle': 'Atum Drive とメモリ',
  'syncPill.settings.rowHelp': 'すべてのデバイスでファイルと検索用メモリをすぐ使える状態に保ちます。'
}

const zh: MatrixGoogleBoundaryTable = {
  'attestation.banner.title': '确认已在 {plan} 中关闭模型训练',
  'attestation.banner.titleGeneric': '确认已在关联方案中关闭模型训练',
  'attestation.banner.body': '在 {plan} 使用你的 Google 数据前，请先确认一次已在 {plan} 设置中关闭模型训练。',
  'attestation.banner.bodyGeneric': '在关联方案使用你的 Google 数据前，请先确认一次已在方案设置中关闭模型训练。',
  'attestation.banner.action': '查看并确认',
  'attestation.banner.dismiss': '以后再说',

  'attestation.dialog.title': '将 {plan} 用于你的 Google 数据',
  'attestation.dialog.titleGeneric': '将关联方案用于 Google 数据',
  'attestation.dialog.intro':
    '为保护你的 Gmail、日历和 Google Drive，Atum 仅在关闭模型训练时才会让你关联的 {plan} 方案使用 Google 数据。只需确认一次。',
  'attestation.dialog.checkbox': '我已在关联的 {plan} 方案中关闭模型训练，并会在 Google 保持连接期间一直保持关闭。',
  'attestation.dialog.checkboxGeneric': '我已在关联方案中关闭模型训练，并会在 Google 保持连接期间一直保持关闭。',
  'attestation.dialog.transferNote': '当你询问 Google 内容时，Atum 只会将回答所需的部分发送给 {plan}。',
  'attestation.dialog.settingsHint.chatgpt': '在 ChatGPT 中打开 设置 › 数据控制，关闭“为所有人改进模型”。',
  'attestation.dialog.settingsHint.claude': '在 Claude 中打开 设置 › 隐私，关闭“帮助改进 Claude”。',
  'attestation.dialog.settingsHint.antigravity': '在 Antigravity 中检查账号隐私设置，确保已关闭模型训练。',
  'attestation.dialog.settingsLink.chatgpt': '打开 ChatGPT 数据控制',
  'attestation.dialog.settingsLink.claude': '打开 Claude 隐私设置',
  'attestation.dialog.settingsLink.antigravity': '打开 Antigravity 隐私设置',
  'attestation.dialog.settingsLink.generic': '打开 {plan} 隐私设置',
  'attestation.dialog.atumProtectedNote': 'Atum 内置 AI 和 OpenCode 始终关闭模型训练。',
  'attestation.dialog.confirm': '确认并继续',
  'attestation.dialog.confirmPlan': '确认并使用 {plan}',
  'attestation.dialog.cancel': '取消',
  'attestation.dialog.keepAtum': '继续使用 Atum AI',
  'attestation.dialog.saving': '正在保存…',
  'attestation.dialog.saveFailed': '无法保存你的确认，未作任何更改。请重试。',
  'attestation.dialog.connectionChanged': '你的 {plan} 连接已更改。请重新勾选以确认。',

  'attestation.settings.rowTitle': '已关闭模型训练',
  'attestation.settings.rowTitleWithPlan': '{plan} 与 Google 数据',
  'attestation.settings.confirmed': '已关闭模型训练 · 确认于 {date}',
  'attestation.settings.notConfirmed': '尚未确认。在 {plan} 使用 Google 数据前会询问一次。',
  'attestation.settings.tip':
    '如果你在 {plan} 中重新开启了模型训练，请在此撤销确认，Atum 将停止向 {plan} 发送 Google 数据。',
  'attestation.settings.revoke': '撤销',
  'attestation.settings.revoking': '正在撤销…',
  'attestation.settings.revokeConfirmTitle': '撤销对 {plan} 的确认？',
  'attestation.settings.revokeConfirmBody': '在你重新确认之前，助理将停止结合 Google 数据使用 {plan}。',
  'attestation.settings.revokePending': '有一条回复仍在完成中。请稍后再试。',
  'attestation.settings.revokeFailed': '暂时无法撤销。请重试。',
  'attestation.settings.readFailed': '无法检查确认状态。',

  'attestation.freePlanNote':
    'Atum Free 不会访问 Google。切换到 Atum AI 或已确认的方案即可使用 Gmail、日历和 Google Drive。',

  'googleBoundary.title': 'Google',

  'googleBoundary.subtitle': '供助理使用的 Gmail、日历和 Google Drive。',

  'googleBoundary.sectionTip':
    '助理只会读取你开启的 Google 服务，在发送邮件或更改日程前始终会先询问。随时断开即可停止 Google 访问并清除 Atum 中可搜索的 Google Drive 副本。',

  'googleBoundary.privacyLine': '你的 Atum Drive 文件和笔记与 Google 保持独立。',

  'googleBoundary.connect': '连接 Google',

  'googleBoundary.connecting': '正在等待 Google…',

  'googleBoundary.addAccount': '添加另一个 Google 账号',

  'googleBoundary.connected': '已连接',

  'googleBoundary.connectedAs': '已连接为 {email}',

  'googleBoundary.notConnected': '未连接',

  'googleBoundary.needsReconnect': '重新连接 Google 以继续使用 Gmail、日历和 Google Drive。',

  'googleBoundary.temporarilyUnavailable': 'Google 暂时不可用。你的连接仍已保存 — 请稍后再试。',

  'googleBoundary.reconnect': '重新连接 Google',

  'googleBoundary.disclosureWarning': '如果 Google 显示未验证应用提示，请选择“高级”→“继续”。',

  'googleBoundary.services.email': 'Gmail',
  'googleBoundary.services.calendar': '日历',
  'googleBoundary.services.drive': 'Google Drive',

  'googleBoundary.notShared': '未共享：{services}',

  'googleBoundary.shared': '已共享：{services}',

  'googleBoundary.scopesUnknown': '已连接 — 无法确认已共享哪些 Google 服务。',

  'googleBoundary.noneShared': '尚未共享任何 Google 服务。',

  'googleBoundary.denied': '未允许访问 Google，尚未建立连接。',

  'googleBoundary.cancelled': '已取消连接 Google。',

  'googleBoundary.revocationUnknown': '无法确认 Google 是否已断开。请再次尝试断开连接。',

  'googleBoundary.chooseServicesHint': '在 Google 页面上，只勾选你想共享的 Gmail、日历或 Google Drive。',

  'googleBoundary.readOnly.lead':
    '为你的 Atum 账户选择只读 Google 访问权限。不会发送邮件，也不会更改文件或日程。',
  'googleBoundary.readOnly.service.email': '仅读取邮件 — 不会发送或删除',
  'googleBoundary.readOnly.service.calendar': '仅读取日程 — 不会更改你的安排',
  'googleBoundary.readOnly.service.drive': '仅读取文件 — 不会编辑或删除',
  'googleBoundary.readOnly.selectOne': '请至少勾选一项服务以继续。',
  'googleBoundary.readOnly.continue': '前往 Google 继续',
  'googleBoundary.readOnly.verified': '已验证只读：{services}',
  'googleBoundary.readOnly.changeServices': '更改 Google 服务',
  'googleBoundary.readOnly.changeServicesHelp': '重新连接以更新你的 Atum 账户共享哪些只读服务。',
  'googleBoundary.readOnly.fullActiveNote':
    '你的 Atum 账户当前开启了完整 Google 权限。请先断开 Google 连接，再切换为只读权限。',
  'googleBoundary.readOnly.changed': '你的 Google 连接已更改。请刷新后重试。',
  'googleBoundary.readOnly.connectDisabled':
    '你的 Atum 账户当前已关闭连接 Google。已有连接仍可查看和断开。',

  'googleBoundary.legacyFull.note':
    '连接后会为你的 Atum 账户授予更广泛的 Google 权限。Atum 可以读取、修改和发送 Gmail。也可以读取和编辑日历、Google Drive、文档和表格，并读取通讯录。',

  'googleBoundary.allow': '允许',

  'googleBoundary.accountMismatch': '该 Google 账号与连接到 Atum 的账号不一致。',

  'googleBoundary.loadFailed': '无法检查你的 Google 连接。请尝试刷新。',

  'googleBoundary.actionFailed': '无法更新你的 Google 连接。请重试。',

  'googleBoundary.unavailable': '此版本尚未提供 Google 连接。',

  'googleBoundary.disconnect': '断开 Google 连接',

  'googleBoundary.disconnectShort': '断开连接',

  'googleBoundary.disconnectTitle': '断开 Google 连接？',

  'googleBoundary.disconnectTitleAccount': '断开 {email}？',

  'googleBoundary.disconnectDescription':
    '你的助理会立即停止访问 Gmail、日历和 Google Drive，Atum 也会移除可搜索的 Google Drive 文件副本。你在 Google 中的文件、Atum Drive、笔记和过往聊天均不受影响。',

  'googleBoundary.disconnectConfirm': '断开 Google 连接',

  'googleBoundary.disconnectCancel': '取消',

  'googleBoundary.disconnecting': '正在断开连接…',

  'googleBoundary.disconnectedBanner': '已断开 Google 连接。你的助理不再拥有访问 Google 账号的权限。',

  'googleBoundary.disconnectFailed': '暂时无法断开 Google 连接。请重试。',

  'googleBoundary.assistant.ready': '你的助理可以使用共享的 Google 数据，在发送或更改前始终会先询问。',
  'googleBoundary.assistant.connect': '连接 Google 以使用 Gmail、日历和 Google Drive。',
  'googleBoundary.assistant.needsAttestation': '确认已在 {plan} 中关闭模型训练，即可搭配使用 Google。',
  'googleBoundary.assistant.pausedFree': '此助理使用 Atum Free 期间，Google 访问已暂停。',

  'syncPill.label.synced': '已同步',
  'syncPill.label.syncedAgo': '已同步 · {relative}',
  'syncPill.label.syncing': '正在同步',
  'syncPill.label.pausedLowDisk': '已暂停 — 磁盘空间不足',
  'syncPill.label.needsAttention': '需要注意',
  'syncPill.label.checking': '正在检查…',
  'syncPill.label.offline': '离线',

  'syncPill.a11y.status': 'Atum Drive 与记忆同步状态：{status}',

  'syncPill.popover.title': 'Drive 与记忆同步',
  'syncPill.popover.lastSynced': '上次同步：{relative}',
  'syncPill.popover.neverSynced': '尚未同步',
  'syncPill.popover.source.atumDrive': 'Atum Drive',
  'syncPill.popover.source.googleDrive': 'Google Drive',
  'syncPill.popover.source.chatMemory': '聊天记忆',
  'syncPill.popover.sourceState.ready': '已是最新',
  'syncPill.popover.sourceState.readyOne': '1 个文件已就绪',
  'syncPill.popover.sourceState.readyCount': '{count} 个文件已就绪',
  'syncPill.popover.sourceState.empty': '暂无文件',
  'syncPill.popover.sourceState.syncing': '正在更新…',
  'syncPill.popover.sourceState.partial': '{indexed} 个已就绪 · 跳过 {skipped} 个',
  'syncPill.popover.sourceState.notConnected': '未连接',
  'syncPill.popover.sourceState.paused': '已暂停',
  'syncPill.popover.sourceState.needsReconnect': '需要重新连接',
  'syncPill.popover.sourceState.attention': '需要注意',

  'syncPill.detail.synced': '你的 Atum Drive 文件和可搜索记忆均为最新状态。',
  'syncPill.detail.syncing': '正在更新你的文件和可搜索记忆。最近的更改很快就会就绪。',
  'syncPill.detail.pausedLowDisk': '由于存储空间不足，同步已暂停。请在 Atum Drive 中清理空间以恢复同步。',
  'syncPill.detail.conflictsOne': '有 1 个文件存在同步冲突。请打开 Atum Drive 文件夹查看并保留你想要的版本。',
  'syncPill.detail.conflictsMany': '有 {count} 个文件存在同步冲突。请打开 Atum Drive 文件夹查看并保留你想要的版本。',
  'syncPill.detail.partialTooLargeOne': '已跳过 1 个超过搜索大小上限的文件。其余文件均已就绪。',
  'syncPill.detail.partialTooLargeMany': '已跳过 {count} 个超过搜索大小上限的文件。其余文件均已就绪。',
  'syncPill.detail.googleReconnect': '需要重新连接 Google Drive，助理才能搜索最近的更改。',
  'syncPill.detail.googleRateLimited': '由于 Google 的临时限制，Google Drive 已短暂暂停更新。Atum 稍后会自动重试。',
  'syncPill.detail.googleOffline': '目前无法连接 Google Drive。恢复前，已保存的副本仍可正常搜索。',
  'syncPill.detail.safetyPause': '检测到较大更改后，为保护你的文件已暂停同步。请检查 Atum Drive 文件夹后再重试。',
  'syncPill.detail.needsAttention': '部分文件未能完成同步。请重试；如果问题持续，请检查网络连接。',
  'syncPill.detail.offline': '你当前处于离线状态。此设备上的文件均安全无恙，联网后会自动同步。',
  'syncPill.detail.statusUnavailable': '暂时无法检查同步状态。请尝试刷新。',

  'syncPill.time.justNow': '刚刚',
  'syncPill.time.minutesAgo': '{count} 分钟前',
  'syncPill.time.hoursAgo': '{count} 小时前',
  'syncPill.time.daysAgo': '{count} 天前',

  'syncPill.action.retry': '重试',
  'syncPill.action.refresh': '刷新',
  'syncPill.action.refreshing': '正在刷新…',
  'syncPill.action.reconnectGoogle': '重新连接 Google',
  'syncPill.action.openDriveFolder': '打开 Atum Drive',
  'syncPill.action.manageStorage': '管理存储空间',
  'syncPill.action.openSettings': '打开设置',

  'syncPill.settings.rowTitle': 'Atum Drive 与记忆',
  'syncPill.settings.rowHelp': '在各个设备上让你的文件和可搜索记忆随时就绪。'
}

const zhHant: MatrixGoogleBoundaryTable = {
  'attestation.banner.title': '確認已在 {plan} 中關閉模型訓練',
  'attestation.banner.titleGeneric': '確認已在連結方案中關閉模型訓練',
  'attestation.banner.body': '在 {plan} 使用你的 Google 資料前，請先確認一次已在 {plan} 設定中關閉模型訓練。',
  'attestation.banner.bodyGeneric': '在連結方案使用你的 Google 資料前，請先確認一次已在方案設定中關閉模型訓練。',
  'attestation.banner.action': '查看並確認',
  'attestation.banner.dismiss': '之後再說',

  'attestation.dialog.title': '將 {plan} 用於你的 Google 資料',
  'attestation.dialog.titleGeneric': '將連結方案用於 Google 資料',
  'attestation.dialog.intro':
    '為保護你的 Gmail、行事曆和 Google Drive，Atum 僅在關閉模型訓練時才會讓你連結的 {plan} 方案使用 Google 資料。只需確認一次。',
  'attestation.dialog.checkbox': '我已在連結的 {plan} 方案中關閉模型訓練，並會在 Google 保持連接期間一直維持關閉。',
  'attestation.dialog.checkboxGeneric': '我已在連結方案中關閉模型訓練，並會在 Google 保持連接期間一直維持關閉。',
  'attestation.dialog.transferNote': '當你詢問 Google 內容時，Atum 只會將回答所需的部分傳送給 {plan}。',
  'attestation.dialog.settingsHint.chatgpt': '在 ChatGPT 中開啟 設定 › 資料控制，關閉「為所有人改進模型」。',
  'attestation.dialog.settingsHint.claude': '在 Claude 中開啟 設定 › 隱私權，關閉「協助改進 Claude」。',
  'attestation.dialog.settingsHint.antigravity': '在 Antigravity 中檢查帳號隱私設定，確認已關閉模型訓練。',
  'attestation.dialog.settingsLink.chatgpt': '開啟 ChatGPT 資料控制',
  'attestation.dialog.settingsLink.claude': '開啟 Claude 隱私設定',
  'attestation.dialog.settingsLink.antigravity': '開啟 Antigravity 隱私設定',
  'attestation.dialog.settingsLink.generic': '開啟 {plan} 隱私設定',
  'attestation.dialog.atumProtectedNote': 'Atum 內建 AI 和 OpenCode 一律關閉模型訓練。',
  'attestation.dialog.confirm': '確認並繼續',
  'attestation.dialog.confirmPlan': '確認並使用 {plan}',
  'attestation.dialog.cancel': '取消',
  'attestation.dialog.keepAtum': '繼續使用 Atum AI',
  'attestation.dialog.saving': '正在儲存…',
  'attestation.dialog.saveFailed': '無法儲存你的確認，未作任何變更。請再試一次。',
  'attestation.dialog.connectionChanged': '你的 {plan} 連線已變更。請重新勾選以確認。',

  'attestation.settings.rowTitle': '已關閉模型訓練',
  'attestation.settings.rowTitleWithPlan': '{plan} 與 Google 資料',
  'attestation.settings.confirmed': '已關閉模型訓練 · 確認於 {date}',
  'attestation.settings.notConfirmed': '尚未確認。在 {plan} 使用 Google 資料前會詢問一次。',
  'attestation.settings.tip':
    '如果你在 {plan} 中重新開啟了模型訓練，請在此撤銷確認，Atum 將停止向 {plan} 傳送 Google 資料。',
  'attestation.settings.revoke': '撤銷',
  'attestation.settings.revoking': '正在撤銷…',
  'attestation.settings.revokeConfirmTitle': '要撤銷對 {plan} 的確認嗎？',
  'attestation.settings.revokeConfirmBody': '在你重新確認之前，助理將停止結合 Google 資料使用 {plan}。',
  'attestation.settings.revokePending': '有一則回覆仍在完成中。請稍後再試。',
  'attestation.settings.revokeFailed': '暫時無法撤銷。請再試一次。',
  'attestation.settings.readFailed': '無法檢查確認狀態。',

  'attestation.freePlanNote':
    'Atum Free 不會存取 Google。切換到 Atum AI 或已確認的方案即可使用 Gmail、行事曆和 Google Drive。',

  'googleBoundary.title': 'Google',

  'googleBoundary.subtitle': '供助理使用的 Gmail、行事曆和 Google Drive。',

  'googleBoundary.sectionTip':
    '助理只會讀取你開啟的 Google 服務，在傳送郵件或變更活動前一律會先詢問。隨時中斷連線即可停止 Google 存取並清除 Atum 中可搜尋的 Google Drive 副本。',

  'googleBoundary.privacyLine': '你的 Atum Drive 檔案和筆記與 Google 保持獨立。',

  'googleBoundary.connect': '連接 Google',

  'googleBoundary.connecting': '正在等待 Google…',

  'googleBoundary.addAccount': '新增另一個 Google 帳號',

  'googleBoundary.connected': '已連接',

  'googleBoundary.connectedAs': '已連接為 {email}',

  'googleBoundary.notConnected': '未連接',

  'googleBoundary.needsReconnect': '重新連接 Google 以繼續使用 Gmail、行事曆和 Google Drive。',

  'googleBoundary.temporarilyUnavailable': 'Google 暫時無法使用。你的連線仍已儲存 — 請稍後再試。',

  'googleBoundary.reconnect': '重新連接 Google',

  'googleBoundary.disclosureWarning': '如果 Google 顯示未驗證應用程式提示，請選擇「進階」→「繼續」。',

  'googleBoundary.services.email': 'Gmail',
  'googleBoundary.services.calendar': '行事曆',
  'googleBoundary.services.drive': 'Google Drive',

  'googleBoundary.notShared': '未分享：{services}',

  'googleBoundary.shared': '已分享：{services}',

  'googleBoundary.scopesUnknown': '已連接 — 無法確認已分享哪些 Google 服務。',

  'googleBoundary.noneShared': '尚未分享任何 Google 服務。',

  'googleBoundary.denied': '未允許存取 Google，尚未建立連線。',

  'googleBoundary.cancelled': '已取消連接 Google。',

  'googleBoundary.revocationUnknown': '無法確認 Google 是否已中斷連線。請再次嘗試中斷連線。',

  'googleBoundary.chooseServicesHint': '在 Google 頁面上，只勾選你想分享的 Gmail、行事曆或 Google Drive。',

  'googleBoundary.readOnly.lead':
    '為你的 Atum 帳戶選擇唯讀 Google 存取權限。不會傳送郵件，也不會變更檔案或活動。',
  'googleBoundary.readOnly.service.email': '僅讀取郵件 — 不會傳送或刪除',
  'googleBoundary.readOnly.service.calendar': '僅讀取活動 — 不會變更你的行程',
  'googleBoundary.readOnly.service.drive': '僅讀取檔案 — 不會編輯或刪除',
  'googleBoundary.readOnly.selectOne': '請至少勾選一項服務以繼續。',
  'googleBoundary.readOnly.continue': '前往 Google 繼續',
  'googleBoundary.readOnly.verified': '已驗證唯讀：{services}',
  'googleBoundary.readOnly.changeServices': '變更 Google 服務',
  'googleBoundary.readOnly.changeServicesHelp': '重新連接以更新你的 Atum 帳戶分享哪些唯讀服務。',
  'googleBoundary.readOnly.fullActiveNote':
    '你的 Atum 帳戶目前開啟了完整 Google 權限。請先中斷 Google 連線，再切換為唯讀權限。',
  'googleBoundary.readOnly.changed': '你的 Google 連線已變更。請重新整理後再試一次。',
  'googleBoundary.readOnly.connectDisabled':
    '你的 Atum 帳戶目前已關閉連接 Google。現有連線仍可檢視和中斷。',

  'googleBoundary.legacyFull.note':
    '連接後會為你的 Atum 帳戶授予更廣泛的 Google 權限。Atum 可以讀取、修改和傳送 Gmail。也可以讀取和編輯行事曆、Google Drive、文件和試算表，並讀取聯絡人。',

  'googleBoundary.allow': '允許',

  'googleBoundary.accountMismatch': '該 Google 帳號與連接到 Atum 的帳號不符。',

  'googleBoundary.loadFailed': '無法檢查你的 Google 連線。請嘗試重新整理。',

  'googleBoundary.actionFailed': '無法更新你的 Google 連線。請再試一次。',

  'googleBoundary.unavailable': '此版本尚未提供 Google 連線。',

  'googleBoundary.disconnect': '中斷 Google 連線',

  'googleBoundary.disconnectShort': '中斷連線',

  'googleBoundary.disconnectTitle': '要中斷 Google 連線嗎？',

  'googleBoundary.disconnectTitleAccount': '要中斷 {email} 嗎？',

  'googleBoundary.disconnectDescription':
    '你的助理會立即停止存取 Gmail、行事曆和 Google Drive，Atum 也會移除可搜尋的 Google Drive 檔案副本。你在 Google 中的檔案、Atum Drive、筆記與過往聊天均不受影響。',

  'googleBoundary.disconnectConfirm': '中斷 Google 連線',

  'googleBoundary.disconnectCancel': '取消',

  'googleBoundary.disconnecting': '正在中斷連線…',

  'googleBoundary.disconnectedBanner': '已中斷 Google 連線。你的助理不再擁有存取 Google 帳號的權限。',

  'googleBoundary.disconnectFailed': '暫時無法中斷 Google 連線。請再試一次。',

  'googleBoundary.assistant.ready': '你的助理可以使用分享的 Google 資料，在傳送或變更前一律會先詢問。',
  'googleBoundary.assistant.connect': '連接 Google 以使用 Gmail、行事曆和 Google Drive。',
  'googleBoundary.assistant.needsAttestation': '確認已在 {plan} 中關閉模型訓練，即可搭配使用 Google。',
  'googleBoundary.assistant.pausedFree': '此助理使用 Atum Free 期間，Google 存取已暫停。',

  'syncPill.label.synced': '已同步',
  'syncPill.label.syncedAgo': '已同步 · {relative}',
  'syncPill.label.syncing': '正在同步',
  'syncPill.label.pausedLowDisk': '已暫停 — 磁碟空間不足',
  'syncPill.label.needsAttention': '需要注意',
  'syncPill.label.checking': '正在檢查…',
  'syncPill.label.offline': '離線',

  'syncPill.a11y.status': 'Atum Drive 與記憶同步狀態：{status}',

  'syncPill.popover.title': 'Drive 與記憶同步',
  'syncPill.popover.lastSynced': '上次同步：{relative}',
  'syncPill.popover.neverSynced': '尚未同步',
  'syncPill.popover.source.atumDrive': 'Atum Drive',
  'syncPill.popover.source.googleDrive': 'Google Drive',
  'syncPill.popover.source.chatMemory': '聊天記憶',
  'syncPill.popover.sourceState.ready': '已是最新',
  'syncPill.popover.sourceState.readyOne': '1 個檔案已就緒',
  'syncPill.popover.sourceState.readyCount': '{count} 個檔案已就緒',
  'syncPill.popover.sourceState.empty': '尚無檔案',
  'syncPill.popover.sourceState.syncing': '正在更新…',
  'syncPill.popover.sourceState.partial': '{indexed} 個已就緒 · 略過 {skipped} 個',
  'syncPill.popover.sourceState.notConnected': '未連接',
  'syncPill.popover.sourceState.paused': '已暫停',
  'syncPill.popover.sourceState.needsReconnect': '需要重新連接',
  'syncPill.popover.sourceState.attention': '需要注意',

  'syncPill.detail.synced': '你的 Atum Drive 檔案和可搜尋記憶均為最新狀態。',
  'syncPill.detail.syncing': '正在更新你的檔案和可搜尋記憶。最近的變更很快就會就緒。',
  'syncPill.detail.pausedLowDisk': '由於儲存空間不足，同步已暫停。請在 Atum Drive 中釋出空間以恢復同步。',
  'syncPill.detail.conflictsOne': '有 1 個檔案發生同步衝突。請開啟 Atum Drive 檔案夾查看並保留你想要的版本。',
  'syncPill.detail.conflictsMany': '有 {count} 個檔案發生同步衝突。請開啟 Atum Drive 檔案夾查看並保留你想要的版本。',
  'syncPill.detail.partialTooLargeOne': '已略過 1 個超過搜尋大小上限的檔案。其餘檔案均已就緒。',
  'syncPill.detail.partialTooLargeMany': '已略過 {count} 個超過搜尋大小上限的檔案。其餘檔案均已就緒。',
  'syncPill.detail.googleReconnect': '需要重新連接 Google Drive，助理才能搜尋最近的變更。',
  'syncPill.detail.googleRateLimited': '由於 Google 的暫時限制，Google Drive 已短暫暫停更新。Atum 稍後會自動重試。',
  'syncPill.detail.googleOffline': '目前無法連接 Google Drive。恢復前，已儲存的副本仍可正常搜尋。',
  'syncPill.detail.safetyPause': '偵測到較大變更後，為保護你的檔案已暫停同步。請檢查 Atum Drive 檔案夾後再重試。',
  'syncPill.detail.needsAttention': '部分檔案未能完成同步。請再試一次；若問題持續，請檢查網路連線。',
  'syncPill.detail.offline': '你目前處於離線狀態。這部裝置上的檔案皆安全無虞，連線後會自動同步。',
  'syncPill.detail.statusUnavailable': '暫時無法檢查同步狀態。請嘗試重新整理。',

  'syncPill.time.justNow': '剛剛',
  'syncPill.time.minutesAgo': '{count} 分鐘前',
  'syncPill.time.hoursAgo': '{count} 小時前',
  'syncPill.time.daysAgo': '{count} 天前',

  'syncPill.action.retry': '重試',
  'syncPill.action.refresh': '重新整理',
  'syncPill.action.refreshing': '正在重新整理…',
  'syncPill.action.reconnectGoogle': '重新連接 Google',
  'syncPill.action.openDriveFolder': '開啟 Atum Drive',
  'syncPill.action.manageStorage': '管理儲存空間',
  'syncPill.action.openSettings': '開啟設定',

  'syncPill.settings.rowTitle': 'Atum Drive 與記憶',
  'syncPill.settings.rowHelp': '在各部裝置上讓你的檔案與可搜尋記憶隨時就緒。'
}

export type MatrixGoogleBoundaryKey = keyof typeof en
export type MatrixGoogleBoundaryTable = Record<MatrixGoogleBoundaryKey, string>

export const MATRIX_GOOGLE_BOUNDARY_COPY: Record<DesktopLocale, MatrixGoogleBoundaryTable> = {
  en,
  vi,
  ja,
  zh,
  'zh-hant': zhHant
}

/** The `{name}` placeholders a locked English line carries; every locale carries the same ones. */
type Placeholders<S extends string> = S extends `${string}{${infer Name}}${infer Rest}`
  ? Name | Placeholders<Rest>
  : never

export type MatrixGoogleBoundaryParams<K extends MatrixGoogleBoundaryKey> = Record<
  Placeholders<(typeof en)[K]>,
  number | string
>

/** The keys whose lines carry no placeholder. */
export type MatrixGoogleBoundaryPlainKey = {
  [K in MatrixGoogleBoundaryKey]: [Placeholders<(typeof en)[K]>] extends [never] ? K : never
}[MatrixGoogleBoundaryKey]

type ParamsArg<K extends MatrixGoogleBoundaryKey> = [Placeholders<(typeof en)[K]>] extends [never]
  ? []
  : [params: MatrixGoogleBoundaryParams<K>]

/**
 * One line in the reader's language with its placeholders filled. Numbers are written the locale's
 * way; an unknown locale reads Vietnamese, the app's default.
 */
export function matrixGoogleBoundaryText<K extends MatrixGoogleBoundaryKey>(
  locale: DesktopLocale,
  key: K,
  ...[params]: ParamsArg<K>
): string {
  const table = MATRIX_GOOGLE_BOUNDARY_COPY[locale] ?? MATRIX_GOOGLE_BOUNDARY_COPY.vi
  const line = table[key]

  if (!params) {
    return line
  }

  const numbers = new Intl.NumberFormat(locale)

  return line.replace(/\{(\w+)\}/g, (whole, name: string) => {
    const value = (params as Record<string, number | string | undefined>)[name]

    return value === undefined ? whole : typeof value === 'number' ? numbers.format(value) : value
  })
}

/** The consumer plans that ask for the one-time confirmation before using Google data. */
export type MatrixConsumerPlan = 'chatgpt' | 'claude' | 'antigravity'

/** Official product names, the same in every language. */
export const MATRIX_CONSUMER_PLAN_NAMES: Record<MatrixConsumerPlan, string> = {
  chatgpt: 'ChatGPT',
  claude: 'Claude',
  antigravity: 'Antigravity'
}

export interface MatrixAttestationCopy {
  bannerTitle: string
  bannerBody: string
  bannerAction: string
  bannerDismiss: string
  dialogTitle: string
  intro?: string
  /** Wording v2 for the one required box. */
  checkbox: string
  transferNote?: string
  settingsHint?: string
  settingsLink?: string
  atumProtectedNote: string
  confirm: string
  cancel: string
  keepAtum: string
  saving: string
  saveFailed: string
  connectionChanged?: string
  rowTitle: string
  notConfirmed?: string
  tip?: string
  confirmed(date: string): string
  revoke: string
  revoking: string
  revokeConfirmTitle?: string
  revokeConfirmBody?: string
  revokePending: string
  revokeFailed: string
  readFailed: string
  freePlanNote: string
}

/**
 * The confirmation's words for one linked plan, or the generic wording when the plan is unknown or
 * several are linked (lines that only make sense for one named plan are then absent).
 */
export function matrixAttestationCopy(locale: DesktopLocale, plan?: MatrixConsumerPlan): MatrixAttestationCopy {
  const text = <K extends MatrixGoogleBoundaryKey>(key: K, ...params: ParamsArg<K>) =>
    matrixGoogleBoundaryText(locale, key, ...params)

  const shared = {
    bannerAction: text('attestation.banner.action'),
    bannerDismiss: text('attestation.banner.dismiss'),
    atumProtectedNote: text('attestation.dialog.atumProtectedNote'),
    cancel: text('attestation.dialog.cancel'),
    keepAtum: text('attestation.dialog.keepAtum'),
    saving: text('attestation.dialog.saving'),
    saveFailed: text('attestation.dialog.saveFailed'),
    confirmed: (date: string) => text('attestation.settings.confirmed', { date }),
    revoke: text('attestation.settings.revoke'),
    revoking: text('attestation.settings.revoking'),
    revokePending: text('attestation.settings.revokePending'),
    revokeFailed: text('attestation.settings.revokeFailed'),
    readFailed: text('attestation.settings.readFailed'),
    freePlanNote: text('attestation.freePlanNote')
  }

  if (!plan) {
    return {
      ...shared,
      bannerTitle: text('attestation.banner.titleGeneric'),
      bannerBody: text('attestation.banner.bodyGeneric'),
      dialogTitle: text('attestation.dialog.titleGeneric'),
      checkbox: text('attestation.dialog.checkboxGeneric'),
      confirm: text('attestation.dialog.confirm'),
      rowTitle: text('attestation.settings.rowTitle')
    }
  }

  const name = MATRIX_CONSUMER_PLAN_NAMES[plan]

  return {
    ...shared,
    bannerTitle: text('attestation.banner.title', { plan: name }),
    bannerBody: text('attestation.banner.body', { plan: name }),
    dialogTitle: text('attestation.dialog.title', { plan: name }),
    intro: text('attestation.dialog.intro', { plan: name }),
    checkbox: text('attestation.dialog.checkbox', { plan: name }),
    transferNote: text('attestation.dialog.transferNote', { plan: name }),
    settingsHint: text(`attestation.dialog.settingsHint.${plan}`),
    settingsLink: text(`attestation.dialog.settingsLink.${plan}`),
    confirm: text('attestation.dialog.confirmPlan', { plan: name }),
    connectionChanged: text('attestation.dialog.connectionChanged', { plan: name }),
    rowTitle: text('attestation.settings.rowTitleWithPlan', { plan: name }),
    notConfirmed: text('attestation.settings.notConfirmed', { plan: name }),
    tip: text('attestation.settings.tip', { plan: name }),
    revokeConfirmTitle: text('attestation.settings.revokeConfirmTitle', { plan: name }),
    revokeConfirmBody: text('attestation.settings.revokeConfirmBody', { plan: name })
  }
}

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

/** "just now", "5m ago", "3h ago", "2d ago": how long since the last finished sync. */
export function matrixSyncRelativeTime(locale: DesktopLocale, at: number, now = Date.now()): string {
  const elapsed = Math.max(0, now - at)

  if (elapsed < MINUTE) {
    return matrixGoogleBoundaryText(locale, 'syncPill.time.justNow')
  }

  if (elapsed < HOUR) {
    return matrixGoogleBoundaryText(locale, 'syncPill.time.minutesAgo', { count: Math.floor(elapsed / MINUTE) })
  }

  if (elapsed < DAY) {
    return matrixGoogleBoundaryText(locale, 'syncPill.time.hoursAgo', { count: Math.floor(elapsed / HOUR) })
  }

  return matrixGoogleBoundaryText(locale, 'syncPill.time.daysAgo', { count: Math.floor(elapsed / DAY) })
}
