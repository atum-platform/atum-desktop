import { type Locale, useI18n } from '@/i18n'

/**
 * The call experience's words (MatrixRTC Phase 1 `D3`), in the five desktop languages. Every string
 * is the Neon copy lock of 2026-12-13, verbatim: the call UI never improvises a sentence, and never
 * names the machinery underneath (servers, tokens, media layers). Vietnamese is the first language;
 * an unknown locale reads English. `{count}` and `{duration}` are filled by `formatCallCopy`.
 *
 * The phone-only lines (`openPhoneSettings`, `*DeniedPhone`) are locked here too, so the iOS build
 * (`M1`) reads one table; desktop shows only the System Settings lines.
 */
export type CallCopyKey =
  | 'startVoiceCall'
  | 'startVideoCall'
  | 'joinCall'
  | 'joinActiveCallBanner'
  | 'joinActiveCallParticipants'
  | 'callsOffTitle'
  | 'turnOnCalls'
  | 'turningOnCalls'
  | 'callsNotEnabledForAccount'
  | 'ringingOutVoice'
  | 'ringingOutVideo'
  | 'incomingVoiceCall'
  | 'incomingVideoCall'
  | 'incomingUnvalidatedNotification'
  | 'accept'
  | 'acceptVoiceOnly'
  | 'decline'
  | 'cancel'
  | 'connecting'
  | 'reconnectingBanner'
  | 'encryptedBadge'
  | 'waitingForKeys'
  | 'mute'
  | 'unmute'
  | 'cameraOn'
  | 'cameraOff'
  | 'shareScreen'
  | 'stopSharingScreen'
  | 'leaveCall'
  | 'hangUp'
  | 'expandCallView'
  | 'minimizeCallView'
  | 'returnToCall'
  | 'youLabel'
  | 'microphoneLabel'
  | 'cameraLabel'
  | 'speakerLabel'
  | 'systemDefaultDevice'
  | 'noDeviceFound'
  | 'openSystemSettings'
  | 'openPhoneSettings'
  | 'microphoneDeniedDesktop'
  | 'microphoneDeniedPhone'
  | 'cameraDeniedDesktop'
  | 'cameraDeniedPhone'
  | 'screenRecordingDeniedDesktop'
  | 'assistantMicActive'
  | 'encryptionError'
  | 'removedFromCall'
  | 'tokenRefused'
  | 'serviceUnavailable'
  | 'turnOnFailedConflict'
  | 'turnOnFailedRestricted'
  | 'sfuUnreachable'
  | 'quotaExhausted'
  | 'callFull'
  | 'connectTimedOut'
  | 'retry'
  | 'dismiss'
  | 'endedHungUp'
  | 'endedDeclined'
  | 'endedNoAnswer'
  | 'endedConnectionLost'
  | 'endedSecureCallFailed'
  | 'timelineVoiceCall'
  | 'timelineVideoCall'
  | 'timelineCallDuration'
  | 'timelineMissedVoiceCall'
  | 'timelineMissedVideoCall'
  | 'timelineDeclinedCall'
  | 'timelineActiveCall'

export type CallCopy = Readonly<Record<CallCopyKey, string>>

