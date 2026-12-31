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
  /** Connected here, or signed in here before the account record catches up. */
  readyHere: string
  /** The maker's client is on this Mac but signed out, or is not here at all. */
  installedSignedOut: string
  notInstalled: string
  lastSeen(names: string): string
  notConnected: string
  inCloud: string
  needsAttention: string
  signInAgain: string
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
    /** Q1: whose plan pays, then the one account-level sentence that is the consent (every plan, Mac and routine). No checkbox. */
    consent(plan: AccountPlan): string
    continue: string
    notNow: string
    /** A device without Work (no T3 here) cannot hold the login. */
    needsMac: string
    close: string
    /** Work is here but switched off, or could not open: the sheet says so and opens its switch. */
    workOffTitle(plan: AccountPlan): string
    workOff: string
    workUnavailableTitle(plan: AccountPlan): string
    workUnavailable: string
    openDevices: string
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
    /** The client installed, but its sign-in did not finish. */
    partial: string
    /** Work explicitly reported that sign-in was cancelled. */
    cancelled: string
    /** Work requires an interactive step this row cannot complete on its own. */
    userActionRequired: string
    /** Disk space (`ENOSPC`) blocked installation or setup. */
    outOfSpace: string
    /** Work was off, stopped, unavailable, or the account changed. */
    unavailable: string
    /** Local plan availability could not be read from Work. */
    readFailed: string
  }
  /** Atum Free, on the owner's own OpenRouter account. */
  atumFree: {
    connectedHelp: string
    disconnectedHelp: string
    manageKey: string
    disconnect: string
    disconnectFailed: string
  }
}

const en: ConnectionsWords = {
  subscriptions: 'Subscriptions',
  aiPlans: 'AI plans',
  dataAndTools: 'Apps & data',
  onMacs: names => `On ${names} · no Protons used`,
  readyHere: 'Ready on this Mac · no Protons used',
  installedSignedOut: 'Installed on this Mac · sign in to connect',
  notInstalled: 'Not set up on this Mac yet',
  lastSeen: names => `Last seen on ${names}`,
  notConnected: 'Not connected',
  inCloud: 'In the cloud',
  needsAttention: 'Sign in again to keep using',
  signInAgain: 'Sign in again',
  thisMac: 'this Mac',
  connect: 'Connect',
  manage: 'Manage',
  ownerChats: { title: 'Your chats', line: 'Every assistant knows your chats.' },
  homeTools: { line: 'Every assistant can use it.' },
  sheet: {
    title: plan => `Connect ${ACCOUNT_PLAN_NAMES[plan]}`,
    reconnectTitle: plan => `Sign in again with ${ACCOUNT_PLAN_NAMES[plan]}`,
    line: plan => `Sign in directly with ${MAKERS[plan]} in your browser. Never paste passwords or keys into chat.`,
    consent: plan => `Uses your own ${ACCOUNT_PLAN_NAMES[plan]} plan (no Protons). Once connected, your assistants can use your AI plans on all your Macs, including scheduled routines.`,
    continue: 'Continue',
    notNow: 'Not now',
    needsMac: 'Open Atum on your Mac to connect.',
    close: 'Close',
    workOffTitle: plan => `Turn on Work to connect ${ACCOUNT_PLAN_NAMES[plan]}`,
    workOff: 'Work is off on this Mac. Turn it on in Devices & Macs, then try again.',
    workUnavailableTitle: plan => `Can’t connect ${ACCOUNT_PLAN_NAMES[plan]} right now`,
    workUnavailable: 'Work couldn’t open on this Mac. Check Devices & Macs or try again in a moment.',
    openDevices: 'Open Devices & Macs'
  },
  progress: {
    signingIn: plan => `Finish signing in to ${ACCOUNT_PLAN_NAMES[plan]} in your browser…`,
    done: plan => `${ACCOUNT_PLAN_NAMES[plan]} is connected`,
    failed: plan => `${ACCOUNT_PLAN_NAMES[plan]} wasn’t connected. Finish sign-in in your browser or try again.`,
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
    setupFailed: 'Setup didn’t finish. Try again.',
    partial: 'Installed, but sign-in didn’t finish. Sign in to continue.',
    cancelled: 'Sign-in was cancelled. Try again anytime.',
    userActionRequired: 'Needs another step in Work. Open All AI providers & logins to finish.',
    outOfSpace: 'Not enough disk space on this Mac. Free up space, then try again.',
    unavailable: 'Work isn’t available right now. Check Devices & Macs or try again.',
    readFailed: 'Couldn’t check this plan right now. Try again.'
  },
  atumFree: {
    connectedHelp: 'Uses your OpenRouter account (free models only, no Atum charge)',
    disconnectedHelp: 'Connect from an assistant’s model picker (free models only)',
    manageKey: 'Manage key in OpenRouter',
    disconnect: 'Disconnect OpenRouter',
    disconnectFailed: 'Couldn’t disconnect OpenRouter. Try again.'
  }
}

