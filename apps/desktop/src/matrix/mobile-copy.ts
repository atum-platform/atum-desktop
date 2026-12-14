import { type Locale, useI18n } from '@/i18n'

import { ATUM_MAILBOXES } from '../../shared/atum-company'
import { withAppName } from '../../shared/matrix-app-chat-copy'

const en = {
  title: 'Use on phone',
  description: 'Your Atum chats on your phone, with the free Element X app.',
  download: '1. Get Element X',
  downloadHelp: 'Scan with your phone’s camera, or open the download page.',
  qr: 'Scan to download Element X',
  qrFailed: 'The QR could not load. Use the download link instead.',
  openDownload: 'Open download page',
  connect: '2. Sign in with your Atum account',
  connectHelp: 'In Element X, choose another account provider and enter this address:',
  signInHelp: 'Then sign in with the same Google account or email you use for Atum.',
  copyServer: 'Copy server',
  copyHint: 'Copy',
  copied: 'Copied',
  moreHelp: 'More help',
  account: 'Your account',
  qrHelp: 'The QR only downloads the app. It never signs you in.',
  secureHelp:
    'Verify the phone with this Mac or your recovery key. Don’t reset your recovery key to fix missing messages.',
  finishingVerification: 'Finishing secure setup from your approved Mac…',
  localOnly:
    'This build uses a server on this computer only. A phone cannot connect to that address. Keep using the desktop until a reachable server is configured.',
  serverMissing:
    'This build has not provided its account server. Update Atum before connecting your phone; do not guess it from your account name.',
  actionFailed: 'That action did not complete. Please try again.'
}

const copy: Record<Locale, typeof en> = {
  en,
  vi: {
    title: 'Dùng trên điện thoại',
    description: 'Các cuộc trò chuyện Atum trên điện thoại, với ứng dụng miễn phí Element X.',
    download: '1. Tải Element X',
    downloadHelp: 'Quét bằng camera điện thoại, hoặc mở trang tải ứng dụng.',
    qr: 'Quét để tải Element X',
    qrFailed: 'Chưa tải được QR. Hãy dùng liên kết tải ứng dụng.',
    openDownload: 'Mở trang tải ứng dụng',
    connect: '2. Đăng nhập bằng tài khoản Atum',
    connectHelp: 'Trong Element X, chọn nhà cung cấp tài khoản khác và nhập địa chỉ này:',
    signInHelp: 'Sau đó đăng nhập bằng đúng tài khoản Google hoặc email bạn dùng cho Atum.',
    copyServer: 'Chép máy chủ',
    copyHint: 'Chép',
    copied: 'Đã chép',
    moreHelp: 'Trợ giúp thêm',
    account: 'Tài khoản của bạn',
    qrHelp: 'QR chỉ để tải ứng dụng. QR không bao giờ đăng nhập giúp bạn.',
    secureHelp:
      'Xác minh điện thoại bằng máy Mac này hoặc bằng khóa khôi phục. Đừng đặt lại khóa khôi phục để sửa lỗi thiếu tin nhắn.',
    finishingVerification: 'Đang hoàn tất thiết lập bảo mật từ máy Mac bạn đã phê duyệt…',
    localOnly:
      'Bản này dùng máy chủ chỉ trên máy tính hiện tại. Điện thoại không thể kết nối đến địa chỉ đó. Hãy tiếp tục dùng máy tính đến khi có máy chủ truy cập được.',
    serverMissing:
      'Bản này chưa cung cấp địa chỉ máy chủ tài khoản. Hãy cập nhật Atum trước khi kết nối điện thoại; đừng đoán địa chỉ từ tên tài khoản.',
    actionFailed: 'Chưa thực hiện được thao tác. Vui lòng thử lại.'
  },
  ja: {
    title: 'スマートフォンで使う',
    description: '無料アプリ Element X で、Atum のチャットをスマートフォンでも。',
    download: '1. Element X を入手',
    downloadHelp: 'スマートフォンのカメラでスキャンするか、ダウンロードページを開いてください。',
    qr: 'スキャンして Element X をダウンロード',
    qrFailed: 'QR を読み込めませんでした。ダウンロードリンクをご利用ください。',
    openDownload: 'ダウンロードページを開く',
    connect: '2. Atum アカウントでログイン',
    connectHelp: 'Element X で別のアカウントプロバイダーを選び、このアドレスを入力してください：',
    signInHelp: 'そのあと、Atum と同じ Google アカウントまたはメールでログインします。',
    copyServer: 'サーバーをコピー',
    copyHint: 'コピー',
    copied: 'コピーしました',
    moreHelp: 'その他のヘルプ',
    account: 'あなたのアカウント',
    qrHelp: 'この QR はアプリのダウンロード専用です。ログインは行いません。',
    secureHelp:
      'この Mac または復旧キーでスマートフォンを検証してください。メッセージが足りなくても、復旧キーはリセットしないでください。',
    finishingVerification: '承認した Mac から安全な設定を完了しています…',
    localOnly:
      'このビルドはこのコンピューター内だけのサーバーを使用しています。スマートフォンからは接続できません。接続可能なサーバーが設定されるまでデスクトップをご利用ください。',
    serverMissing:
      'このビルドからサーバー情報が提供されていません。スマートフォンを接続する前に Atum を更新してください。アカウント名から推測しないでください。',
    actionFailed: '操作を完了できませんでした。もう一度お試しください。'
  },
  zh: {
    title: '在手机上使用',
    description: '用免费的 Element X 应用，在手机上继续 Atum 聊天。',
    download: '1. 下载 Element X',
    downloadHelp: '用手机相机扫码，或打开下载页面。',
    qr: '扫码下载 Element X',
    qrFailed: '二维码未能加载。请使用下载链接。',
    openDownload: '打开下载页面',
    connect: '2. 用你的 Atum 账号登录',
    connectHelp: '在 Element X 中选择其他账号提供商，并输入这个地址：',
    signInHelp: '然后用你在 Atum 使用的同一个 Google 账号或邮箱登录。',
    copyServer: '复制服务器',
    copyHint: '复制',
    copied: '已复制',
    moreHelp: '更多帮助',
    account: '你的账号',
    qrHelp: '二维码只用于下载应用，绝不会替你登录。',
    secureHelp: '用这台 Mac 或恢复密钥验证手机。不要为了找回缺失的消息而重置恢复密钥。',
    finishingVerification: '正在从已批准的 Mac 完成安全设置…',
    localOnly: '此版本使用仅在本机运行的服务器，手机无法连接该地址。配置可访问的服务器之前，请继续使用桌面端。',
    serverMissing: '此版本未提供账号服务器地址。连接手机前请更新 Atum，不要从账号名称猜测地址。',
    actionFailed: '操作未完成，请重试。'
  },
  'zh-hant': {
    title: '在手機上使用',
    description: '用免費的 Element X 應用程式，在手機上繼續 Atum 聊天。',
    download: '1. 下載 Element X',
    downloadHelp: '用手機相機掃描，或開啟下載頁面。',
    qr: '掃碼下載 Element X',
    qrFailed: 'QR 碼未能載入。請使用下載連結。',
    openDownload: '開啟下載頁面',
    connect: '2. 用你的 Atum 帳號登入',
    connectHelp: '在 Element X 中選擇其他帳號提供者，並輸入這個位址：',
    signInHelp: '然後用你在 Atum 使用的同一個 Google 帳號或電子郵件登入。',
    copyServer: '拷貝伺服器',
    copyHint: '拷貝',
    copied: '已拷貝',
    moreHelp: '更多說明',
    account: '你的帳號',
    qrHelp: 'QR 碼只用於下載應用程式，絕不會替你登入。',
    secureHelp: '用這台 Mac 或復原金鑰驗證手機。不要為了找回缺失的訊息而重設復原金鑰。',
    finishingVerification: '正在從已核准的 Mac 完成安全設定…',
    localOnly: '此版本使用僅在本機執行的伺服器，手機無法連線到該位址。設定可存取的伺服器之前，請繼續使用桌面版。',
    serverMissing: '此版本未提供帳號伺服器位址。連接手機前請更新 Atum，不要從帳號名稱猜測位址。',
    actionFailed: '操作未完成，請重試。'
  }
}

export function useMobileCopy() {
  return copy[useI18n().locale]
}

// Phone-only shared material for P0; no desktop screen consumes this catalog.
// Purchase strings are resources only. M1 never renders purchase calls to action.
// The privacy mailbox, for the deletion receipt's lost-receipt line (atum.account-deletion/1 §3.5).
const privacyMailbox = ATUM_MAILBOXES.privacy

const phoneEn = {
  opening: 'Opening Atum',
  signingIn: 'Signing in',
  notificationsOn: 'On',
  notificationsOff: 'Off',
  signOutTitle: 'Sign out on this iPhone?',
  signOutBody: 'Your chats stay in your account.',
  restoreDone: 'Your old messages are back.',
  signInWithApple: 'Continue with Apple',
  trustThisPhone: 'Trust this iPhone',
  whoAnswers: 'Who answers',
  whoAnswersCloud: 'Your assistant answers in the cloud.',
  whoAnswersMac: 'Your assistant answers on your Mac.',
  offline: 'You’re offline. Your draft is kept.',
  notReady: 'Your assistant is not ready yet.',
  unverified: 'Verify this iPhone before sending.',
  undecryptable: 'This device needs recovery.',
  genericNotification: 'You have a new message',
  notificationTitle: 'Allow notifications?',
  notificationHelp: 'Get notified when a reply arrives. Notifications show no sender or message content.',
  recoveryTitle: 'Keep your recovery key safe',
  phoneFirstRecoveryHelp: 'Your recovery key is stored on this iPhone. You can save a copy after your first result.',
  saveRecoveryBeforeSignOut:
    'This key reopens your old messages next time you sign in. Save a copy somewhere safe first.',
  revocationUnconfirmed: 'Signed out here; remote revocation unconfirmed.',
  deletionTitle: 'Delete your account?',
  deletionHelp: 'Your account and personal content will be deleted. Required billing records may be retained.',
  aiConsentTitle: 'Allow AI providers to process your task?',
  aiConsentHelp:
    'Atum sends the messages and files you choose to third-party AI providers to answer and carry out your task.',
  allow: 'Allow',
  notNow: 'Not now',
  noPurchasesTitle: 'Purchases are not available yet',
  noPurchasesHelp: 'Your balance is available here.',
  purchaseTitle: 'Buy Protons',
  purchaseHelp: 'Payment uses your Apple Account payment method.',
  purchasePending: 'Your purchase is pending.',
  purchaseCancelled: 'Purchase cancelled.',
  purchaseCreditPending: 'Payment received. Your balance is still being confirmed.',
  purchaseComplete: 'Your Protons are ready.',
  restorePurchases: 'Recover balance',
  outOfProtons: 'You’re out of Protons. Your draft is kept.',
  retry: 'Try again',
  recoverOldMessages: 'Enter your recovery key to see older messages',
  newMessageNotification: 'New message',
  notificationPermissionHelp: 'Turn on notifications to know when your assistant replies.',
  storeEmpty: 'Nothing here yet.',
  photoLibraryAddUsage: 'Atum saves the photos you choose to your library.',
  microphoneUsage: 'Atum uses your microphone to record voice notes and capture voice audio.',
  speechRecognitionUsage: 'Atum uses speech recognition to turn what you say into text in the message box.',
  // Native account deletion (atum.account-deletion/1, App Store 5.1.1(v)): disclosure extras, the irreversible
  // confirmation (its question is deletionTitle), submit and retry, errors, and the signed-out receipt. The erasure
  // words (deletionConfirmBody, mobileDeviceCopy.deletionRows0Detail and deletionRows1Detail) and the balance words
  // (deletionRows2Detail, deletionRefund*) await legal review. "Nothing was changed" appears only for a refusal the
  // server confirmed before accepting (4xx); an ambiguous answer (5xx, timeout, lost connection) says
  // deletionUnconfirmed, because the request may already be accepted.
  deletionTimeline: 'We aim to finish within 24 hours. Deletion always completes within 30 days.',
  deletionBalance: (amount: string) => `Your balance: ${amount} Protons`,
  deletionRefundEligible: 'A purchase may be eligible for a refund. If you’d like a refund, you can request one before deleting.',
  deletionRefundAction: 'Request a refund',
  deletionBlockedTitle: 'Before you delete your account',
  deletionConfirmBody: 'This can’t be undone. You’ll be signed out and won’t be able to sign in to this account again. Everything under “To be deleted” will be deleted, and what’s listed under “Retained” is kept as described.',
  deletionReauthWrongAccount: 'That sign-in reached a different account. Sign in with the account you want to delete.',
  deletionSubmitting: 'Requesting deletion…',
  deletionUnconfirmed: 'We couldn’t confirm your request. Your account may already be scheduled for deletion. Try again to find out. Trying again won’t send a second request.',
  deletionAlreadyRequested: 'Deletion was already requested for this account.',
  deletionUnavailable: 'Account deletion isn’t available right now. Try again later.',
  deletionRateLimited: 'Too many attempts. Wait a moment, then try again.',
  deletionFailed: 'Deletion wasn’t requested. Nothing was changed. Try again.',
  deletionStatusFailed: 'Couldn’t load the deletion details. Try again.',
  deletionCompletesBy: (date: string) => `Completes by ${date}`,
  deletionCheckProgress: 'Check progress',
  deletionProgressCheckFailed: 'Couldn’t check progress. Deletion continues. Try again later.',
  deletionCompleteBody: 'You can close this screen.',
  deletionContact: `Lost track of a deletion, or have a question about one? Write to ${privacyMailbox}.`,
  // Sign in with Apple (atum.apple-identity/1 §4-§5, §10 errors) and Account › Connected sign-in methods.
  signInAppleUnavailable: 'Sign in with Apple isn’t available right now. Try again later, or use another way to sign in.',
  signInAppleRefused: 'Apple didn’t complete the sign-in. Try again.',
  signInEmailInUseTitle: 'You already have an Atum account',
  signInEmailInUseBody: 'This email already belongs to an Atum account. Sign in to that account, then connect Apple in Settings › Account.',
  signInEmailInUseAction: 'Sign in to your account',
  signInMethodsTitle: 'Connected sign-in methods',
  signInMethodsHelp: 'You can sign in to this account with any connected method.',
  signInMethodConnected: 'Connected',
  connectApple: 'Connect Apple',
  appleLinkTitle: 'Connect Apple to this account?',
  appleLinkBody: 'You’ll be able to sign in to this Atum account with Apple. Your current way to sign in keeps working.',
  appleLinkDone: 'Apple is connected. You can now sign in with Apple.',
  appleLinkTaken: 'This Apple Account is already connected to another Atum account. Nothing was changed.',
  appleLinkWrongAccount: 'That sign-in reached a different Atum account. Nothing was connected. Try again while signed in to this account.',
  appleLinkFailed: 'Apple wasn’t connected. Try again.',
  // Two-step sign-in, while the second (Atum account services) grant runs, and its retry action.
  signInFinishingAccount: 'Finishing sign-in with your Atum account',
  signInFinishAccount: 'Finish account sign-in',
  productPrice: (amount: string, price: string) => `${amount} Protons · ${price}`
}