const en: CallCopy = {
  // Entry Controls & "Turn on calls"
  startVoiceCall: 'Voice call',
  startVideoCall: 'Video call',
  joinCall: 'Join',
  joinActiveCallBanner: 'Call in progress',
  joinActiveCallParticipants: '{count} in call',
  callsOffTitle: 'Calls are off in this chat',
  turnOnCalls: 'Turn on calls',
  turningOnCalls: 'Turning on calls…',
  callsNotEnabledForAccount: "Calls aren't available for your account yet.",
  // Ringing, Connecting & Live Call Controls
  ringingOutVoice: 'Calling…',
  ringingOutVideo: 'Video calling…',
  incomingVoiceCall: 'Incoming voice call',
  incomingVideoCall: 'Incoming video call',
  incomingUnvalidatedNotification: 'Incoming call. Open Atum to view.',
  accept: 'Accept',
  acceptVoiceOnly: 'Audio only',
  decline: 'Decline',
  cancel: 'Cancel',
  connecting: 'Connecting…',
  reconnectingBanner: 'Reconnecting…',
  encryptedBadge: 'End-to-end encrypted',
  waitingForKeys: 'Waiting for encryption keys…',
  mute: 'Mute',
  unmute: 'Unmute',
  cameraOn: 'Turn camera on',
  cameraOff: 'Turn camera off',
  shareScreen: 'Share screen',
  stopSharingScreen: 'Stop sharing',
  leaveCall: 'Leave call',
  hangUp: 'End call',
  expandCallView: 'Expand call',
  minimizeCallView: 'Minimize call',
  returnToCall: 'Return to call',
  youLabel: 'You',
  // Device Menus
  microphoneLabel: 'Microphone',
  cameraLabel: 'Camera',
  speakerLabel: 'Speaker',
  systemDefaultDevice: 'System default',
  noDeviceFound: 'No device found',
  // Permissions & Single-Mic Conflict (D4 / §5.1)
  openSystemSettings: 'Open System Settings',
  openPhoneSettings: 'Open Settings',
  microphoneDeniedDesktop: 'Microphone access is off. You can join listen-only, or allow access in System Settings.',
  microphoneDeniedPhone: 'Microphone access is off. You can join listen-only, or allow access in Settings.',
  cameraDeniedDesktop: 'Camera access is off. Allow access in System Settings to turn on video.',
  cameraDeniedPhone: 'Camera access is off. Allow access in Settings to turn on video.',
  screenRecordingDeniedDesktop: 'Screen recording access is off. Allow access in System Settings, then try again.',
  assistantMicActive: 'Your microphone is busy with a recording. Finish it, then try again.',
  // Error, Security & End States (§5.1)
  encryptionError: "This call can't be secured.",
  removedFromCall: "You're no longer in this call.",
  tokenRefused: "You can't join this call.",
  serviceUnavailable: 'Calls are temporarily unavailable.',
  turnOnFailedConflict: "Couldn't turn on calls. Try again.",
  turnOnFailedRestricted: 'Calls are restricted in this chat.',
  sfuUnreachable: "Can't reach the call service.",
  quotaExhausted: 'Calls are temporarily unavailable.',
  callFull: 'This call is full.',
  connectTimedOut: 'Could not connect in time. Try again.',
  retry: 'Try again',
  dismiss: 'Close',
  endedHungUp: 'Call ended',
  endedDeclined: 'Call declined',
  endedNoAnswer: 'No answer',
  endedConnectionLost: 'Connection lost',
  endedSecureCallFailed: "This call can't be secured",
  // Timeline Items
  timelineVoiceCall: 'Voice call',
  timelineVideoCall: 'Video call',
  timelineCallDuration: 'Call · {duration}',
  timelineMissedVoiceCall: 'Missed voice call',
  timelineMissedVideoCall: 'Missed video call',
  timelineDeclinedCall: 'Call declined',
  timelineActiveCall: 'Call in progress'
}

