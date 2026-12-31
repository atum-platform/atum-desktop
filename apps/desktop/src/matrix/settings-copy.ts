import { type Locale, useI18n } from '@/i18n'

import { type MatrixSettingsRevampCopy, matrixSettingsRevampCopy } from '../../shared/matrix-settings-revamp-copy'

/**
 * Settings' own words (DESIGN.md › Settings): the small labels that group the panes in
 * the sheet's navigation, the section titles inside a pane, and the label of the (?) that
 * holds a longer explanation. Kept beside the sheet (all five locales together) rather
 * than in the shared catalogs.
 */
interface MatrixSettingsLegacyCopy {
  /**
   * Promoted to the phone export (phone-export-keys.json), which still reads them; the desktop
   * no longer draws them. Keep their values until the phone's Settings follows the 2026-10-25
   * reorganisation .
   */
  navAccount: string
  navApp: string
  startup: string
  troubleshooting: string
  /** Settings › General. */
  display: string
  notifications: string
  /** Settings › Help: the software update, then sharing and feedback. */
  updates: string
  improve: string
  /** Settings › Privacy & security: the recovery key's section. */
  encryptedMessages: string
  /** The (?) beside a row or section whose explanation is longer than one line. */
  moreInfo: string
  /** Settings › This Mac › Technical details: the account check, as a row. */
  atumAccount: string
  atumAccountHelp: string
  /** That row's button; its accessible name stays the whole act ("Check your Atum account"). */
  check: string
}

/** Settings › Advanced › Subscriptions: account-wide plans and one compact sign-in. */
interface MatrixSettingsSubscriptionsCopy {
  opencodeHelp: string
  connected: string
  accountWide: string
  /** The status itself could not be read. */
  statusUnavailable: string
  tryAgain: string
  reconnect: string
  disconnect: string
  cancel: string
  keyLabel: string
  keyPlaceholder: string
  /** Under the key field: where the key goes, and whose plan pays. */
  keyHelp: string
  /** The key was refused, or could not be checked. */
  keyFailed: string
  save: string
  failed: string
  working: string
}

export interface MatrixSettingsCopy extends MatrixSettingsRevampCopy, MatrixSettingsLegacyCopy, MatrixSettingsSubscriptionsCopy {}

