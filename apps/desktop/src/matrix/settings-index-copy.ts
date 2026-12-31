import { type Locale, useI18n } from '@/i18n'

import type { SettingsIndexGroup, SettingsSectionId } from './settings-index'

/**
 * The one Settings window's own words (plan 2026-11-27): the index, the breadcrumb, and the rows of the screen
 * sections. All five locales together, beside the sheet. The phone export keeps reading the older shared copy.
 */
export interface SettingsIndexCopy {
  title: string
  groups: Record<SettingsIndexGroup, string>
  sections: Record<SettingsSectionId, string>
  language: string
  appLanguage: string
  onThisMac: string
  mutedChats: string
  noMutedChats: string
  notificationPreferences: string
  assistants: string
  workPreferences: string
  workPages: { chat: string; appearance: string; keybindings: string; providers: string }
  /** Settings › Connections: the way into every provider this Mac supports, and what it says by Work's state. */
  connectionsProviders: string
  connectionsProvidersHelp: { ready: string; off: string; unavailable: string }
  /** "All Work preferences": Work's full, searchable page list. */
  moreWork: string
  moreWorkHelp: string
  workOff: string
  workOffHelp: string
  /** Settings › Work (S4): Work's on/off state, always shown, linking to its one switch in Devices & Macs. */
  workOnThisMac: string
  workOn: string
  workOnHelp: string
  /** Settings › Work (slice 4): Work's colors and text size follow App › Appearance; one link back to it. */
  workAppearance: string
  workAppearanceHelp: string
  /** The Work page's Back while a Work settings page is open from Settings (mockup st-11), and its accessible name. */
  workSettingsBack: string
  workSettingsBackAria: string
  /**
   * The host bar above Work's own pages (S2): "← {where Back goes}   Settings / Work / Work preferences". Back says the section it
   * returns to, or just "Back" when it returns to a thread or a screen.
   */
  workFrameBack: string
  workFrameBackAria(where: string): string
  workFrameWhere: string
  workAbsent: string
  companySettings: string
  companySections: { people: string; workspace: string; ai: string; billing: string }
  noTeamSpace: string
  openTeamSpace: string
  purchased: string
  /** Privacy & security › Reporting: usage counts and error details (moved from Help in slice 2). */
  reporting: string
  /** Devices & Macs › Permissions, and its one disclosure row (mockup st-05). */
  permissions: string
  macPermissions: string
  /** The one short link from the first chat's plan rows to Settings › Connections. */
  manageInSettings: string
  /** Settings › Team Space (slice 3): this member's role beside the company, and the memberships offered when none is open. */
  companyRoles: { owner: string; admin: string; member: string }
  yourTeamSpaces: string
  /** Settings › Drive (slice 3): the Google Drive source lives in Connections › Google; one link, one line. */
  googleDrive: string
  googleDriveHelp: string
  /** Settings › Advanced (slice 3, mockup st-16): the runtime pages always name the assistant they belong to. */
  toolsFor(name: string): string
  /** Settings › Work: the assistant's MCP servers, which live under Advanced. */
  workMcp: string
  workMcpHelp(name: string): string
}

