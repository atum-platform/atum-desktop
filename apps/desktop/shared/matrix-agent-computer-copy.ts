import type { DesktopLocale } from './desktop-locale'

export const computerCopy = {
  en: {
    computer: "Computer",
    watch: "Watch",
    watchLabel: "Watch agent activity",
    terminal: "Terminal",
    browser: "Browser",
    waiting: "Terminal commands will appear here.",
    running: "Output appears when the command finishes.",
    unavailable: "This activity is no longer available.",
    unsupported: "Terminal activity isn't available for this agent yet.",
    reconnect: "Reconnect",
    exitCode: "Exit code {code}",
    truncated: "Output truncated"
  },
  vi: {
    computer: "Máy tính",
    watch: "Theo dõi",
    watchLabel: "Theo dõi hoạt động của agent",
    terminal: "Terminal",
    browser: "Trình duyệt",
    waiting: "Các lệnh terminal sẽ hiển thị tại đây.",
    running: "Kết quả sẽ hiển thị khi lệnh hoàn tất.",
    unavailable: "Hoạt động này không còn khả dụng.",
    unsupported: "Hoạt động terminal chưa khả dụng cho agent này.",
    reconnect: "Kết nối lại",
    exitCode: "Mã thoát {code}",
    truncated: "Kết quả đã bị cắt bớt"
  },
  ja: {
    computer: "コンピュータ",
    watch: "見る",
    watchLabel: "エージェントの動作を見る",
    terminal: "ターミナル",
    browser: "ブラウザ",
    waiting: "ターミナルのコマンドがここに表示されます。",
    running: "コマンドの完了後に出力が表示されます。",
    unavailable: "このアクティビティは利用できなくなりました。",
    unsupported: "このエージェントではターミナルのアクティビティはまだ利用できません。",
    reconnect: "再接続",
    exitCode: "終了コード {code}",
    truncated: "出力が省略されました"
  },
  zh: {
    computer: "电脑",
    watch: "观看",
    watchLabel: "观看智能体活动",
    terminal: "终端",
    browser: "浏览器",
    waiting: "终端命令将显示在这里。",
    running: "命令完成后将显示输出。",
    unavailable: "此活动已不可用。",
    unsupported: "此智能体暂不支持终端活动。",
    reconnect: "重新连接",
    exitCode: "退出码 {code}",
    truncated: "输出已截断"
  },
  "zh-hant": {
    computer: "電腦",
    watch: "觀看",
    watchLabel: "觀看代理程式活動",
    terminal: "終端機",
    browser: "瀏覽器",
    waiting: "終端機指令會顯示在這裡。",
    running: "指令完成後會顯示輸出。",
    unavailable: "此活動已無法使用。",
    unsupported: "此代理程式尚未支援終端機活動。",
    reconnect: "重新連線",
    exitCode: "結束代碼 {code}",
    truncated: "輸出已截斷"
  }
} satisfies Record<DesktopLocale, Record<string, string>>
