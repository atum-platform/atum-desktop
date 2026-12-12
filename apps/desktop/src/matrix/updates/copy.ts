import type { Locale } from '@/i18n'

import type { AtumUpdateState } from '../../../shared/atum-update-flow'

/** What refused an update restart, read from main's coded cause (restart-refusal.ts, Work's `work_*` codes). */
export type RestartRefusalKind =
  | 'terminal'
  | 'browser'
  | 'download'
  | 'account'
  | 'document'
  | 'owner'
  | 'workTerminal'
  | 'workBusy'
  | 'workPair'
  | 'unavailable'

const REFUSAL_KIND: Record<string, RestartRefusalKind> = {
  update_restart_terminal_open: 'terminal',
  update_restart_browser_busy: 'browser',
  update_restart_browser_download: 'download',
  update_restart_account_busy: 'account',
  update_restart_document_unsaved: 'document',
  update_restart_owner_changed: 'owner',
  update_restart_unavailable: 'unavailable',
  work_update_owner_changed: 'owner',
  work_update_terminal_active: 'workTerminal',
  work_update_owner_busy: 'workBusy',
  work_update_recovery_in_progress: 'workBusy',
  // The staged Work runtime cannot take over from the running one (work/session/update.ts workPinSwapRefusal and
  // verifyPinDigest): a fixed build is the way through, not waiting.
  work_update_pin_downgrade: 'workPair',
  work_update_pin_incompatible: 'workPair',
  work_update_pin_legacy_mismatch: 'workPair',
  work_pin_unverified: 'workPair'
}

/** The cause a refused restart's code names, or null when it is not one the window can say more about. */
export function restartRefusalKind(code: string | null | undefined): RestartRefusalKind | null {
  return code && Object.hasOwn(REFUSAL_KIND, code) ? REFUSAL_KIND[code] : null
}

/** The one line a refused restart shows: its cause in words, or the plain "could not restart" when unknown. */
export function restartRefusalText(text: UpdateCopy, code: string | null | undefined): string {
  const kind = restartRefusalKind(code)

  return kind ? text.restartRefusal[kind] : text.restartFailed
}

export interface UpdateCopy {
  available: string
  beta: string
  betaHelp: string
  channelFailed: string
  check: string
  checkFailed: string
  checking: string
  currentVersion: (version: string) => string
  diskSpaceNeeded: (gb: string) => string
  preparing: string
  diskSpace: string
  download: string
  downloadAtum: string
  downloaded: string
  downloading: (progress: number | null) => string
  error: string
  hashMismatch: string
  /** The previous Restart came back on the same version (ShipIt kept the old one). */
  installFailed: string
  later: string
  readyLabel: string
  restartToUpdate: string
  ready: (version: string | null) => string
  versionReady: (version: string) => string
  restart: string
  /** The rail after a Restart came back on the previous version (the update was rolled back); one click retries. */
  rolledBack: string
  /** An account write in flight: the only local state that holds an update restart (main.ts updateRestartRefusal). */
  restartBusy: string
  /** T3 Code's own restart warning (desktopUpdate.logic.ts), shown only while something a restart interrupts is running. */
  restartInterrupts: string
  /** A refused restart, by its cause (`restartRefusalKind`): never "finish current work". */
  restartRefusal: Record<RestartRefusalKind, string>
  restartFailed: string
  restarting: string
  retry: string
  notChecked: string
  openSettings: string
  softwareUpdate: string
  transport: string
  stagingStalled: string
  unavailable: string
  noNewerRelease: string
  /** Retained for the mobile export: the phone's update status reads this key. */
  upToDate: string
  updateProblem: string
  whatsNew: string
}

