import { useI18n } from '@/i18n'

import type { TeamSpaceSlashName } from './slash-commands'

export interface SlashCommandsCopy {
  label: string
  hint: Record<TeamSpaceSlashName, string>
  args: Partial<Record<TeamSpaceSlashName, string>>
  unknown(name: string): string
  notHere(name: string): string
  automatic: string
  /** `/msg` words the window could not take over right now; they stay in the box. */
  notTaken: string
  /** A second `/msg` while the first is still on its way (one at a time); it stays in the box. */
  busy: string
}

const en: SlashCommandsCopy = {
  label: 'Commands',
  hint: {
    away: 'Set your status to away', dnd: 'Turn on Do not disturb', online: 'Set your status to online', offline: 'Set your status to offline',
    mute: 'Mute or unmute this conversation', leave: 'Leave this channel', join: 'Find a channel to join', header: 'Edit the channel topic',
    purpose: 'Edit the channel description', rename: 'Rename the channel', search: 'Search messages', msg: 'Send a direct message'
  },
  args: { header: '[text]', purpose: '[text]', rename: '[name]', search: '[words]', msg: '@someone' },
  unknown: name => `/${name} isn’t a command. Start with // to send it as a message.`,
  notHere: name => `/${name} works in a channel.`,
  automatic: 'Away and offline follow your Mac on their own. Use /dnd to pause notifications.',
  notTaken: 'Couldn’t open that message right now. Your words are still here.',
  busy: 'Finish the first message before starting another. Your words are still here.'
}

const vi: SlashCommandsCopy = {
  label: 'Lệnh',
  hint: {
    away: 'Đặt trạng thái vắng mặt', dnd: 'Bật Không làm phiền', online: 'Đặt trạng thái trực tuyến', offline: 'Đặt trạng thái ngoại tuyến',
    mute: 'Tắt hoặc bật tiếng cuộc trò chuyện này', leave: 'Rời kênh này', join: 'Tìm kênh để tham gia', header: 'Sửa chủ đề kênh',
    purpose: 'Sửa mô tả kênh', rename: 'Đổi tên kênh', search: 'Tìm tin nhắn', msg: 'Gửi tin nhắn trực tiếp'
  },
  args: { header: '[nội dung]', purpose: '[nội dung]', rename: '[tên]', search: '[từ khóa]', msg: '@ai đó' },
  unknown: name => `/${name} không phải là lệnh. Bắt đầu bằng // để gửi như tin nhắn.`,
  notHere: name => `/${name} chỉ dùng trong kênh.`,
  automatic: 'Trạng thái vắng mặt và ngoại tuyến tự theo máy Mac của bạn. Dùng /dnd để tạm dừng thông báo.',
  notTaken: 'Chưa mở được tin nhắn đó. Nội dung của bạn vẫn còn ở đây.',
  busy: 'Hãy hoàn tất tin nhắn đầu tiên trước khi gửi tin khác. Nội dung của bạn vẫn còn ở đây.'
}

const ja: SlashCommandsCopy = {
  label: 'コマンド',
  hint: {
    away: 'ステータスを離席中にする', dnd: '取り込み中をオンにする', online: 'ステータスをオンラインにする', offline: 'ステータスをオフラインにする',
    mute: 'この会話のミュートを切り替える', leave: 'このチャンネルから退出', join: '参加するチャンネルを探す', header: 'チャンネルのトピックを編集',
    purpose: 'チャンネルの説明を編集', rename: 'チャンネル名を変更', search: 'メッセージを検索', msg: 'ダイレクトメッセージを送る'
  },
  args: { header: '[テキスト]', purpose: '[テキスト]', rename: '[名前]', search: '[キーワード]', msg: '@ユーザー' },
  unknown: name => `/${name} はコマンドではありません。メッセージとして送るには // で始めてください。`,
  notHere: name => `/${name} はチャンネルで使えます。`,
  automatic: '離席中とオフラインは Mac に合わせて自動で切り替わります。通知を止めるには /dnd を使ってください。',
  notTaken: '今はそのメッセージを開けません。入力した内容はそのまま残っています。',
  busy: '先のメッセージが終わってから次を送ってください。入力した内容はそのまま残っています。'
}

const zh: SlashCommandsCopy = {
  label: '命令',
  hint: {
    away: '将状态设为离开', dnd: '开启勿扰', online: '将状态设为在线', offline: '将状态设为离线',
    mute: '将此会话静音或取消静音', leave: '离开此频道', join: '查找要加入的频道', header: '编辑频道主题',
    purpose: '编辑频道描述', rename: '重命名频道', search: '搜索消息', msg: '发送私信'
  },
  args: { header: '[文字]', purpose: '[文字]', rename: '[名称]', search: '[关键词]', msg: '@某人' },
  unknown: name => `/${name} 不是命令。以 // 开头可将其作为消息发送。`,
  notHere: name => `/${name} 仅可在频道中使用。`,
  automatic: '离开和离线会跟随你的 Mac 自动切换。可用 /dnd 暂停通知。',
  notTaken: '暂时无法打开该消息。你输入的内容仍在这里。',
  busy: '请先完成第一条消息再发送下一条。你输入的内容仍在这里。'
}

const zhHant: SlashCommandsCopy = {
  label: '指令',
  hint: {
    away: '將狀態設為離開', dnd: '開啟勿擾', online: '將狀態設為線上', offline: '將狀態設為離線',
    mute: '將此對話靜音或取消靜音', leave: '離開此頻道', join: '尋找要加入的頻道', header: '編輯頻道主題',
    purpose: '編輯頻道說明', rename: '重新命名頻道', search: '搜尋訊息', msg: '傳送私訊'
  },
  args: { header: '[文字]', purpose: '[文字]', rename: '[名稱]', search: '[關鍵字]', msg: '@某人' },
  unknown: name => `/${name} 不是指令。以 // 開頭可將其作為訊息傳送。`,
  notHere: name => `/${name} 僅可在頻道中使用。`,
  automatic: '離開和離線會隨你的 Mac 自動切換。可用 /dnd 暫停通知。',
  notTaken: '暫時無法開啟該訊息。你輸入的內容仍在這裡。',
  busy: '請先完成第一則訊息再傳送下一則。你輸入的內容仍在這裡。'
}

export function slashCommandsCopy(locale: string): SlashCommandsCopy {
  return ({ vi, ja, zh, 'zh-hant': zhHant } as Record<string, SlashCommandsCopy>)[locale.toLowerCase()] ?? en
}

export function useSlashCommandsCopy(): SlashCommandsCopy {
  return slashCommandsCopy(useI18n().locale)
}
