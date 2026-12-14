/**
 * The words of an agent's Screen, the side panel tab where the owner watches the agent's own
 * cloud browser and takes over for a sign-in or a code (plan "Agent browser the owner can watch
 * and take over", 2026-11-28, step S4). One action and at most one line on screen at a time; no
 * jargon. Written once here so the phone's screen (S5) says the same. Every locale changes
 * together.
 */
import type { DesktopLocale } from './desktop-locale'

export interface MatrixAgentScreenCopy {
  /** The side panel tab's title. */
  tab: string
  /** The chip while the agent drives: "Luna is using the screen". */
  agentUsing: (name: string) => string
  /** The chip when the agent paused and asked the owner to take control. */
  agentWaiting: (name: string) => string
  /** The chip while this window holds control. */
  youControl: string
  /** The chip while a release is on its way to the server. */
  handingBack: string
  /** The chip when control is held by another window, or left open from before. */
  elsewhere: string
  takeOver: string
  /** Opens the agent's Screen tab from chat. */
  openScreen: string
  /** Persistent Agent Card / Desk action to open the agent's cloud computer. */
  openComputer: string
  /** Explicit action on the idle Screen view to wake/start the cloud computer. */
  startComputer: string
  /** One explicit action (owner D2): release, then one "carry on" message once it is confirmed. */
  handBack: string
  handBackContinue: string
  /** Clears control left open by another window or an earlier session. */
  handBackForce: string
  handBackForceHint: string
  reconnect: string
  /** Expands or restores the side panel width from the Screen toolbar. */
  expand: string
  collapse: string
  /** The one line under the screen. Names the browser so the owner knows it is not this Mac's. */
  watchLine: (name: string) => string
  waitingLine: (name: string) => string
  controlLine: (name: string) => string
  connecting: string
  /** No screen running yet: it opens by itself when the agent starts browsing. */
  idle: (name: string) => string
  streamLost: string
  /** Another window took control; this one went back to watching. */
  controlMoved: string
  unavailable: string
  /** Only the agent's owner may watch or take over (owner D3). */
  ownerOnly: string
  /** The owner's visible message after "Hand back and continue". */
  continueMessage: string
}