const vi: ConnectionsWords = {
  subscriptions: 'Gói đăng ký',
  aiPlans: 'Gói AI',
  dataAndTools: 'Ứng dụng và dữ liệu',
  onMacs: names => `Trên ${names} · không tốn Proton`,
  readyHere: 'Sẵn sàng trên máy Mac này · không tốn Proton',
  installedSignedOut: 'Đã cài trên máy Mac này · đăng nhập để kết nối',
  notInstalled: 'Chưa thiết lập trên máy Mac này',
  lastSeen: names => `Lần cuối trên ${names}`,
  notConnected: 'Chưa kết nối',
  inCloud: 'Trên đám mây',
  needsAttention: 'Cần đăng nhập lại để tiếp tục dùng',
  signInAgain: 'Đăng nhập lại',
  thisMac: 'máy Mac này',
  connect: 'Kết nối',
  manage: 'Quản lý',
  ownerChats: { title: 'Cuộc trò chuyện của bạn', line: 'Mọi trợ lý đều biết các cuộc trò chuyện của bạn.' },
  homeTools: { line: 'Mọi trợ lý đều dùng được.' },
  sheet: {
    title: plan => `Kết nối ${ACCOUNT_PLAN_NAMES[plan]}`,
    reconnectTitle: plan => `Đăng nhập lại với ${ACCOUNT_PLAN_NAMES[plan]}`,
    line: plan => `Đăng nhập trực tiếp với ${MAKERS[plan]} trên trình duyệt. Không bao giờ dán mật khẩu hay khóa vào khung chat.`,
    consent: plan => `Dùng chính gói ${ACCOUNT_PLAN_NAMES[plan]} của bạn (không tốn Proton). Sau khi kết nối, trợ lý dùng được các gói AI trên mọi máy Mac, kể cả tác vụ định kỳ.`,
    continue: 'Tiếp tục',
    notNow: 'Để sau',
    needsMac: 'Mở Atum trên máy Mac để kết nối.',
    close: 'Đóng',
    workOffTitle: plan => `Bật Work để kết nối ${ACCOUNT_PLAN_NAMES[plan]}`,
    workOff: 'Work đang tắt trên máy Mac này. Hãy bật trong Thiết bị & Mac rồi thử lại.',
    workUnavailableTitle: plan => `Hiện chưa kết nối được ${ACCOUNT_PLAN_NAMES[plan]}`,
    workUnavailable: 'Chưa mở được Work trên máy Mac này. Kiểm tra Thiết bị & Mac hoặc thử lại sau giây lát.',
    openDevices: 'Mở Thiết bị & Mac'
  },
  progress: {
    signingIn: plan => `Hoàn tất đăng nhập ${ACCOUNT_PLAN_NAMES[plan]} trên trình duyệt…`,
    done: plan => `Đã kết nối ${ACCOUNT_PLAN_NAMES[plan]}`,
    failed: plan => `Chưa kết nối được ${ACCOUNT_PLAN_NAMES[plan]}. Hãy hoàn tất đăng nhập trên trình duyệt hoặc thử lại.`,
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
    setupFailed: 'Thiết lập chưa hoàn tất. Hãy thử lại.',
    partial: 'Đã cài xong nhưng chưa đăng nhập. Hãy đăng nhập để tiếp tục.',
    cancelled: 'Đã hủy đăng nhập. Bạn có thể thử lại bất cứ lúc nào.',
    userActionRequired: 'Cần thêm một bước trong Work. Mở Tất cả nhà cung cấp & đăng nhập AI để hoàn tất.',
    outOfSpace: 'Máy Mac này không đủ dung lượng trống. Hãy giải phóng chỗ trống rồi thử lại.',
    unavailable: 'Work hiện chưa sẵn sàng. Kiểm tra Thiết bị & Mac hoặc thử lại.',
    readFailed: 'Chưa kiểm tra được gói này lúc này. Hãy thử lại.'
  },
  atumFree: {
    connectedHelp: 'Dùng tài khoản OpenRouter của bạn (chỉ mô hình miễn phí, Atum không thu phí)',
    disconnectedHelp: 'Kết nối từ mục chọn mô hình của trợ lý (chỉ mô hình miễn phí)',
    manageKey: 'Quản lý khóa trên OpenRouter',
    disconnect: 'Ngắt kết nối OpenRouter',
    disconnectFailed: 'Chưa ngắt kết nối OpenRouter được. Hãy thử lại.'
  }
}