const copy: Record<Locale, MatrixSettingsLegacyCopy & MatrixSettingsSubscriptionsCopy> = {
  en: {
    display: 'Look',
    notifications: 'Notifications',
    navAccount: 'Account',
    navApp: 'Atum',
    startup: 'Startup and updates',
    troubleshooting: 'Troubleshooting',
    updates: 'Updates',
    improve: 'Help improve Atum',
    encryptedMessages: 'Encrypted messages',
    moreInfo: 'More info',
    atumAccount: 'Atum account',
    atumAccountHelp: 'Your browser may open to confirm it’s you.',
    check: 'Check',
    opencodeHelp: 'Use your OpenCode Go plan with all your assistants.',
    connected: 'Connected',
    accountWide: 'Used by all your assistants',
    statusUnavailable: 'Couldn’t check your subscription.',
    tryAgain: 'Try again',
    reconnect: 'Reconnect',
    disconnect: 'Disconnect',
    cancel: 'Cancel',
    keyLabel: 'OpenCode Go key',
    keyPlaceholder: 'Paste your key',
    keyHelp: 'Saved encrypted in Atum — never paste API keys into chat. Uses your OpenCode Go plan, not Protons.',
    keyFailed: 'Couldn’t connect. Check the key and try again.',
    save: 'Save',
    failed: 'Couldn’t connect. Try again.',
    working: 'Working…',
  },
  vi: {
    display: 'Giao diện',
    notifications: 'Thông báo',
    navAccount: 'Tài khoản',
    navApp: 'Atum',
    startup: 'Khởi động và cập nhật',
    troubleshooting: 'Khắc phục sự cố',
    updates: 'Cập nhật',
    improve: 'Giúp cải thiện Atum',
    encryptedMessages: 'Tin nhắn mã hóa',
    moreInfo: 'Thêm thông tin',
    atumAccount: 'Tài khoản Atum',
    atumAccountHelp: 'Trình duyệt có thể mở để xác nhận đó là bạn.',
    check: 'Kiểm tra',
    opencodeHelp: 'Dùng gói OpenCode Go với tất cả trợ lý của bạn.',
    connected: 'Đã kết nối',
    accountWide: 'Dùng cho mọi trợ lý của bạn',
    statusUnavailable: 'Chưa kiểm tra được gói đăng ký của bạn.',
    tryAgain: 'Thử lại',
    reconnect: 'Kết nối lại',
    disconnect: 'Ngắt kết nối',
    cancel: 'Hủy',
    keyLabel: 'Khóa OpenCode Go',
    keyPlaceholder: 'Dán khóa của bạn',
    keyHelp: 'Được lưu mã hóa trong Atum — không bao giờ dán khóa API vào khung chat. Dùng gói OpenCode Go của bạn, không tốn Proton.',
    keyFailed: 'Chưa kết nối được. Kiểm tra lại khóa rồi thử lại.',
    save: 'Lưu',
    failed: 'Chưa kết nối được. Bạn thử lại nhé.',
    working: 'Đang xử lý…',
  },
  ja: {
    display: '外観',
    notifications: '通知',
    navAccount: 'アカウント',
    navApp: 'Atum',
    startup: '起動とアップデート',
    troubleshooting: 'トラブルシューティング',
    updates: 'アップデート',
    improve: 'Atum の改善に協力',
    encryptedMessages: '暗号化されたメッセージ',
    moreInfo: '詳細',
    atumAccount: 'Atum アカウント',
    atumAccountHelp: '本人確認のためにブラウザが開くことがあります。',
    check: '確認',
    opencodeHelp: 'OpenCode Go のプランをすべてのアシスタントで使えます。',
    connected: '接続済み',
    accountWide: 'すべてのアシスタントで使えます',
    statusUnavailable: 'サブスクリプションを確認できませんでした。',
    tryAgain: 'もう一度',
    reconnect: '再接続',
    disconnect: '接続を解除',
    cancel: 'キャンセル',
    keyLabel: 'OpenCode Go キー',
    keyPlaceholder: 'キーを貼り付け',
    keyHelp: 'Atum に暗号化して保存します。API キーをチャットに貼り付けないでください。Proton ではなく、ご自身の OpenCode Go プランを使います。',
    keyFailed: '接続できませんでした。キーを確認して、もう一度お試しください。',
    save: '保存',
    failed: '接続できませんでした。もう一度お試しください。',
    working: '処理中…',
  },
  zh: {
    display: '外观',
    notifications: '通知',
    navAccount: '账户',
    navApp: 'Atum',
    startup: '启动与更新',
    troubleshooting: '故障排除',
    updates: '更新',
    improve: '帮助改进 Atum',
    encryptedMessages: '加密消息',
    moreInfo: '更多信息',
    atumAccount: 'Atum 账户',
    atumAccountHelp: '浏览器可能会打开以确认是你本人。',
    check: '检查',
    opencodeHelp: '让你的所有助理使用 OpenCode Go 方案。',
    connected: '已连接',
    accountWide: '适用于你的所有助理',
    statusUnavailable: '无法检查你的订阅。',
    tryAgain: '重试',
    reconnect: '重新连接',
    disconnect: '断开连接',
    cancel: '取消',
    keyLabel: 'OpenCode Go 密钥',
    keyPlaceholder: '粘贴你的密钥',
    keyHelp: '以加密方式保存在 Atum 中。切勿将 API 密钥粘贴到聊天中。使用你的 OpenCode Go 方案，不消耗 Proton。',
    keyFailed: '无法连接。请检查密钥后重试。',
    save: '保存',
    failed: '无法连接。请重试。',
    working: '处理中…',
  },
  'zh-hant': {
    display: '外觀',
    notifications: '通知',
    navAccount: '帳戶',
    navApp: 'Atum',
    startup: '啟動與更新',
    troubleshooting: '疑難排解',
    updates: '更新',
    improve: '協助改善 Atum',
    encryptedMessages: '加密訊息',
    moreInfo: '更多資訊',
    atumAccount: 'Atum 帳號',
    atumAccountHelp: '瀏覽器可能會開啟以確認是你本人。',
    check: '檢查',
    opencodeHelp: '讓你的所有助理使用 OpenCode Go 方案。',
    connected: '已連接',
    accountWide: '適用於你的所有助理',
    statusUnavailable: '無法檢查你的訂閱。',
    tryAgain: '重試',
    reconnect: '重新連接',
    disconnect: '中斷連接',
    cancel: '取消',
    keyLabel: 'OpenCode Go 金鑰',
    keyPlaceholder: '貼上你的金鑰',
    keyHelp: '以加密方式儲存在 Atum 中。切勿將 API 金鑰貼到聊天中。使用你的 OpenCode Go 方案，不消耗 Proton。',
    keyFailed: '無法連線。請檢查金鑰後重試。',
    save: '儲存',
    failed: '無法連接。請重試。',
    working: '處理中…',
  }
}

export function matrixSettingsCopy(locale: Locale): MatrixSettingsCopy {
  return { ...matrixSettingsRevampCopy(locale), ...(copy[locale] ?? copy.en) }
}

export function useMatrixSettingsCopy(): MatrixSettingsCopy {
  const { locale } = useI18n()

  return matrixSettingsCopy(locale)
}
