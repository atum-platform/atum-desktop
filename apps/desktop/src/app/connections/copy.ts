import type { Locale } from '@/i18n'

import type { AccountPlan } from '../../../shared/account-connections'

/** A plan's name is the maker's product name in every language. */
export const ACCOUNT_PLAN_NAMES: Record<AccountPlan, string> = {
  codex: 'ChatGPT',
  claude: 'Claude',
  antigravity: 'Antigravity'
}

const MAKERS: Record<AccountPlan, string> = { codex: 'OpenAI', claude: 'Anthropic', antigravity: 'Google' }

export interface ConnectionsWords {
  /** Settings › Connections section titles. */
  subscriptions: string
  /** Settings › Connections' first heading (mockup st-03). */
  aiPlans: string
  dataAndTools: string
  /** One row's one line. */
  onMacs(names: string): string
  lastSeen(names: string): string
  notConnected: string
  inCloud: string
  needsAttention: string
  thisMac: string
  connect: string
  manage: string
  ownerChats: { title: string; line: string }
  homeTools: { line: string }
  /** The connect sheet: Ask, then the Work title band's Finish / Done. */
  sheet: {
    title(plan: AccountPlan): string
    /** The same sheet for a plan whose sign-in expired. */
    reconnectTitle(plan: AccountPlan): string
    line(plan: AccountPlan): string
    /** Q1: the one account-level sentence that is the consent (every plan, Mac and routine). No checkbox. */
    consent: string
    continue: string
    notNow: string
    /** A device without Work (no T3 here) cannot hold the login. */
    needsMac: string
    close: string
  }
  progress: {
    signingIn(plan: AccountPlan): string
    done(plan: AccountPlan): string
    failed(plan: AccountPlan): string
    tryAgain: string
  }
  picker: {
    use(plan: AccountPlan): string
    /** A connected plan cloud assistants cannot reach yet: its models are greyed with this one line. */
    inWork: string
    openWork: string
  }
  mac: { label: string; help: string; otherHelp: string }
  localPlans: {
    connectedOnThisMac: string
    freeRequestsLeftToday(count: number): string
    working: string
    openRouterFreeHelp: string
    installToUseInWork: string
    signInToUseInWork: string
    checkingAvailability: string
    signInWithGoogle: string
    signInWithGitHub: string
    settingUp: string
    installAndSignIn: string
    signIn: string
    signOut: string
    signOutFailed: string
    setupFailed: string
  }
}

const en: ConnectionsWords = {
  subscriptions: 'Subscriptions',
  aiPlans: 'AI plans',
  dataAndTools: 'Apps & data',
  onMacs: names => `On ${names}`,
  lastSeen: names => `Last seen on ${names}`,
  notConnected: 'Not connected',
  inCloud: 'In the cloud',
  needsAttention: 'Sign in again',
  thisMac: 'this Mac',
  connect: 'Connect',
  manage: 'Manage',
  ownerChats: { title: 'Your chats', line: 'Every assistant knows your chats.' },
  homeTools: { line: 'Every assistant can use it.' },
  sheet: {
    title: plan => `Connect ${ACCOUNT_PLAN_NAMES[plan]}`,
    reconnectTitle: plan => `Sign in again with ${ACCOUNT_PLAN_NAMES[plan]}`,
    line: plan => `Sign in with ${MAKERS[plan]}. Atum never sees your login.`,
    consent: 'Once connected, your assistants can use your AI plans on all your Macs, including scheduled routines.',
    continue: 'Continue',
    notNow: 'Not now',
    needsMac: 'Open Atum on your Mac to connect.',
    close: 'Close'
  },
  progress: {
    signingIn: plan => `Finish signing in to ${ACCOUNT_PLAN_NAMES[plan]}`,
    done: plan => `${ACCOUNT_PLAN_NAMES[plan]} is connected`,
    failed: plan => `${ACCOUNT_PLAN_NAMES[plan]} isn’t connected yet`,
    tryAgain: 'Try again'
  },
  picker: {
    use: plan => `Use your ${ACCOUNT_PLAN_NAMES[plan]} plan`,
    inWork: 'Works in Work for now',
    openWork: 'Open Work'
  },
  mac: {
    label: 'Assistants can use this Mac',
    help: 'Your plans, files and terminal here.',
    otherHelp: 'Turn off on that Mac.'
  },
  localPlans: {
    connectedOnThisMac: 'Connected on this Mac',
    freeRequestsLeftToday: count => `${count} free ${count === 1 ? 'request' : 'requests'} left today`,
    working: 'Working on your connection…',
    openRouterFreeHelp: 'For a few chats a day. Use a workspace without upstream provider keys.',
    installToUseInWork: 'Install to use in Work',
    signInToUseInWork: 'Sign in to use in Work',
    checkingAvailability: 'Checking availability…',
    signInWithGoogle: 'Sign in with Google',
    signInWithGitHub: 'Sign in with GitHub',
    settingUp: 'Setting up…',
    installAndSignIn: 'Install & sign in',
    signIn: 'Sign in',
    signOut: 'Sign out',
    signOutFailed: 'Couldn’t sign out. Try again.',
    setupFailed: 'Setup didn’t finish. Try again.'
  }
}

