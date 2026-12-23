import type { CompanyOnboardingErrorCode } from '../../../shared/matrix-company-onboarding'

/**
 * Locked user-facing copy for REQ-TEAMSPACE-SIMPLE-BASE-01 Slice S4
 * (Desktop Create -> CoS DM Convergence).
 * Byte-for-byte mirror of `copy-lock-teamspace-s4-onboarding-neon-20261223.md`.
 * All strings are Unicode NFC normalized across all five Desktop Team Space locales.
 */
export interface CompanyOnboardingCopy {
  readonly preparingTitle: (botName: string) => string
  readonly preparingBody: (companyName: string) => string
  readonly greetingPendingTitle: (botName: string) => string
  readonly greetingPendingBody: string
  readonly verifyingRoomTitle: (botName: string) => string
  readonly verifyingRoomBody: string
  readonly sendGatedHint: string
  readonly failedTitle: (botName: string) => string
  readonly failedBody: (companyName: string) => string
  readonly retryAction: string
  readonly retryingLabel: string
  readonly openDefaultChannelAction: (channelLabel: string) => string
  readonly errorMessage: (code: CompanyOnboardingErrorCode | 'room_not_ready' | string | null | undefined) => string
}

type CompanyOnboardingErrorTable = Readonly<Record<string, string>> & { readonly fallback: string }

function makeErrorLookup(table: CompanyOnboardingErrorTable): CompanyOnboardingCopy['errorMessage'] {
  return code => (typeof code === 'string' && Object.hasOwn(table, code) ? table[code]! : table.fallback)
}

const enErrors: CompanyOnboardingErrorTable = {
  unauthenticated: 'Please sign in again to finish setting up this chat.',
  denied: 'You don’t have permission to finish setting up this chat right now.',
  rate_limited: 'Too many attempts. Wait a moment and try again.',
  conflict: 'Setup is still updating. Wait a moment and try again.',
  invalid: 'Setup couldn’t be completed right now. Try again.',
  unavailable: 'Atum is unreachable right now. Try again shortly.',
  room_not_ready: 'The private chat is still connecting. Try again in a moment.',
  fallback: 'Couldn’t finish setting up this chat right now. Try again.'
}

const viErrors: CompanyOnboardingErrorTable = {
  unauthenticated: 'Vui lòng đăng nhập lại để hoàn tất thiết lập cuộc trò chuyện này.',
  denied: 'Bạn hiện không có quyền hoàn tất thiết lập cuộc trò chuyện này.',
  rate_limited: 'Bạn thao tác quá nhanh. Chờ một lát rồi thử lại.',
  conflict: 'Thiết lập vẫn đang được cập nhật. Chờ một lát rồi thử lại.',
  invalid: 'Hiện chưa thể hoàn tất thiết lập. Vui lòng thử lại.',
  unavailable: 'Tạm thời không thể kết nối tới Atum. Vui lòng thử lại sau.',
  room_not_ready: 'Cuộc trò chuyện riêng vẫn đang kết nối. Vui lòng thử lại sau ít giây.',
  fallback: 'Chưa thể hoàn tất thiết lập cuộc trò chuyện lúc này. Vui lòng thử lại.'
}

const jaErrors: CompanyOnboardingErrorTable = {
  unauthenticated: 'このチャットのセットアップを完了するには、もう一度サインインしてください。',
  denied: '現在、このチャットのセットアップを完了する権限がありません。',
  rate_limited: '操作が多すぎます。少し待ってからもう一度お試しください。',
  conflict: 'セットアップを更新しています。少し待ってからもう一度お試しください。',
  invalid: '現在セットアップを完了できませんでした。もう一度お試しください。',
  unavailable: '現在 Atum に接続できません。しばらくしてからもう一度お試しください。',
  room_not_ready: 'プライベートチャットは接続中です。少し待ってからもう一度お試しください。',
  fallback: '現在このチャットのセットアップを完了できませんでした。もう一度お試しください。'
}

const zhErrors: CompanyOnboardingErrorTable = {
  unauthenticated: '请重新登录以完成此聊天的设置。',
  denied: '你当前没有权限完成此聊天的设置。',
  rate_limited: '操作过于频繁。请稍后再试。',
  conflict: '设置仍在更新中。请稍后再试。',
  invalid: '当前无法完成设置。请重试。',
  unavailable: '目前无法连接到 Atum。请稍后再试。',
  room_not_ready: '私聊仍在连接中。请稍后再试。',
  fallback: '暂时无法完成此聊天的设置。请重试。'
}

const zhHantErrors: CompanyOnboardingErrorTable = {
  unauthenticated: '請重新登入以完成此聊天的設定。',
  denied: '你目前沒有權限完成此聊天的設定。',
  rate_limited: '操作過於頻繁。請稍後再試。',
  conflict: '設定仍在更新中。請稍後再試。',
  invalid: '目前無法完成設定。請重試。',
  unavailable: '目前無法連線到 Atum。請稍後再試。',
  room_not_ready: '私聊仍在連線中。請稍後再試。',
  fallback: '暫時無法完成此聊天的設定。請重試。'
}