const copy: Record<DesktopLocale, MatrixAgentScreenCopy> = {
  en: {
    tab: 'Screen',
    agentUsing: name => `${name} is using the screen`,
    agentWaiting: name => `${name} is waiting for you`,
    youControl: "You're in control",
    handingBack: 'Handing back…',
    elsewhere: 'In control in another window',
    takeOver: 'Take control',
    openScreen: 'Open screen',
    openComputer: 'Open computer',
    startComputer: 'Start computer',
    handBack: 'Hand back',
    handBackContinue: 'Hand back & continue',
    handBackForce: 'Hand back (force)',
    handBackForceHint: 'Ends control that was left open',
    reconnect: 'Reconnect',
    expand: 'Expand screen',
    collapse: 'Restore screen width',
    watchLine: name => `${name}'s cloud browser. Take control anytime to sign in or fill a form.`,
    waitingLine: name => `${name} paused for your input. Take control to finish, then hand back.`,
    controlLine: name => `${name} is paused while you're in control. Hand back when you're done.`,
    connecting: 'Connecting to the screen…',
    idle: name => `${name}'s screen opens here when it starts using the browser.`,
    streamLost: 'The screen stopped updating.',
    controlMoved: 'Control moved to another window.',
    unavailable: "The screen isn't available right now.",
    ownerOnly: 'Only the owner can see this screen.',
    continueMessage: 'Done, carry on.'
  },
  vi: {
    tab: 'Màn hình',
    agentUsing: name => `${name} đang dùng màn hình`,
    agentWaiting: name => `${name} đang chờ bạn`,
    youControl: 'Bạn đang điều khiển',
    handingBack: 'Đang trả lại…',
    elsewhere: 'Đang điều khiển ở cửa sổ khác',
    takeOver: 'Nhận điều khiển',
    openScreen: 'Mở màn hình',
    openComputer: 'Mở máy tính',
    startComputer: 'Khởi động máy tính',
    handBack: 'Trả lại',
    handBackContinue: 'Trả lại & tiếp tục',
    handBackForce: 'Trả lại (buộc)',
    handBackForceHint: 'Kết thúc phiên điều khiển còn bỏ ngỏ',
    reconnect: 'Kết nối lại',
    expand: 'Mở rộng màn hình',
    collapse: 'Thu gọn màn hình',
    watchLine: name => `Trình duyệt của ${name}. Nhận điều khiển để đăng nhập hoặc điền mẫu.`,
    waitingLine: name => `${name} đang chờ bạn. Bấm Nhận điều khiển để hoàn tất rồi trả lại.`,
    controlLine: name => `${name} tạm dừng khi bạn điều khiển. Trả lại khi hoàn tất.`,
    connecting: 'Đang kết nối màn hình…',
    idle: name => `Màn hình của ${name} sẽ hiện ở đây khi bắt đầu dùng trình duyệt.`,
    streamLost: 'Màn hình đã ngừng cập nhật.',
    controlMoved: 'Quyền điều khiển đã chuyển sang cửa sổ khác.',
    unavailable: 'Màn hình hiện chưa dùng được.',
    ownerOnly: 'Chỉ chủ sở hữu mới xem được màn hình này.',
    continueMessage: 'Xong rồi, bạn làm tiếp nhé.'
  },
  ja: {
    tab: '画面',
    agentUsing: name => `${name}が画面を使っています`,
    agentWaiting: name => `${name}があなたの操作を待っています`,
    youControl: '操作中です',
    handingBack: '戻しています…',
    elsewhere: '別のウィンドウで操作中',
    takeOver: '操作を引き継ぐ',
    openScreen: '画面を開く',
    openComputer: 'コンピュータを開く',
    startComputer: 'コンピュータを起動',
    handBack: '操作を戻す',
    handBackContinue: '戻して続ける',
    handBackForce: '強制的に戻す',
    handBackForceHint: '開いたままの操作を終わらせます',
    reconnect: '再接続',
    expand: '画面を広くする',
    collapse: '画面を元の幅に戻す',
    watchLine: name => `${name}のクラウドブラウザです。サインインや入力は操作を引き継いで行えます。`,
    waitingLine: name => `${name}が入力を待っています。操作を引き継いで完了したら戻してください。`,
    controlLine: name => `操作中は${name}が一時停止しています。終わったら戻してください。`,
    connecting: '画面に接続しています…',
    idle: name => `${name}がブラウザを使い始めると、ここに画面が表示されます。`,
    streamLost: '画面の更新が止まりました。',
    controlMoved: '操作は別のウィンドウに移りました。',
    unavailable: '画面は今は使えません。',
    ownerOnly: 'この画面はオーナーだけが見られます。',
    continueMessage: '終わりました。続けてください。'
  },
  zh: {
    tab: '屏幕',
    agentUsing: name => `${name}正在使用屏幕`,
    agentWaiting: name => `${name}正在等你操作`,
    youControl: '由你控制',
    handingBack: '正在交还…',
    elsewhere: '正在另一个窗口中控制',
    takeOver: '接管控制',
    openScreen: '打开屏幕',
    openComputer: '打开电脑',
    startComputer: '启动电脑',
    handBack: '交还控制',
    handBackContinue: '交还并继续',
    handBackForce: '强制交还',
    handBackForceHint: '结束之前未关闭的控制',
    reconnect: '重新连接',
    expand: '展开屏幕',
    collapse: '还原屏幕宽度',
    watchLine: name => `${name}的云端浏览器。随时可以接管登录或填写表单。`,
    waitingLine: name => `${name}已暂停等待你操作。接管完成后交还即可。`,
    controlLine: name => `由你控制时，${name}会暂停等待。完成后交还即可。`,
    connecting: '正在连接屏幕…',
    idle: name => `${name}开始使用浏览器后，屏幕会显示在这里。`,
    streamLost: '屏幕已停止更新。',
    controlMoved: '控制权已转到另一个窗口。',
    unavailable: '屏幕暂时无法使用。',
    ownerOnly: '只有所有者才能查看此屏幕。',
    continueMessage: '好了，请继续。'
  },
  'zh-hant': {
    tab: '螢幕',
    agentUsing: name => `${name}正在使用螢幕`,
    agentWaiting: name => `${name}正在等你操作`,
    youControl: '由你控制',
    handingBack: '正在交還…',
    elsewhere: '正在另一個視窗中控制',
    takeOver: '接管控制',
    openScreen: '開啟螢幕',
    openComputer: '開啟電腦',
    startComputer: '啟動電腦',
    handBack: '交還控制',
    handBackContinue: '交還並繼續',
    handBackForce: '強制交還',
    handBackForceHint: '結束之前未關閉的控制',
    reconnect: '重新連線',
    expand: '展開螢幕',
    collapse: '還原螢幕寬度',
    watchLine: name => `${name}的雲端瀏覽器。隨時可以接管登入或填寫表單。`,
    waitingLine: name => `${name}已暫停等待你操作。接管完成後交還即可。`,
    controlLine: name => `由你控制時，${name}會暫停等待。完成後交還即可。`,
    connecting: '正在連線螢幕…',
    idle: name => `${name}開始使用瀏覽器後，螢幕會顯示在這裡。`,
    streamLost: '螢幕已停止更新。',
    controlMoved: '控制權已轉到另一個視窗。',
    unavailable: '螢幕暫時無法使用。',
    ownerOnly: '只有擁有者才能查看此螢幕。',
    continueMessage: '好了，請繼續。'
  }
}

export function matrixAgentScreenText(locale: DesktopLocale): MatrixAgentScreenCopy {
  return copy[locale]
}