const vi: CallCopy = {
  // Entry Controls & "Turn on calls"
  startVoiceCall: 'Gọi thoại',
  startVideoCall: 'Gọi video',
  joinCall: 'Tham gia',
  joinActiveCallBanner: 'Cuộc gọi đang diễn ra',
  joinActiveCallParticipants: '{count} người đang trong cuộc gọi',
  callsOffTitle: 'Cuộc gọi đang tắt trong đoạn chat này',
  turnOnCalls: 'Bật cuộc gọi',
  turningOnCalls: 'Đang bật cuộc gọi…',
  callsNotEnabledForAccount: 'Tài khoản của bạn chưa hỗ trợ cuộc gọi.',
  // Ringing, Connecting & Live Call Controls
  ringingOutVoice: 'Đang gọi thoại…',
  ringingOutVideo: 'Đang gọi video…',
  incomingVoiceCall: 'Cuộc gọi thoại đến',
  incomingVideoCall: 'Cuộc gọi video đến',
  incomingUnvalidatedNotification: 'Có cuộc gọi đến. Mở Atum để xem.',
  accept: 'Nghe máy',
  acceptVoiceOnly: 'Chỉ nghe tiếng',
  decline: 'Từ chối',
  cancel: 'Hủy',
  connecting: 'Đang kết nối…',
  reconnectingBanner: 'Đang kết nối lại cuộc gọi…',
  encryptedBadge: 'Đã mã hóa đầu cuối',
  waitingForKeys: 'Đang chờ khóa mã hóa…',
  mute: 'Tắt mic',
  unmute: 'Bật mic',
  cameraOn: 'Bật camera',
  cameraOff: 'Tắt camera',
  shareScreen: 'Chia sẻ màn hình',
  stopSharingScreen: 'Dừng chia sẻ',
  leaveCall: 'Rời cuộc gọi',
  hangUp: 'Kết thúc',
  expandCallView: 'Mở rộng cuộc gọi',
  minimizeCallView: 'Thu gọn cuộc gọi',
  returnToCall: 'Quay lại cuộc gọi',
  youLabel: 'Bạn',
  // Device Menus
  microphoneLabel: 'Micrô',
  cameraLabel: 'Camera',
  speakerLabel: 'Loa',
  systemDefaultDevice: 'Mặc định của hệ thống',
  noDeviceFound: 'Không tìm thấy thiết bị',
  // Permissions & Single-Mic Conflict (D4 / §5.1)
  openSystemSettings: 'Mở Cài đặt hệ thống',
  openPhoneSettings: 'Mở Cài đặt',
  microphoneDeniedDesktop: 'Chưa có quyền dùng micrô. Bạn vẫn có thể nghe, hoặc bật quyền trong Cài đặt hệ thống.',
  microphoneDeniedPhone: 'Chưa có quyền dùng micrô. Bạn vẫn có thể nghe, hoặc bật quyền trong Cài đặt.',
  cameraDeniedDesktop: 'Chưa có quyền dùng camera. Bật quyền trong Cài đặt hệ thống để mở video.',
  cameraDeniedPhone: 'Chưa có quyền dùng camera. Bật quyền trong Cài đặt để mở video.',
  screenRecordingDeniedDesktop: 'Chưa có quyền chia sẻ màn hình. Bật quyền trong Cài đặt hệ thống rồi thử lại.',
  assistantMicActive: 'Micrô đang được dùng để ghi âm tin nhắn. Dừng ghi âm rồi thử lại.',
  // Error, Security & End States (§5.1)
  encryptionError: 'Không thể bảo mật cuộc gọi này.',
  removedFromCall: 'Bạn không còn trong cuộc gọi này.',
  tokenRefused: 'Bạn không thể tham gia cuộc gọi này.',
  serviceUnavailable: 'Cuộc gọi tạm thời không khả dụng.',
  turnOnFailedConflict: 'Chưa thể bật cuộc gọi. Thử lại nhé.',
  turnOnFailedRestricted: 'Cuộc gọi đang bị hạn chế trong đoạn chat này.',
  sfuUnreachable: 'Không thể kết nối tới dịch vụ cuộc gọi.',
  quotaExhausted: 'Cuộc gọi tạm thời không khả dụng.',
  callFull: 'Cuộc gọi này đã đủ người.',
  connectTimedOut: 'Kết nối quá lâu. Thử lại nhé.',
  retry: 'Thử lại',
  dismiss: 'Đóng',
  endedHungUp: 'Cuộc gọi đã kết thúc',
  endedDeclined: 'Cuộc gọi bị từ chối',
  endedNoAnswer: 'Không trả lời',
  endedConnectionLost: 'Mất kết nối',
  endedSecureCallFailed: 'Không thể bảo mật cuộc gọi này',
  // Timeline Items
  timelineVoiceCall: 'Cuộc gọi thoại',
  timelineVideoCall: 'Cuộc gọi video',
  timelineCallDuration: 'Cuộc gọi · {duration}',
  timelineMissedVoiceCall: 'Cuộc gọi thoại nhỡ',
  timelineMissedVideoCall: 'Cuộc gọi video nhỡ',
  timelineDeclinedCall: 'Đã từ chối cuộc gọi',
  timelineActiveCall: 'Cuộc gọi đang diễn ra'
}

