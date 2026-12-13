/**
 * The words for a restart-to-update that finds open work, waits on a sign-in, or follows an update that couldn't install
 * (owner ruling 2026-12-12, "T3 never blocks Restart"; docs/restart-refusal-honest-1212.md §4c-§4e). Shared by the
 * window (src/matrix/updates) and the app menu (electron/matrix/app-menu.ts) so both say the same thing.
 *
 * `en` and `vi` are locked by the copy owner (Neon, 2026-12-12); `ja`, `zh` and `zh-hant` are working drafts with the same keys.
 */
import type { DesktopLocale } from './desktop-locale'
import type { MatrixRestartOpenWork } from './matrix-desktop-services'

/** Why an update didn't install, by the teardown step main.ts recorded (runtime-drain.ts `matrixShutdownCause`). */
export type InstallFailureCauseKind = 'turn' | 'work' | 'drive' | 'browser' | 'security' | 'owner' | 'service'

export interface RestartWarningsCopy {
  /** The button after a warning: the person decides (T3's confirm-and-proceed). */
  restartAnyway: string
  /** While Restart waits, at most a few seconds, for a sign-in to finish. */
  finishingSignIn: string
  /** While Restart waits, up to a minute, for a security write (recovery key, device isolation) to finish. */
  finishingSecurity: string
  /** Beside `finishingSecurity`: Restart goes ahead by itself; Later stops it. */
  restartWhenDone: string
  /** A sign-in still running at the attempt's deadline: said with Try again and Later. Never Restart anyway. */
  accountBusy: string
  /** A security write failed while Restart waited: Atum did not restart. Said with Try again and Later. */
  securityFailed: string
  /** A security write still running at the one-minute ceiling: Atum did not restart. Said with Try again and Later. */
  securityTimeout: string
  /** The updater's own work since the press took the attempt past its one-minute ceiling: Try again and Later. */
  restartExpired: string
  /** The app menu's Try again after one of those. */
  tryAgain: string
  /** One piece of open work, by kind and count ("1 terminal open"). */
  item: Record<MatrixRestartOpenWork['kind'], (count: number) => string>
  separator: string
  /** The warning: what is open, then what Restart anyway loses. */
  openWork: (items: string) => string
  /** The launch after an update that couldn't install: why, in words. */
  installFailedBecause: (cause: string) => string
  cause: Record<InstallFailureCauseKind, string>
}

const capitalized = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

