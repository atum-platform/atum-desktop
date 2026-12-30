import type { CompanyBaseMacErrorCode } from '../../../shared/matrix-company-base-mac'

/**
 * Locked user-facing copy for REQ-TEAMSPACE-SIMPLE-BASE-01 Slice S3 (Company Base Mac).
 * The original status strings are preserved. Consent describes the signed-in Work plan.
 * All strings are Unicode NFC normalized across all five Desktop Team Space locales.
 */
export interface CompanyBaseMacCopy {
  readonly sectionTitle: (companyName: string) => string
  readonly sectionTitleGeneric: string
  readonly sectionDescription: (companyName: string) => string
  readonly planConsent: string
  readonly fallbackNotice: string
  readonly readOnlyNotice: string
  readonly thisMacBadge: string
  readonly otherMacFallbackLabel: string
  readonly statusLoading: string
  readonly statusUnset: string
  readonly statusCleared: string
  readonly statusActiveThisMacReady: string
  readonly statusActiveThisMacOffline: string
  readonly statusActiveThisMacExpired: string
  readonly statusActiveOtherMacReady: (deviceLabel: string) => string
  readonly statusActiveOtherMacOffline: (deviceLabel: string) => string
  readonly statusActiveOtherMacExpired: (deviceLabel: string) => string
  readonly statusSwitching: string
  readonly statusClearing: string
  readonly statusCapabilityOff: string
  readonly lastSeen: (timeLabel: string) => string
  readonly expiresOn: (dateLabel: string) => string
  readonly actionEnable: string
  readonly actionSwitchToThisMac: string
  readonly actionTurnOff: string
  readonly actionRefresh: string
  readonly actionRetry: string
  readonly actionCancel: string
  readonly confirmReplaceTitle: string
  readonly confirmReplaceBody: (deviceLabel: string, companyName: string) => string
  readonly confirmReplaceConfirm: string
  readonly confirmClearTitle: string
  readonly confirmClearBody: string
  readonly confirmClearConfirm: string
  readonly errorMessage: (code: CompanyBaseMacErrorCode | string | null | undefined) => string
}

type CompanyBaseMacErrorTable = Readonly<Record<string, string>> & { readonly fallback: string }

function makeErrorLookup(table: CompanyBaseMacErrorTable): CompanyBaseMacCopy['errorMessage'] {
  return code => (typeof code === 'string' && Object.hasOwn(table, code) ? table[code]! : table.fallback)
}

const enErrors: CompanyBaseMacErrorTable = {
  authority_denied: 'Only company owners and admins can change this setting.',
  device_not_owned: 'This Mac isn’t linked to your account yet. Finish setting up this Mac and try again.',
  company_inactive: 'This company is no longer active.',
  rollout_held: 'Using a base computer isn’t available for this company yet.',
  capability_off: 'Using a base computer isn’t turned on for this company yet.',
  epoch_conflict: 'This setting changed on another device. Refresh status and try again.',
  epoch_revoked: 'This setting was recently changed. Refresh status and try again.',
  base_mac_stale_heartbeat: 'This Mac appears offline or asleep. Keep it awake and try again.',
  base_mac_inactive: 'No base computer is active right now.',
  base_mac_expired: 'This base computer connection expired. Turn it on again to resume.',
  device_inactive: 'This Mac isn’t active right now. Reconnect it and try again.',
  bad_proof: 'Couldn’t verify this Mac. Restart Atum and try again.',
  proof_replayed: 'That request already expired. Try again.',
  custodian_invalid: 'Your account can’t manage the base computer for this company right now.',
  invalid_endpoint: 'This Mac’s secure connection isn’t ready yet. Wait a moment and try again.',
  invalid_expiry: 'That duration isn’t valid. Try again.',
  invalid: 'That request couldn’t be completed. Refresh status and try again.',
  unauthenticated: 'Please sign in again to manage the base computer.',
  contract_unsupported: 'Please update Atum to use this setting.',
  rate_limited: 'Too many attempts. Wait a moment and try again.',
  unavailable: 'Atum is unreachable right now. Try again shortly.',
  local_device_not_ready: 'Link this Mac to your account, then connect a plan in Connections. Refresh the status here when you’re done.',
  fallback: 'Couldn’t update the base computer setting. Try again.'
}