const ja: CallCopy = {
  // Entry Controls & "Turn on calls"
  startVoiceCall: '音声通話',
  startVideoCall: 'ビデオ通話',
  joinCall: '参加',
  joinActiveCallBanner: '通話中',
  joinActiveCallParticipants: '{count}人が通話中',
  callsOffTitle: 'このチャットでは通話がオフです',
  turnOnCalls: '通話をオンにする',
  turningOnCalls: '通話をオンにしています…',
  callsNotEnabledForAccount: 'このアカウントではまだ通話を利用できません。',
  // Ringing, Connecting & Live Call Controls
  ringingOutVoice: '発信中…',
  ringingOutVideo: 'ビデオ発信中…',
  incomingVoiceCall: '音声通話の着信',
  incomingVideoCall: 'ビデオ通話の着信',
  incomingUnvalidatedNotification: '着信があります。Atumを開いて確認してください。',
  accept: '応答',
  acceptVoiceOnly: '音声のみで応答',
  decline: '拒否',
  cancel: 'キャンセル',
  connecting: '接続中…',
  reconnectingBanner: '再接続中…',
  encryptedBadge: 'エンドツーエンド暗号化済み',
  waitingForKeys: '暗号化キーを待機中…',
  mute: 'ミュート',
  unmute: 'ミュート解除',
  cameraOn: 'カメラをオン',
  cameraOff: 'カメラをオフ',
  shareScreen: '画面を共有',
  stopSharingScreen: '共有を停止',
  leaveCall: '通話を終了',
  hangUp: '終了',
  expandCallView: '通話画面を拡大',
  minimizeCallView: '通話画面を縮小',
  returnToCall: '通話に戻る',
  youLabel: 'あなた',
  // Device Menus
  microphoneLabel: 'マイク',
  cameraLabel: 'カメラ',
  speakerLabel: 'スピーカー',
  systemDefaultDevice: 'システムデフォルト',
  noDeviceFound: 'デバイスが見つかりません',
  // Permissions & Single-Mic Conflict (D4 / §5.1)
  openSystemSettings: 'システム設定を開く',
  openPhoneSettings: '設定を開く',
  microphoneDeniedDesktop: 'マイクへのアクセスがオフです。聴くだけで参加するか、システム設定で許可してください。',
  microphoneDeniedPhone: 'マイクへのアクセスがオフです。聴くだけで参加するか、設定で許可してください。',
  cameraDeniedDesktop: 'カメラへのアクセスがオフです。ビデオを使うにはシステム設定で許可してください。',
  cameraDeniedPhone: 'カメラへのアクセスがオフです。ビデオを使うには設定で許可してください。',
  screenRecordingDeniedDesktop: '画面収録が許可されていません。システム設定で許可してからもう一度お試しください。',
  assistantMicActive: 'マイクは録音で使用中です。録音を終えてからもう一度お試しください。',
  // Error, Security & End States (§5.1)
  encryptionError: 'この通話を安全に保護できません。',
  removedFromCall: 'この通話に参加していません。',
  tokenRefused: 'この通話に参加できません。',
  serviceUnavailable: '通話は一時的に利用できません。',
  turnOnFailedConflict: '通話をオンにできませんでした。もう一度お試しください。',
  turnOnFailedRestricted: 'このチャットでは通話が制限されています。',
  sfuUnreachable: '通話サービスに接続できません。',
  quotaExhausted: '通話は一時的に利用できません。',
  callFull: 'この通話は満員です。',
  connectTimedOut: '接続がタイムアウトしました。もう一度お試しください。',
  retry: '再試行',
  dismiss: '閉じる',
  endedHungUp: '通話終了',
  endedDeclined: '通話が拒否されました',
  endedNoAnswer: '応答なし',
  endedConnectionLost: '接続が切れました',
  endedSecureCallFailed: 'この通話を安全に保護できません',
  // Timeline Items
  timelineVoiceCall: '音声通話',
  timelineVideoCall: 'ビデオ通話',
  timelineCallDuration: '通話 · {duration}',
  timelineMissedVoiceCall: '不在着信（音声）',
  timelineMissedVideoCall: '不在着信（ビデオ）',
  timelineDeclinedCall: '通話を拒否しました',
  timelineActiveCall: '通話中'
}

