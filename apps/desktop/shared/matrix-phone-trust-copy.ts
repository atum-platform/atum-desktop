import type { DesktopLocale } from './desktop-locale'

// The iPhone's own trust words: emoji verification of this iPhone, saving its recovery key to
// Passwords, the Private chats entry and the Private switch when a chat starts. Desktop has no
// such moment, so only the phone reads these. Wherever desktop already has the words for a
// moment (security-copy, approval-copy), the phone reads desktop's key instead; see
// docs/mobile-export-wave4l-chat-parity.md. Terms follow security-copy: "verify", "recovery key".
export interface MatrixPhoneTrustCopy {
  // Emoji verification
  confirmTitle: string
  confirmStartBody: string
  /** A request from another device. `null`: that device has no name. */
  incomingBody: (device: string | null) => string
  compareTitle: string
  compareBody: string
  mismatchBody: string
  // Recovery key
  keyBody: string
  saveToPasswords: string
  keySavedToast: string
  existingBody: string
  setUpElsewhereBody: string
  retryBusy: string
  retryStorage: string
  // The Private chats entry
  securityTitle: string
  securityLead: string
  thisIPhone: string
  // The Private switch when a chat starts
  private: string
  privateHelp: string
  privateOneWay: string
  privatePeopleOnly: string
  privateNotReady: string
}