const en: UpdateCopy = {
  available: 'Update available',
  beta: 'Try beta updates',
  betaHelp: 'Get new versions earlier. You can switch back at any time.',
  channelFailed: 'Could not change the update channel. Please try again.',
  check: 'Check for updates',
  checkFailed: 'Could not check for updates. Please try again.',
  checking: 'Checking for updates…',
  currentVersion: version => `Atum ${version}`,
  preparing: 'Preparing update…',
  diskSpaceNeeded: gb => `This update needs ${gb} GB free. Free up space, then try again.`,
  diskSpace: 'Not enough free disk space to download this update. Free up space, then try again.',
  download: 'Downloading update…',
  downloadAtum: 'Download Atum',
  downloaded: 'Update ready',
  downloading: progress => (progress === null ? 'Downloading update…' : `Downloading update… ${Math.floor(progress)}%`),
  error: 'Could not download the update. Please try again.',
  hashMismatch: 'The downloaded update could not be verified.',
  installFailed: 'The update didn’t finish. Please try again.',
  later: 'Later',
  readyLabel: 'Update ready — restart to install',
  restartToUpdate: 'Restart to update',
  ready: version => (version ? `Atum ${version} is ready. Restart now?` : 'Update ready. Restart now?'),
  versionReady: version => `Atum ${version} is ready`,
  restart: 'Restart',
  rolledBack: 'Still on previous version. Click to retry.',
  restartBusy: 'Atum is finishing a sign-in or security step. Try again in a moment.',
  restartInterrupts: 'Any running tasks will be interrupted. Make sure you’re ready before continuing.',
  restartRefusal: {
    terminal: 'A terminal is still open. Close it, then restart.',
    browser: 'The agent browser has a page loading or unsaved input. Finish there, then restart.',
    download: 'A download in the agent browser is still running. Restart when it finishes.',
    account: 'Atum is finishing a sign-in or security step. Try again in a moment.',
    document: 'An open document couldn’t be saved. Save or close it, then restart.',
    owner: 'The active account changed. Check for updates, then restart.',
    workTerminal: 'A terminal in Work is still running. Close it, then restart.',
    workBusy: 'Work is still starting. Try again in a moment.',
    workPair: 'This update can’t replace the Work version you’re running. Check for updates to get a fixed version.',
    unavailable: 'Restart to update isn’t available on this Mac right now. Download Atum to update.'
  },
  restartFailed: 'The update could not restart Atum. Please try again.',
  restarting: 'Restarting Atum…',
  retry: 'Try again',
  notChecked: 'Not checked yet',
  openSettings: 'Open Settings',
  softwareUpdate: 'Software update',
  transport: 'Could not reach the update server.',
  stagingStalled: 'Update stalled. Download Atum to continue.',
  unavailable: 'Updates are unavailable for this build.',
  noNewerRelease: 'No newer release',
  upToDate: 'Up to date',
  updateProblem: 'Update needs attention',
  whatsNew: "What's new"
}