const zh: CallCopy = {
  // Entry Controls & "Turn on calls"
  startVoiceCall: '语音通话',
  startVideoCall: '视频通话',
  joinCall: '加入',
  joinActiveCallBanner: '通话进行中',
  joinActiveCallParticipants: '{count} 人在通话中',
  callsOffTitle: '此聊天未开启通话',
  turnOnCalls: '开启通话',
  turningOnCalls: '正在开启通话…',
  callsNotEnabledForAccount: '你的账号暂不支持通话。',
  // Ringing, Connecting & Live Call Controls
  ringingOutVoice: '正在呼叫…',
  ringingOutVideo: '正在视频呼叫…',
  incomingVoiceCall: '语音来电',
  incomingVideoCall: '视频来电',
  incomingUnvalidatedNotification: '有来电。打开 Atum 查看。',
  accept: '接听',
  acceptVoiceOnly: '仅语音接听',
  decline: '拒绝',
  cancel: '取消',
  connecting: '正在连接…',
  reconnectingBanner: '正在重新连接…',
  encryptedBadge: '端到端加密',
  waitingForKeys: '正在等待加密密钥…',
  mute: '静音',
  unmute: '取消静音',
  cameraOn: '开启摄像头',
  cameraOff: '关闭摄像头',
  shareScreen: '共享屏幕',
  stopSharingScreen: '停止共享',
  leaveCall: '离开通话',
  hangUp: '挂断',
  expandCallView: '展开通话',
  minimizeCallView: '收起通话',
  returnToCall: '返回通话',
  youLabel: '你',
  // Device Menus
  microphoneLabel: '麦克风',
  cameraLabel: '摄像头',
  speakerLabel: '扬声器',
  systemDefaultDevice: '系统默认',
  noDeviceFound: '未找到设备',
  // Permissions & Single-Mic Conflict (D4 / §5.1)
  openSystemSettings: '打开系统设置',
  openPhoneSettings: '打开设置',
  microphoneDeniedDesktop: '未开启麦克风权限。你可以仅收听加入，或在系统设置中允许访问。',
  microphoneDeniedPhone: '未开启麦克风权限。你可以仅收听加入，或在设置中允许访问。',
  cameraDeniedDesktop: '未开启摄像头权限。请在系统设置中允许访问以开启视频。',
  cameraDeniedPhone: '未开启摄像头权限。请在设置中允许访问以开启视频。',
  screenRecordingDeniedDesktop: '未开启屏幕录制权限。请在系统设置中允许访问后重试。',
  assistantMicActive: '麦克风正在录音。请先结束录音再试。',
  // Error, Security & End States (§5.1)
  encryptionError: '无法为此通话建立加密保护。',
  removedFromCall: '你已不在此通话中。',
  tokenRefused: '你无法加入此通话。',
  serviceUnavailable: '通话暂时不可用。',
  turnOnFailedConflict: '未能开启通话，请重试。',
  turnOnFailedRestricted: '此聊天已限制使用通话。',
  sfuUnreachable: '无法连接通话服务。',
  quotaExhausted: '通话暂时不可用。',
  callFull: '此通话人数已满。',
  connectTimedOut: '连接超时，请重试。',
  retry: '重试',
  dismiss: '关闭',
  endedHungUp: '通话已结束',
  endedDeclined: '通话已拒绝',
  endedNoAnswer: '无人接听',
  endedConnectionLost: '连接中断',
  endedSecureCallFailed: '无法为此通话建立加密保护',
  // Timeline Items
  timelineVoiceCall: '语音通话',
  timelineVideoCall: '视频通话',
  timelineCallDuration: '通话 · {duration}',
  timelineMissedVoiceCall: '未接语音通话',
  timelineMissedVideoCall: '未接视频通话',
  timelineDeclinedCall: '已拒绝通话',
  timelineActiveCall: '通话进行中'
}