const vi: ConnectionsWords = {
  subscriptions: 'Gói đăng ký',
  aiPlans: 'Gói AI',
  dataAndTools: 'Ứng dụng và dữ liệu',
  onMacs: names => `Trên ${names}`,
  lastSeen: names => `Lần cuối trên ${names}`,
  notConnected: 'Chưa kết nối',
  inCloud: 'Trên đám mây',
  needsAttention: 'Cần đăng nhập lại',
  thisMac: 'máy Mac này',
  connect: 'Kết nối',
  manage: 'Quản lý',
  ownerChats: { title: 'Cuộc trò chuyện của bạn', line: 'Mọi trợ lý đều biết các cuộc trò chuyện của bạn.' },
  homeTools: { line: 'Mọi trợ lý đều dùng được.' },
  sheet: {
    title: plan => `Kết nối ${ACCOUNT_PLAN_NAMES[plan]}`,
    reconnectTitle: plan => `Đăng nhập lại với ${ACCOUNT_PLAN_NAMES[plan]}`,
    line: plan => `Đăng nhập bằng ${MAKERS[plan]}. Atum không bao giờ thấy thông tin đăng nhập của bạn.`,
    consent: 'Sau khi kết nối, trợ lý của bạn dùng được các gói AI trên mọi máy Mac, kể cả tác vụ định kỳ.',
    continue: 'Tiếp tục',
    notNow: 'Để sau',
    needsMac: 'Mở Atum trên máy Mac để kết nối.',
    close: 'Đóng'
  },
  progress: {
    signingIn: plan => `Hoàn tất đăng nhập ${ACCOUNT_PLAN_NAMES[plan]}`,
    done: plan => `Đã kết nối ${ACCOUNT_PLAN_NAMES[plan]}`,
    failed: plan => `Chưa kết nối được ${ACCOUNT_PLAN_NAMES[plan]}`,
    tryAgain: 'Thử lại'
  },
  picker: {
    use: plan => `Dùng gói ${ACCOUNT_PLAN_NAMES[plan]} của bạn`,
    inWork: 'Hiện chỉ dùng trong Work',
    openWork: 'Mở Work'
  },
  mac: {
    label: 'Trợ lý có thể dùng máy Mac này',
    help: 'Các gói, tệp và terminal ở đây.',
    otherHelp: 'Tắt trên máy Mac đó.'
  },
  localPlans: {
    connectedOnThisMac: 'Đã kết nối trên máy Mac này',
    freeRequestsLeftToday: count => `Còn ${count} lượt miễn phí hôm nay`,
    working: 'Đang thiết lập kết nối…',
    openRouterFreeHelp: 'Dùng cho vài cuộc trò chuyện mỗi ngày. Không cần khóa nhà cung cấp riêng.',
    installToUseInWork: 'Cài đặt để dùng trong Work',
    signInToUseInWork: 'Đăng nhập để dùng trong Work',
    checkingAvailability: 'Đang kiểm tra trạng thái…',
    signInWithGoogle: 'Đăng nhập bằng Google',
    signInWithGitHub: 'Đăng nhập bằng GitHub',
    settingUp: 'Đang thiết lập…',
    installAndSignIn: 'Cài đặt & đăng nhập',
    signIn: 'Đăng nhập',
    signOut: 'Đăng xuất',
    signOutFailed: 'Không thể đăng xuất. Hãy thử lại.',
    setupFailed: 'Thiết lập chưa hoàn tất. Hãy thử lại.'
  }
}

