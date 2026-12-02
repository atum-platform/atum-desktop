import { type Locale, useI18n } from '@/i18n'

import type { MatrixDriveShareFailure } from '../../shared/matrix-drive-share'

/** identity-forward/1 copy: short, plain, and honest that revoking can't recall a copy already downloaded. */
export interface MatrixDriveShareCopy {
  /** Drive item menu entry that opens the picker. */
  sendTo: string
  pickerTitle: string
  shareAccess: string
  shareAccessHint: string
  sendCopy: string
  sendCopyHint: string
  /** Shown in the picker with Share access, and again when stopping. */
  copiesStay: string
  oneToOneOnly: string
  share: string
  send: string
  shared: string
  sent: string
  retry: string
  noTargets: string
  /** The card. Never shows a name from the room event. */
  sharedFile: string
  sharedState: string
  stopSharing: string
  stopTitle: string
  stopConfirm: string
  cancel: string
  open: string
  opening: string
  revoked: string
  unavailable: string
  loading: string
  /** "Shared by me" in the chat's info panel. */
  sharedByMe: string
  sharedByMeEmpty: string
  failure: Record<MatrixDriveShareFailure, string>
}

const en: MatrixDriveShareCopy = {
  sendTo: 'Send to…',
  pickerTitle: 'Send file',
  shareAccess: 'Share access',
  shareAccessHint: 'They open your file. You can stop sharing anytime.',
  sendCopy: 'Send a copy',
  sendCopyHint: 'They keep their own copy. It can’t be taken back.',
  copiesStay: 'Copies already downloaded stay with them.',
  oneToOneOnly: 'Works in one-to-one chats.',
  share: 'Share',
  send: 'Send',
  shared: 'Shared',
  sent: 'Sent',
  retry: 'Retry',
  noTargets: 'No one-to-one chats yet.',
  sharedFile: 'Shared file',
  sharedState: 'Shared, can be revoked',
  stopSharing: 'Stop sharing',
  stopTitle: 'Stop sharing this file?',
  stopConfirm: 'Stop sharing',
  cancel: 'Cancel',
  open: 'Open',
  opening: 'Opening…',
  revoked: 'Access was removed',
  unavailable: 'Not available',
  loading: 'Loading…',
  sharedByMe: 'Shared by me',
  sharedByMeEmpty: 'Nothing shared here.',
  failure: {
    unavailable: 'Couldn’t do that. Try again.',
    already_shared: 'Already shared.',
    not_direct: 'Works in one-to-one chats.',
    not_owned: 'Only files in your own Drive.',
    recipient_unavailable: 'Can’t share with this person.',
    item_unavailable: 'This file isn’t available right now.',
    revoked: 'Access was removed.',
    rate_limited: 'Too many shares. Try again later.',
    send_unknown: 'Not sure it sent. Try again.'
  }
}

const vi: MatrixDriveShareCopy = {
  sendTo: 'Gửi đến…',
  pickerTitle: 'Gửi tệp',
  shareAccess: 'Chia sẻ quyền xem',
  shareAccessHint: 'Họ mở tệp của bạn. Bạn có thể dừng chia sẻ bất cứ lúc nào.',
  sendCopy: 'Gửi bản sao',
  sendCopyHint: 'Họ giữ bản sao riêng. Không thể thu hồi.',
  copiesStay: 'Bản đã tải về vẫn ở lại với họ.',
  oneToOneOnly: 'Chỉ dùng trong chat hai người.',
  share: 'Chia sẻ',
  send: 'Gửi',
  shared: 'Đã chia sẻ',
  sent: 'Đã gửi',
  retry: 'Thử lại',
  noTargets: 'Chưa có chat hai người nào.',
  sharedFile: 'Tệp được chia sẻ',
  sharedState: 'Đang chia sẻ, có thể thu hồi',
  stopSharing: 'Dừng chia sẻ',
  stopTitle: 'Dừng chia sẻ tệp này?',
  stopConfirm: 'Dừng chia sẻ',
  cancel: 'Hủy',
  open: 'Mở',
  opening: 'Đang mở…',
  revoked: 'Đã thu hồi quyền xem',
  unavailable: 'Không khả dụng',
  loading: 'Đang tải…',
  sharedByMe: 'Tôi đã chia sẻ',
  sharedByMeEmpty: 'Chưa chia sẻ gì ở đây.',
  failure: {
    unavailable: 'Chưa làm được. Thử lại nhé.',
    already_shared: 'Đã chia sẻ rồi.',
    not_direct: 'Chỉ dùng trong chat hai người.',
    not_owned: 'Chỉ tệp trong Drive của bạn.',
    recipient_unavailable: 'Không thể chia sẻ với người này.',
    item_unavailable: 'Tệp này hiện không khả dụng.',
    revoked: 'Đã thu hồi quyền xem.',
    rate_limited: 'Chia sẻ quá nhiều. Thử lại sau.',
    send_unknown: 'Chưa rõ đã gửi chưa. Thử lại nhé.'
  }
}