const viErrors: CompanyBaseMacErrorTable = {
  authority_denied: 'Chỉ chủ sở hữu và quản trị viên công ty mới có thể thay đổi cài đặt này.',
  device_not_owned: 'Máy Mac này chưa được liên kết với tài khoản của bạn. Hoàn tất thiết lập máy Mac này rồi thử lại.',
  company_inactive: 'Công ty này không còn hoạt động.',
  rollout_held: 'Tính năng máy chính chưa mở cho công ty này.',
  capability_off: 'Tính năng máy chính chưa được bật cho công ty này.',
  epoch_conflict: 'Cài đặt này vừa thay đổi trên thiết bị khác. Hãy làm mới trạng thái rồi thử lại.',
  epoch_revoked: 'Cài đặt này vừa được thay đổi. Hãy làm mới trạng thái rồi thử lại.',
  base_mac_stale_heartbeat: 'Máy Mac này đang ngủ hoặc ngoại tuyến. Giữ máy hoạt động rồi thử lại.',
  base_mac_inactive: 'Hiện không có máy chính nào đang bật.',
  base_mac_expired: 'Kết nối của máy chính này đã hết hạn. Hãy bật lại để tiếp tục.',
  device_inactive: 'Máy Mac này hiện không hoạt động. Hãy kết nối lại rồi thử lại.',
  bad_proof: 'Không thể xác minh máy Mac này. Hãy mở lại Atum rồi thử lại.',
  proof_replayed: 'Yêu cầu vừa hết hạn. Vui lòng thử lại.',
  custodian_invalid: 'Tài khoản của bạn hiện không thể quản lý máy chính cho công ty này.',
  invalid_endpoint: 'Kết nối bảo mật của máy Mac này chưa sẵn sàng. Chờ một lát rồi thử lại.',
  invalid_expiry: 'Thời hạn không hợp lệ. Vui lòng thử lại.',
  invalid: 'Không thể hoàn tất yêu cầu. Hãy làm mới trạng thái rồi thử lại.',
  unauthenticated: 'Vui lòng đăng nhập lại để quản lý máy chính.',
  contract_unsupported: 'Vui lòng cập nhật Atum để dùng cài đặt này.',
  rate_limited: 'Bạn thao tác quá nhanh. Chờ một lát rồi thử lại.',
  unavailable: 'Tạm thời không thể kết nối tới Atum. Vui lòng thử lại sau.',
  local_device_not_ready: 'Liên kết máy Mac này với tài khoản của bạn, sau đó kết nối một gói trong mục Kết nối. Khi xong, hãy làm mới trạng thái tại đây.',
  fallback: 'Không thể cập nhật cài đặt máy chính. Vui lòng thử lại.'
}