const ja: ConnectionsWords = {
  subscriptions: 'サブスクリプション',
  aiPlans: 'AI プラン',
  dataAndTools: 'アプリとデータ',
  onMacs: names => `${names}で使用中・Proton は使いません`,
  readyHere: 'この Mac で準備完了・Proton は使いません',
  installedSignedOut: 'この Mac にインストール済み・サインインして接続',
  notInstalled: 'この Mac ではまだ設定されていません',
  lastSeen: names => `最後に確認した場所：${names}`,
  notConnected: '未接続',
  inCloud: 'クラウド上',
  needsAttention: '引き続き使うにはサインインし直してください',
  signInAgain: 'サインインし直す',
  thisMac: 'この Mac',
  connect: '接続',
  manage: '管理',
  ownerChats: { title: 'あなたのチャット', line: 'すべてのアシスタントがチャットを参照します。' },
  homeTools: { line: 'すべてのアシスタントが使えます。' },
  sheet: {
    title: plan => `${ACCOUNT_PLAN_NAMES[plan]}を接続`,
    reconnectTitle: plan => `${ACCOUNT_PLAN_NAMES[plan]}にサインインし直す`,
    line: plan => `ブラウザで${MAKERS[plan]}に直接サインインします。パスワードやキーをチャットに貼り付けないでください。`,
    consent: plan => `ご自身の${ACCOUNT_PLAN_NAMES[plan]}プランを使います（Proton は使いません）。接続すると、アシスタントはすべての Mac で AI プランを使えます。定期ルーティンも含みます。`,
    continue: '続ける',
    notNow: 'あとで',
    needsMac: '接続するには Mac で Atum を開いてください。',
    close: '閉じる',
    workOffTitle: plan => `${ACCOUNT_PLAN_NAMES[plan]}を接続するには Work をオンにしてください`,
    workOff: 'この Mac では Work がオフです。「デバイスと Mac」でオンにしてから、もう一度お試しください。',
    workUnavailableTitle: plan => `現在${ACCOUNT_PLAN_NAMES[plan]}を接続できません`,
    workUnavailable: 'この Mac で Work を開けませんでした。「デバイスと Mac」を確認するか、しばらくしてからもう一度お試しください。',
    openDevices: '「デバイスと Mac」を開く'
  },
  progress: {
    signingIn: plan => `ブラウザで${ACCOUNT_PLAN_NAMES[plan]}へのサインインを完了してください…`,
    done: plan => `${ACCOUNT_PLAN_NAMES[plan]}を接続しました`,
    failed: plan => `${ACCOUNT_PLAN_NAMES[plan]}を接続できませんでした。ブラウザでサインインを完了するか、もう一度お試しください。`,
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
    openRouterFreeHelp: '1 日数回のチャット向け。別のプロバイダのキーなしでワークスペースを使えます。',
    installToUseInWork: 'インストールして Work で使用',
    signInToUseInWork: 'サインインして Work で使用',
    checkingAvailability: '状態を確認しています…',
    signInWithGoogle: 'Google でサインイン',
    signInWithGitHub: 'GitHub でサインイン',
    settingUp: '設定中…',
    installAndSignIn: 'インストールしてサインイン',
    signIn: 'サインイン',
    signOut: 'サインアウト',
    signOutFailed: 'サインアウトできませんでした。もう一度お試しください。',
    setupFailed: 'セットアップを完了できませんでした。もう一度お試しください。',
    partial: 'インストールは完了しましたが、サインインが終わっていません。サインインして続けてください。',
    cancelled: 'サインインはキャンセルされました。いつでもやり直せます。',
    userActionRequired: 'Work での操作が必要です。「すべての AI プロバイダとログイン」を開いて完了してください。',
    outOfSpace: 'この Mac の空き容量が足りません。空き容量を増やしてから、もう一度お試しください。',
    unavailable: '現在 Work を利用できません。「デバイスと Mac」を確認するか、もう一度お試しください。',
    readFailed: 'このプランの状態を確認できませんでした。もう一度お試しください。'
  },
  atumFree: {
    connectedHelp: 'ご自身の OpenRouter アカウントを使います（無料モデルのみ、Atum の料金なし）',
    disconnectedHelp: 'アシスタントのモデル選択から接続できます（無料モデルのみ）',
    manageKey: 'OpenRouter でキーを管理',
    disconnect: 'OpenRouter の接続を解除',
    disconnectFailed: 'OpenRouter の接続を解除できませんでした。もう一度お試しください。'
  }
}