const copy: Record<DesktopLocale, MatrixPhoneTrustCopy> = {
  en: {
    confirmTitle: 'Verify this iPhone',
    confirmStartBody: 'Compare emoji with Atum on another device you’re signed in to.',
    incomingBody: device =>
      device === null
        ? 'Your other device asked to compare emoji with this iPhone.'
        : `${device} asked to compare emoji with this iPhone.`,
    compareTitle: 'Do these match your other device?',
    compareBody: 'Same emoji, in the same order.',
    mismatchBody: 'The emoji didn’t match, so this iPhone wasn’t verified.',
    keyBody: 'You’ll need it to read private chats on a new phone.',
    saveToPasswords: 'Save to Passwords',
    keySavedToast: 'Recovery key saved',
    existingBody: 'You already have a recovery key. Use it to unlock private chats on this iPhone.',
    setUpElsewhereBody: 'Set up security from another device you’re signed in to, or do it later. Your chats keep working.',
    retryBusy: 'Another step is still finishing. Try again in a moment.',
    retryStorage: 'This iPhone couldn’t keep the key safely. Try again.',
    securityTitle: 'Private chats',
    securityLead: 'Private chats are end-to-end encrypted. Set them up once on this iPhone.',
    thisIPhone: 'This iPhone',
    private: 'Private',
    privateHelp: 'End-to-end encrypted. Assistants can’t join.',
    privateOneWay: 'Can’t be turned off later.',
    privatePeopleOnly: 'Private chats can only include people Atum can verify.',
    privateNotReady: 'Private chats need setting up again on this iPhone.'
  },
  vi: {
    confirmTitle: 'Xác minh iPhone này',
    confirmStartBody: 'So sánh biểu tượng với Atum trên một thiết bị khác bạn đã đăng nhập.',
    incomingBody: device =>
      device === null
        ? 'Thiết bị kia của bạn muốn so sánh biểu tượng với iPhone này.'
        : `${device} muốn so sánh biểu tượng với iPhone này.`,
    compareTitle: 'Các biểu tượng này có khớp với thiết bị kia không?',
    compareBody: 'Cùng biểu tượng, cùng thứ tự.',
    mismatchBody: 'Biểu tượng không khớp nên iPhone này chưa được xác minh.',
    keyBody: 'Bạn sẽ cần khóa này để đọc các cuộc trò chuyện riêng tư trên điện thoại mới.',
    saveToPasswords: 'Lưu vào Mật khẩu',
    keySavedToast: 'Đã lưu khóa khôi phục',
    existingBody: 'Bạn đã có khóa khôi phục. Hãy dùng khóa đó để mở trò chuyện riêng tư trên iPhone này.',
    setUpElsewhereBody:
      'Hãy thiết lập bảo mật từ một thiết bị khác bạn đã đăng nhập, hoặc làm sau. Các cuộc trò chuyện vẫn hoạt động bình thường.',
    retryBusy: 'Một bước khác vẫn đang chạy. Hãy thử lại sau giây lát.',
    retryStorage: 'iPhone này không lưu khóa an toàn được. Hãy thử lại.',
    securityTitle: 'Trò chuyện riêng tư',
    securityLead: 'Trò chuyện riêng tư được mã hóa đầu cuối. Chỉ cần thiết lập một lần trên iPhone này.',
    thisIPhone: 'iPhone này',
    private: 'Riêng tư',
    privateHelp: 'Mã hóa đầu cuối. Trợ lý không thể tham gia.',
    privateOneWay: 'Không thể tắt sau này.',
    privatePeopleOnly: 'Cuộc trò chuyện riêng tư chỉ gồm những người Atum xác minh được.',
    privateNotReady: 'Cần thiết lập lại trò chuyện riêng tư trên iPhone này.'
  },
  ja: {
    confirmTitle: 'このiPhoneを検証',
    confirmStartBody: 'サインイン中の別の端末のAtumと絵文字を比較します。',
    incomingBody: device =>
      device === null
        ? '別の端末がこのiPhoneとの絵文字の比較を求めています。'
        : `${device}がこのiPhoneとの絵文字の比較を求めています。`,
    compareTitle: '別の端末の表示と一致しますか？',
    compareBody: '同じ絵文字が同じ順番で並んでいるか確認してください。',
    mismatchBody: '絵文字が一致しなかったため、このiPhoneは検証されていません。',
    keyBody: '新しいスマートフォンでプライベートチャットを読むときに必要です。',
    saveToPasswords: 'パスワードに保存',
    keySavedToast: '復旧キーを保存しました',
    existingBody: '復旧キーはすでにあります。そのキーでこのiPhoneのプライベートチャットを開いてください。',
    setUpElsewhereBody: 'サインイン中の別の端末でセキュリティを設定するか、後で設定してください。チャットはそのまま使えます。',
    retryBusy: '別の処理がまだ完了していません。少し待ってからもう一度お試しください。',
    retryStorage: 'このiPhoneにキーを安全に保管できませんでした。もう一度お試しください。',
    securityTitle: 'プライベートチャット',
    securityLead: 'プライベートチャットはエンドツーエンドで暗号化されます。このiPhoneで一度だけ設定します。',
    thisIPhone: 'このiPhone',
    private: 'プライベート',
    privateHelp: 'エンドツーエンドで暗号化されます。アシスタントは参加できません。',
    privateOneWay: '後からオフにはできません。',
    privatePeopleOnly: 'プライベートチャットには、Atumが検証できる人だけが参加できます。',
    privateNotReady: 'このiPhoneでプライベートチャットをもう一度設定する必要があります。'
  },
  zh: {
    confirmTitle: '验证这台 iPhone',
    confirmStartBody: '与你已登录的另一台设备上的 Atum 比对表情。',
    incomingBody: device =>
      device === null ? '你的另一台设备请求与这台 iPhone 比对表情。' : `${device} 请求与这台 iPhone 比对表情。`,
    compareTitle: '这些与你另一台设备上的一致吗？',
    compareBody: '表情相同，顺序相同。',
    mismatchBody: '表情不一致，因此这台 iPhone 未通过验证。',
    keyBody: '在新手机上阅读私密聊天时需要它。',
    saveToPasswords: '存储到“密码”',
    keySavedToast: '恢复密钥已保存',
    existingBody: '你已有恢复密钥。用它在这台 iPhone 上解锁私密聊天。',
    setUpElsewhereBody: '请在你已登录的另一台设备上设置安全功能，或稍后再设置。你的聊天照常可用。',
    retryBusy: '另一个步骤仍在进行中，请稍后重试。',
    retryStorage: '这台 iPhone 无法安全保存密钥，请重试。',
    securityTitle: '私密聊天',
    securityLead: '私密聊天采用端到端加密。在这台 iPhone 上设置一次即可。',
    thisIPhone: '这台 iPhone',
    private: '私密',
    privateHelp: '端到端加密。助理无法加入。',
    privateOneWay: '之后无法关闭。',
    privatePeopleOnly: '私密聊天只能包含 Atum 能验证身份的人。',
    privateNotReady: '需要在这台 iPhone 上重新设置私密聊天。'
  },
  'zh-hant': {
    confirmTitle: '驗證這支 iPhone',
    confirmStartBody: '與你已登入的另一部裝置上的 Atum 比對表情符號。',
    incomingBody: device =>
      device === null
        ? '你的另一部裝置請求與這支 iPhone 比對表情符號。'
        : `${device} 請求與這支 iPhone 比對表情符號。`,
    compareTitle: '這些與你另一部裝置上的一致嗎？',
    compareBody: '表情符號相同，順序相同。',
    mismatchBody: '表情符號不一致，因此這支 iPhone 未通過驗證。',
    keyBody: '在新手機上閱讀私密聊天時需要它。',
    saveToPasswords: '儲存到「密碼」',
    keySavedToast: '復原金鑰已儲存',
    existingBody: '你已有復原金鑰。用它在這支 iPhone 上解鎖私密聊天。',
    setUpElsewhereBody: '請在你已登入的另一部裝置上設定安全功能，或稍後再設定。你的聊天照常可用。',
    retryBusy: '另一個步驟仍在進行中，請稍後再試。',
    retryStorage: '這支 iPhone 無法安全保存金鑰，請再試一次。',
    securityTitle: '私密聊天',
    securityLead: '私密聊天採用端對端加密。在這支 iPhone 上設定一次即可。',
    thisIPhone: '這支 iPhone',
    private: '私密',
    privateHelp: '端對端加密。助理無法加入。',
    privateOneWay: '之後無法關閉。',
    privatePeopleOnly: '私密聊天只能包含 Atum 能驗證身分的人。',
    privateNotReady: '需要在這支 iPhone 上重新設定私密聊天。'
  }
}

export const matrixPhoneTrustCopy = (locale: string): MatrixPhoneTrustCopy =>
  copy[locale as DesktopLocale] ?? copy.vi