const jaErrors: CompanyBaseMacErrorTable = {
  authority_denied: 'この設定を変更できるのは会社のオーナーと管理者のみです。',
  device_not_owned: 'この Mac はまだアカウントにリンクされていません。セットアップを完了してからもう一度お試しください。',
  company_inactive: 'この会社は現在利用できません。',
  rollout_held: 'この会社ではまだベースコンピュータを利用できません。',
  capability_off: 'この会社ではベースコンピュータがまだ有効になっていません。',
  epoch_conflict: '別のデバイスで設定が変更されました。状態を更新してからもう一度お試しください。',
  epoch_revoked: '設定が最近変更されました。状態を更新してからもう一度お試しください。',
  base_mac_stale_heartbeat: 'この Mac はオフラインまたはスリープ中のようです。起動した状態でもう一度お試しください。',
  base_mac_inactive: '現在有効なベースコンピュータはありません。',
  base_mac_expired: 'このベースコンピュータの接続期限が切れました。もう一度オンにしてください。',
  device_inactive: 'この Mac は現在アクティブではありません。再接続してからもう一度お試しください。',
  bad_proof: 'この Mac を確認できませんでした。Atum を再起動してからもう一度お試しください。',
  proof_replayed: 'リクエストの期限が切れました。もう一度お試しください。',
  custodian_invalid: '現在のアカウントではこの会社のベースコンピュータを管理できません。',
  invalid_endpoint: 'この Mac の安全な接続がまだ準備できていません。少し待ってからもう一度お試しください。',
  invalid_expiry: '有効期間が無効です。もう一度お試しください。',
  invalid: 'リクエストを完了できませんでした。状態を更新してからもう一度お試しください。',
  unauthenticated: 'ベースコンピュータを管理するにはもう一度サインインしてください。',
  contract_unsupported: 'この設定を使うには Atum を最新バージョンに更新してください。',
  rate_limited: '試行回数が多すぎます。少し待ってからもう一度お試しください。',
  unavailable: '現在 Atum に接続できません。しばらくしてからもう一度お試しください。',
  local_device_not_ready: 'この Mac をアカウントにリンクし、「接続」でプランを接続してください。完了後、ここで状態を更新してください。',
  fallback: 'ベースコンピュータの設定を更新できませんでした。もう一度お試しください。'
}

const zhErrors: CompanyBaseMacErrorTable = {
  authority_denied: '只有公司所有者和管理员可以更改此设置。',
  device_not_owned: '这台 Mac 尚未关联到你的账号。完成设备设置后再试。',
  company_inactive: '此公司已不再活跃。',
  rollout_held: '此公司暂未开放基础电脑功能。',
  capability_off: '此公司尚未开启基础电脑功能。',
  epoch_conflict: '此设置已在其他设备上更改。请刷新状态后再试。',
  epoch_revoked: '此设置刚刚已更改。请刷新状态后再试。',
  base_mac_stale_heartbeat: '这台 Mac 似乎处于休眠或离线状态。请保持唤醒后再试。',
  base_mac_inactive: '当前没有启用中的基础电脑。',
  base_mac_expired: '此基础电脑的连接已过期。请重新开启以继续使用。',
  device_inactive: '这台 Mac 当前未处于活跃状态。请重新连接后再试。',
  bad_proof: '无法验证这台 Mac。请重启 Atum 后再试。',
  proof_replayed: '该请求已过期。请重试。',
  custodian_invalid: '你的账号当前无法管理此公司的基础电脑。',
  invalid_endpoint: '这台 Mac 的安全连接尚未就绪。请稍后再试。',
  invalid_expiry: '有效期设置无效。请重试。',
  invalid: '无法完成请求。请刷新状态后再试。',
  unauthenticated: '请重新登录以管理基础电脑。',
  contract_unsupported: '请更新 Atum 以使用此设置。',
  rate_limited: '操作过于频繁。请稍后再试。',
  unavailable: '暂时无法连接 Atum。请稍后再试。',
  local_device_not_ready: '将这台 Mac 关联到你的账户，然后在“连接”中连接订阅。完成后，请在此刷新状态。',
  fallback: '无法更新基础电脑设置。请重试。'
}

