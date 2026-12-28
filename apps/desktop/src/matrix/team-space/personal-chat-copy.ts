import { DEFAULT_DESKTOP_LOCALE, type DesktopLocale, isDesktopLocale } from '../../../shared/desktop-locale'

export interface TeamSpacePersonalChatCopy {
  archivedBanner: string
  channelAttachments: string
  conversationAttachments: string
  conversationsLoading: string
  privateAttachments: string
  mentionChannelConfirm: string
  mentionChannelConfirmTitle: (count: number) => string
  mentionChannelConfirmBody: string
  mentionHereConfirmBody: (count: number) => string
  personalNotes: string
  you: string
  railInvitations: string
  loadingChannels: string
  turnIntoTask: string
  taskCaptureFailed: string
  taskAdded: string
  openTask: string
  composerPlaceholder: (name: string) => string
}

const COPY: Record<DesktopLocale, TeamSpacePersonalChatCopy> = {
  vi: {
    archivedBanner: 'Đã lưu trữ: chỉ đọc đến khi quản trị viên khôi phục.',
    channelAttachments: 'Kênh này chưa gửi được tệp.',
    conversationAttachments: 'Chưa đính kèm tệp được trong tin nhắn trực tiếp.',
    conversationsLoading: 'Đang tải cuộc trò chuyện…',
    privateAttachments: 'Chưa đính kèm tệp được trong kênh riêng tư.',
    mentionChannelConfirm: 'Thông báo cho kênh',
    mentionChannelConfirmTitle: count => `Thông báo cho ${count} người?`,
    mentionChannelConfirmBody: 'Mọi người trong kênh này sẽ nhận được thông báo nhắc đến.',
    mentionHereConfirmBody: count => `Chỉ những người đang trực tuyến sẽ nhận được thông báo nhắc đến, tối đa ${count} người.`,
    personalNotes: 'Ghi chú cá nhân của bạn',
    you: 'Bạn',
    railInvitations: 'Lời mời',
    loadingChannels: 'Đang tải kênh…',
    turnIntoTask: 'Tạo việc từ tin này',
    taskCaptureFailed: 'Chưa thêm được việc.',
    taskAdded: 'Đã thêm vào Bảng',
    openTask: 'Mở việc',
    composerPlaceholder: name => `Nhắn cho ${name}`
  },
  en: {
    archivedBanner: 'Archived: read-only until an admin restores it.',
    channelAttachments: 'Files aren’t available in this channel yet.',
    conversationAttachments: 'Files can’t be attached in direct messages yet.',
    conversationsLoading: 'Loading conversations…',
    privateAttachments: 'Files can’t be attached in private channels yet.',
    mentionChannelConfirm: 'Notify channel',
    mentionChannelConfirmTitle: count => `Notify ${count} people?`,
    mentionChannelConfirmBody: 'Everyone in this channel will get a mention notification.',
    mentionHereConfirmBody: count => `Only people online now will get a mention notification, up to ${count}.`,
    personalNotes: 'Your personal notes',
    you: 'You',
    railInvitations: 'Invitations',
    loadingChannels: 'Loading channels…',
    turnIntoTask: 'Turn into task',
    taskCaptureFailed: "Couldn't add the task.",
    taskAdded: 'Added to Board',
    openTask: 'Open task',
    composerPlaceholder: name => `Message ${name}`
  },
  ja: {
    archivedBanner: 'アーカイブ済み：復元まで読み取り専用です。',
    channelAttachments: 'このチャンネルではまだファイルを送れません。',
    conversationAttachments: 'ダイレクトメッセージには、まだファイルを添付できません。',
    conversationsLoading: '会話を読み込んでいます…',
    privateAttachments: 'プライベートチャンネルには、まだファイルを添付できません。',
    mentionChannelConfirm: 'チャンネルに通知',
    mentionChannelConfirmTitle: count => `${count} 人に通知しますか？`,
    mentionChannelConfirmBody: 'このチャンネルの全員にメンション通知が届きます。',
    mentionHereConfirmBody: count => `今オンラインの人だけにメンション通知が届きます（最大 ${count} 人）。`,
    personalNotes: '自分用のメモ',
    you: 'あなた',
    railInvitations: '招待',
    loadingChannels: 'チャンネルを読み込んでいます…',
    turnIntoTask: 'タスクにする',
    taskCaptureFailed: 'タスクを追加できませんでした。',
    taskAdded: 'ボードに追加しました',
    openTask: 'タスクを開く',
    composerPlaceholder: name => `${name} にメッセージを送信`
  },
  zh: {
    archivedBanner: '已归档：恢复前为只读。',
    channelAttachments: '此频道暂时不能发送文件。',
    conversationAttachments: '私信暂时还不能附加文件。',
    conversationsLoading: '正在加载对话…',
    privateAttachments: '私有频道暂时还不能附加文件。',
    mentionChannelConfirm: '通知频道',
    mentionChannelConfirmTitle: count => `通知 ${count} 人？`,
    mentionChannelConfirmBody: '此频道中的所有人都会收到提及通知。',
    mentionHereConfirmBody: count => `只有当前在线的人会收到提及通知，最多 ${count} 人。`,
    personalNotes: '你的个人笔记',
    you: '你',
    railInvitations: '邀请',
    loadingChannels: '正在加载频道…',
    turnIntoTask: '转为任务',
    taskCaptureFailed: '无法添加任务。',
    taskAdded: '已添加到看板',
    openTask: '打开任务',
    composerPlaceholder: name => `给 ${name} 发消息`
  },
  'zh-hant': {
    archivedBanner: '已封存：還原前為唯讀。',
    channelAttachments: '此頻道暫時不能傳送檔案。',
    conversationAttachments: '私訊暫時還不能附加檔案。',
    conversationsLoading: '正在載入對話…',
    privateAttachments: '私人頻道暫時還不能附加檔案。',
    mentionChannelConfirm: '通知頻道',
    mentionChannelConfirmTitle: count => `通知 ${count} 人？`,
    mentionChannelConfirmBody: '此頻道中的所有人都會收到提及通知。',
    mentionHereConfirmBody: count => `只有目前在線的人會收到提及通知，最多 ${count} 人。`,
    personalNotes: '你的個人筆記',
    you: '你',
    railInvitations: '邀請',
    loadingChannels: '正在載入頻道…',
    turnIntoTask: '轉為工作',
    taskCaptureFailed: '無法新增工作。',
    taskAdded: '已新增到看板',
    openTask: '開啟工作',
    composerPlaceholder: name => `傳訊息給 ${name}`
  }
}

export function teamSpacePersonalChatCopy(locale: string): TeamSpacePersonalChatCopy {
  return COPY[isDesktopLocale(locale) ? locale : DEFAULT_DESKTOP_LOCALE]
}