export const mobilePhoneCopy: Record<Locale, typeof phoneEn> = {
  en: phoneEn,
  vi: {
    opening: 'Đang mở Atum',
    signingIn: 'Đang đăng nhập',
    notificationsOn: 'Đang bật',
    notificationsOff: 'Đang tắt',
    signOutTitle: 'Đăng xuất khỏi iPhone này?',
    signOutBody: 'Các cuộc trò chuyện vẫn nằm trong tài khoản của bạn.',
    restoreDone: 'Đã mở lại tin nhắn cũ.',
    signInWithApple: 'Tiếp tục với Apple',
    trustThisPhone: 'Tin cậy iPhone này',
    whoAnswers: 'Ai trả lời',
    whoAnswersCloud: 'Trợ lý trả lời trên đám mây.',
    whoAnswersMac: 'Trợ lý trả lời trên máy Mac của bạn.',
    offline: 'Bạn đang ngoại tuyến. Bản nháp được giữ lại.',
    notReady: 'Trợ lý chưa sẵn sàng.',
    unverified: 'Xác minh iPhone này trước khi gửi.',
    undecryptable: 'Thiết bị này cần khôi phục.',
    genericNotification: 'Bạn có tin nhắn mới',
    notificationTitle: 'Cho phép thông báo?',
    notificationHelp: 'Nhận thông báo khi có câu trả lời. Thông báo không hiện người gửi hay nội dung tin nhắn.',
    recoveryTitle: 'Giữ an toàn khóa khôi phục',
    phoneFirstRecoveryHelp: 'Khóa khôi phục được lưu trên iPhone này. Bạn có thể lưu một bản sao sau kết quả đầu tiên.',
    saveRecoveryBeforeSignOut:
      'Khóa này mở lại tin nhắn cũ khi bạn đăng nhập lần sau. Hãy lưu một bản ở nơi an toàn trước khi đăng xuất.',
    revocationUnconfirmed: 'Đã đăng xuất tại đây; chưa xác nhận thu hồi từ xa.',
    deletionTitle: 'Xóa tài khoản?',
    deletionHelp: 'Tài khoản và nội dung cá nhân sẽ bị xóa. Hồ sơ thanh toán bắt buộc có thể được giữ lại.',
    aiConsentTitle: 'Cho phép nhà cung cấp AI xử lý tác vụ?',
    aiConsentHelp:
      'Atum gửi các tin nhắn và tệp bạn chọn đến nhà cung cấp AI bên thứ ba để trả lời và thực hiện tác vụ của bạn.',
    allow: 'Cho phép',
    notNow: 'Để sau',
    noPurchasesTitle: 'Chưa thể mua hàng',
    noPurchasesHelp: 'Bạn có thể xem số dư tại đây.',
    purchaseTitle: 'Mua Proton',
    purchaseHelp: 'Thanh toán bằng phương thức thanh toán của Tài khoản Apple.',
    purchasePending: 'Giao dịch mua đang chờ xử lý.',
    purchaseCancelled: 'Đã hủy giao dịch mua.',
    purchaseCreditPending: 'Đã nhận thanh toán. Số dư vẫn đang được xác nhận.',
    purchaseComplete: 'Proton của bạn đã sẵn sàng.',
    restorePurchases: 'Khôi phục số dư',
    outOfProtons: 'Bạn đã hết Proton. Bản nháp được giữ lại.',
    retry: 'Thử lại',
    recoverOldMessages: 'Nhập khóa khôi phục để xem tin nhắn cũ',
    newMessageNotification: 'Tin nhắn mới',
    notificationPermissionHelp: 'Bật thông báo để biết khi trợ lý trả lời.',
    storeEmpty: 'Chưa có gì ở đây.',
    photoLibraryAddUsage: 'Atum lưu ảnh bạn chọn vào Thư viện ảnh.',
    microphoneUsage: 'Atum sử dụng micro của bạn để ghi lại ghi chú thoại và thu âm giọng nói.',
    speechRecognitionUsage: 'Atum dùng nhận dạng giọng nói để chuyển lời bạn nói thành chữ trong khung soạn tin.',
    deletionTimeline: 'Chúng tôi cố gắng hoàn tất trong 24 giờ. Việc xóa luôn hoàn tất trong vòng 30 ngày.',
    deletionBalance: (amount: string) => `Số dư của bạn: ${amount} Proton`,
    deletionRefundEligible: 'Một giao dịch mua có thể đủ điều kiện hoàn tiền. Nếu muốn hoàn tiền, bạn có thể yêu cầu trước khi xóa tài khoản.',
    deletionRefundAction: 'Yêu cầu hoàn tiền',
    deletionBlockedTitle: 'Trước khi xóa tài khoản',
    deletionConfirmBody: 'Bạn không thể hoàn tác. Bạn sẽ bị đăng xuất và không thể đăng nhập lại vào tài khoản này. Mọi mục trong “Nội dung sẽ xóa” sẽ bị xóa, còn các mục trong “Nội dung được giữ” được giữ lại như đã nêu.',
    deletionReauthWrongAccount: 'Lần đăng nhập đó vào một tài khoản khác. Hãy đăng nhập bằng tài khoản bạn muốn xóa.',
    deletionSubmitting: 'Đang gửi yêu cầu xóa…',
    deletionUnconfirmed: 'Chưa xác nhận được yêu cầu của bạn. Tài khoản có thể đã được lên lịch xóa. Hãy thử lại để kiểm tra. Thử lại sẽ không gửi thêm yêu cầu thứ hai.',
    deletionAlreadyRequested: 'Tài khoản này đã được yêu cầu xóa.',
    deletionUnavailable: 'Hiện chưa thể xóa tài khoản. Hãy thử lại sau.',
    deletionRateLimited: 'Bạn đã thử quá nhiều lần. Hãy đợi một lát rồi thử lại.',
    deletionFailed: 'Chưa gửi được yêu cầu xóa. Chưa có gì thay đổi. Hãy thử lại.',
    deletionStatusFailed: 'Không tải được thông tin xóa tài khoản. Hãy thử lại.',
    deletionCompletesBy: (date: string) => `Hoàn tất chậm nhất vào ${date}`,
    deletionCheckProgress: 'Kiểm tra tiến độ',
    deletionProgressCheckFailed: 'Không kiểm tra được tiến độ. Quá trình xóa vẫn tiếp tục. Hãy thử lại sau.',
    deletionCompleteBody: 'Bạn có thể đóng màn hình này.',
    deletionContact: `Mất dấu yêu cầu xóa hoặc có thắc mắc? Hãy viết cho ${privacyMailbox}.`,
    signInAppleUnavailable: 'Hiện chưa thể Đăng nhập bằng Apple. Hãy thử lại sau hoặc dùng cách đăng nhập khác.',
    signInAppleRefused: 'Apple chưa hoàn tất đăng nhập. Hãy thử lại.',
    signInEmailInUseTitle: 'Bạn đã có tài khoản Atum',
    signInEmailInUseBody: 'Email này đã thuộc về một tài khoản Atum. Hãy đăng nhập vào tài khoản đó, rồi kết nối Apple trong Cài đặt › Tài khoản.',
    signInEmailInUseAction: 'Đăng nhập vào tài khoản của bạn',
    signInMethodsTitle: 'Cách đăng nhập đã kết nối',
    signInMethodsHelp: 'Bạn có thể đăng nhập vào tài khoản này bằng bất kỳ cách nào đã kết nối.',
    signInMethodConnected: 'Đã kết nối',
    connectApple: 'Kết nối Apple',
    appleLinkTitle: 'Kết nối Apple với tài khoản này?',
    appleLinkBody: 'Bạn sẽ có thể đăng nhập vào tài khoản Atum này bằng Apple. Cách đăng nhập hiện tại vẫn dùng được.',
    appleLinkDone: 'Đã kết nối Apple. Giờ bạn có thể đăng nhập bằng Apple.',
    appleLinkTaken: 'Tài khoản Apple này đã được kết nối với một tài khoản Atum khác. Chưa có gì thay đổi.',
    appleLinkWrongAccount: 'Lần đăng nhập đó vào một tài khoản Atum khác. Chưa kết nối gì. Hãy thử lại khi đang đăng nhập vào tài khoản này.',
    appleLinkFailed: 'Chưa kết nối được Apple. Hãy thử lại.',
    signInFinishingAccount: 'Đang hoàn tất đăng nhập bằng tài khoản Atum',
    signInFinishAccount: 'Hoàn tất đăng nhập tài khoản',
    productPrice: (amount: string, price: string) => `${amount} Proton · ${price}`
  },
  ja: {
    opening: 'Atum を開いています',
    signingIn: 'ログインしています',
    notificationsOn: 'オン',
    notificationsOff: 'オフ',
    signOutTitle: 'この iPhone からサインアウトしますか？',
    signOutBody: 'チャットはアカウントに残ります。',
    restoreDone: '以前のメッセージを開けるようになりました。',
    signInWithApple: 'Apple で続ける',
    trustThisPhone: 'この iPhone を信頼する',
    whoAnswers: '応答する場所',
    whoAnswersCloud: 'アシスタントはクラウドで応答します。',
    whoAnswersMac: 'アシスタントはあなたの Mac で応答します。',
    offline: 'オフラインです。下書きは保存されています。',
    notReady: 'アシスタントはまだ準備ができていません。',
    unverified: '送信する前にこの iPhone を検証してください。',
    undecryptable: 'このデバイスには復旧が必要です。',
    genericNotification: '新しいメッセージがあります',
    notificationTitle: '通知を許可しますか？',
    notificationHelp: '返信が届くと通知します。送信者やメッセージの内容は表示しません。',
    recoveryTitle: '復旧キーを安全に保管',
    phoneFirstRecoveryHelp: '復旧キーはこの iPhone に保存されます。最初の結果の後にコピーを保存できます。',
    saveRecoveryBeforeSignOut:
      'このキーで、次回ログイン時に以前のメッセージを開けます。先に安全な場所へコピーを保存してください。',
    revocationUnconfirmed: 'この端末ではサインアウトしました。リモートでの取り消しは未確認です。',
    deletionTitle: 'アカウントを削除しますか？',
    deletionHelp: 'アカウントと個人コンテンツは削除されます。必要な請求記録は保持される場合があります。',
    aiConsentTitle: 'AI プロバイダーによるタスク処理を許可しますか？',
    aiConsentHelp:
      'Atum は選択したメッセージとファイルを第三者の AI プロバイダーに送り、回答やタスクの実行に使用します。',
    allow: '許可',
    notNow: 'あとで',
    noPurchasesTitle: '購入はまだ利用できません',
    noPurchasesHelp: 'ここで残高を確認できます。',
    purchaseTitle: 'Protons を購入',
    purchaseHelp: 'Apple Account のお支払い方法を使用します。',
    purchasePending: '購入は保留中です。',
    purchaseCancelled: '購入をキャンセルしました。',
    purchaseCreditPending: '支払いを受け取りました。残高を確認しています。',
    purchaseComplete: 'Protons が利用できます。',
    restorePurchases: '残高を復元',
    outOfProtons: 'Protons がありません。下書きは保存されています。',
    retry: '再試行',
    recoverOldMessages: '復旧キーを入力して以前のメッセージを表示',
    newMessageNotification: '新しいメッセージ',
    notificationPermissionHelp: '通知をオンにすると、アシスタントが返信したときにわかります。',
    storeEmpty: 'まだ何もありません。',
    photoLibraryAddUsage: 'Atum は選択した写真を写真ライブラリに保存します。',
    microphoneUsage: 'Atumは、ボイスメモの録音と音声の収録にマイクを使用します。',
    speechRecognitionUsage: 'Atum は、話した内容をメッセージ欄のテキストに変換するために音声認識を使用します。',
    deletionTimeline: '24 時間以内の完了を目指しています。削除は必ず 30 日以内に完了します。',
    deletionBalance: (amount: string) => `残高：${amount} Protons`,
    deletionRefundEligible: '返金の対象となる可能性のある購入があります。返金をご希望の場合は、削除する前に申請できます。',
    deletionRefundAction: '返金を申請',
    deletionBlockedTitle: 'アカウントを削除する前に',
    deletionConfirmBody: 'この操作は取り消せません。サインアウトされ、このアカウントには二度とサインインできなくなります。「削除される項目」の内容は削除され、「保持される項目」の内容は記載のとおり保持されます。',
    deletionReauthWrongAccount: '別のアカウントにサインインしました。削除したいアカウントでサインインしてください。',
    deletionSubmitting: '削除を申請しています…',
    deletionUnconfirmed: '申請を確認できませんでした。アカウントの削除がすでに予定されている可能性があります。もう一度お試しいただくと確認できます。再試行しても申請が二重になることはありません。',
    deletionAlreadyRequested: 'このアカウントの削除はすでに申請されています。',
    deletionUnavailable: '現在アカウントを削除できません。しばらくしてからもう一度お試しください。',
    deletionRateLimited: '試行回数が多すぎます。少し待ってから、もう一度お試しください。',
    deletionFailed: '削除は申請されませんでした。変更は行われていません。もう一度お試しください。',
    deletionStatusFailed: '削除の詳細を読み込めませんでした。もう一度お試しください。',
    deletionCompletesBy: (date: string) => `${date} までに完了`,
    deletionCheckProgress: '進行状況を確認',
    deletionProgressCheckFailed: '進行状況を確認できませんでした。削除は続行されます。しばらくしてからもう一度お試しください。',
    deletionCompleteBody: 'この画面は閉じてかまいません。',
    deletionContact: `削除の状況がわからない場合や質問がある場合は、${privacyMailbox} までご連絡ください。`,
    signInAppleUnavailable: '現在「Appleでサインイン」は利用できません。しばらくしてからもう一度お試しいただくか、別の方法でサインインしてください。',
    signInAppleRefused: 'Apple でのサインインが完了しませんでした。もう一度お試しください。',
    signInEmailInUseTitle: 'Atum アカウントをすでにお持ちです',
    signInEmailInUseBody: 'このメールアドレスはすでに Atum アカウントで使われています。そのアカウントにサインインしてから、設定 › アカウントで Apple を接続してください。',
    signInEmailInUseAction: 'アカウントにサインイン',
    signInMethodsTitle: '接続済みのサインイン方法',
    signInMethodsHelp: '接続済みのどの方法でも、このアカウントにサインインできます。',
    signInMethodConnected: '接続済み',
    connectApple: 'Apple を接続',
    appleLinkTitle: 'このアカウントに Apple を接続しますか？',
    appleLinkBody: 'この Atum アカウントに Apple でサインインできるようになります。現在のサインイン方法も引き続き使えます。',
    appleLinkDone: 'Apple を接続しました。Apple でサインインできるようになりました。',
    appleLinkTaken: 'この Apple アカウントはすでに別の Atum アカウントに接続されています。変更は行われていません。',
    appleLinkWrongAccount: '別の Atum アカウントにサインインしました。何も接続されていません。このアカウントにサインインした状態で、もう一度お試しください。',
    appleLinkFailed: 'Apple を接続できませんでした。もう一度お試しください。',
    signInFinishingAccount: 'Atum アカウントでのサインインを完了しています',
    signInFinishAccount: 'アカウントのサインインを完了',
    productPrice: (amount: string, price: string) => `${amount} Protons · ${price}`
  },
  zh: {
    opening: '正在打开 Atum',
    signingIn: '正在登录',
    notificationsOn: '已开启',
    notificationsOff: '已关闭',
    signOutTitle: '要退出这台 iPhone 上的账号吗？',
    signOutBody: '聊天记录仍会保留在你的账号中。',
    restoreDone: '旧消息已恢复。',
    signInWithApple: '通过 Apple 继续',
    trustThisPhone: '信任这台 iPhone',
    whoAnswers: '谁会回答',
    whoAnswersCloud: '助手在云端回答。',
    whoAnswersMac: '助手在你的 Mac 上回答。',
    offline: '你已离线。草稿已保留。',
    notReady: '助手尚未准备好。',
    unverified: '发送前请验证这台 iPhone。',
    undecryptable: '这台设备需要恢复。',
    genericNotification: '你有新消息',
    notificationTitle: '允许通知？',
    notificationHelp: '收到回复时通知你。通知不显示发送者或消息内容。',
    recoveryTitle: '妥善保存恢复密钥',
    phoneFirstRecoveryHelp: '恢复密钥保存在这台 iPhone 上。首次获得结果后，你可以保存一份副本。',
    saveRecoveryBeforeSignOut: '此密钥可在你下次登录时重新打开旧消息。请先在安全的位置保存一份副本。',
    revocationUnconfirmed: '已在此设备退出登录；远程撤销尚未确认。',
    deletionTitle: '删除账号？',
    deletionHelp: '你的账号和个人内容将被删除。法律要求的账单记录可能会保留。',
    aiConsentTitle: '允许 AI 提供商处理你的任务？',
    aiConsentHelp: 'Atum 会将你选择的消息和文件发送给第三方 AI 提供商，用于回答和执行你的任务。',
    allow: '允许',
    notNow: '暂不',
    noPurchasesTitle: '暂时无法购买',
    noPurchasesHelp: '你可以在这里查看余额。',
    purchaseTitle: '购买 Proton',
    purchaseHelp: '使用 Apple 账户的付款方式支付。',
    purchasePending: '购买正在等待处理。',
    purchaseCancelled: '已取消购买。',
    purchaseCreditPending: '已收到付款。正在确认余额。',
    purchaseComplete: '你的 Proton 已到账。',
    restorePurchases: '恢复余额',
    outOfProtons: 'Proton 已用完。草稿已保留。',
    retry: '重试',
    recoverOldMessages: '输入恢复密钥以查看旧消息',
    newMessageNotification: '新消息',
    notificationPermissionHelp: '开启通知，助手回复时就能知道。',
    storeEmpty: '这里还没有内容。',
    photoLibraryAddUsage: 'Atum 会将你选择的照片保存到照片图库。',
    microphoneUsage: 'Atum 使用您的麦克风录制语音笔记和收录语音音频。',
    speechRecognitionUsage: 'Atum 会使用语音识别将你说的话转换为消息框中的文字。',
    deletionTimeline: '我们力争在 24 小时内完成。删除最迟会在 30 天内完成。',
    deletionBalance: (amount: string) => `你的余额：${amount} Proton`,
    deletionRefundEligible: '有一笔购买可能符合退款条件。如果你想退款，可以在删除账号前申请。',
    deletionRefundAction: '申请退款',
    deletionBlockedTitle: '删除账号之前',
    deletionConfirmBody: '此操作无法撤销。你将被退出登录，并且无法再登录此账号。“将删除的内容”中列出的内容将被删除，“保留的内容”中列出的内容会按说明保留。',
    deletionReauthWrongAccount: '登录的是另一个账号。请使用你要删除的账号登录。',
    deletionSubmitting: '正在提交删除请求…',
    deletionUnconfirmed: '无法确认你的请求。你的账号可能已安排删除。请重试以确认。重试不会提交第二个请求。',
    deletionAlreadyRequested: '此账号已提交删除请求。',
    deletionUnavailable: '目前无法删除账号。请稍后重试。',
    deletionRateLimited: '尝试次数过多。请稍候再试。',
    deletionFailed: '未能提交删除请求。没有任何更改。请重试。',
    deletionStatusFailed: '无法加载删除详情。请重试。',
    deletionCompletesBy: (date: string) => `最迟 ${date} 完成`,
    deletionCheckProgress: '查看进度',
    deletionProgressCheckFailed: '无法查看进度。删除仍在继续。请稍后重试。',
    deletionCompleteBody: '你可以关闭此页面。',
    deletionContact: `找不到删除进度或有疑问？请发邮件至 ${privacyMailbox}。`,
    signInAppleUnavailable: '“通过 Apple 登录”目前不可用。请稍后重试，或使用其他方式登录。',
    signInAppleRefused: 'Apple 未完成登录。请重试。',
    signInEmailInUseTitle: '你已有 Atum 账号',
    signInEmailInUseBody: '此邮箱已属于一个 Atum 账号。请登录该账号，然后在“设置 › 账号”中连接 Apple。',
    signInEmailInUseAction: '登录你的账号',
    signInMethodsTitle: '已连接的登录方式',
    signInMethodsHelp: '你可以使用任一已连接的方式登录此账号。',
    signInMethodConnected: '已连接',
    connectApple: '连接 Apple',
    appleLinkTitle: '将 Apple 连接到此账号？',
    appleLinkBody: '你将可以通过 Apple 登录此 Atum 账号。当前的登录方式仍然可用。',
    appleLinkDone: '已连接 Apple。现在你可以通过 Apple 登录。',
    appleLinkTaken: '此 Apple 账户已连接到另一个 Atum 账号。没有任何更改。',
    appleLinkWrongAccount: '登录的是另一个 Atum 账号，未连接任何内容。请在登录此账号的状态下重试。',
    appleLinkFailed: '未能连接 Apple。请重试。',
    signInFinishingAccount: '正在使用你的 Atum 账号完成登录',
    signInFinishAccount: '完成账号登录',
    productPrice: (amount: string, price: string) => `${amount} Proton · ${price}`
  },
  'zh-hant': {
    opening: '正在開啟 Atum',
    signingIn: '正在登入',
    notificationsOn: '已開啟',
    notificationsOff: '已關閉',
    signOutTitle: '要在這台 iPhone 上登出嗎？',
    signOutBody: '聊天記錄仍會保留在你的帳號中。',
    restoreDone: '舊訊息已恢復。',
    signInWithApple: '透過 Apple 繼續',
    trustThisPhone: '信任這台 iPhone',
    whoAnswers: '誰會回答',
    whoAnswersCloud: '助理在雲端回答。',
    whoAnswersMac: '助理在你的 Mac 上回答。',
    offline: '你已離線。草稿已保留。',
    notReady: '助理尚未準備好。',
    unverified: '傳送前請驗證這台 iPhone。',
    undecryptable: '這台裝置需要復原。',
    genericNotification: '你有新訊息',
    notificationTitle: '允許通知？',
    notificationHelp: '收到回覆時通知你。通知不顯示傳送者或訊息內容。',
    recoveryTitle: '妥善保存復原金鑰',
    phoneFirstRecoveryHelp: '復原金鑰儲存在這台 iPhone 上。首次獲得結果後，你可以儲存一份副本。',
    saveRecoveryBeforeSignOut: '這把金鑰可在你下次登入時重新開啟舊訊息。請先在安全的位置儲存一份副本。',
    revocationUnconfirmed: '已在此裝置登出；遠端撤銷尚未確認。',
    deletionTitle: '刪除帳號？',
    deletionHelp: '你的帳號和個人內容將被刪除。法律要求的帳單記錄可能會保留。',
    aiConsentTitle: '允許 AI 供應商處理你的任務？',
    aiConsentHelp: 'Atum 會將你選擇的訊息和檔案傳送給第三方 AI 供應商，用於回答和執行你的任務。',
    allow: '允許',
    notNow: '暫不',
    noPurchasesTitle: '暫時無法購買',
    noPurchasesHelp: '你可以在這裡查看餘額。',
    purchaseTitle: '購買 Proton',
    purchaseHelp: '使用 Apple 帳號的付款方式支付。',
    purchasePending: '購買正在等待處理。',
    purchaseCancelled: '已取消購買。',
    purchaseCreditPending: '已收到付款。正在確認餘額。',
    purchaseComplete: '你的 Proton 已入帳。',
    restorePurchases: '恢復餘額',
    outOfProtons: 'Proton 已用完。草稿已保留。',
    retry: '重試',
    recoverOldMessages: '輸入復原金鑰以查看舊訊息',
    newMessageNotification: '新訊息',
    notificationPermissionHelp: '開啟通知，助理回覆時就能知道。',
    storeEmpty: '這裡還沒有內容。',
    photoLibraryAddUsage: 'Atum 會將你選擇的照片儲存到照片圖庫。',
    microphoneUsage: 'Atum 使用您的麥克風錄製語音筆記與收錄語音音訊。',
    speechRecognitionUsage: 'Atum 會使用語音辨識將你說的話轉換為訊息框中的文字。',
    deletionTimeline: '我們力求在 24 小時內完成。刪除最遲會在 30 天內完成。',
    deletionBalance: (amount: string) => `你的餘額：${amount} Proton`,
    deletionRefundEligible: '有一筆購買可能符合退款條件。如果你想退款，可以在刪除帳號前申請。',
    deletionRefundAction: '申請退款',
    deletionBlockedTitle: '刪除帳號之前',
    deletionConfirmBody: '此操作無法復原。你將被登出，並且無法再登入此帳號。「將刪除的內容」中列出的內容將被刪除，「保留的內容」中列出的內容會按說明保留。',
    deletionReauthWrongAccount: '登入的是另一個帳號。請使用你要刪除的帳號登入。',
    deletionSubmitting: '正在送出刪除要求…',
    deletionUnconfirmed: '無法確認你的要求。你的帳號可能已排定刪除。請重試以確認。重試不會送出第二個要求。',
    deletionAlreadyRequested: '此帳號已送出刪除要求。',
    deletionUnavailable: '目前無法刪除帳號。請稍後重試。',
    deletionRateLimited: '嘗試次數過多。請稍候再試。',
    deletionFailed: '未能送出刪除要求。沒有任何變更。請重試。',
    deletionStatusFailed: '無法載入刪除詳情。請重試。',
    deletionCompletesBy: (date: string) => `最遲 ${date} 完成`,
    deletionCheckProgress: '查看進度',
    deletionProgressCheckFailed: '無法查看進度。刪除仍在繼續。請稍後重試。',
    deletionCompleteBody: '你可以關閉此頁面。',
    deletionContact: `找不到刪除進度或有疑問？請寄信至 ${privacyMailbox}。`,
    signInAppleUnavailable: '「使用 Apple 登入」目前無法使用。請稍後重試，或使用其他方式登入。',
    signInAppleRefused: 'Apple 未完成登入。請重試。',
    signInEmailInUseTitle: '你已有 Atum 帳號',
    signInEmailInUseBody: '此電子郵件已屬於一個 Atum 帳號。請登入該帳號，然後在「設定 › 帳號」中連結 Apple。',
    signInEmailInUseAction: '登入你的帳號',
    signInMethodsTitle: '已連結的登入方式',
    signInMethodsHelp: '你可以使用任一已連結的方式登入此帳號。',
    signInMethodConnected: '已連結',
    connectApple: '連結 Apple',
    appleLinkTitle: '將 Apple 連結到此帳號？',
    appleLinkBody: '你將可以透過 Apple 登入此 Atum 帳號。目前的登入方式仍可使用。',
    appleLinkDone: '已連結 Apple。現在你可以透過 Apple 登入。',
    appleLinkTaken: '此 Apple 帳號已連結到另一個 Atum 帳號。沒有任何變更。',
    appleLinkWrongAccount: '登入的是另一個 Atum 帳號，未連結任何內容。請在登入此帳號的狀態下重試。',
    appleLinkFailed: '未能連結 Apple。請重試。',
    signInFinishingAccount: '正在使用你的 Atum 帳號完成登入',
    signInFinishAccount: '完成帳號登入',
    productPrice: (amount: string, price: string) => `${amount} Proton · ${price}`
  }
}

