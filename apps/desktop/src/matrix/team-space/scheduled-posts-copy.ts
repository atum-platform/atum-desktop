import { useI18n } from '@/i18n'

import type { MatrixScheduleChoiceKind, MatrixScheduledPostError } from '../../../shared/matrix-team-space-scheduled'

/** Mattermost's Drafts actions and Scheduled tab (drafts/draft_actions, scheduled_post_list), in five languages. */
export interface ScheduledPostsCopy {
  draftsTab(count: number): string
  scheduledTab(count: number): string
  deleteDraft: string
  deleteDraftTitle: string
  deleteDraftBody: string
  delete: string
  sendNow: string
  schedule: string
  scheduleMessage: string
  choice(kind: MatrixScheduleChoiceKind, time: string): string
  customTime: string
  customTitle: string
  date: string
  time: string
  scheduleAction: string
  cancel: string
  sendOn(value: string): string
  editPost: string
  save: string
  reschedule: string
  copyText: string
  deleteScheduled: string
  deleteScheduledTitle: string
  deleteScheduledBody: string
  sendNowTitle: string
  sendNowBody(destination: string): string
  emptyTitle: string
  emptyBody: string
  failed: string
  pastTime: string
  error(code: MatrixScheduledPostError): string
  scheduled(value: string): string
}

const en: ScheduledPostsCopy = {
  draftsTab: count => count ? `Drafts ${count}` : 'Drafts',
  scheduledTab: count => count ? `Scheduled ${count}` : 'Scheduled',
  deleteDraft: 'Delete draft',
  deleteDraftTitle: 'Delete draft',
  deleteDraftBody: 'Are you sure you want to delete this draft?',
  delete: 'Delete',
  sendNow: 'Send now',
  schedule: 'Schedule',
  scheduleMessage: 'Schedule message',
  choice: (kind, time) => kind === 'tomorrow' ? `Tomorrow at ${time}` : kind === 'monday' ? `Monday at ${time}` : `Next Monday at ${time}`,
  customTime: 'Choose a custom time',
  customTitle: 'Schedule message',
  date: 'Date',
  time: 'Time',
  scheduleAction: 'Schedule',
  cancel: 'Cancel',
  sendOn: value => `Send on ${value}`,
  editPost: 'Edit',
  save: 'Save',
  reschedule: 'Reschedule',
  copyText: 'Copy text',
  deleteScheduled: 'Delete',
  deleteScheduledTitle: 'Delete scheduled post',
  deleteScheduledBody: 'Are you sure you want to delete this scheduled post?',
  sendNowTitle: 'Send message now',
  sendNowBody: destination => `This message will be sent to ${destination} now.`,
  emptyTitle: 'No scheduled posts',
  emptyBody: 'Schedule a message from the arrow beside Send.',
  failed: 'That didn’t work. Try again.',
  pastTime: 'Pick a time in the future.',
  error: code => ({
    unknown: 'Couldn’t send',
    channel_archived: 'The channel is archived',
    channel_not_found: 'The channel no longer exists',
    no_channel_member: 'You’re no longer in this channel',
    no_channel_permission: 'You can’t post here',
    thread_deleted: 'The thread was deleted',
    unable_to_send: 'Couldn’t send',
    invalid_post: 'Couldn’t send this message',
    user_missing: 'That person is no longer here'
  })[code],
  scheduled: value => `Scheduled for ${value}`
}