const zh: MatrixDriveShareCopy = {
  sendTo: '发送给…',
  pickerTitle: '发送文件',
  shareAccess: '共享访问权限',
  shareAccessHint: '对方打开你的文件。你可以随时停止共享。',
  sendCopy: '发送副本',
  sendCopyHint: '对方保留自己的副本，无法撤回。',
  copiesStay: '已下载的副本仍会留在对方那里。',
  oneToOneOnly: '仅适用于一对一聊天。',
  share: '共享',
  send: '发送',
  shared: '已共享',
  sent: '已发送',
  retry: '重试',
  noTargets: '还没有一对一聊天。',
  sharedFile: '共享的文件',
  sharedState: '已共享，可撤销',
  stopSharing: '停止共享',
  stopTitle: '停止共享这个文件？',
  stopConfirm: '停止共享',
  cancel: '取消',
  open: '打开',
  opening: '正在打开…',
  revoked: '访问权限已移除',
  unavailable: '不可用',
  loading: '正在加载…',
  sharedByMe: '我共享的',
  sharedByMeEmpty: '这里还没有共享内容。',
  failure: {
    unavailable: '操作未完成，请重试。',
    already_shared: '已经共享过了。',
    not_direct: '仅适用于一对一聊天。',
    not_owned: '仅限你自己 Drive 中的文件。',
    recipient_unavailable: '无法与此人共享。',
    item_unavailable: '此文件目前不可用。',
    revoked: '访问权限已移除。',
    rate_limited: '共享次数过多，请稍后再试。',
    send_unknown: '不确定是否已发送，请重试。'
  }
}

const zhHant: MatrixDriveShareCopy = {
  sendTo: '傳送給…',
  pickerTitle: '傳送檔案',
  shareAccess: '共用存取權',
  shareAccessHint: '對方開啟你的檔案。你可以隨時停止共用。',
  sendCopy: '傳送副本',
  sendCopyHint: '對方保留自己的副本，無法收回。',
  copiesStay: '已下載的副本仍會留在對方那裡。',
  oneToOneOnly: '僅適用於一對一聊天。',
  share: '共用',
  send: '傳送',
  shared: '已共用',
  sent: '已傳送',
  retry: '重試',
  noTargets: '還沒有一對一聊天。',
  sharedFile: '共用的檔案',
  sharedState: '已共用，可撤銷',
  stopSharing: '停止共用',
  stopTitle: '停止共用這個檔案？',
  stopConfirm: '停止共用',
  cancel: '取消',
  open: '開啟',
  opening: '正在開啟…',
  revoked: '存取權已移除',
  unavailable: '無法使用',
  loading: '正在載入…',
  sharedByMe: '我共用的',
  sharedByMeEmpty: '這裡還沒有共用內容。',
  failure: {
    unavailable: '操作未完成，請重試。',
    already_shared: '已經共用過了。',
    not_direct: '僅適用於一對一聊天。',
    not_owned: '僅限你自己 Drive 中的檔案。',
    recipient_unavailable: '無法與此人共用。',
    item_unavailable: '此檔案目前無法使用。',
    revoked: '存取權已移除。',
    rate_limited: '共用次數過多，請稍後再試。',
    send_unknown: '不確定是否已傳送，請重試。'
  }
}

const ja: MatrixDriveShareCopy = {
  sendTo: '送信先…',
  pickerTitle: 'ファイルを送信',
  shareAccess: 'アクセスを共有',
  shareAccessHint: '相手があなたのファイルを開きます。共有はいつでも停止できます。',
  sendCopy: 'コピーを送信',
  sendCopyHint: '相手は自分のコピーを持ちます。取り消せません。',
  copiesStay: 'ダウンロード済みのコピーは相手の手元に残ります。',
  oneToOneOnly: '1対1のチャットで使えます。',
  share: '共有',
  send: '送信',
  shared: '共有済み',
  sent: '送信済み',
  retry: '再試行',
  noTargets: '1対1のチャットはまだありません。',
  sharedFile: '共有ファイル',
  sharedState: '共有中・取り消し可能',
  stopSharing: '共有を停止',
  stopTitle: 'このファイルの共有を停止しますか？',
  stopConfirm: '共有を停止',
  cancel: 'キャンセル',
  open: '開く',
  opening: '開いています…',
  revoked: 'アクセスは取り消されました',
  unavailable: '利用できません',
  loading: '読み込み中…',
  sharedByMe: '自分が共有',
  sharedByMeEmpty: 'ここで共有したものはありません。',
  failure: {
    unavailable: 'できませんでした。もう一度お試しください。',
    already_shared: 'すでに共有しています。',
    not_direct: '1対1のチャットで使えます。',
    not_owned: '自分の Drive のファイルのみです。',
    recipient_unavailable: 'この人とは共有できません。',
    item_unavailable: 'このファイルは今利用できません。',
    revoked: 'アクセスは取り消されました。',
    rate_limited: '共有が多すぎます。後でお試しください。',
    send_unknown: '送信できたか不明です。もう一度お試しください。'
  }
}

export const matrixDriveShareCopy: Record<Locale, MatrixDriveShareCopy> = { en, vi, zh, 'zh-hant': zhHant, ja }

export function useDriveShareCopy(): MatrixDriveShareCopy {
  return matrixDriveShareCopy[useI18n().locale] ?? en
}