const zh: ConnectionsWords = {
  subscriptions: '订阅',
  aiPlans: 'AI 方案',
  dataAndTools: '应用与数据',
  onMacs: names => `在 ${names} 上 · 不消耗 Proton`,
  readyHere: '已在这台 Mac 上就绪 · 不消耗 Proton',
  installedSignedOut: '已安装在这台 Mac 上 · 登录即可连接',
  notInstalled: '尚未在这台 Mac 上设置',
  lastSeen: names => `上次在 ${names} 上检测到`,
  notConnected: '未连接',
  inCloud: '在云端',
  needsAttention: '请重新登录以继续使用',
  signInAgain: '重新登录',
  thisMac: '这台 Mac',
  connect: '连接',
  manage: '管理',
  ownerChats: { title: '你的聊天', line: '所有助理都能了解你的聊天记录。' },
  homeTools: { line: '所有助理都可以使用。' },
  sheet: {
    title: plan => `连接 ${ACCOUNT_PLAN_NAMES[plan]}`,
    reconnectTitle: plan => `重新登录 ${ACCOUNT_PLAN_NAMES[plan]}`,
    line: plan => `在浏览器中直接登录 ${MAKERS[plan]}。切勿将密码或密钥粘贴到聊天中。`,
    consent: plan => `使用你自己的 ${ACCOUNT_PLAN_NAMES[plan]} 方案（不消耗 Proton）。连接后，你的助理可以在你所有的 Mac 上使用你的 AI 方案，包括定时任务。`,
    continue: '继续',
    notNow: '以后再说',
    needsMac: '请在 Mac 上打开 Atum 以连接。',
    close: '关闭',
    workOffTitle: plan => `开启 Work 以连接 ${ACCOUNT_PLAN_NAMES[plan]}`,
    workOff: '这台 Mac 上的 Work 已关闭。请在“设备与 Mac”中开启，然后重试。',
    workUnavailableTitle: plan => `暂时无法连接 ${ACCOUNT_PLAN_NAMES[plan]}`,
    workUnavailable: '无法在这台 Mac 上打开 Work。请检查“设备与 Mac”，或稍后重试。',
    openDevices: '打开“设备与 Mac”'
  },
  progress: {
    signingIn: plan => `请在浏览器中完成 ${ACCOUNT_PLAN_NAMES[plan]} 登录…`,
    done: plan => `已连接 ${ACCOUNT_PLAN_NAMES[plan]}`,
    failed: plan => `${ACCOUNT_PLAN_NAMES[plan]} 未连接。请在浏览器中完成登录或重试。`,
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
    connectedOnThisMac: '已在这台 Mac 上连接',
    freeRequestsLeftToday: count => `今日剩余 ${count} 次免费请求`,
    working: '正在处理你的连接…',
    openRouterFreeHelp: '适合每天少量对话，无需额外提供方密钥即可使用工作区。',
    installToUseInWork: '安装后可在 Work 中使用',
    signInToUseInWork: '登录后可在 Work 中使用',
    checkingAvailability: '正在检查状态…',
    signInWithGoogle: '使用 Google 登录',
    signInWithGitHub: '使用 GitHub 登录',
    settingUp: '正在设置…',
    installAndSignIn: '安装并登录',
    signIn: '登录',
    signOut: '退出登录',
    signOutFailed: '未能退出登录，请重试。',
    setupFailed: '设置未完成，请重试。',
    partial: '已安装，但登录未完成。请登录以继续。',
    cancelled: '登录已取消，随时可以重试。',
    userActionRequired: '需要在 Work 中完成额外步骤。请打开“所有 AI 提供方与登录”继续。',
    outOfSpace: '这台 Mac 的磁盘空间不足。请释放空间后重试。',
    unavailable: 'Work 暂时不可用。请检查“设备与 Mac”或重试。',
    readFailed: '暂时无法检查此方案的状态，请重试。'
  },
  atumFree: {
    connectedHelp: '使用你的 OpenRouter 账户（仅限免费模型，Atum 不收费）',
    disconnectedHelp: '在助理的模型选择器中连接（仅限免费模型）',
    manageKey: '在 OpenRouter 中管理密钥',
    disconnect: '断开 OpenRouter',
    disconnectFailed: '未能断开 OpenRouter，请重试。'
  }
}