const vi: ScheduledPostsCopy = {
  draftsTab: count => count ? `Bản nháp ${count}` : 'Bản nháp',
  scheduledTab: count => count ? `Đã hẹn giờ ${count}` : 'Đã hẹn giờ',
  deleteDraft: 'Xóa bản nháp',
  deleteDraftTitle: 'Xóa bản nháp',
  deleteDraftBody: 'Bạn có chắc muốn xóa bản nháp này?',
  delete: 'Xóa',
  sendNow: 'Gửi ngay',
  schedule: 'Hẹn giờ',
  scheduleMessage: 'Hẹn giờ gửi tin nhắn',
  choice: (kind, time) => kind === 'tomorrow' ? `Ngày mai lúc ${time}` : kind === 'monday' ? `Thứ Hai lúc ${time}` : `Thứ Hai tuần sau lúc ${time}`,
  customTime: 'Chọn thời gian khác',
  customTitle: 'Hẹn giờ gửi tin nhắn',
  date: 'Ngày',
  time: 'Giờ',
  scheduleAction: 'Hẹn giờ',
  cancel: 'Hủy',
  sendOn: value => `Gửi lúc ${value}`,
  editPost: 'Sửa',
  save: 'Lưu',
  reschedule: 'Đổi giờ gửi',
  copyText: 'Sao chép nội dung',
  deleteScheduled: 'Xóa',
  deleteScheduledTitle: 'Xóa tin nhắn đã hẹn giờ',
  deleteScheduledBody: 'Bạn có chắc muốn xóa tin nhắn đã hẹn giờ này?',
  sendNowTitle: 'Gửi tin nhắn ngay',
  sendNowBody: destination => `Tin nhắn này sẽ được gửi đến ${destination} ngay bây giờ.`,
  emptyTitle: 'Chưa có tin nhắn hẹn giờ',
  emptyBody: 'Hẹn giờ một tin nhắn từ mũi tên cạnh nút Gửi.',
  failed: 'Chưa làm được. Hãy thử lại.',
  pastTime: 'Hãy chọn một thời điểm trong tương lai.',
  error: code => ({
    unknown: 'Không gửi được',
    channel_archived: 'Kênh đã được lưu trữ',
    channel_not_found: 'Kênh không còn tồn tại',
    no_channel_member: 'Bạn không còn ở trong kênh này',
    no_channel_permission: 'Bạn không thể đăng ở đây',
    thread_deleted: 'Chuỗi thảo luận đã bị xóa',
    unable_to_send: 'Không gửi được',
    invalid_post: 'Không gửi được tin nhắn này',
    user_missing: 'Người này không còn ở đây'
  })[code],
  scheduled: value => `Đã hẹn gửi lúc ${value}`
}

const ja: ScheduledPostsCopy = {
  draftsTab: count => count ? `下書き ${count}` : '下書き',
  scheduledTab: count => count ? `予約済み ${count}` : '予約済み',
  deleteDraft: '下書きを削除',
  deleteDraftTitle: '下書きを削除',
  deleteDraftBody: 'この下書きを削除しますか？',
  delete: '削除',
  sendNow: '今すぐ送信',
  schedule: '予約',
  scheduleMessage: 'メッセージを予約',
  choice: (kind, time) => kind === 'tomorrow' ? `明日 ${time}` : kind === 'monday' ? `月曜日 ${time}` : `来週の月曜日 ${time}`,
  customTime: '日時を指定',
  customTitle: 'メッセージを予約',
  date: '日付',
  time: '時刻',
  scheduleAction: '予約',
  cancel: 'キャンセル',
  sendOn: value => `${value}に送信`,
  editPost: '編集',
  save: '保存',
  reschedule: '日時を変更',
  copyText: 'テキストをコピー',
  deleteScheduled: '削除',
  deleteScheduledTitle: '予約投稿を削除',
  deleteScheduledBody: 'この予約投稿を削除しますか？',
  sendNowTitle: '今すぐ送信',
  sendNowBody: destination => `このメッセージを今すぐ ${destination} に送信します。`,
  emptyTitle: '予約投稿はありません',
  emptyBody: '送信ボタン横の矢印からメッセージを予約できます。',
  failed: 'うまくいきませんでした。もう一度お試しください。',
  pastTime: '未来の日時を選んでください。',
  error: code => ({
    unknown: '送信できませんでした',
    channel_archived: 'チャンネルはアーカイブされています',
    channel_not_found: 'チャンネルが存在しません',
    no_channel_member: 'このチャンネルのメンバーではなくなりました',
    no_channel_permission: 'ここには投稿できません',
    thread_deleted: 'スレッドは削除されました',
    unable_to_send: '送信できませんでした',
    invalid_post: 'このメッセージは送信できませんでした',
    user_missing: '相手はもういません'
  })[code],
  scheduled: value => `${value}に予約済み`
}