// The iPhone chat revamp's first build (S1, atum-mobile plan 2026-10-10 §1 and §3.10). Only the
// words no exported table already says: the phone also reads chat-copy's message actions and
// delivery words, and a few shared i18n words. Which key shows where:
//  The keys the phone codes against are
// listed in packages/mobile-design-exports/phone-chat-keys.json, so none can vanish unseen.
// Chats feel like messaging: no working or status words here, and no purchase call to action.
const phoneChatEn = {
  // A small label under a message a person changed. Agent and bot edits show no label.
  edited: 'edited',
  // The long-press item on an answer that opens a sheet of selectable text.
  selectText: 'Select text',
  // The jump pill while scrolled up; with no new messages it is an arrow with this label.
  newMessages: (count: number) => (count === 1 ? '1 new message' : `${count} new messages`),
  jumpToLatest: 'Go to the latest message',
  // The quiet line where unread messages start.
  readMarker: 'New messages',
  // A message that cannot show its content, one line each (ChatItem.PlaceholderReason).
  placeholder: {
    unsupported: 'This kind of message can’t be shown yet.',
    redacted: 'This message was deleted.',
    undecryptableOldHistory: 'This older message isn’t on this iPhone.',
    undecryptable: 'This message can’t be opened.'
  },
  // What an image box and a file row are, for screen readers.
  photo: 'Photo',
  file: 'File',
  // Under my newest message in an assistant chat after 10 minutes with no answer.
  noAnswer: 'No reply yet.',
  composerPlaceholder: (name: string) => `Message ${name}`,
  // A quote whose original message cannot be loaded.
  quoteUnavailable: 'The original message isn’t available.',
  // A payment link tapped on iPhone: nothing opens, and nothing points to buying elsewhere.
  linkHeld: 'This link can’t be opened on iPhone yet.',
  // What VoiceOver says when a message arrives while following the chat.
  incomingAnnouncement: (name: string, text: string) => `${name}: ${text}`,
  home: {
    justNow: 'Just now',
    preview: {
      byline: (name: string, text: string) => `${name}: ${text}`,
      photo: '📷 Photo',
      video: '🎬 Video',
      audio: '🎵 Audio',
      file: '📎 File',
      fileNamed: (name: string) => `📎 ${name}`,
      sticker: 'Sticker',
      waiting: '🔒 Waiting for this message',
      invite: 'Invited you to chat'
    },
    declineInvite: 'Decline invitation',
    mentions: 'Mentions you',
    newMessages: 'New messages',
    muted: 'Notifications off',
    pinned: 'Pinned',
    emptyTitle: 'Your assistant will be here',
    emptyBody: 'Atum is setting up your assistant. It shows up here as soon as it’s ready.'
  },
  info: {
    open: 'Show details',
    kindAssistant: 'Your assistant',
    memberCount: (count: number) => `${count} members`,
    assistantAccessTitle: 'Your assistant can read',
    assistantAccessPlain:
      'Messages in this chat, including other people’s messages in groups, even while your phone and computer are off. Your model provider processes the content, and your assistant may remember it. You can end future reads for this chat whenever you like; that does not undo earlier reads.',
    assistantAccessEncrypted: 'Room details only, not message text. Turning this protection on does not undo earlier reads.'
  },
  media: {
    photoNumber: (n: number) => `Photo ${n}`,
    removePhoto: (n: number) => `Remove photo ${n}`,
    previewHint: 'Preview',
    openPhotoHint: 'View photo',
    openFileHint: 'Open file',
    share: 'Share',
    cancelUpload: 'Cancel',
    uploadProgress: (n: number) => `${n}% uploaded`,
    loadFailed: 'Couldn’t load. Tap to try again.',
    originalFailed: 'Couldn’t load the full photo.',
    tooLargePhoto: 'This photo is too large to send.',
    tooLargeFile: 'This file is too large to send. Choose a smaller file.',
    tooLargeSome: (n: number) => `${n} files were too large to add.`,
    tooMany: (n: number) => `Up to ${n} photos or files at a time.`,
    unreadable: 'Couldn’t open this file. Try another one.',
    kind: {
      pdf: 'PDF',
      document: 'Document',
      spreadsheet: 'Spreadsheet',
      presentation: 'Presentation',
      archive: 'Archive',
      video: 'Video',
      audio: 'Audio'
    }
  },
  appBot: {
    notice: {
      needs_setup: (app: string) => `${app} hasn’t answered because you haven’t started.`,
      needs_intake: withAppName('en', (app: string) => `${app} needs a few details from you before answering.`),
      allowance_exhausted: (app: string) => `You’ve used all your messages with ${app}.`,
      unverified_sender: (app: string) => `${app} couldn’t read this. Please resend.`,
      link_pending: (app: string) => `${app} is finishing your account connection. Please send again in a minute.`,
      busy: (app: string) => `${app} is still answering your previous message. Please send again in a few seconds.`,
      rate_limited: 'Too many messages just now. Please wait a few minutes and try again.',
      app_unavailable: (app: string) => `${app} is temporarily unavailable. Please try again in a few minutes.`,
      app_timeout: (app: string) => `${app} took longer than usual, so the answer could not be posted.`,
      outcome_unknown: (app: string) => `${app} may have received this message, but its answer didn't make it back here. The message may have been counted, and Atum is checking. If no answer reaches you, email support@atumplatform.com.`,
      missed_while_offline: (app: string) => `${app} was away when you sent this. Please send it again.`,
      sent_before_link: (app: string) => `${app} is now connected to your account. This message was sent before that, so please send it again.`,
      unsupported_content: (app: string) => `${app} can only read text messages for now.`,
      message_too_long: (app: string) => `That message is too long for ${app}. Please split it and send it again.`,
      cannot_read: (app: string) => `${app} couldn’t read this message. Please update Atum and send it again.`,
      andy_group_declined: withAppName('en', (app: string) => `${app} only chats one-on-one for now. You can message ${app} here.`),
      joined: (app: string) => `${app} is here. Mention @${app} or reply to ${app} to ask. ${app} uses only that message and one message you choose to quote; each question counts against the asker’s own ${app} messages.`,
      now_group: withAppName('en', (app: string) => `This is now a group. ${app} answers only when mentioned or replied to, and uses no one’s personal details or memory here.`),
      andy_leaving: withAppName('en', (app: string) => `${app} only chats one-on-one, so ${app} is leaving this chat. You can message ${app} privately anytime.`),
      groups_unavailable: withAppName('en', (app: string) => `${app} only chats one-on-one. Open a private chat with ${app}.`),
      direct_only_leaving: withAppName('en', (app: string) => `${app} only chats one-on-one, so ${app} is leaving this chat. You can message ${app} privately anytime.`)
    },
      onboarding: {
        consent: (app: string) => `${app} will receive your name and the content you share in this conversation so it can answer you.`,
        connecting: (app: string) => `Connecting to ${app}…`,
        failure: (_app: string) => 'That didn’t work.',
        moonTermsURL: 'https://moon.atumplatform.com/chinh-sach/dieu-khoan-ai-va-du-lieu',
        andyTermsURL: 'https://andy.atumplatform.com/terms',
        birth: {
          preferredName: 'Preferred name',
          date: 'Birth date',
          time: 'Birth time',
          timeHelper: 'An approximate time is okay.',
          city: 'Birth city',
          gender: 'Gender',
          genderMale: 'Male',
          genderFemale: 'Female'
        },
        readings: 'Readings'
      },
      fillIn: 'Fill in details',
      continueOnMac: {
      title: 'Continue in Atum on your computer',
      setupBody: (app: string) => `Start in your ${app} chat on the computer; then chat here.`,
      routeBody: (app: string) => `This part of ${app} opens on your computer.`
    },
    gotIt: 'Got it',
    roomFailed: (app: string) => `Couldn’t open your chat with ${app}.`
  }
}