const zhHant: ConnectionsWords = {
  subscriptions: '訂閱',
  aiPlans: 'AI 方案',
  dataAndTools: '應用程式與資料',
  onMacs: names => `在 ${names} 上 · 不消耗 Proton`,
  readyHere: '已在這台 Mac 上就緒 · 不消耗 Proton',
  installedSignedOut: '已安裝在這台 Mac 上 · 登入即可連線',
  notInstalled: '尚未在這台 Mac 上設定',
  lastSeen: names => `上次在 ${names} 上偵測到`,
  notConnected: '未連線',
  inCloud: '在雲端',
  needsAttention: '請重新登入以繼續使用',
  signInAgain: '重新登入',
  thisMac: '這台 Mac',
  connect: '連線',
  manage: '管理',
  ownerChats: { title: '你的聊天', line: '所有助理都能了解你的聊天記錄。' },
  homeTools: { line: '所有助理都可以使用。' },
  sheet: {
    title: plan => `連線 ${ACCOUNT_PLAN_NAMES[plan]}`,
    reconnectTitle: plan => `重新登入 ${ACCOUNT_PLAN_NAMES[plan]}`,
    line: plan => `在瀏覽器中直接登入 ${MAKERS[plan]}。切勿將密碼或金鑰貼到聊天中。`,
    consent: plan => `使用你自己的 ${ACCOUNT_PLAN_NAMES[plan]} 方案（不消耗 Proton）。連線後，你的助理可以在你所有的 Mac 上使用你的 AI 方案，包括定時任務。`,
    continue: '繼續',
    notNow: '之後再說',
    needsMac: '請在 Mac 上開啟 Atum 以連線。',
    close: '關閉',
    workOffTitle: plan => `開啟 Work 以連線 ${ACCOUNT_PLAN_NAMES[plan]}`,
    workOff: '這台 Mac 上的 Work 已關閉。請在「裝置與 Mac」中開啟，然後重試。',
    workUnavailableTitle: plan => `暫時無法連線 ${ACCOUNT_PLAN_NAMES[plan]}`,
    workUnavailable: '無法在這台 Mac 上開啟 Work。請檢查「裝置與 Mac」，或稍後重試。',
    openDevices: '開啟「裝置與 Mac」'
  },
  progress: {
    signingIn: plan => `請在瀏覽器中完成 ${ACCOUNT_PLAN_NAMES[plan]} 登入…`,
    done: plan => `已連線 ${ACCOUNT_PLAN_NAMES[plan]}`,
    failed: plan => `${ACCOUNT_PLAN_NAMES[plan]} 未連線。請在瀏覽器中完成登入或重試。`,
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
    connectedOnThisMac: '已在這台 Mac 上連線',
    freeRequestsLeftToday: count => `今日剩餘 ${count} 次免費請求`,
    working: '正在處理你的連線…',
    openRouterFreeHelp: '適合每天少量對話，無需額外供應商金鑰即可使用工作區。',
    installToUseInWork: '安裝後可在 Work 中使用',
    signInToUseInWork: '登入後可在 Work 中使用',
    checkingAvailability: '正在檢查狀態…',
    signInWithGoogle: '使用 Google 登入',
    signInWithGitHub: '使用 GitHub 登入',
    settingUp: '正在設定…',
    installAndSignIn: '安裝並登入',
    signIn: '登入',
    signOut: '登出',
    signOutFailed: '未能登出，請重試。',
    setupFailed: '設定未完成，請重試。',
    partial: '已安裝，但登入未完成。請登入以繼續。',
    cancelled: '登入已取消，隨時可以重試。',
    userActionRequired: '需要在 Work 中完成額外步驟。請開啟「所有 AI 供應商與登入」繼續。',
    outOfSpace: '這台 Mac 的磁碟空間不足。請釋出空間後重試。',
    unavailable: 'Work 暫時無法使用。請檢查「裝置與 Mac」或重試。',
    readFailed: '暫時無法檢查此方案的狀態，請重試。'
  },
  atumFree: {
    connectedHelp: '使用你的 OpenRouter 帳戶（僅限免費模型，Atum 不收費）',
    disconnectedHelp: '在助理的模型選擇器中連線（僅限免費模型）',
    manageKey: '在 OpenRouter 中管理金鑰',
    disconnect: '中斷 OpenRouter 連線',
    disconnectFailed: '未能中斷 OpenRouter 連線，請重試。'
  }
}

export const CONNECTIONS_COPY: Record<Locale, ConnectionsWords> = { en, vi, ja, zh, 'zh-hant': zhHant }

export function connectionsCopy(locale: Locale): ConnectionsWords {
  return CONNECTIONS_COPY[locale] ?? en
}