const ja: ConnectionsWords = {
  subscriptions: 'サブスクリプション',
  aiPlans: 'AI プラン',
  dataAndTools: 'アプリとデータ',
  onMacs: names => `${names}で使用中`,
  lastSeen: names => `最後に確認した場所：${names}`,
  notConnected: '未接続',
  inCloud: 'クラウド上',
  needsAttention: '再サインインが必要です',
  thisMac: 'この Mac',
  connect: '接続',
  manage: '管理',
  ownerChats: { title: 'あなたのチャット', line: 'すべてのアシスタントがチャットを参照します。' },
  homeTools: { line: 'すべてのアシスタントが使えます。' },
  sheet: {
    title: plan => `${ACCOUNT_PLAN_NAMES[plan]}を接続`,
    reconnectTitle: plan => `${ACCOUNT_PLAN_NAMES[plan]} でサインインし直す`,
    line: plan => `${MAKERS[plan]}でサインインします。Atum にログイン情報は見えません。`,
    consent: '接続すると、アシスタントはすべての Mac で AI プランを使えます。定期ルーティンも含みます。',
    continue: '続ける',
    notNow: 'あとで',
    needsMac: '接続するには Mac で Atum を開いてください。',
    close: '閉じる'
  },
  progress: {
    signingIn: plan => `${ACCOUNT_PLAN_NAMES[plan]}へのサインインを完了してください`,
    done: plan => `${ACCOUNT_PLAN_NAMES[plan]}を接続しました`,
    failed: plan => `${ACCOUNT_PLAN_NAMES[plan]}はまだ接続されていません`,
    tryAgain: 'もう一度'
  },
  picker: {
    use: plan => `${ACCOUNT_PLAN_NAMES[plan]}プランを使う`,
    inWork: '現在は Work 内で利用できます',
    openWork: 'Work を開く'
  },
  mac: {
    label: 'アシスタントがこの Mac を使える',
    help: 'この Mac のプラン、ファイル、ターミナル。',
    otherHelp: 'その Mac でオフにしてください。'
  },
  localPlans: {
    connectedOnThisMac: 'この Mac で接続済み',
    freeRequestsLeftToday: count => `本日の無料リクエスト残り ${count} 回`,
    working: '接続を設定しています…',
    openRouterFreeHelp: '1 日数回のチャット向け。プロバイダーのキーなしでワークスペースを使えます。',
    installToUseInWork: 'インストールして Work で使用',
    signInToUseInWork: 'サインインして Work で使用',
    checkingAvailability: '利用状況を確認しています…',
    signInWithGoogle: 'Google でサインイン',
    signInWithGitHub: 'GitHub でサインイン',
    settingUp: '設定中…',
    installAndSignIn: 'インストールしてサインイン',
    signIn: 'サインイン',
    signOut: 'サインアウト',
    signOutFailed: 'サインアウトできませんでした。もう一度お試しください。',
    setupFailed: 'セットアップを完了できませんでした。もう一度お試しください。'
  }
}

const zh: ConnectionsWords = {
  subscriptions: '订阅',
  aiPlans: 'AI 方案',
  dataAndTools: '应用与数据',
  onMacs: names => `在 ${names} 上`,
  lastSeen: names => `上次在 ${names} 上检测到`,
  notConnected: '未连接',
  inCloud: '在云端',
  needsAttention: '请重新登录',
  thisMac: '这台 Mac',
  connect: '连接',
  manage: '管理',
  ownerChats: { title: '你的聊天', line: '所有助理都能了解你的聊天记录。' },
  homeTools: { line: '所有助理都可以使用。' },
  sheet: {
    title: plan => `连接 ${ACCOUNT_PLAN_NAMES[plan]}`,
    reconnectTitle: plan => `重新登录 ${ACCOUNT_PLAN_NAMES[plan]}`,
    line: plan => `使用 ${MAKERS[plan]} 登录。Atum 不会看到你的登录凭据。`,
    consent: '连接后，你的助理可以在你所有的 Mac 上使用你的 AI 方案，包括定时任务。',
    continue: '继续',
    notNow: '以后再说',
    needsMac: '请在 Mac 上打开 Atum 以连接。',
    close: '关闭'
  },
  progress: {
    signingIn: plan => `请完成 ${ACCOUNT_PLAN_NAMES[plan]} 登录`,
    done: plan => `已连接 ${ACCOUNT_PLAN_NAMES[plan]}`,
    failed: plan => `${ACCOUNT_PLAN_NAMES[plan]} 尚未连接`,
    tryAgain: '重试'
  },
  picker: {
    use: plan => `使用你的 ${ACCOUNT_PLAN_NAMES[plan]} 方案`,
    inWork: '目前仅在 Work 中可用',
    openWork: '打开 Work'
  },
  mac: {
    label: '助理可以使用这台 Mac',
    help: '这台 Mac 上的方案、文件和终端。',
    otherHelp: '请在那台 Mac 上关闭。'
  },
  localPlans: {
    connectedOnThisMac: '已在此 Mac 上连接',
    freeRequestsLeftToday: count => `今日剩余 ${count} 次免费请求`,
    working: '正在处理你的连接…',
    openRouterFreeHelp: '适合每天少量对话，无需上游服务商密钥即可使用工作区。',
    installToUseInWork: '安装后可在 Work 中使用',
    signInToUseInWork: '登录后可在 Work 中使用',
    checkingAvailability: '正在检查可用性…',
    signInWithGoogle: '使用 Google 登录',
    signInWithGitHub: '使用 GitHub 登录',
    settingUp: '正在设置…',
    installAndSignIn: '安装并登录',
    signIn: '登录',
    signOut: '退出登录',
    signOutFailed: '未能退出登录，请重试。',
    setupFailed: '设置未完成，请重试。'
  }
}