const COPY: Record<DesktopLocale, RestartWarningsCopy> = {
  en: {
    restartAnyway: 'Restart anyway',
    finishingSignIn: 'Finishing sign-in…',
    finishingSecurity: 'Finishing security setup…',
    restartWhenDone: 'Atum will restart when it’s done.',
    accountBusy: 'Atum is finishing a sign-in or account change. Try again in a moment.',
    securityFailed: 'Security setup didn’t finish, so Atum didn’t restart. Try again, or restart later.',
    securityTimeout: 'Security setup is taking longer than expected, so Atum didn’t restart. Try again, or restart later.',
    restartExpired: 'Getting the update ready took longer than expected, so Atum didn’t restart. Try again, or restart later.',
    tryAgain: 'Try again',
    item: {
      terminal: count => (count === 1 ? '1 terminal open' : `${count} terminals open`),
      download: count => (count === 1 ? '1 download in progress' : `${count} downloads in progress`),
      browser: () => 'a page loading or unsaved input in Atum’s browser',
      document: count => (count === 1 ? '1 document with unsaved changes' : `${count} documents with unsaved changes`),
      work_terminal: count => (count === 1 ? '1 terminal running in Work' : `${count} terminals running in Work`)
    },
    separator: ', ',
    openWork: items => `${capitalized(items)}. If you restart now, unfinished work there will be lost.`,
    installFailedBecause: cause => `The update couldn’t install because ${cause}.`,
    cause: {
      turn: 'an assistant’s reply didn’t stop in time',
      work: 'Work didn’t shut down cleanly',
      drive: 'Drive didn’t shut down cleanly',
      browser: 'Atum’s browser didn’t close cleanly',
      security: 'security setup hadn’t finished',
      owner: 'the active account changed',
      service: 'Atum didn’t shut down cleanly'
    }
  },
  vi: {
    restartAnyway: 'Vẫn khởi động lại',
    finishingSignIn: 'Đang hoàn tất đăng nhập…',
    finishingSecurity: 'Đang hoàn tất thiết lập bảo mật…',
    restartWhenDone: 'Atum sẽ tự khởi động lại khi xong.',
    accountBusy: 'Atum đang hoàn tất đăng nhập hoặc thay đổi tài khoản. Hãy thử lại sau giây lát.',
    securityFailed: 'Thiết lập bảo mật chưa hoàn tất nên Atum chưa khởi động lại. Hãy thử lại hoặc khởi động lại sau.',
    securityTimeout: 'Thiết lập bảo mật đang kéo dài hơn dự kiến nên Atum chưa khởi động lại. Hãy thử lại hoặc khởi động lại sau.',
    restartExpired: 'Chuẩn bị bản cập nhật kéo dài hơn dự kiến nên Atum chưa khởi động lại. Hãy thử lại hoặc khởi động lại sau.',
    tryAgain: 'Thử lại',
    item: {
      terminal: count => `${count} cửa sổ dòng lệnh đang mở`,
      download: count => `${count} tệp đang tải xuống`,
      browser: () => 'trình duyệt trong Atum đang tải trang hoặc có nội dung chưa lưu',
      document: count => `${count} tài liệu có thay đổi chưa lưu`,
      work_terminal: count => `${count} cửa sổ dòng lệnh đang chạy trong Work`
    },
    separator: ', ',
    openWork: items => `${capitalized(items)}. Nếu khởi động lại bây giờ, phần việc đang dở hoặc chưa lưu ở đó sẽ bị mất.`,
    installFailedBecause: cause => `Không cài được bản cập nhật vì ${cause}.`,
    cause: {
      turn: 'một câu trả lời của trợ lý không dừng kịp',
      work: 'Work chưa tắt hoàn toàn',
      drive: 'Drive chưa tắt hoàn toàn',
      browser: 'trình duyệt trong Atum chưa đóng hoàn toàn',
      security: 'thiết lập bảo mật chưa hoàn tất',
      owner: 'tài khoản đang dùng đã thay đổi',
      service: 'Atum chưa tắt hoàn toàn'
    }
  },
  ja: {
    restartAnyway: 'このまま再起動',
    finishingSignIn: 'サインインを完了しています…',
    finishingSecurity: 'セキュリティの設定を完了しています…',
    restartWhenDone: '完了すると Atum は自動的に再起動します。',
    accountBusy: 'Atum はサインインまたはセキュリティの手順を完了しています。少し待ってから、もう一度お試しください。',
    securityFailed: 'セキュリティの設定が完了しなかったため、Atum は再起動しませんでした。もう一度お試しいただくか、あとで再起動してください。',
    securityTimeout: 'セキュリティの設定に予想より時間がかかっているため、Atum は再起動しませんでした。もう一度お試しいただくか、あとで再起動してください。',
    restartExpired: 'アップデートの準備に予想より時間がかかったため、Atum は再起動しませんでした。もう一度お試しいただくか、あとで再起動してください。',
    tryAgain: 'もう一度試す',
    item: {
      terminal: count => `ターミナル ${count} 個が開いています`,
      download: count => `ダウンロード ${count} 件が進行中です`,
      browser: () => 'Atum のブラウザでページを読み込み中か、未保存の入力があります',
      document: count => `未保存の変更がある書類が ${count} 件あります`,
      work_terminal: count => `Work でターミナル ${count} 個が実行中です`
    },
    separator: '、',
    openWork: items => `${items}。今すぐ再起動すると、未保存の変更は失われます。`,
    installFailedBecause: cause => `${cause}ため、アップデートをインストールできませんでした。`,
    cause: {
      turn: 'アシスタントの返信が時間内に止まらなかった',
      work: 'Work が正常に終了しなかった',
      drive: 'Drive が正常に終了しなかった',
      browser: 'Atum のブラウザが正常に閉じなかった',
      security: 'セキュリティの設定がまだ実行中だった',
      owner: '使用中のアカウントが変わった',
      service: 'バックグラウンドのサービスが正常に停止しなかった'
    }
  },
  zh: {
    restartAnyway: '仍然重启',
    finishingSignIn: '正在完成登录…',
    finishingSecurity: '正在完成安全设置…',
    restartWhenDone: '完成后 Atum 会自动重启。',
    accountBusy: 'Atum 正在完成登录或安全步骤。请稍后重试。',
    securityFailed: '安全设置未完成，因此 Atum 没有重启。请重试，或稍后再重启。',
    securityTimeout: '安全设置耗时超出预期，因此 Atum 没有重启。请重试，或稍后再重启。',
    restartExpired: '准备更新耗时超出预期，因此 Atum 没有重启。请重试，或稍后再重启。',
    tryAgain: '重试',
    item: {
      terminal: count => `${count} 个终端处于打开状态`,
      download: count => `${count} 个下载正在进行`,
      browser: () => 'Atum 内置浏览器中有页面正在加载或有未保存的输入',
      document: count => `${count} 个文档有未保存的更改`,
      work_terminal: count => `Work 中有 ${count} 个终端正在运行`
    },
    separator: '，',
    openWork: items => `${items}。如果现在重启，那里未保存的更改将会丢失。`,
    installFailedBecause: cause => `由于${cause}，更新未能安装。`,
    cause: {
      turn: '助理的回复未能及时停止',
      work: 'Work 未能正常关闭',
      drive: 'Drive 未能正常关闭',
      browser: 'Atum 内置浏览器未能正常关闭',
      security: '安全设置仍在进行',
      owner: '当前账户已更改',
      service: '某个后台服务未能正常停止'
    }
  },
  'zh-hant': {
    restartAnyway: '仍然重新啟動',
    finishingSignIn: '正在完成登入…',
    finishingSecurity: '正在完成安全性設定…',
    restartWhenDone: '完成後 Atum 會自動重新啟動。',
    accountBusy: 'Atum 正在完成登入或安全步驟。請稍後再試一次。',
    securityFailed: '安全性設定未完成，因此 Atum 沒有重新啟動。請再試一次，或稍後再重新啟動。',
    securityTimeout: '安全性設定耗時超出預期，因此 Atum 沒有重新啟動。請再試一次，或稍後再重新啟動。',
    restartExpired: '準備更新耗時超出預期，因此 Atum 沒有重新啟動。請再試一次，或稍後再重新啟動。',
    tryAgain: '再試一次',
    item: {
      terminal: count => `${count} 個終端機處於開啟狀態`,
      download: count => `${count} 個下載正在進行`,
      browser: () => 'Atum 內建瀏覽器中有頁面正在載入或有未儲存的輸入',
      document: count => `${count} 份文件有未儲存的變更`,
      work_terminal: count => `Work 中有 ${count} 個終端機正在執行`
    },
    separator: '，',
    openWork: items => `${items}。如果現在重新啟動，那裡未儲存的變更將會遺失。`,
    installFailedBecause: cause => `由於${cause}，更新未能安裝。`,
    cause: {
      turn: '助理的回覆未能及時停止',
      work: 'Work 未能正常關閉',
      drive: 'Drive 未能正常關閉',
      browser: 'Atum 內建瀏覽器未能正常關閉',
      security: '安全性設定仍在進行',
      owner: '目前帳號已變更',
      service: '某個背景服務未能正常停止'
    }
  }
}

export function restartWarningsCopy(locale: DesktopLocale): RestartWarningsCopy {
  return COPY[locale]
}

/** The warning for open work: "1 terminal open, 1 download in progress. If you restart now, …". */
export function restartOpenWorkText(locale: DesktopLocale, open: readonly MatrixRestartOpenWork[]): string {
  const copy = COPY[locale]

  return copy.openWork(open.map(each => copy.item[each.kind](each.count)).join(copy.separator))
}

/** "The update couldn’t install because …", or null when the recorded cause is not a shutdown step. */
export function installFailureText(locale: DesktopLocale, cause: string | null | undefined): string | null {
  if (!cause) {return null}

  const copy = COPY[locale]

  const kind: InstallFailureCauseKind =
    cause === 'turn' || cause === 'work' || cause === 'drive' || cause === 'browser' || cause === 'security' ||
    cause === 'owner'
    ? cause
    : 'service'

  return copy.installFailedBecause(copy.cause[kind])
}
