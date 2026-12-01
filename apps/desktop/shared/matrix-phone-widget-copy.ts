import type { DesktopLocale } from './desktop-locale'

// The iPhone's widget and control words: the Chats and Chat widgets on the Home Screen, Lock Screen and in
// StandBy, and the Ask Atum control. Desktop has no widgets, so only the phone reads these. Where desktop
// already has the word (Chats, Unread, Sign in, Signed out, Atum, No messages yet), the phone reads desktop's
// key instead; see docs/mobile-export-wave5a-widgets-capture.md. Widgets never show message text, and
// Lock Screen and StandBy surfaces never name a person, so only the Home Screen tile label takes a name.
export interface MatrixPhoneWidgetCopy {
  /** Widget gallery description of the Chats widget. */
  chatsDescription: string
  /** Display name of the configurable Chat widget, and its identity-free label. */
  chatDisplayName: string
  /** Widget gallery description of the Chat widget. */
  chatDescription: string
  /** The Chat widget when its chat is missing, and the configuration prompt. */
  chooseChat: string
  /** Total unread is 0. */
  allCaughtUp: string
  /** Old-data caption. `time` is already formatted by the widget (a time, weekday or date). */
  updatedAt: (time: string) => string
  /** Unread total on the Lock Screen and in the rectangular accessory. Same wording for one and many. */
  unreadCount: (count: number) => string
  /** The Ask Atum control and its intent title. */
  askAtum: string
  /** Accessibility label of the identity-free Chats surfaces. */
  a11yChatsUnread: (count: number) => string
  /** Accessibility label of the identity-free Chat widget when its chat has unread messages. */
  a11yChatUnread: string
  /** Accessibility label of one Home Screen tile or row. `name` is the chat's display name, never translated. */
  a11yNamedUnread: (name: string, count: number) => string
}

const copy: Record<DesktopLocale, MatrixPhoneWidgetCopy> = {
  en: {
    chatsDescription: 'See unread chats and open one with a tap.',
    chatDisplayName: 'Chat',
    chatDescription: 'Keep one chat or assistant a tap away.',
    chooseChat: 'Choose a chat',
    allCaughtUp: 'All caught up',
    updatedAt: time => `Updated ${time}`,
    unreadCount: count => `${count} unread`,
    askAtum: 'Ask Atum',
    a11yChatsUnread: count => `Chats, ${count} unread`,
    a11yChatUnread: 'Chat, unread',
    a11yNamedUnread: (name, count) => `${name}, ${count} unread`
  },
  vi: {
    chatsDescription: 'Xem các cuộc trò chuyện chưa đọc và mở bằng một chạm.',
    chatDisplayName: 'Trò chuyện',
    chatDescription: 'Giữ một cuộc trò chuyện hoặc trợ lý trong tầm một chạm.',
    chooseChat: 'Chọn cuộc trò chuyện',
    allCaughtUp: 'Đã đọc hết',
    updatedAt: time => `Cập nhật ${time}`,
    unreadCount: count => `${count} chưa đọc`,
    askAtum: 'Hỏi Atum',
    a11yChatsUnread: count => `Trò chuyện, ${count} chưa đọc`,
    a11yChatUnread: 'Trò chuyện, có tin chưa đọc',
    a11yNamedUnread: (name, count) => `${name}, ${count} chưa đọc`
  },
  ja: {
    chatsDescription: '未読のチャットを確認して、タップで開けます。',
    chatDisplayName: 'チャット',
    chatDescription: 'よく使うチャットやアシスタントをワンタップで。',
    chooseChat: 'チャットを選択',
    allCaughtUp: 'すべて既読',
    updatedAt: time => `${time}に更新`,
    unreadCount: count => `未読 ${count} 件`,
    askAtum: 'Atumに聞く',
    a11yChatsUnread: count => `チャット、未読 ${count} 件`,
    a11yChatUnread: 'チャット、未読あり',
    a11yNamedUnread: (name, count) => `${name}、未読 ${count} 件`
  },
  zh: {
    chatsDescription: '查看未读聊天，轻点即可打开。',
    chatDisplayName: '聊天',
    chatDescription: '一键直达常用的聊天或助手。',
    chooseChat: '选择聊天',
    allCaughtUp: '已全部读完',
    updatedAt: time => `${time} 更新`,
    unreadCount: count => `${count} 条未读`,
    askAtum: '问 Atum',
    a11yChatsUnread: count => `聊天，${count} 条未读`,
    a11yChatUnread: '聊天，有未读',
    a11yNamedUnread: (name, count) => `${name}，${count} 条未读`
  },
  'zh-hant': {
    chatsDescription: '查看未讀聊天，輕點即可開啟。',
    chatDisplayName: '聊天',
    chatDescription: '一鍵直達常用的聊天或助理。',
    chooseChat: '選擇聊天',
    allCaughtUp: '已全部讀完',
    updatedAt: time => `${time} 更新`,
    unreadCount: count => `${count} 則未讀`,
    askAtum: '問 Atum',
    a11yChatsUnread: count => `聊天，${count} 則未讀`,
    a11yChatUnread: '聊天，有未讀',
    a11yNamedUnread: (name, count) => `${name}，${count} 則未讀`
  }
}

export const matrixPhoneWidgetCopy = (locale: string): MatrixPhoneWidgetCopy =>
  copy[locale as DesktopLocale] ?? copy.vi