const copy: Record<Locale, UpdateCopy> = {
  en,
  vi: {
    available: 'Đã có bản cập nhật',
    beta: 'Dùng bản cập nhật beta',
    betaHelp: 'Nhận phiên bản mới sớm hơn. Bạn có thể chuyển lại bất cứ lúc nào.',
    channelFailed: 'Chưa đổi được kênh cập nhật. Hãy thử lại.',
    check: 'Kiểm tra bản cập nhật',
    checkFailed: 'Chưa kiểm tra được bản cập nhật. Hãy thử lại.',
    checking: 'Đang kiểm tra bản cập nhật…',
    currentVersion: version => `Atum ${version}`,
    preparing: 'Đang chuẩn bị bản cập nhật…',
    diskSpaceNeeded: gb => `Bản cập nhật này cần ${gb} GB trống. Hãy giải phóng dung lượng rồi thử lại.`,
    diskSpace: 'Không đủ dung lượng trống để tải bản cập nhật này. Hãy giải phóng dung lượng rồi thử lại.',
    download: 'Đang tải bản cập nhật…',
    downloadAtum: 'Tải Atum',
    downloaded: 'Đã sẵn sàng cập nhật',
    downloading: progress =>
      progress === null ? 'Đang tải bản cập nhật…' : `Đang tải bản cập nhật… ${Math.floor(progress)}%`,
    error: 'Chưa tải được bản cập nhật. Hãy thử lại.',
    hashMismatch: 'Không thể xác minh bản cập nhật đã tải xuống.',
    installFailed: 'Bản cập nhật chưa hoàn tất. Hãy thử lại.',
    later: 'Để sau',
    readyLabel: 'Bản cập nhật đã sẵn sàng — khởi động lại để cài',
    restartToUpdate: 'Khởi động lại để cập nhật',
    ready: version =>
      version ? `Atum ${version} đã sẵn sàng. Khởi động lại ngay?` : 'Bản cập nhật đã sẵn sàng. Khởi động lại ngay?',
    versionReady: version => `Atum ${version} đã sẵn sàng`,
    restart: 'Khởi động lại',
    rolledBack: 'Vẫn ở phiên bản trước. Nhấp để thử lại.',
    restartBusy: 'Atum đang hoàn tất một bước đăng nhập hoặc bảo mật. Hãy thử lại sau giây lát.',
    restartInterrupts: 'Mọi tác vụ đang chạy sẽ bị gián đoạn. Hãy chắc chắn bạn đã sẵn sàng trước khi tiếp tục.',
    restartRefusal: {
      terminal: 'Một cửa sổ dòng lệnh vẫn đang mở. Hãy đóng nó rồi khởi động lại.',
      browser: 'Trình duyệt của trợ lý đang tải trang hoặc có nội dung chưa lưu. Hãy hoàn tất ở đó rồi khởi động lại.',
      download: 'Một tệp trong trình duyệt của trợ lý vẫn đang tải xuống. Hãy khởi động lại khi tải xong.',
      account: 'Atum đang hoàn tất một bước đăng nhập hoặc bảo mật. Hãy thử lại sau giây lát.',
      document: 'Chưa lưu được một tài liệu đang mở. Hãy lưu hoặc đóng nó rồi khởi động lại.',
      owner: 'Tài khoản đang dùng đã thay đổi. Hãy kiểm tra bản cập nhật rồi khởi động lại.',
      workTerminal: 'Một cửa sổ dòng lệnh trong Work vẫn đang chạy. Hãy đóng nó rồi khởi động lại.',
      workBusy: 'Work vẫn đang khởi động. Hãy thử lại sau giây lát.',
      workPair: 'Bản cập nhật này không thay thế được phiên bản Work bạn đang chạy. Hãy kiểm tra bản cập nhật để nhận phiên bản đã sửa.',
      unavailable: 'Hiện chưa thể khởi động lại để cập nhật trên máy Mac này. Hãy tải Atum để cập nhật.'
    },
    restartFailed: 'Không thể khởi động lại Atum để cập nhật. Hãy thử lại.',
    restarting: 'Đang khởi động lại Atum…',
    retry: 'Thử lại',
    notChecked: 'Chưa kiểm tra',
    openSettings: 'Mở Cài đặt',
    softwareUpdate: 'Cập nhật phần mềm',
    transport: 'Chưa kết nối được với máy chủ cập nhật.',
    stagingStalled: 'Bản cập nhật bị gián đoạn. Hãy tải Atum để tiếp tục.',
    unavailable: 'Bản dựng này không hỗ trợ cập nhật.',
    noNewerRelease: 'Không có phiên bản mới hơn',
    upToDate: 'Đã là bản mới nhất',
    updateProblem: 'Bản cập nhật cần bạn xử lý',
    whatsNew: 'Có gì mới'
  },
  ja: {
    available: 'アップデートがあります',
    beta: 'ベータ版アップデートを試す',
    betaHelp: '新しいバージョンを早く入手できます。いつでも戻せます。',
    channelFailed: 'アップデート チャンネルを変更できませんでした。もう一度お試しください。',
    check: 'アップデートを確認',
    checkFailed: 'アップデートを確認できませんでした。もう一度お試しください。',
    checking: 'アップデートを確認中…',
    currentVersion: version => `Atum ${version}`,
    preparing: 'アップデートを準備中…',
    diskSpaceNeeded: gb => `この更新には ${gb} GB の空き容量が必要です。空き容量を増やして再試行してください。`,
    diskSpace:
      'このアップデートをダウンロードする空き容量が足りません。空き容量を確保してから、もう一度お試しください。',
    download: 'アップデートをダウンロード中…',
    downloadAtum: 'Atum をダウンロード',
    downloaded: 'アップデートの準備ができました',
    downloading: progress =>
      progress === null ? 'アップデートをダウンロード中…' : `アップデートをダウンロード中… ${Math.floor(progress)}%`,
    error: 'アップデートをダウンロードできませんでした。もう一度お試しください。',
    hashMismatch: 'ダウンロードしたアップデートを検証できませんでした。',
    installFailed: 'アップデートを完了できませんでした。もう一度お試しください。',
    later: '後で',
    readyLabel: 'アップデートの準備ができました — 再起動してインストール',
    restartToUpdate: '再起動してアップデート',
    ready: version =>
      version
        ? `Atum ${version} の準備ができました。今すぐ再起動しますか？`
        : 'アップデートの準備ができました。今すぐ再起動しますか？',
    versionReady: version => `Atum ${version} の準備ができました`,
    restart: '再起動',
    rolledBack: '前のバージョンのままです。クリックで再試行できます。',
    restartBusy: 'Atum はサインインまたはセキュリティの手順を完了しています。少し待ってから、もう一度お試しください。',
    restartInterrupts: '実行中のタスクはすべて中断されます。準備ができてから続行してください。',
    restartRefusal: {
      terminal: 'ターミナルが開いたままです。閉じてから再起動してください。',
      browser: 'エージェントのブラウザでページを読み込み中か、未保存の入力があります。そちらを終えてから再起動してください。',
      download: 'エージェントのブラウザでダウンロードが進行中です。完了してから再起動してください。',
      account: 'Atum はサインインまたはセキュリティの手順を完了しています。少し待ってから、もう一度お試しください。',
      document: '開いている書類を保存できませんでした。保存するか閉じてから再起動してください。',
      owner: '使用中のアカウントが変わりました。アップデートを確認してから再起動してください。',
      workTerminal: 'Work のターミナルが実行中です。閉じてから再起動してください。',
      workBusy: 'Work を起動中です。少し待ってから、もう一度お試しください。',
      workPair: 'このアップデートでは実行中の Work を置き換えられません。アップデートを確認して修正版を入手してください。',
      unavailable: 'この Mac では今、再起動してアップデートできません。Atum をダウンロードしてアップデートしてください。'
    },
    restartFailed: 'アップデートのため Atum を再起動できませんでした。もう一度お試しください。',
    restarting: 'Atum を再起動中…',
    retry: 'もう一度試す',
    notChecked: 'まだ確認していません',
    openSettings: '設定を開く',
    softwareUpdate: 'ソフトウェア・アップデート',
    transport: 'アップデートサーバーに接続できませんでした。',
    stagingStalled: 'アップデートが停止しました。Atum をダウンロードして続けてください。',
    unavailable: 'このビルドではアップデートを利用できません。',
    noNewerRelease: '新しいリリースはありません',
    upToDate: '最新です',
    updateProblem: 'アップデートの対応が必要です',
    whatsNew: '新着情報'
  },
  zh: {
    available: '有可用更新',
    beta: '试用 Beta 更新',
    betaHelp: '更早获取新版本，随时可以切回。',
    channelFailed: '无法更改更新频道。请重试。',
    check: '检查更新',
    checkFailed: '无法检查更新。请重试。',
    checking: '正在检查更新…',
    currentVersion: version => `Atum ${version}`,
    preparing: '正在准备更新…',
    diskSpaceNeeded: gb => `此更新需要 ${gb} GB 可用空间。请释放空间后重试。`,
    diskSpace: '没有足够的磁盘空间下载此更新。请释放空间后重试。',
    download: '正在下载更新…',
    downloadAtum: '下载 Atum',
    downloaded: '更新已准备好',
    downloading: progress => (progress === null ? '正在下载更新…' : `正在下载更新… ${Math.floor(progress)}%`),
    error: '无法下载更新。请重试。',
    hashMismatch: '无法验证已下载的更新。',
    installFailed: '更新未完成。请重试。',
    later: '稍后',
    readyLabel: '更新已就绪 — 重启即可安装',
    restartToUpdate: '重启以更新',
    ready: version => (version ? `Atum ${version} 已准备好。现在重启吗？` : '更新已准备好。现在重启吗？'),
    versionReady: version => `Atum ${version} 已准备好`,
    restart: '重启',
    rolledBack: '仍为原版本。点击重试。',
    restartBusy: 'Atum 正在完成登录或安全步骤。请稍后重试。',
    restartInterrupts: '所有正在运行的任务都将被中断。请确认已准备好再继续。',
    restartRefusal: {
      terminal: '仍有终端处于打开状态。请先关闭，再重启。',
      browser: '助理浏览器中有页面正在加载或有未保存的输入。请先在那里完成，再重启。',
      download: '助理浏览器中仍有下载在进行。下载完成后再重启。',
      account: 'Atum 正在完成登录或安全步骤。请稍后重试。',
      document: '无法保存一个打开的文档。请先保存或关闭它，再重启。',
      owner: '当前账户已更改。请检查更新后再重启。',
      workTerminal: 'Work 中仍有终端在运行。请先关闭，再重启。',
      workBusy: 'Work 仍在启动。请稍后重试。',
      workPair: '此更新无法替换你正在运行的 Work 版本。请检查更新以获取修复版本。',
      unavailable: '此 Mac 目前无法重启以更新。请下载 Atum 进行更新。'
    },
    restartFailed: '无法重启 Atum 以完成更新。请重试。',
    restarting: '正在重启 Atum…',
    retry: '重试',
    notChecked: '尚未检查',
    openSettings: '打开设置',
    softwareUpdate: '软件更新',
    transport: '无法连接更新服务器。',
    stagingStalled: '更新已停止。请下载 Atum 以继续。',
    unavailable: '此构建无法更新。',
    noNewerRelease: '没有更新的版本',
    upToDate: '已是最新版本',
    updateProblem: '更新需要处理',
    whatsNew: '新内容'
  },
  'zh-hant': {
    available: '有可用更新',
    beta: '試用 Beta 更新',
    betaHelp: '更早取得新版本，隨時可以切回。',
    channelFailed: '無法變更更新頻道。請再試一次。',
    check: '檢查更新',
    checkFailed: '無法檢查更新。請再試一次。',
    checking: '正在檢查更新…',
    currentVersion: version => `Atum ${version}`,
    preparing: '正在準備更新…',
    diskSpaceNeeded: gb => `此更新需要 ${gb} GB 可用空間。請釋放空間後再試一次。`,
    diskSpace: '沒有足夠的磁碟空間下載此更新。請釋放空間後再試一次。',
    download: '正在下載更新…',
    downloadAtum: '下載 Atum',
    downloaded: '更新已準備好',
    downloading: progress => (progress === null ? '正在下載更新…' : `正在下載更新… ${Math.floor(progress)}%`),
    error: '無法下載更新。請再試一次。',
    hashMismatch: '無法驗證已下載的更新。',
    installFailed: '更新未完成。請再試一次。',
    later: '稍後',
    readyLabel: '更新已就緒 — 重新啟動即可安裝',
    restartToUpdate: '重新啟動以更新',
    ready: version => (version ? `Atum ${version} 已準備好。現在重新啟動嗎？` : '更新已準備好。現在重新啟動嗎？'),
    versionReady: version => `Atum ${version} 已準備好`,
    restart: '重新啟動',
    rolledBack: '仍為原版本。點選重試。',
    restartBusy: 'Atum 正在完成登入或安全步驟。請稍後再試一次。',
    restartInterrupts: '所有正在執行的任務都將被中斷。請確認已準備好再繼續。',
    restartRefusal: {
      terminal: '仍有終端機處於開啟狀態。請先關閉，再重新啟動。',
      browser: '助理瀏覽器中有頁面正在載入或有未儲存的輸入。請先在那裡完成，再重新啟動。',
      download: '助理瀏覽器中仍有下載在進行。下載完成後再重新啟動。',
      account: 'Atum 正在完成登入或安全步驟。請稍後再試一次。',
      document: '無法儲存一個開啟的文件。請先儲存或關閉它，再重新啟動。',
      owner: '目前帳號已變更。請檢查更新後再重新啟動。',
      workTerminal: 'Work 中仍有終端機在執行。請先關閉，再重新啟動。',
      workBusy: 'Work 仍在啟動。請稍後再試一次。',
      workPair: '此更新無法取代你正在執行的 Work 版本。請檢查更新以取得修正版本。',
      unavailable: '這台 Mac 目前無法重新啟動以更新。請下載 Atum 進行更新。'
    },
    restartFailed: '無法重新啟動 Atum 以完成更新。請再試一次。',
    restarting: '正在重新啟動 Atum…',
    retry: '再試一次',
    notChecked: '尚未檢查',
    openSettings: '開啟設定',
    softwareUpdate: '軟體更新',
    transport: '無法連線更新伺服器。',
    stagingStalled: '更新已停止。請下載 Atum 以繼續。',
    unavailable: '此組建無法更新。',
    noNewerRelease: '沒有較新的版本',
    upToDate: '已是最新版本',
    updateProblem: '更新需要處理',
    whatsNew: '新內容'
  }
}

export function updateCopy(locale: Locale): UpdateCopy {
  return copy[locale]
}

export function updateStateLabel(
  state: AtumUpdateState,
  text: UpdateCopy,
  progress: number | null,
  checkedAt: number | null
): string {
  return {
    unavailable: text.unavailable,
    idle: checkedAt === null ? text.notChecked : text.upToDate,
    checking: text.checking,
    downloading: text.downloading(progress),
    preparing: text.preparing,
    downloaded: text.downloaded,
    restarting: text.restarting,
    error: text.error
  }[state]
}