export const mobileChatCopy: Record<Locale, typeof phoneChatEn> = {
  en: phoneChatEn,
  vi: {
    edited: 'đã sửa',
    selectText: 'Chọn văn bản',
    newMessages: count => `${count} tin nhắn mới`,
    jumpToLatest: 'Đến tin nhắn mới nhất',
    readMarker: 'Tin nhắn mới',
    placeholder: {
      unsupported: 'Chưa hiển thị được loại tin nhắn này.',
      redacted: 'Tin nhắn đã bị xóa.',
      undecryptableOldHistory: 'Tin nhắn cũ không có trên iPhone này.',
      undecryptable: 'Không mở được tin nhắn này.'
    },
    photo: 'Ảnh',
    file: 'Tệp',
    noAnswer: 'Chưa có câu trả lời.',
    composerPlaceholder: name => `Nhắn cho ${name}`,
    quoteUnavailable: 'Không xem được tin nhắn gốc.',
    linkHeld: 'Liên kết này chưa mở được trên iPhone.',
    incomingAnnouncement: (name, text) => `${name}: ${text}`,
    home: {
      justNow: 'Vừa xong',
      preview: {
        byline: (name, text) => `${name}: ${text}`,
        photo: '📷 Ảnh',
        video: '🎬 Video',
        audio: '🎵 Âm thanh',
        file: '📎 Tệp',
        fileNamed: name => `📎 ${name}`,
        sticker: 'Nhãn dán',
        waiting: '🔒 Đang chờ tin nhắn',
        invite: 'Mời bạn trò chuyện'
      },
      declineInvite: 'Từ chối lời mời',
      mentions: 'Nhắc đến bạn',
      newMessages: 'Có tin nhắn mới',
      muted: 'Đã tắt thông báo',
      pinned: 'Đã ghim',
      emptyTitle: 'Trợ lý của bạn sẽ ở đây',
      emptyBody: 'Atum đang tạo trợ lý cho bạn. Trợ lý sẽ hiện ở đây ngay khi sẵn sàng.'
    },
    info: {
      open: 'Xem thông tin',
      kindAssistant: 'Trợ lý của bạn',
      memberCount: count => `${count} thành viên`,
      assistantAccessTitle: 'Trợ lý của bạn có thể đọc',
      assistantAccessPlain:
        'Tin nhắn trong cuộc trò chuyện này, gồm cả tin nhắn của người khác trong nhóm, kể cả khi điện thoại và máy tính của bạn đang tắt. Nhà cung cấp mô hình xử lý nội dung và trợ lý có thể ghi nhớ. Bạn có thể cho trợ lý ngừng đọc tin nhắn mới trong cuộc trò chuyện này bất cứ lúc nào; việc này không hoàn tác những gì đã đọc trước đó.',
      assistantAccessEncrypted:
        'Chỉ thông tin phòng, không phải nội dung tin nhắn. Bật bảo vệ không hoàn tác những gì đã đọc trước đó.'
    },
    media: {
      photoNumber: n => `Ảnh ${n}`,
      removePhoto: n => `Bỏ ảnh ${n}`,
      previewHint: 'Xem trước',
      openPhotoHint: 'Xem ảnh',
      openFileHint: 'Mở tệp',
      share: 'Chia sẻ',
      cancelUpload: 'Hủy gửi',
      uploadProgress: n => `Đã tải lên ${n}%`,
      loadFailed: 'Chưa tải được. Chạm để thử lại.',
      originalFailed: 'Chưa tải được ảnh gốc.',
      tooLargePhoto: 'Ảnh này lớn quá để gửi.',
      tooLargeFile: 'Tệp này lớn quá để gửi. Bạn chọn tệp nhỏ hơn nhé.',
      tooLargeSome: n => `${n} tệp lớn quá nên chưa được thêm.`,
      tooMany: n => `Mỗi lần gửi được tối đa ${n} ảnh hoặc tệp.`,
      unreadable: 'Chưa mở được tệp này. Bạn thử tệp khác nhé.',
      kind: {
        pdf: 'PDF',
        document: 'Tài liệu',
        spreadsheet: 'Bảng tính',
        presentation: 'Bản trình chiếu',
        archive: 'Tệp nén',
        video: 'Video',
        audio: 'Âm thanh'
      }
    },
    appBot: {
      notice: {
        needs_setup: app => `${app} chưa trả lời vì bạn chưa bắt đầu.`,
        needs_intake: withAppName('vi', app => `${app} cần thêm vài thông tin của bạn trước khi trả lời.`),
        allowance_exhausted: app => `Bạn đã dùng hết lượt nhắn với ${app}.`,
        unverified_sender: app => `${app} chưa đọc được tin nhắn này. Bạn gửi lại nhé.`,
        link_pending: app => `${app} đang hoàn tất kết nối tài khoản của bạn. Bạn gửi lại sau một phút nhé.`,
        busy: app => `${app} vẫn đang trả lời tin trước của bạn. Bạn gửi lại sau ít giây nhé.`,
        rate_limited: 'Bạn đang nhắn hơi nhanh. Bạn đợi vài phút rồi gửi lại nhé.',
        app_unavailable: app => `${app} đang tạm gián đoạn. Bạn thử lại sau ít phút nhé.`,
        app_timeout: app => `${app} trả lời lâu hơn bình thường nên chưa gửi được câu trả lời. Nếu lượt nhắn đã bị trừ mà không có câu trả lời, hãy liên hệ support@atumplatform.com.`,
        outcome_unknown: app => `${app} có thể đã nhận tin này nhưng câu trả lời không về được đây. Lượt nhắn có thể đã được tính và Atum đang kiểm tra lại. Nếu bạn không nhận được câu trả lời, hãy báo support@atumplatform.com.`,
        missed_while_offline: app => `Xin lỗi, ${app} tạm vắng lúc bạn nhắn. Bạn gửi lại tin nhắn nhé.`,
        sent_before_link: app => `${app} đã kết nối với tài khoản của bạn. Tin này được gửi trước khi kết nối, bạn gửi lại nhé.`,
        unsupported_content: app => `${app} hiện chỉ đọc được tin nhắn chữ.`,
        message_too_long: app => `Tin nhắn dài quá để ${app} đọc. Bạn chia nhỏ rồi gửi lại nhé.`,
        cannot_read: app => `${app} chưa đọc được tin nhắn này. Bạn cập nhật Atum rồi gửi lại nhé.`,
        andy_group_declined: withAppName('vi', app => `${app} chỉ trò chuyện riêng nên chưa thể vào nhóm. Bạn cứ nhắn cho ${app} ở đây nhé.`),
        joined: app => `${app} đã vào nhóm. Nhắc @${app} hoặc trả lời tin của ${app} để hỏi. ${app} chỉ dùng tin nhắn đó và một tin bạn chọn trích dẫn; mỗi câu hỏi tính vào lượt ${app} của chính người hỏi.`,
        now_group: withAppName('vi', app => `Đây giờ là nhóm. ${app} chỉ trả lời khi được nhắc hoặc khi bạn trả lời tin của ${app}, và không dùng thông tin cá nhân hay ký ức của ai ở đây.`),
        andy_leaving: withAppName('vi', app => `${app} chỉ trò chuyện riêng nên sẽ rời cuộc trò chuyện này. Bạn có thể nhắn riêng cho ${app} bất cứ lúc nào.`),
        groups_unavailable: withAppName('vi', app => `${app} chỉ trò chuyện riêng. Hãy mở chat riêng với ${app}.`),
        direct_only_leaving: withAppName('vi', app => `${app} chỉ trò chuyện riêng nên sẽ rời cuộc trò chuyện này. Bạn có thể nhắn riêng cho ${app} bất cứ lúc nào.`)
      },
      onboarding: {
        consent: (app: string) => `${app} sẽ nhận tên và nội dung bạn chia sẻ trong cuộc trò chuyện này để trả lời bạn.`,
        connecting: (app: string) => `Đang kết nối với ${app}…`,
        failure: (_app: string) => 'Chưa kết nối được.',
        moonTermsURL: 'https://moon.atumplatform.com/chinh-sach/dieu-khoan-ai-va-du-lieu',
        andyTermsURL: 'https://andy.atumplatform.com/terms',
        birth: {
          preferredName: 'Tên gọi',
          date: 'Ngày sinh',
          time: 'Giờ sinh',
          timeHelper: 'Giờ gần đúng cũng được.',
          city: 'Nơi sinh',
          gender: 'Giới tính',
          genderMale: 'Nam',
          genderFemale: 'Nữ'
        },
        readings: 'Luận giải'
      },
      fillIn: 'Điền thông tin',
      continueOnMac: {
        title: 'Tiếp tục trên Atum cho máy tính',
        setupBody: app => `Mở chat với ${app} trên Atum cho máy tính để bắt đầu. Xong một lần, bạn nhắn với ${app} ngay trên iPhone.`,
        routeBody: app => `Phần này của ${app} mở trên Atum cho máy tính.`
      },
      gotIt: 'Đã hiểu',
      roomFailed: app => `Chưa mở được cuộc trò chuyện với ${app}.`
    }
  },
  ja: {
    edited: '編集済み',
    selectText: 'テキストを選択',
    newMessages: count => `新着メッセージ ${count} 件`,
    jumpToLatest: '最新のメッセージへ',
    readMarker: '新着メッセージ',
    placeholder: {
      unsupported: 'この種類のメッセージはまだ表示できません。',
      redacted: 'このメッセージは削除されました。',
      undecryptableOldHistory: 'この古いメッセージはこの iPhone にはありません。',
      undecryptable: 'このメッセージを開けません。'
    },
    photo: '写真',
    file: 'ファイル',
    noAnswer: 'まだ返信がありません。',
    composerPlaceholder: name => `${name} にメッセージ`,
    quoteUnavailable: '元のメッセージを表示できません。',
    linkHeld: 'このリンクはまだ iPhone では開けません。',
    incomingAnnouncement: (name, text) => `${name}：${text}`,
    home: {
      justNow: 'たった今',
      preview: {
        byline: (name, text) => `${name}：${text}`,
        photo: '📷 写真',
        video: '🎬 動画',
        audio: '🎵 音声',
        file: '📎 ファイル',
        fileNamed: name => `📎 ${name}`,
        sticker: 'スタンプ',
        waiting: '🔒 メッセージを待機中',
        invite: 'チャットに招待されました'
      },
      declineInvite: '招待を辞退',
      mentions: 'あなたへのメンション',
      newMessages: '新着メッセージあり',
      muted: '通知オフ',
      pinned: 'ピン留め済み',
      emptyTitle: 'あなたのアシスタントがここに表示されます',
      emptyBody: 'Atum がアシスタントを準備しています。準備ができると、ここに表示されます。'
    },
    info: {
      open: '詳細を表示',
      kindAssistant: 'あなたのアシスタント',
      memberCount: count => `${count} 人のメンバー`,
      assistantAccessTitle: 'アシスタントが読み取れる内容',
      assistantAccessPlain:
        'このチャットのメッセージ（グループ内のほかの人のメッセージを含む）は、スマートフォンやパソコンの電源が切れている間も読み取られることがあります。モデルプロバイダーが内容を処理し、アシスタントが記憶する場合があります。このチャットでは、いつでも新しいメッセージを読み取らないようにできます。それ以前の読み取りは取り消されません。',
      assistantAccessEncrypted:
        'メッセージ本文ではなく、ルームの詳細情報のみです。保護をオンにしても、それ以前の読み取りは取り消されません。'
    },
    media: {
      photoNumber: n => `写真 ${n}`,
      removePhoto: n => `写真 ${n} を削除`,
      previewHint: 'プレビュー',
      openPhotoHint: '写真を表示',
      openFileHint: 'ファイルを開く',
      share: '共有',
      cancelUpload: '送信を中止',
      uploadProgress: n => `${n}% アップロード済み`,
      loadFailed: '読み込めませんでした。タップして再試行してください。',
      originalFailed: '元の写真を読み込めませんでした。',
      tooLargePhoto: 'この写真は大きすぎて送信できません。',
      tooLargeFile: 'このファイルは大きすぎて送信できません。小さいファイルを選んでください。',
      tooLargeSome: n => `${n} 件のファイルは大きすぎて追加できませんでした。`,
      tooMany: n => `一度に送信できるのは最大 ${n} 件の写真またはファイルです。`,
      unreadable: 'このファイルを開けませんでした。別のファイルをお試しください。',
      kind: {
        pdf: 'PDF',
        document: '書類',
        spreadsheet: '表計算',
        presentation: 'プレゼンテーション',
        archive: 'アーカイブ',
        video: '動画',
        audio: '音声'
      }
    },
    appBot: {
      notice: {
        needs_setup: app => `${app} はまだ回答していません。始めてください。`,
        needs_intake: withAppName('ja', app => `${app} が回答するには、いくつか情報の入力が必要です。`),
        allowance_exhausted: app => `${app}のメッセージを使い切りました。`,
        unverified_sender: app => `${app} はこのメッセージを読めませんでした。もう一度送信してください。`,
        link_pending: app => `${app} はアカウント接続を完了しています。1分後にもう一度送信してください。`,
        busy: app => `${app} は前のメッセージに回答中です。少し待ってからもう一度送信してください。`,
        rate_limited: '送信が速すぎます。数分待ってからもう一度送信してください。',
        app_unavailable: app => `${app} は一時的に利用できません。数分後にもう一度お試しください。`,
        app_timeout: app => `${app} の回答に時間がかかり、グループに投稿できませんでした。`,
        outcome_unknown: app => `${app} がこのメッセージを受け取った可能性がありますが、回答がここに届きませんでした。メッセージ数に数えられた可能性があり、Atum が確認しています。回答が届かない場合は support@atumplatform.com までご連絡ください。`,
        missed_while_offline: app => `${app} はメッセージ送信時に不在でした。もう一度送信してください。`,
        sent_before_link: app => `${app} は現在アカウントに接続されています。このメッセージは接続前に送られました。`,
        unsupported_content: app => `${app} は現在テキストメッセージだけを読めます。`,
        message_too_long: app => `このメッセージは${app}が読むには長すぎます。分けて送信してください。`,
        cannot_read: app => `${app} はこのメッセージを読めませんでした。Atumを更新してもう一度送信してください。`,
        andy_group_declined: withAppName('ja', app => `${app} は1対1のチャットのみ対応しています。ここで ${app} にメッセージできます。`),
        joined: app => `${app} が参加しました。@${app}へのメンションまたは${app}への返信で質問できます。${app} はそのメッセージと、あなたが選んだ引用1件だけを使います。`,
        now_group: withAppName('ja', app => `このチャットはグループになりました。${app} はメンションまたは ${app} への返信にだけ答え、ここでは誰の個人情報や記憶も使いません。`),
        andy_leaving: withAppName('ja', app => `${app} は1対1のチャットのみ対応しているため、このチャットを退出します。いつでも ${app} に個別でメッセージできます。`),
        groups_unavailable: withAppName('ja', app => `${app} は1対1のチャットのみ対応しています。プライベートチャットを開いてください。`),
        direct_only_leaving: withAppName('ja', app => `${app} は1対1のチャットのみ対応しているため、このチャットを退出します。いつでも ${app} に個別でメッセージできます。`)
      },
      onboarding: {
        consent: (app: string) => `${app}は、あなたに回答するため、この会話で共有した名前と内容を受け取ります。`,
        connecting: (app: string) => `${app}に接続しています…`,
        failure: (_app: string) => '接続できませんでした。',
        moonTermsURL: 'https://moon.atumplatform.com/chinh-sach/dieu-khoan-ai-va-du-lieu',
        andyTermsURL: 'https://andy.atumplatform.com/terms',
        birth: {
          preferredName: '呼び名',
          date: '生年月日',
          time: '出生時刻',
          timeHelper: 'おおよその時刻でも構いません。',
          city: '出生地',
          gender: '性別',
          genderMale: '男性',
          genderFemale: '女性'
        },
        readings: 'リーディング'
      },
      fillIn: '情報を入力',
      continueOnMac: {
        title: 'コンピューターの Atum で続ける',
        setupBody: app => `コンピューターの ${app} チャットで始めてください。完了後はここで${app}とチャットできます。`,
        routeBody: app => `${app} のこの部分はコンピューターで開きます。`
      },
      gotIt: 'わかりました',
      roomFailed: app => `${app} とのチャットを開けませんでした。`
    }
  },
  zh: {
    edited: '已编辑',
    selectText: '选择文本',
    newMessages: count => `${count} 条新消息`,
    jumpToLatest: '转到最新消息',
    readMarker: '新消息',
    placeholder: {
      unsupported: '暂时无法显示这类消息。',
      redacted: '此消息已删除。',
      undecryptableOldHistory: '这条旧消息不在这台 iPhone 上。',
      undecryptable: '无法打开这条消息。'
    },
    photo: '照片',
    file: '文件',
    noAnswer: '还没有回复。',
    composerPlaceholder: name => `给 ${name} 发消息`,
    quoteUnavailable: '无法查看原消息。',
    linkHeld: '这个链接暂时无法在 iPhone 上打开。',
    incomingAnnouncement: (name, text) => `${name}：${text}`,
    home: {
      justNow: '刚刚',
      preview: {
        byline: (name, text) => `${name}：${text}`,
        photo: '📷 照片',
        video: '🎬 视频',
        audio: '🎵 音频',
        file: '📎 文件',
        fileNamed: name => `📎 ${name}`,
        sticker: '贴纸',
        waiting: '🔒 正在等待消息',
        invite: '邀请你聊天'
      },
      declineInvite: '拒绝邀请',
      mentions: '提到了你',
      newMessages: '有新消息',
      muted: '通知已关闭',
      pinned: '已置顶',
      emptyTitle: '你的助手会显示在这里',
      emptyBody: 'Atum 正在为你创建助手。准备就绪后，助手会显示在这里。'
    },
    info: {
      open: '查看详情',
      kindAssistant: '你的助手',
      memberCount: count => `${count} 位成员`,
      assistantAccessTitle: '你的助手可以读取',
      assistantAccessPlain:
        '此聊天中的消息（包括群组中其他人的消息）即使在你的手机或电脑关机时也可能被读取。模型提供方会处理内容，你的助手也可能会记住。你可以随时让这个聊天不再读取新消息；这不会撤销此前的读取。',
      assistantAccessEncrypted: '只能读取房间详情，不能读取消息正文。开启保护不会撤销此前的读取。'
    },
    media: {
      photoNumber: n => `照片 ${n}`,
      removePhoto: n => `移除照片 ${n}`,
      previewHint: '预览',
      openPhotoHint: '查看照片',
      openFileHint: '打开文件',
      share: '分享',
      cancelUpload: '停止发送',
      uploadProgress: n => `已上传 ${n}%`,
      loadFailed: '无法加载。轻点重试。',
      originalFailed: '无法加载原始照片。',
      tooLargePhoto: '这张照片太大，无法发送。',
      tooLargeFile: '这个文件太大，无法发送。请选择更小的文件。',
      tooLargeSome: n => `${n} 个文件太大，无法添加。`,
      tooMany: n => `一次最多发送 ${n} 张照片或文件。`,
      unreadable: '无法打开这个文件。请换一个文件试试。',
      kind: {
        pdf: 'PDF',
        document: '文档',
        spreadsheet: '电子表格',
        presentation: '演示文稿',
        archive: '压缩文件',
        video: '视频',
        audio: '音频'
      }
    },
    appBot: {
      notice: {
        needs_setup: app => `${app} 尚未回答，因为你还没有开始。`,
        needs_intake: withAppName('zh', app => `${app} 需要你先提供一些信息才能回答。`),
        allowance_exhausted: app => `你已用完与 ${app} 的消息额度。`,
        unverified_sender: app => `${app} 无法读取这条消息。请重新发送。`,
        link_pending: app => `${app} 正在完成账户连接。请一分钟后再发送。`,
        busy: app => `${app} 仍在回复你之前的消息。请稍后再发送。`,
        rate_limited: '你发送得太快了。请等待几分钟后再发送。',
        app_unavailable: app => `${app} 暂时不可用。请稍后再试。`,
        app_timeout: app => `${app} 回复时间过长，无法发布到群组。`,
        outcome_unknown: app => `${app} 可能已收到这条消息，但回答没有送达这里。这条消息可能已被计入，Atum 正在核查。若始终没有收到回答，请联系 support@atumplatform.com。`,
        missed_while_offline: app => `${app} 在你发送时离线。请再发送一次。`,
        sent_before_link: app => `${app} 现已连接到你的账户。这条消息在连接前发送。`,
        unsupported_content: app => `${app} 目前只能读取文字消息。`,
        message_too_long: app => `这条消息太长，${app} 无法读取。请拆分后再发送。`,
        cannot_read: app => `${app} 无法读取这条消息。请更新 Atum 后再发送。`,
        andy_group_declined: withAppName('zh', app => `${app} 目前仅支持一对一聊天。你可以在这里私信 ${app}。`),
        joined: app => `${app} 已加入群组。提及 @${app} 或回复 ${app} 即可提问。${app} 只使用该消息和您选择引用的一条消息。`,
        now_group: withAppName('zh', app => `这里现在是群组。${app} 只会在被提及或收到回复时回答，并且不会使用任何人的个人资料或记忆。`),
        andy_leaving: withAppName('zh', app => `${app} 仅支持一对一聊天，因此将离开这个聊天。你可以随时私信 ${app}。`),
        groups_unavailable: withAppName('zh', app => `${app} 仅支持一对一聊天。请打开私聊。`),
        direct_only_leaving: withAppName('zh', app => `${app} 仅支持一对一聊天，因此将离开这个聊天。你可以随时私信 ${app}。`)
      },
      onboarding: {
        consent: (app: string) => `${app} 会接收你的姓名和你在此对话中分享的内容，以便回复你。`,
        connecting: (app: string) => `正在连接 ${app}…`,
        failure: (_app: string) => '连接未完成。',
        moonTermsURL: 'https://moon.atumplatform.com/chinh-sach/dieu-khoan-ai-va-du-lieu',
        andyTermsURL: 'https://andy.atumplatform.com/terms',
        birth: {
          preferredName: '称呼',
          date: '出生日期',
          time: '出生时间',
          timeHelper: '大概时间也可以。',
          city: '出生城市',
          gender: '性别',
          genderMale: '男性',
          genderFemale: '女性'
        },
        readings: '解读'
      },
      fillIn: '填写信息',
      continueOnMac: {
        title: '在电脑上的 Atum 中继续',
        setupBody: app => `先在电脑上的 ${app} 聊天中开始；之后可在这里聊天。`,
        routeBody: app => `${app} 的这一部分会在你的电脑上打开。`
      },
      gotIt: '知道了',
      roomFailed: app => `无法打开与你和 ${app} 的聊天。`
    }
  },
  'zh-hant': {
    edited: '已編輯',
    selectText: '選取文字',
    newMessages: count => `${count} 則新訊息`,
    jumpToLatest: '前往最新訊息',
    readMarker: '新訊息',
    placeholder: {
      unsupported: '暫時無法顯示這類訊息。',
      redacted: '此訊息已刪除。',
      undecryptableOldHistory: '這則舊訊息不在這台 iPhone 上。',
      undecryptable: '無法開啟這則訊息。'
    },
    photo: '照片',
    file: '檔案',
    noAnswer: '還沒有回覆。',
    composerPlaceholder: name => `傳訊息給 ${name}`,
    quoteUnavailable: '無法查看原訊息。',
    linkHeld: '這個連結暫時無法在 iPhone 上開啟。',
    incomingAnnouncement: (name, text) => `${name}：${text}`,
    home: {
      justNow: '剛剛',
      preview: {
        byline: (name, text) => `${name}：${text}`,
        photo: '📷 照片',
        video: '🎬 影片',
        audio: '🎵 音訊',
        file: '📎 檔案',
        fileNamed: name => `📎 ${name}`,
        sticker: '貼圖',
        waiting: '🔒 正在等待訊息',
        invite: '邀請你聊天'
      },
      declineInvite: '拒絕邀請',
      mentions: '提到了你',
      newMessages: '有新訊息',
      muted: '通知已關閉',
      pinned: '已置頂',
      emptyTitle: '你的助理會顯示在這裡',
      emptyBody: 'Atum 正在為你建立助理。準備就緒後，助理會顯示在這裡。'
    },
    info: {
      open: '查看詳細資訊',
      kindAssistant: '你的助理',
      memberCount: count => `${count} 位成員`,
      assistantAccessTitle: '你的助理可以讀取',
      assistantAccessPlain:
        '此聊天中的訊息（包括群組中其他人的訊息）即使在你的手機或電腦關機時也可能被讀取。模型提供者會處理內容，你的助理也可能會記住。你可以隨時讓這個聊天室不再讀取新訊息；這不會撤銷先前的讀取。',
      assistantAccessEncrypted: '只能讀取聊天室詳細資訊，不能讀取訊息內容。開啟保護不會撤銷先前的讀取。'
    },
    media: {
      photoNumber: n => `照片 ${n}`,
      removePhoto: n => `移除照片 ${n}`,
      previewHint: '預覽',
      openPhotoHint: '查看照片',
      openFileHint: '開啟檔案',
      share: '分享',
      cancelUpload: '停止傳送',
      uploadProgress: n => `已上傳 ${n}%`,
      loadFailed: '無法載入。輕點以重試。',
      originalFailed: '無法載入原始照片。',
      tooLargePhoto: '這張照片太大，無法傳送。',
      tooLargeFile: '這個檔案太大，無法傳送。請選擇較小的檔案。',
      tooLargeSome: n => `${n} 個檔案太大，無法加入。`,
      tooMany: n => `一次最多傳送 ${n} 張照片或檔案。`,
      unreadable: '無法開啟這個檔案。請換一個檔案試試。',
      kind: {
        pdf: 'PDF',
        document: '文件',
        spreadsheet: '試算表',
        presentation: '簡報',
        archive: '壓縮檔',
        video: '影片',
        audio: '音訊'
      }
    },
    appBot: {
      notice: {
        needs_setup: app => `${app} 尚未回覆，因為你還沒有開始。`,
        needs_intake: withAppName('zh-hant', app => `${app} 需要你先提供一些資料才能回答。`),
        allowance_exhausted: app => `你已用完與 ${app} 的訊息額度。`,
        unverified_sender: app => `${app} 無法讀取這則訊息。請重新傳送。`,
        link_pending: app => `${app} 正在完成帳戶連結。請一分鐘後再傳送。`,
        busy: app => `${app} 仍在回覆你之前的訊息。請稍後再傳送。`,
        rate_limited: '你傳送得太快了。請等待幾分鐘後再傳送。',
        app_unavailable: app => `${app} 暫時無法使用。請稍後再試。`,
        app_timeout: app => `${app} 回覆時間過長，無法發佈到群組。`,
        outcome_unknown: app => `${app} 可能已收到這則訊息，但回答沒有送達這裡。這則訊息可能已被計入，Atum 正在核查。若一直沒有收到回答，請聯絡 support@atumplatform.com。`,
        missed_while_offline: app => `${app} 在你傳送時離線。請再傳送一次。`,
        sent_before_link: app => `${app} 現已連結到你的帳戶。這則訊息在連結前傳送。`,
        unsupported_content: app => `${app} 目前只能讀取文字訊息。`,
        message_too_long: app => `這則訊息太長，${app} 無法讀取。請拆分後再傳送。`,
        cannot_read: app => `${app} 無法讀取這則訊息。請更新 Atum 後再傳送。`,
        andy_group_declined: withAppName('zh-hant', app => `${app} 目前只支援一對一聊天。你可以在這裡私訊 ${app}。`),
        joined: app => `${app} 已加入群組。提及 @${app} 或回覆 ${app} 即可提問。${app} 只使用該訊息和您選擇引用的一則訊息。`,
        now_group: withAppName('zh-hant', app => `這裡現在是群組。${app} 只會在被提及或收到回覆時回答，並且不會使用任何人的個人資料或記憶。`),
        andy_leaving: withAppName('zh-hant', app => `${app} 只支援一對一聊天，因此將離開這個聊天。你可以隨時私訊 ${app}。`),
        groups_unavailable: withAppName('zh-hant', app => `${app} 只支援一對一聊天。請開啟私人聊天。`),
        direct_only_leaving: withAppName('zh-hant', app => `${app} 只支援一對一聊天，因此將離開這個聊天。你可以隨時私訊 ${app}。`)
      },
      onboarding: {
        consent: (app: string) => `${app} 會接收你的姓名和你在此對話中分享的內容，以便回覆你。`,
        connecting: (app: string) => `正在連結 ${app}…`,
        failure: (_app: string) => '尚未完成連結。',
        moonTermsURL: 'https://moon.atumplatform.com/chinh-sach/dieu-khoan-ai-va-du-lieu',
        andyTermsURL: 'https://andy.atumplatform.com/terms',
        birth: {
          preferredName: '稱呼',
          date: '出生日期',
          time: '出生時間',
          timeHelper: '大概時間也可以。',
          city: '出生城市',
          gender: '性別',
          genderMale: '男性',
          genderFemale: '女性'
        },
        readings: '解讀'
      },
      fillIn: '填寫資料',
      continueOnMac: {
        title: '在電腦上的 Atum 中繼續',
        setupBody: app => `先在電腦上的 ${app} 聊天中開始；之後可在這裡聊天。`,
        routeBody: app => `${app} 的這一部分會在你的電腦上開啟。`
      },
      gotIt: '知道了',
      roomFailed: app => `無法開啟你與 ${app} 的聊天。`
    }
  }
}