const copies: Record<Locale, SettingsIndexCopy> = {
  en: {
    title: 'Settings',
    groups: { app: 'App', screens: 'Screens' },
    sections: {
      general: 'General',
      account: 'Account',
      appearance: 'Appearance',
      notifications: 'Notifications',
      connections: 'Connections',
      devices: 'Devices & Macs',
      privacy: 'Privacy & security',
      billing: 'Billing & Protons',
      help: 'Help',
      advanced: 'Advanced',
      chat: 'Chat',
      work: 'Work',
      teamSpace: 'Team Space',
      drive: 'Drive',
      store: 'Discover'
    },
    language: 'Language',
    appLanguage: 'App language',
    onThisMac: 'On this Mac',
    mutedChats: 'Muted chats',
    noMutedChats: 'No muted chats',
    notificationPreferences: 'Notification preferences',
    assistants: 'Assistants',
    workPreferences: 'Work preferences',
    workPages: { chat: 'Threads & composer', appearance: 'Appearance details', keybindings: 'Shortcuts', providers: 'Providers & models' },
    connectionsProviders: 'All AI providers & logins',
    connectionsProvidersHelp: {
      ready: 'Existing CLI logins and sign-in on this Mac.',
      off: 'Turn on Work in Devices & Macs first.',
      unavailable: 'Work couldn’t open just now.'
    },
    moreWork: 'All Work preferences',
    moreWorkHelp: 'Every Work page, with search.',
    workOff: 'Work is off on this Mac',
    workOffHelp: 'Turn on Work in Devices & Macs.',
    workOnThisMac: 'Work on this Mac',
    workOn: 'On',
    workOnHelp: 'Its switch is in Devices & Macs.',
    workAppearance: 'Colors and text size',
    workAppearanceHelp: 'Shared with Chat, in Appearance.',
    workSettingsBack: 'Work settings',
    workSettingsBackAria: 'Back to Work settings',
    workFrameBack: 'Back',
    workFrameBackAria: where => `Back to ${where}`,
    workFrameWhere: 'You are in',
    workAbsent: 'Work isn’t on this Mac',
    companySettings: 'Company settings',
    companySections: { people: 'People', workspace: 'Workspace', ai: 'AI', billing: 'Billing' },
    noTeamSpace: 'No team space yet',
    openTeamSpace: 'Open Team Space',
    purchased: 'Purchased items',
    reporting: 'Reporting',
    permissions: 'Permissions',
    macPermissions: 'macOS permissions',
    manageInSettings: 'Manage in Settings',
    companyRoles: { owner: 'Owner', admin: 'Admin', member: 'Member' },
    yourTeamSpaces: 'Your team spaces',
    googleDrive: 'Google Drive',
    googleDriveHelp: 'Your Google files, in Connections.',
    toolsFor: name => `${name}’s pages`,
    workMcp: 'MCP servers',
    workMcpHelp: name => `Outside tools ${name} can use in Work.`
  },
  vi: {
    title: 'Cài đặt',
    groups: { app: 'Ứng dụng', screens: 'Màn hình' },
    sections: {
      general: 'Chung',
      account: 'Tài khoản',
      appearance: 'Giao diện',
      notifications: 'Thông báo',
      connections: 'Kết nối',
      devices: 'Thiết bị & Mac',
      privacy: 'Riêng tư & bảo mật',
      billing: 'Thanh toán & Proton',
      help: 'Trợ giúp',
      advanced: 'Nâng cao',
      chat: 'Trò chuyện',
      work: 'Work',
      teamSpace: 'Không gian nhóm',
      drive: 'Drive',
      store: 'Khám phá'
    },
    language: 'Ngôn ngữ',
    appLanguage: 'Ngôn ngữ ứng dụng',
    onThisMac: 'Trên máy Mac này',
    mutedChats: 'Cuộc trò chuyện đã tắt tiếng',
    noMutedChats: 'Không có cuộc trò chuyện nào bị tắt tiếng',
    notificationPreferences: 'Tùy chọn thông báo',
    assistants: 'Trợ lý',
    workPreferences: 'Tùy chọn Work',
    workPages: { chat: 'Luồng & khung soạn', appearance: 'Chi tiết giao diện', keybindings: 'Phím tắt', providers: 'Nhà cung cấp & mô hình' },
    connectionsProviders: 'Tất cả nhà cung cấp & đăng nhập AI',
    connectionsProvidersHelp: {
      ready: 'Đăng nhập CLI có sẵn và đăng nhập mới trên máy Mac này.',
      off: 'Hãy bật Work trong Thiết bị & Mac trước.',
      unavailable: 'Chưa mở được Work lúc này.'
    },
    moreWork: 'Tất cả tùy chọn Work',
    moreWorkHelp: 'Mọi trang của Work, có tìm kiếm.',
    workOff: 'Work đang tắt trên máy Mac này',
    workOffHelp: 'Bật Work trong Thiết bị & Mac.',
    workOnThisMac: 'Work trên máy Mac này',
    workOn: 'Bật',
    workOnHelp: 'Công tắc nằm trong Thiết bị & Mac.',
    workAppearance: 'Màu sắc và cỡ chữ',
    workAppearanceHelp: 'Dùng chung với Chat, trong Giao diện.',
    workSettingsBack: 'Cài đặt Work',
    workSettingsBackAria: 'Quay lại Cài đặt Work',
    workFrameBack: 'Quay lại',
    workFrameBackAria: where => `Quay lại ${where}`,
    workFrameWhere: 'Bạn đang ở',
    workAbsent: 'Máy Mac này chưa có Work',
    companySettings: 'Cài đặt công ty',
    companySections: { people: 'Thành viên', workspace: 'Không gian làm việc', ai: 'AI', billing: 'Thanh toán' },
    noTeamSpace: 'Chưa có không gian nhóm',
    openTeamSpace: 'Mở Không gian nhóm',
    purchased: 'Mục đã mua',
    reporting: 'Báo cáo',
    permissions: 'Quyền',
    macPermissions: 'Quyền macOS',
    manageInSettings: 'Quản lý trong Cài đặt',
    companyRoles: { owner: 'Chủ sở hữu', admin: 'Quản trị viên', member: 'Thành viên' },
    yourTeamSpaces: 'Không gian nhóm của bạn',
    googleDrive: 'Google Drive',
    googleDriveHelp: 'Tệp Google của bạn, trong Kết nối.',
    toolsFor: name => `Các trang của ${name}`,
    workMcp: 'Máy chủ MCP',
    workMcpHelp: name => `Công cụ bên ngoài ${name} dùng được trong Work.`
  },
  ja: {
    title: '設定',
    groups: { app: 'アプリ', screens: '画面' },
    sections: {
      general: '一般',
      account: 'アカウント',
      appearance: '外観',
      notifications: '通知',
      connections: '接続',
      devices: 'デバイスと Mac',
      privacy: 'プライバシーと安全',
      billing: '支払いと Proton',
      help: 'ヘルプ',
      advanced: '詳細',
      chat: 'チャット',
      work: 'Work',
      teamSpace: 'チームスペース',
      drive: 'Drive',
      store: '見つける'
    },
    language: '言語',
    appLanguage: 'アプリの言語',
    onThisMac: 'この Mac',
    mutedChats: 'ミュート中のチャット',
    noMutedChats: 'ミュート中のチャットはありません',
    notificationPreferences: '通知の設定',
    assistants: 'アシスタント',
    workPreferences: 'Work の環境設定',
    workPages: { chat: 'スレッドと入力欄', appearance: '外観の詳細', keybindings: 'ショートカット', providers: 'プロバイダとモデル' },
    connectionsProviders: 'すべての AI プロバイダとログイン',
    connectionsProvidersHelp: {
      ready: 'この Mac にある CLI ログインと、新しいサインイン。',
      off: '先に「デバイスと Mac」で Work をオンにしてください。',
      unavailable: '現在 Work を開けません。'
    },
    moreWork: 'Work の環境設定をすべて表示',
    moreWorkHelp: 'Work のすべてのページを検索付きで開きます。',
    workOff: 'この Mac では Work がオフです',
    workOffHelp: '「デバイスと Mac」で Work をオンにできます。',
    workOnThisMac: 'この Mac の Work',
    workOn: 'オン',
    workOnHelp: 'スイッチは「デバイスと Mac」にあります。',
    workAppearance: '色と文字サイズ',
    workAppearanceHelp: 'チャットと共通です。「外観」で変更できます。',
    workSettingsBack: 'Work の設定',
    workSettingsBackAria: 'Work の設定に戻る',
    workFrameBack: '戻る',
    workFrameBackAria: where => `${where}に戻る`,
    workFrameWhere: '現在の場所',
    workAbsent: 'この Mac には Work がありません',
    companySettings: '会社の設定',
    companySections: { people: 'メンバー', workspace: 'ワークスペース', ai: 'AI', billing: '支払い' },
    noTeamSpace: 'チームスペースはまだありません',
    openTeamSpace: 'チームスペースを開く',
    purchased: '購入済み',
    reporting: 'レポート',
    permissions: 'アクセス権',
    macPermissions: 'macOS のアクセス権',
    manageInSettings: '設定で管理',
    companyRoles: { owner: 'オーナー', admin: '管理者', member: 'メンバー' },
    yourTeamSpaces: 'あなたのチームスペース',
    googleDrive: 'Google ドライブ',
    googleDriveHelp: 'Google のファイルは「接続」にあります。',
    toolsFor: name => `${name} のページ`,
    workMcp: 'MCP サーバー',
    workMcpHelp: name => `${name} が Work で使える外部ツール。`
  },
  zh: {
    title: '设置',
    groups: { app: '应用', screens: '页面' },
    sections: {
      general: '通用',
      account: '账户',
      appearance: '外观',
      notifications: '通知',
      connections: '连接',
      devices: '设备与 Mac',
      privacy: '隐私与安全',
      billing: '账单与 Proton',
      help: '帮助',
      advanced: '高级',
      chat: '聊天',
      work: 'Work',
      teamSpace: '团队空间',
      drive: 'Drive',
      store: '发现'
    },
    language: '语言',
    appLanguage: '应用语言',
    onThisMac: '在这台 Mac 上',
    mutedChats: '已静音的聊天',
    noMutedChats: '没有已静音的聊天',
    notificationPreferences: '通知偏好',
    assistants: '助手',
    workPreferences: 'Work 偏好',
    workPages: { chat: '线程与输入框', appearance: '外观细节', keybindings: '快捷键', providers: '提供方与模型' },
    connectionsProviders: '所有 AI 提供方与登录',
    connectionsProvidersHelp: {
      ready: '这台 Mac 上已有的 CLI 登录和新登录。',
      off: '请先在“设备与 Mac”中开启 Work。',
      unavailable: '暂时无法打开 Work。'
    },
    moreWork: '全部 Work 偏好',
    moreWorkHelp: 'Work 的所有页面，可搜索。',
    workOff: '这台 Mac 上的 Work 已关闭',
    workOffHelp: '在“设备与 Mac”中开启 Work。',
    workOnThisMac: '这台 Mac 上的 Work',
    workOn: '已开启',
    workOnHelp: '开关位于“设备与 Mac”。',
    workAppearance: '颜色和文字大小',
    workAppearanceHelp: '与聊天共用，可在“外观”中更改。',
    workSettingsBack: 'Work 设置',
    workSettingsBackAria: '返回 Work 设置',
    workFrameBack: '返回',
    workFrameBackAria: where => `返回${where}`,
    workFrameWhere: '当前位置',
    workAbsent: '这台 Mac 上没有 Work',
    companySettings: '公司设置',
    companySections: { people: '成员', workspace: '工作区', ai: 'AI', billing: '账单' },
    noTeamSpace: '还没有团队空间',
    openTeamSpace: '打开团队空间',
    purchased: '已购项目',
    reporting: '报告',
    permissions: '权限',
    macPermissions: 'macOS 权限',
    manageInSettings: '在设置中管理',
    companyRoles: { owner: '所有者', admin: '管理员', member: '成员' },
    yourTeamSpaces: '你的团队空间',
    googleDrive: 'Google 云端硬盘',
    googleDriveHelp: '你的 Google 文件，在“连接”中。',
    toolsFor: name => `${name} 的页面`,
    workMcp: 'MCP 服务器',
    workMcpHelp: name => `${name} 在 Work 中可用的外部工具。`
  },
  'zh-hant': {
    title: '設定',
    groups: { app: '應用程式', screens: '頁面' },
    sections: {
      general: '一般',
      account: '帳戶',
      appearance: '外觀',
      notifications: '通知',
      connections: '連接',
      devices: '裝置與 Mac',
      privacy: '隱私與安全',
      billing: '帳單與 Proton',
      help: '說明',
      advanced: '進階',
      chat: '聊天',
      work: 'Work',
      teamSpace: '團隊空間',
      drive: 'Drive',
      store: '探索'
    },
    language: '語言',
    appLanguage: '應用程式語言',
    onThisMac: '在這台 Mac 上',
    mutedChats: '已靜音的聊天',
    noMutedChats: '沒有已靜音的聊天',
    notificationPreferences: '通知偏好',
    assistants: '助理',
    workPreferences: 'Work 偏好',
    workPages: { chat: '討論串與輸入框', appearance: '外觀細節', keybindings: '快速鍵', providers: '供應商與模型' },
    connectionsProviders: '所有 AI 供應商與登入',
    connectionsProvidersHelp: {
      ready: '這台 Mac 上已有的 CLI 登入和新登入。',
      off: '請先在「裝置與 Mac」中開啟 Work。',
      unavailable: '暫時無法開啟 Work。'
    },
    moreWork: '全部 Work 偏好',
    moreWorkHelp: 'Work 的所有頁面，可搜尋。',
    workOff: '這台 Mac 上的 Work 已關閉',
    workOffHelp: '在「裝置與 Mac」中開啟 Work。',
    workOnThisMac: '這台 Mac 上的 Work',
    workOn: '已開啟',
    workOnHelp: '開關位於「裝置與 Mac」。',
    workAppearance: '顏色與文字大小',
    workAppearanceHelp: '與聊天共用，可在「外觀」中更改。',
    workSettingsBack: 'Work 設定',
    workSettingsBackAria: '返回 Work 設定',
    workFrameBack: '返回',
    workFrameBackAria: where => `返回${where}`,
    workFrameWhere: '目前位置',
    workAbsent: '這台 Mac 上沒有 Work',
    companySettings: '公司設定',
    companySections: { people: '成員', workspace: '工作區', ai: 'AI', billing: '帳單' },
    noTeamSpace: '還沒有團隊空間',
    openTeamSpace: '開啟團隊空間',
    purchased: '已購項目',
    reporting: '報告',
    permissions: '權限',
    macPermissions: 'macOS 權限',
    manageInSettings: '在設定中管理',
    companyRoles: { owner: '擁有者', admin: '管理員', member: '成員' },
    yourTeamSpaces: '你的團隊空間',
    googleDrive: 'Google 雲端硬碟',
    googleDriveHelp: '你的 Google 檔案，在「連接」中。',
    toolsFor: name => `${name} 的頁面`,
    workMcp: 'MCP 伺服器',
    workMcpHelp: name => `${name} 在 Work 中可用的外部工具。`
  }
}

export function settingsIndexCopy(locale: Locale): SettingsIndexCopy {
  return copies[locale] ?? copies.en
}

export function useSettingsIndexCopy(): SettingsIndexCopy {
  return settingsIndexCopy(useI18n().locale)
}
