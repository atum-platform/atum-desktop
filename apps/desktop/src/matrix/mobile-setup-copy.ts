import { type Locale, useI18n } from '@/i18n'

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

export const mobileSetupCopy: Record<Locale, typeof en> = {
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
  return mobileSetupCopy[useI18n().locale]
}

export interface MatrixChatMicroCopy {
  edited: string
  readMarker: string
}

export const matrixChatMicroCopy: Record<Locale, MatrixChatMicroCopy> = {
  en: { edited: 'edited', readMarker: 'New messages' },
  vi: { edited: 'đã sửa', readMarker: 'Tin nhắn mới' },
  ja: { edited: '編集済み', readMarker: '新着メッセージ' },
  zh: { edited: '已编辑', readMarker: '新消息' },
  'zh-hant': { edited: '已編輯', readMarker: '新訊息' }
}