const zhHant: ConnectionsWords = {
  subscriptions: '訂閱',
  aiPlans: 'AI 方案',
  dataAndTools: '應用程式與資料',
  onMacs: names => `在 ${names} 上`,
  lastSeen: names => `上次在 ${names} 上偵測到`,
  notConnected: '未連線',
  inCloud: '在雲端',
  needsAttention: '請重新登入',
  thisMac: '這台 Mac',
  connect: '連線',
  manage: '管理',
  ownerChats: { title: '你的聊天', line: '所有助理都能了解你的聊天記錄。' },
  homeTools: { line: '所有助理都可以使用。' },
  sheet: {
    title: plan => `連線 ${ACCOUNT_PLAN_NAMES[plan]}`,
    reconnectTitle: plan => `重新登入 ${ACCOUNT_PLAN_NAMES[plan]}`,
    line: plan => `使用 ${MAKERS[plan]} 登入。Atum 不會看到你的登入憑證。`,
    consent: '連線後，你的助理可以在你所有的 Mac 上使用你的 AI 方案，包括定時任務。',
    continue: '繼續',
    notNow: '之後再說',
    needsMac: '請在 Mac 上開啟 Atum 以連線。',
    close: '關閉'
  },
  progress: {
    signingIn: plan => `請完成 ${ACCOUNT_PLAN_NAMES[plan]} 登入`,
    done: plan => `已連線 ${ACCOUNT_PLAN_NAMES[plan]}`,
    failed: plan => `${ACCOUNT_PLAN_NAMES[plan]} 尚未連線`,
    tryAgain: '重試'
  },
  picker: {
    use: plan => `使用你的 ${ACCOUNT_PLAN_NAMES[plan]} 方案`,
    inWork: '目前僅在 Work 中可用',
    openWork: '開啟 Work'
  },
  mac: {
    label: '助理可以使用這台 Mac',
    help: '這台 Mac 上的方案、檔案和終端機。',
    otherHelp: '請在那台 Mac 上關閉。'
  },
  localPlans: {
    connectedOnThisMac: '已在此 Mac 上連線',
    freeRequestsLeftToday: count => `今日剩餘 ${count} 次免費請求`,
    working: '正在處理你的連線…',
    openRouterFreeHelp: '適合每天少量對話，無需上游服務商金鑰即可使用工作區。',
    installToUseInWork: '安裝後可在 Work 中使用',
    signInToUseInWork: '登入後可在 Work 中使用',
    checkingAvailability: '正在檢查可用性…',
    signInWithGoogle: '使用 Google 登入',
    signInWithGitHub: '使用 GitHub 登入',
    settingUp: '正在設定…',
    installAndSignIn: '安裝並登入',
    signIn: '登入',
    signOut: '登出',
    signOutFailed: '未能登出，請重試。',
    setupFailed: '設定未完成，請重試。'
  }
}

export const CONNECTIONS_COPY: Record<Locale, ConnectionsWords> = { en, vi, ja, zh, 'zh-hant': zhHant }

export function connectionsCopy(locale: Locale): ConnectionsWords {
  return CONNECTIONS_COPY[locale] ?? en
}