const zhHantErrors: CompanyBaseMacErrorTable = {
  authority_denied: '只有公司擁有者和管理員可以變更此設定。',
  device_not_owned: '這台 Mac 尚未關聯到你的帳號。完成裝置設定後再試。',
  company_inactive: '此公司已不再活躍。',
  rollout_held: '此公司暫未開放基礎電腦功能。',
  capability_off: '此公司尚未開啟基礎電腦功能。',
  epoch_conflict: '此設定已在其他裝置上變更。請重新整理狀態後再試。',
  epoch_revoked: '此設定剛剛已變更。請重新整理狀態後再試。',
  base_mac_stale_heartbeat: '這台 Mac 似乎處於休眠或離線狀態。請保持喚醒後再試。',
  base_mac_inactive: '目前沒有啟用中的基礎電腦。',
  base_mac_expired: '此基礎電腦的連線已過期。請重新開啟以繼續使用。',
  device_inactive: '這台 Mac 目前未處於活躍狀態。請重新連線後再試。',
  bad_proof: '無法驗證這台 Mac。請重新啟動 Atum 後再試。',
  proof_replayed: '該要求已過期。請重試。',
  custodian_invalid: '你的帳號目前無法管理此公司的基礎電腦。',
  invalid_endpoint: '這台 Mac 的安全連線尚未就緒。請稍後再試。',
  invalid_expiry: '有效期限設定無效。請重試。',
  invalid: '無法完成要求。請重新整理狀態後再試。',
  unauthenticated: '請重新登入以管理基礎電腦。',
  contract_unsupported: '請更新 Atum 以使用此設定。',
  rate_limited: '操作過於頻繁。請稍後再試。',
  unavailable: '暫時無法連線至 Atum。請稍後再試。',
  local_device_not_ready: '將這台 Mac 連結至你的帳號，然後在「連線」中連結訂閱。完成後，請在此重新整理狀態。',
  fallback: '無法更新基礎電腦設定。請重試。'
}