const zh: ScheduledPostsCopy = {
  draftsTab: count => count ? `草稿 ${count}` : '草稿',
  scheduledTab: count => count ? `已定时 ${count}` : '已定时',
  deleteDraft: '删除草稿',
  deleteDraftTitle: '删除草稿',
  deleteDraftBody: '确定要删除此草稿吗？',
  delete: '删除',
  sendNow: '立即发送',
  schedule: '定时',
  scheduleMessage: '定时发送消息',
  choice: (kind, time) => kind === 'tomorrow' ? `明天 ${time}` : kind === 'monday' ? `周一 ${time}` : `下周一 ${time}`,
  customTime: '自定义时间',
  customTitle: '定时发送消息',
  date: '日期',
  time: '时间',
  scheduleAction: '定时',
  cancel: '取消',
  sendOn: value => `将于 ${value} 发送`,
  editPost: '编辑',
  save: '保存',
  reschedule: '更改时间',
  copyText: '复制文本',
  deleteScheduled: '删除',
  deleteScheduledTitle: '删除定时消息',
  deleteScheduledBody: '确定要删除此定时消息吗？',
  sendNowTitle: '立即发送消息',
  sendNowBody: destination => `此消息将立即发送到 ${destination}。`,
  emptyTitle: '暂无定时消息',
  emptyBody: '可通过“发送”旁的箭头定时发送消息。',
  failed: '操作未成功，请重试。',
  pastTime: '请选择将来的时间。',
  error: code => ({
    unknown: '无法发送',
    channel_archived: '频道已归档',
    channel_not_found: '频道已不存在',
    no_channel_member: '你已不在此频道中',
    no_channel_permission: '你无法在此发帖',
    thread_deleted: '讨论串已删除',
    unable_to_send: '无法发送',
    invalid_post: '无法发送此消息',
    user_missing: '此人已不在'
  })[code],
  scheduled: value => `已定于 ${value}`
}

const zhHant: ScheduledPostsCopy = {
  draftsTab: count => count ? `草稿 ${count}` : '草稿',
  scheduledTab: count => count ? `已排程 ${count}` : '已排程',
  deleteDraft: '刪除草稿',
  deleteDraftTitle: '刪除草稿',
  deleteDraftBody: '確定要刪除此草稿嗎？',
  delete: '刪除',
  sendNow: '立即傳送',
  schedule: '排程',
  scheduleMessage: '排程傳送訊息',
  choice: (kind, time) => kind === 'tomorrow' ? `明天 ${time}` : kind === 'monday' ? `週一 ${time}` : `下週一 ${time}`,
  customTime: '自訂時間',
  customTitle: '排程傳送訊息',
  date: '日期',
  time: '時間',
  scheduleAction: '排程',
  cancel: '取消',
  sendOn: value => `將於 ${value} 傳送`,
  editPost: '編輯',
  save: '儲存',
  reschedule: '變更時間',
  copyText: '複製文字',
  deleteScheduled: '刪除',
  deleteScheduledTitle: '刪除排程訊息',
  deleteScheduledBody: '確定要刪除此排程訊息嗎？',
  sendNowTitle: '立即傳送訊息',
  sendNowBody: destination => `此訊息將立即傳送到 ${destination}。`,
  emptyTitle: '沒有排程訊息',
  emptyBody: '可從「傳送」旁的箭頭排程訊息。',
  failed: '操作未成功，請再試一次。',
  pastTime: '請選擇未來的時間。',
  error: code => ({
    unknown: '無法傳送',
    channel_archived: '頻道已封存',
    channel_not_found: '頻道已不存在',
    no_channel_member: '你已不在此頻道中',
    no_channel_permission: '你無法在此發文',
    thread_deleted: '討論串已刪除',
    unable_to_send: '無法傳送',
    invalid_post: '無法傳送此訊息',
    user_missing: '此人已不在'
  })[code],
  scheduled: value => `已排定於 ${value}`
}

export function scheduledPostsCopy(locale: string): ScheduledPostsCopy {
  return ({ vi, ja, zh, 'zh-hant': zhHant } as Record<string, ScheduledPostsCopy>)[locale.toLowerCase()] ?? en
}

export function useScheduledPostsCopy(): ScheduledPostsCopy {
  return scheduledPostsCopy(useI18n().locale)
}