// Words the phone's Kit screens show that no exported table says yet (Atum Kit boards FlowPhone,
// FlowPhone2 and FlowPhone3, ). Where the desktop already says the
// word somewhere the export cannot read, the wording is copied exactly and its source is named.
// The keys the phone codes against are listed in packages/mobile-design-exports/phone-chat-keys.json.
const phoneScreensEn = {
  // The short label of the Team space tab in the phone's tab bar.
  teamTab: 'Team',
  // The roster filter's search scope (Search in: Plain chats, or Private · This device), copied exactly
  // from roster-message-results.tsx (`searchIn`, `plain`, `device`), which the export cannot read. The
  // funnel's name is roster-create-copy `filterMenu`, then ': ' and the selected scope's words, as desktop
  // joins them (roster-filter-button.tsx).
  search: {
    searchIn: 'Search in',
    plain: 'Plain chats',
    device: 'Private · This device'
  },
  store: {
    // The Store's first shelf, chosen from what the assistant has learned.
    pickedForYou: 'Picked for you',
    popularSkills: 'Popular skills',
    // An item's button: the amount comes formatted ("4,000").
    getFor: (amount: string) => `Get for ${amount} Protons`,
    // The current Store's words, copied exactly from store/store-copy.ts (the export cannot read
    // its per-locale constants). Section names: store-copy `title`, `discover`, `featured`,
    // `agents` (here `assistants`), `skills`, `pets`, `apps`, `purchased`.
    title: 'Discover',
    discover: 'Discover',
    featured: 'Featured',
    assistants: 'Assistants',
    skills: 'Skills',
    pets: 'Pets',
    apps: 'Apps',
    purchased: 'Purchased',
    // An offer's price parts (store-card.tsx `storePriceParts`): `free`; a one-off price is the
    // formatted amount, a space and `protons`; a flat monthly hire adds a space and `monthly`; a
    // monthly hire that renews at another price is `monthlyFirst` (or `monthlyFreeFirst`), then
    // `monthlyThen` with the renewal amount. Amounts come formatted ("19,000").
    free: 'Free',
    protons: 'Protons',
    monthly: '/ month',
    monthlyFirst: (first: string) => `${first} Protons first month`,
    monthlyFreeFirst: 'Free first month',
    monthlyThen: (renewal: string) => `then ${renewal}/mo`,
    // The item's action: `get` when free, else `getWithPrice` with the price text (store-copy `getFor`).
    get: 'Get',
    getWithPrice: (price: string) => `Get · ${price}`,
    // The Store header's balance button label (store-copy `balanceLabel`); the value is whole Protons.
    balanceLabel: 'Your Protons',
    // Over an item's example requests (store/store-copy.ts `trySaying`).
    trySaying: 'Try saying',
    // More of the current Store's words, copied exactly from store/store-copy.ts: the Store's
    // `subtitle`, `search` and `searchEmpty`; a gift's `gift`/`gifts` and a visiting pet's
    // `visiting`; the Hatch card's `firstHatch` and `regularPrice`; an item's `kind` eyebrow and
    // `itemByAtum` line, a Featured row's `discoverLine` (kind, summary), `whatItUses`,
    // `needsAtumAi`; the empty Assistants shelf's `agentsSoonNote`; the short `topUp`; a monthly
    // hire's `cancelMonthly` and `renews` (a formatted date); and `listingMissing`.
    subtitle: 'Skills, assistants and apps that give Atum new abilities.',
    search: 'Search the store',
    searchEmpty: 'Nothing matches your search.',
    gift: 'Gift',
    gifts: 'Gifts',
    visiting: 'Visiting',
    firstHatch: 'First hatch',
    regularPrice: 'Regular price',
    kind: {
      skill: 'Skill',
      agent: 'Assistant',
      pet: 'Pet'
    },
    itemByAtum: (kind: string) => `${kind} · by Atum`,
    discoverLine: (kind: string, summary: string) => `${kind} · ${summary}`,
    whatItUses: 'What it uses',
    needsAtumAi: 'Only assistants on Atum’s AI can use this. One on its own model isn’t listed.',
    agentsSoonNote: 'Assistants you can hire will appear here.',
    topUp: 'Top up',
    cancelMonthly: 'Cancel monthly hire',
    renews: (date: string) => `Renews ${date}`,
    listingMissing: 'The recommended listing is no longer in the current catalog.'
  },
  drive: {
    // Drive's first group: files the assistants made for you.
    madeForYou: 'Made for you',
    // Under a file card in a chat, once the file is in Drive.
    savedToDrive: 'Saved to Drive'
  },
  // The Team tab's summary of what happened since you last looked.
  whileYouWereAway: 'While you were away',
  attach: {
    // The attach sheet's buttons (the sheet also reads Files and Drive elsewhere).
    photos: 'Photos',
    website: 'Website'
  },
  model: {
    // Beside the suggested model in the model sheet (i18n `matrixShell.surfaces.modelRecommended`).
    suggested: 'Suggested',
    // The Thinking row's choice that keeps the model's own level (i18n `models.effortDefaultLabel`).
    modelDefault: 'Model default'
  },
  // First run in the chat: the card where the assistant asks for the phone's permissions once.
  helpOnTheGo: 'Let me help on the go',
  // An assistant's empty chat (greeting.tsx): the time of day's line, morning from 5, afternoon
  // from noon, evening from 6 pm, then the invitation. Copied exactly from i18n
  // `matrixShell.greetMorning`, `greetAfternoon`, `greetEvening` and `greetPrompt`.
  greeting: {
    morning: 'Good morning.',
    afternoon: 'Good afternoon.',
    evening: 'Good evening.',
    prompt: 'What can I do for you today?'
  },
  // The message menu's item that asks the assistant about a message.
  askAboutMessage: 'Ask Atum about this',
  // Assistant words from i18n `matrixShell`, copied exactly (the export reads only the `atum`,
  // `common`, `timeline` and `dm` scopes): the main assistant's badge (`mainAgent`,
  // main-agent-badge.tsx), the roster's status dots (`agentDot*`), deleting an assistant
  // (`agentRetireTitle`, `agentRetireBody`, `agentRetireConfirm`, `agentRetireFailed`,
  // `agentCancel`) and a refused new name (`agentNameRefused`). Hiring a listed assistant
  // (listing-hire.tsx): its Hire button (`agentHireConfirm`), too few Protons (`agentHireShort`)
  // and the two refusals (`agentAccountRefused`, `agentLimitRefused`).
  shell: {
    mainAgent: 'Main agent',
    agentDotReady: 'Ready',
    agentDotNeedsYou: 'Needs your attention',
    agentDotOffline: 'Offline',
    agentDotUnreachable: "Can't connect",
    agentRetireTitle: (name: string) => `Delete ${name} permanently?`,
    agentRetireBody: (name: string) => `${name} stops answering for good and can't be brought back. Your private chats with ${name} disappear from your chat list on all your devices, and you can't open them again. Group chats stay.`,
    agentRetireConfirm: 'Delete',
    agentRetireFailed: "Couldn't delete the assistant. Try again.",
    agentCancel: 'Cancel',
    agentNameRefused: "That name can't be used. Try another one.",
    agentHireConfirm: 'Hire',
    agentHireShort: 'Not enough Protons. Top up to continue.',
    agentAccountRefused: "Atum can't create assistants for your account right now.",
    agentLimitRefused: "You've reached the most assistants you can create."
  },
  // An answer's read-aloud button (voice.tsx), copied exactly from i18n `assistant.thread`:
  // `readAloud`, `stopReading`, `preparingAudio` (here `preparing`) and `readAloudFailed`
  // (here `failed`).
  readAloud: {
    readAloud: 'Read aloud',
    stopReading: 'Stop reading',
    preparing: 'Preparing audio...',
    failed: 'Read aloud failed'
  },
  // Under the composer when Stop was refused (app.tsx), copied exactly from i18n `cloud.stopRefused`;
  // the Stop control while a stop is on its way, including a scheduled run's, from i18n `cloud.stopping`.
  // `stopTargetUnavailable` is the disabled Stop's tooltip when no exact turn or scheduled run can be named,
  // copied exactly from app.tsx (an inline ternary, English and Vietnamese only; the other locales repeat the
  // English, as the desktop shows them).
  cloud: {
    stopRefused: "Couldn't stop this reply. It may have already finished.",
    stopping: 'Stopping…',
    stopTargetUnavailable: 'Stop target unavailable'
  },
  // The microphone's state while recording, copied exactly from i18n `composer.listening`.
  dictation: {
    listening: 'Listening'
  },
  // Team space pages the export cannot read (per-locale constants), copied exactly:
  // team-space/activity-copy.ts, saved-messages-copy.ts, drafts-copy.ts and pinned-copy.ts.
  // Saved and pinned have English and Vietnamese only on desktop; the other locales repeat
  // the English, as the desktop shows them.
  teamSpace: {
    activity: {
      title: 'Activity',
      all: 'All',
      mentions: 'Mentions',
      filterLabel: 'Filter activity',
      mention: 'Mentioned you',
      threadReply: 'Thread reply',
      unread: 'Unread',
      emptyAllTitle: 'No activity yet',
      emptyAllBody: 'Mentions and replies in your threads will appear here.',
      emptyMentionsTitle: 'No mentions yet',
      emptyMentionsBody: 'Messages that mention you will appear here.',
      loadMore: 'Load more',
      open: (room: string) => `Open in ${room}`,
      failed: 'Couldn’t open this message. Try again.',
      someone: 'Someone'
    },
    saved: {
      title: 'Saved',
      save: 'Save message',
      remove: 'Remove from Saved',
      marker: 'Saved',
      emptyTitle: 'No saved messages',
      emptyBody: 'Save a message from its menu to find it here.',
      loading: 'Loading saved messages',
      unavailable: 'Message unavailable',
      unavailableBody: 'It was deleted or you no longer have access.',
      open: 'Jump to message',
      retry: 'Try again',
      failed: 'Saved messages aren’t available right now.',
      you: 'You'
    },
    drafts: {
      title: 'Drafts',
      emptyTitle: 'No drafts',
      emptyBody: 'Messages you start in Team space will appear here.',
      roomDraft: 'Message draft',
      threadDraft: 'Thread draft',
      updated: (value: string) => `Updated ${value}`,
      open: (room: string) => `Open draft in ${room}`,
      failed: 'Couldn’t open this draft. Try again.'
    },
    pinned: {
      pinMessage: 'Pin message',
      unpinMessage: 'Unpin message',
      pinnedMessage: 'Pinned',
      pinnedMessages: 'Pinned messages',
      pinnedMessageCount: (count: number) => (count === 1 ? '1 pinned message' : `${count} pinned messages`),
      noPinnedMessages: 'No pinned messages yet.',
      pinnedMessageUnavailable: 'This pinned message is unavailable.',
      showPinnedMessage: 'Jump to message',
      closePinnedMessages: 'Close pinned messages'
    }
  },
  // The relay's words in an assistant's chat (relay slice R1), copied exactly from app/work/relay-copy.ts
  // (`workRelayCopy`), which the export cannot read (it is outside src/matrix). Desktop has English and
  // Vietnamese; the other locales repeat the English, as the desktop shows them. `greyed` is the picker's
  // note under a plan's greyed rows and `fixAllow` its Allow action (relay-copy `fix.allow`, which opens the
  // consent sheet); `fallback(model, why)` the line under a reply another model gave, with `fallbackWhy`;
  // the held, stopped, queued, late, empty and failed turn lines and `stop`; the composer chip's
  // `chipLimit` and `chipGreyed`; the plan's usage line (`usageUsed`, `usageLimit`, `usageUnknown`); and the
  // consent sheet's chats wording (`consentChatsLine`, `consentScheduled`). `plan` is the plan's product
  // name ("ChatGPT"), `model` the Atum model that answered, `at` a formatted time; with no `at` the words
  // say so. relay-copy `greyed`, `fallbackWhy.mac_off` and `fallbackWhy.mac_slow` are formatters that never say the plan: here they are words.
  // Since #106 (connecting a plan covers every assistant) desktop still defines but no longer draws `greyed.allow`,
  // `chipGreyed.allow`, `fix.allow` (here `fixAllow`), `consentChatsLine` and `consentScheduled`.
  relay: {
    greyed: {
      connect: 'Not connected on any of your Macs',
      allow: 'Not allowed for this assistant yet',
      google: 'Not yet for assistants that use Google',
      encrypted: 'Not for encrypted chats'
    },
    fixAllow: 'Allow',
    fallback: (model: string, why: string) => `${model} answered · ${why}`,
    fallbackWhy: {
      mac_off: 'your Mac was off',
      mac_slow: 'your Mac didn’t answer in time',
      consent_off: (plan: string) => `${plan} wasn’t allowed`,
      switch_off: (plan: string) => `${plan} is off on your Mac`,
      limit: (plan: string) => `${plan} limit reached`,
      other: (plan: string) => `${plan} couldn’t answer`
    },
    waiting: 'Waiting for your Mac',
    needsOk: 'Needs your OK on your Mac',
    // A turn held on the assistant's question (relay R3, relay-chrome.tsx), copied exactly from i18n
    // `sidebar.row.waitingForAnswer`, and `invalidAnswer` when the reply did not answer it.
    waitingForAnswer: 'Waiting for your answer',
    invalidAnswer: 'Reply again with a valid answer',
    limitHeld: (plan: string, at?: string) => (at ? `${plan} limit reached · continues at ${at}` : `${plan} limit reached · continues when it resets`),
    stopping: 'Stopping…',
    stopped: 'Stopped',
    queued: 'Waiting for the reply above',
    late: (at: string) => `Finished on your Mac at ${at}`,
    empty: 'Finished on your Mac · no answer',
    failed: 'Didn’t finish on your Mac',
    stop: 'Stop',
    chipLimit: (plan: string, at?: string) => (at ? `${plan} limit reached · back at ${at}` : `${plan} limit reached`),
    chipGreyed: {
      connect: (plan: string) => `${plan} isn’t connected on any of your Macs`,
      allow: (plan: string) => `${plan} isn’t allowed for this assistant`,
      google: (plan: string) => `${plan} isn’t available yet for assistants that use Google`,
      encrypted: (plan: string) => `${plan} isn’t available in encrypted chats`
    },
    usageUsed: (percent: number, at?: string) => (at ? `${percent}% used · resets ${at}` : `${percent}% used`),
    usageLimit: (at?: string) => (at ? `Limit reached · resets ${at}` : 'Limit reached'),
    // After the usage line, its scheduled runs in the plan's window (relay R1s, relay-copy `usageScheduled`).
    usageScheduled: (runs: number) => `${runs} scheduled runs`,
    usageUnknown: 'Usage not reported',
    consentChatsLine: 'Your chats with them run on your Mac with this plan. Stop it anytime.',
    consentScheduled: 'Also for scheduled work'
  },
  // Settings › Connections and the connect sheet (#106), copied exactly from app/connections/copy.ts
  // (`connectionsCopy`), which the export cannot read (it is outside src/matrix). Desktop has English and
  // Vietnamese; ja, zh and zh-Hant are a fallback that repeats the English, as the desktop shows them.
  // `sheet.consent` is the one sentence that is the consent. Formatters of `plan` take the plan id and
  // give each plan's own words; `names` is the Macs' names, already joined. Left out: `thisMac`, `mac.*`
  // (this Mac's switch) and `picker.openWork`, which only mean something on a Mac, and the plan names.
  // `aiPlans` is the section's first heading and `dataAndTools` its last (connections-section.tsx); desktop
  // still defines `subscriptions` but titles the section with `aiPlans`.
  connections: {
    subscriptions: 'Subscriptions',
    aiPlans: 'AI plans',
    dataAndTools: 'Apps & data',
    onMacs: (names: string) => `On ${names}`,
    lastSeen: (names: string) => `Last seen on ${names}`,
    notConnected: 'Not connected',
    inCloud: 'In the cloud',
    needsAttention: 'Sign in again',
    // Phone only: signed in on a Mac, but the plan's grant to cloud assistants is missing or expired. Desktop reads no such
    // state; on a Mac the fix is its Connect, so the words follow `needsAttention` and the sheet's `needsMac`.
    needsRenew: 'Connect again',
    connect: 'Connect',
    manage: 'Manage',
    ownerChats: {
      title: 'Your chats',
      line: 'Every assistant knows your chats.'
    },
    homeTools: {
      line: 'Every assistant can use it.'
    },
    sheet: {
      title: (plan: 'codex' | 'claude' | 'antigravity') => ({ codex: 'Connect ChatGPT', claude: 'Connect Claude', antigravity: 'Connect Antigravity' })[plan],
      line: (plan: 'codex' | 'claude' | 'antigravity') => ({ codex: 'Sign in with OpenAI. Atum never sees your login.', claude: 'Sign in with Anthropic. Atum never sees your login.', antigravity: 'Sign in with Google. Atum never sees your login.' })[plan],
      consent: 'Your assistants can use this plan through this Mac.',
      continue: 'Continue',
      notNow: 'Not now',
      needsMac: 'Open Atum on your Mac to connect.',
      close: 'Close'
    },
    progress: {
      signingIn: (plan: 'codex' | 'claude' | 'antigravity') => ({ codex: 'Finish signing in to ChatGPT', claude: 'Finish signing in to Claude', antigravity: 'Finish signing in to Antigravity' })[plan],
      done: (plan: 'codex' | 'claude' | 'antigravity') => ({ codex: 'ChatGPT is connected', claude: 'Claude is connected', antigravity: 'Antigravity is connected' })[plan],
      failed: (plan: 'codex' | 'claude' | 'antigravity') => ({ codex: 'ChatGPT isn’t connected yet', claude: 'Claude isn’t connected yet', antigravity: 'Antigravity isn’t connected yet' })[plan],
      tryAgain: 'Try again'
    },
    picker: {
      use: (plan: 'codex' | 'claude' | 'antigravity') => ({ codex: 'Use your ChatGPT plan', claude: 'Use your Claude plan', antigravity: 'Use your Antigravity plan' })[plan],
      inWork: 'Works in Work for now'
    }
  },
  // The persona's section titles, as the assistant card writes them into the persona in every locale
  // (shared/matrix-assistant-persona.ts `PERSONA_WHO` and `PERSONA_WHAT`), copied exactly.
  assistantCard: {
    personaWho: 'Who you are',
    personaWhat: 'What you do'
  }
}

