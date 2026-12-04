import { type Locale, useI18n } from '@/i18n'

import { DEFAULT_DESKTOP_LOCALE, isDesktopLocale } from '../../shared/desktop-locale'

const en = {
  /** Someone who set no name and whose @handle is not known here. */
  unnamed: 'Atum user',
  members: 'Members',
  invited: 'Invited',
  joined: 'Joined',
  remove: 'Remove',
  confirmRemove: 'Confirm removal',
  cancel: 'Cancel',
  leave: 'Leave conversation',
  confirmLeave: 'Confirm leave',
  decline: 'Decline invitation',
  confirmDecline: 'Confirm decline',
  declineAndBlock: 'Decline & block',
  confirmDeclineAndBlock: 'Decline & block sender?',
  declineAndBlockNotice: (sender: string) =>
    `Decline this invitation and block ${sender}? You won’t see their messages or future invites, and they aren’t told.`,
  declineAndBlockPartial:
    'The sender is now blocked and their invitations are hidden here, but declining the invitation failed. You can manage blocked people in Settings.',
  accept: 'Accept invitation',
  historyNotice: 'Leaving or removal stops future participation. Messages already received cannot be taken back.',
  noMembership: 'You are no longer a member. Previously received messages remain readable.',
  cannotSend: 'Your current room permissions do not allow sending.',
  error: 'Could not complete this action. Your input is kept; check the connection and try again.',
  directMapping:
    'The conversation was created, but its direct-message label could not be saved. Use the existing room; do not create it again.'
}

const copies: Record<Locale, typeof en> = {
  en,
  vi: {
    unnamed: 'Người dùng Atum',
    members: 'Thành viên',
    invited: 'Đã mời',
    joined: 'Đã tham gia',
    remove: 'Xóa khỏi nhóm',
    confirmRemove: 'Xác nhận xóa',
    cancel: 'Hủy',
    leave: 'Rời cuộc trò chuyện',
    confirmLeave: 'Xác nhận rời',
    decline: 'Từ chối lời mời',
    confirmDecline: 'Xác nhận từ chối',
    declineAndBlock: 'Từ chối và chặn',
    confirmDeclineAndBlock: 'Từ chối và chặn người gửi?',
    declineAndBlockNotice: sender =>
      `Từ chối lời mời này và chặn ${sender}? Bạn sẽ không thấy tin nhắn hay lời mời sau này của họ, và họ không được thông báo.`,
    declineAndBlockPartial:
      'Người gửi đã bị chặn và lời mời của họ đã được ẩn tại đây, nhưng chưa từ chối được lời mời. Bạn có thể quản lý người đã chặn trong Cài đặt.',
    accept: 'Chấp nhận lời mời',
    historyNotice: 'Rời hoặc bị xóa sẽ ngừng tham gia về sau. Không thể thu hồi tin nhắn đã nhận.',
    noMembership: 'Bạn không còn là thành viên. Vẫn có thể đọc tin nhắn đã nhận trước đó.',
    cannotSend: 'Quyền hiện tại trong phòng không cho phép gửi tin nhắn.',
    error: 'Chưa thực hiện được. Nội dung nhập vẫn được giữ; kiểm tra kết nối rồi thử lại.',
    directMapping:
      'Đã tạo cuộc trò chuyện nhưng chưa lưu được nhãn tin nhắn riêng. Hãy dùng phòng đã tạo, không tạo lại.'
  },
  ja: {
    unnamed: 'Atum ユーザー',
    members: 'メンバー',
    invited: '招待済み',
    joined: '参加済み',
    remove: '削除',
    confirmRemove: '削除を確定',
    cancel: 'キャンセル',
    leave: '会話から退出',
    confirmLeave: '退出を確定',
    decline: '招待を辞退',
    confirmDecline: '辞退を確定',
    declineAndBlock: '辞退してブロック',
    confirmDeclineAndBlock: '辞退して送信者をブロックしますか？',
    declineAndBlockNotice: sender =>
      `この招待を辞退し、${sender} をブロックしますか？相手のメッセージや今後の招待は表示されず、相手には通知されません。`,
    declineAndBlockPartial:
      '送信者はブロックされ、招待はここで非表示になりましたが、招待の辞退に失敗しました。ブロックした相手は設定から管理できます。',
    accept: '招待を承認',
    historyNotice: '退出や削除で今後の参加は停止します。受信済みのメッセージは取り消せません。',
    noMembership: 'この会話のメンバーではありません。受信済みのメッセージは引き続き読めます。',
    cannotSend: '現在のルーム権限では送信できません。',
    error: '操作を完了できませんでした。入力は保持されています。接続を確認して再試行してください。',
    directMapping:
      '会話は作成されましたが、ダイレクトメッセージのラベルを保存できませんでした。再作成せず、既存のルームを使ってください。'
  },
  zh: {
    unnamed: 'Atum 用户',
    members: '成员',
    invited: '已邀请',
    joined: '已加入',
    remove: '移除',
    confirmRemove: '确认移除',
    cancel: '取消',
    leave: '离开对话',
    confirmLeave: '确认离开',
    decline: '拒绝邀请',
    confirmDecline: '确认拒绝',
    declineAndBlock: '拒绝并屏蔽',
    confirmDeclineAndBlock: '拒绝并屏蔽发送者？',
    declineAndBlockNotice: sender =>
      `拒绝此邀请并屏蔽 ${sender}？你将看不到对方的消息和后续邀请，对方也不会收到通知。`,
    declineAndBlockPartial:
      '已屏蔽发送者并在此隐藏其邀请，但拒绝邀请失败。你可以在设置中管理已屏蔽的人。',
    accept: '接受邀请',
    historyNotice: '离开或移除会停止今后的参与。已收到的消息无法收回。',
    noMembership: '您已不再是成员，仍可阅读以前收到的消息。',
    cannotSend: '当前房间权限不允许发送消息。',
    error: '无法完成操作。输入已保留，请检查连接后重试。',
    directMapping: '对话已创建，但私信标签未能保存。请使用现有房间，不要再次创建。'
  },
  'zh-hant': {
    unnamed: 'Atum 使用者',
    members: '成員',
    invited: '已邀請',
    joined: '已加入',
    remove: '移除',
    confirmRemove: '確認移除',
    cancel: '取消',
    leave: '離開對話',
    confirmLeave: '確認離開',
    decline: '拒絕邀請',
    confirmDecline: '確認拒絕',
    declineAndBlock: '拒絕並封鎖',
    confirmDeclineAndBlock: '拒絕並封鎖寄件者？',
    declineAndBlockNotice: sender =>
      `拒絕此邀請並封鎖 ${sender}？你將看不到對方的訊息和後續邀請，對方也不會收到通知。`,
    declineAndBlockPartial:
      '已封鎖寄件者並在此隱藏其邀請，但拒絕邀請失敗。你可以在設定中管理已封鎖的人。',
    accept: '接受邀請',
    historyNotice: '離開或移除會停止今後的參與。已收到的訊息無法收回。',
    noMembership: '您已不再是成員，仍可閱讀以前收到的訊息。',
    cannotSend: '目前房間權限不允許傳送訊息。',
    error: '無法完成操作。輸入已保留，請檢查連線後重試。',
    directMapping: '對話已建立，但私訊標籤未能儲存。請使用現有房間，不要再次建立。'
  }
}

export function conversationCopy(locale: string) {
  return copies[isDesktopLocale(locale) ? locale : DEFAULT_DESKTOP_LOCALE]
}

export function useConversationCopy() {
  return copies[useI18n().locale]
}
