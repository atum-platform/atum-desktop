import type { Locale } from '@/i18n'

// Message search's words: the roster filter's "Search in" label, the result headings, the
// coverage line under them and the jump back to the latest message. `phone` holds the
// iPhone's own coverage words: the phone searches its device index rather than loaded
// history, so `loaded` and `privatePlaceholder` do not apply there. Desktop never reads `phone`.
const english = {
  searchIn: 'Search in',
  plain: 'Plain chats',
  device: 'Private · This device',
  privatePlaceholder: 'Search loaded private messages',
  latest: 'Back to latest',
  company: 'Company',
  searched: (count: number) => `Searched ${count} ${count === 1 ? 'chat' : 'chats'}`,
  skipped: (count: number) => `${count} private not searched`,
  loaded: (messages: number, rooms: number, eligible: number) => `Loaded history only · ${messages} messages in ${rooms} of ${eligible} private chats`,
  partial: 'Partial results',
  phone: {
    privatePlaceholder: 'Search private messages on this device',
    deviceChats: (count: number) => `${count} private ${count === 1 ? 'chat' : 'chats'} on this device`,
    earliestMatch: (day: string) => `earliest match ${day}`,
    historyIncomplete: 'older messages may not be indexed yet',
    deviceUnavailable: 'Private search isn’t available on this device right now',
    plainFailed: 'Some chats couldn’t be searched'
  }
}

export type RosterSearchCopy = typeof english

const copy: Record<Locale, RosterSearchCopy> = {
  en: english,
  vi: {
    searchIn: 'Tìm trong', plain: 'Trò chuyện thường', device: 'Riêng tư · Thiết bị này',
    privatePlaceholder: 'Tìm tin nhắn riêng tư đã tải', latest: 'Về tin nhắn mới nhất', company: 'Công ty',
    searched: count => `Đã tìm trong ${count} cuộc trò chuyện`, skipped: count => `Bỏ qua ${count} cuộc trò chuyện riêng tư`,
    loaded: (messages, rooms, eligible) => `Chỉ lịch sử đã tải · ${messages} tin nhắn trong ${rooms}/${eligible} cuộc trò chuyện riêng tư`,
    partial: 'Kết quả một phần',
    phone: {
      privatePlaceholder: 'Tìm tin nhắn riêng tư trên thiết bị này',
      deviceChats: count => `${count} cuộc trò chuyện riêng tư trên thiết bị này`,
      earliestMatch: day => `kết quả cũ nhất ${day}`,
      historyIncomplete: 'tin nhắn cũ hơn có thể chưa được lập chỉ mục',
      deviceUnavailable: 'Hiện chưa thể tìm riêng tư trên thiết bị này',
      plainFailed: 'Không tìm được trong một số cuộc trò chuyện'
    }
  },
  ja: {
    searchIn: '検索対象', plain: '通常のチャット', device: 'プライベート · この端末',
    privatePlaceholder: '読み込み済みのプライベートメッセージを検索', latest: '最新に戻る', company: '会社',
    searched: count => `${count}件のチャットを検索済み`, skipped: count => `プライベート${count}件は対象外`,
    loaded: (messages, rooms, eligible) => `読み込み済みのみ · プライベート${eligible}件中${rooms}件の${messages}メッセージ`,
    partial: '一部の結果',
    phone: {
      privatePlaceholder: 'この端末のプライベートメッセージを検索',
      deviceChats: count => `この端末のプライベートチャット${count}件`,
      earliestMatch: day => `最も古い一致 ${day}`,
      historyIncomplete: '古いメッセージはまだ索引されていない場合があります',
      deviceUnavailable: 'この端末では現在プライベート検索を利用できません',
      plainFailed: '一部のチャットを検索できませんでした'
    }
  },
  zh: {
    searchIn: '搜索范围', plain: '普通聊天', device: '私密 · 此设备',
    privatePlaceholder: '搜索已加载的私密消息', latest: '返回最新消息', company: '公司',
    searched: count => `已搜索 ${count} 个聊天`, skipped: count => `${count} 个私密聊天未搜索`,
    loaded: (messages, rooms, eligible) => `仅已加载的历史 · ${eligible} 个私密聊天中 ${rooms} 个的 ${messages} 条消息`,
    partial: '部分结果',
    phone: {
      privatePlaceholder: '搜索此设备上的私密消息',
      deviceChats: count => `此设备上的 ${count} 个私密聊天`,
      earliestMatch: day => `最早的匹配 ${day}`,
      historyIncomplete: '较早的消息可能尚未编入索引',
      deviceUnavailable: '此设备暂时无法进行私密搜索',
      plainFailed: '部分聊天无法搜索'
    }
  },
  'zh-hant': {
    searchIn: '搜尋範圍', plain: '一般聊天', device: '私密 · 此裝置',
    privatePlaceholder: '搜尋已載入的私密訊息', latest: '返回最新訊息', company: '公司',
    searched: count => `已搜尋 ${count} 個聊天`, skipped: count => `${count} 個私密聊天未搜尋`,
    loaded: (messages, rooms, eligible) => `僅已載入的歷史 · ${eligible} 個私密聊天中 ${rooms} 個的 ${messages} 則訊息`,
    partial: '部分結果',
    phone: {
      privatePlaceholder: '搜尋此裝置上的私密訊息',
      deviceChats: count => `此裝置上的 ${count} 個私密聊天`,
      earliestMatch: day => `最早的符合 ${day}`,
      historyIncomplete: '較早的訊息可能尚未建立索引',
      deviceUnavailable: '此裝置暫時無法進行私密搜尋',
      plainFailed: '部分聊天無法搜尋'
    }
  }
}

export function rosterSearchCopy(locale: Locale): RosterSearchCopy {
  return copy[locale] ?? copy.en
}