export const mobileScreensCopy: Record<Locale, typeof phoneScreensEn> = {
  en: phoneScreensEn,
  vi: {
    teamTab: 'Nhóm',
    search: {
      searchIn: 'Tìm trong',
      plain: 'Trò chuyện thường',
      device: 'Riêng tư · Thiết bị này'
    },
    store: {
      pickedForYou: 'Chọn cho bạn',
      popularSkills: 'Kỹ năng phổ biến',
      getFor: (amount: string) => `Nhận với ${amount} Proton`,
      title: 'Khám phá',
      discover: 'Cửa hàng',
      featured: 'Nổi bật',
      assistants: 'Trợ lý',
      skills: 'Kỹ năng',
      pets: 'Thú cưng',
      apps: 'Ứng dụng',
      purchased: 'Đã mua',
      free: 'Miễn phí',
      protons: 'Proton',
      monthly: '/ tháng',
      monthlyFirst: (first: string) => `${first} Proton tháng đầu`,
      monthlyFreeFirst: 'Tháng đầu miễn phí',
      monthlyThen: (renewal: string) => `sau đó ${renewal}/tháng`,
      get: 'Nhận',
      getWithPrice: (price: string) => `Nhận · ${price}`,
      balanceLabel: 'Proton của bạn',
      trySaying: 'Thử nói',
      subtitle: 'Kỹ năng, trợ lý và ứng dụng giúp Atum có thêm khả năng.',
      search: 'Tìm trong cửa hàng',
      searchEmpty: 'Không tìm thấy mục nào.',
      gift: 'Quà tặng',
      gifts: 'Quà tặng',
      visiting: 'Đang ghé chơi',
      firstHatch: 'Lần ấp đầu',
      regularPrice: 'Giá thường',
      kind: {
        skill: 'Kỹ năng',
        agent: 'Trợ lý',
        pet: 'Thú cưng'
      },
      itemByAtum: (kind: string) => `${kind} · của Atum`,
      discoverLine: (kind: string, summary: string) => `${kind} · ${summary}`,
      whatItUses: 'Thông tin được dùng',
      needsAtumAi: 'Chỉ trợ lý dùng AI của Atum mới dùng được mục này. Trợ lý dùng mô hình riêng không có trong danh sách.',
      agentsSoonNote: 'Các trợ lý bạn có thể thuê sẽ sớm xuất hiện ở đây.',
      topUp: 'Nạp Proton',
      cancelMonthly: 'Hủy thuê theo tháng',
      renews: (date: string) => `Gia hạn ngày ${date}`,
      listingMissing: 'Mục được đề xuất không còn trong danh mục hiện tại.'
    },
    drive: {
      madeForYou: 'Tạo cho bạn',
      savedToDrive: 'Đã lưu vào Drive'
    },
    whileYouWereAway: 'Trong lúc bạn vắng',
    attach: {
      photos: 'Ảnh',
      website: 'Trang web'
    },
    model: {
      suggested: 'Đề xuất',
      modelDefault: 'Mặc định'
    },
    helpOnTheGo: 'Để mình giúp bạn cả khi ra ngoài',
    greeting: {
      morning: 'Chào buổi sáng.',
      afternoon: 'Chào buổi chiều.',
      evening: 'Chào buổi tối.',
      prompt: 'Hôm nay mình giúp gì cho bạn?'
    },
    askAboutMessage: 'Hỏi Atum về tin này',
    shell: {
      mainAgent: 'Trợ lý chính',
      agentDotReady: 'Sẵn sàng',
      agentDotNeedsYou: 'Cần bạn xử lý',
      agentDotOffline: 'Ngoại tuyến',
      agentDotUnreachable: 'Chưa kết nối được',
      agentRetireTitle: (name: string) => `Xóa ${name} vĩnh viễn?`,
      agentRetireBody: (name: string) => `${name} sẽ ngừng trả lời và không thể khôi phục. Các cuộc trò chuyện riêng với ${name} sẽ bị xóa khỏi danh sách trò chuyện trên mọi thiết bị của bạn và bạn sẽ không xem lại được. Các cuộc trò chuyện nhóm vẫn được giữ lại.`,
      agentRetireConfirm: 'Xóa',
      agentRetireFailed: 'Chưa xóa được trợ lý. Hãy thử lại.',
      agentCancel: 'Hủy',
      agentNameRefused: 'Không dùng được tên này. Hãy thử tên khác.',
      agentHireConfirm: 'Thuê',
      agentHireShort: 'Không đủ Proton. Hãy nạp thêm để tiếp tục.',
      agentAccountRefused: 'Hiện Atum chưa thể tạo trợ lý cho tài khoản của bạn.',
      agentLimitRefused: 'Bạn đã tạo đủ số trợ lý tối đa.'
    },
    readAloud: {
      readAloud: 'Đọc thành tiếng',
      stopReading: 'Dừng đọc',
      preparing: 'Đang chuẩn bị âm thanh…',
      failed: 'Không đọc được thành tiếng'
    },
    cloud: {
      stopRefused: 'Chưa dừng được câu trả lời này. Có thể trợ lý đã trả lời xong.',
      stopping: 'Đang dừng…',
      stopTargetUnavailable: 'Chưa xác định được lượt cần dừng'
    },
    dictation: {
      listening: 'Listening'
    },
    teamSpace: {
      activity: {
        title: 'Hoạt động',
        all: 'Tất cả',
        mentions: 'Lượt nhắc',
        filterLabel: 'Lọc hoạt động',
        mention: 'Đã nhắc đến bạn',
        threadReply: 'Trả lời trong luồng',
        unread: 'Chưa đọc',
        emptyAllTitle: 'Chưa có hoạt động',
        emptyAllBody: 'Lượt nhắc và câu trả lời trong luồng của bạn sẽ xuất hiện ở đây.',
        emptyMentionsTitle: 'Chưa có lượt nhắc',
        emptyMentionsBody: 'Tin nhắn nhắc đến bạn sẽ xuất hiện ở đây.',
        loadMore: 'Xem thêm',
        open: (room: string) => `Mở trong ${room}`,
        failed: 'Không mở được tin nhắn này. Hãy thử lại.',
        someone: 'Ai đó'
      },
      saved: {
        title: 'Đã lưu',
        save: 'Lưu tin nhắn',
        remove: 'Bỏ khỏi Đã lưu',
        marker: 'Đã lưu',
        emptyTitle: 'Chưa có tin nhắn đã lưu',
        emptyBody: 'Lưu một tin nhắn từ menu để tìm lại tại đây.',
        loading: 'Đang tải tin nhắn đã lưu',
        unavailable: 'Không còn xem được tin nhắn',
        unavailableBody: 'Tin nhắn đã bị xóa hoặc bạn không còn quyền truy cập.',
        open: 'Đi đến tin nhắn',
        retry: 'Thử lại',
        failed: 'Hiện chưa tải được tin nhắn đã lưu.',
        you: 'Bạn'
      },
      drafts: {
        title: 'Bản nháp',
        emptyTitle: 'Chưa có bản nháp',
        emptyBody: 'Tin nhắn bạn bắt đầu trong Không gian nhóm sẽ xuất hiện ở đây.',
        roomDraft: 'Bản nháp tin nhắn',
        threadDraft: 'Bản nháp chuỗi thảo luận',
        updated: (value: string) => `Cập nhật ${value}`,
        open: (room: string) => `Mở bản nháp trong ${room}`,
        failed: 'Không mở được bản nháp này. Hãy thử lại.'
      },
      pinned: {
        pinMessage: 'Ghim tin nhắn',
        unpinMessage: 'Bỏ ghim tin nhắn',
        pinnedMessage: 'Đã ghim',
        pinnedMessages: 'Tin nhắn đã ghim',
        pinnedMessageCount: (count: number) => `${count} tin nhắn đã ghim`,
        noPinnedMessages: 'Chưa có tin nhắn nào được ghim.',
        pinnedMessageUnavailable: 'Tin nhắn đã ghim này hiện không xem được.',
        showPinnedMessage: 'Đến tin nhắn',
        closePinnedMessages: 'Đóng tin nhắn đã ghim'
      }
    },
    relay: {
      greyed: {
        connect: 'Chưa kết nối trên máy Mac nào',
        allow: 'Chưa cho phép trợ lý này',
        google: 'Chưa dùng được cho trợ lý có Google',
        encrypted: 'Không dùng cho cuộc trò chuyện mã hoá'
      },
      fixAllow: 'Cho phép',
      fallback: (model: string, why: string) => `${model} trả lời · ${why}`,
      fallbackWhy: {
        mac_off: 'máy Mac của bạn đang tắt',
        mac_slow: 'máy Mac của bạn chưa trả lời kịp',
        consent_off: (plan: string) => `${plan} chưa được cho phép`,
        switch_off: (plan: string) => `${plan} đang tắt trên máy Mac`,
        limit: (plan: string) => `${plan} hết lượt dùng`,
        other: (plan: string) => `${plan} chưa trả lời được`
      },
      waiting: 'Đang chờ máy Mac của bạn',
      needsOk: 'Cần bạn đồng ý trên máy Mac',
      waitingForAnswer: 'Đang chờ câu trả lời của bạn',
      invalidAnswer: 'Hãy trả lời lại bằng một câu trả lời hợp lệ',
      limitHeld: (plan: string, at?: string) => (at ? `${plan} hết lượt · tiếp tục lúc ${at}` : `${plan} hết lượt · tiếp tục khi có lượt lại`),
      stopping: 'Đang dừng…',
      stopped: 'Đã dừng',
      queued: 'Chờ câu trả lời phía trên',
      late: (at: string) => `Xong trên máy Mac lúc ${at}`,
      empty: 'Đã xong trên máy Mac · không có câu trả lời',
      failed: 'Chưa xong trên máy Mac',
      stop: 'Dừng',
      chipLimit: (plan: string, at?: string) => (at ? `${plan} hết lượt · có lại lúc ${at}` : `${plan} hết lượt`),
      chipGreyed: {
        connect: (plan: string) => `${plan} chưa kết nối trên máy Mac nào`,
        allow: (plan: string) => `${plan} chưa được cho phép với trợ lý này`,
        google: (plan: string) => `${plan} chưa dùng được cho trợ lý có Google`,
        encrypted: (plan: string) => `${plan} không dùng trong cuộc trò chuyện mã hoá`
      },
      usageUsed: (percent: number, at?: string) => (at ? `Đã dùng ${percent}% · làm mới ${at}` : `Đã dùng ${percent}%`),
      usageLimit: (at?: string) => (at ? `Hết lượt · làm mới ${at}` : 'Hết lượt'),
      usageScheduled: (runs: number) => `${runs} lượt chạy theo lịch`,
      usageUnknown: 'Chưa có số liệu sử dụng',
      consentChatsLine: 'Cuộc trò chuyện của bạn với họ chạy trên máy Mac bằng gói này. Dừng bất cứ lúc nào.',
      consentScheduled: 'Cả việc theo lịch'
    },
    connections: {
      subscriptions: 'Gói đăng ký',
      aiPlans: 'Gói AI',
      dataAndTools: 'Ứng dụng và dữ liệu',
      onMacs: (names: string) => `Trên ${names}`,
      lastSeen: (names: string) => `Lần cuối trên ${names}`,
      notConnected: 'Chưa kết nối',
      inCloud: 'Trên đám mây',
      needsAttention: 'Cần đăng nhập lại',
      needsRenew: 'Cần kết nối lại',
      connect: 'Kết nối',
      manage: 'Quản lý',
      ownerChats: {
        title: 'Cuộc trò chuyện của bạn',
        line: 'Mọi trợ lý đều biết các cuộc trò chuyện của bạn.'
      },
      homeTools: {
        line: 'Mọi trợ lý đều dùng được.'
      },
      sheet: {
        title: (plan: 'codex' | 'claude' | 'antigravity') => ({ codex: 'Kết nối ChatGPT', claude: 'Kết nối Claude', antigravity: 'Kết nối Antigravity' })[plan],
        line: (plan: 'codex' | 'claude' | 'antigravity') => ({ codex: 'Đăng nhập bằng OpenAI. Atum không bao giờ thấy thông tin đăng nhập của bạn.', claude: 'Đăng nhập bằng Anthropic. Atum không bao giờ thấy thông tin đăng nhập của bạn.', antigravity: 'Đăng nhập bằng Google. Atum không bao giờ thấy thông tin đăng nhập của bạn.' })[plan],
        consent: 'Trợ lý của bạn có thể dùng gói này qua máy Mac này.',
        continue: 'Tiếp tục',
        notNow: 'Để sau',
        needsMac: 'Mở Atum trên máy Mac để kết nối.',
        close: 'Đóng'
      },
      progress: {
        signingIn: (plan: 'codex' | 'claude' | 'antigravity') => ({ codex: 'Hoàn tất đăng nhập ChatGPT', claude: 'Hoàn tất đăng nhập Claude', antigravity: 'Hoàn tất đăng nhập Antigravity' })[plan],
        done: (plan: 'codex' | 'claude' | 'antigravity') => ({ codex: 'Đã kết nối ChatGPT', claude: 'Đã kết nối Claude', antigravity: 'Đã kết nối Antigravity' })[plan],
        failed: (plan: 'codex' | 'claude' | 'antigravity') => ({ codex: 'Chưa kết nối được ChatGPT', claude: 'Chưa kết nối được Claude', antigravity: 'Chưa kết nối được Antigravity' })[plan],
        tryAgain: 'Thử lại'
      },
      picker: {
        use: (plan: 'codex' | 'claude' | 'antigravity') => ({ codex: 'Dùng gói ChatGPT của bạn', claude: 'Dùng gói Claude của bạn', antigravity: 'Dùng gói Antigravity của bạn' })[plan],
        inWork: 'Hiện chỉ dùng trong Work'
      }
    },
    assistantCard: {
      personaWho: 'Who you are',
      personaWhat: 'What you do'
    }
  },
  ja: {
    teamTab: 'チーム',
    search: {
      searchIn: '検索対象',
      plain: '通常のチャット',
      device: 'プライベート · この端末'
    },
    store: {
      pickedForYou: 'あなたへのおすすめ',
      popularSkills: '人気のスキル',
      getFor: (amount: string) => `${amount} Proton で入手`,
      title: '見つける',
      discover: '見つける',
      featured: 'おすすめ',
      assistants: 'アシスタント',
      skills: 'スキル',
      pets: 'ペット',
      apps: 'アプリ',
      purchased: '購入済み',
      free: '無料',
      protons: 'Proton',
      monthly: '/ 月',
      monthlyFirst: (first: string) => `初月 ${first} Proton`,
      monthlyFreeFirst: '初月無料',
      monthlyThen: (renewal: string) => `以降 ${renewal}/月`,
      get: '入手',
      getWithPrice: (price: string) => `入手 · ${price}`,
      balanceLabel: 'Proton 残高',
      trySaying: 'こんなふうに頼めます',
      subtitle: 'Atum に新しい機能を加えるスキル、アシスタント、アプリ。',
      search: 'ストアを検索',
      searchEmpty: '一致するものはありません。',
      gift: 'ギフト',
      gifts: 'ギフト',
      visiting: '訪問中',
      firstHatch: '初回の孵化',
      regularPrice: '通常価格',
      kind: {
        skill: 'スキル',
        agent: 'アシスタント',
        pet: 'ペット'
      },
      itemByAtum: (kind: string) => `${kind} · Atum 提供`,
      discoverLine: (kind: string, summary: string) => `${kind} · ${summary}`,
      whatItUses: '使用する情報',
      needsAtumAi: 'これは Atum の AI を使うアシスタントだけが使えます。自分のモデルを使うアシスタントは表示されません。',
      agentsSoonNote: '雇えるアシスタントがまもなくここに表示されます。',
      topUp: 'チャージ',
      cancelMonthly: '月額雇用を解約',
      renews: (date: string) => `${date} に更新`,
      listingMissing: 'おすすめの項目は現在のカタログにありません。'
    },
    drive: {
      madeForYou: 'あなたのために作成',
      savedToDrive: 'Drive に保存しました'
    },
    whileYouWereAway: '不在のあいだに',
    attach: {
      photos: '写真',
      website: 'ウェブサイト'
    },
    model: {
      suggested: 'おすすめ',
      modelDefault: '既定'
    },
    helpOnTheGo: '外出先でもお手伝いします',
    greeting: {
      morning: 'おはようございます。',
      afternoon: 'こんにちは。',
      evening: 'こんばんは。',
      prompt: '今日は何をお手伝いしましょうか？'
    },
    askAboutMessage: 'このメッセージについて Atum に聞く',
    shell: {
      mainAgent: 'メインエージェント',
      agentDotReady: '準備完了',
      agentDotNeedsYou: '対応が必要です',
      agentDotOffline: 'オフライン',
      agentDotUnreachable: '接続できません',
      agentRetireTitle: (name: string) => `${name} を完全に削除しますか？`,
      agentRetireBody: (name: string) => `${name} は今後応答せず、元に戻せません。${name} との個別チャットは、すべてのデバイスのチャット一覧から消え、再び開くことはできません。グループチャットはそのまま残ります。`,
      agentRetireConfirm: '削除',
      agentRetireFailed: 'アシスタントを削除できませんでした。もう一度お試しください。',
      agentCancel: 'キャンセル',
      agentNameRefused: 'この名前は使えません。別の名前をお試しください。',
      agentHireConfirm: '雇う',
      agentHireShort: 'Proton が不足しています。チャージしてから続けてください。',
      agentAccountRefused: '現在、このアカウントでは Atum でアシスタントを作成できません。',
      agentLimitRefused: '作成できるアシスタントの上限に達しました。'
    },
    readAloud: {
      readAloud: '読み上げ',
      stopReading: '読み上げを停止',
      preparing: '音声を準備中...',
      failed: '読み上げに失敗しました'
    },
    cloud: {
      stopRefused: 'この返信を停止できませんでした。すでに完了している可能性があります。',
      stopping: '停止中…',
      stopTargetUnavailable: 'Stop target unavailable'
    },
    dictation: {
      listening: '聴いています'
    },
    teamSpace: {
      activity: {
        title: 'アクティビティ',
        all: 'すべて',
        mentions: 'メンション',
        filterLabel: 'アクティビティを絞り込む',
        mention: 'あなたへのメンション',
        threadReply: 'スレッドの返信',
        unread: '未読',
        emptyAllTitle: 'まだアクティビティはありません',
        emptyAllBody: 'メンションや参加したスレッドへの返信がここに表示されます。',
        emptyMentionsTitle: 'まだメンションはありません',
        emptyMentionsBody: 'あなたをメンションしたメッセージがここに表示されます。',
        loadMore: 'さらに読み込む',
        open: (room: string) => `${room} で開く`,
        failed: 'このメッセージを開けませんでした。もう一度お試しください。',
        someone: '誰か'
      },
      saved: {
        title: 'Saved',
        save: 'Save message',
        remove: 'Remove from Saved',
        marker: 'Saved',
        emptyTitle: 'No saved messages',
        emptyBody: 'Save a message from its menu to find it here.',
        loading: 'Loading saved messages',
        unavailable: 'Message unavailable',
        unavailableBody: 'It was deleted or you no longer have access.',
        open: 'Jump to message',
        retry: 'Try again',
        failed: 'Saved messages aren’t available right now.',
        you: 'You'
      },
      drafts: {
        title: '下書き',
        emptyTitle: '下書きはありません',
        emptyBody: 'チームスペースで書き始めたメッセージがここに表示されます。',
        roomDraft: 'メッセージの下書き',
        threadDraft: 'スレッドの下書き',
        updated: (value: string) => `${value}に更新`,
        open: (room: string) => `${room} の下書きを開く`,
        failed: 'この下書きを開けませんでした。もう一度お試しください。'
      },
      pinned: {
        pinMessage: 'Pin message',
        unpinMessage: 'Unpin message',
        pinnedMessage: 'Pinned',
        pinnedMessages: 'Pinned messages',
        pinnedMessageCount: (count: number) => (count === 1 ? '1 pinned message' : `${count} pinned messages`),
        noPinnedMessages: 'No pinned messages yet.',
        pinnedMessageUnavailable: 'This pinned message is unavailable.',
        showPinnedMessage: 'Jump to message',
        closePinnedMessages: 'Close pinned messages'
      }
    },
    relay: {
      greyed: {
        connect: 'Not connected on any of your Macs',
        allow: 'Not allowed for this assistant yet',
        google: 'Not yet for assistants that use Google',
        encrypted: 'Not for encrypted chats'
      },
      fixAllow: 'Allow',
      fallback: (model: string, why: string) => `${model} answered · ${why}`,
      fallbackWhy: {
        mac_off: 'your Mac was off',
        mac_slow: 'your Mac didn’t answer in time',
        consent_off: (plan: string) => `${plan} wasn’t allowed`,
        switch_off: (plan: string) => `${plan} is off on your Mac`,
        limit: (plan: string) => `${plan} limit reached`,
        other: (plan: string) => `${plan} couldn’t answer`
      },
      waiting: 'Waiting for your Mac',
      needsOk: 'Needs your OK on your Mac',
      waitingForAnswer: '回答を待っています',
      invalidAnswer: '有効な回答でもう一度返信してください',
      limitHeld: (plan: string, at?: string) => (at ? `${plan} limit reached · continues at ${at}` : `${plan} limit reached · continues when it resets`),
      stopping: 'Stopping…',
      stopped: 'Stopped',
      queued: 'Waiting for the reply above',
      late: (at: string) => `Finished on your Mac at ${at}`,
      empty: 'Finished on your Mac · no answer',
      failed: 'Didn’t finish on your Mac',
      stop: 'Stop',
      chipLimit: (plan: string, at?: string) => (at ? `${plan} limit reached · back at ${at}` : `${plan} limit reached`),
      chipGreyed: {
        connect: (plan: string) => `${plan} isn’t connected on any of your Macs`,
        allow: (plan: string) => `${plan} isn’t allowed for this assistant`,
        google: (plan: string) => `${plan} isn’t available yet for assistants that use Google`,
        encrypted: (plan: string) => `${plan} isn’t available in encrypted chats`
      },
      usageUsed: (percent: number, at?: string) => (at ? `${percent}% used · resets ${at}` : `${percent}% used`),
      usageLimit: (at?: string) => (at ? `Limit reached · resets ${at}` : 'Limit reached'),
      usageScheduled: (runs: number) => `${runs} scheduled runs`,
      usageUnknown: 'Usage not reported',
      consentChatsLine: 'Your chats with them run on your Mac with this plan. Stop it anytime.',
      consentScheduled: 'Also for scheduled work'
    },
    connections: {
      subscriptions: 'Subscriptions',
      aiPlans: 'AI plans',
      dataAndTools: 'Apps & data',
      onMacs: (names: string) => `On ${names}`,
      lastSeen: (names: string) => `Last seen on ${names}`,
      notConnected: 'Not connected',
      inCloud: 'In the cloud',
      needsAttention: 'Sign in again',
      needsRenew: 'Connect again',
      connect: 'Connect',
      manage: 'Manage',
      ownerChats: {
        title: 'Your chats',
        line: 'Every assistant knows your chats.'
      },
      homeTools: {
        line: 'Every assistant can use it.'
      },
      sheet: {
        title: (plan: 'codex' | 'claude' | 'antigravity') => ({ codex: 'Connect ChatGPT', claude: 'Connect Claude', antigravity: 'Connect Antigravity' })[plan],
        line: (plan: 'codex' | 'claude' | 'antigravity') => ({ codex: 'Sign in with OpenAI. Atum never sees your login.', claude: 'Sign in with Anthropic. Atum never sees your login.', antigravity: 'Sign in with Google. Atum never sees your login.' })[plan],
        consent: 'Your assistants can use this plan through this Mac.',
        continue: 'Continue',
        notNow: 'Not now',
        needsMac: 'Open Atum on your Mac to connect.',
        close: 'Close'
      },
      progress: {
        signingIn: (plan: 'codex' | 'claude' | 'antigravity') => ({ codex: 'Finish signing in to ChatGPT', claude: 'Finish signing in to Claude', antigravity: 'Finish signing in to Antigravity' })[plan],
        done: (plan: 'codex' | 'claude' | 'antigravity') => ({ codex: 'ChatGPT is connected', claude: 'Claude is connected', antigravity: 'Antigravity is connected' })[plan],
        failed: (plan: 'codex' | 'claude' | 'antigravity') => ({ codex: 'ChatGPT isn’t connected yet', claude: 'Claude isn’t connected yet', antigravity: 'Antigravity isn’t connected yet' })[plan],
        tryAgain: 'Try again'
      },
      picker: {
        use: (plan: 'codex' | 'claude' | 'antigravity') => ({ codex: 'Use your ChatGPT plan', claude: 'Use your Claude plan', antigravity: 'Use your Antigravity plan' })[plan],
        inWork: 'Works in Work for now'
      }
    },
    assistantCard: {
      personaWho: 'Who you are',
      personaWhat: 'What you do'
    }
  },
  zh: {
    teamTab: '团队',
    search: {
      searchIn: '搜索范围',
      plain: '普通聊天',
      device: '私密 · 此设备'
    },
    store: {
      pickedForYou: '为你精选',
      popularSkills: '热门技能',
      getFor: (amount: string) => `用 ${amount} Proton 获取`,
      title: '发现',
      discover: '发现',
      featured: '精选',
      assistants: '助手',
      skills: '技能',
      pets: '宠物',
      apps: '应用',
      purchased: '已购买',
      free: '免费',
      protons: 'Proton',
      monthly: '/ 月',
      monthlyFirst: (first: string) => `首月 ${first} Proton`,
      monthlyFreeFirst: '首月免费',
      monthlyThen: (renewal: string) => `之后 ${renewal}/月`,
      get: '获取',
      getWithPrice: (price: string) => `获取 · ${price}`,
      balanceLabel: '你的 Proton',
      trySaying: '试着这样说',
      subtitle: '为 Atum 增添新能力的技能、助手和应用。',
      search: '搜索商店',
      searchEmpty: '没有匹配的内容。',
      gift: '礼物',
      gifts: '礼物',
      visiting: '来访中',
      firstHatch: '首次孵化',
      regularPrice: '原价',
      kind: {
        skill: '技能',
        agent: '助手',
        pet: '宠物'
      },
      itemByAtum: (kind: string) => `${kind} · Atum 提供`,
      discoverLine: (kind: string, summary: string) => `${kind} · ${summary}`,
      whatItUses: '使用的信息',
      needsAtumAi: '只有使用 Atum 的 AI 的助手才能使用此项。使用自己模型的助手不会列出。',
      agentsSoonNote: '可雇用的助手很快会出现在这里。',
      topUp: '充值',
      cancelMonthly: '取消按月雇用',
      renews: (date: string) => `${date} 续订`,
      listingMissing: '推荐项目已不在当前目录中。'
    },
    drive: {
      madeForYou: '为你制作',
      savedToDrive: '已保存到 Drive'
    },
    whileYouWereAway: '你不在时',
    attach: {
      photos: '照片',
      website: '网站'
    },
    model: {
      suggested: '推荐',
      modelDefault: '默认'
    },
    helpOnTheGo: '出门在外，我也能帮你',
    greeting: {
      morning: '早上好。',
      afternoon: '下午好。',
      evening: '晚上好。',
      prompt: '今天我能为你做什么？'
    },
    askAboutMessage: '向 Atum 询问此消息',
    shell: {
      mainAgent: '主助手',
      agentDotReady: '已就绪',
      agentDotNeedsYou: '需要你处理',
      agentDotOffline: '离线',
      agentDotUnreachable: '无法连接',
      agentRetireTitle: (name: string) => `永久删除 ${name}？`,
      agentRetireBody: (name: string) => `${name} 将不再回复，且无法恢复。你与 ${name} 的单独对话会从你所有设备的对话列表中消失，之后无法再查看。群聊不受影响。`,
      agentRetireConfirm: '删除',
      agentRetireFailed: '未能删除助手，请重试。',
      agentCancel: '取消',
      agentNameRefused: '此名称无法使用，请换一个。',
      agentHireConfirm: '聘请',
      agentHireShort: 'Proton 余额不足。请充值后继续。',
      agentAccountRefused: 'Atum 目前无法为你的账户创建助手。',
      agentLimitRefused: '你已达到可创建助手的数量上限。'
    },
    readAloud: {
      readAloud: '朗读',
      stopReading: '停止朗读',
      preparing: '正在准备音频...',
      failed: '朗读失败'
    },
    cloud: {
      stopRefused: '未能停止这条回复，它可能已经完成。',
      stopping: '正在停止…',
      stopTargetUnavailable: 'Stop target unavailable'
    },
    dictation: {
      listening: '聆听中'
    },
    teamSpace: {
      activity: {
        title: '活动',
        all: '全部',
        mentions: '提及',
        filterLabel: '筛选活动',
        mention: '提及了你',
        threadReply: '讨论串回复',
        unread: '未读',
        emptyAllTitle: '暂无活动',
        emptyAllBody: '提及和你参与的讨论串回复会显示在这里。',
        emptyMentionsTitle: '暂无提及',
        emptyMentionsBody: '提及你的消息会显示在这里。',
        loadMore: '加载更多',
        open: (room: string) => `在 ${room} 中打开`,
        failed: '无法打开此消息，请重试。',
        someone: '某人'
      },
      saved: {
        title: 'Saved',
        save: 'Save message',
        remove: 'Remove from Saved',
        marker: 'Saved',
        emptyTitle: 'No saved messages',
        emptyBody: 'Save a message from its menu to find it here.',
        loading: 'Loading saved messages',
        unavailable: 'Message unavailable',
        unavailableBody: 'It was deleted or you no longer have access.',
        open: 'Jump to message',
        retry: 'Try again',
        failed: 'Saved messages aren’t available right now.',
        you: 'You'
      },
      drafts: {
        title: '草稿',
        emptyTitle: '暂无草稿',
        emptyBody: '你在团队空间中开始撰写的消息会显示在这里。',
        roomDraft: '消息草稿',
        threadDraft: '讨论串草稿',
        updated: (value: string) => `更新于 ${value}`,
        open: (room: string) => `打开 ${room} 中的草稿`,
        failed: '无法打开此草稿，请重试。'
      },
      pinned: {
        pinMessage: 'Pin message',
        unpinMessage: 'Unpin message',
        pinnedMessage: 'Pinned',
        pinnedMessages: 'Pinned messages',
        pinnedMessageCount: (count: number) => (count === 1 ? '1 pinned message' : `${count} pinned messages`),
        noPinnedMessages: 'No pinned messages yet.',
        pinnedMessageUnavailable: 'This pinned message is unavailable.',
        showPinnedMessage: 'Jump to message',
        closePinnedMessages: 'Close pinned messages'
      }
    },
    relay: {
      greyed: {
        connect: 'Not connected on any of your Macs',
        allow: 'Not allowed for this assistant yet',
        google: 'Not yet for assistants that use Google',
        encrypted: 'Not for encrypted chats'
      },
      fixAllow: 'Allow',
      fallback: (model: string, why: string) => `${model} answered · ${why}`,
      fallbackWhy: {
        mac_off: 'your Mac was off',
        mac_slow: 'your Mac didn’t answer in time',
        consent_off: (plan: string) => `${plan} wasn’t allowed`,
        switch_off: (plan: string) => `${plan} is off on your Mac`,
        limit: (plan: string) => `${plan} limit reached`,
        other: (plan: string) => `${plan} couldn’t answer`
      },
      waiting: 'Waiting for your Mac',
      needsOk: 'Needs your OK on your Mac',
      waitingForAnswer: '正在等待你的回答',
      invalidAnswer: '请重新回复有效答案',
      limitHeld: (plan: string, at?: string) => (at ? `${plan} limit reached · continues at ${at}` : `${plan} limit reached · continues when it resets`),
      stopping: 'Stopping…',
      stopped: 'Stopped',
      queued: 'Waiting for the reply above',
      late: (at: string) => `Finished on your Mac at ${at}`,
      empty: 'Finished on your Mac · no answer',
      failed: 'Didn’t finish on your Mac',
      stop: 'Stop',
      chipLimit: (plan: string, at?: string) => (at ? `${plan} limit reached · back at ${at}` : `${plan} limit reached`),
      chipGreyed: {
        connect: (plan: string) => `${plan} isn’t connected on any of your Macs`,
        allow: (plan: string) => `${plan} isn’t allowed for this assistant`,
        google: (plan: string) => `${plan} isn’t available yet for assistants that use Google`,
        encrypted: (plan: string) => `${plan} isn’t available in encrypted chats`
      },
      usageUsed: (percent: number, at?: string) => (at ? `${percent}% used · resets ${at}` : `${percent}% used`),
      usageLimit: (at?: string) => (at ? `Limit reached · resets ${at}` : 'Limit reached'),
      usageScheduled: (runs: number) => `${runs} scheduled runs`,
      usageUnknown: 'Usage not reported',
      consentChatsLine: 'Your chats with them run on your Mac with this plan. Stop it anytime.',
      consentScheduled: 'Also for scheduled work'
    },
    connections: {
      subscriptions: 'Subscriptions',
      aiPlans: 'AI plans',
      dataAndTools: 'Apps & data',
      onMacs: (names: string) => `On ${names}`,
      lastSeen: (names: string) => `Last seen on ${names}`,
      notConnected: 'Not connected',
      inCloud: 'In the cloud',
      needsAttention: 'Sign in again',
      needsRenew: 'Connect again',
      connect: 'Connect',
      manage: 'Manage',
      ownerChats: {
        title: 'Your chats',
        line: 'Every assistant knows your chats.'
      },
      homeTools: {
        line: 'Every assistant can use it.'
      },
      sheet: {
        title: (plan: 'codex' | 'claude' | 'antigravity') => ({ codex: 'Connect ChatGPT', claude: 'Connect Claude', antigravity: 'Connect Antigravity' })[plan],
        line: (plan: 'codex' | 'claude' | 'antigravity') => ({ codex: 'Sign in with OpenAI. Atum never sees your login.', claude: 'Sign in with Anthropic. Atum never sees your login.', antigravity: 'Sign in with Google. Atum never sees your login.' })[plan],
        consent: 'Your assistants can use this plan through this Mac.',
        continue: 'Continue',
        notNow: 'Not now',
        needsMac: 'Open Atum on your Mac to connect.',
        close: 'Close'
      },
      progress: {
        signingIn: (plan: 'codex' | 'claude' | 'antigravity') => ({ codex: 'Finish signing in to ChatGPT', claude: 'Finish signing in to Claude', antigravity: 'Finish signing in to Antigravity' })[plan],
        done: (plan: 'codex' | 'claude' | 'antigravity') => ({ codex: 'ChatGPT is connected', claude: 'Claude is connected', antigravity: 'Antigravity is connected' })[plan],
        failed: (plan: 'codex' | 'claude' | 'antigravity') => ({ codex: 'ChatGPT isn’t connected yet', claude: 'Claude isn’t connected yet', antigravity: 'Antigravity isn’t connected yet' })[plan],
        tryAgain: 'Try again'
      },
      picker: {
        use: (plan: 'codex' | 'claude' | 'antigravity') => ({ codex: 'Use your ChatGPT plan', claude: 'Use your Claude plan', antigravity: 'Use your Antigravity plan' })[plan],
        inWork: 'Works in Work for now'
      }
    },
    assistantCard: {
      personaWho: 'Who you are',
      personaWhat: 'What you do'
    }
  },
  'zh-hant': {
    teamTab: '團隊',
    search: {
      searchIn: '搜尋範圍',
      plain: '一般聊天',
      device: '私密 · 此裝置'
    },
    store: {
      pickedForYou: '為你精選',
      popularSkills: '熱門技能',
      getFor: (amount: string) => `用 ${amount} Proton 取得`,
      title: '探索',
      discover: '探索',
      featured: '精選',
      assistants: '助理',
      skills: '技能',
      pets: '寵物',
      apps: '應用程式',
      purchased: '已購買',
      free: '免費',
      protons: 'Proton',
      monthly: '/ 月',
      monthlyFirst: (first: string) => `首月 ${first} Proton`,
      monthlyFreeFirst: '首月免費',
      monthlyThen: (renewal: string) => `之後 ${renewal}/月`,
      get: '取得',
      getWithPrice: (price: string) => `取得 · ${price}`,
      balanceLabel: '你的 Proton',
      trySaying: '試著這樣說',
      subtitle: '為 Atum 增添新能力的技能、助理和應用程式。',
      search: '搜尋商店',
      searchEmpty: '沒有符合的內容。',
      gift: '禮物',
      gifts: '禮物',
      visiting: '來訪中',
      firstHatch: '首次孵化',
      regularPrice: '原價',
      kind: {
        skill: '技能',
        agent: '助理',
        pet: '寵物'
      },
      itemByAtum: (kind: string) => `${kind} · Atum 提供`,
      discoverLine: (kind: string, summary: string) => `${kind} · ${summary}`,
      whatItUses: '使用的資訊',
      needsAtumAi: '只有使用 Atum 的 AI 的助理才能使用此項。使用自己模型的助理不會列出。',
      agentsSoonNote: '可聘用的助理很快會出現在這裡。',
      topUp: '儲值',
      cancelMonthly: '取消月度聘用',
      renews: (date: string) => `${date} 續訂`,
      listingMissing: '推薦項目已不在目前的目錄中。'
    },
    drive: {
      madeForYou: '為你製作',
      savedToDrive: '已儲存到 Drive'
    },
    whileYouWereAway: '你不在時',
    attach: {
      photos: '照片',
      website: '網站'
    },
    model: {
      suggested: '建議',
      modelDefault: '預設'
    },
    helpOnTheGo: '出門在外，我也能幫你',
    greeting: {
      morning: '早安。',
      afternoon: '午安。',
      evening: '晚上好。',
      prompt: '今天我能為你做什麼？'
    },
    askAboutMessage: '詢問 Atum 關於此訊息',
    shell: {
      mainAgent: '主助理',
      agentDotReady: '已就緒',
      agentDotNeedsYou: '需要你處理',
      agentDotOffline: '離線',
      agentDotUnreachable: '無法連線',
      agentRetireTitle: (name: string) => `永久刪除 ${name}？`,
      agentRetireBody: (name: string) => `${name} 將不再回覆，且無法復原。你與 ${name} 的單獨對話會從你所有裝置的對話清單中消失，之後無法再查看。群組對話不受影響。`,
      agentRetireConfirm: '刪除',
      agentRetireFailed: '無法刪除助理，請再試一次。',
      agentCancel: '取消',
      agentNameRefused: '此名稱無法使用，請換一個。',
      agentHireConfirm: '聘請',
      agentHireShort: 'Proton 餘額不足。請加值後繼續。',
      agentAccountRefused: 'Atum 目前無法為你的帳戶建立助理。',
      agentLimitRefused: '你已達到可建立助理的數量上限。'
    },
    readAloud: {
      readAloud: '朗讀',
      stopReading: '停止朗讀',
      preparing: '正在準備音訊...',
      failed: '朗讀失敗'
    },
    cloud: {
      stopRefused: '未能停止這則回覆，它可能已經完成。',
      stopping: '正在停止…',
      stopTargetUnavailable: 'Stop target unavailable'
    },
    dictation: {
      listening: '聆聽中'
    },
    teamSpace: {
      activity: {
        title: '活動',
        all: '全部',
        mentions: '提及',
        filterLabel: '篩選活動',
        mention: '提及了你',
        threadReply: '討論串回覆',
        unread: '未讀',
        emptyAllTitle: '暫無活動',
        emptyAllBody: '提及和你參與的討論串回覆會顯示在這裡。',
        emptyMentionsTitle: '暫無提及',
        emptyMentionsBody: '提及你的訊息會顯示在這裡。',
        loadMore: '載入更多',
        open: (room: string) => `在 ${room} 中開啟`,
        failed: '無法開啟此訊息，請再試一次。',
        someone: '某人'
      },
      saved: {
        title: 'Saved',
        save: 'Save message',
        remove: 'Remove from Saved',
        marker: 'Saved',
        emptyTitle: 'No saved messages',
        emptyBody: 'Save a message from its menu to find it here.',
        loading: 'Loading saved messages',
        unavailable: 'Message unavailable',
        unavailableBody: 'It was deleted or you no longer have access.',
        open: 'Jump to message',
        retry: 'Try again',
        failed: 'Saved messages aren’t available right now.',
        you: 'You'
      },
      drafts: {
        title: '草稿',
        emptyTitle: '暫無草稿',
        emptyBody: '你在團隊空間中開始撰寫的訊息會顯示在這裡。',
        roomDraft: '訊息草稿',
        threadDraft: '討論串草稿',
        updated: (value: string) => `更新於 ${value}`,
        open: (room: string) => `開啟 ${room} 中的草稿`,
        failed: '無法開啟此草稿，請再試一次。'
      },
      pinned: {
        pinMessage: 'Pin message',
        unpinMessage: 'Unpin message',
        pinnedMessage: 'Pinned',
        pinnedMessages: 'Pinned messages',
        pinnedMessageCount: (count: number) => (count === 1 ? '1 pinned message' : `${count} pinned messages`),
        noPinnedMessages: 'No pinned messages yet.',
        pinnedMessageUnavailable: 'This pinned message is unavailable.',
        showPinnedMessage: 'Jump to message',
        closePinnedMessages: 'Close pinned messages'
      }
    },
    relay: {
      greyed: {
        connect: 'Not connected on any of your Macs',
        allow: 'Not allowed for this assistant yet',
        google: 'Not yet for assistants that use Google',
        encrypted: 'Not for encrypted chats'
      },
      fixAllow: 'Allow',
      fallback: (model: string, why: string) => `${model} answered · ${why}`,
      fallbackWhy: {
        mac_off: 'your Mac was off',
        mac_slow: 'your Mac didn’t answer in time',
        consent_off: (plan: string) => `${plan} wasn’t allowed`,
        switch_off: (plan: string) => `${plan} is off on your Mac`,
        limit: (plan: string) => `${plan} limit reached`,
        other: (plan: string) => `${plan} couldn’t answer`
      },
      waiting: 'Waiting for your Mac',
      needsOk: 'Needs your OK on your Mac',
      waitingForAnswer: '等待您的回答',
      invalidAnswer: '請重新回覆有效答案',
      limitHeld: (plan: string, at?: string) => (at ? `${plan} limit reached · continues at ${at}` : `${plan} limit reached · continues when it resets`),
      stopping: 'Stopping…',
      stopped: 'Stopped',
      queued: 'Waiting for the reply above',
      late: (at: string) => `Finished on your Mac at ${at}`,
      empty: 'Finished on your Mac · no answer',
      failed: 'Didn’t finish on your Mac',
      stop: 'Stop',
      chipLimit: (plan: string, at?: string) => (at ? `${plan} limit reached · back at ${at}` : `${plan} limit reached`),
      chipGreyed: {
        connect: (plan: string) => `${plan} isn’t connected on any of your Macs`,
        allow: (plan: string) => `${plan} isn’t allowed for this assistant`,
        google: (plan: string) => `${plan} isn’t available yet for assistants that use Google`,
        encrypted: (plan: string) => `${plan} isn’t available in encrypted chats`
      },
      usageUsed: (percent: number, at?: string) => (at ? `${percent}% used · resets ${at}` : `${percent}% used`),
      usageLimit: (at?: string) => (at ? `Limit reached · resets ${at}` : 'Limit reached'),
      usageScheduled: (runs: number) => `${runs} scheduled runs`,
      usageUnknown: 'Usage not reported',
      consentChatsLine: 'Your chats with them run on your Mac with this plan. Stop it anytime.',
      consentScheduled: 'Also for scheduled work'
    },
    connections: {
      subscriptions: 'Subscriptions',
      aiPlans: 'AI plans',
      dataAndTools: 'Apps & data',
      onMacs: (names: string) => `On ${names}`,
      lastSeen: (names: string) => `Last seen on ${names}`,
      notConnected: 'Not connected',
      inCloud: 'In the cloud',
      needsAttention: 'Sign in again',
      needsRenew: 'Connect again',
      connect: 'Connect',
      manage: 'Manage',
      ownerChats: {
        title: 'Your chats',
        line: 'Every assistant knows your chats.'
      },
      homeTools: {
        line: 'Every assistant can use it.'
      },
      sheet: {
        title: (plan: 'codex' | 'claude' | 'antigravity') => ({ codex: 'Connect ChatGPT', claude: 'Connect Claude', antigravity: 'Connect Antigravity' })[plan],
        line: (plan: 'codex' | 'claude' | 'antigravity') => ({ codex: 'Sign in with OpenAI. Atum never sees your login.', claude: 'Sign in with Anthropic. Atum never sees your login.', antigravity: 'Sign in with Google. Atum never sees your login.' })[plan],
        consent: 'Your assistants can use this plan through this Mac.',
        continue: 'Continue',
        notNow: 'Not now',
        needsMac: 'Open Atum on your Mac to connect.',
        close: 'Close'
      },
      progress: {
        signingIn: (plan: 'codex' | 'claude' | 'antigravity') => ({ codex: 'Finish signing in to ChatGPT', claude: 'Finish signing in to Claude', antigravity: 'Finish signing in to Antigravity' })[plan],
        done: (plan: 'codex' | 'claude' | 'antigravity') => ({ codex: 'ChatGPT is connected', claude: 'Claude is connected', antigravity: 'Antigravity is connected' })[plan],
        failed: (plan: 'codex' | 'claude' | 'antigravity') => ({ codex: 'ChatGPT isn’t connected yet', claude: 'Claude isn’t connected yet', antigravity: 'Antigravity isn’t connected yet' })[plan],
        tryAgain: 'Try again'
      },
      picker: {
        use: (plan: 'codex' | 'claude' | 'antigravity') => ({ codex: 'Use your ChatGPT plan', claude: 'Use your Claude plan', antigravity: 'Use your Antigravity plan' })[plan],
        inWork: 'Works in Work for now'
      }
    },
    assistantCard: {
      personaWho: 'Who you are',
      personaWhat: 'What you do'
    }
  }
}