const copy: Record<string, CompanyBaseMacCopy> = {
  en: {
    sectionTitle: companyName => `Use this computer as the base for ${companyName}`,
    sectionTitleGeneric: 'Company base computer',
    sectionDescription: companyName =>
      `Your plan on this Mac can cover text replies in ${companyName}’s shared channel and your own team chat. If this Mac is offline, Atum can use the company balance or free capacity.`,
    planConsent: 'Shared channel messages and your own team chat can use your ChatGPT or Claude plan on this Mac. Other members’ private chats stay off this Mac. You can turn this off here at any time.',
    fallbackNotice:
      'When this Mac is asleep or offline, company chats automatically fall back to company balance or free capacity.',
    readOnlyNotice: 'Only company owners and admins can change the base computer.',
    thisMacBadge: 'This Mac',
    otherMacFallbackLabel: 'Another Mac',
    statusLoading: 'Checking status…',
    statusUnset: 'Off · Company chats use company balance or free capacity.',
    statusCleared: 'Turned off · Company chats use company balance or free capacity.',
    statusActiveThisMacReady: 'Active on this Mac · Ready for company replies.',
    statusActiveThisMacOffline:
      'Set to this Mac · Waiting to reconnect. Company chats fall back to company balance or free capacity while this Mac is asleep or offline.',
    statusActiveThisMacExpired: 'Set to this Mac · Connection expired. Turn it on again to resume.',
    statusActiveOtherMacReady: deviceLabel => `Active on ${deviceLabel} · Ready for company replies.`,
    statusActiveOtherMacOffline: deviceLabel =>
      `Set to ${deviceLabel} · Currently asleep or offline. Company chats fall back to company balance or free capacity.`,
    statusActiveOtherMacExpired: deviceLabel => `Set to ${deviceLabel} · Connection expired.`,
    statusSwitching: 'Setting up this Mac…',
    statusClearing: 'Turning off…',
    statusCapabilityOff: 'Using a company base computer is not turned on for this company yet.',
    lastSeen: timeLabel => `Last active ${timeLabel}`,
    expiresOn: dateLabel => `Active until ${dateLabel}`,
    actionEnable: 'Use this Mac',
    actionSwitchToThisMac: 'Switch to this Mac',
    actionTurnOff: 'Turn off',
    actionRefresh: 'Refresh status',
    actionRetry: 'Retry',
    actionCancel: 'Cancel',
    confirmReplaceTitle: 'Switch base computer to this Mac?',
    confirmReplaceBody: (deviceLabel, companyName) =>
      `${deviceLabel} is currently set as the base computer for ${companyName}. Switching will stop any replies running on that Mac and use this Mac instead.`,
    confirmReplaceConfirm: 'Switch to this Mac',
    confirmClearTitle: 'Turn off base computer?',
    confirmClearBody:
      'Active replies on the current base computer may stop right away. Future company chats will use company balance or free capacity. This works even if that Mac is offline.',
    confirmClearConfirm: 'Turn off',
    errorMessage: makeErrorLookup(enErrors)
  },
  vi: {
    sectionTitle: companyName => `Dùng máy tính này làm máy chính cho ${companyName}`,
    sectionTitleGeneric: 'Máy chính của công ty',
    sectionDescription: companyName =>
      `Gói của bạn trên máy Mac này có thể dùng để trả lời bằng văn bản trong kênh chung của ${companyName} và cuộc trò chuyện riêng của bạn với trợ lý nhóm. Khi máy Mac này ngoại tuyến, Atum có thể dùng số dư công ty hoặc hạn mức miễn phí.`,
    planConsent: 'Tin nhắn trong kênh chung và cuộc trò chuyện riêng của bạn với trợ lý nhóm có thể dùng gói ChatGPT hoặc Claude của bạn trên máy Mac này. Tin nhắn riêng của người khác không được gửi đến máy này. Bạn có thể tắt tại đây bất cứ lúc nào.',
    fallbackNotice:
      'Khi máy Mac này ngủ hoặc ngoại tuyến, cuộc trò chuyện công ty tự động chuyển sang số dư công ty hoặc hạn mức miễn phí.',
    readOnlyNotice: 'Chỉ chủ sở hữu và quản trị viên công ty mới có thể thay đổi máy chính.',
    thisMacBadge: 'Máy Mac này',
    otherMacFallbackLabel: 'Một máy Mac khác',
    statusLoading: 'Đang kiểm tra trạng thái…',
    statusUnset: 'Đang tắt · Cuộc trò chuyện công ty dùng số dư công ty hoặc hạn mức miễn phí.',
    statusCleared: 'Đã tắt · Cuộc trò chuyện công ty dùng số dư công ty hoặc hạn mức miễn phí.',
    statusActiveThisMacReady: 'Đang bật trên máy Mac này · Sẵn sàng trả lời cho công ty.',
    statusActiveThisMacOffline:
      'Đã chọn máy Mac này · Đang chờ kết nối lại. Cuộc trò chuyện công ty sẽ chuyển sang số dư công ty hoặc hạn mức miễn phí khi máy này ngủ hoặc ngoại tuyến.',
    statusActiveThisMacExpired: 'Đã chọn máy Mac này · Kết nối đã hết hạn. Bật lại để tiếp tục.',
    statusActiveOtherMacReady: deviceLabel => `Đang bật trên ${deviceLabel} · Sẵn sàng trả lời cho công ty.`,
    statusActiveOtherMacOffline: deviceLabel =>
      `Đã chọn ${deviceLabel} · Hiện đang ngủ hoặc ngoại tuyến. Cuộc trò chuyện công ty sẽ chuyển sang số dư công ty hoặc hạn mức miễn phí.`,
    statusActiveOtherMacExpired: deviceLabel => `Đã chọn ${deviceLabel} · Kết nối đã hết hạn.`,
    statusSwitching: 'Đang thiết lập máy Mac này…',
    statusClearing: 'Đang tắt…',
    statusCapabilityOff: 'Tính năng dùng máy chính chưa được bật cho công ty này.',
    lastSeen: timeLabel => `Hoạt động gần nhất ${timeLabel}`,
    expiresOn: dateLabel => `Hiệu lực đến ${dateLabel}`,
    actionEnable: 'Dùng máy Mac này',
    actionSwitchToThisMac: 'Chuyển sang máy Mac này',
    actionTurnOff: 'Tắt',
    actionRefresh: 'Làm mới trạng thái',
    actionRetry: 'Thử lại',
    actionCancel: 'Hủy',
    confirmReplaceTitle: 'Chuyển máy chính sang máy Mac này?',
    confirmReplaceBody: (deviceLabel, companyName) =>
      `${deviceLabel} hiện đang là máy chính của ${companyName}. Việc chuyển đổi sẽ dừng các câu trả lời đang chạy trên máy đó và dùng máy Mac này thay thế.`,
    confirmReplaceConfirm: 'Chuyển sang máy Mac này',
    confirmClearTitle: 'Tắt máy chính?',
    confirmClearBody:
      'Các câu trả lời đang chạy trên máy chính hiện tại có thể dừng ngay. Các cuộc trò chuyện công ty tiếp theo sẽ dùng số dư công ty hoặc hạn mức miễn phí. Bạn vẫn có thể tắt ngay cả khi máy Mac đó đang ngoại tuyến.',
    confirmClearConfirm: 'Tắt',
    errorMessage: makeErrorLookup(viErrors)
  },
  ja: {
    sectionTitle: companyName => `このコンピュータを ${companyName} のベースとして使う`,
    sectionTitleGeneric: '会社のベースコンピュータ',
    sectionDescription: companyName =>
      `${companyName} の共有チャンネルと、あなたとチームアシスタントの個別チャットでは、テキストの返信にこの Mac のプランを利用できます。この Mac がオフラインの場合は、会社の残高または無料枠を利用できます。`,
    planConsent: '共有チャンネルとあなた自身のチームアシスタントとのチャットで、この Mac の ChatGPT または Claude のプランを利用できます。他のメンバーの個別チャットはこの Mac に送信されません。ここでいつでもオフにできます。',
    fallbackNotice:
      'この Mac がスリープ中またはオフラインのときは、会社のチャットは自動的に会社の残高または無料枠に切り替わります。',
    readOnlyNotice: 'ベースコンピュータを変更できるのは会社のオーナーと管理者のみです。',
    thisMacBadge: 'この Mac',
    otherMacFallbackLabel: '別の Mac',
    statusLoading: '状態を確認中…',
    statusUnset: 'オフ · 会社のチャットは会社の残高または無料枠を使用します。',
    statusCleared: 'オフ · 会社のチャットは会社の残高または無料枠を使用します。',
    statusActiveThisMacReady: 'この Mac で有効 · 会社の応答に利用できます。',
    statusActiveThisMacOffline:
      'この Mac に設定済み · 再接続を待っています。スリープ中またはオフラインの間は会社の残高または無料枠に切り替わります。',
    statusActiveThisMacExpired: 'この Mac に設定済み · 接続の有効期限が切れました。再開するにはもう一度オンにしてください。',
    statusActiveOtherMacReady: deviceLabel => `${deviceLabel} で有効 · 会社の応答に利用できます。`,
    statusActiveOtherMacOffline: deviceLabel =>
      `${deviceLabel} に設定済み · 現在スリープ中またはオフラインです。会社のチャットは会社の残高または無料枠に切り替わります。`,
    statusActiveOtherMacExpired: deviceLabel => `${deviceLabel} に設定済み · 接続の有効期限が切れました。`,
    statusSwitching: 'この Mac を設定中…',
    statusClearing: 'オフにしています…',
    statusCapabilityOff: 'この会社ではベースコンピュータ機能がまだ有効になっていません。',
    lastSeen: timeLabel => `最終接続 ${timeLabel}`,
    expiresOn: dateLabel => `${dateLabel} まで有効`,
    actionEnable: 'この Mac を使う',
    actionSwitchToThisMac: 'この Mac に切り替える',
    actionTurnOff: 'オフにする',
    actionRefresh: '状態を更新',
    actionRetry: '再試行',
    actionCancel: 'キャンセル',
    confirmReplaceTitle: 'ベースコンピュータをこの Mac に切り替えますか？',
    confirmReplaceBody: (deviceLabel, companyName) =>
      `現在 ${deviceLabel} が ${companyName} のベースコンピュータに設定されています。切り替えると、その Mac で実行中の応答は停止し、代わりにこの Mac が使われます。`,
    confirmReplaceConfirm: 'この Mac に切り替える',
    confirmClearTitle: 'ベースコンピュータをオフにしますか？',
    confirmClearBody:
      '現在のベースコンピュータで実行中の応答はすぐに停止する場合があります。以降の会社のチャットは会社の残高または無料枠を使用します。その Mac がオフラインでも実行できます。',
    confirmClearConfirm: 'オフにする',
    errorMessage: makeErrorLookup(jaErrors)
  },
  zh: {
    sectionTitle: companyName => `将这台电脑设为 ${companyName} 的基础设备`,
    sectionTitleGeneric: '公司基础电脑',
    sectionDescription: companyName =>
      `在 ${companyName} 的共享频道和你与团队助理的私聊中，文字回复可以使用这台 Mac 上的订阅。如果这台 Mac 离线，Atum 可以使用公司余额或免费额度。`,
    planConsent: '共享频道的消息和你与团队助理的私聊可以使用这台 Mac 上的 ChatGPT 或 Claude 订阅。其他成员的私聊不会发送到这台 Mac。你可以随时在此关闭。',
    fallbackNotice: '当这台 Mac 休眠或离线时，公司聊天会自动回退到公司余额或免费额度。',
    readOnlyNotice: '只有公司所有者和管理员可以更改基础电脑。',
    thisMacBadge: '这台 Mac',
    otherMacFallbackLabel: '另一台 Mac',
    statusLoading: '正在检查状态…',
    statusUnset: '已关闭 · 公司聊天使用公司余额或免费额度。',
    statusCleared: '已关闭 · 公司聊天使用公司余额或免费额度。',
    statusActiveThisMacReady: '已在这台 Mac 上启用 · 可处理公司回复。',
    statusActiveThisMacOffline:
      '已设为这台 Mac · 正在等待重新连接。这台 Mac 休眠或离线期间，公司聊天会回退到公司余额或免费额度。',
    statusActiveThisMacExpired: '已设为这台 Mac · 连接已过期。请重新开启以继续使用。',
    statusActiveOtherMacReady: deviceLabel => `已在 ${deviceLabel} 上启用 · 可处理公司回复。`,
    statusActiveOtherMacOffline: deviceLabel =>
      `已设为 ${deviceLabel} · 当前处于休眠或离线状态。公司聊天会回退到公司余额或免费额度。`,
    statusActiveOtherMacExpired: deviceLabel => `已设为 ${deviceLabel} · 连接已过期。`,
    statusSwitching: '正在设置这台 Mac…',
    statusClearing: '正在关闭…',
    statusCapabilityOff: '此公司尚未开启基础电脑功能。',
    lastSeen: timeLabel => `最近活跃 ${timeLabel}`,
    expiresOn: dateLabel => `有效期至 ${dateLabel}`,
    actionEnable: '使用这台 Mac',
    actionSwitchToThisMac: '切换到这台 Mac',
    actionTurnOff: '关闭',
    actionRefresh: '刷新状态',
    actionRetry: '重试',
    actionCancel: '取消',
    confirmReplaceTitle: '将基础电脑切换到这台 Mac？',
    confirmReplaceBody: (deviceLabel, companyName) =>
      `${deviceLabel} 当前是 ${companyName} 的基础电脑。切换后会停止那台 Mac 上正在进行的回复，并改用这台 Mac。`,
    confirmReplaceConfirm: '切换到这台 Mac',
    confirmClearTitle: '关闭基础电脑？',
    confirmClearBody:
      '当前基础电脑上正在进行的回复可能会立即停止。之后的公司聊天将使用公司余额或免费额度。即使那台 Mac 处于离线状态也可以关闭。',
    confirmClearConfirm: '关闭',
    errorMessage: makeErrorLookup(zhErrors)
  },
  'zh-hant': {
    sectionTitle: companyName => `將這台電腦設為 ${companyName} 的基礎裝置`,
    sectionTitleGeneric: '公司基礎電腦',
    sectionDescription: companyName =>
      `在 ${companyName} 的共用頻道和你與團隊助理的私訊中，文字回覆可以使用這台 Mac 上的訂閱。如果這台 Mac 離線，Atum 可以使用公司餘額或免費額度。`,
    planConsent: '共用頻道的訊息和你與團隊助理的私訊可以使用這台 Mac 上的 ChatGPT 或 Claude 訂閱。其他成員的私訊不會傳送到這台 Mac。你可以隨時在此關閉。',
    fallbackNotice: '當這台 Mac 休眠或離線時，公司聊天會自動改用公司餘額或免費額度。',
    readOnlyNotice: '只有公司擁有者和管理員可以變更基礎電腦。',
    thisMacBadge: '這台 Mac',
    otherMacFallbackLabel: '另一台 Mac',
    statusLoading: '正在檢查狀態…',
    statusUnset: '已關閉 · 公司聊天使用公司餘額或免費額度。',
    statusCleared: '已關閉 · 公司聊天使用公司餘額或免費額度。',
    statusActiveThisMacReady: '已在這台 Mac 上啟用 · 可處理公司回覆。',
    statusActiveThisMacOffline:
      '已設為這台 Mac · 正在等待重新連線。這台 Mac 休眠或離線期間，公司聊天會改用公司餘額或免費額度。',
    statusActiveThisMacExpired: '已設為這台 Mac · 連線已過期。請重新開啟以繼續使用。',
    statusActiveOtherMacReady: deviceLabel => `已在 ${deviceLabel} 上啟用 · 可處理公司回覆。`,
    statusActiveOtherMacOffline: deviceLabel =>
      `已設為 ${deviceLabel} · 目前處於休眠或離線狀態。公司聊天會改用公司餘額或免費額度。`,
    statusActiveOtherMacExpired: deviceLabel => `已設為 ${deviceLabel} · 連線已過期。`,
    statusSwitching: '正在設定這台 Mac…',
    statusClearing: '正在關閉…',
    statusCapabilityOff: '此公司尚未開啟基礎電腦功能。',
    lastSeen: timeLabel => `最近活躍 ${timeLabel}`,
    expiresOn: dateLabel => `有效期限至 ${dateLabel}`,
    actionEnable: '使用這台 Mac',
    actionSwitchToThisMac: '切換到這台 Mac',
    actionTurnOff: '關閉',
    actionRefresh: '重新整理狀態',
    actionRetry: '重試',
    actionCancel: '取消',
    confirmReplaceTitle: '將基礎電腦切換到這台 Mac？',
    confirmReplaceBody: (deviceLabel, companyName) =>
      `${deviceLabel} 目前是 ${companyName} 的基礎電腦。切換後會停止那台 Mac 上正在進行的回覆，並改用這台 Mac。`,
    confirmReplaceConfirm: '切換到這台 Mac',
    confirmClearTitle: '關閉基礎電腦？',
    confirmClearBody:
      '目前基礎電腦上正在進行的回覆可能會立即停止。之後的公司聊天將使用公司餘額或免費額度。即使那台 Mac 處於離線狀態也可以關閉。',
    confirmClearConfirm: '關閉',
    errorMessage: makeErrorLookup(zhHantErrors)
  }
}

export const COMPANY_BASE_MAC_COPY_LOCALES = ['en', 'vi', 'ja', 'zh', 'zh-hant'] as const

export function companyBaseMacCopy(locale: string): CompanyBaseMacCopy {
  const normalized = locale.trim().toLowerCase()

  return Object.hasOwn(copy, normalized) ? copy[normalized]! : copy.en!
}