const copy: Readonly<Record<string, CompanyOnboardingCopy>> = {
  en: {
    preparingTitle: botName => `Setting up your chat with ${botName}…`,
    preparingBody: companyName =>
      `Getting ${companyName}’s assistant ready. You’ll be able to send messages as soon as the chat finishes connecting.`,
    greetingPendingTitle: botName => `${botName} is getting ready…`,
    greetingPendingBody: 'Finishing the welcome message. Your chat will open right away.',
    verifyingRoomTitle: botName => `Joining your chat with ${botName}…`,
    verifyingRoomBody: 'Confirming your private chat is ready before you send messages.',
    sendGatedHint: 'Sending will unlock once this chat finishes connecting.',
    failedTitle: botName => `Couldn’t finish setting up your chat with ${botName}`,
    failedBody: companyName =>
      `${companyName} was created. Retry setup to finish opening this chat without creating a duplicate company.`,
    retryAction: 'Retry setup',
    retryingLabel: 'Retrying setup…',
    openDefaultChannelAction: channelLabel => `Open #${channelLabel} instead`,
    errorMessage: makeErrorLookup(enErrors)
  },
  vi: {
    preparingTitle: botName => `Đang thiết lập cuộc trò chuyện với ${botName}…`,
    preparingBody: companyName =>
      `Đang chuẩn bị trợ lý cho ${companyName}. Bạn sẽ gửi được tin nhắn ngay khi cuộc trò chuyện kết nối xong.`,
    greetingPendingTitle: botName => `${botName} đang chuẩn bị…`,
    greetingPendingBody: 'Đang hoàn tất lời chào mở đầu. Cuộc trò chuyện sẽ mở ngay lập tức.',
    verifyingRoomTitle: botName => `Đang vào cuộc trò chuyện với ${botName}…`,
    verifyingRoomBody: 'Đang xác nhận cuộc trò chuyện riêng đã sẵn sàng trước khi bạn gửi tin nhắn.',
    sendGatedHint: 'Khung gửi tin nhắn sẽ mở ngay khi cuộc trò chuyện kết nối xong.',
    failedTitle: botName => `Chưa thể hoàn tất thiết lập cuộc trò chuyện với ${botName}`,
    failedBody: companyName =>
      `${companyName} đã được tạo. Thử lại thiết lập để mở cuộc trò chuyện này mà không tạo trùng công ty.`,
    retryAction: 'Thử lại thiết lập',
    retryingLabel: 'Đang thử lại thiết lập…',
    openDefaultChannelAction: channelLabel => `Mở #${channelLabel} trước`,
    errorMessage: makeErrorLookup(viErrors)
  },
  ja: {
    preparingTitle: botName => `${botName}とのチャットを準備しています…`,
    preparingBody: companyName =>
      `${companyName}のアシスタントを準備しています。接続が完了するとすぐにメッセージを送信できます。`,
    greetingPendingTitle: botName => `${botName}が準備しています…`,
    greetingPendingBody: '最初のメッセージを準備しています。チャットはまもなく開きます。',
    verifyingRoomTitle: botName => `${botName}とのチャットに参加しています…`,
    verifyingRoomBody: 'メッセージを送信する前に、プライベートチャットの準備が整っているか確認しています。',
    sendGatedHint: 'このチャットの接続が完了すると送信できるようになります。',
    failedTitle: botName => `${botName}とのチャットのセットアップを完了できませんでした`,
    failedBody: companyName =>
      `${companyName}はすでに作成されています。重複した会社を作らずに、セットアップを再試行してチャットを開けます。`,
    retryAction: 'セットアップを再試行',
    retryingLabel: 'セットアップを再試行中…',
    openDefaultChannelAction: channelLabel => `代わりに #${channelLabel} を開く`,
    errorMessage: makeErrorLookup(jaErrors)
  },
  zh: {
    preparingTitle: botName => `正在设置与 ${botName} 的聊天…`,
    preparingBody: companyName =>
      `正在为 ${companyName} 准备助手。聊天连接完成后即可发送消息。`,
    greetingPendingTitle: botName => `${botName} 正在准备中…`,
    greetingPendingBody: '正在完成欢迎消息，聊天马上就会打开。',
    verifyingRoomTitle: botName => `正在加入与 ${botName} 的聊天…`,
    verifyingRoomBody: '正在确认私聊已准备就绪，完成后即可发送消息。',
    sendGatedHint: '此聊天连接完成后即可发送消息。',
    failedTitle: botName => `未能完成与 ${botName} 的聊天设置`,
    failedBody: companyName =>
      `${companyName} 已创建。重试设置即可完成打开此聊天，不会重复创建公司。`,
    retryAction: '重试设置',
    retryingLabel: '正在重试设置…',
    openDefaultChannelAction: channelLabel => `先打开 #${channelLabel}`,
    errorMessage: makeErrorLookup(zhErrors)
  },
  'zh-hant': {
    preparingTitle: botName => `正在設定與 ${botName} 的聊天…`,
    preparingBody: companyName =>
      `正在為 ${companyName} 準備助手。聊天連線完成後即可傳送訊息。`,
    greetingPendingTitle: botName => `${botName} 正在準備中…`,
    greetingPendingBody: '正在完成歡迎訊息，聊天馬上就會開啟。',
    verifyingRoomTitle: botName => `正在加入與 ${botName} 的聊天…`,
    verifyingRoomBody: '正在確認私聊已準備就緒，完成後即可傳送訊息。',
    sendGatedHint: '此聊天連線完成後即可傳送訊息。',
    failedTitle: botName => `未能完成與 ${botName} 的聊天設定`,
    failedBody: companyName =>
      `${companyName} 已建立。重試設定即可完成開啟此聊天，不會重複建立公司。`,
    retryAction: '重試設定',
    retryingLabel: '正在重試設定…',
    openDefaultChannelAction: channelLabel => `先開啟 #${channelLabel}`,
    errorMessage: makeErrorLookup(zhHantErrors)
  }
}

export const COMPANY_ONBOARDING_COPY_LOCALES = ['en', 'vi', 'ja', 'zh', 'zh-hant'] as const

export function companyOnboardingCopy(locale: string): CompanyOnboardingCopy {
  const normalized = locale.trim().toLowerCase()

  return Object.hasOwn(copy, normalized) ? copy[normalized]! : copy.en!
}