const zhHant: CallCopy = {
  // Entry Controls & "Turn on calls"
  startVoiceCall: '語音通話',
  startVideoCall: '視訊通話',
  joinCall: '加入',
  joinActiveCallBanner: '通話進行中',
  joinActiveCallParticipants: '{count} 人在通話中',
  callsOffTitle: '此聊天尚未開啟通話',
  turnOnCalls: '開啟通話',
  turningOnCalls: '正在開啟通話…',
  callsNotEnabledForAccount: '你的帳號目前尚不支援通話。',
  // Ringing, Connecting & Live Call Controls
  ringingOutVoice: '正在撥號…',
  ringingOutVideo: '正在撥打視訊通話…',
  incomingVoiceCall: '語音來電',
  incomingVideoCall: '視訊來電',
  incomingUnvalidatedNotification: '有來電。請開啟 Atum 查看。',
  accept: '接聽',
  acceptVoiceOnly: '僅以語音接聽',
  decline: '拒絕',
  cancel: '取消',
  connecting: '正在連線…',
  reconnectingBanner: '正在重新連線…',
  encryptedBadge: '端對端加密',
  waitingForKeys: '正在等待加密金鑰…',
  mute: '靜音',
  unmute: '取消靜音',
  cameraOn: '開啟相機',
  cameraOff: '關閉相機',
  shareScreen: '分享螢幕',
  stopSharingScreen: '停止分享',
  leaveCall: '離開通話',
  hangUp: '掛斷',
  expandCallView: '展開通話',
  minimizeCallView: '收合通話',
  returnToCall: '返回通話',
  youLabel: '你',
  // Device Menus
  microphoneLabel: '麥克風',
  cameraLabel: '相機',
  speakerLabel: '揚聲器',
  systemDefaultDevice: '系統預設',
  noDeviceFound: '找不到裝置',
  // Permissions & Single-Mic Conflict (D4 / §5.1)
  openSystemSettings: '開啟系統設定',
  openPhoneSettings: '開啟設定',
  microphoneDeniedDesktop: '尚未開啟麥克風權限。你可以僅收聽加入，或在系統設定中允許存取。',
  microphoneDeniedPhone: '尚未開啟麥克風權限。你可以僅收聽加入，或在設定中允許存取。',
  cameraDeniedDesktop: '尚未開啟相機權限。請在系統設定中允許存取以開啟視訊。',
  cameraDeniedPhone: '尚未開啟相機權限。請在設定中允許存取以開啟視訊。',
  screenRecordingDeniedDesktop: '尚未開啟螢幕錄製權限。請在系統設定中允許存取後再試一次。',
  assistantMicActive: '麥克風正在錄音中。請先結束錄音後再試。',
  // Error, Security & End States (§5.1)
  encryptionError: '無法為此通話建立加密保護。',
  removedFromCall: '你已不在此通話中。',
  tokenRefused: '你無法加入此通話。',
  serviceUnavailable: '通話暫時無法使用。',
  turnOnFailedConflict: '無法開啟通話，請再試一次。',
  turnOnFailedRestricted: '此聊天已限制使用通話。',
  sfuUnreachable: '無法連線至通話服務。',
  quotaExhausted: '通話暫時無法使用。',
  callFull: '此通話人數已滿。',
  connectTimedOut: '連線逾時，請再試一次。',
  retry: '再試一次',
  dismiss: '關閉',
  endedHungUp: '通話已結束',
  endedDeclined: '通話已拒絕',
  endedNoAnswer: '無人接聽',
  endedConnectionLost: '連線中斷',
  endedSecureCallFailed: '無法為此通話建立加密保護',
  // Timeline Items
  timelineVoiceCall: '語音通話',
  timelineVideoCall: '視訊通話',
  timelineCallDuration: '通話 · {duration}',
  timelineMissedVoiceCall: '未接語音通話',
  timelineMissedVideoCall: '未接視訊通話',
  timelineDeclinedCall: '已拒絕通話',
  timelineActiveCall: '通話進行中'
}

const copies: Readonly<Record<Locale, CallCopy>> = { en, vi, ja, zh, 'zh-hant': zhHant }

export function callCopy(locale: string): CallCopy {
  return copies[locale as Locale] ?? en
}

export function useCallCopy(): CallCopy {
  return callCopy(useI18n().locale)
}

/** Fills `{name}` placeholders; a missing value leaves its placeholder visible rather than blank. */
export function formatCallCopy(template: string, values: Readonly<Record<string, string | number>>): string {
  return template.replace(/\{(\w+)\}/gu, (whole, name: string) => (name in values ? String(values[name]) : whole))
}

/** A call's length as `m:ss`, or `h:mm:ss` past an hour. Digits only, so every locale reads it. */
export function formatCallDuration(milliseconds: number): string {
  const total = Math.max(0, Math.floor(milliseconds / 1000))
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const seconds = String(total % 60).padStart(2, '0')

  return hours > 0 ? `${hours}:${String(minutes).padStart(2, '0')}:${seconds}` : `${minutes}:${seconds}`
}

/** The privacy panes a call's permission notices open: fixed macOS System Settings links. */
export const CALL_SYSTEM_SETTINGS_URLS = Object.freeze({
  microphone: 'x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone',
  camera: 'x-apple.systempreferences:com.apple.preference.security?Privacy_Camera',
  screen: 'x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture'
})

export type CallSettingsPane = keyof typeof CALL_SYSTEM_SETTINGS_URLS
